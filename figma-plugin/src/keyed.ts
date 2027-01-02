// Re-sending a keyed tree spec updates its earlier result in place (docs/write-plane-spec.md decision 11).
//
// A createTree op whose spec root carries a `key` is looked up here once the batch's trees have resolved (tree.ts
// resolveTreeOps: page, fonts, design-system names — every name the new spec uses, so every name an update needs). When
// the document holds a live result for the key (keyed-store.ts), the spec it was built from is read back off its nodes
// and planned against the new one (bridge/src/tree-diff.ts planUpdate); the op then updates that result instead of
// building a second one. Without one (never built, or deleted since) the op builds as usual and stamps what it built.
//
// Applying (applyUpdate), every step is a Change the batch can put back, like every other op's:
//   1. each kept node whose fields changed: its patch (patch.ts applyPatch, which keeps what it replaces) and the few
//      fields set directly (absolute, grow, alignSelf, clip, sizeLimits, strokesInLayout, x, y);
//   2. each node the new spec adds, or builds anew in place of an old one, built as the last child of its frame and
//      stamped (tree.ts buildSubtree);
//   3. each frame whose spec children change order or gain a node: its children put in the new order, moving only the
//      new nodes and the kept ones that change place (keptOrder), never the designer's own layers;
//   4. the stored spec of every kept node that changed.
// The nodes the new spec drops (and the ones built anew) are removed only once the whole batch has landed, with the
// batch's deletes (writes.ts): a removed node cannot be brought back. Before anything runs, a node to be removed that
// holds a layer this key did not build (the designer's own) refuses the batch: a re-send removes only what it built.
// A lock of the designer's is kept as every other write keeps it (locks.ts): one on a node to be removed, or on a layer in
// it, refuses the batch, and so does one around a frame that gains or reorders a child (lockProblems); a locked node whose
// own values change waits for the designer, named (updatedNodes). The stored spec of step 4 is not one of its values: it is
// this plugin's record, which Figma shows nowhere, so a re-send that sets nothing else on a locked node (a handle gained)
// restamps it with no card (decision 27, #443).
//
// A component spec (a COMPONENT or COMPONENT_SET root) is keyed by its name (component-build.ts): the one local component
// of that name a write made is its earlier result. A set's variants pair by handle, name, then order (tree-diff.ts), so a
// renamed variant keeps its node; all are renamed in one step, before a new variant is built (variant-names.ts). Its property
// definitions and its layers' wiring are brought to the new spec too: each reference that goes is unwired before the
// patches (unwireGoing), a field that stays bound is never patched (it follows the property's default), definitions are
// added and edited and new references wired after the builds (syncComponent), and a definition the spec drops is
// deleted after the batch's removals, last of all (writes.ts).
//
// The reply is the root id and the key, and only what changed: the nodes updated (id, handle, fields), how many nodes
// were built and removed, the ids of new handles — `unchanged: true` when the spec is the one sent last time.
import type { AppliedWrite, HandEditedLayer, HandEditList, WriteImpactStep, WriteOp } from "../../bridge/src/commands.ts";
import { checkPatch, type PatchSet } from "../../bridge/src/patch-spec.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import { ownSpec, planUpdate, type ChildOrder, type ExtraField, type OldNode, type Plan } from "../../bridge/src/tree-diff.ts";
import { movedBySpec, straysOf, type Stray } from "../../bridge/src/tree-stray.ts";
import { fontOf, nodeKind, type TreeFont, type TreeNodeSpec } from "../../bridge/src/tree-spec.ts";
import { keyBuilt, PARENT_DATA, readIndex, readOld, SPEC_DATA, stampNode } from "./keyed-store";
import { applyPatch, fontsToKeep, keepText, readText, resolvePatchNode, restoring, type PatchTarget } from "./patch";
import { asLeft, backFrom, guarded, ShownChanged, stillAsShown } from "./card-guard";
import { carriedFrom, carryOver, cut, editsSaid, firstEdits, insideEdits, linksLost, listOn, lostBy, namesOf, notesLost, propEdits, short, stylesToLookUp, swapsToLookUp, valuesOf, type Carried, type HeldProps, type HeldStyles, type StyleOf } from "./hand-edits";
import { DECORATION, LETTER_SPACING, LINE_HEIGHT, TEXT_CASE } from "./text-runs";
import { buildSubtree, checkMade, createdCount, madeFrom, madeNodes, newMade, placeAgain, stampAll, standing, type TreeTarget } from "./tree";
import { componentKey, componentRootOf } from "../../bridge/src/component-spec.ts";
import { arrangeVariants, componentReply, defsChange, existingComponent, leaveBound, planDefs, planWiring, syncComponent, textsFollowing, unwireGoing, type DefsPlan } from "./component-build";
import { newRestorePass, opSaid, RestoreStopped, type Change, type OpProblem } from "./write-batch";
import { addField, addSize, boundId, fieldTo, keptSentence, quoted, resizeTo, sizeTo, sizingField, sizingTo, watch, type Field } from "./kept";
import { resolveRefs, treeUses } from "./tree-refs";
import { goneFrom, inDocument, nodeById, putAt, stillInDocument, stillToRestore, takeBack } from "./node-lookup";
import { pageHolding } from "./places";
import { matchByName } from "../../bridge/src/name-match.ts";
import { idLike } from "../../bridge/src/place-spec.ts";
import { followersOf, mainComponentOf } from "./sources";
import { intoLocked, lockedAround, refuseIntoLocked, stillUnlocked } from "./locks";
import { layersTaken } from "./session";
import { renameVariants, variantNamesProblem, type VariantNames } from "./variant-names";

/** A createTree op that updates the result its key names. */
export interface KeyedUpdate {
  key: string;
  root: FrameNode | ComponentNode | ComponentSetNode;
  /** a component spec: its name, and what its property definitions need to equal the spec's */
  component?: { name: string; defs: DefsPlan } | undefined;
  plan: Plan<SceneNode>;
  /** the resolved patch of each update that has one, by its index in `plan.updates` */
  patches: Map<number, PatchTarget>;
  /** what each text built anew takes over from the one it replaces, by its index in `plan.builds` (hand-edits.ts) */
  carried: Map<number, Carried>;
  /** what the designer set by hand on each layer built anew that the new one will not have, by its index in `plan.builds`:
   *  on the layer itself, by their name for each (`lost`), and how many layers inside it they changed (`inside`). The card
   *  and the reply say it (lossesOf, #320) */
  loses: Map<number, Loss>;
  /** the reply's sentence for each layer built anew that loses or carries over something, by its index in `plan.builds` */
  said: ReadonlyMap<number, string>;
  /** the layers changed by hand, read when it is called: once the batch is to run, before its first op (writes.ts) */
  readHands: () => Promise<HandEditList | null>;
  /** what was set by hand since on a layer it removes, and would go unsaid (stillAsPlanned) */
  late: () => string | null;
  /** the paints each text built anew took its colour from, as they were then, by its index in `plan.builds` */
  painted: Map<number, string>;
  hands?: HandEditList | null;
  /** the ids of every layer the update's removals take, as it was planned: all it may remove (checkRemoval) */
  goes: ReadonlySet<string>;
  /** what the reply says of the layers built again in their frame because they were moved to another one (strays) */
  strayed: string[];
  /** the frame each node of the result was in when the update was planned, by id */
  frames: ReadonlyMap<string, string>;
  /** a set's variants as this update renamed them, once it has (variant-names.ts) */
  names?: VariantNames;
}

/** What a layer built anew loses (KeyedUpdate.loses). Of the hand edits: on it, by the name of each (`lost`), and on how
 *  many layers inside it (`inside`). And its prototype links and annotations, which nothing recorded tells apart by who made
 *  them, the designer or a write (hand-edits.ts linksLost, notesLost): whether it has some (`linked`, `noted`) and how many
 *  layers inside it do (`linkedInside`, `notedInside`). */
export interface Loss { lost: string[]; inside: number; linked: boolean; linkedInside: number; noted: boolean; notedInside: number }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const label = (n: BaseNode): string => "'" + n.name + "' (" + n.id + ")";
const listed = (xs: readonly string[]): string => (xs.length > 1 ? xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1] : xs.join(""));
/** "on it (font size and line height) and on 2 layers inside it": where a loss is. */
const lossWhere = (l: Loss): string => [...(l.lost.length ? ["on it (" + listed(l.lost) + ")"] : []), ...(l.inside ? ["on " + l.inside + (l.inside === 1 ? " layer" : " layers") + " inside it"] : [])].join(" and ");
/** Whether a loss holds a hand edit. */
const byHand = (l: Loss): boolean => l.lost.length > 0 || l.inside > 0;
/** "on it and on 2 layers inside it"; "" when neither. */
const where = (on: boolean, inside: number): string => [...(on ? ["on it"] : []), ...(inside ? ["on " + inside + (inside === 1 ? " layer" : " layers") + " inside it"] : [])].join(" and ");
/** What a loss takes that no spec makes: its name, where it is, and the op that makes it again. */
const unmade = (l: Loss): Array<{ what: string; at: string; by: string }> => [{ what: "prototype links", at: where(l.linked, l.linkedInside), by: "`setReactions`" }, { what: "annotations", at: where(l.noted, l.notedInside), by: "`annotate`" }].filter((x) => x.at !== "");
/** What the layer `name`, built anew, loses, in a sentence the card, the dry run and the reply all say; null: nothing. */
function lossSaid(layer: string, l: Loss): string | null {
  const hand = byHand(l), [a, b] = unmade(l);
  if (!hand && !a) return null;
  const again = !a ? "" : "the " + (!b ? a.what + " " + a.at : a.at === b.at ? a.what + " and " + b.what + " " + a.at : a.what + " " + a.at + " and the " + b.what + " " + b.at);
  return cut(layer) + " is built anew" + (hand ? ", and what was set by hand " + lossWhere(l) + " is lost" : "") + (again ? (hand ? "; " : ", and ") + again + " are not made again, whoever made them" : "");
}
/** The same for the agent, in the dry run and the reply's `warnings`: where the spec has the layer, its id, why it is built
 *  anew, what to send again, and what a text takes over from the old one. The new id is the reply's alone (`rebuilt`). */
function rebuildsSaid(plan: Plan<SceneNode>, carried: ReadonlyMap<number, Carried>, loses: ReadonlyMap<number, Loss>): Map<number, string> {
  const out = new Map<number, string>();
  for (const [i, b] of plan.builds.entries()) {
    const from = b.replaces, c = carried.get(i), l = loses.get(i);
    if (!from) continue;
    const loss = l ? lossSaid(from.name, l) : null;
    const kept = c ? [...(c.words !== undefined ? ["the words " + quoted(c.words)] : []), ...(c.colour ? ["the colour"] : []), ...(c.name !== undefined ? ["the name"] : [])] : [];
    if (loss === null && !kept.length) continue;
    out.set(i, b.path + " (" + from.id + ", " + (b.why || "it changed") + "): " + (loss !== null ? loss : cut(from.name) + " is built anew") + (l && unmade(l).length ? " (send them again with " + unmade(l).map((x) => x.by).join(" and ") + ")" : "") +
      (kept.length ? "; it keeps " + listed(kept) + " the designer gave it by hand" : ""));
  }
  return out;
}

/** The most layers a card names for what they lose. */
const LOSSES_SAID = 5;
/** For the review card (#320): each layer the update builds anew whose hand edits the new one will not have, a sentence
 *  each, in plain words and by the layer's name. The designer approves the update on the card, so what it costs them is
 *  said there, not only in the agent's reply. */
export function lossesOf(u: KeyedUpdate): string[] {
  const out: string[] = [];
  const said: Loss[] = [];
  for (const [i, l] of u.loses) {
    const b = u.plan.builds[i];
    const from = b ? b.replaces : null;
    if (!from || !inDocument(from)) continue;
    const loss = lossSaid(from.name, l);
    if (loss === null) continue;
    out.push(loss);
    said.push(l);
  }
  // A card's line stays readable: the first few by name, the rest counted (the reply's warnings name each).
  if (out.length > LOSSES_SAID) {
    const more = said.slice(LOSSES_SAID);
    const what = [...(more.some(byHand) ? ["what was set on them by hand"] : []), ...["prototype links", "annotations"].filter((w) => more.some((l) => unmade(l).some((x) => x.what === w))).map((w) => "their " + w)].join(" or ");
    return [...out.slice(0, LOSSES_SAID), more.length + " more layer" + (more.length === 1 ? "" : "s") + " built anew lose " + what];
  }
  return out;
}
/** Every node of an earlier result, by the file's node. */
function oldNodes(old: OldNode<SceneNode>, out: Map<SceneNode, OldNode<SceneNode>> = new Map<SceneNode, OldNode<SceneNode>>()): Map<SceneNode, OldNode<SceneNode>> {
  out.set(old.ref, old);
  for (const c of old.children) oldNodes(c, out);
  return out;
}
/** The ids of the text styles to look up before what was changed by hand can be told (hand-edits.ts stylesToLookUp): those
 *  of every text whose stored spec names a style the new one does not. */
function stylesWanted(old: OldNode<SceneNode>, styleOf: StyleOf, out: string[] = []): string[] {
  for (const id of stylesToLookUp(old.ref, old.spec, styleOf)) if (out.indexOf(id) < 0) out.push(id);
  for (const c of old.children) stylesWanted(c, styleOf, out);
  return out;
}
/** What was looked up before the hand edits of a result can be told (hand-edits.ts). */
interface Held { styles: HeldStyles; props: HeldProps }
/** The hand edits on an instance that its spec's own fields do not say: its properties, and what it overrides. */
function instanceEdits(n: InstanceNode, s: TreeNodeSpec, held: Held): string[] {
  return propEdits(n, s, held.props).concat(insideEdits(n, s) || []);
}
/** The main components of a result's instances, and the components their swap properties show. */
async function lookUpProps(old: OldNode<SceneNode>): Promise<HeldProps> {
  const mains = new Map<string, ComponentNode>(), swaps = new Map<string, readonly string[] | null>();
  const instances = [...oldNodes(old).values()].map((o) => [o.ref, o.spec] as const).filter((x): x is readonly [InstanceNode, TreeNodeSpec] => x[0].type === "INSTANCE");
  await Promise.all(instances.map(async ([n]) => {
    try { const main = await n.getMainComponentAsync(); if (main) mains.set(n.id, main); } catch { /* then its defaults cannot be told */ }
  }));
  const held: HeldProps = { mains, swaps };
  const ids = new Set(instances.filter(([n]) => !n.removed).flatMap(([n, s]) => swapsToLookUp(n, s, held)));
  await Promise.all([...ids].map(async (id) => {
    let c: BaseNode | null = null;
    try { c = await nodeById(id); } catch { c = null; }
    swaps.set(id, c && c.type === "COMPONENT" ? namesOf(c) : null);
  }));
  return held;
}
/** A result as it is now and its update to `spec`, for the write and its dry run alike. Null: it was deleted meanwhile; no
 *  `plan`: its stored spec cannot be read. */
async function readPlan(root: SceneNode, key: string, spec: TreeNodeSpec, styleOf: StyleOf): Promise<{ old: OldNode<SceneNode>; plan: Plan<SceneNode>; held: Held } | { plan: null } | null> {
  let old = readOld(root, key);
  // A text in a text style the new spec no longer names: the batch did not
  // resolve that style, so the ones the text is in are looked up here, and what was set by hand over them can be told
  // (#320). The result is read and planned again after the wait: nothing read before it is used.
  // (Its instances' main components too, for what their properties show while nobody sets them.)
  const styles = new Map<string, TextStyle | null>();
  const wanted = old ? stylesWanted(old, styleOf) : [];
  const instances = old ? [...oldNodes(old).keys()].some((n) => n.type === "INSTANCE") : false;
  let props: HeldProps = { mains: new Map(), swaps: new Map() };
  if (old && (wanted.length || instances)) {
    if (instances) props = await lookUpProps(old);
    const got = await Promise.all(wanted.map((id) => figma.getStyleByIdAsync(id).then((st) => (st && st.type === "TEXT" ? st : null), () => null)));
    wanted.forEach((id, i) => { const st = got[i]; styles.set(id, st === undefined ? null : st); });
    if (!inDocument(root)) return null;
    old = readOld(root, key);
  }
  return old ? { old, plan: planUpdate(old, spec), held: { styles, props } } : { plan: null };
}
/** What goes with one layer: the hand edits on it, its prototype links, its annotations. */
interface Gone { lost: string[]; linked: boolean; noted: boolean }
/** What a layer built anew takes over from the one it replaces (or why it cannot: `stuck`), and what goes with that one and
 *  with each layer of the spec inside it, by id. */
interface BuildRead { carried: Carried | null; stuck: { problem: string; way: string } | null; on: Gone; below: Map<string, Gone> }
type Anew = Plan<SceneNode>["builds"][number];
/** `o`'s links and annotations, beside the hand edits `lost`. */
const goneOf = (n: SceneNode, s: TreeNodeSpec, held: Held, lost: string[]): Gone => ({ lost, linked: linksLost(n, s), noted: notesLost(n, s, held.props.mains.get(n.id)) });
/** What was set by hand on one layer of a result: whatever of it is other than its spec made it, not only what a pairing
 *  looks at (`edited`). A set's frame is Figma's own (combineAsVariants), and laid out again with its variants: not held to
 *  the spec. */
function editsOn(n: SceneNode, s: TreeNodeSpec, styleOf: StyleOf, held: Held, edits?: OldNode<SceneNode>["edits"]): string[] {
  const out = n.type === "COMPONENT_SET" ? [] : editsSaid(n, s, styleOf, held.styles, false, edits);
  if (n.type === "INSTANCE") for (const e of instanceEdits(n, s, held)) if (out.indexOf(e) < 0) out.push(e);
  return out;
}
/** (`again`: read anew, not as the plan's reading of the result has it.) */
function readBuild(from: SceneNode, was: TreeNodeSpec, b: Anew, o: OldNode<SceneNode> | undefined, styleOf: StyleOf, held: Held, again = false): BuildRead {
  const below = new Map<string, Gone>();
  const walk = (x: OldNode<SceneNode>): void => {
    for (const c of x.children) {
      if (c.ref.removed) continue;
      const g = goneOf(c.ref, c.spec, held, editsOn(c.ref, c.spec, styleOf, held, again ? undefined : c.edits || []));
      if (g.lost.length || g.linked || g.noted) below.set(c.ref.id, g);
      walk(c);
    }
  };
  if (from.type === "TEXT" && nodeKind(b.spec) === "TEXT") {
    const c = carriedFrom(from, was, b.spec, styleOf, held.styles), stuck = c && "problem" in c ? c : null, carried = c && !("problem" in c) ? c : null;
    return { carried, stuck, on: goneOf(from, was, held, (carried && carried.lost) || []), below };
  }
  // Any other layer built anew takes nothing over: what was set by hand on it, in it (the layers of the spec below
  // it, an instance's own), goes with the old one.
  const lost = lostBy(from, was, nodeKind(b.spec) === nodeKind(was) ? b.spec : null, styleOf, held.styles);
  if (from.type === "INSTANCE") {
    // A property the new one is given the same value of is not lost.
    const given = nodeKind(b.spec) === "INSTANCE" ? propEdits(from, { ...was, props: { ...was.props, ...b.spec.props } }, held.props) : null;
    for (const e of instanceEdits(from, was, held)) if (lost.indexOf(e) < 0 && !(given && e.indexOf("property ") === 0 && given.indexOf(e) < 0)) lost.push(e);
  }
  if (o) walk(o);
  return { carried: null, stuck: null, on: goneOf(from, was, held, lost), below };
}
/** What each layer `plan` builds anew carries over from the one it replaces, and what of that one is lost; why one cannot be
 *  built anew (`problems`). `reads`: each one's, by its index in `plan.builds`. */
function readLosses(old: OldNode<SceneNode>, plan: Plan<SceneNode>, styleOf: StyleOf, held: Held): { carried: Map<number, Carried>; loses: Map<number, Loss>; problems: string[]; reads: Map<number, BuildRead> } {
  const carried = new Map<number, Carried>();
  const loses = new Map<number, Loss>();
  const reads = new Map<number, BuildRead>();
  const problems: string[] = [];
  const olds = oldNodes(old);
  for (const [i, b] of plan.builds.entries()) {
    const from = b.replaces;
    if (!from || !b.was) continue;
    const r = readBuild(from, b.was, b, olds.get(from), styleOf, held);
    reads.set(i, r);
    if (r.stuck) { problems.push(b.path + ": " + label(from) + " has to be built anew (" + (b.why || "it changed") + "), but " + r.stuck.problem + "; " + r.stuck.way + ", then send it again"); continue; }
    if (r.carried) carried.set(i, r.carried);
    const count = (is: (g: Gone) => boolean): number => [...r.below.values()].filter(is).length;
    const l: Loss = { lost: r.on.lost, inside: count((g) => g.lost.length > 0), linked: r.on.linked, linkedInside: count((g) => g.linked), noted: r.on.noted, notedInside: count((g) => g.noted) };
    if (byHand(l) || unmade(l).length) loses.set(i, l);
  }
  return { carried, loses, problems, reads };
}
/** The paints a text shows, character by character, to compare. */
const paintsOn = (n: TextNode): string => JSON.stringify(n.getStyledTextSegments(["fills", "fillStyleId"]));
/** What a layer about to go has that goes with it: what stands behind each hand edit that would be lost, by its word, and
 *  each link and annotation. */
interface Stand { n: SceneNode; values: Readonly<Record<string, string>>; links: readonly string[]; notes: readonly string[] }
/** That of every layer of the spec `plan` removes, by id, each read once; `reads`: readBuild's of each layer built anew. */
function standsOf(old: OldNode<SceneNode>, plan: Plan<SceneNode>, reads: ReadonlyMap<number, BuildRead>, styleOf: StyleOf, held: Held): Map<string, Stand> {
  const olds = oldNodes(old), out = new Map<string, Stand>();
  const read = (o: OldNode<SceneNode>, lost: (o: OldNode<SceneNode>) => readonly string[]): void => {
    if (o.ref.removed) return;
    const n = o.ref;
    out.set(n.id, { n, values: valuesOf(n, o.spec, lost(o), readText), links: listOn(n, "reactions"), notes: listOn(n, "annotations") });
    for (const c of o.children) read(c, lost);
  };
  for (const [i, r] of reads) {
    const b = plan.builds[i], o = b && b.replaces ? olds.get(b.replaces) : undefined;
    if (o) read(o, (x) => { const g = x === o ? r.on : r.below.get(x.ref.id); return g ? g.lost : []; });
  }
  for (const r of plan.removals) { const o = olds.get(r); if (o) read(o, (x) => editsOn(x.ref, x.spec, styleOf, held)); }
  return out;
}
/** What was set by hand since the update was planned, and would go with a layer about to be removed without a word: the
 *  layer and what of it, or null. Asked right before the removals, with no await between (writes.ts). Each layer is held to
 *  what it was as the update was planned (`stood`), by value: an edit, a link or a note the plan had read is carried over or
 *  said, another value of it is not. The batch's own ops change nothing on these layers, but for one they moved out (which
 *  stays) and the size of one that follows its frame's. */
function lateEdit(old: OldNode<SceneNode>, plan: Plan<SceneNode>, reads: ReadonlyMap<number, BuildRead>, stood: ReadonlyMap<string, Stand>, painted: ReadonlyMap<number, string>, styleOf: StyleOf, held: Held): string | null {
  const olds = oldNodes(old), again = new Map<number, BuildRead>();
  const pinned = (n: SceneNode): boolean => "constraints" in n && (n.constraints.horizontal !== "MIN" || n.constraints.vertical !== "MIN");
  const added = (now: readonly string[], was: readonly string[]): boolean => now.some((x) => was.indexOf(x) < 0);
  const more = (now: Stand, was: Stand): string[] => [...Object.keys(now.values).filter((w) => (Object.prototype.hasOwnProperty.call(was.values, w) ? now.values[w] !== was.values[w] : !(w === "size" && pinned(now.n)))),
    ...(added(now.links, was.links) ? ["prototype links"] : []), ...(added(now.notes, was.notes) ? ["annotations"] : [])];
  const say = (n: SceneNode, what: readonly string[]): string => cut(n.name) + " (" + n.id + "): " + listed(what);
  const inside = (n: SceneNode, top: SceneNode): boolean => { let p: BaseNode | null = n; while (p && p !== top) p = p.parent; return p === top; };
  for (const [i, was] of reads) {
    const b = plan.builds[i], from = b ? b.replaces : null;
    if (!b || !b.was || !from || !inDocument(from)) continue;
    const now = readBuild(from, b.was, b, olds.get(from), styleOf, held, true);
    again.set(i, now);
    const a: Carried = was.carried || {}, c: Carried = now.carried || {};
    const other = [...(c.words !== a.words || now.stuck ? ["words"] : []), ...(c.colour !== a.colour || (from.type === "TEXT" && painted.has(i) && painted.get(i) !== paintsOn(from)) ? ["colour"] : []), ...(c.name !== a.name ? ["name"] : [])];
    if (other.length) return say(from, other);
  }
  const tops = goingOf(plan).filter(inDocument);
  for (const [id, now] of standsOf(old, plan, again, styleOf, held)) {
    const was = stood.get(id), what = was ? more(now, was) : [];
    if (what.length && tops.some((t) => inside(now.n, t))) return say(now.n, what);
  }
  return null;
}
/** Throws when the designer set something by hand, since the update was planned, on a layer it is about to remove. */
export function stillAsPlanned(u: KeyedUpdate): void {
  const late = u.late();
  if (late !== null) throw new Error("the spec with key '" + u.key + "' replaces or drops a layer that was changed by hand while the write ran, " + late + "; nothing was removed, send it again");
}

const TYPE_WORDS: Readonly<Record<string, readonly (keyof TreeFont)[]>> = { font: ["family", "weight", "variationSettings"], "font size": ["size"], "line height": ["lineHeight"], "letter spacing": ["letterSpacing"], "letter case": ["case"], "underline or strikethrough": ["decoration"] };
const SET_BY: Readonly<Record<string, readonly (keyof PatchSet)[]>> = {
  words: ["text", "runs"], colour: ["fills"], stroke: ["strokes"], effects: ["effects"], "corner radius": ["radius"], size: ["box", "widthMode", "heightMode", "autoResize"], "auto-layout": ["layout"], truncation: ["autoResize"],
  name: ["name"], visibility: ["hidden"], opacity: ["opacity"],
};
const TOKENS_BY: Readonly<Record<string, readonly (keyof NonNullable<PatchSet["tokens"]>)[]>> = {
  colour: ["fills"], stroke: ["strokes", "strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight"], "corner radius": ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"],
  size: ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight"], "auto-layout": ["itemSpacing", "counterAxisSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"], opacity: ["opacity"],
};
const STYLE_BY: Readonly<Record<string, "fill" | "stroke" | "effect">> = { colour: "fill", stroke: "stroke", effects: "effect" };
const EXTRA_BY: Readonly<Record<string, ExtraField>> = { size: "sizeLimits", clipping: "clip" };
const differ = (f: { from: TreeFont; to: TreeFont } | undefined, keys: readonly (keyof TreeFont)[]): boolean => !!f && keys.some((k) => JSON.stringify(f.from[k]) !== JSON.stringify(f.to[k]));
/** Whether the update `u` of a kept layer sets what the designer calls `word` (hand-edits.ts editsSaid), or a part of it. */
function setsWord(u: Plan<SceneNode>["updates"][number], word: string): boolean {
  const set: PatchSet = u.set || {}, tokens = set.tokens || {}, styles = set.styles || {};
  const type = Object.prototype.hasOwnProperty.call(TYPE_WORDS, word) ? TYPE_WORDS[word] : undefined;
  if (type) return styles.text !== undefined || differ(u.font, type);
  // A raw font takes a text out of a style it was put in.
  if (word === "text style") return styles.text !== undefined || differ(u.font, Object.keys(TYPE_WORDS).flatMap((k) => TYPE_WORDS[k] || []));
  if (word === "paragraph spacing" || word === "paragraph indent") return styles.text !== undefined;
  if (word === "alignment") return differ(u.font, ["align", "valign"]);
  const style = STYLE_BY[word], extra = EXTRA_BY[word];
  return (SET_BY[word] || []).some((k) => set[k] !== undefined) || (TOKENS_BY[word] || []).some((k) => tokens[k] !== undefined) || (style !== undefined && styles[style] !== undefined) || (extra !== undefined && u.extras.indexOf(extra) >= 0);
}
/** How long the layers are read for the list before Figma gets a turn. */
const READ_MS = 50;
const NOT_READ = "changes inside a drawing (`svg`) or a copy (`clone`), an instance swapped for another component, a variable font's axis alone, and a layer's place and order in its frame";
/** Every layer of a result that is other than the spec it was last built from, and what its update does with each change
 *  (#558): a kept layer's stays unless the update sets that field, one built anew has what it carries over, one that goes
 *  has nothing. One the new spec makes too is not listed. Null when there is none. Each layer is read once, and Figma gets
 *  its turn back after every READ_MS of it: a large design never stands still for the list. */
async function handsOf(old: OldNode<SceneNode>, plan: Plan<SceneNode>, carried: ReadonlyMap<number, Carried>, loses: ReadonlyMap<number, Loss>, goes: ReadonlySet<string>, styleOf: StyleOf, held: Held): Promise<HandEditList | null> {
  const updates = new Map(plan.updates.map((u) => [u.ref, u] as const));
  const builds = new Map<SceneNode, number>();
  plan.builds.forEach((b, i) => { if (b.replaces) builds.set(b.replaces, i); });
  const layers: HandEditedLayer[] = [];
  const read = (o: OldNode<SceneNode>): void => {
    const n = o.ref;
    const edits = editsOn(n, o.spec, styleOf, held, o.edits || []);
    if (edits.length) {
      const keeps: string[] = [], replaces: string[] = [], gone: string[] = [];
      const i = builds.get(n), u = updates.get(n);
      if (i !== undefined) {
        const c = carried.get(i), l = loses.get(i);
        if (c) keeps.push(...(c.words !== undefined ? ["words"] : []), ...(c.colour ? ["colour"] : []), ...(c.name !== undefined ? ["name"] : []));
        if (l) gone.push(...l.lost);
      } else if (goes.has(n.id)) gone.push(...edits);
      else if (!u) keeps.push(...edits);
      else {
        let after: string[] | null = null, first: string[] | null = null;
        // Its properties now: every one the spec gives a value is set again with the one that changes (`reset`).
        const inst = n.type === "INSTANCE" ? n : null, sets = !!u.set && !!u.set.props;
        const props = inst ? propEdits(inst, o.spec, held.props) : [], then = inst && sets ? propEdits(inst, u.spec, held.props) : props;
        const reset = inst && sets ? propEdits(inst, u.spec, held.props, true) : [];
        for (const e of edits) {
          if (props.indexOf(e) >= 0) {
            if (then.indexOf(e) >= 0) (reset.indexOf(e) >= 0 ? replaces : keeps).push(e);
          } else if (setsWord(u, e)) {
            if (!after) after = editsSaid(n, u.spec, styleOf, held.styles, true);
            if (after.indexOf(e) >= 0) replaces.push(e);
          } else if (n.type === "TEXT" && u.set && u.set.text !== undefined && (e === "colour" || e === "link" || e === "list" || e === "text style" || TYPE_WORDS[e])) {
            if (!first) first = firstEdits(n, o.spec, styleOf, held.styles);
            (first.indexOf(e) >= 0 ? keeps : gone).push(e);
          } else keeps.push(e);
        }
      }
      if (keeps.length || replaces.length || gone.length) layers.push({ id: n.id, name: short(n.name), ...(keeps.length ? { keeps } : {}), ...(replaces.length ? { replaces } : {}), ...(gone.length ? { loses: gone } : {}) });
    }
  };
  let since = Date.now();
  for (const o of oldNodes(old).values()) {
    // One Figma will not read is left out: what is said of a layer never stops the write that asks.
    try { if (!o.ref.removed) read(o); } catch { /* left out */ }
    if (Date.now() - since < READ_MS) continue;
    await new Promise<void>((go) => { setTimeout(go, 0); });
    since = Date.now();
  }
  return layers.length ? { layers, notRead: NOT_READ } : null;
}
/** The live result the document holds for `key`, its page loaded; null when there is none (never built, or gone). */
async function findResult(key: string): Promise<FrameNode | null> {
  const id = readIndex(key);
  if (!id) return null;
  const n = await nodeById(id);
  if (!n || n.type !== "FRAME" || n.removed || !keyBuilt(n, key)) return null;
  // Deleted while its page loaded (node-lookup.ts): there is no result, as if it had gone before the batch.
  return (await loadPageOf(n)) && inDocument(n) ? n : null;
}
/** Load the page `n` is on (dynamic-page: before its children are read); false when it is on none. */
async function loadPageOf(n: BaseNode): Promise<boolean> {
  let p: BaseNode | null = n.parent;
  while (p && p.type !== "PAGE") p = p.parent;
  if (!p || p.type !== "PAGE") return false;
  await p.loadAsync();
  return true;
}
/** Figma's cap on one plugin data entry (100 kB), less room for the key. */
const MAX_STAMP_BYTES = 99000;
/** `s`'s size in UTF-8 bytes. */
function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
    else n += 3;
  }
  return n;
}
/** Every node of a keyed spec whose own fields are too big to store on it, by path. */
function oversized(s: TreeNodeSpec, path: string, out: string[]): string[] {
  const bytes = utf8Bytes(JSON.stringify(ownSpec(s)));
  if (bytes > MAX_STAMP_BYTES) out.push(path + ": its own fields are " + bytes + " bytes, more than a keyed spec can store on a node (" + MAX_STAMP_BYTES + "); shorten its text, or leave out the key");
  (s.children || []).forEach((c, i) => oversized(c, path + ".children[" + i + "]", out));
  return out;
}

/** The first layer at or below `n` (not inside an instance) that `key` did not build, or null. */
function foreignIn(n: SceneNode, key: string): SceneNode | null {
  // A copy the designer made of one of the key's nodes carries its stamp, with the original's id: theirs, not the key's.
  if (!keyBuilt(n, key)) return n;
  // Every container but an instance (whose layers are its component's): a copy brings groups and other containers in.
  if (n.type === "INSTANCE" || !("children" in n)) return null;
  for (const c of n.children) {
    const f = foreignIn(c, key);
    if (f) return f;
  }
  return null;
}

/** Record on each kept node the frame the plan has it in (`frames`, by node id), not the one it is in now: an op of the same
 *  batch may have moved it since. Its Change puts the old record back. */
function recordFrames(plan: Plan<SceneNode>, frames: ReadonlyMap<string, string>, changes: Change[]): void {
  const todo: Array<readonly [SceneNode, string, string]> = [];
  for (const { ref: n } of plan.kept) {
    const was = n.getPluginData(PARENT_DATA), now = frames.get(n.id);
    if (now !== undefined && was !== now) todo.push([n, was, now]);
  }
  if (!todo.length) return;
  changes.push({ applied: {}, kind: "stored spec", what: "the frames recorded on an earlier result", restore() { for (const [n, was] of todo) if (!n.removed) n.setPluginData(PARENT_DATA, was); } });
  for (const [n, , now] of todo) n.setPluginData(PARENT_DATA, now);
}
/** The frame each node of an earlier result is in, by id. */
function framesOf(old: OldNode<SceneNode>, out: Map<string, string> = new Map<string, string>()): Map<string, string> {
  for (const c of old.children) { out.set(c.ref.id, old.ref.id); framesOf(c, out); }
  return out;
}

/** The layers of a result moved out of the frame the new spec has them in (tree-stray.ts), of those the update takes away
 *  or takes for another one. `lost`: each changed by hand, which the update may not go on over, by whoever moved it: the
 *  designer in the file, or the new spec. `said`: each of the others the designer moved, built again in its frame, for the
 *  reply. */
function strays(old: OldNode<SceneNode>, spec: TreeNodeSpec, plan: Plan<SceneNode>): { lost: string[]; said: string[]; bySpec: ReadonlySet<SceneNode> } {
  const goes = new Set<string>(), stays = new Set<string>();
  for (const r of goingOf(plan)) for (const n of layersTaken(r)) goes.add(n.id);
  for (const k of plan.kept) stays.add(k.ref.id);
  const lost: string[] = [], said: string[] = [];
  const where = (s: Stray<SceneNode>): string => s.path + ": " + label(s.ref) + " is in " + (s.ref.parent ? label(s.ref.parent) : "no frame") + " now, not " + (s.home ? "in " + label(s.home) + " " : "") + "where the spec has it";
  // Outer ones first: a frame moved into one of its own can take that one back only once it is back itself.
  const depth = (s: Stray<SceneNode>): number => s.path.split(".children[").length;
  const found = straysOf(old, spec, plan), bySpec = new Set<SceneNode>();
  for (const s of found.sort((a, b) => depth(a) - depth(b))) {
    // Dropped but left in place (stamped with no node id): nothing of it goes.
    if (!goes.has(s.ref.id) && !stays.has(s.ref.id)) continue;
    if (s.edited) lost.push(where(s) + ", and it was changed by hand (or a layer in it was), so building it again there would lose that; " + (s.home
      ? "in a write of its own, move it back (`{op: \"move\", nodeId: \"" + s.ref.id + "\", parentId: \"" + s.home.id + "\"}`), or delete it if the change may go, then send the spec again"
      : "the frame it was in is gone, so send the spec with this layer where it is now, or in a write of its own delete it if the change may go, then send the spec again"));
    else said.push(where(s) + "; it was built again there and the moved one removed, with anything changed on it by hand that the plugin cannot tell");
  }
  for (const m of movedBySpec(old, spec, plan, found)) {
    if (!goes.has(m.ref.id) && !stays.has(m.ref.id)) continue;
    bySpec.add(m.ref);
    lost.push(m.path + ": the spec has " + label(m.ref) + " " + (m.to ? "in " + label(m.to) : "in a new frame") + " now, not in " + (m.ref.parent ? label(m.ref.parent) : "the frame it is in") +
      ", and it was changed by hand (or a layer in it was), so building it again there would lose that; " + (m.to
      ? "in a write of its own, move it there (`{op: \"move\", nodeId: \"" + m.ref.id + "\", parentId: \"" + m.to.id + "\"}`), or delete it if the change may go, then send the spec again"
      : "send the spec first with the new frame" + (m.handled ? " (without a `handle` that another layer still has)" : "") + " but each layer these errors name still where it is, then `move` " + m.ref.id + " into that frame in a write of its own, then send this spec again; or delete it in a write of its own if the change may go"));
  }
  return { lost, said, bySpec };
}

/** "leave `page` out", "leave `section` and `createSection` out": the placement fields of `fields` that `op` carries, to
 *  leave out (a create flag left in without its name is refused). */
function leaveOut(op: WriteOp, fields: readonly ("page" | "createPage" | "section" | "createSection")[]): string {
  const has = fields.filter((f) => op[f] !== undefined).map((f) => "`" + f + "`");
  return "leave " + (has.length > 1 ? has.slice(0, -1).join(", ") + " and " + has[has.length - 1] : has.join("")) + " out";
}

/** Whether name `ref` matches `item` alone among `items` (by id or by name, as a page or section is looked up). */
function onlyOne<T extends BaseNode>(ref: string, items: readonly T[], item: T): boolean {
  const m = matchByName(ref, items, (n) => n.name, (n) => [n.id]);
  return m.kind === "one" && m.item === item;
}

/**
 * For every createTree op of a batch whose spec carries a key the file already has a result for: plan the update and
 * resolve its patches, setting the op's target `update`. A key used by two ops of one batch, a `page` other than the
 * result's, and a node to be removed that holds the designer's own layers are refused, with the rest of the batch.
 */
export async function resolveKeyed(ops: readonly WriteOp[], targets: ReadonlyMap<number, TreeTarget>): Promise<{ problems: OpProblem[] }> {
  const problems: OpProblem[] = [];
  const seen = new Map<string, number>();
  const loaded = new Map<string, Promise<string | null>>();
  const loadFont = (f: FontName): Promise<string | null> => {
    const k = f.family + "|" + f.style;
    let p = loaded.get(k);
    if (!p) {
      p = figma.loadFontAsync(f).then(() => null, () => "font '" + f.family + " " + f.style + "' is not available in this file");
      loaded.set(k, p);
    }
    return p;
  };
  for (const [index, op] of ops.entries()) {
    // A component spec is keyed by its name (component-build.ts).
    const comp = op.op === "createTree" ? componentRootOf(op.tree) : null;
    if (op.op !== "createTree" || !isObj(op.tree) || (typeof op.tree.key !== "string" && !comp)) continue;
    const key = comp ? componentKey(comp.name) : String(op.tree.key);
    const what = comp ? "component '" + comp.name + "'" : "tree.key '" + key + "'";
    const bad = (message: string): void => { problems.push({ index, op: op.op, message }); };
    const first = seen.get(key);
    if (first !== undefined) { bad(comp ? "component '" + comp.name + "' is also made by ops[" + first + "]; one batch makes or updates a component once" : "tree.key '" + key + "' is also the key of ops[" + first + "]; one batch updates a result once"); continue; }
    seen.set(key, index);
    const t = targets.get(index);
    if (!t) continue; // refused for its page or fonts already
    // Checked before anything is built: a stamp that cannot be stored would fail the batch partway.
    const big = oversized(t.spec, "tree", []);
    if (big.length) { for (const m of big) bad(m); continue; }
    let root: FrameNode | ComponentNode | ComponentSetNode | null = null;
    if (comp) {
      const found = await existingComponent(comp.type, comp.name);
      if ("problem" in found) { bad(found.problem); continue; }
      if ("ours" in found && (await loadPageOf(found.ours)) && inDocument(found.ours)) root = found.ours;
    } else root = await findResult(key);
    if (!root) continue; // built fresh, and stamped
    // The text styles the new spec names (resolveTreeOps): what a styled text is held to (hand-edits.ts).
    const styleOf: StyleOf = (ref) => t.refs.textStyles.get(ref);
    const now = await readPlan(root, key, t.spec, styleOf);
    if (!now) { bad(what + ": its result was deleted while the update was planned; send the spec again"); continue; }
    // The page and section the op names, held across the result's page load (node-lookup.ts): gone, it is missing, never
    // read.
    const namedPage = op.page !== undefined ? t.dest.page.node : null;
    if (namedPage && goneFrom(namedPage, bad, "page")) continue;
    const namedSection = op.section !== undefined && t.dest.section ? t.dest.section.node : null;
    if (namedSection && goneFrom(namedSection, bad, "section")) continue;
    // An update stays where its result is: a page or section the op names must be the result's (one the batch would
    // make is not: nothing is made for an update).
    const on = pageHolding(root);
    if (op.page !== undefined && on && on !== t.dest.page.node) {
      // Its section too: left in, it would be looked for on the page the op then lands on.
      bad(what + ": its result " + label(root) + " is on page '" + on.name + "', not '" + t.dest.page.name + "'; an update stays where the result is — " + leaveOut(op, ["page", "createPage", "section", "createSection"]));
      continue;
    }
    const inSection = root.parent && root.parent.type === "SECTION" ? root.parent : null;
    const s = t.dest.section;
    if (op.section !== undefined && s && (!s.node || inSection !== s.node)) {
      // A section the batch would make shares no node with the result's, even when it has the same name (the result's
      // is on another page): said as a new one, where it would be, and the result's page to name instead.
      const away = on && on !== t.dest.page.node ? on : null;
      const where = inSection ? " is in section '" + inSection.name + "'" + (away ? " on page '" + away.name + "'" : "") : " is not in a section";
      const named = s.node ? ", not '" + s.name + "'" : ", but `section` '" + s.name + "' would be a new section on " + (t.dest.page.current ? "the current page '" : "page '") + t.dest.page.name + "'";
      // The other way there, when the op asks for a section to make: the result's page, and its section unless the op
      // names that already (naming the page alone would still ask for a section it does not have). The result on another
      // page means `page` was left out (one naming another page than the result's is refused above).
      // By name only when each name it would send matches the result's alone (on its page, and in the file), and its
      // section's name is not one that looks like an id (a link's 77-7: the wire refuses it with `createSection`, as a
      // name to make); else by its section's id, which names its page too (and is never a name to make: sent with no
      // `createSection`).
      const same = !!inSection && s.name === inSection.name;
      const page = !s.node && inSection
        ? idLike(inSection.name) || !(on && onlyOne(inSection.name, on.findAllWithCriteria({ types: ["SECTION"] }), inSection) && (!away || onlyOne(away.name, figma.root.children, away)))
          ? ", or name its section by its id: `section: '" + inSection.id + "'`" + (op.createSection === true ? " with no `createSection`" : "")
          : away
            ? same ? ", or name its page: `page: '" + away.name + "'`" : ", or name its section and its page: `section: '" + inSection.name + "', page: '" + away.name + "'`"
            : same ? "" : ", or name its section: `section: '" + inSection.name + "'`"
        : "";
      bad(what + ": its result " + label(root) + where + named + "; an update stays where the result is — " + leaveOut(op, ["section", "createSection"]) + page);
      continue;
    }
    if (!now.plan) { bad(what + ": the spec stored on its result " + label(root) + " cannot be read; " + (comp ? "give the component another name to build it again" : "give the spec another key to build it again")); continue; }
    const { old, plan, held } = now;
    const before = problems.length;
    const { carried, loses, problems: stuck, reads } = readLosses(old, plan, styleOf, held);
    const stood = standsOf(old, plan, reads, styleOf, held);
    for (const m of stuck) bad(m);
    const goes = new Set<string>();
    for (const r of goingOf(plan)) for (const n of layersTaken(r)) goes.add(n.id);
    const moved = strays(old, t.spec, plan);
    for (const m of moved.lost) bad(m);
    // A child that could be either of two layers, one of them changed by hand: going on could put that edit on the wrong
    // one, or drop it. Refused, with the way to say which is which.
    for (const u of plan.unsure) {
      if (u.refs.some((r) => moved.bySpec.has(r))) continue; // said above, with the way to keep it
      bad(u.path + (u.refs.length > 1 ? " could be any of " + u.refs.slice(0, 3).map(label).join(", ") + (u.refs.length > 3 ? " and " + (u.refs.length - 3) + " more" : "") : " shares only its place with " + u.refs.map(label).join("")) +
        ", and the designer changed " + (u.refs.length > 1 ? "one of them" : "it") + " by hand, so the update could put their edit on the wrong layer; send the spec sent last time again with a `handle` on each of these layers (it changes nothing), then send this one with the same handles");
    }
    for (const b of plan.builds) {
      if (!b.replaces) continue;
      const f = foreignIn(b.replaces, key);
      if (f) bad(b.path + ": " + label(b.replaces) + " is built anew (its type, component, font or a dropped property changed), but it holds " + label(f) + ", which this key did not build; move that layer out first");
    }
    for (const r of plan.removals) {
      const f = foreignIn(r, key);
      if (f) bad(what + ": " + label(r) + " is no longer in the spec, but it holds " + label(f) + ", which this " + (comp ? "component's spec" : "key") + " did not build; move that layer out, or keep the node in the spec");
    }
    for (const m of lockProblems(plan)) bad(what + ": " + m);
    const unreadable = variantNamesProblem(root, plan, ops.slice(0, index));
    if (unreadable !== null) bad(what + ": " + unreadable);
    // A component: its definitions and its layers' wiring planned first, so a patch never writes a field that stays bound
    // to a property (its text or visibility follows the property's default instead; Figma refuses the write).
    const owner = root;
    const defs = comp && owner.type !== "FRAME" ? planDefs(owner, old.spec, t.spec, plan.kept, t.refs, bad) : null;
    if (defs) {
      defs.wiring = planWiring(defs, plan.kept);
      leaveBound(plan, defs);
      // Each text is held across the earlier texts' font loads and its own (node-lookup.ts): gone, it is missing, never read.
      for (const n of textsFollowing(defs)) {
        if (goneFrom(n, bad, "node", what + ": ")) continue;
        const fonts = n.fontName === figma.mixed ? n.getRangeAllFontNames(0, n.characters.length) : [n.fontName];
        for (const f of fonts) {
          const m = await loadFont(f);
          if (goneFrom(n, bad, "node", what + ": ")) break;
          if (m) bad(what + ": " + label(n) + " follows a property whose default changes, and its " + m);
        }
      }
    }
    // A text whose font is set in place: the fonts it has now, as setting one of its fields needs them (the new one is
    // loaded with the spec's).
    for (const u of plan.updates) {
      if (!u.font || u.ref.type !== "TEXT" || goneFrom(u.ref, bad, "node", u.path + ": ")) continue;
      const fonts = await fontsToKeep(u.ref);
      for (const f of fonts) {
        const m = await loadFont(f);
        if (goneFrom(u.ref, bad, "node", u.path + ": ")) break;
        if (m) bad(u.path + " (" + label(u.ref) + "): it uses the " + m + ", so it cannot be changed");
      }
    }
    const patches = new Map<number, PatchTarget>();
    for (const [i, u] of plan.updates.entries()) {
      if (!u.set) continue;
      // Held across the earlier patches' awaits (their fonts): gone by now, it is missing, and its name is never read.
      if (goneFrom(u.ref, bad, "node", u.path + ": ")) continue;
      const say = (m: string): void => bad(u.path + " (" + label(u.ref) + "): " + m);
      const checked = checkPatch(u.set);
      if (checked.problems.length) { for (const m of checked.problems) say(m); continue; }
      // `later`: the checks that read the file as it is now run right before the patch applies, after the updates of
      // the frames above it.
      const p = await resolvePatchNode(u.ref, u.set, true, loadFont, say, undefined, true);
      if (!p) continue;
      if (u.set.layout) p.sized = [u.spec.widthMode, u.spec.heightMode];
      p.refs = t.refs; // every name the update uses is in the new spec, which resolveTreeOps resolved
      patches.set(i, p);
    }
    const painted = new Map<number, string>();
    if (problems.length === before) t.update = { key, root, plan, patches, carried, loses, said: rebuildsSaid(plan, carried, loses), readHands: () => handsOf(old, plan, carried, loses, goes, styleOf, held), late: () => lateEdit(old, plan, reads, stood, painted, styleOf, held), painted, goes, strayed: moved.said, frames: framesOf(old), ...(comp && defs ? { component: { name: comp.name, defs } } : {}) };
  }
  return { problems };
}

/** What a planned update may not do for the designer's locks, in the file as it is now: remove a locked node or one that
 *  holds a locked layer, and add or reorder a child in a locked frame. Each node once. */
export function lockProblems(plan: Plan<SceneNode>): string[] {
  const out: string[] = [];
  for (const [n, as] of [...plan.removals.map((r) => [r, "is no longer in the spec"] as const), ...plan.builds.map((b) => [b.replaces, "is built anew (" + (b.why || "it changed") + ")"] as const)]) {
    const wrong = n && inDocument(n) ? lockedRemoval(n) : null;
    if (n && wrong !== null) out.push(label(n) + " " + as + ", but " + wrong + ": the designer locked it, so a write removes nothing there (keep it as it is in the spec, or unlock it in Figma first)");
  }
  const said = new Set<string>();
  for (const p of [...plan.builds.map((b) => b.parent), ...plan.orders.map((o) => o.parent)]) {
    if (said.has(p.id) || !inDocument(p)) continue;
    said.add(p.id);
    const wrong = intoLocked(p, "the frame");
    if (wrong !== null) out.push("the spec adds or reorders layers, and " + wrong);
  }
  return out;
}
/** Why `n` may not be removed for a lock: on it or around it, or on a layer below it (an instance as one). Null: none. */
function lockedRemoval(n: SceneNode): string | null {
  const lock = lockedAround(n);
  if (lock) return lock.id === n.id ? "it is locked" : "it is inside the locked layer " + label(lock);
  const below = layersTaken(n).filter((x) => "locked" in x && x.locked)[0];
  return below ? "it holds the locked layer " + label(below) : null;
}

/** The one plan of a frame's new order: what the review names, what the locks guard and what is moved all come from it.
 *  The kept children take the places the kept children hold now, in spec order; `moved` are the ones that get another
 *  place, and the only layers of the file the reorder moves. Every other one (a kept child already in its place, the
 *  designer's own layers, one built anew's old node) stays, and what the update built goes in beside them (orderWith). */
function keptOrder(o: ChildOrder<SceneNode>): { base: SceneNode[]; moved: SceneNode[] } {
  const base = "children" in o.parent ? o.parent.children.slice() : [];
  const kept: SceneNode[] = [];
  for (const e of o.order) if ("ref" in e && base.indexOf(e.ref) >= 0) kept.push(e.ref);
  const slots = base.map((c, i) => (kept.indexOf(c) >= 0 ? i : -1)).filter((i) => i >= 0);
  const moved = kept.filter((n, k) => base[slots[k] as number] !== n);
  kept.forEach((n, k) => { base[slots[k] as number] = n; });
  return { base, moved };
}
/** The kept children that change place among a frame's spec children. */
export const movedIn = (o: ChildOrder<SceneNode>): SceneNode[] => keptOrder(o).moved;
/** keptOrder with the nodes the update built (each in the frame already) in their places: one built anew where a node
 *  the update replaces is (placeOf), else right before the next spec child, or last. */
function orderWith(o: ChildOrder<SceneNode>, built: readonly SceneNode[], replaced: ReadonlyArray<SceneNode | null>): { want: SceneNode[]; moves: Set<SceneNode> } {
  const { base, moved } = keptOrder(o);
  const fresh: SceneNode[] = [];
  for (const e of o.order) { const n = "build" in e ? built[e.build] : undefined; if (n && base.indexOf(n) >= 0) fresh.push(n); }
  const want = base.filter((c) => fresh.indexOf(c) < 0);
  const places = placeOf(o, want, built, replaced);
  let next = want.length; // where the spec child after this one is
  for (let k = o.order.length - 1; k >= 0; k--) {
    const e = o.order[k];
    if (!e) continue;
    if ("ref" in e) { const at = want.indexOf(e.ref); if (at >= 0) next = at; continue; }
    const n = built[e.build];
    if (!n || fresh.indexOf(n) < 0) continue;
    let after = -1; // the kept child before it
    for (let j = k - 1; j >= 0 && after < 0; j--) { const p = o.order[j]; if (p && "ref" in p) after = want.indexOf(p.ref); }
    const old = places.get(n);
    const was = old ? want.indexOf(old) : -1;
    if (was > after && was < next) next = was;
    want.splice(next, 0, n);
  }
  return { want, moves: new Set([...moved, ...fresh]) };
}
/** For each node built anew, the replaced node whose place in `want` it takes. Between two kept children the replaced
 *  nodes' places are shared out in spec order, as the kept children's are (keptOrder), so two that swap leave a layer
 *  of the designer's between them where it was. A node whose own old one is there comes before one from elsewhere, which
 *  gets a place left over between its neighbours, if there is one. */
function placeOf(o: ChildOrder<SceneNode>, want: readonly SceneNode[], built: readonly SceneNode[], replaced: ReadonlyArray<SceneNode | null>): Map<SceneNode, SceneNode> {
  const out = new Map<SceneNode, SceneNode>();
  const olds = new Set<SceneNode>();
  for (const e of o.order) { const old = "build" in e ? replaced[e.build] : null; if (old) olds.add(old); }
  if (!olds.size) return out;
  let from = -1; // the kept child before the run
  let run: Array<{ n: SceneNode; old: SceneNode }> = [];
  const close = (to: number): void => {
    const free = want.slice(from + 1, to).filter((c) => olds.has(c));
    const own = run.filter((r) => free.indexOf(r.old) >= 0);
    const places = free.filter((c) => own.some((r) => r.old === c));
    own.forEach((r, i) => { out.set(r.n, places[i] as SceneNode); });
    let last = -1; // the place in `free` the run has reached
    run.forEach((r, i) => {
      const mine = out.get(r.n);
      if (mine) { last = free.indexOf(mine); return; }
      const after = run.slice(i + 1).map((x) => out.get(x.n)).filter((x): x is SceneNode => !!x)[0];
      const c = free[last + 1];
      if (c && c !== after) { out.set(r.n, c); last++; }
    });
    run = [];
  };
  for (const e of o.order) {
    if ("ref" in e) { const at = want.indexOf(e.ref); if (at >= 0) { close(at); from = at; } continue; }
    const n = built[e.build], old = replaced[e.build];
    if (n && old) run.push({ n, old });
  }
  close(want.length);
  return out;
}
/** The nodes of the file whose own values a planned update sets, each once: the kept ones whose fields change or that
 *  change place, and in a component the ones it wires and the component itself when its definitions change. */
export function updatedNodes(plan: Plan<SceneNode>, defs?: DefsPlan | null): SceneNode[] {
  const out = new Set<SceneNode>();
  if (defs && defsChange(defs)) out.add(defs.owner);
  for (const u of plan.updates) if (u.set || u.extras.length || u.font) out.add(u.ref);
  for (const o of plan.orders) for (const n of movedIn(o)) out.add(n);
  if (defs) for (const n of defs.sets) out.add(n);
  if (defs) for (const w of defs.wiring) if (w.unwire.length || w.wire.length) out.add(w.ref);
  return [...out].filter(inDocument);
}

/** Throws when a node an update is about to remove now holds a layer its key did not build (one an op of the same batch,
 *  or the designer, put there since the batch was checked), or one of the key's own that was not in a node to be removed
 *  when the update was planned (moved there while the batch ran: a layer it just built, or one it keeps, would be lost
 *  and still reported). It is run on every removal before the first one. */
export function checkRemoval(u: KeyedUpdate, n: SceneNode): void {
  if (!inDocument(n)) return; // gone already: nothing of it is removed (writes.ts), and it is never read
  const f = foreignIn(n, u.key);
  if (f) throw new Error(label(n) + " is to be removed (the spec with key '" + u.key + "' no longer has it), but it now holds " + label(f) + ", which that key did not build; nothing was removed");
  const moved = layersTaken(n).filter((x) => !u.goes.has(x.id))[0];
  if (moved) throw new Error(label(n) + " is to be removed (the spec with key '" + u.key + "' no longer has it), but it now holds " + label(moved) + ", moved into it while the batch ran; nothing was removed — move that layer out if it is still there, and send the batch again");
  const lock = lockedRemoval(n);
  if (lock !== null) throw new Error(label(n) + " is to be removed (the spec with key '" + u.key + "' no longer has it), but " + lock + ": the designer locked it, so nothing was removed (unlock it in Figma first)");
}

/** The ids of every node of the file an update changes, builds in or reorders (its root included). */
export function touchedBy(u: KeyedUpdate): Set<string> {
  const out = new Set<string>([u.root.id]);
  for (const x of u.plan.updates) out.add(x.ref.id);
  for (const b of u.plan.builds) out.add(b.parent.id);
  for (const o of u.plan.orders) out.add(o.parent.id);
  for (const st of u.plan.stamps) out.add(st.ref.id);
  for (const h of u.plan.handles) out.add(h.ref.id);
  return out;
}

/** The ids of the existing layers a planned update changes, for the review's count (docs/write-plane-spec.md decision
 *  18): every kept node whose fields change, every kept node that changes place among its frame's spec children, and
 *  every node it removes (dropped, or built anew) with what this key built below it. Not the root when only its children
 *  change, nor a frame that only gains a child, nor a stored spec (plugin data). The session's own are left in: the
 *  count leaves them out. */
export function changedBy(plan: Plan<SceneNode>, key: string): string[] {
  const out: string[] = [];
  for (const u of plan.updates) out.push(u.ref.id);
  for (const o of plan.orders) for (const n of movedIn(o)) out.push(n.id);
  const gone = (x: SceneNode): void => {
    if (x.removed) return;
    if (keyBuilt(x, key)) out.push(x.id);
    if (x.type !== "INSTANCE" && "children" in x) for (const c of x.children) gone(c);
  };
  for (const r of plan.removals) gone(r);
  for (const b of plan.builds) if (b.replaces) gone(b.replaces);
  return out;
}

/** The main components a planned update changes a layer of, builds in or removes from, each once: the designer may have
 *  put an earlier result inside one since, and its instances follow the update then (a source edit, as a patch is). */
export function mainsChangedBy(plan: Plan<SceneNode>): Array<ComponentNode | ComponentSetNode> {
  const at: Array<BaseNode | null> = [
    ...plan.updates.map((u) => u.ref), ...plan.builds.map((b) => b.parent), ...plan.orders.map((o) => o.parent),
    ...plan.removals.map((r) => (r.removed ? null : r.parent)),
  ];
  const out: Array<ComponentNode | ComponentSetNode> = [];
  for (const n of at) {
    const c = n ? mainComponentOf(n) : null;
    if (c && out.indexOf(c) < 0) out.push(c);
  }
  return out;
}

/** The dry run's half for a keyed re-send (the `writeImpact` command): for each createTree whose key (or component
 *  name) the file has a result for, how many of the existing layers it would change — planned against the spec as sent
 *  (a `bind: true` one as `bound` to the file, bind.ts, which is the spec the write plans against too),
 *  this session's own left out, and the instances that follow when the result sits in a main component. `updates` gets
 *  the nodes whose values it sets (which of them are locked is the caller's to say), and a lock the write would refuse is
 *  the step's problem. Reads only. */
export async function keyedImpact(ops: readonly WriteOp[], bound: ReadonlyMap<number, { spec: TreeNodeSpec }>, own: (id: string) => boolean, warn: (m: string) => void, updates: (n: SceneNode) => void): Promise<WriteImpactStep[]> {
  const steps: WriteImpactStep[] = [];
  // The text styles the specs name, as the write resolves them: what a styled text is held to. No font is loaded for it.
  const specs = new Map<number, { spec: TreeNodeSpec; labels: ReadonlyMap<object, string> }>();
  for (const [index, op] of ops.entries()) {
    if (op.op !== "createTree" || !isObj(op.tree) || (typeof op.tree.key !== "string" && !componentRootOf(op.tree))) continue;
    const b = bound.get(index), c = checkTree(b ? b.spec : op.tree);
    if (!c.problems.length && c.expanded) specs.set(index, { spec: c.expanded, labels: c.labels });
  }
  let styles: ReadonlyMap<string, TextStyle> = new Map();
  try { styles = (await resolveRefs(treeUses(specs).filter((u) => u.kind === "textStyle"), () => Promise.resolve(null))).refs.textStyles; } catch { /* then a styled text is not compared */ }
  const styleOf: StyleOf = (ref) => styles.get(ref);
  for (const [index, op] of ops.entries()) {
    if (op.op !== "createTree" || !isObj(op.tree)) continue;
    const comp = componentRootOf(op.tree);
    if (typeof op.tree.key !== "string" && !comp) continue;
    try {
      const sent = specs.get(index);
      if (!sent) continue;
      const key = comp ? componentKey(comp.name) : String(op.tree.key);
      let root: FrameNode | ComponentNode | ComponentSetNode | null = null;
      if (comp) {
        const found = await existingComponent(comp.type, comp.name);
        if ("ours" in found && (await loadPageOf(found.ours))) root = found.ours;
      } else root = await findResult(key);
      if (!root) continue;
      const now = await readPlan(root, key, sent.spec, styleOf);
      if (!now || !now.plan) continue;
      const { old, plan, held } = now;
      const ids = new Set<string>();
      const { carried, loses } = readLosses(old, plan, styleOf, held);
      const warnings = [...rebuildsSaid(plan, carried, loses).values()].map((m) => opSaid(index, m)); // as the applied reply has them
      const goes = new Set<string>();
      for (const r of goingOf(plan)) for (const n of layersTaken(r)) goes.add(n.id);
      const hands = await handsOf(old, plan, carried, loses, goes, styleOf, held);
      const defs = comp && root.type !== "FRAME" ? planDefs(root, old.spec, sent.spec, plan.kept, null, () => {}) : null;
      if (defs) { defs.wiring = planWiring(defs, plan.kept); leaveBound(plan, defs); }
      const locks = [...strays(old, sent.spec, plan).lost, ...lockProblems(plan)];
      const unreadable = variantNamesProblem(root, plan, ops.slice(0, index));
      if (unreadable !== null) locks.push(unreadable);
      for (const n of updatedNodes(plan, defs)) updates(n);
      for (const id of changedBy(plan, key)) if (!own(id)) ids.add(id);
      // A component spec's own instances are counted by its step (component-build.ts componentImpact).
      const mains = comp ? [] : mainsChangedBy(plan);
      const follows = new Set<string>();
      for (const c of mains) for (const id of await followersOf({ component: c }, warn)) follows.add(id);
      steps.push({ index, op: op.op, changedLayers: ids.size, ...(warnings.length ? { warnings } : {}), ...(hands ? { handEdits: hands } : {}), ...(locks.length ? { problem: locks.join("; ") } : {}), ...(mains.length ? { affects: { instances: follows.size } } : {}) });
    } catch {
      // Not counted: the write itself reports what is wrong with it.
    }
  }
  return steps;
}

/** How many nodes of the result the removals take: the removed ones and what this key built below them, as the file
 *  is now (an instance is one node). Each counts once, by id: one of them can be inside another by now, moved
 *  there since the update was planned (#348). */
export function removalCount(u: KeyedUpdate): number {
  const ids = new Set<string>();
  const count = (x: SceneNode): void => {
    if (x.removed) return;
    if (keyBuilt(x, u.key)) ids.add(x.id);
    if (x.type !== "INSTANCE" && "children" in x) for (const c of x.children) count(c);
  };
  // One out of the document already is not removed by the update (writes.ts), so it is not counted.
  for (const x of removalsOf(u)) if (inDocument(x)) count(x);
  return ids.size;
}

/** The nodes an update removes once its batch has landed: the ones the new spec dropped, and the ones built anew. */
export function removalsOf(u: KeyedUpdate): SceneNode[] {
  return goingOf(u.plan);
}
function goingOf(plan: Plan<SceneNode>): SceneNode[] {
  const out = plan.removals.slice();
  for (const b of plan.builds) if (b.replaces) out.push(b.replaces);
  return out;
}

const ALIGN_SELF = { min: "MIN", center: "CENTER", max: "MAX", stretch: "STRETCH" } as const;
const LIMITS = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;
/** The direct fields that place a node in its parent's flow: set before its patch (a `fill` needs the node back in the
 *  flow first). The rest after it (they can need the auto-layout the patch turns on). */
export const PLACE_FIELDS: readonly ExtraField[] = ["absolute", "grow", "alignSelf"];
/** Set before the patch too: the clip, which a shadow's spread the patch sets depends on (Figma draws a spread only on a
 *  frame that clips and has a visible fill). */
const BEFORE_FIELDS: readonly ExtraField[] = [...PLACE_FIELDS, "clip"];
const AFTER_FIELDS: readonly ExtraField[] = ["sizeLimits", "strokesInLayout", "x", "y"];

const EXTRA_LABELS: Readonly<Record<string, string>> = { clipsContent: "clipping", minWidth: "size limits", maxWidth: "size limits", minHeight: "size limits", maxHeight: "size limits", strokesIncludedInLayout: "strokes in the layout", x: "position", y: "position" };

/**
 * Set the direct fields `fields` (those of `only`) of a kept node from its new spec. Its Change is on `changes` before
 * the first field is set, so one that throws partway is put back with the batch. A size limit is set raw, then bound
 * again to the variable the new spec names (`variables`: the batch's resolved ones); its restore binds back the ones it
 * had.
 */
function applyExtras(n: SceneNode, s: TreeNodeSpec, fields: readonly ExtraField[], only: readonly ExtraField[], variables: ReadonlyMap<string, Variable>, changes: Change[]): void {
  const todo = only.filter((f) => fields.indexOf(f) >= 0);
  if (!todo.length) return;
  stillUnlocked(n);
  // Each field it sets goes back only while it is what this left (kept.ts); `was` as each is set, `after` once all are.
  const w = watch(n);
  const kept: string[] = [];
  const limits = todo.indexOf("sizeLimits") >= 0;
  // A limit can grow or shrink the node: its size and how it is decided are put back after the limits.
  if (limits) { for (const k of LIMITS) if (k in n) addField(w, n, k, "size limits"); addSize(w, n); }
  changes.push({
    applied: { id: n.id },
    kind: "updated node",
    what: "the place, clipping or size limits of " + label(n),
    on: n,
    async restore(allowed, _ours, pass = newRestorePass()) {
      w.decide(pass);
      // A clip already back (the patch after it put it back first: patch.ts clipWas) is left as it is. Every other field
      // is set even when equal: a size limit set raw unbinds its variable, which the binding below then puts back.
      for (const k of kept.slice().reverse()) if (!w.kept(k) && (k !== "clipsContent" || Reflect.get(n, k) !== fieldTo(w, k))) Reflect.set(n, k, fieldTo(w, k));
      if (limits) {
        resizeTo(n, sizeTo(w, n));
        for (const k of ["width", "height"] as const) { const v = sizingTo(w, k); if (v !== undefined && Reflect.get(n, sizingField(k)) !== v) Reflect.set(n, sizingField(k), v); }
      }
      // Each variable looked up is an await: the node removed meanwhile has nothing left to bind back, and its fields
      // throw (node-lookup.ts stillToRestore: the batch's put-back says the change went with it).
      for (const k of limits ? LIMITS : []) {
        if (!w.has(k) || w.kept(k)) continue;
        const id = (w.to(k) as Field).bound;
        if (boundId(n, k) === id) continue;
        const v = id ? await figma.variables.getVariableByIdAsync(id) : null;
        stillToRestore(n);
        if (id && !allowed()) throw new RestoreStopped("'Allow edits' was turned off");
        n.setBoundVariable(k, v);
      }
      const parts = w.finish(pass);
      return parts.length ? [keptSentence(label(n), parts)] : undefined;
    },
  });
  const put = (k: string, v: unknown): void => {
    if (!(k in n)) return;
    if (Reflect.get(n, k) === v) return;
    addField(w, n, k, EXTRA_LABELS[k] || "place in the auto-layout");
    // Recorded once it is set: a setter that throws changed nothing to put back.
    if (!Reflect.set(n, k, v)) throw new Error("cannot set " + k);
    kept.push(k);
  };
  const parent = n.parent;
  const onPage = !parent || parent.type === "PAGE";
  const inFlex = !!parent && "layoutMode" in parent && parent.layoutMode !== "NONE";
  for (const f of todo) {
    // The place in an auto-layout flow means nothing outside one (and Figma refuses some of it there).
    if (f === "absolute" && inFlex) put("layoutPositioning", s.absolute === true ? "ABSOLUTE" : "AUTO");
    else if (f === "grow" && inFlex) put("layoutGrow", s.grow !== undefined ? s.grow : 0);
    else if (f === "alignSelf" && inFlex) put("layoutAlign", s.alignSelf !== undefined ? ALIGN_SELF[s.alignSelf] : "INHERIT");
    else if (f === "clip") put("clipsContent", s.clip === true);
    else if (f === "sizeLimits") {
      for (const k of LIMITS) put(k, s.sizeLimits && s.sizeLimits[k] !== undefined ? s.sizeLimits[k] : null);
      // A raw limit unbinds its variable: the ones the new spec names are bound again.
      for (const k of LIMITS) {
        const ref = s.tokens && s.tokens[k];
        const v = ref !== undefined ? variables.get(ref) : undefined;
        if (v && boundId(n, k) !== v.id) n.setBoundVariable(k, v);
      }
    } else if (f === "strokesInLayout" && "layoutMode" in n && n.layoutMode !== "NONE") put("strokesIncludedInLayout", s.strokesInLayout === true);
    else if ((f === "x" || f === "y") && s[f] !== undefined && (onPage || !inFlex || s.absolute === true)) put(f, s[f]);
  }
  w.settle();
}

const ALIGN_H = { left: "LEFT", center: "CENTER", right: "RIGHT", justified: "JUSTIFIED" } as const;
/**
 * Set what differs between two of a spec's fonts on a kept text (tree-diff.ts `font`), and nothing else of it: the words,
 * the colour and any formatting the designer gave it by hand stay, unless it is the very field that changes. A field the
 * new font leaves out goes back to a new text's. The text's own fonts were loaded with the batch (resolveKeyed), and the
 * new one's (resolveTreeOps).
 */
async function applyFont(n: TextNode, from: TreeFont, to: TreeFont, consent: () => void, changes: Change[], stepped: () => void): Promise<void> {
  const still = (): void => stillInDocument(n);
  const kept = await keepText(n, still);
  still();
  consent();
  stillAsShown(n);
  stillUnlocked(n);
  const w = watch(n);
  for (const k of ["textAlignHorizontal", "textAlignVertical"] as const) if (k in n) addField(w, n, k, "alignment");
  // Its box follows the text.
  addSize(w, n);
  const back = restoring(n, kept);
  changes.push({
    applied: { id: n.id }, kind: "updated node", what: "the font of " + label(n), on: n,
    async restore(allowed, ours, pass = newRestorePass()) {
      w.decide(pass);
      const text = await back(allowed, ours, pass);
      stillToRestore(n);
      for (const k of ["textAlignHorizontal", "textAlignVertical"] as const) if (w.has(k) && !w.kept(k) && n[k] !== fieldTo(w, k)) Reflect.set(n, k, fieldTo(w, k));
      resizeTo(n, sizeTo(w, n));
      const parts = w.finish(pass);
      return [...text, ...(parts.length ? [keptSentence(label(n), parts)] : [])];
    },
  });
  const differs = (k: keyof TreeFont): boolean => JSON.stringify(from[k]) !== JSON.stringify(to[k]);
  if (differs("family") || differs("weight") || differs("variationSettings")) {
    const { family, weight } = fontOf(to);
    const vs = to.variationSettings;
    n.fontName = vs && Object.keys(vs).length ? { family, style: weight, variationSettings: vs } : { family, style: weight };
    stepped();
  }
  if (differs("size")) { n.fontSize = to.size !== undefined ? to.size : 12; stepped(); }
  if (differs("lineHeight")) { n.lineHeight = to.lineHeight ? LINE_HEIGHT(to.lineHeight) : { unit: "AUTO" }; stepped(); }
  if (differs("letterSpacing")) { n.letterSpacing = to.letterSpacing ? LETTER_SPACING(to.letterSpacing) : { unit: "PERCENT", value: 0 }; stepped(); }
  if (differs("case")) { n.textCase = to.case ? TEXT_CASE(to.case) : "ORIGINAL"; stepped(); }
  if (differs("decoration")) { n.textDecoration = to.decoration ? DECORATION(to.decoration) : "NONE"; stepped(); }
  if (differs("align")) n.textAlignHorizontal = ALIGN_H[to.align || "left"];
  if (differs("valign")) n.textAlignVertical = to.valign === "center" ? "CENTER" : to.valign === "bottom" ? "BOTTOM" : "TOP";
  kept.settle();
  w.settle();
  asLeft(n);
}

/** Whether `n` is one of `parent`'s children now. A removed node is no one's (and Figma throws on reading any field of
 *  it but `id`, `removed` and `type`, its `parent` included: so `removed` is read first). */
const childOf = (n: SceneNode, parent: BaseNode): boolean => !n.removed && n.parent === parent;

/** Put `parent`'s children in `want` order by moving `moves` alone, each to right after the one before it: the others are
 *  in that order already. */
function arrange(parent: FrameNode, want: readonly SceneNode[], moves: ReadonlySet<SceneNode>): void {
  let before: SceneNode | null = null;
  for (const n of want) {
    if (!childOf(n, parent)) continue;
    if (moves.has(n)) {
      const at: number = before ? parent.children.filter((c) => c !== n).indexOf(before) + 1 : 0;
      putAt(parent, n, at);
    }
    before = n;
  }
}

/** Put a frame's spec children in the new order; the designer's own layers keep their places. Its Change is on `changes`
 *  before the first move: a move Figma refuses partway puts back the ones before it here, so the op leaves nothing (as a
 *  patch does); one that cannot be put back stays on the list, and the batch reports it. Synchronous, its put-back too:
 *  it never awaits, so nothing the update holds can change between one order and the next (node-lookup.ts). */
function applyOrder(o: ChildOrder<SceneNode>, built: readonly SceneNode[], replaced: ReadonlyArray<SceneNode | null>, allowed: () => boolean, changes: Change[]): void {
  const parent = o.parent as FrameNode;
  const was = parent.children.slice(); // a copy: Figma's array is frozen, and live
  const { want, moves } = orderWith(o, built, replaced);
  const putBack = (): void => { arrange(parent, was, moves); };
  // Put back only while the layers are in the order this left them: one the designer gave them since stays, and is said.
  let left: readonly SceneNode[] | null = null;
  const reordered = (): boolean => {
    if (!left) return false;
    const now = parent.children.filter((c) => (left || []).indexOf(c) >= 0);
    const then = left.filter((c) => now.indexOf(c) >= 0);
    return now.some((c, i) => c !== then[i]);
  };
  const change: Change = {
    applied: { id: parent.id },
    kind: "reordered frame",
    what: "the order of the layers in " + label(parent),
    on: parent,
    restore() {
      if (reordered()) return [keptSentence(label(parent), ["layer order"])];
      putBack();
      return undefined;
    },
  };
  changes.push(change);
  try {
    arrange(parent, want, moves);
    left = parent.children.slice();
  } catch (e) {
    if (allowed()) {
      try { putBack(); changes.splice(changes.indexOf(change), 1); } catch { /* the batch's restore tries again and reports it */ }
    }
    throw e;
  }
}

/** Store the new own spec on every kept node whose spec changed; its Change (on `changes` first) puts the old back. */
function restamp(stamps: Plan<SceneNode>["stamps"], key: string, changes: Change[]): void {
  const was = stamps.map((s) => [s.ref, s.ref.getPluginData(SPEC_DATA), s.ref.getPluginData(PARENT_DATA)] as const);
  changes.push({
    applied: {},
    kind: "stored spec",
    what: "the spec stored on " + stamps.length + " node(s)",
    // A node deleted since took its stored spec with it: nothing to put back on it (its fields throw when read).
    restore() { for (const [n, v, at] of was) if (!n.removed) { n.setPluginData(SPEC_DATA, v); n.setPluginData(PARENT_DATA, at); } },
  });
  for (const s of stamps) stampNode(s.ref, key, s.spec);
}

/** A variant's patch once its name is set; none when it set nothing else. */
function withoutName(p: PatchTarget): PatchTarget | undefined {
  const set = { ...p.set };
  delete set.name;
  return Object.keys(set).length ? { ...p, set } : undefined;
}

/**
 * Apply a planned update: every change it makes goes onto `changes` as it lands, so the batch can put all of it back.
 * `consent` is checked before each step and after each await. The nodes to remove are left to the batch (removalsOf).
 * Every node the plan holds was resolved before the batch ran, and each step can await (a patch's fonts, a text style
 * set): so each step checks the node it uses is still in the document before it reads it (node-lookup.ts), and one
 * deleted or detached by then fails the op as missing, and the batch is put back.
 */
export async function applyUpdate(t: TreeTarget, u: KeyedUpdate, consent: () => void, allowed: () => boolean, changes: Change[]): Promise<AppliedWrite> {
  const { plan, key } = u;
  const changed: NonNullable<AppliedWrite["changed"]> = [];
  // A component: every reference that goes away is unwired before the patches (so they can write those fields).
  if (u.component) stillAsShown(u.root);
  const unwired = u.component ? unwireGoing(u.component.defs, consent, changes) : [];
  // …and a set's variants are renamed together, before anything else of them (variant-names.ts).
  const names = u.component ? renameVariants(u.root, plan, consent, changes) : null;
  if (names) u.names = names;
  if (u.component) asLeft(u.root);
  for (const [i, up] of plan.updates.entries()) {
    const p = u.patches.get(i) && names && names.renamed.has(up.ref) ? withoutName(u.patches.get(i) as PatchTarget) : u.patches.get(i);
    stillInDocument(up.ref);
    // The clip as it was goes to the patch too: its put-back comes before this one's (the Changes go back last first),
    // and the patch's paints and effects must go back over the old clip (patch.ts clipWas).
    if (p && up.extras.indexOf("clip") >= 0 && "clipsContent" in up.ref) p.clipWas = up.ref.clipsContent;
    // What the card showed of it is still there; after that, only what this update left between its own steps.
    stillAsShown(up.ref);
    const moved = standing(up.ref, up.spec);
    if (up.extras.length) { consent(); applyExtras(up.ref, up.spec, up.extras, BEFORE_FIELDS, t.refs.variables, changes); asLeft(up.ref); }
    // The font before the patch: a text style the patch sets replaces it.
    if (up.font && up.ref.type === "TEXT") { consent(); await applyFont(up.ref, up.font.from, up.font.to, consent, changes, moved); stillInDocument(up.ref); moved(); }
    if (p) { consent(); p.stepped = moved; await applyPatch(p, consent, allowed, changes); }
    stillInDocument(up.ref);
    // A text its new words or font moved (tree.ts standing) goes back to its spec's place with the fields that changed.
    const after = up.extras.concat(moved().filter((k) => up.extras.indexOf(k) < 0));
    if (after.length) { consent(); applyExtras(up.ref, up.spec, after, AFTER_FIELDS, t.refs.variables, changes); asLeft(up.ref); }
    changed.push({ id: up.ref.id, ...(up.spec.handle !== undefined ? { handle: up.spec.handle } : {}), fields: up.fields });
  }
  const made = newMade(t.refs, t.clones);
  const built: SceneNode[] = [];
  const rebuilt: Record<string, string> = {};
  for (const m of u.strayed) t.landed.push(m);
  for (const w of plan.byPlace) if (inDocument(w.ref)) t.landed.push(w.path + ": " + label(w.ref) + " was taken for this child by its place alone (they share no words), and keeps what the designer changed on it by hand that the spec does not set; if it is another layer, give it a `handle`");
  for (const [i, b] of plan.builds.entries()) {
    consent();
    const from = madeFrom(made);
    // Checked, not taken as it is: every step before this one said what it left, so anything else is the designer's (a word
    // typed in a layer about to go, while an earlier style was set).
    stillAsShown(b.parent);
    // Refused before the batch ran when it was locked (lockProblems): locked since, it takes no child.
    const into = (): void => { consent(); if (inDocument(b.parent)) refuseIntoLocked(b.parent, "the frame"); };
    into();
    const beside = inDocument(b.parent) ? (b.parent as FrameNode).children.slice() : [];
    const n = await buildSubtree(b.spec, b.parent as FrameNode | ComponentNode | ComponentSetNode, made, into, changes);
    // On the list before it is stamped: a stamp that throws removes it with the batch. Every node it made goes back, not
    // only its top one: a layer the designer moved out of it since is the batch's too (tree.ts discard).
    const mine = madeNodes(made, from);
    const owns = [n, ...mine];
    changes.push({ applied: { id: n.id }, kind: "created node", what: "the new node " + label(n), on: n, made: true, owns, restore(_allowed, ours) { takeBack(owns, ours); } });
    stampAll(made, key, from.pairs);
    // Its text styles were awaited: the layers beside it are still in the order the reorder below starts from (and the frame
    // as this update left it). Checked once the new node is on the list, so it goes back with the batch.
    if (guarded() && inDocument(b.parent)) {
      const now = (b.parent as FrameNode).children.filter((c) => beside.indexOf(c) >= 0);
      if (beside.filter((c) => now.indexOf(c) >= 0).some((c, k) => c !== now[k])) throw new ShownChanged(label(b.parent) + " changed while the write was being applied");
    }
    if (inDocument(b.parent)) backFrom(b.parent, ["order", "order " + b.parent.id, "+"]);
    // What the designer had changed by hand on the text this one replaces, and the new spec does not change, goes with it.
    const c = u.carried.get(i);
    const old = b.replaces;
    if (c && old && old.type === "TEXT" && n.type === "TEXT") {
      // Only the new text changes here: the old one, and everything beside it, is still as this update left it.
      const still = (): void => { stillInDocument(old); stillInDocument(n); consent(); if (inDocument(b.parent)) backFrom(b.parent, [n.id]); };
      still();
      if (c.colour) u.painted.set(i, paintsOn(old));
      await carryOver(old, n, c, still);
      stillInDocument(n);
      placeAgain(n, b.spec); // the words it carries over are not the ones it was placed with
      still();
    }
    const said = u.said.get(i);
    if (said !== undefined) { t.landed.push(said); if (old) rebuilt[old.id] = n.id; }
    built.push(n);
  }
  // The builds were the op's last awaits (a reorder never awaits, nor does its put-back): every node it holds is checked once
  // here, before the reorders, the stamps, the component's wiring and the reply: each node of the result it keeps (the
  // result itself, the nodes it changed, reorders or restamps among them) and every node it just built, each subtree's
  // layers included (a later subtree's style await comes after an earlier one's). One deleted or
  // detached at an earlier op's await or at one of its own fails the op as missing: never silently left out of a
  // reorder, nor reported as changed or built.
  for (const k of plan.kept) stillInDocument(k.ref);
  checkMade(made);
  const replaced = plan.builds.map((b) => b.replaces);
  for (const o of plan.orders) { consent(); stillAsShown(o.parent); refuseIntoLocked(o.parent, "the frame"); for (const n of movedIn(o)) stillUnlocked(n); applyOrder(o, built, replaced, allowed, changes); asLeft(o.parent); }
  if (plan.stamps.length) {
    consent();
    restamp(plan.stamps, key, changes);
  }
  consent();
  recordFrames(plan, u.frames, changes);
  // A component: its new variants laid out in the set, its definitions and its layers' wiring brought to the spec.
  let props = new Map<string, string>();
  let rewired = 0;
  if (u.component) {
    const root = u.root;
    if (root.type === "COMPONENT_SET" && built.length) {
      consent();
      const size = { w: root.width, h: root.height };
      const at = root.children.map((c) => [c, c.x, c.y] as const);
      const sizing = root.layoutMode !== "NONE" ? { h: root.layoutSizingHorizontal, v: root.layoutSizingVertical } : null;
      changes.push({ applied: { id: root.id }, kind: "arranged set", what: "the variants' places in " + label(root), on: root, restore() {
        for (const [c, x, y] of at) if (!c.removed) { c.x = x; c.y = y; }
        // resize first: it makes both axes fixed, so the sizing modes are put back after it
        if (root.width !== size.w || root.height !== size.h) root.resize(size.w, size.h);
        if (sizing) { root.layoutSizingHorizontal = sizing.h; root.layoutSizingVertical = sizing.v; }
      } });
      stillAsShown(root);
      arrangeVariants(root, t.spec, built.filter((n): n is ComponentNode => n.type === "COMPONENT" && n.parent === root));
      asLeft(root);
    }
    // A definition's new default is every wired layer's, those about to go included.
    stillAsShown(root);
    // A property's words are its texts': the ones it widens go back to their place too (syncComponent never awaits). Not a
    // locked one the designer was not told of (updatedNodes, what the card names): it follows its property as Figma does.
    const updated = new Set(updatedNodes(plan, u.component.defs));
    const texts = plan.kept.map((k) => [k.ref, k.spec] as const).concat(made.pairs).filter(([n]) => n.type === "TEXT" && (updated.has(n) || !lockedAround(n)))
      .map(([n, s]) => ({ n, s, moved: standing(n, s) }));
    const synced = syncComponent(u.component.defs, unwired, made.pairs, consent, changes);
    for (const { n, s, moved } of texts) { const f = moved(); if (f.length) { consent(); applyExtras(n, s, f, AFTER_FIELDS, t.refs.variables, changes); } }
    asLeft(root);
    for (const m of u.component.defs.keeps) t.landed.push(m);
    props = synced.props;
    rewired = synced.rewired;
  }

  const applied: AppliedWrite = { id: u.root.id, key };
  if (Object.keys(rebuilt).length) applied.rebuilt = rebuilt;
  if (u.hands) applied.handEdits = u.hands;
  if (changed.length) applied.changed = changed;
  if (plan.builds.length) applied.created = createdCount(made);
  // Counted again right before the removals run (writes.ts), after the rest of the batch: a later op may move a node out.
  const removed = removalCount(u);
  if (removed) applied.removed = removed;
  const reordered = plan.orders.filter((o) => o.order.every((e) => "ref" in e)).length;
  if (reordered) applied.reordered = reordered;
  const handles: Record<string, string> = {};
  for (const h of plan.handles) Object.defineProperty(handles, h.handle, { value: h.ref.id, enumerable: true, writable: true, configurable: true });
  for (const [h, id] of made.handles) Object.defineProperty(handles, h, { value: id, enumerable: true, writable: true, configurable: true });
  if (Object.keys(handles).length) applied.handles = handles;
  const dropped = u.component ? u.component.defs.remove.length : 0;
  if (u.component) componentReply(applied, u.component.name, props, rewired);
  if (dropped && u.component) applied.propsRemoved = u.component.defs.remove.map((r) => r.name);
  if (!changed.length && !plan.builds.length && !removed && !plan.orders.length && !applied.handles && !props.size && !rewired && !dropped) applied.unchanged = true;
  return applied;
}

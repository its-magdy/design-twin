// Replacing a candidate occurrence with an instance of its component (write: replaceWithInstance; figma-plugin/src/swaps.ts,
// bridge/src/swap-spec.ts). The frames here are made straight through the fake's figma.create* calls (the designer's
// own work, as in structure.ts), except where a case says the session made them. The component "Card" has a wired
// "Title" text property, an unwired "Price" text and an "Icon" frame; a "Button" set has Size=Small / Size=Large.
import type { WriteImpactReply, WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import type { FakeNode, PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
const parentOf = (n: FakeNode | undefined): FakeNode | null => { const p = n?.parent; return isObj(p) ? p : null; };

function make(w: World, kind: "createFrame" | "createText" | "createComponent", name: string, into?: FakeNode): FakeNode {
  const create = w.figma[kind];
  if (typeof create !== "function") throw new Error("fake: no figma." + kind);
  const n = create();
  n.name = name;
  if (into && typeof into.appendChild === "function") (into.appendChild as (c: FakeNode) => void)(n);
  return n;
}
function text(w: World, name: string, characters: string, into: FakeNode): FakeNode {
  const t = make(w, "createText", name, into);
  t.characters = characters;
  return t;
}
/** Figma's instance mirrors its main component's layers: the fake's has none, so each instance made from `comp` gets a
 *  copy of them (each copy taken off the page it was made on). The variant switch (setProperties) keeps them. */
function mirrored(w: World, comp: FakeNode): void {
  const make0 = comp.createInstance as () => FakeNode;
  comp.createInstance = () => {
    const inst = make0();
    const page = w.figma.currentPage;
    const copies = kids(comp).map((k) => {
      const c = (k.clone as () => FakeNode)();
      page.children = kids(page).filter((x) => x !== c);
      c.parent = inst;
      return c;
    });
    inst.children = copies;
    return inst;
  };
}

/** The kit (on the current page, the designer's) and a hand-built copy of a Card. */
async function swapWorld() {
  const w = await treeWorld();
  const load = w.figma.loadFontAsync as (f: unknown) => Promise<void>;
  await load({ family: "Inter", style: "Regular" }); // to type the fixtures' texts (a swap loads what it sets itself)
  const card = make(w, "createComponent", "Card");
  card.width = 300; card.height = 88;
  const add = card.addComponentProperty as (name: string, type: string, def: unknown) => string;
  const titleKey = add("Title", "TEXT", "Plan");
  const title = text(w, "Title", "Plan", card);
  title.componentPropertyReferences = { characters: titleKey };
  text(w, "Price", "$0", card);
  make(w, "createFrame", "Icon", card);
  mirrored(w, card);
  // The designer's copy: the same shape, other texts, a badge the component has no place for, a fixed 320 wide.
  const screen = make(w, "createFrame", "Screen");
  const copy = make(w, "createFrame", "Pro card", screen);
  copy.x = 24; copy.y = 40; copy.width = 320; copy.height = 88;
  text(w, "Title", "Pro", copy);
  text(w, "Price", "$9", copy);
  const icon = make(w, "createFrame", "Icon", copy);
  const badge = make(w, "createFrame", "Badge", copy);
  text(w, "Label", "New", badge);
  // A second copy, exactly the component's: nothing to carry, nothing lost.
  const plain = make(w, "createFrame", "Plain card", screen);
  plain.width = 300; plain.height = 88;
  text(w, "Title", "Plan", plain);
  text(w, "Price", "$0", plain);
  make(w, "createFrame", "Icon", plain);
  // A Button set: Size=Small and Size=Large, each holding one text.
  const small = make(w, "createComponent", "Size=Small");
  text(w, "Label", "Go", small);
  const large = make(w, "createComponent", "Size=Large");
  text(w, "Label", "Go", large);
  const combine = w.figma.combineAsVariants;
  if (typeof combine !== "function") throw new Error("fake: no combineAsVariants");
  const button = combine([small, large], w.figma.currentPage);
  button.name = "Button";
  mirrored(w, small); mirrored(w, large);
  const detached = make(w, "createFrame", "Size=Large", screen);
  text(w, "Label", "Buy", detached);
  const id = (n: FakeNode): string => String(n.id);
  return { ...w, n: { card, title, screen, copy, icon, badge, plain, button, small, large, detached }, id };
}

const write = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
const cards = (w: World): PostedMessage[] => w.posted.filter((m) => m.type === "review");
const cardText = (m: PostedMessage | undefined): string => JSON.stringify(m ?? null);
async function impact(w: World, ops: WriteOp[]): Promise<WriteImpactReply["steps"]> {
  const posted = await w.send({ type: "bridge", id: "imp", cmd: "writeImpact", args: { ops } });
  const r = posted.find((m) => m.type === "bridge-result" && m.id === "imp");
  const result: unknown = r && r.ok ? r.result : null;
  return isObj(result) && Array.isArray(result.steps) ? (result.steps as WriteImpactReply["steps"]) : [];
}
const instanceAt = (parent: FakeNode, i: number): FakeNode | undefined => kids(parent)[i];

export const cases: Case[] = [{
  name: "swap a hand-built copy for an instance: texts carried, the badge lost, the place kept; waits for the designer",
  async run() {
    const w = await swapWorld();
    const { n, id } = w;
    const op: WriteOp = { op: "replaceWithInstance", nodeId: id(n.copy), component: "Card" };
    const steps = await impact(w, [op]);
    const plan = steps[0]?.swap;
    ok("[SWAP] the dry run lists what is carried over and what is lost (" + JSON.stringify(steps) + ")",
      !!plan && plan.component === "Card" && plan.carried.includes("text 'Title': 'Pro'") && plan.carried.includes("text 'Price': '$9'")
      && plan.lost.length === 1 && plan.lost[0] === "layer 'Badge' (FRAME) with text 'New'" && plan.existing === 6 && plan.resized === "320×88, the component is 300×88");
    ok("[SWAP] …and changes nothing", parentOf(n.copy)?.id === id(n.screen) && kids(n.screen).length === 3);
    const before = cards(w).length;
    const r = await write(w, [op]);
    const card = cards(w)[before];
    ok("[SWAP] the designer's frame: the swap waits for review, its line saying what is kept and lost (" + cardText(card).slice(0, 400) + ")",
      !!card && /"head":"Replaces 'Pro card' \(6 existing layers\) with an instance of 'Card'"/.test(cardText(card)) && /loses layer 'Badge' \(FRAME\) with text 'New'/.test(cardText(card)));
    const inst = instanceAt(n.screen, 0);
    ok("[SWAP] approved: the frame is gone, an instance of Card stands first in its parent, at its x/y and fixed width (" + (r.error ?? "") + ")",
      r.ok === true && (await w.figma.getNodeByIdAsync(id(n.copy))) === null && inst?.type === "INSTANCE" && inst.mainComponent === n.card
      && inst.x === 24 && inst.y === 40 && inst.width === 320 && kids(n.screen).length === 3);
    const props = isObj(inst?.componentProperties) ? inst.componentProperties : {};
    const titleProp = Object.entries(props).find(([k]) => k.startsWith("Title#"))?.[1];
    ok("[SWAP] …the wired title set through its property, the price as an override on the instance's own text",
      isObj(titleProp) && titleProp.value === "Pro" && kids(inst)[1]?.characters === "$9");
    ok("[SWAP] …and the reply names the instance, the frame it replaced and the counts",
      JSON.stringify(r.applied) === JSON.stringify([{ id: String(inst?.id), swapped: id(n.copy), carried: 2, lost: 1 }]));
  },
}, {
  name: "swap to a set: the variant from the frame's name; `props` win; a copy of the session's own does not wait",
  async run() {
    const w = await swapWorld();
    const { n, id } = w;
    const steps = await impact(w, [{ op: "replaceWithInstance", nodeId: id(n.detached), component: "Button" }]);
    ok("[SWAP-VARIANT] the frame's name 'Size=Large' picks the Large variant, carried as a value (" + JSON.stringify(steps) + ")",
      steps[0]?.swap?.variant === "Size=Large" && !!steps[0]?.swap?.carried.includes("Size=Large") && !!steps[0]?.swap?.carried.includes("text 'Label': 'Buy'"));
    const given = await impact(w, [{ op: "replaceWithInstance", nodeId: id(n.detached), component: "Button", props: { Size: "Small" } }]);
    ok("[SWAP-VARIANT] `props` win over the name", given[0]?.swap?.variant === "Size=Small");
    const wrong = await impact(w, [{ op: "replaceWithInstance", nodeId: id(n.detached), component: "Button", props: { Size: "Huge" } }]);
    ok("[SWAP-VARIANT] a value the set lacks is the file's refusal, with the closest", /property 'Size' of 'Button' has no value "Huge"/.test(String(wrong[0]?.problem)));
    // A frame this session made goes straight through (the review box is clear in this world).
    const made = await write(w, [{ op: "createTree", tree: { name: "Size=Small", handle: "b", children: [{ text: "Later" }] } }]);
    const mine = made.applied[0]?.handles?.b ?? "?";
    const count = cards(w).length;
    const r = await write(w, [{ op: "replaceWithInstance", nodeId: mine, component: "Button" }]);
    const inst = w.alive().find((x) => x.type === "INSTANCE" && x.mainComponent === n.small);
    ok("[SWAP-VARIANT] the session's own frame: no card, an instance of the Small variant with its text carried (" + (r.error ?? "") + ")",
      r.ok === true && cards(w).length === count && !!inst && kids(inst)[0]?.characters === "Later" && (await w.figma.getNodeByIdAsync(mine)) === null);
  },
}, {
  name: "refused before anything runs: mixed batches, a layer named twice, nested swaps, an instance, a locked frame, the component inside",
  async run() {
    const w = await swapWorld();
    const { n, id } = w;
    const refused = async (ops: WriteOp[], re: RegExp, what: string): Promise<void> => {
      const count = cards(w).length;
      const r = await write(w, ops);
      ok("[SWAP-REFUSE] " + what + " (" + (r.error ?? "").split("\n")[0] + ")", r.ok === false && r.applied.length === 0 && re.test(r.error ?? "") && cards(w).length === count && parentOf(n.copy)?.id === id(n.screen));
    };
    const swap = (nodeId: string, component = "Card"): WriteOp => ({ op: "replaceWithInstance", nodeId, component });
    await refused([swap(id(n.copy)), { op: "patch", nodeId: id(n.plain), set: { name: "x" } }], /a batch with replaceWithInstance holds only replaceWithInstance ops/, "a swap beside another op");
    await refused([swap(id(n.copy)), swap(id(n.copy))], /is swapped by ops\[0\] too; name each layer once/, "the same layer twice");
    await refused([swap(id(n.screen)), swap(id(n.copy))], /ops\[1\] \(replaceWithInstance\): 'Pro card' .* is inside 'Screen' .* which ops\[0\] swaps/, "a layer inside another the batch swaps");
    await refused([swap(id(n.title))], /'Title' .* is a TEXT; a swap replaces a frame or a group/, "a text is not a candidate");
    await refused([swap(id(n.copy), "Nope")], /component 'Nope' matches no component in this file/, "a component the file lacks");
    await refused([swap(id(n.card), "Button")], /'Card' .* is a COMPONENT; a swap replaces a frame/, "a main component is not swapped");
    n.copy.locked = true;
    await refused([swap(id(n.copy))], /'Pro card' .* is locked/, "a locked frame");
    n.copy.locked = false;
    const holder = make(w, "createFrame", "Holder", n.screen);
    const inner = make(w, "createComponent", "Inner", holder);
    void inner;
    await refused([swap(id(holder), "Inner")], /holds the main component 'Inner'|component .*'Inner'.* is inside 'Holder'/, "a frame holding the component");
  },
}, {
  name: "put back whole when one swap fails: no instance left, every frame still there",
  async run() {
    const w = await swapWorld();
    const { n, id } = w;
    // The second instance cannot be resized (a fixed width differs): the batch fails there, before any frame is removed.
    const plainCopy = make(w, "createFrame", "Wide card", n.screen);
    plainCopy.width = 500; plainCopy.height = 88;
    text(w, "Title", "Plan", plainCopy);
    w.trap.add("resize");
    const r = await write(w, [{ op: "replaceWithInstance", nodeId: id(n.plain), component: "Card" }, { op: "replaceWithInstance", nodeId: id(plainCopy), component: "Card" }]);
    w.trap.clear();
    ok("[SWAP-ROLLBACK] the batch fails at the second swap; the first instance is taken back and both frames stay (" + JSON.stringify(r).slice(0, 400) + ")",
      r.ok === false && r.failedAt === 1 && r.applied.length === 0 && (r.restored ?? []).length === 2
      && !w.alive().some((x) => x.type === "INSTANCE" && x.mainComponent === n.card) && parentOf(n.plain)?.id === id(n.screen) && parentOf(plainCopy)?.id === id(n.screen));
  },
}, {
  name: "a frame that cannot be removed: the ones removed before stay replaced, the rest is put back, and the error says so",
  async run() {
    const w = await swapWorld();
    const { n, id } = w;
    const second = make(w, "createFrame", "Second card", n.screen);
    second.width = 300; second.height = 88;
    text(w, "Title", "Plan", second);
    second.remove = () => { throw new Error("in Figma: cannot remove " + String(second.name)); };
    const r = await write(w, [{ op: "replaceWithInstance", nodeId: id(n.plain), component: "Card" }, { op: "replaceWithInstance", nodeId: id(second), component: "Card" }]);
    const instances = w.alive().filter((x) => x.type === "INSTANCE" && x.mainComponent === n.card);
    ok("[SWAP-REMOVAL] the first frame is gone and its instance stays, listed; the second instance is taken back, its frame stays (" + JSON.stringify(r).slice(0, 500) + ")",
      r.ok === false && r.failedAt === 1 && (await w.figma.getNodeByIdAsync(id(n.plain))) === null && parentOf(second)?.id === id(n.screen)
      && instances.length === 1 && r.applied.length === 1 && r.applied[0]?.swapped === id(n.plain) && /1 node\(s\) deleted before it cannot be brought back/.test(r.error ?? ""));
  },
}, {
  name: "two swaps, a layer or a new instance moved inside one of them while the batch ran: nothing is removed (#306)",
  async run() {
    const into = (p: FakeNode, c: FakeNode): void => { (p.appendChild as (c: FakeNode) => void)(c); };
    // Two copies this session made, so no card. The last swap gives its instance a prototype link: an await, when `edit` runs.
    const run = async (edit: (w: World, a: FakeNode, b: FakeNode, card: FakeNode) => void) => {
      const w = await swapWorld();
      const made = await write(w, ["A", "B"].map((name): WriteOp => ({ op: "createTree", tree: { name, children: [{ text: "Plan", name: "Title" }] } })));
      const [a, b] = ["A", "B"].map((name) => w.made.find((x) => x.name === name));
      if (!made.ok || !a || !b) throw new Error("not made: " + String(made.error));
      b.reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: String(w.n.screen.id), navigation: "NAVIGATE", transition: null }] }];
      const ids = [String(a.id), String(b.id)];
      let on = false;
      w.hooks.onReactions = async () => { if (!on) { on = true; edit(w, a, b, w.n.card); } };
      const r = await write(w, ids.map((nodeId): WriteOp => ({ op: "replaceWithInstance", nodeId, component: "Card" })));
      w.hooks.onReactions = undefined;
      if (!on) throw new Error("the edit never ran");
      const stay = await Promise.all(ids.map(async (id) => (await w.figma.getNodeByIdAsync(id)) !== null));
      return { r, stay, instances: w.alive().filter((x) => x.type === "INSTANCE" && x.mainComponent === w.n.card).length };
    };
    const instances = (w: World, card: FakeNode): FakeNode[] => w.alive().filter((x) => x.type === "INSTANCE" && x.mainComponent === card);
    for (const [what, edit, says] of [
      ["B moved into A", (_w, a, b) => into(a, b), /'B' .* is now inside 'A' .*, which ops\[0\] replaces too/],
      ["A moved into B", (_w, a, b) => into(b, a), /'A' .* is now inside 'B' .*, which ops\[1\] replaces too/],
      ["A's new instance moved into B", (w, _a, b, card) => { const i = instances(w, card)[0]; if (i) into(b, i); }, /the instance made for 'A' .* is now inside 'B' .*, which ops\[1\] replaces/],
      ["A's new instance moved into A itself", (w, a, _b, card) => { const i = instances(w, card)[0]; if (i) into(a, i); }, /the instance made for 'A' .* is now inside 'A' .*, which ops\[0\] replaces/],
      ["A's new instance moved into another frame, deleted then", (w, _a, _b, card) => { const i = instances(w, card)[0], f = make(w, "createFrame", "Bin"); if (i) into(f, i); (f.remove as () => void)(); }, /the instance made for 'A' .* was deleted while the batch ran; no delete ran/],
    ] as Array<[string, (w: World, a: FakeNode, b: FakeNode, card: FakeNode) => void, RegExp]>) {
      const x = await run(edit);
      ok(`[SWAP-NESTED-RACE] ${what}: both layers stay and both instances are taken back (${x.r.error ?? "ok"})`,
        x.r.ok === false && x.stay.every(Boolean) && x.instances === 0 && x.r.applied.length === 0 && says.test(x.r.error ?? "") && !/cannot be brought back/.test(x.r.error ?? ""));
    }
    for (const [what, edit] of [
      ["nothing moved", () => {}],
      ["A's new instance moved into a frame that stays", (w, _a, _b, card) => { const i = instances(w, card)[0], s = w.alive().find((x) => x.name === "Screen"); if (i && s) into(s, i); }],
    ] as Array<[string, (w: World, a: FakeNode, b: FakeNode, card: FakeNode) => void]>) {
      const x = await run(edit);
      ok(`[SWAP-NESTED-RACE] ${what}: both are replaced (${x.r.error ?? "ok"})`, x.r.ok === true && !x.stay.some(Boolean) && x.instances === 2);
    }
  },
}, {
  name: "a nested instance of another component is lost, not silently swapped",
  async run() {
    const w = await swapWorld();
    const { n, id } = w;
    const star = make(w, "createComponent", "Star");
    const heart = make(w, "createComponent", "Heart");
    const row = make(w, "createComponent", "Row");
    (row.appendChild as (c: FakeNode) => void)((star.createInstance as () => FakeNode)());
    const copy = make(w, "createFrame", "Row copy", n.screen);
    (copy.appendChild as (c: FakeNode) => void)((heart.createInstance as () => FakeNode)());
    const same = make(w, "createFrame", "Row same", n.screen);
    (same.appendChild as (c: FakeNode) => void)((star.createInstance as () => FakeNode)());
    const steps = await impact(w, [{ op: "replaceWithInstance", nodeId: id(copy), component: "Row" }, { op: "replaceWithInstance", nodeId: id(same), component: "Row" }]);
    ok("[SWAP-NESTED] an instance of Heart where the component has Star is lost; Star where it has Star is not (" + JSON.stringify(steps) + ")",
      steps[0]?.swap?.lost.join() === "layer 'Heart' (INSTANCE)" && steps[1]?.swap?.lost.length === 0);
  },
}, {
  name: "the layer's own hidden state, opacity and prototype links are kept, and what of them cannot be is said",
  async run() {
    const w = await swapWorld();
    const { n, id } = w;
    const op: WriteOp = { op: "replaceWithInstance", nodeId: id(n.copy), component: "Card" };
    const link = (destinationId: string, type = "ON_CLICK"): Record<string, unknown> => ({ trigger: { type }, actions: [{ type: "NODE", destinationId, navigation: "NAVIGATE", transition: null }] });
    const swapOf = async () => (await impact(w, [op]))[0]?.swap;
    n.copy.visible = false;
    n.copy.opacity = 0.5;
    // A mouse trigger as Figma reads it out, with the key it refuses to be given back.
    n.copy.reactions = [{ ...link(id(n.plain)), trigger: { type: "MOUSE_ENTER", delay: 0, deprecatedVersion: false } }];
    const page = w.figma.currentPage;
    page.flowStartingPoints = [];
    const plan = await swapOf();
    ok("[SWAP-ROOT] the dry run lists them as kept (" + JSON.stringify(plan) + ")", !!plan && plan.carried.slice(0, 3).join() === "hidden,opacity 50%,its prototype links" && !plan.lost.some((x) => /prototype/.test(x)));
    // What cannot be kept: a drag, a link to a layer that goes, an inner layer's link, a link to the layer, its flow.
    const kept = n.copy.reactions;
    n.copy.reactions = [link(id(n.plain), "ON_DRAG")];
    ok("[SWAP-ROOT] a drag cannot be given to the instance: lost, and said", !!(await swapOf())?.lost.some((x) => /its prototype link on drag/.test(x)));
    n.copy.reactions = [link(id(n.plain), "ON_DRAG"), link(id(n.plain))];
    const some = await swapOf();
    ok("[SWAP-ROOT] …the click beside it is kept (" + JSON.stringify(some?.carried) + ")", !!some?.carried.includes("1 of its 2 prototype links") && some.lost.some((x) => /its prototype link on drag/.test(x)));
    n.copy.reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "CONDITIONAL", conditionalBlocks: [{ actions: link(id(n.copy)).actions }] }] }];
    ok("[SWAP-ROOT] a link in a conditional's branch to the layer itself is lost, not kept", !!(await swapOf())?.lost.some((x) => /to a layer that is removed/.test(x)));
    const icon = kids(n.copy)[2];
    if (!icon) throw new Error("no icon");
    n.copy.reactions = [link(id(icon))];
    ok("[SWAP-ROOT] …nor a link to a layer that is removed", !!(await swapOf())?.lost.some((x) => /to a layer that is removed/.test(x)));
    n.copy.reactions = kept;
    icon.reactions = [link(id(n.plain))];
    n.plain.reactions = [link(id(n.copy))];
    page.flowStartingPoints = [{ nodeId: id(n.copy), name: "Start" }];
    const lost = (await swapOf())?.lost ?? [];
    ok("[SWAP-ROOT] an inner layer's links, a link to the layer and the flow it starts are lost, and said (" + lost.join("; ") + ")",
      lost.includes("the prototype links of 'Icon'") && lost.includes("the prototype link to it from '" + String(n.plain.name) + "'") && lost.includes("the flow 'Start' it starts"));
    page.flowStartingPoints = [];
    const r = await write(w, [op]);
    const inst = instanceAt(n.screen, 0);
    const links = inst && Array.isArray(inst.reactions) ? inst.reactions : [];
    ok("[SWAP-ROOT] approved: the instance is hidden, at 50%, with the link (" + (r.error ?? JSON.stringify(links)) + ")",
      r.ok && inst?.type === "INSTANCE" && inst.visible === false && inst.opacity === 0.5 && JSON.stringify(links) === JSON.stringify([{ ...link(id(n.plain)), trigger: { type: "MOUSE_ENTER", delay: 0 } }]));
    ok("[SWAP-ROOT] …and the reply names the flow Figma started for it", r.applied[0]?.flowAdded === "Flow 1" && (page.flowStartingPoints as unknown[]).length === 1);
    const top = make(w, "createFrame", "Top copy");
    const topLost = async (): Promise<string> => ((await impact(w, [{ op: "replaceWithInstance", nodeId: id(top), component: "Card" }]))[0]?.swap?.lost ?? []).join("; ");
    const shown = await topLost();
    top.visible = false;
    ok("[SWAP-ROOT] a hidden frame at the top of its page: a flow Figma does not list is said to be possible (" + (await topLost()) + ")", !/flow/.test(shown) && /a flow it may start/.test(await topLost()));
    // Edits turned off while the links are being set, the designer adding a flow of their own meanwhile: it stays.
    page.flowStartingPoints = [];
    n.plain.reactions = [link(id(n.screen))];
    w.hooks.onReactions = async () => {
      w.hooks.onReactions = undefined;
      page.flowStartingPoints = [{ nodeId: id(n.screen), name: "Mine" }];
      await w.send({ type: "set-allow-edits", on: false });
    };
    const off = await write(w, [{ op: "replaceWithInstance", nodeId: id(n.plain), component: "Card" }]);
    ok("[SWAP-ROOT] edits turned off meanwhile: the designer's own flow is not touched, the layer stays (" + JSON.stringify(off) + ")",
      !off.ok && off.refused === "edits-off" && JSON.stringify(page.flowStartingPoints) === JSON.stringify([{ nodeId: id(n.screen), name: "Mine" }]) && parentOf(n.plain)?.id === id(n.screen));
  },
}];

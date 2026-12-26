// Moving and deleting layers the agent did not create (writes: move, delete; figma-plugin/src/structure.ts,
// docs/write-plane-spec.md decision 24). The layers here are made straight through the fake's figma.create* calls, not
// through a write, so this plugin session did not create them: they stand for the designer's own work. A delete that
// takes one always waits for the designer; a move does not (it is put back if a later op fails); a locked layer, one
// inside an instance, a main component the session did not create, a variant leaving its set and a section into a frame
// are refused before anything runs, every problem listed; a batch's deletes take at most 500 such layers.
import type { WriteImpactReply, WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import type { FakeNode, PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
const parentOf = (n: FakeNode | undefined): FakeNode | null => { const p = n?.parent; return isObj(p) ? p : null; };

/** A layer made as the designer would (not through a write): `kind` on the current page, then into `into` when given. */
function make(w: World, kind: "createFrame" | "createText" | "createComponent" | "createSection", name: string, into?: FakeNode): FakeNode {
  const create = w.figma[kind];
  if (typeof create !== "function") throw new Error("fake: no figma." + kind);
  const n = create();
  n.name = name;
  if (into && typeof into.appendChild === "function") (into.appendChild as (c: FakeNode) => void)(n);
  return n;
}

/** Page 1 holds, besides the fixtures, the designer's own layers (none of them made by a write):
 *  "Old screen" (Title text, Body frame holding a Row), "Keep" (another frame), "Pinned" (locked, holding "Pinned child"),
 *  "Holder" (holding a locked "Lock child"), "Kit" (holding a main component "Chip"), "Area" (a section), an instance
 *  "Badge copy" of the kit's Badge holding a sublayer "Glyph", and a component set "Toggle" (State=Off, State=On). */
async function designerWorld(extra: Parameters<typeof treeWorld>[0] = {}) {
  const w = await treeWorld({ kit: true, ...extra });
  const old = make(w, "createFrame", "Old screen");
  const title = make(w, "createText", "Title", old);
  const body = make(w, "createFrame", "Body", old);
  const row = make(w, "createFrame", "Row", body);
  const keep = make(w, "createFrame", "Keep");
  const pinned = make(w, "createFrame", "Pinned");
  const pinnedChild = make(w, "createFrame", "Pinned child", pinned);
  pinned.locked = true;
  const holder = make(w, "createFrame", "Holder");
  const lockChild = make(w, "createFrame", "Lock child", holder);
  lockChild.locked = true;
  const kit = make(w, "createFrame", "Kit");
  const chip = make(w, "createComponent", "Chip", kit);
  const icon = make(w, "createFrame", "Icon", chip);
  const area = make(w, "createSection", "Area");
  // An instance of the kit's Badge, holding a sublayer (an instance's layers are its main component's).
  const main = w.scene.nodes["5:3"];
  if (!main || typeof main.createInstance !== "function") throw new Error("designerWorld: no Badge to instance");
  const inst = (main.createInstance as () => FakeNode)();
  inst.name = "Badge copy";
  const glyph = make(w, "createFrame", "Glyph");
  const page = parentOf(glyph);
  if (page) page.children = kids(page).filter((k) => k !== glyph);
  inst.children = [glyph];
  glyph.parent = inst;
  // A set the designer made: two components combined.
  const off = make(w, "createComponent", "State=Off");
  const on = make(w, "createComponent", "State=On");
  const combine = w.figma.combineAsVariants;
  if (typeof combine !== "function") throw new Error("fake: no combineAsVariants");
  const toggle = combine([off, on], w.figma.currentPage);
  toggle.name = "Toggle";
  const id = (n: FakeNode): string => String(n.id);
  return { ...w, n: { old, title, body, row, keep, pinned, pinnedChild, holder, lockChild, kit, chip, icon, area, inst, glyph, toggle, off, on }, id };
}

const write = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
const cards = (w: World): PostedMessage[] => w.posted.filter((m) => m.type === "review");
const cardText = (m: PostedMessage | undefined): string => JSON.stringify(m ?? null);
/** Let the plugin's pending promises run until `until` holds (or give up). */
async function tick(until: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
}
async function impact(w: World, ops: WriteOp[]): Promise<WriteImpactReply | null> {
  const posted = await w.send({ type: "bridge", id: "imp", cmd: "writeImpact", args: { ops } });
  const r = posted.find((m) => m.type === "bridge-result" && m.id === "imp");
  const result: unknown = r && r.ok ? r.result : null;
  if (!isObj(result) || !Array.isArray(result.steps)) return null;
  const steps: WriteImpactReply["steps"] = result.steps.filter(isObj).map((x) => ({ ...x, index: Number(x.index), op: x.op === "move" ? "move" : "delete" }));
  return { steps };
}

export const cases: Case[] = [{
  name: "delete an existing layer: always waits for the designer, then takes it and everything inside it",
  async run() {
    const w = await designerWorld();
    const { n, id } = w;
    const before = cards(w).length;
    const r = await write(w, [{ op: "delete", nodeId: id(n.old) }]);
    const card = cards(w)[before];
    ok("[EXISTING] a delete of the designer's frame waits for review even with 'Review each change first' clear (" + (r.error ?? "") + ")",
      !!card && /it deletes 4 existing layers \(only Undo in Figma brings them back\)/.test(cardText(card)));
    ok("[EXISTING] …its card line says how many layers go with it, and that they are existing ones",
      /"head":"Deletes 'Old screen' and the 3 layers inside it \(4 existing layers\)","rows":\[\],"tail":"cannot be put back from here; only Undo in Figma brings it back"/.test(cardText(card)));
    ok("[EXISTING] …approved, it is gone with everything inside it, and the reply is one small row",
      r.ok === true && JSON.stringify(r.applied) === JSON.stringify([{ id: id(n.old), deleted: true }]) && (await w.figma.getNodeByIdAsync(id(n.old))) === null
      && (await w.figma.getNodeByIdAsync(id(n.row))) === null && (await w.figma.getNodeByIdAsync(id(n.keep))) !== null);
    // An instance is one layer: its sublayers go with it.
    const inst = await write(w, [{ op: "delete", nodeId: id(n.inst) }]);
    ok("[EXISTING] an existing instance is deleted whole, counted as one layer", inst.ok === true && /it deletes 1 existing layer/.test(cardText(cards(w)[before + 1])));
    // A batch of the session's own layers only goes straight through (the box is clear in this world).
    const mine = await write(w, [{ op: "createTree", tree: { name: "Mine", handle: "m" } }]);
    const count = cards(w).length;
    const own = await write(w, [{ op: "delete", nodeId: mine.applied[0]?.handles?.m ?? "?" }]);
    ok("[EXISTING] a delete of the session's own layer does not wait", own.ok === true && cards(w).length === count);
  },
}, {
  name: "delete an existing layer, rejected: nothing goes",
  async run() {
    const w = await designerWorld({ extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
    const { n, id } = w;
    const from = w.posted.length;
    const reply = write(w, [{ op: "delete", nodeId: id(n.keep) }]);
    await tick(() => w.posted.slice(from).some((m) => m.type === "review"));
    const card = w.posted.slice(from).find((m) => m.type === "review");
    void w.send({ type: "review-answer", id: String(card?.id), action: "reject", reason: "keep it" });
    const r = await reply;
    ok("[EXISTING] the designer rejects the delete: refused as rejected, the layer is still there",
      !!card && r.ok === false && r.refused === "rejected" && r.applied.length === 0 && (await w.figma.getNodeByIdAsync(id(n.keep))) !== null && parentOf(n.keep)?.type === "PAGE");
    ok("[EXISTING] …and the card offered no preview (a delete cannot be put back)", isObj(card) && card.previewable !== true);
  },
}, {
  name: "move an existing layer: no forced wait, put back when a later op fails",
  async run() {
    const w = await designerWorld();
    const { n, id } = w;
    const count = cards(w).length;
    const r = await write(w, [{ op: "move", nodeId: id(n.row), parentId: id(n.keep) }]);
    ok("[EXISTING] the designer's layer moves into another of theirs, no card (one layer, the box clear)",
      r.ok === true && cards(w).length === count && parentOf(n.row)?.id === id(n.keep) && JSON.stringify(r.applied) === JSON.stringify([{ id: id(n.row), parentId: id(n.keep) }]));
    // Into a frame on another page: that page is loaded first (dynamic-page).
    const far = make(w, "createFrame", "Far");
    const screens = w.pages.screens;
    if (typeof screens.appendChild === "function") (screens.appendChild as (c: FakeNode) => void)(far);
    const loadsBefore = w.pageLoads.length;
    const across = await write(w, [{ op: "move", nodeId: id(n.keep), parentId: id(far) }]);
    ok("[EXISTING] a layer moved into a frame on another page: that page is loaded first (" + (across.error ?? "") + ")",
      across.ok === true && parentOf(n.keep)?.id === id(far) && w.pageLoads.slice(loadsBefore).includes("0:2"));
    const home = await write(w, [{ op: "move", nodeId: id(n.keep), parentId: "0:1" }]);
    ok("[EXISTING] …and back", home.ok === true && parentOf(n.keep)?.id === "0:1");
    w.trap.add("cornerRadius");
    const back = await write(w, [{ op: "move", nodeId: id(n.title), parentId: id(n.keep), index: 0 }, { op: "patch", nodeId: id(n.keep), set: { radius: 3 } }]);
    w.trap.clear();
    ok("[EXISTING] a later op fails: the moved layer is back in its parent, at its place",
      back.ok === false && back.restored?.[0]?.id === id(n.title) && parentOf(n.title)?.id === id(n.old) && kids(n.old)[0]?.id === id(n.title));
  },
}, {
  name: "refused before anything runs: locked, inside an instance, a main component, a variant, a section, a page",
  async run() {
    const w = await designerWorld();
    const { n, id } = w;
    const refused = async (ops: WriteOp[], re: RegExp, what: string): Promise<void> => {
      const count = cards(w).length;
      const r = await write(w, ops);
      ok("[EXISTING-REFUSE] " + what + " (" + (r.error ?? "").split("\n")[0] + ")", r.ok === false && r.applied.length === 0 && re.test(r.error ?? "") && /Nothing was changed/i.test(r.error ?? "") && cards(w).length === count);
    };
    await refused([{ op: "delete", nodeId: id(n.pinned) }], /node 'Pinned' \(.*\) is locked: the designer locked it, so a write leaves it alone \(unlock it in Figma first\)/, "a locked layer is not deleted");
    await refused([{ op: "delete", nodeId: id(n.pinnedChild) }], /node 'Pinned child' \(.*\) is inside the locked layer 'Pinned'/, "…nor one inside a locked layer");
    await refused([{ op: "delete", nodeId: id(n.holder) }], /node 'Holder' \(.*\) holds the locked layer 'Lock child'/, "…nor one that holds a locked layer");
    await refused([{ op: "move", nodeId: id(n.pinned), parentId: id(n.keep) }], /node 'Pinned' \(.*\) is locked/, "a locked layer is not moved");
    await refused([{ op: "move", nodeId: id(n.row), parentId: id(n.pinned) }], /parent 'Pinned' \(.*\) is locked: the designer locked it, so a write puts nothing into it/, "…nor anything moved into one");
    await refused([{ op: "move", nodeId: id(n.pinnedChild), parentId: id(n.keep) }], /is inside the locked layer 'Pinned'/, "…nor out of one");
    await refused([{ op: "delete", nodeId: id(n.glyph) }], /node 'Glyph' \(.*\) is inside the instance 'Badge copy' .*cannot be deleted on their own \(hide it with a patch `hidden: true`/, "a layer inside an instance is not deleted");
    await refused([{ op: "move", nodeId: id(n.glyph), parentId: id(n.keep) }], /is inside the instance 'Badge copy' .*cannot be moved on their own/, "…nor moved out");
    await refused([{ op: "delete", nodeId: id(n.chip) }], /node 'Chip' \(.*\) is a main component this plugin session did not create; its instances would be left pointing at a deleted component/, "a main component the session did not create is not deleted");
    await refused([{ op: "delete", nodeId: id(n.kit) }], /node 'Kit' \(.*\) holds the main component 'Chip'/, "…nor a frame that holds one");
    await refused([{ op: "delete", nodeId: id(n.toggle) }], /node 'Toggle' \(.*\) is a component set this plugin session did not create/, "…nor a component set");
    await refused([{ op: "delete", nodeId: id(n.off) }], /node 'State=Off' \(.*\) is a variant this plugin session did not create/, "…nor a variant");
    await refused([{ op: "move", nodeId: id(n.off), parentId: id(n.keep) }], /is a variant of the set 'Toggle' .*a variant moves only within its set/, "a variant does not leave its set");
    await refused([{ op: "move", nodeId: id(n.row), parentId: id(n.toggle) }], /parent 'Toggle' \(.*\) is a component set; a set takes no layer from outside it/, "a set takes no layer from outside");
    await refused([{ op: "move", nodeId: id(n.area), parentId: id(n.keep) }], /node 'Area' \(.*\) is a section, which goes only onto a page or into another section/, "a section goes only onto a page or into a section");
    await refused([{ op: "delete", nodeId: "0:2" }], /'Screens' \(0:2\) is a PAGE; a write moves or deletes layers, never a page or the document/, "a page is never deleted");
    // A move's checks no op can change are made up front even after another op: no card, nothing run.
    const patchFirst: WriteOp = { op: "patch", nodeId: id(n.keep), set: { name: "Renamed" } };
    await refused([patchFirst, { op: "move", nodeId: id(n.row), parentId: id(n.pinned) }], /ops\[1\] \(move\): parent 'Pinned' .* is locked/, "after a patch: a move into a locked layer, refused up front");
    await refused([patchFirst, { op: "move", nodeId: id(n.off), parentId: id(n.keep) }], /ops\[1\] \(move\): .*a variant moves only within its set/, "…a variant leaving its set");
    await refused([patchFirst, { op: "move", nodeId: id(n.row), parentId: id(n.toggle) }], /ops\[1\] \(move\): .*a set takes no layer from outside it/, "…a layer into a set");
    await refused([patchFirst, { op: "move", nodeId: id(n.area), parentId: id(n.keep) }], /ops\[1\] \(move\): .*is a section, which goes only onto a page/, "…a section into a frame");
    await refused([patchFirst, { op: "move", nodeId: id(n.row), parentId: id(n.inst) }], /ops\[1\] \(move\): parent 'Badge copy' .* is an instance/, "…a move into an instance");
    await refused([{ op: "createTree", section: id(n.area), tree: { name: "Lands" } }, { op: "delete", nodeId: id(n.area) }], /ops\[0\] \(createTree\): it lands in section 'Area' .* which ops\[1\] of this batch deletes/, "a createTree into a section the batch deletes");
    // What a delete takes is checked up front even after a patch (only a move could change it): no card, nothing run.
    await refused([{ op: "patch", nodeId: id(n.keep), set: { name: "Renamed" } }, { op: "delete", nodeId: id(n.kit) }], /ops\[1\] \(delete\): node 'Kit' .* holds the main component 'Chip'/, "a frame holding a main component, after a patch: refused up front, no card");
    await refused([{ op: "delete", nodeId: id(n.row) }, { op: "delete", nodeId: id(n.old) }], /ops\[0\] \(delete\): `nodeId` '.*' is deleted with .* by ops\[1\] of this batch too/, "a delete of a layer a later delete takes too");
    await refused([{ op: "delete", nodeId: id(n.old) }, { op: "delete", nodeId: id(n.row) }], /ops\[1\] \(delete\): `nodeId` '.*' is deleted by ops\[0\]/, "…and the other order");
    // Every problem at once, in op order.
    const all = await write(w, [{ op: "delete", nodeId: id(n.pinned) }, { op: "patch", nodeId: id(n.keep), set: { name: "Renamed" } }, { op: "delete", nodeId: id(n.chip) }]);
    ok("[EXISTING-REFUSE] every problem listed at once, nothing run", all.ok === false && /ops\[0\] \(delete\)/.test(all.error ?? "") && /ops\[2\] \(delete\)/.test(all.error ?? "") && n.keep.name === "Keep");
    // Allowed: a variant reordered within its set; a section onto another page.
    const cardsNow = cards(w).length;
    const reorder = await write(w, [{ op: "move", nodeId: id(n.on), parentId: id(n.toggle), index: 0 }]);
    ok("[EXISTING] a variant reordered within its own set, no card", reorder.ok === true && kids(n.toggle)[0]?.id === id(n.on) && cards(w).length === cardsNow);
    // A layer moved out of the designer's main component changes its instances: it waits, as a source edit does.
    const outOf = await write(w, [{ op: "move", nodeId: id(n.icon), parentId: id(n.keep) }]);
    const srcCard = cards(w)[cardsNow];
    ok("[EXISTING] a layer moved out of a main component waits like a source edit, its card naming the component (" + cardText(srcCard).slice(0, 200) + ")",
      outOf.ok === true && /other layers follow/.test(cardText(srcCard)) && /"head":"Main component 'Chip': moves 'Icon' into 'Keep'"/.test(cardText(srcCard)) && parentOf(n.icon)?.id === id(n.keep));
    const sec = await write(w, [{ op: "move", nodeId: id(n.area), parentId: "0:2" }]);
    ok("[EXISTING] a section moved onto another page", sec.ok === true && parentOf(n.area)?.id === "0:2");
    // A main component moved out of the frame first, then the frame deleted, in one batch: the delete is checked once
    // the move has landed.
    const out = await write(w, [{ op: "move", nodeId: id(n.chip), parentId: id(n.keep) }, { op: "delete", nodeId: id(n.kit) }]);
    ok("[EXISTING] a component moved out first, then its old frame deleted in the same batch", out.ok === true && parentOf(n.chip)?.id === id(n.keep) && (await w.figma.getNodeByIdAsync(id(n.kit))) === null);
    // The other way round: a layer moved into a frame the batch deletes is refused up front (the move would act on a
    // layer about to go).
    const into = await write(w, [{ op: "move", nodeId: id(n.chip), parentId: id(n.row) }, { op: "delete", nodeId: id(n.body) }]);
    ok("[EXISTING-REFUSE] a main component moved into a frame the batch deletes: refused before anything runs (" + (into.error ?? "").split("\n")[0] + ")",
      into.ok === false && /holds the main component 'Chip'/.test(into.error ?? "") && /Nothing was changed/.test(into.error ?? "") && parentOf(n.chip)?.id === id(n.keep) && (await w.figma.getNodeByIdAsync(id(n.body))) !== null);
  },
}, {
  name: "a move between two main components, and a delete inside one: source edits, counting every instance that follows",
  async run() {
    const w = await designerWorld();
    const src = make(w, "createComponent", "Source");
    const part = make(w, "createFrame", "Part", src);
    const target = make(w, "createComponent", "Target");
    const spot = make(w, "createFrame", "Spot", target);
    for (let i = 0; i < 3; i++) if (typeof target.createInstance === "function") (target.createInstance as () => FakeNode)();
    const before = cards(w).length;
    const r = await write(w, [{ op: "move", nodeId: String(part.id), parentId: String(target.id) }]);
    const card = cards(w)[before];
    ok("[EXISTING-SRC] a layer moved from a component with no instances into one with 3: waits, and the card counts the 3 (" + cardText(card).slice(0, 220) + ")",
      r.ok === true && /"head":"Main component 'Source' and 'Target': moves 'Part' into 'Target'"/.test(cardText(card)) && /3 layers follow/.test(cardText(card)) && parentOf(part)?.id === String(target.id));
    const dry = await impact(w, [{ op: "move", nodeId: String(part.id), parentId: String(src.id) }]);
    ok("[EXISTING-SRC] …the dry run counts them too", dry?.steps.find((x) => x.index === 0 && x.affects !== undefined)?.affects?.instances === 3);
    const del = await write(w, [{ op: "delete", nodeId: String(spot.id) }]);
    const delCard = cards(w)[before + 1];
    ok("[EXISTING-SRC] a layer deleted from inside a main component: its card says the instances follow",
      del.ok === true && /"head":"Main component 'Target': deletes 'Spot' \(an existing layer\)"/.test(cardText(delCard)) && /"tail":"3 layers follow; cannot be put back/.test(cardText(delCard)));
  },
}, {
  name: "a delete that did not wait: a designer's layer put inside it while the batch ran refuses it",
  async run() {
    const w = await designerWorld();
    const { n } = w;
    const made = await write(w, [{ op: "createTree", tree: { name: "Mine", handle: "m" } }, { op: "createTree", tree: { name: "Other", children: [{ text: "Hello", handle: "t" }] } }]);
    const m = { ...made.applied[0]?.handles, ...made.applied[1]?.handles };
    const mine = w.made.find((x) => x.id === m.m);
    // While the patch's text style is set (an await), the designer drags their frame into the session's frame.
    w.hooks.onStyle = async () => { if (mine && typeof mine.appendChild === "function") (mine.appendChild as (c: FakeNode) => void)(n.keep); };
    const count = cards(w).length;
    const r = await write(w, [{ op: "patch", nodeId: m.t ?? "?", set: { styles: { text: "Body" } } }, { op: "delete", nodeId: m.m ?? "?" }]);
    w.hooks.onStyle = undefined;
    ok("[EXISTING-RACE] refused before any delete, the patch put back, no card (" + (r.error ?? "").split("\n")[0] + ")",
      r.ok === false && /was put inside a node the batch deletes while it ran/.test(r.error ?? "") && (r.restored ?? []).length === 1 && cards(w).length === count
      && (await w.figma.getNodeByIdAsync(m.m ?? "?")) !== null && parentOf(n.keep)?.id === m.m);
  },
}, {
  name: "two deletes, one layer moved inside the other while the batch ran: refused before either runs (#306)",
  async run() {
    const into = (p: FakeNode, c: FakeNode): void => { (p.appendChild as (c: FakeNode) => void)(c); };
    type Made = { a: FakeNode; b: FakeNode; inner: FakeNode; other: FakeNode };
    // A batch of a patch (its text style is an await) then two deletes, sent while `edit` moves layers at that await.
    const run = async (order: "a first" | "b first", edit: (m: Made) => void, whose: "session" | "designer" = "session") => {
      const w = await designerWorld();
      const r0 = await write(w, [{ op: "createTree", tree: { name: "Other", handle: "o", children: [{ text: "Hello", handle: "t" }] } },
        { op: "createTree", tree: { name: "A", handle: "a", children: [{ name: "Inner", handle: "i", box: { w: 40, h: 40 } }] } }, { op: "createTree", tree: { name: "B", handle: "b" } }]);
      const h: Record<string, string> = { ...r0.applied[0]?.handles, ...r0.applied[1]?.handles, ...r0.applied[2]?.handles };
      const of = (k: string): FakeNode => { const x = w.made.find((y) => y.id === h[k]); if (!x) throw new Error("no " + k); return x; };
      const m: Made = whose === "session" ? { a: of("a"), b: of("b"), inner: of("i"), other: of("o") } : { a: w.n.old, b: w.n.keep, inner: w.n.body, other: of("o") };
      const [aId, bId] = [String(m.a.id), String(m.b.id)];
      const count = cards(w).length;
      let on = false;
      w.hooks.onStyle = async () => { if (!on) { on = true; edit(m); } };
      const r = await write(w, [{ op: "patch", nodeId: h.t ?? "?", set: { styles: { text: "Body" } } }, ...(order === "a first" ? [aId, bId] : [bId, aId]).map((nodeId): WriteOp => ({ op: "delete", nodeId }))]);
      w.hooks.onStyle = undefined;
      if (!on) throw new Error("the edit never ran");
      const alive = async (id: string): Promise<boolean> => (await w.figma.getNodeByIdAsync(id)) !== null;
      return { r, a: await alive(aId), b: await alive(bId), cards: cards(w).length - count };
    };
    for (const [what, order, edit, whose] of [
      ["B into A, A deleted first", "a first", (m) => into(m.a, m.b), "session"],
      ["B deep inside A, A deleted first", "a first", (m) => into(m.inner, m.b), "session"],
      ["B into A, B deleted first", "b first", (m) => into(m.a, m.b), "session"],
      ["the designer's own two, after Apply", "a first", (m) => into(m.a, m.b), "designer"],
    ] as Array<[string, "a first" | "b first", (m: Made) => void, "session" | "designer"]>) {
      const x = await run(order, edit, whose);
      const err = x.r.error ?? "";
      ok(`[NESTED-RACE] ${what}: both stay, the patch is put back (${err.split("\n")[0]})`,
        x.r.ok === false && x.a && x.b && x.r.applied.length === 0 && (x.r.restored ?? []).length === 1 && /is now inside '(A|Old screen)' .*, which ops\[\d\] deletes too .*no delete ran/.test(err) && !/cannot be brought back/.test(err));
      ok(`[NESTED-RACE] …${what}: it fails at the layer that was moved, and one card at most went up`,
        x.r.failedAt === (order === "a first" ? 2 : 1) && x.cards === (whose === "designer" ? 1 : 0));
    }
    for (const [what, edit] of [
      ["nothing moved", () => {}],
      ["B moved into a frame that stays", (m) => into(m.other, m.b)],
      ["both moved into a frame that stays", (m) => { into(m.other, m.a); into(m.other, m.b); }],
      ["a layer inside A moved into B", (m) => into(m.b, m.inner)],
    ] as Array<[string, (m: Made) => void]>) {
      const x = await run("a first", edit);
      ok(`[NESTED-RACE] ${what}: the batch lands and both are gone (${x.r.error ?? "ok"})`, x.r.ok === true && !x.a && !x.b && x.r.applied.filter((y) => y.deleted).length === 2);
    }
  },
}, {
  name: "a keyed result moved into a frame the batch deletes while it ran: refused, never lost and reported as updated (#306)",
  async run() {
    const K = (text: string): WriteOp => ({ op: "createTree", tree: { key: "k", name: "K", children: [{ text, name: "T" }] } });
    for (const nested of [true, false]) {
      const w = await designerWorld();
      const seed = await write(w, [K("Old"), { op: "createTree", tree: { name: "Else", children: [{ text: "x", handle: "t" }] } }, { op: "createTree", tree: { name: "Bin", handle: "b" } }, { op: "createTree", tree: { name: "Stays" } }]);
      const of = (name: string): FakeNode => { const n = w.alive().find((x) => x.name === name); if (!n) throw new Error("no " + name); return n; };
      const k = of("K"), kId = String(k.id), bin = String(of("Bin").id);
      let on = false;
      w.hooks.onStyle = async () => { if (!on) { on = true; (of(nested ? "Bin" : "Stays").appendChild as (c: FakeNode) => void)(k); } };
      const r = await write(w, [K("New"), { op: "patch", nodeId: seed.applied[1]?.handles?.t ?? "?", set: { styles: { text: "Body" } } }, { op: "delete", nodeId: bin }]);
      w.hooks.onStyle = undefined;
      const kept = (await w.figma.getNodeByIdAsync(kId)) !== null, binKept = (await w.figma.getNodeByIdAsync(bin)) !== null;
      const text = kept ? kids(k)[0]?.characters : "gone";
      if (nested) ok(`[KEYED-RACE] into the frame to delete: refused, the result is there with its old text (${r.error ?? "ok"})`, on && r.ok === false && r.failedAt === 2 && kept && binKept && text === "Old" && /part of the result the keyed re-send in ops\[0\] updates .*moved while the batch ran; no delete ran/.test(r.error ?? ""));
      else ok(`[KEYED-RACE] into a frame that stays: the batch lands (${r.error ?? "ok"})`, on && r.ok === true && kept && !binKept && text === "New");
    }
  },
}, {
  name: "a layer the batch made, moved into a frame it deletes while it ran: refused, never lost and reported as made (#306)",
  async run() {
    const child = { name: "New", handle: "n", box: { w: 10, h: 10 } };
    for (const [what, op] of [
      ["a child a re-send adds", { op: "createTree", tree: { key: "k", name: "K", children: [{ text: "Old", name: "T" }, child] } }],
      ["a child of a new tree", { op: "createTree", tree: { name: "Fresh", children: [child] } }],
      ["a new frame", { op: "createFrame", name: "New" }],
    ] as Array<[string, WriteOp]>) for (const into of ["Bin", "Stays"]) {
      const w = await designerWorld();
      const seed = await write(w, [{ op: "createTree", tree: { key: "k", name: "K", children: [{ text: "Old", name: "T" }] } }, { op: "createTree", tree: { name: "Else", children: [{ text: "x", handle: "t" }] } }, { op: "createTree", tree: { name: "Bin" } }, { op: "createTree", tree: { name: "Stays" } }]);
      const of = (name: string): FakeNode | undefined => w.alive().find((x) => x.name === name);
      const bin = String(of("Bin")?.id);
      let on = false;
      w.hooks.onStyle = async () => { const f = of(into), n = of("New"); if (!on && f && n) { on = true; (f.appendChild as (c: FakeNode) => void)(n); } };
      const r = await write(w, [op, { op: "patch", nodeId: seed.applied[1]?.handles?.t ?? "?", set: { styles: { text: "Body" } } }, { op: "delete", nodeId: bin }]);
      w.hooks.onStyle = undefined;
      if (into === "Bin") ok(`[MADE-RACE] ${what}, into the frame to delete: refused, the frame stays and the new layer is taken back (${r.error ?? "ok"})`, on && r.ok === false && !!of("Bin") && !of("New") && r.applied.length === 0 && /the new layer 'New' .* is now inside 'Bin' .*, which ops\[2\] deletes .*no delete ran/.test(r.error ?? ""));
      else ok(`[MADE-RACE] ${what}, into a frame that stays: the batch lands (${r.error ?? "ok"})`, on && r.ok === true && !of("Bin") && !!of("New"));
    }
  },
}, {
  name: "a layer of a re-sent design, moved while the batch ran into a frame the re-send drops: refused, never lost (#349)",
  async run() {
    const box = { w: 10, h: 10 };
    const gone = { name: "Gone", handle: "g", box, children: [{ name: "Inside", box }] };
    const also = { name: "Also gone", handle: "a", box };
    const keep = { name: "Kept", handle: "k", box };
    const stays = { name: "Stays", handle: "s", box };
    const K = (children: unknown[]): WriteOp => ({ op: "createTree", tree: { key: "k", name: "K", children } });
    const first = K([gone, also, keep, stays, { text: "Old", name: "T", handle: "t" }]);
    const added = { name: "New", handle: "n", box, children: [{ name: "New child", box }] };
    const again = K([keep, stays, { text: "Old", name: "T", handle: "t" }, added]);
    type Into = "Gone" | "Inside" | "Stays";
    const run = async (o: { resend?: WriteOp; what?: string; into?: Into; again?: boolean; before?: (id: (name: string) => string) => WriteOp[]; more?: (id: (name: string) => string) => WriteOp[] }) => {
      const w = await designerWorld();
      const seed = await write(w, [first, { op: "createTree", tree: { name: "Else", children: [{ text: "x", handle: "x" }] } }, { op: "createTree", tree: { name: "Scratch" } }]);
      if (!seed.ok) throw new Error(String(seed.error));
      const of = (name: string): FakeNode | undefined => w.alive().find((n) => n.name === name);
      const id = (name: string): string => String(of(name)?.id);
      const before = w.alive().map((n) => String(n.id)).sort();
      let on = false;
      w.hooks.onStyle = async () => {
        if (on && !o.again) return; // `again`: in the approved run too, not only in the card's preview
        on = true;
        if (o.what === undefined) return;
        const n = of(o.what), f = of(o.into ?? "Gone");
        if (!n || !f) throw new Error("nothing to move");
        (f.appendChild as (c: FakeNode) => void)(n);
      };
      const r = await write(w, [o.resend ?? again, ...(o.before ? o.before(id) : []), { op: "patch", nodeId: seed.applied[1]?.handles?.x ?? "?", set: { styles: { text: "Body" } } }, ...(o.more ? o.more(id) : [])]);
      w.hooks.onStyle = undefined;
      if (!on) throw new Error("the edit never ran");
      return { r, has: (name: string) => !!of(name), same: w.alive().map((n) => String(n.id)).sort().join() === before.join() };
    };
    const refused = (x: Awaited<ReturnType<typeof run>>, holds: string): boolean => x.r.ok === false && x.r.failedAt === 0 && x.r.applied.length === 0 && x.same
      && new RegExp("is to be removed .*but it now holds '" + holds + "' .*moved into it while the batch ran; nothing was removed").test(x.r.error ?? "");
    for (const [what, into] of [["New", "Gone"], ["New", "Inside"], ["New child", "Gone"], ["Kept", "Gone"], ["Kept", "Inside"]] as Array<[string, Into]>) {
      const x = await run({ what, into });
      ok(`[RESEND-RACE] '${what}' into '${into}': refused before anything is removed, all put back (${x.r.error ?? "ok"})`, refused(x, what));
    }
    const del = await run({ what: "New", more: (id) => [{ op: "delete", nodeId: id("Scratch") }] });
    ok(`[RESEND-RACE] …and no delete of the batch ran either (${del.r.error ?? "ok"})`, refused(del, "New") && del.has("Scratch"));
    // Moved out of the dropped frame by the batch itself, changed there, then dragged back in: planned as going, named by an op.
    for (const [what, op] of [
      ["patched", (id) => ({ op: "patch", nodeId: id("Inside"), set: { opacity: 0.5 } })],
      ["matched by a rule", () => ({ op: "patchWhere", where: { name: "Inside" }, scope: "file", set: { opacity: 0.5 } })],
      ["only moved", null],
    ] as Array<[string, ((id: (name: string) => string) => WriteOp) | null]>) for (const back of [true, false]) {
      const x = await run({ ...(back ? { what: "Inside", into: "Gone", again: true } : {}), before: (id) => [{ op: "move", nodeId: id("Inside"), parentId: id("Stays") }, ...(op ? [op(id)] : [])] });
      if (back) ok(`[RESEND-RACE] a layer the batch moved out (${what}), dragged back in: refused, nothing removed (${x.r.error ?? "ok"})`, x.r.ok === false && x.r.applied.length === 0 && x.same && /removed by the keyed re-send|of this batch removes/.test(x.r.error ?? "") && /moved while the batch ran; nothing was removed/.test(x.r.error ?? ""));
      else ok(`[RESEND-RACE] a layer the batch moved out (${what}) and left there: the re-send lands and it stays (${x.r.error ?? "ok"})`, x.r.ok === true && !x.has("Gone") && x.has("Inside"));
    }
    // Built anew (a frame that is now a text): the old one goes as a dropped one does.
    const anew = K([{ text: "now a text", name: "Gone", handle: "g" }, also, keep, stays, { text: "Old", name: "T", handle: "t" }, added]);
    const swapped = await run({ resend: anew, what: "Kept", into: "Inside" });
    ok(`[RESEND-RACE] into a frame that is built anew: refused too (${swapped.r.error ?? "ok"})`, refused(swapped, "Kept"));
    // What the new design really drops still goes, and the reply counts each layer that went once (#348).
    for (const [name, o, left, count] of [
      ["nothing moved", {}, [], 3],
      ["the new layer moved into a frame that stays", { what: "New", into: "Stays" }, [], 3],
      ["one dropped layer moved into the other", { what: "Also gone", into: "Gone" }, [], 3],
      ["one dropped layer moved deeper into the other", { what: "Also gone", into: "Inside" }, [], 3],
      ["a layer of the dropped frame moved within it", { what: "Inside", into: "Gone" }, [], 3],
      ["a layer moved out of the dropped frame", { what: "Inside", into: "Stays" }, ["Inside"], 2],
    ] as Array<[string, { what?: string; into?: Into }, string[], number]>) {
      const x = await run(o);
      ok(`[RESEND-COUNT] ${name}: ${count} removed (${String(x.r.applied[0]?.removed)})`, x.r.applied[0]?.removed === count);
      ok(`[RESEND-RACE] ${name}: the re-send lands and drops what the design dropped (${x.r.error ?? "ok"})`,
        x.r.ok === true && !x.has("Gone") && !x.has("Also gone") && x.has("Inside") === left.includes("Inside") && x.has("New") && x.has("New child") && x.has("Kept") && x.has("Stays"));
    }
    // Nested before the re-send: the review card and the reply both count it once. The designer's own layer beside them is
    // in neither.
    for (const [name, into] of [["side by side", null], ["one inside the other", "Gone"], ["one deeper inside the other", "Inside"]] as Array<[string, Into | null]>) {
      const w = await designerWorld({ extra: { clientStorage: { reviewWrites: true } } });
      await write(w, [first]);
      const of = (n: string): FakeNode | undefined => w.alive().find((x) => x.name === n);
      const own = make(w, "createFrame", "Mine", of("K"));
      const f = into ? of(into) : undefined, n = of("Also gone");
      if (f && n) (f.appendChild as (c: FakeNode) => void)(n);
      const from = cards(w).length, before = w.alive().length;
      const r = await write(w, [K([keep, stays, { text: "Old", name: "T", handle: "t" }])]);
      ok(`[RESEND-COUNT] two dropped layers, ${name}: the card says it removes 3 layers (${cardText(cards(w)[from])})`, /removes 3 layers/.test(cardText(cards(w)[from])));
      ok(`[RESEND-COUNT] …so does the reply, and 3 layers left the file (${String(r.applied[0]?.removed)}; ${r.error ?? "ok"})`, r.ok && r.applied[0]?.removed === 3 && before - w.alive().length === 3 && !of("Gone") && !of("Also gone") && own.removed !== true);
    }
  },
}, {
  name: "a layer another op changed, moved into a frame the batch deletes while it ran: refused, never lost and reported as changed (#306)",
  async run() {
    for (const [what, op] of [
      ["a patched layer", (id) => ({ op: "patch", nodeId: id, set: { opacity: 0.5 } })],
      ["a renamed match of a rule", () => ({ op: "patchWhere", where: { name: "Mine" }, scope: "file", set: { opacity: 0.5 } })],
      ["a layer a prototype link goes to", (id, from) => ({ op: "setReactions", nodeId: from, reactions: [{ trigger: "on_click", actions: [{ type: "node", navigation: "navigate", destinationId: id }] }] })],
    ] as Array<[string, (id: string, from: string) => WriteOp]>) for (const into of ["Bin", "Stays"]) {
      const w = await designerWorld();
      const seed = await write(w, [{ op: "createTree", tree: { name: "Mine" } }, { op: "createTree", tree: { name: "Else", children: [{ text: "x", handle: "t" }] } }, { op: "createTree", tree: { name: "Bin" } }, { op: "createTree", tree: { name: "Stays" } }]);
      const of = (name: string): FakeNode | undefined => w.alive().find((x) => x.name === name);
      const mine = of("Mine"), bin = String(of("Bin")?.id);
      let on = false;
      w.hooks.onStyle = async () => { const f = of(into); if (!on && f && mine) { on = true; (f.appendChild as (c: FakeNode) => void)(mine); } };
      const r = await write(w, [op(String(mine?.id), String(of("Else")?.id)), { op: "patch", nodeId: seed.applied[1]?.handles?.t ?? "?", set: { styles: { text: "Body" } } }, { op: "delete", nodeId: bin }]);
      w.hooks.onStyle = undefined;
      if (into === "Bin") ok(`[NAMED-RACE] ${what}, into the frame to delete: refused, both stay, put back (${r.error ?? "ok"})`, on && r.ok === false && !!of("Bin") && !!of("Mine") && (mine?.opacity ?? 1) === 1 && r.applied.length === 0 && /moved while the batch ran; no delete ran/.test(r.error ?? ""));
      else ok(`[NAMED-RACE] ${what}, into a frame that stays: the batch lands (${r.error ?? "ok"})`, on && r.ok === true && !of("Bin") && !!of("Mine"));
    }
  },
}, {
  name: "a batch's deletes take at most 500 existing layers",
  async run() {
    const w = await designerWorld();
    const big = make(w, "createFrame", "Big");
    for (let i = 0; i < 500; i++) make(w, "createFrame", "Cell " + i, big);
    const r = await write(w, [{ op: "delete", nodeId: String(big.id) }]);
    ok("[EXISTING-LIMIT] 501 existing layers in one batch's deletes: refused (" + (r.error ?? "").split("\n")[0] + ")",
      r.ok === false && /the batch's deletes take 501 layers this plugin session did not create, over the 500 one batch may delete/.test(r.error ?? "") && (await w.figma.getNodeByIdAsync(String(big.id))) !== null);
    // Moved out first in the same batch: counted as the delete will leave it (499), and the card says so.
    const a = kids(big)[0], b = kids(big)[1];
    const before = cards(w).length;
    const out = await write(w, [{ op: "move", nodeId: String(a?.id), parentId: w.id(w.n.keep) }, { op: "move", nodeId: String(b?.id), parentId: w.id(w.n.keep) }, { op: "delete", nodeId: String(big.id) }]);
    ok("[EXISTING-LIMIT] two cells moved out first, then the frame deleted: the limit and the card count what the delete takes after the moves (" + (out.error ?? "").split("\n")[0] + ")",
      out.ok === true && /it deletes 499 existing layers/.test(cardText(cards(w)[before])) && /the 498 layers inside it \(499 existing layers\)/.test(cardText(cards(w)[before])) && parentOf(a)?.id === w.id(w.n.keep));
  },
}, {
  name: "a batch's deletes take at most 500 existing layers, an exact fit",
  async run() {
    const w = await designerWorld();
    const big = make(w, "createFrame", "Big");
    for (let i = 0; i < 500; i++) make(w, "createFrame", "Cell " + i, big);
    const first = kids(big)[0];
    if (first && typeof first.remove === "function") (first.remove as () => void)();
    const fits = await write(w, [{ op: "delete", nodeId: String(big.id) }]);
    ok("[EXISTING-LIMIT] exactly 500: deleted (after review)", fits.ok === true && (await w.figma.getNodeByIdAsync(String(big.id))) === null);
  },
}, {
  name: "the dry run's file side: each move and delete the file refuses, and what a delete takes",
  async run() {
    const w = await designerWorld();
    const { n, id } = w;
    const mine = await write(w, [{ op: "createTree", tree: { name: "Mine", handle: "m", children: [{ name: "Inner" }] } }]);
    const r = await impact(w, [
      { op: "delete", nodeId: id(n.old) },
      { op: "delete", nodeId: id(n.pinned) },
      { op: "move", nodeId: id(n.row), parentId: id(n.keep) },
      { op: "delete", nodeId: mine.applied[0]?.handles?.m ?? "?" },
    ]);
    const step = (i: number): Record<string, unknown> => { const s = r?.steps.find((x) => x.index === i); return isObj(s) ? s : {}; };
    ok("[EXISTING-DRY] a delete of the designer's frame, counted as the batch's moves leave it (Row moved out): 3 layers, 3 existing", JSON.stringify(step(0).deletes) === JSON.stringify({ layers: 3, existing: 3 }));
    ok("[EXISTING-DRY] a locked one: the file's refusal", /is locked/.test(String(step(1).problem)));
    ok("[EXISTING-DRY] a move the file allows: no problem said", step(2).problem === undefined);
    ok("[EXISTING-DRY] the session's own: 2 layers, none existing", JSON.stringify(step(3).deletes) === JSON.stringify({ layers: 2, existing: 0 }));
    // Batch-level rules, as the real write applies them: an op naming a node a delete of the batch removes, and the limit.
    const both = await impact(w, [{ op: "delete", nodeId: id(n.old) }, { op: "delete", nodeId: id(n.row) }]);
    ok("[EXISTING-DRY] a delete of a layer another delete of the batch takes: refused on its step, as the write refuses it",
      /is deleted by ops\[0\]/.test(String(both?.steps.find((x) => x.index === 1)?.problem)));
    const halves = [make(w, "createFrame", "Half A"), make(w, "createFrame", "Half B")];
    for (const h of halves) for (let i = 0; i < 300; i++) make(w, "createFrame", "Cell " + i, h);
    const over = await impact(w, halves.map((h): WriteOp => ({ op: "delete", nodeId: id(h) })));
    ok("[EXISTING-DRY] two deletes of 301 existing layers each: the batch's limit is said on the first",
      /the batch's deletes take 602 layers/.test(String(over?.steps.find((x) => x.index === 0)?.problem)));
    const patched = await impact(w, [{ op: "patch", nodeId: id(n.title), set: { name: "T" } }, { op: "delete", nodeId: id(n.old) }]);
    ok("[EXISTING-DRY] a patch of a layer a delete of the batch takes: refused on its step too",
      /is deleted by ops\[1\]/.test(String(patched?.steps.find((x) => x.index === 0 && x.problem !== undefined)?.problem)));
    const childFirst = await impact(w, [{ op: "delete", nodeId: id(n.title) }, { op: "delete", nodeId: id(n.old) }]);
    ok("[EXISTING-DRY] a delete of a layer a later delete takes: refused on its step",
      /is deleted with .* by ops\[1\]/.test(String(childFirst?.steps.find((x) => x.index === 0)?.problem)));
    const outMain = await impact(w, [{ op: "move", nodeId: id(n.icon), parentId: id(n.keep) }]);
    ok("[EXISTING-DRY] a move out of a main component: what follows it is counted (a source edit)",
      isObj(outMain?.steps.find((x) => x.index === 0)?.affects));
    ok("[EXISTING-DRY] the dry run changed nothing", (await w.figma.getNodeByIdAsync(id(n.old))) !== null && parentOf(n.row)?.id === id(n.body));
  },
}];

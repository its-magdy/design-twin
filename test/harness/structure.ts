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
  return { ...w, n: { old, title, body, row, keep, pinned, pinnedChild, holder, lockChild, kit, chip, area, inst, glyph, toggle, off, on }, id };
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
    // Every problem at once, in op order.
    const all = await write(w, [{ op: "delete", nodeId: id(n.pinned) }, { op: "patch", nodeId: id(n.keep), set: { name: "Renamed" } }, { op: "delete", nodeId: id(n.chip) }]);
    ok("[EXISTING-REFUSE] every problem listed at once, nothing run", all.ok === false && /ops\[0\] \(delete\)/.test(all.error ?? "") && /ops\[2\] \(delete\)/.test(all.error ?? "") && n.keep.name === "Keep");
    // Allowed: a variant reordered within its set; a section onto another page.
    const reorder = await write(w, [{ op: "move", nodeId: id(n.on), parentId: id(n.toggle), index: 0 }]);
    ok("[EXISTING] a variant reordered within its own set", reorder.ok === true && kids(n.toggle)[0]?.id === id(n.on));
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
      into.ok === false && /is deleted by ops\[1\]/.test(into.error ?? "") && /Nothing was changed/.test(into.error ?? "") && parentOf(n.chip)?.id === id(n.keep) && (await w.figma.getNodeByIdAsync(id(n.body))) !== null);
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
    ok("[EXISTING-DRY] a delete of the designer's frame: 4 layers, 4 existing", JSON.stringify(step(0).deletes) === JSON.stringify({ layers: 4, existing: 4 }));
    ok("[EXISTING-DRY] a locked one: the file's refusal", /is locked/.test(String(step(1).problem)));
    ok("[EXISTING-DRY] a move the file allows: no problem said", step(2).problem === undefined);
    ok("[EXISTING-DRY] the session's own: 2 layers, none existing", JSON.stringify(step(3).deletes) === JSON.stringify({ layers: 2, existing: 0 }));
    ok("[EXISTING-DRY] the dry run changed nothing", (await w.figma.getNodeByIdAsync(id(n.old))) !== null && parentOf(n.row)?.id === id(n.body));
  },
}];

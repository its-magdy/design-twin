// The designer's locks (figma-plugin/src/locks.ts, docs/write-plane-spec.md decision 27): nothing new goes into a locked
// layer; a change of a locked layer's own values waits for the designer whatever "Review each change first" says (clear in
// every world here) and is named; a rule skips locked matches; a keyed re-send keeps to the same; and a lock put on while
// the card is up, or while the batch runs, is never written through. Each write is checked against its dry run.
import type { WriteImpactReply, WriteOp, WriteOpName, WriteResult } from "../../bridge/src/commands.ts";
import { lineText } from "../../bridge/src/review-card.ts";
import { ok } from "../assert.ts";
import type { FakeNode, PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isImpact = (v: unknown): v is WriteImpactReply => isObj(v) && Array.isArray(v.steps);
const id = (n: FakeNode | undefined): string => String(n?.id);
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
const names = (n: FakeNode | undefined): string => kids(n).map((k) => String(k.name)).join(",");

const THEME = { id: "VariableCollectionId:8:1", name: "Theme", key: "theme", remote: false, defaultModeId: "8:0", modes: [{ modeId: "8:0", name: "Light" }, { modeId: "8:1", name: "Dark" }], variableIds: [] };
type Kind = "createFrame" | "createText" | "createComponent" | "createSection";

/** The designer's "Panel" (locked) holding "Title" and "Row"; "Open" holding "Free", "Note" and a locked "Pin"; "Area" (a
 *  locked section) and "Zone" (an unlocked one). */
async function world(reviewer: "approves" | "real" = "approves", kit = false) {
  const w = await treeWorld({ kit, extra: { reviewer, clientStorage: { reviewWrites: false }, collections: { [THEME.id]: THEME } } });
  await (w.figma.loadFontAsync as (f: unknown) => Promise<void>)({ family: "Inter", style: "Regular" });
  const make = (kind: Kind, name: string, into?: FakeNode): FakeNode => {
    const create = w.figma[kind];
    if (typeof create !== "function") throw new Error("fake: no figma." + kind);
    const n = create();
    n.name = name;
    n.explicitVariableModes = {};
    n.setExplicitVariableModeForCollection = (c: { id: string }, m: string) => { n.explicitVariableModes = { [c.id]: m }; };
    n.clearExplicitVariableModeForCollection = () => { n.explicitVariableModes = {}; };
    if (into) (into.appendChild as (c: FakeNode) => void)(n);
    return n;
  };
  const panel = make("createFrame", "Panel"), title = make("createText", "Title", panel), row = make("createFrame", "Row", panel);
  title.characters = "old";
  const open = make("createFrame", "Open"), free = make("createFrame", "Free", open), note = make("createText", "Note", open), pin = make("createFrame", "Pin", open);
  const area = make("createSection", "Area"), zone = make("createSection", "Zone");
  for (const n of [panel, pin, area]) n.locked = true;
  return { ...w, make, n: { panel, title, row, open, free, note, pin, area, zone } };
}
type World = Awaited<ReturnType<typeof world>>;

const cards = (w: World): PostedMessage[] => w.posted.filter((m) => m.type === "review");
const linesOf = (c: PostedMessage | undefined): string[] => (c?.lines ?? []).map((l) => lineText({ ...l, ops: [] }));
const write = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
async function impact(w: World, ops: WriteOp[]): Promise<WriteImpactReply> {
  const posted = await w.send({ type: "bridge", id: "imp" + w.posted.length, cmd: "writeImpact", args: { ops } });
  const r = [...posted].reverse().find((m) => m.type === "bridge-result");
  const result: unknown = r && r.ok ? r.result : null;
  if (!isImpact(result)) throw new Error("no writeImpact reply: " + JSON.stringify(r));
  return result;
}
/** The write and its dry run: the card it put up (if any), and what the dry run named and refused. */
async function both(w: World, ops: WriteOp[]) {
  const dry = await impact(w, ops);
  const from = cards(w).length;
  const r = await write(w, ops);
  const card = cards(w)[from];
  return { r, card, lines: linesOf(card), dryLocked: dry.locked, dryProblem: dry.steps.map((s) => s.problem).filter((p) => p !== undefined).join("; ") };
}
async function tick(until: () => boolean): Promise<void> { for (let i = 0; i < 200 && !until(); i++) await new Promise((r) => setTimeout(r, 0)); }
/** Send `ops`, wait for the card, do `meanwhile`, then Apply: the reply, or null when the card came back anew instead. */
async function whileUp(w: World, ops: WriteOp[], meanwhile: () => void) {
  const from = cards(w).length;
  const reply = write(w, ops);
  await tick(() => cards(w).length > from);
  const first = cards(w)[from];
  meanwhile();
  void w.send({ type: "review-answer", id: String(first?.id), action: "apply" });
  let r: WriteResult | null = null;
  void reply.then((x) => { r = x; });
  await tick(() => r !== null || cards(w).length > from + 1);
  const again = cards(w)[from + 1];
  const answer = async (action: "apply" | "reject"): Promise<WriteResult> => { void w.send({ type: "review-answer", id: String(again?.id), action }); return reply; };
  return { first, again, r: r as WriteResult | null, answer };
}
const ON_CLICK_BACK = [{ trigger: "on_click", actions: [{ type: "back" }] }];
/** The root a keyed createTree built. */
const builtRoot = (w: World, r: WriteResult): FakeNode => { const n = w.made.find((m) => m.id === r.applied[0]?.id); if (!n) throw new Error("nothing built: " + String(r.error)); return n; };
const byName = (n: FakeNode | undefined, name: string): FakeNode | undefined => kids(n).find((k) => k.name === name);

type Sets = Extract<WriteOpName, "patch" | "setFill" | "setText" | "setReactions" | "setVariableMode" | "clearVariableMode">;
/** Each op that sets a layer's own values, and what shows it did. */
const SETS: { [K in Sets]: { op(n: FakeNode): WriteOp; on: "title" | "row"; seen(n: FakeNode): unknown } } = {
  patch: { on: "row", op: (n) => ({ op: "patch", nodeId: id(n), set: { opacity: 0.5 } }), seen: (n) => n.opacity },
  setFill: { on: "row", op: (n) => ({ op: "setFill", nodeId: id(n), color: "#ff0000" }), seen: (n) => n.fills },
  setText: { on: "title", op: (n) => ({ op: "setText", nodeId: id(n), text: "new" }), seen: (n) => n.characters },
  setReactions: { on: "row", op: (n) => ({ op: "setReactions", nodeId: id(n), reactions: ON_CLICK_BACK }), seen: (n) => n.reactions },
  setVariableMode: { on: "row", op: (n) => ({ op: "setVariableMode", nodeId: id(n), collection: "Theme", mode: "Dark" }), seen: (n) => n.explicitVariableModes },
  clearVariableMode: { on: "row", op: (n) => ({ op: "clearVariableMode", nodeId: id(n), collection: "Theme" }), seen: (n) => n.explicitVariableModes },
};
const seen = (k: Sets, n: FakeNode): string => JSON.stringify(SETS[k].seen(n));

export const cases: Case[] = [{
  name: "a new layer into a locked parent or section is refused before anything runs, in the dry run too",
  async run() {
    const w = await world();
    const { panel, row, open } = w.n;
    const first: WriteOp = { op: "patch", nodeId: id(w.n.free), set: { opacity: 0.5 } };
    for (const [op, says] of [
      [{ op: "createFrame", name: "New", parentId: id(panel) }, /parent 'Panel' \([^)]+\) is locked: the designer locked it, so a write puts nothing into it/],
      [{ op: "createText", text: "New", parentId: id(row) }, /parent 'Row' \([^)]+\) is inside the locked layer 'Panel'/],
      [{ op: "createTree", tree: { name: "New" }, section: "Area" }, /section 'Area' \([^)]+\) is locked/],
    ] as Array<[WriteOp, RegExp]>) {
      const made = w.made.length;
      const x = await both(w, [first, op]);
      ok(`[LOCK] ${op.op} into it: refused whole, nothing made or changed (got ${x.r.error ?? "ok"})`, !x.r.ok && x.r.failedAt === 1 && says.test(String(x.r.error)) && w.made.length === made && w.n.free.opacity === 1 && !x.card);
      ok(`[LOCK] …the dry run refuses it in the same words (got ${x.dryProblem})`, says.test(x.dryProblem));
    }
    const fine = await both(w, [{ op: "createFrame", name: "In", parentId: id(open) }, { op: "createTree", tree: { name: "There" }, section: "Zone" }, { op: "createTree", tree: { name: "Fresh" }, section: "New area", createSection: true }]);
    ok(`[LOCK] an unlocked parent (holding a locked layer), an unlocked section and one still to be made take them (got ${fine.r.error ?? "ok"}, dry: ${fine.dryProblem})`, fine.r.ok && !fine.card && fine.dryProblem === "" && fine.dryLocked === undefined);
  },
}, {
  name: "a new layer whose parent or section is locked while the batch runs is not put into it",
  async run() {
    for (const [what, op, lock] of [
      ["parent", (w: World): WriteOp => ({ op: "createText", text: "New", parentId: id(w.n.open) }), (w: World): FakeNode => w.n.open],
      ["section", (): WriteOp => ({ op: "createTree", tree: { name: "New" }, section: "Zone" }), (w: World): FakeNode => w.n.zone],
    ] as const) {
      const w = await world();
      w.hooks.onReactions = async () => { lock(w).locked = true; };
      const before = names(lock(w));
      // The link's own layer is one that lock does not reach (it would stop the batch itself, below).
      const link = what === "parent" ? w.n.zone : w.n.free;
      const r = await write(w, [{ op: "setReactions", nodeId: id(link), reactions: ON_CLICK_BACK }, op(w)]);
      ok(`[LOCK] a ${what} locked meanwhile: the batch fails and is put back (got ${r.error ?? "ok"})`, !r.ok && /is locked: the designer locked it/.test(String(r.error)) && r.applied.length === 0 && names(lock(w)) === before && JSON.stringify(link.reactions) === "[]");
    }
  },
}, {
  name: "every op that sets a locked layer's values waits, named, with the box clear; the dry run says the same",
  async run() {
    for (const k of Object.keys(SETS) as Sets[]) {
      const w = await world();
      const n = w.n[SETS[k].on];
      if (k === "clearVariableMode") n.explicitVariableModes = { [THEME.id]: "8:1" };
      const was = seen(k, n);
      const x = await both(w, [SETS[k].op(n)]);
      ok(`[LOCK] ${k}: a card, though the box is clear (why: ${String(x.card?.why)})`, x.card?.why === "it changes 1 locked layer");
      ok(`[LOCK] …its first line names the layer and the one it is locked through (got ${String(x.lines[0])})`, x.lines[0] === `Changes 1 locked layer: '${String(n.name)}' (inside the locked 'Panel')` && x.lines.length === 2);
      ok("[LOCK] …approved, it applies", x.r.ok && seen(k, n) !== was);
      ok(`[LOCK] …the dry run names it (got ${JSON.stringify(x.dryLocked)})`, x.dryLocked?.count === 1 && x.dryLocked.layers[0]?.id === id(n) && x.dryLocked.layers[0].inside === "Panel");
    }
    const w = await world();
    const own = await write(w, [{ op: "createTree", tree: { name: "Mine" } }]);
    const mine = builtRoot(w, own);
    mine.locked = true;
    const x = await both(w, [{ op: "patch", nodeId: id(mine), set: { opacity: 0.5 } }]);
    ok(`[LOCK] the same for a layer this session made (got ${String(x.lines[0])})`, x.lines[0] === "Changes 1 locked layer: 'Mine'" && x.r.ok);
    const flow = await both(w, [{ op: "setFlowStart", nodeId: id(w.n.panel), name: "Main" }, { op: "clearFlowStart", nodeId: id(w.n.panel) }]);
    ok(`[LOCK] a flow start on a locked frame changes the page: no card (got ${flow.r.error ?? "ok"})`, flow.r.ok && !flow.card && flow.dryLocked === undefined);
    const loose = await both(w, [{ op: "patch", nodeId: id(w.n.free), set: { opacity: 0.5 } }]);
    ok("[LOCK] an unlocked layer beside a locked one does not wait", loose.r.ok && !loose.card && loose.dryLocked === undefined);
  },
}, {
  name: "one line for the whole batch: each layer once, the names capped, Show me on those layers",
  async run() {
    const w = await world();
    const many = Array.from({ length: 7 }, (_, i) => { const n = w.make("createFrame", "Lock " + i); n.locked = true; return n; });
    const x = await both(w, [...many, many[0] as FakeNode, w.n.free].map((n) => ({ op: "patch" as const, nodeId: id(n), set: { opacity: 0.5 } })));
    ok(`[LOCK] seven, two ops on one of them (got ${String(x.lines[0])})`, x.lines[0] === "Changes 7 locked layers: 'Lock 0', 'Lock 1', 'Lock 2', 'Lock 3', 'Lock 4' and 2 more" && x.lines.filter((l) => /locked/.test(l)).length === 1);
    ok("[LOCK] …Show me holds the seven", x.card?.lines?.[0]?.show?.n === 7);
    ok("[LOCK] …the dry run counts the same", x.dryLocked?.count === 7 && x.dryLocked.layers.length === 5);
  },
}, {
  name: "a layer locked or unlocked while the card is up: the card is shown anew, and only what it names is changed",
  async run() {
    for (const k of Object.keys(SETS) as Sets[]) {
      const w = await world("real");
      const target = SETS[k].on === "title" ? w.n.note : w.n.free;
      if (k === "clearVariableMode") target.explicitVariableModes = { [THEME.id]: "8:1" };
      const was = seen(k, target);
      // The locked "Row" makes the batch wait; the other layer is unlocked when the card goes up.
      const x = await whileUp(w, [{ op: "patch", nodeId: id(w.n.row), set: { opacity: 0.4 } }, SETS[k].op(target)], () => { w.n.open.locked = true; });
      ok(`[LOCK] ${k}: Apply on the old card changes nothing (got ${x.r ? JSON.stringify(x.r) : "a new card"})`, x.r === null && seen(k, target) === was && w.n.row.opacity === 1);
      ok(`[LOCK] …the new card names both (got ${String(linesOf(x.again)[0])})`, linesOf(x.again)[0] === `Changes 2 locked layers: 'Row' (inside the locked 'Panel'), '${String(target.name)}' (inside the locked 'Open')`);
      const r = await x.answer("apply");
      ok("[LOCK] …applied from it, both change", r.ok && seen(k, target) !== was && w.n.row.opacity === 0.4);
    }
    const w = await world("real");
    const x = await whileUp(w, [{ op: "patch", nodeId: id(w.n.row), set: { opacity: 0.4 } }, { op: "patch", nodeId: id(w.n.pin), set: { opacity: 0.4 } }], () => { w.n.pin.locked = false; });
    w.figma.viewport = { scrollAndZoomIntoView: () => {} };
    const all = await w.send({ type: "review-show", id: String(x.again?.id), index: -1 });
    ok(`[LOCK] Show all counts a locked layer once, though two lines name it (got ${JSON.stringify(all.find((m) => m.type === "review-shown")?.text)})`, all.find((m) => m.type === "review-shown")?.text === "Showing 2 layers.");
    ok(`[LOCK] unlocked meanwhile: a new card that no longer names it (got ${String(linesOf(x.again)[0])})`, x.r === null && linesOf(x.again)[0] === "Changes 1 locked layer: 'Row' (inside the locked 'Panel')");
    await x.answer("reject");
    // …and as the approved batch runs: put back, and the card is shown anew with it.
    const v = await world();
    let first = true;
    v.hooks.onReactions = async () => { if (first) v.n.open.locked = true; first = false; };
    const r = await write(v, [{ op: "setReactions", nodeId: id(v.n.row), reactions: ON_CLICK_BACK }, { op: "patch", nodeId: id(v.n.free), set: { opacity: 0.4 } }]);
    ok(`[LOCK] locked as the approved batch runs: a second card names it before it changes (got ${JSON.stringify(cards(v).map((c) => linesOf(c)[0]))})`, r.ok && cards(v).length === 2 && linesOf(cards(v)[1])[0] === "Changes 2 locked layers: 'Row' (inside the locked 'Panel'), 'Free' (inside the locked 'Open')" && v.n.free.opacity === 0.4);
  },
}, {
  name: "a batch that needed no review and meets a lock made while it runs fails and is put back",
  async run() {
    for (const k of Object.keys(SETS) as Sets[]) {
      const w = await world();
      const target = SETS[k].on === "title" ? w.n.note : w.n.free;
      if (k === "clearVariableMode") target.explicitVariableModes = { [THEME.id]: "8:1" };
      const was = seen(k, target);
      let first = true;
      w.hooks.onReactions = async () => { if (first) w.n.open.locked = true; first = false; };
      const r = await write(w, [{ op: "setReactions", nodeId: id(w.n.zone), reactions: ON_CLICK_BACK }, SETS[k].op(target)]);
      ok(`[LOCK] ${k}: not written through (got ${r.error ?? "ok"})`, !r.ok && r.failedAt === 1 && /was locked while the write was being applied/.test(String(r.error)) && seen(k, target) === was);
      ok("[LOCK] …what had run is put back, and no card went up", r.applied.length === 0 && r.restored?.length === 1 && JSON.stringify(w.n.zone.reactions) === "[]" && cards(w).length === 0);
    }
  },
}, {
  name: "a layer locked between two steps of its own patch keeps nothing of it",
  async run() {
    const w = await world("approves", true);
    w.n.note.characters = "Note";
    w.hooks.onStyle = async () => { w.n.open.locked = true; };
    const r = await write(w, [{ op: "patch", nodeId: id(w.n.note), set: { styles: { text: "Body" }, name: "Renamed" } }]);
    ok(`[LOCK] locked while its text style is set: put back whole (got ${r.error ?? "ok"})`, !r.ok && /was locked while the write was being applied/.test(String(r.error)) && r.applied.length === 0 && w.n.note.name === "Note" && w.n.note.textStyleId === "");
  },
}, {
  name: "a rule skips locked matches and says which; the counts and the token are of what will change",
  async run() {
    const w = await world();
    const RULE: WriteOp = { op: "patchWhere", where: { name: "Row*" }, set: { opacity: 0.5 } };
    const a = w.make("createFrame", "Row A"), b = w.make("createFrame", "Row B");
    const dry = (await impact(w, [RULE])).steps[0]?.match;
    ok(`[LOCK] the dry run: two will change, one is skipped by name (got ${JSON.stringify(dry)})`, dry?.total === 2 && /^2\./.test(dry.token) && dry.samples.every((s) => s.name !== "Row") && dry.locked?.count === 1 && dry.locked.layers[0]?.name === "Row" && dry.locked.layers[0].inside === "Panel");
    const x = await both(w, [{ ...RULE, ...(dry ? { token: dry.token } : {}) }]);
    ok(`[LOCK] the card says it too, and nothing locked is changed (got ${JSON.stringify(x.lines)})`, x.lines.length === 1 && x.lines[0] === "2 layers matching name 'Row*': opacity 100% → 50% — on 'Page 1' (2); skips 1 locked layer: 'Row' (inside the locked 'Panel')" && !/locked/.test(String(x.card?.why)));
    ok(`[LOCK] …and so does the reply (got ${JSON.stringify(x.r)})`, x.r.ok && x.r.applied[0]?.matched === 2 && x.r.applied[0].skippedLocked?.count === 1 && x.r.applied[0].skippedLocked.layers[0]?.id === id(w.n.row) && w.n.row.opacity === 1 && a.opacity === 0.5 && b.opacity === 0.5);
    const ONLY: WriteOp = { op: "patchWhere", where: { name: "Row" }, set: { opacity: 0.5 } };
    const all = await both(w, [ONLY]);
    ok(`[LOCK] all of them locked: refused, as no match is, naming them (got ${all.r.error ?? "ok"})`, !all.r.ok && !all.card && /matches only locked layers on the current page, so it skips 1 locked layer: 'Row' \(inside the locked 'Panel'\): nothing to change/.test(String(all.r.error)));
    const none = (await impact(w, [ONLY])).steps[0];
    ok("[LOCK] …the dry run shows 0 matches and the skipped one, as it shows no match", none?.problem === undefined && none?.match?.total === 0 && none.match.locked?.count === 1);
  },
}, {
  name: "a rule's match locked or unlocked while the card is up, or as the batch runs, is never patched unseen",
  async run() {
    const RULE: WriteOp = { op: "patchWhere", where: { name: "Row*" }, set: { opacity: 0.5 } };
    for (const [what, change] of [["locked", (a: FakeNode) => { a.locked = true; }], ["unlocked", (_a: FakeNode, w: World) => { w.n.panel.locked = false; }]] as const) {
      const w = await world("real");
      const a = w.make("createFrame", "Row A"), b = w.make("createFrame", "Row B");
      const x = await whileUp(w, [RULE], () => { change(a, w); });
      ok(`[LOCK] one ${what} meanwhile: refused whole (got ${x.r?.error ?? "ok or a new card"})`, x.r?.ok === false && /not the ones the card showed/.test(String(x.r.error)) && [a, b, w.n.row].every((n) => n.opacity === 1));
    }
    const w = await world();
    const a = w.make("createFrame", "Row A"), b = w.make("createFrame", "Row B");
    w.hooks.onReactions = async () => { b.locked = true; };
    const r = await write(w, [{ op: "setReactions", nodeId: id(w.n.free), reactions: ON_CLICK_BACK }, RULE]);
    ok(`[LOCK] one locked as the batch runs: all of it is put back (got ${r.error ?? "ok"})`, !r.ok && /'Row B' \([^)]+\) was locked while/.test(String(r.error)) && a.opacity === 1 && b.opacity === 1 && JSON.stringify(w.n.free.reactions) === "[]");
  },
}, {
  name: "a keyed re-send: updating a locked layer waits, named; adding, reordering or removing around a lock is refused",
  async run() {
    const tree = (o: { radius?: number; children?: Array<Record<string, unknown>> } = {}): WriteOp => ({ op: "createTree", tree: { key: "home", name: "Home", children: [{ name: "Bar", handle: "bar", radius: o.radius ?? 2, children: o.children ?? [{ name: "One", handle: "one" }, { name: "Two", handle: "two" }] }, { name: "Foot", handle: "foot" }] } });
    const start = async (lock: "Bar" | "One" | "Home"): Promise<{ w: World; root: FakeNode; bar: FakeNode }> => {
      const w = await world();
      const root = builtRoot(w, await write(w, [tree()]));
      const bar = byName(root, "Bar") as FakeNode;
      const n = lock === "Home" ? root : lock === "Bar" ? bar : byName(bar, "One");
      if (n) n.locked = true;
      return { w, root, bar };
    };
    const s = await start("Bar");
    const same = await both(s.w, [tree()]);
    ok("[LOCK] the same spec again changes nothing: no card", same.r.ok && !same.card && same.dryLocked === undefined && same.r.applied[0]?.unchanged === true);
    const up = await both(s.w, [tree({ radius: 9 })]);
    ok(`[LOCK] an update of it waits, named, and applies (got ${JSON.stringify(up.lines)}, ${up.r.error ?? "ok"})`, up.lines[0] === "Changes 1 locked layer: 'Bar'" && up.r.ok && s.bar.cornerRadius === 9 && up.dryLocked?.count === 1 && up.dryLocked.layers[0]?.id === id(s.bar) && up.dryProblem === "");
    for (const [what, lock, children, says] of [
      ["a child added inside it", "Bar", [{ name: "One", handle: "one" }, { name: "Two", handle: "two" }, { name: "Three" }], /the spec adds or reorders layers, and the frame 'Bar' \([^)]+\) is locked/],
      ["its children reordered", "Bar", [{ name: "Two", handle: "two" }, { name: "One", handle: "one" }], /the spec adds or reorders layers, and the frame 'Bar' \([^)]+\) is locked/],
      ["the same inside a locked root", "Home", [{ name: "Two", handle: "two" }, { name: "One", handle: "one" }], /the frame 'Bar' \([^)]+\) is inside the locked layer 'Home'/],
      ["a locked layer dropped", "One", [{ name: "Two", handle: "two" }], /'One' \([^)]+\) is no longer in the spec, but it is locked/],
      ["a layer inside a locked one dropped", "Bar", [{ name: "Two", handle: "two" }], /'One' \([^)]+\) is no longer in the spec, but it is inside the locked layer 'Bar'/],
    ] as Array<[string, "Bar" | "One" | "Home", Array<Record<string, unknown>>, RegExp]>) {
      const t = await start(lock);
      const x = await both(t.w, [{ op: "patch", nodeId: id(t.w.n.free), set: { opacity: 0.5 } }, tree({ children })]);
      ok(`[LOCK] ${what}: refused before anything runs (got ${x.r.error ?? "ok"})`, !x.r.ok && !x.card && x.r.failedAt === 1 && says.test(String(x.r.error)) && names(t.bar) === "One,Two" && t.w.n.free.opacity === 1);
      ok(`[LOCK] …the dry run too (got ${x.dryProblem})`, says.test(x.dryProblem));
    }
    const held = await start("One");
    const gone = await both(held.w, [{ op: "createTree", tree: { key: "home", name: "Home", children: [{ name: "Foot", handle: "foot" }] } }]);
    ok(`[LOCK] a layer that holds a locked one dropped: refused (got ${gone.r.error ?? "ok"})`, !gone.r.ok && /'Bar' \([^)]+\) is no longer in the spec, but it holds the locked layer 'One'/.test(String(gone.r.error)) && /holds the locked layer 'One'/.test(gone.dryProblem));
    const moved = await start("One");
    const order = await both(moved.w, [tree({ children: [{ name: "Two", handle: "two" }, { name: "One", handle: "one" }] })]);
    ok(`[LOCK] a locked child that changes place in an unlocked frame is a change of it: waits, named (got ${JSON.stringify(order.lines)})`, order.r.ok && order.lines[0] === "Changes 1 locked layer: 'One'" && names(moved.bar) === "Two,One" && order.dryLocked?.count === 1);
  },
}, {
  name: "a keyed re-send that meets a lock made while it ran fails and is put back",
  async run() {
    const tree = (radius: number, extra: Array<Record<string, unknown>> = [], keep = true): WriteOp => ({ op: "createTree", tree: { key: "home", name: "Home", children: [{ name: "Bar", handle: "bar", radius }, ...(keep ? [{ name: "Foot", handle: "foot" }] : []), ...extra] } });
    for (const [what, op, lock, says] of [
      ["an updated layer", tree(9), "Bar", /'Bar' \([^)]+\) was locked while the write was being applied/],
      ["the frame a layer is added to", tree(2, [{ name: "New" }]), "Home", /the frame 'Home' \([^)]+\) is locked/],
      ["a layer to be removed", tree(2, [], false), "Foot", /'Foot' \([^)]+\) is to be removed .*it is locked/],
    ] as Array<[string, WriteOp, string, RegExp]>) {
      const w = await world();
      const root = builtRoot(w, await write(w, [tree(2)]));
      w.hooks.onReactions = async () => { const n = lock === "Home" ? root : byName(root, lock); if (n) n.locked = true; };
      const r = await write(w, [{ op: "setReactions", nodeId: id(w.n.free), reactions: ON_CLICK_BACK }, op]);
      ok(`[LOCK] ${what} (got ${r.error ?? "ok"})`, !r.ok && says.test(String(r.error)) && names(root) === "Bar,Foot" && byName(root, "Bar")?.cornerRadius === 2 && JSON.stringify(w.n.free.reactions) === "[]");
    }
  },
}, {
  // Decision 27's one exception (#443): the record this plugin keeps on a layer is not a value of the layer.
  name: "a keyed re-send that sets none of a locked layer's values updates the plugin's record on it without a card (#443)",
  async run() {
    type Child = Record<string, unknown>;
    const tree = (bar: Child, extra: Child[] = []): WriteOp => ({ op: "createTree", tree: { key: "home", name: "Home", children: [bar, { name: "Foot", handle: "foot" }, ...extra] } });
    const data = (n: FakeNode, k: string): string => (n.getPluginData as (key: string) => string)(k);
    const stored = (n: FakeNode): Record<string, unknown> => JSON.parse(data(n, "dtwin.spec")) as Record<string, unknown>;
    const look = (n: FakeNode): string => JSON.stringify([n.id, n.name, n.locked, n.cornerRadius, n.x, n.y, n.width, n.height, n.opacity, n.visible, n.fills, id(n.parent as FakeNode | undefined)]);
    const start = async (): Promise<{ w: World; root: FakeNode; bar: FakeNode; was: string; spec: string; ids: string }> => {
      const w = await world();
      const root = builtRoot(w, await write(w, [tree({ name: "Bar", radius: 2 })]));
      const bar = byName(root, "Bar") as FakeNode;
      bar.locked = true;
      return { w, root, bar, was: look(bar), spec: data(bar, "dtwin.spec"), ids: data(bar, "dtwin.id") + "|" + data(bar, "dtwin.parent") + "|" + data(bar, "dtwin.key") };
    };
    const idsOf = (n: FakeNode): string => data(n, "dtwin.id") + "|" + data(n, "dtwin.parent") + "|" + data(n, "dtwin.key");

    // 1. The issue's steps: only a handle gained.
    const s = await start();
    const dry = await impact(s.w, [tree({ name: "Bar", handle: "bar", radius: 2 })]);
    const h = await both(s.w, [tree({ name: "Bar", handle: "bar", radius: 2 })]);
    ok(`[LOCK-RECORD] a handle gained: applied with no card (got ${h.r.error ?? "ok"}, ${JSON.stringify(h.lines)})`, h.r.ok && !h.card && cards(s.w).length === 0);
    ok(`[LOCK-RECORD] …the dry run names no locked layer, counts no changed layer and refuses nothing (got ${JSON.stringify(dry)})`, dry.locked === undefined && dry.steps.length === 1 && dry.steps[0]?.changedLayers === 0 && dry.steps[0]?.problem === undefined);
    ok(`[LOCK-RECORD] …the reply lists no changed layer, and gives the handle's id (got ${JSON.stringify(h.r.applied[0])})`, h.r.applied[0]?.changed === undefined && h.r.applied[0]?.created === undefined && h.r.applied[0]?.removed === undefined && JSON.stringify(h.r.applied[0]?.handles) === JSON.stringify({ bar: id(s.bar) }));
    ok(`[LOCK-RECORD] …the stored spec gains the handle and nothing else (got ${data(s.bar, "dtwin.spec")}, was ${s.spec})`, stored(s.bar).handle === "bar" && JSON.stringify({ ...stored(s.bar), handle: undefined }) === s.spec && s.spec === JSON.stringify({ name: "Bar", radius: 2 }) && idsOf(s.bar) === s.ids);
    ok(`[LOCK-RECORD] …nothing Figma shows of the layer changed: its values, name, lock, id and place (got ${look(s.bar)}, was ${s.was})`, look(s.bar) === s.was && s.bar.locked === true && names(s.root) === "Bar,Foot");

    // …and the other fields a spec accepts that set nothing.
    const q = await start();
    const quiet = await both(q.w, [tree({ name: "Bar", radius: 2, renderBox: { x: 0, y: 0, w: 10, h: 10 } })]);
    ok(`[LOCK-RECORD] a field that sets nothing (\`renderBox\`): no card, the record alone (got ${quiet.r.error ?? "ok"}, ${data(q.bar, "dtwin.spec")})`, quiet.r.ok && !quiet.card && quiet.dryLocked === undefined && stored(q.bar).renderBox !== undefined && look(q.bar) === q.was);

    // 2. Control: the same re-send with a value changed waits, and names the layer.
    const c = await start();
    const ctl = await both(c.w, [tree({ name: "Bar", handle: "bar", radius: 3 })]);
    ok(`[LOCK-RECORD] control, a value changes too: waits, named (got ${JSON.stringify(ctl.lines)}, ${ctl.r.error ?? "ok"})`, ctl.r.ok && ctl.lines[0] === "Changes 1 locked layer: 'Bar'" && ctl.dryLocked?.count === 1 && ctl.dryLocked.layers[0]?.id === id(c.bar) && c.bar.cornerRadius === 3 && stored(c.bar).handle === "bar");
    // …its name is a value: waits too. (A layer with a name of its own pairs by it, so the handle is given first.)
    const nm = await start();
    await write(nm.w, [tree({ name: "Bar", handle: "bar", radius: 2 })]);
    const renamed = await both(nm.w, [tree({ name: "Bar 2", handle: "bar", radius: 2 })]);
    ok(`[LOCK-RECORD] control, the name changes: waits, named (got ${JSON.stringify(renamed.lines)}, ${renamed.r.error ?? "ok"})`, renamed.r.ok && /^Changes 1 locked layer: /.test(String(renamed.lines[0])) && renamed.dryLocked?.count === 1 && nm.bar.name === "Bar 2");
    // …and its place among its siblings.
    const pl = await start();
    await write(pl.w, [tree({ name: "Bar", handle: "bar", radius: 2 })]);
    const placed = await both(pl.w, [{ op: "createTree", tree: { key: "home", name: "Home", children: [{ name: "Foot", handle: "foot" }, { name: "Bar", handle: "bar", radius: 2 }] } }]);
    ok(`[LOCK-RECORD] control, its place changes: waits, named (got ${JSON.stringify(placed.lines)}, ${placed.r.error ?? "ok"})`, placed.r.ok && placed.lines[0] === "Changes 1 locked layer: 'Bar'" && placed.dryLocked?.count === 1 && names(pl.root) === "Foot,Bar");

    // 3. From then on the layer is known by that handle alone: without it, or with another, it counts as dropped.
    for (const [what, bar] of [["without the handle", { name: "Bar", radius: 2 }], ["with another handle", { name: "Bar", handle: "top", radius: 2 }]] as Array<[string, Child]>) {
      const t = await start();
      await write(t.w, [tree({ name: "Bar", handle: "bar", radius: 2 })]);
      const before = [look(t.bar), data(t.bar, "dtwin.spec"), idsOf(t.bar), names(t.root)].join("|");
      const x = await both(t.w, [tree(bar)]);
      ok(`[LOCK-RECORD] a further re-send ${what}: refused as a locked layer dropped, in the dry run too (got ${x.r.error ?? "ok"}; ${x.dryProblem})`,
        !x.r.ok && !x.card && /'Bar' \([^)]+\) is no longer in the spec, but it is locked/.test(String(x.r.error)) && /'Bar' \([^)]+\) is no longer in the spec, but it is locked/.test(x.dryProblem));
      ok(`[LOCK-RECORD] …and it changed nothing, the record included`, [look(t.bar), data(t.bar, "dtwin.spec"), idsOf(t.bar), names(t.root)].join("|") === before && x.r.applied.length === 0);
    }
    // …a child added inside it is refused as ever, with the record as it was.
    const inside = await start();
    const added = await both(inside.w, [tree({ name: "Bar", handle: "bar", radius: 2, children: [{ name: "New" }] })]);
    ok(`[LOCK-RECORD] a handle and a child added inside: refused, the record as it was (got ${added.r.error ?? "ok"})`, !added.r.ok && !added.card && /the frame 'Bar' \([^)]+\) is locked/.test(String(added.r.error)) && data(inside.bar, "dtwin.spec") === inside.spec && kids(inside.bar).length === 0);

    // 4. A later op of the batch fails: the record goes back with the rest.
    const f = await start();
    f.w.hooks.onReactions = async () => { f.w.n.open.locked = true; };
    const failed = await write(f.w, [tree({ name: "Bar", handle: "bar", radius: 2 }), { op: "setReactions", nodeId: id(f.w.n.free), reactions: ON_CLICK_BACK }]);
    ok(`[LOCK-RECORD] a later op fails: the stored record is put back (got ${failed.error ?? "ok"}; ${data(f.bar, "dtwin.spec")})`, !failed.ok && failed.failedAt === 1 && failed.applied.length === 0 && data(f.bar, "dtwin.spec") === f.spec && idsOf(f.bar) === f.ids && look(f.bar) === f.was);

    // 5. A layer locked while a card for another layer is up: the record-only update needs no second card.
    const u = await world("real");
    const root = builtRoot(u, await write(u, [tree({ name: "Bar", radius: 2 })]));
    const bar = byName(root, "Bar") as FakeNode;
    const from = cards(u).length;
    const late = await whileUp(u, [{ op: "patch", nodeId: id(u.n.pin), set: { opacity: 0.4 } }, tree({ name: "Bar", handle: "bar", radius: 2 })], () => { bar.locked = true; });
    ok(`[LOCK-RECORD] locked while another layer's card is up: applies on that one card (got ${late.r ? late.r.error ?? "ok" : "a second card"}; ${cards(u).length - from} card(s))`, !!late.r && late.r.ok && !late.again && cards(u).length === from + 1 && stored(bar).handle === "bar" && bar.cornerRadius === 2 && bar.locked === true && u.n.pin.opacity === 0.4);
  },
}, {
  name: "a layer locked during the very await that writes it: put back, and nothing passes without a card",
  async run() {
    const PAINT = "S:warm,", GLOW = "S:glow,";
    const styled = async (): Promise<World> => {
      const w = await world("approves", true);
      for (const st of [{ id: PAINT, name: "Warm", key: "local-warm", type: "PAINT", paints: [{ type: "SOLID", color: { r: 1, g: 0, b: 0 } }] }, { id: GLOW, name: "Glow", key: "local-glow", type: "EFFECT", effects: [{ type: "LAYER_BLUR", blurType: "NORMAL", radius: 4, visible: true }] }]) {
        w.scene.styles[st.id] = st;
        (st.type === "PAINT" ? w.scene.localStyles.paint : w.scene.localStyles.effect).push(st);
      }
      return w;
    };
    const during = (n: FakeNode, setter: string, then: () => void): void => {
      const real = n[setter] as (v: unknown) => Promise<void>;
      let first = true;
      n[setter] = async (v: unknown) => { await real(v); if (first) then(); first = false; };
    };
    const look = (n: FakeNode): string => JSON.stringify([n.reactions, n.fills, n.fillStyleId, n.strokes, n.strokeStyleId, n.effects, n.effectStyleId, n.name]);
    for (const [what, setter, op] of [
      ["prototype links", "setReactionsAsync", (n) => ({ op: "setReactions", nodeId: id(n), reactions: ON_CLICK_BACK })],
      ["a paint style", "setFillStyleIdAsync", (n) => ({ op: "patch", nodeId: id(n), set: { styles: { fill: "Warm" } } })],
      ["a stroke style", "setStrokeStyleIdAsync", (n) => ({ op: "patch", nodeId: id(n), set: { styles: { stroke: "Warm" } } })],
      ["an effect style", "setEffectStyleIdAsync", (n) => ({ op: "patch", nodeId: id(n), set: { styles: { effect: "Glow" } } })],
    ] as Array<[string, string, (n: FakeNode) => WriteOp]>) {
      const w = await styled();
      const { free, open, pin } = w.n;
      const was = look(free);
      during(free, setter, () => { open.locked = true; });
      const r = await write(w, [op(free)]);
      ok(`[LOCK] ${what}, no card: put back and refused (got ${r.error ?? "ok"})`, !r.ok && /'Free' \([^)]+\) was locked while the write was being applied/.test(String(r.error)) && r.applied.length === 0 && look(free) === was && cards(w).length === 0);
      // With a card up for another layer: it comes back anew, naming this one, and then applies.
      const v = await styled();
      during(v.n.free, setter, () => { v.n.open.locked = true; });
      const again = await write(v, [{ op: "patch", nodeId: id(v.n.pin), set: { opacity: 0.4 } }, op(v.n.free)]);
      ok(`[LOCK] …under a card: a second one names it first (got ${JSON.stringify(cards(v).map((c) => linesOf(c)[0]))}, ${again.error ?? "ok"})`, again.ok && cards(v).length === 2 && /'Free' \(inside the locked 'Open'\)/.test(String(linesOf(cards(v)[1])[0])) && look(v.n.free) !== was);
      const named = await styled();
      const x = await both(named, [op(named.n.pin)]);
      ok(`[LOCK] …a locked layer the designer was shown takes it (${x.r.error ?? "ok"})`, x.r.ok && cards(named).length === 1 && String(pin.name) === "Pin");
    }
    // …and rejected there instead, nothing of the first run is left.
    const j = await world("real");
    during(j.n.free, "setReactionsAsync", () => { j.n.open.locked = true; });
    const up = await whileUp(j, [{ op: "patch", nodeId: id(j.n.pin), set: { opacity: 0.4 } }, { op: "setReactions", nodeId: id(j.n.free), reactions: ON_CLICK_BACK }], () => {});
    const left = JSON.stringify(j.n.free.reactions);
    await up.answer("reject");
    ok(`[LOCK] prototype links under a card: taken back before it is shown anew, and rejected there (got ${left})`, up.r === null && left === "[]" && JSON.stringify(j.n.free.reactions) === "[]" && j.n.pin.opacity === 1);
    // A swap gives its instance the layer's links: the layer locked meanwhile stays, and the instance goes.
    const s = await world();
    const comp = s.make("createComponent", "Chip");
    s.n.free.reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }];
    const create = comp.createInstance as () => FakeNode;
    comp.createInstance = () => { const n = create(); during(n, "setReactionsAsync", () => { s.n.open.locked = true; }); return n; };
    const swap = await write(s, [{ op: "replaceWithInstance", nodeId: id(s.n.free), component: "Chip" }]);
    ok(`[LOCK] a swapped layer locked as its links are given to the instance: refused, the instance taken back (got ${swap.error ?? "ok"}, ${names(s.n.open)})`, !swap.ok && /locked/.test(String(swap.error)) && names(s.n.open) === "Free,Note,Pin" && s.n.free.removed === false);
    // The re-send's own awaits: a font, then a text style on a kept text.
    const w = await styled();
    const tree = (style: boolean): WriteOp => ({ op: "createTree", tree: { key: "home", name: "Home", children: [{ name: "Head", handle: "head", text: "Hi", ...(style ? { styles: { text: "Body" } } : {}) }] } });
    const root = builtRoot(w, await write(w, [tree(false)]));
    w.hooks.onStyle = async () => { root.locked = true; };
    const r = await write(w, [tree(true)]);
    ok(`[LOCK] a kept text of a re-send, as its text style is set: put back (got ${r.error ?? "ok"})`, !r.ok && /'Head' \([^)]+\) was locked while/.test(String(r.error)) && r.applied.length === 0 && byName(root, "Head")?.textStyleId === "");
    // A layer built into a frame that is locked as the layer's own text style is set.
    const b = await styled();
    const home = builtRoot(b, await write(b, [{ op: "createTree", tree: { key: "home", name: "Home", children: [{ name: "One" }] } }]));
    b.hooks.onStyle = async () => { home.locked = true; };
    const into = await write(b, [{ op: "createTree", tree: { key: "home", name: "Home", children: [{ name: "One" }, { name: "New", text: "Hi", styles: { text: "Body" } }] } }]);
    ok(`[LOCK] a layer built into a frame locked meanwhile: taken back (got ${into.error ?? "ok"})`, !into.ok && /the frame 'Home' \([^)]+\) is locked/.test(String(into.error)) && names(home) === "One");
  },
}, {
  name: "a re-send that adds or rebuilds a layer never moves a locked one beside it, nor the designer's own",
  async run() {
    type Kid = Record<string, unknown>;
    const A: Kid = { name: "A", handle: "a" }, B: Kid = { name: "B", handle: "b" }, C: Kid = { name: "C", handle: "c" }, N: Kid = { name: "N", handle: "n" };
    const asText = (k: Kid): Kid => ({ ...k, text: "new" });
    const tree = (children: Kid[]): WriteOp => ({ op: "createTree", tree: { key: "home", name: "Home", children } });
    for (const [what, children, after, note, first] of [
      ["one before it built anew", [asText(A), B, C], "A,B,Note,C", 2],
      ["the first and the last built anew", [asText(A), B, asText(C)], "A,B,C", null],
      ["one added first", [N, A, B, C], "N,A,B,C", null],
      ["one added right before it", [A, N, B, C], "A,N,B,C", null],
      ["one added right after it", [A, B, N, C], "A,B,Note,N,C", 2],
      ["one built anew and put after it", [B, asText(A), C], "B,A,C", null],
      ["one before it dropped, one added last", [B, C, N], "B,C,N", null],
      ["both beside the designer's own built anew and swapped", [B, asText(C), asText(A)], "B,C,Note,A", 2, [B, A, C]],
      ["two built anew, and swapped around it", [asText(C), asText(A), B], "C,Note,A,B", 1, [A, C, B]],
      ["two built anew, and swapped around it and a kept one", [asText(C), B, asText(A)], "C,Note,B,A", 1],
      ["one added before the designer's own layer", [N, A, B, C], "N,A,Note,B,C", 1],
    ] as Array<[string, Kid[], string, number | null, Kid[]?]>) {
      const w = await world();
      const root = builtRoot(w, await write(w, [tree(first ?? [A, B, C])]));
      const b = byName(root, "B") as FakeNode;
      b.locked = true;
      const insert = root.insertChild as (i: number, n: FakeNode) => void;
      if (note !== null) { const n = w.make("createFrame", "Note"); insert(note, n); n.locked = true; }
      const moved: string[] = [];
      root.insertChild = (i: number, n: FakeNode) => { if (n.locked === true) moved.push(String(n.name)); insert(i, n); };
      const x = await both(w, [tree(children)]);
      ok(`[LOCK] ${what}: applied with no card, no locked layer moved or named (got ${x.r.error ?? "ok"}, ${names(root)}, moved ${moved.join() || "none"})`, x.r.ok && !x.card && names(root) === after && moved.length === 0 && x.dryLocked === undefined && x.dryProblem === "" && byName(root, "B") === b);
    }
    // One that does change place: named by the dry run and the card, and only what is named moves.
    const w = await world();
    const root = builtRoot(w, await write(w, [tree([A, B, C])]));
    for (const k of kids(root)) k.locked = true;
    const insert = root.insertChild as (i: number, n: FakeNode) => void;
    const moved: string[] = [];
    root.insertChild = (i: number, n: FakeNode) => { moved.push(String(n.name)); insert(i, n); };
    const x = await both(w, [tree([B, N, A, C])]);
    ok(`[LOCK] two swapped around a new one: a card for those two, and the third stays (got ${JSON.stringify(x.lines)}, ${names(root)}, moved ${moved.join()})`, x.r.ok && x.lines[0] === "Changes 2 locked layers: 'B', 'A'" && x.dryLocked?.count === 2 && names(root) === "B,N,A,C" && moved.indexOf("C") < 0);
    // A batch that fails after the reorder: back in the old order, the same layers moved and no other.
    const v = await world();
    const home = builtRoot(v, await write(v, [tree([A, B, C])]));
    const put = home.insertChild as (i: number, n: FakeNode) => void;
    (byName(home, "C") as FakeNode).locked = true;
    const touched: string[] = [];
    home.insertChild = (i: number, n: FakeNode) => { touched.push(String(n.name)); put(i, n); };
    const failed = await write(v, [tree([B, A, C, N]), { op: "createFrame", parentId: "missing:1" }]);
    ok(`[LOCK] put back with its batch: the old order, the locked one never moved (got ${names(home)}, moved ${touched.join()})`, !failed.ok && names(home) === "A,B,C" && touched.length > 0 && touched.indexOf("C") < 0);
  },
}, {
  name: "the dry run of a `bind: true` re-send refuses what the write refuses, and names what it changes",
  async run() {
    type Kid = Record<string, unknown>;
    const STYLE = { id: "S:label,", name: "Label", key: "local-label", type: "TEXT", fontName: { family: "Inter", style: "Regular" }, fontSize: 14, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PERCENT", value: 0 }, textCase: "ORIGINAL", textDecoration: "NONE" };
    const word = (size: number): Kid => ({ name: "Word", handle: "word", text: "Hi", font: { family: "Inter", weight: "Regular", size } });
    const one: Kid = { name: "One", handle: "one" };
    const tree = (bar: Kid[] | null, radius = 2): WriteOp => ({ op: "createTree", bind: true, tree: { key: "home", name: "Home", children: [...(bar ? [{ name: "Bar", handle: "bar", radius, children: bar }] : []), { name: "Foot", handle: "foot" }] } });
    const start = async (lock: "Bar" | "One" | "Word" | null) => {
      const w = await world();
      w.scene.localStyles.text.push(STYLE);
      w.scene.styles[STYLE.id] = STYLE;
      const root = builtRoot(w, await write(w, [tree([one, word(14)])]));
      const bar = byName(root, "Bar") as FakeNode;
      const n = lock === "Bar" ? bar : lock ? byName(bar, lock) : undefined;
      if (n) n.locked = true;
      return { w, bar };
    };
    for (const [what, lock, op, says] of [
      ["a locked layer dropped", "One", tree([word(14)]), /'One' \([^)]+\) is no longer in the spec, but it is locked/],
      ["a layer that holds one dropped", "One", tree(null), /'Bar' \([^)]+\) is no longer in the spec, but it holds the locked layer 'One'/],
      ["a locked layer built anew", "One", tree([{ ...one, text: "x" }, word(14)]), /'One' \([^)]+\) is built anew \([^)]+\), but it is locked/],
      ["a layer added inside a locked one", "Bar", tree([one, word(14), { name: "Two" }]), /the spec adds or reorders layers, and the frame 'Bar' \([^)]+\) is locked/],
      ["the order changed inside a locked one", "Bar", tree([word(14), one]), /the spec adds or reorders layers, and the frame 'Bar' \([^)]+\) is locked/],
      ["a locked text whose new size binds no style, so it is built anew", "Word", tree([one, word(15)]), /'Word' \([^)]+\) is built anew \(its text style was dropped\), but it is locked/],
    ] as Array<[string, "Bar" | "One" | "Word", WriteOp, RegExp]>) {
      const { w, bar } = await start(lock);
      const x = await both(w, [op]);
      ok(`[LOCK] bind, ${what}: the write refuses it (got ${x.r.error ?? "ok"})`, !x.r.ok && !x.card && says.test(String(x.r.error)) && names(bar) === "One,Word");
      ok(`[LOCK] …and the dry run in the same words (got ${x.dryProblem || "no problem"})`, says.test(x.dryProblem));
    }
    const { w, bar } = await start("Word");
    ok("[LOCK] bind: the text took the style", byName(bar, "Word")?.textStyleId === STYLE.id);
    const same = await both(w, [tree([one, word(14)])]);
    ok(`[LOCK] bind, the same spec again: nothing refused, named or waiting (got ${same.dryProblem || "no problem"}, ${JSON.stringify(same.dryLocked)})`, same.r.ok && !same.card && same.r.applied[0]?.unchanged === true && same.dryProblem === "" && same.dryLocked === undefined);
    bar.locked = true;
    const up = await both(w, [tree([one, word(14)], 9)]);
    ok(`[LOCK] bind, a locked layer updated: the card and the dry run name that one alone (got ${JSON.stringify(up.lines)}, ${JSON.stringify(up.dryLocked)})`, up.r.ok && up.lines[0] === "Changes 1 locked layer: 'Bar'" && up.dryLocked?.count === 1 && up.dryLocked.layers[0]?.id === id(bar));
  },
}, {
  name: "a component re-send: its definitions are a change of it when it is locked; its card counts the locked instances",
  async run() {
    const comp = (label: string, radius = 2): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Tag", radius, props: { Label: { type: "TEXT", default: label } }, children: [{ name: "Text", text: label, propRefs: { characters: "Label" } }] } });
    const w = await world();
    const root = builtRoot(w, await write(w, [comp("A")]));
    const copies = Array.from({ length: 4 }, () => (root.createInstance as () => FakeNode)());
    for (const c of copies.slice(0, 3)) c.locked = true;
    const follow = await both(w, [comp("A", 8)]);
    ok(`[LOCK] three of four instances locked: said, never refused nor named as changed (got ${JSON.stringify(follow.lines)})`, follow.r.ok && follow.lines.length === 1 && /4 layers follow, 3 of them locked$/.test(String(follow.lines[0])) && !/locked/.test(String(follow.card?.why)) && follow.dryLocked === undefined);
    root.locked = true;
    const defs = await both(w, [comp("B", 8)]);
    ok(`[LOCK] a property's default on the locked component: it is named (got ${JSON.stringify(defs.lines)}, ${defs.r.error ?? "ok"})`, defs.r.ok && defs.lines[0] === "Changes 1 locked layer: 'Tag'" && /it changes 1 locked layer/.test(String(defs.card?.why)) && defs.dryLocked?.count === 1);
    const patched = await both(w, [{ op: "patch", nodeId: id(root), set: { radius: 3 } }]);
    root.locked = false;
    const extra = (on: boolean): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Chip", props: { Label: { type: "TEXT", default: "A" }, ...(on ? { Extra: { type: "BOOLEAN", default: true } } : {}) }, children: [{ name: "Text", text: "A", propRefs: { characters: "Label" } }] } });
    const chip = builtRoot(w, await write(w, [extra(true)]));
    const from = cards(w).length;
    let first = true;
    w.hooks.onReactions = async () => { if (first) chip.locked = true; first = false; };
    const drop = await write(w, [extra(false), { op: "setReactions", nodeId: id(w.n.free), reactions: ON_CLICK_BACK }]);
    const heads = cards(w).slice(from).map((c) => linesOf(c)[0]);
    ok(`[LOCK] locked before a dropped property goes, the last step of the batch: a second card names it first (got ${JSON.stringify(heads)}, ${drop.error ?? "ok"})`, drop.ok && heads.length === 2 && !/locked/.test(String(heads[0])) && heads[1] === "Changes 1 locked layer: 'Chip'");
    root.locked = true;
    ok(`[LOCK] a patch of the component says both (got ${JSON.stringify(patched.lines)})`, patched.r.ok && patched.lines[0] === "Changes 1 locked layer: 'Tag'" && /4 layers follow, 3 of them locked$/.test(String(patched.lines[1])));
  },
}];

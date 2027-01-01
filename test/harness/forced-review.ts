// The forced review: a write that changes a main component, a variable or a style other layers follow waits for the
// designer's Apply even with "Review each change first" clear (docs/write-plane-spec.md decision 18). Every op of
// WRITE_OPS is run here against the answer its row gives (`source`), on something three instances (or layers) follow:
// the write puts a card up naming it and how many follow, and the dry run counts the same. The tables below are Records
// over the op names, so an op added without a case fails to compile. "Review each change first" is clear in every world.
import { WRITE_OPS, WRITE_OP_NAMES, type WriteImpactStep, type WriteOp, type WriteOpName, type WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import type { FakeNode, PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const id = (n: FakeNode): string => String(n.id);

const THEME = { id: "VariableCollectionId:8:1", name: "Theme", key: "theme", remote: false, defaultModeId: "8:0", modes: [{ modeId: "8:0", name: "Light" }, { modeId: "8:1", name: "Dark" }], variableIds: ["VariableID:8:2"] };

/** "Card" (a main component: "Title" text, "Body" frame holding "Row") and "Toggle" (a set: State=Off holding "Knob",
 *  State=On), the designer's, each with three instances; "Plain" holding "Inner", in no component; the variable
 *  "color/ink" and the paint style "Ink", which three layers use. The page starts one flow, at "Plain". */
async function world(reviewer: "approves" | "real" = "approves") {
  const ink = { id: "VariableID:8:2", name: "color/ink", key: "ink", resolvedType: "COLOR", variableCollectionId: THEME.id, scopes: ["ALL_SCOPES"], codeSyntax: {}, remote: false,
    valuesByMode: { "8:0": { r: 0, g: 0, b: 0, a: 1 }, "8:1": { r: 1, g: 1, b: 1, a: 1 } } as Record<string, unknown>,
    setValueForMode(m: string, v: unknown) { this.valuesByMode = { ...this.valuesByMode, [m]: v }; } };
  const users: FakeNode[] = [];
  const style = { id: "S:ink,", name: "Ink", key: "ink-style", type: "PAINT", remote: false, description: "", paints: [{ type: "SOLID", color: { r: 0, g: 0, b: 0 } }], boundVariables: {},
    getStyleConsumersAsync: async () => users.map((node) => ({ node, fields: ["fillStyleId"] })) };
  const w = await treeWorld({ extra: { reviewer, clientStorage: { reviewWrites: false }, variables: { [ink.id]: ink }, collections: { [THEME.id]: THEME }, localStyles: { paint: [style] }, styles: { [style.id]: style } } });
  await (w.figma.loadFontAsync as (f: unknown) => Promise<void>)({ family: "Inter", style: "Regular" }); // to make the fixtures' texts
  const make = (kind: "createFrame" | "createText" | "createComponent", name: string, into?: FakeNode): FakeNode => {
    const create = w.figma[kind];
    if (typeof create !== "function") throw new Error("fake: no figma." + kind);
    const n = create();
    n.name = name;
    // Modes are set on any layer: the fake's made nodes carry none of their own.
    n.explicitVariableModes = {};
    n.setExplicitVariableModeForCollection = (c: { id: string }, m: string) => { n.explicitVariableModes = { [c.id]: m }; };
    n.clearExplicitVariableModeForCollection = () => { n.explicitVariableModes = {}; };
    if (into) put(into, n);
    return n;
  };
  const put = (into: FakeNode, n: FakeNode): void => { (into.appendChild as (c: FakeNode) => void)(n); };
  const instances = (c: FakeNode, n = 3): FakeNode[] => Array.from({ length: n }, () => (c.createInstance as () => FakeNode)());
  const card = make("createComponent", "Card");
  const title = make("createText", "Title", card);
  const body = make("createFrame", "Body", card);
  const row = make("createFrame", "Row", body);
  instances(card);
  const off = make("createComponent", "State=Off"), on = make("createComponent", "State=On");
  const knob = make("createFrame", "Knob", off);
  const toggle = (w.figma.combineAsVariants as (n: FakeNode[], p: FakeNode) => FakeNode)([off, on], w.figma.currentPage);
  toggle.name = "Toggle";
  toggle.explicitVariableModes = {};
  toggle.setExplicitVariableModeForCollection = (c: { id: string }, m: string) => { toggle.explicitVariableModes = { [c.id]: m }; };
  instances(off, 2); instances(on, 1);
  const plain = make("createFrame", "Plain");
  const inner = make("createFrame", "Inner", plain);
  const label = make("createText", "Label", plain);
  for (let i = 0; i < 3; i++) { const u = make("createFrame", "User " + i); u.boundVariables = { opacity: { type: "VARIABLE_ALIAS", id: ink.id } }; users.push(u); }
  w.figma.currentPage.flowStartingPoints = [{ nodeId: id(plain), name: "Main" }];
  return { ...w, make, put, instances, n: { card, title, body, row, off, on, knob, toggle, plain, inner, label } };
}
type World = Awaited<ReturnType<typeof world>>;

const cards = (w: World): PostedMessage[] => w.posted.filter((m) => m.type === "review");
const write = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
async function impact(w: World, ops: WriteOp[]): Promise<WriteImpactStep[]> {
  const posted = await w.send({ type: "bridge", id: "imp", cmd: "writeImpact", args: { ops } });
  const r = posted.find((m) => m.type === "bridge-result" && m.id === "imp");
  const result: unknown = r && r.ok ? r.result : null;
  return isObj(result) && Array.isArray(result.steps) ? (result.steps as WriteImpactStep[]) : [];
}
const followed = (steps: readonly WriteImpactStep[]): number | undefined => {
  const a = steps.map((s) => s.affects).find((x) => x !== undefined);
  return a ? (a.nodes ?? 0) + (a.instances ?? 0) : undefined;
};
/** What a write and its dry run say: whether a card went up for a source edit, its text, and the followers counted. */
async function both(w: World, ops: WriteOp[]) {
  const dry = followed(await impact(w, ops));
  const from = cards(w).length;
  const r = await write(w, ops);
  const card = cards(w)[from];
  return { r, dry, up: card !== undefined, why: String(card?.why ?? ""), text: JSON.stringify(card?.lines ?? null) };
}
const FORCED = /variables?, styles? or main components? that other layers follow/;

/** A keyed tree the session built, then the designer put inside `into`. */
async function keyedInside(w: World, into: FakeNode): Promise<WriteOp> {
  const r = await write(w, [{ op: "createTree", tree: { key: "hdr", name: "Header", radius: 2 } }]);
  const root = w.made.find((m) => m.id === r.applied[0]?.id);
  if (!root) throw new Error("the keyed tree did not build: " + String(r.error));
  w.put(into, root);
  return { op: "createTree", tree: { key: "hdr", name: "Header", radius: 9 } };
}
/** A frame this session made, inside `into` (nothing of the designer's goes with it). */
async function ownInside(w: World, into: FakeNode): Promise<string> {
  const r = await write(w, [{ op: "createTree", tree: { name: "Mine" } }]);
  const mine = w.made.find((m) => m.id === r.applied[0]?.id);
  if (!mine) throw new Error("the frame did not build: " + String(r.error));
  w.put(into, mine);
  return id(mine);
}
const BACK = [{ trigger: "on_click", actions: [{ type: "back" }] }];

/** Each op on something three layers follow (an op that never edits a source: as near one as it goes), and what its
 *  card names. */
const ON_SOURCE: { [K in WriteOpName]: { names: string; ops(w: World): Promise<WriteOp> | WriteOp } } = {
  createFrame: { names: "Card", ops: (w) => ({ op: "createFrame", name: "New", parentId: id(w.n.body) }) },
  createText: { names: "Card", ops: (w) => ({ op: "createText", text: "New", parentId: id(w.n.card) }) },
  setFill: { names: "Card", ops: (w) => ({ op: "setFill", nodeId: id(w.n.row), color: "#ff0000" }) },
  setText: { names: "Card", ops: (w) => ({ op: "setText", nodeId: id(w.n.title), text: "New" }) },
  setVariableMode: { names: "Card", ops: (w) => ({ op: "setVariableMode", nodeId: id(w.n.card), collection: "Theme", mode: "Dark" }) },
  clearVariableMode: { names: "Card", ops: (w) => ({ op: "clearVariableMode", nodeId: id(w.n.row), collection: "Theme" }) },
  setReactions: { names: "Card", ops: (w) => ({ op: "setReactions", nodeId: id(w.n.card), reactions: BACK }) },
  setFlowStart: { names: "", ops: (w) => ({ op: "setFlowStart", nodeId: id(w.n.card), name: "Second" }) },
  clearFlowStart: { names: "", ops: async (w) => { await write(w, [{ op: "setFlowStart", nodeId: id(w.n.card), name: "Second" }]); return { op: "clearFlowStart", nodeId: id(w.n.card) }; } },
  annotate: { names: "Card", ops: (w) => ({ op: "annotate", nodeId: id(w.n.row), text: "Which icon?" }) },
  createTree: { names: "Card", ops: (w) => keyedInside(w, w.n.body) },
  patch: { names: "Card", ops: (w) => ({ op: "patch", nodeId: id(w.n.row), set: { opacity: 0.5 } }) },
  patchWhere: { names: "", ops: () => ({ op: "patchWhere", where: { name: "*ow" }, set: { opacity: 0.5 } }) },
  move: { names: "Card", ops: (w) => ({ op: "move", nodeId: id(w.n.inner), parentId: id(w.n.card) }) },
  delete: { names: "Card", ops: async (w) => ({ op: "delete", nodeId: await ownInside(w, w.n.body) }) },
  setVariable: { names: "color/ink", ops: () => ({ op: "setVariable", variable: "color/ink", values: { Light: "#ff0000" } }) },
  setStyle: { names: "Ink", ops: () => ({ op: "setStyle", style: "Ink", set: { paints: [{ type: "solid", color: "#ff0000" }] } }) },
  createVariables: { names: "color/ink", ops: () => ({ op: "createVariables", collection: "Theme", modes: ["Light"], variables: [["color/ink", "color", "#ff0000"]] }) },
  createStyles: { names: "Ink", ops: () => ({ op: "createStyles", styles: [{ name: "Ink", kind: "paint", set: { paints: [{ type: "solid", color: "#ff0000" }] } }] }) },
  replaceWithInstance: { names: "Card", ops: async (w) => { w.make("createComponent", "Swatch"); return { op: "replaceWithInstance", nodeId: await ownInside(w, w.n.body), component: "Swatch" }; } },
};
/** Each op that may edit a source, on something nothing follows: no forced review (null: it always is one). */
const OFF_SOURCE: { [K in WriteOpName]: ((w: World) => Promise<WriteOp> | WriteOp) | null } = {
  createFrame: (w) => ({ op: "createFrame", name: "New", parentId: id(w.n.plain) }),
  createText: () => ({ op: "createText", text: "New" }),
  setFill: (w) => ({ op: "setFill", nodeId: id(w.n.inner), color: "#ff0000" }),
  setText: (w) => ({ op: "setText", nodeId: id(w.n.label), text: "New" }),
  setVariableMode: (w) => ({ op: "setVariableMode", nodeId: id(w.n.plain), collection: "Theme", mode: "Dark" }),
  clearVariableMode: (w) => ({ op: "clearVariableMode", nodeId: id(w.n.inner), collection: "Theme" }),
  setReactions: (w) => ({ op: "setReactions", nodeId: id(w.n.inner), reactions: BACK }),
  setFlowStart: (w) => ({ op: "setFlowStart", nodeId: id(w.n.plain), name: "First" }),
  clearFlowStart: (w) => ({ op: "clearFlowStart", nodeId: id(w.n.plain) }),
  annotate: null, // always waits, as everyone with the file reads it
  createTree: (w) => keyedInside(w, w.n.plain),
  patch: (w) => ({ op: "patch", nodeId: id(w.n.inner), set: { opacity: 0.5 } }),
  patchWhere: null, // always waits, as a bulk change
  move: (w) => ({ op: "move", nodeId: id(w.n.inner), parentId: "0:1" }),
  delete: async (w) => ({ op: "delete", nodeId: await ownInside(w, w.n.plain) }),
  setVariable: null,
  setStyle: null,
  createVariables: () => ({ op: "createVariables", collection: "Theme", modes: ["Light"], variables: [["color/new", "color", "#ff0000"]] }),
  createStyles: () => ({ op: "createStyles", styles: [{ name: "New", kind: "paint", set: { paints: [{ type: "solid", color: "#ff0000" }] } }] }),
  replaceWithInstance: async (w) => { w.make("createComponent", "Swatch"); return { op: "replaceWithInstance", nodeId: await ownInside(w, w.n.plain), component: "Swatch" }; },
};

export const cases: Case[] = [{
  name: "every write op, on a source three layers follow: it waits exactly when its row says it can edit one, and the dry run counts the same",
  async run() {
    for (const op of WRITE_OP_NAMES) {
      const w = await world();
      const c = ON_SOURCE[op];
      const x = await both(w, [await c.ops(w)]);
      const got = `(${JSON.stringify({ ok: x.r.ok, error: x.r.error, dry: x.dry, why: x.why, lines: x.text }).slice(0, 420)})`;
      if (WRITE_OPS[op].source === "never") {
        ok(`[FORCED] ${op}: never a source edit, in the write and in the dry run ${got}`, !FORCED.test(x.why) && x.dry === undefined && (op === "patchWhere" || (x.r.ok && !x.up)));
        continue;
      }
      ok(`[FORCED] ${op}: applied after a card that says other layers follow ${got}`, x.r.ok && FORCED.test(x.why));
      ok(`[FORCED] ${op}: …its line names '${c.names}' and the 3 layers that follow ${got}`, x.text.includes("'" + c.names + "'") && /3 layers follow/.test(x.text));
      ok(`[FORCED] ${op}: …and the dry run counts 3 ${got}`, x.dry === 3);
    }
  },
}, {
  name: "every write op, where nothing follows: applied with no card, and the dry run says no source edit",
  async run() {
    for (const op of WRITE_OP_NAMES) {
      const f = OFF_SOURCE[op];
      ok(`[FORCED-NOT] ${op}: a case where nothing follows, unless its row says it always is a source edit (or it always waits by its rule)`, (f === null) === (WRITE_OPS[op].source === "always" || op === "patchWhere" || op === "annotate"));
      if (!f) continue;
      const w = await world();
      const x = await both(w, [await f(w)]);
      ok(`[FORCED-NOT] ${op}: no card, no followers in the dry run (${JSON.stringify({ ok: x.r.ok, error: x.r.error, dry: x.dry, why: x.why, lines: x.text }).slice(0, 420)})`, x.r.ok && !x.up && x.dry === undefined);
    }
  },
}, {
  name: "modes and interactions anywhere in a component or a set: a line of its own, naming the component and the layer",
  async run() {
    const mode = (n: FakeNode): WriteOp => ({ op: "setVariableMode", nodeId: id(n), collection: "Theme", mode: "Dark" });
    const react = (n: FakeNode): WriteOp => ({ op: "setReactions", nodeId: id(n), reactions: BACK });
    const w = await world();
    const { n } = w;
    const rows: Array<[string, WriteOp, string, number]> = [
      ["a mode on a layer deep in a component", mode(n.row), "Main component 'Card', layer 'Row'", 3],
      ["interactions on a layer deep in a component", react(n.row), "Main component 'Card', layer 'Row'", 3],
      ["a mode on a set (every variant's instances follow)", mode(n.toggle), "Main component 'Toggle'", 3],
      ["interactions on a layer of a variant", react(n.knob), "Main component 'State=Off', layer 'Knob'", 2],
    ];
    for (const [what, op, head, count] of rows) {
      const x = await both(w, [op]);
      ok(`[FORCED] ${what} (${x.text})`, x.r.ok && FORCED.test(x.why) && x.text.includes(`"head":"${head}"`) && x.text.includes(`"tail":"${count} layers follow"`) && x.dry === count);
    }
    const mixed = await both(w, [mode(n.plain), mode(n.card), mode(n.inner)]);
    ok(`[FORCED] in a batch, the component's line stands apart from the ordinary layers' (${mixed.text})`, FORCED.test(mixed.why) && mixed.text.includes(`"head":"Main component 'Card'"`) && mixed.text.includes(`"head":"2 layers"`));
  },
}, {
  name: "a library's component: a patch, a mode, interactions and an annotation are refused up front, and the dry run says so",
  async run() {
    for (const op of ["patch", "setVariableMode", "clearVariableMode", "setReactions", "annotate"] as const) {
      const w = await world();
      w.n.card.remote = true;
      const list = [await ON_SOURCE[op].ops(w)];
      const said = (await impact(w, list)).map((s) => s.problem).join("");
      const from = cards(w).length;
      const r = await write(w, list);
      ok(`[FORCED-LIBRARY] ${op}: refused, no card, the dry run agrees (${String(r.error).slice(0, 160)} | ${said.slice(0, 80)})`,
        !r.ok && r.applied.length === 0 && /library/.test(String(r.error)) && /library/.test(said) && cards(w).length === from);
    }
  },
}, {
  name: "a layer of an instance inside a main component: the component's instances follow it too",
  async run() {
    const w = await world();
    const nested = (w.n.on.createInstance as () => FakeNode)();
    w.put(w.n.card, nested);
    const x = await both(w, [{ op: "setReactions", nodeId: id(nested), reactions: BACK }]);
    ok(`[FORCED] interactions on a nested instance (${x.text})`, FORCED.test(x.why) && x.text.includes("Main component 'Card'") && x.dry === 3);
  },
}, {
  name: "a component this session made, deleted or swapped away: it always waits, as a patch of it does, and counts the instances that stay",
  async run() {
    const w = await world();
    const component = async (name: string): Promise<FakeNode> => {
      const r = await write(w, [{ op: "createTree", tree: { type: "COMPONENT", name } }]);
      const c = w.made.find((m) => m.id === r.applied[0]?.id);
      if (!c) throw new Error("no component: " + String(r.error));
      return c;
    };
    const byId = (i: string): FakeNode => { const n = w.made.find((m) => m.id === i); if (!n) throw new Error("no node " + i); return n; };
    const used = await component("Used");
    w.instances(used, 2);
    const x = await both(w, [{ op: "delete", nodeId: id(used) }]);
    ok(`[FORCED-DELETE] two instances stay: it waits, naming the component and the 2 (${x.text})`, x.r.ok && FORCED.test(x.why) && x.text.includes("'Used'") && /2 layers follow/.test(x.text) && x.dry === 2);

    const unused = await both(w, [{ op: "delete", nodeId: id(await component("Unused")) }]);
    ok(`[FORCED-DELETE] nothing uses it: it waits too, so an instance placed meanwhile is never missed (${unused.text})`, unused.r.ok && FORCED.test(unused.why) && /nothing uses it yet/.test(unused.text) && unused.dry === 0);

    // Its instance goes in the same batch: not counted as one that stays.
    const pair = await component("Pair");
    const holder = await ownInside(w, w.n.plain);
    const inst = await write(w, [{ op: "createTree", tree: { name: "Uses pair", children: [{ component: id(pair) }] } }]);
    w.put(byId(holder), byId(String(inst.applied[0]?.id)));
    const together = await both(w, [{ op: "delete", nodeId: id(pair) }, { op: "delete", nodeId: holder }]);
    ok(`[FORCED-DELETE] deleted with its only instance: it waits, no layer counted (${together.text})`, together.r.ok && FORCED.test(together.why) && together.dry === 0);

    const unread = await component("Unread");
    unread.getInstancesAsync = async () => { throw new Error("in Figma: not now"); };
    const u = await both(w, [{ op: "delete", nodeId: id(unread) }]);
    ok(`[FORCED-DELETE] its instances cannot be read: it waits, and the card never says "nothing uses it yet" (${u.text})`, FORCED.test(u.why) && u.dry === 0 && /what uses it could not be read/.test(u.text) && !/nothing uses it/.test(u.text));

    // A set this session made: named once, for all its variants.
    const made = await write(w, [{ op: "createTree", tree: { type: "COMPONENT_SET", name: "Pill", variant: { children: [{ name: "Dot" }] }, columns: ["State"], rows: [["Off"], ["On"]] } }]);
    const set = byId(String(made.applied[0]?.id));
    for (const v of set.children ?? []) w.instances(v, 1);
    const st = await both(w, [{ op: "delete", nodeId: id(set) }]);
    ok(`[FORCED-DELETE] a set: named once, every variant's instances counted (${st.text})`, st.r.ok && FORCED.test(st.why) && st.text.includes("Main component 'Pill': deletes 'Pill'") && /2 layers follow/.test(st.text) && st.dry === 2);

    // Moved while a batch that needed no review runs: a component into the frame it deletes, or that frame into a component.
    const text = await write(w, [{ op: "createTree", tree: { name: "T", children: [{ text: "Hi", handle: "t" }] } }]);
    const label = byId(text.applied[0]?.handles?.t ?? "?");
    const moves: Array<[string, (frame: FakeNode) => Promise<() => void>]> = [
      ["a component put into the frame it deletes", async (frame) => { const c = await component("Slipped"); return () => { w.put(frame, c); }; }],
      ["the frame it deletes put into a main component", (frame) => Promise.resolve(() => { w.put(w.n.card, frame); })],
    ];
    for (const [what, prepare] of moves) {
      const frame = byId(await ownInside(w, w.n.plain));
      const slip = await prepare(frame);
      const load = w.figma.loadFontAsync as (f: unknown) => Promise<void>;
      let once = false;
      w.figma.loadFontAsync = async (f: unknown) => { await load(f); if (!once) { once = true; slip(); } };
      const from = cards(w).length;
      await new Promise((done) => setTimeout(done, 110)); // a font loaded just now is not waited for again (fonts.ts, 100 ms)
      const r = await write(w, [{ op: "setText", nodeId: id(label), text: "Bye" }, { op: "delete", nodeId: id(frame) }]);
      w.figma.loadFontAsync = load;
      ok(`[FORCED-DELETE] ${what} while the batch runs: refused, the text put back, nothing deleted (${String(r.error)})`,
        once && !r.ok && /would now change the main component/.test(String(r.error)) && (r.restored ?? []).length === 1 && label.characters === "Hi" && frame.removed !== true && cards(w).length === from);
    }

    // Inside the frame a swap replaces.
    const inside = await component("Inside");
    w.instances(inside, 2);
    const frame = await ownInside(w, w.n.plain);
    w.put(byId(frame), inside);
    w.make("createComponent", "Swatch");
    const s = await both(w, [{ op: "replaceWithInstance", nodeId: frame, component: "Swatch" }]);
    ok(`[FORCED-DELETE] a swap that takes one with it: it waits (${s.text})`, FORCED.test(s.why) && s.text.includes("'Inside'") && /2 layers follow/.test(s.text) && s.dry === 2);
    const direct = await both(w, [{ op: "replaceWithInstance", nodeId: id(await component("Direct")), component: "Swatch" }]);
    ok(`[FORCED-DELETE] a swap of a component itself: refused, no card, and the dry run predicts none (${String(direct.r.error)})`, !direct.r.ok && !direct.up && direct.dry === undefined);
    // Two swaps: one makes an instance of the component the other takes away.
    const taken = await component("Taken");
    const one = await ownInside(w, w.n.plain), two = await ownInside(w, w.n.plain);
    w.put(byId(two), taken);
    const swaps = await both(w, [{ op: "replaceWithInstance", nodeId: one, component: id(taken) }, { op: "replaceWithInstance", nodeId: two, component: "Swatch" }]);
    ok(`[FORCED-DELETE] a swap takes away the component another swap of the batch uses: it waits, and the dry run says so (${swaps.text})`, FORCED.test(swaps.why) && swaps.text.includes("'Taken'") && swaps.dry === 0);
  },
}, {
  name: "a keyed re-send that changes nothing in a main component does not wait; a failed read of the layer does",
  async run() {
    const w = await world();
    await keyedInside(w, w.n.body);
    const same = await both(w, [{ op: "createTree", tree: { key: "hdr", name: "Header", radius: 2 } }]);
    ok(`[FORCED] the same spec again, its result in a component: nothing changes, no card (${same.why})`, same.r.ok && same.r.applied[0]?.unchanged === true && !same.up && same.dry === undefined);

    // The layer cannot be read when the review asks: whether instances follow it is not known, so the batch waits.
    const real = w.figma.getNodeByIdAsync;
    let first = true;
    w.figma.getNodeByIdAsync = async (i: string) => { if (first) { first = false; throw new Error("not now"); } return real(i); };
    const from = cards(w).length;
    const r = await write(w, [{ op: "setFill", nodeId: id(w.n.row), color: "#00ff00" }]);
    first = true;
    w.figma.getNodeByIdAsync = async (i: string) => { if (first) { first = false; throw new Error("not now"); } return real(i); };
    const dry = await impact(w, [{ op: "setFill", nodeId: id(w.n.row), color: "#00ff00" }]);
    w.figma.getNodeByIdAsync = real;
    ok(`[FORCED] …and the dry run says a source edit too (${JSON.stringify(dry)})`, dry[0]?.affects !== undefined);
    ok(`[FORCED] the review's read fails: the batch waits, never the other way round (${String(cards(w)[from]?.why)})`, r.ok && FORCED.test(String(cards(w)[from]?.why)));

    // A value it holds cannot be read (the card's "from"): the component is named all the same.
    Object.defineProperty(w.n.card, "opacity", { configurable: true, get() { throw new Error("not now"); }, set() { /* taken */ } });
    const at = cards(w).length;
    await write(w, [{ op: "patch", nodeId: id(w.n.card), set: { opacity: 0.5 } }]);
    const card = cards(w)[at];
    ok(`[FORCED] an old value cannot be read: still a source edit, the component named (${JSON.stringify(card?.lines)})`, FORCED.test(String(card?.why)) && JSON.stringify(card?.lines).includes("Main component 'Card'"));
  },
}, {
  name: "the designer rejects a mode or interactions on a main component: nothing changes",
  async run() {
    const ops = (w: World): WriteOp[] => [{ op: "setVariableMode", nodeId: id(w.n.card), collection: "Theme", mode: "Dark" }, { op: "setReactions", nodeId: id(w.n.card), reactions: BACK }];
    const now = (w: World): string => JSON.stringify([w.n.card.explicitVariableModes, w.n.card.reactions]);
    const w = await world("real");
    const reply = write(w, ops(w));
    for (let i = 0; i < 200 && !cards(w).length; i++) await new Promise((r) => setTimeout(r, 0));
    const card = cards(w)[0];
    ok(`[FORCED] the card is up and nothing has changed (${String(card?.why)})`, /it changes 2 variables, styles or main components that other layers follow/.test(String(card?.why)) && now(w) === "[{},[]]");
    void w.send({ type: "review-answer", id: String(card?.id), action: "reject" });
    const r = await reply;
    ok(`[FORCED] rejected: refused, and still nothing has changed (${String(r.error)})`, !r.ok && r.refused === "rejected" && r.applied.length === 0 && now(w) === "[{},[]]");
    const yes = await world();
    const done = await write(yes, ops(yes));
    ok("[FORCED] …approved, both land", done.ok && JSON.stringify(yes.n.card.explicitVariableModes) === JSON.stringify({ [THEME.id]: "8:1" }) && Array.isArray(yes.n.card.reactions) && yes.n.card.reactions.length === 1);
  },
}, {
  name: "the card's old values: a paint's opacity and variable, a bound number, and the layers a keyed re-send removes",
  async run() {
    const w = await world();
    const { n } = w;
    await w.send({ type: "set-review-writes", on: true });
    const ink = { type: "VARIABLE_ALIAS", id: "VariableID:8:2" };
    const blue = { r: 0x3b / 255, g: 0x82 / 255, b: 0xf6 / 255 };
    const BLUE = { type: "solid", color: "#3b82f6" };
    n.plain.fills = [{ type: "SOLID", visible: true, opacity: 1, color: blue }];
    const dim = await both(w, [{ op: "patch", nodeId: id(n.plain), set: { fills: [{ ...BLUE, opacity: 0.5 }] } }]);
    ok(`[CARD] a fill whose opacity alone changes says so (${dim.text})`, /"from":"#3b82f6"/.test(dim.text) && /"to":"#3b82f6 at 50%"/.test(dim.text));
    n.plain.fills = [{ type: "SOLID", visible: true, opacity: 1, color: blue, boundVariables: { color: ink } }];
    for (const op of [{ op: "patch", nodeId: id(n.plain), set: { fills: [BLUE] } }, { op: "setFill", nodeId: id(n.plain), color: "#3b82f6" }] as WriteOp[]) {
      n.plain.fills = [{ type: "SOLID", visible: true, opacity: 1, color: blue, boundVariables: { color: ink } }];
      const x = await both(w, [op]);
      ok(`[CARD] ${op.op}: the variable a colour is bound to is named (${x.text})`, /"from":"variable 'color\/ink' \(#3b82f6\)"/.test(x.text));
    }
    n.plain.opacity = 0.5; // first: a raw value unbinds the field
    n.plain.boundVariables = { opacity: ink };
    const raw = await both(w, [{ op: "patch", nodeId: id(n.plain), set: { opacity: 0.5 } }]);
    ok(`[CARD] a raw value over a bound one: the binding it drops is said (${raw.text})`, /"field":"opacity"/.test(raw.text) && /"from":"variable 'color\/ink' \(50%\)"/.test(raw.text));
    const made = await write(w, [{ op: "createTree", tree: { key: "list", name: "List", children: [{ name: "One", children: [{ text: "a" }] }, { name: "Two" }] } }]);
    const fewer = await both(w, [{ op: "createTree", tree: { key: "list", name: "List", children: [{ name: "Two" }] } }]);
    ok(`[CARD] a keyed re-send says how many layers it removes, the ones inside included (${made.error ?? fewer.text})`, fewer.r.ok && /Updates 'List' in place/.test(fewer.text) && /removes 2 layers/.test(fewer.text));
  },
}];

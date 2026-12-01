// A design system from nothing (figma-plugin/src/creates.ts): createVariables (a collection, its modes and every
// variable as one table) and createStyles (paint, text and effect styles whose values name variables). A name the file
// has is updated in place and reported as such; the batch is all or nothing and one undo step; the ops after the create
// ops name what they make. Names are the agent's: "__proto__", "constructor" and "toString" are ordinary names here.
import { argsShapeError, writeOpPreview, type WriteImpactReply, type WriteOp, type WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import type { FakeCollection, FakeNode, FakeVariable, Scene } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const alias = (id: string) => ({ type: "VARIABLE_ALIAS" as const, id });
const rgba = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A local variable whose values change through setValueForMode (a fresh frozen object each time, as Figma's). */
function variable(id: string, name: string, resolvedType: string, coll: FakeCollection, values: Record<string, unknown>): FakeVariable & { setValueForMode(m: string, v: unknown): void } {
  const v: FakeVariable & { setValueForMode(m: string, v: unknown): void } = {
    id, name, resolvedType, variableCollectionId: coll.id, scopes: ["ALL_SCOPES"], codeSyntax: {}, remote: false, key: "key-" + id, valuesByMode: { ...values },
    setValueForMode(m: string, x: unknown) {
      if (!coll.modes.some((mode) => mode.modeId === m)) throw new Error("in Figma: invalid mode " + m);
      v.valuesByMode = Object.freeze({ ...v.valuesByMode, [m]: x });
    },
  };
  return v;
}

/** A file with a little design system of its own, to update in place: the collection Brand (Light, Dark) with
 *  brand/primary and brand/accent (an alias of primary); a Spacing collection that has space/md too; a paint style
 *  Primary and an effect style Card; a library collection named Core (not local: never matched by name); and a layer
 *  whose fills Figma refuses to change (a batch that patches it fails while applying). */
async function createWorld(extra: Scene = {}) {
  const brand: FakeCollection & Record<string, unknown> = { id: "VariableCollectionId:60:1", key: "brand-coll", name: "Brand", remote: false, isExtension: false,
    modes: [{ modeId: "60:0", name: "Light" }, { modeId: "60:1", name: "Dark" }], defaultModeId: "60:0", variableIds: [] };
  const spacing: FakeCollection = { id: "VariableCollectionId:61:1", name: "Spacing", modes: [{ modeId: "61:0", name: "Default" }], defaultModeId: "61:0" };
  const core: FakeCollection = { id: "VariableCollectionId:lib/9:0", key: "core-coll", name: "Core", modes: [{ modeId: "9:0", name: "Value" }], defaultModeId: "9:0" };
  const primary = variable("VariableID:60:2", "brand/primary", "COLOR", brand, { "60:0": rgba(1, 0, 0), "60:1": rgba(0, 0, 1) });
  const accent = variable("VariableID:60:3", "brand/accent", "COLOR", brand, { "60:0": alias(primary.id), "60:1": alias(primary.id) });
  // Figma's mode API: a new mode starts with each variable's default-mode value; a removed one takes its values along.
  let added = 0;
  const inBrand = (): FakeVariable[] => Object.values(w.scene.variables).filter((v) => v.variableCollectionId === brand.id);
  brand.addMode = (name: string) => {
    const modeId = "60:" + (10 + added++);
    brand.modes = [...brand.modes, { modeId, name }];
    for (const v of inBrand()) v.valuesByMode = { ...v.valuesByMode, [modeId]: v.valuesByMode["60:0"] };
    return modeId;
  };
  brand.removeMode = (modeId: string) => {
    brand.modes = brand.modes.filter((m) => m.modeId !== modeId);
    for (const v of inBrand()) { const rest = { ...v.valuesByMode }; delete rest[modeId]; v.valuesByMode = rest; }
  };
  const gapOther = variable("VariableID:61:2", "space/md", "FLOAT", spacing, { "61:0": 12 });
  const paint: FakeNode = { id: "S:primary,", key: "key-primary", type: "PAINT", name: "Primary", description: "", remote: false,
    paints: Object.freeze([{ type: "SOLID", color: { r: 1, g: 0, b: 0 } }]), getStyleConsumersAsync: async () => [] };
  const card: FakeNode = { id: "S:card,", key: "key-card", type: "EFFECT", name: "Card", description: "", remote: false, effects: Object.freeze([]), getStyleConsumersAsync: async () => [] };
  // A layer whose fills Figma refuses to change.
  const stuck: FakeNode = { id: "8:1", type: "RECTANGLE", name: "Stuck", boundVariables: {} };
  const rect: FakeNode = { id: "8:2", type: "RECTANGLE", name: "Rect", fills: [], boundVariables: {} };
  Object.defineProperty(stuck, "fills", { enumerable: true, get: () => [], set: () => { throw new Error("in Figma: cannot set fills"); } });
  const w = await treeWorld({ extra: {
    variables: { [primary.id]: primary, [accent.id]: accent, [gapOther.id]: gapOther },
    collections: { [brand.id]: brand, [spacing.id]: spacing },
    remote: { collections: { [core.id]: core } },
    localStyles: { paint: [paint], effect: [card] },
    styles: { [String(paint.id)]: paint, [String(card.id)]: card },
    nodes: { "8:1": stuck, "8:2": rect },
    ...extra,
  } });
  const byName = (name: string, collId?: string): FakeVariable | undefined => Object.values(w.scene.variables).find((v) => v.name === name && (collId === undefined || v.variableCollectionId === collId));
  const collNamed = (name: string): FakeCollection[] => Object.values(w.scene.collections).filter((c) => c.name === name);
  return { ...w, brand, primary, accent, gapOther, paint, card, byName, collNamed };
}
type CreateWorld = Awaited<ReturnType<typeof createWorld>>;
const write = (w: CreateWorld, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
const isImpact = (v: unknown): v is WriteImpactReply => isObj(v) && Array.isArray(v.steps);
async function impact(w: CreateWorld, ops: WriteOp[]): Promise<WriteImpactReply | null> {
  const posted = await w.send({ type: "bridge", id: "imp", cmd: "writeImpact", args: { ops } });
  const r = posted.find((m) => m.type === "bridge-result" && m.id === "imp");
  const result: unknown = r && r.ok ? r.result : null;
  return isImpact(result) ? result : null;
}
const valueIn = (v: FakeVariable | undefined, coll: FakeCollection | undefined, mode: string): unknown => {
  const m = coll?.modes.find((x) => x.name === mode);
  return v && m ? v.valuesByMode[m.modeId] : undefined;
};

/** The token table every case starts from: two modes, primitives and the semantic names that alias them. */
const TOKENS: WriteOp = {
  op: "createVariables", collection: "Tokens", modes: ["Light", "Dark"], variables: [
    ["color/bg", "color", { aliasOf: "gray/0" }, { aliasOf: "gray/900" }], // an alias to rows further down
    ["gray/0", "color", "#ffffff", "#ffffff"],
    ["gray/900", "color", "#111827", "#111827"],
    ["color/brand", "color", "#4f46e5", "#818cf8"],
    ["space/base", "number", 16, 16],
    ["label/cta", "string", "Go", "Go"],
    ["flag/beta", "boolean", false, true],
  ],
};

export const cases: Case[] = [{
  name: "createVariables: the collection, its modes and every variable in one op, aliases inside the table, one undo step",
  async run() {
    const w = await createWorld();
    const commits = w.undo.commits;
    const r = await write(w, [TOKENS]);
    const [coll] = w.collNamed("Tokens");
    const row = r.applied[0];
    ok("[CREATE] one op made the collection, its two modes and seven variables", r.ok && coll !== undefined && same(coll.modes.map((m) => m.name), ["Light", "Dark"])
      && Object.values(w.scene.variables).filter((v) => v.variableCollectionId === coll?.id).length === 7);
    ok("[CREATE] the reply: the collection's id, created, and each row's id with created (compact, in table order)", row?.id === coll?.id && row?.result === "created" && row?.modesAdded === undefined
      && row?.rows?.length === 7 && row.rows.every(([id, what]) => what === "created" && w.scene.variables[id] !== undefined) && w.scene.variables[row.rows[0]?.[0] ?? ""]?.name === "color/bg");
    const bg = w.byName("color/bg", coll?.id), g0 = w.byName("gray/0", coll?.id), g9 = w.byName("gray/900", coll?.id);
    ok("[CREATE] an alias to a row further down the table is a VariableAlias, per mode", same(valueIn(bg, coll, "Light"), alias(g0?.id ?? "")) && same(valueIn(bg, coll, "Dark"), alias(g9?.id ?? "")));
    ok("[CREATE] each type lands as Figma's: COLOR rgba, FLOAT, STRING, BOOLEAN", w.byName("color/brand")?.resolvedType === "COLOR" && same(valueIn(w.byName("gray/900"), coll, "Light"), rgba(0x11 / 255, 0x18 / 255, 0x27 / 255))
      && w.byName("space/base", coll?.id)?.resolvedType === "FLOAT" && valueIn(w.byName("space/base", coll?.id), coll, "Dark") === 16
      && w.byName("label/cta")?.resolvedType === "STRING" && valueIn(w.byName("flag/beta"), coll, "Dark") === true);
    ok("[CREATE] the batch is one undo step (commitUndo before and after)", w.undo.commits === commits + 2);
    // Sent again as it is: nothing changes, and the reply says so row by row.
    const again = await write(w, [TOKENS]);
    ok("[CREATE] re-sent unchanged: the same collection, every row unchanged, nothing duplicated", again.ok && w.collNamed("Tokens").length === 1 && again.applied[0]?.result === "unchanged"
      && again.applied[0]?.rows?.every(([id, what], i) => what === "unchanged" && id === row?.rows?.[i]?.[0]) === true && Object.values(w.scene.variables).filter((v) => v.variableCollectionId === coll?.id).length === 7);
    // Re-sent with a value changed, a mode added and a row added: updated in place, the new ones created.
    const changed = await write(w, [{ op: "createVariables", collection: "Tokens", modes: ["Light", "Dark", "Contrast"], variables: [
      ["color/brand", "color", "#2563eb", "#818cf8", "#1e3a8a"],
      ["space/lg", "number", 24, 24, 32],
    ] }]);
    const rows = changed.applied[0]?.rows ?? [];
    ok("[CREATE] a changed row is updated, a new row created, a new mode added (and named in the reply)", changed.ok && changed.applied[0]?.result === "updated" && same(changed.applied[0]?.modesAdded, ["Contrast"])
      && rows[0]?.[1] === "updated" && rows[0]?.[0] === w.byName("color/brand")?.id && rows[1]?.[1] === "created"
      && same(valueIn(w.byName("color/brand"), coll, "Contrast"), rgba(0x1e / 255, 0x3a / 255, 0x8a / 255)) && valueIn(w.byName("space/lg"), coll, "Contrast") === 32);
    ok("[CREATE] a mode the table leaves out keeps its values (the variables not in the table are untouched)", same(valueIn(bg, coll, "Light"), alias(g0?.id ?? "")));
  },
}, {
  name: "createVariables: names match only this file's own, per collection; a one-mode collection; an existing collection updated",
  async run() {
    const w = await createWorld();
    // The library's collection Core is not local: a local Core is made beside it.
    const core = await write(w, [{ op: "createVariables", collection: "Core", variables: [["size/base", "number", 4]] }]);
    const [mine] = w.collNamed("Core");
    ok("[CREATE] a library collection's name is not matched: a local one is made (one mode, Figma's own)", core.ok && core.applied[0]?.result === "created" && mine !== undefined && mine.id !== "VariableCollectionId:lib/9:0"
      && mine.modes.length === 1 && valueIn(w.byName("size/base", mine.id), mine, mine.modes[0]?.name ?? "") === 4);
    // The local Brand collection: brand/primary updated in place (by name within Brand), a new mode added, space/md made in
    // Brand although Spacing has one by that name.
    const brand = await write(w, [{ op: "createVariables", collection: "Brand", modes: ["Dark", "Light", "Dim"], variables: [
      ["brand/primary", "color", "#000000", "#ff0000", "#333333"],
      ["space/md", "number", 8, 8, 8],
    ] }]);
    const rows = brand.applied[0]?.rows ?? [];
    ok("[CREATE] the local collection by name is reused; its variable by name updated; modes matched by name in any order; a missing one added",
      brand.ok && brand.applied[0]?.id === w.brand.id && brand.applied[0]?.result === "updated" && same(brand.applied[0]?.modesAdded, ["Dim"])
      && rows[0]?.[0] === w.primary.id && rows[0]?.[1] === "updated" && same(w.primary.valuesByMode["60:1"], rgba(0, 0, 0)) && same(w.primary.valuesByMode["60:0"], rgba(1, 0, 0)));
    ok("[CREATE] a name another collection has is a new variable in this one; the other is untouched", rows[1]?.[1] === "created" && w.byName("space/md", w.brand.id) !== undefined && w.gapOther.valuesByMode["61:0"] === 12);
    // A multi-mode collection without `modes`, a type that would change, a mode that matches nothing: refused whole.
    const bad = await write(w, [
      { op: "createVariables", collection: "Brand", variables: [["brand/new", "color", "#ffffff"]] },
      { op: "createVariables", collection: "Spacing", variables: [["space/md", "color", "#ffffff"]] },
    ]);
    ok("[CREATE] refused whole, every problem listed: a two-mode collection needs `modes`; a variable's type cannot change",
      !bad.ok && bad.failedAt === 0 && /'Brand' has 3 modes.*list them in `modes`/.test(bad.error ?? "") && /'space\/md' is a float variable in 'Spacing'.*type cannot change/.test(bad.error ?? ""));
  },
}, {
  name: "createVariables: aliases to the file and across tables; a loop, a type mismatch and an unknown name are refused before anything runs",
  async run() {
    const w = await createWorld();
    const before = Object.keys(w.scene.variables).length;
    const r = await write(w, [
      { op: "createVariables", collection: "Primitives 2", variables: [["blue/500", "color", "#3b82f6"]] },
      { op: "createVariables", collection: "Semantic 2", modes: ["Light", "Dark"], variables: [
        ["link", "color", { aliasOf: "blue/500" }, { aliasOf: "brand/primary" }], // another table's row; a variable of the file
        ["accent", "color", { aliasOf: w.accent.id }, { aliasOf: "link" }], // by id; a row of its own table
      ] },
    ]);
    const link = w.byName("link"), blue = w.byName("blue/500");
    ok("[CREATE] an alias resolves to another table's row, a file variable by name or id, a row of its own table", r.ok && link !== undefined && blue !== undefined
      && same(Object.values(link.valuesByMode), [alias(blue.id), alias(w.primary.id)]) && same(Object.values(w.byName("accent")?.valuesByMode ?? {}), [alias(w.accent.id), alias(link.id)]));
    // brand/primary made to alias a new row that aliases brand/accent, which aliases brand/primary in the file: a loop.
    const loop = await write(w, [{ op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: [
      ["brand/primary", "color", { aliasOf: "brand/x" }, "#000000"],
      ["brand/x", "color", { aliasOf: "brand/accent" }, "#000000"],
    ] }]);
    ok("[CREATE] a loop through the file's aliases is refused, naming it; nothing changed", !loop.ok && /aliases 'brand\/primary' → 'brand\/x' → 'brand\/accent' → 'brand\/primary' make a loop/.test(loop.error ?? "")
      && w.byName("brand/x") === undefined && same(w.primary.valuesByMode["60:1"], rgba(0, 0, 1)));
    const typed = await write(w, [{ op: "createVariables", collection: "Mixed", variables: [["gap", "number", { aliasOf: "brand/primary" }], ["huh", "color", { aliasOf: "brand/primray" }]] }]);
    ok("[CREATE] an alias to a variable of another type, and to a name nothing has (with candidates), refused",
      !typed.ok && /variables\[0\]\[2\]\.aliasOf: variable 'brand\/primary' holds a color, and this field takes a float variable/.test(typed.error ?? "") && /'brand\/primray' matches no variable.*closest: 'brand\/primary'/.test(typed.error ?? "")
      && w.collNamed("Mixed").length === 0);
    // A row of a later table cannot be named: it runs after.
    const later = await write(w, [
      { op: "createVariables", collection: "A", variables: [["a", "color", { aliasOf: "b" }]] },
      { op: "createVariables", collection: "B", variables: [["b", "color", "#000000"]] },
    ]);
    ok("[CREATE] an alias to a row of a later table is refused (put that table first)", !later.ok && /'b' is a row of ops\[1\], which runs after this op/.test(later.error ?? ""));
    ok("[CREATE] none of the refused batches left a variable behind", Object.keys(w.scene.variables).length === before + 3);
  },
}, {
  name: "createVariables: re-sending a table that reverses an alias lands in either row order",
  async run() {
    const w = await createWorld();
    const made = await write(w, [{ op: "createVariables", collection: "Rev", variables: [["a", "number", { aliasOf: "b" }], ["b", "number", 1]] }]);
    const a = w.byName("a"), b = w.byName("b");
    ok("[ORDER] the starting table: a aliases b", made.ok && a !== undefined && b !== undefined && same(Object.values(a.valuesByMode), [alias(b.id)]));
    // b now aliases a and a becomes a value: the row for b first would pass through b → a → b unless a is set first.
    const flip = await write(w, [{ op: "createVariables", collection: "Rev", variables: [["b", "number", { aliasOf: "a" }], ["a", "number", 2]] }]);
    ok("[ORDER] the alias reversed with the aliasing row first: lands, both reported updated", flip.ok && a !== undefined && b !== undefined
      && same(Object.values(b.valuesByMode), [alias(a.id)]) && same(Object.values(a.valuesByMode), [2]) && same(flip.applied[0]?.rows?.map((x) => x[1]), ["updated", "updated"]));
    const back = await write(w, [{ op: "createVariables", collection: "Rev", variables: [["b", "number", 1], ["a", "number", { aliasOf: "b" }]] }]);
    ok("[ORDER] and back, with the value row first: lands", back.ok && a !== undefined && b !== undefined
      && same(Object.values(a.valuesByMode), [alias(b.id)]) && same(Object.values(b.valuesByMode), [1]));
    // A chain that reverses: c → b → a becomes a → b → c, the aliasing rows first (a → b while b still aliases a).
    const chain = await write(w, [{ op: "createVariables", collection: "Rev", variables: [["c", "number", { aliasOf: "b" }], ["b", "number", { aliasOf: "a" }], ["a", "number", 3]] }]);
    const rev = await write(w, [{ op: "createVariables", collection: "Rev", variables: [["a", "number", { aliasOf: "b" }], ["b", "number", { aliasOf: "c" }], ["c", "number", 4]] }]);
    const c = w.byName("c");
    ok("[ORDER] a three-row alias chain reversed: lands", chain.ok && rev.ok && a !== undefined && b !== undefined && c !== undefined
      && same(Object.values(a.valuesByMode), [alias(b.id)]) && same(Object.values(b.valuesByMode), [alias(c.id)]) && same(Object.values(c.valuesByMode), [4]));
  },
}, {
  name: "createVariables: no step of a re-sent table passes through a loop through another collection, another mode, or the put-back",
  async run() {
    // Through a variable outside the table: x (another collection) aliases b, b aliases a; a → x with b made a value.
    const w = await createWorld();
    const one = await write(w, [
      { op: "createVariables", collection: "Inner", variables: [["p", "number", 1], ["q", "number", { aliasOf: "p" }], ["tail", "number", 5]] },
      { op: "createVariables", collection: "Outer", variables: [["x", "number", { aliasOf: "q" }]] },
    ]);
    const flip = await write(w, [{ op: "createVariables", collection: "Inner", variables: [["p", "number", { aliasOf: "x" }], ["q", "number", { aliasOf: "tail" }]] }]);
    const p = w.byName("p"), q = w.byName("q"), x = w.byName("x"), tail = w.byName("tail");
    ok("[LOOPS] p → x lands while x still aliases q, whose alias to p the same table replaces", one.ok && flip.ok && p !== undefined && q !== undefined && x !== undefined && tail !== undefined
      && same(Object.values(p.valuesByMode), [alias(x.id)]) && same(Object.values(q.valuesByMode), [alias(tail.id)]));
    // Across tables: a table's new alias meets an alias a later table of the batch replaces.
    const pre = await write(w, [
      { op: "createVariables", collection: "TA", variables: [["ta", "number", 1]] },
      { op: "createVariables", collection: "TB", variables: [["tb", "number", { aliasOf: "ta" }]] },
    ]);
    const tb = w.byName("tb"), ta = w.byName("ta");
    const cross = await write(w, [
      { op: "createVariables", collection: "TA", variables: [["ta", "number", { aliasOf: tb?.id ?? "" }]] },
      { op: "createVariables", collection: "TB", variables: [["tb", "number", 2]] },
    ]);
    ok("[LOOPS] ta → tb lands while tb still aliases ta, which a later table of the batch makes a value", pre.ok && cross.ok && ta !== undefined && tb !== undefined
      && same(Object.values(ta.valuesByMode), [alias(tb.id)]) && same(Object.values(tb.valuesByMode), [2]));
    const crossBack = await write(w, [
      { op: "createVariables", collection: "TA", variables: [["ta", "number", 3]] },
      { op: "createVariables", collection: "TB", variables: [["tb", "number", { aliasOf: "ta" }]] },
      { op: "patch", nodeId: "8:1", set: { fills: [{ type: "solid", color: "#000000" }] } },
    ]);
    ok("[LOOPS] such a batch that fails is put back: both aliases as they were", !crossBack.ok && ta !== undefined && tb !== undefined
      && same(Object.values(ta.valuesByMode), [alias(tb.id)]) && same(Object.values(tb.valuesByMode), [2]));
    // A loop across modes among new rows only: a → b in one mode, b → a in the other. Refused before anything runs.
    const modal = await write(w, [{ op: "createVariables", collection: "Modal", modes: ["Light", "Dark"], variables: [["ma", "number", { aliasOf: "mb" }, 1], ["mb", "number", 2, { aliasOf: "ma" }]] }]);
    ok("[LOOPS] a loop only across modes, between new rows of one table, is refused whole", !modal.ok && /'ma' → 'mb' → 'ma' make a loop|'mb' → 'ma' → 'mb' make a loop/.test(modal.error ?? "") && w.collNamed("Modal").length === 0);
    // Another mode: in both modes s → r, and the table makes r → s → t; Dark's old s → r must not meet Light's new r → s.
    const two = await write(w, [{ op: "createVariables", collection: "Modes", modes: ["Light", "Dark"], variables: [["r", "number", 1, 1], ["s", "number", { aliasOf: "r" }, { aliasOf: "r" }], ["t", "number", 2, 2]] }]);
    const re = await write(w, [{ op: "createVariables", collection: "Modes", modes: ["Light", "Dark"], variables: [["r", "number", { aliasOf: "s" }, { aliasOf: "s" }], ["s", "number", { aliasOf: "t" }, { aliasOf: "t" }], ["t", "number", 2, 2]] }]);
    const r = w.byName("r"), s = w.byName("s"), t = w.byName("t");
    ok("[LOOPS] an alias chain reversed in two modes lands, row order and mode order aside", two.ok && re.ok && r !== undefined && s !== undefined && t !== undefined
      && same(Object.values(r.valuesByMode), [alias(s.id), alias(s.id)]) && same(Object.values(s.valuesByMode), [alias(t.id), alias(t.id)]));
    // The put-back: a new variable's alias is written back too, so restoring an old alias cannot close a loop through it.
    const start = await write(w, [{ op: "createVariables", collection: "Back", modes: ["Light", "Dark"], variables: [["u", "number", 1, 1], ["v", "number", 2, 2], ["k", "number", { aliasOf: "v" }, 3]] }]);
    const k = w.byName("k"), u = w.byName("u"), v = w.byName("v");
    const kBefore = JSON.stringify(k?.valuesByMode), vBefore = JSON.stringify(v?.valuesByMode);
    const failed = await write(w, [
      { op: "createVariables", collection: "Back", modes: ["Light", "Dark"], variables: [["v", "number", { aliasOf: "n" }, 2], ["k", "number", { aliasOf: "u" }, 3], ["n", "number", 0, { aliasOf: "k" }]] },
      { op: "patch", nodeId: "8:1", set: { fills: [{ type: "solid", color: "#000000" }] } },
    ]);
    ok("[LOOPS] a batch that fails after such a table is put back whole: the old aliases back, the new variable gone", start.ok && !failed.ok && failed.failedAt === 1
      && (failed.restored ?? []).length === 1 && u !== undefined && JSON.stringify(k?.valuesByMode) === kBefore && JSON.stringify(v?.valuesByMode) === vBefore && w.byName("n") === undefined);
  },
}, {
  name: "createVariables: the table's own shape is checked by the dry run, the wire and the plugin alike",
  async run() {
    const w = await createWorld();
    const cases: Array<[WriteOp, RegExp]> = [
      [{ op: "createVariables", collection: "T", modes: ["Light", "Dark"], variables: [["a", "color", "#fff"]] }, /'a' has 1 value, and `modes` lists 2/],
      [{ op: "createVariables", collection: "T", variables: [["a", "colour", "#fff"]] }, /type of 'a' must be one of color \| number \| string \| boolean; closest: 'color'/],
      [{ op: "createVariables", collection: "T", variables: [["a", "number", "#fff"]] }, /a number row takes a number/],
      [{ op: "createVariables", collection: "T", variables: [["a", "color", "#fff"], ["a", "color", "#000"]] }, /'a' is row 0 too/],
      [{ op: "createVariables", collection: "T", variables: [["a", "color", { aliasOf: "b" }], ["b", "color", { aliasOf: "a" }]] }, /the aliases 'a' → 'b' → 'a' make a loop/],
      [{ op: "createVariables", collection: "T", variables: [["a", "color", { aliasOf: "b" }], ["b", "number", 1]] }, /'b' is a number row, and 'a' is a color one/],
      [{ op: "createVariables", collection: "T", modes: ["X", "X"], variables: [["a", "color", "#fff", "#fff"]] }, /'X' is listed twice/],
      [{ op: "createVariables", collection: "T", variables: [] }, /must be a list of rows/],
      [{ op: "createStyles", styles: [{ name: "S", kind: "paint", set: { size: 12 } }] }, /fields are a text style's, and the row says paint/],
      [{ op: "createStyles", styles: [{ name: "S", kind: "text", set: { size: 12, name: "T" } }] }, /a new style is named by the row's `name`/],
      [{ op: "createStyles", styles: [{ name: "S", kind: "paint", set: { paints: [] } }, { name: "S", kind: "paint", set: { paints: [] } }] }, /is styles\[0\] too/],
      [{ op: "createStyles", styles: [{ name: "S", kind: "effect", set: { effects: [{ type: "drop_shadow", color: "#000", offset: { x: 0, y: 1 }, radius: 2, tokens: { blur: "x" } }] } }] }, /\.blur: not a field a variable binds to here; closest: 'color', 'radius'/],
    ];
    for (const [op, want] of cases) {
      const step = writeOpPreview(op, 0);
      const wire = argsShapeError("write", { ops: [op] }) ?? "";
      const r = await write(w, [op]);
      ok(`[CREATE-SHAPE] ${JSON.stringify(op).slice(0, 90)}: refused alike by the dry run, the wire and the plugin`, want.test(step.invalid ?? "") && want.test(wire) && !r.ok && want.test(r.error ?? ""));
    }
    ok("[CREATE-SHAPE] none of them made anything", w.collNamed("T").length === 0 && !Object.values(w.scene.styles).some((s) => isObj(s) && s.name === "S"));
  },
}, {
  name: "createStyles: paint, text and effect styles bound to variables; a name and kind the file has is updated in place",
  async run() {
    const w = await createWorld();
    const r = await write(w, [TOKENS, { op: "createStyles", styles: [
      { name: "Brand", kind: "paint", set: { paints: [{ type: "solid", tokens: { color: "color/brand" } }] } },
      { name: "Body", kind: "text", set: { font: "Inter", weight: "Bold", size: 16, lineHeight: { unit: "percent", value: 150 }, tokens: { fontSize: "space/base" } } },
      { name: "Card", kind: "effect", set: { effects: [{ type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 2 }, radius: 8, tokens: { color: "gray/900", radius: "space/base" } }] } },
      { name: "Primary", kind: "paint", set: { description: "The main colour", paints: [{ type: "solid", color: "#00ff00" }] } },
      { name: "Primary", kind: "text", set: { size: 20 } },
    ] }]);
    const rows = r.applied[1]?.rows ?? [];
    const styleOf = (id: string | undefined): FakeNode | undefined => { const s = id === undefined ? undefined : w.scene.styles[id]; return isObj(s) ? s : undefined; };
    const brand = styleOf(rows[0]?.[0]), body = styleOf(rows[1]?.[0]), card = styleOf(rows[2]?.[0]);
    const brandVar = w.byName("color/brand"), space = w.byName("space/base");
    ok("[STYLES] each row: its id and created / updated (an existing name and kind is updated in place, the same name of another kind made)", r.ok
      && same(rows.map(([, what]) => what), ["created", "created", "updated", "updated", "created"]) && rows[2]?.[0] === w.card.id && rows[3]?.[0] === w.paint.id && rows[4]?.[0] !== w.paint.id);
    const paints = Array.isArray(brand?.paints) ? brand.paints as FakeNode[] : [];
    ok("[STYLES] a paint style's colour is bound to a variable the same batch made", brand?.name === "Brand" && brand.type === "PAINT" && same(paints[0]?.boundVariables, { color: alias(brandVar?.id ?? "") }));
    ok("[STYLES] a text style: its font, size and line height set, its size bound to a number variable of the batch", body?.type === "TEXT" && same(body.fontName, { family: "Inter", style: "Bold" })
      && same(body.lineHeight, { unit: "PERCENT", value: 150 }) && same(body.boundVariables, { fontSize: alias(space?.id ?? "") }));
    const fx = Array.isArray(card?.effects) ? card.effects as FakeNode[] : [];
    ok("[STYLES] an effect's colour and radius bound to variables, as the read writes an effect's tokens", fx[0]?.type === "DROP_SHADOW" && same(fx[0]?.boundVariables, { color: alias(w.byName("gray/900")?.id ?? ""), radius: alias(space?.id ?? "") }));
    // A bound paint at 40% keeps it (Figma resets a freshly bound paint's opacity when it is assigned; it is set again).
    const faded = await write(w, [{ op: "createStyles", styles: [{ name: "Faded", kind: "paint", set: { paints: [{ type: "solid", color: "#000000", opacity: 0.4, tokens: { color: "color/brand" } }] } }] }]);
    const fadedStyle = styleOf(faded.applied[0]?.rows?.[0]?.[0]);
    const fp = Array.isArray(fadedStyle?.paints) ? fadedStyle.paints as FakeNode[] : [];
    ok("[STYLES] a paint style's bound paint keeps its own opacity", faded.ok && same(fp[0]?.boundVariables, { color: alias(brandVar?.id ?? "") }) && fp[0]?.opacity === 0.4);
    ok("[STYLES] the existing paint style changed in place (one style named Primary of each kind)", w.paint.description === "The main colour" && w.scene.localStyles.paint.filter((s) => s.name === "Primary").length === 1);
    const again = await write(w, [{ op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { description: "The main colour", paints: [{ type: "solid", color: "#00ff00" }] } }] }]);
    ok("[STYLES] re-sent as it is: unchanged", again.ok && same(again.applied[0]?.rows, [[w.paint.id, "unchanged"]]));
    // Found live: Figma moves a bound field's raw value to what its variable resolves to (a variable written earlier in
    // the batch does it), so the raw value read before the re-send differs from the one sent. Only the binding counts.
    if (brand && card) {
      brand.paints = paints.map((p) => ({ ...p, color: { r: 1, g: 1, b: 1 } }));
      card.effects = fx.map((e) => ({ ...e, radius: 16, color: { r: 0.1, g: 0.1, b: 0.1, a: 1 } }));
    }
    const bound = await write(w, [{ op: "createStyles", styles: [
      { name: "Brand", kind: "paint", set: { paints: [{ type: "solid", tokens: { color: "color/brand" } }] } },
      { name: "Card", kind: "effect", set: { effects: [{ type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 2 }, radius: 8, tokens: { color: "gray/900", radius: "space/base" } }] } },
    ] }]);
    ok("[STYLES] re-sent with its bound raw values moved by Figma: still unchanged (the bindings are the same)", bound.ok && same(bound.applied[0]?.rows?.map((x) => x[1]), ["unchanged", "unchanged"]));
    // A font binding hides only its own part: the family bound, a new weight is still a change.
    const fam = (weight: string): WriteOp => ({ op: "createStyles", styles: [{ name: "Fam", kind: "text", set: { font: "Inter", weight, size: 14, tokens: { fontFamily: "font/family" } } }] });
    const famMade = await write(w, [{ op: "createVariables", collection: "Fonts", variables: [["font/family", "string", "Inter"]] }, fam("Regular")]);
    const famSame = await write(w, [fam("Regular")]);
    const famBold = await write(w, [fam("Bold")]);
    ok("[STYLES] a text style with its family bound: re-sent unchanged; a new weight is updated", famMade.ok && famSame.ok && famBold.ok
      && famSame.applied[0]?.rows?.[0]?.[1] === "unchanged" && famBold.applied[0]?.rows?.[0]?.[1] === "updated");
  },
}, {
  name: "the ops after the create ops name what they make: a spec, a patch; a source edit of a new name is pointed at its row",
  async run() {
    const w = await createWorld();
    const r = await write(w, [
      TOKENS,
      { op: "createStyles", styles: [{ name: "Heading", kind: "text", set: { weight: "Bold", size: 24 } }] },
      { op: "createTree", tree: { name: "Screen", fills: [{ type: "solid", tokens: { color: "color/bg" } }], tokens: { itemSpacing: "space/base" }, layout: { display: "flex", flexDirection: "column" },
        children: [{ text: "Hello", styles: { text: "Heading" }, fills: [{ type: "solid", tokens: { color: "color/brand" } }] }] } },
      { op: "patch", nodeId: "8:2", set: { fills: [{ type: "solid", tokens: { color: "gray/900" } }] } },
    ]);
    const root = w.alive().find((n) => n.name === "Screen");
    const text = root?.children?.[0];
    const fills = (n: FakeNode | undefined): FakeNode[] => (Array.isArray(n?.fills) ? n.fills as FakeNode[] : []);
    const existing = w.scene.nodes["8:2"];
    ok("[SAME-BATCH] a createTree after the tables binds the new colour and number variables, and the new text style", r.ok
      && same(fills(root)[0]?.boundVariables, { color: alias(w.byName("color/bg")?.id ?? "") }) && same(isObj(root?.boundVariables) ? root.boundVariables.itemSpacing : null, alias(w.byName("space/base")?.id ?? ""))
      && text?.textStyleId === r.applied[1]?.rows?.[0]?.[0] && same(fills(text)[0]?.boundVariables, { color: alias(w.byName("color/brand")?.id ?? "") }));
    ok("[SAME-BATCH] a patch after the tables binds a new variable", same(fills(existing)[0]?.boundVariables, { color: alias(w.byName("gray/900")?.id ?? "") }));
    const w2 = await createWorld();
    const typed = await write(w2, [TOKENS, { op: "createTree", tree: { name: "S", layout: { display: "flex", flexDirection: "column" }, tokens: { itemSpacing: "color/bg" } } }]);
    ok("[SAME-BATCH] a new variable of the wrong type for its field is refused before anything runs", !typed.ok && /'color\/bg' holds a color, and this field takes a float variable/.test(typed.error ?? "") && w2.collNamed("Tokens").length === 0);
    const edit = await write(w2, [TOKENS, { op: "setVariable", variable: "color/brand", values: { Light: "#000000" } }]);
    ok("[SAME-BATCH] a setVariable of a variable the batch makes is pointed at its row", !edit.ok && /'color\/brand' is new in this batch \(ops\[0\] makes it in the new collection 'Tokens'\): give its values in that row/.test(edit.error ?? ""));
    const order = await write(w2, [{ op: "createTree", tree: { name: "S" } }, TOKENS]);
    ok("[SAME-BATCH] a create op after another op is refused: they go first", !order.ok && order.failedAt === 1 && /createVariables goes before every other op of a batch/.test(order.error ?? "") && w2.collNamed("Tokens").length === 0);
    const clash = await write(w2, [{ op: "createVariables", collection: "Other", variables: [["brand/primary", "color", "#000000"]] }, { op: "patch", nodeId: "8:2", set: { fills: [{ type: "solid", tokens: { color: "brand/primary" } }] } }]);
    ok("[SAME-BATCH] a new name the file has elsewhere would match two once the batch runs: refused for the op that names it", !clash.ok && clash.failedAt === 1 && /would match 2 variables once this batch runs/.test(clash.error ?? ""));
  },
}, {
  name: "all or nothing: a failure after the create ops puts back everything they made and changed",
  async run() {
    const w = await createWorld();
    const varsBefore = JSON.stringify(Object.keys(w.scene.variables).sort());
    const modesBefore = JSON.stringify(w.brand.modes);
    const primaryBefore = JSON.stringify(w.primary.valuesByMode);
    const paintBefore = JSON.stringify(w.paint.paints);
    const r = await write(w, [
      TOKENS,
      { op: "createVariables", collection: "Brand", modes: ["Light", "Dark", "Dim"], variables: [["brand/primary", "color", "#000000", "#000000", "#000000"], ["brand/new", "color", "#ffffff", "#ffffff", "#ffffff"]] },
      { op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { paints: [{ type: "solid", tokens: { color: "color/brand" } }] } }, { name: "New", kind: "effect", set: { effects: [{ type: "layer_blur", radius: 4 }] } }] },
      { op: "patch", nodeId: "8:1", set: { fills: [{ type: "solid", color: "#000000" }] } },
    ]);
    ok("[PUT-BACK] the patch fails while applying: the batch fails there, the create tables are listed as restored", !r.ok && r.failedAt === 3 && r.applied.length === 0 && (r.restored ?? []).length === 3);
    ok("[PUT-BACK] the new collection and its variables are gone; the new variable in Brand is gone; the added mode removed",
      w.collNamed("Tokens").length === 0 && JSON.stringify(Object.keys(w.scene.variables).sort()) === varsBefore && JSON.stringify(w.brand.modes) === modesBefore);
    ok("[PUT-BACK] the updated variable and style have their values back; the new style is gone",
      JSON.stringify(w.primary.valuesByMode) === primaryBefore && JSON.stringify(w.paint.paints) === paintBefore && !w.scene.localStyles.effect.some((s) => s.name === "New"));
    // Past the plan's mode limit: Figma refuses the mode, the error says so, nothing stays.
    const limited = await createWorld({ modeLimit: 1 });
    const lim = await write(limited, [TOKENS]);
    ok("[PUT-BACK] a mode past the file plan's limit: refused naming the mode and the plan, the new collection removed",
      !lim.ok && /Figma refused the mode 'Dark' of 'Tokens': in addMode: Limited to 1 modes only.*plan/.test(lim.error ?? "") && limited.collNamed("Tokens").length === 0 && (lim.restored ?? []).length === 1);
    // Unticked while the batch runs: nothing more changes, and the reply says what stays.
    const off = await createWorld();
    await off.allowEdits(false);
    const refused = await write(off, [TOKENS]);
    ok("[PUT-BACK] with 'Allow edits' off the batch is refused whole", refused.refused === "edits-off" && off.collNamed("Tokens").length === 0);
  },
}, {
  name: "names are the agent's: __proto__, constructor and toString are a collection, modes, variables and styles like any other",
  async run() {
    const w = await createWorld();
    const r = await write(w, [
      { op: "createVariables", collection: "__proto__", modes: ["constructor", "__proto__"], variables: [
        ["__proto__", "color", "#000000", { aliasOf: "toString" }],
        ["toString", "color", "#ffffff", "#ffffff"],
        ["constructor", "number", 1, 2],
        ["hasOwnProperty", "string", "a", "b"],
      ] },
      { op: "createStyles", styles: [{ name: "__proto__", kind: "paint", set: { paints: [{ type: "solid", tokens: { color: "__proto__" } }] } }, { name: "constructor", kind: "text", set: { tokens: { fontSize: "constructor" } } }] },
      { op: "createTree", tree: { name: "toString", fills: [{ type: "solid", tokens: { color: "toString" } }], children: [{ text: "x", styles: { text: "constructor" } }] } },
    ]);
    const [coll] = w.collNamed("__proto__");
    const proto = w.byName("__proto__"), toStr = w.byName("toString");
    ok("[PROTO] the batch lands: a collection named __proto__ with modes constructor and __proto__", r.ok && coll !== undefined && same(coll.modes.map((m) => m.name), ["constructor", "__proto__"]));
    ok("[PROTO] variables named __proto__ / toString / constructor / hasOwnProperty, the alias between them per mode", proto !== undefined && toStr !== undefined && w.byName("constructor")?.resolvedType === "FLOAT"
      && w.byName("hasOwnProperty")?.resolvedType === "STRING" && same(valueIn(proto, coll, "__proto__"), alias(toStr.id)) && same(valueIn(proto, coll, "constructor"), rgba(0, 0, 0)));
    const root = w.alive().find((n) => n.name === "toString");
    const fills = Array.isArray(root?.fills) ? root.fills as FakeNode[] : [];
    ok("[PROTO] styles named __proto__ and constructor, and a spec naming them by those names", w.scene.localStyles.paint.some((s) => s.name === "__proto__") && w.scene.localStyles.text.some((s) => s.name === "constructor")
      && same(fills[0]?.boundVariables, { color: alias(toStr?.id ?? "") }) && root?.children?.[0]?.textStyleId === r.applied[1]?.rows?.[1]?.[0]);
    const again = await write(w, [{ op: "createVariables", collection: "__proto__", modes: ["__proto__"], variables: [["__proto__", "color", { aliasOf: "constructor" }]] }]);
    ok("[PROTO] re-sent by those names: found, not duplicated (an alias of the wrong type refused by name)", !again.ok && /'constructor' holds a float/.test(again.error ?? "") && w.collNamed("__proto__").length === 1);
  },
}, {
  name: "the dry run's file-side half: what a create table would make and what it would update in place",
  async run() {
    const w = await createWorld();
    const ops: WriteOp[] = [
      { op: "createVariables", collection: "Brand", modes: ["Light", "Dark", "Dim"], variables: [["brand/primary", "color", "#000000", "#000000", "#000000"], ["brand/new", "color", "#ffffff", "#ffffff", "#ffffff"]] },
      { op: "createVariables", collection: "Tokens", variables: [["a", "number", 1]] },
      { op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { paints: [{ type: "solid", color: "#000000" }] } }, { name: "Fresh", kind: "paint", set: { paints: [{ type: "solid", color: "#000000" }] } }] },
      { op: "createVariables", collection: "Bad", variables: [["x", "color", { aliasOf: "nope/nope" }]] },
    ];
    const r = await impact(w, ops);
    const step = (i: number) => r?.steps.find((s) => s.index === i);
    ok("[DRY] an existing collection: the mode to add and the new name to create, the existing name to update", same(step(0)?.plan, { create: ["mode 'Dim'", "brand/new"], update: ["brand/primary"] }));
    ok("[DRY] a new collection: it and its rows to create", same(step(1)?.plan, { create: ["collection 'Tokens'", "a"], update: [] }));
    ok("[DRY] styles: the existing name and kind to update, the new one to create", same(step(2)?.plan, { create: ["Fresh"], update: ["Primary"] }));
    ok("[DRY] a name nothing has: the file's refusal", /'nope\/nope' matches no variable/.test(step(3)?.problem ?? ""));
    ok("[DRY] the dry run changed nothing", w.collNamed("Tokens").length === 0 && w.brand.modes.length === 2 && w.undo.commits === 0);
    const preview = writeOpPreview(TOKENS, 0);
    ok("[DRY] the preview's sentence names the collection, the modes, the counts and an example row", preview.effect === "creates"
      && /^collection 'Tokens' \(modes 'Light', 'Dark'\): 7 variables \(4 color, 1 number, 1 string, 1 boolean\), e\.g\. 'color\/bg' = alias of 'gray\/0' \/ alias of 'gray\/900'/.test(preview.change ?? ""));
  },
}, {
  name: "a create table that gives an existing variable or style another value is a source edit: it waits, its followers counted; one that matches the file does not",
  async run() {
    const w = await createWorld();
    await w.allowEdits();
    // A layer bound to brand/primary (through brand/accent too) and one using the paint style Primary.
    const bound: FakeNode = { id: "8:9", type: "RECTANGLE", name: "Bound", boundVariables: { opacity: alias(w.primary.id) } };
    const pg: FakeNode = { id: "0:99", type: "PAGE", name: "Tokens in use", children: [bound], loadAsync: async () => {}, findAll: (keep: (x: FakeNode) => boolean) => [bound].filter(keep) };
    bound.parent = pg;
    w.figma.root.children = [...(w.figma.root.children ?? []), pg];
    w.paint.getStyleConsumersAsync = async () => [{ node: { id: "8:1" } }];
    const cards = (from: number) => w.posted.slice(from).filter((m) => m.type === "review");
    const run = async (ops: WriteOp[]) => { const from = w.posted.length; const r = await write(w, ops); return { r, cards: cards(from) }; };
    const sameValue = await run([{ op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: [["brand/primary", "color", "#ff0000", "#0000ff"], ["brand/accent", "color", { aliasOf: "brand/primary" }, { aliasOf: "brand/primary" }]] }]);
    ok(`[SOURCE] a table matching the file's variables (same colours, same aliases) does not wait (${sameValue.cards.length} cards)`, sameValue.r.ok && sameValue.cards.length === 0);
    const newOnly = await run([{ op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: [["brand/fresh", "color", "#123456", "#123456"]] }]);
    ok("[SOURCE] …nor does one that only makes new names", newOnly.r.ok && newOnly.cards.length === 0);
    const changed = await run([{ op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: [["brand/primary", "color", "#00ff00", "#0000ff"]] }]);
    const why = String(changed.cards[0]?.why);
    const line = (changed.cards[0]?.lines ?? [])[0];
    ok(`[SOURCE] a table that changes an existing variable's value waits with the box clear, as setVariable does (${why})`,
      changed.r.ok && changed.cards.length === 1 && /variable, style or main component/.test(why));
    ok(`[SOURCE] …its line names the variable it changes and counts what follows (${JSON.stringify(line)})`, !!line && /changes 'brand\/primary' in place; 1 layer follows/.test(String(line.tail)));
    const retarget = await run([{ op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: [["brand/accent", "color", "#ff0000", { aliasOf: "brand/primary" }]] }]);
    ok("[SOURCE] …and so does one that turns an alias into a raw value", retarget.r.ok && retarget.cards.length === 1);
    const styleSame = await run([{ op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { paints: [{ type: "solid", color: "#ff0000" }] } }] }]);
    ok(`[SOURCE] a style row matching the file's style does not wait (${styleSame.cards.length} cards)`, styleSame.r.ok && styleSame.cards.length === 0);
    const styleChanged = await run([{ op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { paints: [{ type: "solid", color: "#00ff00" }] } }] }]);
    ok(`[SOURCE] a style row that changes the file's style waits, as setStyle does (${JSON.stringify(styleChanged.cards[0]?.lines)})`,
      styleChanged.r.ok && styleChanged.cards.length === 1 && /changes 'Primary' in place; 1 layer follows/.test(String((styleChanged.cards[0]?.lines ?? [])[0]?.tail)));
    const effectChanged = await run([{ op: "createStyles", styles: [{ name: "Card", kind: "effect", set: { effects: [{ type: "layer_blur", radius: 4 }] } }] }]);
    ok("[SOURCE] …an effect style given effects it does not have too", effectChanged.r.ok && effectChanged.cards.length === 1);
    const dry = await impact(w, [{ op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: [["brand/primary", "color", "#000000", "#0000ff"]] }, { op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { paints: [{ type: "solid", color: "#0000ff" }] } }] }]);
    ok(`[SOURCE] the dry run counts what follows a changed row (\`affects\`), as it does a setVariable's (${JSON.stringify(dry?.steps)})`,
      same(dry?.steps.find((s) => s.index === 0)?.affects, { nodes: 1 }) && same(dry?.steps.find((s) => s.index === 1)?.affects, { nodes: 1 }));
    const drySame = await impact(w, [{ op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { paints: [{ type: "solid", color: "#00ff00" }] } }] }]);
    ok("[SOURCE] …and none for a row that matches the file", drySame?.steps[0]?.affects === undefined);
  },
}, {
  name: "a create table's changed rows share one walk of the file: each page loaded and searched once per op, not once per row",
  async run() {
    const w = await createWorld();
    await w.allowEdits();
    // 12 existing number variables, each bound by one layer on each of 3 pages; n/0 is aliased by n/alias, whose own layer
    // follows n/0 too.
    const ROWS = 12, PAGES = 3;
    const nums: FakeVariable[] = [];
    for (let i = 0; i < ROWS; i++) { const v = variable("VariableID:60:" + (200 + i), "n/" + i, "FLOAT", w.brand, { "60:0": 1, "60:1": 1 }); nums.push(v); w.scene.variables[v.id] = v; }
    const first = nums[0];
    if (!first) throw new Error("no rows");
    const aliased = variable("VariableID:60:299", "n/alias", "FLOAT", w.brand, { "60:0": alias(first.id), "60:1": alias(first.id) });
    w.scene.variables[aliased.id] = aliased;
    const scans = { findAll: 0, loads: 0 };
    for (let p = 0; p < PAGES; p++) {
      const kids: FakeNode[] = nums.map((v, i) => ({ id: "7" + p + ":" + i, type: "RECTANGLE", name: "R" + i, boundVariables: { opacity: alias(v.id) } }));
      if (p === 0) kids.push({ id: "70:99", type: "RECTANGLE", name: "Via alias", boundVariables: { opacity: alias(aliased.id) } });
      const pg: FakeNode = { id: "0:" + (300 + p), type: "PAGE", name: "Scan " + p, children: kids,
        loadAsync: async () => { scans.loads++; },
        findAll: (keep: (x: FakeNode) => boolean) => { scans.findAll++; return kids.filter(keep); } };
      for (const k of kids) k.parent = pg;
      w.figma.root.children = [...(w.figma.root.children ?? []), pg];
    }
    const table: WriteOp = { op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: nums.map((v) => [v.name, "number", 2, 2]) };
    const dry = await impact(w, [table]);
    ok(`[SCAN] the dry run walks each page once for all ${ROWS} changed rows (${JSON.stringify(scans)}; ${ROWS * PAGES} before)`, scans.findAll === PAGES && scans.loads === PAGES);
    // Every row's layers on every page, and the one bound through the alias.
    ok(`[SCAN] …and still counts every row's followers (${JSON.stringify(dry?.steps[0]?.affects)})`, same(dry?.steps[0]?.affects, { nodes: ROWS * PAGES + 1 }));
    scans.findAll = 0; scans.loads = 0;
    const from = w.posted.length;
    const r = await write(w, [table]);
    const card = w.posted.slice(from).find((m) => m.type === "review");
    const tail = String((Array.isArray(card?.lines) ? card.lines as Array<{ tail?: unknown }> : [])[0]?.tail);
    ok(`[SCAN] the review read walks each page once for the op too (${JSON.stringify(scans)})`, r.ok && scans.findAll === PAGES && scans.loads === PAGES);
    ok(`[SCAN] …and its card counts every row's followers (${tail})`, new RegExp((ROWS * PAGES + 1) + " layers follow").test(tail));
  },
}, {
  name: "a create table's card counts the followers this plugin session made, as the dry run and Show me do",
  async run() {
    const w = await createWorld();
    await w.allowEdits();
    // As found live: two frames made by an earlier write of this session, each fill paint bound to brand/primary
    // (setBoundVariableForPaint, a binding on the paint, not on the node) and using the paint style Primary.
    const fill = { type: "solid", tokens: { color: "brand/primary" } };
    const made = await write(w, [{ op: "createTree", tree: { name: "QA Bound", children: [{ name: "One", fills: [fill] }, { name: "Two", fills: [fill] }] } }]);
    const frames = w.alive().filter((n) => n.name === "One" || n.name === "Two");
    const paintOf = (n: FakeNode): FakeNode | undefined => (Array.isArray(n.fills) ? n.fills[0] as FakeNode : undefined);
    ok("[SOURCE-OWN] two frames made this session, their fill paints bound to brand/primary", made.ok && frames.length === 2
      && frames.every((n) => same(paintOf(n)?.boundVariables, { color: alias(w.primary.id) }) && same(n.boundVariables ?? {}, {})));
    w.paint.getStyleConsumersAsync = async () => frames.map((n) => ({ node: { id: n.id } }));
    const cardOf = async (ops: WriteOp[]) => {
      const from = w.posted.length;
      const r = await write(w, ops);
      const card = w.posted.slice(from).find((m) => m.type === "review");
      const lines = Array.isArray(card?.lines) ? card.lines as Array<{ tail?: unknown; ops?: number[] }> : [];
      return { r, card, tail: String(lines[0]?.tail) };
    };
    const table: WriteOp = { op: "createVariables", collection: "Brand", modes: ["Light", "Dark"], variables: [["brand/primary", "color", "#00ff00", "#0000ff"]] };
    const dry = await impact(w, [table]);
    ok(`[SOURCE-OWN] the dry run counts both (${JSON.stringify(dry?.steps[0]?.affects)})`, same(dry?.steps[0]?.affects, { nodes: 2 }));
    const v = await cardOf([table]);
    ok(`[SOURCE-OWN] the variable's card line says both follow, not that nothing uses it (${v.tail})`, v.r.ok && !!v.card && /changes 'brand\/primary' in place; 2 layers follow/.test(v.tail));
    const s = await cardOf([{ op: "createStyles", styles: [{ name: "Primary", kind: "paint", set: { paints: [{ type: "solid", color: "#00ff00" }] } }] }]);
    ok(`[SOURCE-OWN] …and the paint style's, used by both (${s.tail})`, s.r.ok && !!s.card && /changes 'Primary' in place; 2 layers follow/.test(s.tail));
  },
}];

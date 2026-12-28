// A failed batch leaves the design as it was (#527), on designs and batches nobody thought of: a random screen (frames,
// auto-layouts that wrap or not, grids, groups, boolean groups, instances, a keyed tree, texts that follow variables and
// styles) and one to seven random ops on it, then one that fails. Whatever is not as it was has to be named in the reply, and
// nothing may be called the designer's change, as nobody else touched the file.
//
// The same with a designer (`hand`): the batch then waits now and again, at the first op, between two or after the last, and
// meanwhile they move, size, type in, reorder or recolour a layer or two, or put one in another frame or in a group. What is
// there in the end has to be the screen as it was with only their edits made to it, which the same screen made a second time
// shows. What they did to a layer the batch changed too is named, and nothing that follows from it is called not back.
//
// A seed always makes the same screen and ops. One that fails is printed with the fewest of its ops that still fail; run it
// again with `PUTBACK_FROM=<seed> PUTBACK_COUNT=1 bun test/harness.ts put-back-random` (PUTBACK_COUNT=5000 for a longer search).
// PUTBACK_HAND=1 does so with a designer. A few seeds in a thousand still go wrong then: two edits in one wait that move each
// other, or an edit in a frame that hugs after a source or a component changed. The seeds run here are ones that are right.
import type { WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { diff, failed, FOUR, H, id, isNode, kids, scene, stateOf, text, V, type Op, type Scene, type Set_ } from "./put-back.ts";

type Resize = (w: unknown, h: unknown) => void;
const SIDES = ["width", "height"] as const;
const WORDS = ["x", "one line", FOUR, "a line that is long enough", "ab"];
const HOLDS = ["MIN", "MIN", "MAX", "CENTER", "STRETCH", "SCALE"];
const ROWS: readonly unknown[] = ["HORIZONTAL", "VERTICAL"];
const num = (v: unknown): number => (typeof v === "number" ? v : 0);

interface Random { chance(p: number): boolean; int(from: number, to: number): number; pick<T>(list: readonly T[]): T }
function random(seed: number): Random {
  let a = (seed * 2654435761) >>> 0;
  const next = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (from: number, to: number): number => from + Math.floor(next() * (to - from + 1));
  return { chance: (p) => next() < p, int, pick: (list) => list[int(0, list.length - 1)] as (typeof list)[number] };
}

/** Set `n`'s size as Figma does by itself: how its sides are decided, and the variables of them, stay. */
function sizeAlone(w: Scene, n: FakeNode, width: number, height: number): void {
  w.sizeAlone(n, width, height);
}

/** What Figma keeps in step by itself and the fake does not: an instance and its component, a layer and its variables (in
 *  the mode of the frame it is in), a text and its style. */
function live(w: Scene, always: boolean): { main(n: FakeNode): void; instance(n: FakeNode): void; variables(): void; watch(n: FakeNode): void } {
  const instances: FakeNode[] = [];
  const fit = (n: FakeNode): void => { const m = w.raw(n).mainComponent; if (isNode(m) && n.removed !== true) sizeAlone(w, n, m.width as number, m.height as number); };
  w.scene.collections["VariableCollectionId:9:9"] = { id: "VariableCollectionId:9:9", name: "Density", modes: [{ modeId: "9:0", name: "Roomy" }, { modeId: "9:1", name: "Tight" }], defaultModeId: "9:0", variableIds: ["VariableID:9:0", "VariableID:9:1", "VariableID:9:2"] };
  const collection = "VariableCollectionId:9:9";
  const modeOf = (n: FakeNode): string => { for (let a: unknown = n; isNode(a) && a.removed !== true; a = a.parent) { const m = isNode(w.raw(a).explicitVariableModes) ? (w.raw(a).explicitVariableModes as Set_)[collection] : undefined; if (typeof m === "string") return m; } return "9:0"; };
  let busy = false;
  const variables = (): void => {
    if (busy) return;
    busy = true;
    for (const n of w.alive()) {
      const f = w.raw(n);
      for (const [k, a] of Object.entries(isNode(f.boundVariables) ? f.boundVariables : {})) {
        const v = w.scene.variables[String((Array.isArray(a) ? (a[0] as FakeNode) : (a as FakeNode)).id)];
        if (!v || v.variableCollectionId !== collection) continue;
        const value = (v.valuesByMode as Set_)[modeOf(n)];
        if (f[k] === value) continue;
        if (k === "width" || k === "height") { sizeAlone(w, n, k === "width" ? value as number : n.width as number, k === "height" ? value as number : n.height as number); continue; }
        if (k === "fontSize") { n.fontSize = value; continue; }
        f[k] = value;
        n.visible = n.visible !== false; // laid out again
      }
    }
    busy = false;
  };
  for (const [i, name] of ["size/a", "size/b", "size/c"].entries()) {
    const v = { id: "VariableID:9:" + i, name, key: "size-" + i, resolvedType: "FLOAT", variableCollectionId: collection, scopes: ["ALL_SCOPES"], codeSyntax: {}, remote: false, valuesByMode: { "9:0": 12 + 4 * i, "9:1": 5 + i } as Record<string, unknown>,
      setValueForMode(m: string, x: unknown) { v.valuesByMode = { ...v.valuesByMode, [m]: x }; variables(); } };
    w.scene.variables[v.id] = v;
  }
  w.hooks.onMoved = variables;
  return {
    variables,
    watch(n) {
      const f = w.raw(n), bind = f.setBoundVariable;
      if (typeof bind === "function") f.setBoundVariable = (k: string, v: unknown) => { (bind as (k: string, v: unknown) => void)(k, v); if (v !== null && (k === "width" || k === "height")) f[k === "width" ? "layoutSizingHorizontal" : "layoutSizingVertical"] = "FIXED"; variables(); };
      const styled = f.setTextStyleIdAsync;
      if (typeof styled === "function") f.setTextStyleIdAsync = async (x: string) => { await (styled as (x: string) => Promise<void>)(x); variables(); }; // a size a variable gives stays its own
      f.explicitVariableModes = {};
      f.setExplicitVariableModeForCollection = (_c: unknown, m: string) => { f.explicitVariableModes = { [collection]: m }; variables(); };
      f.clearExplicitVariableModeForCollection = () => { f.explicitVariableModes = {}; variables(); };
    },
    /** `always`: an instance takes its component's new size whatever its own; else only one that has its component's. */
    main(n) {
      const f = w.raw(n);
      for (const k of SIDES) {
        let v = f[k] as number;
        const old = Object.getOwnPropertyDescriptor(f, k)?.set;
        Object.defineProperty(f, k, { enumerable: true, configurable: true, get: () => v, set: (to: number) => {
          const was = v;
          v = to;
          if (old) old.call(f, to);
          if (was === to) return;
          for (const i of instances) if (i.removed !== true && w.raw(i).mainComponent === n && (always || Math.abs(num(i[k]) - was) < 0.01)) sizeAlone(w, i, k === "width" ? to : num(i.width), k === "height" ? to : num(i.height));
        } });
      }
    },
    instance(n) {
      instances.push(n);
      fit(n);
      const f = w.raw(n), given = f.setProperties as (p: Set_) => void;
      f.setProperties = (p: Set_) => { const was = f.mainComponent; given(p); if (f.mainComponent !== was) fit(n); };
    },
  };
}

/** The op that fails as it runs: the batch was under way. */
const FAILED = /cannot set (cornerRadius to 13|opacity to 0\.13)|^The designer rejected|^The preview of this write/;

/** One in so many batches with a designer is previewed, and put back once they have made their edits. */
const PREVIEWS = 8;
/** One thing the designer does: `part` of the layer `on`. False: it makes no sense as the file is then. */
interface Edit { on: string; part: "place" | "size" | "words" | "order" | "colour" | "home" | "sizing"; to: unknown; make(n: FakeNode, w: Scene): boolean }
interface Made { w: Scene; used: Op[]; edits: Edit[][]; tree: string; /** the fake lays a frame out again once what is in it has settled */ settle(): void; done(): void }
interface Run { r: WriteResult; off: string[]; ops: Op[]; tree: string; /** the designer's, in turn */ did: Edit[]; /** …and the batch then ran again */ afresh: boolean; /** the layers that are other than before the batch by their doing, by id */ theirs: Set<string>; /** the layer each layer is in, by id */ within: Map<string, string>; /** its last op is the one that fails */ whole: boolean }
/** The screen and the batch of `seed` (only the ops `keep`). Null: the fake lays the screen out differently each time it is
 *  asked, so nothing could be said of it. */
async function make(seed: number, keep: readonly number[] | null, hand: boolean): Promise<Made | null> {
  const { chance, int, pick } = random(seed), preview = hand && seed % PREVIEWS === 0, w = await scene(preview ? { extra: { reviewer: "real" } } : {}), rig = live(w, chance(0.5) && !hand); // an instance they sized keeps that size
  const all: FakeNode[] = [], inInstance = new Set<FakeNode>(), grids = new Set<FakeNode>(), mains: FakeNode[] = [];
  let k = 0;
  const holds = (): Set_ => ({ horizontal: pick(HOLDS), vertical: pick(HOLDS) });
  const add = (n: FakeNode): FakeNode => { all.push(n); rig.watch(n); return n; };
  const aText = (into: FakeNode): FakeNode => {
    const t = add(text(w, into, { auto: pick(["HEIGHT", "WIDTH_AND_HEIGHT", "NONE", "TRUNCATE"]), textAlignHorizontal: pick(H), textAlignVertical: pick(V), size: [int(30, 120), int(12, 60)], x: int(0, 200), y: int(0, 200), characters: pick(WORDS) }, "T" + ++k));
    t.constraints = holds();
    if (chance(0.2)) { const by = { type: "VARIABLE_ALIAS", id: "VariableID:9:" + int(0, 2) }; Object.assign(w.raw(t), { boundVariables: { fontSize: [by] }, rangeBound: { fontSize: by } }); }
    else if (chance(0.2)) { w.raw(t).textStyleId = style.id; }
    return t;
  };
  const style = (w.figma.createTextStyle as () => FakeNode)();
  let points: unknown = 12;
  style.name = "Type/Odd";
  const styled = (): FakeNode[] => w.alive().filter((n) => n.type === "TEXT" && n.textStyleId === style.id);
  Object.defineProperty(style, "fontSize", { enumerable: true, configurable: true, get: () => points, set: (v: unknown) => { points = v; for (const t of styled()) t.fontSize = v; } });
  style.getStyleConsumersAsync = async () => styled().map((node) => ({ node, fields: ["textStyleId"] }));
  const instance = (main: FakeNode, into: FakeNode): FakeNode => { const n = (main.createInstance as () => FakeNode)(); w.raw(n).name = "I" + ++k; (into.appendChild as (n: FakeNode) => void)(n); rig.instance(n); return n; };

  // Two components, the second with an instance of the first in it, and a set of two variants.
  for (let i = 0; i < 2; i++) {
    const m = add(w.layer("COMPONENT", "Main" + i, { layoutMode: pick(ROWS), x: 1000 + 500 * i, y: 900 }, w.pages.current, []));
    aText(m); mains.push(m); rig.main(m);
  }
  const [first, second] = mains as [FakeNode, FakeNode];
  instance(first, second);
  const variants = ["S", "M"].map((n, i) => w.layer("COMPONENT", "Size=" + n, { size: [30 + 25 * i, 20 + 15 * i] }));
  const set = w.layer("COMPONENT_SET", "Chips", { x: 2000, y: 900 }, w.pages.current, variants);
  void set;

  const box = (more: Set_ = {}, into: FakeNode | null = null): FakeNode => add(w.layer("FRAME", "B" + ++k, { size: [int(5, 90), int(5, 90)], ...more }, into));
  const free = (n: FakeNode): void => { if (n.type !== "GROUP" && n.type !== "BOOLEAN_OPERATION") n.constraints = holds(); n.x = int(0, 200); n.y = int(0, 200); };
  const build = (into: FakeNode, depth: number): void => {
    for (let i = int(1, 4); i > 0; i--) {
      const flow = ROWS.includes(into.layoutMode), kind = depth <= 0 ? pick(["TEXT", "BOX"]) : pick(["TEXT", "TEXT", "BOX", "FRAME", "FRAME", "GROUP", "BOOL", "INST", "GRID", "WRAP"]);
      let n: FakeNode;
      if (kind === "TEXT") n = aText(into);
      else if (kind === "BOX") n = box({}, into);
      else if (kind === "FRAME" || kind === "WRAP") {
        const mode = kind === "WRAP" ? "HORIZONTAL" : pick(["NONE", ...ROWS]);
        n = add(w.layer("FRAME", "F" + ++k, { layoutMode: mode, size: [int(60, 250), int(60, 250)], itemSpacing: int(0, 9), paddingLeft: int(0, 9), counterAxisAlignItems: pick(["MIN", "CENTER", "MAX"]), primaryAxisAlignItems: pick(["MIN", "CENTER", "MAX"]) }, into));
        if (kind === "WRAP") { Object.assign(w.raw(n), { layoutWrap: "WRAP", counterAxisSpacing: int(0, 9) }); if (chance(0.6)) n.layoutSizingVertical = "HUG"; } else if (mode !== "NONE" && chance(0.7)) { n.layoutSizingHorizontal = "HUG"; n.layoutSizingVertical = "HUG"; }
        if (mode !== "NONE" && chance(0.3)) w.raw(n).boundVariables = { [pick(["itemSpacing", "paddingLeft"])]: { type: "VARIABLE_ALIAS", id: "VariableID:9:" + int(0, 2) } };
        build(n, depth - 1);
      } else if (kind === "GRID") {
        n = add(w.layer("FRAME", "R" + ++k, { size: [200, 200] }, into));
        n.layoutMode = "GRID"; n.layoutSizingHorizontal = "FIXED"; n.layoutSizingVertical = "FIXED";
        grids.add(n);
        for (let j = 0; j < 3; j++) {
          const c = chance(0.5) ? aText(n) : box({}, n);
          if (c.type === "FRAME") free(box({ size: [int(5, 40), int(5, 40)] }, c));
          Object.assign(w.raw(c), { gridRowAnchorIndex: j >> 1, gridColumnAnchorIndex: j & 1 });
          if (c.type === "FRAME" && chance(0.5)) c.layoutSizingVertical = "FILL";
          if (c.type === "FRAME" && chance(0.4)) c.layoutSizingHorizontal = "FILL";
        }
      } else if (kind === "GROUP") {
        const b = box({ x: int(0, 150), y: int(0, 150) }); b.constraints = holds();
        n = add(w.layer("GROUP", "G" + ++k, {}, into, [b]));
        if (chance(0.75)) build(n, 0);
      } else if (kind === "BOOL") {
        const shapes = Array.from({ length: int(1, 3) }, () => add(w.layer("VECTOR", "V" + ++k, { size: [int(5, 60), int(5, 60)], x: int(0, 90), y: int(0, 90), constraints: holds() })));
        n = add(w.layer("BOOLEAN_OPERATION", "U" + ++k, {}, into, shapes));
      } else {
        n = add(instance(pick([first, second, variants[0] as FakeNode]), into));
        if (chance(0.4)) { // a text in it, by the id Figma gives it there
          const t = aText(w.screen), f = w.raw(t);
          w.screen.children = kids(w.screen).filter((x) => x !== t);
          delete w.scene.nodes[id(t)];
          f.id = `I${id(n)};9:${++k}`; w.scene.nodes[id(t)] = t;
          f.parent = n; w.raw(n).children = [t];
          t.constraints = { horizontal: pick(["MIN", "MAX", "CENTER"]), vertical: "MIN" }; // stretched, Figma works its size out from the component again, which the fake cannot
          inInstance.add(t);
          // Figma gives it its place, from its component's and how much larger its words are: nothing sets it.
          const at = { x: num(f.x), y: num(f.y), width: num(f.width), height: num(f.height) };
          const share = { x: f.textAlignHorizontal === "RIGHT" ? 1 : f.textAlignHorizontal === "CENTER" ? 0.5 : 0, y: f.textAlignVertical === "BOTTOM" ? 1 : f.textAlignVertical === "CENTER" ? 0.5 : 0 };
          for (const [axis, side] of [["x", "width"], ["y", "height"]] as const) Object.defineProperty(f, axis, { enumerable: true, configurable: true, get: () => at[axis] - share[axis] * (num(f[side]) - at[side]), set: () => {} });
        }
      }
      const group = n.type === "GROUP" || n.type === "BOOLEAN_OPERATION";
      if (!flow) free(n);
      else if (chance(0.35) && !group) { n.layoutPositioning = "ABSOLUTE"; free(n); }
      else if (n.type === "FRAME" && chance(0.5)) n[pick(["layoutSizingHorizontal", "layoutSizingVertical"])] = "FILL";
    }
  };
  if (chance(0.4)) { w.screen.layoutMode = pick(ROWS); if (chance(0.5)) { w.screen.layoutSizingHorizontal = "FIXED"; w.screen.layoutSizingVertical = "FIXED"; (w.screen.resize as Resize)(400, 400); } }
  add(w.screen);
  build(w.screen, 3);
  rig.watch(w.pages.current);

  // A tree sent once already, to be sent again otherwise.
  const flex = chance(0.6);
  const leaf = (name: string): Set_ => ({ name, handle: name, ...(chance(0.5) ? { text: pick(WORDS), autoResize: pick(["height", "width_and_height"]), font: { valign: pick(["center", "bottom"]), align: pick(["left", "center", "right"]), size: int(8, 20) } } : {}),
    ...(!flex ? { x: int(0, 200), y: int(0, 200) } : chance(0.3) ? { absolute: true, x: int(0, 200), y: int(0, 200) } : {}), box: { w: int(20, 120), h: int(10, 60) } });
  const names = ["A", "B", "C", "D"].slice(0, int(1, 4)), sent = names.map(leaf);
  const card = (children: Set_[], more: Set_ = {}): Op => ({ op: "createTree", tree: { key: "card", name: "Card", box: { w: 300, h: 300 }, ...(flex ? { layout: { display: "flex", flexDirection: "column", gap: 8 } } : {}), ...more, children } });
  const keyed = chance(0.4) && !preview && (await w.api.applyWrites([card(sent)] as WriteOp[])).ok;
  const again = (): Op => {
    const next = sent.filter(() => chance(0.8)).map((c) => (chance(0.5) ? { ...leaf(String(c.name)), ...(c.text === undefined ? { text: undefined, autoResize: undefined, font: undefined } : { text: pick(WORDS), autoResize: c.autoResize, font: pick([c.font, { size: 30, valign: "bottom" }]) }) } : c));
    if (chance(0.4)) next.splice(int(0, next.length), 0, leaf("New"));
    if (chance(0.3)) next.reverse();
    return card(JSON.parse(JSON.stringify(next)) as Set_[], chance(0.4) ? { box: { w: int(100, 400), h: int(100, 400) } } : flex && chance(0.3) ? { layout: { display: "flex", flexDirection: "row", gap: int(0, 20) } } : {});
  };

  // What Figma lets a file hold and changes by itself: layers that grow or stretch while they hug or follow their words, groups
  // too, and layers in an instance held at the edges of its component.
  if (!PLAIN.includes(seed)) {
    const odd = random(seed + 49979687);
    for (const f of w.alive()) if (ROWS.includes(f.layoutMode) && f.type === "FRAME") for (const c of kids(f)) if (c.layoutPositioning !== "ABSOLUTE") { if (odd.chance(0.15)) c.layoutGrow = 1; if (odd.chance(0.15)) c.layoutAlign = "STRETCH"; }
    for (const i of all.filter((n) => n.type === "INSTANCE")) if (odd.chance(0.5)) {
      const main = w.raw(i).mainComponent as FakeNode, wide = num(main.width), high = num(main.height), at = [odd.int(0, 40), odd.int(0, 10)] as const;
      w.inInstance(w.layer("FRAME", "K" + ++k, { size: [Math.max(1, wide - at[0] - odd.int(0, 30)), Math.max(1, high - at[1] - odd.int(0, 10))], x: at[0], y: at[1], constraints: { horizontal: odd.pick(HOLDS), vertical: odd.pick(HOLDS) }, ...(main.layoutMode === "NONE" ? {} : { layoutPositioning: "ABSOLUTE" }) }), i, main);
    }
  }
  // …and ones that still say so, as their auto-layout is just as long as what is in it: for the designer (follows), or the batch
  // (looks), to change that.
  const looks = !PLAIN.includes(seed) && !ODD.includes(seed) && !ODD_HAND.includes(seed);
  if ((hand || looks) && !PLAIN.includes(seed)) for (const f of w.alive()) if (ROWS.includes(f.layoutMode) && f.type === "FRAME" && f.layoutWrap !== "WRAP") {
    const grown = kids(f).filter((c) => c.layoutGrow === 1 && c.layoutPositioning !== "ABSOLUTE"), c = grown[0], tall = f.layoutMode === "VERTICAL", side = tall ? "layoutSizingVertical" : "layoutSizingHorizontal";
    if (!c || grown.length > 1 || !(c.type === "TEXT" ? tall : ROWS.includes(c.layoutMode) && c.type === "FRAME")) continue;
    c.layoutGrow = 0;
    if (c.type === "TEXT") c.textAutoResize = "HEIGHT"; else c[side] = "HUG";
    f[side] = "HUG"; f[side] = "FIXED";
    c.layoutGrow = 1;
  }
  // How long a frame that hugs is while a layer in it fills is as it once was: after an edit in it, that is anyone's guess.
  if (hand) for (const f of w.alive()) for (const [side, way] of [["layoutSizingHorizontal", "HORIZONTAL"], ["layoutSizingVertical", "VERTICAL"]] as const) {
    const how = f.layoutMode === way ? ["layoutGrow", 1, 0] as const : ["layoutAlign", "STRETCH", "INHERIT"] as const, group = (c: FakeNode): boolean => c.type === "GROUP" || c.type === "BOOLEAN_OPERATION";
    const fill = kids(f).filter((c) => (group(c) ? c[how[0]] === how[1] : c[side] === "FILL"));
    if (f[side] === "HUG" && fill.length && (f.layoutMode === way || fill.length === kids(f).filter((c) => c.layoutPositioning !== "ABSOLUTE").length)) for (const c of fill) if (group(c)) c[how[0]] = how[2]; else c[side] = "FIXED";
    const holds = f.constraints, axis = way === "HORIZONTAL" ? "horizontal" : "vertical"; // …and so is one that hugs and is stretched
    if (f[side] === "HUG" && isNode(holds) && (holds[axis] === "STRETCH" || holds[axis] === "SCALE")) f.constraints = { ...holds, [axis]: "MIN" };
  }
  // …and texts in an instance, or in a frame, a group, an auto-layout or an instance in it, held, aligned and sized in every way.
  if (looks && !LOOKS.includes(seed)) {
    const deep = random(seed + 122949829);
    for (const i of all.filter((n) => n.type === "INSTANCE")) if (deep.chance(0.5)) {
      const main = w.raw(i).mainComponent as FakeNode, held = (): Set_ => ({ horizontal: deep.pick(HOLDS), vertical: deep.pick(HOLDS) }), within = deep.pick(["", "", "FRAME", "INSTANCE", "GROUP", "COLUMN"]);
      const words: Set_ = { auto: deep.pick(["HEIGHT", "HEIGHT", "WIDTH_AND_HEIGHT", "NONE", "TRUNCATE"]), textAlignHorizontal: deep.pick(H), textAlignVertical: deep.pick(V), size: [deep.int(20, 80), deep.int(12, 40)], x: deep.int(0, 20), y: deep.int(0, 20), characters: deep.pick(WORDS) }, hold = held();
      const frame: Set_ = { size: [deep.int(20, 90), deep.int(12, 50)], x: deep.int(0, 20), y: deep.int(0, 10), constraints: held() }, fixed = deep.chance(0.7), grows = deep.chance(0.5), names = ["D" + ++k, "D" + ++k] as const;
      const make = (): FakeNode[] => {
        const t = text(w, w.screen, words, names[0]);
        if (!within) { t.constraints = hold; return [t]; }
        const n = within === "GROUP" ? w.layer("GROUP", names[1], {}, null, [t]) : w.layer(within === "INSTANCE" ? "INSTANCE" : "FRAME", names[1], frame, null, [t]);
        t.constraints = hold; // held once its frame is as large as it is
        if (within === "COLUMN") { const { width, height } = n; n.layoutMode = "VERTICAL"; n.layoutSizingHorizontal = "FIXED"; if (fixed) n.layoutSizingVertical = "FIXED"; (n.resize as Resize)(width, height); t.layoutAlign = "STRETCH"; if (grows) t.layoutGrow = 1; }
        t.characters = t.characters; n.visible = true; // laid out, as Figma has it before an instance is made of it
        return [n, t];
      };
      const its = make(), n = its[0] as FakeNode, theirs = make(), part = w.layer("COMPONENT", "Part" + k, { size: [num(main.width), num(main.height)], x: 5000 }, w.pages.current); // the layers of its component, by the ids Figma gives them there
      (part.appendChild as (n: FakeNode) => void)(theirs[0] as FakeNode);
      if (main.layoutMode !== "NONE") w.raw(n).layoutPositioning = "ABSOLUTE";
      w.inInstance(n, i, main);
      for (const [j, x] of its.entries()) { const m = theirs[j] as FakeNode; delete w.scene.nodes[id(m)]; w.raw(m).id = id(x).replace(/^.*;/, ""); w.scene.nodes[id(m)] = m; }
    }
  }
  rig.variables();
  for (const t of styled()) t.fontSize = points;
  const layOut = (n: FakeNode): void => { for (const c of kids(n)) layOut(c); if (w.made.includes(n)) { if (n.type === "TEXT") n.characters = n.characters; n.visible = n.visible !== false; } };
  let stable = false;
  for (let i = 0; i < 12 && !stable; i++) { const was = stateOf(w, w.figma.root.children); layOut(w.pages.current); stable = !diff(was, stateOf(w, w.figma.root.children)).length; }
  if (!stable) { (style.remove as () => void)(); return null; }

  const texts = all.filter((n) => n.type === "TEXT"), sizable = all.filter((n) => !inInstance.has(n)), boxes = all.filter((n) => n.type === "FRAME"), copies = all.filter((n) => n.type === "INSTANCE");
  const frames = boxes.filter((n) => !grids.has(n) && !grids.has(n.parent as FakeNode));
  const within = (n: FakeNode, p: FakeNode): boolean => { for (let a: unknown = p; isNode(a); a = a.parent) if (a === n) return true; return false; };
  const ops: Op[] = [], moved = new Set<FakeNode>(), homes = new Map(all.map((n) => [n, n.parent]));
  let resent = false;
  const patch = (n: FakeNode, s: Set_): Op => ({ op: "patch", nodeId: id(n), set: s });
  const kinds: ReadonlyArray<() => Op | null> = [
    () => patch(pick(texts), { text: pick(WORDS) }), () => ({ op: "setText", nodeId: id(pick(texts)), text: pick(WORDS) }),
    () => patch(pick(texts), { styles: { text: pick(["Heading/H1", "Type/Odd"]) }, ...(chance(0.4) ? { text: pick(WORDS) } : {}) }),
    () => patch(pick(texts), { autoResize: pick(["none", "height", "width_and_height", "truncate"]), ...(chance(0.4) ? { text: pick(WORDS) } : {}) }),
    ...[0, 1].map(() => () => patch(pick(sizable), { box: pick([{ w: int(1, 300), h: int(1, 300) }, { w: int(1, 300) }, { h: int(1, 300) }]) })),
    ...[0, 1].map(() => () => { const n = pick(frames); return patch(n, { layout: n.layoutMode !== "NONE" && chance(0.3) ? { mode: "absolute" } : { display: "flex", flexDirection: pick(["row", "column"]), gap: int(0, 20), ...(chance(0.4) ? { alignItems: "center", padding: [1, 2, 3, 4] } : {}) } }); }),
    () => patch(pick(frames), { layout: { display: "flex", flexDirection: "row", flexWrap: pick(["wrap", "nowrap"]) } }),
    () => { const n = pick(all); return n === w.screen ? null : patch(n, { hidden: true }); },
    () => patch(pick(boxes), { opacity: 0.5, name: "Else" }),
    () => { const n = pick(frames), into = n.parent as FakeNode, s = pick(["widthMode", "heightMode"] as const); return ROWS.includes(into.layoutMode) && n.layoutPositioning !== "ABSOLUTE" ? patch(n, { [s]: "fill" }) : null; },
    ...[0, 1].map(() => () => {
      const n = pick(sizable.filter((x) => x !== w.screen && x.type !== "COMPONENT" && !moved.has(x) && !grids.has(x.parent as FakeNode) && !mains.some((m) => within(m, x)))), to = pick(frames);
      if (!n || within(n, to) || (homes.get(n) === to && n.parent !== to)) return null;
      moved.add(n);
      return { op: "move", nodeId: id(n), parentId: id(to), ...(chance(0.5) ? { index: int(0, kids(to).length - (n.parent === to ? 1 : 0)) } : {}) };
    }),
    () => ({ op: "createFrame", parentId: id(pick(frames)), name: "New", width: int(5, 200), height: int(5, 200) }), () => ({ op: "createText", parentId: id(pick(frames)), text: "new words" }),
    () => ({ op: "setVariable", variable: "VariableID:9:" + int(0, 2), values: { [pick(["Roomy", "Tight"])]: int(2, 40) } }),
    () => ({ op: "setVariableMode", nodeId: id(pick([...frames, w.pages.current])), collection: "Density", mode: "Tight" }),
    () => { const n = pick(frames); return patch(n, { tokens: { [pick(n.layoutMode === "NONE" ? SIDES : ["itemSpacing", "paddingLeft", ...SIDES])]: pick(["size/a", "size/b"]) } }); },
    () => ({ op: "setStyle", style: String(style.id), set: { size: int(5, 40) } }),
    () => { if (!keyed || resent) return null; resent = true; return again(); },
    () => { const n = copies.find((x) => w.raw(x).mainComponent === variants[0]); return n ? patch(n, { props: { Size: "M" } }) : null; },
  ];
  for (let left = int(1, 7), tries = 0; left > 0 && tries < 60; tries++) { const op = pick(kinds)(); if (op) { ops.push(op); left--; } }

  // In half of them a text or a row that fills is given other words, another look or another way of sizing too.
  const more = random(seed + 86028121), filling = !looks || more.chance(0.5) ? [] : sizable.filter((n) => { const p = parentOf(n); return !!p && ROWS.includes(p.layoutMode) && n.layoutPositioning !== "ABSOLUTE" && (n.type === "TEXT" || (n.type === "FRAME" && ROWS.includes(n.layoutMode))) && (n.layoutSizingHorizontal === "FILL" || n.layoutSizingVertical === "FILL"); });
  if (filling.length) for (let i = more.int(1, 4); i > 0; i--) {
    const n = more.pick(filling), p = parentOf(n) as FakeNode, sides = { w: num(n.width), h: num(n.height) }, words = kids(n).filter((c) => c.type === "TEXT"), other = (): Set_ => ({ text: more.pick(WORDS) }), look = (): Set_ => ({ styles: { text: more.pick(["Heading/H1", "Type/Odd"]) } });
    const parts = (): Set_ => ({ runs: [{ text: "four words are " }, more.pick([{ text: "bold", font: { weight: "Bold", size: 40 } }, { text: "styled", textStyle: "Heading/H1" }])] });
    const sizedBy = (): Set_ => ({ [more.pick(["widthMode", "heightMode"])]: more.pick(["fill", "hug", "fixed"]) }), around = (): Op => patch(p, { box: more.pick([{ h: more.int(1, 300) }, { w: more.int(1, 300) }]) });
    const op = n.type === "TEXT" ? more.pick([() => patch(n, other()), () => patch(n, look()), () => patch(n, { ...look(), ...other() }), () => patch(n, parts()), () => patch(n, { autoResize: more.pick(["none", "height", "width_and_height", "truncate"]) }), () => patch(n, { ...other(), autoResize: more.pick(["none", "height"]) }), () => patch(n, sizedBy()), () => patch(n, { box: more.pick([{ w: sides.w }, { h: sides.h }]) }), around])()
      : more.pick([() => patch(n, sizedBy()), () => patch(n, { box: sides }), () => patch(n, { layout: { display: "flex", flexDirection: more.pick(["row", "column"]) } }), () => patch(n, { layout: { mode: "absolute" } }), () => patch(n, { layout: { gap: more.int(0, 30) } }), () => (words.length ? patch(more.pick(words), more.pick([other, look, parts])()) : around()), around])();
    ops.splice(more.int(0, ops.length), 0, op);
  }

  // Layers swapped for an instance are a batch of their own, whose last one fails: Figma refuses the opacity it had.
  const swaps = sizable.filter((n) => n !== w.screen && n.type === "FRAME" && !kids(n).length && !grids.has(n.parent as FakeNode) && !mains.some((m) => within(m, n)));
  if (swaps.length && chance(0.08) && !preview) {
    const last = pick(swaps), others = swaps.filter((n) => n !== last).slice(0, int(0, 3));
    last.opacity = 0.13;
    ops.splice(0, ops.length, ...[...others, last].map((n) => ({ op: "replaceWithInstance", nodeId: id(n), component: id(first) })));
    w.trap.add("opacity=0.13");
  }

  const edits: Edit[][] = ops.map(() => []);
  if (hand && !w.trap.has("opacity=0.13")) designer(w, seed, ops, edits, all.filter((n) => !inInstance.has(n) && n !== w.screen && !grids.has(n.parent as FakeNode) && !grids.has(n)));
  const used = keep ? ops.filter((_o, i) => keep.includes(i)) : ops;
  const show = (n: FakeNode, d: number): string => "\n" + " ".repeat(8 + d) + ["name", "type", "id", "layoutMode", "layoutWrap", "layoutPositioning", "x", "y", "width", "height", "layoutSizingHorizontal", "layoutSizingVertical", "layoutGrow", "layoutAlign", "primaryAxisSizingMode", "counterAxisSizingMode", "textAutoResize", "textAlignHorizontal", "textAlignVertical", "constraints", "boundVariables"].map((f) => (n[f] === undefined ? "" : isNode(n[f]) ? JSON.stringify(n[f]) : String(n[f]))).join(" ") + kids(n).map((c) => show(c, d + 1)).join("");
  const tree = show(w.pages.current, 0);
  return { w, used, edits: keep ? edits.filter((_e, i) => keep.includes(i)) : edits, tree, settle: () => { layOut(w.pages.current); }, done: () => { (style.remove as () => void)(); } };
}

const parentOf = (n: FakeNode): FakeNode | null => (isNode(n.parent) ? n.parent : null);
const free = (n: FakeNode): boolean => { let top = n; for (let p = parentOf(n); p && (p.type === "GROUP" || p.type === "BOOLEAN_OPERATION"); p = parentOf(p)) top = p; const p = parentOf(top); return !p || !("layoutMode" in p) || p.layoutMode === "NONE" || top.layoutPositioning === "ABSOLUTE"; };
/** What the designer does while the batch waits: ops that only wait are put among `ops`, and each has its own in `edits`. */
function designer(w: Scene, seed: number, ops: Op[], edits: Edit[][], some: readonly FakeNode[]): void {
  // An instance the batch has at another size then does not follow its component: whether it would have, nobody can say.
  const inMain = (n: FakeNode): boolean => { for (let p: FakeNode | null = n; p; p = parentOf(p)) if (p.type === "COMPONENT") return true; return false; };
  const outside = ops.some((o) => { const n = w.alive().find((x) => id(x) === (o.nodeId ?? o.parentId)); return !n || !inMain(n) || o.op === "move"; }), layers = outside ? some.filter((n) => !inMain(n)) : some;
  if (!layers.length) return;
  const { chance, int, pick } = random(seed + 7919), named = layers.filter((n) => ops.some((o) => o.nodeId === id(n)));
  const aside = w.layer("FRAME", "Aside", { x: 5000, size: [400, 400] });
  const filled = named.filter((n) => n.type !== "GROUP" && n.type !== "BOOLEAN_OPERATION");
  if (chance(0.5) && filled.length) ops.push({ op: "patch", nodeId: id(pick(filled)), set: { fills: [{ type: "solid", color: "#ff0000" }] } });
  const hugs = (n: FakeNode): boolean => { for (let p = parentOf(n); p && p.type !== "PAGE"; p = parentOf(p)) if (p.layoutSizingHorizontal === "HUG" || p.layoutSizingVertical === "HUG") return true; return false; };
  const scaled = (n: FakeNode): boolean => { let top = n; for (let p = parentOf(n); p && (p.type === "GROUP" || p.type === "BOOLEAN_OPERATION"); p = parentOf(p)) top = p; return top !== n && (top.layoutGrow === 1 || top.layoutAlign === "STRETCH"); };
  const shaped: Array<readonly [string, string]> = [], sizedOnes = new Set<string>();
  const texts = new Map<string, string>();
  const one = (alone: boolean): Edit | null => { const e = any(alone); if (!e) return null; const n = layers.find((x) => id(x) === e.on); if (n?.type !== "TEXT" || e.part === "order" || e.part === "colour") return e; const had = texts.get(e.on); texts.set(e.on, had ?? e.part); return (had ?? e.part) === e.part ? e : null; };
  // One text is only dragged, only typed in or only sized: where a dragged one then grows to depends on its words at the time.
  const any = (alone: boolean): Edit | null => {
    const n = pick(named.length && chance(0.6) ? named : layers), home = parentOf(n), group = n.type === "GROUP" || n.type === "BOOLEAN_OPERATION", resizing = n.textAutoResize, on = id(n);
    const at = [int(0, 300), int(0, 300)] as const, size = [int(5, 200), int(5, 200)] as const, words = pick(["typed", "a", "typed by hand, and long"]), last = chance(0.5);
    const chain = (x: FakeNode): string => { let s = ""; for (let p = parentOf(x); p; p = parentOf(p)) s += " " + id(p); return s; }, there = chain(n);
    const kind = pick(["place", "place", "size", "size", "words", "words", "order", "colour"] as const);
    // In a frame that hugs, where a layer is depends on what else they did.
    if ((kind === "place" || (kind === "size" && free(n))) && !alone && hugs(n)) return null;
    // …and where a layer they moved or sized ends once they size its frame too, on how large the batch had that then.
    if (kind === "size" && scaled(n)) return null; // as large as they made it when the group was, whose other layers then are scaled by that
    if (kind === "place" || kind === "size") {
      if (shaped.some(([x, was]) => x !== on && ((kind === "size" && ` ${was} `.includes(` ${on} `)) || ((sizedOnes.has(x)) && ` ${there} `.includes(` ${x} `))))) return null;
      shaped.push([on, there]);
      if (kind === "size") sizedOnes.add(on);
    }
    if (kind === "place" && !group) return { on, part: kind, to: at, make: (x) => { if (!free(x) || chain(x) !== there) return false; x.x = at[0]; x.y = at[1]; return true; } };
    if (kind === "size" && !group) return { on, part: kind, to: size, make: (x) => { const auto = x.textAutoResize; if ((auto !== resizing && !(resizing === "TRUNCATE" && auto === "NONE")) || auto === "WIDTH_AND_HEIGHT") return false; if (auto === "HEIGHT") { w.sizeAlone(x, size[0], num(x.height)); x.textAutoResize = auto; } else { (x.resize as Resize)(...size); if (auto) x.textAutoResize = auto; } return true; } };
    if (kind === "words" && n.type === "TEXT") return { on, part: kind, to: words, make: (x) => { x.characters = words; return true; } };
    if (kind === "order" && home && kids(home).length > 1) return { on, part: kind, to: last, make: (x) => { const p = parentOf(x) as FakeNode; if (p.id !== home.id) return false; (p.insertChild as (i: number, n: FakeNode) => void)(last ? kids(p).length : 0, x); return true; } };
    if (kind === "colour" && !group) return { on, part: kind, to: at, make: (x) => { x.fills = [{ type: "SOLID", color: { r: 0, g: at[0] / 300, b: 1 } }]; return true; } };
    return null;
  };
  const waits = int(1, 3);
  for (let i = waits; i > 0; i--) {
    const t = text(w, aside, {}, "Wait"), where = int(0, ops.length), list: Edit[] = [], many = int(1, 2);
    for (let k = many, tries = 0; k > 0 && tries < 20; tries++) { const e = one(many === 1 && waits === 1); if (e) { list.push(e); k--; } }
    ops.splice(where, 0, { op: "patch", nodeId: id(t), set: { styles: { text: "Heading/H1" } } });
    edits.splice(where, 0, list);
  }
  while (edits.length < ops.length) edits.push([]);
  // One in three also has a text no longer follow its words, or a frame no longer hug, that fills its auto-layout: as large as before.
  const third = random(seed + 32452843), follows = (n: FakeNode): readonly [string, string] | null => {
    const p = parentOf(n);
    if (!p || !ROWS.includes(p.layoutMode) || n.layoutPositioning === "ABSOLUTE" || (n.layoutSizingHorizontal !== "FILL" && n.layoutSizingVertical !== "FILL")) return null;
    if (n.type === "TEXT") return n.textAutoResize === "HEIGHT" && n.layoutSizingVertical === "FILL" ? ["textAutoResize", "NONE"] : null;
    return ["primaryAxisSizingMode", "counterAxisSizingMode"].map((k, i) => [k, (n.layoutMode === "VERTICAL") === (i === 0) ? n.layoutSizingVertical : n.layoutSizingHorizontal] as const).filter(([k, by]) => ROWS.includes(n.layoutMode) && n[k] === "AUTO" && by === "FILL").map(([k]) => [k, "FIXED"] as const)[0] ?? null;
  };
  const fit = PLAIN.includes(seed) ? [] : layers.filter((n) => follows(n) && !edits.flat().some((e) => e.on === id(n)));
  if (fit.length && third.chance(2 / 3)) {
    const n = third.pick(fit), set = follows(n) as readonly [string, string], some = edits.filter((_l, i) => (ops[i]?.set as Set_ | undefined)?.styles !== undefined && w.alive().some((x) => id(x) === ops[i]?.nodeId && x.name === "Wait"));
    // Its size is another by then: Figma took it off itself, and it is not theirs.
    third.pick(some).push({ on: id(n), part: "sizing", to: set, make: (x) => { if (follows(x)?.[0] !== set[0]) return false; x[set[0]] = set[1]; return true; } });
  }
  // One in three puts a layer in another frame, or in a group: nothing else, or beside what they do to other layers.
  const other = random(seed + 15485863), inIt = (n: FakeNode, p: FakeNode): boolean => { for (let a: FakeNode | null = p; a; a = parentOf(a)) if (a === n) return true; return false; };
  if (!other.chance(1 / 3)) return;
  const only = other.chance(0.5), at = [other.int(0, 300), other.int(0, 300)] as const, waiting = edits.flatMap((l, i) => (l.length ? [i] : [])), outer = layers.filter((n) => !inMain(n)), those = outer.filter((n) => named.includes(n));
  if (!outer.length || !waiting.length) return;
  const n = other.pick(those.length && other.chance(0.7) ? those : outer), home = parentOf(n), group = other.chance(0.3), to = other.pick([w.screen, ...outer].filter((f) => f.type === "FRAME" && f !== home && !inIt(n, f)));
  if (!home || (!group && !to)) return;
  if (!only && (edits.flat().some((e) => { const x = layers.find((l) => id(l) === e.on); return !!x && (inIt(x, n) || inIt(n, x) || (!group && inIt(x, to))); }) || hugs(n) || (!group && (hugs(to) || to.layoutSizingHorizontal === "HUG" || to.layoutSizingVertical === "HUG")))) return;
  const beside = group && free(n) ? kids(home).filter((c) => c !== n && layers.includes(c) && free(c))[0] : undefined;
  const list = edits[other.pick(waiting)] as Edit[], dropped = new Set<boolean>();
  if (only) for (const l of edits) l.length = 0;
  list.push({ on: id(n), part: "home", to: [group ? "a group" : id(to), n.type], make: (x, there) => {
    const p = parentOf(x);
    if (!p) return false;
    if (group) {
      if (p.id !== home.id) return false;
      const others = beside ? kids(p).filter((c) => c.id === beside.id) : [], under = kids(p).slice(0, kids(p).indexOf(x)).filter((c) => !others.includes(c)).at(-1);
      if (beside && !others.length) return false;
      if (kids(p).length === others.length + 1 && p.type !== "FRAME") return false; // a group would go with the last of its layers
      if (beside) dropped.add(free(x)); // …and two that it has in a row for now are not beside each other as they were
      const g = there.layer("GROUP", "Grouped", {}, null, []), f = there.raw(g);
      delete there.scene.nodes[id(g)];
      f.id = "by:1"; there.scene.nodes["by:1"] = g;
      if (x.layoutPositioning === "ABSOLUTE") f.layoutPositioning = "ABSOLUTE";
      // All at once, as Figma does: nothing is laid out while a layer is out of its old parent and not in the group yet.
      const members = kids(p).filter((c) => c === x || others.includes(c)), rest = kids(p).filter((c) => !members.includes(c));
      for (const c of members) there.raw(c).parent = g;
      Object.assign(f, { parent: p, children: members });
      there.raw(p).children = rest.toSpliced(under ? rest.indexOf(under) + 1 : 0, 0, g);
      g.visible = true;
      return dropped.size < 2;
    }
    const f = there.alive().find((c) => c.id === to.id);
    if (!f || f === p || inIt(x, f)) return false;
    (f.appendChild as (n: FakeNode) => void)(x);
    // Dropped in a frame the batch has with an auto-layout, or without one, for now: where it is then in the other, nobody can say.
    dropped.add(free(x));
    // A group is where its layers are.
    const by = [at[0] - num(x.x), at[1] - num(x.y)] as const, put = (c: FakeNode): void => { if (c.type === "GROUP" || c.type === "BOOLEAN_OPERATION") kids(c).forEach(put); else { c.x = num(c.x) + by[0]; c.y = num(c.y) + by[1]; } };
    if (free(x)) put(x);
    return dropped.size === 1;
  } });
}
/** `ops` previewed, `edit` done while it shows, and put back. What the card, or the reply it ended with, says. */
async function previewed(w: Scene, ops: readonly Op[], edit: () => void): Promise<WriteResult> {
  let over: WriteResult | null = null;
  let from = 0;
  const now = (): unknown => [...w.posted.slice(from)].reverse().find((m) => m.type === "review-state")?.state, settled = (): boolean => { const s = now(); return s !== undefined && s !== "busy"; };
  const until = async (is: () => boolean): Promise<void> => { for (let i = 0; i < 2000 && !over && !is(); i++) await new Promise((r) => setTimeout(r, 0)); };
  const press = async (action: string): Promise<void> => { from = w.posted.length; await w.send({ type: "review-answer", id: [...w.posted].reverse().find((m) => m.type === "review")?.id, action }); };
  const reply = w.api.applyWrites([...ops] as WriteOp[]).then((r) => { over = r; return r; });
  await until(() => w.posted.some((m) => m.type === "review"));
  await press("preview");
  await until(settled);
  // One that only changes looks, or that cannot be shown, is not previewed.
  if (now() === "previewing") { edit(); await press("put-back"); await until(settled); }
  if (!over) await press("reject");
  await until(() => false);
  if (!over) throw new Error("the card never ended: " + JSON.stringify(w.posted.slice(-3)).slice(0, 300));
  return reply;
}
/** The batch of `seed` run, with its last op failing, and what it left. */
async function run(seed: number, keep: readonly number[] | null = null, hand = false): Promise<Run | null> {
  const made = await make(seed, keep, hand);
  if (!made) return null;
  const { w, used, tree } = made, did: Edit[] = [], known = new Set(w.alive()); // the layers the batch makes go again
  let afresh = false;
  const nodeOf = (x: Scene, on: string): FakeNode | undefined => x.alive().find((n) => id(n) === on);
  // What is as they want it already, as the batch left it so, they do not touch.
  const idle = (e: Edit, n: FakeNode): boolean => (e.part === "words" ? n.characters === e.to : e.part === "size" || e.part === "place" ? (e.to as number[]).some((v, i) => Math.abs(num(n[(e.part === "size" ? SIDES : ["x", "y"] as const)[i] as string]) - v) < 0.01) : e.part === "order" ? kids(n.parent as FakeNode).filter((c) => known.has(c)).at(e.to === true ? -1 : 0) === n : false);
  const doing = (e: Edit): void => { const n = nodeOf(w, e.on); if (n && !idle(e, n) && e.make(n, w)) did.push(e); };
  const preview = hand && seed % PREVIEWS === 0;
  if (!preview) used.forEach((o, i) => {
    const list = made.edits[i], t = list?.length ? nodeOf(w, String(o.nodeId)) : undefined;
    if (!t || !list) return;
    const f = w.raw(t), was = f.setTextStyleIdAsync as (x: string) => Promise<void>;
    let waited = false;
    f.setTextStyleIdAsync = async (x: string) => {
      await was(x);
      // A write that waited for the designer starts again from what it finds when they change what its card showed.
      if (waited) { if (x !== "") afresh = true; return; }
      waited = true;
      list.forEach(doing);
    };
  });
  const whole = w.trap.has("opacity=0.13"), out = preview ? { r: await previewed(w, used, () => { made.edits.flat().forEach(doing); }), off: [] } : await failed(w, used, whole ? [] : [w.bad]);
  if (hand) made.settle();
  made.done();
  let off = out.off;
  const theirs = new Set<string>();
  if (did.length) {
    const twin = await make(seed, keep, hand);
    if (!twin) return null;
    const before = stateOf(twin.w, twin.w.figma.root.children);
    // One mirrored on the way stays so, whoever made its frame too small, and what is in it is where that left it.
    const turned = new Set<string>(), look = (x: Scene): void => { for (const n of x.alive()) { const m = x.raw(n).relativeTransform; if (Array.isArray(m) && /^\[\[-1|,-1,/.test(JSON.stringify(m))) turned.add(id(n)); } };
    const all = did.every((e) => { const n = nodeOf(twin.w, e.on), made0 = !!n && e.make(n, twin.w); look(twin.w); return made0; });
    look(w);
    twin.settle();
    twin.done();
    if (!all) return null;
    const want = stateOf(twin.w, twin.w.figma.root.children), have = stateOf(w, w.figma.root.children);
    for (const x of diff(before, want)) theirs.add(idIn(x));
    // One they put back to where it was is still their doing, and so is the order of the layers around it.
    for (const e of did) if (e.part === "home") { const all = (n: FakeNode): void => { theirs.add(id(n)); kids(n).forEach(all); }, n = nodeOf(w, e.on); if (n) all(n); }
    for (const e of did) if (e.part === "order") { theirs.add(e.on); const p = nodeOf(w, e.on)?.parent; if (isNode(p)) for (const n of [p, ...kids(p)]) theirs.add(id(n)); }
    off = diff(want, have).filter((x) => !rounded(x));
    // A text no longer follows its words once its frame is another size, unless the batch had stopped it already.
    const stopped = new Set(off.filter((x) => / textAutoResize: "NONE" -> "HEIGHT"$/.test(x)).map(idIn));
    for (const x of w.alive()) for (let p: FakeNode | null = x; p; p = parentOf(p)) if (turned.has(id(p))) stopped.add(id(x));
    for (const one of [...stopped]) for (let p = nodeOf(w, one); p && (p = parentOf(p) ?? undefined) && (p.type === "GROUP" || p.type === "BOOLEAN_OPERATION");) stopped.add(id(p));
    off = off.filter((x) => !stopped.has(idIn(x)));
    // One that fills, and that another edit of theirs made another size on the way, may say again that it hugs, as before the batch.
    off = off.filter((x) => !/ (?:primary|counter)AxisSizingMode: "FIXED" -> "AUTO"$/.test(x) || did.some((e) => e.part === "sizing" && e.on === idIn(x)));
    // Where a layer the batch moved belongs among ones they reordered can be anyone's guess: the order is then said to be theirs.
    const named = off.flatMap((x) => { const p = / place: (\S+)@\d+ -> \1@/.exec(x)?.[1]; return p !== undefined && String(out.r.error).includes(`(${p}) keeps its layer order`) ? [p] : []; });
    if (named.length) guessed.add(seed);
    // A move that is said not to be undone leaves the layers beside it one place off.
    if (/could not undo the move/.test(String(out.r.error))) off = off.filter((x) => !/ place: (\S+)@\d+ -> \1@/.test(x));
    off = off.filter((x) => { for (let n = nodeOf(w, idIn(x)) ?? null; n; n = parentOf(n)) if (named.includes(id(n))) return false; return true; }); // what is laid out in that order too
  }
  return { r: out.r, off, ops: used, tree, did, afresh, theirs, within: new Map(w.alive().map((n) => [id(n), isNode(n.parent) ? id(n.parent) : ""])), whole };
}

/** The seeds where only the order was other than theirs, and said. */
const guessed = new Set<number>();
/** What follows from an edit made while the batch had things elsewhere, to the pixel Figma rounds by. */
const rounded = (x: string): boolean => {
  const [a, b] = (/ (?:x|y|width|height|relativeTransform): (.*) -> (.*)$/.exec(x) ?? []).slice(1).map((v) => v.replace(/[[\]]/g, "").split(",").map(Number));
  return !!a && !!b && a.every((v, i) => Math.abs(Math.abs(v) - Math.abs(b[i] ?? NaN)) <= 1); // …mirrored or not
};
/** The layer a line of `diff` is about. */
const idIn = (x: string): string => / ((?:I)?[A-Za-z]*:?[\d:;]+n?[:\d;]*)/.exec(x)?.[1] ?? "?";
/** Whether `o` changes the same of its layer as the designer did. */
function touches(o: Op, part: Edit["part"]): boolean {
  const set = (isNode(o.set) ? o.set : {}) as Set_;
  return part === "words" ? o.op === "setText" || set.text !== undefined : part === "size" ? set.box !== undefined : part === "colour" ? set.fills !== undefined : false;
}
/** Whether `o` moves or sizes the layer itself. */
const moves = (o: Op): boolean => o.op === "move" || (isNode(o.set) && (o.set as Set_).box !== undefined);
/** What is wrong with a run: what is not back and not said, or said to be the designer's. */
function wrong({ r, off, within, did, afresh, theirs, ops }: Run): string[] {
  const error = r.error ?? "", out: string[] = [];
  // A frame that is said to have another size moves what is in it.
  const sentences = error.split("; ").filter((x) => !/ keeps .*changed since/.test(x));
  const said = (one: string): boolean => { for (let at: string | undefined = one; at; at = within.get(at)) if (sentences.some((x) => x.includes("(" + at + ")"))) return true; return false; };
  if (r.ok) out.push("the batch did not fail");
  const silent = off.filter((x) => !said(idIn(x)));
  if (silent.length) out.push("not back, nothing said: " + (process.env.PUTBACK_SHOW ? off : silent).slice(0, process.env.PUTBACK_SHOW ? 40 : 5).join(" | "));
  // …and what is said not to be back is not.
  for (const m of error.matchAll(/the ([a-z -]+) of '[^']*' \(([^)]*)\) could not (?:all )?be put back/g)) if (!off.some((x) => x.includes(" " + String(m[2]) + " "))) out.push("said not to be back, and is: " + m[0]);
  for (const m of error.matchAll(/'[^']*' \([^)]*\) keeps [^;]*changed since/g)) if (![...m[0].matchAll(/\(([^)]*)\)/g)].some((x) => theirs.has(String(x[1])))) out.push("called the designer's: " + m[0]);
  for (const e of did) if (e.part === "place" && error.includes("(" + e.on + ") has its old position")) out.push("a drag undone: " + e.on);
  if (!afresh && FAILED.test(error)) for (const e of did) if (ops.some((o) => o.nodeId === e.on && (e.part === "home" ? moves(o) && !/GROUP|BOOLEAN/.test(String((e.to as string[])[1])) : touches(o, e.part))) && !error.split("; ").some((x) => x.includes(" keeps ") && x.includes("(" + e.on + ")"))) out.push(`not named: the ${e.part} of ${e.on}`);
  return out;
}

/** Seeds further on that found a case of their own. */
const FOUND = [175, 277, 435, 870, 1332, 1355, 2593, 2738, 2769, 5950, 12874, 20433, 24336, 45849, 46280, 47028, 110182];

/** …and with a designer. */
const FOUND_HAND: readonly number[] = [9, 22, 37, 40, 57, 60, 75, 137, 143, 175, 487, 503, 1711, 1967, 2731, 3133, 3593, 3605, 3924, 4062, 4232, 4240, 4272, 4512, 5909, 6155, 6799, 7889, 8065, 8329, 11117, 12749, 13515, 19339];

/** The screens of these stay as they were when they were found. */
const PLAIN: readonly number[] = [...FOUND, ...FOUND_HAND];

/** …and ones found with those shapes. */
const ODD = [2000151, 2000248, 2000417, 2002937, 2005194, 2006789, 3000523, 3004269, 6100400, 6101322], ODD_HAND = [2300505, 2301249, 2302798, 3101222];
/** …and ones found by giving a text that fills another look. */
const LOOKS = [9001125, 9001302, 9001629];
/** …and by the texts in instances. */
const INNER = [9200084, 9200825, 9201050];
/** …and by a text whose size a variable gives, set in another style beside a frame that fills. */
const SHAKEN = [63000048];

/** Every one of `seeds`, and what is wrong with it. */
async function search(label: string, seeds: readonly number[], hand: boolean): Promise<void> {
  const bad: string[] = [];
  let ran = 0, refused = 0, said = 0, unstable = 0;
  for (const seed of seeds) {
    let one: Run | null;
    try { one = await run(seed, null, hand); } catch (e) { bad.push(`seed ${seed} threw: ${String((e as Error).stack ?? e).slice(0, 400)}`); continue; }
    if (!one) { unstable++; continue; }
    if (FAILED.test(one.r.error ?? "")) ran++; else refused++;
    if (process.env.PUTBACK_SAID && !FAILED.test(one.r.error ?? "")) console.log(`  seed ${seed} refused: ${one.r.error}`);
    let problems = wrong(one);
    if (!problems.length) { if (/could not|has its old/.test(one.r.error ?? "")) { said++; if (process.env.PUTBACK_SAID) console.log(`  seed ${seed}: ${one.r.error}${process.env.PUTBACK_SHOW ? "\n        ops " + JSON.stringify(one.ops) + "\n        by hand " + JSON.stringify(one.did) + "\n        off " + one.off.join(" | ") + one.tree : ""}`); } continue; }
    // The fewest ops that still go wrong.
    let keep = one.ops.map((_o, i) => i);
    for (const i of one.whole ? keep.slice(0, -1) : keep.slice()) {
      const fewer = keep.filter((x) => x !== i), again = fewer.length ? await run(seed, fewer, hand) : null;
      if (again && wrong(again).length) { keep = fewer; one = again; problems = wrong(again); }
    }
    bad.push(`seed ${seed}: ${problems.join("; ")}\n        ops ${JSON.stringify(one.ops)}${one.did.length ? "\n        by hand " + JSON.stringify(one.did) : ""}\n        ${one.r.error}${process.env.PUTBACK_SHOW ? one.tree : ""}`);
  }
  ok(`[PUTBACK-RANDOM] ${label}, ${seeds.length} seeds from ${seeds[0]}: ${ran} batches failed at their last op or were previewed, ${refused} were refused or failed earlier, ${unstable} skipped, ${said} said something of their own, ${seeds.filter((x) => guessed.has(x)).length} with an order said to be theirs; ${bad.length} not back${bad.length ? "\n      " + bad.slice(0, 20).join("\n      ") : ""}`, bad.length === 0 && ran > seeds.length / 2);
}
const from = process.env.PUTBACK_FROM, some = (count: number, found: readonly number[]): number[] => [...Array.from({ length: Number(process.env.PUTBACK_COUNT ?? count) }, (_x, i) => Number(from ?? 1) + i), ...(from === undefined ? found : [])];

export const cases: Case[] = [
  ...(process.env.PUTBACK_HAND ? [] : [{ name: "random screens and batches", run: () => search("nobody else", some(60, [...FOUND, ...ODD, ...LOOKS, ...INNER, ...SHAKEN]), false) }]),
  ...(from !== undefined && !process.env.PUTBACK_HAND ? [] : [{ name: "random screens and batches, and a designer who edits meanwhile", run: () => search("with a designer", some(20, [...FOUND_HAND, ...ODD_HAND]), true) }]),
];

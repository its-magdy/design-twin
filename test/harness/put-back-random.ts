// A failed batch leaves the design as it was (#527), on designs and batches nobody thought of: a random screen (frames,
// auto-layouts that wrap or not, grids, groups, boolean groups, instances, a keyed tree, texts that follow variables and
// styles) and one to seven random ops on it, then one that fails. Whatever is not as it was has to be named in the reply, and
// nothing may be called the designer's change, as nobody else touched the file.
//
// A seed always makes the same screen and ops. One that fails is printed with the fewest of its ops that still fail; run it
// again with `PUTBACK_FROM=<seed> PUTBACK_COUNT=1 bun test/harness.ts put-back-random` (PUTBACK_COUNT=5000 for a longer search).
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
const FAILED = /cannot set (cornerRadius to 13|opacity to 0\.13)/;

interface Run { r: WriteResult; off: string[]; ops: Op[]; tree: string; /** the layer each layer is in, by id */ within: Map<string, string>; /** its last op is the one that fails */ whole: boolean }
/** The screen and the batch of `seed` (only the ops `keep`), and what the batch left. Null: the fake lays the screen out
 *  differently each time it is asked, so nothing could be said of it. */
async function run(seed: number, keep: readonly number[] | null = null): Promise<Run | null> {
  const { chance, int, pick } = random(seed), w = await scene(), rig = live(w, chance(0.5));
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
  const keyed = chance(0.4) && (await w.api.applyWrites([card(sent)] as WriteOp[])).ok;
  const again = (): Op => {
    const next = sent.filter(() => chance(0.8)).map((c) => (chance(0.5) ? { ...leaf(String(c.name)), ...(c.text === undefined ? { text: undefined, autoResize: undefined, font: undefined } : { text: pick(WORDS), autoResize: c.autoResize, font: pick([c.font, { size: 30, valign: "bottom" }]) }) } : c));
    if (chance(0.4)) next.splice(int(0, next.length), 0, leaf("New"));
    if (chance(0.3)) next.reverse();
    return card(JSON.parse(JSON.stringify(next)) as Set_[], chance(0.4) ? { box: { w: int(100, 400), h: int(100, 400) } } : flex && chance(0.3) ? { layout: { display: "flex", flexDirection: "row", gap: int(0, 20) } } : {});
  };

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
  const make: ReadonlyArray<() => Op | null> = [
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
  for (let left = int(1, 7), tries = 0; left > 0 && tries < 60; tries++) { const op = pick(make)(); if (op) { ops.push(op); left--; } }

  // Layers swapped for an instance are a batch of their own, whose last one fails: Figma refuses the opacity it had.
  const swaps = sizable.filter((n) => n !== w.screen && n.type === "FRAME" && !kids(n).length && !grids.has(n.parent as FakeNode) && !mains.some((m) => within(m, n)));
  if (swaps.length && chance(0.08)) {
    const last = pick(swaps), others = swaps.filter((n) => n !== last).slice(0, int(0, 3));
    last.opacity = 0.13;
    ops.splice(0, ops.length, ...[...others, last].map((n) => ({ op: "replaceWithInstance", nodeId: id(n), component: id(first) })));
    w.trap.add("opacity=0.13");
  }

  const used = keep ? ops.filter((_o, i) => keep.includes(i)) : ops;
  const show = (n: FakeNode, d: number): string => "\n" + " ".repeat(8 + d) + ["name", "type", "id", "layoutMode", "layoutWrap", "layoutPositioning", "x", "y", "width", "height", "layoutSizingHorizontal", "layoutSizingVertical", "textAutoResize", "textAlignHorizontal", "textAlignVertical", "constraints", "boundVariables"].map((f) => (n[f] === undefined ? "" : isNode(n[f]) ? JSON.stringify(n[f]) : String(n[f]))).join(" ") + kids(n).map((c) => show(c, d + 1)).join("");
  const tree = show(w.pages.current, 0);
  const { r, off } = await failed(w, used, w.trap.has("opacity=0.13") ? [] : [w.bad]);
  (style.remove as () => void)();
  return { r, off, ops: used, tree, within: new Map(w.alive().map((n) => [id(n), isNode(n.parent) ? id(n.parent) : ""])), whole: w.trap.has("opacity=0.13") };
}

/** What is wrong with a run: what is not back and not said, or said to be the designer's. */
function wrong({ r, off, within }: Run): string[] {
  const error = r.error ?? "", out: string[] = [];
  // A frame that is said to have another size moves what is in it.
  const said = (one: string): boolean => { for (let at: string | undefined = one; at; at = within.get(at)) if (error.includes("(" + at + ")")) return true; return false; };
  if (r.ok) out.push("the batch did not fail");
  const silent = off.filter((x) => !said(/ ((?:I)?[A-Za-z]*:?[\d:;]+n?[:\d;]*)/.exec(x)?.[1] ?? "?"));
  if (silent.length) out.push("not back, nothing said: " + silent.slice(0, 5).join(" | "));
  // …and what is said not to be back is not.
  for (const m of error.matchAll(/the ([a-z -]+) of '[^']*' \(([^)]*)\) could not (?:all )?be put back/g)) if (!off.some((x) => x.includes(" " + String(m[2]) + " "))) out.push("said not to be back, and is: " + m[0]);
  if (/changed since/.test(error)) out.push("called the designer's: " + error.slice(0, 400));
  return out;
}

/** Seeds further on that found a case of their own. */
const FOUND = [175, 277, 435, 870, 1332, 1355, 2593, 2738, 2769, 12874, 45849, 46280, 47028, 110182];

export const cases: Case[] = [{
  name: "random screens and batches",
  async run() {
    const from = Number(process.env.PUTBACK_FROM ?? 1), count = Number(process.env.PUTBACK_COUNT ?? 250);
    const seeds = Array.from({ length: count }, (_x, i) => from + i);
    if (process.env.PUTBACK_FROM === undefined) seeds.push(...FOUND);
    const bad: string[] = [];
    let ran = 0, refused = 0, said = 0, unstable = 0;
    for (const seed of seeds) {
      let one: Run | null;
      try { one = await run(seed); } catch (e) { bad.push(`seed ${seed} threw: ${String((e as Error).stack ?? e).slice(0, 400)}`); continue; }
      if (!one) { unstable++; continue; }
      if (FAILED.test(one.r.error ?? "")) ran++; else refused++;
      if (process.env.PUTBACK_SAID && !FAILED.test(one.r.error ?? "")) console.log(`  seed ${seed} refused: ${one.r.error}`);
      let problems = wrong(one);
      if (!problems.length) { if (/could not|has its old/.test(one.r.error ?? "")) { said++; if (process.env.PUTBACK_SAID) console.log(`  seed ${seed}: ${one.r.error}${process.env.PUTBACK_SHOW ? "\n        ops " + JSON.stringify(one.ops) + one.tree : ""}`); } continue; }
      // The fewest ops that still go wrong.
      let keep = one.ops.map((_o, i) => i);
      for (const i of one.whole ? keep.slice(0, -1) : keep.slice()) {
        const fewer = keep.filter((x) => x !== i), again = fewer.length ? await run(seed, fewer) : null;
        if (again && wrong(again).length) { keep = fewer; one = again; problems = wrong(again); }
      }
      bad.push(`seed ${seed}: ${problems.join("; ")}\n        ops ${JSON.stringify(one.ops)}\n        ${one.r.error}${process.env.PUTBACK_SHOW ? one.tree : ""}`);
    }
    ok(`[PUTBACK-RANDOM] ${seeds.length} seeds from ${from}: ${ran} batches failed at their last op, ${refused} were refused or failed earlier, ${unstable} skipped, ${said} said something of their own; ${bad.length} not back${bad.length ? "\n      " + bad.slice(0, 20).join("\n      ") : ""}`, bad.length === 0 && ran > count / 2);
  },
}];

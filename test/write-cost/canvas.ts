// A writable fake Figma file for the write-cost suite: pages of frames, text, components and instances that the
// plugin's real write code (figma-plugin/src/writes.ts, run in fake-figma's VM) can add to and change, and its real
// read code can export.
//
//   const c = canvas();
//   const brand = c.variable("color/brand", "#4f46e5");
//   const home = c.frame(c.page("Screens"), { name: "Home", w: 390, h: 844, layoutMode: "VERTICAL" });
//   c.text(home, { name: "Title", text: "Welcome", fill: { variable: brand } });
//   const w = c.world();            // a fake-figma world over this file ("Allow edits" not ticked yet)
//
// Every node, made by a fixture or by the plugin's figma.createFrame()/createText(), gets the next id of one sequence
// and lands in one live table, so getNodeByIdAsync finds it, a later op can name it as a parent, and an export of it
// walks its children. Ids depend only on the order things are made, so every run of a job reads the same text.
//
// An instance is what Figma makes: its sublayers are its own nodes (ids `I<instance>;<main sublayer>`) that read
// through to the main component's sublayers until one is set on the instance (an override). So a fix to the main
// component shows in every instance, and a fix made through an instance's sublayer id changes that instance only.
// A component made with TEXT properties (`textProps`) drives its sublayers' text from them: the plugin's
// main.createInstance() + setProperties sets the sublayer's characters on that instance only. A paint the plugin binds
// (figma.variables.setBoundVariableForPaint) shows the variable's value, as one a fixture binds does.
// A component a write makes (figma.createComponent, figma.combineAsVariants) has Figma's property API (fake-figma.ts
// componentApi): its instances' TEXT and BOOLEAN properties drive the sublayers wired to them, and a VARIANT value
// switches the instance to that variant.
import { componentApi, fakeSvgImport, fakeWorld, textRuns, variantPropertiesOf, type FakeCollection, type FakeNode, type FakeVariable, type Scene, type World } from "../fake-figma.ts";

export interface Rgb { r: number; g: number; b: number }
interface Alias { type: "VARIABLE_ALIAS"; id: string }
interface Paint { type: "SOLID"; visible: boolean; color: Rgb; opacity?: number; boundVariables?: { color?: Alias } }
/** A node the canvas made: mutable, with a live `children` list and a `parent`. */
export interface CNode extends FakeNode {
  id: string;
  type: string;
  name: string;
  children?: CNode[];
  parent?: CNode | null;
  fills?: Paint[];
  characters?: string;
}
/** A page: a node with the selection Figma keeps per page. */
export type CPage = CNode & { selection: FakeNode[] };
/** A fill: a colour, or a colour variable of this file (the paint is bound to it, as a designer's would be). */
export type Fill = Rgb | { variable: string };
export interface FrameSpec { name: string; w?: number; h?: number; layoutMode?: "HORIZONTAL" | "VERTICAL"; gap?: number; padding?: readonly [number, number, number, number]; fill?: Fill }
/** A component's TEXT properties: property name → the name of the sublayer whose text it drives. */
export type TextProps = Record<string, string>;
export interface TextSpec { name?: string; text: string; size?: number; fill?: Fill }

export const rgb = (hex: string): Rgb => {
  const h = hex.replace("#", "");
  return { r: parseInt(h.slice(0, 2), 16) / 255, g: parseInt(h.slice(2, 4), 16) / 255, b: parseInt(h.slice(4, 6), 16) / 255 };
};
const FONT = { family: "Inter", style: "Regular" };
const COLLECTION: FakeCollection = { id: "VariableCollectionId:1:1", name: "Tokens", modes: [{ modeId: "1:0", name: "Default" }], defaultModeId: "1:0" };

export interface Canvas {
  /** a page of the file (the first one made is the current page) */
  page(name: string): CPage;
  frame(parent: CNode, spec: FrameSpec): CNode;
  text(parent: CNode, spec: TextSpec): CNode;
  /** a main component (a frame of type COMPONENT); give it its children before making instances of it, then its
   *  TEXT properties (`textProps`, once the sublayers they name exist) */
  component(parent: CNode, spec: FrameSpec): CNode;
  textProps(main: CNode, props: TextProps): void;
  /** an instance of `main`, its sublayers read through to the main component's */
  instance(parent: CNode, main: CNode, spec: { name?: string }): CNode;
  /** a colour variable of this file; returns its id */
  variable(name: string, hex: string): string;
  /** the file's variables by id (a write that changes one changes it here) */
  readonly variables: Record<string, FakeVariable>;
  /** every node by id, made by a fixture or by a write */
  readonly nodes: Record<string, CNode>;
  readonly pages: CPage[];
  /** the fake-figma world over this file; the plugin's createFrame/createText add to it */
  world(): World;
  /** the variables and collections of the last world made, live: a write that creates one (createVariables) adds it
   *  there, not to `variables` */
  live(): { variables: Record<string, FakeVariable>; collections: Record<string, FakeCollection> };
  /** a variable's value in its collection's default mode, through any aliases (null when it cannot be read) */
  valueOf(v: FakeVariable): unknown;
}

export function canvas(): Canvas {
  let current: World | null = null;
  const nodes: Record<string, CNode> = {};
  const pages: CPage[] = [];
  const variables: Record<string, FakeVariable> = {};
  let seq = 0;
  const nextId = (): string => `${Math.floor(seq / 1000) + 10}:${(seq++ % 1000) + 1}`;

  const paintOf = (f: Fill): Paint => {
    if ("variable" in f) {
      const v = variables[f.variable];
      if (!v) throw new Error(`canvas: no variable ${f.variable}`);
      // A bound paint shows the variable's value NOW, as Figma's does: change the variable and every paint bound to it follows.
      return { type: "SOLID", visible: true, get color() { return v.valuesByMode["1:0"] as Rgb; }, opacity: 1, boundVariables: { color: { type: "VARIABLE_ALIAS", id: v.id } } };
    }
    return { type: "SOLID", visible: true, color: f, opacity: 1 };
  };
  const adopt = (parent: CNode, child: CNode, at?: number): void => {
    if (child.parent?.children) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = parent;
    const list = (parent.children ??= []);
    list.splice(at === undefined ? list.length : Math.min(at, list.length), 0, child);
  };
  // This plugin's own data on a node (a keyed spec stamps every node it builds): "" when unset, as in Figma.
  const pluginData = (): Pick<CNode, "getPluginData" | "setPluginData"> => {
    const data = new Map<string, string>();
    return { getPluginData: (k: string) => data.get(k) ?? "", setPluginData: (k: string, v: string) => { if (v === "") data.delete(k); else data.set(k, v); } };
  };
  const box = (n: CNode) => ({ x: Number(n.x), y: Number(n.y), width: Number(n.width), height: Number(n.height) });
  // A number field bound to a variable (node.setBoundVariable): the binding recorded as Figma's boundVariables (null unbinds).
  const binder = (n: CNode) => (field: string, v: FakeVariable | null): void => {
    const b: Record<string, unknown> = typeof n.boundVariables === "object" && n.boundVariables !== null ? { ...(n.boundVariables as Record<string, unknown>) } : {};
    if (v === null) delete b[field]; else b[field] = { type: "VARIABLE_ALIAS", id: v.id };
    n.boundVariables = b;
  };
  // What every node carries for the read: no dev resources, and a reference render that is one fixed tiny byte string.
  const common = { visible: true, strokes: [], effects: [], opacity: 1, rotation: 0, blendMode: "NORMAL", isMask: false, x: 0, y: 0, componentPropertyReferences: null, layoutPositioning: "AUTO",
    getDevResourcesAsync: async () => [], exportAsync: async () => new Uint8Array([137, 80, 78, 71]) };
  // A page's components, as findAllWithCriteria finds them (every level).
  const findAll = (root: CNode, types: readonly string[]): CNode[] =>
    (root.children ?? []).flatMap((k) => [...(types.includes(k.type) ? [k] : []), ...findAll(k, types)]);
  // An auto-layout frame resizes with its content in Figma; the fake keeps the numbers it was given (no layout
  // engine), which is all a read needs.
  const frameLike = (type: string, spec: FrameSpec): CNode => {
    const id = nextId();
    const n: CNode = {
      ...common, id, type, name: spec.name, children: [], parent: null,
      width: spec.w ?? 100, height: spec.h ?? 100,
      fills: spec.fill ? [paintOf(spec.fill)] : [],
      clipsContent: true, layoutMode: spec.layoutMode ?? "NONE", itemSpacing: spec.gap ?? 0,
      paddingTop: spec.padding?.[0] ?? 0, paddingRight: spec.padding?.[1] ?? 0, paddingBottom: spec.padding?.[2] ?? 0, paddingLeft: spec.padding?.[3] ?? 0,
      primaryAxisSizingMode: "FIXED", counterAxisSizingMode: "FIXED",
      resize(w: number, h: number) { n.width = w; n.height = h; },
      appendChild(c: CNode) { adopt(n, c); },
      insertChild(at: number, c: CNode) { adopt(n, c, at); },
      remove() { if (n.parent?.children) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; delete nodes[id]; },
      ...pluginData(),
      get absoluteBoundingBox() { return box(n); },
      clone() { return onPage(cloneOf(n)); },
    };
    n.setBoundVariable = binder(n);
    nodes[id] = n;
    return n;
  };
  // A text layer's name follows its content until it is renamed (Figma's autoRename): figma.createText() then setting
  // `characters` names the layer after its text; a fixture's named text keeps its name. Accessors on `this`, so an
  // instance sublayer that sets its own text (an override) keeps its own copy.
  const textNode = (spec: TextSpec): CNode => {
    const id = nextId();
    const named = {
      _text: spec.text, _name: spec.name ?? spec.text, autoRename: spec.name === undefined,
      get characters(): string { return this._text; },
      set characters(v: string) { this._text = v; if (this.autoRename) this._name = v; },
      get name(): string { return this._name; },
      set name(v: string) { this._name = v; this.autoRename = false; },
    };
    const n: CNode = Object.assign(named, {
      ...common, id, type: "TEXT", parent: null, width: 100, height: 20,
      fontSize: spec.size ?? 16, fontName: FONT, fills: [paintOf(spec.fill ?? { r: 0, g: 0, b: 0 })],
      textAutoResize: "WIDTH_AND_HEIGHT", textAlignHorizontal: "LEFT", textAlignVertical: "TOP",
      lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PERCENT", value: 0 }, textCase: "ORIGINAL", textDecoration: "NONE",
      getRangeAllFontNames: () => Object.freeze([FONT]), // frozen, as Figma's
      // a text a spec sizes (a captured page's: a box, then how it follows its text)
      resize(w: number, h: number) { n.width = w; n.height = h; },
      ...pluginData(),
      remove() { if (n.parent?.children) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; delete nodes[id]; },
      clone() { return onPage(cloneOf(n)); },
    });
    Object.defineProperty(n, "absoluteBoundingBox", { get: () => box(n) }); // after: Object.assign would read a getter
    n.setBoundVariable = binder(n);
    textRuns(n); // the run API a write keeps a text with, to put it back if its batch fails
    nodes[id] = n;
    return n;
  };
  // An instance sublayer: its own id and parent, every other field read through to the main component's sublayer
  // until it is set here (the prototype chain is exactly "inherit until overridden").
  const sublayer = (instanceId: string, main: CNode, parent: CNode): CNode => {
    const s = Object.create(main) as CNode;
    Object.defineProperty(s, "id", { value: `I${instanceId};${main.id}`, enumerable: true });
    Object.defineProperty(s, "parent", { value: parent, writable: true, enumerable: true });
    Object.defineProperty(s, "absoluteBoundingBox", { get: () => box(s) });
    if (main.children) {
      const kids = main.children.map((k) => sublayer(instanceId, k, s));
      Object.defineProperty(s, "children", { value: kids, enumerable: true });
    }
    nodes[s.id] = s;
    return s;
  };

  // An instance of `main`: its size, auto-layout and fills, and sublayers that read through to the main's. Its TEXT
  // properties set the text of the sublayer each drives, on this instance only (an override).
  const makeInstance = (first: CNode, spec: { name?: string }): CNode => {
    let main = first;
    const f = frameLike("INSTANCE", {
      name: spec.name ?? main.name, w: Number(main.width), h: Number(main.height), gap: Number(main.itemSpacing ?? 0),
      ...(main.layoutMode !== "NONE" ? { layoutMode: main.layoutMode as "HORIZONTAL" | "VERTICAL" } : {}),
    });
    f.fills = main.fills ?? [];
    f.getMainComponentAsync = async () => main;
    f.mainOf = main;
    const props: Record<string, { type: string; value: string | boolean }> = {};
    f.componentProperties = props;
    f.overrides = [];
    f.children = (main.children ?? []).map((k) => sublayer(f.id, k, f));
    // A variant's properties are its set's.
    const owner = (): CNode => (main.parent?.type === "COMPONENT_SET" ? main.parent : main);
    f.setProperties = (given: Record<string, string | boolean>) => {
      const defs = (owner().componentPropertyDefinitions ?? {}) as Record<string, { type: string }>;
      for (const [key, value] of Object.entries(given)) {
        const def = Object.prototype.hasOwnProperty.call(defs, key) ? defs[key] : undefined;
        if (!def) throw new Error(`in Figma: ${main.name} has no property ${key}`);
        Object.defineProperty(props, key, { value: { type: def.type, value }, enumerable: true, writable: true, configurable: true }); // any name, "__proto__" too
        if (def.type === "VARIANT") {
          // The variant with this value (the others as they are) becomes the instance's main component.
          const want = { ...(main.variantProperties as Record<string, string> | null), [key]: String(value) };
          const v = owner().children?.find((k) => Object.entries(want).every(([p, x]) => (k.variantProperties as Record<string, string> | null)?.[p] === x));
          if (v && v !== main) { main = v; f.mainOf = v; f.children = (v.children ?? []).map((k) => sublayer(f.id, k, f)); }
          continue;
        }
        const refs = (k: CNode): { characters?: string; visible?: string } => (k.componentPropertyReferences as { characters?: string; visible?: string } | null) ?? {};
        for (const sub of f.children ?? []) {
          if (refs(sub).characters === key && typeof value === "string") sub.characters = value;
          if (refs(sub).visible === key && typeof value === "boolean") sub.visible = value;
        }
      }
    };
    return f;
  };

  // Figma's clone(): a new node with every value and layer of this one, not yet in any parent (the plugin puts it in
  // one). A field read through an accessor (a text's characters and name, the bounding box) is the accessor's own.
  // Figma makes a new node (createFrame, createText, createComponent, a clone()) on the current page: a write's build is
  // in the document from the start, before it is moved where it goes.
  const onPage = (n: CNode): CNode => {
    const page = current ? current.figma.currentPage : pages[0];
    if (page) adopt(page as CNode, n);
    return n;
  };
  const cloneOf = (src: CNode): CNode => {
    if (src.type === "INSTANCE" || src.id.startsWith("I")) throw new Error("canvas: copying an instance is not modelled");
    const copy = src.type === "TEXT" ? textNode({ text: String(src.characters ?? "") }) : frameLike(src.type, { name: src.name });
    for (const k of Object.keys(src)) {
      if (k === "id" || k === "parent" || k === "children") continue;
      const d = Object.getOwnPropertyDescriptor(src, k);
      if (!d || d.get || d.set || typeof d.value === "function") continue;
      copy[k] = Array.isArray(d.value) ? [...(d.value as unknown[])] : d.value;
    }
    for (const k of src.children ?? []) adopt(copy, cloneOf(k));
    return copy;
  };

  const c: Canvas = {
    nodes, pages, variables,
    page(name) {
      const id = nextId();
      const p: CPage = { id, type: "PAGE", name, children: [], parent: null, selection: [], appendChild(ch: CNode) { adopt(p, ch); }, insertChild(at: number, ch: CNode) { adopt(p, ch, at); }, loadAsync: async () => {},
        findAllWithCriteria: (c: { types: string[] }) => findAll(p, c.types) };
      if (current) (p as FakeNode).parent = current.figma.root; // a page added once the world is up (see world())
      nodes[id] = p;
      pages.push(p);
      return p;
    },
    frame(parent, spec) { const f = frameLike("FRAME", spec); adopt(parent, f); return f; },
    text(parent, spec) { const t = textNode(spec); adopt(parent, t); return t; },
    component(parent, spec) {
      const f = frameLike("COMPONENT", spec);
      f.key = `key-${f.id}`;
      f.remote = false;
      f.componentPropertyDefinitions = {};
      f.createInstance = () => makeInstance(f, {});
      adopt(parent, f);
      return f;
    },
    textProps(main, props) {
      const defs: Record<string, { type: "TEXT"; defaultValue: string }> = {};
      Object.entries(props).forEach(([prop, layer], i) => {
        const key = `${prop}#0:${i}`;
        const sub = main.children?.find((k) => k.name === layer);
        if (!sub) throw new Error(`canvas: ${main.name} has no sublayer ${layer}`);
        defs[key] = { type: "TEXT", defaultValue: String(sub.characters ?? "") };
        sub.componentPropertyReferences = { characters: key };
      });
      main.componentPropertyDefinitions = defs;
    },
    instance(parent, main, spec) { const f = makeInstance(main, spec); adopt(parent, f); return f; },
    variable(name, hex) {
      const id = `VariableID:1:${Object.keys(variables).length + 1}`;
      const v: FakeVariable & { setValueForMode(mode: string, value: unknown): void } = {
        id, name, resolvedType: "COLOR", variableCollectionId: COLLECTION.id, scopes: ["ALL_FILLS"], codeSyntax: {}, remote: false, valuesByMode: { "1:0": rgb(hex) },
        // A source edit (setVariable): every paint bound to it shows the new value (paintOf reads it live).
        setValueForMode(mode, value) {
          if (!COLLECTION.modes.some((m) => m.modeId === mode)) throw new Error(`in Figma: invalid mode ${mode}`);
          v.valuesByMode = { ...v.valuesByMode, [mode]: value };
        },
      };
      variables[id] = v;
      return id;
    },
    live() {
      return current ? { variables: current.scene.variables, collections: current.scene.collections } : { variables, collections: { [COLLECTION.id]: COLLECTION } };
    },
    valueOf(v) {
      const live = c.live();
      let at: FakeVariable | undefined = v;
      for (let hops = 0; at && hops < 10; hops++) {
        const coll = live.collections[at.variableCollectionId];
        const x: unknown = at.valuesByMode[coll ? coll.defaultModeId : "1:0"];
        const to: string | null = typeof x === "object" && x !== null && "type" in x && x.type === "VARIABLE_ALIAS" && "id" in x && typeof x.id === "string" ? x.id : null;
        if (to === null) return x ?? null;
        at = live.variables[to];
      }
      return null;
    },
    world() {
      const first = pages[0] ?? c.page("Page 1");
      let propSeq = 0;
      // A main component a write makes: Figma's property API, its instances, its values as a variant (from its name).
      const writtenComponent = (type: "COMPONENT" | "COMPONENT_SET"): CNode => {
        const n = frameLike(type, { name: type === "COMPONENT" ? "Component" : "Component set" });
        n.key = `key-${n.id}`;
        n.remote = false;
        componentApi(n, () => Object.values(nodes), () => `${n.id.split(":")[1] ?? "0"}:${++propSeq}`);
        if (type === "COMPONENT") {
          n.createInstance = () => makeInstance(n, {});
          n.getInstancesAsync = async () => Object.values(nodes).filter((k) => k.type === "INSTANCE" && k.mainOf === n);
          Object.defineProperty(n, "variantProperties", { get: () => variantPropertiesOf(n.name, n.parent) });
        } else Object.defineProperty(n, "defaultVariant", { get: () => n.children?.find((k) => k.type === "COMPONENT") ?? null });
        return n;
      };
      const scene: Scene = { file: { name: "Sample App" }, pages, currentPage: first, nodes, variables, collections: { [COLLECTION.id]: COLLECTION } };
      current = fakeWorld(scene, {}, {
        createFrame: () => onPage(frameLike("FRAME", { name: "Frame" })),
        // Figma's SVG import (fake-figma.ts fakeSvgImport): a frame of the markup's size, a vector per shape.
        createNodeFromSvg: (svg: string) => {
          const d = fakeSvgImport(svg);
          const f = onPage(frameLike("FRAME", { name: "svg", w: d.w, h: d.h }));
          f.clipsContent = false;
          for (const sh of d.shapes) {
            const v = frameLike("VECTOR", { name: sh.tag, w: d.w, h: d.h });
            const paint = (x: Rgb | null): Paint[] => (x ? [{ type: "SOLID", visible: true, color: x, opacity: sh.opacity ?? 1 }] : []);
            v.fills = paint(sh.fill);
            v.strokes = paint(sh.stroke);
            v.constraints = { horizontal: "MIN", vertical: "MIN" };
            adopt(f, v);
          }
          const all = (n: CNode): CNode[] => (n.children ?? []).flatMap((k) => [k, ...all(k)]);
          f.findAll = (pred: (n: CNode) => boolean) => all(f).filter(pred);
          return f;
        },
        createText: () => onPage(textNode({ text: "", size: 12 })), // a new text is 12 in Figma
        createComponent: () => onPage(writtenComponent("COMPONENT")),
        combineAsVariants: (list: FakeNode[], parent: FakeNode) => {
          const set = writtenComponent("COMPONENT_SET");
          for (const k of list) adopt(set, k as CNode);
          adopt(parent as CNode, set);
          return set;
        },
        loadFontAsync: async () => {},
        // A bound paint shows the variable's value, as a fixture's does (paintOf).
        variables: {
          setBoundVariableForPaint: (p: FakeNode, field: string, v: FakeVariable | null) => {
            if (field !== "color" || !v) return p;
            // a live read of the variable, as paintOf's: change the variable and the paint follows
            const bound: FakeNode = { type: "SOLID", visible: true, get color() { return c.valueOf(v); }, opacity: typeof p.opacity === "number" ? p.opacity : 1,
              boundVariables: { color: { type: "VARIABLE_ALIAS", id: v.id } } };
            return bound;
          },
        },
        // the live table, not the copy fakeWorld made: a node a write creates is found by the next op that names it
        getNodeByIdAsync: async (id: string) => nodes[id] ?? null,
      });
      // Every page's parent is the document, as in Figma: a write counts a node only when its chain climbs to it.
      for (const p of pages) (p as FakeNode).parent = current.figma.root;
      return current;
    },
  };
  return c;
}

/** The hex of a node's first solid fill, lower case (`null` when it has none). */
export function fillHex(n: CNode): string | null {
  const p = n.fills?.[0];
  return p ? hexOf(p.color) : null;
}
/** A colour as lower-case `#rrggbb`. */
export function hexOf(c: Rgb): string {
  const h = (v: number): string => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
/** The variable id a node's first fill is bound to (`null` when it is a raw colour). */
export const fillVariable = (n: CNode): string | null => n.fills?.[0]?.boundVariables?.color?.id ?? null;

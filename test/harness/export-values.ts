// [VALUES] values the export must not lose or mislabel (#278), one case per kind of loss.
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import { MIXED, type FakeCollection, type FakeNode } from "../fake-figma.ts";
import { cancelClick, settle, type Case } from "./helpers.ts";
import { world } from "./scene.ts";

const png = async (): Promise<Uint8Array> => new Uint8Array([137, 80, 78, 71]);
const solid = (r: number, g: number, b: number, more: FakeNode = {}): FakeNode => ({ type: "SOLID", visible: true, color: { r, g, b }, opacity: 1, ...more });
const gradient: FakeNode = { type: "GRADIENT_LINEAR", visible: true, gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }] };
const frame = (id: string, more: FakeNode = {}): FakeNode => ({ type: "FRAME", name: "F" + id, id, visible: true, width: 100, height: 50, layoutMode: "NONE", exportAsync: png, children: [], ...more });
const seg = (characters: string, fills: FakeNode[]): FakeNode => ({ characters, fills, fontName: { family: "Inter", style: "Regular" }, fontSize: 12, listOptions: { type: "NONE" }, boundVariables: {} });
const text = (id: string, segs: FakeNode[]): FakeNode => ({ type: "TEXT", name: "T", id, visible: true, characters: segs.map((s) => String(s.characters)).join(""), width: 50, fontSize: 12,
  fontName: { family: "Inter", style: "Regular" }, fills: segs.length > 1 ? MIXED : must(segs[0], "a segment").fills, getStyledTextSegments: () => segs });
/** As Figma answers a text recoloured part by part (seen live, #429): the layer keeps `old`, the segments are what shows. */
const leftover = (id: string, segs: FakeNode[], old: FakeNode[], more: FakeNode = {}): FakeNode => ({ ...text(id, segs), fills: old, ...more });
const bold = (s: FakeNode): FakeNode => ({ ...s, fontName: { family: "Inter", style: "Bold" } });
const alias = (id: string) => ({ type: "VARIABLE_ALIAS", id });

export const cases: Case[] = [{
  name: "[VALUES] text paints: a gradient on part of a text, and the colour that shows",
  async run() {
    const { api } = world();
    const t = await api.serialize(text("ev:1", [seg("plain ", [solid(0, 0, 0)]), seg("rainbow", [gradient]), seg(" two", [solid(1, 0, 0), solid(0, 1, 0)])]), 0, false);
    ok("a run painted with a gradient carries it", t.runs?.[1]?.fills?.[0]?.type === "gradient" && t.runs[1].font.color === undefined);
    ok("a run in one colour says it once, in font.color", t.runs?.[0]?.fills === undefined && t.runs?.[0]?.font.color === "#000000");
    ok("a run with two colours gives the top one as its colour, and both as its fills", t.runs?.[2]?.font.color === "#00ff00" && t.runs[2].fills?.length === 2);
    const one = await api.serialize(text("ev:2", [seg("x", [solid(1, 0, 0), solid(0, 0, 1), solid(0, 1, 0, { visible: false }), solid(1, 1, 1, { opacity: 0 })])]), 0, false);
    ok(`font.color is the top paint that shows, not a hidden or 0% one (${one.font?.color})`, one.font?.color === "#0000ff");
  },
}, {
  name: "[LEFTOVER] a text recoloured part by part exports the paint that shows, not the layer's old one",
  async run() {
    const { api, scene } = world();
    const read = (n: FakeNode) => api.serialize(n, 0, false);
    const said = (v: unknown): string => JSON.stringify(v);
    const grey = solid(0.4, 0.4, 0.4), black = solid(0, 0, 0), red = solid(1, 0, 0);
    const two = (a: FakeNode[], b: FakeNode[]): FakeNode[] => [seg("one ", a), bold(seg("two", b))];
    const solidOut = (color: string) => said([{ type: "solid", color }]);

    const t = await read(leftover("lo:1", two([grey], [grey]), [black]));
    ok(`black, then grey on every part: the layer is grey (${said(t.fills)})`, said(t.fills) === solidOut("#666666") && t.runs?.length === 2 && t.runs.every((r) => r.font.color === "#666666"));
    const g = await read(leftover("lo:2", two([grey], [grey]), [gradient]));
    ok(`a gradient, then grey on every part: no gradient left (${said(g.fills)})`, said(g.fills) === solidOut("#666666"));
    const one = await read(leftover("lo:3", [seg("one two", [grey])], [gradient]));
    ok("…also when the parts read as one run", one.runs === undefined && said(one.fills) === solidOut("#666666"));
    const diff = await read(leftover("lo:4", two([grey], [red]), [black]));
    ok("parts in different colours: the layer states no fill", diff.fills === undefined && diff.runs?.[1]?.font.color === "#ff0000");
    const painted = await read(leftover("lo:5", two([gradient], [gradient]), [black]));
    ok("black, then a gradient on every part: the layer has the gradient", painted.fills?.length === 1 && painted.fills[0]?.type === "gradient" && painted.runs?.[0]?.fills?.[0]?.type === "gradient");

    // the old paint's variable and style go with it
    const varA = Object.keys(scene.variables)[0], varB = Object.keys(scene.variables)[1];
    const bound = (id: string | undefined): FakeNode => solid(0, 0, 0, { boundVariables: { color: alias(must(id, "a variable")) } });
    const old = { boundVariables: { fills: [alias(must(varA, "a variable"))] }, fillStyleId: "S:old" };
    scene.styles["S:old"] = { id: "S:old", name: "Old style" };
    const raw = await read(leftover("lo:6", two([grey], [grey]).map((s) => ({ ...s, fillStyleId: "" })), [bound(varA)], old));
    ok(`the old paint's variable and style are not the text's (${said([raw.tokens, raw.styles])})`, raw.tokens?.fills === undefined && raw.styles?.fill === undefined);
    const nameA = must(scene.variables[must(varA, "a variable")], "it").name;
    const nameB = must(scene.variables[must(varB, "a second variable")], "it").name;
    const to = await read(leftover("lo:7", two([bound(varB)], [bound(varB)]).map((s) => ({ ...s, fillStyleId: "" })), [bound(varA)], old));
    ok(`the variable every part is bound to is (${said(to.tokens)})`, to.tokens?.fills === nameB && to.fills?.[0]?.tokens?.color === nameB);
    const ranges = { boundVariables: { fills: old.boundVariables.fills, textRangeFills: [alias(must(varA, "a variable")), alias(must(varB, "a second variable"))] } };
    const some = await read(leftover("lo:12", two([bound(varB)], [grey]), [bound(varA)], ranges)), none = await read(leftover("lo:13", two([grey], [grey]), [bound(varA)], ranges));
    // two new colours: Figma answers figma.mixed, and still names the old variable, or one part's (seen live, both)
    const mixedOld = await read({ ...text("lo:14", two([grey], [red])), ...old }), half = await read({ ...text("lo:15", two([bound(varA)], [red])), ...old });
    ok(`parts in different colours: the layer names no variable, the bound run its own (${said([mixedOld.tokens, half.tokens])})`, mixedOld.fills === undefined && mixedOld.tokens === undefined && half.tokens === undefined && half.runs?.[0]?.tokens?.fills === nameA && half.runs[0].fills === undefined && half.runs[1]?.tokens === undefined);
    const each = await read(text("lo:16", two([bound(varA)], [bound(varB)])));
    ok(`parts bound to two variables: each run names its own (${said(each.runs?.map((r) => r.tokens))})`, said(each.runs?.map((r) => r.tokens)) === said([{ fills: nameA }, { fills: nameB }]));
    ok(`a range variable no part is bound to any more is left out (${said([some.tokens, none.tokens])})`, said(some.tokens) === said({ textRangeFills: nameB }) && none.tokens === undefined);

    // parts that differ only in weight keep the layer's own paint, variable and style
    const kept = await read(leftover("lo:8", two([bound(varA)], [bound(varA)]).map((s) => ({ ...s, fillStyleId: "S:old" })), [bound(varA)], old));
    ok(`one colour with a bold word: paint, variable and style stay (${said([kept.fills, kept.tokens, kept.styles])})`,
      kept.fills?.[0]?.tokens?.color === nameA && kept.tokens?.fills === nameA && kept.styles?.fill === "Old style" && kept.runs?.length === 2);
    const hid = await read(leftover("lo:9", two([black, solid(1, 0, 0, { visible: false })], [black]), [black]));
    ok("a hidden paint on one part is no difference", said(hid.fills) === solidOut("#000000"));
    const unread = await read(leftover("lo:10", [seg("x", [grey])], [black], { getStyledTextSegments: () => { throw new Error("segments"); } }));
    ok("segments that cannot be read leave the layer's own paint", said(unread.fills) === solidOut("#000000"));
    const image = { type: "IMAGE", visible: true, imageHash: "h1", scaleMode: "FILL" };
    const was = await read(leftover("lo:11", two([grey], [grey]), [image], { exportAsync: png }));
    ok("a text that once had an image is no image asset", was.asset === undefined && was.assetSkipped === undefined && was.runs?.length === 2);
  },
}, {
  name: "[VALUES] a turned layer keeps its own width and height",
  async run() {
    const { api } = world();
    const box = { x: 0, y: 0, width: 50, height: 100 };
    const turned = await api.serialize(frame("ev:3", { rotation: 90, absoluteBoundingBox: box }), 0, false);
    ok("ownSize is the layer's, box the upright one around it", JSON.stringify(turned.ownSize) === '{"w":100,"h":50}' && turned.box?.w === 50);
    const straight = await api.serialize(frame("ev:4", { absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 50 } }), 0, false);
    ok("an upright layer has none", straight.ownSize === undefined);
    const inside = await api.serialize(frame("ev:31", { absoluteBoundingBox: box }), 0, false);
    ok("one turned by the layer above it has it too", JSON.stringify(inside.ownSize) === '{"w":100,"h":50}' && inside.rotation === undefined);
  },
}, {
  name: "[VALUES] two collections with one name keep both modes",
  async run() {
    const coll = (id: string, key: string, a: string, b: string): FakeCollection => ({ id, key, name: "Theme", modes: [{ modeId: id + "a", name: a }, { modeId: id + "b", name: b }], defaultModeId: id + "a" });
    const { api, scene } = world();
    Object.assign(scene.collections, { ev_a: coll("ev_a", "keyA", "Light", "Dark"), ev_b: coll("ev_b", "keyB", "Light", "Dark") });
    scene.nodes["ev:5"] = frame("ev:5", { explicitVariableModes: { ev_a: "ev_aa", ev_b: "ev_bb" }, resolvedVariableModes: { ev_a: "ev_aa", ev_b: "ev_bb", c_sem: "m_dark" } });
    const n = must((await api.collectNode("ev:5", { css: false })).screen.nodes[0], "the node");
    ok(`both are there, each with its key; another collection keeps its plain name (${JSON.stringify(n.resolvedModes)})`,
      JSON.stringify(n.resolvedModes) === '{"Theme (keyA)":"Light","Theme (keyB)":"Dark","Semantic":"Dark"}' && JSON.stringify(n.variableModes) === '{"Theme (keyA)":"Light","Theme (keyB)":"Dark"}');
    // one of the two pinned below: named as the root names it, so the bridge can lay it over
    scene.nodes["ev:30"] = frame("ev:30", { explicitVariableModes: { ev_a: "ev_ab" }, resolvedVariableModes: { ev_a: "ev_ab", ev_b: "ev_ba" } });
    const pin = must((await api.collectNode("ev:30", { css: false })).screen.nodes[0], "the pinned node");
    // as seen live: the effective modes do not list the other one at all
    scene.nodes["ev:37"] = frame("ev:37", { explicitVariableModes: { ev_a: "ev_ab" }, resolvedVariableModes: { ev_a: "ev_ab" } });
    const lone = must((await api.collectNode("ev:37", { css: false })).screen.nodes[0], "the lone pin");
    ok("…also when Figma does not list the other as in effect there", JSON.stringify(lone.variableModes) === '{"Theme (keyA)":"Dark"}' && JSON.stringify(lone.resolvedModes) === '{"Theme (keyA)":"Dark"}');
    // a library's collection and the file's own: only the root lists both, and one's own `remote` cannot be read
    const lib = { ...coll("ev_c", "keyC", "Light", "Dark"), name: "Brand", remote: true }, own = { ...coll("ev_d", "keyD", "Light", "Dark"), name: "Brand" };
    Object.defineProperty(own, "remote", { enumerable: true, get() { throw new Error("remote"); } });
    Object.assign(scene.collections, { ev_d: own });
    Object.assign(scene.remote.collections, { ev_c: lib });
    const kid = frame("ev:39", { explicitVariableModes: { ev_d: "ev_db" }, resolvedVariableModes: {} });
    scene.nodes["ev:38"] = frame("ev:38", { resolvedVariableModes: { ev_c: "ev_ca", ev_d: "ev_da" }, children: [kid] });
    const top = must((await api.collectNode("ev:38", { css: false })).screen.nodes[0], "the root");
    ok(`…and so for a library's twin that only the root shows (${JSON.stringify(top.children?.[0]?.variableModes)})`,
      JSON.stringify(top.resolvedModes) === '{"Brand (keyC)":"Light","Brand (keyD)":"Light"}' && JSON.stringify(top.children?.[0]?.variableModes) === '{"Brand (keyD)":"Dark"}');
    ok("a pin on one of them says which", JSON.stringify(pin.variableModes) === '{"Theme (keyA)":"Dark"}');
  },
}, {
  name: "[VALUES] component properties with one display name keep both values, and say which drives a layer",
  async run() {
    const { api } = world();
    const label = (id: string, ref: string): FakeNode => ({ ...text(id, [seg("x", [solid(0, 0, 0)])]), componentPropertyReferences: { characters: ref } });
    const inst: FakeNode = { ...frame("ev:6", { children: [label("ev:7", "Label#1:0"), label("ev:8", "Label#2:0")] }), type: "INSTANCE", getMainComponentAsync: async () => null,
      componentProperties: { "Label#1:0": { type: "TEXT", value: "Title" }, "Label#2:0": { type: "TEXT", value: "Caption" }, "Icon#3:0": { type: "BOOLEAN", value: true } } };
    // as in Figma, a layer knows the one it is in
    const placed = (n: FakeNode): FakeNode => { for (const c of (n.children as FakeNode[] | undefined) ?? []) c.parent = n; return n; };
    const n = await api.serialize(placed(inst), 0, false);
    ok(`props (${JSON.stringify(n.props)})`, JSON.stringify(n.props) === '{"Label":"Title","Label#2:0":"Caption","Icon":true}');
    ok("propRefs names them the same way", n.children?.map((c) => c.propRefs?.characters).join() === "Label,Label#2:0");
    // another component, whose one property has the key the first one's second had: its own names, not the first one's
    const other: FakeNode = { ...inst, id: "ev:32", children: [label("ev:33", "Label#2:0")], componentProperties: { "Label#2:0": { type: "TEXT", value: "Only" } } };
    const o = await api.serialize(placed(other), 0, false);
    ok("a later instance is named by its own properties", o.props?.Label === "Only" && o.children?.[0]?.propRefs?.characters === "Label");
    const swapped = await api.serialize({ ...inst, id: "ev:34", children: [], componentProperties: { "Label#2:0": { type: "TEXT", value: "Caption" }, "Label#1:0": { type: "TEXT", value: "Title" } } }, 0, false);
    ok("the order Figma lists them in changes nothing", swapped.props?.Label === "Title" && swapped.props["Label#2:0"] === "Caption");
    // the variant axis is the one with no id: it keeps the name wherever it stands
    const mixed = await api.serialize({ ...inst, id: "ev:9", children: [], componentProperties: { "State#4:0": { type: "TEXT", value: "a" }, State: { type: "VARIANT", value: "On" } } }, 0, false);
    ok("a variant axis keeps the plain name", mixed.props?.State === "On" && mixed.props["State#4:0"] === "a");
  },
}, {
  name: "[VALUES] prototype conditions name their variables",
  async run() {
    const { api } = world();
    const cond = { type: "EXPRESSION", resolvedType: "BOOLEAN", value: { expressionFunction: "AND", expressionArguments: [
      { type: "EXPRESSION", value: { expressionFunction: "EQUALS", expressionArguments: [{ type: "VARIABLE_ALIAS", value: alias("v_allscope") }, { type: "FLOAT", value: 4 }] } }, { type: "BOOLEAN", value: true }] } };
    const n = await api.serialize(frame("ev:10", { reactions: [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "CONDITIONAL", conditionalBlocks: [{ condition: cond, actions: [] }] }] }] }), 0, false);
    const got = JSON.stringify(n.reactions?.[0]?.actions?.[0]?.conditionalBlocks?.[0]?.condition);
    ok(`to any depth (${got})`, got === '{"expressionFunction":"AND","expressionArguments":[{"expressionFunction":"EQUALS","expressionArguments":[{"token":"misc/bad"},4]},true]}');
  },
}, {
  name: "[VALUES] a page id given as a node is refused by name; list names what it leaves out",
  async run() {
    const { api, scene, figma } = world();
    const page = { type: "PAGE", id: "p:ev", name: "Screens", selection: [], loadAsync: async () => {}, findAllWithCriteria: () => [],
      children: [frame("ev:11"), { type: "TEXT_PATH", name: "Curve", id: "ev:12", visible: true }, { type: "TRANSFORM_GROUP", name: "Repeat", id: "ev:13", visible: true, children: [] }, { type: "SLICE", name: "Cut", id: "ev:14", visible: true }] };
    scene.nodes["p:ev"] = page;
    const r = await settle(api.collectNode("p:ev", { css: false }));
    ok(`the error names the page and what to run (${r.err?.message})`, !!r.err && ["'Screens' (p:ev) is a page", "--page p:ev"].every((s) => r.err?.message.includes(s)));
    figma.root.children = [page];
    const list = await api.listPages();
    ok("text on a curve and a repeat group are listed", list.pages[0]?.frames?.map((f) => f.type).join() === "FRAME,TEXT_PATH,TRANSFORM_GROUP");
    ok("…and a type it leaves out is said", list.manifest.warnings.some((w) => w.includes("1 top-level layer(s) not listed") && w.includes("SLICE")));
  },
}, {
  name: "[VALUES] a cancel during a screenshot is not answered with the picture",
  async run() {
    const { api, scene, figma, posted } = world();
    const handler = must(figma.ui.onmessage, "figma.ui.onmessage");
    scene.nodes["ev:15"] = frame("ev:15", { exportAsync: async () => { await handler(cancelClick(posted)); return png(); } });
    const r = await settle(api.serializeRun(() => api.collectScreenshot("ev:15"), { source: "ui", label: "ev" }));
    ok("it fails as cancelled", r.v === null && r.err?.message === "export cancelled by the designer in Figma");
  },
}, {
  name: "[VALUES] an icon at 0% opacity keeps its paths and is no failed asset",
  async run() {
    // as Figma answers (seen live): a render throws at 0%, the node's own or a layer's above it
    const refuse = async (): Promise<never> => { throw new Error("no visible layers"); };
    const path = [{ data: "M0 0h9v9z", windingRule: "NONZERO" }];
    const vec = (id: string, more: FakeNode): FakeNode => ({ type: "VECTOR", name: "Glyph", id, visible: true, width: 16, height: 16, fills: [solid(0, 0, 0)], exportAsync: refuse, ...more });
    const icon = frame("ev:40", { name: "icon", width: 16, height: 16, opacity: 0, findOne: () => null, exportAsync: refuse, children: [vec("ev:41", { fillGeometry: path })] });
    const inner = frame("ev:43", { name: "icon", width: 16, height: 16, findOne: () => null, exportAsync: refuse, children: [] });
    const faded = frame("ev:42", { opacity: 0, children: [inner] });
    const clear = vec("ev:18", { fills: [solid(0, 0, 0, { opacity: 0 })] });
    const root = frame("ev:16", { children: [icon, vec("ev:17", { opacity: 0, fillGeometry: path }), faded, clear] });
    const place = (n: FakeNode): void => { for (const c of (n.children as FakeNode[] | undefined) ?? []) { c.parent = n; place(c); } };
    place(root);
    const { screen } = await world({ selection: [root] }).api.collectSelection({ css: false });
    const kids = must(screen.nodes[0]?.children, "the children");
    ok("no failure is counted or warned", screen.manifest.assetsFailed === 0 && !screen.manifest.warnings.some((w) => /export failed/.test(w)));
    ok("an icon frame keeps its layers, with their outlines", kids[0]?.children?.[0]?.geometry?.fills?.[0] === "M0 0h9v9z" && kids[0].opacity === 0);
    ok("…and so does a lone vector", kids[1]?.geometry?.fills?.length === 1);
    ok("a vector with only 0% paints draws nothing", kids[3]?.asset === undefined && kids[3]?.geometry === undefined);
    const odd = vec("ev:46", { opacity: 0 });
    Object.defineProperty(odd, "fillGeometry", { enumerable: true, get() { throw new Error("geometry"); } });
    const photo = { ...vec("ev:47", { opacity: 0, fills: [{ type: "IMAGE", visible: true, imageHash: "h", scaleMode: "FILL" }] }), type: "RECTANGLE", exportAsync: async () => new Uint8Array(0) };
    const rest = (await world({ selection: [frame("ev:48", { children: [odd, photo] })] }).api.collectSelection({ css: false })).screen;
    ok("one with no outlines to read is kept and warned, an empty picture of one is no failure", rest.nodes[0]?.children?.every((c) => c.unreadable === undefined) === true
      && rest.manifest.assetsFailed === 0 && rest.manifest.warnings.some((w) => /no outlines to stand in/.test(w) && w.includes("Glyph (ev:46)")));
    const broken = frame("ev:44", { children: [frame("ev:45", { name: "icon", width: 16, height: 16, findOne: () => null, exportAsync: refuse })] });
    ok("one that should show and does not render is still a failure", (await world({ selection: [broken] }).api.collectSelection({ css: false })).screen.manifest.assetsFailed === 1);
  },
}, {
  name: "[VALUES] strokes: solids once, none at no width, numbers rounded",
  async run() {
    const { api } = world();
    const s = await api.serialize(frame("ev:19", { strokes: [solid(1, 0, 0), gradient], strokeWeight: 1.3333333730697632, dashPattern: [2.0000001, 4] }), 0, false);
    ok(`a mixed stroke lists its solid in colors and the rest in paints (${JSON.stringify(s.strokes)})`, s.strokes?.colors?.join() === "#ff0000" && s.strokes.paints?.map((p) => p.type).join() === "gradient" && s.strokes.order?.join() === "color,paint");
    ok("weight and dash are rounded", s.strokes?.weight === 1.33 && s.strokes.dash?.join() === "2,4");
    const none = await api.serialize(frame("ev:20", { strokes: [solid(1, 0, 0)], strokeWeight: 0 }), 0, false);
    // no stroke at all, and a weight Figma will not give: nothing asks for it
    const odd = frame("ev:36", { strokes: [] });
    Object.defineProperty(odd, "strokeWeight", { enumerable: true, get() { throw new Error("weight"); } });
    const w = await api.serialize(odd, 0, false);
    ok("a weight nothing needs is not read for the tokens", w.unreadable === undefined && w.type === "FRAME");
    ok("a stroke of no width is no stroke", none.strokes === undefined);
    const lay = await api.serialize(frame("ev:21", { layoutMode: "HORIZONTAL", itemSpacing: 7.999999523162842, paddingTop: 3.3333332538604736, paddingRight: 0, paddingBottom: 0, paddingLeft: 0 }), 0, false);
    ok("gap and padding are rounded", lay.layout?.gap === 8 && lay.layout.padding?.join() === "3.33,0,0,0");
  },
}, {
  name: "[VALUES] tokens.fills names the paints that show",
  async run() {
    const { api } = world();
    const bound = (id: string, visible: boolean): FakeNode => solid(0, 0, 0, { visible, boundVariables: { color: alias(id) } });
    const both = { boundVariables: { fills: [alias("v_primary"), alias("v_blue600")] } };
    const n = await api.serialize(frame("ev:22", { fills: [bound("v_primary", false), bound("v_blue600", true)], ...both }), 0, false);
    ok(`not a hidden one (${JSON.stringify(n.tokens)})`, n.tokens?.fills === "blue/600");
    const off = await api.serialize(frame("ev:23", { fills: [bound("v_primary", false)], boundVariables: { fills: [alias("v_primary")] } }), 0, false);
    ok("…and none when every paint is hidden", off.tokens === undefined);
    const stops: FakeNode = { ...gradient, gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 }, boundVariables: { color: alias("v_blue600") } }] };
    const grad = await api.serialize(frame("ev:35", { fills: [bound("v_primary", false), stops], ...both }), 0, false);
    ok("a visible gradient's stop keeps its name", grad.tokens?.fills === "blue/600");
    const all = await api.serialize(frame("ev:24", { fills: [bound("v_primary", true), bound("v_blue600", true)], ...both }), 0, false);
    ok("with nothing hidden it is as before", JSON.stringify(all.tokens?.fills) === '["color/primary","blue/600"]');
  },
}, {
  name: "[VALUES] a path's winding rule survives the geometry fallback",
  async run() {
    const ring: FakeNode = { type: "VECTOR", name: "Ring", id: "ev:25", visible: true, width: 10, height: 10, fills: [solid(0, 0, 0)], exportAsync: async () => { throw new Error("no"); },
      fillGeometry: [{ data: "M0 0h10v10H0z M2 2h6v6H2z", windingRule: "EVENODD" }, { data: "M1 1h1", windingRule: "NONZERO" }] };
    const { screen } = await world({ selection: [frame("ev:26", { children: [ring] })] }).api.collectSelection({ css: false });
    const g = screen.nodes[0]?.children?.[0]?.geometry;
    ok("one rule per path, when one is not the default", g?.fillRules?.join() === "evenodd,nonzero" && g.fills?.length === 2);
  },
}, {
  name: "[VALUES] --motion says the frame's timeline once",
  async run() {
    const { api, scene } = world();
    const tl = { timelines: [{ id: "tl", duration: 2 }], manualKeyframeTracks: {}, animations: {}, animationStyles: [] };
    const leaf = frame("ev:28", tl), root = frame("ev:27", { ...tl, children: [leaf] });
    leaf.parent = root;
    Object.assign(scene.nodes, { "ev:27": root, "ev:28": leaf });
    const n = must((await api.collectNode("ev:27", { motion: true, css: false })).screen.nodes[0], "the root");
    ok("on the frame, not on every layer in it", n.motion?.timelines?.[0]?.duration === 2 && n.children?.[0]?.motion === undefined);
    const alone = must((await api.collectNode("ev:28", { motion: true, css: false })).screen.nodes[0], "the leaf");
    ok("a layer pulled alone still has it", alone.motion?.timelines?.[0]?.id === "tl");
  },
}, {
  name: "[VALUES] a library slot keeps its rules",
  async run() {
    const main: FakeNode = { type: "COMPONENT", id: "lib:1", name: "Card", key: "evlib", remote: true, parent: null, componentPropertyDefinitions: { "Body#9:0": { type: "SLOT", preferredValues: [{ type: "COMPONENT", key: "k1" }], slotSettings: { minChildren: 1, maxChildren: null, allowPreferredValuesOnly: true } } } };
    const inst: FakeNode = { type: "INSTANCE", id: "ev:29", name: "Card", visible: true, getMainComponentAsync: async () => main };
    const { api, figma } = world();
    figma.root.children = [{ id: "p:lib", name: "P", children: [inst], loadAsync: async () => {}, findAllWithCriteria: ({ types }: { types: string[] }) => (types.includes("INSTANCE") ? [inst] : []) }];
    const body = (await api.collectLibraryComponents()).find((c) => c.key === "evlib")?.props?.Body;
    ok("preferredValues and slotSettings", body?.preferredValues?.[0]?.key === "k1" && JSON.stringify(body.slotSettings) === '{"minChildren":1,"allowPreferredValuesOnly":true}');
  },
}];

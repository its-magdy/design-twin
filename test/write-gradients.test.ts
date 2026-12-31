// Gradient fills in a write (#298): `{type: "gradient", kind, stops, transform}`, the read's own fields. The pure halves
// (the transform's geometry, the spec checks, a keyed re-send's diff) and the plugin's real code on a fake file: the paint
// built on a frame, a text, by a patch and in a paint style, a re-send that changes nothing, and the designer's own
// gradients and shadows kept, or named when they are lost; and figma_write through the MCP server with a plugin too old for
// a gradient. The card's words are in test/review-policy.test.ts.
//   bun test/write-gradients.test.ts
//
// Port rule: nothing here binds 8787–8789 (server-core's DT_TEST_EPHEMERAL_PORT seam; HOME and TMPDIR are a temp dir).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { check, report } from "./assert.ts";
import type { FakeNode, PostedMessage } from "./fake-figma.ts";
import { fail, fakePlugin, type FakePlugin } from "./fake-plugin.ts";
import { treeWorld } from "./harness/writes.ts";
import { GRADIENT_KINDS, handlesOf, transformOf, type GradientHandles, type GradientKind, type GradientTransform, type Pt } from "../bridge/src/gradient-spec.ts";
import { argsShapeError, writeOpError, type WriteOp, type WriteResult } from "../bridge/src/commands.ts";
import { checkPatch } from "../bridge/src/patch-spec.ts";
import { lineText } from "../bridge/src/review-card.ts";
import { checkTree } from "../bridge/src/tree-check.ts";
import { ownSpec, planUpdate, type OldNode } from "../bridge/src/tree-diff.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";
import type { TreeNodeSpec } from "../bridge/src/tree-spec.ts";

type Spec = Record<string, unknown>;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const RIGHT: GradientTransform = [[1, 0, 0], [0, 1, 0]];
const grad = (more: Spec = {}): Spec => ({ type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: "#6366f1" }, { pos: 1, color: "#ec4899" }], transform: RIGHT, ...more });
const shadow = { type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 4 }, radius: 6, spread: -1 };

console.log("\nthe transform's geometry:");
{
  const near = (a: Pt, b: Pt, by = 1e-3): boolean => Math.abs(a.x - b.x) <= by && Math.abs(a.y - b.y) <= by;
  const sq = { w: 100, h: 100 };
  const side = (from: [number, number], to: [number, number]): unknown => transformOf("GRADIENT_LINEAR", { start: { x: from[0], y: from[1] }, end: { x: to[0], y: to[1] } }, sq);
  check("the four side matrices the grammar gives: right, down, left, up", same(side([0, 50], [100, 50]), [[1, 0, 0], [0, 1, 0]]) && same(side([50, 0], [50, 100]), [[0, 1, 0], [-1, 0, 1]])
    && same(side([100, 50], [0, 50]), [[-1, 0, 1], [0, -1, 1]]) && same(side([50, 100], [50, 0]), [[0, -1, 1], [1, 0, 0]]));
  // Read by the definition, not by the inverse: a point of the box through the matrix is its place in the gradient.
  const along = (t: GradientTransform, p: Pt, box: { w: number; h: number }): number => t[0][0] * (p.x / box.w) + t[0][1] * (p.y / box.h) + t[0][2];
  const wide = { w: 300, h: 80 }, a = { x: 20, y: 70 }, b = { x: 250, y: 15 };
  const t = transformOf("GRADIENT_LINEAR", { start: a, end: b }, wide);
  // One colour's line is at right angles to the gradient's on a box that is not square too.
  const across = { x: b.x + (a.y - b.y) * 0.3, y: b.y + (b.x - a.x) * 0.3 };
  check("a slanted line on a wide box: its start is at 0, its end at 1, its middle at a half, and colours run at right angles to it", t !== null
    && Math.abs(along(t, a, wide)) < 1e-4 && Math.abs(along(t, b, wide) - 1) < 1e-4 && Math.abs(along(t, { x: 135, y: 42.5 }, wide) - 0.5) < 1e-4 && Math.abs(along(t, across, wide) - 1) < 1e-4);
  const bad: string[] = [];
  const cases: Array<[Pt, Pt, Pt | undefined, { w: number; h: number }]> = [
    [{ x: 0, y: 0 }, { x: 200, y: 100 }, undefined, { w: 200, h: 100 }],
    [{ x: 60, y: 20 }, { x: 160, y: 20 }, { x: 60, y: 90 }, { w: 240, h: 140 }],
    [{ x: -30, y: 200 }, { x: 310, y: -40 }, undefined, { w: 240, h: 140 }],
    [{ x: 50, y: 50 }, { x: 50, y: 10 }, undefined, { w: 100, h: 400 }],
  ];
  for (const kind of GRADIENT_KINDS) for (const [start, end, width, box] of cases) {
    const m = transformOf(kind, { start, end, ...(width ? { width } : {}) }, box);
    const h: GradientHandles | null = m && handlesOf(kind, m, box);
    if (!h || !near(h.start, start, 0.01) || !near(h.end, end, 0.01) || (width && !near(h.width, width, 0.01))) bad.push(kind + " " + JSON.stringify([start, end, h]));
  }
  check(`handles → transform → the same handles, every kind, on boxes that are not square${bad.length ? ": " + bad.join("; ") : ""}`, bad.length === 0);
  const circle = transformOf("GRADIENT_RADIAL", { start: { x: 100, y: 50 }, end: { x: 150, y: 50 } }, { w: 200, h: 100 });
  check("a radial without a second radius is a circle in px", circle !== null && near(handlesOf("GRADIENT_RADIAL", circle, { w: 200, h: 100 })?.width ?? { x: 0, y: 0 }, { x: 100, y: 100 }));
  check("handles that place no gradient: null", transformOf("GRADIENT_LINEAR", { start: a, end: a }, wide) === null && transformOf("GRADIENT_LINEAR", { start: a, end: b }, { w: 0, h: 10 }) === null
    && transformOf("GRADIENT_RADIAL", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, width: { x: 20, y: 0 } }, wide) === null && handlesOf("GRADIENT_LINEAR", [[1, 0, 0], [2, 0, 0]], wide) === null);
}

console.log("\nthe spec checks:");
{
  const problems = (fill: unknown): string => checkTree({ name: "A", fills: [fill] }).problems.join("\n");
  check("each of Figma's four kinds passes, with see-through stops, two at one place and an opacity", GRADIENT_KINDS.every((kind) => problems(grad({ kind })) === "")
    && problems(grad({ stops: [{ pos: 0, color: "#fff" }, { pos: 0.5, color: "#111111" }, { pos: 0.5, color: "#eeeeee00" }, { pos: 1, color: "#eeeeee" }], opacity: 0.4 })) === "");
  const refused: Array<[string, Spec, RegExp]> = [
    ["one stop", { stops: [{ pos: 0, color: "#fff" }] }, /tree\.fills\[0\]\.stops.*1 stop; a gradient needs at least 2/],
    ["a stop outside 0 to 1", { stops: [{ pos: 0, color: "#fff" }, { pos: 1.2, color: "#000" }] }, /tree\.fills\[0\]\.stops\[1\]\.pos must be a number from 0 to 1/],
    ["stops out of order", { stops: [{ pos: 0.6, color: "#fff" }, { pos: 0.2, color: "#000" }] }, /stops\[1\]\.pos \(0\.2\) is before the stop ahead of it \(0\.6\)/],
    ["a stop without a place", { stops: [{ color: "#fff" }, { pos: 1, color: "#000" }] }, /stops\[0\] is missing pos/],
    ["a colour that is no hex", { stops: [{ pos: 0, color: "red" }, { pos: 1, color: "#000" }] }, /stops\[0\]\.color is not a hex colour/],
    ["a stop bound to a variable", { stops: [{ pos: 0, color: "#fff", tokens: { color: "brand" } }, { pos: 1, color: "#000" }] }, /stops\[0\]\.tokens: a gradient stop cannot be bound to a variable yet/],
    ["a transform without an inverse", { transform: [[1, 1, 0], [2, 2, 0]] }, /tree\.fills\[0\]\.transform.*no inverse/],
    ["a transform of another shape", { transform: [[1, 0], [0, 1]] }, /\.transform.*two rows of three numbers/],
    ["no kind", { kind: undefined }, /tree\.fills\[0\] is missing `kind`/],
    ["another kind", { kind: "linear" }, /\.kind.*must be one of GRADIENT_LINEAR/],
    ["no transform", { transform: undefined }, /is missing `transform`/],
    ["a blend mode", { blend: "multiply" }, /\.blend/],
    ["hidden", { visible: false }, /\.visible.*never written/],
    ["a colour of its own", { color: "#fff" }, /\.color.*its `stops`/],
    ["a picture's field", { scaleMode: "fit" }, /\.scaleMode.*an image paint's/],
    ["no type", { type: undefined }, /tree\.fills\[0\] is missing type: "gradient"/],
  ];
  const wrong = refused.filter(([, more, want]) => !want.test(problems(grad(more)))).map(([what, more]) => what + ": " + problems(grad(more)));
  check(`what cannot be written is refused, by path: ${refused.map(([what]) => what).join(", ")}${wrong.length ? " BUT " + wrong.join("; ") : ""}`, wrong.length === 0);
  check("not on a run, nor on a stroke", /runs\[0\]\.fills: .*a gradient or image goes on the whole text's `fills`/.test(checkTree({ name: "A", children: [{ runs: [{ text: "a", fills: [grad()] }] }] }).problems.join())
    && checkTree({ name: "A", strokes: { paints: [grad()] } }).problems.length > 0);
  check("a patch and a paint style take one, with the same refusals", checkPatch({ fills: [grad()] }).problems.length === 0 && writeOpError({ op: "setStyle", style: "S", set: { paints: [grad()] } }, 0) === null
    && /ops\[0\]\.set\.fills\[0\]\.stops/.test(String(writeOpError({ op: "patch", nodeId: "1:2", set: { fills: [grad({ stops: [] })] } }, 0))) && /ops\[0\]\.set\.paints\[0\]\.stops/.test(String(writeOpError({ op: "setStyle", style: "S", set: { paints: [grad({ stops: [] })] } }, 0))));
  check("a gradient is no raw colour (`unbound`), the solid beside it is", checkTree({ name: "A", fills: [grad()] }).summary.unbound === 0 && checkTree({ name: "A", fills: [{ type: "solid", color: "#fff" }, grad()] }).summary.unbound === 1
    && checkPatch({ fills: [grad()] }).summary.unbound === 0 && checkPatch({ fills: [{ type: "solid", color: "#fff" }] }).summary.unbound === 1);
  const clear = grad({ stops: [{ pos: 0, color: "#ffffff00" }, { pos: 1, color: "#00000000" }] });
  const spread = (fills: unknown[]): boolean => /spread/.test(checkTree({ name: "A", fills, clip: true, effects: [shadow] }).summary.warnings.join());
  check("a shadow's spread is drawn on a frame a gradient fills; one that is see-through all over is no fill", !spread([grad()]) && spread([clear]));
}

console.log("\na keyed re-send's diff:");
{
  const old = (spec: TreeNodeSpec, at = "root"): OldNode<string> => ({ ref: at, spec: ownSpec(spec), children: (spec.children ?? []).map((c, i) => old(c, at + "/" + (c.name ?? String(i)))) });
  const spec = (hero: Spec): TreeNodeSpec => ({ key: "k", name: "Screen", children: [{ name: "Hero", ...hero }] });
  const plan = (a: Spec, b: Spec) => planUpdate(old(spec(a)), spec(b));
  const none = plan({ fills: [grad()], effects: [shadow] }, { fills: [grad()], effects: [shadow] });
  check("the same gradient and shadow: no change", none.updates.length === 0 && none.builds.length === 0);
  const turned = plan({ fills: [grad()] }, { fills: [grad({ transform: [[0, 1, 0], [-1, 0, 1]] })] });
  check("a turned gradient: its layer's fills alone", turned.updates.length === 1 && same(turned.updates[0]?.fields, ["fills"]));
}

// ---- the plugin's real code on a fake file
const send = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
type World = Awaited<ReturnType<typeof treeWorld>>;
const named = (w: World, name: string): FakeNode => { const n = w.alive().find((x) => x.name === name); if (!n) throw new Error("no layer '" + name + "'"); return n; };
const paint = (n: FakeNode | undefined, key: "fills" | "paints" = "fills", i = 0): Spec => { const f: unknown = n?.[key]; const p: unknown = Array.isArray(f) ? f[i] : null; return typeof p === "object" && p !== null ? (p as Spec) : {}; };
const tree = (t: Spec): WriteOp => ({ op: "createTree", tree: t });
const STOPS = [{ position: 0, color: { r: 0x63 / 255, g: 0x66 / 255, b: 0xf1 / 255, a: 1 } }, { position: 1, color: { r: 0xec / 255, g: 0x48 / 255, b: 0x99 / 255, a: 1 } }];
/** Every number as Figma stores it: a 32-bit float. */
const stored = (v: unknown): unknown => (typeof v === "number" ? Math.fround(v) : Array.isArray(v) ? v.map(stored) : typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stored(x)])) : v);
const asStored = (n: FakeNode): void => { n.fills = stored(n.fills); n.effects = stored(n.effects); };

async function pluginCases(): Promise<void> {
  console.log("\nthe plugin:");
  {
    const w = await treeWorld();
    const angular = grad({ kind: "GRADIENT_ANGULAR", stops: [{ pos: 0.25, color: "#00000080" }, { pos: 1, color: "#ffffff" }], transform: [[0.5, 0.1, 0.2], [-0.1, 0.5, 0.3]], opacity: 0.5 });
    const r = await send(w, [tree({ name: "Hero", fills: [{ type: "solid", color: "#0f172a" }, angular], children: [{ text: "Hello", name: "Title", fills: [grad()] }] })]);
    const built = paint(named(w, "Hero"), "fills", 1);
    check(`a frame: the solid, then the gradient over it, each number as given (${r.error ?? JSON.stringify(built)})`, r.ok && paint(named(w, "Hero")).type === "SOLID"
      && same(built, { type: "GRADIENT_ANGULAR", gradientStops: [{ position: 0.25, color: { r: 0, g: 0, b: 0, a: 128 / 255 } }, { position: 1, color: { r: 1, g: 1, b: 1, a: 1 } }], gradientTransform: [[0.5, 0.1, 0.2], [-0.1, 0.5, 0.3]], opacity: 0.5 }));
    check("a text's letters", same(paint(named(w, "Title")), { type: "GRADIENT_LINEAR", gradientStops: STOPS, gradientTransform: RIGHT }));
    const p = await send(w, [{ op: "patch", nodeId: String(named(w, "Hero").id), set: { fills: [grad({ kind: "GRADIENT_RADIAL" })] } }]);
    check(`a patch replaces the paints with one (${p.error ?? "ok"})`, p.ok && paint(named(w, "Hero")).type === "GRADIENT_RADIAL" && (named(w, "Hero").fills as unknown[]).length === 1);
    const st = await send(w, [{ op: "createStyles", styles: [{ name: "Brand/Sunset", kind: "paint", set: { paints: [grad()] } }] }]);
    const style = ((await w.figma.getLocalPaintStylesAsync?.()) as FakeNode[] | undefined)?.find((s) => s.name === "Brand/Sunset");
    check(`a paint style (${st.error ?? "ok"})`, st.ok && same(paint(style, "paints"), { type: "GRADIENT_LINEAR", gradientStops: STOPS, gradientTransform: RIGHT }));
    const bound = await send(w, [{ ...tree({ name: "Bound", fills: [grad()], layout: { display: "flex" } }), bind: true }]);
    check(`\`bind: true\` leaves a gradient as it is, even beside a style with the same one (${bound.error ?? "ok"})`, bound.ok && paint(named(w, "Bound")).type === "GRADIENT_LINEAR" && !named(w, "Bound").fillStyleId);
    const was = JSON.stringify(named(w, "Hero").fills);
    const failed = await send(w, [{ op: "patch", nodeId: String(named(w, "Hero").id), set: { fills: [grad()] } }, { op: "setFill", nodeId: "nope:1", color: "#000000" }]);
    check("a batch that fails later puts the old gradient back", !failed.ok && JSON.stringify(named(w, "Hero").fills) === was);
  }
  {
    // A spec with no gradient builds what it always built.
    const w = await treeWorld();
    const r = await send(w, [tree({ name: "Plain", fills: [{ type: "solid", color: "#ff0000", opacity: 0.5 }] })]);
    check("a solid is built as before", r.ok && same(paint(named(w, "Plain")), { type: "SOLID", color: { r: 1, g: 0, b: 0 }, opacity: 0.5 }));
  }

  console.log("\na re-send, and the designer's own edits:");
  // Numbers a 32-bit float cannot hold: read back, none equals what was sent.
  const slanted = grad({ stops: [{ pos: 0.1, color: "#6366f1" }, { pos: 0.3333, color: "#12345678" }, { pos: 0.9, color: "#ec4899" }], transform: [[0.707107, 0.353553, -0.1], [-0.353553, 0.707107, 0.3]], opacity: 0.35 });
  const lifted = { ...shadow, offset: { x: 0.3, y: 1.7 }, radius: 3.3 };
  const card = (more: Spec = {}, title: Spec = {}): Spec => ({ key: "k", name: "S", children: [{ name: "Hero", handle: "h", fills: [slanted], effects: [lifted], children: [{ text: "Hello", name: "Title", handle: "t", fills: [slanted], effects: [lifted], ...title }], ...more }] });
  const asText: Spec = { key: "k", name: "S", children: [{ text: "Now a text", name: "Hero", handle: "h" }] };
  const world = async (): Promise<World> => { const w = await treeWorld(); const r = await send(w, [tree(card())]); if (!r.ok) throw new Error(String(r.error)); asStored(named(w, "Hero")); asStored(named(w, "Title")); return w; };
  const lost = (r: WriteResult): string => (r.warnings ?? []).filter((x) => /set by hand/.test(x)).join(" | ");
  {
    const w = await world();
    const hero = named(w, "Hero"), before = JSON.stringify([hero.fills, hero.effects]);
    const again = await send(w, [tree(card())]);
    check(`the same spec again: nothing written (${again.error ?? JSON.stringify(again.applied)})`, again.ok && again.applied[0]?.unchanged === true && JSON.stringify([hero.fills, hero.effects]) === before);
    const anew = await send(w, [tree(asText)]);
    check(`a gradient and a shadow nobody touched, read back as 32-bit floats, are not called the designer's when the layer goes (${lost(anew) || "nothing said"})`, anew.ok && named(w, "Hero").type === "TEXT" && lost(anew) === "");
  }
  const stopEdit = (n: FakeNode, i: number, f: (s: Spec) => Spec): void => { const p = paint(n); n.fills = [{ ...p, gradientStops: (p.gradientStops as Spec[]).map((s, k) => (k === i ? f(s) : s)) }]; };
  const edits: Array<[what: string, edit: (n: FakeNode) => void, said: string]> = [
    ["a stop's colour", (n) => { stopEdit(n, 0, (s) => ({ ...s, color: { r: 1, g: 0, b: 0, a: 1 } })); }, "colour"],
    ["a stop's opacity", (n) => { stopEdit(n, 0, (s) => ({ ...s, color: { ...(s.color as Spec), a: 0.5 } })); }, "colour"],
    ["a stop's place", (n) => { stopEdit(n, 1, (s) => ({ ...s, position: 0.5 })); }, "colour"],
    ["a stop bound to a variable", (n) => { stopEdit(n, 0, (s) => ({ ...s, boundVariables: { color: { type: "VARIABLE_ALIAS", id: "V:1" } } })); }, "colour"],
    ["a stop taken out", (n) => { const p = paint(n); n.fills = [{ ...p, gradientStops: (p.gradientStops as Spec[]).slice(1) }]; }, "colour"],
    ["its direction", (n) => { n.fills = [{ ...paint(n), gradientTransform: RIGHT }]; }, "colour"],
    ["its kind", (n) => { n.fills = [{ ...paint(n), type: "GRADIENT_RADIAL" }]; }, "colour"],
    ["its opacity", (n) => { n.fills = [{ ...paint(n), opacity: 1 }]; }, "colour"],
    ["a plain colour in its place", (n) => { n.fills = [{ type: "SOLID", color: { r: 1, g: 0, b: 0 } }]; }, "colour"],
    ["the shadow's blur", (n) => { n.effects = [{ ...((n.effects as Spec[])[0] ?? {}), radius: 20 }]; }, "effects"],
  ];
  for (const [what, edit, said] of edits) {
    const w = await world();
    const hero = named(w, "Hero");
    edit(hero);
    const mine = JSON.stringify([hero.fills, hero.effects]);
    const other = await send(w, [tree(card({}, { text: "Hello again" }))]);
    const kept = other.ok && named(w, "Hero") === hero && JSON.stringify([hero.fills, hero.effects]) === mine && named(w, "Title").characters === "Hello again";
    const anew = await send(w, [tree(asText)]);
    check(`${what} changed by hand: kept when the page changed elsewhere, named (${said}) when its layer is built anew (${lost(anew) || other.error || anew.error || "nothing said"})`, kept && anew.ok && lost(anew).includes("(" + said + ")"));
  }
  // The page changed the very field the designer changed: the new spec's is written, and the reply names the layer and field; their edit
  // to the other field of that layer stays (as for a plain colour: references/grammar.md, Keyed re-send).
  for (const [field, more, theirs] of [["fills", { fills: [grad({ kind: "GRADIENT_RADIAL" })] }, "effects"], ["effects", { effects: [{ ...lifted, radius: 9 }] }, "fills"]] as const) {
    const w = await world(), hero = named(w, "Hero");
    stopEdit(hero, 0, (s) => ({ ...s, color: { r: 1, g: 0, b: 0, a: 1 } }));
    hero.effects = [{ ...((hero.effects as Spec[])[0] ?? {}), radius: 20 }];
    const mine = JSON.stringify(hero[theirs]);
    const r = await send(w, [tree(card(more))]), said = r.applied[0]?.changed;
    const landed = field === "fills" ? paint(hero).type === "GRADIENT_RADIAL" : JSON.stringify(hero.effects).includes(`"radius":9`);
    check(`both changed by hand, the page changed its ${field} too: that lands and is named, their ${theirs} stay (${r.error ?? JSON.stringify(said)})`, r.ok && named(w, "Hero") === hero && landed && JSON.stringify(hero[theirs]) === mine && same(said, [{ id: hero.id, handle: "h", fields: [field] }]));
  }
  {
    // A text's own: carried over to the text built in its place, as a plain colour of theirs is.
    const w = await world();
    const title = named(w, "Title");
    stopEdit(title, 0, (s) => ({ ...s, color: { r: 1, g: 0, b: 0, a: 1 } }));
    const mine = JSON.stringify(title.fills);
    const r = await send(w, [tree(card({}, { truncate: true, autoResize: "truncate" }))]);
    check(`a text built anew carries the gradient the designer changed on it (${r.error ?? "ok"})`, r.ok && named(w, "Title") !== title && JSON.stringify(named(w, "Title").fills) === mine);
  }
  {
    // The card reads what the layer holds now.
    const w = await treeWorld({ extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
    const first = await send(w, [tree(card())]);
    asStored(named(w, "Hero"));
    await w.send({ type: "set-review-writes", on: true });
    const from = w.posted.length;
    const reply = send(w, [{ op: "patch", nodeId: String(named(w, "Hero").id), set: { fills: [grad()], effects: [] } }]);
    const up = (): PostedMessage | undefined => w.posted.slice(from).find((m) => m.type === "review");
    for (let i = 0; i < 400 && !up(); i++) await new Promise((r) => setTimeout(r, 0));
    const line = up()?.lines?.[0];
    const text = line ? lineText({ ...line, ops: [] }) : "(no card)";
    await w.send({ type: "review-answer", id: String(up()?.id), action: "reject" });
    const r = await reply;
    check(`the card names the old and the new gradient, and the shadow taken off (${text})`, first.ok && r.refused === "rejected"
      && text === "Layer 'Hero': fills linear gradient #6366f1 → #123456 at 47% → #ec4899, opacity 35% → linear gradient #6366f1 → #ec4899, effects drop_shadow #0000001a 0.3,1.7 3.3 -1 → none");
  }
  {
    const kinds: readonly GradientKind[] = GRADIENT_KINDS;
    check("the wire takes what the dry run takes", kinds.every((kind) => argsShapeError("write", { ops: [tree({ name: "A", fills: [grad({ kind })] })] }) === null));
  }
}

// ---- figma_write with a plugin of another age: it refuses a shape this server's own copy of the check takes
async function otherAgeCases(): Promise<void> {
  console.log("\na plugin of another age, through figma_write:");
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dt-gradients-")));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  for (const k of ["FIGMA_DAEMON_IDLE_MIN", "FIGMA_EXPORT_DIR", "FIGMA_BRIDGE_TOKEN_FILE", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR"]) delete env[k];
  const token = "write-gradients-token";
  Object.assign(env, {
    HOME: dir, USERPROFILE: dir, APPDATA: path.join(dir, "AppData"), TMPDIR: dir, TEMP: dir, TMP: dir,
    FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: token, MAX_MCP_OUTPUT_TOKENS: "", DT_TEST_EPHEMERAL_PORT: "1",
  });
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts")], env, cwd: dir, stderr: "pipe" });
  let stderr = "";
  transport.stderr?.on("data", (d: Buffer) => { stderr += String(d); });
  const client = new Client({ name: "write-gradients", version: "0.0.0" });
  const plugins: FakePlugin[] = [];
  try {
    await client.connect(transport);
    let port = 0;
    for (let i = 0; i < 400 && !port; i++) {
      const m = /\[bridge\] DT_TEST_EPHEMERAL_PORT: 8789 -> (\d+)/.exec(stderr);
      if (m) port = Number(m[1]); else await sleep(25);
    }
    check("the MCP server is up and its bridge is listening", port > 0);
    if (!port) { console.log(stderr); return; }
    // What the plugins answer: a write's shape refused in the words of a release from before gradients (0.3.1's).
    let refusal = "";
    const old = "ops[0].tree.fills[0].type: 'gradient' cannot be written yet (solid and image can). Nothing was changed.";
    for (const [file, pluginVersion] of [["Old", "0.3.1"], ["Unsaid", null], ["Same", BRIDGE_VERSION], ["Newer", "99.0.0"]] as const) {
      const p = fakePlugin(port, { token, hello: { instanceId: "fig-" + file, file, fileKey: null, page: "Page 1", pluginVersion },
        on: { write: () => fail("bad write args: " + refusal), writeImpact: () => fail("bad writeImpact args: " + refusal) } });
      plugins.push(p);
      await p.opened;
    }
    const call = async (file: string, answer: string, args: Spec): Promise<{ text: string; isError: boolean }> => {
      refusal = answer;
      const r = await client.callTool({ name: "figma_write", arguments: { client: file, ...args } });
      return { text: (r.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n"), isError: r.isError === true };
    };
    const ops = (fill: Spec, more: Spec = {}): WriteOp[] => [tree({ name: "Hero", fills: [fill], ...more })];
    const update = /older than this dtwin .*`dtwin plugin update`/;
    const older = await call("Old", old, { ops: ops(grad()) });
    check(`an older plugin's refusal keeps its own words and says to update the plugin (${older.text})`, older.isError && older.text.includes(old) && update.test(older.text) && older.text.split("Nothing was changed").length === 2);
    check("…so does one that reports no version, and one that reports this one's (code from before the change)", update.test((await call("Unsaid", old, { ops: ops(grad()) })).text) && update.test((await call("Same", old, { ops: ops(grad()) })).text));
    const newer = await call("Newer", old, { ops: ops(grad()) });
    check(`…one newer than this dtwin: dtwin is what to update (${newer.text})`, newer.isError && /newer than this dtwin/.test(newer.text) && !update.test(newer.text));
    const dry = await call("Old", old, { ops: ops(grad(), { key: "hero" }), dryRun: true });
    const said = JSON.parse(dry.text) as { invalid: number; note: string };
    check("…a dry run whose counts the plugin refused says so in its note", !dry.isError && said.invalid === 0 && update.test(said.note));
    const one = grad({ stops: [{ pos: 0, color: "#6366f1" }] });
    const wrong = String(writeOpError(ops(one)[0], 0));
    const real = await call("Old", wrong, { ops: ops(one) });
    check(`a real mistake in the spec gets no such sentence, whatever the plugin's version (${real.text})`, real.isError && real.text.includes(wrong) && !/dtwin plugin update|newer than/.test(real.text));
    plugins[0]?.close();
    const off = fakePlugin(port, { token, hello: { instanceId: "fig-off", file: "Other error", fileKey: null, page: "Page 1", pluginVersion: "0.3.1" }, on: { write: () => fail("the page could not be loaded") } });
    plugins.push(off);
    await off.opened;
    const other = await call("Other error", "", { ops: ops(grad()) });
    check(`…nor does an error that is not about the batch's shape (${other.text})`, other.isError && other.text.includes("could not be loaded") && !/dtwin plugin update/.test(other.text));
  } finally {
    for (const p of plugins) p.close();
    await client.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
await pluginCases();
await otherAgeCases();
report();

// The designer's own edits survive an agent's write (#285): what they change while a preview is on the canvas is kept,
// and named, when it is put back (figma-plugin/src/kept.ts, text-merge.ts); a keyed re-send keeps the words and colour
// they gave a text whose font it changes, and the siblings of a child it drops; Apply compares the file with the card
// again, and shows the card anew when a value changed. The designer's edits here are made straight on the fake's nodes,
// as someone in Figma would, while the card or the preview is up.
import type { WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import type { FakeNode, FakeVariable, PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
type Spec = Record<string, unknown>;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
const call = (n: FakeNode | undefined, m: string, ...args: unknown[]): unknown => { const f = n?.[m]; return typeof f === "function" ? (f as (...a: unknown[]) => unknown).apply(n, args) : undefined; };

async function tick(until: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
}
/** A file nobody reviews but the case, its window's box clear: a small write applies at once. */
async function reviewed(opts: Parameters<typeof treeWorld>[0] = {}): Promise<World> {
  const w = await treeWorld({ kit: true, ...opts, extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
  w.figma.viewport = { scrollAndZoomIntoView: () => {} };
  return w;
}
const send = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
/** Send `ops` and wait for its card. */
async function carded(w: World, ops: WriteOp[]) {
  const from = w.posted.length;
  const reply = send(w, ops);
  let done: WriteResult | undefined;
  void reply.then((r) => { done = r; });
  await tick(() => done !== undefined || w.posted.slice(from).some((m) => m.type === "review"));
  const card = w.posted.slice(from).find((m) => m.type === "review");
  if (!card) throw new Error("no card: " + JSON.stringify(done));
  return { reply, card, from };
}
const press = async (w: World, card: PostedMessage, action: string): Promise<void> => { await w.send({ type: "review-answer", id: String(card.id), action }); };
const stateOf = (w: World): PostedMessage | undefined => [...w.posted].reverse().find((m) => m.type === "review-state");
/** Preview `ops`, let the designer do `edit`, then Put back (or Reject). */
async function previewed(w: World, ops: WriteOp[], edit: () => void | Promise<void>, finish = "put-back"): Promise<{ r: WriteResult; said: string[] }> {
  const { reply, card } = await carded(w, ops);
  if (card.previewable !== true) throw new Error("the card offers no preview");
  await press(w, card, "preview");
  await tick(() => stateOf(w)?.state === "previewing" || w.posted.some((m) => m.type === "review-end" && m.id === card.id));
  if (stateOf(w)?.state !== "previewing") throw new Error("the preview did not land: " + JSON.stringify(await reply));
  await edit();
  const toasts = w.notified.length;
  await press(w, card, finish);
  await tick(() => w.posted.some((m) => m.type === "review-end" && m.id === card.id) || stateOf(w)?.state === "waiting");
  // Nothing was kept: the card is back to Apply / Reject.
  if (!w.posted.some((m) => m.type === "review-end" && m.id === card.id)) await press(w, card, "reject");
  return { r: await reply, said: w.notified.slice(toasts) };
}
const solid = (hex: string): unknown[] => [{ type: "SOLID", color: { r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 } }];
const hex = (n: FakeNode | undefined): string => {
  const p: unknown = Array.isArray(n?.fills) ? n.fills[0] : null;
  if (!isObj(p) || !isObj(p.color)) return Array.isArray(n?.fills) ? "none" : "mixed";
  return "#" + ["r", "g", "b"].map((k) => Math.round(Number((p.color as Record<string, unknown>)[k]) * 255).toString(16).padStart(2, "0")).join("");
};
const named = (w: World, name: string): FakeNode => { const n = w.alive().find((x) => x.name === name); if (!n) throw new Error("no layer '" + name + "'"); return n; };
const rule = (name: string, set: Spec): WriteOp => ({ op: "patchWhere", where: { name }, scope: "file", set });

export const cases: Case[] = [{
  name: "Put back: a rule changes a text's fill; the word the designer fixed meanwhile stays, the fill goes back (#285)",
  async run() {
    for (const rich of [false, true]) for (const finish of ["put-back", "reject"]) {
      const w = await reviewed({ rich });
      await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "Pay nwo", name: "Total" }] } }]);
      const t = named(w, "Total");
      const { r, said } = await previewed(w, [rule("Total", { fills: [{ type: "solid", color: "#ff0000" }] })], () => { t.characters = "Pay now"; }, finish);
      ok(`[KEEP] ${rich ? "per character, " : ""}${finish}: the fixed words stay, the fill is the old one (${String(t.characters)}, ${hex(t)})`, t.characters === "Pay now" && hex(t) === "#000000");
      ok(`[KEEP] …the reply names the text kept (${String(r.error)})`, r.ok === false && /'Total' \(n:\d+\) keeps its text “Pay now”, changed since/.test(r.error ?? "") && !/fill|colour/.test((r.error ?? "").split("could not all be put back")[1] ?? "x"));
      ok(`[KEEP] …and so does the designer's toast (${JSON.stringify(said)})`, said.some((s) => /put the preview back, but kept what you changed since: .*“Pay now”/.test(s)));
    }
  },
}, {
  name: "Put back: with nothing changed since, everything goes back and nothing is named (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "Row", box: { w: 300, h: 80 }, children: [{ text: "One two", name: "Total" }, { name: "Box", box: { w: 40, h: 40 } }] }] } }]);
    const t = named(w, "Total");
    call(t, "setRangeFills", 0, 3, solid("#00ff00"));
    const segs = (): string => JSON.stringify(call(t, "getStyledTextSegments", ["fills", "fontName", "fontSize"]));
    const before = segs();
    const { r } = await previewed(w, [rule("Total", { fills: [{ type: "solid", color: "#ff0000" }], text: "Three" }), rule("Row", { layout: { display: "flex" }, opacity: 0.5 })], () => {});
    ok(`[KEEP] a text of two colours, its words and fill patched: put back run by run (${segs()})`, segs() === before && t.characters === "One two");
    ok(`[KEEP] …and the frame; the reply is the plain refusal (${String(r.error)})`, named(w, "Row").layoutMode === "NONE" && named(w, "Row").opacity === 1 && r.refused === "rejected" && !/keeps|kept/.test(r.error ?? ""));
  },
}, {
  name: "Put back: a colour the designer gave part of a text, and a word they typed in a text of two colours (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "Hello world", name: "Two" }, { text: "Old words", name: "Words" }, { text: "Same", name: "Plain" }] } }]);
    const two = named(w, "Two"), words = named(w, "Words"), plain = named(w, "Plain");
    call(two, "setRangeFills", 6, 11, solid("#0000ff"));
    const colours = (n: FakeNode): string => (call(n, "getStyledTextSegments", ["fills"]) as Array<{ characters: string; fills: unknown }>).map((s) => s.characters + ":" + hex({ fills: s.fills })).join("|");
    const a = await previewed(w, [rule("Two", { fills: [{ type: "solid", color: "#ff0000" }] })], () => {
      // Typed in the middle: Figma keeps each character's formatting around it.
      const red = two.fills;
      two.characters = "Hello, world";
      two.fills = red;
    });
    ok(`[KEEP] both colours back around the comma they typed (${colours(two)})`, colours(two) === "Hello, :#000000|world:#0000ff" && /keeps its text/.test(a.r.error ?? ""));
    const b = await previewed(w, [rule("Words", { text: "New words" })], () => { call(words, "setRangeFills", 0, 3, solid("#00ff00")); });
    ok(`[KEEP] a word of the new text coloured by hand: that text stays, with its colour, and is named (${colours(words)}; ${String(b.r.error)})`,
      words.characters === "New words" && colours(words).startsWith("New:#00ff00") && /keeps its text “New words” and its colour/.test(b.r.error ?? ""));
    const c = await previewed(w, [rule("Plain", { text: "Other" })], () => { plain.fills = solid("#00ff00"); });
    ok(`[KEEP] the whole text recoloured: the old words come back in the designer's colour (${colours(plain)}; ${String(c.r.error)})`,
      plain.characters === "Same" && hex(plain) === "#00ff00" && /keeps its colour, changed since/.test(c.r.error ?? ""));
  },
}, {
  name: "Put back: a layout patch's children: a width the designer gave one stays, the rest goes back (#285)",
  async run() {
    const w = await reviewed();
    await send(w, [{ op: "createTree", tree: { name: "Row", box: { w: 300, h: 80 }, children: [{ name: "A", box: { w: 40, h: 40 }, x: 10, y: 20 }, { name: "B", box: { w: 50, h: 40 }, x: 90, y: 20 }, { name: "Gone", box: { w: 5, h: 5 } }] } }]);
    const row = named(w, "Row"), a = named(w, "A"), b = named(w, "B");
    const { r } = await previewed(w, [rule("Row", { layout: { display: "flex", gap: 12 } })], () => {
      call(a, "resize", 140, 40);
      call(named(w, "Gone"), "remove");
      row.itemSpacing = 30;
    });
    ok(`[KEEP] A keeps 140; B, the auto-layout and the places go back (${String(a.width)}, ${String(b.width)}, ${String(row.layoutMode)}, ${String(a.x)})`, a.width === 140 && b.width === 50 && row.layoutMode === "NONE" && a.x === 10 && b.x === 90);
    ok(`[KEEP] …the reply names the child and its width, and the gap (${String(r.error)})`, /'Row' \(n:\d+\) keeps its gap and its child 'A' \(n:\d+\) with its width 140, changed since/.test(r.error ?? "") && !/could not undo/.test(r.error ?? "") && row.itemSpacing === 30);
  },
}, {
  name: "Put back: an axis that hugs or fills is no edit; a frame made to fill is (#285)",
  async run() {
    const w = await reviewed();
    await send(w, [{ op: "createTree", tree: { name: "Col", box: { w: 300, h: 80 }, layout: { display: "flex", flexDirection: "column" }, children: [{ name: "Fills", box: { w: 40, h: 40 }, widthMode: "fill" }, { name: "Fixed", box: { w: 50, h: 40 } }] } }]);
    const fills = named(w, "Fills"), fixed = named(w, "Fixed");
    const { r } = await previewed(w, [rule("Col", { layout: { gap: 12 } })], () => {
      fills.width = 260; // the frame's width changed under it: Figma lays it out again
      fixed.layoutSizingHorizontal = "FILL";
      fixed.width = 300;
    });
    ok(`[KEEP] the one that fills follows its frame, unnamed; the one made to fill still does (${String(r.error)})`,
      fills.layoutSizingHorizontal === "FILL" && fills.width === 260 && fixed.layoutSizingHorizontal === "FILL" && /'Fixed' \(n:\d+\) with its width \(fill\)/.test(r.error ?? "") && !/'Fills'/.test(r.error ?? ""));
  },
}, {
  name: "Put back: two rules on one layer, the designer's value equal to the first one's: kept, said once (#285)",
  async run() {
    const w = await reviewed();
    await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "Box", radius: 2, fills: [{ type: "solid", color: "#111111" }] }] } }]);
    const box = named(w, "Box");
    const { r } = await previewed(w, [rule("Box", { fills: [{ type: "solid", color: "#ff0000" }], opacity: 0.5 }), rule("Box", { fills: [{ type: "solid", color: "#0000ff" }], radius: 9 })], () => { box.fills = solid("#ff0000"); });
    ok(`[KEEP] red stays, the rest goes back, one sentence (${hex(box)}, ${String(box.opacity)}, ${String(box.topLeftRadius)}; ${String(r.error)})`,
      hex(box) === "#ff0000" && box.opacity === 1 && box.topLeftRadius === 2 && (r.error ?? "").split("keeps its fill").length === 2);
  },
}, {
  name: "Put back: a variable's value and a style's field the designer changed stay, their other fields go back (#285)",
  async run() {
    const w = await reviewed();
    const made = await send(w, [{ op: "createVariables", collection: "Made", variables: [["brand", "color", "#111111"], ["ink", "color", "#222222"]] },
      { op: "createStyles", styles: [{ name: "Note", kind: "text", set: { size: 12 } }] }]);
    if (!made.ok) throw new Error(made.error);
    const v = Object.values(w.scene.variables).find((x) => x.name === "brand") as (FakeVariable & { setValueForMode(m: string, v: unknown): void }) | undefined;
    const st = w.scene.localStyles.text.find((x) => x.name === "Note");
    if (!v || !st) throw new Error("the variable or the style was not made");
    const mode = Object.keys(v.valuesByMode)[0] ?? "";
    const { r } = await previewed(w, [{ op: "setVariable", variable: "brand", value: "#ff0000" }, { op: "setStyle", style: "Note", set: { size: 20, description: "agent's" } }], () => {
      v.setValueForMode(mode, { r: 0, g: 1, b: 0, a: 1 });
      st.description = "mine";
    });
    const now = v.valuesByMode[mode];
    ok(`[KEEP] the variable's green and the description stay; the size goes back (${JSON.stringify(now)}, ${String(st.description)}, ${String(st.fontSize)})`, isObj(now) && now.g === 1 && st.description === "mine" && st.fontSize === 12);
    ok(`[KEEP] …both named (${String(r.error)})`, /the variable 'brand' keeps its value, changed since/.test(r.error ?? "") && /the style 'Note' keeps its description, changed since/.test(r.error ?? ""));
  },
}];

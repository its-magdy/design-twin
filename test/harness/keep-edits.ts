// The designer's own edits survive an agent's write (#285): what they change while a preview is on the canvas is kept,
// and named, when it is put back (figma-plugin/src/kept.ts, text-merge.ts); a keyed re-send keeps the words and colour
// they gave a text whose font it changes, and the siblings of a child it drops; Apply compares the file with the card
// again, and shows the card anew when a value changed. The designer's edits here are made straight on the fake's nodes,
// as someone in Figma would, while the card or the preview is up.
import fs from "node:fs";
import path from "node:path";
import type { WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { lineText } from "../../bridge/src/review-card.ts";
import { ok } from "../assert.ts";
import { keepsOldPaint, nodeChanged, type FakeNode, type FakeVariable, type PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

export type World = Awaited<ReturnType<typeof treeWorld>>;
type Spec = Record<string, unknown>;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
export const call = (n: FakeNode | undefined, m: string, ...args: unknown[]): unknown => { const f = n?.[m]; return typeof f === "function" ? (f as (...a: unknown[]) => unknown).apply(n, args) : undefined; };

export async function tick(until: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
}
/** A file nobody reviews but the case, its window's box clear: a small write applies at once. */
export async function reviewed(opts: Parameters<typeof treeWorld>[0] = {}): Promise<World> {
  const w = await treeWorld({ kit: true, ...opts, extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
  w.figma.viewport = { scrollAndZoomIntoView: () => {} };
  return w;
}
export const send = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
/** Send `ops` and wait for its card. */
export async function carded(w: World, ops: WriteOp[]) {
  const from = w.posted.length;
  const reply = send(w, ops);
  let done: WriteResult | undefined;
  void reply.then((r) => { done = r; });
  await tick(() => done !== undefined || w.posted.slice(from).some((m) => m.type === "review"));
  const card = w.posted.slice(from).find((m) => m.type === "review");
  if (!card) throw new Error("no card: " + JSON.stringify(done));
  return { reply, card, from };
}
/** The id the window has for `card` now: a card made anew has another (review.ts `shown`). */
const showing = (w: World, card: PostedMessage): string => String([...w.posted].reverse().find((m) => m.type === "review" && String(m.id).startsWith(String(card.id)))?.id);
/** Press a button of `card`, and wait until the plugin is done with it. */
export const press = async (w: World, card: PostedMessage, action: string): Promise<void> => {
  await w.send({ type: "review-answer", id: showing(w, card), action });
  await new Promise((r) => setTimeout(r, 0));
  await tick(() => { const m = [...w.posted].reverse().find((x) => (x.type === "review-state" || x.type === "review-end") && String(x.id).startsWith(String(card.id))); return !!m && (m.type === "review-end" || m.state !== "busy"); });
};
const stateOf = (w: World): PostedMessage | undefined => [...w.posted].reverse().find((m) => m.type === "review-state");
/** Preview `ops`, let the designer do `edit`, then Put back (or Reject). */
export async function previewed(w: World, ops: WriteOp[], edit: () => void | Promise<void>, finish = "put-back"): Promise<{ r: WriteResult; said: string[] }> {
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
export const solid = (hex: string): unknown[] => [{ type: "SOLID", color: { r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 } }];
export const hex = (n: FakeNode | undefined): string => {
  const p: unknown = Array.isArray(n?.fills) ? n.fills[0] : null;
  if (!isObj(p) || !isObj(p.color)) return Array.isArray(n?.fills) ? "none" : "mixed";
  return "#" + ["r", "g", "b"].map((k) => Math.round(Number((p.color as Record<string, unknown>)[k]) * 255).toString(16).padStart(2, "0")).join("");
};
export const named = (w: World, name: string): FakeNode => { const n = w.alive().find((x) => x.name === name); if (!n) throw new Error("no layer '" + name + "'"); return n; };
export const rule = (name: string, set: Spec): WriteOp => ({ op: "patchWhere", where: { name }, scope: "file", set });

/** Run `go` on a clock that moves 10 ms each time the plugin asks it; `at(n)` runs inside the n-th font load the update
 *  itself makes (not the ones made before the batch starts). Returns how many loads Figma was asked for, and those. */
const timed = async <T>(w: World, go: () => Promise<T>, at: (n: number) => void | Promise<void> = () => {}): Promise<{ loads: number; own: number; r: T }> => {
  const real = Date.now, load = w.figma.loadFontAsync;
  let now = real(), loads = 0, own = 0;
  Date.now = () => (now += 10);
  w.figma.loadFontAsync = async (f) => { loads++; if (/keepText|loadFontAgain|loadFontOrThrow/.test(new Error().stack ?? "")) await at(++own); return load?.(f); };
  try { const r = await go(); return { loads, own, r }; } finally { Date.now = real; if (load) w.figma.loadFontAsync = load; }
};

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
  name: "Put back: what is not quite back though nobody edited it is never called the designer's change; each kind has its own list (#527)",
  async run() {
    /** A box, and a frame locked to other proportions than its size's, which a plugin cannot set again. */
    const locked = async (): Promise<{ w: World; box: FakeNode }> => {
      const w = await reviewed({ grows: true, layout: true });
      await send(w, [{ op: "createTree", tree: { name: "S", box: { w: 400, h: 400 }, children: [{ name: "Locked", box: { w: 120, h: 60 } }, { name: "Box", box: { w: 40, h: 40 } }, { name: "T", text: "One" }] } }]);
      const f = w.raw(named(w, "Locked"));
      Object.assign(f, { targetAspectRatio: { x: 3, y: 1 }, lockAspectRatio() { f.targetAspectRatio = { x: f.width, y: f.height }; }, unlockAspectRatio() { f.targetAspectRatio = null; } });
      await w.send({ type: "set-review-writes", on: true });
      return { w, box: named(w, "Box") };
    };
    const off = "'Locked' \\([^)]*\\) is not quite as it was: it is locked to [^:.]*\\(3:1\\), which a plugin cannot set", kept = "'Box' \\([^)]*\\) keeps its opacity, changed since";
    const only = `, but not everything is quite as it was: ${off}\\.$`, both = (keeping: string): string => `, but ${keeping}: ${kept}\\. Not everything else is quite as it was: ${off}\\.$`;
    const ops = [rule("Locked", { box: { w: 10 } }), rule("Box", { opacity: 0.5 })];
    for (const finish of ["put-back", "reject"]) for (const what of ["nobody edits", "an edit too", "only an edit"]) {
      const { w, box } = await locked();
      const { r, said } = await previewed(w, what === "only an edit" ? ops.slice(1) : ops, () => { if (what !== "nobody edits") box.opacity = 0.3; }, finish);
      const card = "^Design Twin put the preview back" + (what === "nobody edits" ? only : what === "an edit too" ? both("kept what you changed since") : `, but kept what you changed since: ${kept}\\.$`);
      const reply = what === "only an edit" ? `^The preview of this write could not all be put back: ${kept}\\.$` : "^The preview of this write was put back" + (what === "nobody edits" ? only : both("what the designer changed since was kept"));
      ok(`[NOTES] ${finish}, ${what}: the designer is told so (${JSON.stringify(said)})`, said.length === 1 && new RegExp(card).test(String(said[0])));
      ok(`[NOTES] …and the agent (${String(r.error)})`, !r.ok && !r.applied.length && new RegExp(reply).test(r.error ?? ""));
    }
    // The approved write stopped by words typed as it ran: what had run is taken back, and the card shown anew says how.
    for (const edits of [false, true]) {
      const { w, box } = await locked();
      const { reply, card } = await carded(w, [...ops, rule("T", { text: "Two" })]);
      const load = w.figma.loadFontAsync;
      let on = false;
      w.figma.loadFontAsync = async (f) => { if (!on && /keepText/.test(new Error().stack ?? "")) { on = true; named(w, "T").characters = "Mine"; if (edits) box.opacity = 0.3; } return load?.(f); };
      await press(w, card, "apply");
      const note = String(stateOf(w)?.note);
      ok(`[NOTES] a write stopped as it ran, ${edits ? "an edit kept too" : "nothing else edited"}: the card says what is not quite back (${note})`, on && new RegExp(" What had started was taken back" + (edits ? both("kept what you changed since") : only)).test(note));
      await press(w, card, "reject");
      await reply;
    }
  },
}, {
  name: "Put back: a layer the write changed, moved by hand meanwhile, stays there and is named, though the write never moved it (#527)",
  async run() {
    const w = await reviewed();
    await send(w, [{ op: "createTree", tree: { name: "S", box: { w: 400, h: 400 }, children: [{ text: "One", name: "T", x: 10, y: 20 }, { name: "Box", box: { w: 40, h: 40 }, x: 90, y: 90 }] } }]);
    const t = named(w, "T"), box = named(w, "Box");
    const { r, said } = await previewed(w, [rule("T", { text: "Three" }), rule("Box", { box: { w: 60, h: 60 } })], () => { t.x = 60; t.y = 50; });
    ok(`[KEEP] the text stays at 60, 50 with its old words, the box goes back; the reply and the designer's line name the place (${[t.x, t.y, t.characters, box.width].join()}; ${String(r.error)})`,
      t.x === 60 && t.y === 50 && t.characters === "One" && box.width === 40 && /'T' \(n:\d+\) keeps its position, changed since/.test(r.error ?? "") && !/'Box'/.test(r.error ?? "") && said.some((x) => /keeps its position/.test(x)));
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
}, {
  name: "Keyed re-send: a font-size change keeps the words, the colour and the bold word the designer gave the text (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    const spec = (size: number, more: Spec = {}): Spec => ({ key: "k", name: "S", layout: { display: "flex", flexDirection: "column" }, children: [{ text: "Pay nwo", font: { size, ...more } }, { text: "Other", font: { size: 12 } }] });
    const first = await send(w, [{ op: "createTree", tree: spec(14) }]);
    const t = kids(named(w, "S"))[0];
    if (!first.ok || !t) throw new Error("not built: " + String(first.error));
    t.characters = "Pay now";
    t.fills = solid("#ff0000");
    await w.figma.loadFontAsync?.({ family: "Inter", style: "Bold" });
    call(t, "setRangeFontName", 4, 7, { family: "Inter", style: "Bold" });
    const fonts = (): string => (call(t, "getStyledTextSegments", ["fontName"]) as Array<{ characters: string; fontName: { style: string } }>).map((x) => x.characters + ":" + x.fontName.style).join("|");
    const r = await send(w, [{ op: "createTree", tree: spec(20) }]);
    ok(`[KEEP-RESEND] the same text at the new size, its words and colour the designer's (${String(t.characters)}, ${hex(t)}, ${String(t.fontSize)}, ${fonts()}; ${String(r.error)})`,
      r.ok && kids(named(w, "S"))[0] === t && t.removed === false && t.characters === "Pay now" && hex(t) === "#ff0000" && t.fontSize === 20 && fonts() === "Pay :Regular|now:Bold");
    ok(`[KEEP-RESEND] …the reply lists it as changed, not built anew (${JSON.stringify(r.applied[0])})`, JSON.stringify(r.applied[0]?.changed) === JSON.stringify([{ id: t.id, fields: ["font"] }]) && r.applied[0]?.created === undefined && r.applied[0]?.removed === undefined);
    // Every other font field, there and back.
    const full = { family: "Inter", weight: "Semi Bold", lineHeight: { unit: "px", value: 30 }, letterSpacing: { unit: "px", value: 1 }, case: "upper", decoration: "underline", align: "center", valign: "bottom" };
    const all = await send(w, [{ op: "createTree", tree: spec(20, full) }]);
    const read = (): string => JSON.stringify([t.fontName, t.lineHeight, t.letterSpacing, t.textCase, t.textDecoration, t.textAlignHorizontal, t.textAlignVertical, t.characters, hex(t)]);
    ok(`[KEEP-RESEND] every font field is set in place (${read()}; ${String(all.error)})`, all.ok && read() === JSON.stringify([{ family: "Inter", style: "Semi Bold" }, { unit: "PIXELS", value: 30 }, { unit: "PIXELS", value: 1 }, "UPPER", "UNDERLINE", "CENTER", "BOTTOM", "Pay now", "#ff0000"]));
    await send(w, [{ op: "createTree", tree: spec(20) }]);
    ok(`[KEEP-RESEND] …and back to a new text's when the spec drops them (${read()})`, read() === JSON.stringify([{ family: "Inter", style: "Regular" }, { unit: "AUTO" }, { unit: "PERCENT", value: 0 }, "ORIGINAL", "NONE", "LEFT", "TOP", "Pay now", "#ff0000"]));
    // A later op fails: the font goes back, the designer's words with it untouched.
    const failed = await send(w, [{ op: "createTree", tree: spec(40) }, { op: "setFill", nodeId: "gone:1", color: "#fff" }]);
    ok(`[KEEP-RESEND] a batch that fails puts the size back (${String(t.fontSize)}; ${String(failed.error)})`, !failed.ok && t.fontSize === 20 && t.characters === "Pay now" && !/keeps/.test(failed.error ?? ""));
  },
}, {
  name: "Keyed re-send: a text that has to be built anew takes the designer's words and colour with it, and the reply says so (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    const spec = (more: Spec): Spec => ({ key: "k", name: "S", children: [{ text: "Pay nwo", name: "Total", handle: "t", box: { w: 100, h: 20 }, ...more }] });
    await send(w, [{ op: "createTree", tree: spec({}) }]);
    const t = named(w, "Total");
    t.characters = "Pay now";
    t.fills = solid("#ff0000");
    const r = await send(w, [{ op: "createTree", tree: spec({ truncate: true, autoResize: "truncate" }) }]);
    const n = named(w, "Total");
    ok(`[KEEP-RESEND] truncation added: a new text with the old one's words and colour (${String(n.characters)}, ${hex(n)}; ${String(r.error)})`, r.ok && n !== t && n.characters === "Pay now" && hex(n) === "#ff0000");
    ok(`[KEEP-RESEND] …said (${JSON.stringify(r.warnings)})`, (r.warnings ?? []).some((x) => /tree\.children\[0\] \(n:\d+, `truncate` changed\): 'Total' is built anew; it keeps the words “Pay now” and the colour the designer gave it by hand$/.test(x)));
    const again = await send(w, [{ op: "createTree", tree: spec({ truncate: true, autoResize: "truncate" }) }]);
    ok("[KEEP-RESEND] …and still theirs at the next re-send", again.ok && again.applied[0]?.unchanged === true && n.characters === "Pay now");
    const runs = await send(w, [{ op: "createTree", tree: spec({ text: undefined, runs: [{ text: "Pay " }, { text: "nwo", font: { weight: "Bold" } }] }) }]);
    ok(`[KEEP-RESEND] runs over the old words: refused, naming the words now, nothing changed (${String(runs.error)})`, !runs.ok && /changed by hand to “Pay now”/.test(runs.error ?? "") && named(w, "Total") === n && n.characters === "Pay now");
    const newWords = await send(w, [{ op: "createTree", tree: spec({ text: "Total due", truncate: true, autoResize: "truncate", maxLines: 2 }) }]);
    ok(`[KEEP-RESEND] a spec that changes the words itself: its words, the designer's colour (${String(named(w, "Total").characters)})`, newWords.ok && named(w, "Total").characters === "Total due" && hex(named(w, "Total")) === "#ff0000");
  },
}, {
  name: "Keyed re-send: a child dropped leaves its same-named and unnamed siblings as they are, the designer's edits on the right ones (#285)",
  async run() {
    const w = await reviewed();
    const row = (title: string, size: number): Spec => ({ name: "Row", layout: { display: "flex" }, children: [{ text: title, font: { size } }] });
    const spec = (rows: Spec[]): Spec => ({ key: "k", name: "List", layout: { display: "flex", flexDirection: "column" }, children: rows });
    await send(w, [{ op: "createTree", tree: spec([row("Coffee", 12), row("Tea", 14), row("Cocoa", 16)]) }]);
    const list = named(w, "List");
    const [coffee, tea, cocoa] = kids(list);
    const teaText = kids(tea)[0];
    if (!teaText) throw new Error("no text");
    teaText.characters = "Green tea";
    teaText.fills = solid("#ff0000");
    const r = await send(w, [{ op: "createTree", tree: spec([row("Tea", 14), row("Cocoa", 16)]) }]);
    ok(`[KEEP-RESEND] the first row dropped: the others are the same layers, untouched (${JSON.stringify(r.applied[0])}; ${String(r.error)})`,
      r.ok && coffee?.removed === true && kids(list)[0] === tea && kids(list)[1] === cocoa && kids(tea)[0] === teaText && r.applied[0]?.removed === 2 && r.applied[0]?.changed === undefined && r.applied[0]?.created === undefined);
    ok(`[KEEP-RESEND] …the designer's words and colour still on theirs (${String(teaText.characters)}, ${String(kids(cocoa)[0]?.characters)})`, teaText.characters === "Green tea" && hex(teaText) === "#ff0000" && kids(cocoa)[0]?.characters === "Cocoa" && hex(kids(cocoa)[0]) === "#000000");
  },
}, {
  name: "Keyed re-send: unnamed texts that could be either of two, one changed by hand: refused, saying how to tell them apart (#285)",
  async run() {
    const w = await reviewed();
    const spec = (texts: Spec[]): Spec => ({ key: "k", name: "Form", children: texts });
    await send(w, [{ op: "createTree", tree: spec([{ text: "Email" }, { text: "Phone" }]) }]);
    const form = named(w, "Form");
    const [email, phone] = kids(form);
    if (!email || !phone) throw new Error("not built");
    phone.fills = solid("#ff0000");
    const r = await send(w, [{ op: "createTree", tree: spec([{ text: "Address" }]) }]);
    ok(`[KEEP-RESEND] refused, both named, nothing changed (${String(r.error)})`,
      !r.ok && /tree\.children\[0\] could be any of '[^']*' \(n:\d+\), '[^']*' \(n:\d+\), and the designer changed one of them by hand/.test(r.error ?? "") && /with a `handle` on each/.test(r.error ?? "") && kids(form).length === 2 && phone.characters === "Phone");
    const step = await send(w, [{ op: "createTree", tree: spec([{ text: "Email", handle: "email" }, { text: "Phone", handle: "phone" }]) }]);
    const then = await send(w, [{ op: "createTree", tree: spec([{ text: "Address", handle: "email" }]) }]);
    ok(`[KEEP-RESEND] the two steps it names: handles first (nothing changes), then the update lands on the one meant (${JSON.stringify(step.applied[0])}; ${String(then.error)})`,
      step.ok && step.applied[0]?.changed === undefined && then.ok && kids(form)[0] === email && email.characters === "Address" && hex(email) === "#000000" && phone.removed === true);
    // A lone text with other words is the same one: its colour stays, and the reply says why.
    const w2 = await reviewed();
    await send(w2, [{ op: "createTree", tree: spec([{ text: "Hello" }]) }]);
    const hello = kids(named(w2, "Form"))[0];
    if (hello) hello.fills = solid("#ff0000");
    const one = await send(w2, [{ op: "createTree", tree: spec([{ text: "Goodbye" }]) }]);
    ok(`[KEEP-RESEND] a lone text rewritten: in place, its colour kept, and said (${JSON.stringify(one.warnings)})`, one.ok && hello?.characters === "Goodbye" && hex(hello) === "#ff0000" && (one.warnings ?? []).some((x) => /was taken for this child by its place alone/.test(x)));
  },
}, {
  name: "Keyed re-send: a layer moved to another frame before it is never built again without the designer's changes (#372)",
  async run() {
    const T: Spec = { text: "Total", name: "T" };
    const A: Spec = { name: "A", children: [{ name: "In A", children: [{ text: "Deep" }] }] };
    const B: Spec = { name: "B", children: [{ text: "Note", name: "Note" }] };
    const S = (...children: Spec[]): { op: "createTree"; tree: Spec } => ({ op: "createTree", tree: { key: "k", name: "S", children } });
    const into = (n: FakeNode, f: FakeNode): void => { (f.appendChild as (c: FakeNode) => void)(n); };
    const world = async (first: { op: "createTree"; tree: Spec }) => {
      const w = await reviewed();
      const r = await send(w, [first]);
      if (!r.ok) throw new Error(String(r.error));
      return w;
    };
    const state = (w: Awaited<ReturnType<typeof reviewed>>): string => JSON.stringify((function read(n: FakeNode): unknown { return [n.id, n.name, n.characters, kids(n).map(read)]; })(named(w, "S")));
    const older = (w: Awaited<ReturnType<typeof reviewed>>): void => { (function wipe(n: FakeNode): void { (n.setPluginData as (k: string, v: string) => void)("dtwin.parent", ""); kids(n).forEach(wipe); })(named(w, "S")); };

    for (const handle of [false, true]) for (const old of [false, true]) for (const [what, where, next] of [
      ["the frame it is in is dropped", "A", (t: Spec) => S(t, B)],
      ["a frame below it is, with it inside", "In A", (t: Spec) => S(t, B)],
      ["the frame it is in stays", "B", (t: Spec) => S(A, t, B)],
      ["the spec is the same", "A", (t: Spec) => S(A, t, B)],
    ] as Array<[string, string, (t: Spec) => { op: "createTree"; tree: Spec }]>) {
      const t = handle ? { ...T, handle: "t" } : T;
      const w = await world(S(A, t, B));
      const n = named(w, "T");
      n.characters = "Total due";
      into(n, named(w, where));
      if (old) older(w);
      const was = state(w);
      const r = await send(w, [next(t)]);
      const said = `${what}${handle ? ", with a handle" : ""}${old ? ", built by an older plugin" : ""}`;
      ok(`[KEEP-RESEND] moved and edited; ${said}: refused, nothing changed (${String(r.error)})`,
        !r.ok && r.applied.length === 0 && state(w) === was && new RegExp("tree\\.children\\[\\d\\]: 'T' \\(n:\\d+\\) is in '" + where + "' \\(n:\\d+\\) now, not in 'S'").test(r.error ?? ""));
      const op = /`(\{op: "move".*?\})`/.exec(r.error ?? "")?.[1] ?? "";
      const [nodeId, parentId] = [...op.matchAll(/Id: "([^"]+)"/g)].map((m) => m[1] ?? "");
      const back = await send(w, [{ op: "move", nodeId: nodeId ?? "", parentId: parentId ?? "" }]);
      const again = await send(w, [next(t)]);
      ok(`[KEEP-RESEND] …the move the error names, then the same spec: it keeps its id and words (${String(back.error ?? again.error)})`,
        back.ok && again.ok && named(w, "T") === n && n.removed !== true && n.characters === "Total due" && n.parent === named(w, "S"));
    }

    // An edit on a layer inside the moved one.
    const card: Spec = { name: "Card", children: [{ text: "Hi", name: "Hi" }, { text: "Bye", name: "Bye" }] };
    for (const [edit, next, refused] of [["Hi", card, true], ["Hi", { ...card, children: [{ text: "Bye", name: "Bye" }] }, false]] as Array<[string, Spec, boolean]>) {
      const w = await world(S(A, card));
      named(w, edit).characters = "Mine";
      into(named(w, "Card"), named(w, "A"));
      const r = await send(w, [S(next)]);
      ok(`[KEEP-RESEND] a frame moved, a layer in it edited, which the new spec ${refused ? "has: refused" : "drops: it lands"} (${String(r.error)})`, r.ok === !refused && (!refused || /'Card' .* is in 'A'/.test(r.error ?? "")));
    }

    // Moved with no change that can be told: built again as before, and said.
    {
      const w = await world(S(A, T, B));
      const n = named(w, "T");
      into(n, named(w, "A"));
      const r = await send(w, [S(T, B)]);
      ok(`[KEEP-RESEND] moved, not edited: built again in its frame, and said (${JSON.stringify(r.warnings)}; ${String(r.error)})`, r.ok && !w.alive().includes(n) && kids(named(w, "S")).map((c) => c.name).join() === "T,B" && (r.warnings ?? []).some((x) => /'T' \(n:\d+\) is in 'A' .* now, not in 'S' .*built again there/.test(x)));
      const quiet = await send(w, [S(T, B)]);
      ok(`[KEEP-RESEND] …and the next one is an ordinary re-send (${JSON.stringify(quiet)})`, quiet.ok && quiet.applied[0]?.unchanged === true && !(quiet.warnings ?? []).some((x) => /not in/.test(x)));
    }

    // The spec takes the designer's move over: the layer is where it belongs, and stays so.
    for (const t of [T, { ...T, handle: "t" }]) {
      const w = await world(S(A, t, B));
      const n = named(w, "T");
      n.characters = "Total due";
      into(n, named(w, "B"));
      const adopted = { ...B, children: [...(B.children as Spec[]), t] };
      const r = await send(w, [S(adopted)]);
      const then = await send(w, [S(adopted)]);
      ok(`[KEEP-RESEND] the new spec has it where it was moved to: kept there, edit and all (${String(r.error ?? then.error)})`, r.ok && then.ok && then.applied[0]?.unchanged === true && named(w, "T") === n && n.characters === "Total due" && n.parent === named(w, "B") && !(r.warnings ?? []).some((x) => /not in/.test(x)));
    }

    // Ordinary re-sends: what the design dropped goes, edited or moved or not, and what it changed is set in place.
    const plain: Array<[string, (w: Awaited<ReturnType<typeof reviewed>>) => void, Spec[], string]> = [
      ["an edited layer the spec drops, moved into a frame it drops too", (w) => { named(w, "T").characters = "Mine"; into(named(w, "T"), named(w, "A")); }, [B], "B"],
      ["an edited layer the spec drops, moved into a frame that stays", (w) => { named(w, "T").characters = "Mine"; into(named(w, "T"), named(w, "B")); }, [A, B], "A,B"],
      ["an edited layer of a dropped frame, with one of that name new elsewhere", (w) => { named(w, "Note").characters = "Mine"; }, [A, T, { text: "Other words", name: "Note" }], "A,T,Note"],
      ["an edited layer that was not moved", (w) => { named(w, "T").characters = "Mine"; }, [{ ...T, opacity: 0.5 }, B], "T,B"],
    ];
    for (const [what, edit, next, left] of plain) {
      const w = await world(S(A, T, B));
      const t = named(w, "T");
      edit(w);
      const r = await send(w, [S(...next)]);
      const names = kids(named(w, "S")).map((c) => c.name).join();
      ok(`[KEEP-RESEND] ordinary: ${what} (${names}; ${String(r.error)})`, r.ok && names === left && !(r.warnings ?? []).some((x) => /not in/.test(x)) && (what !== "an edited layer that was not moved" || (named(w, "T") === t && t.characters === "Mine" && t.opacity === 0.5)));
    }

    const fails = async (w: Awaited<ReturnType<typeof reviewed>>, what: string, op: { op: "createTree"; tree: Spec }, error: RegExp): Promise<void> => {
      const was = state(w);
      const r = await send(w, [op]);
      ok(`[KEEP-RESEND] ${what}: refused, nothing changed (${String(r.error)})`, !r.ok && state(w) === was && error.test(r.error ?? ""));
    };
    // B out of A, then A into B: both go back at once.
    {
      const first = S({ name: "A", children: [{ name: "B", children: [{ name: "C", children: [T] }] }] });
      const w = await world(first);
      named(w, "T").characters = "Total due";
      into(named(w, "C"), named(w, "S"));
      into(named(w, "B"), named(w, "C"));
      into(named(w, "A"), named(w, "B"));
      await fails(w, "three nested frames turned round, a layer in them edited", first, /'A' .* is in 'B' .* now, not in 'S'.*'B' .* is in 'C' .* now, not in 'A'.*'C' .* is in 'S' .* now, not in 'B'/s);
      const moves = [...String((await send(w, [first])).error).matchAll(/nodeId: "([^"]+)", parentId: "([^"]+)"/g)].map((m): WriteOp => ({ op: "move", nodeId: String(m[1]), parentId: String(m[2]) }));
      for (const m of moves) { const r = await send(w, [m]); if (!r.ok) ok(`[KEEP-RESEND] …its moves run in the order it lists them (${String(r.error)})`, false); }
      const r = await send(w, [first]);
      ok(`[KEEP-RESEND] …the moves it names, in their order, then the spec: the edit is there (${moves.length}; ${String(r.error)})`, moves.length === 3 && r.ok && named(w, "T").characters === "Total due" && named(w, "C").parent === named(w, "B") && named(w, "B").parent === named(w, "A"));
    }
    // Moved by an op of the batch that re-sends the design: the frame on record is still the design's.
    {
      const first = S({ ...A, children: [T] }, B);
      const w = await world(first);
      const n = named(w, "T");
      n.characters = "Total due";
      const both = await send(w, [{ op: "move", nodeId: String(n.id), parentId: String(named(w, "B").id) }, first]);
      if (!both.ok) throw new Error(String(both.error));
      await fails(w, "moved by the batch of the last re-send", first, /'T' .* is in 'B' .* now, not in 'A'/);
    }
    // The frame it was in deleted since: the way the error names keeps it.
    for (const t of [T, { ...T, handle: "t" }]) {
      const first = S({ name: "A", children: [t] }, B);
      const w = await world(first);
      const n = named(w, "T");
      n.characters = "Total due";
      into(n, named(w, "B"));
      call(named(w, "A"), "remove");
      await fails(w, "moved, and its frame deleted", first, /'T' .* is in 'B' .* now, not where the spec has it.*the frame it was in is gone, so send the spec with this layer where it is now/);
      const r = await send(w, [S({ name: "A" }, { ...B, children: [...(B.children as Spec[]), t] })]);
      ok(`[KEEP-RESEND] …the spec with the layer where it is now: kept, edit and all (${String(r.error)})`, r.ok && named(w, "T") === n && n.characters === "Total due");
    }
    // Its frame deleted, and the spec changed: known by its name in a frame built again, never in one that stays.
    for (const [what, home, next, refused] of [
      ["its frame is built again, its words changed", { name: "C" }, [{ name: "A", children: [{ ...T, text: "Sum" }] }, B, { name: "C" }], true],
      ["a layer that is now a frame holds it", { name: "C", text: "x", handle: "c" }, [B, { name: "C", handle: "c", children: [T] }], true],
      ["dropped, with another of its name new in a frame that stays", { name: "C" }, [B, { name: "C", children: [{ text: "Unrelated words", name: "T" }] }], false],
      ["dropped, with another of its name in a frame that takes a text's place", { name: "C", text: "x", handle: "c" }, [B, { name: "C", handle: "c", children: [{ text: "Unrelated words", name: "T" }] }], false],
    ] as Array<[string, Spec, Spec[], boolean]>) {
      const w = await world(S({ name: "A", children: [T] }, B, home));
      const n = named(w, "T");
      n.characters = "Total due";
      into(n, named(w, "B"));
      call(named(w, "A"), "remove");
      if (refused) { await fails(w, "moved, its frame deleted; " + what, S(...next), /'T' .* is in 'B' .* now, not where the spec has it/); continue; }
      const r = await send(w, [S(...next)]);
      ok(`[KEEP-RESEND] moved, its frame deleted; ${what}: it lands (${String(r.error)})`, r.ok && !w.alive().includes(n) && named(w, "T").characters === "Unrelated words");
    }
    // Into a copy, whose own layers have no spec: a group's, and a frame's.
    for (const kind of ["group", "frame"]) {
      const w = await reviewed();
      const drawn = await send(w, [{ op: "createTree", tree: { name: "Drawn", children: [{ name: "Shape" }] } }]);
      const src = named(w, "Drawn");
      if (!drawn.ok) throw new Error(String(drawn.error));
      if (kind === "group") src.type = "GROUP";
      const copy: Spec = { clone: String(src.id), name: "Copy" };
      const first = await send(w, [S({ ...A, children: [T] }, copy)]);
      if (!first.ok) throw new Error(String(first.error));
      const n = named(w, "T");
      n.characters = "Total due";
      into(n, named(w, "Copy"));
      await fails(w, `moved into a copied ${kind} the spec drops (${String(named(w, "Copy").type)})`, S({ ...A, children: [T] }), /'T' .* is in 'Copy' .* now, not in 'A'/);
    }
    // Results of an older plugin, with no record: nothing moved is never taken for a move, and a move is said.
    {
      const w = await world(S({ name: "A", children: [T] }, { name: "B", children: [T] }));
      const mine = kids(named(w, "B"))[0];
      if (mine) mine.characters = "Mine";
      older(w);
      const r = await send(w, [S({ name: "A", children: [T, T] })]);
      ok(`[KEEP-RESEND] older plugin, ordinary: a frame dropped with an edited twin of a layer added elsewhere: it lands (${String(r.error)})`, r.ok && kids(named(w, "A")).length === 2 && !w.alive().some((x) => x.name === "B"));
      const first = S({ ...A, children: [T] }, B);
      const v = await world(first);
      into(named(v, "T"), named(v, "B"));
      older(v);
      const said = await send(v, [first]);
      ok(`[KEEP-RESEND] older plugin, moved and not edited: built again, and said (${JSON.stringify(said.warnings)}; ${String(said.error)})`, said.ok && (said.warnings ?? []).some((x) => /'T' .* is in 'B' .* now, not in 'A'/.test(x)));
    }

    // A batch that fails puts the records back: the next re-send still knows where the layer was built.
    {
      const w = await world(S(A, T, B));
      const n = named(w, "T");
      n.characters = "Total due";
      into(n, named(w, "B"));
      const failed = await send(w, [S({ ...B, children: [...(B.children as Spec[]), T] }), { op: "setFill", nodeId: "gone:1", color: "#fff" }]);
      const r = await send(w, [S(T, B)]);
      ok(`[KEEP-RESEND] after a batch that failed: still refused (${String(r.error)})`, !failed.ok && !r.ok && /'T' .* is in 'B'/.test(r.error ?? "") && n.characters === "Total due");
    }
  },
}, {
  name: "Keyed re-send: a layer the design itself moves to another frame is never built again without the designer's changes (#378)",
  async run() {
    const T: Spec = { text: "Total", name: "T" };
    const A: Spec = { name: "A", children: [{ text: "Deep", name: "Deep" }] };
    const inA = (...t: Spec[]): Spec => ({ ...A, children: [...(A.children as Spec[]), ...t] });
    const S = (...children: Spec[]): { op: "createTree"; tree: Spec } => ({ op: "createTree", tree: { key: "k", name: "S", children } });
    const world = async (first: { op: "createTree"; tree: Spec }) => {
      const w = await reviewed();
      const r = await send(w, [first]);
      if (!r.ok) throw new Error(String(r.error));
      return w;
    };
    const state = (w: World): string => JSON.stringify((function read(n: FakeNode): unknown { return [n.id, n.name, n.characters, kids(n).map(read)]; })(named(w, "S")));
    const text = (w: World, words: string): FakeNode => { const n = w.alive().filter((x) => x.characters === words); if (n.length !== 1 || !n[0]) throw new Error(`${n.length} of ${words}`); return n[0]; };
    const refused = async (w: World, what: string, op: { op: "createTree"; tree: Spec }, error: RegExp): Promise<string> => {
      const was = state(w);
      const r = await send(w, [op]);
      ok(`[KEEP-MOVED] ${what}: refused, nothing changed (${String(r.error)})`, !r.ok && r.applied.length === 0 && state(w) === was && error.test(r.error ?? ""));
      return r.error ?? "";
    };
    /** Run the moves an error names, each in a write of its own. */
    const moves = async (w: World, error: string): Promise<number> => {
      const ms = [...error.matchAll(/nodeId: "([^"]+)", parentId: "([^"]+)"/g)];
      for (const m of ms) { const r = await send(w, [{ op: "move", nodeId: String(m[1]), parentId: String(m[2]) }]); if (!r.ok) throw new Error(String(r.error)); }
      return ms.length;
    };

    // Into a frame that stays: with a handle, without one, at another position there, unnamed, and with a handle it had not.
    const { name: _, ...bare } = T;
    for (const [what, before, after] of [
      ["same spec", T, T],
      ["a handle", { ...T, handle: "t" }, { ...T, handle: "t" }],
      ["a handle, and changed by the spec too", { ...T, handle: "t" }, { ...T, handle: "t", opacity: 0.5 }],
      ["at another position", { ...T, x: 10, y: 20 }, { ...T, x: 4, y: 8 }],
      ["no name", bare, bare],
      ["a handle it had not", T, { ...T, handle: "t" }],
    ] as Array<[string, Spec, Spec]>) {
      const w = await world(S(A, before));
      const n = text(w, "Total");
      n.characters = "Total due";
      const next = S(inA(after));
      const error = await refused(w, `edited, then moved into another frame by the spec (${what})`, next, /^.*tree\.children\[0\]\.children\[1\]: the spec has '.*' \(n:\d+\) in 'A' \(n:\d+\) now, not in 'S' \(n:\d+\), and it was changed by hand/);
      const did = await moves(w, error);
      const r = await send(w, [next]);
      const then = await send(w, [next]);
      ok(`[KEEP-MOVED] …the move the error names, then the same spec: it keeps its id and words (${what}; ${String(r.error ?? then.error)})`,
        did === 1 && r.ok && then.ok && then.applied[0]?.unchanged === true && n.removed !== true && n.characters === "Total due" && n.parent === named(w, "A") && kids(named(w, "S")).length === 1 && kids(named(w, "A")).length === 2 && !(r.warnings ?? []).some((x) => /not in/.test(x)));
    }

    // Into a new frame around it, whatever the matcher makes of that frame; the way the error gives.
    for (const [what, t, wrap] of [
      ["named", T, (...c: Spec[]) => ({ name: "Wrap", children: c })],
      ["no names", bare, (...c: Spec[]) => ({ children: c })],
      ["the wrapper takes the layer's name", T, (...c: Spec[]) => ({ name: "T", children: c })],
      ["a handle", { ...bare, handle: "t" }, (...c: Spec[]) => ({ children: c })],
    ] as Array<[string, Spec, (...c: Spec[]) => Spec]>) {
      const w = await world(S(t));
      const n = text(w, "Total");
      n.characters = "Total due";
      const next = S(wrap(t));
      await refused(w, `edited, then wrapped in a new frame by the spec (${what})`, next, /tree\.children\[0\]\.children\[0\]: the spec has '.*' \(n:\d+\) in a new frame now, not in 'S' .*send the spec first with the new frame but each layer these errors name still where it is/);
      const first = await send(w, [S(wrap(), t)]);
      const frame = kids(named(w, "S")).find((c) => c.type === "FRAME");
      const move = await send(w, [{ op: "move", nodeId: String(n.id), parentId: String(frame?.id) }]);
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the way the error names: it keeps its id and words (${what}; ${String(first.error ?? move.error ?? r.error)})`, first.ok && move.ok && r.ok && n.removed !== true && n.characters === "Total due" && n.parent === frame && kids(named(w, "S")).length === 1 && kids(frame).length === 1);
    }

    // A frame moved with the edited layer in it: the frame is named, once, also when nothing tells the layer in it apart.
    const card: Spec = { name: "Card", children: [{ text: "Item" }, { text: "Item" }] };
    {
      const w = await world(S(A, card));
      const n = kids(named(w, "Card"))[1];
      if (!n) throw new Error("no item");
      n.characters = "Mine";
      const next = S(inA(card));
      const error = await refused(w, "an edited layer in a frame the spec moves", next, /the spec has 'Card' \(n:\d+\) in 'A' .* \(or a layer in it was\)/);
      const did = await moves(w, error);
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the move the error names: the edit is there (${did}; ${String(r.error)})`, did === 1 && r.ok && n.removed !== true && n.characters === "Mine" && named(w, "Card").parent === named(w, "A"));
    }
    // A frame with a handle, whose spec changed: refused when the edited layer is still in it, not when that one is dropped.
    for (const [what, left, stays] of [["it still has the edited layer", [{ text: "One" }, { text: "New one" }], true], ["it drops the edited layer", [{ text: "Three" }], false]] as Array<[string, Spec[], boolean]>) {
      const w = await world(S(A, { name: "Card", handle: "c", children: [{ text: "One" }, { text: "Three" }] }));
      text(w, "One").characters = "Mine";
      const next = S(inA({ name: "Card", handle: "c", children: left }));
      if (stays) await refused(w, `a frame with a handle moved and changed; ${what}`, next, /the spec has 'Card'/);
      else { const r = await send(w, [next]); ok(`[KEEP-MOVED] a frame with a handle moved and changed; ${what}: it lands (${String(r.error)})`, r.ok); }
    }
    // Each layer told on its own too: still only the frame, whose move takes the layer with it.
    {
      const w = await world(S(A, { name: "Card", children: [T, { text: "Other", name: "Other" }] }));
      named(w, "T").characters = "Mine";
      const e = await refused(w, "an edited layer that can be told, in a frame the spec moves", S(inA({ name: "Card", children: [T, { text: "Other", name: "Other" }] })), /the spec has 'Card'/);
      ok(`[KEEP-MOVED] …only the frame is named (${e.split("the spec has '").length - 1})`, e.split("the spec has '").length === 2);
    }
    // Out of a frame the spec drops, into the one around it.
    {
      const w = await world(S({ name: "Old", children: [T] }));
      const n = named(w, "T");
      n.characters = "Total due";
      const error = await refused(w, "edited, and its frame taken away around it by the spec", S(T), /the spec has 'T' .* in 'S' .* now, not in 'Old'/);
      await moves(w, error);
      const r = await send(w, [S(T)]);
      ok(`[KEEP-MOVED] …the move, then the spec: the edit is there, the frame gone (${String(r.error)})`, r.ok && named(w, "T") === n && n.characters === "Total due" && kids(named(w, "S")).length === 1);
    }
    // Taken for another child of its frame by its place alone, while the spec has it elsewhere.
    {
      const w = await world(S(A, bare));
      const n = text(w, "Total");
      n.characters = "Total due";
      const next = S(inA(bare), { text: "Quick brown fox" });
      const error = await refused(w, "edited, moved by the spec, and another text now in its place", next, /the spec has '.*' .* in 'A' .* now, not in 'S'/);
      await moves(w, error);
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the move, then the spec: both are there (${String(r.error)})`, r.ok && n.characters === "Total due" && n.parent === named(w, "A") && text(w, "Quick brown fox").parent === named(w, "S"));
    }
    // Moved as the error says, at the new position the spec gives it: it is where it belongs, though another like it is now
    // where it was.
    {
      const w = await world(S(A, { ...bare, x: 10, y: 20 }));
      const n = text(w, "Total");
      n.characters = "Total due";
      const next = S(inA({ ...bare, x: 4, y: 8 }), { text: "Total sum" });
      await moves(w, await refused(w, "edited, moved by the spec to another position, with a new text like it where it was", next, /the spec has '.*' .* in 'A' .* now, not in 'S'/));
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the move, then the spec: it is not said to be in the wrong frame (${String(r.error)})`, r.ok && n.characters === "Total due" && n.parent === named(w, "A") && n.x === 4 && text(w, "Total sum").parent === named(w, "S"));
    }
    // Another layer of its name stays where it was: by its name it would be taken for that one, and its words rewritten.
    {
      const w = await world(S(A, T));
      const n = named(w, "T");
      n.characters = "Total due";
      const next = S(inA(T), { ...T, text: "Sum of it" });
      await moves(w, await refused(w, "edited, moved by the spec, with another of its name where it was", next, /the spec has 'T' .* in 'A' .* now, not in 'S'/));
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the move, then the spec: both are there (${String(r.error)})`, r.ok && n.characters === "Total due" && n.parent === named(w, "A") && text(w, "Sum of it").parent === named(w, "S"));
      // A colour given by hand, and a spec that colours the one that stays.
      const v = await world(S(A, T));
      named(v, "T").fills = solid("#ff0000");
      await refused(v, "coloured by hand, moved by the spec, with another of its name and another colour where it was", S(inA(T), { ...T, fills: [{ type: "solid", color: "#00ff00" }] }), /the spec has 'T'/);
    }
    // A frame wrapped in a new one of its own name.
    {
      const box: Spec = { name: "Card", radius: 4, children: [T] };
      const w = await world(S(box));
      const f = named(w, "Card");
      f.fills = solid("#ff0000");
      await refused(w, "a frame coloured by hand, wrapped in one of its name", S({ name: "Card", children: [box] }), /the spec has 'Card' .* in a new frame now, not in 'S'/);
      const a = await send(w, [S({ name: "Card" }, box)]);
      const wrap = kids(named(w, "S")).find((c) => c !== f);
      const b = await send(w, [{ op: "move", nodeId: String(f.id), parentId: String(wrap?.id) }]);
      const r = await send(w, [S({ name: "Card", children: [box] })]);
      ok(`[KEEP-MOVED] …the way the error names: the colour is on the same frame (${String(a.error ?? b.error ?? r.error)})`, a.ok && b.ok && r.ok && f.removed !== true && hex(f) === "#ff0000" && f.parent === wrap && wrap !== undefined && kids(wrap).length === 1 && hex(wrap) !== "#ff0000");
    }
    // Two frames with handles turned round: the frame to send first cannot have its handle yet, and the error says so.
    {
      const w = await world(S({ name: "Outer", handle: "a", children: [{ name: "Inner", handle: "b", children: [T] }] }));
      const n = named(w, "T");
      n.characters = "Total due";
      const next = S({ name: "Inner", handle: "b", children: [{ name: "Outer", handle: "a", children: [T] }] });
      await refused(w, "edited, in two frames with handles the spec turns round", next, /new frame \(without a `handle` that another layer still has\)/);
      const a = await send(w, [S({ name: "Outer", handle: "a", children: [{ name: "Inner", handle: "b", children: [T] }] }, { name: "Inner", children: [{ name: "Outer" }] })]);
      const to = w.alive().filter((x) => x.name === "Outer" && x.parent !== named(w, "S"))[0];
      const b = await send(w, [{ op: "move", nodeId: String(n.id), parentId: String(to?.id) }]);
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the way the error names: the edit is there (${String(a.error ?? b.error ?? r.error)})`, a.ok && b.ok && r.ok && n.removed !== true && n.characters === "Total due" && n.parent === to);
    }
    // One layer, one error: the doubt about which child it is in its old frame says nothing more.
    {
      const w = await world(S(A, bare, { text: "Alpha" }));
      text(w, "Total").characters = "Total due";
      const e = await refused(w, "edited, moved by the spec, its frame's other texts all new", S(inA(bare), { text: "Quick brown" }, { text: "Zebra" }), /the spec has '/);
      ok("[KEEP-MOVED] …with the one way out", !/could be any of|shares only its place/.test(e));
    }
    // Out of an auto-layout frame, whose x and y did nothing: they place it in its new frame, though the spec's are the same.
    {
      const at: Spec = { ...T, x: 10, y: 20 };
      const w = await world(S({ name: "Row", layout: { display: "flex", flexDirection: "row" }, children: [at] }, A));
      const n = named(w, "T");
      n.characters = "Total due";
      const next = S({ name: "Row", layout: { display: "flex", flexDirection: "row" } }, inA(at));
      await moves(w, await refused(w, "edited, moved by the spec out of an auto-layout frame", next, /the spec has 'T' .* in 'A'/));
      n.x = 0; n.y = 0;
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the move, then the spec: placed as the spec says (${String(n.x)},${String(n.y)}; ${String(r.error)})`, r.ok && n.x === 10 && n.y === 20 && n.characters === "Total due");
    }
    // Into an auto-layout frame, which the spec then makes a plain one.
    {
      const at: Spec = { ...T, x: 10, y: 20 };
      const w = await world(S({ name: "Row", layout: { display: "flex", flexDirection: "row" } }, at));
      const n = named(w, "T");
      n.characters = "Total due";
      call(named(w, "Row"), "appendChild", n);
      n.x = 77; n.y = 0;
      const r = await send(w, [S({ name: "Row", children: [at] })]);
      ok(`[KEEP-MOVED] moved into an auto-layout frame that is a plain one now: placed as the spec says (${String(n.x)},${String(n.y)}; ${String(r.error)})`, r.ok && n.x === 10 && n.y === 20 && n.characters === "Total due");
    }
    // Deep: what tells a layer is worked out once a level.
    {
      let deep: Spec = { name: "T", text: "Total" };
      for (let i = 0; i < 34; i++) deep = { name: `L${i}`, children: [deep] };
      const w = await world(S(deep));
      named(w, "T").characters = "Total due";
      const t0 = performance.now();
      const r = await send(w, [S(deep)]);
      ok(`[KEEP-MOVED] an edited layer 34 frames deep: sent again at once (${Math.round(performance.now() - t0)} ms; ${String(r.error)})`, r.ok && performance.now() - t0 < 3000 && named(w, "T").characters === "Total due");
    }
    // An unnamed frame, recoloured by hand, wrapped in one the matcher takes it for.
    {
      const box: Spec = { radius: 4, children: [T] };
      const w = await world(S(box));
      const f = kids(named(w, "S"))[0];
      if (!f) throw new Error("no box");
      f.fills = solid("#ff0000");
      await refused(w, "an unnamed frame coloured by hand, wrapped in another", S({ children: [box] }), /the spec has '.*' .* in a new frame now, not in 'S'/);
    }
    // The designer moved it one way, the spec another.
    {
      const B: Spec = { name: "B", children: [{ text: "Note", name: "Note" }] };
      const w = await world(S(A, T, B));
      const n = named(w, "T");
      n.characters = "Total due";
      call(named(w, "B"), "appendChild", n);
      const next = S(inA(T), B);
      const error = await refused(w, "moved by the designer to one frame and by the spec to another", next, /the spec has 'T' .* in 'A' .* now, not in 'B'/);
      await moves(w, error);
      const r = await send(w, [next]);
      ok(`[KEEP-MOVED] …the move, then the spec: the edit is there (${String(r.error)})`, r.ok && named(w, "T") === n && n.characters === "Total due" && n.parent === named(w, "A"));
      // Back where the last spec had it, by the designer: #372's error alone.
      call(named(w, "B"), "appendChild", n);
      const e = await refused(w, "moved by the designer alone", next, /'T' .* is in 'B' .* now, not in 'A'/);
      ok("[KEEP-MOVED] …said once", !/the spec has '/.test(e));
    }

    // What still goes through.
    const plain: Array<[string, Spec[], string | null, Spec[]]> = [
      ["an edited layer the spec drops", [A, T], "Total", [A]],
      ["a layer nobody edited, moved into another frame", [A, T], null, [inA(T)]],
      ["a layer nobody edited, wrapped", [A, T], null, [A, { name: "Wrap", children: [T] }]],
      ["another layer edited, one moved", [A, T], "Deep", [inA(T)]],
      ["an edited layer dropped, with a new one like it elsewhere (its words)", [A, bare], "Total", [inA({ text: "Total sum" })]],
      ["an edited layer dropped, with a new one of its name elsewhere", [A, T], "Total", [inA({ ...T, text: "Sum" })]],
      ["an edited layer dropped, with a new one of its words and another colour elsewhere", [A, T], "Total", [inA({ ...T, fills: [{ type: "solid", color: "#ff0000" }] })]],
      ["an edited layer with a handle dropped, with one of another handle elsewhere", [A, { ...T, handle: "t" }], "Total", [inA({ ...T, handle: "u" })]],
      ["an edited layer dropped, two alike new elsewhere", [A, T], "Total", [inA(T, T)]],
      ["an edited layer changed in place, one like its old self new elsewhere", [A, T], "Total", [inA(T), { ...T, opacity: 0.5 }]],
    ];
    for (const [what, first, edit, next] of plain) {
      const w = await world(S(...first));
      if (edit) text(w, edit).characters = "Mine";
      const r = await send(w, [S(...next)]);
      ok(`[KEEP-MOVED] ordinary: ${what}: it lands (${String(r.error)})`, r.ok && kids(named(w, "S")).length === next.length);
    }
    {
      const w = await world(S(A, { name: "B", children: [bare, bare] }));
      const n = kids(named(w, "B"))[0];
      if (n) n.characters = "Mine";
      const r = await send(w, [S(inA(bare, bare))]);
      ok(`[KEEP-MOVED] ordinary: several alike, one edited, moved: no guess, it lands (${String(r.error)})`, r.ok);
    }
  },
}, {
  name: "Apply: a value the designer changed while the card was up is not overwritten: the card shows it, and waits again (#285)",
  async run() {
    const w = await reviewed();
    await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "Terms v1", name: "Footer" }, { name: "Box", radius: 2 }] } }]);
    const t = named(w, "Footer"), box = named(w, "Box");
    const { reply, card, from } = await carded(w, [rule("Footer", { text: "Terms v2" }), rule("Box", { radius: 9 })]);
    const linesOf = (m: PostedMessage | undefined): string => (m?.lines ?? []).map((l) => lineText({ ...l, ops: [] })).join(" / ");
    const cards = (): PostedMessage[] => w.posted.slice(from).filter((m) => m.type === "review");
    t.characters = "Terms, final";
    const toasts = w.notified.length;
    await press(w, card, "apply");
    ok(`[COMPARE] nothing applied: the text is the designer's, the other rule did not run (${String(t.characters)}, ${String(box.topLeftRadius)})`, t.characters === "Terms, final" && box.topLeftRadius === 2);
    ok(`[COMPARE] the same card again, with the value the file has now (${linesOf(cards()[1])})`, cards().length === 2 && String(cards()[1]?.id).startsWith(String(card.id)) && cards()[1]?.id !== card.id && linesOf(cards()[0]).includes("“Terms v1” → “Terms v2”") && linesOf(cards()[1]).includes("“Terms, final” → “Terms v2”"));
    const state = stateOf(w);
    ok(`[COMPARE] …waiting, and saying what changed (${String(state?.note)})`, state?.state === "waiting" && /^Not applied: 'Footer' changed while this card was up\. It shows what the file has now/.test(state.note ?? ""));
    ok("[COMPARE] …the card did not end, and nothing was said to be refused", !w.posted.slice(from).some((m) => m.type === "review-end") && w.notified.length === toasts);
    const who = await w.send({ type: "bridge", id: "who1", cmd: "whoami", args: {} });
    ok("[COMPARE] …its ticket still waits, under the same name", isObj(who.find((m) => m.type === "bridge-result")?.result) && (who.find((m) => m.type === "bridge-result")?.result as Record<string, unknown>).reviewWaiting === card.id);
    await press(w, card, "apply");
    const r = await reply;
    ok(`[COMPARE] Apply on what it shows now: it lands (${JSON.stringify(r)})`, r.ok && t.characters === "Terms v2" && box.topLeftRadius === 9 && w.posted.some((m) => m.type === "review-end" && String(m.id).startsWith(String(card.id)) && m.end === "approved"));
  },
}, {
  name: "Apply: compared only under the fields the write sets, and Preview compares too (#285)",
  async run() {
    const w = await reviewed();
    await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "Terms v1", name: "Footer" }] } }]);
    const t = named(w, "Footer");
    const first = await carded(w, [rule("Footer", { opacity: 0.5 })]);
    t.characters = "Terms, final";
    t.fills = solid("#ff0000");
    await press(w, first.card, "apply");
    ok("[COMPARE] a change to another field of the layer: applied at the first press, the change kept", (await first.reply).ok && t.opacity === 0.5 && t.characters === "Terms, final" && hex(t) === "#ff0000");
    const second = await carded(w, [rule("Footer", { opacity: 0.8 })]);
    t.opacity = 0.3;
    await press(w, second.card, "preview");
    ok(`[COMPARE] Preview after a change: not put on the canvas, the card shown anew (${String(t.opacity)}, ${String(stateOf(w)?.state)})`, t.opacity === 0.3 && stateOf(w)?.state === "waiting" && w.posted.slice(second.from).filter((m) => m.type === "review").length === 2);
    await press(w, second.card, "preview");
    await tick(() => stateOf(w)?.state === "previewing");
    ok("[COMPARE] …and the next Preview is", t.opacity === 0.8);
    await press(w, second.card, "put-back");
    await tick(() => stateOf(w)?.state === "waiting");
    await press(w, second.card, "apply");
    ok(`[COMPARE] put back whole, then Apply: no second look needed (${String(t.opacity)})`, (await second.reply).ok && t.opacity === 0.8);
    const third = await carded(w, [rule("Footer", { opacity: 1 })]);
    t.opacity = 0.1;
    await press(w, third.card, "apply");
    await press(w, third.card, "reject");
    const r = await third.reply;
    ok(`[COMPARE] a card shown anew can still be rejected (${String(r.refused)})`, r.refused === "rejected" && t.opacity === 0.1);
  },
}, {
  name: "Apply: a variable, a style, a layer to be deleted and one moved into a main component are compared too (#285)",
  async run() {
    const again = async (w: World, ops: WriteOp[], edit: () => void, what: string, name: string): Promise<void> => {
      const { reply, card, from } = await carded(w, ops);
      edit();
      await press(w, card, "apply");
      const note = String(stateOf(w)?.note);
      ok(`[COMPARE] ${what}: the card is shown anew, naming it (${note})`, w.posted.slice(from).filter((m) => m.type === "review").length === 2 && note.includes("Not applied: " + name + " changed"));
      await press(w, card, "reject");
      await reply;
    };
    const w = await reviewed();
    const made = await send(w, [{ op: "createVariables", collection: "Made", variables: [["brand", "color", "#111111"]] }, { op: "createStyles", styles: [{ name: "Note", kind: "text", set: { size: 12 } }] }]);
    const v = Object.values(w.scene.variables).find((x) => x.name === "brand") as (FakeVariable & { setValueForMode(m: string, v: unknown): void }) | undefined;
    const st = w.scene.localStyles.text.find((x) => x.name === "Note");
    if (!made.ok || !v || !st) throw new Error("not made: " + String(made.error));
    const mode = Object.keys(v.valuesByMode)[0] ?? "";
    await again(w, [{ op: "setVariable", variable: "brand", value: "#ff0000" }], () => { v.setValueForMode(mode, { r: 0, g: 1, b: 0, a: 1 }); }, "a variable", "'brand'");
    await again(w, [{ op: "setStyle", style: "Note", set: { size: 20 } }], () => { st.fontSize = 13; }, "a style", "'Note'");
    // One the designer made (so its delete waits), with a text in it.
    const old = w.figma.createFrame?.();
    const text = w.figma.createText?.();
    if (!old || !text) throw new Error("no createFrame");
    old.name = "Old";
    call(old, "appendChild", text);
    await again(w, [{ op: "delete", nodeId: String(old.id) }], () => { text.characters = "Keep me"; }, "a layer to be deleted, a text in it written", "'Old'");
    ok("[COMPARE] …and it is still there", old.removed !== true);
    // A link to a layer a swap replaces is lost with it: one wired while the card is up, the card never said.
    const kit = await send(w, [{ op: "createTree", tree: { type: "COMPONENT", name: "Pellet", children: [{ name: "Dot" }] } }]);
    const copy = w.figma.createFrame?.(), button = w.figma.createFrame?.();
    if (!kit.ok || !copy || !button) throw new Error("no copy: " + String(kit.error));
    copy.name = "Pellet copy"; button.name = "Button";
    await again(w, [{ op: "replaceWithInstance", nodeId: String(copy.id), component: "Pellet" }], () => { button.reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: String(copy.id), navigation: "NAVIGATE", transition: null }] }]; }, "a link wired to a layer to be replaced", "a prototype link to 'Pellet copy'");
    const linked = [...w.posted].reverse().find((m) => m.type === "review")?.lines?.[0];
    ok(`[COMPARE] …the card now names the link (${linked ? lineText({ ...linked, ops: [] }) : "none"})`, copy.removed !== true && !!linked && lineText({ ...linked, ops: [] }).includes("the prototype link to it from 'Button'"));
    // …and one wired while the approved swap runs (as the instance is given its own links): the new card names it too.
    const late = w.figma.createFrame?.(), other = w.figma.createFrame?.();
    if (!late || !other) throw new Error("no createFrame");
    late.name = "Late copy"; other.name = "Menu";
    const to = (n: FakeNode): unknown[] => [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: String(n.id), navigation: "NAVIGATE", transition: null }] }];
    late.reactions = to(button);
    const during = await carded(w, [{ op: "replaceWithInstance", nodeId: String(late.id), component: "Pellet" }]);
    w.hooks.onReactions = async () => { w.hooks.onReactions = undefined; other.reactions = to(late); };
    await press(w, during.card, "apply");
    const renewed = [...w.posted].reverse().find((m) => m.type === "review")?.lines?.[0];
    ok(`[COMPARE] a link wired while the swap runs: put back, and the new card names it (${renewed ? lineText({ ...renewed, ops: [] }) : "none"})`,
      late.removed !== true && stateOf(w)?.state === "waiting" && !!renewed && lineText({ ...renewed, ops: [] }).includes("the prototype link to it from 'Menu'"));
    // The same link sent to another layer of the batch: each layer's losses are said on its own line, so the card is new.
    const alpha = w.figma.createFrame?.(), beta = w.figma.createFrame?.(), menu = w.figma.createFrame?.();
    if (!alpha || !beta || !menu) throw new Error("no createFrame");
    alpha.name = "Alpha"; beta.name = "Beta"; menu.name = "Nav";
    await press(w, during.card, "reject");
    menu.reactions = to(alpha);
    await again(w, [alpha, beta].map((n): WriteOp => ({ op: "replaceWithInstance", nodeId: String(n.id), component: "Pellet" })), () => { menu.reactions = to(beta); }, "a link sent to another layer to be replaced", "a prototype link to 'Alpha' or 'Beta'");
    const third = await carded(w, [{ op: "replaceWithInstance", nodeId: String(late.id), component: "Pellet" }]);
    other.reactions = [...to(late), ...to(late)];
    await press(w, third.card, "apply");
    const swappedNow = await third.reply;
    ok(`[COMPARE] a second link from the same layer is nothing new: applied (${JSON.stringify(swappedNow)})`, swappedNow.ok && late.removed === true);
    // Every change waits now: a layer that joins a main component while its card is up is a source edit the card never said.
    const built = await send(w, [{ op: "createTree", tree: { type: "COMPONENT", name: "Tile", children: [{ name: "Inside" }] } }, { op: "createTree", tree: { name: "Holder", children: [{ name: "Loose" }] } }]);
    if (!built.ok) throw new Error(built.error);
    await w.send({ type: "set-review-writes", on: true });
    const loose = named(w, "Loose");
    const main = w.alive().find((n) => n.type === "COMPONENT" && n.name === "Tile");
    await again(w, [{ op: "patch", nodeId: String(loose.id), set: { opacity: 0.5 } }], () => { call(main, "appendChild", loose); }, "a layer moved into a main component", "'Loose'");
    const last = [...w.posted].reverse().find((m) => m.type === "review")?.lines?.[0];
    ok(`[COMPARE] …the card now names the component (${last ? lineText({ ...last, ops: [] }) : "none"})`, loose.opacity === 1 && !!last && lineText({ ...last, ops: [] }).startsWith("Main component 'Tile'"));
  },
}, {
  name: "Apply: words typed while the approved write loads a font are not overwritten: it is put back and the card shown anew (#285)",
  async run() {
    for (const op of ["rule", "setText", "second"] as const) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "Terms v1", name: "Footer", handle: "f" }, { text: "One", name: "First", handle: "a" }] } }]);
      await w.send({ type: "set-review-writes", on: true });
      const t = named(w, "Footer"), a = named(w, "First");
      const id = String(seed.applied[0]?.handles?.f), first = String(seed.applied[0]?.handles?.a);
      const ops: WriteOp[] = op === "rule" ? [rule("Footer", { text: "Terms v2" })] : op === "setText" ? [{ op: "setText", nodeId: id, text: "Terms v2" }]
        : [{ op: "patch", nodeId: first, set: { text: "Two" } }, { op: "patch", nodeId: id, set: { text: "Terms v2" } }];
      const { reply, card, from } = await carded(w, ops);
      // Typed inside the approved run, at the last font load before the words are set.
      const load = w.figma.loadFontAsync;
      let on = false;
      const snapshot = (): boolean => /keepText/.test(new Error().stack ?? "");
      w.figma.loadFontAsync = async (f) => { if (snapshot() && !on) { on = true; t.characters = "Terms, final"; } return load?.(f); };
      await press(w, card, "apply");
      if (load) w.figma.loadFontAsync = load;
      ok(`[COMPARE] ${op}: the words typed at a font load stay, nothing of the batch does (${String(t.characters)}, ${String(a.characters)}; ${String(stateOf(w)?.note)})`,
        on && t.characters === "Terms, final" && a.characters === "One" && stateOf(w)?.state === "waiting" && /'Footer' changed/.test(stateOf(w)?.note ?? "") && w.posted.slice(from).filter((m) => m.type === "review").length === 2);
      await press(w, card, "apply");
      ok(`[COMPARE] ${op}: …the next Apply lands`, (await reply).ok && t.characters === "Terms v2");
    }
  },
}, {
  name: "Apply: a batch that changes one layer twice, a style and what uses it, or a layer it then deletes, is no change of the designer's (#285)",
  async run() {
    const w = await reviewed();
    const seed = await send(w, [{ op: "createTree", tree: { name: "S", handle: "s", layout: { display: "flex" }, children: [{ text: "One", name: "T", handle: "t", styles: { text: "Body" }, widthMode: "fill" }, { name: "Box", handle: "b", box: { w: 10, h: 10 } }] } }]);
    const h = seed.applied[0]?.handles ?? {};
    if (!seed.ok) throw new Error(seed.error);
    await w.send({ type: "set-review-writes", on: true });
    const { reply, card, from } = await carded(w, [
      { op: "patch", nodeId: String(h.s), set: { layout: { mode: "absolute" } } }, { op: "patch", nodeId: String(h.t), set: { text: "Two", box: { w: 80 } } },
      { op: "patch", nodeId: String(h.t), set: { text: "Three" } }, { op: "delete", nodeId: String(h.b) },
    ]);
    await press(w, card, "apply");
    const r = await reply;
    ok(`[COMPARE] applied at the first press (${JSON.stringify(r)})`, r.ok && w.posted.slice(from).filter((m) => m.type === "review").length === 1 && named(w, "T").characters === "Three");
  },
}, {
  name: "Apply: what a delete takes is compared whole; words added to a text whose colour alone changes ask nothing; an answer to the earlier values is no answer (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    const seed = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "Old", handle: "o", children: [{ text: "x", name: "In" }] }, { text: "ABCD", name: "T" }] } }]);
    await w.send({ type: "set-review-writes", on: true });
    const del = await carded(w, [{ op: "delete", nodeId: String(seed.applied[0]?.handles?.o) }]);
    named(w, "In").fontSize = 45;
    await press(w, del.card, "apply");
    ok(`[COMPARE] a font size set in a frame to be deleted: shown anew, not deleted (${String(stateOf(w)?.note)})`, named(w, "Old").removed !== true && /'Old' changed/.test(stateOf(w)?.note ?? ""));
    await press(w, del.card, "reject");
    const t = named(w, "T");
    const fill = await carded(w, [rule("T", { fills: [{ type: "solid", color: "#ff0000" }] })]);
    t.characters = "ABCDE";
    await press(w, fill.card, "apply");
    ok("[COMPARE] a letter typed in a text of one colour, a rule that only colours it: applied, the letter kept", (await fill.reply).ok && t.characters === "ABCDE" && hex(t) === "#ff0000");
    const twice = await carded(w, [rule("T", { opacity: 0.5 })]);
    t.opacity = 0.2;
    const id = String(twice.card.id);
    await Promise.all([w.send({ type: "review-answer", id, action: "apply" }), w.send({ type: "review-answer", id, action: "apply" })]);
    await tick(() => stateOf(w)?.state === "waiting" && w.posted.slice(twice.from).filter((m) => m.type === "review").length === 2);
    await tick(() => false);
    ok(`[COMPARE] two answers to the values it showed first: neither applies what it shows now (${String(t.opacity)})`, t.opacity === 0.2 && stateOf(w)?.state === "waiting");
    await press(w, twice.card, "apply");
    ok("[COMPARE] …an answer to these does", (await twice.reply).ok && t.opacity === 0.5);
  },
}, {
  name: "Keyed re-send: colours given by hand to a text with runs, or to part of a text whose words change (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    const spec = (size: number): Spec => ({ key: "k", name: "S", children: [{ name: "R", font: { size }, runs: [{ text: "AB" }, { text: "CD", font: { color: "#0000ff" } }] }] });
    await send(w, [{ op: "createTree", tree: spec(12) }]);
    call(named(w, "R"), "setRangeFills", 0, 2, solid("#00ff00"));
    const r = await send(w, [{ op: "createTree", tree: spec(20) }]);
    const colours = (): string => (call(named(w, "R"), "getStyledTextSegments", ["fills"]) as Array<{ characters: string; fills: unknown }>).map((s) => s.characters + ":" + hex({ fills: s.fills })).join("|");
    ok(`[KEEP-RESEND] the font under runs changed: the green stays, and is said (${colours()}; ${JSON.stringify(r.warnings ?? r.error)})`, r.ok && colours() === "AB:#00ff00|CD:#0000ff" && (r.warnings ?? []).some((x) => /it keeps the colour the designer gave it by hand/.test(x)));
    const w2 = await reviewed({ rich: true });
    const one = (text: string, more: Spec = {}): Spec => ({ key: "k", name: "S", children: [{ name: "P", text, box: { w: 90, h: 20 }, ...more }] });
    await send(w2, [{ op: "createTree", tree: one("ABCD") }]);
    call(named(w2, "P"), "setRangeFills", 0, 2, solid("#00ff00"));
    const no = await send(w2, [{ op: "createTree", tree: one("WXYZ", { truncate: true, autoResize: "truncate" }) }]);
    ok(`[KEEP-RESEND] part coloured, new words in a new text: refused, nothing changed (${String(no.error)})`, !no.ok && /part of it was coloured by hand/.test(no.error ?? "") && named(w2, "P").characters === "ABCD");
    const said = await send(w2, [{ op: "createTree", tree: one("WXYZ", { truncate: true, autoResize: "truncate", fills: [{ type: "solid", color: "#111111" }] }) }]);
    ok(`[KEEP-RESEND] …the way out it names works (${String(said.error)})`, said.ok && hex(named(w2, "P")) === "#111111");
  },
}, {
  name: "Put back: the write's colour that has to stay is said; a mode it added that the designer used stays (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    const seed = await send(w, [{ op: "createVariables", collection: "Made", variables: [["brand", "color", "#111111"]] }, { op: "createTree", tree: { name: "S", children: [{ text: "ABCD", name: "T" }] } }]);
    if (!seed.ok) throw new Error(seed.error);
    const t = named(w, "T");
    call(t, "setRangeFills", 0, 2, solid("#00ff00"));
    const a = await previewed(w, [rule("T", { text: "1234", fills: [{ type: "solid", color: "#ff0000" }] })], () => { t.characters = "12345"; });
    ok(`[KEEP] the old colours have no place in the new words: red stays, and is said (${hex(t)}; ${String(a.r.error)})`, t.characters === "12345" && hex(t) === "#ff0000" && /its colour as this write set it/.test(a.r.error ?? ""));
    const v = Object.values(w.scene.variables).find((x) => x.name === "brand") as (FakeVariable & { setValueForMode(m: string, v: unknown): void }) | undefined;
    const coll = v ? w.scene.collections[v.variableCollectionId] : undefined;
    if (!v || !coll) throw new Error("no variable");
    const first = coll.modes[0]?.name ?? "";
    const table: WriteOp = { op: "createVariables", collection: "Made", modes: [first, "Extra"], variables: [["brand", "color", "#222222", "#333333"]] };
    const extra = (): string | undefined => coll.modes.find((m) => m.name === "Extra")?.modeId;
    const b = await previewed(w, [table], () => { v.setValueForMode(String(extra()), { r: 0, g: 1, b: 0, a: 1 }); });
    const now = v.valuesByMode[String(extra())];
    ok(`[KEEP] the mode and its value stay, the first mode's goes back (${JSON.stringify(v.valuesByMode)}; ${String(b.r.error)})`, isObj(now) && now.g === 1 && /the mode 'Extra' this batch added to 'Made' stays/.test(b.r.error ?? "") && JSON.stringify(v.valuesByMode[coll.defaultModeId]).includes("0.0666"));
  },
}, {
  name: "Apply: an edit made inside one op's own waits is never taken for the batch's, by that op or a later one (#285)",
  async run() {
    /** An approved batch over text `T` ("One"), in a frame S; `at` runs inside the first call of the node's `method` (or of
     *  the text snapshot's font load), as someone editing while Figma works. */
    const during = async (what: string, ops: (id: string, frame: string) => WriteOp[], method: string, at: (t: FakeNode, w: World) => void, still: (t: FakeNode, w: World) => boolean): Promise<void> => {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "S", handle: "s", children: [{ text: "One", name: "T", handle: "t" }] } }]);
      await w.send({ type: "set-review-writes", on: true });
      const t = named(w, "T");
      const { reply, card, from } = await carded(w, ops(String(seed.applied[0]?.handles?.t), String(seed.applied[0]?.handles?.s)));
      let on = false;
      const load = w.figma.loadFontAsync;
      const own = t[method];
      if (method === "loadFontAsync") w.figma.loadFontAsync = async (f) => { if (!on && /keepText/.test(new Error().stack ?? "")) { on = true; at(t, w); } return load?.(f); };
      else t[method] = async (...a: unknown[]) => { if (typeof own === "function") await (own as (...x: unknown[]) => Promise<unknown>).apply(t, a); if (!on) { on = true; at(t, w); } };
      await press(w, card, "apply");
      if (load) w.figma.loadFontAsync = load;
      ok(`[GUARD] ${what}: the edit stays and the card is shown anew (${String(t.characters)}, ${String(t.opacity)}; ${String(stateOf(w)?.note)})`,
        on && still(t, w) && stateOf(w)?.state === "waiting" && w.posted.slice(from).filter((m) => m.type === "review").length === 2);
      await press(w, card, "reject");
      await reply;
    };
    await during("a later patch's words, typed while the first loads a font", (id) => [{ op: "patch", nodeId: id, set: { fills: [{ type: "solid", color: "#ff0000" }] } }, { op: "patch", nodeId: id, set: { text: "Two" } }],
      "loadFontAsync", (t) => { t.characters = "Mine"; }, (t) => t.characters === "Mine" && hex(t) === "#000000");
    await during("the same patch's words, typed while it sets a text style", (id) => [{ op: "patch", nodeId: id, set: { styles: { text: "Body" }, text: "Two" } }],
      "setTextStyleIdAsync", (t) => { t.characters = "Mine"; }, (t) => t.characters === "Mine" && t.textStyleId === "");
    await during("a later patch's opacity, set while the first sets a text style", (id) => [{ op: "patch", nodeId: id, set: { styles: { text: "Body" } } }, { op: "patch", nodeId: id, set: { opacity: 0.5 } }],
      "setTextStyleIdAsync", (t) => { t.opacity = 0.3; }, (t) => t.opacity === 0.3);
    await during("a flow renamed while an op before it loads a font", (id, frame) => [{ op: "patch", nodeId: id, set: { text: "Two" } }, { op: "setFlowStart", nodeId: frame, name: "Agent" }],
      "loadFontAsync", (_t, w) => { w.pages.current.flowStartingPoints = Object.freeze([{ nodeId: String(named(w, "S").id), name: "Mine" }]); },
      (t, w) => t.characters === "One" && JSON.stringify(w.pages.current.flowStartingPoints).includes("Mine"));
  },
}, {
  name: "Apply: what the batch itself moves is no change of the designer's: a rule over a frame and its children, a connection and its flow (#285)",
  async run() {
    const w = await reviewed();
    const seed = await send(w, [{ op: "createTree", tree: { name: "Row", handle: "row", layout: { display: "flex" }, box: { w: 300, h: 50 }, children: [{ name: "Row", handle: "kid", box: { w: 40, h: 40 }, layout: { display: "flex" } }] } }, { op: "createTree", tree: { name: "Next", handle: "next" } }]);
    const h = seed.applied[0]?.handles ?? {};
    const row = w.alive().find((n) => n.id === h.row), kid = w.alive().find((n) => n.id === h.kid);
    if (!row || !kid) throw new Error("not built: " + String(seed.error));
    // Turning the frame's auto-layout off moves the child's sizing, as Figma does.
    let mode: unknown = row.layoutMode;
    Object.defineProperty(row, "layoutMode", { configurable: true, enumerable: true, get: () => mode, set: (v: unknown) => { mode = v; kid.layoutSizingHorizontal = v === "NONE" ? "FIXED" : "HUG"; } });
    kid.layoutSizingHorizontal = "HUG";
    const a = await carded(w, [rule("Row", { layout: { mode: "absolute" }, box: { w: 60 } })]);
    await press(w, a.card, "apply");
    const ra = await a.reply;
    ok(`[GUARD] a frame and its child, both of the rule: applied at the first press (${String(ra.error)})`, ra.ok && w.posted.slice(a.from).filter((m) => m.type === "review").length === 1);
    await w.send({ type: "set-review-writes", on: true });
    const b = await carded(w, [{ op: "setReactions", nodeId: String(h.kid), reactions: [{ trigger: "on_click", actions: [{ type: "node", destinationId: String(seed.applied[1]?.id) }] }] }, { op: "setFlowStart", nodeId: String(h.row), name: "Main" }]).catch((e: unknown) => String(e));
    if (typeof b === "string") { ok(`[GUARD] the connection's card is up (${b})`, false); return; }
    await press(w, b.card, "apply");
    const rb = await b.reply;
    ok(`[GUARD] a connection that starts a flow, the flow named after it: applied at the first press (${String(rb.error)})`, rb.ok && w.posted.slice(b.from).filter((m) => m.type === "review").length === 1);
  },
}, {
  name: "What a delete takes, a run over a translucent fill, a variable the write made: every edit of them counts (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    const seed = await send(w, [{ op: "createVariables", collection: "Made", variables: [["brand", "color", "#111111"]] }, { op: "createTree", tree: { name: "Old", handle: "o" } }]);
    await w.send({ type: "set-review-writes", on: true });
    const old = named(w, "Old");
    old.cornerSmoothing = 0;
    const del = await carded(w, [{ op: "delete", nodeId: String(seed.applied[1]?.handles?.o) }]);
    old.cornerSmoothing = 0.6;
    await press(w, del.card, "apply");
    ok("[COMPARE] corner smoothing set on a layer to be deleted: shown anew", old.removed !== true && stateOf(w)?.state === "waiting");
    await press(w, del.card, "reject");
    await w.send({ type: "set-review-writes", on: false });
    const spec = (size: number): Spec => ({ key: "k", name: "K", children: [{ name: "R", font: { size }, fills: [{ type: "solid", color: "#000000", opacity: 0.5 }], runs: [{ text: "AB" }, { text: "CD", font: { color: "#0000ff" } }] }] });
    await send(w, [{ op: "createTree", tree: spec(12) }]);
    call(named(w, "R"), "setRangeFills", 0, 2, solid("#00ff00"));
    const r = await send(w, [{ op: "createTree", tree: spec(20) }]);
    ok(`[KEEP-RESEND] green over a translucent fill: kept (${String(r.error)})`, r.ok && hex({ fills: (call(named(w, "R"), "getStyledTextSegments", ["fills"]) as Array<{ fills: unknown }>)[0]?.fills }) === "#00ff00");
    const v0 = Object.values(w.scene.variables).find((x) => x.name === "brand");
    const coll = v0 ? w.scene.collections[v0.variableCollectionId] : undefined;
    if (!coll) throw new Error("no collection");
    const b = await previewed(w, [{ op: "createVariables", collection: "Made", modes: [coll.modes[0]?.name ?? "", "Extra"], variables: [["brand", "color", "#222222", "#333333"], ["fresh", "color", "#444444", "#555555"], ["plain", "color", "#666666", "#777777"]] }], () => {
      const fresh = Object.values(w.scene.variables).find((x) => x.name === "fresh") as (FakeVariable & { setValueForMode(m: string, v: unknown): void }) | undefined;
      fresh?.setValueForMode(String(coll.modes.find((m) => m.name === "Extra")?.modeId), { r: 0, g: 1, b: 0, a: 1 });
    });
    const names = Object.values(w.scene.variables).filter((x) => x.variableCollectionId === coll.id).map((x) => x.name).join();
    ok(`[KEEP] a new variable given a value by hand stays with its mode, the other new one goes (${names}; ${String(b.r.error)})`, names === "brand,fresh" && coll.modes.some((m) => m.name === "Extra") && /the variable 'fresh' keeps its value/.test(b.r.error ?? ""));
  },
}, {
  name: "Edits made while a style is set or a new layer is built: named by Put back, never reordered over, and nothing of the write left behind (#285)",
  async run() {
    const w = await reviewed({ rich: true });
    await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "One", name: "T" }] } }]);
    const t = named(w, "T");
    let typed = false;
    w.hooks.onStyle = async () => { if (!typed) { typed = true; t.characters = "Mine"; } };
    const a = await previewed(w, [rule("T", { styles: { text: "Body" } })], () => { w.hooks.onStyle = undefined; });
    ok(`[GUARD] words typed while a preview sets a text style: Put back keeps and names them (${String(t.characters)}, ${JSON.stringify(t.textStyleId)}; ${String(a.r.error)})`,
      t.characters === "Mine" && t.textStyleId === "" && /keeps its text “Mine”/.test(a.r.error ?? ""));
    const build = async (more: WriteOp[], edit: (list: FakeNode) => void): Promise<{ w: World; list: FakeNode; note: string; reject: () => Promise<WriteResult> }> => {
      const x = await reviewed();
      const spec = (extra: Spec[]): WriteOp => ({ op: "createTree", tree: { key: "k", name: "L", children: [{ name: "A" }, { name: "B" }, { name: "C" }, ...extra] } });
      await send(x, [spec([])]);
      await x.send({ type: "set-review-writes", on: true });
      const list = named(x, "L");
      const { reply, card } = await carded(x, [spec([{ text: "New", name: "New", styles: { text: "Body" } }]), ...more.map((o) => ({ ...o, nodeId: String(list.id) }))]);
      let on = false;
      x.hooks.onStyle = async () => { if (!on) { on = true; edit(list); } };
      await press(x, card, "apply");
      x.hooks.onStyle = undefined;
      return { w: x, list, note: String(stateOf(x)?.note), reject: async () => { await press(x, card, "reject"); return reply; } };
    };
    const order = await build([], (l) => { call(l, "insertChild", 0, kids(l)[2]); });
    const names = kids(order.list).map((n) => n.name).join();
    ok(`[GUARD] layers reordered while a new one is built: the order stays, the new one is taken back, the card is shown anew (${names}; ${order.note})`, names === "C,A,B" && /'L' .*changed|'L' changed/.test(order.note));
    await order.reject();
    const left = await build([{ op: "patch", set: { opacity: 0.5 } }], (l) => { l.opacity = 0.3; });
    const r = await left.reject();
    ok(`[GUARD] a later op's value set while a new layer is built: no new layer left after a Reject (${kids(left.list).map((n) => n.name).join()}; ${String(r.error)})`, kids(left.list).map((n) => n.name).join() === "A,B,C" && left.list.opacity === 0.3 && r.refused === "rejected");
  },
}, {
  name: "A moved layer put elsewhere in its new frame stays; a delete sees an order; a batch's own append is its own (#285)",
  async run() {
    const w = await reviewed();
    const seed = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "From", children: [{ name: "X", handle: "x" }] }, { name: "To", handle: "to", children: [{ name: "A" }, { name: "B" }] }] } },
      ...Array.from({ length: 1 }, (): WriteOp => ({ op: "createTree", tree: { name: "Z" } }))]);
    const h = seed.applied[0]?.handles ?? {};
    const to = named(w, "To"), x = named(w, "X");
    const a = await previewed(w, [{ op: "move", nodeId: String(h.x), parentId: String(h.to) }, rule("Z", { opacity: 0.5 })], () => { call(to, "insertChild", 0, x); });
    ok(`[KEEP] a layer moved to another frame, then put first in it by hand: it stays there, named (${kids(to).map((n) => n.name).join()}; ${String(a.r.error)})`, kids(to).map((n) => n.name).join() === "X,A,B" && /'X' \(n:\d+\) keeps its place/.test(a.r.error ?? ""));
    await w.send({ type: "set-review-writes", on: true });
    const del = await carded(w, [{ op: "delete", nodeId: String(h.to) }]);
    call(to, "insertChild", 0, named(w, "B"));
    await press(w, del.card, "apply");
    ok("[COMPARE] two layers swapped in a frame to be deleted: shown anew", to.removed !== true && stateOf(w)?.state === "waiting");
    await press(w, del.card, "reject");
    const spec = (names: string[]): WriteOp => ({ op: "createTree", tree: { key: "k", name: "K", children: names.map((name) => ({ name })) } });
    const first = await carded(w, [spec(["A1", "B1"])]);
    await press(w, first.card, "apply");
    await first.reply;
    const k = named(w, "K");
    const own = await carded(w, [{ op: "createFrame", name: "Extra", parentId: String(k.id) }, spec(["B1", "A1"])]);
    await press(w, own.card, "apply");
    const r = await own.reply;
    ok(`[GUARD] a frame made in a keyed result, then its children swapped: applied at the first press (${kids(k).map((n) => n.name).join()}; ${String(r.error)})`, r.ok && kids(k).map((n) => n.name).join() === "B1,A1,Extra");
  },
}, {
  name: "Apply: a keyed result re-sent with a new layer, moved out, and the frame it was in deleted, all in one batch (#285)",
  async run() {
    const w = await reviewed();
    const spec = (extra: Spec[]): WriteOp => ({ op: "createTree", tree: { key: "k", name: "K", children: [{ name: "A" }, ...extra] } });
    const seed = await send(w, [{ op: "createTree", tree: { name: "Source", children: [{ name: "Other" }] } }, { op: "createTree", tree: { name: "Dest" } }, spec([])]);
    const [source, dest, k] = seed.applied.map((a) => String(a.id));
    call(named(w, "Source"), "appendChild", named(w, "K"));
    await w.send({ type: "set-review-writes", on: true });
    const { reply, card, from } = await carded(w, [spec([{ text: "New", name: "New", styles: { text: "Body" } }]), { op: "move", nodeId: String(k), parentId: String(dest) }, { op: "delete", nodeId: String(source) }]);
    await press(w, card, "apply");
    const r = await reply;
    ok(`[GUARD] applied at the first press (${kids(named(w, "K")).map((n) => n.name).join()}; ${String(r.error)})`,
      r.ok && w.posted.slice(from).filter((m) => m.type === "review").length === 1 && kids(named(w, "Dest"))[0]?.name === "K" && kids(named(w, "K")).map((n) => n.name).join() === "A,New" && !w.alive().some((n) => n.name === "Source"));
  },
}, {
  name: "Apply: a delete is compared though Figma cannot read the properties of an instance in it (#285)",
  async run() {
    const w = await reviewed();
    const seed = await send(w, [{ op: "createTree", tree: { name: "Old", handle: "o", children: [{ component: "Button", props: { Label: "Go" } }, { text: "x", name: "In" }] } }]);
    await w.send({ type: "set-review-writes", on: true });
    const inst = kids(named(w, "Old"))[0];
    if (!inst) throw new Error("no instance: " + String(seed.error));
    Object.defineProperty(inst, "componentProperties", { configurable: true, get: () => { throw new Error("in get_componentProperties: Component set for node has existing errors"); } });
    const { reply, card } = await carded(w, [{ op: "delete", nodeId: String(seed.applied[0]?.handles?.o) }]);
    named(w, "In").characters = "Keep me";
    await press(w, card, "apply");
    ok(`[COMPARE] the text written beside it is seen (${String(stateOf(w)?.note)})`, named(w, "Old").removed !== true && /'Old' changed/.test(stateOf(w)?.note ?? ""));
    await press(w, card, "reject");
    await reply;
  },
}, {
  name: "Apply: words typed in a layer about to go, while the batch sets a style before it, are never deleted with it (#285)",
  async run() {
    const styled = { styles: { text: "Body" } };
    const old = { name: "Old", children: [{ text: "x", name: "In" }] };
    const K = (children: Spec[]): WriteOp => ({ op: "createTree", tree: { key: "k", name: "K", children } });
    const A = { text: "A", name: "A" }, B = { text: "B", name: "B" }, New = { text: "New", name: "New", ...styled };
    type Case = { what: string; seed: Spec[]; ops: (ids: { k: string; t: string; source: string; dest: string }) => WriteOp[]; hook?: "fill"; into?: boolean };
    const other = (t: string): WriteOp => ({ op: "patch", nodeId: t, set: { ...styled } });
    const list: Case[] = [
      { what: "an earlier op's style, then a re-send that drops the layer and builds another", seed: [A, old], ops: ({ t }) => [other(t), K([A, New])] },
      { what: "an earlier op's style, then a re-send that drops it and reorders the rest", seed: [A, B, old], ops: ({ t }) => [other(t), K([B, A])] },
      { what: "one re-send that styles a kept text, drops the layer and builds another", seed: [A, old], ops: () => [K([{ ...A, ...styled }, { name: "Box" }])] },
      { what: "an earlier op's style, then the result re-sent, moved out, and its frame deleted", seed: [A], into: true, ops: ({ t, k, source, dest }) => [other(t), K([A, New]), { op: "move", nodeId: k, parentId: dest }, { op: "delete", nodeId: source }] },
      { what: "a colour style carried over to a text built anew, its old layer beside one dropped", seed: [{ text: "C", name: "C", box: { w: 40, h: 20 } }, old], hook: "fill", ops: () => [K([{ text: "C", name: "C", box: { w: 40, h: 20 }, truncate: true, autoResize: "truncate" }])] },
    ];
    for (const c of list) {
      const w = await reviewed();
      const seed = await send(w, [K(c.seed), { op: "createTree", tree: { name: "Else", children: [{ text: "T", name: "T", handle: "t" }] } }, { op: "createTree", tree: { name: "Source", ...(c.into ? { children: [{ text: "x", name: "In" }] } : {}) } }, { op: "createTree", tree: { name: "Dest" } }]);
      if (!seed.ok) throw new Error(seed.error);
      if (c.into) call(named(w, "Source"), "appendChild", named(w, "K"));
      if (c.hook === "fill") {
        const ink = await send(w, [{ op: "createStyles", styles: [{ name: "Ink", kind: "paint", set: { paints: [{ type: "solid", color: "#00ff00" }] } }] }]);
        if (!ink.ok) throw new Error(ink.error);
        await call(named(w, "C"), "setFillStyleIdAsync", String(w.scene.localStyles.paint.find((x) => x.name === "Ink")?.id));
      }
      await w.send({ type: "set-review-writes", on: true });
      const text = named(w, "In");
      const { reply, card, from } = await carded(w, c.ops({ k: String(seed.applied[0]?.id), t: String(seed.applied[1]?.handles?.t), source: String(seed.applied[2]?.id), dest: String(seed.applied[3]?.id) }));
      let typed = false;
      const type = (): void => { if (!typed) { typed = true; text.characters = "Mine"; } };
      if (c.hook === "fill") {
        const make = w.figma.createText;
        w.figma.createText = () => { const n = make?.() ?? {}; const own = n.setFillStyleIdAsync; n.setFillStyleIdAsync = async (...a: unknown[]) => { await (own as (...x: unknown[]) => Promise<void>).apply(n, a); type(); }; return n; };
      } else w.hooks.onStyle = async () => { type(); };
      await press(w, card, "apply");
      w.hooks.onStyle = undefined;
      ok(`[GUARD] ${c.what}: the words stay, the card is shown anew (${String(stateOf(w)?.note)})`,
        typed && text.removed !== true && text.characters === "Mine" && stateOf(w)?.state === "waiting" && w.posted.slice(from).filter((m) => m.type === "review").length === 2);
      await press(w, card, "reject");
      await reply;
    }
  },
}, {
  name: "Apply: layers Figma's own layout moves or resizes as the batch runs are no edit; one moved by hand is (#285)",
  async run() {
    /** Other in an auto-layout frame sits after what is before it: its x follows the text's words, or the layers beside it. */
    const flow = (frame: FakeNode, n: FakeNode): void => {
      Object.defineProperty(n, "x", { configurable: true, enumerable: true, get: () => kids(frame).slice(0, Math.max(0, kids(frame).indexOf(n))).reduce((sum, c) => sum + (c.type === "TEXT" ? 10 * String(c.characters).length : 20 * (1 + kids(c).length)), 0), set: () => { /* the layout's */ } });
    };
    const start = async (): Promise<{ w: World; frame: FakeNode; seed: WriteResult }> => {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "Source", handle: "s", layout: { display: "flex" }, children: [{ text: "One", name: "T", handle: "t" }, { name: "Other", handle: "o", box: { w: 100, h: 50 }, children: [{ name: "In", box: { w: 10, h: 10 }, x: 80, y: 5 }] }] } },
        { op: "createTree", tree: { name: "Dest" } }, { op: "createTree", tree: { key: "k", name: "K", children: [{ name: "A" }] } }]);
      if (!seed.ok) throw new Error(seed.error);
      await w.send({ type: "set-review-writes", on: true });
      flow(named(w, "Source"), named(w, "Other"));
      return { w, frame: named(w, "Source"), seed };
    };
    const once = async (w: World, ops: WriteOp[], what: string): Promise<void> => {
      const { reply, card, from } = await carded(w, ops);
      await press(w, card, "apply");
      const cards = w.posted.slice(from).filter((m) => m.type === "review").length;
      if (cards > 1) await press(w, card, "reject");
      const r = await reply;
      ok(`[GUARD] ${what}: applied at the first press (${String(r.error)})`, r.ok && cards === 1);
    };
    const a = await start();
    const other = named(a.w, "Other"), inside = named(a.w, "In");
    // Other's child keeps to its right edge, and Other itself grows with the words before it.
    inside.constraints = { horizontal: "MAX", vertical: "MIN" };
    other.layoutSizingHorizontal = "FILL";
    const t = named(a.w, "T");
    Object.defineProperty(other, "width", { configurable: true, enumerable: true, get: () => 200 - 10 * String(t.characters).length });
    Object.defineProperty(inside, "x", { configurable: true, enumerable: true, get: () => Number(other.width) - 20, set: () => { /* its constraint's */ } });
    await once(a.w, [{ op: "patch", nodeId: String(a.seed.applied[0]?.handles?.t), set: { text: "Longer words" } }, { op: "delete", nodeId: String(a.seed.applied[0]?.handles?.o) }], "a text's words, and the layer after it deleted");
    const b = await start();
    call(b.frame, "insertChild", 0, named(b.w, "K"));
    await once(b.w, [{ op: "createTree", tree: { key: "k", name: "K", children: [{ name: "A" }, { text: "New", name: "New", styles: { text: "Body" } }] } }, { op: "move", nodeId: String(b.seed.applied[2]?.id), parentId: String(b.seed.applied[1]?.id) }, { op: "delete", nodeId: String(b.seed.applied[0]?.id) }],
      "a keyed result grown in an auto-layout frame, moved out, the frame deleted");
    const c = await start();
    const { reply, card } = await carded(c.w, [{ op: "delete", nodeId: String(c.seed.applied[0]?.handles?.o) }]);
    named(c.w, "In").x = 30;
    await press(c.w, card, "apply");
    ok("[COMPARE] a layer moved by hand inside the one to be deleted: shown anew", named(c.w, "Other").removed !== true && stateOf(c.w)?.state === "waiting");
    await press(c.w, card, "reject");
    await reply;
  },
}, {
  name: "Apply: a group shifted by the layout, a wired layer's new default, an instance of a main the batch changes: no edit (#285)",
  async run() {
    const once = async (w: World, ops: WriteOp[], what: string): Promise<void> => {
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card, from } = await carded(w, ops);
      await press(w, card, "apply");
      const cards = w.posted.slice(from).filter((m) => m.type === "review").length;
      if (cards > 1) await press(w, card, "reject");
      const r = await reply;
      ok(`[GUARD] ${what}: applied at the first press (${String(r.error)})`, r.ok && cards === 1);
    };
    for (const type of ["GROUP", "BOOLEAN_OPERATION"]) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "Row", layout: { display: "flex" }, children: [{ text: "One", name: "T", handle: "t" }, { name: "Old", handle: "o", children: [{ name: "In", box: { w: 10, h: 10 }, x: 5, y: 5 }] }] } }]);
      const old = named(w, "Old"), inside = named(w, "In"), t = named(w, "T");
      delete old.layoutMode;
      old.type = type;
      Object.defineProperty(old, "x", { configurable: true, enumerable: true, get: () => 10 * String(t.characters).length });
      Object.defineProperty(inside, "x", { configurable: true, enumerable: true, get: () => Number(old.x) + 5 }); // in the row, as Figma gives it
      const h = seed.applied[0]?.handles ?? {};
      await once(w, [{ op: "patch", nodeId: String(h.t), set: { text: "Longer words" } }, { op: "delete", nodeId: String(h.o) }], `a ${type} the words before it push along, deleted`);
    }
    const w = await reviewed();
    const comp = (rows: string[], label: string): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT_SET", name: "Pill", columns: ["Size"], props: { Label: { type: "TEXT", default: label } }, variant: { children: [{ name: "L", text: label, propRefs: { characters: "Label" } }] }, rows: rows.map((x) => [x]) } });
    const made = await send(w, [comp(["md", "sm", "lg"], "Go")]);
    if (!made.ok) throw new Error(made.error);
    await once(w, [comp(["md", "sm"], "New")], "a component re-sent with a variant fewer and another default");
    const w2 = await reviewed();
    const seed = await send(w2, [{ op: "createTree", tree: { name: "Holder", handle: "h", children: [{ component: "Badge" }] } }]);
    const inst = kids(named(w2, "Holder"))[0];
    const main = w2.scene.nodes["6:9"] ?? Object.values(w2.scene.nodes).find((n) => n.type === "COMPONENT" && n.name === "Badge");
    if (!inst || !main || !seed.ok) throw new Error("no instance or main: " + String(seed.error));
    Object.defineProperty(inst, "opacity", { configurable: true, enumerable: true, get: () => main.opacity ?? 1 });
    main.opacity = 1;
    await once(w2, [{ op: "patch", nodeId: String(main.id), set: { opacity: 0.5 } }, { op: "delete", nodeId: String(seed.applied[0]?.handles?.h) }], "a main component patched, a frame holding its instance deleted");
  },
}, {
  name: "the card of a component sent again shows each default it replaces, each property it deletes and what it keeps (#322)",
  async run() {
    const w = await reviewed();
    const comp = (label: string, hint: boolean): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Pill", props: { Label: { type: "TEXT", default: label }, On: { type: "BOOLEAN", default: true }, ...(hint ? { Hint: { type: "TEXT", default: "h" } } : {}) },
      children: [{ name: "L", text: label, propRefs: { characters: "Label", visible: "On" } }] } });
    const made = await send(w, [comp("Go", true)]);
    if (!made.ok) throw new Error(made.error);
    const c = named(w, "Pill");
    const key = (n: string): string => Object.keys(c.componentPropertyDefinitions as object).find((k) => k.startsWith(n + "#")) ?? "";
    call(c, "editComponentProperty", key("Label"), { defaultValue: "Designer" });
    call(c, "editComponentProperty", key("On"), { defaultValue: false });
    call(c, "addComponentProperty", "Mine", "BOOLEAN", true);
    const { reply, card } = await carded(w, [comp("New", false)]);
    const text = JSON.stringify(card);
    ok("[KEEP] the card shows the designer's default beside the new one, and the property that goes", text.includes("property 'Label'") && text.includes("“Designer”") && text.includes("“New”") && text.includes("deletes the property 'Hint'"));
    ok("[KEEP] …and what stays", text.includes("keeps the default false") && text.includes("'Mine'") && text.includes("was added in Figma, and stays") && text.indexOf("nothing uses it yet") > 0 && text.indexOf("nothing uses it yet") < text.indexOf("keeps the default false"));
    await press(w, card, "apply");
    const r = await reply;
    ok("[KEEP] …and Apply does just that", r.ok && key("Mine") !== "" && key("Hint") === "" && (c.componentPropertyDefinitions as Record<string, { defaultValue: unknown }>)[key("On")]?.defaultValue === false);
  },
}, {
  name: "Apply: a locked layer bound to a property while the write that sets it is starting keeps its text (#322)",
  async run() {
    const w = await reviewed();
    const pill = (t: string, size: number): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Pill", children: [{ name: "L", text: t }, { name: "Z", text: "z", font: { size } }] } });
    await send(w, [pill("One", 12)]);
    await send(w, [{ op: "createTree", tree: { name: "Side", children: [{ name: "Extra", text: "One" }] } }]);
    const c = named(w, "Pill"), l = named(w, "L"), extra = named(w, "Extra"), z = named(w, "Z");
    const mine = String(call(c, "addComponentProperty", "Mine", "TEXT", "One"));
    l.componentPropertyReferences = { characters: mine };
    call(c, "appendChild", extra);
    const { reply, card } = await carded(w, [pill("Two", 20)]);
    // As the batch sets a sibling's font, before it gets to the property.
    let size: unknown = z.fontSize, done = false;
    Object.defineProperty(z, "fontSize", { configurable: true, enumerable: true, get: () => size, set: (v: unknown) => { size = v; if (!done) { done = true; extra.componentPropertyReferences = { characters: mine }; extra.locked = true; } } });
    void press(w, card, "apply");
    let r: WriteResult | undefined;
    void reply.then((x) => { r = x; });
    await tick(() => r !== undefined || showing(w, card) !== String(card.id));
    ok("[KEEP] the locked layer keeps its text: the write stops, or is shown again", done && extra.characters === "One" && !(r && r.ok));
  },
}, {
  name: "Apply: something Figma moves that the check does not know is put back and run again, the designer's edits still seen (#285)",
  async run() {
    for (const edit of [false, true]) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "One", name: "T", handle: "t" }, { text: "B", name: "B", handle: "b" }, { name: "Odd", handle: "o" }] } }]);
      const h = seed.applied[0]?.handles ?? {};
      const t = named(w, "T"), b = named(w, "B"), odd = named(w, "Odd");
      // Its opacity follows T's words: nothing Figma does, so nothing the check could know.
      Object.defineProperty(odd, "opacity", { configurable: true, enumerable: true, get: () => (t.characters === "Two" ? 0.5 : 1) });
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card, from } = await carded(w, [{ op: "patch", nodeId: String(h.t), set: { text: "Two" } }, { op: "patch", nodeId: String(h.b), set: { styles: { text: "Body" }, text: "C" } }, { op: "delete", nodeId: String(h.o) }]);
      let n = 0;
      // On the second run: the designer writes in B while its style is set.
      w.hooks.onStyle = async () => { if (++n === 2 && edit) b.characters = "Mine"; };
      await press(w, card, "apply");
      w.hooks.onStyle = undefined;
      const cards = w.posted.slice(from).filter((m) => m.type === "review").length;
      if (!edit) {
        const r = await reply;
        ok(`[GUARD] a move the check does not know: the batch runs again and lands at one press (${n} runs; ${String(r.error)})`, r.ok && cards === 1 && n === 2 && t.characters === "Two" && odd.removed === true && w.notified.filter((x) => /applied 3 edits/.test(x)).length === 1);
      } else {
        ok(`[GUARD] …an edit made during that second run is still seen (${String(b.characters)}, ${String(stateOf(w)?.note)})`, cards === 2 && b.characters === "Mine" && t.characters === "One" && odd.removed !== true && stateOf(w)?.state === "waiting");
        await press(w, card, "reject");
        await reply;
      }
    }
  },
}, {
  name: "Apply: while a main component's layer is being styled, or instances of one follow a new layer, an edit elsewhere is still seen (#285)",
  async run() {
    for (const paint of [true, false]) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createStyles", styles: [{ name: "Ink", kind: "paint", set: { paints: [{ type: "solid", color: "#00ff00" }] } }] },
        { op: "createTree", tree: { type: "COMPONENT", name: "Pill", children: [{ text: "L", name: "L", handle: "l" }] } }, { op: "createTree", tree: { name: "S", children: [{ text: "X", name: "X", handle: "x" }] } }]);
      if (!seed.ok) throw new Error(seed.error);
      const l = String(seed.applied[1]?.handles?.l), x = named(w, "X"), layer = named(w, "L");
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card, from } = await carded(w, paint
        ? [{ op: "patch", nodeId: l, set: { styles: { fill: "Ink" } } }, { op: "patch", nodeId: String(x.id), set: { fills: [{ type: "solid", color: "#0000ff" }] } }]
        : [{ op: "patch", nodeId: l, set: { styles: { text: "Body" } } }, { op: "patch", nodeId: String(x.id), set: { styles: { text: "Body" } } }]);
      const method = paint ? "setFillStyleIdAsync" : "setTextStyleIdAsync";
      const own = layer[method];
      let on = false;
      layer[method] = async (...a: unknown[]) => { await (own as (...y: unknown[]) => Promise<void>).apply(layer, a); if (!on) { on = true; if (paint) x.fills = solid("#ff0000"); else x.fontSize = 33; } };
      await press(w, card, "apply");
      ok(`[GUARD] ${paint ? "a colour" : "a font size"} given to another layer while a main component's text is styled: kept, the card shown anew (${hex(x)}, ${String(x.fontSize)}; ${String(stateOf(w)?.note)})`,
        on && (paint ? hex(x) === "#ff0000" : x.fontSize === 33) && stateOf(w)?.state === "waiting" && w.posted.slice(from).filter((m) => m.type === "review").length === 2);
      await press(w, card, "reject");
      await reply;
    }
    // Eight layers that go each read something the first op moves, one after another as they are looked at.
    const w = await reviewed();
    const rows = Array.from({ length: 8 }, (_, i) => ({ name: "Odd" + i, handle: "o" + i }));
    const seed = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "One", name: "T", handle: "t" }, { text: "Y", name: "Y", handle: "y" }, ...rows] } }]);
    const h = seed.applied[0]?.handles ?? {}, t = named(w, "T"), y = named(w, "Y");
    for (const o of rows) Object.defineProperty(named(w, o.name), "opacity", { configurable: true, enumerable: true, get: () => (t.characters === "Two" ? 0.5 : 1) });
    await w.send({ type: "set-review-writes", on: true });
    const { reply, card } = await carded(w, [{ op: "patch", nodeId: String(h.t), set: { text: "Two" } }, { op: "patch", nodeId: String(h.y), set: { styles: { text: "Body" }, text: "C" } }, ...rows.map((o): WriteOp => ({ op: "delete", nodeId: String(h[o.handle]) }))]);
    let runs = 0;
    w.hooks.onStyle = async () => { if (++runs === 2) y.characters = "Mine"; };
    await press(w, card, "apply");
    w.hooks.onStyle = undefined;
    ok(`[GUARD] eight such layers: one more run, not eight, and words typed in it are kept (${runs} runs, ${String(y.characters)})`, runs === 2 && y.characters === "Mine" && stateOf(w)?.state === "waiting");
    await press(w, card, "reject");
    await reply;
  },
}, {
  name: "A batch run again says every Undo it takes, its first run's too (#285)",
  async run() {
    const steps: number[] = [], real: number[] = [];
    for (const odd of [false, true]) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "Odd", handle: "o" }] } }]);
      const n = named(w, "Odd");
      if (odd) Object.defineProperty(n, "opacity", { configurable: true, enumerable: true, get: () => (w.alive().some((x) => x.type === "COMPONENT" && x.name === "Fresh") ? 0.5 : 1) });
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card } = await carded(w, [{ op: "createTree", tree: { type: "COMPONENT", name: "Fresh", props: { A: { type: "TEXT", default: "a" }, B: { type: "TEXT", default: "b" } }, children: [{ text: "a", name: "A", propRefs: { characters: "A" } }, { text: "b", name: "B", propRefs: { characters: "B" } }] } }, { op: "delete", nodeId: String(seed.applied[0]?.handles?.o) }]);
      const before = w.undo.implicit;
      await press(w, card, "apply");
      const r = await reply;
      if (!r.ok) throw new Error(r.error);
      steps.push(r.undoSteps ?? 1);
      real.push(w.undo.implicit - before + 1);
    }
    ok(`[GUARD] ${JSON.stringify(steps)} said, ${JSON.stringify(real)} steps ended by Figma`, steps[0] === real[0] && steps[1] === real[1] && (steps[1] ?? 0) > (steps[0] ?? 0));
  },
}, {
  name: "Apply: a component re-sent with a new layer, rows holding its instances dropped: lands, never refused (#285)",
  async run() {
    for (const edit of [false, true]) {
      const w = await reviewed();
      const comp = (extra: Spec[]): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Pill", children: [{ name: "A" }, ...extra] } });
      const list = (n: number): WriteOp => ({ op: "createTree", tree: { key: "k", name: "K", children: Array.from({ length: n }, (_, i) => ({ name: "Row" + i, children: [{ name: "Slot" }] })) } });
      const seed = await send(w, [comp([]), list(3), { op: "createTree", tree: { name: "S", children: [{ text: "Y", name: "Y", handle: "y" }] } }]);
      if (!seed.ok) throw new Error(seed.error);
      const main = w.alive().find((n) => n.type === "COMPONENT" && n.name === "Pill");
      // Each row's instance follows its main: a layer of its own, by a new id, for each one the main has.
      const slots = w.alive().filter((n) => n.name === "Slot");
      slots.forEach((slot, i) => {
        slot.type = "INSTANCE";
        Object.defineProperty(slot, "children", { configurable: true, enumerable: true, get: () => kids(main).map((c) => ({ id: "I" + i + ";" + String(c.id), type: "RECTANGLE", name: c.name, visible: true, parent: slot, removed: false })) });
      });
      await w.send({ type: "set-review-writes", on: true });
      const y = named(w, "Y");
      const { reply, card } = await carded(w, [comp([{ text: "New", name: "New", styles: { text: "Body" } }]), list(1), { op: "patch", nodeId: String(y.id), set: { text: "Z" } }]);
      let runs = 0;
      w.hooks.onStyle = async () => { if (++runs === 1 && edit) y.characters = "Mine"; };
      await press(w, card, "apply");
      w.hooks.onStyle = undefined;
      if (edit) { ok(`[GUARD] …words typed elsewhere meanwhile are kept (${String(y.characters)})`, y.characters === "Mine" && stateOf(w)?.state === "waiting"); await press(w, card, "reject"); await reply; continue; }
      const r = await reply;
      ok(`[GUARD] it lands at one press, in ${runs} run (${kids(named(w, "K")).map((n) => n.name).join()}; ${String(r.error)})`, r.ok && runs === 1 && kids(named(w, "K")).length === 1 && y.characters === "Z" && kids(main).length === 2);
    }
  },
}, {
  name: "Apply: instances follow a main the batch restyles, however many texts it has; what the designer set on one is seen (#285)",
  async run() {
    /** A screen holding an instance of `main`: its layers mirror the main's, by ids of their own, new ones each time the main's are. */
    const mirror = (inst: FakeNode, main: FakeNode | undefined): void => {
      inst.type = "INSTANCE";
      const own = new Map<string, FakeNode>();
      const of = (c: FakeNode): FakeNode => {
        const id = "I" + String(inst.id) + ";" + String(c.id);
        let m = own.get(id);
        if (!m) { const made: FakeNode = { id, type: "RECTANGLE", removed: false, visible: true, parent: inst }; for (const k of ["name", "fills", "textStyleId", "characters", "opacity"]) Object.defineProperty(made, k, { configurable: true, enumerable: true, get: () => c[k] }); own.set(id, made); m = made; }
        return m;
      };
      Object.defineProperty(inst, "children", { configurable: true, enumerable: true, get: () => kids(main).map(of) });
    };
    const texts = Array.from({ length: 25 }, (_, i) => ({ text: "T" + i, name: "T" + i, handle: "t" + i }));
    for (const edit of ["none", "override"] as const) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { type: "COMPONENT", name: "Pill", children: texts } }, { op: "createTree", tree: { name: "Old", children: [{ name: "Inst" }] } }]);
      const h = seed.applied[0]?.handles ?? {};
      const inst = named(w, "Inst");
      mirror(inst, w.alive().find((n) => n.type === "COMPONENT" && n.name === "Pill"));
      inst.overrides = [];
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card, from } = await carded(w, [...texts.map((x): WriteOp => ({ op: "patch", nodeId: String(h[x.handle]), set: { styles: { text: "Body" } } })), { op: "delete", nodeId: String(seed.applied[1]?.id) }]);
      let runs = 0;
      w.hooks.onStyle = async () => {
        if (++runs !== 1 || edit === "none") return;
        const first = kids(inst)[0];
        if (first) { Object.defineProperty(first, "opacity", { value: 0.3, configurable: true }); inst.overrides = [{ id: String(first.id), overriddenFields: ["opacity"] }]; }
      };
      await press(w, card, "apply");
      w.hooks.onStyle = undefined;
      if (edit === "none") { const r = await reply; ok(`[GUARD] 25 texts of a main styled, a screen with its instance deleted: one run (${runs} styles set; ${String(r.error)})`, r.ok && runs === 25); continue; }
      ok(`[GUARD] …an opacity the designer gave a layer of that instance meanwhile: not deleted, the card shown anew (${String(stateOf(w)?.note)})`, named(w, "Old").removed !== true && w.posted.slice(from).filter((m) => m.type === "review").length === 2);
      await press(w, card, "reject");
      await reply;
    }
  },
}, {
  name: "Apply: a new layer wired to a new property is not said deleted when its batch is put back; a layer gone unreadable is never deleted unseen (#285)",
  async run() {
    const w = await reviewed();
    const comp = (extra: Spec[], props: Spec = {}): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Pill", ...(Object.keys(props).length ? { props } : {}), children: [{ name: "A" }, ...extra] } });
    const seed = await send(w, [comp([]), { op: "createTree", tree: { name: "S", children: [{ text: "T", name: "T", handle: "t" }, { name: "Odd", handle: "o" }] } }]);
    const h = seed.applied[0]?.handles ?? seed.applied[1]?.handles ?? {};
    const t = named(w, "T");
    Object.defineProperty(named(w, "Odd"), "opacity", { configurable: true, enumerable: true, get: () => (t.characters === "Two" ? 0.5 : 1) });
    await w.send({ type: "set-review-writes", on: true });
    const a = await carded(w, [comp([{ text: "Go", name: "L", propRefs: { characters: "Label" } }], { Label: { type: "TEXT", default: "Go" } }), { op: "patch", nodeId: String(h.t), set: { text: "Two" } }, { op: "delete", nodeId: String(h.o) }]);
    await press(w, a.card, "apply");
    const ra = await a.reply;
    ok(`[GUARD] a check trips after a new layer was wired: run again, and it lands (${String(ra.error)})`, ra.ok && t.characters === "Two");
    const w2 = await reviewed();
    await send(w2, [comp([])]);
    const b = await carded(w2, [comp([{ text: "Go", name: "L", propRefs: { characters: "Label" } }], { Label: { type: "TEXT", default: "Go" } }), { op: "setFill", nodeId: "gone:1", color: "#fff" }]);
    await press(w2, b.card, "apply");
    const failed = await b.reply;
    ok(`[GUARD] …and a batch put back never says that layer was deleted from the file (${String(failed.error)})`, !failed.ok && !/deleted from the file/.test(failed.error ?? ""));
    const w3 = await reviewed();
    const seed3 = await send(w3, [{ op: "createTree", tree: { name: "S", children: [{ text: "T", name: "T", handle: "t" }, { name: "Old", handle: "o", children: [{ text: "x", name: "In" }] }] } }]);
    const h3 = seed3.applied[0]?.handles ?? {}, t3 = named(w3, "T"), old = named(w3, "Old"), inside = named(w3, "In");
    const own = old.layoutMode;
    Object.defineProperty(old, "layoutMode", { configurable: true, enumerable: true, get: () => { if (t3.characters === "Two") throw new Error("in get_layoutMode: broken"); return own; } });
    await w3.send({ type: "set-review-writes", on: true });
    const c = await carded(w3, [{ op: "patch", nodeId: String(h3.t), set: { text: "Two" } }, { op: "delete", nodeId: String(h3.o) }]);
    await press(w3, c.card, "apply");
    const rc = await c.reply;
    ok(`[GUARD] a layer Figma cannot read once the batch runs: not deleted, the batch put back (${String(rc.error)})`, !rc.ok && old.removed !== true && inside.removed !== true && t3.characters === "T");
  },
}, {
  name: "Apply: an instance in a frame about to go, swapped, given a mode or a note, or unable to say its overrides: every edit is seen (#285)",
  async run() {
    const edits: Record<string, (inst: FakeNode, w: World) => void> = {
      "swapped for another component": (i) => { const other = { id: "other:1", type: "COMPONENT", name: "Other" }; i.getMainComponentAsync = async () => other; },
      "given a variable mode": (i) => { i.explicitVariableModes = { "VariableCollectionId:7:1": "7:1" }; },
      "given a note": (i) => { i.annotations = [{ label: "Check this" }]; },
      "a layer of it given a mode": (i) => { const c = kids(i)[0]; if (c) c.explicitVariableModes = { "VariableCollectionId:7:1": "7:1" }; },
      "a layer of it changed, its overrides unreadable": (i) => { const c = kids(i)[0]; if (c) c.opacity = 0.3; },
      "a listed width set again": (i) => { const c = kids(i)[0]; if (c) c.width = 77; },
    };
    for (const [what, edit] of Object.entries(edits)) for (const when of ["while the card waits", "while a style is set"]) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "T", name: "T", handle: "t" }] } }, { op: "createTree", tree: { name: "Old", children: [{ component: "Badge", name: "Leading icon" }] } }]);
      const inst = kids(named(w, "Old"))[0];
      if (!inst || !seed.ok) throw new Error("no instance: " + String(seed.error));
      const layer: FakeNode = { id: "I" + String(inst.id) + ";9:9", type: "RECTANGLE", name: "Shape", visible: true, opacity: 1, width: 10, height: 10, removed: false, parent: inst };
      inst.children = [layer];
      inst.overrides = what.startsWith("a listed") ? [{ id: String(layer.id), overriddenFields: ["width"] }] : [];
      if (what.includes("unreadable")) Object.defineProperty(inst, "overrides", { configurable: true, get: () => { throw new Error("in get_overrides: Component set for node has existing errors"); } });
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card, from } = await carded(w, [{ op: "patch", nodeId: String(seed.applied[0]?.handles?.t), set: { styles: { text: "Body" } } }, { op: "delete", nodeId: String(seed.applied[1]?.id) }]);
      let on = false;
      if (when === "while the card waits") edit(inst, w);
      else w.hooks.onStyle = async () => { if (!on) { on = true; edit(inst, w); } };
      await press(w, card, "apply");
      w.hooks.onStyle = undefined;
      ok(`[COMPARE] ${what}, ${when}: not deleted, the card shown anew (${String(stateOf(w)?.note)})`, named(w, "Old").removed !== true && stateOf(w)?.state === "waiting" && w.posted.slice(from).filter((m) => m.type === "review").length === 2);
      await press(w, card, "reject");
      await reply;
    }
  },
}, {
  // #321: an instance's main component is read with an await, so the reads before a delete are a few milliseconds in
  // which the designer can still act. Whatever they do there is seen in the same turn as the delete.
  name: "Apply: a layer about to go changed during the very reads before the delete is not deleted: the card is shown anew (#321)",
  async run() {
    const other = { id: "other:1", type: "COMPONENT", name: "Other" };
    const shape = (inst: FakeNode, main: string): FakeNode => ({ id: "I" + String(inst.id) + ";" + main, type: "RECTANGLE", name: "Shape", visible: true, opacity: 1, width: 10, height: 10, removed: false, parent: inst });
    type Edit = (a: FakeNode, w: World) => void;
    const edits: Record<string, Edit> = {
      // A swap gives the instance the other component's layers, whose ids say which component they are of.
      "swapped for another component": (a) => { a.getMainComponentAsync = async () => other; a.children = [shape(a, "7:7")]; },
      "swapped, an instance named by hand whose components have no layers": (a) => { a.getMainComponentAsync = async () => other; a.fills = solid("#00ff00"); },
      "moved out of the frame": (a, w) => { call(w.figma.currentPage, "appendChild", a); },
      "locked": (a) => { a.locked = true; },
      "edited by hand": (a) => { a.opacity = 0.3; },
      "a text beside it retyped": (_a, w) => { named(w, "Note").characters = "Keep me"; },
      "nothing": () => {},
    };
    for (const [what, edit] of Object.entries(edits)) for (const how of ["a delete", "a re-send that drops it"]) {
      const w = await reviewed();
      const old = { name: "Old", handle: "old", children: [{ component: "Badge", name: "First" }, { component: "Badge", name: "Second" }, { text: "Note", name: "Note" }] };
      const seed = await send(w, [{ op: "createTree", tree: { key: "k", name: "K", children: [{ name: "Keep", handle: "keep" }, old] } }]);
      const [a, b] = kids(named(w, "Old"));
      if (!a || !b || !seed.ok) throw new Error("no instances: " + String(seed.error));
      a.overrides = [];
      b.overrides = [];
      a.children = what.includes("no layers") ? [] : [shape(a, "9:9")];
      b.children = [shape(b, "9:9")];
      const main = b.mainComponent;
      let armed = false, hit = 0;
      // The second instance's read, in the reads right before the removals, takes a moment: the first one's is done by then.
      b.getMainComponentAsync = async () => {
        if (armed && /stillMains/.test(new Error().stack ?? "")) { armed = false; hit++; await new Promise((r) => setTimeout(r, 0)); edit(a, w); }
        return main;
      };
      await w.send({ type: "set-review-writes", on: true });
      const ops: WriteOp[] = how === "a delete" ? [{ op: "delete", nodeId: String(seed.applied[0]?.handles?.old) }] : [{ op: "createTree", tree: { key: "k", name: "K", children: [{ name: "Keep", handle: "keep" }] } }];
      const { reply, card, from } = await carded(w, ops);
      armed = true;
      await press(w, card, "apply");
      // The run is done once it answered, or the card is back anew and waiting.
      let done: WriteResult | undefined;
      void reply.then((x) => { done = x; });
      await tick(() => done !== undefined || (w.posted.slice(from).filter((m) => m.type === "review").length === 2 && stateOf(w)?.state === "waiting"));
      const cards = w.posted.slice(from).filter((m) => m.type === "review").length;
      if (what === "nothing") {
        const r = await reply;
        ok(`[SWAP-WINDOW] ${how}, nothing done meanwhile: it goes, on the one card (${String(r.error)}; ${cards} card(s), ${hit} read(s))`, r.ok && hit === 1 && cards === 1 && !w.alive().some((n) => n.name === "Old"));
        continue;
      }
      // A lock is never written through: the removal is refused (decisions 24 and 27), the layer stays.
      if (what === "locked") ok(`[SWAP-WINDOW] ${how}, locked during the reads before it: refused, nothing removed (${String(done?.error)})`, hit === 1 && done?.ok === false && /locked/.test(done.error ?? "") && done.applied.length === 0 && kids(named(w, "Old")).length === 3);
      else ok(`[SWAP-WINDOW] ${how}, ${what} during the reads before it: not removed, the card shown anew (${String(stateOf(w)?.note)}; ${cards} card(s), ${hit} read(s))`,
        hit === 1 && done === undefined && w.alive().some((n) => n.name === "Old") && stateOf(w)?.state === "waiting" && cards === 2);
      if (done === undefined) await press(w, card, "reject");
      await reply;
    }
    // A delete nobody touches is not refused, and what it reads of each instance does not grow with how many go.
    const cost = async (n: number): Promise<{ ok: boolean; gone: boolean; cards: number; reads: number; error?: string | undefined }> => {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "Old", handle: "old", children: Array.from({ length: n }, (_, i) => ({ component: "Badge", name: "Icon " + i })) } }]);
      if (!seed.ok) throw new Error("not built: " + String(seed.error));
      let reads = 0;
      for (const inst of kids(named(w, "Old"))) {
        inst.overrides = [];
        const layers = [shape(inst, "9:9")];
        Object.defineProperty(inst, "children", { configurable: true, enumerable: true, get: () => { reads++; return layers; } });
      }
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card, from } = await carded(w, [{ op: "delete", nodeId: String(seed.applied[0]?.id) }]);
      await press(w, card, "apply");
      const r = await reply;
      return { ok: r.ok, gone: !w.alive().some((x) => x.name === "Old"), cards: w.posted.slice(from).filter((m) => m.type === "review").length, reads: reads / n, error: r.error };
    };
    const few = await cost(40), many = await cost(160);
    ok(`[SWAP-WINDOW] a frame of 160 instances nobody touched: deleted on its one card (${String(many.error ?? "ok")}; ${many.cards} card)`, few.ok && few.gone && many.ok && many.gone && many.cards === 1);
    ok(`[SWAP-WINDOW] …and each instance's layers are read as often at 160 as at 40 (${few.reads} and ${many.reads} reads an instance)`, few.reads === many.reads && many.reads > 0 && many.reads <= 40);
  },
}, {
  // #321: Figma makes a new frame or text on the current page, and the op then moves it into its parent. A later op of the
  // batch that names a place among that page's layers saw one layer more there for a moment, took it for the designer's,
  // and the whole batch was put back and run again.
  name: "Apply: a new frame or text beside a move to a place on the page it was made on: the batch runs once (#321)",
  async run() {
    for (const kind of ["createFrame", "createText"] as const) for (const into of ["a frame on the page", "the page itself"]) {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "Box" } }, { op: "createTree", tree: { name: "Mover" } }, { op: "createTree", tree: { name: "Last" } }]);
      if (!seed.ok) throw new Error("not built: " + String(seed.error));
      const page = w.figma.currentPage as FakeNode;
      const parentId = into === "the page itself" ? String(page.id) : String(seed.applied[0]?.id);
      await w.send({ type: "set-review-writes", on: true });
      const made = w.made.length;
      const create: WriteOp = kind === "createFrame" ? { op: "createFrame", parentId, name: "New", width: 10, height: 10 } : { op: "createText", parentId, text: "New" };
      const { reply, card, from } = await carded(w, [create, { op: "move", nodeId: String(seed.applied[2]?.id), parentId: String(page.id), index: 0 }]);
      await press(w, card, "apply");
      const r = await reply;
      const built = w.made.slice(made).filter((n) => n.type === (kind === "createFrame" ? "FRAME" : "TEXT")).length;
      const order = kids(page).map((n) => (w.made.slice(made).includes(n) ? "New" : String(n.name))).filter((n) => ["Box", "Mover", "Last", "New"].includes(n)).join(",");
      ok(`[RUN-ONCE] ${kind} into ${into}, then a move to the top of that page: applied, the layer made once (${String(r.error ?? "ok")}; made ${built}; ${order}; ${w.posted.slice(from).filter((m) => m.type === "review").length} card)`,
        r.ok && built === 1 && order === (into === "the page itself" ? "Last,Box,Mover,New" : "Last,Box,Mover") && w.posted.slice(from).filter((m) => m.type === "review").length === 1);
    }
  },
}, {
  name: "Apply: a main component's change that swaps an instance nested in many frames about to go: one more run, not one each (#285)",
  async run() {
    {
      const w = await reviewed();
      const rows = Array.from({ length: 60 }, (_, i) => "Old" + i);
      // (At most 50 ops in a batch: the rows are a keyed re-send's.)
      const list = (names: string[]): WriteOp => ({ op: "createTree", tree: { key: "k", name: "K", children: names.map((name) => ({ name, children: [{ name: "Inst" }] })) } });
      const seed = await send(w, [list(["Keep", ...rows]), { op: "createTree", tree: { name: "S", children: [{ text: "One", name: "T", handle: "t" }] } }]);
      const t = named(w, "T");
      for (const inst of w.alive().filter((n) => n.name === "Inst")) {
        inst.type = "INSTANCE";
        inst.overrides = [];
        // The main of each follows what the first op changes, as a nested instance's does.
        inst.getMainComponentAsync = async () => ({ id: t.characters === "Two" ? "m:2" : "m:1", type: "COMPONENT" });
      }
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card } = await carded(w, [{ op: "patch", nodeId: String(seed.applied[1]?.handles?.t), set: { styles: { text: "Body" }, text: "Two" } }, list(["Keep"])]);
      let runs = 0;
      w.hooks.onStyle = async () => { runs++; };
      await press(w, card, "apply");
      w.hooks.onStyle = undefined;
      const r = await reply;
      ok(`[GUARD] 60 such frames: ${runs} runs (${String(r.error)})`, r.ok && runs === 2 && kids(named(w, "K")).length === 1);
    }
  },
}, {
  name: "Apply: whatever a write overwrites or removes is compared: where a layer is, lists, a component's properties and wiring (#285)",
  async run() {
    type Setup = { ops: WriteOp[]; edit: () => void; kept: () => boolean };
    const component = (label: string, more: Spec = {}): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Pill", props: { Label: { type: "TEXT", default: label }, ...more }, children: [{ name: "L", text: label, propRefs: { characters: "Label" } }] } });
    const defs = (n: FakeNode): Record<string, { type: string; defaultValue: unknown }> => n.componentPropertyDefinitions as Record<string, { type: string; defaultValue: unknown }>;
    const cases: Record<string, (w: World) => Promise<Setup>> = {
      "a frame to be deleted moved into a main component": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old" } }, { op: "createTree", tree: { type: "COMPONENT", name: "Tile", children: [{ name: "A" }] } }]);
        const old = named(w, "Old");
        return { ops: [{ op: "delete", nodeId: String(old.id) }], edit: () => { call(named(w, "Tile"), "appendChild", old); }, kept: () => old.removed !== true };
      },
      "a frame to be deleted dragged along the canvas": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old" } }]);
        const old = named(w, "Old");
        return { ops: [{ op: "delete", nodeId: String(old.id) }], edit: () => { old.x = Number(old.x) + 240; }, kept: () => old.removed !== true };
      },
      "a list made of a text whose runs are set": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "S", children: [{ text: "One two", name: "T" }] } }]);
        const t = named(w, "T");
        return { ops: [{ op: "patch", nodeId: String(t.id), set: { runs: [{ text: "One two" }] } }], edit: () => { call(t, "setRangeListOptions", 0, 7, { type: "UNORDERED" }); }, kept: () => JSON.stringify(t.listOptions).includes("UNORDERED") };
      },
      "a list made of a text in a frame to be deleted": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old", children: [{ text: "One two", name: "T" }] } }]);
        const t = named(w, "T");
        return { ops: [{ op: "delete", nodeId: String(named(w, "Old").id) }], edit: () => { call(t, "setRangeListOptions", 0, 7, { type: "UNORDERED" }); }, kept: () => t.removed !== true };
      },
      "a property's default changed on a component sent again": async (w) => {
        await send(w, [component("Initial")]);
        const c = named(w, "Pill"), key = Object.keys(defs(c))[0] ?? "";
        return { ops: [component("Proposed")], edit: () => { call(c, "editComponentProperty", key, { defaultValue: "Designer" }); }, kept: () => defs(c)[key]?.defaultValue === "Designer" };
      },
      // A slot is the designer's (a write cannot make one yet), and so is what they wrote about it (#321).
      "a slot's description changed on a component sent again": async (w) => {
        await send(w, [component("Initial")]);
        const c = named(w, "Pill"), key = Object.keys(defs(c))[0] ?? "";
        const slot = { type: "SLOT", description: "Takes a row" };
        const real = Object.getOwnPropertyDescriptor(c, "componentPropertyDefinitions");
        const own = (): Record<string, unknown> => (real && real.get ? (real.get.call(c) as Record<string, unknown>) : {});
        Object.defineProperty(c, "componentPropertyDefinitions", { configurable: true, enumerable: true, get: () => ({ ...own(), "Body#9:1": { ...slot } }) });
        return { ops: [component("Proposed")], edit: () => { slot.description = "Rows only, at most three"; }, kept: () => slot.description === "Rows only, at most three" && defs(c)[key]?.defaultValue === "Initial" };
      },
      "a property added by hand to a component sent again": async (w) => {
        await send(w, [component("Initial")]);
        const c = named(w, "Pill");
        return { ops: [component("Proposed")], edit: () => { call(c, "addComponentProperty", "Mine", "BOOLEAN", true); }, kept: () => Object.keys(defs(c)).some((k) => k.startsWith("Mine")) };
      },
      "a text sent again bound to another property of the designer's": async (w) => {
        const pill = (t: string): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Pill", children: [{ name: "L", text: t }] } });
        await send(w, [pill("One")]);
        const c = named(w, "Pill"), l = named(w, "L");
        const a = String(call(c, "addComponentProperty", "A", "TEXT", "One")), b = String(call(c, "addComponentProperty", "B", "TEXT", "One"));
        l.componentPropertyReferences = { characters: a };
        return { ops: [pill("Two")], edit: () => { l.componentPropertyReferences = { characters: b }; }, kept: () => defs(c)[a]?.defaultValue === "One" && defs(c)[b]?.defaultValue === "One" };
      },
      "an unused property's default changed on a component to be deleted": async (w) => {
        await send(w, [{ op: "createTree", tree: { type: "COMPONENT", name: "Pill", props: { On: { type: "BOOLEAN", default: true } }, children: [{ name: "L", propRefs: { visible: "On" } }] } }]);
        const c = named(w, "Pill"), key = Object.keys(defs(c))[0] ?? "";
        named(w, "L").componentPropertyReferences = null;
        return { ops: [{ op: "delete", nodeId: String(c.id) }], edit: () => { call(c, "editComponentProperty", key, { defaultValue: false }); }, kept: () => c.removed !== true };
      },
      "a group to be deleted dragged along the canvas": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old", x: 10, y: 10, children: [{ name: "In", x: 5, y: 5 }] } }]);
        const old = named(w, "Old"), inside = named(w, "In");
        delete old.layoutMode;
        old.type = "GROUP";
        Object.defineProperty(inside, "x", { configurable: true, enumerable: true, get: () => Number(old.x) + 5 });
        return { ops: [{ op: "delete", nodeId: String(old.id) }], edit: () => { old.x = 250; }, kept: () => old.removed !== true };
      },
      "a list made of an instance's overridden text, its frame to be deleted": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old", children: [{ name: "Inst", children: [{ text: "One two", name: "T" }] }] } }]);
        const inst = named(w, "Inst"), t = named(w, "T");
        inst.type = "INSTANCE";
        inst.overrides = [{ id: String(t.id), overriddenFields: ["styledTextSegments"] }];
        return { ops: [{ op: "delete", nodeId: String(named(w, "Old").id) }], edit: () => { call(t, "setRangeListOptions", 0, 7, { type: "UNORDERED" }); }, kept: () => t.removed !== true };
      },
      "the layers a move is numbered among put in another order": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "X" }] } }, { op: "createTree", tree: { name: "Dest", layout: { display: "flex" }, children: [{ name: "C" }, { name: "D" }] } }]);
        const dest = named(w, "Dest"), x = named(w, "X");
        return { ops: [{ op: "move", nodeId: String(x.id), parentId: String(dest.id), index: 1 }], edit: () => { call(dest, "insertChild", 0, named(w, "D")); }, kept: () => kids(dest).map((n) => n.name).join() === "D,C" };
      },
      "the section a new frame grows resized": async (w) => {
        const s = w.flows?.payments;
        if (!s) throw new Error("no section");
        return { ops: [{ op: "createTree", page: "Flows", section: "Payments", tree: { name: "Big", x: 25, y: 25, box: { w: 1200, h: 1200 } } }], edit: () => { call(s, "resizeWithoutConstraints", 580, 580); }, kept: () => s.width === 580 && s.height === 580 };
      },
      "a section a new frame grows once the batch moved its own section in, resized": async (w) => {
        const s = w.flows?.payments, lib = w.flows?.library, cards = w.flows?.cards;
        if (!s || !lib || !cards) throw new Error("no sections");
        return { ops: [{ op: "move", nodeId: String(cards.id), parentId: String(s.id) }, { op: "createTree", page: "Flows", section: String(cards.id), tree: { name: "Big", x: 25, y: 25, box: { w: 1200, h: 1200 } } }], edit: () => { call(s, "resizeWithoutConstraints", 550, Number(s.height)); }, kept: () => s.width === 550 && cards.parent !== s };
      },
      "a layer flipped in a frame to be deleted": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old", layout: { display: "flex" }, children: [{ name: "In" }] } }]);
        const inside = named(w, "In"), old = named(w, "Old");
        inside.relativeTransform = [[1, 0, 0], [0, 1, 0]];
        return { ops: [{ op: "delete", nodeId: String(old.id) }], edit: () => { inside.relativeTransform = [[1, 0, 0], [0, -1, 40]]; }, kept: () => old.removed !== true };
      },
      "a point moved in a vector that fills a frame to be deleted": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old", layout: { display: "flex" }, children: [{ name: "In", widthMode: "fill" }] } }]);
        const inside = named(w, "In"), old = named(w, "Old");
        const net = (x: number): unknown => ({ vertices: [{ x: 0, y: 0 }, { x, y: 30 }, { x: 100, y: 100 }], segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }], regions: [] });
        inside.vectorNetwork = net(20);
        return { ops: [{ op: "delete", nodeId: String(old.id) }], edit: () => { inside.vectorNetwork = net(40); }, kept: () => old.removed !== true };
      },
      "a flow renamed that starts in a frame to be deleted": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "Old" } }]);
        const old = named(w, "Old"), page = w.pages.current;
        page.flowStartingPoints = Object.freeze([{ nodeId: String(old.id), name: "Main" }]);
        return { ops: [{ op: "delete", nodeId: String(old.id) }], edit: () => { page.flowStartingPoints = Object.freeze([{ nodeId: String(old.id), name: "Checkout" }]); }, kept: () => old.removed !== true };
      },
      "a layer to be moved put somewhere else first": async (w) => {
        await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "X", x: 5, y: 5 }] } }, { op: "createTree", tree: { name: "Dest" } }]);
        const x = named(w, "X");
        return { ops: [{ op: "move", nodeId: String(x.id), parentId: String(named(w, "Dest").id) }], edit: () => { x.x = 90; }, kept: () => x.x === 90 && isObj(x.parent) && x.parent.name === "S" };
      },
    };
    for (const [what, make] of Object.entries(cases)) for (const edited of [true, false]) {
      const w = await reviewed({ rich: true, flows: true });
      const c = await make(w);
      await w.send({ type: "set-review-writes", on: true });
      const { reply, card, from } = await carded(w, c.ops);
      if (edited) c.edit();
      await press(w, card, "apply");
      const cards = w.posted.slice(from).filter((m) => m.type === "review").length;
      if (!edited) { const r = await reply; ok(`[COMPARE] ${what}: with no edit it applies at once (${String(r.error)})`, r.ok && cards === 1); continue; }
      ok(`[COMPARE] ${what}: kept, the card shown anew (${String(stateOf(w)?.note)})`, c.kept() && cards === 2 && stateOf(w)?.state === "waiting");
      if (what.includes("main component")) { const l = [...w.posted].reverse().find((m) => m.type === "review")?.lines?.[0]; ok(`[COMPARE] …and it says a main component changes (${l ? lineText({ ...l, ops: [] }) : "none"})`, !!l && /[Mm]ain component 'Tile'/.test(lineText({ ...l, ops: [] }))); }
      await press(w, card, "reject");
      await reply;
    }
  },
}, {
  name: "Every field Figma lets anyone set on a layer is named where one is read before a delete (#285)",
  async run() {
    const file = ["../../node_modules/@figma/plugin-typings/plugin-api.d.ts", "../../figma-plugin/node_modules/@figma/plugin-typings/plugin-api.d.ts"].map((p) => path.join(import.meta.dirname, p)).find((p) => fs.existsSync(p));
    if (!file) throw new Error("no plugin typings");
    const text = fs.readFileSync(file, "utf8").replace(/\/\*[^]*?\*\//g, "");
    const all = new Map([...text.matchAll(/interface (\w+)([^{]*)\{([^]*?)\n\}/g)].map((m) => [String(m[1]), { from: String(m[2]), body: String(m[3]) }] as const));
    // An inventory: a field new in Figma's typings fails here until someone decides how it is compared. (That each one IS
    // compared is the cases above; what nobody reads is still seen by its change event.)
    // The kinds of layer a design file has (FigJam's and Slides' are not this plugin's: manifest editorType).
    const kinds = ["FrameNode", "GroupNode", "SectionNode", "ComponentNode", "ComponentSetNode", "InstanceNode", "TextNode", "TextPathNode", "RectangleNode", "EllipseNode", "PolygonNode", "StarNode", "LineNode", "VectorNode", "BooleanOperationNode", "TransformGroupNode", "SliceNode", "SlotNode"];
    const seen = new Set<string>();
    const walk = (n: string): void => { const i = all.get(n); if (!i || seen.has(n)) return; seen.add(n); for (const m of i.from.matchAll(/\b[A-Z]\w+/g)) walk(m[0]); };
    kinds.forEach(walk);
    const src = ["review-compare", "text-merge", "kept", "patch"].map((f) => fs.readFileSync(path.join(import.meta.dirname, `../../figma-plugin/src/${f}.ts`), "utf8").replace(/\/\/.*|\/\*[^]*?\*\//g, "")).join("\n");
    // Not the designer's to set, or said another way: a deprecated name, a swap (stillMains), what the panel shows open.
    const skip = new Set(["mainComponent", "scaleFactor", "expanded", "inferredAutoLayout", "resolvedVariableModes", "backgrounds", "backgroundStyleId"]);
    const missing = new Set<string>();
    for (const n of seen) for (const m of String(all.get(n)?.body).matchAll(/^ {2}(\w+)\??: /gm)) if (!skip.has(String(m[1])) && !new RegExp(`\\b${String(m[1])}\\b`).test(src)) missing.add(String(m[1]));
    ok(`[COMPARE] ${seen.size} kinds and mixins read from the typings; not compared: ${[...missing].join(", ") || "none"}`, seen.size > 40 && missing.size === 0);
  },
}, {
  name: "Apply: Figma says a layer about to go was changed, in a field nobody reads: the card is shown anew; its own changes are no edit (#285)",
  async run() {
    const w = await reviewed();
    const seed = await send(w, [{ op: "createTree", tree: { name: "Old", children: [{ name: "In" }] } }, { op: "createTree", tree: { name: "Else" } }]);
    const old = named(w, "Old"), inside = named(w, "In"), other = named(w, "Else");
    await w.send({ type: "set-review-writes", on: true });
    const say = (n: FakeNode): void => { w.events.nodeChanges(w.pages.current, [nodeChanged(n, ["somethingNew"])]); };
    const { reply, card, from } = await carded(w, [{ op: "delete", nodeId: String(seed.applied[0]?.id) }]);
    say(old); // at once: the write that made it, told of late
    await new Promise((r) => setTimeout(r, 1100));
    say(other);
    say(inside);
    await press(w, card, "apply");
    const cards = (): number => w.posted.slice(from).filter((m) => m.type === "review").length;
    ok(`[COMPARE] a layer in it changed in some other way: kept, the card shown anew (${String(stateOf(w)?.note)})`, old.removed !== true && cards() === 2 && /'Old' changed/.test(stateOf(w)?.note ?? ""));
    await press(w, card, "apply");
    ok("[COMPARE] …the next Apply deletes it", (await reply).ok && old.removed === true && cards() === 2);
    const second = await carded(w, [{ op: "delete", nodeId: String(other.id) }]);
    say(other);
    await press(w, second.card, "apply");
    ok("[COMPARE] an event right as the card goes up, or of another layer, asks nothing", (await second.reply).ok && other.removed === true);
  },
}, {
  // #321: the plugin keeps the last 1,000 changes Figma tells it of. Past that it cannot say whether a layer about to go
  // was among them, so it asks again; the card says that this is why, and that the same answer then goes through.
  name: "Apply: more changes than the plugin keeps while a delete card waits: it asks again, saying it lost track, and the next Apply goes through (#321)",
  async run() {
    const w = await reviewed();
    const seed = await send(w, [{ op: "createTree", tree: { name: "Old", children: [{ name: "In" }] } }, { op: "createTree", tree: { name: "Busy", children: [{ name: "One" }, { name: "Two" }] } }]);
    const old = named(w, "Old"), busy = [named(w, "One"), named(w, "Two")];
    await w.send({ type: "set-review-writes", on: true });
    const { reply, card, from } = await carded(w, [{ op: "delete", nodeId: String(seed.applied[0]?.id) }]);
    // Someone else is busy elsewhere in the file: two layers by turns, so each change is a record of its own.
    for (let i = 0; i < 1100; i++) w.events.nodeChanges(w.pages.current, [nodeChanged(busy[i % 2] as FakeNode, ["x"])]);
    await press(w, card, "apply");
    const cards = (): number => w.posted.slice(from).filter((m) => m.type === "review").length;
    const note = String(stateOf(w)?.note);
    ok(`[COMPARE] kept, and the card shown anew (${note})`, old.removed !== true && cards() === 2 && stateOf(w)?.state === "waiting");
    ok("[COMPARE] …saying that the plugin lost track, not that the layer changed, and what to do",
      /^Not applied: so much changed in this file while this card was up that the plugin could not tell whether 'Old' changed too\. It shows what the file has now — check it, then answer again: the same answer goes through if nothing else changes\.$/.test(note));
    await press(w, card, "apply");
    ok("[COMPARE] …and the next Apply deletes it", (await reply).ok && old.removed === true && cards() === 2);
  },
}, {
  name: "Apply: a new layer put where a later move counts its place is the batch's own: one run (#285)",
  async run() {
    const w = await reviewed({ flows: true });
    const s = w.flows?.payments;
    await send(w, [{ op: "createTree", tree: { name: "X" } }]);
    if (!s) throw new Error("no section");
    await w.send({ type: "set-review-writes", on: true });
    const made = w.made.length;
    const { reply, card } = await carded(w, [{ op: "createTree", page: "Flows", section: "Payments", tree: { name: "Big", x: 25, y: 700, box: { w: 100, h: 100 } } }, { op: "move", nodeId: String(named(w, "X").id), parentId: String(s.id), index: 0 }]);
    await press(w, card, "apply");
    const r = await reply;
    ok(`[GUARD] made once (${w.made.length - made}; ${String(r.error)})`, r.ok && w.made.length - made === 1 && kids(s)[0]?.name === "X");
  },
}, {
  name: "Apply: an edit on a page nobody opened, and a reorder made while the batch's own new layer is built, are seen (#285)",
  async run() {
    const w = await reviewed();
    const seed = await send(w, [{ op: "createTree", page: "Screens", tree: { name: "Old", children: [{ name: "In" }] } }]);
    if (!seed.ok) throw new Error(seed.error);
    await w.send({ type: "set-review-writes", on: true });
    const page = w.pages.screens;
    const before = w.events.pageHandlers(page);
    const a = await carded(w, [{ op: "delete", nodeId: String(seed.applied[0]?.id) }]);
    await new Promise((r) => setTimeout(r, 1100));
    const watching = w.events.pageHandlers(page);
    w.events.nodeChanges(page, [nodeChanged(named(w, "In"), ["somethingNew"])]);
    await press(w, a.card, "apply");
    ok(`[COMPARE] a page nobody opened is watched once a card waits on a layer of it (${String(stateOf(w)?.note)})`, before === 0 && watching === 1 && named(w, "Old").removed !== true && stateOf(w)?.state === "waiting");
    await press(w, a.card, "reject");
    await a.reply;
    const w2 = await reviewed();
    const s2 = await send(w2, [{ op: "createTree", tree: { name: "S", children: [{ name: "X" }] } }, { op: "createTree", tree: { name: "Dest", layout: { display: "flex" }, children: [{ name: "C" }, { name: "D" }] } }]);
    if (!s2.ok) throw new Error(s2.error);
    await w2.send({ type: "set-review-writes", on: true });
    for (const edit of [true, false]) {
      const dest = named(w2, "Dest");
      const b = await carded(w2, [{ op: "createText", text: "Hi", parentId: String(dest.id) }, { op: "move", nodeId: String(named(w2, "X").id), parentId: String(dest.id), index: 1 }]);
      const load = w2.figma.loadFontAsync;
      let on = false;
      w2.figma.loadFontAsync = async (f) => { if (edit && !on) { on = true; call(dest, "insertChild", 0, named(w2, "D")); } return load?.(f); };
      await press(w2, b.card, "apply");
      if (load) w2.figma.loadFontAsync = load;
      if (edit) {
        ok(`[GUARD] a reorder during the new text's font load: kept, the card shown anew (${kids(dest).map((n) => n.name).join()})`, on && kids(dest).map((n) => n.name).join() === "D,C" && stateOf(w2)?.state === "waiting");
        await press(w2, b.card, "reject");
        await b.reply;
        continue;
      }
      const r = await b.reply;
      ok(`[GUARD] …with none, it applies at once (${kids(dest).map((n) => n.name || n.type).join()}; ${String(r.error)})`, r.ok && kids(dest)[1]?.name === "X");
    }
  },
}, {
  // Figma refuses every read of a set whose variants name different properties, or two of which have the same values
  // (fake-figma.ts setHasErrors, seen live): a re-send passes from one good state to the next with nothing read between.
  name: "Apply: a set sent again with its variant column renamed, its values swapped or a row dropped is renamed in place (#435)",
  async run() {
    const demo = (columns: string[], rows: unknown[][], over: Spec = {}): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT_SET", name: "Demo", variant: { children: [{ type: "TEXT", name: "Label", text: "Go" }] }, columns, rows, ...over } });
    const bool: Spec = { props: { "Show label": { type: "BOOLEAN", default: true } }, variant: { children: [{ type: "TEXT", name: "Label", text: "Go", propRefs: { visible: "Show label" } }] } };
    const defsOf = (n: FakeNode): Record<string, { type: string; variantOptions?: string[] }> => n.componentPropertyDefinitions as Record<string, { type: string; variantOptions?: string[] }>;
    const options = (n: FakeNode): string => JSON.stringify(Object.entries(defsOf(n)).filter(([, d]) => d.type === "VARIANT").map(([k, d]) => [k, d.variantOptions]));
    const names = (set: FakeNode): string => kids(set).map((k) => String(k.name)).join(" | ");
    const start = async (first: WriteOp): Promise<{ w: World; set: FakeNode; ids: string; insts: FakeNode[]; mains: string }> => {
      const w = await reviewed();
      const made = await send(w, [first]);
      if (!made.ok) throw new Error(made.error);
      const set = named(w, "Demo");
      const insts = kids(set).map((v) => call(v, "createInstance") as FakeNode);
      await w.send({ type: "set-review-writes", on: true });
      return { w, set, ids: kids(set).map((k) => String(k.id)).join(), insts, mains: kids(set).map((k) => String(k.id)).join() };
    };
    const mainsOf = (insts: readonly FakeNode[]): string => insts.map((i) => String((i.mainComponent as FakeNode | undefined)?.id)).join();
    const apply = async (w: World, op: WriteOp): Promise<{ r: WriteResult; cards: number }> => {
      const { reply, card, from } = await carded(w, [op]);
      await press(w, card, "apply");
      const cards = w.posted.slice(from).filter((m) => m.type === "review").length;
      if (cards > 1) await press(w, card, "reject");
      let r: WriteResult | undefined;
      void reply.then((x) => { r = x; });
      await tick(() => r !== undefined);
      return { r: r ?? { ok: false, applied: [], error: "no reply" }, cards };
    };

    // The issue's sends, with and without the boolean property, and with and without the option renamed first.
    for (const over of [bool, {}]) for (const step2 of [true, false]) {
      const what = (over === bool ? "with" : "without") + " a boolean property, " + (step2 ? "after" : "without") + " an option renamed";
      const s = await start(demo(["State"], [["Default"], ["Hover"]], over));
      const key = Object.keys(defsOf(s.set)).find((k) => k.startsWith("Show label"));
      const second = step2 ? "Pressed" : "Hover";
      if (step2) { const { r } = await apply(s.w, demo(["State"], [["Default"], [second]], over)); if (!r.ok) throw new Error(r.error); }
      const { r, cards } = await apply(s.w, demo(["Mode"], [["Default"], [second]], over));
      ok(`[VARIANT-NAMES] a column renamed ${what}: it lands at one press (${String(r.error)})`, r.ok && cards === 1);
      ok(`[VARIANT-NAMES] …the property is renamed in place, the ids and the instances kept (${options(s.set)})`, options(s.set) === JSON.stringify([["Mode", ["Default", second]]]) && kids(s.set).map((k) => String(k.id)).join() === s.ids && mainsOf(s.insts) === s.mains &&
        Object.keys(defsOf(s.set)).find((k) => k.startsWith("Show label")) === key);
    }

    // The other ways through a set Figma cannot read.
    const at = (handle: string): Spec => ({ handle });
    const ways: Array<[string, WriteOp, WriteOp, string, string[]]> = [
      ["two values swapped", demo(["S"], [["a", at("x")], ["b", at("y")]]), demo(["S"], [["b", at("x")], ["a", at("y")]]), "S=b | S=a", []],
      ["a column added", demo(["S"], [["a"], ["b"]]), demo(["S", "T"], [["a", "n"], ["b", "n"]]), "S=a, T=n | S=b, T=n", []],
      ["a column dropped", demo(["S", "T"], [["a", "n"], ["b", "n"]]), demo(["S"], [["a"], ["b"]]), "S=a | S=b", []],
      ["a column renamed and a row added", demo(["S"], [["a"], ["b"]]), demo(["M"], [["a"], ["b"], ["c"]]), "M=a | M=b | M=c", []],
      ["a column renamed and a row dropped", demo(["S"], [["a"], ["b"], ["c"]]), demo(["M"], [["a"], ["b"]]), "M=a | M=b", ["S=c"]],
      ["a column renamed and two rows dropped", demo(["S"], [["a"], ["b"], ["c"]]), demo(["M"], [["a"]]), "M=a", ["S=b", "S=c"]],
      ["a value taken from a row dropped", demo(["S"], [["a", at("x")], ["b", at("y")]]), demo(["S"], [["b", at("x")]]), "S=b", ["S=b"]],
    ];
    for (const [what, first, next, after, gone] of ways) {
      const s = await start(first);
      const was = kids(s.set).slice();
      // The name each one had when it was removed.
      const left: string[] = [];
      for (const v of was) { const remove = v.remove as () => void; v.remove = () => { left.push(String(v.name)); remove.call(v); }; }
      const { r, cards } = await apply(s.w, next);
      ok(`[VARIANT-NAMES] ${what}: it lands at one press (${names(s.set)}; ${String(r.error)})`, r.ok && cards === 1 && names(s.set) === after && kids(s.set).filter((k) => was.includes(k)).length === Math.min(was.length - gone.length, kids(s.set).length));
      if (gone.length) ok(`[VARIANT-NAMES] …what goes is removed, and named to the agent, under its own name (${left.join()}; ${String(r.warnings)})`, left.join() === gone.join() && gone.every((g) => String(r.warnings).includes("removing variant '" + g + "' of 'Demo'")) && !JSON.stringify(r).includes("removed 1"));
    }

    // The opposite: a real edit while it runs still stops it, and everything goes back.
    const styled = (text: string): Spec => ({ variant: { children: [{ type: "TEXT", name: "Label", text: "Went", styles: { text } }] } });
    const add = (set: FakeNode, w: World, name: string): void => { const c = w.figma.createComponent?.(); if (!c) throw new Error("no createComponent"); c.name = name; call(set, "appendChild", c); };
    const rename = (set: FakeNode, f: (name: string) => string): void => kids(set).forEach((v) => { v.name = f(String(v.name)); }); // the property itself, as Figma's panel does
    const type = (set: FakeNode): void => { (kids(kids(set)[1])[0] as FakeNode).characters = "Mine"; };
    const abc = demo(["S"], [["a"], ["b"], ["c"]]), ab = demo(["M"], [["a"], ["b"]], styled("Body")); // S renamed to M, c dropped
    type Mid = { set: FakeNode; w: World };
    const edits: Array<[string, WriteOp, WriteOp, (s: Mid) => void, string, ((s: { set: FakeNode }) => boolean)?]> = [
      ["words typed in a variant", abc, ab, ({ set }) => type(set), "S=a | S=b | S=c", ({ set }) => kids(kids(set)[1])[0]?.characters === "Mine"],
      ["a variant's option renamed", abc, ab, ({ set }) => { (kids(set)[1] as FakeNode).name = "M=mine"; }, "S=a | S=mine | S=c"],
      ["a property added", abc, ab, ({ set }) => { call(set, "addComponentProperty", "Mine", "TEXT", "x"); }, "S=a | S=b | S=c", ({ set }) => Object.keys(defsOf(set)).some((k) => k.startsWith("Mine#"))],
      ["the new property renamed", abc, ab, ({ set }) => rename(set, (n) => n.replace("M=", "Kind=")), "Kind=a | Kind=b | Kind=c"],
      ["a variant property added", abc, ab, ({ set }) => rename(set, (n) => n + ", New=x"), "S=a, New=x | S=b, New=x | S=c, New=x"],
      ["an option given the value of a dropped row", abc, ab, ({ set }) => { (kids(set)[1] as FakeNode).name = "M=c"; }, "S=a | S=b | S=c"],
      ["a variant added", abc, ab, ({ set, w }) => { add(set, w, "M=new"); type(set); }, "S=a | S=b | S=c | S=new"],
      ["a variant added with a dropped row's value", abc, ab, ({ set, w }) => { add(set, w, "M=c"); type(set); }, "S=a | S=b | S=c | S=c 2"],
      ["an option renamed, a column dropped", demo(["S", "T"], [["a", "n"], ["b", "m"]]), demo(["S"], [["a"], ["b"]], styled("Body")), ({ set }) => { (kids(set)[1] as FakeNode).name = "S=mine"; }, "S=a, T=n | S=mine, T=m"],
      ["an option renamed, a column added", demo(["S"], [["a"], ["b"]]), demo(["S", "T"], [["a", "n"], ["b", "n"]], styled("Body")), ({ set }) => { (kids(set)[1] as FakeNode).name = "S=mine, T=n"; }, "S=a | S=mine"],
      ["an option renamed, the columns reordered and one renamed", demo(["S", "T"], [["a", "n"], ["b", "m"]]), demo(["T", "M"], [["n", "a"], ["m", "b"]], styled("Body")), ({ set }) => { (kids(set)[1] as FakeNode).name = "T=m, M=mine"; }, "S=a, T=n | S=mine, T=m"],
      ["the kept property renamed, a column dropped", demo(["S", "T"], [["a", "n"], ["b", "m"]]), demo(["S"], [["a"], ["b"]], styled("Body")), ({ set }) => rename(set, (n) => n.replace("S=", "Kind=")), "Kind=a, T=n | Kind=b, T=m"],
    ];
    for (const [what, first, next, edit, back, kept] of edits) {
      const s = await start(first);
      let on = false;
      s.w.hooks.onStyle = async () => { if (!on) { on = true; edit(s); } };
      const { r, cards } = await apply(s.w, next);
      s.w.hooks.onStyle = undefined;
      // Where their value gave way, the file is as the card showed it: the reply says what became of it, with no new card.
      const shown = what.includes("the value of a dropped row") ? 1 : 2;
      ok(`[VARIANT-NAMES] ${what} while the variants are being renamed: the write stops${shown === 2 ? " and is shown again" : ""} (${cards} cards; ${String(r.error)})`, on && cards === shown && !r.ok);
      ok(`[VARIANT-NAMES] …with every name put back, and the edit kept (${names(s.set)}; ${options(s.set)})`, names(s.set) === back && (!kept || kept(s)) && kids(s.set).map((k) => String(k.id)).join().startsWith(s.ids) && mainsOf(s.insts) === s.mains);
    }

    // A variant the spec did not make would keep the old property: refused before the file is touched.
    const refusals: Array<[string, (s: { set: FakeNode; w: World }) => void, WriteOp, RegExp]> = [
      ["one the designer added, under a column renamed", ({ set, w }) => add(set, w, "S=mine"), demo(["M"], [["a"], ["b"]]), /component 'Demo': the spec names its variants like 'M=a', but 'S=mine' \([^)]+\) would keep other properties/],
      ["a property the designer renamed, under one value changed", ({ set }) => { kids(set).forEach((v, i) => { v.name = "Mine=" + "ab"[i]; }); }, demo(["S"], [["a"], ["c"]]), /like 'S=c', but 'Mine=a' \([^)]+\) would keep other properties/],
      ["one the designer added with a new row's values", ({ set, w }) => add(set, w, "S=c"), demo(["S"], [["a"], ["b"], ["c"]]), /the spec gives a variant the same values as 'S=c'/],
    ];
    for (const [what, edit, next, said] of refusals) {
      const s = await start(demo(["S"], [["a"], ["b"]]));
      edit(s);
      const before = names(s.set);
      let r: WriteResult = { ok: false, applied: [], error: "no refusal" }, done = false;
      void send(s.w, [next]).then((x) => { r = x; done = true; });
      await tick(() => done);
      ok(`[VARIANT-NAMES] ${what}: refused, naming it, nothing changed (${String(r.error)})`, !r.ok && said.test(String(r.error)) && names(s.set) === before);
      const posted = await s.w.send({ type: "bridge", id: "imp", cmd: "writeImpact", args: { ops: [next] } });
      ok("[VARIANT-NAMES] …and the dry run says the same", said.source.length > 0 && JSON.stringify(posted.find((m) => m.type === "bridge-result" && m.id === "imp")).includes(what.includes("new row") ? "the same values as" : "would keep other properties"));
    }
    // An earlier op of the batch that takes the clash away is counted: it lands.
    const early = await start(demo(["S"], [["a"], ["c"]]));
    add(early.set, early.w, "S=b");
    const clash = String(kids(early.set)[2]?.id);
    const { reply, card } = await carded(early.w, [{ op: "patch", nodeId: clash, set: { name: "S=z" } }, demo(["S"], [["a"], ["b"]])]);
    await press(early.w, card, "apply");
    let landed: WriteResult | undefined;
    void reply.then((x) => { landed = x; });
    await tick(() => landed !== undefined);
    ok(`[VARIANT-NAMES] the clashing variant renamed earlier in the same batch: it lands (${names(early.set)}; ${String(landed?.error)})`, landed?.ok === true && names(early.set) === "S=a | S=b | S=z");
    // …but one that goes with the new names stays, and the write lands.
    const s = await start(demo(["S"], [["a"], ["b"]]));
    add(s.set, s.w, "S=mine");
    kids(s.set).forEach((v) => { v.name = String(v.name).replace("S=", "M="); }); // the property renamed in Figma first
    const { r } = await apply(s.w, demo(["M"], [["a"], ["b2"]]));
    ok(`[VARIANT-NAMES] the property renamed in Figma first, then in the spec: it lands, the designer's variant kept (${names(s.set)}; ${String(r.error)})`, r.ok && names(s.set) === "M=a | M=b2 | M=mine");
  },
}, {
  name: "Re-send: many changed texts load their font once, and an edit or \"Allow edits\" cleared partway is still seen (#433)",
  async run() {
    const N = 40;
    const tree = (word: string): WriteOp => ({ op: "createTree", tree: { key: "many", name: "Many", layout: { display: "flex", flexDirection: "column" }, children: Array.from({ length: N }, (_, i) => ({ text: `${word} ${i}`, name: `T${i}` })) } });
    const words = (w: World): string[] => Array.from({ length: N }, (_, i) => String(named(w, `T${i}`).characters));
    const all = (w: World, word: string, but: Record<number, string> = {}): boolean => words(w).every((t, i) => t === (but[i] ?? `${word} ${i}`));
    const start = async (): Promise<World> => {
      const w = await reviewed();
      const seed = await send(w, [tree("Old")]);
      if (!seed.ok) throw new Error(seed.error);
      return w;
    };
    const w = await start();
    const a = await timed(w, () => send(w, [tree("New")]));
    ok(`[RESEND-FONTS] ${N} texts, one font: loaded a few times, not once a text (${a.loads}; ${String(a.r.error)})`, a.r.ok && all(w, "New") && a.loads < N / 4);
    ok(`[RESEND-FONTS] …and still waited for as the time goes by, so Figma gets a turn (${a.own})`, a.own >= 3);

    // A later batch asks again: a font that no longer loads fails it at its first text, before anything is set.
    const b = await timed(w, () => send(w, [tree("Newer")]), () => { throw new Error("no such font"); });
    ok(`[RESEND-FONTS] a font gone by a later batch fails it, nothing changed (${String(b.r.error)})`, !b.r.ok && /not available/.test(b.r.error ?? "") && all(w, "New"));
    // …and one gone partway puts the whole batch back.
    const c = await timed(w, () => send(w, [tree("Newer")]), (n) => { if (n === 3) throw new Error("no such font"); });
    ok(`[RESEND-FONTS] a font gone partway: every text is put back (${String(c.r.error)})`, !c.r.ok && /not available/.test(c.r.error ?? "") && all(w, "New"));

    // "Allow edits" cleared partway: no text after it is changed.
    let done = -1;
    const w2 = await start();
    const d = await timed(w2, () => send(w2, [tree("New")]), async (n) => { if (n === 3) { done = words(w2).filter((t) => t.startsWith("New")).length; await w2.send({ type: "set-allow-edits", allowed: false }); } });
    const changed = words(w2).filter((t) => t.startsWith("New")).length;
    ok(`[RESEND-FONTS] "Allow edits" cleared partway: it stops there (${changed} of ${N} changed, ${done} by then; ${String(d.r.error)})`, !d.r.ok && done > 0 && done < N && changed === done);

    // An approved batch: a text further down typed over partway stays, and the batch goes back whole.
    const w3 = await start();
    await w3.send({ type: "set-review-writes", on: true });
    const { reply, card, from } = await carded(w3, [tree("New")]);
    let typed = false;
    // (The card closes as the batch starts, and the batch gives Figma turns before its first op: waited for until it is back.)
    await timed(w3, async () => { await press(w3, card, "apply"); await tick(() => typed && stateOf(w3)?.state === "waiting"); }, (n) => { if (n === 3 && !typed) { typed = true; named(w3, "T35").characters = "Mine"; } });
    ok(`[RESEND-FONTS] a later text typed over partway: it stays, the rest goes back, the card is shown anew (${String(stateOf(w3)?.note)})`,
      typed && all(w3, "Old", { 35: "Mine" }) && stateOf(w3)?.state === "waiting" && w3.posted.slice(from).filter((m) => m.type === "review").length === 2);
    await press(w3, card, "reject");
    await reply;
  },
}, {
  name: "setText, and a copy with edited texts, load a font once, and an edit or \"Allow edits\" cleared partway is still seen (#457)",
  async run() {
    const N = 40, NO_FONT = (): void => { throw new Error("no such font"); };
    /** A frame of N texts, T0 to T39; `styled`: each on the text style Body. */
    const start = async (styled = false): Promise<{ w: World; root: string; ids: string[] }> => {
      const w = await reviewed();
      const seed = await send(w, [{ op: "createTree", tree: { name: "Many", children: Array.from({ length: N }, (_, i) => ({ text: `Old ${i}`, name: `T${i}`, handle: `h${i}`, ...(styled ? { styles: { text: "Body" } } : {}) })) } }]);
      if (!seed.ok) throw new Error(seed.error);
      return { w, root: String(seed.applied[0]?.id), ids: Array.from({ length: N }, (_, i) => String(seed.applied[0]?.handles?.[`h${i}`])) };
    };
    const texts = (w: World, ids: readonly string[]): string[] => ids.map((id) => String(w.scene.nodes[id]?.characters));
    const all = (w: World, ids: readonly string[], word: string, but: Record<number, string> = {}): boolean => texts(w, ids).every((t, i) => t === (but[i] ?? `${word} ${i}`));
    const setAll = (ids: readonly string[], word: string): WriteOp[] => ids.map((nodeId, i) => ({ op: "setText", nodeId, text: `${word} ${i}` }));

    // setText, one op a text.
    const s = await start();
    const a = await timed(s.w, () => send(s.w, setAll(s.ids, "New")));
    ok(`[TEXT-FONTS] ${N} setText, one font: loaded a few times, not once a text (${a.loads}; ${String(a.r.error)})`, a.r.ok && all(s.w, s.ids, "New") && a.loads < N / 4);
    ok(`[TEXT-FONTS] …and still waited for as the time goes by, so Figma gets a turn (${a.own})`, a.own >= 3);
    const b = await timed(s.w, () => send(s.w, setAll(s.ids, "Newer")), (n) => { if (n === 3) NO_FONT(); });
    ok(`[TEXT-FONTS] setText, a font gone partway: every text is put back (${String(b.r.error)})`, !b.r.ok && Number(b.r.failedAt) > 0 && /not available/.test(b.r.error ?? "") && all(s.w, s.ids, "New"));
    const s2 = await start();
    let done = -1;
    const c = await timed(s2.w, () => send(s2.w, setAll(s2.ids, "New")), async (n) => { if (n === 3) { done = texts(s2.w, s2.ids).filter((t) => t.startsWith("New")).length; await s2.w.send({ type: "set-allow-edits", allowed: false }); } });
    const changed = texts(s2.w, s2.ids).filter((t) => t.startsWith("New")).length;
    ok(`[TEXT-FONTS] setText, "Allow edits" cleared partway: it stops there (${changed} of ${N} changed, ${done} by then; ${String(c.r.error)})`, !c.r.ok && done > 0 && done < N && changed === done);
    const s3 = await start();
    await s3.w.send({ type: "set-review-writes", on: true });
    const { reply, card, from } = await carded(s3.w, setAll(s3.ids, "New"));
    let typed = false;
    await timed(s3.w, () => press(s3.w, card, "apply"), (n) => { if (n === 3 && !typed) { typed = true; named(s3.w, "T35").characters = "Mine"; } });
    ok(`[TEXT-FONTS] setText, a later text typed over partway: it stays, the rest goes back, the card is shown anew (${String(stateOf(s3.w)?.note)})`,
      typed && all(s3.w, s3.ids, "Old", { 35: "Mine" }) && stateOf(s3.w)?.state === "waiting" && s3.w.posted.slice(from).filter((m) => m.type === "review").length === 2);
    await press(s3.w, card, "reject");
    await reply;

    // A font not loaded yet is loaded before its text is set, however short a time ago another was; a text's own fonts stay.
    const s4 = await start();
    const mixed = s4.w.scene.nodes[s4.ids[1] ?? ""];
    await s4.w.figma.loadFontAsync?.({ family: "Inter", style: "Bold" });
    call(mixed, "setRangeFontName", 0, 3, { family: "Inter", style: "Bold" });
    const asked: string[] = [];
    const load = s4.w.figma.loadFontAsync;
    s4.w.figma.loadFontAsync = async (f) => { asked.push(f.style + (String(mixed?.characters) === "Old 1" ? "" : " late")); return load?.(f); };
    const d = await send(s4.w, setAll(s4.ids.slice(0, 2), "New"));
    if (load) s4.w.figma.loadFontAsync = load;
    ok(`[TEXT-FONTS] setText on a text with a second font: that one is loaded first (${asked.join(", ")}; ${String(d.error)})`, d.ok && asked.includes("Bold") && mixed?.characters === "New 1");

    // A copy with every text edited, after a variable edit (its fonts are loaded as each edit is set).
    const copy = (root: string, word: string, k: number): WriteOp[] => [
      { op: "createVariables", collection: "Made", variables: [[`gap${k}`, "number", k]] },
      { op: "createTree", tree: { clone: root, name: "Copy", edits: Object.fromEntries(Array.from({ length: N }, (_, i) => [`T${i}`, { text: `${word} ${i}` }])) } },
    ];
    const copied = (w: World): string[] | null => { const n = w.alive().filter((x) => x.name === "Copy").pop(); return n ? kids(n).map((k) => String(k.characters)) : null; };
    const e1 = await start();
    const e = await timed(e1.w, () => send(e1.w, copy(e1.root, "New", 1)));
    ok(`[TEXT-FONTS] a copy with ${N} edited texts: the font is loaded a few times (${e.loads}; ${String(e.r.error)})`, e.r.ok && copied(e1.w)?.every((t, i) => t === `New ${i}`) === true && e.loads < N / 4);
    ok(`[TEXT-FONTS] …and still waited for as the time goes by (${e.own}); its source is unchanged`, e.own >= 3 && all(e1.w, e1.ids, "Old"));
    for (const [what, at, why] of [
      ["a font gone partway", (): Promise<void> => Promise.reject(new Error("no such font")), /not available/],
      ["\"Allow edits\" cleared partway", (w: World): Promise<unknown> => w.send({ type: "set-allow-edits", allowed: false }), /Allow edits/],
    ] as const) {
      const x = await start();
      const f = await timed(x.w, () => send(x.w, copy(x.root, "New", 1)), async (n) => { if (n === 3) await at(x.w); });
      ok(`[TEXT-FONTS] a copy, ${what}: it fails, no text of the source changed (${String(f.r.error)})`, !f.r.ok && f.own >= 3 && why.test(f.r.error ?? "") && all(x.w, x.ids, "Old") && copied(x.w) === null);
    }

    // Edits whose runs set a weight over the text's style load that weight too: once, not once a text.
    const g1 = await start(true);
    const g = await timed(g1.w, () => send(g1.w, [{ op: "createTree", tree: { clone: g1.root, name: "Copy", edits: Object.fromEntries(Array.from({ length: N }, (_, i) => [`T${i}`, { runs: [{ text: "New " }, { text: String(i), font: { weight: "Bold" } }] }])) } }]));
    ok(`[TEXT-FONTS] a copy with a bold run in every text: its font is loaded a few times (${g.loads}; ${String(g.r.error)})`, g.r.ok && copied(g1.w)?.every((t, i) => t === `New ${i}`) === true && g.loads < N / 4);
  },
}, {
  name: "Keyed re-send: a text recoloured part by part is seen as recoloured, and carries the colours it shows (#448)",
  async run() {
    const spec = (more: Spec = {}): Spec => ({ key: "k", name: "S", children: [{ name: "P", text: "ABCD", box: { w: 90, h: 20 }, fills: [{ type: "solid", color: "#ff0000" }], ...more }] });
    const anew = { truncate: true, autoResize: "truncate" };
    const colours = (n: FakeNode): string => (call(n, "getStyledTextSegments", ["fills"]) as Array<{ characters: string; fills: unknown }>).map((s) => s.characters + ":" + hex({ fills: s.fills })).join("|");
    const recoloured = async (a: string, b: string): Promise<{ w: World; t: FakeNode }> => {
      const w = await reviewed({ rich: true });
      await send(w, [{ op: "createTree", tree: spec() }]);
      const t = named(w, "P");
      keepsOldPaint(t);
      call(t, "setRangeFills", 0, 2, solid(a)); call(t, "setRangeFills", 2, 4, solid(b));
      return { w, t };
    };
    const carried = (r: WriteResult): boolean => (r.warnings ?? []).some((x) => /it keeps the colour the designer gave it by hand/.test(x));
    for (const [a, b, want] of [["#0000ff", "#0000ff", "ABCD:#0000ff"], ["#0000ff", "#00ff00", "AB:#0000ff|CD:#00ff00"]] as const) {
      const { w, t } = await recoloured(a, b);
      const r = await send(w, [{ op: "createTree", tree: spec(anew) }]);
      const n = named(w, "P");
      ok(`[KEEP-RESEND] built anew: the colours it showed, and said (${colours(n)}; ${JSON.stringify(r.warnings ?? r.error)})`, r.ok && n !== t && colours(n) === want && carried(r));
      const again = await send(w, [{ op: "createTree", tree: spec(anew) }]);
      ok("[KEEP-RESEND] …and still at the next re-send", again.ok && again.applied[0]?.unchanged === true && colours(named(w, "P")) === want);
    }
    const two = await recoloured("#0000ff", "#00ff00");
    const no = await send(two.w, [{ op: "createTree", tree: spec({ ...anew, text: "WXYZ" }) }]);
    ok(`[KEEP-RESEND] in two colours, new words: refused, nothing changed (${String(no.error)})`, !no.ok && /part of it was coloured by hand/.test(no.error ?? "") && named(two.w, "P") === two.t && colours(two.t) === "AB:#0000ff|CD:#00ff00");

    // The other way round: the layer's old paint is another, and its parts show the spec's own colour. No edit.
    const w = await reviewed({ rich: true });
    await send(w, [{ op: "createTree", tree: spec() }]);
    const t = named(w, "P");
    t.fills = solid("#0000ff");
    keepsOldPaint(t);
    call(t, "setRangeFills", 0, 2, solid("#ff0000")); call(t, "setRangeFills", 2, 4, solid("#ff0000"));
    const r = await send(w, [{ op: "createTree", tree: spec(anew) }]);
    ok(`[KEEP-RESEND] showing the spec's colour: no edit is said (${colours(named(w, "P"))}; ${JSON.stringify(r.warnings ?? r.error)})`, r.ok && colours(named(w, "P")) === "ABCD:#ff0000" && !carried(r));

    // Paint styles: a text of a style whose parts lost it by hand; parts of one look and two styles keep both.
    const ws = await reviewed({ rich: true, extra: {} });
    const styles = await send(ws, [{ op: "createStyles", styles: ["A", "B"].map((name) => ({ name, kind: "paint", set: { paints: [{ type: "solid", color: "#0000ff" }] } })) }]);
    if (!styles.ok) throw new Error(styles.error);
    const styled = (more: Spec = {}): Spec => spec({ fills: undefined, styles: { fill: "A" }, ...more });
    const made = await send(ws, [{ op: "createTree", tree: styled() }]);
    if (!made.ok) throw new Error(made.error);
    const s1 = named(ws, "P"), idA = String(s1.fillStyleId);
    const idB = String(((await ws.figma.getLocalPaintStylesAsync?.()) as FakeNode[] | undefined)?.find((x) => x.name === "B")?.id);
    const same = await send(ws, [{ op: "createTree", tree: styled({ handle: "p" }) }]);
    ok(`[KEEP-RESEND] a styled text nobody edited: the same layer, nothing said (${JSON.stringify(same.warnings ?? same.error)})`, same.ok && named(ws, "P") === s1 && !carried(same));
    keepsOldPaint(s1);
    call(s1, "setRangeFills", 0, 2, solid("#00ff00")); call(s1, "setRangeFills", 2, 4, solid("#00ff00"));
    const off = await send(ws, [{ op: "createTree", tree: styled({ handle: "p", ...anew }) }]);
    const s2 = named(ws, "P");
    ok(`[KEEP-RESEND] its parts recoloured off the style: kept without the style (${colours(s2)}, ${String(s2.fillStyleId)}; ${String(off.error)})`, off.ok && s2 !== s1 && colours(s2) === "ABCD:#00ff00" && s2.fillStyleId === "" && carried(off));
    await call(s2, "setRangeFillStyleIdAsync", 0, 2, idA); await call(s2, "setRangeFillStyleIdAsync", 2, 4, idB);
    const both = await send(ws, [{ op: "createTree", tree: styled({ handle: "p" }) }]);
    const s3 = named(ws, "P");
    ok(`[KEEP-RESEND] two styles of one look: each part keeps its own (${String(both.error)})`, both.ok && s3 !== s2 && call(s3, "getRangeFillStyleId", 0, 2) === idA && call(s3, "getRangeFillStyleId", 2, 4) === idB);
  },
}, {
  name: "Put back: a bound paint's opacity comes back over parts the write coloured one by one (#448)",
  async run() {
    const w = await reviewed({ rich: true });
    await send(w, [{ op: "createTree", tree: { name: "S", children: [{ name: "P", text: "ABCD", fills: [{ type: "solid", opacity: 0.5, tokens: { color: "color/brand" } }] }] } }]);
    const t = named(w, "P"), was = JSON.stringify(t.fills);
    keepsOldPaint(t);
    const r = await previewed(w, [rule("P", { runs: [{ text: "AB", font: { color: "#ff0000" } }, { text: "CD", font: { color: "#00ff00" } }] })], () => {});
    ok(`[KEEP] bound and half see-through again (${JSON.stringify(t.fills)}; ${String(r.r.error)})`, /"opacity":0.5/.test(was) && JSON.stringify((call(t, "getStyledTextSegments", ["fills"]) as Array<{ fills: unknown }>).map((s) => s.fills)) === "[" + was + "]");
  },
}, {
  name: "createText loads a font once, not once a text; a font not loaded yet, one gone, and what happens partway are handled as before (#466)",
  async run() {
    const N = 40, REGULAR = { family: "Inter", style: "Regular" }, BOLD = { family: "Inter", style: "Bold" };
    const start = async (): Promise<{ w: World; box: string }> => {
      const w = await reviewed();
      const made = await send(w, [{ op: "createFrame", name: "Box" }]);
      if (!made.ok) throw new Error(made.error);
      return { w, box: String(made.applied[0]?.id) };
    };
    const texts = (box: string, word = "New"): WriteOp[] => Array.from({ length: N }, (_, i) => ({ op: "createText", text: `${word} ${i}`, fontSize: 10 + i, fill: "#ff0000", parentId: box }));
    const inBox = (w: World, box: string): readonly FakeNode[] => kids(w.scene.nodes[box]);
    const right = (w: World, box: string, n = N): boolean => inBox(w, box).length === n && inBox(w, box).every((t, i) => t.characters === `New ${i}` && t.fontSize === 10 + i && hex(t) === "#ff0000" && JSON.stringify(t.fontName) === JSON.stringify(REGULAR));
    const anyText = (w: World): number => w.alive().filter((n) => n.type === "TEXT").length;

    // The fake refuses to set a text whose font is not loaded: the first text loads it, in a file where nothing has.
    const a = await start(), had = anyText(a.w);
    const all = await timed(a.w, () => send(a.w, texts(a.box)));
    ok(`[CREATE-TEXT-FONTS] ${N} createText: every text right, the font loaded a few times, not once a text (${all.loads}; ${String(all.r.error)})`, all.r.ok && right(a.w, a.box) && all.loads > 0 && all.loads < N / 4);
    ok(`[CREATE-TEXT-FONTS] …and still waited for as the time goes by, so Figma gets a turn (${all.own})`, all.own >= 3 && anyText(a.w) === had + N);

    // Another font loaded just now is not this text's: each new font is loaded before its text is set.
    const b = await start();
    const make = b.w.figma.createText, load = b.w.figma.loadFontAsync;
    if (!make || !load) throw new Error("the fake has no createText or loadFontAsync");
    await load(BOLD); // so the fake lets the text have it; the plugin has not loaded it
    let made = 0;
    const asked: string[] = [];
    b.w.figma.createText = () => { const t = make(); if (made++ % 2) t.fontName = BOLD; return t; };
    b.w.figma.loadFontAsync = async (f) => { asked.push(f.style); return load(f); };
    const two = await timed(b.w, () => send(b.w, texts(b.box)));
    b.w.figma.createText = make; b.w.figma.loadFontAsync = load;
    ok(`[CREATE-TEXT-FONTS] two fonts by turns: each is loaded, neither at every text (${asked.join(", ")}; ${String(two.r.error)})`, two.r.ok && asked.includes("Regular") && asked.includes("Bold") && two.loads < N / 4
      && inBox(b.w, b.box).length === N && inBox(b.w, b.box).every((t, i) => (t.fontName as { style: string }).style === (i % 2 ? "Bold" : "Regular")));

    // A font that does not load: Figma's own words, and no text left.
    for (const at of [1, 3]) {
      const c = await start(), before = anyText(c.w);
      const gone = await timed(c.w, () => send(c.w, texts(c.box)), (n) => { if (n === at) throw new Error("The font could not be loaded"); });
      ok(`[CREATE-TEXT-FONTS] the font does not load at wait ${at}: Figma's own error, every text taken back (${String(gone.r.error)})`,
        !gone.r.ok && gone.own === at && (at === 1 ? gone.r.failedAt === 0 : Number(gone.r.failedAt) > 0) && /The font could not be loaded/.test(gone.r.error ?? "") && inBox(c.w, c.box).length === 0 && anyText(c.w) === before);
      const again = await send(c.w, texts(c.box));
      ok(`[CREATE-TEXT-FONTS] …and it is asked for again by the next write (${String(again.error)})`, again.ok && right(c.w, c.box));
    }

    // "Allow edits" cleared partway: the texts before it stay, and no empty one.
    const d = await start(), beforeD = anyText(d.w);
    let done = -1;
    const off = await timed(d.w, () => send(d.w, texts(d.box)), async (n) => { if (n === 3) { done = inBox(d.w, d.box).length; await d.w.send({ type: "set-allow-edits", allowed: false }); } });
    ok(`[CREATE-TEXT-FONTS] "Allow edits" cleared partway: it stops there, no empty text left (${done} of ${N}; ${String(off.r.error)})`, !off.r.ok && done > 0 && done < N && right(d.w, d.box, done) && anyText(d.w) === beforeD + done && /Allow edits/.test(off.r.error ?? ""));

    // The frame deleted partway: seen at the next wait, and nothing is left on the page.
    const e = await start(), beforeE = anyText(e.w);
    const lost = await timed(e.w, () => send(e.w, texts(e.box)), (n) => { if (n === 3) call(e.w.scene.nodes[e.box], "remove"); });
    ok(`[CREATE-TEXT-FONTS] the frame deleted partway: refused as missing, no text left (${String(lost.r.error)})`, !lost.r.ok && Number(lost.r.failedAt) > 0 && /not found/.test(lost.r.error ?? "") && anyText(e.w) === beforeE);
  },
}, {
  // #320: the designer approves a rebuild on the card, so the card says what it costs them, not only the agent's reply.
  name: "Keyed re-send: the card names every hand edit a layer built anew loses, and none when nothing is lost (#320)",
  async run() {
    /** A file where every write waits (the box ticked, as it is when never set): each is approved on its card. */
    const world = async (grows = false): Promise<World> => {
      // `grows`: the fake gives a text its style's size only then (Figma always does).
      const w = await treeWorld({ kit: true, rich: true, grows, extra: { reviewer: "real", clientStorage: { reviewWrites: true } } });
      w.figma.viewport = { scrollAndZoomIntoView: () => {} };
      await w.figma.loadFontAsync?.({ family: "Inter", style: "Bold" });
      return w;
    };
    const approved = async (w: World, ops: WriteOp[]): Promise<{ r: WriteResult; lines: string[] }> => {
      const { reply, card } = await carded(w, ops);
      const lines = (card.lines ?? []).map((l) => lineText({ ...l, ops: [] }));
      await press(w, card, "apply");
      return { r: await reply, lines };
    };
    const lossOf = (lines: readonly string[]): string => lines.map((l) => /'[^']*' is built anew, and what was set by hand .*? is lost/.exec(l)?.[0] ?? "").filter((x) => x).join(" | ");
    const said = (r: WriteResult): string => (r.warnings ?? []).filter((x) => /built anew/.test(x)).join(" | ");
    type Edit = readonly [what: string, edit: (t: FakeNode) => void, lost: string];
    const bold = { family: "Inter", style: "Bold" };
    // Each ordinary hand edit of a text's type, on the whole text and on part of it: none is carried to a text built anew.
    const EDITS: readonly Edit[] = [
      ["the family and weight", (t) => { t.fontName = bold; }, "font"],
      ["the weight of a word", (t) => { call(t, "setRangeFontName", 4, 7, bold); }, "font"],
      ["the size", (t) => { t.fontSize = 20; }, "font size"],
      ["the size of a word", (t) => { call(t, "setRangeFontSize", 4, 7, 20); }, "font size"],
      ["the line height", (t) => { t.lineHeight = { unit: "PIXELS", value: 30 }; }, "line height"],
      ["the line height of a word", (t) => { call(t, "setRangeLineHeight", 0, 3, { unit: "PERCENT", value: 150 }); }, "line height"],
      ["the letter spacing", (t) => { t.letterSpacing = { unit: "PIXELS", value: 2 }; }, "letter spacing"],
      ["the letter spacing of a word", (t) => { call(t, "setRangeLetterSpacing", 0, 3, { unit: "PERCENT", value: 5 }); }, "letter spacing"],
      ["the paragraph spacing", (t) => { t.paragraphSpacing = 8; }, "paragraph spacing"],
      ["the letter case", (t) => { t.textCase = "UPPER"; }, "letter case"],
      ["an underline on a word", (t) => { call(t, "setRangeTextDecoration", 4, 7, "UNDERLINE"); }, "underline or strikethrough"],
      ["the alignment", (t) => { t.textAlignHorizontal = "CENTER"; }, "alignment"],
      ["the opacity", (t) => { t.opacity = 0.5; }, "opacity"],
      ["the size and the line height", (t) => { t.fontSize = 20; t.lineHeight = { unit: "PIXELS", value: 30 }; }, "font size and line height"],
    ];
    const text = (more: Spec = {}): Spec => ({ text: "Pay now", name: "Total", handle: "t", box: { w: 100, h: 20 }, font: { size: 14 }, ...more });
    const again = { truncate: true, autoResize: "truncate" };
    /** Where the text is: in a frame, in a main component. */
    const HOLDERS: ReadonlyArray<readonly [string, (t: Spec) => Spec]> = [
      ["in a frame", (t) => ({ key: "k", name: "S", children: [t] })],
      ["in a component", (t) => ({ type: "COMPONENT", name: "Sum chip", box: { w: 200, h: 40 }, children: [t] })],
    ];
    for (const [where, holder] of HOLDERS) for (const [what, edit, lost] of where === "in a frame" ? EDITS : EDITS.filter((_, i) => i % 3 === 0)) {
      const w = await world();
      await approved(w, [{ op: "createTree", tree: holder(text()) }]);
      const t = named(w, "Total");
      edit(t);
      const x = await approved(w, [{ op: "createTree", tree: holder(text(again)) }]);
      const want = "'Total' is built anew, and what was set by hand on it (" + lost + ") is lost";
      ok(`[CARD-LOSS] ${where}, ${what} set by hand: the card says it is lost (${JSON.stringify(x.lines)})`, x.r.ok && named(w, "Total") !== t && lossOf(x.lines) === want);
      ok(`[CARD-LOSS] …and so does the reply (${said(x.r)})`, said(x.r).endsWith("): " + want));
    }
    // A colour and words are carried over, and so is the name: nothing is lost, so the card warns of nothing.
    for (const [what, edit] of [
      ["no hand edit at all", () => {}],
      ["the colour", (t) => { t.fills = solid("#ff0000"); }],
      ["the colour of a word", (t) => { call(t, "setRangeFills", 4, 7, solid("#ff0000")); }],
      ["the words", (t) => { t.characters = "Pay later"; }],
      ["the name", (t) => { t.name = "Sum"; }],
    ] as Array<[string, (t: FakeNode) => void]>) {
      const w = await world();
      await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
      const t = kids(named(w, "S"))[0];
      if (!t) throw new Error("no text");
      edit(t);
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text(again)] } }]);
      ok(`[CARD-LOSS] ${what}: built anew with it, and the card warns of nothing (${JSON.stringify(x.lines)}; ${said(x.r)})`, x.r.ok && kids(named(w, "S"))[0] !== t && lossOf(x.lines) === "" && !/is lost/.test(said(x.r)));
    }
    // The new spec gives the text what the designer had set: the text built anew has it, so nothing is lost.
    {
      const w = await world();
      await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
      const t = named(w, "Total");
      t.fontSize = 20;
      t.lineHeight = { unit: "PIXELS", value: 30 };
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text({ ...again, font: { size: 20, lineHeight: { unit: "px", value: 30 } } })] } }]);
      ok(`[CARD-LOSS] the spec now says what the designer had set: no warning (${JSON.stringify(x.lines)}; ${said(x.r)})`, x.r.ok && named(w, "Total") !== t && named(w, "Total").fontSize === 20 && lossOf(x.lines) === "" && !/is lost/.test(said(x.r)));
      // …but one of the two: only the other is lost.
      const v = await world();
      await approved(v, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
      const u = named(v, "Total");
      u.fontSize = 20;
      u.lineHeight = { unit: "PIXELS", value: 30 };
      const y = await approved(v, [{ op: "createTree", tree: { key: "k", name: "S", children: [text({ ...again, font: { size: 20 } })] } }]);
      ok(`[CARD-LOSS] …and with only the size in the spec, the line height alone is said (${lossOf(y.lines)})`, y.r.ok && lossOf(y.lines) === "'Total' is built anew, and what was set by hand on it (line height) is lost");
    }
    // A font change is set in place: the text stays, with the bold word, so nothing is built anew and nothing is said.
    {
      const w = await world();
      await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
      const t = named(w, "Total");
      call(t, "setRangeFontName", 4, 7, bold);
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text({ font: { size: 18 } })] } }]);
      ok(`[CARD-LOSS] an update in place loses nothing, and its card says nothing (${JSON.stringify(x.lines)})`, x.r.ok && named(w, "Total") === t && lossOf(x.lines) === "" && said(x.r) === "");
    }
    // A text in a text style, and one with runs: held to the style and to each run, so an untouched one warns of nothing.
    const styled = (more: Spec = {}): Spec => ({ text: "Pay now", name: "Total", handle: "t", box: { w: 100, h: 20 }, styles: { text: "Body" }, ...more });
    const runs = (more: Spec = {}): Spec => ({ name: "Total", handle: "t", box: { w: 100, h: 20 }, font: { size: 14 }, runs: [{ text: "Pay " }, { text: "now", font: { weight: "Bold", size: 16 } }], ...more });
    for (const [what, make, edit, lost] of [
      ["a styled text, untouched", styled, () => {}, ""],
      ["a styled text, a word made bold", styled, (t) => { call(t, "setRangeFontName", 4, 7, bold); }, "font"],
      ["a styled text, an underline on a word", styled, (t) => { call(t, "setRangeTextDecoration", 4, 7, "UNDERLINE"); }, "underline or strikethrough"],
      ["a text with runs, untouched", runs, () => {}, ""],
      ["a text with runs, a run's size", runs, (t) => { call(t, "setRangeFontSize", 4, 7, 22); }, "font size"],
      ["a text with runs, the plain run made bold", runs, (t) => { call(t, "setRangeFontName", 0, 3, bold); }, "font"],
      ["a text with runs, the line height", runs, (t) => { t.lineHeight = { unit: "PIXELS", value: 30 }; }, "line height"],
    ] as Array<[string, (more?: Spec) => Spec, (t: FakeNode) => void, string]>) {
      const w = await world(make === styled);
      const first = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [make()] } }]);
      const t = named(w, "Total");
      edit(t);
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [make(again)] } }]);
      const want = lost ? "'Total' is built anew, and what was set by hand on it (" + lost + ") is lost" : "";
      ok(`[CARD-LOSS] ${what}: ${lost ? "the card says it is lost" : "no warning"} (${JSON.stringify(x.lines)}; ${String(first.r.error ?? x.r.error ?? "")})`, first.r.ok && x.r.ok && named(w, "Total") !== t && lossOf(x.lines) === want);
    }
    // Many texts built anew at once: the card names the first five and counts the rest; the reply names each.
    {
      const w = await world();
      const rows = (more: Spec): Spec => ({ key: "k", name: "S", children: Array.from({ length: 7 }, (_, i) => ({ text: "Row " + i, name: "Row " + i, handle: "r" + i, box: { w: 100, h: 20 }, font: { size: 14 }, ...more })) });
      await approved(w, [{ op: "createTree", tree: rows({}) }]);
      for (const t of kids(named(w, "S"))) t.fontSize = 20;
      const x = await approved(w, [{ op: "createTree", tree: rows(again) }]);
      const line = x.lines.find((l) => /is built anew/.test(l)) ?? "";
      ok(`[CARD-LOSS] seven texts built anew: five named, two counted (${line})`, x.r.ok && (line.match(/' is built anew, and what was set by hand on it \(font size\) is lost/g) ?? []).length === 5 && /; 2 more layers built anew lose what was set on them by hand/.test(line));
      ok(`[CARD-LOSS] …and the reply names all seven (${(x.r.warnings ?? []).length})`, (x.r.warnings ?? []).filter((m) => /what was set by hand on it \(font size\) is lost$/.test(m)).length === 7);
    }
    // An instance built anew (another component): what the designer set on it and inside it goes with the old one.
    for (const [what, edit, lost] of [
      ["untouched", () => {}, ""],
      ["a font and a colour set inside it", (n) => { n.overrides = [{ id: "I" + String(n.id) + ";1:2", overriddenFields: ["fontName", "fontSize", "fills", "pluginData"] }]; }, "font, font size and colour"],
      ["only the properties' own words listed", (n) => { n.overrides = [{ id: "I" + String(n.id) + ";1:2", overriddenFields: ["characters", "styledTextSegments"] }, { id: String(n.id), overriddenFields: ["width", "height"] }]; }, ""],
      ["its opacity", (n) => { n.opacity = 0.5; }, "opacity"],
    ] as Array<[string, (n: FakeNode) => void, string]>) {
      const w = await world();
      const inst = (component: string): Spec => ({ key: "k", name: "S", children: [{ component, name: "Action", handle: "a", props: component === "Button" ? { Label: "Go" } : {} }] });
      const first = await approved(w, [{ op: "createTree", tree: inst("Button") }]);
      const n = named(w, "Action");
      edit(n);
      const x = await approved(w, [{ op: "createTree", tree: inst("Badge") }]);
      const want = lost ? "'Action' is built anew, and what was set by hand on it (" + lost + ") is lost" : "";
      ok(`[CARD-LOSS] an instance built anew, ${what}: ${lost ? "said on the card and in the reply" : "no warning"} (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? x.r.error ?? "")})`,
        first.r.ok && x.r.ok && named(w, "Action") !== n && lossOf(x.lines) === want && (lost ? said(x.r).endsWith("): " + want) : said(x.r) === ""));
    }
    // The instance's own look, overridden by hand (Figma lists the instance itself among its overrides): it goes too. Its
    // size and name are the spec's, and its opacity is read against the spec, so those listed alone say nothing.
    for (const [what, edit, lost] of [
      ["its own fill, radius, stroke and effects", (n) => { n.fills = solid("#ff0000"); n.cornerRadius = 9; n.overrides = [{ id: String(n.id), overriddenFields: ["fills", "cornerRadius", "strokes", "effects"] }]; }, "colour, corner radius, stroke and effects"],
      ["its own fill, and a colour inside it", (n) => { n.overrides = [{ id: String(n.id), overriddenFields: ["fills"] }, { id: "I" + String(n.id) + ";1:2", overriddenFields: ["fills"] }]; }, "colour"],
      ["only its size, name and the spec's opacity listed", (n) => { n.overrides = [{ id: String(n.id), overriddenFields: ["width", "height", "name", "opacity", "visible", "pluginData"] }]; }, ""],
      ["its opacity, listed too", (n) => { n.opacity = 0.5; n.overrides = [{ id: String(n.id), overriddenFields: ["opacity"] }]; }, "opacity"],
      ["its size, where the spec gives one", (n) => { call(n, "resize", 300, 60); }, "size"],
    ] as Array<[string, (n: FakeNode) => void, string]>) {
      const w = await world();
      const inst = (component: string): Spec => ({ key: "k", name: "S", children: [{ component, name: "Action", handle: "a", box: { w: 120, h: 40 }, opacity: 0.8, props: component === "Button" ? { Label: "Go" } : {} }] });
      const first = await approved(w, [{ op: "createTree", tree: inst("Button") }]);
      const n = named(w, "Action");
      edit(n);
      const x = await approved(w, [{ op: "createTree", tree: inst("Badge") }]);
      const want = lost ? "'Action' is built anew, and what was set by hand on it (" + lost + ") is lost" : "";
      ok(`[CARD-LOSS] an instance built anew, ${what}: ${lost ? "said on the card and in the reply" : "no warning"} (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? x.r.error ?? "")})`,
        first.r.ok && x.r.ok && named(w, "Action") !== n && lossOf(x.lines) === want && (lost ? said(x.r).endsWith("): " + want) : said(x.r) === ""));
    }
    // A text in a text style the new spec no longer names (one of the causes of a text built anew): the style is looked
    // up from the text itself, so what was set by hand over it is still told.
    const plainAgain = (): Spec => ({ text: "Pay now", name: "Total", handle: "t", box: { w: 100, h: 20 }, font: { size: 24 } });
    for (const [what, edit, lost] of [
      ["untouched", () => {}, ""],
      ["a word made bold", (t) => { call(t, "setRangeFontName", 4, 7, bold); }, "font"],
      ["a word made bold and larger", (t) => { call(t, "setRangeFontName", 4, 7, bold); call(t, "setRangeFontSize", 4, 7, 30); }, "font and font size"],
      ["an underline on a word", (t) => { call(t, "setRangeTextDecoration", 4, 7, "UNDERLINE"); }, "underline or strikethrough"],
      ["the whole text put in another text style", (t) => { t.textStyleId = "S:h1,"; t.fontName = bold; }, "text style"],
      ["the whole text taken out of its style and made larger", (t) => { t.textStyleId = ""; t.fontSize = 40; }, "text style"],
    ] as Array<[string, (t: FakeNode) => void, string]>) {
      const w = await world(true);
      const first = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [styled()] } }]);
      const t = named(w, "Total");
      edit(t);
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [plainAgain()] } }]);
      const want = lost ? "'Total' is built anew, and what was set by hand on it (" + lost + ") is lost" : "";
      ok(`[CARD-LOSS] a styled text whose style the new spec drops, ${what}: ${lost ? "the card says it is lost" : "no warning"} (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? x.r.error ?? "")})`,
        first.r.ok && x.r.ok && named(w, "Total") !== t && lossOf(x.lines) === want && (lost ? said(x.r).endsWith("): " + want) : !/is lost/.test(said(x.r))));
    }
    // Everything else a designer sets on a text by hand, each alone. `spec`: what the text is built with; `next`: what the
    // re-send adds to it (it always adds truncation, which builds the text anew).
    type Look = readonly [what: string, spec: Spec, edit: (t: FakeNode) => void, lost: string, next?: Spec];
    const shadow = { type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 2 }, radius: 4 };
    const SHADOW = { type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 0.5 }, offset: { x: 0, y: 8 }, radius: 16, spread: 0, visible: true, blendMode: "NORMAL" };
    const TEXT_LOOKS: readonly Look[] = [
      ["a stroke", {}, (t) => { t.strokes = solid("#0000ff"); }, "stroke"],
      ["another stroke colour than the spec's", { strokes: { colors: ["#00ff00"], weight: 2 } }, (t) => { t.strokes = solid("#0000ff"); }, "stroke"],
      ["another stroke weight than the spec's", { strokes: { colors: ["#00ff00"], weight: 2 } }, (t) => { t.strokeWeight = 5; }, "stroke"],
      ["a shadow", {}, (t) => { t.effects = [SHADOW]; }, "effects"],
      ["another shadow than the spec's", { effects: [shadow] }, (t) => { t.effects = [SHADOW]; }, "effects"],
      ["its box made wider", {}, (t) => { call(t, "resize", 160, 20); }, "size"],
      ["a turn", {}, (t) => { t.rotation = 10; }, "rotation"],
      ["a link on a word", {}, (t) => { call(t, "setRangeHyperlink", 4, 7, { type: "URL", value: "https://example.com" }); }, "link"],
      ["a list", {}, (t) => { call(t, "setRangeListOptions", 0, 7, { type: "UNORDERED" }); }, "list"],
      ["constraints and a blend mode", {}, (t) => { t.constraints = { horizontal: "MAX", vertical: "MIN" }; t.blendMode = "MULTIPLY"; }, "constraints and blend mode"],
      ["a stroke and a shadow, with the size and the opacity", {}, (t) => { t.strokes = solid("#0000ff"); t.effects = [SHADOW]; t.fontSize = 20; t.opacity = 0.5; }, "font size, stroke, effects and opacity"],
      // The opposite risk: the spec's own look, untouched, and a hand edit the new spec makes too.
      ["nothing, on a text with a stroke, a shadow and an opacity of its spec", { strokes: { colors: ["#00ff00"], weight: 2, align: "center" }, effects: [shadow], opacity: 0.6 }, () => {}, ""],
      ["nothing, on a text with a stroke of the default weight", { strokes: { colors: ["#00ff00"] } }, () => {}, ""],
      ["the stroke the new spec gives it too", {}, (t) => { t.strokes = solid("#0000ff"); t.strokeWeight = 3; }, "", { strokes: { colors: ["#0000ff"], weight: 3 } }],
      ["the size the new spec gives it too", {}, (t) => { call(t, "resize", 160, 20); }, "", { box: { w: 160, h: 20 } }],
      ["the shadow the new spec gives it too", {}, (t) => { t.effects = [SHADOW]; }, "", { effects: [{ type: "drop_shadow", color: "#00000080", offset: { x: 0, y: 8 }, radius: 16 }] }],
    ];
    for (const [what, spec, edit, lost, next] of TEXT_LOOKS) {
      const w = await world();
      const first = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text(spec)] } }]);
      const t = named(w, "Total");
      edit(t);
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text({ ...spec, ...again, ...next })] } }]);
      const want = lost ? "'Total' is built anew, and what was set by hand on it (" + lost + ") is lost" : "";
      ok(`[CARD-LOSS] a text built anew, ${what} set by hand: ${lost ? "the card says it is lost" : "no warning"} (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? x.r.error ?? "")})`,
        first.r.ok && x.r.ok && named(w, "Total") !== t && lossOf(x.lines) === want && (lost ? said(x.r).endsWith("): " + want) : !/is lost/.test(said(x.r))));
    }
    // A frame the new spec makes another kind of layer goes whole: what was set by hand on it, each by name, and every
    // layer inside it that was changed, whatever was changed on it.
    const boxed = (more: Spec = {}, inner: Spec = {}): Spec => ({ key: "k", name: "S", children: [{ name: "Box", handle: "b", ...more, children: [{ text: "Inner", name: "Inner", handle: "i", font: { size: 14 }, ...inner }] }] });
    const asText: Spec = { key: "k", name: "S", children: [{ text: "Now a text", name: "Box", handle: "b" }] };
    const rich = { box: { w: 240, h: 80 }, fills: [{ type: "solid", color: "#eeeeee" }], radius: { tl: 8, tr: 8 }, clip: true, opacity: 0.9, strokes: { colors: ["#111111"], weight: 2, weights: { bottom: 4 }, align: "outside" },
      effects: [shadow], layout: { display: "flex", flexDirection: "column", gap: 8, padding: [4, 8, 4, 8], alignItems: "center", justifyContent: "center" }, sizeLimits: { minWidth: 100 } };
    for (const [what, spec, edit, lost, inside] of [
      ["nothing", {}, () => {}, "", 0],
      ["nothing, on a frame with a fill, corners, a stroke, a shadow and auto-layout", rich, () => {}, "", 0],
      ["nothing, on a frame that hugs its layers", { layout: { display: "flex" }, widthMode: "hug", heightMode: "hug" }, () => {}, "", 0],
      ["its fill", {}, (b) => { b.fills = solid("#ff0000"); }, "colour", 0],
      ["its corner radius", {}, (b) => { b.cornerRadius = 12; }, "corner radius", 0],
      ["one corner, on a frame with corners", rich, (b) => { b.bottomLeftRadius = 6; }, "corner radius", 0],
      ["a stroke", {}, (b) => { b.strokes = solid("#0000ff"); }, "stroke", 0],
      ["one side of its stroke", rich, (b) => { b.strokeBottomWeight = 9; }, "stroke", 0],
      ["a shadow", {}, (b) => { b.effects = [SHADOW]; }, "effects", 0],
      ["its size", {}, (b) => { call(b, "resize", 300, 100); }, "size", 0],
      ["its size, on a frame of a given size", rich, (b) => { call(b, "resize", 300, 80); }, "size", 0],
      ["auto-layout", {}, (b) => { b.layoutMode = "VERTICAL"; }, "auto-layout", 0],
      ["its padding", rich, (b) => { b.paddingLeft = 24; }, "auto-layout", 0],
      ["its gap", rich, (b) => { b.itemSpacing = 20; }, "auto-layout", 0],
      ["clipping taken off", rich, (b) => { b.clipsContent = false; }, "clipping", 0],
      ["a turn", {}, (b) => { b.rotation = 15; }, "rotation", 0],
      ["its opacity, visibility and name", {}, (b) => { b.opacity = 0.5; b.visible = false; b.name = "Panel"; }, "name, visibility and opacity", 0],
      ["the line height of the text in it", {}, (b) => { const c = kids(b)[0]; if (c) c.lineHeight = { unit: "PIXELS", value: 30 }; }, "", 1],
      ["the letter spacing of the text in it, and its own radius", {}, (b) => { const c = kids(b)[0]; if (c) c.letterSpacing = { unit: "PIXELS", value: 2 }; b.cornerRadius = 12; }, "corner radius", 1],
      ["a stroke on the text in it", {}, (b) => { const c = kids(b)[0]; if (c) c.strokes = solid("#0000ff"); }, "", 1],
    ] as Array<[string, Spec, (b: FakeNode) => void, string, number]>) {
      const w = await world();
      const first = await approved(w, [{ op: "createTree", tree: boxed(spec) }]);
      const b = named(w, "Box");
      edit(b);
      const x = await approved(w, [{ op: "createTree", tree: asText }]);
      const where = [...(lost ? ["on it (" + lost + ")"] : []), ...(inside ? ["on " + inside + " layer inside it"] : [])].join(" and ");
      const name = lost.includes("name") ? "Panel" : "Box";
      const want = where ? "'" + name + "' is built anew, and what was set by hand " + where + " is lost" : "";
      ok(`[CARD-LOSS] a frame built anew as a text, ${what} set by hand: ${where ? "the card says it is lost" : "no warning"} (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? x.r.error ?? "")})`,
        first.r.ok && x.r.ok && lossOf(x.lines) === want && (where ? said(x.r).endsWith("): " + want) : said(x.r) === ""));
    }
    // Prototype links go with a layer built anew whoever made them: no spec makes them, and nothing recorded says whether
    // the designer drew one or a setReactions op set it. So the card never calls one set by hand: it says the links are
    // not made again, and the reply says to send them again. `by`: who made the link (the tool's op, or the hand).
    {
      const BACK = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }];
      const byTool = async (w: World, name: string): Promise<boolean> => (await approved(w, [{ op: "setReactions", nodeId: String(named(w, name).id), reactions: [{ trigger: "on_click", actions: [{ type: "back" }] }] }])).r.ok;
      const byHand = (w: World, name: string): Promise<boolean> => { named(w, name).reactions = BACK; return Promise.resolve(true); };
      const anew = (lines: readonly string[]): string => lines.filter((l) => /is built anew/.test(l)).join(" | ");
      for (const [by, link] of [["a setReactions op", byTool], ["the designer", byHand]] as const) {
        // on a text built anew, and nothing else changed
        const w = await world();
        const first = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
        const linked = await link(w, "Total");
        const t = named(w, "Total");
        const had = Array.isArray(t.reactions) && t.reactions.length === 1;
        const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text(again)] } }]);
        ok(`[CARD-LOSS] a text built anew with a prototype link ${by} made: the card says the links are not made again, and nothing of it is called set by hand (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? x.r.error ?? "")})`,
          first.r.ok && linked && had && x.r.ok && named(w, "Total") !== t && anew(x.lines).includes("'Total' is built anew, and the prototype links on it are not made again, whoever made them")
          && lossOf(x.lines) === "" && !/by hand/.test(anew(x.lines)) && !/by hand/.test(said(x.r)) && said(x.r).endsWith(", `truncate` changed): 'Total' is built anew, and the prototype links on it are not made again, whoever made them (send them again with `setReactions`)") && x.r.applied[0]?.rebuilt?.[String(t.id)] === named(w, "Total").id);
        // …with a hand edit beside it: the edit is what was set by hand, the links are said apart
        const v = await world();
        await approved(v, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
        const linked2 = await link(v, "Total");
        named(v, "Total").strokes = solid("#0000ff");
        const y = await approved(v, [{ op: "createTree", tree: { key: "k", name: "S", children: [text(again)] } }]);
        ok(`[CARD-LOSS] …and with a stroke set by hand beside it: only the stroke is called set by hand (${JSON.stringify(y.lines)}; ${said(y.r)})`,
          linked2 && y.r.ok && anew(y.lines).includes("'Total' is built anew, and what was set by hand on it (stroke) is lost; the prototype links on it are not made again, whoever made them")
          && lossOf(y.lines) === "'Total' is built anew, and what was set by hand on it (stroke) is lost"
          && said(y.r).endsWith("what was set by hand on it (stroke) is lost; the prototype links on it are not made again, whoever made them (send them again with `setReactions`)"));
        // on a frame built anew as a text, and on the text in it: the layer inside is not counted as changed by hand
        const u = await world();
        const made = await approved(u, [{ op: "createTree", tree: boxed() }]);
        const linked3 = (await link(u, "Box")) && (await link(u, "Inner"));
        const z = await approved(u, [{ op: "createTree", tree: asText }]);
        ok(`[CARD-LOSS] a frame built anew as a text, a prototype link ${by} made on it and on the text in it: said for both, neither called set by hand (${JSON.stringify(z.lines)}; ${said(z.r)}; ${String(made.r.error ?? z.r.error ?? "")})`,
          made.r.ok && linked3 && z.r.ok && anew(z.lines).includes("'Box' is built anew, and the prototype links on it and on 1 layer inside it are not made again, whoever made them")
          && lossOf(z.lines) === "" && !/by hand/.test(anew(z.lines)) && !/by hand/.test(said(z.r)) && said(z.r).endsWith(", and the prototype links on it and on 1 layer inside it are not made again, whoever made them (send them again with `setReactions`)"));
      }
      // No link at all: nothing is said of links (the frame and the text loops above check the untouched layers whole).
      const w = await world();
      await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text(again)] } }]);
      ok(`[CARD-LOSS] a text built anew with no prototype link: nothing said of links (${JSON.stringify(x.lines)}; ${said(x.r)})`, x.r.ok && !/prototype link/.test(x.lines.join(" ")) && !/prototype link/.test(said(x.r)));
    }
    // A look the spec had and an update in place took off again is not the designer's: the layer is read against the
    // spec it was last updated to.
    {
      const w = await world();
      const look = { strokes: { colors: ["#00ff00"], weight: 2 }, effects: [shadow], opacity: 0.6 };
      const first = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text(look)] } }]);
      const t = named(w, "Total");
      const plain = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text()] } }]);
      const kept = named(w, "Total") === t;
      const x = await approved(w, [{ op: "createTree", tree: { key: "k", name: "S", children: [text(again)] } }]);
      ok(`[CARD-LOSS] a text whose stroke and shadow an update took off, then built anew: no warning (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? plain.r.error ?? x.r.error ?? "")})`,
        first.r.ok && plain.r.ok && kept && x.r.ok && named(w, "Total") !== t && lossOf(x.lines) === "" && said(x.r) === "");
      const v = await world();
      const made = await approved(v, [{ op: "createTree", tree: boxed(rich) }]);
      const b = named(v, "Box");
      const bare = await approved(v, [{ op: "createTree", tree: boxed() }]);
      const stayed = named(v, "Box") === b;
      const y = await approved(v, [{ op: "createTree", tree: asText }]);
      ok(`[CARD-LOSS] a frame whose look an update took off, then built anew as a text: no warning (${JSON.stringify(y.lines)}; ${said(y.r)}; ${String(made.r.error ?? bare.r.error ?? y.r.error ?? "")})`,
        made.r.ok && bare.r.ok && stayed && y.r.ok && lossOf(y.lines) === "" && said(y.r) === "");
    }
    // A drawing and a copy built anew: their own size, turn, opacity and name are read; a copy's are its source's
    // unless its spec says them, so nothing is said of one that was not touched.
    {
      const w = await world();
      const draw = (color: string): Spec => ({ key: "k", name: "S", children: [{ svg: "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24'><path d='M0 0h24v24H0z' fill='#000'/></svg>", name: "Mark", handle: "m", box: { w: 24, h: 24 }, color }] });
      const first = await approved(w, [{ op: "createTree", tree: draw("#111111") }]);
      const same = await approved(w, [{ op: "createTree", tree: draw("#222222") }]);
      ok(`[CARD-LOSS] a drawing built anew, untouched: no warning (${JSON.stringify(same.lines)}; ${said(same.r)}; ${String(first.r.error ?? same.r.error ?? "")})`, first.r.ok && same.r.ok && lossOf(same.lines) === "" && said(same.r) === "");
      const m = named(w, "Mark");
      m.opacity = 0.5;
      call(m, "resize", 48, 48);
      const x = await approved(w, [{ op: "createTree", tree: draw("#333333") }]);
      ok(`[CARD-LOSS] a drawing built anew, its size and opacity set by hand: said (${JSON.stringify(x.lines)}; ${String(x.r.error ?? "")})`, x.r.ok && named(w, "Mark") !== m && lossOf(x.lines) === "'Mark' is built anew, and what was set by hand on it (size and opacity) is lost");
    }
    {
      const w = await world();
      await approved(w, [{ op: "createTree", tree: { key: "src", name: "Source", opacity: 0.5, hidden: true, children: [{ text: "Hello", name: "Hello" }] } }]);
      const src = named(w, "Source");
      const copy = (y: number): Spec => ({ key: "k", name: "S", children: [{ clone: String(src.id), name: "Copy", handle: "c", y }] });
      const first = await approved(w, [{ op: "createTree", tree: copy(0) }]);
      const c = named(w, "Copy");
      const x = await approved(w, [{ op: "createTree", tree: copy(40) }]);
      ok(`[CARD-LOSS] a copy of a faded, hidden layer built anew, untouched: no warning (${JSON.stringify(x.lines)}; ${said(x.r)}; ${String(first.r.error ?? x.r.error ?? "")})`, first.r.ok && x.r.ok && named(w, "Copy") !== c && lossOf(x.lines) === "" && said(x.r) === "");
    }
  },
}];

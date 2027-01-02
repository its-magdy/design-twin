// A keyed re-send's reply and its dry run (#558): every layer that is other than the spec it was last built from, and what
// the write does with each change (keeps, replaces, loses); and the dry run's sentences for what a rebuild loses, word for
// word the applied reply's `warnings`. The designer's edits are made straight on the fake's nodes, as in keep-edits.ts.
import type { AppliedWrite, HandEditList, WriteImpactReply, WriteImpactStep, WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { fitReply } from "../../bridge/src/fit-reply.ts";
import { lineText } from "../../bridge/src/review-card.ts";
import { ok } from "../assert.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { call, carded, named, press, send, solid, type World } from "./keep-edits.ts";
import { treeWorld } from "./writes.ts";

type Spec = Record<string, unknown>;
const json = (v: unknown): string => JSON.stringify(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isImpact = (v: unknown): v is WriteImpactReply => isObj(v) && Array.isArray(v.steps);
const BOLD = { family: "Inter", style: "Bold" };
const tree = (t: Spec): WriteOp => ({ op: "createTree", tree: t });
/** A file where nothing waits but what always does (`card`: everything does). */
async function file(card = false): Promise<World> {
  const w = await treeWorld({ kit: true, rich: true, grows: true, extra: { ...(card ? { reviewer: "real" as const } : {}), clientStorage: { reviewWrites: card } } });
  w.figma.viewport = { scrollAndZoomIntoView: () => {} };
  await w.figma.loadFontAsync?.(BOLD);
  return w;
}
async function dryRun(w: World, op: WriteOp): Promise<WriteImpactStep | undefined> {
  const posted = await w.send({ type: "bridge", id: "imp" + w.posted.length, cmd: "writeImpact", args: { ops: [op] } });
  const r = [...posted].reverse().find((m) => m.type === "bridge-result");
  if (!r || !r.ok || !isImpact(r.result)) throw new Error("no writeImpact reply: " + json(r));
  return r.result.steps[0];
}
const build = async (w: World, t: Spec): Promise<void> => { const r = await send(w, [tree(t)]); if (!r.ok) throw new Error("not built: " + String(r.error)); };
/** Each layer of a list, as "name: keeps a, b; loses c". */
const said = (l: HandEditList | undefined): string => (l ? l.layers.map((x) => x.name + ": " + (["keeps", "replaces", "loses"] as const).filter((k) => x[k]).map((k) => k + " " + (x[k] ?? []).join(", ")).join("; ")).join(" | ") : "none");
/** The dry run of `t`, then the write: what each says. */
async function both(w: World, t: Spec): Promise<{ dry: WriteImpactStep | undefined; r: WriteResult; row: AppliedWrite | undefined }> {
  const dry = await dryRun(w, tree(t)), r = await send(w, [tree(t)]);
  return { dry, r, row: r.applied[0] };
}
const text = (name: string, more: Spec = {}): Spec => ({ text: "Pay now", name, handle: name.toLowerCase(), box: { w: 100, h: 20 }, font: { size: 14 }, ...more });
const ANEW = { truncate: true, autoResize: "truncate" };
const page = (...children: Spec[]): Spec => ({ key: "k", name: "S", children });

export const cases: Case[] = [{
  name: "re-send: three hand edits, one left alone, one the spec sets, one on a layer built anew: each listed with its outcome (#558)",
  async run() {
    const w = await file();
    await build(w, page(text("Left"), text("Set", { fills: [{ type: "solid", color: "#111111" }] }), text("Anew")));
    const left = named(w, "Left"), set = named(w, "Set"), anew = named(w, "Anew");
    left.fontSize = 20; set.fills = solid("#ff0000"); anew.strokes = solid("#0000ff");
    const { dry, r, row } = await both(w, page(text("Left", { opacity: 0.5 }), text("Set", { fills: [{ type: "solid", color: "#222222" }] }), text("Anew", ANEW)));
    ok(`[HAND-LIST] the reply lists all three (${said(row?.handEdits)}; ${String(r.error)})`, r.ok && said(row?.handEdits) === "Left: keeps font size | Set: replaces colour | Anew: loses stroke");
    ok(`[HAND-LIST] …by id, with what is not read beside them (${json(row?.handEdits)})`, json(row?.handEdits?.layers.map((l) => l.id)) === json([left.id, set.id, anew.id]) && /a drawing \(`svg`\) or a copy \(`clone`\), an instance swapped for another component, a variable font's axis alone, and a layer's place and order/.test(row?.handEdits?.notRead ?? ""));
    ok("[HAND-LIST] …the dry run listed the same", json(dry?.handEdits) === json(row?.handEdits));
    ok("[HAND-LIST] …and that is what happened", left.fontSize === 20 && json(set.fills).includes("0.13") && named(w, "Anew") !== anew && json(named(w, "Anew").strokes) === "[]");
    const again = await both(w, page(text("Left", { opacity: 0.5 }), text("Set", { fills: [{ type: "solid", color: "#222222" }] }), text("Anew", ANEW)));
    ok(`[HAND-LIST] the same spec again: nothing changes, the kept edit is still listed (${json(again.row)})`, again.row?.unchanged === true && said(again.row.handEdits) === "Left: keeps font size" && again.dry?.warnings === undefined);
  },
}, {
  name: "re-send: a design nobody touched lists nothing, whatever it is made of (#558)",
  async run() {
    const w = await file();
    const shadow = { type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 2 }, radius: 4 };
    const all = (words: string): Spec => page(
      text("Plain", { text: words }), text("Styled", { font: undefined, styles: { text: "Body" } }),
      { name: "Runs", handle: "runs", runs: [{ text: "Pay " }, { text: "now", font: { weight: "Bold" }, href: "https://example.com" }] },
      { name: "Card", handle: "card", layout: { display: "flex", gap: 8, padding: [8, 8, 8, 8] }, strokes: { colors: ["#00ff00"], weight: 2 }, radius: 8, effects: [shadow], widthMode: "hug", heightMode: "hug", children: [text("In", { strokes: { colors: ["#00ff00"] } })] },
      { component: "Button", name: "Go", handle: "go", props: { Label: "Go" } },
      { name: "Mark", handle: "mark", svg: "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24'><path d='M0 0h24v24H0z' fill='#000'/></svg>", box: { w: 24, h: 24 } });
    await build(w, all("Pay now"));
    const { dry, r, row } = await both(w, all("Pay later"));
    ok(`[HAND-LIST] no list, no sentence (${said(row?.handEdits)}; ${json(dry)}; ${String(r.error)})`, r.ok && (row?.changed ?? []).length === 1 && row?.handEdits === undefined && dry?.handEdits === undefined && dry?.warnings === undefined && r.warnings === undefined);
    // Every one of them built anew or dropped, untouched: still nothing.
    const gone = await both(w, page(text("Plain", { text: "Pay later", ...ANEW }), { text: "x", name: "Card", handle: "card" }, { component: "Badge", name: "Go", handle: "go" }));
    ok(`[HAND-LIST] …nor when they are built anew or dropped (${said(gone.row?.handEdits)}; ${json(gone.dry)}; ${json(gone.r.warnings ?? gone.r.error)})`, gone.r.ok && Number(gone.row?.removed) > 3 && gone.row?.handEdits === undefined && gone.dry?.handEdits === undefined && gone.dry?.warnings === undefined && gone.r.warnings === undefined);
    // A component and a set, sent again with a change.
    for (const make of [
      (o: number): Spec => ({ type: "COMPONENT", name: "Fresh chip", box: { w: 80, h: 24 }, layout: { display: "flex" }, props: { Label: { type: "TEXT", default: "L" } }, opacity: o, children: [{ text: "L", name: "Label", propRefs: { characters: "Label" } }] }),
      (o: number): Spec => ({ type: "COMPONENT_SET", name: "Fresh tab", variant: { box: { w: 80, h: 24 }, opacity: o, children: [{ text: "T", name: "T" }] }, columns: ["State"], rows: [["On"], ["Off"]] }),
    ]) {
      const v = await file(), first = await send(v, [tree(make(1))]);
      // Figma frames a set it combines on its own (a dashed stroke, round corners), which the fake leaves out.
      const set = v.alive().find((n) => n.type === "COMPONENT_SET" && n.name === "Fresh tab");
      if (set) Object.assign(set, { strokes: solid("#9747ff"), cornerRadius: 5 });
      const x = first.ok ? await both(v, make(0.5)) : null;
      ok(`[HAND-LIST] an untouched ${String(make(1).type)}: no list (${said(x?.row?.handEdits)}; ${String(first.error ?? x?.r.error)})`, !!x && x.r.ok && (x.row?.changed ?? []).length > 0 && x.row?.handEdits === undefined && x.dry?.handEdits === undefined);
    }
  },
}, {
  name: "re-send: what becomes of each kind of hand edit, in the reply and the dry run alike (#558)",
  async run() {
    type Row = readonly [what: string, was: Spec, edit: (t: FakeNode) => void, now: Spec, want: string];
    const blue = solid("#0000ff"), style = { font: undefined, styles: { text: "Body" } };
    const ROWS: readonly Row[] = [
      ["an edit the spec now makes too", {}, (t) => { t.fontSize = 20; }, { font: { size: 20 } }, "none"],
      ["…on a layer built anew", {}, (t) => { t.fontSize = 20; }, { font: { size: 20 }, ...ANEW }, "none"],
      ["the font, the spec's size changed", {}, (t) => { t.fontName = BOLD; }, { font: { size: 18 } }, "T: keeps font"],
      ["the size and the alignment, the spec's size changed", {}, (t) => { t.fontSize = 20; t.textAlignHorizontal = "CENTER"; }, { font: { size: 18 } }, "T: keeps alignment; replaces font size"],
      ["a word in bold, new words in the spec", {}, (t) => { call(t, "setRangeFontName", 4, 7, BOLD); }, { text: "Pay later" }, "T: loses font"],
      ["the whole text in bold and blue, new words in the spec", {}, (t) => { t.fontName = BOLD; t.fills = blue; }, { text: "Pay later" }, "T: keeps colour, font"],
      ["a word in blue, new words in the spec", {}, (t) => { call(t, "setRangeFills", 4, 7, blue); }, { text: "Pay later" }, "T: loses colour"],
      ["the words, others in the spec", {}, (t) => { t.characters = "Pay soon"; }, { text: "Pay later" }, "T: replaces words"],
      ["the words, a text style in the spec", {}, (t) => { t.characters = "Pay soon"; t.fontSize = 20; }, style, "T: keeps words; replaces font size"],
      ["a word in bold over a text style, another style in the spec", style, (t) => { call(t, "setRangeFontName", 4, 7, BOLD); }, { font: undefined, styles: { text: "Heading/H1" } }, "T: replaces font"],
      ["the words and the size, built anew", {}, (t) => { t.characters = "Pay soon"; t.fontSize = 20; }, ANEW, "T: keeps words; loses font size"],
      ["the name and the visibility", {}, (t) => { t.name = "Mine"; t.visible = false; }, { hidden: true, opacity: 0.5 }, "Mine: keeps name"],
      // Figma gives every axis on each read, set or not, and the style's own values are not known: never guessed at.
      ["an axis of the font alone, as Figma reads every one", {}, (t) => { t.fontName = { family: "Inter", style: "Regular", variationSettings: { wght: 400, opsz: 14 } }; t.opacity = 0.5; }, ANEW, "T: loses opacity"],
      ["the stroke and the box", {}, (t) => { t.strokes = blue; call(t, "resize", 150, 20); }, { box: { w: 120, h: 20 } }, "T: keeps stroke; replaces size"],
    ];
    for (const [what, was, edit, now, want] of ROWS) {
      const w = await file();
      await build(w, page(text("T", was)));
      edit(named(w, "T"));
      const { dry, r, row } = await both(w, page(text("T", { ...was, ...now })));
      ok(`[HAND-LIST] ${what}: ${want} (${said(row?.handEdits)}; dry ${said(dry?.handEdits)}; ${String(r.error)})`, r.ok && said(row?.handEdits) === want && said(dry?.handEdits) === want);
    }
    // An instance's own: one the spec now makes too is not listed, another value is.
    for (const [to, want] of [[0.5, "none"], [0.8, "Go: replaces opacity"]] as const) {
      const v = await file(), inst = (more: Spec): Spec => page({ component: "Button", name: "Go", handle: "go", props: { Label: "Go" }, ...more });
      await build(v, inst({}));
      named(v, "Go").opacity = 0.5;
      const x = await both(v, inst({ opacity: to }));
      ok(`[HAND-LIST] an instance's opacity, ${to} in the spec: ${want} (${said(x.row?.handEdits)}; dry ${said(x.dry?.handEdits)})`, x.r.ok && said(x.row?.handEdits) === want && said(x.dry?.handEdits) === want);
    }
    // A frame's, an instance's, and a layer that goes: dropped, or inside a frame built anew.
    const w = await file();
    const frame = (more: Spec, kids: Spec[]): Spec => ({ name: "Box", handle: "box", box: { w: 200, h: 100 }, ...more, children: kids });
    await build(w, page(frame({ radius: 4 }, [text("In")]), frame({ name: "Old", handle: "old" }, [text("Deep")]), text("Drop"), { component: "Button", name: "Go", handle: "go", props: { Label: "Go" } }));
    const box = named(w, "Box"), go = named(w, "Go");
    box.cornerRadius = 9; box.layoutMode = "VERTICAL"; named(w, "In").opacity = 0.5; named(w, "Deep").fontSize = 20; named(w, "Drop").fontSize = 20;
    go.overrides = [{ id: "I" + String(go.id) + ";1:2", overriddenFields: ["fills"] }];
    const { dry, r, row } = await both(w, page(frame({ radius: 6 }, [text("In")]), { text: "x", name: "Old", handle: "old" }, { component: "Button", name: "Go", handle: "go", props: { Label: "Now" } }));
    const want = "Box: keeps auto-layout; replaces corner radius | In: keeps opacity | Deep: loses font size | Drop: loses font size | Go: keeps colour";
    ok(`[HAND-LIST] frames, an instance, layers that go (${said(row?.handEdits)}; ${String(r.error)})`, r.ok && said(row?.handEdits) === want && said(dry?.handEdits) === want);
  },
}, {
  name: "re-send: the dry run says what a rebuild loses, word for word as the applied reply's warnings, and as the card (#558)",
  async run() {
    const BACK = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }];
    const w = await file(true);
    const approve = async (t: Spec): Promise<{ r: WriteResult; lines: string }> => {
      const { reply, card } = await carded(w, [tree(t)]);
      await press(w, card, "apply");
      return { r: await reply, lines: (card.lines ?? []).map((l) => lineText({ ...l, ops: [] })).join("\n") };
    };
    const styled = { font: undefined, styles: { text: "Body" } };
    const first = page(text("Size"), text("Link"), text("Words"), text("Style", styled), text("Same"), { name: "Box", handle: "box", children: [text("Inner")] }, { component: "Button", name: "Go", handle: "go", props: { Label: "Go" } }, text("Still"));
    const next = page(text("Size", ANEW), text("Link", ANEW), text("Words", ANEW), text("Style"), text("Same", ANEW), { text: "x", name: "Box", handle: "box" }, { component: "Badge", name: "Go", handle: "go" }, text("Still", { opacity: 0.5 }));
    const made = await approve(first);
    if (!made.r.ok) throw new Error("not built: " + String(made.r.error));
    named(w, "Size").fontSize = 20; named(w, "Size").lineHeight = { unit: "PIXELS", value: 30 };
    named(w, "Link").reactions = BACK; named(w, "Link").strokes = solid("#0000ff");
    named(w, "Words").characters = "Pay soon";
    call(named(w, "Style"), "setRangeFontName", 4, 7, BOLD);
    named(w, "Inner").fontSize = 20;
    named(w, "Go").opacity = 0.5;
    named(w, "Still").fontSize = 20;
    const KEYS = ["id", "name", "x", "y", "width", "height", "characters", "fontName", "fontSize", "fills", "strokes", "opacity", "textStyleId", "reactions", "visible", "layoutMode"];
    const state = (): string => json([w.alive().map((n) => [KEYS.map((k) => (typeof n[k] === "symbol" ? "mixed" : n[k])), call(n, "getPluginDataKeys"), ...["dtwin.key", "dtwin.spec", "dtwin.id", "dtwin.parent"].map((k) => call(n, "getPluginData", k))]), w.made.length, w.imports.length]);
    let undo = 0;
    const commit = w.figma.commitUndo;
    w.figma.commitUndo = () => { undo++; commit?.(); };
    const before = state(), dry = await dryRun(w, tree(next));
    ok("[DRY-LOSS] the dry run changes no layer, no stored data and no undo step", state() === before && undo === 0);
    const { r, lines } = await approve(next);
    ok(`[DRY-LOSS] its sentences are the applied reply's warnings, word for word\n${(dry?.warnings ?? []).join("\n")}\n${(r.warnings ?? []).join("\n")}\n${String(r.error)}`,
      r.ok && (dry?.warnings ?? []).length === 6 && json(dry?.warnings) === json(r.warnings));
    const clause = (m: string): string => m.replace(/^ops\[0\]: tree\S* \(.*?\): /, "").replace(/ \(send them.*?\)/, "").replace(/; it keeps .*/, "");
    const losing = (dry?.warnings ?? []).map(clause).filter((m) => /is lost|prototype links/.test(m));
    ok(`[DRY-LOSS] …and the card has each of them (${lines})`, losing.length === 5 && losing.every((m) => lines.includes(m)));
    ok(`[DRY-LOSS] …a link and a hand edit said apart, a text that only keeps its words too (${(dry?.warnings ?? [])[1]})`,
      /'Link' is built anew, and what was set by hand on it \(stroke\) is lost; the prototype links on it are not made again, whoever made them/.test((dry?.warnings ?? [])[1] ?? "") && (dry?.warnings ?? [])[2]?.endsWith("'Words' is built anew; it keeps the words “Pay soon” the designer gave it by hand") === true);
    ok(`[DRY-LOSS] …the reply gives each one's new id (${json(r.applied[0]?.rebuilt)})`, Object.keys(r.applied[0]?.rebuilt ?? {}).length === 6 && Object.values(r.applied[0]?.rebuilt ?? {}).includes(String(named(w, "Link").id)));
    ok(`[DRY-LOSS] …and both list the same hand edits (${said(r.applied[0]?.handEdits)})`, json(dry?.handEdits) === json(r.applied[0]?.handEdits) && said(dry?.handEdits) === "Size: loses font size, line height | Link: loses stroke | Words: keeps words | Style: loses font | Inner: loses font size | Go: loses opacity | Still: keeps font size");
    const calm = page(text("Size", { ...ANEW, maxLines: 2 })), quiet = await dryRun(w, tree(calm)), done = await approve(calm);
    ok(`[DRY-LOSS] a rebuild of an untouched layer adds no sentence (${json(quiet)}; ${json(done.r)})`, done.r.ok && done.r.applied[0]?.created?.texts === 1 && quiet?.warnings === undefined && done.r.warnings === undefined && done.r.applied[0].rebuilt === undefined);
  },
}, {
  name: "re-send: an instance's property the designer changed is listed with its outcome, and an untouched instance lists none (#558)",
  async run() {
    const go = (props: Spec | undefined, more: Spec = {}): Spec => page({ component: "Button", name: "Go", handle: "go", ...(props ? { props } : {}), ...more });
    const set = (p: Spec) => (n: FakeNode): void => { call(n, "setProperties", p); };
    type Row = readonly [what: string, was: Spec, edit: ((n: FakeNode) => void) | null, now: Spec, want: string];
    const ROWS: readonly Row[] = [
      ["a label, another property changed in the spec", go({ Label: "Save", Icon: false }), set({ "Label#1:0": "Submit" }), go({ Label: "Save", Icon: true }), "Go: replaces property 'Label'"],
      ["a label, the spec's opacity changed", go({ Label: "Save" }), set({ "Label#1:0": "Submit" }), go({ Label: "Save" }, { opacity: 0.5 }), "Go: keeps property 'Label'"],
      ["a label the spec now gives too", go({ Label: "Save" }), set({ "Label#1:0": "Submit" }), go({ Label: "Submit" }), "none"],
      ["a label bound to a variable", go({ "Label#1:0": "Save" }), set({ "Label#1:0": { type: "VARIABLE_ALIAS", id: "VariableID:30:9" } }), go({ "Label#1:0": "Save now" }), "Go: replaces property 'Label'"],
      ["a default the spec leaves out", go({ Label: "Save" }), set({ "Icon#1:1": true }), go({ Label: "Send" }), "Go: keeps property 'Icon'"],
      ["a default, with no `props` before", go(undefined), set({ "Label#1:0": "Submit" }), go({ Label: "Send" }), "Go: replaces property 'Label'"],
      ["a variant the spec gives", go({ Size: "Large" }), set({ Size: "Medium" }), go({ Size: "Large", Label: "Go" }), "Go: replaces property 'Size'"],
      ["a variant the spec leaves out", go({ Label: "Save" }), set({ Size: "Large" }), go({ Label: "Save" }, { opacity: 0.5 }), "Go: keeps property 'Size'"],
      ["a swapped layer", go({ Glyph: "Badge" }), set({ "Glyph#1:2": "6:4" }), go({ Glyph: "Badge", Icon: true }), "Go: replaces property 'Glyph'"],
      ["a label, built as another component", go({ Label: "Save" }), set({ "Label#1:0": "Submit" }), page({ component: "Badge", name: "Go", handle: "go" }), "Go: loses property 'Label'"],
      ["a label, dropped", go({ Label: "Save" }), set({ "Label#1:0": "Submit" }), page(), "Go: loses property 'Label'"],
      ["nothing, every kind of property given", go({ Label: "Save", Size: "Large", Icon: true, Glyph: "Badge" }), null, go({ Label: "Send", Size: "Large", Icon: true, Glyph: "Badge" }), "none"],
      ["nothing, a swap given by its key", go({ Glyph: "local-5:3" }), null, go({ Glyph: "local-5:3", Icon: true }), "none"],
      ["nothing, no property given", go(undefined), null, go({ Label: "Send" }), "none"],
      ["nothing, its variant named by its id", page({ component: "5:6", name: "Go", handle: "go" }), null, page({ component: "5:6", name: "Go", handle: "go", opacity: 0.5 }), "none"],
      ["a library component's label", page({ component: "e".repeat(40), name: "Go", handle: "go", props: { Initials: "AB" } }), set({ "Initials#2:0": "CD" }), page({ component: "e".repeat(40), name: "Go", handle: "go", props: { Initials: "AZ" } }), "Go: replaces property 'Initials'"],
      ["nothing on a library component", page({ component: "e".repeat(40), name: "Go", handle: "go" }), null, page({ component: "e".repeat(40), name: "Go", handle: "go", opacity: 0.5 }), "none"],
    ];
    for (const [what, was, edit, now, want] of ROWS) {
      const w = await file();
      await build(w, was);
      if (edit) edit(named(w, "Go"));
      const { dry, r, row } = await both(w, now);
      ok(`[HAND-PROPS] ${what}: ${want} (${said(row?.handEdits)}; dry ${said(dry?.handEdits)}; ${String(r.error)})`, r.ok && said(row?.handEdits) === want && said(dry?.handEdits) === want);
    }
    // The component changed since: a property it no longer has, a new default, a second property of the same name.
    type Defs = Record<string, { type: string; defaultValue: unknown }>;
    for (const [what, change, now] of [
      ["a property the component no longer has", (d: Defs) => { delete d["Label#1:0"]; }, go(undefined)],
      ["a new default", (d: Defs) => { d["Icon#1:1"] = { type: "BOOLEAN", defaultValue: true }; }, go({ Label: "Save" }, { opacity: 0.5 })],
      ["a second property of that name", (d: Defs) => { d["Label#8:0"] = { type: "TEXT", defaultValue: "Other" }; }, go({ "Label#1:0": "Save" })],
    ] as const) {
      const w = await file();
      await build(w, go({ Label: "Save" }));
      const main = named(w, "Go").mainComponent, owner = isObj(main) && isObj(main.parent) ? main.parent : {};
      change(owner.componentPropertyDefinitions as Defs);
      const { dry, r, row } = await both(w, now);
      ok(`[HAND-PROPS] ${what}: nobody touched the instance, so none (${said(row?.handEdits)}; dry ${said(dry?.handEdits)}; ${String(r.error)})`, r.ok && row?.handEdits === undefined && dry?.handEdits === undefined);
    }
    // Words typed in an instance: under a property they are that property's; else no write sets them, so they stay.
    for (const [refs, want] of [[{ characters: "Label#1:0" }, "Go: replaces property 'Label'"], [null, "Go: keeps words"]] as const) for (const props of [undefined, { Label: "Save" }]) {
      const w = await file();
      await build(w, go(props));
      const n = named(w, "Go"), id = "I" + String(n.id) + ";1:2";
      w.raw(n).children = [{ id, type: "TEXT", name: "In it", characters: "Mine", componentPropertyReferences: refs }];
      w.raw(n).overrides = [{ id, overriddenFields: ["characters"] }];
      if (refs) call(n, "setProperties", { "Label#1:0": "Mine" });
      const { dry, r, row } = await both(w, go({ Label: "Send" }));
      ok(`[HAND-PROPS] words typed in it${refs ? ", a property's" : ""}${props ? "" : ", no `props` before"}: ${want} (${said(row?.handEdits)}; dry ${said(dry?.handEdits)}; ${String(r.error)})`, r.ok && said(row?.handEdits) === want && said(dry?.handEdits) === want);
    }
    // Built anew: the card, the dry run and the reply name it in one sentence.
    const w = await file(true);
    const first = await carded(w, [tree(go({ Label: "Save" }))]);
    await press(w, first.card, "apply");
    await first.reply;
    call(named(w, "Go"), "setProperties", { "Label#1:0": "Submit" });
    const other = page({ component: "Badge", name: "Go", handle: "go" }), dry = await dryRun(w, tree(other)), { reply, card } = await carded(w, [tree(other)]);
    await press(w, card, "apply");
    const r = await reply, loss = "'Go' is built anew, and what was set by hand on it (property 'Label') is lost";
    ok(`[HAND-PROPS] built anew: said on the card, in the dry run and in the reply (${json(dry?.warnings)}; ${json(r.warnings ?? r.error)})`, r.ok && (card.lines ?? []).some((l) => lineText({ ...l, ops: [] }).includes(loss)) && (dry?.warnings ?? [])[0]?.endsWith(loss) === true && json(r.warnings) === json(dry?.warnings));
  },
}, {
  name: "re-send: the annotations of a layer built anew are not pinned again, and the card, the dry run and the reply say so (#300)",
  async run() {
    const w = await file(true);
    const pin = (n: FakeNode, t = "Which?"): void => { n.annotations = [{ label: t }]; };
    const approve = async (t: Spec): Promise<{ r: WriteResult; lines: string[] }> => {
      const { reply, card } = await carded(w, [tree(t)]);
      await press(w, card, "apply");
      return { r: await reply, lines: (card.lines ?? []).map((l) => lineText({ ...l, ops: [] })) };
    };
    const go = (component: string): Spec => ({ component, name: "Go", handle: "go" });
    const svg = (fill: string): Spec => ({ name: "Mark", handle: "mark", svg: `<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24'><path d='M0 0h24v24H0z' fill='${fill}'/></svg>`, box: { w: 24, h: 24 } });
    await approve(page(text("T"), text("Both"), { name: "Box", handle: "box", children: [text("In"), text("Deep")] }, go("Button"), svg("#000"), text("Stays")));
    for (const n of ["T", "Both", "In", "Deep", "Go", "Mark", "Stays"]) pin(named(w, n));
    for (const n of ["Both", "Box"]) named(w, n).reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }];
    named(w, "T").fontSize = 20;
    const next = page(text("T", ANEW), text("Both", ANEW), { text: "x", name: "Box", handle: "box" }, go("Badge"), svg("#f00"), text("Stays", { opacity: 0.5 }));
    const dry = await dryRun(w, tree(next)), { r, lines } = await approve(next);
    const said0 = (dry?.warnings ?? []).map((m) => m.replace(/^ops\[0\]: tree\S* \(.*?\): /, ""));
    ok(`[NOTE-LOSS] the dry run names each (${json(said0)})`, json(said0) === json([
      "'T' is built anew, and what was set by hand on it (font size) is lost; the annotations on it are not made again, whoever made them (send them again with `annotate`)",
      "'Both' is built anew, and the prototype links and annotations on it are not made again, whoever made them (send them again with `setReactions` and `annotate`)",
      "'Box' is built anew, and the prototype links on it and the annotations on 2 layers inside it are not made again, whoever made them (send them again with `setReactions` and `annotate`)",
      "'Go' is built anew, and the annotations on it are not made again, whoever made them (send them again with `annotate`)",
      "'Mark' is built anew, and the annotations on it are not made again, whoever made them (send them again with `annotate`)",
    ]));
    ok(`[NOTE-LOSS] …the reply says the same (${json(r.warnings ?? r.error)})`, r.ok && json(r.warnings) === json(dry?.warnings) && Object.keys(r.applied[0]?.rebuilt ?? {}).length === 5);
    ok(`[NOTE-LOSS] …and so does the card (${json(lines)})`, said0.length === 5 && said0.every((m) => lines.some((l) => l.includes(m.replace(/ \(send .*/, "")))));
    ok("[NOTE-LOSS] …which is what happened", ["T", "Both", "Go", "Mark"].every((n) => json(named(w, n).annotations) === "[]") && json(named(w, "Stays").annotations).includes("Which?"));
    // One its component has shows on every instance of it, and on the new one too.
    const v = await file();
    await build(v, page(go("Button")));
    const main = named(v, "Go").mainComponent;
    pin(named(v, "Go"));
    if (isObj(main)) main.annotations = named(v, "Go").annotations;
    const x = await both(v, page(go("Badge")));
    ok(`[NOTE-LOSS] one of its component's is not called lost (${json(x.r.warnings ?? x.r.error)})`, x.r.ok && x.r.warnings === undefined && x.dry?.warnings === undefined);
  },
}, {
  name: "re-send, no card up: what the designer sets on a layer about to go while the write runs is never lost unsaid (#558)",
  async run() {
    /** Send `t`; `edit` runs in the first turn Figma gets while the hand edits are read, or as a later layer's style is set. */
    const during = async (w: World, t: Spec, at: "reading" | "style", edit: () => void): Promise<WriteResult> => {
      const real = Date.now;
      let now = real(), asked = 0, done = false;
      const once = (): void => { if (!done) { done = true; edit(); } };
      if (at === "style") w.hooks.onStyle = async () => { once(); };
      else Date.now = () => { if (/handsOf/.test(new Error().stack ?? "")) { now += 60; if (++asked === 2) setTimeout(once, 0); } return now; };
      try { return await send(w, [tree(t)]); } finally { Date.now = real; w.hooks.onStyle = undefined; if (!done) throw new Error("the edit was never made"); }
    };
    const box = (more: Spec = {}): Spec => ({ name: "Box", handle: "box", box: { w: 200, h: 100 }, children: [text("In")], ...more });
    const last = (on: boolean): Spec => text("Last", on ? { font: undefined, styles: { text: "Body" }, ...ANEW } : {});
    const was = page(text("First"), text("Mine"), box(), { component: "Button", name: "Go", handle: "go", props: { Label: "Go" } }, text("Gone"), last(false));
    const now = page(text("First", ANEW), text("Mine", ANEW), { text: "x", name: "Box", handle: "box" }, { component: "Badge", name: "Go", handle: "go" }, last(true));
    const EDITS: ReadonlyArray<readonly [string, string, (n: FakeNode) => void, string]> = [
      ["words in a text built anew", "Mine", (n) => { n.characters = "Typed"; }, "words"],
      ["a word in bold", "Mine", (n) => { call(n, "setRangeFontName", 4, 7, BOLD); }, "font"],
      ["a link", "Mine", (n) => { call(n, "setRangeHyperlink", 0, 3, { type: "URL", value: "https://example.com" }); }, "link"],
      ["its colour", "Mine", (n) => { n.fills = solid("#0000ff"); }, "colour"],
      ["a prototype link", "Mine", (n) => { n.reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }]; }, "prototype links"],
      ["an annotation", "Mine", (n) => { n.annotations = [{ label: "Why?" }]; }, "annotations"],
      ["words inside a frame that goes", "In", (n) => { n.characters = "Typed"; }, "words"],
      ["an instance's label", "Go", (n) => { call(n, "setProperties", { "Label#1:0": "Typed" }); }, "property 'Label'"],
      ["words in a text the spec drops", "Gone", (n) => { n.characters = "Typed"; }, "words"],
    ];
    for (const [what, name, edit, word] of EDITS) for (const at of ["reading", "style"] as const) {
      const w = await file();
      await build(w, was);
      const n = named(w, name), r = await during(w, now, at, () => { edit(n); });
      ok(`[LATE-EDIT] ${what}, ${at === "reading" ? "as the list is read" : "as a later layer is styled"}: refused, all of it back (${String(r.error)})`,
        !r.ok && r.applied.length === 0 && (r.error ?? "").includes(`changed by hand while the write ran, '${name}' (${String(n.id)}): ${word}; nothing was removed, send it again`) && n.removed === false && named(w, name) === n && w.alive().filter((x) => x.name === name).length === 1);
      const again = await send(w, [tree(now)]);
      ok(`[LATE-EDIT] …sent again, it lands and says what became of it (${said(again.applied[0]?.handEdits)}; ${String(again.error)})`, again.ok && (/links|annotations/.test(word) ? (again.warnings ?? []).some((m) => m.includes(word)) : said(again.applied[0]?.handEdits).includes(name + ": " + (name === "Mine" && /words|colour/.test(word) ? "keeps " : "loses ") + word)));
    }
    // Changed before the send too, so the word is on the list already: what counts is the value (and each link and note).
    const BACK = (type: string): unknown[] => [{ trigger: { type }, actions: [{ type: "BACK" }] }];
    const AGAIN: ReadonlyArray<readonly [string, string, (n: FakeNode) => void, (n: FakeNode) => void, string]> = [
      ["the size of a text built anew", "Mine", (n) => { n.fontSize = 19; }, (n) => { n.fontSize = 28; }, "font size"],
      ["the size of a word in it", "Mine", (n) => { n.fontSize = 19; }, (n) => { call(n, "setRangeFontSize", 4, 7, 28); }, "font size"],
      ["its stroke", "Mine", (n) => { n.strokes = solid("#ff0000"); }, (n) => { n.strokes = solid("#0000ff"); }, "stroke"],
      ["a second annotation", "Mine", (n) => { n.annotations = [{ label: "Why?" }]; }, (n) => { n.annotations = [{ label: "Why?" }, { label: "When?" }]; }, "annotations"],
      ["its prototype link", "Mine", (n) => { n.reactions = BACK("ON_CLICK"); }, (n) => { n.reactions = BACK("ON_HOVER"); }, "prototype links"],
      ["the size of a text inside a frame that goes", "In", (n) => { n.fontSize = 19; }, (n) => { n.fontSize = 28; }, "font size"],
      ["an annotation inside it", "In", (n) => { n.annotations = [{ label: "Why?" }]; }, (n) => { n.annotations = [{ label: "When?" }]; }, "annotations"],
      ["the box of the frame", "Box", (n) => { call(n, "resize", 210, 100); }, (n) => { call(n, "resize", 220, 100); }, "size"],
      // Pinned, a layer is moved with its frame; only one pinned to both sides, or scaled, is resized with it, on that side, when it is.
      ...([["MAX", "MIN"], ["CENTER", "MIN"], ["MIN", "STRETCH"], ["STRETCH", "MIN"], ["SCALE", "SCALE"]] as const).flatMap(([horizontal, vertical]) => ([200, 210] as const).map((w) =>
        [`the width of the frame, pinned ${horizontal} and ${vertical}, ${w} before`, "Box", (n: FakeNode) => { n.constraints = { horizontal, vertical }; call(n, "resize", w, 100); }, (n: FakeNode) => { call(n, "resize", 220, 100); }, "size"] as const)),
      ["the height of a frame pinned to the bottom", "Box", (n) => { n.constraints = { horizontal: "MIN", vertical: "MAX" }; }, (n) => { call(n, "resize", 200, 120); }, "size"],
      ["the paragraph spacing of a word", "Gone", (n) => { call(n, "setRangeParagraphSpacing", 0, 3, 4); }, (n) => { call(n, "setRangeParagraphSpacing", 0, 3, 9); }, "paragraph spacing"],
      ["an instance's label", "Go", (n) => { call(n, "setProperties", { "Label#1:0": "Mine" }); }, (n) => { call(n, "setProperties", { "Label#1:0": "Typed" }); }, "property 'Label'"],
      ["an instance's opacity", "Go", (n) => { n.opacity = 0.5; }, (n) => { n.opacity = 0.3; }, "opacity"],
      ["the size of a text the spec drops", "Gone", (n) => { n.fontSize = 19; }, (n) => { n.fontSize = 28; }, "font size"],
      ["its words", "Gone", (n) => { n.characters = "Mine"; }, (n) => { n.characters = "Typed"; }, "words"],
      ["its colour", "Gone", (n) => { n.fills = solid("#ff0000"); }, (n) => { n.fills = solid("#0000ff"); }, "colour"],
      ["its alignment", "Gone", (n) => { n.textAlignHorizontal = "CENTER"; }, (n) => { n.textAlignHorizontal = "RIGHT"; }, "alignment"],
      ["an annotation on it, its first", "Gone", () => {}, (n) => { n.annotations = [{ label: "Why?" }]; }, "annotations"],
      ["a second annotation on it", "Gone", (n) => { n.annotations = [{ label: "Why?" }]; }, (n) => { n.annotations = [{ label: "Why?" }, { label: "When?" }]; }, "annotations"],
      ["a prototype link on it", "Gone", () => {}, (n) => { n.reactions = BACK("ON_CLICK"); }, "prototype links"],
    ];
    for (const [what, name, before, edit, word] of AGAIN) for (const at of ["reading", "style"] as const) {
      const w = await file();
      await build(w, was);
      const n = named(w, name);
      before(n);
      const r = await during(w, now, at, () => { edit(n); });
      ok(`[LATE-AGAIN] ${what}, ${at === "reading" ? "as the list is read" : "as a later layer is styled"}: refused, all of it back (${String(r.error)})`,
        !r.ok && r.applied.length === 0 && (r.error ?? "").includes(`'${name}' (${String(n.id)}): ${word}; nothing was removed, send it again`) && n.removed === false && named(w, name) === n);
      const again = await send(w, [tree(now)]);
      ok(`[LATE-AGAIN] …sent again, it lands (${String(again.error)})`, again.ok && !w.alive().includes(n));
      // The same edits with nothing set while it runs: no one's change, so nothing to refuse.
      const v = await file();
      await build(v, was);
      before(named(v, name)); edit(named(v, name));
      const honest = await during(v, now, at, () => {});
      ok(`[LATE-AGAIN] …and made before the send, it lands the first time (${String(honest.error)})`, honest.ok);
    }
    // Taken away again while it runs: nothing of theirs is left to lose.
    const gone = await file();
    await build(gone, was);
    named(gone, "Gone").annotations = [{ label: "Why?" }]; named(gone, "Gone").fontSize = 20;
    const off = await during(gone, now, "style", () => { named(gone, "Gone").annotations = []; named(gone, "Gone").fontSize = 14; });
    ok(`[LATE-AGAIN] an edit taken back while it runs: lands (${String(off.error)})`, off.ok);
    // Something set inside an instance, changed again: by the value its override has.
    for (const late of [true, false]) {
      const x = await file();
      await build(x, was);
      const go = named(x, "Go"), id = "I" + String(go.id) + ";1:2", inner: Record<string, unknown> = { id, type: "TEXT", name: "In it", characters: "Go", fills: solid("#ff0000") };
      x.raw(go).children = [inner]; x.raw(go).overrides = [{ id, overriddenFields: ["fills"] }];
      const r = await during(x, now, "style", () => { if (late) inner.fills = solid("#0000ff"); });
      ok(`[LATE-AGAIN] a colour inside an instance, ${late ? "changed again: refused" : "left as it is: lands"} (${String(r.error)})`, late ? !r.ok && /'Go' \(n:\d+\): colour; nothing was removed/.test(r.error ?? "") : r.ok);
    }
    // …where the whole field reads mixed before and after: run by run, and corner by corner.
    const INNER: ReadonlyArray<readonly [string, string, Record<string, unknown>, Record<string, unknown>, string]> = [
      ["the size of a word", "fontSize", { fontSize: 19 }, { fontSize: 28 }, "font size"],
      ["the weight of a word", "fontName", { fontName: BOLD }, { fontName: { family: "Inter", style: "Semi Bold" } }, "font"],
      ["the colour of a word", "fills", { fills: solid("#ff0000") }, { fills: solid("#0000ff") }, "colour"],
      ["the line height of a word", "lineHeight", { lineHeight: { unit: "PIXELS", value: 20 } }, { lineHeight: { unit: "PIXELS", value: 30 } }, "line height"],
      ["a link on a word", "hyperlink", { hyperlink: { type: "URL", value: "https://example.com/a" } }, { hyperlink: { type: "URL", value: "https://example.com/b" } }, "link"],
      ["a corner", "cornerRadius", { topLeftRadius: 4 }, { topLeftRadius: 9 }, "corner radius"],
    ];
    for (const [what, field, had, has, word] of INNER) for (const late of [true, false]) {
      const x = await file();
      await build(x, was);
      const go = named(x, "Go"), id = "I" + String(go.id) + ";1:2";
      let first = had;
      const inner = field === "cornerRadius"
        ? { id, type: "FRAME", name: "In it", cornerRadius: x.figma.mixed, topRightRadius: 0, bottomLeftRadius: 0, bottomRightRadius: 0, get topLeftRadius() { return first.topLeftRadius; } }
        : { id, type: "TEXT", name: "In it", characters: "Pay now", [field]: x.figma.mixed, getStyledTextSegments: (fields: string[]) => [{ start: 0, end: 3, ...Object.fromEntries(fields.map((f) => [f, first[f]])) }, { start: 3, end: 7 }] };
      x.raw(go).children = [inner]; x.raw(go).overrides = [{ id, overriddenFields: [field] }];
      const r = await during(x, now, "style", () => { if (late) first = has; });
      ok(`[LATE-MIXED] ${what} inside an instance, ${late ? "changed again: refused" : "left as it is: lands"} (${String(r.error)})`, late ? !r.ok && (r.error ?? "").includes(`'Go' (${String(go.id)}): ${word}; nothing was removed`) && go.removed === false : r.ok);
    }
    // Carried over already, then changed: the new text has the old words.
    const w = await file();
    await build(w, was);
    const mine = named(w, "Mine");
    mine.characters = "Typed"; mine.fills = solid("#0000ff");
    const r = await during(w, now, "style", () => { mine.fills = solid("#00ff00"); });
    ok(`[LATE-EDIT] a colour carried over, then changed: refused (${String(r.error)})`, !r.ok && /'Mine' \(n:\d+\): colour; nothing was removed/.test(r.error ?? "") && mine.removed === false);
    // What was there before, and what the batch itself moves, refuses nothing.
    const v = await file();
    const row = (flex: boolean): Spec => page({ name: "Row", handle: "row", box: { w: 300, h: 60 }, ...(flex ? { layout: { display: "flex" } } : {}), children: [{ component: flex ? "Badge" : "Button", name: "Go", handle: "go" }, text("T", flex ? ANEW : {})] }, ...(flex ? [] : [text("Gone")]));
    await build(v, row(false));
    named(v, "T").fontSize = 20; named(v, "Gone").characters = "Typed"; named(v, "Gone").annotations = [{ label: "Why?" }];
    const x = await send(v, [tree(row(true))]);
    ok(`[LATE-EDIT] an older edit, in a frame laid out anew and on a layer that goes: lands (${String(x.error)}; ${said(x.applied[0]?.handEdits)})`, x.ok && said(x.applied[0]?.handEdits) === "T: loses font size | Gone: loses words");
    // A layer pinned to both sides is resized with its frame, which the batch does: no edit of the designer's. One pinned to the top left is not.
    for (const pinned of [true, false]) {
      const u = await file();
      const at = (w: number): Spec => page({ name: "Row", handle: "row", box: { w, h: 60 }, children: [text("In"), ...(w === 300 ? [text("Out")] : [])] });
      await build(u, at(300));
      const frame = named(u, "Row"), out = named(u, "Out"), resize = frame.resize as (w: number, h: number) => void;
      out.constraints = { horizontal: pinned ? "STRETCH" : "MIN", vertical: "MIN" };
      if (pinned) call(out, "resize", 110, 20); // by hand, before the send: on the list, and still moved by the frame alone
      u.raw(frame).resize = (w: number, h: number) => { u.raw(out).width = Number(out.width) + w - Number(frame.width); resize(w, h); }; // as Figma's does, which the fake leaves out
      const y = await send(u, [tree(at(400))]);
      ok(`[LATE-EDIT] the size of a layer that goes, changed with its frame's, pinned to ${pinned ? "both sides: lands" : "the top left: refused"} (${String(y.error)})`, pinned ? y.ok && out.removed === true : !y.ok && /'Out' \(n:\d+\): size; nothing was removed/.test(y.error ?? ""));
    }
  },
}, {
  name: "re-send, no card up: what the write itself moves on a layer about to go, edited before the send, is no one's late edit (#558)",
  async run() {
    const flex = { layout: { display: "flex" } }, column = { layout: { display: "flex", flexDirection: "column", gap: 4 } }, small = { box: { w: 300, h: 60 } }, large = { box: { w: 420, h: 90 } };
    const PARENTS: ReadonlyArray<readonly [string, Spec, Spec]> = [
      ["turned into a row", small, { ...small, ...flex }], ["no row any more", { ...small, ...flex }, small], ["resized", small, large], ["a row, resized", { ...small, ...flex }, { ...large, ...flex }],
      ["a row turned into a column, resized", { ...small, ...flex }, { ...large, ...column }], ["hugging", { ...small, ...flex }, { ...flex, widthMode: "hug", heightMode: "hug" }],
    ];
    const edits = (w: World): void => {
      const t = named(w, "T"), long = named(w, "Long"), go = named(w, "Go"), box = named(w, "Box");
      t.fontSize = 20; t.fontName = BOLD; t.fills = solid("#ff0000"); t.annotations = [{ label: "Why?" }]; t.constraints = { horizontal: "MAX", vertical: "CENTER" };
      long.characters = "Typed by hand, and longer than it was"; long.fontSize = 18;
      call(go, "setProperties", { "Label#1:0": "Mine" }); go.opacity = 0.5;
      call(box, "resize", 90, 30); box.cornerRadius = 6; box.minWidth = 40; box.constraints = { horizontal: "STRETCH", vertical: "MIN" };
      named(w, "In").strokes = solid("#0000ff");
    };
    for (const [what, was, now] of PARENTS) for (const how of ["dropped", "built anew"]) {
      const w = await treeWorld({ kit: true, rich: true, grows: true, layout: true, extra: { clientStorage: { reviewWrites: false } } });
      w.figma.viewport = { scrollAndZoomIntoView: () => {} };
      await w.figma.loadFontAsync?.(BOLD);
      const kids = (anew: boolean): Spec[] => [text("T", anew ? ANEW : {}), { text: "Some words that wrap", name: "Long", handle: "long", autoResize: "height", box: { w: 80 }, ...(anew ? { maxLines: 2, truncate: true } : {}) },
        { component: anew ? "Badge" : "Button", name: "Go", handle: "go", ...(anew ? {} : { props: { Label: "Go" } }) }, anew ? { text: "x", name: "Box", handle: "box" } : { name: "Box", handle: "box", box: { w: 80, h: 30 }, children: [text("In")] }];
      const design = (parent: Spec, children: Spec[]): Spec => ({ key: "k", name: "S", box: { w: 600, h: 400 }, ...flex, children: [{ name: "Row", handle: "row", ...parent, children }] });
      await build(w, design(was, kids(false)));
      edits(w);
      const r = await send(w, [tree(design(now, how === "dropped" ? [text("New")] : kids(true)))]);
      ok(`[LATE-HONEST] the frame ${what}, its edited layers ${how}: lands (${String(r.error)}; ${said(r.applied[0]?.handEdits)})`, r.ok && (r.applied[0]?.handEdits?.layers ?? []).length >= 4);
    }
    // A size set by hand before, which the frame's own change moves: a side that filled it, was pinned to it, or goes with the other by locked proportions.
    const ROWS: ReadonlyArray<readonly [string, Spec, Spec, (w: World) => void, string, (n: FakeNode) => unknown]> = [
      ["a side that filled a row, no row any more", { ...small, ...flex }, small, (w) => { const n = named(w, "Box"); call(n, "resize", 90, 30); n.layoutSizingHorizontal = "FILL"; }, "Box", (n) => n.layoutSizingHorizontal],
      ["a side scaled with its frame", small, large, (w) => { const n = named(w, "Box"); call(n, "resize", 90, 30); n.constraints = { horizontal: "SCALE", vertical: "MIN" }; }, "Box", (n) => n.width],
      ["a text whose height its frame changes", small, large, (w) => { const n = named(w, "Long"); call(n, "resize", 90, 30); n.textAutoResize = "HEIGHT"; n.constraints = { horizontal: "MIN", vertical: "STRETCH" }; }, "Long", (n) => n.textAutoResize],
      ["the other side of one with locked proportions", { ...small, ...flex }, { ...large, ...flex }, (w) => { const n = named(w, "Box"); call(n, "resize", 90, 30); w.raw(n).targetAspectRatio = { x: 90, y: 30 }; n.layoutSizingHorizontal = "FILL"; }, "Box", (n) => n.height],
    ];
    for (const [what, was, now, edit, name, of] of ROWS) for (const late of [false, true]) {
      const w = await treeWorld({ kit: true, rich: true, grows: true, layout: true, extra: { clientStorage: { reviewWrites: false } } });
      w.figma.viewport = { scrollAndZoomIntoView: () => {} };
      const design = (parent: Spec, children: Spec[]): Spec => ({ key: "k", name: "S", box: { w: 600, h: 400 }, ...flex, children: [{ name: "Row", handle: "row", ...parent, children }] });
      await build(w, design(was, [{ name: "Box", handle: "box", box: { w: 80, h: 30 } }, { text: "Some words", name: "Long", handle: "long", box: { w: 80, h: 30 } }]));
      edit(w);
      const n = named(w, name), before = json(of(n));
      let after = "";
      w.hooks.onStyle = async () => { after = json(of(n)); if (late) n.minWidth = 12; };
      const r = await send(w, [tree(design(now, [text("New", { font: undefined, styles: { text: "Body" } })]))]);
      ok(`[LATE-HONEST] ${what} (${before} → ${after}), ${late ? "and a limit set by hand as it runs: refused" : "moved by the write alone: lands"} (${String(r.error)})`, before !== after && (late ? !r.ok && /: size; nothing was removed/.test(r.error ?? "") : r.ok && n.removed === true));
    }
  },
}, {
  name: "re-send: auto-layout turned on or off leaves a frame the size a fresh build gives it, so nothing is listed (#558)",
  async run() {
    const flex = { layout: { display: "flex" } }, box = { box: { w: 120, h: 80 } };
    const design = (f: Spec, more: Spec = {}): Spec => ({ key: "k", name: "S", box: { w: 400, h: 400 }, ...flex, ...more, children: [{ name: "F", handle: "f", children: [{ text: "Hi", name: "T" }], ...f }] });
    const size = (n: FakeNode): string => [n.width, n.height, n.layoutSizingHorizontal, n.layoutSizingVertical].join(" ");
    const world = (): Promise<World> => treeWorld({ kit: true, rich: true, grows: true, layout: true, extra: { clientStorage: { reviewWrites: false } } });
    type Row = readonly [what: string, was: Spec, now: Spec, edit: ((n: FakeNode) => void) | null, want: string, list: string];
    const ROWS: readonly Row[] = [
      ["turned on", box, { ...box, ...flex }, null, "120 80 FIXED FIXED", "none"],
      ["turned on, with a width that hugs", box, { ...box, ...flex, widthMode: "hug" }, null, "12 80 HUG FIXED", "none"],
      ["turned on, with a width that fills", { ...box, widthMode: "fill" }, { ...box, ...flex, widthMode: "fill" }, null, "400 80 FILL FIXED", "none"],
      ["turned off", { ...box, ...flex }, box, null, "120 80 FIXED FIXED", "none"],
      ["turned off, with a width that fills", { ...box, ...flex, widthMode: "fill" }, { ...box, widthMode: "fill" }, null, "400 80 FILL FIXED", "none"],
      ["turned on, resized by hand", box, { ...box, ...flex }, (n) => { call(n, "resize", 150, 90); }, "150 90 FIXED FIXED", "F: keeps size"],
      ["turned off, resized by hand", { ...box, ...flex }, box, (n) => { call(n, "resize", 150, 90); }, "150 90 FIXED FIXED", "F: keeps size"],
    ];
    for (const [what, was, now, edit, want, list] of ROWS) {
      const w = await world(), f = await world();
      await build(w, design(was)); await build(f, design(now));
      if (edit) edit(named(w, "F"));
      const r = await send(w, [tree(design(now))]), n = named(w, "F"), again = await send(w, [tree(design(now, { opacity: 0.5 }))]);
      ok(`[HAND-LAYOUT] ${what}: ${want} (${size(n)}; fresh ${size(named(f, "F"))}; ${String(r.error)})`, r.ok && size(n) === want && (edit !== null || size(named(f, "F")) === want));
      ok(`[HAND-LAYOUT] …and the next re-send lists ${list} (${said(again.applied[0]?.handEdits)})`, again.ok && said(again.applied[0]?.handEdits) === list);
    }
    // Put back with its batch, and a plain patch still hugs as Figma does.
    const w = await world();
    await build(w, design(box));
    w.trap.add("opacity=0.13");
    const gone = await send(w, [tree(design({ ...box, ...flex })), { op: "patch", nodeId: String(named(w, "T").id), set: { opacity: 0.13 } }]);
    ok(`[HAND-LAYOUT] a batch that fails leaves it as it was (${size(named(w, "F"))}, ${String(named(w, "F").layoutMode)})`, !gone.ok && (gone.restored ?? []).length > 0 && size(named(w, "F")) === "120 80 FIXED FIXED" && named(w, "F").layoutMode === "NONE");
    const r = await send(w, [{ op: "patch", nodeId: String(named(w, "F").id), set: { layout: { display: "flex" } } }]);
    ok(`[HAND-LAYOUT] a plain \`patch\` still hugs (${size(named(w, "F"))})`, r.ok && size(named(w, "F")) === "12 20 HUG HUG");
  },
}, {
  name: "re-send: a long layer name is cut in the list and in every sentence alike (#558)",
  async run() {
    const w = await file(), long = "A paragraph of body copy that names its own layer", cut = long.slice(0, 39) + "…";
    await build(w, page(text(long), text("B " + long)));
    named(w, long).opacity = 0.5; named(w, "B " + long).characters = "Mine";
    const { dry, r, row } = await both(w, page(text(long), text("B " + long, ANEW)));
    ok(`[HAND-LIST] in the list (${said(row?.handEdits)})`, r.ok && said(row?.handEdits) === cut + ": keeps opacity | " + ("B " + long).slice(0, 39) + "…: keeps words" && json(dry?.handEdits) === json(row?.handEdits));
    ok(`[HAND-LIST] …and where a text only keeps its words (${json(r.warnings)})`, (r.warnings ?? [])[0]?.endsWith("'" + ("B " + long).slice(0, 39) + "…' is built anew; it keeps the words “Mine” the designer gave it by hand") === true && json(r.warnings) === json(dry?.warnings));
  },
}, {
  name: "re-send: reading for the list gives Figma its turn back, and a layer deleted in that turn is left out (#558)",
  async run() {
    const w = await file();
    await build(w, page(text("One"), text("Two"), text("Three")));
    for (const n of ["One", "Two", "Three"]) named(w, n).fontSize = 20;
    const last = named(w, "Three"), real = Date.now;
    let now = real(), asked = 0;
    // A clock that says 60 ms have gone by each time the list asks; the designer deletes the last layer in the first turn.
    Date.now = () => { if (/handsOf/.test(new Error().stack ?? "")) { now += 60; if (++asked === 2) setTimeout(() => { call(last, "remove"); }, 0); } return now; };
    let dry: WriteImpactStep | undefined;
    try { dry = await dryRun(w, tree(page(text("One", { opacity: 0.5 }), text("Two"), text("Three")))); } finally { Date.now = real; }
    ok(`[HAND-LIST] the turn is given back, the deleted layer left out (${said(dry?.handEdits)})`, last.removed === true && said(dry?.handEdits) === "One: keeps font size | Two: keeps font size");
  },
}, {
  name: "re-send: many rebuilt layers are all named in the dry run, and a long list is cut with its count (#558)",
  async run() {
    const w = await file();
    const rows = (n: number, more: Spec = {}): Spec => page(...Array.from({ length: n }, (_, i) => text("Row " + i, more)));
    await build(w, rows(60));
    for (let i = 0; i < 60; i++) named(w, "Row " + i).fontSize = 20;
    const { dry, r, row } = await both(w, rows(60, ANEW));
    ok(`[HAND-LIST] sixty built anew: all named, as in the reply (${(dry?.warnings ?? []).length}, ${(r.warnings ?? []).length})`, r.ok && (dry?.warnings ?? []).length === 60 && (r.warnings ?? []).length === 60 && row?.handEdits?.layers.length === 60);
    const kept: string[] = [];
    const long = { ok: true, applied: [{ id: "1:1", handEdits: { layers: Array.from({ length: 1000 }, (_, i) => ({ id: "n:" + i, name: "Row " + i, keeps: ["font size", "colour"] })), notRead: "x" } }] };
    const short = JSON.parse(fitReply(json(long), { limit: 20_000, save: (t) => { kept.push(t); return { file: "design/export/replies/a.json" }; } })) as { shortened: { leftOut: Record<string, string>; file: string } };
    ok(`[HAND-LIST] a thousand: cut, counted, the whole answer in a file (${json(short.shortened.leftOut)})`, /^shown \d+ of 1,000$/.test(short.shortened.leftOut["applied[].handEdits.layers"] ?? "") && short.shortened.file.startsWith("design/export/replies/") && kept.length === 1);
  },
}];

// `annotate` (#300): one annotation more on a layer, after the designer's Apply; every other one on it stays as it was, a
// text it has already is not added twice, and a put-back takes only its own.
import { MAX_ANNOTATION_CHARS } from "../../bridge/src/annotation-spec.ts";
import { checkPatch } from "../../bridge/src/patch-spec.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import { writeOpPreview, type WriteImpactReply, type WriteOp } from "../../bridge/src/commands.ts";
import { lineText } from "../../bridge/src/review-card.ts";
import { ok } from "../assert.ts";
import type { FakeNode, PostedMessage } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { carded, named, press, reviewed, send, type World } from "./keep-edits.ts";

const json = (v: unknown): string => JSON.stringify(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isImpact = (v: unknown): v is WriteImpactReply => isObj(v) && Array.isArray(v.steps);
const ASK = "What does *Pay* do offline?\nDefault: it is disabled, with a note_under it.";
const note = (n: FakeNode, text = ASK): WriteOp => ({ op: "annotate", nodeId: String(n.id), text });
const FAILS: WriteOp = { op: "setFill", nodeId: "gone:1", color: "#ffffff" };
const linesOf = (c: PostedMessage | undefined): string[] => (c?.lines ?? []).map((l) => lineText({ ...l, ops: [] }));
const list = (n: FakeNode): Array<Record<string, unknown>> => (Array.isArray(n.annotations) ? (n.annotations as unknown[]).filter(isObj) : []);
const labels = (n: FakeNode): string => list(n).map((a) => String(a.label)).join(" | ");
const cards = (w: World): PostedMessage[] => w.posted.filter((m) => m.type === "review");
/** The designer adds, as Figma's own panel would: what is there stays. */
const byHand = (n: FakeNode, label: string): void => { n.annotations = [...list(n).map((a) => ({ labelMarkdown: a.labelMarkdown })), { label }]; };
/** Send `ops` and press Apply on the card. */
async function applied(w: World, ops: WriteOp[]) {
  const { reply, card } = await carded(w, ops);
  await press(w, card, "apply");
  return { r: await reply, card };
}
async function impact(w: World, ops: WriteOp[]): Promise<WriteImpactReply> {
  const posted = await w.send({ type: "bridge", id: "imp" + w.posted.length, cmd: "writeImpact", args: { ops } });
  const r = [...posted].reverse().find((m) => m.type === "bridge-result");
  if (!r || !r.ok || !isImpact(r.result)) throw new Error("no writeImpact reply: " + json(r));
  return r.result;
}
/** A frame "S" (or a component) holding the text "Total" and the frame "Row"; "Total" has the designer's two annotations. */
async function file(type?: "COMPONENT") {
  const w = await reviewed();
  const r = await send(w, [{ op: "createTree", tree: { name: "S", ...(type ? { type, box: { w: 100, h: 40 } } : {}), children: [{ text: "Pay", name: "Total" }, { name: "Row" }] } }]);
  if (!r.ok) throw new Error("not built: " + String(r.error));
  const t = named(w, "Total");
  t.annotations = [{ labelMarkdown: "**Bold** rule", properties: [{ type: "width" }], categoryId: "cat:1" }, { properties: [{ type: "fills" }] }];
  return { w, t, row: named(w, "Row"), was: json(list(t)) };
}

export const cases: Case[] = [{
  name: "annotate: waits for Apply with the box clear, shows the whole text, adds one and keeps the others; the export has it (#300)",
  async run() {
    const { w, t, was } = await file();
    const long = ASK + " " + "More words. ".repeat(40).trim();
    const { reply, card } = await carded(w, [note(t, long)]);
    ok(`[ANNOTATE] it waits, for this alone (${String(card.why)})`, json(list(t)) === was && card.why === "it adds 1 annotation that everyone with the file can read");
    ok(`[ANNOTATE] the card has the layer and all of the text (${linesOf(card).join(" | ")})`, json(linesOf(card)) === json(["Layer 'Total': new annotation “" + long + "”"]));
    await press(w, card, "apply");
    const r = await reply;
    ok(`[ANNOTATE] the designer's two are as they were, the new one is last and plain (${json(list(t))}; ${String(r.error)})`, r.ok && json(list(t).slice(0, 2)) === was && list(t).length === 3 && list(t)[2]?.label === long && list(t)[2]?.categoryId === undefined);
    ok(`[ANNOTATE] the reply counts them (${json(r.applied)})`, json(r.applied) === json([{ id: t.id, annotations: 3 }]));
    const out = await w.api.serializeRun(() => w.api.collectNode(String(t.id), { css: false }), { source: "bridge", label: "annotate" });
    ok(`[ANNOTATE] an export then has it beside them (${json(out.screen.nodes[0]?.annotations)})`, out.screen.nodes[0]?.annotations?.length === 3 && out.screen.nodes[0].annotations[2]?.label === long);
    const no = await carded(w, [note(t, "Another?")]);
    await press(w, no.card, "reject");
    ok("[ANNOTATE] rejected: nothing is added", (await no.reply).refused === "rejected" && list(t).length === 3);
  },
}, {
  name: "annotate: a text the layer has already is not added again, whoever made it; two on one layer both land (#300)",
  async run() {
    const { w, t, row } = await file();
    await applied(w, [note(t)]);
    const was = json(list(t));
    const dry = await impact(w, [note(t, ASK.replace(/\n/g, "  "))]);
    ok(`[ANNOTATE-AGAIN] the dry run says so, whatever its spaces (${json(dry.steps)})`, dry.steps.length === 1 && dry.steps[0]?.change === "it has this annotation already, so nothing changes");
    const { r, card } = await applied(w, [note(t)]);
    ok(`[ANNOTATE-AGAIN] so does the card (${linesOf(card).join(" | ")})`, linesOf(card)[0] === "Layer 'Total': annotation “" + ASK + "” — already there, so nothing changes");
    ok(`[ANNOTATE-AGAIN] …and why it waits (${String(card.why)})`, card.why === "it repeats 1 annotation its layer already has");
    ok(`[ANNOTATE-AGAIN] …and the reply; the list is the same (${json(r.applied)})`, r.ok && json(r.applied) === json([{ id: t.id, annotations: 3, unchanged: true }]) && json(list(t)) === was);
    const bold = await applied(w, [note(t, "Bold rule")]);
    ok("[ANNOTATE-AGAIN] one the designer wrote, in bold there, counts too", bold.r.applied[0]?.unchanged === true && json(list(t)) === was);
    const two = await applied(w, [note(row, "One?"), note(row, "Two?"), note(row, "One?")]);
    ok(`[ANNOTATE-AGAIN] in one batch: both, the repeat left out (${labels(row)}; ${json(two.r.applied)})`, labels(row) === "One? | Two?" && two.r.applied[2]?.unchanged === true && two.r.applied[1]?.annotations === 2);
    row.annotations = [];
    const twice = await applied(w, [note(row, "Which one?"), note(row, " Which  one? ")]);
    ok(`[ANNOTATE-AGAIN] the same words twice on one layer in one batch: counted as the one it adds (${String(twice.card.why)}; ${String(list(row).length)})`, twice.r.ok && twice.card.why === "it adds 1 annotation that everyone with the file can read" && list(row).length === 1);
  },
}, {
  name: "annotate: an empty or too long text, a kind without annotations and a missing layer are refused before anything changes (#300)",
  async run() {
    const { w, t, was } = await file();
    for (const [text, says] of [["", /`ops\[1\]\.text`: an annotation needs a text/], [" \n ", /an annotation needs a text/], ["x".repeat(MAX_ANNOTATION_CHARS + 1), /is 1001 characters; an annotation takes at most 1000/]] as const) {
      const r = await send(w, [note(t, "Fine?"), note(t, text)]);
      ok(`[ANNOTATE-NO] ${text.length} characters: refused whole, with no card (${String(r.error)})`, !r.ok && says.test(r.error ?? "") && json(list(t)) === was && cards(w).length === 0);
      ok("[ANNOTATE-NO] …and invalid in the dry run", says.test((writeOpPreview(note(t, text), 1).invalid ?? "")));
    }
    const notes = { annotations: [{ label: "x" }] }, points = /\.annotations: a read field .* cannot set yet — add one to the layer with an `annotate` op/;
    ok("[ANNOTATE-NO] inside a spec or a patch: refused, naming the op", points.test(checkTree({ name: "S", ...notes }).problems.join()) && points.test(checkPatch(notes).problems.join()));
    const section = w.figma.createSection;
    if (typeof section !== "function") throw new Error("fake: no figma.createSection");
    const area = section();
    area.name = "Area";
    const r = await send(w, [note(t, "Fine?"), note(area), { op: "annotate", nodeId: "0:1", text: "x" }, { op: "annotate", nodeId: "gone:1", text: "x" }]);
    const kind = /'Area' \([^)]+\) is a SECTION, which has no annotations in Figma; name a frame/;
    ok(`[ANNOTATE-NO] a section, a page and a missing layer, each by name (${String(r.error)})`, !r.ok && r.failedAt === 1 && kind.test(r.error ?? "") && /is a PAGE, which has no annotations/.test(r.error ?? "") && /no node with id 'gone:1'/.test(r.error ?? "") && json(list(t)) === was && cards(w).length === 0);
    area.locked = true;
    const dry = await impact(w, [note(area)]);
    ok(`[ANNOTATE-NO] …the dry run refuses the section in the same words, and names no lock (${json(dry)})`, kind.test(dry.steps[0]?.problem ?? "") && dry.locked === undefined);
  },
}, {
  name: "annotate: a failed batch takes back only its own; one the designer added or reworded meanwhile stays (#300)",
  async run() {
    const a = await file();
    const failed = await applied(a.w, [note(a.t), note(a.row), FAILS]);
    ok(`[ANNOTATE-BACK] a later op fails: both layers as they were (${String(failed.r.error)})`, !failed.r.ok && json(list(a.t)) === a.was && list(a.row).length === 0 && failed.r.applied.length === 0 && failed.r.restored?.length === 2 && !/keeps/.test(failed.r.error ?? ""));
    // The designer's own edit while a later op runs, which then fails: the batch is put back.
    const edits: Array<[string, (n: FakeNode) => void, string, RegExp | null]> = [
      ["added one", (n) => { byHand(n, "Mine"); }, "Mine", null],
      ["reworded it", (n) => { n.annotations = [{ label: "Reworded" }]; }, "Reworded", /'Row' \([^)]+\) keeps its annotation, changed since/],
      ["removed it", (n) => { n.annotations = []; }, "", null],
    ];
    for (const [what, edit, left, says] of edits) {
      const { w, t, row } = await file();
      let shown = "";
      w.hooks.onReactions = async () => { w.hooks.onReactions = undefined; shown = labels(row); edit(row); };
      const { r } = await applied(w, [note(row), { op: "setReactions", nodeId: String(t.id), reactions: [{ trigger: "on_click", actions: [{ type: "back" }] }] }, FAILS]);
      ok(`[ANNOTATE-BACK] they ${what} before the batch failed (${labels(row)}; ${String(r.error)})`, !r.ok && shown === ASK && labels(row) === left && (says ? says.test(r.error ?? "") && !(r.error ?? "").includes("Reworded") : !/keeps/.test(r.error ?? "")));
    }
    const b = await file();
    const { reply, card } = await carded(b.w, [note(b.row)]);
    byHand(b.row, "Mine");
    await press(b.w, card, "apply");
    ok(`[ANNOTATE-BACK] one they added while the card was up does not ask again: both stay (${labels(b.row)})`, (await reply).ok && labels(b.row) === "Mine | " + ASK && cards(b.w).length === 1);
  },
}, {
  name: "annotate: a batch with one offers no preview, alone or beside other ops, and the button pressed anyway puts nothing in the file (#300)",
  async run() {
    for (const more of [[], ["Row"]]) {
      const { w, t, row, was } = await file("COMPONENT");
      const { reply, card } = await carded(w, [note(t), ...more.map((n): WriteOp => ({ op: "patch", nodeId: String(named(w, n).id), set: { opacity: 0.5 } }))]);
      ok(`[ANNOTATE-PREVIEW] ${more.length ? "beside a patch" : "alone"}: none offered, and the card has all of the text (${linesOf(card).join(" | ")})`, card.previewable === false && linesOf(card).some((l) => l.includes(ASK)));
      await press(w, card, "preview");
      ok(`[ANNOTATE-PREVIEW] …pressed anyway: nothing is in the file (${labels(t)})`, json(list(t)) === was && row.opacity !== 0.5);
      await press(w, card, "apply");
      ok("[ANNOTATE-PREVIEW] …and Apply adds it", (await reply).ok && list(t).length === 3);
    }
  },
}, {
  name: "annotate: one already there keeps its form: a plain text that looks like markdown stays plain, a formatted one stays formatted (#300)",
  async run() {
    const plain = "**literal** and _this_";
    const read = (n: FakeNode): string => json(list(n).slice(0, 3).map((a) => [a.label, a.labelMarkdown, a.categoryId]));
    for (const fails of [false, true]) {
      const { w, row } = await file();
      row.annotations = [{ label: plain, categoryId: "cat:1" }, { labelMarkdown: "**Bold** rule" }, { labelMarkdown: "just words" }];
      const was = read(row), { r } = await applied(w, [note(row), ...(fails ? [FAILS] : [])]);
      ok(`[ANNOTATE-PLAIN] ${fails ? "taken back" : "one more"}: the others as they were (${json(list(row))}; ${String(r.error)})`, r.ok !== fails && read(row) === was && list(row).length === (fails ? 3 : 4));
    }
    // The agent's own, as plain as it was sent, with the next one after it.
    const { w, row } = await file();
    await applied(w, [note(row, plain)]);
    const { r } = await applied(w, [note(row, "Two?")]);
    ok(`[ANNOTATE-PLAIN] one the agent sent, and another after it (${labels(row)}; ${String(r.error)})`, r.ok && labels(row) === plain + " | Two?");
  },
}, {
  name: "annotate: 'Allow edits' turned off while an op before it runs: nothing is added (#300)",
  async run() {
    const { w, t, row, was } = await file();
    w.hooks.onReactions = async () => { await w.send({ type: "set-allow-edits", on: false }); };
    const { r } = await applied(w, [{ op: "setReactions", nodeId: String(row.id), reactions: [{ trigger: "on_click", actions: [{ type: "back" }] }] }, note(t)]);
    ok(`[ANNOTATE-EDITS] stopped (${String(r.error)})`, !r.ok && r.refused === "edits-off" && json(list(t)) === was);
  },
}, {
  name: "annotate: Figma's refusal is said, and a list it would not take back as it was fails and goes back (#300)",
  async run() {
    for (const how of ["refuses", "drops a category"]) {
      const { w, t, was } = await file();
      const raw = w.raw(t), own = Object.getOwnPropertyDescriptor(raw, "annotations");
      let on = true;
      Object.defineProperty(raw, "annotations", { configurable: true, enumerable: true, get: () => own?.get?.call(raw) as unknown, set: (v: unknown) => {
        if (on && how === "refuses") throw new Error("in Figma: not now");
        const given = on && Array.isArray(v) ? (v as Array<Record<string, unknown>>).map(({ categoryId: _, ...a }) => a) : v;
        on = false;
        own?.set?.call(raw, given);
      } });
      const { r } = await applied(w, [note(t)]);
      if (how === "refuses") ok(`[ANNOTATE-FIGMA] refused (${String(r.error)})`, !r.ok && /Figma refused the annotation on 'Total' .*not now/.test(r.error ?? "") && json(list(t)) === was && r.applied.length === 0);
      else ok(`[ANNOTATE-FIGMA] an old one came back other: the op fails, and the list is as it was (${String(r.error)}; ${json(list(t))})`, !r.ok && /did not take back the annotations 'Total' .* so none is added$/.test(r.error ?? "") && json(list(t)) === was);
    }
  },
}, {
  name: "annotate: a locked layer and one in a main component are named on the card and in the dry run (#300)",
  async run() {
    const l = await file();
    l.t.locked = true;
    const dry = await impact(l.w, [note(l.t)]);
    const { r, card } = await applied(l.w, [note(l.t)]);
    ok(`[ANNOTATE-LOCK] locked: named first, and why it waits (${linesOf(card).join(" | ")}; ${String(card.why)})`, r.ok && linesOf(card)[0] === "Changes 1 locked layer: 'Total'" && /it changes 1 locked layer; it adds 1 annotation /.test(String(card.why)) && dry.locked?.count === 1);
    const again = await impact(l.w, [note(l.t)]), twice = await applied(l.w, [note(l.t)]);
    ok(`[ANNOTATE-LOCK] …a repeat changes no locked layer, in both (${linesOf(twice.card).join(" | ")}; ${json([again, twice.r])})`, again.locked === undefined && linesOf(twice.card).length === 1 && twice.r.applied[0]?.unchanged === true);
    const up = await carded(l.w, [note(l.row)]);
    l.row.locked = true;
    await press(l.w, up.card, "apply");
    ok("[ANNOTATE-LOCK] locked while the card is up: shown anew, nothing added", list(l.row).length === 0 && linesOf(cards(l.w).at(-1))[0] === "Changes 1 locked layer: 'Row'");
    await press(l.w, up.card, "reject");
    await up.reply;
    const c = await file("COMPONENT");
    const main = named(c.w, "S");
    for (let i = 0; i < 2; i++) (main.createInstance as () => FakeNode)();
    const count = await impact(c.w, [note(c.row)]);
    const m = await applied(c.w, [note(c.row)]);
    ok(`[ANNOTATE-MAIN] in a main component: its instances follow (${linesOf(m.card).join(" | ")}; ${json(count.steps)})`, m.r.ok && labels(c.row) === ASK && linesOf(m.card)[0] === "Main component 'S', layer 'Row': new annotation “" + ASK + "” — 2 layers follow" && count.steps[0]?.affects?.instances === 2);
  },
}];

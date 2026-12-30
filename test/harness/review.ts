// The designer's review of a write (figma-plugin/src/review.ts, docs/write-plane-spec.md decision 18): when a write
// waits (the box, on by default; a source edit or more than 25 layers since the last approval even with it clear), the
// card it waits on (plain lines, Show me, a preview on the canvas with Keep / Put back), and the ticket the agent waits
// with (pending after the hold, asked again, withdrawn, expired when the agent stops asking). Every way a card ends
// without an Apply refuses the batch with nothing changed.
import { EDITS_OFF_MESSAGE, rejectedMessage, reviewLines, REVIEW_REASON_MAX, unreviewedMessage, type WriteOp, type WritePending, type WriteReply, type WriteResult } from "../../bridge/src/commands.ts";
import { lineText } from "../../bridge/src/review-card.ts";
import { REVIEW_CARD_MAX_MS, REVIEW_IDLE_MS } from "../../bridge/src/timeouts.ts";
import { ok } from "../assert.ts";
import { fakeClock } from "../fake-clock.ts";
import { clockRealm, clockTimers, textRuns, type FakeNode, type PostedMessage, type Scene } from "../fake-figma.ts";
import { passUntil, type Case } from "./helpers.ts";
import { world } from "./scene.ts";
import { treeWorld } from "./writes.ts";

const textNode = (id: string, name: string, characters: string): FakeNode =>
  textRuns({ id, type: "TEXT", name, visible: true, characters, fontName: { family: "Inter", style: "Regular" }, getRangeAllFontNames: () => Object.freeze([{ family: "Inter", style: "Regular" }]) });

/** A writable file, reviewed for real (nobody answers a card unless the case does): one text node ("t:1", "old"); 30
 *  more ("n:1"…"n:30") for counts; a main component "Row" (c:1) holding a layer (c:2) with 2 instances. Frames the
 *  plugin creates are listed in `created`. */
function reviewWorld(extra: Scene = {}) {
  const created: FakeNode[] = [];
  const label = textNode("t:1", "Label", "old");
  const many: Record<string, FakeNode> = {};
  for (let i = 1; i <= 30; i++) many["n:" + i] = textNode("n:" + i, "Row " + i, "a");
  const inst = (id: string): FakeNode => ({ id, type: "INSTANCE", name: "Row", visible: true });
  const row: FakeNode = { id: "c:1", type: "COMPONENT", name: "Row", visible: true, remote: false, children: [], getInstancesAsync: async () => [inst("i:1"), inst("i:2")] };
  const divider: FakeNode = { id: "c:2", type: "RECTANGLE", name: "Divider", visible: true, parent: row, fills: [], opacity: 1, boundVariables: {} };
  row.children = [divider];
  const w = world({ nodes: { "t:1": label, "c:1": row, "c:2": divider, ...many }, reviewer: "real", ...extra }, {
    createFrame: () => {
      const n: FakeNode = { id: "new:" + (created.length + 1), type: "FRAME", name: "", fills: [], resize() {}, appendChild() {} };
      n.remove = () => { const i = created.indexOf(n); if (i >= 0) created.splice(i, 1); };
      created.push(n);
      return n;
    },
    loadFontAsync: async () => {},
  });
  w.figma.currentPage.appendChild = () => {};
  w.figma.currentPage.loadAsync = async () => {};
  w.figma.viewport = { scrollAndZoomIntoView: () => {} };
  // The layers sit on the current page, so Show me finds the page they are on.
  const page = w.figma.currentPage;
  page.type = "PAGE";
  page.id = "0:1";
  for (const n of [label, row, ...Object.values(many)]) n.parent = page;
  return { ...w, created, label, many, divider };
}
type ReviewWorld = ReturnType<typeof reviewWorld>;

const BATCH: WriteOp[] = [{ op: "createFrame", name: "Card", fill: "#ff0000" }, { op: "setText", nodeId: "t:1", text: "new" }];
const TEN = (from: number): WriteOp[] => Array.from({ length: 10 }, (_, i) => ({ op: "setText", nodeId: "n:" + (from + i), text: "b" }));

/** Let the plugin's pending promises run until `until` holds (or give up). */
async function tick(until: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
}
const lastOf = (w: ReviewWorld, type: string): PostedMessage | undefined => [...w.posted].reverse().find((m) => m.type === type);
const isPending = (r: WriteReply | undefined): r is WritePending => !!r && (r as { pending?: unknown }).pending === true;
const asResult = (r: WriteReply | undefined): WriteResult | undefined => (r && !isPending(r) ? r : undefined);

/** What a bridge command needs of a world (a review world's, or a tree world's). */
type Sender = Pick<ReviewWorld, "send" | "posted">;
/** Send one bridge command; the reply (or the error) once the plugin answers it. */
function bridge(w: Sender, id: string, cmd: string, args: unknown): Promise<{ ok: boolean; result?: WriteReply; error?: string }> {
  return w.send({ type: "bridge", id, cmd, args }).then((posted) => {
    const r = posted.find((m) => m.type === "bridge-result" && m.id === id);
    return { ok: r?.ok === true, ...(r?.result !== undefined ? { result: r.result as WriteReply } : {}), ...(r?.error !== undefined ? { error: r.error } : {}) };
  });
}

/** Send a bridge `write` and wait until its review card is up (or it already answered). */
async function writeAwaitingReview(w: ReviewWorld, id: string, ops: WriteOp[] = BATCH, holdMs?: number) {
  const from = w.posted.length;
  const reply = bridge(w, id, "write", { ops, ...(holdMs !== undefined ? { holdMs } : {}) }).then((r) => r.result);
  await tick(() => w.posted.slice(from).some((m) => m.type === "review" || (m.type === "bridge-result" && m.id === id)));
  const card = w.posted.slice(from).find((m) => m.type === "review");
  return { reply, card };
}
const answer = (w: ReviewWorld, card: PostedMessage | undefined, action: string, reason?: string) =>
  w.send({ type: "review-answer", id: String(card?.id), action, ...(reason !== undefined ? { reason } : {}) });

const untouched = (w: ReviewWorld): boolean => w.created.length === 0 && w.label.characters === "old";
const rec = (x: unknown): Record<string, unknown> => (typeof x === "object" && x !== null ? { ...x } : {});
const whoami = async (w: Sender): Promise<Record<string, unknown>> => rec((await bridge(w, "who" + w.posted.length, "whoami", {})).result);
/** figma_status's ping: the plugin's lastFigmaWrite (commands.ts LastFigmaWrite), read field by field. */
const lastWrite = async (w: ReviewWorld): Promise<Record<string, unknown> | undefined> => {
  const lw = rec((await bridge(w, "ping" + w.posted.length, "ping", {})).result).lastFigmaWrite;
  return lw === undefined ? undefined : rec(lw);
};

export const cases: Case[] = [{
  name: "Review each change first (review.ts): ON by default — a write waits on a plain card, and Apply lands it",
  async run() {
    const w = reviewWorld();
    const asked = await w.send({ type: "get-review-writes" });
    ok("[REVIEW] default is ON: the window is told on:true, nothing saved", asked[0]?.type === "review-writes" && asked[0]?.on === true && !w.storage.has("reviewWrites"));
    const who = await whoami(w);
    ok("[REVIEW] whoami reports reviewWrites:true and no layers counted yet", who.reviewWrites === true && who.reviewLayers === 0 && who.reviewWaiting === undefined);
    await w.allowEdits();
    const commitsBefore = w.undo.commits;
    const { reply, card } = await writeAwaitingReview(w, "w1");
    ok("[REVIEW] the write waits: a card is up and the file is untouched", card !== undefined && untouched(w));
    ok("[REVIEW] the card says why it waited, in the designer's words", card?.why === "'Review each change first' is on");
    const lines = (card?.lines ?? []).map((l) => lineText({ ...l, ops: [] }));
    ok(`[REVIEW] the card's lines are plain words, no node ids (got ${JSON.stringify(lines)})`,
      lines[0] === "New frame 'Card', fill #ff0000 — on the current page" && lines[1] === "Text 'Label': text “old” → “new”" && !lines.some((l) => /\d+:\d+/.test(l)));
    ok("[REVIEW] …the dry run's sentences are its Details", JSON.stringify(card?.details) === JSON.stringify(reviewLines(BATCH)));
    ok("[REVIEW] …its Show me: the layer a line changes", card?.lines?.[1]?.show?.n === 1 && card.lines[0]?.show === undefined);
    ok("[REVIEW] …a small batch offers no preview, and Figma's toast says a write waits", card?.previewable === false && w.notified.some((t) => /wants to change this file/.test(t)));
    ok("[REVIEW] whoami names the waiting ticket", (await whoami(w)).reviewWaiting === card?.id);
    const shown = await w.send({ type: "review-show", id: String(card?.id), index: 1 });
    const shownText = String(shown.find((m) => m.type === "review-shown")?.text);
    ok(`[REVIEW] Show me selects the layer (no undo step) and says so (got ${JSON.stringify(shownText)}, ${w.figma.currentPage.selection.length} selected, ${w.undo.commits - commitsBefore} commits)`,
      /Showing 1 layer/.test(shownText) && w.figma.currentPage.selection.length === 1 && w.undo.commits === commitsBefore + 2);
    await answer(w, { type: "review", id: "rv-nope" }, "apply");
    ok("[REVIEW] an answer naming another card changes nothing", untouched(w));
    await answer(w, card, "apply");
    const r = asResult(await reply);
    ok("[REVIEW] Apply: the batch lands whole", r?.ok === true && r.applied.length === 2 && w.created.length === 1 && w.label.characters === "new");
    ok("[REVIEW] …the card is taken down as approved", lastOf(w, "review-end")?.end === "approved" && lastOf(w, "review-end")?.id === card?.id);
    ok("[REVIEW] …and it is still its own undo step (committed before and after)", w.undo.commits - commitsBefore >= 4);
    await answer(w, card, "reject");
    ok("[REVIEW] a late second answer changes nothing", w.created.length === 1);
  },
}, {
  name: "Review each change first: cleared, a small write applies at once; a source edit and a 26th layer still wait",
  async run() {
    const w = reviewWorld();
    await w.allowEdits();
    const set = await w.send({ type: "set-review-writes", on: false });
    ok("[REVIEW] clearing it is echoed and saved", set[0]?.on === false && w.storage.get("reviewWrites") === false);
    const { reply, card } = await writeAwaitingReview(w, "s1");
    ok("[REVIEW] cleared: a small write applies at once, no card", card === undefined && asResult(await reply)?.ok === true && w.label.characters === "new");
    ok("[REVIEW] …and the existing layer it changed is counted (the frame it made is not)", (await whoami(w)).reviewLayers === 1);
    // A patch of a layer inside a main component carries to its instances: it waits whatever the box says.
    const src = await writeAwaitingReview(w, "s2", [{ op: "patch", nodeId: "c:2", set: { opacity: 0.5 } }]);
    const srcLine = src.card?.lines?.[0];
    ok(`[REVIEW] a source edit waits with the box clear, saying other layers follow (${String(src.card?.why)})`,
      src.card !== undefined && /other layers follow/.test(String(src.card.why)) && srcLine !== undefined && lineText({ ...srcLine, ops: [] }) === "Main component 'Row', layer 'Divider': opacity 100% → 50% — 2 layers follow");
    ok("[REVIEW] …and offers a preview on the canvas", src.card?.previewable === true);
    await answer(w, src.card, "reject");
    await src.reply;
    // The layers changed since the last approval add up, this session's own left out.
    w.label.characters = "old";
    const own = await writeAwaitingReview(w, "s3", [{ op: "createFrame", name: "Mine" }]);
    const mineId = asResult(await own.reply)?.applied[0]?.id;
    for (let i = 0; i < 30; i++) await w.api.applyWrites([{ op: "setFill", nodeId: String(mineId), color: "#00ff00" }]);
    ok("[REVIEW] a layer this session created is never counted, however often it changes", (await whoami(w)).reviewLayers === 1 && !w.posted.some((m) => m.type === "review" && m.id !== src.card?.id));
    const first = await writeAwaitingReview(w, "s4", TEN(1));
    const second = await writeAwaitingReview(w, "s5", TEN(11));
    ok("[REVIEW] 20 more existing layers in two batches: no card, and the count is 21", first.card === undefined && second.card === undefined && (await whoami(w)).reviewLayers === 21);
    const third = await writeAwaitingReview(w, "s6", TEN(21));
    ok(`[REVIEW] the batch that takes it over 25 waits, saying so (${String(third.card?.why)})`, /31 existing layers would have changed since your last approval \(over 25\)/.test(String(third.card?.why)));
    await answer(w, third.card, "apply");
    ok("[REVIEW] …approved, it lands, and the count starts again", asResult(await third.reply)?.ok === true && (await whoami(w)).reviewLayers === 0);
  },
}, {
  name: "Review each change first, cleared: a legacy setFill / setText of a main component's layer, or a frame made in one, waits as the same patch does",
  async run() {
    const w = reviewWorld();
    await w.allowEdits();
    await w.send({ type: "set-review-writes", on: false });
    const fill = await writeAwaitingReview(w, "l1", [{ op: "setFill", nodeId: "c:2", color: "#00ff00" }]);
    const fillLine = fill.card?.lines?.[0];
    ok(`[REVIEW] a setFill of a layer in a main component waits with the box clear, as a patch of it does (${String(fill.card?.why)})`,
      fill.card !== undefined && /other layers follow/.test(String(fill.card.why)) && w.divider.fills !== undefined && (w.divider.fills as unknown[]).length === 0);
    ok(`[REVIEW] …its line names the component and what follows (${fillLine ? lineText({ ...fillLine, ops: [] }) : "none"})`,
      fillLine !== undefined && lineText({ ...fillLine, ops: [] }) === "Main component 'Row', layer 'Divider': fill none → #00ff00 — 2 layers follow");
    await answer(w, fill.card, "reject");
    await fill.reply;
    const inside = textNode("c:3", "Caption", "x");
    const row = w.scene.nodes["c:1"];
    if (row) { inside.parent = row; row.children = [...(row.children ?? []), inside]; w.scene.nodes["c:3"] = inside; }
    const text = await writeAwaitingReview(w, "l2", [{ op: "setText", nodeId: "c:3", text: "y" }]);
    ok(`[REVIEW] a setText of a text in a main component waits too (${String(text.card?.why)})`, text.card !== undefined && /other layers follow/.test(String(text.card.why)) && inside.characters === "x");
    await answer(w, text.card, "reject");
    await text.reply;
    const made = await writeAwaitingReview(w, "l3", [{ op: "createFrame", name: "Extra", parentId: "c:1" }]);
    const madeLine = made.card?.lines?.[0];
    ok(`[REVIEW] a frame made inside a main component waits: its instances gain a layer (${madeLine ? lineText({ ...madeLine, ops: [] }) : "none"})`,
      made.card !== undefined && /other layers follow/.test(String(made.card.why)) && w.created.length === 0 && madeLine !== undefined && / \(main component 'Row'; 2 layers follow\)$/.test(lineText({ ...madeLine, ops: [] })));
    await answer(w, made.card, "reject");
    await made.reply;
    const plain = await writeAwaitingReview(w, "l4", [{ op: "setText", nodeId: "t:1", text: "new" }]);
    ok("[REVIEW] …an ordinary layer's setText still applies at once", plain.card === undefined && asResult(await plain.reply)?.ok === true && w.label.characters === "new");
  },
}, {
  name: "Review: the hold is measured from when the write arrived, not from when its run resolved it (the client's call has a limit)",
  async run() {
    // On a fake clock (the plugin's timers and its Date): the times below are the clock's, whatever the machine's load.
    const clock = fakeClock();
    const w = reviewWorld({ timers: clockRealm(clock) });
    await w.allowEdits();
    // The write's own run is slow (a node lookup that takes 300 ms): its hold of 200 ms is spent by then.
    const lookup = w.figma.getNodeByIdAsync;
    w.figma.getNodeByIdAsync = async (id: string) => { await new Promise<void>((r) => { clock.after(300, r); }); return lookup(id); };
    let r: Awaited<ReturnType<typeof bridge>> | undefined;
    void bridge(w, "slow", "write", { ops: [{ op: "setText", nodeId: "t:1", text: "new" }], holdMs: 200 }).then((x) => { r = x; });
    const took = await passUntil(clock, () => r !== undefined, 2000, 10);
    ok(`[HOLD] answered pending when the hold from its arrival ran out, not a hold after the run (${String(took)} ms)`, isPending(r?.result) && took !== null && took >= 300 && took < 450);
    const card = [...w.posted].reverse().find((m) => m.type === "review");
    await answer(w, card, "reject");
  },
}, {
  name: "Review: Preview on canvas — Keep keeps it as an applied write; Put back restores it and the card waits again",
  async run() {
    const w = reviewWorld();
    await w.allowEdits();
    await w.send({ type: "set-review-writes", on: false });
    const ops: WriteOp[] = Array.from({ length: 26 }, (_, i) => ({ op: "setText", nodeId: i < 25 ? "n:" + (i + 1) : "t:1", text: "new" }));
    const changedNow = (): number => Object.values(w.many).filter((n) => n.characters === "new").length + (w.label.characters === "new" ? 1 : 0);
    const { reply, card } = await writeAwaitingReview(w, "p1", ops);
    ok("[PREVIEW] a batch over the limit by itself offers a preview, grouped as one line", card?.previewable === true && card.lines?.length === 1 && /^26 texts: text/.test(lineText({ ...(card.lines[0] ?? { head: "", rows: [] }), ops: [] })));
    const commits = w.undo.commits;
    // Preview, then Put back sent right away (before the preview has landed): both are done, in order — one click each.
    await answer(w, card, "preview");
    await answer(w, card, "put-back");
    await tick(() => w.posted.some((m) => m.type === "review-state" && m.state === "waiting" && m.id === card?.id));
    const states = w.posted.filter((m) => m.type === "review-state" && m.id === card?.id).map((m) => m.state);
    ok(`[PREVIEW] Put back clicked while the preview landed still puts it back (states ${states.join(" → ")})`,
      states.includes("previewing") && states[states.length - 1] === "waiting" && changedNow() === 0);
    ok("[PREVIEW] …the preview and its put-back are two undo entries of their own", w.undo.commits - commits >= 4);
    await answer(w, card, "preview");
    await tick(() => lastOf(w, "review-state")?.state === "previewing");
    ok("[PREVIEW] previewing: the batch is in the file, the card says everyone sees it, and the layers are selected",
      changedNow() === 26 && /everyone in this file can see it/.test(String(lastOf(w, "review-state")?.note)) && w.figma.currentPage.selection.length > 0);
    await answer(w, card, "keep");
    const r = asResult(await reply);
    ok("[PREVIEW] Keep: the normal success reply, the batch stays, the card ends as kept", r?.ok === true && r.applied.length === 26 && changedNow() === 26 && lastOf(w, "review-end")?.end === "kept");
    ok("[PREVIEW] …and the count starts again", (await whoami(w)).reviewLayers === 0);
    // A card withdrawn while previewing puts the preview back first.
    for (const n of Object.values(w.many)) n.characters = "a";
    w.label.characters = "old";
    const again = await writeAwaitingReview(w, "p2", ops, 0);
    const pend = await again.reply;
    await answer(w, again.card, "preview");
    await tick(() => lastOf(w, "review-state")?.state === "previewing");
    const cancelled = asResult((await bridge(w, "p2c", "writeTicket", { ticket: isPending(pend) ? pend.ticket : "", cancel: true })).result);
    ok("[PREVIEW] withdrawn while previewing: put back, refused unreviewed, saying the preview was put back",
      cancelled?.refused === "unreviewed" && /it was put back/.test(cancelled.error ?? "") && changedNow() === 0 && lastOf(w, "review-end")?.end === "withdrawn");
    // A batch with a delete or a keyed re-send is never offered a preview (neither can be put back): review-policy.test.ts.
  },
}, {
  name: "Review: Put back keeps a section side the designer resized while the preview was up, and tells the designer too",
  async run() {
    // The preview grows section 'Payments' (600×600) to 660×860; the designer drags its width to 900; then Put back (or
    // Reject, which puts the preview back first). The review ends (the put-back counts it a problem), and the window and
    // Figma's toast say which side was kept, at what size — as the agent's reply does.
    const previewed = async (finish: "put-back" | "reject") => {
      const w = await treeWorld({ flows: true, extra: { reviewer: "real" } });
      w.figma.viewport = { scrollAndZoomIntoView: () => {} };
      const s = w.flows?.payments;
      const ops: WriteOp[] = [
        { op: "createTree", page: "Flows", section: "Payments", tree: { name: "Preview", x: 80, y: 80, box: { w: 500, h: 700 } } },
        { op: "patchWhere", where: { name: "Welcome" }, scope: ["Flows"], set: { name: "Temporary name" } },
      ];
      const from = w.posted.length;
      const reply = bridge(w, "pk", "write", { ops }).then((r) => r.result);
      await tick(() => w.posted.slice(from).some((m) => m.type === "review"));
      const card = w.posted.slice(from).find((m) => m.type === "review");
      await w.send({ type: "review-answer", id: String(card?.id), action: "preview" });
      await tick(() => w.posted.some((m) => m.type === "review-state" && m.state === "previewing"));
      if (s) s.width = 900;
      const at = w.posted.length, toasts = w.notified.length;
      await w.send({ type: "review-answer", id: String(card?.id), action: finish });
      const r = asResult(await reply);
      return { r, s, card, after: w.posted.slice(at), toasts: w.notified.slice(toasts) };
    };
    for (const finish of ["put-back", "reject"] as const) {
      const p = await previewed(finish);
      const said = /put the preview back.*section 'Payments' \(6:2\).*keeps its width, 900/;
      const writes = p.after.find((m) => m.type === "writes");
      ok(`[PREVIEW-KEPT] ${finish}: the card is ready to preview, and the section keeps the width the designer gave it, 900 (${p.s ? p.s.width + "×" + p.s.height : "none"})`,
        p.card?.previewable === true && p.s?.width === 900 && p.s.height === 600);
      ok(`[PREVIEW-KEPT] ${finish}: the review ends, and the agent's reply names the side kept (${p.r?.error})`,
        p.after.some((m) => m.type === "review-end" && m.end === (finish === "put-back" ? "failed" : "rejected")) && p.r?.ok === false && /keeps its width, 900/.test(p.r.error ?? ""));
      ok(`[PREVIEW-KEPT] ${finish}: the window's status line says which section side was kept, at what size (${String(writes?.text)})`,
        writes !== undefined && writes.ok === false && said.test(String(writes.text)));
      ok(`[PREVIEW-KEPT] ${finish}: …and so does Figma's toast (${JSON.stringify(p.toasts)})`, p.toasts.length === 1 && said.test(p.toasts[0] ?? ""));
    }
  },
}, {
  name: "Review: a preview whose frame the designer deleted, its section growth left once 'Allow edits' went off, is said put back in part everywhere",
  async run() {
    // The preview grows section 'Payments' (600×600) to 1060×1010 and restyles a text layer. Put back (or Reject) sets the
    // text style back first; at that await the designer deletes the preview's frame and the text, then unticks "Allow
    // edits": the plugin changes nothing more, so the growth stays. Nothing of the frame is in the file, but the section
    // is not as it was: the review ends as a put-back that could not all go back, and the window, Figma's toast and the
    // agent's reply all say the section keeps that size — none says nothing changed.
    const previewed = async (finish: "put-back" | "reject") => {
      const w = await treeWorld({ flows: true, kit: true, extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
      w.figma.viewport = { scrollAndZoomIntoView: () => {} };
      const seed = await w.api.applyWrites([{ op: "createTree", tree: { children: [{ name: "Styled text", handle: "text", text: "Hi", styles: { text: "Body" } }] } }]);
      const text = w.scene.nodes[String(seed.applied[0]?.handles?.text)];
      const s = w.flows?.payments;
      const ops: WriteOp[] = [
        { op: "createTree", page: "Flows", section: "Payments", tree: { name: "Grower", x: 80, y: 80, box: { w: 900, h: 850 } } },
        { op: "patchWhere", scope: "file", where: { name: "Styled text" }, set: { styles: { text: "Heading/H1" } } },
      ];
      const from = w.posted.length;
      const reply = bridge(w, "pg", "write", { ops }).then((r) => r.result);
      await tick(() => w.posted.slice(from).some((m) => m.type === "review"));
      const card = w.posted.slice(from).find((m) => m.type === "review");
      await w.send({ type: "review-answer", id: String(card?.id), action: "preview" });
      await tick(() => w.posted.some((m) => m.type === "review-state" && m.state === "previewing"));
      const grown = s ? s.width + "×" + s.height : "none";
      const grower = w.made.find((n) => n.name === "Grower" && !n.removed);
      if (text && grower) {
        const set = text.setTextStyleIdAsync as (id: string) => Promise<void>;
        text.setTextStyleIdAsync = async (id: string) => {
          (grower.remove as () => void)();
          (text.remove as () => void)();
          await w.allowEdits(false);
          await set(id);
        };
      }
      const at = w.posted.length, toasts = w.notified.length;
      await w.send({ type: "review-answer", id: String(card?.id), action: finish });
      const r = asResult(await reply);
      return { r, s, grown, card, after: w.posted.slice(at), toasts: w.notified.slice(toasts) };
    };
    for (const finish of ["put-back", "reject"] as const) {
      const p = await previewed(finish);
      const said = /section 'Payments' \(6:2\) it grew to 1060×1010 keeps that size/;
      const writes = p.after.find((m) => m.type === "writes");
      ok(`[PREVIEW-GONE-GREW] ${finish}: the preview grew the section, and it stays that size (${p.grown} -> ${p.s ? p.s.width + "×" + p.s.height : "none"})`,
        p.card?.previewable === true && p.grown === "1060×1010" && p.s?.width === 1060 && p.s.height === 1010);
      ok(`[PREVIEW-GONE-GREW] ${finish}: the agent's reply says the preview could not all be put back and the growth stays, never that nothing changed (${p.r?.error})`,
        p.r?.ok === false && /could not all be put back/.test(p.r.error ?? "") && said.test(p.r.error ?? "") && !/Nothing (in the file )?(was )?changed/i.test(p.r.error ?? ""));
      ok(`[PREVIEW-GONE-GREW] ${finish}: the window's status line says the growth stays, never that nothing changed (${String(writes?.text)})`,
        writes !== undefined && writes.ok === false && said.test(String(writes.text)) && !/nothing changed/i.test(String(writes.text)));
      ok(`[PREVIEW-GONE-GREW] ${finish}: …and so does Figma's toast (${JSON.stringify(p.toasts)})`,
        p.toasts.length === 1 && said.test(p.toasts[0] ?? "") && !/nothing changed/i.test(p.toasts[0] ?? ""));
    }
  },
}, {
  name: "Review: the ticket — pending after the hold, asked again, a repeat answers at once, unknown is refused",
  async run() {
    const clock = fakeClock();
    const w = reviewWorld({ timers: clockTimers(clock) });
    await w.allowEdits();
    const { reply, card } = await writeAwaitingReview(w, "t1", BATCH, 1000);
    clock.advance(1000);
    const first = await reply;
    ok("[TICKET] after the hold the plugin answers pending with its ticket, why it waits, and what to do; the card stays up",
      isPending(first) && first.ticket === card?.id && first.why === "'Review each change first' is on" && /Call figma_write \{ticket: 'rv-/.test(first.note) && /do not re-send the ops/.test(first.note)
      && /tell the user/.test(first.note) && lastOf(w, "review-end") === undefined && untouched(w));
    const ticket = isPending(first) ? first.ticket : "";
    const second = await writeAwaitingReview(w, "t2", [{ op: "createFrame", name: "Other" }], 1000);
    const refused = asResult(await second.reply);
    ok("[TICKET] a second batch while one waits is refused at once, naming the waiting ticket, with no second card",
      second.card === undefined && refused?.refused === "waiting" && (refused.error ?? "").includes(ticket) && untouched(w));
    const poll = bridge(w, "t3", "writeTicket", { ticket, holdMs: 1000 });
    clock.advance(1000);
    ok("[TICKET] asked again: pending again after the hold", isPending((await poll).result));
    const poll2 = bridge(w, "t4", "writeTicket", { ticket, holdMs: 60000 });
    await tick(() => false);
    await answer(w, card, "apply");
    const done = asResult((await poll2).result);
    ok("[TICKET] the designer answers during a poll: the poll gets the result", done?.ok === true && done.applied.length === 2 && w.label.characters === "new");
    const repeat = asResult((await bridge(w, "t5", "writeTicket", { ticket, holdMs: 1000 })).result);
    ok("[TICKET] a repeat answers at once with the same outcome", JSON.stringify(repeat) === JSON.stringify(done));
    const unknown = await bridge(w, "t6", "writeTicket", { ticket: "rv-404-x", holdMs: 1000 });
    ok("[TICKET] an unknown ticket is refused, saying nothing waits under it", !unknown.ok && /No write is waiting under ticket 'rv-404-x'/.test(unknown.error ?? ""));
    const lw = await lastWrite(w);
    ok("[TICKET] figma_status's ping reports the last outcome", lw?.ticket === ticket && lw.outcome === "applied" && lw.unseen === undefined);
  },
}, {
  name: "Review: the agent stops asking — the card is withdrawn; answered after it stopped, figma_status still says so",
  async run() {
    const clock = fakeClock();
    const w = reviewWorld({ timers: clockTimers(clock) });
    await w.allowEdits();
    const a = await writeAwaitingReview(w, "e1", BATCH, 0);
    clock.advance(0);
    const pend = await a.reply;
    const ticket = isPending(pend) ? pend.ticket : "";
    clock.advance(REVIEW_IDLE_MS - 1);
    await tick(() => false);
    ok("[EXPIRE] not before no poll has come for the idle time", lastOf(w, "review-end") === undefined);
    clock.advance(1);
    await tick(() => lastOf(w, "review-end") !== undefined);
    ok("[EXPIRE] then the card ends 'expired' (the window says the agent stopped waiting), nothing applied",
      lastOf(w, "review-end")?.end === "expired" && untouched(w) && clock.armed() === 0);
    const late = asResult((await bridge(w, "e2", "writeTicket", { ticket })).result);
    ok("[EXPIRE] a late poll gets a rejection that clearly says nothing changed", late?.refused === "unreviewed" && late.unreviewed === "expired" && late.error === unreviewedMessage("expired", REVIEW_IDLE_MS) && /Nothing in the file was changed/.test(late.error));
    // The designer answers after the agent's last pending answer (within the idle time): only figma_status sees it.
    const b = await writeAwaitingReview(w, "e3", BATCH, 0);
    clock.advance(0);
    const pendB = await b.reply;
    await answer(w, b.card, "apply");
    await tick(() => lastOf(w, "writes")?.ok === true);
    const lw = await lastWrite(w);
    ok("[EXPIRE] answered after the agent stopped asking: figma_status reports it applied, unseen", lw?.outcome === "applied" && lw.unseen === true && lw.ticket === (isPending(pendB) ? pendB.ticket : "?"));
    await bridge(w, "e4", "writeTicket", { ticket: isPending(pendB) ? pendB.ticket : "" });
    ok("[EXPIRE] …until its ticket is asked again", (await lastWrite(w))?.unseen === undefined);
    // A card nobody polls (a direct caller) still ends after the overall cap.
    w.label.characters = "old";
    w.created.splice(0);
    const direct = w.api.applyWrites(BATCH);
    await tick(() => w.posted.filter((m) => m.type === "review").length === 3);
    clock.advance(REVIEW_CARD_MAX_MS);
    const capped = await direct;
    ok("[EXPIRE] after 15 min in all the card ends timed out, nothing applied", capped.refused === "unreviewed" && capped.unreviewed === "timed-out" && capped.error === unreviewedMessage("timed-out", REVIEW_CARD_MAX_MS) && untouched(w) && clock.armed() === 0);
  },
}, {
  name: "Review: withdrawn by the agent (figma_write {ticket, cancel}); Reject passes the reason; Allow edits off ends it",
  async run() {
    const w = reviewWorld();
    await w.allowEdits();
    const a = await writeAwaitingReview(w, "c1", BATCH, 0);
    const pend = await a.reply;
    const res = asResult((await bridge(w, "c2", "writeTicket", { ticket: isPending(pend) ? pend.ticket : "", cancel: true })).result);
    ok("[CANCEL] withdrawn: refused unreviewed, card down, file untouched", res?.refused === "unreviewed" && res.unreviewed === "withdrawn" && res.error === unreviewedMessage("withdrawn", 0) && lastOf(w, "review-end")?.end === "withdrawn" && untouched(w));
    await answer(w, a.card, "apply");
    ok("[CANCEL] …an Apply on the withdrawn card changes nothing", untouched(w));

    const b = await writeAwaitingReview(w, "c3");
    await answer(w, b.card, "reject", "  Use the brand red token, not a raw hex.  ");
    const rb = asResult(await b.reply);
    ok("[REJECT] Reject: refused 'rejected', the reason (trimmed) in `reason` and quoted in the error, file untouched",
      rb?.refused === "rejected" && rb.reason === "Use the brand red token, not a raw hex." && rb.error === rejectedMessage("Use the brand red token, not a raw hex.") && untouched(w));
    ok("[REJECT] …and the refusal is announced in a red toast", w.notified.some((t) => /rejected/.test(t)) && lastOf(w, "writes")?.ok === false);
    const down = w.toastsDown.n;
    const c = await writeAwaitingReview(w, "c4");
    ok("[TOAST] the next card takes the stale red toast down", w.toastsDown.n === down + 1 && c.card !== undefined);
    await answer(w, c.card, "reject", "x".repeat(REVIEW_REASON_MAX + 50));
    const rc = asResult(await c.reply);
    ok("[REJECT] a very long reason is cut, and says so", (rc?.reason ?? "").length === REVIEW_REASON_MAX + "… (cut)".length);

    const d = await writeAwaitingReview(w, "c5");
    await w.allowEdits(false);
    const rd = asResult(await d.reply);
    ok("[EDITS] 'Allow edits' unticked while waiting: refused edits-off at once, file untouched", rd?.refused === "edits-off" && rd.error === EDITS_OFF_MESSAGE && lastOf(w, "review-end")?.end === "edits-off" && untouched(w));
    const e = await writeAwaitingReview(w, "c6");
    ok("[EDITS] 'Allow edits' off refuses first — no card", e.card === undefined && asResult(await e.reply)?.refused === "edits-off");
    await w.allowEdits(true);
    const bad = await writeAwaitingReview(w, "c7", [{ op: "patch", nodeId: "missing:1", set: { name: "x" } }]);
    ok("[REVIEW] a batch refused on its names gets no card", bad.card === undefined && asResult(await bad.reply)?.ok === false);
  },
}, {
  name: "Review: a withdrawal while the approved batch still applies answers within its hold — pending, then the outcome",
  async run() {
    const w = reviewWorld();
    await w.allowEdits();
    const ops: WriteOp[] = [{ op: "setText", nodeId: "t:1", text: "new" }];
    const { reply, card } = await writeAwaitingReview(w, "h1", ops);
    // The approved batch's node lookup is where it stalls (a slow file): held until released.
    const lookup = w.figma.getNodeByIdAsync;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    let stalled = false;
    w.figma.getNodeByIdAsync = async (id: string) => { stalled = true; await gate; return lookup(id); };
    await answer(w, card, "apply");
    await tick(() => stalled);
    let answered = false;
    const cancel = bridge(w, "h2", "writeTicket", { ticket: String(card?.id), cancel: true, holdMs: 0 }).then((r) => { answered = true; return r; });
    await tick(() => answered);
    // Not awaited unless it answered: a withdrawal that waits for the batch would hang the case here.
    const first = answered ? (await cancel).result : undefined;
    ok("[CANCEL] withdrawn while the approved batch applies: answered pending within the hold, nothing changed yet",
      stalled && answered && isPending(first) && first.ticket === card?.id && w.label.characters === "old");
    release();
    await cancel;
    const done = asResult(await reply);
    ok("[CANCEL] …the approved batch lands (it was already running), and the write's own call gets it", done?.ok === true && w.label.characters === "new");
    const repliesToCancel = w.posted.filter((m) => m.type === "bridge-result" && m.id === "h2").length;
    const polled = asResult((await bridge(w, "h3", "writeTicket", { ticket: String(card?.id), holdMs: 0 })).result);
    ok("[CANCEL] …the next poll answers that outcome, and the withdrawal got one reply only",
      JSON.stringify(polled) === JSON.stringify(done) && repliesToCancel === 1);
  },
}, {
  name: "Review: 'Allow edits' unticked while a preview is on the canvas — it stays, and the reply says so",
  async run() {
    const w = reviewWorld();
    await w.allowEdits();
    const { reply, card } = await writeAwaitingReview(w, "x1", [{ op: "patch", nodeId: "c:2", set: { opacity: 0.5 } }]);
    await answer(w, card, "preview");
    await tick(() => lastOf(w, "review-state")?.state === "previewing");
    ok("[PREVIEW] a source edit's preview changes the main component", w.divider.opacity === 0.5);
    await w.allowEdits(false);
    const r = asResult(await reply);
    ok("[PREVIEW] edits off while previewing: refused edits-off, the preview stays applied and is listed",
      r?.refused === "edits-off" && r.applied.length === 1 && /preview stays applied/.test(r.error ?? "") && w.divider.opacity === 0.5);
  },
}, {
  name: "Review: 'Allow edits' unticked while the batch resolves — refused edits-off, no card",
  async run() {
    const w = reviewWorld({ clientStorage: { allowEdits: true } });
    // The patch's node lookup is where the batch waits: the designer unticks the box there.
    const lookup = w.figma.getNodeByIdAsync;
    let unticked = false;
    w.figma.getNodeByIdAsync = async (id: string) => {
      if (!unticked) { unticked = true; await w.allowEdits(false); }
      return lookup(id);
    };
    const r = await w.api.applyWrites([{ op: "patch", nodeId: "t:1", set: { name: "Renamed" } }]);
    ok("[REVIEW] unticked during resolution: refused edits-off at once, no card, file untouched",
      unticked && r.refused === "edits-off" && !w.posted.some((m) => m.type === "review") && w.label.name === "Label");
  },
}, {
  name: "Review: a keyed re-send counts the existing layers its update changes — 30 from an earlier session wait; the session's own do not",
  async run() {
    const spec = (opacity: number): Record<string, unknown> => ({ key: "list", name: "List", children: Array.from({ length: 30 }, (_, i) => ({ name: "Row " + (i + 1), opacity })) });
    const resend = (opacity: number): WriteOp[] => [{ op: "createTree", tree: spec(opacity) }];
    const steps = async (w: Sender, id: string, ops: WriteOp[]): Promise<Array<Record<string, unknown>>> => {
      const r = rec((await bridge(w, id, "writeImpact", { ops })).result).steps;
      return Array.isArray(r) ? r.map(rec) : [];
    };
    // "Review each change first" cleared (a tree world's default); a card would be answered Apply at once.
    const a = await treeWorld();
    const built = await a.api.applyWrites(resend(1));
    ok("[REVIEW] a keyed list of 30 rows is built", built.ok === true && a.alive().length === 31);
    const own = await steps(a, "k0", resend(0.5));
    ok(`[REVIEW] the dry run's count leaves this session's own rows out (got ${JSON.stringify(own)})`, own.length === 1 && own[0]?.changedLayers === 0);
    const again = await a.api.applyWrites(resend(0.5));
    ok("[REVIEW] re-sent in the session that built it: applied at once, no card, nothing counted",
      again.ok === true && !a.posted.some((m) => m.type === "review") && (await whoami(a)).reviewLayers === 0);
    // The plugin opened again on the same file: the rows are no longer this session's own.
    const b = world({ pages: a.figma.root.children, currentPage: a.pages.current, nodes: a.scene.nodes, rootPluginData: (k) => a.figma.root.getPluginData(k) }, { loadFontAsync: async () => {} });
    await b.allowEdits();
    const theirs = await steps(b, "k1", resend(0.25));
    ok(`[REVIEW] from a later session the dry run counts the 30 rows the re-send changes (got ${JSON.stringify(theirs)})`, theirs.length === 1 && theirs[0]?.changedLayers === 30);
    const later = await b.api.applyWrites(resend(0.25));
    const card = b.posted.find((m) => m.type === "review");
    ok(`[REVIEW] …and the re-send waits with the box clear, saying 30 existing layers change (${String(card?.why)})`,
      card !== undefined && /it changes 30 existing layers \(over 25\)/.test(String(card.why)) && later.ok === true);
  },
}, {
  name: "Review: a preview that cannot land changes nothing and says why, the card ends (#206)",
  async run() {
    const head = "Design Twin refused an edit request — nothing changed: The designer asked to preview this write on the canvas, and it failed: ";
    const w = reviewWorld();
    await w.allowEdits();
    const ops: WriteOp[] = Array.from({ length: 26 }, (_, i) => ({ op: "patch", nodeId: "n:" + (i + 1), set: { name: "Renamed" } }));
    const renamed = (): number => Object.values(w.many).filter((n) => n.name === "Renamed").length;
    // The designer deletes a layer the batch changes while its card is up, then previews it: refused, said, the card ends.
    const one = await writeAwaitingReview(w, "pv1", ops);
    ok("[PREVIEW] a batch of 26 existing layers offers a preview", one.card?.previewable === true);
    delete w.scene.nodes["n:1"];
    let t = w.notified.length;
    let p = w.posted.length;
    await answer(w, one.card, "preview");
    const r1 = asResult(await one.reply);
    const said1 = w.posted.slice(p).filter((m) => m.type === "writes");
    ok(`[PREVIEW] a preview refused by its checks: the toast and the panel say nothing changed, and why (got ${JSON.stringify(w.notified.slice(t))})`,
      r1?.ok === false && w.notified.length === t + 1 && w.notified[t] === head + "the file changed while the write waited for review: ops[0] (patch): no node with id 'n:1' (invalid or removed)"
      && said1.length === 1 && said1[0]?.text === w.notified[t] && said1[0]?.ok === false && lastOf(w, "review-end")?.end === "failed" && renamed() === 0);
    // A preview whose run throws: the card no longer stays on "Putting it on the canvas…".
    const two = await writeAwaitingReview(w, "pv2", ops.map((o, i) => ({ ...o, nodeId: "n:" + (i + 2) })));
    ok("[PREVIEW] …another, of 26 layers that are all there, offers one too", two.card?.previewable === true);
    Object.defineProperty(w.figma, "editorType", { configurable: true, get: () => { throw new Error("the editor went away"); } });
    t = w.notified.length;
    p = w.posted.length;
    await answer(w, two.card, "preview");
    const r2 = asResult(await two.reply);
    Object.defineProperty(w.figma, "editorType", { configurable: true, writable: true, value: "figma" });
    const said2 = w.posted.slice(p).filter((m) => m.type === "writes");
    ok(`[PREVIEW] a preview that throws ends its card as failed, and says so once (got ${JSON.stringify(w.notified.slice(t))}, reply ${JSON.stringify(r2)})`,
      r2?.ok === false && r2.applied.length === 0 && w.notified.length === t + 1 && w.notified[t] === head + "the preview could not run: the editor went away"
      && said2.length === 1 && said2[0]?.text === w.notified[t] && lastOf(w, "review-end")?.end === "failed" && renamed() === 0);
  },
}];

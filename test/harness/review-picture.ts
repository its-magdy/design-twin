// The review card's before/after picture (figma-plugin/src/review-picture.ts, review.ts; docs/write-plane-spec.md
// decision 26). A preview is drawn before it lands and as it landed, screen by screen; a new frame has no before; a
// card that cannot preview (a delete, a keyed re-send's removals) is drawn as what goes, read-only; a large batch is
// pictured by its first screens and the rest counted; the drawing stops at its limits, when Put back is clicked, and
// when the card ends. The fake's exportAsync "draws" a layer as text: its name and opacity, and its children's.
import type { WriteOp, WriteResult } from "../../bridge/src/commands.ts";
import { ok } from "../assert.ts";
import type { FakeNode, PostedMessage } from "../fake-figma.ts";
import { gate, type Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
type Side = { png?: Uint8Array; note?: string };

/** A layer made as the designer would (not through a write), sized, into `into` when given. */
function make(w: World, name: string, size: [number, number], into?: FakeNode): FakeNode {
  const create = w.figma.createFrame;
  if (typeof create !== "function") throw new Error("fake: no figma.createFrame");
  const n = create();
  n.name = name;
  if (typeof n.resize === "function") (n.resize as (a: number, b: number) => void)(size[0], size[1]);
  if (into && typeof into.appendChild === "function") (into.appendChild as (c: FakeNode) => void)(n);
  return n;
}
const id = (n: FakeNode): string => String(n.id);

/** What the fake draws for `n`: "name:opacity[children]". */
function describe(n: FakeNode): string {
  const kids = Array.isArray(n.children) ? (n.children as FakeNode[]) : [];
  return String(n.name) + ":" + String(typeof n.opacity === "number" ? n.opacity : 1) + "[" + kids.map(describe).join(",") + "]";
}
/** Give every layer looked up an exportAsync (the fake has none): it records the call and "draws" the layer, padded to
 *  `bytes` when asked, after `wait` when given. */
function drawable(w: World, opts: { bytes?: number; wait?: () => Promise<void>; lookup?: (id: string) => Promise<void> | undefined } = {}): { draws: Array<{ name: string; scale: number }> } {
  const draws: Array<{ name: string; scale: number }> = [];
  const orig = w.figma.getNodeByIdAsync.bind(w.figma);
  w.figma.getNodeByIdAsync = async (x: string) => {
    const held = opts.lookup ? opts.lookup(x) : undefined;
    if (held) await held;
    const n = await orig(x);
    if (n && typeof n.exportAsync !== "function") {
      n.exportAsync = async (s: { constraint?: { value?: number } }) => {
        draws.push({ name: String(n.name), scale: Number(s.constraint?.value) });
        if (opts.wait) await opts.wait();
        const text = describe(n);
        const out = new Uint8Array(Math.max(text.length, opts.bytes ?? 0));
        for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
        return out;
      };
    }
    return n;
  };
  return { draws };
}
const read = (s: Side | undefined): string => (s?.png ? String.fromCharCode(...Array.from(s.png).filter((c) => c !== 0)) : "");

async function tick(until: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
}
const pictures = (w: World, from = 0): PostedMessage[] => w.posted.slice(from).filter((m) => m.type === "review-picture");
const lastPicture = (w: World, from = 0): PostedMessage | undefined => pictures(w, from).pop();
const write = (w: World, ops: WriteOp[]): Promise<WriteResult> => w.api.applyWrites(ops.map((o) => ({ ...o })));
const answer = (w: World, card: PostedMessage | undefined, action: string): void => { void w.send({ type: "review-answer", id: String(card?.id), action }); };

/** Send `ops` and wait for its card. */
async function carded(w: World, ops: WriteOp[]) {
  const from = w.posted.length;
  const reply = write(w, ops);
  await tick(() => w.posted.slice(from).some((m) => m.type === "review"));
  return { reply, card: w.posted.slice(from).find((m) => m.type === "review"), from };
}
async function reviewed(): Promise<World> {
  const w = await treeWorld({ extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
  w.figma.viewport = { scrollAndZoomIntoView: () => {} };
  return w;
}

export const cases: Case[] = [{
  name: "Picture: a preview is drawn before and as it landed; a new frame has no before; Put back keeps the pair",
  async run() {
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    const { draws } = drawable(w);
    const ops: WriteOp[] = [...rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), { op: "createTree", tree: { name: "Added" } }];
    const { reply, card, from } = await carded(w, ops);
    ok("[PICTURE] a batch of 26 existing layers offers a preview, and nothing is drawn before one is asked for",
      card?.previewable === true && pictures(w, from).length === 0 && draws.length === 0);
    answer(w, card, "preview");
    await tick(() => lastPicture(w, from)?.drawing === false);
    const all = pictures(w, from);
    const first = all[0], fin = all[all.length - 1];
    const states = w.posted.slice(from).filter((m) => m.type === "review-state").map((m) => m.note ?? m.state);
    ok(`[PICTURE] the before is drawn first, while the card says so, before the preview lands (${JSON.stringify(states.slice(0, 2))})`,
      first?.drawing === true && /^Screen:1\[Row 1:1\[\],/.test(read(first.rows?.[0]?.before)) && first.rows?.[0]?.after.png === undefined && /before picture/.test(String(states[0])));
    const names = (fin?.rows ?? []).map((r) => r.name).join(",");
    ok(`[PICTURE] then the after: the screen as it landed, and the new frame, its before 'New' (${names})`,
      fin?.kind === "preview" && names === "Screen,Added" && /^Screen:0\.5|Row 1:0\.5/.test(read(fin.rows?.[0]?.after)) && /Row 1:0\.5/.test(read(fin.rows?.[0]?.after))
      && /^New/.test(fin.rows?.[1]?.before.note ?? "") && /^Added:/.test(read(fin.rows?.[1]?.after)) && fin.more === 0 && fin.putBack === false);
    ok("[PICTURE] …each drawn to fit the box (375×812 at 800/812), no larger than twice its size",
      draws.some((d) => d.name === "Screen" && Math.abs(d.scale - 800 / 812) < 1e-9) && draws.every((d) => d.scale <= 2));
    const before = w.posted.length;
    answer(w, card, "put-back");
    await tick(() => lastPicture(w, before)?.putBack === true);
    const back = lastPicture(w, before);
    ok("[PICTURE] Put back: the pair stays on the card, said to be as previewed, and the file is as it was",
      !!back && back.rows?.length === 2 && /Row 1:0\.5/.test(read(back.rows?.[0]?.after)) && rows.every((r) => r.opacity === 1 || r.opacity === undefined));
    answer(w, card, "reject");
    const r = await reply;
    ok("[PICTURE] the agent's reply carries no picture (it is the window's only)", r.refused === "rejected" && !/png|picture/i.test(JSON.stringify(r)));
  },
}, {
  name: "Picture: Put back clicked before the after is drawn stops it — the after never shows the file put back",
  async run() {
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    drawable(w);
    const { reply, card, from } = await carded(w, rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })));
    answer(w, card, "preview");
    answer(w, card, "put-back");
    await tick(() => lastPicture(w, from)?.drawing === false && w.posted.slice(from).some((m) => m.type === "review-state" && m.state === "waiting" && /Put back/.test(m.note ?? "")));
    const fin = lastPicture(w, from);
    ok(`[PICTURE] the after says it was not drawn, never the put-back file (${JSON.stringify(fin?.rows?.[0]?.after)})`,
      !!fin && fin.rows?.[0]?.after.png === undefined && /card moved on/.test(fin?.rows?.[0]?.after.note ?? "") && fin.putBack === true && /Row 1:1/.test(read(fin.rows?.[0]?.before)));
    answer(w, card, "reject");
    await reply;
  },
}, {
  name: "Picture: a large batch pictures its first 4 screens and counts the rest; the drawing stops at its size limit",
  async run() {
    const w = await reviewed();
    const screens = Array.from({ length: 30 }, (_, i) => make(w, "Screen " + (i + 1), [375, 812]));
    const rows = screens.map((s, i) => make(w, "Row " + (i + 1), [375, 20], s));
    // 3 MB a picture: the fourth starts past the 8 MB limit.
    const { draws } = drawable(w, { bytes: 3 * 1024 * 1024 });
    const { reply, card, from } = await carded(w, rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })));
    answer(w, card, "preview");
    await tick(() => lastPicture(w, from)?.drawing === false);
    const fin = lastPicture(w, from);
    const sides = (fin?.rows ?? []).map((r) => (r.before.png ? "png" : r.before.note ?? "?"));
    ok(`[PICTURE] 30 screens: 4 pictured, 26 counted (${fin?.rows?.length} + ${fin?.more})`, fin?.rows?.length === 4 && fin.more === 26);
    ok(`[PICTURE] …two kept; a third would pass 8 MB and is dropped, said over the limit (${sides.join(" | ")})`,
      sides[0] === "png" && sides[1] === "png" && /limit/.test(sides[2] ?? "") && /limit/.test(sides[3] ?? "") && draws.length === 8);
    answer(w, card, "reject");
    await reply;
  },
}, {
  name: "Picture: a delete is drawn as what goes, read-only, its after 'Deleted'; a card that ends mid-drawing posts nothing more",
  async run() {
    const w = await reviewed();
    const old = make(w, "Old screen", [375, 812]);
    make(w, "Inside", [100, 20], old);
    drawable(w);
    const one = await carded(w, [{ op: "delete", nodeId: id(old) }]);
    await tick(() => lastPicture(w, one.from)?.drawing === false);
    const fin = lastPicture(w, one.from);
    ok("[PICTURE-GOES] a delete's card (no preview) pictures what goes as it is, with no click asked",
      one.card?.previewable === false && fin?.kind === "goes" && fin.rows?.[0]?.name === "Old screen" && /^Old screen:1\[Inside/.test(read(fin.rows?.[0]?.before)) && /^Deleted/.test(fin.rows?.[0]?.after.note ?? ""));
    answer(w, one.card, "reject");
    await one.reply;
    // The drawing held: the card is rejected meanwhile, and once the drawing finishes nothing more is posted for it.
    const w2 = await reviewed();
    const old2 = make(w2, "Old screen", [375, 812]);
    const g = gate();
    const { draws } = drawable(w2, { wait: () => g.p });
    const two = await carded(w2, [{ op: "delete", nodeId: id(old2) }]);
    await tick(() => draws.length > 0);
    answer(w2, two.card, "reject");
    const r = await two.reply;
    const ended = w2.posted.length;
    g.open();
    await tick(() => false);
    ok("[PICTURE-GOES] rejected while drawing: the answer did not wait for it, and nothing is posted for the ended card",
      r.refused === "rejected" && pictures(w2, ended).length === 0 && (await w2.figma.getNodeByIdAsync(id(old2))) !== null);
  },
}, {
  name: "Picture: a withdrawal while the before draws puts nothing on the canvas",
  async run() {
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    const g = gate();
    const { draws } = drawable(w, { wait: () => g.p });
    const from = w.posted.length;
    const sent = w.send({ type: "bridge", id: "wd1", cmd: "write", args: { ops: rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), holdMs: 0 } });
    await tick(() => w.posted.slice(from).some((m) => m.type === "bridge-result" && m.id === "wd1"));
    await sent;
    const card = w.posted.slice(from).find((m) => m.type === "review");
    const commits = w.undo.commits;
    answer(w, card, "preview");
    await tick(() => draws.length > 0);
    const cancel = w.send({ type: "bridge", id: "wd2", cmd: "writeTicket", args: { ticket: String(card?.id), cancel: true, holdMs: 5000 } });
    await tick(() => false);
    g.open();
    await cancel;
    await tick(() => w.posted.some((m) => m.type === "bridge-result" && m.id === "wd2"));
    const r = w.posted.find((m) => m.type === "bridge-result" && m.id === "wd2");
    ok(`[PICTURE] withdrawn while the before drew: refused unreviewed, no layer changed, no undo entry (${JSON.stringify(r?.result).slice(0, 120)})`,
      /unreviewed/.test(JSON.stringify(r?.result)) && rows.every((x) => x.opacity === 1 || x.opacity === undefined) && w.undo.commits === commits);
  },
}, {
  name: "Picture: Put back while an after export is still running is done at once, not after it",
  async run() {
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    // The before's export waits on `first`; once it started, the next one (the after's) waits on `second`, never opened.
    const first = gate(), second = gate();
    let holding = first;
    const { draws } = drawable(w, { wait: () => holding.p });
    const { reply, card, from } = await carded(w, rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })));
    answer(w, card, "preview");
    await tick(() => draws.length === 1);
    holding = second;
    first.open();
    await tick(() => draws.length === 2);
    ok("[PICTURE] (the after's export is running: the preview is on the canvas)", rows.every((x) => x.opacity === 0.5) && w.posted.slice(from).some((m) => m.type === "review-state" && m.state === "previewing"));
    answer(w, card, "put-back");
    for (let i = 0; i < 40 && !rows.every((x) => x.opacity === 1); i++) await new Promise((res) => setTimeout(res, 25));
    ok("[PICTURE] the preview is put back while the after's export still runs", rows.every((x) => x.opacity === 1 || x.opacity === undefined));
    second.open();
    answer(w, card, "reject");
    await reply;
  },
}, {
  name: "Picture: a move into an existing screen pictures that screen's before; a selection cap does not hide the most-changed screen",
  async run() {
    const w = await reviewed();
    const a = make(w, "Screen A", [375, 812]);
    const b = make(w, "Screen B", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], a));
    drawable(w);
    const mover = rows[0];
    const ops: WriteOp[] = [...rows.slice(1).map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), { op: "move", nodeId: id(mover as FakeNode), parentId: id(b) }];
    const { reply, card, from } = await carded(w, ops);
    answer(w, card, "preview");
    await tick(() => lastPicture(w, from)?.drawing === false);
    const fin = lastPicture(w, from);
    const rowB = fin?.rows?.find((r) => r.name === "Screen B");
    ok(`[PICTURE] the screen a layer moves into is drawn before and after, never called new (${JSON.stringify(rowB?.before.note ?? read(rowB?.before).slice(0, 20))})`,
      !!rowB && /^Screen B:1\[\]/.test(read(rowB.before)) && /Row 1/.test(read(rowB.after)));
    answer(w, card, "reject");
    await reply;
    // 201 screens with one changed layer each come first; a screen with 10 comes last, past Show me's 200.
    const w2 = await reviewed();
    const singles = Array.from({ length: 201 }, (_, i) => make(w2, "One " + (i + 1), [100, 100]));
    const big = make(w2, "Big", [375, 812]);
    const kids = [...singles.map((x, i) => make(w2, "Kid " + i, [10, 10], x)), ...Array.from({ length: 10 }, (_, i) => make(w2, "Big kid " + i, [10, 10], big))];
    drawable(w2);
    const two = await carded(w2, kids.map((k): WriteOp => ({ op: "patch", nodeId: id(k), set: { opacity: 0.5 } })));
    answer(w2, two.card, "preview");
    await tick(() => lastPicture(w2, two.from)?.drawing === false);
    const fin2 = lastPicture(w2, two.from);
    ok(`[PICTURE] the screen holding the most changed layers is first, wherever its layers are in the batch (${fin2?.rows?.[0]?.name}, +${fin2?.more})`,
      fin2?.rows?.[0]?.name === "Big" && fin2.more === 198);
    answer(w2, two.card, "reject");
    await two.reply;
  },
}, {
  name: "Picture: a line (no height, a stroke) is drawn by its render bounds; Preview, Put back, Preview: the first after never writes into the second picture",
  async run() {
    const w = await reviewed();
    const line = make(w, "Rule", [200, 0]);
    line.absoluteRenderBounds = { x: 0, y: 0, width: 200, height: 2 };
    drawable(w);
    const one = await carded(w, [{ op: "delete", nodeId: id(line) }]);
    await tick(() => lastPicture(w, one.from)?.drawing === false);
    ok(`[PICTURE-GOES] a zero-height line with a stroke is drawn (${JSON.stringify(lastPicture(w, one.from)?.rows?.[0]?.before.note ?? "png")})`, /^Rule:/.test(read(lastPicture(w, one.from)?.rows?.[0]?.before)));
    answer(w, one.card, "reject");
    await one.reply;
    const w2 = await reviewed();
    const screen = make(w2, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w2, "Row " + (i + 1), [375, 20], screen));
    drawable(w2);
    const two = await carded(w2, rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })));
    answer(w2, two.card, "preview");
    answer(w2, two.card, "put-back");
    answer(w2, two.card, "preview");
    await tick(() => w2.posted.slice(two.from).filter((m) => m.type === "review-state" && m.state === "previewing").length === 2 && lastPicture(w2, two.from)?.drawing === false);
    const all = pictures(w2, two.from);
    const fin = all[all.length - 1];
    const movedOn = all.filter((m) => (m.rows ?? []).some((r) => /moved on/.test(r.after.note ?? ""))).length;
    ok(`[PICTURE] the second preview's after is its own, and the first's after never posts into it (${JSON.stringify(fin?.rows?.[0]?.after.note ?? read(fin?.rows?.[0]?.after).slice(0, 18))}, ${movedOn} 'moved on')`,
      /Row 1:0\.5/.test(read(fin?.rows?.[0]?.after)) && fin?.putBack === false && movedOn === 0);
    answer(w2, two.card, "reject");
    await two.reply;
  },
}, {
  name: "Picture: Apply on a delete card while what goes still draws posts nothing more for the card",
  async run() {
    const w = await reviewed();
    const old = make(w, "Old screen", [375, 812]);
    const g = gate();
    const { draws } = drawable(w, { wait: () => g.p });
    const one = await carded(w, [{ op: "delete", nodeId: id(old) }]);
    await tick(() => draws.length > 0);
    answer(w, one.card, "apply");
    await tick(() => w.posted.slice(one.from).some((m) => m.type === "review-end"));
    const ended = w.posted.length;
    g.open();
    const r = await one.reply;
    await tick(() => false);
    ok("[PICTURE-GOES] applied while drawing: the delete ran, and no picture is posted after the card went", r.ok === true && pictures(w, ended).length === 0);
  },
}, {
  name: "Picture: a withdrawal while the batch resolves again for its preview (the before drawn) still lands nothing",
  async run() {
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    // Once the before is drawn, the next lookup of a row (the batch resolving again) is held.
    const g = gate(), g0 = gate();
    let drawn = false, held = false;
    const { draws } = drawable(w, { wait: () => g0.p, lookup: (x) => (drawn && x === id(rows[0] as FakeNode) ? ((held = true), g.p) : undefined) });
    const from = w.posted.length;
    const sent = w.send({ type: "bridge", id: "wr1", cmd: "write", args: { ops: rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), holdMs: 0 } });
    await tick(() => w.posted.slice(from).some((m) => m.type === "bridge-result" && m.id === "wr1"));
    await sent;
    const card = w.posted.slice(from).find((m) => m.type === "review");
    answer(w, card, "preview");
    await tick(() => draws.length === 1);
    drawn = true;
    g0.open();
    await tick(() => held);
    const cancel = w.send({ type: "bridge", id: "wr2", cmd: "writeTicket", args: { ticket: String(card?.id), cancel: true, holdMs: 5000 } });
    await tick(() => false);
    g.open();
    await cancel;
    await tick(() => w.posted.some((m) => m.type === "bridge-result" && m.id === "wr2"));
    const r = w.posted.find((m) => m.type === "bridge-result" && m.id === "wr2");
    const said = JSON.stringify(r?.result);
    ok(`[PICTURE] withdrawn while it resolved: refused unreviewed, nothing landed, nothing to put back (${said.slice(0, 140)})`,
      held && /unreviewed/.test(said) && !/put back|preview of it/i.test(said) && rows.every((x) => x.opacity === 1 || x.opacity === undefined));
  },
}, {
  name: "Picture: a slow lookup of a screen for the after does not hold up Put back; a layer moved onto the page is pictured as its own screen",
  async run() {
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    const g = gate(), g0 = gate();
    let after = false;
    const { draws } = drawable(w, { wait: () => g0.p, lookup: (x) => (after && x === id(screen) ? g.p : undefined) });
    const { reply, card, from } = await carded(w, rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })));
    answer(w, card, "preview");
    await tick(() => draws.length === 1);
    after = true;
    g0.open();
    await tick(() => w.posted.slice(from).some((m) => m.type === "review-state" && m.state === "previewing"));
    answer(w, card, "put-back");
    for (let i = 0; i < 40 && !rows.every((x) => x.opacity === 1); i++) await new Promise((res) => setTimeout(res, 25));
    ok("[PICTURE] Put back is done while the after's lookup of its screen still waits", rows.every((x) => x.opacity === 1 || x.opacity === undefined));
    g.open();
    answer(w, card, "reject");
    await reply;
    // A row moved out of its screen onto the page: drawn before (inside the screen) and after (on its own).
    const w2 = await reviewed();
    const s2 = make(w2, "Screen", [375, 812]);
    const rows2 = Array.from({ length: 27 }, (_, i) => make(w2, "Row " + (i + 1), [375, 20], s2));
    drawable(w2);
    const mover = rows2[26] as FakeNode;
    const two = await carded(w2, [...rows2.slice(0, 26).map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), { op: "move", nodeId: id(mover), parentId: String(w2.figma.currentPage.id) }]);
    answer(w2, two.card, "preview");
    await tick(() => lastPicture(w2, two.from)?.drawing === false);
    const fin = lastPicture(w2, two.from);
    const row = fin?.rows?.find((r) => r.name === "Row 27");
    ok(`[PICTURE] the layer moved onto the page has its own row, drawn before and after (${JSON.stringify((fin?.rows ?? []).map((r) => r.name))})`,
      !!row && /^Row 27:/.test(read(row.before)) && /^Row 27:/.test(read(row.after)));
    answer(w2, two.card, "reject");
    await two.reply;
  },
}, {
  name: "Picture: every changed layer is ranked, however many (2,001 screens of one, then one of 10)",
  async run() {
    const w = await reviewed();
    const singles = Array.from({ length: 2001 }, (_, i) => make(w, "One " + (i + 1), [100, 100]));
    const big = make(w, "Big", [375, 812]);
    const kids = [...singles.map((x, i) => make(w, "Kid " + i, [10, 10], x)), ...Array.from({ length: 10 }, (_, i) => make(w, "Big kid " + i, [10, 10], big))];
    drawable(w);
    const two = await carded(w, kids.map((k): WriteOp => ({ op: "patch", nodeId: id(k), set: { opacity: 0.5 } })));
    answer(w, two.card, "preview");
    await tick(() => lastPicture(w, two.from)?.drawing === false);
    const fin = lastPicture(w, two.from);
    ok(`[PICTURE] the screen with the most changed layers is first past 2,000 layers (${fin?.rows?.[0]?.name}, +${fin?.more})`, fin?.rows?.[0]?.name === "Big" && fin.more === 1998);
    answer(w, two.card, "reject");
    await two.reply;
  },
}, {
  name: "Picture: a withdrawal queued while the preview runs stops it at its next change, or while it resolves a layer since deleted: nothing lands, the card ends withdrawn",
  async run() {
    /** A world of one screen with 26 rows; `ops` sent through the bridge with no hold; returns the card. */
    const setUp = async (lookup: (x: string) => Promise<void> | undefined, wait?: () => Promise<void>) => {
      const w = await reviewed();
      const screen = make(w, "Screen", [375, 812]);
      const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
      const { draws } = drawable(w, { lookup, ...(wait ? { wait } : {}) });
      return { w, screen, rows, draws };
    };
    const send = async (w: World, ops: WriteOp[]) => {
      const from = w.posted.length;
      const sent = w.send({ type: "bridge", id: "q1", cmd: "write", args: { ops, holdMs: 0 } });
      await tick(() => w.posted.slice(from).some((m) => m.type === "bridge-result" && m.id === "q1"));
      await sent;
      return w.posted.slice(from).find((m) => m.type === "review");
    };
    const withdraw = async (w: World, card: PostedMessage | undefined, release: () => void): Promise<string> => {
      const cancel = w.send({ type: "bridge", id: "q2", cmd: "writeTicket", args: { ticket: String(card?.id), cancel: true, holdMs: 5000 } });
      await tick(() => false);
      release();
      await cancel;
      await tick(() => w.posted.some((m) => m.type === "bridge-result" && m.id === "q2"));
      return JSON.stringify(w.posted.find((m) => m.type === "bridge-result" && m.id === "q2")?.result);
    };
    // The createFrame's parent lookup (its op running) is held: the withdrawal lands then.
    const g = gate(), g0 = gate();
    let armed = false, held = false;
    let screenId = "";
    const one = await setUp((x) => (armed && x === screenId ? ((held = true), g.p) : undefined), () => g0.p);
    screenId = id(one.screen);
    const kids = (one.screen.children as FakeNode[]).length;
    const card = await send(one.w, [{ op: "createFrame", name: "Extra", parentId: screenId }, ...one.rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } }))]);
    answer(one.w, card, "preview");
    await tick(() => one.draws.length === 1);
    armed = true;
    g0.open();
    await tick(() => held);
    const said = await withdraw(one.w, card, () => g.open());
    ok(`[PICTURE] withdrawn while its first op ran: nothing landed, the card ended withdrawn (${said.slice(0, 160)})`,
      held && /unreviewed/.test(said) && !/preview of it|could not/i.test(said) && (one.screen.children as FakeNode[]).length === kids && one.rows.every((x) => x.opacity === 1 || x.opacity === undefined));
    // While it resolves again, the designer deletes a layer it patches: withdrawn, not a failed preview.
    const h = gate(), h0 = gate();
    let armed2 = false, held2 = false;
    let rowId = "";
    const two = await setUp((x) => (armed2 && x === rowId ? ((held2 = true), h.p) : undefined), () => h0.p);
    rowId = id(two.rows[3] as FakeNode);
    const card2 = await send(two.w, two.rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })));
    answer(two.w, card2, "preview");
    await tick(() => two.draws.length === 1);
    armed2 = true;
    h0.open();
    await tick(() => held2);
    const r3 = two.rows[3] as FakeNode;
    if (typeof r3.remove === "function") (r3.remove as () => void)();
    const said2 = await withdraw(two.w, card2, () => h.open());
    ok(`[PICTURE] withdrawn while it resolved a layer since deleted: the card ended withdrawn, not a failed preview (${said2.slice(0, 160)})`,
      held2 && /unreviewed/.test(said2) && !/failed|preview of it/i.test(said2));
  },
}, {
  name: "Picture: a held lookup never holds up the card — the before's scan (a withdrawal), the after's look for a moved layer (Put back)",
  async run() {
    // The before's scan: a row's lookup never answers; the withdrawal still ends the card.
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    const g = gate();
    let armed = false, held = false;
    drawable(w, { lookup: (x) => (armed && x === id(rows[5] as FakeNode) ? ((held = true), g.p) : undefined) });
    const from = w.posted.length;
    const sent = w.send({ type: "bridge", id: "s1", cmd: "write", args: { ops: rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), holdMs: 0 } });
    await tick(() => w.posted.slice(from).some((m) => m.type === "bridge-result" && m.id === "s1"));
    await sent;
    const card = w.posted.slice(from).find((m) => m.type === "review");
    armed = true;
    answer(w, card, "preview");
    await tick(() => held);
    void w.send({ type: "bridge", id: "s2", cmd: "writeTicket", args: { ticket: String(card?.id), cancel: true, holdMs: 5000 } });
    for (let i = 0; i < 40 && !w.posted.some((m) => m.type === "bridge-result" && m.id === "s2"); i++) await new Promise((res) => setTimeout(res, 25));
    const said = JSON.stringify(w.posted.find((m) => m.type === "bridge-result" && m.id === "s2")?.result);
    ok(`[PICTURE] withdrawn while the before's scan waits on a lookup: answered within a second, nothing landed (${String(said).slice(0, 100)})`,
      held && /unreviewed/.test(said) && rows.every((x) => x.opacity === 1 || x.opacity === undefined));
    g.open();
    // The after's look for a layer moved onto the page is held: Put back is done meanwhile.
    const w2 = await reviewed();
    const s2 = make(w2, "Screen", [375, 812]);
    const rows2 = Array.from({ length: 27 }, (_, i) => make(w2, "Row " + (i + 1), [375, 20], s2));
    const mover = rows2[26] as FakeNode;
    // Held: the mover's lookups once the preview is on the canvas (the after's look for what it moved).
    const h = gate();
    let held2 = false;
    const previewing = (): boolean => w2.posted.some((m) => m.type === "review-state" && m.state === "previewing");
    drawable(w2, { lookup: (x) => (x === id(mover) && previewing() ? ((held2 = true), h.p) : undefined) });
    const two = await carded(w2, [...rows2.slice(0, 26).map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), { op: "move", nodeId: id(mover), parentId: String(w2.figma.currentPage.id) }]);
    answer(w2, two.card, "preview");
    await tick(() => held2);
    ok("[PICTURE] (the after's look for the moved layer is held, the preview on the canvas)", held2 && rows2.slice(0, 26).every((x) => x.opacity === 0.5));
    answer(w2, two.card, "put-back");
    for (let i = 0; i < 40 && !rows2.every((x) => x.opacity === 1); i++) await new Promise((res) => setTimeout(res, 25));
    ok("[PICTURE] Put back is done while the after's look for the moved layer waits", rows2.every((x) => x.opacity === 1 || x.opacity === undefined));
    h.open();
    answer(w2, two.card, "reject");
    await two.reply;
  },
}, {
  name: "Picture: a layer moved onto the page wins its slot over the screen it leaves; a lookup that runs out of time is not called deleted",
  async run() {
    const w = await reviewed();
    const screens = [1, 2, 3].map((n) => make(w, "S" + n, [375, 812]));
    const rows = screens.flatMap((sc, n) => Array.from({ length: 9 }, (_, i) => make(w, "Row " + n + "." + i, [375, 20], sc)));
    const src = make(w, "Src", [375, 812]);
    const mover = make(w, "Mover", [100, 40], src);
    drawable(w);
    const one = await carded(w, [...rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), { op: "move", nodeId: id(mover), parentId: String(w.figma.currentPage.id) }]);
    answer(w, one.card, "preview");
    await tick(() => lastPicture(w, one.from)?.drawing === false);
    const names = (lastPicture(w, one.from)?.rows ?? []).map((r) => r.name);
    ok(`[PICTURE] the moved layer has the fourth slot, not the screen it left (${names.join(",")})`, names.indexOf("Mover") >= 0 && names.indexOf("Src") < 0);
    answer(w, one.card, "reject");
    await one.reply;
    // What goes: its layer's last lookup before drawing never answers: after 4 s it is said over the limit, not gone.
    const w2 = await reviewed();
    const old = make(w2, "Old screen", [375, 812]);
    let n = 0;
    const never = new Promise<void>(() => {});
    drawable(w2, { lookup: (x) => (x === id(old) && ++n === 4 ? never : undefined) });
    const two = await carded(w2, [{ op: "delete", nodeId: id(old) }]);
    for (let i = 0; i < 120 && lastPicture(w2, two.from)?.drawing !== false; i++) await new Promise((res) => setTimeout(res, 50));
    const note = lastPicture(w2, two.from)?.rows?.[0]?.before.note ?? "";
    ok(`[PICTURE-GOES] a lookup that ran out of time says the limit, never that the layer is gone (${note})`, /limit/.test(note) && !/any more/.test(note));
    answer(w2, two.card, "reject");
    await two.reply;
  },
}, {
  name: "Picture: a withdrawal during a new text's font load (its last op) stops the preview there; nothing of it stays",
  async run() {
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    drawable(w);
    const kids = (screen.children as FakeNode[]).length;
    const g = gate();
    let held = false;
    const load = w.figma.loadFontAsync;
    if (typeof load !== "function") throw new Error("fake: no loadFontAsync");
    const from = w.posted.length;
    const sent = w.send({ type: "bridge", id: "f1", cmd: "write", args: { ops: [...rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), { op: "createText", text: "Hi", parentId: id(screen) }], holdMs: 0 } });
    await tick(() => w.posted.slice(from).some((m) => m.type === "bridge-result" && m.id === "f1"));
    await sent;
    const card = w.posted.slice(from).find((m) => m.type === "review");
    // Font loads are held once the preview runs (the card's own resolve has loaded what it needs).
    w.figma.loadFontAsync = async (f: unknown) => { held = true; await g.p; return (load as (x: unknown) => Promise<void>)(f); };
    answer(w, card, "preview");
    await tick(() => held);
    const cancel = w.send({ type: "bridge", id: "f2", cmd: "writeTicket", args: { ticket: String(card?.id), cancel: true, holdMs: 5000 } });
    await tick(() => false);
    g.open();
    await cancel;
    await tick(() => w.posted.some((m) => m.type === "bridge-result" && m.id === "f2"));
    const said = JSON.stringify(w.posted.find((m) => m.type === "bridge-result" && m.id === "f2")?.result);
    ok(`[PICTURE] withdrawn during the font load: no text stays, no patch landed, the card ended withdrawn (${said.slice(0, 150)})`,
      held && /unreviewed/.test(said) && !/preview of it/i.test(said) && (screen.children as FakeNode[]).length === kids && rows.every((x) => x.opacity === 1 || x.opacity === undefined));
  },
}, {
  name: "Picture: a held lookup does not keep what goes, or the after, waiting forever (each gives up after 4 s)",
  async run() {
    // What goes: its first lookup never answers; after 4 s the layer is drawn anyway.
    const w = await reviewed();
    const old = make(w, "Old screen", [375, 812]);
    let n = 0;
    const never = new Promise<void>(() => {});
    // Armed once the card is up: the first lookup of the layer after that (what goes) never answers.
    const carding = (): boolean => w.posted.some((m) => m.type === "review");
    drawable(w, { lookup: (x) => (carding() && x === id(old) && ++n === 1 ? never : undefined) });
    const one = await carded(w, [{ op: "delete", nodeId: id(old) }]);
    for (let i = 0; i < 120 && lastPicture(w, one.from)?.drawing !== false; i++) await new Promise((res) => setTimeout(res, 50));
    const fin = lastPicture(w, one.from);
    ok(`[PICTURE-GOES] its first lookup held: the picture still comes, after the limit (${fin?.rows?.length} row, ${fin?.rows?.[0]?.before.png ? "png" : fin?.rows?.[0]?.before.note})`,
      fin?.drawing === false && fin.rows?.length === 1 && !!fin.rows[0]?.before.png);
    answer(w, one.card, "reject");
    await one.reply;
    // The after: three layers moved onto the page, each lookup held once the preview is up: one 4 s limit for all three.
    const w2 = await reviewed();
    const s2 = make(w2, "Screen", [375, 812]);
    const rows2 = Array.from({ length: 26 }, (_, i) => make(w2, "Row " + (i + 1), [375, 20], s2));
    const movers = [1, 2, 3].map((k) => make(w2, "Mover " + k, [50, 50], s2));
    const ids = new Set(movers.map(id));
    const previewing = (): boolean => w2.posted.some((m) => m.type === "review-state" && m.state === "previewing");
    drawable(w2, { lookup: (x) => (ids.has(x) && previewing() ? never : undefined) });
    const two = await carded(w2, [...rows2.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), ...movers.map((m): WriteOp => ({ op: "move", nodeId: id(m), parentId: String(w2.figma.currentPage.id) }))]);
    answer(w2, two.card, "preview");
    const t0 = Date.now();
    for (let i = 0; i < 200 && !(previewing() && lastPicture(w2, two.from)?.drawing === false); i++) await new Promise((res) => setTimeout(res, 50));
    const took = Date.now() - t0;
    const fin2 = lastPicture(w2, two.from);
    ok(`[PICTURE] three held looks for moved layers stay within the side's 8 s: the after comes in ${Math.round(took / 100) / 10} s, its known screen drawn`,
      fin2?.drawing === false && took < 9500 && /Row 1:0\.5/.test(read(fin2.rows?.find((r) => r.name === "Screen")?.after)));
    answer(w2, two.card, "reject");
    await two.reply;
  },
}, {
  name: "Picture: the after's look for what a preview made shares the side's 8 s with its drawing",
  async run() {
    // A made screen's look is held (4 s), then the known screen's lookup (3 s) and export (3 s) are slow: 10 s in all,
    // past the side's 8 s, so the screen says the limit instead of a picture kept at 10 s.
    const w = await reviewed();
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    const known = new Set([id(screen), ...rows.map(id)]);
    const never = new Promise<void>(() => {});
    const sleep = (ms: number): Promise<void> => new Promise((res) => setTimeout(res, ms));
    const previewing = (): boolean => w.posted.some((m) => m.type === "review-state" && m.state === "previewing");
    let screenLooks = 0;
    drawable(w, {
      lookup: (x) => (!previewing() ? undefined : !known.has(x) ? never : x === id(screen) && ++screenLooks === 1 ? sleep(3000) : undefined),
      wait: () => (previewing() ? sleep(3000) : Promise.resolve()),
    });
    const one = await carded(w, [...rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })), { op: "createTree", tree: { name: "Added" } }]);
    answer(w, one.card, "preview");
    const t0 = Date.now();
    for (let i = 0; i < 260 && !(previewing() && lastPicture(w, one.from)?.drawing === false); i++) await sleep(50);
    const took = Date.now() - t0;
    const fin = lastPicture(w, one.from);
    const after = fin?.rows?.find((r) => r.name === "Screen")?.after;
    ok(`[PICTURE] the after's look and drawing share one 8 s: done in ${Math.round(took / 100) / 10} s, the screen says the limit (${after?.png ? "png" : after?.note})`,
      fin?.drawing === false && took < 9000 && !after?.png && /limit/i.test(String(after?.note)));
    answer(w, one.card, "reject");
    await one.reply;
  },
}, {
  name: "Picture: a withdrawal between a preview's create table and its library imports puts the table back, and says withdrawn (not 'Allow edits')",
  async run() {
    const w = await treeWorld({ kit: true, extra: { reviewer: "real", clientStorage: { reviewWrites: false } } });
    w.figma.viewport = { scrollAndZoomIntoView: () => {} };
    const screen = make(w, "Screen", [375, 812]);
    const rows = Array.from({ length: 26 }, (_, i) => make(w, "Row " + (i + 1), [375, 20], screen));
    drawable(w);
    const from = w.posted.length;
    const ops: WriteOp[] = [
      { op: "createVariables", collection: "Local", variables: [["local/bg", "color", "#ffffff"]] },
      { op: "createTree", tree: { name: "Card", fills: [{ type: "solid", tokens: { color: "c".repeat(40) } }], tokens: { itemSpacing: "d".repeat(40) }, layout: { display: "flex" } } },
      ...rows.map((r): WriteOp => ({ op: "patch", nodeId: id(r), set: { opacity: 0.5 } })),
    ];
    const sent = w.send({ type: "bridge", id: "i1", cmd: "write", args: { ops, holdMs: 0 } });
    await tick(() => w.posted.slice(from).some((m) => m.type === "bridge-result" && m.id === "i1"));
    await sent;
    const card = w.posted.slice(from).find((m) => m.type === "review");
    let fired = false;
    // At the preview's first import (its create table already made): the agent withdraws.
    w.hooks.onImport = async () => {
      if (fired) return;
      fired = true;
      void w.send({ type: "bridge", id: "i2", cmd: "writeTicket", args: { ticket: String(card?.id), cancel: true, holdMs: 5000 } });
      await tick(() => false);
    };
    answer(w, card, "preview");
    for (let i = 0; i < 100 && !w.posted.some((m) => m.type === "bridge-result" && m.id === "i2"); i++) await new Promise((res) => setTimeout(res, 20));
    w.hooks.onImport = undefined;
    const said = JSON.stringify(w.posted.find((m) => m.type === "bridge-result" && m.id === "i2")?.result);
    ok(`[PICTURE] withdrawn at an import: the table is put back, the card ended withdrawn, never 'Allow edits' (${said.slice(0, 160)})`,
      fired && /unreviewed/.test(said) && !/Allow edits/.test(said) && !Object.values(w.scene.variables).some((v) => v.name === "local/bg")
      && !w.alive().some((n) => n.name === "Card") && rows.every((x) => x.opacity === 1 || x.opacity === undefined));
  },
}];

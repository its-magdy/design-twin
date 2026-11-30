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
function drawable(w: World, opts: { bytes?: number; wait?: () => Promise<void> } = {}): { draws: Array<{ name: string; scale: number }> } {
  const draws: Array<{ name: string; scale: number }> = [];
  const orig = w.figma.getNodeByIdAsync.bind(w.figma);
  w.figma.getNodeByIdAsync = async (x: string) => {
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
    ok(`[PICTURE] …three drawn, the fourth not, said over the limit (${sides.join(" | ")})`,
      sides.slice(0, 3).every((x) => x === "png") && /limit/.test(sides[3] ?? "") && draws.length === 6);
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
}];

// The designer's review of a write (docs/write-plane-spec.md decision 18): the card in the plugin window, and the
// ticket the agent waits on. One designed whole:
//
// WHEN A WRITE WAITS is bridge/src/review-policy.ts (writes.ts asks it once the batch has resolved): "Review each
// change first" (this module's checkbox: ON when never set, saved per user, set only from the window — relay.ts turns
// socket frames into `bridge`/`cancel` messages only), or, whatever the box says, a source edit, a bulk change by rule,
// or more than REVIEW_LAYER_LIMIT existing layers changed since the designer's last approval. That count lives here, per
// plugin session. "Allow edits" stays the master switch: with it off a batch is refused before it is ever reviewed.
//
// THE CARD lists the batch in plain words (bridge/src/review-card.ts lines, old → new values with colour swatches; the
// dry run's sentences under a collapsed Details), says why it waited, has a Show me per line and Show all (select and
// zoom, or pan to where a new frame lands: no undo step), and Apply / Reject with an optional reason that goes back to
// the agent. ONE card at a time: a write that arrives while one is up is refused at once, naming the waiting ticket
// (Figma's toast tells the designer; the card stays as it is).
// When it goes up, the last red toast comes down and Figma's toast says a write waits (a minimised window is noticed).
//
// PREVIEW ON CANVAS, offered for a source edit or a bulk change (review-policy.ts previewOffered): the batch is applied
// as it would be on Apply, and the card turns to Keep / Put back. Keep: the batch stays, as an applied write. Put back:
// it is undone (write-batch.ts restoreChanges, the put-back a failure uses) and the card is back to Apply / Reject.
// A preview is in the file, so everyone in it sees it. Undo history: the preview is one step, its put-back a second, so a
// Cmd-Z after Put back brings the preview back (a second Cmd-Z takes it away again) — the plugin cannot drop a step.
// A card that ends while previewing (withdrawn, expired, out of time) puts the preview back first; with "Allow edits"
// turned off it stays, and the reply says so. Not offered with a delete or a keyed re-send, which cannot be put back.
// What a closed plugin window or a reloaded Figma leaves on the canvas nobody can put back: the plugin is gone.
//
// THE PICTURE (decision 26, review-picture.ts): a preview is drawn before and after. The screens its lines' layers are on
// (at most PICTURE_MAX) are drawn as they are inside the preview's own run, right before the batch applies, and again
// as it landed, as an action of their own once the card shows Keep / Put back — one that stops starting exports when
// another action is queued behind it, so Put back never waits long on it. The pair stays on the card after Put back
// ("as previewed"). A card that cannot preview because it deletes, or a keyed re-send removes, layers draws what goes
// when it opens (read-only, beside the card's actions, never delaying them). Pictures go to the window only.
// AT APPLY (and Preview) the file is compared with what the card was made from (review-compare.ts), in the run that applies
// it: a value changed while the card was up is never overwritten unseen. The card is shown anew under the same ticket,
// with the values the file has now and a note naming what changed, and waits again (refresh).
// Every action on a card runs after the one before it (Card.chain), and the window enables its buttons again only when
// told the card's state: so a Put back clicked while the preview is still landing is done, never dropped.
//
// THE TICKET is the plugin's, not the MCP server's: a write that waits answers its bridge request `{pending, ticket}`
// after the hold (REVIEW_HOLD_MS, under the MCP client's 60 s call timeout) and keeps its card up; `writeTicket`
// (figma_write {ticket}) waits again and answers the result once there is one. A finished outcome is kept a while
// (FINISHED_KEEP, FINISHED_MS), so asking again answers at once — and an MCP server restart loses nothing. A card ends
// when the designer answers; when the agent withdraws it (figma_write {ticket, cancel: true}); when no one has asked for
// it within REVIEW_IDLE_MS of its last pending answer ("expired": the agent stopped waiting); after REVIEW_CARD_MAX_MS in
// all; or when "Allow edits" is unticked. The plugin window closing ends everything with it: nothing waiting is applied.
// figma_status reads the last outcome (lastWrite below), including one answered after its agent stopped asking.
import { rejectedMessage, reviewReason, unreviewedMessage, EDITS_OFF_MESSAGE, pendingNote, type LastFigmaWrite, type UnreviewedEnd, type WriteOp, type WritePending, type WriteReply, type WriteResult } from "../../bridge/src/commands.ts";
import { lineText, type CardLine } from "../../bridge/src/review-card.ts";
import { REVIEW_CARD_MAX_MS, REVIEW_HOLD_MAX_MS, REVIEW_HOLD_MS, REVIEW_IDLE_MS } from "../../bridge/src/timeouts.ts";
import { panTo, selectAndZoom, SHOW_CAP, type Spot } from "./review-reads";
import { drawLayers, layersOf, lookUp, screenOf, screensOf, type Drawn } from "./review-picture";
import { NO_PICTURE, PICTURE_EXPORT_MS, PICTURE_MAX } from "../../bridge/src/review-picture.ts";
import { editsAllowedNow } from "./edits";
import { clearErrorToast, toast } from "./toast";
import type { PictureSide, ReviewCardLine, ReviewEnd, ReviewEndMsg, ReviewMsg, ReviewPictureMsg, ReviewState, ReviewStateMsg } from "./messages";
import { errMsg } from "./util";
import { backLine, carryKept, landedResult, mergeLanded, type Landed, type Note } from "./write-batch";

export type { ReviewEnd };

// ---------------------------------------------------------------- "Review each change first"

const KEY = "reviewWrites";
/** The box as saved: null until the designer first sets it, which reads as ON. */
let saved: boolean | null = null;

// Read once, when the bundle is evaluated (as edits.ts does). No write runs before it settles: writes.ts awaits
// reviewWrites().
const loaded: Promise<void> = (async () => {
  try {
    const v: unknown = await figma.clientStorage.getAsync(KEY);
    saved = typeof v === "boolean" ? v : null;
  } catch (e) {
    console.error("[export] could not read the 'Review each change first' setting; it reads as on:", e);
    saved = null;
  }
})();

/** Whether every write waits for the designer ("Review each change first"; on when never set). */
export async function reviewWrites(): Promise<boolean> {
  await loaded;
  return saved !== false;
}

/** The designer ticked or cleared the box (the window's checkbox only). Takes effect for the next batch, then is saved. */
export async function setReviewWrites(value: boolean): Promise<boolean> {
  await loaded;
  saved = value;
  try {
    await figma.clientStorage.setAsync(KEY, value);
  } catch (e) {
    console.error("[export] could not save the 'Review each change first' setting:", e);
  }
  return value;
}

// ---------------------------------------------------------------- the layer count since the last approval

let sinceApproval = 0;
/** The existing layers changed since the designer last approved a write, this plugin session (review-policy.ts). */
export function layersSinceApproval(): number { return sinceApproval; }
/** A batch that did not wait changed `n` existing layers. */
export function countUnreviewed(n: number): void { sinceApproval += n; }

// ---------------------------------------------------------------- the card

/** What putting a preview back came to (writes.ts putBack): `failed`, what stays when not all of it could go back (null
 *  when all of it went back or went with its layer); `gone`, a sentence for each change that went with a layer the
 *  designer deleted while it was on the canvas (write-batch.ts goneSentence): nothing of it is left to put back;
 *  `restored`, how many changes did go back. */
export interface PutBack { failed: WriteResult | null; gone: readonly string[]; restored: number }
const BACK: PutBack = { failed: null, gone: [], restored: 0 };

/** What a refusal says of the preview it put back (in "(A preview of it was on the canvas; ….)"): put back, put back but
 *  for the changes that went with their layers, or nothing of it, when every one did (it says why, never "put back"). */
function backNote(back: PutBack): string {
  if (!back.gone.length) return "it was put back";
  return (back.restored ? "it was put back, but " : "nothing of it was put back: ") + back.gone.join("; ");
}
/** What the card says once its Put back button is done (it still waits for an answer). */
function backState(back: PutBack): string {
  const n = back.gone.length;
  if (!n) return "Put back.";
  if (!back.restored) return "Nothing was put back: the layers it changed were deleted.";
  return "Put back, but " + n + (n === 1 ? " change went with a deleted layer." : " changes went with deleted layers.");
}
/** An earlier put-back of a card's preview (`a`, its Put back button) and a later one (`b`) as one: what went with its
 *  layers in either; what the later one put back (what a refusal says was, or was not, put back is the later preview). */
const bothBack = (a: PutBack, b: PutBack): PutBack => ({ failed: b.failed, gone: [...a.gone, ...b.gone], restored: b.restored });
/** A put-back that could not all go back (`failed`), after an earlier one of the card's preview (`earlier`, its Put back
 *  button) found layers deleted: it says those went too. */
function failedAfter(failed: WriteResult, earlier: PutBack | null): WriteResult {
  if (!earlier || !earlier.gone.length) return failed;
  return carryKept(failed, { ...failed, error: (failed.error || "") + " (When a preview of it was put back earlier, " + earlier.gone.join("; ") + ".)" });
}
/** The result a card ends with when its preview could not all be put back (`back.failed`): with what an earlier Put back
 *  found deleted (failedAfter) and what its previews landed (landedResult), and still told to the designer as what the
 *  put-back kept (write-batch.ts keptLine). */
function backFailed(failed: WriteResult, card: Card): WriteResult {
  return landedResult(failedAfter(failed, card.back), card.landed);
}

/** What a card shows of a batch, read from the file: made again when the file changes under it (Stale). */
export interface CardView {
  lines: CardLine[];
  /** each line's Show me: the layers (by id, at most SHOW_CAP), or where a new frame lands. `again`: the layers are other
   *  lines' too (the locked layers' line), so Show all does not count them twice */
  shows: Array<{ ids: string[]; total: number; spot?: Spot; again?: true }>;
  /** the dry run's sentences (commands.ts reviewLines), for Details */
  details: string[];
  why: string;
  previewable: boolean;
  /** what the batch's deletes take, and a keyed re-send's removals (layer ids, the deletes' first): drawn as what goes */
  goes?: { deleted: string[]; removed: string[] };
  /** every existing layer the batch changes or moves into (uncapped, unlike `shows`): a preview pictures their screens */
  pictureIds?: string[];
  /** every layer the batch moves; `pictureOwn`, the ones it moves onto a page or into a section (a screen of their own
   *  after: pictured as one before too) */
  moved?: string[];
  pictureOwn?: string[];
}
/** The file no longer holds what the card was made from, so nothing ran: what the card shows now, the names of what had
 *  changed, and what the run had loaded or imported by then. */
export interface Stale { stale: CardView; changed: readonly string[]; /** those of `changed` that nothing was seen to change on: more changed in the file than the plugin keeps track of, so they may have */ unsure?: readonly string[]; landed: Landed; /** what is not as it was once what had run was taken back */ notes: readonly Note[] }

/** What writes.ts hands a card: the batch, what it shows, and how to run it. */
export interface CardInput extends CardView {
  ops: readonly WriteOp[];
  /** apply the batch, resolved again against the file as it is now (a scheduled run of its own). `prior`: what the
   *  card's previews landed (Card.landed), which a refusal or failure of this run says too. `approved` is called once
   *  the file was found as the card shows it, before anything of the batch runs */
  apply(prior: Landed, approved: () => void): Promise<WriteResult | Stale>;
  /** apply it as a preview: the result, how to put it back, and what it and the previews before it added that nothing
   *  puts back (`prior`, as for apply). `first` runs in the preview's own run, before anything of it lands (the before
   *  picture); when it answers false nothing runs, and the answer is null — as when `go` answers false once the batch
   *  resolved again, before anything of it touches the file. `made`: the ids of every layer it made */
  preview(prior: Landed, hooks?: { first: () => Promise<boolean>; go: () => boolean }): Promise<{ result: WriteResult; putBack: () => Promise<PutBack>; landed?: Landed; made?: string[]; skipped?: true; /** it stays: what the plugin held in the file only to put it back goes (writes.ts settled) */ keep?: () => Promise<void>; /** …said, when it cannot go */ aside?: () => string } | Stale | null>;
  /** say what a batch came to (writes.ts announce: Figma's toast and the window's status line) */
  announce(r: WriteResult, landed?: Landed): void;
}

export interface Card {
  ticket: string;
  /** what the window knows it by: the ticket, and which showing of the card it is (refresh), so an answer to values the
   *  card no longer shows answers nothing */
  shown: string;
  showing: number;
  input: CardInput;
  state: ReviewState;
  /** set while a preview is on the canvas */
  previewed: { result: WriteResult; putBack: () => Promise<PutBack>; made?: string[]; keep?: () => Promise<void>; aside?: () => string } | null;
  /** what its previews loaded or imported (images, library items: writes.ts), which a put-back leaves: a card that ends
   *  unapplied says so instead of "nothing was changed" */
  landed: Landed;
  /** what its Put back button put back so far (null before one), so a refusal after it still says what went with a
   *  deleted layer, and that nothing of it went back when none did */
  back: PutBack | null;
  /** every action on the card, one after another; `queued`, how many have not started yet */
  chain: Promise<void>;
  queued: number;
  /** its before/after picture, once one is being drawn */
  picture: Picture | null;
  /** an action that ends it (an answer, a withdrawal, an expiry, "Allow edits" off) is queued: a preview not yet landed
   *  is not put on the canvas */
  ending: boolean;
  /** the window was told it ended (review-end): nothing more of it is posted */
  closed: boolean;
  /** settles once, with the batch's outcome */
  outcome: Promise<WriteResult>;
  settle(r: WriteResult): void;
  done: boolean;
  /** polls holding for the outcome now */
  waiters: Array<(r: WriteResult) => void>;
  idle: ReturnType<typeof setTimeout> | undefined;
  cap: ReturnType<typeof setTimeout> | undefined;
  opened: number;
}

let current: Card | null = null;
let seq = 0;

/** Finished outcomes, by ticket: a repeat answers at once. The newest FINISHED_KEEP, for FINISHED_MS. */
const FINISHED_KEEP = 20;
const FINISHED_MS = 30 * 60000;
const finished = new Map<string, { result: WriteResult; at: number }>();
let last: LastFigmaWrite | null = null;

/** The last write's outcome for figma_status (ping), or the write waiting now. */
export function lastWrite(): LastFigmaWrite | null { return last; }
/** The ticket of the write waiting for the designer now, if one is. */
export function waitingTicket(): string | null { return current ? current.ticket : null; }

function remember(ticket: string | undefined, r: WriteResult, unseen: boolean): void {
  const outcome: LastFigmaWrite["outcome"] = r.refused ? r.refused : r.ok ? "applied" : "failed";
  const text = r.ok ? r.applied.length + " op(s) applied" : r.error || "not applied";
  last = { ...(ticket ? { ticket } : {}), at: new Date().toISOString(), outcome, text, ...(unseen ? { unseen: true as const } : {}) };
  if (!ticket) return;
  finished.set(ticket, { result: r, at: Date.now() });
  while (finished.size > FINISHED_KEEP) { const k = finished.keys().next().value; if (k === undefined) break; finished.delete(k); }
}
/** The outcome of a write that did not wait (writes.ts): figma_status reports it too. */
export function rememberWrite(r: WriteResult): void { remember(undefined, r, false); }

const post = (m: ReviewMsg | ReviewEndMsg | ReviewStateMsg | ReviewPictureMsg): void => { try { figma.ui.postMessage(m); } catch (e) { console.error("[export] could not post to the window:", e); } };

/** Put a card up for a batch that waits. Refused by the caller first when one is already up (waitingTicket). */
export function openCard(input: CardInput): Card {
  const ticket = "rv-" + (++seq) + "-" + Math.random().toString(36).slice(2, 7);
  let settle: (r: WriteResult) => void = () => {};
  const outcome = new Promise<WriteResult>((res) => { settle = res; });
  const card: Card = { ticket, shown: ticket, showing: 1, input, state: "waiting", previewed: null, landed: { imported: 0, images: 0 }, back: null, chain: Promise.resolve(), queued: 0, picture: null, ending: false, closed: false, outcome, settle, done: false, waiters: [], idle: undefined, cap: undefined, opened: Date.now() };
  current = card;
  card.cap = setTimeout(() => endLater(card, { end: "timed-out" }), REVIEW_CARD_MAX_MS);
  postCard(card);
  clearErrorToast();
  toast("Design Twin: Claude Code wants to change this file — review it in the plugin window.");
  return card;
}

/** Show `card` in the window as its input is now, its lines the last write's text; what goes with it is drawn. */
function postCard(card: Card): void {
  const input = card.input;
  const up = Date.now() - card.opened;
  const lines: ReviewCardLine[] = input.lines.map((l, i) => {
    const s = input.shows[i];
    return { head: l.head, rows: l.rows, ...(l.tail !== undefined ? { tail: l.tail } : {}), ...(s && s.ids.length ? { show: { n: s.ids.length, total: s.total } } : s && s.spot ? { show: { n: 0, total: 0, spot: true as const } } : {}) };
  });
  post({ type: "review", id: card.shown, lines, details: input.details, why: input.why, previewable: input.previewable, waitMs: up < 1000 ? REVIEW_CARD_MAX_MS : Math.max(0, REVIEW_CARD_MAX_MS - up) });
  last = { ticket: card.ticket, at: new Date().toISOString(), outcome: "waiting", text: input.lines.map(lineText).join("; ") };
  if (input.goes && (input.goes.deleted.length || input.goes.removed.length)) void drawGoes(card, input.goes);
}

/** The file changed under `card` (Stale): it is shown anew, with the values the file has now, and waits for an answer to
 *  those. Its ticket, its clock and whoever polls it stay. */
function refresh(card: Card, s: Stale): void {
  card.input = { ...card.input, ...s.stale, why: s.stale.why || card.input.why };
  card.landed = mergeLanded(card.landed, s.landed);
  card.closed = false;
  card.shown = card.ticket + "/" + ++card.showing;
  card.picture = null;
  // An end queued meanwhile (a withdrawal, "Allow edits" off) still runs next.
  card.ending = card.queued > 0;
  postCard(card);
  const names = s.changed.slice(0, 3).join(", ") + (s.changed.length > 3 ? " and " + (s.changed.length - 3) + " more" : "");
  // Nothing was seen to change on any of them: so much changed in the file that the plugin lost track (#321). Said as it
  // is, with what to do: the same answer goes through next time.
  const lostTrack = !!s.unsure && s.changed.every((n) => (s.unsure || []).indexOf(n) >= 0);
  const why = lostTrack
    ? "Not applied: so much changed in this file while this card was up that the plugin could not tell whether " + names + " changed too. It shows what the file has now — check it, then answer again: the same answer goes through if nothing else changes."
    : "Not applied: " + names + " changed while this card was up. It shows what the file has now — check it, then answer again.";
  setState(card, "waiting", why + (s.notes.length ? " " + backLine("What had started was taken back", s.notes) : ""));
}

/** Run `step` on `card` after every action before it. A step that throws ends nothing: it is logged. */
function act(card: Card, step: () => Promise<void> | void): Promise<void> {
  card.queued++;
  card.chain = card.chain.then(async () => {
    card.queued--;
    if (card.done) return;
    try { await step(); } catch (e) { console.error("[export] a review step failed:", e); }
  });
  return card.chain;
}

/** Queue an end of `card` nobody clicked for (out of time, expired, withdrawn, "Allow edits" off). */
function endLater(card: Card, e: Ending): Promise<void> {
  card.ending = true;
  return act(card, () => end(card, e));
}

/** Tell the window card `card` ended: it is taken down, and nothing more of it is posted. */
function postEnd(card: Card, e: ReviewEnd): void {
  card.closed = true;
  post({ type: "review-end", id: card.shown, end: e });
}

function setState(card: Card, state: ReviewState, note?: string): void {
  card.state = state;
  post({ type: "review-state", id: card.shown, state, ...(note ? { note } : {}) });
}

/** The card is over with `r` (the batch's outcome): every poll waiting gets it; it is kept for a repeat. */
function finish(card: Card, r: WriteResult): void {
  if (card.done) return;
  card.done = true;
  if (card.idle !== undefined) clearTimeout(card.idle);
  if (card.cap !== undefined) clearTimeout(card.cap);
  if (current === card) current = null;
  const seen = card.waiters.length > 0;
  remember(card.ticket, r, !seen);
  for (const w of card.waiters.splice(0)) w(r);
  card.settle(r);
}

/** How a card ends: the designer's answer, or a stop nobody here clicked for. */
type Ending = { end: "approved" } | { end: "kept" } | { end: "rejected"; reason?: string } | { end: UnreviewedEnd } | { end: "edits-off" };

async function end(card: Card, e: Ending): Promise<void> {
  if (card.done) return;
  const msg = (): void => postEnd(card, e.end);
  if (e.end === "approved" || e.end === "kept") {
    // The designer approved: the count starts again whatever the batch comes to — once the file was found as the card
    // shows it, else the card stays, made anew.
    let told = false;
    const approved = (): void => { if (told) return; told = true; msg(); };
    let r: WriteResult | Stale;
    if (e.end === "kept" && card.previewed) {
      approved();
      if (card.previewed.keep && editsAllowedNow()) await card.previewed.keep();
      r = card.previewed.result;
      card.input.announce(r);
    } else {
      setState(card, "busy", "Applying…");
      // A refusal of the approved run says what the card's previews left too (writes.ts runBatch, from card.landed).
      try { r = await card.input.apply(card.landed, approved); } catch (e2) { r = landedResult({ ok: false, applied: [], error: "the approved write could not run: " + errMsg(e2) }, card.landed); }
      if ("stale" in r) { refresh(card, r); return; }
      approved();
    }
    sinceApproval = 0;
    finish(card, r);
    return;
  }
  // Anything else: nothing of the batch stays. A preview on the canvas is put back first — unless "Allow edits" is off,
  // after which the plugin changes nothing, not even to undo its own preview.
  const refusal = refusalFor(e);
  const p = card.previewed;
  if (p) {
    if (e.end === "edits-off" || !editsAllowedNow()) {
      msg();
      const r: WriteResult = landedResult({ ok: false, applied: p.result.applied, refused: "edits-off", error: "'Allow edits' was turned off while a preview of this write was on the canvas, so the preview stays applied (listed in `applied`); nothing was put back." + (p.aside ? p.aside() : "") }, card.landed);
      // What the preview loaded is said to the designer too, as it is to the agent.
      card.input.announce(r, card.landed);
      finish(card, r);
      return;
    }
    setState(card, "busy", "Putting the preview back…");
    const back = await p.putBack();
    card.previewed = null;
    msg();
    if (back.failed) { const f = backFailed(back.failed, card); card.input.announce(f, card.landed); finish(card, f); return; }
    // A change whose layer the designer deleted meanwhile was not put back: it went with that layer, and is said so (an
    // earlier Put back's too); when every one did, nothing of it was put back, and it says that.
    const r = landedResult({ ...refusal, error: (refusal.error || "") + " (A preview of it was on the canvas; " + backNote(card.back ? bothBack(card.back, back) : back) + ".)" }, card.landed);
    card.input.announce(r, card.landed);
    finish(card, r);
    return;
  }
  msg();
  // A preview put back earlier may have left an image or an import: said (landedResult); else word for word as ever. One
  // whose Put back found layers deleted says what went with them, as the put-back said on the card.
  const earlier = card.back && card.back.gone.length ? { ...refusal, error: (refusal.error || "") + " (A preview of it was on the canvas; " + backNote(card.back) + ".)" } : refusal;
  const r = landedResult(earlier, card.landed);
  card.input.announce(r, card.landed);
  finish(card, r);
}

function refusalFor(e: Ending): WriteResult {
  if (e.end === "rejected") return { ok: false, applied: [], refused: "rejected", error: rejectedMessage(e.reason), ...(e.reason !== undefined ? { reason: e.reason } : {}) };
  if (e.end === "edits-off" || e.end === "approved" || e.end === "kept") return { ok: false, applied: [], refused: "edits-off", error: EDITS_OFF_MESSAGE };
  return { ok: false, applied: [], refused: "unreviewed", unreviewed: e.end, error: unreviewedMessage(e.end, e.end === "expired" ? REVIEW_IDLE_MS : REVIEW_CARD_MAX_MS) };
}

// ---------------------------------------------------------------- the designer's actions (the window's buttons)

/** What the window's buttons ask of card `id`. */
export type CardAction = "apply" | "reject" | "preview" | "keep" | "put-back";

/** The designer pressed a button on card `id` (main.ts, from the window). A card that has ended ignores it. */
export function answerReview(id: string, action: CardAction, reason?: unknown): void {
  const card = current;
  if (!card || card.shown !== id) return;
  if (action === "apply" || action === "keep" || action === "reject") card.ending = true;
  void act(card, async () => {
    // Given to values the card no longer shows (it was made anew before this answer's turn).
    if (card.shown !== id) { if (!card.queued) card.ending = false; return; }
    if (action === "apply" || action === "keep") {
      // Keep on a preview keeps it; Apply runs the batch (or keeps a preview already there).
      await end(card, card.previewed ? { end: "kept" } : { end: "approved" });
      return;
    }
    if (action === "reject") {
      const said = reviewReason(reason);
      await end(card, { end: "rejected", ...(said !== undefined ? { reason: said } : {}) });
      return;
    }
    if (action === "preview") {
      if (card.previewed || !card.input.previewable) { setState(card, card.state); return; }
      if (!editsAllowedNow()) { await end(card, { end: "edits-off" }); return; }
      setState(card, "busy", "Drawing the before picture…");
      // The screens its lines' layers are on, drawn in the preview's run before it lands (beforePicture).
      // An answer, withdrawal or expiry queued meanwhile: the preview is not put on the canvas (the end runs next).
      const first = async (): Promise<boolean> => {
        if (card.ending || card.done) return false;
        try { await beforePicture(card); } catch (e) { console.error("[export] could not draw the before picture:", e); }
        if (card.ending || card.done) return false;
        setState(card, "busy", "Putting it on the canvas…");
        return true;
      };
      // One that throws ends the card as a failed preview (else the card stayed on "Putting it on the canvas…").
      let p: Awaited<ReturnType<CardInput["preview"]>>;
      // It is given what the card's earlier previews landed (their put-backs left it): a refusal of this one says it too.
      try { p = await card.input.preview(card.landed, { first, go: () => !card.ending && !card.done }); } catch (e2) { p = { result: landedResult({ ok: false, applied: [], error: "the preview could not run: " + errMsg(e2) }, card.landed), putBack: async () => BACK, landed: card.landed }; }
      if (p !== null && "stale" in p) { refresh(card, p); return; }
      // Not run: the card ends with the action queued behind this one.
      // Stopped, leaving nothing (`skipped`: what it loaded is still said when the card ends).
      if (p === null || p.skipped) {
        if (p && p.landed) card.landed = mergeLanded(card.landed, p.landed);
        card.picture = null;
        setState(card, "waiting");
        return;
      }
      if (!p.result.ok) {
        // It could not land whole (what it did was put back, as for any failed batch): the card ends with that result.
        postEnd(card, "failed");
        const r = carryKept(p.result, { ...p.result, error: "The designer asked to preview this write on the canvas, and it failed: " + (p.result.error || "unknown error") });
        card.input.announce(r, p.landed);
        finish(card, r);
        return;
      }
      card.previewed = p;
      // What it loaded or imported stays whatever the card comes to (a put-back takes back only its layers). A second
      // preview of the same batch loads the same images and items: the most either loaded, not their sum.
      if (p.landed) card.landed = mergeLanded(card.landed, p.landed);
      // Show what it changed: the lines' layers and anything it made.
      const ids: string[] = [];
      for (const s of card.input.shows) for (const x of s.ids) if (ids.length < SHOW_CAP && ids.indexOf(x) < 0) ids.push(x);
      for (const a of p.result.applied) if (a.id && ids.length < SHOW_CAP) ids.push(a.id);
      try { await selectAndZoom(ids); } catch (e) { console.error("[export] could not select the preview:", e); }
      setState(card, "previewing", "On the canvas now — everyone in this file can see it. Keep it, or put it back.");
      // The after picture: an action of its own, so Keep / Put back are live while it draws (and stop it).
      const preview = p;
      const pic = card.picture;
      void act(card, () => afterPicture(card, preview.made || [], preview, pic));
      return;
    }
    // put-back
    if (!card.previewed) { setState(card, card.state); return; }
    setState(card, "busy", "Putting it back…");
    const back = await card.previewed.putBack();
    card.previewed = null;
    if (back.failed) {
      postEnd(card, "failed");
      const f = backFailed(back.failed, card);
      card.input.announce(f, card.landed);
      finish(card, f);
      return;
    }
    // Kept for the answer that ends the card: a refusal says what went with a deleted layer too.
    card.back = card.back ? bothBack(card.back, back) : back;
    // The picture stays, said to be as previewed: Apply resolves the batch again against the file as it is then.
    if (card.picture) { card.picture.putBack = true; postPicture(card); }
    setState(card, "waiting", backState(back) + " It still waits for your answer.");
  });
}

/** Show me (line `index`, -1 for all of them) on card `id`: what the window says back. */
export async function showLines(id: string, index: number): Promise<string> {
  const card = current;
  if (!card || card.shown !== id) return "That review has ended.";
  const pick = index < 0 ? card.input.shows : card.input.shows.slice(index, index + 1);
  const ids: string[] = [];
  let total = 0;
  for (const s of pick) { for (const x of s.ids) if (ids.length < SHOW_CAP && ids.indexOf(x) < 0) ids.push(x); if (index >= 0 || !s.again) total += s.total; }
  if (!ids.length) {
    const spot = pick.map((s) => s.spot).find((s) => !!s);
    if (!spot) return "Nothing to show: it changes no layer that exists yet.";
    await panTo(spot);
    return "Not built yet — this is where it will land.";
  }
  const n = await selectAndZoom(ids);
  return n ? "Showing " + n + (total > n ? " of " + total : "") + " layer" + (n === 1 ? "" : "s") + "." : "Those layers are not in the file any more.";
}

/** End every card with `end` (main.ts: "Allow edits" was unticked). */
export function endReviews(e: "edits-off"): void {
  const card = current;
  if (card) void endLater(card, { end: e });
}

// ---------------------------------------------------------------- the agent's side: hold, poll, withdraw

/** A hold as asked (holdMs), within 0…REVIEW_HOLD_MAX_MS; REVIEW_HOLD_MS when absent. */
export function holdOf(holdMs: number | undefined): number {
  return typeof holdMs === "number" && Number.isFinite(holdMs) ? Math.max(0, Math.min(REVIEW_HOLD_MAX_MS, holdMs)) : REVIEW_HOLD_MS;
}

function waited(card: Card): string {
  const s = Math.round((Date.now() - card.opened) / 1000);
  return s >= 60 ? Math.round(s / 60) + " min" : s + " s";
}

function pending(card: Card): WritePending {
  return { pending: true, ticket: card.ticket, why: card.input.why, waited: waited(card), note: pendingNote(card.ticket, REVIEW_IDLE_MS) };
}

/** Wait up to `holdMs` for card `card`'s outcome: it, or `pending` (and the idle clock starts). */
function hold(card: Card, holdMs: number): Promise<WriteReply> {
  if (card.idle !== undefined) { clearTimeout(card.idle); card.idle = undefined; }
  return new Promise<WriteReply>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const got = (r: WriteResult): void => { if (timer !== undefined) clearTimeout(timer); resolve(r); };
    card.waiters.push(got);
    timer = setTimeout(() => {
      const i = card.waiters.indexOf(got);
      if (i >= 0) card.waiters.splice(i, 1);
      // Nobody else is asking: the agent has REVIEW_IDLE_MS to ask again before the card is withdrawn.
      if (!card.done && !card.waiters.length) card.idle = setTimeout(() => endLater(card, { end: "expired" }), REVIEW_IDLE_MS);
      resolve(pending(card));
    }, holdMs);
  });
}

/** A write that waits, first answered: the outcome if the designer answers within the hold, else `pending`. */
export function holdNew(card: Card, holdMs: number): Promise<WriteReply> {
  return hold(card, holdMs);
}

/** The outcome of a card, however long it takes (a direct caller: the test surface). */
export function outcomeOf(card: Card): Promise<WriteResult> {
  return card.outcome;
}

/** `writeTicket`: wait again for ticket `ticket`, or withdraw it (`cancel`). A finished one answers at once. */
export async function answerTicket(ticket: string, holdMs: number, cancel: boolean): Promise<WriteReply> {
  const card = current && current.ticket === ticket ? current : null;
  if (card && !card.done) {
    // A withdrawal runs after whatever the card is doing: an approved batch already running cannot be withdrawn, so then
    // the outcome is that batch's (the withdrawal finds the card done and does nothing). Either way it is answered
    // through the same hold as a poll — the outcome if it is there in time, else pending (asked again, it answers the
    // outcome, kept like any other) — so a long apply or put-back never outlasts the agent's call.
    if (cancel) void endLater(card, { end: "withdrawn" });
    return hold(card, holdMs);
  }
  const f = finished.get(ticket);
  if (f && Date.now() - f.at <= FINISHED_MS) {
    // Its agent has it now: figma_status stops calling it unseen.
    if (last && last.ticket === ticket && last.unseen) { const seen: LastFigmaWrite = { ...last }; delete seen.unseen; last = seen; }
    return f.result;
  }
  throw new Error("No write is waiting under ticket '" + ticket + "' in this file: it ended more than " + Math.round(FINISHED_MS / 60000) +
    " min ago, or the plugin window was closed or reloaded since (that drops a waiting card and applies nothing — a preview that was on the canvas stays). Read the file before sending the ops again.");
}

// ---------------------------------------------------------------- the before/after picture (decision 26)

interface Picture {
  kind: "preview" | "goes";
  /** the screens (or, for "goes", the layers) pictured, in order */
  ids: string[];
  names: Map<string, string>;
  before: Map<string, PictureSide>;
  after: Map<string, PictureSide>;
  more: number;
  /** every screen the before found, pictured or counted in `more` */
  seen: string[];
  drawing: boolean;
  putBack: boolean;
}

const side = (d: Drawn): PictureSide => (d.png ? { png: d.png } : { note: NO_PICTURE[d.note || "failed"] });

/** Post `pic` for `card`, when it is still the card's picture and the window still shows the card. */
function postPicture(card: Card, pic: Picture | null = card.picture): void {
  if (!pic || pic !== card.picture || card.done || card.closed || current !== card) return;
  const rows = pic.ids.map((id) => ({ name: pic.names.get(id) || "", before: pic.before.get(id) || {}, after: pic.after.get(id) || {} }));
  const m: ReviewPictureMsg = { type: "review-picture", id: card.shown, kind: pic.kind, rows, more: pic.more, drawing: pic.drawing, putBack: pic.putBack };
  post(m);
}

/** A preview's before: the screens of the layers it changes or moves into, drawn as they are (a new picture: an earlier
 *  preview's is replaced). Runs inside the preview's run, before anything of it lands; stops once the card is ending. */
async function beforePicture(card: Card): Promise<void> {
  const start = Date.now();
  const ids: string[] = card.input.pictureIds ? card.input.pictureIds.slice() : [];
  if (!card.input.pictureIds) for (const s of card.input.shows) for (const x of s.ids) ids.push(x);
  const screens = await screensOf(ids, () => card.done || card.ending, card.input.pictureOwn || []);
  const pic: Picture = { kind: "preview", ids: screens.ids, names: new Map(), before: new Map(), after: new Map(), more: screens.more, seen: screens.all, drawing: true, putBack: false };
  card.picture = pic;
  const drawn = await drawLayers(screens.ids, () => card.done || card.ending, new Map(), start);
  for (const d of drawn) { pic.names.set(d.id, d.name); pic.before.set(d.id, side(d)); }
  postPicture(card, pic);
}

/** A preview's after: the same screens as it landed, and the screens of what it made (their before: "new"). Stops
 *  starting (and waiting on) exports once another action waits behind it (a Put back, Keep, Reject, a withdrawal) or
 *  one ran before it; `pic` is the picture of this preview, never a later one's. */
async function afterPicture(card: Card, made: readonly string[], preview: Card["previewed"], pic: Picture | null): Promise<void> {
  if (!pic || pic.kind !== "preview" || card.picture !== pic) return;
  // A Put back (or a second preview) that ran before this: the file is no longer as that preview left it.
  const moved = (): boolean => card.done || card.queued > 0 || card.previewed !== preview || card.picture !== pic;
  const own = new Set(made);
  // What it made, and what it moved (a layer moved onto a page is a screen of its own now). Waited on as the drawing's
  // lookups are (a Put back clicked meanwhile is not held up), within one deadline for all of them: what is left when it
  // passes is not looked for, and the screens known are drawn.
  const candidates = [...made, ...(card.input.moved || [])];
  const start = Date.now();
  const until = start + PICTURE_EXPORT_MS;
  for (let i = 0; i < candidates.length; i++) {
    const id = candidates[i];
    if (id === undefined || moved()) break;
    // One the before pictured as a screen of its own (moved onto a page) needs no look.
    if (pic.seen.indexOf(id) >= 0) continue;
    const got = await lookUp(id, moved, until - Date.now());
    // Not found in time: what is left is not looked for (it may be on a screen already pictured).
    if (!got) break;
    const n = got.node;
    if (!n) continue;
    const screen = screenOf(n).id;
    // A screen the before found is pictured already, or counted in `more`. One it did not find is new only when this
    // preview made it; an existing one it missed has no before to show.
    if (pic.seen.indexOf(screen) >= 0) continue;
    pic.seen.push(screen);
    if (pic.ids.length >= PICTURE_MAX) { pic.more++; continue; }
    pic.ids.push(screen);
    pic.before.set(screen, { note: NO_PICTURE[own.has(screen) ? "new" : "unplanned"] });
  }
  const drawn = await drawLayers(pic.ids, moved, pic.names, start);
  if (card.picture !== pic) return;
  for (const d of drawn) { if (d.name) pic.names.set(d.id, d.name); pic.after.set(d.id, side(d)); }
  pic.drawing = false;
  postPicture(card, pic);
}

/** A card that cannot preview, drawn as what goes: the layers its deletes take and a keyed re-send removes, as they are
 *  now; their after says they go. Read-only, beside the card's actions: an answer is never held up by it, and once the
 *  window was told the card ended nothing more is drawn or posted. */
async function drawGoes(card: Card, goes: { deleted: string[]; removed: string[] }): Promise<void> {
  try {
    const all = [...goes.deleted, ...goes.removed];
    const stop = (): boolean => card.done || card.closed || card.ending || current !== card;
    const start = Date.now();
    const picked = await layersOf(all, stop, start);
    const pic: Picture = { kind: "goes", ids: picked.ids, names: picked.names, before: new Map(), after: new Map(), more: picked.more, seen: picked.ids, drawing: true, putBack: false };
    for (const id of picked.ids) pic.after.set(id, { note: goes.deleted.indexOf(id) >= 0 ? NO_PICTURE.deleted : NO_PICTURE.removed });
    card.picture = pic;
    postPicture(card, pic);
    const drawn = await drawLayers(picked.ids, stop, new Map(), start);
    for (const d of drawn) { pic.names.set(d.id, d.name); pic.before.set(d.id, side(d)); }
    pic.drawing = false;
    postPicture(card, pic);
  } catch (e) {
    console.error("[export] could not draw what the write deletes:", e);
  }
}

// What every write op shares (writes.ts): a problem found while resolving, the refusal that lists them all, and a
// change that can be undone when a later op of the batch fails (docs/write-plane-spec.md decisions 14, 15, 16). Every
// op that changes the file returns a Change, so a batch that fails partway puts back everything it did.
import type { AppliedWrite, WriteResult } from "../../bridge/src/commands.ts";
import { removedWith } from "./node-lookup";
import { errMsg } from "./util";
import type { TextNow } from "./text-merge";
import type { Around } from "./around";

/** One reason an op cannot run, against its op index. */
export interface OpProblem {
  index: number;
  op: string;
  message: string;
}

/** What the op at `index` says of itself in a reply's `warnings`, the applied one's and the dry run's alike. */
export const opSaid = (index: number, message: string): string => "ops[" + index + "]: " + message;

/** What a refusal came after (batchRefusal): what the batch had landed (an image, an import), and the sentences of the
 *  changes it could not put back (restoreChanges `failed`). */
export interface RefusalAfter { landed?: Landed; failed?: readonly string[] }

/**
 * The refusal for a batch whose ops did not all resolve: every problem, one per line, and what that left in the file,
 * said once, where the refusal is made — so it is true however the error is prefixed afterwards (a review's "the file
 * changed…", a preview's "…it failed: "). Nothing landed and nothing failed to go back: "Nothing was changed." (a list:
 * "N problems — nothing was changed:"). Something landed: landedNote (a list: "N problems — no layer was changed, but
 * the batch had already …:"). A change that could not be put back: never "nothing changed"; the sentence says what stays.
 */
export function batchRefusal(problems: readonly OpProblem[], after: RefusalAfter = {}): string {
  const line = (p: OpProblem): string => "ops[" + p.index + "] (" + p.op + "): " + p.message;
  const first = problems[0];
  const landed = after.landed && hasLanded(after.landed) ? after.landed : null;
  const failed = after.failed && after.failed.length ? after.failed : null;
  if (failed) {
    const kept = " Not all of the batch could be put back: " + failed.join("; ") + "." + (landed ? " " + landedStays(landed) : "");
    if (problems.length === 1 && first) return line(first) + "." + kept;
    return problems.length + " problems:\n" + problems.map(line).join("\n") + "\n" + kept.slice(1);
  }
  if (problems.length === 1 && first) return line(first) + ". " + (landed ? landedNote(landed) : "Nothing was changed.");
  return problems.length + " problems — " + (landed ? "no layer was changed, but the batch had already " + landedText(landed) : "nothing was changed") + ":\n" + problems.map(line).join("\n");
}

/** Why a batch was refused, as the designer's one line (writes.ts announce): its error without what the sentence
 *  around it already says — batchRefusal's "Nothing was changed." or what landed (landedNote, landedStays), a list's
 *  "— nothing was changed" head (or what landed) wherever the list starts, after a review's or a preview's words
 *  included — its problems joined with "; ". */
export function refusalReason(error: string | undefined): string {
  return (error || "unknown error").replace(/\. (Nothing was changed|No layer was changed, but the batch had already [^.:\n]*|The batch had already [^.:\n]*; that stays)\.$/, "")
    .replace(/(\d+ problems) — (nothing was changed|no layer was changed, but the batch had already [^.:\n]*):\n/, "$1: ").replace(/\n/g, "; ");
}

/** What a put-back says of something that is not as it was before the batch. `theirs`: the designer changed it since, and it
 *  was kept as they made it. Else nobody did: it could not go back, or not quite. Set where the sentence is made (byHand,
 *  notQuite), so whoever words a put-back never calls the second the designer's doing (backLine). */
export interface Note { text: string; theirs: boolean }
export const byHand = (text: string): Note => ({ text, theirs: true });
export const notQuite = (text: string): Note => ({ text, theirs: false });
export const textsOf = (notes: readonly Note[]): string[] => notes.map((n) => n.text);
/** `notes` in one line: the designer's edits kept, and what is not back though nobody edited it. */
const split = (notes: readonly Note[]): { kept: string; off: string } =>
  ({ kept: textsOf(notes.filter((n) => n.theirs)).join("; "), off: textsOf(notes.filter((n) => !n.theirs)).join("; ") });
/** `head` ("Design Twin put the preview back") and what of it is not as it was: the edits it kept (`keeping`, the words for
 *  that: "kept what you changed since"), and what is not back though nobody edited it, each with its own list. */
export function backLine(head: string, notes: readonly Note[], keeping = "kept what you changed since"): string {
  const { kept, off } = split(notes);
  if (!kept) return head + (off ? ", but not everything is quite as it was: " + off : "") + ".";
  return head + ", but " + keeping + ": " + kept + "." + (off ? " Not everything else is quite as it was: " + off + "." : "");
}

/** An applied change, and how to undo it. `kind` names it in a sentence ("variable mode change", "created tree"). A
 *  restore may await (a text style is set back with setTextStyleIdAsync). */
export interface Change {
  applied: AppliedWrite;
  kind: string;
  /** What it is, for a sentence saying it could not be undone. */
  what: string;
  /** Put the change back. `allowed` is asked after every await: once "Allow edits" is off it throws RestoreStopped.
   *  `ours` is the id of every node the batch made (batchMade): a made layer that holds only those is the batch's to take
   *  back whole, whichever op of it made each one (node-lookup.ts takeBack). `pass` is the put-back it is part of. Notes
   *  back: the change went back but for a part the designer has changed since, which it left as they made it (a section
   *  they resized after the batch grew it), or one Figma does not take back; said with what could not be undone. */
  restore(allowed: () => boolean, ours: ReadonlySet<string>, pass?: RestorePass): void | readonly Note[] | undefined | Promise<void | readonly Note[] | undefined>;
  /** Every node it made (a change that made nodes): with every other change's, what the batch made (batchMade). */
  owns?: readonly SceneNode[];
  /** One of the layers a patchWhere changed (the same object for every one of them): a reply that lists what was put
   *  back counts them in one row instead of a row each. */
  group?: object;
  /** The node the change is on. Removed from the file since (the designer deleted it at one of the batch's awaits, or
   *  at one of the put-back's own), the change went with it: nothing of it is in the file, so it is neither put back
   *  nor listed as applied (restoreChanges `gone`), and its restore is not run (a removed node's fields throw when
   *  read). A node the batch made (`made`) is gone as it was before the batch, but its restore still runs: it takes back
   *  what else the build made (a layer moved out of it) and what it set outside its nodes (a key's index entry), and
   *  never reads a node already gone (node-lookup.ts takeBack). */
  on?: BaseNode;
  made?: true;
  /** A made change whose nodes are all gone with no put-back run for it: what it changed outside them that is still in
   *  the file, said (a section it grew, still the size it gave it), or null. Such a change is not as before the batch:
   *  it is said to have gone with what stays (goneSentence), never put back. */
  leaves?: () => string | null;
  /** The batch has landed, or is put back as far as it can be: what the change kept in the file only to be put back goes
   *  (a stand-in that holds a group open, structure.ts). `aside` says it while it is there. */
  landed?: () => void;
  aside?: () => string | null;
}

/** The id of every node the batch made, by every change on `changes` that made any (`owns`): one build's layer moved
 *  into another's is the batch's own in both, so a put-back or a cleanup takes it back with the layer that holds it. */
export function batchMade(changes: readonly Change[]): Set<string> {
  const out = new Set<string>();
  for (const c of changes) if (c.owns) for (const n of c.owns) out.add(n.id);
  return out;
}

/** `c` went with its node: one the batch did not make, removed from the file (node-lookup.ts removedWith). */
const wentWithNode = (c: Change): boolean => !c.made && c.on !== undefined && removedWith(c.on);

/** `c` made nodes and every one is removed (taken back with a layer of the batch that held it, or deleted by the
 *  designer): nothing of it is in the file, as before the batch, and its put-back would take back nothing. It is never
 *  said to stay. */
const asBefore = (c: Change): boolean => c.made === true && !!c.owns && c.owns.length > 0 && c.owns.every(removedWith);

/** What a reply says of a change that went with its node (or of a made one deleted whole): what it was, and that none
 *  of it stays — or, for a made one, what it left outside its nodes that does (Change.leaves: a section it grew). */
export const goneSentence = (c: Change): string => {
  const left = c.made ? leftBehind(c) : null;
  if (left) return c.what + " was deleted from the file while the batch ran, but " + left;
  return c.what + (c.made ? " was deleted from the file while the batch ran, so none of it stays" : " went with that layer: it was deleted from the file while the batch ran, so none of it stays");
};
/** What `c` left outside its nodes that is still in the file (Change.leaves), or null. */
const leftBehind = (c: Change): string | null => (c.leaves ? c.leaves() : null);
/** `c` went with its nodes but left something of it in the file (a section it grew, still that size): the put-back
 *  that found it so did not leave the file as it was before the batch, and says so (writes.ts putBack). */
export const leftSomething = (c: Change): boolean => c.made === true && leftBehind(c) !== null;

/** `changes` that stay in the file when none is put back (the plugin changes nothing more once "Allow edits" is off):
 *  every one but those that went with their node, and the made ones deleted whole (asBefore). */
export function staying(changes: readonly Change[]): { stays: Change[]; gone: Change[] } {
  const gone = (c: Change): boolean => wentWithNode(c) || asBefore(c);
  return { stays: changes.filter((c) => !gone(c)), gone: changes.filter(gone) };
}

/** The rows of `changes` as a reply lists what was put back: each change's own row, but the layers one patchWhere
 *  changed as one `{matched: n}` row, so the reply does not grow with its matches. */
export function restoredRows(changes: readonly Change[]): AppliedWrite[] {
  const out: AppliedWrite[] = [];
  const rows = new Map<object, AppliedWrite>();
  for (const c of changes) {
    if (!c.group) { out.push(c.applied); continue; }
    const row = rows.get(c.group);
    if (row) { row.matched = (row.matched || 0) + 1; continue; }
    const fresh: AppliedWrite = { matched: 1 };
    rows.set(c.group, fresh);
    out.push(fresh);
  }
  return out;
}
/** One put-back of a batch, shared by the restores it runs (newest first): the parts of a layer a newer change found
 *  the designer has changed since, by layer (a section's "width", "height"). An older change of the same part leaves
 *  it as the designer made it too, and does not say it again — the one sentence is the newer change's. */
export interface RestorePass {
  kept: Map<object, Set<string>>;
  /** what the changes put back so far left, by layer and part, and what they had found there: the write's own, not the
   *  designer's, to an older change of the same part (kept.ts; a put-back Figma does not take exactly must not read as an
   *  edit), where that one left what they found. Else the designer changed it in between, and it is theirs */
  left: Map<object, Map<string, { v: string; was: string }>>;
  /** …and each text they put back (text-merge.ts) */
  texts: Map<object, { v: TextNow; was: TextNow }>;
  /** whether a layer's place or side `key` is where the batch or Figma's layout left it as the put-back started (around.ts).
   *  A later op can move what an earlier one set, which is then no edit of the designer's */
  ours?: (on: object, key: string) => boolean;
}
export const newRestorePass = (): RestorePass => ({ kept: new Map(), left: new Map(), texts: new Map() });

/** A restore stopped because the designer turned "Allow edits" off while it ran: what it had not put back stays. */
export class RestoreStopped extends Error {}

/** Undo `changes`, newest first. Returns the ones undone, a sentence for each that could not be, the ones that went with
 *  their node (`gone`: its layer was deleted while the batch ran, before its turn or at any put-back's await, its own
 *  or a later one's, so decided once all are done; nothing of it stays, and it is neither called undone nor "could not
 *  be undone"), and what stays: every change neither undone nor gone, which a reply lists as applied. One undone but for
 *  a part it left as the designer has since made it (a section side they resized) is undone, its sentence with the
 *  others. `whole`: every change went back, or with its layer, but for such parts. `around`: the layers the batch moved beside
 *  what it set, put back once every change is. `allowed` is asked before each: once the designer has turned "Allow edits" off, the plugin changes nothing
 *  more, not even to undo its own work, and the rest are reported as kept. */
export async function restoreChanges(changes: readonly Change[], allowed: () => boolean, around: Around | null = null): Promise<{ restored: Change[]; failed: Note[]; gone: Change[]; stays: Change[]; whole: boolean }> {
  const restored: Change[] = [];
  const failures: Array<[Change, string]> = [];
  let stop: { rest: Change[]; tail: string } | null = null;
  const left = [...changes].reverse();
  const ours = batchMade(changes);
  const pass = newRestorePass();
  // Undone, but for a part the designer has changed since or that is not quite back (a restore's notes): said with what could not be.
  const notes: Array<[Change, Note]> = [];
  const put = async (c: Change): Promise<void> => {
    const note = await c.restore(allowed, ours, pass);
    restored.push(c);
    for (const n of note || []) notes.push([c, n]);
  };
  const undo = (c: Change, e: unknown): string => "could not undo " + c.what + " (" + errMsg(e) + ")";
  if (around && allowed()) { around.begin(); pass.ours = (on, key) => around.owns(on, key); }
  for (const [i, c] of left.entries()) {
    if (!allowed()) { stop = { rest: left.slice(i), tail: "" }; break; }
    if (wentWithNode(c)) continue; // gone already: classified below
    try { await put(c); } catch (e) {
      if (e instanceof RestoreStopped) { stop = { rest: left.slice(i), tail: " (in part, for " + c.what + ")" }; break; }
      failures.push([c, undo(c, e)]);
    }
  }
  // A made layer refused for what it held (node-lookup.ts takeBack) may hold nothing else once the older changes went
  // back (a layer the batch moved, put back where it was): each is tried again until none more goes, so what the reply
  // says stays, and why, is the file as the put-back left it. Only made ones: a take-back changes nothing when it throws.
  // "Allow edits" turned off before one was tried again since the last that went: its reason may no longer be true, so
  // it is not given; it stays because the put-back stopped, and is counted with what else stays for that.
  for (let more = !stop; more;) {
    more = false;
    const tried = new Set<Change>();
    for (const f of failures) {
      const c = f[0];
      if (!c.made || wentWithNode(c)) continue;
      if (!allowed()) { stop = { rest: [], tail: "" }; break; }
      try { await put(c); failures.splice(failures.indexOf(f), 1); more = true; break; } catch (e) {
        if (e instanceof RestoreStopped) { stop = { rest: [], tail: "" }; break; }
        tried.add(c);
        f[1] = undo(c, e);
      }
    }
    if (stop) {
      const untried = failures.filter(([c]) => c.made && !wentWithNode(c) && !tried.has(c));
      for (const u of untried) failures.splice(failures.indexOf(u), 1);
      stop.rest = untried.map(([c]) => c);
    }
  }
  // Last, with every change back: the layers the batch moved beside what it set (around.ts).
  const sides: Note[] = [];
  if (around && !stop) {
    try { const { kept, lost } = await around.putBack(allowed, pass); sides.push(...kept, ...lost.filter((x) => !failures.some(([, s]) => s.indexOf(x.replace(" could not be put back", "")) >= 0)).map(notQuite)); } catch (e) {
      sides.push(notQuite(e instanceof RestoreStopped ? "'Allow edits' was turned off before every layer the batch moved was back in its place" : "not every layer the batch moved could be put back in its place (" + errMsg(e) + ")"));
    }
  }
  // What a change kept in the file only to be put back goes now, whatever became of the change (its layer deleted
  // meanwhile, its put-back refused). Not once "Allow edits" is off: it is said then (Change.aside).
  if (allowed()) letGo(changes);
  // Gone or not is decided once every put-back is done: a node can be deleted at any put-back's await, its own (after it
  // was put back, or one that threw) or a later one's. One removed by now took with it what was set on it, and what was
  // put back on it: it is gone, neither restored, nor "could not undo", nor applied.
  // A made one not put back (refused, or not reached once "Allow edits" was off) whose every node is removed by now
  // (taken back with a layer of the batch that held it, or deleted) is as its put-back would have left it: put back,
  // never "could not undo", never said to stay — unless it changed something outside its nodes that is still there (a
  // section it grew): then it went, and what it left is said with it (goneSentence).
  const notBack = left.filter((c) => restored.indexOf(c) < 0 && asBefore(c));
  // A change on a layer the batch made itself, put back before the layer was taken back, went back: nobody deleted it.
  const own = (c: Change): boolean => restored.indexOf(c) >= 0 && c.on !== undefined && ours.has(c.on.id);
  const gone = left.filter((c) => (wentWithNode(c) && !own(c)) || (notBack.indexOf(c) >= 0 && leftBehind(c) !== null));
  const back = notBack.filter((c) => gone.indexOf(c) < 0);
  restored.push(...back);
  const settled = new Set([...gone, ...back]);
  const isGone = new Set(gone);
  // What could not be undone and what was undone but for the designer's part, newest first as the put-back ran them; a
  // note of one that went with its node since is not said (nothing of it is left).
  const failed = failures.filter(([c]) => !settled.has(c)).map(([c, s]): [Change, Note] => [c, notQuite(s)]).concat(notes.filter(([c]) => !isGone.has(c)))
    .sort((a, b) => left.indexOf(a[0]) - left.indexOf(b[0])).map(([, s]) => s).concat(sides);
  // Not put back ("Allow edits" turned off): the ones that did not go with their node stay applied, and are counted.
  const kept = stop ? stop.rest.filter((c) => !settled.has(c)) : [];
  if (stop && kept.length) failed.push(notQuite("'Allow edits' was turned off while the batch was being put back, so " + countChanges(kept).replace(/ earlier /g, " ") + " stay applied" + stop.tail));
  const done = new Set([...restored, ...gone]);
  return { restored: restored.filter((c) => !isGone.has(c)), failed, gone, stays: changes.filter((c) => !done.has(c)), whole: !stop && !failures.some(([c]) => !settled.has(c)) };
}

/** Nothing puts `changes` back from here: what they held in the file for that goes (Change.landed). One Figma refuses to
 *  remove stays, and is said (Change.aside): the batch itself is done, and never fails for it. */
export function letGo(changes: readonly Change[]): void {
  for (const c of changes) if (c.landed) { try { c.landed(); } catch { /* aside says it is there */ } }
}
/** What `changes` still hold in the file only to be put back, said. */
export const asideOf = (changes: readonly Change[]): string[] => changes.map((c) => (c.aside ? c.aside() : null)).filter((x): x is string => x !== null);

/** "1 earlier variable mode change", "2 earlier created trees and 1 earlier variable mode change": `changes` counted
 *  by kind, in first-seen order. */
export function countChanges(changes: readonly Change[]): string {
  const counts = new Map<string, number>();
  for (const c of changes) counts.set(c.kind, (counts.get(c.kind) || 0) + 1);
  return [...counts].map(([k, n]) => n + " earlier " + k + (n === 1 ? "" : "s")).join(" and ");
}

/** What a batch added to the file besides its changes, which nothing puts back: the library items it imported, the
 *  images it loaded (images.ts makeImages: bytes the file may already hold, so never called new ones). Neither is a
 *  layer; a refusal that came after one says so, to the designer (writes.ts announce) and to the agent (landedResult). */
export interface Landed { imported: number; images: number }

export const hasLanded = (l: Landed): boolean => l.imported > 0 || l.images > 0;
const plural = (n: number, what: string): string => n + " " + what + (n === 1 ? "" : "s");

/** "loaded 1 image file into Figma and imported 2 library items" */
export function landedText(l: Landed): string {
  const parts: string[] = [];
  if (l.images) parts.push("loaded " + plural(l.images, "image file") + " into Figma");
  if (l.imported) parts.push("imported " + plural(l.imported, "library item"));
  return parts.join(" and ");
}

/** The sentence a refusal's error carries in place of "Nothing was changed." once something landed (landedResult). */
export const landedNote = (l: Landed): string => "No layer was changed, but the batch had already " + landedText(l) + ".";

/** The sentence a failure's error ends with once something landed and it says no "Nothing was changed." to replace: an
 *  op failed as it ran (its layers put back, or some kept), or a preview could not all be put back (landedResult). */
export const landedStays = (l: Landed): string => "The batch had already " + landedText(l) + "; that stays.";

/** What a card's runs landed between them (review.ts: its previews, then the run it ends with). A run of the same batch
 *  loads the same images and imports the same items, so the most any run landed, not their sum. */
export function mergeLanded(a: Landed, b: Landed): Landed {
  return { images: Math.max(a.images, b.images), imported: Math.max(a.imported, b.imported) };
}

/**
 * A failure as the agent gets it, once something landed before it (an import, an image): its "Nothing was changed."
 * (or "Nothing in the file was changed.") says what landed instead. One with no such sentence (an op that failed as it
 * ran) gets one: landedNote when no layer stays and none was put back, else landedStays. Anything else — a success, an
 * error that says it already (a batchRefusal given what landed), or nothing landed — is returned as it is, word for word.
 */
export function landedResult(r: WriteResult, l: Landed): WriteResult {
  if (r.ok || !hasLanded(l) || typeof r.error !== "string") return r;
  let error = r.error.replace(/Nothing (in the file )?was changed\./, landedNote(l));
  if (error === r.error && r.error.indexOf(landedText(l)) < 0) {
    const untouched = !r.applied.length && !(r.restored && r.restored.length);
    error = r.error + (/\.$/.test(r.error) ? " " : ". ") + (untouched ? landedNote(l) : landedStays(l));
  }
  return error === r.error ? r : carryKept(r, { ...r, error });
}

/** What the designer is told (writes.ts announce: the window and Figma's toast) of a failure that lists no change as
 *  applied and none as put back, but did not leave the file as it was: a preview put back but for what the designer
 *  changed since (a section side they resized) or what is not quite back, or a batch or a preview whose layer the designer deleted, with what it
 *  left (a section its frame grew, still that size) — never "nothing changed". `lead` starts the sentence that says
 *  what the batch landed too ("Its preview", "It"). Not a field of the reply. */
export interface KeptLine { text: string; lead: string }
export const keptLine = new WeakMap<WriteResult, KeptLine>();
/** `to`, a copy of `from` with more said: still told to the designer as `from` is (keptLine). */
export function carryKept(from: WriteResult, to: WriteResult): WriteResult {
  const k = keptLine.get(from);
  if (k && to !== from) keptLine.set(to, k);
  return to;
}

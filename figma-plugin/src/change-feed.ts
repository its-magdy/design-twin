// The live change feed: what changed in the open file since the plugin started, kept in a bounded ring that the
// bridge's getChanges reads (bridge/src/change-feed.ts has the contract and the summary).
//
// What Figma gives a dynamic-page plugin (measured live): page.on("nodechange") per page and figma.on("stylechange");
// figma.on("documentchange") throws unless every page is loaded first, which this does not do. So the current page is
// subscribed at start and each page that becomes current after it, once each; a page never visited is not watched.
//
// Batches arrive about half a second after the edit. Every read off an event is wrapped: a removed node throws on
// nearly every field, and nothing here may ever throw into Figma or slow a read (a handler only copies a few fields).
import { CHANGE_FEED_CAP, stableStyleId } from "../../bridge/src/change-feed.ts";
import type { ChangeOrigin, ChangeRecord, ChangeType, ChangesReply } from "../../bridge/src/change-feed.ts";
import { isRecord } from "../../bridge/src/json-util.ts";

interface Watched { page: PageNode; pageId: string; name: string; from: number }

const ring: ChangeRecord[] = [];
// A cursor from an earlier plugin session must read as `dropped`, never as a seq of this one (numbering from 0 again
// let an old cursor match a new seq and read as caught up). A cursor leaves the plugin only in a getChanges reply, so
// the session remembers every cursor it handed out (`issued`), and a `since` it never handed out — another session's,
// or a number made up — is `dropped`. That needs nothing stored. Two layers keep an old cursor from even colliding with
// an issued one: a session numbers from a BASE of its start time in ms × 1000 (a safe integer until the year 2255),
// raised above the highest cursor any session saved to clientStorage (HIGH_KEY, best effort: kept as the larger of the
// stored and the new; records that arrive before it loads are shifted, and getChanges waits for the load).
const HIGH_KEY = "changeFeedHighCursor";
let base = 0;
let seq = 0;
let ready: Promise<void> = Promise.resolve();
// the cursors this session handed out that are still worth knowing (none below evictedThrough: those are dropped anyway)
const issued = new Set<number>();
function nextSeq(): number {
  return ++seq;
}
// The highest seq the cap pushed out of the ring: a `since` below it has missed records. (A record folded into a later
// one is superseded, not lost, so it does not count.)
let evictedThrough = 0;
let startedAt = "";
const watched: Watched[] = [];

/** `read()`, or undefined when it throws (a removed node) or is not a string. */
function str(read: () => unknown): string | undefined {
  try {
    const v = read();
    return typeof v === "string" ? v : undefined;
  } catch (e) {
    return undefined;
  }
}
/** `v` as a list of unknowns ([] when it is not a list). */
function listOf(v: unknown): unknown[] {
  const out: unknown[] = [];
  if (Array.isArray(v)) for (let i = 0; i < v.length; i++) out.push(v[i]);
  return out;
}
function strings(v: unknown): string[] {
  const out: string[] = [];
  for (const x of listOf(v)) if (typeof x === "string" && out.indexOf(x) < 0) out.push(x);
  return out;
}
function originOf(v: unknown): ChangeOrigin | undefined {
  return v === "LOCAL" ? "local" : v === "REMOTE" ? "remote" : undefined;
}
const NODE_TYPES: Record<string, ChangeType> = { CREATE: "create", DELETE: "delete", PROPERTY_CHANGE: "change" };
const STYLE_TYPES: Record<string, ChangeType> = { STYLE_CREATE: "create", STYLE_DELETE: "delete", STYLE_PROPERTY_CHANGE: "change" };
function typeOf(table: Record<string, ChangeType>, v: unknown): ChangeType | undefined {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(table, v) ? table[v] : undefined;
}

/** The ids of the scene nodes above `node`, nearest first, stopping at its page (at most 64; every read guarded). */
function ancestorIds(node: Record<string, unknown>): string[] {
  const out: string[] = [];
  try {
    let p: unknown = node.parent;
    while (isRecord(p) && out.length < 64) {
      const cur: Record<string, unknown> = p;
      const t = str(() => cur.type);
      if (t === "PAGE" || t === "DOCUMENT") break;
      const id = str(() => cur.id);
      if (id === undefined) break;
      out.push(id);
      p = cur.parent;
    }
  } catch (e) {
    // a removed node's chain stops where it throws
  }
  return out;
}

function push(r: ChangeRecord): void {
  ring.push(r);
  while (ring.length > CHANGE_FEED_CAP) {
    const out = ring.shift();
    if (out) evictedThrough = out.seq;
  }
}

/** Adds `r`, or folds it into the newest record when that is a change to the same node or style from the same origin
 *  (a drag is dozens of events): the fold takes a new seq at the end, so a cursor past the old one still sees it. */
function record(r: ChangeRecord): void {
  const last = ring[ring.length - 1];
  if (r.type === "change" && last && last.type === "change" && last.kind === r.kind && last.id === r.id && last.origin === r.origin) {
    ring.pop();
    const props = (last.properties || []).slice();
    for (const p of r.properties || []) if (props.indexOf(p) < 0) props.push(p);
    const merged: ChangeRecord = { ...last, ...r, properties: props };
    if (r.name === undefined && last.name !== undefined) merged.name = last.name;
    if (r.parentId === undefined && last.parentId !== undefined) merged.parentId = last.parentId;
    if (r.ancestors === undefined && last.ancestors !== undefined) merged.ancestors = last.ancestors;
    push(merged);
    return;
  }
  push(r);
}

function onNodeChanges(event: unknown, w: Watched): void {
  try {
    if (!isRecord(event) || !Array.isArray(event.nodeChanges)) return;
    const list = listOf(event.nodeChanges);
    const at = new Date().toISOString();
    const page = str(() => w.page.name);
    if (page !== undefined) w.name = page;
    // A create arrives as CREATE + PROPERTY_CHANGE in one batch: the change says nothing a create does not.
    const createdNow = new Map<string, ChangeRecord>();
    for (const c of list) {
      if (!isRecord(c)) continue;
      const type = typeOf(NODE_TYPES, c.type);
      const node = isRecord(c.node) ? c.node : {};
      const id = typeof c.id === "string" ? c.id : str(() => node.id);
      if (type === undefined || id === undefined || id === "__proto__") continue;
      const rec: ChangeRecord = { seq: 0, at, kind: "node", type, id, page: w.name, pageId: w.pageId };
      // A delete's node is removed: its name throws (its type still reads).
      const name = type === "delete" ? undefined : str(() => node.name);
      if (name !== undefined) rec.name = name;
      const nodeType = str(() => node.type);
      if (nodeType !== undefined) rec.nodeType = nodeType;
      const props = type === "change" ? strings(c.properties) : [];
      if (type === "change") rec.properties = props;
      if (type === "create" || props.indexOf("parent") >= 0) {
        const parentId = str(() => { const p = node.parent; return isRecord(p) ? p.id : undefined; });
        if (parentId !== undefined) rec.parentId = parentId;
        // every frame above it ([] straight on the page): a deleted frame takes its children with no record of their
        // own, so the summary needs the chain even where a frame in between never changed
        if (parentId !== undefined) rec.ancestors = ancestorIds(node);
      }
      const origin = originOf(c.origin);
      if (origin) rec.origin = origin;
      const made = createdNow.get(id);
      if (type === "change" && made) {
        if (name !== undefined) made.name = name;
        if (rec.parentId !== undefined) made.parentId = rec.parentId;
        if (rec.ancestors !== undefined) made.ancestors = rec.ancestors;
        continue;
      }
      rec.seq = nextSeq();
      record(rec);
      if (type === "create") { const kept = ring[ring.length - 1]; if (kept) createdNow.set(id, kept); }
    }
  } catch (e) {
    // never into Figma
  }
}

function onStyleChanges(event: unknown): void {
  try {
    if (!isRecord(event) || !Array.isArray(event.styleChanges)) return;
    const list = listOf(event.styleChanges);
    const at = new Date().toISOString();
    for (const c of list) {
      if (!isRecord(c)) continue;
      const type = typeOf(STYLE_TYPES, c.type);
      if (type === undefined || typeof c.id !== "string") continue;
      // The event id's suffix changes on every event for the same style; the part through the comma (the style's own id) stays.
      const rec: ChangeRecord = { seq: 0, at, kind: "style", type, id: stableStyleId(c.id) };
      const style = c.style;
      if (isRecord(style) && type !== "delete") {
        const name = str(() => style.name);
        if (name !== undefined) rec.name = name;
        const styleType = str(() => style.type);
        if (styleType !== undefined) rec.styleType = styleType;
        const key = str(() => style.key);
        if (key !== undefined) rec.styleKey = key;
      }
      if (type === "change") rec.properties = strings(c.properties);
      const origin = originOf(c.origin);
      if (origin) rec.origin = origin;
      rec.seq = nextSeq();
      record(rec);
    }
  } catch (e) {
    // never into Figma
  }
}

/** Subscribes `page`'s nodechange, once per page id. `atStart`: the page current when the feed started. */
function watchPage(page: PageNode, atStart: boolean): void {
  const pageId = str(() => page.id);
  if (pageId === undefined) return;
  for (const w of watched) if (w.pageId === pageId) return;
  const name = str(() => page.name);
  // `from`: where watching began. A page watched later takes a seq of its own (no record has it), so a cursor from
  // before then — even with no record in between — is older, and the page reads as `partial` for it.
  const w: Watched = { page, pageId, name: name === undefined ? "" : name, from: atStart ? seq : nextSeq() };
  page.on("nodechange", (e) => onNodeChanges(e, w));
  watched.push(w);
}

/** Starts the feed: the current page, every page that becomes current later, and the file's styles. Safe to call
 *  once at plugin start; a failure leaves the plugin running with whatever subscribed. */
export function startChangeFeed(): void {
  const now = Date.now();
  startedAt = new Date(now).toISOString();
  base = now * 1000;
  seq = base;
  evictedThrough = base;
  ready = loadHigh();
  try { watchPage(figma.currentPage, true); } catch (e) { console.error("[export] change feed: could not watch the current page:", e); }
  try {
    figma.on("currentpagechange", () => {
      try { watchPage(figma.currentPage, false); } catch (e) { console.error("[export] change feed: could not watch the new page:", e); }
    });
  } catch (e) { console.error("[export] change feed: no currentpagechange:", e); }
  try { figma.on("stylechange", onStyleChanges); } catch (e) { console.error("[export] change feed: no stylechange:", e); }
}

/** Moves this session's numbering above the highest cursor an earlier session handed out (HIGH_KEY), shifting the
 *  records already kept. Never rejects: unreadable storage leaves the start-time base. */
async function loadHigh(): Promise<void> {
  try {
    const stored: unknown = await figma.clientStorage.getAsync(HIGH_KEY);
    if (typeof stored !== "number" || !isFinite(stored) || stored < base) return;
    const shift = stored + 1 - base;
    base += shift;
    seq += shift;
    evictedThrough += shift;
    for (const r of ring) r.seq += shift;
    for (const w of watched) w.from += shift;
  } catch (e) {
    console.error("[export] change feed: could not read the last cursor:", e);
  }
}

/** getChanges as the bridge runs it: after the saved cursor loaded, and the reply's cursor saved (as the larger of the
 *  stored one and this one — another open file shares the storage) before it leaves. A storage failure costs only the
 *  extra layer: `issued` still marks another session's cursor dropped. */
export async function getChanges(since: number | undefined): Promise<ChangesReply> {
  await ready;
  const reply = changesSince(since);
  try {
    const stored: unknown = await figma.clientStorage.getAsync(HIGH_KEY);
    if (typeof stored !== "number" || !isFinite(stored) || stored < reply.cursor) await figma.clientStorage.setAsync(HIGH_KEY, reply.cursor);
  } catch (e) {
    console.error("[export] change feed: could not save the cursor:", e);
  }
  return reply;
}

/** getChanges: the records after `since` (all kept records without it, or with 0), with the cursor to pass next time.
 *  `dropped`: `since` is a cursor this session never handed out (another session's, or made up), older than what the
 *  ring kept, or past this session's cursor. */
export function changesSince(since: number | undefined): ChangesReply {
  const fresh = since === undefined || since === 0;
  const from = fresh ? base : since;
  const first = ring[0];
  const pages: ChangesReply["watching"]["pages"] = [];
  for (const w of watched) {
    const name = str(() => w.page.name);
    if (name !== undefined) w.name = name;
    // partial: first watched after `since`, so its edits between `since` and then were never recorded — re-pull it
    pages.push({ page: w.name, pageId: w.pageId, ...(w.from > from ? { partial: true as const } : {}) });
  }
  const changes: ChangeRecord[] = [];
  for (const r of ring) if (r.seq > from) changes.push({ ...r, ...(r.properties ? { properties: r.properties.slice() } : {}), ...(r.ancestors ? { ancestors: r.ancestors.slice() } : {}) });
  const known = fresh || issued.has(from);
  const dropped = !known || from < base || from < evictedThrough || from > seq;
  // remember this cursor; forget the ones the ring has evicted past (a since below evictedThrough is dropped anyway)
  issued.add(seq);
  issued.forEach((c) => { if (c < evictedThrough) issued.delete(c); });
  return { cursor: seq, oldest: first ? first.seq : seq + 1, dropped, watching: { startedAt, pages }, changes };
}

// The live change feed: what changed in the open file since the plugin started, kept in a bounded ring that the
// bridge's getChanges reads (bridge/src/change-feed.ts has the contract and the summary).
//
// What Figma gives a dynamic-page plugin (measured live): page.on("nodechange") per page and figma.on("stylechange");
// figma.on("documentchange") throws unless every page is loaded first, which this does not do. So the current page is
// subscribed at start and each page that becomes current after it, once each; a page never visited is not watched,
// unless a review card waits on a layer of it that the write removes (watchToo: an edit there is then seen at Apply).
//
// Batches arrive about half a second after the edit. Every read off an event is wrapped: a removed node throws on
// nearly every field, and nothing here may ever throw into Figma or slow a read (a handler only copies a few fields).
import { CHANGE_FEED_CAP, stableStyleId } from "../../bridge/src/change-feed.ts";
import type { ChangeOrigin, ChangeRecord, ChangeType, ChangesReply } from "../../bridge/src/change-feed.ts";
import { isRecord } from "../../bridge/src/json-util.ts";

interface Watched { page: PageNode; pageId: string; name: string; from: number }

const ring: ChangeRecord[] = [];
// A cursor from another plugin session (an earlier one, or another open file's) must read as `dropped`, never as a seq
// of this one. So each session numbers its records from a random BASE below 2^52: another session's cursor falls outside
// base..seq, short of a chance of about (records made) in 4.5e15. Nothing is stored: a saved high-water mark can be
// lost, fail, or be overwritten by another file, and a clock can repeat. Always a safe integer, and never 0 (`since` 0
// is "everything").
let base = 0;
let seq = 0;
function nextSeq(): number {
  return ++seq;
}
// The highest seq the cap pushed out of the ring: a `since` below it has missed records. (A record folded into a later
// one is superseded, not lost, so it does not count.)
let evictedThrough = 0;
let startedAt = "";
const watched: Watched[] = [];
// Library styles seen (stable ids): a delete's event has no style to ask, so one of these is known by its id alone.
const libraryStyles = new Set<string>();
// The file's own styles seen created or deleted this session, by stable id, and whether the records say each one exists.
// Figma often sends no event when Undo removes a new style, or a stray change after its delete (both seen live), so
// getChanges checks these against the file.
// `seq`: that of its last record, to tell an event that came during a check.
interface StyleState { exists: boolean; seq: number; styleType?: string }
const styleStates = new Map<string, StyleState>();
// The check running, if any: the next one starts after it, so none ever acts on lists older than another's.
let checking: Promise<void> = Promise.resolve();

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

/** The ids of the scene nodes above `node`, nearest first, stopping at its page (every read guarded). */
function ancestorIds(node: Record<string, unknown>): string[] {
  const out: string[] = [];
  try {
    let p: unknown = node.parent;
    while (isRecord(p)) {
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

/** Whether a style event is about a library's style, not one of this file's own. The first plugin run after a file loads
 *  gets a STYLE_CREATE for every library style in use (918 in one batch on a large file, measured live), which is no edit.
 *  Four of those carried a style (`remote` true) and 914 carried none, all with origin REMOTE. A collaborator's edit is
 *  REMOTE too, so `origin` alone does not tell: a create with a readable style goes by `remote`, and only a REMOTE create
 *  with no style to read counts as a library's. A collaborator's own create without one was never seen; it would be
 *  left out until the style's next edit. (The create dialog sends LOCAL creates with no style: the file's own.) */
function isLibraryStyle(id: string, type: ChangeType, style: unknown, origin: unknown): boolean {
  let library = libraryStyles.has(id);
  if (type === "delete") {
    libraryStyles.delete(id);
    return library;
  }
  let remote: unknown;
  try { remote = isRecord(style) ? style.remote : undefined; } catch (e) { /* unreadable: as good as no style */ }
  if (typeof remote === "boolean") library = remote;
  else if (type === "create" && origin === "REMOTE") library = true;
  if (library) libraryStyles.add(id); else libraryStyles.delete(id);
  return library;
}

function onStyleChanges(event: unknown): void {
  try {
    if (!isRecord(event) || !Array.isArray(event.styleChanges)) return;
    const list = listOf(event.styleChanges);
    const at = new Date().toISOString();
    for (const c of list) {
      if (!isRecord(c)) continue;
      let type = typeOf(STYLE_TYPES, c.type);
      if (type === undefined || typeof c.id !== "string") continue;
      // The event id's suffix changes on every event for the same style; the part through the comma (the style's own id) stays.
      const id = stableStyleId(c.id);
      const style = c.style;
      if (isLibraryStyle(id, type, style, c.origin)) { styleStates.delete(id); continue; }
      const state = styleStates.get(id);
      // An edit of a style the records say is gone: Redo brought it back with no event, so this is its create.
      if (type === "change" && state && !state.exists && isRecord(style)) type = "create";
      const rec: ChangeRecord = { seq: 0, at, kind: "style", type, id };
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
      if (type !== "change" || state) {
        const now: StyleState = { exists: type !== "delete", seq: rec.seq };
        const styleType = rec.styleType !== undefined ? rec.styleType : state && state.styleType;
        if (styleType !== undefined) now.styleType = styleType;
        styleStates.set(id, now);
      }
    }
  } catch (e) {
    // never into Figma
  }
}

/** The file's own styles by stable id, and whether a style of `styleType` that is not among them is surely gone: only
 *  when the list it would be in was read. A style whose type no event said could be in any list, so all must be. */
async function localStyles(): Promise<{ found: Map<string, BaseStyle>; surelyGone: (styleType: string | undefined) => boolean }> {
  const found = new Map<string, BaseStyle>();
  const read = new Set<string>();
  // One a runtime lacks counts as read and empty: it has no styles of that kind.
  const list = async (type: string, get: () => Promise<BaseStyle[]>): Promise<void> => {
    try {
      const styles = await get();
      for (const s of styles) found.set(stableStyleId(s.id), s);
      read.add(type);
    } catch (e) {
      // not read: nothing of this type is taken as gone
    }
  };
  // By list, not by id: a deleted style can still resolve by id.
  const all: Array<[string, () => Promise<BaseStyle[]>]> = [
    ["PAINT", () => figma.getLocalPaintStylesAsync()],
    ["TEXT", () => figma.getLocalTextStylesAsync()],
    ["EFFECT", () => figma.getLocalEffectStylesAsync()],
    ["GRID", async () => figma.getLocalGridStylesAsync ? figma.getLocalGridStylesAsync() : []],
    ["CUSTOM_ANIMATION", async () => figma.getLocalCustomAnimationStylesAsync ? figma.getLocalCustomAnimationStylesAsync() : []],
  ];
  await Promise.all(all.map(([type, get]) => list(type, get)));
  return { found, surelyGone: (t) => (t !== undefined && all.some(([type]) => type === t) ? read.has(t) : read.size === all.length) };
}

/** Records what Figma sent no event for: a style created this session that is gone (Undo), or one deleted that is back
 *  (Redo, or Undo of the delete). Each is a new record at the end, so a cursor from after the create sees it too. An
 *  event for the same thing that comes after all is recorded as well: a second delete says nothing untrue. */
async function checkStyles(): Promise<void> {
  if (!styleStates.size) return;
  const before = new Map<string, number>();
  styleStates.forEach((s, id) => before.set(id, s.seq));
  const { found, surelyGone } = await localStyles();
  const at = new Date().toISOString();
  before.forEach((seen, id) => {
    const state = styleStates.get(id);
    // an event came while the lists were read: they may be older than it
    if (!state || state.seq !== seen) return;
    const style = found.get(id);
    // its type, for when it is gone: the create dialog's events do not say it
    const listedType = style && str(() => style.type);
    if (listedType !== undefined) state.styleType = listedType;
    if (state.exists === (style !== undefined) || (!style && !surelyGone(state.styleType))) return;
    const rec: ChangeRecord = { seq: nextSeq(), at, kind: "style", type: style ? "create" : "delete", id };
    if (style) {
      const name = str(() => style.name), key = str(() => style.key);
      if (name !== undefined) rec.name = name;
      if (listedType !== undefined) rec.styleType = listedType;
      if (key !== undefined) rec.styleKey = key;
    }
    record(rec);
    state.exists = style !== undefined;
    state.seq = rec.seq;
  });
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
  startedAt = new Date().toISOString();
  base = 1 + Math.floor(Math.random() * 2 ** 52);
  seq = base;
  evictedThrough = base;
  try { watchPage(figma.currentPage, true); } catch (e) { console.error("[export] change feed: could not watch the current page:", e); }
  try {
    figma.on("currentpagechange", () => {
      try { watchPage(figma.currentPage, false); } catch (e) { console.error("[export] change feed: could not watch the new page:", e); }
    });
  } catch (e) { console.error("[export] change feed: no currentpagechange:", e); }
  try { figma.on("stylechange", onStyleChanges); } catch (e) { console.error("[export] change feed: no stylechange:", e); }
}

/** Watch `page` too, if it is not watched yet (a card waits on layers of it). */
export function watchToo(page: PageNode): void {
  try { watchPage(page, false); } catch (e) { console.error("[export] change feed: could not watch a page:", e); }
}
/** Where the feed is now, for touchedSince. */
export const feedNow = (): number => seq;
/** Whether more has changed since `since` (feedNow) than the feed keeps: touchedSince then answers true for every layer,
 *  as it cannot say which were among it. */
export const feedOverran = (since: number): boolean => evictedThrough > since;
/** Whether a layer of `ids` was changed or removed after `since` (feedNow), said by an event that came at `from` (ms) or
 *  later: whatever the field, the ones no plugin can read included. Too much since then for the ring to say: true. */
export function touchedSince(since: number, from: number, ids: ReadonlySet<string>): boolean {
  if (evictedThrough > since) return true;
  return ring.some((r) => r.seq > since && r.kind === "node" && r.type !== "create" && ids.has(r.id) && Date.parse(r.at) >= from);
}

/** getChanges: the records after `since` (all kept records without it, or with 0), with the cursor to pass next time.
 *  `dropped`: `since` is outside this session's numbers (another session's cursor), or older than what the ring kept.
 *  The styles are checked against the file first (checkStyles); a check that fails leaves the records as they are. */
export async function getChanges(since: number | undefined): Promise<ChangesReply> {
  const newest = seq; // before the check adds any: no cursor past it was ever handed out
  checking = checking.then(checkStyles).catch((e) => { console.error("[export] change feed: could not check the styles:", e); });
  await checking;
  const from = since === undefined || since === 0 ? base : since;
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
  const dropped = from < base || from < evictedThrough || from > newest;
  return { cursor: seq, oldest: first ? first.seq : seq + 1, dropped, watching: { startedAt, pages }, changes };
}

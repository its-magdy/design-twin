// change-feed.ts — the live change feed's contract and its summary.
//
// The plugin (figma-plugin/src/change-feed.ts) keeps a bounded ring of what changed in the open file since it
// started: Figma's nodechange events for every page that has been the current page (and for one a waiting review card
// removes a layer on, from when the card went up), and its stylechange events.
// `getChanges {since?}` hands back the records after a cursor; the CLI (`dtwin --changes`) and the MCP tool
// (figma_get_changes) add summarizeChanges' coalesced view, which is what a "re-pull only what changed" consumer reads.
//
// Measured limits (real Figma, documentAccess "dynamic-page"), said again in the docs:
//   - only a page that has been the current page since the plugin started is watched, or one a review card that
//     removes a layer on it has waited on (figma.on("documentchange") throws in incremental mode unless every page is
//     loaded first, which is too heavy to do on start);
//   - nothing from before the plugin started;
//   - a library's styles are left out (Figma sends a "create" for each as it loads), so only this file's own are here;
//   - a deleted node's own record names nothing (its name no longer reads), and the children deleted with it get no
//     record of their own; a child added to a frame gets a record, its parent does not;
//   - a style event's id (`S:<hash>,<n>:<n>`) changes its suffix on every event: a style record's `id` is the part
//     up to and including the comma (the style's own id), the one part that stays;
//   - Figma often sends no event when Undo removes a new style: getChanges checks the styles created or deleted since
//     the plugin started against the file, and adds the missing "delete" (or "create", when one is back) itself, with no
//     `origin`.
//
// Pure and dependency-free: the plugin imports its types, and the bridge its summary.

/** Who made the change: this Figma client ("local", the designer here or this plugin's own writes) or a collaborator. */
export type ChangeOrigin = "local" | "remote";
export type ChangeKind = "node" | "style";
export type ChangeType = "create" | "change" | "delete";

/** One normalized change. Node records come from a page's nodechange, style records from stylechange. Every field but
 *  seq/at/kind/type/id is read defensively and absent when Figma would not say (a removed node's name throws). */
export interface ChangeRecord {
  /** grows by one per record from the session's own random base; a cursor is the newest seq seen */
  seq: number;
  /** when the plugin recorded it (ISO) */
  at: string;
  kind: ChangeKind;
  type: ChangeType;
  /** the node id; for a style, the stable part of the event id (up to and including the comma: the style's own id) */
  id: string;
  /** the layer or style name, when readable (never on a delete) */
  name?: string;
  /** node records: the node's type (still readable on a removed node) */
  nodeType?: string;
  /** node records: the page the change happened on */
  page?: string;
  pageId?: string;
  /** node records: the parent's id, on a create and on a change that moved the node ("parent" in properties) */
  parentId?: string;
  /** node records, with parentId: the id of every frame above it, nearest first, up to its page ([] straight on the
   *  page). A deleted frame takes its children with no record of their own, so the summary checks the whole chain */
  ancestors?: string[];
  /** style records: PAINT | TEXT | EFFECT | GRID */
  styleType?: string;
  /** style records: the style's key, when readable */
  styleKey?: string;
  /** a change: the properties Figma said changed (consecutive changes to one node fold into one record, unioned) */
  properties?: string[];
  /** absent when Figma did not say, as on a style record the plugin added itself because no event came */
  origin?: ChangeOrigin;
}

export interface ChangesWatching {
  /** when the plugin started watching (ISO): a different value from the last call means the plugin restarted */
  startedAt: string;
  /** the pages watched: each one that has been the current page since then. `partial`: first watched AFTER the
   *  `since` asked about, so its edits between that cursor and then were never recorded — re-pull that page. */
  pages: Array<{ page: string; pageId: string; partial?: true }>;
}

/** getChanges' reply. */
export interface ChangesReply {
  /** the newest seq (the session's base before any change): pass it back as `since` */
  cursor: number;
  /** the seq of the oldest record kept (cursor + 1 when none is kept) */
  oldest: number;
  /** records after `since` were dropped from the ring (it holds CHANGE_FEED_CAP), or `since` is not one of this plugin
   *  session's numbers (the plugin restarted, or it is another file's): changes were missed, so re-pull what you
   *  depend on */
  dropped: boolean;
  watching: ChangesWatching;
  /** the records after `since` (every record kept, without it), oldest first */
  changes: ChangeRecord[];
}

/** How many records the plugin keeps. */
export const CHANGE_FEED_CAP = 1000;

/** A style event id's stable part: `S:<hash>,20:12` → `S:<hash>,` (the suffix changes on every event). Kept through
 *  the comma: that is the style's own id (`style.id`), as the design-system export and figma_write's replies spell it
 *  (seen live), so a record joins to them. */
export function stableStyleId(eventId: string): string {
  const at = eventId.indexOf(",");
  return at < 0 ? eventId : eventId.slice(0, at + 1);
}

export interface SummaryNode {
  id: string;
  name?: string;
  nodeType?: string;
  page?: string;
  pageId?: string;
  parentId?: string;
}
export interface ChangedNode extends SummaryNode {
  properties: string[];
}
export interface SummaryStyle {
  id: string;
  name?: string;
  styleType?: string;
  styleKey?: string;
}
export interface ChangedStyle extends SummaryStyle {
  properties: string[];
}
export interface ChangeSummary {
  /** nodes that did not exist before the window and do at its end (a parent add: re-pull `parentId`) */
  created: SummaryNode[];
  /** nodes that existed before the window and do not at its end (their children went with them, unnamed) */
  deleted: SummaryNode[];
  /** nodes that existed throughout, with every property changed in the window */
  changed: ChangedNode[];
  /** nodes created and deleted inside the window: in no list above */
  transient: number;
  styles: { created: SummaryStyle[]; changed: ChangedStyle[]; deleted: SummaryStyle[]; transient: number };
}

interface Acc {
  first: ChangeType;
  last: ChangeType;
  props: string[];
  rec: ChangeRecord;
  name?: string;
  nodeType?: string;
  page?: string;
  pageId?: string;
  parentId?: string;
  ancestors?: string[];
  /** seq of the record parentId and ancestors came from: which of two nodes' places is the newer */
  placedAt: number;
  styleType?: string;
  styleKey?: string;
}

/**
 * The records coalesced per node and per style, by what they did across the window: created (absent before, present
 * after), deleted (present before, absent after), changed (present throughout; properties unioned), or transient
 * (created and deleted inside it). A field comes from the LAST record that had it, so a deleted node keeps the name an
 * earlier record read. Order: each id where it first appears. Records are taken in seq order whatever order they come in.
 */
export function summarizeChanges(changes: readonly ChangeRecord[]): ChangeSummary {
  const sorted = changes.slice().sort((a, b) => a.seq - b.seq);
  const byKey = new Map<string, Acc>();
  for (const r of sorted) {
    const key = r.kind + "\u0000" + r.id;
    let a = byKey.get(key);
    if (!a) { a = { first: r.type, last: r.type, props: [], rec: r, placedAt: 0 }; byKey.set(key, a); }
    a.last = r.type;
    if (r.properties) for (const p of r.properties) if (a.props.indexOf(p) < 0) a.props.push(p);
    if (r.name !== undefined) a.name = r.name;
    if (r.nodeType !== undefined) a.nodeType = r.nodeType;
    if (r.page !== undefined) a.page = r.page;
    if (r.pageId !== undefined) a.pageId = r.pageId;
    if (r.parentId !== undefined) {
      a.parentId = r.parentId;
      a.placedAt = r.seq;
      if (r.ancestors) a.ancestors = r.ancestors; else delete a.ancestors;
    }
    if (r.styleType !== undefined) a.styleType = r.styleType;
    if (r.styleKey !== undefined) a.styleKey = r.styleKey;
  }
  // Figma removes a deleted frame's children with no record of their own (seen live), so a node with a frame above it
  // gone at the window's end is gone too: a child made and then removed with its frame is transient, not "created".
  // The frames above are its recorded `ancestors` (one in between may have no record at all), until one of them was
  // itself moved later: from there on that frame's own, newer, chain counts. (No `ancestors`: parent by parent.)
  const nodeAcc = (id: string): Acc | undefined => byKey.get("node\u0000" + id);
  const goneAtEnd = (a: Acc): boolean => {
    const seen = new Set<Acc>();
    let cur: Acc | undefined = a;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (cur.last === "delete") return true;
      const chain: string[] = cur.ancestors ?? (cur.parentId === undefined ? [] : [cur.parentId]);
      let next: Acc | undefined;
      for (const id of chain) {
        const up = nodeAcc(id);
        if (!up) continue;
        if (up.last === "delete") return true;
        if (!cur.ancestors || up.placedAt > cur.placedAt) { next = up; break; }
      }
      cur = next;
    }
    return false;
  };
  const out: ChangeSummary = { created: [], deleted: [], changed: [], transient: 0, styles: { created: [], changed: [], deleted: [], transient: 0 } };
  for (const a of byKey.values()) {
    const before = a.first !== "create";
    const after = a.rec.kind === "node" ? !goneAtEnd(a) : a.last !== "delete";
    const id = a.rec.id;
    if (a.rec.kind === "node") {
      const n: SummaryNode = { id };
      if (a.name !== undefined) n.name = a.name;
      if (a.nodeType !== undefined) n.nodeType = a.nodeType;
      if (a.page !== undefined) n.page = a.page;
      if (a.pageId !== undefined) n.pageId = a.pageId;
      if (a.parentId !== undefined && after) n.parentId = a.parentId;
      if (!before && after) out.created.push(n);
      else if (before && !after) out.deleted.push(n);
      else if (!before && !after) out.transient++;
      else out.changed.push({ ...n, properties: a.props });
    } else {
      const s: SummaryStyle = { id };
      if (a.name !== undefined) s.name = a.name;
      if (a.styleType !== undefined) s.styleType = a.styleType;
      if (a.styleKey !== undefined) s.styleKey = a.styleKey;
      if (!before && after) out.styles.created.push(s);
      else if (before && !after) out.styles.deleted.push(s);
      else if (!before && !after) out.styles.transient++;
      else out.styles.changed.push({ ...s, properties: a.props });
    }
  }
  return out;
}

/** What a front-end returns for one getChanges: the reply with its summary, `changes` kept only when it fits. */
export interface ChangesView {
  cursor: number;
  oldest: number;
  dropped: boolean;
  watching: ChangesWatching;
  summary: ChangeSummary;
  changes?: ChangeRecord[];
  /** set when `changes` (or part of `summary`) was left out to fit a size limit */
  omitted?: { changes: number; summary?: { created: number; deleted: number; changed: number; styles: number }; pages?: number };
  note?: string;
}

/** What is left of a view under a limit too small for even its counts: the cursor to go on from, and `dropped`, always
 *  true — nothing says what changed, so re-pull what you depend on. */
export interface BareChanges { cursor: number; dropped: true }

/** The front-end view of a reply: the summary always, the raw records when they fit. */
export function changesView(r: ChangesReply): ChangesView {
  return { cursor: r.cursor, oldest: r.oldest, dropped: r.dropped, watching: r.watching, summary: summarizeChanges(r.changes), changes: r.changes };
}

/**
 * `view` shrunk until `fits` says yes, for a caller with a hard size limit (an MCP reply inlined into the context):
 * first without the raw `changes` (the summary says everything a re-pull needs), then with the summary's lists cut to
 * their first entries, halving until it fits. What was left out is counted in `omitted`; the cursor never changes, so
 * the loop goes on. Last, BareChanges: about 40 characters, whatever was in the view. Returns `view` itself when it
 * already fits.
 */
export function fitChangesView(view: ChangesView, fits: (v: ChangesView) => boolean): ChangesView | BareChanges {
  if (fits(view)) return view;
  const total = view.changes ? view.changes.length : 0;
  const lean: ChangesView = { cursor: view.cursor, oldest: view.oldest, dropped: view.dropped, watching: view.watching, summary: view.summary,
    omitted: { changes: total },
    note: "the raw records are over the size limit: `summary` lists every node and style to re-pull (`dtwin changes` prints the records)" };
  if (fits(lean)) return lean;
  const s = view.summary;
  const longest = Math.max(s.created.length, s.deleted.length, s.changed.length, s.styles.created.length + s.styles.changed.length + s.styles.deleted.length);
  for (let keep = Math.floor(longest / 2); ; keep = Math.floor(keep / 2)) {
    const cut: ChangeSummary = {
      created: s.created.slice(0, keep), deleted: s.deleted.slice(0, keep), changed: s.changed.slice(0, keep), transient: s.transient,
      styles: { created: s.styles.created.slice(0, keep), changed: s.styles.changed.slice(0, keep), deleted: s.styles.deleted.slice(0, keep), transient: s.styles.transient },
    };
    const styles = s.styles.created.length + s.styles.changed.length + s.styles.deleted.length;
    const cutStyles = cut.styles.created.length + cut.styles.changed.length + cut.styles.deleted.length;
    const out: ChangesView = { ...lean, summary: cut,
      omitted: { changes: total, summary: { created: s.created.length - cut.created.length, deleted: s.deleted.length - cut.deleted.length, changed: s.changed.length - cut.changed.length, styles: styles - cutStyles } },
      note: "over the size limit even as a summary: the first entries of each list are here, the rest counted in `omitted` — re-pull the pages in `watching.pages`, or read everything with `dtwin changes`" };
    if (fits(out)) return out;
    if (keep === 0) {
      // Not even empty lists fit: the watched pages go too (counted), leaving the cursor, the flags and the counts.
      const pages = view.watching.pages.length;
      const omitted = { changes: total, pages, ...(out.omitted && out.omitted.summary ? { summary: out.omitted.summary } : {}) };
      const counts: ChangesView = { ...out, watching: { startedAt: view.watching.startedAt, pages: [] }, omitted,
        note: "over the size limit even without the summary's entries: the watched pages are counted in `omitted` too — re-pull what you depend on, or read everything with `dtwin changes`" };
      return fits(counts) ? counts : { cursor: view.cursor, dropped: true };
    }
  }
}

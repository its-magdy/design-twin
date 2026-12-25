// The live change feed, plugin side (figma-plugin/src/change-feed.ts): what it subscribes to at start and on a page
// change, the records it keeps from batches in the shapes Figma sends (seen live), the ring's cap and `dropped`,
// `since`, and getChanges through the bridge handler. The summary over the records is test/change-feed.test.ts.
import { ok } from "../assert.ts";
import { replyShapeError } from "../../bridge/src/commands.ts";
import { CHANGE_FEED_CAP, summarizeChanges, type ChangesReply } from "../../bridge/src/change-feed.ts";
import { childAdded, fakeWorld, markRemoved, nodeChanged, nodeCreated, nodeDeleted, styleEvent, type FakeNode, type World } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";

const isChangesReply = (r: unknown): r is ChangesReply => replyShapeError("getChanges", r) === null;

/** getChanges through main.ts's bridge message, as the CLI and the MCP server send it. */
let asks = 0;
async function changes(w: World, args: Record<string, unknown> = {}): Promise<ChangesReply> {
  const id = "cf" + ++asks; // its own, so two at once each read their own reply
  const posted = await w.send({ type: "bridge", id, cmd: "getChanges", args });
  const reply = posted.find((m) => m.type === "bridge-result" && m.id === id);
  if (!reply || reply.ok !== true) throw new Error("getChanges failed: " + String(reply && reply.error));
  if (!isChangesReply(reply.result)) throw new Error("getChanges answered " + replyShapeError("getChanges", reply.result));
  return reply.result;
}
async function refusal(w: World, args: unknown): Promise<string> {
  const posted = await w.send({ type: "bridge", id: "cf", cmd: "getChanges", args });
  const reply = posted.find((m) => m.type === "bridge-result");
  return reply && reply.ok === false ? String(reply.error) : "";
}

function fileWith(clientStorage: Record<string, unknown>): { w: World; home: FakeNode & { selection: FakeNode[] }; other: FakeNode & { selection: FakeNode[] }; frame: FakeNode } {
  const frame: FakeNode = { type: "FRAME", name: "Card", id: "5:1", visible: true, children: [] };
  const home = { type: "PAGE", name: "Home", id: "0:1", selection: [], children: [frame] };
  const other = { type: "PAGE", name: "Settings", id: "0:2", selection: [], children: [] };
  frame.parent = home;
  const w = fakeWorld({ currentPage: home, pages: [home, other], nodes: { "5:1": frame }, clientStorage });
  return { w, home, other, frame };
}
const file = () => fileWith({});
/** A file with a colour style "aa" to put in its list (create, Redo) and take out (delete, Undo). */
function styleFile() {
  const { w } = file();
  const st: FakeNode = { type: "PAINT", name: "Brand/New", id: "S:aa,", key: "aa", remote: false };
  return { w, st,
    on: (s: FakeNode): void => { w.scene.localStyles.paint.push(s); },
    off: (s: FakeNode): void => { w.scene.localStyles.paint = w.scene.localStyles.paint.filter((x) => x !== s); } };
}
const styles = (r: ChangesReply) => summarizeChanges(r.changes).styles;

export const cases: Case[] = [{
  name: "at start: the current page's nodechange and figma's stylechange + currentpagechange, never documentchange",
  async run() {
    const { w, home, other } = file();
    ok("the current page has one nodechange handler", w.events.pageHandlers(home) === 1);
    ok("another page has none yet", w.events.pageHandlers(other) === 0);
    ok("stylechange and currentpagechange are registered once each", w.events.count("stylechange") === 1 && w.events.count("currentpagechange") === 1);
    ok("documentchange is not (it throws for a dynamic-page plugin)", w.events.count("documentchange") === 0);
    const r = await changes(w);
    ok("an empty feed: the cursor is the session's base (a safe integer, never 0), oldest one past it, nothing dropped",
      Number.isSafeInteger(r.cursor) && r.cursor > 0 && r.oldest === r.cursor + 1 && r.dropped === false && r.changes.length === 0);
    ok("since 0 is the whole session, not an old cursor", (await changes(w, { since: 0 })).dropped === false);
    ok("watching: the start time and the current page", !isNaN(Date.parse(r.watching.startedAt)) && JSON.stringify(r.watching.pages) === JSON.stringify([{ page: "Home", pageId: "0:1" }]));
  },
}, {
  name: "a page change subscribes the new page once; going back subscribes nothing twice",
  async run() {
    const { w, home, other } = file();
    w.events.setCurrentPage(other);
    ok("the new page is subscribed", w.events.pageHandlers(other) === 1);
    w.events.setCurrentPage(home);
    w.events.setCurrentPage(other);
    ok("back and forth: still one handler per page", w.events.pageHandlers(home) === 1 && w.events.pageHandlers(other) === 1);
    const kid: FakeNode = { type: "RECTANGLE", name: "Toggle", id: "8:1", visible: true, parent: other };
    w.events.nodeChanges(other, nodeCreated(kid));
    const r = await changes(w);
    ok("watching lists both pages in the order they were visited", r.watching.pages.map((p) => p.pageId).join() === "0:1,0:2");
    ok("a change on the second page carries that page", r.changes[0]?.page === "Settings" && r.changes[0]?.pageId === "0:2");
    ok("the page watched since the start is not partial; the one first watched later is (its earlier edits went unrecorded)",
      r.watching.pages[0]?.partial === undefined && r.watching.pages[1]?.partial === true);
    const later = await changes(w, { since: r.cursor });
    ok("a cursor from after both were watched: neither is partial", later.watching.pages.every((p) => p.partial === undefined));
  },
}, {
  name: "the measured batches become records: create (one, not two), rename, fill, resize, child add, delete",
  async run() {
    const { w, home, frame } = file();
    const made: FakeNode = { type: "FRAME", name: "Watch me", id: "20:142", visible: true, parent: home };
    w.events.nodeChanges(home, nodeCreated(made));
    made.name = "Renamed";
    w.events.nodeChanges(home, [nodeChanged(made, ["name"])]);
    w.events.nodeChanges(home, [nodeChanged(frame, ["fills"])]);
    w.events.nodeChanges(home, [nodeChanged(made, ["width", "height"])]);
    const kid: FakeNode = { type: "RECTANGLE", name: "Kid", id: "20:143", visible: true, parent: made };
    w.events.nodeChanges(home, childAdded(kid, "REMOTE"));
    w.events.nodeChanges(home, [nodeDeleted(made)]);
    const r = await changes(w);
    const c = r.changes;
    ok("CREATE + PROPERTY_CHANGE in one batch is one create record", c.filter((x) => x.id === "20:142" && x.type === "create").length === 1 && c[0]?.type === "create");
    ok("…with name, node type, page, parent and origin", c[0]?.name === "Watch me" && c[0]?.nodeType === "FRAME" && c[0]?.page === "Home" && c[0]?.parentId === "0:1" && c[0]?.origin === "local");
    ok("a rename is a change of [name] with the new name", c[1]?.type === "change" && c[1]?.properties?.join() === "name" && c[1]?.name === "Renamed");
    ok("a fill change on another node is its own record", c[2]?.id === "5:1" && c[2]?.properties?.join() === "fills");
    ok("a resize is [width,height]", c[3]?.properties?.join() === "width,height");
    const kidRec = c.find((x) => x.id === "20:143");
    ok("a child add is one create, from a collaborator, with its parent", kidRec?.type === "create" && kidRec.origin === "remote" && kidRec.parentId === "20:142" && c.filter((x) => x.id === "20:143").length === 1);
    const del = c[c.length - 1];
    ok("a delete: id and node type, no name (it throws on a removed node)", del?.type === "delete" && del.id === "20:142" && del.nodeType === "FRAME" && del.name === undefined);
    const b = r.cursor - c.length;
    ok("seq grows by one per record from the session base and cursor is the last", c.every((x, i) => x.seq === b + i + 1));
    ok("every record has an ISO time", c.every((x) => !isNaN(Date.parse(x.at))));
  },
}, {
  name: "a create or a move carries every frame above it, so a child goes with an outer frame deleted later",
  async run() {
    const { w, home, frame } = file();
    const inner: FakeNode = { type: "FRAME", name: "Inner", id: "5:10", visible: true, parent: frame, children: [] };
    const kid: FakeNode = { type: "RECTANGLE", name: "Kid", id: "5:11", visible: true, parent: inner };
    const loose: FakeNode = { type: "TEXT", name: "Loose", id: "5:12", visible: true, parent: inner };
    w.events.nodeChanges(home, childAdded(kid));
    w.events.nodeChanges(home, [nodeChanged(loose, ["parent"])]);
    loose.parent = home;
    w.events.nodeChanges(home, [nodeChanged(loose, ["parent"])]);
    w.events.nodeChanges(home, [nodeChanged(frame, ["fills"])]);
    w.events.nodeChanges(home, [nodeDeleted(frame)]);
    const r = await changes(w);
    const rec = (id: string) => r.changes.find((x) => x.id === id);
    ok("the created child: the inner frame, then the outer one, not the page", rec("5:11")?.ancestors?.join() === "5:10,5:1" && rec("5:11")?.parentId === "5:10");
    ok("a node moved out to the page: the fold keeps the newer, empty, chain", rec("5:12")?.parentId === "0:1" && rec("5:12")?.ancestors?.length === 0);
    ok("a change that moved nothing has no chain", rec("5:1")?.ancestors === undefined);
    let deep: FakeNode = home;
    for (let i = 0; i < 80; i++) deep = { type: "FRAME", name: "D" + i, id: "6:" + i, visible: true, parent: deep };
    w.events.nodeChanges(home, childAdded(deep));
    const deepRec = (await changes(w)).changes.find((x) => x.id === "6:79");
    ok("a deep chain is whole, to the outermost frame", deepRec?.ancestors?.length === 79 && deepRec.ancestors[78] === "6:0");
    const s = summarizeChanges(r.changes);
    ok("the summary: the child is transient (the inner frame has no record), the moved-out one is still there",
      s.transient === 1 && s.created.length === 0 && s.changed.map((n) => n.id).join() === "5:12" && s.deleted.map((n) => n.id).join() === "5:1");
  },
}, {
  name: "consecutive changes to one node fold into one record with a new seq (a drag is dozens of events)",
  async run() {
    const { w, home, frame } = file();
    w.events.nodeChanges(home, [nodeChanged(frame, ["relativeTransform", "x"])]);
    const first = await changes(w);
    for (let i = 0; i < 50; i++) w.events.nodeChanges(home, [nodeChanged(frame, ["relativeTransform", i % 2 ? "x" : "y"])]);
    const r = await changes(w);
    ok("fifty moves after the first are still one record", r.changes.length === 1 && r.changes[0]?.properties?.join() === "relativeTransform,x,y");
    ok("…its seq moved to the end, so a cursor past the first sees it again", r.cursor === first.cursor + 50 && r.changes[0]?.seq === r.cursor);
    const since = await changes(w, { since: first.cursor });
    ok("since the first call: the folded record, nothing dropped", since.changes.length === 1 && since.dropped === false);
    const other: FakeNode = { type: "TEXT", name: "Title", id: "5:2", visible: true, parent: home };
    w.events.nodeChanges(home, [nodeChanged(other, ["characters"])]);
    w.events.nodeChanges(home, [nodeChanged(frame, ["fills"])]);
    const after = await changes(w);
    ok("a change between two to the same node keeps them apart", after.changes.length === 3);
  },
}, {
  name: "since: only the records after it; a since past the cursor (a restarted plugin) is dropped",
  async run() {
    const { w, home, frame } = file();
    w.events.nodeChanges(home, [nodeChanged(frame, ["fills"])]);
    const one = await changes(w);
    const t: FakeNode = { type: "TEXT", name: "T", id: "5:3", visible: true, parent: home };
    w.events.nodeChanges(home, [nodeChanged(t, ["characters"])]);
    w.events.nodeChanges(home, [nodeChanged(frame, ["opacity"])]);
    const r = await changes(w, { since: one.cursor });
    ok("since=cursor of the first call: the two after it", r.changes.map((x) => x.seq - one.cursor).join() === "1,2" && r.dropped === false);
    const none = await changes(w, { since: r.cursor });
    ok("since=the newest cursor: nothing, nothing dropped", none.changes.length === 0 && none.dropped === false && none.cursor === r.cursor);
    const ahead = await changes(w, { since: r.cursor + 500 });
    ok("since past the cursor: dropped", ahead.dropped === true && ahead.changes.length === 0);
    // A cursor kept from an EARLIER plugin session, however this session's count compares with it: dropped, with every
    // record of this session (a session counting from 0 again let an old cursor match a new seq and read as caught up).
    const oldSession = await changes(w, { since: 3 });
    ok("a cursor from an earlier session (below this one's base): dropped, and this session's records all returned",
      oldSession.dropped === true && oldSession.changes.length === 3);
    const justBefore = await changes(w, { since: one.cursor - 2 });
    ok("one below the session base: dropped too", justBefore.dropped === true);
    ok("a since that is not a whole number ≥ 0 is refused", (await refusal(w, { since: -1 })).includes("`since` is not a whole number") && (await refusal(w, { since: "3" })).includes("`since`"));
  },
}, {
  // The clock is pinned and storage fails: nothing a restart or a second open file shares may bring its numbers back.
  name: "another session's cursor reads as dropped, both ways, with the same start time and no storage",
  async run() {
    const realNow = Date.now;
    const T = realNow();
    Date.now = () => T;
    const edit = (x: { w: World; home: FakeNode }, n: number): void => {
      for (let i = 0; i < n; i++) x.w.events.nodeChanges(x.home, [nodeChanged({ type: "FRAME", name: "F" + i, id: "7:" + i, parent: x.home }, ["fills"])]);
    };
    try {
      const a = file(), b = file();
      for (const x of [a, b]) {
        x.w.figma.clientStorage.getAsync = async () => { throw new Error("storage is gone"); };
        x.w.figma.clientStorage.setAsync = async () => { throw new Error("storage is full"); };
      }
      // the same number of edits and of calls on each side: numbering from anything shared gives equal cursors
      edit(a, 3);
      edit(b, 3);
      const ca = await changes(a.w), cb = await changes(b.w);
      ok("two sessions started in the same millisecond hand out different cursors", ca.cursor !== cb.cursor);
      ok("one's cursor asked of the other: dropped, whichever way", (await changes(b.w, { since: ca.cursor })).dropped === true && (await changes(a.w, { since: cb.cursor })).dropped === true);
      edit(a, 2);
      const next = await changes(a.w, { since: ca.cursor });
      ok("its own cursor still works", next.dropped === false && next.changes.length === 2);
      const c = file();
      edit(c, 1);
      await changes(c.w);
      const saved = [...c.w.storage.keys()];
      ok("the feed stores nothing", !saved.some((k) => /change/i.test(k)));
    } finally {
      Date.now = realNow;
    }
  },
}, {
  name: "the ring keeps CHANGE_FEED_CAP records; a since older than what it kept is dropped",
  async run() {
    const { w, home } = file();
    const b = (await changes(w)).cursor;
    const n = CHANGE_FEED_CAP + 25;
    for (let i = 1; i <= n; i++) w.events.nodeChanges(home, [nodeChanged({ type: "FRAME", name: "F" + i, id: "9:" + i, parent: home }, ["fills"])]);
    const all = await changes(w);
    ok("the ring holds the cap", all.changes.length === CHANGE_FEED_CAP && all.cursor === b + n);
    ok("oldest is the first record kept", all.oldest === b + 26 && all.changes[0]?.seq === b + 26);
    ok("no since, with records evicted: dropped", all.dropped === true);
    ok("since older than what was kept: dropped", (await changes(w, { since: b + 10 })).dropped === true && (await changes(w, { since: b + 24 })).dropped === true);
    const edge = await changes(w, { since: b + 25 });
    ok("since = the last evicted seq: nothing missed", edge.dropped === false && edge.changes.length === CHANGE_FEED_CAP);
    ok("since inside the ring: not dropped", (await changes(w, { since: b + 1000 })).dropped === false);
  },
}, {
  name: "styles: the stable id through the comma (the style's own id), name/type/key while readable, a delete with id and origin only",
  async run() {
    const { w } = file();
    const st: FakeNode = { type: "PAINT", name: "Brand/Accent", id: "S:34e6,20:12", key: "stylekey1" };
    w.events.styleChanges([styleEvent("STYLE_CREATE", "34e6", 12, st), styleEvent("STYLE_PROPERTY_CHANGE", "34e6", 12, st, ["paint", "name"])]);
    w.events.styleChanges([styleEvent("STYLE_PROPERTY_CHANGE", "34e6", 15, st, ["paint", "description"])]);
    w.events.styleChanges([styleEvent("STYLE_DELETE", "34e6", 17, st, undefined, "REMOTE")]);
    const c = (await changes(w)).changes;
    ok("three suffixes, one id", c.length >= 3 && c.every((x) => x.kind === "style" && x.id === "S:34e6,"));
    ok("a create carries name, style type and key", c[0]?.type === "create" && c[0]?.name === "Brand/Accent" && c[0]?.styleType === "PAINT" && c[0]?.styleKey === "stylekey1");
    ok("the changes fold into one, properties unioned", c[1]?.type === "change" && c[1]?.properties?.join() === "paint,name,description");
    const del = c[c.length - 1];
    ok("a delete: id and origin only", del?.type === "delete" && del.origin === "remote" && del.name === undefined && del.styleType === undefined);
  },
}, {
  name: "a library's styles are not the file's: their loads, changes and deletes record nothing and push nothing out",
  async run() {
    const { w } = file();
    const own: FakeNode = { type: "PAINT", name: "Own/Accent", id: "S:0a,", key: "0a", remote: false };
    const theirs: FakeNode = { ...own, name: "Theirs", id: "S:0b,", key: "0b" };
    w.scene.localStyles.paint.push(own, theirs);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "0a", 1, own)]);
    const start = (await changes(w)).cursor;
    const lib = (i: number): FakeNode => ({ type: "TEXT", name: "Library/" + i, id: "S:f" + i + ",1:" + i, key: "f" + i, remote: true });
    // more loads than the ring holds: recorded, they would evict the file's own change. As Figma sends them on a fresh
    // load: one batch, all REMOTE, a style on a few and none on the rest.
    w.events.styleChanges(Array.from({ length: CHANGE_FEED_CAP + 5 }, (_, i) => styleEvent("STYLE_CREATE", "f" + i, i, i < 4 ? lib(i) : undefined, undefined, "REMOTE")));
    ok("the load records nothing, with a style on the event or without", (await changes(w)).cursor === start);
    w.events.styleChanges([styleEvent("STYLE_PROPERTY_CHANGE", "f1", 90, lib(1), ["name"])]);
    w.events.styleChanges([styleEvent("STYLE_DELETE", "f1", 91), styleEvent("STYLE_DELETE", "f9", 92)]);
    const r = await changes(w);
    ok("only the file's own style is in the feed", r.changes.map((x) => x.id).join() === "S:0a,");
    ok("…and the cursor did not move, nothing dropped", r.cursor === start && r.dropped === false);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "0b", 2, theirs, undefined, "REMOTE")]);
    w.scene.localStyles.paint = [theirs];
    w.events.styleChanges([styleEvent("STYLE_DELETE", "0a", 3)]);
    const after = (await changes(w, { since: r.cursor })).changes;
    ok("a collaborator's new style (origin REMOTE, not a library's) and an own delete are recorded",
      after.map((x) => x.type + " " + x.id + " " + x.origin).join() === "create S:0b, remote,delete S:0a, local");
    // the create dialog's own events: LOCAL, and the style is already gone when they arrive
    w.events.styleChanges([styleEvent("STYLE_CREATE", "0c", 4), styleEvent("STYLE_PROPERTY_CHANGE", "0c", 4, undefined, ["name"]), styleEvent("STYLE_DELETE", "0c", 4)]);
    // a library style's delete ends what is known of its id; a style that cannot be read is as good as none
    const mute: FakeNode = { type: "TEXT", name: "Mute", id: "S:0e,", key: "0e" };
    Object.defineProperty(mute, "remote", { get() { throw new Error("no"); } });
    w.events.styleChanges([styleEvent("STYLE_CREATE", "0e", 4, mute, undefined, "REMOTE"), styleEvent("STYLE_DELETE", "0e", 4)]);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "f1", 95), styleEvent("STYLE_DELETE", "f1", 95)]);
    // an id first seen without a style, then as the file's own
    w.events.styleChanges([styleEvent("STYLE_CREATE", "0d", 5, undefined, undefined, "REMOTE")]);
    w.events.styleChanges([styleEvent("STYLE_PROPERTY_CHANGE", "0d", 6, { ...own, name: "Late", id: "S:0d,", key: "0d" }, ["paint"], "REMOTE")]);
    const last = (await changes(w, { since: r.cursor + 2 })).changes;
    ok("a local create with no style is recorded, on a deleted library style's id too; an unreadable REMOTE one is not; an id that turns out to be the file's own is from then on",
      last.map((x) => x.type + " " + x.id).join() === "create S:0c,,change S:0c,,delete S:0c,,create S:f1,,delete S:f1,,change S:0d,");
  },
}, {
  // Undo of a style's creation: gone from the file's lists, and no event (seen live, #338).
  name: "a style created and undone with no event: a delete record is added, once, and a cursor from after the create sees it",
  async run() {
    const { w, st, on, off } = styleFile();
    on(st);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 1, st)]);
    const made = await changes(w);
    ok("while it exists: listed as created, asked twice, and nothing is added", styles(made).created.map((x) => x.id).join() === "S:aa,"
      && (await changes(w)).cursor === made.cursor && made.changes.length === 1);
    off(st);
    ok("a cursor nobody was given is dropped, though this very call's record takes that number", (await changes(w, { since: made.cursor + 1 })).dropped === true);
    const r = await changes(w);
    ok("undone: no longer created; it came and went", styles(r).created.length === 0 && styles(r).deleted.length === 0 && styles(r).transient === 1);
    const later = await changes(w, { since: made.cursor });
    ok("a cursor from after the create: the delete, as a new record", later.changes.map((x) => x.type + " " + x.id).join() === "delete S:aa," && later.changes[0]?.seq === made.cursor + 1
      && later.cursor === made.cursor + 1 && later.dropped === false && styles(later).deleted.map((x) => x.id).join() === "S:aa,");
    ok("…with a time, and no origin, which nobody told", !isNaN(Date.parse(later.changes[0]?.at ?? "")) && later.changes[0]?.origin === undefined);
    ok("asked again: not added twice", (await changes(w)).cursor === later.cursor);
    // Redo with no event, then a real delete, all between two calls: the event is kept, whatever the check said before
    w.events.styleChanges([styleEvent("STYLE_DELETE", "aa", 2)]);
    const real = await changes(w, { since: later.cursor });
    ok("Figma's own delete event is always recorded", real.changes.map((x) => x.type + " " + x.origin).join() === "delete local" && styles(await changes(w)).transient === 1);
  },
}, {
  // The other thing Undo sends (seen live): a delete, then a change of [name] with no style, which read as "it is back".
  name: "a delete followed by a stray change: the style is gone all the same",
  async run() {
    const { w, st, on, off } = styleFile();
    on(st);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 1, st)]);
    const made = await changes(w);
    off(st);
    w.events.styleChanges([styleEvent("STYLE_DELETE", "aa", 2), styleEvent("STYLE_PROPERTY_CHANGE", "aa", 2, undefined, ["name"])]);
    const since = await changes(w, { since: made.cursor });
    ok("since the create: deleted, not changed", styles(since).deleted.map((x) => x.id).join() === "S:aa," && styles(since).changed.length === 0);
    const all = styles(await changes(w));
    ok("over the whole session: not created", all.created.length === 0 && all.transient === 1);
  },
}, {
  name: "Redo brings the style back: listed as created again, with an event or without, and a later real delete is listed",
  async run() {
    for (const event of [false, true]) {
      const tag = event ? " (event)" : " (no event)";
      const { w, st, on, off } = styleFile();
      on(st);
      w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 1, st)]);
      off(st);
      const gone = await changes(w);
      on(st);
      if (event) w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 2, st)]);
      const back = await changes(w);
      ok("created again, with its name, type and key" + tag, JSON.stringify(styles(back).created) === JSON.stringify([{ id: "S:aa,", name: "Brand/New", styleType: "PAINT", styleKey: "aa" }]) && styles(back).transient === 0);
      const since = await changes(w, { since: gone.cursor });
      ok("a cursor from while it was gone sees the create" + tag, since.changes.map((x) => x.type).join() === "create");
      if (!event) {
        w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 3, st)]);
        ok("its event arriving afterwards changes nothing in the summary", JSON.stringify(styles(await changes(w))) === JSON.stringify(styles(back)));
      }
      const beforeDelete = await changes(w);
      off(st);
      w.events.styleChanges([styleEvent("STYLE_DELETE", "aa", 4, undefined, undefined, "REMOTE")]);
      const del = await changes(w, { since: beforeDelete.cursor });
      ok("a real delete after that is recorded from its event" + tag, del.changes.map((x) => x.type + " " + x.origin).join() === "delete remote");
      // the same after an edit following the check's own record
      on(st);
      const again = await changes(w);
      w.events.styleChanges([styleEvent("STYLE_PROPERTY_CHANGE", "aa", 5, st, ["paint"])]);
      off(st);
      w.events.styleChanges([styleEvent("STYLE_DELETE", "aa", 6)]);
      ok("…and after an edit" + tag, (await changes(w, { since: again.cursor })).changes.map((x) => x.type).join() === "change,delete");
    }
  },
}, {
  name: "a delete is listed from its event; undoing it with no event brings the style back",
  async run() {
    const { w, st, on } = styleFile();
    w.events.styleChanges([styleEvent("STYLE_DELETE", "aa", 1)]);
    const del = await changes(w);
    ok("a style from before the plugin started, deleted", styles(del).deleted.map((x) => x.id).join() === "S:aa," && del.changes.length === 1);
    on(st);
    const back = await changes(w);
    ok("undone: not deleted any more", styles(back).deleted.length === 0 && styles(back).changed.map((x) => x.name).join() === "Brand/New");
  },
}, {
  name: "a style is never taken as gone when its list cannot be read, or an event spoke during the check",
  async run() {
    const fail = async (): Promise<never> => { throw new Error("no styles now"); };
    const { w, st, on, off } = styleFile();
    const effect: FakeNode = { type: "EFFECT", name: "Shadow", id: "S:ee,", key: "ee", remote: false };
    const real = w.figma.getLocalPaintStylesAsync;
    w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 1, st), styleEvent("STYLE_CREATE", "ee", 1, effect)]);
    w.figma.getLocalPaintStylesAsync = fail;
    ok("its own list fails: still created; the effect style, whose list was read, is gone", styles(await changes(w)).created.map((x) => x.id).join() === "S:aa,");
    w.figma.getLocalPaintStylesAsync = real;
    ok("read again later: gone", styles(await changes(w)).created.length === 0);

    // no event said its type (the create dialog's events carry no style), so it could be in each list
    const u = styleFile();
    u.w.events.styleChanges([styleEvent("STYLE_CREATE", "bb", 1)]);
    u.w.figma.getLocalGridStylesAsync = fail;
    ok("a style of unknown type, one list unread: still created", styles(await changes(u.w)).created.length === 1);
    u.w.figma.getLocalGridStylesAsync = async () => [];
    delete u.w.figma.getLocalCustomAnimationStylesAsync;
    ok("…all read, but for a kind this Figma does not have: gone", styles(await changes(u.w)).created.length === 0);
    const seen = styleFile();
    seen.on(seen.st);
    seen.w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 1)]);
    ok("one of unknown type that is in a list: created", styles(await changes(seen.w)).created.length === 1);
    seen.off(seen.st);
    seen.w.figma.getLocalGridStylesAsync = fail;
    ok("…its type is known from there: gone once it leaves that list, whatever another list does", styles(await changes(seen.w)).created.length === 0);

    // the lists were read before the redo, the event came while they were
    on(st);
    const back = await changes(w);
    off(st);
    let release = (): void => {};
    const held = new Promise<void>((r) => { release = r; });
    w.figma.getLocalPaintStylesAsync = async () => { await held; return []; };
    const asking = changes(w);
    await new Promise<void>((r) => { setTimeout(r, 0); }); // the check is now waiting for the list
    w.events.styleChanges([styleEvent("STYLE_PROPERTY_CHANGE", "aa", 3, st, ["paint"])]);
    release();
    const r = await asking;
    ok("an edit during the check: the older list does not remove the style, and the edit is in the reply",
      styles(r).created.map((x) => x.id).join() === "S:aa," && r.changes.filter((x) => x.seq > back.cursor).map((x) => x.type).join() === "change" && r.cursor === back.cursor + 1);
  },
}, {
  name: "calls at once check one after another: the last look at the file wins, and a failed one hides nothing",
  async run() {
    const { w, st, on, off } = styleFile();
    on(st);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 1, st)]);
    await changes(w);
    const real = w.figma.getLocalPaintStylesAsync;
    off(st);
    let release = (): void => {};
    const held = new Promise<void>((r) => { release = r; });
    w.figma.getLocalPaintStylesAsync = async () => { await held; return []; };
    const older = changes(w); // sees it undone
    await new Promise<void>((r) => { setTimeout(r, 0); });
    w.figma.getLocalPaintStylesAsync = real;
    on(st); // Redo, no event
    const newer = changes(w);
    release();
    await older;
    ok("undone, then redone while the first call reads: created for the second", styles(await newer).created.length === 1 && styles(await changes(w)).created.length === 1);
    off(st);
    let release2 = (): void => {};
    const held2 = new Promise<void>((r) => { release2 = r; });
    w.figma.getLocalPaintStylesAsync = async () => { await held2; return []; };
    const good = changes(w);
    await new Promise<void>((r) => { setTimeout(r, 0); });
    w.figma.getLocalPaintStylesAsync = async () => { throw new Error("no styles now"); };
    const failed = changes(w);
    release2();
    await good;
    ok("a second call whose read fails does not discard the first one's: gone in both", styles(await good).created.length === 0 && styles(await failed).created.length === 0);
  },
}, {
  name: "a style redone with no event and then edited: a cursor from while it was gone gets a create, not an edit",
  async run() {
    const { w, st, on, off } = styleFile();
    on(st);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "aa", 1, st)]);
    off(st);
    const gone = await changes(w);
    on(st);
    w.events.styleChanges([styleEvent("STYLE_PROPERTY_CHANGE", "aa", 2, st, ["paint"])]);
    const r = await changes(w, { since: gone.cursor });
    ok("one create, with its name", r.changes.map((x) => x.type + " " + x.name + " " + x.properties).join() === "create Brand/New undefined" && styles(r).created.length === 1);
  },
}, {
  name: "two calls at once add one delete, and a file whose styles nobody touched is not asked for them",
  async run() {
    const { w, st } = styleFile();
    let asked = 0;
    w.figma.getLocalPaintStylesAsync = async () => { asked++; return []; };
    await changes(w);
    w.events.styleChanges([styleEvent("STYLE_PROPERTY_CHANGE", "aa", 1, st, ["paint"])]);
    const edited = await changes(w);
    ok("no style created or deleted: the lists are not read, and an edited style stays changed", asked === 0 && styles(edited).changed.length === 1);
    w.events.styleChanges([styleEvent("STYLE_CREATE", "bb", 1, { ...st, id: "S:bb,", key: "bb" })]);
    const [a, b] = await Promise.all([changes(w), changes(w)]);
    ok("one delete between them", asked === 2 && (await changes(w)).changes.filter((x) => x.type === "delete").length === 1 && a.cursor === b.cursor);
  },
}, {
  name: "defensive: a removed node in a change batch, junk entries and junk batches never throw and never record junk",
  async run() {
    const { w, home, frame } = file();
    const gone: FakeNode = markRemoved({ type: "FRAME", name: "Gone", id: "6:1", visible: true, parent: home });
    const throwing: FakeNode = { type: "TEXT", id: "6:2" };
    Object.defineProperty(throwing, "name", { get: () => { throw new Error("in get_name: The node with id \"6:2\" does not exist"); } });
    w.events.nodeChanges(home, [nodeChanged(gone, ["fills"]), nodeChanged(throwing, ["characters"])]);
    const r1 = await changes(w);
    ok("a change on a removed node, or one whose name throws: recorded without the name", r1.changes.length === 2 && r1.changes[0]?.id === "6:1" && r1.changes[0]?.name === undefined && r1.changes[1]?.name === undefined && r1.changes[1]?.nodeType === "TEXT");
    const badStyle: FakeNode = {};
    Object.defineProperty(badStyle, "name", { get: () => { throw new Error("gone"); } });
    w.events.styleChanges([{ type: "STYLE_PROPERTY_CHANGE", id: "S:x,1:1", origin: "LOCAL", style: badStyle, properties: ["paint"] }]);
    const r2 = await changes(w);
    ok("a style whose name throws is still recorded", r2.changes.length === 3 && r2.changes[2]?.id === "S:x," && r2.changes[2]?.name === undefined);
    const junkEntries: unknown[] = [null, 7, "x", { type: "NOPE", id: "1:1", origin: "LOCAL", node: frame }, { type: "PROPERTY_CHANGE", origin: "LOCAL", node: {} },
      { type: "PROPERTY_CHANGE", id: "__proto__", origin: "LOCAL", node: frame, properties: ["fills"] }];
    const threw = [
      w.events.raw(home, { nodeChanges: junkEntries }), w.events.raw(home, { nodeChanges: "x" }), w.events.raw(home, null), w.events.raw(home, 3),
      w.events.raw(null, { styleChanges: [null, { type: "STYLE_CREATE" }, { type: "NOPE", id: "S:a,1:1" }] }), w.events.raw(null, undefined),
    ];
    ok("no junk batch throws out of a handler", threw.every((t) => t === null));
    const r3 = await changes(w);
    ok("junk entries (null, a number, an unknown type, no id, __proto__) record nothing", r3.changes.length === 3);
  },
}];

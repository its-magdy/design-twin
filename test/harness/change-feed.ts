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
async function changes(w: World, args: Record<string, unknown> = {}): Promise<ChangesReply> {
  const posted = await w.send({ type: "bridge", id: "cf", cmd: "getChanges", args });
  const reply = posted.find((m) => m.type === "bridge-result");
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

export const cases: Case[] = [{
  name: "at start: the current page's nodechange and figma's stylechange + currentpagechange, never documentchange",
  async run() {
    const { w, home, other } = file();
    ok("the current page has one nodechange handler", w.events.pageHandlers(home) === 1);
    ok("another page has none yet", w.events.pageHandlers(other) === 0);
    ok("stylechange and currentpagechange are registered once each", w.events.count("stylechange") === 1 && w.events.count("currentpagechange") === 1);
    ok("documentchange is not (it throws for a dynamic-page plugin)", w.events.count("documentchange") === 0);
    const before = Date.now() * 1000;
    const r = await changes(w);
    ok("an empty feed: the cursor is the session's base (start ms × 1000), oldest one past it, nothing dropped",
      Number.isSafeInteger(r.cursor) && r.cursor <= before && r.cursor > before - 60_000_000 && r.oldest === r.cursor + 1 && r.dropped === false && r.changes.length === 0);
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
  // The overlap the start-time base alone left open: an earlier session that handed out a cursor ABOVE this session's
  // start-time base (it made more records than 1000 per ms of its life — a big paste, then a quick restart; here the
  // clock is pinned so the two bases are equal). Each reply saves its cursor first, and a session numbers above the
  // highest one saved, so the old cursor is below this session's base: dropped, with all of this session's records.
  name: "a cursor is saved before it leaves; a new session numbers above the highest one saved",
  async run() {
    const realNow = Date.now;
    const T = realNow();
    Date.now = () => T;
    try {
      const oldCursor = T * 1000 + 2;
      const { w, home, frame } = fileWith({ changeFeedHighCursor: oldCursor });
      for (const p of ["fills", "opacity", "effects"]) {
        const t: FakeNode = { type: "TEXT", name: p, id: "6:" + p, visible: true, parent: home };
        w.events.nodeChanges(home, [nodeChanged(p === "fills" ? frame : t, [p])]);
      }
      const r = await changes(w, { since: oldCursor });
      ok("the earlier session's cursor (above this one's start-time base): dropped, every record of this session returned",
        r.dropped === true && r.changes.length === 3 && r.changes.every((x) => x.seq > oldCursor));
      ok("this reply's cursor is saved before it leaves", w.storage.get("changeFeedHighCursor") === r.cursor);
      const next = await changes(w, { since: r.cursor });
      ok("…and this session's own cursor still reads as caught up", next.dropped === false && next.changes.length === 0);
    } finally {
      Date.now = realNow;
    }
  },
}, {
  // The clock is pinned, so every session here would number from the same base: only what was handed out, or saved, can
  // tell one session's cursor from another's.
  name: "another session's cursor reads as dropped with two files on one storage, and with no storage at all",
  async run() {
    const realNow = Date.now;
    const T = realNow();
    Date.now = () => T;
    const edit = (x: { w: World; home: FakeNode }, n: number): void => {
      for (let i = 0; i < n; i++) x.w.events.nodeChanges(x.home, [nodeChanged({ type: "FRAME", name: "F" + i, id: "7:" + i, parent: x.home }, ["fills"])]);
    };
    const share = (x: { w: World }, store: Map<string, unknown>): void => {
      x.w.figma.clientStorage.getAsync = async (k) => store.get(k);
      x.w.figma.clientStorage.setAsync = async (k, v) => { store.set(k, v); };
    };
    const KEY = "changeFeedHighCursor";
    try {
      const store = new Map<string, unknown>();
      const a = file(), b = file();
      share(a, store);
      share(b, store);
      edit(a, 5);
      const high = (await changes(a.w)).cursor;
      edit(b, 2);
      const low = (await changes(b.w)).cursor;
      ok("two open files: the lower cursor of one never overwrites the higher one saved by the other", low < high && store.get(KEY) === high);
      edit(b, 6);
      const cross = await changes(b.w, { since: high });
      ok("one file's cursor asked of the other, inside its range: dropped", high < cross.cursor && cross.dropped === true);
      const a2 = fileWith({ [KEY]: store.get(KEY) });
      edit(a2, 9);
      const back = await changes(a2.w, { since: high });
      ok("the first file restarted: its old cursor is dropped, every new record returned", back.dropped === true && back.changes.length === 9);

      // storage that saves and reads nothing: the restarted session starts on the very same numbers
      const c = file();
      c.w.figma.clientStorage.getAsync = async () => { throw new Error("storage is gone"); };
      c.w.figma.clientStorage.setAsync = async () => { throw new Error("storage is full"); };
      edit(c, 3);
      const one = await changes(c.w);
      ok("a storage that fails does not fail the read, and the session's own cursor still works",
        one.changes.length === 3 && (await changes(c.w, { since: one.cursor })).dropped === false);
      const c2 = file();
      edit(c2, 8);
      const after = await changes(c2.w, { since: one.cursor });
      ok("…and a restart with nothing saved: the old cursor, now inside the new range, is dropped", one.cursor < after.cursor && after.dropped === true);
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
    // the cursors a consumer calling at these points holds: only a cursor handed out can be anything but dropped
    const held = new Map<number, number>();
    for (let i = 1; i <= n; i++) {
      w.events.nodeChanges(home, [nodeChanged({ type: "FRAME", name: "F" + i, id: "9:" + i, parent: home }, ["fills"])]);
      if (i === 10 || i === 24 || i === 25 || i === 1000) held.set(i, (await changes(w)).cursor);
    }
    const all = await changes(w);
    ok("the ring holds the cap", all.changes.length === CHANGE_FEED_CAP && all.cursor === b + n);
    ok("oldest is the first record kept", all.oldest === b + 26 && all.changes[0]?.seq === b + 26);
    ok("no since, with records evicted: dropped", all.dropped === true);
    ok("since older than what was kept: dropped", (await changes(w, { since: held.get(10) })).dropped === true && (await changes(w, { since: held.get(24) })).dropped === true);
    const edge = await changes(w, { since: held.get(25) });
    ok("since = the last evicted seq: nothing missed", edge.dropped === false && edge.changes.length === CHANGE_FEED_CAP);
    ok("since inside the ring: not dropped", (await changes(w, { since: held.get(1000) })).dropped === false);
    ok("a number inside the ring that was never handed out: dropped", (await changes(w, { since: b + 500 })).dropped === true);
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

// The live change feed's summary (bridge/src/change-feed.ts): records coalesced per node and per style into created /
// deleted / changed / transient, the field a consumer re-pulls by. The plugin side (the ring, the page subscriptions,
// the measured event shapes) is test/harness/change-feed.ts.
//   bun test/change-feed.test.ts
import { check, report } from "./assert.ts";
import { CHANGE_FEED_CAP, changesView, fitChangesView, stableStyleId, summarizeChanges, type ChangeRecord } from "../bridge/src/change-feed.ts";

let seq = 0;
const at = "2026-12-20T00:00:00.000Z";
const node = (type: ChangeRecord["type"], id: string, extra: Partial<ChangeRecord> = {}): ChangeRecord =>
  ({ seq: ++seq, at, kind: "node", type, id, origin: "local", page: "Page 1", pageId: "0:1", ...extra });
const style = (type: ChangeRecord["type"], id: string, extra: Partial<ChangeRecord> = {}): ChangeRecord =>
  ({ seq: ++seq, at, kind: "style", type, id, origin: "local", ...extra });

console.log("\nnodes:");
{
  // the measured shapes: a create is CREATE + PROPERTY_CHANGE; a rename, a fill, a resize, a move; a child add; a delete
  const recs = [
    node("create", "20:142", { name: "Watch me", nodeType: "FRAME", parentId: "0:1" }),
    node("change", "20:142", { name: "Watch me", nodeType: "FRAME", properties: ["name", "width", "height", "relativeTransform", "y"] }),
    node("change", "5:1", { name: "Card", nodeType: "FRAME", properties: ["name"] }),
    node("change", "5:1", { name: "Card", nodeType: "FRAME", properties: ["fills"] }),
    node("change", "5:1", { name: "Card", nodeType: "FRAME", properties: ["width", "height", "fills"] }),
    node("create", "5:9", { name: "Kid", nodeType: "RECTANGLE", parentId: "5:1" }),
    node("change", "5:9", { name: "Kid", nodeType: "RECTANGLE", properties: ["name", "parent"], parentId: "5:1" }),
    node("change", "7:1", { name: "Old banner", nodeType: "FRAME", properties: ["fills"] }),
    node("delete", "7:1", { nodeType: "FRAME" }),
  ];
  const s = summarizeChanges(recs);
  check("a node created in the window is created, not changed", s.created.some((n) => n.id === "20:142") && !s.changed.some((n) => n.id === "20:142"));
  check("…with its name, type, page and parent", s.created.find((n) => n.id === "20:142")?.name === "Watch me" && s.created[0]?.nodeType === "FRAME" && s.created[0]?.page === "Page 1" && s.created[0]?.parentId === "0:1");
  const card = s.changed.find((n) => n.id === "5:1");
  check("a node changed three times is one changed entry, properties unioned in first-seen order", s.changed.length === 1 && card?.properties.join() === "name,fills,width,height");
  check("a child add is created with the parent to re-pull", s.created.find((n) => n.id === "5:9")?.parentId === "5:1");
  const gone = s.deleted.find((n) => n.id === "7:1");
  check("a deleted node takes its name from its last record that had one", s.deleted.length === 1 && gone?.name === "Old banner" && gone.nodeType === "FRAME");
  check("…and carries no parent (a removed node has none)", gone !== undefined && gone.parentId === undefined);
  check("order: each id where it first appears", s.created.map((n) => n.id).join() === "20:142,5:9");
  check("nothing transient here", s.transient === 0);
}
{
  const s = summarizeChanges([node("create", "4:1", { name: "Watch me" }), node("change", "4:1", { name: "Renamed", properties: ["name"] })]);
  check("a renamed node goes by its latest name", s.created[0]?.name === "Renamed");
}
{
  const s = summarizeChanges([node("create", "9:1", { name: "Tmp" }), node("change", "9:1", { properties: ["fills"] }), node("delete", "9:1")]);
  check("created then deleted inside the window: in no list, counted as transient", s.created.length + s.deleted.length + s.changed.length === 0 && s.transient === 1);
}
{
  // Live: a frame made, a child made inside it, the frame deleted — Figma records the frame's delete only; the child
  // went with it. Its recorded parent chain reaches the deleted frame, so it is gone too.
  const s = summarizeChanges([
    node("create", "20:146", { name: "Watch me", parentId: "0:1" }),
    node("create", "20:147", { name: "Kid", parentId: "20:146" }),
    node("create", "20:149", { name: "Grandkid", parentId: "20:147" }),
    node("delete", "20:146", { nodeType: "FRAME" }),
  ]);
  check("a child (and grandchild) made inside a frame later deleted in the window: transient with it, not created",
    s.created.length === 0 && s.transient === 3);
  const kept = summarizeChanges([
    node("change", "5:2", { name: "Row", properties: ["name", "parent"], parentId: "5:1" }),
    node("change", "5:1", { name: "List", properties: ["fills"] }),
    node("create", "5:9", { name: "Moved out", parentId: "5:1" }),
    node("change", "5:9", { properties: ["parent"], parentId: "0:1" }),
    node("delete", "5:1", { nodeType: "FRAME" }),
  ]);
  check("a node that existed, recorded inside a deleted frame: deleted with it; one moved out before is kept",
    kept.deleted.map((n) => n.id).join() === "5:2,5:1" && kept.created.map((n) => n.id).join() === "5:9");
}
{
  // the frame in between (6:2) was there before and never changed, so only the child's own chain reaches the deleted one
  const s = summarizeChanges([
    node("create", "6:9", { name: "Kid", parentId: "6:2", ancestors: ["6:2", "6:1"] }),
    node("change", "6:8", { name: "Moved in", properties: ["parent"], parentId: "6:2", ancestors: ["6:2", "6:1"] }),
    node("delete", "6:1", { nodeType: "FRAME" }),
  ]);
  check("a child made in an untouched inner frame goes with the deleted outer frame: transient; one moved in: deleted",
    s.created.length === 0 && s.transient === 1 && s.changed.length === 0 && s.deleted.map((n) => n.id).join() === "6:8,6:1");
  const moved = summarizeChanges([
    node("create", "6:9", { name: "Kid", parentId: "6:2", ancestors: ["6:2", "6:1"] }),
    node("change", "6:2", { name: "Inner", properties: ["parent"], parentId: "0:1", ancestors: [] }),
    node("delete", "6:1", { nodeType: "FRAME" }),
  ]);
  check("…but the inner frame moved out before the delete takes the child with it: still created",
    moved.created.map((n) => n.id).join() === "6:9" && moved.transient === 0);
  const movedIn = summarizeChanges([
    node("create", "6:9", { name: "Kid", parentId: "6:2", ancestors: ["6:2"] }),
    node("change", "6:2", { name: "Inner", properties: ["parent"], parentId: "6:4", ancestors: ["6:4", "6:3"] }),
    node("delete", "6:3", { nodeType: "FRAME" }),
  ]);
  check("…and the inner frame moved INTO a frame deleted later takes the child too", movedIn.created.length === 0 && movedIn.transient === 1);
  const stale = summarizeChanges([
    node("change", "6:2", { name: "Inner", properties: ["parent"], parentId: "6:1", ancestors: ["6:1"] }),
    node("create", "6:9", { name: "Kid", parentId: "6:2", ancestors: ["6:2", "6:5"] }),
    node("delete", "6:1", { nodeType: "FRAME" }),
  ]);
  check("a chain read after a frame's own record is the newer one and wins", stale.created.map((n) => n.id).join() === "6:9");
}
{
  // undo of a delete brings the node back under the same id: it existed before and after
  const s = summarizeChanges([node("delete", "3:3", { nodeType: "TEXT" }), node("create", "3:3", { name: "Title", nodeType: "TEXT" })]);
  check("deleted then re-created (an undo) is changed, not created or deleted", s.changed.length === 1 && s.changed[0]?.id === "3:3" && s.created.length === 0 && s.deleted.length === 0);
  check("…its properties empty (nothing said which changed)", s.changed[0]?.properties.length === 0);
}
{
  const a = node("change", "1:1", { properties: ["fills"] });
  const b = node("change", "1:1", { name: "Renamed", properties: ["name"] });
  const s = summarizeChanges([b, a]);
  check("records are taken in seq order whatever order they arrive in", s.changed[0]?.properties.join() === "fills,name" && s.changed[0]?.name === "Renamed");
  check("an empty window summarizes to empty lists", JSON.stringify(summarizeChanges([])) === JSON.stringify({ created: [], deleted: [], changed: [], transient: 0, styles: { created: [], changed: [], deleted: [], transient: 0 } }));
}

console.log("\nstyles:");
{
  check("a style event id's stable part runs through the comma (the style's own id, as the export spells it)", stableStyleId("S:34e6f4,20:12") === "S:34e6f4," && stableStyleId("S:34e6f4,20:17") === "S:34e6f4,");
  check("an id with no comma is kept whole", stableStyleId("S:abc") === "S:abc");
  const s = summarizeChanges([
    style("create", "S:aa", { name: "Brand/Primary", styleType: "PAINT", styleKey: "k1" }),
    style("change", "S:aa", { name: "Brand/Primary", styleType: "PAINT", properties: ["paint", "name"] }),
    style("change", "S:bb", { name: "Body", styleType: "TEXT", properties: ["fontSize"] }),
    style("change", "S:bb", { name: "Body", styleType: "TEXT", properties: ["lineHeight", "fontSize"] }),
    style("change", "S:cc", { name: "Shadow/Soft", styleType: "EFFECT", properties: ["effects"] }),
    style("delete", "S:cc"),
    style("create", "S:dd", { name: "Scratch" }),
    style("delete", "S:dd"),
  ]);
  check("a style created in the window is created", s.styles.created.length === 1 && s.styles.created[0]?.id === "S:aa" && s.styles.created[0]?.styleKey === "k1");
  check("a style changed twice: one entry, properties unioned", s.styles.changed.length === 1 && s.styles.changed[0]?.properties.join() === "fontSize,lineHeight");
  check("a deleted style keeps its last readable name and type", s.styles.deleted.length === 1 && s.styles.deleted[0]?.name === "Shadow/Soft" && s.styles.deleted[0]?.styleType === "EFFECT");
  check("a style created and deleted inside the window is transient", s.styles.transient === 1);
  check("styles never land in the node lists", s.created.length === 0 && s.changed.length === 0 && s.deleted.length === 0);
}
{
  const s = summarizeChanges([node("change", "S:aa", { properties: ["fills"] }), style("change", "S:aa", { properties: ["paint"] })]);
  check("a node and a style with the same id stay apart", s.changed.length === 1 && s.styles.changed.length === 1);
}

console.log("\nthe size-limited view (an MCP reply is inlined; a full ring is ~375k chars):");
{
  const watching = { startedAt: at, pages: [{ page: "Page 1", pageId: "0:1" }] };
  const recs: ChangeRecord[] = [];
  for (let i = 0; i < CHANGE_FEED_CAP; i++) recs.push(node("change", "40:" + i, { name: "Layer " + i, nodeType: "FRAME", properties: ["fills", "relativeTransform", "x"] }));
  const reply = { cursor: recs.length, oldest: 1, dropped: false, watching, changes: recs };
  const full = changesView(reply);
  check("the view: cursor, oldest, dropped, watching, summary, changes", Object.keys(full).join() === "cursor,oldest,dropped,watching,summary,changes" && full.summary.changed.length === CHANGE_FEED_CAP);
  const within = (limit: number) => (v: unknown) => JSON.stringify(v).length <= limit;
  check("a view that fits comes back as it is", fitChangesView(full, within(10_000_000)) === full);
  const fullSize = JSON.stringify(full).length;
  const summarySize = JSON.stringify(full.summary).length;
  const lean = fitChangesView(full, within(summarySize + 2_000));
  check("over the limit: the raw records go, the whole summary stays, the count says so, the cursor is kept",
    "summary" in lean && lean.changes === undefined && lean.summary.changed.length === CHANGE_FEED_CAP && lean.omitted?.changes === CHANGE_FEED_CAP && lean.cursor === reply.cursor && fullSize > summarySize + 2_000);
  const cut = fitChangesView(full, within(48_000));
  check("over the limit even as a summary: the first entries of each list, the rest counted, and it fits",
    JSON.stringify(cut).length <= 48_000 && "summary" in cut && cut.summary.changed.length > 0 && cut.summary.changed.length < CHANGE_FEED_CAP
    && cut.omitted?.summary?.changed === CHANGE_FEED_CAP - cut.summary.changed.length && cut.summary.changed[0]?.id === "40:0" && typeof cut.note === "string");
  const tiny = fitChangesView(full, within(540));
  check("a limit no entry fits: empty lists with every entry counted, the watched pages counted too, and it fits",
    JSON.stringify(tiny).length <= 540 && "summary" in tiny && tiny.summary.changed.length === 0 && tiny.omitted?.summary?.changed === CHANGE_FEED_CAP && tiny.watching.pages.length === 0 && tiny.omitted?.pages === 1 && tiny.cursor === reply.cursor);
  // 224 chars is MAX_MCP_OUTPUT_TOKENS=100
  const bare = fitChangesView(full, within(224));
  check("a limit even the counts are over: the cursor and dropped:true, which says to re-pull, and it fits",
    JSON.stringify(bare) === JSON.stringify({ cursor: reply.cursor, dropped: true }));
  // many watched pages and an empty feed: the summary is already empty, so only dropping the page list can fit
  const pagesView = changesView({ ...reply, changes: [], watching: { startedAt: at, pages: Array.from({ length: 250 }, (_, i) => ({ page: "A page with a long enough name " + i, pageId: "1:" + i })) } });
  const pagesFit = fitChangesView(pagesView, within(2_000));
  check("an empty feed whose page list alone is over the limit: the pages are counted instead, and it fits",
    JSON.stringify(pagesFit).length <= 2_000 && "summary" in pagesFit && pagesFit.watching.pages.length === 0 && pagesFit.omitted?.pages === 250);
}

report();

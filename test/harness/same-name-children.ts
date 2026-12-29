// [children] same-name children told apart: listChildren's childCount / title / distinctTexts and their read budgets,
// and listPages depth 2's childCount + the same title / distinctTexts on colliding top-level frames (one budget across pages) + per-page note.
import { ok } from "../assert.ts";
import type { FakeNode, ListChildrenResult } from "../fake-figma.ts";
import { thrown, type Case, type Thrown } from "./helpers.ts";
import { world } from "./scene.ts";

const txt = (id: string, characters: string, visible = true) => ({ type: "TEXT", name: "t", id, visible, characters, width: 10, height: 10 });
// two FRAMEs "Screen A" 1440×1236 told apart by childCount + title (the hidden TEXT skipped), one "Screen B"
const screenA1 = () => ({ type: "FRAME", name: "Screen A", id: "g13s:1", width: 1440, height: 1236, children: [txt("g13s:11", "Welcome back")] });
const screenA2 = () => ({ type: "FRAME", name: "Screen A", id: "g13s:2", width: 1440, height: 1236.2,
  children: [txt("g13s:21", "Draft note", false), txt("g13s:22", "Settings")] });
const screenB = () => ({ type: "FRAME", name: "Screen B", id: "g13s:3", width: 1440, height: 1236, children: [txt("g13s:31", "Other")] });

// ONE budget case and the title-walk case share these: a 3000-node frame whose every `name` read is counted.
const k6BigFrames = () => {
  const reads = { n: 0 };
  const counted = <T extends object>(n: T, name: string): T => Object.defineProperty(n, "name", { get: () => { reads.n++; return name; }, enumerable: true });
  const k6Big = (id: string, name: string, slot = true) => counted({ type: "FRAME", id, width: 800, height: 600, visible: true, children: [
    slot ? counted({ type: "FRAME", id: id + ":pt", visible: true, width: 10, height: 10, children: [counted({ ...txt(id + ":pt:t", "Same heading") }, "Title")] }, "Page Title")
      : counted({ ...txt(id + ":pt:t", "Same heading") }, "Heading"),
    counted({ ...txt(id + ":u", "Own " + id) }, "t"),
    ...Array.from({ length: 2997 }, (_, i) => counted({ type: "FRAME", id: id + ":" + i, width: 1, height: 1, visible: true, children: [] }, "f")),
  ] }, name);
  return { reads, k6Big };
};

export const cases: Case[] = [{
  name: "[children] listChildren: childCount + title on same-name, same-size rows",
  async run() {
    // [children] listChildren: two FRAMEs "Screen A" 1440×1236 told apart by childCount + title
    // (the hidden TEXT skipped), one "Screen B", one TEXT.
    const caption = txt("g13s:4", "Caption");
    // A third same-name pair that is too big to search: the title walk stops at its cap.
    const huge = (id: string) => ({ type: "FRAME", name: "Big", id, width: 10, height: 10,
      children: Array.from({ length: 5001 }, (_, i) => ({ type: "FRAME", name: "f", id: id + ":" + i, width: 1, height: 1, children: [] })) });
    const section = { type: "SECTION", name: "Flows", id: "g13s:0", children: [screenA1(), screenA2(), screenB(), caption, huge("g13s:5"), huge("g13s:6")] };
    // the "Page Title" search uses up its budget on a wide frame, and the first-text
    // fallback still gets one of its own: a heading that is node #2 is found. a hidden colliding row
    // is titled from its own (visible) text.
    const wide = (id: string, heading: string, visible = true) => ({ type: "FRAME", name: "Grid", id, width: 900, height: 600, visible,
      children: [txt(id + ":h", heading), ...Array.from({ length: 6000 }, (_, i) => ({ type: "FRAME", name: "cell", id: id + ":" + i, width: 1, height: 1, children: [] }))] });
    const hiddenTwin = (id: string, label: string, visible: boolean) => ({ type: "FRAME", name: "Sheet", id, width: 300, height: 200, visible, children: [txt(id + ":t", label)] });
    const section2 = { type: "SECTION", name: "More", id: "g13s:9", children: [wide("g13w:1", "Team members"), wide("g13w:2", "Projects"), hiddenTwin("g13w:3", "Filters", false), hiddenTwin("g13w:4", "Sort", true)] };
    const { api } = world({ nodes: { "g13s:0": section, "g13s:9": section2 } });
    const lc = await api.listChildren("g13s:0");
    const lc2 = await api.listChildren("g13s:9");
    const row2 = (id: string) => lc2.children.find((c) => c.id === id);
    ok("a colliding frame with 6000 cells and its heading first is titled by the fallback's own budget",
      row2("g13w:1")?.title === "Team members" && row2("g13w:2")?.title === "Projects" && !lc2.manifest.warnings.some((w) => /no title for 'Grid'/.test(w)));
    ok("a HIDDEN colliding row gets its own visible text as title (hidden:true kept)",
      row2("g13w:3")?.title === "Filters" && row2("g13w:3")?.hidden === true && row2("g13w:4")?.title === "Sort");
    const row = (id: string) => lc.children.find((c) => c.id === id);
    // pre-change: fails — childCount absent.
    ok("[children] childCount on every row with children (1, 2, 1), absent on the TEXT row",
      row("g13s:1")?.childCount === 1 && row("g13s:2")?.childCount === 2 && row("g13s:3")?.childCount === 1 && row("g13s:4")?.childCount === undefined);
    ok("[children] hasChildren still agrees with childCount", row("g13s:1")?.hasChildren === true && row("g13s:4")?.hasChildren === undefined);
    // pre-change: fails — title absent. The hidden "Draft note" is skipped (deriveTitle's rule).
    ok("[children] the two colliding rows carry their first VISIBLE text as title",
      row("g13s:1")?.title === "Welcome back" && row("g13s:2")?.title === "Settings");
    ok("[children] no title on a row with no name+size twin (Screen B, the TEXT)", row("g13s:3")?.title === undefined && row("g13s:4")?.title === undefined);
    ok("[children] a colliding row too big to search gets no title, and says so",
      row("g13s:5")?.title === undefined && lc.manifest.warnings.some((w) => /no title for 'Big' \(g13s:5\): more than 5000 nodes/.test(w)));
    const notes = lc.manifest.warnings.filter((w) => /share name/.test(w));
    ok("[children] one manifest warning per collision group, naming the group and its ids",
      notes.length === 2 && notes.some((w) => /^2 children share name 'Screen A' and size 1440×1236 — told apart by `title`\/`childCount`.*dtwin screenshot.*g13s:1, g13s:2/.test(w)));
  },
}, {
  name: "[children] a note about many rows of one name does not repeat every id",
  async run() {
    const icons = Array.from({ length: 900 }, (_, i) => ({ type: "FRAME", name: "icon", id: `ic:${i}`, width: 24, height: 24, children: [] }));
    const { api } = world({ nodes: { "ic:all": { type: "SECTION", name: "Icons", id: "ic:all", children: icons } } });
    const lc = await api.listChildren("ic:all");
    const note = lc.manifest.warnings.find((w) => /share name 'icon'/.test(w)) ?? "";
    ok("[children] 900 rows of one name: the note names the first 20 and counts the rest, and the listing has every row",
      /^900 children share name 'icon'/.test(note) && (note.match(/ic:\d+/g) ?? []).length === 20 && /and 880 more rows with that name and size in this listing/.test(note) && lc.children.length === 900);
  },
}, {
  name: "colliding rows whose titles match too: `distinctTexts`",
  async run() {
    // colliding rows whose titles match too: `distinctTexts` — <= 3 texts that row shows and its twins
    // do not. Texts NO twin has come first (U), then those not on EVERY row (N∖U); placeholders and hidden
    // texts are skipped; each cut to 60 chars. The unique text sits late, behind the shared chrome.
    const chrome = (id: string) => [
      { type: "FRAME", name: "Page Title", id: id + ":pt", visible: true, width: 10, height: 10, children: [{ ...txt(id + ":pt:t", "Shared heading"), name: "Title" }] },
      ...["Home", "Reports", "Settings", "Help", "Sign out"].map((t, i) => txt(id + ":c" + i, t)),
    ];
    const k6Screen = (id: string, extra: FakeNode[]) => ({ type: "FRAME", name: "Screen", id, width: 1440, height: 900, children: [...chrome(id), ...extra] });
    const longText = "A very long status line that goes on well past the sixty character cut";
    const k6Rows = [
      k6Screen("g21k:1", [txt("g21k:1a", "Gamma shared"), txt("g21k:1h", "Draft only", false), txt("g21k:1b", "Alpha only")]),
      k6Screen("g21k:2", [txt("g21k:2p", "Label"), txt("g21k:2a", "Beta only"), txt("g21k:2b", longText)]),
      k6Screen("g21k:3", [txt("g21k:3a", "Gamma shared"), txt("g21k:3b", "Line one\n  Line\ttwo ")]),
    ];
    const k6Titled = (id: string, title: string) => ({ type: "FRAME", name: "Card", id, width: 300, height: 200, children: [txt(id + ":t", title), txt(id + ":u", "Only " + title)] });
    // Too big to read whole: the shared first text is the title of both; the walk ends at the cap (soft), so
    // the early unique text is found and the late one is not — no throw.
    const k6Huge = (id: string, early: string) => ({ type: "FRAME", name: "Huge", id, width: 50, height: 50, children: [txt(id + ":s", "Shared top"), txt(id + ":e", early),
      ...Array.from({ length: 5001 }, (_, i) => ({ type: "FRAME", name: "f", id: id + ":" + i, width: 1, height: 1, children: [] })), txt(id + ":l", "Late " + early)] });
    const k6Section = { type: "SECTION", name: "Flows", id: "g21k:0", children: [...k6Rows, k6Titled("g21k:4", "One"), k6Titled("g21k:5", "Two"),
      k6Huge("g21k:6", "First huge"), k6Huge("g21k:7", "Second huge")] };
    const { api } = world({ nodes: { "g21k:0": k6Section } });
    let k6: ListChildrenResult | null = null;
    let k6Err: Thrown | null = null;
    try { k6 = await api.listChildren("g21k:0"); } catch (e) { k6Err = thrown(e); }
    const k6Row = (id: string) => k6?.children.find((c) => c.id === id);
    ok("listChildren over a too-big colliding pair does not throw (" + (k6Err ? k6Err.message : "") + ")", !!k6 && !k6Err);
    ok("the three 'Screen' rows share their title", ["g21k:1", "g21k:2", "g21k:3"].every((id) => k6Row(id)?.title === "Shared heading"));
    ok("a row's own text comes first, ahead of a text only some twins share",
      JSON.stringify(k6Row("g21k:1")?.distinctTexts) === '["Alpha only","Gamma shared"]');
    ok("a placeholder is skipped and each text is cut to 60 chars",
      JSON.stringify(k6Row("g21k:2")?.distinctTexts) === JSON.stringify(["Beta only", longText.slice(0, 60)]));
    ok("a multi-line text is one line (whitespace and line breaks collapsed), ahead of a text only some twins share",
      JSON.stringify(k6Row("g21k:3")?.distinctTexts) === '["Line one Line two","Gamma shared"]');
    ok("rows whose titles already differ get no distinctTexts", k6Row("g21k:4")?.title === "One" && k6Row("g21k:4")?.distinctTexts === undefined &&
      k6Row("g21k:5")?.distinctTexts === undefined);
    ok("a pair past the visit cap gets partial lists (the early text, never the late one) and a warning",
      JSON.stringify(k6Row("g21k:6")?.distinctTexts) === '["First huge"]' && JSON.stringify(k6Row("g21k:7")?.distinctTexts) === '["Second huge"]' &&
      !!k6?.manifest.warnings.some((w) => /`distinctTexts` for 'Huge' \(g21k:6\) read only its first 5000 nodes/.test(w)));
    ok("no row lists more than 3 texts",
      !!k6 && k6.children.every((c) => (c.distinctTexts || []).length <= 3));
    ok("the collision note names `distinctTexts`",
      !!k6?.manifest.warnings.some((w) => /^3 children share name 'Screen' .*told apart by `title`\/`childCount`\/`distinctTexts`/.test(w)));
  },
}, {
  name: "ONE budget of 20000 extra node reads for the whole listing",
  async run() {
    // ONE budget of 20000 extra node reads for the whole listing, shared across collision groups: two
    // groups of four 3000-node twins (a cheap "Page Title" title each, so the reads are distinctTexts'). Six rows
    // fit (18000), the 7th runs it out mid-walk, the 8th is never read — then NO row of that group gets any (a
    // "unique" text cannot be claimed against unread twins), one warning names them, no throw, and the listing reads no
    // more than the budget plus the title walks (counted on every node's `name`). A cheap pair after the heavy groups
    // is still titled (the title search never depends on the spent budget).
    const { reads, k6Big } = k6BigFrames();
    const k6BigSection = { type: "SECTION", name: "Explorations", id: "g21b:0", children: [
      ...[1, 2, 3, 4].map((i) => k6Big("g21b:a" + i, "Big A")), ...[1, 2, 3, 4].map((i) => k6Big("g21b:b" + i, "Big B")),
      ...["Alpha", "Beta"].map((t, i) => ({ type: "FRAME", name: "Small", id: "g21b:s" + i, width: 20, height: 20, visible: true,
        children: [{ type: "FRAME", name: "Page Title", id: "g21b:s" + i + ":pt", width: 10, height: 10, visible: true, children: [{ ...txt("g21b:s" + i + ":t", t), name: "Title" }] }] }))] };
    const { api } = world({ nodes: { "g21b:0": k6BigSection } });
    let k6b: ListChildrenResult | null = null;
    let k6bErr: Thrown | null = null;
    reads.n = 0;
    try { k6b = await api.listChildren("g21b:0"); } catch (e) { k6bErr = thrown(e); }
    const k6Reads = reads.n;
    const k6bRow = (id: string) => k6b?.children.find((c) => c.id === id);
    ok("a listing of many big colliding frames does not throw (" + (k6bErr ? k6bErr.message : "") + ")", !!k6b && !k6bErr);
    ok("reads stay within the listing budget (20000) plus the title walks (" + k6Reads + ")", k6Reads <= 20000 + 200);
    ok("a group read in full before the budget ran out gets its own texts",
      ["g21b:a1", "g21b:a2", "g21b:a3", "g21b:a4"].every((id) => k6bRow(id)?.distinctTexts?.[0] === "Own " + id));
    ok("the group the budget ran out in gets NO distinctTexts — not even its fully read rows (twins unread)",
      ["g21b:b1", "g21b:b2", "g21b:b3", "g21b:b4"].every((id) => k6bRow(id)?.distinctTexts === undefined) && k6bRow("g21b:b4")?.title === "Same heading");
    ok("a cheap pair AFTER the spent budget is still titled",
      k6bRow("g21b:s0")?.title === "Alpha" && k6bRow("g21b:s1")?.title === "Beta");
    ok("ONE warning names the listing budget and the rows it skipped",
      k6b?.manifest.warnings.filter((w) => /distinctTexts/.test(w) && /budget/.test(w)).length === 1 &&
      !!k6b.manifest.warnings.some((w) => /^`distinctTexts` skipped for 4 row\(s\) \(g21b:b1, g21b:b2, g21b:b3, g21b:b4\): the listing's budget of 20000 node reads ran out/.test(w)));
  },
}, {
  name: "the title search and distinctTexts share one walk",
  async run() {
    // The same walk feeds both: with no "Page Title" slot the title search reads every node of each frame, and
    // distinctTexts then walks those SAME (memoised) nodes for free. Four "Primer" twins with a cheap "Page Title" slot
    // go first and spend ~12000 of the 20000 distinctTexts budget on fresh reads; the six slot-less "Walked" rows
    // (18000 nodes, read by the title search, inside the title budget) must then cost distinctTexts nothing — were the
    // cached visits charged, the budget would run out and the "Walked" group would get none. All ten rows get theirs, no
    // budget warning, and the listing reads each node about once (a second walk per row would read far more).
    const { reads, k6Big } = k6BigFrames();
    const k6WalkedSection = { type: "SECTION", name: "Explorations", id: "g21w:0", children: [
      ...[1, 2, 3, 4].map((i) => k6Big("g21w:p" + i, "Primer")), ...[1, 2, 3, 4, 5, 6].map((i) => k6Big("g21w:" + i, "Walked", false))] };
    const { api } = world({ nodes: { "g21w:0": k6WalkedSection } });
    reads.n = 0;
    const k6w = await api.listChildren("g21w:0");
    const k6Reads = reads.n;
    ok("nodes the title search already read cost distinctTexts nothing: every row gets its own text, no budget warning, ~one read per node (" + k6Reads + ")",
      k6w.children.length === 10 && k6w.children.every((c) => c.title === "Same heading" && c.distinctTexts?.[0] === "Own " + c.id) && k6Reads <= 10 * 3000 + 300 &&
      !k6w.manifest.warnings.some((w) => /budget/.test(w)));
  },
}, {
  name: "[children] listChildren: ONE title budget for the whole listing caps the title walks",
  async run() {
    // 30 "Mobile" 375×812 children of ~4000 nodes each, every title distinct (no "Page Title" slot, so each title
    // search reads its whole frame). A per-row cap alone would read ~120000 nodes; the listing-wide title budget
    // (20000) plus the distinctTexts one (20000) hold it to ~40000. The rows past it get no title, ONE warning names
    // them and points at what `list children` can't do itself (a screenshot, or listing inside a row) — not at
    // `list children <page id>`, which is this very command.
    const reads = { n: 0 };
    const counted = <T extends object>(n: T, name: string): T => Object.defineProperty(n, "name", { get: () => { reads.n++; return name; }, enumerable: true });
    const mobile = (id: string) => counted({ type: "FRAME", id, width: 375, height: 812, visible: true, children: [
      counted({ ...txt(id + ":t", "Screen " + id) }, "t"),
      ...Array.from({ length: 3999 }, (_, i) => counted({ type: "FRAME", id: id + ":" + i, width: 1, height: 1, visible: true, children: [] }, "f")),
    ] }, "Mobile");
    const section = { type: "SECTION", name: "Flows", id: "g24:0", children: Array.from({ length: 30 }, (_, i) => mobile("g24:" + i)) };
    const { api } = world({ nodes: { "g24:0": section } });
    reads.n = 0;
    const lc = await api.listChildren("g24:0");
    const lcReads = reads.n;
    const titled = lc.children.filter((r) => r.title !== undefined);
    ok("[children] title + distinctTexts walks stay under ONE listing-wide ceiling of 40000 reads plus the rows (" + lcReads + ")",
      lcReads <= 20000 + 20000 + 1000);
    ok("[children] the first rows are titled before the title budget runs out, the rest are not (" + titled.length + " titled)",
      lc.children[0]?.title === "Screen g24:0" && titled.length >= 4 && titled.length < 30 &&
      lc.children.slice(titled.length).every((r) => r.title === undefined));
    ok("[children] ONE warning names the title budget and the rows it skipped, with a hint list children can act on",
      lc.manifest.warnings.filter((w) => /^`title` skipped for /.test(w)).length === 1 &&
      lc.manifest.warnings.some((w) => new RegExp("^`title` skipped for " + (30 - titled.length) + " row\\(s\\) \\(g24:" + titled.length +
        ", .*budget of 20000 node reads for titles ran out — `dtwin screenshot <id> --scale 0\\.25` each, or `dtwin list children <row id>` to look inside one with hasChildren: true$").test(w)) &&
      !lc.manifest.warnings.some((w) => /list children <page id>/.test(w)));
    ok("[children] the collision note is still given once", lc.manifest.warnings.filter((w) => /^30 children share name 'Mobile'/.test(w)).length === 1);
    // A small listing is untouched: both twins titled, no budget warning.
    const { api: small } = world({ nodes: { "g24s:0": { type: "SECTION", name: "Small", id: "g24s:0", children: [screenA1(), screenA2(), screenB()] } } });
    const sm = await small.listChildren("g24s:0");
    ok("[children] a small listing is unchanged: both twins titled, no budget warning",
      sm.children[0]?.title === "Welcome back" && sm.children[1]?.title === "Settings" && sm.children[2]?.title === undefined &&
      !sm.manifest.warnings.some((w) => /budget/.test(w)));
  },
}, {
  name: "[children] listPages depth 2: childCount through the same summarize(), title on colliding frames, the per-page note",
  async run() {
    // listPages depth 2: childCount through the same summarize(), plus the same title listChildren gives —
    // on the colliding "Screen A" pair only (the hidden TEXT skipped), never on "Screen B".
    const { api } = world({ pages: [{ type: "PAGE", name: "Flows", id: "g13pg:1", loadAsync: async () => {}, children: [screenA1(), screenA2(), screenB()] }] });
    const lp = await api.listPages({ depth: 2 });
    const lpFrames = lp.pages[0]?.frames || [];
    ok("[children] listPages frames carry childCount", lpFrames.map((f) => f.childCount).join() === "1,2,1");
    ok("[list] colliding top-level frames carry their first VISIBLE text as title",
      lpFrames[0]?.title === "Welcome back" && lpFrames[1]?.title === "Settings");
    ok("[list] a frame with no name+size twin gets no title", lpFrames[2]?.id === "g13s:3" && lpFrames[2]?.title === undefined);
    ok("[list] titles that tell the pair apart add no distinctTexts", lpFrames.every((f) => f.distinctTexts === undefined));
    ok("[children] listPages notes the same-name group once, per page, naming title/distinctTexts",
      lp.manifest.warnings.filter((w) => /^page 'Flows': 2 frames share name 'Screen A' and size 1440×1236 — told apart by `title`\/`childCount`\/`distinctTexts`/.test(w)).length === 1);
  },
}, {
  name: "[list] listPages: colliding frames whose titles match (or are missing) get distinctTexts",
  async run() {
    // Three "Desktop" 1440×1024 frames with the same heading: distinctTexts tell them apart. A hidden pair
    // where one row has only a hidden text: no title on it (missing counts as a match), its twin titled,
    // and distinctTexts on the titled row; the hidden row keeps hidden:true and its own visible-text title.
    const desk = (id: string, own: string) => ({ type: "FRAME", name: "Desktop", id, width: 1440, height: 1024, visible: true,
      children: [txt(id + ":h", "Dashboard"), txt(id + ":n", "Nav"), txt(id + ":o", own)] });
    const sheet = (id: string, kids: FakeNode[], visible = true, name = "Sheet") => ({ type: "FRAME", name, id, width: 300, height: 200, visible, children: kids });
    const { api } = world({ pages: [
      { type: "PAGE", name: "Web", id: "g22p:1", loadAsync: async () => {}, children: [desk("g22d:1", "Revenue"), desk("g22d:2", "Users"), desk("g22d:3", "Billing")] },
      { type: "PAGE", name: "Sheets", id: "g22p:2", loadAsync: async () => {}, children: [
        sheet("g22s:1", [txt("g22s:1a", "Draft", false)]), sheet("g22s:2", [txt("g22s:2a", "Filters")]),
        sheet("g22s:3", [txt("g22s:3a", "Sort")], false, "Panel"), sheet("g22s:4", [txt("g22s:4a", "Group")], true, "Panel"),
      ] },
    ] });
    const lp = await api.listPages({ depth: 2 });
    const f = (id: string) => lp.pages.flatMap((p) => p.frames || []).find((x) => x.id === id);
    ok("[list] the three Desktop frames share their title", ["g22d:1", "g22d:2", "g22d:3"].every((id) => f(id)?.title === "Dashboard"));
    ok("[list] equal titles → each Desktop frame gets its own text as distinctTexts",
      JSON.stringify(["g22d:1", "g22d:2", "g22d:3"].map((id) => f(id)?.distinctTexts)) === '[["Revenue"],["Users"],["Billing"]]');
    ok("[list] a frame whose only text is hidden has no title; its twin is titled and gets distinctTexts",
      f("g22s:1")?.title === undefined && f("g22s:1")?.distinctTexts === undefined && f("g22s:2")?.title === "Filters" &&
      JSON.stringify(f("g22s:2")?.distinctTexts) === '["Filters"]');
    ok("[list] a HIDDEN colliding frame is titled from its own visible text (hidden:true kept)",
      f("g22s:3")?.title === "Sort" && f("g22s:3")?.hidden === true && f("g22s:4")?.title === "Group");
    ok("[list] one note per page's group, prefixed by its page",
      lp.manifest.warnings.filter((w) => /^page 'Web': 3 frames share name 'Desktop' and size 1440×1024 — told apart by `title`\/`childCount`\/`distinctTexts`/.test(w)).length === 1 &&
      lp.manifest.warnings.filter((w) => /^page 'Sheets': 2 frames share name '(Sheet|Panel)'/.test(w)).length === 2);
  },
}, {
  name: "[list] listPages: ONE distinctTexts budget across all pages",
  async run() {
    // Two pages, each with a group of four 3000-node twins (cheap "Page Title" titles, so the reads are
    // distinctTexts'). A per-page budget would give both groups theirs (≈12000 each); the one listing-wide
    // budget of 20000 runs out in page two's group, which then gets none, and one warning says so.
    const { reads, k6Big } = k6BigFrames();
    const { api } = world({ pages: [
      { type: "PAGE", name: "One", id: "g22b:p1", loadAsync: async () => {}, children: [1, 2, 3, 4].map((i) => k6Big("g22b:a" + i, "Big A")) },
      { type: "PAGE", name: "Two", id: "g22b:p2", loadAsync: async () => {}, children: [1, 2, 3, 4].map((i) => k6Big("g22b:b" + i, "Big A")) },
    ] });
    reads.n = 0;
    const lp = await api.listPages({ depth: 2 });
    const lpReads = reads.n;
    const f = (id: string) => lp.pages.flatMap((p) => p.frames || []).find((x) => x.id === id);
    ok("[list] reads stay within ONE listing budget (20000) plus the title walks (" + lpReads + ")", lpReads <= 20000 + 200);
    ok("[list] page one's group, read in full, gets its own texts",
      ["g22b:a1", "g22b:a2", "g22b:a3", "g22b:a4"].every((id) => f(id)?.distinctTexts?.[0] === "Own " + id));
    ok("[list] page two's group, where the shared budget ran out, gets none (still titled)",
      ["g22b:b1", "g22b:b2", "g22b:b3", "g22b:b4"].every((id) => f(id)?.distinctTexts === undefined && f(id)?.title === "Same heading"));
    ok("[list] ONE warning names the listing budget and the skipped rows",
      lp.manifest.warnings.filter((w) => /distinctTexts/.test(w) && /budget/.test(w)).length === 1 &&
      lp.manifest.warnings.some((w) => /^`distinctTexts` skipped for 4 row\(s\) \(g22b:b1, g22b:b2, g22b:b3, g22b:b4\)/.test(w)));
  },
}, {
  name: "[list] listPages: ONE title budget across all pages caps the title walks",
  async run() {
    // 10 pages × 10 "Mobile" 375×812 frames of ~4000 nodes each, every title distinct (no "Page Title" slot, so
    // each title search reads its whole frame). A per-row cap alone would read ~400000 nodes on a call documented as
    // the cheap first one; the listing-wide title budget (20000) plus the distinctTexts one (20000) hold it to ~40000.
    const reads = { n: 0 };
    const counted = <T extends object>(n: T, name: string): T => Object.defineProperty(n, "name", { get: () => { reads.n++; return name; }, enumerable: true });
    const mobile = (id: string) => counted({ type: "FRAME", id, width: 375, height: 812, visible: true, children: [
      counted({ ...txt(id + ":t", "Screen " + id) }, "t"),
      ...Array.from({ length: 3999 }, (_, i) => counted({ type: "FRAME", id: id + ":" + i, width: 1, height: 1, visible: true, children: [] }, "f")),
    ] }, "Mobile");
    const pages = Array.from({ length: 10 }, (_, p) => ({ type: "PAGE", name: "P" + p, id: "g23p:" + p, loadAsync: async () => {},
      children: Array.from({ length: 10 }, (_, i) => mobile("g23:" + p + "_" + i)) }));
    const { api } = world({ pages });
    reads.n = 0;
    const lp = await api.listPages({ depth: 2 });
    const lpReads = reads.n;
    const rows = lp.pages.flatMap((p) => p.frames || []);
    const titled = rows.filter((r) => r.title !== undefined);
    ok("[list] title + distinctTexts walks stay under ONE listing-wide ceiling of 40000 reads plus the top level (" + lpReads + ")",
      lpReads <= 20000 + 20000 + 1000);
    ok("[list] the first frames are titled before the title budget runs out (" + titled.length + " titled)",
      rows[0]?.title === "Screen g23:0_0" && titled.length >= 4 && titled.length < 10);
    ok("[list] ONE warning names the title budget and the rows it skipped",
      lp.manifest.warnings.filter((w) => /^`title` skipped for /.test(w)).length === 1 &&
      lp.manifest.warnings.some((w) => new RegExp("^`title` skipped for " + (rows.length - titled.length) + " row\\(s\\) \\(g23:0_" + titled.length +
        ", .*budget of 20000 node reads for titles ran out — `dtwin list children <page id>` may title more \\(one page, its own budget\\); `dtwin screenshot <id> --scale 0\\.25` each for rows still untitled$").test(w)));
    ok("[list] every page still gets its collision note", lp.pages.every((p) => lp.manifest.warnings.some((w) => w.startsWith("page '" + p.name + "': 10 frames share name 'Mobile'"))));
  },
}, {
  name: "[list] one page alone spends the title budget: `list children <page id>` titles no more, so the hint names a screenshot",
  async run() {
    // ONE page, six "Mobile" twins of ~4500 nodes each, every title distinct, no "Page Title" slot. Four titles fit in
    // 20000 reads; the page-scoped retry has the same budget over the same rows, so it titles the same four and
    // leaves the same two — the `dtwin list` hint must say the retry MAY help, and name a screenshot for the rest.
    const mobile = (id: string) => ({ type: "FRAME", name: "Mobile", id, width: 375, height: 812, visible: true, children: [
      txt(id + ":t", "Screen " + id),
      ...Array.from({ length: 4499 }, (_, i) => ({ type: "FRAME", name: "f", id: id + ":" + i, width: 1, height: 1, visible: true, children: [] })),
    ] });
    const page = { type: "PAGE", name: "Only", id: "g25p:1", loadAsync: async () => {}, children: Array.from({ length: 6 }, (_, i) => mobile("g25:" + i)) };
    const { api } = world({ pages: [page], nodes: { "g25p:1": page } });
    const lp = await api.listPages({ depth: 2 });
    const lc = await api.listChildren("g25p:1");
    const lpTitled = (lp.pages[0]?.frames || []).filter((f) => f.title !== undefined).map((f) => f.id);
    const lcTitled = lc.children.filter((c) => c.title !== undefined).map((c) => c.id);
    ok("[list] `dtwin list` titles 4 of the 6 (" + lpTitled.join() + ")", lpTitled.join() === "g25:0,g25:1,g25:2,g25:3");
    ok("[list] `list children <page id>` titles the same 4, no more (" + lcTitled.join() + ")", lcTitled.join() === lpTitled.join());
    ok("[list] the `dtwin list` hint says the retry MAY title more and names a screenshot for the rest",
      lp.manifest.warnings.some((w) => /^`title` skipped for 2 row\(s\) \(g25:4, g25:5\): .* — `dtwin list children <page id>` may title more \(one page, its own budget\); `dtwin screenshot <id> --scale 0\.25` each for rows still untitled$/.test(w)) &&
      !lp.manifest.warnings.some((w) => /titles them/.test(w)));
  },
}, {
  name: "[list] listPages: no collisions → output unchanged, nothing below the top level read",
  async run() {
    // The default case: no two frames share name + size, so the reply is exactly what it was before titles
    // (no title, no distinctTexts, no extra warning), and no node below a page's top level is read.
    const reads = { n: 0 };
    const deep = (id: string, name: string, w: number) => ({ type: "FRAME", name, id, width: w, height: 100, visible: true,
      children: [Object.defineProperty({ ...txt(id + ":t", "Body") }, "name", { get: () => { reads.n++; return "t"; }, enumerable: true })] });
    const { api } = world({ pages: [
      { type: "PAGE", name: "Home", id: "g22n:p1", loadAsync: async () => {}, children: [deep("g22n:1", "Desktop", 1440), deep("g22n:2", "Desktop", 390), deep("g22n:3", "Mobile", 390)] },
      { type: "PAGE", name: "Empty", id: "g22n:p2", loadAsync: async () => {}, children: [] },
    ] });
    reads.n = 0;
    const lp = await api.listPages({ depth: 2 });
    const { exportedAt: _at, ...rest } = lp;
    const expected = {
      file: "My File", depth: 2,
      pages: [
        { name: "Home", id: "g22n:p1", frames: [
          { name: "Desktop", id: "g22n:1", type: "FRAME", w: 1440, h: 100, childCount: 1 },
          { name: "Desktop", id: "g22n:2", type: "FRAME", w: 390, h: 100, childCount: 1 },
          { name: "Mobile", id: "g22n:3", type: "FRAME", w: 390, h: 100, childCount: 1 },
        ] },
        { name: "Empty", id: "g22n:p2", frames: [] },
      ],
      manifest: { pages: 2, frames: 3, warnings: [] },
    };
    ok("[list] no collisions: the reply is byte-for-byte the pre-title shape (" + JSON.stringify(rest) + ")", JSON.stringify(rest) === JSON.stringify(expected));
    ok("[list] no collisions: no node below the top level is read (" + reads.n + ")", reads.n === 0);
  },
}];

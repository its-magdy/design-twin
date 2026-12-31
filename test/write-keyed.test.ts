// A tree spec from disk (bridge/src/spec-file.ts) and a keyed re-send's plan (bridge/src/tree-diff.ts): the pure halves of
// docs/write-plane-spec.md decisions 10 and 11. The plugin half (finding the result, applying the plan) is in
// test/harness/writes.ts; the MCP tool end to end in test/mcp-smoke.test.ts.
//   bun test/write-keyed.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { loadSpecFiles, MAX_SPEC_FILE_BYTES } from "../bridge/src/spec-file.ts";
import { checkPatch } from "../bridge/src/patch-spec.ts";
import { canonical, ownSpec, planUpdate, type OldNode } from "../bridge/src/tree-diff.ts";
import { matchChildren, matcher } from "../bridge/src/tree-match.ts";
import { MAX_KEY_LENGTH, type TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { checkTree } from "../bridge/src/tree-check.ts";
import { writeOpError, writeOpPreview } from "../bridge/src/commands.ts";
import { VERBS } from "../bridge/src/verbs.ts";
import { COMMAND_ROWS } from "../bridge/src/cli-commands.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-keyed-"));
const file = (name: string, text: string): string => { const p = path.join(dir, name); fs.writeFileSync(p, text); return p; };
const inside = (p: string): string => path.resolve(dir, p);

console.log("\na spec from disk:");
{
  const spec = { name: "Card", key: "card", layout: { display: "flex", flexDirection: "column" }, children: [{ text: "Hi", handle: "hi" }] };
  file("card.json", JSON.stringify(spec, null, 2));
  const r = loadSpecFiles([{ op: "createTree", treeFile: "card.json", page: "Screens" }], inside, dir);
  check("a path is read into `tree`, and the path is gone", "ops" in r && JSON.stringify(r.ops) === JSON.stringify([{ op: "createTree", page: "Screens", tree: spec }]));
  const inline = [{ op: "createTree" as const, tree: spec, page: "Screens" }];
  const viaPath = "ops" in r ? r.ops : [];
  check("the dry run of a spec by path is the dry run of the same spec inline",
    JSON.stringify(viaPath.map((o, i) => writeOpPreview({ ...o, op: "createTree" }, i))) === JSON.stringify(inline.map((o, i) => writeOpPreview(o, i))));

  // The same validation: a bad spec by path is refused with exactly the inline refusal.
  const badSpec = { name: "Card", children: [{ text: "Hi", key: "nested" }], fills: [{ type: "solid", color: "red" }] };
  file("bad.json", JSON.stringify(badSpec));
  const bad = loadSpecFiles([{ op: "createTree", treeFile: "bad.json" }], inside, dir);
  const badOps = "ops" in bad ? bad.ops : [];
  const loadedErr = badOps[0] ? writeOpError(badOps[0], 0) : "not loaded";
  const inlineErr = writeOpError({ op: "createTree", tree: badSpec }, 0);
  check("an invalid spec by path is refused with the inline spec's own refusal", loadedErr !== null && loadedErr === inlineErr && /ops\[0\]\.tree\.fills\[0\]\.color/.test(loadedErr));

  const missing = loadSpecFiles([{ op: "createTree", treeFile: "nope.json" }], inside, dir);
  check("a missing file: refused, naming the op and the full path", "error" in missing && missing.error === "ops[0].treeFile: no file at " + path.join(dir, "nope.json"));
  file("broken.json", "{ \"name\": ");
  const broken = loadSpecFiles([{ op: "createTree", treeFile: "broken.json" }], inside, dir);
  check(`a file that is not JSON: refused, saying so, the parser's text not passed on (${"error" in broken ? broken.error : "read"})`, "error" in broken && broken.error === "ops[0].treeFile: " + path.join(dir, "broken.json") + " is not valid JSON");
  // A symbolic link inside the directory to a file outside it is refused, nothing of that file read (the server's own
  // check is by name only); one to a file inside is read. The file outside is not JSON: its text must not come back.
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-keyed-out-"));
  fs.writeFileSync(path.join(outDir, "secret.txt"), "SECRET_TOKEN=abc123");
  fs.writeFileSync(path.join(outDir, "outside.json"), JSON.stringify(spec));
  fs.symlinkSync(path.join(outDir, "secret.txt"), path.join(dir, "leak.json"));
  fs.symlinkSync(path.join(outDir, "outside.json"), path.join(dir, "outlink.json"));
  fs.symlinkSync(outDir, path.join(dir, "shared"));
  fs.symlinkSync(path.join(dir, "card.json"), path.join(dir, "inlink.json"));
  const leak = loadSpecFiles([{ op: "createTree", treeFile: "leak.json" }], inside, dir);
  check(`a spec file that is a link to a file outside the directory is refused, nothing of it read (${"error" in leak ? leak.error : "read"})`,
    "error" in leak && /ops\[0\]\.treeFile: \S*leak\.json leads, through a symbolic link, to .*secret\.txt, outside the directory this server was started in/.test(leak.error) && !leak.error.includes("SECRET"));
  const outJson = loadSpecFiles([{ op: "createTree", treeFile: "outlink.json" }], inside, dir);
  check("…and so is one to a valid spec outside (it never reaches the file)", "error" in outJson && /leads, through a symbolic link/.test(outJson.error));
  const viaDir = loadSpecFiles([{ op: "createTree", treeFile: "shared/outside.json" }], inside, dir);
  check("…and one under a linked directory", "error" in viaDir && /leads, through a symbolic link, to .*outside\.json/.test(viaDir.error));
  const inLink = loadSpecFiles([{ op: "createTree", treeFile: "inlink.json" }], inside, dir);
  check("a link to a file inside the directory is read", "ops" in inLink && JSON.stringify(inLink.ops) === JSON.stringify([{ op: "createTree", tree: spec }]));
  fs.rmSync(outDir, { recursive: true, force: true });
  const both = loadSpecFiles([{ op: "createTree", tree: spec, treeFile: "card.json" }], inside, dir);
  check("a path beside an inline spec: refused (one or the other)", "error" in both && /give the spec inline \(`tree`\) or as a path \(`treeFile`\), not both/.test(both.error));
  const wrongOp = loadSpecFiles([{ op: "patch", nodeId: "1:2", treeFile: "card.json" }], inside, dir);
  check("a path on an op other than createTree: refused", "error" in wrongOp && /only a createTree op takes a spec from a file/.test(wrongOp.error));
  fs.mkdirSync(path.join(dir, "a-dir"));
  const isDir = loadSpecFiles([{ op: "createTree", treeFile: "a-dir" }], inside, dir);
  check("a directory: refused", "error" in isDir && /is not a file/.test(isDir.error));
  file("huge.json", " ".repeat(MAX_SPEC_FILE_BYTES + 1));
  const huge = loadSpecFiles([{ op: "createTree", treeFile: "huge.json" }], inside, dir);
  check("a file over the cap: refused before it is read", "error" in huge && /a spec file is at most/.test(huge.error));
  const outside = loadSpecFiles([{ op: "createTree", treeFile: "../x.json" }], (p, what) => { throw new Error(`${what} must stay inside the directory (got ${p})`); });
  check("a path the server refuses (outside its directory): that refusal, verbatim", "error" in outside && outside.error === "ops[0].treeFile must stay inside the directory (got ../x.json)");
  const untouched = loadSpecFiles([{ op: "createFrame", name: "X" }, { op: "createTree", tree: spec }], inside, dir);
  check("ops without a path pass through as they are", "ops" in untouched && untouched.ops.length === 2 && untouched.ops[1]?.tree === spec);
  check("over the bridge a path is refused: the MCP server reads it, the plugin never does",
    writeOpError({ op: "createTree", tree: spec, treeFile: "card.json" }, 2) === "`ops[2].treeFile`: a spec path is read by figma_write on the MCP server; send the spec itself as `tree`");
}

console.log("\nwrites stay on the MCP server:");
{
  const words = [...VERBS, ...COMMAND_ROWS.map((r) => r.flag ?? "")];
  check("the CLI has no verb or flag that writes (write, patch, create, apply, tree, spec)", !words.some((w) => /write|patch|create|apply|tree|spec/i.test(w)));
  const src = path.join(import.meta.dirname, "..", "bridge", "src");
  const senders = fs.readdirSync(src).filter((f) => f.endsWith(".ts") && /\bask(?:Write)?\(\s*"write"/.test(fs.readFileSync(path.join(src, f), "utf8")));
  check("the bridge's `write` command is sent from figma_write alone (figma-mcp.ts)", senders.join() === "figma-mcp.ts");
}

console.log("\nthe key:");
{
  check("a key on the root is accepted", checkTree({ key: "settings", name: "S" }).problems.length === 0);
  check("a key below the root is refused", checkTree({ children: [{ key: "x" }] }).problems.some((p) => p === "tree.children[0]: `key` names a whole result, so only the root carries it"));
  check("an empty key is refused", checkTree({ key: " " }).problems.some((p) => /tree\.key must be a non-empty string/.test(p)));
  check("a key over the cap is refused", checkTree({ key: "k".repeat(MAX_KEY_LENGTH + 1) }).problems.some((p) => /at most 200 characters/.test(p)));
  check("a patch cannot set a key", checkPatch({ key: "x" }).problems.some((p) => /set\.key: a patch cannot set it — a key names a createTree result/.test(p)));
  const step = writeOpPreview({ op: "createTree", tree: { key: "settings", name: "S" } }, 0);
  check("the dry run says a keyed spec updates the earlier result when there is one", /key 'settings': when the file already holds this key's earlier result, that result is updated in place/.test(step.change ?? ""));
}

// ---- the plan: an old result (each node's ref is its name here) against a new spec
/** An old result from a spec: what the plugin reads back off the nodes. Each node's ref is its path. */
function old(spec: TreeNodeSpec, at = "root"): OldNode<string> {
  return { ref: at, spec: ownSpec(spec), children: (spec.children ?? []).map((c, i) => old(c, at + "/" + (c.handle ?? c.name ?? String(i)))) };
}
const base: TreeNodeSpec = {
  key: "s", name: "Screen", box: { w: 390, h: 844 }, layout: { display: "flex", flexDirection: "column", gap: 16 }, fills: [{ type: "solid", color: "#ffffff" }],
  children: [
    { text: "Hello", name: "Title", handle: "title", font: { size: 24 } },
    { name: "Card", layout: { display: "flex", padding: [8, 8, 8, 8] }, children: [{ text: "A", name: "A" }, { text: "B", name: "B" }] },
    { component: "Button", handle: "btn", props: { Label: "Go" } },
  ],
};
const clone = (s: TreeNodeSpec): TreeNodeSpec => JSON.parse(JSON.stringify(s)) as TreeNodeSpec;
const kidsOf = (s: TreeNodeSpec): TreeNodeSpec[] => s.children ?? [];
const at = (s: TreeNodeSpec, ...path: number[]): TreeNodeSpec => {
  let n = s;
  for (const i of path) { const c = kidsOf(n)[i]; if (!c) throw new Error("no child " + i); n = c; }
  return n;
};

console.log("\nx / y that take effect:");
{
  const flex = (child: TreeNodeSpec, layout: TreeNodeSpec["layout"] = { display: "flex", flexDirection: "column" }): TreeNodeSpec => ({ key: "p", name: "P", layout, children: [child] });
  const kid = { name: "Badge", handle: "badge", box: { w: 20, h: 20 }, x: 120, y: 80 } as TreeNodeSpec;
  const toAbs = planUpdate(old(flex(kid)), flex({ ...kid, absolute: true }));
  const u = toAbs.updates.find((x) => x.ref === "root/badge");
  check(`a child taken out of auto-layout (absolute) gets its x / y, unchanged as they are (${JSON.stringify(u?.extras)})`,
    !!u && ["absolute", "x", "y"].every((f) => u.extras.includes(f as never)));
  const parentDrop = planUpdate(old(flex(kid)), flex(kid, { mode: "absolute" }));
  const pu = parentDrop.updates.find((x) => x.ref === "root/badge");
  check(`a parent's auto-layout dropped: its child's x / y set (${JSON.stringify(pu?.extras)})`, !!pu && pu.extras.includes("x") && pu.extras.includes("y"));
  const still = planUpdate(old(flex({ ...kid, absolute: true })), flex({ ...kid, absolute: true }));
  check("x / y that placed the node before and are unchanged: nothing to do", still.updates.length === 0);
  const noXY = planUpdate(old(flex({ name: "Badge", handle: "badge" })), flex({ name: "Badge", handle: "badge", absolute: true }));
  check("a node with no x / y taken out of auto-layout: only `absolute`", JSON.stringify(noXY.updates.find((x) => x.ref === "root/badge")?.extras) === JSON.stringify(["absolute"]));
}

console.log("\nthe plan of a re-send:");
{
  const same = planUpdate(old(base), clone(base));
  check("the same spec again: nothing to do", same.updates.length + same.builds.length + same.removals.length + same.orders.length + same.stamps.length === 0);
  // Fields that set nothing do not count as a change.
  const cosmetic = clone(base);
  at(cosmetic, 0).renderBox = { x: 0, y: 0, w: 1, h: 1 };
  cosmetic.box = { w: 390, h: 844, x: 10, y: 20 };
  check("fields that set nothing (renderBox, a box's page x/y) change nothing in the file", planUpdate(old(base), cosmetic).updates.length === 0);

  const s2 = clone(base);
  at(s2, 0).text = "Hello there";
  (s2.layout ?? {}).gap = 24;
  s2.fills = [{ type: "solid", color: "#fafafa" }];
  const p2 = planUpdate(old(base), s2);
  const title = p2.updates.find((u) => u.ref === "root/title");
  const root = p2.updates.find((u) => u.ref === "root");
  check("a changed text: one update of that node, the text only", title !== undefined && JSON.stringify(title.fields) === "[\"text\"]" && JSON.stringify(title.set) === JSON.stringify({ text: "Hello there" }));
  check("the root: its layout whole and its fills, as a patch", root !== undefined && root.fields.join() === "layout,fills" &&
    root.set?.layout?.gap === 24 && root.set.layout.flexDirection === "column" && JSON.stringify(root.set.fills?.[0]) === JSON.stringify({ type: "solid", color: "#fafafa" }));
  check("every patch the plan makes passes the patch check", p2.updates.every((u) => !u.set || checkPatch(u.set).problems.length === 0));
  check("nothing is built, removed or reordered", p2.builds.length + p2.removals.length + p2.orders.length === 0);
  check("the changed nodes get their new own spec stored", p2.stamps.map((s) => s.ref).sort().join() === "root,root/title");

  // A child added and one dropped (matched by name), a property changed on the instance.
  const s3 = clone(base);
  const card = at(s3, 1);
  card.children = [{ text: "A", name: "A" }, { text: "C", name: "C", handle: "c" }];
  at(s3, 2).props = { Label: "Stop" };
  const p3 = planUpdate(old(base), s3);
  check("a dropped child is removed", JSON.stringify(p3.removals) === JSON.stringify(["root/Card/B"]));
  check("an added child is built in its frame", p3.builds.length === 1 && p3.builds[0]?.parent === "root/Card" && p3.builds[0].replaces === null && p3.builds[0].spec.text === "C" && p3.builds[0].path === "tree.children[1].children[1]");
  check("the frame that gained a node gets its order", p3.orders.length === 1 && JSON.stringify(p3.orders[0]) === JSON.stringify({ parent: "root/Card", order: [{ ref: "root/Card/A" }, { build: 0 }] }));
  check("an instance's changed property: a props patch", p3.updates.some((u) => u.ref === "root/btn" && JSON.stringify(u.set) === JSON.stringify({ props: { Label: "Stop" } })));

  // Reordered by handle: same nodes, new order.
  const s4 = clone(base);
  s4.children = [at(base, 2), at(base, 0), at(base, 1)].map(clone);
  const p4 = planUpdate(old(base), s4);
  check("children reordered (matched by handle and name): no update, no build, one order", p4.updates.length === 0 && p4.builds.length === 0 &&
    JSON.stringify(p4.orders) === JSON.stringify([{ parent: "root", order: [{ ref: "root/btn" }, { ref: "root/title" }, { ref: "root/Card" }] }]));

  // What cannot change in place is built anew beside the old node, which is then removed.
  const s5 = clone(base);
  at(s5, 0).font = { size: 32 };
  at(s5, 2).component = "Link";
  const p5 = planUpdate(old(base), s5);
  const f5 = p5.updates.find((u) => u.ref === "root/title");
  check("an instance's component: built anew, replacing the old node", p5.builds.length === 1 && p5.builds[0]?.replaces === "root/btn" && p5.builds[0].why === "its component changed");
  check("a text's font: set in place, nothing else of it", p5.updates.length === 1 && f5?.set === null && f5.fields.join() === "font" && JSON.stringify(f5.font) === JSON.stringify({ from: { size: 24 }, to: { size: 32 } }));
  const s5c = clone(base);
  at(s5c, 0).font = { size: 24, color: "#ff0000" };
  const c5 = planUpdate(old(base), s5c).updates[0];
  check("a font's colour: the fill, the font left alone", c5?.font === undefined && c5?.fields.join() === "fills" && JSON.stringify(c5.set?.fills) === JSON.stringify([{ type: "solid", color: "#ff0000" }]));
  const ran: TreeNodeSpec = { key: "r", children: [{ name: "T", font: { size: 12 }, runs: [{ text: "a" }, { text: "b", font: { size: 20 } }] }] };
  const ran2 = clone(ran);
  at(ran2, 0).font = { size: 14 };
  check("the font under a text's runs: built anew (each run is set over it)", planUpdate(old(ran), ran2).builds[0]?.why === "the font of a text with runs changed");
  const s6 = clone(base);
  s6.children = [{ name: "Title", handle: "title" }, ...kidsOf(base).slice(1).map(clone)];
  check("a text that became a frame: built anew", planUpdate(old(base), s6).builds[0]?.replaces === "root/title");

  // A field the new spec drops goes back to a fresh build's.
  const s7 = clone(base);
  delete s7.fills;
  delete s7.layout;
  at(s7, 1).radius = 4;
  const p7 = planUpdate(old(base), s7);
  const r7 = p7.updates.find((u) => u.ref === "root");
  check("dropped fills and auto-layout: no fills, no auto-layout", JSON.stringify(r7?.set?.fills) === "[]" && JSON.stringify(r7?.set?.layout) === JSON.stringify({ mode: "absolute" }));
  check("an added radius: set", p7.updates.some((u) => u.ref === "root/Card" && u.set?.radius === 4));
  const s8 = clone(s7);
  delete at(s8, 1).radius;
  check("…and dropped again: back to 0", planUpdate(old(s7), s8).updates.some((u) => u.ref === "root/Card" && u.set?.radius === 0));

  // A variable binding: a raw value set again keeps the binding the spec still has; a dropped binding is unbound.
  const bound: TreeNodeSpec = { ...clone(base), tokens: { itemSpacing: "space/md" } };
  const rebound = clone(bound);
  rebound.fills = [{ type: "solid", color: "#000000" }];
  check("a raw field set again keeps the spec's bindings (given again)", planUpdate(old(bound), rebound).updates[0]?.set?.tokens?.itemSpacing === "space/md");
  const unbound = clone(bound);
  delete unbound.tokens;
  const pu = planUpdate(old(bound), unbound).updates[0];
  check("a dropped binding is unbound", pu?.set?.tokens?.itemSpacing === null && pu.fields.join() === "tokens");

  // The few fields a patch does not set are set on the node directly.
  const s9 = clone(base);
  s9.x = 400; s9.clip = true;
  at(s9, 1).grow = 1;
  const p9 = planUpdate(old(base), s9);
  check("x, clip and grow: set directly, not through a patch", p9.updates.some((u) => u.ref === "root" && u.extras.join() === "x,clip" && u.set === null) &&
    p9.updates.some((u) => u.ref === "root/Card" && u.extras.join() === "grow"));
  const s10 = clone(s9);
  delete s10.x;
  check("a position the spec drops leaves the node where it is", !planUpdate(old(s9), s10).updates.some((u) => u.extras.includes("x")));

  // A handle given to a kept node: no change in the file, its id comes back.
  const s11 = clone(base);
  at(s11, 1).handle = "card";
  const p11 = planUpdate(old(base), s11);
  check("a new handle on a kept node: no update, the handle listed, the spec stored", p11.updates.length === 0 && JSON.stringify(p11.handles) === JSON.stringify([{ handle: "card", ref: "root/Card" }]) && p11.stamps.length === 1);

  // A dropped per-side weight goes to the even weight the spec still gives (a fresh build's), not to 1.
  const sides: TreeNodeSpec = { ...clone(base), strokes: { colors: ["#000000"], weight: 2, weights: { top: 4 } } };
  const even = clone(sides);
  even.strokes = { colors: ["#000000"], weight: 2 };
  check("a dropped side weight takes the spec's even weight", JSON.stringify(planUpdate(old(sides), even).updates[0]?.set?.strokes) === JSON.stringify({ colors: ["#000000"], weight: 2, weights: { top: 2 } }));
  // A sizing mode dropped while the size stays: the spec's size applies again.
  const hug: TreeNodeSpec = { ...clone(base), widthMode: "hug", box: { w: 300, h: 200 } };
  const fixed = clone(hug);
  delete fixed.widthMode;
  const pf = planUpdate(old(hug), fixed).updates[0];
  const textFill: TreeNodeSpec = { ...clone(base), children: [{ text: "T", name: "T", box: { w: 100, h: 20 }, widthMode: "fill" }] };
  const taller = clone(textFill);
  at(taller, 0).box = { w: 100, h: 40 };
  const pt = planUpdate(old(textFill), taller).updates[0];
  check("a text's box changed while it fills: only the free axis is resized (the fill stays)", JSON.stringify(pt?.set) === JSON.stringify({ box: { h: 40 }, autoResize: "none" }));
  const tall: TreeNodeSpec = { key: "s", layout: { mode: "absolute", width: 300, height: 400 } };
  const narrow: TreeNodeSpec = { key: "s", layout: { mode: "absolute", width: 200 } };
  check("a dropped size axis goes back to a new frame's 100 (the other takes its new size)", JSON.stringify(planUpdate(old(tall), narrow).updates[0]?.set) === JSON.stringify({ box: { w: 200, h: 100 } }));
  check("a dropped `hug` sizes the axis to the spec's box again", JSON.stringify(pf?.set) === JSON.stringify({ box: { w: 300 }, widthMode: "fixed" }) && pf?.fields.join() === "box,widthMode");
}

console.log("\nwhich child is which (#285):");
{
  /** An old result whose children are named by their place, `edited` ones changed by hand since. */
  const list = (kids: TreeNodeSpec[], edited: number[] = []): OldNode<string> => {
    const o = old({ key: "l", children: kids });
    o.children.forEach((c, i) => { c.ref = "#" + i; if (edited.includes(i)) c.edited = true; });
    return o;
  };
  const plan = (was: TreeNodeSpec[], now: TreeNodeSpec[], edited: number[] = []) => {
    const p = planUpdate(list(was, edited), { key: "l", children: now });
    // Each new child's old one ("new" for one that is built).
    const is = now.map((n) => { const k = p.kept.find((x) => x.spec === n); return k ? k.ref : "new"; });
    return { ...p, is: is.join() };
  };
  const t = (text: string, more: Partial<TreeNodeSpec> = {}): TreeNodeSpec => ({ text, ...more });
  const row = (title: string, price: string): TreeNodeSpec => ({ name: "Row", layout: { display: "flex" }, children: [t(title, { name: "Title", font: { size: 16 } }), t(price, { name: "Price" })] });
  const rows = [row("Coffee", "$3"), row("Green tea", "$4"), row("Cocoa", "$5")];
  const drop = plan(rows, rows.slice(1).map(clone));
  check(`the first of three same-named rows dropped: the other two are kept as they are, only it is removed (${drop.is})`,
    drop.is === "#1,#2" && drop.removals.join() === "#0" && drop.updates.length + drop.builds.length + drop.stamps.length === 0);
  const unnamed = plan([t("Email"), t("Password"), t("Sign in")], [t("Password"), t("Sign in")]);
  check(`the first of three unnamed texts dropped: likewise (${unnamed.is})`, unnamed.is === "#1,#2" && unnamed.removals.join() === "#0" && unnamed.updates.length === 0);
  const added = plan([t("Email"), t("Password")], [t("Name"), t("Email"), t("Password")]);
  check(`one added before two others: only it is built (${added.is})`, added.is === "new,#0,#1" && added.updates.length + added.removals.length === 0);
  const both = plan(rows, [row("Green tea, large", "$6"), row("Cocoa", "$5")]);
  check(`one dropped and its neighbour changed: the neighbour is known by its words (${both.is})`, both.is === "#1,#2" && both.removals.join() === "#0" && both.builds.length === 0);
  const swapped = plan([t("Save"), t("Cancel")], [t("Cancel"), t("Save")]);
  check(`two unnamed texts swapped: reordered, neither rewritten (${swapped.is})`, swapped.is === "#1,#0" && swapped.updates.length === 0 && swapped.orders.length === 1);
  const moved = plan([t("Total due"), t("Notes")], [t("Notes"), t("Total due today")]);
  check(`one moved and changed at once: still the same one (${moved.is})`, moved.is === "#1,#0" && moved.updates.map((u) => u.ref).join() === "#0");
  const alone = plan([t("Hello")], [t("Goodbye")], [0]);
  check(`the only text, all its words new: the same one, said to be by its place when the designer changed it`, alone.is === "#0" && alone.unsure.length === 0 && alone.byPlace.map((x) => x.ref + "@" + x.path).join() === "#0@tree.children[0]");
  check("…and without a word when they did not", plan([t("Hello")], [t("Goodbye")]).byPlace.length === 0);
  const guess = plan([t("Email"), t("Phone")], [t("Address")]);
  check(`two texts become one with other words, neither changed by hand: the first is taken (${guess.is})`, guess.is === "#0" && guess.unsure.length === 0);
  const wrong = plan([t("Email"), t("Phone")], [t("Address")], [1]);
  check(`…one of them changed by hand: unsure, both named (${JSON.stringify(wrong.unsure)})`, JSON.stringify(wrong.unsure) === JSON.stringify([{ path: "tree.children[0]", refs: ["#0", "#1"] }]));
  const two = plan([t("Email"), t("Phone")], [t("Address"), t("Country")], [0]);
  check(`two texts with all their words new, one changed by hand: unsure of it (${JSON.stringify(two.unsure)})`, two.unsure.length === 1 && two.unsure[0]?.refs.join() === "#0");
  const alike = [t("Item"), t("Item"), t("Item")];
  const oneLess = plan(alike, alike.slice(1).map(clone), [2]);
  check(`one of three identical texts dropped: the one the designer changed is not the one to go (${oneLess.is})`, oneLess.is.includes("#2") && !oneLess.removals.includes("#2") && oneLess.unsure.length === 0);
  const tooFew = plan(alike, alike.slice(2).map(clone), [0, 2]);
  check("…two dropped, two changed by hand: unsure which goes", tooFew.unsure.length === 1 && tooFew.unsure[0]?.refs.length === 3);
  const third = plan(alike, [t("Item"), t("Item"), t("Item, new")], [1]);
  check(`one of three identical texts changed: each keeps its place (${third.is})`, third.is === "#0,#1,#2" && third.unsure.length === 0);
  const boxes = plan([{ fills: [{ type: "solid", color: "#ff0000" }], box: { w: 10, h: 10 } }, { fills: [{ type: "solid", color: "#0000ff" }], box: { w: 10, h: 10 } }], [{ fills: [{ type: "solid", color: "#0000ff" }], box: { w: 10, h: 12 } }]);
  check(`frames without a word: known by their fields (${boxes.is})`, boxes.is === "#1");
  const many = Array.from({ length: 300 }, (_, i) => row("Item " + i, "$" + i));
  const t0 = performance.now();
  const less = plan(many, many.slice(1).map((r, i) => (i === 100 ? row("Item 101 changed", "$7") : clone(r))));
  check(`300 rows, the first dropped and one changed: 299 kept, in good time (${Math.round(performance.now() - t0)} ms)`, less.removals.join() === "#0" && less.builds.length === 0 && performance.now() - t0 < 3000);
  const long = Array.from({ length: 201 }, (_, i) => t(`item number ${i} for the report`));
  const turned = plan(long, long.map((x) => t(x.text + " revised")).reverse(), [0]);
  check(`201 texts turned round and reworded, one changed by hand: unsure of it (${turned.unsure.length})`, turned.unsure.some((u) => u.refs.includes("#0")));
  const inPlace = plan(long, long.map((x) => t(x.text + " revised")), [0, 7, 200]);
  check(`…reworded where they are: each kept (${inPlace.unsure.length} unsure)`, inPlace.unsure.length === 0 && inPlace.updates.length === 201 && inPlace.is.startsWith("#0,#1,"));
  // The two steps an unsure re-send is told to take.
  const named = [t("Email", { handle: "email" }), t("Phone", { handle: "phone" })];
  const step = plan([t("Email"), t("Phone")], named, [1]);
  check("handles added to the same spec: nothing changes but what is stored", step.is === "#0,#1" && step.updates.length + step.builds.length + step.removals.length + step.unsure.length === 0 && step.stamps.length === 2);
  const after = plan(named, [t("Address", { handle: "phone" })], [1]);
  check("…then the handle says which", after.is === "#1" && after.unsure.length === 0 && after.removals.join() === "#0");
}

console.log("\nmany frames nested in each other (#416):");
{
  /** `levels` frames with no name around one text, with a second text beside each frame. */
  const nest = (levels: number, text: string, beside = ""): TreeNodeSpec => {
    let s: TreeNodeSpec = { text };
    for (let i = 0; i < levels; i++) s = { children: beside ? [{ text: `${beside} ${i}` }, s] : [s] };
    return { key: "n", children: [s] };
  };
  // Twice as long for each level more before: 25 levels took seconds, and the deepest a spec may be would never end. So the
  // deeper ones are planned only when these were quick.
  const timed = (was: TreeNodeSpec, now: TreeNodeSpec, edit: (o: OldNode<string>) => void = () => {}) => { const o = old(was); edit(o); const t0 = performance.now(); return { p: planUpdate(o, now), ms: performance.now() - t0 }; };
  const some = timed(nest(25, "Hello"), nest(25, "Good evening"));
  check(`25 levels, the text changed: planned at once (${Math.round(some.ms)} ms)`, some.ms < 1000);
  check("…only the text is updated, every frame kept", some.p.kept.length === 27 && some.p.updates.length === 1 && some.p.updates[0]?.set?.text === "Good evening" && some.p.builds.length + some.p.removals.length + some.p.unsure.length === 0);
  if (some.ms < 1000) {
    const deep = timed(nest(38, "Hello", "Step"), nest(38, "Good evening", "Step"), (o) => { let n = o; while (n.children.length) n = n.children[n.children.length - 1] as OldNode<string>; n.edited = true; });
    check(`38 levels with a text beside each, the innermost changed by hand: planned at once, all kept (${Math.round(deep.ms)} ms)`,
      deep.ms < 1000 && deep.p.kept.length === 78 && deep.p.builds.length + deep.p.removals.length + deep.p.unsure.length === 0 && deep.p.byPlace.length === 1);
  } else check("38 levels: not run, as 25 took too long", false);

  // A layer's id says what the whole text of it and all below it said: the same for the same layers, old or new, and never
  // for two that differ. Random trees of few values, so that many are alike, some with text that looks like an id or JSON.
  let seed = 416;
  const random = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 4294967296) * n); };
  const texts = ["0", "1", "[0]", "[0,1]", '"', '\\"', ""];
  const make = (depth: number): TreeNodeSpec => {
    if (depth === 0 || random(3) === 0) return { text: texts[random(texts.length)] as string };
    return { ...(random(4) === 0 ? { name: "0" } : {}), ...(random(5) === 0 ? { opacity: 0.5 } : {}), children: Array.from({ length: random(4) }, () => make(depth - 1)) };
  };
  let reads = 0;
  const m = matcher((s) => { reads++; return ownSpec(s) as Record<string, unknown>; }, canonical);
  const byText = new Map<string, number>(), byId = new Map<number, string>();
  let wrong = 0, seen = 0, alike = 0;
  const see = (text: string, id: number): void => {
    seen++;
    if (byText.has(text)) alike++;
    if ((byText.get(text) ?? id) !== id || (byId.get(id) ?? text) !== text) wrong++;
    byText.set(text, id); byId.set(id, text);
  };
  const seeNew = (s: TreeNodeSpec): void => { see(canonical(s.text === undefined ? { ...s, children: s.children ?? [] } : s), m.ofNew(s).side.whole); (s.children ?? []).forEach(seeNew); };
  const seeOld = (o: OldNode<string>, s: TreeNodeSpec): void => { see(canonical(s.text === undefined ? { ...s, children: s.children ?? [] } : s), m.ofOld(o).side.whole); o.children.forEach((c, i) => seeOld(c, (s.children ?? [])[i] as TreeNodeSpec)); };
  for (let i = 0; i < 600; i++) { const s = make(4); if (i % 2) seeNew(s); else seeOld(old(s), s); }
  check(`${seen} random layers, ${alike} of them like an earlier one: the same id exactly when they are the same`, wrong === 0 && alike > 100 && byId.size > 100);
  check(`…each read once, however many frames it is in (${reads})`, reads === seen);
}

console.log("\nhundreds of rows with no name, every one reworded (#421):");
{
  let seed = 421;
  const random = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 4294967296) * n); };
  const word = (): string => Array.from({ length: 3 + random(6) }, () => String.fromCharCode(97 + random(26))).join("");
  const words = (length: number): string => { let s = word(); while (s.length < length) s += " " + word(); return s; };
  const fieldsOf = (s: TreeNodeSpec): Record<string, unknown> => ownSpec(s) as Record<string, unknown>;
  const ROWS = 200;
  const was = Array.from({ length: ROWS }, () => words(200));
  const olds = (edited: readonly number[]): Array<OldNode<string>> => was.map((text, i) => ({ ...old({ text }, String(i)), ...(edited.includes(i) ? { edited: true } : {}) }));
  const reworded = was.map((text): TreeNodeSpec => ({ text: text + " " + word() }));

  // Counted, not timed (Figma takes some ten times longer than Bun). Rows still much like they were are matched without
  // comparing each with every other: only pairs that could be in the best match, or in one as good, are looked at.
  const near = matcher(fieldsOf, canonical);
  const added = matchChildren(olds([9]), reworded, near);
  check("each row reworded, one changed by hand: every one is matched with its own", added.unsure.length + added.byPlace.length === 0 && added.pairs.every((p, i) => p?.ref === String(i)));
  check(`…a small part of the ${ROWS * ROWS} pairs of rows compared (${near.work.texts})`, near.work.texts > 0 && near.work.texts < (ROWS * ROWS) / 5);
  // Every row changed by hand: whether another is more like it is asked of every pair, and a pair is compared once, however many steps ask.
  const inOrder = matcher(fieldsOf, canonical);
  const every = matchChildren(olds(was.map((_, i) => i)), reworded, inOrder);
  check("each row reworded, all changed by hand: every one is matched with its own", every.unsure.length + every.byPlace.length === 0 && every.pairs.every((p, i) => p?.ref === String(i)));
  check(`…each pair of rows compared once at most (${inOrder.work.texts} texts, ${inOrder.work.fields} fields, ${ROWS * ROWS} pairs)`,
    inOrder.work.texts > 0 && inOrder.work.texts <= ROWS * ROWS && inOrder.work.fields <= ROWS * ROWS);
  // The first row, kept as it was, is now the last: no other can be matched in order around it, so all go to the last step,
  // for layers moved and changed at once.
  const past = matcher(fieldsOf, canonical);
  const moved = matchChildren(olds([]), [...reworded.slice(1), { text: was[0] as string }], past);
  check("each row reworded and moved past one that was not: every one is found again", moved.unsure.length === 0 && moved.pairs.every((p, i) => p?.ref === String((i + 1) % ROWS)));
  check(`…each pair of rows compared once at most there too (${past.work.texts} texts)`, past.work.texts > 0 && past.work.texts <= ROWS * ROWS);

  // The same matches as before the pairs were cut down: what the matcher that compared every pair (0.3.1 with #425) said of
  // these lists, as one number. A change that is meant to match some of them otherwise needs a new number.
  const few = ["a", "the", "then", "Total", "total", "\u65e5\u672c", "x y", "0", "one two", "price"];
  const row = (): TreeNodeSpec => {
    const text = Array.from({ length: random(5) }, () => few[random(few.length)]).join(" ");
    return { ...(random(5) ? { text } : { children: random(2) ? [{ text }] : [] }), ...(random(8) ? {} : { name: "n" + random(3) }), ...(random(4) ? {} : { opacity: 0.5 }) };
  };
  let hash = 0, pairsSeen = 0, unsureSeen = 0, placeSeen = 0;
  for (let k = 0; k < 1500; k++) {
    const before = Array.from({ length: 1 + random(k % 10 ? 12 : 60) }, row);
    let after = before.map((s): TreeNodeSpec => (random(3) ? s : s.text === undefined ? row() : { ...s, text: s.text + " " + few[random(few.length)] })).filter(() => random(10) > 0);
    if (!random(4)) after.splice(random(after.length + 1), 0, row(), row());
    if (!random(6)) after = after.reverse();
    const of = before.map((s, i) => ({ ...old(s, String(i)), ...(random(6) ? {} : { edited: true }) }));
    const got = matchChildren(of, after, matcher(fieldsOf, canonical));
    pairsSeen += got.pairs.filter((p) => p).length; unsureSeen += got.unsure.length; placeSeen += got.byPlace.length;
    const said = JSON.stringify([got.pairs.map((p) => p && p.ref), got.unsure.map((u) => [u.child, u.olds.map((o) => o.ref)]), got.byPlace]);
    for (let c = 0; c < said.length; c++) hash = (Math.imul(hash, 31) + said.charCodeAt(c)) | 0;
  }
  check(`1500 random lists: matched exactly as before (${pairsSeen} pairs, ${unsureSeen} unsure, ${placeSeen} by place; ${hash})`, hash === -1703506536);

  // Rows moved together, just far enough off the straight way that looking a little less far would miss the best pairing: the
  // edited row 16 would then be said to be unsure.
  const alike = (what: string, letters: string, k: number): string => what + " " + (letters[k] as string).repeat(9);
  const stood = Array.from({ length: 20 }, (_, i): TreeNodeSpec => (i >= 14 ? { name: "f", text: alike("far", "abcdef", i - 14) } : i >= 8 ? { name: "g", text: alike("near", "uvwxyz", i - 8) } : { name: "a", text: "p" + i }));
  const stands = Array.from({ length: 20 }, (_, j): TreeNodeSpec => (j < 6 ? { ...(stood[14 + j] as TreeNodeSpec), opacity: 0.5 } : j >= 9 && j < 15 ? { ...(stood[j - 1] as TreeNodeSpec), opacity: 0.5 } : { name: "b", text: "q" + j }));
  const far = matchChildren(stood.map((s, i) => ({ ...old(s, String(i)), ...(i === 16 ? { edited: true } : {}) })), stands, matcher(fieldsOf, canonical));
  check("a block of rows moved past another, one changed by hand: each found, none unsure", far.unsure.length === 0 && far.pairs.every((p, j) => (p ? p.ref : "") === (j < 6 ? String(14 + j) : j >= 9 && j < 15 ? String(j - 1) : "")));

  // What two texts share is the letter pairs of one that the other has too, each as often as both have it. The matcher counts
  // them another way, which must come to exactly the same number: another number could be another match.
  const slow = (a: string, b: string): number => {
    const pairsOf = (text: string): string[] => { const t = " " + text.toLowerCase().replace(/\s+/g, " ").trim() + " "; return t.length < 3 ? [] : Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2)); };
    const x = pairsOf(a.slice(0, 2000)), y = pairsOf(b.slice(0, 2000)), all = x.length + y.length;
    if (!x.length || !y.length) return 0;
    const left = new Map<string, number>();
    for (const p of y) left.set(p, (left.get(p) ?? 0) + 1);
    let n = 0;
    for (const p of x) { const k = left.get(p) ?? 0; if (k > 0) { n++; left.set(p, k - 1); } }
    return (2 * n) / all < 0.35 ? 0 : (2 * n) / all;
  };
  const some = ["", " ", "a", "A", "aaaaaaaa", "the", "then", "日本語", "\u{1F600}", "\u0130", "Total", "total 12", "a\nb"];
  const texts = ["a".repeat(3000), "ab".repeat(700), "\u0130".repeat(1999), words(2500)]
    .concat(Array.from({ length: 80 }, () => Array.from({ length: random(9) }, () => some[random(some.length)]).join(random(4) ? " " : "")), Array.from({ length: 10 }, () => words(150)));
  const m = matcher(fieldsOf, canonical);
  let wrong = 0, share = 0, none = 0;
  // Each text is read as it is first needed, so new letter pairs come up while others are being compared.
  for (const a of texts) for (const b of texts) {
    const got = m.shared(m.ofNew({ text: a }).side, m.ofNew({ text: b }).side), want = slow(a, b);
    if (got !== want) wrong++;
    if (want) share++; else none++;
  }
  check(`what ${share + none} pairs of texts share is counted exactly (${share} share some)`, wrong === 0 && share > 500 && none > 500);
  const long = m.ofNew({ text: words(2000) }).side;
  check(`…with far fewer steps than letters (${long.words.ids.length} for ${long.count})`, long.words.ids.length * 4 < long.count);
}

fs.rmSync(dir, { recursive: true, force: true });
report();

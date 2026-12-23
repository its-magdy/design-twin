// Every reader of an export's tree says so when Figma could not read part of it (bridge/src/unreadable.ts): a partial
// export never passes as a whole one. The plugin side (which layers become stubs) is test/harness/unreadable.ts.
// Run with:  bun test/unreadable.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { catalog, codeMap, node, screenExport, screenReply } from "./fixtures.ts";
import type { NodeInput } from "./fixtures.ts";
import { unreadableIn } from "../bridge/src/unreadable.ts";
import { buildPageLayout } from "../bridge/src/pages-layout.ts";
import { screenOutline } from "../bridge/src/outline.ts";
import { writeAny } from "../bridge/src/write-out.ts";
import { audit } from "../design-to-code/audit.ts";
import { crossCheck } from "../design-to-code/cross-check-core.ts";
import { diffScreens } from "../design-to-code/screen-diff.ts";
import { buildExpectation } from "../design-to-code/verify-expect.ts";
import { compare } from "../design-to-code/verify-compare.ts";
import { flowMap } from "../design-to-code/flow-map.ts";
import { runDriftLint } from "../design-to-code/drift-lint.ts";
import { mapKeysOf, merge, skeleton } from "../design-to-code/plan-skeleton.ts";
import { variantDiff, isVariantDiffProblem } from "../design-to-code/variant-diff.ts";

const WHY = "boom in fills";
const title: NodeInput = { type: "TEXT", id: "2:1", name: "Title", text: "Team", font: { family: "Inter", size: 20, color: "#1d1d1f" }, box: { w: 40, h: 24 } };
const card: NodeInput = { type: "FRAME", id: "2:2", name: "Card", box: { w: 320, h: 120 }, fills: [{ type: "solid", color: "#ffffff" }], children: [{ type: "TEXT", id: "2:3", name: "Body", text: "Hi" }] };
const cardStub: NodeInput = { type: "FRAME", id: "2:2", name: "Card", unreadable: WHY };
const chip: NodeInput = { type: "INSTANCE", id: "2:4", name: "Chip", box: { w: 40, h: 20 }, component: "State=On", mainComponent: { name: "State=On", key: "k1", setKey: "s1", setName: "Chip" }, props: { State: "On" } };
const { props: _props, ...chipRest } = chip;
const chipLost: NodeInput = { ...chipRest, propsUnreadable: true };
const hiddenStub: NodeInput = { type: "FRAME", id: "2:5", name: "Off", hidden: true, unreadable: WHY };
const screen = (children: NodeInput[]) => screenExport([{ type: "FRAME", id: "1:1", name: "Team", box: { x: 0, y: 0, w: 400, h: 300 }, children }], { screen: "Team", nodeId: "1:1", exportedAt: "2026-12-01T00:00:00Z" });
const whole = screen([title, card, chip]), partial = screen([title, cardStub, chipLost, hiddenStub]);

console.log("\nthe shared walk:");
{
  const u = unreadableIn([...partial.nodes, node({ type: "TABLE", id: "3:1", name: "Prices", tableCells: [[{ row: 0, col: 0, text: "a" }, { row: 0, col: 1, unreadable: "cell" }]] })]);
  check("stubs, tables with a stub cell, and instances without props, each with whether it is hidden",
    JSON.stringify(u.layers.map((l) => [l.id, l.hidden, l.cells ?? null])) === '[["2:2",false,null],["2:5",true,null],["3:1",false,1]]' && u.props.map((p) => p.id).join() === "2:4");
  const none = unreadableIn(whole.nodes);
  check("a whole export has none", none.layers.length === 0 && none.props.length === 0);
}

console.log("\nthe audit:");
{
  const found = audit(partial, { platform: "web" }).findings;
  const stubs = found.filter((f) => f.code === "export-unreadable");
  check("one blocker per visible stub, with its node and Figma's error; none for a hidden one", stubs.length === 1 && stubs[0]?.severity === "blocker" && stubs[0].nodeId === "2:2" && stubs[0].message.includes(WHY));
  check("…and nothing else is judged on it (it states nothing)", !found.some((f) => f.nodeId === "2:2" && f.code !== "export-unreadable"));
  const props = found.filter((f) => f.code === "props-unreadable");
  check("instances without readable props are one warning", props.length === 1 && props[0]?.severity === "warning" && props[0].nodeIds?.join() === "2:4");
  // a page walk's layer file has no manifest: the tree is the only place that says it
  const layer = { name: "Team", id: "1:1", tree: node({ type: "FRAME", id: "1:1", name: "Team", children: [cardStub] }) };
  check("a page walk's layer file blocks too, with no manifest to read", audit(layer, { platform: "web" }).summary.blockers === 1);
  // white text over a black card, on a white frame: the card a stub, the text would be judged against the frame
  const over = (card2: NodeInput) => screenExport([{ type: "FRAME", id: "1:1", name: "Team", box: { x: 0, y: 0, w: 400, h: 300 }, fills: [{ type: "solid", color: "#ffffff" }], children: [card2,
    { type: "TEXT", id: "2:8", name: "Label", text: "On the card", x: 10, y: 10, font: { family: "Inter", size: 14, color: "#ffffff" }, fills: [{ type: "solid", color: "#ffffff" }], box: { x: 10, y: 10, w: 80, h: 20 } }] }]);
  const lowOn = (card2: NodeInput) => audit(over(card2), { platform: "web" }).findings.filter((f) => f.code === "low-contrast").length;
  check("a layer that may lie on a stub gets no contrast verdict (control: with no card under it, it does)",
    lowOn({ type: "RECTANGLE", id: "2:7", name: "Plate", unreadable: WHY }) === 0 && lowOn({ type: "RECTANGLE", id: "2:7", name: "Plate", hidden: true }) === 1);
  const flow = (first: NodeInput) => audit(screenExport([{ type: "FRAME", id: "1:1", name: "Team", box: { x: 0, y: 0, w: 400, h: 300 }, fills: [{ type: "solid", color: "#ffffff" }], layout: { display: "flex", flexDirection: "column" }, children: [first,
    { type: "TEXT", id: "2:8", name: "Label", text: "On the card", font: { family: "Inter", size: 14, color: "#ffffff" }, fills: [{ type: "solid", color: "#ffffff" }], box: { w: 80, h: 20 } }] }]), { platform: "web" }).findings.filter((f) => f.code === "low-contrast").length;
  check("…also in auto layout, where a stub may have been an absolute plate (control: a plain layer before it changes nothing)",
    flow({ type: "RECTANGLE", id: "2:7", name: "Plate", unreadable: WHY }) === 0 && flow({ type: "RECTANGLE", id: "2:7", name: "Plate", fills: [{ type: "solid", color: "#000000" }] }) === 1);
  check("a whole export has neither", !audit(whole, { platform: "web" }).findings.some((f) => /unreadable/.test(f.code)));
}

console.log("\ncross-check:");
{
  const gaps = crossCheck({ screens: [{ label: "Team", doc: partial }] }).notChecked;
  check("the stub and the instance's props are listed as not checked", gaps.some((g) => g.includes("Card (2:2)") && !g.includes("Off (2:5)")) && gaps.some((g) => g.includes("Chip (2:4)")));
  check("a whole export adds no such line", !crossCheck({ screens: [{ label: "Team", doc: whole }] }).notChecked.some((g) => /could not read/.test(g)));
}

console.log("\nthe screen diff:");
{
  const d = diffScreens(whole, partial);
  check("nothing of a layer that became a stub is called changed or removed", !d.changed.some((c) => c.id === "2:2") && !d.removed.some((r) => r.id === "2:3"));
  check("…nor are the props of an instance that lost them", !d.changed.some((c) => c.id === "2:4"));
  check("…and the report opens by saying the new export is partial, naming the layers", d.warnings.some((w) => /NEW export is PARTIAL/.test(w) && w.includes("Card (2:2)")) && d.warnings.some((w) => w.includes("Chip (2:4)")));
  const back = diffScreens(partial, whole);
  check("the other way round: what is inside is not called added, and the old gap is named", !back.added.some((a) => a.id === "2:3") && back.warnings.some((w) => /OLD export/.test(w) && w.includes("Card (2:2)")));
  const real = diffScreens(whole, screen([title, cardStub, { ...chip, props: { State: "Off" } }]));
  check("a real change beside the stub is still listed", real.changed.some((c) => c.id === "2:4"));
}

console.log("\ntables and variants in a diff:");
{
  const table = (cells: NonNullable<NodeInput["tableCells"]>[number]) => screen([{ type: "TABLE", id: "3:1", name: "Prices", tableCells: [cells] }]);
  const read = table([{ row: 0, col: 0, text: "a" }, { row: 0, col: 1, text: "b" }, { row: 0, col: 2, text: "c" }]);
  const lostB = table([{ row: 0, col: 0, text: "a" }, { row: 0, col: 1, unreadable: "cell" }, { row: 0, col: 2, text: "c2" }]);
  const d = diffScreens(read, lostB), fields = d.changed.flatMap((c) => c.fields);
  check("a cell that became a stub is not a removed text; the cell after it is still compared", fields.length === 1 && fields[0]?.before === "c" && fields[0].after === "c2");
  // rows are packed: a new cell in front moves the others along, and they are still the same cells
  const sparse = table([{ row: 0, col: 1, text: "b" }, { row: 0, col: 2, text: "c" }, { row: 0, col: 3, text: "d" }]);
  const shifted = table([{ row: 0, col: 0, text: "new" }, { row: 0, col: 1, text: "b" }, { row: 0, col: 2, text: "c" }, { row: 0, col: 3, unreadable: "cell" }]);
  const moved = diffScreens(sparse, shifted).changed.flatMap((c) => c.fields);
  check(`a cell added in front of them is the only change (${JSON.stringify(moved.map((f) => f.field))})`, moved.length === 1 && moved[0]?.field === "tableCells[0][0]");
  check("…and the table is named, also when both sides miss the same cell", [d, diffScreens(lostB, lostB)].every((x) => x.warnings.some((w) => w.includes("Prices (3:1)"))));
  const variant = (id: string, value: string, child: NodeInput) => ({ id, name: `State=${value}`, values: { State: value }, node: node({ type: "COMPONENT", id, name: `State=${value}`, children: [child] }) });
  const v = variantDiff({ name: "Chip", variants: [variant("5:1", "Rest", { type: "FRAME", id: "5:2", name: "Plate" }), variant("6:1", "Hover", { type: "FRAME", id: "6:2", name: "Plate", unreadable: WHY })] });
  check("a variant diff names the variant and the layer's own id", !!v && !isVariantDiffProblem(v) && v.warnings.some((w) => w.includes("State=Hover") && w.includes("Plate (6:2)")));
}

console.log("\nverify:");
{
  const state = (n: NodeInput) => buildExpectation([{ doc: screen([n]), label: "Team" }]).nodes.find((s) => s.nodeId === "2:4");
  const { component: _c, mainComponent: _m, ...unknown } = chipLost;
  check("props unreadable: the drawn state still comes from the variant's name", state({ ...chipLost, component: "State=Hover", fills: [{ type: "solid", color: "#112233" }] })?.drawnState === "hover");
  check("…and with no component either, the row cannot be measured (its state is unknown)", !!state(unknown)?.unreadable);
  const cellExp = buildExpectation([{ doc: screen([{ type: "TABLE", id: "3:1", name: "Prices", tableCells: [[{ row: 0, col: 0, unreadable: "cell boom" }]] }]), label: "Team" }]);
  check("a table with an unreadable cell is a row that cannot be measured", cellExp.nodes.some((n) => n.nodeId === "3:1" && !!n.unreadable?.includes("cell boom")));
  const exp = buildExpectation([{ doc: partial, label: "Team" }]);
  const spec = exp.nodes.find((n) => n.nodeId === "2:2");
  check("the stub has a row that states nothing but why", spec?.unreadable === WHY && spec.width === undefined);
  check("a hidden stub has none", !exp.nodes.some((n) => n.nodeId === "2:5"));
  check("the instance's props are listed as not comparable", exp.notComparable.some((g) => g.nodeId === "2:4" && g.field === "props"));
  // an element that carries the stub's id, as a build that tagged it would: measured, and still nothing to compare it with
  const r = compare(exp, { measuredAt: "2026-12-01T01:00:00Z", renderer: "playwright-chromium", viewport: "400x300", nodes: exp.nodes.map((n) => ({ nodeId: n.nodeId, styles: { width: 1, height: 1 } })) });
  check("a measured element does not make it verified: it is not measured, with Figma's error", r.notMeasured.some((n) => n.nodeId === "2:2" && n.why.includes(WHY)));
  check("…so the verdict cannot pass", r.verdict !== "pass" && r.verdict !== "pass-with-deviations" && r.why.some((w) => /1 of \d+ node spec\(s\) were never measured/.test(w)));
}

console.log("\nthe outline, the plan, coverage:");
{
  const text = screenOutline({ screen: { ...partial, manifest: { nodes: 5, skipped: 2, truncated: 0, unreadable: 2, assetsFailed: 0, assetsSkipped: 0, assetsSkippedInvisible: 0, assetsGeometry: 0, warnings: [] } } }, { limit: 1e6, more: () => "" })?.text ?? "";
  check("the outline counts them in its header and marks the lines", text.includes("unreadable=2") && /#2:2.*unreadable="boom in fills"/.test(text) && /#2:4.*propsUnreadable/.test(text));
  const plan = skeleton({ doc: screen([{ type: "INSTANCE", id: "2:9", name: "Lost", unreadable: WHY }, chipLost]) });
  const map = codeMap({ Chip: { figma: { name: "Chip", key: "s1" }, code: { module: "@/chip", export: "Chip" }, props: {}, variantOverrides: [{ when: { Featured: "true" }, code: { module: "@/featured", export: "FeaturedChip" } }] } });
  const row = skeleton({ doc: screen([chipLost]), mapKeys: mapKeysOf(map) }).components[0];
  check("an instance without readable props picks no code module, and its plan row says why", row?.propsUnreadable === true && row.codeUsage === null && row.mapModule === "" && !!row.codeUsageWarnings?.some((w) => w.code === "props-unreadable"));
  const before = skeleton({ doc: screen([{ ...chip, props: { Featured: "true" } }]), mapKeys: mapKeysOf(map) });
  const again = (prev: typeof before) => merge(skeleton({ doc: screen([chipLost]), mapKeys: mapKeysOf(map) }), prev).plan.components?.[0]?.mapModule;
  check("a re-run does not bring back the module the map gave the readable props", before.components[0]?.mapModule === "@/featured" && again(before) === "");
  check("…but keeps a person's own answer", again({ ...before, components: before.components.map((c) => ({ ...c, mapModule: "@/mine" })) }) === "@/mine");
  check("a stub instance names no component, so the plan has no row for it", plan.components.map((c) => c.nodeId).join() === "2:4");
}

console.log("\non disk:");
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-unreadable-"));
  try {
    const log: string[] = [];
    const r = writeAny(dir, screenReply({ screenName: "Team", page: "App", pageId: "0:1", nodeId: "1:1", screen: { ...partial, page: "App", pageId: "0:1" } }), (l) => log.push(l));
    check("a pull's log warns that the export is partial, naming the layers", log.some((l) => /^warn .*PARTIAL/.test(l) && l.includes("Card (2:2)")) && log.some((l) => /^warn /.test(l) && l.includes("Chip (2:4)")));
    check("…and the reply an agent reads says it too", "unreadable" in r.wrote && Array.isArray(r.wrote.unreadable) && r.wrote.unreadable.length === 2);
    const index = fs.readFileSync(path.join(dir, "pages", "index.json"), "utf8");
    check("the screen's index row counts its stubs", /"unreadable": ?2/.test(index));
    const flows = flowMap(dir).warnings;
    check("the flow map says links on those layers are missing", flows.some((w) => /Figma could not read 2 layer/.test(w)));
    const files = { map: path.join(dir, "map.json"), cat: path.join(dir, "cat.json"), screen: path.join(dir, "screen.json") };
    fs.writeFileSync(files.map, JSON.stringify(codeMap({})));
    fs.writeFileSync(files.cat, JSON.stringify(catalog([])));
    fs.writeFileSync(files.screen, JSON.stringify(partial));
    const lint = runDriftLint({ mapFile: files.map, catalogFile: files.cat, screenFiles: [files.screen] });
    check("drift-lint's screen coverage says what it did not count", lint.status === "linted" && !!lint.coverage?.warnings.some((w) => w.code === "screen-unreadable" && w.message.includes("Card (2:2)")));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const rows = (tree: NodeInput) => buildPageLayout({ layers: [{ name: "Team", id: "1:1", page: "App", pageId: "0:1", tree: node(tree) }], index: [{ name: "Team", id: "1:1", type: "FRAME", page: "App", pageId: "0:1" }] }, "/").meta.layers?.[0];
  check("a page walk's index row counts them too; a whole layer has no such field", rows({ type: "FRAME", id: "1:1", name: "Team", children: [cardStub] })?.unreadable === 1 && !("unreadable" in (rows({ type: "FRAME", id: "1:1", name: "Team" }) ?? {})));
}

report();

// Offline tests for design-to-code/variant-diff.ts and get-component --diff (how a component set's variants differ
// from its default variant).
//   bun test/variant-diff.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { cliRunner } from "./cli-runner.ts";
import { component, must, node } from "./fixtures.ts";
import type { NodeInput } from "./fixtures.ts";
import { isVariantDiffProblem, variantDiff } from "../design-to-code/variant-diff.ts";
import type { VariantDiff, VariantDiffProblem } from "../design-to-code/variant-diff.ts";
import { main as getComponentMain } from "../design-to-code/get-component.ts";
import { buildDesignSystemLayout } from "../bridge/src/design-system-layout.ts";
import { isJsonObject } from "../design-to-code/types.ts";
import type { CatalogVariant, ComponentDetailFile, DesignSystemDoc } from "../design-to-code/types.ts";

const CLI = path.join(import.meta.dirname, "..", "design-to-code", "get-component.ts");
const gc = cliRunner(CLI, getComponentMain);

// A three-variant chip set, as --variant-visuals writes it: each variant a COMPONENT root whose `component` is its own
// name. Default (State=Rest, Size=Md): a Background fill, a Label, two same-name Icon children. Hover changes the
// Background fill and the Label text; Large adds a Badge and drops the second Icon; Hover+Large differs on both axes.
const box = (w: number, h: number) => ({ x: 0, y: 0, w, h });
const tree = (id: string, name: string, opts: { fill?: string; label?: string; badge?: boolean; icons?: number; w?: number } = {}): NodeInput => ({
  type: "COMPONENT", id, name, component: name, box: box(opts.w ?? 120, 32), layout: { display: "flex", gap: 8 }, children: [
    { type: "RECTANGLE", id: id + ":1", name: "Background", box: box(opts.w ?? 120, 32), fills: [{ type: "solid", color: opts.fill ?? "#eeeeee" }] },
    { type: "TEXT", id: id + ":2", name: "Label", text: opts.label ?? "Chip", widthMode: "hug", heightMode: "hug", box: box(40, 16) },
    ...Array.from({ length: opts.icons ?? 2 }, (_, i): NodeInput => ({ type: "VECTOR", id: `${id}:i${i}`, name: "Icon", box: box(16, 16), fills: [{ type: "solid", color: i === 1 ? "#ff0000" : "#000000" }] })),
    ...(opts.badge ? [{ type: "FRAME", id: id + ":b", name: "Badge", box: box(12, 12), children: [{ type: "TEXT", id: id + ":bt", name: "Count", text: "3", box: box(8, 8) }] } satisfies NodeInput] : []),
  ],
});
const variant = (id: string, values: Record<string, string>, t: NodeInput | null): CatalogVariant => {
  const name = Object.entries(values).map(([k, v]) => `${k}=${v}`).join(", ");
  return { id, name, key: "vk" + id, values, ...(t ? { node: node(t) } : {}) };
};
// listed with Hover FIRST, so "first variant" and "Figma's default variant" disagree
const variants = (): CatalogVariant[] => [
  variant("5:2", { State: "Hover", Size: "Md" }, tree("5:2", "State=Hover, Size=Md", { fill: "#dddddd", label: "Chip!" })),
  variant("5:1", { State: "Rest", Size: "Md" }, tree("5:1", "State=Rest, Size=Md")),
  variant("5:3", { State: "Rest", Size: "Lg" }, tree("5:3", "State=Rest, Size=Lg", { badge: true, icons: 1, w: 160 })),
  variant("5:4", { State: "Hover", Size: "Lg" }, tree("5:4", "State=Hover, Size=Lg", { fill: "#dddddd", badge: true, w: 160 })),
  variant("5:5", { State: "Pressed", Size: "Md" }, null), // a variant whose tree was not exported
];
const props = { State: { type: "VARIANT" as const, options: ["Rest", "Hover", "Pressed"], default: "Rest" }, Size: { type: "VARIANT" as const, options: ["Md", "Lg"], default: "Md" } };
const entry = component({ name: "Chip", type: "COMPONENT_SET", id: "5:0", key: "kchip", props, variants: variants() });
const detail: ComponentDetailFile = { name: "Chip", setId: "5:0", setKey: "kchip", variants: variants() };

// a diff, not a VariantDiffProblem (that case has its own checks below)
const diffOf = (x: VariantDiff | VariantDiffProblem | null, what: string): VariantDiff => {
  const got = must(x, what);
  if (isVariantDiffProblem(got)) throw new Error(`${what}: ${got.problem}`);
  return got;
};
const d = diffOf(variantDiff(detail, entry), "a variant diff");
const byName = (n: string) => must(d.variants.find((v) => v.name === n), `variant ${n}`);

check("[variant-diff] the default is the variant matching every VARIANT property default, not the first listed",
  d.defaultVariant.id === "5:1" && d.defaultVariant.chosenBy === "property-defaults" && d.defaultVariant.name === "State=Rest, Size=Md");
check("[variant-diff] axes list every value seen, in variant order",
  JSON.stringify(d.axes) === JSON.stringify({ State: ["Hover", "Rest", "Pressed"], Size: ["Md", "Lg"] }));
check("[variant-diff] one entry per other variant with a tree; the treeless one is skipped by name",
  JSON.stringify(d.variants.map((v) => v.id)) === JSON.stringify(["5:2", "5:3", "5:4"]) && JSON.stringify(d.skipped) === JSON.stringify(["State=Pressed, Size=Md"]));

const hover = byName("State=Hover, Size=Md");
check("[variant-diff] Hover: differsOn is only the axis that changed", JSON.stringify(hover.differsOn) === JSON.stringify({ State: "Hover" }));
check("[variant-diff] Hover: exactly Background (paint) and Label (text) changed — the root's own name/component are not reported",
  JSON.stringify(hover.changed.map((c) => [c.layer, c.categories])) === JSON.stringify([["Background", ["paint"]], ["Label", ["text"]]]));
const bg = must(hover.changed[0], "the Background change");
check("[variant-diff] a field is reported at its leaf, with before/after, the same way design-diff reports it",
  bg.fields.length === 1 && bg.fields[0]?.field === "fills[0].color" && bg.fields[0].before === "#eeeeee" && bg.fields[0].after === "#dddddd" && bg.fields[0].category === "paint");
check("[variant-diff] a changed layer carries its real node id in THAT variant", bg.id === "5:2:1" && bg.type === "RECTANGLE");
check("[variant-diff] Hover: nothing added, removed or reordered", hover.summary.onlyInVariant === 0 && hover.summary.onlyInDefault === 0 && hover.summary.reordered === 0 && hover.summary.changed === 2);

const large = byName("State=Rest, Size=Lg");
check("[variant-diff] Large: the extra Badge is reported top-most only (its Count child comes with it), with its id in the variant",
  JSON.stringify(large.onlyInVariant) === JSON.stringify([{ layer: "Badge", type: "FRAME", id: "5:3:b" }]));
check("[variant-diff] Large: same-name siblings are matched by order — the SECOND Icon is the missing one, with the default's id",
  JSON.stringify(large.onlyInDefault) === JSON.stringify([{ layer: "Icon[2]", type: "VECTOR", id: "5:1:i1" }]));
check("[variant-diff] Large: a fixed-size root's width change is a layout `size` field on (root); the first Icon is unchanged",
  JSON.stringify(large.changed.map((c) => [c.layer, c.fields.map((f) => f.field)])) === JSON.stringify([["(root)", ["size"]], ["Background", ["size"]]])
  && large.changed[0]?.fields[0]?.before === "120×32" && large.changed[0].fields[0].after === "160×32");

check("[variant-diff] byProperty: a single-axis variant attributes its changes to `Axis=Value`, top-level field names only",
  JSON.stringify(d.byProperty["State=Hover"]) === JSON.stringify([{ layer: "Background", fields: ["fills"] }, { layer: "Label", fields: ["text"] }]));
check("[variant-diff] byProperty: added/missing layers are named with which side has them",
  JSON.stringify(d.byProperty["Size=Lg"]) === JSON.stringify([{ layer: "(root)", fields: ["size"] }, { layer: "Background", fields: ["size"] }, { layer: "Badge", only: "variant" }, { layer: "Icon[2]", only: "default" }]));
check("[variant-diff] byProperty: a two-axis variant is keyed by both assignments", Object.hasOwn(d.byProperty, "State=Hover, Size=Lg") && Object.keys(d.byProperty).length === 3);

// No VARIANT defaults (a catalog entry without props): the first variant with a tree is the default.
const firstDefault = diffOf(variantDiff(detail, null), "a diff with no catalog entry");
check("[variant-diff] with no property defaults, the first variant is the default (chosenBy: first)",
  firstDefault.defaultVariant.id === "5:2" && firstDefault.defaultVariant.chosenBy === "first" && JSON.stringify(firstDefault.byProperty["State=Rest"]) === JSON.stringify([{ layer: "Background", fields: ["fills"] }, { layer: "Label", fields: ["text"] }]));
check("[variant-diff] a standalone COMPONENT's detail (no variants) has no variant diff", variantDiff({ name: "Solo", id: "6:1", node: node({ type: "COMPONENT", id: "6:1" }) }) === null);

// Untrusted names: an axis called __proto__ is a plain key, not a prototype write.
const proto = diffOf(variantDiff({ name: "P", variants: [variant("7:1", { ["__proto__"]: "A" }, tree("7:1", "A")), variant("7:2", { ["__proto__"]: "B" }, tree("7:2", "B", { label: "x" }))] }), "a __proto__ axis diff");
check("[variant-diff] a `__proto__` axis name stays data (axes + byProperty keys)", Object.hasOwn(proto.axes, "__proto__") && Object.hasOwn(proto.byProperty, "__proto__=B") && Object.hasOwn(must(proto.variants[0], "variant B").differsOn, "__proto__"));

// The default variant (by its property defaults) has no exported tree: no diff against some other variant — the
// answer names the default and says why, and no variant is rebased onto the first one that has a tree.
const treelessRest = (): CatalogVariant[] => [
  variant("9:2", { State: "Hover" }, tree("9:2", "State=Hover", { label: "A" })),
  variant("9:1", { State: "Rest" }, null),
  variant("9:3", { State: "Lg" }, tree("9:3", "State=Lg", { label: "B" })),
];
const restProps = { State: { type: "VARIANT" as const, options: ["Rest", "Hover", "Lg"], default: "Rest" } };
const treelessEntry = component({ name: "Tag", type: "COMPONENT_SET", id: "9:0", key: "ktag", props: restProps, variants: treelessRest() });
const noDefault = must(variantDiff({ name: "Tag", setId: "9:0", variants: treelessRest() }, treelessEntry), "the treeless-default answer");
check("[variant-diff] a treeless default variant is a problem naming it, not a diff rebased onto another variant",
  isVariantDiffProblem(noDefault) && noDefault.defaultVariant.id === "9:1" && noDefault.defaultVariant.chosenBy === "property-defaults"
  && noDefault.setId === "9:0" && /default variant 'State=Rest'/.test(noDefault.problem) && /--variant-visuals/.test(noDefault.problem) && !("variants" in noDefault));
const noFirst = must(variantDiff({ name: "Tag", variants: [variant("9:1", { State: "Rest" }, null), ...treelessRest().filter((v) => v.id !== "9:1")] }, null), "the treeless-first answer");
check("[variant-diff] with no property defaults, a treeless FIRST variant is the default too — a problem, chosenBy first",
  isVariantDiffProblem(noFirst) && noFirst.defaultVariant.id === "9:1" && noFirst.defaultVariant.chosenBy === "first");

// A real sibling literally named `Icon[2]` beside two `Icon`s: three distinct paths, so a change on the second Icon is
// reported (no layer overwrites another), and the real `Icon[2]` is spelt with its `[` escaped.
const icons = (id: string, second: string): NodeInput => ({ type: "COMPONENT", id, name: id, component: id, children: [
  { type: "VECTOR", id: id + ":a", name: "Icon", fills: [{ type: "solid", color: "#000000" }] },
  { type: "VECTOR", id: id + ":b", name: "Icon", fills: [{ type: "solid", color: second }] },
  { type: "VECTOR", id: id + ":c", name: "Icon[2]", fills: [{ type: "solid", color: "#222222" }] },
  { type: "VECTOR", id: id + ":d", name: "A > B", fills: [{ type: "solid", color: "#333333" }] },
] });
const clash = diffOf(variantDiff({ name: "I", variants: [variant("11:1", { S: "A" }, icons("11:1", "#111111")), variant("11:2", { S: "B" }, icons("11:2", "#abcdef"))] }), "the Icon[2] diff");
const clashEntry = must(clash.variants[0], "variant B");
check("[variant-diff] a real `Icon[2]` sibling does not collide with the second `Icon`: that Icon's change is reported, nothing else",
  JSON.stringify(clashEntry.changed.map((c) => [c.layer, c.id, c.fields.map((f) => [f.field, f.before, f.after])])) === JSON.stringify([["Icon[2]", "11:2:b", [["fills[0].color", "#111111", "#abcdef"]]]])
  && clashEntry.summary.onlyInVariant === 0 && clashEntry.summary.onlyInDefault === 0 && clash.warnings.length === 0);
const iconsOnly = diffOf(variantDiff({ name: "I", variants: [variant("12:1", { S: "A" }, icons("12:1", "#111111")), variant("12:2", { S: "B" }, { ...icons("12:2", "#111111"), children: [] })] }), "the all-removed diff");
check("[variant-diff] the real `Icon[2]` and a name holding the separator are escaped in their paths (`Icon\\[2]`, `A \\> B`)",
  JSON.stringify(must(iconsOnly.variants[0], "variant B").onlyInDefault.map((r) => r.layer)) === JSON.stringify(["Icon", "Icon[2]", "Icon\\[2]", "A \\> B"]));

// A child literally named `(root)` is not the root: its change is reported under an escaped path, and indexed.
const rooted = (id: string, color: string): NodeInput => ({ type: "COMPONENT", id, name: id, component: id, children: [
  { type: "RECTANGLE", id: id + ":r", name: "(root)", fills: [{ type: "solid", color }] },
] });
const rootClash = diffOf(variantDiff({ name: "R", variants: [variant("13:1", { State: "Rest" }, rooted("13:1", "#111111")), variant("13:2", { State: "Hover" }, rooted("13:2", "#222222"))] }), "the (root) diff");
check("[variant-diff] a layer named `(root)` does not collide with the root: its fill change is reported (`\\(root)`) and indexed",
  JSON.stringify(must(rootClash.variants[0], "Hover").changed.map((c) => [c.layer, c.id])) === JSON.stringify([["\\(root)", "13:2:r"]])
  && JSON.stringify(rootClash.byProperty["State=Hover"]) === JSON.stringify([{ layer: "\\(root)", fields: ["fills"] }]) && rootClash.warnings.length === 0);

// A variant that only reorders two siblings: the property index says so (not an empty entry).
const ordered = (id: string, names: string[]): NodeInput => ({ type: "COMPONENT", id, name: id, component: id,
  children: names.map((n, i): NodeInput => ({ type: "RECTANGLE", id: `${id}:${i}`, name: n })) });
const reorder = diffOf(variantDiff({ name: "O", variants: [variant("14:1", { State: "Rest" }, ordered("14:1", ["Lead", "Tail"])), variant("14:2", { State: "Hover" }, ordered("14:2", ["Tail", "Lead"]))] }), "the reorder diff");
const reorderEntry = must(reorder.variants[0], "Hover");
check("[variant-diff] a reorder-only variant: `reordered` is listed and byProperty names it",
  reorderEntry.summary.reordered > 0 && (reorder.byProperty["State=Hover"] ?? []).length === reorderEntry.reordered.length
  && (reorder.byProperty["State=Hover"] ?? []).every((e) => e.reordered === true));

// ---- the CLI, on an export written the way the bridge writes it
const ds: DesignSystemDoc = {
  exportedAt: "2026-12-01T00:00:00.000Z", file: "Demo", colorProfile: "srgb",
  collections: [], variables: [], styles: { paint: [], text: [], effect: [], grid: [] }, hygiene: [],
  components: [entry, treelessEntry, { name: "Flat", type: "COMPONENT_SET", id: "8:0", key: "kflat", variants: [variant("8:1", { State: "Rest" }, null)] }],
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "variant-diff-"));
const built = buildDesignSystemLayout(ds, "/");
for (const f of built.files) {
  fs.mkdirSync(path.dirname(path.join(tmp, f.path)), { recursive: true });
  fs.writeFileSync(path.join(tmp, f.path), JSON.stringify(f.data));
}
const catalogFile = path.join(tmp, "design-system", "components.local.json");
const isVariantDiff = (x: unknown): x is VariantDiff => isJsonObject(x) && isJsonObject(x.defaultVariant) && Array.isArray(x.variants) && isJsonObject(x.byProperty);

const r = gc(["--diff", catalogFile, "kchip"]);
const printed: unknown = r.status === 0 ? JSON.parse(r.stdout) as unknown : null;
check("[get-component --diff] prints the variant diff of the set (exit 0), through the variantsFile the export wrote",
  isVariantDiff(printed) && printed.defaultVariant.id === "5:1" && printed.component === "Chip" && printed.setId === "5:0" && printed.variants.length === 3);
const plain = gc([catalogFile, "kchip"]);
check("[get-component] without --diff the whole detail file still prints", plain.status === 0 && /"variants"/.test(plain.stdout) && !/"byProperty"/.test(plain.stdout));
const flat = gc(["--diff", catalogFile, "kflat"]);
check("[get-component --diff] a set with no exported trees is an error naming --variant-visuals (exit 1)", flat.status === 1 && /--variant-visuals/.test(flat.stderr) && flat.stdout === "");
const tagDiff = gc(["--diff", catalogFile, "ktag"]);
check("[get-component --diff] a treeless default variant is an error naming it and --variant-visuals (exit 1), no JSON",
  tagDiff.status === 1 && /default variant 'State=Rest'/.test(tagDiff.stderr) && /--variant-visuals/.test(tagDiff.stderr) && tagDiff.stdout === "");
const help = gc(["--help"]);
check("[get-component --help] documents --diff", help.status === 0 && /\[--diff\]/.test(help.stdout));
const late = gc([catalogFile, "kchip", "--diff"]);
check("[get-component] only a LEADING --diff is a flag: a trailing one is an extra argument (exit 2)", late.status === 2 && /unexpected argument --diff/.test(late.stderr));

fs.rmSync(tmp, { recursive: true, force: true });
report();

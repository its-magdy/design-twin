// Binding a captured page to the file (#187): the pure binder (bridge/src/bind-values.ts), the component map read in the
// write direction (design-to-code/code-usage.ts figmaUsageOf / mapEntriesByCode), the op's wire check and dry run
// (commands.ts), and the plugin's real code on a fake file (figma-plugin/src/bind.ts through applyWrites and writeImpact).
//   bun test/write-bind.test.ts
import { check, report } from "./assert.ts";
import { treeWorld } from "./harness/writes.ts";
import { MIXED, type FakeNode, type FakeVariable } from "./fake-figma.ts";
import { bindCounts, bindSpec, canonicalHex, textStyleEntry, type BindEffectStyle, type BindPaintStyle, type BindTable, type BindVariable } from "../bridge/src/bind-values.ts";
import { checkTree } from "../bridge/src/tree-check.ts";
import type { EffectSpec, TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { writeOpError, writeOpPreview, type WriteImpactReply, type WriteResult } from "../bridge/src/commands.ts";
import { componentRef, figmaUsageOf, mapEntriesByCode } from "../design-to-code/code-usage.ts";
import type { MapEntry } from "../design-to-code/types.ts";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const v = (ref: string, name: string, value: string | number, scopes: string[] = ["ALL_SCOPES"]): BindVariable => ({ ref, name, value, scopes });
const alias = (ref: string, name: string, to: string, scopes: string[] = ["ALL_SCOPES"]): BindVariable => ({ ref, name, aliasOf: to, scopes });
const table = (o: Partial<BindTable>): BindTable => ({ colors: [], numbers: [], textStyles: [], paintStyles: [], effectStyles: [], ...o });

// ---------------------------------------------------------------- the binder
console.log("the binder (bind-values.ts):");
{
  check("a hex is compared as the read writes it: #FFF, #ffffff and #ffffffff are one colour; an alpha is kept", canonicalHex("#FFF") === "#ffffff" && canonicalHex("#ffffffff") === "#ffffff" && canonicalHex("#00000080") === "#00000080" && canonicalHex("red") === null);
  const spec: TreeNodeSpec = {
    name: "Screen", box: { w: 400, h: 300 }, fills: [{ type: "solid", color: "#FFFFFF" }],
    layout: { display: "flex", flexDirection: "column", gap: 16, padding: [24, 16, 24, 16] },
    children: [
      { text: "Title", font: { family: "Inter", weight: "Bold", size: 24, color: "#111111", lineHeight: { unit: "px", value: 32 } } },
      { name: "Card", box: { w: 368, h: 80 }, radius: 8, strokes: { colors: ["#e4e4e7"], weight: 1 }, fills: [{ type: "solid", color: "#fafafa" }, { type: "image", file: "a.png", image: "a".repeat(64) }] },
      { component: "Button", props: { Label: "Go" } },
    ],
  };
  const before = JSON.stringify(spec);
  const t = table({
    colors: [v("V:bg", "color/bg", "#ffffff"), v("V:text", "color/text", "#111111"), v("V:border", "color/border", "#e4e4e7"), v("V:surface", "color/surface", "#fafafa")],
    numbers: [v("V:s16", "space/16", 16), v("V:s24", "space/24", 24.004), v("V:r8", "radius/md", 8)],
    textStyles: [textStyleEntry("S:h1", "Heading", { family: "Inter", style: "Bold", size: 24, lineHeight: { unit: "PIXELS", value: 32 }, letterSpacing: { unit: "PERCENT", value: 0 }, textCase: "ORIGINAL", textDecoration: "NONE" })],
  });
  const { spec: out, outcome } = bindSpec(spec, t);
  const [title, card, button] = out.children ?? [];
  check("the spec handed in is not changed (the result is a copy)", JSON.stringify(spec) === before);
  check("a frame's paint binds through fills[i].tokens.color, its colour kept beside it", same(out.fills, [{ type: "solid", color: "#FFFFFF", tokens: { color: "V:bg" } }]));
  check("gap and each padding side bind (a number within 0.01), a side no variable equals stays raw", same(out.tokens, { itemSpacing: "V:s16", paddingTop: "V:s24", paddingRight: "V:s16", paddingBottom: "V:s24", paddingLeft: "V:s16" }));
  check("a text's font colour binds through tokens.fills; its text style binds and the fields the style sets are dropped (colour kept)",
    same(title?.tokens, { fills: "V:text" }) && same(title?.styles, { text: "S:h1" }) && same(title?.font, { color: "#111111" }));
  check("a radius binds every corner to the one variable; a stroke colour through tokens.strokes; an image paint is left alone",
    same(card?.tokens, { strokes: "V:border", topLeftRadius: "V:r8", topRightRadius: "V:r8", bottomRightRadius: "V:r8", bottomLeftRadius: "V:r8" }) && card?.fills?.[0]?.type === "solid" && (card.fills[0] as { tokens?: unknown }).tokens !== undefined && same(card.fills[1], spec.children?.[1]?.fills?.[1]));
  check("an instance is not bound into (its content is its component's)", same(button, spec.children?.[2]));
  const checked = checkTree(out);
  check(`the bound spec passes the tree spec's check (${checked.problems.join("; ")})`, checked.problems.length === 0);
  check(`outcome: each value bound counted as tree-spec counts an unbound one (${outcome.bound} bound, ${checked.summary.unbound} left)`,
    // the root's paint, gap and 4 sides; the title's colour and style; the card's radius, stroke colour and paint (its stroke
    // weight is never bound: the one value left)
    outcome.bound === 6 + 2 + 3 && checked.summary.unbound === 1 && checkTree(spec).summary.unbound === 12 && outcome.ambiguous.count === 0);
  check("…the bound spec names each variable and style it binds to (resolved like any other)", same(checked.summary.refs.textStyles, ["S:h1"]) && checked.summary.refs.variables.includes("V:bg"));
}
{
  const frame = (color: string): TreeNodeSpec => ({ name: "F", fills: [{ type: "solid", color }], layout: { display: "flex", gap: 8 } });
  const one = (t: BindTable, s: TreeNodeSpec = frame("#ffffff")) => bindSpec(s, t);
  // (1) scopes
  check("(1) a variable whose scopes leave the field out is no candidate: a text colour for a frame's fill, an empty list for nothing",
    one(table({ colors: [v("A", "a", "#ffffff", ["TEXT_FILL"]), v("B", "b", "#ffffff", [])] })).spec.fills?.[0] !== undefined && !("tokens" in (one(table({ colors: [v("A", "a", "#ffffff", ["TEXT_FILL"])] })).spec.fills?.[0] ?? {})));
  check("…FRAME_FILL / ALL_FILLS allow a frame's fill, GAP a gap",
    same(one(table({ colors: [v("A", "a", "#ffffff", ["TEXT_FILL"]), v("B", "b", "#ffffff", ["FRAME_FILL"])], numbers: [v("G", "g", 8, ["GAP"]), v("R", "r", 8, ["CORNER_RADIUS"])] })).spec.tokens, { itemSpacing: "G" }));
  // (2) the field's words
  const words = one(table({ colors: [v("A", "brand/white", "#ffffff"), v("B", "color/bg/default", "#ffffff")], numbers: [v("G", "size/8", 8), v("H", "spacing/xs", 8)] }));
  check("(2) of several, the one whose name has a word for the field: bg for a fill, spacing for a gap", (words.spec.fills?.[0] as { tokens?: { color: string } }).tokens?.color === "B" && words.spec.tokens?.itemSpacing === "H");
  check("…a word inside another word is no word: 'context' is not 'text', camelCase splits ('textPrimary' is)",
    (one(table({ colors: [v("A", "contextual", "#111111", ["ALL_SCOPES"]), v("B", "textPrimary", "#111111")] }), { name: "R", children: [{ text: "x", font: { color: "#111111" } }] }).spec.children?.[0]?.tokens?.fills) === "B");
  // (3) the semantic alias over the primitive it names, through a chain too
  const chain = one(table({ colors: [v("P", "gray/0", "#ffffff"), alias("M", "mid", "P"), alias("S", "page", "M")] }));
  check("(3) a variable another candidate aliases (directly or through a chain) is dropped: the semantic one is bound", (chain.spec.fills?.[0] as { tokens?: { color: string } }).tokens?.color === "S" && chain.outcome.ambiguous.count === 0);
  // still several: ambiguous, raw kept
  const tie = one(table({ colors: [v("A", "white", "#ffffff"), v("B", "snow", "#ffffff"), v("C", "paper", "#ffffff"), v("D", "chalk", "#ffffff")] }));
  check("still several: left raw and listed (field, path, value, up to three names)", !("tokens" in (tie.spec.fills?.[0] ?? {})) && tie.outcome.ambiguous.count === 1 && same(tie.outcome.ambiguous.samples[0], { path: "tree", field: "fills[0]", value: "#ffffff", candidates: ["white", "snow", "paper"] }));
  // broken and looping chains
  const broken = one(table({ colors: [alias("A", "a", "nowhere"), alias("B", "b", "C"), alias("C", "c", "B"), v("D", "d", "#ffffff")] }));
  check("a broken or looping alias chain has no value: never a candidate", (broken.spec.fills?.[0] as { tokens?: { color: string } }).tokens?.color === "D");
  const lib = one(table({ colors: [{ ref: "L", name: "lib/white", value: "#ffffff", scopes: ["ALL_SCOPES"], candidate: false }, alias("S", "page", "L")] }));
  check("a variable only there to be followed (candidate false) is reached through an alias, never bound itself", (lib.spec.fills?.[0] as { tokens?: { color: string } }).tokens?.color === "S");
  check("a paint with its own opacity is left raw (its colour is not the variable's)", !("tokens" in (one(table({ colors: [v("A", "a", "#ffffff")] }), { name: "F", fills: [{ type: "solid", color: "#ffffff", opacity: 0.5 }] }).spec.fills?.[0] ?? {})));
  const strokes = one(table({ colors: [v("A", "border", "#000000")] }), { name: "F", strokes: { colors: ["#000000", "#ff0000"], weight: 1 } });
  check("strokes bind all or none: one colour no variable equals leaves both raw", strokes.spec.tokens === undefined && strokes.outcome.bound === 0);
  const styleSpec: TreeNodeSpec = { name: "R", children: [{ text: "a", font: { family: "Inter", weight: "Regular", size: 16, letterSpacing: { unit: "percent", value: 10 } } }] };
  const st = (ref: string, ls: number) => textStyleEntry(ref, ref, { family: "Inter", style: "Regular", size: 16, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PIXELS", value: ls }, textCase: "ORIGINAL", textDecoration: "NONE" });
  check("a text style matches when every font field is equal (a percent letter spacing compared in px)", bindSpec(styleSpec, table({ textStyles: [st("S1", 1.6)] })).spec.children?.[0]?.styles?.text === "S1"
    && bindSpec(styleSpec, table({ textStyles: [st("S1", 1)] })).spec.children?.[0]?.styles === undefined);
  const twoStyles = bindSpec(styleSpec, table({ textStyles: [st("S1", 1.6), st("S2", 1.6)] }));
  check("two equal text styles: ambiguous, the text left with its own font", twoStyles.spec.children?.[0]?.styles === undefined && twoStyles.outcome.ambiguous.count === 1 && twoStyles.outcome.ambiguous.samples[0]?.field === "styles.text");
  const many: TreeNodeSpec = { name: "R", children: Array.from({ length: 9 }, () => ({ name: "F", fills: [{ type: "solid", color: "#ffffff" }] } satisfies TreeNodeSpec)) };
  const lots = bindSpec(many, table({ colors: [v("A", "white", "#ffffff"), v("B", "snow", "#ffffff")] }));
  check("the ambiguous list is capped (5 samples), its count is all of them", lots.outcome.ambiguous.count === 9 && lots.outcome.ambiguous.samples.length === 5);
}

// ---------------------------------------------------------------- the component map, write direction
console.log("\nthe component map in the write direction (code-usage.ts):");
{
  const KEY = "a1".repeat(20);
  const button: MapEntry = {
    figma: { name: "Button", key: KEY }, code: { module: "@/ui/button", export: "Button" }, status: "active",
    props: {
      Variant: { kind: "enum", codeProp: "variant", values: { Primary: "primary", Ghost: "ghost", Default: null } },
      "Size#1:0": { kind: "enum", codeProp: "size", values: { Small: "sm", Medium: "md", Tiny: "sm" }, default: "Medium" },
      Disabled: { kind: "boolean", codeProp: "disabled", default: false },
      Label: { kind: "string", codeProp: "children" },
      Icon: { kind: "instance", slot: "icon" },
    },
    variantOverrides: [{ when: { Variant: "Ghost" }, code: { module: "@/ui/button", export: "GhostButton" } }],
  };
  const u = figmaUsageOf(button, { variant: "primary", disabled: true, onClick: "x" }, "Save");
  check("enum values inverted, a boolean as given, a children string from the rendered text, an unmapped code prop ignored",
    same(u.props, { Variant: "Primary", Disabled: true, Label: "Save" }) && u.component === KEY);
  check("…an instance prop (a slot) is not written: warned", u.warnings.some((w) => w.code === "slot-not-written" && w.prop === "Icon"));
  const absent = figmaUsageOf(button, {}, "");
  check("an absent code prop: the one option that maps to no code prop (null); a default the map writes out is not assumed (left out)",
    same(absent.props, { Variant: "Default" }));
  const omitted = figmaUsageOf({ ...button, props: { ...button.props, "Size#1:0": { kind: "enum", codeProp: "size", values: { Small: "sm", Medium: "md" }, default: "Medium", omitDefault: true }, Disabled: { kind: "boolean", codeProp: "disabled", default: false, omitDefault: true } } }, {}, "");
  check("…a default the map omits (omitDefault) is what an absent code prop stands for", omitted.props.Size === "Medium" && omitted.props.Disabled === false);
  const twice = figmaUsageOf(button, { size: "sm" }, "Go");
  check("two options mapping to one code value: not written (the component's default shows), warned", twice.props.Size === undefined && twice.warnings.some((w) => w.code === "ambiguous-variant-value" && w.prop === "Size"));
  const unknown = figmaUsageOf(button, { variant: "danger", disabled: "yes" });
  check("a code value in none of the values, a boolean given as text: not written, warned",
    unknown.props.Variant === undefined && unknown.warnings.some((w) => w.code === "unmapped-variant-value") && unknown.warnings.some((w) => w.code === "prop-value-mismatch" && w.prop === "Disabled"));
  check("a variantOverride whose code target is the element's component gives its `when` values", figmaUsageOf(button, {}, "Go", "GhostButton").props.Variant === "Ghost" && figmaUsageOf(button, {}, "Go", "@/ui/button#GhostButton").props.Variant === "Ghost");
  // a variantOverride whose code target the entry's own code shares says nothing; one of its own fills in, the code props win
  const shared: MapEntry = { figma: { name: "Button" }, code: { module: "ui", export: "Button" },
    props: { Tone: { kind: "enum", codeProp: "tone", values: { Primary: "primary", Ghost: "ghost" } } },
    variantOverrides: [{ when: { Tone: "Ghost" }, code: { module: "ui", export: "Button" } }] };
  check("an override sharing the entry's own code target: the decoded variant stands (not the override's `when`)",
    figmaUsageOf(shared, { tone: "primary" }, "", "ui#Button").props.Tone === "Primary" && figmaUsageOf(shared, { tone: "primary" }, "", "Button").props.Tone === "Primary");
  const own: MapEntry = { ...shared, variantOverrides: [{ when: { Tone: "Ghost" }, code: { module: "ui", export: "GhostButton" } }] };
  const clash = figmaUsageOf(own, { tone: "primary" }, "", "GhostButton");
  check("an override of its own: its `when` fills a value the code did not pass; a value the code passed wins, warned",
    figmaUsageOf(own, {}, "", "GhostButton").props.Tone === "Ghost" && clash.props.Tone === "Primary" && clash.warnings.some((w) => w.code === "conflicting-code-prop" && w.prop === "Tone"));
  // prototype keys are props like any other
  const protoEntry: MapEntry = { figma: { name: "Odd" }, code: { module: "ui", export: "Odd" },
    props: { Kind: { kind: "enum", codeProp: "__proto__", values: { Ghost: "ghost", Plain: "plain" } }, Ctor: { kind: "string", codeProp: "constructor" } } };
  const protoProps: Record<string, string> = Object.create(null) as Record<string, string>;
  Object.defineProperty(protoProps, "__proto__", { value: "ghost", enumerable: true });
  const pu = figmaUsageOf(protoEntry, protoProps, "");
  check("a code prop named __proto__ is read as given; constructor absent is absent (not Object's)", pu.props.Kind === "Ghost" && pu.props.Ctor === undefined && figmaUsageOf(protoEntry, {}, "").props.Ctor === undefined);
  check("the component reference: a 40-hex key, else the id, else the name", componentRef(button) === KEY && componentRef({ ...button, figma: { name: "B", key: "K", id: "1:2" } }) === "1:2" && componentRef({ ...button, figma: { name: "B" } }) === "B");
  const idx = mapEntriesByCode({
    components: {
      k1: button,
      k2: { figma: { name: "Card" }, code: { module: "@/ui/card", export: "Card" } },
      k3: { figma: { name: "Card (old)" }, code: { module: "@/legacy/card", export: "Card" } },
      k4: { figma: { name: "Stub" }, code: { module: "TODO: import path", export: "Stub" } },
      k5: { figma: { name: "Gone" }, code: { module: "@/ui/gone", export: "Gone" }, status: "deprecated" },
    },
  });
  const hit = idx.get("GhostButton");
  check("the index: by export and by module#export, a variantOverride's target too", hit !== null && "entry" in hit && hit.entry === button && idx.get("@/ui/button#Button") !== null && idx.names.includes("Button"));
  const card = idx.get("Card");
  check("…one bare export two entries have is ambiguous (module#export tells them apart); a placeholder or deprecated entry is left out",
    card !== null && "ambiguous" in card && card.ambiguous.length === 2 && !idx.names.includes("Card") && idx.names.includes("@/ui/card#Card") && idx.get("Stub") === null && idx.get("Gone") === null);
}

// ---------------------------------------------------------------- paint and effect styles (#237)
console.log("\npaint and effect styles (bind-values.ts):");
{
  const ps = (ref: string, name: string, ...paints: Array<[string, number?]>): BindPaintStyle => ({ ref, name, paints: paints.map(([c, a]) => ({ color: c, alpha: a ?? 1 })) });
  const shadow: EffectSpec = { type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 2 }, radius: 8 };
  const es = (ref: string, name: string, ...effects: EffectSpec[]): BindEffectStyle => ({ ref, name, effects });
  const t = table({
    colors: [v("V:ink", "color/text", "#111111")],
    paintStyles: [ps("S:brand", "Brand", ["#2563eb"]), ps("S:ink", "Ink", ["#111111"]), ps("S:layer", "Layered", ["#ffffff"], ["#2563eb", 0.5]), ps("S:line", "Line", ["#e4e4e7"]),
      ps("S:twinA", "Twin A", ["#00ff00"]), ps("S:twinB", "Twin B", ["#00ff00"]), ps("S:half", "Half", ["#ff0000", 0.5])],
    effectStyles: [es("S:e1", "Elevation/1", shadow), es("S:blur", "Blur", { type: "background_blur", radius: 12 }), es("S:blurB", "Blur twin", { type: "background_blur", radius: 12 })],
  });
  const spec: TreeNodeSpec = {
    name: "Root", fills: [{ type: "solid", color: "#2563EB" }], effects: [{ ...shadow, spread: 0 }],
    children: [
      { name: "Twin", fills: [{ type: "solid", color: "#00ff00" }] },
      { name: "Layers", fills: [{ type: "solid", color: "#ffffff" }, { type: "solid", color: "#2563eb", opacity: 0.5 }] },
      { name: "Swapped", fills: [{ type: "solid", color: "#2563eb", opacity: 0.5 }, { type: "solid", color: "#ffffff" }] },
      { name: "Half", fills: [{ type: "solid", color: "#ff000080" }] },
      { name: "Card", strokes: { colors: ["#e4e4e7"], weight: 1 }, effects: [{ type: "background_blur", radius: 12 }] },
      { text: "Var", font: { color: "#111111" } },
      { text: "Brand text", font: { color: "#2563eb" } },
      { name: "Wider", effects: [{ ...shadow, radius: 9 }] },
      { name: "Pic", fills: [{ type: "image", file: "a.png", image: "a".repeat(64) }] },
    ],
  };
  const before = checkTree(spec);
  const { spec: out, outcome } = bindSpec(spec, t);
  const [twin, layers, swapped, half, card, varText, brandText, wider, pic] = out.children ?? [];
  check("no variable equals the root's paint: the fills bind to the one paint style with that colour (paints kept beside it)",
    same(out.styles, { fill: "S:brand", effect: "S:e1" }) && same(out.fills, spec.fills));
  check("…and its shadow to the one effect style with the same shadow (a spread of 0 is no spread)", out.styles?.effect === "S:e1");
  check("two paint styles with the same colour: left raw, listed as ambiguous with both names", twin?.styles === undefined &&
    outcome.ambiguous.samples.some((a) => a.path === "tree.children[0]" && a.field === "styles.fill" && same(a.candidates, ["Twin A", "Twin B"])));
  check("several paints bind as a list, in order: the same paints in another order are another list", layers?.styles?.fill === "S:layer" && swapped?.styles === undefined);
  check("a colour's alpha is the paint's opacity: #ff000080 equals a paint at 50%", half?.styles?.fill === "S:half");
  check("stroke colours bind to a paint style through styles.stroke (the weight stays raw); a blur to its effect style… unless two are equal",
    card?.styles?.stroke === "S:line" && card.styles.effect === undefined && outcome.ambiguous.samples.some((a) => a.field === "styles.effect" && a.path === "tree.children[4]"));
  check("a variable that equals the colour wins over a paint style: the text's colour binds to the variable", varText?.tokens?.fills === "V:ink" && varText.styles?.fill === undefined);
  check("a text's colour no variable equals binds to the one paint style of that colour", brandText?.styles?.fill === "S:brand" && brandText.tokens?.fills === undefined);
  check("an effect that differs (radius 9, not 8) is not bound", wider?.styles === undefined);
  check("an image paint is never bound to a paint style", pic?.styles === undefined);
  const checked = checkTree(out);
  check(`the bound spec passes the check and names each style (${checked.problems.join("; ")})`, checked.problems.length === 0 &&
    same(checked.summary.refs.paintStyles, ["S:brand", "S:layer", "S:half", "S:line"]) && same(checked.summary.refs.effectStyles, ["S:e1"]));
  check(`each bind is listed (path, field, style name) and counts the raw values it covers (${outcome.bound} bound, ${before.summary.unbound} → ${checked.summary.unbound} raw)`,
    outcome.styles.count === 6 && same(outcome.styles.samples[0], { path: "tree", field: "styles.fill", style: "Brand" }) &&
    outcome.styles.samples.some((x) => x.field === "styles.effect" && x.style === "Elevation/1") && outcome.styles.samples.some((x) => x.field === "styles.stroke" && x.style === "Line") &&
    before.summary.unbound - checked.summary.unbound === outcome.bound);
  const counts = bindCounts(outcome, 0, checked.summary.unbound);
  check("the reply's counts carry the style binds", counts.styles?.count === 6 && counts.styles.samples.length === 6);
  // a paint with a variable on it, or a style already named: left alone
  const own = bindSpec({ name: "R", fills: [{ type: "solid", color: "#2563eb" }], styles: { fill: "Other" } }, t);
  check("a node that names its own paint style keeps it", own.spec.styles?.fill === "Other" && own.outcome.styles.count === 0);
}

{
  // review regressions (#237)
  const ps1 = (ref: string, name: string, hex: string): BindPaintStyle => ({ ref, name, paints: [{ color: hex, alpha: 1 }] });
  const font = { family: "Inter", weight: "Bold", size: 24, color: "#2563eb", lineHeight: { unit: "px" as const, value: 32 } };
  const ts = textStyleEntry("S:h1", "Heading", { family: "Inter", style: "Bold", size: 24, lineHeight: { unit: "PIXELS", value: 32 }, letterSpacing: { unit: "PERCENT", value: 0 }, textCase: "ORIGINAL", textDecoration: "NONE" });
  const both = bindSpec({ name: "R", children: [{ text: "T", font }] }, table({ paintStyles: [ps1("S:brand", "Brand", "#2563eb")], textStyles: [ts] }));
  const tx = both.spec.children?.[0];
  check("a text bound to a text style keeps the paint style its colour bound to (both kept)", same(tx?.styles, { fill: "S:brand", text: "S:h1" }) && checkTree(both.spec).summary.unbound === 0);
  const own = bindSpec({ name: "R", children: [{ text: "T", font, styles: { fill: "Mine" } }] }, table({ textStyles: [ts] }));
  check("…and a paint style the text names itself", same(own.spec.children?.[0]?.styles, { fill: "Mine", text: "S:h1" }));
  const red = "#ff0000";
  const amb = bindSpec({ name: "R", fills: [{ type: "solid", color: red }], strokes: { colors: [red] }, children: [{ text: "T", font: { color: red } }] },
    table({ colors: [v("A", "red/a", red), v("B", "red/b", red)], paintStyles: [ps1("S:red", "Red", red)] }));
  check("several equal variables are the variables' to decide: no paint style, each listed as ambiguous (fill, stroke, text colour)",
    amb.spec.styles === undefined && amb.spec.children?.[0]?.styles === undefined && amb.outcome.styles.count === 0 && amb.outcome.ambiguous.count === 3);
  const explicit = bindSpec({ name: "R", fills: [{ type: "solid", color: red }], styles: { fill: "Blue" } }, table({ colors: [v("A", "red", red)] }));
  check("a node that names its own paint style: its paints are never bound to a variable (the spec stays valid)",
    !("tokens" in (explicit.spec.fills?.[0] ?? {})) && checkTree(explicit.spec).problems.length === 0 && explicit.outcome.bound === 0);
}

// ---------------------------------------------------------------- the spec takes them (#237)
console.log("\nthe tree spec: effects and paint/effect styles (tree-spec.ts):");
{
  const ok = (s: unknown): string[] => checkTree(s).problems;
  check("a frame and a text take `effects` (shadows, blurs) and `styles.fill` / `stroke` / `effect`",
    ok({ name: "R", effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2 }], styles: { fill: "Brand", stroke: "Line", effect: "Elevation" },
      children: [{ text: "x", styles: { fill: "Ink" }, effects: [{ type: "layer_blur", radius: 2 }] }] }).length === 0);
  check("…an effect bound to variables is refused (name an effect style instead)", /styles\.effect/.test(ok({ name: "R", effects: [{ type: "layer_blur", radius: 2, tokens: { radius: "r" } }] }).join()));
  check("…an effect kind a write cannot make is refused by name", /cannot be written yet/.test(ok({ name: "R", effects: [{ type: "noise", radius: 2 }] }).join()));
  check("…a paint style beside a variable on the paints is refused", /give one/.test(ok({ name: "R", fills: [{ type: "solid", color: "#000000", tokens: { color: "c" } }], styles: { fill: "Brand" } }).join()));
  check("…so is a stroke style beside tokens.strokes", /give one/.test(ok({ name: "R", strokes: { colors: ["#000000"] }, tokens: { strokes: "c" }, styles: { stroke: "Line" } }).join()));
  check("…a fill style on a text with runs is refused", /runs/.test(ok({ name: "R", children: [{ runs: [{ text: "a" }], styles: { fill: "Ink" } }] }).join()));
  check("…an instance takes neither", ok({ name: "R", children: [{ component: "Button", effects: [] }] }).length > 0 && ok({ name: "R", children: [{ component: "Button", styles: { fill: "Ink" } }] }).length > 0);
  check("…a layout-grid style is still refused", ok({ name: "R", styles: { grid: "G" } }).length > 0);
  check("…a shadow's spread is refused on a text, and on a frame without clipping and a fill", /spread/.test(ok({ name: "R", children: [{ text: "x", effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2, spread: 4 }] }] }).join()) &&
    ok({ name: "R", clip: true, fills: [{ type: "solid", color: "#ffffff" }], effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2, spread: 4 }] }).length === 0 &&
    /clip/.test(ok({ name: "R", effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2, spread: 4 }] }).join()));
  check("…a frame's spread with clipping but no fill is refused; a paint style counts as its fill",
    /clip/.test(ok({ name: "R", clip: true, effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2, spread: 4 }] }).join()) &&
    ok({ name: "R", clip: true, styles: { fill: "Brand" }, effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2, spread: 4 }] }).length === 0);
  check("a raw effect counts as unbound; under an effect style it does not", checkTree({ name: "R", effects: [{ type: "layer_blur", radius: 2 }] }).summary.unbound === 1 &&
    checkTree({ name: "R", effects: [{ type: "layer_blur", radius: 2 }], styles: { effect: "E" } }).summary.unbound === 0);
}

// ---------------------------------------------------------------- the op
console.log("\nthe op (commands.ts):");
{
  const tree = { name: "S", fills: [{ type: "solid", color: "#ffffff" }] };
  check("createTree takes bind: true", writeOpError({ op: "createTree", tree, bind: true }, 0) === null);
  check("…a bind that is not a boolean is refused by path", /`ops\[0\]\.bind` is not a boolean/.test(writeOpError({ op: "createTree", tree, bind: "yes" }, 0) ?? ""));
  check("…and bind on another op is refused", /only a createTree binds/.test(writeOpError({ op: "patch", nodeId: "1:2", set: { name: "x" }, bind: true }, 0) ?? ""));
  const step = writeOpPreview({ op: "createTree", tree, bind: true }, 0);
  check("the dry run with no plugin says the binding is the file's, at write time", /decided by the file when it is applied/.test(step.change ?? ""));
}

// ---------------------------------------------------------------- the plugin on a fake file
console.log("\nthe plugin (figma-plugin/src/bind.ts) on a fake file:");
const fv = (id: string, name: string, type: "COLOR" | "FLOAT", value: unknown, scopes = ["ALL_SCOPES"], coll = "VariableCollectionId:50:1"): FakeVariable =>
  ({ id, name, key: "key-" + id, resolvedType: type, variableCollectionId: coll, scopes, codeSyntax: {}, remote: false, valuesByMode: { "50:0": value, "50:1": type === "COLOR" ? { r: 0, g: 0, b: 0, a: 1 } : 0 } });
const rgba = (hex: string): { r: number; g: number; b: number; a: number } => ({ r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255, a: 1 });
const screen = (): Record<string, unknown> => ({
  name: "Captured", key: "capture:t@400", box: { w: 400, h: 300 }, fills: [{ type: "solid", color: "#ffffff" }],
  layout: { display: "flex", flexDirection: "column", gap: 16, padding: [16, 16, 16, 16] },
  children: [
    { text: "Hello", font: { family: "Inter", weight: "Bold", size: 24, color: "#111111" } },
    { name: "Panel", box: { w: 368, h: 60 }, radius: 8, fills: [{ type: "solid", color: "#f4f4f5" }] },
    { component: "Button", props: { Size: "Large", Label: "Save" } },
  ],
});
void (async () => {
  try {
    const w = await treeWorld({ kit: true });
    // the file's own variables (a Light / Dark collection: Light is the default) and a text style, beside the kit's
    w.scene.collections["VariableCollectionId:50:1"] = { id: "VariableCollectionId:50:1", name: "Theme", modes: [{ modeId: "50:0", name: "Light" }, { modeId: "50:1", name: "Dark" }], defaultModeId: "50:0" };
    Object.assign(w.scene.variables, {
      "VariableID:50:1": fv("VariableID:50:1", "gray/0", "COLOR", rgba("#ffffff")),
      "VariableID:50:2": fv("VariableID:50:2", "color/bg", "COLOR", { type: "VARIABLE_ALIAS", id: "VariableID:50:1" }),
      "VariableID:50:3": fv("VariableID:50:3", "color/text", "COLOR", rgba("#111111"), ["TEXT_FILL"]),
      "VariableID:50:4": fv("VariableID:50:4", "space/4", "FLOAT", 16, ["GAP"]),
      "VariableID:50:5": fv("VariableID:50:5", "radius/md", "FLOAT", 8, ["CORNER_RADIUS"]),
      // equal to the panel's grey in Dark only: its default mode (Light) is what counts
      "VariableID:50:6": { ...fv("VariableID:50:6", "color/muted", "COLOR", rgba("#000000")), valuesByMode: { "50:0": rgba("#000000"), "50:1": rgba("#f4f4f5") } },
    });
    const h2: FakeNode = { id: "S:h2,", name: "Heading/H2", key: "local-h2", type: "TEXT", fontName: { family: "Inter", style: "Bold" }, fontSize: 24, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PERCENT", value: 0 }, textCase: "ORIGINAL", textDecoration: "NONE" };
    w.scene.localStyles.text.push(h2);
    w.scene.styles["S:h2,"] = h2;
    // the same font with paragraph spacing: it would add a gap the capture does not have, so it never competes with H2
    const spaced: FakeNode = { ...h2, id: "S:sp,", name: "Heading/Spaced", key: "local-sp", paragraphSpacing: 32 };
    w.scene.localStyles.text.push(spaced);
    w.scene.styles["S:sp,"] = spaced;
    // the same font with a variable-font axis value: it draws differently from a text with none, so it never competes either
    const axes: FakeNode = { ...h2, id: "S:ax,", name: "Heading/Axes", key: "local-ax", fontName: { family: "Inter", style: "Bold", variationSettings: { opsz: 32 } } };
    w.scene.localStyles.text.push(axes);
    w.scene.styles["S:ax,"] = axes;

    const impact = async (ops: ReadonlyArray<Record<string, unknown>>): Promise<WriteImpactReply | null> => {
      const posted = await w.send({ type: "bridge", id: "imp", cmd: "writeImpact", args: { ops } });
      const r = posted.find((m) => m.type === "bridge-result" && m.id === "imp");
      return r && r.ok ? (r.result as WriteImpactReply) : null;
    };
    const op = { op: "createTree", tree: screen(), bind: true };
    const dry = await impact([op]);
    const dstep = dry?.steps.find((s) => s.index === 0 && s.bind);
    check(`the dry run (writeImpact) counts what the file would bind (${JSON.stringify(dstep?.bind)})`, same(dstep?.bind, { bound: 9, instanced: 1, unbound: 1 }));

    const r: WriteResult = await w.api.applyWrites([op]);
    const row = r.applied[0];
    check(`the write lands; its reply counts bound, instanced and unbound parts, \`unbound\` not repeated (${JSON.stringify(row)})`, r.ok && same(row?.bind, { bound: 9, instanced: 1, unbound: 1 }) && row?.unbound === undefined);
    const root = w.alive().find((n) => n.name === "Captured");
    const kids = (n: FakeNode | undefined): FakeNode[] => (n?.children ?? []) as FakeNode[];
    const [title, panel, inst] = kids(root);
    const paintVar = (n: FakeNode | undefined): unknown => ((n?.fills as Array<{ boundVariables?: { color?: { id: string } } }> | undefined)?.[0]?.boundVariables?.color?.id);
    check("the root's paint is bound to the semantic variable (its alias of the primitive)", paintVar(root) === "VariableID:50:2");
    check("gap and padding are bound to the GAP-scoped variable", same(root?.boundVariables, { itemSpacing: { type: "VARIABLE_ALIAS", id: "VariableID:50:4" }, paddingTop: { type: "VARIABLE_ALIAS", id: "VariableID:50:4" }, paddingRight: { type: "VARIABLE_ALIAS", id: "VariableID:50:4" }, paddingBottom: { type: "VARIABLE_ALIAS", id: "VariableID:50:4" }, paddingLeft: { type: "VARIABLE_ALIAS", id: "VariableID:50:4" } }));
    check("the title's colour (TEXT_FILL) and text style are bound (a style with paragraph spacing or axis values is not a candidate)", paintVar(title) === "VariableID:50:3" && title?.textStyleId === "S:h2,");
    check("the panel's radius is bound; its grey, equal only in a mode that is not the default, stays raw",
      (panel?.boundVariables as Record<string, unknown> | undefined)?.topLeftRadius !== undefined && paintVar(panel) === undefined);
    check("the instance is an instance of the kit's component with its props", inst?.type === "INSTANCE" && same(inst?.props, { Size: "Large", "Label#1:0": "Save" }));
    // a re-send of the same key binds the same way: nothing changes
    const again: WriteResult = await w.api.applyWrites([{ op: "createTree", tree: screen(), bind: true }]);
    check(`a re-send of the same spec binds it the same way: unchanged (${JSON.stringify(again.applied[0])})`, again.ok && again.applied[0]?.unchanged === true && again.applied[0]?.bind?.bound === 9);

    // in one batch with a create table: the table's new variables are bound by name, and resolve to what it made
    const w2 = await treeWorld();
    const table = { op: "createVariables", collection: "Kit", modes: ["Light", "Dark"], variables: [["color/page", "color", "#fafafa", "#09090b"], ["space/lg", "number", 24, 24], ["color/ink", "color", "#18181b", "#fafafa"]] };
    const spec2 = { name: "Two", box: { w: 300, h: 200 }, fills: [{ type: "solid", color: "#fafafa" }], layout: { display: "flex", gap: 24 }, children: [{ text: "Hi", font: { color: "#18181b" } }] };
    const r2: WriteResult = await w2.api.applyWrites([table, { op: "createTree", tree: spec2, bind: true }]);
    const two = w2.alive().find((n) => n.name === "Two");
    const made = (name: string): string | undefined => Object.values(w2.scene.variables).find((x) => x.name === name)?.id;
    check(`a create table of the same batch: its new variables (by their default mode, Light) are bound by name and resolve to what it made (${JSON.stringify(r2.applied[1] ?? r2.error)})`,
      r2.ok && same(r2.applied[1]?.bind, { bound: 3, instanced: 0, unbound: 1 }) && paintVar(two) === made("color/page") && (two?.boundVariables as Record<string, { id: string }> | undefined)?.itemSpacing?.id === made("space/lg") && paintVar(kids(two)[0]) === made("color/ink"));
    // the same seed-and-capture batch sent twice: the second finds the variables and the style made, and binds them as the
    // first did (by the same name), so the keyed result is unchanged
    const w3 = await treeWorld();
    const seedAndCapture = () => [
      { op: "createVariables", collection: "Kit", modes: ["Light"], variables: [["color/page", "color", "#fafafa"], ["space/lg", "number", 24]] },
      { op: "createStyles", styles: [{ name: "Body", kind: "text", set: { font: "Inter", weight: "Regular", size: 14 } }] },
      { op: "createTree", bind: true, tree: { name: "Seeded", key: "capture:seeded@300", box: { w: 300, h: 200 }, fills: [{ type: "solid", color: "#fafafa" }], layout: { display: "flex", gap: 24 }, children: [{ text: "Hi", font: { family: "Inter", weight: "Regular", size: 14 } }] } },
    ];
    const first: WriteResult = await w3.api.applyWrites(seedAndCapture());
    const second: WriteResult = await w3.api.applyWrites(seedAndCapture());
    check(`the first send binds what the batch makes (${JSON.stringify(first.applied[2] ?? first.error)})`, first.ok && first.applied[2]?.bind?.bound === 3);
    check(`the identical batch again: the keyed result is unchanged (${JSON.stringify(second.applied[2] ?? second.error)})`, second.ok && second.applied[2]?.unchanged === true && second.applied[2]?.bind?.bound === 3);
    // a text style the batch makes with paragraph spacing or an indent would add them to the text: never bound
    const w5 = await treeWorld();
    const para: WriteResult = await w5.api.applyWrites([
      { op: "createStyles", styles: [{ name: "Spaced", kind: "text", set: { font: "Inter", weight: "Regular", size: 14, paragraphSpacing: 32 } }, { name: "Indented", kind: "text", set: { font: "Inter", weight: "Regular", size: 15, paragraphIndent: 16 } }] },
      { op: "createTree", bind: true, tree: { name: "Para", box: { w: 300, h: 200 }, children: [{ text: "A", font: { family: "Inter", weight: "Regular", size: 14 } }, { text: "B", font: { family: "Inter", weight: "Regular", size: 15 } }] } },
    ]);
    const paraRoot = w5.alive().find((n) => n.name === "Para");
    check(`a text style the batch makes with paragraph spacing or an indent is not bound (${JSON.stringify(para.applied[1] ?? para.error)})`,
      para.ok && para.applied[1]?.bind?.bound === 0 && !kids(paraRoot)[0]?.textStyleId && !kids(paraRoot)[1]?.textStyleId);
    // a variable a source edit of the batch changes shows its new value: never bound to (nor what aliases it)
    const w6 = await treeWorld();
    const made6: WriteResult = await w6.api.applyWrites([{ op: "createVariables", collection: "Edit", modes: ["Light"], variables: [["space/test", "number", 8], ["space/alias", "number", { aliasOf: "space/test" }]] }]);
    // a text style whose size is bound to a variable: matched while no variable changes, not once the batch changes one
    const sizeVar = Object.values(w6.scene.variables).find((x) => x.name === "space/test")?.id ?? "";
    const boundStyle: FakeNode = { id: "S:bd,", name: "Body/Bound", key: "local-bd", type: "TEXT", fontName: { family: "Inter", style: "Regular" }, fontSize: 14, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PERCENT", value: 0 }, textCase: "ORIGINAL", textDecoration: "NONE", boundVariables: { fontSize: { type: "VARIABLE_ALIAS", id: sizeVar } } };
    w6.scene.localStyles.text.push(boundStyle);
    w6.scene.styles["S:bd,"] = boundStyle;
    const body14 = { text: "y", font: { family: "Inter", weight: "Regular", size: 14 } };
    const calm: WriteResult = await w6.api.applyWrites([{ op: "createTree", bind: true, tree: { name: "Calm", box: { w: 300, h: 200 }, children: [body14] } }]);
    const calmRoot = w6.alive().find((n) => n.name === "Calm");
    check(`…a text style bound to a variable is matched while the batch changes no variable (${JSON.stringify(calm.applied[0] ?? calm.error)})`, calm.ok && kids(calmRoot)[0]?.textStyleId === "S:bd,");
    const edited: WriteResult = await w6.api.applyWrites([
      { op: "setVariable", variable: "space/test", value: 16 },
      { op: "createTree", bind: true, tree: { name: "Edited", box: { w: 300, h: 200 }, layout: { display: "flex", gap: 8 }, children: [{ text: "x" }, body14] } },
    ]);
    const editedRoot = w6.alive().find((n) => n.name === "Edited");
    check(`a variable the batch's setVariable changes (8 → 16), and one aliasing it, are not bound to a gap of 8 (${JSON.stringify(edited.applied[1] ?? edited.error)})`,
      made6.ok && edited.ok && edited.applied[1]?.bind?.bound === 0 && (editedRoot?.boundVariables as Record<string, unknown> | undefined)?.itemSpacing === undefined);
    check("…nor a text style bound to a variable, while the batch changes one", !kids(editedRoot)[1]?.textStyleId);
    // names the resolver reads as a ref (a 40-hex key, an id): never bound to, on the send that makes them or after
    const w4 = await treeWorld();
    const pre: WriteResult = await w4.api.applyWrites([{ op: "createVariables", collection: "Base", modes: ["Light"], variables: [["color/base", "color", "#222222"]] }]);
    const baseId = Object.values(w4.scene.variables).find((x) => x.name === "color/base")?.id ?? "";
    const HEX40 = "ab".repeat(20);
    const oddBatch = () => [
      { op: "createVariables", collection: "Odd", modes: ["Light"], variables: [[HEX40, "color", "#123456"], [baseId, "color", "#333333"]] },
      { op: "createStyles", styles: [{ name: "S:odd", kind: "text", set: { font: "Inter", weight: "Regular", size: 13 } }] },
      { op: "createTree", bind: true, tree: { name: "Odd", key: "capture:odd@300", box: { w: 300, h: 200 }, fills: [{ type: "solid", color: "#123456" }], layout: { display: "flex" }, children: [
        { name: "Box", box: { w: 10, h: 10 }, fills: [{ type: "solid", color: "#333333" }] }, { text: "Hi", font: { family: "Inter", weight: "Regular", size: 13 } }] } },
    ];
    const odd1: WriteResult = await w4.api.applyWrites(oddBatch());
    const oddRoot = w4.alive().find((n) => n.name === "Odd");
    check(`a new variable named like a key or an id, a new text style named like an id: left raw on the send that makes them, the batch lands (${JSON.stringify(odd1.applied[2] ?? odd1.error)})`,
      pre.ok && baseId !== "" && odd1.ok && odd1.applied[2]?.bind?.bound === 0 && !paintVar(oddRoot) && !paintVar(kids(oddRoot)[0]) && !kids(oddRoot)[1]?.textStyleId);
    const odd2: WriteResult = await w4.api.applyWrites(oddBatch());
    check(`…and on the re-send, once they exist: still raw, unchanged (${JSON.stringify(odd2.applied[2] ?? odd2.error)})`, odd2.ok && odd2.applied[2]?.unchanged === true && odd2.applied[2]?.bind?.bound === 0);
    // ---- paint and effect styles (#237): the file's own, matched only when no variable is
    const w7 = await treeWorld();
    const solidPaint = (hex: string, opacity = 1): Record<string, unknown> => ({ type: "SOLID", color: { r: rgba(hex).r, g: rgba(hex).g, b: rgba(hex).b }, opacity, visible: true, blendMode: "NORMAL" });
    const addStyle = (st: FakeNode, kind: "paint" | "effect"): void => { w7.scene.localStyles[kind].push(st); w7.scene.styles[String(st.id)] = st; };
    addStyle({ id: "S:brand,", name: "Brand/Primary", key: "local-brand", type: "PAINT", paints: [solidPaint("#2563eb")] }, "paint");
    addStyle({ id: "S:twa,", name: "Twin/A", key: "local-twa", type: "PAINT", paints: [solidPaint("#16a34a")] }, "paint");
    addStyle({ id: "S:twb,", name: "Twin/B", key: "local-twb", type: "PAINT", paints: [solidPaint("#16a34a")] }, "paint");
    const HASH = "c".repeat(40);
    w7.scene.images[HASH] = { getSizeAsync: async () => ({ width: 20, height: 20 }), getBytesAsync: async () => new Uint8Array() };
    addStyle({ id: "S:photo,", name: "Photo", key: "local-photo", type: "PAINT", paints: [{ type: "IMAGE", imageHash: HASH, scaleMode: "FILL", visible: true }] }, "paint");
    addStyle({ id: "S:over,", name: "Brand over photo", key: "local-over", type: "PAINT", paints: [{ type: "IMAGE", imageHash: HASH, scaleMode: "FILL", visible: true }, solidPaint("#2563eb")] }, "paint");
    addStyle({ id: "S:hid,", name: "Hidden brand", key: "local-hid", type: "PAINT", paints: [{ ...solidPaint("#2563eb"), visible: false }] }, "paint");
    const SHADOW = { type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 0.1 }, offset: { x: 0, y: 2 }, radius: 8, spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: false };
    addStyle({ id: "S:e1,", name: "Elevation/1", key: "local-e1", type: "EFFECT", effects: [SHADOW] }, "effect");
    const styledSpec = () => ({
      name: "Styled", key: "capture:styled@400", box: { w: 400, h: 300 }, fills: [{ type: "solid", color: "#2563eb" }],
      layout: { display: "flex", flexDirection: "column", gap: 8 },
      children: [
        { name: "Card", box: { w: 200, h: 80 }, fills: [{ type: "solid", color: "#ffffff" }], effects: [{ type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 2 }, radius: 8 }] },
        { name: "Twin", box: { w: 20, h: 20 }, fills: [{ type: "solid", color: "#16a34a" }] },
        { name: "Picture", box: { w: 20, h: 20 }, fills: [{ type: "image", hash: HASH }] },
      ],
    });
    const impact7 = async (ops: ReadonlyArray<Record<string, unknown>>): Promise<WriteImpactReply | null> => {
      const posted = await w7.send({ type: "bridge", id: "imp7", cmd: "writeImpact", args: { ops } });
      const r = posted.find((m) => m.type === "bridge-result" && m.id === "imp7");
      return r && r.ok ? (r.result as WriteImpactReply) : null;
    };
    const dry7 = (await impact7([{ op: "createTree", tree: styledSpec(), bind: true }]))?.steps.find((s) => s.bind)?.bind;
    check(`the dry run lists each style bind: the root's fill to Brand/Primary, the card's shadow to Elevation/1; the equal pair is ambiguous (${JSON.stringify(dry7)})`,
      same(dry7?.styles, { count: 2, samples: [{ path: "tree", field: "styles.fill", style: "Brand/Primary" }, { path: "tree.children[0]", field: "styles.effect", style: "Elevation/1" }] }) &&
      dry7?.ambiguous?.samples.some((a) => a.field === "styles.fill" && same(a.candidates, ["Twin/A", "Twin/B"])) === true);
    const r7: WriteResult = await w7.api.applyWrites([{ op: "createTree", tree: styledSpec(), bind: true }]);
    const styled = w7.alive().find((n) => n.name === "Styled");
    const [card7, twin7, pic7] = kids(styled);
    check(`the write lands as one op, its reply carries the same list (${JSON.stringify(r7.applied[0] ?? r7.error)})`, r7.ok && r7.applied.length === 1 && same(r7.applied[0]?.bind?.styles, dry7?.styles));
    check("the root's fills are its paint style's (fillStyleId), the card's effects its effect style's (effectStyleId)",
      styled?.fillStyleId === "S:brand," && card7?.effectStyleId === "S:e1," && same(card7?.effects, [SHADOW]) && !card7?.fillStyleId);
    check("two equal paint styles: the twin stays raw", !twin7?.fillStyleId);
    check("an image paint is never matched to a style with an image (nor a style mixing one with the colour): the picture stays raw, and so do styles with a hidden paint", !pic7?.fillStyleId && styled?.fillStyleId === "S:brand,");
    const again7: WriteResult = await w7.api.applyWrites([{ op: "createTree", tree: styledSpec(), bind: true }]);
    check(`a re-send binds the same way: unchanged (${JSON.stringify(again7.applied[0] ?? again7.error)})`, again7.ok && again7.applied[0]?.unchanged === true);
    // a variable that equals the colour is bound instead of the paint style
    w7.scene.collections["VariableCollectionId:60:1"] = { id: "VariableCollectionId:60:1", name: "T", modes: [{ modeId: "60:0", name: "Light" }], defaultModeId: "60:0" };
    w7.scene.variables["VariableID:60:1"] = { ...fv("VariableID:60:1", "color/brand", "COLOR", rgba("#2563eb"), ["ALL_SCOPES"], "VariableCollectionId:60:1"), valuesByMode: { "60:0": rgba("#2563eb") } };
    const r8: WriteResult = await w7.api.applyWrites([{ op: "createTree", tree: { name: "Var wins", fills: [{ type: "solid", color: "#2563eb" }] }, bind: true }]);
    const vw = w7.alive().find((n) => n.name === "Var wins");
    check(`a variable equal to the colour wins over the paint style (${JSON.stringify(r8.applied[0] ?? r8.error)})`, r8.ok && paintVar(vw) === "VariableID:60:1" && !vw?.fillStyleId && r8.applied[0]?.bind?.styles === undefined);
    // a paint style the same batch makes is bound by name; a stroke too
    const w8 = await treeWorld();
    const r9: WriteResult = await w8.api.applyWrites([
      { op: "createStyles", styles: [{ name: "Line", kind: "paint", set: { paints: [{ type: "solid", color: "#e4e4e7" }] } }, { name: "Soft", kind: "effect", set: { effects: [{ type: "layer_blur", radius: 4 }] } }] },
      { op: "createTree", bind: true, tree: { name: "Made", strokes: { colors: ["#e4e4e7"], weight: 1 }, effects: [{ type: "layer_blur", radius: 4 }] } },
    ]);
    const made9 = w8.alive().find((n) => n.name === "Made");
    const lineId = w8.scene.localStyles.paint.find((x) => x.name === "Line")?.id;
    const softId = w8.scene.localStyles.effect.find((x) => x.name === "Soft")?.id;
    check(`styles a createStyles of the same batch makes: the strokes bind to its paint style, the blur to its effect style (${JSON.stringify(r9.applied[1] ?? r9.error)})`,
      r9.ok && lineId !== undefined && made9?.strokeStyleId === lineId && made9?.effectStyleId === softId && r9.applied[1]?.bind?.styles?.count === 2);
    // keyed re-sends change effects and style links in place (same ids), and a variant keeps its id
    const w9 = await treeWorld();
    const ps = (id: string, name: string, hex: string): FakeNode => ({ id, name, key: "k-" + id, type: "PAINT", paints: [solidPaint(hex)] });
    for (const st of [ps("S:pa,", "Paint/A", "#2563eb"), ps("S:pb,", "Paint/B", "#dc2626")]) { w9.scene.localStyles.paint.push(st); w9.scene.styles[String(st.id)] = st; }
    const keyed = (fill: string, blur: number, stroke?: string) => ({ op: "createTree", tree: { name: "K", key: "k:looks", fills: [{ type: "solid", color: "#ffffff" }], effects: [{ type: "layer_blur", radius: blur }],
      styles: { fill, ...(stroke ? { stroke } : {}) }, strokes: { colors: ["#000000"] }, children: [{ name: "Kid", effects: [{ type: "layer_blur", radius: blur }] }] } });
    const k1: WriteResult = await w9.api.applyWrites([keyed("Paint/A", 4)]);
    const kRoot = (): FakeNode | undefined => w9.alive().find((n) => n.name === "K");
    const id1 = kRoot()?.id;
    const k2: WriteResult = await w9.api.applyWrites([keyed("Paint/B", 8, "Paint/A")]);
    const blurOf = (n: FakeNode | undefined): unknown => (n?.effects as Array<{ radius?: number }> | undefined)?.[0]?.radius;
    check(`a keyed re-send with a new blur and new paint styles updates the root and its child in place (${JSON.stringify(k2.applied[0] ?? k2.error)})`,
      k1.ok && k2.ok && k2.applied[0]?.unchanged !== true && kRoot()?.id === id1 && blurOf(kRoot()) === 8 && blurOf(kids(kRoot())[0]) === 8 && kRoot()?.fillStyleId === "S:pb," && kRoot()?.strokeStyleId === "S:pa,");
    const k3: WriteResult = await w9.api.applyWrites([keyed("Paint/B", 8)]);
    check(`…a style link the spec drops: the raw paints are set again (out of the style) (${JSON.stringify(k3.applied[0] ?? k3.error)})`, k3.ok && kRoot()?.id === id1 && !kRoot()?.strokeStyleId && kRoot()?.fillStyleId === "S:pb,");
    w9.trap.add("clipsContent");
    const bad: WriteResult = await w9.api.applyWrites([keyed("Paint/A", 2, "Paint/B"), { op: "createTree", tree: { name: "Bad", clip: true } }]);
    w9.trap.clear();
    check(`…a batch that fails after the update puts it back (styles, blur) (${bad.error?.split("\n")[0]})`,
      !bad.ok && bad.applied.length === 0 && kRoot()?.fillStyleId === "S:pb," && !kRoot()?.strokeStyleId && blurOf(kRoot()) === 8);
    const setSpec = (blur: number) => ({ op: "createTree", tree: { type: "COMPONENT_SET", name: "Chip", variant: { box: { w: 40, h: 20 } }, columns: ["Size"], rows: [["sm", { effects: [{ type: "layer_blur", radius: blur }] }], ["md"]] } });
    const c1: WriteResult = await w9.api.applyWrites([setSpec(4)]);
    const sm = (): FakeNode | undefined => w9.alive().find((n) => n.name === "Size=sm");
    const smId = sm()?.id;
    const c2: WriteResult = await w9.api.applyWrites([setSpec(8)]);
    check(`a variant whose effect changes keeps its id (its instances keep their main) (${JSON.stringify(c2.applied[0] ?? c2.error)})`, c1.ok && c2.ok && sm()?.id === smId && blurOf(sm()) === 8);
    // a kept node's looks put back after a failure: its own values, a link it had, consent, and no needless relink
    const w10 = await treeWorld();
    for (const st of [ps("S:pa,", "Paint/A", "#2563eb"), ps("S:pb,", "Paint/B", "#dc2626")]) { w10.scene.localStyles.paint.push(st); w10.scene.styles[String(st.id)] = st; }
    const es = (id: string, name: string, radius: number): FakeNode => ({ id, name, key: "k-" + id, type: "EFFECT", effects: [{ type: "LAYER_BLUR", radius, visible: true }] });
    for (const st of [es("S:ea,", "Blur/A", 2), es("S:eb,", "Blur/B", 6)]) { w10.scene.localStyles.effect.push(st); w10.scene.styles[String(st.id)] = st; }
    const looks = (styles?: Record<string, string>, blur = 4, textEffect = "Blur/A") => ({ op: "createTree", tree: { name: "L", key: "k:rollback", fills: [{ type: "solid", color: "#ffffff" }],
      strokes: { colors: ["#000000"] }, effects: [{ type: "layer_blur", radius: blur }], ...(styles ? { styles } : {}), children: [{ text: "T", styles: { effect: textEffect } }] } });
    const fail10 = { op: "createTree", tree: { name: "Bad", clip: true } };
    const lRoot = (): FakeNode | undefined => w10.alive().find((n) => n.name === "L");
    const hexOf = (ps0: unknown): string => JSON.stringify((ps0 as Array<{ color?: unknown }> | undefined)?.map((p) => p.color));
    const l1: WriteResult = await w10.api.applyWrites([looks()]);
    const raw = { fills: hexOf(lRoot()?.fills), strokes: hexOf(lRoot()?.strokes) };
    w10.trap.add("clipsContent");
    const styleOnly: WriteResult = await w10.api.applyWrites([looks({ fill: "Paint/A", stroke: "Paint/B" }), fail10]);
    w10.trap.clear();
    check(`a style-only update, then the batch fails: the links are undone and the node's own fills, strokes and effects are back (${styleOnly.error?.split("\n")[0]})`,
      l1.ok && !styleOnly.ok && !lRoot()?.fillStyleId && !lRoot()?.strokeStyleId && hexOf(lRoot()?.fills) === raw.fills && hexOf(lRoot()?.strokes) === raw.strokes && blurOf(lRoot()) === 4);
    // Allow edits turned off while the links are being put back: it stops before the next change
    const node10 = lRoot();
    const linkFill = node10?.setFillStyleIdAsync as ((id: string) => Promise<void>) | undefined;
    if (node10 && linkFill) node10.setFillStyleIdAsync = async (id: string): Promise<void> => { await linkFill(id); if (id === "") await w10.allowEdits(false); };
    w10.trap.add("clipsContent");
    const stopped10: WriteResult = await w10.api.applyWrites([looks({ fill: "Paint/A", stroke: "Paint/B" }), fail10]);
    w10.trap.clear();
    await w10.allowEdits(true);
    if (node10 && linkFill) node10.setFillStyleIdAsync = linkFill;
    check(`…Allow edits turned off during that put-back: it stops there (the fills are not rewritten, the stroke style stays), and the error says so (${stopped10.error?.split("\n").slice(-1)[0]})`,
      !stopped10.ok && /'Allow edits' was turned off while the batch was being put back/.test(stopped10.error ?? "") && !lRoot()?.fillStyleId && hexOf(lRoot()?.fills) !== raw.fills && lRoot()?.strokeStyleId === "S:pb,");
    // back to a clean state, linked to Paint/A
    const l2: WriteResult = await w10.api.applyWrites([looks({ fill: "Paint/A" })]);
    await (lRoot()?.setFillStyleIdAsync as (id: string) => Promise<void>)(""); // the designer detaches the fill style by hand
    const l3: WriteResult = await w10.api.applyWrites([looks({ fill: "Paint/A" }, 8)]);
    check(`an effects-only re-send leaves a kept fill style as the file has it (detached by hand: not linked again) (${JSON.stringify(l3.applied[0] ?? l3.error)})`,
      l2.ok && l3.ok && !lRoot()?.fillStyleId && blurOf(lRoot()) === 8);
    const textId = kids(lRoot())[0]?.id;
    const l4: WriteResult = await w10.api.applyWrites([looks({ fill: "Paint/A" }, 8, "Blur/B")]);
    check(`a text whose effect style changes keeps its id (${JSON.stringify(l4.applied[0] ?? l4.error)})`,
      l4.ok && textId !== undefined && kids(lRoot())[0]?.id === textId && kids(lRoot())[0]?.effectStyleId === "S:eb,");
    // a frame's spread shadow (clip + fill) put back as it was when a keyed update of it fails
    const spreadSpec = (spread: number) => ({ op: "createTree", tree: { name: "Sp", key: "k:spread", clip: true, fills: [{ type: "solid", color: "#ffffff" }],
      effects: [{ type: "drop_shadow", color: "#00000033", offset: { x: 0, y: 2 }, radius: 4, spread }] } });
    const s1: WriteResult = await w10.api.applyWrites([spreadSpec(2)]);
    const spRoot = (): FakeNode | undefined => w10.alive().find((n) => n.name === "Sp");
    const spreadOf = (n: FakeNode | undefined): unknown => (n?.effects as Array<{ spread?: number }> | undefined)?.[0]?.spread;
    w10.trap.add("clipsContent");
    const s2: WriteResult = await w10.api.applyWrites([spreadSpec(6), { op: "createTree", tree: { name: "Bad2", clip: true } }]);
    w10.trap.clear();
    check(`a keyed update of a frame's spread, then the batch fails: the spread is put back, clipping and fill kept (${s2.error?.split("\n")[0]})`,
      s1.ok && spreadOf(spRoot()) === 2 && !s2.ok && spRoot()?.clipsContent === true && hexOf(spRoot()?.fills) !== "[]");
    // a text coloured run by run by hand, then linked to a paint style by a re-send of a batch that fails: its runs come back
    const w11 = await treeWorld({ rich: true });
    const pa11 = ps("S:pa,", "Paint/A", "#2563eb");
    w11.scene.localStyles.paint.push(pa11);
    w11.scene.styles["S:pa,"] = pa11;
    const textKeyed = (styles?: Record<string, string>) => ({ op: "createTree", tree: { name: "TK", key: "k:text-runs", children: [{ name: "Words", text: "Hello", font: { color: "#111111" }, ...(styles ? { styles } : {}) }] } });
    const t1: WriteResult = await w11.api.applyWrites([textKeyed()]);
    const words = (): FakeNode | undefined => w11.alive().find((n) => n.name === "Words");
    const setRange = words()?.setRangeFills as ((s: number, e: number, v: unknown) => void) | undefined;
    if (setRange) setRange(0, 2, [{ type: "SOLID", color: { r: 1, g: 0, b: 0 }, opacity: 1, visible: true, blendMode: "NORMAL" }]); // the designer colours "He" red
    const segs = (): string => JSON.stringify((words()?.getStyledTextSegments as ((f: string[]) => unknown[]) | undefined)?.(["fills"]));
    const before11 = segs();
    w11.trap.add("clipsContent");
    const t2: WriteResult = await w11.api.applyWrites([textKeyed({ fill: "Paint/A" }), { op: "createTree", tree: { name: "Bad", clip: true } }]);
    w11.trap.clear();
    check(`a text coloured run by run, linked to a paint style by a re-send that then fails: the runs' colours and no style come back (${t2.error?.split("\n")[0]})`,
      t1.ok && setRange !== undefined && words()?.fills === MIXED && !t2.ok && segs() === before11 && !words()?.fillStyleId);
    // without bind nothing binds (the op is as before)
    const r3: WriteResult = await w2.api.applyWrites([{ op: "createTree", tree: { ...spec2, name: "Three" } }]);
    check("without bind: nothing is bound, the reply as before (`unbound`, no `bind`)", r3.ok && r3.applied[0]?.bind === undefined && r3.applied[0]?.unbound === 4);
  } catch (e) {
    check(`the plugin half ran to the end (${e instanceof Error ? e.stack ?? e.message : String(e)})`, false);
  } finally {
    report();
  }
})();

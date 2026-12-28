// Binding a captured page to the file (#187): the pure binder (bridge/src/bind-values.ts), the component map read in the
// write direction (design-to-code/code-usage.ts figmaUsageOf / mapEntriesByCode), the op's wire check and dry run
// (commands.ts), and the plugin's real code on a fake file (figma-plugin/src/bind.ts through applyWrites and writeImpact).
//   bun test/write-bind.test.ts
import { check, report } from "./assert.ts";
import { treeWorld } from "./harness/writes.ts";
import type { FakeNode, FakeVariable } from "./fake-figma.ts";
import { bindCounts, bindSpec, canonicalHex, textStyleEntry, type BindEffectStyle, type BindTable, type BindVariable } from "../bridge/src/bind-values.ts";
import { checkTree } from "../bridge/src/tree-check.ts";
import { checkPatch } from "../bridge/src/patch-spec.ts";
import type { TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { writeOpError, writeOpPreview, type WriteImpactReply, type WriteOp, type WriteResult } from "../bridge/src/commands.ts";
import { componentRef, figmaUsageOf, mapEntriesByCode } from "../design-to-code/code-usage.ts";
import type { MapEntry } from "../design-to-code/types.ts";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const v = (ref: string, name: string, value: string | number, scopes: string[] = ["ALL_SCOPES"]): BindVariable => ({ ref, name, value, scopes });
const alias = (ref: string, name: string, to: string, scopes: string[] = ["ALL_SCOPES"]): BindVariable => ({ ref, name, aliasOf: to, scopes });
const table = (o: Partial<BindTable>): BindTable => ({ colors: [], numbers: [], textStyles: [], ...o });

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
  {
    const base = { family: "Inter", weight: "Regular", size: 16, lineHeight: { unit: "px" as const, value: 24 } };
    const body = table({ textStyles: [{ ref: "S9", name: "Body", family: "Inter", style: "Regular", size: 16, lineHeight: 24, letterSpacing: 0, textCase: "original", decoration: "none" }] });
    const bound = (font: NonNullable<TreeNodeSpec["runs"]>[number]["font"]): TreeNodeSpec | undefined => bindSpec({ children: [{ text: "a b", font: { ...base }, runs: [{ text: "a " }, { text: "b", ...(font ? { font } : {}) }] }] }, body).spec.children?.[0];
    const bold = bound({ weight: "Bold", size: 16 });
    check("a text with a bold run binds to its text style, the run keeping its weight and dropping what the style says", bold?.styles?.text === "S9" && same(bold.runs?.[1], { text: "b", font: { weight: "Bold" } }));
    check("…one with a run in another size, family, line height, spacing or case keeps its own font: over the style that run would lose it",
      [{ size: 28 }, { family: "Roboto Mono" }, { lineHeight: { unit: "px" as const, value: 42 } }, { letterSpacing: { unit: "px" as const, value: 1 } }, { case: "upper" as const }].every((f) => { const n = bound(f); return n?.styles === undefined && n?.font?.size === 16 && same(n.runs?.[1]?.font, f); }));
  }
  {
    const n = bindSpec({ children: [{ text: "a b", font: { family: "Inter", weight: "Regular", size: 16, letterSpacing: { unit: "px", value: 1.6 } }, runs: [{ text: "a b", paragraphIndent: 20 }] }] }, table({ textStyles: [st("S1", 1.6)] })).spec.children?.[0];
    check("a text with a first line's indent keeps its own font: the indent would take it out of the style", n?.styles === undefined && n?.font?.size === 16 && n.runs?.[0]?.paragraphIndent === 20);
  }
  {
    const n = bindSpec({ children: [{ text: "One two three", font: { family: "Inter", weight: "Regular", size: 16, letterSpacing: { unit: "px", value: 1.6 } }, runs: [{ text: "One" }, { text: " ", font: { letterSpacing: { unit: "px", value: 0.9 } } }, { text: "two ", font: { letterSpacing: { unit: "px", value: 1.6 }, color: "#ff0000" } }, { text: "three" }] }] }, table({ textStyles: [st("S1", 1.6)] })), t = n.spec.children?.[0];
    check(`a text one of whose spaces has a spacing of its own: its words get the style, that space keeps its spacing (${JSON.stringify(t?.runs)})`, t?.styles === undefined && t?.font?.size === 16 && n.outcome.bound >= 1 && same(t.runs, [{ text: "One", textStyle: t.runs?.[0]?.textStyle }, { text: " ", font: { letterSpacing: { unit: "px", value: 0.9 } } }, { text: "two ", font: { color: "#ff0000" }, textStyle: t.runs?.[0]?.textStyle }, { text: "three", textStyle: t.runs?.[0]?.textStyle }]) && typeof t.runs?.[0]?.textStyle === "string");
  }
  {
    // a full first line of one word, a character that does not show, a padded letter, a space as high as its line: only those are out of the style
    const ls = (value: number): NonNullable<TreeNodeSpec["runs"]>[number]["font"] => ({ letterSpacing: { unit: "px", value }, case: "upper" });
    const n = bindSpec({ children: [{ text: "Incomprehensible words\u2060 of it", font: { family: "Inter", weight: "Regular", size: 16, letterSpacing: { unit: "px", value: 1.6 }, case: "upper" }, runs: [{ text: "Incomprehensibl", font: ls(1.56) ?? {} }, { text: "e" }, { text: " ", font: { ...ls(1.6), lineHeight: { unit: "px", value: 26 } } }, { text: "word" }, { text: "s", font: ls(7.6) ?? {} }, { text: "\u2060", font: ls(6) ?? {} }, { text: " of it" }] }] }, table({ textStyles: [{ ...st("S1", 1.6), textCase: "upper" }] })), runs = n.spec.children?.[0]?.runs ?? [];
    check(`letters, a character that does not show or a space with only their spacing or height of their own leave the other words their style (${JSON.stringify(runs.map((r) => [r.text, r.textStyle !== undefined]))})`, runs.map((r) => (r.textStyle !== undefined ? 1 : 0)).join("") === "0101001" && runs[0]?.font?.letterSpacing?.value === 1.56);
    const all = bindSpec({ children: [{ text: "Total", font: { family: "Inter", weight: "Regular", size: 16, letterSpacing: { unit: "px", value: 1.6 } }, runs: [{ text: "Tot", font: { letterSpacing: { unit: "px", value: 2 } } }, { text: "al", font: { letterSpacing: { unit: "px", value: 3 } } }] }] }, table({ textStyles: [st("S1", 1.6)] })).spec.children?.[0];
    check("…and a text whose letters are all spaced otherwise keeps its own font", all?.styles === undefined && all?.runs?.every((r) => r.textStyle === undefined) === true);
  }
  check("two equal text styles: ambiguous, the text left with its own font", twoStyles.spec.children?.[0]?.styles === undefined && twoStyles.outcome.ambiguous.count === 1 && twoStyles.outcome.ambiguous.samples[0]?.field === "styles.text");
  const many: TreeNodeSpec = { name: "R", children: Array.from({ length: 9 }, () => ({ name: "F", fills: [{ type: "solid", color: "#ffffff" }] } satisfies TreeNodeSpec)) };
  const lots = bindSpec(many, table({ colors: [v("A", "white", "#ffffff"), v("B", "snow", "#ffffff")] }));
  check("the ambiguous list is capped (5 samples), its count is all of them", lots.outcome.ambiguous.count === 9 && lots.outcome.ambiguous.samples.length === 5);
}

// ---------------------------------------------------------------- paint styles (#237)
console.log("\npaint styles (bind-values.ts):");
{
  const ps = (ref: string, color: string) => ({ ref, name: ref, color });
  const frame = (o: Partial<TreeNodeSpec> = {}): TreeNodeSpec => ({ name: "F", fills: [{ type: "solid", color: "#3366FF" }], ...o });
  const styles = [ps("Brand/Accent", "#3366ff"), ps("Line/Subtle", "#e4e4e7"), ps("Glass", "#00000080")];
  const one = bindSpec(frame({ strokes: { colors: ["#e4e4e7"], weight: 1 } }), table({ paintStyles: styles }));
  check("a node's one paint no variable matches binds to the one paint style equal to it (styles.fill), its stroke colour too (styles.stroke)",
    same(one.spec.styles, { fill: "Brand/Accent", stroke: "Line/Subtle" }) && one.outcome.bound === 2 && !("tokens" in (one.spec.fills?.[0] ?? {})));
  const checked = checkTree(one.spec);
  check(`…the bound spec passes the check, names the styles, and counts neither paint as raw (${checked.problems.join("; ")})`,
    checked.problems.length === 0 && same(checked.summary.refs.paintStyles, ["Brand/Accent", "Line/Subtle"]) && checked.summary.unbound === checkTree(frame({ strokes: { colors: ["#e4e4e7"], weight: 1 } })).summary.unbound - 2);
  check("a variable that matches wins over a paint style", (bindSpec(frame(), table({ colors: [v("V", "bg", "#3366ff")], paintStyles: styles })).spec.fills?.[0] as { tokens?: { color: string } }).tokens?.color === "V"
    && bindSpec(frame(), table({ colors: [v("V", "bg", "#3366ff")], paintStyles: styles })).spec.styles === undefined);
  const tie = bindSpec(frame(), table({ colors: [v("A", "white", "#3366ff"), v("B", "snow", "#3366ff")], paintStyles: styles }));
  check("…and several variables that tie stay ambiguous: no paint style either", tie.spec.styles === undefined && tie.outcome.ambiguous.count === 1 && tie.outcome.ambiguous.samples[0]?.field === "fills[0]");
  const two = bindSpec(frame(), table({ paintStyles: [ps("A", "#3366ff"), ps("B", "#3366ff")] }));
  check("two equal paint styles: ambiguous (styles.fill), the paint left raw", two.spec.styles === undefined && two.outcome.ambiguous.count === 1 && two.outcome.ambiguous.samples[0]?.field === "styles.fill");
  check("several paints on a node, a paint with its own opacity, two stroke colours: no paint style",
    bindSpec(frame({ fills: [{ type: "solid", color: "#3366ff" }, { type: "solid", color: "#3366ff" }] }), table({ paintStyles: styles })).spec.styles === undefined
    && bindSpec(frame({ fills: [{ type: "solid", color: "#3366ff", opacity: 0.5 }] }), table({ paintStyles: styles })).spec.styles === undefined
    && bindSpec({ name: "F", strokes: { colors: ["#e4e4e7", "#e4e4e7"] } }, table({ paintStyles: styles })).spec.styles === undefined);
  check("a colour's alpha is compared too (#00000080 is the style whose paint has opacity 0.5)", bindSpec(frame({ fills: [{ type: "solid", color: "#00000080" }] }), table({ paintStyles: styles })).spec.styles?.fill === "Glass");
  const text = bindSpec({ name: "R", children: [{ text: "Hi", font: { color: "#3366ff" } }] }, table({ paintStyles: styles })).spec.children?.[0];
  check("a text's font colour binds to a paint style too", text?.styles?.fill === "Brand/Accent" && text.tokens === undefined);
  check("a paint style is refused on an instance (its paints are its component's)",
    checkTree({ name: "R", children: [{ component: "Button", styles: { fill: "Brand/Accent" } }] }).problems.some((p) => /`styles` is not on an INSTANCE/.test(p)));
  const pc = checkPatch({ styles: { fill: "Brand/Accent" }, fills: [{ type: "solid", color: "#3366ff" }] });
  check("a patch names a paint style; the paints under it are not counted as raw", pc.problems.length === 0 && same(pc.summary.refs.paintStyles, ["Brand/Accent"]) && pc.summary.unbound === 0);
  check("a node that already names a paint style is left as it is", bindSpec(frame({ styles: { fill: "Mine" } }), table({ paintStyles: styles })).spec.styles?.fill === "Mine");
}

// ---------------------------------------------------------------- effects and effect styles
console.log("\neffects and effect styles (tree-spec.ts, patch-spec.ts, bind-values.ts):");
{
  const shadow = { type: "drop_shadow" as const, color: "#0000001A", offset: { x: 0, y: 2 }, radius: 8 };
  const blur = { type: "background_blur" as const, radius: 12 };
  const es = (ref: string, effects: BindEffectStyle["effects"]): BindEffectStyle => ({ ref, name: ref, effects });
  const card = (o: Partial<TreeNodeSpec> = {}): TreeNodeSpec => ({ name: "Card", box: { w: 200, h: 100 }, effects: [shadow, blur], ...o });
  // the shape: a frame and a text take effects, the effect style row's own fields
  const ok = checkTree({ name: "R", effects: [shadow], children: [{ text: "Hi", effects: [{ type: "layer_blur", radius: 2 }] }, card({ effects: [{ ...shadow, tokens: { color: "shadow/color", radius: "shadow/blur" } }] })] });
  check(`a frame and a text take effects, a shadow's fields bound to variables through tokens (${ok.problems.join("; ")})`,
    ok.problems.length === 0 && same(ok.summary.refs.variables, ["shadow/color", "shadow/blur"]));
  check("…each effect bound to no variable is a raw value (one bound through tokens is not)", ok.summary.unbound === 1 + 1 + 1 /* the text's own font */ + 0);
  check("…an effect is refused on an instance and on an SVG node, and a bad one by its path",
    checkTree({ name: "R", children: [{ component: "Button", effects: [shadow] }] }).problems.some((p) => /`effects` is not on an INSTANCE/.test(p))
    && checkTree({ name: "R", children: [{ svg: "<svg xmlns='http://www.w3.org/2000/svg'/>", effects: [shadow] }] }).problems.some((p) => /`effects` is not on an SVG/.test(p))
    && checkTree({ name: "R", effects: [{ type: "noise" }] }).problems.some((p) => p.startsWith("tree.effects[0].type: 'noise' cannot be written yet"))
    && checkTree({ name: "R", effects: [{ ...shadow, blendMode: "MULTIPLY" }] }).problems.some((p) => /tree\.effects\[0\]\.blendMode: a read field a write cannot set yet/.test(p)));
  const styled = checkTree(card({ styles: { effect: "Shadow/Card" } }));
  check("styles.effect names an effect style: listed, and the effects under it are not raw", styled.problems.length === 0 && same(styled.summary.refs.effectStyles, ["Shadow/Card"]) && styled.summary.unbound === 0);
  check("…the dry run names the effect styles it will check", /effect styles 'Shadow\/Card'/.test(writeOpPreview({ op: "createTree", tree: card({ styles: { effect: "Shadow/Card" } }) }, 0).change ?? ""));
  // spread: a warning, never a refusal (whether Figma refuses it is a live question)
  const spread = (o: Partial<TreeNodeSpec>) => checkTree({ name: "R", children: [{ name: "F", box: { w: 10, h: 10 }, effects: [{ ...shadow, spread: 4 }], ...o }] });
  const bare = spread({});
  check(`a spread on a frame without clip or fill: accepted, with a warning (${bare.summary.warnings.join("; ")})`,
    bare.problems.length === 0 && bare.summary.warnings.some((w) => /tree\.children\[0\]: `effects\[0\]\.spread` may not show: .*clips its content.*\(it has neither\)/.test(w)));
  check("…clip and a fill (raw, a variable or a paint style): no warning",
    spread({ clip: true, fills: [{ type: "solid", color: "#ffffff" }] }).summary.warnings.length === 0 && spread({ clip: true, styles: { fill: "Surface" } }).summary.warnings.length === 0
    && spread({ clip: true, tokens: { fills: "color/bg" } }).summary.warnings.length === 0);
  check("…clip alone, or a fill alone: still a warning", spread({ clip: true }).summary.warnings.some((w) => /\(it has no visible fill\)/.test(w)) && spread({ fills: [{ type: "solid", color: "#ffffff" }] }).summary.warnings.some((w) => /\(it has no `clip: true`\)/.test(w)));
  check("…a clipped frame whose only fill is transparent (opacity 0, or alpha 0) has no visible fill: a warning",
    spread({ clip: true, fills: [{ type: "solid", color: "#ffffff", opacity: 0 }] }).summary.warnings.some((w) => /\(it has no visible fill\)/.test(w))
    && spread({ clip: true, fills: [{ type: "solid", color: "#ffffff00" }] }).summary.warnings.some((w) => /\(it has no visible fill\)/.test(w))
    && spread({ clip: true, fills: [{ type: "solid", color: "#ffffff00" }, { type: "solid", color: "#000000" }] }).summary.warnings.length === 0);
  // the writer keeps a bound paint's alpha as its opacity, so a transparent one bound to a variable is no visible fill
  // either; `tokens.fills` repeating that binding beside the `fills` list changes nothing
  const clearBound = { type: "solid" as const, color: "#fff0", tokens: { color: "color/bg" } };
  const clearOnes = [spread({ clip: true, fills: [clearBound] }), spread({ clip: true, fills: [clearBound], tokens: { fills: "color/bg" } }),
    spread({ clip: true, fills: [{ type: "solid", color: "#ffffff", opacity: 0, tokens: { color: "color/bg" } }], tokens: { fills: ["color/bg"] } })];
  check(`…a transparent fill bound to a variable (alpha 0 or opacity 0), with or without \`tokens.fills\` repeating it: a warning (${clearOnes.map((r) => r.problems.concat(r.summary.warnings).join(" / ")).join(" | ")})`,
    clearOnes.every((r) => r.problems.length === 0 && r.summary.warnings.some((w) => /\(it has no visible fill\)/.test(w)))
    && spread({ clip: true, fills: [{ type: "solid", color: "#ffffff", tokens: { color: "color/bg" } }], tokens: { fills: "color/bg" } }).summary.warnings.length === 0);
  const boundSpread = (o: Partial<TreeNodeSpec>) => checkTree({ name: "R", children: [{ name: "F", box: { w: 10, h: 10 }, effects: [{ ...shadow, tokens: { spread: "shadow/spread" } }], ...o }] });
  check("…a spread bound to a variable (tokens.spread, no raw spread) may be nonzero: warned the same, and not with clip and a fill",
    boundSpread({}).problems.length === 0 && boundSpread({}).summary.warnings.some((w) => /`effects\[0\]\.spread` may not show/.test(w))
    && boundSpread({ clip: true, fills: [{ type: "solid", color: "#ffffff" }] }).summary.warnings.length === 0);
  const textSpread = checkTree({ name: "R", children: [{ text: "Hi", effects: [{ ...shadow, spread: 2 }] }] });
  check("…a spread on a text: accepted, with a warning", textSpread.problems.length === 0 && textSpread.summary.warnings.some((w) => /not on a text/.test(w)));
  // a patch sets effects and an effect style
  const pc = checkPatch({ effects: [shadow, { ...blur, tokens: { radius: "blur/md" } }], styles: { effect: "Shadow/Card" } });
  check("a patch sets effects and an effect style; the effects under the style are not raw", pc.problems.length === 0 && same(pc.summary.refs.effectStyles, ["Shadow/Card"]) && same(pc.summary.refs.variables, ["blur/md"]) && pc.summary.unbound === 0 && same(pc.summary.fields, ["effects", "styles"]));
  check("…a raw effect in a patch is counted, `[]` is accepted, and a bad one refused by path",
    checkPatch({ effects: [shadow] }).summary.unbound === 1 && checkPatch({ effects: [] }).problems.length === 0 && checkPatch({ effects: [{ type: "drop_shadow", radius: 1 }] }).problems.some((p) => p === "set.effects[0] is missing color"));

  // binding
  const styles = [es("Shadow/Card", [{ ...shadow, color: "#0000001a", spread: 0 }, blur]), es("Shadow/Pop", [{ ...shadow, radius: 16 }]), es("Blur/Glass", [blur])];
  const one = bindSpec(card(), table({ effectStyles: styles }));
  check("a node's effects bind as a whole to the one effect style with the same effects (styles.effect); a spread left out is 0, the hex compared as the read writes it",
    one.spec.styles?.effect === "Shadow/Card" && one.outcome.bound === 2 && same(one.outcome.styles, { count: 1, samples: [{ path: "tree", field: "styles.effect", style: "Shadow/Card" }] }));
  const oneChecked = checkTree(one.spec);
  check(`…the bound spec passes the check, names the style, and counts no effect as raw (${oneChecked.problems.join("; ")})`,
    oneChecked.problems.length === 0 && same(oneChecked.summary.refs.effectStyles, ["Shadow/Card"]) && oneChecked.summary.unbound === checkTree(card()).summary.unbound - 2);
  check("…bindCounts carries the style binds (`styles`), and leaves it out when there are none",
    same(bindCounts(one.outcome, 0, 0).styles, one.outcome.styles) && bindCounts(bindSpec(card(), table({})).outcome, 0, 2).styles === undefined);
  const two = bindSpec(card({ effects: [blur] }), table({ effectStyles: [...styles, es("Blur/Frost", [blur])] }));
  check("two equal effect styles: ambiguous (styles.effect), the effects left raw",
    two.spec.styles === undefined && two.outcome.bound === 0 && two.outcome.ambiguous.count === 1 && same(two.outcome.ambiguous.samples[0], { path: "tree", field: "styles.effect", value: "background_blur 12", candidates: ["Blur/Glass", "Blur/Frost"] }));
  check("…the order, a type, a colour, an offset, a radius, a spread or showing behind the node that differ: no match",
    [[blur, shadow], [{ ...shadow, type: "inner_shadow" as const }, blur], [{ ...shadow, color: "#0000001b" }, blur], [{ ...shadow, offset: { x: 1, y: 2 } }, blur], [{ ...shadow, radius: 8.5 }, blur], [{ ...shadow, spread: 1 }, blur], [{ ...shadow, behindNode: true as const }, blur], [shadow]]
      .every((fx) => bindSpec(card({ effects: fx }), table({ effectStyles: styles })).spec.styles === undefined));
  check("…a number within 0.01 still matches", bindSpec(card({ effects: [{ ...shadow, radius: 8.004 }, blur] }), table({ effectStyles: styles })).spec.styles?.effect === "Shadow/Card");
  check("a node whose effects name a variable is left as written (its own binding), as is one that names its effect style",
    bindSpec(card({ effects: [{ ...shadow, tokens: { color: "shadow/color" } }, blur] }), table({ effectStyles: styles })).spec.styles === undefined
    && bindSpec(card({ styles: { effect: "Mine" } }), table({ effectStyles: styles })).spec.styles?.effect === "Mine");
  const txt = bindSpec({ name: "R", children: [{ text: "Hi", effects: [blur] }] }, table({ effectStyles: styles })).spec.children?.[0];
  check("a text's effects bind too", txt?.styles?.effect === "Blur/Glass");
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

  // slots (#238): the component the code puts in a slot, through the map, as the instance-swap property's value
  const STAR = "b2".repeat(20);
  const slotIdx = mapEntriesByCode({
    components: {
      k1: button,
      s1: { figma: { name: "Icon/Star", key: STAR }, code: { module: "@/icons", export: "IconStar" } },
      s2: { figma: { name: "Icon/Plus", id: "3:4" }, code: { module: "@/icons", export: "IconPlus" } },
      c1: { figma: { name: "Card" }, code: { module: "@/ui/card", export: "Card" } },
      c2: { figma: { name: "Card (old)" }, code: { module: "@/legacy/card", export: "Card" } },
    },
  });
  const fill = (given: Record<string, string>) => ({ given, index: slotIdx });
  const byEl = figmaUsageOf(button, { variant: "primary" }, "Save", undefined, fill({ icon: "IconStar" }));
  check("a slot the element fills with a component the map names: the swap property is set to that component's reference, nothing warned",
    byEl.props.Icon === STAR && !byEl.warnings.some((w) => w.prop === "Icon"));
  check("…by module#export too, and an entry with no key by its id", figmaUsageOf(button, {}, "", undefined, fill({ icon: "@/icons#IconPlus" })).props.Icon === "3:4");
  check("…a string the walker gives as a slot (data-props) fills it; the same string as a plain code prop (a React prop) does not",
    figmaUsageOf(button, {}, "", undefined, fill({ icon: "IconStar" })).props.Icon === STAR && figmaUsageOf(button, { icon: "IconStar" }, "", undefined, fill({})).props.Icon === undefined);
  const viaProp: MapEntry = { ...button, props: { Icon: { kind: "instance", codeProp: "leading", slot: "icon" } } };
  check("…a slot with a codeProp is read from that code prop", figmaUsageOf(viaProp, {}, "", undefined, fill({ leading: "IconStar" })).props.Icon === STAR && figmaUsageOf(viaProp, {}, "", undefined, fill({ icon: "IconStar" })).props.Icon === undefined);
  const kidSlot: MapEntry = { ...button, props: { Icon: { kind: "instance", codeProp: "children" } } };
  check("…a `children` string is the element's text, never a component's name; a component element in children is",
    figmaUsageOf(kidSlot, { children: "IconStar" }, "IconStar", undefined, fill({})).props.Icon === undefined && figmaUsageOf(kidSlot, {}, "", undefined, fill({ children: "IconStar" })).props.Icon === STAR);
  const empty = figmaUsageOf(button, {}, "", undefined, fill({}));
  check("the code puts nothing in the slot: left as it is (not written), warned", empty.props.Icon === undefined && empty.warnings.some((w) => w.code === "slot-not-written" && w.prop === "Icon" && /left as it is/.test(w.message)));
  const unnamed = figmaUsageOf(button, {}, "", undefined, fill({ icon: "Spinner" }));
  check("a component the map does not name: not written, warned with its name", unnamed.props.Icon === undefined && unnamed.warnings.some((w) => w.code === "slot-not-written" && w.message.includes("Spinner")));
  const twoCards = figmaUsageOf(button, {}, "", undefined, fill({ icon: "Card" }));
  check("a name two entries have: not written, warned", twoCards.props.Icon === undefined && twoCards.warnings.some((w) => w.code === "slot-not-written" && /2 map entries/.test(w.message)));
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
    // paint styles (#237): only a style of one visible SOLID paint is a candidate
    const w7 = await treeWorld();
    const solidPaint = (hex: string, more: Record<string, unknown> = {}) => ({ type: "SOLID", color: { r: rgba(hex).r, g: rgba(hex).g, b: rgba(hex).b }, ...more });
    const paintStyle = (id: string, name: string, paints: unknown[]): FakeNode => {
      const st: FakeNode = { id, name, key: "key-" + id, type: "PAINT", paints, remote: false };
      w7.scene.localStyles.paint.push(st);
      w7.scene.styles[id] = st;
      return st;
    };
    paintStyle("S:acc,", "Brand/Accent", [solidPaint("#3366ff")]);
    paintStyle("S:line,", "Line/Subtle", [solidPaint("#e4e4e7")]);
    paintStyle("S:img,", "Brand/Photo", [{ type: "IMAGE", imageHash: "h".repeat(40), scaleMode: "FILL" }]);
    paintStyle("S:two,", "Brand/Two", [solidPaint("#ff0000"), solidPaint("#ff0000")]);
    paintStyle("S:hid,", "Brand/Hidden", [solidPaint("#00ff00", { visible: false })]);
    paintStyle("S:mul,", "Brand/Multiply", [solidPaint("#0000ff", { blendMode: "MULTIPLY" })]);
    const styled = () => ({
      name: "Styled", key: "capture:styled@300", box: { w: 300, h: 200 }, fills: [{ type: "solid", color: "#3366ff" }], strokes: { colors: ["#e4e4e7"], weight: 1 },
      children: [
        { name: "Red", box: { w: 10, h: 10 }, fills: [{ type: "solid", color: "#ff0000" }] },
        { name: "Green", box: { w: 10, h: 10 }, fills: [{ type: "solid", color: "#00ff00" }] },
        { name: "Blue", box: { w: 10, h: 10 }, fills: [{ type: "solid", color: "#0000ff" }] },
      ],
    });
    const sop = { op: "createTree", tree: styled(), bind: true };
    const sdry = await (async () => {
      const posted = await w7.send({ type: "bridge", id: "imp7", cmd: "writeImpact", args: { ops: [sop] } });
      const m = posted.find((x) => x.type === "bridge-result" && x.id === "imp7");
      return m && m.ok ? (m.result as WriteImpactReply).steps.find((s) => s.index === 0 && s.bind) : undefined;
    })();
    const paintBinds = { count: 2, samples: [{ path: "tree", field: "styles.fill", style: "Brand/Accent" }, { path: "tree", field: "styles.stroke", style: "Line/Subtle" }] };
    check(`the dry run counts the paint styles it would bind, and lists each in \`styles\` (${JSON.stringify(sdry?.bind)})`, same(sdry?.bind, { bound: 2, instanced: 0, unbound: 4, styles: paintBinds }));
    const sr: WriteResult = await w7.api.applyWrites([sop]);
    const sroot = w7.alive().find((n) => n.name === "Styled");
    check(`a frame's paint and stroke colour that no variable matches take the one equal paint style (${JSON.stringify(sr.applied[0] ?? sr.error)})`,
      sr.ok && sr.applied[0]?.bind?.bound === 2 && sroot?.fillStyleId === "S:acc," && sroot?.strokeStyleId === "S:line,");
    check(`…the reply lists the same style binds as the dry run (${JSON.stringify(sr.applied[0]?.bind?.styles)})`, same(sr.applied[0]?.bind, sdry?.bind));
    check("a style with an image paint, two paints, a hidden paint or another blend mode is never a candidate", kids(sroot).every((k) => !k.fillStyleId));
    const sagain: WriteResult = await w7.api.applyWrites([{ op: "createTree", tree: styled(), bind: true }]);
    check(`a re-send binds the same way: unchanged (${JSON.stringify(sagain.applied[0] ?? sagain.error)})`, sagain.ok && sagain.applied[0]?.unchanged === true);
    // a keyed re-send that changes or drops a node's paint style updates the node in place
    const keyed = (styles?: Record<string, string>) => ({ op: "createTree", tree: { name: "Keyed", key: "k:paint", box: { w: 100, h: 100 }, fills: [{ type: "solid", color: "#000000" }], ...(styles ? { styles } : {}) } });
    const k1: WriteResult = await w7.api.applyWrites([keyed({ fill: "Brand/Accent" })]);
    const kn = w7.alive().find((n) => n.name === "Keyed");
    const k2: WriteResult = await w7.api.applyWrites([keyed({ fill: "Line/Subtle" })]);
    const restyled = kn?.fillStyleId;
    const k3: WriteResult = await w7.api.applyWrites([keyed()]);
    check(`a keyed re-send moves the node to another paint style, then drops it (raw paints back) in place (${JSON.stringify([k1.error, k2.applied[0], k3.applied[0]])})`,
      k1.ok && k2.ok && k3.ok && restyled === "S:line," && kn?.fillStyleId === "" && w7.alive().filter((n) => n.name === "Keyed").length === 1 && same(k2.applied[0]?.changed?.[0]?.fields, ["fills", "styles"]));
    check(`…and the re-send that drops the style says so: \`styles\` among the changed fields (${JSON.stringify(k3.applied[0]?.changed)})`,
      same(k3.applied[0]?.changed?.[0]?.fields, ["fills", "styles"]));
    // the same for a stroke's paint style
    const keyedStroke = (styles?: Record<string, string>) => ({ op: "createTree", tree: { name: "KeyedStroke", key: "k:stroke", box: { w: 100, h: 100 }, fills: [], strokes: { colors: ["#000000"], weight: 1 }, ...(styles ? { styles } : {}) } });
    const s1: WriteResult = await w7.api.applyWrites([keyedStroke({ stroke: "Brand/Accent" })]);
    const skn = w7.alive().find((n) => n.name === "KeyedStroke");
    const styledStroke = skn?.strokeStyleId;
    const s2: WriteResult = await w7.api.applyWrites([keyedStroke()]);
    check(`a keyed re-send that drops a stroke's paint style takes it off in place and reports \`styles\` (${JSON.stringify([s1.error, s2.applied[0] ?? s2.error])})`,
      s1.ok && s2.ok && styledStroke === "S:acc," && skn?.strokeStyleId === "" && w7.alive().filter((n) => n.name === "KeyedStroke").length === 1
      && same(s2.applied[0]?.changed?.[0]?.fields, ["strokes", "styles"]));
    // a patch sets a paint style; a wrong kind of style is refused by name
    const target = kids(sroot)[0];
    const pr: WriteResult = await w7.api.applyWrites([{ op: "patch", nodeId: String(target?.id), set: { styles: { stroke: "Line/Subtle" } } }]);
    check(`a patch sets a paint style on a node's strokes (${JSON.stringify(pr.applied[0] ?? pr.error)})`, pr.ok && target?.strokeStyleId === "S:line,");
    // put back: a paint style the patch attached over paints equal to it comes off again when a later op fails
    const blue = kids(sroot)[2];
    await w7.api.applyWrites([{ op: "patch", nodeId: String(blue?.id), set: { fills: [{ type: "solid", color: "#3366ff" }] } }]);
    w7.trap.add("cornerRadius");
    const failed: WriteResult = await w7.api.applyWrites([
      { op: "patch", nodeId: String(blue?.id), set: { styles: { fill: "Brand/Accent" } } },
      { op: "patch", nodeId: String(target?.id), set: { radius: 4 } },
    ]);
    w7.trap.clear();
    check(`a failed batch takes off a paint style its patch attached over equal paints (${JSON.stringify(failed.error)})`, !failed.ok && blue?.fillStyleId === "");
    const wrong: WriteResult = await w7.api.applyWrites([{ op: "patch", nodeId: String(target?.id), set: { styles: { fill: "S:h1-missing" } } }]);
    check(`…a paint style the file lacks is refused before anything is set (${JSON.stringify(wrong.error)})`, !wrong.ok && /paint style/.test(JSON.stringify(wrong)));
    // ---- effects and effect styles
    const w8 = await treeWorld();
    const fxShadow = (radius: number, more: Record<string, unknown> = {}) => ({ type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 0x1a / 255 }, offset: { x: 0, y: 2 }, radius, spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: false, ...more });
    const fxBlur = (type: string, radius: number, more: Record<string, unknown> = {}) => ({ type, blurType: "NORMAL", radius, visible: true, ...more });
    const effectStyle = (id: string, name: string, effects: unknown[]): FakeNode => {
      const st: FakeNode = { id, name, key: "key-" + id, type: "EFFECT", effects, remote: false };
      w8.scene.localStyles.effect.push(st);
      w8.scene.styles[id] = st;
      return st;
    };
    const seeded: WriteResult = await w8.api.applyWrites([{ op: "createVariables", collection: "FX", modes: ["Light"], variables: [["shadow/color", "color", "#00000033"], ["shadow/blur", "number", 6]] }]);
    const fxVar = (name: string): string => Object.values(w8.scene.variables).find((x) => x.name === name)?.id ?? "";
    effectStyle("S:card,", "Shadow/Card", [fxShadow(8), fxBlur("BACKGROUND_BLUR", 12)]);
    effectStyle("S:pop,", "Shadow/Pop", [fxShadow(16)]);
    effectStyle("S:hid,", "Shadow/Hidden", [fxShadow(4, { visible: false })]);
    effectStyle("S:bnd,", "Shadow/Bound", [fxShadow(5, { boundVariables: { color: { type: "VARIABLE_ALIAS", id: fxVar("shadow/color") } } })]);
    effectStyle("S:mul,", "Shadow/Multiply", [fxShadow(6, { blendMode: "MULTIPLY" })]);
    effectStyle("S:prg,", "Blur/Progressive", [fxBlur("LAYER_BLUR", 3, { blurType: "PROGRESSIVE" })]);
    effectStyle("S:am1,", "Blur/One", [fxBlur("LAYER_BLUR", 7)]);
    effectStyle("S:am2,", "Blur/Two", [fxBlur("LAYER_BLUR", 7)]);
    const accent: FakeNode = { id: "S:acc8,", name: "Brand/Accent", key: "key-acc8", type: "PAINT", paints: [{ type: "SOLID", color: { r: 0.2, g: 0.4, b: 1 } }], remote: false };
    w8.scene.localStyles.paint.push(accent);
    w8.scene.styles["S:acc8,"] = accent;
    const shadow = { type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 2 }, radius: 8 };
    const sh = (radius: number) => ({ ...shadow, radius });
    const glass = { type: "background_blur", radius: 12 };
    // a node's effects round trip, with no bind: raw, a blur on a text, a shadow bound to variables
    const plain: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "Raw", box: { w: 300, h: 200 }, effects: [shadow, glass], children: [
      { text: "Hi", effects: [{ type: "layer_blur", radius: 2 }] },
      { name: "Tok", box: { w: 10, h: 10 }, effects: [{ ...shadow, behindNode: true, tokens: { color: "shadow/color", radius: "shadow/blur" } }] },
    ] } }]);
    const raw = w8.alive().find((n) => n.name === "Raw");
    const [rawText, rawTok] = kids(raw);
    check(`a node's effects are written as Figma's (a shadow's colour, offset, radius, spread 0, a plain blur), no style linked (${JSON.stringify(plain.applied[0] ?? plain.error)})`,
      seeded.ok && plain.ok && same(raw?.effects, [fxShadow(8), fxBlur("BACKGROUND_BLUR", 12)]) && raw?.effectStyleId === "" && same(rawText?.effects, [fxBlur("LAYER_BLUR", 2)]));
    check("…a shadow's tokens bind its fields to the variables (and showShadowBehindNode follows behindNode)",
      same((rawTok?.effects as Array<Record<string, unknown>> | undefined)?.[0]?.boundVariables, { color: { type: "VARIABLE_ALIAS", id: fxVar("shadow/color") }, radius: { type: "VARIABLE_ALIAS", id: fxVar("shadow/blur") } })
      && (rawTok?.effects as Array<Record<string, unknown>> | undefined)?.[0]?.showShadowBehindNode === true);
    check("…the reply counts each effect bound to no variable as raw (the root's two, the text's one, beside its font)", plain.applied[0]?.unbound === 4);
    // bind: true — the one equal effect style; several equal: ambiguous; a style that cannot be compared exactly: never
    const fxTree = () => ({ name: "Fx", key: "fx:bind", box: { w: 300, h: 200 }, effects: [shadow, glass], children: [
      { name: "Hid", box: { w: 10, h: 10 }, effects: [sh(4)] },
      { name: "Bnd", box: { w: 10, h: 10 }, effects: [sh(5)] },
      { name: "Mul", box: { w: 10, h: 10 }, effects: [sh(6)] },
      { name: "Prg", box: { w: 10, h: 10 }, effects: [{ type: "layer_blur", radius: 3 }] },
      { name: "Amb", box: { w: 10, h: 10 }, effects: [{ type: "layer_blur", radius: 7 }] },
    ] });
    const fxOp = { op: "createTree", tree: fxTree(), bind: true };
    const fxDry = await (async () => {
      const posted = await w8.send({ type: "bridge", id: "imp8", cmd: "writeImpact", args: { ops: [fxOp] } });
      const m = posted.find((x) => x.type === "bridge-result" && x.id === "imp8");
      return m && m.ok ? (m.result as WriteImpactReply).steps.find((s) => s.index === 0 && s.bind) : undefined;
    })();
    const fxWant = { bound: 2, instanced: 0, unbound: 5, ambiguous: { count: 1, samples: [{ path: "tree.children[4]", field: "styles.effect", value: "layer_blur 7", candidates: ["Blur/One", "Blur/Two"] }] },
      styles: { count: 1, samples: [{ path: "tree", field: "styles.effect", style: "Shadow/Card" }] } };
    check(`the dry run counts the effect style it would bind, lists it in \`styles\`, and the two equal ones as ambiguous (${JSON.stringify(fxDry?.bind)})`, same(fxDry?.bind, fxWant));
    const fxr: WriteResult = await w8.api.applyWrites([fxOp]);
    const fxRoot = w8.alive().find((n) => n.name === "Fx");
    check(`the write binds the same: the reply's \`bind\` equals the dry run's, the root linked to the one equal effect style (${JSON.stringify(fxr.applied[0] ?? fxr.error)})`,
      fxr.ok && same(fxr.applied[0]?.bind, fxWant) && fxRoot?.effectStyleId === "S:card,");
    check("a style with a hidden effect, an effect bound to a variable, another blend mode or a progressive blur is never a candidate; two equal styles leave it raw",
      kids(fxRoot).length === 5 && kids(fxRoot).every((k) => k.effectStyleId === "") && same(kids(fxRoot)[4]?.effects, [fxBlur("LAYER_BLUR", 7)]));
    const fxAgain: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: fxTree(), bind: true }]);
    check(`a re-send binds the same way: unchanged (${JSON.stringify(fxAgain.applied[0] ?? fxAgain.error)})`, fxAgain.ok && fxAgain.applied[0]?.unchanged === true && same(fxAgain.applied[0]?.bind, fxWant));
    // an effect style colour authored in another colour space (sourceColor, Display P3) is projected into the document's profile:
    // never a candidate — neither a match on its own, nor a second match that would make a unique one ambiguous
    const p3 = { space: "DISPLAY_P3", r: 0, g: 0, b: 0 };
    effectStyle("S:p3a,", "Shadow/P3", [fxShadow(9, { color: { r: 0, g: 0, b: 0, a: 0x1a / 255, sourceColor: p3 } })]);
    effectStyle("S:p3b,", "Shadow/Card P3", [fxShadow(8, { color: { r: 0, g: 0, b: 0, a: 0x1a / 255, sourceColor: p3 } }), fxBlur("BACKGROUND_BLUR", 12)]);
    effectStyle("S:srgb,", "Shadow/sRGB", [fxShadow(10, { color: { r: 0, g: 0, b: 0, a: 0x1a / 255, sourceColor: { space: "SRGB", r: 0, g: 0, b: 0 } } })]);
    const spaces: WriteResult = await w8.api.applyWrites([{ op: "createTree", bind: true, tree: { name: "Spaces", box: { w: 300, h: 200 }, children: [
      { name: "OnlyP3", box: { w: 10, h: 10 }, effects: [sh(9)] },
      { name: "CardToo", box: { w: 10, h: 10 }, effects: [shadow, glass] },
      { name: "Srgb", box: { w: 10, h: 10 }, effects: [sh(10)] },
    ] } }]);
    const [onlyP3, cardToo, srgb] = kids(w8.alive().find((n) => n.name === "Spaces"));
    check(`an effect style whose shadow colour is authored in Display P3 is never bound, even when its projection equals the hex (${JSON.stringify(spaces.applied[0] ?? spaces.error)})`,
      spaces.ok && onlyP3?.effectStyleId === "" && spaces.applied[0]?.bind?.ambiguous === undefined);
    check("…nor does it make a unique match ambiguous: the sRGB style still binds; a colour authored in sRGB with the same channels is a candidate",
      cardToo?.effectStyleId === "S:card," && srgb?.effectStyleId === "S:srgb," && spaces.applied[0]?.bind?.styles?.count === 2);
    const p3Paint: FakeNode = { id: "S:p3p,", name: "Brand/P3", key: "key-p3p", type: "PAINT", paints: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, sourceColor: { space: "DISPLAY_P3", r: 1, g: 0, b: 0 } } }], remote: false };
    w8.scene.localStyles.paint.push(p3Paint);
    w8.scene.styles["S:p3p,"] = p3Paint;
    const p3Fill: WriteResult = await w8.api.applyWrites([{ op: "createTree", bind: true, tree: { name: "P3Fill", box: { w: 10, h: 10 }, fills: [{ type: "solid", color: "#ff0000" }] } }]);
    check(`…not so a paint style: one authored in Display P3 binds on the colour Figma gives (its projection), as paint styles always did (${JSON.stringify(p3Fill.applied[0] ?? p3Fill.error)})`,
      p3Fill.ok && w8.alive().find((n) => n.name === "P3Fill")?.fillStyleId === "S:p3p," && p3Fill.applied[0]?.bind?.bound === 1);
    // a keyed re-send moves a node between effect styles, drops the style (its raw effects back), then changes the effects
    const keyedFx = (effects: unknown[], styles?: Record<string, string>) => ({ op: "createTree", tree: { name: "KeyedFx", key: "k:fx", box: { w: 100, h: 100 }, effects, ...(styles ? { styles } : {}) } });
    const e1: WriteResult = await w8.api.applyWrites([keyedFx([glass], { effect: "Shadow/Card" })]);
    const ekn = w8.alive().find((n) => n.name === "KeyedFx");
    const firstLink = ekn?.effectStyleId;
    const e2: WriteResult = await w8.api.applyWrites([keyedFx([glass], { effect: "Shadow/Pop" })]);
    const secondLink = ekn?.effectStyleId;
    const popEffects = JSON.stringify(ekn?.effects);
    const e3: WriteResult = await w8.api.applyWrites([keyedFx([glass])]);
    const droppedLink = ekn?.effectStyleId;
    const droppedEffects = JSON.stringify(ekn?.effects);
    const e4: WriteResult = await w8.api.applyWrites([keyedFx([shadow])]);
    check(`a keyed re-send moves the node to another effect style in place, reporting effects and styles (${JSON.stringify([e1.error, e2.applied[0] ?? e2.error])})`,
      e1.ok && e2.ok && firstLink === "S:card," && secondLink === "S:pop," && popEffects === JSON.stringify([fxShadow(16)]) && same(e2.applied[0]?.changed?.[0]?.fields, ["effects", "styles"]));
    check(`…dropping the style puts the spec's raw effects back and takes the style off, \`styles\` among the changed fields (${JSON.stringify(e3.applied[0] ?? e3.error)})`,
      e3.ok && droppedLink === "" && droppedEffects === JSON.stringify([fxBlur("BACKGROUND_BLUR", 12)]) && same(e3.applied[0]?.changed?.[0]?.fields, ["effects", "styles"]));
    check(`…new effects alone change only \`effects\`, on the same node (${JSON.stringify(e4.applied[0] ?? e4.error)})`,
      e4.ok && same(ekn?.effects, [fxShadow(8)]) && same(e4.applied[0]?.changed?.[0]?.fields, ["effects"]) && w8.alive().filter((n) => n.name === "KeyedFx").length === 1);
    // order: a shadow's spread is drawn only on a frame that clips and has a visible fill, so effects go on after both
    const order = (n: FakeNode | undefined): string[] => ((n as { setOrder?: string[] } | undefined)?.setOrder ?? []);
    const before = (list: string[], a: string, b: string): boolean => list.indexOf(a) >= 0 && list.indexOf(b) >= 0 && list.lastIndexOf(a) < list.indexOf(b);
    const spreadShadow = { ...shadow, spread: 4 };
    const o1: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "Ordered", key: "k:ord", box: { w: 100, h: 100 }, clip: true, styles: { fill: "Brand/Accent" }, effects: [spreadShadow] } }]);
    const ordered = w8.alive().find((n) => n.name === "Ordered");
    const built = order(ordered);
    check(`a fresh build sets the clip and the fill style before the effects (${JSON.stringify(built.filter((k) => /clip|fill|effect/i.test(k)))})`,
      o1.ok && before(built, "clipsContent", "effects") && before(built, "fillStyleId", "effects") && ordered?.fillStyleId === "S:acc8,");
    const o2: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "Ordered2", key: "k:ord2", box: { w: 100, h: 100 }, fills: [{ type: "solid", color: "#ffffff" }] } }]);
    const ordered2 = w8.alive().find((n) => n.name === "Ordered2");
    const mark = order(ordered2).length;
    const o3: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "Ordered2", key: "k:ord2", box: { w: 100, h: 100 }, fills: [{ type: "solid", color: "#ffffff" }], clip: true, effects: [spreadShadow] } }]);
    const resent = order(ordered2).slice(mark);
    check(`a keyed re-send that turns the clip on and adds a spread shadow sets the clip first (${JSON.stringify([o2.error, o3.applied[0] ?? o3.error, resent])})`,
      o2.ok && o3.ok && before(resent, "clipsContent", "effects") && ordered2?.clipsContent === true);
    const mark2 = order(ordered2).length;
    const o4: WriteResult = await w8.api.applyWrites([{ op: "patch", nodeId: String(ordered2?.id), set: { effects: [{ ...shadow, spread: 6 }], styles: { fill: "Brand/Accent" } } }]);
    const patched = order(ordered2).slice(mark2);
    check(`a patch sets the fill style before the effects, and the effect style after them (${JSON.stringify([o4.error, patched])})`, o4.ok && before(patched, "fillStyleId", "effects"));
    const mark3 = order(ordered2).length;
    const o5: WriteResult = await w8.api.applyWrites([{ op: "patch", nodeId: String(ordered2?.id), set: { fills: [{ type: "solid", color: "#000000" }], effects: [glass], styles: { effect: "Shadow/Pop" } } }]);
    const patched2 = order(ordered2).slice(mark3);
    check(`…raw fills, then the raw effects, then the effect style (${JSON.stringify([o5.error, patched2])})`, o5.ok && before(patched2, "fills", "effects") && before(patched2, "effects", "effectStyleId"));
    // the same order when a failed batch puts them back: the clip, the fills and the fill style, then the raw effects,
    // the effect style last (the forward sets come first in the list, so the last set of each is the put-back's)
    const lastBefore = (list: string[], a: string, b: string): boolean => list.lastIndexOf(a) >= 0 && list.lastIndexOf(a) < list.lastIndexOf(b);
    const rk1: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "RollKeyed", key: "k:rbk", box: { w: 100, h: 100 }, clip: true, fills: [{ type: "solid", color: "#ffffff" }], effects: [spreadShadow] } }]);
    const rollKeyed = w8.alive().find((n) => n.name === "RollKeyed");
    const rkWas = JSON.stringify([rollKeyed?.fills, rollKeyed?.effects]);
    const rkMark = order(rollKeyed).length;
    w8.trap.add("cornerRadius");
    const rk2: WriteResult = await w8.api.applyWrites([
      { op: "createTree", tree: { name: "RollKeyed", key: "k:rbk", box: { w: 100, h: 100 }, fills: [{ type: "solid", color: "#000000" }], effects: [glass] } },
      { op: "patch", nodeId: String(ordered?.id), set: { radius: 4 } },
    ]);
    w8.trap.clear();
    const rkSets = order(rollKeyed).slice(rkMark);
    check(`a failed batch puts a keyed re-send's clip and fills back before its spread shadow (${JSON.stringify([rk1.error, rk2.error, rkSets])})`,
      rk1.ok && !rk2.ok && rollKeyed?.clipsContent === true && JSON.stringify([rollKeyed?.fills, rollKeyed?.effects]) === rkWas
      && lastBefore(rkSets, "clipsContent", "effects") && lastBefore(rkSets, "fills", "effects"));
    // a clip Figma will not put back is reported, and the paints and effects after it are still put back
    const cw1: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "ClipFails", key: "k:clipfail", box: { w: 100, h: 100 }, clip: true, fills: [{ type: "solid", color: "#ffffff" }], effects: [spreadShadow] } }]);
    const clipFails = w8.alive().find((n) => n.name === "ClipFails");
    const cwWas = JSON.stringify([clipFails?.fills, clipFails?.effects]);
    w8.trap.add("cornerRadius");
    w8.trap.add("clipsContent=true");
    const cw2: WriteResult = await w8.api.applyWrites([
      { op: "createTree", tree: { name: "ClipFails", key: "k:clipfail", box: { w: 100, h: 100 }, fills: [{ type: "solid", color: "#000000" }], effects: [glass] } },
      { op: "patch", nodeId: String(ordered?.id), set: { radius: 4 } },
    ]);
    w8.trap.clear();
    check(`a clip that cannot be put back does not stop the paints and effects after it going back (${JSON.stringify([cw1.error, cw2.error])})`,
      cw1.ok && !cw2.ok && clipFails?.clipsContent === false && JSON.stringify([clipFails?.fills, clipFails?.effects]) === cwWas && /clipsContent/.test(JSON.stringify(cw2)));
    const rp1: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "RollPatch", box: { w: 100, h: 100 }, clip: true, styles: { fill: "Brand/Accent", effect: "Shadow/Card" } } }]);
    const rollPatch = w8.alive().find((n) => n.name === "RollPatch");
    const rpWas = JSON.stringify([rollPatch?.fills, rollPatch?.effects]);
    const rpMark = order(rollPatch).length;
    w8.trap.add("cornerRadius");
    const rp2: WriteResult = await w8.api.applyWrites([
      { op: "patch", nodeId: String(rollPatch?.id), set: { fills: [{ type: "solid", color: "#000000" }], effects: [{ ...shadow, spread: 6 }] } },
      { op: "patch", nodeId: String(ordered?.id), set: { radius: 4 } },
    ]);
    w8.trap.clear();
    const rpSets = order(rollPatch).slice(rpMark);
    check(`a failed batch puts a patch's fills and fill style back before its raw effects, the effect style last (${JSON.stringify([rp1.error, rp2.error, rpSets])})`,
      rp1.ok && !rp2.ok && rollPatch?.fillStyleId === "S:acc8," && rollPatch?.effectStyleId === "S:card," && JSON.stringify([rollPatch?.fills, rollPatch?.effects]) === rpWas
      && lastBefore(rpSets, "fills", "effects") && lastBefore(rpSets, "fillStyleId", "effects") && lastBefore(rpSets, "effects", "effectStyleId"));
    // rollback of variable-bound effect values: a failed batch brings back the values and the variable aliases
    w8.trap.add("cornerRadius");
    const tokWas = JSON.stringify(rawTok?.effects);
    const failedTok: WriteResult = await w8.api.applyWrites([
      { op: "patch", nodeId: String(rawTok?.id), set: { effects: [glass] } },
      { op: "patch", nodeId: String(ordered?.id), set: { radius: 4 } },
    ]);
    w8.trap.clear();
    const tokNow = (rawTok?.effects as Array<Record<string, unknown>> | undefined)?.[0];
    check(`a failed batch that replaced a variable-bound shadow puts back its values and its variable aliases (${JSON.stringify([failedTok.error, tokNow])})`,
      !failedTok.ok && JSON.stringify(rawTok?.effects) === tokWas && tokNow?.radius === 8
      && same(tokNow?.boundVariables, { color: { type: "VARIABLE_ALIAS", id: fxVar("shadow/color") }, radius: { type: "VARIABLE_ALIAS", id: fxVar("shadow/blur") } }));
    // a re-send that drops the effects altogether: the node ends with none, as a fresh build has
    const d1: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "DropFx", key: "k:dropfx", box: { w: 100, h: 100 }, effects: [shadow, glass] } }]);
    const dn = w8.alive().find((n) => n.name === "DropFx");
    const d2: WriteResult = await w8.api.applyWrites([{ op: "createTree", tree: { name: "DropFx", key: "k:dropfx", box: { w: 100, h: 100 } } }]);
    check(`a keyed re-send that drops \`effects\` takes them all off, in place (${JSON.stringify([d1.error, d2.applied[0] ?? d2.error])})`,
      d1.ok && d2.ok && same(dn?.effects, []) && same(d2.applied[0]?.changed?.[0]?.fields, ["effects"]) && w8.alive().filter((n) => n.name === "DropFx").length === 1);
    // a text with runs: an effect style is the node's, not its characters', so changing it alone patches the text in place
    const runsFx = (style: string) => ({ op: "createTree", tree: { name: "RunsFx", key: "k:runsfx", box: { w: 200, h: 100 }, children: [
      { name: "Linked", runs: [{ text: "Read " }, { text: "more", href: "https://example.com" }], styles: { effect: style }, effects: [glass] }] } });
    const rf1: WriteResult = await w8.api.applyWrites([runsFx("Shadow/Card")]);
    const linked = kids(w8.alive().find((n) => n.name === "RunsFx"))[0];
    const rf2: WriteResult = await w8.api.applyWrites([runsFx("Shadow/Pop")]);
    const linkedAfter = kids(w8.alive().find((n) => n.name === "RunsFx"))[0];
    check(`a text with runs whose effect style alone changes is updated in place, not built anew (${JSON.stringify([rf1.error, rf2.applied[0] ?? rf2.error])})`,
      rf1.ok && rf2.ok && linked !== undefined && linkedAfter === linked && linked.effectStyleId === "S:pop," && same(rf2.applied[0]?.changed?.[0]?.fields, ["effects", "styles"]) && rf2.applied[0]?.created === undefined);
    // a centred text as wide as its content: bold runs widen it around its middle, so it is put back where the spec has it
    {
      const wr = await treeWorld({ kit: true, rich: true });
      const make = wr.figma.createText;
      if (typeof make !== "function") throw new Error("fake: no figma.createText");
      // Figma's growth, which the fake does not have: a range's font makes the text 4 wider, 2 of it to the left
      wr.figma.createText = () => {
        const t = make(), set = t.setRangeFontName as (...a: unknown[]) => void;
        t.setRangeFontName = (...a: unknown[]) => { set.apply(t, a); if (t.textAlignHorizontal === "CENTER") t.x = Number(t.x) - 2; };
        const style = t.setTextStyleIdAsync as (id: string) => Promise<void>;
        t.setTextStyleIdAsync = async (id: string) => { await style.call(t, id); if (t.textAlignHorizontal === "CENTER") t.x = Number(t.x) - 2; };
        return t;
      };
      const kid = (name: string, x?: number): TreeNodeSpec => ({ name, ...(x === undefined ? {} : { x, y: 5 }), font: { family: "Inter", weight: "Regular", size: 16, align: "center" }, runs: [{ text: "Mid " }, { text: "bold", font: { weight: "Bold" } }], autoResize: "width_and_height" });
      const r: WriteResult = await wr.api.applyWrites([{ op: "createTree", tree: { name: "Centred", box: { w: 200, h: 40 }, children: [kid("Placed", 50)] } }]);
      const t = kids(wr.alive().find((n) => n.name === "Centred"))[0];
      check(`a centred text whose runs widen it stays where its spec puts it (${JSON.stringify([r.error, t?.x, t?.y])})`, r.ok && t?.x === 50 && t.y === 5);
      const s: WriteResult = await wr.api.applyWrites([{ op: "createTree", tree: { name: "Styled", box: { w: 200, h: 40 }, children: [{ name: "Placed", x: 50, y: 5, text: "Mid", font: { align: "center" }, styles: { text: "Body" }, autoResize: "width_and_height" }] } }]);
      const st = kids(wr.alive().find((n) => n.name === "Styled"))[0];
      check(`…and one whose text style changes its width (${JSON.stringify([s.error, st?.x, st?.y])})`, s.ok && st?.x === 50 && st.y === 5);
    }
    // A re-send that changes a kept text's words, font or style leaves it where its spec puts it (#514): Figma grows a
    // centred text around its middle and a right-aligned one to the left.
    {
      const wg = await treeWorld({ kit: true, rich: true, grows: true });
      const at = (name: string): string => { const t = wg.alive().find((n) => n.name === name); return [t?.x, t?.y].join(); };
      const set = (name: string, v: Record<string, unknown>): void => { Object.assign(wg.alive().find((n) => n.name === name) ?? {}, v); };
      const hug = (name: string, text: string, align: "left" | "center" | "right", more: Record<string, unknown> = {}): TreeNodeSpec => ({ name, x: 50, y: 5, text, autoResize: "width_and_height", ...more, font: { family: "Inter", weight: "Regular", size: 16, ...(align === "left" ? {} : { align }), ...(more.font as object | undefined) } });
      const send = async (key: string, children: TreeNodeSpec[], more: Record<string, unknown> = {}): Promise<WriteResult> => wg.api.applyWrites([{ op: "createTree", tree: { name: key, key, box: { w: 400, h: 200 }, ...more, children } as TreeNodeSpec }]);
      const ids = (names: string[]): string => names.map((x) => String(wg.alive().find((n) => n.name === x)?.id)).join();

      const all = (text: string, font: Record<string, unknown> = {}): TreeNodeSpec[] => [hug("Mid", text, "center", { font }), hug("End", text, "right", { font }), hug("Start", text, "left", { font })];
      const names = ["Mid", "End", "Start"];
      const first = await send("k:words", all("Mid"));
      const kept = ids(names);
      for (const [what, kids2] of [["longer words", all("Much longer words")], ["shorter words", all("M")], ["a bigger font", all("M", { size: 30 })], ["another weight", all("M", { size: 30, weight: "Bold" })], ["words and a font", all("Both change", { size: 12 })]] as const) {
        const r = await send("k:words", kids2);
        check(`a re-send with ${what} keeps each text at its spec's place (${JSON.stringify([first.error, r.error, ...names.map(at)])})`, first.ok && r.ok && ids(names) === kept && names.every((n) => at(n) === "50,5"));
      }
      const styled = await send("k:words", [hug("Mid", "Both change", "center", { styles: { text: "Heading/H1" }, font: {} }), ...all("Both change", { size: 12 }).slice(1)]);
      check(`…and one that gives it a text style (${JSON.stringify([styled.error, styled.warnings, at("Mid")])})`, styled.ok && at("Mid") === "50,5");

      // the read writes a hugging text's size too: a box that changes with the words
      const boxed = (text: string, w: number): TreeNodeSpec[] => (["center", "right"] as const).map((al) => hug("Boxed " + al, text, al, { box: { w, h: 20 } }));
      await send("k:boxed", boxed("abcd", 32));
      for (const [text, w] of [["abcdefgh", 66], ["abcdefgh", 200], ["ab", 15]] as const) {
        const r = await send("k:boxed", boxed(text, w));
        check(`a hugging text sent again with other words and box ${w} keeps its place (${JSON.stringify([r.error, at("Boxed center"), at("Boxed right")])})`, r.ok && at("Boxed center") === "50,5" && at("Boxed right") === "50,5");
      }

      // moved by hand: it keeps the place it has always kept, its middle, and only on the axis that was moved
      const before = await send("k:hand", [hug("Hand", "abcd", "center"), hug("Down", "abcd", "center")]);
      set("Hand", { x: 120 }); set("Down", { y: 90 });
      const hand = await send("k:hand", [hug("Hand", "abcdefgh", "center"), hug("Down", "abcdefgh", "center")]);
      check(`a text the designer moved keeps its middle where they put it (${JSON.stringify([before.error, hand.error, at("Hand")])})`, before.ok && hand.ok && at("Hand") === "104,5");
      check(`…one moved down only keeps that, at its spec's x (${at("Down")})`, at("Down") === "50,90");
      const same = await send("k:hand", [hug("Hand", "abcdefgh", "center"), hug("Down", "abcdefgh", "center")]);
      check("…and the same spec again changes nothing", same.ok && (same.applied[0] as { unchanged?: boolean }).unchanged === true && at("Hand") === "104,5" && at("Down") === "50,90");
      const moved = await send("k:hand", [{ ...hug("Hand", "abc", "center"), x: 70 }, hug("Down", "abcdefgh", "center")]);
      check(`…a new x in the spec still wins (${at("Hand")})`, moved.ok && at("Hand") === "70,5");

      // inside auto-layout the layout places it; a fixed width does not grow
      const flex = { layout: { display: "flex", flexDirection: "row" } };
      await send("k:flex", [hug("Flows", "abcd", "center"), hug("Free", "abcd", "center", { absolute: true })], flex);
      set("Flows", { x: 11 });
      const fl = await send("k:flex", [hug("Flows", "abcdefgh", "center"), hug("Free", "abcdefgh", "center", { absolute: true })], flex);
      check(`a text in an auto-layout is left to it, an absolute one keeps its place (${JSON.stringify([fl.error, at("Flows"), at("Free")])})`, fl.ok && at("Flows") === "-5,0" && at("Free") === "50,5");
      const wide = (text: string): TreeNodeSpec => ({ name: "Wide", x: 50, y: 5, text, box: { w: 200, h: 20 }, autoResize: "height", font: { align: "center" } });
      await send("k:wide", [wide("abcd")]);
      set("Wide", { x: 60 });
      const fw = await send("k:wide", [wide("abcdefgh")]);
      check("a fixed-width text the designer moved stays there", fw.ok && at("Wide") === "60,5");

      // a batch that fails puts the place back with the words
      await send("k:back", [hug("Back", "abcd", "center")]);
      wg.trap.add("cornerRadius");
      const failed = await wg.api.applyWrites([{ op: "createTree", tree: { name: "k:back", key: "k:back", box: { w: 400, h: 200 }, children: [hug("Back", "abcdefgh", "center")] } }, { op: "patch", nodeId: ids(["k:back"]), set: { radius: 4 } }]);
      wg.trap.clear();
      check(`a failed batch puts the text back where it was (${JSON.stringify([failed.error, at("Back")])})`, !failed.ok && at("Back") === "50,5" && wg.alive().find((n) => n.name === "Back")?.characters === "abcd");

      // built anew (its words now have runs), with new words for its place; and the words typed by hand carried onto it
      await send("k:anew", [hug("Carry", "abcd", "center")]);
      set("Carry", { characters: "typed by hand" });
      const anew = await send("k:anew", [hug("Carry", "abcd", "center", { box: { w: 90, h: 20 }, maxLines: 1, truncate: true })]);
      const carry = wg.alive().find((n) => n.name === "Carry");
      check(`a text built anew with the designer's words is at its spec's place (${JSON.stringify([anew.error, anew.warnings, carry?.characters, at("Carry")])})`, anew.ok && carry?.characters === "typed by hand" && at("Carry") === "50,5");

      // a copy of a text, with other words
      await send("k:source", [hug("Source", "abcd", "center")]);
      const cl = await send("k:copy", [{ clone: ids(["Source"]), name: "Copy", x: 30, y: 40, text: "abcdefgh" }]);
      check(`a copied text with new words is where its spec puts it (${JSON.stringify([cl.error, at("Copy")])})`, cl.ok && at("Copy") === "30,40");

      // a component's text that follows a property: Figma writes the property's new default into it
      const pill = (label: string): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Pill", box: { w: 200, h: 40 }, props: { Label: { type: "TEXT", default: label } }, children: [hug("Follows", label, "center", { propRefs: { characters: "Label" } })] } });
      const p1 = await wg.api.applyWrites([pill("abcd")]);
      const p2 = await wg.api.applyWrites([pill("abcdefgh")]);
      check(`a component's text whose property has a new default stays at its spec's place (${JSON.stringify([p1.error, p2.error, at("Follows")])})`, p1.ok && p2.ok && wg.alive().find((n) => n.name === "Follows")?.characters === "abcdefgh" && at("Follows") === "50,5");
      set("Follows", { x: 80 });
      const p3 = await wg.api.applyWrites([pill("abcdefghijkl")]);
      check(`…and one moved by hand keeps its middle (${at("Follows")})`, p3.ok && at("Follows") === "64,5");
      // locked, by itself or with its component: the words still change, as they did, and nothing refuses the write
      set("Follows", { x: 50, locked: true });
      const p4 = await wg.api.applyWrites([pill("abcd")]);
      check(`…a locked one follows its property as before (${JSON.stringify([p4.error, at("Follows")])})`, p4.ok && wg.alive().find((n) => n.name === "Follows")?.characters === "abcd" && at("Follows") === "82,5");
      set("Follows", { locked: false }); set("Pill", { locked: true });
      const p5 = await wg.api.applyWrites([pill("abcdefgh")]);
      check(`…so does one in a locked component (${JSON.stringify(p5.error)})`, p5.ok && wg.alive().find((n) => n.name === "Follows")?.characters === "abcdefgh");

      // dragged by the designer while the write waits for its text style
      await send("k:drag", [hug("Drag", "abcd", "center")]);
      wg.hooks.onStyle = async () => { set("Drag", { x: 200, y: 90 }); };
      const drag = await send("k:drag", [hug("Drag", "abcd", "center", { styles: { text: "Heading/H1" }, font: {} })]);
      wg.hooks.onStyle = undefined;
      const dragged = wg.alive().find((n) => n.name === "Drag");
      check(`a text dragged while the write waits stays where it was put (${JSON.stringify([drag.error, at("Drag")])})`, drag.ok && Number(dragged?.x) > 180 && dragged?.y === 90);
      // its alignment, font and words change together: each step grows it from the alignment it has then
      await send("k:turn", [hug("Turn", "abcd", "right")]);
      const turn = await send("k:turn", [hug("Turn", "abcdefgh", "center", { font: { size: 30 } })]);
      check(`a new alignment with a new font and words keeps the place (${JSON.stringify([turn.error, at("Turn")])})`, turn.ok && at("Turn") === "50,5");

      // A fixed-width text grows in height as its words wrap: up when bottom-aligned, both ways in the middle (#525).
      const tall = (name: string, text: string, valign: "center" | "bottom" | undefined, more: Record<string, unknown> = {}): TreeNodeSpec => ({ name, x: 20, y: 100, text, box: { w: 80, h: 20 }, autoResize: "height", ...more, font: { family: "Inter", weight: "Regular", size: 16, ...(valign ? { valign } : {}), ...(more.font as object | undefined) } });
      const high = (name: string): unknown => wg.alive().find((n) => n.name === name)?.height;
      const rows = ["Low", "Half", "Top"];
      const three = (text: string, more: Record<string, unknown> = {}): TreeNodeSpec[] => [tall("Low", text, "bottom", more), tall("Half", text, "center", more), tall("Top", text, undefined, more)];
      const t1 = await send("k:lines", three("one line"));
      const tallIds = ids(rows);
      const four = "words that wrap onto four lines here";
      for (const [what, h, next] of [
        ["more lines", 80, three(four)], ["fewer lines", 20, three("one line")], ["more lines and their box", 80, three(four, { box: { w: 80, h: 80 } })],
        ["a narrower box", 160, three(four, { box: { w: 40, h: 160 } })], ["a smaller font", 80, three(four, { box: { w: 40, h: 160 }, font: { size: 8 } })],
      ] as const) {
        const r = await send("k:lines", next);
        check(`a fixed-width text sent again with ${what} keeps its spec's place (${JSON.stringify([t1.error, r.error, ...rows.map((n) => [at(n), high(n)])])})`, t1.ok && r.ok && ids(rows) === tallIds && rows.every((n) => at(n) === "20,100" && high(n) === h));
      }
      const tallStyle = await send("k:style", [tall("Styled low", four, "bottom")]);
      const restyled = await send("k:style", [tall("Styled low", four, "bottom", { styles: { text: "Heading/H1" }, font: { size: undefined } })]);
      check(`…and one built or sent again with a text style (${JSON.stringify([tallStyle.error, restyled.error, at("Styled low")])})`, tallStyle.ok && restyled.ok && at("Styled low") === "20,100");
      const born = await send("k:born", [tall("Born low", four, "bottom", { styles: { text: "Heading/H1" }, font: { size: undefined, weight: undefined, family: undefined } })]);
      check(`…a new one with a text style too (${JSON.stringify([born.error, at("Born low"), high("Born low")])})`, born.ok && at("Born low") === "20,100");
      // each font field rounds a middle-aligned text's half pixel: together more than the pixel one step is given
      const odd = await send("k:odd", [tall("Odd", four, "center", { font: { weight: "Bold", size: 15, lineHeight: { unit: "px", value: 17 } } })]);
      const even = await send("k:odd", [tall("Odd", "ab", "center", { font: { size: 18 } })]);
      check(`…and a middle-aligned one whose font fields all change (${JSON.stringify([odd.error, even.error, at("Odd"), high("Odd")])})`, odd.ok && even.ok && at("Odd") === "20,100");
      const boldRuns = await send("k:runs", [tall("Runs low", "", "bottom", { text: undefined, runs: [{ text: "four words are " }, { text: "bold", font: { size: 60 } }] })]);
      check(`…and one whose runs add lines (${JSON.stringify([boldRuns.error, at("Runs low"), high("Runs low")])})`, boldRuns.ok && Number(high("Runs low")) > 40 && at("Runs low") === "20,100");

      // moved by hand: down only, it grows from where it stands; sideways only, it keeps that and its spec's y
      await send("k:tallhand", [tall("Low down", "one line", "bottom"), tall("Low side", "one line", "bottom")]);
      set("Low down", { y: 300 }); set("Low side", { x: 70 });
      const tallHand = await send("k:tallhand", [tall("Low down", four, "bottom"), tall("Low side", four, "bottom")]);
      check(`a bottom-aligned text the designer moved keeps its bottom edge there (${JSON.stringify([tallHand.error, at("Low down"), at("Low side")])})`, tallHand.ok && at("Low down") === "20,240" && at("Low side") === "70,100");
      const tallSame = await send("k:tallhand", [tall("Low down", four, "bottom"), tall("Low side", four, "bottom")]);
      check("…and the same spec again changes nothing", tallSame.ok && (tallSame.applied[0] as { unchanged?: boolean }).unchanged === true && at("Low down") === "20,240" && at("Low side") === "70,100");

      await send("k:tallflex", [tall("Low flows", "one line", "bottom"), tall("Low free", "one line", "bottom", { absolute: true })], flex);
      set("Low flows", { y: 200 });
      const tallFlex = await send("k:tallflex", [tall("Low flows", four, "bottom"), tall("Low free", four, "bottom", { absolute: true })], flex);
      check(`…one in an auto-layout is left to it, an absolute one keeps its place (${JSON.stringify([tallFlex.error, at("Low flows"), at("Low free")])})`, tallFlex.ok && at("Low flows") === "0,140" && at("Low free") === "20,100");

      await send("k:tallsource", [tall("Low source", "one line", "bottom")]);
      const tallCopy = await send("k:tallcopy", [{ clone: ids(["Low source"]), name: "Low copy", x: 30, y: 200, text: four }]);
      check(`a copied fixed-width text with new words is where its spec puts it (${JSON.stringify([tallCopy.error, at("Low copy"), high("Low copy")])})`, tallCopy.ok && at("Low copy") === "30,200" && high("Low copy") === 80);

      await send("k:tallanew", [tall("Low carry", "one line", "bottom")]);
      set("Low carry", { characters: four });
      const tallAnew = await send("k:tallanew", [tall("Low carry", "one line", "bottom", { truncate: true })]);
      check(`one built anew with the designer's words is at its spec's place (${JSON.stringify([tallAnew.error, at("Low carry"), high("Low carry")])})`, tallAnew.ok && at("Low carry") === "20,100" && high("Low carry") === 80);

      const card = (label: string): WriteOp => ({ op: "createTree", tree: { type: "COMPONENT", name: "Tall card", box: { w: 200, h: 400 }, props: { Label: { type: "TEXT", default: label } }, children: [tall("Low follows", label, "bottom", { propRefs: { characters: "Label" } })] } });
      const c1 = await wg.api.applyWrites([card("one line")]);
      const c2 = await wg.api.applyWrites([card(four)]);
      check(`a component's fixed-width text whose property has a new default stays at its spec's place (${JSON.stringify([c1.error, c2.error, at("Low follows"), high("Low follows")])})`, c1.ok && c2.ok && at("Low follows") === "20,100" && high("Low follows") === 80);
    }
    // a patch sets an effect style; a style of another kind is refused by name
    const mul = kids(fxRoot)[2];
    const pfx: WriteResult = await w8.api.applyWrites([{ op: "patch", nodeId: String(mul?.id), set: { styles: { effect: "Shadow/Pop" } } }]);
    check(`a patch links a node to an effect style (${JSON.stringify(pfx.applied[0] ?? pfx.error)})`, pfx.ok && mul?.effectStyleId === "S:pop," && same(mul?.effects, [fxShadow(16)]));
    const wrongName: WriteResult = await w8.api.applyWrites([{ op: "patch", nodeId: String(mul?.id), set: { styles: { effect: "Brand/Accent" } } }]);
    const wrongId: WriteResult = await w8.api.applyWrites([{ op: "patch", nodeId: String(mul?.id), set: { styles: { effect: "S:acc8," } } }]);
    check(`…a paint style's name is looked for among the effect styles, its id refused as another kind, before anything is set (${JSON.stringify([wrongName.error, wrongId.error])})`,
      !wrongName.ok && /matches no effect style/.test(wrongName.error ?? "") && !wrongId.ok && /'S:acc8,' is a paint style, not an effect style/.test(wrongId.error ?? "") && mul?.effectStyleId === "S:pop,");
    // put back: a failed batch brings back the effects and the effect style each node had
    const hid = kids(fxRoot)[0];
    w8.trap.add("cornerRadius");
    const failedFx: WriteResult = await w8.api.applyWrites([
      { op: "patch", nodeId: String(hid?.id), set: { styles: { effect: "Shadow/Pop" } } },
      { op: "patch", nodeId: String(fxRoot?.id), set: { effects: [glass] } },
      keyedFx([shadow], { effect: "Shadow/Card" }),
      { op: "patch", nodeId: String(mul?.id), set: { radius: 4 } },
    ]);
    w8.trap.clear();
    check(`a failed batch puts back each node's effects and effect style: an attached style comes off, a replaced one comes back, a keyed re-send's too (${JSON.stringify(failedFx.error)})`,
      !failedFx.ok && hid?.effectStyleId === "" && same(hid?.effects, [fxShadow(4)]) && fxRoot?.effectStyleId === "S:card," && same(fxRoot?.effects, [fxShadow(8), fxBlur("BACKGROUND_BLUR", 12)])
      && ekn?.effectStyleId === "" && same(ekn?.effects, [fxShadow(8)]));
    // without bind nothing binds (the op is as before)
    const r3: WriteResult = await w2.api.applyWrites([{ op: "createTree", tree: { ...spec2, name: "Three" } }]);
    check("without bind: nothing is bound, the reply as before (`unbound`, no `bind`)", r3.ok && r3.applied[0]?.bind === undefined && r3.applied[0]?.unbound === 4);
  } catch (e) {
    check(`the plugin half ran to the end (${e instanceof Error ? e.stack ?? e.message : String(e)})`, false);
  } finally {
    report();
  }
})();

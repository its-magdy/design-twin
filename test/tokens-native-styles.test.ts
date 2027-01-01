// test/tokens-native-styles.test.ts — what tokens-native.ts writes beside the variable collections: the text styles
// (each platform's text-style type), the effect styles (shadows, blurs), and Compose's Material 3 colour schemes.
//
// Goldens: test/native-compile/fixtures/styles/ (an invented catalog + the style files beside it, the same input the
// native-compile workflow puts through kotlinc and dart analyze) → golden/<platform file>, byte for byte.
// DT_UPDATE_GOLDEN=1 rewrites them; read the diff before committing one.
import fs from "node:fs";
import path from "node:path";
import { toNative } from "../design-to-code/tokens-native.ts";
import { isEffectStylesDoc, isTextStylesDoc, isTokensDoc } from "../design-to-code/doc-guards.ts";
import { readJsonOrNull } from "../bridge/src/read-json.ts";
import type { EffectStyle, TextStyle, TokensDoc } from "../design-to-code/types.ts";
import { check, report } from "./assert.ts";
import { tokens } from "./fixtures.ts";

const FIX = path.join(import.meta.dirname, "native-compile", "fixtures", "styles");
const GOLDEN = path.join(FIX, "golden");
const PLATFORMS = ["compose", "swiftui", "flutter", "react-native"] as const;
const ds = readJsonOrNull(path.join(FIX, "tokens.json"), isTokensDoc);
const textDoc = readJsonOrNull(path.join(FIX, "styles.text.json"), isTextStylesDoc);
const effectDoc = readJsonOrNull(path.join(FIX, "styles.effect.json"), isEffectStylesDoc);
if (!ds || !textDoc || !effectDoc) throw new Error("fixture unreadable: test/native-compile/fixtures/styles/");
const textStyles = textDoc.styles, effectStyles = effectDoc.styles;
const UPDATE = process.env.DT_UPDATE_GOLDEN === "1";

// ---------- goldens ----------
console.log("native token files — text and effect styles (goldens):");
for (const p of PLATFORMS) {
  const n = toNative(ds, p, { package: "designtwin.fixtures.styles", textStyles, effectStyles });
  const file = path.join(GOLDEN, n.file);
  if (UPDATE) fs.writeFileSync(file, n.text);
  const want = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "<no golden>";
  const at = [...n.text].findIndex((c, i) => c !== want[i]);
  check(`[golden] ${p}: ${n.file} matches the golden${n.text === want ? "" : ` — first difference at offset ${at}: ${JSON.stringify(n.text.slice(Math.max(0, at - 40), at + 40))}`}`, n.text === want);
}

// ---------- the model, every platform ----------
const one = (style: TextStyle, extra: Partial<TokensDoc> = {}): Record<(typeof PLATFORMS)[number], { text: string; warnings: string[] }> => {
  const doc: TokensDoc = { collections: [], variables: [], ...extra };
  return { compose: toNative(doc, "compose", { textStyles: [style] }), swiftui: toNative(doc, "swiftui", { textStyles: [style] }), flutter: toNative(doc, "flutter", { textStyles: [style] }), "react-native": toNative(doc, "react-native", { textStyles: [style] }) };
};
console.log("native token files — text styles, per value:");
{
  const r = one({ name: "Heading/Medium", size: 20, font: "Inter", weight: "Extra Bold Italic", lineHeight: { value: 150, unit: "percent" }, letterSpacing: { value: 10, unit: "percent" } });
  check("[text] a percent line height: Compose 1.5.em, Flutter height 1.5, SwiftUI 30 points, React Native lineHeight 30",
    r.compose.text.includes("lineHeight = 1.5.em,") && r.flutter.text.includes("height: 1.5,") && r.swiftui.text.includes("lineHeight: 30, tracking: 2)") && r["react-native"].text.includes("lineHeight: 30, letterSpacing: 2"));
  check("[text] a percent letter spacing: Compose 0.1.em, Flutter 2 (logical px of a 20 size), SwiftUI tracking 2",
    r.compose.text.includes("letterSpacing = 0.1.em,") && r.flutter.text.includes("letterSpacing: 2,") && r.swiftui.text.includes("tracking: 2)"));
  check("[text] \"Extra Bold Italic\" is weight 800 and italic on every platform",
    r.compose.text.includes("fontWeight = FontWeight(800),") && r.compose.text.includes("fontStyle = FontStyle.Italic,") && r.flutter.text.includes("fontWeight: FontWeight.w800,") && r.flutter.text.includes("fontStyle: FontStyle.italic,")
    && r.swiftui.text.includes("weight: .heavy, italic: true") && r["react-native"].text.includes(`fontWeight: "800", fontStyle: "italic"`));
  check("[text] Figma's half-leading: Compose LineHeightStyle Center/None and Flutter leadingDistribution even, only with a line height",
    r.compose.text.includes("LineHeightStyle.Alignment.Center, trim = LineHeightStyle.Trim.None") && r.flutter.text.includes("leadingDistribution: TextLeadingDistribution.even")
    && !one({ name: "A", size: 12 }).compose.text.includes("lineHeightStyle =") && !one({ name: "A", size: 12 }).flutter.text.includes("leadingDistribution"));
  check("[text] no warnings for a fully readable style", PLATFORMS.every((p) => r[p].warnings.length === 0));
}
{
  const r = one({ name: "Px", size: 16, lineHeight: { value: 24, unit: "px" }, letterSpacing: { value: -0.5, unit: "px" } });
  check("[text] a px line height: Compose 24.sp, Flutter 1.5 (24/16), SwiftUI 24, React Native 24",
    r.compose.text.includes("lineHeight = 24.sp,") && r.flutter.text.includes("height: 1.5,") && r.swiftui.text.includes("lineHeight: 24,") && r["react-native"].text.includes("lineHeight: 24,"));
  check("[text] a px letter spacing stays px: Compose -0.5.sp, Flutter -0.5, SwiftUI tracking -0.5, RN -0.5",
    r.compose.text.includes("letterSpacing = -0.5.sp,") && r.flutter.text.includes("letterSpacing: -0.5,") && r.swiftui.text.includes("tracking: -0.5)") && r["react-native"].text.includes("letterSpacing: -0.5 }"));
}
{
  const r = one({ name: "Auto", size: 16, lineHeight: { unit: "auto" } });
  check("[text] Figma's Auto line height is the font's own: no lineHeight anywhere (SwiftUI nil)",
    !r.compose.text.includes("lineHeight =") && !r.flutter.text.includes("height:") && r.swiftui.text.includes("lineHeight: nil") && !r["react-native"].text.includes("lineHeight"));
}
{
  const r = one({ name: "No size", weight: "Bold", lineHeight: { value: 20, unit: "px" }, letterSpacing: { value: 5, unit: "percent" } });
  check("[text] no size: SwiftUI leaves the style out with a warning (Font needs one); its typography type is not emitted",
    !r.swiftui.text.includes("TypographyTokens") && !r.swiftui.text.includes("TextStyleToken") && r.swiftui.warnings.some((w) => /"No size": no font size — SwiftUI/.test(w)));
  check("[text] no size: a px line height has no Flutter height and a percent letter spacing no px — each left out with a warning, never guessed",
    !r.flutter.text.includes("height:") && !r.flutter.text.includes("letterSpacing") && r.flutter.warnings.filter((w) => /"No size"/.test(w)).length === 2);
  check("[text] no size: Compose keeps both (sp and em need no size), React Native keeps the px line height and warns about the percent spacing",
    r.compose.text.includes("lineHeight = 20.sp,") && r.compose.text.includes("letterSpacing = 0.05.em,") && r.compose.warnings.length === 0
    && r["react-native"].text.includes("lineHeight: 20") && !r["react-native"].text.includes("letterSpacing") && r["react-native"].warnings.some((w) => /percent letter spacing/.test(w)));
}
{
  const r = one({ name: "Odd", size: 14, weight: "Condensed" });
  check("[text] a weight name it cannot read: no weight written, a warning names it",
    !r.compose.text.includes("FontWeight(") && !r.flutter.text.includes("FontWeight.w") && r.swiftui.text.includes("weight: .regular") && r.compose.warnings.some((w) => /"Odd": font style "Condensed"/.test(w)));
  const it = one({ name: "It", size: 14, weight: "Italic" });
  check("[text] a bare \"Italic\" style is the regular weight, italic", it.compose.text.includes("FontWeight(400)") && it.compose.text.includes("FontStyle.Italic"));
  // A weight named by its number: the slant beside it does not change the weight (it was written as 400).
  const upright = one({ name: "N", size: 14, weight: "350" }), slanted = one({ name: "N", size: 14, weight: "350 Italic" });
  const weightOf = (text: string): string => /FontWeight\((\d+)\)|FontWeight\.w(\d+)|fontWeight: "(\d+)"|weight: \.([a-zA-Z]+)/.exec(text)?.slice(1).find((g) => g !== undefined) ?? "none";
  check(`[text] "350 Italic" has the weight of "350" on every platform, and is italic (Compose ${weightOf(slanted.compose.text)})`,
    slanted.compose.text.includes("FontWeight(350)") && slanted.compose.text.includes("FontStyle.Italic")
    && PLATFORMS.every((p) => weightOf(slanted[p].text) === weightOf(upright[p].text) && weightOf(slanted[p].text) !== "none" && slanted[p].warnings.length === 0));
  // A numbered family ("55 Roman", "56 Italic"): the number is the cut's code, so the slanted regular cut has the weight of a bare "Italic".
  for (const name of ["56 Italic", "55 Oblique"]) {
    const coded = one({ name: "N", size: 14, weight: name });
    check(`[text] "${name}" is the regular weight, italic, on every platform (Compose ${weightOf(coded.compose.text)})`,
      coded.compose.text.includes("FontWeight(400)") && coded.compose.text.includes("FontStyle.Italic")
      && PLATFORMS.every((p) => weightOf(coded[p].text) === weightOf(it[p].text) && weightOf(coded[p].text) !== "none" && coded[p].warnings.length === 0));
  }
}
{
  const up = one({ name: "Up", size: 12, case: "upper" }), title = one({ name: "T", size: 12, case: "title" }), sc = one({ name: "Sc", size: 12, case: "small_caps_forced" });
  check("[text] Figma case: React Native textTransform (upper → uppercase, title → capitalize); elsewhere a comment, SwiftUI's naming .textCase",
    up["react-native"].text.includes(`textTransform: "uppercase"`) && title["react-native"].text.includes(`textTransform: "capitalize"`)
    && up.compose.text.includes("Figma case: upper") && up.swiftui.text.includes("apply .textCase(.uppercase)") && title.swiftui.text.includes("Figma case: title (not a Font property"));
  check("[text] small caps are OpenType features: Compose fontFeatureSettings \"smcp, c2sc\", Flutter FontFeature.enable, React Native small-caps (and a note that it has no c2sc)",
    sc.compose.text.includes(`fontFeatureSettings = "smcp, c2sc",`) && sc.flutter.text.includes(`fontFeatures: [FontFeature.enable("smcp"), FontFeature.enable("c2sc")],`)
    && sc["react-native"].text.includes(`fontVariant: ["small-caps"]`) && sc["react-native"].text.includes("small_caps_forced (React Native has no") && sc.swiftui.text.includes(".smallCaps().uppercaseSmallCaps()"));
  const dec = one({ name: "D", size: 12, decoration: "strikethrough" });
  check("[text] react-native: small caps are a MUTABLE array (as const would make it readonly, which RN's TextStyle.fontVariant rejects)",
    sc["react-native"].text.includes(`fontVariant: ["small-caps"] as "small-caps"[]`));
  const ex = one({ name: "Para", size: 14, leadingTrim: "cap_height", paragraphSpacing: 8, paragraphIndent: 12, listSpacing: 4, textWrap: "balance" });
  check("[text] what no text style holds (leading trim, paragraph spacing / indent, list spacing, text wrap) is named in the member's comment on every platform",
    PLATFORMS.every((p) => ex[p].text.includes("not part of a text style: leading trim cap_height, paragraph spacing 8, paragraph indent 12, list spacing 4, text wrap balance")));
  check("[text] strikethrough: Compose LineThrough, Flutter lineThrough, React Native line-through",
    dec.compose.text.includes("TextDecoration.LineThrough") && dec.flutter.text.includes("TextDecoration.lineThrough") && dec["react-native"].text.includes(`textDecorationLine: "line-through"`));
}
{
  const sf = one({ name: "System", size: 13, font: "SF Pro Text" });
  check("[text] Apple's system family (SF Pro Text) is the platform's own font on SwiftUI, Flutter and React Native — no family name",
    sf.swiftui.text.includes("TextStyleToken(family: nil,") && !sf.flutter.text.includes("fontFamily") && !sf["react-native"].text.includes("fontFamily") && sf.flutter.text.includes("is the system font"));
}
{
  // Compose: one constructor parameter per family, shared by its styles; a family named like a style gets a counter
  const doc: TokensDoc = { collections: [], variables: [] };
  const kt = toNative(doc, "compose", { textStyles: [{ name: "A", size: 12, font: "Inter" }, { name: "B", size: 13, font: "Inter" }, { name: "Inter Family", size: 14, font: "Other" }, { name: "C", size: 15, font: "Inter Family" }] }).text;
  check("[text] compose: each family once as a FontFamily parameter (FontFamily.Default), its styles read it; a style keeps its own name, the parameter gets a counter",
    (kt.match(/val interFamily2: FontFamily = FontFamily\.Default, \/\/ Inter\n/g) || []).length === 1 && (kt.match(/fontFamily = interFamily2,/g) || []).length === 2
    && kt.includes("val interFamily: TextStyle = TextStyle(") && kt.includes("val interFamilyFamily: FontFamily = FontFamily.Default, // Inter Family") && kt.includes("fontFamily = interFamilyFamily,")
    && kt.includes("val otherFamily: FontFamily") && kt.includes("val LocalTypographyTokens = staticCompositionLocalOf { TypographyTokens() }"));
}
{
  // names
  const doc = tokens({ collections: [{ name: "Typography", modes: ["M"], default: "M" }], variables: [{ name: "size", type: "FLOAT", collection: "Typography", values: { M: 4 } }] });
  const styles: TextStyle[] = [{ name: "Body", size: 12, key: "AAAA1111bbbb" }, { name: "body", size: 13, key: "CCCC2222dddd" }, { name: "Body ", size: 14 }, { name: "__proto__", size: 9, case: "constructor" }, { name: "constructor", size: 10 }];
  const r = PLATFORMS.map((p) => toNative(doc, p, { textStyles: styles }));
  const [kt, sw, da, ts] = r.map((x) => x.text);
  check("[names] a collection named Typography keeps TypographyTokens; the styles' type is TypographyTokens2 on every platform",
    /object TypographyTokens \{/.test(kt ?? "") && /class TypographyTokens2\(/.test(kt ?? "") && /public enum TypographyTokens2 \{/.test(sw ?? "") && /abstract final class TypographyTokens2 \{/.test(da ?? "") && /export const typographyTokens2 = \{/.test(ts ?? ""));
  check("[names] three styles on one identifier: the first keeps it, the next carries its key tag, one without a key a counter — each said",
    (kt ?? "").includes("val body: TextStyle") && (kt ?? "").includes("val body_cccc2222: TextStyle") && (kt ?? "").includes("val body2: TextStyle")
    && (r[0]?.warnings ?? []).filter((w) => /both spell "body" in TypographyTokens2/.test(w)).length === 2);
  check("[names] __proto__ / constructor as a style name or a case value cannot break any emitter", r.every((x) => /proto/.test(x.text) && /constructorToken|constructor/.test(x.text)));
}
{
  // a value bound to a variable: a warning only when that variable has more than one mode
  const doc = tokens({ collections: [{ name: "Scale", modes: ["S", "L"], default: "S" }, { name: "Fixed", modes: ["M"], default: "M" }],
    variables: [{ name: "fs/body", type: "FLOAT", collection: "Scale", values: { S: 14, L: 16 } }, { name: "fs/label", type: "FLOAT", collection: "Fixed", values: { M: 12 } }] });
  const w = toNative(doc, "compose", { textStyles: [{ name: "Body", size: 14, tokens: { fontSize: "fs/body" } }, { name: "Label", size: 12, tokens: { fontSize: "fs/label" } }] }).warnings;
  check("[bound] a style bound to a variable whose value differs between modes says the constant is one mode; one bound to a single-mode variable says nothing",
    w.some((x) => /text style "Body": bound to a variable whose value differs between modes \(fontSize → fs\/body\)/.test(x)) && !w.some((x) => /"Label"/.test(x)));
  const flat = tokens({ collections: [{ name: "Scale", modes: ["S", "L"], default: "S" }], variables: [{ name: "fs/same", type: "FLOAT", collection: "Scale", values: { S: 14, L: 14 } }] });
  // through an alias: a Light/Dark semantic whose modes both alias one brand variable that has two brand modes
  const chain = tokens({ collections: [{ name: "Sem", modes: ["Light", "Dark"], default: "Light" }, { name: "Brand", modes: ["A", "B"], default: "A" }, { name: "One", modes: ["M"], default: "M" }],
    variables: [{ name: "brand/fs", type: "FLOAT", collection: "Brand", values: { A: 14, B: 18 } }, { name: "sem/fs", type: "FLOAT", collection: "Sem", values: { Light: { aliasOf: "brand/fs" }, Dark: { aliasOf: "brand/fs" } } },
      { name: "one/fs", type: "FLOAT", collection: "One", values: { M: { aliasOf: "brand/fs" } } }, { name: "one/fixed", type: "FLOAT", collection: "One", values: { M: 12 } }] });
  const cw = toNative(chain, "compose", { textStyles: [{ name: "Via sem", size: 14, tokens: { fontSize: "sem/fs" } }, { name: "Via one", size: 14, tokens: { fontSize: "one/fs" } }, { name: "Fixed", size: 12, tokens: { fontSize: "one/fixed" } }] }).warnings;
  check("[bound] an alias chain counts: a variable whose modes alias one varying variable (and a single-mode alias of it) warns; a plain constant does not",
    cw.some((x) => /text style "Via sem": bound/.test(x)) && cw.some((x) => /text style "Via one": bound/.test(x)) && !cw.some((x) => /"Fixed"/.test(x)));
  // extended collections: an override with a different value is a switch; one equal to the base (or inherited) is not
  const ext = (over: number): TokensDoc => tokens({ collections: [{ name: "Base", modes: ["M"], default: "M" }, { name: "Brand", modes: ["M"], default: "M" }],
    variables: [{ name: "fs/x", type: "FLOAT", collection: "Base", values: { M: 14 }, extensions: [{ collection: "Brand", values: { M: over }, overrides: over === 14 ? [] : ["M"] }] }] });
  const extWarn = (over: number): boolean => toNative(ext(over), "compose", { textStyles: [{ name: "Ext", size: 14, tokens: { fontSize: "fs/x" } }] }).warnings.some((x) => /"Ext": bound/.test(x));
  check("[bound] an extended collection that overrides the value differently warns; one that inherits it (same value) does not", extWarn(18) && !extWarn(14));
  const hexes = tokens({ collections: [{ name: "Theme", modes: ["Light", "Dark"], default: "Light" }], variables: [{ name: "ink", type: "COLOR", collection: "Theme", values: { Light: "#000", Dark: "#000000ff" } }] });
  check("[bound] one colour spelled two ways (#000 / #000000ff) is one value: no warning",
    toNative(hexes, "compose", { effectStyles: [{ name: "Ink", effects: [{ type: "drop_shadow", color: "#000000", radius: 1, tokens: { color: "ink" } }] }] }).warnings.length === 0);
  // two collections named alike: the variable's own values decide, not a collection looked up by name
  const twin = tokens({ collections: [{ name: "Size", modes: ["S", "L"], default: "S" }, { name: "Size", modes: ["M"], default: "M" }],
    variables: [{ name: "size/body", type: "FLOAT", collection: "Size", values: { S: 14, L: 16 } }] });
  check("[bound] two collections share a name: the variable's own differing values still warn",
    toNative(twin, "compose", { textStyles: [{ name: "Twin", size: 14, tokens: { fontSize: "size/body" } }] }).warnings.some((x) => /"Twin": bound/.test(x)));
  check("[bound] bound to a multi-mode variable with the SAME value in every mode: nothing to say",
    toNative(flat, "compose", { textStyles: [{ name: "Same", size: 14, tokens: { fontSize: "fs/same" } }] }).warnings.length === 0);
}
{
  // without text styles the file is what it was
  const same = PLATFORMS.every((p) => toNative(ds, p).text === toNative(ds, p, { textStyles: [] }).text && !toNative(ds, p).text.includes("Typography"));
  check("[none] no text styles (or an empty list) → no typography type, no extra imports (Swift: no UIKit block)", same && !toNative(ds, "swiftui").text.includes("UIKit") && !toNative(ds, "compose").text.includes("ui.text"));
}

// ---------- effects ----------
console.log("native token files — effect styles:");
const fx = (styles: EffectStyle[], extra: Partial<TokensDoc> = {}): Record<(typeof PLATFORMS)[number], { text: string; warnings: string[] }> => {
  const doc: TokensDoc = { collections: [], variables: [], ...extra };
  const run = (p: (typeof PLATFORMS)[number]): { text: string; warnings: string[] } => toNative(doc, p, { effectStyles: styles });
  return { compose: run("compose"), swiftui: run("swiftui"), flutter: run("flutter"), "react-native": run("react-native") };
};
{
  const r = fx([{ name: "Card", effects: [{ type: "drop_shadow", color: "#00000040", offset: { x: 2, y: 4 }, radius: 8, spread: -1 }, { type: "inner_shadow", color: "#ffffff", offset: { x: 0, y: 1 }, radius: 0 }] }]);
  check("[fx] compose: drop shadows → List<Shadow> (radius = Figma's blur, colour ARGB, spread, DpOffset); inner ones → …Inner",
    r.compose.text.includes("val card: List<Shadow> = listOf(\n        Shadow(radius = 8.dp, color = Color(0x40000000), spread = -1.dp, offset = DpOffset(2.dp, 4.dp)),\n    )")
    && r.compose.text.includes("val cardInner: List<Shadow> = listOf(\n        Shadow(radius = 0.dp, color = Color(0xFFFFFFFF), spread = 0.dp, offset = DpOffset(0.dp, 1.dp)),")
    && r.compose.text.includes("import androidx.compose.ui.graphics.shadow.Shadow") && r.compose.text.includes("import androidx.compose.ui.unit.DpOffset"));
  check("[fx] flutter: BoxShadow(color, offset, blurRadius = Figma's radius, spreadRadius)",
    r.flutter.text.includes("static const List<BoxShadow> card = [\n    BoxShadow(color: Color(0x40000000), offset: Offset(2, 4), blurRadius: 8, spreadRadius: -1),\n  ];") && r.flutter.text.includes("import 'package:flutter/material.dart';"));
  check("[fx] swiftui: ShadowToken keeps Figma's values; .style halves the radius (SwiftUI's shadow radius ≈ ½ Figma's blur)",
    r.swiftui.text.includes("ShadowToken(color: Color(.sRGB, red: 0, green: 0, blue: 0, opacity: 0.251), radius: 8, x: 2, y: 4, spread: -1, inner: false)")
    && r.swiftui.text.includes("inner: true)") && r.swiftui.text.includes(".inner(color: color, radius: radius / 2, x: x, y: y) : .drop(color: color, radius: radius / 2, x: x, y: y)"));
  check("[fx] react-native: boxShadow objects, inset: true on the inner one",
    r["react-native"].text.includes(`card: [{ offsetX: 2, offsetY: 4, blurRadius: 8, spreadDistance: -1, color: "#00000040" }],`)
    && r["react-native"].text.includes(`cardInner: [{ offsetX: 0, offsetY: 1, blurRadius: 0, spreadDistance: 0, color: "#ffffff", inset: true }],`));
  check("[fx] no warnings for plain shadows", PLATFORMS.every((p) => r[p].warnings.length === 0));
  // Several shadows: Figma paints its last effect on top. React Native's boxShadow paints its first on top, as CSS
  // does, so that list is reversed (drop and inner each); the other files keep Figma's order.
  const two = fx([{ name: "Lift", effects: [
    { type: "drop_shadow", color: "#111111", radius: 1 }, { type: "inner_shadow", color: "#333333", radius: 3 },
    { type: "drop_shadow", color: "#222222", radius: 2 }, { type: "inner_shadow", color: "#444444", radius: 4 }] }]);
  /** The order the shadows of the member that starts at `member` are written in, by their blur radius (1 to 4). */
  const orderOf = (text: string, member: RegExp): string => {
    const at = member.exec(text);
    if (!at) return "no such member";
    const rest = text.slice(at.index + at[0].length);
    const end = rest.search(/\n\s*(?:\/\*\*|\/\/|\}|\)\s*$|val |static |public )/m);
    return [...rest.slice(0, end < 0 ? undefined : end).matchAll(/(?:blurRadius: |radius = |radius: )(\d)/g)].map((m) => m[1] ?? "?").join("");
  };
  const rn = two["react-native"].text;
  check(`[fx] react-native: two drop shadows are written last first, and two inner ones too (${orderOf(rn, /\blift: \[/)} / ${orderOf(rn, /\bliftInner: \[/)})`,
    orderOf(rn, /\blift: \[/) === "21" && orderOf(rn, /\bliftInner: \[/) === "43" && /in reverse of Figma's list/.test(rn));
  check(`[fx] compose and flutter keep Figma's order, last on top (${orderOf(two.compose.text, /val lift: List<Shadow> = listOf\(/)} / ${orderOf(two.flutter.text, /List<BoxShadow> lift = \[/)})`,
    orderOf(two.compose.text, /val lift: List<Shadow> = listOf\(/) === "12" && orderOf(two.compose.text, /val liftInner: List<Shadow> = listOf\(/) === "34" && orderOf(two.flutter.text, /List<BoxShadow> lift = \[/) === "12");
  check(`[fx] swiftui keeps Figma's order too (${orderOf(two.swiftui.text, /static let lift: \[ShadowToken\] = \[/)})`, orderOf(two.swiftui.text, /static let lift: \[ShadowToken\] = \[/) === "12");
}
{
  const r = fx([{ name: "Glass", effects: [{ type: "background_blur", radius: 30 }, { type: "layer_blur", radius: 4 }, { type: "layer_blur", radius: 9 }] }]);
  check("[fx] blurs are Figma's value verbatim, as …Blur / …BackgroundBlur; a second layer blur is dropped with a warning naming the kept one",
    r.compose.text.includes("val glassBlur: Dp = 4.dp") && r.compose.text.includes("val glassBackgroundBlur: Dp = 30.dp") && r.flutter.text.includes("static const double glassBlur = 4;")
    && r.swiftui.text.includes("public static let glassBackgroundBlur: CGFloat = 30") && r["react-native"].text.includes("glassBlur: 4,")
    && r.compose.warnings.some((w) => /"Glass": a second layer blur — the first \(4\) is kept/.test(w)));
  check("[fx] a file with blurs only: no ShadowToken type is needed but the effects type is there", r.swiftui.text.includes("public enum EffectTokens {"));
  check("[fx] blurs only: Flutter imports no material (a double needs none; an unused import is a dart analyze warning), Compose no Shadow / DpOffset",
    !r.flutter.text.includes("package:flutter/material.dart") && !r.compose.text.includes("graphics.shadow.Shadow") && !r.compose.text.includes("DpOffset"));
}
{
  const r = fx([{ name: "Odd", effects: [{ type: "noise", density: 1 }, { type: "layer_blur", radius: 10, blurType: "progressive" }, { type: "drop_shadow", color: "nope", radius: 2 }, { type: "glass", radius: 3 }] }]);
  check("[fx] noise / glass, a progressive blur and an unreadable colour: each left out with its own warning; the style, empty, is said too — no member",
    !r.compose.text.includes("EffectTokens") && ["noise effect", "progressive layer blur", "no readable colour", "glass effect", "no shadow or blur"].every((k) => r.compose.warnings.some((w) => w.includes(k))));
}
{
  const doc = tokens({ collections: [{ name: "Mode", modes: ["Light", "Dark"], default: "Light" }], variables: [{ name: "shadow", type: "COLOR", collection: "Mode", values: { Light: "#0003", Dark: "#000a" } }] });
  const w = toNative(doc, "compose", { effectStyles: [{ name: "Lift", effects: [{ type: "drop_shadow", color: "#00000033", radius: 4, tokens: { color: "shadow" } }] }] }).warnings;
  check("[fx] a shadow colour bound to a Light/Dark variable: the constant is one mode, said", w.some((x) => /effect style "Lift" \(a drop shadow\): bound to a variable whose value differs between modes/.test(x)));
  const named = toNative(tokens({ collections: [{ name: "Effect", modes: ["M"], default: "M" }], variables: [{ name: "x", type: "FLOAT", collection: "Effect", values: { M: 1 } }] }), "compose", { effectStyles: [{ name: "A", effects: [{ type: "layer_blur", radius: 2 }] }] }).text;
  check("[fx] a collection named Effect keeps EffectTokens; the effects type is EffectTokens2", named.includes("object EffectTokens {") && named.includes("object EffectTokens2 {"));
  const same = PLATFORMS.every((p) => toNative(ds, p, { textStyles }).text === toNative(ds, p, { textStyles, effectStyles: [] }).text);
  check("[fx] no effect styles → no effects type, nothing else changes", same && !toNative(ds, "compose", { textStyles }).text.includes("DpOffset"));
}

// ---------- Material 3 colour schemes (Compose) ----------
console.log("native token files — Material 3 colour schemes (Compose):");
type V = { name: string; type: "COLOR"; collection: string; values: Record<string, string>; key?: string };
const roles = (collection: string, names: string[], modes: string[], prefix = "Schemes/"): V[] =>
  names.map((n, i) => ({ name: prefix + n, type: "COLOR", collection, values: Object.fromEntries(modes.map((m, j) => [m, `#${String(10 + i).padStart(2, "0")}${j ? "ff" : "00"}aa`])) }));
const CORE = ["Primary", "On Primary", "Surface", "On Surface"];
const m3 = (collections: Array<{ name: string; modes: string[] }>, variables: V[]): { text: string; warnings: string[] } =>
  toNative(tokens({ collections: collections.map((c) => ({ ...c, default: c.modes[0] ?? "" })), variables }), "compose");
const noScheme = (t: string): boolean => !t.includes("ColorScheme(") && !t.includes("material3");
{
  const g = toNative(ds, "compose", { textStyles, effectStyles });
  check("[m3] the fixture: Light/Dark schemes read each mode's instance; a non-role colour (Brand Accent) is not a role; Primary Fixed is named as left out",
    g.text.includes("val LightColorScheme: ColorScheme = lightColorScheme(\n    primary = SchemesTokensLight.schemesPrimary,") && g.text.includes("    onSurface = SchemesTokensDark.schemesOnSurface,")
    && g.text.includes("    inverseOnSurface = SchemesTokensLight.schemesInverseOnSurface,") && !/= SchemesTokens\w+\.schemesBrandAccent/.test(g.text)
    && g.text.includes("// Not written: Schemes/Primary Fixed") && g.text.includes("9 of 36 roles from it") && g.text.includes("Needs androidx.compose.material3 1.2")
    && g.text.includes("import androidx.compose.material3.lightColorScheme") && g.text.includes("if (isSystemInDarkTheme()) DarkColorScheme else LightColorScheme"));
  check("[m3] only Compose writes a scheme; the other platforms neither write nor warn about one",
    (["swiftui", "flutter", "react-native"] as const).every((p) => { const r = toNative(ds, p, { textStyles, effectStyles }); return !/(light|dark)ColorScheme/.test(r.text) && !r.warnings.some((w) => /Material 3/.test(w)); }));
}
{
  const r = m3([{ name: "Colors", modes: ["Light"] }], roles("Colors", CORE, ["Light"]));
  check("[m3] a single-mode collection whose mode is Light: lightColorScheme only, reading the object's fields",
    r.text.includes("val LightColorScheme: ColorScheme = lightColorScheme(\n    primary = ColorsTokens.schemesPrimary,") && !r.text.includes("darkColorScheme") && r.text.includes("MaterialTheme(colorScheme = LightColorScheme)") && !r.text.includes("Needs androidx.compose.material3 1.2"));
  const lower = m3([{ name: "C", modes: ["light", "dark", "Light high contrast"] }], roles("C", CORE, ["light", "dark", "Light high contrast"]));
  check("[m3] modes are matched by name (case aside); a third mode (Light high contrast) is not a scheme", lower.text.includes("lightColorScheme(") && lower.text.includes("darkColorScheme(") && (lower.text.match(/ColorScheme = /g) || []).length === 2);
}
{
  const missing = m3([{ name: "Theme", modes: ["Light", "Dark"] }], roles("Theme", ["Primary", "On Primary", "Surface"], ["Light", "Dark"]));
  check("[m3] no onSurface: no scheme, a warning naming what is missing", noScheme(missing.text) && missing.warnings.some((w) => /collection "Theme": it has no onSurface/.test(w)));
  const groups = m3([{ name: "Theme", modes: ["Light", "Dark"] }], [...roles("Theme", ["Primary", "On Primary"], ["Light", "Dark"]), ...roles("Theme", ["Surface", "On Surface"], ["Light", "Dark"], "Text/")]);
  check("[m3] role names under two groups (Schemes/…, Text/…): no scheme, said", noScheme(groups.text) && groups.warnings.some((w) => /different groups \("Schemes\/…", "Text\/…"\)/.test(w)));
  const twice = m3([{ name: "Theme", modes: ["Light", "Dark"] }], [...roles("Theme", CORE, ["Light", "Dark"]), { name: "Schemes/primary", type: "COLOR", collection: "Theme", values: { Light: "#000000", Dark: "#ffffff" } }]);
  check("[m3] a role spelled by two tokens (Primary, primary): no scheme, both named", noScheme(twice.text) && twice.warnings.some((w) => /primary: Schemes\/Primary and Schemes\/primary/.test(w)));
  const dayNight = m3([{ name: "Theme", modes: ["Day", "Night"] }], roles("Theme", CORE, ["Day", "Night"]));
  check("[m3] modes Day/Night: which is light is not guessed — no scheme, said", noScheme(dayNight.text) && dayNight.warnings.some((w) => /no mode is named Light or Dark \(Day, Night\)/.test(w)));
  const two = m3([{ name: "A", modes: ["Light", "Dark"] }, { name: "B", modes: ["Light", "Dark"] }], [...roles("A", CORE, ["Light", "Dark"]), ...roles("B", CORE, ["Light", "Dark"])]);
  check("[m3] two collections that both qualify: no scheme, both named", noScheme(two.text) && two.warnings.some((w) => /2 collections map onto its roles \("A", "B"\)/.test(w)));
  const plain = m3([{ name: "Theme", modes: ["Light", "Dark"] }], roles("Theme", ["Primary", "Background"], ["Light", "Dark"], ""));
  check("[m3] an ordinary theme with a Primary and a Background (two role names): no scheme and no warning", noScheme(plain.text) && !plain.warnings.some((w) => /Material 3/.test(w)));
  const palette = m3([{ name: "Primitives", modes: ["Mode 1"] }], roles("Primitives", ["Primary", "Secondary", "Tertiary", "Error"], ["Mode 1"], "Brand/"));
  check("[m3] a single-mode palette with Brand/Primary … Error (no onPrimary/surface): no scheme and no warning on every run", noScheme(palette.text) && palette.warnings.length === 0);
  const four = m3([{ name: "Theme", modes: ["Light", "Dark"] }], roles("Theme", CORE, ["Light", "Dark"]));
  check("[m3] written from only the 4 required roles: a warning names how many roles keep Material's baseline (32), not just a file comment",
    four.text.includes("lightColorScheme(") && four.warnings.some((w) => /with 4 of 36 roles; the other 32 keep Material's baseline colours \(primaryContainer,/.test(w)));
  const textGroups = m3([{ name: "Theme", modes: ["Light", "Dark"] }], [...roles("Theme", ["Primary", "Secondary"], ["Light", "Dark"], "Text/"), ...roles("Theme", ["Primary", "Secondary"], ["Light", "Dark"], "Background/"), ...roles("Theme", ["Primary"], ["Light", "Dark"], "Border/")]);
  const flat = m3([{ name: "Theme", modes: ["Light", "Dark"] }], roles("Theme", ["Primary", "Secondary", "Background", "Surface", "Error"], ["Light", "Dark"], ""));
  check("[m3] ordinary Light/Dark themes (Text/Primary, Background/Primary…; flat Primary, Secondary, Background, Surface, Error) — no on-colour role: no scheme and no warning",
    noScheme(textGroups.text) && noScheme(flat.text) && textGroups.warnings.length === 0 && flat.warnings.length === 0);
  const allButScrim = m3([{ name: "Theme", modes: ["Light", "Dark"] }], roles("Theme", ["Primary", "On Primary", "Primary Container", "On Primary Container", "Inverse Primary", "Secondary", "On Secondary",
    "Secondary Container", "On Secondary Container", "Tertiary", "On Tertiary", "Tertiary Container", "On Tertiary Container", "Background", "On Background", "Surface", "On Surface", "Surface Variant",
    "On Surface Variant", "Surface Tint", "Inverse Surface", "Inverse On Surface", "Error", "On Error", "Error Container", "On Error Container", "Outline", "Outline Variant", "Surface Bright",
    "Surface Container", "Surface Container High", "Surface Container Highest", "Surface Container Low", "Surface Container Lowest", "Surface Dim"], ["Light", "Dark"]));
  check("[m3] the baseline warning names surfaceContainer… as an example only when one of those is left at the baseline",
    allButScrim.warnings.some((w) => /35 of 36 roles; the other 1 keep Material's baseline colours \(scrim\)/.test(w) && !/navigation bars/.test(w))
    && four.warnings.some((w) => /cards and navigation bars read surfaceContainer/.test(w)));
  check("[m3] imports in order: material3 before runtime, ColorScheme, darkColorScheme, lightColorScheme",
    /import androidx\.compose\.material3\.ColorScheme\nimport androidx\.compose\.material3\.darkColorScheme\nimport androidx\.compose\.material3\.lightColorScheme\nimport androidx\.compose\.runtime\.Immutable\n/.test(four.text));
}

// ---------- #291: two plain collections with one name ----------
console.log("native token files — plain collections that share a name:");
{
  type Vars = NonNullable<TokensDoc["variables"]>;
  type Cols = NonNullable<TokensDoc["collections"]>;
  const len = (name: string, key: string, collectionKey: string | undefined, values: Vars[number]["values"], collection = "Spacing"): Vars[number] =>
    ({ name, key, type: "FLOAT", tier: "primitive", scopes: ["GAP"], collection, ...(collectionKey ? { collectionKey } : {}), values });
  const rn = (collections: Cols, variables: Vars) => toNative({ collections, variables }, "react-native");
  // each exported object's (or interface's) text by name
  const types = (text: string): Record<string, string> => Object.fromEntries([...text.matchAll(/^export (?:const|interface) (\w+)[^{\n]*\{\n([\s\S]*?)^\}/gm)].map((m) => [m[1] ?? "", m[2] ?? ""]));
  const one: Cols[number] = { name: "Spacing", key: "c1", modes: ["M"], default: "M", theming: false };
  const two: Cols[number] = { name: "Spacing", key: "c2", modes: ["D", "T"], default: "D", theming: false };
  const vars = [len("gap/a", "aaaaaaaa1", "c1", { M: 4 }), len("gap/a", "bbbbbbbb1", "c2", { D: 8, T: 6 }), len("only/one", "cccccccc1", "c1", { M: 1 }), len("only/two", "dddddddd1", "c2", { D: 2, T: 3 })];

  for (const p of PLATFORMS) {
    const n = toNative({ collections: [one, two], variables: vars }, p);
    const at = n.text.search(/[sS]pacingTokens2/);
    const first = n.text.slice(0, at), second = n.text.slice(at);
    check(`[same name] ${p}: each type holds its own collection's tokens only`,
      at > 0 && first.includes("onlyOne") && !first.includes("onlyTwo") && second.includes("onlyTwo") && !second.includes("onlyOne"));
    check(`[same name] ${p}: a name both collections have needs no key suffix and no warning`, !/gapA_/.test(n.text) && /\bgapA\b/.test(first) && /\bgapA\b/.test(second) && n.warnings.length === 0);
  }
  const both = types(rn([one, two], vars).text);
  check("[same name] the values are each collection's own", /gapA: 4,/.test(both.spacingTokens ?? "") && /d: \{\n\s+gapA: 8,/.test(both.spacingTokens2 ?? "") && /t: \{\n\s+gapA: 6,/.test(both.spacingTokens2 ?? ""));

  const clash = rn([one, two], [...vars, len("gap/a", "eeeeeeee1", "c1", { M: 5 })]);
  check("[same name] two different variables of one name INSIDE a collection still carry their keys, the other collection's does not",
    /gapA_aaaaaaaa: 4,/.test(types(clash.text).spacingTokens ?? "") && /gapA_eeeeeeee: 5,/.test(types(clash.text).spacingTokens ?? "") && !/gapA_/.test(types(clash.text).spacingTokens2 ?? "")
    && clash.warnings.length === 1 && /2 different variables fold onto "gapA" in SpacingTokens and DIFFER/.test(clash.warnings[0] ?? ""));

  // nothing says whose a variable is: it stays in both, as before
  for (const [what, key] of [["no collectionKey (an older export)", undefined], ["a collectionKey neither collection has", "c9"]] as const) {
    const t = types(rn([one, two], [...vars, len("old", "ffffffff1", key, { M: 9 })]).text);
    check(`[same name] a variable with ${what} is in both types, not lost`, /old: 9,/.test(t.spacingTokens ?? "") && /old: 9,/.test(t.spacingTokens2 ?? "") && !/onlyTwo/.test(t.spacingTokens ?? ""));
  }
  const bare = ({ key: _, ...c }: Cols[number]): Cols[number] => c;
  const allOld = types(rn([bare(one), bare(two)], vars.map(({ collectionKey: _, ...v }) => v)).text);
  check("[same name] an export with no collection keys at all: every variable in both types", [allOld.spacingTokens, allOld.spacingTokens2].every((x) => /onlyOne/.test(x ?? "") && /onlyTwo/.test(x ?? "")));
  const half = types(rn([one, bare(two)], [...vars, len("old", "ffffffff1", undefined, { M: 9 })]).text);
  check("[same name] one collection without a key: it holds the variables whose key the other has not; a keyless variable is in both",
    !/onlyTwo/.test(half.spacingTokens ?? "") && /onlyTwo/.test(half.spacingTokens2 ?? "") && !/onlyOne/.test(half.spacingTokens2 ?? "") && /old/.test(half.spacingTokens ?? "") && /old/.test(half.spacingTokens2 ?? ""));

  const empty = rn([one, two], vars.filter((v) => v.collectionKey === "c2"));
  check("[same name] a collection with no variable gets no type, and the other keeps its name (SpacingTokens2)", !("spacingTokens" in types(empty.text)) && /onlyTwo/.test(types(empty.text).spacingTokens2 ?? ""));

  // a brand of the same name beside the two: it holds what it extends, and neither plain collection holds its values
  const brand: Cols[number] = { name: "Spacing", key: "x1", modes: ["M"], default: "M", theming: false, extended: true, parent: "Spacing", parentKey: "c1" };
  const ext = [{ collection: "Spacing", collectionKey: "x1", values: { M: 40 }, overrides: ["M"] }];
  const branded = types(rn([one, two, brand], vars.map((v) => v.name === "gap/a" && v.collectionKey === "c1" ? { ...v, extensions: ext } : v)).text);
  check("[same name] with a brand of that name too: three types, each with its own values",
    /gapA: 4,/.test(branded.spacingTokens ?? "") && /gapA: 8,/.test(branded.spacingTokens2 ?? "") && /gapA: 40,/.test(branded.spacingTokens3 ?? "") && !/onlyTwo/.test(branded.spacingTokens3 ?? ""));

  // type names are what they were before the split, whichever twin is left without a type
  const noMode = types(rn([{ ...one, modes: [] }, two], [len("a", "k1", "c1", {}), len("b", "k2", "c2", { D: 8, T: 8 })]).text);
  check("[same name] a collection with no mode to read gets no type, and the other keeps its name", !("spacingTokens" in noMode) && /b: 8,/.test(noMode.spacingTokens2 ?? ""));
  const emptyFirst = types(rn([one, { ...brand, parentKey: "c2" }, two], [{ ...len("b", "k2", "c2", { D: 8, T: 8 }), extensions: ext }]).text);
  check("[same name] an empty collection beside a brand of its name takes no type name (as before)", /b: 40,/.test(emptyFirst.spacingTokens ?? "") && /b: 8,/.test(emptyFirst.spacingTokens2 ?? "") && !("spacingTokens3" in emptyFirst));

  const typo = (c: Cols[number]): Cols[number] => ({ ...c, name: "Typography" });
  const styled = toNative({ collections: [typo(one), typo(two)], variables: [len("size", "k1", "c2", { D: 12, T: 12 }, "Typography")] }, "react-native", { textStyles: [{ name: "Body", size: 16 }] });
  check("[same name] the text styles' type does not take the name an empty collection left", /export const typographyTokens3 = \{\n[^}]*body:/.test(styled.text) && !/\btypographyTokens\b/.test(styled.text));

  // a unique name asks for no key: a stale or missing collectionKey changes nothing
  const unique = types(rn([one], [len("a", "k1", "c1", { M: 1 }), len("b", "k2", "gone", { M: 2 }), len("c", "k3", undefined, { M: 3 })]).text);
  check("[unique name] every variable of that name is in the type, whatever its collectionKey", /a: 1,[\s\S]*b: 2,[\s\S]*c: 3,/.test(unique.spacingTokens ?? ""));
}

report();

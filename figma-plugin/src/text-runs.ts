// Mixed-format text (#186): a text's runs (the read's `runs`, bridge/src/tree-spec.ts TreeRun) set range by range on a text
// whose characters, node font and node text style are already in place — a createTree TEXT (tree.ts finish) or a patch's
// `runs` (patch.ts setFields). The runs were checked whole before the batch ran (tree-spec.ts runsShape, runFieldProblems, runProblems),
// and the fonts of the runs without a text style, the runs' text styles and their colour variables resolved and loaded
// with the rest of the batch's names.
//
// Order: each run's own text style first (setRangeTextStyleIdAsync replaces the range's formatting), then each run's
// fields over it, then each paragraph's list, nesting and first line's indent (a paragraph-wide setting in Figma: runParagraphs says which
// run gives it). Over a text style a run sets its decoration, link and paint, which Figma keeps the style through (seen
// live, #186: TEXT_DECORATION and HYPERLINK overrides; a paint is no style's), and its weight (a font of the style's
// family), which takes the range out of its style (seen live: a plugin's range font is no SEMANTIC_WEIGHT override);
// the reply warns of that when it is set. A style's size, family, line height, spacing or case would take the range out of its style
// too, so those fields set nothing there (checkTree warned).
//
// Plugin API facts this leans on (@figma/plugin-typings):
//   * Every setRange* needs the fonts of its range loaded; setRangeFontName needs the new font loaded too.
//   * setRangeListOptions / setRangeIndentation / setRangeParagraphIndent apply to the whole paragraph holding the range.
//   * A text's `hyperlink` set on the node itself is not an override of its style; set through setRangeHyperlink on a
//     styled range it is (seen live), which is what a link on part of a styled text is.
//   * A list item's nesting starts at 1 (seen live: no indent, 0 and 1 render alike); 2 nests it one level.
import { placeRuns, runParagraphs, fontOf, type TreeFont, type TreeRun, type TreeRunFont } from "../../bridge/src/tree-spec.ts";
import { setFills } from "./util";
import { quoteList } from "../../bridge/src/name-match.ts";
import { fontReady, loadFontAgain } from "./fonts";

/** What applying runs said that the reply's warnings carry (a weight that took a run out of its text style), until the
 *  batch takes them (writes.ts, after each op). */
let said: string[] = [];
export function takeRunWarnings(): string[] {
  const out = said;
  said = [];
  return out;
}

/** What applying runs needs from the batch: the names it resolved, a raw paint, and the check run after every await
 *  (the text still in the document, "Allow edits" still on). */
export interface RunDeps {
  textStyle(ref: string): TextStyle;
  variable(ref: string): Variable;
  paint(color: string): SolidPaint;
  still(): void;
  /** the fonts of the runs without a text style were loaded with the batch (a tree spec's always are; a patch's unless
   *  a variable edit earlier in the batch left them to apply time): no await for them here */
  loaded: boolean;
  /** called right before each await (a patch's: card-guard.ts asLeft) */
  leaving?(): void;
  /** how an error names the runs ("set.runs" for a patch; "runs" when absent) */
  runsAt?: string;
}

export const LINE_HEIGHT = (v: NonNullable<TreeFont["lineHeight"]>): LineHeight =>
  v.unit === "auto" || v.value === undefined ? { unit: "AUTO" } : { unit: v.unit === "px" ? "PIXELS" : "PERCENT", value: v.value };
export const LETTER_SPACING = (v: NonNullable<TreeFont["letterSpacing"]>): LetterSpacing => ({ unit: v.unit === "px" ? "PIXELS" : "PERCENT", value: v.value });
export const TEXT_CASE = (v: NonNullable<TreeFont["case"]>): TextCase =>
  v === "small_caps" ? "SMALL_CAPS" : v === "small_caps_forced" ? "SMALL_CAPS_FORCED" : v === "upper" ? "UPPER" : v === "lower" ? "LOWER" : "TITLE";
export const DECORATION = (v: NonNullable<TreeRunFont["decoration"]>): TextDecoration => (v === "underline" ? "UNDERLINE" : v === "none" ? "NONE" : "STRIKETHROUGH");

/** A run's font as Figma names it, over the node's: the family and weight a run leaves out are the node's. */
export function runFontName(f: TreeRunFont, node: TreeFont | undefined): FontName {
  const family = f.family !== undefined ? f.family : node && node.family;
  const weight = f.weight !== undefined ? f.weight : node && node.weight;
  const name = fontOf({ ...(family !== undefined ? { family } : {}), ...(weight !== undefined ? { weight } : {}) });
  // An axis setting is the run's own: a run naming another family or weight does not take the node's axes along.
  const vs = f.variationSettings;
  return vs && Object.keys(vs).length ? { family: name.family, style: name.weight, variationSettings: vs } : { family: name.family, style: name.weight };
}

/** An axis of `vs` the family does not define (Figma throws when the font is set), said at `at`; null when none. */
export function axisProblem(vs: Record<string, number> | undefined, family: string, at: string): string | null {
  if (!vs || !Object.keys(vs).length) return null;
  let axes: string[] | null;
  try { axes = figma.getFontFamilyVariationAxes(family); } catch { axes = null; }
  const unknown = Object.keys(vs).filter((k) => !axes || axes.indexOf(k) < 0);
  if (!unknown.length) return null;
  return at + ".font.variationSettings: " + (axes ? "'" + family + "' has no axis " + quoteList(unknown) + "; its axes are " + quoteList(axes) : "'" + family + "' is not a variable font, so it has no axes to set");
}

/** A run's paint: its colour (raw), bound to its colour variable when it names one. Null when it sets neither. */
function runPaint(r: TreeRun, d: RunDeps): SolidPaint | null {
  const fills = r.tokens && r.tokens.fills;
  const ref = typeof fills === "string" ? fills : Array.isArray(fills) ? fills[0] : undefined;
  const color = r.font && r.font.color;
  if (ref === undefined && color === undefined) return null;
  const p = d.paint(color !== undefined ? color : "#000000");
  return ref === undefined ? p : figma.variables.setBoundVariableForPaint(p, "color", d.variable(ref));
}

/**
 * Set `runs` on the text `t`, whose characters are the runs joined: over `nodeFont` (the spec's, a plain text) or the
 * text style `nodeStyle` the node already has. `d.still` is called after every await; a font a styled run's weight names
 * that does not load throws (the op fails and the batch is put back).
 */
export async function applyRuns(t: TextNode, runs: readonly TreeRun[], nodeFont: TreeFont | undefined, nodeStyle: TextStyle | null, d: RunDeps, reset = false): Promise<void> {
  const placed = placeRuns(runs);
  const len = t.characters.length;
  /** the fonts loaded here, once each */
  const loadedHere = new Set<string>();
  // A patch's text took its first character's link and list along with its formatting: the runs say all of them, so a
  // link or list a run leaves out is none (a new text starts with none).
  if (reset && len) {
    if (t.hyperlink !== null) t.hyperlink = null;
    t.setRangeListOptions(0, len, { type: "NONE" });
    t.setRangeIndentation(0, len, 0);
    t.setRangeParagraphIndent(0, len, 0);
  }
  // Each run's own text style, before anything is set over it.
  for (const { run, start, end } of placed) {
    if (run.textStyle === undefined) continue;
    const style = d.textStyle(run.textStyle);
    if (d.leaving) d.leaving();
    await t.setRangeTextStyleIdAsync(start, end, style.id);
    d.still();
  }
  for (const { run, start, end, index } of placed) {
    const f = run.font || {};
    const style = run.textStyle !== undefined ? d.textStyle(run.textStyle) : nodeStyle;
    if (style) {
      // Over a style: its weight in the style's family, its decoration — each only when it differs from the style's. A
      // weight set from a plugin takes the range out of its style (seen live, #186: no SEMANTIC_WEIGHT override, unlike
      // ⌘B in the editor); said in the reply's warnings below. A decoration keeps the style (TEXT_DECORATION override).
      if (f.weight !== undefined && f.weight !== style.fontName.style) {
        const font: FontName = { family: style.fontName.family, style: f.weight };
        const key = font.family + "|" + font.style;
        if (!loadedHere.has(key) && !fontReady(font)) {
          if (d.leaving) d.leaving();
          const failed = !(await loadFontAgain(font));
          d.still();
          if (failed) throw new Error("font '" + font.family + " " + font.style + "' (runs[" + index + "].font.weight over the text style '" + style.name + "') is not available in this file");
          loadedHere.add(key);
        }
        t.setRangeFontName(start, end, font);
        said.push("'" + t.name + "' runs[" + index + "]: `font.weight` '" + f.weight + "' over the text style '" + style.name + "' took those characters out of the style (Figma keeps no weight override a plugin sets); to keep them in the design system, give the run a text style with that weight (`textStyle`)");
      }
      // A run with a `font` says its decoration whole, as the read writes it (none left out): one it leaves out is the
      // style's, so a patch's first-character underline does not carry onto it — or none when the run's read
      // `textStyleOverrides` names TEXT_DECORATION (the read leaves a cleared underline out and marks the override).
      const cleared = (run.textStyleOverrides || []).some((o) => o.toUpperCase() === "TEXT_DECORATION");
      const deco = f.decoration !== undefined ? DECORATION(f.decoration) : !run.font ? undefined : cleared ? "NONE" : style.textDecoration;
      if (deco !== undefined && t.getRangeTextDecoration(start, end) !== deco) t.setRangeTextDecoration(start, end, deco);
    } else {
      if (f.family !== undefined || f.weight !== undefined || f.variationSettings !== undefined) {
        // Loaded with the batch's fonts already, unless a patch's fonts were left to apply time: loaded here then (each
        // await is slow in a background Figma, so none is made for a font the batch has).
        const font = runFontName(f, nodeFont);
        // Its axes against the family it is set in, before the range is set: checked with the batch already, unless the
        // fonts were left to apply time (a patch after a variable edit), when the run's family is known only here.
        const axis = axisProblem(font.variationSettings, font.family, (d.runsAt || "runs") + "[" + index + "]");
        if (axis !== null) throw new Error(axis);
        const key = font.family + "|" + font.style;
        if (!d.loaded && !loadedHere.has(key) && !fontReady(font)) {
          if (d.leaving) d.leaving();
          const failed = !(await loadFontAgain({ family: font.family, style: font.style }));
          d.still();
          if (failed) throw new Error("font '" + font.family + " " + font.style + "' (runs[" + index + "].font) is not available in this file");
          loadedHere.add(key);
        }
        t.setRangeFontName(start, end, font);
      }
      if (f.size !== undefined) t.setRangeFontSize(start, end, f.size);
      if (f.lineHeight) t.setRangeLineHeight(start, end, LINE_HEIGHT(f.lineHeight));
      // A run with a `font` says its spacing, case and decoration whole, as the read writes them (each left out at its
      // default): one it leaves out is the default, not the node's (the read's node font is its first run's, so a text
      // opening on an underlined link would underline the rest). A run with no `font` keeps the node's.
      if (run.font) {
        t.setRangeLetterSpacing(start, end, f.letterSpacing ? LETTER_SPACING(f.letterSpacing) : { unit: "PERCENT", value: 0 });
        t.setRangeTextCase(start, end, f.case ? TEXT_CASE(f.case) : "ORIGINAL");
        t.setRangeTextDecoration(start, end, f.decoration ? DECORATION(f.decoration) : "NONE");
      }
    }
    const p = runPaint(run, d);
    // A run over the whole text sets the node's own fills: a bound colour keeps its opacity only there (seen live, #177:
    // every range setter drops it; checkTree warns about a part-text run that has one).
    if (p && start === 0 && end === len) setFills(t, [p]);
    else if (p) t.setRangeFills(start, end, [p]);
    if (run.href !== undefined) {
      const link: HyperlinkTarget = { type: "URL", value: run.href };
      // The whole text: the node's own setter (no override of its style), as the read's uniform `href` is.
      if (start === 0 && end === len) t.hyperlink = link; else t.setRangeHyperlink(start, end, link);
    }
  }
  for (const p of runParagraphs(runs)) {
    if (p.list !== undefined) t.setRangeListOptions(p.start, p.end, { type: p.list === "ordered" ? "ORDERED" : "UNORDERED" });
    if (p.indent !== undefined) t.setRangeIndentation(p.start, p.end, p.indent);
    // (up to its line break: a range that holds that indents the paragraph after it too, seen live)
    if (p.paragraphIndent !== undefined) t.setRangeParagraphIndent(p.start, p.end - (p.end > p.start + 1 && t.characters[p.end - 1] === "\n" ? 1 : 0), p.paragraphIndent);
  }
}

// tree-spec.ts — the tree spec a `createTree` write carries: one nested document for a whole screen
// (docs/write-plane-spec.md decisions 1, 4, 5, 13, 14, 15, 20).
//
// Design-system references (decision 5): a node may be an INSTANCE of a named component with property values
// (`component`, `props`), a paint or a bindable number may name a variable (`fills[].tokens.color`, `tokens`), and a
// text may name a text style (`styles.text`), a frame or text a paint style for its fills or strokes (`styles.fill`,
// `styles.stroke`: the style's paints replace the node's own) and an effect style for its shadows and blurs
// (`styles.effect`, replacing its `effects`), each in the read export's own fields. This module checks their shape and
// lists every name a spec uses (`TreeSummary.refs`); only the file can say what a name resolves to, so the plugin
// resolves them (figma-plugin/src/tree-refs.ts) before the batch runs. A raw value where a reference could stand is
// counted as `unbound`.
//
// The spec is the read export run backwards: a node uses the field names and values of an IrNode
// (doc-types.ts) with defaults omitted, carries no ids and no parent references, and may give itself a
// `handle` (the only nodes whose ids the reply returns). This module is the ONE check of a spec, read by
// all three readers of the write-op table (commands.ts WRITE_OPS): figma_write's dry run, the wire check
// a `write` passes in the plugin's handleBridge, and the plugin's applyWrites — so a spec the dry run calls
// valid is one the plugin builds, and one it refuses is refused before the file is touched.
//
// The decision per read field is a Record over the read type (`keyof IrNode`, `keyof LayoutSpec`,
// `keyof FontSpec`, `keyof Strokes`), so a field added to the read export fails to compile here until
// someone decides whether a write can set it. A read field a write cannot set is refused BY NAME, never
// dropped; a key the read export does not have is refused with the nearest field names.
//
// Pure and dependency-free (bar two pure siblings): the plugin bundle imports it, so it must type-check
// under figma-plugin/tsconfig.json (ES2019 lib, no Node types).
import type { Box, FontSpec, IrNode, LayoutSpec, RadiusCorners, RenderBox, SizeLimits, StyleRefs, Strokes, TextRun } from "./doc-types.ts";
import { parseHexColor, HEX_COLOR_HINT } from "./hex-color.ts";
import { nearestNames, quoteList } from "./name-match.ts";
import { expandTree, type TreeRow } from "./tree-expand.ts";
import { IMAGE_HASH, IMAGE_ID, IMAGE_BYTES_REASON, inlineImageProblem } from "./image-spec.ts";
import { componentRootOf, PROP_REF_FIELDS, PROP_REF_TYPES, propDefComponents, propDefsOf, propDefsProblems, propRefsShape, RESERVED_KEY_PREFIX, variantColumns, type ComponentRootType, type PropDefType, type TreePropDef } from "./component-spec.ts";
import { describePlace, type Place } from "./place-spec.ts";
import { svgProblem } from "./svg-spec.ts";
import { GRADIENT_KINDS, gradientStopsProblem, gradientTransformProblem, isGradientKind, type GradientKind, type GradientStopSpec, type GradientTransform } from "./gradient-spec.ts";

/** A solid paint as the read export writes it (paint.ts): `#rrggbb[aa]`, an optional paint opacity, and the colour
 *  variable it is bound to (`tokens.color`: a variable's name, key or id; the colour may then be left out). */
export interface TreeSolidFill { type: "solid"; color?: string; opacity?: number; tokens?: { color: string } }
/** An image paint (docs/write-plane-spec.md decision 12, image-spec.ts): a path on disk (`file`, which the MCP server
 *  reads and gives the id of its bytes as `image`) or the hash of an image already in the file (`hash`); how it fills the
 *  node (`scaleMode`, the read's lowercased one; `scale`, a tile's), and a paint opacity. `intrinsicSize`, which the read
 *  writes, is accepted and sets nothing. */
export interface TreeImageFill {
  type: "image";
  file?: string;
  /** the sha-256 of the file's bytes: set by the MCP server, never by the spec's author */
  image?: string;
  hash?: string;
  scaleMode?: "fill" | "fit" | "tile";
  scale?: number;
  opacity?: number;
  intrinsicSize?: { w: number; h: number };
}
/** A gradient paint (gradient-spec.ts), in the read's own fields: Figma's gradient type (`kind`), its stops in order
 *  (`pos` from 0 to 1, `color` a hex whose fourth pair is the stop's alpha), Figma's gradient transform, and a paint
 *  opacity. A stop cannot be bound to a variable yet. */
export interface TreeGradientFill {
  type: "gradient";
  kind: GradientKind;
  stops: GradientStopSpec[];
  transform: GradientTransform;
  opacity?: number;
}
/** A paint a write sets: a solid colour, an image, or a gradient. */
export type TreeFill = TreeSolidFill | TreeImageFill | TreeGradientFill;
/** The node fields a number variable can be bound to: Figma's own field names, which the read writes under `tokens`. */
export const NUMBER_TOKEN_FIELDS = [
  "itemSpacing", "counterAxisSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius", "width", "height",
  "minWidth", "maxWidth", "minHeight", "maxHeight",
  "strokeWeight", "strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight", "opacity",
] as const;
export type NumberTokenField = (typeof NUMBER_TOKEN_FIELDS)[number];
/** A node's variable bindings, as the read writes them: a number field → a variable's name, key or id, and
 *  `fills` / `strokes` → the colour variable(s) of its paints. */
export type TreeTokens = { [K in NumberTokenField]?: string } & { fills?: string | string[]; strokes?: string | string[]; color?: string };
/** The writable slice of `layout` (LayoutSpec): flex only. */
export interface TreeLayout {
  display?: "flex";
  mode?: "absolute";
  width?: number;
  height?: number;
  flexDirection?: "row" | "column";
  gap?: number;
  padding?: number[];
  justifyContent?: "flex-start" | "center" | "flex-end" | "space-between" | "space-evenly" | "space-around";
  alignItems?: "flex-start" | "center" | "flex-end" | "baseline";
  flexWrap?: "wrap";
  rowGap?: number;
  columnGap?: number;
  alignContent?: "space-between";
  reverseZ?: true;
}
/** The writable slice of `font` (FontSpec). */
export interface TreeFont {
  size?: number;
  family?: string;
  weight?: string;
  color?: string;
  align?: "left" | "center" | "right" | "justified";
  valign?: "center" | "bottom";
  lineHeight?: { unit: "px" | "percent" | "auto"; value?: number };
  letterSpacing?: { unit: "px" | "percent"; value: number };
  case?: "upper" | "lower" | "title" | "small_caps" | "small_caps_forced";
  decoration?: "underline" | "strikethrough";
  /** Variable-font axis values, e.g. `{ wght: 560 }`; an axis left out keeps the value `weight` names. */
  variationSettings?: Record<string, number>;
  /** The read's numeric weight: it follows `weight` (and `variationSettings`), so a write accepts it and sets nothing. */
  weightValue?: number;
  /** The read's mark of an italic style: it follows `weight` (which names the style), so it is accepted and sets nothing. */
  fontStyle?: "italic";
}
/** The writable slice of a run's `font` (a TextRun's FontSpec): what one range of a text may set. The node-wide fields
 *  (alignment, paragraph spacing, …) are the node's `font`'s. */
export interface TreeRunFont {
  family?: string;
  weight?: string;
  size?: number;
  color?: string;
  lineHeight?: TreeFont["lineHeight"];
  letterSpacing?: TreeFont["letterSpacing"];
  case?: TreeFont["case"];
  /** `none` clears one the run's characters had (a patch's text takes its first character's) */
  decoration?: TreeFont["decoration"] | "none";
  variationSettings?: Record<string, number>;
  /** follow `weight`: accepted, set nothing */
  weightValue?: number;
  fontStyle?: "italic";
}
/** One styled run of a mixed-format text (the read's TextRun): its characters, and what differs on them. A text's runs,
 *  joined, are its text. `list`, `indent` and `paragraphIndent` are a paragraph's: every run with characters in one paragraph agrees. */
export interface TreeRun {
  text: string;
  /** over the node's `font` (a run's family and weight default to the node's; its letterSpacing, case and decoration
   *  left out are the defaults, as the read writes them); on a run with a text style (its own `textStyle`, or the
   *  node's `styles.text`) only `weight`, `decoration`, `color` and `href` are set over the style */
  font?: TreeRunFont;
  /** a link: the URL the run opens */
  href?: string;
  list?: "ordered" | "unordered";
  /** the paragraph's nesting level (a list item's, or an indented paragraph's) */
  indent?: number;
  /** px the paragraph's first line starts in from where its lines do (every run with characters in the paragraph agrees) */
  paragraphIndent?: number;
  /** the text style this run uses (a local style's exact name, or a style's key or id) */
  textStyle?: string;
  /** the colour variable the run's paint is bound to */
  tokens?: { fills?: string | string[] };
  /** the read's list of what differs from the text style: it follows the run's font, so it is accepted and sets nothing */
  textStyleOverrides?: string[];
}
/** The most runs one text may hold: a paragraph of styled words is far below it, a runaway is not. */
export const MAX_TEXT_RUNS = 500;
/** The writable slice of `strokes` (Strokes). */
export interface TreeStrokes {
  colors?: string[];
  weight?: number;
  weights?: { top?: number; right?: number; bottom?: number; left?: number };
  align?: "inside" | "outside" | "center";
  /** Only the read's default, `{ profile: "uniform" }` (an even stroke), which sets nothing. */
  variableWidth?: { profile: "uniform" };
}
/** One node of a tree spec. `type` defaults to INSTANCE when the node names a `component`, TEXT when it has `text`, SVG
 *  when it has `svg` or `svgFile`, else FRAME; a node with `clone` is a copy of an existing node. The root may be a COMPONENT (a main component) or a
 *  COMPONENT_SET (its variants, the COMPONENT children, made from a variant table: tree-expand.ts). */
export interface TreeNodeSpec {
  type?: "FRAME" | "TEXT" | "INSTANCE" | "SVG" | ComponentRootType;
  /** SVG: the drawing's markup (svg-spec.ts svgProblem), drawn by Figma's SVG import as a frame of vectors. */
  svg?: string;
  /** SVG: a path to an .svg file in the project, which the MCP server reads into `svg` (svg-file.ts). */
  svgFile?: string;
  /** SVG: one colour every solid paint of the drawing takes (an icon's colour); `tokens.color` binds it to a variable. */
  color?: string;
  /** A copy of the existing node with this id (decision 6). Its own fields are a patch of the copy (patch-spec.ts
   *  PatchSet, checked by checkPatch), and its place (`x`, `y`, `absolute`, `grow`, `alignSelf`, `handle`). */
  clone?: string;
  /** A copy: its layers' differences — a layer of the source (its exact name, unique in the source, or its id) → a
   *  patch of that layer in the copy. */
  edits?: Record<string, Record<string, unknown>>;
  /** Repetition (tree-expand.ts): a copy of the fragment of this name, from the root's `fragments`. Expanded before the
   *  spec is checked, as `rows` and `columns` are. */
  use?: string;
  /** The root only: fragments by name, each a node spec placed wherever a node `use`s it. */
  fragments?: Record<string, TreeNodeSpec>;
  /** INSTANCE: one instance per row, each with `props` and its row's values. */
  rows?: TreeRow[];
  /** INSTANCE with `rows`: the property each value of a row sets, in order. */
  columns?: string[];
  /** INSTANCE: the component — a local component or component set's exact name, or a component's key or id */
  component?: string;
  /** INSTANCE: property values by name (a variant's value, a text, a boolean, a swap's component by name, key or id).
   *  A COMPONENT or COMPONENT_SET root: its property definitions (component-spec.ts), by name. */
  props?: Record<string, string | boolean | TreePropDef>;
  /** A layer inside a component root: the property (its bare name) that drives its text, its visibility, or the
   *  component its instance shows. */
  propRefs?: { characters?: string; visible?: string; mainComponent?: string };
  /** variables bound to this node's fields (Figma's field names) */
  tokens?: TreeTokens;
  /** TEXT: the text style it uses; a FRAME or TEXT: the paint style its fills (`fill`) or strokes (`stroke`) take, the
   *  style's paints replacing the node's own (`fills`, `strokes.colors`), and the effect style its effects take
   *  (`effect`, replacing `effects`). Each a local style's exact name, or a style's key or id. */
  styles?: { text?: string; fill?: string; stroke?: string; effect?: string };
  /** A FRAME or TEXT: its shadows and blurs, as an effect style takes them (each may bind its fields to variables with
   *  `tokens`); `styles.effect` names an effect style whose effects replace them. */
  effects?: EffectSpec[];
  name?: string;
  /** A name the reply maps to the created node's id. Unique within the spec. */
  handle?: string;
  /** The root only: a stable name for the result. The plugin stores it on the root it builds; a spec sent again with
   *  the same key updates that result in place (tree-diff.ts) and replies with only what changed. */
  key?: string;
  /** `true` on a built node; a copy's patch also takes `false` */
  hidden?: boolean;
  /** The root: page coordinates (placed beside the existing frames when absent; one given alone is kept, and the
   *  other is chosen so the root overlaps nothing). A child: relative to its parent,
   *  for a child of a frame without auto-layout or an `absolute` one. */
  x?: number;
  y?: number;
  /** `x`/`y` are the read's page coordinates of the node's own `x`/`y`: accepted, and they set nothing. */
  box?: { w: number; h: number; x?: number; y?: number };
  /** What the read says Figma renders: it follows `box` (and effects), so a write accepts it and sets nothing. */
  renderBox?: { x: number; y: number; w: number; h: number };
  layout?: TreeLayout;
  absolute?: true;
  grow?: number;
  alignSelf?: "min" | "center" | "max" | "stretch";
  widthMode?: "fill" | "hug";
  heightMode?: "fill" | "hug";
  sizeLimits?: SizeLimits;
  clip?: true;
  /** The strokes count toward the auto-layout size (border-box). Only on a frame with auto-layout. */
  strokesInLayout?: true;
  fills?: TreeFill[];
  strokes?: TreeStrokes;
  radius?: number | RadiusCorners;
  opacity?: number;
  /** TEXT: its characters. With `runs` it may be left out (it is the runs joined; given, it must equal them). */
  text?: string;
  font?: TreeFont;
  /** TEXT: mixed formatting, one entry per styled run (the read's `runs`), over the node's `font` */
  runs?: TreeRun[];
  /** TEXT without `runs`: a link the whole text opens, and the list every paragraph of it is in (the read's uniform
   *  text fields); with `runs`, each run carries its own */
  href?: string;
  list?: "ordered" | "unordered";
  indent?: number;
  autoResize?: "width_and_height" | "height" | "truncate";
  truncate?: true;
  maxLines?: number;
  children?: TreeNodeSpec[];
}

/** The most nodes one spec may hold, and how deep it may nest: a screen is far below both, a runaway is not. */
export const MAX_TREE_NODES = 500;
export const MAX_TREE_DEPTH = 40;
/** The longest `key` a spec root may carry. */
export const MAX_KEY_LENGTH = 200;
/** The font a text node gets when its spec names none (Figma's own default for a new text node). */
export const DEFAULT_FONT = { family: "Inter", weight: "Regular" } as const;

/** The design-system names a spec uses, each once, in first-use order. */
export interface TreeRefs {
  components: string[];
  variables: string[];
  textStyles: string[];
  /** the paint styles `styles.fill` / `styles.stroke` name */
  paintStyles: string[];
  /** the effect styles `styles.effect` names */
  effectStyles: string[];
}
/** What a valid spec makes, for the dry run and the reply. */
export interface TreeSummary {
  frames: number;
  texts: number;
  instances: number;
  /** SVG drawings (each one node of the spec, however many layers its markup makes) */
  svgs: number;
  /** copies of existing nodes (`clone`), each one node of the spec however many layers it copies */
  clones: number;
  /** the ids the copies copy, first-use order */
  sources: string[];
  /** every component, variable and text style the spec names (resolved against the file by the plugin) */
  refs: TreeRefs;
  /** raw values where a reference could stand: colours, spacing, radii and stroke weights without a variable, and
   *  texts without a text style */
  unbound: number;
  /** every handle, in spec order */
  handles: string[];
  /** every font the texts without a text style use, first-use order (a styled text uses its style's font) */
  fonts: Array<{ family: string; weight: string }>;
  /** what is accepted but has no effect (x/y inside auto-layout, …), with the node's path */
  warnings: string[];
  /** a component root: what it makes (absent for a frame) */
  component?: { type: ComponentRootType; name: string; variants: number; props: string[] };
}

/** A field's check: null when `v` is fine, else what is wrong (the caller prefixes the path). */
type Check = (v: unknown) => string | null;
/** A read field a write does not set: why, in a few words (or "" for the plain sentence). */
interface Refuse { refuse: string }
type Rule = Check | Refuse;
const NOT_YET: Refuse = { refuse: "" };
const refuse = (why: string): Refuse => ({ refuse: why });
const isRefuse = (r: Rule): r is Refuse => typeof r !== "function";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const str: Check = (v) => (typeof v === "string" ? null : "must be a string");
const num: Check = (v) => (isNum(v) ? null : "must be a number");
const nonNeg: Check = (v) => (isNum(v) && v >= 0 ? null : "must be a number ≥ 0");
/** Figma's resize() refuses a dimension under 0.01. */
const MIN_SIZE = 0.01;
const size: Check = (v) => (isNum(v) && v >= MIN_SIZE ? null : "must be a number ≥ " + MIN_SIZE);
const nonEmpty: Check = (v) => (typeof v === "string" && v.trim().length > 0 ? null : "must be a non-empty string");
const count: Check = (v) => (isNum(v) && Number.isInteger(v) && v >= 1 ? null : "must be a whole number ≥ 1");
const positive: Check = (v) => (isNum(v) && v > 0 ? null : "must be a number > 0 (leave it out for no limit)");
const unit: Check = (v) => (isNum(v) && v >= 0 && v <= 1 ? null : "must be a number from 0 to 1");
const trueOnly: Check = (v) => (v === true ? null : "must be true (omit it for false)");
const oneOf = (...vals: readonly string[]): Check => (v) => (typeof v === "string" && vals.includes(v) ? null : "must be one of " + vals.join(" | "));
const hex: Check = (v) => (parseHexColor(v) ? null : "is not " + HEX_COLOR_HINT);
const fourNums: Check = (v) => (Array.isArray(v) && v.length === 4 && v.every((n) => isNum(n) && n >= 0) ? null : "must be four numbers ≥ 0 [top, right, bottom, left]");
/** An object whose keys follow `rules` (the read type's own Record), checked recursively by `objectProblems`. */
const firstOr = (list: ReadonlyArray<string | null>): string | null => { for (const e of list) if (e !== null) return e; return null; };
const objOf = (rules: Readonly<Record<string, Rule>>): Check => (v) => (isObj(v) ? firstOr(objectProblems(v, rules, "")) : "must be an object");

const LAYOUT_RULES: Record<keyof LayoutSpec, Rule> = {
  display: (v) => (v === "flex" ? null : v === "grid" ? "'grid' cannot be written yet (flex can)" : "must be \"flex\""),
  mode: oneOf("absolute"),
  width: size, height: size,
  flexDirection: oneOf("row", "column"),
  gap: num,
  padding: fourNums,
  justifyContent: oneOf("flex-start", "center", "flex-end", "space-between", "space-evenly", "space-around"),
  alignItems: oneOf("flex-start", "center", "flex-end", "baseline"),
  flexWrap: oneOf("wrap"),
  rowGap: nonNeg, columnGap: nonNeg,
  alignContent: oneOf("space-between"),
  reverseZ: trueOnly,
  inferred: refuse("it says the read guessed the auto-layout; a write sets a real one"),
  columns: refuse("grid layout cannot be written yet"), rows: refuse("grid layout cannot be written yet"),
  columnSizes: refuse("grid layout cannot be written yet"), rowSizes: refuse("grid layout cannot be written yet"),
  autoFlow: refuse("grid layout cannot be written yet"), autoTracks: refuse("grid layout cannot be written yet"),
};
/** A `{unit, value}` length: both present (an object missing either is refused, not sent to Figma half-made). */
const LENGTH = (units: readonly string[], value: Check = num): Check => (v) => {
  if (!isObj(v)) return "must be an object {unit, value}";
  const bad = objOf({ unit: oneOf(...units), value })(v);
  if (bad !== null) return bad;
  return v.unit === undefined ? "is missing unit" : v.value === undefined ? "is missing value" : null;
};
export const FONT_RULES: Record<keyof FontSpec, Rule> = {
  size: (v) => (v === "mixed" ? "'mixed' cannot be written (one size per text node)" : isNum(v) && v >= 1 ? null : "must be a number ≥ 1"),
  family: nonEmpty, weight: nonEmpty, color: hex,
  align: oneOf("left", "center", "right", "justified"),
  valign: oneOf("center", "bottom"),
  lineHeight: (v) => {
    if (!isObj(v) || v.unit !== "auto") return LENGTH(["px", "percent"], nonNeg)(v);
    // `auto` has no value: every other key is refused, not dropped.
    const extra = Object.keys(v).filter((k) => k !== "unit" && v[k] !== undefined);
    return extra.length ? "." + extra[0] + ": not a field of an `auto` line height (it is `{unit:\"auto\"}` alone)" : null;
  },
  letterSpacing: LENGTH(["px", "percent"]),
  case: oneOf("upper", "lower", "title", "small_caps", "small_caps_forced"),
  decoration: oneOf("underline", "strikethrough"),
  // The read writes it on every text; it follows the style named in `weight`, so it is accepted and sets nothing.
  // No upper bound: Figma takes a `wght` axis past 1000 (seen live: 5000) and the read then writes that weight.
  weightValue: (v) => (isNum(v) && v > 0 ? null : "must be a number > 0 (it follows `weight`, and sets nothing)"),
  variationSettings: (v) => {
    if (!isObj(v)) return "must be an object of axis tag → number, e.g. {\"wght\": 560}";
    for (const [k, x] of Object.entries(v)) if (!isNum(x)) return "." + k + " must be a number";
    return null;
  },
  // The read writes it on an italic text; italic is part of the style name in `weight`, so it is accepted and sets nothing.
  fontStyle: (v) => (v === "italic" ? null : "must be \"italic\" (it follows `weight`, which names the italic style, e.g. \"Italic\"; it sets nothing)"),
  decorationStyle: NOT_YET, decorationColor: NOT_YET, decorationThickness: NOT_YET,
  decorationOffset: NOT_YET, decorationSkipInk: NOT_YET, openType: NOT_YET, openTypeOff: NOT_YET, paragraphSpacing: NOT_YET,
  paragraphIndent: refuse("give it on the paragraph's runs (`runs[].paragraphIndent`)"), listSpacing: NOT_YET, leadingTrim: NOT_YET, textWrap: NOT_YET, hangingList: NOT_YET,
  hangingPunctuation: NOT_YET,
};
/** A run's `font`: FONT_RULES for what a range of a text can take, the node-wide fields refused by name. */
const WHOLE_TEXT = refuse("it is the whole text's: set it on the node's `font`");
const RUN_FONT_RULES: Record<keyof FontSpec, Rule> = {
  ...FONT_RULES,
  align: WHOLE_TEXT, valign: WHOLE_TEXT, paragraphSpacing: WHOLE_TEXT, paragraphIndent: WHOLE_TEXT, listSpacing: WHOLE_TEXT,
  leadingTrim: WHOLE_TEXT, textWrap: WHOLE_TEXT, hangingList: WHOLE_TEXT, hangingPunctuation: WHOLE_TEXT,
  decoration: oneOf("underline", "strikethrough", "none"),
};
/** A link a text (or a run of it) opens. */
const MAX_HREF = 2048;
const href: Check = (v) => (typeof v !== "string" || !v.trim() ? "must be a non-empty URL" : /\s/.test(v) ? "must be a URL without spaces" : v.length > MAX_HREF ? "must be at most " + MAX_HREF + " characters" : null);
const listType = oneOf("ordered", "unordered");
const indent: Check = (v) => (isNum(v) && Number.isInteger(v) && v >= 0 ? null : "must be a whole number ≥ 0 (the paragraph's nesting level)");
const LINK_NODE = refuse("a link to a layer cannot be written yet; give `href` (a URL)");
/** A run's colour variable: one (the run's paint). */
const runFills: Check = (v) => (typeof v === "string" ? ref(v) : Array.isArray(v) && v.length === 1 ? ref(v[0]) : "must be a colour variable's name, key or id (one: a run has one paint)");
/** Every field of the read's TextRun, and whether a run of a spec may carry it. */
const RUN_RULES: Record<keyof TextRun, Rule> = {
  text: (v) => (typeof v === "string" && v.length > 0 ? null : "must be a non-empty string (the run's characters)"),
  font: objOf(RUN_FONT_RULES),
  href,
  linkNode: LINK_NODE,
  list: listType,
  indent,
  textStyle: nonEmpty, // a reference (`ref`, defined below)
  fills: refuse("a run is painted with one solid here: give `font.color`, or bind `tokens.fills`; a gradient or image goes on the whole text's `fills`"),
  fillStyle: refuse("bind the run's colour to a variable instead: `tokens.fills`"),
  tokens: (v) => {
    if (!isObj(v)) return "must be an object {fills: colour variable}";
    for (const k of Object.keys(v)) {
      if (v[k] === undefined) continue;
      if (k !== "fills") return "." + k + ": a run's " + k + " cannot be bound to a variable yet; name a text style in `textStyle` (only `fills`, the run's colour, can be bound)";
      const bad = runFills(v[k]);
      if (bad !== null) return ".fills " + bad;
    }
    return null;
  },
  textWrap: NOT_YET, paragraphSpacing: NOT_YET, paragraphIndent: nonNeg,
  // The read writes it on a styled run: what differs from the style, which the run's own font says. Accepted, sets nothing.
  textStyleOverrides: (v) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings (it follows the run's font, and sets nothing)"),
};
/** The list itself: every run's fields are checked by runFieldProblems, so each bad one is named at once. */
const runsShape: Check = (v) => {
  if (!Array.isArray(v) || !v.length) return "must be a non-empty list of runs ({text, font?, href?, list?, …})";
  if (v.length > MAX_TEXT_RUNS) return "has more than " + MAX_TEXT_RUNS + " runs";
  for (const [i, r] of v.entries()) if (!isObj(r)) return "[" + i + "] must be a run object {text, …}";
  return null;
};
/** Every problem with the fields of a list of runs that passed runsShape, each starting with `path` (…`.runs`). */
export function runFieldProblems(runs: readonly unknown[], path: string): string[] {
  const out: string[] = [];
  runs.forEach((r, i) => {
    if (!isObj(r)) return;
    const at = path + "[" + i + "]";
    out.push(...objectProblems(r, RUN_RULES, at));
    if (r.text === undefined) out.push(at + " is missing text (the run's characters)");
  });
  return out;
}
/** A text's characters: its `text`, else its runs joined (checkTree made sure the two agree when both are given). */
export function textOf(s: { text?: string; runs?: ReadonlyArray<{ text: string }> }): string {
  if (s.text !== undefined) return s.text;
  return s.runs ? s.runs.map((r) => r.text).join("") : "";
}
/** The runs a text is written with: its `runs`, or, for a uniform text with a link or a list, one run of the whole text
 *  carrying them; null for a plain text. */
export function runsOf(s: Pick<TreeNodeSpec, "text" | "runs" | "href" | "list" | "indent">): TreeRun[] | null {
  if (s.runs) return s.runs;
  if (s.href === undefined && s.list === undefined && s.indent === undefined) return null;
  const text = textOf(s);
  if (!text) return null;
  const r: TreeRun = { text };
  if (s.href !== undefined) r.href = s.href;
  if (s.list !== undefined) r.list = s.list;
  if (s.indent !== undefined) r.indent = s.indent;
  return [r];
}
/** One run, placed: its characters' range in the text. */
export interface PlacedRun { run: TreeRun; start: number; end: number; index: number }
export function placeRuns(runs: readonly TreeRun[]): PlacedRun[] {
  let at = 0;
  return runs.map((run, index) => { const start = at; at += run.text.length; return { run, start, end: at, index }; });
}
/** One paragraph of a text and the list it is in: its characters with the line break that ends it (a blank line is
 *  that line break alone), and the runs with characters in them. A paragraph's list and nesting are one setting in
 *  Figma, so its runs must agree on them. Nothing follows a text's last line break: no paragraph is made there. */
export interface RunParagraph { start: number; end: number; runs: PlacedRun[]; list?: "ordered" | "unordered"; indent?: number; paragraphIndent?: number }
export function runParagraphs(runs: readonly TreeRun[]): RunParagraph[] {
  const placed = placeRuns(runs);
  const text = runs.map((r) => r.text).join("");
  const out: RunParagraph[] = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf("\n", start);
    const end = nl < 0 ? text.length : nl + 1;
    if (end > start) {
      const p: RunParagraph = { start, end, runs: placed.filter((r) => r.start < end && r.end > start) };
      const first = p.runs[0];
      if (first && first.run.list !== undefined) p.list = first.run.list;
      if (first && first.run.indent !== undefined) p.indent = first.run.indent;
      if (first && first.run.paragraphIndent !== undefined) p.paragraphIndent = first.run.paragraphIndent;
      out.push(p);
    }
    if (nl < 0) break;
    start = nl + 1;
  }
  return out;
}
/** The font fields a text style sets that a run over it does not (a range setter would take the run out of its style). */
const RUN_STYLE_FONT_FIELDS = ["family", "size", "lineHeight", "letterSpacing", "case", "variationSettings"] as const;
const SIDES: Record<"top" | "right" | "bottom" | "left", Rule> = { top: nonNeg, right: nonNeg, bottom: nonNeg, left: nonNeg };
const STROKE_RULES: Record<keyof Strokes, Rule> = {
  colors: (v) => (Array.isArray(v) && v.length > 0 ? firstOr(v.map(hex)) : "must be a non-empty list of hex colours"),
  weight: nonNeg,
  weights: objOf(SIDES),
  align: oneOf("inside", "outside", "center"),
  paints: refuse("only solid stroke `colors` can be written yet"),
  // The read writes `{profile:"uniform"}` on an ordinary stroke: that default is accepted (it sets nothing); a taper is not yet.
  order: refuse("it is read-only (how a mixed stroke stacks)"), variableWidth: (v) => (isObj(v) && v.profile === "uniform" && Object.keys(v).every((k) => k === "profile") ? null
    : "only the default {profile:\"uniform\"} can be written yet (a tapered or custom-width stroke cannot)"),
  dash: NOT_YET, cap: NOT_YET, join: NOT_YET, miter: NOT_YET, complex: NOT_YET,
};
const BOX_RULES: Record<keyof Box, Rule> = {
  w: size, h: size,
  // The read's page coordinates of the node's own `x`/`y` (written alongside them): accepted, and they set nothing.
  x: num, y: num,
};
const RADIUS_RULES: Record<keyof RadiusCorners, Rule> = { tl: nonNeg, tr: nonNeg, br: nonNeg, bl: nonNeg };
// Figma: "Value must be positive. Set to null to remove" — a 0 would throw mid-build.
const LIMIT_RULES: Record<keyof SizeLimits, Rule> = { minWidth: positive, maxWidth: positive, minHeight: positive, maxHeight: positive };
const RENDER_BOX_RULES: Record<keyof RenderBox, Rule> = { x: num, y: num, w: nonNeg, h: nonNeg };
const FILL_RULES: Readonly<Record<string, Rule>> = {
  type: (v) => (v === "solid" || v === "image" || v === "gradient" ? null : typeof v === "string" ? "'" + v + "' cannot be written yet (solid, image and gradient can)" : "must be \"solid\", \"image\" or \"gradient\""),
  color: hex,
  opacity: unit,
  tokens: (v) => {
    if (!isObj(v)) return "must be an object {color: variable}";
    const bad = firstOr(objectProblems(v, PAINT_TOKEN_RULES, ""));
    return bad !== null ? bad : v.color === undefined ? "is missing color (the colour variable's name, key or id)" : null;
  },
  blend: NOT_YET,
  visible: refuse("an invisible paint is never written; leave it out"),
};
/** An image paint's fields (image-spec.ts). The read's crop, rotation and colour filters cannot be written yet. */
const IMAGE_FILL_RULES: Readonly<Record<string, Rule>> = {
  type: oneOf("image"),
  file: (v) => (typeof v === "string" && v.trim().length > 0 ? null : "must be the path of an image file (PNG, JPEG or GIF), relative to the directory the server was started in"),
  hash: (v) => (typeof v === "string" && IMAGE_HASH.test(v) ? null : "is not an image hash (40 lowercase hex characters: the `hash` an image fill has in the read)"),
  // Put there by the MCP server once it has read `file` (image-file.ts): the id of the bytes it sends beside the ops.
  image: (v) => (typeof v === "string" && IMAGE_ID.test(v) ? null : "is set by the server (the id of the bytes it read from `file`); leave it out"),
  scaleMode: (v) => (v === "crop" ? "'crop' cannot be written yet (fill, fit and tile can)" : oneOf("fill", "fit", "tile")(v)),
  scale: (v) => (isNum(v) && v > 0 ? null : "must be a number > 0 (the tile's scale)"),
  opacity: unit,
  // The read writes it (the image's own size): accepted, and it sets nothing.
  intrinsicSize: (v) => (isObj(v) ? objOf({ w: nonNeg, h: nonNeg })(v) : "must be an object {w, h} (it sets nothing)"),
  transform: refuse("an image's crop cannot be written yet"), rotation: NOT_YET, filters: NOT_YET,
  tokens: refuse("an image paint has no colour to bind to a variable"),
  color: refuse("an image paint has no colour; a solid paint has"),
  blend: NOT_YET,
  visible: refuse("an invisible paint is never written; leave it out"),
  data: refuse(IMAGE_BYTES_REASON), bytes: refuse(IMAGE_BYTES_REASON), base64: refuse(IMAGE_BYTES_REASON), src: refuse(IMAGE_BYTES_REASON), url: refuse(IMAGE_BYTES_REASON),
};
/** The first problem with an image paint, or null: its bytes or a link in it, a bad field, not exactly one of `file` and
 *  `hash`, a `file` the server has not read (no `image`), a `scale` on a paint that is not tiled. */
function imageFillProblem(p: Record<string, unknown>): string | null {
  const inline = inlineImageProblem(p);
  if (inline !== null) return inline;
  const bad = objectProblems(p, IMAGE_FILL_RULES, "")[0];
  if (bad) return bad;
  if (p.file !== undefined && p.hash !== undefined) return "gives both `file` and `hash`; an image is one of them";
  if (p.file === undefined && p.hash === undefined) return p.image !== undefined ? ".image: is set by the server (the id of the bytes it read from `file`); give `file`" : "is missing `file` (a path to a PNG, JPEG or GIF on disk) or `hash` (an image already in the file)";
  if (p.file !== undefined && p.image === undefined) return ".file: an image file is read by figma_write on the MCP server, which sends its bytes with the batch; this one came without them";
  if (p.hash !== undefined && p.image !== undefined) return ".image: is set by the server for a `file`; a `hash` paint has none";
  if (p.scale !== undefined && p.scaleMode !== "tile") return ".scale: is the tile's scale; give scaleMode \"tile\" with it";
  return null;
}
/** A gradient paint's fields (gradient-spec.ts): the read's own. Its blend mode cannot be written yet; a stop's variable
 *  is refused inside `stops`. */
const NOT_A_GRADIENTS = "it is an image paint's; a gradient paint has `kind`, `stops`, `transform` and `opacity`";
const GRADIENT_FILL_RULES: Readonly<Record<string, Rule>> = {
  type: oneOf("gradient"),
  kind: (v) => (isGradientKind(v) ? null : "must be one of " + GRADIENT_KINDS.join(" | ")),
  stops: gradientStopsProblem,
  transform: gradientTransformProblem,
  opacity: unit,
  blend: NOT_YET,
  visible: refuse("an invisible paint is never written; leave it out"),
  color: refuse("a gradient's colours are its `stops`; a solid paint has `color`"),
  tokens: refuse("a gradient cannot be bound to a variable yet; a solid paint's colour can"),
  file: refuse(NOT_A_GRADIENTS), hash: refuse(NOT_A_GRADIENTS), image: refuse(NOT_A_GRADIENTS), scaleMode: refuse(NOT_A_GRADIENTS), scale: refuse(NOT_A_GRADIENTS),
};
const GRADIENT_NEEDS: ReadonlyArray<readonly [string, string]> = [
  ["kind", GRADIENT_KINDS.join(" | ")],
  ["stops", "its colours in order: [{pos, color}, …]"],
  ["transform", "Figma's gradient transform: [[1, 0, 0], [0, 1, 0]] runs left to right"],
];
/** The first problem with a gradient paint, or null: a bad field, or one of `kind`, `stops` and `transform` missing. */
function gradientFillProblem(p: Record<string, unknown>): string | null {
  const bad = objectProblems(p, GRADIENT_FILL_RULES, "")[0];
  if (bad) return bad;
  for (const [k, what] of GRADIENT_NEEDS) if (p[k] === undefined) return "is missing `" + k + "` (" + what + ")";
  return null;
}
const fillsCheck: Check = (v) => {
  if (!Array.isArray(v)) return "must be a list of paints ({type:\"solid\", color}, {type:\"image\", file | hash} or {type:\"gradient\", kind, stops, transform})";
  for (const [i, p] of v.entries()) {
    if (!isObj(p)) return "[" + i + "] must be a paint object";
    if (p.type === undefined && (p.file !== undefined || p.hash !== undefined)) return "[" + i + "] is missing type: \"image\"";
    if (p.type === undefined && (p.stops !== undefined || p.kind !== undefined)) return "[" + i + "] is missing type: \"gradient\"";
    if (p.type === "image") {
      const img = imageFillProblem(p);
      if (img !== null) return "[" + i + "]" + (img.startsWith(".") ? "" : " ") + img;
      continue;
    }
    if (p.type === "gradient") {
      const g = gradientFillProblem(p);
      if (g !== null) return "[" + i + "]" + (g.startsWith(".") ? "" : " ") + g;
      continue;
    }
    const bad = objectProblems(p, FILL_RULES, "")[0];
    if (bad) return "[" + i + "]" + (bad.startsWith(".") ? "" : " ") + bad;
    if (p.color === undefined && p.tokens === undefined) return "[" + i + "] is missing color (a hex colour, or a colour variable in `tokens.color`)";
  }
  return null;
};
/** A reference to a variable, style or component: its name, key or id. */
const ref: Check = nonEmpty;
const refs: Check = (v) => (typeof v === "string" ? ref(v) : Array.isArray(v) && v.length > 0 ? firstOr(v.map((x, i) => { const bad = ref(x); return bad === null ? null : "[" + i + "] " + bad; })) : "must be a variable's name, key or id, or a non-empty list of them");
const PAINT_TOKEN_RULES: Readonly<Record<string, Rule>> = { color: ref };
/** `tokens`: Figma's bindable field names (the read's own keys) → a variable. Which fields fit which node is checked by the walk. */
const TOKEN_RULES: Readonly<Record<string, Rule>> = {
  ...Object.fromEntries(NUMBER_TOKEN_FIELDS.map((k) => [k, ref])),
  fills: refs, strokes: refs,
  // An SVG node's one colour (`color`), bound: every solid paint of the drawing.
  color: ref,
  characters: refuse("a text's content cannot be bound to a variable yet; give `text`"),
  visible: refuse("visibility cannot be bound to a variable yet; give `hidden`"),
  cornerRadius: refuse("bind each corner: topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius"),
};
/** The number fields each node kind can bind (the rest are refused on that kind by name). */
const FRAME_TOKENS: readonly string[] = [...NUMBER_TOKEN_FIELDS, "fills", "strokes"];
const TEXT_TOKENS: readonly string[] = ["width", "height", "opacity", "strokeWeight", "fills", "strokes"];
const INSTANCE_TOKENS: readonly string[] = ["width", "height", "opacity"];
const SVG_TOKENS: readonly string[] = ["opacity", "color"];
const STYLE_RULES: Record<keyof StyleRefs, Rule> = {
  text: ref,
  fill: ref,
  stroke: ref,
  effect: ref,
  grid: refuse("layout grids cannot be written yet"),
};

// ---- effects: a shadow or a blur, as the read writes it (effects.ts). A tree spec node's `effects`, a patch's, and an
// effect style's (source-spec.ts setStyle / createStyles) are one shape, checked by effectsCheck.
const xy: Check = (v) => (isObj(v) && isNum(v.x) && isNum(v.y) && Object.keys(v).every((k) => k === "x" || k === "y") ? null : "must be {x, y}");
/** A shadow or blur, in the read export's effect fields (effects.ts). */
export type EffectSpec =
  | { type: "drop_shadow" | "inner_shadow"; color: string; offset: { x: number; y: number }; radius: number; spread?: number; behindNode?: true; tokens?: { [K in ShadowTokenField]?: string } }
  | { type: "layer_blur" | "background_blur"; radius: number; tokens?: { radius?: string } };
/** The fields of a shadow a variable can be bound to, as the read writes an effect's `tokens` (Figma's
 *  VariableBindableEffectField): the colour takes a colour variable, the rest a number one. A blur binds its radius. */
export const SHADOW_TOKEN_FIELDS = ["color", "radius", "spread", "offsetX", "offsetY"] as const;
export type ShadowTokenField = (typeof SHADOW_TOKEN_FIELDS)[number];
/** An effect's `tokens`: each of `fields` → a variable's name, key or id. */
const effectTokens = (fields: readonly string[]): Check => (v) => {
  if (!isObj(v)) return "must be an object of field → variable (" + fields.join(", ") + ")";
  const keys = Object.keys(v).filter((k) => v[k] !== undefined);
  if (!keys.length) return "is empty";
  for (const k of keys) {
    if (fields.indexOf(k) < 0) { const near = nearestNames(k, fields); return "." + k + ": not a field a variable binds to here" + (near.length ? "; closest: " + quoteList(near) : ""); }
    if (typeof v[k] !== "string" || !String(v[k]).trim()) return "." + k + " must be a variable's name, key or id";
  }
  return null;
};
const SHADOW_RULES: Readonly<Record<string, Rule>> = {
  type: oneOf("drop_shadow", "inner_shadow"), color: hex, offset: xy, radius: nonNeg, spread: num,
  behindNode: (v) => (v === true ? null : "must be true (omit it for false)"),
  blendMode: refuse("a shadow's blend mode cannot be written yet"),
  tokens: effectTokens(SHADOW_TOKEN_FIELDS),
};
const BLUR_RULES: Readonly<Record<string, Rule>> = {
  type: oneOf("layer_blur", "background_blur"), radius: nonNeg,
  blurType: refuse("a progressive blur cannot be written yet"), startOffset: refuse("a progressive blur cannot be written yet"),
  endOffset: refuse("a progressive blur cannot be written yet"), startRadius: refuse("a progressive blur cannot be written yet"),
  tokens: effectTokens(["radius"]),
};
/** A list of effects (`[]` removes them): each a drop_shadow / inner_shadow {color, offset, radius, spread?, behindNode?,
 *  tokens?} or a layer_blur / background_blur {radius, tokens?}. */
const effectsCheck: Check = (v) => {
  if (!Array.isArray(v)) return "must be a list of effects ([] removes them)";
  for (const [i, e] of v.entries()) {
    const at = "[" + i + "]";
    if (!isObj(e)) return at + " must be an effect object";
    const shadow = e.type === "drop_shadow" || e.type === "inner_shadow";
    const blur = e.type === "layer_blur" || e.type === "background_blur";
    if (!shadow && !blur) return at + ".type: " + (typeof e.type === "string" ? "'" + e.type + "' cannot be written yet (drop_shadow, inner_shadow, layer_blur and background_blur can)" : "must be drop_shadow | inner_shadow | layer_blur | background_blur");
    const bad = objectProblems(e, shadow ? SHADOW_RULES : BLUR_RULES, "")[0];
    if (bad) return at + (bad.startsWith(".") ? "" : " ") + bad;
    const need = shadow ? ["color", "offset", "radius"] : ["radius"];
    for (const k of need) if (e[k] === undefined) return at + " is missing " + k;
    if (e.behindNode !== undefined && e.type !== "drop_shadow") return at + ".behindNode: only a drop_shadow shows behind its node";
  }
  return null;
};
const propsCheck: Check = (v) => {
  if (!isObj(v)) return "must be an object of property name → value";
  for (const [k, x] of Object.entries(v)) {
    if (!k.trim()) return "has an empty property name";
    if (x !== undefined && typeof x !== "string" && typeof x !== "boolean") return "." + k + " must be a string (a variant's value, a text, a swap's component) or a boolean";
  }
  return null;
};
const DS_REF = "binding a text field to a variable cannot be written yet; name a text style in `styles.text`";

/** Every IrNode field, and whether a tree spec may carry it. `children` and `type` are checked by the walk. */
const NODE_RULES: Record<keyof IrNode, Rule> & { handle: Rule; key: Rule; svg: Rule; svgFile: Rule; color: Rule } = {
  type: str, children: (v) => (Array.isArray(v) ? null : "must be a list of nodes"),
  name: str,
  // "__proto__" is refused: Figma's own main-thread → UI message copy drops a key of that name (seen live), so the
  // reply could not carry it back however the plugin builds it.
  handle: (v) => (typeof v !== "string" || v.length === 0 ? "must be a non-empty string" : v === "__proto__" ? "'__proto__' cannot be a handle (Figma's message passing drops that key); pick another name" : null),
  // Stored on the node as plugin data (an entry is capped at 100 kB by Figma; a key is far below it).
  key: (v) => (typeof v !== "string" || !v.trim() ? "must be a non-empty string" : v.length > MAX_KEY_LENGTH ? "must be at most " + MAX_KEY_LENGTH + " characters"
    : v.indexOf(RESERVED_KEY_PREFIX) === 0 ? "cannot start with '" + RESERVED_KEY_PREFIX + "' (the plugin keeps it for the components it builds)" : null),
  id: refuse("a new node gets its id from Figma; give it a `handle` to get the id back"),
  hidden: trueOnly,
  x: num, y: num,
  box: objOf(BOX_RULES),
  layout: objOf(LAYOUT_RULES),
  absolute: trueOnly,
  grow: (v) => (v === 0 || v === 1 ? null : "must be 0 or 1"),
  alignSelf: oneOf("min", "center", "max", "stretch"),
  widthMode: oneOf("fill", "hug"),
  heightMode: oneOf("fill", "hug"),
  sizeLimits: objOf(LIMIT_RULES),
  clip: trueOnly,
  fills: fillsCheck,
  strokes: objOf(STROKE_RULES),
  radius: (v) => (isNum(v) ? nonNeg(v) : objOf(RADIUS_RULES)(v)),
  opacity: unit,
  text: str,
  font: objOf(FONT_RULES),
  autoResize: oneOf("width_and_height", "height", "truncate"),
  truncate: trueOnly,
  maxLines: count,
  component: ref,
  props: propsCheck,
  tokens: objOf(TOKEN_RULES),
  styles: objOf(STYLE_RULES),
  // Shadows and blurs, as an effect style takes them (`styles.effect` names one instead).
  effects: effectsCheck,
  // An SVG drawing (#177): its markup, checked whole (svg-spec.ts); a file the server reads into it; one colour for it.
  svg: (v) => svgProblem(v),
  svgFile: (v) => (typeof v !== "string" || !v.trim() ? "must be the path of an .svg file in the project" : v.length > 1024 ? "is " + v.length + " characters, longer than a path (1024)"
    : /^\s*(data:|[a-z][a-z0-9+.-]*:\/\/)/i.test(v) ? "must be a path on disk, not a URL or data: URI" : /^\s*</.test(v) ? "is markup, not a path: give it as `svg`" : null),
  color: hex,
  // Read fields a write does not set (yet). Each is refused by name.
  propTokens: refuse("a property bound to a variable cannot be written yet; give its value in `props`"),
  mainComponent: refuse("name the component in `component` (its name, key or id)"),
  propRefs: propRefsShape, overrides: NOT_YET, exposedInstances: NOT_YET, detachedFrom: NOT_YET,
  scaleFactor: refuse("an instance's scale (Figma's scale tool) cannot be written yet; give the instance its component's size, or build the scaled values on plain nodes"),
  renderBox: objOf(RENDER_BOX_RULES), // it follows `box`: accepted, sets nothing
  layoutGrids: NOT_YET, scroll: NOT_YET,
  gridColumnSpan: NOT_YET, gridRowSpan: NOT_YET, gridColumnStart: NOT_YET, gridRowStart: NOT_YET, gridJustifySelf: NOT_YET,
  gridAlignSelf: NOT_YET, pin: NOT_YET, fixedChildren: NOT_YET, strokesInLayout: trueOnly,
  radiusFull: refuse("set `radius` to the size it should render at"), ownSize: refuse("it is a turned layer's own size, and `rotation` cannot be written yet; give `box` for an upright one"), rotation: NOT_YET, flipped: NOT_YET, skew: NOT_YET,
  transformOrigin: NOT_YET, transform3d: NOT_YET, scene3d: NOT_YET,
  blendMode: NOT_YET, mask: NOT_YET, maskType: NOT_YET, cornerSmoothing: NOT_YET, aspectRatio: NOT_YET, arc: NOT_YET,
  shape: NOT_YET, booleanOp: NOT_YET, textPath: NOT_YET, modifiers: NOT_YET, exportSettings: NOT_YET,
  overlay: refuse("a frame's overlay settings (position, background, close on click outside) are read-only to plugins in Figma's API; set them in Figma's Prototype panel"),
  textTokens: refuse(DS_REF),
  reactions: refuse("wire a layer's prototype with a setReactions op once the tree lands (the reply's `handles` give the ids)"), variableModes: refuse("set a frame's mode with a setVariableMode op after the tree lands"),
  resolvedModes: refuse("it is read-only (what the frame inherits)"), annotations: refuse("add one to the layer with an `annotate` op"), devStatus: NOT_YET,
  devStatusNote: NOT_YET, css: refuse("it is read-only"), pluginData: NOT_YET, sharedData: NOT_YET, motion: NOT_YET,
  asset: refuse("a vector drawing goes back as an SVG node, `{type: \"SVG\", svgFile: \"<the asset's path>\"}`; an image is a fill: `fills: [{type: \"image\", file}]` (a path on disk) or `{type: \"image\", hash}` (one already in the file)"), assetSkipped: refuse("it is read-only"), assetFrom: refuse("it is read-only"),
  unreadable: refuse("Figma could not read this layer, so it is a stub, not a design; fix it in Figma and read it again"),
  propsUnreadable: refuse("Figma could not read this instance's properties, so its `props` are missing; fix its component set in Figma and read it again"),
  sourceTransform: refuse("it is read-only"), geometry: NOT_YET, tableCells: NOT_YET, reference: str, // the read's path to its reference PNG: accepted, sets nothing
  fallback: str, // the read's path to a --fallbacks render: accepted, sets nothing (the node's own fields are what is written)
  devResources: NOT_YET,
  // The read's record of what holds a pulled layer: accepted, sets nothing (where a tree lands is the op's `parent`).
  parent: (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? null : "must be an object (a read's record of what holds the layer; it sets nothing)"),
  // Mixed-format text (#186): the read's runs, and a uniform text's link and list.
  runs: runsShape, href, list: listType, indent,
  linkNode: LINK_NODE,
  // The read writes it on a styled text (what differs from the style, which the node's own fields say): accepted, and it
  // sets nothing, so a text read from a file goes back as it is.
  textStyleOverrides: (v) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings (it follows the text's fields, and sets nothing)"), missingFont: refuse("it is read-only"),
};

/** `k` is a field `rules` lets a write set (not unknown, not refused by name). */
const settable = (rules: Readonly<Record<string, Rule>>, k: string): boolean => {
  const r = Object.prototype.hasOwnProperty.call(rules, k) ? rules[k] : undefined;
  return r !== undefined && !isRefuse(r);
};

/** Every problem with the keys of `o` against `rules`: refused read fields by name, unknown keys with the nearest
 *  names, bad values with what they must be. Each starts with `path` + "." + the key. */
function objectProblems(o: Record<string, unknown>, rules: Readonly<Record<string, Rule>>, path: string): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    const at = path + "." + k;
    const rule = Object.prototype.hasOwnProperty.call(rules, k) ? rules[k] : undefined;
    if (rule === undefined) {
      const near = nearestNames(k, Object.keys(rules).filter((r) => { const x = rules[r]; return x !== undefined && !isRefuse(x); }));
      out.push(at + ": not a field the write accepts" + (near.length ? "; closest: " + quoteList(near) : ""));
    } else if (isRefuse(rule)) {
      out.push(at + ": a read field a write cannot set yet" + (rule.refuse ? " — " + rule.refuse : ""));
    } else {
      const bad = rule(v);
      if (bad !== null) out.push(at + (bad.startsWith(".") || bad.startsWith("[") ? "" : " ") + bad);
    }
  }
  return out;
}

export type NodeKind = "FRAME" | "TEXT" | "INSTANCE" | "SVG" | "CLONE";
/** The kind a node spec is: CLONE when it names a node to copy, else its `type`, else INSTANCE when it names a
 *  `component`, TEXT when it has `text`, SVG when it has `svg` or `svgFile`, else FRAME. */
export function nodeKind(n: { type?: unknown; text?: unknown; runs?: unknown; component?: unknown; clone?: unknown; svg?: unknown; svgFile?: unknown }): NodeKind | null {
  if (n.clone !== undefined) return n.type === undefined ? "CLONE" : null;
  if (n.type === undefined) return n.component !== undefined ? "INSTANCE" : n.text !== undefined || n.runs !== undefined ? "TEXT" : n.svg !== undefined || n.svgFile !== undefined ? "SVG" : "FRAME";
  // A component and a component set are frames with more to them (component-spec.ts): every frame field applies.
  if (n.type === "COMPONENT" || n.type === "COMPONENT_SET") return "FRAME";
  return n.type === "FRAME" || n.type === "TEXT" || n.type === "INSTANCE" || n.type === "SVG" ? n.type : null;
}
/** The fields an INSTANCE node may carry: its place and size, and the component with its property values. Its
 *  content comes from the component, so everything else is refused on it. */
const INSTANCE_FIELDS = new Set(["type", "component", "props", "name", "handle", "hidden", "x", "y", "box", "renderBox", "reference", "fallback",
  "absolute", "grow", "alignSelf", "widthMode", "heightMode", "opacity", "tokens", "propRefs"]);
/** The fields an SVG node may carry: its drawing, its one colour, its place and size. Its layers come from the markup. */
const SVG_FIELDS = new Set(["type", "svg", "svgFile", "color", "name", "handle", "hidden", "x", "y", "box", "renderBox", "reference", "fallback",
  "absolute", "grow", "alignSelf", "widthMode", "heightMode", "opacity", "tokens", "propRefs"]);
/** The font fields a text style sets: on a styled text they are accepted and set nothing. */
export const STYLE_FONT_FIELDS = ["family", "weight", "size", "lineHeight", "letterSpacing", "case", "decoration", "variationSettings"] as const;
const SIDE_PAD = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const;
const CORNERS = [["tl", "topLeftRadius"], ["tr", "topRightRadius"], ["br", "bottomRightRadius"], ["bl", "bottomLeftRadius"]] as const;
const STROKE_SIDES = [["top", "strokeTopWeight"], ["right", "strokeRightWeight"], ["bottom", "strokeBottomWeight"], ["left", "strokeLeftWeight"]] as const;
const nameList = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** A (valid) paint is a raw value where a reference could stand: a solid without a variable. An image has no colour to
 *  bind, and a gradient's stops cannot be bound yet. */
const rawPaint = (p: Record<string, unknown>): boolean => p.type !== "image" && p.type !== "gradient" && p.tokens === undefined;
/** The raw values of one (valid) node where a reference could stand: each colour, spacing, radius and stroke weight
 *  without a variable, and a text without a text style. */
function unboundOf(n: Record<string, unknown>, kind: NodeKind): number {
  const t = isObj(n.tokens) ? n.tokens : {};
  const has = (k: string): boolean => t[k] !== undefined;
  // A paint style sets the node's paints (`styles.fill`) or stroke colours (`styles.stroke`): none of them is raw.
  const paintStyled = (k: string): boolean => isObj(n.styles) && n.styles[k] !== undefined;
  let c = 0;
  if (Array.isArray(n.fills) && !paintStyled("fill")) for (const p of n.fills) if (isObj(p) && rawPaint(p)) c++;
  // A drawing's colour (its one `color`, or the markup's own) without a variable.
  if (kind === "SVG") return has("color") ? 0 : 1;
  if (kind === "TEXT") {
    const styled = isObj(n.styles) && n.styles.text !== undefined;
    if (!styled) c++;
    if (n.fills === undefined && !has("fills") && !paintStyled("fill") && isObj(n.font) && n.font.color !== undefined) c++;
  }
  const st = isObj(n.strokes) ? n.strokes : null;
  if (st) {
    if (Array.isArray(st.colors) && !has("strokes") && !paintStyled("stroke")) c += st.colors.length;
    if (st.weight !== undefined && !has("strokeWeight")) c++;
    if (isObj(st.weights)) for (const [side, field] of STROKE_SIDES) if (st.weights[side] !== undefined && !has(field)) c++;
  }
  c += rawEffects(n);
  const l = isObj(n.layout) ? n.layout : null;
  if (l && l.display === "flex") {
    if (l.gap !== undefined && !has("itemSpacing")) c++;
    if (Array.isArray(l.padding)) SIDE_PAD.forEach((f) => { if (!has(f)) c++; });
    const track = l.flexDirection === "column" ? l.columnGap : l.rowGap;
    if (l.flexWrap !== undefined && track !== undefined && !has("counterAxisSpacing")) c++;
  }
  if (typeof n.radius === "number") { if (!CORNERS.every(([, f]) => has(f))) c++; }
  else if (isObj(n.radius)) for (const [k, f] of CORNERS) if (n.radius[k] !== undefined && !has(f)) c++;
  return c;
}
/** A node's (or a patch's) effects where an effect style could stand: each effect bound to no variable, unless an effect
 *  style (`styles.effect`) sets them all. */
function rawEffects(n: Record<string, unknown>): number {
  if (!Array.isArray(n.effects) || (isObj(n.styles) && n.styles.effect !== undefined)) return 0;
  return n.effects.filter((e) => isObj(e) && e.tokens === undefined).length;
}
/** The variables a list of effects names (`effects[i].tokens`), each once, in order. */
function effectVariables(effects: unknown): string[] {
  const out: string[] = [];
  if (Array.isArray(effects)) for (const e of effects) if (isObj(e) && isObj(e.tokens)) for (const v of Object.values(e.tokens)) if (typeof v === "string" && out.indexOf(v) < 0) out.push(v);
  return out;
}
/** Why a shadow's `spread` of a node may not show (Figma's typings, DropShadowEffect.spread: spread is "only accepted on
 *  rectangles and ellipses, or on frames, components, and instances with visible fill paints and `clipsContent`
 *  enabled"), or null. Checked live: Figma never refuses it. On a frame without both it keeps the spread but does not
 *  draw it, and on a text it drops it, so this is a warning, never a refusal. A paint style (`styles.fill`) or a fill variable (`tokens.fills` with no `fills` list) counts as a visible fill;
 *  a transparent paint never does, bound or not; a style's own effects are not seen. */
function spreadWarning(n: Record<string, unknown>, kind: NodeKind): string | null {
  if (!Array.isArray(n.effects) || (kind !== "FRAME" && kind !== "TEXT")) return null;
  // A spread bound to a variable (`tokens.spread`) may be nonzero whatever the raw value says.
  const spreads = (e: unknown): boolean => isObj(e) && ((isNum(e.spread) && e.spread !== 0) || (isObj(e.tokens) && e.tokens.spread !== undefined));
  const at = n.effects.map((e, i) => (spreads(e) ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return null;
  const which = at.map((i) => "`effects[" + i + "].spread`").join(", ");
  if (kind === "TEXT") return which + " is dropped: Figma keeps a shadow's spread only on frames, components, instances and shapes, not on a text";
  const t = isObj(n.tokens) ? n.tokens : {};
  // A paint the spec makes transparent (opacity 0, or a colour with alpha 0) is no visible fill, bound to a variable or
  // not: the writer keeps that alpha as the paint's opacity through the binding. Any other paint, a paint style, or a
  // fill variable may be visible, so it counts; `tokens.fills` beside a `fills` list only repeats the paints' own
  // bindings (tokenProblems), so then the paints alone decide.
  const visible = (p: unknown): boolean => {
    if (!isObj(p)) return false;
    if (p.opacity === 0) return false;
    // A gradient shows unless every stop of it is transparent.
    if (p.type === "gradient") return !(Array.isArray(p.stops) && p.stops.every((s) => { const sc = isObj(s) ? parseHexColor(s.color) : null; return !!sc && sc.a === 0; }));
    const c = typeof p.color === "string" ? parseHexColor(p.color) : null;
    return !(c && c.a === 0);
  };
  const filled = (Array.isArray(n.fills) ? n.fills.some(visible) : t.fills !== undefined) || (isObj(n.styles) && n.styles.fill !== undefined);
  if (n.clip === true && filled) return null;
  return which + " may not show: Figma draws a shadow's spread on a frame only when it clips its content (`clip: true`) and has a visible fill" + (n.clip === true ? " (it has no visible fill)" : filled ? " (it has no `clip: true`)" : " (it has neither)");
}
const isFlex = (n: Record<string, unknown>): boolean => isObj(n.layout) && n.layout.display === "flex";

/** A text node's font as Figma names it: family + style (`weight`), defaults filled in. */
export function fontOf(font: TreeFont | undefined): { family: string; weight: string } {
  // Only an OMITTED name takes the default; checkTree refuses an empty one (a name is never guessed).
  return { family: font && font.family !== undefined ? font.family : DEFAULT_FONT.family, weight: font && font.weight !== undefined ? font.weight : DEFAULT_FONT.weight };
}

/** The context `tokens` needs on a node of `kind` (its shape is checked by TOKEN_RULES): each field is one the kind
 *  has, a spacing field sits on an auto-layout frame, a size is not also `fill`/`hug`, and `fills`/`strokes` name the
 *  node's paints. */
function tokenProblems(n: Record<string, unknown>, t: Record<string, unknown>, kind: NodeKind, flex: boolean, inFlex: boolean, say: (m: string) => void): void {
  const fits = kind === "FRAME" ? FRAME_TOKENS : kind === "TEXT" ? TEXT_TOKENS : kind === "SVG" ? SVG_TOKENS : INSTANCE_TOKENS;
  const l = isObj(n.layout) ? n.layout : {};
  for (const k of Object.keys(t)) {
    if (t[k] === undefined || !settable(TOKEN_RULES, k)) continue;
    const at = "`tokens." + k + "`";
    if (fits.indexOf(k) < 0) { say(at + " is not on a" + (kind === "INSTANCE" || kind === "SVG" ? "n " : " ") + kind + " node" + (kind === "INSTANCE" ? " (its content comes from its component)" : kind === "SVG" ? " (its layers come from the markup: it binds `opacity`, and `color` for the drawing)" : "")); continue; }
    if ((k === "itemSpacing" || k.startsWith("padding")) && !flex) say(at + " needs auto-layout on the node (layout.display \"flex\")");
    if (k === "counterAxisSpacing" && (!flex || l.flexWrap === undefined)) say(at + " is the gap between wrapped tracks: it needs `layout.flexWrap: \"wrap\"`");
    if (k === "width" && n.widthMode !== undefined) say(at + " sizes the node, which `widthMode` already does; leave one out");
    if (k === "height" && n.heightMode !== undefined) say(at + " sizes the node, which `heightMode` already does; leave one out");
    if ((k === "minWidth" || k === "maxWidth" || k === "minHeight" || k === "maxHeight") && !flex && !inFlex) say(at + " needs auto-layout on the node or its parent");
  }
  const fills = nameList(t.fills);
  if (t.fills !== undefined && Array.isArray(n.fills)) {
    // The read writes a bound paint's variable both on the paint and here: here it adds nothing, so it must agree.
    const onPaints = n.fills.map((p) => (isObj(p) && isObj(p.tokens) ? p.tokens.color : undefined));
    for (const name of fills) if (onPaints.indexOf(name) < 0) say("`tokens.fills` names '" + name + "', which no paint in `fills` is bound to; bind the paint instead: `fills[i].tokens.color`");
  }
  const strokes = nameList(t.strokes);
  const colors = isObj(n.strokes) && Array.isArray(n.strokes.colors) ? n.strokes.colors : null;
  if (t.strokes !== undefined && colors && colors.length !== strokes.length) say("`tokens.strokes` names " + strokes.length + " variable" + (strokes.length === 1 ? "" : "s") + " for " + colors.length + " stroke colour" + (colors.length === 1 ? "" : "s") + "; give one per colour, in order (or leave `strokes.colors` out)");
}

/** A patch's check (patch-spec.ts checkPatch), handed to checkTreeWith: a copy's own fields and its edits are patches.
 *  Passed in rather than imported, as patch-spec.ts builds its rules from this module's when it loads. */
export type PatchCheck = (set: unknown, path: string) => { problems: string[]; summary: { refs: { variables: string[]; textStyles: string[]; paintStyles: string[]; effectStyles: string[] }; unbound: number; warnings: string[] } };

/** A node id as the read gives it (`12:34`): no spaces, one colon. A layer inside an instance (`I12:3;4:5`) is not copied
 *  on its own. */
const NODE_ID = /^[^\s:;]+:[^\s:;]+$/;
const INSTANCE_LAYER = /^I[^\s]*;/;
/** The fields a copy carries itself (its source, its edits, its place); every other field is a patch of the copy. */
const CLONE_RULES: Readonly<Record<string, Rule>> = {
  clone: (v) => (typeof v !== "string" ? "must be the id of the node to copy (e.g. \"12:34\")"
    : INSTANCE_LAYER.test(v) ? "'" + v + "' is a layer inside an instance, which is not copied on its own; copy the instance or a frame that holds it"
      : NODE_ID.test(v) ? null : "must be a node id (e.g. \"12:34\", as the read gives it); a copy names its source by id, never by name"),
  edits: (v) => (isObj(v) ? null : "must be an object of a layer of the source (its exact name, or its id) → the fields it changes"),
  handle: NODE_RULES.handle, key: NODE_RULES.key,
  x: num, y: num, absolute: trueOnly, grow: NODE_RULES.grow, alignSelf: NODE_RULES.alignSelf,
};
/** A copy's own fields that are not a patch, and why. */
const NOT_ON_CLONE: Readonly<Record<string, string>> = {
  type: "a copy's type is its source's, so the field is refused",
  children: "a copy's layers come from its source; change them with `edits` (a layer's name or id → its fields)",
};

/** The context a text's runs need (their shape passed runsShape and runFieldProblems): its `text`, if given, is the runs joined; a link and a
 *  list are on the runs, not beside them; the runs of one paragraph agree on its list; a text that follows a component
 *  property has one style. Shared by a tree spec's TEXT node and a patch (patch-spec.ts). */
export function runProblems(n: { text?: unknown; href?: unknown; list?: unknown; indent?: unknown; propRefs?: unknown }, runs: readonly TreeRun[], say: (m: string) => void): void {
  const joined = runs.map((r) => r.text).join("");
  if (n.text !== undefined && n.text !== joined) say("`text` is not the runs joined (" + JSON.stringify(joined.length > 60 ? joined.slice(0, 60) + "…" : joined) + "); leave `text` out with `runs`, or make the two match");
  for (const k of ["href", "list", "indent"]) if (n[k as "href"] !== undefined) say("`" + k + "` beside `runs`: give it on each run it is on, as the read does");
  if (isObj(n.propRefs) && n.propRefs.characters !== undefined) say("a text that follows a property (`propRefs.characters`) shows the property's value in one style; leave `runs` out");
  for (const p of runParagraphs(runs)) {
    const first = p.runs[0];
    if (!first) continue;
    for (const r of p.runs.slice(1)) {
      for (const k of ["list", "indent", "paragraphIndent"] as const) {
        if (r.run[k] === first.run[k]) continue;
        say("`runs[" + first.index + "]` and `runs[" + r.index + "]` are in one paragraph but differ in `" + k + "` (a paragraph is in one list, at one level, with one indent); give them the same, or start a new line between them");
      }
    }
  }
}
/** What a text's (valid) runs need from the file and leave raw: the fonts its runs without a text style use (a family or
 *  weight left out is the node's), the text styles and variables they name, their colours without a variable, and the
 *  font fields a styled run gives that its style sets (`unset`, by path). `styled`: the node names a text style. */
export function runSummary(runs: readonly TreeRun[], nodeFont: { family?: unknown; weight?: unknown } | undefined, styled: boolean): { fonts: Array<{ family: string; weight: string }>; textStyles: string[]; variables: string[]; unbound: number; unset: string[]; faded: string[] } {
  const out = { fonts: [] as Array<{ family: string; weight: string }>, textStyles: [] as string[], variables: [] as string[], unbound: 0, unset: [] as string[], faded: [] as string[] };
  // A run with characters that is not the whole text: Figma drops the opacity of a colour variable bound to a range.
  const partial = runs.filter((r) => r.text.length > 0).length > 1;
  const add = (list: string[], v: string): void => { if (list.indexOf(v) < 0) list.push(v); };
  const base = { family: typeof (nodeFont && nodeFont.family) === "string" ? String(nodeFont && nodeFont.family) : undefined, weight: typeof (nodeFont && nodeFont.weight) === "string" ? String(nodeFont && nodeFont.weight) : undefined };
  runs.forEach((r, i) => {
    const f = r.font || {};
    const overStyle = styled || r.textStyle !== undefined;
    if (r.textStyle !== undefined) add(out.textStyles, r.textStyle);
    const fills = r.tokens && r.tokens.fills;
    const fill = typeof fills === "string" ? fills : Array.isArray(fills) ? fills[0] : undefined;
    if (fill !== undefined) add(out.variables, fill);
    else if (f.color !== undefined) out.unbound++;
    // A bound colour with an alpha of its own, on part of the text, lands opaque (seen live, #177): said, not refused.
    const c = fill !== undefined && partial ? parseHexColor(f.color) : null;
    if (c && c.a !== undefined && c.a < 1) out.faded.push("`runs[" + i + "].font.color` " + JSON.stringify(f.color) + " bound to '" + fill + "'");
    if (overStyle) {
      for (const k of RUN_STYLE_FONT_FIELDS) if (f[k] !== undefined) out.unset.push("`runs[" + i + "].font." + k + "`");
    } else if (f.family !== undefined || f.weight !== undefined) {
      const family = f.family !== undefined ? f.family : base.family;
      const weight = f.weight !== undefined ? f.weight : base.weight;
      const font = fontOf({ ...(family !== undefined ? { family } : {}), ...(weight !== undefined ? { weight } : {}) });
      if (!out.fonts.some((x) => x.family === font.family && x.weight === font.weight)) out.fonts.push(font);
    }
  });
  return out;
}

/** The end of the warning for runs whose bound colour has an alpha (runSummary `faded`). */
export const FADED_RUN = (n: number): string => " " + (n === 1 ? "lands" : "land") + " at full strength: Figma keeps no opacity of its own on a colour variable bound to part of a text (only on the whole text's); give the run a variable whose colour has that alpha, or make it one run for the whole text";

/** The context a node's place needs, shared by built nodes and copies: a fill, `absolute`, `grow` and `alignSelf` need a
 *  parent with auto-layout, and an `absolute` child is out of the flow. */
function placeProblems(n: Record<string, unknown>, parentFlex: boolean | null, say: (m: string) => void, warn: (m: string) => void): void {
  const isRoot = parentFlex === null;
  for (const axis of ["widthMode", "heightMode"] as const) {
    if (n[axis] === "fill" && parentFlex !== true) say("`" + axis + ": \"fill\"` needs a parent with auto-layout" + (isRoot ? " (this is the root)" : ""));
  }
  if (parentFlex !== true) {
    for (const k of ["absolute", "grow", "alignSelf"]) if (n[k] !== undefined) say("`" + k + "` needs a parent with auto-layout");
  }
  if (n.absolute === true && parentFlex === true) {
    // Out of the flow, a child cannot fill or grow in it: Figma refuses these on an absolute child mid-build.
    for (const axis of ["widthMode", "heightMode"] as const) if (n[axis] === "fill") say("`" + axis + ": \"fill\"` is not on an `absolute` child (it is out of the auto-layout flow)");
    if (n.grow === 1) say("`grow: 1` is not on an `absolute` child (it is out of the auto-layout flow)");
    if (n.alignSelf === "stretch") say("`alignSelf: \"stretch\"` is not on an `absolute` child (it is out of the auto-layout flow)");
  }
  if (parentFlex === true && n.absolute !== true && (n.x !== undefined || n.y !== undefined)) {
    warn("`x`/`y` have no effect inside auto-layout (add `absolute: true` to place it)");
  }
}

/** What checkTreeWith answers. */
export interface TreeCheck {
  problems: string[];
  summary: TreeSummary;
  /** the tree to build: the spec with its fragments placed and its row tables spread (null when it has problems) */
  expanded: TreeNodeSpec | null;
  /** the path each node of `expanded` has in the spec as written, for a node whose place in `expanded` differs */
  labels: ReadonlyMap<object, string>;
}

/**
 * The check of a whole spec: every problem (empty when it is valid) and, for a valid one, what it makes and the tree the
 * plugin builds (`expanded`: the spec with its fragments placed and its row tables spread, tree-expand.ts; the spec
 * itself when it has neither). `patch` checks a copy's own fields and its edits (tree-check.ts passes checkPatch).
 */
export function checkTreeWith(spec: unknown, patch: PatchCheck): TreeCheck {
  const problems: string[] = [];
  const summary: TreeSummary = { frames: 0, texts: 0, instances: 0, svgs: 0, clones: 0, sources: [], refs: { components: [], variables: [], textStyles: [], paintStyles: [], effectStyles: [] }, unbound: 0, handles: [], fonts: [], warnings: [] };
  const ex = expandTree(spec, MAX_TREE_NODES);
  if (ex.problems.length) return { problems: ex.problems, summary, expanded: null, labels: ex.labels };
  summary.warnings.push(...ex.warnings);
  const tree = ex.tree;
  // A component root (component-spec.ts): its type, its declared properties (by name, for the layers' `propRefs`) and
  // which of them a layer uses; a set's variant properties are its variants' names.
  const root = componentRootOf(tree);
  const variantList: readonly unknown[] = root && root.type === "COMPONENT_SET" && isObj(tree) && Array.isArray(tree.children) ? tree.children : [];
  const firstVariant = variantList[0];
  const columns = isObj(firstVariant) && typeof firstVariant.name === "string" ? variantColumns(firstVariant.name) : [];
  const declared = isObj(tree) ? propDefsOf(tree) : [];
  const comp = root && isObj(tree) ? { ...root, defs: new Map<string, PropDefType>(declared.map(([k, d]) => [k, d.type] as const)), defaults: new Map<string, string | boolean>(declared.map(([k, d]) => [k, d.default] as const)), used: new Set<string>() } : null;
  const seenHandles = new Set<string>();
  const seenFonts = new Set<string>();
  const addRef = (list: string[], name: unknown): void => { if (typeof name === "string" && list.indexOf(name) < 0) list.push(name); };
  let count = 0;
  let tooMany = false;
  const handleOf = (n: Record<string, unknown>, say: (m: string) => void): void => {
    if (typeof n.handle !== "string" || !n.handle) return;
    if (seenHandles.has(n.handle)) say("handle '" + n.handle + "' is used twice; a handle names one node");
    seenHandles.add(n.handle);
  };
  /** A copy (`clone`): its own fields, the patch of the copy, its edits. It has no children of its own. */
  const cloneNode = (n: Record<string, unknown>, path: string, parentFlex: boolean | null): void => {
    const before = problems.length;
    const say = (msg: string): void => { problems.push(path + ": " + msg); };
    const own: Record<string, unknown> = {};
    const set: Record<string, unknown> = {};
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (v === undefined) continue;
      if (Object.prototype.hasOwnProperty.call(NOT_ON_CLONE, k)) problems.push(path + "." + k + ": not on a copy — " + NOT_ON_CLONE[k]);
      // Own properties, whatever the key: one named "__proto__" must be checked (and refused), not become a prototype.
      else Object.defineProperty(Object.prototype.hasOwnProperty.call(CLONE_RULES, k) ? own : set, k, { value: v, enumerable: true, writable: true, configurable: true });
    }
    problems.push(...objectProblems(own, CLONE_RULES, path));
    const self = Object.keys(set).length ? patch(set, path) : null;
    if (self) problems.push(...self.problems);
    if (parentFlex !== null && n.key !== undefined) say("`key` names a whole result, so only the root carries it");
    else if (n.key !== undefined) say("a copy as the root cannot carry a `key` yet (a re-send would make a second copy); put the copy in a frame that carries the key");
    if (parentFlex === null && n.hidden !== undefined) say("`hidden` on the root copy: the copy shows what its source shows; hide it with a patch once it has landed");
    placeProblems(n, parentFlex, say, (m) => summary.warnings.push(path + ": " + m));
    const edits: Array<ReturnType<PatchCheck>> = [];
    if (isObj(n.edits)) {
      const keys = Object.keys(n.edits).filter((k) => isObj(n.edits) && n.edits[k] !== undefined);
      if (!keys.length) say("`edits` is empty; leave it out for an exact copy");
      for (const k of keys) {
        if (!k.trim()) { say("`edits` has an empty layer name"); continue; }
        if (n.clone === k) { say("`edits` names the source itself ('" + k + "'); change the copy with the node's own fields"); continue; }
        const r = patch(n.edits[k], path + ".edits[" + JSON.stringify(k) + "]");
        problems.push(...r.problems);
        edits.push(r);
      }
    }
    handleOf(n, say);
    if (problems.length !== before) return;
    summary.clones++;
    addRef(summary.sources, n.clone);
    if (typeof n.handle === "string" && n.handle) summary.handles.push(n.handle);
    for (const r of self ? [self, ...edits] : edits) {
      for (const v of r.summary.refs.variables) addRef(summary.refs.variables, v);
      for (const t of r.summary.refs.textStyles) addRef(summary.refs.textStyles, t);
      for (const t of r.summary.refs.paintStyles) addRef(summary.refs.paintStyles, t);
      for (const t of r.summary.refs.effectStyles) addRef(summary.refs.effectStyles, t);
      summary.unbound += r.summary.unbound;
      summary.warnings.push(...r.summary.warnings);
    }
  };
  const walk = (n: unknown, at: string, depth: number, parentFlex: boolean | null): void => {
    if (++count > MAX_TREE_NODES) { tooMany = true; return; }
    // The path as the agent wrote it: a row or a fragment's layer has its own (tree-expand.ts).
    const label = isObj(n) ? ex.labels.get(n) : undefined;
    const path = label !== undefined ? label : at;
    if (!isObj(n)) { problems.push(path + ": must be a node object"); return; }
    if (depth > MAX_TREE_DEPTH) { problems.push(path + ": nested deeper than " + MAX_TREE_DEPTH + " levels"); return; }
    if (n.clone !== undefined) { cloneNode(n, path, parentFlex); return; }
    const before = problems.length;
    const isRoot = parentFlex === null;
    const compType = n.type === "COMPONENT" || n.type === "COMPONENT_SET" ? n.type : null;
    const isCompRoot = isRoot && compType !== null;
    // A variant: a child of a COMPONENT_SET root (the set's table made it: tree-expand.ts).
    const isVariant = depth === 1 && comp !== null && comp.type === "COMPONENT_SET";
    // On a component root `props` declares the properties (checked below), so the value check is not run on it.
    const fields: Record<string, unknown> = {};
    for (const k of Object.keys(n)) if (!(isCompRoot && k === "props")) Object.defineProperty(fields, k, { value: n[k], enumerable: true, writable: true, configurable: true });
    problems.push(...objectProblems(fields, NODE_RULES, path));
    const kind = nodeKind(n);
    if (kind === null) problems.push(path + ".type: '" + String(n.type) + "' cannot be written yet (FRAME, TEXT, INSTANCE and SVG can; COMPONENT and COMPONENT_SET on the root)");
    const flex = isFlex(n);
    const say = (msg: string): void => { problems.push(path + ": " + msg); };
    if (compType !== null && !isRoot && !(isVariant && compType === "COMPONENT")) {
      say("`type: \"" + compType + "\"` is only on the spec's root: a component is made whole, by a spec of its own (put an instance of it here, by name, once it exists)");
    }
    if (isVariant && compType !== "COMPONENT") say("a component set holds only its variants (each a COMPONENT)");
    if (isCompRoot) {
      if (typeof n.name !== "string" || !n.name.trim()) say("a component needs a `name`: a later spec uses it by that name, and sending the same name again updates it in place");
      if (n.key !== undefined) say("a component's name is its key: leave `key` out (the same name sent again updates it in place)");
      if (n.component !== undefined && n.component !== n.name) say("`component` on a component root is only the read's echo of its own `name`; leave it out");
      if (n.props !== undefined) problems.push(...propDefsProblems(n.props, path + ".props", columns));
    }
    if (isVariant && n.props !== undefined) say("a variant's properties are the set's: declare them in the root's `props`");
    if (isVariant && n.key !== undefined) say("a component's name is its key: leave `key` out");
    if (n.propRefs !== undefined && isObj(n.propRefs) && propRefsShape(n.propRefs) === null) {
      if (!comp) say("`propRefs` wires a layer to a property of the component it is in, so it is only inside a COMPONENT or COMPONENT_SET root");
      else if (isCompRoot || isVariant) say("`propRefs` wires a layer inside the component to one of its properties; the component itself cannot be wired");
      else {
        for (const f of PROP_REF_FIELDS) {
          const prop = n.propRefs[f];
          if (typeof prop !== "string") continue;
          const at = "`propRefs." + f + "`";
          const want = PROP_REF_TYPES[f];
          const has = comp.defs.get(prop);
          if (has === undefined) {
            const near = nearestNames(prop, [...comp.defs.keys()]);
            say(at + " names '" + prop + "', which the component does not declare in its root's `props`" + (near.length ? "; closest: " + quoteList(near) : comp.defs.size ? "; it declares " + quoteList([...comp.defs.keys()]) : " (it declares none)"));
            continue;
          }
          comp.used.add(prop);
          if (has !== want) say(at + " names '" + prop + "', a " + has + " property; `" + f + "` follows a " + want + " property");
          if (f === "characters" && kind !== "TEXT") say(at + ": only a TEXT layer's text follows a property");
          // A field a property drives shows the property's default (the set's, for a variant's layer): a different value
          // here would be written to a field Figma keeps bound to the property.
          const def = comp.defaults.get(prop);
          if (has === want && f === "characters" && n.text !== undefined && n.text !== def) say("`text` " + JSON.stringify(n.text) + " differs from the default of '" + prop + "' (" + JSON.stringify(def) + "), which the text follows (`propRefs.characters`); change the property's default instead");
          if (has === want && f === "visible" && n.hidden !== undefined && typeof def === "boolean" && n.hidden !== !def) say("`hidden: " + String(n.hidden) + "` differs from the default of '" + prop + "' (" + String(def) + "), which the layer's visibility follows (`propRefs.visible`); change the property's default instead");
          if (f === "mainComponent" && kind !== "INSTANCE") say(at + ": only an INSTANCE swaps its component (this is a " + String(kind) + ")");
        }
      }
    }
    if (!isRoot && n.key !== undefined) say("`key` names a whole result, so only the root carries it");
    if (kind === "TEXT") {
      if (typeof n.text !== "string" && n.runs === undefined) say("a TEXT node needs `text` (or `runs`)");
      if (Array.isArray(n.runs) && runsShape(n.runs) === null) {
        const bad = runFieldProblems(n.runs, path + ".runs");
        problems.push(...bad);
        if (!bad.length) runProblems(n, n.runs as TreeRun[], say);
      }
      for (const k of ["children", "layout", "clip", "radius", "sizeLimits", "strokesInLayout"]) if (n[k] !== undefined) say("`" + k + "` is not on a TEXT node");
      for (const k of ["svg", "svgFile", "color"]) if (n[k] !== undefined) say("`" + k + "` is only on an SVG node");
      if (n.maxLines !== undefined && n.truncate !== true) summary.warnings.push(path + ": `maxLines` has no effect without `truncate: true`, so it is not set");
    } else if (kind === "FRAME") {
      for (const k of ["text", "font", "runs", "href", "list", "indent", "autoResize", "truncate", "maxLines"]) if (n[k] !== undefined) say("`" + k + "` is only on a TEXT node (give the node `text`)");
      for (const k of ["svg", "svgFile", "color"]) if (n[k] !== undefined) say("`" + k + "` is only on an SVG node");
    } else if (kind === "SVG") {
      if (n.svg === undefined && n.svgFile === undefined) say("an SVG node needs `svg` (its markup) or `svgFile` (a path to an .svg file, read by the server)");
      for (const k of Object.keys(n)) if (n[k] !== undefined && !SVG_FIELDS.has(k) && settable(NODE_RULES, k)) say("`" + k + "` is not on an SVG node (its layers come from the markup; recolour it with `color`)");
      for (const axis of ["widthMode", "heightMode"] as const) if (n[axis] === "hug") say("`" + axis + ": \"hug\"` is not on an SVG node (it has no auto-layout; give `box`, or `fill` in an auto-layout parent)");
      if (isObj(n.propRefs) && (n.propRefs.characters !== undefined || n.propRefs.mainComponent !== undefined)) say("an SVG node follows only a boolean property (`propRefs.visible`)");
    } else if (kind === "INSTANCE") {
      if (n.component === undefined) say("an INSTANCE node needs `component` (a component's name, key or id)");
      for (const k of Object.keys(n)) if (n[k] !== undefined && !INSTANCE_FIELDS.has(k) && settable(NODE_RULES, k)) say("`" + k + "` is not on an INSTANCE node (its content comes from its component; set its `props`)");
    }
    if (kind !== "INSTANCE") for (const k of ["component", "props"]) if (n[k] !== undefined && !isCompRoot && !(isVariant && k === "props")) say("`" + k + "` is only on an INSTANCE node");
    if (isObj(n.styles) && n.styles.text !== undefined && kind !== "TEXT") say("`styles.text` is only on a TEXT node");
    for (const axis of ["widthMode", "heightMode"] as const) {
      // An instance hugs when its component has auto-layout: only the file knows, so the plugin checks it.
      if (n[axis] === "hug" && !flex && kind === "FRAME") say("`" + axis + ": \"hug\"` needs the node itself to have auto-layout (layout.display \"flex\") or be TEXT");
    }
    if (isObj(n.tokens) && kind !== null && kind !== "CLONE") tokenProblems(n, n.tokens, kind, flex, parentFlex === true, say);
    placeProblems(n, parentFlex, say, (m) => summary.warnings.push(path + ": " + m));
    if (n.sizeLimits !== undefined && !flex && parentFlex !== true) say("`sizeLimits` needs auto-layout on the node or its parent");
    if (kind === "FRAME" && n.strokesInLayout === true && !flex) summary.warnings.push(path + ": `strokesInLayout` has no effect without auto-layout on the frame, so it is not set");
    if (kind !== null) { const spread = spreadWarning(n, kind); if (spread !== null) summary.warnings.push(path + ": " + spread); }
    if (isObj(n.layout) && n.layout.display === "flex") {
      // Values Figma refuses, or ignores, only in context: caught here so nothing is sent that fails mid-build.
      const l = n.layout;
      const column = l.flexDirection === "column";
      if (l.alignItems === "baseline" && column) say("`layout.alignItems: \"baseline\"` works only in a row (Figma refuses it in a column)");
      if (l.flexWrap === undefined) for (const k of ["rowGap", "columnGap", "alignContent"]) if (l[k] !== undefined) say("`layout." + k + "` needs `flexWrap: \"wrap\"`");
      if (l.flexWrap !== undefined && (column ? l.rowGap : l.columnGap) !== undefined) {
        say("`layout." + (column ? "rowGap" : "columnGap") + "` is the main-axis gap in a wrapping " + (column ? "column" : "row") + "; use `gap`, and `" + (column ? "columnGap" : "rowGap") + "` between the wrapped tracks");
      }
    }
    if (kind === "TEXT" && isObj(n.strokes) && n.strokes.weights !== undefined) say("`strokes.weights` (per side) is not on a TEXT node; use `strokes.weight`");
    if (isObj(n.sizeLimits)) {
      const m = n.sizeLimits;
      if (isNum(m.minWidth) && isNum(m.maxWidth) && m.minWidth > m.maxWidth) say("`sizeLimits.minWidth` is above `maxWidth`");
      if (isNum(m.minHeight) && isNum(m.maxHeight) && m.minHeight > m.maxHeight) say("`sizeLimits.minHeight` is above `maxHeight`");
    }
    if (isObj(n.layout) && n.layout.mode === "absolute") {
      const l = n.layout;
      if (l.display !== undefined) say("`layout` is either `display: \"flex\"` or `mode: \"absolute\"`, not both");
      // No auto-layout: its fields would be dropped, so they are refused (width/height are the frame's size either way).
      else for (const k of Object.keys(l)) if (l[k] !== undefined && k !== "mode" && k !== "width" && k !== "height" && settable(LAYOUT_RULES, k)) say("`layout." + k + "` is an auto-layout field; `mode: \"absolute\"` has none (use `display: \"flex\"`)");
    }
    if (isObj(n.layout) && n.layout.display === undefined && n.layout.mode === undefined) say("`layout` needs `display: \"flex\"` (or `mode: \"absolute\"` for none)");
    handleOf(n, say);
    if (problems.length === before && kind !== null && kind !== "CLONE") {
      const styled = isObj(n.styles) && typeof n.styles.text === "string";
      if (kind === "TEXT") {
        summary.texts++;
        if (styled) {
          const set = isObj(n.font) ? STYLE_FONT_FIELDS.filter((k) => isObj(n.font) && n.font[k] !== undefined) : [];
          if (set.length) summary.warnings.push(path + ": " + set.map((k) => "`font." + k + "`").join(", ") + " " + (set.length === 1 ? "is" : "are") + " set by the text style, so " + (set.length === 1 ? "it is" : "they are") + " not set");
        } else {
          const f = fontOf(isObj(n.font) ? n.font : undefined);
          const key = f.family + "|" + f.weight;
          if (!seenFonts.has(key)) { seenFonts.add(key); summary.fonts.push(f); }
        }
        if (Array.isArray(n.runs)) {
          const r = runSummary(n.runs as TreeRun[], isObj(n.font) ? n.font : undefined, styled);
          for (const f of r.fonts) { const key = f.family + "|" + f.weight; if (!seenFonts.has(key)) { seenFonts.add(key); summary.fonts.push(f); } }
          for (const t of r.textStyles) addRef(summary.refs.textStyles, t);
          for (const v of r.variables) addRef(summary.refs.variables, v);
          summary.unbound += r.unbound;
          if (r.faded.length) summary.warnings.push(path + ": " + r.faded.join(", ") + FADED_RUN(r.faded.length));
          if (r.unset.length) summary.warnings.push(path + ": " + r.unset.join(", ") + " " + (r.unset.length === 1 ? "is" : "are") + " set by the text style, so " + (r.unset.length === 1 ? "it is" : "they are") + " not set (over a text style a run sets only `weight`, `decoration`, `color` and `href`; a weight that differs from the style's takes its characters out of the style)");
        }
      } else if (kind === "INSTANCE") summary.instances++;
      else if (kind === "SVG") summary.svgs++;
      else if (compType === null) summary.frames++;
      if (typeof n.handle === "string" && n.handle) summary.handles.push(n.handle);
      if (kind === "INSTANCE") addRef(summary.refs.components, n.component);
      if (isCompRoot) for (const c of propDefComponents(n)) addRef(summary.refs.components, c);
      if (styled && isObj(n.styles)) addRef(summary.refs.textStyles, n.styles.text);
      if (isObj(n.styles)) for (const k of ["fill", "stroke"]) if (typeof n.styles[k] === "string") addRef(summary.refs.paintStyles, n.styles[k]);
      if (isObj(n.styles)) addRef(summary.refs.effectStyles, n.styles.effect);
      for (const name of effectVariables(n.effects)) addRef(summary.refs.variables, name);
      if (Array.isArray(n.fills)) for (const p of n.fills) if (isObj(p) && isObj(p.tokens)) addRef(summary.refs.variables, p.tokens.color);
      if (isObj(n.tokens)) for (const v of Object.values(n.tokens)) for (const name of nameList(v)) addRef(summary.refs.variables, name);
      summary.unbound += unboundOf(n, kind);
    }
    if (Array.isArray(n.children)) n.children.forEach((c, i) => walk(c, path + ".children[" + i + "]", depth + 1, flex));
  };
  if (!isObj(tree)) problems.push("tree: must be a node object (the root frame)");
  else {
    walk(tree, "tree", 0, null);
    if (comp && isObj(tree)) {
      for (const name of comp.defs.keys()) if (!comp.used.has(name)) summary.warnings.push("tree.props[" + JSON.stringify(name) + "]: no layer uses it (wire one with `propRefs`), so an instance can set it but nothing shows it");
      summary.component = { type: comp.type, name: comp.name, variants: comp.type === "COMPONENT_SET" && Array.isArray(tree.children) ? tree.children.length : 0, props: [...comp.defs.keys()] };
    }
    const k = nodeKind(tree);
    if (k !== "FRAME" && k !== "CLONE") problems.push("tree: the root must be a FRAME (a screen)" + (k === "INSTANCE" || k === "TEXT" || k === "SVG" ? "; put the " + (k === "INSTANCE" ? "instance" : k === "SVG" ? "drawing (an icon: inside a COMPONENT root)" : "text") + " inside one" : ""));
    if (tooMany) problems.push("tree: more than " + MAX_TREE_NODES + " nodes — send a large screen as several trees");
  }
  return { problems, summary, expanded: problems.length || !isObj(tree) ? null : tree, labels: ex.labels };
}

/** The refusal for an invalid spec: every problem (each starting with its path), one per line. */
export function treeRefusal(problems: readonly string[]): string {
  const first = problems[0];
  if (problems.length === 1 && first !== undefined) return first + ". Nothing was changed.";
  return problems.length + " problems in the tree spec — nothing was changed:\n" + problems.join("\n");
}

/** The size a frame spec gives itself, each side or undefined: its `box`, else its `layout`'s width and height (the
 *  build resizes a frame to these; a side not given keeps Figma's new-frame size or hugs, by its widthMode/heightMode). */
export function givenSize(spec: Pick<TreeNodeSpec, "box" | "layout">): { w: number | undefined; h: number | undefined } {
  return { w: spec.box ? spec.box.w : spec.layout && spec.layout.width, h: spec.box ? spec.box.h : spec.layout && spec.layout.height };
}

/** The space around and between the variants of a set without auto-layout, laid out in one column. */
export const VARIANT_GAP = 20;
/** A variant as its set's column sees it: its place in the set and its size. */
export interface VariantBox { x: number; y: number; width: number; height: number }
/**
 * The one column a set without auto-layout lays its variants out in, in order (component-build.ts arrangeVariants): each
 * one `moves` says at VARIANT_GAP from the left, VARIANT_GAP below the lowest before it; the others where they are.
 * `at`: where each goes (null: it stays). `width`×`height`: what holds them all with VARIANT_GAP around (0×0: none).
 */
export function variantColumn(boxes: readonly VariantBox[], moves: (i: number) => boolean): { at: Array<{ x: number; y: number } | null>; width: number; height: number } {
  const at: Array<{ x: number; y: number } | null> = [];
  let y = VARIANT_GAP;
  let width = 0;
  let height = 0;
  boxes.forEach((b, i) => {
    const to = moves(i) ? { x: VARIANT_GAP, y } : null;
    at.push(to);
    const bx = to ? to.x : b.x, by = to ? to.y : b.y;
    y = Math.max(y, by + b.height + VARIANT_GAP);
    width = Math.max(width, bx + b.width + VARIANT_GAP);
    height = Math.max(height, by + b.height + VARIANT_GAP);
  });
  return { at, width, height };
}

/** A new root's size, as the build sizes it, where the spec says it: the sides givenSize gives; for a set without
 *  auto-layout and no size of its own, the column its variants are laid out in (variantColumn; a variant's side the spec
 *  does not give is `unknown`'s). A side it cannot say before the build (a hugging auto-layout) is undefined. */
export function builtSize(spec: TreeNodeSpec, unknown: number): { w: number | undefined; h: number | undefined } {
  const given = givenSize(spec);
  // A `box` with neither side (only the read's x/y) still counts as sized: the build then leaves the set's size be
  // (component-build.ts arrangeVariants), so the column is not its size either.
  if (given.w !== undefined || given.h !== undefined || spec.box !== undefined || spec.type !== "COMPONENT_SET" || (spec.layout && spec.layout.display === "flex")) return given;
  const variants = spec.children || [];
  const col = variantColumn(variants.map((v) => {
    const g = givenSize(v);
    return { x: v.x !== undefined ? v.x : 0, y: v.y !== undefined ? v.y : 0, width: g.w !== undefined ? g.w : unknown, height: g.h !== undefined ? g.h : unknown };
  }), (i) => { const v = variants[i]; return !v || (v.x === undefined && v.y === undefined); });
  return col.width > 0 && col.height > 0 ? { w: col.width, h: col.height } : given;
}

/** A spec root's size in words: "320×200", or "320 wide, height hugs content" when only one side is given (the other
 *  is said by its `heightMode` / `widthMode`; without one it keeps the size Figma gives a new frame); "" when neither is
 *  given. The dry run's sentence and the review card both say it this way. */
export function sizePhrase(spec: TreeNodeSpec): string {
  const { w, h } = givenSize(spec);
  const other = (mode: "fill" | "hug" | undefined, side: string): string =>
    side + (mode === "hug" ? " hugs content" : mode === "fill" ? " fills its parent" : " left at Figma's default");
  if (typeof w === "number" && typeof h === "number") return w + "×" + h;
  if (typeof w === "number") return w + " wide, " + other(spec.heightMode, "height");
  if (typeof h === "number") return h + " tall, " + other(spec.widthMode, "width");
  return "";
}

/** One sentence of what a valid spec creates: the dry run's `change`. `place` is where the op lands (its page and
 *  section, and whether it makes them: place-spec.ts); the current page when it names none. */
export function describeTree(spec: TreeNodeSpec, place: Place | undefined, s: TreeSummary): string {
  const sized = sizePhrase(spec);
  const size = sized ? " " + sized : "";
  const al = spec.layout && spec.layout.display === "flex" ? ", " + (spec.layout.flexDirection === "column" ? "vertical" : "horizontal") + " auto-layout" : "";
  const nodes = s.frames + s.texts + s.instances + s.svgs + s.clones;
  const plural = (n: number, one: string): string => n + " " + one + (n === 1 ? "" : "s");
  const p: Place = place || {};
  const at = spec.x !== undefined || spec.y !== undefined ? " at " + (spec.x !== undefined ? spec.x : "auto") + "," + (spec.y !== undefined ? spec.y : "auto") : "";
  const where = describePlace(p) + (p.section !== undefined
    ? (at ? at + " inside it" : ", placed beside the frames already in it") + " (the section grows if needed)"
    : at || ", placed beside the existing frames");
  const edited = (n: TreeNodeSpec): string => {
    const e = n.edits ? Object.keys(n.edits).length : 0;
    return e ? " with " + plural(e, "layer") + " changed" : "";
  };
  const c = s.component;
  const what = c ? (c.type === "COMPONENT_SET" ? "component set '" + c.name + "' of " + plural(c.variants, "variant") : "component '" + c.name + "'") : "frame '" + (spec.name || "Frame") + "'";
  const parts = [spec.clone !== undefined
    ? "creates a copy of node " + spec.clone + (spec.name !== undefined ? " named '" + spec.name + "'" : "") + edited(spec) + " " + where
    : "creates " + what + size + al + " with " + nodes + " node" + (nodes === 1 ? "" : "s") + (c ? " inside" : "") +
      " (" + plural(s.frames, "frame") + ", " + plural(s.texts, "text") + (s.instances ? ", " + plural(s.instances, "instance") : "") + (s.svgs ? ", " + plural(s.svgs, "SVG drawing") : "") +
      (s.clones ? ", " + s.clones + (s.clones === 1 ? " copy" : " copies") : "") + ") " + where,
  ];
  if (s.clones > (spec.clone !== undefined ? 1 : 0)) parts.push("copies node" + (s.sources.length === 1 ? " " : "s ") + quoteList(s.sources) + " (each copy with its layers and their values; a source stays as it is)");
  if (c && c.props.length) parts.push("properties " + quoteList(c.props));
  if (c) parts.push("a component's name is its key: when the file has a component named '" + c.name + "' that a write made, it is updated in place instead (same ids, so its instances follow) and the reply lists only what changed; one made by hand is refused");
  if (spec.key !== undefined) parts.push("key '" + spec.key + "': when the file already holds this key's earlier result, that result is updated in place instead (same ids, only the fields that differ from the spec sent last time) and the reply lists only what changed");
  if (s.handles.length) parts.push("ids come back for " + quoteList(s.handles));
  if (s.fonts.length) parts.push("fonts " + quoteList(s.fonts.map((f) => f.family + " " + f.weight)));
  const { components, variables, textStyles, paintStyles, effectStyles } = s.refs;
  if (components.length) parts.push("components " + quoteList(components));
  if (variables.length) parts.push("variables " + quoteList(variables));
  if (textStyles.length) parts.push("text styles " + quoteList(textStyles));
  if (paintStyles.length) parts.push("paint styles " + quoteList(paintStyles));
  if (effectStyles.length) parts.push("effect styles " + quoteList(effectStyles));
  if (s.unbound) parts.push(plural(s.unbound, "raw value") + " left unbound");
  const checked = (components.length + variables.length + textStyles.length + paintStyles.length + effectStyles.length
    ? (p.section !== undefined ? "the page, its section, fonts and names" : "the page, fonts and names") + " are checked against the file when applied (a library item is imported only then)"
    : (p.section !== undefined ? "the page, its section and fonts" : "the page and fonts") + " are checked against the file when applied") + (s.clones ? "; so are the nodes copied and the layers their edits name" : "");
  return parts.join("; ") + " — " + checked + ", and nothing lands unless all of it does";
}

// ---------------------------------------------------------------- shared with patch-spec.ts
// A patch (patch-spec.ts) sets the same fields on an existing node: it checks each value with the rule the tree spec
// uses for that field, so a value one accepts the other accepts too.
export type { Check, Rule };
export { LAYOUT_RULES, NODE_RULES, STROKE_RULES, STYLE_RULES, SIDES, effectVariables, effectsCheck, fillsCheck, hex, isObj, isRefuse, nonNeg, objOf, objectProblems, oneOf, propsCheck, rawEffects, rawPaint, ref, refs, refuse, size, str, unit };

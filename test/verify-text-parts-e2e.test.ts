// End-to-end tests for how a text's size, width and colour are judged (#546, #550, #551): the BUILT verify-probe.js in a real chromium
// between the real `verify-screen --expect` and `--compare`, on one invented screen. Each case is a design text and pages of it: built
// right in the ordinary ways, which have no row, and built wrong in the same way, which have the rows named.
//
// The widths are as Figma 2026-12 makes them, checked on some 2900 texts of real exports against the same font files in Chromium: the ink
// (`renderBox`) is the letters' own to within 0.3px, and a box that hugs them is that with its side bearings, WITHOUT the letter spacing
// after the last letter, rounded up to a whole pixel (one text in a thousand has a pixel more: `one two three` here). No page sets
// `text-rendering`: on Linux this suite fails when the browser is started so that it draws a web font's letters in whole pixels (#550).
//
// needs the repo's devDependency playwright (+ chromium). Locally an unavailable renderer prints SKIPPED; in CI (CI=true) that
// is a failure.  Run with:  bun test/verify-text-parts-e2e.test.ts
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { runSync } from "../design-to-code/proc.ts";
import { BEHAVIOUR_OFF_ENV } from "../design-to-code/verify-probe.ts";
import { isJsonObject } from "../design-to-code/types.ts";
import { readJsonOrNull } from "../bridge/src/read-json.ts";
import { check, report } from "./assert.ts";
import { limit, poolSize, runNode, type Run } from "./pool.ts";
import { boxFont } from "./box-font.ts";

const ROOT = path.join(import.meta.dirname, "..");
/** (DT_TEST_SCRIPTS: another build's bundles, to see what these cases said there) */
const SCRIPTS = process.env.DT_TEST_SCRIPTS ?? path.join(ROOT, "claude-plugin", "scripts");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dt-text-parts-e2e-"));

/** Arial's own widths and ink ([advance, ink from, ink to], thousandths): not every machine has Arial, or one as wide */
const GLYPHS: Readonly<Record<string, readonly [number, number, number]>> = {
  a: [556, 36, 514], b: [556, 65, 515], c: [500, 39, 491], d: [556, 34, 484], e: [556, 37, 515], f: [278, 9, 313], g: [556, 32, 489], h: [556, 66, 488], i: [222, 66, 154], l: [222, 64, 152], m: [833, 66, 769],
  n: [556, 66, 487], o: [556, 33, 519], p: [556, 66, 516], r: [333, 65, 347], s: [500, 31, 461], t: [278, 18, 271], u: [556, 64, 484], w: [722, 3, 714], y: [500, 6, 489], B: [667, 73, 628], T: [611, 21, 593], " ": [278, 0, 0],
  // (signs and an emoji of its own: the machine's fonts have them in any width, or not at all)
  "\u2605": [838, 60, 778], "\u{1F389}": [1200, 60, 1140], "\u2764": [800, 60, 740], "\u25b6": [760, 60, 700], "\u20e3": [0, 0, 0],
};
/** a sign that this font does not hold: how wide the design has it, from a font of its own machine, and the page, from the second font it names */
const BOLT = "\u26a1\ufe0e", KEY = "#\u20e3", HEART = "\u2764\ufe0e", HEART_EMOJI = "\u2764\ufe0f", PLAY = "\u25b6\ufe0e", PLAY_BARE = "\u25b6", SIGN = "\u2726", SIGN_DESIGN = [1100, 60, 1040] as const, SIGN_PAGE = [800, 60, 740] as const;
const metrics = (ch: string): readonly [number, number, number] => (ch === SIGN ? SIGN_DESIGN : GLYPHS[ch] ?? [600, 50, 550]);

// ---- the cases
interface Part { t: string; size?: number; weight?: number; color?: string; spacing?: number; family?: string; high?: number; slant?: true }
interface Case {
  /** the design's parts (Arial 16/40 #111111 where they do not say) */
  parts: Part[];
  /** …its box: `room`, as wide as this; else it hugs, `wider` than the letters need when Figma made it so */
  room?: number; fill?: true; wider?: number; gradient?: true; align?: "center" | "right"; opacity?: number;
  /** a layer around it: how see-through that is; `into`, it is painted and the page writes the text straight into its element */
  group?: { opacity?: number; into?: true }; family?: string; more?: Record<string, unknown>;
  /** the element's style, and its content on the pages: right ones, and wrong ones with the rows they have */
  css?: string; right?: Page[]; wrong?: Array<[Page, ...string[]]>;
  /** pages where a field cannot be judged, which are listed so */
  byEye?: Array<[Page, ...string[]]>;
}
/** the content; with `css`, more of the element's style; `around`, the style of an element around it */
type Page = string | { html: string; css?: string; around?: string };
const span = (css: string, words: string): string => `<span style="${css}">${words}</span>`;
const BIG = "font-size:32px", BOLD = "font-weight:700", RED = "color:#c00", OTHER = "font-family:Other,Arial", GRADIENT = "background:linear-gradient(red,blue);-webkit-background-clip:text;color:transparent", LOST = "font-family:'Not Here',Arial", SIGNS = "font-family:Arial,Signs", RESET = "font-size:75%;line-height:0;position:relative;vertical-align:baseline", RAISED = "raised or lowered letters";
/** an effect and a stroke, which are in the design's render bounds: how wide the ink of its letters is, is then not known, or not exactly */
const SHADOW = { effects: [{ type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 4 }, radius: 4 }] };
const CASES: Record<string, Case> = {
  // ---- size
  oneSize: { parts: [{ t: "one two" }], right: ["one two", span("", "one") + " two", `<b style="font-weight:400">one two</b>`], wrong: [[span(BIG, "one two"), "font-size", "width"], [`one ${span("font-size:20px", "two")}`, "font-size of 'two'", "width"]] },
  // #546: a later part's words sit in the element itself
  twoSizes: { parts: [{ t: "Big ", size: 32 }, { t: "small" }],
    right: [`${span(BIG, "Big ")}small`, span(BIG, "Big ") + span("", "small"), { html: `Big ${span("font-size:16px", "small")}`, css: BIG }, span(BIG, "Big") + " small".replace(" ", `${span(BIG, " ")}`), span(BIG, `Big ${span("font-size:16px", "small")}`)],
    wrong: [[`${span("font-size:28px", "Big ")}small`, "font-size", "width"], ["Big small", "font-size", "width"], [{ html: "Big small", css: BIG }, "font-size of 'small'", "width"], [span(BIG, "Big small"), "font-size of 'small'", "width"], [span(BIG, "Big ") + span("font-size:20px", "small"), "font-size of 'small'", "width"],
      [`Big ${span(BIG, "small")}`, "font-size", "font-size of 'small'", "width"], [span(BIG, "Bi") + `g ${span("", "small")}`, "font-size of 'g'", "width"]] },
  // …with a line height by the font's size, which the first part has and the element has not
  lineByFont: { parts: [{ t: "Big ", size: 32 }, { t: "small" }], css: "line-height:1.25", right: [`${span(BIG, "Big ")}small`], wrong: [[{ html: `${span(BIG, "Big ")}small`, css: "line-height:1.6" }, "line-height"]] },
  smallFirst: { parts: [{ t: "one " }, { t: "two", size: 32 }, { t: " three" }], right: [`one ${span(BIG, "two")} three`, { html: `${span("font-size:16px", "one ")}two${span("font-size:16px", " three")}`, css: BIG }],
    wrong: [[`one two ${span("", "three")}`, "font-size of 'two'", "width"], [`one ${span(BIG, "two three")}`, "font-size of 'three'", "width"]] },
  threeColours: { parts: [{ t: "one ", color: "#cc0000" }, { t: "two", color: "#0000cc" }, { t: " three" }], right: [`${span(RED, "one ")}${span("color:#00c", "two")} three`], wrong: [[`${span(RED, "one ")}${span("color:#00c", "two three")}`, "color of 'three'"], [`${span("color:transparent", "one ")}${span("color:#00c", "two")} three`, "text", "width", "x"]] },
  spacedFirst: { parts: [{ t: "one ", spacing: 3 }, { t: "two" }], right: [`${span("letter-spacing:3px", "one ")}two`], wrong: [[`${span("letter-spacing:1px", "one ")}two`, "letter-spacing", "width"]] },
  // ---- the family, the line height and the letter spacing, which the first part can have right and the others not
  laterFamily: { parts: [{ t: "one ", weight: 700 }, { t: "two men" }], room: 200, css: "width:200px", right: [`${span("font-weight:700;font-family:Arial", "one ")}two men`], wrong: [[{ html: `${span("font-weight:700;font-family:Arial", "one ")}two men`, css: OTHER }, "font-family of 'two men'"], [{ html: "<b>one </b>two men", css: OTHER }, "font-family"]] },
  twoFamilies: { parts: [{ t: "one ", family: "Other" }, { t: "two men" }], room: 200, css: "width:200px", right: [`${span(OTHER, "one ")}two men`, { html: `one ${span("font-family:Arial", "two men")}`, css: OTHER }], wrong: [["one two men", "font-family"], [span(OTHER, "one two men"), "font-family of 'two men'"]] },
  // …and where the font of that later part is not there, or its file is not
  laterMissing: { parts: [{ t: "one " }, { t: "two men", family: "Not Here" }], room: 200, css: "width:200px", byEye: [[`one ${span(LOST, "two men")}`, "font-family"]] },
  laterFailed: { parts: [{ t: "one " }, { t: "two men", family: "Gone" }], room: 200, css: "width:200px", wrong: [[`one ${span("font-family:Gone,Arial", "two men")}`, "font-family of 'two men'"]] },
  laterHeight: { parts: [{ t: "one\n", weight: 700 }, { t: "two\nmen" }], right: ["<b>one</b><br>two<br>men", { html: `${span("font-weight:700;line-height:40px", "one<br>")}${span("line-height:40px", "two<br>men")}`, css: "line-height:normal" }], wrong: [[{ html: `${span("font-weight:700;line-height:40px", "one")}<br>two<br>men`, css: "line-height:20px" }, "line-height of 'two men'", "text"], [{ html: `one ${"<br>"}two<br>${span("line-height:40px", "men")}`, css: "line-height:20px" }, "font-weight", "line-height", "text"]] },
  // …only the first line has higher letters beside its low ones
  laterLine: { parts: [{ t: "one " }, { t: "two", weight: 700 }, { t: "\nmen" }], wrong: [[{ html: `one ${span("font-weight:700;line-height:40px", "two")}<br>men`, css: "line-height:20px" }, "line-height of 'men'", "text"]] },
  // …a line is as high as its highest part
  twoHeights: { parts: [{ t: "one ", high: 20 }, { t: "two" }], right: [`${span("line-height:20px", "one ")}two`, { html: `one ${span("line-height:40px", "two")}`, css: "line-height:20px" }, "one two"], wrong: [[{ html: "one two", css: "line-height:20px" }, "line-height of 'two'"], [`${span("line-height:20px", "one ")}${span("line-height:60px", "two")}`, "line-height of 'two'"]] },
  // …so a lower one that takes the height around it changes nothing, on a page that has one for all the text and on one that wraps
  lowerPart: { parts: [{ t: "one ", high: 24 }, { t: "two", high: 20, color: "#0000cc" }, { t: " men", high: 24 }], css: "line-height:24px", right: [`one ${span("color:#00c", "two")} men`, `one ${span("color:#00c;line-height:20px", "two")} men`, `one ${span("color:#00c;display:inline-block", "two")} men`, `<p style="margin:0">one ${span("color:#00c", "two")} men</p>`],
    wrong: [[{ html: `one ${span("color:#00c", "two")} men`, css: "line-height:32px" }, "line-height", "line-height of 'two'"], [`one ${span("color:#00c;line-height:32px", "two")} men`, "line-height of 'two'"]] },
  lowerSmall: { parts: [{ t: "one ", high: 24 }, { t: "two", size: 14, high: 20 }], css: "line-height:24px", right: [`one ${span("font-size:14px", "two")}`, `one ${span("font-size:14px;line-height:1", "two")}`] },
  lowerWraps: { parts: [{ t: "two men ", high: 40 }, { t: "two", high: 20 }, { t: " men two men", high: 40 }], room: 96, more: { box: { x: 300, y: 100, w: 96, h: 80 }, renderBox: { x: 301, y: 110, w: 88, h: 60 } }, css: "width:96px", right: ["two men two men two men", `two men ${span("line-height:20px", "two")} men two men`] },
  // …but a row that holds only the lower part is higher than designed, and so is one in which a small part has a large one's height
  lowerAlone: { parts: [{ t: "two men ", high: 40 }, { t: "two men two men", high: 20 }], room: 96, more: { box: { x: 300, y: 100, w: 96, h: 60 }, renderBox: { x: 301, y: 110, w: 88, h: 40 } }, css: "width:96px", right: [{ html: `${span("line-height:40px", "two men ")}two men two men`, css: "line-height:20px" }], wrong: [["two men two men two men", "line-height of 'two men two men'"]] },
  // …a higher part sets how high the line is, and is judged at its own line height: also where the line then is only 2px lower
  higherPart: { parts: [{ t: "one ", high: 24 }, { t: "two", size: 32, high: 32 }], css: "line-height:24px", right: [`one ${span("font-size:32px;line-height:32px", "two")}`, `one ${span("font-size:32px;line-height:30px", "two")}`], wrong: [[`one ${span("font-size:32px;line-height:28px", "two")}`, "line-height of 'two'"], [`one ${span("font-size:32px;line-height:36px", "two")}`, "line-height of 'two'"], [`one ${span("font-size:32px", "two")}`, "line-height of 'two'"]] },
  higherLast: { parts: [{ t: "one ", high: 24 }, { t: "two", size: 12, high: 16 }, { t: " men ", high: 24 }, { t: "two", size: 20, high: 28 }], css: "line-height:24px", right: [`one ${span("font-size:12px", "two")} men ${span("font-size:20px;line-height:28px", "two")}`], wrong: [[`one ${span("font-size:12px", "two")} men ${span("font-size:20px", "two")}`, "line-height of 'two'"]] },
  lowerRaises: { parts: [{ t: "one ", size: 32, high: 48 }, { t: "two", high: 24 }], css: "font-size:32px;line-height:48px", right: [`one ${span("font-size:16px;line-height:24px", "two")}`, `one ${span("font-size:16px;line-height:1.5", "two")}`], wrong: [[`one ${span("font-size:16px", "two")}`, "line-height of 'two'"]] },
  // …no part is far off by itself, or is excused by a higher one beside it, and together, or with what is around them, they make the line higher or lower
  linePushed: { parts: [{ t: "two ", size: 20, high: 20 }, { t: "men ", high: 28 }, { t: "one", size: 10, high: 20 }], css: "line-height:20px", right: [`${span("font-size:20px", "two ")}${span("line-height:28px", "men ")}${span("font-size:10px", "one")}`],
    wrong: [[{ html: `${span("font-size:20px", "two ")}men ${span("font-size:10px", "one")}`, css: "line-height:28px" }, "line-height of 'one'"], [{ html: `${span("font-size:20px;line-height:20px", "two ")}${span("font-size:16px;line-height:28px", "men ")}${span("font-size:10px", "one")}`, css: "line-height:24px;font-size:40px" }, "line-height"]] },
  linePushedSecond: { parts: [{ t: "one\n", high: 24 }, { t: "two ", size: 20, high: 20 }, { t: "men ", high: 28 }, { t: "one", size: 10, high: 20 }], css: "line-height:20px", right: [`${span("line-height:24px", "one")}<br>${span("font-size:20px", "two ")}${span("line-height:28px", "men ")}${span("font-size:10px", "one")}`],
    wrong: [[{ html: `${span("line-height:24px", "one")}<br>${span("font-size:20px;line-height:28px", "two ")}${span("line-height:28px", "men ")}${span("font-size:10px;line-height:28px", "one")}` }, "line-height of 'one'", "text"]] },
  lineAround: { parts: [{ t: "one ", size: 10, high: 15 }, { t: "two", size: 12, high: 18 }], css: "line-height:1.5", right: [{ html: `one ${span("font-size:12px", "two")}`, css: "font-size:10px" }], wrong: [[`${span("font-size:10px", "one ")}${span("font-size:12px", "two")}`, "line-height", "line-height of 'two'"]] },
  // …with one line height for all parts, a line is right as high as Figma makes it and as a browser does
  lineSame: { parts: [{ t: "two ", size: 20, high: 28 }, { t: "men ", high: 28 }, { t: "one", size: 10, high: 28 }], css: "line-height:28px", right: [`${span("font-size:20px", "two ")}men ${span("font-size:10px", "one")}`, `${span("font-size:20px", "two ")}${span("line-height:20px", "men ")}${span("font-size:10px;line-height:20px", "one")}`],
    wrong: [[{ html: `${span("font-size:20px", "two ")}${span("font-size:16px", "men ")}${span("font-size:10px", "one")}`, css: "font-size:60px" }, "line-height"]] },
  // a part the page raises or lowers: its line is as high as it is without where the part's own line box stays in it (the first is the usual CSS reset), and how
  // far up the letters are is said, as itself. Where its line box makes the line higher, that has a row too.
  raised: { parts: [{ t: "one two", high: 24 }, { t: "men", size: 12, high: 16 }], css: "line-height:24px", right: [`one two${span("font-size:12px;line-height:0", "men")}`, `one two${span("font-size:12px;position:relative;top:0;vertical-align:baseline", "men")}`],
    byEye: [`<sup style="${RESET};top:-.5em">men</sup>`, `<sub style="${RESET};bottom:-.25em">men</sub>`, span("font-size:12px;line-height:0;vertical-align:super", "men"), span("font-size:12px;line-height:1;vertical-align:sub", "men"), span("font-size:12px;line-height:0;vertical-align:top", "men"), `<sup style="font-size:12px;line-height:0;position:relative;top:-6px">men</sup>`, `<sup style="font-size:12px;line-height:normal">men</sup>`].map((html) => [`one two${html}`, RAISED]),
    wrong: [[`one two${span("font-size:12px;vertical-align:super", "men")}`, "line-height of 'men'"], [`one two${span("font-size:12px;line-height:16px;vertical-align:12px", "men")}`, "line-height of 'men'"], [{ html: `one two<sup style="${RESET};top:-.5em">men</sup>`, css: "line-height:32px" }, "line-height", "line-height of 'men'"]] },
  // …with one line height for all: the raised part's makes the line 56px high, where a browser makes it 47 without the raise and Figma 40
  raisedSame: { parts: [{ t: "one ", size: 10 }, { t: "two", size: 30 }], css: "font-size:10px", byEye: [[`${span("line-height:0;vertical-align:16px", "one ")}${span("font-size:30px", "two")}`, RAISED]], wrong: [[`${span("vertical-align:16px", "one ")}${span("font-size:30px", "two")}`, "line-height"]] },
  raisedEmoji: { parts: [{ t: "one two", high: 24 }, { t: "\u{1F389}", size: 12, high: 16 }], room: 200, css: "width:200px;line-height:24px", byEye: [[`one two<sup style="${RESET};top:-.5em">\u{1F389}</sup>`, RAISED]] },
  raisedFirst: { parts: [{ t: "men", size: 12, high: 16 }, { t: "one two", high: 24 }], css: "line-height:24px", byEye: [[`<sup style="${RESET};top:-.5em">men</sup>one two`, RAISED]], wrong: [[`${span("font-size:12px;vertical-align:super", "men")}one two`, "line-height"]] },
  // …of a text in one style, and one that is moved as a whole, which raises no part of it
  raisedPlain: { parts: [{ t: "one two" }], right: [span("position:relative;top:-3px", "one two")], byEye: [[`one ${span("position:relative;top:-3px", "two")}`, RAISED]] },
  laterSpacing: { parts: [{ t: "one ", spacing: 3 }, { t: "two" }], room: 200, css: "width:200px", wrong: [[{ html: "one two", css: "letter-spacing:3px" }, "letter-spacing of 'two'", "width"]] },
  // ---- the words in a block of their own
  inBlock: { parts: [{ t: "one ", weight: 700 }, { t: "two", color: "#cc0000" }], right: [`<p style="margin:0"><b>one </b>${span(RED, "two")}</p>`, `<ul style="margin:0;padding:0;list-style:none"><li><b>one </b>${span(RED, "two")}</li></ul>`], wrong: [["<p style='margin:0'><b>one </b>two</p>", "color of 'two'"], [`<p style="margin:0">one ${span(RED, "two")}</p>`, "font-weight"], [`<p style="margin:0"><b>one </b>${span(`${RED};opacity:.3`, "two")}</p>`, "opacity of 'two'"]] },
  inBlockPlain: { parts: [{ t: "one two" }], right: ["<p style='margin:0'>one two</p>"], wrong: [[`<p style="margin:0">one ${span(RED, "two")}</p>`, "color of 'two'"]] },
  // …on a page that is enlarged
  enlarged: { parts: [{ t: "one ", weight: 700 }, { t: "two" }], right: [{ html: "<b>one </b>two", css: "zoom:2;font-size:8px;line-height:20px" }], wrong: [[{ html: "<b>one </b>two", css: "zoom:2" }, "font-size", "font-size of 'two'", "line-height", "width"]] },
  // ---- weight
  twoWeights: { parts: [{ t: "one ", weight: 700 }, { t: "two" }], right: [`<b>one </b>two`, `<b>one </b><span>two</span>`, { html: `one ${span("font-weight:400", "two")}`, css: BOLD }],
    wrong: [["one two", "font-weight"], [{ html: "one two", css: BOLD }, "font-weight of 'two'"], ["one <b>two</b>", "font-weight", "font-weight of 'two'"], [`${span("font-weight:600", "one ")}two`, "font-weight"]] },
  // ---- colour
  // …parts painted with gradients have none to compare, and the text its opacity all the same
  noColour: { parts: [{ t: "one ", weight: 700 }, { t: "two" }], gradient: true, right: ["<b>one </b>two"], wrong: [[{ html: "<b>one </b>two", css: "opacity:.5" }, "opacity"], ["one two", "font-weight"], [`<b>one </b>${span("opacity:.3", "two")}`, "opacity of 'two'"]] },
  noColourFaded: { parts: [{ t: "one ", weight: 700 }, { t: "two" }], gradient: true, opacity: 0.6, right: [{ html: "<b>one </b>two", css: "opacity:.6" }, span("opacity:.6", "<b>one </b>two")], wrong: [["<b>one </b>two", "opacity"], [`${span("opacity:.6", "<b>one </b>")}two`, "opacity of 'two'"]] },
  emoji: { parts: [{ t: "one ", weight: 700 }, { t: "\u{1F389}" }], room: 200, css: "width:200px", right: ["<b>one </b>\u{1F389}", `<b>one </b>${span(RED, "\u{1F389}")}`], wrong: [[`<b>one </b>${span("opacity:.3", "\u{1F389}")}`, "opacity of '\u{1F389}'"]] },
  // …and Figma draws it as strong whatever the alpha of its colour, which a browser fades it by: only an opacity on the layer or around it fades it there
  emojiPaint: { parts: [{ t: "one ", weight: 700 }, { t: "\u{1F389}", color: "#11111166" }], room: 200, css: "width:200px", right: ["<b>one </b>\u{1F389}", `<b>one </b>${span(RED, "\u{1F389}")}`],
    wrong: [[`<b>one </b>${span("color:#11111166", "\u{1F389}")}`, "opacity of '\u{1F389}'"], [`<b>one </b>${span("opacity:.4", "\u{1F389}")}`, "opacity of '\u{1F389}'"]] },
  emojiAlone: { parts: [{ t: "\u{1F389}", color: "#11111166" }], room: 200, css: "width:200px", right: ["\u{1F389}"], wrong: [[{ html: "\u{1F389}", css: "color:#11111166" }, "opacity"], [{ html: "\u{1F389}", css: "opacity:.4" }, "opacity"]] },
  emojiLayer: { parts: [{ t: "one ", weight: 700 }, { t: "\u{1F389}", color: "#11111166" }], opacity: 0.6, room: 200, css: "width:200px", right: [{ html: "<b>one </b>\u{1F389}", css: "opacity:.6" }, `${span("opacity:.6", "<b>one </b>")}${span("color:#11111199", "\u{1F389}")}`], wrong: [["<b>one </b>\u{1F389}", "opacity"], [`${span("opacity:.6", "<b>one </b>")}\u{1F389}`, "opacity of '\u{1F389}'"], [{ html: `<b>one </b>${span("color:#11111166", "\u{1F389}")}`, css: "opacity:.6" }, "opacity of '\u{1F389}'"]] },
  emojiGroup: { parts: [{ t: "\u{1F389}", color: "#11111166" }], group: { opacity: 0.6 }, room: 200, css: "width:200px", right: [{ html: "\u{1F389}", around: "opacity:.6" }], wrong: [["\u{1F389}", "opacity (inherited)"]] },
  // …in one part with letters: these are judged, and the emoji is left to look at where the page fades it with them
  emojiAmong: { parts: [{ t: "one \u{1F389} two", color: "#11111166" }], room: 200, css: "width:200px;color:#11111166", right: [`one ${span("color:#111", "\u{1F389}")} two`], byEye: [["one \u{1F389} two", "opacity (emoji)"], [{ html: "one \u{1F389} two", css: "color:#111;opacity:.4" }, "opacity (emoji)"]], wrong: [[{ html: "one \u{1F389} two", css: "color:#111" }, "color"], [{ html: "one \u{1F389} two", css: "color:#cc000066" }, "color"]] },
  // …a sign that is an emoji by itself, with the text-style selector (U+FE0E) after it, is an emoji in Figma all the same (measured): judged as one, by how
  // faint it is and not by its colour, and listed, as a browser may draw it as a sign in the text's colour
  textSign: { parts: [{ t: "one ", weight: 700 }, { t: BOLT, color: "#cc000066" }], room: 200, css: "width:200px", byEye: [`<b>one </b>${span(RED, BOLT)}`, `<b>one </b>${span("color:#00c", BOLT)}`].map((html) => [html, "color (text-style sign)"]),
    wrong: [[`<b>one </b>${span("color:#cc000066", BOLT)}`, `opacity of '${BOLT}'`], [`<b>one </b>${span("color:#cc000066;opacity:.3", BOLT)}`, `opacity of '${BOLT}'`]] },
  // …a sign that is an emoji only by a selector or by the font (a heart, a play sign), in a see-through colour: Figma draws it from the design's font where
  // that has it, as faint as the colour, and else as an emoji, which the colour's alpha does not fade (measured), and the export does not say which. Right
  // without that alpha and with it, and listed; a row in another hue, with a third alpha, and where an opacity fades it more. With either selector or none.
  signPaint: { parts: [{ t: "one ", weight: 700 }, { t: HEART, color: "#cc000066" }], room: 200, css: "width:200px", byEye: [RED, "color:#cc000066"].map((css) => [`<b>one </b>${span(css, HEART)}`, "opacity (sign or emoji)"]),
    wrong: [...["color:#00c", "color:#0000cc66", "color:#cc0000b3"].map((css): [Page, string] => [`<b>one </b>${span(css, HEART)}`, `color of '${HEART}'`]), [`<b>one </b>${span("color:#cc000066;opacity:.5", HEART)}`, `opacity of '${HEART}'`]] },
  signPaintEmoji: { parts: [{ t: "one ", weight: 700 }, { t: HEART_EMOJI, color: "#cc000066" }], room: 200, css: "width:200px", byEye: ["color:#cc000066", RED].map((css) => [`<b>one </b>${span(css, HEART_EMOJI)}`, "opacity (sign or emoji)"]),
    wrong: [...["color:#00c", "color:#0000cc66", "color:#cc0000b3"].map((css): [Page, string] => [`<b>one </b>${span(css, HEART_EMOJI)}`, `color of '${HEART_EMOJI}'`]), [`<b>one </b>${span("color:#c00;opacity:.7", HEART_EMOJI)}`, `opacity of '${HEART_EMOJI}'`]] },
  signPaintAlone: { parts: [{ t: PLAY_BARE, color: "#cc000066" }], room: 200, css: "width:200px", byEye: ["color:#cc000066", RED].map((css) => [{ html: PLAY_BARE, css }, "opacity (sign or emoji)"]), wrong: [[{ html: PLAY_BARE, css: "color:#00c" }, "color"], [{ html: PLAY_BARE, css: "color:#cc0000b3" }, "color"]] },
  // …an opacity of the layer fades it in both drawings
  signPaintLayer: { parts: [{ t: "one ", weight: 700 }, { t: PLAY_BARE, color: "#cc000066" }], opacity: 0.6, room: 200, css: "width:200px", byEye: ["color:#cc000066", RED].map((css) => [{ html: `<b>one </b>${span(css, PLAY_BARE)}`, css: "opacity:.6" }, "opacity (sign or emoji)"]),
    wrong: [[`<b>one </b>${span(RED, PLAY_BARE)}`, "opacity"], [{ html: `<b>one </b>${span("color:#cc0000b3", PLAY_BARE)}`, css: "opacity:.6" }, `color of '${PLAY_BARE}'`]] },
  // …only the sign: letters in one part with it are judged by the design's colour, in one colour of the page with it and in parts of their own
  signAmong: { parts: [{ t: `one ${HEART_EMOJI} two`, color: "#cc000066" }], room: 200, css: "width:200px;color:#cc000066", byEye: [`one ${HEART_EMOJI} two`, `one ${span(RED, HEART_EMOJI)} two`].map((html) => [html, "opacity (sign or emoji)"]),
    wrong: [[{ html: `one ${HEART_EMOJI} two`, css: "color:#c00" }, "color"], [`one ${HEART_EMOJI} ${span(RED, "two")}`, "color of 'two'"]] },
  // …in a colour without alpha nothing is unknown: a heart or a play sign is judged like a letter, in a part of its own and in a text of one style
  heartSign: { parts: [{ t: "one ", weight: 700 }, { t: HEART, color: "#cc0000" }], room: 200, css: "width:200px", right: [`<b>one </b>${span(RED, HEART)}`], wrong: [[`<b>one </b>${span("color:#00c", HEART)}`, `color of '${HEART}'`], [`<b>one </b>${HEART}`, `color of '${HEART}'`]] },
  playSign: { parts: [{ t: `one ${PLAY}` }], room: 200, css: "width:200px", right: [`one ${PLAY}`], wrong: [[`one ${span("color:#00c", PLAY)}`, `color of '${PLAY}'`]] },
  // …and a keycap is plain text, `#` with a key around it, in the text's colour and as faint as that. (With the emoji selector Figma draws it so too, as measured, and it is judged so:
  // verify-screen.test.ts. Here a machine with an emoji font draws that one as an emoji, as wide as that font has it, which no page of this suite can count on.)
  keycapPlain: { parts: [{ t: `${KEY} `, color: "#cc000066" }, { t: "one", weight: 700 }], room: 200, css: "width:200px", right: [`${span("color:#cc000066", `${KEY} `)}<b>one</b>`], wrong: [[`${span("color:#0000cc66", `${KEY} `)}<b>one</b>`, "color"], [`${span(RED, `${KEY} `)}<b>one</b>`, "color"]] },
  // …a sign that is no emoji has the text's colour
  star: { parts: [{ t: "two " , weight: 700 }, { t: "\u2605", color: "#cc0000" }], room: 200, css: "width:200px", right: [`<b>two </b>${span(RED, "\u2605")}`], wrong: [["<b>two </b>\u2605", "color of '\u2605'"]] },
  // …and one its font does not hold is as wide as in the font that has it: that much wider or narrower, and no more
  sign: { parts: [{ t: `two men ${SIGN}` }], room: 200, css: `${SIGNS};width:200px`, byEye: [[`two men ${SIGN}`, "width"]], wrong: [[{ html: `two men ${SIGN}`, css: "font-size:12px" }, "font-size", "width"], [{ html: `two men ${SIGN}`, css: "word-spacing:-4px" }, "width", "word-spacing"], [{ html: `two men ${SIGN}`, css: "width:70px" }, "width"], [{ html: `two men ${SIGN}`, css: "letter-spacing:-1px" }, "width"]] },
  signMiddle: { parts: [{ t: `two men ${SIGN}` }], room: 200, align: "center", css: `${SIGNS};width:200px;text-align:center`, byEye: [[`two men ${SIGN}`, "width", "x"]], wrong: [[{ html: `two men ${SIGN}`, css: "text-align:left" }, "x"]] },
  // …which excuses nothing the page itself does to the rest of the text, however little, nor a sign of another size
  signHug: { parts: [{ t: `two men ${SIGN}` }], css: SIGNS, byEye: [[`two men ${SIGN}`, "width"], [`two men ${span("font-family:Signs", SIGN)}`, "width"]],
    wrong: [[`two ${span("margin-left:1.5px", "men")} ${SIGN}`, "width"], [`two men ${span("margin-left:3px", SIGN)}`, "width", "text"], [`two men <svg width="8" height="8"></svg>${SIGN}`, "width"], [`two men ${span("font-size:24px", SIGN)}`, "width", `font-size of '${SIGN}'`], [{ html: `two men ${SIGN}`, css: "font-variant:small-caps" }, "width"], [{ html: `two men ${SIGN}`, css: "font-size:15.6px" }, "width"]] },
  // …nor the page's own CSS for any block (`page` below), which also a text of the probe's own would have
  signCap: { parts: [{ t: `two men ${SIGN}` }], css: SIGNS, wrong: [[`<div>two men ${SIGN}</div>`, "width"]] },
  // …nor font features that the design has not, also where it has a slant
  signSlanted: { parts: [{ t: "two men two " }, { t: `on ${SIGN}`, slant: true }], css: SIGNS, byEye: [[`two men two <i>on ${SIGN}</i>`, "width"]], wrong: [[`two men two <i style="font-variant:small-caps">on ${SIGN}</i>`, "width"]] },
  signSpaced: { parts: [{ t: `${SIGN} men two men two men two`, spacing: -0.2 }], css: `${SIGNS};letter-spacing:-.2px`, byEye: [[`${SIGN} men two men two men two`, "width"]], wrong: [[{ html: `${SIGN} men two men two men two`, css: "letter-spacing:-.4px" }, "width"]] },
  // …nor do the signs of its other lines, or of its larger part
  signList: { parts: [{ t: `${SIGN} men two men two\n${SIGN} two\n${SIGN} men\n${SIGN} one` }], css: SIGNS, byEye: [[`${SIGN} men two men two<br>${SIGN} two<br>${SIGN} men<br>${SIGN} one`, "width"]],
    wrong: [[`${SIGN} men two <svg width="30" height="8"></svg>men two<br>${SIGN} two<br>${SIGN} men<br>${SIGN} one`, "width"], [`${SIGN} men two men two<br>${SIGN} ${span("margin-left:20px", "two")}<br>${SIGN} men<br>${SIGN} one`, "width", "text"]] },
  signSmall: { parts: [{ t: "two ", size: 48 }, { t: `men two ${SIGN}`, size: 12 }], css: `${SIGNS};font-size:48px`, byEye: [[`two ${span("font-size:12px", `men two ${SIGN}`)}`, "width"]], wrong: [[`two ${span("font-size:12px", `men <svg width="20" height="8"></svg>two ${SIGN}`)}`, "width"]] },
  signCentre: { parts: [{ t: `two men ${SIGN}` }], room: 200, align: "center", css: `${SIGNS};width:200px;text-align:center`, wrong: [[{ html: `two ${span("margin-left:12px", "men")} ${SIGN}` }, "width", "x", "text"]] },
  // …and letters filled with a gradient, where the design has one colour, do not have it
  gradientPart: { parts: [{ t: "one ", color: "#cc0000" }, { t: "two" }], right: [`${span("-webkit-text-fill-color:#c00", "one ")}two`, `${span("background:#c00;-webkit-background-clip:text;color:transparent", "one ")}two`], wrong: [[`${span(GRADIENT, "one ")}two`, "color"], [`${span(RED, "one ")}${span(GRADIENT, "two")}`, "color of 'two'"], [{ html: "one two", css: GRADIENT }, "color", "color of 'two'"]] },
  gradientText: { parts: [{ t: "one two" }], right: [{ html: "one two", css: "-webkit-text-fill-color:#111;color:#c00" }], wrong: [[{ html: "one two", css: "-webkit-text-fill-color:#c00" }, "color"], [{ html: "one two", css: "background:linear-gradient(red,blue);-webkit-background-clip:text;-webkit-text-fill-color:transparent" }, "color"]] },
  oneColour: { parts: [{ t: "one two" }], right: ["one two"], wrong: [[{ html: "one two", css: RED }, "color"], [`one ${span(RED, "two")}`, "color of 'two'"], [{ html: "one two", css: "color:transparent" }, "color"], [`one ${span("color:transparent", "two")}`, "text", "width"], [{ html: "one two", css: "color:#11111199" }, "color"]] },
  twoColours: { parts: [{ t: "one ", color: "#cc0000" }, { t: "two" }], right: [`${span(RED, "one ")}two`, { html: `one ${span("color:#111", "two")}`, css: RED }], wrong: [["one two", "color"], [span(RED, "one two"), "color of 'two'"], [`${span(RED, "one ")}${span("color:#00c", "two")}`, "color of 'two'"]] },
  // …a see-through one: in the colour, or by an `opacity` on the text, a part of it or what is around it
  see: { parts: [{ t: "one two", color: "#11111199" }], right: [{ html: "one two", css: "color:#11111199" }, { html: "one two", css: "opacity:.6" }, span("opacity:.6", "one two"), span("opacity:.6", "one") + span("opacity:.6", " two"), { html: "one two", css: "color:rgba(17,17,17,.75);opacity:.8" }, { html: "one two", around: "opacity:.6" }],
    wrong: [["one two", "color"], [{ html: "one two", css: "opacity:.3" }, "opacity"], [{ html: "one two", css: "color:#11111199;opacity:.6" }, "opacity"], [{ html: "one two", css: `${RED};opacity:.6` }, "color"], [`${span("opacity:.6", "one ")}two`, "color of 'two'"], [{ html: "one two", around: "opacity:.3" }, "color", "opacity (inherited)"]] },
  seeLayer: { parts: [{ t: "one two" }], opacity: 0.6, right: [{ html: "one two", css: "opacity:.6" }, { html: "one two", css: "color:#11111199" }, span("opacity:.6", "one two"), { html: "one two", around: "opacity:.6" }],
    wrong: [["one two", "opacity"], [{ html: "one two", css: "opacity:.4" }, "opacity"], [{ html: "one two", css: "color:#11111166" }, "opacity"], [{ html: `one ${span("opacity:.5", "two")}`, css: "opacity:.6" }, "opacity of 'two'"]] },
  // the unfiled case: the first of several parts is see-through
  seeFirst: { parts: [{ t: "one ", color: "#11111199" }, { t: "two" }], right: [`${span("color:#11111199", "one ")}two`, `${span("opacity:.6", "one ")}two`, `<em style="font-style:normal;opacity:.6">one </em><span>two</span>`, `${span("opacity:.8;color:rgba(17,17,17,.75)", "one ")}two`],
    wrong: [["one two", "color"], [`${span("opacity:.3", "one ")}two`, "opacity"], [`${span(`opacity:.6;${RED}`, "one ")}two`, "color"], [span("opacity:.6", "one two"), "opacity of 'two'"], [{ html: "one two", css: "opacity:.6" }, "opacity of 'two'"], [`one ${span("opacity:.6", "two")}`, "color", "opacity of 'two'"]] },
  seeLater: { parts: [{ t: "one " }, { t: "two", color: "#11111199" }], right: [`one ${span("color:#11111199", "two")}`, `one ${span("opacity:.6", "two")}`], wrong: [["one two", "color of 'two'"], [`one ${span("opacity:.3", "two")}`, "opacity of 'two'"], [`one ${span(`${RED};opacity:.6`, "two")}`, "color of 'two'"]] },
  seeAll: { parts: [{ t: "one ", color: "#cc000099" }, { t: "two", color: "#11111199" }], right: [{ html: `${span(RED, "one ")}two`, css: "opacity:.6" }, { html: `${span(RED, "one ")}two`, around: "opacity:.6" }], wrong: [[`${span(RED, "one ")}two`, "color", "color of 'two'"], [{ html: `${span(RED, "one ")}two`, css: "opacity:.3" }, "opacity"]] },
  seeBoth: { parts: [{ t: "one ", color: "#11111180" }, { t: "two" }], opacity: 0.5, right: [{ html: `${span("color:#11111180", "one ")}two`, css: "opacity:.5" }, { html: `${span("opacity:.5", "one ")}two`, css: "opacity:.5" }, `${span("opacity:.25", "one ")}${span("opacity:.5", "two")}`], wrong: [[`${span("opacity:.5", "one ")}two`, "opacity"], [{ html: "one two", css: "opacity:.5" }, "color"]] },
  seeGroup: { parts: [{ t: "one two" }], group: { opacity: 0.6 }, right: [{ html: "one two", around: "opacity:.6" }, { html: "one two", css: "opacity:.6" }, { html: "one two", css: "color:#11111199" }, span("opacity:.6", "one two")], wrong: [["one two", "opacity (inherited)"], [{ html: "one two", css: "color:#11111133" }, "color", "opacity (inherited)"]] },
  // …written straight into the element of the layer around it, whose own opacity would fade that too
  seeInto: { parts: [{ t: "one two", color: "#11111199" }], group: { into: true }, right: [{ html: "one two", css: "color:#11111199" }, span("opacity:.6", "one two")], wrong: [["one two", "color"], [span("opacity:.3", "one two"), "opacity"]] },
  // ---- width: a box that hugs its words
  hug: { parts: [{ t: "two men" }], right: ["two men"], wrong: [[{ html: "two men", css: "word-spacing:-2.5px" }, "width", "word-spacing"], [{ html: "two men", css: "word-spacing:3px" }, "width", "word-spacing"]] },
  // #551: a pixel more than the letters need, as Figma exports it
  hugWider: { parts: [{ t: "one two three" }], wider: 1, right: ["one two three", span("", "one") + " two three", { html: "one two three", css: "white-space:pre" }], wrong: [[{ html: "one two three", css: "word-spacing:-.6px" }, "width", "word-spacing"], [{ html: "one two three", css: "word-spacing:1.4px" }, "width", "word-spacing"], [{ html: "one two three", css: "letter-spacing:-.15px" }, "width"]] },
  hugWiderLines: { parts: [{ t: "ab\none two three\nab" }], wider: 1, css: "white-space:pre", right: ["ab\none two three\nab", "ab<br>one two three<br>ab"], wrong: [[{ html: "ab\none two three\nab", css: "word-spacing:-.6px" }, "width", "word-spacing"]] },
  hugWiderParts: { parts: [{ t: "one ", weight: 700 }, { t: "two three" }], wider: 1, right: ["<b>one </b>two three"], wrong: [[{ html: "<b>one </b>two three", css: "word-spacing:-.6px" }, "width", "word-spacing"]] },
  hugWiderLined: { parts: [{ t: "one two three" }], wider: 1, css: "text-decoration:underline", more: { decoration: "underline" }, right: ["one two three"], wrong: [[{ html: "one two three", css: "word-spacing:-.6px" }, "width", "word-spacing"]] },
  // …with an effect, its ink is not its letters': a pixel less cannot be told from right, two can
  hugWiderShadow: { parts: [{ t: "one two three" }], wider: 1, more: { effects: [{ type: "drop_shadow", color: "#00000040", offset: { x: 0, y: 4 }, radius: 4 }] }, byEye: [["one two three", "width"]], wrong: [[{ html: "one two three", css: "word-spacing:-.6px" }, "width", "word-spacing"]] },
  // …with letter spacing, which a browser puts after the last letter too
  hugSpaced: { parts: [{ t: "two men", spacing: 3 }], css: "letter-spacing:3px", right: ["two men"], wrong: [[{ html: "two men", css: "letter-spacing:4px" }, "letter-spacing", "width"], [{ html: "two men", css: "letter-spacing:0" }, "letter-spacing", "width"]] },
  hugTight: { parts: [{ t: "two men", size: 48, spacing: -1.92 }], css: "font-size:48px;letter-spacing:-.04em", right: ["two men"], wrong: [[{ html: "two men", css: "letter-spacing:-.02em" }, "letter-spacing", "width"]] },
  // ---- …a box of a fixed width, or as wide as its parent: the ink is compared
  fixed: { parts: [{ t: "two men" }], room: 200, css: "width:200px", right: ["two men", { html: "two men", css: "width:auto" }], wrong: [[{ html: "two men", css: "word-spacing:5px" }, "width", "word-spacing"]] },
  fixedSpaced: { parts: [{ t: "two men", spacing: 5 }], room: 200, css: "width:200px;letter-spacing:5px", right: ["two men"], wrong: [[{ html: "two men", css: "letter-spacing:4px" }, "letter-spacing", "width"]] },
  fixedTight: { parts: [{ t: "two men", size: 96, spacing: -4.8 }], room: 500, css: "font-size:96px;letter-spacing:-.05em", right: ["two men"], wrong: [[{ html: "two men", css: "letter-spacing:-.04em" }, "letter-spacing", "width"]] },
  filled: { parts: [{ t: "two men" }], room: 200, fill: true, css: "width:100%", right: ["two men"], wrong: [[span(BIG, "two men"), "font-size", "width"]] },
  middle: { parts: [{ t: "two men" }], room: 200, align: "center", css: "width:200px;text-align:center", right: ["two men"], wrong: [[{ html: "two men", css: "text-align:left" }, "x"]] },
  // …centred or at the right with a letter spacing: a browser has it after the last letter too, which moves the others
  spacedMiddle: { parts: [{ t: "two men", spacing: 6 }], room: 200, align: "center", css: "width:200px;text-align:center;letter-spacing:6px", right: ["two men", { html: "two men", css: "position:relative;left:3px" }], wrong: [[{ html: "two men", css: "position:relative;left:6px" }, "x"], [{ html: "two men", css: "text-align:left" }, "x"], [{ html: "two men", css: "width:214px" }, "x"]] },
  spacedRight: { parts: [{ t: "two men", spacing: 6 }], room: 200, align: "right", css: "width:200px;text-align:right;letter-spacing:6px", right: ["two men"], wrong: [[{ html: "two men", css: "width:195px" }, "x"], [{ html: "two men", css: "text-align:center" }, "x"], [{ html: "two men", css: "letter-spacing:9px" }, "letter-spacing", "width", "x"]] },
  // ---- the font: a long word of a web font (#550), and fonts that are not there
  webFont: { parts: [{ t: "wwwwwwwwwwwwwww" }], right: ["wwwwwwwwwwwwwww"], wrong: [[{ html: "wwwwwwwwwwwwwww", css: "letter-spacing:.18px" }, "width"]] },
  webFontFixed: { parts: [{ t: "wwwwwwwwwwwwwww" }], room: 300, align: "right", css: "width:300px;text-align:right", right: ["wwwwwwwwwwwwwww"], wrong: [[{ html: "wwwwwwwwwwwwwww", css: "padding-right:9px;box-sizing:border-box" }, "x"]] },
  noFont: { parts: [{ t: "two men two men" }], family: "Not Here", css: "font-family:'Not Here',Arial", byEye: [[{ html: "two men two men", css: "font-size:16px" }, "font-family", "width"]], wrong: [[{ html: span("font-size:24px", "two men two men") }, "font-size"], [{ html: "two men two men", css: "position:relative;left:9px" }, "x"]] },
  // (a font the machine has, and a sign it does not hold: no fault of the page)
  signHere: { parts: [{ t: SIGN }], family: "Times New Roman", room: 200, css: "width:200px;font-family:'Times New Roman'", byEye: [[SIGN, "font-family"]] },
  // …which explains only what other letters do: not a box they wrap in, a line break, a letter spacing, a gap, or where a line is set
  noFontWrong: { parts: [{ t: "two men two men" }], family: "Not Here", css: LOST, byEye: [["two men two men", "width"], [{ html: "two men two men", css: "width:auto" }, "width"]],
    wrong: [[{ html: "two men two men", css: "width:70px" }, "width"], ["<p style='margin:0;width:90px'>two men two men</p>", "width"], [{ html: "two men two men", css: "letter-spacing:1px" }, "width"], [`two men ${span("letter-spacing:1px", "two men")}`, "width"], [{ html: "two men two men", css: "word-spacing:3px" }, "width", "word-spacing"]] },
  noFontLines: { parts: [{ t: "two men\ntwo men" }], family: "Not Here", css: LOST, byEye: [["two men<br>two men", "width"]], wrong: [["two men two men", "text", "width"]] },
  noFontWraps: { parts: [{ t: "two men two men two men two men" }], family: "Not Here", room: 200, more: { box: { x: 300, y: 100, w: 200, h: 80 }, renderBox: { x: 301, y: 110, w: 189, h: 60 } }, css: `${LOST};width:200px`, right: ["two men two men two men two men"],
    wrong: [[{ html: "two men two men two men two men", css: "width:120px" }, "width"], [{ html: "two men two men two men two men", css: "width:300px" }, "width"]] },
  noFontCentre: { parts: [{ t: "two men" }], family: "Not Here", room: 200, align: "center", css: `${LOST};width:200px;text-align:center`, byEye: [["two men", "width", "x"]], wrong: [[{ html: "two men", css: "text-align:left" }, "x"], [{ html: "two men", css: "position:relative;left:4px" }, "x"], [{ html: "two men", css: "width:210px" }, "x"]] },
  noFontRight: { parts: [{ t: "two men", spacing: 4 }], family: "Not Here", room: 200, align: "right", css: `${LOST};width:200px;text-align:right;letter-spacing:4px`, byEye: [["two men", "width", "x"]], wrong: [[{ html: "two men", css: "text-align:center" }, "x"], [{ html: "two men", css: "padding-right:14px;box-sizing:border-box" }, "x"]] },
  // …also with a shadow, where the design's ink does not say how wide its letters are, and with a stroke
  noFontShadow: { parts: [{ t: "two men" }], family: "Not Here", room: 200, align: "center", more: SHADOW, css: `${LOST};width:200px;text-align:center;text-shadow:0 4px 4px #0004`, byEye: [["two men", "x"]], wrong: [[{ html: "two men", css: "text-align:left" }, "x"], [{ html: "two men", css: "text-align:right" }, "x"], [{ html: "two men", css: "width:120px" }, "x"]] },
  noFontShadowRight: { parts: [{ t: "two men" }], family: "Not Here", room: 200, align: "right", more: SHADOW, css: `${LOST};width:200px;text-align:right;text-shadow:0 4px 4px #0004`, byEye: [["two men", "x"]], wrong: [[{ html: "two men", css: "text-align:left" }, "x"], [{ html: "two men", css: "text-align:center" }, "x"], [{ html: "two men", css: "width:180px" }, "x"]] },
  noFontShadowHug: { parts: [{ t: "two men two men" }], family: "Not Here", more: SHADOW, css: `${LOST};text-shadow:0 4px 4px #0004`, byEye: [["two men two men", "width"]], wrong: [[{ html: "two men two men", css: "width:70px" }, "width"], [{ html: "two men two men", css: "position:relative;left:9px" }, "x"]] },
  noFontMiddle: { parts: [{ t: "two men\ntwo" }], family: "Not Here", room: 200, align: "center", css: "font-family:'Not Here',Arial;width:200px;text-align:center", byEye: [["two men<br>two", "width", "x"]] },
};
// signHere needs two fonts of the machine itself: Times New Roman or one as wide, and any other that holds the sign. macOS and Windows ship both. A Linux
// machine has the fonts somebody installed, so fontconfig is asked, and without them the case is left out (and said so): there the page would not be a right one.
const fc = (...args: string[]): string => { const r = runSync("fc-" + args[0], args.slice(1)); return r.status === 0 ? r.stdout : ""; };
const SERIF_HERE = process.platform !== "linux" || (/^(Times New Roman|Liberation Serif|Tinos|Times)$/i.test(fc("match", "-f", "%{family[0]}", "Times New Roman").trim()) && fc("list", ":charset=2726", "family").trim() !== "");
if (!SERIF_HERE) { delete CASES.signHere; console.log("  (signHere left out: this machine has not Times New Roman or a font as wide, or no font with U+2726)"); }
// ---- a text in several pieces is judged piece by piece: the font named is the one that draws the piece which lacks its own, not a neighbour's web font
// (the row to check by eye is one for each family, at the first text that has it: what these say is in their verdicts, below)
CASES.firstOther = { parts: [{ t: "one ", family: "Not Here" }, { t: "two men" }], room: 200, css: "width:200px;font-family:'Not Here',Moss", byEye: [[`one ${span("font-family:Arial", "two men")}`]] };
CASES.laterOther = { parts: [{ t: "one " }, { t: "two men", family: "Not Here" }], room: 200, css: "width:200px", byEye: [[`one ${span("font-family:'Not Here',Moss", "two men")}`]] };
// …a family whose name only begins like the one drawn is another font (a mono cut and its sans): a text that wraps in a box of its own shows that by nothing
// but the font. A name that adds only a weight is the same family, which a page may name by one face.
const WRAPS = { parts: [{ t: "two men two men two men two men" }], room: 200, more: { box: { x: 300, y: 100, w: 200, h: 80 }, renderBox: { x: 301, y: 110, w: 189, h: 60 } } } satisfies Case;
CASES.wrapCut = { ...WRAPS, family: "Moss Mono", css: "width:200px;font-family:'Moss Mono',Moss", byEye: [["two men two men two men two men"]] };
CASES.wrapFace = { ...WRAPS, family: "Moss Medium", css: "width:200px;font-family:'Moss Medium',Moss", right: ["two men two men two men two men"] };
// …and macOS draws SF Pro with its own cut of it, which is no fault of the page, also beside a piece in a web font; any other font in its place is.
// (macOS only: no other machine has that cut, and there the page of the first two would be a wrong one. On Linux and Windows the rule itself is tested, with
// the fonts and glyph counts Chromium gives on macOS: test/verify-probe.test.ts, "[font] the system's own cut …".)
const MAC = process.platform === "darwin", SYSTEM = "font-family:'SF Pro Text',system-ui", NOT_SYSTEM = "font-family:'SF Pro Text',serif", WEB_FIRST = "font-family:'SF Pro Text',Moss,system-ui";
if (MAC) Object.assign(CASES, {
  systemFirst: { parts: [{ t: "one ", family: "SF Pro Text" }, { t: "two men" }], room: 200, css: `width:200px;${SYSTEM}`, byEye: [[`one ${span("font-family:Arial", "two men")}`]] },
  systemLater: { parts: [{ t: "one " }, { t: "two men", family: "SF Pro Text" }], room: 200, css: "width:200px", byEye: [[`one ${span(SYSTEM, "two men")}`]] },
  systemFirstWrong: { parts: [{ t: "one ", family: "SF Pro Text" }, { t: "two men" }], room: 200, css: `width:200px;${NOT_SYSTEM}`, byEye: [[`one ${span("font-family:Arial", "two men")}`]] },
  // (its letters are another font's, as wide as those are: the width has its row too)
  systemLaterWrong: { parts: [{ t: "one " }, { t: "two men", family: "SF Pro Text" }], room: 200, css: "width:200px", wrong: [[`one ${span(NOT_SYSTEM, "two men")}`, "width"]] },
  // …also a web font that draws the letters, where the system's cut draws only the arrow it does not hold: in a text of one piece, and in a later piece
  systemWeb: { parts: [{ t: "two men two \u2192" }], family: "SF Pro Text", room: 200, css: `width:200px;${WEB_FIRST}`, byEye: [["two men two \u2192"]] },
  systemLaterWeb: { parts: [{ t: "one " }, { t: "two men \u2192", family: "SF Pro Text" }], room: 200, css: "width:200px", wrong: [[`one ${span(WEB_FIRST, "two men \u2192")}`, "width"]] },
  // …and one that draws only the digits, after five stars from the system's cut: which of the two drew the letters is not known beside a web font
  systemStars: { parts: [{ t: "\u2606\u2606\u2606\u2606\u2606 3.0" }], family: "SF Pro Text", room: 200, css: `width:200px;${WEB_FIRST}`, byEye: [["\u2606\u2606\u2606\u2606\u2606 3.0"]] },
  // …and the system's cut is the font where another one draws only what it does not hold (an emoji), or only the element's `::after`
  systemEmoji: { parts: [{ t: "two men \u{1F389}" }], family: "SF Pro Text", room: 200, css: `width:200px;${SYSTEM}`, byEye: [["two men \u{1F389}"]] },
  systemAfter: { parts: [{ t: "two men" }], family: "SF Pro Text", room: 200, css: `width:200px;${SYSTEM};--after:1`, byEye: [["two men"]] },
  // …also where the emoji font draws an emoji in pieces, having no one glyph for it (two joined by U+200D that no font joins: 2 glyphs for one emoji). That
  // is nothing a serif gets: one that draws the letters beside it, with the arrow from the system's cut, is not the design's font
  systemPieces: { parts: [{ t: "two men \u{1F389}\u200d\u{1F389}" }], family: "SF Pro Text", room: 200, css: `width:200px;${SYSTEM}`, byEye: [["two men \u{1F389}\u200d\u{1F389}"]] },
  systemPiecesWrong: { parts: [{ t: "two men \u2192 \u{1F389}\u200d\u{1F389}" }], family: "SF Pro Text", room: 200, css: "width:200px;font-family:'SF Pro Text',Times,system-ui", byEye: [["two men \u2192 \u{1F389}\u200d\u{1F389}"]] },
} satisfies Record<string, Case>);
// (a Mac that has SF Pro installed may draw it for that name whatever follows in the stack: these pages are then right ones, and the cases are left out)
const fontsIn = (dir: string): string[] => { try { return fs.readdirSync(dir); } catch { return []; } };
const SF_HERE = MAC && ["/Library/Fonts", path.join(os.homedir(), "Library", "Fonts")].some((dir) => fontsIn(dir).some((f) => /^SF-?Pro/i.test(f)));
if (SF_HERE) { for (const name of ["systemFirstWrong", "systemLaterWrong", "systemWeb", "systemLaterWeb", "systemStars", "systemPiecesWrong"]) Reflect.deleteProperty(CASES, name); console.log("  (systemFirstWrong, systemLaterWrong, systemWeb, systemLaterWeb, systemStars, systemPiecesWrong left out: this Mac has SF Pro installed)"); }
// (the last one: letters a font kerns, in a font of the machine)
CASES.kerned = { parts: [{ t: "AVATAR To Wa. fi ffl", size: 40 }], css: "font:40px/40px 'Times New Roman',serif", byEye: [["AVATAR To Wa. fi ffl"]] };
/** the family of a design nobody has: its letters are half as wide again */
const wide = (c: Case): number => (c.family ? 1.5 : 1);

// ---- the design
const FRAME = { x: 300, y: 100 }, H = 90, r2 = (v: number): number => Math.round(v * 100) / 100;
interface Shown { name: string; c: Case; page: Page; kind: "right" | "wrong" | "byEye"; rows: string[] }
const SHOWN: Shown[] = Object.entries(CASES).flatMap(([name, c]) => [...(c.right ?? []).map((page): Shown => ({ name, c, page, kind: "right", rows: [] })),
  ...(["wrong", "byEye"] as const).flatMap((kind) => (c[kind] ?? []).map(([page, ...rows]): Shown => ({ name, c, page, kind, rows })))]);
const idOf = (i: number): string => `80:${i + 2}`;
const fontOf = (c: Case, p: Part): Record<string, unknown> => ({ family: p.family ?? c.family ?? "Arial", size: p.size ?? 16, weight: p.weight === 700 ? "Bold" : "Regular", weightValue: p.weight ?? 400, lineHeight: { value: p.high ?? 40, unit: "px" }, color: p.color ?? "#111111",
  ...(p.slant ? { fontStyle: "italic" } : {}), ...(p.spacing ? { letterSpacing: { value: p.spacing, unit: "px" } } : {}), align: c.align ?? "left", ...(c.more?.decoration ? { decoration: c.more.decoration } : {}) });
const node = ({ c, name }: Shown, i: number): Record<string, unknown> => {
  // (a selector after a sign has no width)
  const letters = c.parts.flatMap((p) => Array.from(p.t.replace(/[\ufe0e\ufe0f]/g, ""), (ch) => ({ ch, size: (p.size ?? 16) * wide(c) / 1000, gap: p.spacing ?? 0 })));
  const lines: Array<typeof letters> = [[]];
  for (const l of letters) if (l.ch === "\n") lines.push([]); else lines.at(-1)?.push(l);
  // where the ink of each line starts and ends, and how wide the line is without the spacing after its last letter
  const drawn = lines.map((l) => {
    const w = l.reduce((s, x) => s + metrics(x.ch)[0] * x.size + x.gap, 0) - (l.at(-1)?.gap ?? 0), [a, z] = [l[0], l.at(-1)];
    const lined = c.more?.decoration !== undefined;
    return { w, from: a && !lined ? metrics(a.ch)[1] * a.size : 0, to: z && !lined ? w - (metrics(z.ch)[0] - metrics(z.ch)[2]) * z.size : w };
  });
  const widest = Math.max(...drawn.map((d) => d.w)), w = c.room ?? Math.ceil(widest - 0.01) + (c.wider ?? 0), at = drawn.map((d) => (c.align === "right" ? w - d.w : c.align === "center" ? (w - d.w) / 2 : 0));
  const left = Math.min(...drawn.map((d, k) => (at[k] ?? 0) + d.from)), right = Math.max(...drawn.map((d, k) => (at[k] ?? 0) + d.to)), { decoration: _d, ...more } = c.more ?? {}, colours = new Set(c.parts.map((p) => p.color ?? "#111111"));
  return { type: "TEXT", id: idOf(i), name: `${name} ${i}`, text: c.parts.map((p) => p.t).join(""), font: fontOf(c, c.parts[0] ?? { t: "" }), ...(c.parts.length > 1 ? { runs: c.parts.map((p) => ({ text: p.t, font: fontOf(c, p), ...(c.gradient ? { fills: [{ type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: "#ff0000" }, { pos: 1, color: "#0000ff" }] }] } : {}) })) } : {}),
    ...(colours.size === 1 && !c.gradient ? { fills: [{ type: "solid", color: [...colours][0] }] } : {}), ...(c.opacity === undefined ? {} : { opacity: c.opacity }), autoResize: c.room === undefined ? "width_and_height" : "height", ...(c.fill ? { widthMode: "fill" } : {}),
    box: { x: FRAME.x, y: FRAME.y + i * H, w, h: 40 * lines.length }, renderBox: { x: r2(FRAME.x + left - (more.effects ? 4 : 0)), y: FRAME.y + i * H, w: r2(right - left + (more.effects ? 8 : 0)), h: 40 * lines.length - 16 }, ...more };
};
/** …in the layer around it, when it has one */
const layer = (s: Shown, i: number): Record<string, unknown> => {
  const text = node(s, i), g = s.c.group;
  return g ? { type: "FRAME", id: `81:${i + 2}`, name: `around ${i}`, ...(g.opacity === undefined ? {} : { opacity: g.opacity }), ...(g.into ? { fills: [{ type: "solid", color: "#eeeeee" }] } : {}), box: { x: FRAME.x, y: FRAME.y + i * H, w: 200, h: 40 }, children: [text] } : text;
};
const pageDir = path.join(tmp, "design", "export", "pages", "Marsh"), verifyDir = path.join(tmp, "design", "verify");
for (const d of [pageDir, verifyDir]) fs.mkdirSync(d, { recursive: true });
const screen = path.join(pageDir, "Marsh_Sign__80_1.json");
fs.writeFileSync(screen, JSON.stringify({ exportedAt: "2026-12-29T00:00:00Z", screen: "Marsh Sign", page: "Marsh", pageId: "9:0", nodeId: "80:1", sourceFile: "Marsh", nodes: [
  { type: "FRAME", name: "Marsh Sign", id: "80:1", box: { ...FRAME, w: 600, h: SHOWN.length * H }, fills: [{ type: "solid", color: "#ffffff" }], children: SHOWN.map(layer) }] }));

// ---- the page
const FONT = boxFont("Arial", GLYPHS), FONT_MOSS = boxFont("Moss", GLYPHS), FONT_SIGNS = boxFont("Signs", { [SIGN]: SIGN_PAGE });
/** scripts of the page that replace what the probe's own text of a sign is made with: `/1` and `/2` are the page with each */
const BROKEN = [["nothing", ""], ["Intl.Segmenter", "Intl.Segmenter = function () { throw new Error('gone'); };"], ["Element.append", "Element.prototype.append = function () { throw new Error('gone'); };"]] as const;
const page = (broken = ""): string => `<!doctype html><meta charset="utf-8">${broken && `<script>${broken}</script>`}<style>${["Arial", "Other"].map((f) => `@font-face{font-family:${f};font-weight:100 900;src:url(/arial.ttf);ascent-override:90.5%;descent-override:21.2%;line-gap-override:3.3%}`).join("\n")}@font-face{font-family:Moss;font-weight:100 900;src:url(/moss.ttf)}@font-face{font-family:Signs;src:url(/signs.ttf)}@font-face{font-family:Gone;src:url(/gone)}
body{margin:0}.t[style*="--after"]::after{content:" w";font-family:Moss}div:not(.t):not(.at):not([data-dt-node])::first-letter{font-size:40px}.t{margin:0;width:max-content;font:400 16px/40px Arial;color:#111}.at{position:absolute;left:0;width:200px}</style>
<div data-dt-node="80:1" style="position:relative;width:600px;height:${SHOWN.length * H}px;background:#fff">${SHOWN.map(({ c, page: p }, i) => {
  const b = typeof p === "string" ? { html: p } : p;
  if (c.group?.into) return `<div class="t at" data-dt-node="81:${i + 2}" style="top:${i * H}px;width:200px;background:#eee;${b.css ?? ""}">${b.html}</div>`;
  return `<div class="at" style="top:${i * H}px;${b.around ?? ""}"><div class="t" data-dt-node="${idOf(i)}" style="${c.css ?? ""};${b.css ?? ""}">${b.html}</div></div>`;
}).join("")}</div>`;
const server = http.createServer((req, res) => {
  const font = (req.url ?? "").endsWith(".ttf");
  if (req.url === "/gone") { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": font ? "font/ttf" : "text/html; charset=utf-8" });
  res.end(font ? ((req.url ?? "").includes("signs") ? FONT_SIGNS : (req.url ?? "").includes("moss") ? FONT_MOSS : FONT) : page(BROKEN[Number((req.url ?? "").slice(1))]?.[1]));
});
await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const port = (server.address() as AddressInfo).port;
const finish = (): void => { server.closeAllConnections(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); };

console.log("the size, width and colour of texts — the built bundles in a real chromium:");
const VS = path.join(SCRIPTS, "verify-screen.js"), ex = runSync(process.execPath, [VS, "--expect", screen, "--out", verifyDir], { cwd: tmp });
if (ex.status !== 0) console.log(ex.stderr);
const exp = path.join(verifyDir, "Marsh_Sign__80_1.expected.json");
const list = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter(isJsonObject) : []);
const probe = (expected: string, at: number): Promise<Run> => runNode(tmp, path.join(SCRIPTS, "verify-probe.js"), ["--expected", expected, "--url", `http://127.0.0.1:${port}/${at}`, "--out", path.dirname(expected) + path.sep, "--project", ROOT, "--behaviour", "off"], 0, { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" });
/** what is said of one text by itself: only its values to check by eye do not keep a page from passing, a font that is not the design's does, and the verdict
 *  names it and the font drawn in its place (the last two) */
const EACH: ReadonlyArray<readonly [name: string, kind: Shown["kind"], verdict: string, font?: string, drawn?: string]> = [["hug", "right", "pass"], ["raised", "byEye", "pass"], ["signHere", "byEye", "pass"], ["emojiAmong", "byEye", "pass"], ["textSign", "byEye", "pass"], ["textSign", "wrong", "incomplete"], ["signPaint", "byEye", "pass"], ["signPaint", "wrong", "fail"], ["signPaintEmoji", "byEye", "pass"], ["signPaintEmoji", "wrong", "fail"], ["signPaintAlone", "byEye", "pass"], ["signAmong", "byEye", "pass"], ["signAmong", "wrong", "fail"], ["heartSign", "right", "pass"], ["heartSign", "wrong", "fail"], ["playSign", "right", "pass"], ["playSign", "wrong", "fail"], ["keycapPlain", "right", "pass"], ["keycapPlain", "wrong", "fail"], ["emojiPaint", "wrong", "incomplete"],
  ["noFont", "byEye", "incomplete", "Not Here", "Arial"], ["noFontWraps", "right", "incomplete", "Not Here", "Arial"], ["laterMissing", "byEye", "incomplete", "Not Here", "Arial"], ["laterFailed", "wrong", "incomplete"],
  ["firstOther", "byEye", "incomplete", "Not Here", "Moss"], ["wrapCut", "byEye", "incomplete", "Moss Mono", "Moss"], ["wrapFace", "right", "pass"], ["laterOther", "byEye", "incomplete", "Not Here", "Moss"],
  ...(MAC ? [["systemFirst", "byEye", "pass"], ["systemLater", "byEye", "pass"], ["systemFirstWrong", "byEye", "incomplete", "SF Pro Text", "Times"], ["systemLaterWrong", "wrong", "incomplete", "SF Pro Text", "Times"],
    ["systemWeb", "byEye", "incomplete", "SF Pro Text", "Moss, .SF NS"], ["systemLaterWeb", "wrong", "incomplete", "SF Pro Text", "Moss, .SF NS"], ["systemStars", "byEye", "incomplete", "SF Pro Text", ".SF NS, Moss"],["systemEmoji", "byEye", "pass"], ["systemAfter", "byEye", "pass"], ["systemPieces", "byEye", "pass"], ["systemPiecesWrong", "byEye", "incomplete", "SF Pro Text", "Times, Apple Color Emoji, .SF NS"]] as const : [])], ALONE = EACH.filter(([name]) => name in CASES);
// (one text of it on the pages with a script, and these, each with its own copy of the expectation; all at once, as each starts its own browser)
const all = readJsonOrNull(exp, isJsonObject), first = (name: string, kind: string): number => SHOWN.findIndex((s) => s.name === name && s.kind === kind), pool = limit(poolSize()), whole = pool(() => probe(exp, 0));
const few = [...BROKEN.map((_, page) => ({ page, sign: first("signHug", "byEye") })), ...ALONE.map(([name, kind]) => ({ page: 0, sign: first(name, kind) }))].map(({ page: n, sign }, at) => {
  const file = path.join(tmp, `few${at}`, path.basename(exp));
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify({ ...all, nodes: list(all?.nodes).filter((n) => n.nodeId === "80:1" || n.nodeId === idOf(sign)) }));
  return { file, ran: pool(() => probe(file, n)) };
});
const run = await whole, again = await Promise.all(few.map((f) => f.ran));
if (run.status === 3 && process.env.CI !== "true") { console.log("SKIPPED (the renderer is unavailable: verify-probe exited 3)"); finish(); process.exit(0); }
if (run.status !== 0) console.log(run.stderr);
runSync(process.execPath, [VS, "--compare", exp, exp.replace(".expected.", ".measured."), "--out", verifyDir], { cwd: tmp });
const r = readJsonOrNull(exp.replace(".expected.", ".report."), isJsonObject), m = readJsonOrNull(exp.replace(".expected.", ".measured."), isJsonObject);
check("the page was measured and compared", r !== null && m !== null);
if (r !== null) {
  const short = (field: unknown): string => String(field).replace(/^(width|x) \(.*\)$/, "$1");
  const rowsOf = (key: string, id: string): string[] => list(r[key]).filter((d) => d.nodeId === id).map((d) => short(d.field)).sort();
  for (const [i, s] of SHOWN.entries()) {
    const id = idOf(i), rows = rowsOf("deltas", id), eye = rowsOf("unverifiable", id), unread = [...rowsOf("notMeasured", id), ...rowsOf("fieldsNotMeasured", id)], html = typeof s.page === "string" ? s.page : JSON.stringify(s.page);
    const said = `(got ${[...rows, ...eye.map((x) => `by eye: ${x}`), ...unread.map((x) => `not read: ${x}`)].join(", ") || "none"}; ${html.replaceAll("\n", "\\n")})`;
    if (s.kind === "right") check(`${s.name}: built right, no row ${said}`, rows.length + eye.length + unread.length === 0);
    else if (s.kind === "wrong") check(`${s.name}: built wrong, ${s.rows.join(" and ")} ${said}`, JSON.stringify(rows) === JSON.stringify([...s.rows].sort()));
    else if (s.name !== "kerned") check(`${s.name}: ${s.rows.join(" and ")} to check by eye ${said}`, rows.length === 0 && s.rows.every((x) => eye.includes(x) || (x === "font-family" && eye.length > 0)));
  }
  // A canvas does not kern across a space and the page does: no sign that the machine draws letters whole pixels wide (textBox.exact)
  const kerned = list(m?.nodes).find((n) => n.nodeId === idOf(SHOWN.length - 1)), box = isJsonObject(kerned?.styles) && isJsonObject(kerned.styles.textBox) ? kerned.styles.textBox : null;
  check(`kerned letters are not taken for letters of whole pixels (${JSON.stringify(box)})`, box !== null && box.exact === undefined);

  // a page whose scripts have replaced what the design's text is set again with: how wide its signs can be is not measured, and the width keeps its row
  for (const [at, [what, script]] of BROKEN.entries()) {
    const file = few[at]?.file ?? "", ran = again[at];
    runSync(process.execPath, [VS, "--compare", file, file.replace(".expected.", ".measured."), "--out", path.dirname(file)], { cwd: tmp });
    const got = readJsonOrNull(file.replace(".expected.", ".report."), isJsonObject), rows = list(got?.deltas).map((d) => short(d.field));
    check(`a page that replaces ${what}: a sign's width ${script ? "has its row" : "is by eye"} (exit ${ran?.status}${ran?.status === 0 ? "" : ` ${ran?.stderr.slice(-300)}`}; ${rows.join(", ") || "none"})`, ran?.status === 0 && got !== null && rows.includes("width") === (script !== ""));
  }

  for (const [i, [name, kind, want, font, by]] of ALONE.entries()) {
    const at = BROKEN.length + i, file = few[at]?.file ?? "", ran = again[at], done = runSync(process.execPath, [VS, "--compare", file, file.replace(".expected.", ".measured."), "--out", path.dirname(file)], { cwd: tmp });
    const got = readJsonOrNull(file.replace(".expected.", ".report."), isJsonObject), why = Array.isArray(got?.why) ? got.why.map(String) : [], fonts = why.filter((w) => w.includes("not drawn with the design's font"));
    check(`${name} (${kind}) by itself: ${want}${font ? `, which names ${font}, drawn with ${by}` : ""} (got ${String(got?.verdict)}, exit ${done.status}; ${why.join("; ") || "no reason"})`, ran?.status === 0 && got?.verdict === want && done.status === (want === "pass" ? 0 : 1)
      && (font === undefined ? fonts.length === 0 : fonts.length === 1 && fonts[0]?.startsWith(`1 text(s) are not drawn with the design's font ${font} but with ${by}: the page declares no @font-face`) === true));
  }

  // an expectation of before each part was in it, against what is measured now: a text in several styles is not judged by its first part, and it is said
  const old = readJsonOrNull(exp, isJsonObject), oldFile = path.join(verifyDir, "Marsh_Sign__80_1.expected.json");
  if (old) {
    delete old.textRuns;
    for (const n of list(old.nodes)) if (Array.isArray(n.runs)) { const [first] = list(n.runs); if (first && n.color !== undefined) n.colorOf = first.text; delete n.runs; }
    fs.writeFileSync(oldFile, JSON.stringify(old));
    runSync(process.execPath, [VS, "--compare", oldFile, oldFile.replace(".expected.", ".measured."), "--out", verifyDir], { cwd: tmp });
    const was = readJsonOrNull(oldFile.replace(".expected.", ".report."), isJsonObject), styled = (d: Record<string, unknown>): boolean => /^(color|font-|line-height|letter-spacing|opacity)/.test(String(d.field));
    const several = SHOWN.flatMap((s, i) => (s.kind === "right" && s.c.parts.length > 1 ? [idOf(i)] : [])), bad = list(was?.deltas).filter((d) => styled(d) && several.includes(String(d.nodeId)));
    check(`an older expectation: no row for the parts of a right text (${bad.slice(0, 3).map((d) => `${String(d.name)} ${String(d.field)}`).join(", ") || "none"})`, was !== null && several.length > 20 && bad.length === 0);
    check("…and the verdict says to write it again", was?.verdict !== "pass" && Array.isArray(was?.why) && was.why.some((x) => /several styles were not judged.*--expect again/.test(String(x))));
    check("…a text in one style is judged as ever", list(was?.deltas).some((d) => String(d.name).startsWith("oneColour") && d.field === "color"));
  }
}
finish();
report();

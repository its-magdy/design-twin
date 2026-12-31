// End-to-end tests for preformatted text that starts (#469) or ends (#480) with spaces: the BUILT verify-probe.js in a real chromium
// between the real `verify-screen --expect` and `--compare`, on one invented screen built right and wrong. The spaces a line
// starts or ends with are no part of its letters, in the design's ink and on the page: the right page has no x or width row, and a
// text that is shifted, or indented by another amount, has one. Every letter of the font is 12px wide at 20px, its ink 1px in.
// No font of the machine draws any of it: each family here is a web font made below, with every character the cases use.
// The `live…` cases, measured in Figma, have Arial's widths, which are no whole pixels: `text-rendering:geometricPrecision` has
// Linux draw them as wide as the font says, as macOS and Windows do, whatever the browser is started with (#550).
//
// needs the repo's devDependency playwright (+ chromium). Locally an unavailable renderer prints SKIPPED; in CI (CI=true) that
// is a failure.  Run with:  bun test/verify-preformatted-e2e.test.ts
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
import { runNode } from "./pool.ts";
import { boxFont } from "./box-font.ts";

const ROOT = path.join(import.meta.dirname, "..");
const PROBE = path.join(ROOT, "claude-plugin", "scripts", "verify-probe.js");
const VS = path.join(ROOT, "claude-plugin", "scripts", "verify-screen.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dt-preformatted-e2e-"));
const FAMILY = "Reed Mono", CH = 12, FRAME = { x: 300, y: 100 };

// ---- the cases: the design's text (where its box starts, its width when fixed) and the page's markup, right and wrong
interface Case {
  /** the design: the text, the left of its box, its box's width when it does not hug, more fields */
  text: string; at: number; fixed?: number; align?: string; more?: Record<string, unknown>;
  /** …in a frame that clips its content, of this size; `stacked`: which places it by a padding of 10 */
  clip?: { w: number; h: number; stacked?: true };
  /** the page: the element's left, style and content */
  left: number; css: string; html: string;
  /** the wrong page: what changes, and the rows it must have */
  wrong?: { left?: number; css?: string; html?: string; rows: string[] };
}
const SVG = '<svg width="20" height="20" style="vertical-align:top"></svg>';
const HINT = (css: string): string => `<style>input::placeholder{color:#123}</style><input placeholder="ab cd" style="font:inherit;border:0;padding:0;width:300px;${css}">`;
const LINE = { family: FAMILY, size: 20, weightValue: 400, lineHeight: { value: 20, unit: "px" }, color: "#112233", align: "left" };
const SPACED = (paragraphSpacing: number, more: Record<string, unknown> = {}): Record<string, unknown> => ({ font: { ...LINE, paragraphSpacing }, ...more });
const LISTED = (font: Record<string, unknown>): Record<string, unknown> => ({ font: { ...LINE, ...font }, list: "unordered", renderBox: { x: FRAME.x + 9, y: 0, w: 56, h: 34 } });
/** a text as Figma 2026-12 exports it (Arial 16/24): its box's size, and where its ink starts and how wide that is */
const LIVE = (w: number, h: number, ink: number, inkW: number, more: Record<string, unknown> = {}): Pick<Case, "at" | "left" | "more"> => {
  const { font, ...rest } = more;
  return { at: 0, left: 0, more: { font: { ...LINE, family: "Arial", size: 16, lineHeight: { value: 24, unit: "px" }, ...(isJsonObject(font) ? font : {}) }, box: { x: FRAME.x, y: 0, w, h }, renderBox: { x: FRAME.x + ink, y: 0, w: inkW, h: h - 12 }, ...rest } };
};
const ARIAL = "font:16px/24px Arial;white-space:pre", MID = `${ARIAL};text-align:center`, END = `${ARIAL};text-align:right`;
/** a word of 173.3px, and a box of 200px that text wraps in */
const WIDE = "wwwwwwwwwwwwwww", WRAPS = (align: string): string => `font:16px/24px Arial;white-space:pre-wrap;width:200px;text-align:${align}`;
const SR = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap";
const HUGGED = { autoResize: "width_and_height" }, CENTRE = { font: { align: "center" } }, RIGHT = { font: { align: "right" } };
const ITEMS = (gap: number, last = ""): string => `<ul style="margin:0;padding:0 0 0 24px"><li>alpha</li><li style="margin-top:${gap}px">beta</li><li style="margin-top:${gap}px;${last}">gamma</li></ul>`;
const CASES: Record<string, Case> = {
  // the design holds the letters only, where the page draws them
  pre: { text: "one", at: 48, left: 0, css: "white-space:pre", html: "    one", wrong: { left: 20, rows: ["x 48→68"] } },
  preWrap: { text: "one", at: 48, left: 0, css: "white-space:pre-wrap", html: "    one", wrong: { html: "      one", rows: ["x 48→72"] } },
  breakSpaces: { text: "one", at: 48, left: 0, css: "white-space:break-spaces", html: "    one", wrong: { html: "  one", rows: ["x 48→24"] } },
  tab: { text: "one", at: 48, left: 0, css: "white-space:pre;tab-size:4", html: "\tone", wrong: { css: "white-space:pre;tab-size:2", rows: ["x 48→24"] } },
  icon: { text: "one", at: 44, left: 0, css: "white-space:pre", html: `${SVG}  one`, wrong: { html: `${SVG}    one`, rows: ["x 44→68"] } },
  lines: { text: "one\ntwelve", at: 24, left: 0, css: "white-space:pre", html: "  one\n  twelve", wrong: { html: "   one\n   twelve", rows: ["x 24→36"] } },
  // …in a box of a fixed width, which the page draws with a padding, a <br>
  linesFixed: { text: "one\ntwelve", at: 24, fixed: 120, left: 0, css: "white-space:pre-wrap;width:144px", html: "  one\n  twelve", wrong: { html: "   one\n   twelve", rows: ["x 24→36"] } },
  linesPadded: { text: "one\ntwelve", at: 40, fixed: 120, left: 0, css: "white-space:pre;width:144px;padding:0 16px", html: "  one\n  twelve", wrong: { html: "   one\n   twelve", rows: ["x 40→52"] } },
  linesBr: { text: "one\ntwelve", at: 24, left: 0, css: "white-space:pre", html: "  one<br>  twelve", wrong: { html: "   one<br>   twelve", rows: ["x 24→36"] } },
  // …the wrong page wraps a line, so the next one starts at the edge and only the `text` row tells: also with a fixed height, a
  // clamp, and in a width that hugs the design's
  linesWrapped: { text: "aaaa-bbbbb-cccc\ndd", at: 0, fixed: 120, more: { box: { x: FRAME.x, y: 0, w: 120, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 118, h: 54 } }, left: 0, css: "white-space:pre-wrap;width:120px", html: "aaaa-bbbbb-cccc\ndd", wrong: { html: "  aaaa-bbbbb-cccc\n  dd", rows: ["text"] } },
  linesHeight: { text: "aaaa bbbbb\naaaaaaaa", at: 0, fixed: 120, left: 0, css: "white-space:pre-wrap;width:120px;height:40px", html: "aaaa bbbbb\naaaaaaaa", wrong: { html: "  aaaa bbbbb\n  aaaaaaaa", rows: ["text"] } },
  linesClamped: { text: "aaaa bbbbb\naaaaaaaa", at: 0, fixed: 120, left: 0, css: "white-space:pre-wrap;width:120px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden", html: "aaaa bbbbb\naaaaaaaa", wrong: { html: "  aaaa bbbbb\n  aaaaaaaa", rows: ["text", "text"] } },
  linesPushed: { text: "aaaaaaaaaa\nbb", at: 0, fixed: 120, left: 0, css: "white-space:pre-wrap;width:120px", html: "aaaaaaaaaa\nbb", wrong: { html: "  aaaaaaaaaa\n  bb", rows: ["text"] } },
  linesHug: { text: "aaaa bbbb cc\ndddddddddd", at: 0, left: 0, css: "white-space:pre-wrap;width:144px", html: "aaaa bbbb cc\ndddddddddd", wrong: { html: "  aaaa bbbb cc\n  dddddddddd", rows: ["text"] } },
  // …the second line is in an element of its own, further in
  linesSplit: { text: "one\ntwo", at: 24, left: 0, css: "white-space:pre", html: "  one\n  two", wrong: { html: "<span>  one\n</span><span style='margin-left:40px'>  two</span>", rows: ["width 36→76", "text"] } },
  // …the design is indented, and wraps a line itself
  designWraps: { text: "  aaaa bbbbb\n  aaaaaaaa", at: 0, fixed: 120, more: { box: { x: FRAME.x, y: 0, w: 120, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 118, h: 54 } }, left: 0, css: "white-space:pre-wrap;width:120px", html: "  aaaa bbbbb\n  aaaaaaaa", wrong: { html: "aaaa bbbbb\naaaaaaaa", rows: ["text"] } },
  // the design holds the spaces too, in a box that hugs them or not
  hug: { text: "    one", at: 10, left: 10, css: "white-space:pre", html: "    one", wrong: { html: "      one", rows: ["x 59→82"] } },
  fixed: { text: "    one", at: 10, fixed: 300, left: 10, css: "white-space:pre", html: "    one", wrong: { html: "  one", rows: ["x 59→34"] } },
  // …which the page draws with a padding, or loses (white space that collapses)
  padded: { text: "    one", at: 10, left: 10, css: "padding-left:48px", html: "one", wrong: { css: "", html: "    one", rows: ["x 59→10"] } },
  // …the least indented line is not the first
  block: { text: "    one\n  twelve", at: 0, left: 0, css: "white-space:pre", html: "    one\n  twelve", wrong: { html: "      one\n    twelve", rows: ["x 25→48", "text"] } },
  // …with a shadow: the render bounds are not the letters', so the box is compared, spaces and all
  shadow: { text: "    one", at: 10, more: { effects: [{ type: "drop_shadow", color: "#00000080", offset: { x: 0, y: 4 }, radius: 20 }] }, left: 10, css: "white-space:pre", html: "    one", wrong: { html: "      one", rows: ["width 84→108"] } },
  // …a stroke or an underline is in the render bounds too
  stroked: { text: "  one", at: 10, more: { strokes: { colors: ["#112233"], weight: 4, align: "outside" }, renderBox: { x: FRAME.x + 31, y: 0, w: 42, h: 22 } }, left: 10, css: "white-space:pre", html: "  one", wrong: { html: "    one", rows: ["width 60→84"] } },
  underlined: { text: "  one", at: 10, more: { renderBox: { x: FRAME.x + 10, y: 0, w: 60, h: 18 } }, left: 10, css: "white-space:pre;text-decoration:underline", html: "  one", wrong: { html: "    one", rows: ["width 60→84"] } },
  // …also under a later part of the text only
  underlinedPart: { text: "  one\n  two", at: 10, more: { renderBox: { x: FRAME.x + 10, y: 0, w: 60, h: 38 }, runs: [{ text: "  one\n", font: {} }, { text: "  two", font: { decoration: "underline" } }] }, left: 10, css: "white-space:pre", html: "  one\n<u>  two</u>" },
  // …and spaces after the letters, which the ink does not have either
  bothEnds: { text: "  one  ", at: 10, left: 10, css: "white-space:pre", html: "  one  ", wrong: { html: "    one  ", rows: ["x 35→58"] } },
  nbsp: { text: "\u00a0one\u00a0", at: 10, left: 10, css: "", html: "&nbsp;one&nbsp;", wrong: { html: "one", rows: ["x 23→10", "nbsp"] } },
  // only a later line is indented: its box, spaces and all, wherever the lines are aligned
  centred: { text: "one\n    ab", at: 0, align: "center", left: 0, css: "white-space:pre;text-align:center", html: "one\n    ab", wrong: { html: "one\n      ab", rows: ["x 19→30", "width 52→66", "text"] } },
  toRight: { text: "one\n    ab", at: 0, align: "right", left: 0, css: "white-space:pre;text-align:right", html: "one\n    ab", wrong: { html: "one\n      ab", rows: ["x 37→60"] } },
  trailing: { text: "one", at: 0, fixed: 300, left: 0, css: "", html: "one   ", wrong: { left: 7, rows: ["x 0→7"] } },
  // right to left: the spaces are on the right of the letters
  rtl: { text: "one", at: 164, left: 0, css: "white-space:pre;direction:rtl;width:248px", html: "    one", wrong: { html: "      one", rows: ["x 164→140"] } },
  // a width that is wrong
  long: { text: "one", at: 48, left: 0, css: "white-space:pre", html: "    one", wrong: { css: "white-space:pre;letter-spacing:4px", rows: ["x 48→64", "width 36→44", "letter-spacing"] } },
  // ---- white space a line ends with (#480): no part of the letters either
  tail: { text: "one", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "one   ", wrong: { css: "white-space:pre;letter-spacing:4px", rows: ["width 34→44", "letter-spacing"] } },
  // (a missing word: the text row, and then no width)
  tailNarrow: { text: "one two", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "one two   ", wrong: { html: "one   ", rows: ["text"] } },
  tailHug: { text: "one", at: 0, left: 0, css: "white-space:pre", html: "one   ", wrong: { css: "white-space:pre;letter-spacing:4px", rows: ["width 36→44", "letter-spacing"] } },
  tailPreWrap: { text: "one", at: 0, fixed: 300, left: 0, css: "white-space:pre-wrap", html: "one   ", wrong: { css: "white-space:pre-wrap;letter-spacing:-3px", rows: ["width 34→30", "letter-spacing"] } },
  tailBreakSpaces: { text: "one", at: 0, fixed: 300, left: 0, css: "white-space:break-spaces", html: "one   ", wrong: { left: 7, rows: ["x 0→7"] } },
  tailTab: { text: "one", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "one\t", wrong: { left: 7, rows: ["x 0→7"] } },
  tailIcon: { text: "one", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: `one   ${SVG}`, wrong: { left: 7, rows: ["x 0→7"] } },
  tailLines: { text: "one\ntwo six", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "one          \ntwo six  ", wrong: { left: 7, rows: ["x 0→7"] } },
  tailBoth: { text: "one", at: 24, fixed: 300, left: 0, css: "white-space:pre", html: "  one   ", wrong: { html: "    one   ", rows: ["x 24→48"] } },
  // …the design's text has them too: Figma has them neither in its ink nor in a box that hugs it
  tailDesign: { text: "one   ", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "one   ", wrong: { left: 7, rows: ["x 0→7"] } },
  tailDesignHug: { text: "one   ", at: 0, left: 0, css: "white-space:pre", html: "one   ", wrong: { css: "white-space:pre;letter-spacing:4px", rows: ["width 36→44", "letter-spacing"] } },
  tailDesignHugLines: { text: "one   \nabcd", at: 0, left: 0, css: "white-space:pre", html: "one   \nabcd", wrong: { left: 7, rows: ["x 0→7"] } },
  // …but for a no-break space and a tab, which are in the box that hugs it; the ink has neither
  tailDesignNbsp: { text: "one\u00a0\u00a0", at: 0, left: 0, css: "white-space:pre", html: "one&nbsp;&nbsp;  ", wrong: { css: "white-space:pre;letter-spacing:4px", rows: ["width 60→76", "letter-spacing"] } },
  tailDesignTab: { text: "one\t", at: 0, left: 0, css: "white-space:pre;tab-size:1", html: "one\t", wrong: { left: 7, rows: ["x 0→7"] } },
  tailDesignNbspFixed: { text: "one\u00a0\u00a0", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "one&nbsp;&nbsp;", wrong: { left: 7, rows: ["x 0→7"] } },
  tailPageNbsp: { text: "one", at: 0, left: 0, css: "white-space:pre", html: "one&nbsp;&nbsp;", wrong: { left: 7, rows: ["x 0→7"] } },
  // …where the page wraps a line: the white space hangs there, one space too
  tailWrapped: { text: "aaaa bbb cccc", at: 0, fixed: 100, more: { renderBox: { x: FRAME.x + 1, y: 0, w: 94, h: 34 } }, left: 0, css: "white-space:pre-wrap;width:100px", html: "aaaa bbb cccc", wrong: { css: "white-space:pre-wrap;width:100px;letter-spacing:-2px", rows: ["width 94→82", "letter-spacing"] } },
  tailWrappedMore: { text: "aaaa bbb    cccc", at: 0, fixed: 100, more: { renderBox: { x: FRAME.x + 1, y: 0, w: 94, h: 34 } }, left: 0, css: "white-space:pre-wrap;width:100px", html: "aaaa bbb    cccc", wrong: { left: 7, rows: ["x 0→7"] } },
  // …beside a line of a character without a width, which is no line to count
  tailWrappedBlank: { text: "\u200b\naaaa bbb cccc", at: 0, fixed: 100, more: { renderBox: { x: FRAME.x + 1, y: 0, w: 94, h: 54 } }, left: 0, css: "white-space:pre-wrap;width:100px", html: "&#x200b;\naaaa bbb cccc", wrong: { left: 7, rows: ["x 0→7"] } },
  // …right-aligned and centred: the letters are where the page puts them, and the design's x tells
  tailRight: { text: "one", at: 228, fixed: 36, align: "right", left: 0, css: "white-space:pre;width:300px;text-align:right", html: "one   ", wrong: { html: "one", rows: ["x 229→264"] } },
  tailCentre: { text: "one", at: 114, fixed: 36, align: "center", left: 0, css: "white-space:pre;width:300px;text-align:center", html: "one   ", wrong: { html: "one", rows: ["x 115→132"] } },
  tailRtl: { text: "one", at: 212, left: 0, css: "white-space:pre;direction:rtl;width:248px", html: "one   ", wrong: { html: "   one   ", rows: ["x 212→176"] } },
  // …an underline goes on under them on the page and not in Figma, so the page's is longer. Not into a box of its own
  tailUnderlined: { text: "one", at: 0, fixed: 300, more: { renderBox: { x: FRAME.x, y: 0, w: 36, h: 18 } }, left: 0, css: "white-space:pre;text-decoration:underline", html: "one", wrong: { html: "one   ", rows: ["width 36→72"] } },
  tailUnderlinedDesign: { text: "one   ", at: 0, fixed: 300, more: { renderBox: { x: FRAME.x, y: 0, w: 36, h: 18 } }, left: 0, css: "white-space:pre", html: "<u>one</u>   ", wrong: { html: "<u>one   </u>", rows: ["width 36→72"] } },
  tailNoUnderline: { text: "one", at: 0, fixed: 300, left: 0, css: "white-space:pre;text-decoration:underline", html: '<span style="display:inline-block">one   </span>', wrong: { html: "<span>one   </span>", rows: ["width 34→72"] } },
  // …a background under them is its own layer's, whose box is compared
  tailMarked: { text: "one", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: '<span style="background:#fe0">one   </span>', wrong: { left: 7, rows: ["x 0→7"] } },
  // ---- measured as before
  plain: { text: "one two", at: 0, left: 0, css: "", html: "\n  one   two  ", wrong: { left: 7, rows: ["x 0→7"] } },
  // white space that collapses to one space beside an icon is in the text's box
  iconSpace: { text: " one", at: 20, left: 0, css: "", html: `${SVG} one`, wrong: { left: 7, rows: ["x 33→39"] } },
  wrapped: { text: "one two six", at: 0, fixed: 90, more: { renderBox: { x: FRAME.x + 1, y: 0, w: 82, h: 40 } }, left: 0, css: "width:90px", html: "one two six", wrong: { left: 7, rows: ["x 0→7"] } },
};
Object.assign(CASES, {
  // ---- where each line starts (#524): textBox.x is the leftmost line's, so a line further in does not move it
  firstLine: { text: "sun\nplanet", at: 0, left: 0, css: "white-space:pre", html: "sun\nplanet", wrong: { html: "  sun\nplanet", rows: ["text"] } },
  firstLineIn: { text: "  sun\nplanet", at: 0, left: 0, css: "white-space:pre", html: "  sun\nplanet", wrong: { html: "sun\nplanet", rows: ["text"] } },
  firstLineMore: { text: "  sun\nplanet", at: 0, left: 0, css: "white-space:pre", html: "  sun\nplanet", wrong: { html: "    sun\nplanet", rows: ["text", "width 70→84"] } },
  firstLineNbsp: { text: "sun\nplanet", at: 0, left: 0, css: "", html: "sun<br>planet", wrong: { html: "&nbsp;&nbsp;sun<br>planet", rows: ["text"] } },
  firstLineTab: { text: "\tsun\nplanet", at: 0, fixed: 300, left: 0, css: "white-space:pre;tab-size:2", html: "\tsun\nplanet", wrong: { html: "sun\nplanet", rows: ["text"] } },
  firstLineWide: { text: "\u3000sun\nplanet", at: 0, fixed: 300, left: 0, css: "", html: "&#x3000;sun<br>planet", wrong: { html: "sun<br>planet", rows: ["text"] } },
  firstLineSpan: { text: "sun\nplanet", at: 0, left: 0, css: "white-space:pre", html: "<b>sun</b>\nplanet", wrong: { html: "  <b>sun</b>\nplanet", rows: ["text"] } },
  firstLineFlow: { text: "sun planet moon", at: 0, fixed: 90, more: { box: { x: FRAME.x, y: 0, w: 90, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 70, h: 34 } }, left: 0, css: "width:90px", html: "sun planet moon", wrong: { css: "width:90px;text-indent:12px", rows: ["lines"] } },
  // …which the page draws another way: with a padding, a margin or a text-indent
  firstLinePadded: { text: "  sun\nplanet", at: 0, left: 0, css: "", html: '<span style="padding-left:24px">sun</span><br>planet', wrong: { html: '<span style="padding-left:48px">sun</span><br>planet', rows: ["text", "width 70→84"] } },
  firstLineBlock: { text: "  sun\nplanet", at: 0, left: 0, css: "", html: '<span style="display:inline-block;margin-left:24px"> sun </span><br>planet', wrong: { html: '<span style="display:inline-block"> sun </span><br>planet', rows: ["text"] } },
  // …one row of words in several sizes, raised and lowered, is one row (their own line boxes stay in it: with the line height of 40 the raised ones make it 9px higher, which has a row)
  sizes: { text: "$49 oz", at: 0, more: { runs: [["$", 10], ["49", 30], [" oz", 10]].map(([text, size]) => ({ text, font: { family: FAMILY, size, lineHeight: { value: 40, unit: "px" } } })), box: { x: FRAME.x, y: 0, w: 60, h: 40 }, font: { family: FAMILY, size: 10, weightValue: 400, lineHeight: { value: 40, unit: "px" }, color: "#112233", align: "left" } }, left: 0, css: "font-size:10px;line-height:40px", html: '<span style="line-height:0;vertical-align:16px">$</span><span style="font-size:30px">49</span><sup style="font-size:10px;line-height:0"> oz</sup>', wrong: { html: '<span style="line-height:0;vertical-align:16px">$</span><span style="font-size:30px">49</span><br>oz', rows: ["text", "width 60→42"] } },
  secondLinePadded: { text: "sun\n  planet", at: 0, left: 0, css: "", html: 'sun<br><span style="margin-left:24px">planet</span>', wrong: { html: "sun<br>planet", rows: ["text", "width 96→72"] } },
  firstLineIndent: { text: "  sun\nplanet", at: 0, left: 0, css: "text-indent:24px", html: "sun<br>planet", wrong: { css: "text-indent:0", rows: ["text"] } },
  indentWrong: { text: "sun\nplanet", at: 0, left: 0, css: "", html: "sun<br>planet", wrong: { css: "text-indent:24px", rows: ["lines"] } },
  indentOne: { text: "sun", at: 0, left: 0, css: "", html: "sun", wrong: { css: "text-indent:24px", rows: ["x 0→24"] } },
  indentHanging: { text: "sun planet moon", at: 0, fixed: 90, more: { box: { x: FRAME.x, y: 0, w: 90, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 70, h: 34 } }, left: 0, css: "width:90px", html: "sun planet moon", wrong: { css: "width:90px;box-sizing:border-box;padding-left:12px;text-indent:-12px", rows: ["lines", "width 70→84"] } },
  blockPadded: { text: "  sun\n  planet", at: 0, left: 0, css: "padding-left:24px", html: "sun<br>planet", wrong: { css: "padding-left:36px", rows: ["text", "x 25→36"] } },
  sharedNbsp: { text: "sun\nplanet", at: 24, left: 0, css: "", html: "&nbsp;&nbsp;sun<br>&nbsp;&nbsp;planet", wrong: { html: "&nbsp;sun<br>&nbsp;planet", rows: ["x 24→12"] } },
  // …a paragraph's own indent
  paragraph: { text: "sun", at: 0, fixed: 300, more: { renderBox: { x: FRAME.x + 25, y: 0, w: 34, h: 14 }, indent: 24 }, left: 0, css: "text-indent:24px", html: "sun", wrong: { css: "", rows: ["x 25→0"] } },
  paragraphs: { text: "sun\nplanet", at: 0, fixed: 300, more: { renderBox: { x: FRAME.x + 25, y: 0, w: 70, h: 34 }, indent: 24 }, left: 0, css: "", html: '<span style="padding-left:24px">sun</span><br><span style="padding-left:24px">planet</span>', wrong: { html: '<span style="padding-left:24px">sun</span><br>planet', rows: ["lines", "x 25→0"] } },
  paragraphFlow: { text: "sun planet moon", at: 0, fixed: 90, more: { box: { x: FRAME.x, y: 0, w: 90, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 70, h: 54 }, indent: 24 }, left: 0, css: "width:90px;text-indent:24px", html: "sun planet moon", wrong: { css: "width:90px", rows: ["lines"] } },
  // ---- lines that are centred or right-aligned: what moves one of them
  centredLines: { text: "one\ntwelve", at: 0, align: "center", left: 0, css: "text-align:center", html: "one<br>twelve", wrong: { css: "", rows: ["lines"] } },
  rightLines: { text: "one\ntwelve", at: 0, align: "right", left: 0, css: "text-align:right", html: "one<br>twelve", wrong: { css: "text-align:center", rows: ["lines"] } },
  leftLines: { text: "one\ntwelve", at: 0, left: 0, css: "", html: "one<br>twelve", wrong: { css: "text-align:right", rows: ["lines"] } },
  centredTail: { text: "one\ntwelve", at: 0, align: "center", left: 0, css: "white-space:pre;text-align:center", html: "one\ntwelve", wrong: { html: "one  \ntwelve", rows: ["text"] } },
  rightTail: { text: "one\ntwelve", at: 0, align: "right", left: 0, css: "white-space:pre;text-align:right", html: "one\ntwelve", wrong: { html: "one  \ntwelve", rows: ["text"] } },
  // (a browser lets it hang only where there is no room for it)
  rightTailWrap: { text: "one\ntwelve", at: 0, align: "right", left: 0, css: "white-space:pre-wrap;text-align:right;width:72px", html: "one\ntwelve  ", wrong: { html: "one  \ntwelve", rows: ["text"] } },
  rightTailNbsp: { text: "one\u00a0\ntwelve", at: 0, align: "right", left: 0, css: "text-align:right", html: "one&nbsp;<br>twelve", wrong: { html: "one<br>twelve", rows: ["nbsp", "text"] } },
  centredFlow: { text: "sun planet moon", at: 0, fixed: 90, align: "center", more: { box: { x: FRAME.x, y: 0, w: 90, h: 60 }, renderBox: { x: FRAME.x + 10, y: 0, w: 70, h: 54 } }, left: 0, css: "width:90px;text-align:center", html: "sun planet moon", wrong: { css: "width:90px", rows: ["lines", "x 10→0"] } },
  centredLead: { text: "one\n  twelve", at: 0, align: "center", left: 0, css: "white-space:pre;text-align:center", html: "one\n  twelve", wrong: { html: "one\ntwelve", rows: ["text", "x 25→0"] } },
  // ---- no-break and other spaces at the ends (#517): the page has the design's own, or not
  ends: { text: "\u2003one\u2009", at: 0, fixed: 300, more: { renderBox: { x: FRAME.x + 21, y: 0, w: 34, h: 14 } }, left: 0, css: "", html: "&#x2003;one&#x2009;", wrong: { html: "one", rows: ["x 21→0"] } },
  tailWide: { text: "one\u3000", at: 0, fixed: 300, left: 0, css: "", html: "one&#x3000;" },
  tailNbspPage: { text: "one", at: 0, left: 0, css: "", html: "one&nbsp;&nbsp;", wrong: { left: 7, rows: ["x 0→7"] } },
  tailNbspGone: { text: "one\u00a0", at: 0, left: 0, css: "", html: "one&nbsp;", wrong: { html: "one", rows: ["nbsp", "width 48→36"] } },
  zeroWidth: { text: "one\u200b", at: 0, more: { box: { x: FRAME.x, y: 0, w: 36, h: 20 } }, left: 0, css: "", html: "one&#x200b;", wrong: { html: "onx", rows: ["text"] } },
  zeroWidthGone: { text: "\u200bone", at: 0, more: { box: { x: FRAME.x, y: 0, w: 36, h: 20 } }, left: 0, css: "", html: "&#x200b;one", wrong: { html: "one", rows: ["text"] } },
  inside: { text: "one\u00a0two", at: 0, left: 0, css: "", html: "one&nbsp;two", wrong: { html: "one two", rows: ["nbsp"] } },
  insideMoved: { text: "one\u00a0two six", at: 0, left: 0, css: "", html: "one&nbsp;two six", wrong: { html: "one two&nbsp;six", rows: ["nbsp"] } },
  insideTab: { text: "one\ttwo", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "one\ttwo", more: { renderBox: { x: FRAME.x + 1, y: 0, w: 130, h: 14 } }, wrong: { css: "", rows: ["text", "width 130→84"] } },
  insideDouble: { text: "one  two", at: 0, left: 0, css: "white-space:pre", html: "one  two", wrong: { css: "", rows: ["text", "width 96→84"] } },
  collapses: { text: "one two", at: 0, left: 0, css: "white-space:pre-line", html: "  one   two  ", wrong: { css: "white-space:pre", rows: ["text", "width 84→108", "x 0→24"] } },
  nowrap: { text: "one two", at: 0, left: 0, css: "white-space:nowrap", html: "\n one\ttwo ", wrong: { html: "one&nbsp; two", rows: ["text", "width 84→96"] } },
  // ---- spaces at the edge of a styled part
  partIn: { text: "one two", at: 0, left: 0, css: "", html: "<b>one </b>two", wrong: { html: "<b>one&nbsp; </b>two", rows: ["text", "width 84→96"] } },
  partOut: { text: "one two", at: 0, left: 0, css: "", html: "one <b> two </b>", wrong: { html: "one<b>two</b>", rows: ["text"] } },
  partKept: { text: "one  two", at: 0, left: 0, css: "white-space:pre", html: "one <b> two</b>", wrong: { html: "one<b> two</b>", rows: ["text", "width 96→84"] } },
  partLine: { text: "one\n two", at: 0, left: 0, css: "white-space:pre", html: "one\n<b> two</b>", wrong: { html: "one<b>\ntwo</b>", rows: ["text", "width 48→36"] } },
  // ---- empty lines at the ends: the words are higher or lower
  emptyBefore: { text: "\none", at: 0, left: 0, css: "", html: "<br>one", wrong: { html: "one", rows: ["text"] } },
  emptyBeforePadded: { text: "\none", at: 0, left: 0, css: "padding-top:20px", html: "one", wrong: { css: "padding-top:40px", rows: ["text"] } },
  emptyBeforePage: { text: "one", at: 0, left: 0, css: "white-space:pre-line", html: "one", wrong: { html: "one", css: "white-space:pre-line", rows: [] } },
  emptyBeforeExtra: { text: "one", at: 0, left: 0, css: "white-space:pre", html: "one", wrong: { html: "\n\none", rows: ["text"] } },
  emptyAfter: { text: "one\n", at: 0, left: 0, css: "white-space:pre", html: "one\n\n", wrong: { html: "one\n", rows: ["text"] } },
  emptyAfterPadded: { text: "one\n", at: 0, left: 0, css: "height:40px", html: "one", wrong: { css: "", rows: ["text"] } },
  emptyAfterFixed: { text: "one\n", at: 0, more: { autoResize: undefined }, fixed: 300, left: 0, css: "", html: "one" },
  emptyAfterExtra: { text: "one", at: 0, left: 0, css: "", html: "one<br>", wrong: { html: "one<br><br>", rows: ["text"] } },
  emptyBetween: { text: "one\n\ntwo", at: 0, left: 0, css: "", html: "one<br><br>two", wrong: { html: "one<br>two", rows: ["text"] } },
  // ---- read from the right
  rtlLines: { text: "one\ntwelve", at: 0, align: "right", left: 0, css: "white-space:pre;direction:rtl", html: "one\ntwelve", wrong: { html: "  one\ntwelve", rows: ["text"] } },
  // ---- how wide a space is: in the font as it is drawn, that of the line's own words
  tabular: { text: "  su\nabc", at: 0, more: { box: { x: FRAME.x, y: 0, w: 96, h: 80 }, renderBox: { x: FRAME.x + 2, y: 0, w: 92, h: 68 }, font: { family: FAMILY, size: 40, weightValue: 400, lineHeight: { value: 40, unit: "px" }, color: "#112233", align: "left" } }, left: 0, css: "font-size:40px;line-height:40px;font-variant-numeric:tabular-nums", html: '<span style="padding-left:48px">su</span><br>abc', wrong: { html: '<span style="padding-left:24px">su</span><br>abc', rows: ["text", "width 92→72"] } },
  tabularLarge: { text: "  one", at: 0, more: { box: { x: FRAME.x, y: 0, w: 300, h: 100 }, renderBox: { x: FRAME.x + 125, y: 0, w: 170, h: 70 }, font: { family: FAMILY, size: 100, weightValue: 400, lineHeight: { value: 100, unit: "px" }, color: "#112233", align: "left" } }, left: 0, css: "white-space:pre;font-size:100px;line-height:100px;font-variant-numeric:tabular-nums", html: "  one", wrong: { left: 10, rows: ["x 125→130"] } },
  noKerning: { text: "  sun\nplanet", at: 0, left: 0, css: "font-kerning:none", html: '<span style="padding-left:24px">sun</span><br>planet', wrong: { html: '<span style="padding-left:6px">sun</span><br>planet', rows: ["text"] } },
  largeLine: { text: "  su\nplanet", at: 0, more: { font: { ...LINE, size: 40, lineHeight: { value: 40, unit: "px" } }, box: { x: FRAME.x, y: 0, w: 96, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 94, h: 54 }, runs: [{ text: "  su\n", font: { family: FAMILY, size: 40, lineHeight: { value: 40, unit: "px" } } }, { text: "planet", font: { family: FAMILY, size: 20, lineHeight: { value: 20, unit: "px" } } }] }, left: 0, css: "", html: '<span style="font-size:40px;line-height:40px;padding-left:48px">su</span><br>planet', wrong: { html: '<span style="font-size:40px;line-height:40px;padding-left:24px">su</span><br>planet', rows: ["text", "width 94→72"] } },
  smallSpaces: { text: "  su\nplanet", at: 0, more: { box: { x: FRAME.x, y: 0, w: 72, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 70, h: 54 }, runs: [{ text: "  ", font: { family: FAMILY, size: 20 } }, { text: "su\n", font: { family: FAMILY, size: 40, lineHeight: { value: 40, unit: "px" } } }, { text: "planet", font: { family: FAMILY, size: 20, lineHeight: { value: 20, unit: "px" } } }] }, left: 0, css: "", html: '<span style="font-size:40px;line-height:40px;padding-left:24px">su</span><br>planet', wrong: { html: '<span style="font-size:40px;line-height:40px;padding-left:48px">su</span><br>planet', rows: ["text", "width 70→96"] } },
  // ---- the room of the spaces of any line made with a padding, where the lines are centred, right-aligned or end with one
  rightPadded: { text: "abcd\n   abcdefg", at: 0, align: "right", left: 0, css: "text-align:right", html: 'abcd<br><span style="padding-left:36px">abcdefg</span>', wrong: { html: "abcd<br>abcdefg", rows: ["x 37→0"] } },
  centrePadded: { text: "abcd\n   abcdefg", at: 0, align: "center", left: 0, css: "text-align:center", html: 'abcd<br><span style="padding-left:36px">abcdefg</span>', wrong: { html: 'abcd<br><span style="padding-left:12px">abcdefg</span>', rows: ["text", "x 37→12"] } },
  tailPadded: { text: "one\u00a0", at: 0, left: 0, css: "", html: "one&nbsp;", wrong: { html: '<span style="padding-right:12px">one</span>', rows: ["nbsp"] } },
  laterNbsp: { text: "one\n\u00a0twelve", at: 0, fixed: 300, more: { renderBox: { x: FRAME.x + 1, y: 0, w: 82, h: 34 } }, left: 0, css: "white-space:pre-line", html: "one\n&nbsp;twelve", wrong: { html: "one\n&nbsp;&nbsp;twelve", rows: ["nbsp", "text", "width 82→96"] } },
  rtlTail: { text: "one\u00a0\ntwo", at: 0, align: "right", more: { renderBox: { x: FRAME.x + 13, y: 0, w: 34, h: 34 } }, left: 0, css: "white-space:pre-line;direction:rtl", html: "one&nbsp;\ntwo", wrong: { left: 7, rows: ["x 13→19"] } },
  // ---- lines that wrap: the spaces before one are in its first row, those after it in its last, and the first row has less room
  centredWrapTail: { text: "aaa bbb ccc\u00a0\u00a0", at: 0, fixed: 96, align: "center", more: { box: { x: FRAME.x, y: 0, w: 96, h: 40 }, renderBox: { x: FRAME.x + 7, y: 0, w: 82, h: 34 } }, left: 0, css: "width:96px;text-align:center", html: "aaa bbb ccc&nbsp;&nbsp;", wrong: { html: "aaa bbb ccc", rows: ["nbsp", "text"] } },
  rightWrapLead: { text: "   abc abcde ab a", at: 0, fixed: 150, align: "right", more: { box: { x: FRAME.x, y: 0, w: 150, h: 40 }, renderBox: { x: FRAME.x + 43, y: 0, w: 106, h: 34 } }, left: 0, css: "width:150px;text-align:right", html: '<span style="padding-left:36px">abc abcde ab a</span>', wrong: { html: "abc abcde ab a", rows: ["text", "x 43→6", "width 106→144"] } },
  rightWrapGap: { text: "   abc   abcde ab a", at: 0, fixed: 150, align: "right", more: { box: { x: FRAME.x, y: 0, w: 150, h: 40 }, renderBox: { x: FRAME.x + 31, y: 0, w: 118, h: 34 } }, left: 0, css: "white-space:pre-wrap;width:150px;text-align:right", html: '<span style="padding-left:36px">abc   abcde ab a</span>', wrong: { html: "abc   abcde ab a", rows: ["text", "x 31→18", "width 118→132"] } },
  centredOneTail: { text: "one   ", at: 0, align: "center", left: 0, css: "white-space:pre;text-align:center;width:36px", html: "one", wrong: { html: "   one", rows: ["x 0→36"] } },
  tailNoRoom: { text: "one\u00a0\u00a0", at: 0, fixed: 50, left: 0, css: "white-space:pre-wrap;width:50px", html: "one&nbsp;&nbsp;", wrong: { left: 7, rows: ["x 0→7"] } },
  tailRow: { text: "abcdefghij  \nab", at: 0, fixed: 125, left: 0, css: "white-space:pre-wrap;width:125px", html: "abcdefghij  \nab", wrong: { css: "white-space:break-spaces;width:125px", rows: ["text"] } },
  leadRow: { text: "abcdefghij\nab", at: 0, fixed: 125, left: 0, css: "white-space:pre-wrap;width:125px", html: "abcdefghij\nab", wrong: { html: "  abcdefghij\nab", rows: ["text"] } },
  // ---- an empty line made with a margin, or in a text whose words are not at its box's top
  emptyAfterMargin: { text: "one\n", at: 0, left: 0, css: "margin-bottom:20px", html: "one", wrong: { css: "margin-bottom:8px", rows: ["text"] } },
  emptyBeforeCentred: { text: "\none", at: 0, more: { font: { family: FAMILY, size: 20, weightValue: 400, lineHeight: { value: 20, unit: "px" }, color: "#112233", align: "left", valign: "center" } }, left: 0, css: "padding-top:20px", html: "one", wrong: { css: "padding-top:8px", rows: ["text"] } },
  emptyBothMargins: { text: "\none\n", at: 0, left: 0, css: "margin:20px 0", html: "one", wrong: { css: "margin:20px 0 0", rows: ["text"] } },
  // ---- a word-spacing, which Figma has not: on a line that is not the widest nothing else shows it
  wordsShort: { text: "abcdefghij\nab cd", at: 0, fixed: 300, left: 0, css: "", html: "abcdefghij<br>ab cd", wrong: { css: "word-spacing:10px", rows: ["word-spacing"] } },
  wordsCloser: { text: "abcdefghij\nab cd", at: 0, fixed: 300, left: 0, css: "white-space:pre", html: "abcdefghij\nab cd", wrong: { css: "white-space:pre;word-spacing:-12px", rows: ["word-spacing"] } },
  wordsPart: { text: "abcdefghij\nab cd", at: 0, fixed: 300, left: 0, css: "", html: "abcdefghij<br><b>ab</b> cd", wrong: { html: 'abcdefghij<br><b>ab</b><span style="word-spacing:10px"> cd</span>', rows: ["word-spacing"] } },
  wordsNbsp: { text: "abcdefghij\nab\u00a0cd", at: 0, fixed: 300, left: 0, css: "", html: "abcdefghij<br>ab&nbsp;cd", wrong: { css: "word-spacing:10px", rows: ["word-spacing"] } },
  wordsBlocks: { text: "abcdefghij\nab cd", at: 0, fixed: 130, more: { box: { x: FRAME.x, y: 0, w: 130, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 118, h: 34 } }, left: 0, css: "", html: "<div>abcdefghij</div>\n<div>ab cd</div>", wrong: { css: "word-spacing:10px", rows: ["word-spacing"] } },
  // …the widest: beside its width, as with a letter-spacing
  wordsWide: { text: "ab cd", at: 0, fixed: 300, left: 0, css: "word-spacing:0.1px", html: "ab cd", wrong: { css: "word-spacing:10px", rows: ["width 58→70", "word-spacing"] } },
  // …a field's placeholder
  wordsHint: { text: "ab cd", at: 0, fixed: 300, more: { name: "Placeholder" }, left: 0, css: "", html: HINT(""), wrong: { html: HINT("word-spacing:10px"), rows: ["word-spacing"] } },
  // …where no gap shows it: between lines, where a row ends, in a row that is stretched to its box
  wordsNone: { text: "abcdefghij\nabcd", at: 0, fixed: 300, left: 0, css: "word-spacing:10px", html: "abcdefghij<br> abcd " },
  wordsWrap: { text: "abcdef ghijkl", at: 0, fixed: 90, more: { box: { x: FRAME.x, y: 0, w: 90, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 70, h: 34 } }, left: 0, css: "width:90px;word-spacing:10px", html: "abcdef ghijkl" },
  wordsWrapKept: { text: "abcdef ghijkl", at: 0, fixed: 90, more: { box: { x: FRAME.x, y: 0, w: 90, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 70, h: 34 } }, left: 0, css: "width:90px;white-space:pre-wrap;word-spacing:10px", html: "abcdef ghijkl" },
  wordsStretched: { text: "abc de fghijkl", at: 0, fixed: 90, align: "justified", more: { box: { x: FRAME.x, y: 0, w: 90, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 88, h: 34 } }, left: 0, css: "width:90px;text-align:justify;word-spacing:5px", html: "abc de fghijkl" },
  wordsLastRow: { text: "abc de fg ijkl", at: 0, fixed: 90, align: "justified", more: { box: { x: FRAME.x, y: 0, w: 90, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 88, h: 34 } }, left: 0, css: "width:90px;text-align:justify", html: "abc de fg ijkl", wrong: { css: "width:90px;text-align:justify;word-spacing:5px", rows: ["word-spacing"] } },
  // ---- a line break made with blocks: the words are on lines of their own, as with a <br> or a kept "\n"
  blocks: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { css: "display:flex", rows: ["text"] } },
  blocksSpaced: { text: "one\ntwo", at: 0, left: 0, css: "", html: "\n<p style='margin:0'>one</p>\n<p style='margin:0'>two</p>\n", wrong: { html: "<p style='margin:0;display:inline'>one</p> <p style='margin:0;display:inline'>two</p>", rows: ["text", "width 36→84"] } },
  blocksFlex: { text: "one\ntwo", at: 0, left: 0, css: "display:flex;flex-direction:column", html: "<span>one</span> <span>two</span>", wrong: { css: "display:flex;gap:12px", rows: ["text", "width 36→84"] } },
  blocksFloat: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div> <div>two</div>", wrong: { css: "width:90px", html: "<div style='float:left'>one</div> <div style='float:left'>two</div>", rows: ["text", "width 36→72"] } },
  blocksReversed: { text: "one\ntwo", at: 0, left: 0, css: "display:flex;flex-direction:column", html: "<p style='margin:0'>one</p><p style='margin:0'>two</p>", wrong: { css: "display:flex;flex-direction:column-reverse", rows: ["text"] } },
  blocksPlaced: { text: "one\ntwo", at: 0, left: 0, css: "", html: "one<div style='position:absolute;left:0;top:20px'>two</div>", wrong: { html: "one<div style='position:absolute;left:48px;top:0'>two</div>", rows: ["text"] } },
  blocksNested: { text: "one\ntwo\nsix", at: 0, left: 0, css: "", html: "<div><div>one</div><div>two</div></div><b>six</b>", wrong: { html: "<div><div>one</div><div>two</div></div><div>six</div><div>one</div>", rows: ["text"] } },
  // …a break that is missing, one too many, another word
  blocksMissing: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { html: "<div>onetwo</div>", rows: ["text"] } },
  blocksOneLine: { text: "one\ntwo\nsix", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div><div>six</div>", wrong: { html: "<div>one two</div><div>six</div>", rows: ["text", "width 36→84"] } },
  blocksExtra: { text: "one two", at: 0, left: 0, css: "", html: "<div>one two</div>", wrong: { html: "<div>one</div> <div>two</div>", rows: ["text", "width 84→36"] } },
  blocksExtraBreak: { text: "one\ntwo six", at: 0, left: 0, css: "", html: "<div>one</div><div>two six</div>", wrong: { html: "<div>one</div><div>two<br>six</div>", rows: ["text", "width 84→36"] } },
  blocksWord: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { html: "<div>one</div><div>twx</div>", rows: ["text"] } },
  // …an empty line: an empty block, a margin, a gap, a <br>, all as high as the design's
  blocksEmpty: { text: "one\n\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div><br></div><div>two</div>", wrong: { html: "<div>one</div><div>two</div>", rows: ["text"] } },
  blocksEmptyNbsp: { text: "one\n\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>&nbsp;</div><div>two</div>", wrong: { html: "<div>one</div><div>&nbsp;</div><div>&nbsp;</div><div>two</div>", rows: ["text"] } },
  blocksEmptyMargin: { text: "one\n\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div style='margin-top:20px'>two</div>", wrong: { html: "<div>one</div><div style='margin-top:8px'>two</div>", rows: ["text"] } },
  blocksEmptyGap: { text: "one\n\ntwo", at: 0, left: 0, css: "display:grid;gap:20px", html: "<div>one</div><div>two</div>", wrong: { css: "display:grid;gap:40px", rows: ["text"] } },
  blocksEmptyBr: { text: "one\n\ntwo", at: 0, left: 0, css: "", html: "<div>one<br><br></div><div>two</div>", wrong: { html: "<div>one<br></div><div>two</div>", rows: ["text"] } },
  blocksEmptyExtra: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { html: "<div>one</div><div><br></div><div>two</div>", rows: ["text"] } },
  blocksMargin: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div style='margin-top:1px'>two</div>", wrong: { html: "<p style='margin:0 0 20px'>one</p><p style='margin:0'>two</p>", rows: ["text"] } },
  blocksEmptyBefore: { text: "\none\ntwo", at: 0, left: 0, css: "", html: "<div><br></div><div>one</div><div>two</div>", wrong: { html: "<div>one</div><div>two</div>", rows: ["text"] } },
  blocksEmptyAfter: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { html: "<div>one</div><div>two</div><div>&nbsp;</div>", rows: ["text"] } },
  blocksEmptyLast: { text: "one", at: 0, left: 0, css: "", html: "<div>one</div>", wrong: { html: "<div>one</div><div><br></div>", rows: ["text"] } },
  // …the paragraphs' own spacing, and an empty line beside it
  blocksSpacing: { text: "one\ntwo", at: 0, more: SPACED(12), left: 0, css: "", html: "<p style='margin:0 0 12px'>one</p><p style='margin:0'>two</p>", wrong: { html: "<p style='margin:0'>one</p><p style='margin:0'>two</p>", rows: ["text"] } },
  blocksSpacingEmpty: { text: "one\n\ntwo", at: 0, more: SPACED(5), left: 0, css: "", html: "<div>one</div><div style='margin-top:30px'>two</div>", wrong: { html: "<div>one</div><div style='margin-top:20px'>two</div>", rows: ["text"] } },
  blocksSoft: { text: "one\u2028two\nsix", at: 0, more: SPACED(12, { box: { x: FRAME.x, y: 0, w: 36, h: 72 }, renderBox: { x: FRAME.x + 1, y: 0, w: 34, h: 66 } }), left: 0, css: "", html: "<div>one<br>two</div><div style='margin-top:12px'>six</div>", wrong: { html: "<div>one</div><div style='margin-top:12px'>two</div><div style='margin-top:12px'>six</div>", rows: ["text"] } },
  // …a list, whose own indent is not compared
  blocksList: { text: "one\ntwo", at: 0, fixed: 300, more: LISTED({ listSpacing: 8 }), left: 0, css: "", html: "<ul style='margin:0;padding:0 0 0 30px'><li style='margin-bottom:8px'>one</li><li>two</li></ul>", wrong: { html: "<ul style='margin:0;padding:0 0 0 30px'><li style='margin-bottom:28px'>one</li><li>two</li></ul>", rows: ["text"] } },
  blocksListRow: { text: "one\ntwo", at: 0, fixed: 300, more: LISTED({}), left: 0, css: "", html: "<ul style='margin:0;padding:0 0 0 30px'><li>one</li><li>two</li></ul>", wrong: { html: "<ul style='margin:0;padding:0 0 0 30px;display:flex;gap:12px'><li>one</li><li>two</li></ul>", rows: ["text"] } },
  blocksListLeft: { text: "one\ntwo", at: 0, fixed: 300, more: LISTED({}), left: 0, css: "", html: "<ul style='margin:0;padding:0 0 0 30px'><li>one</li><li>two</li></ul>", wrong: { left: 7, rows: ["x 0→37"] } },
  // …where each line starts, and its spaces
  blocksIn: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { html: "<div>one</div><div style='padding-left:24px'>two</div>", rows: ["lines", "width 36→60"] } },
  blocksLead: { text: "one\n\n  two", at: 0, left: 0, css: "", html: "<div>one</div><div style='margin:20px 0 0 24px'>two</div>", wrong: { html: "<div>one</div><div style='margin-top:20px'>two</div>", rows: ["text", "width 60→36"] } },
  blocksCentred: { text: "one\ntwelve", at: 0, align: "center", left: 0, css: "text-align:center", html: "<div>one</div><div>twelve</div>", wrong: { html: "<div style='text-align:left'>one</div><div>twelve</div>", rows: ["lines"] } },
  blocksWrap: { text: "aaaa bbbb\ncccc dddd", at: 0, fixed: 90, more: { box: { x: FRAME.x, y: 0, w: 90, h: 80 }, renderBox: { x: FRAME.x + 1, y: 0, w: 46, h: 74 } }, left: 0, css: "width:90px", html: "<p style='margin:0'>aaaa bbbb</p><p style='margin:0'>cccc dddd</p>", wrong: { html: "<p style='margin:0'>aaaa bbbb</p><p style='margin:20px 0 0'>cccc dddd</p>", rows: ["text"] } },
  // …lines of two sizes, and lines as high as the font says
  blocksSizes: { text: "su\nplanet", at: 0, more: { font: { ...LINE, size: 40, lineHeight: { value: 40, unit: "px" } }, box: { x: FRAME.x, y: 0, w: 72, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 70, h: 54 }, runs: [{ text: "su\n", font: { family: FAMILY, size: 40, lineHeight: { value: 40, unit: "px" } } }, { text: "planet", font: { family: FAMILY, size: 20, lineHeight: { value: 20, unit: "px" } } }] }, left: 0, css: "", html: "<div style='font-size:40px;line-height:40px'>su</div><div>planet</div>", wrong: { html: "<div style='font-size:40px;line-height:40px'>su</div><div style='margin-top:10px'>planet</div>", rows: ["text"] } },
  blocksAuto: { text: "one\n\ntwo", at: 0, more: { font: { ...LINE, lineHeight: { value: 0, unit: "auto" } } }, left: 0, css: "line-height:normal", html: "<div>one</div><div><br></div><div>two</div>", wrong: { html: "<div>one</div><div>two</div>", rows: ["text"] } },
  // …kept white space round the blocks, and inline parts in them
  blocksKept: { text: "one\ntwo six", at: 0, left: 0, css: "", html: "<div style='white-space:pre-wrap'>one</div>\n<div> <b>two</b> <i style='font-style:normal'>six</i> </div>", wrong: { html: "<div style='white-space:pre-wrap'>  one</div>\n<div><b>two</b> six</div>", rows: ["text"] } },
  // …side by side it is one line, as before
  blocksPrice: { text: "$49", at: 0, left: 0, css: "display:flex", html: "<div>$</div><div>49</div>", wrong: { css: "", rows: ["text"] } },
  // …what is not read says so (`byEye` below): a turned text, and a list item beside a paragraph where their spacings differ
  blocksTurned: { text: "one\ntwo", at: 0, left: 0, css: "transform:rotate(180deg)", html: "<div>one</div><div>two</div>", wrong: { html: "<div>one</div><div>twx</div>", rows: ["text"] } },
  blocksListBoth: { text: "one\ntwo", at: 0, fixed: 300, more: { ...LISTED({ listSpacing: 8, paragraphSpacing: 12 }), list: undefined, runs: [{ text: "one\n", list: "unordered", font: LINE }, { text: "two", font: LINE }] }, left: 0, css: "", html: "<ul style='margin:0;padding:0 0 0 30px'><li style='margin-bottom:8px'>one</li><li>two</li></ul>" },
  // ---- how far down each line is: by the design's line height, empty lines and paragraph spacing, whatever the page makes it with
  linesOwnHeight: { text: "one\ntwo\nsix", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div><div>six</div>", wrong: { html: "<div>one</div><div>two</div><div style='line-height:60px'>six</div>", rows: ["text"] } },
  linesOwnHeightBr: { text: "one\ntwo\nsix", at: 0, left: 0, css: "", html: "one<br>two<br><span>six</span>", wrong: { html: "one<br>two<br><span style='line-height:60px'>six</span>", rows: ["text"] } },
  linesOwnHeightRow: { text: "aaaa bbbb cccc", at: 0, fixed: 90, more: { box: { x: FRAME.x, y: 0, w: 90, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 46, h: 54 } }, left: 0, css: "width:90px", html: "aaaa bbbb cccc", wrong: { html: "aaaa <span style='line-height:50px'>bbbb</span> cccc", rows: ["text"] } },
  // …every line as high as the page's own: that is the line height's row
  linesHigher: { text: "one\ntwo", at: 0, left: 0, css: "line-height:21px", html: "one<br>two", wrong: { css: "line-height:30px", rows: ["line-height"] } },
  // …the paragraph spacing without blocks, and a gap the design has not
  linesSpacing: { text: "one\ntwo", at: 0, more: SPACED(12), left: 0, css: "", html: "one<br><span style='display:inline-block;margin-top:12px'>two</span>", wrong: { html: "one<br>two", rows: ["text"] } },
  linesGap: { text: "one\ntwo", at: 0, left: 0, css: "", html: "one<br>two", wrong: { html: "one<br><span style='display:inline-block;margin-top:12px'>two</span>", rows: ["text"] } },
  // …a design that leaves the height to the font: letters from another font make the page's rows higher by themselves
  linesAuto: { text: "\u{1f389} one\ntwo\n\u65e5\u672c", at: 0, fixed: 300, more: { font: { family: "Arial", size: 16, weightValue: 400, lineHeight: { value: 0, unit: "auto" }, color: "#112233", align: "left" }, renderBox: { x: FRAME.x, y: 0, w: 51, h: 54 } }, left: 0, css: "font:16px Arial;line-height:normal", html: "<div>\u{1f389} one</div><div>two</div><div>\u65e5\u672c</div>", wrong: { html: "<div>\u{1f389} one</div><div>two</div><div style='margin-top:9px'>\u65e5\u672c</div>", rows: ["text"] } },
  // …and the page does not: where Figma has them is not known (`byEye` below)
  linesAutoSet: { text: "one\ntwo", at: 0, fixed: 300, more: { font: { ...LINE, lineHeight: { value: 0, unit: "auto" } } }, left: 0, css: "line-height:30px", html: "one<br>two" },
  // …parts of two sizes, a raised sign that moves no line, lines a clamp leaves out
  linesSizes: { text: "ab 49 cd\nsix", at: 0, more: { font: { ...LINE, size: 10 }, runs: [["ab ", 10, 20], ["49", 20, 30], [" cd\nsix", 10, 20]].map(([text, size, value]) => ({ text, font: { ...LINE, size, lineHeight: { value, unit: "px" } } })), box: { x: FRAME.x, y: 0, w: 60, h: 50 } }, left: 0, css: "font-size:10px", html: "ab <span style='font-size:20px;line-height:30px'>49</span> cd<br>six", wrong: { html: "ab <span style='font-size:20px;line-height:30px'>49</span> cd<br><span style='line-height:40px'>six</span>", rows: ["line-height of 'six'", "text"] } },
  // …small letters only, in a block of a larger font, which makes their lines higher
  linesSmall: { text: "six\nab\ncd ab 49", at: 0, more: { font: { ...LINE, size: 10, lineHeight: { value: 15, unit: "px" } }, runs: [["six\nab\n", 10, 15], ["cd", 16, 24], [" ab ", 10, 15], ["49", 20, 30]].map(([text, size, value]) => ({ text, font: { ...LINE, size, lineHeight: { value, unit: "px" } } })), box: { x: FRAME.x, y: 0, w: 68, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 66, h: 54 } }, left: 0, css: "font-size:10px;line-height:1.5", html: "six<br>ab<br><span style='font-size:16px'>cd</span> ab <span style='font-size:20px'>49</span>", wrong: { css: "font-size:16px;line-height:1.5", html: "<span style='font-size:10px'>six</span><br><span style='font-size:10px'>ab</span><br><span>cd</span><span style='font-size:10px'> ab </span><span style='font-size:20px'>49</span>", rows: ["line-height"] } },
  linesRaised: { text: "m2\nsix", at: 0, more: { runs: [["m", 20], ["2", 10], ["\nsix", 20]].map(([text, size]) => ({ text, font: { ...LINE, size } })), box: { x: FRAME.x, y: 0, w: 36, h: 40 } }, left: 0, css: "", html: "m<sup style='font-size:10px;line-height:0'>2</sup><br>six" },
  linesCut: { text: "aaaa bbbb\ncccc\ndddd", at: 0, fixed: 90, more: { autoResize: "truncate", maxLines: 2, box: { x: FRAME.x, y: 0, w: 90, h: 40 } }, left: 0, css: "width:90px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden", html: "<div>aaaa bbbb</div><div>cccc</div><div>dddd</div>", wrong: { html: "<div>aaaa <span style='line-height:50px'>bbbb</span></div><div>cccc</div><div>dddd</div>", rows: ["text"] } },
  // …where a line the clamp leaves out is laid out over one of the next block
  linesCutOver: { text: "aaaa bbbb cccc\ndddd", at: 0, fixed: 90, more: { autoResize: "truncate", maxLines: 2, box: { x: FRAME.x, y: 0, w: 90, h: 40 } }, left: 0, css: "width:90px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden", html: "<div>aaaa bbbb cccc</div><div><span>dddd</span></div>" },
  // ---- a part of the text in another colour, size or weight than the design gives all of it
  partColour: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { html: "<div>one</div><div style='color:#c00'>two</div>", rows: ["color of 'two'"] } },
  partColourBr: { text: "one\ntwo", at: 0, left: 0, css: "", html: "one<br><span style='color:color(srgb 0.0666667 0.1333333 0.2)'>two</span>", wrong: { html: "one<br><span style='color:#c00'>two</span>", rows: ["color of 'two'"] } },
  partSize: { text: "twelve\nsix", at: 0, left: 0, css: "", html: "<div>twelve</div><div>six</div>", wrong: { html: "<div>twelve</div><div style='font-size:16px'>six</div>", rows: ["font-size of 'six'"] } },
  partWeight: { text: "one\ntwo", at: 0, left: 0, css: "", html: "<div>one</div><div>two</div>", wrong: { html: "<div>one</div><div style='font-weight:700'>two</div>", rows: ["font-weight of 'two'"] } },
  // ---- a gap between two words that something else than white space makes, on a line that is not the widest
  gapFlex: { text: "a b\nabcdefghijkl", at: 0, left: 0, css: "", html: "<div style='display:flex;gap:12px'><span>a</span><span>b</span></div><div>abcdefghijkl</div>", wrong: { html: "<div style='display:flex;gap:60px'><span>a</span> <span>b</span></div><div>abcdefghijkl</div>", rows: ["text"] } },
  gapMargin: { text: "a b c\nabcdefghijkl", at: 0, left: 0, css: "", html: "a<span style='margin-left:10px'>b</span><span style='padding-left:14px'>c</span><br>abcdefghijkl", wrong: { html: "a <span style='margin-left:40px'>b</span> c<br>abcdefghijkl", rows: ["text"] } },
  gapInWord: { text: "$49\nabcdefghijkl", at: 0, left: 0, css: "", html: "$<span>49</span><br>abcdefghijkl", wrong: { html: "$<span style='margin-left:14px'>49</span><br>abcdefghijkl", rows: ["text"] } },
  gapBadge: { text: "a new b\nabcdefghijkl", at: 0, left: 0, css: "", html: "a <span style='padding:2px 3px;background:#eee'>new</span> b<br>abcdefghijkl" },
  // (no word is where a cut-off text's boxes say)
  gapCut: { text: "aaaa bbbb cccc dddd", at: 0, fixed: 120, more: { autoResize: "truncate", box: { x: FRAME.x, y: 0, w: 120, h: 20 } }, left: 0, css: "width:120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis", html: "aaaa bbbb cccc dddd" },
  gapBothWays: { text: "ab \u05d0\u05d1 \u05d2\u05d3 12 cd\nsix", at: 0, fixed: 300, left: 0, css: "", html: "ab \u05d0\u05d1 \u05d2\u05d3 12 cd<br>six", wrong: { html: "ab \u05d0\u05d1 \u05d2\u05d3 <span style='margin-left:12px'>12</span> cd<br>six", rows: ["width 166→180"] } },
  // ---- as measured in Figma: plain spaces before a line break move a centred or right-aligned line, in a hugging and in a fixed box
  liveCentred: { text: "middle line    \nab", ...LIVE(95, 48, 1.37, 74.84, CENTRE), css: `${MID};width:95px`, html: "middle line    \nab", wrong: { html: "middle line\nab", rows: ["text", "x"] } },
  liveRight: { text: "middle line    \nab", ...LIVE(95, 48, 1.68, 92.66, RIGHT), css: `${END};width:95px`, html: "middle line    \nab", wrong: { html: "middle line\nab", rows: ["text", "x", "width"] } },
  liveCentredPadded: { text: "middle line    \nab", ...LIVE(95, 48, 1.37, 74.84, CENTRE), css: `${MID};width:95px`, html: '<span style="padding-right:17.8px">middle line</span>\nab', wrong: { html: '<span style="padding-right:6px">middle line</span>\nab', rows: ["text", "x"] } },
  liveRightPadded: { text: "middle line    \nab", ...LIVE(95, 48, 1.68, 92.66, RIGHT), css: `${END};width:95px`, html: '<span style="padding-right:17.8px">middle line</span>\nab', wrong: { html: '<span style="padding-right:6px">middle line</span>\nab', rows: ["text", "x", "width"] } },
  liveCentredFixed: { text: "abc    \nab", fixed: 300, ...LIVE(300, 48, 128.77, 29.48, CENTRE), css: `${MID};width:300px`, html: "abc    \nab", wrong: { html: "abc\nab", rows: ["text", "x", "width"] } },
  liveRightFixed: { text: "abc    \nab", fixed: 300, ...LIVE(300, 48, 256.95, 42.38, RIGHT), css: `${END};width:300px`, html: "abc    \nab", wrong: { html: "abc\nab", rows: ["text", "x", "width"] } },
  // …a line after the first, and one that wraps
  liveLater: { text: "middle line\nab    \nab", ...LIVE(77, 72, 1.27, 74.84, CENTRE), css: `${MID};width:77px`, html: "middle line\nab    \nab", wrong: { html: "middle line\nab\nab", rows: ["text"] } },
  liveWrapped: { text: "middle line ab    \nab", fixed: 90, ...LIVE(90, 72, 7, 74.84, CENTRE), css: "font:16px/24px Arial;white-space:pre-wrap;text-align:center;width:90px", html: "middle line ab    \nab", wrong: { html: "middle line ab\nab", rows: ["text"] } },
  // …and those at the end of the whole text move nothing: a page that is moved by them is wrong
  liveCentredEnd: { text: "ab\nmiddle line    ", ...LIVE(77, 48, 1.27, 74.84, CENTRE), css: `${MID};width:77px`, html: "ab\nmiddle line", wrong: { css: `${MID};width:95px`, html: "ab\nmiddle line    ", rows: ["lines"] } },
  // ---- an em space or a thin space at the start is in Figma's ink, U+3000 is not: `x` and `width` are the letters'
  liveEm: { text: "\u2003one\u2003", ...LIVE(59, 24, 0, 42.72, HUGGED), css: ARIAL, html: "&#x2003;one&#x2003;", wrong: { html: "one", rows: ["x"] } },
  liveThin: { text: "\u2009one\u2009", ...LIVE(34, 24, 0, 29.92, HUGGED), css: ARIAL, html: "&#x2009;one&#x2009;", wrong: { html: "one", rows: ["x"] } },
  liveIdeographic: { text: "\u3000one\u3000", ...LIVE(59, 24, 16.53, 25.52, HUGGED), css: ARIAL, html: "&#x3000;one&#x3000;", wrong: { html: "one", rows: ["x"] } },
  liveEmPadded: { text: "\u2003one\u2003", ...LIVE(59, 24, 0, 42.72, HUGGED), css: `${ARIAL};padding-left:16px`, html: "one", wrong: { css: `${ARIAL};padding-left:4px`, rows: ["x"] } },
  // (a line without one that starts further out tells the ink's left)
  liveEmLater: { text: "\u2003\u2003ab\nmiddle line", ...LIVE(77, 48, 0, 75.8, HUGGED), css: ARIAL, html: "&#x2003;&#x2003;ab\nmiddle line", wrong: { html: "&#x2003;ab\nmiddle line", rows: ["text"] } },
  liveEmCentred: { text: "\u2003ab\nmiddle line", ...LIVE(77, 48, 0.9, 74.84, CENTRE), css: `${MID};width:77px`, html: "&#x2003;ab\nmiddle line", wrong: { html: '<span style="margin-left:40px">ab</span>\nmiddle line', rows: ["text"] } },
  liveEmCentredGone: { text: "\u2003ab\nmiddle line", ...LIVE(77, 48, 0.9, 74.84, CENTRE), css: `${MID};width:77px`, html: "&#x2003;ab\nmiddle line", wrong: { html: "ab\nmiddle line", rows: ["text"] } },
  // ---- …no-break and wide spaces move a centred or right-aligned row that wraps after them, plain ones do not
  liveWrapNb: { text: `ab cd\u00a0\u00a0\u00a0 ${WIDE}`, fixed: 200, ...LIVE(200, 48, 13.33, 173.26, CENTRE), css: WRAPS("center"), html: `ab cd&nbsp;&nbsp;&nbsp; ${WIDE}`, wrong: { html: `<span style="position:relative;left:30px">ab cd</span>&nbsp;&nbsp;&nbsp; ${WIDE}`, rows: ["lines"] } },
  liveWrapEm: { text: `ab cd\u2003${WIDE}`, fixed: 200, ...LIVE(200, 48, 26.61, 173.26, RIGHT), css: WRAPS("right"), html: `ab cd&#x2003;${WIDE}`, wrong: { html: `<span style="position:relative;left:16px">ab cd</span>&#x2003;${WIDE}`, rows: ["lines"] } },
  liveWrapPlain: { text: `ab cd    ${WIDE}`, fixed: 200, ...LIVE(200, 48, 26.61, 173.26, RIGHT), css: WRAPS("right"), html: `ab cd    ${WIDE}`, wrong: { html: `<span style="position:relative;left:-18px">ab cd</span>    ${WIDE}`, rows: ["lines"] } },
  liveWrapOne: { text: `ab cd ${WIDE}`, fixed: 200, ...LIVE(200, 48, 26.7, 173.1, RIGHT), css: WRAPS("right"), html: `ab cd ${WIDE}` },
  // …those after a plain space there start the next row
  liveNextNb: { text: `${WIDE} \u00a0\u00a0\u00a0\u00a0ab`, fixed: 200, ...LIVE(200, 48, 13.33, 173.26, CENTRE), css: WRAPS("center"), html: `${WIDE} &nbsp;&nbsp;&nbsp;&nbsp;ab`, wrong: { html: `${WIDE} &nbsp;&nbsp;&nbsp;&nbsp;<span style="position:relative;left:-9px">ab</span>`, rows: ["lines"] } },
  liveNextEm: { text: `${WIDE} \u2003\u2003ab`, fixed: 200, ...LIVE(200, 48, 26.61, 173.26, RIGHT), css: WRAPS("right"), html: `${WIDE} &#x2003;&#x2003;ab`, wrong: { html: `<span style="position:relative;left:-32px">${WIDE}</span> &#x2003;&#x2003;ab`, rows: ["lines", "x", "width"] } },
  // …the ink holds all but the last of the em spaces a row ends with
  liveInkEm: { text: `${WIDE.slice(1)}\u2003\u2003 ab`, fixed: 200, ...LIVE(200, 48, 0.05, 177.83), css: WRAPS("left"), html: `${WIDE.slice(1)}&#x2003;&#x2003; ab`, wrong: { css: `${WRAPS("left")};letter-spacing:-1px`, rows: ["width"] } },
  liveInkEmCentred: { text: `${WIDE.slice(1)}\u2003\u2003 ab`, fixed: 200, ...LIVE(200, 48, 3.11, 177.83, CENTRE), css: WRAPS("center"), html: `${WIDE.slice(1)}&#x2003;&#x2003; ab`, wrong: { css: WRAPS("left"), rows: ["lines", "x"] } },
  // …and those that do not fit start the next row, which a browser does not do
  liveCarried: { text: `${WIDE.slice(1)}\u2003\u2003\u2003 ab`, fixed: 200, ...LIVE(200, 48, 0, 161.74), css: WRAPS("left"), html: `${WIDE.slice(1)}<wbr><span style="white-space:pre">&#x2003;&#x2003;&#x2003; ab</span>`, wrong: { html: `${WIDE.slice(1)}&#x2003;&#x2003;&#x2003; ab`, rows: ["lines"] } },
  // …after a Hebrew letter one em space is no place to wrap
  liveHebrew: { text: `\u05d0\u05d1 \u05d0\u05d1\u2003${"\u05e9".repeat(15)}`, fixed: 200, ...LIVE(200, 72, 0, 0, { renderBox: undefined, autoResize: "truncate" }), css: `${WRAPS("left")};direction:rtl`, html: `\u05d0\u05d1 <span style="display:inline-block;width:185px;white-space:pre">\u05d0\u05d1&#x2003;${"\u05e9".repeat(12)}</span><wbr>${"\u05e9".repeat(3)}`, wrong: { html: `\u05d0\u05d1 \u05d0\u05d1&#x2003;${"\u05e9".repeat(15)}`, rows: ["text"] } },
  liveTabRow: { text: `\t${WIDE.slice(2)}\u2003${WIDE}`, fixed: 200, ...LIVE(200, 48, 26.61, 173.26, RIGHT), css: `${WRAPS("right")};tab-size:1`, html: `\t${WIDE.slice(2)}&#x2003;${WIDE}`, wrong: { html: `\t<span style="position:relative;left:16px">${WIDE.slice(2)}</span>&#x2003;${WIDE}`, rows: ["lines"] } },
  // …and plain spaces before a line break that ends the text move their line
  liveLastBreak: { text: "middle line\nab    \n", ...LIVE(77, 72, 1.27, 74.84, CENTRE), css: `${MID};width:77px`, html: "middle line\nab    \n\n", wrong: { html: "middle line\n        ab\n\n", rows: ["text"] } },
  // ---- a line of only spaces is the widest of a box that hugs the text: the letters are compared with the ink
  liveBlank: { text: `ab\n${" ".repeat(10)}\nab`, ...LIVE(44.45, 72, 13.9, 16.6, { ...CENTRE, ...HUGGED }), css: `${MID};width:44.45px`, html: `ab\n${" ".repeat(10)}\nab`, wrong: { css: `${ARIAL};width:44.45px`, rows: ["x"] } },
  liveBlankWide: { text: "ab\n\u3000\u3000\u3000\u3000\nab", ...LIVE(64, 72, 0.6, 16.6, HUGGED), css: ARIAL, html: "ab<br><br>ab", wrong: { css: `${ARIAL};letter-spacing:4px`, rows: ["width"] } },
  // …the ink holds all but the last em space of such a line, so it is not the letters'
  liveBlankEm: { text: "ab\n\u2003\u2003\u2003\u2003\nab", ...LIVE(64, 72, 0, 48, HUGGED), css: ARIAL, html: "ab<br><br>ab", wrong: { css: `${ARIAL};letter-spacing:4px`, rows: ["width"] } },
  liveBlankEmCentred: { text: "ab\n\u2003\u2003\u2003\u2003\nab", ...LIVE(64, 72, 0, 48, { ...CENTRE, ...HUGGED }), css: `${MID};width:64px`, html: "ab<br><br>ab", wrong: { css: `${ARIAL};width:64px`, rows: ["x"] } },
  // ---- not measured in Figma (`byEye` below): how wide it draws another wide space, and none in another font
  liveEn: { text: `ab\u2002\u2002\n${WIDE}`, fixed: 200, ...LIVE(200, 48, 13.33, 173.26, CENTRE), css: MID + ";width:200px", html: `ab&#x2002;&#x2002;\n${WIDE}`, wrong: { html: `ab\n${WIDE}`, rows: ["text"] } },
  // ---- a part of the text that is in the page and that nobody can see
  unseenHeight: { text: "three\none", at: 0, left: 0, css: "", html: "<div>three</div><div>one</div>", wrong: { html: "<div>three</div><div style='height:0;overflow:hidden'>one</div>", rows: ["text"] } },
  unseenSr: { text: "three\none", at: 0, left: 0, css: "", html: "three<br><span>one</span>", wrong: { html: `three<br><span style="${SR}">one</span>`, rows: ["text"] } },
  unseenClipPath: { text: "three\none", at: 0, left: 0, css: "", html: "<div>three</div><div style='clip-path:inset(0)'>one</div>", wrong: { html: "<div>three</div><div style='clip-path:inset(100%)'>one</div>", rows: ["text"] } },
  unseenParent: { text: "three\none", at: 0, left: 0, css: "", html: "<div style='overflow:hidden'>three<br>one</div>", wrong: { html: "<div style='height:20px;overflow:hidden'>three<br>one</div>", rows: ["text"] } },
  unseenHidden: { text: "three\none", at: 0, left: 0, css: "", html: "three<br><span>one</span>", wrong: { html: "three<br><span style='visibility:hidden'>one</span>", rows: ["text"] } },
  unseenInk: { text: "three\none", at: 0, left: 0, css: "", html: "three<br><span>one</span>", wrong: { html: "three<br><span style='color:transparent'>one</span>", rows: ["text"] } },
  unseenFaded: { text: "three\none", at: 0, left: 0, css: "", html: "<div>three</div><div style='opacity:.99'>one</div>", wrong: { html: "<div>three</div><div style='opacity:.4'>one</div>", rows: ["opacity of 'one'"] } },
  unseenFadedBr: { text: "three\none", at: 0, left: 0, css: "", html: "three<br><span>one</span>", wrong: { html: "three<br><span style='opacity:.4'>one</span>", rows: ["opacity of 'one'"] } },
  unseenClosed: { text: "three\none", at: 0, left: 0, css: "", html: "<details open><summary style='list-style:none'>three</summary>one</details>", wrong: { html: "<details><summary style='list-style:none'>three</summary>one</details>", rows: ["text"] } },
  // …a line height below the letters' own height cuts none of them off, and what can be scrolled to is not cut off
  unseenTight: { text: "three\none", at: 0, left: 0, css: "", html: "<div style='overflow:hidden'>three</div><div style='overflow:hidden'>one</div>" },
  unseenScroll: { text: "three\none", at: 0, left: 0, css: "", html: "<div style='height:20px;overflow:auto;scrollbar-width:none'>three<br>one</div>" },
  // …words for a screen reader beside those that show are other words, as before, and nothing more is said of them
  unseenHelper: { text: "three\none", at: 0, left: 0, css: "", html: "<div>three</div><div>one</div>", wrong: { html: `<div>three</div><div>one</div><div style="${SR}">four</div>`, rows: ["text"] } },
  // …a frame around the text that clips its content cuts it off in the design too: only what shows there has to show on the page
  clippedRows: { text: "aaaa bbbb cccc dddd eeee ffff", at: 0, fixed: 120, clip: { w: 120, h: 40 }, more: { box: { x: FRAME.x, y: 0, w: 120, h: 60 }, renderBox: { x: FRAME.x + 1, y: 0, w: 106, h: 54 } }, left: 0, css: "width:120px;max-height:40px;overflow:hidden", html: "aaaa bbbb cccc dddd eeee ffff", wrong: { css: "width:120px;max-height:20px;overflow:hidden", rows: ["text"] } },
  clippedLabel: { text: "aaaa bbbb cccc", at: 0, clip: { w: 100, h: 20 }, left: 0, css: "width:100px;overflow:hidden;white-space:nowrap", html: "aaaa bbbb cccc", wrong: { css: "width:55px;overflow:hidden;white-space:nowrap", rows: ["text"] } },
  clippedCentred: { text: "aaaa bbbb cccc", at: 0, fixed: 168, align: "center", clip: { w: 110, h: 20 }, left: 0, css: "width:168px;text-align:center;clip-path:inset(0 58px 0 0)", html: "aaaa bbbb cccc", wrong: { css: "width:168px;text-align:center;clip-path:inset(0 118px 0 0)", rows: ["text"] } },
  clippedStacked: { text: "aaaa bbbb cccc dddd eeee ffff", at: 10, fixed: 120, clip: { w: 140, h: 50, stacked: true }, more: { box: { w: 120, h: 60 }, renderBox: { x: FRAME.x + 11, y: 0, w: 106, h: 54 } }, left: 10, css: "width:120px;max-height:40px;overflow:hidden", html: "aaaa bbbb cccc dddd eeee ffff", wrong: { css: "width:120px;max-height:20px;overflow:hidden", rows: ["text"] } },
  // …one that the text does not run past cuts nothing
  clippedNone: { text: "three\none", at: 0, clip: { w: 60, h: 40 }, left: 0, css: "", html: "three<br>one", wrong: { css: "height:20px;overflow:hidden", rows: ["text"] } },
  // …a part whose colour is see-through in the design, made with an opacity
  fadedRun: { text: "one two", at: 0, left: 0, css: "", more: { runs: [{ text: "one ", font: LINE }, { text: "two", font: { ...LINE, color: "#11223399" } }] }, html: "one <span style='opacity:.6'>two</span>", wrong: { html: "one <span style='opacity:.2'>two</span>", rows: ["opacity of 'two'"] } },
  // ---- a row between the first and the last that is one word wider than its box: it starts at the box's edge, and is not off
  wideWord: { text: "ab cdefghijkl mnopq rs", at: 0, fixed: 84, align: "center", more: { box: { x: FRAME.x, y: 0, w: 84, h: 80 }, renderBox: { x: FRAME.x + 1, y: 0, w: 118, h: 74 } }, left: 0, css: "width:84px;text-align:center", html: "ab cdefghijkl mnopq rs", wrong: { html: "ab cdefghijkl <span style='padding-left:20px'>mnopq</span> rs", rows: ["lines"] } },
  // ---- the wide spaces after the next row's first word go with it, so it does not fit in the first row
  liveEmAfterNext: { text: " sun moon\u2003\u2003ab cd", fixed: 100, ...LIVE(100, 72, 11.3, 87.6, RIGHT), css: `${WRAPS("right")};width:100px`, html: "sun moon&#x2003;&#x2003;ab cd", wrong: { html: "sun moon ab cd", rows: ["text", "width", "x"] } },
  // ---- list items are apart by the list spacing, whatever the paragraph spacing is, and all start as far in
  liveList: { text: "alpha\nbeta\ngamma", ...LIVE(78, 80, 10.05, 66.64, { ...HUGGED, font: { paragraphSpacing: 16, listSpacing: 4 }, list: "unordered", indent: 1 }), css: ARIAL, html: ITEMS(4), wrong: { html: ITEMS(16), rows: ["text"] } },
  liveListIn: { text: "alpha\nbeta\ngamma", ...LIVE(78, 80, 10.05, 66.64, { ...HUGGED, font: { paragraphSpacing: 16, listSpacing: 4 }, list: "unordered", indent: 1 }), css: `${ARIAL};width:78px`, html: ITEMS(4), wrong: { html: ITEMS(4, "margin-left:-12px"), rows: ["lines"] } },
  // (items of two levels: how far in the second starts is not known)
  liveListLevels: { text: "alpha\nbeta", ...LIVE(300, 48, 10.05, 66.64, { font: {}, runs: [{ text: "alpha\n", list: "unordered", indent: 1, font: {} }, { text: "beta", list: "unordered", indent: 2, font: {} }] }), fixed: 300, css: ARIAL, html: '<ul style="margin:0;padding:0 0 0 24px"><li>alpha</li><ul style="margin:0;padding:0 0 0 24px"><li>beta</li></ul></ul>' },
  // (longer than the 20,000 characters it once stopped at)
  longText: { text: `  sun\n${"ab ".repeat(7000)}ab`, at: 0, fixed: 300, more: { autoResize: "truncate", maxLines: 2, box: { x: FRAME.x, y: 0, w: 300, h: 40 }, renderBox: { x: FRAME.x + 1, y: 0, w: 274, h: 34 } }, left: 0, css: "white-space:pre-wrap;width:300px;height:40px;overflow:hidden", html: `  sun\n${"ab ".repeat(7000)}ab`, wrong: { html: `sun\n${"ab ".repeat(7000)}ab`, rows: ["text"] } },
} satisfies Record<string, Case>);
const names = Object.keys(CASES), idOf = (name: string): string => `80:${names.indexOf(name) + 2}`;
const H = 60;

// ---- the design
const solid = (color: string): Record<string, unknown> => ({ type: "solid", color });
const node = (name: string, c: Case): Record<string, unknown> => {
  const { indent, ...more } = c.more ?? {};
  const lines = c.text.split("\n"), widest = Math.max(...lines.map((l) => l.replace(/ +$/, "").length)) * CH;
  // where the letters of each line are in its box: a centred or right-aligned line is moved by the spaces before it, and by the no-break ones after it
  const letters = lines.filter((l) => l.trim()).map((l) => { const room = (c.fixed ?? widest) - l.replace(/ +$/, "").length * CH, left = c.align === "right" ? room : c.align === "center" ? room / 2 : 0; return [left + (l.length - l.trimStart().length) * CH, left + l.trimEnd().length * CH] as const; });
  const inkLeft = Math.min(...letters.map(([l]) => l)) + 1, inkRight = Math.max(...letters.map(([, r]) => r)) - 1;
  return { type: "TEXT", id: idOf(name), name, text: c.text, font: { family: FAMILY, size: 20, weight: "Regular", weightValue: 400, letterSpacing: { value: 0, unit: "px" }, lineHeight: { value: 20, unit: "px" }, color: "#112233", align: c.align ?? "left", ...(typeof indent === "number" ? { paragraphIndent: indent } : {}), ...(name === "underlined" ? { decoration: "underline" } : {}) }, fills: [solid("#112233")],
    autoResize: c.fixed === undefined ? "width_and_height" : "height", box: { x: FRAME.x + c.at, y: FRAME.y + names.indexOf(name) * H, w: c.fixed ?? widest, h: lines.length * 20 },
    renderBox: { x: FRAME.x + c.at + inkLeft, y: FRAME.y, w: inkRight - inkLeft, h: 14 }, ...more };
};
/** …in the frame that clips it, when it is in one */
const clipping = (name: string, c: Case): Record<string, unknown> => {
  const text = node(name, c), box = isJsonObject(text.box) ? text.box : {};
  return c.clip ? { type: "FRAME", id: idOf(name).replace("80:", "81:"), name: `${name} clip`, clip: true, ...(c.clip.stacked ? { layout: { display: "flex", flexDirection: "column", padding: [10, 10, 10, 10] } } : {}), box: { x: FRAME.x, y: box.y ?? 0, w: c.clip.w, h: c.clip.h }, children: [text] } : text;
};
const pageDir = path.join(tmp, "design", "export", "pages", "Marsh"), verifyDir = path.join(tmp, "design", "verify");
for (const d of [pageDir, verifyDir]) fs.mkdirSync(d, { recursive: true });
const screen = path.join(pageDir, "Marsh_Log__80_1.json");
fs.writeFileSync(screen, JSON.stringify({ exportedAt: "2026-12-26T00:00:00Z", screen: "Marsh Log", page: "Marsh", pageId: "9:0", nodeId: "80:1", sourceFile: "Marsh", nodes: [
  { type: "FRAME", name: "Marsh Log", id: "80:1", box: { ...FRAME, w: 600, h: names.length * H }, fills: [solid("#ffffff")], children: names.map((n) => clipping(n, CASES[n] as Case)) }] }));

// ---- the page
type Glyphs = Record<string, readonly [number, number, number]>;
/** the characters beside ASCII, as wide as a letter, and the wide spaces */
const REED: Glyphs = { ...Object.fromEntries(Array.from("\u05d0\u05d1\u05d2\u05d3", (ch) => [ch, [600, 50, 550]])), "\u00a0": [600, 0, 0], "\u2003": [1000, 0, 0], "\u2009": [200, 0, 0], "\u3000": [1000, 0, 0], "\u2026": [1000, 50, 950] };
/** Arial's own widths and ink, of the characters the texts measured in Figma have: not every machine has Arial, or one as wide */
const ARIAL_GLYPHS: Glyphs = {
  a: [556, 36, 514], b: [556, 65, 515], c: [500, 39, 491], d: [556, 34, 484], e: [556, 37, 515], f: [278, 9, 313], g: [556, 32, 489], h: [556, 66, 488], i: [222, 66, 154], l: [222, 64, 152], m: [833, 66, 769],
  n: [556, 66, 487], o: [556, 33, 519], p: [556, 66, 516], r: [333, 65, 347], s: [500, 31, 461], t: [278, 18, 271], u: [556, 64, 484], w: [722, 3, 714], "\u05d0": [563, 51, 536], "\u05d1": [542, 24, 520], "\u05e9": [694, 49, 646],
  " ": [278, 0, 0], "\u00a0": [278, 0, 0], "\u2002": [500, 0, 0], "\u2003": [1000, 0, 0], "\u2009": [200, 0, 0], "\u3000": [1000, 0, 0],
};
/** …and of the signs Arial has not, in a face with higher rows, as the font a browser takes them from has */
const TALL_GLYPHS: Glyphs = { "\u{1f389}": [1250, 0, 1250], "\u65e5": [1000, 100, 900], "\u672c": [1000, 100, 900] };
const FONTS = new Map([["/reed.ttf", boxFont(FAMILY, REED)], ["/arial.ttf", boxFont("Arial", ARIAL_GLYPHS)], ["/tall.ttf", boxFont("Tall", TALL_GLYPHS)]]);
const page = (wrong: boolean): string => `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:"${FAMILY}";src:url(/reed.ttf)}
@font-face{font-family:Arial;src:url(/arial.ttf);ascent-override:90.5%;descent-override:21.2%;line-gap-override:3.3%}
@font-face{font-family:Arial;src:url(/tall.ttf);unicode-range:U+1F389,U+65E5,U+672C;ascent-override:120%;descent-override:40%}
body{margin:0}.live{text-rendering:geometricPrecision}.t{position:absolute;margin:0;font:400 20px/20px "${FAMILY}";color:#123}.t b{font-weight:inherit}</style>
<div data-dt-node="80:1" style="position:relative;width:600px;height:${names.length * H}px;background:#fff">${Object.entries(CASES).map(([name, c]) => {
  const b = wrong ? { ...c, ...c.wrong } : c;
  const id = `data-dt-node="${idOf(name)}"`, field = b.html.includes("<input "); // (a placeholder's layer is the field)
  return `<div class="t${name.startsWith("live") ? " live" : ""}"${field ? "" : ` ${id}`} style="left:${b.left}px;top:${names.indexOf(name) * H}px;${b.css}">${field ? b.html.replace("<input ", `<input ${id} `) : b.html}</div>`;
}).join("")}</div>`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url ?? "/", "http://x");
  const font = FONTS.get(u.pathname);
  if (font) { res.writeHead(200, { "content-type": "font/ttf" }); res.end(font); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page(u.searchParams.get("v") === "wrong"));
});
await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const port = (server.address() as AddressInfo).port;
const finish = (): void => { server.closeAllConnections(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); };

console.log("preformatted text that starts or ends with spaces — the built bundles in a real chromium:");
const ex = runSync(process.execPath, [VS, "--expect", screen, "--out", verifyDir], { cwd: tmp });
if (ex.status !== 0) console.log(ex.stderr);
const expected = path.join(verifyDir, "Marsh_Log__80_1.expected.json");
const list = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter(isJsonObject) : []);
/** the wrong pages with other words than the design, or none between two: their place and width are not measured */
const OTHER_WORDS = ["tailNarrow", "zeroWidth", "partOut", "blocks", "blocksReversed", "blocksPlaced", "blocksNested", "blocksMissing", "blocksWord", "blocksListRow", "blocksPrice", "blocksTurned", "unseenHelper"];
// (81: the frames that clip a text, which have no element here)
interface Judged { byEye: string[]; rows: Map<string, string[]>; unread: string[]; textBox: Map<string, unknown> }
/** (Linux has these letters some hundredths of a pixel off the font's widths) */
const tenth = (v: unknown): string => String(typeof v === "number" ? Math.round(v * 10) / 10 : v);
const judge = async (v: string): Promise<Judged | number> => {
  const dir = path.join(verifyDir, v), exp = path.join(dir, path.basename(expected));
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(expected, exp);
  const run = await runNode(tmp, PROBE, ["--expected", exp, "--url", `http://127.0.0.1:${port}/?v=${v}`, "--out", dir + path.sep, "--project", ROOT, "--behaviour", "off"], 0, { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" });
  if (run.status !== 0) { console.log(run.stderr); return run.status ?? 1; }
  runSync(process.execPath, [VS, "--compare", exp, exp.replace(".expected.", ".measured."), "--out", dir], { cwd: tmp });
  const r = readJsonOrNull(exp.replace(".expected.", ".report."), isJsonObject), m = readJsonOrNull(exp.replace(".expected.", ".measured."), isJsonObject);
  const rows = new Map<string, string[]>();
  for (const d of list(r?.deltas)) {
    // (`nbsp`: only the kind of a space; `lines`: where one of its lines starts)
    const field = d.field === "text (invisible character)" ? "nbsp" : d.field === "line starts" ? "lines" : String(d.field).replace(/ \(.*/, ""), id = String(d.nodeId);
    if ((id === idOf("stroked") && field.startsWith("border"))) continue;
    rows.set(id, [...(rows.get(id) ?? []), !names[Number(id.slice(3)) - 2]?.startsWith("live") && (field === "x" || field === "width") ? `${field} ${tenth(d.expected)}→${tenth(d.actual)}` : field]);
  }
  return { byEye: list(r?.unverifiable).map((n) => `${String(n.nodeId)} ${String(n.field)}`), rows, unread: r === null ? ["no report"] : [...list(r.notMeasured), ...list(r.fieldsNotMeasured).filter((n) => !String(n.field).startsWith("border"))].filter((n) => !OTHER_WORDS.map(idOf).includes(String(n.nodeId)) && !String(n.nodeId).startsWith("81:")).map((n) => `${String(n.nodeId)} ${String(n.field ?? "")}`),
    textBox: new Map(list(m?.nodes).map((n) => [String(n.nodeId), isJsonObject(n.styles) ? n.styles.textBox : undefined])) };
};
const [right, wrong] = await Promise.all([judge("right"), judge("wrong")]);
if (right === 3) {
  if (process.env.CI !== "true") { console.log("SKIPPED (the renderer is unavailable: verify-probe exited 3)"); finish(); process.exit(0); }
  check("the renderer is available in CI", false);
}
check("both pages were measured and compared, every field read", typeof right !== "number" && typeof wrong !== "number" && right.unread.length + wrong.unread.length === 0);
if (typeof right !== "number" && typeof wrong !== "number") {
  if (right.unread.length + wrong.unread.length) console.log([...right.unread, ...wrong.unread].join(", "));
  for (const [name, field] of [["blocksTurned", "text (line breaks)"], ["blocksListBoth", "text (room between lines)"], ["blocksList", "width (text ink)"], ["linesAutoSet", "text (line height)"],
    ["liveEn", "line starts"], ["tailNoRoom", "line breaks"], ["liveEmAfterNext", "line breaks"], ["firstLineWide", "line starts"]] as const)
    check(`${name}: ${field} is listed to check by eye`, right.byEye.includes(`${idOf(name)} ${field}`));
  check("…and where the page lost those spaces it has a row", ["liveEn", "firstLineWide"].every((n) => !wrong.byEye.includes(`${idOf(n)} line starts`)));
  check(`nothing that was measured in Figma is left to check by eye (got ${right.byEye.filter((x) => names.some((n) => /^live(?!En$|EmAfterNext$|List)/.test(n) && x.startsWith(`${idOf(n)} `))).join(", ")})`, !right.byEye.some((x) => names.some((n) => /^live(?!En$|EmAfterNext$|List)/.test(n) && x.startsWith(`${idOf(n)} `))));
  check("no other text in blocks is left to check by eye", right.byEye.filter((x) => names.some((n) => /^blocks(?!Turned|List)/.test(n) && x.startsWith(`${idOf(n)} `))).length === 0);
  for (const [name, c] of Object.entries(CASES)) {
    const ok = right.rows.get(idOf(name)) ?? [], bad = wrong.rows.get(idOf(name)) ?? [];
    check(`${name}: built right, no row (got ${ok.join(", ") || "none"}; ${JSON.stringify(right.textBox.get(idOf(name)))})`, ok.length === 0);
    if (c.wrong) check(`${name}: built wrong, ${c.wrong.rows.join(" and ")} (got ${bad.join(", ") || "none"})`, JSON.stringify([...bad].sort()) === JSON.stringify([...c.wrong.rows].sort()));
  }
}
finish();
report();

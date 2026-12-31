// The pages a user checks with `capture-page --verify`, each written as the capture made it: a right one passes, and one that
// is wrong in the way a rule was loosened for still does not.
//   - #515 a text with styled words is measured whole, and its parts are compared by style; #529 a paragraph whose words say
//     "placeholder"; #520 a --root screen of a page without a background; #324 what shows only once it is scrolled to;
//     #539 text beside a block, an icon or a box, and a list's markers;
//   - a picture, an <svg> and an inline element with a box of its own; words in the page that do not show;
//   - #298 shadows and gradients, compared by value: right ones, wrong ones, and those a page or a file was given since;
//   - what the check cannot compare (a tiled gradient, a gradient, a transform, a picture's pixels) is named beside the verdict.
// The export is made from the spec, as Figma states one: ids in order, a placed layer's box in page space. The ink Figma gives
// a text is stated only where a case needs it (read live, Arial).
// Locally the browser half prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-verify-pages.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import type { IrNode } from "../bridge/src/doc-types.ts";
import { nodeKind, type TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { notCompared } from "../design-to-code/capture-verify.ts";
import { BEHAVIOUR_OFF_ENV } from "../design-to-code/verify-probe.ts";
import { runAsync, type ProcResult } from "../design-to-code/proc.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const CI = !!process.env.CI;
// (what the page does and its accessibility are other suites': each check here takes a third of the time without)
process.env[BEHAVIOUR_OFF_ENV] = "1";
const project = fs.mkdtempSync(path.join(os.tmpdir(), "dt-pages-"));
fs.writeFileSync(path.join(project, "package.json"), "{}\n");
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(project, "node_modules"), process.platform === "win32" ? "junction" : "dir");
const capturePage = async (args: string[]): Promise<ProcResult> =>
  await runAsync(process.execPath, ["--no-install", "--no-env-file", path.join(ROOT, "claude-plugin", "scripts", "capture-page.js"), ...args], { cwd: project, timeoutMs: 400_000 }).done;

const CSS = "body{margin:0;background:#ffffff;font:16px/24px Arial;color:#111827}main{padding:24px;width:600px}p{margin:0 0 12px}a{color:#1d4ed8}";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC";
const ICON = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 8l4 4 8-8" fill="none" stroke="#059669" stroke-width="2"/></svg>';
const REVEAL = `const o=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting)e.target.classList.add('on')}));document.querySelectorAll('.r').forEach(e=>o.observe(e))`;
const SWAP = `const s=document.getElementById('slot');new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting)s.innerHTML='<p>Loaded now</p>'})).observe(s)`;
const LONG = "A paragraph that goes on for long enough to be cut off by the page on its one line, with an ellipsis at the end of what shows.";
const FLOATED = "Words that go on over several lines, beside a float at first and then <b>below it</b>, where they have the whole width again.";
/** what a page masks by CSS, and how: its words may reach no file */
const SECRET = "Quokka Zanzibar", MASK = "-webkit-text-security:disc", DOTS = "\u2022".repeat(SECRET.length), HEB = "\u05de\u05d9\u05dc\u05d9\u05dd";
/** the width of the ink Figma gave these (read live; Arial, 16 px), by how they start */
const INK: Record<string, number> = { [LONG.slice(0, 20)]: 194, "Emoji": 143.75, "Run bun install": 155.19,
  // (the page's own widths, less a px or two of side bearings: several lines)
  "Words set far apart": 571, "An indented line": 591, "Some words before it": 181.5, "First letters are": 200.5, "Lines that start": 165, "etters this big": 142, "Zoomed words": 278.5, "New plan": 65.5, "Name\nset in": 63.5, "Columned words": 119, "one of the two": 129.5, "Marked words": 145.5, "Words that a marker": 144.77, "One line\n": 131.5, "Covered words": 182, [`${DOTS} and`]: 174.5,
  // (wrapped by a float: the widest line, less its side bearings)
  "Words that go on over": 215, "then below it": 293, "$12 /month": 111,
  "Then run install": 297,
  // (in boxes wider than their words)
  "Long words that": 183, "In a row": 58.5, "Cell\nlines": 31.5, "Other": 38.5, "More": 36, "Topmost": 64.5, "Newest": 51.5, "Terms": 118.5 };
interface Case { body: string; css?: string; root?: string; script?: string; head?: string }
const cases: Record<string, Case> = {
  styled: { body: `<p>49 <span style="color:#6b7280;font-size:14px">per month</span></p><p><b>Bold</b> starts this one</p><p>This one ends <b>bold</b></p><p><i>All</i> <b>styled</b></p><p>Outer <span>inner <b>deep <i>deeper</i></b></span></p><p><u>Partly</u> underlined <s>struck</s></p><p style="text-transform:uppercase">Upper <b>and bold</b></p><p style="font-weight:600">Semi bold</p><p>Run <code style="font:14px/20px 'Courier New'">bun install</code> first</p><p style="line-height:1.5"><small>Small first</small> then normal</p>` },
  links: { body: `<nav style="display:flex;gap:16px"><a href="#a">Home</a><a href="#b">About us</a></nav><p>Read <a href="#d">the full guide</a> before you start, or <a href="#e">ask us</a></p><h2>Heading <em>two</em></h2>` },
  words: { body: `<h2>Placeholder</h2><p>Placeholder copy</p><p>Set a <b>placeholder</b> here</p><button style="border:0;background:#eeeeee;font:14px/20px Arial">Clear placeholder</button>` },
  lists: { body: `<ul><li>First item</li><li>Second <b>bold</b> item</li><li>Fruit<ul><li>Apple</li></ul></li></ul><ol><li>One</li><li>Two</li></ol>` },
  bullets: { body: `<ul style="margin:0;padding-left:24px;width:200px">${["A short line", "With <b>bold</b> in it", "Another of them", "And one more", "The last but one", "This is the last"].map((t) => `<li>${t}</li>`).join("")}</ul>` },
  cloned: { css: "p{font:16px/20px Arial;width:160px}mark{padding:0 6px;-webkit-box-decoration-break:clone;box-decoration-break:clone}", body: `<p><mark>Words that a marker goes over, line by line</mark></p>` },
  divided: { body: `<div>Words beside a block<div style="background:#f3f4f6;padding:8px">The block</div>and <b>words</b> after it</div><p>${ICON} Icon in the line</p><p>Words with <span style="display:inline-block;background:#fee2e2;padding:0 6px">a badge</span> inside</p><button style="padding:8px 16px;background:#e5e7eb;border:0;font:14px/20px Arial">Save <b>all</b></button>` },
  images: { body: `<img src="${PNG}" width="120" height="120" alt=""><p>Below a picture</p>${ICON}<a href="#" style="background:#111827;color:#ffffff;padding:4px 8px"><img src="${PNG}" width="16" height="16" alt=""> Boxed link</a><div style="box-shadow:0 4px 12px rgba(0,0,0,.3);background:#ffffff">Shadowed</div><div style="transform:rotate(3deg);background:#fee2e2;width:100px">Turned</div>` },
  hidden: { css: ".sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}", body: `<p>Read more<span class="sr"> about the plan</span></p><p>Shown <span style="display:none">not shown</span> words</p>` },
  "root-nobg": { root: "main", css: "body{background:none}", body: "<h1>Root</h1><p>One line.</p>" },
  "root-dark": { root: "main", css: "body{background:none;color:#ffffff}", head: '<meta name="color-scheme" content="dark">', body: "<h1>Root</h1>" },
  "root-tint": { root: "#card", css: "body{background:none}main{background:rgba(0,0,0,.1)}", body: `<div id="card"><p>On a tint</p></div>` },
  htmlbg: { css: "html{background:#fef3c7}body{background:none}", body: "<p>On html</p>" },
  bothbg: { css: "html{background:#fef3c7}body{background:#dbeafe;margin:20px}", body: "<p>On both</p>" },
  nobg: { css: "body{background:none}", body: "<p>No background</p>" },
  dark: { css: ":root{color-scheme:dark}body{background:none;color:#ffffff}", body: "<p>Dark page</p>" },
  boxes: { body: `<div style="background:#dbeafe;border:2px solid #1d4ed8;border-radius:8px;padding:8px">A box</div><div>Plain words</div><img src="${PNG}" width="40" height="40" alt="">${ICON}<p>All <span>in one</span> style</p><button style="padding:8px;background:#e5e7eb;border:0;font:14px/20px Arial">Save <span>all</span> now</button><p>Wide <span style="letter-spacing:3px;text-transform:uppercase">label</span> here</p>` },
  // #540: a paragraph a float divides, a first letter that floats, one on a box of its own (in a font the browser lacks: the one drawn counts)
  floats: { css: ".cap,.box{font-family:'Missing Sans',Arial}.cap::first-letter{float:left;font-size:58px;line-height:48px;margin-right:6px;color:#b91c1c}.box::first-letter{float:left;font-size:40px;line-height:44px;padding:0 8px;margin-right:8px;background:#111827;color:#ffffff}li{list-style:none}",
    body: `<div style="width:300px"><div style="float:right;width:61px;height:30px;background:#c7d2fe"></div><p>${FLOATED}</p></div><p class="box">Boxed letters are drawn on a background of their own.</p><ul><li class="cap">W</li></ul>` },
  // what Figma draws in another width than the browser: a text it cuts off, an emoji
  cut: { body: `<p style="width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${LONG}</p><p>Emoji \u{1f600} in words \u{1f389}</p>` },
  padded: { body: `<p>Run <code style="background:#f3f4f6;padding:2px 4px;font:14px/20px 'Courier New'">bun install</code> first</p>` },
  table: { css: "table{border-collapse:collapse}tr{border-bottom:1px solid #d1d5db}thead tr{border-bottom:2px solid #111827}td,th{padding:8px;text-align:left}", body: `<table><thead><tr><th>Name</th><th>Total</th></tr></thead><tbody><tr><td rowspan="2">Ada</td><td>12</td></tr><tr><td>13</td></tr><tr><td>Bob <b>Jr</b></td><td>1,204</td></tr></tbody></table>` },
  bodyborder: { css: "body{border-top:4px solid #2563eb}", body: "<p>Under a line</p>" },
  effects: { body: `<p style="text-shadow:1px 1px 2px #888888">Shadowed <b>words</b></p><div style="clip-path:inset(0 10px 0 0);background:#dbeafe">Clipped</div><div style="mix-blend-mode:multiply;background:#fee2e2">Blended</div><img src="${PNG}" width="40" height="40" style="border-radius:8px" alt=""><div style="height:20px"></div><div style="height:20px;background:#eeeeee"></div>` },
  heights: { body: `<p>From <b style="font-size:32px">$49</b> per month</p><p style="line-height:normal">Now <b style="font-size:32px">$59</b></p><h1><span style="font-size:14px">NEW</span> Title</h1><p><sup>1</sup> A note</p><p>Then <span style="line-height:40px">higher</span></p><div><span style="font-size:36px;font-weight:700">$12</span> <span>/month</span></div><div><b>Bold</b> <span>not bold</span></div>` },
  masked: { body: `<p>One line<br><b style="${MASK};padding:0 6px;opacity:.5">${SECRET}</b> after</p><div style="columns:2;width:400px">Covered words that go on over more lines than one of the two has room for <i style="${MASK};padding:0 4px">${SECRET}</i> and on into the next one</div><p dir="rtl">\u05de\u05d9\u05dc\u05d9\u05dd <b style="${MASK};padding:0 4px">${SECRET}</b> \u05de\u05d9\u05dc\u05d9\u05dd</p><p>Card <span style="${MASK}">${SECRET}</span> of <b>yours</b></p><p>Bold <b style="${MASK};color:#1d4ed8">${SECRET}</b></p><div>Beside <span style="${MASK}">${SECRET}</span><div style="background:#f3f4f6;padding:8px">The block</div><i style="${MASK}">${SECRET}</i> after it</div><button style="padding:8px 16px;background:#e5e7eb;border:0;font:14px/20px Arial">Show <span style="${MASK}">${SECRET}</span></button><ul style="${MASK}"><li>${SECRET}</li></ul>` },
  // (the button is as wide as its word: the ink Figma gives a centred one is not in this export)
  // what the browser draws itself: no border or corners of theirs in the style it computes
  controls: { css: ".c>*{display:block;margin:0 0 12px;width:240px;font:16px/20px Arial}", body: `<div class="c"><input value="Ada"><input placeholder="A hint"><input style="background:#fef3c7" value="Shaded"><textarea rows="2">Two lines</textarea><select><option>First choice</option></select><select size="2"><option>One</option><option>Two</option></select><button style="width:auto">Save</button><meter value=".4"></meter><progress value=".6"></progress><input type="checkbox" style="width:auto"></div>` },
  borders: { body: `<div style="border:2px dashed #1d4ed8;padding:8px">Dashed</div><div style="border:2px solid #1d4ed8;border-left-color:#b91c1c;padding:8px">Two colours</div><fieldset style="border:1px solid #6b7280"><legend>Legend</legend>Inside</fieldset><input style="width:120px;font:16px/20px Arial" value="A value that is much longer than its field">` },
  // the room between words, a first line's indent, a first letter and line by their rules, sizes under zoom and scale
  spacing: { css: "code{font:14px/20px 'Courier New';background:#f3f4f6;padding:2px 6px}", body: `<p>Run <code>bun install</code> first</p><p style="word-spacing:8px">Words set far apart, over more lines than the one that this box has room for at its width of six hundred</p><p>Shown <span style="visibility:hidden">not shown</span> words</p><p style="text-indent:40px">An indented line and what follows it, over more lines than the one that this box has room for at its width</p><p style="padding-left:24px;text-indent:-24px">A hanging line and what follows it, over more lines than the one that this box has room for at its width</p><p style="width:200px">Some words before it, <mark style="padding:0 6px">highlighted parts</mark> that go on</p>` },
  rules: { css: ".fl::first-letter{font-size:32px;color:#b91c1c;font-weight:700}.fn::first-line{color:#1d4ed8;font-weight:700}.il::first-letter{initial-letter:3;margin-right:6px}", body: `<p class="fl">First letters are bigger here</p><p class="fn" style="width:200px">Lines that start a paragraph are blue and bold until they end</p><p class="fn">One line</p><p class="il" style="width:200px">Letters this big stand beside three lines of the text they are the first letter of</p><div>Plain<h2>A much longer bold heading below it</h2></div><div><span>Plainer</span><h2>A much longer bold heading below it</h2></div>` },
  zoomed: { body: `<div style="zoom:1.5"><p style="letter-spacing:1px;width:200px">Zoomed words over more than one line of it</p><div style="border:2px solid #1d4ed8;padding:6px 10px;border-radius:6px">In a box</div><p style="zoom:.8">Smaller <b>again</b></p></div><div style="scale:1.25;transform-origin:0 0;width:200px"><p>Scaled words</p></div>` },
  // what inline elements draw behind their words: a box for each line they are on
  chips: { css: "code{font:14px/20px 'Courier New';background:#f3f4f6;padding:2px 6px;border-radius:4px}kbd{border:1px solid #6b7280;border-bottom-width:3px;border-radius:4px;padding:0 4px;font:14px/20px 'Courier New'}mark{background:#fde68a;color:inherit;padding:0 3px;border-radius:5px}",
    body: `<p>Then <code>bun start</code> and <kbd>Esc</kbd></p><p style="width:200px">Long words <mark>that a marker went over, on more lines than one of</mark> these</p><div>Beside <mark>marked</mark><div style="background:#f3f4f6;padding:8px">The block</div></div><div style="display:flex;gap:8px"><p style="flex:1">In a <mark>row</mark></p><span>End</span></div><p>Faded <span style="background:linear-gradient(#dbeafe,#ffffff)">not one colour</span></p>` },
  // words that run the other way, the ends of a centred line, lines after a break, see-through words, columns
  ends: { css: ".k{background:#dbeafe;padding:2px 8px}", body: `<p>The word <b>\u05de\u05d9\u05dc\u05d9\u05dd</b> means <i style="padding:0 6px">\u05de\u05d9\u05dc\u05d9\u05dd</i> words</p><p dir="rtl"><span>\u05de\u05d9\u05dc\u05d9\u05dd</span></p><div style="display:flex"><span>\u05de\u05d9\u05dc\u05d9\u05dd</span></div><p style="text-align:center"><span class="k">New plan</span></p><p>Name<br><span style="margin-left:20px">set in</span><br><b class="k">padded</b></p><p>Words <span style="opacity:.5">half seen</span> here</p><div style="columns:2;column-gap:20px;width:300px">Columned words that go on over more lines than one of the two has room for, and on into the next one</div><p style="width:160px"><mark style="padding:0 6px;-webkit-box-decoration-break:clone;box-decoration-break:clone;color:inherit">Marked words on each line, all of them</mark></p>` },
  // what a character that does not show, a frame's padding or a letter's spacing says of a line's ends; one see-through element round all of a text
  sides: { css: "p{margin:0 0 8px}.k{background:#dbeafe;padding:2px 8px}", body: `<p style="width:200px">Some words before it, <mark style="padding:0 6px">highlighted parts</mark> that go on after it</p><div style="display:flex;flex-direction:column;width:240px;text-align:right"><b>Topmost</b><p><span class="k">Newest</span></p></div>` +
    `<p><span style="opacity:.6">All of it is faded</span></p><p><span style="visibility:hidden">Not</span> shown at first</p><p style="width:120px;hyphens:manual">Some extra&shy;ordinary words</p><p style="text-align:center"><a href="#a" style="padding:0 12px">Terms</a><a href="#b" style="padding:0 12px">Privacy</a></p>` },
  // text that just fills its box, its row or its cell: in a frame of its item's size
  tight: { css: "p{margin:0}.t{width:min-content}.r{display:flex;flex-wrap:wrap;gap:8px;width:max-content}", body: `<div class="t" style="display:flex;flex-direction:column;gap:8px"><p>Paragraphs so incomprehensible that go on</p><p style="text-align:center">Centred so incomprehensible that go on</p></div><div class="r"><span>First one</span><span>Second one</span><b>Last one</b></div><div style="display:grid;grid-template-columns:repeat(2,max-content);gap:8px;width:max-content"><span>Cell<br>lines</span><span>Wider cell</span><span>Other</span><span>More</span></div><div class="t" style="display:flex;gap:8px;text-align:right">${ICON}Anonymous words</div>` },
  // words all in inline elements, one of them styled as the text itself is; items their row or column does not align like the others
  labels: { body: `<p><b>Total</b> <span style="margin-left:8px">$20</span></p><p><a href="#a">Home</a><span style="margin:0 8px">/</span><a href="#b">Docs</a></p><p><s style="color:#6b7280">$30</s> <span style="padding-left:6px">$20</span></p>` },
  aligned: { css: ".a{display:flex;gap:8px}.a>*{margin:0}.w{padding:4px 8px;background:#dbeafe}", body: `<div class="a" style="flex-direction:column;align-items:flex-start"><span>First of them</span><span style="align-self:center">Centred one</span><p class="w" style="align-self:flex-end">In a box</p></div><div class="a" style="height:80px;align-items:flex-start"><span>First</span><span style="align-self:center">Middle one</span><p class="w" style="align-self:flex-end">Low one</p></div>` },
  // rows of texts that hug: Figma rounds each up to a whole px, which adds up along the row
  nav: { css: "nav{display:flex;gap:16px;margin:0 0 12px;font:14px/20px Arial}", body: ["", "justify-content:flex-end", "justify-content:center"].map((j) => `<nav style="${j}">${["Home", "Products", "Pricing", "Documentation", "About us", "Sign in"].map((t) => `<a href="#a">${t}</a>`).join("")}</nav>`).join("") },
  // words in another font at the text's own size, which make the page's lines higher
  same: { body: `<p style="width:300px;font:16px/1.5 Verdana">${Array.from({ length: 10 }, (_, i) => `Then run <code style="font-family:'Courier New';font-size:16px">${["install", "build", "start"][i % 3]}</code> once more, look at what it says and go on`).join(". ")}</p>` },
  // #298: a card, one with a badge that sticks out, a field, a ring with a shadow, words with a shadow (hugging and centred), each kind of
  // gradient, over a colour and over a picture, under a border; a picture that has its own; a box that paints nothing, a dot grid
  paints: { css: ".b{margin:0 0 40px;padding:16px;height:80px;box-sizing:border-box}", body: `<div class="b" id="card" style="background:#ffffff;border-radius:12px;box-shadow:0 1px 3px rgb(0 0 0 / .1),0 1px 2px -1px rgb(0 0 0 / .1)">In a card</div><div class="b" id="raised" style="position:relative;background:#f9fafb;box-shadow:0 10px 15px -3px rgb(0 0 0 / .1)"><i style="position:absolute;right:-8px;top:-8px;width:20px;height:20px;background:#dc2626"></i></div>` +
    `<div class="b" id="field" style="background:#ffffff;box-shadow:inset 0 2px 4px rgb(0 0 0 / .2)"></div><div class="b" id="ringed" style="background:#ffffff;box-shadow:0 0 0 1px #cbd5e1,0 4px 6px -1px rgb(0 0 0 / .1)"></div><h2 style="text-shadow:0 1px 2px rgb(0 0 0 / .4)">Shaded heading</h2><h2 style="text-align:center;text-shadow:0 1px 2px rgb(0 0 0 / .4)">Shaded in the middle</h2>` +
    `<div class="b" id="hero" style="background:linear-gradient(135deg,#6366f1,#ec4899)">On a gradient</div><div class="b" id="glow" style="background:radial-gradient(circle at 30% 20%,#fde68a,transparent 60%),#0f172a"></div><div class="b" id="pie" style="background:conic-gradient(from 90deg,#ff0000,#0000ff)"></div><div class="b" id="scrim" style="background:linear-gradient(to top,rgb(0 0 0 / .7),transparent),url(${PNG}) 0 0/cover"></div><div class="b" id="edged" style="border:4px solid #1e40af;background:linear-gradient(#3b82f6,#2563eb)"></div>` +
    `<svg id="shot" width="40" height="40" style="display:block;background:linear-gradient(#dbeafe,#ffffff);box-shadow:0 0 0 2px #1d4ed8,inset 0 0 4px #000000"><circle r="9"/></svg><div class="b" id="bare" style="border:1px solid #d1d5db;box-shadow:0 4px 6px rgb(0 0 0 / .1)"></div><div class="b" id="dots" style="background:radial-gradient(#6b7280 1px,transparent 1px) 0 0/16px 16px"></div>` },
  // an inset shadow in a border, one in a border one sees through; a thick ring with a shadow; words faded with their shadow; words with several shadows; a ring in a colour that is not read; a gradient on a low box
  paints2: { body: `<div id="inner" style="height:40px;background:#ffffff;border:4px solid #d1d5db;box-shadow:inset 0 2px 4px rgb(0 0 0 / .4)"></div><div style="height:40px;background:#ffffff;border:4px solid transparent;box-shadow:inset 0 2px 4px rgb(0 0 0 / .4)"></div><div id="thick" style="margin:20px;height:40px;background:#ffffff;box-shadow:0 0 0 8px #fbbf24,0 16px 0 #1f2937"></div><p><span style="opacity:.5;text-shadow:0 1px 2px #000000">Faded with it</span></p><p>One <b>word</b> of several</p><div style="height:40px;background:#ffffff;box-shadow:0 0 0 1px lab(50 20 20)"></div><div id="low" style="height:12px;background:linear-gradient(#ff0000,#0000ff)"></div>` },
  // #298: what Figma draws otherwise than the page: an inset shadow over what is in its box, a shadow that follows what sticks out, one of a
  // picture with holes, one beside a ring one sees through
  paints3: { body: `<div style="height:60px;background:#ffffff;box-shadow:inset 0 4px 4px rgb(0 0 0 / .4)"><div style="height:20px;background:#bfdbfe"></div></div><div style="position:relative;margin:20px;height:40px;background:#ffffff;box-shadow:0 4px 6px rgb(0 0 0 / .4)"><i style="position:absolute;right:-8px;top:-8px;width:20px;height:20px;background:#dc2626"></i></div>` +
    `<svg width="40" height="40" style="display:block;margin:20px;box-shadow:0 4px 6px #000000"><circle cx="20" cy="20" r="9"/></svg><div style="margin:20px;height:40px;background:#ffffff;box-shadow:0 0 0 1px rgb(0 0 0 / .05),0 4px 6px rgb(0 0 0 / .4)"></div>` },
  "bordered-sky": { css: "body{background:linear-gradient(#dbeafe,#ffffff);border:2px solid #111827;min-height:1000px}", body: "<p>In a frame</p>" },
  skied: { css: "body{background:#f0f9ff linear-gradient(#dbeafe,rgb(255 255 255 / 0));min-height:1000px}", body: "<p>On a sky</p>" },
  "skied-html": { css: "html{background:linear-gradient(#dbeafe,#ffffff);min-height:1000px}body{background:#fef3c7;margin:20px}", body: "<p>On a sheet</p>" },
  "root-sky": { root: "#sky", css: "#sky{background:linear-gradient(90deg,#dbeafe,rgb(255 255 255 / 0));box-shadow:0 2px 6px 1px #000000}", body: `<div id="sky"><p>In a sky</p></div>` },
  gradient: { css: "body{background:linear-gradient(#dbeafe,#ffffff)}", body: "<p>On a gradient</p>" },
  // (#543) code in the generic monospace family, its lines as high as the font makes them: on a Mac the browser draws it in a
  // font Figma does not offer, and the capture writes its stand-in
  generic: { css: "pre{margin:0 0 12px;line-height:normal;width:max-content}code,kbd{font-size:14px}textarea{display:block;border:1px solid #6b7280;resize:none}", body: `<pre>let total = 1;\nif (total) go();\nend();</pre><p>Type <code>make all</code> here</p><p>Then press <kbd>Esc</kbd> at once</p><p style="font-family:'No Such Mono Face',monospace;font-weight:500">Named before it</p><textarea rows="2">Lines typed\nin a field</textarea><ul><li><code>only code</code></li></ul><p><code>one</code> <code>two</code></p>` },
  // (#543) an item none of whose words are in its own font draws that font in its marker alone: the capture and the check read
  // it there, under a family the browser lacks too; a marker the page gives a font of its own is in that one
  markers: { css: "ul.own li::marker{font-family:Georgia,serif;font-weight:bold}", body: `<ul style="font-family:'No Such Face',Georgia,serif"><li><code>x in code</code></li><li>plain words</li></ul><ul style="font-family:'No Such Face',monospace"><li><code>q code</code></li><li><span style="font-family:Arial">arial words</span></li></ul><ul class="own"><li><code style="font-family:'Courier New',monospace">its own marker</code></li><li>plain item</li></ul>` },
  reveal: { css: ".r{opacity:0;transition:opacity .2s}.r.on{opacity:1}", script: REVEAL, body: `<h1>Top</h1><div style="height:1200px"></div><p class="r">Shown on scroll</p>` },
  swap: { script: SWAP, body: `<h1>Top</h1><div style="height:1200px"></div><div id="slot" style="min-height:40px"><p style="color:#9ca3af">Loading</p></div>` },
};
const html = (c: Case): string => `<!doctype html><html lang="en"><head><meta charset="utf-8">${c.head ?? ""}<style>${CSS}${c.css ?? ""}</style></head><body><main>${c.body}</main>${c.script ? `<script>${c.script}</script>` : ""}</body></html>`;
const pages: Record<string, string> = Object.fromEntries(Object.entries(cases).map(([k, c]) => [k, html(c)]));
// the pages changed since their capture
const now = (name: string, a: string, b: string): string => { const t = pages[name] ?? ""; if (!t.includes(a)) throw new Error(`no '${a}' in ${name}`); return t.replace(a, b); };
const was = '#6366f1,#ec4899)">On a gradient';
pages["paints-shadow"] = now("paints", "0 10px 15px -3px", "0 10px 25px -3px");
pages["paints-less"] = now("paints", "box-shadow:0 1px 3px rgb(0 0 0 / .1),0 1px 2px -1px rgb(0 0 0 / .1)", "");
pages["paints-more"] = now("paints", '#ffffff;border-radius:12px;box-shadow:', '#ffffff;border-radius:12px;box-shadow:0 0 9px #ff0000,');
pages["paints-stop"] = now("paints", was, '#6366f1,#f43f5e)">On a gradient');
pages["paints-turned"] = now("paints", "135deg", "45deg");
pages["paints-flat"] = now("paints", "linear-gradient(135deg,#6366f1,#ec4899)", "#6366f1");
pages["paints-words"] = now("paints", '<h2 style="text-shadow:0 1px 2px', '<h2 style="text-shadow:0 1px 6px');
pages["paints2-ring"] = now("paints2", "0 0 0 8px #fbbf24", "0 0 0 4px #fbbf24");
pages["paints2-word"] = now("paints2", "<b>word</b>", '<b style="text-shadow:0 1px 2px #ff0000">word</b>');
pages["skied-now"] = now("skied", "#dbeafe", "#fecaca");
pages["divided-now"] = now("divided", "Words beside a block", "Other words <i>here</i>");
pages["chips-now"] = now("chips", "background:#f3f4f6;padding:2px", "background:#bbf7d0;padding:2px");
pages["labels-now"] = now("labels", "<b>Total</b>", "<i>Total</i>");
pages["labels-sep"] = now("labels", '<span style="margin:0 8px">/', '<span style="margin:0 8px;color:#1d4ed8">/');
pages["aligned-right"] = now("aligned", 'center">Centred one', 'flex-end">Centred one');
pages["aligned-top"] = now("aligned", 'center">Middle one', 'flex-start">Middle one');
pages["aligned-box"] = now("aligned", 'flex-end">Low one', 'center">Low one');
pages["nav-now"] = now("nav", '<a href="#a">About us', '<a href="#a" style="margin-left:6px">About us');
pages["nav-less"] = now("nav", '<a href="#a">About us', '<a href="#a" style="margin-left:-4px">About us');
pages["sides-now"] = now("sides", "opacity:.6", "opacity:.9");
pages["sides-less"] = now("sides", 'class="k">Newest', 'style="background:#dbeafe">Newest');
pages["divided-less"] = now("divided", "and <b>words</b> after it", "");
pages["reveal-never"] = now("reveal", "classList.add('on')", "classList.add('off')");
pages["swap-other"] = now("swap", "Loaded now", "Loaded wrong");
pages["styled-colour"] = now("styled", "color:#6b7280", "color:#ff0000");
pages["root-now"] = now("root-nobg", "body{background:none}", "body{background:#dbeafe}");
const added = (what: string, a: string, b: string): void => { pages["boxes-" + what] = now("boxes", a, b); };
added("part", "All <span>", '<span></span>All <span style="color:#ff0000">');
added("label", "Save <span>", 'Save <span style="color:#ff0000">');
added("letter", "All <span>in one", "All <span><b>i</b>n one");
added("shadow", "<div>Plain", '<div style="box-shadow:0 2px 4px #000">Plain');
added("fill", "<div>Plain", '<div style="background:#fde68a">Plain');
added("badge", "<div>Plain", '<div style="position:absolute;top:0;right:0;background:#ff0000">New</div><div>Plain');
added("mark", "Plain words", 'Plain <mark style="color:inherit">words</mark>');
pages["effects-words"] = now("effects", '<div style="height:20px"></div>', '<div style="height:20px">Required field</div>');
pages["effects-panel"] = now("effects", 'background:#eeeeee"></div>', 'background:#eeeeee">Now said</div>');
pages["effects-picture"] = now("effects", "height:20px;background:#eeeeee", `height:20px;background:#eeeeee url(${PNG})`);
pages["effects-shadow"] = now("effects", "mix-blend-mode:multiply;", "mix-blend-mode:multiply;text-shadow:0 0 3px #000000;");
pages["boxes-dashed"] = now("boxes", "border:2px solid", "border:2px dashed");
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => new Response(pages[new URL(req.url).pathname.slice(1)] ?? "", { headers: { "content-type": "text/html" } }) });
const base = `http://127.0.0.1:${server.port}/`;

type RunFont = NonNullable<NonNullable<TreeNodeSpec["runs"]>[number]["font"]>;
/** a font as the export states one */
function fontOf(f: TreeNodeSpec["font"] | RunFont): NonNullable<IrNode["font"]> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f ?? {})) if (/^(family|weight|size|color|align|case|decoration|lineHeight|letterSpacing)$/.test(k) && v !== undefined && v !== "none") out[k] = v;
  return out;
}
/** the ink of the Hebrew word, and of the masked text with one at each end (101.5: its dots and spaces, in Arial): each system draws it in the font that has the
 *  letters, so its width is read off the one that hugs it in the capture of "ends", less its side bearings */
function hebrewInk(text: string): number | undefined {
  if (!text.startsWith(HEB)) return undefined;
  const find = (n: TreeNodeSpec): TreeNodeSpec | undefined => (n.text === HEB && n.autoResize === "width_and_height" ? n : n.children?.map(find).find((c) => c !== undefined));
  const w = find(readJson("design/capture/ends@1280.json") as TreeNodeSpec)?.box?.w;
  if (w === undefined) throw new Error("no Hebrew word that hugs in the capture of 'ends'");
  return text === HEB ? w - 1 : 2 * (w - 1) + 101.5;
}
/** the export Figma gives of the written screen: ids in order, a placed layer's box in page space */
function written(spec: TreeNodeSpec, prefix: string): IrNode {
  let n = 0;
  const node = (s: TreeNodeSpec, at: { x: number; y: number } | null): IrNode => {
    const text = s.text ?? s.runs?.map((r) => r.text).join("");
    const out: IrNode = { id: `${prefix}:${++n}`, type: nodeKind(s) === "TEXT" ? "TEXT" : "FRAME", name: s.name ?? text ?? "Frame" };
    if (s.box) out.box = { w: s.box.w, h: s.box.h, ...(at ?? {}) };
    if (s.fills) out.fills = s.fills.flatMap((p): NonNullable<IrNode["fills"]> => (p.type === "solid" && typeof p.color === "string" ? [{ type: "solid", color: p.color }] : p.type === "image" ? [{ type: "image" }]
      // (a stop's place is read to two decimals)
      : p.type === "gradient" ? [{ type: "gradient", kind: p.kind, stops: p.stops.map((t) => ({ pos: Math.round(t.pos * 100) / 100, color: t.color })), transform: p.transform }] : []));
    if (s.effects) out.effects = structuredClone(s.effects) as NonNullable<IrNode["effects"]>;
    if (s.radius !== undefined) out.radius = s.radius;
    if (s.strokes) out.strokes = { colors: (s.strokes.colors ?? []).flatMap((c) => (typeof c === "string" ? [c] : [])), align: "inside", ...(s.strokes.weights ? { weights: s.strokes.weights } : { weight: s.strokes.weight ?? 1 }) };
    if (s.strokesInLayout) out.strokesInLayout = true;
    if (s.layout) out.layout = { ...s.layout };
    if (s.grow) out.widthMode = "fill"; else if (s.widthMode) out.widthMode = s.widthMode;
    if (s.heightMode) out.heightMode = s.heightMode;
    if (text !== undefined) {
      // (a run with a font says its spacing, case and lines whole)
      const font = fontOf(s.font), { letterSpacing: _l, case: _c, decoration: _d, ...whole } = font, first = s.runs?.[0];
      out.text = text;
      out.font = first ? { ...(first.font ? whole : font), ...fontOf(first.font) } : font;
      if (s.runs) out.runs = s.runs.map((r) => ({ text: r.text, font: { ...(r.font ? whole : font), ...fontOf(r.font) } }));
      // (an indent every paragraph has is the node's)
      const indents = s.runs?.map((r) => r.paragraphIndent ?? 0) ?? [0];
      if (indents.some((v) => v !== indents[0])) out.runs?.forEach((r, i) => { if (indents[i]) r.paragraphIndent = indents[i]; });
      else if (indents[0]) out.font.paragraphIndent = indents[0];
      out.autoResize = s.autoResize ?? "truncate";
      const ink = hebrewInk(text) ?? Object.entries(INK).find(([k]) => text.startsWith(k))?.[1];
      // (one line: with the room its spacing gives its words)
      const room = text.startsWith("Run bun") ? (s.runs ?? []).reduce((n, r) => n + (r.font?.letterSpacing?.value ?? 0) * r.text.length, 0) : 0;
      if (ink !== undefined && out.box) out.renderBox = { ...(text === "New plan" || text.startsWith("Terms") ? { x: 24 + (600 - ink - (s.runs?.at(-1)?.font?.letterSpacing?.value ?? 0)) / 2, y: 0 } : at ? { x: text.startsWith(HEB) ? at.x + (s.box?.w ?? 0) - ink : at.x + 1, y: at.y } : {}), w: ink + room, h: 12 } as NonNullable<IrNode["renderBox"]>;
      // (Figma's ink of a text with a shadow has the shadow in it)
      if (out.effects && out.box && at) out.renderBox = { x: at.x - 9, y: at.y - 9, w: out.box.w + 18, h: out.box.h + 18 };
      if (out.font?.color) out.fills = [{ type: "solid", color: out.font.color }];
    }
    const kids = (s.children ?? []).map((c) => node(c, at && typeof c.x === "number" && typeof c.y === "number" ? { x: at.x + c.x, y: at.y + c.y } : null));
    if (kids.length) out.children = kids;
    return out;
  };
  const root = node(spec, { x: 0, y: 0 });
  // (Figma infers a layout for a frame that has none, and a text that hugs is a whole number of px wide)
  for (const list of walk(root).filter((r) => /^(ul|ol|p)$/.test(r.name) && r.type === "FRAME" && !r.layout && (r.children?.length ?? 0) > 1)) {
    list.layout = { display: "flex", flexDirection: "row", inferred: true };
    for (const c of list.children ?? []) if (c.autoResize === "width_and_height" && c.box) c.box.w = Math.ceil(c.box.w);
  }
  // (a row of texts, each a whole number of px wide, and where their ink is)
  for (const row of walk(root).filter((r) => r.name === "nav")) {
    const kids = row.children ?? [], gap = Number(row.layout?.gap ?? 0), by = row.layout?.justifyContent;
    for (const c of kids) if (c.box) c.box.w = Math.ceil(c.box.w);
    const spare = (row.box?.w ?? 0) - kids.reduce((n, c) => n + (c.box?.w ?? 0), gap * (kids.length - 1));
    let x = 24 + (by === "flex-end" ? spare : by === "center" ? spare / 2 : 0);
    for (const c of kids) { const w = c.box?.w ?? 0; c.renderBox = { x: x + 1, y: 24, w: w - 2, h: 12 }; x += w + gap; }
  }
  return root;
}
const walk = (n: IrNode): IrNode[] => [n, ...(n.children ?? []).flatMap(walk)];
const readJson = (f: string): unknown => { const v: unknown = JSON.parse(fs.readFileSync(path.join(project, f), "utf8")); return v; };
interface Row { nodeId: string; name?: string; field: string; why?: string; expected?: unknown; actual?: unknown }
interface Report { verdict: string; deltas: Row[]; fieldsNotMeasured: Row[]; notMeasured: Row[] }
interface Checked { run: ProcResult; report: Report | null; root: IrNode; verdict: { verdict?: string; notCompared?: string[] } }
let made = 0;
/** the captured `name`, written (and changed in the file: `edit`), checked against the page `at`; `old`: by a capture from before it had shadows and gradients (#298), which wrote none */
async function verify(name: string, at = name, edit?: (all: IrNode[]) => void, old = false, unfitted = false): Promise<Checked> {
  const spec = readJson(`design/capture/${name}@1280.json`) as TreeNodeSpec, each = (n: TreeNodeSpec): void => { delete n.effects; if (n.fills) n.fills = n.fills.filter((p) => p.type !== "gradient"); (n.children ?? []).forEach(each); };
  if (old) each(spec);
  const root = written(spec, String(40 + ++made)), out = `design/check-${made}`, file = `${out}/export.json`, map = `${name}@1280.paths.json`;
  edit?.(walk(root));
  fs.mkdirSync(path.join(project, out), { recursive: true });
  fs.writeFileSync(path.join(project, file), JSON.stringify({ exportedAt: "2026-12-27T00:00:00Z", screen: root.name, page: "Page 1", pageId: "0:1", nodeId: root.id, sourceFile: "Sample App", nodes: [root] }));
  fs.copyFileSync(path.join(project, "design", "capture", map), path.join(project, out, map));
  if (old) { const { paints, ...m } = readJson(`${out}/${map}`) as { paints?: true }; if (paints !== true) throw new Error("the page map does not say it has the page's shadows and gradients"); fs.writeFileSync(path.join(project, out, map), JSON.stringify(m)); }
  if (unfitted) fs.writeFileSync(path.join(project, out, map), fs.readFileSync(path.join(project, out, map), "utf8").replaceAll(',"fit":true', ""));
  const run = await capturePage(["--verify", file, "--out", out, "--url", base + at]);
  const dir = path.join(project, out, "verify"), rep = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.endsWith(".report.json")) : undefined, verdict = `${out}/${name}@1280.verify.json`;
  return { run, root, report: rep ? readJson(`${out}/verify/${rep}`) as Report : null, verdict: fs.existsSync(path.join(project, verdict)) ? readJson(verdict) as Checked["verdict"] : {} };
}
const show = (rows: Row[] | undefined): string => JSON.stringify((rows ?? []).map((r) => [r.name?.slice(0, 30), r.field, r.expected, r.actual, r.why?.slice(0, 90)]));
const told = (c: Checked): string => `exit ${c.run.status}; ${show(c.report?.deltas)}${show(c.report?.notMeasured)}${show(c.report?.fieldsNotMeasured)}${c.report ? "" : c.run.stderr.slice(0, 300)}`;
/** at most `n` of the jobs at a time, in order */
async function pool<T>(n: number, jobs: ReadonlyArray<() => Promise<T>>): Promise<T[]> {
  const out: T[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => { for (let i = next++; i < jobs.length; i = next++) { const j = jobs[i]; if (j) out[i] = await j(); } }));
  return out;
}

console.log("what a check did not compare, said beside its verdict:");
{
  const got = notCompared({ shadow: { count: 2, samples: [] } }, [{ nodeId: "1:2", field: "image fill", why: "not compared \u2014 check it by eye" }, { nodeId: "1:3", field: "image fill", why: "check it by eye" }, { nodeId: "1:4", field: "width", why: "truncated" }]);
  check(`the capture's losses and the rows to look at by eye, by kind (${JSON.stringify(got)})`, got.length === 2 && got[0] === "shadow \u00d72 (on the page, not in the capture)" && got[1] === "image fill \u00d72");
}

async function e2e(): Promise<void> {
  console.log("pages checked against themselves (chromium):");
  const probe = await capturePage(["--check", "--project", project]);
  if (probe.status !== 0) {
    const why = (probe.stderr.split("\n")[0] ?? "").slice(0, 200);
    if (!CI) { console.log(`SKIPPED (no playwright: ${why})`); return; }
    check(`chromium is usable (CI must run this): ${why}`, false);
    return;
  }
  const names = Object.keys(cases);
  const caps = await pool(6, names.map((n) => async () => await capturePage(["--url", base + n, "--name", n, "--no-bind", ...(cases[n]?.root ? ["--root", cases[n].root] : [])])));
  const failed = names.filter((_n, i) => caps[i]?.status !== 0);
  check(`every page is captured (${failed.join(", ")}${caps.find((c) => c.status !== 0)?.stderr.slice(0, 300) ?? ""})`, failed.length === 0);
  if (failed.length) return;

  const text = (all: IrNode[], t: string): IrNode => { const n = all.find((x) => x.text === t); if (!n) throw new Error(`no text '${t}' in the file: ${all.flatMap((x) => (x.text === undefined ? [] : [x.text])).join(" | ")}`); return n; };
  const runOf = (n: IrNode, t: string): NonNullable<IrNode["font"]> => { const r = n.runs?.find((x) => x.text.trim() === t); if (!r?.font) throw new Error(`no part '${t}' in '${n.text}'`); return r.font; };
  const runAt = (n: IrNode, t: string): NonNullable<IrNode["font"]> => { const r = n.runs?.find((x) => x.text === t); if (!r?.font) throw new Error(`no part '${t}' in '${n.text}'`); return r.font; };
  const starts = (all: IrNode[], t: string): IrNode => { const n = all.find((x) => x.text?.startsWith(t)); if (!n) throw new Error(`no text '${t}…' in the file`); return n; };
  const named = (all: IrNode[], id: string): IrNode => { const n = all.find((x) => x.name.endsWith("#" + id)); if (!n) throw new Error(`no layer '${id}' in the file`); return n; };
  const ramp = (all: IrNode[], id: string): Extract<NonNullable<IrNode["fills"]>[number], { type: "gradient" }> => { const p = named(all, id).fills?.find((x) => x.type === "gradient"); if (p?.type !== "gradient") throw new Error(`no gradient on '${id}'`); return p; };
  /** wrong in the file, or a page changed since: [what, capture, page, edit, a field the difference is on, the layer's words] */
  const wrong: Array<[string, string, string, ((all: IrNode[]) => void) | undefined, RegExp, string?]> = [
    ["a styled part of another colour", "styled", "styled", (a) => { runOf(text(a, "49 per month"), "per month").color = "#ff0000"; }, /^color of 'per month'/, "49 per month"],
    ["…changed on the page", "styled", "styled-colour", undefined, /^color of 'per month'/, "49 per month"],
    ["a bold part that is not bold", "styled", "styled", (a) => { runOf(text(a, "This one ends bold"), "bold").weight = "Regular"; }, /^font-weight of 'bold'/, "This one ends bold"],
    ["a plain part made bold", "styled", "styled", (a) => { runOf(text(a, "Bold starts this one"), "starts this one").weight = "Bold"; }, /^font-weight of 'starts/, "Bold starts this one"],
    ["a slanted part that is upright", "styled", "styled", (a) => { runOf(text(a, "All styled"), "All").weight = "Regular"; }, /^italic of 'All'/, "All styled"],
    ["a part in another font", "styled", "styled", (a) => { runOf(text(a, "Run bun install first"), "bun install").family = "Arial"; }, /^font-family of 'bun/, "Run bun install first"],
    ["a part of another size", "styled", "styled", (a) => { runOf(text(a, "49 per month"), "per month").size = 18; }, /^font-size of 'per/, "49 per month"],
    ["an underline lost", "styled", "styled", (a) => { delete runOf(text(a, "Partly underlined struck"), "Partly").decoration; }, /^text decoration of 'Partly'/, "Partly underlined struck"],
    ["a text with styled words that is too narrow", "styled", "styled", (a) => { const n = text(a, "49 per month"); if (n.box) n.box.w -= 40; }, /^width/, "49 per month"],
    ["a paragraph beside a float, its part below with other words", "floats", "floats", (a) => { const n = a.filter((x) => x.type === "TEXT").find((x) => x.text?.includes("whole width")); if (n) { const t = n.text ?? ""; n.text = t.replace("whole width", "full width"); for (const r of n.runs ?? []) r.text = r.text.replace("whole width", "full width"); } }, /^text$/],
    ["a floating first letter of another colour", "floats", "floats", (a) => { const n = text(a, "W"); n.fills = [{ type: "solid", color: "#0000ff" }]; if (n.font) n.font.color = "#0000ff"; }, /^color$/, "W"],
    ["…of another size", "floats", "floats", (a) => { const n = text(a, "W"); if (n.font) n.font.size = 16; }, /^font-size$/, "W"],
    ["…its box in another colour", "floats", "floats", (a) => { const n = a.find((x) => x.name === "first-letter"); if (n) n.fills = [{ type: "solid", color: "#ff0000" }]; }, /^background$/],
    ["…without a fill", "floats", "floats", (a) => { const n = a.find((x) => x.name === "first-letter"); if (n) delete n.fills; }, /^background$/],
    ["a text the page cuts off, whole in the file", "cut", "cut", (a) => { const n = a.find((x) => x.text === LONG); if (n?.renderBox && n.box) { n.renderBox.w = 860; n.box.w = 900; } }, /^width/],
    ["a text with an emoji, much too narrow", "cut", "cut", (a) => { const n = a.find((x) => x.text?.startsWith("Emoji")); if (n?.renderBox) n.renderBox.w = 60; }, /^width/],
    ["words that lost the padding the page gives them", "padded", "padded", (a) => { const n = text(a, "Run bun install first"); if (n.renderBox) n.renderBox.w -= 8; for (const r of n.runs ?? []) delete r.font?.letterSpacing; }, /^width/, "Run bun install first"],
    ["…the space before them", "padded", "padded", (a) => { delete runAt(text(a, "Run bun install first"), " ").letterSpacing; }, /^space after 'Run'$/, "Run bun install first"],
    ["word spacing lost", "spacing", "spacing", (a) => { const n = starts(a, "Words set far"); for (const r of n.runs ?? []) delete r.font?.letterSpacing; }, /^space after 'Words'$/],
    ["a word that does not show, its room lost", "spacing", "spacing", (a) => { delete runAt(text(a, "Shown words"), " ").letterSpacing; }, /^space after 'Shown'$/, "Shown words"],
    ["an indent lost", "spacing", "spacing", (a) => { const f = starts(a, "An indented").font; if (f) delete f.paragraphIndent; }, /^first line's indent$/],
    ["…another one", "spacing", "spacing", (a) => { const f = starts(a, "An indented").font; if (f) f.paragraphIndent = 20; }, /^first line's indent$/],
    ["a hanging line that does not hang", "spacing", "spacing", (a) => { const n = starts(a, "A hanging"); if (n.box) n.box.x = (n.box.x ?? 0) + 24; }, /^x /],
    ["a first letter in the text's own size", "rules", "rules", (a) => { const n = starts(a, "First letters"); if (n.font) n.font.size = 16; if (n.runs?.[0]?.font) n.runs[0].font.size = 16; }, /^font-size/],
    ["…its colour", "rules", "rules", (a) => { const n = starts(a, "First letters"); n.fills = [{ type: "solid", color: "#111827" }]; if (n.font) n.font.color = "#111827"; if (n.runs?.[0]?.font) n.runs[0].font.color = "#111827"; }, /^color/],
    ["a first line as plain as the rest", "rules", "rules", (a) => { const n = starts(a, "Lines that"); delete n.runs; if (n.font) { n.font.weight = "Regular"; n.font.color = "#111827"; } n.fills = [{ type: "solid", color: "#111827" }]; }, /^(font-weight|color)/],
    ["an initial letter of another size", "rules", "rules", (a) => { const n = text(a, "L"); if (n.font) n.font.size = 40; }, /^font-size$/, "L"],
    ["plain text beside a bold block, bold", "rules", "rules", (a) => { const n = text(a, "Plain"); if (n.font) n.font.weight = "Bold"; }, /^font-weight/, "Plain"],
    ["…in an element of its own", "rules", "rules", (a) => { const n = text(a, "Plainer"); if (n.font) n.font.weight = "Bold"; }, /^font-weight/, "Plainer"],
    ["zoomed text at its unzoomed size", "zoomed", "zoomed", (a) => { const n = starts(a, "Zoomed words"); if (n.font) { n.font.size = 16; n.font.lineHeight = { unit: "px", value: 24 }; } }, /^font-size$/],
    ["…scaled text", "zoomed", "zoomed", (a) => { const n = text(a, "Scaled words"); if (n.font) n.font.size = 16; }, /^font-size$/, "Scaled words"],
    ["…its border", "zoomed", "zoomed", (a) => { const n = a.find((x) => x.strokes); if (n?.strokes) n.strokes.weight = 2; }, /^border-width/],
    ["a picture that lost its round corners", "effects", "effects", (a) => { const n = a.find((x) => x.name === "img"); if (n) delete n.radius; }, /^border-radius$/],
    ["a text moved down in the file", "divided", "divided", (a) => { const n = text(a, "Words beside a block"); if (n.box) n.box.y = (n.box.y ?? 0) + 6; }, /^y /, "Words beside a block"],
    ["a text without a colour", "words", "words", (a) => { const n = text(a, "Placeholder copy"); delete n.fills; if (n.font) delete n.font.color; }, /^color$/, "Placeholder copy"],
    ["a table row that lost its line", "table", "table", (a) => { const n = a.filter((x) => x.name === "tr")[1]; if (n) delete n.strokes; }, /^border-width/],
    ["…with a thicker one", "table", "table", (a) => { const n = a.filter((x) => x.name === "tr")[1]; if (n) n.strokes = { colors: ["#d1d5db"], align: "inside", weights: { top: 0, right: 0, bottom: 4, left: 0 } }; }, /^border-width/],
    ["a page's line of another colour", "bodyborder", "bodyborder", (a) => { const n = a.find((x) => x.strokes); if (n?.strokes) n.strokes.colors = ["#ff0000"]; }, /^border-color$/],
    ["a text with a higher word moved up", "heights", "heights", (a) => { const n = text(a, "From $49 per month"); if (n.box) n.box.y = (n.box.y ?? 0) - 6; }, /^y /, "From $49 per month"],
    ["a price card whose second part is as big as its first", "heights", "heights", (a) => { runOf(text(a, "$12 /month"), "/month").size = 36; }, /^font-size of/, "$12 /month"],
    ["a list marker moved down", "lists", "lists", (a) => { const n = text(a, "1."); if (n.box) n.box.y = (n.box.y ?? 0) + 6; }, /^y /, "1."],
    ["a text whose styles are lost, all in its first part's", "styled", "styled", (a) => { delete text(a, "49 per month").runs; }, /^color of 'per month'/, "49 per month"],
    ["…a bold part's too", "styled", "styled", (a) => { delete text(a, "This one ends bold").runs; }, /^font-weight of 'bold'/, "This one ends bold"],
    ["a part of one text given a colour on the page", "boxes", "boxes-part", undefined, /^color of 'in one'/, "All in one style"],
    ["…of a button's label", "boxes", "boxes-label", undefined, /^color of 'all'/, "Save all now"],
    ["…one letter made bold", "boxes", "boxes-letter", undefined, /^font-weight of 'i'/, "All in one style"],
    ["a later part's letter spacing lost", "boxes", "boxes", (a) => { delete runOf(text(a, "Wide label here"), "label").letterSpacing; }, /^letter-spacing of 'label'/, "Wide label here"],
    ["…its case", "boxes", "boxes", (a) => { delete runOf(text(a, "Wide label here"), "label").case; }, /^text case of 'label'/, "Wide label here"],
    ["a box that lost its fill", "boxes", "boxes", (a) => { const n = a.find((x) => x.children?.some((c) => c.text === "A box")); if (n) delete n.fills; }, /^background$/],
    ["…its border", "boxes", "boxes", (a) => { const n = a.find((x) => x.children?.some((c) => c.text === "A box")); if (n) delete n.strokes; }, /^border-width$/],
    ["…its corners", "boxes", "boxes", (a) => { const n = a.find((x) => x.children?.some((c) => c.text === "A box")); if (n) delete n.radius; }, /^border-radius$/],
    ["a check box without its picture", "controls", "controls", (a) => { const n = a.find((x) => x.name === "input" && x.fills?.some((f) => f.type === "image")); if (!n) throw new Error("no check box in the file"); delete n.fills; }, /^picture$/],
    ["a picture missing from its box", "boxes", "boxes", (a) => { const n = a.find((x) => x.name === "img"); if (n) delete n.fills; }, /^picture$/],
    ["…a drawing", "boxes", "boxes", (a) => { const n = a.find((x) => x.name === "svg"); if (n) delete n.fills; }, /^picture$/],
    ["a screen without a fill", "boxes", "boxes", (a) => { if (a[0]) delete a[0].fills; }, /^background$/],
    ["other words around a link", "links", "links", (a) => { const n = a.find((x) => x.text?.startsWith("Read the full")); if (n?.runs?.[0]) { n.text = n.text?.replace("Read", "See") ?? ""; n.runs[0].text = "See "; } }, /^text$/],
    ["a paragraph about a placeholder with other words", "words", "words", (a) => { text(a, "Placeholder copy").text = "Placeholder text"; }, /^text$/, "Placeholder text"],
    ["…in another colour", "words", "words", (a) => { const n = text(a, "Placeholder copy"); n.fills = [{ type: "solid", color: "#ff0000" }]; if (n.font) n.font.color = "#ff0000"; }, /^color$/, "Placeholder copy"],
    ["another list marker", "lists", "lists", (a) => { text(a, "\u2022").text = "\u2013"; }, /^text$/, "\u2013"],
    ["an item of a list moved right in the file", "bullets", "bullets", (a) => { const n = text(a, "This is the last"); if (n.box) n.box.x = (n.box.x ?? 0) + 3; }, /^x /, "This is the last"],
    ["…left, no more than the widths of those before it add up to", "bullets", "bullets", (a) => { const n = text(a, "This is the last"); if (n.box) n.box.x = (n.box.x ?? 0) - 3; }, /^x /, "This is the last"],
    ["a space in padded words that the page has not", "cloned", "cloned", (a) => { const n = starts(a, "Words that a marker"), at = n.runs?.[0]; if (!at?.font) throw new Error("no parts"); n.runs?.splice(0, 1, { text: "Words", font: { ...at.font } }, { text: " ", font: { ...at.font, letterSpacing: { unit: "px", value: 6 } } }, { text: at.text.slice(6), font: { ...at.font } }); }, /^space after 'Words'$/],
    ["…after a letter in the middle of a line", "cloned", "cloned", (a) => { const n = starts(a, "Words that a marker"), at = n.runs?.[0]; if (!at?.font) throw new Error("no parts"); n.runs?.splice(0, 1, { text: "Word", font: { ...at.font } }, { text: "s", font: { ...at.font, letterSpacing: { unit: "px", value: 6 } } }, { text: at.text.slice(5), font: { ...at.font } }); }, /^letter-spacing of 's'$/],
    ["another number in a list", "lists", "lists", (a) => { text(a, "2.").text = "3."; }, /^text$/, "3."],
    ["text beside a block with other words", "divided", "divided", (a) => { text(a, "Words beside a block").text = "Words beside a wall"; }, /^text$/, "Words beside a wall"],
    ["…of another colour", "divided", "divided", (a) => { const n = text(a, "Words beside a block"); n.fills = [{ type: "solid", color: "#ff0000" }]; if (n.font) n.font.color = "#ff0000"; }, /^color$/, "Words beside a block"],
    ["…moved", "divided", "divided", (a) => { const n = text(a, "Words beside a block"); if (n.box) n.box.x = (n.box.x ?? 0) + 40; }, /^x /, "Words beside a block"],
    ["…changed on the page", "divided", "divided-now", undefined, /^text$/, "Words beside a block"],
    ["a bold part of the text after a block that is not bold", "divided", "divided", (a) => { runOf(text(a, "and words after it"), "words").weight = "Regular"; }, /^font-weight of 'words'/, "and words after it"],
    ["words in a painted box", "divided", "divided", (a) => { const n = text(a, "Save all"); n.text = "Save one"; const r = n.runs?.[1]; if (r) r.text = "one"; }, /^text$/, "Save one"],
    ["a picture of another size", "images", "images", (a) => { const n = a.find((x) => x.name === "img"); if (n?.box) n.box.w = 90; }, /^width$/],
    ["a drawing of another size", "images", "images", (a) => { const n = a.find((x) => x.name === "svg"); if (n?.box) n.box.h = 30; }, /^height$/],
    ["an inline element's box of another colour", "images", "images", (a) => { const n = a.find((x) => x.name === "a"); if (n) n.fills = [{ type: "solid", color: "#ff0000" }]; }, /^background$/],
    ["hidden words that show in the file", "hidden", "hidden", (a) => { text(a, "Shown").text = "Shown not shown"; }, /^text$/, "Shown not shown"],
    ["a --root screen on another colour than the page's white", "root-nobg", "root-nobg", (a) => { const n = a[0]; if (n) n.fills = [{ type: "solid", color: "#fde68a" }]; }, /^background$/],
    ["…on a page given a background since", "root-nobg", "root-now", undefined, /^background$/],
    ["a --root screen on white where the page is dark", "root-dark", "root-dark", (a) => { const n = a[0]; if (n) n.fills = [{ type: "solid", color: "#ffffff" }]; }, /^background$/],
    ["…on white where the page shows a tint", "root-tint", "root-tint", (a) => { const n = a[0]; if (n) n.fills = [{ type: "solid", color: "#ffffff" }]; }, /^background$/],
    ["a box behind words in another colour", "chips", "chips", (a) => { const n = a.find((x) => x.name === "code"); if (n) n.fills = [{ type: "solid", color: "#ff0000" }]; }, /^background$/],
    ["…without its corners", "chips", "chips", (a) => { const n = a.find((x) => x.name === "code"); if (n) delete n.radius; }, /^border-radius/],
    ["…without its border", "chips", "chips", (a) => { const n = a.find((x) => x.name === "kbd"); if (n) delete n.strokes; }, /^border-width/],
    ["…moved off its words", "chips", "chips", (a) => { const n = a.find((x) => x.name === "code"); if (n?.box) n.box.x = (n.box.x ?? 0) + 20; }, /^x/],
    ["…its second line's too narrow", "chips", "chips", (a) => { const n = a.filter((x) => x.name === "mark")[1]; if (n?.box) n.box.w -= 20; }, /^width$/],
    ["…changed on the page", "chips", "chips-now", undefined, /^background$/],
    // (what an earlier capture wrote round a word that runs the other way, and after a centred one: the file says so as it is)
    ["the letters round a right-to-left word far apart", "ends", "ends", (a) => { const n = starts(a, "The word"), r = n.runs?.[0]; if (r?.font) { n.runs?.splice(0, 1, { text: "The word", font: { ...r.font } }, { text: " ", font: { ...r.font, letterSpacing: { unit: "px", value: 26.44 } } }); } }, /^space after 'word'$/],
    ["a centred word with room after it alone", "ends", "ends", (a) => { const n = text(a, "New plan"); if (n.renderBox) n.renderBox.x = (n.renderBox.x ?? NaN) - 4; }, /^x /, "New plan"],
    ["the indent of a line after a break lost", "ends", "ends", (a) => { const n = starts(a, "Name\nset"); for (const r of n.runs ?? []) delete r.paragraphIndent; }, /^indent after line break 1$/],
    ["see-through words in their full colour", "ends", "ends", (a) => { runOf(text(a, "Words half seen here"), "half seen").color = "#111827"; }, /^color of 'half seen'/, "Words half seen here"],
    ["words the page makes more see-through round all of a text", "sides", "sides-now", undefined, /^color/, "All of it is faded"],
    ["the padding that keeps a word off the edge, gone from the page", "sides", "sides-less", undefined, /^(x |padding|width|x$)/],
    ["a character that does not show, its room gone", "sides", "sides", (a) => { const n = starts(a, "Some words before"); if (n.runs) n.runs = n.runs.filter((r) => r.text !== "\u2060"); n.text = (n.text ?? "").replace("\u2060", ""); if (n.renderBox) n.renderBox.w -= 12; }, /^width/],
    ["the first word's own look, changed", "labels", "labels-now", undefined, /^(font-weight|italic)/, "Total $20"],
    ["a word between two links that is the text's own, in their colour now", "labels", "labels-sep", undefined, /^color/],
    ["an item in the middle of its column, at its end now", "aligned", "aligned-right", undefined, /^x /, "Centred one"],
    ["an item in the middle of its row, at its top now", "aligned", "aligned-top", undefined, /^y /, "Middle one"],
    ["a box at the end of its row, in the middle now", "aligned", "aligned-box", undefined, /^y /],
    ["a frame that aligns its item, aligned otherwise in the file", "aligned", "aligned", (a) => { const n = a.find((x) => x.name === "aligned"); if (n?.layout) n.layout.alignItems = "flex-end"; }, /^x /, "Centred one"],
    // (more than the tolerance and the px each word before it is rounded up by, in any system's font: what the file has a word further on by is no fault)
    ["an item of a row that is 6 px further on now", "nav", "nav-now", undefined, /^x /, "About us"],
    ["…4 px less far", "nav", "nav-less", undefined, /^x /, "About us"],
    ["…moved in the file", "nav", "nav", (a) => { const n = text(a, "Sign in"); if (n.renderBox) n.renderBox.x = (n.renderBox.x ?? 0) + 4; }, /^x /, "Sign in"],
    ["…the other way", "nav", "nav", (a) => { const n = text(a, "Sign in"); if (n.renderBox) n.renderBox.x = (n.renderBox.x ?? 0) - 8; }, /^x /, "Sign in"],
    ["a text with code of its own size, too low in the file", "same", "same", (a) => { const n = starts(a, "Then run"); if (n.box) n.box.y = (n.box.y ?? 0) + 9.5; }, /^y /],
    ["a hyphen the page draws, gone", "sides", "sides", (a) => { const n = a.find((x) => x.text?.endsWith("-")); if (n) n.text = (n.text ?? "").slice(0, -1); }, /^text$/],
    ["a text that fills its item, of other words", "tight", "tight", (a) => { text(a, "Second one").text = "Second two"; }, /^text$/, "Second two"],
    ["…its item too wide", "tight", "tight", (a) => { const n = a.find((x) => x.children?.some((c) => c.text === "Second one")); if (n?.box) n.box.w += 12; }, /^width$/],
    ["…on more lines than the page has", "tight", "tight", (a) => { const n = a.find((x) => x.children?.some((c) => c.text?.startsWith("Paragraphs"))); if (n?.box) n.box.h += 24; }, /^height$/],
    ["…in another colour", "tight", "tight", (a) => { const n = text(a, "Anonymous words"); n.fills = [{ type: "solid", color: "#ff0000" }]; if (n.font) n.font.color = "#ff0000"; }, /^color$/, "Anonymous words"],
    ["a page on <body>'s colour where <html> has one", "bothbg", "bothbg", (a) => { const n = a[0]; if (n) n.fills = [{ type: "solid", color: "#dbeafe" }]; }, /^background$/],
    ["a masked text with one dot less", "masked", "masked", (a) => { const n = text(a, `Card ${DOTS} of yours`); n.text = `Card ${DOTS.slice(1)} of yours`; const r = n.runs?.[0]; if (r) r.text = r.text.replace(DOTS, DOTS.slice(1)); }, /^text$/, `Card ${DOTS.slice(1)} of yours`],
    ["a bar without its picture", "controls", "controls", (a) => { const n = a.find((x) => x.name === "meter"); if (n) delete n.fills; }, /^picture$/],
    ["a field that lost the border the browser draws", "controls", "controls", (a) => { const n = a.find((x) => x.name === "input"); if (n) delete n.strokes; }, /^border-width$/],
    ["…its corners", "controls", "controls", (a) => { const n = a.find((x) => x.name === "textarea"); if (n) delete n.radius; }, /^border-radius$/],
    ["code in the generic family, in another font than the capture wrote", "generic", "generic", (a) => { runOf(text(a, "Type make all here"), "make all").family = "Arial"; }, /^font-family of 'make/, "Type make all here"],
    ["…a block of it", "generic", "generic", (a) => { const n = starts(a, "let total"); if (n.font) n.font.family = "Arial"; }, /^font-family$/],
    ["…bold where the page is not", "generic", "generic", (a) => { const n = starts(a, "let total"); if (n.font) n.font.weight = "Bold"; }, /^font-weight$/],
    ["the marker of an item that is all code, in another font than the page draws it in", "markers", "markers", (a) => { const n = text(a, "\u2022"); if (n.font) n.font.family = "Courier New"; }, /^font-family$/, "\u2022"],
    ["…bold where the page is not", "markers", "markers", (a) => { const n = text(a, "\u2022"); if (n.font) n.font.weight = "Bold"; }, /^font-weight$/, "\u2022"],
    // #298: one deliberate mistake at a time
    ["a shadow of another blur in the file", "paints", "paints", (a) => { const e = named(a, "raised").effects?.[0]; if (e?.type === "drop_shadow") e.radius = 5; }, /^shadow$/],
    ["…moved", "paints", "paints", (a) => { const e = named(a, "field").effects?.[0]; if (e?.type === "inner_shadow") e.offset = { x: 0, y: 6 }; }, /^shadow$/],
    ["…in another colour", "paints", "paints", (a) => { const e = named(a, "card").effects?.[1]; if (e?.type === "drop_shadow") e.color = "#ff00001a"; }, /^shadow$/],
    ["…with its spread gone", "paints", "paints", (a) => { const e = named(a, "ringed").effects?.[0]; if (e?.type === "drop_shadow") { delete e.spread; e.spread = 3; } }, /^shadow$/],
    ["…its two in the other order", "paints", "paints", (a) => { named(a, "card").effects?.reverse(); }, /^shadow$/],
    ["…gone from the file", "paints", "paints", (a) => { delete named(a, "ringed").effects; }, /^shadow$/],
    ["…on a layer whose element has none", "paints", "paints", (a) => { named(a, "hero").effects = [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 4 }, radius: 4 }]; }, /^shadow$/],
    ["a heading that lost its own", "paints", "paints", (a) => { delete text(a, "Shaded heading").effects; }, /^shadow$/, "Shaded heading"],
    ["a shadow changed on the page", "paints", "paints-shadow", undefined, /^shadow$/],
    ["…gone from it", "paints", "paints-less", undefined, /^shadow$/],
    ["…one more on it", "paints", "paints-more", undefined, /^shadow$/],
    ["…a text's", "paints", "paints-words", undefined, /^shadow$/, "Shaded heading"],
    ["a gradient whose stops are the other way round in the file", "paints", "paints", (a) => { const p = ramp(a, "hero"), [s, t] = p.stops ?? []; if (s && t) [s.color, t.color] = [t.color, s.color]; }, /^gradient$/],
    ["…that runs to the right", "paints", "paints", (a) => { ramp(a, "hero").transform = [[1, 0, 0], [0, 1, 0]]; }, /^gradient$/],
    ["…half see-through", "paints", "paints", (a) => { ramp(a, "hero").opacity = 0.5; }, /^gradient$/],
    ["…a stop elsewhere", "paints", "paints", (a) => { const s = ramp(a, "glow").stops?.[1]; if (s) s.pos = 0.9; }, /^gradient$/],
    ["…a turn that starts elsewhere", "paints", "paints", (a) => { ramp(a, "pie").transform = [[0, -1, 1], [1, 0, 0]]; }, /^gradient$/],
    ["…one stretched to its box, not round", "paints", "paints", (a) => { ramp(a, "pie").transform = [[1, 0, 0], [0, 1, 0]]; }, /^gradient$/],
    ["…of another kind", "paints", "paints", (a) => { ramp(a, "glow").kind = "GRADIENT_DIAMOND"; }, /^gradient$/],
    ["…gone from the file", "paints", "paints", (a) => { const n = named(a, "scrim"); n.fills = (n.fills ?? []).filter((p) => p.type !== "gradient"); }, /^gradient$/],
    ["a gradient changed on the page", "paints", "paints-stop", undefined, /^gradient$/],
    ["…turned", "paints", "paints-turned", undefined, /^gradient$/],
    ["…one flat colour now", "paints", "paints-flat", undefined, /^gradient$/],
    ["one on a low, wide box that starts and ends 3 px in", "paints2", "paints2", (a) => { ramp(a, "low").transform = [[0, 2, -0.5], [-1, 0, 1]]; }, /^gradient$/],
    ["an inset shadow in a border without the spread that sets it inside", "paints2", "paints2", (a) => { const e = named(a, "inner").effects?.[0]; if (e?.type === "inner_shadow") delete e.spread; }, /^shadow$/],
    ["a shadow beside a ring without the spread that keeps it off the ring", "paints2", "paints2", (a) => { const e = named(a, "thick").effects?.[0]; if (e?.type === "drop_shadow") delete e.spread; }, /^shadow$/],
    ["…its ring thinner on the page", "paints2", "paints2-ring", undefined, /^shadow$/],
    ["the page's own, changed", "skied", "skied-now", undefined, /^gradient$/],
    ["…the colour under it, in the file", "skied", "skied", (a) => { const n = a[0]; if (n?.fills) n.fills[0] = { type: "solid", color: "#111827" }; }, /^background$/],
    ["what shows on scroll, with other words", "reveal", "reveal", (a) => { text(a, "Shown on scroll").text = "Shown at once"; }, /^text$/, "Shown at once"],
    ["what a scroll loads, changed on the page", "swap", "swap-other", undefined, /^text$/, "Loaded now"],
  ];
  const since = ["shadow", "fill", "badge", "mark", "dashed"];
  const right = names.filter((n) => n !== "gradient");
  const results = await pool(6, [...right.map((n) => async () => await verify(n)), ...wrong.map(([, cap, at, edit]) => async () => await verify(cap, at, edit)), async () => await verify("gradient"), async () => await verify("reveal", "reveal-never"), async () => await verify("divided", "divided-less"), 
    ...["words", "panel", "picture", "shadow"].map((w) => async () => await verify("effects", "effects-" + w)), async () => await verify("words", "words", (a) => { text(a, "Placeholder copy").hidden = true; }), async () => await verify("words", "words", (a) => { const n = a.find((x) => x.name === "button"); if (n) n.sourceTransform = { rotation: 10 }; }),
    ...since.map((w) => async () => await verify("boxes", "boxes-" + w))]);
  const extra = results.slice(-since.length - 6, -since.length);
  extra.slice(0, 4).forEach((c, i) => check(`the page was given ${["words in an empty box", "words in an empty panel", "a background picture", "a text shadow"][i]}: no pass, and said so (${told(c)}; ${c.run.stdout.split("\n")[0]?.slice(-200)})`, c.run.status === 1 && /draws what it did not at the capture/.test(c.run.stdout)));
  extra.slice(4).forEach((c, i) => check(`a layer ${["hidden", "turned"][i]} in the file is no pass, and said so (${c.run.stdout.split("\n")[0]?.slice(-300)})`, c.run.status === 1 && new RegExp(i ? "turned, flipped or skewed in the file" : "hidden in the file").test(c.run.stdout)));
  const effects = results[right.indexOf("effects")]?.verdict.notCompared ?? [];
  check(`effects no spec can say are named, a text's shadow it can is not (${JSON.stringify(effects)})`, !effects.some((s) => /drop shadow|^text shadow/.test(s)) && ["clip path or mask \u00d71", "blend mode \u00d71"].every((w) => effects.some((s) => s.startsWith(w))));
  const lossy = results[right.indexOf("borders")]?.verdict.notCompared ?? [];
  check(`a border's style and colours, a legend's gap and a cut-off value are named too (${JSON.stringify(lossy)})`, ["border's style", "border sides in several colours", "gap in a fieldset's border", "where a field cuts off"].every((w) => lossy.some((s) => s.startsWith(w))));
  // (the words, each of them, in any case, in every file of the captures and the checks and in all that was printed)
  const leaked = new RegExp(SECRET.split(" ").join("|"), "i"), files = fs.readdirSync(path.join(project, "design"), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  const leaks = [...files.filter((f) => leaked.test(f) || leaked.test(fs.readFileSync(f, "utf8"))), ...[...caps, ...results.map((c) => c.run)].flatMap((r) => (leaked.test(r.stdout + r.stderr) ? ["(printed)"] : []))];
  check(`a text the page masks is written and compared as its dots, and its words are in none of ${files.length} files (${leaks.slice(0, 5).join(", ")})`, leaks.length === 0 && files.some((f) => f.endsWith("masked@1280.json") && fs.readFileSync(f, "utf8").includes(DOTS)));
  const cloned = results[right.indexOf("cloned")], kept = (cloned ? walk(cloned.root) : []).find((x) => x.text?.startsWith("Words that a marker"));
  check(`the word a marker's padding keeps off a line has that room after it, at the end of the text (${JSON.stringify(kept?.runs?.slice(-1))})`, kept?.runs?.at(-1)?.text === "e\u2060" && kept.runs.at(-1)?.font?.letterSpacing?.value === 6);
  right.forEach((n, i) => { const c = results[i]; if (c) check(`${n}: written as captured, it passes (${told(c)})`, c.run.status === 0 && c.report?.verdict === "pass" && /^PASS /m.test(c.run.stdout)); });
  wrong.forEach(([what, , , , field, words], i) => {
    const c = results[right.length + i];
    if (!c) return;
    const id = words === undefined ? undefined : walk(c.root).find((x) => x.text === words)?.id, hits = (c.report?.deltas ?? []).filter((d) => field.test(d.field) && (words === undefined || d.nodeId === id));
    check(`wrong: ${what} (${told(c)})`, c.run.status === 1 && c.report !== null && c.report.verdict !== "pass" && hits.length > 0);
  });
  results.slice(-since.length).forEach((c, i) => { check(`the page was given something no layer of the file is there for, a ${since[i]}: no pass, and said so (${told(c)}; ${c.run.stdout.split("\n")[0]?.slice(-220)})`, c.run.status === 1 && /^NOT A PASS /m.test(c.run.stdout) && (since[i] === "fill" || /draws what it did not at the capture/.test(c.run.stdout))); });
  const [gradient, never, less] = results.slice(-9 - since.length);
  check(`a page on a gradient is no pass, and it says why (${gradient ? told(gradient) : ""})`, gradient?.run.status === 1 && gradient.report?.deltas.length === 0 && gradient.report.fieldsNotMeasured.some((g) => g.field === "background" && /no one colour/.test(g.why ?? "")));
  check(`what never shows, though it is scrolled to, is no pass (${never ? told(never) : ""})`, never?.run.status === 1);
  check(`text the page no longer has beside its boxes is not measured, and is no pass (${less ? told(less) : ""})`, less?.run.status === 1 && less.report?.notMeasured.length === 1 && /capture the page again/.test(less.report.notMeasured[0]?.why ?? ""));
  const padded = results[right.length + wrong.findIndex(([, cap]) => cap === "padded")]?.report?.deltas[0] as { note?: string } | undefined;
  check(`…and the padding is named as the reason (${padded?.note})`, /8px of padding, border or margin of their own/.test(padded?.note ?? ""));
  const images = results[right.indexOf("images")], said = images?.verdict.notCompared ?? [];
  check(`what the check did not compare is said, on screen and in the verdict file (${JSON.stringify(said)})`, /^NOT COMPARED /m.test(images?.run.stdout ?? "") && ["transform", "image fill \u00d7"].every((w) => said.some((s) => s.includes(w))));
  // (#543) on a Mac the generic monospace family is drawn in Courier, which Figma does not offer: its stand-in is written and
  // compared, and both the capture and the check say so; anywhere else the font drawn is written, and nothing is said
  const generic = results[right.indexOf("generic")], code = (readJson("design/capture/generic.capture.json") as { widths: Array<{ fonts: Array<{ family: string }>; approximated: Record<string, { count: number }>; notes: string[] }> }).widths[0];
  const families = (code?.fonts ?? []).map((f) => f.family), stood = code?.approximated["generic-font"]?.count ?? 0, told543 = (generic?.verdict.notCompared ?? []).filter((w) => /generic font family/.test(w));
  check(`no text of the capture asks the file for Courier, or for a font called monospace (${families.join(", ")})`, families.length > 0 && !families.some((f) => /^(courier|monospace)$/i.test(f)));
  if (process.platform === "darwin") check(`a Mac's Courier is written as Courier New, counted as approximated and named beside the verdict (${stood}; ${JSON.stringify(told543)}; ${JSON.stringify(code?.notes)})`,
    families.includes("Courier New") && stood === 7 && told543.length === 1 && (code?.notes ?? []).some((n) => /drawn in Courier, which Figma does not offer: written in Courier New/.test(n) && /"No Such Mono Face"/.test(n)) && /written in a stand-in/.test(generic?.run.stdout ?? ""));
  else check(`where the browser draws another font, that one is written and nothing is approximated (${stood})`, stood === 0 && told543.length === 0);
  // (the marker of an item that is all code: of its list's font, as the plain item's beside it; one with a font of its own, in
  // that — where the item has words of its own the marker is written in the item's font, as it always was)
  const bullets = walk(readJson("design/capture/markers@1280.json") as IrNode).filter((n) => n.text === "\u2022").map((n) => `${n.font?.family} ${n.font?.weight}`);
  check(`the marker of an item that is all code is in the font of the plain item's beside it, under a family the browser lacks (${bullets.join(", ")})`, bullets.length === 6 && bullets[0] === bullets[1] && bullets[2] !== undefined && !/^(no such face|monospace|courier) (regular|bold)$/i.test(bullets[2]));
  check(`a marker the page gives a font of its own, on an item that is all code, is written in the font it is drawn in: not in the item's (${bullets[4]}; the item's: ${bullets[5]})`, bullets[4] !== undefined && bullets[5] !== undefined && bullets[4] !== bullets[5] && !/^courier/i.test(bullets[4]));
  // (#298: each is compared or named, never both and never neither)
  const paints = results[right.indexOf("paints")], unsaid = paints?.verdict.notCompared ?? [];
  check(`shadows and gradients are compared; the ones not written, and what a shadow keeps from being read, are named (${JSON.stringify(unsaid)})`,
    ["shadow \u00d71 (on the page", "gradient \u00d71 (on the page", "shadow's spread on a layer that something sticks out of", "width \u00d71", "x (frame-relative) \u00d71", "image fill"].every((w) => unsaid.some((s) => s.startsWith(w))) && !unsaid.some((s) => /drop shadow|inner shadow|gradient fill/.test(s)));
  const blur = results[right.length + wrong.findIndex(([what]) => what.startsWith("a shadow of another blur"))]?.report?.deltas ?? [], swapped = results[right.length + wrong.findIndex(([what]) => what.startsWith("a gradient whose stops"))]?.report?.deltas ?? [];
  const why = (rows: Row[]): string[] => rows.map((d) => String((d as { note?: string }).note));
  check(`one mistake is one difference, which says what (${JSON.stringify([why(blur), why(swapped)])})`, blur.length === 1 && why(blur)[0] === "radius 5 in the file, 15 on the page" && swapped.length === 1 && why(swapped)[0] === "stop 1 colour #ec4899 in the file, #6366f1 on the page");
  const drawnOtherwise = results[right.indexOf("paints3")]?.verdict.notCompared ?? [];
  check(`what Figma draws otherwise than the page is named, each kind (${JSON.stringify(drawnOtherwise)})`, ["inset shadow over what is in its box", "shadow of a box that something sticks out of", "shadow of a picture or gradient with see-through parts", "shadow beside a ring"].every((w) => drawnOtherwise.some((s) => s.startsWith(w))));
  // (a page map that does not say which shadows are fitted, of a screen written without)
  const natural = await verify("paints2", "paints2", (all) => { for (const [id, type] of [["inner", "inner_shadow"], ["thick", "drop_shadow"]] as const) { const e = named(all, id).effects?.[0]; if (e?.type === type) delete e.spread; } }, false, true);
  check(`written as the shadows are on the page, by a page map without a word of fitted ones: it passes (${told(natural)})`, natural.run.status === 0);
  const more = results[right.indexOf("paints2")]?.verdict.notCompared ?? [], given = await verify("paints2", "paints2-word"), older = await verify("paints", "paints", (all) => { text(all, "Shaded in the middle").renderBox = { x: 204.3, y: 0, w: 239.4, h: 12 }; }, true); // (the ink of its letters alone)
  check(`an inset shadow in a border is named (${JSON.stringify(more)})`, more[0]?.startsWith("place of an inset shadow beside a border") === true && !more.some((s) => /^(drop |inner )?shadow/.test(s)));
  check(`a word given a shadow of its own is named to look at (${told(given)}; ${JSON.stringify(given.verdict.notCompared)})`, given.verdict.notCompared?.includes("shadow \u00d71") === true);
  check(`written by a capture from before there were any: nothing is compared, a right build passes (${told(older)})`, older.run.status === 0 && older.report?.deltas.length === 0);
  const plain = results[right.indexOf("words")];
  check("…and a page all of which is compared has no such line", plain !== undefined && !/NOT COMPARED/.test(plain.run.stdout) && plain.verdict.notCompared === undefined);
}

void (async () => {
  try {
    await e2e();
  } catch (e) {
    check(`the suite ran to the end (${e instanceof Error ? e.stack ?? e.message : String(e)})`, false);
  } finally {
    void server.stop(true);
    fs.unlinkSync(path.join(project, "node_modules"));
    fs.rmSync(project, { recursive: true, force: true });
    report();
  }
})();

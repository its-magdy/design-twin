// The text of an ordinary page, a small case each: what a page capture must bring into Figma as the browser draws it
// (test/capture-text.test.ts draws each capture back and compares it letter by letter; the live check of a capture writes the
// same page into Figma). Invented words only. `sheet` is the page they stand on, each in a box of its own.

/** Words that wrap whatever font draws them. */
export const LONG = "Words that go on over several lines, whatever font this machine draws them with, and then some more of them";
export const SHORT = "A short line";
/** Words the longest of which is as wide as a box of `min-content`. */
export const FULL = "Words so incomprehensible that go on";
const W = "width:200px;";
const p = (style: string, html = LONG, cls = ""): string => `<p${cls ? ` class="${cls}"` : ""} style="margin:0;${style}">${html}</p>`;
/** A few Hebrew words. */
const HEB = "\u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 \u05d0\u05d7\u05ea ", HEB1 = "\u05de\u05d9\u05dc\u05d9\u05dd";
const pill = (html: string, style = "padding:2px 8px"): string => `<span style="background:#dbeafe;border-radius:9px;${style}">${html}</span>`;
const code = (html: string, style = "padding:2px 6px"): string => `<code style="font:14px/20px 'Courier New';background:#f3f4f6;${style}">${html}</code>`;

/** The rules the cases share. */
export const TEXT_CSS = `*{box-sizing:border-box}body{margin:0;font:16px/20px Arial;color:#18181b;background:#fff}
.fl::first-letter{font-size:32px;color:#b91c1c;font-weight:700}.fs::first-letter{color:#b91c1c;font-weight:700}.fn::first-line{color:#1d4ed8;font-weight:700}
.fu::first-line{text-transform:uppercase;letter-spacing:1px}.il::first-letter{-webkit-initial-letter:3;initial-letter:3;color:#b91c1c;margin-right:6px}.i2::first-letter{-webkit-initial-letter:2;initial-letter:2}
.pad::first-letter{padding-right:8px;color:#1d4ed8}`;

/** [name, its html]. */
export const TEXT_CASES: ReadonlyArray<readonly [string, string]> = [
  // ---- paragraphs, headings, lists, links
  ["paragraph", p(W)],
  ["heading over a paragraph", `<h2 style="margin:0 0 8px;font:bold 22px/28px Arial;${W}">A heading on two lines here</h2>${p(W)}`],
  ["bulleted list", `<ul style="margin:0;padding-left:24px;${W}"><li>${SHORT}</li><li>${LONG}</li><li>With <b>bold</b> in it</li></ul>`],
  ["numbered list", `<ol style="margin:0;padding-left:28px;${W}"><li>${SHORT}</li><li>${LONG}</li></ol>`],
  ["link in the words", p(W, `Read <a href="#a">the whole guide</a> before you start with any of it`)],
  ["link with padding", p(W, `Read <a href="#a" style="padding:0 5px;border-bottom:2px solid #1d4ed8">the guide</a> before you start with any of it`)],
  // ---- bold and code inside text
  ["bold and italic in the words", p(W, `Words <b>that go on</b> over <i>several lines</i>, whatever <b><i>font this</i></b> machine draws them with`)],
  ["code without padding", p(W, `Run ${code("bun install", "")} first, then start it again`)],
  ["code with padding", p(W, `Run ${code("bun install")} first, then ${code("bun start")} to see it run`)],
  ["code with padding, one line", p("", `Run ${code("bun install")} first`)],
  ["code starts the text", p(W, `${code("bun install")} comes first, and then the rest of the words`)],
  ["code ends the text", p("", `First run ${code("bun install")}`)],
  ["kbd with a border and a margin", p("", `Press <kbd style="font:12px/16px 'Courier New';border:1px solid #888;padding:1px 5px;margin:0 3px">Esc</kbd> to leave`)],
  ["mark with padding", p(W, `Some words with <mark style="padding:0 4px">a highlighted part of them</mark> that goes on after it`)],
  ["mark that starts a line", p(W, `Some words before it, <mark style="padding:0 6px">highlighted parts</mark> that go on after it`)],
  ["padding in padding", p(W, `Words <b style="padding:0 5px">bold <i style="padding:0 3px">and slanted</i></b> then plain ones again until it wraps`)],
  ["code with padding, right to left", p(`direction:rtl`, `\u05de\u05d9\u05dc\u05d9\u05dd <span style="padding:0 6px">\u05d1\u05e9\u05d5\u05e8\u05d4</span> \u05d0\u05d7\u05ea`)],
  ["padding touching a word", p("", `a<span style="padding:0 6px;background:#fde68a">b</span>c and <span style="margin-left:-3px">closer</span>`)],
  ["code beside a block", `<div style="${W}">Run ${code("this")} now<div style="background:#eee">The block</div></div>`],
  // ---- spacing
  ["letter spacing", p(`${W}letter-spacing:2px`)],
  ["negative letter spacing", p(`${W}letter-spacing:-0.5px`)],
  ["word spacing", p(`${W}word-spacing:8px`)],
  ["negative word spacing", p(`${W}word-spacing:-2px`)],
  ["word and letter spacing, a bold word", p(`${W}word-spacing:5px;letter-spacing:1px`, `Words <b>that go</b> on over several lines, whatever font this machine draws`)],
  ["word spacing on a part", p(W, `Words that <span style="word-spacing:10px">go on over several</span> lines, whatever font this machine draws`)],
  ["word spacing, centred", p(`${W}word-spacing:8px;text-align:center`)],
  ["word spacing, one line in a row", `<div style="display:flex;gap:10px"><span style="word-spacing:6px">One two three</span><span>After it</span></div>`],
  // ---- indents
  ["indent", p(`${W}text-indent:40px`)],
  ["indent as a percentage", p(`${W}text-indent:10%`)],
  ["indent, one line", p(`${W}text-indent:40px`, SHORT)],
  ["indent and a line break", p(`${W}text-indent:30px`, `First of them<br>Second line, which goes on over more than one`)],
  ["hanging indent", `<div style="padding-left:24px;${W}text-indent:-24px">${LONG}</div>`],
  ["indent in a row", `<div style="display:flex;${W}">${p("flex:1;text-indent:30px")}</div>`],
  ["indent, painted", p(`${W}background:#fef3c7;padding:8px;text-indent:30px`)],
  ["indent inherited", `<div style="text-indent:24px;${W}">${p("")}${p("", SHORT)}</div>`],
  ["indent, centred", p(`${W}text-indent:40px;text-align:center`)],
  ["indent, at the right", p(`${W}text-indent:-20px;text-align:right`)],
  ["indent, justified", p(`${W}text-indent:30px;text-align:justify`)],
  ["indent beside a block", `<div style="${W}text-indent:30px">${LONG}<div style="background:#eee">The block</div></div>`],
  ["indent, bold first word", p(`${W}text-indent:30px`, `<b>Words</b> that go on over several lines, whatever font this machine draws`)],
  ["indent, right to left", p(`${W}direction:rtl;text-indent:30px`, "\u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 \u05d0\u05d7\u05ea ".repeat(5))],
  ["hanging indent, one line", `<div style="padding-left:24px;${W}text-indent:-24px">${SHORT}</div>`],
  ["hanging indent in a list", `<ul style="margin:0;padding:0;list-style:none;${W}"><li style="padding-left:20px;text-indent:-20px">1. ${LONG}</li><li style="padding-left:20px;text-indent:-20px">2. ${SHORT}</li></ul>`],
  ["indent, centred, one line", p(`${W}text-indent:40px;text-align:center`, SHORT)],
  ["indent, an icon first", p(`${W}text-indent:20px`, `<svg width="16" height="16"><rect width="16" height="16" fill="#16a34a"/></svg> ${LONG}`)],
  ["indent beside a float", `<div style="${W}"><div style="float:right;width:60px;height:30px;background:#c7d2fe"></div>${p("text-indent:24px")}</div>`],
  // ---- tabs and spaces that are kept
  ["preformatted lines", `<pre style="margin:0;font:13px/18px 'Courier New'">if (a) {\n  go(a);\n\tstop();\n}</pre>`],
  ["tabs in columns", `<pre style="margin:0;font:13px/18px 'Courier New';tab-size:4">a\tone\nbbb\ttwo</pre>`],
  ["pre-wrap", p(`${W}white-space:pre-wrap`, `Two  spaces   three\n  and an indented line that goes on`)],
  ["no-break spaces", p("", `10&nbsp;000&nbsp;&nbsp;km`)],
  // ---- first letter, first line
  ["first letter, bigger", p(W, LONG, "fl")],
  ["first letter, one line", p("", SHORT, "fl")],
  ["first letter, colour only", p(W, LONG, "fs")],
  ["first letter with padding", p(W, LONG, "pad")],
  ["first letter by a rule on the box around", `<div class="fs" style="${W}">${p("")}${p("", SHORT)}</div>`],
  ["first letter in quotes", p(W, `\u201c${LONG}`, "fl")],
  ["first letter in a bold word", p(W, `<b>Words</b> that go on over several lines, whatever font`, "fs")],
  ["first letter beside a block", `<div class="fs" style="${W}">${LONG}<div>The block</div></div>`],
  ["initial letter", p(W, LONG + " so that they reach further down", "il")],
  ["initial letter, two lines", p(W, LONG, "i2")],
  ["first line", p(W, LONG, "fn")],
  ["first line, one line", p("", SHORT, "fn")],
  ["first line in capitals", p(W, LONG, "fu")],
  ["first line, a link in it", p(W, `Words <a href="#a">that go on</a> over several lines, whatever font this machine draws`, "fn")],
  ["first line by a rule on the box around", `<div class="fn" style="${W}">${p("")}${p("", SHORT)}</div>`],
  ["first line and first letter", p(W, LONG, "fn fs")],
  // ---- case, lines
  ["capitals", p(`${W}text-transform:uppercase`)],
  ["capitalised", p(`${W}text-transform:capitalize`)],
  ["underlined, struck", p(W, `<u>Underlined words</u> and <s>struck ones</s>, then plain ones again`)],
  // ---- alignment
  ["centred", p(`${W}text-align:center`)],
  ["at the right", p(`${W}text-align:right`)],
  ["justified", p(`${W}text-align:justify`)],
  ["code with padding, centred", p(`${W}text-align:center`, `Run ${code("bun install")} first, then start it again and see`)],
  ["code with padding, at the right", p(`${W}text-align:right`, `Run ${code("bun install")} first, then start it again and see`)],
  // ---- wrapping
  ["line breaks", p(W, `One line<br>Two lines<br>Three lines`)],
  ["balanced", p(`${W}text-wrap:balance`)],
  ["balanced, centred", p(`${W}text-wrap:balance;text-align:center`)],
  ["pretty", p(`${W}text-wrap:pretty`, LONG + " it")],
  ["words the page hyphenates", p(`width:120px;hyphens:auto`, "Extraordinary misunderstandings of incomprehensible responsibilities everywhere")],
  ["soft hyphens", p(`width:120px`, "Some ex&shy;traor&shy;di&shy;nary mis&shy;under&shy;stand&shy;ings here")],
  ["a word that breaks", p(`width:90px;overflow-wrap:anywhere`, "Incomprehensibilities")],
  // ---- one line in a tight box or row
  ["button", `<button style="border:0;background:#e5e7eb;padding:8px 16px;font:14px/20px Arial">Save changes</button>`],
  ["pills in a row", `<div style="display:flex;gap:8px">${["One", "Two words", "Three"].map((t) => `<span style="background:#e0e7ff;border-radius:9px;padding:2px 8px;font:12px/16px Arial">${t}</span>`).join("")}</div>`],
  ["label and value", `<div style="display:flex;justify-content:space-between;${W}"><span>Label</span><b>12 items</b></div>`],
  // ---- text beside blocks
  ["plain text over a longer bold block", `<div>Short<h2 style="margin:0;font:bold 18px/24px Arial">A very long bold heading below it</h2></div>`],
  ["…in an inline element of its own", `<div><span>Short</span><h2 style="margin:0;font:bold 18px/24px Arial">A very long bold heading below it</h2></div>`],
  ["…after the block, in italic around it", `<div style="font-style:italic"><div style="font-style:normal">An upright block that is longer than it</div>Slanted</div>`],
  ["…in a box without a box", `<div><span style="display:contents;color:#b91c1c;font-weight:700">Bold red</span><div>A much longer block of plain words below</div></div>`],
  // ---- words that do not show
  ["hidden word", p("", `Shown <span style="visibility:hidden">not shown</span> words`)],
  ["transparent word", p("", `Shown <span style="opacity:0">not shown</span> words`)],
  ["see-through colour", p("", `Shown <span style="color:transparent">not shown</span> words`)],
  ["hidden word first", p("", `<span style="visibility:hidden">Not</span> shown at first`)],
  ["hidden word in wrapped text", p(W, `Words <span style="visibility:hidden">that go</span> on over several lines, whatever font this machine draws`)],
  ["hidden words over a line's end", p(W, `Words that go on <span style="visibility:hidden">over several lines, whatever</span> font this machine draws them with`)],
  // ---- another size than its style says
  ["zoom", `<div style="zoom:1.5;width:180px">${p("letter-spacing:1px", LONG.slice(0, 60))}</div>`],
  ["zoom, painted", `<p style="margin:0;zoom:1.5;width:120px;padding:6px 10px;border:2px solid #1d4ed8;border-radius:6px;background:#dbeafe">${SHORT}</p>`],
  ["zoom in a zoom", `<div style="zoom:2;width:140px"><div style="zoom:.75">${p("word-spacing:4px;text-indent:20px", LONG.slice(0, 60))}</div></div>`],
  ["zoom, a row", `<div style="zoom:1.25;display:flex;gap:8px;padding:4px"><b>One</b><span>Two</span></div>`],
  ["zoom, code with padding", `<div style="zoom:1.25">${p("", `Run ${code("bun install")} first`)}</div>`],
  ["zoom, a list", `<ul style="zoom:1.25;margin:0;padding-left:24px"><li>${SHORT}</li><li>Another</li></ul>`],
  ["scale", `<div style="scale:1.25;transform-origin:0 0;width:180px">${p("letter-spacing:1px", LONG.slice(0, 60))}</div>`],
  ["transform: scale", `<p style="margin:0;transform:scale(1.5);transform-origin:0 0;width:120px;padding:6px 10px;border:2px solid #1d4ed8;background:#dbeafe">${SHORT}</p>`],
  // ---- a line that just fills its box, whatever font draws it: Figma can need up to a pixel more for it
  ["full: a paragraph", p("width:min-content", FULL)],
  ["full: centred", p("width:min-content;text-align:center", FULL)],
  ["full: at the right", p("width:min-content;text-align:right", FULL)],
  ["full: justified", p("width:min-content;text-align:justify", FULL)],
  ["full: a heading", `<h2 style="margin:0;font:bold 22px/28px Arial;width:min-content">${FULL}</h2>`],
  ["full: spaced, indented, zoomed", `<div style="zoom:1.25;width:min-content">${p("letter-spacing:1px;word-spacing:3px;text-indent:4px", FULL)}</div>`],
  ["full: code with padding", p("width:min-content", `Run ${code("installations")} here first`)],
  ["full: a link and a list", `<ul style="margin:0;padding-left:24px;width:min-content"><li>${FULL}</li><li><a href="#a">Incomprehensible</a></li></ul>`],
  ["full: a table", `<table style="border-collapse:collapse"><tr><td style="padding:4px;width:1px">${FULL}</td><td style="padding:4px;width:1px;text-align:right">Beside words</td></tr></table>`],
  ["full: a button", `<button style="border:0;background:#e5e7eb;padding:8px 16px;font:14px/20px Arial;width:min-content">Save everything</button>`],
  ["full: beside a float", `<div style="width:240px"><div style="float:right;width:60px;height:200px;background:#c7d2fe"></div>${p("width:min-content", FULL)}</div>`],
  ["full: beside a block", `<div style="width:min-content">${FULL}<div style="background:#eee">Block</div></div>`],
  ["full: in a column", `<div style="display:flex;flex-direction:column;gap:6px;width:min-content">${p("", FULL)}${p("", "Below it")}</div>`],
  ["full: in a column, centred", `<div style="display:flex;flex-direction:column;gap:6px;width:min-content;text-align:center">${p("", FULL)}${p("", "Below it")}</div>`],
  ["full: in a column, at the right", `<div style="display:flex;flex-direction:column;gap:6px;width:min-content;text-align:right">${p("", FULL)}${p("", "Below it")}</div>`],
  ["full: in a column, justified", `<div style="display:flex;flex-direction:column;gap:6px;width:min-content;text-align:justify">${p("", FULL)}${p("", "Below it")}</div>`],
  ["full: in a column, after a line that is nearly as long", `<div style="display:flex;flex-direction:column;gap:6px;width:min-content">${p("", "Words incomprehensibly incomprehensible at once")}${p("", "Below it")}</div>`],
  ["full: in a row", `<div style="display:flex;gap:6px;width:min-content">${p("", FULL)}${p("", "Beside it")}</div>`],
  ["full: grows in a row", `<div style="display:flex;gap:6px;width:min-content"><b>Label</b><i>more</i>${p("flex:1", FULL)}</div>`],
  ["full: in a growing column", `<div style="display:flex;gap:6px;width:min-content"><b>Label</b><i>more</i><div style="flex:1;background:#eef2ff">${p("", FULL)}${p("", "Below")}</div></div>`],
  ["full: a painted row", `<div style="display:flex;justify-content:center;text-align:center;width:min-content;padding:6px 10px;background:#dbeafe">${FULL}</div>`],
  ["full: beside an icon in a row", `<div style="display:flex;gap:6px;width:min-content"><svg width="16" height="16" style="flex:none"><rect width="16" height="16" fill="#16a34a"/></svg>${FULL}</div>`],
  ["full: a wrapping row", `<div style="display:flex;flex-wrap:wrap;gap:8px;width:max-content"><span>First</span><span>Second one</span><span>Third</span><b>Last</b></div>`],
  ["full: a wrapping row of two lines", `<div style="width:max-content;max-width:300px"><div style="display:flex;flex-wrap:wrap;column-gap:8px;width:max-content;align-items:flex-start">${p("", "ABCD")}${p("", "EFGH<br>IJKL")}${p("", "MNOP")}</div></div>`],
  ["full: a grid", `<div style="display:grid;grid-template-columns:repeat(3,max-content);gap:4px 8px;width:max-content">${["Name", "Total<br>paid", "Date", "Longer name", "12", "Monday"].map((t) => `<span>${t}</span>`).join("")}</div>`],
  ["full: wrapped words in a grid", `<div style="display:grid;grid-template-columns:min-content min-content;gap:8px;width:max-content">${p("", FULL)}${p("text-align:center", FULL)}</div>`],
  ["full: one line in a column", `<div style="display:inline-flex;flex-direction:column"><b>A longer title</b><span>Below</span></div>`],
  ["padding that keeps a word off the line above", p("width:240px", `Run ${code("bun install")} first, then ${code("bun start")}`)],
  ["padding that keeps a word off the line above, in a column", `<div style="display:flex;flex-direction:column;width:240px">${p("", `Run ${code("bun install")} first, then ${code("bun start")}`)}</div>`],
  ["code ends a centred line", p(`${W}text-align:center`, `Run ${code("bun", "padding:2px 14px")}`)],
  ["a word longer than its box", p("width:60px", "An incomprehensible word")],
];
/** …and what the ends of a line, a direction, a character, a column do to them. (A page of their own: a spec holds 500 layers.) */
export const MORE_CASES: ReadonlyArray<readonly [string, string]> = [
  // ---- words that run the other way
  ["a right-to-left word in the text", p("", `The word <b>${HEB1}</b> means words`)],
  ["a right-to-left word with padding", p("", `The word <b style="padding:0 9px 0 5px">${HEB1}</b> means words`)],
  ["right-to-left words that wrap", p(W, `Some words and <i>${HEB.trim()}</i> are three of them here, <b>${HEB1}</b>`)],
  ["a name in right-to-left text", p(`${W}direction:rtl`, `${HEB}<b>Google</b> ${HEB}${HEB}`)],
  ["a plain name in right-to-left text", p(`${W}direction:rtl`, `${HEB}Google ${HEB}${HEB}`)],
  ["a name with padding in right-to-left text", p("direction:rtl", `${HEB}<b style="padding:0 9px 0 5px">Google Docs</b> ${HEB}`)],
  ["a number in right-to-left text", p("direction:rtl", `${HEB}<b>1,234.50</b> ${HEB1}`)],
  ["right-to-left text that starts with padding", p("direction:rtl", `<span style="padding:0 6px">${HEB1}</span> ${HEB}`)],
  ["right-to-left text that starts with padding, wrapped", p(`${W}direction:rtl`, `<span style="padding:0 6px">${HEB1}</span> ${HEB.repeat(4)}`)],
  ["centred right-to-left pill", p("direction:rtl;text-align:center", pill(HEB1))],
  // ---- padding at the ends of a line that is centred or at the right
  ["a pill, centred", p("text-align:center", pill("New"))],
  ["a pill, at the right", p("text-align:right", pill("New"))],
  ["two links, centred", p("text-align:center", `<a href="#a" style="padding:0 12px">Terms</a><a href="#b" style="padding:0 12px">Privacy</a>`)],
  ["padding before, centred", p("text-align:center", `<b style="padding-left:20px">New</b> words`)],
  ["padding after, centred", p("text-align:center", `Words <b style="padding-right:20px">New</b>`)],
  ["a pill in a cell, centred", `<table style="width:280px"><tr><td>Name</td><td style="text-align:center">${pill("Active")}</td><td style="text-align:right">$5</td></tr></table>`],
  ["a padded label in a button", `<button style="width:200px;padding:8px;border:0;background:#e5e7eb;font:14px/20px Arial"><span style="padding:0 6px">Save it</span></button>`],
  ["a pill in a column, centred", `<div style="display:flex;flex-direction:column;width:240px;text-align:center"><b>Title</b><p style="margin:0">${pill("New")}</p></div>`],
  ["a pill in a column, at the right", `<div style="display:flex;flex-direction:column;width:240px;text-align:right"><b>Title</b><p style="margin:0">${pill("New")}</p></div>`],
  ["padding at both ends, centred, wrapped", p(`${W}text-align:center`, `${pill("Words")} that go on over several lines and then ${pill("end")}`)],
  ["a pill by itself on a centred line", p(`${W}text-align:center`, `Words that go on over the line ${pill("Incomprehensibles")} and on`)],
  ["code that fills a button", `<button style="border:0;background:#e5e7eb;padding:8px 12px;font:14px/20px Arial">Run ${code("bun")}</button>`],
  ["a list with its bullets inside", `<ul style="list-style-position:inside;margin:0;padding:0;${W}"><li>${LONG.slice(0, 60)}</li><li>${SHORT}</li><li>${code("bun")} first</li></ul>`],
  ["a grid of names and values", `<div style="display:grid;grid-template-columns:auto auto;gap:4px 12px;width:max-content">${["Name", "A long value here", "Mail", "x@y.z"].map((t) => `<span>${t}</span>`).join("")}</div>`],
  // ---- padding at the start of a line after a break
  ["padding after a break", p("", `One line<br>${code("bun install")} is the next`)],
  ["margins after a break", p("", `Name<br><span style="margin-left:20px">indented second</span><br><b style="padding-left:40px">third</b>`)],
  ["padding after a break, wrapped", p(W, `One line<br>${code("bun install")} is the next one, which goes on<br>${code("bun")} last`)],
  ["padding after a break, centred", p("text-align:center", `One line<br>${pill("New")} is here<br>${pill("Two")}`)],
  ["padding after a break, at the right", p("text-align:right", `Words ${pill("New")}<br>One line ${pill("more")}`)],
  ["padding after a break, the widest line", `<div style="text-align:center">${pill("New")} is the widest one<br>One line<div>A block</div></div>`],
  ["padding over a break", p("", `<b style="padding:0 10px">One<br>two</b> and on`)],
  // ---- see-through words, boxes on every line, columns
  ["half see-through words", p(W, `Words <span style="opacity:.5">half seen <b style="opacity:.5">and less</b></span> and others that wrap`)],
  ["padding on every line", p("width:160px", `<mark style="padding:0 6px;-webkit-box-decoration-break:clone;box-decoration-break:clone">Words that a marker goes over, line by line</mark>`)],
  ["padding on every line, in a text", p("width:160px", `So <mark style="padding:0 6px;-webkit-box-decoration-break:clone;box-decoration-break:clone">words that a marker goes over, line</mark> by line`)],
  ["columns", `<div style="columns:2;width:300px;column-gap:16px">${LONG}</div>`],
  ["columns, a paragraph over both", `<div style="columns:2;width:300px;column-gap:16px"><p style="margin:0 0 6px">Short ones</p><p style="margin:0">${LONG} ${code("code")}</p></div>`],
  // ---- both ends of lines read from the right, bullets inside, items one line fills
  ["right-to-left lines, the first with padding", p("direction:rtl", `${pill(HEB1)}<br>${HEB}`)],
  ["right-to-left lines, the last with padding", p("direction:rtl", `${HEB}<br>${pill(HEB1)}`)],
  ["right-to-left lines with padding, centred", p("direction:rtl;text-align:center", `${pill(HEB1, "padding:2px 14px 2px 4px")}<br>${HEB}`)],
  ["right-to-left words at the right of a page that is not", p("text-align:right", `${HEB}<br>${pill(HEB1)}`)],
  ["right-to-left text, padding at a line's start", p(`${W}direction:rtl`, `${HEB.repeat(2)}<b style="padding:0 12px">${HEB}</b>${HEB}`)],
  ["two padded names in right-to-left text", p("direction:rtl", `${HEB}<b style="padding:0 8px">Google</b> <b style="padding:0 3px">Docs</b> ${HEB}`)],
  ["two padded links in right-to-left text", p("direction:rtl", `<a href="#a" style="padding:0 6px">One</a><a href="#b" style="padding:0 6px">Two</a>`)],
  ["a list with its bullets inside, centred", `<ul style="list-style-position:inside;margin:0;padding:0;${W}text-align:center"><li>${LONG.slice(0, 60)}</li><li>${SHORT}</li></ul>`],
  ["a list with its bullets inside, right to left", `<ul style="direction:rtl;list-style-position:inside;margin:0;padding:0;${W}"><li>${HEB.repeat(2)}</li><li>${HEB1}</li></ul>`],
  ["items with their bullets inside, in a row", `<ul style="display:flex;gap:10px;list-style-position:inside;margin:0;padding:0"><li>Two words</li><li>Home</li></ul>`],
  ["an indented item in a row", `<div style="display:flex;gap:8px"><p style="margin:0;text-indent:20px">Two words</p><b>Next</b></div>`],
  ["letter spacing, centred and at the right", `<div style="${W}letter-spacing:4px">${p("text-align:center", "Total")}${p("text-align:right", "Total")}${p("text-align:center", "Total of all of these here")}</div>`],
  ["letter spacing, labels in a row", `<div style="display:flex;gap:8px;letter-spacing:3px"><span>One</span><span>Two</span></div>`],
  ["code whose end keeps it off the line above", p("width:120px", `See ${code("a very long code here")} ok`)],
  ["a margin to the left at a line's start", `<div style="padding-left:20px">${p("", `Name<br><b style="margin-left:-10px">two</b> b`)}</div>`],
  ["a word longer than its box, in a column", `<div style="display:flex;flex-direction:column;width:60px">${p("", "An incomprehensible word")}<b>Below</b></div>`],
  ["a word longer than its box, in a row", `<div style="display:flex;gap:4px;width:60px">${p("flex:1;min-width:0", "An incomprehensible word")}<b>x</b></div>`],
  ["full: spaces that are kept, in a column", `<div style="display:flex;flex-direction:column;width:min-content">${p("white-space:pre-wrap", "Words  so incomprehensible that")}<b>x</b></div>`],
];

export const COLUMNS = 4, CELL_W = 360, CELL_H = 230, SHEET_W = 1500;
/** The page some of the cases stand on. */
export const sheet = (cases: ReadonlyArray<readonly [string, string]> = TEXT_CASES): string => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Text</title><style>${TEXT_CSS}</style><body>` +
  cases.map(([, html], i) => `<section style="position:absolute;left:${20 + (i % COLUMNS) * CELL_W}px;top:${20 + Math.floor(i / COLUMNS) * CELL_H}px;width:300px">${html}</section>`).join("\n") + "</body></html>";

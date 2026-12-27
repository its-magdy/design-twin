// Text and blocks beside floats in a page capture (#530, #531): every ordinary float layout, captured by the real thing
// (capture-page.ts captureWidth, in chromium), its spec drawn back as Figma would show it — frames and texts at their places,
// in the order of the layers, each text wrapped in its own box — and compared with the page, pixel by pixel. What covers what,
// where each line starts and which words it holds must be the page's. Then the texts themselves: how one is divided, what
// stays one, and what the report says of a float Figma cannot show.
// Locally this prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-floats.test.ts
import path from "node:path";
import type { Browser } from "playwright";
import { check, report } from "./assert.ts";
import { decodePng } from "../bridge/src/png.ts";
import type { TreeNodeSpec, TreeRunFont } from "../bridge/src/tree-spec.ts";
import { ImageBudget, captureWidth, type WidthResult } from "../design-to-code/capture-page.ts";
import { launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";

const ROOT = path.join(import.meta.dirname, "..");
const near = (a: number | undefined, b: number, tol = 0.6): boolean => a !== undefined && Math.abs(a - b) <= tol;

const T = "Words that go on over several lines, whatever font this machine draws them with, and then some more of them so that they end somewhere far below on the last one";
const S = "A short text here";
const float = (side: string, w = 60, h = 50, extra = "", inner = ""): string => `<div class="f" style="float:${side};width:${w}px;height:${h}px;${extra}">${inner}</div>`;
const p = (style = "", html = T, cls = ""): string => `<p class="${cls}" style="margin:0;${style}">${html}</p>`;
const bg = "background:#fef3c7;padding:8px 10px;";
const STYLE = `*{box-sizing:border-box}body{margin:0;font:16px/20px Arial;color:#18181b;background:#fff}.f{background:#6366f1}.r::before{content:"";float:right;width:70px;height:50px}.cap::first-letter{float:left;font-size:58px;line-height:60px;padding-right:6px;color:#b91c1c}.cl::after{content:"";display:table;clear:both}`;
/** [what, its html]: each must look in Figma as it does on the page */
const cases: Array<[string, string]> = [
  ["530 right, painted p", float("right", 61, 160) + p(bg)],
  ["530 left, painted p", float("left", 61, 160) + p(bg)],
  ["531 right, goes on below", float("right", 61, 30) + p()],
  ["531 left, goes on below", float("left", 61, 30) + p()],
  ["both: painted and goes on below", float("right", 61, 50) + p(bg)],
  ["two left floats, a staircase", float("left", 60, 80) + float("left", 50, 40, "background:#f59e0b") + p()],
  ["left and right, other heights", float("left", 60, 30) + float("right", 50, 70, "background:#f59e0b") + p()],
  ["left and right, painted p", float("left", 60, 30) + float("right", 50, 70, "background:#f59e0b") + p(bg)],
  ["float first in p, right", p("", float("right").replace(/div/g, "span") + T)],
  ["float first in p, left", p("", float("left").replace(/div/g, "span") + T)],
  ["float in the middle of the words, right", p("", "Some words before it and " + float("right").replace(/div/g, "span") + T)],
  ["float in the middle of the words, left", p("", "Some words before it and " + float("left").replace(/div/g, "span") + T)],
  ["float after the words", p("", S + float("right").replace(/div/g, "span"))],
  ["float after long words", p("", T + float("right").replace(/div/g, "span"))],
  ["heading, two paragraphs", float("right", 70, 90) + `<h3 style="margin:0 0 8px;font:bold 20px/24px Arial">A heading over it</h3>` + p("margin-bottom:8px", T.slice(0, 66)) + p()],
  ["heading with a line under it", float("right", 70, 60) + `<h3 style="margin:0 0 8px;font:bold 20px/24px Arial;border-bottom:2px solid #000">A heading over it</h3>` + p()],
  ["list, float right", float("right") + `<ul style="margin:0;padding-left:24px"><li>${S}</li><li>${T}</li><li>${S}</li></ul>`],
  ["list, float left", float("left") + `<ul style="margin:0;padding-left:24px"><li>${S}</li><li>${T}</li><li>${S}</li></ul>`],
  ["numbered, float left", float("left", 60, 200) + `<ol style="margin:0;padding-left:24px"><li>${S}</li><li>${T}</li><li>${S}</li></ol>`],
  ["bordered box", float("right", 60, 100) + p("border:2px solid #dc2626;padding:6px")],
  ["quote, border at the left", float("left", 60, 40) + `<blockquote style="margin:0;border-left:4px solid #16a34a;padding-left:12px;background:#dcfce7">${T}</blockquote>`],
  ["clear after", float("left") + p("", S) + p("clear:both;background:#fee2e2")],
  ["clear by a br in the words", float("left", 60, 70) + p("", `${S}<br style="clear:both">${T}`)],
  ["margins all round", float("left", 60, 40, "margin:6px 14px 10px 4px") + p()],
  ["a negative margin", float("left", 60, 40, "margin-left:-20px;margin-right:12px") + p()],
  ["centred", float("right") + p("text-align:center")],
  ["at the right", float("right") + p("text-align:right")],
  ["at the right, float left", float("left") + p("text-align:right")],
  ["right to left", float("left") + p("direction:rtl", "\u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 \u05d0\u05d7\u05ea ".repeat(8))],
  ["float sticks out of its box, next painted", `<div>${float("right", 60, 70)}${p("", S)}</div>` + p("background:#fef3c7")],
  ["float sticks out of a painted box, next painted", `<div style="background:#dcfce7">${float("right", 60, 70)}${p("", S)}</div>` + `<div><div style="background:#fef3c7">${T}</div></div>`],
  ["drop cap span", p("", `<span style="float:left;font-size:58px;line-height:60px;padding-right:6px;color:#b91c1c">W</span>${T.slice(1)}`)],
  ["drop cap ::first-letter", p("", T, "cap")],
  ["shape-outside right", float("right", 100, 100, "border-radius:50%;shape-outside:circle(50%)") + p()],
  ["shape-outside left", float("left", 100, 100, "border-radius:50%;shape-outside:circle(50%)") + p()],
  ["moved by left/top", float("right", 60, 50, "position:relative;left:-14px;top:6px") + p()],
  ["moved by a translate", float("left", 60, 50, "transform:translate(8px,4px)") + p()],
  ["moved by a scale", float("left", 60, 50, "transform:scale(1.2)") + p()],
  ["::before float of the box around", `<div class="r">${p()}</div>`],
  ["::before float of its own", p("", T, "r")],
  ["linked float", p("", `<a href="#">${float("right").replace(/div/g, "span")}</a>${T}`)],
  ["linked float in the words", p("", `Some words before it and <a href="#">${float("left").replace(/div/g, "span")}</a>${T}`)],
  ["float inside an em", p("", `Some <em>words before it ${float("right").replace(/div/g, "span")} and</em> ${T}`)],
  ["wide float in the words", p("", `Some words before it and ${float("left", 300, 30).replace(/div/g, "span")}${T}`)],
  ["a long word that does not fit", float("left", 180, 50) + p("", "Incomprehensibilities of a word, " + T)],
  ["a long word that does not fit, later", float("right", 180, 90) + p("", "Few of these fit Incomprehensibilities of a word, " + T)],
  ["overflow hidden beside", float("left", 60, 60, "margin-right:10px") + `<div style="overflow:hidden;background:#fef3c7">${T}</div>`],
  ["flex row beside", float("left") + `<div style="display:flex;gap:8px;background:#fef3c7"><span>One</span><span>Two</span></div>` + p()],
  ["cards that are floats", `<div class="cl" style="background:#eee">${[1, 2, 3].map((n) => float("left", 90, 60, "margin:4px;background:#fff;border:1px solid #999;padding:4px", "Card " + n)).join("")}</div>` + p()],
  ["lines of their own breaks, right", float("right", 60, 30) + p("", "One line<br>Two lines<br>Three lines<br>Four lines")],
  ["lines of their own breaks, left", float("left", 60, 30) + p("", "One line<br>Two lines<br>Three lines<br>Four lines")],
  ["pre-wrap", float("right", 60, 30) + p("white-space:pre-wrap", "Two  spaces\n  indented " + T)],
  ["bold over the edge", float("right") + p("", `Words <b>that go on over several lines, whatever font this machine draws</b> them with, and then some more of them so that they end`)],
  ["no element of its own", float("right") + T],
  ["figure with a caption", `<figure style="float:right;margin:0 0 6px 10px;width:90px;background:#e0e7ff"><div class="f" style="height:40px"></div><figcaption style="font:12px/16px Arial;padding:4px">Its caption here</figcaption></figure>` + p() + p("background:#fef3c7", S)],
  ["icon in the words", float("right") + p("", `<svg width="16" height="16"><rect width="16" height="16" fill="#16a34a"/></svg> ${T}`)],
  ["line height 28, float ends in the space over a line", float("right", 60, 59) + p("line-height:28px")],
  ["line height 28, left", float("left", 60, 59) + p("line-height:28px")],
  ["two painted paragraphs", float("right", 60, 90) + p(bg + "margin-bottom:6px", S) + p(bg)],
  ["faded painted p covers it", float("right", 60, 60) + p("background:#fef3c7;opacity:.5")],
  ["relative painted p covers it", float("right", 60, 60) + p("background:#fef3c7;position:relative")],
  ["balanced", float("right") + p("text-wrap:balance")],
  ["pretty", float("right") + p("text-wrap:pretty")],
  ["label and value", `<div style="background:#eee">Label<span style="float:right">Value</span></div><div>Name<span style="float:right">Other</span></div>`],
  ["value and label", `<div style="background:#eee"><span style="float:right">Value</span>Label</div>`],
  ["two in the words", p("", "Some words " + float("left", 40, 30).replace(/div/g, "span") + T + float("right", 50, 30).replace(/div/g, "span") + " and " + S + " and more words after it")],
  ["float in a list item", `<ul style="margin:0;padding-left:20px"><li>${float("right", 60, 30)}${T}</li><li>${S}</li></ul>`],
  ["marker inside, float left", float("left", 60, 30) + `<ul style="margin:0;padding-left:0;list-style-position:inside"><li>${S}</li><li>${T}</li></ul>`],
  ["a side column", `<div class="cl"><div style="float:left;width:90px;background:#e0e7ff">Menu<br>One<br>Two</div><div style="float:right;width:200px;background:#fef3c7">${T}</div></div>` + p("", S)],
  ["content with a margin beside a column", `<div style="float:left;width:90px;background:#e0e7ff">Menu<br>One<br>Two</div><div style="margin-left:100px;background:#fef3c7">${T}</div>`],
  ["float in a float", `<div style="float:right;width:150px;background:#e0e7ff">${float("left", 30, 30)}Words in it that go on below</div>` + p()],
  ["empty lines beside it", float("left", 60, 70) + p("", `One<br><br>Two<br><br>${T}`)],
  ["code beside it", float("right", 60, 50) + `<pre style="margin:0;font:13px/20px 'Courier New'">const a = 1;\n\nif (a) {\n  go(a);\n}\nend();</pre>`],
  ["code, left", float("left", 60, 50) + `<pre style="margin:0;font:13px/20px 'Courier New';background:#eee">const a = 1;\n\nif (a) {\n  go(a);\n}\nend();</pre>`],
  ["quoted drop cap", p("", "\u201c" + T, "cap")],
  ["drop cap, painted", p("background:#fef3c7", T, "cap")],
  ["button and input floats", `<button style="float:right">Go</button><input style="float:right;width:80px" value="abc">` + p()],
  ["an svg float", p("", `<svg style="float:left;margin-right:8px" width="40" height="40"><rect width="40" height="40" fill="#16a34a"/></svg>` + T)],
  ["negative top margin", p("", S) + float("right", 60, 60, "margin-top:-20px") + p()],
  ["bold heading inline", float("right") + p("", `<b style="font-size:22px;line-height:28px">Big words</b> ${T}`)],
  ["float below a line of its own block", `<div>${S}</div>` + float("left", 60, 45) + `<div>${T}</div>`],
  ["absolute text over a float", `<div style="position:relative">${float("left", 200, 60)}<p style="position:absolute;margin:0;top:10px;left:10px;width:120px;color:#fff">Over it, two lines</p></div>`],
  ["cards of other heights", `<div class="cl">${[50, 80, 40, 60, 50].map((h, i) => float("left", 90, h, "margin:4px;background:#e0e7ff;border:1px solid #999", "C" + i)).join("")}</div>` + p("", S)],
  ["float before a flow-root", float("left", 70, 90) + `<div style="display:flow-root;border:1px solid #000">${float("right", 40, 30)}${T}</div>`],
  ["section with a border, float in it at the right", `<div style="border:1px solid #000;padding:8px">${float("right", 60, 40, "margin:0 0 8px 8px")}${T}</div>`],
  ["hyphens in the words", float("right", 61, 50) + p("", "A well-known state-of-the-art thing-to-do that-goes-on over several-more-lines and then-some of the up-to-date")],
  ["dl", float("right", 60, 50) + `<dl style="margin:0"><dt><b>Term</b></dt><dd style="margin:0 0 0 20px;background:#fef3c7">${T}</dd></dl>`],
  ["float of a percentage", float("left", 60, 50, "width:33.3%;margin-right:3%") + p()],
  ["float in a table cell", `<table style="width:300px;border-collapse:collapse"><tr><td style="padding:0">${float("right", 50, 30)}${T}</td></tr></table>`],
  ["rtl, float right", float("right") + p("direction:rtl", "\u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 \u05d0\u05d7\u05ea ".repeat(8))],
  ["faded float", float("right", 60, 60, "opacity:.5") + p(bg)],
  ["one wide word a line", float("left", 200, 45) + p("", "Extraordinary incomprehensible " + T)],
  ["float then painted box holding a painted box", float("left", 60, 70) + `<div style="background:#fef3c7;padding:4px"><div style="background:#fecaca">${T}</div></div>`],
  ["words the page hyphenates", `<div lang="en">${float("right", 60, 50)}${p("hyphens:auto", "Incomprehensibilities of extraordinary misunderstandings and counterrevolutionaries everywhere all the time")}</div>`],
  ["…at a soft hyphen", float("right", 60, 15) + p("", "Some words that are ex&shy;traor&shy;di&shy;nary and incom&shy;pre&shy;hen&shy;si&shy;ble to every&shy;one")],
  ["a float that sticks out of a faded box", `<div style="opacity:.99">${float("right", 60, 70)}Short</div>` + p("background:#fef3c7")],
  ["…of a transformed one in a section", `<section><div style="transform:translateZ(0)">${float("right", 60, 70)}Short</div></section>` + p("background:#fef3c7")],
  ["a drop cap taller than its paragraph", p("", "Short one.", "cap") + p()],
  ["…the next one painted", p("", "Short one.", "cap") + p("background:#fef3c7")],
  ["a drop cap by a rule on the box around", `<div class="cap">${p()}${p("", S)}</div>`],
  ["a painted drop cap", `<style>.pc::first-letter{float:left;font-size:40px;line-height:44px;background:#1e293b;color:#fff;padding:0 6px;margin-right:6px;border:2px solid #dc2626}</style>` + p("", T, "pc")],
  ["markers over a float, the list painted", float("left", 60, 70) + `<ul style="margin:0;background:#dcfce7"><li>One<li>Two</ul>`],
  ["…one item painted", float("left", 60, 70) + `<ol style="margin:0"><li>One<li style="background:#dcfce7">Two<li>Three</ol>`],
  ["words over a float with a negative margin", float("left", 60, 60, "margin-right:-30px") + p()],
  ["negative top margin over words, float after", p("", S) + float("left", 60, 40, "margin-top:-12px") + p()],
  ["a drop cap's rule, an icon first: no cap", p("", `<svg width="16" height="16"><rect width="16" height="16" fill="#16a34a"/></svg> ${T}`, "cap")],
  ["…an empty paragraph first: no cap", `<div class="cap"><p></p>${p()}</div>`],
  ["…undone by an inner rule: no cap", `<style>.un>*::first-letter{float:none;font-size:16px;line-height:20px;padding:0;color:#18181b}</style><div class="cap un">${p()}</div>`],
  ["a drop cap after a positioned element", `<div class="cap" style="position:relative"><span style="position:absolute;right:0;top:90px">x</span>${T}</div>`],
  ["a heading whose letters are higher than its lines", float("left", 60, 30) + `<h2 style="margin:0;font:bold 30px/30px Arial;background:#eee">Head words go on below</h2>`],
  ["a drop cap in a list item", `<ul style="margin:0"><li class="cap">${T}</li><li>${S}</li></ul>`],
  ["words the page hyphenates beside a drop cap", `<div lang="en">${p("hyphens:auto", "Incomprehensibilities of extraordinary misunderstandings and counterrevolutionaries everywhere all the time", "cap")}</div>`],
  ["a drop cap below a heading in a list item", `<ul style="margin:0"><li><h3 style="margin:0;font:bold 24px/24px Arial">Heading</h3>${p("", T, "cap")}</li></ul>`],
  ["a drop cap no bigger than the text, and none after an icon", `<style>.sm::first-letter{float:left;margin-right:4px;color:red;font-weight:bold}</style>` + p("", T, "sm") + p("", `<svg width="16" height="16"></svg> ${T}`, "sm")],
  ["a drop cap in capitals", `<style>.up::first-letter{float:left;font-size:58px;line-height:60px;text-transform:uppercase}</style>` + p("", "words" + T.slice(5), "up")],
  ["a drop cap with a dash before it", p("", "\u2014" + T, "cap")],
  ["a flag for a drop cap", p("", "\u{1F1EF}\u{1F1F4} " + T, "cap")],
  ["a rule for a small drop cap that draws none", `<style>.sm::first-letter{float:left;margin-right:4px;color:red;font-weight:bold}</style><div class="sm"><p style="margin:0"></p>${p()}</div>`],
  ["a drop cap no bigger than the text, beside a float", `<div style="padding:8px">${float("left", 40, 25)}${p("margin:6px 0", T, "sm")}</div>` + p("text-align:left", T, "sm")],
  ["a drop cap in a list item, the rest of its word in another element", `<ul style="margin:0"><li class="cap">W<i>ords</i> ${T.slice(5)}</li></ul>`],
  ["a list item that is a drop cap alone", `<ul style="margin:0"><li class="cap">W</li></ul>`],
  ["no float", p()], ["no float, painted", p(bg) + p("", S)],
  ["flex, no float", `<div style="display:flex;gap:10px">${p("flex:1")}<b>End</b></div>`],
];

const COLUMNS = 4, CELL_W = 360, CELL_H = 330, WIDTH = 1500;
const sheet = (some: typeof cases): string => `<!doctype html><meta charset="utf-8"><style>${STYLE}</style>` +
  some.map(([, html], i) => `<section style="position:absolute;left:${20 + (i % COLUMNS) * CELL_W}px;top:${20 + Math.floor(i / COLUMNS) * CELL_H}px;width:300px">${html}</section>`).join("");

/** A spec as Figma draws it, in HTML: a layer over the ones before it, a text wrapped in its box or as wide as its lines. */
function drawn(r: WidthResult): string {
  const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "'");
  const font = (f: TreeRunFont | undefined): string => (f ? [
    f.family && `font-family:'${f.family}'`, f.weight && `font-weight:${/Bold/.test(String(f.weight)) ? 700 : 400};font-style:${/Italic/.test(String(f.weight)) ? "italic" : "normal"}`, f.size && `font-size:${f.size}px`,
    f.color && `color:${f.color}`, f.lineHeight && typeof f.lineHeight === "object" && "value" in f.lineHeight && `line-height:${f.lineHeight.value}px`, f.decoration && `text-decoration:${f.decoration}`, f.case && `text-transform:${f.case}case`,
  ].filter(Boolean).join(";") + ";" : "");
  const draw = (n: TreeNodeSpec, inFlow: boolean): string => {
    const hug = n.autoResize === "width_and_height", l = n.layout?.display === "flex" ? n.layout : undefined;
    let s = (inFlow && !n.absolute ? "position:relative;flex:none;" : `position:absolute;left:${n.x ?? 0}px;top:${n.y ?? 0}px;`) + (n.text !== undefined && hug ? "" : `width:${n.box?.w}px;height:${n.box?.h}px;`) + (n.opacity !== undefined ? `opacity:${n.opacity};` : "");
    if (n.text !== undefined) {
      const align = n.font?.align === "center" ? "center" : n.font?.align === "right" ? "right" : "left";
      return `<div style="${esc(`${s}${font(n.font)}white-space:${hug ? "pre" : "pre-wrap"};text-align:${align}`)}">${n.runs ? n.runs.map((q) => `<span style="${esc(font(q.font))}">${esc(q.text)}</span>`).join("") : esc(n.text)}</div>`;
    }
    for (const p of n.fills ?? []) {
      if (p.type === "solid") s += `background-color:${p.color};`;
      const k = p.type === "image" ? r.images.find((i) => p.file?.includes(i.sha)) : undefined;
      if (k) s += `background-image:url(data:image/png;base64,${Buffer.from(k.bytes).toString("base64")});background-size:100% 100%;`;
    }
    if (typeof n.radius === "number") s += `border-radius:${n.radius}px;`;
    if (n.clip) s += "overflow:hidden;";
    if (l) s += `display:flex;flex-direction:${l.flexDirection ?? "row"};gap:${l.gap ?? 0}px;justify-content:${l.justifyContent ?? "flex-start"};align-items:${l.alignItems ?? "flex-start"};${Array.isArray(l.padding) ? `padding:${l.padding.map((v) => `${v}px`).join(" ")};` : ""}`;
    const w = n.strokes ? n.strokes.weights ?? { top: n.strokes.weight, right: n.strokes.weight, bottom: n.strokes.weight, left: n.strokes.weight } : null;
    const edge = w && n.strokes ? `<i style="position:absolute;inset:0;border-style:solid;border-color:${n.strokes.colors?.[0]};border-width:${w.top ?? 0}px ${w.right ?? 0}px ${w.bottom ?? 0}px ${w.left ?? 0}px"></i>` : "";
    return `<div style="${esc(s)}">${edge}${(n.children ?? []).map((c) => draw(c, l !== undefined)).join("")}</div>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style>${draw(r.spec, false)}`;
}

async function run(browser: Browser): Promise<void> {
  const served = new Map<string, string>();
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (q) => new Response(served.get(new URL(q.url).pathname) ?? "", { headers: { "content-type": "text/html; charset=utf-8" } }) });
  const capture = async (html: string, width = 800): Promise<WidthResult> => {
    const at = `/${served.size}`;
    served.set(at, html);
    return await captureWidth(browser, width, { url: `http://127.0.0.1:${server.port}${at}`, name: "t", root: null, height: 600, ready: null, timeout: 60_000, outRel: "out", budget: new ImageBudget(), map: null });
  };
  /** one layout by itself, at the page's corner */
  const alone = async (html: string): Promise<WidthResult> => await capture(`<!doctype html><meta charset="utf-8"><style>${STYLE}</style><section style="width:300px">${html}</section>`);
  type Flat = { text: string; x: number; y: number; w: number | undefined; h: number | undefined; hug: boolean };
  const texts = (n: TreeNodeSpec, x = 0, y = 0): Flat[] => n.text !== undefined ? [{ text: n.text, x, y, w: n.box?.w, h: n.box?.h, hug: n.autoResize === "width_and_height" }]
    : (n.children ?? []).flatMap((c) => texts(c, x + (c.x ?? 0), y + (c.y ?? 0)));
  const shown = (t: Flat[]): string => JSON.stringify(t.map((q) => [q.text.slice(0, 12), q.x, q.y, q.w, q.h]));
  try {
    console.log("each layout, drawn back from its spec, is the page's:");
    const PER = 28, pages = Array.from({ length: Math.ceil(cases.length / PER) }, (_, i) => cases.slice(i * PER, (i + 1) * PER));
    const rows = await Promise.all(pages.map(async (some) => {
      const html = sheet(some), r = await capture(html, WIDTH), height = Math.ceil(some.length / COLUMNS) * CELL_H + 40;
      const shot = async (what: string): Promise<{ w: number; h: number; data: Uint8Array }> => {
        const pg = await browser.newPage({ viewport: { width: WIDTH, height } });
        try { await pg.setContent(what); return decodePng(await pg.screenshot()); } finally { await pg.close(); }
      };
      const [a, b] = await Promise.all([shot(html), shot(drawn(r))]);
      return some.map(([what], i): [string, number] => {
        const left = (i % COLUMNS) * CELL_W, top = Math.floor(i / COLUMNS) * CELL_H + 10;
        let off = 0;
        for (let y = top; y < top + CELL_H; y++) for (let x = left; x < left + CELL_W; x++) {
          const k = (y * a.w + x) * 4;
          if ([0, 1, 2].reduce((n, c) => n + Math.abs((a.data[k + c] ?? 0) - (b.data[k + c] ?? 0)), 0) > 90) off++;
        }
        return [what, off];
      });
    }));
    // (a bullet and the edges of a letter a fraction of a px off: some 50 px each. A line in another place: over a thousand)
    for (const [what, off] of rows.flat()) check(`${what} (${off} px off)`, off < 250);

    console.log("how a text is divided:");
    {
      const [first, rest, ...more] = texts((await alone(float("right", 61, 30) + p())).spec);
      check(`beside a float at the right and on below it: two texts, 239 and 300 px wide (${shown([first, rest].flatMap((q) => q ?? []))})`, first !== undefined && rest !== undefined && !more.length && near(first.x, 0) && near(first.w, 239) && first.h === 40 && near(rest.x, 0) && near(rest.w, 300) && near(rest.y - first.y, 40) && `${first.text} ${rest.text}` === T);
      const [left, under] = texts((await alone(float("left", 61, 30) + p())).spec);
      check(`…at the left: the first starts beside it (${shown([left, under].flatMap((q) => q ?? []))})`, near(left?.x, 61) && near(left?.w, 239) && near(under?.x, 0) && near(under?.w, 300));
      const steps = texts((await alone(float("left", 60, 80) + float("left", 50, 40) + p())).spec);
      check(`two floats at the left, one lower: a text for each width (${shown(steps)})`, steps.length === 3 && [110, 60, 0].every((x, i) => near(steps[i]?.x, x)) && [190, 240, 300].every((w, i) => near(steps[i]?.w, w)));
      const mid = texts((await alone(p("", `Some words before it and ${float("right").replace(/div/g, "span")}${T}`))).spec);
      check(`a float in the middle of the words does not part them (${shown(mid)})`, mid.map((q) => q.text).join(" ") === `Some words before it and ${T}`);
      const bold = await alone(float("right") + p("", `Words <b>that go on over several lines, whatever font this machine draws them with, and then some more of them</b> that end here`));
      const runs = (n: TreeNodeSpec): number => (n.runs ? 1 : 0) + (n.children ?? []).reduce((k, c) => k + runs(c), 0);
      check("a bold phrase over the edge stays bold in both texts", texts(bold.spec).length === 2 && runs(bold.spec) === 2);
    }

    console.log("where a list marker is:");
    {
      const bullets = async (html: string): Promise<number[]> => texts((await alone(html)).spec).filter((q) => q.text === "\u2022").map((q) => q.x);
      const list = (first: string, cls = ""): string => `<ul style="margin:0"><li class="${cls}">${first}</li><li>${S}</li></ul>`;
      const [plain = NaN] = await bullets(list(T));
      for (const [what, html, by] of [["beside a float at the left: with its line", float("left", 60, 200) + list(T), 20], ["a float in the item: where it is without one", list(float("left", 40, 30) + T), 0], ["a drop cap in the item: the same", list(T, "cap"), 0], ["a drop cap below a heading in the item: the same", list(`<h3 style="margin:0;font:bold 24px/24px Arial">Heading</h3>${p("", T, "cap")}`), 0], ["beside a float at the right: the same", float("right") + list(T), 0]] as const) {
        const [x] = await bullets(html);
        check(`${what} (${x}, ${plain} without)`, near(x, plain + by, 0.6));
      }
    }

    console.log("what stays one text:");
    {
      for (const [what, html, w] of [
        ["no float", p(), 300], ["…painted", p("background:#eee"), 300], ["beside a float as tall as it", float("right", 60, 900) + p(), 240],
        ["lines of their own breaks, beside a float at the right they do not reach", float("right", 60, 30) + p("", "One<br>Two<br>Three"), 300],
        ["only its last line beside a float", `<div style="height:0">${"<br>"}</div>` + p("", `${T}${float("right", 40, 15).replace(/div/g, "span")}`), 300],
        ["a clipped box beside a float: the box is narrower, not the text", float("left") + `<div style="overflow:hidden">${T}</div>`, 240],
        ["in a flex row, one item a float by its style", `<div style="display:flex"><div style="float:left;width:60px;height:9px;flex:none"></div>${p()}</div>`, 240],
      ] as const) {
        const got = texts((await alone(html)).spec).filter((q) => q.text !== "");
        check(`${what} (${shown(got)})`, got.length === 1 && (got[0]?.hug === true || near(got[0]?.w, w, 1)));
      }
    }

    console.log("what covers what:");
    {
      const order = (n: TreeNodeSpec): string[] => (n.children?.[0]?.children ?? []).map((c) => String(c.fills?.[0]?.type === "solid" ? c.fills[0].color : c.name));
      const painted = p("background:#fef3c7", T);
      const by = order((await alone(float("right", 60, 160) + painted)).spec);
      check(`a float is over the paragraph after it (${JSON.stringify(by)})`, by.join() === "#fef3c7,#6366f1");
      const out = order((await alone(`<div style="background:#dcfce7">${float("right", 60, 70)}${p("", "Short")}</div>${painted}`)).spec);
      check(`…one that sticks out of its box too (${JSON.stringify(out)})`, out.join() === "#fef3c7,#dcfce7");
      const over = order((await alone(float("right", 60, 60) + p("background:#fef3c7;position:relative"))).spec);
      check(`…but not over a positioned one (${JSON.stringify(over)})`, over.join() === "#6366f1,#fef3c7");
      const plain = order((await alone(`${p("background:#fef3c7")}<div style="background:#dcfce7;opacity:.5">${T}</div>${p("background:#fecaca")}`)).spec);
      check(`no float: the page's order (${JSON.stringify(plain)})`, plain.join() === "#fef3c7,#dcfce7,#fecaca");
    }

    console.log("tabs (#470), and what the report says:");
    {
      const mono = "white-space:pre;font:20px/24px 'Courier New'", icon = `<svg width="20" height="24" style="vertical-align:top"></svg>`;
      /** where the letter after the tab is on the page, and in the text */
      const tab = async (html: string): Promise<[number, number]> => {
        const r = await alone(html), t = texts(r.spec).find((q) => /two/.test(q.text));
        const pg = await browser.newPage();
        try {
          await pg.setContent(`<style>${STYLE}</style><section style="position:absolute;left:0;top:0;width:300px">${html}</section><span id="ch" style="${mono};position:absolute">${"m".repeat(50)}</span>`);
          const [x, ch] = await pg.evaluate<[number, number]>(`(() => { const w = document.createTreeWalker(document.querySelector("section"), 4); let n; while ((n = w.nextNode())) { const i = n.nodeValue.indexOf("two"); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return [r.getBoundingClientRect().left, document.querySelector("#ch").getBoundingClientRect().width / 50]; } } })()`);
          return [x, (t?.x ?? NaN) + (t?.text.split("\n").find((l) => l.includes("two"))?.indexOf("two") ?? NaN) * ch];
        } finally { await pg.close(); }
      };
      for (const [what, html] of [["an icon", `<div style="${mono}">${icon}one\ttwo</div>`], ["a float", float("left", 20, 24) + `<div style="${mono}">one\ttwo\nab</div>`], ["…its own", `<div style="${mono}">${float("left", 20, 24)}one\ttwo</div>`], ["nothing", `<div style="${mono}">one\ttwo</div>`]] as const) {
        const [page, text] = await tab(html);
        check(`a tab in a text beside ${what} ends within half a character of the page's stop (${page}, ${text.toFixed(1)})`, Math.abs(page - text) <= 6.1);
      }
      const justified = await alone(float("right") + p("text-align:justify")), all = await alone(float("right", 60, 900) + p("text-align:justify"));
      check(`a justified line that ends the text beside a float is counted (${JSON.stringify(justified.stats.approximated)})`, justified.stats.approximated["justified-line"]?.count === 1 && all.stats.approximated["justified-line"] === undefined);
      const columns = await alone(`<div style="columns:2">${float("left", 40, 30)}${T}</div>`);
      check(`…and so is a text beside a float in columns (${JSON.stringify(columns.stats.approximated)})`, columns.stats.approximated["float-text"]?.count === 1);
      for (const [kind, what, html] of [
        ["float-order", "words over a float, in a paragraph whose background is under it", float("left", 60, 60, "margin-right:-30px") + p("background:#fef3c7")],
        ["float-text", "a text beside a turned float", float("right", 60, 50, "rotate:10deg") + p()],
        ["float-text", "a vertical text beside a float", `<div style="writing-mode:vertical-rl;height:200px">${float("left", 40, 30)}${T}</div>`],
        ["hyphen", "a hyphen the page puts in where the text beside a float ends", float("right", 60, 15) + p("", `Some words that are ${"ex&shy;traor&shy;di&shy;nary".repeat(3)} and ${T}`)],
      ] as const) {
        const got = (await alone(html)).stats.approximated;
        check(`…${what}: ${kind} (${JSON.stringify(got)})`, (got[kind]?.count ?? 0) >= 1);
      }
      const tight = await alone(float("left", 60, 30) + `<h2 style="margin:0;font:bold 30px/30px Arial;background:#eee">Head words go on below</h2>`);
      check(`…while a heading beside one is no false alarm (${JSON.stringify(tight.stats.approximated)})`, tight.stats.approximated["float-order"] === undefined);
      const none = await alone(float("right", 61, 50) + p("background:#fef3c7"));
      check("…while one that is as on the page is not", Object.keys(none.stats.approximated).length === 0);
    }
  } finally { await server.stop(true); }
}

const res = resolvePlaywright(ROOT);
const launched = res.ok ? await launch(res, ROOT) : { error: res.reason, hint: "" };
if ("error" in launched) {
  if (process.env.CI === "true") check(`chromium is usable (CI must run this): ${launched.error}`, false);
  else console.log(`SKIPPED (no playwright: ${launched.error.slice(0, 200)})`);
} else {
  try { await run(launched.browser); } finally { await launched.browser.close(); }
}
report();

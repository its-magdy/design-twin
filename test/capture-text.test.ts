// The text of an ordinary page (test/fixtures/capture/text-cases.ts), captured by the real thing (capture-page.ts captureWidth,
// in chromium), its spec drawn back as Figma would show it and compared with the page letter by letter: each letter the page
// shows must be drawn at its place, as big, as bold, as slanted and in its colour (#538, #511, #541). Then what a spec says
// for each: one text that stays editable and wraps, not one cut up.
// Locally this prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-text.test.ts [a part of a case's name]
import path from "node:path";
import type { Browser } from "playwright";
import { check, report } from "./assert.ts";
import { CELL_H, CELL_W, COLUMNS, LONG, MORE_CASES, SHEET_W, TEXT_CASES, sheet } from "./fixtures/capture/text-cases.ts";
import { decodePng } from "../bridge/src/png.ts";
import { layout, textHtml } from "./figma-text.ts";
import type { TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { ImageBudget, captureWidth, type WidthResult } from "../design-to-code/capture-page.ts";
import { INIT_SCRIPT, launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";
import { walkCapture, type WalkEl, type WalkFont, type WalkSpace, type WalkStyles } from "../design-to-code/probe-capture.ts";
import { JOINER, spacedParts, spacesOf, unjoined } from "../design-to-code/text-spacing.ts";

const ROOT = path.join(import.meta.dirname, "..");

/** A spec as Figma draws it, in HTML (its texts: test/figma-text.ts). `extra`: how much of what Figma can need more for a line than the browser, 0 to 1. */
function drawn(spec: TreeNodeSpec, extra = 0): string {
  const draw = (n: TreeNodeSpec, inFlow: boolean): string => {
    const hug = n.autoResize === "width_and_height", l = n.layout?.display === "flex" ? n.layout : undefined;
    let s = (inFlow && !n.absolute ? `position:relative;flex:${n.grow ? "1 1 0;min-width:0" : "none"};${n.alignSelf === "center" ? "align-self:center;" : n.alignSelf === "max" ? "align-self:flex-end;" : ""}` : `position:absolute;left:${n.x ?? 0}px;top:${n.y ?? 0}px;`) + (n.text !== undefined && hug ? "" : `width:${n.widthMode === "hug" ? "max-content" : `${n.box?.w}px`};height:${n.heightMode === "hug" || n.autoResize === "height" ? "auto" : `${n.box?.h}px`};`) + (n.opacity !== undefined ? `opacity:${n.opacity};` : "");
    const fill = n.fills?.find((f) => f.type === "solid"), k = n.strokes, r = n.radius;
    if (n.text !== undefined) return textHtml(n, s);
    if (fill?.type === "solid") s += `background:${fill.color};`;
    // (Figma draws a stroke over the frame's own edge: what is in it is placed from there)
    const line = !k ? "" : `<div style="position:absolute;inset:0;border-radius:inherit;border:0 solid ${k.colors?.[0]};border-width:${k.weights ? [k.weights.top, k.weights.right, k.weights.bottom, k.weights.left].map((v) => `${v ?? 0}px`).join(" ") : `${k.weight ?? 1}px`}"></div>`;
    if (r !== undefined) s += `border-radius:${typeof r === "number" ? `${r}px` : [r.tl, r.tr, r.br, r.bl].map((v) => `${v ?? 0}px`).join(" ")};`;
    if (l) s += `display:flex;flex-direction:${l.flexDirection ?? "row"};flex-wrap:${l.flexWrap ?? "nowrap"};gap:${l.rowGap ?? l.gap ?? 0}px ${l.columnGap ?? l.gap ?? 0}px;justify-content:${l.justifyContent ?? "flex-start"};align-items:${l.alignItems ?? "flex-start"};${Array.isArray(l.padding) ? `padding:${l.padding.map((v) => `${v}px`).join(" ")};` : ""}`;
    return `<div style="${s.replace(/"/g, "'")}">${line}${(n.children ?? []).map((c) => draw(c, l !== undefined)).join("")}</div>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style>${draw({ ...spec, x: 0, y: 0 }, false)}${layout(extra)}`;
}

interface Letter { ch: string; x: number; y: number; h: number; look: string; bold: boolean; xs: number[]; ruled: boolean }
/** In the page: every letter it shows, where, how high and in what look. */
const LETTERS = `(() => {
  const out = [], walk = document.createTreeWalker(document.body, 4), r = document.createRange(), cut = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  // (a colour with every opacity around it)
  const seen = (e) => { let a = 1; for (let p = e; p; p = p.parentElement) a *= Number(getComputedStyle(p).opacity); const c = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number); return c.slice(0, 3).join() + "/" + ((c[3] ?? 1) * a).toFixed(2); };
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement; if (/^(STYLE|SCRIPT)$/.test(e.tagName) || !(getComputedStyle(e).display === "contents" ? e.parentElement : e).checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const s = getComputedStyle(e); if (/^rgba.*, 0\\)$/.test(s.color)) continue;
    for (const { segment: ch, index: i } of cut.segment(n.data)) {
      if (!ch.trim() || ch === "\\u00ad") continue;
      r.setStart(n, i); r.setEnd(n, i + ch.length);
      // (a letter beside a hyphen the page puts in has the hyphen's box too)
      const all = [...r.getClientRects()].filter((b) => b.width > 0), q = all[all.length - 1]; if (!q) continue;
      out.push({ ch: ch.toLowerCase(), x: /[\\u0590-\\u08ff]/.test(ch) ? q.right : q.left, y: (q.top + q.bottom) / 2, h: q.height, look: s.fontStyle + seen(e), bold: Number(s.fontWeight) >= 600, xs: all.map((b) => b.left), ruled: !!e.closest(".fl,.fs,.fn,.fu,.il,.i2,.pad") });
    }
  }
  return out;
})()`;

/** The cases whose text gets a character that does not show. */
const JOINED = ["mark that starts a line", "full: code with padding", "padding that keeps a word off the line above", "padding that keeps a word off the line above, in a column", "two links, centred", "padding at both ends, centred, wrapped", "padding after a break, centred", "padding after a break, at the right",
  "padding on every line, in a text", "columns, a paragraph over both", "right-to-left lines with padding, centred", "two padded links in right-to-left text", "letter spacing, centred and at the right", "a margin to the left at a line's start"];

async function run(browser: Browser): Promise<void> {
  const only = process.argv[2];
  let served = "";
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(served, { headers: { "content-type": "text/html; charset=utf-8" } }) });
  /** in the page: what a check measures between the words of every text (WalkSpace.seen), and what the capture writes there */
  const measured = async (html: string): Promise<Array<{ text: string; seen: Array<number | null>; said: Array<number | null> }>> => {
    const context = await browser.newContext({ viewport: { width: SHEET_W, height: 800 } }), pg = await context.newPage();
    try {
      await pg.addInitScript(INIT_SCRIPT);
      served = html;
      await pg.goto(`http://127.0.0.1:${server.port}/`);
      const { root } = await pg.evaluate(walkCapture, { root: null, maxElements: 5000, measure: true as const }), out: Array<{ text: string; seen: Array<number | null>; said: Array<number | null> }> = [];
      const add = (text: string, t: { styles?: WalkStyles; space?: WalkSpace }): void => { if (t.space?.seen) out.push({ text, seen: t.space.seen, said: spacesOf(spacedParts((t.styles?.parts ?? [{ text }]).map((q) => { const f = q.font === undefined ? undefined : t.styles?.fonts[q.font]; return { text: q.text, ...(f ? { font: f } : {}) }; }), t.space, { letterSpacing: 0 } as WalkFont).map((q) => ({ text: q.text, letterSpacing: q.font?.letterSpacing ?? 0 }))) }); };
      const walk = (e: WalkEl): void => { if (e.text) whole.push([e, e.text]); for (const c of e.children) if (c.kind === "el") walk(c); else add(c.text, c); };
      const whole: Array<[WalkEl, NonNullable<WalkEl["text"]>]> = [];
      if (root) walk(root);
      // (the words of an element that is one text, in one style, are read with its style)
      const words = await pg.evaluate<string[]>(`${JSON.stringify(whole.map(([e]) => e.path))}.map((q) => window.__dt.shownText(window.__dt.find(q)))`);
      whole.forEach(([, t], i) => add(t.styles?.parts.map((q) => q.text).join("") ?? t.drawn ?? words[i] ?? "", t));
      return out;
    } finally { await context.close(); }
  };
  const capture = async (html: string): Promise<WidthResult> => {
    served = html;
    return await captureWidth(browser, SHEET_W, { url: `http://127.0.0.1:${server.port}/`, name: "t", root: null, height: 800, ready: null, timeout: 60_000, outRel: "out", budget: new ImageBudget(), map: null });
  };
  const at = async <T>(html: string, what: string): Promise<T> => { const pg = await browser.newPage({ viewport: { width: SHEET_W, height: 800 } }); try { await pg.setContent(html); return await pg.evaluate<T>(what); } finally { await pg.close(); } };
  const same = async (all: typeof TEXT_CASES): Promise<{ cases: typeof TEXT_CASES; r: WidthResult | null }> => {
    const cases = only === undefined ? all : all.filter(([n]) => n.includes(only));
    if (!cases.length) return { cases, r: null };
    const html = sheet(cases), r = await capture(html), [want, have] = await Promise.all([at<Letter[]>(html, LETTERS), at<Letter[]>(drawn(r.spec), LETTERS)]);
    if (process.env.SHOW) console.log(JSON.stringify(r.spec.children, null, 1), JSON.stringify(r.stats));
    const cell = (l: Letter): number => Math.floor(l.y / CELL_H - 0.02) * COLUMNS + Math.floor(l.x / CELL_W);
    const far = (o: Letter, l: Letter): number => Math.max(Math.min(...[l.x, ...(l.xs.length > 1 ? l.xs : [])].map((x) => Math.abs(o.x - x))), Math.abs(o.y - l.y));
    console.log("each text, drawn back from its spec, is the page's:");
    cases.forEach(([name], i) => {
      const mine = want.filter((l) => cell(l) === i), theirs = have.filter((l) => cell(l) === i);
      let off = 0, worst = 0, size = 0, first = "";
      const letters = /^initial letter/.test(name) ? mine.slice(1) : mine; // (Chromium gives an initial letter the box of a plain one)
      for (const l of letters) {
        // the same letter nearest to its place, and how far it is from there
        let best: Letter | null = null, d = Infinity;
        for (const o of theirs) if (o.ch === l.ch) { const e = far(o, l); if (e < d) { d = e; best = o; } }
        if (d < Infinity) worst = Math.max(worst, d); else worst = Infinity;
        if (d > 1) { if (process.env.SHOW) console.log(l, best); off++; first ||= `'${l.ch}' at ${l.x.toFixed(1)},${l.y.toFixed(1)}, drawn at ${best?.x.toFixed(1)},${best?.y.toFixed(1)}`; }
        // (what a ::first-letter or ::first-line rule changes is not in the element's style: checked by its case below)
        if (best && (Math.abs(best.h - l.h) > 1 + l.h * 0.05 || (!l.ruled && (best.look !== l.look || best.bold !== l.bold)))) size++;
      }
      // (a hyphen the page draws is a character of no element there)
      const hyphens = /hyphen/.test(name) ? theirs.filter((l) => l.ch === "-").length : 0;
      const extra = theirs.filter((l) => l.ch !== "\u2022" && !/[\d.]/.test(l.ch)).length - mine.filter((l) => !/[\d.]/.test(l.ch)).length - hyphens;
      check(`${name} (${off} of ${mine.length} letters off, ${worst.toFixed(1)} px at most${first ? `: ${first}` : ""}; ${size} in another look; ${extra} too many)`, mine.length > 0 && off === 0 && size === 0 && extra === 0);
    });
    // Figma can need more for a line than the browser: each word stays on its line, and what is beside it at its place
    {
      const wide = await at<Letter[]>(drawn(r.spec, 1), LETTERS), bad: string[] = [];
      cases.forEach(([name], i) => {
        const theirs = wide.filter((l) => cell(l) === i);
        const off = want.filter((l) => cell(l) === i).slice(/^initial letter/.test(name) ? 1 : 0).filter((l) => !theirs.some((o) => o.ch === l.ch && far(o, l) <= 1.6));
        if (off.length) bad.push(`${name}: ${off.length} (${off.slice(0, 3).map((l) => `'${l.ch}' at ${l.x.toFixed(1)},${l.y.toFixed(1)}`).join("; ")})`);
      });
      check(`with all that Figma can need more for a line, every line holds (${bad.join(" | ")})`, bad.length === 0);
    }
    return { cases, r };
  };
  try {
    const { cases, r } = await same(TEXT_CASES), more = await same(MORE_CASES);
    if (only !== undefined || !r || !more.r) return;

    {
      // what the check takes for right is measured between the words, not read from the sides the capture reads: here the two agree
      const all = [...TEXT_CASES, ...MORE_CASES].filter(([, html]) => !/letter-spacing|class="f/.test(html)), read = await measured(sheet(all));
      let pairs = 0;
      const off = read.flatMap((t) => t.seen.flatMap((v, i) => { if (v === null) return []; pairs++; return t.seen.length !== t.said.length || Math.abs(v - (t.said[i] ?? 0)) > 0.3 ? [`${t.text.slice(0, 30)} #${i}: ${v}, ${t.said[i]}`] : []; }));
      check(`the room between words, measured on the page, is what the capture says (${pairs} of ${read.length} texts; ${off.join(" | ")})`, pairs > 200 && off.length === 0);
    }

    console.log("what a spec says of them:");
    const textsIn = (n: TreeNodeSpec): TreeNodeSpec[] => (n.text !== undefined ? [n] : (n.children ?? []).flatMap(textsIn));
    const of = (name: string): TreeNodeSpec[] => { const i = cases.findIndex(([n]) => n === name); const s = r.spec.children?.find((c) => c.x === 20 + (i % COLUMNS) * CELL_W && c.y === 20 + Math.floor(i / COLUMNS) * CELL_H); return s ? textsIn(s) : []; };
    const run = (name: string, t: string): NonNullable<TreeNodeSpec["runs"]>[number] | undefined => of(name).flatMap((n) => n.runs ?? []).find((q) => q.text === t);
    // (a hanging or centred indent, an initial letter, a hyphen: the page's lines have widths one box cannot give)
    for (const name of ["code with padding", "mark with padding", "mark that starts a line", "word spacing", "word spacing, centred", "indent", "indent and a line break", "indent, justified", "first letter, bigger", "first line", "first line in capitals", "balanced", "pretty", "hidden word in wrapped text", "zoom"])
      check(`${name}: one text that wraps (${of(name).length}, ${of(name)[0]?.autoResize})`, of(name).length === 1 && (of(name)[0]?.autoResize === "height" || name === "indent and a line break"));
    check(`a hanging indent: the first line, and the rest (${JSON.stringify(of("hanging indent").map((n) => [n.x, n.box?.w]))})`, of("hanging indent").length === 2);
    for (const [name, t, want] of [["first letter, colour only", "W", { color: "#b91c1c", weight: "Bold" }], ["first letter in a bold word", "W", { color: "#b91c1c" }], ["first letter, bigger", "W", { size: 32, color: "#b91c1c", weight: "Bold" }], ["first line and first letter", "W", { color: "#b91c1c" }],
      ["first line and first letter", "ords that go on over", { color: "#1d4ed8", weight: "Bold" }], ["first line", "Words that go on over", { color: "#1d4ed8", weight: "Bold" }], ["first line, a link in it", "Words ", { color: "#1d4ed8", weight: "Bold" }], ["first line in capitals", "Words that go on", { case: "upper", letterSpacing: { unit: "px", value: 1 } }]] as const) {
      // (the space the page wraps at can be on either side)
      const got = run(name, t) ?? run(name, `${t} `), font = { ...of(name)[0]?.font, ...got?.font };
      check(`${name}: '${t}' as its rule says (${JSON.stringify(got ?? of(name)[0]?.runs)})`, (got !== undefined || of(name)[0]?.runs?.[0]?.text.trim() === t) && Object.entries(want).every(([k, v]) => JSON.stringify(font[k as "size"]) === JSON.stringify(v)));
    }
    {
      // (the names of the cases that need a character that does not show: a line the page wraps starts with room, or a paragraph of several lines ends with some)
      const with0 = (list: typeof TEXT_CASES, spec: TreeNodeSpec): string[] => list.flatMap(([name], i) => { const x = 20 + (i % COLUMNS) * CELL_W, y = 20 + Math.floor(i / COLUMNS) * CELL_H; return (spec.children ?? []).filter((c) => (c.x ?? 0) >= x - 5 && (c.x ?? 0) < x + CELL_W - 5 && (c.y ?? 0) >= y - 5 && (c.y ?? 0) < y + CELL_H - 5).flatMap(textsIn).some((n) => n.text?.includes(JOINER)) ? [name] : []; });
      const have = [...with0(cases, r.spec), ...with0(more.cases, more.r.spec)], all = [...textsIn(r.spec), ...textsIn(more.r.spec)];
      check(`a character that does not show is only where nothing else gives the room (${JSON.stringify(have)})`, JSON.stringify(have) === JSON.stringify(JOINED));
      check("…and in the text as in its runs", all.every((n) => !n.runs || n.runs.map((q) => q.text).join("") === n.text) && unjoined(`a${JOINER}b`) === "ab");
    }
    {
      for (const [first, by] of [["Terms", 24], ["One\u2060", 12]] as const) {
        const links = more.r.spec.children?.flatMap(textsIn).find((n) => n.text?.startsWith(first)), room = links?.runs?.find((q) => q.text.includes(JOINER)), own = links?.font?.decoration ?? "none";
        check(`the room between two links has no line under it (${JSON.stringify([own, links?.runs])})`, room?.text === JOINER && room.font?.letterSpacing?.value === by && room.font.decoration === "none" && links?.runs?.filter((q) => q !== room).every((q) => (q.font ? q.font.decoration : own) === "underline") === true);
      }
    }
    const { dropped, approximated } = r.stats;
    check(`the report counts what no spec can say, and nothing else (${JSON.stringify([dropped, approximated])})`, dropped.transform === undefined && approximated["inline-gap"] === undefined && (approximated.hyphen?.count ?? 0) === textsIn(r.spec).filter((n) => n.text?.endsWith("-")).length && (approximated.hyphen?.count ?? 0) >= 2 && approximated["word-spacing"] === undefined && approximated["mixed-inline"] === undefined);

    const left = more.r.stats;
    check(`…and of words the other way, the ends of a line, columns (${JSON.stringify([left.dropped, left.approximated])})`, JSON.stringify([left.dropped, left.approximated]) === "[{},{}]");
    const one = async (html: string): Promise<{ n: TreeNodeSpec | undefined; stats: WidthResult["stats"] }> => { const got = await capture(`<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px/20px Arial}p{margin:0}</style>${html}`); return { n: textsIn(got.spec)[0], stats: got.stats }; };
    {
      const parts = ["\u{1F600}", "\u{1F469}\u200d\u{1F4BB}", "\u{1F44D}\u{1F3FD}", "e\u0301", "\u{1F1EA}\u{1F1EC}"], { n } = await one(`<p style="word-spacing:3px">Go ${parts.map((c) => `<b style="padding:0 6px">${c}</b> <i style="padding:2px">x${c}</i>`).join(" ")} e<b>\u0301</b> on</p>`);
      const halves = (n?.runs ?? []).filter((q) => /^[\udc00-\udfff\u0300-\u036f\u200d\ufe0f]|[\ud800-\udbff\u200d]$|^[\u{1F3FB}-\u{1F3FF}]/u.test(q.text) || /^[\udc00-\udfff]|[\ud800-\udbff]$/.test(q.text));
      check(`no run splits a character (${JSON.stringify(halves.map((q) => q.text))})`, (n?.runs?.length ?? 0) > 20 && halves.length === 0 && n?.runs?.map((q) => q.text).join("") === n?.text && parts.every((c) => n?.runs?.some((q) => q.text === c)));
      const first = await one("<p style='width:200px'><b>\u05de\u05d9\u05dc\u05d9\u05dd</b> is the first word of these, which go on over lines</p>");
      check(`a first word that runs the other way is no indent (${JSON.stringify([first.n?.runs, first.stats.approximated])})`, first.n?.runs?.every((q) => q.paragraphIndent === undefined && q.font?.letterSpacing === undefined) === true && first.stats.approximated["inline-gap"] === undefined);
      const turned = await one("<p>Say <bdo dir='rtl'>abc</bdo> now</p>");
      check(`letters turned round are said (${JSON.stringify(turned.stats.approximated)})`, turned.stats.approximated["mixed-inline"]?.count === 1);
      const cut = await one("<p style='width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-indent:20px'>Words that go on past the end of their line</p>");
      check(`a line that is cut off keeps its indent (${JSON.stringify([cut.n?.runs, cut.n?.truncate])})`, cut.n?.truncate === true && cut.n.runs?.[0]?.paragraphIndent === 20);
      const aside = (await capture(`<!doctype html><meta charset="utf-8"><style>*{margin:0}body{font:16px/20px Arial}</style><div style='display:flex;flex-direction:column;width:200px;text-align:center'><p><b style='padding-left:20px'>New</b></p><b>x</b></div>`)).spec.children?.[0]?.children?.[0];
      check(`room before a centred line in a column is its frame's padding, and no character (${JSON.stringify(aside)})`, JSON.stringify(aside?.layout?.padding) === "[0,0,0,20]" && aside?.alignSelf === "stretch" && aside.children?.length === 1 && aside.children[0]?.grow === 1 && aside.children[0].text === "New");
      const parted = await one("<div style='display:flex;flex-direction:column;width:93px'><p style='word-break:break-all'>Incomprehensibilities of it</p><b>x</b></div>");
      check(`words the page parts anywhere are said (${JSON.stringify(parted.stats.approximated)})`, parted.stats.approximated["tight-text"]?.count === 1);
      const turnedRound = await one("<p dir='rtl'>Google \u05de\u05d9\u05dc\u05d9\u05dd</p>");
      check(`…and a text Figma reads the other way (${JSON.stringify(turnedRound.stats.approximated)})`, turnedRound.stats.approximated["text-direction"]?.count === 1);
      const beside = await one("<div style='columns:2;width:300px'><div style='float:left;width:20px;height:20px'></div>Words that go on over several lines beside a float, in columns, and on from there to the next one of them</div>");
      check(`columns with a float in them are said (${JSON.stringify(beside.stats.approximated)})`, beside.stats.approximated["float-text"]?.count === 1);
    }

    console.log("what a line needs more in Figma, by where the text is:");
    {
      const kids = (name: string): TreeNodeSpec[] => { const i = cases.findIndex(([n]) => n === name); return r.spec.children?.find((c) => c.x === 20 + (i % COLUMNS) * CELL_W && c.y === 20 + Math.floor(i / COLUMNS) * CELL_H)?.children ?? []; };
      const all = (n: TreeNodeSpec): TreeNodeSpec[] => [n, ...(n.children ?? []).flatMap(all)], spaced = (n: TreeNodeSpec | undefined): string[] => (n?.runs ?? []).flatMap((q) => (q.font?.letterSpacing ? [`${q.text}${q.font.letterSpacing.value}`] : []));
      const items = kids("full: a wrapping row")[0]?.children ?? [];
      check(`a wrapping row that is full: each item as wide as on the page, its text hugging in it (${JSON.stringify(items.map((n) => [n.box?.w, n.children?.[0]?.autoResize]))})`, items.length === 4 && items.every((n) => n.text === undefined && n.children?.[0]?.autoResize === "width_and_height"));
      for (const [name, want] of [["full: in a column", [" -0.59"]], ["full: in a column, centred", [" -0.59"]], ["full: in a column, at the right", [" -0.59"]], ["full: in a row", [" -0.59"]], ["full: grows in a row", [" -0.59"]], ["full: a paragraph", []], ["full: in a growing column", []]] as const) {
        const [n] = kids(name).flatMap(all).filter((q) => q.text?.startsWith("Words so"));
        check(`${name}: only the space before the line that fills it is narrower, in no layer more (${JSON.stringify([spaced(n), n?.box])})`, n !== undefined && spaced(n).length === want.length && spaced(n).every((v) => /^ -0\.[3-9]\d*$/.test(v)) && kids(name).flatMap(all).every((q) => q.name !== "spare" && q.name !== "words"));
      }
      const p = kids("full: in a column")[0]?.children?.[0];
      check(`a paragraph that fills its column still fills it, and is one text that wraps (${JSON.stringify([p?.alignSelf, p?.autoResize])})`, p?.alignSelf === "stretch" && p.autoResize === "height" && p.runs?.length === 3);
      const beside = (await capture(`<!doctype html><meta charset="utf-8"><style>*{margin:0}body{font:16px/20px Arial}</style><div style="display:flex;gap:8px;width:min-content"><p>Words so <b style="background:#eee">incomprehensible</b></p><div style="flex:none;width:20px;height:90px;background:#eee"></div></div>`)).spec, tall = all(beside).find((n) => n.name === "p");
      check(`one that is as high as what is beside it keeps that height (${JSON.stringify([tall?.box, tall?.heightMode, tall?.alignSelf])})`, tall?.box?.h === 90 && tall.heightMode === undefined && tall.alignSelf === "stretch");
      // the last item of a full line stays on it: what is written of the items and the gaps is never more than the row's room
      const words = "Name Email Status Total Date Owner Alpha Beta Gamma Release Notes Settings Billing Users Help About Pricing Login".split(" "), rows: string[] = [];
      let seed = 7;
      const next = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
      for (let i = 0; i < 120; i++) {
        const items = Array.from({ length: 3 + next(4) }, () => `<span style="${["", "padding:2px 7.3px;background:#eee", "font-weight:700", "font-size:13.3px"][next(4)]}">${words[next(words.length)]}</span>`).join("");
        const box = ["", "padding:3.37px;", "border:1.5px solid #000;", "zoom:1.1;", "padding:0 0.7px;background:#eee;"][next(5)], gap = [8, 4.35, 0, 11.7][next(4)];
        rows.push(`<div class="row" style="width:max-content;gap:3px ${gap}px;${box}${i % 2 ? "display:flex;flex-wrap:wrap" : `display:grid;grid-template-columns:repeat(3,max-content)`}">${items}</div>`);
      }
      const full = all((await capture(`<!doctype html><meta charset="utf-8"><style>*{margin:0}body{font:16px/20px Arial}</style>` + rows.slice(0, 60).join(""))).spec).concat(all((await capture(`<!doctype html><meta charset="utf-8"><style>*{margin:0}body{font:16px/20px Arial}</style>` + rows.slice(60).join(""))).spec)).filter((n) => n.layout?.flexWrap === "wrap");
      let over = 0, tightest = Infinity;
      for (const n of full) {
        const [, pr = 0, , pl = 0] = n.layout?.padding ?? [], k = n.strokesInLayout ? n.strokes?.weight ?? 0 : 0, room = (n.box?.w ?? 0) - pr - pl - 2 * k, gap = n.layout?.gap ?? 0;
        let used = 0;
        for (const c of n.children ?? []) {
          const w = c.box?.w ?? 0;
          if (used && used + gap + w > room + 0.5) used = 0;
          used = Math.fround(Math.fround(used) + (used ? gap : 0) + w);
          tightest = Math.min(tightest, room - used);
          if (used > room) over++;
        }
      }
      check(`${full.length} full rows and grids: no line is wider than its row (${over}; the fullest has ${tightest.toFixed(3)} px left)`, full.length > 50 && over === 0 && tightest < 0.03);
      // a text whose longest line fills its column follows the column: wherever a browser finds room for its words, no word is divided and what is below moves
      {
        const col = kids("full: in a column")[0], widths = [70, 100, 118, 125.41, 126, 180, 400], bad: string[] = [];
        for (const w of widths) for (const extra of [0, 1]) {
          const at0 = (n: TreeNodeSpec): TreeNodeSpec => ({ ...n, box: { h: n.box?.h ?? 0, w } }), made: TreeNodeSpec = { name: "x", box: { w: 500, h: 300 }, children: [{ ...(col as TreeNodeSpec), x: 0, y: 0, box: { w, h: 300 }, children: (col?.children ?? []).map(at0) }] };
          const got = await at<Letter[]>(drawn(made, extra), LETTERS), rows = new Map<number, string>();
          for (const l of got) { const k = [...rows.keys()].find((y) => Math.abs(y - l.y) < 5) ?? l.y; rows.set(k, (rows.get(k) ?? "") + l.ch); }
          const lines = [...rows.entries()].sort((p, q) => p[0] - q[0]).map(([, t]) => t), text = "wordssoincomprehensiblethatgoonbelowit", ends = lines.reduce<number[]>((o, l) => [...o, (o[o.length - 1] ?? 0) + l.length], []);
          // (between which letters a line may end)
          const between = [5, 7, 23, 27, 29, 31, 36, 38];
          if (lines.join("") !== text || (w >= 125 && ends.some((e) => !between.includes(e))) || (w === 400 && lines.length !== 2)) bad.push(`${w}/${extra}: ${lines.join("|")}`);
        }
        check(`a text that fills its column wraps again in a narrower or wider one, no word divided that fits (${bad.join("; ")})`, bad.length === 0);
      }
      // the longer the line and the bigger its letters, the more Figma can need
      {
        const page = `<!doctype html><meta charset="utf-8"><style>*{margin:0}body{font:16px/20px Arial}.b{font:64px/70px Arial}div{display:flex;flex-direction:column}</style>` +
          `<div class="b" style="width:1100px"><p>Words that go on over several lines, whatever font this machine draws them with, and then some more</p><i>x</i></div>` +
          `<div style="width:min-content" class="b"><p>AVAILABILITY of incomprehensibilities</p><i>x</i></div><div style="width:max-content;max-width:1400px"><p>${LONG} and ${LONG} and on</p></div>` +
          `<div style="width:min-content;letter-spacing:-1px"><p>Words so incomprehensible that</p><i>x</i></div><div style="width:min-content"><p>incomprehensible words of it</p><i>x</i></div>`;
        const got = await capture(page), want = await at<Letter[]>(page, LETTERS), wide = await at<Letter[]>(drawn(got.spec, 1), LETTERS);
        const off = want.filter((l) => !wide.some((o) => o.ch === l.ch && Math.abs(o.x - l.x) <= 4 && Math.abs(o.y - l.y) <= 1));
        check(`…long lines and big letters (${off.length} of ${want.length} off: ${off.slice(0, 3).map((l) => `'${l.ch}' at ${l.x.toFixed(1)},${l.y.toFixed(1)}`).join("; ")}; ${JSON.stringify(got.stats.approximated)})`, want.length > 250 && off.length === 0);
      }
      // no layer more where there is room
      const loose = await capture(`<!doctype html><meta charset="utf-8"><style>*{margin:0}body{font:16px/20px Arial}</style><div style="display:flex;flex-wrap:wrap;gap:8px;width:400px"><span>First</span><span>Second one</span></div><div style="display:flex;gap:8px;width:400px"><b>Label</b><p style="flex:1">${LONG} and on</p></div><div style="display:flex;flex-direction:column;width:300px"><p>${LONG}</p></div>`);
      const extra = all(loose.spec).filter((n) => n.runs !== undefined || n.name === "words" || n.name === "span" || n.name === "b" || n.name === "p");
      check(`text with room gets no layer more (${JSON.stringify(extra.map((n) => n.name))})`, extra.length === 0 && all(loose.spec).filter((n) => n.text !== undefined).length === 5);
    }

    const all = (n: TreeNodeSpec): TreeNodeSpec[] => [n, ...(n.children ?? []).flatMap(all)];
    console.log("what inline elements draw behind their words is drawn, a box a line:");
    {
      const css = "body{margin:20px;font:16px/24px Arial;color:#18181b}p{margin:0 0 12px;width:240px}code{font:14px/20px 'Courier New';background:#dbeafe;padding:2px 6px;border-radius:5px}mark{background:#fde68a;color:inherit;padding:0 4px;border-radius:6px}kbd{border:1px solid #475569;border-bottom-width:3px;border-radius:4px;padding:1px 5px;font:13px/16px 'Courier New'}.o{border:2px solid #b91c1c;padding:0 3px}";
      const body = `<p>Run <code>bun install</code> first, then <code>bun start</code></p><p>Words <mark>that a marker went over, on more lines than one of them</mark> go on</p><p>Press <kbd>Esc</kbd> or <span class="o">a box that goes on over the end of its line</span></p><p style="text-align:center"><mark>Centred <code>code in it</code></mark></p>` +
        `<p dir="rtl"><mark>\u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 \u05d0\u05d7\u05ea \u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 \u05d0\u05d7\u05ea \u05de\u05d9\u05dc\u05d9\u05dd</mark></p><div style="display:flex;gap:8px;width:300px;margin-bottom:12px"><span>In <code>a row</code></span><p style="flex:1;margin:0">that <mark>grows</mark></p></div>` +
        `<div style="background:#f1f5f9;padding:8px;width:240px;margin-bottom:12px">Painted <mark>itself</mark></div><div style="width:240px">Beside <code>this</code><div>a block</div></div><p style="zoom:1.25">At <code>another</code> size</p><p>Faded <mark style="opacity:.5">a half</mark></p>`;
      const page = `<!doctype html><meta charset="utf-8"><style>${css}</style>${body}`, got = await capture(page);
      // (without the letters: where those are is checked above)
      const BARE = "<style>*{color:transparent !important}</style>";
      const shot = async (what: string): Promise<{ w: number; h: number; data: Uint8Array | Buffer }> => { const pg = await browser.newPage({ viewport: { width: 420, height: 560 } }); try { await pg.setContent(what); return decodePng(await pg.screenshot()); } finally { await pg.close(); } };
      const [a, b] = [await shot(page + BARE), await shot(drawn(got.spec) + BARE)];
      // (how many of the boxes' own pixels are another colour in the other picture)
      const colours = [[219, 234, 254], [253, 230, 138], [185, 28, 28], [71, 85, 105], [254, 243, 197]], is = (d: typeof a, i: number, c: number[]): boolean => c.every((v, j) => Math.abs((d.data[i + j] ?? 0) - v) <= 3);
      let on = 0, off = 0;
      for (let i = 0; i < a.w * a.h * 4; i += 4) for (const c of colours) { const p = is(a, i, c), q = is(b, i, c); if (p) on++; if (p !== q) off++; }
      check(`the boxes' pixels are the page's (${off} of ${on} differ)`, on > 8000 && off < on * 0.01);
      check(`nothing is reported as lost (${JSON.stringify(got.stats)})`, got.stats.dropped["inline-paint"] === undefined);
      const first = got.spec.children?.[1], text = first?.children?.find((n) => n.text !== undefined);
      check(`the text is one, over its boxes, and wraps with their frame (${JSON.stringify(first?.children?.map((n) => [n.name ?? "text", n.absolute, n.grow]))})`, first?.children?.length === 3 && first.children[2] === text && text?.grow === 1 && text.autoResize === "height" && first.children.slice(0, 2).every((n) => n.absolute === true));
      const cards = await capture(`<!doctype html><meta charset="utf-8"><style>${css}</style>` + ["Run <code>this</code>", "Then <code>that</code> or <code>more</code>"].map((t) => `<div style="padding:8px;border:1px solid #000"><p>${t}</p><b>Same</b></div>`).join("")), card = cards.candidates[0];
      check(`parts that repeat with other boxes behind their words are still one candidate, its words a property without them (${JSON.stringify(cards.candidates.map((c) => [c.count, c.spec.props]))})`, card?.count === 2 && all(card.spec).filter((n) => n.name === "code").length === 0 && all(card.spec).some((n) => n.propRefs?.characters !== undefined));
      const none = (await capture(page.replace("background:#fde68a", "background:linear-gradient(#fff,#000)"))).stats.dropped["inline-paint"];
      check(`a gradient behind words is not drawn, and said (${JSON.stringify(none)})`, (none?.count ?? 0) >= 6);
      // a page with more of them than a spec holds: as many as fit, lines that fill their box before boxes behind words, each in the page's order
      const css2 = `<!doctype html><meta charset="utf-8"><style>${css}.c{display:flex;flex-direction:column;width:min-content}.c p{margin:0;width:auto}.r{display:flex;flex-wrap:wrap;gap:4px;width:max-content}</style>`;
      const many = await capture(css2 + "<p>A <code>b</code> c</p>".repeat(200)), chips = all(many.spec).filter((n) => n.name === "code"), last = many.spec.children?.map((n) => (n.children ?? []).some((c) => c.name === "code"));
      check(`a page with too many layers for all of them keeps its texts and as many as fit, from the top, and says how many it left out (${JSON.stringify([many.stats.nodes, chips.length, many.stats.dropped, many.stats.approximated])})`, many.stats.nodes <= 500 && many.stats.nodes > 490 && many.stats.texts === 200 && many.stats.dropped["inline-box"]?.count === 200 - chips.length && many.stats.approximated["tight-text"] === undefined && many.stats.dropped["inline-paint"] === undefined && last?.indexOf(false) === chips.length);
      const both = await capture(css2 + "<p>A <code>b</code> c</p>".repeat(150) + `<div class="r"><span>First</span><span>Second one</span><b>Last</b></div>`.repeat(20));
      check(`…the full rows first (${JSON.stringify([both.stats.nodes, both.stats.dropped, both.stats.approximated])})`, all(both.spec).filter((n) => n.name === "span").length === 40 && both.stats.nodes <= 500 && both.stats.nodes > 490 && (both.stats.dropped["inline-box"]?.count ?? 0) > 30 && both.stats.approximated["tight-text"] === undefined);
      const over = await capture(css2 + `<div class="r"><span>First</span><span>Second one</span><b>Last</b></div>`.repeat(90));
      const room = all(over.spec).filter((n) => n.name === "span").length / 2;
      check(`…and says which of those it left out (${JSON.stringify([over.stats.nodes, room, over.stats.approximated])})`, room > 30 && over.stats.approximated["tight-text"]?.count === 90 - room && over.stats.nodes <= 500);
      const tight = await capture(css2 + `<div class="c"><p>Words so incomprehensible that go on</p><b>x</b></div>`.repeat(130));
      check(`…while a line that fills its box needs none (${JSON.stringify([tight.stats.nodes, tight.stats.approximated])})`, tight.stats.nodes === 391 && JSON.stringify(tight.stats.approximated) === "{}" && all(tight.spec).filter((n) => n.runs?.[1]?.text === " ").length === 130);
    }

    console.log("an initial letter is drawn where the page has it:");
    {
      const one = `<!doctype html><meta charset="utf-8"><style>body{margin:20px;font:16px/20px Arial}.il::first-letter{initial-letter:3;color:#ff0000;margin-right:6px}</style><p class="il" style="margin:0;width:200px">Words that go on over several lines, and some more of them here and there</p>`;
      const ink = async (what: string): Promise<number[]> => {
        const pg = await browser.newPage({ viewport: { width: 400, height: 200 } });
        try {
          await pg.setContent(what);
          const d = decodePng(await pg.screenshot()), box = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
          for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) { const k = (y * d.w + x) * 4; if ((d.data[k] ?? 0) - (d.data[k + 1] ?? 0) > 100) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } }
          return box;
        } finally { await pg.close(); }
      };
      const [a, b] = [await ink(one), await ink(drawn((await capture(one)).spec))];
      check(`its ink (${a.join()}; drawn ${b.join()})`, a.every((v, i) => Math.abs(v - (b[i] ?? NaN)) <= 1.5));
    }

    console.log("what cannot be kept is said:");
    const p = (style: string, html: string): string => `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px/20px Arial}</style><p style="margin:0;${style}">${html}</p>`;
    const long = await capture(p("word-spacing:4px;width:900px", "word ".repeat(400) + "<b>bold</b>")), [many] = textsIn(long.spec);
    check(`a text of more words than a spec has runs: its styles, not its spacing (${JSON.stringify([many?.runs?.length, long.stats.approximated])})`, many?.runs?.length === 2 && long.stats.approximated["word-spacing"]?.count === 1);
    for (const style of ["scale:1.5 1", "rotate:4deg", "transform:skewX(4deg)"]) { const got = (await capture(p(style, "Words"))).stats.dropped; check(`${style} (${JSON.stringify(got)})`, got.transform?.count === 1); }
    const clear = await capture(p("color:transparent", "Not seen") + `<p style="background:linear-gradient(red,blue);-webkit-background-clip:text;color:transparent">Gradient words</p>`);
    check(`words in a see-through colour are left out, words a gradient fills are not (${JSON.stringify(textsIn(clear.spec).map((n) => n.text))})`, textsIn(clear.spec).map((n) => n.text).join() === "Gradient words");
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

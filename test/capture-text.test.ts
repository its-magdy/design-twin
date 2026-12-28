// The text of an ordinary page (test/fixtures/capture/text-cases.ts), captured by the real thing (capture-page.ts captureWidth,
// in chromium), its spec drawn back as Figma would show it and compared with the page letter by letter: each letter the page
// shows must be drawn at its place, as big, as bold, as slanted and in its colour (#538, #511, #541). Then what a spec says
// for each: one text that stays editable and wraps, not one cut up.
// Locally this prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-text.test.ts [a part of a case's name]
import path from "node:path";
import type { Browser } from "playwright";
import { check, report } from "./assert.ts";
import { CELL_H, CELL_W, COLUMNS, SHEET_W, TEXT_CASES, sheet } from "./fixtures/capture/text-cases.ts";
import { decodePng } from "../bridge/src/png.ts";
import type { TreeNodeSpec, TreeRunFont } from "../bridge/src/tree-spec.ts";
import { ImageBudget, captureWidth, type WidthResult } from "../design-to-code/capture-page.ts";
import { launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";

const ROOT = path.join(import.meta.dirname, "..");

/** A spec as Figma draws it, in HTML: a text wrapped in its box or as wide as its lines, each paragraph with its own indent. */
function drawn(spec: TreeNodeSpec): string {
  const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "'");
  const font = (f: TreeRunFont | undefined): string => (f ? [
    f?.family && `font-family:'${f.family}'`, f?.weight && `font-weight:${/Bold/.test(f.weight) ? 700 : 400};font-style:${/Italic/.test(f.weight) ? "italic" : "normal"}`, f?.size && `font-size:${f.size}px`,
    f?.color && `color:${f.color}`, f?.lineHeight?.value !== undefined && `line-height:${f.lineHeight.value}px`, `letter-spacing:${f?.letterSpacing?.value ?? 0}px`, f?.decoration && `text-decoration:${f.decoration === "strikethrough" ? "line-through" : f.decoration}`,
    `text-transform:${f?.case === "upper" ? "uppercase" : f?.case === "lower" ? "lowercase" : f?.case === "title" ? "capitalize" : "none"}`,
  ].filter(Boolean).join(";") + ";" : "");
  const draw = (n: TreeNodeSpec, inFlow: boolean): string => {
    const hug = n.autoResize === "width_and_height", l = n.layout?.display === "flex" ? n.layout : undefined;
    let s = (inFlow && !n.absolute ? `position:relative;flex:${n.grow ? "1 1 0" : "none"};` : `position:absolute;left:${n.x ?? 0}px;top:${n.y ?? 0}px;`) + (n.text !== undefined && hug ? "" : `width:${n.box?.w}px;height:${n.box?.h}px;`) + (n.opacity !== undefined ? `opacity:${n.opacity};` : "");
    if (n.text !== undefined) {
      const paragraphs: Array<{ html: string; indent: number }> = [{ html: "", indent: 0 }];
      for (const r of n.runs ?? [{ text: n.text }]) r.text.split("\n").forEach((t, i) => {
        if (i) paragraphs.push({ html: "", indent: 0 });
        const last = paragraphs[paragraphs.length - 1];
        const indent = (r as { paragraphIndent?: number }).paragraphIndent;
        if (last && indent && t) last.indent = indent;
        if (last && t) last.html += n.runs ? `<span style="${esc(font((r as { font?: TreeRunFont }).font))}">${esc(t)}</span>` : esc(t);
      });
      return `<div style="${esc(`${s}${font(n.font)}white-space:${hug ? "pre" : "pre-wrap"};overflow-wrap:anywhere;text-align:${n.font?.align === "justified" ? "justify" : n.font?.align ?? "left"}`)}">${paragraphs.map((q) => `<div style="text-indent:${q.indent}px">${q.html || "<br>"}</div>`).join("")}</div>`;
    }
    if (l) s += `display:flex;flex-direction:${l.flexDirection ?? "row"};flex-wrap:${l.flexWrap ?? "nowrap"};gap:${l.gap ?? 0}px;justify-content:${l.justifyContent ?? "flex-start"};align-items:${l.alignItems ?? "flex-start"};${Array.isArray(l.padding) ? `padding:${l.padding.map((v) => `${v}px`).join(" ")};` : ""}`;
    return `<div style="${esc(s)}">${(n.children ?? []).map((c) => draw(c, l !== undefined)).join("")}</div>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style>${draw({ ...spec, x: 0, y: 0 }, false)}`;
}

interface Letter { ch: string; x: number; y: number; h: number; look: string; bold: boolean; xs: number[]; ruled: boolean }
/** In the page: every letter it shows, where, how high and in what look. */
const LETTERS = `(() => {
  const out = [], walk = document.createTreeWalker(document.body, 4), r = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement; if (/^(STYLE|SCRIPT)$/.test(e.tagName) || !(getComputedStyle(e).display === "contents" ? e.parentElement : e).checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const s = getComputedStyle(e); if (/^rgba.*, 0\\)$/.test(s.color)) continue;
    for (let i = 0; i < n.length; i++) {
      if (!n.data[i].trim() || n.data[i] === "\\u00ad") continue;
      r.setStart(n, i); r.setEnd(n, i + 1);
      // (a letter beside a hyphen the page puts in has the hyphen's box too)
      const all = [...r.getClientRects()].filter((b) => b.width > 0), q = all[all.length - 1]; if (!q) continue;
      out.push({ ch: n.data[i].toLowerCase(), x: /[\\u0590-\\u08ff]/.test(n.data[i]) ? q.right : q.left, y: (q.top + q.bottom) / 2, h: q.height, look: s.fontStyle + s.color, bold: Number(s.fontWeight) >= 600, xs: all.map((b) => b.left), ruled: !!e.closest(".fl,.fs,.fn,.fu,.il,.i2,.pad") });
    }
  }
  return out;
})()`;

async function run(browser: Browser): Promise<void> {
  const only = process.argv[2], cases = only === undefined ? TEXT_CASES : TEXT_CASES.filter(([n]) => n.includes(only));
  let served = "";
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(served, { headers: { "content-type": "text/html; charset=utf-8" } }) });
  const capture = async (html: string): Promise<WidthResult> => {
    served = html;
    return await captureWidth(browser, SHEET_W, { url: `http://127.0.0.1:${server.port}/`, name: "t", root: null, height: 800, ready: null, timeout: 60_000, outRel: "out", budget: new ImageBudget(), map: null });
  };
  const at = async <T>(html: string, what: string): Promise<T> => { const pg = await browser.newPage({ viewport: { width: SHEET_W, height: 800 } }); try { await pg.setContent(html); return await pg.evaluate<T>(what); } finally { await pg.close(); } };
  try {
    const html = sheet(cases), r = await capture(html), [want, have] = await Promise.all([at<Letter[]>(html, LETTERS), at<Letter[]>(drawn(r.spec), LETTERS)]);
    if (process.env.SHOW) console.log(JSON.stringify(r.spec.children, null, 1), JSON.stringify(r.stats));
    const cell = (l: Letter): number => Math.floor(l.y / CELL_H - 0.02) * COLUMNS + Math.floor(l.x / CELL_W);
    // [px a letter may be off, how many]: no character stands before a word that starts a line in an element with padding, or
    // after words that do not show: that word starts where the line does (said in the report), all after it where they do
    const FIRST_WORD: Record<string, [number, number]> = { "mark that starts a line": [6, 11], "hidden words over a line's end": [170, 4] };
    console.log("each text, drawn back from its spec, is the page's:");
    cases.forEach(([name], i) => {
      const mine = want.filter((l) => cell(l) === i), theirs = have.filter((l) => cell(l) === i);
      let off = 0, moved = 0, worst = 0, size = 0, first = "";
      const letters = /^initial letter/.test(name) ? mine.slice(1) : mine; // (Chromium gives an initial letter the box of a plain one)
      for (const l of letters) {
        // the same letter nearest to its place
        let best: Letter | null = null, d = Infinity;
        for (const o of theirs) if (o.ch === l.ch) { const e = Math.min(Math.abs(o.x - l.x), ...(l.xs.length > 1 ? l.xs.map((x) => Math.abs(o.x - x)) : [])) + 2 * Math.abs(o.y - l.y); if (e < d) { d = e; best = o; } }
        if (d < Infinity) worst = Math.max(worst, d); else worst = Infinity;
        if (d > (FIRST_WORD[name]?.[0] ?? 0) + 1.5) { if (process.env.SHOW) console.log(l, best); off++; first ||= `'${l.ch}' at ${l.x.toFixed(1)},${l.y.toFixed(1)}, drawn at ${best?.x.toFixed(1)},${best?.y.toFixed(1)}`; }
        // (what a ::first-letter or ::first-line rule changes is not in the element's style: checked by its case below)
        if (d > 1.5) moved++;
        if (best && (Math.abs(best.h - l.h) > 1 + l.h * 0.05 || (!l.ruled && (best.look !== l.look || best.bold !== l.bold)))) size++;
      }
      const extra = theirs.filter((l) => l.ch !== "\u2022" && !/[\d.]/.test(l.ch)).length - mine.filter((l) => !/[\d.]/.test(l.ch)).length;
      check(`${name} (${off} of ${mine.length} letters off, ${moved} by more than 1.5 px, ${worst.toFixed(1)} px at most${first ? `: ${first}` : ""}; ${size} in another look; ${extra} too many)`, mine.length > 0 && off === 0 && moved <= (FIRST_WORD[name]?.[1] ?? 0) && size === 0 && extra === 0);
    });
    if (only !== undefined) return;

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
    const { dropped, approximated } = r.stats;
    check(`the report counts what no spec can say, and nothing else (${JSON.stringify([dropped, approximated])})`, dropped.transform === undefined && approximated["inline-gap"]?.count === 2 && (approximated.hyphen?.count ?? 0) >= 2 && approximated["word-spacing"] === undefined && approximated["mixed-inline"] === undefined);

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

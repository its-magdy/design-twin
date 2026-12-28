// Realistic texts of ordinary pages (test/fixtures/capture/text-corpus.ts), captured by the real thing and drawn back as Figma would show them, each
// compared with the page, text by text: one whose lines are not the page's is counted in the report, and none is that was right before (KNOWN); no letter
// spacing is more than the page's own and the little a full line gets, and code in a text, items aligned by themselves and texts of hundreds of words are
// where the page has them (#538, #492).
// Locally this prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-text-corpus.test.ts [seed]
import path from "node:path";
import type { Browser } from "playwright";
import { check, report } from "./assert.ts";
import { CORPUS_COLUMNS, CORPUS_W, corpusSheet, textCorpus, type CorpusCase } from "./fixtures/capture/text-corpus.ts";
import { LETTERS, drawn, type Letter } from "./figma-text.ts";
import type { TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { ImageBudget, captureWidth, type WidthResult } from "../design-to-code/capture-page.ts";
import { INIT_SCRIPT, launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";

const ROOT = path.join(import.meta.dirname, "..");
const only = process.argv[2];
const plain = (name: string, html: string, gaps: number[] = [0]): CorpusCase => ({ name, group: "case", html, gaps });
const p = (style: string, html: string): string => `<p style="margin:0;${style}">${html}</p>`;
const code = (t: string): string => `<code style="font-family:'Courier New',monospace;font-size:.875em;background:#e5e7eb">${t}</code>`;

/** Words Figma can part where the browser does not, or that stand alone on a line. */
const PATHS = [140, 200, 240, 280, 300].flatMap((w) => [["path", "Open the file src/components/navigation/Button.tsx and change it"], ["address", "Read more at https://example.com/docs/install before you start"], ["roles", "Pick the owner/administrator/editor role for this member"],
  ["hyphens", "Our state-of-the-art, end-to-end-encrypted service runs"],
  ["long address", "https://docs.example.com/guides/getting-started/first-project?lang=en is where all of it is kept."], ["padded path", `Changes to tests are kept and <code style="font-family:'Courier New';font-size:.875em;padding:0 6px">/etc/hosts</code> main them for all.`]].flatMap(([n, t]) => [plain(`${n}, ${w} px`, p(`width:${w}px`, t ?? ""), n === "padded path" ? [0, 6] : [0]), plain(`${n}, ${w} px, in a column`, `<div style="display:flex;flex-direction:column;width:${w}px">${p("", t ?? "")}<i>x</i></div>`, n === "padded path" ? [0, 6] : [0])]));
const COMMANDS = ["install", "build", "start", "serve", "watch", "files", "source", "again", "tests"];
/** Code on most of a text's lines. */
const CODE = ["Arial", "Verdana", "Georgia", "Times New Roman"].flatMap((f) => ["1.5", "26px"].map((lh) => plain(`code on every line, ${f} ${lh}`, p(`width:230px;font:16px/${lh} '${f}'`, `Run ${COMMANDS.map(code).join(" first of all, and then go on with ")} and the rest`))));
const item = (style: string, el = "span"): string => `<${el} style="${style}">Aligned</${el}>`;
/** Items their layout does not align like the others. */
const ALIGNED = ["center", "flex-end", "flex-start", "stretch"].flatMap((a) => ["flex-start", "center", "stretch"].flatMap((all) => ["", "padding:4px 8px;background:#dbeafe"].flatMap((look) => [
  plain(`${a} in a column of ${all}${look && ", a box"}`, `<div style="display:flex;flex-direction:column;gap:6px;width:260px;align-items:${all}"><span>First of them</span>${item(`align-self:${a};${look}`)}<b>Last</b></div>`),
  plain(`${a} in a row of ${all}${look && ", a box"}`, `<div style="display:flex;gap:6px;height:90px;align-items:${all}"><span>First</span>${item(`align-self:${a};${look}`)}<b>Last</b></div>`)])));
ALIGNED.push(plain("one in the middle of a line of a row that wraps", `<div style="display:flex;flex-wrap:wrap;gap:6px;width:200px"><div style="width:40px;height:50px;background:#dbeafe"></div>${item("align-self:center")}<span>Another one here</span><b>Last</b></div>`));

/** The texts Figma does not lay out as the page does, with the fonts of macOS. Another one that is not right was right before. (Take out what a change gets right.) */
const KNOWN = new Set([...Object.entries({ path: [140, 200, 240, 280, 300], address: [140, 200, 240, 280, 300], roles: [140, 200, 240], "long address": [140, 200, 240, 280], "padded path": [140, 240, 280, 300] }).flatMap(([n, widths]) => widths.flatMap((w) => [`${n}, ${w} px`, `${n}, ${w} px, in a column`])),
  "3.19 path Times New Roman 16/1.6", "3.51 path Georgia 13/20px", "11.35 path Georgia 13/1.5", "3.2 long Trebuchet MS 16/1.4", "3.3 long Helvetica 16/24px", "3.5 long Georgia 14/22px", "3.7 long Helvetica 13/20px", "11.1 long Tahoma 14/22px"]);

interface Row { c: CorpusCase; x: number; y: number; texts: TreeNodeSpec[] }
/** One capture of `cases`, drawn as often as asked: what Figma can need more for a line changes the drawing, not the capture. */
interface Sheet { cases: readonly CorpusCase[]; h: number; r: WidthResult; want: Array<Map<string, Letter[]>>; /** the texts it counts as not held */ said: number; /** …and those with words of several sizes */ mixed: number }

async function run(browser: Browser): Promise<void> {
  const lettersOf = async (html: string): Promise<Letter[]> => {
    const pg = await browser.newPage({ viewport: { width: CORPUS_COLUMNS * CORPUS_W + 60, height: 800 } });
    await pg.addInitScript(INIT_SCRIPT);
    await pg.setContent(html);
    const v = await pg.evaluate<Letter[]>(LETTERS);
    await pg.close();
    return v;
  };
  const textsIn = (n: TreeNodeSpec): TreeNodeSpec[] => (n.text !== undefined ? [n] : (n.children ?? []).flatMap(textsIn));
  const cell = (x: number, y: number, h: number): number => Math.floor((y - 5) / h) * CORPUS_COLUMNS + Math.floor(x / CORPUS_W);
  /** the letters of each of `n` cells, by character, in their order; `skip`: those left out */
  const byCell = (all: readonly Letter[], n: number, h: number, skip: (l: Letter, before: string) => boolean = () => false): Array<Map<string, Letter[]>> => {
    const out = Array.from({ length: n }, () => new Map<string, Letter[]>()), last = Array.from({ length: n }, () => "");
    for (const l of all) {
      const i = cell(l.x, l.y, h), of = out[i];
      if (!of) continue;
      if (!skip(l, last[i] ?? "")) { const same = of.get(l.ch); if (same) same.push(l); else of.set(l.ch, [l]); }
      last[i] = l.ch;
    }
    return out;
  };
  const captured = async (cases: readonly CorpusCase[], h: number): Promise<WidthResult> => {
    const page = corpusSheet(cases, h), server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } }) });
    try {
      return await captureWidth(browser, CORPUS_COLUMNS * CORPUS_W + 60, { url: `http://127.0.0.1:${server.port}/`, name: "corpus", root: null, height: 800, ready: null, timeout: 60000, outRel: "out", budget: new ImageBudget(), map: null });
    } finally {
      void server.stop(true);
    }
  };
  const counted = (r: WidthResult, kind: string): number => r.stats.approximated[kind]?.count ?? 0;
  const sheetOf = async (cases: readonly CorpusCase[], h: number): Promise<Sheet> => {
    const [r, letters] = await Promise.all([captured(cases, h), lettersOf(corpusSheet(cases, h))]);
    // (an i after an f can be one letter with it on the page)
    return { cases, h, r, want: byCell(letters, cases.length, h, (l, before) => l.ch === "i" && before === "f"), said: counted(r, "tight-text"), mixed: counted(r, "mixed-size-lines") };
  };
  /** how far each case's letters are from the page's (px, across and down) with `extra` of what Figma can need more for a line, and its texts */
  const rowsOf = async ({ cases, h, r, want }: Sheet, extra: number): Promise<Row[]> => {
    const have = byCell(await lettersOf(drawn(r.spec, extra)), cases.length, h), texts = cases.map((): TreeNodeSpec[] => []);
    for (const n of r.spec.children ?? []) texts[cell((n.x ?? 0) + 2, n.y ?? 0, h)]?.push(...textsIn(n));
    return cases.map((c, i) => {
      let x = 0, y = 0;
      for (const [ch, letters] of want[i] ?? []) for (const l of letters) {
        let best: Letter | null = null, d = Infinity, over = Infinity;
        for (const o of have[i]?.get(ch) ?? []) {
          let by = Math.abs(l.x - o.x);
          for (const v of l.xs) by = Math.min(by, Math.abs(v - o.x));
          const e = Math.max(by, Math.abs(o.y - l.y));
          if (e < d) { d = e; best = o; over = by; }
        }
        x = Math.max(x, over);
        y = Math.max(y, best ? Math.abs(best.y - l.y) : Infinity);
      }
      return { c, x, y, texts: texts[i] ?? [] };
    });
  };
  /** the letter spacings that are neither the page's nor within what a full line gets of it */
  const beyond = (rows: ReadonlyArray<{ c: CorpusCase; texts: TreeNodeSpec[] }>): string[] => rows.flatMap(({ c, texts }) => {
    const sums = c.gaps.flatMap((a) => c.gaps.flatMap((b) => c.gaps.map((d) => a + b + d))), most = Math.max(...sums), least = Math.min(...sums);
    return texts.flatMap((t) => (t.runs ?? []).flatMap((q) => { const v = q.font?.letterSpacing?.value ?? 0, room = 1.41 + 0.0015 * (t.box?.w ?? 0); return v < least - room || v > most + room ? [`${c.name}: ${v}`] : []; }));
  });
  const WRONG = 3;
  const off = (rows: ReadonlyArray<{ c: CorpusCase; x: number; y: number }>, by: number): string[] => rows.flatMap((q) => (q.x > by || q.y > by ? [`${q.c.name}: ${q.x.toFixed(1)}, ${q.y.toFixed(1)}`] : []));

  /** how many texts the report counts for a case captured by itself, each case once; several pages at a time: most of a small one's time is waiting */
  const alone = new Map<CorpusCase, number>(), AT_ONCE = 6;
  const aloneOf = async (cases: readonly CorpusCase[], h: number): Promise<void> => {
    const left = cases.filter((c) => !alone.has(c));
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let c = left.shift(); c; c = left.shift()) { const r = await captured([c], h); alone.set(c, counted(r, "tight-text") + counted(r, "mixed-size-lines")); } }));
  };
  /** what of `wrong` the report says nothing about, each captured by itself; and what was right before */
  const checked = async (what: string, rows: readonly Row[], h: number): Promise<void> => {
    const wrong = rows.filter((q) => q.x > WRONG || q.y > WRONG).map((q) => q.c);
    await aloneOf(wrong, h);
    const unsaid = wrong.filter((c) => !alone.get(c)).map((c) => c.name);
    check(`${what}: each of the ${wrong.length} that are not as on the page is counted (not: ${unsaid.join(" | ")})`, unsaid.length === 0);
    // (elsewhere other fonts are drawn for the same names)
    const turned = wrong.map((c) => c.name).filter((n) => !KNOWN.has(n));
    if (process.platform === "darwin" && only === undefined) check(`…and none of them was right before (${turned.join(" | ")})`, turned.length === 0);
  };

  if (only === undefined) {
    const paths = await sheetOf(PATHS, 200);
    for (const extra of [0, 1]) {
      const rows = await rowsOf(paths, extra), wrong = off(rows, WRONG);
      check(`paths, addresses and words with hyphens: no spacing beyond what a full line gets (${beyond(rows).join(" | ")})`, beyond(rows).length === 0);
      check(`…and not each is counted (${wrong.length} are not as on the page, ${paths.said} counted)`, wrong.length <= paths.said && paths.said < PATHS.length);
      await checked("paths, addresses and words with hyphens", rows, 200);
    }
    const lines = await rowsOf(await sheetOf(CODE, 700), 0), sheet = await sheetOf(ALIGNED, 140), items = await rowsOf(sheet, 0);
    check(`with code on every line the words stay on the page's lines, from the first to the last (${off(lines, 1.6).join(" | ")})`, off(lines, 1.6).length === 0 && lines.every((q) => q.texts.length === 1));
    // (a text that hugs is a whole number of px wide in Figma)
    check(`an item that is aligned by itself is where the page has it, and so are those beside it (${off(items, 2.1).join(" | ")})`, off(items, 2.1).length === 0);
    const framesIn = (n: TreeNodeSpec): TreeNodeSpec[] => [...(n.name === "aligned" ? [n] : []), ...(n.children ?? []).flatMap(framesIn)], frames = framesIn(sheet.r.spec);
    check(`…by a frame round it that stretches (${frames.length}); no layer has an alignSelf that Figma ignores`, frames.length > 20 && frames.every((n) => n.alignSelf === "stretch" && n.children?.length === 1) && !/"alignSelf":"(min|center|max)"/.test(JSON.stringify(sheet.r.spec)));
  }
  for (const seed of only === undefined ? [3, 11] : [Number(only)]) for (const long of [false, true]) {
    const cases = textCorpus(long ? 8 : 54, seed, long), h = long ? 9000 : 700, sheet = await sheetOf(cases, h), said = sheet.said + sheet.mixed;
    for (const extra of [0, 1]) {
      const rows = await rowsOf(sheet, extra), wrong = off(rows, WRONG);
      const what = `${cases.length} ${long ? "long texts" : "texts"} of seed ${seed}${extra ? ", with all that Figma can need more for a line" : ""}`;
      check(`${what}: no more of them are wrong than are counted (${wrong.length}: ${wrong.join(" | ")}; counted: ${said})`, wrong.length <= said && wrong.length <= cases.length / 2);
      await checked(what, rows, h);
      if (!extra) check(`…and no spacing is beyond the page's and what a full line gets (${beyond(rows).join(" | ")})`, beyond(rows).length === 0);
    }
  }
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

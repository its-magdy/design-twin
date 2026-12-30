// Form controls and masked text as the browser draws them (#518, #519, #534, #536): each page captured by the real thing
// (capture-page.ts captureWidth, in chromium), its spec's texts and borders compared with the browser's own pixels.
// What --verify makes of them is in test/capture-verify-controls.test.ts.
// Locally this prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-controls.test.ts
import path from "node:path";
import type { Browser, BrowserContext, Page } from "playwright";
import { check, report } from "./assert.ts";
import { decodePng, type Rgba } from "../bridge/src/png.ts";
import { mapEntriesByCode } from "../design-to-code/code-usage.ts";
import type { TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { shadeOf } from "../design-to-code/capture-button.ts";
import { arrowPng, handleIn } from "../design-to-code/capture-control.ts";
import { ImageBudget, captureWidth, type WidthResult } from "../design-to-code/capture-page.ts";
import { launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";
import { askingAlike } from "../design-to-code/probe-fonts.ts";
import { withoutHidden } from "../design-to-code/probe-control.ts";

const ROOT = path.join(import.meta.dirname, "..");
const CSS = "body { margin: 0; font: 16px/24px Arial, Helvetica, sans-serif; color: #18181b; background: #fff; } .c { position: absolute; left: 20px; }";
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const all = (n: TreeNodeSpec): TreeNodeSpec[] => [n, ...(n.children ?? []).flatMap(all)];
const textsOf = (r: WidthResult): string[] => all(r.spec).flatMap((n) => (n.text !== undefined ? [n.text] : []));

// ---- without a browser
{
  // a white page with a grey diagonal over it, half see-through at one end
  const pic = (under: number): Rgba => { const data = new Uint8Array(20 * 20 * 4).fill(255); for (let i = 0; i < 400; i++) data.set([under, under, under], i * 4); for (let i = 0; i < 6; i++) { const a = i === 0 ? 0.5 : 1; data.set([0, 1, 2].map(() => Math.round(100 * a + under * (1 - a))), ((12 + i) * 20 + 12 + i) * 4); } return { w: 20, h: 20, data }; };
  const h = handleIn(pic(0), pic(255), { x0: 0, y0: 0, x1: 20, y1: 20 }, 10);
  check(`a handle is what covers black and white alike, in its own colour (${h?.x},${h?.y} ${h?.w}x${h?.h})`, h !== null && h.x === 12 && h.y === 12 && h.w === 6 && same([...h.rgba.slice(-4)], [100, 100, 100, 255]) && Math.abs((h.rgba[3] ?? 0) - 128) <= 1 && Math.abs((h.rgba[0] ?? 0) - 100) <= 1);
  check("…and is written in it, not in the text's", h !== null && same([...decodePng(arrowPng({ ...h, w: h.w, h: h.h }, "rgb(255, 0, 0)") ?? new Uint8Array()).data.slice(-4)], [100, 100, 100, 255]));
  check("nothing on it, or a picture that differs all over: no handle", handleIn(pic(0), pic(0), { x0: 0, y0: 0, x1: 20, y1: 20 }, 10) === null);
  const clear: Rgba = { w: 320, h: 192, data: new Uint8Array(320 * 192 * 4) };
  check("a border that draws nothing has no shade", shadeOf(clear) === null);
  const short = withoutHidden({ behaviour: { rows: [{ detail: "987 rows", evidence: { snapshot: "- text: Card 987", tag: "p" } }], consoleErrors: ["cvv 987", "id 19870"] }, consoleErrors: ["cvv 987", "id 19870"] }, { values: [], texts: ["987"] });
  check(`a short masked text goes from a snapshot and a console message as a word of its own (${JSON.stringify(short)})`, short.behaviour.rows[0]?.evidence.snapshot === "- text: Card \u2022\u2022\u2022" && same(short.consoleErrors, ["cvv \u2022\u2022\u2022", "id 19870"]) && short.behaviour.rows[0]?.detail === "987 rows");
  const both = withoutHidden({ snapshot: "- textbox: made-up-1234", a: '[value="made-up-1234"]', consoleErrors: ["got made-up-1234"] }, { values: ["made-up-1234"], texts: ["1234", "up"] });
  check(`a field's value that holds a masked text goes whole, not that part of it (${JSON.stringify(both)})`, same(both, { snapshot: "- textbox: \u2022\u2022\u2022", a: '[value="\u2022\u2022\u2022"]', consoleErrors: ["got \u2022\u2022\u2022"] }));
  const hidden = { values: [], texts: ["1234 5678", "987"] };
  check("a masked text is taken out of a sentence and a name; a short one only where it stands alone in quotes", same(withoutHidden({ a: "- paragraph: Card 1234 5678 ends", b: '- button "987"', c: "9876 rows", nodes: ["1234 5678"] }, hidden),
    { a: "- paragraph: Card \u2022\u2022\u2022 ends", b: '- button "\u2022\u2022\u2022"', c: "9876 rows", nodes: ["1234 5678"] }));
}

async function cases(browser: Browser): Promise<void> {
  let served = "";
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(served, { headers: { "content-type": "text/html; charset=utf-8" } }) });
  const html = (rows: string[], css: string): string => `<!doctype html><html><head><style>${CSS}${css}</style></head><body style="height:${rows.length * 80}px">${rows.map((h, i) => `<div class="c" id="c${i}" style="top:${i * 80 + 20}px">${h}</div>`).join("")}</body></html>`;
  const capture = async (rows: string[], css = "", map: Parameters<typeof captureWidth>[2]["map"] = null, by: Browser = browser): Promise<WidthResult> => {
    served = html(rows, css);
    return await captureWidth(by, 800, { url: `http://127.0.0.1:${server.port}/`, name: "t", root: null, height: 600, ready: null, timeout: 30_000, outRel: "out", budget: new ImageBudget(), map });
  };
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const shoot = async (content: string): Promise<Rgba> => { const p = await context.newPage(); try { await p.setContent(content); return decodePng(await p.screenshot({ fullPage: true })); } finally { await p.close(); } };
  /** the ink in a row's strip: its box, px; only pixels nearer to `ink` than to anything else drawn there (the words are red) */
  const red = (img: Rgba, i: number): number[] | null => {
    let b: number[] | null = null;
    for (let y = i * 80; y < i * 80 + 80; y++) for (let x = 0; x < img.w; x++) {
      const at = (y * img.w + x) * 4, [r = 0, g = 0, l = 0] = img.data.slice(at, at + 3);
      if (r - Math.max(g, l) > 90) b = b ? [Math.min(b[0] ?? 0, x), Math.min(b[1] ?? 0, y), Math.max(b[2] ?? 0, x), Math.max(b[3] ?? 0, y)] : [x, y, x, y];
    }
    return b;
  };
  /** the spec's texts alone, drawn where it puts them */
  const redrawn = (r: WidthResult): string => {
    const out: string[] = [];
    const go = (n: TreeNodeSpec, x: number, y: number): void => {
      const X = x + (n.x ?? 0), Y = y + (n.y ?? 0), f = n.font;
      if (n.text !== undefined) out.push(`<div style="position:absolute;left:${X}px;top:${Y}px;width:${n.box?.w}px;height:${n.box?.h}px;color:#f00;font:${f?.weight === "Bold" ? 700 : 400} ${String(f?.size)}px '${f?.family}';letter-spacing:${f?.letterSpacing && typeof f.letterSpacing === "object" && "value" in f.letterSpacing ? String(f.letterSpacing.value) : 0}px;text-transform:${f?.case === "upper" ? "uppercase" : "none"};line-height:${f?.lineHeight && typeof f.lineHeight === "object" && "value" in f.lineHeight ? String(f.lineHeight.value) + "px" : "normal"};text-align:${f?.align ?? "left"};display:flex;flex-direction:column;justify-content:${f?.valign === "center" ? "center" : "flex-start"}"><div style="white-space:${n.truncate ? "pre" : "pre-wrap"};overflow:hidden">${n.text}</div></div>`);
      for (const c of n.children ?? []) go(c, X, Y);
    };
    go(r.spec, 0, 0);
    return `<!doctype html><body style="margin:0;height:${r.doc.root.rect.h}px">${out.join("")}`;
  };
  try {
    console.log("the words of a control stand where the browser draws them:");
    {
      const styled = "border:1px solid #ccc;border-radius:6px;padding:6px 10px;font:14px Arial";
      const rows: Array<[string, string]> = [
        ["a select", "<select><option>Second item</select>"], ["…centred", '<select style="width:180px;text-align:center"><option>Second item</select>'], ["…right-aligned", '<select style="width:180px;text-align:right"><option>Second item</select>'],
        ["…with the page's own style", `<select style="width:180px;${styled}"><option>Second item</select>`], ["…right to left", '<select dir="rtl" style="width:180px"><option>Second item</select>'], ["…without its look", `<select style="appearance:none;${styled}"><option>Second item</select>`],
        ["…indented", '<select style="width:180px;text-indent:12px"><option>Second item</select>'],
        ...["text", "email", "number", "search", "tel", "url", "password"].flatMap((t): Array<[string, string]> => ["left", "center", "right"].map((a) => [`a ${t} field, ${a}`, `<input type="${t}" value="${t === "number" ? "1250" : "Sample"}" style="text-align:${a}">`])),
        ["a styled number field, right", `<input type="number" value="1250" style="${styled};text-align:right">`], ["a number field's placeholder, right", '<input type="number" placeholder="Amount" style="text-align:right">'],
        ["an indented field", '<input value="Sample" style="text-indent:14px">'], ["a high field", '<input value="Sample" style="height:44px">'], ["a disabled field", '<input value="Sample" disabled>'],
        ["spaces before and between the words", '<input value="   two   words">'], ["…after them, right-aligned", '<input value="words   " style="text-align:right">'], ["…on a button", '<input type="submit" value="  Go   now  ">'], ["a button of two lines", '<input type="button" value="Line one&#10;two">'],
        ["a textarea that wraps nothing", '<textarea wrap="off" style="font:14px Arial;width:120px;overflow:hidden">Go on</textarea>'], ["…whose line is too long, right-aligned", '<textarea wrap="off" style="font:14px Arial;width:120px;overflow:hidden;text-align:right">Go on until it ends</textarea>'], ["a button that keeps no spaces", '<input type="submit" value="Go   now" style="white-space:nowrap">'],
        ["a small, spaced placeholder in capitals", '<input class="hint" placeholder="Hint here">'],
        ["a submit button", '<input type="submit" value="Send it">'], ["a button's own words", '<input type="reset">'],
        ["a list box", '<select size="2"><option>Second item</select>'], ["a textarea", "<textarea>One line\nand two</textarea>"], ["…right-aligned", '<textarea style="text-align:right;font:14px Arial">One line\nand two</textarea>'],
      ];
      const css = "input, select, textarea, option { color: #f00 !important; } ::placeholder { color: #f00; } .hint::placeholder { font-size: 9px; letter-spacing: 2px; text-transform: uppercase; } input, select, textarea { resize: none; }", bodies = rows.map(([, h]) => h);
      const r = await capture(bodies, css), page = await shoot(html(bodies, css)), spec = await shoot(redrawn(r));
      rows.forEach(([what], i) => {
        const a = red(page, i), b = red(spec, i);
        // (a select's arrow is in the text's colour too, at one end: it is a picture, so only the page has it here)
        const arrow = /^a select$|^…(centred|right-aligned|with the page|right to left|indented)/.test(what) && i < 7, ends = what === "…right to left" ? [1, 2, 3] : arrow ? [0, 1, 3] : [0, 1, 2, 3];
        check(`${what} (${JSON.stringify([a, b])})`, a !== null && b !== null && ends.filter((k) => !(arrow && (k === 1 || k === 3))).every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) <= 1));
      });
      const generic = all(r.spec).filter((n) => /^(monospace|serif|sans-serif|system-ui)$/.test(String(n.font?.family)));
      check(`no text asks the file for a font called monospace: a textarea's is the one it is drawn with (${generic.length})`, generic.length === 0);
      const long = await capture(["<input value='A long value that does not fit in it' style='text-align:right'>"]);
      const hints = await capture(['<input class="a" placeholder="Hidden">', '<input class="b" placeholder="Clear">', '<input class="c" placeholder="Faint">', '<input class="d" placeholder="Hidden too">', '<textarea wrap="off" style="width:90px">one long line of words</textarea>', '<input value="Upright" style="writing-mode:vertical-rl">'], ".a::placeholder { opacity: 0; } .b::placeholder { color: transparent; } .d::placeholder { visibility: hidden; } .c::placeholder { color: #000; opacity: .4; }");
      const faint = all(hints.spec).find((n) => n.text === "Faint"), line = all(hints.spec).find((n) => n.text === "one long line of words");
      check(`a placeholder the page hides is not written, a faint one is faint (${JSON.stringify([textsOf(hints), faint?.font?.color])})`, !textsOf(hints).some((t) => /Hidden|Clear/.test(t)) && String(faint?.font?.color) === "#00000066");
      check(`a textarea that wraps nothing has a box as wide as its line, and vertical words are in the report (${line?.box?.w})`, (line?.box?.w ?? 0) > 150 && hints.stats.approximated["writing-mode"]?.count === 1);
      const words = all(long.spec).find((n) => n.text !== undefined);
      check(`words longer than their field start at its edge, and the report says they are cut otherwise (${words?.font?.align})`, words?.font?.align === undefined && words?.maxLines === 1 && words.autoResize === "height" && (words.box?.h ?? 99) < 20 && long.stats.approximated["control-overflow"]?.count === 1);
    }

    console.log("text in the generic monospace family is in a font the file can have (#543):");
    {
      // [what, the page, its words]
      const N = "line-height:normal;margin:0";
      const rows: Array<[string, string, string]> = [
        ["a block of code", `<pre style="${N}">let a = 1;\nif (a) go();\nend();</pre>`, "let a = 1;\nif (a) go();\nend();"], ["code in a line", `<p style="margin:0">Run <code>make</code> first</p>`, "Run make first"], ["a key", `<p style="margin:0">Press <kbd>Esc</kbd> now</p>`, "Press Esc now"],
        ["a sample", `<p style="margin:0">It says <samp>done</samp> then</p>`, "It says done then"], ["a text area", "<textarea>Typed line\nand two</textarea>", "Typed line\nand two"], ["a placeholder", '<textarea placeholder="Write here"></textarea>', "Write here"],
        ["weight 500", `<pre style="${N};font-weight:500">medium</pre>`, "medium"], ["weight 600", `<pre style="${N};font-weight:600">semibold</pre>`, "semibold"], ["bold and slanted", `<pre style="${N};font-weight:bold;font-style:italic">both</pre>`, "both"], ["slanted", `<pre style="${N};font-style:oblique">leaning</pre>`, "leaning"],
        ["a font the browser lacks, then the generic one", `<pre style="${N};font-family:'No Such Mono Face',monospace">fell through</pre>`, "fell through"],
        ["a page that names Courier", `<pre style="${N};font-family:Courier,monospace">named</pre>`, "named"], ["a page that names a font and the generic one", `<pre style="${N};font-family:Arial,monospace">present</pre>`, "present"],
        ["a placeholder that names Courier", '<input class="own" placeholder="Hint">', "Hint"],
      ];
      const OWN = ".own::placeholder { font-family: Courier; }";
      interface Face { family: string | undefined; weight: string | undefined; line?: number }
      /** what a capture of the rows wrote: `of`, the font of a row's words (the text's own, or the part's that holds them); `fonts`, of the rows that ask for the generic family */
      const read = (r: WidthResult): { of: (what: string, part?: string) => Face; fonts: Face[]; said: WidthResult["stats"]["approximated"][string] | undefined; notes: string } => {
        const nodes = all(r.spec);
        const fontOf = (words: string, part?: string): Face => {
          const n = nodes.find((x) => x.text === words), run = part === undefined ? undefined : n?.runs?.find((x) => x.text.trim() === part)?.font, lh = (run?.lineHeight ?? n?.font?.lineHeight);
          return { family: run?.family ?? n?.font?.family, weight: run?.weight ?? n?.font?.weight, ...(lh && typeof lh === "object" && "value" in lh ? { line: lh.value } : {}) };
        };
        const of = (what: string, part?: string): Face => fontOf(rows.find(([w]) => w === what)?.[2] ?? "", part);
        return { of, fonts: [of("a block of code"), of("code in a line", "make"), of("a key", "Esc"), of("a sample", "done"), of("a text area"), of("a placeholder"), of("weight 500"), of("weight 600"), of("bold and slanted"), of("slanted"), of("a font the browser lacks, then the generic one")], said: r.stats.approximated["generic-font"], notes: r.notes.join(" | ") };
      };
      /** The rule where the browser draws the generic family in a font that Figma has (anything but a Mac's Courier): that font
       *  is written, nothing is counted, nothing is said of it, and no text gets a line height the page did not set — the words
       *  in a paragraph keep the page's own 24px, the blocks and the fields (line-height: normal) have none. A page that names
       *  Courier is told so only where the browser has that font and draws it. */
      const asDrawn = (how: string, got: ReturnType<typeof read>): void => {
        const families = [...new Set(got.fonts.map((f) => f.family))], named = [got.of("a page that names Courier"), got.of("a placeholder that names Courier")].filter((f) => f.family === "Courier").length;
        check(`${how}, that font is written (${families.join(", ")})`, families.length === 1 && families[0] !== undefined && !/^((ui-)?monospace|courier( new)?)$/i.test(families[0]));
        check(`…nothing is counted, and nothing is said of the generic family (${got.said?.count}; ${got.notes.slice(0, 120)})`, got.said === undefined && !/generic font family/.test(got.notes));
        check(`…and no text has a line height the page did not set: the page's own in a paragraph, none in a block or a field (${got.fonts.map((f) => f.line ?? "-").join(", ")})`, got.fonts.every((f, i) => (i >= 1 && i <= 3 ? f.line === 24 : f.line === undefined)));
        check(`…and a page is told that it names Courier only where the browser draws it in Courier (${named}; ${got.notes.slice(0, 60)})`, named ? new RegExp(`(^| \\| )${named} text\\(s\\) are in Courier, a font the page names itself`).test(got.notes) : !/names itself/.test(got.notes));
      };
      const { of, fonts, said, notes } = read(await capture(rows.map(([, h]) => h), OWN));
      check(`no text asks the file for a font called monospace, or for the Courier a Mac draws it with (${fonts.map((f) => f.family).join(", ")})`, fonts.every((f) => f.family !== undefined && !/^(monospace|ui-monospace|courier)$/i.test(f.family)));
      check(`a font the page names and the browser has is written as it is, with nothing said of it (${JSON.stringify(of("a page that names a font and the generic one"))})`, of("a page that names a font and the generic one").family !== "Courier New" && !(said?.samples ?? []).some((p) => p.includes("#c12")));
      // what the browser draws these with, and how wide and how high
      const probe = await context.newPage();
      const drawn = await (async () => { try { await probe.setContent(html(rows.map(([, h]) => h), "")); return await probe.evaluate<{ line: number; mono: number; courier: number; standIn: number; bold: number; standInBold: number }>(`(() => { const pen = document.createElement("canvas").getContext("2d"), wide = (f) => { pen.font = f; return pen.measureText("let a = 1; if (a) go(); WWWW iiii").width; };
        return { line: document.querySelector("#c0 pre").getBoundingClientRect().height / 3, mono: wide("16px monospace"), courier: wide("16px Courier"), standIn: wide("16px 'Courier New'"), bold: wide("bold 16px Courier"), standInBold: wide("bold 16px 'Courier New'") }; })()`); } finally { await probe.close(); } })();
      if (process.platform === "darwin") {
        // the generic monospace family is Courier there, which Figma does not offer
        check(`code, a key, a sample, a text area and its placeholder are written in Courier New (${fonts.map((f) => f.family).join(", ")})`, fonts.every((f) => f.family === "Courier New"));
        check(`…in the styles it has: regular up to 500, bold from 600, slanted as Italic (${fonts.slice(6, 10).map((f) => f.weight).join(", ")})`, same(fonts.slice(6, 10).map((f) => f.weight), ["Regular", "Bold", "Bold Italic", "Italic"]));
        check(`…each counted as approximated, and the report says which font stands for which, and which named font was not drawn (${said?.count}; ${notes.slice(0, 200)})`, said?.count === 11 && /11 text\(s\) ask for a generic font family only and are drawn in Courier, which Figma does not offer: written in Courier New/.test(notes) && /"No Such Mono Face"/.test(notes) && /Courier New is the font to enable/.test(notes));
        check(`its lines are as high as the browser drew them, where the page leaves that to the font: the stand-in's own are higher (${JSON.stringify([of("a block of code").line, drawn.line, of("a text area").line])})`, Math.abs((of("a block of code").line ?? 0) - drawn.line) < 0.01 && (of("a text area").line ?? 0) > 0 && (of("code in a line", "make").line ?? 0) > 0);
        check(`…and its letters as wide, regular and bold, so its lines break where they did (${JSON.stringify(drawn)})`, drawn.mono === drawn.courier && Math.abs(drawn.courier - drawn.standIn) < 0.01 && Math.abs(drawn.bold - drawn.standInBold) < 0.01);
        check(`a page that names Courier itself keeps it, uncounted, and is told up front that Figma will refuse it and what to do (${JSON.stringify([of("a page that names Courier"), of("a placeholder that names Courier")])})`, of("a page that names Courier").family === "Courier" && of("a placeholder that names Courier").family === "Courier" && of("a page that names Courier").line === undefined
          && /2 text\(s\) are in Courier, a font the page names itself: written in Courier, never in another\. Figma does not offer Courier.*name a font Figma has in the page's CSS \(Courier New has the same letter widths\)/.test(notes));
        // …and the other rule on this host too: the same pages with the generic family set to a font that Figma has, as
        // another platform draws it (each page of the capture is told so before it loads)
        const other = "Menlo";
        const withFixed = <T extends object>(t: T, name: string, made: (was: (...a: unknown[]) => Promise<unknown>) => (...a: unknown[]) => Promise<unknown>): T => new Proxy(t, { get: (o, k) => { const v: unknown = Reflect.get(o, k); return typeof v !== "function" ? v : k === name ? made((...a) => Reflect.apply(v, o, a) as Promise<unknown>) : (...a: unknown[]): unknown => Reflect.apply(v, o, a); } });
        const elsewhere = withFixed(browser, "newContext", (was) => async (...a) => {
          const c = await was(...a) as BrowserContext;
          return withFixed(c, "newPage", (make) => async (...b) => { const p = await make(...b) as Page, s = await c.newCDPSession(p); await s.send("Page.setFontFamilies", { fontFamilies: { fixed: other } }); return p; });
        });
        asDrawn(`where the browser draws the generic family in another font (${other}, set here as another platform has it)`, read(await capture(rows.map(([, h]) => h), OWN, null, elsewhere)));
      } else {
        asDrawn("where the browser draws the generic family in another font", { of, fonts, said, notes });
      }
      // a page whose fonts are all named: the same spec as ever, with no line height the page does not set
      const plain = await capture([`<pre style="${N};font-family:Arial">let a = 1;\nif (a) go();</pre>`, `<p style="margin:0;line-height:normal">Run <code style="font-family:Arial;font-style:italic">make</code> first</p>`, '<textarea style="font-family:Arial">Typed</textarea>']);
      check(`a page that names its fonts is written as it was: no line height of the capture's, nothing counted, nothing said (${JSON.stringify(plain.stats.fonts)})`, plain.stats.approximated["generic-font"] === undefined && plain.notes.length === 0 && all(plain.spec).filter((n) => n.text !== undefined).every((n) => n.font?.lineHeight === undefined && (n.runs ?? []).every((x) => x.font?.lineHeight === undefined)));
    }

    console.log("an element's font is read from its own characters, never from the code under it (#543):");
    {
      const rows = ["<ul style='margin:0'><li><code>only code</code></li><li>plain words</li></ul>", "<ul style='margin:0'><li><p style='margin:0;font-family:monospace'>a block</p></li></ul>", "<p style='margin:0'><code>foo</code> <code>bar</code></p>", "<kbd>K</kbd> <samp>sample</samp>", "<ul style='margin:0;font-family:monospace'><li>code item</li></ul>"];
      const r = await capture(rows), nodes = all(r.spec), notes = r.notes.join(" | ");
      const family = (text: string): string | undefined => nodes.find((n) => n.text === text)?.font?.family, markers = nodes.filter((n) => n.text === "\u2022").map((n) => n.font?.family), plain = family("plain words");
      check(`the marker of an item that holds only code is in the item's font, as the marker of a plain item is: not in the code's (${markers.join(", ")}; code: ${family("only code")})`, markers.length === 4 && plain !== undefined && markers[0] === plain && markers[1] === plain && family("only code") !== plain);
      check(`…and so is the marker of an item that holds a block in another font (${markers[2]}; block: ${family("a block")})`, markers[2] === plain && family("a block") !== plain);
      check(`an item in the code font itself has its marker in the font its words are written in (${markers[3]})`, markers[3] !== undefined && markers[3] === family("code item"));
      check(`a page of code that names no font is not told that it names one (${notes.slice(0, 160)})`, !/names itself/.test(notes));
      // the elements under which words ask for another family, and those of them whose words ask for the element's own
      const probe = await context.newPage();
      const alike = await (async () => { try { await probe.setContent(`<p id="a"><code>x</code> <code>y</code></p><p id="b">Run <code>x</code></p><p id="c"><span style="color:red">x</span> <b>y</b></p><div id="d"><p>one</p><pre>two</pre></div>`); return [...await askingAlike(probe, ["#a", "#b", "#c", "#d", "#none", "::"])]; } finally { await probe.close(); } })();
      check(`an element is read by the words that ask for its family where others under it ask for another; one all in its family is read whole (${JSON.stringify(alike)})`, same(alike, [["#a", []], ["#b", ["#b"]], ["#d", ["#d > p:nth-child(1)"]]]));
      const named = await capture(["<p style='margin:0'><span style='font-family:Courier'>named</span> <span style='font-family:Courier'>twice</span></p>", "<ul style='margin:0'><li style='font-family:Courier'><code>x</code></li></ul>", "<p style='margin:0;font-family:Courier'><code>a</code> <code>b</code></p>"]), told = named.notes.join(" | ");
      if (process.platform === "darwin") {
        check(`the file is asked for no Courier, and each text of code is in Courier New (${JSON.stringify(r.stats.fonts)})`, r.stats.fonts.every((f) => f.family !== "Courier") && ["only code", "a block", "foo bar", "K sample", "code item"].every((t) => family(t) === "Courier New") && r.stats.approximated["generic-font"]?.count === 6);
        // (the words of the first, the marker of the second; the third names Courier for a paragraph none of whose words are in it)
        check(`a page that names Courier is still told so, for the texts written in it and no other (${told.slice(0, 400)})`, /\| 2 text\(s\) are in Courier, a font the page names itself/.test(" | " + told) && named.stats.fonts.some((f) => f.family === "Courier") && all(named.spec).find((n) => n.text === "a b")?.font?.family === "Courier New");
      } else {
        check(`where the browser draws the generic family in a font of its own, nothing is said (${notes}; ${told})`, !/generic font family|names itself/.test(notes + told));
      }
    }

    console.log("a control has the border the browser draws:");
    {
      const plain = [...["text", "password", "number", "search", "email", "url", "tel"].map((t) => `<input type="${t}">`), "<textarea></textarea>", "<select><option>A</select>", '<select size="3"><option>A</select>'];
      const odd = ['<input style="background:#eef">', '<input style="border-radius:6px">', '<input style="appearance:none">', '<button style="background:#2563eb">Go</button>', '<input style="border:3px groove #f00">'], under = '<input style="border-width:0 0 2px">';
      const own = ['<input style="border:2px solid #767676">', '<input style="border:0">', '<textarea style="border:1px solid #f00;border-radius:4px"></textarea>', '<div style="border:2px inset #767676;height:20px;width:20px"></div>', '<div style="border:2px dashed #767676;height:20px;width:20px"></div>', '<div style="border:2px solid;border-color:#f00 #00f;height:20px;width:20px"></div>'];
      const rows = [...plain, ...odd, ...own, under], r = await capture(rows), page = await shoot(html(rows, ""));
      const look = (i: number): { weight?: unknown; color?: unknown; radius?: unknown } => { const n = all(r.spec).filter((x) => /^(input|textarea|select|button|div)$/.test(x.name ?? "") && x.strokes)[i]; return { weight: n?.strokes?.weight, color: n?.strokes?.colors?.[0], radius: n?.radius }; };
      const px = (x: number, y: number): number[] => [...page.data.slice((y * page.w + x) * 4, (y * page.w + x) * 4 + 3)];
      plain.forEach((h, i) => {
        // the page's own pixels: the border's colour on its first one, the fill on the next
        const mid = i * 80 + 20 + 9, one = px(20, mid), two = px(21, mid);
        check(`${h}: 1 px and round corners, as drawn (${JSON.stringify([look(i), one, two])})`, look(i).weight === 1 && look(i).color === "#" + one.map((v) => v.toString(16).padStart(2, "0")).join("") && typeof look(i).radius === "number" && Math.min(...two) > 240);
      });
      const at = plain.length;
      for (const [k, h] of odd.entries()) check(`${h}: its width and corners as its style says, in the mean of its shades (${JSON.stringify(look(at + k))})`, look(at + k).weight === (k === 4 ? 3 : 2) && look(at + k).radius === (k === 1 ? 6 : undefined) && (k < 3 ? /^#7[4-8]7[4-8]7[4-8]$/ : k === 3 ? /^#7e7e7e$/ : /^#[a-f][0-9a-f]([0-5][0-9a-f]){2}$/).test(String(look(at + k).color)));
      check(`…a border of the page's own is as before (${JSON.stringify([look(at + 5), look(at + 6), look(at + 7)])})`, same([look(at + 5), look(at + 6), look(at + 7)], [{ weight: 2, color: "#767676" }, { weight: 1, color: "#ff0000", radius: 4 }, { weight: 2, color: "#767676" }]));
      const at60 = Array.from({ length: 30 }, (_, k) => px(60, (rows.length - 1) * 80 + 20 + k)), field = all(r.spec).filter((n) => n.name === "input").at(-1), shade = at60.find((p) => p.some((v) => v < 250)) ?? [];
      check(`a line under a field has the shade it is drawn in (${JSON.stringify([field?.strokes, shade])})`, field?.strokes?.weights?.bottom === 2 && field.strokes.colors?.[0] === "#" + shade.map((v) => v.toString(16).padStart(2, "0")).join(""));
      check(`a border no single stroke can show is in the report, on any element; a control's own even one is not (${JSON.stringify([r.stats.approximated["border-style"]?.count, r.stats.approximated["border-colors"]?.count])})`, r.stats.approximated["border-style"]?.count === odd.length + 3 && r.stats.approximated["border-colors"]?.count === 1);
      const dark = await capture(['<input style="color-scheme:dark">', "<input disabled>", '<input style="zoom:2">']), seen = all(dark.spec).filter((n) => n.name === "input").map((n) => [n.strokes?.weight, n.strokes?.colors?.[0]]);
      check(`a dark, a disabled and a zoomed field too (${JSON.stringify(seen)})`, seen[0]?.[0] === 1 && seen[1]?.[0] === 1 && seen[1]?.[1] !== "#767676" && seen[2]?.[0] === 2);
    }

    console.log("what the browser draws for a control beside its words:");
    {
      const r = await capture(["<textarea></textarea>", '<textarea style="resize:none"></textarea>', "<meter value='.6'></meter>", "<progress value='.4'>40 percent</progress>", "<fieldset><legend>Title</legend>Body</fieldset>", "<fieldset>Body</fieldset>", '<textarea style="text-indent:20px">Two\nlines</textarea>']);
      const areas = all(r.spec).filter((n) => n.name === "textarea"), handle = areas[0]?.children?.find((n) => n.name === "resize handle");
      check(`a textarea has its resize handle in its lower right corner, one that cannot be resized has none (${JSON.stringify([handle?.x, handle?.y, areas[0]?.box])})`, handle !== undefined && (handle.x ?? 0) > (areas[0]?.box?.w ?? 0) - 16 && (handle.y ?? 0) > (areas[0]?.box?.h ?? 0) - 16 && !areas[1]?.children?.length);
      const sized = await capture(['<textarea style="height:4px;width:80px;padding:0;min-height:0"></textarea>', '<div style="position:absolute;width:3000px"><textarea style="width:1500px;height:40px"></textarea></div>', '<textarea style="width:200px;height:60px"></textarea>', '<textarea dir="rtl" style="width:220px;height:60px"></textarea>']);
      const at = all(sized.spec).filter((n) => n.name === "textarea").map((n) => { const h = n.children?.find((c) => c.name === "resize handle"); return h ? [Math.round((n.box?.w ?? 0) - (h.x ?? 0)), Math.round((n.box?.h ?? 0) - (h.y ?? 0)), h.x] : null; });
      check(`…in each at its own corner, whatever the size of the one before it (${JSON.stringify(at)})`, at.slice(1, 3).every((v) => v !== null && (v?.[0] ?? 99) <= 12 && (v?.[1] ?? 99) <= 12) && same(at[1]?.slice(0, 2), at[2]?.slice(0, 2)) && (at[3]?.[2] ?? 99) < 12);
      const bars = ["meter", "progress"].map((t) => all(r.spec).find((n) => n.name === t));
      check("a meter and a progress bar are pictures, without the text meant for a browser that has none", bars.every((n) => n?.fills?.some((f) => f.type === "image") && !n.children) && !textsOf(r).some((t) => /percent/.test(t)));
      check(`a fieldset whose border makes room for its legend, and a textarea's indented first line, are in the report (${JSON.stringify(Object.keys(r.stats.approximated))})`, r.stats.approximated["fieldset-legend"]?.count === 1 && r.stats.approximated["text-indent"]?.count === 1);
    }

    console.log("a text CSS masks is its dots, and its characters reach nothing:");
    {
      const m = "-webkit-text-security:disc", dot = (n: number): string => "\u2022".repeat(n);
      const rows: Array<[string, string, string[]]> = [
        ["a paragraph, its space a dot too", `<p style="${m}">4417 5678</p>`, [dot(9)]], ["a part of a text", `<p>Card <span style="${m}">4417</span> ends</p>`, [`Card ${dot(4)} ends`]],
        ["in several styles", `<div style="${m}">44<b>17</b><i>56</i></div>`, [dot(6)]], ["between boxes", `<div style="${m}">4417<div>5678</div>90</div>`, [dot(4), dot(4), dot(2)]],
        ["as circles, as squares", `<p style="-webkit-text-security:circle">4417</p><p style="-webkit-text-security:square">4417</p>`, ["\u25e6".repeat(4), "\u25a0".repeat(4)]],
        ["on a button and in a list", `<button style="${m}">4417</button><ul style="${m}"><li>4417</ul>`, [dot(4), "\u2022", dot(4)]], ["a part that shows inside one that does not", `<div style="${m}">44<span style="-webkit-text-security:none">Shown</span></div>`, [`${dot(2)}Shown`]],
        ["one sign a letter, whatever its code points", `<p style="${m}">e\u0301\ud83d\udc69\u200d\ud83d\udcbb1</p>`, [dot(3)]], ["preformatted: its line break is a dot", `<pre style="${m}">44\n 17</pre>`, [dot(6)]],
        ["in an open shadow root", `<x-card></x-card>`, [dot(4)]], ["in capitals, as many as show", `<p style="${m};text-transform:uppercase">stra\u00dfe</p>`, [dot(7)]],
        ["in a component", `<div data-component="Secret" data-props='{"value":"4417 5678","hint":"ends 4417 5678"}'><p style="${m}">4417 5678</p></div>`, []],
        ["text no CSS masks, as it is", "<p>9021 stays <b>as it</b> is</p>", ["9021 stays as it is"]],
      ];
      // what the page's own scripts see of it: nothing
      const script = `<script>class C extends HTMLElement { connectedCallback() { this.attachShadow({ mode: "open" }).innerHTML = "<p style='${m}'>4417</p>"; } } customElements.define("x-card", C);
        window.seen = []; new MutationObserver((l) => { for (const r of l) if (r.type === "characterData") window.seen.push(r.target.nodeValue); if (window.seen.some((v) => /\\u2022/.test(v))) document.title = "changed"; }).observe(document, { subtree: true, characterData: true });</script>`;
      const map = mapEntriesByCode({ components: { s: { figma: { name: "Secret", key: "c3".repeat(20) }, code: { module: "@/ui/secret", export: "Secret" }, props: {} } } });
      const r = await capture([...rows.map(([, h]) => h), script], "p, pre, ul { margin: 0; }", map), got = textsOf(r);
      let from = 0;
      for (const [what, , want] of rows) { check(`${what} (${JSON.stringify(got.slice(from, from + want.length))})`, same(got.slice(from, from + want.length), want)); from += want.length; }
      check(`…and no other text (${got.length})`, from === got.length);
      const said = JSON.stringify([r.spec, r.stats, r.notes, r.instances, r.candidates, r.skipped, r.doc]);
      check(`its characters are in nothing the capture gives (${["4417", "5678"].filter((s) => said.includes(s)).join()})`, !said.includes("4417") && !said.includes("5678"));
    }
  } finally {
    await context.close();
    await server.stop(true);
  }
}

const res = resolvePlaywright(ROOT);
const launched = res.ok ? await launch(res, ROOT) : { error: res.reason, hint: "" };
if ("error" in launched) {
  if (process.env.CI === "true") check(`chromium is usable (CI must run this): ${launched.error}`, false);
  else console.log(`SKIPPED (no playwright: ${launched.error.slice(0, 200)})`);
} else {
  try { await cases(launched.browser); } finally { await launched.browser.close(); }
}
report();

// What a page capture keeps, and where it puts it (#287): small pages captured by the real thing (capture-page.ts
// captureWidth, in chromium), each a case where content was captured twice, misplaced, or lost with nothing said.
// The converter's own rules are in test/capture-page.test.ts.
// Locally this prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-content.test.ts
import path from "node:path";
import type { Browser } from "playwright";
import { check, report } from "./assert.ts";
import { decodePng, encodePng } from "../bridge/src/png.ts";
import type { TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { ImageBudget, captureWidth, summaryLine, type WidthResult } from "../design-to-code/capture-page.ts";
import { drawnControls, showAlone } from "../design-to-code/probe-capture.ts";
import { INIT_SCRIPT, launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";

const ROOT = path.join(import.meta.dirname, "..");
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number | undefined, b: number, tol = 2): boolean => a !== undefined && Math.abs(a - b) <= tol;
const css = "* { box-sizing: border-box; } body { margin: 0; font: 16px/24px Arial, Helvetica, sans-serif; color: #18181b; }";

/** A node of a spec, with the page position it lands at (auto-layout children: null). */
interface Placed { n: TreeNodeSpec; x: number | null; y: number | null; up: Placed | null }
function placed(n: TreeNodeSpec, up: Placed | null = null): Placed[] {
  const at = (v: number | undefined, base: number | null | undefined): number | null => (up === null ? 0 : v === undefined || base === null || base === undefined ? null : base + v);
  const me: Placed = { n, x: at(n.x, up?.x), y: at(n.y, up?.y), up };
  return [me, ...(n.children ?? []).flatMap((c) => placed(c, me))];
}

async function cases(browser: Browser): Promise<void> {
  let served = "";
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(served, { headers: { "content-type": "text/html; charset=utf-8" } }) });
  const capture = async (body: string, style = ""): Promise<WidthResult> => {
    served = `<!doctype html><html><head><style>${css}${style}</style></head><body>${body}</body></html>`;
    return await captureWidth(browser, 800, { url: `http://127.0.0.1:${server.port}/`, name: "t", root: null, height: 600, ready: null, timeout: 30_000, outRel: "out", budget: new ImageBudget(), map: null });
  };
  const all = (r: WidthResult): Placed[] => placed(r.spec);
  const texts = (r: WidthResult): string[] => all(r).flatMap((p) => (p.n.text !== undefined ? [p.n.text] : []));
  /** It lies in the i-th of sections 1000 px apart. */
  const within = (p: Placed, i: number): boolean => { let q: Placed | null = p; while (q && q.y === null) q = q.up; return q !== null && q.y !== null && q.y >= i * 1000 - 20 && q.y < i * 1000 + 900; };
  const text = (r: WidthResult, t: string): Placed | undefined => all(r).find((p) => p.n.text === t);
  const node = (r: WidthResult, name: string): Placed | undefined => all(r).find((p) => p.n.name === name);
  const pixels = (r: WidthResult, p: Placed | undefined): { w: number; h: number; at(x: number, y: number): number[] } | null => {
    const f = p?.n.fills?.find((x) => x.type === "image");
    const k = f && f.type === "image" ? r.images.find((i) => f.file?.includes(i.sha)) : undefined;
    if (!k) return null;
    const d = decodePng(k.bytes);
    return { w: d.w, h: d.h, at: (x, y) => [...d.data.slice((y * d.w + x) * 4, (y * d.w + x) * 4 + 4)] };
  };
  try {
    console.log("a picture is its element alone:");
    {
      const art = (id: string): string => `<svg id="${id}" width="300" height="100"><rect x="0" y="0" width="300" height="100" fill="#4f46e5"/></svg>`;
      const r = await capture(
        `<div class="hero">${art("a")}<p class="over">Caption text</p></div><div class="hero">${art("b")}</div>` +
        `<div class="tint"><svg id="dot" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="10" fill="#ff0000"/></svg></div>` +
        `<svg width="0" height="0" style="position:absolute"><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10" fill="#00ff00"/></symbol><mask id="m"><rect width="20" height="40" fill="white"/></mask></svg>` +
        `<svg id="use" width="20" height="20"><use href="#s"/></svg><svg id="masked" width="40" height="40"><rect width="40" height="40" fill="#0000ff" mask="url(#m)"/></svg>` +
        `<svg id="faded" width="20" height="20" style="opacity:.5"><rect width="20" height="20" fill="#ff0000"/></svg>`,
        ".hero { position: relative; height: 100px; } svg { display: block; } .over { position: absolute; left: 10px; top: 30px; margin: 0; color: #fff; visibility: visible; } .tint { background: #ffff00; height: 40px; }");
      const file = (id: string): unknown => { const f = node(r, `svg#${id}`)?.n.fills?.[0]; return f && f.type === "image" ? f.file : null; };
      check("text over an inline svg is a TEXT and is not in the svg's picture too (the same picture as the svg with nothing over it)", texts(r).filter((t) => t === "Caption text").length === 1 && file("a") !== null && file("a") === file("b"));
      const dot = pixels(r, node(r, "svg#dot"));
      check(`…nor is what lies behind it: around the shape the picture is transparent (${JSON.stringify(dot?.at(1, 1))})`, dot !== null && dot.at(1, 1)[3] === 0 && same(dot.at(20, 20), [255, 0, 0, 255]));
      const use = pixels(r, node(r, "svg#use")), masked = pixels(r, node(r, "svg#masked")), faded = pixels(r, node(r, "svg#faded"));
      check(`…while a symbol or a mask another svg defines still draws (${JSON.stringify([use?.at(10, 10), masked?.at(5, 5), masked?.at(30, 5)])})`, same(use?.at(10, 10), [0, 255, 0, 255]) && same(masked?.at(5, 5), [0, 0, 255, 255]) && masked?.at(30, 5)[3] === 0);
      check(`…and its own opacity is on the layer only, not in the picture as well (${JSON.stringify(faded?.at(5, 5))})`, node(r, "svg#faded")?.n.opacity === 0.5 && same(faded?.at(5, 5), [255, 0, 0, 255]));
    }

    {
      const blue = `<svg width="40" height="40"><rect width="40" height="40" fill="#0000ff"/></svg>`;
      const r = await capture(`<div class="w">${blue.replace("<svg", '<svg id="plain" data-dt-alone="app"')}<b style="visibility:visible!important">Badge</b></div><div class="w">${blue.replace("<svg", '<svg id="over"')}<svg class="top" style="opacity:1!important" width="9" height="9"><rect width="9" height="9" fill="#ff0000"/></svg></div>`,
        ".w { position: relative; height: 40px; } svg { display: block; } b, .top { position: absolute; left: 0; top: 0; background: #f00; }");
      check("…an overlay whose own style says visible (or opaque) !important is not in it either", ["plain", "over"].every((id) => same(pixels(r, node(r, "svg#" + id))?.at(2, 2), [0, 0, 255, 255])) && texts(r).includes("Badge"));
      const g = await capture(`<div id="g">Text</div>`, `#g { width: 40px; height: 40px; color: #ff0000; background: linear-gradient(currentColor, currentColor), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'/%3E"); }`);
      check(`…a gradient of the text's colour stays in a background's picture, whose text is hidden (${JSON.stringify(pixels(g, node(g, "div#g"))?.at(30, 35))})`, same(pixels(g, node(g, "div#g"))?.at(30, 35), [255, 0, 0, 255]) && g.stats.dropped.gradient === undefined);
      const c = await capture(`<div id="c">Text</div>`, `#c { width: 40px; height: 40px; color: #ff0000; background: linear-gradient(transparent, transparent), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='currentColor'/%3E%3C/svg%3E"); }`);
      check(`…and an svg background keeps its own currentColor (${JSON.stringify(pixels(c, node(c, "div#c"))?.at(30, 35))})`, same(pixels(c, node(c, "div#c"))?.at(30, 35), [0, 0, 0, 255]));
      const pg = await browser.newPage();
      try {
        await pg.addInitScript({ content: INIT_SCRIPT });
        await pg.setContent(`<svg id="s" data-dt-alone="app" style="opacity:.5"></svg><b style="visibility:visible!important">B</b><i>I</i>`);
        await pg.evaluate(INIT_SCRIPT);
        const at = String(await pg.evaluate("window.__dt.paths()(document.getElementById('s'))"));
        const state = "document.body.innerHTML + '|' + document.adoptedStyleSheets.length";
        const before = await pg.evaluate(state);
        await pg.evaluate(showAlone, { path: at, alone: true });
        const during = await pg.evaluate(state);
        await pg.evaluate(showAlone, { path: at, alone: false });
        check("…and after it the page is as it was: styles, attributes, sheets", during !== before && (await pg.evaluate(state)) === before);
      } finally { await pg.close(); }
    }

    console.log("buttons the browser draws itself:");
    {
      const wrap = (id: string, attrs = "", tag = "button"): string => `<div class="r">${tag === "button" ? `<button id="${id}" ${attrs}><i></i></button>` : `<input type="${tag}" id="${id}" value="Go" ${attrs}>`}</div>`;
      const rules = ".r { height: 60px; } button, input { width: 80px; height: 40px; vertical-align: top; } i { display: block; width: 8px; height: 8px; background: #00f; }";
      /** What the page shows of a button: the colours down from the middle of its top edge, and its corner's. */
      const drawnOn = async (body: string, style: string, ids: string[], scale = 4): Promise<Map<string, { edge: string; weight: number; round: boolean }>> => {
        const pg = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: scale });
        try {
          await pg.setContent(`<!doctype html><style>${css}${style}</style>${body}`);
          const out = new Map<string, { edge: string; weight: number; round: boolean }>();
          for (const id of ids) {
            const d = decodePng(await pg.locator("#" + id).screenshot());
            const at = (x: number, y: number): string => "#" + [...d.data.slice((y * d.w + x) * 4, (y * d.w + x) * 4 + 3)].map((v) => v.toString(16).padStart(2, "0")).join("");
            const x = d.w >> 1, deep = 10 * scale, fill = at(x, deep);
            let y = 0;
            while (y < deep && at(x, y) !== fill) y++;
            out.set(id, { edge: at(x, 0), weight: y / scale, round: at(0, 0) !== at(x, 0) });
          }
          return out;
        } finally { await pg.close(); }
      };
      const look = (r: WidthResult, id: string): unknown => { const n = all(r).find((p) => p.n.name?.endsWith("#" + id))?.n; return n ? { strokes: n.strokes, radius: n.radius } : null; };
      const plain = ["plain", "color", "padded", "submit", "reset", "input"];
      const body = wrap("plain") + wrap("color", 'style="color:#f00;font-weight:700"') + wrap("padded", 'style="padding:12px;margin:4px;box-shadow:none"') + wrap("submit", "", "submit") + wrap("reset", "", "reset") + wrap("input", "", "button") + wrap("flex", 'style="display:flex;align-items:flex-start;justify-content:flex-start"');
      const r = await capture(body, rules), shown = await drawnOn(body, rules, plain);
      for (const id of plain) {
        const p = shown.get(id), n = all(r).find((q) => q.n.name?.endsWith("#" + id))?.n;
        check(`#${id}: the border and corners the browser draws, not the computed ones (page ${JSON.stringify(p)}, spec ${JSON.stringify(look(r, id))})`,
          p !== undefined && n !== undefined && (p.weight === 0 ? n.strokes === undefined : same(n.strokes?.colors, [p.edge]) && n.strokes?.weight === p.weight && n.strokes.align === "inside") && (n.radius !== undefined) === p.round);
        check("…its place, size and fill as before", near(n?.box?.w, 80, 0) && near(n?.box?.h, 40, 0) && n?.fills?.length === 1);
      }
      const flex = node(r, "button#flex")?.n;
      const inset = typeof flex?.strokes?.weight === "number" && flex.strokesInLayout ? flex.strokes.weight : 0;
      check(`a flex one keeps its content where the page has it: its border and padding together are the page's 2 + 1 and 2 + 6 px (${JSON.stringify([flex?.strokes?.weight, flex?.layout?.padding])})`,
        same(flex?.layout?.padding?.map((v) => v + inset), [3, 8, 3, 8]));

      // the opposite: one word from the page about the border, the background or the corners, and the browser draws the CSS
      const black = { colors: ["#000000"], align: "inside", weight: 2 };
      // (what a border the browser shades looks like in one colour: the mean of its light and its dark sides)
      const shaded = { ...black, colors: ["#7e7e7e"] };
      const cases: Array<[string, string, unknown, number | undefined]> = [
        ["solid", "border: 2px solid #000", black, undefined],
        ["outset", "border: 2px outset #000", shaded, undefined],
        ["colour", "border-color: #000", shaded, undefined],
        ["ending", "border-bottom-width: 2px", shaded, undefined],
        ["red", "border: 3px solid #f00", { colors: ["#ff0000"], align: "inside", weight: 3 }, undefined],
        ["left", "border: 0; border-left: 4px solid #0f0", { colors: ["#00ff00"], align: "inside", weights: { top: 0, right: 0, bottom: 0, left: 4 } }, undefined],
        ["none", "border: none", undefined, undefined],
        ["zero", "border-width: 0", undefined, undefined],
        ["round", "border-radius: 8px", shaded, 8],
        ["square", "border-radius: 0", shaded, undefined],
        ["off", "appearance: none", shaded, undefined],
        ["still", "border: 2px solid #000; transition: all 1s", black, undefined],
      ];
      const own = await capture(cases.map(([id]) => wrap(id)).join("") + wrap("inline", 'style="border:2px solid #000"'), rules + cases.map(([id, c]) => `#${id} { ${c}; }`).join(" "));
      for (const [id, c, strokes, radius] of cases) check(`${c}: as the page says (${JSON.stringify(look(own, id))})`, same(look(own, id), { strokes, radius }));
      check("an inline style too", same(look(own, "inline"), { strokes: black, radius: undefined }));
      const pictured = await capture(wrap("pic"), rules + "#pic { background-color: rgb(239, 239, 239); }");
      check(`a background of the page's, whatever its colour, takes the browser's drawing away (${JSON.stringify(look(pictured, "pic"))})`, same(look(pictured, "pic"), { strokes: shaded, radius: undefined }) && pictured.stats.approximated["border-style"]?.count === 1);

      const fields = '<input id="text" value="a"><select id="select"><option>a</option></select><textarea id="area">a</textarea><div id="box" style="border:2px outset #000;height:20px"></div>';
      const f = await capture(fields);
      const pg = await browser.newPage();
      try {
        await pg.setContent(`<style>${css}</style>${fields}`);
        const width = (id: string): Promise<number> => pg.evaluate(`parseFloat(getComputedStyle(document.getElementById("${id}")).borderTopWidth)`);
        const w = await width("box"), n = all(f).find((p) => p.n.name?.endsWith("#box"))?.n;
        check(`#box: an element that is no control has its computed border, as before (${JSON.stringify(look(f, "box"))})`, n?.strokes?.weight === w && n.radius === undefined);
        for (const id of ["text", "select", "area"]) check(`#${id}: a control of another kind has the border the browser draws, not the ${await width(id)} px its style says (${JSON.stringify(look(f, id))})`, same(look(f, id), { strokes: { colors: ["#767676"], align: "inside", weight: 1 }, radius: 2.5 }));
      } finally { await pg.close(); }

      // where the page's rules are: in cascade layers, in shadow roots, under a CSP that blocks a <style>'s text
      const drawnSame = (x: WidthResult, id: string): boolean => same(look(x, id), look(r, "plain"));
      const layered = await capture(wrap("theirs", 'class="b"') + wrap("free"), "@layer base, late; @layer base { .b { border: 2px solid #000; } }" + rules);
      check(`a rule in the page's own first cascade layer counts as the page's (${JSON.stringify(look(layered, "theirs"))})`, same(look(layered, "theirs"), { strokes: black, radius: undefined }) && drawnSame(layered, "free"));
      const shadow = await capture(`<div id="h1"></div><div id="h2"><button id="slotted"><i></i></button><button id="bare" slot="b"><i></i></button></div><script>
        document.getElementById("h1").attachShadow({ mode: "open" }).innerHTML = '<style>${rules} #in { border: 2px solid #000 }</style><button id="in"><i></i></button><button id="own"><i></i></button>';
        document.getElementById("h2").attachShadow({ mode: "open" }).innerHTML = '<style>::slotted(#slotted) { border: 2px solid #000 }</style><slot></slot><slot name="b"></slot>';</script>`, rules);
      check(`in a shadow root, and slotted into one (${JSON.stringify(["in", "own", "slotted", "bare"].map((id) => look(shadow, id)))})`,
        ["in", "slotted"].every((id) => same(look(shadow, id), { strokes: black, radius: undefined })) && ["own", "bare"].every((id) => drawnSame(shadow, id)));
      // positions in a shadow root, with a border the page sets at one: the check adds no element that would shift them
      const at = (n: string): string => `button:nth-child(${n}){border:2px solid #000}`;
      const roots: Array<[string, string, string]> = [
        ["first", `<button id="first"><i></i></button><button id="first-free"><i></i></button><style>${rules}button:first-child{border:2px solid #000}</style>`, ""],
        ["second", `<style>${rules}${at("2")}</style><button id="second"><i></i></button><button id="second-free"><i></i></button>`, ""],
        ["adopted", `<button id="adopted-free"><i></i></button><button id="adopted"><i></i></button>`, rules + at("2")],
        ["layer", `<style>@layer mine{#layer{border:2px solid #000}}${rules}</style><button id="layer"><i></i></button><button id="layer-free"><i></i></button>`, ""],
        ["imported", `<style>@import url("data:text/css,%23x{}");@layer mine{#imported{border:2px solid #000}}${rules}</style><button id="imported"><i></i></button><button id="imported-free"><i></i></button>`, ""],
      ];
      const placed = await capture(roots.map(([id]) => `<div id="host-${id}"></div>`).join("") + `<script>for (const [id, html, css] of ${JSON.stringify(roots).replaceAll("</", "<\\/")}) {
        const root = document.getElementById("host-" + id).attachShadow({ mode: "open" });
        root.innerHTML = html;
        if (css) { const s = new CSSStyleSheet(); s.replaceSync(css); root.adoptedStyleSheets = [s]; }
      }</script>`);
      for (const [id] of roots) check(`in a shadow root, ${id}: the page's border kept, the button beside it the browser's (${JSON.stringify([look(placed, id), look(placed, id + "-free")])})`,
        same(look(placed, id), { strokes: black, radius: undefined }) && drawnSame(placed, id + "-free"));
      const zooms = [0.5, 1.5, 2].map((z, i) => wrap(`zoom${i}`, `style="zoom:${z};background-repeat:repeat"`)).join(""), zoomIds = ["zoom0", "zoom1", "zoom2"];
      const zoomed = await capture(zooms, rules), zoomedOn = await drawnOn(zooms, rules, zoomIds, 1);
      check(`zoomed: as thick as the page draws it (${JSON.stringify(zoomIds.map((id) => [look(zoomed, id), zoomedOn.get(id)?.weight]))})`, zoomIds.every((id) => (node(zoomed, "button#" + id)?.n.strokes?.weight ?? 0) === zoomedOn.get(id)?.weight));
      const csp = await capture(`<meta http-equiv="Content-Security-Policy" content="style-src 'none'">${wrap("csp")}`);
      check(`under a CSP that allows no style (${JSON.stringify(look(csp, "csp"))})`, drawnSame(csp, "csp"));

      const live = await browser.newPage();
      try {
        await live.addInitScript({ content: INIT_SCRIPT });
        await live.setContent(`<style>button { transition: all 1s; } #b { border: 2px solid #000; }</style><button id="a">A</button><button id="b">B</button>`);
        await live.evaluate(INIT_SCRIPT);
        const paths = await live.evaluate<string[]>("[...document.querySelectorAll('button')].map(window.__dt.paths())");
        const state = "document.documentElement.outerHTML + '|' + JSON.stringify([...document.querySelectorAll('button')].map((b) => { const s = getComputedStyle(b); return [...s].map((p) => s.getPropertyValue(p)); })) + '|' + document.getAnimations().length";
        const before = await live.evaluate(state);
        const found = await live.evaluate(drawnControls, paths);
        check(`…and after it the page is as it was: no rule, attribute or running transition left (${JSON.stringify(found.map((x) => x.path))})`, same(found.map((x) => x.path), paths.slice(0, 1)) && (await live.evaluate(state)) === before);
      } finally { await live.close(); }
    }

    console.log("collapsed content:");
    {
      const r = await capture(
        `<div class="acc"><p>Folded answer</p></div><p>Next question</p>` +
        `<div class="menu"><div class="pop">Open menu</div></div>` +
        `<div style="height:0"><p>Overflows</p></div>` +
        `<div class="thin"><p>Zero width</p></div>`,
        ".acc, .menu { height: 0; overflow: hidden; } .pop { position: absolute; top: 200px; left: 20px; } .thin { width: 0; height: 24px; overflow: hidden; }");
      check(`height: 0 with overflow hidden: its content is not captured, and counted as skipped (${JSON.stringify([texts(r), r.skipped])})`, !texts(r).includes("Folded answer") && texts(r).includes("Next question") && (r.skipped.collapsed ?? 0) >= 1);
      check("…nor that of a zero-width one", !texts(r).includes("Zero width"));
      check("…but what its box does not clip still is: an absolute child placed by an ancestor outside it, and content of a zero-height box that does not clip", near(text(r, "Open menu")?.y ?? undefined, 200) && texts(r).includes("Overflows"));
    }

    {
      const r = await capture(`<div style="height:0;overflow:hidden"><div style="opacity:0"><p style="position:fixed;top:60px">Faded</p></div><p style="position:fixed;top:90px">Fixed</p></div>`);
      check(`…never one inside something at opacity 0 (${JSON.stringify(texts(r))})`, same(texts(r), ["Fixed"]));
    }

    {
      const r = await capture(`<div style="height:0;overflow:hidden"><div style="display:contents;opacity:0"><p style="position:fixed;top:60px">No box to fade</p></div><details><summary style="position:fixed;top:90px">Fixed summary</summary><p style="position:fixed;top:120px">Closed answer</p></details></div>`);
      check(`…but one inside a display: contents wrapper, or a closed <details>'s summary (${JSON.stringify(texts(r))})`, texts(r).includes("No box to fade") && texts(r).includes("Fixed summary") && !texts(r).includes("Closed answer"));
    }

    {
      const r = await capture(`<div style="height:0;overflow:hidden"><details style="content-visibility:hidden"><summary style="position:fixed;top:90px">Skipped summary</summary></details></div>`);
      check(`…nor the summary of one whose content is skipped whole (${JSON.stringify(texts(r))})`, texts(r).length === 0);
      const flat = await capture(`<div style="height:550px">Tall</div>`, "html { overflow: hidden; } body { height: 200px; overflow: visible; }");
      check(`a body that overflows without scrolling is not taken for a scroller (${JSON.stringify(flat.notes)})`, flat.notes.length === 0);
    }

    console.log("closed <details>:");
    {
      const r = await capture(`<details><summary>Shipping</summary><p>Hidden answer</p>loose text</details><details open><summary>Returns</summary><p>Shown answer</p></details><div style="content-visibility:hidden;height:20px"><p>Skipped block</p>bare</div>`);
      check(`a closed <details> shows its summary only, an open one all of it (${JSON.stringify(texts(r))})`, same(texts(r).filter((t) => /[a-z]/.test(t)), ["Shipping", "Returns", "Shown answer"]));
      check("…what it hides is counted as skipped", (r.skipped["closed or hidden content"] ?? 0) >= 2);
    }

    console.log("centred text:");
    {
      const r = await capture(
        `<button class="b">Save</button><button class="b bare">Bare</button>` +
        `<table><tr><td class="tall">Tall<br>cell<br>here</td><td class="mid">Middle</td><td class="top">Top</td><td class="pad">Low</td></tr></table>` +
        `<div class="grid">Seven</div><div class="flexrow"><button class="b bare">In row</button><i class="sq"></i></div><div class="inl">Left</div>`,
        "button { display: block; font: inherit; } .b { height: 60px; width: 200px; border: 0; background: #eee; padding: 0; } .bare { background: none; } table { border-collapse: collapse; } td { padding: 0; } .tall { width: 100px; } .mid { background: #ddd; width: 100px; } .top { vertical-align: top; } .pad { vertical-align: bottom; padding: 4px; background: #ccc; }" +
        ".grid { display: grid; place-items: center; width: 60px; height: 60px; background: #ddd; } .flexrow { display: flex; height: 60px; } .sq { width: 20px; background: #000; } .inl { display: flex; text-align: center; width: 200px; background: #eee; }");
      // where the text's line sits inside its frame
      const inFrame = (t: string): number | undefined => { const p = text(r, t); return p?.n.y; };
      check(`a button's text is where the page centres it, painted or not (${JSON.stringify([inFrame("Save"), text(r, "Bare")?.y])})`, near(inFrame("Save"), 18) && near(text(r, "Bare")?.y ?? undefined, 78));
      check(`…a table cell's too: middle, top and bottom (${JSON.stringify(["Middle", "Top", "Low"].map((t) => text(r, t)?.y))})`, near(text(r, "Middle")?.y ?? undefined, 144) && near(text(r, "Top")?.y ?? undefined, 120) && near(text(r, "Low")?.y ?? undefined, 164));
      const seven = text(r, "Seven");
      check(`…and a grid's place-items: center (${JSON.stringify([seven?.n.x, seven?.n.y])})`, near(seven?.n.y, 18) && (seven?.n.x ?? 0) > 5);
      check(`…in an auto-layout parent the button keeps its box, its text centred in it (${JSON.stringify(text(r, "In row")?.up?.n.box)})`, near(inFrame("In row"), 18) && text(r, "In row")?.up?.n.box?.h === 60);
      const left = text(r, "Left");
      check(`text-align does not move a flex container's text (${JSON.stringify(left?.n)})`, left?.n.autoResize === "width_and_height" && left.up?.n.layout?.justifyContent === undefined);
    }

    {
      const two = (style: string): string => `<div style="width:200px;height:100px;${style}">First<br>Second one</div>`;
      const r = await capture(two("display:grid;place-items:center") + two("display:flex;align-items:center;justify-content:center") + two("display:flex;justify-content:flex-end;text-align:center") + two(""));
      const got = all(r).filter((p) => p.n.text === "First\nSecond one").map((p) => ({ x: p.n.x, w: p.n.box?.w ?? 0, j: p.up?.n.layout?.justifyContent }));
      check(`several lines placed as one item keep their place across too, those of a plain block their width (${JSON.stringify(got)})`,
        got.length === 4 && got.slice(0, 3).every((g) => g.w < 100) && (got[0]?.x ?? 0) > 50 && got[1]?.j === "center" && got[2]?.j === "flex-end" && got[3]?.w === 200);
    }

    console.log("empty lines in a text:");
    {
      // 20px/24px, 4 characters wide: [what, the element, the text, its y in the element, its height]
      const M = "font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;width:4ch;margin:0;", BOX = `${M}width:100px;height:120px;padding:0;border:0;display:block;`;
      const p = (inner: string, style = ""): string => `<p style="${M}${style}">${inner}</p>`;
      const clamp = (n: number): string => `display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${n};overflow:hidden`;
      const rows: Array<[string, string, string, number, number]> = [
        ["one", p("WXYZ<br><br>EFGH"), "WXYZ\n\nEFGH", 0, 72],
        ["one in a painted box", p("WXYZ<br><br>EFGH", "background:#eee"), "WXYZ\n\nEFGH", 0, 72],
        ["two together", p("WXYZ<br><br><br>EFGH"), "WXYZ\n\n\nEFGH", 0, 96],
        ["two apart", p("WX<br><br>YZ<br><br>EF"), "WX\n\nYZ\n\nEF", 0, 120],
        ["between inline elements", p("WX<span><br></span><br><b>YZ</b>"), "WX\n\nYZ", 0, 72],
        ["preformatted", p("WX\n\nYZ", "white-space:pre"), "WX\n\nYZ", 0, 72],
        ["a line height smaller than the letters", p("WX<br><br>YZ", "line-height:10px"), "WX\n\nYZ", 0, 30],
        ["a line of a zero-width space", p("WX<br>&#8203;<br>YZ"), "WX\n\u200b\nYZ", 0, 72],
        ["a clamp that ends on one", p("WX<br><br>YZ<br><br>AB<br>CD", clamp(4)), "WX\n\nYZ\n\nAB\nCD", 0, 96],
        ["a clamp after one", p("WX<br><br>YZ<br>AB", clamp(3)), "WX\n\nYZ\nAB", 0, 72],
        ["centred by a button", `<button style="${BOX}">WX<br><br>YZ</button>`, "WX\n\nYZ", 24, 72],
        ["centred by a table cell", `<table style="border-collapse:collapse"><tr><td style="${M}width:100px;height:120px;padding:0">WX<br><br>YZ</td></tr></table>`, "WX\n\nYZ", 24, 72],
        ["before a block", `<section style="${M}">WX<br><br>YZ<div>Bl</div></section>`, "WX\n\nYZ", 0, 72],
        ["under an icon's line", `<section style="${M}width:200px"><svg width="20" height="24" style="vertical-align:top"></svg> AB<br>CD<br><br>EF</section>`, "CD\n\nEF", 24, 72],
        ["a line of a variation selector", p("WX<br>&#xFE0F;<br>YZ"), "WX\n\ufe0f\nYZ", 0, 72],
        ["spaces dropped, line breaks kept", p("WX\n  \nYZ", "white-space-collapse:preserve-breaks;text-wrap:nowrap"), "WX\n\nYZ", 0, 72],
        // a line with an inline element's own box on it, but no text, is one line, not two
        ["one with an icon font's glyph on it", p("WX<br><i class=\"glyph\"></i><br>YZ"), "WX\n\nYZ", 0, 72],
        ["one with a padded element on it", p("WX<br><span style=\"padding:0 6px\"></span><br>YZ"), "WX\n\nYZ", 0, 72],
        ["one with a padded element around its <br>, centred by a button", `<button style="${BOX}">WX<br><span style="padding:0 5px"><br></span>YZ</button>`, "WX\n\nYZ", 24, 72],
        ["one with a glyph on it, before a block", `<section style="${M}">WX<br><i class="glyph"></i><br>YZ<div>Bl</div></section>`, "WX\n\nYZ", 0, 72],
        ["one in columns: what is after it, in the next column", p("WX<br><br>YZ<br>AB", "columns:2;width:200px"), "YZ\nAB", 0, 48],
        ["one in columns, the second starting with it", p("WX<br><br><br>YZ", "columns:2;width:200px"), "YZ", 24, 24],
        ["a line of a blank that has a width", p("WX<br>&#x3164;<br>YZ"), "WX\n\u3164\nYZ", 0, 72],
        ["one below a glyph alone on a wrapped line", `<section style="${M}">WXYZ <i class="glyph"></i> EFGH<br><br>IJ<div>Bl</div></section>`, "WXYZ EFGH\n\nIJ", 0, 120],
        // a smaller text in a line is counted as a line of its own: the empty one is not added to that. Its line height, around
        // its lower middle, makes that line higher (4 px here), so the button starts its lines higher
        ["one after a line with smaller text", `<button style="${BOX}font:24px/36px Arial;width:300px">Price <span style="font-size:12px">/month</span><br><br>text</button>`, "Price /month\n\ntext", 3.5, 112],
        // a padded element's box is taller than its line, a drop cap than the letters after it
        ["one above two padded links", `<p style="font:16px/24px Arial;margin:0;width:300px">Ready?<br><br><a style="padding:12px 24px">Go</a> <a style="padding:12px 24px">More</a></p>`, "Ready?\n\nGo More", 0, 72],
        ["one after a drop cap", `<p class="cap" style="font:16px/24px Arial;margin:0;width:300px">Wxyz abc<br><br>YZ</p>`, "xyz abc\n\nYZ", 0, 72],
        ["one in vertical text: the box as it is", p("WX<br><br>YZ", "writing-mode:vertical-rl;width:auto;height:60px"), "WX\n\nYZ", 0, 60],
        // no more lines than there are: these were right before, and stay so
        ["none: a <br> alone", p("WXYZ<br>EFGH"), "WXYZ\nEFGH", 0, 48],
        ["none: a <br> at the end", p("WXYZ<br>"), "WXYZ", 0, 24],
        ["none: a <br> at the start", p("<br>WXYZ"), "WXYZ", 24, 24],
        ["none: a second <br> at display none", p("WX<br><br style='display:none'>YZ"), "WX\nYZ", 0, 48],
        ["none: a line of a no-break space", p("WX<br>&nbsp;<br>YZ"), "WX\n\u00a0\nYZ", 0, 72],
        ["none: a preformatted line of spaces", p("WX\n  \nYZ", "white-space:pre"), "WX\n\nYZ", 0, 72],
        ["none: one line centred by a button", `<button style="${BOX}">WXYZ</button>`, "WXYZ", 48, 24],
        ["none: …with a <br> at its end", `<button style="${BOX}">WXYZ<br></button>`, "WXYZ", 48, 24],
        ["none: two lines centred by a button", `<button style="${BOX}">WX<br>YZ</button>`, "WX\nYZ", 36, 48],
      ];
      const r = await capture(rows.map(([, html], i) => `<div style="position:absolute;left:0;top:${i * 200}px">${html}</div>`).join(""), ".glyph::before { content: '*'; } .cap::first-letter { font-size: 5em; line-height: 1; float: left; }");
      for (const [i, [what, , t, y, h]] of rows.entries()) {
        const hit = all(r).find((q) => q.y !== null && q.y >= i * 200 - 20 && q.y < i * 200 + 150 && (q.n.text ?? "").replace(/[ \u00a0]+/g, "") === t.replace(/[ \u00a0]+/g, ""));
        const got = [hit?.y === null || hit?.y === undefined ? null : hit.y - i * 200, hit?.n.box?.h];
        check(`${what}: y ${y}, ${h} px tall (${JSON.stringify(got)})`, near(got[0] ?? undefined, y, 1) && got[1] === h);
      }
      const f = await capture(`<div style="${M}display:flex;align-items:center;width:100px;height:120px;background:#eee">WX<br><br>YZ</div>`);
      const flex = text(f, "WX\n\nYZ");
      check(`centred by a flex box: its auto-layout, 72 px tall (${JSON.stringify([flex?.up?.n.layout?.alignItems, flex?.n.box?.h])})`, flex?.up?.n.layout?.alignItems === "center" && flex.n.box?.h === 72);
    }

    console.log("line breaks of a text beside a block or an icon:");
    {
      // 20px/24px monospace, in a section with the style: [what, its content, its style, each text as [text, y, height]]
      const block = "<div>Head</div>", icon = `<svg width="20" height="24" style="vertical-align:top"></svg>`;
      const rows: Array<[string, string, string, Array<[string, number, number]>]> = [
        ["preformatted, below a block", `${block}one\n  two\nthree`, "white-space:pre", [["Head", 0, 24], ["one\n  two\nthree", 24, 72]]],
        ["…above one", `one\n  two\nthree${block}`, "white-space:pre", [["one\n  two\nthree", 0, 72], ["Head", 72, 24]]],
        ["…wrapping (pre-wrap)", `${block}one\n  two\nthree`, "white-space:pre-wrap", [["Head", 0, 24], ["one\n  two\nthree", 24, 72]]],
        ["…its spaces dropped (pre-line)", `${block}one\n  two\nthree`, "white-space:pre-line", [["Head", 0, 24], ["one\ntwo\nthree", 24, 72]]],
        ["…break-spaces", `${block}one\n  two\nthree`, "white-space:break-spaces", [["Head", 0, 24], ["one\n  two\nthree", 24, 72]]],
        ["…preserve-breaks", `${block}one\n  two\nthree`, "white-space-collapse:preserve-breaks;text-wrap:nowrap", [["Head", 0, 24], ["one\ntwo\nthree", 24, 72]]],
        ["…with an empty line", `${block}one\n\ntwo`, "white-space:pre", [["Head", 0, 24], ["one\n\ntwo", 24, 72]]],
        ["…with a line of spaces", `${block}one\n   \ntwo`, "white-space:pre", [["Head", 0, 24], ["one\n   \ntwo", 24, 72]]],
        ["…with a <br> and a newline", `${block}one<br>two\nthree`, "white-space:pre", [["Head", 0, 24], ["one\ntwo\nthree", 24, 72]]],
        ["…between and inside inline elements", `${block}<b>one</b>\n<i>two\nthree</i>`, "white-space:pre", [["Head", 0, 24], ["one\ntwo\nthree", 24, 72]]],
        ["…in an inline element of its own", `${block}one\nmore <span style="white-space:pre">two\nthree</span>`, "", [["Head", 0, 24], ["one more two\nthree", 24, 48]]],
        ["…beside an icon", `${icon}one\n    two`, "white-space:pre", [["one", 0, 24], ["    two", 24, 24]]],
        ["…beside an icon, back under it", `${icon}one\ntwo\nthree`, "white-space:pre", [["one", 0, 24], ["two\nthree", 24, 48]]],
        ["…the line back under it indented by less than the icon", `${icon}one\n two\n three`, "white-space:pre", [["one", 0, 24], [" two\n three", 24, 48]]],
        ["…a line of spaces before that line", `${icon}<b>one</b>\n   \n<i>two</i>`, "white-space:pre", [["one", 0, 24], ["two", 48, 24]]],
        ["…a part of it hidden, no block", `one\ntwo<span style="opacity:0">gone</span>`, "white-space:pre", [["one\ntwo", 0, 48]]],
        // no line more than the page draws
        ["none: ordinary text", `${block}one\n  two\nthree`, "", [["Head", 0, 24], ["one two three", 24, 24]]],
        ["none: nowrap", `${block}one\n  two\nthree`, "white-space:nowrap", [["Head", 0, 24], ["one two three", 24, 24]]],
        ["none: ordinary text in a preformatted one", `${block}one <span style="white-space:normal">two\nthree</span>`, "white-space:pre", [["Head", 0, 24], ["one two three", 24, 24]]],
        ["none: a newline at the end", `${block}one\ntwo\n`, "white-space:pre", [["Head", 0, 24], ["one\ntwo", 24, 48]]],
        ["none: a newline before a block", `one\ntwo\n${block}`, "white-space:pre", [["one\ntwo", 0, 48], ["Head", 48, 24]]],
        ["none: newlines before the first letter", `${block}\n\none\ntwo`, "white-space:pre", [["Head", 0, 24], ["one\ntwo", 72, 48]]],
      ];
      const r = await capture(rows.map(([, html, style], i) => `<section style="position:absolute;left:0;top:${i * 200}px;width:300px;font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;${style}">${html}</section>`).join(""));
      for (const [i, [what, , , want]] of rows.entries()) {
        const got = all(r).flatMap((q) => (q.n.text !== undefined && q.y !== null && q.y >= i * 200 - 20 && q.y < i * 200 + 150 ? [[q.n.text, q.y - i * 200, q.n.box?.h] as const] : []));
        check(`${what} (${JSON.stringify(got)})`, got.length === want.length && want.every(([t, y, h], k) => got[k]?.[0] === t && near(got[k][1], y, 1) && got[k][2] === h));
      }
      // (its letters: 33 to 36 px by the system's monospace font; the icon with them: 20 more)
      const one = all(r).filter((q) => q.n.text === "one" && q.x !== null);
      check(`a first line beside the icon starts after it, as wide as its letters (${JSON.stringify(one.map((q) => [q.x, q.n.box?.w]))})`, one.length === 4 && one.every((q) => near(q.x ?? undefined, 20, 1) && (q.n.box?.w ?? 99) < 45));
      // its box is its longest line's width: Figma must not wrap that line, however long the text
      const log = Array.from({ length: 200 }, (_, i) => `line ${i} of a log`).join("\n");
      const l = await capture(`<pre style="margin:0">${block}${log}</pre>`);
      check("a long preformatted text below a block hugs its lines", text(l, log)?.n.autoResize === "width_and_height");
    }

    console.log("spaces of preformatted text:");
    {
      // 20px/24px monospace, in a 300px section with the style: [what, its content, its style, each text as [text, x, y, the
      // characters its longest line is wide, height]]; x in characters too, after `+` px (the font's width is the machine's)
      const block = "<div>Head</div>", icon = `<svg width="20" height="24" style="vertical-align:top"></svg>`, tall = `<svg width="20" height="72" style="float:left"></svg>`;
      type Want = [string, number, number, number, number, number?];
      const head: Want = ["Head", 0, 0, 4, 24];
      const rows: Array<[string, string, string, Want[]]> = [
        ["indented lines and a gap in one", "one\n  two\na   b", "white-space:pre", [["one\n  two\na   b", 0, 0, 5, 72]]],
        ["the first line's own spaces are counted once", "    one\ntwo", "white-space:pre", [["    one\ntwo", 0, 0, 7, 48]]],
        ["…of one line", "    one", "white-space:pre", [["    one", 0, 0, 7, 24]]],
        ["…below a block", `${block}\n    one\ntwo`, "white-space:pre", [head, ["    one\ntwo", 0, 48, 7, 48]]],
        ["…before an inline element", `${block}  <b style="font-weight:400">one</b>\ntwo`, "white-space:pre", [head, ["  one\ntwo", 0, 24, 5, 48]]],
        ["empty lines before the first are left out, not its spaces", "\n   \n  one\ntwo", "white-space:pre-wrap", [["  one\ntwo", 0, 48, 5, 48]]],
        ["white space at the end is left out (its line is in the element's box)", "one\n  two  \n  ", "white-space:pre", [["one\n  two", 0, 0, 5, 72]]],
        ["a part of it hidden", `  one\n  two<span style="opacity:0">gone</span>`, "white-space:pre", [["  one\n  two", 0, 0, 5, 48]]],
        ["non-breaking spaces, below a block", `${block}one\n&nbsp;&nbsp;two`, "white-space:pre", [head, ["one\n\u00a0\u00a0two", 0, 24, 5, 48]]],
        ["a tab is the spaces to its next stop", "\tone\nab\ttwo", "white-space:pre", [["        one\nab      two", 0, 0, 11, 48]]],
        ["…its tab-size", `${block}\tone\nab\ttwo`, "white-space:pre;tab-size:4", [head, ["    one\nab  two", 0, 24, 7, 48]]],
        ["beside an icon: the gap is not the text's", `${icon}  one`, "white-space:pre", [["one", 2, 0, 3, 24, 20]]],
        ["…a tab too: it ends at the line's own stop", `${icon}\tone`, "white-space:pre", [["one", 8, 0, 3, 24]]],
        ["…the lines under it start at the edge, with their spaces", `${icon}one\n    two\n  three`, "white-space:pre", [["one", 0, 0, 3, 24, 20], ["    two\n  three", 0, 24, 7, 48]]],
        ["beside a tall float the lines stay one text", `${tall}one\n  two\nthree`, "white-space:pre", [["one\n  two\nthree", 0, 0, 5, 72, 20]]],
        ["one centred line with its own spaces stays where the page draws it", "  one", "white-space:pre;text-align:center;width:15ch", [["  one", 5, 0, 5, 24]]],
        ["a line the page wraps after its spaces is one more (pre-wrap)", `${block}a\n    abcdefgh\nb`, "white-space:pre-wrap;width:10ch", [head, ["a\n    abcdefgh\nb", 0, 24, 8, 96]]],
        // the page draws none of these spaces
        ["none: pre-line", "  one\n    two  \n  a   b", "white-space:pre-line", [["one\ntwo\na b", 0, 0, 3, 72]]],
        ["none: pre-line, below a block", `${block}  one\n    two`, "white-space:pre-line", [head, ["one\ntwo", 0, 24, 3, 48]]],
        ["none: ordinary text", "  one\n    two   a", "", [["one two a", 0, 0, 9, 24]]],
        ["none: ordinary text below a block", `${block}  one<br>    two   a`, "", [head, ["one\ntwo a", 0, 24, 5, 48]]],
        ["none: nowrap", `${block}  one\n    two\ta`, "white-space:nowrap", [head, ["one two a", 0, 24, 9, 24]]],
        ["none: ordinary text in a preformatted one", `one\n  <span style="white-space:normal">two\n   a</span>`, "white-space:pre", [["one\n  two a", 0, 0, 7, 48]]],
      ];
      const r = await capture(rows.map(([, html, style], i) => `<section style="position:absolute;left:0;top:${i * 200}px;width:300px;font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;${style}">${html}</section>`).join("") +
        `<section style="position:absolute;left:400px;top:0;font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace">${"m".repeat(30)}</section>`);
      const ch = (text(r, "m".repeat(30))?.n.box?.w ?? 0) / 30;
      check(`(one character is ${ch} px wide)`, ch > 5);
      for (const [i, [what, , , want]] of rows.entries()) {
        const got = all(r).flatMap((q) => (q.n.text !== undefined && q.x !== null && q.x < 390 && q.y !== null && q.y >= i * 200 - 20 && q.y < i * 200 + 150 ? [{ t: q.n.text, x: q.x, y: q.y - i * 200, w: q.n.box?.w, h: q.n.box?.h, hug: q.n.autoResize === "width_and_height" }] : []));
        // a text that does not hug is as wide as its section, or as its widest line: either way it starts at x
        check(`${what} (${JSON.stringify(got)})`, got.length === want.length && want.every(([t, x, y, w, h, px = 0], k) => {
          const g = got[k];
          return g !== undefined && g.t === t && near(g.x, px + x * ch, 1) && near(g.y, y, 1) && g.h === h && (!g.hug || near(g.w, w * ch, 1));
        }));
      }
    }

    {
      // the page wraps only spaces that are not in the text (the gap beside the icon, those at its end): its lines hug
      const r = await capture(`<div style="font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;white-space:pre-wrap;width:7.5ch"><svg width="20" height="24" style="vertical-align:top"></svg>  abcdefg\nhi</div>` +
        `<div style="font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;white-space:break-spaces;width:5ch"><div>Head</div>ab\nabcde   </div>`);
      const hugs = ["abcdefg\nhi", "ab\nabcde"].map((t) => text(r, t)?.n.autoResize);
      const w = text(await capture(`<div style="font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;white-space:pre-wrap;width:8ch"><div>Head</div>a\n    abcdefgh\nb</div>`), "a\n    abcdefgh\nb");
      const word = text(await capture(`<span style="font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace">abcdefgh</span>`), "abcdefgh")?.n.box?.w ?? 0;
      check(`a text the page wraps has half a pixel to spare beside its longest line: Figma would break that one inside its word (${JSON.stringify([w?.n.box?.w, word])})`, w?.n.autoResize === "height" && near(w.n.box?.w, word + 0.5, 0.1));
      const el = text(await capture(`<div style="font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;white-space:pre-wrap;width:8ch">a\n    abcdefgh\nb</div>`), "a\n    abcdefgh\nb");
      check(`…so has an element as wide as its longest line (${JSON.stringify(el?.n.box)})`, el?.n.autoResize === "height" && near(el.n.box?.w, word + 0.5, 0.1) && el.n.box?.h === 96);
      const full = await capture(["left", "center", "right"].map((a) => `<div align="${a}" style="font:20px/24px 'DejaVu Sans Mono','Liberation Mono',monospace;width:9ch"><div>Head</div>aaaa bbbb ${a}s cc</div>`).join(""));
      const boxes = ["left", "center", "right"].map((a) => { const q = all(full).find((k) => k.n.text?.includes(`${a}s`)); return [q?.x ?? NaN, q?.n.box?.w ?? NaN] as const; });
      check(`…and one centred or at the right, on the side its lines leave open: they stay in place (${JSON.stringify(boxes)})`, boxes.every(([x, bw], k) => near(bw - 0.56, 9 * word / 8, 0.1) && near(x, -0.56 * k / 2, 0.02)));
      check(`spaces the page wraps outside the text do not make it a wrapped one (${JSON.stringify(hugs)})`, same(hugs, ["width_and_height", "width_and_height"]));
    }

    console.log("words in another style:");
    {
      const icon = `<svg width="20" height="20"><rect width="20" height="20" fill="#4f46e5"/></svg>`;
      /** A text's words by style: `*bold*`, `/slanted/`, `_underlined_`, over its node's font. */
      const marked = (n: TreeNodeSpec | undefined): string => (n?.runs ?? [{ text: n?.text ?? "", font: {} }]).map((r) => {
        const weight = r.font?.weight ?? n?.font?.weight ?? "", deco = r.font ? r.font.decoration ?? (n?.runs ? "none" : n?.font?.decoration) : n?.font?.decoration;
        const m = (/Bold/.test(weight) ? "*" : "") + (/Italic/.test(weight) ? "/" : "") + (deco === "underline" ? "_" : "");
        return m + r.text + [...m].reverse().join("");
      }).join("");
      const lost = (r: WidthResult): number => r.stats.approximated["mixed-inline"]?.count ?? 0;
      const shows = async (what: string, body: string, want: string[], style = "", dropped = 0): Promise<WidthResult> => {
        const r = await capture(body, style), got = all(r).filter((p) => p.n.text !== undefined).map((p) => marked(p.n));
        check(`${what} (${JSON.stringify(got)}, ${lost(r)} lost)`, same(got, want) && lost(r) === dropped);
        // the runs divide the text, they never change it
        check("…its runs joined are its text", all(r).every((p) => !p.n.runs || p.n.runs.map((x) => x.text).join("") === p.n.text));
        return r;
      };
      await shows("bold and slanted words beside an icon keep their style, the spaces between them", `<p>${icon} Here some <b>bold words</b> and <i>slanted words</i></p>`, ["Here some *bold words* and /slanted words/"]);
      await shows("…and before and after a block", `<div>before <b>it</b><div>block</div>after <i>it</i> x</div>`, ["before *it*", "block", "after /it/ x"]);
      await shows("…and in a text by itself", `<p>Some <b>bold</b> words</p>`, ["Some *bold* words"]);
      await shows("a text in one style stays plain, a plain span in it too", `<p>${icon} Some <span>plain</span> words</p><p>${icon} <b>All bold</b></p>`, ["Some plain words", "*All bold*"]);
      await shows("a long bold phrase, or slanted words in it, do not make the words around them bold", `<p>${icon} Hi <b>a bold phrase that is most of the text, <i>its end slanted and longer than all the rest of the line</i></b> x</p>`, ["Hi *a bold phrase that is most of the text, **/its end slanted and longer than all the rest of the line/* x"]);
      await shows("white space that collapses is one space, of the element it starts in", `<p>${icon} a\n  <u>b\n </u>\n <b> c</b>d</p>`, ["a _b _*c*d"]);
      await shows("a line drawn on an element is on the inline elements in it", `<p style="text-decoration: underline">a <b>b</b> c</p><p>${icon} <u>d <b>e</b></u> f</p>`, ["_a _*_b_*_ c_", "_d _*_e_* f"]);
      await shows("preformatted text keeps its spaces, tabs and lines", `<pre>${icon}  a <b>b</b>\n\t<i>c  d</i>\n\ne</pre>`, ["a *b*", "        /c  d/\n\ne"]);
      await shows("a <br> beside styled words", `<p>${icon} <b>a</b><br><br><i>b</i><br>c</p>`, ["*a*", "/b/\nc"]);
      await shows("what is not drawn is in no run", `<p>${icon} a <b style="visibility:hidden">no</b><i>b</i></p>`, ["a /b/"]);
      const wrapped = await capture(`<p style="width: 220px">${icon} Words that <b>the page wraps over</b> more than <i>two lines beside</i> an icon</p>`);
      const parts = all(wrapped).flatMap((p) => (p.n.text !== undefined ? [marked(p.n)] : []));
      check(`a text cut in two where it comes back under its icon keeps every word and its style once (${JSON.stringify(parts)})`,
        parts.length === 2 && parts.join(" ").replace(/\* \*/g, " ").replace(/\/ \//g, " ") === "Words that *the page wraps over* more than /two lines beside/ an icon" && lost(wrapped) === 0);
      const sizes = await capture(`<p style="margin: 0">${icon} Small <span style="font-size: 28px; line-height: 42px">BIG</span></p>`);
      const big = all(sizes).find((p) => p.n.runs !== undefined);
      check(`a bigger word keeps its size, and the text starts where its higher line does (${big?.y}, ${big?.n.box?.h})`, big?.n.runs?.[1]?.font?.size === 28 && near(big.n.box?.h, 42, 1.5) && near(big.y ?? undefined, 0, 1.5));
      for (const [what, body] of [
        ["a link in a raised word", `Text<sup><a href="#">1</a></sup> more`], ["a word raised by its position", `Text<sup style="position:relative;top:-.5em;vertical-align:baseline;line-height:0;font-size:75%">1</sup> more`],
        ["a small word at the top of a big line", `<span style="font-size:12px;vertical-align:top">$</span>49`], ["a line over a word", `an <span style="text-decoration:overline">over</span> line`],
        ["a gradient in a word", `Build <span style="background:linear-gradient(90deg,red,blue);-webkit-background-clip:text;color:transparent">faster</span> now`], ["a colour outside sRGB", `a <span style="color:lab(50 50 50)">lab</span> word`],
      ] as const) {
        const r = await capture(`<p style="margin:0">${body}</p>`), t = all(r).find((p) => p.n.runs !== undefined || p.n.text !== undefined);
        check(`${what} is counted as not kept, once, and the text stays on its line (${t?.y}, ${lost(r)})`, lost(r) === 1 && near(t?.y ?? undefined, 0, 6));
      }
      const face = (r: WidthResult): string[] => { const n = all(r).find((p) => p.n.runs !== undefined)?.n; return [n?.font?.family ?? "", n?.font?.weight ?? "", ...(n?.runs ?? []).map((x) => x.font?.weight ?? "")]; };
      const plain = all(await capture(`<p>Great work</p>`)).find((p) => p.n.text !== undefined)?.n.font?.family ?? "?";
      const emoji = face(await capture(`<p>Great work \u{1f389}\u{1f389} <b>team</b> ok</p>`)), medium = face(await capture(`<p>Great work \u{1f389} <span style="font-weight:500">team</span> ok</p>`));
      const script = face(await capture(`<p>x <b>a</b> <b>\u65e5\u672c\u8a9e\u65e5\u672c\u8a9e\u65e5\u672c\u8a9e</b> y</p>`));
      check(`the text's own font is the one its own words are drawn with, not an emoji's or a bold word's (${JSON.stringify([plain, emoji, medium, script])})`, [emoji, medium, script].every((f) => f[0] === plain && f[1] === "Regular") && emoji[3] === "Bold");
      const alone = all(await capture(`<p>Hello <b>\u{1f389}</b> world</p>`)).find((p) => p.n.text !== undefined)?.n, signs = [alone?.font?.family, alone?.font?.weight, alone?.runs?.length ?? 0];
      const party = face(await capture(`<p>\u{1f389}\u{1f389}\u{1f389} <b>party people</b></p>`));
      check(`an emoji alone in a bold word asks for no bold emoji font, nor one beside bold words for its own (${JSON.stringify([signs, party])})`, same(signs, [plain, "Regular", 0]) && party[0] === plain && party[2] === "" && party[3] === "Bold");
      await shows("a sign between styled words is in the text's own style", `<p><b>Name</b>: <i>value</i></p><p><i>one</i>, <i>two</i> (<b>3</b>)</p>`, ["*Name*: /value/", "/one/, /two/ (*3*)"]);
      const label = all(await capture(`<p><b style="font-family:Courier New">Title</b>: <i style="font-family:Courier New">x</i></p>`)).find((p) => p.n.runs !== undefined)?.n, colon = label?.runs?.find((x) => x.text === ": ");
      check(`…and in its own font (${JSON.stringify(colon)})`, colon !== undefined && (colon.font?.family ?? label?.font?.family) === plain);
      const deep = await capture(`<p>Hello <b>bold</b> world</p><div style="display:none">${"<div>".repeat(200)}${"</div>".repeat(200)}</div>`);
      check("a page with something nested 200 levels deep is captured, its styles too", all(deep).some((p) => p.n.runs?.length === 3));
      const stars = all(await capture(`<ul><li>\u2b50\u2b50\u2b50\u2b50\u2b50 <b>Great product</b></li></ul><div><span>Plain words here</span><div style="height:9px;background:red"></div>\u{1f389}\u{1f389}\u{1f389} <b>Bold</b></div>`)).flatMap((p) => (p.n.text !== undefined ? [p.n.font?.family] : []));
      check(`a list marker, or plain words of the same element, is not in the emoji's font (${JSON.stringify(stars)})`, stars.length === 4 && stars.every((f) => f === plain));
      const sign = await capture(`<p>\u65e5\u672c\u8a9e <b>!</b></p>`);
      check("a bold sign beside words of another script stays bold, or is counted", lost(sign) === 1 || all(sign).some((p) => p.n.runs?.some((x) => x.text === "!" && /Bold/.test(x.font?.weight ?? ""))));
      // Figma sets a line as high as its highest part: the text starts where the page's words are, less what is over them there
      for (const [what, body, y] of [
        ["a small word with a small line height, alone", `<span style="font-size:12px;line-height:12px">Label words</span>`, 0], ["…beside the text's own", `Text <span style="font-size:14px;line-height:20px">small</span>`, 0],
        ["a bigger word moved down", `Price <span style="font-size:32px;line-height:48px;position:relative;top:2px">$49</span>`, 0],
        ["…on the second of two tight lines", `<span style="line-height:20px">Our best plan yet<br>only <span style="font-size:36px;line-height:36px;vertical-align:-2px">$49</span> now</span>`, 0],
      ] as const) {
        const t = all(await capture(`<p style="margin:0">${body}</p>`)).find((p) => p.n.text !== undefined);
        check(`${what}: the text starts at its line (${t?.y})`, near(t?.y ?? undefined, y, 2));
      }
      const raised = await capture(`<p>${icon} H<sub>2</sub>O</p>`);
      check("a lowered word keeps its size, and its place is counted as not kept", all(raised).some((p) => p.n.text === "H2O" && p.n.runs?.length === 3) && lost(raised) === 1);
      const long = `<p>${icon} ` + "word <b>bold</b> ".repeat(300) + "</p>";
      check("a text of more styles than one text holds is counted as flattened", lost(await capture(long)) >= 1);
    }
    console.log("the width wrapped text has:");
    {
      // the text's box is the width the page wraps it in, never that of its widest line; each expected one comes from the
      // CSS alone, so no font changes it. [what, the section's style, its content, x, width]
      const T = "Words that go on over several lines, whatever font this machine draws them with, and end somewhere on the last one";
      const icon = `<svg width="20" height="20"></svg>`, fixed = icon.replace("<svg", `<svg style="flex:none"`), head = `<div>Head</div>`;
      const float = (side: string, w = 60, h = 900): string => `<div style="float:${side};width:${w}px;height:${h}px;margin-${side === "left" ? "right" : "left"}:5px"></div>`;
      const rows: Array<[string, string, string, number, number]> = [
        ["below a block", "", head + T, 0, 300],
        ["…centred", "text-align:center", head + T, 0, 300],
        ["…at the right", "text-align:right", head + T, 0, 300],
        ["…right to left", "direction:rtl", head + T, 0, 300],
        ["…in a padded and bordered box", "padding:0 12px 0 20px;border:3px solid #000", head + T, 23, 262],
        ["…in an inline element", "", `<span>${head}${T}</span>`, 0, 300],
        ["under an icon it starts beside", "", `${icon} ${T}`, 0, 300],
        ["…right to left", "direction:rtl", `${icon} ${"\u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 ".repeat(20)}last one`, 0, 300],
        ["…centred", "text-align:center", `${icon} ${T}`, 0, 300],
        ["beside a float at the left", "", float("left") + T, 65, 235],
        ["beside a float at the right", "", float("right") + head + T, 0, 235],
        ["…and one at the left", "", float("left") + float("right", 40) + T, 65, 190],
        ["a float beside other text does not take from it", "", `<div>${float("left", 60, 20)}Head</div><div style="clear:both">Next</div>${T}`, 0, 300],
        ["in a flex row, between its neighbours", "display:flex;gap:10px", `${fixed}${T}<b style="flex:none;width:40px;margin-left:6px">E</b>`, 30, 214],
        ["…in a reversed one", "display:flex;gap:10px;flex-direction:row-reverse", `${fixed}${T}`, 0, 270],
        ["in a flex column", "display:flex;flex-direction:column;align-items:center", fixed + T, 0, 300],
        ["in a grid's column", "display:grid;grid-template-columns:20px 1fr 50px;column-gap:10px", `${fixed}${T}<b>E</b>`, 30, 210],
      ];
      // an element of its own beside a float: its box runs on under the float, its lines do not (#502)
      const p = (style = "", html = T, cls = ""): string => `<p class="${cls}" style="margin:0;${style}">${html}</p>`;
      const pseudo = `<style>.pf::before{content:"";float:right;width:60px;height:900px}.cf::after{content:"";display:table;clear:both}.aw::after{content:"x"}.af::after{content:"";float:right;width:10px;height:10px}.zf::before{content:"";float:left;width:1px;margin-left:-1px;height:900px}</style>`;
      rows.push(
        ["a paragraph beside a float at the right", "", float("right") + p(), 0, 235],
        ["…justified", "", float("right") + p("text-align:justify"), 0, 235],
        ["…centred", "", float("right") + p("text-align:center"), 0, 235],
        ["…at the right", "", float("right") + p("text-align:right"), 0, 235],
        ["…all of it in a bold child", "", float("right") + p("", `<b>${T}</b>`), 0, 235],
        ["…padded and painted", "", float("right") + p("padding:0 10px;background:#eee"), 10, 225],
        ["…with a clearfix", "", float("right") + pseudo + p("", T, "cf"), 0, 235],
        ["a paragraph beside a float at the left", "", float("left") + p(), 65, 235],
        ["…at the right", "", float("left") + p("text-align:right"), 65, 235],
        ["…right to left", "", float("left") + p("direction:rtl"), 65, 235],
        ["a centred paragraph between two floats of one width", "", float("left") + float("right") + p("text-align:center"), 65, 170],
        ["…its first line indented", "", float("right") + p("text-indent:30px"), 0, 235],
        ["…its spaces and line breaks kept", "", float("right") + p("white-space:pre-wrap", "Two  words\n" + T), 0, 235],
        ["…beside its own pseudo-element's float", "", pseudo + p("", T, "pf"), 0, 240],
        ["…and a real one on its side", "", float("right", 60) + pseudo + p("", T, "pf"), 0, 175],
        // the opposite: no float beside it, or beside some of its lines only
        ["a paragraph with no float", "", p(), 0, 300],
        ["…with a clearfix", "", pseudo + p("", T, "cf"), 0, 300],
        ["…with words of a pseudo-element", "", pseudo + p("", T, "aw"), 0, 300],
        ["…with a small float of a pseudo-element after its words", "", pseudo + p("", T, "af"), 0, 300],
        ["…with one of no width before them", "", pseudo + p("text-align:center", T, "zf"), 0, 300],
        ["…below one", "", float("right", 60, 20) + `<div style="clear:both">Next</div>` + p(), 0, 300],
        ["a paragraph that goes on below a float at the right", "", float("right", 60, 30) + p(), 0, 300],
        ["…at the left", "", float("left", 60, 30) + p(), 0, 300],
        ["a paragraph that is a flex row, beside a float", "", float("right") + p("display:flex"), 0, 235],
        ["a paragraph in a flex row, one item a float by its style", "display:flex", `<div style="float:right;flex:none;width:60px;height:9px"></div>` + p(), 60, 240],
        ["a paragraph in a grid's column, one item a float by its style", "display:grid;grid-template-columns:200px 100px", p() + `<div style="float:right;width:60px;height:9px"></div>`, 0, 200],
      );
      const sections = rows.map(([, style, html], i) => `<section style="position:absolute;left:0;top:${i * 1000}px;width:300px;${style}">${html}</section>`).join("");
      const r = await capture(sections);
      for (const [i, [what, , , x, w]] of rows.entries()) {
        // the text's lines below the icon, or all of it
        const mine = all(r).filter((q) => q.n.text !== undefined && q.n.text.endsWith("last one") && within(q, i));
        const g = mine[0];
        // a child of an auto-layout has no x of its own
        check(`${what} (${JSON.stringify([g?.x, g?.n.box?.w, g?.n.autoResize])})`, mine.length === 1 && g?.n.autoResize === "height" && near(g.n.box?.w, w, 0.6) && (g.x === null || near(g.x, x, 0.6)));
      }
      // one line that text-align places: beside a float it is not where it is in the paragraph's box. [what, its content, x, width]
      const lone: Array<[string, string, number, number]> = [
        ["at the right, beside a float there", float("right") + p("text-align:right", "One line"), 0, 235],
        ["centred", float("right") + p("text-align:center", "One line"), 0, 235],
        ["right to left", float("right") + p("direction:rtl", "One line"), 0, 235],
        ["at the right, beside a float at the left", float("left") + p("text-align:right", "One line"), 65, 235],
        ["at the right, no float", p("text-align:right", "One line"), 0, 300],
        ["centred, a float of no width before it", pseudo + p("text-align:center", "One line", "zf"), 0, 300],
        ["centred, laid over a float", float("left") + p("position:absolute;top:0;left:0;width:300px;text-align:center", "One line"), 0, 300],
        ["centred, beside its own pseudo-element's float", pseudo + p("text-align:center", "One line", "pf"), 0, 240],
        ["centred, no float", p("text-align:center", "One line"), 0, 300],
      ];
      const ones = await capture(lone.map(([, html], i) => `<section style="position:absolute;left:0;top:${i * 1000}px;width:300px">${html}</section>`).join(""));
      for (const [i, [what, , x, w]] of lone.entries()) {
        const g = all(ones).find((q) => q.n.text === "One line" && within(q, i));
        check(`one line ${what} (${JSON.stringify([g?.x, g?.n.box?.w])})`, near(g?.x ?? undefined, x, 0.6) && near(g?.n.box?.w, w, 0.6));
      }
      const left = await capture(`<section style="width:300px">${float("right")}${p("", "One line")}${p("", "Two<br>lines")}</section>`);
      check("one line at the left beside a float hugs; lines of its own breaks keep the paragraph's box", text(left, "One line")?.n.autoResize === "width_and_height" && near(text(left, "Two\nlines")?.n.box?.w, 300, 0.6));
      check("a paragraph beside a float is one TEXT, no frame around it", text(await capture(`<section style="width:300px">${float("right")}${p()}<div>Next</div></section>`), T)?.up?.n.name === "section");
      // in an auto-layout a TEXT has no x of its own: the paragraph stays a frame, its text beside its own float
      for (const [what, style, w] of [["column", "display:flex;flex-direction:column", 225], ["row", "display:flex", 225], ["grid", "display:grid;grid-template-columns:300px", 225]] as const) {
        const g = text(await capture(`<style>.lf::before{content:"";float:left;width:20%;height:900px;margin-right:5%}</style><section style="width:300px;${style}">${p("flex:1", T, "lf")}</section>`), T);
        check(`a paragraph with its own float at the left in a ${what} keeps its place (${JSON.stringify([g?.n.x, g?.n.box?.w])})`, g?.up?.n.name !== "section" && near(g?.n.x, 75, 0.6) && near(g?.n.box?.w, w, 0.6));
      }
      for (const how of ["balance", "pretty"]) {
        const w = all(await capture(`<section style="width:300px">${float("right")}${p("text-wrap:" + how)}</section>`)).find((q) => q.n.text === T)?.n.box?.w ?? 999;
        check(`lines the page does not fill (${how}) keep off the float too (${w})`, w <= 235.6 && w > 120);
      }
      // nothing in these texts, or far from them, takes the room away
      const plain: Array<[string, string, string]> = [
        ["words in inline code with padding, in brackets", "", "word (<code style=\"padding:2px 5px\">code</code>) more ".repeat(20)],
        ["words that stay together (nowrap, a no-break space)", "", "one <span style=\"white-space:nowrap\">two three</span> four&nbsp;five ".repeat(20)],
        ["subscripts and superscripts", "", "water H<sub>2</sub>O and x<sup>2</sup> then ".repeat(20)],
        ["kept spaces, some hanging past the edge", "white-space:pre-wrap", "some  words with   wide    gaps ".repeat(20)],
        ["bold and italic words", "", "some <b>bold</b>, <i>italic</i> words ".repeat(20)],
        ["right to left", "direction:rtl", "\u05de\u05d9\u05dc\u05d9\u05dd \u05d1\u05e9\u05d5\u05e8\u05d4 ".repeat(30)],
      ];
      const far = await capture(plain.map(([, style, html], i) => `<section style="position:absolute;left:0;top:${i * 1000}px;width:300px;${style}">${head}${html}</section>`).join("") +
        `<div style="position:absolute;top:9000px;width:300px"><div style="float:right;width:9px;height:9px;position:relative;left:1px"></div></div>`);
      for (const [i, [what]] of plain.entries()) {
        const g = all(far).find((q) => q.n.text !== undefined && q.n.text !== "Head" && within(q, i));
        check(`${what}: the whole width (${JSON.stringify(g?.n.box?.w)})`, near(g?.n.box?.w, 300, 0.6));
      }
      const rest = await capture([
        `<div style="text-wrap:balance">${head}Balanced ${T}</div>`, `<div style="columns:2;column-gap:20px;column-fill:auto;height:900px"><div>Head</div>Columned ${T}</div>`,
        `<div style="text-align:center">${head}One line</div>`, `<div>${icon} Beside</div>`,
      ].map((h) => `<div style="width:300px">${h}</div>`).join(""));
      const of = (start: string): TreeNodeSpec | undefined => all(rest).find((q) => q.n.text?.startsWith(start))?.n;
      check(`lines the page does not fill (balanced, in columns) do not get the whole width: Figma would fill them (${JSON.stringify(["Balanced", "Columned"].map((t) => of(t)?.box?.w))})`,
        ["Balanced", "Columned"].every((t) => { const w = of(t)?.box?.w; return w !== undefined && w < 299; }));
      // what takes part of the line, wherever it is: the text's box never covers it (each leaves 240 px, or less)
      const shadow = (html: string): string => `<div><template shadowrootmode="open">${html}</template></div>`, i60 = `<i style="flex:none;width:60px"></i>`;
      const taken: Array<[string, string]> = [
        ["a slotted flex item", `<div><template shadowrootmode="open"><div style="display:flex">${T}<slot></slot></div></template>${i60}</div>`],
        ["a flex host's shadow item", `<div style="display:flex"><template shadowrootmode="open">${T}${i60}</template></div>`],
        ["a float in a shadow root", shadow(`${float("right", 55)}${head}${T}`)],
        ["another text of the flex row", `<div style="display:flex">${T}<i style="position:absolute"></i>${T.replace("last one", "second")}</div>`],
        ["…an item placed before both by its order", `<div style="display:flex">${T}<i style="order:-1;flex:none;width:60px"></i>${T.replace("last one", "second")}</div>`],
        ["a table cell", `<div style="display:table;width:300px">${T}<b style="display:table-cell;min-width:60px">B</b></div>`],
        ["a flex item drawn elsewhere (left)", `<div style="display:flex">${T}<i style="flex:none;width:60px;position:relative;left:30px"></i></div>`],
        ["…(transform)", `<div style="display:flex">${T}<i style="flex:none;width:60px;transform:translateX(30px)"></i></div>`],
        ["a float drawn elsewhere", `<div style="float:right;width:60px;height:900px;position:relative;left:40px"></div>${head}${T}`],
        ["a pseudo-element's float, of an element around it", `<style>.q::before{content:"";float:right;width:60px;height:900px}</style><div class="q"><div>${head}${`a bc `.repeat(60)}last one</div></div>`],
      ];
      const t = await capture(taken.map(([, html], i) => `<section style="position:absolute;left:0;top:${i * 1000}px;width:300px">${html}</section>`).join(""));
      for (const [i, [what]] of taken.entries()) {
        const g = all(t).find((q) => q.n.text?.endsWith("last one") && within(q, i));
        check(`the box leaves room for ${what} (${JSON.stringify(g?.n.box?.w)})`, g?.n.autoResize === "height" && (g.n.box?.w ?? 999) <= 240.6);
      }
      check("one line still hugs", ["One line", "Beside"].every((t) => of(t)?.autoResize === "width_and_height"));
    }

    console.log("alignment:");
    {
      // [the container's style, its two children's align-self, its auto-layout as "justify/align" ("-": the start; null:
      // none, its children at x/y), whether the children are written reversed, the first one's alignSelf]
      const rows: Array<[string, string, string | null, boolean, string?]> = [
        ["justify-content:flex-end;align-items:flex-start", "", "flex-end/-", false],
        ["justify-content:safe flex-end;align-items:unsafe flex-end", "", "flex-end/flex-end", false],
        ["align-items:flex-end", "", "-/flex-end", false],
        ["flex-direction:column;justify-content:flex-end;align-items:flex-end", "", "flex-end/flex-end", false],
        ["flex-wrap:wrap;justify-content:flex-end;align-items:flex-start", "", "flex-end/-", false],
        ["justify-content:flex-start;align-items:flex-start", "", "-/-", false],
        // a reversed flex: flex-start packs at the far end, flex-end at the near one
        ["flex-direction:row-reverse;justify-content:flex-start;align-items:flex-end", "", "flex-end/flex-end", true],
        ["flex-direction:row-reverse;justify-content:flex-end;align-items:flex-start", "", "-/-", true],
        ["flex-direction:column-reverse;justify-content:flex-start;align-items:flex-start", "", "flex-end/-", true],
        ["flex-direction:column-reverse;justify-content:flex-end;align-items:flex-end", "", "-/flex-end", true],
        // start / end follow the writing direction, reversed or not
        ["justify-content:end;align-items:end", "", "flex-end/flex-end", false],
        ["justify-content:start;align-items:start", "", "-/-", false],
        ["flex-direction:row-reverse;justify-content:end;align-items:self-end", "", "flex-end/flex-end", true],
        ["flex-direction:row-reverse;justify-content:start;align-items:start", "", "-/-", true],
        // the children's own alignment, one for them all: the layout's (Figma has no other)
        ["align-items:flex-end", "flex-start", "-/-", false],
        ["align-items:flex-end", "flex-end", "-/flex-end", false],
        ["align-items:flex-start", "flex-end", "-/flex-end", false],
        // right to left, flex-end is the left edge: no auto-layout says that with the children in this order
        ["direction:rtl;justify-content:flex-end;align-items:flex-start", "", null, false],
      ];
      const want = rows.map(([, , layout, rev]) => [layout, rev ? "Two,One" : "One,Two", "-"]);
      const body = rows.map(([style, self]) => ["One", "Two"].map((t) => `<i style="${self ? `align-self:${self}` : ""}">${t}</i>`).join("").replace(/^/, `<div class="c" style="${style}">`) + "</div>").join("");
      // both names a browser may compute, whichever this one does: flow-* (Chromium 159) and flex-* (before it)
      for (const [name, other] of [["flow", "flex"], ["flex", "flow"]] as const) {
        const r = await capture(`<script>{ const was = CSSStyleDeclaration.prototype.getPropertyValue; CSSStyleDeclaration.prototype.getPropertyValue = function (p) { const v = was.call(this, p); return /^(justify|align)-/.test(p) ? v.replace(/\\b${other}-(start|end)$/, "${name}-$1") : v; }; }</script>${body}`,
          ".c { display: flex; gap: 4px; width: 200px; height: 100px; background: #eee; } i { font-style: normal; background: #fca5a5; }");
        const got = (r.spec.children ?? []).map(({ layout: l, children: k = [] }) =>
          [l ? `${l.justifyContent ?? "-"}/${l.alignItems ?? "-"}` : null, k.map((c) => c.children?.[0]?.text).join(","), k[0]?.alignSelf ?? "-"]);
        const wrong = rows.flatMap(([style, self], i) => (same(got[i], want[i]) ? [] : [`${style}${self ? ` (children ${self})` : ""}: ${JSON.stringify(got[i])}`]));
        check(`containers aligned to the start or the end keep their auto-layout where the browser computes ${name}-start / ${name}-end (${wrong.join("; ") || "all"})`, got.length === rows.length && wrong.length === 0);
      }
    }

    console.log("shadow roots:");
    {
      const r = await capture(
        `<x-card><b slot="title">Card title</b>slotted text</x-card><p>Before <x-chip></x-chip> after</p><x-btn>Press</x-btn>`
        + `<script>
          const make = (tag, html) => customElements.define(tag, class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = html; } });
          make("x-card", "<style>:host { display: block }</style>shadow text<div><slot name='title'></slot></div><div><slot></slot></div><div><slot name='none'>fallback</slot></div>");
          make("x-chip", "<span>chip</span>");
          make("x-btn", "<button><slot></slot></button>");
        </script>`);
      const t = texts(r);
      check(`text directly in a shadow root, slotted text and a slot's fallback are captured, each once (${JSON.stringify(t)})`, ["shadow text", "Card title", "slotted text", "fallback", "chip", "Press"].every((x) => t.filter((y) => y === x).length === 1));
      check("…in place", (text(r, "shadow text")?.y ?? 99) < (text(r, "Card title")?.y ?? 0) && (text(r, "Card title")?.y ?? 99) < (text(r, "slotted text")?.y ?? 0));
    }

    console.log("content revealed on scroll:");
    {
      const r = await capture(
        `<header>Top bar</header><div style="height:1800px"></div><section class="rev">Revealed below</section><div id="lazy" style="height:50px"></div><div style="height:900px"></div>` +
        `<script>
          const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add("on"); if (e.target.id === "lazy") e.target.textContent = "Mounted late"; } }, { rootMargin: "-10%" });
          for (const e of document.querySelectorAll(".rev, #lazy")) io.observe(e);
          addEventListener("scroll", () => { document.querySelector("header").textContent = scrollY > 0 ? "Scrolled bar" : "Top bar"; });
        </script>`, ".rev { opacity: 0; } .rev.on { opacity: 1; } header { position: sticky; top: 0; }");
      check(`content a page reveals or mounts when it is scrolled to is captured (${JSON.stringify(texts(r))})`, texts(r).includes("Revealed below") && texts(r).includes("Mounted late"));
      check("…and the page is read back at its top", texts(r).includes("Top bar") && text(r, "Top bar")?.y === 0);
      const feed = await capture(`<div id="feed"><p style="height:700px">Item</p></div><script>addEventListener("scroll", () => { if (scrollY + innerHeight >= document.documentElement.scrollHeight - 5) document.getElementById("feed").insertAdjacentHTML("beforeend", '<p style="height:700px">Item</p>'); });</script>`);
      check(`a page that grows as it is scrolled ends: it is not chased, and the report says so (${JSON.stringify(feed.notes)})`, texts(feed).length < 6 && feed.notes.some((n) => /grew/.test(n)));
    }

    {
      const mounts = `<script>new IntersectionObserver((es, o) => { for (const e of es) if (e.isIntersecting) e.target.textContent = "Mounted"; }).observe(document.getElementById("m"));</script>`;
      const snap = await capture(`<div class="s" style="height:4200px"><div style="height:1100px"></div><p id="m">Waiting</p></div><div class="s" style="height:600px"></div>${mounts}`, "html { scroll-snap-type: y mandatory; } .s { scroll-snap-align: start; }");
      check(`a page that snaps to its sections is still scrolled through (${JSON.stringify([texts(snap), snap.notes])})`, same(texts(snap), ["Mounted"]) && snap.notes.length === 0);
      const inner = await capture(`<div style="height:250px"></div><p id="m">Waiting</p><div style="height:500px"></div>${mounts.replace("(es, o)", "(es)")}`, "html { overflow: hidden; } body { height: 200px; overflow: auto; }");
      const seen = await capture(`<div style="height:250px"></div><p id="m">Waiting</p><div style="height:500px"></div><script>document.body.addEventListener("scroll", () => { document.title += "|" + document.body.scrollTop; if (document.body.scrollTop > 60 && document.body.scrollTop < 260) document.body.style.background = "rgb(1, 2, 3)"; });</script>`, "html { overflow: hidden; } body { height: 200px; overflow: auto; }");
      check(`…a <body> that is the scroller too, by its own height (${JSON.stringify([texts(inner), inner.notes, seen.doc.background])})`, inner.notes.length === 0 && seen.doc.background === "rgb(1, 2, 3)" && !texts(inner).includes("Waiting"));
      const stuck = await capture(`<div style="height:3000px"></div><script>addEventListener("scroll", () => scrollTo(0, 0));</script>`);
      check(`…one that cannot be scrolled through is noted (${JSON.stringify(stuck.notes)})`, stuck.notes.some((n) => /could only be scrolled through to \d+ px/.test(n)));
    }

    console.log("smaller losses:");
    {
      const r = await capture(
        `<ul><li>Apple</li><li>Pear</li></ul><ol start="3"><li>Third</li><li value="9">Ninth</li><li>Tenth</li></ol><ol type="a"><li>Alpha</li></ol><ul style="list-style:none"><li>Plain</li></ul>` +
        `<ul style="list-style-position:inside"><li>Inside</li></ul><ul style="list-style-image:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)"><li>Picture</li></ul>`);
      const t = texts(r);
      check(`list markers: bullets, numbers from start and value, letters; none where the list has none (${JSON.stringify(t)})`, t.filter((x) => x === "•").length >= 3 && ["3.", "9.", "10.", "a."].every((x) => t.includes(x)) && t.indexOf("Plain") > 0);
      const m = text(r, "3."), li = text(r, "Third");
      check(`…left of the item's text, on its line (${JSON.stringify([m?.x, m?.n.box?.w, m?.y, li?.x, li?.y])})`, !!m && !!li && m.x !== null && li.x !== null && m.x + (m.n.box?.w ?? 0) <= li.x && m.x > 10 && near(m.y ?? undefined, li.y ?? 0));
      check(`…a marker it cannot write (a picture) is counted as dropped (${JSON.stringify(r.stats.dropped)})`, r.stats.dropped["list-marker"]?.count === 1);
    }
    {
      const r = await capture(`<textarea style="width:200px;height:120px;font:16px/24px Arial">First line\nSecond  line\n\nFourth</textarea><input value="One line">`);
      const p = text(r, "First line\nSecond  line\n\nFourth");
      check(`a textarea keeps its lines, from the top (${JSON.stringify([texts(r), p?.n.font?.valign])})`, p !== undefined && p.n.font?.valign === undefined && p.n.truncate === undefined);
      const blank = await capture(`<textarea id="b" placeholder="Hint"></textarea><textarea id="n">Last\n</textarea><textarea placeholder="Shown hint"></textarea><script>document.getElementById("b").value = "   ";</script>`);
      check(`…its value as it is: spaces are not its placeholder, a last line break stays (${JSON.stringify(texts(blank))})`, same(texts(blank), ["Last\n", "Shown hint"]));
      check("…an input is one line, centred, as before", text(r, "One line")?.n.font?.valign === "center");
    }
    {
      const icon = `<svg width="20" height="20"><rect width="20" height="20"/></svg>`;
      const r = await capture(`<p style="width:220px;margin:0">${icon} Text after an inline icon wraps onto the next lines here</p><p style="margin:0">${icon} Short</p>`);
      const runs = all(r).filter((p) => p.n.text !== undefined && /icon|wraps|next|lines/.test(p.n.text));
      check(`text that starts beside an inline icon and wraps: its first line beside the icon, the rest below from the edge (${JSON.stringify(runs.map((p) => [p.n.text, p.x, p.y]))})`,
        runs.length === 2 && (runs[0]?.x ?? 0) >= 20 && near(runs[1]?.x ?? undefined, 0) && (runs[1]?.y ?? 0) >= (runs[0]?.y ?? 0) + 20 && runs.map((p) => p.n.text).join(" ") === "Text after an inline icon wraps onto the next lines here");
      const short = text(r, "Short");
      check(`…one that does not wrap is one text, after the space beside the icon (${JSON.stringify([runs[0]?.x, short?.x, short?.n.box?.w])})`, near(short?.x ?? undefined, 24.45, 0.5) && near(runs[0]?.x ?? undefined, 24.45, 0.5));
      const nest = await capture(`<p style="margin:0">${icon}<span> Nested</span></p><p style="margin:0"><span>Before </span>${icon}</p><p style="margin:0;width:220px">${icon}<span> Words in a span that wraps onto the next lines here</span></p>`);
      const nested = text(nest, "Nested"), before = text(nest, "Before"), wrapped = all(nest).find((p) => p.n.text?.startsWith("Words"));
      check(`…also when the space is inside an inline element, before or after (${JSON.stringify([nested?.x, before?.n.box?.w, wrapped?.x])})`, near(nested?.x ?? undefined, 24.45, 0.5) && near(before?.n.box?.w, 46.2, 1) && near(wrapped?.x ?? undefined, 24.45, 0.5));
    }
    {
      const png = (red: number): string => "data:image/png;base64," + encodePng({ w: 2, h: 1, data: new Uint8Array([red, 0, 0, 255, red, 9, 9, 255]) }).toString("base64");
      const a = png(10), b = png(200);
      const r = await capture(`<div id="two"></div><div id="grad"></div>`, `#two { width: 100px; height: 50px; background: url(${a}) 0 0 / contain no-repeat, url(${b}) 0 0 / cover; } #grad { width: 100px; height: 50px; background: linear-gradient(red, blue) 0 0 / auto, url(${a}) 0 0 / cover; }`);
      const f = node(r, "div#two")?.n.fills ?? [];
      check(`every background image is a fill, the first one on top, each with its own size (${JSON.stringify(f)})`, f.length === 2 && f.every((x) => x.type === "image") && f.map((x) => (x.type === "image" ? x.scaleMode : "")).join() === "fill,fit");
      const g = node(r, "div#grad")?.n.fills ?? [];
      check(`…a gradient above one does not lend it its size, and is a fill over it (${JSON.stringify(g)})`, g.length === 2 && g[0]?.type === "image" && g[0].scaleMode === "fill" && g[1]?.type === "gradient" && r.stats.dropped.gradient === undefined);
    }
    {
      const long = "A long label that does not fit in its box at all";
      const r = await capture(`<div class="e">${long}</div><div class="e">Fits</div><div class="c">${long} ${long}</div><div class="e"><svg width="16" height="16"></svg>${long}</div>`,
        ".e { width: 120px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .c { width: 120px; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }");
      const cut = all(r).filter((p) => p.n.text === long);
      check(`text cut off with an ellipsis is a truncated text of its box's width (${JSON.stringify(cut.map((p) => [p.n.truncate, p.n.box]))})`, cut.length === 2 && cut.every((p) => p.n.truncate === true && p.n.maxLines === 1 && p.n.autoResize === "height" && (p.n.box?.w ?? 999) <= 120) && text(r, "Fits")?.n.truncate === undefined);
      const clamp = text(r, `${long} ${long}`)?.n;
      check(`…line-clamp: 2 is truncated at two lines (${JSON.stringify([clamp?.truncate, clamp?.box, clamp?.maxLines])})`, clamp?.truncate === true && clamp.autoResize === "height" && clamp.maxLines === 2 && near(clamp.box?.h, 48));
    }

    console.log("the summary line:");
    {
      const r = await capture(`<div style="display:none">x</div><div style="width:20px;height:20px;box-shadow:0 1px 2px #000;border:1px solid #000"></div><p>H<sub>2</sub>O</p>`);
      const line = summaryLine("t", [r], 1, "out/t.capture.json");
      check(`it says how much was skipped, dropped and approximated (${line})`, / 1 skipped, 1 dropped, 1 approximated/.test(line));
    }
  } finally {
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

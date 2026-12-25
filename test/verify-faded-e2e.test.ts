// End-to-end tests for see-through wrappers (#343): the BUILT verify-probe.js in a real chromium between the real
// `verify-screen --expect` and `--compare`, on one invented screen built several times. A layer is as faded as everything
// around it: a wrapper the expectation has no row for, or one the page adds, is one finding; the right pages beside them
// (a design wrapper at 50%, a finished fade-in, a hover state, the top layer, display: contents) stay clean.
//
// needs the repo's devDependency playwright (+ chromium). Locally an unavailable renderer prints SKIPPED; in CI (CI=true) that
// is a failure.  Run with:  bun test/verify-faded-e2e.test.ts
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
import { limit, poolSize, runNode } from "./pool.ts";
import { boxFont } from "./box-font.ts";

const ROOT = path.join(import.meta.dirname, "..");
const PROBE = path.join(ROOT, "claude-plugin", "scripts", "verify-probe.js");
const VS = path.join(ROOT, "claude-plugin", "scripts", "verify-screen.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dt-faded-e2e-"));
const FAMILY = "Reed Sans";
const ICON = '<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M4 14L12 6L20 14Z" fill="#112233"/></svg>';

// ---- the design
type Node = Record<string, unknown>;
const solid = (color: string): Node => ({ type: "solid", color });
const text = (id: string, words: string): Node => ({ type: "TEXT", name: words, id: `80:${id}`, text: words, font: { family: FAMILY, size: 16, weight: "Regular", weightValue: 400, lineHeight: { value: 20, unit: "px" }, color: "#112233" }, fills: [solid("#112233")], widthMode: "fill" });
const layer = (id: string, name: string, children: Node[], more: Node = {}): Node => ({ type: "FRAME", name, id: `80:${id}`, box: { w: 400, h: 20 }, children, ...more });
const exportDir = path.join(tmp, "design", "export"), pageDir = path.join(exportDir, "pages", "Marsh"), verifyDir = path.join(tmp, "design", "verify");
for (const d of [pageDir, path.join(exportDir, "assets"), verifyDir]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(exportDir, "assets", "up.svg"), ICON);
const screen = path.join(pageDir, "Marsh_Card__80_1.json");
fs.writeFileSync(screen, JSON.stringify({ exportedAt: "2026-12-25T00:00:00Z", screen: "Marsh Card", page: "Marsh", pageId: "9:0", nodeId: "80:1", sourceFile: "Marsh", nodes: [
  { type: "FRAME", name: "Marsh Card", id: "80:1", box: { w: 400, h: 360, x: 0, y: 0 }, fills: [solid("#ffffff")], children: [
    layer("2", "Bank", [text("3", "Heron"), text("4", "Curlew")]),
    layer("5", "Dimmed", [layer("6", "Panel", [text("7", "Snipe")], { fills: [solid("#ddeeff")] }), text("8", "Teal")], { opacity: 0.5 }),
    layer("9", "Sky", [], { fills: [{ type: "gradient", kind: "linear", stops: [{ pos: 0, color: "#112233" }, { pos: 1, color: "#ddeeff" }] }] }),
    layer("10", "Half", [text("11", "Wigeon")], { opacity: 0.5, fills: [solid("#ddeeff")] }),
    layer("12", "Row", [layer("13", "Tools", [text("14", "Edit")])], { props: { State: "Hover" }, fills: [solid("#eeeeee")] }),
    layer("15", "Outer", [layer("16", "Inner", [text("17", "Plover")])]),
    layer("22", "Card", [layer("23", "Actions", [layer("24", "Button", [], { props: { State: "Hover" }, fills: [solid("#ddeeff")] })])], { fills: [solid("#ffffff")] }),
    layer("28", "Shelf", [layer("29", "Back", [], { fills: [solid("#ddeeff")] }), text("30", "Rail")], { box: { w: 400, h: 40 }, props: { State: "Hover" }, fills: [solid("#eeeeee")] }),
    layer("25", "Field", [layer("26", "Hint", [layer("27", "Ring", [], { props: { State: "Focus" }, fills: [solid("#ddeeff")] })])], { fills: [solid("#ffffff")] }),
    { type: "VECTOR", name: "Up", id: "80:18", box: { w: 24, h: 24 }, asset: "assets/up.svg" },
    { type: "VECTOR", name: "Up Pale", id: "80:19", box: { w: 24, h: 24 }, asset: "assets/up.svg", opacity: 0.4 },
    layer("20", "Tick Box", [{ type: "RECTANGLE", name: "Tick", id: "80:21", box: { w: 16, h: 16 } }]),
  ] }] }));
fs.writeFileSync(screen.replace(/\.json$/, ".assets.json"), JSON.stringify({ files: [{ file: "assets/up.svg", node: "80:18" }] }));

// ---- the builds: `s` a style per id, `w` an untagged wrapper's style around it, `a` more attributes; the body by default
interface Build { s?: Record<string, string>; w?: Record<string, string>; untag?: string[]; css?: string; script?: string; inner?: string; around?: string; panelText?: string }
const page = (b: Build): string => {
  const put = (id: string, body: string, style = "", tag = "div", attrs = ""): string => {
    const el = `<${tag}${b.untag?.includes(id) ? "" : ` data-dt-node="80:${id}"`} class="n${id}" ${attrs} style="${style};${b.s?.[id] ?? ""}">${body}</${tag}>`;
    return b.w?.[id] !== undefined ? `<div class="w${id}" style="${b.w[id]}">${el}</div>` : el;
  };
  const p = (id: string, words: string): string => put(id, words, "", "p");
  const img = (id: string, style = ""): string => put(id, "", `display:block;width:24px;height:24px;${style}`, "img", 'src="/up.svg"');
  return `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:"${FAMILY}";src:url(/reed.ttf)}
body{margin:0}p{margin:0;font:400 16px/20px "${FAMILY}";color:#123}.n12:hover{background:#eee}${b.css ?? ""}</style>
<div style="${b.around ?? ""}">${put("1", `
${put("2", (b.w?.both !== undefined ? `<section style="${b.w.both}">` : "") + p("3", b.inner ?? "Heron") + p("4", "Curlew") + (b.w?.both !== undefined ? "</section>" : ""))}
${put("5", put("6", p("7", "Snipe"), "width:400px;height:20px;background:#def") + p("8", "Teal"), "opacity:.5")}
${put("9", "", "height:20px;background:linear-gradient(#123,#def)")}
${put("10", p("11", "Wigeon"), "width:400px;height:20px;background:#def;opacity:.5")}
${put("12", put("13", p("14", "Edit")), "width:400px;height:20px")}
${put("15", put("16", p("17", "Plover")))}
${put("22", put("23", put("24", "", "width:400px;height:20px;background:#def")), "width:400px;height:20px;background:#fff")}
${put("28", put("29", "", "width:400px;height:20px;background:#def") + p("30", "Rail"), "width:400px;height:40px;background:#eee")}
${put("25", put("26", put("27", "", "width:400px;height:20px;background:#def", "div", "tabindex=0")), "width:400px;height:20px;background:#fff")}
${img("18")}${img("19", "opacity:.4")}
<label style="position:absolute;left:300px;top:320px">${put("20", put("21", "", "position:absolute;width:16px;height:16px;margin:0;opacity:0", "input", 'type="checkbox"') + '<i style="display:block;width:16px;height:16px;background:#123"></i>')}</label>
`, "width:400px;height:360px;background:#fff")}</div>${b.script ? `<script>${b.script}</script>` : ""}`;
};
const FADE = "@keyframes in{from{opacity:0}to{opacity:1}}";
const BUILDS: Record<string, Build> = {
  // ---- right pages
  right: {},
  untagged: { untag: ["2", "5", "9", "13", "15", "16"] },
  // the design's 50% on a wrapper of the page's; on each layer in the group; on a painted layer's wrapper; on an asset's
  onWrapper: { s: { 5: "opacity:1", 10: "opacity:1", 19: "opacity:1" }, w: { 5: "opacity:.5", 10: "opacity:.5", 19: "opacity:.4" } },
  onEach: { s: { 5: "opacity:1", 6: "opacity:.5", 8: "opacity:.5" } },
  inFile: { s: { 19: "opacity:1" } },
  fadesIn: { css: FADE, s: { 2: "opacity:0;animation:in .4s .2s forwards" }, w: { 15: "opacity:0;animation:in .3s both" } },
  // a transition still running when measured: where it ends
  transition: { css: ".w15{opacity:.3;transition:opacity 60s}.w15.on{opacity:1}", w: { 15: "" }, script: "const w=document.querySelector('.w15');getComputedStyle(w).opacity;w.classList.add('on')" },
  // the row's tools show on hover only, through a wrapper
  hover: { css: ".w14{opacity:0;transition:opacity 5s}.n12:hover .w14{opacity:1}", w: { 14: "" } },
  // the design's own group, tagged, shows on hover or focus only
  reveals: { css: ".n23{opacity:0}.n22:hover .n23{opacity:1}.n26{opacity:.6}.n26:focus-within{opacity:1}" },
  // a text built inside the background drawn beside it, both shown on hover
  backdrop: { css: ".n29{opacity:0}.n28:hover .n29{opacity:1}", script: "document.querySelector('.n29').append(document.querySelector('.n30'))" },
  // the page's own animations: a pulse that never ends, a fade played backwards
  pulse: { w: { 2: "", 15: "" }, script: "document.querySelector('.w2').animate([{opacity:1},{opacity:.4}],{duration:900,iterations:Infinity,direction:'alternate'});document.querySelector('.w15').animate([{opacity:1},{opacity:.2}],{duration:60000,direction:'reverse',fill:'both'})" },
  // painted in the top layer: nothing around it fades it
  popover: { css: ".n2{border:0;padding:0;margin:0;background:none;inset:0 auto auto 0;width:400px}", w: { 2: "opacity:.3" }, script: "const e=document.querySelector('.n2');e.popover='manual';e.showPopover()" },
  // (the modal dialog covers the row, so its hover state is not read)
  dialog: { w: { 15: "opacity:.3" }, script: "const o=document.querySelector('.n15'),d=document.createElement('dialog');o.replaceWith(d);d.append(o);d.showModal()" },
  contents: { w: { 2: "display:contents;opacity:.3", 15: "display:contents;opacity:.3" } },
  // ---- wrong pages
  revealsHalf: { css: ".n23{opacity:0}.n22:hover .n23{opacity:.5}" },
  backdropHalf: { s: { 29: "opacity:.5" }, script: "document.querySelector('.n29').append(document.querySelector('.n30'))" },
  // an opaque layer built inside one the design fades beside it: a painted one, a group without a row
  astray: { script: "document.querySelector('.n10').append(document.querySelector('.n17'))" },
  astrayGroup: { script: "document.querySelector('.n5').append(document.querySelector('.n17'))" },
  // …the layer in it drawn on hover; the 50% on a wrapper around the painted one
  astrayHover: { script: "document.querySelector('.n10').append(document.querySelector('.n24'))" },
  astrayWrapped: { s: { 10: "opacity:1" }, w: { 10: "opacity:.5" }, script: "document.querySelector('.n10').append(document.querySelector('.n17'))" },
  // the design's 50% on a wrapper that also holds the opaque layer beside the group
  tooWide: { s: { 5: "opacity:1" }, script: "const w=document.createElement('div'),a=document.querySelector('.n2'),b=document.querySelector('.n5');w.style.opacity=.5;a.before(w);w.append(a,b)" },
  assetFaint: { s: { 19: "opacity:.05" } },
  group: { s: { 2: "opacity:.5" } },
  groupUntagged: { untag: ["2"], s: { 2: "opacity:.5" } },
  added: { w: { both: "opacity:.5" } },
  addedAround: { w: { 6: "opacity:.5" } },
  leaf: { s: { 9: "opacity:.5" } },
  leafGone: { s: { 9: "opacity:0" } },
  notFaded: { s: { 5: "opacity:1" } },
  notFadedUntagged: { untag: ["5"], s: { 5: "opacity:1" } },
  tooFaint: { untag: ["5"], s: { 5: "opacity:.2" } },
  nested: { untag: ["15", "16"], s: { 15: "opacity:.5" }, w: { 17: "opacity:.8" } },
  // the design's 50% right, on an untagged element, and one more wrapper inside it
  oneMore: { untag: ["5"], w: { 7: "opacity:.6" } },
  inText: { inner: '<span style="opacity:.5">Heron</span>' },
  hoverHalf: { css: ".w14{opacity:0}.n12:hover .w14{opacity:.5}", w: { 14: "" } },
  aroundFrame: { around: "opacity:.5" },
  asset: { s: { 18: "opacity:.5" } },
  assetWrapped: { w: { 18: "opacity:.5" } },
  control: { w: { 20: "opacity:.5" } },
  shadow: { w: { 15: "" }, script: "const w=document.querySelector('.w15');w.attachShadow({mode:'open'}).innerHTML='<div style=\"opacity:.5\"><slot></slot></div>'" },
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://x");
  if (u.pathname === "/up.svg") { res.writeHead(200, { "content-type": "image/svg+xml" }); res.end(ICON); return; }
  if (u.pathname === "/reed.ttf") { res.writeHead(200, { "content-type": "font/ttf" }); res.end(boxFont(FAMILY)); return; }
  const b = u.pathname === "/" ? BUILDS[u.searchParams.get("v") ?? ""] : undefined;
  if (!b) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page(b));
});
await new Promise<void>((r) => { server.listen(0, "127.0.0.1", r); });
const port = (server.address() as AddressInfo).port;
const finish = (): void => { server.closeAllConnections(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); };

console.log("see-through wrappers — the built bundles in a real chromium:");
const ex = runSync(process.execPath, [VS, "--expect", screen, "--out", verifyDir], { cwd: tmp });
if (ex.status !== 0) console.log(ex.stderr);
const expected = path.join(verifyDir, "Marsh_Card__80_1.expected.json");
interface Row { nodeId: string; field: string; expected: unknown; actual: unknown; note: string }
interface Judged { ran: boolean; deltas: Row[]; notMeasured: string[]; gaps: number }
const list = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter(isJsonObject) : []);
const judge = async (v: string): Promise<Judged | number> => {
  const dir = path.join(verifyDir, v), exp = path.join(dir, path.basename(expected));
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(expected, exp);
  const run = await runNode(tmp, PROBE, ["--expected", exp, "--url", `http://127.0.0.1:${port}/?v=${v}`, "--out", dir + path.sep, "--project", ROOT, "--ready", "none"], 0, { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" });
  if (run.status !== 0) { console.log(run.stderr); return run.status ?? 1; }
  runSync(process.execPath, [VS, "--compare", exp, exp.replace(".expected.", ".measured."), "--out", dir], { cwd: tmp });
  const r = readJsonOrNull(exp.replace(".expected.", ".report."), isJsonObject);
  return { ran: r !== null, deltas: list(r?.deltas).map((d) => ({ nodeId: String(d.nodeId), field: String(d.field), expected: d.expected, actual: d.actual, note: String(d.note) })),
    notMeasured: list(r?.notMeasured).map((n) => String(n.nodeId)), gaps: list(r?.fieldsNotMeasured).length };
};
const q = limit(poolSize());
const all = await Promise.all(Object.keys(BUILDS).map(async (v) => [v, await q(() => judge(v))] as const));
if (all.some(([, r]) => r === 3)) {
  if (process.env.CI !== "true") { console.log("SKIPPED (the renderer is unavailable: verify-probe exited 3)"); finish(); process.exit(0); }
  check("the renderer is available in CI", false);
}
const NONE: Judged = { ran: false, deltas: [], notMeasured: [], gaps: 0 };
const got = new Map(all.map(([v, r]) => [v, typeof r === "number" ? NONE : r]));
const of = (v: string): Judged => got.get(v) ?? NONE;
const found = (v: string): string => of(v).deltas.map((d) => `${d.nodeId.slice(3)} ${d.field} ${String(d.expected)}→${String(d.actual)}`).join(", ");
for (const v of Object.keys(BUILDS)) console.log(`  ${v}: ${found(v) || "no delta"} · not measured ${of(v).notMeasured.join(" ") || "none"} · unread fields ${of(v).gaps}`);
const clean = (v: string): boolean => { const r = of(v); return r.ran && r.deltas.length + r.notMeasured.length + r.gaps === 0; };
const one = (v: string, want: string): boolean => found(v) === want && of(v).notMeasured.length === 0;

check("the right page, its wrappers tagged or not: nothing against it", clean("right") && clean("untagged"));
check("the design's 50% on a wrapper the page adds, or on each layer of the faded group: as designed", clean("onWrapper") && clean("onEach"));
check("an asset the design fades, built from its file alone (which may hold the opacity): not a finding", clean("inFile"));
check("a finished fade-in, and a transition still running (read where it ends)", clean("fadesIn") && clean("transition"));
check("a wrapper that shows its layer on hover only", clean("hover"));
check("a popover and a modal dialog are painted above the faded box they sit in; display: contents fades nothing", ["popover", "contents"].every(clean) && of("dialog").ran && of("dialog").deltas.length === 0);
check("a faded wrapper with no row: one finding, on it, tagged or not", one("group", "2 opacity 1→0.5") && of("groupUntagged").deltas.length === 1 && found("groupUntagged") === "3 opacity (inherited) 1→0.5");
check("a faded wrapper the page adds around two texts: one finding, on the first, naming the element", one("added", "3 opacity (inherited) 1→0.5") && /and 1 more.*<section> at opacity 0\.5/.test(of("added").deltas[0]?.note ?? ""));
check("…around a layer in the design's own faded group: only what the page adds", one("addedAround", "6 opacity (inherited) 1→0.5") && one("oneMore", "7 opacity (inherited) 1→0.6"));
check("a layer with nothing else to compare (a gradient) at 50%, or not showing at all", one("leaf", "9 opacity 1→0.5") && one("leafGone", "9 opacity 1→0"));
check("a group the design fades, built opaque or too faint: one finding, on the group", one("notFaded", "5 opacity 0.5→1") && one("notFadedUntagged", "5 opacity 0.5→1") && one("tooFaint", "5 opacity 0.5→0.2"));
check("two untagged wrappers in one another: one finding, their product", one("nested", "17 opacity (inherited) 1→0.4"));
check("the element inside a text that holds its characters", one("inText", "3 opacity (inherited) 1→0.5"));
check("a wrapper at 50% in the hover state its layer is drawn in", one("hoverHalf", "14 opacity (inherited) 1→0.5"));
check("a faded element around the whole frame; one in a shadow root", one("aroundFrame", "1 opacity (inherited) 1→0.5") && one("shadow", "15 opacity (inherited) 1→0.5"));
check("an image layer at 50%, itself or by a wrapper", one("asset", "18 opacity 1→0.5") && one("assetWrapped", "18 opacity (inherited) 1→0.5"));
check("a wrapper around a native control: the wrapper, never the control at opacity 0", one("control", "20 opacity (inherited) 1→0.5"));
check("a group that shows on hover or focus only is judged in that state: clean, and one finding when it is half faded there", clean("reveals") && one("revealsHalf", "23 opacity 1→0.5"));
check("a text built inside the background drawn beside it: clean when both show on hover, one finding when that is faded", clean("backdrop") && one("backdropHalf", "29 opacity 1→0.5"));
check("an endless pulse, and an animation played backwards: not a finding", clean("pulse"));
check("an opaque layer built inside a faded one that is right itself: one finding, on the layer", found("astray") === "17 opacity (inherited) 1→0.5" && found("astrayGroup") === "17 opacity (inherited) 1→0.5"
  && found("astrayHover") === "24 opacity (inherited) 1→0.5" && found("astrayWrapped") === "17 opacity (inherited) 1→0.5");
check("a page wrapper that holds the design's faded group and the opaque one beside it: one finding, on that one", one("tooWide", "2 opacity (inherited) 1→0.5"));
check("an asset the design fades, built much fainter", one("assetFaint", "19 opacity 0.4→0.05"));
finish();
report();

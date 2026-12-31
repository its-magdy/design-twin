// End-to-end tests for right pages the verify step used to report as wrong (#282): the BUILT verify-probe.js in a real chromium
// between the real `verify-screen --expect` and `--compare`, on one invented screen built several times. Every right page has a
// wrong one beside it that must still be caught — a check that stops crying wolf must not stop looking.
//
// needs the repo's devDependency playwright (+ chromium). Locally an unavailable renderer prints SKIPPED; in CI (CI=true) that
// is a failure.  Run with:  bun test/verify-correct-e2e.test.ts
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
const SCRIPTS = path.join(ROOT, "claude-plugin", "scripts");
const PROBE = path.join(SCRIPTS, "verify-probe.js"), VS = path.join(SCRIPTS, "verify-screen.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dt-correct-e2e-"));
const FAMILY = "Kelp Sans"; // (every glyph a box with a side bearing of 5% of the font size on both sides)

// ---- the design
type Node = Record<string, unknown>;
const solid = (color: string): Node => ({ type: "solid", color });
const text = (id: string, words: string, extra: Node = {}, size = 16): Node => ({ type: "TEXT", name: words, id, text: words, widthMode: "fill", fills: [solid("#112233")],
  font: { family: FAMILY, size, weight: "Regular", weightValue: 400, lineHeight: { value: size === 60 ? 60 : 20, unit: "px" }, color: "#112233" }, ...extra });
const frame = (id: string, name: string, w: number, h: number, extra: Node = {}): Node => ({ type: "FRAME", name, id, box: { w, h }, ...extra });
const line = (weights: Node): Node => ({ strokes: { colors: ["#445566"], weights, align: "inside" } });
const cell = (id: string, extra: Node = {}): Node => frame(id, `Cell ${id}`, 100, 30, extra);
const exportDir = path.join(tmp, "design", "export"), verifyDir = path.join(tmp, "design", "verify");
const pageDir = path.join(exportDir, "pages", "Quay");
for (const d of [pageDir, verifyDir]) fs.mkdirSync(d, { recursive: true });
const write = (name: string, id: string, nodes: Node[]): string => {
  const file = path.join(pageDir, `${name.replace(/ /g, "_")}__${id.replace(":", "_")}.json`);
  fs.writeFileSync(file, JSON.stringify({ exportedAt: "2026-12-24T00:00:00Z", screen: name, page: "Quay", pageId: "9:0", nodeId: id, sourceFile: "Quay", nodes }));
  return file;
};
const board = write("Quay Board", "70:1", [frame("70:1", "Quay Board", 600, 600, { box: { w: 600, h: 600, x: 0, y: 0 }, fills: [solid("#ffffff")], children: [
  // a title in a box wider than its words, in a parent that places it: only the ink's start is known (32 + 5% of 60)
  text("70:2", "Harbour", { box: { w: 400, h: 60 }, renderBox: { x: 35, y: 8, w: 246, h: 42 } }, 60),
  frame("70:3", "Notice", 300, 40, { fills: [solid("#ddeeff")], children: [text("70:4", "Ferry at noon")] }),
  frame("70:5", "Covered", 80, 20, { fills: [solid("#ff0000"), solid("#223344")] }),
  frame("70:6", "Veiled", 80, 20, { fills: [solid("#ffffff"), solid("#00000080")] }),
  { type: "VECTOR", name: "Buoy", id: "70:7", box: { w: 24, h: 24 }, fills: [solid("#112233")] },
  // the rows have the lines, and one column line on a cell
  // a container that paints nothing, with a stroke the design has fully transparent
  frame("70:30", "Group", 200, 20, { layout: { display: "flex", flexDirection: "row", gap: 8 }, children: [frame("70:31", "Tab", 80, 20, { fills: [solid("#ddeeff")], strokes: { colors: ["#00000000"], weights: { bottom: 2 }, align: "inside" } }), frame("70:32", "Tab", 80, 20, { fills: [solid("#ddeeff")] })] }),
  frame("70:10", "By Row", 200, 60, { children: [
    frame("70:11", "Row A", 200, 30, { ...line({ bottom: 1 }), children: [cell("70:12", line({ right: 1 })), cell("70:13")] }),
    frame("70:14", "Row B", 200, 30, { children: [cell("70:15"), cell("70:16")] }) ] }),
  // the cells have the lines
  frame("70:20", "By Cell", 200, 60, { children: [
    frame("70:21", "Row C", 200, 30, { children: [cell("70:22", line({ bottom: 1 })), cell("70:23", line({ bottom: 1 }))] }),
    frame("70:24", "Row D", 200, 30, { children: [cell("70:25", line({ bottom: 1 })), cell("70:26", line({ bottom: 1 }))] }) ] }),
] })]);

// ---- the builds
interface Build { css?: string; panel?: string; title?: string; covered?: string; veiled?: string; icon?: string; rows?: string; cells?: string; untag?: boolean; group?: string; tab?: string; extra?: string }
const LINE = "1px solid #445566";
const table = (cls: string, rows: string[][]): string => `<table class="${cls}">${rows.map(([r = "", a = "", b = ""]) => `<tr data-dt-node="70:${r}"><td data-dt-node="70:${a}"></td><td data-dt-node="70:${b}"></td></tr>`).join("")}</table>`;
const COL = `.rows tr:first-child td:first-child{border-right:${LINE}}`, FADE = "@keyframes in{from{opacity:0}to{opacity:1}}";
const ON_CELLS = `.rows tr:first-child td{border-bottom:${LINE}}`, ON_ROWS = `.cells tr{border-bottom:${LINE}}`;
const page = (b: Build): string => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:"${FAMILY}";src:url(/kelp.ttf)}
body{margin:0}p{margin:0;font:400 16px/20px "${FAMILY}";color:#123}
table{border-collapse:collapse;border-spacing:0;margin-top:10px}td{width:100px;height:30px;padding:0;box-sizing:border-box}
${COL}${b.rows ?? ON_CELLS}${b.cells ?? ON_ROWS}${b.css ?? ""}
</style><div data-dt-node="70:1" style="width:600px;height:600px;background:#fff">
<p data-dt-node="70:2" style="font-size:60px;line-height:60px;margin-left:32px;${b.title ?? ""}">Harbour</p>
<div data-dt-node="70:3" class="panel" style="width:300px;height:40px;background:#def;${b.panel ?? ""}"><p data-dt-node="70:4">Ferry at noon</p></div>
<div data-dt-node="70:5" style="width:80px;height:20px;background:${b.covered ?? "#234"}"></div>
<div data-dt-node="70:6" style="width:80px;height:20px;background:${b.veiled ?? "#7f7f7f"}"></div>
<svg data-dt-node="70:7" width="24" height="24" viewBox="0 0 24 24" style="display:block">${b.icon ?? '<mask id="m"><rect width="24" height="24" fill="#fff"/></mask><clipPath id="c"><path d="M0 0H24V24H0Z"/></clipPath><g mask="url(#m)" clip-path="url(#c)"><path d="M4 4H20V20H4Z" fill="#123"/></g>'}</svg>
<div data-dt-node="70:30" style="display:flex;gap:8px;width:200px;height:20px;${b.group ?? ""}"><div data-dt-node="70:31" style="box-sizing:border-box;width:80px;height:20px;background:#def;border-bottom:2px solid ${b.tab ?? "transparent"}"></div><div data-dt-node="70:32" style="width:80px;height:20px;background:#def"></div></div>
${table("rows", [["11", "12", "13"], ["14", "15", "16"]])}
${b.untag ? table("cells", [["21", "22", "23"], ["24", "25", "26"]]).replace(/<tr data-dt-node="[^"]+"/g, "<tr") : table("cells", [["21", "22", "23"], ["24", "25", "26"]])}
</div>${b.extra ?? ""}`;
const BUILDS: Record<string, Build> = {
  right: {},
  // the same lines, stated by the other part of the table; and in a table with separate borders
  swapped: { rows: `.rows tr:first-child{border-bottom:${LINE}}`, cells: `.cells td{border-bottom:${LINE}}` },
  separate: { rows: `.rows{border-collapse:separate}${ON_CELLS}`, cells: `.cells{border-collapse:separate}.cells td{border-bottom:${LINE}}` },
  untagged: { untag: true },
  grouped: { cells: `.cells tr:first-child{border-bottom:${LINE}}.cells tbody{border-bottom:${LINE}}` },
  // a line below drawn as the next row's top
  nextTop: { cells: `.cells tr{border-bottom:${LINE}}.cells tr+tr{border-top:${LINE}}` },
  // entrances
  fades: { css: FADE, panel: "opacity:0;animation:in .4s .2s forwards" },
  both: { css: FADE, panel: "animation:in .4s 1.5s both" },
  slides: { css: "@keyframes up{from{opacity:0;transform:translateY(40px)}}", panel: "animation:up 1s both" },
  onEnd: { css: FADE, panel: "opacity:0;animation:in .3s", extra: "<script>document.querySelector('.panel').addEventListener('animationend',(e)=>{e.target.style.opacity=1})</script>" },
  delayed: { css: FADE, panel: "opacity:0;animation:in .5s 3s forwards" },
  revealed: { css: `${FADE}.panel{opacity:0}.seen{animation:in .4s forwards}`, extra: "<script>new IntersectionObserver((es)=>{for(const e of es)if(e.isIntersecting)e.target.classList.add('seen')}).observe(document.querySelector('.panel'))</script>" },
  // animations that never come to rest: the element's own style is the design's
  endless: { css: "@keyframes bob{from{opacity:1}to{opacity:.2;transform:translateX(50px)}}", panel: "animation:bob 1s infinite alternate both" },
  leaves: { css: "@keyframes out{to{opacity:0}}", panel: "animation:out .3s 4s forwards" },
  scrolled: { css: "@keyframes shrink{from{width:300px}to{width:100px}}", panel: "animation:shrink linear both;animation-timeline:scroll()", extra: '<div style="height:3000px"></div>' },
  // a timer bar whose end turns the panel over: 5 s, so the first panel is what a visitor (and the design) sees
  timer: { css: "@keyframes bar{from{width:0}to{width:100px}}.bar{height:2px;animation:bar 5s linear forwards}", extra: "<div class=bar></div><script>document.querySelector('.bar').addEventListener('animationend',()=>{document.querySelector('.panel').style.background='red'})</script>" },
  layered: { veiled: "linear-gradient(#00000080,#00000080),#fff" },
  // the table's own border on its outer edge, where the last cells have the line
  onTable: { cells: `.cells{border-bottom:${LINE}}.cells tr:first-child{border-bottom:${LINE}}` },
  shadow: { panel: "background:none", extra: `<script>document.querySelector('.panel').outerHTML='<x-n></x-n>';const n=document.querySelector('x-n'),r=n.attachShadow({mode:'open'});r.innerHTML='<style>${FADE}:host{display:block;width:300px;height:40px;background:#def;animation:in 60s 1s both}</style><slot></slot>';n.dataset.dtNode='70:3';n.innerHTML='<p data-dt-node="70:4">Ferry at noon</p>'</script>` },
  longEntrance: { css: FADE, panel: "opacity:0;animation:in 3s", extra: "<script>document.querySelector('.panel').addEventListener('animationend',(e)=>{e.target.style.opacity=1})</script>" },
  veilInside: { veiled: "#fff", css: "[data-dt-node='70:6'] i{display:block;height:20px;background:#00000080}", extra: "<script>document.querySelector('[data-dt-node=\"70:6\"]').innerHTML='<b style=\"display:block\"><i></i></b>'</script>" },
  longSlide: { css: "@keyframes go{from{transform:translateX(-300px)}to{transform:translateX(0)}}", panel: "transform:translateX(-300px);animation:go 3s", extra: "<script>document.querySelector('.panel').addEventListener('animationend',(e)=>{e.target.style.transform='none'})</script>" },
  // a 3 s fade-out played backwards from its own keyframes: what comes after it is not on the page yet
  longLeave: { css: FADE, panel: "animation:in 3s reverse", extra: "<script>document.querySelector('.panel').addEventListener('animationend',(e)=>{e.target.remove()})</script>" },
  halfSlide: { css: ".panel{position:relative;left:150px;transform:translateX(-140%)}@keyframes go{from{transform:translateX(-140%)}to{transform:translateX(-50%)}}", panel: "animation:go 3s", extra: "<script>document.querySelector('.panel').addEventListener('animationend',(e)=>{e.target.style.transform='translateX(-50%)'})</script>" },
  altLeave: { css: FADE, panel: "animation:in 3s alternate-reverse", extra: "<script>document.querySelector('.panel').addEventListener('animationend',(e)=>{e.target.remove()})</script>" },
  groupFades: { css: FADE, group: "opacity:0;animation:in .4s forwards" },
  // ---- wrong pages
  groupHalf: { css: "@keyframes half{from{opacity:0}to{opacity:.5}}", group: "opacity:0;animation:half .4s forwards" },
  tabLine: { tab: "#112233" },
  parkedVeil: { veiled: "#fff;overflow:hidden", extra: "<script>document.querySelector('[data-dt-node=\"70:6\"]').innerHTML='<b style=\"display:block;height:20px;margin-left:90px;width:80px;background:#00000080\"></b>'</script>" },
  clearVeil: { veiled: "linear-gradient(#0000,rgba(0,0,0,0)),#fff" },
  tableThick: { cells: `${ON_ROWS}.cells{border-bottom:8px solid #445566}` },
  tableHidden: { cells: `${ON_ROWS}.cells{border-bottom-style:hidden}` },
  bareVeil: { veiled: "#fff" },
  gap: { rows: `${ON_CELLS}`, extra: "<script>const a=document.querySelector('[data-dt-node=\"70:12\"]');a.rowSpan=2;document.querySelector('[data-dt-node=\"70:15\"]').remove()</script>" },
  noLines: { rows: "", cells: "" },
  rowOnly: { rows: `.rows{border-collapse:separate}.rows tr:first-child{border-bottom:${LINE}}` }, // a separate table draws no row border
  undesigned: { cells: `${ON_ROWS}.cells tr:first-child{border-top:2px solid #445566}` },
  undesignedUntagged: { untag: true, cells: `${ON_ROWS}.cells tr:first-child{border-top:2px solid #445566}` },
  thick: { cells: ".cells tr{border-bottom:3px solid #445566}" },
  lineColour: { cells: ".cells tr{border-bottom:1px solid #ff0000}" },
  halfFade: { css: "@keyframes half{from{opacity:0}to{opacity:.5}}", panel: "opacity:0;animation:half .4s forwards" },
  fadesOut: { css: "@keyframes out{to{opacity:0}}", panel: "animation:out .4s forwards" },
  offset: { css: "@keyframes off{to{width:260px}}", panel: "animation:off .4s forwards" },
  titleOff: { title: "margin-left:40px" },
  titleOffLeft: { title: "margin-left:29px" },
  titleWide: { title: "letter-spacing:2px" },
  bottomPaint: { covered: "#f00", veiled: "#000" },
  iconColour: { icon: '<mask id="m"><rect width="24" height="24" fill="#123"/></mask><g mask="url(#m)"><path d="M4 4H20V20H4Z" fill="#f00"/></g>' },
};

// ---- the behaviour screen: dialogs, a tab list, a radio group, a field whose wrapper has the ring
const click = (destinationId?: string): Node => ({ reactions: [{ trigger: "on_click", actions: [destinationId === undefined ? { type: "back" } : { type: "node", destinationId, destination: "Berth Form", navigation: "overlay" }] }] });
const pier = write("Pier", "71:1", [frame("71:1", "Pier", 600, 500, { box: { w: 600, h: 500, x: 0, y: 0 }, fills: [solid("#ffffff")], children: [
  frame("71:2", "Open", 80, 30, { fills: [solid("#ddeeff")], ...click("71:60") }),
  ...["71:3", "71:4", "71:5", "71:6"].map((id) => frame(id, `Choice ${id}`, 80, 30, { fills: [solid("#ddeeff")], ...click() })),
] })]);
write("Berth Form", "71:60", [frame("71:60", "Berth Form", 300, 200, { box: { w: 300, h: 200, x: 900, y: 0 }, fills: [solid("#ffffff")], overlay: { position: "center", closeOnClickOutside: true, background: "#00000066" } })]);
interface Pier { arrows?: boolean; radioName?: string; ring?: string; focusAfter?: number; tip?: boolean; tipEats?: boolean; popup?: boolean; escape?: boolean; menu?: boolean; otherForm?: boolean }
const pierPage = (b: Pier): string => `<!doctype html><meta charset="utf-8"><title>Pier</title><style>body{margin:0}button,label{display:inline-block;width:80px;height:30px;background:#def;border:0;padding:0}
:focus-visible{outline:2px solid #06c}.field input:focus-visible{outline:none}.field{display:inline-block;padding:20px;border:1px solid #888}${b.ring ?? ".field:focus-within{box-shadow:0 0 0 3px #06c}"}
[role=dialog]{position:fixed;left:150px;top:150px;width:300px;height:200px;background:#fff}[hidden]{display:none!important}.pop{position:absolute;top:100px;left:0;width:90px;height:40px;background:#eee}</style>
<main data-dt-node="71:1" style="width:600px;height:500px;background:#fff">
<button data-dt-node="71:2" id="open">Open</button>
<div role="tablist" aria-label="Tides"><button role="tab" data-dt-node="71:3" aria-selected="true">High</button><button role="tab" data-dt-node="71:4" aria-selected="false" tabindex="-1">Low</button></div>
<form><label data-dt-node="71:5"><input type="radio" name="side" checked>Port</label><label data-dt-node="71:6"><input type="radio" name="${b.radioName ?? "side"}" ${b.radioName === undefined && !b.otherForm ? "" : 'tabindex="-1"'} ${b.otherForm ? 'form="aft"' : ""}>Starboard</label></form><form id="aft"></form>
<div class="field"><div class="inner" style="padding:15px"><input aria-label="Ship"><button type="button" aria-label="Clear" style="width:20px"></button></div></div>
<div id="scrim" hidden style="position:fixed;inset:0;background:#0006"></div>
<div id="dlg" role="dialog" aria-modal="true" aria-label="Berth" data-dt-node="71:60" hidden><button id="close">Close</button>
<button id="more" aria-expanded="false" aria-controls="region" style="width:60px">More</button><div id="region" hidden ${b.popup ? 'class="pop"' : ""}>Depth <span style="position:absolute">4 m</span></div>${b.menu ? '<button aria-expanded="false" style="width:20px">?</button><button id="opts" aria-expanded="false" style="width:60px">Options</button><div id="list" class="pop" hidden>Deck</div>' : ""}</div>
<div id="tip" role="tooltip" hidden style="position:fixed;top:0;left:0">Close it</div></main>
<script>const $=(s)=>document.querySelector(s),dlg=$('#dlg'),tip=$('#tip'),show=(on)=>{dlg.hidden=$('#scrim').hidden=!on;tip.hidden=!on||${b.tip !== true};$('#more').setAttribute('aria-expanded','false');$('#region').hidden=true;if(on)setTimeout(()=>$('#close').focus(),${b.focusAfter ?? 0});else $('#open').focus()};
$('#opts')?.addEventListener('click',(e)=>{e.target.setAttribute('aria-expanded','true');$('#list').hidden=false});$('#open').onclick=()=>show(true);$('#close').onclick=$('#scrim').onclick=()=>show(false);
$('#more').onclick=(e)=>{const on=e.target.getAttribute('aria-expanded')!=='true';e.target.setAttribute('aria-expanded',on);$('#region').hidden=!on};
addEventListener('keydown',(e)=>{if(dlg.hidden)return;if(e.key==='Escape'){if(!tip.hidden){tip.hidden=true;return}${b.escape === false ? "return;" : ""}show(false)}
if(e.key==='Tab'){const f=[...dlg.querySelectorAll('button')],i=f.indexOf(document.activeElement);e.preventDefault();f[(i+(e.shiftKey?-1:1)+f.length)%f.length].focus()}});
${b.arrows === false ? "" : "$('[role=tablist]').addEventListener('keydown',(e)=>{if(e.key!=='ArrowRight')return;const t=[...e.currentTarget.children];const n=t[(t.indexOf(document.activeElement)+1)%t.length];for(const x of t)x.tabIndex=x===n?0:-1;n.focus()});"}</script>`;
const PIERS: Record<string, Pier> = {
  pierRight: { focusAfter: 150, tip: true },
  pierWrong: { arrows: false, radioName: "other", ring: "", focusAfter: 60_000, tip: true, escape: false, popup: true },
  // the inner wrapper changes a colour nothing draws, the outer one has the ring; an accordion, then a popup that says nothing
  pierLater: { menu: true, otherForm: true, ring: ".inner:focus-within{outline-color:red}.field:focus-within{box-shadow:0 0 0 3px #06c}" },
  // …and the other way round: the outer wrapper changes the undrawn colour, the inner one draws the ring
  pierInner: { ring: ".field:focus-within{outline-color:red}.inner:focus-within{box-shadow:0 0 0 3px #06c}" },
  // a menu over the dialog whose Escape closes the dialog with it
  pierPopup: { popup: true, ring: ".field:focus-within{outline-color:red}" },
};

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://x");
  if (u.pathname === "/kelp.ttf") { res.writeHead(200, { "content-type": "font/ttf" }); res.end(boxFont(FAMILY)); return; }
  const v = u.searchParams.get("v") ?? "", b = u.pathname === "/" ? BUILDS[v] : undefined, p = u.pathname === "/" ? PIERS[v] : undefined;
  if (!b && !p) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(b ? page(b) : p ? pierPage(p) : "");
});
await new Promise<void>((r) => { server.listen(0, "127.0.0.1", r); });
const port = (server.address() as AddressInfo).port;
const finish = (): void => { server.closeAllConnections(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); };

console.log("right pages verify used to report as wrong — the built bundles in a real chromium:");
const expect = (screen: string): string => {
  const ex = runSync(process.execPath, [VS, "--expect", screen, "--out", verifyDir], { cwd: tmp });
  if (ex.status !== 0) console.log(ex.stderr);
  return path.join(verifyDir, path.basename(screen).replace(/\.json$/, ".expected.json"));
};
const boardExp = expect(board), pierExp = expect(pier);
interface Row { nodeId: string; field: string; expected: unknown; actual: unknown }
interface Beh { id: string; status: string; nodeId: string; variant: string; detail: string }
interface Judged { ran: boolean; deltas: Row[]; notMeasured: Row[]; unverifiable: Row[]; gaps: number; behaviour: Beh[] }
const list = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter(isJsonObject) : []);
const rowsOf = (v: unknown): Row[] => list(v).map((r) => ({ nodeId: String(r.nodeId), field: String(r.field), expected: r.expected, actual: r.actual }));
const judge = async (v: string): Promise<Judged | number> => {
  const beh = v in PIERS, from = beh ? pierExp : boardExp, dir = path.join(verifyDir, v), exp = path.join(dir, path.basename(from));
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(from, exp);
  const env = beh ? process.env : { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" };
  const run = await runNode(tmp, PROBE, ["--expected", exp, "--url", `http://127.0.0.1:${port}/?v=${v}`, "--out", dir + path.sep, "--project", ROOT, "--ready", "none", ...(beh ? [] : ["--behaviour", "off"])], 0, env);
  if (run.status !== 0) { console.log(run.stderr); return run.status ?? 1; }
  const measured = exp.replace(".expected.", ".measured.");
  runSync(process.execPath, [VS, "--compare", exp, measured, "--out", dir], { cwd: tmp });
  const r = readJsonOrNull(exp.replace(".expected.", ".report."), isJsonObject), m = readJsonOrNull(measured, isJsonObject);
  const b = isJsonObject(m?.behaviour) ? m.behaviour : {};
  return { ran: r !== null, deltas: rowsOf(r?.deltas), notMeasured: rowsOf(r?.notMeasured), unverifiable: rowsOf(r?.unverifiable), gaps: list(r?.fieldsNotMeasured).length,
    behaviour: list(b.checks).map((c) => ({ id: String(c.id), status: String(c.status), nodeId: String(c.nodeId), variant: String(c.variant), detail: String(c.detail) })) };
};
const q = limit(poolSize());
const all = await Promise.all([...Object.keys(BUILDS), ...Object.keys(PIERS)].map(async (v) => [v, await q(() => judge(v))] as const));
if (all.some(([, r]) => r === 3)) {
  if (process.env.CI !== "true") { console.log("SKIPPED (the renderer is unavailable: verify-probe exited 3)"); finish(); process.exit(0); }
  check("the renderer is available in CI", false);
}
const NONE: Judged = { ran: false, deltas: [], notMeasured: [], unverifiable: [], gaps: 0, behaviour: [] };
const got = Object.fromEntries(all.map(([v, r]) => [v, typeof r === "number" ? NONE : r]));
const of = (v: string): Judged => got[v] ?? NONE;
const found = (v: string): string => of(v).deltas.map((d) => `${d.nodeId.slice(3)} ${d.field} ${String(d.expected)}→${String(d.actual)}`).join(", ");
for (const v of Object.keys(BUILDS)) console.log(`  ${v}: ${found(v) || "no delta"} · not measured ${of(v).notMeasured.map((d) => d.nodeId).join(" ") || "none"} · by eye ${of(v).unverifiable.map((d) => `${d.nodeId} ${d.field}`).join(", ") || "none"} · unread fields ${of(v).gaps}`);
const clean = (v: string): boolean => { const r = of(v); return r.ran && r.deltas.length + r.notMeasured.length + r.unverifiable.length + r.gaps === 0; };
const only = (v: string, want: string[]): boolean => { const g = [...new Set(of(v).deltas.map((d) => `${d.nodeId.slice(3)} ${d.field}`))].sort().join("; "); return g === [...want].sort().join("; "); };

check("the right page: nothing against it (a large title by its ink, stacked fills, an icon behind a mask, lines drawn by the other part of a table)", clean("right"));
check("…the same lines stated by the part the design has them on, and in a table with separate borders", clean("swapped") && clean("separate"));
check("…on rows that carry no tag; on a row group; as the next row's top", ["untagged", "grouped", "nextTop"].every(clean));
check("…an entrance with `forwards` or `both`, delayed, from a class added on scroll, or finished by its animationend", ["fades", "groupFades", "both", "slides", "onEnd", "delayed", "revealed"].every(clean));
check("…an animation that never rests (endless, scroll-driven) or leaves later: the element's own style", ["endless", "leaves", "scrolled"].every(clean));
check("…a 5 s timer bar does not turn the page over at once", clean("timer"));
check("…a see-through fill on another, built as a layer of its own", clean("layered"));
check("…a line the table's own border draws; an entrance in a shadow root; a 3 s entrance whose animationend shows the layer", ["onTable", "shadow", "longEntrance", "longSlide", "longLeave", "halfSlide", "altLeave", "veilInside"].every(clean));
const lastCells = (v: string, px: number): boolean => ["70:25", "70:26"].every((id) => of(v).deltas.some((d) => d.nodeId === id && d.field === "border-width (bottom)" && d.actual === px));
check("a table border that is wider than the last cells' line, or hides it: a delta on them", lastCells("tableThick", 8) && lastCells("tableHidden", 0));
check("a fill list built without its see-through layer: a delta", only("bareVeil", ["6 background"]) && only("clearVeil", ["6 background"]) && only("parkedVeil", ["6 background"]));
check("a cell that spans the row's line leaves a gap in it: a delta on the row", of("gap").deltas.some((d) => d.nodeId === "70:11" && d.field === "border-width (bottom)" && d.actual === 0));
check("a table with no lines: a delta on the row and on every cell that has one", only("noLines", ["11 border-width (bottom)", "22 border-width (bottom)", "23 border-width (bottom)", "25 border-width (bottom)", "26 border-width (bottom)"]));
check("a row border in a table with separate borders draws nothing: a delta on the row", only("rowOnly", ["11 border-width (bottom)"]));
check("a row border the design does not have: a delta on its cells, the row tagged or not", ["undesigned", "undesignedUntagged"].every((v) => only(v, ["22 border-width (top)", "23 border-width (top)"])));
check("a row border too thick, or in another colour: a delta", ["22", "23", "25", "26"].every((id) => of("thick").deltas.some((d) => d.nodeId === `70:${id}` && d.field === "border-width (bottom)")) && of("lineColour").deltas.some((d) => d.nodeId === "70:22" && d.field === "border-color"));
check("an entrance that ends at half opacity, or at another size: a delta", only("halfFade", ["3 opacity"]) && only("offset", ["3 width"]));
check("…also on a container that paints nothing itself; a line in a colour where the design's is transparent: a delta", only("groupHalf", ["30 opacity"]) && only("tabLine", ["31 border-color"]));
check("a layer that fades out for good: not measured", of("fadesOut").notMeasured.map((n) => n.nodeId).sort().join(" ") === "70:3 70:4");
check("a large title 8 px too far right, 3 px too far left, or set too wide: a delta", only("titleOff", ["2 x (frame-relative)"]) && only("titleOffLeft", ["2 x (frame-relative)"]) && of("titleWide").deltas.some((d) => d.nodeId === "70:2" && /width/.test(d.field)));
check("a fill list built in its hidden bottom colour, or in the top one alone: a delta on both", only("bottomPaint", ["5 background", "6 background"]));
check("an icon in the wrong colour whose mask has the design's: a delta", only("iconColour", ["7 fill (SVG paint)"]));

const beh = (v: string, id: string, node?: string, variant?: string): Beh | undefined => of(v).behaviour.find((c) => c.id === id && (node === undefined || c.nodeId === node) && (variant === undefined || c.variant === variant));
for (const v of Object.keys(PIERS)) for (const c of of(v).behaviour.filter((x) => x.status !== "pass" && /keyboard|dialog/.test(x.id))) console.log(`  ${v}: ${c.id} ${c.status} ${c.nodeId} ${c.detail.slice(0, 170)}`);
const is = (v: string, id: string, status: string, node?: string): boolean => beh(v, id, node)?.status === status;
check("the second tab (by the page's arrow keys) and the second radio (by the browser's) are reached", is("pierRight", "keyboard.reachable", "pass") && !of("pierRight").behaviour.some((c) => c.id === "keyboard.reachable" && c.status === "fail"));
check("…a tab no arrow key reaches, a radio of another group out of the Tab order: not reached", is("pierWrong", "keyboard.reachable", "fail", "71:4") && is("pierWrong", "keyboard.reachable", "fail", "71:6"));
check("a focus ring on the field's wrapper is seen", is("pierRight", "keyboard.focus-visible", "pass") && !of("pierRight").behaviour.some((c) => c.id === "keyboard.focus-visible" && c.status === "fail"));
check("…also where the wrapper inside it changes only a colour nothing draws", is("pierLater", "keyboard.focus-visible", "pass") && is("pierInner", "keyboard.focus-visible", "pass"));
check("…a radio of the same name in another form, out of the Tab order: not reached", is("pierLater", "keyboard.reachable", "fail", "71:6"));
check("a popup after an accordion in the same dialog is tried too: one that closes the dialog with it fails", is("pierLater", "dialog.nested-escape", "fail"));
check("…no ring, or a wrapper style that draws nothing: no indicator", is("pierWrong", "keyboard.focus-visible", "fail") && is("pierPopup", "keyboard.focus-visible", "fail"));
check("a dialog that moves focus after 150 ms passes; one that never does fails", is("pierRight", "dialog.focus-on-open", "pass") && is("pierWrong", "dialog.focus-on-open", "fail"));
check("a tooltip that takes the first Escape: the second closes the dialog; one that ignores Escape fails", is("pierRight", "dialog.escape-closes", "pass") && is("pierWrong", "dialog.escape-closes", "fail"));
check("an accordion in the dialog: Escape is the dialog's (not-run); a menu over it that closes the dialog too fails", is("pierRight", "dialog.nested-escape", "not-run") && /accordion/.test(beh("pierRight", "dialog.nested-escape")?.detail ?? "") && is("pierPopup", "dialog.nested-escape", "fail"));
finish();
report();

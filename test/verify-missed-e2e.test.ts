// End-to-end tests for differences the verify step used to pass (#281): the BUILT verify-probe.js in a real chromium between the
// real `verify-screen --expect` and `--compare`, on one invented screen built several times — right, and with one kind of
// difference each. Every check for a difference has a right page beside it that must stay clean.
//
// needs the repo's devDependency playwright (+ chromium). Locally an unavailable renderer prints SKIPPED; in CI (CI=true) that
// is a failure.  Run with:  bun test/verify-missed-e2e.test.ts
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dt-missed-e2e-"));

const svg = (d: string): string => `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="${d}" fill="#112233"/></svg>`;
const ICONS: Record<string, string> = { "up.svg": svg("M4 14L12 6L20 14Z"), "cross.svg": svg("M4 4L20 20M20 4L4 20L5 21Z") };
const FAMILY = "Kelp Sans", SOLO = "Moss Mono Unheard";

// ---- the design: a card with a title, a panel holding a note, a number, an icon, a text in a font no machine has
const font = (family: string): Record<string, unknown> => ({ family, size: 16, weight: "Regular", weightValue: 400, lineHeight: { value: 20, unit: "px" }, color: "#112233" });
const text = (id: string, words: string, family = FAMILY): Record<string, unknown> => ({ type: "TEXT", name: words, id, text: words, font: font(family), fills: [{ type: "solid", color: "#112233" }], widthMode: "fill" });
const exportDir = path.join(tmp, "design", "export"), pageDir = path.join(exportDir, "pages", "Tide"), verifyDir = path.join(tmp, "design", "verify");
for (const d of [pageDir, path.join(exportDir, "assets"), verifyDir]) fs.mkdirSync(d, { recursive: true });
for (const [name, body] of Object.entries(ICONS)) fs.writeFileSync(path.join(exportDir, "assets", name), body);
const screen = path.join(pageDir, "Tide_Card__60_1.json");
fs.writeFileSync(screen, JSON.stringify({ exportedAt: "2026-12-24T00:00:00Z", screen: "Tide Card", page: "Tide", pageId: "9:0", nodeId: "60:1", sourceFile: "Tide", nodes: [
  { type: "FRAME", name: "Tide Card", id: "60:1", box: { w: 400, h: 300, x: 0, y: 0 }, fills: [{ type: "solid", color: "#ffffff" }], children: [
    text("60:2", "High water"),
    { type: "FRAME", name: "Panel", id: "60:3", box: { w: 400, h: 60 }, fills: [{ type: "solid", color: "#ddeeff" }], children: [text("60:4", "Springs on Friday")] },
    text("60:5", "25"),
    { type: "VECTOR", name: "Up", id: "60:6", box: { w: 24, h: 24 }, asset: "assets/up.svg" },
    text("60:7", "Sort"),
    { type: "FRAME", name: "Ghost", id: "60:8", box: { w: 100, h: 20 }, opacity: 0, fills: [{ type: "solid", color: "#ddeeff" }], children: [text("60:9", "Later")] },
    text("60:10", "Gauge", SOLO),
    { type: "FRAME", name: "Row", id: "60:11", box: { w: 400, h: 20 }, props: { State: "Hover" }, fills: [{ type: "solid", color: "#eeeeee" }], children: [
      { ...text("60:12", "Buoy"), font: { ...font(FAMILY), weight: "Bold", weightValue: 700 } }] },
    { type: "RECTANGLE", name: "Tick", id: "60:13", box: { w: 16, h: 16, x: 300, y: 0 } },
  ] }] }));
fs.writeFileSync(screen.replace(/\.json$/, ".assets.json"), JSON.stringify({ files: [{ file: "assets/up.svg", node: "60:6" }] }));

// ---- the builds
interface Build { bold?: string; tick?: string; view?: string; font?: string; panel?: string; title?: string; number?: string; icon?: string; turn?: string; wrap?: string; sort?: string; note?: string; script?: string; early?: string }
const page = (b: Build): string => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:"${FAMILY}";src:url(${b.font ?? "/kelp.ttf"})}
@font-face{font-family:"${FAMILY}";font-weight:700;src:url(${b.bold ?? "/kelp.ttf"})}
.row:hover{background:#eee}.row:hover p{font-weight:700}
body{margin:0}p{margin:0;font:400 16px/20px "${FAMILY}",Arial,sans-serif;color:#112233}
</style><div data-dt-node="60:1" style="width:400px;height:300px;background:#fff">
<p data-dt-node="60:2" style="${b.title ?? ""}">High water</p>
<div style="${b.wrap ?? ""}"><div data-dt-node="60:3" style="width:400px;height:60px;background:#def;${b.panel ?? ""}"><p data-dt-node="60:4" style="${b.note ?? ""}">Springs on Friday</p></div></div>
<p data-dt-node="60:5">${b.number ?? "25"}</p>
<img data-dt-node="60:6" src="/${b.icon ?? "up.svg"}" style="display:block;width:24px;height:24px;${b.turn ?? ""}">
<p data-dt-node="60:7">${b.sort ?? "Sort"}</p>
<div data-dt-node="60:8" style="width:100px;height:20px;background:#def;opacity:0"><p data-dt-node="60:9">Later</p></div>
<p data-dt-node="60:10" style="font-family:'${SOLO}',Arial">Gauge</p>
<div class="row" data-dt-node="60:11" style="width:400px;height:20px"><p data-dt-node="60:12">Buoy</p></div>
<label style="position:absolute;left:300px;top:0;width:16px;height:16px"><input type="checkbox" data-dt-node="60:13" style="position:absolute;inset:0;width:16px;height:16px;margin:0;opacity:0">${b.tick ?? '<span style="display:block;width:16px;height:16px;background:#112233"></span>'}</label>
</div>${b.script ? `<script>${b.script}</script>` : ""}`;
const BUILDS: Record<string, Build> = {
  right: { sort: "Sort<span>▲</span>" },
  // (`fades` starts only when the probe has looked at the panel once, so that first look always sees it hidden)
  // right pages that look odd: a panel that escapes a collapsed box, one that fades in late, one inside a scroller
  escapes: { wrap: "height:0;overflow:hidden", panel: "position:absolute;top:20px;left:0" },
  fades: { wrap: "opacity:0;transition:none", script: "const e = document.querySelector('[data-dt-node=\"60:3\"]'), g = e.getClientRects; let t; e.getClientRects = function () { t ??= setTimeout(() => { e.parentElement.style.opacity = 1; }, 900); return g.call(this); };" },
  // (a window lower than the panel: it comes into view only when the page is scrolled)
  scrolled: { view: "400x16", wrap: "opacity:0", script: "new IntersectionObserver((es, o) => { for (const e of es) if (e.isIntersecting) { e.target.style.opacity = 1; o.disconnect(); } }).observe(document.querySelector('[data-dt-node=\"60:3\"]').parentElement)" },
  bodyless: { script: "document.body.style.cssText='margin:0;height:0;overflow-x:hidden'" },
  // painted in the top layer: neither the opacity nor the collapsed box around it reaches it
  popover: { wrap: "opacity:0;height:0;overflow:hidden;transform:translateX(0)", panel: "border:0;padding:0;margin:0;inset:20px auto auto 0", script: "const e = document.querySelector('[data-dt-node=\"60:3\"]'); e.popover = 'manual'; e.showPopover(); e.firstElementChild.style.cssText = 'position:fixed;top:20px;left:0;width:400px'" },
  rootFaded: { script: "document.querySelector('[data-dt-node=\"60:1\"]').style.opacity = 0" },
  clipMargin: { wrap: "height:0;overflow:hidden;overflow-clip-margin:10px" },
  subset: { font: "/kelp.ttf);unicode-range:U+0-31,U+33-7E}@font-face{font-family:'Kelp Sans';src:url(/gone.ttf);unicode-range:U+32}@font-face{font-family:Reef;src:url(/kelp.ttf", title: "font-family:'Kelp Sans',Reef", number: "<span style=\"font-family:'Kelp Sans',Reef\">25</span>" },
  slip499: { icon: "cross.svg", turn: "rotate:4.99deg" },
  boldGone: { bold: "/gone.ttf" },
  bareTick: { tick: "" },
  slip4996: { icon: "cross.svg", turn: "rotate:4.996deg" },
  // a label that generates a box which draws nothing
  emptyTick: { tick: "<style>label::after{content:'';position:absolute;inset:0}</style>" },
  // the slanted face of one word in an upright text did not load
  slant: { font: "/kelp.ttf)}@font-face{font-family:'Kelp Sans';font-style:italic;src:url(/gone.ttf", number: "<i>2</i>5" },
  five: { icon: "cross.svg", turn: "transform:rotate(5deg)" },
  drawnTick: { tick: "<style>label::after{content:'';position:absolute;inset:0;background:#112233}</style>" },
  // the <body> is the scroller, lower than the window
  bodyScroll: { wrap: "opacity:0", script: "document.documentElement.style.overflow='hidden';document.body.style.cssText='margin:0;height:16px;overflow-y:auto'; new IntersectionObserver((es, o) => { for (const e of es) if (e.isIntersecting) { e.target.style.opacity = 1; o.disconnect(); } }).observe(document.querySelector('[data-dt-node=\"60:3\"]').parentElement)" },
  faded: { wrap: "opacity:0" },
  collapsed: { wrap: "height:0;overflow:hidden" },
  collapsedText: { title: "height:0;overflow:hidden" },
  percent: { number: "25%" },
  font404: { font: "/gone.ttf" },
  slip: { icon: "cross.svg", turn: "rotate:2deg" },
  wrongTurned: { icon: "cross.svg", turn: "rotate:180deg" },
  rightTurned: { turn: "rotate:180deg" },
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://x"), icon = ICONS[u.pathname.slice(1)];
  if (icon !== undefined) { res.writeHead(200, { "content-type": "image/svg+xml" }); res.end(icon); return; }
  if (u.pathname === "/kelp.ttf") { res.writeHead(200, { "content-type": "font/ttf" }); res.end(boxFont("Unrelated Inner Name")); return; }
  const b = u.pathname === "/" ? BUILDS[u.searchParams.get("v") ?? ""] : undefined;
  if (!b) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page(b));
});
await new Promise<void>((r) => { server.listen(0, "127.0.0.1", r); });
const port = (server.address() as AddressInfo).port;
const finish = (): void => { server.closeAllConnections(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); };

console.log("differences verify used to pass — the built bundles in a real chromium:");
const ex = runSync(process.execPath, [VS, "--expect", screen, "--out", verifyDir], { cwd: tmp });
if (ex.status !== 0) console.log(ex.stderr);
const expected = path.join(verifyDir, "Tide_Card__60_1.expected.json");

interface Row { nodeId: string; field: string; severity: string; actual: unknown; why: string }
interface Judged { verdict: string; deltas: Row[]; notMeasured: Row[]; unverifiable: Row[]; ms: number }
const rowsOf = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isJsonObject).map((r) => ({ nodeId: String(r.nodeId), field: String(r.field), severity: String(r.severity), actual: r.actual, why: String(r.why) })) : []);
// (the env var only allows the flag: without `--behaviour off` the behaviour checks still run, two more page loads a probe)
const env = { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" };
const judge = async (v: string): Promise<Judged | number> => {
  const dir = path.join(verifyDir, v), exp = path.join(dir, path.basename(expected));
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(expected, exp);
  const t0 = Date.now();
  const run = await runNode(tmp, PROBE, ["--expected", exp, "--url", `http://127.0.0.1:${port}/?v=${v}`, "--out", dir + path.sep, "--project", ROOT, "--ready", "none", "--behaviour", "off", ...(BUILDS[v]?.view !== undefined ? ["--viewport", BUILDS[v].view] : [])], 0, env);
  if (run.status !== 0) { console.log(run.stderr); return run.status ?? 1; }
  runSync(process.execPath, [VS, "--compare", exp, exp.replace(".expected.", ".measured."), "--out", dir], { cwd: tmp });
  const r = readJsonOrNull(exp.replace(".expected.", ".report."), isJsonObject) ?? {};
  return { verdict: String(r.verdict), deltas: rowsOf(r.deltas), notMeasured: rowsOf(r.notMeasured), unverifiable: rowsOf(r.unverifiable), ms: Date.now() - t0 };
};
const q = limit(poolSize());
const all = await Promise.all(Object.keys(BUILDS).map(async (v) => [v, await q(() => judge(v))] as const));
if (all.some(([, r]) => r === 3)) {
  if (process.env.CI !== "true") { console.log("SKIPPED (the renderer is unavailable: verify-probe exited 3)"); finish(); process.exit(0); }
  check("the renderer is available in CI", false);
}
const NONE: Judged = { verdict: "(not measured)", deltas: [], notMeasured: [], unverifiable: [], ms: 0 };
const got = Object.fromEntries(all.map(([v, r]) => [v, typeof r === "number" ? NONE : r]));
const of = (v: string): Judged => got[v] ?? NONE;
for (const [v, r] of Object.entries(got)) console.log(`  ${v}: ${r.verdict} · deltas ${r.deltas.map((d) => `${d.nodeId} ${d.field} ${d.severity}`).join(", ") || "none"} · not measured ${r.notMeasured.map((d) => d.nodeId).join(" ") || "none"} · ${r.ms} ms`);
/** nothing against the page but `lows` low rows */
const clean = (v: string, lows = 0): boolean => { const r = of(v); return r.verdict !== NONE.verdict && r.deltas.every((d) => d.severity === "low") && r.deltas.length === lows && r.notMeasured.length === 0; };
const missing = (v: string): string => of(v).notMeasured.map((n) => n.nodeId).sort().join(" ");
const delta = (v: string, id: string, field: string): Row | undefined => of(v).deltas.find((d) => d.nodeId === id && d.field === field);

check("the right page: only the sort caret, low; layers the design itself has at opacity 0 are measured", clean("right", 1) && delta("right", "60:7", "text")?.severity === "low");
check("an absolute panel in a collapsed box shows (that box does not hold it), and so does everything in a <body> of no height", clean("escapes") && clean("bodyless"));
check("a panel that appears 0.9 s after the probe first saw it hidden is waited for", clean("fades"));
check("an open popover, and a fixed text in it, show although the box around them is at opacity 0 and collapsed", clean("popover"));
check("the frame's own root at opacity 0: it and everything in it not measured", missing("rootFaded") === "60:1 60:10 60:13 60:2 60:3 60:4 60:5 60:6 60:7");
check("overflow-clip-margin does not open an overflow:hidden box", missing("clipMargin") === "60:3 60:4");
check(`a web font whose file for one character failed, beside one that loaded: a delta on the text that has it, only there (${of("subset").deltas.map((d) => d.nodeId).join(" ")})`,
  of("subset").deltas.map((d) => `${d.nodeId} ${d.field}`).join() === "60:5 font-family");
check("a wrong icon turned by 4.99°: still a high delta", ["slip499", "slip4996"].every((v) => delta(v, "60:6", "asset identity")?.severity === "high"));
check("a web font that fails only in the hover state the layer is drawn in: a delta on it, measured hovered", of("boldGone").deltas.map((d) => `${d.nodeId} ${d.field}`).join() === "60:12 font-family");
check("a slanted word whose italic face did not load, in an upright text: a delta on that text only", of("slant").deltas.map((d) => `${d.nodeId} ${d.field}`).join() === "60:5 font-family");
check("a native checkbox at opacity 0 with nothing drawn for it: not measured (over a drawn one it is measured: every right page here)", missing("bareTick") === "60:13" && missing("emptyTick") === "60:13");
check("a panel that shows once it was scrolled to is scrolled to (the document, or a low <body> that scrolls)", clean("scrolled") && clean("bodyScroll"));
check("a native checkbox over a box its label generates (::after): measured", clean("drawnTick"));
check("tagged layers under opacity 0: not measured, the reason says so", missing("faded") === "60:3 60:4" && of("faded").notMeasured.every((n) => /none showing .*opacity 0/.test(n.why)) && of("faded").verdict !== "pass");
check("tagged layers under a collapsed box that clips: not measured, the reason says so", missing("collapsed") === "60:3 60:4" && of("collapsed").notMeasured.every((n) => /collapsed box/.test(n.why)) && of("collapsed").verdict !== "pass");
check("a text whose own box is collapsed and clips: not measured", missing("collapsedText") === "60:2" && of("collapsedText").verdict !== "pass");
check("'25' built as '25%': a high delta", delta("percent", "60:5", "text")?.severity === "high" && of("percent").verdict === "fail");
const failed = of("font404").deltas.filter((d) => d.field === "font-family");
check(`a web font whose file is not there: a font-family delta on every text that names it, with the font it is drawn with (${failed.map((d) => `${d.nodeId}=${String(d.actual)}`).join(" ")})`,
  failed.map((d) => d.nodeId).sort().join(" ") === "60:2 60:4 60:5 60:7 60:9" && failed.every((d) => typeof d.actual === "string" && d.actual !== FAMILY) && of("font404").verdict !== "pass");
const solo = of("right").unverifiable.filter((u) => u.field === "font-family");
check("a font the page does not declare and the machine lacks: unverifiable, one row, no delta; a loaded web font whose file has another name is that font",
  solo.length === 1 && solo[0]?.nodeId === "60:10" && /declares no @font-face/.test(solo[0].why));
check("a wrong icon turned by 2°: a high delta", delta("slip", "60:6", "asset identity")?.severity === "high" && of("slip").verdict === "fail");
const byEye = (v: string): boolean => of(v).deltas.length === 0 && of(v).unverifiable.some((u) => u.nodeId === "60:6" && u.field === "asset identity" && /by eye/.test(u.why));
check("a wrong icon turned half way round may be the designed picture, and the right one turned may not: both to check by eye", byEye("wrongTurned") && byEye("five") && byEye("rightTurned"));
finish();
report();

// End-to-end tests for see-through wrappers (#343): the BUILT verify-probe.js in a real chromium between the real
// `verify-screen --expect` and `--compare`, on one invented screen built a dozen times. A layer is as faded as everything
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
    { type: "VECTOR", name: "Up Unseen", id: "80:31", box: { w: 24, h: 24 }, asset: "assets/up.svg", opacity: 0 },
    layer("32", "Unseen Group", [{ type: "VECTOR", name: "Up In Unseen", id: "80:33", box: { w: 24, h: 24 }, asset: "assets/up.svg" }], { opacity: 0 }),
    { type: "VECTOR", name: "Up Shell", id: "I80:34;7:1", box: { w: 24, h: 24 }, asset: "assets/up.svg" },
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
${img("18")}${img("19", "opacity:.4")}<div style="position:absolute;left:200px;top:300px">${img("31", "opacity:0")}${put("32", img("33"), "opacity:0")}</div>
<img data-dt-node="I99:1;7:1" class="shell" src="/up.svg" style="position:absolute;left:250px;top:300px">
<label style="position:absolute;left:300px;top:320px">${put("20", put("21", "", "position:absolute;width:16px;height:16px;margin:0;opacity:0", "input", 'type="checkbox"') + '<i style="display:block;width:16px;height:16px;background:#123"></i>')}</label>
`, "width:400px;height:360px;background:#fff")}</div>${b.script ? `<script>${b.script}</script>` : ""}`;
};
const FADE = "@keyframes in{from{opacity:0}to{opacity:1}}";
const into = (inner: string, outer: string): string => `document.querySelector('.n${outer}').append(document.querySelector('.n${inner}'));`;
// Each page run costs seconds, so one page holds several cases, on layers that have nothing to do with one another.
const BUILDS: Record<string, Build> = {
  // ---- right pages
  right: {},
  untagged: { untag: ["2", "5", "9", "13", "15", "16"] },
  // the design's 50% on a wrapper of the page's (a group, a painted layer, an asset); finished fade-ins
  wrapped: { css: FADE, s: { 5: "opacity:1", 10: "opacity:1", 19: "opacity:1", 2: "opacity:0;animation:in .4s .2s forwards" }, w: { 5: "opacity:.5", 10: "opacity:.5", 19: "opacity:.4", 15: "opacity:0;animation:in .3s both" } },
  // the design's 50% on each layer in the group; an asset whose file may hold its opacity; a transition still running when
  // measured; what shows on hover or focus only: by a wrapper (14), or by the design's own group, tagged (23, 26)
  moving: { s: { 5: "opacity:1", 6: "opacity:.5", 8: "opacity:.5", 19: "opacity:1" }, w: { 14: "", 15: "" },
    css: ".w15{opacity:.3;transition:opacity 60s}.w15.on{opacity:1}.w14{opacity:0;transition:opacity 5s}.n12:hover .w14{opacity:1}.n23{opacity:0}.n22:hover .n23{opacity:1}.n26{opacity:.6}.n26:focus-within{opacity:1}",
    script: "const w=document.querySelector('.w15');getComputedStyle(w).opacity;w.classList.add('on')" },
  // display: contents; the page's own animations (a pulse that never ends, a fade played backwards); a text built inside the
  // background drawn beside it, both shown on hover
  odd: { css: ".n29{opacity:0}.n28:hover .n29{opacity:1}", w: { 2: "display:contents;opacity:.3", 15: "display:contents;opacity:.3", 6: "", 9: "" },
    script: `${into("30", "29")}document.querySelector('.w6').animate([{opacity:1},{opacity:.4}],{duration:900,iterations:Infinity,direction:'alternate'});document.querySelector('.w9').animate([{opacity:1},{opacity:.2}],{duration:60000,direction:'reverse',fill:'both'})` },
  // painted in the top layer: nothing around it fades it (the modal dialog covers the rows, so their hover state is not read)
  top: { css: ".n2{border:0;padding:0;margin:0;background:none;inset:0 auto auto 0;width:400px}", w: { 2: "opacity:.3", 15: "opacity:.3" },
    script: "const e=document.querySelector('.n2');e.popover='manual';e.showPopover();const o=document.querySelector('.n15'),d=document.createElement('dialog');o.replaceWith(d);d.append(o);d.showModal()" },
  // an image that fades in late, by a class put on it; images with no tag, one of them hidden; layers the design does not show, not rendered
  images: { untag: ["19"], css: ".n18,.shell{opacity:0;transition:opacity .2s}.n18.on,.shell.on{opacity:1}", s: { 19: "opacity:0", 31: "display:none", 32: "display:none" }, script: "setTimeout(()=>document.querySelectorAll('.n18,.shell').forEach((e)=>e.classList.add('on')),1200)" },
  // the tag on a display: contents element around the image that shows
  boxless: { untag: ["18"], script: "const i=document.querySelector('.n18'),s=document.createElement('span');s.style.display='contents';s.dataset.dtNode='80:18';i.before(s);s.attachShadow({mode:'open'}).append(i)" },
  // …and around one at opacity 0 with a word beside it that shows
  boxlessGone: { untag: ["18"], s: { 18: "opacity:0" }, script: "const i=document.querySelector('.n18'),s=document.createElement('span');s.style.display='contents';s.dataset.dtNode='80:18';i.before(s);s.append(i);s.insertAdjacentHTML('beforeend','<b style=\"position:absolute\">Go</b>')" },
  // ---- wrong pages
  // an image at opacity 0: itself, by a wrapper, or tagged with the id another screen gives it
  gone: { css: ".shell{opacity:0}", s: { 18: "opacity:0" }, w: { 19: "opacity:0" } },
  // a group; a gradient; the design's 50% group built opaque; an image; a wrapper around a native control; at 50% in the hover
  // state, by a wrapper and by the design's group; a background with the text beside it built inside
  tagged: { css: ".w14{opacity:0}.n12:hover .w14{opacity:.5}.n23{opacity:0}.n22:hover .n23{opacity:.5}", s: { 2: "opacity:.5", 5: "opacity:1", 9: "opacity:.5", 18: "opacity:.5", 29: "opacity:.5" }, w: { 14: "", 20: "opacity:.5" }, script: into("30", "29") },
  // no tag on the group; a gradient that does not show; the design's 50% too faint; two wrappers in one another; an image's
  // wrapper; an asset the design fades, much fainter
  bare: { untag: ["2", "5", "15", "16"], s: { 2: "opacity:.5", 5: "opacity:.2", 9: "opacity:0", 15: "opacity:.5", 19: "opacity:.05" }, w: { 17: "opacity:.8", 18: "opacity:.5" } },
  // one element around two texts; one more wrapper inside the design's own 50%, which is right; one in a shadow root; an opaque
  // layer drawn on hover, built inside a painted one the design fades
  added: { untag: ["5"], w: { both: "opacity:.5", 7: "opacity:.6", 15: "" }, script: `${into("24", "10")}const w=document.querySelector('.w15');w.attachShadow({mode:'open'}).innerHTML='<div style="opacity:.5"><slot></slot></div>'` },
  // a wrapper inside the design's faded group; the element that holds a text's characters; an opaque layer built in that group
  inside: { w: { 6: "opacity:.5" }, inner: '<span style="opacity:.5">Heron</span>', script: into("17", "5") },
  // around the whole frame; the 50% group built opaque, untagged; an opaque text built inside a painted layer the design fades
  outside: { around: "opacity:.5", untag: ["5"], s: { 5: "opacity:1" }, script: into("17", "10") },
  // the design's 50% on a wrapper that also holds the opaque group beside it; on one around the painted layer, an opaque text in it
  tooWide: { s: { 5: "opacity:1", 10: "opacity:1" }, w: { 10: "opacity:.5" }, script: `${into("17", "10")}const w=document.createElement('div'),a=document.querySelector('.n2'),b=document.querySelector('.n5');w.style.opacity=.5;a.before(w);w.append(a,b)` },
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
interface Judged { ran: boolean; verdict: string; reasons: string[]; deltas: Row[]; notMeasured: string[]; unverifiable: string[]; gaps: number }
const list = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter(isJsonObject) : []);
const judge = async (v: string): Promise<Judged | number> => {
  const dir = path.join(verifyDir, v), exp = path.join(dir, path.basename(expected));
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(expected, exp);
  const run = await runNode(tmp, PROBE, ["--expected", exp, "--url", `http://127.0.0.1:${port}/?v=${v}`, "--out", dir + path.sep, "--project", ROOT, "--ready", "none", "--behaviour", "off"], 0, { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" });
  if (run.status !== 0) { console.log(run.stderr); return run.status ?? 1; }
  runSync(process.execPath, [VS, "--compare", exp, exp.replace(".expected.", ".measured."), "--out", dir], { cwd: tmp });
  const r = readJsonOrNull(exp.replace(".expected.", ".report."), isJsonObject);
  return { ran: r !== null, verdict: String(r?.verdict), reasons: Array.isArray(r?.why) ? r.why.map(String) : [], unverifiable: list(r?.unverifiable).map((n) => String(n.nodeId)), deltas: list(r?.deltas).map((d) => ({ nodeId: String(d.nodeId), field: String(d.field), expected: d.expected, actual: d.actual, note: String(d.note) })),
    notMeasured: list(r?.notMeasured).map((n) => String(n.nodeId)), gaps: list(r?.fieldsNotMeasured).length };
};
const q = limit(poolSize());
const all = await Promise.all(Object.keys(BUILDS).map(async (v) => [v, await q(() => judge(v))] as const));
if (all.some(([, r]) => r === 3)) {
  if (process.env.CI !== "true") { console.log("SKIPPED (the renderer is unavailable: verify-probe exited 3)"); finish(); process.exit(0); }
  check("the renderer is available in CI", false);
}
const NONE: Judged = { ran: false, verdict: "", reasons: [], deltas: [], notMeasured: [], unverifiable: [], gaps: 0 };
const got = new Map(all.map(([v, r]) => [v, typeof r === "number" ? NONE : r]));
const of = (v: string): Judged => got.get(v) ?? NONE;
const found = (v: string): string => of(v).deltas.map((d) => `${d.nodeId.slice(3)} ${d.field} ${String(d.expected)}→${String(d.actual)}`).join(", ");
for (const v of Object.keys(BUILDS)) console.log(`  ${v}: ${found(v) || "no delta"} · not measured ${of(v).notMeasured.join(" ") || "none"} · unread fields ${of(v).gaps}`);
const clean = (v: string): boolean => { const r = of(v); return r.ran && r.deltas.length + r.notMeasured.length + r.gaps === 0; };
/** the page's findings are these and no other */
const rows = (v: string): string[] => found(v).split(", ").sort();
const only = (v: string, want: string[]): boolean => JSON.stringify(rows(v)) === JSON.stringify([...want].sort()) && of(v).notMeasured.length === 0;
const has = (v: string, ...want: string[]): boolean => want.every((w) => rows(v).includes(w));
const around = (id: string, got: string): string => `${id} opacity (inherited) 1→${got}`;

check("the right page, its wrappers tagged or not: nothing against it", clean("right") && clean("untagged"));
check("the design's 50% on a wrapper the page adds, and finished fade-ins: as designed", clean("wrapped"));
check("the design's 50% on each layer of the group; a transition still running (read where it ends); a wrapper or a group that shows on hover or focus only", clean("moving"));
check("display: contents fades nothing; an endless pulse and a backwards animation; a text built inside the background drawn beside it, both shown on hover", clean("odd"));
check("a popover and a modal dialog are painted above the faded box they sit in", of("top").ran && of("top").deltas.length + of("top").notMeasured.length === 0);
check("an image built at opacity 0, itself or by a wrapper, tagged with its own id or another screen's: not measured, which blocks the pass (#423)", of("gone").deltas.length === 0 && of("gone").notMeasured.join(" ") === "80:18 80:19 I80:34;7:1"
  && of("gone").verdict === "incomplete" && of("gone").reasons.some((r) => /^3 of \d+ node spec\(s\) were never measured/.test(r)) && !of("gone").unverifiable.some((id) => id === "80:18" || id === "80:19"));
check("an image that fades in late is measured; one with no tag, and those the design draws at opacity 0, are held against nobody", clean("images") && !of("images").unverifiable.some((id) => id === "80:18" || id === "I80:34;7:1") && of("images").unverifiable.includes("80:19")
  && ["80:31", "80:33"].every((id) => !of("right").unverifiable.includes(id)));
check("an image that shows, its tag on a display: contents element around it (in its shadow root): unverifiable, not hidden; at opacity 0 in one: not measured", clean("boxless") && of("boxless").unverifiable.includes("80:18")
  && of("boxlessGone").notMeasured.join(" ") === "80:18");
check("a faded wrapper with no row: one finding, on it", has("tagged", "2 opacity 1→0.5"));
check("…untagged: one finding, on the first layer in it; two in one another: their product", has("bare", around("3", "0.5"), around("17", "0.4")));
check("a layer with nothing else to compare (a gradient) at 50%, or not showing at all", has("tagged", "9 opacity 1→0.5") && has("bare", "9 opacity 1→0"));
check("a group the design fades, built opaque or too faint: one finding, on the group, tagged or not", has("tagged", "5 opacity 0.5→1") && has("bare", "5 opacity 0.5→0.2") && has("outside", "5 opacity 0.5→1"));
check("an image layer at 50%, itself or by a wrapper; an asset the design fades, built much fainter", has("tagged", "18 opacity 1→0.5") && has("bare", around("18", "0.5"), "19 opacity 0.4→0.05"));
check("a wrapper around a native control: the wrapper, never the control at opacity 0", has("tagged", around("20", "0.5")));
check("at 50% in the hover state its layer is drawn in, by a wrapper or by the design's group", has("tagged", around("14", "0.5"), "23 opacity 1→0.5"));
check("…and no other finding on those two pages (a faded background with the text beside it built inside: one)",
  only("tagged", ["2 opacity 1→0.5", "9 opacity 1→0.5", "5 opacity 0.5→1", "18 opacity 1→0.5", around("20", "0.5"), around("14", "0.5"), "23 opacity 1→0.5", "29 opacity 1→0.5"])
  && only("bare", [around("3", "0.5"), around("17", "0.4"), "9 opacity 1→0", "5 opacity 0.5→0.2", around("18", "0.5"), "19 opacity 0.4→0.05"]));
check("an element the page adds around two texts: one finding, on the first, naming the element; one inside the design's own 50%; one in a shadow root; an opaque layer drawn on hover inside a faded one",
  only("added", [around("3", "0.5"), around("7", "0.6"), around("15", "0.5"), around("24", "0.5")]) && /and 1 more.*<section> at opacity 0\.5/.test(of("added").deltas.find((d) => d.nodeId === "80:3")?.note ?? ""));
check("a wrapper in the design's faded group; the element inside a text that holds its characters; an opaque layer built in that group", only("inside", [around("6", "0.5"), around("3", "0.5"), around("17", "0.5")]));
check("a faded element around the whole frame; an opaque text built inside a painted layer the design fades", only("outside", [around("1", "0.5"), "5 opacity 0.5→1", around("17", "0.5")]));
check("a page wrapper that holds the design's faded group and the opaque one beside it: one finding, on that one; the text in a painted layer whose wrapper has its 50%", only("tooWide", [around("2", "0.5"), around("17", "0.5")]));
finish();
report();

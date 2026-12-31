// End-to-end tests for dark mode and touch (#332): the BUILT verify-probe.js in a real chromium between the real
// `verify-screen --expect --color-scheme dark --mobile` and `--compare`, on one invented phone screen. The page tells the
// server, once per document, what it was shown (prefers-color-scheme, pointer, hover, touch events), so a context the probe
// opens without the options shows up however well the rest goes.
//
// needs the repo's devDependency playwright (+ chromium). Locally an unavailable renderer prints SKIPPED; in CI (CI=true) that
// is a failure.  Run with:  bun test/verify-probe-emulate-e2e.test.ts
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { isVerifyMeasured, isVerifyReport } from "../design-to-code/doc-guards.ts";
import { runSync } from "../design-to-code/proc.ts";
import { BEHAVIOUR_OFF_ENV } from "../design-to-code/verify-probe.ts";
import { liveStatusFile } from "../design-to-code/verify-status.ts";
import type { MeasuredNode, VerifyMeasured, VerifyReport } from "../design-to-code/types.ts";
import { encodePng } from "../bridge/src/png.ts";
import { readJsonOrNull } from "../bridge/src/read-json.ts";
import { check, report } from "./assert.ts";
import { boxFont } from "./box-font.ts";
import { dropCaseCaches, limit, poolSize, runNode, verifyCase, type Run, type VerifyCase } from "./pool.ts";

const ROOT = path.join(import.meta.dirname, "..");
const PROBE = path.join(ROOT, "claude-plugin", "scripts", "verify-probe.js");
const VS = path.join(ROOT, "claude-plugin", "scripts", "verify-screen.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dt-emulate-e2e-"));
const FAMILY = "Otter Sans", SET = "Lodge_Stay__70_1";

// ---- the design: a dark phone screen, its bar as tall as a finger needs
type Node = Record<string, unknown>;
const solid = (color: string): Node => ({ type: "solid", color });
const text = (id: string, words: string): Node => ({ type: "TEXT", name: words, id: `70:${id}`, text: words, font: { family: FAMILY, size: 16, weight: "Regular", weightValue: 400, lineHeight: { value: 20, unit: "px" }, color: "#f0f4f8" }, fills: [solid("#f0f4f8")] });
const layer = (id: string, name: string, w: number, h: number, fill: string, children: Node[] = [], more: Node = {}): Node => ({ type: "FRAME", name, id: `70:${id}`, box: { w, h }, fills: [solid(fill)], children, ...more });
const exportDir = path.join(tmp, "design", "export"), pageDir = path.join(exportDir, "pages", "Lodge"), verifyDir = path.join(tmp, "design", "verify");
for (const d of [pageDir, path.join(exportDir, "assets"), verifyDir]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), '{"name":"lodge","private":true}\n');
fs.mkdirSync(path.join(tmp, "node_modules"));
for (const pkg of ["playwright", "playwright-core", "axe-core"]) {
  const from = path.join(ROOT, "node_modules", pkg);
  if (fs.existsSync(from)) fs.symlinkSync(from, path.join(tmp, "node_modules", pkg), "dir");
}
const screen = path.join(pageDir, `${SET}.json`);
fs.writeFileSync(screen, JSON.stringify({ exportedAt: "2026-12-30T00:00:00Z", screen: "Lodge Stay", page: "Lodge", pageId: "9:0", nodeId: "70:1", sourceFile: "Lodge", nodes: [
  layer("1", "Lodge Stay", 390, 844, "#101820", [
    text("2", "Check in"),
    layer("3", "Bar", 390, 48, "#1c2a38"),
    layer("4", "Choose", 200, 44, "#1c2a38", [text("5", "Choose a room")], { reactions: [{ trigger: "on_click", actions: [{ type: "node", destinationId: "70:20", destination: "Rooms", navigation: "overlay" }] }] }),
    layer("6", "Field", 390, 40, "#2a3c50", [], { props: { State: "Focus" } }),
    layer("7", "Row", 390, 40, "#1c2a38", [], { props: { State: "Hover" } }),
  ], { box: { w: 390, h: 844, x: 0, y: 0 }, reference: "assets/70_1_ref.png" })] }));
const pixels = new Uint8Array(780 * 1688 * 4);
for (let i = 0; i < pixels.length; i += 4) pixels.set([0x10, 0x18, 0x20, 255], i);
fs.writeFileSync(path.join(exportDir, "assets", "70_1_ref.png"), encodePng({ w: 780, h: 1688, data: pixels }));

// ---- the builds
interface Build { meta?: false; byClass?: true; wide?: true }
const DARK = "--bg:#101820;--ink:#f0f4f8;--panel:#1c2a38;--lit:#2a3c50";
const page = (b: Build): string => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Lodge</title>${b.meta === false ? "" : '<meta name="viewport" content="width=device-width">'}
<style>@font-face{font-family:"${FAMILY}";src:url(/otter.ttf)}
:root{--bg:#ffffff;--ink:#101820;--panel:#e4eaf0;--lit:#c8d4e0}${b.byClass ? `:root.dark{${DARK}}` : `@media (prefers-color-scheme:dark){:root{${DARK}}}`}
body{margin:0;background:var(--bg)}p{margin:0;font:400 16px/20px "${FAMILY}";color:var(--ink)}main{background:var(--bg);height:844px}
.bar{height:32px;background:var(--panel)}@media (pointer:coarse){.bar{height:48px}}
button{all:unset;display:block;width:200px;height:44px;background:var(--panel)}.field,.row{height:40px;background:var(--panel)}.field:focus{background:var(--lit)}
.far{width:700px;height:20px}</style>
<script>const m=(q)=>matchMedia(q).matches?1:0;fetch("/seen"+location.search+"&dark="+m("(prefers-color-scheme:dark)")+"&coarse="+m("(pointer:coarse)")+"&hover="+m("(hover:hover)")+"&touch="+("ontouchstart" in window?1:0))</script>
<main data-dt-node="70:1"><p data-dt-node="70:2">Check in</p><div class="bar" data-dt-node="70:3"></div>
<button data-dt-node="70:4" onclick="document.querySelector('dialog').showModal()"><p data-dt-node="70:5">Choose a room</p></button>
<div class="field" data-dt-node="70:6" tabindex="0" role="textbox" aria-label="Name"></div><div class="row" data-dt-node="70:7"></div>
${b.wide ? '<div class="far">far</div>' : ""}<dialog data-dt-node="70:20" aria-label="Rooms"><button>Close</button></dialog></main></html>`;
const BUILDS: Record<string, Build> = { right: {}, wide: { wide: true }, bare: { meta: false }, byClass: { byClass: true } };
/** what each document load of a run (?r=) was shown: "dark coarse hover touch" as 0/1 */
const seen = new Map<string, string[]>();
const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://x"), q = (k: string): string => u.searchParams.get(k) ?? "";
  if (u.pathname === "/seen") { seen.set(q("r"), [...(seen.get(q("r")) ?? []), ["dark", "coarse", "hover", "touch"].map(q).join("")]); res.writeHead(204); res.end(); return; }
  if (u.pathname === "/otter.ttf") { res.writeHead(200, { "content-type": "font/ttf" }); res.end(boxFont(FAMILY)); return; }
  const b = u.pathname === "/" ? BUILDS[q("v")] : undefined;
  if (!b) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page(b));
});
await new Promise<void>((r) => { server.listen(0, "127.0.0.1", r); });
const port = (server.address() as AddressInfo).port;
const finish = (): void => { server.closeAllConnections(); server.close(); dropCaseCaches(); fs.rmSync(tmp, { recursive: true, force: true }); };

console.log("dark mode and touch — the built bundles in a real chromium:");
// one expectation per way of measuring, each in a directory of its own
const expect = (name: string, ...flags: string[]): string => {
  const dir = path.join(verifyDir, name);
  const r = runSync(process.execPath, [VS, "--expect", screen, "--out", dir + path.sep, ...flags], { cwd: tmp });
  if (r.status !== 0) console.log(r.stderr);
  return path.join(dir, `${SET}.expected.json`);
};
const asked = { both: expect("both", "--color-scheme", "dark", "--mobile"), neither: expect("neither") };
interface Done { run: Run; measured: VerifyMeasured | null; report: VerifyReport | null; at: VerifyCase }
/** `name`'s run of the build `v` against `expected` (a copy of its own), then the comparison */
const go = async (name: string, v: string, expected: string, more: string[] = []): Promise<Done> => {
  const at = verifyCase(tmp, name, expected);
  const run = await runNode(tmp, PROBE, ["--expected", at.expected, "--url", `http://127.0.0.1:${port}/?v=${v}&r=${name}`, "--project", tmp, "--max-time", "300000", ...more], 0, { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" });
  if (run.status === 0) runSync(process.execPath, [VS, "--compare", at.expected, at.base + ".measured.json", "--out", at.dir], { cwd: tmp });
  return { run, at, measured: readJsonOrNull(at.base + ".measured.json", isVerifyMeasured), report: readJsonOrNull(at.base + ".report.json", isVerifyReport) };
};
const q = limit(poolSize()), OFF = ["--behaviour", "off"];
const P = {
  all: q(() => go("all", "right", asked.both, ["--color-scheme", "dark", "--mobile"])),
  plain: q(() => go("plain", "right", asked.neither)),
  wide: q(() => go("wide", "wide", asked.both, OFF)),
  bare: q(() => go("bare", "bare", asked.both, OFF)),
  byClass: q(() => go("byClass", "byClass", asked.both, OFF)),
};
const all = await P.all;
if (all.run.status === 3) {
  await Promise.all(Object.values(P));
  if (process.env.CI !== "true") { console.log("SKIPPED (the renderer is unavailable: verify-probe exited 3)"); finish(); process.exit(0); }
  check("the renderer is available in CI", false);
}
const loads = (name: string): string[] => seen.get(name) ?? [];
const node = (d: Done, id: string): MeasuredNode | undefined => d.measured?.nodes?.find((n) => n.nodeId === `70:${id}`);
const found = (d: Done): string => (d.report?.deltas ?? []).map((x) => `${x.nodeId.slice(3)} ${x.field}`).sort().join(", ");
const notes = (d: Done): string => (d.measured?.notes ?? []).join("\n");

// ---- both options, everything the probe runs
{
  if (all.run.status !== 0) console.log(all.run.stderr);
  // measurement, drive, visual capture, the Tab walk, the widths and forced colours, two for the overlay row
  check(`EVERY context is dark, coarse, without hover and with touch events: at least 7 loads (saw ${loads("all").join(" ")})`, loads("all").length >= 7 && loads("all").every((l) => l === "1101"));
  const b = all.measured?.behaviour, v = all.measured?.visual;
  check("…with every phase run: the overlay driven, the reference compared, the behaviour checks with the overlay's own", all.measured?.interactions?.[0]?.ok === true && v?.ran === true
    && b?.ran === true && b.checks.some((c) => c.id === "dialog.escape-closes" && c.status !== "not-run") && b.checks.some((c) => c.id === "overflow.narrow" && c.status !== "not-run"));
  check(`the dark colours and the touch layout are the design's: nothing against the page (saw ${found(all) || "no delta"})`, all.report !== null && found(all) === "");
  check("the measured file records both, and says so on stderr", JSON.stringify(all.measured?.emulate) === '{"colorScheme":"dark","mobile":true}' && /^emulate dark mode, touch \(from the expectation\)$/m.test(all.run.stderr));
  check("its notes say what neither reaches: a class or a saved setting, a page chosen by user agent", /measured with prefers-color-scheme: dark\. A page that turns dark by a class/.test(notes(all)) && /the user agent is still a desktop one/.test(notes(all)) && !/as a phone the page is laid out/.test(notes(all)));
  check(`a layer drawn focused is measured focused, by keyboard (saw ${JSON.stringify(node(all, "6")?.states)?.slice(0, 80)})`, node(all, "6")?.focusVia === "keyboard" && node(all, "6")?.states?.focus !== undefined);
  check("a layer drawn hovered is not: no state, and a note why", node(all, "7") !== undefined && node(all, "7")?.states === undefined && node(all, "7")?.note === "hover state not measured: a touch device has no hover");
}

// ---- neither: today's run
{
  const d = await P.plain;
  check(`without them every context is light, fine, with hover and no touch events (saw ${loads("plain").join(" ")})`, loads("plain").length === loads("all").length && loads("plain").every((l) => l === "0010"));
  check("…neither the expectation, the measured file nor the report names it, and nothing is said", d.report !== null && [d.at.expected, d.at.base + ".measured.json", d.at.base + ".report.json"].every((f) => !/"emulate"|prefers-color-scheme|touch device/.test(fs.readFileSync(f, "utf8"))) && !/^emulate /m.test(d.run.stderr));
  check(`…the same page fails on its colours and its bar (saw ${found(d)})`, ["1 background", "2 color", "3 background"].every((x) => found(d).includes(x)) && /3 height/.test(found(d)));
  check("…and the hovered layer is measured hovered", node(d, "7")?.states?.hover !== undefined);
}

// ---- what a touch device could hide
{
  const d = await P.wide;
  const over = d.report?.deltas?.find((x) => x.field === "overflowX");
  check(`content wider than the phone is a HIGH overflowX, though the zoomed-out window is as wide as it (saw ${JSON.stringify([d.measured?.page?.viewport, over?.severity, over?.expected, over?.actual])})`,
    over?.severity === "high" && over.expected === 390 && over.actual === 700 && d.measured?.page?.viewport.w === 390);
}
{
  const d = await P.bare;
  check(`a page without a viewport meta tag is laid out 980 px wide, and the note says why (saw ${d.measured?.page?.clientWidth})`, d.measured?.page?.clientWidth === 980 && /as a phone the page is laid out 980 px wide, not 390: usually it has no <meta name="viewport"/.test(notes(d))
    && /1 width/.test(found(d)));
}
{
  const d = await P.byClass;
  check(`a page that turns dark by a class stays light: it fails on its colours, with the note (saw ${found(d)})`, ["1 background", "2 color", "3 background"].every((x) => found(d).includes(x)) && /reach that state with --steps or the URL/.test(notes(d)));
}

// ---- an option the expectation does not record
{
  const refused = async (name: string, expected: string, want: RegExp, ...flags: string[]): Promise<boolean> => {
    const d = await go(name, "right", expected, flags);
    return d.run.status === 2 && want.test(d.run.stderr) && d.measured === null && !/^(run|status) /m.test(d.run.stderr) && loads(name).length === 0 && !fs.existsSync(liveStatusFile(d.at.base));
  };
  check("--color-scheme dark on an expectation of light: exit 2 before a run or a browser starts, with the --expect command", await refused("no-dark", asked.neither,
    /--color-scheme dark, but .*\.expected\.json is to be measured in light mode, mouse\. .*verify-screen\.js"? --expect <export> --color-scheme dark \(add --variant <slug> to keep both\)/, "--color-scheme", "dark"));
  check("…--mobile too; and light on an expectation of dark mode", await refused("no-touch", asked.neither, /--mobile, but .* light mode, mouse\./, "--mobile") && await refused("no-light", asked.both, /--color-scheme light, but .* dark mode, touch\./, "--color-scheme", "light"));
  check("a scheme that is none, and either with --check: exit 2", await refused("sepia", asked.both, /--color-scheme must be light or dark, got 'sepia'/, "--color-scheme", "sepia")
    && await refused("check", asked.both, /--mobile does not apply to --check/, "--check", "--mobile"));
}
finish();
report();

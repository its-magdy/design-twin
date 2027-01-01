// End-to-end tests for the shipped web probe: the BUILT claude-plugin/scripts/verify-probe.js,
// run in a real chromium against static pages served by node:http, measuring an expectation written by the
// real `verify-screen --expect` from a real-shaped screen export (test/fixtures/probe, invented names).
//
// this needs the repo's own devDependency `playwright` and its chromium. Locally, when the renderer is
// unavailable (the probe exits 3), the suite prints SKIPPED and passes; in CI (CI=true) that is a failure.
// Run with:  bun test/verify-probe-e2e.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { runSync } from "../design-to-code/proc.ts";
import type { AddressInfo } from "node:net";
import { isVerifyMeasured } from "../design-to-code/doc-guards.ts";
import { readJsonOrNull } from "../bridge/src/read-json.ts";
import { STYLE_KEYS } from "../design-to-code/verify-shared.ts";
import { liveStatusFile, lockFileOfStatus, stageDirOf, writeStatus } from "../design-to-code/verify-run.ts";
import { isJsonObject } from "../design-to-code/types.ts";
import { collectCandidates, focusablePath, freeHoverPoint, measureElements, rawHoverPoint, type CollectOutput } from "../design-to-code/probe-page.ts";
import { PAGE_RUNTIME, byPath, registerPathEngine } from "../design-to-code/page-runtime.ts";
import { LAUNCH_ARGS } from "../design-to-code/probe-browser.ts";
import { BEHAVIOUR_OFF_ENV } from "../design-to-code/verify-probe.ts";
import { shellArg } from "../design-to-code/cli-args.ts";
import type { MeasuredNode, VerifyMeasured, VerifySpec } from "../design-to-code/types.ts";
import { check, report } from "./assert.ts";
import { POSIX_SH } from "./posix-sh.ts";
import { runNode, type Run } from "./pool.ts";

const ROOT = path.join(import.meta.dirname, "..");
const BUNDLE = path.join(ROOT, "claude-plugin", "scripts", "verify-probe.js");
const FIX = path.join(import.meta.dirname, "fixtures", "probe");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dt-probe-e2e-"));
fs.writeFileSync(path.join(tmp, "asset.js"), "window.__plotsBuild = 1;\n");

// ---- a static server on an ephemeral port (no dev server: nothing here reloads unless the page asks to)
// (asset.js is served from the temp dir so a test can change the build; /@vite/client stands in for a
// dev server; every page request records what the run's LIVE status said at that moment, and the state of the
// project tree outside node_modules — nothing may be written there while the page is connected)
const pageSeen: Array<{ status: string | null; tree: string }> = [];
let statusWatch: { live: string; project: string } | null = null;
// M-a: runs once when the next page is requested (the probe's `measuring` write is done by then)
let onPage: (() => void) | null = null;
function treeState(root: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else { const st = fs.statSync(f); out.push(`${path.relative(root, f)} ${st.mtimeMs} ${st.size}`); }
    }
  };
  walk(root);
  return out.sort().join("\n");
}
// with ?hold=1 the SECOND request of a URL (the page's own reload) gets everything but </body> at once and the rest
// 3 s later — the re-run's goto cuts that load short, and its response body never settles in Playwright
const holdSeen = new Map<string, number>();
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url || "/", "http://x").pathname;
  if (pathname === "/asset.js" || pathname === "/@vite/client") {
    const body = pathname === "/asset.js" && fs.existsSync(path.join(tmp, "asset.js")) ? fs.readFileSync(path.join(tmp, "asset.js")) : "/* vite client stand-in */";
    res.writeHead(200, { "content-type": "text/javascript" });
    res.end(body);
    return;
  }
  // a document whose body never ends; it moves on by itself after 300 ms (closed by finish())
  if (pathname === "/held-page.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.write("<!doctype html><p>loading</p><script>setTimeout(() => location.replace(\"/staff-directory.html?mode=held-doc-done\"), 300)</script>");
    return;
  }
  // a page that renders, then sends itself to a server that never answers and cancels that with
  // window.stop() (an image that never loads keeps its load from firing); a 204; a download
  if (pathname === "/hang.png" || pathname === "/hangdoc") return; // never answered (closed by finish())
  if (pathname === "/abort-self.html") {
    const html = fs.readFileSync(path.join(FIX, "staff-directory.html"), "utf8");
    const extra = "<img src=\"/hang.png\" alt=\"\"><script>setTimeout(() => { location.href = \"/hangdoc\"; setTimeout(() => window.stop(), 300); }, 300)</script>";
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html.replace("</body>", extra + "</body>"));
    return;
  }
  // a page that sends itself to a login page 300 ms after load (an expired session), and that login page
  if (pathname === "/session-bounce") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end("<!doctype html><p>checking the session</p><script>addEventListener(\"load\", () => setTimeout(() => location.replace(\"/login-wall\"), 300))</script>");
    return;
  }
  if (pathname === "/login-wall") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end("<!doctype html><h1>Sign in</h1><form><input name=\"user\"></form>"); return; }
  if (pathname === "/no-content") { res.writeHead(204); res.end(); return; }
  if (pathname === "/download") { res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": "attachment; filename=x.bin" }); res.end("x"); return; }
  const name = path.basename(pathname);
  if (onPage !== null) { const f = onPage; onPage = null; f(); }
  if (statusWatch !== null) pageSeen.push({ status: fs.existsSync(statusWatch.live) ? fs.readFileSync(statusWatch.live, "utf8") : null, tree: treeState(statusWatch.project) });
  const file = path.join(FIX, name);
  if (!name.endsWith(".html") || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  const html = fs.readFileSync(file, "utf8");
  const n = (holdSeen.get(req.url || "") ?? 0) + 1;
  holdSeen.set(req.url || "", n);
  const cut = html.indexOf("</body>");
  if (new URL(req.url || "/", "http://x").searchParams.get("hold") === "1" && n === 2 && cut > 0) {
    res.write(html.slice(0, cut));
    setTimeout(() => res.end(html.slice(cut)), 3000).unref();
    return;
  }
  res.end(html);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const addr = server.address();
const port = addr !== null && typeof addr === "object" ? (addr satisfies AddressInfo).port : 0;
const url = (mode?: string): string => `http://127.0.0.1:${port}/staff-directory.html${mode ? `?mode=${mode}` : ""}`;

// async spawn (runNode in ./pool.ts): the server above lives in THIS process, so a spawnSync would block it from answering
// These runs check measuring, not behaviour — `--behaviour off` keeps them fast (test/verify-probe-behaviour-e2e.test.ts
// runs the behaviour checks); the probe takes it only with the test-only env var
const behaviourOff = (args: string[]): string[] => (args.includes("--check") || args.includes("--behaviour") ? args : [...args, "--behaviour", "off"]);
// The staff-directory pages leave the frame root untagged (the probe finds it by size and fill), so the frame tag the
// probe waits for by default never shows there: those runs pass --ready none, so they do not wait out --timeout first.
// The shell-rings and loom pages tag their root and keep the default, as does the run that checks the default on a
// redirect; the runs that check the untagged root's way out keep it through probeDefaultReady.
const TAGGED_ROOT = /\/(shell-rings|loom-queue-owner-hover)\.html$|\/session-bounce$/;
const readyNone = (args: string[]): string[] =>
  args.includes("--check") || args.includes("--ready") || TAGGED_ROOT.test(args[args.indexOf("--url") + 1] ?? "") ? args : [...args, "--ready", "none"];
const probe = (args: string[]): Promise<Run> => runNode(tmp, BUNDLE, readyNone(behaviourOff(args)), 0, { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" });
/** a probe with the default --ready (the frame's tag), whatever the page */
const probeDefaultReady = (args: string[]): Promise<Run> => runNode(tmp, BUNDLE, behaviourOff(args), 0, { ...process.env, [BEHAVIOUR_OFF_ENV]: "1" });
// (a probe without --run keeps its run's status in the run cache of the expectation's dir — tmp has no package.json, so
// that is <os tmpdir>/designtwin-verify/<key>/: removed with tmp)
const finish = (): void => {
  server.closeAllConnections(); server.close();
  fs.rmSync(path.dirname(liveStatusFile(path.join(tmp, SET))), { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
};

// ---- the expectation, from the real --expect
// (--out is the verify directory: the set is named by the frame's node, Staff_Directory__50_1)
const SET = "Staff_Directory__50_1";
const exp = runSync(process.execPath, [path.join(ROOT, "design-to-code", "verify-screen.ts"), "--expect", path.join(FIX, "staff-directory.json"), "--out", tmp]);
const expected = path.join(tmp, SET + ".expected.json");
if (exp.status !== 0 || !fs.existsSync(expected)) { check("verify-screen --expect wrote the expectation", false); finish(); report(); }

console.log("verify-probe e2e — the built bundle in a real chromium:");
const pre = await probe(["--check", "--project", ROOT]);
if (pre.status === 3) {
  const reason = pre.stderr.split("\n")[0] || "renderer unavailable";
  if (process.env.CI !== "true") { console.log(`SKIPPED (no playwright: ${reason})`); finish(); process.exit(0); }
  check(`the renderer is available in CI — ${reason}`, false);
  finish();
  report();
}
check("--check resolves the repo's playwright and launches chromium (exit 0)", pre.status === 0 && /^ok {2}playwright /.test(pre.stdout));

const read = (base: string): VerifyMeasured | null => readJsonOrNull(base + ".measured.json", isVerifyMeasured);
// --out is the directory the files go to (a new one ends in a separator); the expectation's set names them: <dir>/<SET>
const outOf = (base: string): string => path.dirname(base) + path.sep;
const node = (m: VerifyMeasured | null, id: string): MeasuredNode | undefined => (m?.nodes || []).find((n) => n.nodeId === id);
const styleOf = (n: MeasuredNode | undefined, k: string): unknown => (n && n.styles ? n.styles[k] : undefined);

// ---- the main page: measuring, identity
const base = path.join(tmp, "run1", SET);
const r1 = await probe(["--expected", expected, "--url", url(), "--out", outOf(base), "--project", ROOT]);
const m1 = read(base);
check("a clean page → exit 0, measured.json (a valid VerifyMeasured) and the screenshot written", r1.status === 0 && m1 !== null && fs.existsSync(base + ".png"));
if (r1.status !== 0) console.log(r1.stderr);

// no --run: a run of its own, keyed (like --run's) by the expectation's set (its dir + its name) — the measured file names it,
// and its `done` (published beside the expectation) records that file's sha, so --compare judges it by that run
const ownRunOf = (stderr: string): string => /^run {4}(\S+) — this probe's own \(no --run\)/m.exec(stderr)?.[1] ?? "";
const statusOf = (f: string): { phase?: unknown; rev?: unknown; runId?: unknown; measuredSha256?: unknown; by?: unknown; ownRun?: unknown } | null => readJsonOrNull(f, isJsonObject);
const own1 = ownRunOf(r1.stderr);
const live1 = liveStatusFile(path.join(tmp, SET));
const st1 = statusOf(live1), pub1 = statusOf(path.join(tmp, SET + ".status.json"));
const sha1 = fs.existsSync(base + ".measured.json") ? crypto.createHash("sha256").update(fs.readFileSync(base + ".measured.json")).digest("hex") : "";
check("no --run → a run of its own: `run <id>` on stderr, measured.runId = that id; its live status `done` rev 2 by verify-probe, measuredSha256 = the measured file's; the same doc, without its ownRun (pid, host), published as <Screen>.status.json beside the expectation",
  /^\d{8}T\d{6}Z-[0-9a-f]{6}$/.test(own1) && m1?.runId === own1 && st1?.runId === own1 && st1.phase === "done" && st1.rev === 2 && st1.by === "verify-probe" && st1.measuredSha256 === sha1
  && isJsonObject(st1.ownRun) && st1.ownRun.pid !== process.pid && pub1 !== null && !("ownRun" in pub1) && JSON.stringify({ ...pub1, ownRun: st1.ownRun }) === JSON.stringify(st1));
const cmp1 = runSync(process.execPath, [path.join(ROOT, "design-to-code", "verify-screen.ts"), "--compare", expected, base + ".measured.json", "--out", path.dirname(base)]);
const rep1 = readJsonOrNull(path.join(path.dirname(base), SET + ".report.json"), isJsonObject);
const inputs1 = rep1 !== null && isJsonObject(rep1.inputs) ? rep1.inputs : null;
check("…--compare finds that run by the expectation's dir: no integrity reason, report.inputs.runId = the run",
  cmp1.status !== 2 && rep1 !== null && Array.isArray(rep1.integrity) && rep1.integrity.length === 0 && inputs1?.runId === own1);
if (rep1 === null || !Array.isArray(rep1.integrity) || rep1.integrity.length) console.log(cmp1.stderr);

const nav3 = node(m1, "50:3");
check("'Shift Planner' (also a page <h1> and a closed dialog's <h2>) → the sidebar <button>, matchedBy text", nav3?.matchedBy === "text" && styleOf(nav3, "tag") === "button" && styleOf(nav3, "fontSize") === 12 && /button:nth-child\(1\)$/.test(nav3.selector || ""));
check("an untagged container with no text → notMeasured 'tag it', not a guess", (m1?.notMeasured || []).some((n) => isJsonObject(n) && n.nodeId === "50:2" && typeof n.why === "string" && /tag it/.test(n.why)));

check("transparent <body>, painted #root > div → frame.via size-and-fill on that div", m1?.frame?.via === "size-and-fill" && m1.frame.selector === "html > body:nth-child(2) > div:nth-child(2) > div:nth-child(1)");
check("the frame's own spec is measured on it (matchedBy frame, its paint, x/y 0)", node(m1, "50:1")?.matchedBy === "frame" && styleOf(node(m1, "50:1"), "backgroundColor") === "rgb(29, 29, 31)" && styleOf(node(m1, "50:1"), "x") === 0);

const btn = node(m1, "50:4");
const tb = styleOf(btn, "textBox");
check("TEXT id on a 188×32 weight-500 <button> → typography from the inner <span> (textFrom span, fontWeight 400)", btn?.textFrom === "span" && styleOf(btn, "fontWeight") === 400 && styleOf(btn, "width") === 188 && btn.textFromMixed === undefined);
check("textBox {x, w} is the text run's, frame-relative", isJsonObject(tb) && typeof tb.x === "number" && typeof tb.w === "number" && tb.w > 30 && tb.w < 188);

const everyKey = (m1?.nodes || []).every((n) => STYLE_KEYS.every((k) => n.styles !== undefined && k in n.styles && (n.styles[k] !== null || typeof (n.unmeasured || {})[k] === "string")));
check("every STYLE_KEY on every node; every null has a reason", (m1?.nodes || []).length > 0 && everyKey);
check("inline SVG path fill read (fillSource svg)", styleOf(node(m1, "50:5"), "fill") === "rgb(255, 136, 0)" && node(m1, "50:5")?.fillSource === "svg");
check("<img> spec → fill null, fillSource img, with the reason", styleOf(node(m1, "50:6"), "fill") === null && node(m1, "50:6")?.fillSource === "img" && /<img>/.test((node(m1, "50:6")?.unmeasured || {}).fill || ""));

const row = node(m1, "50:7");
const hov = row?.states?.hover;
const hovStyles = hov && isJsonObject(hov) && isJsonObject(hov.styles) ? hov.styles : null;
check("a spec drawn hovered → states.hover measured with the hover paint; rest keeps the resting paint", styleOf(row, "backgroundColor") === "rgb(18, 19, 25)" && hovStyles?.backgroundColor === "rgb(70, 70, 79)");

const edit = node(m1, "50:11");
const editHover = edit?.states?.hover;
const editHov = editHover && isJsonObject(editHover) && isJsonObject(editHover.styles) ? editHover.styles : null;
check("hover-only content that is display:none at rest → matched by tag, revealed by hovering its tagged row, measured in states.hover", edit?.matchedBy === "tag"
  && styleOf(edit, "width") === 0 && editHov?.width === 40 && editHov.backgroundColor === "rgb(10, 132, 255)");
const search = node(m1, "50:12");
const foc = search?.states?.focus;
const focStyles = foc && isJsonObject(foc) && isJsonObject(foc.styles) ? foc.styles : null;
check("a focus spec on a focusable <input> → focused from the keyboard (focusVia keyboard), :focus-visible paint in states.focus", search?.focusVia === "keyboard"
  && styleOf(search, "backgroundColor") === "rgb(18, 19, 25)" && focStyles?.backgroundColor === "rgb(44, 44, 52)");
const card = node(m1, "50:13");
check("a focus spec on a non-focusable <div> → no states.focus (its resting styles are not recorded as focus), a note says why", card !== undefined && card.states === undefined && /not focusable/.test(card.note || ""));
check("the same date designed in two tagged rows, built only in the first → the first row's date is its spec's; the second is notMeasured 'not inside', never the first row's cell",
  node(m1, "50:15")?.matchedBy === "text" && node(m1, "50:17") === undefined
  && (m1?.notMeasured || []).some((n) => isJsonObject(n) && n.nodeId === "50:17" && typeof n.why === "string" && /not inside data-dt-node="50:16"/.test(n.why)));
const ph = node(m1, "50:18");
check("an input placeholder shares the tagged <input> with the field's spec; its null textBox says 'input placeholder', not 'not a TEXT node'", ph?.matchedBy === "text"
  && styleOf(ph, "placeholderText") === "Find staff" && styleOf(ph, "placeholderColor") === "rgb(138, 138, 138)" && /input placeholder/.test((ph.unmeasured || {}).textBox || ""));
const rowHov = row?.states?.hover;
check("states.hover keeps nulls with their reasons (a value not read in the state is not the resting one)", isJsonObject(rowHov) && isJsonObject(rowHov.styles) && rowHov.styles.fill === null
  && isJsonObject(rowHov.unmeasured) && typeof rowHov.unmeasured.fill === "string");
const notePh = node(m1, "50:23");
check("a placeholder nested under its tagged field frame is measured on that field's <input> (its own tag counts as inside)", notePh?.matchedBy === "text" && styleOf(notePh, "placeholderText") === "Add a note");
const lbl = node(m1, "50:25");
check("a label written straight into its tagged <button> shares it: typography from the button, box null with the reason", lbl?.matchedBy === "text" && lbl.textFrom === "button"
  && styleOf(lbl, "fontSize") === 13 && styleOf(lbl, "width") === null && /shares the element of data-dt-node="50:24"/.test((lbl.unmeasured || {}).width || "") && node(m1, "50:24")?.matchedBy === "tag");
const refTb = styleOf(node(m1, "50:27"), "textBox");
const textOnlyWidth = isJsonObject(refTb) && typeof refTb.w === "number" ? refTb.w : -100;
const ltb = styleOf(lbl, "textBox");
check("the shared label's textBox covers its own text node, not the icon beside it (w within 1px of the text's own width, x after the icon)",
  isJsonObject(ltb) && typeof ltb.w === "number" && typeof ltb.x === "number" && Math.abs(ltb.w - textOnlyWidth) <= 1 && ltb.x > 12);
const glyph = node(m1, "50:26");
const gf = glyph?.states?.focus;
check("a focus spec on a non-focusable <span> inside a <button> focuses the button (closest), from the keyboard", glyph?.focusVia === "keyboard"
  && isJsonObject(gf) && isJsonObject(gf.styles) && gf.styles.backgroundColor === "rgb(255, 204, 0)");
const twin = (id: string): boolean => (m1?.notMeasured || []).some((n) => isJsonObject(n) && n.nodeId === id && typeof n.why === "string" && /matched for 2 specs/.test(n.why));
check("'Open shifts' and 'open shifts' both land on the one <p> (exact / case-insensitive): claimOnce keeps it from both", twin("50:20") && twin("50:21"));
const paths = (m1?.nodes || []).filter((n) => !["50:18", "50:23", "50:25"].includes(n.nodeId)).map((n) => n.selector);
check("no element is claimed by two specs", new Set(paths).size === paths.length);

const sha = crypto.createHash("sha256").update(fs.readFileSync(BUNDLE)).digest("hex");
const pwVersion = readJsonOrNull(path.join(ROOT, "node_modules", "playwright", "package.json"), isJsonObject)?.version;
const pluginVersion = readJsonOrNull(path.join(ROOT, "claude-plugin", ".claude-plugin", "plugin.json"), isJsonObject)?.version;
check("probe identity: sha256 of the bundle bytes, plugin version, the installed playwright, the browser version", m1?.probe?.sha256 === sha && m1.probe.version === pluginVersion
  && m1.probe.playwright.package === "playwright" && m1.probe.playwright.version === pwVersion && m1.probe.browser.name === "chromium" && m1.probe.browser.version.length > 0);
const c = m1?.matchedByCensus || {};
check("matchedByCensus counts every spec once (tag + text + frame + notMeasured = specs)", (c.tag ?? 0) + (c.sharedPath ?? 0) + (c.text ?? 0) + (c.textOrdinal ?? 0) + (c.position ?? 0) + (c.frame ?? 0) + (c.notMeasured ?? 0) === 25 && c.notMeasured === 4);
check("a quiet page: no navigation after the initial load, no re-run", m1?.navigation?.afterInitialLoad === 0 && m1.navigation.reruns === 0);

// [out] the older spelling `--out <dir>/<the set>` still writes there, with a note naming the directory to pass instead
const bOld = path.join(tmp, "run-older", SET);
const rOld = await probe(["--expected", expected, "--url", url(), "--out", bOld, "--project", ROOT]);
if (rOld.status !== 0) console.log(rOld.stderr);
check("[out] --out <dir>/<SET> (the older spelling) → exit 0, the files at <dir>/<SET>, the note 'pass the directory <dir>', the next line's --out the directory",
  rOld.status === 0 && read(bOld) !== null && rOld.stderr.includes(`note  --out ${bOld} names the set: pass the directory ${path.dirname(bOld)}`)
  && (/^next {2}.+$/m.exec(rOld.stderr)?.[0] ?? "").endsWith(` --out ${shellArg(path.dirname(bOld))}`));

// ---- reloads
const allTagged = (m: VerifyMeasured | null): boolean => ["50:4", "50:5", "50:6", "50:7", "50:12", "50:14"].every((id) => node(m, id)?.matchedBy === "tag");
const b2 = path.join(tmp, "run2", SET);
const r2 = await probe(["--expected", expected, "--url", url("reload-once"), "--out", outOf(b2), "--project", ROOT]);
const m2 = read(b2);
check("the page reloads once 200ms after load → absorbed by the readiness wait: exit 0, afterInitialLoad 1, every tagged spec resolved", r2.status === 0 && m2?.navigation?.afterInitialLoad === 1 && m2.navigation.reruns === 0 && allTagged(m2));

const b3 = path.join(tmp, "run3", SET);
const r3 = await probe(["--expected", expected, "--url", url("reload-on-first-hover"), "--out", outOf(b3), "--project", ROOT]);
const m3 = read(b3);
// (this check is timing-sensitive — print what the probe said when it fails)
if (!(r3.status === 0 && m3?.navigation?.reruns === 1 && allTagged(m3))) console.log(`first-hover reload run: exit ${r3.status}, reruns ${m3?.navigation?.reruns ?? "-"}\n${r3.stderr}`);
check("a reload DURING measurement (first hover) → one full re-run: exit 0, reruns 1, every tagged spec resolved", r3.status === 0 && m3?.navigation?.reruns === 1 && allTagged(m3));

// the same, but the reload's response holds its last bytes for 3 s — the re-run's goto aborts it mid-body. The probe
// waits only for its current pass's bodies, and at most 2 s: exit 0 well inside --max-time (not the --max-time exit 4)
const b3h = path.join(tmp, "run3h", SET);
const t3h = Date.now();
const r3h = await probe(["--expected", expected, "--url", `${url("reload-on-first-hover")}&hold=1`, "--out", outOf(b3h), "--project", ROOT, "--max-time", "30000"]);
const took3h = Date.now() - t3h;
const m3h = read(b3h);
if (r3h.status !== 0) console.log(`held-reload run: exit ${r3h.status} after ${took3h} ms\n${r3h.stderr}`);
check(`a reload during measurement whose response body never completes (aborted by the re-run's goto) → exit 0 in ${Math.round(took3h / 1000)} s (< 20 s, --max-time 30 s), reruns 1, every tagged spec resolved`,
  r3h.status === 0 && took3h < 20_000 && m3h?.navigation?.reruns === 1 && allTagged(m3h));

// a document response cut short by the page's own next navigation IN the measured pass — its body never settles;
// the wait for the pass's bodies is bounded (2 s) and the unread one is named in a note (no hang until --max-time, exit 4);
// Playwright <= 1.64 leaves that body pending (the 2 s wait), 1.65+ rejects it at once ("navigated away from")
const b3s = path.join(tmp, "run3s", SET);
const t3s = Date.now();
const r3s = await probe(["--expected", expected, "--url", url("held-doc"), "--out", outOf(b3s), "--project", ROOT, "--max-time", "30000"]);
const took3s = Date.now() - t3s;
const m3s = read(b3s);
if (r3s.status !== 0) console.log(`held-document run: exit ${r3s.status} after ${took3s} ms ${JSON.stringify(m3s?.navigation)} ${JSON.stringify(m3s?.notes)}\n${r3s.stderr}`);
check(`a same-pass document load cut short by the next navigation → exit 0 in ${Math.round(took3s / 1000)} s (< 20 s), re-runs 0, the page it moved on to measured, a note naming the unread document`,
  r3s.status === 0 && took3s < 20_000 && m3s?.navigation?.reruns === 0 && allTagged(m3s)
  && (m3s.notes || []).some((n) => /^build identity: 1 same-origin response body\(ies\) not hashed — \/held-page\.html \((?:not received within 2 s — )?a load cut short by another navigation\)/.test(n)));

const b4 = path.join(tmp, "run4", SET);
const r4 = await probe(["--expected", expected, "--url", url("reload-on-every-hover"), "--out", outOf(b4), "--project", ROOT]);
check("reloaded during measurement twice → exit 4, nothing written, the watch-tree hint and the navigation log printed", r4.status === 4 && !fs.existsSync(b4 + ".measured.json") && !fs.existsSync(b4 + ".png")
  && /watch tree/.test(r4.stderr) && /navigation log/.test(r4.stderr));

const b5 = path.join(tmp, "run5", SET);
const r5 = await probe(["--expected", expected, "--url", url("reload-forever"), "--out", outOf(b5), "--project", ROOT, "--timeout", "2500"]);
check("a page that keeps reloading after load → exit 4, nothing written", r5.status === 4 && !fs.existsSync(b5 + ".measured.json") && /kept navigating/.test(r5.stderr));

const b6 = path.join(tmp, "run6", SET);
const r6 = await probe(["--expected", expected, "--url", `http://127.0.0.1:${port}/missing.html`, "--out", outOf(b6), "--project", ROOT, "--ready", "#never", "--timeout", "1500"]);
check("--ready never visible → exit 4, nothing written", r6.status === 4 && !fs.existsSync(b6 + ".measured.json"));

// the default --ready (the frame's tag): a redirect after load is the page not being the screen — never "kept
// navigating", never the dev-server advice
const b6r = path.join(tmp, "run6r", SET);
const r6r = await probe(["--expected", expected, "--url", `http://127.0.0.1:${port}/session-bounce`, "--out", outOf(b6r), "--project", ROOT, "--timeout", "1500"]);
check("[ready] a location.replace to a login page after load (default --ready) → exit 4 'never became visible (the page shows 0 of the expectation's N own tags — fewer than half)' + the default-ready hint; no 'kept navigating', no watch-tree advice; nothing written",
  r6r.status === 4 && /never became visible \(the page shows 0 of the expectation's \d+ own tags — fewer than half\)/.test(r6r.stderr)
  && r6r.stderr.includes("is the default --ready (the frame's tag), and the page shows too few of the expectation's own tags to be the screen")
  && !/kept navigating|watch tree/.test(r6r.stderr) && !fs.existsSync(b6r + ".measured.json"));

// ---- watchdog, --run status, build identity
const b7 = path.join(tmp, "run7", SET);
const t7 = Date.now();
const r7 = await probe(["--expected", expected, "--url", url("busy"), "--out", outOf(b7), "--project", ROOT, "--max-time", "4000"]);
const took7 = Date.now() - t7;
check(`a page whose script never yields + --max-time 4000 → exit 4 within ~8 s (took ${took7} ms), nothing written, says --max-time`,
  r7.status === 4 && took7 < 12_000 && !fs.existsSync(b7 + ".measured.json") && !fs.existsSync(b7 + ".png") && /--max-time/.test(r7.stderr) && /nothing written/.test(r7.stderr));
if (r7.status !== 4) console.log(r7.stderr);
check("--max-time must be a positive number → exit 2", (await probe(["--expected", expected, "--url", url(), "--max-time", "0"])).status === 2);

// --run: the status of the expectation's verify dir, written LIVE in the run cache (a consumer project: package.json +
// node_modules beside design/verify); --out elsewhere (a staging dir) holds the files
const projDir = path.join(tmp, "app");
const vdir = path.join(projDir, "design", "verify");
fs.mkdirSync(vdir, { recursive: true });
fs.mkdirSync(path.join(projDir, "node_modules"));
fs.writeFileSync(path.join(projDir, "package.json"), "{\"name\":\"staff-app\",\"private\":true}\n");
fs.copyFileSync(expected, path.join(vdir, SET + ".expected.json"));
const liveFile = liveStatusFile(path.join(vdir, SET));
const stage = path.join(tmp, "stage", SET);
const treeBefore = treeState(projDir);
statusWatch = { live: liveFile, project: projDir };
const r8 = await probe(["--expected", path.join(vdir, SET + ".expected.json"), "--url", url(), "--out", outOf(stage), "--project", ROOT, "--run", "run-e2e-1"]);
statusWatch = null;
const readStatus = (f: string): { phase?: unknown; rev?: unknown; runId?: unknown; measuredSha256?: unknown; by?: unknown } | null => readJsonOrNull(f, isJsonObject);
const seenStatus = pageSeen.map((p) => (p.status === null ? null : ((): unknown => { try { const v: unknown = JSON.parse(p.status); return v; } catch { return null; } })()));
check("with --run, every page request saw the live status the probe wrote BEFORE launch (measuring, rev 1) in node_modules/.cache/designtwin-verify/",
  r8.status === 0 && pageSeen.length > 0 && liveFile.includes(path.join("node_modules", ".cache", "designtwin-verify")) && seenStatus.every((v) => isJsonObject(v) && v.phase === "measuring" && v.rev === 1 && v.runId === "run-e2e-1"));
check("while the page was connected, nothing in the project tree (outside node_modules) was created or modified",
  pageSeen.length > 0 && pageSeen.every((p) => p.tree === treeBefore) && !fs.existsSync(path.join(vdir, SET + ".status.json")));
const st8 = readStatus(liveFile);
const m8 = read(stage);
check("after close: status `measured` rev 2 by verify-probe, measuredSha256 = sha256 of the measured file; measured.runId = the run",
  st8?.phase === "measured" && st8.rev === 2 && st8.by === "verify-probe" && st8.runId === "run-e2e-1" && fs.existsSync(stage + ".measured.json")
  && st8.measuredSha256 === crypto.createHash("sha256").update(fs.readFileSync(stage + ".measured.json")).digest("hex") && m8?.runId === "run-e2e-1");
check("the status is the verify dir's (live, run cache), not in the --out staging dir, and not in design/verify until done; no tmp files left", !fs.existsSync(stage + ".status.json") && treeState(projDir) === treeBefore && fs.existsSync(path.dirname(stage)) && !fs.readdirSync(path.dirname(stage)).some((f) => f.includes(".tmp-")));
// each later --run below names a new run: a --run is written only while the status names no other run that has not ended
writeStatus(path.join(vdir, SET), { runId: "run-e2e-1", phase: "failed", by: "orchestrator", detail: "test over" });

// The two refused-write blocks make a directory read-only with chmod; on Windows that refuses nothing.
const NO_READONLY_DIRS = process.platform === "win32" ? "mode bits do not make a directory read-only on Windows — chmod 0o555 / 0o000 refuses nothing" : null;

// M-a: the run cache turns read-only while the page is measured — the `measured` status write is refused: the
// measured file stays, exit 0, and a warning names the --status command that records it
if (NO_READONLY_DIRS !== null) console.log(`  (skipped: a refused post-measure status write — ${NO_READONLY_DIRS})`);
else {
  const cache10 = path.dirname(liveFile);
  const stage10 = path.join(tmp, "stage10", SET);
  onPage = () => fs.chmodSync(cache10, 0o555);
  const r10 = await probe(["--expected", path.join(vdir, SET + ".expected.json"), "--url", url(), "--out", outOf(stage10), "--project", ROOT, "--run", "run-e2e-10"]);
  onPage = null;
  fs.chmodSync(cache10, 0o755);
  const st10 = readStatus(liveFile);
  check(`a refused post-measure status write → exit 0, the measured file stays, a warning naming the cache and \`--status ${SET} --phase measured --run run-e2e-10\`, no stack`,
    r10.status === 0 && fs.existsSync(stage10 + ".measured.json") && /warning {2}run cache \S+ is not writable \(sandbox write scope\?\)/.test(r10.stderr)
    && r10.stderr.includes(`--status ${SET} --phase measured --run run-e2e-10 --dir `) && !/\n\s+at /.test(r10.stderr) && st10?.phase === "measuring" && st10.runId === "run-e2e-10");
  if (r10.status !== 0) console.log(r10.stderr);
  check("…the warning says which write was refused and that the live status still says measuring (compare: incomplete)",
    /the run cache refused the probe's `measured` status write for run run-e2e-10 — the live status still says measuring/.test(r10.stderr));
  writeStatus(path.join(vdir, SET), { runId: "run-e2e-10", phase: "failed", by: "orchestrator", detail: "test over" });
}

// the orchestrator ends the run while the page is measured → the probe writes no files, exits 2,
// and the ended status stays (no measured.json, PNG, diff or behaviour screenshot written, no exit 0, no "next --compare")
const stageA1 = path.join(tmp, "stageA1", SET);
onPage = () => writeStatus(path.join(vdir, SET), { runId: "run-e2e-12", phase: "failed", by: "agent", detail: "gave up" });
const rA1 = await probe(["--expected", path.join(vdir, SET + ".expected.json"), "--url", url(), "--out", outOf(stageA1), "--project", ROOT, "--run", "run-e2e-12"]);
onPage = null;
const stA1 = readStatus(liveFile);
const leftA1 = fs.existsSync(path.dirname(stageA1)) ? fs.readdirSync(path.dirname(stageA1)) : [];
check("a run ended while the page is measured → exit 2, nothing in --out's directory (no measured file, screenshot or diff), the failed status unchanged, no next step",
  rA1.status === 2 && leftA1.length === 0 && stA1?.phase === "failed" && stA1.runId === "run-e2e-12"
  && rA1.stderr.includes("run run-e2e-12 already ended at failed (gave up)") && !/^next /m.test(rA1.stderr) && !fs.existsSync(lockFileOfStatus(path.join(vdir, SET))));
if (rA1.status !== 2 || leftA1.length) console.log(`${rA1.stderr}\n  left: ${leftA1.join(", ")}`);

// the rest of the run protocol (another run opened, started and ended, or its own run replaced while the page is measured,
// each with its record refused too; own-run abandonment; failed attempts) is checked against the participant itself —
// test/verify-run.test.ts, "the run participant"

// a project whose path holds a space, and a run cache refusing every status write of the run (measuring
// too): the warning says no live status exists (compare: unrecorded); its recovery command and the `next` line
// run as printed; the recovery records the measured file's sha
if (NO_READONLY_DIRS !== null) console.log(`  (skipped: every status write refused, its recovery and next commands — ${NO_READONLY_DIRS})`);
else {
  const spaced = path.join(tmp, "staff app");
  const svdir = path.join(spaced, "design", "verify");
  fs.mkdirSync(svdir, { recursive: true });
  fs.mkdirSync(path.join(spaced, "node_modules"));
  fs.writeFileSync(path.join(spaced, "package.json"), "{\"name\":\"staff-app\",\"private\":true}\n");
  fs.copyFileSync(expected, path.join(svdir, SET + ".expected.json"));
  const sBase = path.join(svdir, SET);
  const sLive = liveStatusFile(sBase);
  const sStage = stageDirOf(sBase, "run-e2e-11");
  fs.mkdirSync(sStage, { recursive: true });
  fs.chmodSync(path.dirname(sLive), 0o555);
  const r11 = await probe(["--expected", path.join(svdir, SET + ".expected.json"), "--url", url(), "--out", sStage, "--project", ROOT, "--run", "run-e2e-11"]);
  fs.chmodSync(path.dirname(sLive), 0o755);
  const recovery = /with: (bun --no-install --no-env-file .*--phase measured --run run-e2e-11 --dir .*)$/m.exec(r11.stderr)?.[1] ?? "";
  check("every status write refused → exit 0, the warning says no live status exists and --compare will report the run as unrecorded",
    r11.status === 0 && !fs.existsSync(sLive) && /no live status of the run exists, so --compare will report the run as unrecorded/.test(r11.stderr) && recovery !== "");
  if (r11.status !== 0) console.log(r11.stderr);
  if (POSIX_SH === null) console.log("(skipped: no sh on PATH — the printed commands are POSIX-shell quoted, run through Git Bash on Windows)");
  else {
    const sh = POSIX_SH;
    const next11 = /^next {2}(.+)$/m.exec(r11.stderr)?.[1] ?? "";
    const c11 = spawnSync(sh, ["-c", next11], { cwd: os.tmpdir(), encoding: "utf8" });
    check("the printed `next` --compare runs as printed from another directory (paths with a space) → incomplete: 'no status of that run records it'",
      c11.status === 1 && /no status of that run records it/.test(fs.existsSync(path.join(sStage, SET + ".report.json")) ? fs.readFileSync(path.join(sStage, SET + ".report.json"), "utf8") : ""));
    // an empty recovery (no warning printed) would run as `sh -c ""` and pass on the probe's own status write
    const rec11 = spawnSync(sh, ["-c", recovery], { cwd: os.tmpdir(), encoding: "utf8" });
    const st11 = readStatus(sLive);
    check("the printed recovery runs as printed → status measured, measuredSha256 = the staged measured file",
      recovery !== "" && rec11.status === 0 && st11?.phase === "measured" && st11.runId === "run-e2e-11" && st11.measuredSha256 === crypto.createHash("sha256").update(fs.readFileSync(path.join(sStage, SET + ".measured.json"))).digest("hex"));
    if (rec11.status !== 0) console.log(rec11.stderr);
  }
}

const bd = m1?.build;
check("measured.build: the url, mode static, same-origin assets hashed (document + asset.js), git state of the project", bd !== undefined && bd.url === url() && bd.mode === "static" && bd.assets === 2
  && /^[0-9a-f]{64}$/.test(bd.assetsSha256) && (bd.gitHead === null || /^[0-9a-f]{40}$/.test(bd.gitHead)) && (bd.gitDirty === null || typeof bd.gitDirty === "boolean"));
check("the same build served again → the same assetsSha256", m8?.build?.assetsSha256 !== undefined && m8.build.assetsSha256 === bd?.assetsSha256);
fs.writeFileSync(path.join(tmp, "asset.js"), "window.__plotsBuild = 2;\n");
const b9 = path.join(tmp, "run9", SET);
const r9 = await probe(["--expected", expected, "--url", url("vite"), "--out", outOf(b9), "--project", ROOT, "--ready", "none"]);
const m9 = read(b9);
check("the fixture's JS changed → a different assetsSha256; /@vite/client served → mode vite-dev", r9.status === 0 && m9?.build !== undefined && m9.build.assetsSha256 !== bd?.assetsSha256 && m9.build.mode === "vite-dev");

// ---- the default --ready on the untagged staff-directory root: the frame's tag never shows, so the page is the screen
// only when it shows at least half of the expectation's 24 own tags (11 show at load here)
const bUr = path.join(tmp, "run-untagged-root", SET);
const rUr = await probeDefaultReady(["--expected", expected, "--url", url("untagged-root"), "--out", outOf(bUr), "--project", ROOT, "--timeout", "3000"]);
const mUr = read(bUr);
if (rUr.status !== 0) console.log(rUr.stderr);
check("[ready] the default --ready on an untagged root whose page shows 16 of the expectation's 24 own tags → measured (exit 0), the root by size and fill, with the untagged-root note naming the 3 s wait and how the root was found",
  rUr.status === 0 && mUr?.frame?.via === "size-and-fill" && (mUr.notes || []).includes("the screen root is not tagged: [data-dt-node=\"50:1\"] (the default --ready) never showed within 3s, but the page shows " +
    "at least half of the expectation's own tags and no other screen's tagged root, so it was measured as the screen, its root found as the outermost element with the frame's size (±2 px) " +
    "and a fill — tag the root data-dt-node=\"50:1\", or pass --ready <root selector>"));
const bUf = path.join(tmp, "run-untagged-few", SET);
const rUf = await probeDefaultReady(["--expected", expected, "--url", url("untagged-few"), "--out", outOf(bUf), "--project", ROOT, "--timeout", "3000"]);
check("[ready] …a page that shows 8 of the 24 → exit 4 with the count and the default-ready hint, nothing written",
  rUf.status === 4 && rUf.stderr.includes("verify-probe: --ready '[data-dt-node=\"50:1\"]' never became visible (the page shows 8 of the expectation's 24 own tags — fewer than half): ")
  && rUf.stderr.includes("[data-dt-node=\"50:1\"] is the default --ready (the frame's tag), and the page shows too few of the expectation's own tags to be the screen")
  && !fs.existsSync(bUf + ".measured.json"));
if (rUf.status !== 4) console.log(rUf.stderr);

// ---- a shared shell tagged with another screen's ids, foreign tags, display, rings
// (the expectation is written here: its `aliases` are what --expect derives from sibling exports of the same file)
const g11Nodes: VerifySpec[] = [
  { nodeId: "60:1", name: "Rota Settings", type: "FRAME" },
  { nodeId: "I60:5;8:1", name: "Top Bar", type: "INSTANCE", aliases: ["I71:9;3:4"] },
  { nodeId: "I60:5;8:2", name: "Twin", type: "FRAME", aliases: ["I71:9;3:5", "I72:1;3:5"] },
  { nodeId: "60:20", name: "Caption", type: "TEXT" },
  { nodeId: "60:21", name: "Caption Word", type: "TEXT" },
  { nodeId: "60:30", name: "Inset Ring", type: "FRAME" },
  { nodeId: "60:31", name: "Outer Ring", type: "FRAME" },
  { nodeId: "60:32", name: "Inside Outline", type: "FRAME" },
  { nodeId: "60:33", name: "Focus Rest", type: "FRAME" },
  { nodeId: "60:34", name: "Bordered", type: "FRAME" },
  { nodeId: "60:35", name: "Offset Ring", type: "FRAME" },
  { nodeId: "60:36", name: "Raised Card", type: "FRAME" },
  { nodeId: "60:37", name: "Ringed Card", type: "FRAME" },
  { nodeId: "60:38", name: "Glow", type: "FRAME" },
  { nodeId: "60:39", name: "Soft Card", type: "FRAME" },
  { nodeId: "60:40", name: "Hard Shadow", type: "FRAME" },
  { nodeId: "60:41", name: "Bottom Rule", type: "FRAME" },
  { nodeId: "60:42", name: "Inset Bottom", type: "FRAME" },
  { nodeId: "60:43", name: "Inset Left", type: "FRAME" },
];
// (named as --expect names a set: <Layer>__<id> of its frame)
const g11Exp = path.join(tmp, "Rota_Settings__60_1.expected.json");
fs.writeFileSync(g11Exp, JSON.stringify({ frame: { nodeId: "60:1", name: "Rota Settings", w: 800, h: 600 }, nodes: g11Nodes }));
const b12 = path.join(tmp, "run12", "Rota_Settings__60_1");
const r12 = await probe(["--expected", g11Exp, "--url", `http://127.0.0.1:${port}/shell-rings.html`, "--out", outOf(b12), "--project", ROOT]);
const m12 = read(b12);
if (r12.status !== 0) console.log(r12.stderr);
const shellNode = node(m12, "I60:5;8:1");
check("a shell tagged with another screen's id for this node → matchedBy tag-alias on that <nav>, census tagAlias 1",
  r12.status === 0 && shellNode?.matchedBy === "tag-alias" && shellNode.selector === '[data-dt-node="I71:9;3:4"]' && styleOf(shellNode, "tag") === "nav" && styleOf(shellNode, "height") === 48
  && m12?.matchedByCensus?.tagAlias === 1);
check("two visible elements carry a spec's aliases → notMeasured 'ambiguous', not a guess", node(m12, "I60:5;8:2") === undefined
  && (m12?.notMeasured || []).some((n) => isJsonObject(n) && n.nodeId === "I60:5;8:2" && typeof n.why === "string" && /^ambiguous: 2 visible elements/.test(n.why)));
check("tagsNotInExpectation: every visible foreign tag (alias, stale prefix, a tag on 2 elements), sorted; hidden and frame ids left out",
  JSON.stringify(m12?.tagsNotInExpectation) === JSON.stringify({ count: 5, ids: [{ id: "88:2", elements: 2 }, { id: "I71:9;3:4", elements: 1 }, { id: "I71:9;3:5", elements: 1 }, { id: "I72:1;3:5", elements: 1 }, { id: "I99:9;7:7", elements: 1 }] }));
check("… and the probe says so on stderr", /note {2}5 data-dt-node value\(s\) on visible elements are not in the expectation \(e\.g\. 88:2, I71:9;3:4/.test(r12.stderr));
check("display on every node: <p> block, its inner <span> inline, the shell <nav> flex",
  styleOf(node(m12, "60:20"), "display") === "block" && styleOf(node(m12, "60:21"), "display") === "inline" && styleOf(shellNode, "display") === "flex"
  && (m12?.nodes || []).every((n) => typeof styleOf(n, "display") === "string"));
const ring30 = node(m12, "60:30"), ring31 = node(m12, "60:31"), out32 = node(m12, "60:32"), rest33 = node(m12, "60:33"), bord34 = node(m12, "60:34");
const greyCol = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(String(styleOf(ring30, "borderColor")));
check("Tailwind `ring-1 ring-inset` (oklch colour, the 4th of five shadows) → borderWidth 1, rgb grey, strokeFrom box-shadow, inside",
  styleOf(ring30, "borderWidth") === 1 && greyCol !== null && greyCol[1] === greyCol[2] && greyCol[2] === greyCol[3] && Number(greyCol[1]) > 150 && styleOf(ring30, "strokeFrom") === "box-shadow" && styleOf(ring30, "strokeAlign") === "inside");
check("`ring-2` without inset → borderWidth 2, its colour, outside", styleOf(ring31, "borderWidth") === 2 && styleOf(ring31, "borderColor") === "rgb(10, 132, 255)" && styleOf(ring31, "strokeAlign") === "outside");
check("`outline 1px` at offset -1px → borderWidth 1, outline colour, strokeFrom outline, inside",
  styleOf(out32, "borderWidth") === 1 && styleOf(out32, "borderColor") === "rgb(118, 118, 128)" && styleOf(out32, "strokeFrom") === "outline" && styleOf(out32, "strokeAlign") === "inside");
check("a transparent resting focus outline (offset 2px) is no stroke: borderWidth 0, borderColor null, no strokeFrom",
  styleOf(rest33, "borderWidth") === 0 && styleOf(rest33, "borderColor") === null && styleOf(rest33, "strokeFrom") === undefined);
const noStroke = (n: MeasuredNode | undefined): boolean => n !== undefined && styleOf(n, "borderWidth") === 0 && styleOf(n, "borderColor") === null && styleOf(n, "strokeFrom") === undefined;
check("two OUTER rings (`ring-2 ring-offset-2`: a white offset ring + the ring) → ambiguous, nothing read", noStroke(node(m12, "60:35")));
check("a decorative shadow (`shadow-md`: offsets, blur, negative spread) is no stroke", noStroke(node(m12, "60:36")));
check("a glow (`0 0 8px 2px`: no offset, blur > 0, spread > 0) is no stroke", noStroke(node(m12, "60:38")));
check("a single decorative shadow (`shadow-xs`: one entry, offset + blur) is no stroke", noStroke(node(m12, "60:39")));
check("a hard offset shadow (`4px 4px 0 1px`: blur 0, spread > 0, offset) is no stroke", noStroke(node(m12, "60:40")));
const ringed = node(m12, "60:37");
check("`ring-1` + `shadow-md` together → the ring is read (1, its colour, outside), the shadows ignored",
  styleOf(ringed, "borderWidth") === 1 && styleOf(ringed, "borderColor") === "rgb(10, 132, 255)" && styleOf(ringed, "strokeFrom") === "box-shadow" && styleOf(ringed, "strokeAlign") === "outside");
check("a real border beside a ring → the border (strokeFrom border, no strokeAlign)",
  styleOf(bord34, "borderWidth") === 1 && styleOf(bord34, "borderColor") === "rgb(5, 5, 5)" && styleOf(bord34, "strokeFrom") === "border" && styleOf(bord34, "strokeAlign") === undefined);
const sidesOf = (id: string): string => JSON.stringify(styleOf(node(m12, id), "borderWidths"));
check("borderWidths: a bottom-only 2px border → [0,0,2,0]; a uniform ring → its width on all four sides; no stroke → [0,0,0,0]",
  sidesOf("60:41") === "[0,0,2,0]" && sidesOf("60:30") === "[1,1,1,1]" && sidesOf("60:40") === "[0,0,0,0]");
const insB = node(m12, "60:42");
check("an inset `0 -1px 0` shadow is a bottom stroke → borderWidths [0,0,1,0], borderWidth 1, its colour, box-shadow, inside",
  sidesOf("60:42") === "[0,0,1,0]" && styleOf(insB, "borderWidth") === 1 && styleOf(insB, "borderColor") === "rgb(230, 230, 230)" && styleOf(insB, "strokeFrom") === "box-shadow" && styleOf(insB, "strokeAlign") === "inside");
check("an inset `2px 0 0` shadow in the Tailwind stack is a left stroke → borderWidths [0,0,0,2], its colour",
  sidesOf("60:43") === "[0,0,0,2]" && styleOf(node(m12, "60:43"), "borderColor") === "rgb(10, 132, 255)");

// ---- a collapsed table's shared edges, a turned icon, a word on another layer's element
const g18Cells = ["11", "12", "13", "14", "21", "51", "52", "53", "54", "55", "56", "57", "58", "61", "62", "71", "72", "73", "74", "75", "76", "91", "92", "95", "a1", "a2", "b1", "b2", "c1", "c2", "d1", "d2", "e1", "e2", "f1", "f2", "g1", "h1", "i1", "j1", "j2", "k1", "k2"];
// turned: 32–35, 37, 44, 45, 47; upright (moved, scaled, turned twice, flipped in depth, on a plain inline box): 31, 36, 38–43, 46, 48
const g18Icons: Array<[string, string, string]> = [["31", "", ""], ["32", "transform:rotate(180deg)", ""], ["33", "rotate:180deg", ""], ["34", "", "transform:scaleY(-1)"], ["35", "scale:1 -1", ""],
  ["36", "transform:translateY(2px) scale(1.5)", ""], ["37", "transform:rotate3d(0,0,1,90deg) translateZ(1px)", ""], ["38", "rotate:180deg", "rotate:180deg"], ["39", "transform:rotate(180deg)", "rotate:180deg"], ["40", "scale:1 1 -1", ""],
  ["41", "rotate:360deg", ""], ["42", "rotate:x 180deg", "scale:1 -1"], ["43", "scale:-1", "transform:rotate(180deg)"], ["44", "rotate:y 180deg", ""], ["45", "rotate:30deg", "transform:rotate(30deg)"],
  ["46", "", "display:inline;rotate:180deg"], ["47", "rotate:y 90deg", "transform-style:preserve-3d;rotate:y 90deg"], ["48", "rotate:x 60deg", "rotate:x 60deg"]];
// from inside the <svg>: 81 the drawing's own attributes, 82 a clip path's shape, 84–86 a part not shown, 88 flat again (SVG keeps no depth) → upright; 83, 87 CSS on a <g> or a link → turned
const g18Inner: Array<[string, string]> = [["81", '<g transform="rotate(180 8 8)"><path transform="scale(-1 1)" d="M2 5L8 11L14 5"/></g>'],
  ["82", '<defs><clipPath id="k"><rect style="transform:rotate(90deg)" width="16" height="16"/></clipPath></defs><path d="M2 5L8 11L14 5"/>'],
  ["83", '<g style="transform:rotate(180deg)"><path d="M2 5L8 11L14 5"/></g>'], ["84", '<path d="M2 5L8 11L14 5"/><path style="display:none;rotate:90deg" d="M2 5L8 11L14 5"/>'],
  ["85", '<path d="M2 5L8 11L14 5"/><path style="visibility:hidden;rotate:180deg" d="M2 5L8 11L14 5"/>'], ["86", '<path d="M2 5L8 11L14 5"/><g style="opacity:0"><path style="rotate:180deg" d="M2 5L8 11L14 5"/></g>'],
  ["87", '<a href="#x" style="rotate:180deg"><path d="M2 5L8 11L14 5"/></a>'], ["88", '<g style="transform-style:preserve-3d;rotate:y 120deg"><path style="rotate:y 120deg" d="M2 5L8 11L14 5"/></g>']];
const g18Nodes: VerifySpec[] = [
  { nodeId: "80:1", name: "Crew Table", type: "FRAME" },
  ...g18Cells.map((n): VerifySpec => ({ nodeId: `80:${n}`, name: `Cell ${n}`, type: "FRAME", borderWidths: [1, 0, 0, 1], borderColor: "#46464fff", ...(n === "95" ? { drawnState: "hover" as const } : {}) })),
  { nodeId: "80:15", name: "Uniform Cell", type: "FRAME", borderWidth: 1 },
  ...[...g18Icons, ...g18Inner].map(([n]): VerifySpec => ({ nodeId: `80:${n}`, name: `Icon ${n}`, type: "INSTANCE", asset: true, assetIdentity: { files: ["assets/up.svg"], ids: ["s:none"] } })),
  { nodeId: "80:80", name: "New Total", type: "TEXT", text: "14", x: 300 },
  ...["97", "98", "99", "9a"].map((n): VerifySpec => ({ nodeId: `80:${n}`, name: `Hint ${n}`, type: "TEXT", placeholder: true, placeholderText: `Hint ${n}`, placeholderColor: "#767680ff" })),
];
const g18Exp = path.join(tmp, "Crew_Table__80_1.expected.json");
fs.writeFileSync(g18Exp, JSON.stringify({ frame: { nodeId: "80:1", name: "Crew Table", w: 600, h: 900 }, nodes: g18Nodes }));
const td = (n: string, attrs = ""): string => `<td data-dt-node="80:${n}" ${attrs}>${n}</td>`;
const g18Html = path.join(tmp, "crew-table.html");
fs.writeFileSync(g18Html, `<!doctype html><style>body{margin:0}table{border-spacing:0}td{border:1px solid #46464f;width:80px;height:20px;padding:0}.c{border-collapse:collapse}#hv:hover{border-collapse:separate}</style>
<div data-dt-node="80:1" style="width:600px;height:900px">
<table class="c"><tr>${td("11")}${td("12")}</tr><tr><td data-dt-node="80:13" colspan="2">c <table class="c"><tr><td data-dt-node="80:15">n</td></tr></table></td></tr><tr><td>u</td>${td("14")}</tr></table>
<table><tr>${td("21")}<td data-dt-node="5:5">14</td></tr></table>
<table class="c" style="transform:rotate(180deg)"><tr>${td("51")}${td("52")}</tr></table>
<table class="c" dir="rtl"><tr>${td("53")}${td("54")}</tr></table>
<table class="c" style="transform:scale(.01);transform-origin:0 0"><tr>${td("55")}${td("56")}</tr></table>
<table class="c" style="writing-mode:vertical-rl"><tr>${td("57")}${td("58")}</tr></table>
<table class="c"><tr>${td("61", 'style="border-right:1px solid"')}${td("62", 'style="border-left-style:hidden"')}</tr></table>
<table class="c"><tfoot><tr>${td("76")}<td>f</td></tr></tfoot><thead><tr>${td("71")}${td("72")}</tr></thead><tbody><tr>${td("73", 'rowspan="2"')}${td("74")}</tr><tr style="display:none"><td>x</td></tr><tr>${td("75")}</tr></tbody></table>
<table class="c"><tr>${td("91", 'colspan="2"')}</tr><tr>${td("92")}</tr></table>
<table class="c"><tr>${td("a1", 'style="border-right:0"')}${td("a2", 'style="border-left:1px solid transparent"')}</tr></table>
<table class="c"><tr>${td("b1", 'style="border-right:2px solid transparent"')}${td("b2")}</tr></table>
<table class="c" style="display:block"><tbody><tr>${td("c1")}</tr></tbody><caption style="display:block">x</caption><tbody><tr>${td("c2")}</tr></tbody></table>
<table class="c"><tbody style="display:contents"><tr>${td("d1")}${td("d2")}</tr></tbody></table>
<table class="c"><tr><td>x</td>${td("e1", 'rowspan="2"')}</tr><tr>${td("e2", 'colspan="2"')}</tr></table>
<table class="c"><tr>${td("f1", 'style="border-right:1px dotted"')}${td("f2", 'style="border-left:1px solid transparent"')}</tr></table>
<style>#gen::before{content:"g"}</style><table class="c"><tr id="gen">${td("g1")}<td>y</td></tr></table>
<style>#mark::before{content:"";position:absolute;width:3px;height:20px}#off::before{content:"";display:none}</style><table class="c"><tr id="mark">${td("h1")}<td>y</td></tr></table><table class="c"><tr id="off">${td("i1")}<td>y</td></tr></table>
<table class="c"><caption style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Crew</caption><colgroup><col><col></colgroup><thead><tr>${td("j1")}<th>n</th></tr></thead><tbody><tr>${td("j2")}<td>m</td></tr></tbody></table>
<table class="c"><caption>Crew</caption><tr>${td("k1")}${td("k2")}</tr></table>
<style>.ph{color:#fff}.ph::placeholder{color:#a0a0a0;opacity:1}</style>
<input class="ph" type="date" data-dt-node="80:97" placeholder="Hint 97"><input class="ph" data-dt-node="80:98" placeholder="Hint 98"><input class="ph" type="month" data-dt-node="80:99" placeholder="Hint 99"><input class="ph" type="date" data-dt-node="80:9a">
<table class="c" id="hv"><tr>${td("95")}<td>next</td></tr></table>
${g18Icons.map(([n, style, wrap]) => `<span style="display:inline-block;${wrap}"><svg data-dt-node="80:${n}" width="16" height="16" viewBox="0 0 16 16" style="${style}"><path d="M2 5L8 11L14 5" stroke="#000"/></svg></span>`).join("")}
${g18Inner.map(([n, inner]) => `<svg data-dt-node="80:${n}" width="16" height="16" viewBox="0 0 16 16">${inner}</svg>`).join("")}
</div>`);
const b18 = path.join(tmp, "run18", "Crew_Table__80_1");
const r18 = await probe(["--expected", g18Exp, "--url", new URL(`file://${encodeURI(g18Html)}`).href, "--out", outOf(b18), "--project", ROOT]);
const m18 = read(b18);
if (r18.status !== 0) console.log(r18.stderr);
/** a cell's sharedEdges as `top|right|bottom|left`, each `<id>:<line>` (a bare `-` for an untagged neighbour) */
const edgesText = (v: unknown): string => (Array.isArray(v) ? v.map((side: unknown) => (Array.isArray(side) ? side.map((n: unknown) => (isJsonObject(n) ? `${n.outer === true ? "outer" : typeof n.dt === "string" ? n.dt.slice(3) : "-"}:${String(n.line)}` : "?")).join(",") : "?")).join("|") : String(v));
const ODD = "-:null|-:null|-:null|-:null";
const edgesAre = (want: Record<string, string>): boolean => Object.entries(want).every(([n, w]) => { const g = edgesText(styleOf(node(m18, `80:${n}`), "sharedEdges")); if (g !== w) console.log(`    80:${n}: ${g} (want ${w})`); return g === w; });
check("a collapsed table: each cell names the cell across each edge and the line there; the table's outer edges are empty", r18.status === 0 && edgesAre({ 11: "|12:1|13:1|", 12: "||13:1|11:1" }));
check("…a spanning cell lists every cell on the edge, an untagged one too; the nested table's cell is not one of them", edgesAre({ 13: "11:1,12:1||-:1,14:1|" }));
check("…separate borders share nothing; a cell whose design border is uniform reports none", edgesAre({ 21: "|||" }) && node(m18, "80:15") !== undefined && styleOf(node(m18, "80:15"), "sharedEdges") === undefined);
check("…a turned table keeps each cell's own sides, a table scaled to nothing keeps its neighbours, a right-to-left one swaps left and right",
  edgesAre({ 51: "|52:1||", 52: "|||51:1", 55: "|56:0.01||", 56: "|||55:0.01", 53: "|||54:1", 54: "|53:1||" }));
check("…a vertical table names no neighbour (every side unknown)", edgesAre({ 57: ODD }));
check("…nor does one that is not a plain table (display changed on it or its groups, cells that overlap, generated content in a row)", edgesAre({ c1: ODD, c2: ODD, d1: ODD, e1: ODD, e2: ODD, g1: ODD }));
check("…a row's hover marker (absolutely positioned) or a generated box that is not shown changes nothing", edgesAre({ h1: "|-:1||", i1: "|-:1||" }));
check("…a caption — shown, or hidden for sighted users by positioning — and column groups are ordinary parts", edgesAre({ j1: "|-:1|j2:1|", j2: "j1:1|-:1||", k1: "|k2:1||", k2: "|||k1:1" }));
check("…a transparent border shows no line where it wins (wider, or the stronger style), and none is invented beside a missing one", edgesAre({ a1: "|a2:0||", a2: "|||a1:0", b1: "|b2:0||", f1: "|f2:0||" }));
check("…`border-style: hidden` on one cell removes the line both share", edgesAre({ 61: "|62:0||", 62: "|||61:0" }));
check("…header first and footer last whatever the source order, a rowspan, a row that is not shown", edgesAre({ 71: "|72:1|73:1|", 73: "71:1|74:1,75:1|76:1|", 74: "72:1||75:1|73:1", 75: "74:1||-:1|73:1", 76: "73:1|-:1||" }));
check("…an edge partly beside an empty slot says so for that part", edgesAre({ 91: "||92:1,outer:1|", 92: "91:1|||" }));
const hov18 = node(m18, "80:95")?.states?.hover, hov18Styles: unknown = isJsonObject(hov18) ? hov18.styles : undefined;
check("…a table that stops collapsing under the pointer: the hovered cell shares nothing, the resting one does", edgesAre({ 95: "|-:1||" }) && edgesText(isJsonObject(hov18Styles) ? hov18Styles.sharedEdges : undefined) === "|||");
const turnedIcons = [...g18Icons, ...g18Inner].map(([n]) => n).filter((n) => { const a = styleOf(node(m18, `80:${n}`), "assetIdentity"); return isJsonObject(a) && a.turned === true; });
check(`a turned or mirrored icon says so (transform, rotate, scale, on its wrapper, on a group inside it, in 3D); one moved, scaled, turned back again, flipped in depth or drawn with a transform attribute does not (got ${turnedIcons.join(" ")})`,
  JSON.stringify(turnedIcons) === JSON.stringify(["32", "33", "34", "35", "37", "44", "45", "47", "83", "87"]));
check("a date or month input never shows a placeholder, with the attribute or without: no ::placeholder colour (not the filled-in value's), with the reason; a text input's is read",
  ["97", "99", "9a"].every((n) => { const d = node(m18, `80:${n}`); return styleOf(d, "placeholderColor") === null && d !== undefined && styleOf(d, "placeholderSource") === "none" && /never shows a placeholder/.test((d.unmeasured || {}).placeholderColor || ""); })
  && styleOf(node(m18, "80:98"), "placeholderColor") === "rgb(160, 160, 160)" && styleOf(node(m18, "80:98"), "placeholderSource") === undefined);
check("a word only on an element tagged as another layer → notMeasured naming that element", node(m18, "80:80") === undefined
  && (m18?.notMeasured || []).some((n) => isJsonObject(n) && n.nodeId === "80:80" && typeof n.why === "string" && /only on an element tagged as another node \(data-dt-node="5:5"/.test(n.why)));

// ---- whose drawn state is hovered and who paints, text-transform, --browser-path
// The expectation is written here (drawnStateFrom: the node whose state a spec inherits, as --expect writes it).
const g17Nodes: VerifySpec[] = [
  { nodeId: "70:1", name: "Loom Queue", type: "FRAME", backgroundColor: "#121319ff" },
  { nodeId: "70:3", name: "Spool Row", type: "FRAME", backgroundColor: "#46464fff", drawnState: "hover", ancestorIds: ["70:2"] },
  // own state: a transparent <td>, the row paints it under tr:hover
  { nodeId: "70:4", name: "Spool Cell", type: "FRAME", backgroundColor: "#46464fff", drawnState: "hover", ancestorIds: ["70:3", "70:2"] },
  { nodeId: "70:5", name: "Action Cell", type: "FRAME", backgroundColor: "#46464fff", drawnState: "hover", drawnStateFrom: "70:3", ancestorIds: ["70:3", "70:2"] },
  { nodeId: "70:6", name: "Remove", type: "INSTANCE", backgroundColor: "#292931ff", drawnState: "hover", drawnStateFrom: "70:3", ancestorIds: ["70:5", "70:3", "70:2"] },
  // an expectation written before drawnStateFrom: the control is hovered itself
  { nodeId: "70:21", name: "Remove", type: "INSTANCE", backgroundColor: "#292931ff", drawnState: "hover", ancestorIds: ["70:20", "70:2"] },
  { nodeId: "70:8", name: "Swatch", type: "FRAME", backgroundColor: "#2c2c34ff" },
  { nodeId: "70:11", name: "Queue Button", type: "INSTANCE", backgroundColor: "#292931ff", drawnState: "hover", drawnStateFrom: "70:10", ancestorIds: ["70:10"] },
  // the owner (70:99) is not built/tagged: the tagged ancestor below it (the card) is hovered
  { nodeId: "70:13", name: "Open Link", type: "TEXT", text: "Open", color: "#c8c8c8ff", drawnState: "hover", drawnStateFrom: "70:99", ancestorIds: ["70:12", "70:99"] },
  { nodeId: "70:30", name: "Order Label", type: "TEXT", text: "spool order", textCase: "title" },
  { nodeId: "70:31", name: "Count Label", type: "TEXT", text: "bobbin count", drawnState: "hover", drawnStateFrom: "70:98", ancestorIds: ["70:98"] },
  // the owner (70:40) is untagged; the nearest tagged ancestor is a same-box <span> (no free point),
  // the next (the strip) has room
  { nodeId: "70:44", name: "Run", type: "INSTANCE", backgroundColor: "#292931ff", drawnState: "hover", drawnStateFrom: "70:40", ancestorIds: ["70:43", "70:42", "70:40"] },
  // an ARIA-grid row whose cells carry tabindex="-1"
  { nodeId: "70:51", name: "Remove", type: "INSTANCE", backgroundColor: "#292931ff", drawnState: "hover", drawnStateFrom: "70:50", ancestorIds: ["70:50"] },
  // a transparent box its own two children paint all over
  { nodeId: "70:80", name: "Split Swatch", type: "FRAME", backgroundColor: "#3c3c3cff" },
  // a label inside a field drawn focused: the focusable <input> is its sibling, not an ancestor
  { nodeId: "70:101", name: "Field Label", type: "TEXT", text: "Shed width", color: "#0a84ffff", drawnState: "focus", drawnStateFrom: "70:100", ancestorIds: ["70:100"] },
  // …and a label written straight into the field's own tagged element (it shares it)
  { nodeId: "70:102", name: "Pitch Field", type: "FRAME" },
  { nodeId: "70:103", name: "Pitch Label", type: "TEXT", text: "Bobbin pitch", drawnState: "focus", drawnStateFrom: "70:102", ancestorIds: ["70:102"] },
  // own hover on rows an overlay covers: half (the centre) / whole
  { nodeId: "70:90", name: "Shed Row", type: "FRAME", backgroundColor: "#46464fff", drawnState: "hover" },
  { nodeId: "70:92", name: "Veiled Row", type: "FRAME", backgroundColor: "#46464fff", drawnState: "hover" },
];
const g17Exp = path.join(tmp, "Loom_Queue__70_1.expected.json");
fs.writeFileSync(g17Exp, JSON.stringify({ frame: { nodeId: "70:1", name: "Loom Queue", w: 800, h: 600 }, nodes: g17Nodes }));
// an executable to name — Playwright's own chromium when it is installed, else the headless shell of the same revision
// in the same cache (a machine may hold only that). Never downloaded; none found → the --browser-path checks are skipped (printed).
const pwChromium = await import("playwright").then((m) => m.chromium, () => null);
// the probe's path engine (page-runtime.ts byPath), registered as the probe registers it: before any page of this Playwright opens
const pwSelectors = await import("playwright").then((m) => m.selectors, () => null);
if (pwSelectors) await registerPathEngine(pwSelectors);
function cachedBrowser(): string | null {
  if (!pwChromium) return null;
  const full = pwChromium.executablePath();
  if (fs.existsSync(full)) return full;
  let d = full;
  while (d !== path.dirname(d) && !/^chromium-\d+$/.test(path.basename(d))) d = path.dirname(d);
  const shell = path.join(path.dirname(d), path.basename(d).replace(/^chromium-/, "chromium_headless_shell-"));
  if (!/^chromium-\d+$/.test(path.basename(d)) || !fs.existsSync(shell)) return null;
  for (const plat of fs.readdirSync(shell)) {
    for (const bin of ["chrome-headless-shell", "headless_shell", "chrome-headless-shell.exe"]) {
      const p = path.join(shell, plat, bin);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    }
  }
  return null;
}
const exe = cachedBrowser();
if (exe === null) console.log("SKIPPED the --browser-path checks: no installed chromium or headless shell found in Playwright's cache");
const b17 = path.join(tmp, "run17", "Loom_Queue__70_1");
const r17 = await probe(["--expected", g17Exp, "--url", `http://127.0.0.1:${port}/loom-queue-owner-hover.html`, "--out", outOf(b17), "--project", ROOT, ...(exe !== null ? ["--browser-path", exe] : [])]);
const m17 = read(b17);
if (r17.status !== 0) console.log(r17.stderr);
const stateStyles = (n: MeasuredNode | undefined, s: string): Record<string, unknown> | null => { const v = n?.states?.[s]; return v && isJsonObject(v) && isJsonObject(v.styles) ? v.styles : null; };
const hoverVia = (n: MeasuredNode | undefined): string => (n && typeof n.hoverVia === "string" ? n.hoverVia : "");
const ROW1 = /> tr:nth-child\(1\)$/;
const cell4 = node(m17, "70:4"), cell5 = node(m17, "70:5"), remove = node(m17, "70:6"), oldRemove = node(m17, "70:21");
check("own hover on a transparent <td>: its own background stays transparent, states.hover.styles.paintedBy = the hovered row (tr, depth 1, its tag)",
  r17.status === 0 && stateStyles(cell4, "hover")?.backgroundColor === "rgba(0, 0, 0, 0)"
  && JSON.stringify(stateStyles(cell4, "hover")?.paintedBy) === JSON.stringify({ backgroundColor: "rgb(70, 70, 79)", via: "ancestor", tag: "tr", depth: 1, dt: "70:3" }));
check("…at rest the same cell is painted by the frame root (its nearest painting ancestor)",
  JSON.stringify(styleOf(cell4, "paintedBy")) === JSON.stringify({ backgroundColor: "rgb(18, 19, 25)", via: "ancestor", tag: "div", depth: 4, dt: "70:1" }));
check("a control inside the row drawn hovered (drawnStateFrom = the row) → the ROW is hovered at a free point (hoverVia = the row), the control's own :hover stays off (not red)",
  ROW1.test(hoverVia(remove)) && stateStyles(remove, "hover")?.backgroundColor === "rgb(41, 41, 49)" && remove?.note === undefined);
check("…a cell inherited from the row: hovered through the row (hoverVia), painted by it in the state",
  ROW1.test(hoverVia(cell5)) && isJsonObject(stateStyles(cell5, "hover")?.paintedBy) && JSON.stringify(stateStyles(cell5, "hover")?.paintedBy) === JSON.stringify({ backgroundColor: "rgb(70, 70, 79)", via: "ancestor", tag: "tr", depth: 1, dt: "70:3" }));
check("an old expectation (no drawnStateFrom) hovers the control itself (its own :hover, red; no hoverVia)",
  stateStyles(oldRemove, "hover")?.backgroundColor === "rgb(255, 0, 0)" && oldRemove?.hoverVia === undefined);
const queue = node(m17, "70:11");
check("a control covering its whole drawn-hovered container → no free point: the element itself is hovered, with the note",
  stateStyles(queue, "hover")?.backgroundColor === "rgb(255, 0, 0)" && queue?.hoverVia === undefined && /hovered the element itself: no free point on its drawn-hovered container 70:10/.test(queue?.note ?? ""));
const link = node(m17, "70:13");
check("an untagged owner → the nearest visible tagged ancestor below it is hovered (the card), the link's own :hover stays off",
  /> div:nth-child\(4\)$/.test(hoverVia(link)) && stateStyles(link, "hover")?.color === "rgb(200, 200, 200)");
check("no tagged owner nor ancestor below it → the element itself, with a note naming the owner",
  /hovered the element itself: its drawn-hovered container 70:98 has no visible tagged element/.test(node(m17, "70:31")?.note ?? "") && node(m17, "70:31")?.hoverVia === undefined);
const run44 = node(m17, "70:44"), grid51 = node(m17, "70:51");
check(`the nearest tagged candidate is a same-box <span> (no free point) → the next one (the strip) is hovered; the control's own :hover stays off (got hoverVia ${JSON.stringify(hoverVia(run44))}, note ${JSON.stringify(run44?.note)})`,
  /> div:nth-child\(7\)$/.test(hoverVia(run44)) && stateStyles(run44, "hover")?.backgroundColor === "rgb(41, 41, 49)" && run44?.note === undefined);
check(`an ARIA-grid row whose cells carry tabindex="-1" has free points (a roving-focus cell is not a control): the row is hovered, the button's own :hover stays off (got ${JSON.stringify(grid51?.note)})`,
  /> div:nth-child\(8\) > div:nth-child\(1\)$/.test(hoverVia(grid51)) && stateStyles(grid51, "hover")?.backgroundColor === "rgb(41, 41, 49)" && grid51?.note === undefined);
const fieldLabel = node(m17, "70:101");
check(`a label beside its <input> inside a field drawn focused (drawnStateFrom = the field) → the field's first focusable is focused, the label measured in the field's :focus-within (got ${JSON.stringify([fieldLabel?.focusVia, fieldLabel?.note, stateStyles(fieldLabel, "focus")?.color])})`,
  fieldLabel?.focusVia === "keyboard" && fieldLabel.note === undefined && stateStyles(fieldLabel, "focus")?.color === "rgb(10, 132, 255)" && styleOf(fieldLabel, "color") === "rgb(212, 212, 212)");
const pitch = node(m17, "70:103");
check(`a label sharing its field's own element (drawnStateFrom = that field) → the <input> inside it is focused, the label measured in the field's :focus-within (got ${JSON.stringify([pitch?.focusVia, pitch?.note, stateStyles(pitch, "focus")?.color])})`,
  pitch?.focusVia === "keyboard" && pitch.note === undefined && stateStyles(pitch, "focus")?.color === "rgb(10, 132, 255)");
const shed = node(m17, "70:90"), veiled = node(m17, "70:92");
check(`a row whose centre an overlay covers → hovered with the raw pointer at a point where the row is on top (hoverBy raw-pointer), measured in the state (got ${JSON.stringify([shed?.hoverBy, shed?.note, stateStyles(shed, "hover")?.backgroundColor])})`,
  shed?.hoverBy === "raw-pointer" && stateStyles(shed, "hover")?.backgroundColor === "rgb(70, 70, 79)" && /elementFromPoint/.test(shed.note ?? ""));
check(`a row an overlay covers whole → no states.hover, the note names what covers it, never a timeout (got ${JSON.stringify(veiled?.note)})`,
  veiled !== undefined && veiled.states === undefined && /hover state not measured: covered by <div class="veil">/.test(veiled.note ?? "") && !/Timeout/.test(veiled.note ?? ""));
check(`a transparent box its own children paint all over → no painter (no ancestor answer), compared as transparent (got ${JSON.stringify(styleOf(node(m17, "70:80"), "paintedBy"))})`,
  styleOf(node(m17, "70:80"), "backgroundColor") === "rgba(0, 0, 0, 0)" && styleOf(node(m17, "70:80"), "paintedBy") === undefined);
check("a transparent wrapper whose only same-box child paints → paintedBy via child (depth 1, no tag of its own)",
  styleOf(node(m17, "70:8"), "backgroundColor") === "rgba(0, 0, 0, 0)" && JSON.stringify(styleOf(node(m17, "70:8"), "paintedBy")) === JSON.stringify({ backgroundColor: "rgb(44, 44, 52)", via: "child", tag: "div", depth: 1 }));
check("paintedBy only where it says something: absent on an element that paints itself and on a spec stating no background",
  styleOf(remove, "paintedBy") === undefined && styleOf(node(m17, "70:30"), "paintedBy") === undefined);
check("TEXT nodes carry the computed text-transform of the text's owner (capitalize inherited by the <span>; none), `text` stays the DOM string",
  styleOf(node(m17, "70:30"), "textTransform") === "capitalize" && styleOf(node(m17, "70:30"), "text") === "spool order" && styleOf(node(m17, "70:31"), "textTransform") === "none"
  && styleOf(cell5, "textTransform") === undefined);
if (exe !== null) {
  const raw17 = fs.existsSync(b17 + ".measured.json") ? fs.readFileSync(b17 + ".measured.json", "utf8") : "";
  check("--browser-path <a cached chromium> → exit 0, measured.probe.browser.executable \"custom\" with its version, the path in no written file (stderr only)",
    r17.status === 0 && m17?.probe?.browser.executable === "custom" && (m17.probe.browser.version || "").length > 0 && raw17 !== "" && !raw17.includes(exe) && !raw17.includes("ms-playwright")
    && r17.stderr.includes(`(--browser-path ${exe})`));
  const chk = await probe(["--check", "--project", ROOT, "--browser-path", exe]);
  check("--check honours --browser-path (exit 0, the ok line names it)", chk.status === 0 && chk.stdout.includes(`(--browser-path ${exe})`));
}
// freeHoverPoint's two guards, in the page itself: a point over an interactive descendant (the checkbox in the
// row's first corner) and a point inside the measured element's box that elementFromPoint attributes to an overlay
const fhpBrowser = pwChromium ? await pwChromium.launch(exe !== null ? { executablePath: exe } : {}).catch(() => null) : null;
if (fhpBrowser === null) console.log("SKIPPED the in-page freeHoverPoint checks: no launchable chromium");
else {
  const pg = await fhpBrowser.newPage({ viewport: { width: 800, height: 600 } });
  await pg.goto(`http://127.0.0.1:${port}/loom-queue-owner-hover.html`);
  // the probe's page runtime (window.__dt): installed by the probe's init script, which this bare page has not got
  await pg.evaluate(PAGE_RUNTIME);
  const at = async (owner: string, avoid: string): Promise<{ hit: string; inAvoid: boolean } | null> => {
    const pt = await pg.evaluate(freeHoverPoint, { owner, avoid });
    if (pt === null) return null;
    const ob = await pg.locator(owner).boundingBox(), ab = await pg.locator(avoid).boundingBox();
    if (!ob || !ab) return null;
    const px = ob.x + pt.x, py = ob.y + pt.y; // (no borders on these owners: padding box = border box)
    const tag: unknown = await pg.evaluate(`document.elementFromPoint(${px}, ${py})?.tagName.toLowerCase() ?? ""`);
    return { hit: typeof tag === "string" ? tag : "", inAvoid: px >= ab.x && px <= ab.x + ab.width && py >= ab.y && py <= ab.y + ab.height };
  };
  const crow = await at('[data-dt-node="70:60"]', '[data-dt-node="70:61"]');
  check(`[guard] a row whose first corner is a checkbox → the free point is not over it (another control's own :hover) (got ${JSON.stringify(crow)})`,
    crow !== null && crow.hit !== "input" && !crow.inAvoid);
  const tile = await at('[data-dt-node="70:70"]', '[data-dt-node="70:71"]');
  check(`[guard] the measured element's box is skipped even where an overlay is what elementFromPoint returns (got ${JSON.stringify(tile)})`,
    tile !== null && tile.hit === "i" && !tile.inAvoid);
  // through an open shadow root (window.__dt.hitAt / within): a web component's own <button> in the owner's first corner is a
  // control (document.elementFromPoint stops at the host, so it read as a free point), and an element inside the shadow root
  // is reachable for the raw pointer (it read as covered by its own host)
  await pg.evaluate(`(() => {
    const host = document.createElement("div");
    host.id = "shadow-row";
    host.style.cssText = "position:absolute;left:640px;top:420px;width:140px;height:40px";
    document.body.appendChild(host);
    host.attachShadow({ mode: "open" }).innerHTML = '<style>button, i { position: absolute; display: block; margin: 0; padding: 0; border: 0 } button { left: 0; top: 0; width: 24px; height: 24px } i { right: 0; bottom: 0; width: 30px; height: 16px }</style><button aria-label="Pick shed"></button><i></i>';
  })()`);
  const shadowPt = await pg.evaluate(freeHoverPoint, { owner: "#shadow-row", avoid: "#no-such-element" });
  check(`[shadow] a free point skips a web component's own shadow <button> in the owner's first corner (got ${JSON.stringify(shadowPt)}; the button is 0..24 × 0..24)`,
    shadowPt !== null && !(shadowPt.x <= 24 && shadowPt.y <= 24));
  const innerPath = await pg.evaluate(`window.__dt.path(document.getElementById("shadow-row").shadowRoot.querySelector("i"))`);
  const raw = typeof innerPath === "string" ? await pg.evaluate(rawHoverPoint, { path: innerPath, at: null }) : null;
  check(`[shadow] the raw pointer reaches an element inside an open shadow root — not "covered" by its own host (got ${JSON.stringify(raw)})`,
    raw !== null && "hit" in raw && /^<i/.test(raw.hit));
  await fhpBrowser.close();
}
// A form control's shown text is its value, not its child text: in the page itself, after a person typed / chose (the
// value property moves; the attribute and a <textarea>'s child text stay the defaults). A placeholder is never the value.
const ctlBrowser = pwChromium ? await pwChromium.launch(exe !== null ? { executablePath: exe } : {}).catch(() => null) : null;
if (ctlBrowser === null) console.log("SKIPPED the in-page form-control text checks: no launchable chromium");
else {
  const pg = await ctlBrowser.newPage({ viewport: { width: 800, height: 600 } });
  await pg.setContent(`<!doctype html><body style="margin:0;font:14px sans-serif"><div data-dt-node="80:1" style="width:800px;height:600px">` +
    `<input data-dt-node="80:2" value="Draft" placeholder="Search crates"><input data-dt-node="80:3" placeholder="Search crates">` +
    `<textarea data-dt-node="80:4">Default note</textarea><select data-dt-node="80:5" style="font-size:20px"><option style="font-size:10px">Alpha</option><option value="b">Beta</option></select>` +
    `<select data-dt-node="80:6" multiple><option>Alpha</option></select><input data-dt-node="80:7" type="password" value="secret">` +
    `<input type="text" value="Untagged crate"><input data-dt-node="80:8" type="submit" value="Send">` +
    `<select data-dt-node="80:10"><option>One</option><option selected label="Shown Beta">Stored Beta</option></select>` +
    `<div data-dt-node="80:11"><select><option label="Shown Gamma">Stored Gamma</option></select></div><div data-dt-node="80:12"><textarea>Old note</textarea></div>` +
    `<div data-dt-node="80:9" style="width:40px;height:20px;outline:2px solid rgb(255, 0, 0);outline-offset:-1px"></div>` +
    `</div></body>`);
  await pg.evaluate(PAGE_RUNTIME);
  await pg.fill('[data-dt-node="80:2"]', "Typed crate");
  await pg.fill('[data-dt-node="80:4"]', "Line one\nLine  two");
  await pg.selectOption('[data-dt-node="80:5"]', "b");
  await pg.fill('[data-dt-node="80:12"] textarea', "New note");
  const items = ["80:2", "80:3", "80:4", "80:5", "80:6", "80:7", "80:8", "80:10", "80:11", "80:12"].map((id) => ({ nodeId: id, path: `[data-dt-node="${id}"]`, isText: true, isPaint: false, isPlaceholder: false, sharesWith: null }));
  const fr = await pg.locator('[data-dt-node="80:1"]').boundingBox();
  const got = await pg.evaluate(measureElements, { frameRect: { x: fr?.x ?? 0, y: fr?.y ?? 0, w: 800, h: 600 }, keys: ["text", "textBox", "fontSize"], items });
  const text = (id: string): unknown => got.find((r) => r.nodeId === id)?.styles.text;
  const why = (id: string, k = "text"): string => got.find((r) => r.nodeId === id)?.unmeasured[k] ?? "";
  check(`a typed <input>'s text is its value, not "" (got ${JSON.stringify(text("80:2"))})`, text("80:2") === "Typed crate");
  check(`an empty <input> with a placeholder reads "" — the placeholder is never substituted (got ${JSON.stringify(text("80:3"))})`, text("80:3") === "");
  check(`a typed <textarea> reads its value with its line break, not its default child text (got ${JSON.stringify(text("80:4"))})`, text("80:4") === "Line one\nLine two");
  check(`a <select> reads its selected option's text, not every option's (got ${JSON.stringify(text("80:5"))})`, text("80:5") === "Beta");
  check(`a list-box <select> and a password <input> are not measured as a string, each with its reason (got ${JSON.stringify([text("80:6"), why("80:6"), text("80:7"), why("80:7")])})`,
    text("80:6") === null && /list-box <select>/.test(why("80:6")) && text("80:7") === null && /type="password"/.test(why("80:7")));
  check(`a submit <input> reads its value (its label) (got ${JSON.stringify(text("80:8"))})`, text("80:8") === "Send");
  check(`a <select> whose selected option has a label attribute reads the label it shows, not the option's text (got ${JSON.stringify(text("80:10"))})`, text("80:10") === "Shown Beta");
  check(`a tagged wrapper reads the <select> / <textarea> inside it as what they show — the label, the typed value — never their stale children (got ${JSON.stringify([text("80:11"), text("80:12"), why("80:12", "textBox")])})`,
    text("80:11") === "Shown Gamma" && text("80:12") === "New note" && /form control's \(<textarea>\)/.test(why("80:12", "textBox")));
  check(`a control's textBox is null with the control's reason (no Range reaches its value), its font read on it (got ${JSON.stringify([got[0]?.styles.textBox, why("80:2", "textBox"), got[3]?.styles.fontSize])})`,
    got[0]?.styles.textBox === null && /form control \(<input>\) draws its value itself/.test(why("80:2", "textBox")) && got[3]?.styles.fontSize === 20);
  const out = await pg.evaluate(collectCandidates, { frames: [], texts: ["Typed crate", "Untagged crate", "Beta", "Alpha Beta", "AlphaBeta", "Search crates", "Shown Beta", "Stored Beta", "Shown Gamma", "Stored Gamma", "Old note", "New note"], positions: [] });
  const tags = (t: string): string[] => (out.text[t]?.exact ?? []).map((c) => c.tag + (c.dt ?? ""));
  check(`an untagged and a tagged control are found by their VALUE; a <select> by its selected option, never by all its options' text; a placeholder is not text (got ${JSON.stringify([tags("Typed crate"), tags("Untagged crate"), tags("Beta"), tags("Alpha Beta"), tags("Search crates")])})`,
    JSON.stringify(tags("Typed crate")) === '["input80:2"]' && JSON.stringify(tags("Untagged crate")) === '["input"]' && JSON.stringify(tags("Beta")) === '["select80:5"]'
    && tags("Alpha Beta").length === 0 && tags("Search crates").length === 0 && (out.placeholders["Search crates"] ?? []).length === 2
    && JSON.stringify(tags("Shown Beta")) === '["select80:10"]' && tags("Stored Beta").length === 0 && tags("AlphaBeta").length === 0);
  check(`a wrapper never owns a control's stale children (an option's text under its label, a typed textarea's default); the control owns what it shows (got ${JSON.stringify([tags("Stored Gamma"), tags("Shown Gamma"), tags("Old note"), tags("New note")])})`,
    tags("Stored Gamma").length === 0 && JSON.stringify(tags("Shown Gamma")) === '["select"]' && tags("Old note").length === 0 && JSON.stringify(tags("New note")) === '["textarea"]');
  check("a control candidate's ownText is its value (a tagged control's own text, the matcher's sharing/scoping rule), with no text range",
    out.text["Typed crate"]?.exact[0]?.ownText === "Typed crate" && out.text["Typed crate"]?.exact[0]?.rangeRect === null);
  // the profiles' centre stroke (outline + offset −w/2) as Chromium computes it
  const [ring] = await pg.evaluate(measureElements, { frameRect: { x: fr?.x ?? 0, y: fr?.y ?? 0, w: 800, h: 600 }, keys: ["borderWidth", "borderColor"],
    items: [{ nodeId: "80:9", path: '[data-dt-node="80:9"]', isText: false, isPaint: false, isPlaceholder: false, sharesWith: null }] });
  check(`a 2px outline at offset −1px (a centre stroke) → borderWidth 2, its colour, strokeAlign center (got ${JSON.stringify(ring?.styles)})`,
    ring?.styles.borderWidth === 2 && ring.styles.borderColor === "rgb(255, 0, 0)" && ring.styles.strokeFrom === "outline" && ring.styles.strokeAlign === "center");
  // a text in several colours (#315): the colour is the first part's, wherever the build put the element around it
  await pg.setContent(`<!doctype html><html><body style="margin:0;color:rgb(51, 51, 51)"><p data-dt-node="81:1"><b style="color:rgb(176, 0, 32)">Total</b> due</p>` +
    `<p data-dt-node="81:2">Total <b style="color:rgb(176, 0, 32)">due</b></p><p data-dt-node="81:3"><i style="position:absolute;color:rgb(0, 0, 255)">New:</i>Total <b style="color:rgb(176, 0, 32)">due</b></p>` +
    `<p data-dt-node="81:4"><b style="color:rgb(176, 0, 32)">Sum</b> due</p><p data-dt-node="81:5"><i style="display:none;color:rgb(0, 0, 255)">Total</i><b style="color:rgb(176, 0, 32)">Total</b> due</p>` +
    `<p data-dt-node="81:6"><i style="opacity:0;color:rgb(0, 0, 255)">Total</i><b style="color:rgb(176, 0, 32)">Total</b> due</p><p data-dt-node="81:7"><b style="display:contents;color:rgb(176, 0, 32)">Total</b> due</p></body>`);
  await pg.evaluate(PAGE_RUNTIME);
  const firsts = await pg.evaluate(measureElements, { frameRect: { x: 0, y: 0, w: 800, h: 600 }, keys: ["color"], items: ["81:1", "81:2", "81:3", "81:4", "81:5", "81:6", "81:7"].flatMap((id) => [undefined, "Total "].map((firstPart) =>
    ({ nodeId: id, path: `[data-dt-node="${id}"]`, isText: true, isPaint: false, isPlaceholder: false, sharesWith: null, ...(firstPart === undefined ? {} : { firstPart }) }))) });
  const reads = firsts.map((r) => r.styles.color === "rgb(176, 0, 32)" ? "red" : r.styles.color === "rgb(51, 51, 51)" ? "grey" : String(r.styles.color));
  check(`[runs] a text in several colours is read where its first part's words are, else (and for any other text) as before (got ${reads.join()})`, reads.join() === "grey,red,grey,grey,grey,grey,grey,grey,grey,red,grey,red,grey,red");
  // One element path for every pass (page-runtime.ts): a button inside a web component's open shadow root, named as the drive and
  // behaviour passes name what they reach (dt.path), is the element the measure pass resolves (measureElements, focusablePath)
  // and the one Playwright's locator — what the drive clicks and the battery reads — resolves (the host's light child is
  // slotted content beside it).
  await pg.setContent(`<!doctype html><body style="margin:0;font:14px sans-serif"><x-card id="card"><span>Light</span></x-card>` +
    `<script>document.getElementById("card").attachShadow({ mode: "open" }).innerHTML = "<div><span>Title</span><button>Save</button><slot></slot></div>";</script></body>`);
  await pg.evaluate(PAGE_RUNTIME);
  const shadowPath: unknown = await pg.evaluate("window.__dt.path(document.getElementById('card').shadowRoot.querySelector('button'))");
  const sp = typeof shadowPath === "string" ? shadowPath : "";
  const [shadowM] = await pg.evaluate(measureElements, { frameRect: { x: 0, y: 0, w: 800, h: 600 }, keys: ["text"], items: [{ nodeId: "s", path: sp, isText: true, isPaint: false, isPlaceholder: false, sharesWith: null }] });
  const located = sp ? await pg.locator(sp).allTextContents() : [];
  check(`a shadow-DOM button: the path the drive and behaviour passes give it is the one the measure pass and Playwright resolve to it (got ${JSON.stringify([sp, shadowM?.styles.text, located])})`,
    sp === "html > body:nth-child(2) > x-card:nth-child(1) div:nth-child(1) > button:nth-child(2)" && shadowM?.found === true && shadowM.styles.text === "Save"
    && JSON.stringify(located) === '["Save"]' && await pg.evaluate(focusablePath, sp) === sp);
  // Playwright resolves a path as dt.find does (byPath, the probe's path engine): a toolbar web component holding its own shadow
  // button, a slotted light-DOM button and a nested shadow button gives the shadow button a path Playwright's css engine
  // also matches on the other two (it lets a step cross from the host into its shadow root) — `.first()` there focused the
  // slotted one. Through byPath the path names that one button: count 1, focus lands on it.
  await pg.setContent(`<!doctype html><body style="margin:0;font:14px sans-serif"><x-toolbar id="bar"><button id="slotted">Slotted action</button></x-toolbar>` +
    `<script>document.getElementById("bar").attachShadow({ mode: "open" }).innerHTML = '<button id="internal">Open menu</button><slot></slot><div><button id="nested">Nested action</button></div>';</script></body>`);
  await pg.evaluate(PAGE_RUNTIME);
  const barPath: unknown = await pg.evaluate("window.__dt.path(document.getElementById('bar').shadowRoot.getElementById('internal'))");
  const bp = typeof barPath === "string" ? barPath : "";
  const cssMatches = bp ? await pg.locator(bp).count() : 0;
  const exact = bp ? await byPath(pg, bp).allTextContents() : [];
  if (bp) await byPath(pg, bp).focus({ timeout: 2000 });
  const focusedId: unknown = await pg.evaluate("document.getElementById('bar').shadowRoot.activeElement?.id ?? document.activeElement?.id ?? ''");
  check(`a shadow button whose path Playwright's css engine matches more than once (a slotted and a nested button beside it) → byPath names that one button, and focus lands on it (got ${JSON.stringify([bp, cssMatches, exact, focusedId])})`,
    pwSelectors !== null && cssMatches > 1 && JSON.stringify(exact) === '["Open menu"]' && focusedId === "internal");
  check("…a path whose element is gone → byPath finds nothing (no look-alike)", bp !== "" && await byPath(pg, bp.replace(/button:nth-child\(1\)$/, "button:nth-child(9)")).count() === 0);
  await ctlBrowser.close();
}
const chkBad = await probe(["--check", "--project", ROOT, "--browser-path", path.join(tmp, "no-such-browser")]);
check("--check --browser-path <missing> → exit 3, one line, no stack", chkBad.status === 3 && chkBad.stderr.trim().split("\n").length === 1 && /is not an executable file/.test(chkBad.stderr));
check("without --browser-path the identity names no executable", m1?.probe?.browser.executable === undefined);

// ---- an aborted navigation
// the page renders, then its own next navigation is cancelled (window.stop()) before any response — the page is
// still there: measured (not "could not load … Timeout"). The goto gives up on its load (the note is set), but window.stop()
// also ends the document's own load (readyState "complete"), so the settle drops the note again: measured fully loaded
const origin = `http://127.0.0.1:${port}`;
const bAb = path.join(tmp, "abort-self", SET);
const rAb = await probe(["--expected", expected, "--url", `${origin}/abort-self.html`, "--out", outOf(bAb), "--timeout", "3000", "--project", ROOT]);
const mAb = read(bAb);
if (rAb.status !== 0) console.log(rAb.stderr);
check(`a page that renders, then cancels its own next navigation (window.stop) → exit 0, the root measured, not 'could not load' (exit ${String(rAb.status)})`,
  rAb.status === 0 && node(mAb, "50:1")?.matchedBy === "frame" && !/could not load/.test(rAb.stderr));
fs.writeFileSync(path.join(tmp, "steps-abort.json"), JSON.stringify([{ goto: "/abort-self.html" }]));
const bAbS = path.join(tmp, "abort-step", SET);
const rAbS = await probe(["--expected", expected, "--url", url(), "--steps", path.join(tmp, "steps-abort.json"), "--out", outOf(bAbS), "--timeout", "3000", "--project", ROOT]);
const mAbS = read(bAbS);
if (rAbS.status !== 0) console.log(rAbS.stderr);
check(`the same page as a goto step's target → measured (exit ${String(rAbS.status)})`,
  rAbS.status === 0 && node(mAbS, "50:1")?.matchedBy === "frame" && !/could not load/.test(rAbS.stderr));
// a URL with no document → exit 4 "could not load" in plain words, not Playwright's raw text
const r204 = await probe(["--expected", expected, "--url", `${origin}/no-content`, "--out", path.join(tmp, "abort-no-content") + path.sep, "--timeout", "3000", "--project", ROOT]);
check(`a 204 → exit 4, 'could not load … no document (e.g. 204 No Content)' (got ${String(r204.status)}: ${r204.stderr.split("\n").find((l) => l.startsWith("verify-probe:")) ?? ""})`,
  r204.status === 4 && /could not load .*no document \(e\.g\. 204/.test(r204.stderr));
const rDl = await probe(["--expected", expected, "--url", `${origin}/download`, "--out", path.join(tmp, "abort-download") + path.sep, "--timeout", "3000", "--project", ROOT]);
check(`a download → exit 4, 'could not load … started a file download, not a page' (got ${String(rDl.status)}: ${rDl.stderr.split("\n").find((l) => l.startsWith("verify-probe:")) ?? ""})`,
  rDl.status === 4 && /could not load .*started a file download, not a page/.test(rDl.stderr));

// ---- collectCandidates' element paths on a large page: each candidate's path is built from its parent's (kept once per
// call), and must be the path the element's own ancestor walk gives — the one the probe used before (every ancestor's
// nth-child index read from its parent's children). A candidate's `order` (its index among <body> and its descendants)
// names the element independently of its path, so the walk below finds it without trusting the path. The page: a list
// of 400 rows (one parent with 400 children), wrappers, repeated and differently cased text, placeholders, closed dialogs,
// duplicate / foreign / untagged rows, a 300-deep chain, an iframe; frame-size, text and position inputs.
{
  const row = (k: number): string => {
    const tag = k % 3 === 0 ? ` data-dt-node="7:${10 + (k % 40)}"` : k % 7 === 0 ? ` data-dt-node="999:${k}"` : "";
    return `<li${tag}><div><div><h3${k % 5 === 0 ? ` data-dt-node="7:${200 + k}"` : ""}>Crate ${k % 90}</h3><p>Mark done</p><p>mark   done&nbsp;</p>` +
      `<span>Row one<br>Row two</span><button><span>Keep</span></button><input placeholder="Filter rows"></div></div>` +
      (k % 25 === 0 ? `<dialog><h2>Crate ${k % 90}</h2><button data-dt-node="7:5">Keep</button></dialog>` : "") +
      (k % 97 === 0 ? `<iframe srcdoc="<p>Mark done</p>" width="40" height="20"></iframe>` : "") + "</li>";
  };
  const chain = `${"<div>".repeat(300)}<p data-dt-node="7:9">Deep note</p>${"</div>".repeat(300)}`;
  const html = `<!doctype html><html data-dt-node="7:0"><head><style>body{margin:0;font:14px sans-serif}</style></head><body><div id="root">` +
    `<div style="width:1280px;height:800px;overflow:auto"><div style="width:1280px;height:800px"><ul>${Array.from({ length: 400 }, (_, k) => row(k)).join("")}</ul>${chain}</div></div></div></body></html>`;
  const texts = [...Array.from({ length: 90 }, (_, i) => `Crate ${i}`), "Mark done", "mark done", "Keep", "Filter rows", "Row one Row two", "Deep note", "Not on the page"];
  const naiveCheck = `(recs) => {
    const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "META", "LINK"]);
    const all = [document.body, ...Array.from(document.body.querySelectorAll("*"))].filter((e) => !SKIP.has(e.tagName));
    const walk = (el) => {
      const parts = [];
      let cur = el;
      while (cur && cur !== document.documentElement) {
        const parent = cur.parentElement;
        if (!parent) break;
        parts.unshift(cur.tagName.toLowerCase() + ":nth-child(" + (Array.from(parent.children).indexOf(cur) + 1) + ")");
        cur = parent;
      }
      parts.unshift("html");
      return parts.join(" > ");
    };
    const bad = recs.filter((r) => r.order < 0 ? r.path !== walk(document.documentElement) : walk(all[r.order]) !== r.path);
    return { checked: recs.length, bad: bad.slice(0, 3) };
  }`;
  let outcome: string;
  let ok = false;
  try {
    const pw = await import("playwright");
    const browser = await pw.chromium.launch({ args: [...LAUNCH_ARGS] });
    try {
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
      await page.setContent(html);
      await page.evaluate(PAGE_RUNTIME);
      const out: CollectOutput = await page.evaluate(collectCandidates, { frames: [{ nodeId: "7:1", w: 1280, h: 800 }], texts, positions: [{ nodeId: "7:2", x: 0, y: 0, w: 1280, h: 800 }] });
      const recs = [...out.tagged, ...Object.values(out.frames).flatMap((f) => f.sized), ...Object.values(out.text).flatMap((t) => [...t.exact, ...t.caseless]),
        ...Object.values(out.placeholders).flat(), ...Object.values(out.positions).flat()].map((c) => ({ order: c.order, path: c.path }));
      const res: unknown = await page.evaluate(`(${naiveCheck})(${JSON.stringify(recs)})`);
      const bad = isJsonObject(res) && Array.isArray(res.bad) ? res.bad : null;
      const kinds = { html: recs.some((r) => r.order < 0), deep: recs.some((r) => r.path.split(" > ").length > 300), list: recs.filter((r) => /> li:nth-child\(\d{3}\)/.test(r.path)).length };
      ok = bad !== null && bad.length === 0 && isJsonObject(res) && res.checked === recs.length && recs.length > 2000 && kinds.html && kinds.deep && kinds.list > 500
        && Object.values(out.positions).flat().length > 0 && Object.values(out.frames).flatMap((f) => f.sized).length > 0;
      outcome = `${recs.length} candidates (${kinds.list} in rows past the 99th, html ${kinds.html}, deep ${kinds.deep}); mismatches ${JSON.stringify(bad)}`;
    } finally { await browser.close(); }
  } catch (e) { outcome = `failed: ${String(e instanceof Error ? e.message : e).split("\n")[0] ?? ""}`; }
  check(`collectCandidates on a ~6,000-element page: every candidate's path is its element's own ancestor-walk path (${outcome})`, ok);
}

// ---- asset identity, in a real render: the export's own files, served renamed, inlined, swapped and rewritten
console.log("asset identity (real render):");
{
  const crc = (b: Buffer): Buffer => { const out = Buffer.alloc(4); out.writeUInt32BE(Bun.hash.crc32(b) >>> 0); return out; };
  const chunk = (type: string, data: Buffer): Buffer => { const body = Buffer.concat([Buffer.from(type, "latin1"), data]), len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, body, crc(body)]); };
  const png = (r: number, g: number, b: number): Buffer => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), chunk("IDAT", zlib.deflateSync(Buffer.from([0, r, g, b]))), chunk("IEND", Buffer.alloc(0))]);
  const svg = (d: string): string => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g clip-path="url(#c)"><path d="${d}" fill="#112233"/></g><defs><clipPath id="c"><rect width="24" height="24" fill="white"/></clipPath></defs></svg>`;
  const ICON = "M4.123 12L12.5 4.25L20 12", OTHER = "M4 4L20 20M20 4L4 20";
  const files: Record<string, string | Buffer> = { "arrow.svg": svg(ICON), "chevron.svg": svg(OTHER), "photo.png": png(10, 20, 30), "img_h1.png": png(40, 50, 60), "other-photo.png": png(70, 80, 90) };
  const proj = path.join(tmp, "asset-project"), exportDir = path.join(proj, "design", "export"), pageDir = path.join(exportDir, "pages", "Home");
  fs.mkdirSync(path.join(exportDir, "assets"), { recursive: true });
  fs.mkdirSync(pageDir, { recursive: true });
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(exportDir, "assets", name), body);
  const screen = path.join(pageDir, "Panel__70_1.json");
  fs.writeFileSync(screen, JSON.stringify({ exportedAt: "2026-11-09T00:00:00Z", screen: "Panel", page: "Home", pageId: "9:0", nodeId: "70:1", sourceFile: "Asset Test", nodes: [{ type: "FRAME", name: "Panel", id: "70:1", box: { w: 400, h: 200, x: 0, y: 0 }, children: [
    { type: "VECTOR", name: "Icon", id: "70:2", box: { w: 24, h: 24 }, asset: "assets/arrow.svg" },
    { type: "RECTANGLE", name: "Photo", id: "70:3", box: { w: 40, h: 40 }, asset: "assets/photo.png", fills: [{ type: "image", hash: "h1" }] },
  ] }] }));
  fs.writeFileSync(screen.replace(/\.json$/, ".assets.json"), JSON.stringify({ files: [{ file: "assets/arrow.svg", node: "70:2" }, { file: "assets/photo.png", node: "70:3" }, { file: "assets/img_h1.png", node: "img:h1" }, { file: "assets/other-photo.png", node: "70:9" }] }));
  const icon = '<img data-dt-node="70:2" src="/static/ICONFILE" style="display:block;width:24px;height:24px">';
  const photo = (src: string): string => `<img data-dt-node="70:3" src="${src}" style="display:block;width:40px;height:40px">`;
  const inlineIcon = `<svg data-dt-node="70:2" class="x" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" style="display:block"><path d="${ICON}"/></svg>`;
  const body: Record<string, string> = {
    renamed: icon.replace("ICONFILE", "arrow-B4dH4sH.svg") + photo("/static/img_h1-Zz9.png"),
    inlined: inlineIcon + photo(`data:image/png;base64,${png(10, 20, 30).toString("base64")}`),
    swapped: icon.replace("ICONFILE", "chevron-Qq1.svg") + photo("/static/other-Pp2.png"),
    rewritten: icon.replace("ICONFILE", "svgo-Rr3.svg") + '<div data-dt-node="70:3" style="width:40px;height:40px;background:url(/static/img_h1-Zz9.png)"></div>',
    // the right files, turned: an <img> by its own class, a photo by its wrapper; an inline <svg>; and turned back upright
    turned: icon.replace("ICONFILE", "arrow-B4dH4sH.svg").replace("display:block", "display:block;transform:rotate(180deg)") + `<div style="scale:-1 1">${photo("/static/img_h1-Zz9.png")}</div>`,
    turnedInline: inlineIcon.replace("display:block", "display:block;rotate:180deg") + photo("/static/img_h1-Zz9.png"),
    upright: `<div style="rotate:180deg">${icon.replace("ICONFILE", "arrow-B4dH4sH.svg").replace("display:block", "display:block;transform:rotate(180deg)")}</div>` + `<div style="transform:translateY(2px) scale(1.5)">${photo("/static/img_h1-Zz9.png")}</div>`,
    // turned from inside the inline <svg> (CSS on its shape), and by the outer <svg> it sits in
    turnedInside: inlineIcon.replace("<path ", '<path style="transform:rotate(180deg)" ') + photo("/static/img_h1-Zz9.png"),
    turnedOuter: `<svg width="24" height="24" style="transform:scaleY(-1)">${inlineIcon}</svg>` + photo("/static/img_h1-Zz9.png"),
    // turned inside and turned back outside
    uprightInside: inlineIcon.replace("display:block", "display:block;rotate:180deg").replace("<path ", '<path style="rotate:180deg" ') + photo("/static/img_h1-Zz9.png"),
    // one URL, content-negotiated: the browser's image request gets another photo, any other request the exported one
    negotiated: icon.replace("ICONFILE", "arrow-B4dH4sH.svg") + photo("/static/negotiated.png"),
  };
  const served: Record<string, string | Buffer> = { "arrow-B4dH4sH.svg": files["arrow.svg"] ?? "", "chevron-Qq1.svg": files["chevron.svg"] ?? "", "img_h1-Zz9.png": files["img_h1.png"] ?? "", "other-Pp2.png": files["other-photo.png"] ?? "", "svgo-Rr3.svg": svg("M4 12l8-8 8 8") };
  const assetServer = http.createServer((req, res) => {
    const u = new URL(req.url || "/", "http://x");
    const forImage = req.headers["sec-fetch-dest"] === "image";
    const file = u.pathname === "/static/negotiated.png" ? (forImage ? files["other-photo.png"] : files["img_h1.png"]) : u.pathname.startsWith("/static/") ? served[u.pathname.slice(8)] : undefined;
    if (file !== undefined) { res.writeHead(200, { "content-type": u.pathname.endsWith(".svg") ? "image/svg+xml" : "image/png" }); res.end(file); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html><body style="margin:0"><div data-dt-node="70:1" style="width:400px;height:200px;display:flex;gap:8px;align-items:flex-start">${body[u.searchParams.get("v") ?? ""] ?? ""}</div></body></html>`);
  });
  await new Promise<void>((resolve) => { assetServer.listen(0, "127.0.0.1", resolve); });
  const port = (assetServer.address() as AddressInfo).port;
  const verifyDir = path.join(proj, "design", "verify");
  fs.mkdirSync(verifyDir, { recursive: true });
  const ex = runSync(process.execPath, [path.join(ROOT, "design-to-code", "verify-screen.ts"), "--expect", screen, "--out", verifyDir], { cwd: proj });
  const expectedFile = path.join(verifyDir, "Panel__70_1.expected.json");
  const written = readJsonOrNull(expectedFile, isJsonObject);
  check("--expect records each exported asset's identities and every exported file, the one only in assets/ too", written !== null && Array.isArray(written.nodes) && written.nodes.filter((n) => isJsonObject(n) && isJsonObject(n.assetIdentity)).length === 2
    && isJsonObject(written.assetIds) && Object.values(written.assetIds).includes("assets/chevron.svg"));
  if (ex.status !== 0) console.log(ex.stderr);
  const judge = async (v: string): Promise<Record<string, unknown>> => {
    const dir = path.join(verifyDir, v);
    fs.mkdirSync(dir, { recursive: true });
    const exp2 = path.join(dir, "Panel__70_1.expected.json");
    fs.copyFileSync(expectedFile, exp2);
    const run = await probe(["--expected", exp2, "--url", `http://127.0.0.1:${port}/?v=${v}`, "--out", dir + path.sep, "--project", ROOT, "--ready", "none"]);
    if (run.status !== 0) console.log(run.stderr);
    const cmp = runSync(process.execPath, [path.join(ROOT, "design-to-code", "verify-screen.ts"), "--compare", exp2, path.join(dir, "Panel__70_1.measured.json"), "--out", dir], { cwd: proj });
    const rep = readJsonOrNull(path.join(dir, "Panel__70_1.report.json"), isJsonObject);
    if (rep === null) console.log(cmp.stderr);
    return rep ?? {};
  };
  const assetOf = (r: Record<string, unknown>): unknown => (isJsonObject(r.coverage) ? r.coverage.assetIdentity : undefined);
  const wrong = (r: Record<string, unknown>): unknown[] => (Array.isArray(r.deltas) ? r.deltas.filter((d) => isJsonObject(d) && d.field === "asset identity") : []);
  const unverified = (r: Record<string, unknown>): unknown[] => (Array.isArray(r.unverifiable) ? r.unverifiable.filter((d) => isJsonObject(d) && d.field === "asset identity") : []);
  const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const reports = Object.fromEntries(await Promise.all(["renamed", "inlined", "swapped", "rewritten", "negotiated", "turned", "turnedInline", "upright", "turnedInside", "turnedOuter", "uprightInside"].map(async (v) => [v, await judge(v)] as const)));
  const { renamed = {}, inlined = {}, swapped = {}, rewritten = {}, negotiated = {}, turned = {}, turnedInline = {}, upright = {}, turnedInside = {}, turnedOuter = {}, uprightInside = {} } = reports;
  for (const [v, r] of Object.entries(reports)) console.log(`  ${v}: verdict ${String(r.verdict)} · ${JSON.stringify(assetOf(r))}`);
  check("a bundler-renamed copy of the exported icon and an image fill's source: both verified, nothing against them", eq(assetOf(renamed), { verified: 2, wrong: 0, unverified: 0 }) && wrong(renamed).length === 0);
  check("an inline, recoloured <svg> without Figma's defs and a data: URL: both verified", eq(assetOf(inlined), { verified: 2, wrong: 0, unverified: 0 }) && wrong(inlined).length === 0);
  check("the export's other files drawn instead (one icon from another screen's assets/): two HIGH deltas naming both files, verdict fail",
    eq(assetOf(swapped), { verified: 0, wrong: 2, unverified: 0 }) && swapped.verdict === "fail"
    && wrong(swapped).some((d) => isJsonObject(d) && d.severity === "high" && d.expected === "assets/arrow.svg" && d.actual === "assets/chevron.svg"));
  const byEye = (r: Record<string, unknown>): number => unverified(r).filter((u) => isJsonObject(u) && /draws the right file.*by eye/.test(String(u.why))).length;
  check("the right files turned by CSS (an <img>, a photo in a mirrored wrapper, an inline <svg>): unverified, to check by eye, never a wrong icon",
    eq(assetOf(turned), { verified: 0, wrong: 0, unverified: 2 }) && byEye(turned) === 2 && wrong(turned).length === 0 && eq(assetOf(turnedInline), { verified: 1, wrong: 0, unverified: 1 }) && byEye(turnedInline) === 1 && wrong(turnedInline).length === 0);
  check("an inline <svg> turned by CSS on its shape, or by the <svg> around it: unverified too; turned inside and back outside: verified",
    [turnedInside, turnedOuter].every((r) => eq(assetOf(r), { verified: 1, wrong: 0, unverified: 1 }) && byEye(r) === 1) && eq(assetOf(uprightInside), { verified: 2, wrong: 0, unverified: 0 }));
  check("the right files turned twice back to upright, or only moved and scaled: still verified", eq(assetOf(upright), { verified: 2, wrong: 0, unverified: 0 }));
  check("an SVGO-rewritten icon and a CSS background: unverified with reasons, no delta, verdict not fail", eq(assetOf(rewritten), { verified: 0, wrong: 0, unverified: 2 }) && wrong(rewritten).length === 0
    && rewritten.verdict !== "fail" && unverified(rewritten).some((u) => isJsonObject(u) && /CSS background/.test(String(u.why))) && unverified(rewritten).some((u) => isJsonObject(u) && /matches no exported file/.test(String(u.why))));
  check(`a content-negotiated image is judged by the bytes Chromium painted, not a separate request's: the other photo it drew is wrong (${JSON.stringify(assetOf(negotiated))})`,
    eq(assetOf(negotiated), { verified: 1, wrong: 1, unverified: 0 }) && negotiated.verdict === "fail" && wrong(negotiated).some((d) => isJsonObject(d) && d.actual === "assets/other-photo.png"));
  const measuredText = fs.readFileSync(path.join(verifyDir, "inlined", "Panel__70_1.measured.json"), "utf8");
  check("the measured file records the identity, never the inline markup or a data: payload", !measuredText.includes('"markup"') && !measuredText.includes("base64,iVBOR"));
  assetServer.closeAllConnections(); assetServer.close();
}

// #280: the probe records the code of the frame's plan around the page load — what --compare holds the numbers to
{
  const proj = path.join(tmp, "code-project"), vd = path.join(proj, "design", "verify");
  for (const d of ["design/verify", "design/plan", "src"]) fs.mkdirSync(path.join(proj, d), { recursive: true });
  fs.writeFileSync(path.join(proj, "package.json"), "{}\n");
  const src = path.join(proj, "src", "Directory.tsx"), expFile = path.join(vd, SET + ".expected.json"), out = path.join(vd, SET);
  fs.writeFileSync(src, "export const v = 1;\n");
  fs.copyFileSync(expected, expFile);
  fs.writeFileSync(path.join(proj, "design/plan", SET + ".json"), JSON.stringify({ nodeId: "50:1", files: ["src/Directory.tsx"] }));
  const run = (): Promise<Run> => probe(["--expected", expFile, "--url", url(), "--project", ROOT]);
  const compare = (): string[] => {
    runSync(process.execPath, [path.join(ROOT, "design-to-code", "verify-screen.ts"), "--compare", expFile, out + ".measured.json"], { cwd: proj });
    const rep = readJsonOrNull(out + ".report.json", isJsonObject);
    return rep !== null && Array.isArray(rep.integrity) ? rep.integrity.map(String) : ["(no report)"];
  };
  const v1 = crypto.createHash("sha256").update(fs.readFileSync(src)).digest("hex").slice(0, 16);
  const rc = await run();
  if (rc.status !== 0) console.log(rc.stderr);
  check("[code] the probe records the hash of the plan's files; --compare has no integrity reason",
    JSON.stringify(read(out)?.code) === JSON.stringify({ root: "../..", plans: { [`design/plan/${SET}.json`]: ["src/Directory.tsx"] }, frames: {}, files: { "src/Directory.tsx": v1 } }) && /^code {2}1 file\(s\)/m.test(rc.stderr) && compare().length === 0);
  fs.writeFileSync(src, "export const v = 2;\n");
  const stale = compare();
  check(`[code] the source edited, --compare on the same measured file: the integrity reason says to re-measure (got ${stale.join(" | ")})`, stale.length === 1 && /^the code changed since it was measured: src\/Directory\.tsx — re-measure/.test(stale[0] ?? ""));
  onPage = () => fs.writeFileSync(src, "export const v = 3;\n");
  const rm = await run();
  onPage = null;
  const moved = compare();
  check(`[code] edited while the page was measured: measured (exit 0) with a note, and --compare asks for another measurement (got ${moved.join(" | ")})`,
    rm.status === 0 && read(out)?.code?.changed?.join() === "src/Directory.tsx" && /note {2}the code changed while the screen was being measured/.test(rm.stderr) && moved.length === 1 && /while the screen was being measured/.test(moved[0] ?? ""));
  await run();
  check("[code] measured again: no integrity reason", compare().length === 0);
}

finish();
report();

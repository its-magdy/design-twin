// capture-verify-run.ts — `capture-page --verify <export>`: verify after write, against code (docs/write-plane-spec.md
// decision 25). A captured screen, once written and read back to disk, is checked against the page it was captured from
// by the verify step's own scripts, run as they are: verify-screen --expect on the export, verify-probe on the page with
// --tags (each layer's element, from the capture's page map: capture-verify.ts), verify-screen --compare. The report is
// theirs (<out>/verify/<Layer>__<id>.report.json); this prints how the layers were paired and the compare's headline.
//
// The verify set is kept under the capture's own --out, never in design/verify: that is where a plan's verify reports are
// found (verify-locate.ts), and the compare's report of a capture check can say pass where the check does not (a layer
// the file no longer has leaves the compare no row to fail). The check's own verdict is <out>/<name>@<width>.verify.json.
//
// Files: the tags file beside the page map (<out>/<name>@<width>.verify-tags.json); everything else is the verify set's.
// Writes nothing to Figma.
import fs from "node:fs";
import path from "node:path";
import { anyJson, readJson } from "../bridge/src/read-json.ts";
import { writeFileAtomic } from "../bridge/src/atomic-write.ts";
import { siblingScript } from "./cli-args.ts";
import { screenRoots } from "./export-shape.ts";
import { runSync, type ProcResult } from "./proc.ts";
import { isJsonObject } from "./types.ts";
import { captureOfRoot, drawnRows, drawnSince, isPageMap, isWalkCount, notCompared, tagsFor, type PageMap } from "./capture-verify.ts";

export interface VerifyCaptureOptions {
  project: string;
  /** the written screen's export, as given (relative to cwd, or absolute) */
  exportFile: string;
  /** the capture's out dir, project-relative */
  outRel: string;
  /** --name: the capture's slug when the root no longer carries it */
  name?: string | undefined;
  /** --width: the capture's width when the root no longer carries it (default: the root's name, else its width) */
  width?: number | undefined;
  /** why a file (or a directory, `dirs`) the check reads or writes under the capture's dir leads out of the project on
   *  disk (null: it does not) */
  escapes: (files: string[], dirs?: string[]) => string | null;
  /** --url: where the page is now, when not where it was captured */
  url?: string | undefined;
  timeout: number;
  browserPath?: string | undefined;
  /** which of these elements of the page are, now, controls the browser draws itself, each with what that drawing depends on
   *  (null: that could not be read) */
  stillDrawn: (at: { url: string; map: PageMap }, paths: string[]) => Promise<Map<string, string> | null>;
  tool: string;
}

/** verify-probe.ts's, which this does not load for one name */
const BEHAVIOUR_OFF_ENV = "DESIGNTWIN_TEST_BEHAVIOUR_OFF";
const PROBE_MS = 300_000, SCRIPT_MS = 120_000;

/** Runs the check and prints it; the exit is the compare's (0 the verdict passes, 1 not), or the step's that stopped it. */
export async function verifyCapture(o: VerifyCaptureOptions): Promise<number> {
  const fail = (msg: string): number => { console.error(`${o.tool}: ${msg}`); return 2; };
  // both real paths: the MCP server names the export by its resolved path (/private/tmp/… for /tmp/…)
  const real = (p: string): string => { try { return fs.realpathSync(p); } catch { return p; } };
  const exportAbs = real(path.resolve(o.exportFile));
  const exportRel = path.relative(real(o.project), exportAbs).split(path.sep).join("/");
  if (exportRel.startsWith("..") || path.isAbsolute(exportRel)) return fail(`--verify ${o.exportFile} is not inside --project (${o.project}): read the screen with writeToDisk into the project's design/export`);
  const r = readJson(exportAbs, anyJson);
  if ("error" in r) return fail(`--verify ${o.exportFile}: ${r.error}`);
  const roots = screenRoots(r.doc);
  const root = roots[0];
  if (roots.length !== 1 || !root) return fail(`--verify ${o.exportFile} holds ${roots.length} screens: read the one written root (figma_export_url {url: "<root id>", writeToDisk: true})`);
  const named = captureOfRoot(root.name);
  const width = o.width ?? (named ? named.width : root.box ? Math.round(root.box.w) : NaN);
  const name = o.name ?? (named ? named.name : null);
  if (name === null || !Number.isFinite(width)) return fail(`the screen '${root.name}' is not named as a capture names it ('<name> @<width>'): pass --name <the capture's name> (and --width <the width it was captured at>)`);
  const mapRel = `${o.outRel}/${name}@${width}.paths.json`;
  const mapAbs = path.join(o.project, ...mapRel.split("/"));
  const tagsRel = `${o.outRel}/${name}@${width}.verify-tags.json`;
  const tagsAbs = path.join(o.project, ...tagsRel.split("/"));
  // the verify set's directory (a new one is named with a trailing "/", as verify-screen --out takes it)
  const verifyRel = `${o.outRel}/verify/`;
  const verifyAbs = path.join(o.project, ...o.outRel.split("/"), "verify");
  const escaped = o.escapes([mapAbs, tagsAbs], [verifyAbs]);
  if (escaped !== null) return fail(`the capture's files must stay inside --project on disk: ${escaped} — nothing checked`);
  if (!fs.existsSync(mapAbs)) return fail(`no page map ${mapRel}: capture the page again (a capture writes one per width; --name and --width name a renamed one), then write and read it back`);
  const m = readJson(mapAbs, isPageMap);
  if (!("doc" in m)) return fail(`cannot read the page map ${mapRel}: ${m.error}`);
  const map = m.doc;
  const tagging = tagsFor(root, map.tree);
  // the buttons the browser draws itself: compared with what it draws, as captured, not with their computed border
  const url = o.url ?? map.url;
  const pathOf = new Map(tagging.tags.map((t) => [t.nodeId, t.path]));
  const captured = drawnRows(tagging.tags, map.tree);
  // …while it still does: a border the page gives one since can have the very values the default one computes to
  const now = captured.length ? await o.stillDrawn({ url, map }, captured.map((r) => pathOf.get(r.nodeId) ?? "")) : null;
  const drawn = captured.filter((r) => { const key = now?.get(pathOf.get(r.nodeId) ?? ""); return key !== undefined && (r.key === undefined || r.key === key); });
  if (captured.length && !now) console.error(`note  could not read which controls the browser draws itself: ${captured.length} compared with their computed border`);
  writeFileAtomic(tagsAbs, JSON.stringify({ screen: root.id, document: map.root === null, root: map.root, ...(map.paints ? { paints: true } : {}), tags: tagging.tags, texts: tagging.texts, ...(map.walk?.components ? { components: map.walk.components } : {}), ...(drawn.length ? { drawn } : {}), ...(tagging.placed.length ? { placed: tagging.placed } : {}), ...(tagging.rounded.length ? { rounded: tagging.rounded } : {}) }, null, 1) + "\n");

  const bun = (script: string, args: string[], timeoutMs: number): ProcResult =>
    runSync(process.execPath, ["--no-install", "--no-env-file", siblingScript(script), ...args], { cwd: o.project, timeoutMs });
  const stopped = (step: string, p: ProcResult): number => {
    const out = (p.stdout + (p.stderr ? (p.stdout ? "\n" : "") + p.stderr : "")).trim();
    console.error(`${o.tool}: ${step} stopped (exit ${p.status ?? (p.timedOut ? "timeout" : "none")})${out ? `:\n${out}` : ""}`);
    return p.status !== null && p.status !== 0 ? p.status : 1;
  };

  const expect = bun("verify-screen", ["--expect", exportRel, "--capture", "--out", verifyRel], SCRIPT_MS);
  // the verify scripts print to stderr; an expectation kept as it was (the same export re-read) is named by its note
  const expected = /^(?:wrote |note {2})(.+?\.expected\.json)(?:$| is byte-identical|: only exportedAt changed)/m.exec(expect.stderr + "\n" + expect.stdout)?.[1];
  if (expect.status !== 0 || expected === undefined) return stopped("verify-screen --expect", expect);
  const probe = bun("verify-probe", ["--expected", expected, "--url", url, "--viewport", `${map.viewport.w}x${map.viewport.h}`, "--ready", map.ready ?? "none",
    "--tags", tagsRel, "--project", o.project, "--timeout", String(o.timeout), ...(o.browserPath !== undefined ? ["--browser-path", o.browserPath] : []),
    // (tests only, as for the probe itself: the behaviour checks are most of a run's time)
    ...(process.env[BEHAVIOUR_OFF_ENV] === "1" ? ["--behaviour", "off"] : [])], PROBE_MS);
  if (probe.status !== 0) return stopped("verify-probe", probe);
  const measuredLine = /^measured \d+ of \d+ spec.*$/m.exec(probe.stderr + "\n" + probe.stdout)?.[0];
  const measured = expected.replace(/\.expected\.json$/, ".measured.json");
  const compare = bun("verify-screen", ["--compare", expected, measured, ...(drawn.length || tagging.placed.length || tagging.rounded.length ? ["--drawn", tagsRel] : [])], SCRIPT_MS);
  if (compare.status !== 0 && compare.status !== 1) return stopped("verify-screen --compare", compare);

  // paths of the page map that name no element on the page now (the page changed since the capture): those layers
  // were not measured — paired in the file, but not on the page
  const mDoc = readJson(path.join(o.project, ...measured.split("/")), anyJson);
  const mNotes = "doc" in mDoc && isJsonObject(mDoc.doc) && Array.isArray(mDoc.doc.notes) ? mDoc.doc.notes.filter((n): n is string => typeof n === "string") : [];
  const lostN = Number(/— (\d+) path\(s\) name no element on the page now/.exec(mNotes.join("\n"))?.[1] ?? 0);
  const reportRel = expected.replace(/\.expected\.json$/, ".report.json");
  const rDoc = readJson(path.join(o.project, ...reportRel.split("/")), anyJson);
  const compareVerdict = "doc" in rDoc && isJsonObject(rDoc.doc) && typeof rDoc.doc.verdict === "string" ? rDoc.doc.verdict : null;
  // the capture check's own verdict: the compare's, unless the shapes part — a layer of the capture the file no longer
  // has leaves no row in the compare to fail, so its report alone may say pass
  const parted = tagging.partings.length > 0;
  // …and what the page was given since: no layer of the file is there to say it
  const walk = "doc" in mDoc && isJsonObject(mDoc.doc) ? mDoc.doc.walk : undefined, since = drawnSince(map.walk, isWalkCount(walk) ? walk : undefined);
  const passes = compare.status === 0 && !parted && lostN === 0 && since.length === 0;
  const verdict = parted ? "fail (the file and the capture part)" : lostN || since.length ? "fail (the page changed since the capture)" : compare.status === 0 ? "pass" : "fail";
  // said beside the verdict, whatever it is: a pass is about what was compared
  const rowsOf = (key: string): Array<{ nodeId: string; field: string; why?: string }> => {
    const rows = "doc" in rDoc && isJsonObject(rDoc.doc) ? rDoc.doc[key] : undefined;
    return (Array.isArray(rows) ? rows : []).flatMap((r) => (isJsonObject(r) && typeof r.nodeId === "string" && typeof r.field === "string" ? [{ nodeId: r.nodeId, field: r.field, ...(typeof r.why === "string" ? { why: r.why } : {}) }] : []));
  };
  const unchecked = notCompared(map.lost, [...rowsOf("notComparable"), ...rowsOf("unverifiable")]);
  const verdictRel = `${o.outRel}/${name}@${width}.verify.json`;
  writeFileAtomic(path.join(o.project, ...verdictRel.split("/")), JSON.stringify({
    screen: root.id, url, verdict, compare: { verdict: compareVerdict, report: reportRel },
    paired: tagging.tagged - lostN, elementGone: lostN, textsOfElements: tagging.texts.length, noElement: tagging.noElement, notPaired: { file: tagging.unmapped, capture: tagging.missing, partings: tagging.partings },
    ...(since.length ? { drawnSince: since } : {}),
    ...(unchecked.length ? { notCompared: unchecked } : {}),
  }, null, 1) + "\n");

  console.log(`${passes ? "PASS" : "NOT A PASS"} — '${root.name}' (${root.id}) against ${url}: ${tagging.tagged - lostN} layer(s) paired with their element by the capture's page map, ` +
    `${tagging.texts.length} text(s) with the part of an element's words they are` + (tagging.noElement ? `, ${tagging.noElement} with neither (matched by the probe's text rule)` : "") +
    (lostN ? `; ${lostN} layer(s) whose element the page no longer has where it was captured (not measured — capture again)` : "") +
    (since.length ? `; the page draws what it did not at the capture: ${since.join(", ")} (no layer of the file is compared with it \u2014 capture again)` : "") +
    (parted ? `; not paired: ${tagging.unmapped} layer(s) of the file, ${tagging.missing} of the capture (they part at ${tagging.partings.join("; ")}) — compare those by hand, or capture and write again` : "") +
    ` · ${verdictRel}`);
  if (unchecked.length) console.log(`NOT COMPARED \u2014 look at these by eye: ${unchecked.join("; ")}`);
  if (measuredLine) console.log(measuredLine);
  // the compare's own lines (its headline, the probe, behaviour and visual lines, where the report went), not its notes —
  // its headline is about the paired layers only
  for (const line of (compare.stderr + "\n" + compare.stdout).split("\n")) if (line.trim() !== "" && !line.startsWith("note ")) console.log(/^(PASS|FAIL|INCOMPLETE)\b/.test(line) ? "compare: " + line : line);
  return passes ? 0 : 1;
}

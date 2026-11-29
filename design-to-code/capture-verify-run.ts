// capture-verify-run.ts — `capture-page --verify <export>`: verify after write, against code (docs/write-plane-spec.md
// decision 25). A captured screen, once written and read back to disk, is checked against the page it was captured from
// by the verify step's own scripts, run as they are: verify-screen --expect on the export, verify-probe on the page with
// --tags (each layer's element, from the capture's page map: capture-verify.ts), verify-screen --compare. The report is
// theirs (design/verify/<Layer>__<id>.report.json); this prints how the layers were paired and the compare's headline.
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
import { captureOfRoot, isPageMap, tagsFor } from "./capture-verify.ts";

export interface VerifyCaptureOptions {
  project: string;
  /** the written screen's export, as given (relative to cwd, or absolute) */
  exportFile: string;
  /** the capture's out dir, project-relative */
  outRel: string;
  /** --name: the capture's slug when the root no longer carries it */
  name?: string | undefined;
  /** --url: where the page is now, when not where it was captured */
  url?: string | undefined;
  timeout: number;
  browserPath?: string | undefined;
  tool: string;
}

const PROBE_MS = 300_000, SCRIPT_MS = 120_000;

/** Runs the check and prints it; the exit is the compare's (0 the verdict passes, 1 not), or the step's that stopped it. */
export function verifyCapture(o: VerifyCaptureOptions): number {
  const fail = (msg: string): number => { console.error(`${o.tool}: ${msg}`); return 2; };
  const exportAbs = path.resolve(o.exportFile);
  const exportRel = path.relative(o.project, exportAbs).split(path.sep).join("/");
  if (exportRel.startsWith("..") || path.isAbsolute(exportRel)) return fail(`--verify ${o.exportFile} is not inside --project (${o.project}): read the screen with writeToDisk into the project's design/export`);
  const r = readJson(exportAbs, anyJson);
  if ("error" in r) return fail(`--verify ${o.exportFile}: ${r.error}`);
  const roots = screenRoots(r.doc);
  const root = roots[0];
  if (roots.length !== 1 || !root) return fail(`--verify ${o.exportFile} holds ${roots.length} screens: read the one written root (figma_export_url {url: "<root id>", writeToDisk: true})`);
  const named = captureOfRoot(root.name);
  const width = named ? named.width : root.box ? Math.round(root.box.w) : NaN;
  const name = o.name ?? (named ? named.name : null);
  if (name === null || !Number.isFinite(width)) return fail(`the screen '${root.name}' is not named as a capture names it ('<name> @<width>'): pass --name <the capture's name>`);
  const mapRel = `${o.outRel}/${name}@${width}.paths.json`;
  const mapAbs = path.join(o.project, ...mapRel.split("/"));
  if (!fs.existsSync(mapAbs)) return fail(`no page map ${mapRel}: capture the page again (a capture writes one per width), then write and read it back`);
  const m = readJson(mapAbs, isPageMap);
  if (!("doc" in m)) return fail(`cannot read the page map ${mapRel}: ${m.error}`);
  const map = m.doc;
  const tagging = tagsFor(root, map.tree);
  const tagsRel = `${o.outRel}/${name}@${width}.verify-tags.json`;
  writeFileAtomic(path.join(o.project, ...tagsRel.split("/")), JSON.stringify({ screen: root.id, tags: tagging.tags }, null, 1) + "\n");
  const url = o.url ?? map.url;

  const bun = (script: string, args: string[], timeoutMs: number): ProcResult =>
    runSync(process.execPath, ["--no-install", "--no-env-file", siblingScript(script), ...args], { cwd: o.project, timeoutMs });
  const stopped = (step: string, p: ProcResult): number => {
    const out = (p.stdout + (p.stderr ? (p.stdout ? "\n" : "") + p.stderr : "")).trim();
    console.error(`${o.tool}: ${step} stopped (exit ${p.status ?? (p.timedOut ? "timeout" : "none")})${out ? `:\n${out}` : ""}`);
    return p.status !== null && p.status !== 0 ? p.status : 1;
  };

  const expect = bun("verify-screen", ["--expect", exportRel], SCRIPT_MS);
  // the verify scripts print to stderr
  const expected = /^wrote (.+\.expected\.json)$/m.exec(expect.stderr + "\n" + expect.stdout)?.[1];
  if (expect.status !== 0 || expected === undefined) return stopped("verify-screen --expect", expect);
  const probe = bun("verify-probe", ["--expected", expected, "--url", url, "--viewport", `${map.viewport.w}x${map.viewport.h}`, "--ready", map.ready ?? "none",
    "--tags", tagsRel, "--project", o.project, "--timeout", String(o.timeout), ...(o.browserPath !== undefined ? ["--browser-path", o.browserPath] : [])], PROBE_MS);
  if (probe.status !== 0) return stopped("verify-probe", probe);
  const measuredLine = /^measured \d+ of \d+ spec.*$/m.exec(probe.stderr + "\n" + probe.stdout)?.[0];
  const measured = expected.replace(/\.expected\.json$/, ".measured.json");
  const compare = bun("verify-screen", ["--compare", expected, measured], SCRIPT_MS);
  if (compare.status !== 0 && compare.status !== 1) return stopped("verify-screen --compare", compare);

  const parted = tagging.unmapped ? ` · ${tagging.unmapped} layer(s) not paired (the file and the capture part: ${tagging.partings.join("; ")})` : "";
  console.log(`${o.tool}: verify '${root.name}' (${root.id}) against ${url} — ${tagging.tagged} layer(s) paired with their element by the capture's page map, ` +
    `${tagging.noElement} with no element of their own (matched by the probe's text rule)${parted}`);
  if (measuredLine) console.log(measuredLine);
  // the compare's own lines (its headline, the probe, behaviour and visual lines, where the report went), not its notes
  for (const line of (compare.stderr + "\n" + compare.stdout).split("\n")) if (line.trim() !== "" && !line.startsWith("note ")) console.log(line);
  return compare.status;
}

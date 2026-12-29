// report-freshness.ts — what a verify report was computed against, and whether that still holds. ONE module both stamps
// (verify-screen --compare records it in report.inputs) and judges (plan-status.ts, a plan's status; verify-compare's SAME BUILD
// SERVED note): a report is fresh, or stale with typed reasons, each worded once (staleText). It also binds a measured
// file to its expectation and run (verify-compare's integrity reasons, verify-run's --phase measured/done refusals —
// measuredText). A plan's verification.recorded is read against the report it names in verification-evidence.ts.
//
// Freshness is decided by CONTENT, never by a clock: the export's content hash (timestamps stripped — a no-change re-pull
// rewrites only exportedAt), the expectation file's sha256, each code file's content hash (never an mtime, which a `touch`
// or a fresh clone flips) and the hash of the plan's waivers[]/descopes[]. git HEAD is recorded and shown, never a reason:
// a commit does not say whether the tree was dirty. The code hashes a report carries are the MEASUREMENT's (measured-code.ts),
// checked at --compare against the code on disk: another code is an integrity reason, answered by measuring again. The git calls go through `Git` (injected; systemGit runs git).
//
// The waivers hash is owner-decisions.ts's (waiversHash): plan-binding records it at --compare (report.inputs.waivers), this judges by it.
//
// The consequence of a reason is each caller's: plan-status reads a stale report as `unverified`, verify-compare grades
// an unbound measured file `incomplete`, verify-run refuses to record it.
import fs from "node:fs";
import path from "node:path";
import { sha256Hex } from "../bridge/src/hash.ts";
import { exportContentSha256, fileHashes, planCodeFiles } from "./content-hash.ts";
import { planKey, plansOfFrames, rootFrom } from "./measured-code.ts";
import { isPlanFile, planNode, readPlan } from "./node-artefacts.ts";
import { canonical } from "./run-cache.ts";
import { waiversChanged } from "./owner-decisions.ts";
import { runSync } from "./proc.ts";
import { isJsonObject } from "./types.ts";
import type { CodeInputs, ExportInput, MeasuredCode, Plan } from "./types.ts";
import { scriptCmd } from "./cli-args.ts";
import { siblingFile } from "./verify-sets.ts";

// ---------------------------------------------------------------- the git seam

/** The git facts a report records. Informational: neither is ever a stale reason. */
export interface Git {
  /** `git rev-parse HEAD` in `cwd`, or null (not a work tree, no git, anything else) */
  head(cwd: string): string | null;
  /** whether the work tree has changes outside design/ (the verifier's own files), or null when unknown */
  dirty(cwd: string): boolean | null;
}
const OBJECT_ID_LINE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})\s*$/;
/** The real git, through proc.ts runSync. */
export const systemGit: Git = {
  head(cwd) {
    try {
      // exit 0 must come with an object id — 40 hex digits (SHA-1), or 64 in a SHA-256 repository (`git init
      // --object-format=sha256`): an empty capture (Bun #46142) is re-run once, then reads as "no head"
      const r = runSync("git", ["rev-parse", "HEAD"], { cwd, timeoutMs: 2000, expect: OBJECT_ID_LINE });
      const h = r.status === 0 && r.stdout.trim();
      return h && OBJECT_ID_LINE.test(h) ? h : null;
    } catch { return null; }
  },
  dirty(cwd) {
    try {
      // porcelain v2 --branch always prints its `# branch.oid` header, so an empty capture (Bun #46142: exit 0, no stdout)
      // is never read as "clean": it is re-run once, then unknown (null). A change is any non-header line.
      const r = runSync("git", ["status", "--porcelain=v2", "--branch", "--", ".", ":(exclude)design"], { cwd, timeoutMs: 5000, expect: /^# branch\.oid /m });
      return r.status === 0 && !r.lost ? r.stdout.split("\n").some((l) => l !== "" && !l.startsWith("#")) : null;
    } catch { return null; }
  },
};

// ---------------------------------------------------------------- what a report was computed against

/** What a report says it was computed against — the one reader of report.inputs for freshness (null: not recorded). */
export interface ReportInputs { exportContentSha256: string | null; /** a flow's exports, one by one (absent: one export, or a report from before they were recorded) */ exports?: ExportInput[]; expectationSha256: string | null; code: CodeInputs | null; waiversSha256: string | null }
const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
/** A flow's exports as recorded: all of them, or none when any row is unreadable (never a shorter list). */
function exportInputs(x: unknown): ExportInput[] | null {
  if (!Array.isArray(x) || !x.length) return null;
  const rows = x.flatMap((r: unknown): ExportInput[] => {
    const file = isJsonObject(r) ? str(r.file) : null, sha = isJsonObject(r) ? str(r.contentSha256) : null, nodeId = isJsonObject(r) ? str(r.nodeId) : null;
    return file !== null && sha !== null ? [{ ...(nodeId !== null ? { nodeId } : {}), file, contentSha256: sha }] : [];
  });
  return rows.length === x.length ? rows : null;
}
export function reportInputs(report: { inputs?: unknown }): ReportInputs {
  const i = isJsonObject(report.inputs) ? report.inputs : {};
  const code = isJsonObject(i.code) && isJsonObject(i.code.files) ? i.code : null;
  const files: Record<string, string | null> = {};
  if (code && isJsonObject(code.files)) for (const [k, v] of Object.entries(code.files)) files[k] = typeof v === "string" ? v : null;
  const exports = exportInputs(i.exports);
  return {
    exportContentSha256: str(i.exportContentSha256),
    ...(exports ? { exports } : {}),
    expectationSha256: str(i.expectationSha256),
    code: code ? { ...(typeof code.plan === "string" ? { plan: code.plan } : {}), ...(typeof code.root === "string" ? { root: code.root } : {}),
      ...(Array.isArray(code.frames) ? { frames: code.frames.filter((f): f is string => typeof f === "string") } : {}), files, ...(code.gitHead === null || typeof code.gitHead === "string" ? { gitHead: code.gitHead } : {}) } : null,
    waiversSha256: isJsonObject(i.waivers) ? str(i.waivers.sha256) : null,
  };
}

/** A screen the export index files under a file (`filed`) that is missing or cannot be read, while `file`, the export it was
 *  read from before, is still on disk ("": there is no such other export). Project-relative paths. */
export interface MissingExport { nodeId: string | null; filed: string; file: string }
/** What looking an export up gives: its doc, or why there is none to read; null: not found. */
export type FoundExport = { doc: unknown } | { missing: MissingExport } | null;

/** Why a report no longer describes the design, expectation, code or waivers on disk. */
export type StaleReason =
  | { kind: "no-export-sha" }
  | { kind: "no-export"; file?: string }
  | ({ kind: "export-missing" } & MissingExport)
  | { kind: "export-changed"; was: string; now: string; file?: string }
  | { kind: "expectation-changed"; expectation: string }
  | { kind: "no-code" }
  | { kind: "code-elsewhere" }
  | { kind: "code-changed"; files: string[] }
  | { kind: "waivers-changed" };

const listed = (files: readonly string[]): string => `${files.slice(0, 6).join(", ")}${files.length > 6 ? `, +${files.length - 6} more` : ""}`;
const missingAdvice = (files: readonly string[]): string => (files.some((f) => f.endsWith(" (missing)")) ? "; a missing file: restore it, or correct its path in the plan's files[]" : "");
export const WAIVERS_CHANGED = "waivers changed since the last compare — re-run --compare (with --plan <plan.json> when several plans describe the frame)";
/** The one wording of a stale reason for report `rel`. */
export function staleText(rel: string, r: StaleReason): string {
  switch (r.kind) {
    case "no-export-sha": return `${rel} does not record the content hash of the export it measured (inputs.exportContentSha256) — re-run ${scriptCmd("verify-screen")} --expect and --compare`;
    case "no-export": if (r.file !== undefined) return `cannot find ${r.file}, one of the screens ${rel} was computed from — pull it again, or re-run --expect and --compare on the screens there are`;
      return `cannot find this plan's screen export to compare with ${rel}'s inputs.exportContentSha256 — give the plan its \`file\` header`;
    case "export-missing": return `the export index files ${r.nodeId !== null ? `node ${r.nodeId}` : "this screen"} under ${r.filed}, which is missing or cannot be read${r.file ? `, so ${r.file} may be an older design and was not read` : ", and no other export of it is known"} — pull the screen again`;
    case "export-changed": return `the design changed since ${rel} was computed (${r.file !== undefined ? `${r.file}: ` : ""}export content sha256 ${r.was.slice(0, 12)}… → ${r.now.slice(0, 12)}…, timestamps ignored) — re-run --expect and --compare`;
    case "expectation-changed": return `${rel} was computed against a different ${r.expectation} than the one on disk (inputs.expectationSha256 no longer matches) — re-run --compare`;
    case "no-code": return `${rel} does not record which code it measured (inputs.code) — re-measure the screen from the project root, where design/plan/ lists this screen's files, then --compare`;
    case "code-elsewhere": return `${rel} was compared in another project folder than this plan's — run --compare from the folder that holds design/plan/ for this screen`;
    case "code-changed": return `${rel} measured different code — changed since: ${listed(r.files)} — re-measure the screen, then --compare (comparing the old measurements again cannot verify it)${missingAdvice(r.files)}`;
    case "waivers-changed": return `${rel}: ${WAIVERS_CHANGED} (the plan's waivers[]/descopes[] are not the ones the report applied)`;
  }
}

/** What a report records about the design and the run it was computed against (verify-compare writes it into
 *  report.inputs beside the code `stamp` gives and plan-binding.ts's waivers hash): the expectation's sha256 and the export content hash it
 *  carries, the measured file's sha256 and the expectation it says it measured. Pure: the shas are the caller's. */
export function stampEvidence(o: { expectation: { exportContentSha256?: unknown; exports?: unknown }; expectationSha256?: string | undefined; measuredSha256?: string | undefined; measured: { expectationSha256?: unknown } }):
  { expectationSha256?: string; measuredSha256?: string; measuredAgainst?: string; exportContentSha256?: string; exports?: ExportInput[] } {
  const against = str(o.measured.expectationSha256), exportSha = str(o.expectation.exportContentSha256), exports = exportInputs(o.expectation.exports);
  return {
    ...(o.expectationSha256 ? { expectationSha256: o.expectationSha256 } : {}),
    ...(o.measuredSha256 ? { measuredSha256: o.measuredSha256 } : {}),
    ...(against !== null ? { measuredAgainst: against } : {}),
    // WHAT was measured, by content — the design, timestamps stripped
    ...(exportSha !== null ? { exportContentSha256: exportSha } : {}),
    ...(exports ? { exports } : {}),
  };
}

// ---------------------------------------------------------------- a measured file's run

/** Why a measured file is not this expectation's and this run's. */
export type MeasuredReason =
  | { kind: "no-expectation" }
  | { kind: "other-expectation"; measured: string; current: string }
  | { kind: "other-run"; measuredRun: string; run: string }
  | { kind: "other-measured"; recorded: string; now: string };
/** The core of each measured reason — what --compare's integrity reasons and verify-run's refusals both say (each adds
 *  the file it is about and its own next step). */
export const MEASURED_PHRASES = {
  otherExpectation: "the measurements were taken against a DIFFERENT expectation",
  noExpectation: "measured file names no expectation (expectationSha256)",
  otherMeasured: "names a different measured file",
} as const;
const short = (sha: string): string => `${sha.slice(0, 12)}…`;
/** `subject`: what names the other measured file (default "its run"; --compare names the status file). */
export function measuredText(r: MeasuredReason, subject = "its run"): string {
  switch (r.kind) {
    case "no-expectation": return MEASURED_PHRASES.noExpectation;
    case "other-expectation": return `${MEASURED_PHRASES.otherExpectation} (${short(r.measured)} vs ${short(r.current)})`;
    case "other-run": return `the measured file was taken in run ${r.measuredRun}, not run ${r.run}`;
    case "other-measured": return `${subject} ${MEASURED_PHRASES.otherMeasured} (sha ${short(r.recorded)}, this one ${short(r.now)})`;
  }
}


// ---------------------------------------------------------------- a measured file's code

/** Why a measurement does not describe the code on disk now. */
export type CodeReason =
  | { kind: "code-unrecorded"; plan: string }
  | { kind: "code-elsewhere"; project: string }
  | { kind: "code-differs"; files: string[] }
  | { kind: "code-moved"; files: string[] };
/** The one wording of each — a --compare integrity reason. Every one is answered by measuring again. */
export function codeText(r: CodeReason): string {
  switch (r.kind) {
    case "code-unrecorded": return `the measured file does not record which code it measured (an older probe, no plan listing the screen's files then, or a hand-written file with no \`--status --phase measuring\` before its first capture) — re-measure; ` +
      `if the reason stays, name the plan when measuring: the probe's --steps ${r.plan}, or --plan ${r.plan} on --status for a file written by hand`;
    case "code-elsewhere": return `the code was measured in another project folder (${r.project}, seen from the one this --compare runs in) — the same path there is another file, so both run in one folder: run --compare from that one, or re-measure from this one`;
    case "code-differs": return `the code changed since it was measured: ${listed(r.files)} — re-measure (comparing the same measured file again cannot verify it)${missingAdvice(r.files)}` +
      (r.files.some((f) => f.endsWith(" (not recorded when measured)")) ? "; a file not recorded: the plan gained it since, or the measurement was not given this plan (the probe's --steps, --plan on --status)" : "");
    case "code-moved": return `the code changed while the screen was being measured: ${listed(r.files)} — the page may show either version; re-measure once the edits are done`;
  }
}
/** The code a measurement recorded (`was`) against the code of the plan --compare uses and
 *  of the flow's other frames, as it is now (`now`). A file is different when its content is, when it is gone or new, and
 *  when a plan gained it since; one of `scope` (what those plans listed when it was measured) that is in no plan now is
 *  still code the page was measured with. A file `listed` in files[] that is not on disk is one too, whatever the
 *  measurement recorded: nobody can say what code that is. Content only: an edit taken back is no change. [] = the measured
 *  code is this code. */
function bindCode(was: MeasuredCode, o: { now: CodeHashes; listed: ReadonlySet<string>; scope: readonly string[]; hash: (files: string[]) => CodeHashes }): CodeReason[] {
  const out: CodeReason[] = [];
  const now = { ...o.now, ...o.hash(o.scope.filter((f) => !Object.hasOwn(o.now, f))) };
  const differ = Object.keys(now).filter((f) => !Object.hasOwn(was.files, f) || was.files[f] !== now[f] || (now[f] === null && o.listed.has(f)))
    .map((f) => (now[f] === null ? `${f} (missing)` : !Object.hasOwn(was.files, f) ? `${f} (not recorded when measured)` : f));
  if (differ.length) out.push({ kind: "code-differs", files: differ });
  const moved = (was.changed ?? []).filter((f) => Object.hasOwn(now, f));
  if (moved.length) out.push({ kind: "code-moved", files: moved });
  return out;
}

type CodeHashes = Record<string, string | null>;
interface PlanRef { file: string; plan: Plan }
/** A plan's files[] entries, as written. */
const listedFiles = (plan: Plan | null | undefined): Set<string> => new Set(Array.isArray(plan?.files) ? plan.files.map(String) : []);

/** Bytes the caller already read this run (verify-build's project graph), else undefined: read from disk. */
export type CachedBytes = (rel: string) => Uint8Array | undefined;

export interface ReportFreshness {
  /** what --compare records about the code of the plan it used — the hashes the MEASUREMENT recorded (a file the plan
   *  dropped since included), never the ones on disk now, and git HEAD — with why the two are not the same code (`reasons`,
   *  bindCode: checked with no plan, or no files[], too). No `code` without a plan's files[], or when the measurement
   *  recorded none, or another folder's. A static-only file measured no page: it can never pass, and the code recorded is the code
   *  on disk. `frames`: the flow's frames, all recorded; `expectation` / `report`: the paths of the measurement's and of the report
   *  being written. (The plan's waivers/descopes hash is owner-decisions.ts's, beside it.) */
  stamp(plan: PlanRef | null, measured: { code?: MeasuredCode | undefined; staticOnly?: boolean; frames?: string[]; expectation: string; report: string }): { code?: CodeInputs; reasons: CodeReason[] };
  /** why report `rel` (project-relative; its expectation is `<set>.expected.json` beside it) no longer holds for this plan
   *  and export, in order — [] = fresh. A flow's report is of all its screens: every export it was computed from is found
   *  again (`exportOf`) and has to be the same, the plan's own among them, and so has the code of every frame's plan.
   *  `planFile`: the plan's file, whose name may carry its node */
  judge(rel: string, inputs: ReportInputs, now: { plan: Plan; planFile?: string | undefined; exportDoc: unknown; exportOf?: (x: ExportInput) => FoundExport }): StaleReason[];
  /** whether the plan's waivers/descopes are not the ones the report applied (a report that recorded none applied none) */
  waiversChanged(inputs: ReportInputs, plan: Plan): boolean;
}

export function reportFreshness(root: string, o: { git?: Git; cached?: CachedBytes } = {}): ReportFreshness {
  const git = o.git ?? systemGit;
  const codeNow = (plan: Plan): Record<string, string | null> => fileHashes(planCodeFiles(plan, root), root, o.cached);

  function expectationChanged(rel: string, inputs: ReportInputs): string | null {
    const want = inputs.expectationSha256;
    if (!want) return null;
    const expRel = siblingFile(rel, "report", "expected");
    try { return sha256Hex(fs.readFileSync(path.resolve(root, expRel))) !== want ? expRel : null; } catch { return null; }
  }

  /** why the design is not the one the report was computed from — null: it is */
  function exportStale(inputs: ReportInputs, was: string, exportDoc: unknown, exportOf: ((x: ExportInput) => FoundExport) | undefined): StaleReason | null {
    if (!exportDoc) return { kind: "no-export" };
    const own = exportContentSha256(exportDoc);
    if (!inputs.exports || !exportOf) return own === was ? null : { kind: "export-changed", was, now: own };
    const docs: unknown[] = [];
    for (const x of inputs.exports) {
      const found = exportOf(x);
      if (!found) return { kind: "no-export", file: x.file };
      if ("missing" in found) return { kind: "export-missing", ...found.missing };
      const doc = found.doc;
      const now = exportContentSha256(doc);
      if (now !== x.contentSha256) return { kind: "export-changed", was: x.contentSha256, now, file: x.file };
      docs.push(doc);
    }
    // the hash over them all is what the report is of; and a plan of a screen that is not among them is not what it measured
    const all = exportContentSha256(docs);
    if (all !== was) return { kind: "export-changed", was, now: all };
    return inputs.exports.some((x) => x.contentSha256 === own) ? null : { kind: "export-changed", was, now: own };
  }

  /** The plans beside the judged one that a flow's report is bound to: the one --compare used, which answers for its own
   *  frame whatever other plan describes it, and those of the other frames. No other plan of the judged one's frame. */
  function flowPlans(code: CodeInputs, plan: Plan, planFile: string | undefined): PlanRef[] {
    if (!code.frames?.length) return [];
    const own = planNode(plan, planFile), read = code.plan !== undefined ? readPlan(path.resolve(root, code.plan)) : null;
    const used = code.plan !== undefined && read && isPlanFile(read) ? { file: code.plan, plan: read.plan } : null;
    const usedNode = used ? planNode(used.plan, used.file) : null;
    return [...(used && (planFile === undefined || planKey(root, used.file) !== planKey(root, planFile)) ? [used] : []), ...plansOfFrames(root, code.frames.filter((f) => f !== own && f !== usedNode))];
  }

  /** the code of `plan` and of the `others` now, and the files[] entries among it */
  function codeOf(plan: Plan | null, others: readonly PlanRef[]): { now: CodeHashes; listed: Set<string> } {
    const all = [...(plan ? [plan] : []), ...others.map((x) => x.plan)];
    const now: CodeHashes = {};
    for (const x of all) Object.assign(now, codeNow(x));
    return { now, listed: new Set(all.flatMap((x) => [...listedFiles(x)])) };
  }

  return {
    stamp(p, m) {
      // (the plan used answers for its own frame, whichever of the flow's that is)
      const own = p ? planNode(p.plan, p.file) : null, frames = (m.frames ?? []).filter((f) => f !== own);
      const others = plansOfFrames(root, frames), { now, listed } = codeOf(p?.plan ?? null, others);
      const code = (files: CodeHashes): { code?: CodeInputs } => (p && listedFiles(p.plan).size
        ? { code: { plan: p.file, root: rootFrom(m.report, root), ...(m.frames?.length ? { frames: m.frames } : {}), files, gitHead: git.head(root) } } : {});
      if (m.staticOnly) return { ...code(p ? codeNow(p.plan) : {}), reasons: [] };
      const was = m.code;
      if (!was) {
        // (the plan to name: one that lists code)
        const plan = [...(p ? [p] : []), ...others].find((x) => planCodeFiles(x.plan, root).length)?.file;
        return { reasons: plan !== undefined ? [{ kind: "code-unrecorded", plan }] : [] };
      }
      if (was.root !== rootFrom(m.expectation, root)) {
        const project = path.relative(canonical(root), path.resolve(canonical(path.dirname(m.expectation)), was.root));
        return { reasons: [{ kind: "code-elsewhere", project: project.split(path.sep).join("/") }] };
      }
      // the files the plan used listed then; one the measurement did not know (renamed since, or no plan now): all of them
      const then = p ? was.plans[planKey(root, p.file)] : undefined;
      const scope = then ? [...then, ...frames.flatMap((f) => was.frames[f] ?? [])] : Object.keys(was.files);
      // (a file never recorded gets no made-up hash)
      const names = [...new Set([...Object.keys(now), ...scope])].filter((f) => Object.hasOwn(was.files, f));
      return { ...code(Object.fromEntries(names.map((f) => [f, was.files[f] ?? null]))), reasons: bindCode(was, { now, listed, scope, hash: (files) => fileHashes(files, root, o.cached) }) };
    },
    judge(rel, inputs, now) {
      const out: StaleReason[] = [];
      const exp = expectationChanged(rel, inputs);
      if (!inputs.exportContentSha256) {
        if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
        out.push({ kind: "no-export-sha" });
        return out;
      }
      const design = exportStale(inputs, inputs.exportContentSha256, now.exportDoc, now.exportOf);
      if (design?.kind === "no-export" || design?.kind === "export-missing") return [design];
      if (design) out.push(design);
      if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
      // a plan that lists no files[] has no code to tie a report to, whatever was recorded
      const measured = inputs.code && listedFiles(now.plan).size ? inputs.code : null;
      if (!measured) out.push({ kind: "no-code" });
      else if (measured.root !== undefined && measured.root !== rootFrom(path.resolve(root, rel), root)) out.push({ kind: "code-elsewhere" });
      else {
        // the plan's files, those of a flow's other plans, and those the screen was measured with that no plan
        // lists now
        const { now: own, listed } = codeOf(now.plan, flowPlans(measured, now.plan, now.planFile)), was = measured.files;
        const h = { ...own, ...fileHashes(Object.keys(was).filter((f) => !Object.hasOwn(own, f)), root, o.cached) };
        // a mapped module an older report never hashed reads "(not recorded)" — measuring again records it
        const differ = Object.keys(h).filter((f) => was[f] !== h[f] || (h[f] === null && listed.has(f)))
          .map((f) => (h[f] === null ? `${f} (missing)` : was[f] === undefined ? `${f} (not recorded)` : f));
        if (differ.length) out.push({ kind: "code-changed", files: differ });
      }
      if (waiversChanged(inputs.waiversSha256, now.plan)) out.push({ kind: "waivers-changed" });
      return out;
    },
    waiversChanged: (inputs, plan) => waiversChanged(inputs.waiversSha256, plan),
  };
}

/** Whether the code changed between two compares (verify-compare's SAME BUILD SERVED note): the files BOTH hashed
 *  differ — a key the earlier one never recorded (a mapped module, a file just added to files[]) says nothing about it —
 *  and with none in common, the git commits. Either side unrecorded: unchanged. */
export function codeChanged(before: CodeInputs | null | undefined, after: CodeInputs | null | undefined): boolean {
  if (!before || !after) return false;
  const common = Object.keys(before.files).filter((f) => Object.hasOwn(after.files, f));
  if (common.length) return common.some((f) => before.files[f] !== after.files[f]);
  return !!(before.gitHead && after.gitHead && before.gitHead !== after.gitHead);
}

/** Why a measured file is not bound to the expectation on disk (its sha; null: none to bind to) and to `run` (the run it
 *  is recorded in, and the measured file that run recorded): it names no expectation or another, was taken in another
 *  run, or is not the file its run recorded. [] = bound. */
export function bindMeasured(o: { expectationSha256: string | null | undefined; measured: { expectationSha256?: unknown; runId?: unknown }; measuredSha256: string | null | undefined;
  run?: { runId: string; measuredSha256?: string | undefined } | null | undefined }): MeasuredReason[] {
  const out: MeasuredReason[] = [];
  const named = str(o.measured.expectationSha256);
  if (o.expectationSha256) {
    if (named === null) out.push({ kind: "no-expectation" });
    else if (named !== o.expectationSha256) out.push({ kind: "other-expectation", measured: named, current: o.expectationSha256 });
  }
  const measuredRun = str(o.measured.runId);
  const run = o.run;
  if (run && measuredRun !== null && measuredRun !== run.runId) out.push({ kind: "other-run", measuredRun, run: run.runId });
  if (run && run.measuredSha256 && o.measuredSha256 && run.measuredSha256 !== o.measuredSha256) out.push({ kind: "other-measured", recorded: run.measuredSha256, now: o.measuredSha256 });
  return out;
}

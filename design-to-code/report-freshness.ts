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
import { readJson } from "../bridge/src/read-json.ts";
import { isVerifyExpectation } from "./doc-guards.ts";
import { otherFramePlans, rootFrom } from "./measured-code.ts";
import { canonical } from "./run-cache.ts";
import { waiversChanged } from "./owner-decisions.ts";
import { runSync } from "./proc.ts";
import { isJsonObject } from "./types.ts";
import type { CodeInputs, MeasuredCode, Plan } from "./types.ts";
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
export interface ReportInputs { exportContentSha256: string | null; expectationSha256: string | null; code: CodeInputs | null; waiversSha256: string | null }
const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
export function reportInputs(report: { inputs?: unknown }): ReportInputs {
  const i = isJsonObject(report.inputs) ? report.inputs : {};
  const code = isJsonObject(i.code) && isJsonObject(i.code.files) ? i.code : null;
  const files: Record<string, string | null> = {};
  if (code && isJsonObject(code.files)) for (const [k, v] of Object.entries(code.files)) files[k] = typeof v === "string" ? v : null;
  return {
    exportContentSha256: str(i.exportContentSha256),
    expectationSha256: str(i.expectationSha256),
    code: code ? { ...(typeof code.plan === "string" ? { plan: code.plan } : {}), files, ...(code.gitHead === null || typeof code.gitHead === "string" ? { gitHead: code.gitHead } : {}) } : null,
    waiversSha256: isJsonObject(i.waivers) ? str(i.waivers.sha256) : null,
  };
}

/** Why a report no longer describes the design, expectation, code or waivers on disk. */
export type StaleReason =
  | { kind: "no-export-sha" }
  | { kind: "no-export" }
  | { kind: "export-changed"; was: string; now: string }
  | { kind: "expectation-changed"; expectation: string }
  | { kind: "no-code" }
  | { kind: "code-changed"; files: string[] }
  | { kind: "waivers-changed" };

const listed = (files: readonly string[]): string => `${files.slice(0, 6).join(", ")}${files.length > 6 ? `, +${files.length - 6} more` : ""}`;
const missingAdvice = (files: readonly string[]): string => (files.some((f) => f.endsWith(" (missing)")) ? "; a missing file: restore it, or correct its path in the plan's files[]" : "");
export const WAIVERS_CHANGED = "waivers changed since the last compare — re-run --compare (with --plan <plan.json> when several plans describe the frame)";
/** The one wording of a stale reason for report `rel`. */
export function staleText(rel: string, r: StaleReason): string {
  switch (r.kind) {
    case "no-export-sha": return `${rel} does not record the content hash of the export it measured (inputs.exportContentSha256) — re-run ${scriptCmd("verify-screen")} --expect and --compare`;
    case "no-export": return `cannot find this plan's screen export to compare with ${rel}'s inputs.exportContentSha256 — give the plan its \`file\` header`;
    case "export-changed": return `the design changed since ${rel} was computed (export content sha256 ${r.was.slice(0, 12)}… → ${r.now.slice(0, 12)}…, timestamps ignored) — re-run --expect and --compare`;
    case "expectation-changed": return `${rel} was computed against a different ${r.expectation} than the one on disk (inputs.expectationSha256 no longer matches) — re-run --compare`;
    case "no-code": return `${rel} does not record which code it measured (inputs.code) — re-measure the screen from the project root, where design/plan/ lists this screen's files, then --compare`;
    case "code-changed": return `${rel} measured different code — changed since: ${listed(r.files)} — re-measure the screen, then --compare (comparing the old measurements again cannot verify it)${missingAdvice(r.files)}`;
    case "waivers-changed": return `${rel}: ${WAIVERS_CHANGED} (the plan's waivers[]/descopes[] are not the ones the report applied)`;
  }
}

/** What a report records about the design and the run it was computed against (verify-compare writes it into
 *  report.inputs beside the code `stamp` gives and plan-binding.ts's waivers hash): the expectation's sha256 and the export content hash it
 *  carries, the measured file's sha256 and the expectation it says it measured. Pure: the shas are the caller's. */
export function stampEvidence(o: { expectation: { exportContentSha256?: unknown }; expectationSha256?: string | undefined; measuredSha256?: string | undefined; measured: { expectationSha256?: unknown } }):
  { expectationSha256?: string; measuredSha256?: string; measuredAgainst?: string; exportContentSha256?: string } {
  const against = str(o.measured.expectationSha256), exportSha = str(o.expectation.exportContentSha256);
  return {
    ...(o.expectationSha256 ? { expectationSha256: o.expectationSha256 } : {}),
    ...(o.measuredSha256 ? { measuredSha256: o.measuredSha256 } : {}),
    ...(against !== null ? { measuredAgainst: against } : {}),
    // WHAT was measured, by content — the design, timestamps stripped
    ...(exportSha !== null ? { exportContentSha256: exportSha } : {}),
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
    case "code-elsewhere": return `the code was measured in another project folder (${r.project}, seen from the one this --compare runs in) — the same path there is another file: run --compare from that folder, or re-measure from this one`;
    case "code-differs": return `the code changed since it was measured: ${listed(r.files)} — re-measure (comparing the same measured file again cannot verify it)${missingAdvice(r.files)}`;
    case "code-moved": return `the code changed while the screen was being measured: ${listed(r.files)} — the page may show either version; re-measure once the edits are done`;
  }
}
/** The code a measurement recorded against the code of the plan --compare uses, as it is now. A file is
 *  different when its content is, when it is gone or new, and when the plan gained it since; one the plan dropped since is
 *  still code the page was measured with. A file `listed` in files[] that is not on disk is one too, whatever the measurement
 *  recorded: nobody can say what code that is. Content only: an edit taken back is no change. [] = the measured code is this
 *  code. */
function bindCode(measured: MeasuredCode, plan: { now: Record<string, string | null>; listed: ReadonlySet<string> }, hash: (files: string[]) => Record<string, string | null>): CodeReason[] {
  const out: CodeReason[] = [];
  const was = measured.files, dropped = Object.keys(was).filter((f) => !Object.hasOwn(plan.now, f));
  const now = { ...plan.now, ...hash(dropped) };
  const differ = Object.keys(now).filter((f) => !Object.hasOwn(was, f) || was[f] !== now[f] || (now[f] === null && plan.listed.has(f)))
    .map((f) => (now[f] === null ? `${f} (missing)` : !Object.hasOwn(was, f) ? `${f} (not recorded when measured)` : f));
  if (differ.length) out.push({ kind: "code-differs", files: differ });
  if (measured.changed?.length) out.push({ kind: "code-moved", files: measured.changed });
  return out;
}

/** A plan's files[] entries, as written. */
const listedFiles = (plan: Plan | null | undefined): Set<string> => new Set(Array.isArray(plan?.files) ? plan.files.map(String) : []);

/** Bytes the caller already read this run (verify-build's project graph), else undefined: read from disk. */
export type CachedBytes = (rel: string) => Uint8Array | undefined;

export interface ReportFreshness {
  /** what --compare records about the code of the plan it used — the hashes the MEASUREMENT recorded (a file the plan
   *  dropped since included), never the ones on disk now, and git HEAD — with why the two are not the same code (`reasons`,
   *  bindCode: checked with no plan, or no files[], too). No `code` without a plan's files[], or when the measurement recorded none.
   *  `otherPlans`: the plans of a flow's other frames, their files checked too. `expectation`: the
   *  measurement's (its path): code recorded under another project root than this one (measured-code.ts rootFrom) is not compared. A static-only file measured no page: it can never pass, and
   *  the code recorded is the code on disk. (The plan's waivers/descopes hash is owner-decisions.ts's, beside it.) */
  stamp(plan: { file: string; plan: Plan } | null, measured: { code?: MeasuredCode | undefined; staticOnly?: boolean; otherPlans?: Plan[]; expectation: string }): { code?: CodeInputs; reasons: CodeReason[] };
  /** why report `rel` (project-relative; its expectation is `<set>.expected.json` beside it) no longer holds for this plan
   *  and export, in order — [] = fresh */
  judge(rel: string, inputs: ReportInputs, now: { plan: Plan; exportDoc: unknown }): StaleReason[];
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

  /** the plans of the other frames of report `rel`'s expectation (the file beside it), as --compare checks them */
  function othersOf(rel: string): Plan[] {
    const r = readJson(path.resolve(root, siblingFile(rel, "report", "expected")), isVerifyExpectation);
    return "doc" in r ? otherFramePlans(root, r.doc) : [];
  }

  return {
    stamp(p, measured) {
      const own = p ? codeNow(p.plan) : {};
      const now = Object.assign({}, ...(measured.otherPlans ?? []).map(codeNow), own) as Record<string, string | null>;
      const code = (files: Record<string, string | null>): { code?: CodeInputs } => (p && listedFiles(p.plan).size ? { code: { plan: p.file, files, gitHead: git.head(root) } } : {});
      if (measured.staticOnly) return { ...code(own), reasons: [] };
      if (!measured.code) return { reasons: p && Object.keys(now).length ? [{ kind: "code-unrecorded", plan: p.file }] : [] };
      if (measured.code.root !== rootFrom(measured.expectation, root)) {
        const project = path.relative(canonical(root), path.resolve(canonical(path.dirname(measured.expectation)), measured.code.root));
        return { reasons: [{ kind: "code-elsewhere", project: project.split(path.sep).join("/") }] };
      }
      const was = measured.code.files;
      // the plan's files first, in its order; one never recorded gets no made-up hash
      const names = [...new Set([...Object.keys(own), ...Object.keys(now), ...Object.keys(was)])].filter((f) => Object.hasOwn(was, f));
      return { ...code(Object.fromEntries(names.map((f) => [f, was[f] ?? null]))), reasons: bindCode(measured.code, { now, listed: new Set([p?.plan, ...(measured.otherPlans ?? [])].flatMap((x) => [...listedFiles(x)])) }, (files) => fileHashes(files, root, o.cached)) };
    },
    judge(rel, inputs, now) {
      const out: StaleReason[] = [];
      const exp = expectationChanged(rel, inputs);
      if (!inputs.exportContentSha256) {
        if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
        out.push({ kind: "no-export-sha" });
        return out;
      }
      const nowSha = now.exportDoc ? exportContentSha256(now.exportDoc) : null;
      if (nowSha === null) return [{ kind: "no-export" }];
      if (inputs.exportContentSha256 !== nowSha) out.push({ kind: "export-changed", was: inputs.exportContentSha256, now: nowSha });
      if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
      // a plan that lists no files[] has no code to tie a report to, whatever was recorded
      const listed = listedFiles(now.plan);
      const measured = inputs.code && listed.size ? inputs.code.files : null;
      if (!measured) out.push({ kind: "no-code" });
      else {
        // the plan's files, those of the plans of a flow's other frames, and those the screen was measured with that the plan dropped since
        const others = othersOf(rel);
        for (const x of others) for (const f of listedFiles(x)) listed.add(f);
        const own = Object.assign({}, ...others.map(codeNow), codeNow(now.plan)) as Record<string, string | null>;
        const h = { ...own, ...fileHashes(Object.keys(measured).filter((f) => !Object.hasOwn(own, f)), root, o.cached) };
        // a mapped module an older report never hashed reads "(not recorded)" — measuring again records it
        const differ = Object.keys(h).filter((f) => measured[f] !== h[f] || (h[f] === null && listed.has(f)))
          .map((f) => (h[f] === null ? `${f} (missing)` : measured[f] === undefined ? `${f} (not recorded)` : f));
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

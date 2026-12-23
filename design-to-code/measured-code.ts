// measured-code.ts — which code a measurement read. The hashes are taken while the screen is measured, never at
// --compare: the shipped probe takes them before its browser starts and again once it has closed (measured.code), and
// verify-screen --status does the same for a measured file written by hand (at `measuring`, then at `measured` / `done`:
// the run status's `code`). --compare then checks them against the code on disk (report-freshness.ts bindCode).
//
// Which files: the ones a plan's verification depends on (content-hash.ts planCodeFiles), for every plan --compare could
// use — the plans of the expectation's frames, the plan the expectation recorded, and the one the caller names.
import fs from "node:fs";
import path from "node:path";
import { PLAN_DIR } from "../bridge/src/project-layout.ts";
import { fileHashes, planCodeFiles } from "./content-hash.ts";
import { isPlanFile, plansFound, readPlan } from "./node-artefacts.ts";
import { recordedPlanFile } from "./plan-binding.ts";
import { canonical } from "./run-cache.ts";
import { projectOfSet } from "./verify-sets.ts";
import type { MeasuredCode, Plan, VerifyExpectation } from "./types.ts";

/** Content hashes of files, by project-relative path (null: not on disk). */
export type CodeHashes = Record<string, string | null>;

/** A code state taken before a measurement: one MeasuredCode's folder (`root`, and `from` as it is recorded), plans and
 *  hashes, and when each file last changed — so one edited and put back while the page was measured is seen too (the page
 *  may have shown the edit). */
export interface CodeBefore { root: string; from: string; plans: Record<string, string[]>; others: string[]; files: CodeHashes; written: Record<string, number> }
/** The folder `root` as recorded beside `file` (a measurement's expectation, a report): relative to that file's folder, by
 *  real paths — so it holds when the whole project moves, and two projects are never taken for one. */
export const rootFrom = (file: string, root: string): string => path.relative(canonical(path.dirname(file)), canonical(root)).split(path.sep).join("/") || ".";
/** A plan file as MeasuredCode.plans keys it: relative to `root`, however it was spelt. */
export const planKey = (root: string, file: string): string => path.relative(path.resolve(root), path.resolve(root, file)).split(path.sep).join("/");
/** Each file's change time (ctime, ms: putting the old modification time back moves it too); one not on disk is left out.
 *  Only ever compared within one measurement: never freshness. */
function lastWrites(root: string, files: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) try { out[f] = fs.statSync(path.join(root, f)).ctimeMs; } catch { /* not on disk */ }
  return out;
}

type Frames = Partial<Pick<VerifyExpectation, "frame" | "frames" | "planInteractions" | "planPlaceholders">>;
interface PlanRef { file: string; plan: Plan }

/** The frames of `exp` other than its first (a flow measured as one page). */
export const otherFrames = (exp: Frames): string[] => [...new Set((exp.frames ?? []).flatMap((f) => (typeof f.nodeId === "string" && f.nodeId !== exp.frame?.nodeId ? [f.nodeId] : [])))];
/** The plans under `root` of the frames `ids`. */
export const plansOfFrames = (root: string, ids: readonly string[]): PlanRef[] => ids.flatMap((id) => plansFound(root, id).hits);

/** The code of `exp` as the project folder `root` has it: the files of every plan of its frames, of the plan it recorded and
 *  of `named` (a plan file the caller was given, absolute or relative to `root`; a file that is no plan is passed over);
 *  null when there is no plan — no list of files to hash. */
export function frameCode(root: string, exp: Frames, named?: string): Pick<CodeBefore, "plans" | "others" | "files"> | null {
  const own: PlanRef[] = [...plansFound(root, exp.frame?.nodeId).hits];
  for (const file of [recordedPlanFile(exp), named]) {
    if (file === undefined) continue;
    const p = readPlan(path.resolve(root, file));
    if (isPlanFile(p)) own.push({ file, plan: p.plan });
  }
  const more = plansOfFrames(root, otherFrames(exp));
  if (!own.length && !more.length) return null;
  const plans = Object.fromEntries(own.map((p) => [planKey(root, p.file), planCodeFiles(p.plan, root)]));
  const others = [...new Set(more.flatMap((p) => planCodeFiles(p.plan, root)))];
  return { plans, others, files: fileHashes([...new Set([...Object.values(plans).flat(), ...others])], root) };
}

/** frameCode for a measurement about to start, for each folder a --compare of it could run in: this command's own, the
 *  project the expectation belongs to, and the one whose design/plan holds the `named` plan (absolute). Which one it is is
 *  never guessed: --compare reads the entry of its own. Empty: no plan in any of them. */
export function codeBefore(expFile: string, exp: Frames, named?: string): CodeBefore[] {
  const cwd = process.cwd(), planDir = named === undefined ? "" : path.dirname(named);
  const roots = new Map([cwd, projectOfSet(expFile, cwd), ...(planDir.endsWith(path.sep + path.normalize(PLAN_DIR)) ? [path.resolve(planDir, "..", "..")] : [])].map((r) => [rootFrom(expFile, r), r]));
  return [...roots].flatMap(([from, root]) => { const c = frameCode(root, exp, named); return c ? [{ root, from, ...c, written: lastWrites(root, Object.keys(c.files)) }] : []; });
}

/** The record of a measurement: the files hashed before it, hashed again now, and the ones that changed (or were written)
 *  in between. The list is the one from before — a file the plan gained meanwhile was never seen before the measurement,
 *  so it stays unrecorded. */
export function measuredCode(before: readonly CodeBefore[]): MeasuredCode[] {
  return before.map((b) => {
    const names = Object.keys(b.files), files = fileHashes(names, b.root), written = lastWrites(b.root, names);
    const changed = names.filter((f) => b.files[f] !== files[f] || b.written[f] !== written[f]);
    return { root: b.from, plans: b.plans, others: b.others, files, ...(changed.length ? { changed } : {}) };
  });
}
/** Every file a measurement saw change, in any of its folders. */
export const changedWhileMeasured = (code: readonly MeasuredCode[]): string[] => [...new Set(code.flatMap((c) => c.changed ?? []))];

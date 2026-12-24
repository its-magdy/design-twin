// measured-code.ts — which code a measurement read. The hashes are taken while the screen is measured, never at
// --compare: the shipped probe takes them before its browser starts and again once it has closed (measured.code), and
// verify-screen --status does the same for a measured file written by hand (at `measuring`, then at `measured` / `done`:
// the run status's `code`). --compare then checks them against the code on disk (report-freshness.ts bindCode).
//
// Which files: the ones a plan's verification depends on (content-hash.ts planCodeFiles), for every plan --compare could
// use — the plans of the expectation's frames, the plan the expectation recorded, and the one the caller names.
import fs from "node:fs";
import path from "node:path";
import { fileHashes, planCodeFiles } from "./content-hash.ts";
import { isPlanFile, plansFound, readPlan } from "./node-artefacts.ts";
import { recordedPlanFile } from "./plan-binding.ts";
import { canonical } from "./run-cache.ts";
import { projectOfSet } from "./verify-sets.ts";
import type { MeasuredCode, Plan, VerifyExpectation } from "./types.ts";

/** Content hashes of files, by project-relative path (null: not on disk). */
export type CodeHashes = Record<string, string | null>;

/** A code state taken before a measurement: its project folder (`root`, and `from` as it is recorded), plans and
 *  hashes, and when each file last changed — so one edited and put back while the page was measured is seen too (the page
 *  may have shown the edit). */
export interface CodeBefore { root: string; from: string; plans: Record<string, string[]>; frames: Record<string, string[]>; files: CodeHashes; written: Record<string, number> }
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

/** The frames of a flow measured as one page, the first too; none for one screen. */
export function flowFrames(exp: Frames): string[] {
  const ids = [...new Set([exp.frame, ...(exp.frames ?? [])].flatMap((f) => (typeof f?.nodeId === "string" ? [f.nodeId] : [])))];
  return ids.length > 1 ? ids : [];
}
/** The plans under `root` of the frames `ids`. */
export const plansOfFrames = (root: string, ids: readonly string[]): PlanRef[] => ids.flatMap((id) => plansFound(root, id).hits);

/** The code of `exp` as the project folder `root` has it: the files of every plan of its frames, of the plan it recorded and
 *  of `named` (a plan file the caller was given, absolute or relative to `root`; a file that is no plan is passed over);
 *  null when there is no plan — no list of files to hash. */
export function frameCode(root: string, exp: Frames, named?: string): Pick<CodeBefore, "plans" | "frames" | "files"> | null {
  const own: PlanRef[] = [...plansFound(root, exp.frame?.nodeId).hits];
  for (const file of [recordedPlanFile(exp), named]) {
    if (file === undefined) continue;
    const p = readPlan(path.resolve(root, file));
    if (isPlanFile(p)) own.push({ file, plan: p.plan });
  }
  const flow = flowFrames(exp).map((id): [string, PlanRef[]] => [id, plansOfFrames(root, [id])]);
  if (!own.length && !flow.some(([, p]) => p.length)) return null;
  const plans = Object.fromEntries(own.map((p) => [planKey(root, p.file), planCodeFiles(p.plan, root)]));
  const frames = Object.fromEntries(flow.map(([id, p]) => [id, [...new Set(p.flatMap((x) => planCodeFiles(x.plan, root)))]]));
  return { plans, frames, files: fileHashes([...new Set([...Object.values(plans).flat(), ...Object.values(frames).flat()])], root) };
}

/** frameCode for a measurement about to start. Its project folder is the one this command runs in, as --compare's is: which
 *  folder's page is on the screen is not something the tool can see, so the two are run in the same one and --compare
 *  refuses any other. Only when this folder has no plan of the screen is it the project the expectation belongs to. `named`:
 *  absolute. null: no plan in either. */
export function codeBefore(expFile: string, exp: Frames, named?: string): CodeBefore | null {
  const cwd = process.cwd();
  for (const root of new Set([cwd, projectOfSet(expFile, cwd)])) {
    const c = frameCode(root, exp, named);
    if (c) return { root, from: rootFrom(expFile, root), ...c, written: lastWrites(root, Object.keys(c.files)) };
  }
  return null;
}

/** The record of a measurement: the files hashed before it, hashed again now, and the ones that changed (or were written)
 *  in between. The list is the one from before — a file the plan gained meanwhile was never seen before the measurement,
 *  so it stays unrecorded. */
export function measuredCode(before: CodeBefore): MeasuredCode {
  const names = Object.keys(before.files), files = fileHashes(names, before.root), written = lastWrites(before.root, names);
  const changed = names.filter((f) => before.files[f] !== files[f] || before.written[f] !== written[f]);
  return { root: before.from, plans: before.plans, frames: before.frames, files, ...(changed.length ? { changed } : {}) };
}

// measured-code.ts — which code a measurement read. The hashes are taken while the screen is measured, never at
// --compare: the shipped probe takes them before its browser starts and again once it has closed (measured.code), and
// verify-screen --status does the same for a measured file written by hand (at `measuring`, then at `measured` / `done`:
// the run status's `code`). --compare then checks them against the code on disk (report-freshness.ts bindCode).
//
// Which files: the ones a plan's verification depends on (content-hash.ts planCodeFiles), for every plan --compare could
// use — the plans of the expectation's frame, the plan the expectation recorded, and the one the caller names.
import path from "node:path";
import { fileHashes, planCodeFiles } from "./content-hash.ts";
import { isPlanFile, plansFound, readPlan } from "./node-artefacts.ts";
import { recordedPlanFile } from "./plan-binding.ts";
import type { MeasuredCode, VerifyExpectation } from "./types.ts";

/** Content hashes of files, by project-relative path (null: not on disk). */
export type CodeHashes = Record<string, string | null>;

/** The code files of the plans that describe `exp`'s frame, hashed under the project `root`; null when no plan does (there
 *  is no list of files to hash). `named`: a plan file the caller was given (absolute, or relative to `root`) — a file that
 *  is no plan is passed over. */
export function frameCode(root: string, exp: Partial<Pick<VerifyExpectation, "frame" | "planInteractions" | "planPlaceholders">>, named?: string): CodeHashes | null {
  const plans = plansFound(root, exp.frame?.nodeId).hits.map((h) => h.plan);
  for (const file of [recordedPlanFile(exp), named]) {
    if (file === undefined) continue;
    const p = readPlan(path.resolve(root, file));
    if (isPlanFile(p)) plans.push(p.plan);
  }
  return plans.length ? fileHashes([...new Set(plans.flatMap((p) => planCodeFiles(p, root)))], root) : null;
}

/** The record of a measurement: the files hashed before it, hashed again now, and the ones that changed in between. The
 *  list is the one from before — a file the plan gained meanwhile was never seen before the measurement, so it stays
 *  unrecorded. */
export function measuredCode(root: string, before: CodeHashes): MeasuredCode {
  const files = fileHashes(Object.keys(before), root);
  const changed = Object.keys(before).filter((f) => before[f] !== files[f]);
  return { files, ...(changed.length ? { changed } : {}) };
}

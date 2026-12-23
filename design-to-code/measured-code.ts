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

/** A code state taken before a measurement: the project root its paths are relative to, the hashes, and when each file last
 *  changed — so one edited and put back while the page was measured is seen too (the page may have shown the edit).
 *  `captures`: the sha256 of each measured file already there then (a run's `measuring`) — this measurement's is another. */
export interface CodeBefore { root: string; /** MeasuredCode.root */ from: string; files: CodeHashes; written: Record<string, number>; captures?: string[] }
/** The project `root` as a measurement of `expFile` records it: relative to that file's folder, by real paths — so it holds
 *  when the whole project moves, and two projects are never taken for one. */
export const rootFrom = (expFile: string, root: string): string => path.relative(canonical(path.dirname(expFile)), canonical(root)).split(path.sep).join("/") || ".";
/** Each file's change time (ctime, ms: putting the old modification time back moves it too); one not on disk is left out.
 *  Only ever compared within one measurement: never freshness. */
function lastWrites(root: string, files: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) try { out[f] = fs.statSync(path.join(root, f)).ctimeMs; } catch { /* not on disk */ }
  return out;
}

type Frames = Partial<Pick<VerifyExpectation, "frame" | "frames" | "planInteractions" | "planPlaceholders">>;

/** The plans of the frames of `exp` other than its first (a flow measured as one page), found by node id. */
export function otherFramePlans(root: string, exp: Frames): Plan[] {
  const ids = new Set((exp.frames ?? []).flatMap((f: { nodeId?: unknown } | null) => (typeof f?.nodeId === "string" && f.nodeId !== exp.frame?.nodeId ? [f.nodeId] : [])));
  return [...ids].flatMap((id) => plansFound(root, id).hits.map((h) => h.plan));
}

/** The code files of the plans that describe `exp`'s frames (every frame of a flow), hashed under the project `root`; null
 *  when no plan does (there is no list of files to hash). `named`: a plan file the caller was given (absolute, or relative
 *  to `root`) — a file that is no plan is passed over. */
export function frameCode(root: string, exp: Frames, named?: string): CodeHashes | null {
  const read = (file: string | undefined): Plan[] => { const p = file === undefined ? null : readPlan(path.resolve(root, file)); return p && isPlanFile(p) ? [p.plan] : []; };
  const hits = plansFound(root, exp.frame?.nodeId).hits.map((h) => h.plan), given = read(named);
  // several plans of the frame: --compare takes the one it is told, so the others' code is not this measurement's
  const plans = [...(hits.length > 1 && given.length ? [] : hits), ...read(recordedPlanFile(exp)), ...given, ...otherFramePlans(root, exp)];
  return plans.length ? fileHashes([...new Set(plans.flatMap((p) => planCodeFiles(p, root)))], root) : null;
}

/** frameCode for a measurement about to start, under the root --compare will use. That is --compare's cwd, the project root:
 *  this command's own cwd, unless no plan is found or none of its files exists there and the project `expFile` belongs to
 *  has them (a probe run from the web app's folder). A `named` plan (absolute) is its project's: the project whose
 *  design/plan holds it, else a root it sits in, whatever file of the same path another one holds. */
export function codeBefore(expFile: string, exp: Frames, named?: string): CodeBefore | null {
  const cwd = process.cwd();
  const planDir = named === undefined ? "" : path.dirname(named);
  const own = planDir.endsWith(path.sep + path.normalize(PLAN_DIR)) ? [path.resolve(planDir, "..", "..")] : [];
  const roots = [...new Set([...own, cwd, projectOfSet(expFile, cwd)])];
  const pick = (among: string[]): CodeBefore | null => {
    const found = among.flatMap((root) => { const files = frameCode(root, exp, named); return files ? [{ root, from: rootFrom(expFile, root), files, written: lastWrites(root, Object.keys(files)) }] : []; });
    return found.find((c) => Object.values(c.files).some((h) => h !== null)) ?? found[0] ?? null;
  };
  // (a plan on another Windows drive: its relative path is absolute)
  const inside = (rel: string): boolean => !rel.startsWith("..") && !path.isAbsolute(rel);
  const holding = named === undefined ? [] : roots.filter((root) => inside(path.relative(root, named)));
  return pick(holding) ?? pick(roots);
}

/** The record of a measurement: the files hashed before it, hashed again now, and the ones that changed (or were written) in between. The
 *  list is the one from before — a file the plan gained meanwhile was never seen before the measurement, so it stays
 *  unrecorded. */
export function measuredCode(before: CodeBefore): MeasuredCode {
  const names = Object.keys(before.files), files = fileHashes(names, before.root), written = lastWrites(before.root, names);
  const changed = names.filter((f) => before.files[f] !== files[f] || before.written[f] !== written[f]);
  return { root: before.from, files, ...(changed.length ? { changed } : {}) };
}

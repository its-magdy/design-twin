// Which jobs one run of .github/workflows/test.yml has: the workflow's `plan` job runs this file and the `test` job's
// matrix is what it prints. It imports nothing outside Node's own modules, so the plan job needs no `bun install`.
//
//   bun test/ci-plan.ts     reads CI_EVENT (github.event_name) and CI_LABELS (a JSON array of the pull request's labels),
//                           asks git which files the pull request changes, and appends `matrix=<json>` to $GITHUB_OUTPUT
//
// Every run has the quick suites on the primary machine (the pinned Ubuntu image, the Bun package.json pins) in SHARDS
// parts, with the repo checks on part 1. On top of that:
//
//   a push (main), or a run that is not a pull request     everything: the three probe e2e jobs, and the quick suites on
//                                                          Windows, on macOS and on the oldest Bun, SHARDS parts each
//   a pull request                                         the probe e2e jobs and Windows — not macOS, not the oldest Bun
//   …that has the FULL_LABEL label, or changes a FULL_PATHS file, or whose changed files could not be read    everything
//   …that changes nothing but documents (isDoc)            the quick suites on the primary machine alone
//
// Why a pull request leaves macOS and the oldest Bun to main: at most five macOS jobs run at once on any GitHub plan and
// twenty jobs in all on a free one, so with a few pull requests open their runs wait for each other, and a run's time is
// its job-minutes. In the runs looked at when this was written (December 2026) neither leg failed where the primary one
// passed. FULL_PATHS is where they could: the files that ask which OS they are on, the process and daemon code, the
// runner, and what pins Bun and the dependencies. A pull request that needs them anyway gets the label (then a new push
// or a re-run: a label alone starts no run).
import { execFileSync } from "node:child_process";
import fs from "node:fs";

export const SHARDS = 4;
export const FULL_LABEL = "ci:full";
/** The suites `run-suites --fast` leaves out, as the jobs that run them (each alone on a runner). */
export const E2E_JOBS: readonly { leg: string; suites: string }[] = [
  { leg: "drive-e2e", suites: "verify-probe-drive-e2e" },
  { leg: "drive-tail-e2e", suites: "verify-probe-drive-tail-e2e verify-probe-e2e" },
  { leg: "behaviour-e2e", suites: "verify-probe-behaviour-e2e" },
];
/** A change to one of these runs everything. An entry ending in `/` is a directory; any other is one file. */
export const FULL_PATHS: readonly string[] = [
  // the workflows, the runner and this plan
  ".github/", "test/ci-plan.ts", "test/run-suites.ts", "test/pool.ts", "test/children.ts", "test/assert.ts", "test/spawn-stress/",
  // what pins Bun and the dependencies
  "package.json", "bun.lock", "bunfig.toml", "bridge/package.json", "bridge/bunfig.toml", "figma-plugin/package.json", "figma-plugin/bunfig.toml",
  // processes, pipes and the daemon
  "design-to-code/proc.ts", "design-to-code/kill-tree.ts", "bridge/src/stdio.ts", "bridge/src/daemon.ts", "bridge/src/daemon-auth.ts",
  // the other files that ask which OS they are on (test/run-suites.test.ts holds this list to the sources)
  "bridge/src/file-lock.ts", "bridge/src/doctor.ts", "bridge/src/plugin-install.ts", "bridge/src/token-store.ts", "bridge/src/settings.ts", "bridge/src/server-core.ts",
  "bridge/src/atomic-write.ts", "bridge/src/mascot.ts", "bridge/src/bridge-holder.ts", "bridge/src/bridge-record.ts", "design-to-code/verify-migrate.ts", "design-to-code/tokens.ts",
  "design-to-code/verifier-guard.ts", "claude-plugin/build-scripts.ts",
];
const POSIX = (f: string): string => f.replaceAll("\\", "/");
export const isFullPath = (file: string): boolean => FULL_PATHS.some((p) => (p.endsWith("/") ? POSIX(file).startsWith(p) : POSIX(file) === p));
/** A document: a Markdown file that is not part of the product. The plugin's skills, agents and commands are Markdown the
 *  product ships and suites read, so a change to one is a change to the product. */
export const isDoc = (file: string): boolean => /\.md$/i.test(file) && !POSIX(file).startsWith("claude-plugin/");

export interface Job { leg: string; name: string; suites: string; os?: string; bun?: string; checks?: boolean }
export type Tier = "docs" | "pull-request" | "full";
export interface Plan { tier: Tier; why: string; include: Job[] }

const quick = (leg: string, extra: { os?: string; bun?: string }): Job[] =>
  Array.from({ length: SHARDS }, (_, i): Job => ({ leg, name: `${leg} ${i + 1}/${SHARDS}`, suites: `--fast --shard=${i + 1}/${SHARDS}`, ...extra, ...(leg === "fast" && i === 0 ? { checks: true } : {}) }));

/** The jobs of one run. `files` is what a pull request changes (paths from the repo root), or null when that could not be
 *  read — then, as for an empty list, everything runs. `oldestBun` is the oldest Bun package.json's engines allows. */
export function ciPlan(a: { event: string; labels: readonly string[]; files: readonly string[] | null; oldestBun: string }): Plan {
  const pr = a.event === "pull_request";
  const fullBy = !pr ? `a ${a.event || "run"} runs everything`
    : a.labels.includes(FULL_LABEL) ? `the pull request has the ${FULL_LABEL} label`
      : a.files === null || a.files.length === 0 ? "the changed files could not be read"
        : a.files.some(isFullPath) ? `it changes ${a.files.filter(isFullPath).slice(0, 3).join(", ")}` : "";
  const docs = fullBy === "" && (a.files ?? []).every(isDoc);
  const tier: Tier = fullBy !== "" ? "full" : docs ? "docs" : "pull-request";
  const include: Job[] = quick("fast", {});
  if (tier !== "docs") {
    include.push(...E2E_JOBS.map((j): Job => ({ leg: j.leg, name: j.leg, suites: j.suites })));
    include.push(...quick("fast-windows", { os: "windows-latest" }));
  }
  if (tier === "full") {
    include.push(...quick("fast-macos", { os: "macos-15" }));
    include.push(...quick(`fast-bun-${a.oldestBun}`, { bun: a.oldestBun }));
  }
  const why = tier === "full" ? fullBy : tier === "docs" ? "it changes documents only: the quick suites on the primary machine"
    : `a pull request: not macOS, not Bun ${a.oldestBun} (main runs them; the ${FULL_LABEL} label runs them here)`;
  return { tier, why, include };
}

/** The oldest Bun package.json allows: the version in `engines.bun` (">=1.4.2" → "1.4.2"). */
export const oldestBunOf = (pkg: string): string => /"bun":\s*">=\s*(\d+\.\d+\.\d+)"/.exec(pkg)?.[1] ?? "";

if (import.meta.main) {
  const event = process.env.CI_EVENT ?? "";
  let labels: string[] = [];
  try { const v: unknown = JSON.parse(process.env.CI_LABELS || "[]"); if (Array.isArray(v)) labels = v.filter((x): x is string => typeof x === "string"); } catch { /* no labels */ }
  // a pull request's checkout is its merge commit: the first parent is the base, so this is what the pull request changes
  let files: string[] | null = null;
  if (event === "pull_request") {
    try { files = execFileSync("git", ["diff", "--name-only", "-z", "HEAD^1", "HEAD"], { encoding: "utf8" }).split("\0").filter(Boolean); } catch { files = null; }
  }
  const oldestBun = oldestBunOf(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  if (!oldestBun) { console.error("ci-plan: package.json has no engines.bun of the form >=x.y.z"); process.exit(1); }
  const plan = ciPlan({ event, labels, files, oldestBun });
  console.log(`ci-plan: ${plan.tier} — ${plan.why}`);
  for (const j of plan.include) console.log(`  ${j.name}  (${j.suites})`);
  const out = process.env.GITHUB_OUTPUT;
  if (out) fs.appendFileSync(out, `matrix=${JSON.stringify({ include: plan.include })}\n`);
}

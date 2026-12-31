// The test runner behind `bun run test`.
//   bun test/run-suites.ts                run both lints, then every suite, in order
//   bun test/run-suites.ts bridge verify-probe-e2e    only the named suites (exact name, else substring), in order
//   bun test/run-suites.ts --list         print the order and exit (the coverage guard still runs); a lane other than `main` is in brackets
//   bun test/run-suites.ts --fast         everything except the four slow probe e2e suites (`bun run test:fast`, ~3 min vs ~20)
//   bun test/run-suites.ts --fast --list  what --fast would run
//   bun test/run-suites.ts --jobs=1       strictly one suite at a time; --jobs=2 one browser suite beside one other (see the lanes below)
//   bun test/run-suites.ts --fast --shard=2/4   the second of four parts of what --fast would run (CI's matrix legs)
// (Not a bare `bun test`: that is Bun's own jest-style runner, which would take every test/*.test.ts for a bun:test file —
// bunfig.toml's [test] root points it at test/spawn-stress/, the only bun:test files, instead.)
//
// --fast: the name filters (if any) pick the suites first, then FAST_SKIP is dropped from that pick. The dropped suites
// stay in the SUMMARY as `not run` (why `--fast`) and do NOT make the exit code 1 — `not run` otherwise means an
// interruption, which does — but the run ends with a loud line saying it was not the full suite (CI runs it as one
// leg of a matrix whose other legs name the skipped suites; under CI --fast is still allowed and still prints it).
// If --fast drops EVERY picked suite (e.g. only a slow one was named) nothing runs: that is exit 2, not a green 0.
// A FAST_SKIP name that is not in SUITES exits 1, so a rename cannot silently drop a suite from the skip list.
//
// It replaced a 40-link `a && b && c` chain: the first non-zero exit skipped every later suite, there was no
// summary and no timing, and a suite that exited 0 without printing its `N/N checks passed` line went unnoticed.
// Here every suite runs even after a failure, its output is forwarded, and the end prints one row per suite.
//
// Lanes: a suite is in one of three. `browser` (BROWSER_LANE) is the suites that only drive chromium against a server of
// their own on an ephemeral port, in temp directories; `alone` is the four probe e2e suites (FAST_SKIP: their Budget
// checks are load-sensitive); `main` is every other suite and both lints. At most ONE suite of a lane runs at a time, in
// list order, so the suites that bind fixed ports (all in `main`) still never overlap. With --jobs=2 (also DT_SUITE_JOBS=2)
// one browser suite runs beside one main suite; an `alone` suite waits for both lanes to be idle and nothing starts beside
// it. --jobs=1 is strictly one suite at a time. Never more than 2: two browser suites at once would put four chromiums on
// a 4-vCPU runner, and a spawn can fail with EAGAIN when too many children are alive.
// The default (defaultJobs) is 1 under CI and on a machine with fewer than 8 cores, else 2. Many `main` suites check a
// wall-clock time, and on a 4-vCPU CI runner a browser suite beside one stretched a 650 ms loop past its 3 s limit
// (token-seed); CI gets its speed from --shard instead, with one suite at a time on each runner.
// While two suites run, the one that started first is forwarded live; the other's output is held and printed as one
// block when the first ends (then it goes live itself), so two suites' lines never interleave.
//
// DT_SUITE_ARGS=<arguments> adds arguments from the environment (split on spaces); CI's workflow passes a job's that way.
//
// --shard=k/n runs the k-th of n parts of the picked suites (after the name filters and --fast). The parts are fixed by
// the suite list and WEIGHTS alone (each lane's suites dealt heaviest-first to the lightest part), so the n runs of
// --shard=1/n … n/n cover every picked suite exactly once on any machine. The summary lists only the part's suites.
//
// A suite is `bun <file>` and a lint `bun run --silent <script>`, both with the running bun (process.execPath). Each gets
// BUN_OPTIONS with --no-install and --no-env-file added to any the caller set: Bun would otherwise auto-install a package a
// test resolves from a dir with no node_modules (fetching from npm mid-test), and load a `.env` from a suite's cwd into
// process.env — the two flags every user-facing invocation carries (the plugin's hooks, .mcp.json, the bin shebang).
// BUN_OPTIONS is in the environment, so it also reaches every bun the suites start in turn.
//
// A suite FAILS when it exits non-zero or by signal, prints `p/t checks passed` with p < t, runs past the cap
// (DT_SUITE_TIMEOUT_MS, default 30 min — the slowest suites, the two drive e2e halves, take ~3–4 each), exits 0 WITHOUT a checks
// line (it ended before its summary) or with `0/0` (it asserted nothing), or its exit is lost (below). It is never re-run: the only retry is for a spawn that never ran
// (EAGAIN/ENOMEM), once, after DT_SPAWN_RETRY_MS (default 5 s). A suite that prints `SKIPPED (no playwright…)`
// and exits 0 is `skipped`: a warning locally, a FAILURE under CI (any CI value but "", "0" or "false"; the browser suites already exit
// non-zero in CI; this is belt and braces over their own rule).
//
// The verdict is the suite's exit, taken the first way it arrives: the exit event; an exit Bun already recorded inside
// spawn(), before any listener existed (oven-sh/bun #45483, seen on macOS); or, when the runtime never reports it at all
// (#45365, a child never reaped), a liveness poll (every 250 ms) that finds the pid gone or a zombie with no exit event
// for 2 s — that suite FAILS as `exit lost` there and then instead of sitting out the 30 min cap.
//
// The runner's own lines go through the stdout stream's queue (installQueuedConsole: Bun's console.* writes the fd
// directly and drops what meets a full pipe, and can overtake the suites' output forwarded through the stream) and it
// ends with process.exitCode, never process.exit(): exit() drops what is still queued (the SUMMARY) under a slow reader.
//
// SIGINT / SIGTERM / SIGHUP to the runner stop the running suite's process group (TERM, then KILL after the grace)
// and mark the rest `not run`; the summary still prints and the exit is 130.
//
// Every test/*.test.ts (+ harness.ts) on disk must be in SUITES and every SUITES file must exist, else the runner
// exits 1 naming it — a new suite cannot be forgotten.
//
// Test seams (test/run-suites.test.ts): DT_RUN_SUITES_LIST=<json file> replaces SUITES with an array of
// `{ name, file, kind? }` (kind "suite" — the default — or "lint"; file absolute; coverage guard off); DT_RUN_SUITES_DIR=<dir>
// is the directory the guard scans and the suites are resolved in (default: this directory); DT_KILL_GRACE_MS (default
// 10 s) is the wait between SIGTERM and SIGKILL for a timed-out or interrupted suite; DT_DRAIN_MS (default 2 s) is how
// long the runner still reads a suite's pipes after it EXITED (a grandchild that inherited them can hold them open for good);
// DT_RUNNER_DROP_EXIT=1 makes the runner ignore every exit/close event (Bun #45365's shape), so only the liveness poll can end a suite.
// `command()` and `bunOptions()` are exported for the self-test (the runner itself only runs when executed directly).
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isCI } from "./pool.ts";
import { goneOrZombie, installQueuedConsole } from "../design-to-code/proc.ts";
import { setTimeout as sleep } from "node:timers/promises";

type Kind = "lint" | "suite";
export type Lane = "main" | "browser" | "alone";
interface Suite { name: string; kind: Kind; file: string; lane: Lane }
type Status = "pass" | "FAIL" | "skipped" | "not run";
interface Result { name: string; kind: Kind; file: string; status: Status; pass: number | null; total: number | null; ms: number; why: string; skipReason: string; fast?: boolean }
interface Outcome { code: number | null; signal: NodeJS.Signals | null; spawnError: NodeJS.ErrnoException | null; timedOut: boolean; lostExit: string | null; pass: number | null; total: number | null; skipped: string | null; ms: number }

const HERE = process.env.DT_RUN_SUITES_DIR ? path.resolve(process.env.DT_RUN_SUITES_DIR) : import.meta.dirname;
const ROOT = path.resolve(import.meta.dirname, "..");
const num = (v: string | undefined, d: number): number => { const n = Number(v); return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : d; };
const TIMEOUT_MS = num(process.env.DT_SUITE_TIMEOUT_MS, 30 * 60_000);
const RETRY_MS = num(process.env.DT_SPAWN_RETRY_MS, 5_000);
const KILL_GRACE_MS = num(process.env.DT_KILL_GRACE_MS, 10_000);
const DRAIN_MS = num(process.env.DT_DRAIN_MS, 2_000);
const JOBS_MAX = 2; // see the header: one `browser` suite beside one `main` suite, never more
/** How many suites run at once when neither --jobs nor DT_SUITE_JOBS says: 1 under CI or with fewer than 8 cores, else 2. */
export const defaultJobs = (env: NodeJS.ProcessEnv = process.env, cores: number = os.availableParallelism()): number => (isCI(env) || cores < 8 ? 1 : JOBS_MAX);
const POLL_MS = 250, LOST_AFTER = 8; // the liveness poll: 8 strikes × 250 ms with the pid gone and no exit event
const DROP_EXIT = process.env.DT_RUNNER_DROP_EXIT === "1"; // test seam: never listen for exit/close (as if the runtime lost them)
const CI = isCI(process.env); // the same rule as the probe pool (test/pool.ts)
// BUN_OPTIONS for every suite and lint (see the header): the caller's own options first, each of ours added once.
const BUN_FLAGS: readonly string[] = ["--no-install", "--no-env-file"];
export const bunOptions = (have: string | undefined): string => {
  const own = (have ?? "").split(/\s+/).filter(Boolean);
  return [...own, ...BUN_FLAGS.filter((f) => !own.includes(f))].join(" ");
};
const SUITE_ENV: NodeJS.ProcessEnv = { ...process.env, BUN_OPTIONS: bunOptions(process.env.BUN_OPTIONS) };
delete SUITE_ENV.DT_SUITE_ARGS; // this run's own arguments (see main): not a suite's, and not a runner's that a suite starts

// The exact order the old `npm test` chain ran in (the lints first, then the plugin extractor, the bridge, the rest).
const SUITE_FILES: readonly string[] = [
  // the real-name guard, right after the lints (fast, repo-wide)
  "real-names.test.ts",
  "harness.ts", "bridge.test.ts", "pending-requests.test.ts", "served-session.test.ts", "await-client.test.ts", "bridge-route.test.ts", "read-run.test.ts", "link-route.test.ts", "init-guesses.test.ts", "bridge-holder.test.ts", "bridge-sessions.test.ts", "bridge-files.test.ts", "presence.test.ts", "doctor-run.test.ts", "settings.test.ts", "daemon-framing.test.ts", "cli-help.test.ts", "mascot.test.ts", "figma-pull-args.test.ts", "read-plan.test.ts", "ports.test.ts", "cli-pull.test.ts", "read-plan-e2e.test.ts", "asset-compare.test.ts", "asset-index.test.ts", "asset-key-cache.test.ts", "write-out-bookkeeping.test.ts", "pull-index.test.ts", "quick-keys.test.ts", "design-to-code.test.ts", "tokens-cli.test.ts", "tokens-modes.test.ts", "tokens-native-styles.test.ts", "tokens-web-styles.test.ts", "g14-step0.test.ts", "cli-exit.test.ts", "atomic-write.test.ts", "file-lock.test.ts", "plugin-install.test.ts", "install-layout.test.ts", "version-sync.test.ts", "pack-lock.test.ts",
  "audit.test.ts", "build-screen-docs.test.ts", "verify-build.test.ts", "verifier-guard.test.ts", "plugin-hooks.test.ts", "plan-record.test.ts", "verify-screen.test.ts", "unreadable.test.ts", "verify-migrate.test.ts", "verify-accuracy.test.ts", "verify-values.test.ts",
  "verify-waivers.test.ts", "owner-decisions.test.ts", "verify-node-rules.test.ts", "verify-asset-identity.test.ts", "verify-run.test.ts", "verify-behaviour.test.ts",
  "verify-integrity.test.ts", "verify-probe.test.ts", "screen-gate.test.ts", "pw-errors.test.ts", "probe-session.test.ts", "verify-probe-e2e.test.ts", "verify-drive.test.ts",
  "verify-probe-drive-e2e.test.ts", "verify-probe-drive-tail-e2e.test.ts", "verify-own-pixels.test.ts", "verify-probe-behaviour-e2e.test.ts", "verify-probe-modal-keyboard.test.ts",
  "visual-diff.test.ts", "verify-visual.test.ts", "verify-probe-visual-e2e.test.ts", "verify-probe-emulate-e2e.test.ts", "verify-missed-e2e.test.ts", "verify-correct-e2e.test.ts", "verify-faded-e2e.test.ts", "verify-preformatted-e2e.test.ts", "verify-text-parts-e2e.test.ts", "cross-check.test.ts", "visible-tree.test.ts",
  "design-diff.test.ts", "resync.test.ts", "variant-diff.test.ts", "flow-map.test.ts", "identity.test.ts", "plan-skeleton.test.ts", "code-usage.test.ts", "code-joins.test.ts", "resolve-screen.test.ts", "export-reader.test.ts", "export-verdict.test.ts", "screen-inputs.test.ts", "node-artefacts.test.ts", "audit-gate.test.ts", "report-freshness.test.ts", "measured-code.test.ts", "plan-binding.test.ts", "session-claim.test.ts", "verification-evidence.test.ts", "plan-status.test.ts", "verify-sets.test.ts", "compare-run.test.ts", "token-naming.test.ts", "token-scripts.test.ts", "token-renames.test.ts", "variable-class.test.ts", "variable-resolve.test.ts", "drift-lint-run.test.ts", "code-scanner.test.ts", "built-names.test.ts", "screen-key.test.ts", "ui.test.ts", "plugin-relay.test.ts", "renamed-file.test.ts", "plugin-es2019.test.ts",
  "bridge-auth.test.ts", "bridge-log.test.ts", "daemon-auth.test.ts", "daemon-sock.test.ts", "daemon-busy.test.ts", "mcp-share.test.ts", "mcp-smoke.test.ts", "mcp-tools.test.ts", "client-presence.test.ts", "mcp-lifecycle.test.ts", "mcp-delivery.test.ts", "mcp-replies.test.ts", "json-size.test.ts", "outline.test.ts", "change-feed.test.ts",
  // the write plane's cost meter (boots the MCP server; no live Figma)
  "write-cost.test.ts",
  // a tree spec from disk and a keyed re-send's plan (pure)
  "write-keyed.test.ts",
  // code tokens read back into the create tables (pure), and seedTokens through the MCP server (no live Figma)
  "token-seed.test.ts", "css-seed.test.ts", "write-seed.test.ts",
  // images in a write: the reader, the loader, the plugin on a fake file, figma_write end to end (no live Figma)
  "write-images.test.ts",
  // gradient fills in a write (#298): the geometry, the checks, the plugin on a fake file (no live Figma)
  "write-gradients.test.ts",
  // SVG drawings from disk in a write (#177): the loader, figma_write end to end (no live Figma)
  "write-svg.test.ts",
  // a rendered page captured to a tree spec (the converter, pure; the built script in chromium; the spec landed by treeFile)
  "capture-page.test.ts",
  // what the capture keeps and where it puts it (#287): small pages in chromium
  "capture-content.test.ts",
  // its shadows and gradients (#298): the conversion of the CSS (pure), the converter, and each gradient against the browser's pixels
  "css-paint.test.ts",
  "capture-paint.test.ts",
  "capture-controls.test.ts",
  // text and blocks beside floats (#530, #531): each layout drawn back from its spec and compared with the page, in chromium
  "capture-floats.test.ts",
  // the text of an ordinary page (#538, #511, #541), the same way, letter by letter
  "capture-text.test.ts",
  "capture-text-corpus.test.ts",
  // verify after write, against code (#179): the page map, pairing an export with it (pure), capture-page --verify in chromium
  "capture-verify.test.ts",
  // …a page with form controls (#522)
  "capture-verify-controls.test.ts",
  // …the ordinary pages a user checks, right and wrong (#515, #520, #529, #324, #539)
  "capture-verify-pages.test.ts",
  // a captured page bound to the file: the binder and the map's write direction (pure), the plugin on a fake file
  "write-bind.test.ts",
  // PROTOTYPE (#174): when a write waits for the designer (pure)
  "review-policy.test.ts",
  // a bulk patch by rule (#171): the rule's check, words and token, its wire row, preview and card line (pure)
  "write-rules.test.ts",
  // where a new screen lands (#184): a page or section to use or make — the check, the dry run's words, the card (pure)
  "write-places.test.ts",
  // prototype interactions and flows (#183): the reactions' check, the flow ops, the dry run's and the card's words (pure)
  "write-reactions.test.ts",
  // a candidate occurrence swapped for an instance of its component (#239): the op's check, batch rule, words, card (pure)
  "write-swap.test.ts",
  // this runner's own self-test (fast, so early)
  "run-suites.test.ts",
];
// The slow browser suites `--fast` leaves out (~17 of the ~19 min); everything else is quick.
const FAST_SKIP: readonly string[] = ["verify-probe-e2e", "verify-probe-drive-e2e", "verify-probe-drive-tail-e2e", "verify-probe-behaviour-e2e"];
// The `browser` lane (see the header). A suite belongs here only if everything it touches is its own: chromium, a server
// on port 0, temp directories — never a fixed port, the bridge or daemon, HOME, or a file in this checkout.
const BROWSER_LANE: readonly string[] = ["verify-probe", "verify-own-pixels", "verify-probe-visual-e2e", "verify-missed-e2e", "verify-correct-e2e", "verify-faded-e2e", "verify-preformatted-e2e", "verify-text-parts-e2e",
  "capture-content", "capture-controls", "capture-floats", "capture-text", "capture-text-corpus", "capture-verify", "capture-verify-controls", "capture-verify-pages"];
// Seconds a suite takes on CI's Linux runner, for --shard's split only (rounded; anything not listed counts as 2). A stale
// figure makes the parts uneven, nothing else: the split still covers every suite exactly once.
const WEIGHTS: Readonly<Record<string, number>> = {
  "capture-verify-pages": 130, "capture-content": 78, "harness": 72, "verify-correct-e2e": 70, "capture-verify-controls": 57, "cli-pull": 52, "capture-verify": 50, "verify-text-parts-e2e": 45,
  "verify-missed-e2e": 40, "verify-faded-e2e": 40, "daemon-busy": 35, "bridge": 34, "capture-page": 30, "capture-text": 28, "bridge-sessions": 27, "capture-floats": 26, "capture-text-corpus": 26, "verify-probe": 26,
  "verify-own-pixels": 24, "verify-probe-visual-e2e": 23, "mcp-share": 23, "bridge-files": 23, "mcp-smoke": 20, "run-suites": 18, "verify-run": 18, "await-client": 18, "outline": 16, "mcp-lifecycle": 16,
  "capture-controls": 15, "bridge-route": 13, "mcp-replies": 13, "file-lock": 11, "design-to-code": 9, "verify-build": 8, "verify-preformatted-e2e": 4, "real-names": 6, "lint:types": 6, "probe-session": 5,
  "write-cost": 5, "cli-exit": 5, "write-images": 4, "write-seed": 4, "write-svg": 4,
  "verify-probe-behaviour-e2e": 330, "verify-probe-drive-e2e": 270, "verify-probe-drive-tail-e2e": 200, "verify-probe-e2e": 90,
};
const DEFAULT_WEIGHT = 2;
const USAGE = "usage: bun test/run-suites.ts [--list] [--fast] [--jobs=1|2] [--shard=k/n] [suite-name…]";
const baseName = (f: string): string => f.replace(/\.test\.ts$/, "").replace(/\.ts$/, "");
const laneOf = (name: string): Lane => FAST_SKIP.includes(name) ? "alone" : BROWSER_LANE.includes(name) ? "browser" : "main";
const SUITES: readonly Suite[] = [
  { name: "lint:any", kind: "lint", file: "lint:any", lane: "main" },
  { name: "lint:types", kind: "lint", file: "lint:types", lane: "main" },
  ...SUITE_FILES.map((f): Suite => ({ name: baseName(f), kind: "suite", file: f, lane: laneOf(baseName(f)) })),
];

/** --shard's split: which of `n` parts (1…n) each suite is in. Each lane's suites are dealt heaviest first (WEIGHTS; ties
 *  in list order) to the part whose share of that lane is lightest so far (ties: the lowest part) — a part's run time is
 *  its longest lane, so the lanes are balanced one by one. It depends on the names and their order alone. */
export function shardParts(suites: readonly { name: string; lane: Lane }[], n: number, weights: Readonly<Record<string, number>> = WEIGHTS): Map<string, number> {
  const out = new Map<string, number>();
  for (const lane of ["alone", "browser", "main"] as const) {
    const load = Array.from({ length: n }, () => 0);
    const of = suites.map((s, i) => ({ s, i, w: weights[s.name] ?? DEFAULT_WEIGHT })).filter((e) => e.s.lane === lane).sort((a, b) => b.w - a.w || a.i - b.i);
    for (const e of of) {
      let k = 0;
      for (let j = 1; j < n; j++) if ((load[j] ?? 0) < (load[k] ?? 0)) k = j;
      load[k] = (load[k] ?? 0) + e.w;
      out.set(e.s.name, k + 1);
    }
  }
  return out;
}

// ---- the suite list (real, or a test's)
function loadSuites(): { suites: readonly Suite[]; custom: boolean } {
  const listFile = process.env.DT_RUN_SUITES_LIST;
  if (!listFile) return { suites: SUITES.map((s) => (s.kind === "suite" ? { ...s, file: path.join(HERE, s.file) } : s)), custom: false };
  const raw = JSON.parse(fs.readFileSync(listFile, "utf8")) as { name: string; file: string; kind?: Kind; lane?: Lane }[];
  return { suites: raw.map((e): Suite => ({ name: e.name, kind: e.kind ?? "suite", file: e.file, lane: e.lane ?? "main" })), custom: true };
}

// Every test/*.test.ts + harness.ts must be listed; every listed suite file must exist. Returns the problems.
function coverageProblems(suites: readonly Suite[]): string[] {
  const onDisk = fs.readdirSync(HERE).filter((f) => f.endsWith(".test.ts") || f === "harness.ts");
  const listed = new Set(suites.filter((s) => s.kind === "suite").map((s) => path.basename(s.file)));
  const out: string[] = [];
  for (const f of onDisk) if (!listed.has(f)) out.push(`test/${f} exists but is not in SUITES (test/run-suites.ts) — add it`);
  for (const s of suites) if (s.kind === "suite" && !fs.existsSync(s.file)) out.push(`SUITES lists ${path.basename(s.file)} but ${s.file} does not exist`);
  return out;
}

// ---- running one suite
const fmt = (ms: number): string => {
  if (ms < 60_000) return (ms / 1000).toFixed(1) + "s";
  const s = Math.round(ms / 1000);
  return s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m${String(s % 60).padStart(2, "0")}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
};

// `detached` puts the suite in its own process group (one kill reaches its children). Not on Windows: there it
// opens a console window per suite, and the group kill does not exist anyway.
// Both kinds run the running bun (process.execPath: a real executable on every OS, so Windows needs no cmd.exe shim, as
// npm.cmd did). A lint is `bun run --silent <script>`: the package.json script is the single source of its command line
// (`bun run` rejects npm's `-s`; an npm_execpath is not consulted — whatever started the runner, the lints run under bun).
export function command(s: Pick<Suite, "kind" | "file">, platform: NodeJS.Platform = process.platform): { cmd: string; args: string[]; detached: boolean } {
  const detached = platform !== "win32";
  if (s.kind === "suite") return { cmd: process.execPath, args: [s.file], detached };
  return { cmd: process.execPath, args: ["run", "--silent", s.file], detached };
}

const running = new Set<ChildProcess>();

// One suite's output. Live, it goes straight to this process's stdout / stderr; held, it is kept in arrival order until
// goLive() (the suite became the foreground one) or print() (it ended while another suite was the foreground one).
class Out {
  private live = false;
  private held: { err: boolean; d: Buffer | string }[] = [];
  write(err: boolean, d: Buffer | string): void { if (this.live) (err ? process.stderr : process.stdout).write(d); else this.held.push({ err, d }); }
  line(text: string): void { this.write(false, text + "\n"); }
  print(): void { for (const h of this.held) (h.err ? process.stderr : process.stdout).write(h.d); this.held = []; }
  goLive(): void { this.print(); this.live = true; }
}
// a group sent TERM gets KILL when its leader is done: a member that ignores TERM (or is slow) must not outlive the run
const termed = new WeakSet<ChildProcess>();
const killGroup = (c: ChildProcess, sig: NodeJS.Signals): void => {
  if (sig === "SIGTERM") termed.add(c);
  try { if (c.pid !== undefined) process.kill(-c.pid, sig); else c.kill(sig); } catch { try { c.kill(sig); } catch { /* already gone */ } }
};

function runOnce(s: Suite, to: Out): Promise<Outcome> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const out: Outcome = { code: null, signal: null, spawnError: null, timedOut: false, lostExit: null, pass: null, total: null, skipped: null, ms: 0 };
    const { cmd, args, detached } = command(s);
    let child: ChildProcess;
    try { child = spawn(cmd, args, { cwd: ROOT, env: SUITE_ENV, stdio: ["ignore", "pipe", "pipe"], detached }); }
    catch (e) { out.spawnError = e as NodeJS.ErrnoException; out.ms = Date.now() - t0; resolve(out); return; }
    running.add(child);
    let done = false, exited = false, outEnded = false, errEnded = false;
    let graceTimer: NodeJS.Timeout | undefined, drainTimer: NodeJS.Timeout | undefined, live: NodeJS.Timeout | undefined;
    const finish = (): void => {
      if (done) return;
      done = true; if (termed.has(child)) killGroup(child, "SIGKILL"); clearTimeout(timer); clearTimeout(graceTimer); clearTimeout(drainTimer); clearInterval(live); running.delete(child); out.ms = Date.now() - t0; resolve(out);
    };
    // line-wise scan of both streams (the checks line / SKIPPED line can arrive split across chunks)
    const scan = (line: string): void => {
      const m = /^(\d+)\/(\d+) checks passed$/.exec(line.trim());
      if (m) { out.pass = Number(m[1]); out.total = Number(m[2]); }
      const k = /SKIPPED \(no playwright[^\n]*/.exec(line);
      if (k) out.skipped = k[0];
    };
    // The verdict is the suite's own exit. Its pipes normally end at once after it, but a grandchild that inherited them
    // (a daemon a suite started) can hold them open for good: read on for DRAIN_MS, then drop them.
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (exited) return;
      exited = true; out.code = code; out.signal = signal;
      if (outEnded && errEnded) { finish(); return; }
      drainTimer = setTimeout(() => { child.stdout?.destroy(); child.stderr?.destroy(); finish(); }, DRAIN_MS);
      drainTimer.unref();
    };
    const pipe = (stream: NodeJS.ReadableStream | null, err: boolean, ended: () => void): void => {
      let buf = "";
      stream?.on("data", (d: Buffer) => {
        to.write(err, d);
        buf += d.toString("utf8");
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines) scan(l);
        if (buf.length > 64 * 1024) buf = buf.slice(-4096); // a runaway unterminated line
      });
      stream?.on("end", () => { if (buf) scan(buf); buf = ""; ended(); if (exited && outEnded && errEnded) finish(); });
    };
    pipe(child.stdout, false, () => { outEnded = true; });
    pipe(child.stderr, true, () => { errEnded = true; });
    const timer = setTimeout(() => {
      out.timedOut = true;
      killGroup(child, "SIGTERM");
      graceTimer = setTimeout(() => { killGroup(child, "SIGKILL"); graceTimer = setTimeout(finish, 5_000); graceTimer.unref(); }, KILL_GRACE_MS);
      graceTimer.unref();
    }, TIMEOUT_MS);
    child.on("error", (e: NodeJS.ErrnoException) => { out.spawnError = e; finish(); });
    if (!DROP_EXIT) {
      child.on("exit", onExit);
      child.on("close", (code: number | null, signal: NodeJS.Signals | null) => { onExit(code, signal); finish(); });
      // #45483: the exit may already have been emitted inside spawn(), before these listeners — the child still recorded it
      if (child.exitCode !== null || child.signalCode !== null) onExit(child.exitCode, child.signalCode);
    }
    // #45365 / any lost event: a pid that is gone (or a zombie) with no exit event ends the suite here, flagged, not at the cap
    let strikes = 0;
    live = setInterval(() => {
      if (done || exited || child.pid === undefined) return;
      if (!goneOrZombie(child.pid, outEnded && errEnded)) { strikes = 0; return; }
      if (++strikes < LOST_AFTER) return;
      out.lostExit = `pid ${child.pid} ended but no exit event arrived in ${fmt(strikes * POLL_MS)} (the runtime lost it)`;
      if (outEnded && errEnded) { finish(); return; }
      exited = true;
      drainTimer = setTimeout(() => { child.stdout?.destroy(); child.stderr?.destroy(); finish(); }, DRAIN_MS);
      drainTimer.unref();
    }, POLL_MS);
    live.unref();
  });
}

// Set by the signal handler in main(); module scope so a signal during the EAGAIN retry sleep cancels the retry.
let interrupted = false;

async function runSuite(s: Suite, to: Out): Promise<Result> {
  to.line(`\n=== ${s.name} ${"=".repeat(Math.max(3, 70 - s.name.length))}`);
  let o = await runOnce(s, to);
  // The only retry: the child never ran (the OS refused the spawn). A suite that ran and failed is NEVER re-run.
  if (o.spawnError && (o.spawnError.code === "EAGAIN" || o.spawnError.code === "ENOMEM") && !interrupted) {
    to.line(`[runner] ${s.name}: spawn failed (${o.spawnError.code}) — retrying once in ${fmt(RETRY_MS)}`);
    await sleep(RETRY_MS);
    if (!interrupted) o = await runOnce(s, to);
  }
  const base = { name: s.name, kind: s.kind, file: s.file, pass: o.pass, total: o.total, ms: o.ms, skipReason: o.skipped ?? "" };
  let status: Status = "pass";
  let why = "";
  if (o.spawnError) { status = "FAIL"; why = `could not spawn (${o.spawnError.code ?? o.spawnError.message})`; }
  else if (o.timedOut) { status = "FAIL"; why = `timed out after ${fmt(TIMEOUT_MS)}`; }
  else if (o.lostExit !== null) { status = "FAIL"; why = `exit lost: ${o.lostExit}`; }
  else if (o.signal) { status = "FAIL"; why = `killed by ${o.signal}`; }
  else if (o.code !== 0) { status = "FAIL"; why = `exit ${o.code}`; }
  else if (o.pass !== null && o.total !== null && o.pass < o.total) { status = "FAIL"; why = `${o.pass}/${o.total} checks passed`; }
  else if (s.kind === "suite" && o.skipped !== null) {
    if (CI) { status = "FAIL"; why = "SKIPPED under CI (CI runs these)"; } else status = "skipped";
  }
  else if (s.kind === "suite" && o.total === null) { status = "FAIL"; why = "exit 0 but it ended without its `N/N checks passed` line"; }
  else if (s.kind === "suite" && o.total === 0) { status = "FAIL"; why = "0/0 checks: it asserted nothing"; }
  const r: Result = { ...base, status, why };
  to.line(`[runner] ${s.name}: ${status}${why ? " — " + why : ""}${o.total !== null ? ` (${o.pass}/${o.total} checks)` : ""} in ${fmt(o.ms)}`);
  return r;
}

// ---- the summary
const rerun = (r: Result): string => r.kind === "lint" ? `bun run ${r.file}` : `bun ${r.file.startsWith(ROOT) ? path.relative(ROOT, r.file) : r.file}`;
function summary(results: readonly Result[], t0: number, fast: boolean, shard: string): number {
  const w = Math.max(...results.map((r) => r.name.length));
  console.log("\n" + "=".repeat(78) + "\nSUMMARY\n" + "=".repeat(78));
  for (const r of results) {
    const pt = r.total !== null ? `${r.pass}/${r.total}` : "-";
    console.log(`${r.name.padEnd(w)}  ${r.status.padEnd(7)}  ${pt.padStart(9)}  ${r.status === "not run" ? "" : fmt(r.ms).padStart(8)}${r.why ? "  " + r.why : ""}`);
  }
  const failed = results.filter((r) => r.status === "FAIL");
  const skipped = results.filter((r) => r.status === "skipped");
  const passed = results.filter((r) => r.status === "pass");
  const notRun = results.filter((r) => r.status === "not run");
  const fastSkipped = notRun.filter((r) => r.fast);
  const interruptedNotRun = notRun.filter((r) => !r.fast);
  console.log(`\n${results.length} suites: ${passed.length} passed, ${failed.length} FAILED, ${skipped.length} skipped${notRun.length ? `, ${notRun.length} not run` : ""} — total ${fmt(Date.now() - t0)}`);
  if (failed.length) {
    console.log(`FAILED: ${failed.map((r) => r.name).join(", ")}`);
    for (const r of failed) console.log(`  rerun: ${rerun(r)}`);
  }
  if (skipped.length) {
    console.log(`SKIPPED (no playwright): ${skipped.map((r) => r.name).join(", ")}`);
    console.log("  warning: CI runs these — install a browser to run them here: bunx --bun playwright install chromium");
  }
  if (shard) console.log(`\n${shard}`);
  if (fast) console.log(`\n--fast: skipped ${fastSkipped.length} of the probe e2e suites (${fastSkipped.map((r) => r.name).join(", ") || "none picked"}) — this is NOT the full suite: run \`bun run test\` before committing; CI's other matrix legs run them`);
  return failed.length || interruptedNotRun.length ? 1 : 0;
}

// ---- main
async function main(): Promise<number> {
  // DT_SUITE_ARGS: more arguments, split on spaces — how CI's workflow passes a job's (`--fast --shard=2/4`, or suite names)
  const argv = [...process.argv.slice(2), ...(process.env.DT_SUITE_ARGS ?? "").split(/\s+/).filter(Boolean)];
  const list = argv.includes("--list");
  const filters = argv.filter((a) => !a.startsWith("-"));
  const fast = argv.includes("--fast");
  const valued = (name: string): string | undefined => argv.findLast((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const bad = argv.filter((a) => a.startsWith("-") && a !== "--list" && a !== "--fast" && !a.startsWith("--jobs=") && !a.startsWith("--shard="));
  if (bad.length) { console.error(`run-suites: unknown option ${bad.join(" ")}\n${USAGE}`); return 2; }
  const jobsEnv = process.env.DT_SUITE_JOBS;
  const jobsRaw = valued("jobs") ?? (jobsEnv === undefined || jobsEnv === "" ? undefined : jobsEnv);
  const jobs = jobsRaw === undefined ? defaultJobs() : Number(jobsRaw);
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > JOBS_MAX) { console.error(`run-suites: jobs must be 1 or ${JOBS_MAX}, not ${JSON.stringify(jobsRaw)}\n${USAGE}`); return 2; }
  const shardRaw = valued("shard");
  const shardM = shardRaw === undefined ? null : /^([1-9]\d*)\/([1-9]\d*)$/.exec(shardRaw);
  const shardK = Number(shardM?.[1] ?? 1), shardN = Number(shardM?.[2] ?? 1);
  if (shardRaw !== undefined && (!shardM || shardK > shardN)) { console.error(`run-suites: --shard takes k/n with 1 <= k <= n, not ${JSON.stringify(shardRaw)}\n${USAGE}`); return 2; }

  const { suites, custom } = loadSuites();
  if (!custom) {
    const problems = coverageProblems(suites);
    if (problems.length) { for (const p of problems) console.error(`run-suites: ${p}`); return 1; }
  }
  // checked for the real list always (a rename fails `bun run test` too), for a test's fake list only under --fast
  const stale = !fast && custom ? [] : FAST_SKIP.filter((n) => !suites.some((s) => s.name === n));
  if (stale.length) { console.error(`run-suites: FAST_SKIP names ${stale.join(", ")} but no such suite is in SUITES — update FAST_SKIP (test/run-suites.ts)`); return 1; }
  const staleLane = custom ? [] : BROWSER_LANE.filter((n) => !suites.some((s) => s.name === n) || FAST_SKIP.includes(n));
  if (staleLane.length) { console.error(`run-suites: BROWSER_LANE names ${staleLane.join(", ")}, which is not a suite in SUITES or is a FAST_SKIP one — update BROWSER_LANE (test/run-suites.ts)`); return 1; }
  let picked = suites;
  if (filters.length) {
    const want = new Set<string>();
    for (const f of filters) {
      const hit = suites.some((s) => s.name === f) ? suites.filter((s) => s.name === f) : suites.filter((s) => s.name.includes(f));
      if (!hit.length) { console.error(`run-suites: no suite matches "${f}" (try --list)`); return 2; }
      for (const s of hit) want.add(s.name);
    }
    picked = suites.filter((s) => want.has(s.name));
  }
  const dropped = (s: Suite): boolean => fast && FAST_SKIP.includes(s.name);
  let shardLine = "";
  if (shardRaw !== undefined) {
    // the split is over what would run: the picked suites less --fast's; the --fast ones stay listed as `not run`
    const whole = picked.filter((x) => !dropped(x));
    const parts = shardParts(whole, shardN);
    picked = picked.filter((x) => dropped(x) || parts.get(x.name) === shardK);
    const mine = picked.filter((x) => !dropped(x)).length;
    if (mine === 0) { console.error(`run-suites: nothing to run — part ${shardK} of ${shardN} is empty (${whole.length} suite${whole.length === 1 ? "" : "s"} picked)`); return 2; }
    shardLine = `--shard=${shardK}/${shardN}: ran ${mine} of the ${whole.length} suites — this is NOT the whole run: the other ${shardN - 1} part${shardN === 2 ? "" : "s"} run the rest`;
  }
  if (list) {
    for (const s of picked.filter((x) => !dropped(x))) console.log((s.kind === "lint" ? `${s.name}  (bun run ${s.file})` : `${s.name}  ${custom ? s.file : "test/" + path.basename(s.file)}`) + (s.lane === "main" ? "" : `  [${s.lane}]`));
    return 0;
  }

  if (fast && picked.length > 0 && picked.every(dropped)) { console.error("run-suites: nothing to run — every picked suite is a --fast skip"); return 2; }

  const t0 = Date.now();
  // The suites run in their own process group (detached), so a signal to the runner never reaches them by itself:
  // forward SIGINT / SIGTERM / SIGHUP (Ctrl-C, `kill`, a closed terminal, a CI cancel) and never exit leaving one behind.
  const stop = (): void => {
    if (interrupted) { for (const c of running) killGroup(c, "SIGKILL"); process.exit(130); }
    interrupted = true;
    for (const c of running) { killGroup(c, "SIGTERM"); setTimeout(() => killGroup(c, "SIGKILL"), KILL_GRACE_MS).unref(); }
  };
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, stop);
  process.on("exit", () => { for (const c of running) killGroup(c, "SIGKILL"); });
  const notRun = (s: Suite, why: string, isFast: boolean): Result => ({ name: s.name, kind: s.kind, file: s.file, status: "not run", pass: null, total: null, ms: 0, why, skipReason: "", ...(isFast ? { fast: true } : {}) });
  // The scheduler (see the header's lanes). `active` is the suites running now, oldest first; the oldest is the foreground
  // one (live output). A suite that ends in the background is printed when the foreground one ends.
  const slot: (Result | undefined)[] = picked.map((s) => (dropped(s) ? notRun(s, "--fast", true) : undefined));
  const pending = picked.map((s, i) => ({ s, i })).filter((e) => !dropped(e.s));
  const active: { s: Suite; to: Out }[] = [];
  const ended: Out[] = [];
  await new Promise<void>((allDone) => {
    const pump = (): void => {
      if (interrupted) { for (const e of pending.splice(0)) slot[e.i] = notRun(e.s, "interrupted", false); }
      for (let at = 0; at < pending.length && active.length < jobs;) {
        const e = pending[at];
        if (!e) break;
        const alone = e.s.lane === "alone";
        // an `alone` suite starts only on an idle runner, and holds back everything listed after it until it has run
        if (alone && active.length > 0) break;
        if (active.some((a) => a.s.lane === "alone" || a.s.lane === e.s.lane)) { at++; continue; }
        pending.splice(at, 1);
        const to = new Out();
        const me = { s: e.s, to };
        active.push(me);
        if (active[0] === me) to.goLive();
        void runSuite(e.s, to).then((r) => {
          slot[e.i] = interrupted && r.status !== "pass" ? { ...r, status: "FAIL", why: "interrupted" } : r;
          const wasFront = active[0] === me;
          active.splice(active.indexOf(me), 1);
          if (wasFront) { for (const o of ended.splice(0)) o.print(); active[0]?.to.goLive(); } else ended.push(to);
          pump();
        });
        if (alone) break;
      }
      if (active.length === 0 && pending.length === 0) allDone();
    };
    pump();
  });
  const results = slot.filter((r): r is Result => r !== undefined);
  const code = summary(results, t0, fast, shardLine);
  return interrupted ? 130 : code;
}

// process.exitCode, not process.exit(): a piped stdout is async and exit() drops what is still queued (the SUMMARY)
if (import.meta.main) { installQueuedConsole(); process.exitCode = await main(); }

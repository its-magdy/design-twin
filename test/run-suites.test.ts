// The test runner's own self-test: it keeps going after a failure, ends with a summary, treats a
// suite that exits 0 without its checks line as failed, warns on SKIPPED locally and fails on it under CI=true, forwards
// every suite's output, runs one suite at a time, kills a hung suite, and refuses an unlisted test file. A
// SIGTERM/SIGHUP to the runner kills the running suite, a suite is done when it exits (a lingering grandchild cannot
// hold the run), an exit the runtime never reports fails fast, a slow reader still gets the SUMMARY, `0/0` fails, the lint command, BUN_OPTIONS, verify-values' skip.
//   bun test/run-suites.test.ts
// The suites it runs are tiny fake scripts in a temp dir (DT_RUN_SUITES_LIST); the real list is only ever asked for
// `--list` (and the coverage guard, against a temp directory of empty files), and for verify-values with no browser.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { check, report } from "./assert.ts";
import { runAsync, runSync } from "../design-to-code/proc.ts";
import { bunOptions, command, defaultJobs, shardParts, type Lane } from "./run-suites.ts";
import { ciPlan, E2E_JOBS, FULL_LABEL, FULL_PATHS, isDoc, isFullPath, oldestBunOf, SHARDS, type Job, type Plan } from "./ci-plan.ts";
import { killBrowsers } from "./drive-e2e-fixture.ts";
import { killPidTree, killTree, limit, poolSize, runNode, type KillHost } from "./pool.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { childPids, killChildTree, type ProcHost } from "../design-to-code/kill-tree.ts";

const RUNNER = path.join(import.meta.dirname, "run-suites.ts");
const ASSERT_URL = pathToFileURL(path.join(import.meta.dirname, "assert.ts")).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "run-suites-"));
const read = (f: string): string => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };

// ---- fake suites
const fake = (name: string, body: string): string => { const f = path.join(tmp, name + ".mjs"); fs.writeFileSync(f, body); return f; };
const LOG = path.join(tmp, "order.log");
// every fake appends start/end around a short sleep, so an overlap of two suites would show in the log
const traced = (name: string, tail: string): string => `
import fs from "node:fs";
fs.appendFileSync(${JSON.stringify(LOG)}, "start ${name}\\n");
await new Promise((r) => setTimeout(r, 120));
fs.appendFileSync(${JSON.stringify(LOG)}, "end ${name}\\n");
${tail}
`;
const passSrc = (name: string): string => traced(name, `console.log("  ✓ ${name}-check-a"); console.log("  ✓ ${name}-check-b"); console.log("\\n2/2 checks passed");`);
const suite = {
  pass: fake("pass", passSrc("pass")),
  failing: fake("failing", traced("failing", `console.log("  ✓ failing-check-a"); console.log("  ✗ FAIL failing-check-b"); console.log("\\n1/2 checks passed"); process.exit(1);`)),
  nosummary: fake("nosummary", traced("nosummary", `console.log("  ✓ nosummary-check-a"); process.exit(0);`)),
  partial: fake("partial", traced("partial", `console.log("  ✓ partial-check-a"); console.log("\\n1/2 checks passed"); process.exit(0);`)),
  skipped: fake("skipped", traced("skipped", `console.log("SKIPPED (no playwright: fake)"); process.exit(0);`)),
  after: fake("after", traced("after", `console.log("AFTER-SUITE-RAN"); console.log("\\n1/1 checks passed");`)),
  hang: fake("hang", `console.log("HANG-STARTED"); setInterval(() => {}, 1000);`),
  // Fakes: a hung suite that leaves its pid; one whose grandchild inherits its stdout and outlives it; one that
  // prints far more than a pipe holds; one that asserts nothing
  hangpid: fake("hangpid", `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(path.join(tmp, "hang.pid"))}, String(process.pid)); setInterval(() => {}, 1000);`),
  lingers: fake("lingers", `import fs from "node:fs"; import { spawn } from "node:child_process";
const g = spawn(process.execPath, ["-e", "setTimeout(() => {}, 25000)"], { stdio: ["ignore", "inherit", "inherit"] });
fs.writeFileSync(${JSON.stringify(path.join(tmp, "linger.pid"))}, String(g.pid)); g.unref();
console.log("\\n1/1 checks passed");`),
  // (`big` ends through assert.ts, as a real suite does: after a 400 KB process.stdout.write, check() and report() must land
  // after it, whole — under Bun a bare console.log there is dropped, or overtakes the queued write)
  big: fake("big", `import { check, report } from ${JSON.stringify(ASSERT_URL)}; const row = "x".repeat(99) + "\\n"; process.stdout.write(row.repeat(4000)); check("big", true); report();`),
  zero: fake("zero", `console.log("\\n0/0 checks passed");`),
};
const list = (names: (keyof typeof suite)[]): string => {
  const f = path.join(tmp, `list-${names.join("-")}.json`);
  fs.writeFileSync(f, JSON.stringify(names.map((n) => ({ name: n, file: suite[n] }))));
  return f;
};
interface Run { status: number | null; out: string; err: string }
// runSync: file-backed capture (Bun's spawnSync can hand back an empty stdout under load, #46142). Its 60 s cap SIGKILLs
// the runner alone, so the runner's own per-suite cap is kept under it (45 s): a regression that hangs a fake still ends
// in time, and the runner kills that fake's group instead of leaving it behind.
const runner = (args: string[], env: Record<string, string>, removeCI = true): Run => {
  const e: Record<string, string | undefined> = { DT_SUITE_TIMEOUT_MS: "45000", DT_KILL_GRACE_MS: "1000", ...process.env, ...env };
  if (removeCI && !("CI" in env)) delete e.CI;
  const r = runSync(process.execPath, [RUNNER, ...args], { timeoutMs: 60_000, env: e });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const lines = (s: string): string[] => s.split("\n");
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pidIn = (f: string): number => Number(read(f)) || 0;
const until = async (cond: () => boolean, capMs: number): Promise<boolean> => { const end = Date.now() + capMs; while (!cond() && Date.now() < end) await sleep(25); return cond(); };
const summaryOf = (s: string): string => s.slice(s.lastIndexOf("SUMMARY"));

try {
  // ---- a failing / no-summary / partial suite does not stop the rest
  console.log("\nrun-suites — keeps going, summary, exit code:");
  fs.rmSync(LOG, { force: true });
  const mixed = runner([], { DT_RUN_SUITES_LIST: list(["pass", "failing", "nosummary", "partial", "skipped", "after"]) });
  const sum = summaryOf(mixed.out);
  check("the suite after a failing one still runs (its output is in the log)", /AFTER-SUITE-RAN/.test(mixed.out) && /=== after /.test(mixed.out));
  check("…and so does every suite after the no-summary and the partial one (all six started)", ["pass", "failing", "nosummary", "partial", "skipped", "after"].every((n) => new RegExp(`^start ${n}$`, "m").test(read(LOG))));
  check("exit 1 when any suite failed", mixed.status === 1);
  check("a SUMMARY block closes the run, one row per suite, with p/t and a time", /SUMMARY/.test(sum) && ["pass", "failing", "nosummary", "partial", "skipped", "after"].every((n) => lines(sum).some((l) => l.startsWith(n + " ")))
    && lines(sum).some((l) => /^pass\s+pass\s+2\/2\s+\d+\.\ds/.test(l)) && lines(sum).some((l) => /^failing\s+FAIL\s+1\/2\s+\d+\.\ds/.test(l)));
  check("the counts line: 6 suites: 2 passed, 3 FAILED, 1 skipped", /6 suites: 2 passed, 3 FAILED, 1 skipped — total \d/.test(sum));
  const failedLine = lines(sum).find((l) => l.startsWith("FAILED:")) ?? "";
  check("FAILED names the failing suite, the one that exited 0 without its checks line, and the p<t one — not the pass/after/skipped",
    /\bfailing\b/.test(failedLine) && /\bnosummary\b/.test(failedLine) && /\bpartial\b/.test(failedLine) && !/\b(pass|after|skipped)\b/.test(failedLine));
  check("a suite that exits 0 without its `N/N checks passed` line says why", /nosummary\s+FAIL\s+-\s+.*ended without its `N\/N checks passed` line/.test(sum));
  check("a suite that exits 0 with p < t is failed (1/2 checks passed)", /partial\s+FAIL\s+1\/2\s+.*1\/2 checks passed/.test(sum));
  check("the failed suites carry a rerun hint (`bun <file>`)", /rerun: bun /.test(sum) && !/rerun: node /.test(sum));
  check("the SKIPPED suite is listed as skipped with the CI warning", /^SKIPPED \(no playwright\): skipped$/m.test(sum) && /CI runs these/.test(sum) && /^skipped\s+skipped\s/m.test(sum));
  check("each suite's own output (its check lines and `N/N checks passed`) is forwarded live, before the summary",
    /✓ pass-check-a/.test(mixed.out.slice(0, mixed.out.lastIndexOf("SUMMARY"))) && /✗ FAIL failing-check-b/.test(mixed.out) && (mixed.out.match(/^2\/2 checks passed$/gm) ?? []).length >= 1);
  const log = lines(read(LOG)).filter(Boolean);
  check("strictly serial: every `start X` is followed by its own `end X` before the next start", log.length === 12 && log.every((l, i) => (i % 2 === 0 ? l.startsWith("start ") : l === "end " + (log[i - 1] ?? "").slice(6))));

  // ---- SKIPPED: warning locally, failure under CI=true
  console.log("\nrun-suites — SKIPPED:");
  const okList = list(["pass", "skipped"]);
  const local = runner([], { DT_RUN_SUITES_LIST: okList });
  check("only pass + skipped, no CI: exit 0 and the warning", local.status === 0 && /warning: CI runs these/.test(local.out) && /2 suites: 1 passed, 0 FAILED, 1 skipped/.test(local.out));
  const ci = runner([], { DT_RUN_SUITES_LIST: okList, CI: "true" });
  check("the same under CI=true: exit 1, the skipped suite is FAILED with the reason", ci.status === 1 && /^FAILED: skipped$/m.test(ci.out) && /SKIPPED under CI \(/.test(ci.out));
  const ci1 = runner([], { DT_RUN_SUITES_LIST: okList, CI: "1" });
  check("CI=1 (other runners) counts as CI too: exit 1", ci1.status === 1 && /^FAILED: skipped$/m.test(ci1.out));
  check("CI unset or other than \"true\" does not fail it (CI=false: exit 0)", runner([], { DT_RUN_SUITES_LIST: okList, CI: "false" }).status === 0);
  const allPass = runner([], { DT_RUN_SUITES_LIST: list(["pass", "after"]) });
  check("all suites pass: exit 0, `2 suites: 2 passed, 0 FAILED, 0 skipped`, no FAILED/SKIPPED line", allPass.status === 0 && /2 suites: 2 passed, 0 FAILED, 0 skipped/.test(allPass.out) && !/^FAILED:/m.test(allPass.out) && !/^SKIPPED/m.test(allPass.out));

  // ---- the cap
  console.log("\nrun-suites — per-suite cap:");
  const t0 = Date.now();
  const hung = runner([], { DT_RUN_SUITES_LIST: list(["hang", "after"]), DT_SUITE_TIMEOUT_MS: "500", DT_KILL_GRACE_MS: "300" });
  check("a hung suite is killed at the cap, reported `timed out`, and the next suite still runs", hung.status === 1 && /hang\s+FAIL\s+.*timed out after/.test(hung.out) && /AFTER-SUITE-RAN/.test(hung.out) && Date.now() - t0 < 30_000);

  // ---- a signal to the runner reaches the running suite (its own process group), and the summary still prints
  console.log("\nrun-suites — SIGTERM / SIGHUP:");
  // Not on Windows: there child.kill(sig) is an unconditional terminate (Node: "Sending SIGINT, SIGTERM, and SIGKILL will
  // cause the unconditional termination of the target process"), so the runner's handler never runs; SIGHUP is only
  // generated when the console window closes.
  for (const sig of process.platform === "win32" ? [] : (["SIGTERM", "SIGHUP"] as const)) {
    const pidFile = path.join(tmp, "hang.pid");
    fs.rmSync(pidFile, { force: true });
    const e: Record<string, string | undefined> = { ...process.env, DT_RUN_SUITES_LIST: list(["hangpid", "after"]), DT_KILL_GRACE_MS: "500" };
    delete e.CI;
    const { child, done } = runAsync(process.execPath, [RUNNER], { env: e, detached: false });
    await until(() => pidIn(pidFile) > 0, 10_000);
    const suitePid = pidIn(pidFile);
    child?.kill(sig);
    const r = await Promise.race([done, sleep(15_000).then(() => null)]);
    const code = r === null ? -1 : r.status, out = r?.stdout ?? "";
    const gone = await until(() => suitePid > 0 && !alive(suitePid), 3_000);
    if (suitePid > 0 && alive(suitePid)) try { process.kill(suitePid, "SIGKILL"); } catch { /* gone */ }
    if (code === -1) child?.kill("SIGKILL");
    check(`${sig} to the runner kills the running suite (no orphan), skips the rest, prints the summary, exits 130`,
      suitePid > 0 && gone && code === 130 && /SUMMARY/.test(out) && /hangpid\s+FAIL\s.*interrupted/.test(out) && /after\s+not run/.test(out));
  }
  if (process.platform === "win32") console.log("  (skipped on win32: child.kill(SIGTERM|SIGHUP) terminates the runner outright there, its handler cannot run; SIGHUP only comes from a closed console)");

  // ---- the verdict is the suite's exit, not its pipes closing (a lingering grandchild holds them)
  console.log("\nrun-suites — exit vs close, piped stdout, 0/0:");
  {
    const t1 = Date.now();
    const lingering = runner([], { DT_RUN_SUITES_LIST: list(["lingers"]) });
    const ms = Date.now() - t1;
    const gp = pidIn(path.join(tmp, "linger.pid"));
    if (gp > 0 && alive(gp)) try { process.kill(gp, "SIGKILL"); } catch { /* gone */ }
    check(`a suite whose grandchild keeps its stdout open is done when it EXITS (+ the drain cap), not 25 s later (${ms} ms)`,
      lingering.status === 0 && /lingers\s+pass\s+1\/1/.test(lingering.out) && ms < 10_000);
  }
  {
    // a slow reader on the runner's stdout: exit() must not drop everything still queued in the pipe (the SUMMARY)
    const e: Record<string, string | undefined> = { ...process.env, DT_RUN_SUITES_LIST: list(["big"]) };
    delete e.CI;
    const r = runSync("sh", ["-c", `"${process.execPath}" "${RUNNER}" | (sleep 2; cat)`], { timeoutMs: 60_000, env: e });
    check("with a slow reader on a piped stdout the runner's output is complete: the suite's 400 KB, then the SUMMARY",
      (r.stdout.match(/^x{99}$/gm) ?? []).length === 4000 && /SUMMARY/.test(r.stdout) && /1 suites: 1 passed, 0 FAILED/.test(r.stdout));
  }
  {
    // Bun #45365's shape (an exit the runtime never reports): the liveness poll ends the suite as FAILED `exit lost` within
    // seconds — not at the cap (45 s here, 30 min for real) — its output still forwarded, and the next suite still runs
    const t2 = Date.now();
    const lost = runner([], { DT_RUN_SUITES_LIST: list(["pass", "after"]), DT_RUNNER_DROP_EXIT: "1" });
    const ms = Date.now() - t2;
    check(`a suite whose exit event never arrives is FAILED as \`exit lost\` by the liveness poll, in seconds (${ms} ms for two), not at the cap; the next suite still runs`,
      lost.status === 1 && /^pass\s+FAIL\s+2\/2\s.*exit lost: pid \d+ ended but no exit event arrived/m.test(lost.out) && /AFTER-SUITE-RAN/.test(lost.out) && /✓ pass-check-a/.test(lost.out) && ms < 15_000);
  }
  {
    const zero = runner([], { DT_RUN_SUITES_LIST: list(["zero", "after"]) });
    check("a suite that prints `0/0 checks passed` asserted nothing: FAIL", zero.status === 1 && /zero\s+FAIL\s.*0\/0 checks/.test(zero.out) && /^FAILED: zero$/m.test(zero.out));
  }

  // ---- both kinds run the running bun: a suite `bun <file>`, a lint `bun run --silent <script>` (bun rejects npm's `-s`);
  // on Windows the same (bun.exe is a real executable: no cmd.exe shim as npm.cmd needed), only not detached
  console.log("\nrun-suites — the command per kind and platform:");
  {
    const lint = { name: "lint:any", kind: "lint", file: "lint:any" } as const;
    const one = { name: "x", kind: "suite", file: "x.test.ts" } as const;
    const posix = command(lint, "linux"), win = command(lint, "win32"), posixSuite = command(one, "darwin"), winSuite = command(one, "win32");
    check(`a lint is \`<bun> run --silent <script>\`, detached on POSIX, not on win32 (saw ${JSON.stringify([posix, win])})`,
      posix.cmd === process.execPath && posix.args.join(" ") === "run --silent lint:any" && posix.detached
      && win.cmd === process.execPath && win.args.join(" ") === "run --silent lint:any" && !win.detached);
    check(`a suite is \`<bun> <file>\`, detached on POSIX, not on win32 (saw ${JSON.stringify([posixSuite, winSuite])})`,
      posixSuite.cmd === process.execPath && posixSuite.args.join(" ") === "x.test.ts" && posixSuite.detached
      && winSuite.cmd === process.execPath && winSuite.args.join(" ") === "x.test.ts" && !winSuite.detached);
    // end to end through `bun run --silent`: a script that does not exist is a FAILED lint with a `bun run` rerun hint
    const lintList = path.join(tmp, "list-lint.json");
    fs.writeFileSync(lintList, JSON.stringify([{ name: "lint:nope", kind: "lint", file: "dt-no-such-script" }, { name: "after", file: suite.after }]));
    const l = runner([], { DT_RUN_SUITES_LIST: lintList });
    check("a lint whose `bun run` fails is FAILED (exit ≠ 0), the next suite still runs, and the rerun hint is `bun run <script>`",
      l.status === 1 && /^lint:nope\s+FAIL\s.*exit [1-9]/m.test(l.out) && /AFTER-SUITE-RAN/.test(l.out) && /rerun: bun run dt-no-such-script$/m.test(l.out));
  }

  // ---- verify-values' own local chromium skip is reported `skipped`, not a plain pass
  {
    const vv = runner(["verify-values"], { PLAYWRIGHT_BROWSERS_PATH: path.join(tmp, "no-browsers") });
    check("verify-values with no browser, locally: the runner lists it as skipped (the SKIPPED marker), exit 0",
      vv.status === 0 && /^verify-values\s+skipped\s/m.test(vv.out) && /^SKIPPED \(no playwright\): verify-values$/m.test(vv.out));
  }

  // ---- filters + --list
  console.log("\nrun-suites — filters and --list:");
  fs.rmSync(LOG, { force: true });
  const filtered = runner(["after", "pass"], { DT_RUN_SUITES_LIST: list(["pass", "failing", "after"]) });
  check("positional names run only those suites, in list order (pass then after; failing not started)", filtered.status === 0 && /^start pass$/m.test(read(LOG)) && /^start after$/m.test(read(LOG)) && !/start failing/.test(read(LOG)) && /2 suites: 2 passed/.test(filtered.out));
  const unknown = runner(["no-such-suite"], { DT_RUN_SUITES_LIST: list(["pass"]) });
  check("an unknown name is a usage error (exit 2, names it)", unknown.status === 2 && /no suite matches "no-such-suite"/.test(unknown.err));

  // ---- BUN_OPTIONS: every suite (and every bun it starts) runs with --no-install --no-env-file, after the caller's own
  console.log("\nrun-suites — BUN_OPTIONS for the suites:");
  {
    check("[bun-options] unset → `--no-install --no-env-file`; the caller's own options kept first; a flag already there is not repeated",
      bunOptions(undefined) === "--no-install --no-env-file" && bunOptions("") === "--no-install --no-env-file"
      && bunOptions("--smol") === "--smol --no-install --no-env-file" && bunOptions("  --no-env-file   --smol ") === "--no-env-file --smol --no-install");
    // end to end: the suite sees BUN_OPTIONS, and a bun the suite starts in a dir holding a .env does not load it
    const envDir = path.join(tmp, "with-dotenv");
    fs.mkdirSync(envDir, { recursive: true });
    fs.writeFileSync(path.join(envDir, ".env"), "DT_FROM_DOTENV=leaked\n");
    const childSrc = "process.stdout.write(String(process.env.DT_FROM_DOTENV))";
    const probeList = path.join(tmp, "list-envprobe.json");
    fs.writeFileSync(probeList, JSON.stringify([{ name: "envprobe", file: fake("envprobe", `import { spawnSync } from "node:child_process";
const r = spawnSync(process.execPath, ["-e", ${JSON.stringify(childSrc)}], { cwd: ${JSON.stringify(envDir)}, encoding: "utf8" });
console.log("OPTS=" + (process.env.BUN_OPTIONS ?? "<unset>") + " DOTENV=" + r.stdout); console.log("\\n1/1 checks passed");`) }]));
    const probe = (set: Record<string, string>): string => {
      const e: Record<string, string | undefined> = { ...process.env, DT_RUN_SUITES_LIST: probeList, ...set };
      delete e.CI;
      if (!("BUN_OPTIONS" in set)) delete e.BUN_OPTIONS;
      return runSync(process.execPath, [RUNNER], { timeoutMs: 60_000, env: e }).stdout;
    };
    const plain = probe({});
    check(`[bun-options] by default a suite gets BUN_OPTIONS=--no-install --no-env-file, and a bun it starts in a dir with a .env does not load it (saw ${JSON.stringify(/^OPTS=.*$/m.exec(plain)?.[0] ?? "")})`,
      /^OPTS=--no-install --no-env-file DOTENV=undefined$/m.test(plain));
    // control: the same child without the flag does load it (else the check above would prove nothing)
    const leaked = runSync(process.execPath, ["-e", childSrc], { cwd: envDir, env: { ...process.env, BUN_OPTIONS: "" }, timeoutMs: 30_000 });
    check(`[bun-options] control: without --no-env-file that bun does load the .env (saw ${JSON.stringify(leaked.stdout)})`, leaked.stdout === "leaked");
    check("[bun-options] a BUN_OPTIONS the caller set is kept, ours added after it", /^OPTS=--smol --no-install --no-env-file DOTENV=undefined$/m.test(probe({ BUN_OPTIONS: "--smol" })));
    // `bun run --filter '*' build|typecheck` starts each workspace's script IN that workspace, where the root bunfig.toml
    // is not read (and no BUN_OPTIONS is set): each workspace carries its own. Its bunfig, copied beside a .env, must keep
    // that .env out of a bun started there — the control above shows the same bun without it loads it.
    const ROOT = path.join(import.meta.dirname, "..");
    const workspaces = (JSON.parse(read(path.join(ROOT, "package.json"))) as { workspaces?: string[] }).workspaces ?? [];
    for (const ws of workspaces) {
      const cfg = read(path.join(ROOT, ws, "bunfig.toml"));
      const dir = path.join(tmp, "ws-" + ws.replace(/\W/g, "_"));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "bunfig.toml"), cfg);
      fs.writeFileSync(path.join(dir, ".env"), "DT_FROM_DOTENV=leaked\n");
      const r = runSync(process.execPath, ["-e", childSrc], { cwd: dir, env: { ...process.env, BUN_OPTIONS: "" }, timeoutMs: 30_000 });
      check(`[bun-options] workspace ${ws}/ has a bunfig.toml with env = false and install.auto = "disable", and a bun started under it does not load a .env (saw ${JSON.stringify(r.stdout)})`,
        /^env = false$/m.test(cfg) && /^\[install\][^[]*^auto = "disable"$/m.test(cfg) && r.stdout === "undefined");
    }
    check(`[bun-options] the workspaces are the ones package.json lists (${workspaces.join(", ")})`, workspaces.length >= 2 && workspaces.includes("bridge") && workspaces.includes("figma-plugin"));
    // The docs that describe a run agree with the runner: one full-run figure (FAST_SKIP's comment, README, TESTING,
    // CONTRIBUTING), and no doc forbids `bun test` outright — it runs test/spawn-stress/ (bunfig.toml [test] root).
    const docs = ["README.md", "TESTING.md", "CONTRIBUTING.md", "CLAUDE.md"].map((f) => [f, read(path.join(ROOT, f))] as const);
    const full = docs.flatMap(([f, t]) => [...t.matchAll(/3 min(?:utes)? instead of ~(\d+)|every suite \(~(\d+) min\)/g)].map((m) => `${f}:${m[1] ?? m[2]}`));
    check(`[docs] README, TESTING and CONTRIBUTING quote one full-run duration (${full.join(", ")})`,
      full.length >= 3 && new Set(full.map((s) => s.split(":")[1])).size === 1 && ["README.md", "TESTING.md", "CONTRIBUTING.md"].every((f) => full.some((s) => s.startsWith(f + ":"))));
    const forbids = docs.filter(([, t]) => /never `bun test`|not `bun test`/.test(t)).map(([f]) => f);
    check(`[docs] no doc says "never \`bun test\`" — a bare \`bun test\` runs test/spawn-stress/${forbids.length ? " — " + forbids.join(", ") : ""}`,
      forbids.length === 0 && /^root = "test\/spawn-stress"$/m.test(read(path.join(ROOT, "bunfig.toml"))));
  }

  // ---- the real list + the coverage guard
  console.log("\nrun-suites — coverage guard:");
  const testDir = import.meta.dirname;
  const onDisk = fs.readdirSync(testDir).filter((f) => f.endsWith(".test.ts") || f === "harness.ts");
  const real = runner(["--list"], {});
  const realLines = lines(real.out);
  check("the real `--list` exits 0 and names every test/*.test.ts and harness.ts on disk", real.status === 0 && onDisk.length > 30 && onDisk.every((f) => real.out.includes("test/" + f)));
  check("…the two lints come first (lint:any, lint:types), then the real-name guard, then harness, then bridge — the old chain's order", /^lint:any/.test(realLines[0] ?? "") && /^lint:types/.test(realLines[1] ?? "") && /^real-names /.test(realLines[2] ?? "") && /^harness /.test(realLines[3] ?? "") && /^bridge /.test(realLines[4] ?? ""));
  check("…the browser suites keep their place (verify-probe-e2e after verify-probe, verify-own-pixels after verify-probe-drive-e2e)",
    real.out.indexOf("verify-probe-e2e ") > real.out.indexOf("verify-probe ") && real.out.indexOf("verify-own-pixels") > real.out.indexOf("verify-probe-drive-e2e"));
  const pkg = JSON.parse(read(path.join(testDir, "..", "package.json")) || "{}") as { scripts?: Record<string, string> };
  check("`bun run test` is the runner (package.json scripts.test === \"bun test/run-suites.ts\"); the lints stay scripts", pkg.scripts?.test === "bun test/run-suites.ts" &&typeof pkg.scripts.typecheck === "string" && typeof pkg.scripts["lint:any"] === "string" && typeof pkg.scripts["lint:types"] === "string");

  // ---- --fast: skips exactly the four probe e2e suites, `not run` in the summary, exit unaffected, never looks like a full pass
  console.log("\nrun-suites — --fast:");
  const SLOW = ["verify-probe-e2e", "verify-probe-drive-e2e", "verify-probe-drive-tail-e2e", "verify-probe-behaviour-e2e"];
  // fakes named like the real slow suites (the skip applies by name); they would log `start <name>` if they ever ran
  const named = (entries: { name: string; src: string }[], tag: string): string => {
    const f = path.join(tmp, `list-fast-${tag}.json`);
    fs.writeFileSync(f, JSON.stringify(entries.map((e) => ({ name: e.name, file: fake(e.name, e.src) }))));
    return f;
  };
  const okSrc = (n: string): string => passSrc(n);
  const fastList = named([{ name: "quick", src: okSrc("quick") }, ...SLOW.map((n) => ({ name: n, src: okSrc(n) })), { name: "quick2", src: okSrc("quick2") }], "ok");
  fs.rmSync(LOG, { force: true });
  const fastRun = runner(["--fast"], { DT_RUN_SUITES_LIST: fastList });
  const fastSum = summaryOf(fastRun.out);
  check("[fast] --fast skips the four slow suites (never started), runs the others, and exits 0 although they are `not run`",
    fastRun.status === 0 && /^start quick$/m.test(read(LOG)) && /^start quick2$/m.test(read(LOG)) && SLOW.every((n) => !new RegExp(`start ${n}`).test(read(LOG))) && /2 passed, 0 FAILED, 0 skipped, 4 not run/.test(fastSum));
  check("[fast] the SUMMARY lists each skipped suite as `not run` with the reason `--fast`", SLOW.every((n) => lines(fastSum).some((l) => l.startsWith(n + " ") && /\bnot run\b/.test(l) && /--fast\s*$/.test(l))));
  check("[fast] the run ends with the loud line (4 of the probe e2e suites, names them, not the full suite, run `bun run test`, CI's other matrix legs run them)",
    /^--fast: skipped 4 of the probe e2e suites \(verify-probe-e2e, verify-probe-drive-e2e, verify-probe-drive-tail-e2e, verify-probe-behaviour-e2e\) .*NOT the full suite.*`bun run test`.*CI's other matrix legs run them$/m.test(fastRun.out) && !/CI runs everything/.test(fastRun.out) && (lines(fastRun.out.trimEnd()).pop() ?? "").startsWith("--fast:"));
  check("[fast] without --fast the same list runs all six suites", (() => { const r = runner([], { DT_RUN_SUITES_LIST: fastList }); return r.status === 0 && /6 suites: 6 passed/.test(r.out) && !/--fast/.test(r.out); })());
  check("[fast] under CI=true --fast is allowed and still prints the warning", (() => { const r = runner(["--fast"], { DT_RUN_SUITES_LIST: fastList, CI: "true" }); return r.status === 0 && /^--fast: skipped/m.test(r.out); })());
  const fastFail = runner(["--fast"], { DT_RUN_SUITES_LIST: named([{ name: "bad", src: traced("bad", `console.log("\\n0/1 checks passed"); process.exit(1);`) }, ...SLOW.map((n) => ({ name: n, src: okSrc(n) }))], "fail") });
  check("[fast] a failing suite still exits 1 under --fast", fastFail.status === 1 && /^FAILED: bad$/m.test(fastFail.out));
  const fastList2 = runner(["--fast", "--list"], { DT_RUN_SUITES_LIST: fastList });
  check("[fast] --fast --list prints only what would run (quick, quick2), exit 0", fastList2.status === 0 && lines(fastList2.out).filter(Boolean).map((l) => l.split(/\s+/)[0]).join(",") === "quick,quick2");
  fs.rmSync(LOG, { force: true });
  const fastFilt = runner(["--fast", "quick", "quick2", "verify-probe-drive-e2e"], { DT_RUN_SUITES_LIST: fastList });
  check("[fast] --fast with names: the names pick first, then the slow ones are dropped (quick, quick2 run; the drive e2e is `not run`)",
    fastFilt.status === 0 && /^start quick$/m.test(read(LOG)) && /^start quick2$/m.test(read(LOG)) && !/start verify-probe-drive-e2e/.test(read(LOG)) && /^verify-probe-drive-e2e\s+not run\s.*--fast/m.test(fastFilt.out) && !/verify-probe-e2e\s+not run/.test(fastFilt.out));
  const onlySlow = runner(["--fast", "verify-probe-drive-e2e"], { DT_RUN_SUITES_LIST: fastList });
  check("[fast] --fast with only a slow suite named: nothing runs, so exit 2 (not a green 0) with the reason on stderr", onlySlow.status === 2 && /^run-suites: nothing to run — every picked suite is a --fast skip$/m.test(onlySlow.err) && !/^=== /m.test(onlySlow.out));
  const staleList = runner(["--fast"], { DT_RUN_SUITES_LIST: named([{ name: "quick", src: okSrc("quick") }, { name: "verify-probe-e2e", src: okSrc("a") }, { name: "verify-probe-drive-e2e", src: okSrc("b") }], "stale") });
  check("[fast] a FAST_SKIP name that is not in the suite list exits 1 and names it (a rename cannot silently drop a suite)",
    staleList.status === 1 && /verify-probe-behaviour-e2e/.test(staleList.err) && !/^=== /m.test(staleList.out));
  check("[fast] without --fast a custom list is not subject to that guard", runner([], { DT_RUN_SUITES_LIST: list(["pass"]) }).status === 0);
  check("[fast] an unknown option is still a usage error, and the usage line names --fast", (() => { const r = runner(["--bogus"], { DT_RUN_SUITES_LIST: list(["pass"]) }); return r.status === 2 && /--fast/.test(r.err); })());
  const realFast = runner(["--fast", "--list"], {});
  check("[fast] the real `--fast --list` omits exactly verify-probe-e2e, verify-probe-drive-e2e, verify-probe-drive-tail-e2e, verify-probe-behaviour-e2e (nothing else) and keeps the rest",
    realFast.status === 0 && (() => {
      const all = new Set(lines(real.out).filter(Boolean).map((l) => l.split(/\s+/)[0]));
      const got = new Set(lines(realFast.out).filter(Boolean).map((l) => l.split(/\s+/)[0]));
      const missing = [...all].filter((n) => !got.has(n));
      return missing.sort().join(",") === [...SLOW].sort().join(",") && [...got].every((n) => all.has(n)) && got.size === all.size - SLOW.length;
    })());


  check("[fast] `bun run test:fast` is the runner with --fast (package.json scripts[\"test:fast\"] === \"bun test/run-suites.ts --fast\")", pkg.scripts?.["test:fast"] === "bun test/run-suites.ts --fast");

  // ---- lanes: one `browser` suite beside one `main` suite; an `alone` suite with nothing beside it; --jobs=1 is one at a time
  console.log("\nrun-suites — lanes and --jobs:");
  // slower fakes than `traced` (400 ms), so two that start together are certain to overlap in the log
  const slowSrc = (n: string): string => `
import fs from "node:fs";
fs.appendFileSync(${JSON.stringify(LOG)}, "start ${n}\\n");
console.log("  ✓ ${n}-check-a");
await new Promise((r) => setTimeout(r, 400));
console.log("  ✓ ${n}-check-b"); console.log("\\n2/2 checks passed");
fs.appendFileSync(${JSON.stringify(LOG)}, "end ${n}\\n");
`;
  const LANES: [string, string][] = [["m1", "main"], ["b1", "browser"], ["m2", "main"], ["b2", "browser"], ["a1", "alone"], ["m3", "main"], ["b3", "browser"]];
  const laneList = path.join(tmp, "list-lanes.json");
  fs.writeFileSync(laneList, JSON.stringify(LANES.map(([n, lane]) => ({ name: n, file: fake("lane-" + n, slowSrc(n)), lane }))));
  const laneOfName = new Map(LANES);
  // the suites running at each `start` line of the log (the one starting included)
  const overlaps = (log: string): string[][] => {
    const on = new Set<string>(), seen: string[][] = [];
    for (const l of lines(log).filter(Boolean)) { const [ev, n] = l.split(" "); if (!n) continue; if (ev === "start") { on.add(n); seen.push([...on]); } else on.delete(n); }
    return seen;
  };
  // every suite's block in the output is whole: header, its two check lines, its checks line, its [runner] line, in a row
  const wholeBlocks = (out: string, names: string[]): boolean => names.every((n) => new RegExp(`^=== ${n} =+\\n  ✓ ${n}-check-a\\n  ✓ ${n}-check-b\\n\\n2/2 checks passed\\n\\[runner\\] ${n}: pass`, "m").test(out));
  const names7 = LANES.map(([n]) => n);
  fs.rmSync(LOG, { force: true });
  const two = runner(["--jobs=2"], { DT_RUN_SUITES_LIST: laneList });
  const twoSeen = overlaps(read(LOG));
  check("[lanes] --jobs=2: one browser suite runs beside one main suite (m1 with b1), and all seven pass", two.status === 0 && /7 suites: 7 passed/.test(two.out) && twoSeen.some((on) => on.includes("m1") && on.includes("b1")));
  check("[lanes] never two suites of one lane at once, never more than two suites", twoSeen.length === 7 && twoSeen.every((on) => on.length <= 2 && new Set(on.map((n) => laneOfName.get(n))).size === on.length));
  check("[lanes] an `alone` suite runs with nothing beside it, and nothing listed after it starts before it has ended", (() => {
    const log = lines(read(LOG)).filter(Boolean), sa = log.indexOf("start a1"), ea = log.indexOf("end a1");
    return sa > 0 && ea === sa + 1 && twoSeen.every((on) => !on.includes("a1") || on.length === 1) && ["m3", "b3"].every((n) => log.indexOf(`start ${n}`) > ea) && ["m1", "b1", "m2", "b2"].every((n) => log.indexOf(`end ${n}`) < sa);
  })());
  check("[lanes] each lane keeps the list's order (m1, m2, m3 and b1, b2, b3)", (() => {
    const starts = lines(read(LOG)).filter((l) => l.startsWith("start ")).map((l) => l.slice(6));
    return starts.filter((n) => n.startsWith("m")).join() === "m1,m2,m3" && starts.filter((n) => n.startsWith("b")).join() === "b1,b2,b3";
  })());
  check("[lanes] two suites' output never interleaves: every suite's block is whole, and the SUMMARY rows are in list order", wholeBlocks(two.out, names7)
    && lines(summaryOf(two.out)).filter((l) => /\spass\s/.test(l)).map((l) => l.split(/\s+/)[0]).join() === names7.join());
  fs.rmSync(LOG, { force: true });
  const one = runner(["--jobs=1"], { DT_RUN_SUITES_LIST: laneList });
  check("[lanes] --jobs=1 runs strictly one at a time, in list order", one.status === 0 && /7 suites: 7 passed/.test(one.out) && wholeBlocks(one.out, names7)
    && lines(read(LOG)).filter(Boolean).join() === names7.flatMap((n) => [`start ${n}`, `end ${n}`]).join());
  fs.rmSync(LOG, { force: true });
  check("[lanes] the default is one at a time under CI or with fewer than 8 cores, else two (a browser suite beside a wall-clock check fails it on a 4-vCPU runner)",
    defaultJobs({}, 8) === 2 && defaultJobs({}, 7) === 1 && defaultJobs({ CI: "true" }, 16) === 1 && defaultJobs({ CI: "1" }, 16) === 1 && defaultJobs({ CI: "false" }, 16) === 2 && defaultJobs({ CI: "" }, 10) === 2);
  fs.rmSync(LOG, { force: true });
  const ciRun = runner([], { DT_RUN_SUITES_LIST: laneList, DT_SUITE_JOBS: "", CI: "true" });
  check("[lanes] …a run under CI=true with no --jobs is one at a time", ciRun.status === 0 && overlaps(read(LOG)).length === 7 && overlaps(read(LOG)).every((on) => on.length === 1));
  fs.rmSync(LOG, { force: true });
  const oneEnv = runner([], { DT_RUN_SUITES_LIST: laneList, DT_SUITE_JOBS: "1" });
  check("[lanes] DT_SUITE_JOBS=1 is the same, and --jobs wins over it", oneEnv.status === 0 && overlaps(read(LOG)).every((on) => on.length === 1)
    && (() => { fs.rmSync(LOG, { force: true }); const r = runner(["--jobs=2"], { DT_RUN_SUITES_LIST: laneList, DT_SUITE_JOBS: "1" }); return r.status === 0 && overlaps(read(LOG)).some((on) => on.length === 2); })());
  check("[lanes] --jobs=0, --jobs=3, --jobs=x and DT_SUITE_JOBS=9 are usage errors (exit 2), nothing runs", [["--jobs=0"], ["--jobs=3"], ["--jobs=x"], ["--jobs="]].every((a) => { const r = runner(a, { DT_RUN_SUITES_LIST: laneList }); return r.status === 2 && /jobs must be 1 or 2/.test(r.err) && !/^=== /m.test(r.out); })
    && runner([], { DT_RUN_SUITES_LIST: laneList, DT_SUITE_JOBS: "9" }).status === 2);
  const laneFail = path.join(tmp, "list-lanes-fail.json");
  fs.writeFileSync(laneFail, JSON.stringify([{ name: "m1", file: fake("lane-m1", slowSrc("m1")), lane: "main" }, { name: "bad", file: suite.failing, lane: "browser" }, { name: "m2", file: fake("lane-m2", slowSrc("m2")), lane: "main" }]));
  const laneFailRun = runner(["--jobs=2"], { DT_RUN_SUITES_LIST: laneFail });
  check("[lanes] a suite that fails in the background is still FAILED, its output printed whole, and the others run", laneFailRun.status === 1 && /^FAILED: bad$/m.test(laneFailRun.out) && /3 suites: 2 passed, 1 FAILED/.test(laneFailRun.out)
    && /^=== bad =+\n  ✓ failing-check-a\n  ✗ FAIL failing-check-b\n\n1\/2 checks passed\n\[runner\] bad: FAIL/m.test(laneFailRun.out) && wholeBlocks(laneFailRun.out, ["m1", "m2"]));
  const realLanes = new Map(realLines.filter(Boolean).map((l) => { const w = l.split(/\s+/); return [w[0] ?? "", /\[(browser|alone)\]$/.exec(l)?.[1] ?? "main"] as const; }));
  const laneNames = (lane: string): string[] => [...realLanes].filter(([, v]) => v === lane).map(([n]) => n);
  check("[lanes] the real list: the four probe e2e suites are `alone`, some suites are `browser`, both lints and the rest `main` (`--list` marks a lane in brackets)",
    laneNames("alone").sort().join() === [...SLOW].sort().join() && laneNames("browser").length >= 10 && realLanes.get("lint:any") === "main" && realLanes.get("bridge") === "main" && realLanes.get("cli-pull") === "main");
  // a browser-lane suite runs beside any main one, so it must own everything it touches: no bridge, daemon or fixed port
  const shared = laneNames("browser").filter((n) => /FIGMA_BRIDGE|FIGMA_DAEMON|\b87[89]\d\b|figma-pull|--serve|\.listen\((?!0\b)|port: (?!0\b)\d/.test(read(path.join(testDir, n + ".test.ts"))));
  check(`[lanes] no browser-lane suite names the bridge, the daemon or a fixed port (it runs beside the suites that do)${shared.length ? " — " + shared.join(", ") : ""}`, shared.length === 0);

  // ---- --shard=k/n
  console.log("\nrun-suites — --shard:");
  const even = (n: number): { name: string; lane: Lane }[] => Array.from({ length: n }, (_, i) => ({ name: `s${i}`, lane: "main" as const }));
  const partsOf = (m: Map<string, number>, k: number): string => [...m].filter(([, v]) => v === k).map(([n]) => n).join();
  check("[shard] shardParts deals a lane's suites heaviest first to the lightest part (weights 9,5,4,3,1 over 2 → 9+3 | 5+4+1), ties in list order", (() => {
    const m = shardParts(even(5), 2, { s0: 1, s1: 9, s2: 4, s3: 5, s4: 3 });
    const tie = shardParts(even(4), 2, {});
    return partsOf(m, 1) === "s1,s4" && partsOf(m, 2) === "s3,s2,s0" && partsOf(tie, 1) === "s0,s2" && partsOf(tie, 2) === "s1,s3";
  })());
  check("[shard] …each lane on its own: the browser suites are spread over the parts whatever the main ones weigh", (() => {
    const m = shardParts([{ name: "m", lane: "main" }, { name: "b1", lane: "browser" }, { name: "b2", lane: "browser" }, { name: "a", lane: "alone" }], 2, { m: 100, b1: 5, b2: 5, a: 50 });
    return m.get("m") === 1 && m.get("a") === 1 && m.get("b1") === 1 && m.get("b2") === 2;
  })());
  check("[shard] …every suite is in exactly one part, for 1 to 9 parts (also more parts than suites)", [1, 2, 3, 4, 5, 6, 7, 8, 9].every((n) => { const m = shardParts(even(7), n); return m.size === 7 && [...m.values()].every((k) => Number.isInteger(k) && k >= 1 && k <= n); }));
  const five = path.join(tmp, "list-five.json");
  fs.writeFileSync(five, JSON.stringify(["p1", "p2", "p3", "p4", "p5"].map((n) => ({ name: n, file: fake("shard-" + n, passSrc(n)) }))));
  const listed = (r: Run): string[] => lines(r.out).filter(Boolean).map((l) => l.split(/\s+/)[0] ?? "");
  const half1 = listed(runner(["--shard=1/2", "--list"], { DT_RUN_SUITES_LIST: five })), half2 = listed(runner(["--shard=2/2", "--list"], { DT_RUN_SUITES_LIST: five }));
  check(`[shard] --shard=1/2 --list and --shard=2/2 --list name every suite once between them (${half1.join(" ")} | ${half2.join(" ")})`, half1.length === 3 && half2.length === 2 && [...half1, ...half2].sort().join() === "p1,p2,p3,p4,p5");
  fs.rmSync(LOG, { force: true });
  const part = runner(["--shard=2/2"], { DT_RUN_SUITES_LIST: five });
  check("[shard] a run of one part starts only its suites, lists only them in the SUMMARY, exits 0, and says it is not the whole run",
    part.status === 0 && lines(read(LOG)).filter((l) => l.startsWith("start ")).map((l) => l.slice(6)).join() === half2.join() && /2 suites: 2 passed, 0 FAILED/.test(part.out) && half1.every((n) => !new RegExp(`^${n}\\s`, "m").test(summaryOf(part.out)))
    && /^--shard=2\/2: ran 2 of the 5 suites — this is NOT the whole run: the other 1 part run the rest$/m.test(part.out));
  check("[shard] names pick first, then the part: `p1 p2 p3 --shard=1/3` and its two siblings cover p1, p2, p3 once", [1, 2, 3].flatMap((k) => listed(runner(["p1", "p2", "p3", `--shard=${k}/3`, "--list"], { DT_RUN_SUITES_LIST: five }))).sort().join() === "p1,p2,p3");
  check("[shard] with --fast the part is of what --fast leaves: the slow suites stay `not run`, the --fast line is still last", (() => {
    const r = runner(["--fast", "--shard=1/2"], { DT_RUN_SUITES_LIST: fastList });
    return r.status === 0 && /1 passed, 0 FAILED, 0 skipped, 4 not run/.test(r.out) && /^--shard=1\/2: ran 1 of the 2 suites/m.test(r.out) && (lines(r.out.trimEnd()).pop() ?? "").startsWith("--fast:");
  })());
  check("[shard] a part with no suite in it is exit 2, not a green 0 (5 suites, part 6 of 6)", (() => { const r = runner(["--shard=6/6"], { DT_RUN_SUITES_LIST: five }); return r.status === 2 && /nothing to run — part 6 of 6 is empty/.test(r.err) && !/^=== /m.test(r.out); })());
  check("[shard] --shard=0/2, 3/2, 1/0, x, 1 and 1/2/3 are usage errors (exit 2)", ["0/2", "3/2", "1/0", "x", "1", "1/2/3", ""].every((v) => { const r = runner([`--shard=${v}`], { DT_RUN_SUITES_LIST: five }); return r.status === 2 && /--shard takes k\/n/.test(r.err) && !/^=== /m.test(r.out); }));

  // CI's jobs are a plan (test/ci-plan.ts) the workflow's `plan` job prints and its `test` job takes as its matrix. A full run
  // (main, a labelled pull request, one that changes OS-dependent code) has every suite exactly once on the primary machine —
  // the quick ones in SHARDS parts, the ones --fast leaves out as jobs of their own — and the quick suites once more on
  // Windows, on macOS and on the oldest Bun. A pull request leaves out macOS and the oldest Bun; one that changes documents
  // only runs the quick suites on the primary machine. Every job blocks: `test result` needs the plan and the matrix.
  console.log("\nrun-suites — CI's plan:");
  const REPO = path.join(testDir, "..");
  const wf = read(path.join(testDir, "..", ".github", "workflows", "test.yml"));
  const pkgText = read(path.join(testDir, "..", "package.json"));
  const oldest = oldestBunOf(pkgText);
  const planOf = (event: string, files: string[] | null, labels: string[] = []): Plan => ciPlan({ event, labels, files, oldestBun: oldest });
  const partsArgs = Array.from({ length: SHARDS }, (_, i) => `--fast --shard=${i + 1}/${SHARDS}`);
  const legOf = (p: Plan, leg: string): Job[] => p.include.filter((j) => j.leg === leg);
  const quickOn = (p: Plan, leg: string, os: string | undefined, bun: string | undefined): boolean => { const js = legOf(p, leg); return js.length === SHARDS && js.map((j) => j.suites).join("|") === partsArgs.join("|") && js.every((j) => j.os === os && j.bun === bun); };
  const e2eOf = (p: Plan): string[] => p.include.filter((j) => !j.suites.includes("--fast")).flatMap((j) => j.suites.split(" "));
  const legsOf = (p: Plan): string => [...new Set(p.include.map((j) => j.leg))].join();
  const full = planOf("push", null), prPlan = planOf("pull_request", ["bridge/src/commands.ts", "README.md"]), docsPlan = planOf("pull_request", ["README.md", "docs/setup.md"]);
  check(`[ci] the oldest Bun is package.json's engines.bun (${oldest})`, /^\d+\.\d+\.\d+$/.test(oldest) && pkgText.includes(`"bun": ">=${oldest}"`));
  check(`[ci] a push runs everything: ${SHARDS} parts of the quick suites on the primary machine, Windows, macOS and Bun ${oldest}, and the e2e jobs (${full.include.length} jobs)`, full.tier === "full" && SHARDS >= 2
    && quickOn(full, "fast", undefined, undefined) && quickOn(full, "fast-windows", "windows-latest", undefined) && quickOn(full, "fast-macos", "macos-15", undefined) && quickOn(full, `fast-bun-${oldest}`, undefined, oldest)
    && full.include.length === 4 * SHARDS + E2E_JOBS.length);
  check("[ci] the jobs that name their suites are on the primary Bun and OS and name exactly the suites --fast leaves out, each once (no suite dropped from CI, none run twice)",
    full.include.filter((j) => !j.suites.includes("--fast")).every((j) => j.os === undefined && j.bun === undefined && !/(^| )-/.test(j.suites)) && e2eOf(full).length === SLOW.length && [...e2eOf(full)].sort().join() === [...SLOW].sort().join());
  check("[ci] every job has its own name, and the repo checks ride on one: part 1 of the primary quick suites", new Set(full.include.map((j) => j.name)).size === full.include.length && full.include.filter((j) => j.checks === true).map((j) => j.name).join() === `fast 1/${SHARDS}`);
  check("[ci] a pull request runs the primary machine in full (quick parts + e2e jobs) and Windows — not macOS, not the oldest Bun", prPlan.tier === "pull-request" && legsOf(prPlan) === ["fast", ...E2E_JOBS.map((j) => j.leg), "fast-windows"].join()
    && quickOn(prPlan, "fast", undefined, undefined) && quickOn(prPlan, "fast-windows", "windows-latest", undefined) && [...e2eOf(prPlan)].sort().join() === [...SLOW].sort().join() && prPlan.include.every((j) => j.os !== "macos-15" && j.bun === undefined));
  check(`[ci] …with the ${FULL_LABEL} label, or a change to a FULL_PATHS file or directory, it runs everything`, [planOf("pull_request", ["README.md"], ["x", FULL_LABEL]), planOf("pull_request", ["a.ts", "design-to-code/proc.ts"]), planOf("pull_request", [".github/workflows/audit.yml"]),
    planOf("pull_request", ["bun.lock"]), planOf("pull_request", ["test/spawn-stress/stress.ts"])].every((p) => p.tier === "full" && p.include.length === full.include.length) && planOf("pull_request", ["design-to-code/proc.test.ts", "x/package.json"]).tier === "pull-request");
  check("[ci] …a pull request whose changed files could not be read (null, or none) runs everything, as does any event that is not a pull request", [planOf("pull_request", null), planOf("pull_request", []), planOf("workflow_dispatch", ["README.md"]), planOf("", null)].every((p) => p.tier === "full"));
  check("[ci] a pull request that changes documents only runs the quick suites on the primary machine alone (the lints and doc guards are among them)", docsPlan.tier === "docs" && legsOf(docsPlan) === "fast" && quickOn(docsPlan, "fast", undefined, undefined));
  check("[ci] …a document is a Markdown file outside claude-plugin/ (a skill is the product): one other file, or a skill, and it is an ordinary pull request", isDoc("docs/a/B.MD") && !isDoc("claude-plugin/skills/help/SKILL.md") && !isDoc("docs/x.png")
    && planOf("pull_request", ["README.md", "claude-plugin/skills/help/SKILL.md"]).tier === "pull-request" && planOf("pull_request", ["README.md", "test/x.test.ts"]).tier === "pull-request");
  // FULL_PATHS is held to the sources: a file that asks which OS it runs on behaves differently on macOS, so a change to it runs macOS
  const srcFiles = ["bridge/src", "design-to-code", "figma-plugin/src", "claude-plugin"].flatMap((d) => fs.readdirSync(path.join(REPO, d)).filter((f) => f.endsWith(".ts")).map((f) => `${d}/${f}`));
  const osAware = srcFiles.filter((f) => /process\.platform|os\.platform\(\)|"darwin"/.test(read(path.join(REPO, f))));
  const unlisted = osAware.filter((f) => !isFullPath(f));
  check(`[ci] every source file that asks which OS it is on is in FULL_PATHS (${osAware.length} files)${unlisted.length ? " — add " + unlisted.join(", ") : ""}`, osAware.length >= 10 && unlisted.length === 0);
  const gone = FULL_PATHS.filter((p) => !fs.existsSync(path.join(REPO, p)));
  check(`[ci] every FULL_PATHS entry exists (a renamed file would silently stop running macOS)${gone.length ? " — " + gone.join(", ") : ""}`, gone.length === 0);
  check("[ci] ci-plan.ts imports only Node's own modules (the plan job runs it with no install)", [...read(path.join(testDir, "ci-plan.ts")).matchAll(/^import .* from "(.+)";$/gm)].every((m) => (m[1] ?? "").startsWith("node:")));
  // the plan script itself: a pull request's files come from git (HEAD^1..HEAD); a push reads none
  const planRun = (env: Record<string, string>): { status: number | null; out: string; matrix: { include?: Job[] } } => {
    const outFile = path.join(tmp, `gh-output-${Object.values(env).join("-").replace(/\W+/g, "_")}`);
    fs.rmSync(outFile, { force: true });
    const r = runSync(process.execPath, ["--no-install", "--no-env-file", path.join(testDir, "ci-plan.ts")], { cwd: REPO, timeoutMs: 30_000, env: { ...process.env, GITHUB_OUTPUT: outFile, CI_LABELS: "[]", ...env } });
    const m = /^matrix=(.+)$/m.exec(read(outFile))?.[1];
    return { status: r.status, out: r.stdout, matrix: m ? JSON.parse(m) as { include?: Job[] } : {} };
  };
  const pushRun = planRun({ CI_EVENT: "push" }), labelRun = planRun({ CI_EVENT: "pull_request", CI_LABELS: JSON.stringify([FULL_LABEL]) });
  check("[ci] `bun test/ci-plan.ts` writes `matrix={\"include\":[…]}` to $GITHUB_OUTPUT and says which plan and why: a push, and a labelled pull request, get every job",
    [pushRun, labelRun].every((r) => r.status === 0 && /^ci-plan: full — /m.test(r.out) && JSON.stringify(r.matrix.include) === JSON.stringify(full.include)));

  // the workflow takes the plan as it is
  check("[ci] the workflow's `plan` job runs test/ci-plan.ts on a checkout two commits deep, with the event and the labels in its environment, and hands on its matrix",
    /^ {6}matrix: \$\{\{ steps\.plan\.outputs\.matrix \}\}$/m.test(wf) && /^ {10}fetch-depth: 2$/m.test(wf) && /^ {10}CI_EVENT: \$\{\{ github\.event_name \}\}$/m.test(wf) && /^ {10}CI_LABELS: \$\{\{ toJSON\(github\.event\.pull_request\.labels\.\*\.name\) \}\}$/m.test(wf)
    && /^ {8}run: bun --no-install --no-env-file test\/ci-plan\.ts$/m.test(wf));
  check("[ci] the `test` job's matrix is the plan's, whole (`fromJSON(needs.plan.outputs.matrix)`), and it names no leg or suite of its own", /^ {6}matrix: \$\{\{ fromJSON\(needs\.plan\.outputs\.matrix\) \}\}$/m.test(wf) && !/^\s+(include|suites|leg|shard):/m.test(wf));
  check("[ci] the Test step runs the runner with the job's arguments in DT_SUITE_ARGS (not pasted into the command line)", /^ {10}DT_SUITE_ARGS: \$\{\{ matrix\.suites \}\}\n {8}run: bun test\/run-suites\.ts$/m.test(wf) && [...wf.matchAll(/run-suites\.ts/g)].length === 1 && !/run:.*\$\{\{ matrix\./.test(wf));
  check("[ci] DT_SUITE_ARGS adds its arguments to the command line's, and does not reach the suites", (() => {
    const r = runner(["--list"], { DT_RUN_SUITES_LIST: five, DT_SUITE_ARGS: " p2  --shard=1/1 " });
    const leak = path.join(tmp, "list-leak.json");
    fs.writeFileSync(leak, JSON.stringify([{ name: "leak", file: fake("leak", `console.log("ARGS=" + (process.env.DT_SUITE_ARGS ?? "none")); console.log("\\n1/1 checks passed");`) }]));
    const l = runner([], { DT_RUN_SUITES_LIST: leak, DT_SUITE_ARGS: "leak" });
    return r.status === 0 && listed(r).join() === "p2" && l.status === 0 && /^ARGS=none$/m.test(l.out);
  })());
  check("[ci] no job runs two suites at once: the workflow passes no --jobs and sets no DT_SUITE_JOBS, and no plan job's arguments do", !/--jobs|DT_SUITE_JOBS/.test(wf) && full.include.every((j) => !j.suites.includes("--jobs")));
  check("[ci] the job runs on its `os:` (else the pinned Ubuntu image), on its `bun:` (else the pinned one), and the repo checks on the job the plan marks",
    /^ {4}runs-on: \$\{\{ matrix\.os \|\| 'ubuntu-24\.04' \}\}$/m.test(wf) && /^ {10}bun-version: \$\{\{ matrix\.bun \}\}$/m.test(wf) && [...wf.matchAll(/^ {8}if: (.*matrix\..+)$/gm)].map((m) => m[1]).join("|") === "matrix.checks|matrix.checks|matrix.checks");
  check("[ci] every job blocks: no continue-on-error (a failed continue-on-error job is a success to `needs`), and `test result` fails unless the plan and the matrix both succeeded",
    !/continue-on-error|allow-failure/.test(wf) && /^ {4}needs: \[plan, test\]$/m.test(wf) && /^ {8}if: needs\.plan\.result != 'success' \|\| needs\.test\.result != 'success'$/m.test(wf));
  check("[ci] every test job ends after 20 min (a hung suite must not hold it for the 6 h default)", /^ {4}timeout-minutes: 20$/m.test(wf) && !/matrix\.timeout/.test(wf));
  const N = SHARDS;
  const realParts = Array.from({ length: N }, (_, i) => listed(runner(["--fast", `--shard=${i + 1}/${N}`, "--list"], {})));
  check(`[ci] the real \`--fast --shard=k/${N} --list\` for k = 1…${N} name every quick suite exactly once between them, and every part has a browser-lane suite and others (${realParts.map((p) => p.length).join(" + ")} suites)`,
    realParts.flat().sort().join() === listed(realFast).sort().join() && realParts.every((p) => p.some((n) => realLanes.get(n) === "browser") && p.some((n) => realLanes.get(n) === "main")));
  // the probe's test switch: the env var only ALLOWS `--behaviour off`, so a suite that sets it for a probe must pass the flag too
  // (or leave the flag to capture-verify-run, which adds it when the env var is set process-wide) — else every probe runs the
  // behaviour checks it meant to skip
  const half = fs.readdirSync(testDir).filter((f) => f.endsWith(".ts") && f !== "run-suites.test.ts").filter((f) => { const t = read(path.join(testDir, f)); return /\[BEHAVIOUR_OFF_ENV\]: "1"/.test(t) && !/"--behaviour", "off"/.test(t); });
  check(`[probe switch] every suite that gives a probe the behaviour-off env var also passes \`--behaviour off\`${half.length ? " — " + half.join(", ") : ""}`, half.length === 0);

  const mirror = path.join(tmp, "mirror");
  fs.mkdirSync(mirror);
  for (const f of onDisk) fs.writeFileSync(path.join(mirror, f), "");
  const guardEnv = { DT_RUN_SUITES_DIR: mirror };
  check("control: a directory holding exactly the listed files passes the guard", runner(["--list"], guardEnv).status === 0);
  fs.writeFileSync(path.join(mirror, "zz-forgotten.test.ts"), "");
  const stray = runner(["--list"], guardEnv);
  check("a test/*.test.ts that is not in SUITES fails the runner (exit 1) and is named", stray.status === 1 && /zz-forgotten\.test\.ts exists but is not in SUITES/.test(stray.err));
  fs.rmSync(path.join(mirror, "zz-forgotten.test.ts"));
  fs.rmSync(path.join(mirror, "mcp-smoke.test.ts"));
  const missing = runner(["--list"], guardEnv);
  check("a SUITES file that does not exist fails the runner (exit 1) and is named", missing.status === 1 && /lists mcp-smoke\.test\.ts but .* does not exist/.test(missing.err));
  const guardNoRun = runner(["zz-nothing"], guardEnv);
  check("the guard also stops a real run (not only --list): exit 1 before any suite starts", guardNoRun.status === 1 && !/^=== /m.test(guardNoRun.out));

  // ---- test/pool.ts: limit(), poolSize() and runNode() (each async check is raced against 2 s so a regression fails instead of hanging)
  console.log("\nrun-suites — test/pool.ts:");
  const within = async <T, F>(p: Promise<T>, fallback: F): Promise<T | F> => { let t: NodeJS.Timeout | undefined; try { return await Promise.race([p, new Promise<F>((r) => { t = setTimeout(() => r(fallback), 2000); })]); } finally { clearTimeout(t); } };
  const TIMED_OUT = Symbol("timed out");
  {
    const q = limit(1);
    const thrown = q((): Promise<string> => { throw new Error("sync boom"); });
    const next = q(async () => "second ran");
    const t = await within(thrown.then(() => "resolved", (e: unknown) => (e instanceof Error ? e.message : "rejected")), "timed out");
    const n = await within(next, "timed out");
    check("[pool] a task that throws synchronously rejects its own promise (not an uncaught throw out of limit())", t === "sync boom");
    check("[pool] …and releases its slot: the next queued task still runs", n === "second ran");
  }
  {
    const N = 3;
    const q = limit(N);
    let live = 0, peak = 0;
    const work = (): Promise<number> => q(async () => { live++; peak = Math.max(peak, live); await sleep(15); live--; return 1; });
    const all = await within(Promise.all(Array.from({ length: 10 }, work)), TIMED_OUT);
    check(`[pool] limit(${N}): ten tasks all finish and never more than ${N} run at once (peak ${peak})`, all !== TIMED_OUT && all.length === 10 && peak >= 2 && peak <= N);
    const order: number[] = [];
    const q1 = limit(1);
    const o = await within(Promise.all([1, 2, 3, 4].map((i) => q1(async () => { order.push(i); }))), TIMED_OUT);
    check("[pool] tasks start in the order they were queued", o !== TIMED_OUT && order.join(",") === "1,2,3,4");
  }
  {
    const warned: string[] = [];
    const ps = (env: NodeJS.ProcessEnv, cores = 8): number => poolSize(env, cores, (m) => { warned.push(m); });
    check("[pool] poolSize: DT_E2E_POOL in 1-8 is used as given, no warning", ps({ DT_E2E_POOL: "1" }) === 1 && ps({ DT_E2E_POOL: "6", CI: "true" }) === 6 && ps({ DT_E2E_POOL: "8" }) === 8 && warned.length === 0);
    check("[pool] poolSize: DT_E2E_POOL above 8 is clamped to 8 with a warning", (() => { const w = warned.length; return ps({ DT_E2E_POOL: "64" }) === 8 && warned.length === w + 1 && /DT_E2E_POOL=64/.test(warned[w] ?? ""); })());
    check("[pool] poolSize: DT_E2E_POOL of 0 or below is clamped to 1 with a warning", (() => { const w = warned.length; return ps({ DT_E2E_POOL: "0" }) === 1 && ps({ DT_E2E_POOL: "-3" }) === 1 && warned.length === w + 2; })());
    check("[pool] poolSize: a non-integer DT_E2E_POOL warns and falls back to the default (cores/2 clamped 2-4; 2 under CI)", (() => {
      const w = warned.length;
      const got = [ps({ DT_E2E_POOL: "abc" }), ps({ DT_E2E_POOL: "2.5" }), ps({ DT_E2E_POOL: "abc", CI: "true" })];
      return got.join(",") === "4,4,2" && warned.length === w + 3 && /"abc"/.test(warned[w] ?? "");
    })());
    check("[pool] poolSize: an empty DT_E2E_POOL is unset (no warning)", (() => { const w = warned.length; return ps({ DT_E2E_POOL: "" }) === 4 && warned.length === w; })());
    check("[pool] poolSize: CI counts as set for any value but \"\", \"0\" and \"false\" (CI=1 and CI=yes give 2)", ps({ CI: "true" }) === 2 && ps({ CI: "1" }) === 2 && ps({ CI: "yes" }) === 2 && ps({ CI: "" }) === 4 && ps({ CI: "0" }) === 4 && ps({ CI: "false" }) === 4);
    check("[pool] poolSize: without CI it is half the cores clamped to 2-4", ps({}, 2) === 2 && ps({}, 6) === 3 && ps({}, 64) === 4 && ps({}, 1) === 2);
  }
  // runNode: the shared async spawn of the e2e suites (a tiny `bun -e` — runNode runs this bun, whatever its name says — no port)
  {
    const r = await within(runNode(tmp, "-e", ["console.log('out'); console.error('err'); process.exit(3)"]), TIMED_OUT);
    check("[pool] runNode: resolves the exit status and both captured streams, not killed, with a spawn → close time", r !== TIMED_OUT && r.status === 3 && r.stdout === "out\n" && r.stderr === "err\n" && !r.killed && r.ms >= 0);
    const cwd = await within(runNode(tmp, "-e", ["process.stdout.write(process.cwd())"]), TIMED_OUT);
    check("[pool] runNode: runs in the given cwd", cwd !== TIMED_OUT && fs.realpathSync(cwd.stdout) === fs.realpathSync(tmp));
    const missing = await within(runNode(path.join(tmp, "no-such-dir"), "-e", ["0"]), TIMED_OUT);
    check("[pool] runNode: a spawn that fails asynchronously (missing cwd) resolves status null with `spawn failed:` in stderr — never rejects or hangs", missing !== TIMED_OUT && missing.status === null && /spawn failed: /.test(missing.stderr) && !missing.killed);
    const sync = await within(runNode(tmp, "-e", ["bad\0arg"]), TIMED_OUT);
    check("[pool] runNode: a spawn that throws synchronously (NUL in an argument) resolves status null with `spawn failed:` in stderr", sync !== TIMED_OUT && sync.status === null && /^spawn failed: /.test(sync.stderr) && sync.stdout === "");
    const hung = await within(runNode(tmp, "-e", ["setTimeout(() => {}, 30000)"], 200), TIMED_OUT);
    check("[pool] runNode: killAfterMs kills a run that has not exited and reports killed (status null) with its whole tree (treeKilled)", hung !== TIMED_OUT && hung.killed && hung.treeKilled && hung.status === null && hung.ms < 10_000);
    // a descendant of the killed run goes with it: the child starts a grandchild and prints its pid, then both hang
    const tree = await within(runNode(tmp, "-e", ["const g = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' }); console.log(g.pid); setTimeout(() => {}, 30000)"], 1500), TIMED_OUT);
    const gpid = tree === TIMED_OUT ? 0 : Number(tree.stdout.trim());
    const alive = async (): Promise<boolean> => {
      for (let i = 0; i < 50; i++) {
        try { process.kill(gpid, 0); } catch (e) { return e instanceof Error && "code" in e && e.code === "EPERM"; }
        await new Promise((r) => setTimeout(r, 100));
      }
      return true;
    };
    check("[pool] runNode: killAfterMs also ends the processes the run started (its grandchild is gone)", tree !== TIMED_OUT && tree.killed && tree.treeKilled && gpid > 0 && !(await alive()));
    // each branch on any OS, never a live kill: a stand-in host records every taskkill argv and every signal (as ["kill", pid,
    // signal]) — taskkill answers as told; a stand-in child records its kills
    const win = (answer: { error?: Error; status: number | null }, calls: string[][]): KillHost =>
      ({ platform: "win32", taskkill: (args) => { calls.push(args); return answer; }, kill: (pid, s) => { calls.push(["kill", String(pid), s]); } });
    const linux = (calls: string[][]): KillHost =>
      ({ platform: "linux", taskkill: (args) => { calls.push(args); return { status: 0 }; }, kill: (pid, s) => { calls.push(["kill", String(pid), s]); } });
    const killsOf = (host: KillHost, { pid }: { pid: number | undefined } = { pid: 4242 }): { kills: string[]; tree: boolean } => {
      const kills: string[] = [];
      const tree = killTree({ pid, kill: (s) => { kills.push(s); return true; } }, host);
      return { kills, tree };
    };
    const okCalls: string[][] = [], errCalls: string[][] = [], failCalls: string[][] = [], fail1Calls: string[][] = [];
    const ok = killsOf(win({ status: 0 }, okCalls));
    check(`[pool] killTree on Windows: one taskkill with argv exactly /T /F /PID <pid>, nothing else killed, returns true (saw ${JSON.stringify(okCalls)}, kills ${JSON.stringify(ok.kills)})`,
      JSON.stringify(okCalls) === JSON.stringify([["/T", "/F", "/PID", "4242"]]) && ok.kills.length === 0 && ok.tree);
    const err = killsOf(win({ error: new Error("spawnSync taskkill ETIMEDOUT"), status: null }, errCalls));
    check(`[pool] killTree on Windows: a taskkill that does not start or times out (spawnSync's error) falls back to SIGKILL of the child and returns false (saw kills ${JSON.stringify(err.kills)})`,
      errCalls.length === 1 && err.kills.join(",") === "SIGKILL" && !err.tree);
    const fail = killsOf(win({ status: 128 }, failCalls)), fail1 = killsOf(win({ status: 1 }, fail1Calls));
    check(`[pool] killTree on Windows: a taskkill that exits non-zero (128, 1) falls back to SIGKILL of the child and returns false (saw kills ${JSON.stringify([fail.kills, fail1.kills])})`,
      failCalls.length === 1 && fail1Calls.length === 1 && fail.kills.join(",") === "SIGKILL" && fail1.kills.join(",") === "SIGKILL" && !fail.tree && !fail1.tree);
    const noPidCalls: string[][] = [];
    const noPid = killsOf(win({ status: 0 }, noPidCalls), { pid: undefined });
    check("[pool] killTree: a child without a pid gets SIGKILL, no taskkill, returns false", noPidCalls.length === 0 && noPid.kills.join(",") === "SIGKILL" && !noPid.tree);
    // a pid below 2 is refused before any kill (POSIX: -0 is this process's own group, -1 every process) — stand-in hosts only
    const lowCalls: string[][] = [];
    const low = [0, 1].flatMap((pid) => [killPidTree(pid, win({ status: 0 }, lowCalls)), killPidTree(pid, linux(lowCalls))]);
    check(`[pool] killPidTree: pid 0 and pid 1 are false at once — no taskkill, no signal, on Windows or POSIX (saw ${JSON.stringify(lowCalls)})`,
      low.every((b) => !b) && lowCalls.length === 0);
    const posixCalls: string[][] = [];
    const posixTree = killPidTree(4242, linux(posixCalls));
    check(`[pool] killPidTree on POSIX: SIGKILL to the process group (-pid), no taskkill, returns true (saw ${JSON.stringify(posixCalls)})`,
      posixTree && JSON.stringify(posixCalls) === JSON.stringify([["kill", "-4242", "SIGKILL"]]));
    // the freeze e2e's cleanup after a killed run: on Windows only when runNode's tree kill failed (the browser's pid may be reused)
    const browserCalls = (r: { killed: boolean; treeKilled: boolean }, host: (calls: string[][]) => KillHost = (c) => win({ status: 0 }, c)): string[][] => {
      const calls: string[][] = [];
      killBrowsers(r, [101, 202], host(calls));
      return calls;
    };
    const after = browserCalls({ killed: true, treeKilled: false });
    check(`[pool] killBrowsers on Windows, the run's tree kill failed: taskkill /T /F /PID for each browser pid (saw ${JSON.stringify(after)})`,
      JSON.stringify(after) === JSON.stringify([["/T", "/F", "/PID", "101"], ["/T", "/F", "/PID", "202"]]));
    const done = browserCalls({ killed: true, treeKilled: true }), notKilled = browserCalls({ killed: false, treeKilled: false });
    check(`[pool] killBrowsers on Windows: nothing after a tree kill that worked (the browser went with it), nothing for a run not killed (saw ${JSON.stringify([done, notKilled])})`,
      done.length === 0 && notKilled.length === 0);
    // POSIX: the browser leads its own process group, which the run's group kill never reaches — always cleaned up after a kill
    const posixAfter = browserCalls({ killed: true, treeKilled: true }, linux), posixNotKilled = browserCalls({ killed: false, treeKilled: false }, linux);
    check(`[pool] killBrowsers on POSIX, a killed run (its tree kill worked): SIGKILL to each browser's group, -101 and -202; nothing for a run not killed (saw ${JSON.stringify([posixAfter, posixNotKilled])})`,
      JSON.stringify(posixAfter) === JSON.stringify([["kill", "-101", "SIGKILL"], ["kill", "-202", "SIGKILL"]]) && posixNotKilled.length === 0);

    // killChildTree / childPids (a probe's browser) on a stand-in host: every command, signal and taskkill recorded; a
    // command answers as told (TIMEOUT: spawnSync's error for a run past its cap), the procfs reads come from `proc`
    const SELF = 500;
    const TIMEOUT = { error: Object.assign(new Error("spawnSync pgrep ETIMEDOUT"), { code: "ETIMEDOUT" }), status: null, stdout: "" };
    const MISSING = { error: Object.assign(new Error("spawnSync pgrep ENOENT"), { code: "ENOENT" }), status: null, stdout: "" };
    type Answer = { error?: Error; status: number | null; stdout: string };
    const proc = (o: { platform: NodeJS.Platform; calls: string[][]; run?: Record<string, Answer>; stats?: Record<string, string> | null;
      alive?: Set<number>; groups?: Set<number> }): ProcHost => ({
      platform: o.platform, self: SELF,
      taskkill: (args) => { o.calls.push(["taskkill", ...args]); return { status: 0 }; },
      kill: (pid, s) => {
        o.calls.push(["kill", String(pid), s]);
        if (pid < 0 ? !(o.groups ?? new Set()).has(-pid) : !(o.alive ?? new Set()).has(pid)) throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
      },
      readdir: (dir) => { if (dir !== "/proc" || !o.stats) throw new Error(`ENOENT ${dir}`); return ["self", "1", ...Object.keys(o.stats)]; },
      readFile: (file) => { const s = /^\/proc\/(\d+)\/stat$/.exec(file)?.[1]; const v = s !== undefined ? o.stats?.[s] : undefined; if (v === undefined) throw new Error(`ENOENT ${file}`); return v; },
      run: (cmd, args, cap) => { o.calls.push([cmd, ...args, `cap=${cap}`]); return o.run?.[cmd] ?? TIMEOUT; },
      exists: (pid) => (o.alive ?? new Set()).has(pid),
    });
    const stat = (pid: number, comm: string, ppid: number): string => `${pid} (${comm}) S ${ppid} ${pid} ${pid} 0 -1 4194560`;
    // Linux: the children come from /proc/<pid>/stat (a command name holding ") (" and spaces still parses) — no command run,
    // so a pgrep/ps past its cap changes nothing
    const linuxCalls: string[][] = [];
    const linuxStats = { "601": stat(601, "headless_shell", SELF), "602": stat(602, "a) (b c", SELF), "603": stat(603, "other", 1) };
    check(`[kill-tree] childPids on Linux: this process's children from a /proc/<pid>/stat scan, no command run (saw ${JSON.stringify(linuxCalls)})`,
      JSON.stringify(childPids(proc({ platform: "linux", calls: linuxCalls, stats: linuxStats }), 2_000)) === "[601,602]" && linuxCalls.length === 0);
    const unknownCalls: string[][] = [];
    await killChildTree(undefined, proc({ platform: "linux", calls: unknownCalls, stats: linuxStats, alive: new Set([601, 602]), groups: new Set([601, 602]) }), { capMs: 2_000 });
    check(`[kill-tree] killChildTree, the browser's pid unknown, Linux with every pgrep/ps past its cap: each child found in /proc gets SIGKILL to its group (saw ${JSON.stringify(unknownCalls)})`,
      JSON.stringify(unknownCalls) === JSON.stringify([["kill", "-601", "SIGKILL"], ["kill", "-602", "SIGKILL"]]));
    // elsewhere: pgrep -P (a ps only when pgrep is missing; a pgrep past its cap is no list, not a slower ps)
    const pgCalls: string[][] = [], psCalls: string[][] = [], capCalls: string[][] = [];
    const viaPgrep = childPids(proc({ platform: "darwin", calls: pgCalls, run: { pgrep: { status: 0, stdout: "701\n702\n" } } }), 2_000);
    const viaPs = childPids(proc({ platform: "darwin", calls: psCalls, run: { pgrep: MISSING, ps: { status: 0, stdout: `  701   ${SELF}\n  9 ${SELF}0\n 702 1\n` } } }), 2_000);
    const capped = childPids(proc({ platform: "darwin", calls: capCalls }), 2_000);
    check(`[kill-tree] childPids on macOS: pgrep -P <self> capped (no ps); ps -A -o pid=,ppid= only when pgrep is missing; a pgrep past its cap → null, no ps (saw ${JSON.stringify([pgCalls, psCalls, capCalls])})`,
      JSON.stringify(viaPgrep) === "[701,702]" && JSON.stringify(pgCalls) === JSON.stringify([["pgrep", "-P", String(SELF), "cap=2000"]])
      && JSON.stringify(viaPs) === "[701]" && JSON.stringify(psCalls[1]) === JSON.stringify(["ps", "-A", "-o", "pid=,ppid=", "cap=2000"])
      && capped === null && capCalls.length === 1);
    // the browser's pid known: its group gets SIGKILL with no command run, however slow ps/pgrep are
    const knownCalls: string[][] = [];
    await killChildTree(4242, proc({ platform: "darwin", calls: knownCalls, alive: new Set([4242]), groups: new Set([4242]) }), { capMs: 2_000 });
    check(`[kill-tree] killChildTree, the browser's pid known, pgrep/ps past their cap: SIGKILL to its group, no command run (saw ${JSON.stringify(knownCalls)})`,
      JSON.stringify(knownCalls) === JSON.stringify([["kill", "-4242", "SIGKILL"]]));
    // known, already gone with no group left: nothing more (no listing, nothing killed alone); still running but leading no
    // group (a wrapper's child): this process's children are ended instead
    const goneCalls: string[][] = [], wrapCalls: string[][] = [];
    await killChildTree(4242, proc({ platform: "darwin", calls: goneCalls }), { capMs: 2_000 });
    await killChildTree(4242, proc({ platform: "darwin", calls: wrapCalls, alive: new Set([4242, 801]), groups: new Set([801]), run: { pgrep: { status: 0, stdout: "801\n" } } }), { capMs: 2_000 });
    check(`[kill-tree] killChildTree, pid known: gone with no group → nothing more; running but no group leader → each child's group (saw ${JSON.stringify([goneCalls, wrapCalls])})`,
      JSON.stringify(goneCalls) === JSON.stringify([["kill", "-4242", "SIGKILL"]])
      && JSON.stringify(wrapCalls) === JSON.stringify([["kill", "-4242", "SIGKILL"], ["pgrep", "-P", String(SELF), "cap=2000"], ["kill", "-801", "SIGKILL"]]));
    // Windows: taskkill /T /F /PID <pid> while it exists — nothing for a pid that has gone (it may be reused), an unknown one, or pid 1
    const winCalls: string[][] = [], winGone: string[][] = [], winUnknown: string[][] = [];
    await killChildTree(4242, proc({ platform: "win32", calls: winCalls, alive: new Set([4242]) }), { capMs: 2_000 });
    await killChildTree(4242, proc({ platform: "win32", calls: winGone }), { capMs: 2_000 });
    await killChildTree(undefined, proc({ platform: "win32", calls: winUnknown, alive: new Set([1]) }), { capMs: 2_000 });
    await killChildTree(1, proc({ platform: "win32", calls: winUnknown, alive: new Set([1]) }), { capMs: 2_000 });
    check(`[kill-tree] killChildTree on Windows: one taskkill /T /F /PID <pid> of a running browser; nothing for one gone, unknown, or pid 1 (saw ${JSON.stringify([winCalls, winGone, winUnknown])})`,
      JSON.stringify(winCalls) === JSON.stringify([["taskkill", "/T", "/F", "/PID", "4242"]]) && winGone.length === 0 && winUnknown.length === 0);
    // `exited` (this process has seen the child exit): Windows runs no taskkill though the pid exists (another process may
    // hold it now); POSIX still signals the group, which outlives its leader while any member lives
    const winExited: string[][] = [], posixExited: string[][] = [];
    await killChildTree(4242, proc({ platform: "win32", calls: winExited, alive: new Set([4242]) }), { capMs: 2_000, exited: true });
    await killChildTree(4242, proc({ platform: "darwin", calls: posixExited, groups: new Set([4242]) }), { capMs: 2_000, exited: true });
    check(`[kill-tree] killChildTree, the child seen to exit: Windows → no taskkill though the pid exists; POSIX → SIGKILL to its group still (saw ${JSON.stringify([winExited, posixExited])})`,
      winExited.length === 0 && JSON.stringify(posixExited) === JSON.stringify([["kill", "-4242", "SIGKILL"]]));
    // the grace: a browser that goes on its own within it is not killed (Windows: no taskkill); one that does not is, after it
    const going = new Set([4242]);
    const graceCalls: string[][] = [];
    setTimeout(() => going.delete(4242), 120);
    const g0 = Date.now();
    await killChildTree(4242, proc({ platform: "win32", calls: graceCalls, alive: going }), { capMs: 2_000, graceMs: 2_000 });
    const goneIn = Date.now() - g0;
    const stuckCalls: string[][] = [];
    const s0 = Date.now();
    await killChildTree(4242, proc({ platform: "win32", calls: stuckCalls, alive: new Set([4242]) }), { capMs: 2_000, graceMs: 300 });
    const stuckIn = Date.now() - s0;
    check(`[kill-tree] killChildTree's grace: a browser gone within it → no taskkill (returned in ${goneIn} ms); one still running → taskkill after the grace (${stuckIn} ms, saw ${JSON.stringify([graceCalls, stuckCalls])})`,
      graceCalls.length === 0 && goneIn < 1_500 && stuckCalls.length === 1 && stuckIn >= 250);
    const quick = await within(runNode(tmp, "-e", ["0"], 20_000), TIMED_OUT);
    check("[pool] runNode: a run that exits before killAfterMs is not killed", quick !== TIMED_OUT && !quick.killed && !quick.treeKilled && quick.status === 0);
    // a variable of this process's own (not PATH: libuv on Windows copies PATH, SYSTEMROOT and a few more into any env missing them)
    process.env.DT_RUNNODE_PARENT_ONLY = "1";
    const env = await within(runNode(tmp, "-e", ["process.stdout.write(String(process.env.X) + String(!!process.env.DT_RUNNODE_PARENT_ONLY))"], 0, { X: "1" }), TIMED_OUT);
    delete process.env.DT_RUNNODE_PARENT_ONLY;
    check(`[pool] runNode: env is the child's WHOLE environment, not added to this one's (X set, this process's DT_RUNNODE_PARENT_ONLY gone; saw ${env === TIMED_OUT ? "a timeout" : JSON.stringify(env.stdout)})`, env !== TIMED_OUT && env.stdout === "1false");
  }

  // ---- parts.ts: a suite's parts, each a process of its own
  {
    const suite = path.join(tmp, "in-parts.ts");
    fs.writeFileSync(suite, `import { check } from ${JSON.stringify(ASSERT_URL)}; import { part, runParts } from ${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "parts.ts")).href)};
part("slow", async () => { await new Promise((r) => { setTimeout(r, 300); }); console.log("slow says"); check("slow", true); });
part("quick", async () => { check("quick", process.argv.length === 3); });
if (process.env.DT_PARTS_BAD) { part("red", async () => { check("red", false); }); part("cut", async () => { check("before", true); process.exit(0); }); part("empty", async () => {}); }
runParts(import.meta.path, () => {});`);
    const run = (args: string[], bad = false) => runSync(process.execPath, [suite, ...args], { cwd: tmp, env: { ...process.env, ...(bad ? { DT_PARTS_BAD: "1" } : {}) }, timeoutMs: 60_000 });
    const good = run([]), one = run(["quick"]), none = run(["nope"]), bad = run([], true);
    check("[parts] every part runs, its output in the order of the parts and its checks counted once", good.status === 0 && good.stdout === "slow says\n  ✓ slow\n  ✓ quick\n\n2/2 checks passed\n");
    check("[parts] one part by name; a name there is none of is an error", one.status === 0 && one.stdout === "  ✓ quick\n\n1/1 checks passed\n" && none.status !== 0 && /no part "nope": slow, quick/.test(none.stderr));
    check("[parts] a failed check, a part that ends before its summary (exit 0 too) and one that checks nothing each fail the suite", bad.status === 1
      && bad.stdout.includes("  ✗ FAIL red\n") && /FAIL the part "cut" ran to its end \(exit 0, no summary\)/.test(bad.stdout) && /FAIL the part "empty" ran to its end/.test(bad.stdout) && bad.stdout.endsWith("\n3/6 checks passed\n"));
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

report();

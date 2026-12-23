# Verify run protocol

How one verify run reports progress, where its files live, and how it treats processes and permissions. The
verify skill, the build-screen skill and the visual-verifier agent all follow this one copy. `<scripts>` below is
the plugin's scripts folder — the skill or agent that sent you here gives its real path.

For the visual-verifier, the plugin's PreToolUse hook (`scripts/verifier-guard.js`) refuses pattern kills,
dependency and browser installs (reinstalls included) and `dangerouslyDisableSandbox` outright, so the rules below
about those are written for the orchestrator and the builder, whose calls no hook checks.

## Contents
- Status: one run, one id
- Waiting on a run
- The run cache
- What writes into the project, and when
- Stage, then publish
- Scratch scripts
- Processes
- Permission denials
- Bounded runs
- When a run ends `blocked` or `failed`

## Status: one run, one id

A pass takes minutes and prints nothing, so the caller cannot tell progress from a hang. Report progress through
the tool, never by hand — the tool stamps `rev`, `at` and the file hashes itself, atomically:

```bash
bun --no-install --no-env-file "<scripts>/verify-screen.js" --status <Layer>__<id> --phase <p> --run <id> [--detail "<one line>"]
```

`<Layer>__<id>` is the verify set's name (a variant's `<Layer>__<id>.<slug>` too), and the set has one status, keyed
by that name in the expectation's directory. `--status` and `--wait` take that name as written, else the
screen's node id or exact layer name, which they resolve to the node's set; a query that names no set is exit 2
with its candidates, and `--status` refuses a node that has only legacy-named sets (exit 2: run
`verify-screen.js --migrate --apply`, then `--status <Layer>__<id>`). A run already open under a legacy name can
still be waited on and ended under that name; `--migrate` renames the set once the run has ended.

Use the run id you were given. Only when you were given none does your first call use `--new-run` instead of `--run`
(it prints `run <id> rev <n>`) — starting a new run while the caller holds an id forks it, and the caller's
`--wait` then ends in exit 5. Without `--run` a call only continues a run that has not ended. A run id is good for ONE pass: each verifier pass and each re-verify round
gets its own new run id. A run that ended (`done`, `failed`, `blocked`) takes no more writes, with or without
`--run <id>` — `--status` and the probe's `--run` both refuse them (exit 2). Nor does `--status` (without
`--new-run`) or the probe's `--run` write your run while the status names ANOTHER run that has not ended (exit 2,
nothing written, naming it and how to wait for it or end it — a probe's own run is named as one, with when and by
which pid it started and whether that probe is gone or past its deadline: nobody waits for it, so the line gives only
the command that ends it, for when no probe is running): a recovery command or a probe run late never writes over
a run started since while that run is open — the probe checks before it starts and again at every status write, so a
run that opens while the page is measured gets no files from it either, nor does a newer run that started and ended
meanwhile: once its `measuring` is recorded, the probe writes nothing more while the status names any other run, in
any phase (exit 2, nothing written). Over a run that had already ended, a `--status` record or the probe's first write
replaces it and says so — a `note  run <id> replaced run <other> (ended at <phase>, <time>)` line, and `replaced` in
your run's status — measure again rather than record an old run after another one. If the id you were given has already
ended, start a new run with `--new-run` and say so. Always give the probe your `--run <id>`: without it the probe
starts a run of its own (build-screen's own loop) and ends it itself, and it refuses (exit 2, nothing started) while
another run of the screen is open — so a builder's probe never writes over a verifier's files mid-run.

Phases, in order: `queued` → `starting` → `renderer-found` → `renderer-ready` → `measuring` → `measured` → `driving` → `done` (or `failed`, or `blocked`)

`renderer-ready` is whatever "ready to capture" means on the stack — dev server answering, simulator booted,
emulator up, test harness compiled. On web the probe writes `measuring` and `measured` itself when it is given
`--run <id>`. `measured` and `done` check the file: `<Layer>__<id>.measured.json` must exist and name the current
expectation (on native, write it before sending `measured`; send `measuring` before the first capture — the two record
which code was measured, and `--compare` refuses a file with none. `--plan <plan.json>` names a plan of another frame). Write `failed` with the reason when you give up, so
the last phase is never left hanging. The status (`designtwin/verify-status@2`) holds `runId`, `rev`, `phase`,
`detail`, `at` and the shas of the expectation, measured and evidence files — and `replaced` (`runId`, `phase`, `at`)
when its record replaced another run that had ended.

## Waiting on a run

```bash
bun --no-install --no-env-file "<scripts>/verify-screen.js" --wait <Layer>__<id> --run <id>
```

Exit 0 done and the measured file matches (and the evidence file, when the run published one), 1 failed or
`blocked` on permissions, 5 timeout or no progress, 6 run cache not accessible; defaults `--timeout 1200` s and
`--stall 300` s. Use it instead of a hand-rolled poll loop: a moving `rev` means work is happening, a `rev` that
has not moved for minutes is a real stall, and `phase` names the step to blame. `--wait` on an id that already
ended returns at once on that run's old `done` — until a later run (a probe without `--run` included) replaces the
status; then it ends in exit 5 — `stalled` once that run's status stops changing for `--stall`, at the latest on
`--timeout`.

A pass legitimately takes far longer inside a build than standalone. Standalone is one capture against finished
code with the renderer often already warm; inside a build it runs once per fix round (render → report deltas →
the builder edits → re-render), each round paying its own cold start, and cold start is the expensive part on
every stack (a simulator boot or a Gradle build more so than a dev server). One observed run took ~25 min inside a
build with two fix rounds and ~3.5 min standalone afterwards. Budget per round, and treat a phase that stops
advancing for minutes as the real hang.

## The run cache

Heartbeats are free: every `--status` call writes the LIVE status in the run cache,
`node_modules/.cache/designtwin-verify/<Layer>__<id>.status.json` (the path is printed), which no dev server watches —
so a status write never touches the page being measured. `done` publishes the final status as
`design/verify/<Layer>__<id>.status.json`, the durable record.

The `node_modules` is the project's own: beside the nearest `package.json` at or above `design/verify` (the
workspace root's in a hoisted monorepo; never past the repo's `.git`), created if missing. With no `package.json`
(or Yarn PnP) the run cache is under the OS temp dir, which sandboxed and unsandboxed commands do not share — run
every `--status`, `--wait`, probe and `--compare` of one run the same way (all sandboxed or all not).

Exit 6 from `--status` or `--wait` means the run cache is not writable (or readable) from where you ran it — the
sandbox's write scope is the current directory and the temp dir — so run from the project root, or allow writes
there; the probe only prints the same as a warning and keeps its exit codes. Status writes of one screen take turns
(a `<Layer>__<id>.status.json.lock` beside the live status, held for the moment of the write; one left by a killed
command is cleared by the next write): a `--status` still waiting on another write after 15 s refuses with exit 1 —
run it again. `--status` and `--wait` resolve
`--dir` (default `design/verify`) against the current directory; from anywhere but the project root pass `--dir`
(an absolute path works).

Never reinstall dependencies (`npm ci`, `npm install`, `bun install`, …) during a verify run: it clears `node_modules/.cache` — the
live status and the staged files with it.

## What writes into the project, and when

Three things write into the project, each with no page of the app open: the probe (`measured.json` and the PNG —
it opens and closes its own browser, and writes only after closing it), `--compare` (the report — the caller runs
it after the verifier hands back), and `done` (the final status and the staged files). Close every page and
browser of the app you opened BEFORE running the probe or `--compare`: the probe measures in its own browser, so
what a write reloads is YOUR page — one still open when the probe or `--compare` writes is reloaded by the dev
server, loses the state you drove it into, and any interaction evidence you record on it afterwards counts that
reload as a document loaded (a `navEvents` the compare will not pass).

Measure the build the user will run. A `vite preview` or static server serves the LAST build: rebuild first, then
measure (an unchanged-but-stale preview measures old code). The probe records the build identity in
`measured.json`, and the report prints it and warns `SAME BUILD SERVED` (never verdict-changing) when the served
build did not change although the code did.

## Stage, then publish

Never write into the project tree while a page of the app is open. A dev server watches the project: on a Vite +
Tailwind v4 app, rewriting a file under `design/` while a Playwright session is connected fully reloads the very
page being measured. Keep everything else the run produces (`<Layer>__<id>.evidence.json`, state PNGs) in the run's
stage dir, `node_modules/.cache/designtwin-verify/stage/<runId>/` (`--status` prints it as `stage` and creates
it), close the browser, then publish in one step:

```bash
bun --no-install --no-env-file "<scripts>/verify-screen.js" --status <Layer>__<id> --phase done --run <id> --publish <stageDir>
```

`done` checks the measured file first, then copies: it refuses (exit 1, nothing copied) when `measured.json` is
missing, was measured against a different expectation, in another run, or is not the file the probe recorded in
this run. `--publish` then copies each staged file into `design/verify/` atomically, and only evidence published in
this run is recorded as this run's. If the project reloads anyway, suggest Vite `server.watch.ignored:
['**/design/**']` or a Tailwind `@source not` for `design/`; these are suggestions, never edits to the project's
config.

## Scratch scripts

A throwaway script written to look at something goes in `node_modules/.cache/designtwin-verify/scratch/`
(project-local, writable from the project root, created on demand) — never under `src/` or `design/`, where the
project's linter, type-checker and dev server pick it up. Delete it when done. Write it (e.g. `scratch/drive.cjs`)
with the Write tool, never a shell heredoc (`cat <<EOF`) or `bun -e`: Claude Code asks for approval of those for a
script holding braces and quotes.

Two allow rules cover this. `Edit(node_modules/.cache/designtwin-verify/**)` lets the Write tool write there (Claude
Code checks file writes against `Edit(...)` rules only, so a `Write(...)` path rule is never consulted; the same tree
holds the staged evidence). `Bash(bun --no-install --no-env-file node_modules/.cache/designtwin-verify/scratch/*)` lets the script run
(started exactly that way: `bun --no-install --no-env-file node_modules/.cache/designtwin-verify/scratch/drive.cjs`).

## Processes

Close only what you opened; stop only a PID you started and recorded. Record the PID when you start a dev server
and stop that one and nothing else — never `pkill -f`, `killall` or any pattern kill: they take down the user's own
servers and editors. Reuse a dev server the user already runs rather than starting a second.

## Permission denials

A permission denial is not a sandbox violation. Never set `dangerouslyDisableSandbox`, and never ask the caller to
approve a bypass (nor the user, when you are the orchestrator). Three kinds:

- *Transient, no verdict* ("… is temporarily unavailable (…), so auto mode cannot determine the safety of …",
  "gave no verdict (timed out, …)", "could not evaluate this action … run with --debug"): wait a few seconds and
  retry the SAME command unchanged, at most twice, doing only read-only work meanwhile.
- *No verdict that retrying will not fix* ("a safety check separate from auto mode blocked this request because of
  earlier conversation content — it isn't about the action itself"): not a decision about the command, but the
  same conversation trips it again — do not retry; finish any other work you can, then stop.
- *A real block* (the classifier names a rule or reason): do not retry or rephrase it, and do not split the command
  to get round it.

Then write status phase `blocked` (detail = the denied command) and hand back "blocked on permissions: done /
remaining", suggesting the user approve it or add a narrow allow rule for `bun --no-install --no-env-file …/verify-probe.js` /
`bun --no-install --no-env-file …/verify-screen.js`, and `Edit(node_modules/.cache/designtwin-verify/**)` plus
`Bash(bun --no-install --no-env-file node_modules/.cache/designtwin-verify/scratch/*)` when a scratch script or staged evidence was denied.

## Bounded runs

The probe stops itself at `--max-time` (default 180000 ms) with exit 4 and nothing written. With `--run` it counts
its own failed attempts (exit 3 or 4) in the run's status (`probeFailures`): the first leaves the phase at
`measuring` and prints `status run <id> measuring — failed probe attempt 1 of 2: …` — after an exit 4 re-run it
once; after an exit 3 (no renderer) ask the user first, and re-run it once in this run after they fix the renderer;
the second ends the run `failed` itself (`status run <id> failed — …`), so the verifier never writes that `failed` —
it reports the navigation log. One re-run, never a loop. After an exit 3 the verifier stops to ask the user and the
run stays open at `measuring`: once the user has fixed the renderer the run resumes with the SAME `--run <id>` (never
`--new-run`; a verifier started again for the answer is handed that id), and that probe is the run's second attempt.
An orchestrator's `--wait <Layer>__<id> --run <id>` may end meanwhile in exit 5 `stalled` (the status has not changed for
`--stall`): that is the user's answer pending, not a hang — relay the question if it has not reached the user, and
`--wait` again with the same `--run <id>` once they have answered; never start a new run over it. A run id is one pass: a probe that succeeds in between
does not reset the count. If the run ended meanwhile, or another run opened (or opened and ended) since, the probe leaves the status as it
is and exits 2 (the attempt is not counted), like a probe of a run that had already ended; without `--run` its own run ends `failed` at the first exit 3/4 and the re-run is a
new run. When the status write that counts an attempt is refused (the run cache is not writable, or another writer
held its lock), the probe prints `status run <id> not counted — …` with the command that ends the run: re-run once
as above, and if that attempt fails too, end the run yourself with that `verify-screen --status <Layer>__<id> --phase
failed --run <id>` command — the run would otherwise sit at its last phase. A run cache that is not writable refuses
that command the same way, so then the line prints none: make the run cache writable first (the `warning  run cache
… is not writable` line above it says how), then re-run once and end the run the same way if it fails again.

## When a run ends `blocked` or `failed`

When the verifier hands back `blocked` (or `failed`), the run is over — report it, never overwrite it. Report the
reason from the status detail (the `detail` of the live status file — the path `--status` printed) and what
remains, and never write `done` over a run the verifier ended as `blocked`: a `done` there would hide the block from
`--compare`. An ended `blocked` stays `blocked` — the orchestrator reports its detail and never overwrites it with
`done`. To retry once the cause is fixed (a permission granted), the next attempt starts a new run with
`--new-run`.

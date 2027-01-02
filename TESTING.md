# Testing Design Twin

Three layers. **Layer A runs with no Figma app** and an agent can do it alone. **Layer B needs the
Figma desktop app** (a human clicks Export; the agent reads and validates the output). Do A first —
it catches logic bugs cheaply — then B to confirm the real `figma.*` calls. **Layer C** is a checklist
that runs the design-to-code tools on a real export.

---

## Layer A — offline logic test (agent-runnable, no Figma)

`bun run test` runs every suite in order and ends with a summary (a bare `bun test` is Bun's own test runner instead: `bunfig.toml` points it at `test/spawn-stress/` only, the spawn-stress workflow's bun:test files); `bun test/run-suites.ts <name>` runs a subset.
`bun run test:fast` leaves out the four slow probe e2e suites (verify-probe-e2e, verify-probe-drive-e2e, verify-probe-drive-tail-e2e, verify-probe-behaviour-e2e; ~3 min instead of ~20) and
ends with a line saying it was not the full run — use it while iterating, `bun run test` before a commit; CI's other matrix legs run the four it leaves out (naming only those with `--fast` exits 2: nothing would run).
The runner keeps one suite of a lane running at a time: the suites that only drive chromium against a server of their own are the `browser` lane and run beside the rest (`main`, which holds every suite that binds a fixed port), and the four probe e2e suites run with nothing beside them (`bun test/run-suites.ts --list` marks the lanes). Two suites at once is the default only on a machine with 8 or more cores and never under CI (many suites check a wall-clock time, and a browser suite beside one fails it on a small machine); `--jobs=1` / `--jobs=2` (or `DT_SUITE_JOBS`) say it outright. While two run, the first is printed live and the other as one block when the first ends.
`--shard=k/n` runs the k-th of n parts of the picked suites; the n parts cover them exactly once. CI runs the quick suites as four parts on each machine (`--fast --shard=k/4`), one suite at a time on each runner.
The run-suites summary is the authority for the check counts: the per-suite numbers below were true when written and drift as checks are added, so read the `N/N checks passed` row, not a figure in this file.
The browser e2e suites run their probes through a small pool (`test/pool.ts`): `DT_E2E_POOL=<n>` sets its size (default: 2 under CI, else half the cores clamped to 2–4; an out-of-range value is clamped to 1–8 with a warning). The drive e2e's wall-clock-timing cases are a suite of their own, `verify-probe-drive-tail-e2e`, which runs its probes strictly one at a time (no pool); the pooled cases are `verify-probe-drive-e2e`, and the two share `test/drive-e2e-fixture.ts`.

The suites about shared bridges (`bridge-sessions`, `bridge-files`) mostly wait, so their parts run at the same time, each in a process of its own (`test/parts.ts`). `bun test/bridge-files.test.ts silent` runs one part; `DT_FUZZ_SEED=<n> bun test/bridge-files.test.ts random-1` repeats a random run.
`DT_TEST_EPHEMERAL_PORT=1` is a test-only seam (`bridge/src/server-core.ts`): the bridge binds an ephemeral port instead of `FIGMA_BRIDGE_PORT`'s and prints the real one on stderr (`[bridge] DT_TEST_EPHEMERAL_PORT: <port> -> <real>`), so `mcp-lifecycle` spawns its MCP servers without contending for 8787–8789. Never set it outside the suites: the plugin can only reach the three ports its manifest names.
`test/build-screen-docs.test.ts` checks that every IR field `bridge/src/doc-types.ts` declares is named in
`claude-plugin/skills/build-screen/references/ir-fields.md`, and that every field that doc introduces exists; add a
field to the IR and the doc in the same change. Its regex pins on ir-fields.md are kept for behaviour rules only.
Right after the two lints, `test/real-names.test.ts` fails if a real field-test file, company, layer or
person name reaches the tree; it reports `file:line`, never the name. The list is stored as salted hashes, which
keeps plain names out of the tree but is not secrecy: they are dictionary-reversible, and git history already holds
the old names.

The plugin's extraction transforms are TypeScript (`figma-plugin/src/*.ts`), bundled to
`figma-plugin/code.js`. `test/harness.ts` runs the cases in `test/harness/<area>.ts`, and every case
builds its own world with `test/fake-figma.ts`: a fresh VM running the plugin bundle against a fake
`figma` derived from a scene (pages, selection, the nodes / styles / variables / images reachable by id)
over the representative file in `test/harness/scene.ts` (mixed text, gradient, reaction, effects, bound
token, scroll frame, multi-mode variables). The plugin keeps the run in progress and its run chain at module level
(`figma-plugin/src/run.ts`, `figma-plugin/src/state.ts`), so the fresh VM is what keeps a case's result independent of the cases
before it. The bundle is built once per run, in memory, from the current `figma-plugin/src`
(`figma-plugin/build-options.ts`, the same options `build.ts` writes `code.js` with), so the harness never
tests a stale `code.js`. One check fails while the committed `code.js` is not what `src/` builds to (a run
of any area included): run `bun figma-plugin/build.ts` after editing `src/`.

```
cd figma-plugin && bun install && bun run typecheck && bun run build && cd ..   # after editing src/
bun test/harness.ts                 # every area
bun test/harness.ts library pages   # just those areas (the file names in test/harness/)
env PUTBACK_FROM=1 PUTBACK_COUNT=5000 bun test/harness.ts put-back-random  # failed writes on more random screens
```

Expected: every check passes (the run-suites summary has the count; exit 0). Any `✗ FAIL` prints which transform regressed.
`bun run typecheck` (`tsc --noEmit`) is the first gate — it catches property-name / `figma.mixed` /
null-handling bugs before the harness even runs.

Also always run the syntax check after (re)building the plugin:

```
bun build --no-bundle figma-plugin/code.js > /dev/null              # syntax only: a parse error exits 1
bun build --no-bundle bridge/src/seed-components.ts > /dev/null
```

When you add a new extracted field, edit the relevant `figma-plugin/src/*.ts` module, rebuild, then add
a matching case to the area file in `test/harness/` it belongs to (put the source property on a node in
the case's own scene, assert the output key). A case says what its file contains through `world(delta,
overrides)`: the scene for what is in the file (its tables add to the base file's), overrides for a call
that throws, counts or changes its answer, or a lookup that must not see the base file's entries. Keep both `typecheck` and the harness green.

A case never holds the harness up. Each one gets 60 s (`DT_CASE_TIMEOUT_MS`; the slowest takes about 4 s): a case still
waiting then (a fake that answers one call when a broken plugin makes two, a card nobody answers) fails by name as
`[area] <case>: ran to the end (still waiting after 60 s …)`, the cases after it still run, and at the third the run
stops and says which cases it did not reach. So breaking the plugin (`consent()` made a no-op, say) fails named checks
in about a minute, where it used to sit until the runner's 30-minute cap. A single `consent()` call taken out of one
write fails too: the harness counts the calls in each source file (`[EDITS] every consent() call … is still there`,
`test/harness/writes.ts`). When you add or move one on purpose, update the number there and test the write it guards.

A check must not depend on how busy the machine is. What the plugin times itself (a write's hold from its arrival, the
review picture's 4 s and 8 s limits) runs on a fake clock: `clockRealm(fakeClock())` (`test/fake-figma.ts`,
`test/fake-clock.ts`) gives the plugin's VM its timers and its `Date`, and `passUntil` (`test/harness/helpers.ts`) moves
that clock until something holds and returns the clock time it took, so a limit is met or missed exactly. A check that
work is not slow by its shape (a pattern that backtracks) uses `within(ms, work)`, the best of three goes. With real
sockets (`bridge-route`), wait for the event (ask the bridge whether the file has left) instead of sleeping for it. "At
once" is not a number of milliseconds there: count the turns of the event loop (`setImmediate`) until the answer, and
check what the bridge was asked (which wait, how often). An answer that waits on no timer comes within a few turns on a
machine of any speed, and a wait on a timer, even a short one, takes many thousands.

With a real browser (`verify-probe-drive-e2e`), a run that must finish gets a `--max-time` far past what it needs (5
minutes), so the watchdog only ends a run that hangs. A run that must run out of time does not get there by a small
`--max-time`, which a busy machine has spent before the phase under test starts. It runs under the probe's test clock
(`ProbeTestSeam.planAheadMs`, `design-to-code/verify-probe.ts`): the drive, the visual capture and the behaviour checks
then take their share of `--max-time` as if that many ms more were spent, the watchdog is not moved, and the measured
file's notes say the clock was on. With it 15 s short of `--max-time` the drive's share is exactly 0. The clock is not
a flag and not an environment variable: `bun test/probe-plan-ahead.ts <script> <ms> <args>` imports the script (the
built bundle or the source) and hands the clock to its `cli()` in code, so the script run as a command, the way a
consumer runs it, cannot be put under it. The share's arithmetic is tested on a fake clock in `test/probe-session.test.ts`. `DT_E2E_TIMES=1` prints how
long each run of that suite took. The cases of `verify-probe-drive-tail-e2e` test a few seconds of real time on purpose
(a cut in the middle of a drive), which is why they run one at a time.

`verify-probe-emulate-e2e` checks dark mode and touch: its page tells the test's server what every document load was shown
(`prefers-color-scheme`, `pointer`, `hover`, touch events), so a new phase of the probe that opens a context without the
options fails there, whatever its results are.

### `design-to-code/` — design-to-code layer (agent-runnable, no Figma)

The `design-to-code/` scripts (DTCG token emitter, map validator, drift-lint, bootstrap — see
`design-to-code/README.md`) are plain TypeScript modules (run by Bun as they are) with their own offline suite:

```
bun test/design-to-code.test.ts       # expect: all checks pass, exit 0
bun test/audit.test.ts                # expect: all checks pass, exit 0
bun test/verify-build.test.ts         # expect: all checks pass, exit 0 — the build-screen Stop-hook gate
                                       # (stdin only when fd 0 is not a TTY, 1s silent-pipe / 60s hard cutoff,
                                       # computed --status never stored), and that claude-plugin/scripts/ is in
                                       # sync with design-to-code/ (stale? run: bun claude-plugin/build-scripts.ts)
bun test/verifier-guard.test.ts       # expect: all checks pass, exit 0 — the visual-verifier's PreToolUse guard: scoped by
                                       # agent_type, the write allow-list, refused pattern kills / installs / sandbox bypass,
                                       # the shipped bundle's deny JSON + exit 0, fail-open on bad input, the hooks.json matcher
bun test/plugin-hooks.test.ts         # expect: all checks pass, exit 0 — SessionStart's Bun check (check-bun.sh against a
                                       # fake bun: floor, canary-of-floor, upgrade advice per install method, missing bun) and
                                       # that no session-wide hook fails closed (the verifier guard fails open; why: hooks.json)
bun test/plan-skeleton.test.ts        # expect: all checks pass, exit 0 — the build-screen plan skeleton generated
                                       # from the export (tokens, visible instances, anchors, hidden roots, --out merge,
                                       # --seed-from) and the visibility rule verify-build.js walks with
bun test/ui.test.ts                   # expect: all checks pass, exit 0 — the plugin window's script against a fake
                                       # DOM + WebSocket: connection states, theming, the ids/ports it depends on,
                                       # the relay wired in, and that the committed ui.html is what its sources build to
bun test/plugin-relay.test.ts         # expect: all checks pass, exit 0 — the plugin's half of the bridge protocol
                                       # (figma-plugin/src/relay.ts), each translation main thread <-> socket on its own
bun test/renamed-file.test.ts         # expect: all checks pass, exit 0 — a file renamed while connected: the plugin
                                       # says its new name, and listings, --client and pasted links go by it;
                                       # the listing follows the open page too
bun test/cross-check.test.ts          # expect: all checks pass, exit 0 — the JOIN between a screen and the
                                       # design system: a duplicated file that re-keys every collection, a catalog
                                       # covering 0% of the screen, token names that collide on different values,
                                       # a text style one capital letter apart, a 1e9 radius, contrast in a mode
                                       # that was derived rather than drawn, and auto-discovery of
                                       # design/export/variables.json (never a stale design/variables.json sibling)
bun test/verify-screen.test.ts        # expect: all checks pass, exit 0 — the per-node comparison behind a
                                       # "pass": the expectation emitted as data, the tolerance table, component
                                       # coverage, reactions and `--interactions` checks, and the rule that an
                                       # unmeasured expectation is not a passed one
bun test/design-diff.test.ts          # expect: all checks pass, exit 0 — the sync-design change list (node-id diff, leaf paths, catalog +
                                       # token diffs, baseline choice, re-drawn assets, --snapshot/--force CLI, the
                                       # export-directory report, a second sync replacing the spent snapshot)
bun test/identity.test.ts             # expect: all checks pass, exit 0 — token and component IDENTITY on livetest-3's
                                       # real export (test/fixtures/livetest3/): two variables sharing a name are both
                                       # emitted, diffed and attributed by KEY; theme.css cannot shadow Tailwind's scale;
                                       # a re-keyed (duplicated) catalog yields name+prop-signature PROPOSALS, never auto-accepted
bun test/resolve-screen.test.ts       # expect: all checks pass, exit 0 — the shared node-id/layer-name/indexed-title
                                       # resolver every skill uses to turn "the Settings screen" into one exact file
bun test/node-artefacts.test.ts       # expect: all checks pass, exit 0 — which plan / verify sets / audit report a node has,
                                       # which node each is of, and the one "one node, one X" refusal, on temp projects
bun test/report-freshness.test.ts     # expect: all checks pass, exit 0 — what a report is stamped with, fresh or stale (and why),
                                       # a measured file bound to its expectation and run, a plan's record vs its report (fake git)
bun test/measured-code.test.ts       # expect: all checks pass, exit 0 — --compare of an old measured file after an edit is never a pass;
                                       # measuring again is; files added/removed, an edit taken back, hand-written files (--status);
                                       # a flow of two exports reads verified until either screen, or the code of either plan, changes
bun test/plan-binding.test.ts         # expect: all checks pass, exit 0 — which plan a verify run uses (--plan / the node's one plan /
                                       # the plan --expect recorded / gone) and whether the rows it bound still hold: drift reasons and notes
bun test/session-claim.test.ts        # expect: all checks pass, exit 0 — which plans a stopping agent claimed, over synthetic transcripts:
                                       # unscoped / claimed (+ the unreadable plans it wrote) / none (+ whether a screen-builder is sent back)
bun test/verification-evidence.test.ts # expect: all checks pass, exit 0 — a plan's verification facts, the record's report (one spelling, read on
                                       # disk), the ONE own-report rule, and the record checked against the reports located for the plan
bun test/plan-status.test.ts          # expect: all checks pass, exit 0 — a plan's computed status: the lifecycle a person sets, the
                                       # Stop hook's record against the plan and its code, open or closed, the precedence, on temp projects
bun test/verify-sets.test.ts          # expect: all checks pass, exit 0 — a verify set's files by kind, which
                                       # files only the verify tools write (the guard's and --publish's rule), the run cache's place
bun test/mcp-share.test.ts            # expect: all checks pass, exit 0 — two MCP servers on one port share the bridge
bun test/mcp-wire.test.ts             # expect: all checks pass, exit 0 — what a client reads on the wire, in hand-written frames: each protocol
                                       # version, the refusals' exact words, progress, cancelling, an answer after stdin has ended
bun test/mcp-smoke.test.ts            # expect: all checks pass, exit 0 — boots the real MCP server over stdio
                                       # (port 8789, fixed token), lists tools, calls figma_write dryRun, and drives the inline size guard with a fake plugin
bun test/write-cost.test.ts           # expect: all checks pass, exit 0 — what each write-plane job costs an agent (tokens, round trips) per
                                       # route, through the real MCP server and the plugin's own write/read code on a fake file; checked
                                       # against test/write-cost/baseline.json (`--record` rewrites it)
bun build --no-bundle --outdir "$(mktemp -d)" design-to-code/tokens.ts design-to-code/map-validate.ts design-to-code/drift-lint.ts design-to-code/map-bootstrap.ts design-to-code/audit.ts design-to-code/catalog-input.ts design-to-code/verify-build.ts design-to-code/hook-input.ts design-to-code/shell-words.ts design-to-code/verifier-guard.ts design-to-code/design-diff.ts design-to-code/cross-check.ts design-to-code/cross-check-core.ts design-to-code/map-validate-core.ts design-to-code/resolve-screen-core.ts design-to-code/verify-screen.ts design-to-code/verify-shared.ts design-to-code/verify-expect.ts design-to-code/verify-compare.ts design-to-code/verify-report-md.ts design-to-code/component-match.ts design-to-code/slice-sources.ts design-to-code/plan-skeleton.ts design-to-code/resolve-screen.ts design-to-code/node-artefacts.ts design-to-code/report-freshness.ts design-to-code/measured-code.ts design-to-code/plan-binding.ts design-to-code/plan-status.ts design-to-code/session-claim.ts design-to-code/verification-evidence.ts
```

`test/audit.test.ts` drives `design-to-code/audit.ts` (the pre-build design audit behind the
`audit-design` skill) over `test/fixtures/audit/flawed-login.json` — a login screen seeded with one of
each flaw (drawn status bar, 32pt close button, #bbb text on white, fixed-size text, a missing font, a
detached instance, off-grid spacing, a Button set with no pressed/disabled variants). Every seeded flaw
has an assertion that it IS reported and the clean nodes have assertions that they are NOT, per
platform (web 24px / iOS 44pt / Android 48dp targets differ).

### `bridge/` — handshake auth + seed CLI

`test/bridge.test.ts` covers the bridge files the plugin harness can't reach: `server-core.ts`'s
access control (`admission()` checks Origin and the loopback Host of every upgrade and refuses the old login with the
token in the URL; the handshake in frames after it proves the token, and only that lets a plugin in),
`token-store.ts` (where that token lives between runs — precedence, `0600` permissions, the
lifecycle commands), the
`seed-components.ts` CLI driven as a subprocess against a temp directory, `write-out.ts` (the one
writer both front-ends share), and `daemon.ts`. It also owns `figma-pull.ts`'s argument parsing and
its `--list-libraries` renderer: the CLI/MCP layer is testable without a plugin on the other end
(arg guards, table/empty-case output, and the MCP server's registered tools), and the plugin-side
library reads are the harness's job, not this suite's.

The daemon tests drive a **fake bridge** — no Figma, no WebSocket — so the parts that actually break
are testable offline: forwarding (the daemon keeps no order of its own — the plugin's run order is the
harness's `run-order` area), newline framing across
chunks for multi-megabyte replies, stale-socket recovery after a crash, and refusing a second
`--serve` rather than stealing a live socket. They bind port `19787`, never `8787`, so running the
suite can't contend with a bridge you have open.

The suites that play the Figma plugin (bridge, bridge-route, cli-pull, mcp-smoke, mcp-lifecycle and others) do it
through `test/fake-plugin.ts`: it dials with the token and the `null` Origin, sends a typed `hello`, answers
each command through a handler typed by that command's reply (`bridge/src/commands.ts`), records what the
bridge sent, and hangs (`HANG`), fails (`fail()`), redials or closes on cue. The frames on the wire are
declared once, in `bridge/src/plugin-frames.ts` (`CommandFrame`, `CancelFrame`, `HelloFrame`, `ProgressFrame`,
`ReplyFrame`); the plugin's half (`figma-plugin/src/relay.ts`, bundled into `ui.html`) is typed against them too. A socket whose point is
the handshake itself (a refused token, Origin or Host; the dead peer that never pongs) stays on
`test/ws-client.ts`.

The bridge-side suites start dtwin, the MCP server, seed-components or any `bun <script>` through
`test/children.ts` (`dtwin` / `dtwinSync`, `startChild` for a long-lived child, `startMcp` with its stdio
JSON-RPC client, `bridgeEnv` for the child's environment). It runs every child through
`design-to-code/proc.ts`, the same hardened spawn `cli-runner` and `pool.runNode` use, never detached (so
run-suites' group kill reaches a server a suite left running). A child whose point is the runtime's own
pipe or exit behaviour, the thing `proc.ts` works around, is spawned raw.

`cli-commands.ts` is the command registry every part of the CLI surface is derived from, and the two
suites that own it walk its rows rather than listing commands: `test/figma-pull-args.test.ts` parses every
command alone, refuses every pair of commands (with the owning family's wording), accepts each read
option exactly where the row's read takes it, and runs every `dtwin <verb>` spelling to its row's command;
`test/cli-help.test.ts` spawns every verb row's `--help` and checks `dtwin --help` carries every row's
summary line and documents every flag in the table.
`verbs.ts` (`dtwin <verb>` → flags) is tested as the pure argv → argv function it is, plus subprocess
runs proving a verb and its flag are the same command. `doctor.ts` is tested three ways: its pure
check functions directly; its probes against real sockets on spare ports (a plain HTTP server, a real
bridge answering `426`, and plugin-shaped clients with the right and the wrong token); and one
subprocess run with a fresh `DESIGNTWIN_CONFIG_DIR` — no token there, so the plugin probe is skipped
and the run never binds a port, while proving doctor mints nothing.

```
bun test/bridge.test.ts        # expect: all checks pass, exit 0 — deterministic whether or not
                                 # a real dtwin daemon is running elsewhere on this machine: the two
                                 # doctor-cli "not checked" assertions pin FIGMA_BRIDGE_PORT=8789 (one
                                 # of the plugin manifest's other two allowed ports, see ALLOWED_PORTS
                                 # in bridge/src/ports.ts) so they never race a daemon that only ever
                                 # holds one port at a time.
# NOTE: run this with FIGMA_BRIDGE_TOKEN unset in your shell. The doctor-cli subprocess cases spawn
# with `{...process.env, DESIGNTWIN_CONFIG_DIR: <fresh temp dir>}` — they override the config dir but
# do NOT clear an inherited FIGMA_BRIDGE_TOKEN, so a shell that already exports one (e.g. a
# CI/ephemeral escape-hatch token) defeats the "no token there" setup and the
# `[doctor-cli] with no token, the plugin probe is SKIPPED` case fails for a different reason.
bun test/pending-requests.test.ts # expect: all checks pass, exit 0 — every command sent and not yet settled (pending-requests.ts)
                                 # on a fake clock (test/fake-clock.ts): the budget and its re-arm by the request's own start,
                                 # the stall check, abort, replies only from the target connection, a lost connection, close;
                                 # and clock.ts's deadline rule and adapters — no port, no sleep
bun test/served-session.test.ts # expect: all checks pass, exit 0 — the daemon's served session (served-session.ts) with no
                                 # socket: request-frame checks and activity, __ping/__status/__shutdown, forwarding and
                                 # progress frames, the idle shutdown (window, beat, in-flight hold, idleOut), a client
                                 # leaving, shutdown's order — on a fake clock
bun test/await-client.test.ts  # expect: all checks pass, exit 0 — server-core's client registry and the one wait for
                                 # a Figma client every front-end uses (awaitClient: named target, connId, no target,
                                 # leave/abort/close, listeners and timers released), on plain objects — binds no port
bun test/bridge-route.test.ts  # expect: all checks pass, exit 0 — the route every front-end reaches the plugin through
                                 # (route.ts), one contract run against both adapters: a real bridge, and the same bridge
                                 # behind a real daemon socket (fake WS plugins, ephemeral ports, a private XDG_RUNTIME_DIR);
                                 # then the rules it owns: the connect window spent once, the stall check, the never-connected
                                 # guard, and which commands hear progress ticks
bun test/bridge-holder.test.ts # expect: all checks pass, exit 0 — who holds the bridge (bridge-holder.ts) for each lifetime
                                 # (one-shot, serve, MCP session), in-process over a fake bridge factory and a fake daemon side:
                                 # one bind for concurrent calls, a daemon preferred, a held port as an error, when a session
                                 # whose client left may exit, release exactly once, a rotated or
                                 # forgotten token (the held bridge closed, the next bind under the saved one or refused)
bun test/settings.test.ts      # expect: all checks pass, exit 0 — settings.ts: port, token precedence (--token-file, env,
                                 # saved, minted) as values never exits, limits; server-core loads with no side effects
bun test/read-plan.test.ts     # expect: all checks pass, exit 0 — the read plan (read-plan.ts): each read scope's command,
                                 # arguments, budget and label, the read options each READ_OPTS row's `scopes` admit (and the
                                 # refusal of the rest), --timeout through the CLI's parsed command line; no bridge, no port
bun test/read-plan-e2e.test.ts # expect: all checks pass, exit 0 — what BOTH front-ends send for every read, end to end: the
                                 # real dtwin process and the real MCP server through a recording daemon (FIGMA_BRIDGE_PORT=8789's
                                 # socket — run it after cli-pull, never beside it), each MCP tool's declared read options, and
                                 # the CLI's files equal to writeAny's for the same reply
bun test/mcp-delivery.test.ts  # expect: all checks pass, exit 0 — how an MCP export is delivered (delivery.ts): inline,
                                 # an explicit write, an implicit spill or a refusal, and the note from write-out's change
                                 # report (.prev kept / layer files replaced / earlier .prev still on disk); then the real
                                 # tools IN PROCESS (figma-mcp.ts loaded as a module — it starts nothing on import — over an
                                 # in-memory transport) through a recording daemon on FIGMA_BRIDGE_PORT=8789's socket, every
                                 # writeToDisk / outDir / reply-kind path; and that `bun figma-mcp.ts` and `dtwin mcp` both serve
bun test/plugin-install.test.ts # expect: all checks pass, exit 0 — `dtwin plugin`'s per-user copy (plugin-install.ts): install
                                 # writes only what differs, the manifest-changed signal, a bridge start's refresh (never
                                 # from a checkout), uninstall; temp DESIGNTWIN_CONFIG_DIR only, binds no port
bun test/pack-lock.test.ts     # expect: all checks pass, exit 0 — the npm package's bun.lock (bridge/pack.ts) held to the
                                 # root lock's exact pins and sha512s; no ports, no network
bun test/version-sync.test.ts  # expect: all checks pass, exit 0 — one version across the CLI package, the Figma plugin and
                                 # the Claude Code plugin (what `bun run release:bump` sets), CHANGELOG.md's entry for it
                                 # and release:bump's Unreleased → version promotion and the versions it refuses;
                                 # release.yml's GitHub Release step against a stand-in gh (never the real one)
bun build --no-bundle --outdir "$(mktemp -d)" bridge/src/server-core.ts bridge/src/route.ts bridge/src/read-plan.ts bridge/src/delivery.ts bridge/src/seed-components.ts bridge/src/code-connect-batch.ts bridge/src/figma-pull.ts bridge/src/write-out.ts bridge/src/daemon.ts bridge/src/served-session.ts bridge/src/pending-requests.ts bridge/src/clock.ts bridge/src/token-store.ts bridge/src/verbs.ts bridge/src/cli-commands.ts bridge/src/doctor.ts
```

`admission()` and the handshake deserve direct coverage because the interesting cases are negative ones — a sandboxed
attacker iframe sends `Origin: null` exactly like the real plugin does, so the suite asserts that
`Origin: null` alone logs nobody in (the CSWSH case): such a socket is only admitted to prove the token, and is closed
when it does not. Beside it are DNS-rebinding (non-loopback `Host`) and tokens of a different
length — which must compare `false` rather than throw, since the compare hashes both sides to a fixed width precisely so length cannot leak.

In the design-to-code suite, assertions pin actual VALUES (RGB channels, not just `components.length`),
drift warnings are asserted to *fire*, and every fixed bug has a tagged regression test. The validator is
cross-checked against an ajv oracle (0 divergences over 10,733 inputs), and the whole pipeline is tested to
compose end-to-end. The rule: assert values, mutation-test, and adversarially re-review EACH fix pass — a fix
pass can introduce its own bugs.

When you change a `design-to-code/` script or the map shape, extend `test/design-to-code.test.ts` with the new
behavior. `design-to-code/map-validate-core.ts` is the single source of truth for that shape — update its KEYS/PROP
tables and the prose in `design-to-code/README.md` together. If you add a token field, assert both the DTCG
output and the CSS output.

---

## Layer B — live export test (human + Figma; agent validates output)

### Gotchas we hit — check these FIRST if something's wrong

1. **Import as a PLUGIN, not a WIDGET.** Use **Plugins → Development → Import plugin from manifest…**
   (or ⌘/ → "Import plugin from manifest"). Importing via the *widget* path fails with
   `Manifest error: Expected "manifest.containsWidget" to have type true but got undefined` and the
   plugin never loads (UI looks frozen on "Loading…"). The manifest is correct as-is — it's a plugin.
2. **A stale plugin window runs stale code.** Turn on **Plugins → Development → Hot reload plugin**;
   after editing `code.js`/`ui.html`, **close the plugin window and re-run it** so Figma reloads from
   disk. With hot reload off, Figma keeps running the code it already loaded; re-importing is the fallback.
3. **`Unrecognized feature: 'local-network-access'` in the console is harmless noise** from Figma's own
   internals — ignore it. It is *not* a plugin error.
4. **The localhost bridge works in the Figma desktop app** (checked on v126.7.8): the plugin iframe
   connects to `ws://localhost:8787` on its own and reconnects by itself after the bridge restarts. Chrome's
   "Local Network Access" may block it for Figma in a *browser* tab; if so, the manual download path below
   is the fallback, not the default.
   *Symptom if it ever does block:* the bridge sits on "Open your Figma file and run…" and no
   `ESTABLISHED` socket appears in `lsof -nP -iTCP:8787`.
5. **To see plugin errors:** turn on **Plugins → Development → Use Developer VM**, then
   **Plugins → Development → Open Console**. The main thread logs `[export] main.ts loaded (main thread)` and
   `[export] main thread ready — onmessage registered`; the UI surfaces any error as red text in the
   plugin window itself. A healthy load shows the status change from "Loading…" to "N selected".

### Procedure (manual download — recommended)

1. Open a real design file. Import the plugin from `figma-plugin/manifest.json` (gotcha #1; from an
   installed package, `dtwin plugin install` prints the manifest to import). Run **Plugins → Development → Design Twin**.
2. Confirm health: status shows **"N selected"** or a select-a-frame hint (not stuck on "Loading…").
3. **Select a frame**, click **"Export current selection"** → click **Download `<screen>.json`** and
   **Download `variables.json`** (and **Download assets** if a count shows). Files land in `~/Downloads`.
   - Or **"Export design system + all page frames"** → `design-system.json` + `design-system__*.json` + click **Download layers
     (N)** (one file per top-level layer grouped under `pages/<page>/`, plus a root `pages/index.json`
     and a per-page `pages/<page>/index.json` — see "layers are split per-page, per-file" below) — the
     fuller test.
4. Hand the files to the agent: it reads `~/Downloads/<screen>.json` (and `variables.json` /
   `design-system.json` + `design-system/` (or `design-system__*.json` from the browser download) /
   `pages/index.json` + the per-page `index.json` + the per-layer files) and
   validates against the checklist below. Move the files into `design/export/` (assets into its `assets/`) when you want to actually build
   from them.

### Layers are split per-page, per-file

Every exported layer is its own file, grouped by Figma PAGE: one file holding every exported frame
measured **24MB** on a real design-system export, unworkable for an agent that only wants to build one at a time.
Naming: Figma itself calls every object in a file a **layer** (its own Layers-panel vocabulary; there is
no "screen" node type in Figma). This tool reserves **"screen"** for a single node a human deliberately
selected (`collectSelection`/`collectNode`) — everything swept up by walking a
whole page indiscriminately (specimen sections, icon components, real UI frames alike) is a **"layer"**
instead, which is both the accurate Figma term and avoids implying every one of them is a real app view.
A page can hold many layers, never the reverse (Figma's own model is File → Page → Frame), so the
directory structure mirrors that containment instead of dumping every layer from every page into one
flat folder. A deliberately-selected SCREEN files into the same tree, under the same
`<name>__<id>.json` convention — the `__<id>` suffix keeps two frames with the same name from overwriting
each other, and a single-screen project gets an index too. Both export paths write `design/export/pages/index.json` (the run-wide `manifest` + a lean
`pageDirs[]` of `{page,dir,index,layers}` (`index` is the pointer to that page's own index file — open it verbatim, don't rebuild it from `dir`; `layers` here is a count), and a `layers[]` with every page's
index rows in one list) plus, per page, `design/export/pages/<page>/index.json` (that page's own
`{name,id,type,page,file}` entries) and one `design/export/pages/<page>/<name>__<id>.json` per layer (`{name,
id, page, tree, reference, devResources}`). Read the root index to find the PAGE you want, its own
index.json to find the LAYER, then read only that file — never a whole directory.

### Discovering which libraries a file uses

Not a default first step (the default is `--list-pages` → `--list` → `--children <id>` → `--node <id>`): when you need to
know which library owns a token, or before an `--as-library` pull, run
`bun bridge/src/figma-pull.ts --list-libraries` (MCP twin: `figma_list_libraries`). It prints the local
file's published assets plus every **enabled** team library, each with its variable collections and a
component count.

What to check in the output, and what NOT to read into it:
- Component counts are **usage-derived** — Figma has no API to enumerate a library's contents, so the
  number is components of that library used in *this* file. A low count is not a small library.
- Only libraries **enabled in the Figma UI** can appear; nothing can enable one via API. If a library
  you expect is missing, enable it in Figma (Assets → Libraries) and re-run — the export was scoped to
  what was enabled at the time, silently.
- **An empty list is a valid result** (free plan, or nothing enabled) and the command says so in words.
  But rule out a **stale plugin first**: library reads require `"permissions": ["teamlibrary"]` in
  `figma-plugin/manifest.json`, and a plugin imported before that returns nothing at all with no error.
  Re-import the manifest, then re-run.

### Peeking inside a frame before a full pull

`--list` (or the manual export) only shows a page's TOP-LEVEL frames — no recursion. To see what's
*inside* one of those frames before committing to a full recursive pull of it, use the node-scoped
twin: `bun bridge/src/figma-pull.ts --children <id>` lists that one node's direct children only (same
no-recursion, no-asset cost as `--list`), which is otherwise a jump straight to "pull everything."

### Visually checking one component after generating code for it

`bun bridge/src/figma-pull.ts --screenshot <id> [--scale N]` renders ONE node to `assets/<id>_ref.png`
(with `--scale N`: `assets/<id>_shot@<N>x.png`) —
skips `serialize()` and the recursive asset walk, so it stays cheap even on a node deep inside a large
tree. Use it after `build-screen` generates code for a specific component in a dense screen, where the
one whole-frame reference PNG every export already carries is too zoomed-out to compare against.
A real node renders a correct PNG at the default scale and at an explicit
`--scale` override; combining it with a scope flag, another index command, or a read option is refused
with a specific message rather than silently ignored.

### What the agent verifies in the exported JSON

**Every doc** — a `manifest` object: `{nodes, skipped, truncated, unreadable, assetsFailed, warnings[]}`. `nodes` is a
sane count; `truncated`/`unreadable`/`assetsFailed` are 0 (or the `warnings[]` explain them). This is the no-silent-
truncation guarantee — read it first.

**Node `tree`** — same shape for a single-selection `<screen>.json` or a page-walk layer file (fields
appear only when the design contains them):
- `reactions` on interactive nodes → `{trigger, actions:[{navigation, destination, transition:{easing,duration}}]}`
- `runs[]` on mixed-format text (not a single flat `font`); `font.lineHeight`/`letterSpacing` carry a `unit`
- `layout` flex/grid intent; `layout.inferred:true` where auto-layout was inferred; `clip`/`scroll`;
  `sizeLimits`/`pin`; `absolute`/`grow`
- `fills` gradient `stops`; `strokes.weights` (per-side); `radius` per-corner object; `effects[]`
  type-discriminated (`background_blur` has no offset); `rotation`/`blendMode`/`mask`
- `tokens` (bound-variable names), `component` (instance→main name), `asset` (path into `assets/`)

**`design-system.json`** is a slim manifest (`exportedAt`/`file`/`colorProfile`, `files` pointers,
`counts`); the catalog itself is split under `design-system/` along Figma's own taxonomy —
`tokens.json` (collections → modes → variables), one file per style type — `styles.paint.json`/
`styles.text.json`/`styles.effect.json`/`styles.grid.json`/`styles.animation.json` — (the separate
Paint/Text/Effect/Grid style system, plus custom animation styles), `components.local.json` / `components.library.json`, `hygiene.json`:
- `design-system/tokens.json` → `collections[]` + `variables[]` with `tier` (primitive/semantic), `scopes`, `codeSyntax {WEB,ANDROID,iOS}` (when set), and
  alias values re-keyed by mode name; COLOR values as hex (alpha preserved)
- `design-system/components.local.json` → `components[]` with `id`, `page`/`pageId`, `description`, and
  props as `{key,type,options,default}` (real `#uid` key kept). `components.library.json` holds the
  `remote: true` entries — library mains recovered from instances, so no `id`/`page` and possibly
  INFERRED props. Each COMPONENT_SET's `variants[]` keeps `id`/`name`/`key`/`values` but not the heavy
  serialized `node` tree (opt-in via `variantVisuals`) — that lives in a sibling
  `design-system/components/<name>__<id>.json`, pointed at by the entry's `variantsFile` (absent when
  no node trees were exported for that set). A standalone `COMPONENT` (not a variant inside a set) gets
  the same treatment under `variantVisuals`, but its node tree is attached directly as `entry.node` and
  split out via `nodeFile` instead — there's no `variants[]` to hang it off of. `bun
  design-to-code/get-component.ts <components.local.json> <key|id|name>` resolves one entry and follows its
  `variantsFile`/`nodeFile` to print the full detail.
- `design-system/hygiene.json` → `hygiene[]` — design-system smells (ALL_SCOPES, semantic-holds-raw, broken alias, variant>30, unnamed/dupe)

### Component-map seeding (optional, tested separately)

`dtwin seed [codeRoot] [outDir] [--dry-run]` (= `bun bridge/src/seed-components.ts …`) scans the codebase for Code Connect files
(`figma.connect(...)`, `@FigmaConnect`, `// url=`/`// component=`/`// source=` templates, or `.figma.batch.json` files) and
seeds `design/components.json`. Verify it finds your mappings and fills `component`/`source`/`nodeId` without
clobbering hand-authored fields, and that it warns about each Code Connect file it could not understand.
Put a conflict marker in `design/components.json` and run it again: it must refuse, exit 2 and leave the file as it was.
Do the same with a mapped component's entry written as text (`"Button": "src/Button.tsx"`): it must also name the entry.

---

## Layer C — design-to-code tooling on a REAL export (checklist)

The `design-to-code/` suite (`test/design-to-code.test.ts`) runs on **mock** data, so validate it against a
genuine `design-system.json` once (a full export from Layer B) to catch what the mocks can't. Work
top-to-bottom; each box is a concrete pass/fail.

**What a real run catches.** Against a real `design-system.json` (hundreds of variables, dozens of
components) the one defect the mocks missed was a FLOAT variable scoped to `FONT_WEIGHT` *and* length scopes
at once (a type-scale token also scoped to `FONT_SIZE`/`LINE_HEIGHT`/`LETTER_SPACING`): it must not be emitted
unitless (`--Body-2: 18;` is invalid as a font-size). `numberUnit()` is unitless only when *no* scope
contradicts it (`.every()`, not `.some()`); `[unit-mixed]`/`[unit-pure]` in `test/design-to-code.test.ts` pin it.

### Prereq
- [ ] You have a real export from **"Export design system + all page frames"** (Layer B): a
      `design-system.json` manifest plus `design-system/` with a non-empty `tokens.json` `variables[]`
      and `components.local.json` `components[]`. Every split file repeats the `exportedAt` stamp, so
      the tooling below is pointed at the part it actually consumes.

### Tokens (`bun design-to-code/tokens.ts design/export/design-system/tokens.json ./out`)
- [ ] Command prints `wrote tokens.dtcg.json + tokens.css + tokens.resolver.json (+M set files under tokens/) (N variables)` with N matching your variable count.
- [ ] **References preserved** in `out/tokens.dtcg.json`: a semantic token's `$value` is a `"{group.token}"`
      string, NOT a flattened hex. (A flattened hex here = the themeability bug.)
- [ ] **Structured color**: a primitive color `$value` is `{colorSpace, components:[r,g,b], hex}` (a
      semi-transparent token also carries `alpha` and an 8-digit `hex`). If your file is P3, `colorSpace` is `display-p3`.
- [ ] **Modes → theming** in `out/tokens.css`: primitives sit in `:root`; each extra mode has a
      `[data-theme="…"]` block that overrides only the semantic tokens that differ. The default mode has one too
      (`:root, [data-theme="…"]`), and aliases of those tokens are declared again at the end, so a section in another mode
      shows that mode's colours.
- [ ] **Units**: spacing/radius/size vars end in `px`; any opacity/font-weight var is unitless. No bare
      number like `--x: 16;` on a length, and no `--x: 0.5px;` on an opacity.
- [ ] **Never-silent**: any warning the CLI prints (`warn …`) is a REAL issue in your file (a dangling
      alias, a name collision, a token with no value) — investigate each; there should be none on a clean file.

### Bootstrap → validate (`bun design-to-code/map-bootstrap.ts design/export/design-system/components.local.json --out design/codeconnect.local.json`)
- [ ] Every **published** component appears, keyed by its publish key; unpublished ones are keyed by node
      id with `figma.unstable: true`.
- [ ] Each entry has `status: "needs-review"`, a `code.export` that reads like a component name, and props
      translated by type (VARIANT→`enum` with option values, BOOLEAN→`boolean`, TEXT→`string`/`children`,
      INSTANCE_SWAP→`instance` slot).
- [ ] `bun design-to-code/map-validate.ts design/codeconnect.local.json` prints **`map valid`** (exit 0).

### Drift-lint — clean, then inject each drift class (`bun design-to-code/drift-lint.ts design/codeconnect.local.json design/export/design-system/components.local.json`)
- [ ] On the fresh bootstrap it reports **0 errors and 0 warnings** (`N/N components mapped`) — bootstrap
      covers every component and every variant option, so a clean file is clean. (No tool flags the
      `TODO: import path` placeholders — they're markers for you to fill in, then confirm the entry.)
- [ ] **orphaned-entry (ERROR)**: add a bogus entry `"ZZZ": {figma:{key:"ZZZ",name:"Gone"}, code:{module:"x",export:"X"}}` → lint errors, exit 1.
- [ ] **stale-name (warn)**: change one component's `name` in `components.local.json` (keep its key) → `stale-name` warning, still 0 errors.
- [ ] **stale-prop (ERROR)**: add a made-up prop to a map entry → `stale-prop` error.
- [ ] **unknown-variant-value (ERROR)**: in an enum's `values`, add an option that isn't in the component → error.
- [ ] **variantOverrides (ERROR)**: give an entry `variantOverrides: [{when:{Size:"Gone"}, code:{module:"x",export:"X"}}]` with an
      option the component doesn't have → `unknown-variant-value`; with a property it doesn't have → `stale-prop`.
- [ ] **kind-mismatch (ERROR)**: change a map prop's `kind` to the wrong type → error.
- [ ] **unmapped-component (warn)**: delete an entry for a component that still exists → coverage warning.
- [ ] Re-running bootstrap over your **edited** map PRESERVES your hand-edits (fill in one `code.module`,
      re-run `map-bootstrap … existing`, confirm your value survived).
- [ ] **Staleness**: a fresh `components.local.json` (just exported) reports no freshness warning; hand-edit
      its `exportedAt` to >24h ago → `stale-snapshot` warning naming the age; delete `exportedAt` entirely →
      `unknown-freshness` warning. Override the threshold with `bun design-to-code/drift-lint.ts map.json components.local.json --max-age <hours>`
      (or `DRIFT_MAX_AGE_HOURS`). `figma_status` (MCP) and `bun bridge/src/figma-pull.ts` both surface the
      same `exportedAt` stamp — `figma_status`'s `snapshot.ageMs` is the export's NEWEST stamp (a design-system pull
      after the screens reads as the design system's; `snapshot.sources` gives each source's own age).

### Reality check on a messy file (optional but recommended)
- [ ] Run tokens on a file that hardcodes hex instead of using variables → `variables[]` is small/empty and
      the token output is thin. This is the "degraded input" case the normalization pass (not built) is for —
      note how little the map/tokens can do, which is the signal to improve the Figma file or build that layer.

> Anything that fails here is a **real-data** gap the mock suite couldn't see — capture the input and add a
> regression test to `test/design-to-code.test.ts` (assert the VALUE, not just presence — see the lesson above).

---

## Quick reference — commands

| Command | What |
|---|---|
| `bun test/harness.ts` | Offline exporter logic test (read + write planes) — expect all checks to pass |
| `cd figma-plugin && bun run typecheck` | Type-check the extractor (`tsc --noEmit`) after editing `src/` |
| `cd figma-plugin && bun run build` | Rebuild `code.js` from `src/*.ts` |
| `bun test/design-to-code.test.ts` | Offline design-to-code tooling test (tokens/validate/drift/bootstrap/get-component/tailwind) — expect all checks to pass |
| `bun test/identity.test.ts` | Token + component identity on livetest-3's real export (key, not name; re-keyed catalogs) — expect all checks to pass |
| `bun test/cross-check.test.ts` | Screen-vs-design-system join — expect all checks to pass |
| `bun test/verify-screen.test.ts` | Per-node verification and its verdict — expect all checks to pass |
| `bun test/bridge.test.ts` | Offline bridge test (handshake auth + seed CLI + request-timeout + figma-pull arg parsing + shared write-out writer + daemon lifecycle/forwarding/framing + snapshot freshness stamp + `--list-libraries` parsing/rendering and the `figma_list_libraries` tool schema + multi-client routing + `--whoami`/`--client`/`--list-clients` parsing + the MCP server's registered tools + component detail split + snapshot shapes + the multi-client doctor note + the merging `variables.json`, the nested single-screen layout and the per-screen asset index) — expect all checks to pass |
| `bun bridge/src/figma-pull.ts --list-clients` | Cheap: which Figma files are connected (connId, name, fileKey) — the address book for `--client` |
| `bun bridge/src/figma-pull.ts --whoami` | Cheap: who is connected — plugin instance id, file, `fileKey` availability, socket uptime, takeover count |
| `bun bridge/src/figma-pull.ts --list-libraries` | Slowest discovery read (a few s to ~15 s): which design libraries this file draws on (prints a table to stdout) |
| `bun bridge/src/figma-pull.ts --list-pages` | Cheap: page names only, no page load (prints to stdout) |
| `bun bridge/src/figma-pull.ts --list` | Cheap: pages + their top-level frames (prints to stdout) |
| `bun bridge/src/figma-pull.ts --children <id>` | Cheap: one node's DIRECT children only (prints to stdout) |
| `bun bridge/src/figma-pull.ts --screenshot <id> [--scale N]` | Cheap-ish: renders ONE node to `assets/<id>_ref.png`, or `assets/<id>_shot@<N>x.png` with `--scale N` (writes a file, unlike the row above) |
| `bun bridge/src/figma-pull.ts --page <id>` | Live pull of one/several named pages (repeatable `--page`) |
| `bun bridge/src/figma-pull.ts --all-pages` | Live pull over the local bridge (`--timeout N` to extend) |
| `bun bridge/src/figma-pull.ts --design-system` | Live pull of ONLY tokens/styles/components/hygiene — no page walk, no assets. Each component carries its own fills/strokes/effects/radius/opacity/blendMode under `visuals` (see bridge/README.md) |
| `bun bridge/src/figma-pull.ts --as-library "<name>"` | Live pull of the COMPLETE catalog of a LIBRARY file — run with the LIBRARY open, writes `design/export/libraries/<slug>-<fileKey8>/` |
| `bun build --no-bundle figma-plugin/code.js > /dev/null` | Syntax check the exporter |
| `bun build --no-bundle --outdir "$(mktemp -d)" design-to-code/*.ts` | Syntax check the tooling scripts (`bun run typecheck` checks their types) |
| `dtwin seed . design` (or `bun bridge/src/seed-components.ts . design`) | Seed components.json from Code Connect files (code side); `--dry-run` reports only |
| `bun design-to-code/map-bootstrap.ts design/export/design-system/components.local.json --out design/codeconnect.local.json` | Scaffold design/codeconnect.local.json from the Figma catalog (re-running merges into it) |
| `bun design-to-code/drift-lint.ts design/codeconnect.local.json design/export/design-system/components.local.json` | Fail on map↔Figma drift (CI/pre-commit) |
| `bun design-to-code/get-component.ts design/export/design-system/components.local.json <key\|id\|name>` | Resolve one COMPONENT_SET or standalone COMPONENT, follow its `variantsFile`/`nodeFile`, print the full node tree(s) |
| `bun design-to-code/tokens.ts <tokens.json\|variables.json> ./out` | Emit tokens.dtcg.json + tokens.css (`--web tailwind` → ONLY theme.css; `--native <p>` → ONLY a native token file; pass `--also-generic` to also write the generic set alongside a target) |

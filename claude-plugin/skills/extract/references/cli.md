# Pulling with the `dtwin` CLI

Loaded from the `extract` skill when the session pulls with the CLI. The order (discover, then scope) and the
checks after a pull are the skill's; this file is how the CLI behaves around them.

**Where `dtwin` comes from.** Check `which dtwin` first — it is on PATH when the npm package is installed
(`bun add -g @design-twin/dtwin`), installed with Homebrew (`brew install its-magdy/tap/dtwin`), or linked from a
clone (`bun install`, then `bun link` in its `bridge/` folder). Missing, and inside a clone of the Design Twin repo:
every `dtwin` is `bun bridge/src/figma-pull.ts`. Neither: the CLI isn't installed — install it (the `help` skill has
the steps) or fall back to the plugin's own export buttons, which need only the imported plugin.

**The full command + flag surface is `dtwin help`** (and `bridge/README.md` in a clone). Every command also answers
`--help` with its own page (`dtwin screenshot --help`, `dtwin whoami --help`, `dtwin list --help`), and does nothing
else while doing so. Read it rather than guessing; an unknown flag is refused with a suggestion. The skill owns the
decision of *which* pull to run; that reference owns *how*.

**What a run prints.**

- `dtwin screenshot` prints `{id, name, type, w, h, scale, png:{w,h}, reference}` — size, render scale and PNG
  pixel size.
- A direct run ends with `done in Xs — waited Ys for the plugin to connect · export Zs · write Ws`: a long "waited"
  is the plugin re-dialling a fresh bridge, not a slow export, and `dtwin serve` (another terminal) keeps the plugin
  connected so later commands skip it.

**When a command does not answer.**

- It stalls with "the plugin is connected but sent nothing": the plugin is busy with an earlier export in that
  file. Retry, or use `dtwin serve`.
- It hangs or times out: run **`dtwin doctor`** first. It says whether the cause is the token, the port, the daemon
  or the plugin.

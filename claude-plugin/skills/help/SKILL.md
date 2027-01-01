---
name: help
description: Orientation, connection, one-time setup and troubleshooting for Design Twin, the free-plan Figma ↔ code workflow. Use for discovery questions — "how does this work", "how do I connect Claude to Figma", "is there a CLI", "how do I set this up", which export path to use — when a Figma task has no connection set up yet, and whenever something is broken (plugin won't import, port 8787 / EADDRINUSE, bridge token / 401, plugin offline, MCP not connecting, empty library list, stale snapshot, scripts not found). Not for exporting (extract), reviewing a design (audit-design), writing code (build-screen), checking a build (verify), applying a design change (sync-design) or editing the Figma file (design-in-figma).
argument-hint: "[question or symptom]"
---

# Design Twin — what it is, how to connect, what to do when it breaks

Design Twin feeds a Figma design to Claude Code **on a free Figma plan, with no network egress of its own** (the
plugin hands the design to your coding agent over localhost; what the agent sends to its model is up to the agent).
A self-authored Figma plugin (its manifest's `allowedDomains`, the network addresses Figma lets it reach: loopback
only) extracts the design as stack-neutral JSON + real assets into **`design/export/`**;
`/designtwin:audit-design` reviews it for implementation gaps, and `/designtwin:build-screen` turns it into code for
any stack.

**`design/export/` is the only place a pull writes.** Everything beside it under `design/` — `target.json`,
`codeconnect.local.json`, `plan/`, `audit/`, `verify/` — is decisions and evidence you own and cannot regenerate,
so `rm -rf design/export && re-pull` is always safe (`dtwin init` drops a `design/README.md` saying so). A project
from before this split keeps its export directly in `design/`; everything still finds it, and `dtwin doctor`
reports which layout it found.

**Your job when this skill is invoked: figure out what the user is trying to do and give them the exact next
step.** Orientation → this file. Anything in the table → read that file first; don't debug a bridge error from
memory. (`<plugin>` in these files means `${CLAUDE_PLUGIN_ROOT}`, the installed plugin folder.)

| File | Load it when |
|------|--------------|
| `references/troubleshooting.md` | Something is broken — match the symptom, give the fix. |
| `references/setup.md` | Setting up by hand, step by step, or upgrading. |
| `references/cli.md` | What each `dtwin` command does. |
| `references/bridge-port.md` | Who holds port 8787, what happens when that process ends, two bridges, Windows. |
| `references/pull-output.md` | Which files a pull wrote, or an export that looks incomplete. |

Nothing here is headless: the target Figma file must be **open in the desktop app with the "Design Twin" plugin
running** (Figma desktop → Plugins → Development → Design Twin).

## The three ways to reach a Figma file

| | Manual export | `dtwin` CLI | `figma-mcp` server (`dtwin mcp`) |
|---|---|---|---|
| What it is | Clicking the plugin's own export buttons, saving downloads into `design/export/` | A one-shot (or `dtwin serve` daemon, also spelled `--serve`) local process that pulls data and writes it to `design/export/` on disk | A persistent MCP server, registered in the project being *built*, that Claude calls as tools mid-conversation |
| Setup | **None** beyond importing the plugin — no bridge, no token | Once: `bun add -g @design-twin/dtwin` or `brew install its-magdy/tap/dtwin` (Bun ≥ 1.4.2 — the CLI, the MCP server and the plugin's scripts all run on it); the token generates itself on first start (paste it into the plugin once) | Same install as the CLI, plus a `.mcp.json` registration (`dtwin init --mcp`) — same token, nothing extra |
| Direction | Read only | Read only | Read **and** a fixed set of safe writes (a whole screen in one call, a copy with only its differences, a change by id, a variable, style or main component changed once, a variable mode); `/designtwin:design-in-figma` |
| Best for | One screen, or a first try before setting anything up | Bulk/repeated pulls, CI-style extraction | Interactive back-and-forth, "check this, now pull that", code → design writes |

**Use what is already set up.** `mcp__designtwin__*` tools in this session (a `.mcp.json` registering
`designtwin`, e.g. from `dtwin init --mcp`; under another registration key the prefix differs — the same `figma_*`
tools count) → the MCP tools; else `dtwin` on PATH → the CLI; nothing installed → the plugin's export buttons
(manual export needs nothing and always works). Reach for the CLI or MCP once someone's pulling repeatedly or wants
Claude to query Figma live.

**The one thing to say up front: port 8787 (loopback) has one owner at a time, and the owner shares.** While the
MCP server, a daemon (`dtwin serve`) or another `dtwin` command holds it, ordinary `dtwin` commands and a second
Claude Code session's MCP server work normally — they detect the owner and route through it, and nothing changes in
how you invoke them. The rest is in `references/bridge-port.md`.

## What each one lets Claude actually do

**Through the CLI**, Claude runs `dtwin`. Check `which dtwin` first — it is normally already a global binary;
missing, either it is not installed yet (`references/setup.md`) or you are inside a clone of the Design Twin repo,
where every `dtwin` is `bun bridge/src/figma-pull.ts`. `dtwin help` prints a quick start, the commands and every
flag, and every verb answers `--help` with its own page (`dtwin pull --help`, `dtwin mcp --help`) without doing
anything else. The output directory is positional and defaults to `design/export` (`FIGMA_EXPORT_DIR` moves that default; give a path only for somewhere
else — there is no `--out`, and never bare `design`, which makes a parallel export tree nothing else reads) and the
port comes only from `FIGMA_BRIDGE_PORT` (8787/8788/8789; no `--port`). A mistyped flag is refused, not ignored. Each
command is shorthand for a flag (`dtwin list pages` = `dtwin --list-pages`) and the flag spellings keep working.

- **Anything not working → `dtwin doctor` first.** It checks the token, the port, the daemon, whether the plugin
  can connect (and whether it has the *right* token) and the project, changes nothing, and prints the next step for
  each problem.
- The rest, each explained in `references/cli.md`: `dtwin whoami`, `dtwin list clients`, `dtwin list` /
  `list pages` / `list children <id>` (discover cheaply before pulling anything heavy), `dtwin list libraries`
  (slow), `dtwin pull` with `--node`, `--page`, `--all-pages`, `--selection`, `--design-system`,
  `--as-library`, `--variant-visuals`, `dtwin screenshot <id>`, and `dtwin serve` / `stop` / `status` to keep
  the connection warm across several pulls.

**Through the MCP server**, once registered in the target project (as `designtwin` in its `.mcp.json`, so each
tool's full name is `mcp__designtwin__<tool>`), Claude gets live tools instead of shelling out: `figma_status`,
`figma_whoami`, `figma_list_clients`, `figma_get_selection`, `figma_get_changes`, `figma_list_libraries`,
`figma_list_pages`, `figma_list_children`, `figma_export_full` / `figma_export_design_system` /
`figma_export_selection` / `figma_export_url`, `figma_screenshot`, `design_get_component`, `design_drift_lint`, and
`figma_write` for the small set of safe writes (only after the user ticks **Allow edits** in the plugin window — it
is off by default; if a write is refused, ask them to tick it, then retry; with **Review each change first** on —
the default — a write waits for their review there, and a call that returns `{pending, ticket}` is asked about again
with `figma_write {ticket}`). The standout move is pasting a Figma link mid-conversation — `figma_export_url` reads
that exact node live, so "what spacing does this use?" gets answered from the real file, not a stale export. Inline
it answers with a one-line-per-node outline (`format: "json"` for the raw node JSON; the outline's first line says
what level you got).

MCP first calls: `figma_status` (which files; pass a row's connId as `client`) → `figma_list_pages
{depth:1}` → `figma_list_children {nodeId:<page or section id>}` → (`figma_screenshot {nodeId, scale:0.25,
writeToDisk:true}` for look-alikes) → `figma_export_url {url:"<node id>", writeToDisk:true}`.

## One-time setup (once per machine)

With the CLI installed, run **`dtwin init`** in the root of the project being built (add `--mcp` to also register
the MCP server; `--dry-run` to preview). It creates `design/` and `design/export/`, writes `design/README.md` and
`design/target.json` (the detected stack, or `profile: null` for build-screen to fill in on its first run), makes
sure a bridge token exists, installs the Figma plugin's per-user copy, merges `.mcp.json` without overwriting
anything, and prints the steps that are clicks in Figma.

Anything else — no CLI yet, a step to do by hand, an upgrade → `references/setup.md`.

## Your own house rules

The plugin's rules decide fidelity: where the export gives a value, it wins. Where the export is silent — the
framework and libraries to use, animation, hover/focus/pressed treatment, responsive behaviour, empty and error
states, which components to prefer — your project decides. Put those house rules in your own skill
(`.claude/skills/`) or `CLAUDE.md`, which load beside this plugin, or in `design/profile.md`: build-screen,
audit-design and sync-design read it after the bundled profile, and it wins where the two differ. Write only your
additions and changes there; don't fork a bundled profile, which then stops getting fixes. Accessibility is never
waived by either.

## Where the long-form docs live

**Without a clone of the Design Twin repo, the reference is `dtwin --help` (plus each command's own `--help`) and
the skills in this plugin**, whose references live inside the installed plugin and are always readable. The
repository docs — `README.md` (workflow, config-map shapes), `bridge/README.md` (full CLI + MCP surface, token,
daemon, limits), `figma-plugin/README.md` (the plugin's UI and outputs), `ARCHITECTURE.md` (CLI vs MCP front-ends,
security) — are for a user who actually has a clone. Importing the Figma plugin does not need one:
`dtwin plugin install` puts the plugin's manifest in a per-user folder.

## Subagents this plugin ships

- **`designtwin:screen-builder`** — builds one screen with `build-screen` preloaded, in its own context. Used for
  multi-screen fan-out.
- **`designtwin:visual-verifier`** — renders a built screen, measures every node against the design's own numbers,
  checks that every component on the frame was actually built and that every designed interaction works, and writes
  the measurements to `design/verify/`. It returns measurements rather than a verdict: `verify-screen.js --compare` computes that, so "pass" is never
  something anyone asserts. Never edits app code. If the probe exits 3 (no usable browser), the
  install line it prints is the user's call; a Chromium they already have cached works too —
  `verify-probe.js --browser-path <executable>` (on macOS the binary inside the `.app`, `…/Contents/MacOS/…`; only
  guaranteed with the bundled Chromium).

## Then run it, and related skills

- **Get the design out of Figma:** `/designtwin:extract` — it owns path selection, the discover-then-scope order
  and the manifest check afterwards, so hand off to it rather than reciting commands here. Also a theme file from
  the Figma tokens (CSS variables, or Swift / Kotlin / Dart / TS): "set up my theme from Figma".
- **Then check the design is buildable (states, tokens, a11y, designer questions):**
  `/designtwin:audit-design <screen>`.
- **Then build a screen from it:** `/designtwin:build-screen <screen>` — it handles multi-screen fan-out itself (one
  layer per subagent, so each screen's large JSON stays out of the main context).
- **Only check a built screen against its design (no code changes):** `/designtwin:verify <screen>` — it runs the
  `designtwin:visual-verifier` agent and lists the differences with evidence;
  `@agent-designtwin:visual-verifier` reaches the agent directly.
- **Make or change something in the Figma file** (a new screen from the file's components and variables, a fix by
  id, a brand colour changed once): `/designtwin:design-in-figma` — it needs the MCP server, and the designer ticks
  **Allow edits** in the plugin window.
- **The design changed after you built it:** `/designtwin:sync-design <screen>` — diffs the old and new export and
  patches only what moved, keeping your hand edits. Commit `design/` so there is always a previous export to diff
  against.

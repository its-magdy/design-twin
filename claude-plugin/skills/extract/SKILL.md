---
name: extract
description: Gets a design out of Figma onto disk as JSON + assets through the local "Design Twin" plugin (free plan, no Figma API). Use whenever the user wants design data pulled, exported, refreshed or re-pulled ("pull the login screen", "export this frame", "get the design system", "grab the components", "get me the colors", "set up my theme from Figma"), or a build task needs files that are missing from design/export/ or stale. Runs before any code, then hands off to build-screen. For a built screen whose design changed, use sync-design (it snapshots before re-pulling).
argument-hint: "[what to pull: page, frame name, node id or Figma URL]"
---

# Extract a design from Figma

Get design data onto disk. Nothing here writes code: that's `build-screen`.

**The export runs locally.** The Figma plugin's `allowedDomains` names only `ws://localhost`, so design data goes
only to the local bridge: no Figma API key, no cloud service in between. What the coding agent then sends to its
model is up to the agent.

## Before anything: is the plugin running?

Every path needs the **Figma file open with the "Design Twin" plugin running**. None of this is headless: the
plugin *is* the reader. Not started: Figma desktop → **Plugins → Development → Design Twin**. Not imported yet:
one-time setup, `/designtwin:help`.

## References — load on demand

`<scripts>` in these files means `${CLAUDE_PLUGIN_ROOT}/scripts`, and `<plugin>` means `${CLAUDE_PLUGIN_ROOT}`
(Claude Code writes the real path here, not there).

| File | Load it when |
|---|---|
| `references/cli.md` | Pulling with the `dtwin` CLI. |
| `references/mcp.md` | Pulling through the MCP tools. |
| `references/pulls.md` | The pull is not one plain screen: the cases listed under "Discover, then scope". |
| `references/design-system.md` | Pulling a design system or a library, or asking which libraries the file uses. |
| `references/what-landed.md` | Checking a pull past the short form below: the other `manifest` keys, a warning that component properties could not be read, what a page pull writes, `pages/index.json` rows, `variables.json`, a pull's `warn` lines, asset names. |
| `references/resolve-screen.md` | Finding a pulled screen by the name the user types. |
| `references/cross-check.md` | A pull produced a screen and a design system: what each cross-check finding means and what it changes. |
| `references/theme-tokens.md` | Turning the variables into a theme file: which input, what `tokens.js` writes, `--check`, `--lookup`. |
| `${CLAUDE_PLUGIN_ROOT}/skills/help/references/troubleshooting.md` | Something failed: bridge offline, `EADDRINUSE`, empty library list, 401. Load it rather than debugging from memory. |

## Where things land

`dtwin` writes to **`design/export/` and nowhere else**. Everything beside it under `design/` — `target.json`,
`codeconnect.local.json`, `plan/`, `audit/`, `verify/` — is decisions and evidence a human or a later step owns, and
no pull touches them. So `rm -rf design/export && re-pull` is the way to recover from a bad export, and it does not
take the hand-mapped component map with it. `design/README.md` (written by `dtwin init`) says the same.

A project created before this split keeps its export directly in `design/`; every tool still finds it, and
`dtwin doctor` says which layout it found.

## Pick a path

Three ways to get data out, each with the same order and the same checks below:

- **Manual** — click the plugin's export buttons. **Default to it when the bridge isn't already working**: it
  needs zero setup and always works, and walking a user through CLI/token setup mid-task is worse than clicking the
  buttons.
- **The `dtwin` CLI** — one-shot, or held open as a daemon with `dtwin serve` for several pulls in a row. Load
  `references/cli.md`: where `dtwin` comes from, `dtwin help`, what a run prints, a command that stalls or hangs.
- **A registered MCP server** — load `references/mcp.md`: tool names, the call order, and `writeToDisk: true`, the
  simplest way to get files in an MCP session.

No connection working yet: the **help** skill opens one. **Port 8787 has one owner at a time, and the owner
shares**: while the MCP server, a `dtwin serve` daemon or another `dtwin` command holds it, ordinary `dtwin` commands route through it.

## Discover, then scope — never open with a whole-file pull

A full pull on a real design file is enormous and mostly irrelevant to the task. Spend two cheap calls to find the
one frame you need:

```
dtwin list                    # pages + their top-level LAYERS, with ids
dtwin list children <id>      # peek inside one node before committing
dtwin screenshot <id>         # look at a candidate before paying for a pull
dtwin pull --node <id>         # then deep-pull ONE screen (writes design/export/…)
dtwin pull --page <id>         # or a whole page
```

- **`dtwin list` reports LAYERS, not screens.** Its top-level array carries SECTION, GROUP, INSTANCE, TEXT and
  RECTANGLE alongside FRAME, and on a sectioned file the real screens are one level *deeper*, inside SECTIONs
  9,000-36,000px wide. The summary line breaks the count down by type and the JSON carries `type` per row; when you
  see SECTIONs, `list children <section id>` is the next call, not a pull.
- **The output directory is positional and defaults to `design/export`** (`FIGMA_EXPORT_DIR` moves that default).
  `dtwin pull` writes there; never `--out`, and never bare `design`, which makes a parallel export tree nothing else
  reads. **One export directory holds one Figma file's design system**: give a second file its
  own (`dtwin pull <dir>`; MCP `outDir`), or it replaces the first's. The port is chosen only by `FIGMA_BRIDGE_PORT` (8787/8788/8789).
- **A state you need may be a sibling frame, not a missing design.** Before reporting "there is no
  populated/empty/error state", run `dtwin list children <the parent section>`. The populated state often sits
  beside the empty one, named for what it holds rather than for the screen beside it — a three-second sweep answers
  what would otherwise be a blocking designer question.

**Any of these → load `references/pulls.md` first:**

- A command refuses with "2 Figma files are connected to the bridge — say which one to use". Not a failure: more
  than one Figma file is open, and every command needs `--client <connId|part of the file name>`
  (`dtwin list clients`).
- Several frames share a name. Don't take the first id: tell them apart by the listing's `title` /
  `distinctTexts` or a `dtwin screenshot <id>` of each, and ask the user if that doesn't settle it.
- A re-pull after the designer edits: ask what changed first (`dtwin changes`).
- Not a screen or a page: a design system (`dtwin pull --design-system`), a library's catalog
  (`--as-library "<name>"`), component variant looks (`--variant-visuals`), or which libraries the file draws on
  (`dtwin list libraries` — the slowest read there is, never a warm-up) → `references/design-system.md`.

## Check what landed before declaring success

Every export doc carries a **`manifest`**. Read all of it, not just the three fields that are obviously about
failure:

| key | what a non-zero value means |
|---|---|
| `nodes` | how much tree you got |
| `truncated` | the export did not finish the tree — treat as a failed pull (`skipped` = `truncated` + `unreadable`) |
| `unreadable` | that many layers (or table cells) Figma could not read: each is a stub marked `unreadable`, also counted in `skipped`. The rest of the export is good. The warnings name them: ask the user to fix them in Figma, then pull again. Nothing about a stub may be guessed. |
| `assetsFailed` | a render failed and nothing replaced it |
| `warnings` | read every line |
| `assetsGeometry` | that many VISIBLE nodes took the **fallback** path: the render failed and their vector paths were inlined instead (any fallback warns and names them). `assetsFailed` stays 0, so the three obvious fields say "clean" while some of the nodes took a degraded route. Expect to hand-check those nodes. |

`assetsHidden`, `hiddenNodes`, `assetsGeometryFaded` and `assetsSkippedInvisible` are normal, not failures; what
each counts is in `references/what-landed.md`.

**What a `--node` pull (or a selection) writes** — a page (`references/what-landed.md`) or design-system pull
(`references/design-system.md`) writes other files:

- `design/export/pages/<Page>/<Screen>__<node-id>.json`, with `….vars.json` (the tokens this screen binds) and
  `….assets.json` (the assets it uses) beside it, and a row in the **root** `design/export/pages/index.json` — read
  that index rather than reconstructing filenames.
- `design/export/variables.json` (it accumulates across pulls), `design/export/assets/` and
  `design/export/SCHEMA.md` — the scripting quick keys; read it before scripting against these files (a walker, a
  count, a check).
- **No `design/export/design-system/`** — that directory needs its own pull, and its absence here is normal, not a
  failed export.

**Check the reference screenshot landed.** Every export renders one PNG per top-level frame and points at it from a
`reference` field (`nodes[0].reference` on a single-screen pull: `assets/<id>_ref.png`, relative to the export
dir). `build-screen` validates against it, so confirm the file exists. Only if `reference` is absent (the manifest
`warnings` will say so) ask the user to export a PNG by hand (Figma right-click → Export).

**Read the `warn` lines of a pull** (MCP: `wrote.warnings`). A `STALE:`, `MISSING:` or `UNDATED:` line, a design
system that belonged to another Figma file, or an index kept as `<file>.broken`: what each means and what to do is
in `references/what-landed.md`.

**Later, by the name a user types:** the visible title is very often not the Figma layer name, so every skill
resolves a screen with
`bun --no-install --no-env-file "${CLAUDE_PLUGIN_ROOT}/scripts/resolve-screen.js" <exportDir> "<name-or-id>" design/plan`
(`references/resolve-screen.md`). A screen never pulled has no title yet: its first pull is by node id.

## Is this screen even from that design system?

Pulling the design system and then pulling a screen does **not** mean the two are related — both may be copies of
one original (names and values line up while every key differs), or the screen may consume a library you never
exported. One command answers it:

```bash
bun --no-install --no-env-file "${CLAUDE_PLUGIN_ROOT}/scripts/cross-check.js" design/export/pages/<Page>/<Screen>__<id>.json \
  --design-system design/export/design-system
```

Run it after any pull that produced both, and report its blockers and every warning that carries a `confirm`
question (asked, with the default the build takes) before offering to build. Read `references/cross-check.md` before
you report: what each finding means and what to do about it. `/designtwin:audit-design` runs the same pass.

## Tokens → a theme file the app can import

"Get me the colors" is not finished when the raw variables land — nothing in the app can import those. Turn them
into the stack's own theme file once, instead of re-mapping values on every screen:

```bash
bun --no-install --no-env-file "${CLAUDE_PLUGIN_ROOT}/scripts/tokens.js" <tokens.json> <dir> [--web tailwind | --native swiftui|compose|flutter|react-native]
```

Which `tokens.json` to feed it changes the values, not just the coverage — read `references/theme-tokens.md` before
generating.

## Then hand off

Report briefly: what landed, anything the manifest flagged, whether the PNG exists, and any cross-check blocker or
`confirm` question. Then **`/designtwin:audit-design <screen>`** to check the design is buildable (missing states,
contrast, touch targets, designer questions) — its `prototype-target-not-exported` names the dialogs and overlays
the screen opens that nobody pulled: pull those too — and **`/designtwin:build-screen <screen>`** to build it.

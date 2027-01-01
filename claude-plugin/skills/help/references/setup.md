# One-time setup (once per machine) and upgrading

Loaded from the `help` skill. The shortcut is `dtwin init` (in the skill); this file is the manual version, step by
step, and the upgrade order.

## Contents
- Bun first
- This Claude Code plugin
- 1. Install `dtwin`
- 2. Import the Figma plugin, once
- 3. Pick an export path (manual, CLI and its token, MCP registration)
- 4. (Optional) config maps
- Upgrading: all three parts together

## Bun first, whichever export path

The plugin's scripts and hooks, the `dtwin` CLI and the MCP server all run on **Bun ≥ 1.4.2** (Node is not
supported). Install it from https://bun.sh/install — `curl -fsSL https://bun.sh/install | bash` (macOS, Linux) or
`powershell -c "irm bun.sh/install.ps1 | iex"` (Windows) — and restart Claude Code so `bun` is on its PATH. The
plugin's SessionStart hook prints this when `bun` is missing or older than 1.4.2.

## This Claude Code plugin

It is installed if the `help` skill loaded. On another machine: `claude plugin marketplace add
its-magdy/design-twin`, then `claude plugin install designtwin@designtwin-marketplace`.

## 1. Install `dtwin`

It also carries the Figma plugin, so even the manual export path wants it. `which dtwin`; if it isn't there:

- `bun add -g @design-twin/dtwin` (it needs Bun on PATH, even installed with npm; `dtwin` lands in `~/.bun/bin`), or
- `brew install its-magdy/tap/dtwin` (Homebrew installs Bun with it; `brew upgrade` keeps both current, and the
  paths `dtwin init` writes survive it), or
- in a clone of the Design Twin repo `bun install`, then `bun link` inside `bridge/` — or use
  `bun --no-install --no-env-file <the clone>/bridge/src/figma-pull.ts` in place of `dtwin` (the two flags keep the
  project's `.env` and Bun's auto-install out of it, as the linked `dtwin`'s shebang does).

`dtwin --version` confirms it.

## 2. Import the Figma plugin, once

Quickest: `dtwin plugin import` installs it, puts the manifest's path on the clipboard, opens Figma desktop and
prints the clicks left (no tool can click Import for the user; with the MCP server, `figma_status` returns the same
steps as `setup` while nothing is connected).

Step by step: `dtwin plugin install` (or `dtwin init`) copies it to a per-user folder that never moves
(`<config dir>/figma-plugin`, beside the bridge token) and prints its `manifest.json` (`dtwin plugin path` prints it
again; `--open` shows it in Finder / Explorer). Figma desktop → **Plugins → Development → Import plugin from
manifest…** → pick that file (the folder is hidden: ⌘⇧G in the macOS file picker, or paste the path into Windows'
File name box). In a clone of the Design Twin repo, import its `figma-plugin/manifest.json` instead.

Later versions replace the files in place (`dtwin plugin update`, step 4 of Upgrading below; a `dtwin` that starts a
bridge refreshes the copy too) — with Plugins → Development → Hot reload plugin on, reopening the plugin runs them
(with it off, Figma keeps the old code); re-import only if a new permission still does not work after that. Already
imported from somewhere else (the package folder, an old clone)? Remove that one in Plugins → Manage plugins;
`dtwin plugin status` says which copy is current.

## 3. Pick an export path

- **Just one screen, no bridge** → click the plugin's export buttons and save the downloads into `design/export/`.
  Done.
- **The CLI** → there is no token to make by hand: the first bridge start generates one, saves it per-user
  (`~/.config/design-twin/bridge-token`, `0600`; `%APPDATA%` on Windows) and prints it once — paste it into the
  plugin's **Bridge token** field (Save) and neither side asks again. `dtwin token show` reprints it,
  `dtwin token rotate` replaces it, `dtwin token` says which token is in play without disclosing it (flag forms:
  `--show-token` / `--rotate-token` / `--token-status`). Then `dtwin doctor` to confirm the plugin connects, and
  `dtwin list` to see what's there.

  One bridge serves **several Figma files at once** — each open plugin window is one client. With more than one
  connected, every command that reaches the plugin needs `--client <connId|part of the file name>`, or it refuses
  rather than guessing; `dtwin list clients` is the address book and `dtwin doctor` says when you will need it.
  (MCP: a `client` argument on each tool.) A partial file name is the form to reach for: `figma.fileKey` is gated to
  private plugins, so on a self-imported plugin it is `null` and cannot address anything.
- **Live MCP tools in the project being built** → same install and token as the CLI, plus a `.mcp.json` *in that
  project*: run `dtwin init --mcp` there. It writes a `designtwin` entry running the installed `figma-mcp.ts` on Bun
  (`command`: the absolute `bun`, `args`: `["--no-install", "--no-env-file", "<package>/src/figma-mcp.ts"]` —
  `<package>` is the installed package, `bridge/` in a clone); restart Claude Code in that project and approve the
  `designtwin` server when it asks (`/mcp` shows its status). No token goes in that file — the MCP server reads the
  same per-user stored token.

## 4. (Optional) config maps

So the agent reuses your components/tokens instead of regenerating:

- `design/target.json` — the stack, auto-detected if absent.
- `design/tokens.json` — Figma variable → your code token, hand-authored. Do NOT confuse it with the generated
  `design/export/design-system/tokens.json`, which is Figma's own raw values.
- `design/codeconnect.local.json` — the component map. Scaffold it with
  `bun --no-install --no-env-file "<plugin>/scripts/map-bootstrap.js" design/export/design-system/components.local.json --out design/codeconnect.local.json`
  (`<plugin>` is the installed plugin folder; the skill that sent you here gives its real path).

`build-screen` documents all three. Both `design/export/design-system/` paths above exist only after a
`dtwin pull --design-system` (or a full pull) — see `pull-output.md`, beside this file.

## Upgrading: all three parts together, in this order

A `dtwin serve` daemon and Claude Code's MCP server keep running the version they started with, so they are stopped
on the way:

1. `bun add -g @design-twin/dtwin@latest` (or `brew upgrade dtwin`).
2. `dtwin --stop`.
3. Quit Claude Code.
4. `dtwin plugin update`.
5. In Figma, close the plugin and run it again, with Plugins → Development → Hot reload plugin on.
6. `claude plugin marketplace update designtwin-marketplace`, then
   `claude plugin update designtwin@designtwin-marketplace`.
7. Start Claude Code again.

From inside a session, tell the user that steps 3 and 7 end it, and let them run the steps. When steps 2 and 3 were
skipped, the updated `dtwin` refuses to work through the earlier one: its error says "an older dtwin … is still
running" and names `dtwin --stop`, and `dtwin doctor` shows the same on its Daemon line.

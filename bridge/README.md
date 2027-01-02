<!-- npm renders no <picture> and no repo-relative paths: one absolute PNG, dark ink on its own white tile so it reads in npm dark mode too. -->
<img alt="Design Twin" src="https://raw.githubusercontent.com/its-magdy/design-twin/main/assets/wordmark-light.png" height="56">

# Design Twin — `dtwin`

> Figma ↔ code with Claude Code, on the **free** Figma plan. No REST API key, no cloud service in between: the plugin
> hands the design to your coding agent over localhost, and the agent can write back to the file.

`@design-twin/dtwin` is the **`dtwin` CLI** (pulls a design onto disk) and the **MCP server** (the same reads as live
tools, plus the only write path) of [Design Twin](https://github.com/its-magdy/design-twin). It also ships the Figma
plugin they talk to. The bridge is local and loopback-only: the plugin's UI iframe (its window) is a WebSocket **client**,
and these processes are the **server** (`127.0.0.1:8787`). Nothing touches the internet. See
[ARCHITECTURE.md](https://github.com/its-magdy/design-twin/blob/main/ARCHITECTURE.md) for the full design.

**Quick start**, in the project you are building, after the install below:

```
dtwin init --mcp   # design/, the bridge token, the Figma plugin's copy, a .mcp.json entry
dtwin plugin import  # once: path on the clipboard, Figma opened, then Plugins → Development → Import plugin from manifest…
dtwin token show   # paste into the plugin: Connect to Claude Code (optional) → Bridge token → Save
dtwin doctor       # checks everything and names the next step
dtwin list         # then: dtwin pull --node <id>
```

For the Claude Code skills (audit, build, verify, sync, and designing in Figma through `figma_write`), see the
[project README](https://github.com/its-magdy/design-twin#readme): its
[first screen in 5 minutes](https://github.com/its-magdy/design-twin#first-screen-in-5-minutes) goes from install
to a built screen, and [known limitations](https://github.com/its-magdy/design-twin#known-limitations--platform-support)
covers what it needs (Figma desktop, Bun) and where it runs.

- [Install (once)](#install-once)
- [Set a project up: `dtwin init`](#set-a-project-up-dtwin-init)
- [Commands at a glance](#commands-at-a-glance)
- [The Figma plugin: `dtwin plugin`](#the-figma-plugin-dtwin-plugin)
- [Seed the component map from Code Connect: `dtwin seed`](#seed-the-component-map-from-code-connect-dtwin-seed)
- [Something not working: `dtwin doctor`](#something-not-working-dtwin-doctor)
- [Read: figma-pull (CLI)](#read-figma-pull-cli--recommended-for-bulk-extraction)
- [Write / interactive: figma-mcp (MCP over stdio)](#write--interactive-figma-mcp-mcp-over-stdio)
- [Notes / limits](#notes--limits)

## Install (once)
It needs [Bun](https://bun.sh/install) ≥ 1.4.2 (`engines.bun`) on your PATH; Node is not supported. Install Bun
first (`curl -fsSL https://bun.sh/install | bash`, or `powershell -c "irm bun.sh/install.ps1 | iex"` on Windows), then
the package, `@design-twin/dtwin`, from npm:
```
bun add -g @design-twin/dtwin   # puts `dtwin` in ~/.bun/bin (on your PATH via the Bun installer)
```
`npm i -g @design-twin/dtwin` installs the same thing, but `dtwin` still runs on Bun: without Bun on PATH it stops at
`env: bun: No such file or directory`. The package also carries the built Figma plugin, which `dtwin plugin install`
(or `dtwin init`) copies to a per-user folder for you to import once — see [The Figma plugin: `dtwin plugin`](#the-figma-plugin-dtwin-plugin) —
and the design-to-code bundles the MCP server's `design_get_component` / `design_drift_lint` load (`layer/`).

Or with Homebrew (macOS, Linux), which installs Bun for you and keeps both up to date with `brew upgrade`:
```
brew install its-magdy/tap/dtwin
```
The formula installs the same npm package into Homebrew's prefix; every release updates it. Paths `dtwin init` writes
(the `.mcp.json` server entry) are spelt through `$(brew --prefix)/opt/dtwin/…`, which
survives an upgrade — not the versioned `Cellar/dtwin/<version>/` folder the next `brew upgrade` deletes. The Figma
plugin is imported from its per-user copy (`dtwin plugin`), which `brew upgrade` leaves where it is.
The package carries its own `bun.lock` (the versions and sha512s this repo's lockfile pins, dependencies of
dependencies too), and the formula installs from it with `--frozen-lockfile`. So a Homebrew install gets the exact
dependency tree the release was tested with, never a newer one published since. `bun add -g`, `npm i -g`, `npx` and
`bunx` do not read a package's own lockfile and resolve the dependency ranges fresh.

Or from a clone (to work on the code):
```
git clone https://github.com/its-magdy/design-twin.git && cd design-twin
bun install --frozen-lockfile   # @modelcontextprotocol/server (+ zod), for every workspace
cd bridge && bun link           # puts `dtwin` in ~/.bun/bin (on your PATH); nothing to build
```
Or skip the link and run `bun --no-install --no-env-file /path/to/design-twin/bridge/src/figma-pull.ts` wherever
this README says `dtwin` (those two flags are what the bin's shebang adds: without them, Bun loads the `.env` of the
project you run it in and may fetch a missing package from the registry).
The `dtwin` bin's shebang needs an `env` that understands `-S` (GNU coreutils ≥ 8.30, macOS, FreeBSD). Where it
does not (BusyBox — Alpine and other minimal images), `dtwin` fails before Bun starts; run it as
`bun --no-install --no-env-file "$(command -v dtwin)" …` (or the path above) instead.

The plugin manifest allows the bridge in **both** dev and published builds
(`allowedDomains: ws://localhost:{8787,8788,8789}`). Those three ports are the only ones the plugin can dial — `FIGMA_BRIDGE_PORT` is
validated against them and exits rather than binding a port nothing could ever reach.

> **Library reads need the manifest's permission.** The manifest declares `"permissions": ["teamlibrary"]`,
> without which Figma denies the team-library APIs. A plugin still running an older manifest keeps working
> and simply returns **no libraries** — a silent empty result, not an error. If `--list-libraries` /
> `figma_list_libraries` shows nothing, turn on Plugins → Development → **Hot reload plugin** and reopen the plugin;
> if it is still empty, re-import the manifest `dtwin plugin path` prints (Plugins → Development → Import plugin from
> manifest…). Updates need no re-import: `dtwin plugin update` (or any dtwin that starts a bridge) replaces the files
> in place, and with hot reload on, reopening the plugin runs them — a changed manifest's permissions included.

### Bridge token (required)
The bridge authenticates every connection with a shared token — loopback binding alone is not
access control (a sandboxed browser iframe on any site the user visits sends `Origin: null` and
could otherwise drive the plugin), so the token is the real gate.

**You do not have to set anything up.** The first time a bridge starts it generates a token, saves it,
prints it once, and reuses it forever after. Paste it into the plugin's **Bridge token** field, under the
window's collapsed **Connect to Claude Code (optional)** section, and press **Save** (the plugin keeps it
per-user in `clientStorage`); neither side asks again.

```
dtwin --token-status    # where it lives, which source wins, its fingerprint — never the token
dtwin --show-token      # print the token itself (stdout only, so `dtwin --show-token | pbcopy` works)
dtwin --rotate-token    # replace it — you must then re-paste it into the plugin
dtwin --forget-token    # delete it; the next bridge start mints a new one
dtwin --token-file <p>  # read the token from <p> for this run instead of the stored one
```

Rotating or forgetting the saved token applies to what is already running, too. Plugins connected with the old token are
disconnected, and `dtwin serve` stops (start it again). A running MCP server needs no restart: its next tool call uses
the new token. After `--forget-token` its tool calls fail until a token is saved again (`dtwin --rotate-token` saves and
prints one); it does not mint one itself. A server started with `FIGMA_BRIDGE_TOKEN` or a token file keeps that token
until it is restarted.

**Where it is stored**

| OS | Path |
|---|---|
| macOS / Linux | `$XDG_CONFIG_HOME/design-twin/bridge-token`, else `~/.config/design-twin/bridge-token` |
| Windows | `%APPDATA%\design-twin\bridge-token` |

Written `0600` (owner only) in a `0700` directory, atomically. `DESIGNTWIN_CONFIG_DIR` overrides the
directory outright — for a container, a CI runner, or a test.

**Precedence** — first match wins:

1. `--token-file <path>`, else the path in `FIGMA_BRIDGE_TOKEN_FILE`
2. `FIGMA_BRIDGE_TOKEN` (the CI / ephemeral escape hatch)
3. the saved file
4. otherwise: generate one, save it, print it once

There is deliberately **no `--token <value>` flag**. Process arguments are world-readable through
`ps` and `/proc/<pid>/cmdline`, so a value flag would hand the secret to every other user on the
machine for as long as the command runs. A *path* is not a secret; the file it points at is.

`FIGMA_BRIDGE_TOKEN` works and wins over the file. It is not the recommended setup, for two reasons: exported environment variables
propagate to every child process and leak into logs, and it has to be re-exported in every shell.
When both are present and differ, `--token-status` says so explicitly — a saved token silently shadowed by an
env var is otherwise a genuinely confusing state to debug.

`--token-status` and the token line of `dtwin doctor` report the token a bridge would use, by the precedence above:
with `FIGMA_BRIDGE_TOKEN_FILE` set they name that file (`tokenFile` in the JSON, `activeSource: "token-file"`). A
token file that is set but missing, unreadable or empty stops every bridge (nothing falls back to the next source):
`--token-status` then prints `problem` and no fingerprint, and doctor fails its token line.
Where a setting is in the way (that file, or a token that wins over the saved one), both give the step that takes it
away and the source a bridge uses after it, which is the next one set in the list above (`next` in the JSON).

`dtwin --token-status --token-file <path>` answers for a run that is given that file, as `--show-token` does.
`tokenFileSetting` in the JSON is what named the file, `--token-file` or `FIGMA_BRIDGE_TOKEN_FILE`, and `problem` and
a bridge's own error name the same one. The line `saved token:` gives the file of the saved token (`path` in the
JSON); "the token file" is always the one a setting points at. `--rotate-token` and `--forget-token` change the saved
token only, so they refuse `--token-file`; `dtwin doctor` does not take it (set `FIGMA_BRIDGE_TOKEN_FILE`).

**How the plugin uses it.** It never sends it. The plugin dials ports 8787–8789 in turn, and any program on
the computer could be listening on one, so each connection starts with a handshake in which both sides prove
they hold the token without showing it (HMAC-SHA256 over a fresh random value from each side, the port and the
time of the dial). Until the bridge has proved itself the plugin runs nothing it asks and sends it nothing about
the file; until the plugin has, the bridge does not list the connection and routes nothing to it. A refused proof is
closed with code `4401`, a handshake that takes over 5 seconds with `4408`, one that was dialled before the
bridge was listening with `4409` (the plugin just redials), and at most 8 connections may wait in it at once (one
more pushes out the oldest, closed with `1013`). The proof names the port, so forwarding the bridge to a
*different* port number does not work. The bridge listens on `127.0.0.1` and `[::1]`; if another program has the
port on either, it is "already in use".

What the plugin's window says when something answers but it does not connect:

| Pill | What answered |
|---|---|
| `token rejected` | most likely dtwin with a different token (a plugin older than 0.2.0: any dtwin, see below) |
| `update dtwin` | most likely a dtwin up to 0.3.1, which cannot prove itself — update it and restart it (`dtwin --stop`, and quit and reopen Claude Code) |
| `not dtwin` | something that could not prove it is your dtwin |
| `not answering` | something that took the connection but did not finish the handshake: a busy dtwin, or another program |

It goes on trying the other ports meanwhile.

**Older versions.** Update the plugin together with `dtwin`, in the order under [Upgrading](#upgrading). A plugin from
0.2.0 to 0.3.1 sends the token itself as its first frame; the bridge accepts that until 0.5.0 and logs a line asking you
to update.

A plugin older than 0.2.0 puts the token in the URL (`?token=…`) and is refused, whatever that token is. Its window says
`token rejected`, but pasting the token again does not help: reopen the plugin with Plugins → Development →
**Hot reload plugin** on. If it still says so, `dtwin plugin status` says which folder it must be imported from, and
whether to run `dtwin plugin update`. The bridge logs this once, and `dtwin doctor`, `dtwin list clients`,
"not connected" errors and `dtwin --show-token` (on stderr) say it while such a plugin is trying to connect. A client
that is not the plugin gets an HTTP 401.

**What this protects against, and what it doesn't.** The `0600` file stops *other users* on the
machine. It does not stop another process running as *you* — only an OS keychain would, and this
bridge deliberately doesn't use one: `keytar` is archived, its live replacements are native binaries
with per-platform install friction, and that is disproportionate for a loopback token that grants no
authority beyond driving a Figma plugin you already have open. If that trade doesn't suit your
environment, keep the token in your own secret manager and pass `--token-file`.

## Upgrading

Update `dtwin`, the Figma plugin and the Claude Code plugin together, and restart what is running: a `dtwin serve`
daemon and Claude Code's MCP server keep running the version they started with.

```bash
bun add -g @design-twin/dtwin@latest                       # 1. update dtwin (or: brew upgrade dtwin)
dtwin --stop                                               # 2. stop the dtwin that is still running
                                                           # 3. quit Claude Code
dtwin plugin update                                        # 4. update the Figma plugin's files
                                                           # 5. in Figma: close the plugin and run it again
claude plugin marketplace update designtwin-marketplace    # 6. update the Claude Code plugin
claude plugin update designtwin@designtwin-marketplace
                                                           # 7. start Claude Code again
```

Step 5 needs Plugins → Development → **Hot reload plugin** on. [`docs/setup.md`](../docs/setup.md#upgrading) says what
each step is for.

**A dtwin does not work through another version.** Every process that holds the bridge says its version on the shared
socket. A command or MCP session that finds the bridge held by another version (one from before 0.4.0 says none)
sends nothing through it and stops nothing: a command exits 1, and an MCP tool call returns the same text as its error
and tries again on the next call:

```
an older dtwin (from before 0.4.0, pid 4242) is still running and holds the bridge on port 8787; this one is v0.4.0
and does not work through another version. Stop the older one: `dtwin --stop`, then run this again. A Claude Code that
has been open since before dtwin was updated still runs the earlier one as its MCP server, and takes the bridge again:
quit and reopen it too.
```

`dtwin doctor` shows it as a ✗ on its Daemon line, `dtwin status` prints it under the status, and `dtwin serve` exits 1
with it instead of saying that a daemon is already running. `dtwin --stop` stops a daemon of any version. When the
running one is newer, the message says to update the dtwin that asked. A bridge of another version on one of the other
two ports is named in the listings with the same text, and its files are not used. A dtwin up to 0.3.1 has no such
check: it uses a newer bridge that is running.

## Set a project up: `dtwin init`

Run in the root of the project you are **building** (not this repo):

```
dtwin init             # design/ + design/export/, README, target.json, bridge token, next steps
dtwin init --mcp       # …and register this MCP server in ./.mcp.json (merged; a broken entry of ours is repaired)
dtwin init --dry-run   # print what it would do; write nothing, mint no token
```

It lays out the project as two halves, and the split is the point:

```
design/
  export/                  <- dtwin writes ONLY here. rm -rf and re-pull loses nothing.
    pages/<Page>/<Screen>__<node-id>.json    one screen, any pull shape — carries `sourceFile` (the
                                              connected Figma file this pull actually talked to; absent
                                              on a screen pulled before this field existed, never
                                              guessed from another file's export)
    pages/index.json                          every screen pulled, each row also carrying `sourceFile`
    design-system/                            tokens, styles, component catalogs
    SCHEMA.md                                 scripting quick keys (generated beside the data; same text
                                              as the top of ir-fields.md; rewritten only when its text
                                              changes, a SCHEMA.md of your own is never touched)
    variables.json                            the union of every screen's tokens (merged, never replaced)
    replies/                                  MCP answers too long to show whole, and a pull's warnings past 50 (the newest 20)
    assets/                                   named after the Figma layer, deduped by content
  README.md                what dtwin owns vs what you own
  target.json              the stack (profile: null when nothing was detected — build-screen fills it in)
  codeconnect.local.json   Figma component -> your code component. HAND-OWNED.
  plan/ audit/ verify/     decisions and evidence from the skills
```

The two halves live apart so that "delete design/export/ and re-pull" — the obvious way to recover from
a bad export — never touches a hand-mapped component map. Projects created before the split keep
their export directly in `design/`; every command still finds it and `dtwin doctor` says which layout
it found.

It needs no bridge, plugin or free port. It never overwrites: an existing `target.json`, an existing
`designtwin` entry in `.mcp.json` (or this server already registered under any other name), or an
unparseable `.mcp.json` are all left alone and reported. The one exception is an entry of **ours** that
can no longer start — its `bun` or `figma-mcp.ts` is gone (a deleted clone, a `brew upgrade` that removed
the versioned bun it named), or it runs on Node, or bun runs it
without `--no-install --no-env-file`, or it names a versioned Homebrew folder that the next `brew upgrade` deletes, or it runs the package by name (`bunx @design-twin/dtwin mcp`, which fetches it
from the registry or Bun's cache at every start): `--mcp` re-points that entry, under its own key and keeping its other
fields, at this install, and prints `REPAIRED …` with what was wrong (`--dry-run` only prints it). The entry
names the bun on your PATH when that is the bun running init (`~/.bun/bin/bun`, Homebrew's
`/opt/homebrew/bin/bun` — paths that survive an upgrade), else the running bun's own path. Run from a
`bunx` cache (`bunx @design-twin/dtwin init`), `--mcp` refuses to register anything: Bun replaces or deletes that
cache on its own, so install the package for good first. The server is registered as `designtwin`,
never `figma` — that is the name Figma's own MCP server usually has, and Claude Code loads one server
per name, so the two sit side by side. `--mcp` is
opt-in because a registered MCP server holds port 8787 (or the `FIGMA_BRIDGE_PORT` that Claude Code was
started with) for as long as Claude Code runs (`dtwin`
commands still work — they route through it, see "One bridge, shared" below). The two
steps it cannot do — importing the plugin into Figma and pasting the token — it prints.

## Commands at a glance

```
dtwin list                        # what is in the file: pages + top-level frames, with ids
dtwin pull --page Screens         # export ONE page into ./design/export
dtwin screenshot 12:34            # a reference PNG of one node
dtwin doctor                      # something not working? start here
dtwin seed                        # components.json from the Code Connect files in your code (offline)
```

Every command is shorthand for a flag, and **the flags keep working unchanged** — the rest of this
README documents the flags, and either spelling is fine everywhere:

| Command | Same as |
|---|---|
| `dtwin pull [outDir] [flags]` | `dtwin [outDir] [flags]` |
| `dtwin list` · `list pages` · `list libraries` · `list clients` | `--list` · `--list-pages` · `--list-libraries` · `--list-clients` |
| `dtwin list children <id\|url>` | `--children <id\|url>` |
| `dtwin screenshot <id\|url> [--scale N]` | `--screenshot <id\|url>` |
| `dtwin whoami` | `--whoami` |
| `dtwin changes [--since <cursor>]` | `--changes [--since <cursor>]` |
| `dtwin serve` · `stop` · `status` | `--serve` · `--stop` · `--daemon-status` |
| `dtwin token` · `token show` · `token rotate` · `token forget` | `--token-status` · `--show-token` · `--rotate-token` · `--forget-token` |
| `dtwin help` | `--help` |
| `dtwin version` | `--version` · `-v` |
| `dtwin doctor` · `dtwin init` · `dtwin mcp` · `dtwin seed` · `dtwin outline` · `dtwin plugin` | their own entry points (no flag form) |

Every verb has its own page: `dtwin <verb> --help` (e.g. `dtwin whoami --help`, `dtwin serve --help`) prints
that verb's flags and exits without starting a bridge. `outDir` is **positional** (`dtwin pull my-dir`):
`--out` / `-o` / `--output` / `--out-dir` / `--dir` are refused with a hint saying so. The port is chosen
only by the `FIGMA_BRIDGE_PORT` environment variable (8787, 8788 or 8789; there is no `--port` flag, and
`DTWIN_PORT` is not read — `dtwin` and `doctor` warn when it is set).

A command is only recognised as the **first** argument, so `dtwin my-dir` still means "pull into
`./my-dir`". For an output directory spelled like a command, write `dtwin pull list` or `dtwin ./list`.
A first word that is not a verb but is an obvious guess at one (`dtwin export`, `dtwin ls`, `dtwin check`) is
refused with the real verb instead of being taken as an output folder; `dtwin pull export` still exports into
`./export`. The same goes for one slip in a verb (`dtwin lst`, `dtwin lsit`, `dtwin LIST`). A pasted Figma link or a
node id is not a folder either: the refusal names `dtwin pull --node '<link>'`, and `./12-34` is a folder of that name.
One folder per command: a second word, or any word after a command that writes no files (`dtwin whoami x`), is refused.
With no outDir the export lands in `design/export` — the only place cross-check, audit and
build-screen read — or in `FIGMA_EXPORT_DIR` when that is set, which moves it for pulls, `doctor` and the MCP tools
alike. Never pull into bare `design`: that writes a second, parallel export tree beside
`design/export/` (dtwin warns when it sees one).

## The Figma plugin: `dtwin plugin`

The plugin is not on Figma Community; it is imported into Figma **desktop** as a development plugin (Plugins →
Development → Import plugin from manifest…). Figma remembers the manifest's path, so the folder must not move — and a
path inside the npm package does (Bun's and npm's
global folders differ, a Node version manager gives each Node its own, a `bunx` cache comes and goes, an uninstall
deletes it). So the package's plugin is copied to one per-user folder, beside the bridge token, and imported from there
once:

```
dtwin plugin import      # install, put the manifest's path on the clipboard, open Figma desktop, print the clicks left
dtwin plugin install     # copy it to <config dir>/figma-plugin and print the one-time import step (--open shows it)
dtwin plugin update      # the same, then says to reopen the plugin (and when the manifest changed too)
dtwin plugin status      # (default) installed where, and is it this dtwin's? (--json)
dtwin plugin path        # the manifest to import, on stdout
dtwin plugin uninstall   # remove the copied files (then remove the plugin in Figma: Plugins → Manage plugins)
```

`<config dir>` is the bridge token's: `~/.config/design-twin` (or `$XDG_CONFIG_HOME/design-twin`), `%APPDATA%\design-twin`
on Windows, `DESIGNTWIN_CONFIG_DIR` overriding both. The folder is hidden in a file picker: on macOS press ⌘⇧G and paste
the path; on Windows paste it into the File name box. `dtwin init` installs (or refreshes) the copy and prints the same
step. Install writes only the files that differ, each one atomically, under a lock, and is safe to run any number of times.

Figma has no API, command line or link that adds a development plugin, so the import itself is always a click in
Figma's menu. `dtwin plugin import` does everything around it: it installs the copy as above (from a repo checkout it
uses the checkout's own manifest and installs nothing), puts the manifest's path on the clipboard (`pbcopy`;
PowerShell's `Set-Clipboard` on Windows; `wl-copy`, `xclip` or `xsel` on Linux), opens Figma desktop (`open -a Figma`;
`%LOCALAPPDATA%\Figma\Figma.exe` on Windows; Figma has no Linux app), and prints the four clicks left, numbered.
A missing clipboard tool or Figma app is reported, never an error. `--print-only` still installs the copy and prints the
steps, but leaves the clipboard and Figma alone, and `--json`
returns `{manifest, from, install, copied, figmaOpened, steps}`. The MCP server's `figma_status` returns the same
steps as `setup` when nothing is connected, with no side effects.

**Updates need no re-import.** `dtwin plugin update` brings an installed copy up to its own package's files, and so does
every `dtwin` that starts a bridge (a command, `dtwin serve`, the MCP server) — but not one that only uses a bridge
that is already running. So after updating the package, follow [Upgrading](#upgrading): stop what is running, run
`dtwin plugin update`, and reopen the plugin — with Plugins → Development → **Hot reload plugin** on. With it on, reopening runs the replaced
`code.js` / `ui.html` and picks up a changed manifest's permissions too (seen in Figma desktop 126); with it off, Figma
kept running the code it had already loaded. An update whose manifest changed says so, with re-importing as the
fallback if a new permission still does not work. A copy that a **newer** dtwin installed is left as it is, and dtwin
says so: two versions can share the folder (a global one and a project's own). To go back to the older plugin on purpose,
run `dtwin plugin uninstall`, then `dtwin plugin install`. Nothing is created that you did not
install, the network is never touched, and a `dtwin` running from a **repo checkout** never refreshes the copy —
developers import `figma-plugin/manifest.json` from the checkout itself (`dtwin plugin path` prints that one there).
`dtwin doctor` reports the copy as its "Plugin files" check.

## Seed the component map from Code Connect: `dtwin seed`

If the project you are building already has Code Connect files, they are the Figma-component →
code-component map you would otherwise write by hand. `dtwin seed` reads them — template files
(`// url=` + `// component=` + `// source=` headers), `figma.connect(...)` calls, `@FigmaConnect`
(SwiftUI/Compose), and [batch files](https://developers.figma.com/docs/code-connect/batch-files/)
(`*.figma.batch.json`, one object or a list of them) — and fills `components.json`:

```
dtwin seed                     # scan . and merge into design/components.json
dtwin seed src design          # [codeRoot] [outDir]
dtwin seed --dry-run           # scan and report what it would add; write nothing
```

It only reads source files: no bridge, plugin or token, and never the network. The merge is
fill-missing-only — an existing entry's hand-authored fields are never overwritten — and each new
entry leaves `import` and `props` for you to fill in. A mapping that carries only a node id (no
component name) is named through `<outDir>/export/design-system.json` (or `<outDir>/design-system.json` on the
older flat layout), so export the design system first;
without it such mappings are skipped and a warning names them.

A `components.json` that is there but cannot be read — not valid JSON (a merge conflict's markers, a trailing comma), not
an object, or not UTF-8 — is never replaced: the run says why, writes nothing and exits 2, with `--dry-run` too. Fix the file or
move it aside, then run it again. A run that would write also stops when the file was changed while the code
was being scanned.

Each entry has to be an object. When a Code Connect file maps a component whose entry is something else, such as
`"Button": "src/Button.tsx"`, the run names every such entry, writes nothing and exits 2, with `--dry-run` too. `null` counts
as an entry not filled in yet, so it is filled. What no Code Connect file maps, such as a `$schema` or a note, is left as it is.

A batch entry's component is its `component`, else the `// component=` line of its template, else its
`componentName` or `name`; `source` is found the same way, in the entry and then the template. Entries
that share the template's component are filed under their own `componentName` or `name` until an export
names them. A broken entry is left out and the others are still read. The run warns about that, about a
batch file that is not valid JSON or lacks its template, about two Figma components with one name (the
first, or the one already in `components.json`, is kept), and about any other Code Connect file it could not understand (a Figma link kept in
a variable, for example).

In a clone of this repo the same script
also runs directly: `bun bridge/src/seed-components.ts [codeRoot] [outDir] [--dry-run]`.

## Something not working: `dtwin doctor`

Every failure looks the same from outside — a pull that waits, then times out. `doctor` tells the
causes apart, marks each check ✓ / ! / ✗, and gives the one next step:

```
dtwin doctor            # exit code 1 if a check is ✗, or if the plugin check could not run; a note (!) is not a failure
dtwin doctor --wait 30  # wait up to 30s for the plugin to connect (default 10s; it retries every second)
dtwin doctor --json     # { ok, checks: [{ id, title, status, detail, next, skipped }] }
```

`ok` is false when a check is ✗ **or** `skipped` (a check that could not run is marked `skipped: true`, since nothing it
would have verified was: the plugin probe is a ! while something else holds the port, and a ✗ before a token exists).

When `dtwin serve` or the MCP server holds the bridge, doctor asks it about the plugin and answers at once. With `--wait`
it asks again every second until a plugin connects or the time is up. A plugin that has just connected gets up to 2 s to
say its file name, and a daemon that stops answering can add up to about 3 s. It stops early, with a ✗, if the daemon stops
meanwhile.

On a bridge of doctor's own, once a plugin connects, the probe can run up to ~6.5 s past `--wait`: the bridge's settle (so a second
open file is seen), then each file's `hello` (so it is named).

1. **Bun** version against this package's `engines.bun` (≥ 1.4.2).
2. **Bridge token** — saved or not, where, loose file permissions, and whether `FIGMA_BRIDGE_TOKEN` is
   shadowing the saved one. Fingerprint only, never the token.
3. **Daemon** — running or not, and which files are connected to it (on Windows: a note that it is not
   supported there, and why).
4. **Port** (`FIGMA_BRIDGE_PORT`, one of 8787/8788/8789) — free, held by the daemon, held by a bridge that
   does not share (an older version), or held by something unrelated. A daemon of another dtwin version is a ✗ on the
   Daemon line, with the command that stops it (see [Upgrading](#upgrading)). A bridge on one of the other two ports counts
   as the daemon, and the files of every bridge are listed.
5. **Figma plugin** — can it actually connect? If a plugin is running with a *different* token, doctor
   says so with both fingerprints, instead of the "nothing connected" that case otherwise looks like.
6. **Plugin files** — the per-user plugin copy `dtwin plugin` manages: installed or not, where, and whether it
   matches this dtwin.
7. **Project** (the current directory) — `design/`, `design/target.json` and the profile build-screen will use
   (bundled or custom, plus the project's own `design/profile.md` when it exists), which export LAYOUT it
   found, the age of the last export (its newest stamp; stale past 24h), **which Figma files that export mixes**, the component map
   (`design/codeconnect.local.json`, or the older repo-root location), and the `.mcp.json`
   registration (a legacy `figma` key still works; new setups use `designtwin`). A registered entry that
   cannot start — its command or `figma-mcp.ts` missing, Node-shaped (`node`, `npx`), bun
   without `--no-install --no-env-file`, a path in a versioned Homebrew folder, a script in a `bunx` cache, or the package run by name
   (`bunx @design-twin/dtwin mcp`) — is a ✗ naming `dtwin init --mcp`,
   which repairs it. `${VAR}` and `${VAR:-default}` in the entry are expanded the way Claude Code does it; a variable not
   set in this shell is a note, and `init --mcp` leaves such an entry as it is. `DT_TEST_EPHEMERAL_PORT` (a test-only seam) set in the environment is a note too.

   The "which Figma files" line exists because one stamp describes exactly one file, and on a project
   whose screens came from a different Figma file than its design system it would name the wrong one.
   doctor lists every source with its own age — the screens of each Figma file, the design system — and
   when they are more than one Figma file it points at `/designtwin:audit-design`, whose cross-file check
   proves whether the screens and the design system really are the same system. `figma_status`'s
   `snapshot` is the same verdict (bridge/src/export-verdict.ts), so the two never disagree.

It changes nothing: no token is created, no file written. Check 5 opens a bridge for a few seconds,
so it only runs when the port is free **and** a token already exists; when a daemon is up doctor asks
the daemon instead, and when something else holds the port it identifies the holder with a plain HTTP
request (a bridge answers `426`) rather than a WebSocket — a WebSocket client would be registered as a
plugin and disturb whoever owns that bridge.

## Read: figma-pull (CLI) — recommended for bulk extraction

Every direct run ends with `done in 12.4s — waited 9.8s for the plugin to connect · export 2.4s · write 0.2s`
(or `via the running daemon · export (incl. any wait for the plugin) 2.6s` when a daemon answered: the
daemon waits for a not-yet-connected plugin inside the request, so that wait is in the export figure). A long "waited" figure is the plugin
re-dialling a fresh one-shot bridge (it retries every second, one port at a time, slower in a background window), not the export
itself; the line says so past 5 s. `dtwin serve` in another terminal keeps one bridge open and the plugin
connected, so every later command skips that wait.

`dtwin help` (or `--help` / `-h`) prints the quick start, the command table and every flag below, and
exits — no bridge is started, no token minted.
An unknown or mistyped flag is an error with a suggestion (`--lst` → "did you mean --list?"), never
silently ignored — a typo must never fall through to a full pull.

A full pull writes `design/export/design-system.json` as a slim MANIFEST (`exportedAt`/`file`/`colorProfile`,
`files` pointers, `counts`) over the catalog split under `design/export/design-system/`, one file per Figma
concept: `tokens.json` (variable collections → modes → variables), one file per style type —
`styles.paint.json`/`styles.text.json`/`styles.effect.json`/`styles.grid.json`/`styles.animation.json` — (the
separate Paint/Text/Effect/Grid style system, plus custom animation styles), `components.local.json` (components that are real nodes in this
file — a `COMPONENT_SET`'s heavy per-variant node trees, or a standalone `COMPONENT`'s own node tree,
are NOT inlined here; they live in a sibling `design-system/components/<name>__<id>.json`, pointed at
by that entry's `variantsFile`/`nodeFile`, opt-in via `--variant-visuals`; see `design-to-code/get-component.ts`
below), `components.library.json` (`remote: true` —
consumed from a published library, recovered from instances, props possibly inferred) and
`hygiene.json` (the lint report: notes on the file's upkeep, such as unnamed or duplicate components, variant
explosions, broken aliases and `ALL_SCOPES` variables). Every part repeats the
`exportedAt` stamp, so `design-to-code/` reads freshness off whichever part it is handed. The split files sit
in a subdirectory because `design/tokens.json` and `design/components.json` are your
hand-authored, non-regenerable config maps.

```
# from your project root, with the Figma file open + plugin running:
dtwin pull                    # design-system.json + design-system/ + CURRENT-page frames + assets/
dtwin pull --all-pages        # like above, but frame trees from EVERY page
dtwin pull --selection        # just the current selection
dtwin pull --design-system    # ONLY design-system.json + design-system/ — no page
                              # walk, no assets/ (the cheap "tokens only" pull)
dtwin pull --as-library "Acme UI"
                              # the COMPLETE catalog of a LIBRARY file — run this
                              # with the LIBRARY open, not the file that uses it
dtwin pull --node <id>        # ONE node, fully exported (properties + assets) —
                              # see "--node <id>" below
```
**Pull flags.** Each read below is opt-in (it costs extra Plugin-API work) and applies to a pull that walks
nodes (`--node`, `--page`, `--selection`, `--all-pages` or a plain `dtwin pull`):

| Flag | What it adds or changes |
|---|---|
| `--css` | Figma's own computed CSS per node (`getCSSAsync`) |
| `--measurements` | Measurement redlines (spacing specs the designer placed) for the exported page(s); does not require Dev Mode |
| `--plugin-data` | Own-scope plugin data (`getPluginData`) stamped on nodes; usually empty unless the write plane wrote it |
| `--motion` | Motion/animation reads: timelines, manual keyframe tracks, animations, applied animation styles. Can be verbose |
| `--shared-data` | Cross-plugin shared data (`getSharedPluginData`), notably Tokens Studio applied tokens on files without native Figma Variables |
| `--fallbacks` | A 2x PNG of each visible node whose look code cannot draw (a noise/glass/texture/shader effect, a shader paint, a progressive blur, a diamond gradient, a linear-burn/dodge blend, text on a path), pointed at by the node's `fallback` (`assets/<id>_fallback.png`; identical renders share one file), covering its `renderBox` when it has one. A container flattened into one asset gets one when a visible layer inside it qualifies. The node keeps its children and fields. One render per such node |
| `--variant-visuals` | Walks each `COMPONENT_SET`'s variants and records their real layout/fills/radius/tokens/css; slower on large systems. The one read option `--design-system` and `--as-library` also accept |
| `--no-assets` | Skips the per-node SVG/PNG export pass (the dominant cost on a big file); structure and tokens are unaffected, and the manifest reports how many were skipped |
| `--timeout N` | Seconds to allow; see "`--timeout <seconds>`" below |
| `--client <connId\|fileKey\|name>` | Which file, when several are connected; see `--list-clients` below |

The list commands (`list`, `list pages`, `list children`, `list clients`, `list libraries`, `whoami`, `changes`) take
none of the read options: they are refused rather than ignored. `list clients` and `list libraries` print a
table; add `--json` for machine output (the other list commands already print JSON and accept it as a no-op).

**Recommended workflow — discover, then scope.** Never open with a whole-file pull. Work down from
cheap questions to expensive ones, which is also what Figma's own agent guidance recommends
(discover first, then scope):
```
dtwin whoami                   # 0. (optional) which file am I actually connected to?
dtwin list pages               # 1. page NAMES only (near-free — loads no page)
dtwin list                     # 2. WHERE is what — pages + top-level layers (ids)
dtwin list children <id>       # 3. peek inside one frame / SECTION
dtwin pull --node <id>         # 4. pull just that ONE node, real export + its own assets
dtwin pull --page <id>         # 4b. (only for a whole page)
dtwin screenshot <id>          # 5. (optional) visually check ONE component after generating code for it
```
`dtwin list libraries` is a side step, not part of that order (the slowest read): run it to learn which
library owns a token, or before an `--as-library` pull.
In step 2, frames on one page that share name + size (three "Desktop" 1440×1024 screens, say) get the same
`title` and, when titles match too, `distinctTexts` that `list children` gives (see `--children` below), with
one warning per group ("page '…': N frames share name … — told apart by `title`/`childCount`/`distinctTexts`").
`dtwin list` does no recursion except this capped text walk of same-name, same-size frames: frames with no twin are
never walked, and the walks share two budgets for the whole listing (all pages together) — 20000 node reads for
titles and 20000 for `distinctTexts`, so at most about 40000. Past the title budget the remaining colliding frames
get no `title`, and one warning names them. `dtwin list children <page id>` may title more (one page gets its own
budget, but a page whose twins alone spend it titles no more); `dtwin screenshot <id> --scale 0.25` each one still
untitled.
(The flag spellings — `--whoami`, `--list-libraries`, `--list-pages`, `--list`, `--children`,
`--screenshot` — are the same commands; the sections below are titled by flag.)

### `--timeout <seconds>` — waiting for the plugin

Every command that needs Figma first waits for the plugin to connect:
`--timeout <seconds>` bounds that wait as well as the command itself. Without the flag it is 10
minutes at a terminal and 90 seconds when stderr is not a TTY (an agent's shell, CI) — then
`no Figma plugin connected within Ns`, exit 1, with the next step. Once connected, the command has its
own budget: 300 s for a pull or a screenshot, 900 s with `--all-pages`, 120 s for `--selection`,
and 300 s for the list commands. `--timeout N` replaces both the connect wait and that budget with N seconds
(`whoami` always has 120 s once connected).
`--timeout` takes at most 2147483 seconds (about 24 days, the longest delay one JavaScript timer holds);
`Infinity`, `0`, a negative or a larger number is refused with a usage error rather than run as an
export that times out at once.

### `--node <id>` — one node, fully exported

```
dtwin pull --node 123:456                            # -> design/export/pages/<Page>/<Name>__123_456.json
dtwin pull --node "https://figma.com/design/KEY/App?node-id=123-456"   # a pasted link works too
```

A REAL export scoped to exactly one node — the CLI twin of the MCP `figma_export_url` tool ("paste a
link and ask about it," see below). It runs the full `serialize()` walk (the plugin's node-to-JSON tree walk) on that node's subtree and
exports the assets found inside it, exactly as a `--page` pull would for that subtree, just rooted
lower. Accepts a bare id, dash form, percent-encoded id, a nested-instance path, or a whole figma.com
URL — the same lenient parsing `--children`/`--screenshot` use. One node per command: a second, different
`--node` is refused (so is a repeat of any other flag that takes one value; only `--page` is repeatable).

Don't confuse it with its two neighbors:
- `--children <id>` peeks at one node's **direct children only** — no recursion, no assets, for
  deciding whether to pull further. Each row has `childCount`; rows sharing name + size also get a
  `title` (the first visible text), and the listing warns once per such group ("N children share name
  … and size … — told apart by `title`/`childCount`"). When the titles match too, those rows also get
  `distinctTexts` (up to 3 texts that row shows and its twins do not). Like `dtwin list`, the listing has
  two budgets of 20000 node reads, one for titles and one for `distinctTexts`: past the title budget the
  remaining colliding rows get no `title`, and a group with a row the `distinctTexts` budget runs out on gets
  none; one warning names each set. When a row has no `title` or `distinctTexts`, screenshot each candidate.
- `--screenshot <id>` renders a **PNG only** — skips `serialize()` and the asset walk entirely, for
  visual validation after you've already generated code.
- `--node <id>` is the one that actually **exports** — real node tree + real assets, just scoped
  smaller than a whole page.

It is a SCOPE flag like `--page`/`--selection`/`--all-pages`, so it's mutually exclusive with them,
and unlike `--screenshot` it composes with read options (`--css`, `--measurements`, etc.) since it
does a real walk.

It files into the **same `pages/` tree** a `--page` pull writes, so nothing downstream has to know
which pull produced a file:

```
design/export/pages/<Page>/<Name>__<node-id>.json        the screen tree
design/export/pages/<Page>/<Name>__<node-id>.vars.json   exactly the variables THIS screen binds
design/export/pages/<Page>/<Name>__<node-id>.assets.json its assets, with content hashes,
                                                         plus duplicates / monochrome / heavy; rows carry
                                                         name / owner / context / usedBy (search those,
                                                         not file names)
design/export/pages/<Page>/index.json                    merged, one row per screen pulled
design/export/pages/index.json                           merged, one row per screen and one per page
design/export/variables.json                             the UNION of every screen's slice
design/export/assets/                                    shared, deduped by content
```

A pull prints these asset lines: `warn  N node(s) fell back to raw geometry …` (any vector that shows and
still gave no SVG, naming the nodes), `info  N vector(s) at 0% opacity … have no SVG` (their own 0% or that
of a layer above them: Figma gives no SVG there, nothing failed, their outlines are kept as `geometry`, and
the reference picture does not show them; counted in `manifest.assetsGeometryFaded`, not in
`assetsGeometry`), `warn  … too heavy to inline` (or "a raster image embedded in an SVG shell" when it is one), and
`info  N hidden graphic(s) not exported (assetSkipped:"hidden"); M reuse a visible twin's file` and
`info  N node(s) hidden (themselves or under a hidden ancestor) kept in the tree (conditional UI)` (only
the ones hidden themselves carry `hidden:true`). A root that is hidden itself or under a
hidden ancestor is exported with a warning (its graphics are not rendered, its reference may be blank), and
so is one at 0% opacity, itself or through a layer above it (its vectors have no SVG, its reference may be
blank). A whole-page pull prints the geometry lines too.
A layer Figma cannot read stays in the tree as a stub marked `unreadable`, and an instance whose component set has errors
is exported without its `props` (marked `propsUnreadable`): a `warn` line names them.
A layer pulled on its own (`--node`, a selection) records what holds it in the file as `parent` on its root:
`{id, type, name}`, plus `space` (the layer its `x`/`y` are measured in, when the parent is a group or a
boolean operation), `auto: true` (the holder's auto layout places it) and `faded: true` (a layer above it
is at 0% opacity). `design-diff` reads it to tell a move on the canvas from a move inside a frame that was
not pulled. A whole-page export's layers carry none: the page holds them.
It also records its page's backgrounds as `pageSettings` (`{background?, prototypeBackground?}`) when one of them
is not a default: the canvas colour unless it is one of Figma's light defaults, and the prototype background
whenever one is set, white or light grey included (an unset one is black at 0% opacity). A whole-page pull
files the same per page in `pages/index.json`. A dark canvas of `#1e1e1e` may be the untouched one of a file
made in Figma's dark theme; Figma reports both alike.
A file a hidden node reuses from another screen is listed in this screen's `.assets.json` with
`reusedFrom`.
`duplicates` is found by a tolerant compare (def ids and numbers within ±0.01 ignored — except an
embedded image's scale/offset/tile, the numbers of a transform on `<use>`/`<image>` and of a `<pattern>`'s
x/y/width/height, compared relatively, within 1 %), so the same artwork re-exported under another name
is one file.

Worth knowing:

- **The node id is in the filename**, because a frame NAME does not identify a frame: two frames both
  called `Popup` would otherwise overwrite each other, and a frame whose name ends in a space files as
  `Name___<id>.json`, which looks like a typo. Read `pages/index.json` — it carries each screen's real
  name, page, node id, size and the paths to all three files — rather than reconstructing a filename.
- **`variables.json` MERGES.** Each pull's slice is unioned in, keyed on each variable's Figma key, so
  pulling screen B never deletes screen A's tokens — replacing the file would leave A's theme
  unresolvable, silently, while the build still rendered from the raw hex beside every binding. The raw
  per-pull slice is kept verbatim as the screen's `.vars.json`. When two screens resolve one variable
  differently the newest wins and the disagreement is recorded under `_conflicts` and in `hygiene`. A new name, scopes
  or description is taken from the newest pull too, and an alias from another screen follows the new name.
  A `hygiene` line about a variable goes once a later pull reads that variable without the problem. It stays while the
  problem is in something that pull did not read: another screen's variable, or a library brand whose values are still in this file.
  The line that counts library variables is one line for the whole file: it counts those in `variables.json`, not those of the last pull.
  Brands (extended collections, a variable's `extensions`) merge one by one: a pull replaces the brands it read and keeps
  the others, since a library's brand is read only when a pulled frame uses it. When the base value changed, a brand that
  was not read keeps what it overrides, and the modes it inherits take the new base value (one whose parent mode is not
  known is left out). A brand defined in the file itself is always read, so when a later pull of that file lacks it, it
  was deleted: its values go, and a `warn` line names it. That needs a pull by this version of every screen in the
  directory, and does not happen while another Figma file's pull has the brand. A brand deleted from a library stays with
  the values last read; delete `variables.json` and pull again to drop it. `design-system/tokens.json` follows the same rules.
  It holds only the variables bound by the pulled nodes — to find the variable behind a library colour,
  look it up on the library catalog: `bun --no-install --no-env-file <scripts>/tokens.js <library>/tokens.json --lookup <hex>` (`ffbc1c`, or a quoted `'#ffbc1c'`:
  an unquoted `#` starts a shell comment). `<scripts>` is the Claude Code plugin's `scripts/` folder:
  `claude-plugin/scripts/` in a clone of the repo, or `${CLAUDE_PLUGIN_ROOT}/scripts` in a Claude Code session
  with the `designtwin` plugin installed.
- **The indexes MERGE too, whichever pull writes them.** A `--page` pull rewrites the rows of the layers it exports and
  keeps the rest: other pages' screens, and screens of that page pulled with `--node`. A row goes only when its file is
  gone from disk, or when the walk shows that the top-level layer it names has left the page. Those screens, renamed ones and
  `--node` screens the walk did not come across are named on a `STALE:` line. Their files are never deleted.
- **A row whose file is gone stays while an older export of the same screen is on disk** (a file an earlier pull wrote
  under another page or layer name). Without the row, nothing would say that a newer export existed, and the older file
  would be read as the current design. Every pull names both files on a `MISSING:` line, a `--node` pull of another
  screen too, also when the newer page's whole directory is gone and only the root index still names the file.
  `resolve-screen` and `verify-build` name the missing file and read no older one. A command that is handed the
  older file itself (`dtwin outline`, `plan-skeleton`, `audit`, `cross-check`, `verify-screen --expect`,
  `design-diff`) still reads it, since it was named, and warns on stderr (`design-diff`: in its warnings) that a
  newer export of the screen is indexed and missing. Pull the screen again, or delete
  the older file too if the screen is to leave the export. An older row with no date of its own (an export from dtwin
  0.3.1 or earlier) counts as the older one. A missing row with no date cannot be told from an older pull: it still
  goes with its file, and when another export of its screen is on disk the pull says so on an `UNDATED:` line, since
  that export may be the older one; a `--node` pull of another screen says it once as well, and takes the row out of
  its page's index. A file that says a later date than the missing row, while its own row says none, is from a pull
  that stopped before the indexes: it is the current export, and the missing row goes without a line. Once neither the root index nor the newer page's index names the missing file,
  nothing records it.
- **Two pages never share a directory.** Names that become the same path (`Design System` and `Design/System`, two names in
  a non-Latin script, names that differ only by case) get `_2`, `_3`, …, and each page goes back to its own directory on
  later pulls. The page id decides, not the name.
- **Pulls into one directory take turns.** Each write holds `design/export/.write.lock`, so two pulls at once both land. A
  pull waits up to 60 seconds for the other's write and then fails, naming the process that holds the lock.
- **An index or `variables.json` that is not valid JSON** (a merge conflict's markers) is kept as `<file>.broken` and
  written again: `variables.json` from every screen's `.vars.json`, an index from the other indexes. The pull says so.
- **One directory holds one file's design system.** A second Figma file's replaces it, with a warning that names both; use
  an output directory per file. Within one file, a pull keeps the library variables that earlier pulls found and it did not
  reach (Figma shows a library's variables only through the layers that use them); `hygiene.json` counts them. An
  `--all-pages` pull reads them all, so it keeps none.
- **Warnings are printed and returned.** The plugin's own (`manifest.warnings`: a failed asset, a missing font) and the ones
  above are `warn` lines of a `--node`, selection or page pull, and `wrote.warnings` in an MCP result.
- **Assets are named after their Figma layer and deduped by content.** `icons/linear/arrow-down` lands
  as `arrow-down.svg`; the same artwork reached through several instance paths is one file carrying
  every node id that resolved to it; two different icons whose leaf names collide are separated by a
  short content hash, never by overwriting.

A link also says which **file** its id is in. With several files connected, the linked one is read without `--client`;
when only another file is connected, or `--client` names one that reports a different key, the command is refused, because the same id there
can be a different layer. The file is told by its key when the plugin reports one, else by the name in the link, so a link
from before a rename is refused too: pass the bare id, or name the file with `--client`. This holds for `--children` and `--screenshot`, and for the MCP tools that take a link. A bare id
is read from the connected file, as is a link that carries no file name (or a branch link) when that file does not
report its key.

MCP twin: `figma_export_url` (also accepts a bare node id, not just a URL).

### `--screenshot <id>` — an on-demand PNG of one node

```
dtwin --screenshot 123:456                # writes design/export/assets/123_456_ref.png — the same
                                          # path a later --node pull of that frame writes its own
                                          # reference to, so there is never a second copy
dtwin --screenshot 123:456 --scale 0.25   # override the default (auto, capped at 2048px on the longest side);
                                          # at most 4; writes assets/123_456_shot@0.25x.png, never the reference's name
```

Every export already carries **one** whole-frame reference PNG per exported root (`reference` in the
tree), for the codegen agent to self-check the overall page against. That's a weak validation target
for a **dense** screen, though — eyeballing one small component inside a huge flat image doesn't scale.
`--screenshot` is the single-node counterpart: pull it for *one* component/instance you just generated
code for, after `--list`/`--children` gave you its id, and compare it directly.

It is cheap next to a real export — it skips `serialize()` and the recursive asset walk entirely, so
`exportAsync` on the node itself is the only Plugin-API cost — but unlike `--list`/`--children` it
**writes a file** (it's a tiny export, not a structural index), so it can't be combined with a scope
flag, another index command, or a read option (`--css` etc. need a node walk this skips).

This mirrors Figma's own Dev Mode MCP server: `get_screenshot` is scoped to a single node/selection,
called **on demand** after `get_metadata`, specifically for post-generation visual validation — not a
bulk pre-render pass over every node, which would pay the same per-node cost `--no-assets` exists to
avoid, for a much bigger payload (PNG > structural JSON). If you want a component's reference image
without picking through instances one at a time, dedupe by the component's own id (or its
`mainComponent`) rather than pulling every instance of it.

It prints `{id, name, type, w, h, scale, png:{w,h}, reference}` on stdout: `w`/`h` are the node's size, `scale`
the factor the plugin rendered at, `png` the written file's pixel size (keys that do not apply are omitted).

MCP twin: `figma_screenshot`.

### `--list-clients` / `--client` — working with two Figma files at once
```
dtwin --list-clients
```
The bridge accepts **one connection per open Figma file**, so a design file and the library it draws
on can both be connected. Each plugin announces itself on connect (and on every reconnect), and again
within about a second when its file is renamed or another page is opened, so the listing shows what you can address
and the page that is open now:

```
2 Figma files connected:

  c482136001  "App — Base"
        page "Home" · fileKey KEYBASE · up 12m · plugin v0.4.0
  c482136002  "Acme UI Library"
        page "Tokens" · no fileKey (private-plugin API not in effect) · up 3m · plugin v0.4.0

Address one with --client <connId | fileKey | part of the file name>, e.g. --client "App".
Note: a connId lasts as long as its connection: without `dtwin serve` every command gives new ones. Use the file name or fileKey in the next command.
```

**A connId belongs to one connection.** Every bridge starts its ids at a number of its own, so an id from an earlier
listing names that connection or nothing: it is refused when the connection has ended, and never reaches another file.
Without `dtwin serve` every command opens a new bridge and gives new ids, so in the next command use the **file name**
(a substring match, e.g. `--client "App"`) or the **fileKey** when one is available. Both stay the same across restarts.
Under a running `dtwin serve` daemon an id holds until that plugin's window disconnects. An MCP session that listed a
file also knows the same plugin window again when it has moved to another bridge.

A named target (file name or fileKey) is **waited for**: each open plugin window redials on its own
clock (every second, one of the three allowed ports at a time), so right after a bridge starts only one of two open files may be connected yet. Once a
first plugin is connected, `dtwin` gives the named file up to 15 s more (or `--timeout`, whichever is
shorter) to land before resolving the name; a name that never matches then fails with the list of
what *is* connected. A bare `c<N>` never waits for its file. The MCP `client` argument gets the same
wait on every tool: holding the bridge, up to 15 s for a first plugin to connect and then up to 15 s
more for the name; routed through a daemon, the same two windows, spent by the daemon's bridge.

**A fresh bridge settles before it guesses.** For 3.5 s after a bridge's first plugin connects (one
walk of the three ports at a redial a second, plus a moment for the next window's hello), a command
with **no** `--client`, or one whose `--client` is a file name — whole or partial: names repeat (two `Untitled`) and a name matches as
a substring (`App` also matches `App (Copy)`) — is held: a second open file may still be redialling,
and without it the command would silently go to whichever file landed first instead of being refused
as ambiguous. The hold outlasts a shorter `--timeout`, which only bounds how long to wait for a first
plugin. A connId or fileKey is routed at once. A bridge that has had its plugins connected for 3.5 s
pays nothing — a `dtwin serve` daemon, a running MCP session — until one of them leaves while others
stay: that window is probably redialling, so the 3.5 s start again. Wherever a command waits like this
— the one-shot CLI's own bridge, a daemon request that carries a connect window, any bridge still
settling — a file name, no `--client` and `--list-clients` are also held, within the connect window (or
the settle, when that ends later), while another connected window has not yet said which file it is
(usually a few milliseconds; 3 s per window that never says), so a
refusal or a listing names that file instead of showing it as unidentified; a window that never says is
listed unidentified. Whatever the settle and those holds add up to, the wait ends at most 3 s past the
longer of the settle and its window (the window capped at 15 s), counted from when a plugin went live —
a window that keeps connecting and dropping without saying which file it is cannot hold a command.
`--list-clients` on its own bridge waits the same 3.5 s, so it lists every window that redialled in
that time; a settled MCP session or `dtwin serve` daemon reads its list directly, with no wait. A window
that redials more slowly (a hidden page's timers are throttled) can still land after that. A command that starts a bridge
of its own cannot know of it, so with two files open, address the one you mean.

**When a file may be missing from the list, nothing is guessed.** A request goes to the file it was meant for, or it is
refused with what to do. Besides several connected files, a command with no `--client`, or with a file name that the
missing file could have too, is refused in these cases:

- Another bridge has files and does not answer (it is stopped, or busy for more than 10 s). It is used again as soon as it
  answers.
- Another bridge ended and one of its files has not connected again. The request first waits 3.5 s for it. After that it
  is refused until the file is back, or for 3 minutes 10 seconds: a plugin window that has been hidden for 5 minutes gets
  one timer a minute, so it needs up to 3 minutes for the three ports. A plugin that was closed and opened again counts as
  that file when its name can mean only one: one missing file and one new window have it, and this command or session
  looked at that bridge within the 5 seconds before it found it gone. An MCP session looks at every bridge each 2 seconds,
  also when it is idle, and that keeps no bridge open. When it could not look (it was suspended, the bridge did not
  answer, or it is an older version, which would count each look as use), it cannot know what was opened in between, so it
  refuses the name for those 3 minutes 10 seconds; the connId works at once. One case
  cannot be told apart: while a file is missing, a different file with the same name whose plugin is opened then
  (or was, in those last seconds) is taken for it. With files that share a name, use the connId or fileKey.
- Another bridge has files and is another dtwin version (see "Two bridges" below). One that
  is known to use a different token is listed in the notes and refuses nothing: its files can never be on this bridge.
  On Windows a bridge with a different token cannot be found, so nothing lists it: see "Two bridges" below.

The refusal names the reason, and so do `--list-clients` and `figma_list_clients` (`notes` in the JSON). A connId or
fileKey that is listed always works.

`--client` is an **address**, not a scope — it composes with every other flag:
```
dtwin design/base --client "Marketing" --page 12:34
dtwin design/lib  --client "Acme UI" --as-library "Acme UI"
```
Give each file its own output directory, as above, and their exports never collide.

**With one file connected, omit it** — nothing changes from the single-file workflow. **With several,
omitting it is an error** that lists your choices:

```
2 Figma files are connected to the bridge — say which one to use.
  c482136001  "App — Base"  fileKey KEYBASE
  c482136002  "Acme UI Library"
Pass the connId, the fileKey or part of the file name (CLI: --client <id|name>; MCP: client: "<id|name>"); `dtwin list clients` lists them.
```

That refusal is deliberate. An export pulled from the wrong file is indistinguishable from a correct
one — it writes the same shape of JSON to the same directory and reports success — so the bridge
refuses rather than picking, the same call `adb` makes with "more than one device".

MCP twins: `figma_list_clients`, plus a `client` argument on every tool. `figma_status` lists the
roster instead of failing when several are connected.

### `--whoami` — who is connected (and can two files connect at once?)
```
dtwin --whoami
```
Prints both halves of the connection (`connection` is the **addressed** file's socket — the one `--client`
picked — not whichever connected first): what the **plugin** says it is (`instanceId` minted per plugin
run, `file`, `page`, `pluginVersion`, `editsAllowed`, and whether `figma.fileKey` is available) and what the **socket** did
(`connId`, uptime, `connectionsThisRun`, `takeovers`).

Use `--list-clients` to see *which* files are connected; use `--whoami` to interrogate **one** of them
(`--client` selects it). What the fields tell you:

| What you see | What it means |
| --- | --- |
| `instanceId` **changed** between two calls addressing the *same* file | Figma tore down and re-ran the plugin runtime. The socket survived and the `connId` is unchanged — only the runtime restarted (see the note below) |
| `fileKeyAvailable: false` | `figma.fileKey` is gated to private plugins, so this file is addressed by `connId` or name instead. Normal for a locally-imported plugin |
| `takeovers` > 0 | Never happens — connections coexist, so the field is always `0`. It stays so a reader of this field sees `0` rather than the key vanishing |

> **Runtime teardown.** At least one comparable project ([`southleft/figma-console-mcp#67`](https://github.com/southleft/figma-console-mcp/issues/67))
> reports Figma destroying the plugin's JS execution context every 1–3 minutes regardless of focus.
> This repo's own live runs contradict that (a 25-page `--all-pages` export ran >15 min to
> completion — hence `TIMEOUTS.exportAll`), so it may be setup-specific. If you plan to leave a
> connection **idle** while working in another file, check it with `--whoami` first: a changed
> `instanceId` is the symptom. Related and better attested: an *occluded* Figma window is fine, a
> **minimized** one gets its renderer suspended.

> **Background tab.** Measured live (one page through the daemon): with the exporting
> file's tab in front, 31–38 progress ticks and ~2,500 nodes per 10 s; with another file's tab in
> front, 3–5 ticks and ~15 nodes per 10 s — about 100× slower; then 27 ticks in the first 10 s after
> switching back and the normal 31–38 from the second window on. The export completes either way,
> but a `--timeout` sized for the foreground fires. Figma Desktop is an Electron app; Electron's
> `backgroundThrottling` (default `true`) is "Whether to throttle animations and timers when the
> page becomes background", and the plugin's walk advances on Figma API awaits, so it is the tab
> that is throttled. Keep the exporting file's tab in front.

MCP twin: `figma_whoami`.

### `--changes` — what changed since the plugin started
```
dtwin --changes                 # every change the plugin kept
dtwin --changes --since <cursor> # only what came after an earlier call's cursor
```
The plugin keeps a live change feed: Figma's change events for nodes and styles, from the moment it starts. This
prints `{cursor, oldest, dropped, watching, summary, changes}` as JSON and writes nothing. `summary` lists, per node,
`created` (with the `parentId` to re-pull), `deleted`, `changed` (with the properties that changed) and a `transient`
count (made and removed in the window), and the same for styles. `changes` are the records: `seq`, `at`, `kind`
(`node` | `style`), `type` (`create` | `change` | `delete`), `id`, `name`, `nodeType` / `styleType`, `page`,
`parentId`, `ancestors` (with `parentId`: the frames above it, nearest first), `properties`, `origin` (`local` | `remote`).

The loop: keep `cursor` and pass it as `--since` next time. Re-pull a changed node with `--node <id>` (or its page
with `--page`). `dropped: true` means records were missed — the feed keeps the last 1000, or the cursor is not this
plugin session's (the plugin restarted since, or it is another file's cursor): re-pull what you depend on. Over MCP, a
reply too big to inline (a full feed is ~375k characters) leaves out the records and keeps the summary (or its first
entries), counting what it left out in `omitted`: treat such a reply as incomplete. Under a limit too small even for
the counts the reply is only `{cursor, dropped: true}`. A page in `watching.pages` marked `partial` was first watched
after your cursor, so its edits before then are not in the feed: re-pull it.

Limits, all measured in Figma:
- only pages that have been the current page since the plugin started are watched (`watching.pages`), and a page a
  review card that removes a layer there has waited on. Figma's
  file-wide change event needs every page loaded first, which the plugin does not do;
- nothing from before the plugin started;
- styles are this file's own. A library's styles are left out: Figma announces each one as "created" when it loads,
  hundreds on a large file, though nobody edited anything. So an update to a library style is not in the feed: re-pull
  after accepting library updates. Most of those events carry no style to check, so a collaborator's new style whose
  event carried none either would be left out too, until its next edit (not seen in Figma);
- a delete names only the removed top node, and not by name (it no longer reads); the children removed with it get
  no record. The summary counts a child as gone with it when the window has the child's creation or move; a child
  only edited in the window stays under `changed`. A child added to a frame gets a record; the frame does not;
- a style's event id changes on every event, so a style record's `id` is its stable part up to and including the
  comma (`S:<hash>,`) — the style's own id, as the design-system export and `figma_write` spell it;
- undoing a style's creation often removes it with no event at all, or with a stray `change` after the delete. So each call checks the styles created or deleted
  since the plugin started against the file, and adds the missing `delete` record itself (or `create`, for one that is
  back after Redo), dated when it was noticed and without an `origin`. A style list Figma cannot read changes nothing;
- a style edit may also list `name` among its properties when only its paint changed.

MCP twin: `figma_get_changes` (optional `since`).

### `--list-libraries` — which library owns a token
```
dtwin --list-libraries
```
Prints an aligned table of the libraries this file uses — the local file's own published assets plus
every **enabled** team library — with each one's variable collections (and variable counts) and how
many of its components this file uses. It's the library-scoped sibling of `--list`: no tree export, no node
properties, no assets, same `--timeout`, prints to stdout and writes nothing — but the slowest read there
is, a few seconds up to ~15 s (about 2 s on a file with no libraries enabled), because it walks every
instance in the file and makes one Figma call per enabled library variable collection.

Three honest limits, because they change what the numbers mean:
- **Component counts are usage-derived.** Figma exposes **no API to enumerate a library's contents**,
  so the count is "components of that library used in *this* file", not the library's size.
- **Libraries can only be enabled from the Figma UI** (Assets panel → Libraries) — no API can enable
  one. An export is therefore silently scoped to whatever was enabled at export time; if a component
  looks unresolved, an unenabled library is the first thing to check.
- **An empty result is normal**, not a failure: free plans don't expose library variable collections,
  and a file with no library enabled genuinely has none. The output says so rather than printing an
  empty table. It is also what a **stale plugin** looks like — see the re-import callout above.

### `--as-library <name>` — the COMPLETE catalog of one library

```
# open the LIBRARY file in Figma (not the design file that consumes it), then:
dtwin pull --as-library "Acme UI"     # -> design/export/libraries/<slug>-<fileKey8>/
```

`--list-libraries` tells you a library exists and how many variables its collections hold.
`--as-library` gets you the **values**: every variable with its full per-mode values, every paint /
text / effect / grid style, and every component with its **real** property definitions. Output lands
in `design/export/libraries/<slug>-<fileKey8>/` and **never touches `design-system/`** — the two catalogs
describe different Figma files and answer different questions.

**Why it must run inside the library file.** From a consuming file the Plugin API simply does not have
this data: `getVariablesInLibraryCollectionAsync` returns `name`/`key`/`resolvedType` with **no
values**, and there is no API to enumerate a library's components at all. Inside the library every one
of those objects is *local*, so the ordinary local reads return the whole thing — no extra permissions,
no paid plan, no import step.

> **Deliberately not used: `importVariableByKeyAsync`.** It *would* resolve library values from a
> consuming file, and it is the obvious-looking answer. It is also a **write**: the `import*ByKeyAsync`
> family materialises into the current document (the plugin typings say exactly that of its sibling
> `importShaderAsync`), which is why those calls fail in read-only/Dev Mode. Using it here would make a
> read-plane command subscribe your file to hundreds of variables. This path reads and writes nothing.

**Four honest limits**, because they change what the output means:
1. **`publish` is per-object, and only meaningful here.** Each variable/style/component carries
   `publish: current | changed | unpublished` (`current` = published and in sync, `changed` =
   published but edited since, `unpublished` = never published). Figma answers `UNPUBLISHED` for
   *everything* when asked from a consuming file or a branch, so the normal `--design-system` pull
   deliberately omits the field rather than emit a confident wrong answer.
2. **What the last publish contained cannot be listed.** `publish` describes each *local* object's
   relationship to the library. A component deleted here but still live in the published library is
   invisible to any API — so this is the library file's **current state**, not a diff of what
   consumers see.
3. **Nothing is filtered for you.** Unpublished drafts are exported and *labelled*, never dropped:
   `hiddenFromPublishing` is forward-looking publish config, not publish state, so filtering on it
   would be wrong in both directions.
4. **One library per run.** A library is a file, so exporting several means running this once per
   library file. Rows accumulate in `design/export/libraries/index.json` — a second library is added, never
   substituted. A variable that aliases into a *different* library stays an unresolved reference until
   that library is exported too.

**Re-running is safe.** Every file is rewritten in place with a fresh stamp, and the directory is keyed
on `fileKey` (which survives a rename) so a renamed library keeps its directory instead of forking.
Files a previous export produced and this one did not are **reported as `STALE:`, never deleted** — a
read command does not remove files it did not create.

**How the two catalogs fit together.** They stay separate and join on `key` (durable cross-file
identity, present on variables, collections, styles and components — names collide across libraries):

| | `design/export/design-system/` | `design/export/libraries/<lib>/` |
|---|---|---|
| Which file | the design file you build screens from | one library file |
| Variables | the subset your screens reference | **all**, full per-mode values |
| Components | usage-derived; props *inferred* from instances present | **all**, real property definitions |
| Styles | local only | **all**, with `key` |
| Use it for | **codegen** — emit only what is used | **lookup/enrichment** — resolve what exists |

Emit CSS from the design file's catalog, not the library's, or you ship every unused primitive in the
library. The library catalog is what you consult to answer "what else does this token family offer?"
and "what props does this component *really* take?".

Because the layout matches `design-system/`, existing tooling runs on it unchanged (this npm package does not
ship `design-to-code/`: run it from a clone of the repo, or use the same script the `designtwin` Claude Code
plugin ships as `scripts/tokens.js`):
```
bun design-to-code/tokens.ts design/export/libraries/acme-kit-ab12cd34/tokens.json ./out   # DTCG + CSS, no special-casing
```
The generated `tokens.css` / `theme.css` start with a provenance line (`designtwin-source: <dir>/<input> · <n>
variables · sha256 <12>`); `tokens.js <input> --check <file>` exits 0 when the file is current, 1 when the
input has changed since (stale), 2 when the file has no such line (regenerate once; `tokens.js` never replaces a CSS or native file without the line: it writes nothing and exits 1, so move the file away first) or names a different source file (pass that one; a design-system `tokens.json` and a library's are told apart by their parent directory) or the command line is wrong (usage errors are 2 there, never 1). `--lookup <hex>`
(repeatable; `ffbc1c` or a quoted `'#ffbc1c'`) lists the COLOR variables with that exact value, per mode, following aliases.
It also reads the style files beside the input (`styles.text.json`, `styles.effect.json`): with `--native <platform>` each text style becomes the platform's text
style and each effect style its shadows and blurs; in `tokens.css` / `theme.css` they are custom properties after the variables' (`--text-…`, `--shadow-…`, `--blur-…`,
`--backdrop-blur-…`), and the JSON files hold none. The file's line adds ` · <n> styles · sha256 <12>` for them (a CSS file's only when there are some; `--check` on one
made without them says so). In a Display P3 file the colours stay hex, which code reads as sRGB: a warning and a comment in the file say it.
A missing style file is fine; one that is there but cannot be read ends the run with exit 2 and nothing written.
Names that are not in English keep their letters in `tokens.css` (`--颜色-主要`) and are ASCII in `theme.css` and the native files (`grosse-klein`, `u989c8272-u4e3b8981`).
A run that replaces files with the names of 0.4.0 and earlier, where those letters were lost, lists every renamed token, old name and new, for you to change in the code.
The files of a run are put in place together once all are written: a run that cannot write one of them, or that finds a
file where a folder goes or a folder where a file goes, says which in one line, exits 1 and leaves the output folder as it was.
A file that is replaced keeps its permissions and its group (its owner too, as root), not its access-control list or
extended attributes. One with a second name (a hard link) is written in its place, the one write that is not all or none:
if it fails part-way and what the file had cannot be put back, the run says that the file may be cut short.
It takes the input and at most one output folder (the input alone with `--check` or `--lookup`): an extra argument, or two
different values for one flag, is refused by name.

Scope note: the **design system** (variables, styles, component catalog) always spans the whole
file. **Frame trees** default to the current page; `--all-pages` walks every page (each screen is
tagged with its `page` name). All-pages can be large — the CLI is the right tool for it because it
streams to disk, not into the context window. `--design-system` narrows the OTHER way: it skips the
frame walk (and therefore the assets a walk would export) and writes only `design-system.json` +
`design-system/` — tokens, styles, local + library components, hygiene. One honest limit: on a file
that CONSUMES a library, `--design-system` returns that file's OWN tokens, styles and components plus only
the library (remote) variables something in the file references (a page pull adds the ones its nodes
bind) — never the library's catalog. For that, open the LIBRARY file and run `--as-library "<name>"`
(CLI only); the tell is `remote: true` on the variables and `hygiene.json`'s count line. It shares
`--selection`/`--all-pages`/`--page`/`--as-library`'s scope slot (pass only one) and, like `--list`/`--list-libraries`,
refuses the read-option flags (`--css`/`--measurements`/…) since there is no node walk for them to apply to.
It waits for the plugin to connect, pulls, writes files to `design/export/`, and exits. The agent then
Reads those files — big payloads live on disk, not in the context window.

**`visuals`.** Every catalogued component/variant carries its own paint under `visuals` on each
`components.local.json` entry: `{ fills, strokes, effects, radius, opacity, blendMode }` — the same
fields `ComponentNode`/`ComponentSetNode` carry as any other node. This is always on, not a flag:
unlike `--css`/`--measurements`/asset export, these six are plain synchronous property reads (Figma's
Plugin API only marks the genuinely expensive calls `Async` — `getCSSAsync`, `exportAsync` — and
fills/strokes/effects/cornerRadius/opacity/blendMode aren't among them), so there's no walk-avoiding
reason to gate them the way `--design-system` gates a page walk. **Two honest limits:**
1. It's the component's own base look — a specific instance's overrides elsewhere in the file are
   not reflected, and a variant SET's `visuals` is the SET wrapper node's own paint (Figma's purple
   dashed selection chrome), not a per-variant one. Pass `--variant-visuals` to also walk each set's
   variants and attach their real `layout`/`fills`/`radius`/`tokens`/`css` under `entry.variants[]` —
   opt-in because it costs one extra node walk per variant. A standalone `COMPONENT` (not inside a
   set) gets the same walk, attached as `entry.node` instead — there's no set to enumerate variants
   of. `entry.props` (the prop *schema*) is unaffected either way; a variant's
   `componentPropertyDefinitions` throws, so per-variant `values` there come from `variantProperties`
   or, failing that, the variant name Figma guarantees is `"Prop=Val, ..."`. The node tree itself never
   lands in `components.local.json` — it is written to a sibling
   `design-system/components/<name>__<id>.json`, pointed at by that entry's `variantsFile` (sets) or
   `nodeFile` (standalone components) — absent when nothing was exported for that entry. `entry.variants[]`
   in the slim catalog keeps only `id`/`name`/`key`/`values`. Fetch one component's real node tree(s) with
   `bun design-to-code/get-component.ts design/export/design-system/components.local.json <key|id|name>`
   (from a clone of the repo; the `designtwin` Claude Code plugin ships the same script as `scripts/get-component.js`).
   `get-component.ts --diff <catalog> <handle>` prints how a set's variants differ instead: the default variant (the
   one matching every VARIANT property's `default`, else the first) and, per other variant, only the changed fields
   per layer — layers matched by name path from the variant root — plus `byProperty` (which `Axis=Value` changes
   which fields on which layer); when the default variant's own tree was not exported it exits 1 naming it rather than
   diffing against another variant. The app's screen-flow graph (prototype links across every exported screen, flow
   starts, overlays, unexported destinations, unreached screens) is `bun design-to-code/flow-map.ts [design/export] [--md]`
   (`scripts/flow-map.js` in the plugin).
2. It only covers components DEFINED in this file. Components consumed from a published library
   (the `remote:true` entries, recovered via instance-walk — see the honest-limits note above) are
   not covered here; pull `--as-library` on the *source* library file for those. There is no
   client-side fix for this — Figma exposes no API to enumerate a library's contents from a
   consuming file (see `--list-libraries` above), so this is a hard ceiling, not a gap.

**Duplicate component names.** The catalog build already flags a component name reused elsewhere in
the file (e.g. two unrelated "Action Buttons" component sets) as `duplicate component name: '<name>'`
in `hygiene`. `--design-system`/full pulls echo `hygiene` to stderr as soon as the write completes
(prefixed `hygiene (N):`), so this shows up in the run itself instead of requiring a manual
`hygiene.json` diff.

Allowlist it in Claude Code so it runs without a prompt (`.claude/settings.json`):
```
{ "permissions": { "allow": ["Bash(dtwin:*)"] } }
```

### Keep the connection open: `--serve` (daemon)
Each one-shot run above waits for the plugin to reconnect. For several pulls in a row, hold the bridge
open and let later invocations reuse it:
```
dtwin --serve          # holds the bridge open until stopped (Ctrl-C works too)
dtwin --daemon-status  # is one up, and is the plugin connected?
dtwin --stop           # or: dtwin stop
```
Every ordinary command detects a running daemon and **routes through it automatically** — same
invocations, no reconnect, no second bridge to collide on 8787.

Why a daemon rather than "a flag that just leaves the connection open": a long-running CLI has no way
to receive further commands, so it would hold the port while being unreachable — blocking the MCP
server and every other CLI call. Instead one process (`--serve`) owns the bridge and each later
invocation is a thin client over a unix socket, `designtwin-<port>.sock`, in a directory only you can
access: `$XDG_RUNTIME_DIR` when it is set (and private), else `$TMPDIR/designtwin-<uid>/`, created
`0700`. The socket takes no token, so dtwin refuses that directory if it is a symlink, owned by
another user, or open to group/other — remove it, or point `XDG_RUNTIME_DIR` or `TMPDIR` at a
directory only you can access. Until then ordinary commands and the MCP server run without a daemon
(the refusal is printed once on stderr), `--serve` / `--stop` refuse, and `dtwin doctor` fails its
daemon check with the same message. The location follows `XDG_RUNTIME_DIR` / `TMPDIR`. For two processes
started with different values (a terminal, and an MCP server launched by an app), whoever holds the bridge also writes
where its socket is to `bridge-<port>.json` beside the saved token, and the other one looks there when it finds nothing
at its own place. With a token from `FIGMA_BRIDGE_TOKEN` or a token file there is no such record: give both processes
the same values.
On macOS, a process started without `TMPDIR` (many MCP clients pass on only a few variables) looks in your
account's own temp directory, where a terminal's daemon is. On Linux, set `XDG_RUNTIME_DIR` for the MCP server
as the terminal has it. A port-in-use error names the socket it looked for and which of the two is not set.

> **On Windows** the daemon listens on a named pipe, `\\.\pipe\designtwin-<port>-<hash>`, named from the
> bridge token. A pipe cannot be made private to your account the way the socket's directory is (its
> default access lets any local user open it, and a client cannot check who created it), so before any
> request both ends prove they hold the bridge token — a mutual HMAC challenge over fresh nonces from each
> side (`bridge/src/daemon-auth.ts`). A process that cannot prove it is dropped without a word, and a
> squatter holding the pipe name is refused by every command (nothing is sent to it): `--serve` says so,
> and commands fall back to opening their own bridge. What it cannot stop: a squatter can still deny you
> the daemon (move it with `dtwin --rotate-token`), and the pipe is only as private as the token file —
> `%APPDATA%\design-twin\bridge-token` is per-user; `dtwin doctor` warns when the token comes from a file
> outside your profile. With no token saved yet there is nothing to name the pipe with: start a bridge once
> first. `--rotate-token` / `--forget-token` stop a running daemon first (on every OS), since nothing
> could find it under the new token while it still held the port.

Behaviour worth knowing:
- Requests are **forwarded as they arrive**; the **plugin** decides what may run alongside what, in each
  file, for every caller (a daemon client, the MCP server holding the bridge, the plugin window's own
  buttons). Each command declares how it runs (`bridge/src/commands.ts` `runKind`): exports, screenshots
  and writes run one at a time, in arrival order; the selection and the listings (`list pages` / `list` /
  `list children`, `list libraries`) wait for the run ahead of them, because they read layers and an
  export's catalogue walk briefly hides hidden layers inside instances (`skipInvisibleInstanceChildren`);
  the identity reads (`ping`, `whoami`) and `changes` answer at once, even during an export. Two files are two plugins,
  so a pull of one file never waits on another file's export.
- Every request id is unique per bridge (`r<nonce>-<seq>`) and a reply only settles the request on the
  connection it was sent to, so a late reply from an abandoned earlier request cannot answer the
  next one. When the plugin is connected but sends nothing for 20 s to a one-shot pull or screenshot
  (`FIGMA_BRIDGE_STALL_MS`, in milliseconds, changes that), the stall message says so ("the plugin is
  connected but sent nothing for '<cmd>' … it is busy"): an earlier export is still running in that file,
  or a long cold first read of a large page. Retry, or use a warm plugin (`dtwin serve`).
  The plugin sends a `start` frame when a bridge run begins and a `queued` frame when it arrives behind
  another run, so "connected but silent" is distinguishable from "waiting its turn".
- An **abandoned request is cancelled in the plugin**: when a command times out, when the one-shot
  stall check gives up, when the bridge shuts down, or when the client that asked (a Ctrl-C'd CLI, an
  ended MCP session) disconnects from the daemon before its reply, the bridge tells the plugin to stop
  that work rather than leaving it to finish for nobody (the plugin checks for the cancel at every node, so it
  stops within a node, not at the end of the page; one long single `exportAsync` still runs to its end) —
  and one the plugin still has queued is dropped without ever running. The next run in that file starts
  when the abandoned one has actually stopped, not when the cancel was sent.
- `--serve` / `--stop` / `--daemon-status` each own the whole invocation; combining one with a pull or
  a read option is refused rather than silently dropping the export you typed.
- A stale socket left by a crashed daemon reads as "no daemon" and is replaced, rather than making
  every later run fail against a file nobody is listening on.
- A daemon that is **busy** (a very large export can block it for a few seconds) still counts as running: every command
  waits up to 10 s for its answer, and says so on stderr after 1.5 s. If nothing answers by then, it may be a stuck
  daemon or another program, so nothing is stopped or replaced: `--stop`, `--serve` and `--daemon-status` exit 1 and
  name the socket, and other commands go on without a daemon.
- `--serve` while a bridge is already up (another `--serve`, or an MCP session) does not steal it: it says that there is
  nothing to start, and exits 0. While another `dtwin` command holds the bridge, `--serve` waits for it to end.
- `--stop` on a bridge that an MCP session holds closes it, and says so. The session connects again when it needs to; to
  keep the port free, end the session. What was running through the stopped bridge is cut off, and `--stop` says that too.
  A read is sent again on the next bridge. A change to a file is not: it may have been applied, so look at the file first.
- `--stop` does not end a `dtwin` command that is running. It says which command holds the port. On a port with no daemon
  it names the bridges on the other two.
- **Idle shutdown after 120 min** (`FIGMA_DAEMON_IDLE_MIN`, `0` disables). A daemon outlives the
  terminal that started it, so this reaps abandoned ones instead of leaving the port held by a
  process you've forgotten. It is deliberately generous, the clock resets on every request, and a
  request in flight holds it off entirely — a 15-minute `--all-pages` export is never cut short by
  its own daemon. `--daemon-status` shows how much of the window is used.
- **An MCP server that owns the bridge exits when its client goes away** (stdin closes, or stdout breaks),
  at once, unless another process has used its shared socket; then it keeps serving and idles out on the
  same `FIGMA_DAEMON_IDLE_MIN` window (default 120 min, `0` = never), since other sessions route through
  it. This deliberately departs from the MCP stdio binding's "exit promptly when stdin closes". SIGINT,
  SIGTERM and SIGHUP cancel in-flight reads, remove the socket and exit 0, even while serving others.

## Write / interactive: figma-mcp (MCP over stdio)
Register it in the project you are *building*: a `.mcp.json`
there that runs `bridge/src/figma-mcp.ts` on Bun — `"command"`: the absolute path of `bun`, `"args"`:
`["--no-install", "--no-env-file", "<abs path>/bridge/src/figma-mcp.ts"]` — under the key `designtwin` (`dtwin init --mcp`
writes exactly that, with the `bun` and the install — package or clone — that ran it; an absolute `bun` keeps working when Claude Code is
started without `~/.bun/bin` on its PATH). Claude Code then launches it over stdio, and its tools surface as
`mcp__designtwin__<tool>` (e.g. `mcp__designtwin__figma_status`).
No token needs to go in that `.mcp.json`: the MCP server reads the same per-user stored token the CLI
does, so the one you already pasted into the plugin keeps working (set `FIGMA_BRIDGE_TOKEN` in the
registration only if you deliberately want the MCP on a *different* token from the CLI).
The server also hosts the bridge WebSocket the plugin connects to. Built on `@modelcontextprotocol/server`
(the MCP TypeScript SDK v2; tool schemas are zod, validated per call). It speaks the
2026-07-28 protocol, and every older one from 2024-10-07 on to a client that opens with `initialize`: the same tools and
answers in each.

Tools (16): `figma_status`, `figma_list_clients`, `figma_whoami`, `figma_get_selection`, `figma_get_changes`, `figma_list_libraries`,
`figma_list_pages`, `figma_list_children`, `figma_export_full`, `figma_export_design_system`, `figma_export_selection`, `figma_export_url`,
`figma_screenshot` (an on-demand PNG of ONE node — the single-node visual-validation counterpart to the
export tools' whole-frame reference PNG; see `--screenshot` above),
`figma_write` (batch of safe ops — createTree (a whole screen in one op, a copy of one with only its differences, rows of instances, named fragments; or a component, or a set of variants from a table, used by name later and updated in place when sent again) / patch (change an existing node by id) / patchWhere (the same patch on every layer a rule matches) / move / delete / replaceWithInstance (a hand-built copy of a component swapped for an instance of it) / setVariable / setStyle (change a local variable or style once, and everything using it follows) / createVariables / createStyles (a design system from nothing: a table of variables or styles in one op, updated in place when sent again) / seedTokens (those tables read from the project's token file on disk) / createFrame / createText / setFill / setText / setVariableMode / clearVariableMode / setReactions / setFlowStart / clearFlowStart (a prototype: what a layer does when tapped, and where a flow starts) / annotate (one more annotation on a layer); **no arbitrary code
execution**, unlike some community servers; a `fill` / `color` must be a hex colour — `#rgb`, `#rgba`,
`#rrggbb` or `#rrggbbaa` with the `#`, never a name like `red` — and anything else is refused (by the
schema here, and by the plugin for a write from another client) instead of painted as a wrong colour; `dryRun: true` returns a preview of what each op would
create, overwrite, move or delete without touching the file — a batch that fails partway is put back as far as it can be (what stays, bar imported library items, is listed
in `applied`), but one that landed is undone only by the designer's Cmd-Z, so preview anything that overwrites; refused outright when the file is in read-only Dev Mode — and **refused unless the designer has
ticked "Allow edits"** in the plugin window, see below), and two that read the export already on disk and
need no Figma connection — `design_get_component` (one component's variant node trees) and
`design_drift_lint` (the component map vs the export; see below). The frame-walking export tools accept opt-in read flags
`css` / `measurements` / `pluginData` / `motion` / `sharedData` / `variantVisuals` / `fallbacks` / `skipAssets`;
`figma_export_design_system` walks no frame and takes only `variantVisuals`, since the component
catalog it builds is exactly what that flag enriches.

**Parameters.** An argument a tool does not take is refused by name before anything runs, never dropped: `dry_run` for
`dryRun` cannot turn a preview into a write. Every `figma_*` tool also takes an optional `client` (a connId, fileKey or part of the file name;
needed only when several files are connected, and not then for a pasted link that one of them matches, by its `fileKey`, else as the only connected file with the link's file name), except `figma_list_clients`, which takes nothing. Every export tool
and `figma_screenshot` also take the optional `writeToDisk` and `outDir` (see `writeToDisk` below). "Walk options" are the optional
booleans `css`, `measurements`, `pluginData`, `motion`, `sharedData`, `variantVisuals`, `fallbacks` and `skipAssets` (the
`dtwin pull` flags of the same meaning).

| Tool | Required | Optional | Returns |
|---|---|---|---|
| `figma_status` | — | — | connected files (`clients`), the export on disk (`snapshot`), the last export and write; with nothing connected, `setup` (the one-time plugin import steps) |
| `figma_list_clients` | — | — | one row per connected file: `connId`, name, `fileKey`, the page open now |
| `figma_whoami` | — | — | one plugin's identity: `instanceId`, file and page, `editsAllowed` |
| `figma_get_selection` | — | — | what is selected in Figma right now |
| `figma_get_changes` | — | `since` (an earlier call's `cursor`) | what changed since the plugin started: `cursor`, `dropped`, `watching`, a `summary` (created / deleted / changed nodes and styles) and the records (see `--changes`) |
| `figma_list_libraries` | — | — | the libraries the file uses, with their collections and component counts |
| `figma_list_pages` | — | `depth` (`1` page names only, `2` pages + top-level frames; default 2) | pages, and their top-level frames with ids (same-name, same-size frames also get `title` / `distinctTexts`, as in `figma_list_children`) |
| `figma_list_children` | `nodeId` (an id or a figma.com URL) | — | one node's direct children |
| `figma_export_full` | — | `page` (ids or names), `allPages` (not both), walk options | design system + frame trees (inline, or an index with `writeToDisk`) |
| `figma_export_design_system` | — | `variantVisuals` | variables, styles, components, hygiene |
| `figma_export_selection` | — | `format` (`outline` default, `json`), walk options | the selection's outline; with `format: "json"`, its node JSON, variables, assets |
| `figma_export_url` | `url` (a figma.com URL with `?node-id=`, or a bare id) | `format` (`outline` default, `json`), walk options | that node's outline; with `format: "json"`, its node JSON, variables, assets |
| `figma_screenshot` | `nodeId` (an id or a URL) | `scale` (above 0, at most 4) | a PNG of one node (the bytes only with `writeToDisk`) |
| `figma_write` | `ops` (at most 50, applied in order, checked whole and put back on a failure as far as it can be), or `ticket` (a write waiting for the designer's review) | `dryRun` (never with `ticket`: refused, nothing asked); with `ticket`, `cancel` | `{pending, ticket}` while the designer has not answered (see the designer's review below; the hold counts from when the call arrives), `{cancelled: true}` when a `cancel` withdrew it, an error when it had ended unanswered (its text says how: withdrawn, not asked about in time, or out of time), else the ids of applied ops (a `createTree`: the root id, counts, the ids of nodes with a `handle` and the `unbound` count, or with `bind` what was bound, instanced and left raw; a component: its name and its properties' keys; a keyed or component re-send: only what changed), any `warnings`, the images made from files (`images`: file, hash, size); with `dryRun`, a preview, `editsAllowed`, `wouldWait` / `waitReason` (and, with a plugin connected, what a source edit carries to: `affects`, what a create table would make or update: `plan`, what a `bind` spec would bind: `bind`, the slots a spec's instances leave at their default: `slotsLeft`, and how many existing layers a keyed re-send would change: `changedLayers`) |
| `design_get_component` | `handle` (publish key, node id or exact name) | `exportDir`, `diff` | one catalog entry and its variant node trees; with `diff: true`, how each variant differs from the default one instead of the trees |
| `design_drift_lint` | — | `map`, `maxAgeHours`, `catalogs`, `screens`, `exportDir` | drift findings, snapshot age, and `screenCoverage` with `screens` |

`figma_write`'s ops (a hex colour is `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`; a create with no `parentId` lands on
the current page):

| `op` | Required | Optional |
|---|---|---|
| `createFrame` | — | `parentId`, `name`, `width` + `height` (both, or no resize), `layoutMode` (`HORIZONTAL` \| `VERTICAL`), `itemSpacing`, `padding` (`[top, right, bottom, left]`), `fill` (hex; `""` is the same as leaving it out: Figma's default fill stays) |
| `createText` | `text` | `parentId`, `fontSize`, `fill` (hex; `""` is the same as leaving it out: Figma's default fill stays) |
| `setFill` | `nodeId`, `color` (hex) | — |
| `setText` | `nodeId`, `text` | — |
| `setVariableMode` | `nodeId`, `collection`, `mode` | — |
| `clearVariableMode` | `nodeId`, `collection` | — |
| `setReactions` | `nodeId`, `reactions` (the layer's prototype interactions in the read export's form, below) | — |
| `setFlowStart` | `nodeId` (a frame at the top of its page or in a section), `name` (the flow's) | — |
| `clearFlowStart` | `nodeId` | — |
| `annotate` | `nodeId` (a layer), `text` (at most 1,000 characters, below) | — |
| `createTree` | `tree` (one nested node spec, below), or `treeFile` (a path to the same spec as a JSON file) | `page` (a page's exact name or id; the current page when absent), `section` (a section's exact name on that page, or its id: with no `page`, on whichever page holds it), `createPage` / `createSection` (`true`: make the page or section when the file has none of that name; below), `bind` (`true`: the spec's raw values bound to the file's variables, text styles and paint and effect styles, below) |
| `patch` | `nodeId`, `set` (the fields to change, below) | — |
| `patchWhere` | `where` (a rule: `text`, `fill`, `variable`, `instanceOf`, `name`; every one given must hold), `set` (as a patch's) | `scope` (`"selection"`, `"page"` — the current page, the default — `"file"`, or page names or ids), `token` (the dry run's, needed above 25 matches; below) |
| `move` | `nodeId`, `parentId` (a layer, and its new parent; limits below) | `index` (its place among the new parent's children, 0 first; last when absent) |
| `delete` | `nodeId` (a layer, with everything inside it; limits below) | — |
| `replaceWithInstance` | `nodeId` (a frame or group built by hand as a copy of a component), `component` (the component's exact name, key or id; a set or a variant) | `props` (property values by name, as an instance spec's, except an instance-swap property, which is refused; they win over what is carried over). In a batch that holds only swaps (below) |
| `setVariable` | `variable` (a local variable's exact name, key or id), and `values` (mode name or modeId → value) or `value` (a collection with one mode) | — |
| `setStyle` | `style` (a local paint, text or effect style's exact name, key or id), `set` (the fields to change, below) | — |
| `createVariables` | `collection` (a local collection's exact name or id; made when the file has none), `variables` (rows `[name, type, …a value per mode]`, below) | `modes` (the mode names, in the order of each row's values; leave it out for a collection with one mode) |
| `createStyles` | `styles` (rows `{name, kind: "paint" \| "text" \| "effect", set}`, below) | — |
| `seedTokens` | `file` (the project's `tokens.dtcg.json`, `tokens.resolver.json` or `tokens.css`, below) | `collection` (for a `tokens.dtcg.json` or a CSS file: the collection's name; `Tokens` when absent) |

In Claude Code, the `designtwin` plugin's `design-in-figma` skill tells an agent which op fits which job, the dry-run
rule, and carries this grammar in reference files the agent reads only when it is about to write (`references/grammar.md`,
then the topic files its job needs), so the tool's own description is only the op names with a line each, the dry-run
rule and a pointer to that grammar. A refused batch
names each offending field by path, so a client without the skill can still correct a call.

**A batch is checked whole, and put back on failure as far as it can be.** Every op is checked before the first one runs (names, nodes, fonts, the fields each
node has), and a batch with any problem is refused whole, every problem listed. Then each op keeps what it replaces:
if one fails partway, everything the batch already did is put back — values restored, nodes it created removed, moved
nodes returned to their parent and place — and listed as `restored`. The layers it moved around those are put back too: a
text that grew from the edge it is aligned on, layers a resized frame moved or mirrored by their constraints, a group whose last
layer was moved out (a hidden stand-in holds it open until the batch lands or is put back; when a preview is kept, taking
it out is one Undo more, which `undoSteps` counts), and the layers beside an instance whose component, or a layer inside
it, changed size. A layer the designer moves meanwhile keeps its place and is named. One moved while a single op changed
very many layers cannot always be told from the op's own changes, nor can an instance resized by hand while the batch
changed its component and stretched it with its frame: it goes back, and the error says so. What Figma gives a plugin no way to put back
is named in the error after the op that failed: OpenType features on a part of a text, the opacity of a part's
variable colour, locked proportions other than the layer's size, a lock that an instance no longer takes from its component,
an auto-layout in an instance that no longer hugs after a layer beside it was hidden, a change made by hand inside an instance that Figma
dropped with a property's new value and does not take again, a group or boolean group that takes no stand-in (its last
layer then stays where the move put it), layers Figma does not let be read, and any place or size Figma refuses. Not all of it always comes back: once the
designer turns "Allow edits" off the plugin changes nothing more, not even to undo its own work (so putting back can
also stop partway), a value that cannot be restored is named in the error, and a library item imported for the batch
stays. Deletes run last, once everything else has landed, because a deleted node cannot be brought back. They are all
checked again before the first one runs: a layer to be deleted that someone moved inside another one meanwhile refuses
the batch, with nothing deleted (`replaceWithInstance` too). For a delete that waited for the designer's
review, a layer they changed since is not removed either: what they approved is compared with the file once more in
the same step as the first removal, and that includes which component each instance inside it shows, so an instance
swapped in the moment before the delete brings the card up again instead of going with the layer. One case is not seen: an instance named by hand, swapped in those few
milliseconds between two components that both have no layers and look the same. `applied`
lists what stays — the changes not put back and the deletes already run — but not imported library items; a batch
that fails while importing has an empty `applied`. The batch is one Cmd-Z step for the designer, except that Figma
ends an undo step at each component property a write declares, edits or deletes (the call included): each press takes
back the part of the batch after the previous property call. The reply then carries
`undoSteps` (how many presses: the property calls, plus one if the batch changed the file after the last) and
`undoNote` (a sentence to pass on). A new component still being built when a step ended is left hidden.
A check that reads the file's current state (a node's or its parent's auto-layout, its variant, its paints, where a node
sits and what a parent holds) runs up front for an op no earlier op of the batch could affect; after such an op it
runs right before the op applies, against the file as the earlier ops left it, so a batch that turns a parent's
auto-layout on and then fills a child is accepted, and one that cannot work fails there and is put back (as above). Names
(components, variables, text styles, pages, collections) always resolve against the file as it is before the batch:
renaming a component and naming it by its new name, or changing a component and relying on that change in a
`createTree` instance, takes two calls. The one exception is what the batch's create tables make (`createVariables`,
`createStyles`, below): they run before every other op, and the specs and patches after them can name the new
variables and text styles at once.

`setVariableMode` sets a node's explicit mode for one variable collection, so a dark or brand version of a screen is
the same frame with one op; `clearVariableMode` puts the node back on the mode it inherits from its parent.
`collection` is a local collection's exact name, or a collection's exact id or key; `mode` is a mode's exact name
in that collection, or its modeId. Names are case-sensitive and never guessed: before any op of the batch runs, the
plugin resolves every one, and a name that matches nothing or more than one thing (or a missing node, or a node
type that cannot carry a mode) refuses the whole batch, listing every problem with up to three candidates. A
library collection the file does not use yet is refused by name (using it means importing one of its variables,
which a write cannot do yet); one the file already uses works by its exact id. The reply names the collection and
the mode before and after (`inherited` when none was set), and the dry run says the same change in words (it does
not read the file, so it names the new mode only). If a later op of the batch fails, the mode changes are put back
with the rest of the batch, as far as it can be (see above).

`setReactions` wires a prototype: what a layer does when it is clicked, hovered, or pressed, after a timeout,
on a mouse event or a key (`timeout` and `delay` in seconds, as Figma's plugin API takes them; `on_drag` is refused, Figma refusing it from a plugin, and so is the op on a layer that has a drag interaction now, which could not be put back; a page with no flow gets one from Figma with its first connection, named in the reply as `flowAdded`). `reactions` is the read export's `reactions` list, so a reaction read from a file (bar a reaction with no actions, a node action with no destination, a key trigger with no key codes) is sent back
as it is. It replaces the layer's reactions (`[]` removes them); a layer takes at most 50 in one op, each with at most 10 actions. Each reaction has a `trigger` (`on_click` when absent)
and its `actions`: `back`, `close` (the overlay), `url`, or `node`, which goes to a `destination`. Its `navigation` is
`navigate` (the default), `overlay`, `swap`, `scroll_to` or `change_to`, with an optional `transition` (type, direction,
duration in seconds, easing). A destination is a node's exact id or an exact name, resolved before the batch runs and
never guessed:
- `navigate`, `overlay` and `swap`: a frame, component or instance at the top of the layer's page, or in a section on it.
- `scroll_to`: another layer of the same top frame (of the same variant, inside a component set).
- `change_to`: a variant of the same component set.

None or several refuse the batch, with the closest names or the ids. `setFlowStart {nodeId, name}` makes a top frame
the start of a flow on its page; sent again for that frame, it renames the flow. `clearFlowStart` removes it. A flow
name another frame's flow has on the page is refused. Each op keeps what it replaces and is put back with the rest of
a batch that fails; a destination the same batch deletes, moves or drops from a keyed re-send is refused, and the
flow ops of one batch are checked in order against each other. Not written yet, each refused by name:
variable, conditional and media actions, and media triggers. A frame's overlay settings (position, background) are
read-only to plugins in Figma's API. The full grammar is in the skill's `references/prototype.md`.

`annotate` adds one Figma annotation to a layer, a design question for example. The annotations already on it stay as they
are; a text it has already is not added again (`unchanged` in the reply, which also counts the layer's `annotations`).
Everyone who can open the file can read it, so it always waits for the designer's review, and the card shows the whole
text. It is plain text: markdown signs are kept as typed. A group, a section or a boolean operation has no annotations in
Figma, and is refused. A put-back removes only the annotation it added. It sets no category, and changes or removes none.

`createTree` creates a whole screen in one op. `tree` is the root frame, written the way the read export writes a
node: the same field names and values, defaults left out, no ids and no parent references. A node is a `FRAME`, a
`TEXT` when it has `text`, or an `INSTANCE` when it names a `component` (`type` may say so). The fields a write sets so far:

| Field | Value |
|---|---|
| `type` | `FRAME` \| `TEXT` \| `INSTANCE` (default: `INSTANCE` when the node has `component`, `TEXT` when it has `text`, else `FRAME`; the root is a frame) |
| `name`, `hidden` | as read; `hidden: true` creates the node hidden |
| `handle` | a name of your own; the reply maps each handle to the created node's id (unique in the spec; not `__proto__`, which Figma's message passing drops) |
| `key` | the root only: a stable name for the result (at most 200 characters); the same key sent again updates that result in place (below) |
| `box` | `{w, h}`: the node's size (the read's page-coordinate `x`/`y` in it are accepted and set nothing) |
| `layout` | `{display: "flex", flexDirection: "row" \| "column", gap, padding: [t, r, b, l], justifyContent, alignItems, flexWrap: "wrap", rowGap, columnGap, alignContent: "space-between", reverseZ}`, or `{mode: "absolute", width, height}` for none (an auto-layout field beside `mode: "absolute"` is refused) |
| `widthMode`, `heightMode` | `fill` (in an auto-layout parent) \| `hug` (an auto-layout frame, or text); fixed when left out |
| `grow`, `alignSelf`, `absolute` | a child's role in its auto-layout parent; an `absolute` child is out of the flow, so it cannot `fill`, `grow: 1` or `alignSelf: "stretch"` |
| `x`, `y` | the root: page coordinates; a child: its place in a parent without auto-layout, or an `absolute` one |
| `sizeLimits` | `{minWidth, maxWidth, minHeight, maxHeight}`, each above 0 (leave one out for no limit) |
| `strokesInLayout` | `true`: the strokes count toward the auto-layout size; on a frame without auto-layout it has no effect (a warning) |
| `fills` | `[{type: "solid", color: "#hex", opacity?}]`, or an image: `{type: "image", file}` (a path on disk) or `{type: "image", hash}` (below), or a gradient: `{type: "gradient", kind, stops, transform, opacity?}` (below); the last paint is on top; a frame without `fills` has none (not Figma's white) |
| `strokes` | `{colors: ["#hex"], weight, weights: {top, right, bottom, left}, align: "inside" \| "outside" \| "center"}`; the read's default `variableWidth: {profile: "uniform"}` is accepted |
| `radius` | a number, or `{tl, tr, br, bl}` |
| `effects` | a FRAME's or TEXT's shadows and blurs, as an effect style takes them: `{type: "drop_shadow" \| "inner_shadow", color, offset: {x, y}, radius, spread?, behindNode?: true, tokens?}` or `{type: "layer_blur" \| "background_blur", radius, tokens?}`; `tokens` binds a shadow's `color`, `radius`, `spread`, `offsetX`, `offsetY` (a blur's `radius`) to a variable. A `spread` (raw, or bound through `tokens.spread`) on a text, or on a frame without both `clip: true` and a visible fill (a paint with opacity 0 or alpha 0 is none, even one bound to a variable), is accepted with a warning (checked live: Figma never refuses it, but draws a spread only on a frame that clips and has a visible fill, and drops it on a text; a spread from a linked effect style is not checked); effects are set after the fills, fill style and clip |
| `opacity`, `clip` | as read; a frame without `clip: true` does not clip |
| `text` | the characters (a TEXT node only; with `runs` it may be left out, and given it must equal the runs joined) |
| `runs` | mixed formatting in one TEXT, in the read's form: `[{text, font?, href?, list?, indent?, paragraphIndent?, textStyle?, tokens?: {fills}}]`. A run's `font` (family, weight, size, color, lineHeight, letterSpacing, case, decoration, variationSettings) is over the node's (a family or weight left out is the node's; a letterSpacing, case or decoration left out is the default, as the read writes runs); `href` is a link (a URL); `list` (`ordered` \| `unordered`) and `indent` are a paragraph's, so every run of one paragraph gives the same, and so is `paragraphIndent` (px its first line starts in from the others, 0 or more; it takes a paragraph out of its text style); `textStyle` is the run's text style; `tokens.fills` binds its colour. Over a text style a run sets `decoration`, `color` and `href` and keeps the style; a `weight` that differs from the style's is set but takes those characters out of the style (a warning; use a run `textStyle` with that weight instead); its other font fields are accepted and not set, with a warning. A list item is at level 1 already (`indent: 2` nests it); `decoration: "none"` clears one. `linkNode` and `fillStyle` are refused by name |
| `href`, `list`, `indent` | a TEXT without `runs`: the link the whole text opens, the list every paragraph of it is in, its nesting level |
| `font` | `{family, weight (the style name, e.g. "Semi Bold"), size, color, align, valign, lineHeight: {unit, value} or {unit: "auto"}, letterSpacing: {unit, value}, case, decoration, variationSettings: {wght: 560, …}}`; Inter Regular when left out. A `variationSettings` axis the family lacks is refused before the build; the read's `weightValue` is accepted and follows `weight` |
| `autoResize`, `truncate`, `maxLines` | as read; a text with `box` and no `autoResize` keeps a fixed box, one with neither grows with its text; `maxLines` needs `truncate: true` (else a warning) |
| `renderBox`, `reference`, `fallback`, `parent` | the read's render bounds, its image paths and what held a layer pulled on its own: accepted, and they set nothing |
| `children` | the child nodes, in order |
| `component`, `props` | an `INSTANCE`: the component (a component set or component by exact name, or a component's key or id) and its property values by name — a variant's value, a text, a boolean (`{Size: "Large", Label: "Pay", Icon: true}`; a property's full `name#id` key works too). An instance takes `name`, `handle`, `hidden`, `box`, `x`/`y`, its place in an auto-layout parent and `opacity`; its content comes from the component, so `children`, `fills` and the rest are refused on it |
| `svg`, `svgFile`, `color` | an `SVG` node (inferred from either): a drawing by Figma's own SVG import, a frame of vectors. `svg` is the markup, `svgFile` the path of an .svg file in the project (read by the server like an image file: inside its directory, by real path; UTF-8; at most 1 MB). The markup is checked before anything runs (at most 262,144 characters and 5,000 elements as written, 5,000 drawn with every `<use>` expanded, 50,000 with patterns, masks, clips and markers followed too; 2,097,152 characters a batch) and refused, by path, when it holds a script, an `on…` handler, `<foreignObject>`, `<image>`, an animation, a DOCTYPE or entity, a processing instruction other than the leading `<?xml …?>`, a link or `url()` to anything but an `#id` of the drawing, a CSS `@import`, image function or escape, `xml:base`, an element inside a `<style>`, a reference that draws itself, or is not well-formed XML. `color` recolours every solid fill and stroke of it (each keeping its opacity), `tokens.color` binds them to a colour variable; `box` (or `fill` sizing) scales it. It takes `name`, `handle`, `hidden`, `opacity`, `x`/`y`, its place in an auto-layout parent and, inside a component, `propRefs.visible`; never the root, and `children`, `fills` and the rest are refused on it. A keyed re-send redraws it when its markup, colour or size changed |
| `fills[].tokens` | `{color: variable}`: the paint is bound to a colour variable (the raw `color` may then be left out) |
| `tokens` | Figma's bindable fields → a variable: `itemSpacing`, `counterAxisSpacing`, `paddingTop`/`Right`/`Bottom`/`Left`, `topLeftRadius`/`topRightRadius`/`bottomRightRadius`/`bottomLeftRadius`, `width`, `height`, `minWidth`/`maxWidth`/`minHeight`/`maxHeight`, `strokeWeight` and the per-side stroke weights, `opacity` (a number variable each), and `fills` / `strokes` (colour variables, one per paint; with no raw list, one bound paint each). A text binds `width`, `height`, `opacity`, `strokeWeight`, `fills`, `strokes`; an instance `width`, `height`, `opacity` |
| `styles` | `{text: style}` on a TEXT: the text style (its font, size, line height, letter spacing, case and decoration; those `font` fields are then accepted and not set, with a warning); `{fill: style}` / `{stroke: style}` on a FRAME or TEXT: a paint style whose paints replace its `fills` / stroke colours; `{effect: style}` on a FRAME or TEXT: an effect style whose effects replace its `effects` (each by exact name, key or id) |
| `clone`, `edits` | a copy of an existing node (below): `clone` is its id, `edits` its layers' differences |
| `fragments`, `use` | the root only: named parts (`fragments`, name → node spec); a node `{use: name}` places one (below) |
| `rows`, `columns` | an `INSTANCE`: one instance per row (below) |

A variable, component or text style is named by its exact name (case-sensitive, never guessed), or by its exact key or
id. A variable not in the file but in an enabled library is found by name too; a library component or text style is
named by its key (the Plugin API lists no library components or styles). A name that matches nothing or more than one
thing, a variable of the wrong type for its field (a number on a paint), a property the component lacks or a variant
value it does not have, or an instance that hugs when its component has no auto-layout — every one is listed in one
refusal, each with up to three candidates, before anything runs. Importing a library item is itself a write: it runs
only after the whole batch resolved, with "Allow edits" still on, and a key no enabled library publishes refuses the
batch then (an item already imported stays available in the file; nothing is built). Raw values still work: the reply
counts them as `unbound` (each raw colour, spacing, radius, stroke weight and effect, and each text without a text style).

Every other field of the read export (`textTokens`, `mainComponent`, `rotation`, `blendMode`, …) is refused by name, saying
why; a key the read export does not have is refused with the closest field names. Everything is checked before the file
is touched: the spec itself (by the dry run, the bridge and the plugin alike), then the `page` and `section` names, every font and
every design-system name against the file, with up to three candidates for each miss — and a bad spec, page, section, font or
name refuses the whole batch.
The tree is built hidden, then moved to its page and shown only when every node is in place, so it lands whole or not
at all; if a later op of the batch fails, the tree is removed and listed as `restored` (as far as the batch can be put back). Without `x`/`y` on the root,
the new frame goes 100 px right of the rightmost frame on the page, level with the topmost, so it overlaps nothing.
With only one of them, that one is kept and the other is chosen so the frame overlaps nothing: only `y`, right of
everything; only `x`, level with the topmost unless that lands on a layer, else 100 px below what is in its column.
The same holds in a section.

**Pages and sections.** With `section`, the root lands inside that section of the page (a nested one too; a section
given by id with no `page` is found on whichever page holds it, while one given by name is looked for on `page`, the
current page by default), and its `x`/`y` are the section's own: 100 px right of what the section holds and level with its top — or on a new row 100 px
below, when growing right would run the section into a neighbour — and at 80 px from its edges in an empty section. The
section grows (it never shrinks) to hold the root with that 80 px margin, and so does every section around it; a section
that then overlaps a neighbour is listed in `warnings`. `createPage: true` makes `page` when the file has no page of that
name, `createSection: true` makes `section` (beside what the page holds) when the page has none; a name the file has once
is used, so the same batch sent again lands where the first send did. Nothing is made unless asked: a page or section
that matches nothing is refused with its closest names and how to make it, and a name that matches several is refused
with their ids, asked to make it or not. A page or section the batch makes is made once, when the first op landing there
runs, and every op of the batch naming it lands in that one; a batch makes at most 10 pages and 25 sections. `createPage`
needs `page` and `createSection` needs `section`; a name to make is not blank, has no spaces at its ends and does not look
like a node id; only a `createTree` takes them. The op that made a page or section names it in its reply (`pageCreated`,
`sectionCreated`: the ids). If a later op fails, what the batch made goes back with the rest, newest first — the frames,
the sections' growth, the section, the page (the designer is moved off it first when it is the current page) — except a
page or section that holds a layer the batch did not make: it stays, with that layer, and the error says so; and a
section side the designer resized after the batch grew it keeps their size (through every op of the batch that grew
that side), said the same way. A file in a
Starter-plan team holds at most 3 pages (drafts are not held to it); there Figma refuses a fourth, and the batch is put
back.
The reply is small: `{id, created: {frames, texts, instances, svgs, clones}, handles, unbound}` for the tree (`instances`,
`svgs`, `clones`, `handles` and `unbound` only when there are any), plus `warnings` for anything that had no effect (an `x`/`y` inside auto-layout,
`strokesInLayout` without auto-layout, `maxLines` without `truncate`, a `font` field a text style sets). So a
read node can be fed back in: what the read writes on an ordinary frame or text is accepted. The dry run says the change in one sentence: the frame, its size and layout,
the node counts, where it lands, the handles, the fonts, the components, variables and text styles it names, and how
many raw values stay unbound (it does not read the file, so the names are checked when applied). A spec holds at most 500 nodes, nested at most 40 deep.

**Binding to the file (`bind: true`).** The plugin rewrites the spec's raw values into references before anything
resolves (`bridge/src/bind-values.ts`, its table gathered by `figma-plugin/src/bind.ts`), then builds it like any spec: a
solid paint's colour (a text's `font.color` through `tokens.fills`), the stroke colours (all of a node's or none), the gap,
the wrapped tracks' gap, each padding side and a radius bind to the one colour or number variable equal to them, and a
text's font to the one text style whose family, style, size, line height, letter spacing, case and decoration all equal
it and which sets no paragraph indent, paragraph or list spacing, leading trim or variable-font axis value (a text with a run in another
family, size, line height, spacing or case keeps its own font: over a style that run would lose it; where a run differs in its line height or letter spacing alone,
the style goes on the other runs instead). A colour is
equal by its 8-bit RGBA, a number within 0.01; a variable's value is its collection's default mode's, through its
aliases (a broken or looping chain has none). Candidates are the file's local variables and text styles (by name when
the name is theirs alone, else by id) and what a create table earlier in the batch makes (by name: `seedTokens` then
the spec in one call works); a variable or style a `setVariable` or `setStyle` of the batch changes is not one, nor a
variable aliasing such a variable, nor (when the batch changes a variable) a text style with a field bound to one. Several
equal: a variable whose `scopes` leave the field out is dropped, then those whose name has no word for the field (fill:
bg, background, surface, fill; text: text, fg, foreground, content; stroke: border, stroke, outline, divider; spacing:
space, spacing, gap, padding, inset, gutter; radius: radius, radii, round, corner) when one has, then one another
candidate aliases; still several, the value stays raw and is listed. Sizes, opacity, stroke weights, pictures, a paint
with its own opacity and everything inside a copy or an instance stay raw. A node's one solid colour (or one stroke
colour) that no variable equals binds to the one local paint style equal to it (`styles.fill` / `styles.stroke`), when
that style is exactly one visible, normal-blend SOLID paint with no variable bound to it (a style with an image,
gradient or video paint, or several paints, is never matched). A node's effects, all of them in order, bind to the one
local effect style whose effects equal them (`styles.effect`: the type, a shadow's colour, offset, radius, spread and
`behindNode`, a blur's radius), when every effect of that style is a visible, normal-blend shadow or a plain blur with
no variable bound to it; a node whose effects name a variable is left as written. An effect style whose shadow colour is
authored in another colour space (Display P3, OKLCH, …) is never matched, since Figma gives it projected into the
document's profile (a paint style is matched on that projection). Two or more equal paint or effect
styles: raw, listed in `ambiguous`. The reply carries `bind: {bound, instanced, unbound, ambiguous?: {count, samples: [{path,
field, value, candidates}]}, styles?: {count, samples: [{path, field, style}]}}` (at most 5 samples each; `styles` lists
each node bound to a paint or effect style) in place of `unbound`; a dry run with a plugin connected carries the
same on the step, and without one says the file decides when the write applies. A keyed re-send binds the same way, so
an unchanged file replies `unchanged`. No Figma call is added, so the batch stays one Undo step.

**Copies, rows and fragments** (all three are checked whole before anything is built, like the rest of a spec):

- **A copy with its differences.** A node `{clone: "12:34", …}` is a copy of the existing node with that id, with every
  layer and value it has (a nested main component is copied as an instance of it). Its other fields are a `patch` of
  the copy (`name`, `hidden` (not on a root copy), `opacity`, `text`, `runs`, `fills`, `strokes`, `effects`, `radius`, `layout`, `box`, `widthMode`/`heightMode`,
  `autoResize`, `styles`, `tokens`, `props`), plus its place (`x`, `y`, `absolute`, `grow`, `alignSelf`) and a `handle`.
  `edits` maps a layer of the source — its id from the read, or its exact name when that is unique in the source — to a
  patch of the same layer in the copy: `{clone: "12:34", name: "Order 2", edits: {"12:40": {text: "Shipped"}, "Total":
  {text: "$42.00"}}}`. A copy may be the root (its source must then be a frame; it is placed like a new one) or a child
  anywhere in a tree; it takes no `children` (its layers are its source's). The source stays as it is. A main component inside the
  source is an instance of it in the copy, so an edit of it, or of a layer in it, is refused (patch that instance once
  the copy has landed). A missing
  source, a page or a main component as one, a layer name that matches nothing or several layers, and a field the layer
  lacks refuse the whole batch before anything is copied, with candidates; a value Figma refuses on the copy removes
  the whole tree. A copy as the root cannot carry a `key` yet; inside a keyed spec, a copy is kept while its spec is
  the same and made again when it changes. The reply counts copies as `created.clones`.
- **An instance with rows.** `{component: "List item", props: {Size: "md"}, rows: [{Label: "Inbox"}, {Label: "Sent",
  Size: "sm"}]}` is one instance per row, each with `props` and its row's values (a row's value wins). With
  `columns: ["Label", "Count"]`, each row is the list of values in that order: `rows: [["Inbox", "4"], ["Sent", "0"]]`.
  A row table takes no `handle` (it makes several nodes). A problem of one row is named at it (`tree.children[2].rows[1]`).
- **Fragments.** The root's `fragments` names parts that are not components: `{fragments: {row: {name: "Row", layout:
  {display: "flex"}, children: [{name: "Label", text: ""}, {name: "Value", text: ""}]}}, …}`. A node `{use: "row", …}`
  anywhere in the spec is a copy of that fragment, its own fields laid over the fragment's root, and `edits` maps a
  layer of the fragment (by `name`, unique in it) to the fields it changes there (`null` drops one): `{use: "row",
  edits: {Label: {text: "Email"}, Value: {text: "jane@example.com"}}}`. A fragment may use another; one that uses
  itself is refused, and so is a spec that grows past 500 nodes once its fragments and rows are placed. A fragment no
  node uses is a warning. A handle inside a fragment used twice names two nodes, so it is refused.

**A spec from disk.** `treeFile` names a JSON file holding the spec (the value `tree` would have), relative to the
directory the MCP server was started in and inside it, at most 2 MB. The server reads it into `tree` before anything
else looks at the batch, so a spec given by path is checked, previewed and applied exactly like the same spec inline,
and the plugin never sees the path. A missing file, one that is not JSON, a path outside the project, a `treeFile`
beside a `tree`, or one on another op refuses the whole call with nothing changed. A spec a script produced costs the
model nothing to send, and a corrected one is sent again by the same path. The CLI has no write command: writes stay on
the MCP server. One such script ships with the Claude Code plugin: `<scripts>/capture-page.js --url <url> [--width
1280,390] [--map <codeconnect.local.json>] [--no-instances] [--no-bind]` renders a page in the project's Playwright and
writes a spec per width (and its images) under `design/capture/`, printing the `treeFile` ops that land it, each with
`bind: true` (`--no-bind`: without). It scrolls through the page once first, and its summary line counts what was skipped,
dropped and approximated at each width. Shadows become effects and gradients gradient fills; one Figma cannot draw (a
repeating or tiled gradient, the shadow of a box that paints nothing) is counted, with why in the report's `notes`; one it draws a
little otherwise (another colour space, an inset shadow over what is in its box, the shadow of a picture with see-through parts) is counted as approximated; a shadow whose spread is fitted to its border or ring, and so
is bound to no effect style, is in `notes` by how many layers. Text is written in the font the browser drew it with, and a font the file
lacks refuses the write; the one exception is text that asks for the generic `monospace` family alone, which a Mac draws
in Courier, a font Figma does not offer: it is written in Courier New (the same letter widths) and counted as
approximated (`generic-font`), while a page that names Courier itself is not changed, and the report's `notes` say that
Figma will refuse it. An element the component map names (`design/codeconnect.local.json`, a root
`codeconnect.local.json`, or `--map`; by its `data-component` — `Export` or `module#Export`, its props in `data-props`
JSON — else the component a React development build rendered it with) is an instance of the map's Figma component (by
its key, else its id, else its name), its props read back through the map's `props` and `variantOverrides`. The report
(`<name>.capture.json`) adds per width `instances {count, byComponent, warnings}`, `namedUnmapped` (code components the
map does not name, with counts) and `candidates [{name, count, nodes, paths, specFile}]`: each part repeated with no
component, written as a `COMPONENT` spec (a TEXT property per text that differs) under
`design/capture/<name>@<width>.candidates/`; making one does not replace its occurrences (swap them for instances with `replaceWithInstance`, or map it, then capture again).
Each width also gets a page map, `<name>@<width>.paths.json` (which element each node of the spec was made from). Once
the screen is written, `capture-page.js --verify <export>` checks it against the page — the export being the root read
with `figma_export_url {url: "<root id>", writeToDisk: true}` — with the verify step's own `verify-screen --expect`,
`verify-probe` (each layer matched by its element, or the part of its words, through the page map; the page scrolled
through first, as the capture does) and `verify-screen --compare`, and prints its verdict (shadows and gradients are compared by value too), what it did not compare (what the
capture could not write, pictures) and the compare's headline; the verify set and its report are under `<out>/verify/` (by default
`design/capture/verify/<Layer>__<id>.report.json`), never in `design/verify/`.
The whole procedure is in the design-in-figma skill's `references/capture.md`.

**Re-send updates in place.** A root `key` is stored on the result (as this plugin's own plugin data: the key and each
node's own spec fields on every node it builds, and the root's id under the key on the document). When a spec with the
same key comes back and the result is still in the file, it is updated instead of a second one being built:

- each node is matched to the one built from the spec sent last time — by `handle`, then by a `name` unique among its
  siblings on both sides, then by an identical spec, then by what the two have in common (their words, or their fields
  when neither has any), in order (two named nodes pair only when the names are the same). So a child dropped or added
  leaves its same-named and unnamed siblings as they are. A child that could be either of two layers, one of which the
  designer changed by hand, refuses the batch rather than put their edit on the wrong one; the error says how to tell them
  apart (the last spec again with a `handle` on each, then the new one);
- a matched node keeps its id, and only the fields that differ from the spec sent last time are set (through the same
  code as `patch`, plus `x`/`y`, `absolute`, `grow`, `alignSelf`, `clip`, `sizeLimits` and `strokesInLayout`, and a plain text's `font`), so
  whatever the designer changed by hand in the meantime stays unless the new spec changes that field; a field the new
  spec drops goes back to what a fresh build leaves it at (no fills on a frame, opacity 1, no auto-layout, …). A centred
  or right-aligned text that sizes to its content, and a middle- or bottom-aligned one of either sizing (`width_and_height`,
  `height`), stays at its spec's `x`/`y` when its words, font, text style or width change;
  one the designer moved, or typed other words into, grows from where it stands;
- a node the new spec adds is built in its frame; one it drops is removed; one that changed type or component, or whose
  change cannot be made in place (a text's `runs` or the `font` under them, `truncate`, `maxLines` or sizing mode, a dropped text style, an
  instance's dropped property, name or size), is built anew in the old one's place, which is removed. A text built anew
  takes over the words, colour and name the designer gave the old one by hand, unless the new spec changes them, and
  `warnings` says so. Nothing else set by hand is carried over to a layer built anew, so each such edit is named, on the
  review card the designer approves, in `warnings` and, in the same words, in the dry run's step `warnings`: "'Total' is built anew, and what was set by hand on it (font size
  and line height) is lost". Named for a text: its font, size, line height, letter spacing, letter case, underline or
  strikethrough, text style (also one the new spec no longer names), link, list, paragraph spacing and alignment, on
  the whole text or a part of it; for a text and a frame: stroke, effects, size, truncation, rotation, constraints,
  blend mode, opacity and visibility; for a frame also its fill, corner radius, auto-layout (gap and
  padding included) and clipping; for an instance: what was overridden inside it and on the instance itself (its own
  fill, stroke, effects, corners), each component property with another value than the spec (or, left out of it, the
  component's default) gives it ("property 'Label'"), its size where the spec gives one, and its opacity. Prototype links go with a text
  or a frame built anew whoever made them, the designer or a `setReactions` op, so they are not called set by hand:
  the card says "the prototype links on it are not made again, whoever made them", and `warnings` says to send them
  again with `setReactions` (the reply's `rebuilt` gives the new id of each layer `warnings` names, by its old one). The
  annotations on a layer built anew go with it and are said the same way (`annotate` pins them again); not those on a
  layer inside an instance, a drawing or a copy. A frame that becomes another
  kind of layer goes with its layers: the card counts each layer inside it that has any of these changed ("and on 2
  layers inside it"). An edit the new spec sets to the same value is not named, nor is anything on a layer updated in
  place. A card that builds many layers anew names the first five and counts the rest; `warnings` has them all. Not
  read: hand edits to the layers of a drawing (`svg`) or of a copy (`clone`), which have no spec of their own to be
  held to; an instance swapped for another component; a variable font's axis changed alone (Figma gives every axis on each
  read, set or not); a layer's place and order in its frame; a text's stroke side when the spec gives no `align`; layout grids
  and export settings. The reply and the dry run also list every layer that is other than the spec it was last built from,
  by hand or by a `patch` of yours, in `handEdits: {layers: [{id, name, keeps?, replaces?, loses?}], notRead}`: what was changed, in
  the card's words, by what the write does with it (`keeps` it, `replaces` it with the new spec's value, or `loses` it: the
  layer goes, or new words leave a word's formatting no place). An instance's `props` are set whole, so one changed by
  hand is replaced when any of them changes. A name past 40 characters is cut. A change the new spec makes too is not listed, nor one on
  a component set's own frame; with none there is no `handEdits`. Two can be listed though nobody touched them: a frame with
  no size in either spec, as "size", once its auto-layout is dropped; an instance whose set has another default variant now. New `runs`
  over words they edited, or new words over a text they coloured in part, are refused;
- a frame whose children change order is reordered, and a layer the designer added inside keeps its place;
- a layer moved into another frame of the result since the last send, which the spec still has where it was: if it, or a
  layer in it, was changed by hand, the batch is refused, and the error gives the `move` that puts it back (send that in
  a write of its own, then the spec again; with the frame it was in deleted, the error says to send the spec with the
  layer where it is now). With no change the plugin can tell, it is built again in its frame, the
  moved one is removed, and `warnings` says so. A spec that has the layer where it was moved to keeps it there;
- a layer the new spec itself has in another frame (or in a new frame around it): it is built again there and the old one
  removed, unless it, or a layer in it, was changed by hand. Then the batch is refused, and the error names the layer and
  gives the `move` into its new frame (send that in a write of its own, then the spec again: it keeps its id and the
  change). When that frame is new too, send the spec first with the new frame and the layer still where it was, then the
  `move`, then the spec. A layer that has a `handle` is known by it alone; one without, by a spec that only one layer has
  before and after (its own `x` and `y` may differ). Otherwise it counts as dropped, and goes with what was changed on it, so give a `handle` to
  layers you may move.

Removals run last, with the batch's deletes; a node to be removed that holds a layer this key did not build refuses
the batch (move the layer out, or keep the node in the spec). So does one that someone moves another layer of the same
result into while the batch runs, a layer the batch has just built included: nothing is removed. And so does one the
designer changes by hand while a batch that did not wait for review runs, a second change of the same thing, a prototype
link or an annotation included: the error names the layer and the change, and the spec sent again carries it over or says it
(but for a link or an annotation on a layer the spec drops, which goes with it). (On a layer that stays, such a change can be overwritten.) Everything else is put back like any op's (as far as it can be) if the batch
fails, and the update is one Cmd-Z step. `page` and `section` must be left out or name the page and section the result is in (an update never moves it, nor makes a page or section). One key may appear
once per batch. If the result was deleted, the key builds a new one.

The reply lists only what changed: `{id, key, changed: [{id, handle?, fields}], created, removed, reordered, handles, rebuilt, handEdits}`
(each part only when there is any; `handles` only for nodes built now or newly given a handle), or
`{id, key, unchanged: true}` when the spec is the one sent last time. A fix round of one text is a reply of about 25
tokens.

`patch` changes an existing node by id. `set` names the node's fields the way the read export (and a `createTree` spec)
names them, and only the fields given change; each is checked with the rule the tree spec uses for the same field:

| Field | Value |
|---|---|
| `name`, `hidden` | the layer name; `hidden: true` hides it, `false` shows it |
| `opacity` | 0 to 1 |
| `text`, `styles` | a TEXT's characters; `{text: style}` sets its text style; `{fill: style}` / `{stroke: style}` a paint style over the node's paints / strokes; `{effect: style}` an effect style over its effects (each by exact name, key or id) |
| `font` | a TEXT's font in place, as in a tree spec but for `color` (use `fills`): each field given is set on the whole text, and one left out stays as it is, run by run (a bold word, a link; its variable-font axes, not under another family; under a new weight all but `wght`, and but the slant or width when the old or new style name says one, as in "Bold Italic" or "Condensed"). `case: "original"`, `decoration: "none"` and `valign: "top"` turn those off. On a text in a text style (or with a part in one) only `align` and `valign` are taken: anything else would take it out of its style, so it is refused. A font the file lacks is refused before anything changes, and in the dry run; when it leaves out the `family` or `weight` and an earlier op of the batch can change that on the same text (a rule counts whatever it matches), it is looked up as its op runs, and the batch is put back if it is missing |
| `runs` | a TEXT's characters in styled runs, as in a tree spec: the text is replaced whole, each run over the formatting its first character has now (or its text style), a link or list a run leaves out cleared; put back run by run if a later op fails |
| `autoResize` | a TEXT: `width_and_height` \| `height` \| `truncate` \| `none` |
| `fills` | `[{type: "solid", color, opacity?, tokens?: {color: variable}}]`, replacing the paints (`[]` for none) |
| `strokes` | any of `{colors, weight, weights: {top, right, bottom, left}, align}`; only the parts given change (`colors: []` removes them) |
| `effects` | shadows and blurs as in a tree spec, replacing the node's (`[]` for none); put back, with the effect style it had, if a later op fails |
| `radius` | a number, or any of `{tl, tr, br, bl}` |
| `layout` | any of the tree spec's `layout` fields but `width` and `height` (the size is `box`), only those given change (`display: "flex"` turns auto-layout on; on a frame that has it, `{gap: 12}` alone is enough); `flexWrap: "nowrap"`, `alignContent: "auto"` and `reverseZ: false` turn those off; `{mode: "absolute"}` removes auto-layout |
| `box` | `{w, h}` or either one: a fixed size (a TEXT's box is fixed: its `autoResize` becomes `none`, or `height` when only `w` is given) |
| `widthMode`, `heightMode` | `fill` (in an auto-layout parent) \| `hug` (with auto-layout, or a TEXT) \| `fixed` |
| `tokens` | as in a tree spec, a field → a variable; `null` unbinds the field and keeps its value |
| `props` | an INSTANCE's property values by name, as in a tree spec (a variant's value, a text, a boolean) |

Before anything runs, the plugin checks that the node exists and has each field (a `text` on a frame, `props` on a
frame, a gap on a frame without auto-layout, `fill` in a parent without auto-layout are refused by name), that every
variable, text style, property and variant value resolves exactly as in a tree spec (a library variable named in a
patch is imported only once the whole batch resolved), and that the fonts a text change needs load. Any other field
(`type`, `x`, `children`, …) is refused by name. The reply is `{id}` per patch (with `unbound` when raw colours,
spacing, radii, stroke weights or effects were set where a variable could stand). The dry run shows one row per field
(`fields: [{field, to}]`) and the change in one sentence.

`patchWhere` is a patch by rule: the same `set` on every layer its `where` matches within its `scope`, one op however
many match. The kinds: `text` (a text's characters equal), `fill` (a visible solid fill of that hex colour, its alpha
pair the paint's opacity), `variable` (bound to that variable, by name, id or key), `instanceOf` (an instance of that
component or set) and `name` (`*` is any run of characters). `fill` and `variable` go by the colour a text shows, which
can be other than its layer's own. Layers inside an instance, a main component or a set are
never matched (patch the main component). A page, variable or component name is never guessed. A rule picks from the
file as it is before the batch runs (an earlier op of the batch does not change its matches). The dry run's step
carries `match: {total, pages: [{page, count}], samples (3), token, needsToken}`, never the full list; a real run over
25 matches must carry `token`, and one whose matches changed since is refused, as is one matching nothing or over
2000. Each match is checked and applied as a patch by id (a misfit refuses the batch, counted with a few named), it
always waits for the designer's review, and the reply is `{matched, pages}`. A locked layer the rule fits is skipped: it
is in neither the counts nor the token, `match.locked` and the reply's `skippedLocked` name it, and a rule that fits only
locked layers is refused.

A **locked layer** (one the designer locked, or one inside it, whoever made it) is kept as they left it. A `createFrame`,
`createText` or `createTree` into a locked parent or section is refused before anything runs, and so is a keyed or
component re-send that would add or reorder a layer inside one, or remove one. A `patch`, `setFill`, `setText`,
`setReactions` or variable mode on one, and a re-send that updates one, always waits for the designer's review; the card
and the dry run's `locked` name the layers. The lock is read again right before each change. One thing does not
wait: a re-send that sets none of a locked layer's values but gives it a `handle` it did not have (or only fields that
set nothing, such as `renderBox`) updates the plugin's own record of that layer, which Figma shows nowhere. A card for
it would show the same layer before and after, for every locked layer the first time a design is given handles, so
there is none, and the dry run does not name the layer. Keep the handle from then on: the layer is known by it alone,
and a re-send that renames it or leaves it out counts the locked layer as removed, which is refused.

`move` and `delete` take any layer of the file, the designer's own included (one this plugin session did not create
since its window was opened). A delete takes everything below the node; one that takes a layer this session did not
create **always waits for the designer's review**, whatever "Review each change first" says, because the batch cannot
put it back (only the designer's Undo in Figma can). Refused before anything runs, every problem listed: a page; a
layer inside an instance (hide it with a patch `hidden: true`, or change the main component; an instance itself moves
and deletes whole); a locked layer, one inside a locked layer, a move into one, and a delete of a layer holding one (a
plugin could write through Figma's lock; the write keeps it); a delete of a main component, set or variant this session
did not create, or of a layer holding one (its instances would lose it; moving one is fine); a variant moved out of its
set, or a layer moved into a set (reordering a variant in its set is fine); a section moved into anything but a page or
a section; deletes that take more than 500 layers this session did not create in one batch. A move is refused into the
node itself, into an instance, or past the end of the new parent's children, and is put back if a later op fails. A
move into, out of or within a main component changes its instances, so it waits as a source edit does. An
op that names a node a delete of the same batch removes is refused up front; deletes run after every other op. The
reply is `{id, parentId}` for a move and `{id, deleted: true}` for a delete. A dry run a plugin answers carries each
delete's `deletes: {layers, existing}` and any refusal the file gives (`refusedByFile`).

`replaceWithInstance` swaps a layer built by hand as a copy of a component (a captured page's candidate occurrence, a
detached instance) for an instance of that component, where the layer was: the same parent and place among its
siblings, its position, and its size where the component's differs. It carries over what matches: the variant values
the layer's name spells (then `props`), the texts and the shown or hidden layers that pair with the component's by
their place in the tree (through the component's property when it has one for them, else as an override), and the
layer's own visibility, opacity and prototype links. What has no counterpart goes with the layer, and so do the
links to it, the links on layers inside it, the flow it starts and a link that starts on drag. A batch with a swap
holds only swaps, each layer once: the layers are removed after every instance has landed, as deletes are, and a swap
of a layer this session did not create **always waits for the designer's review**, like a delete. Refused before
anything runs: a layer that is not a frame or a group, a locked layer or one inside an instance, one that holds a main
component or lies inside the component it is swapped for, one inside another layer the batch swaps, a component the
file does not have, and a property or value the component lacks. The reply is `{id, swapped, carried, lost}`: the new
instance, the layer it replaced, and how much was carried over and lost. A dry run a plugin answers carries each swap's
`swap: {component, variant?, carried, lost, resized?, existing}`: show the user what is lost before sending it.

**Source edits** change a design-system source once, and Figma carries the change to everything that uses it: one op
instead of one per node, and the nodes stay bound. Only this file's own sources can be changed: a variable, style or
component that lives in another library file is refused, naming the library when Figma says which (it does for a
variable; for a style or a component only the file's library registry, document plugin data `libraryRegistry`, can).
A library variable the file already uses is found by its key even when its library is no longer enabled (through the
local variables that alias it and the local styles bound to it): it can be bound in a spec, a patch or a style's
`tokens` with no import, and a source edit of it is refused as a library's. A file on a Figma plan that allows fewer
modes than a copied collection has refuses a value for a mode past the limit; the error names the mode and the plan,
and the batch is put back as far as it can be.

- `setVariable` sets a local variable's value per mode. `values` maps a mode's exact name (or its modeId) to a value as
  the read export's `values` writes one: a hex colour for a colour variable, a number, a string, `true`/`false`, or
  `{aliasOf: <variable name, key or id>}` (an alias of the same type; one that would make a loop is refused). `value`
  sets the only mode of a one-mode collection (refused, listing the modes, when there are several). A composed colour
  is refused by name. The reply is `{id, modes}`.
- `setStyle` changes a local style. `set` takes the read export's style field names, and only those given change; a
  style is one kind, so fields of two kinds are refused:

  | Kind | Fields |
  |---|---|
  | paint | `paints`: `[{type: "solid", color, opacity?, tokens?: {color: variable}}]`, replacing the paints |
  | text | `font` (family), `weight` (style name), `size`, `lineHeight` (`{unit: "px" \| "percent", value}` or `{unit: "auto"}`), `letterSpacing` (`{unit: "px" \| "percent", value}`), `case` (`original` \| `upper` \| `lower` \| `title` \| `small_caps` \| `small_caps_forced`), `decoration` (`none` \| `underline` \| `strikethrough`), `paragraphSpacing`, `paragraphIndent`; `tokens` (a field — `fontFamily`, `fontStyle`, `fontWeight`, `fontSize`, `lineHeight`, `letterSpacing`, `paragraphSpacing`, `paragraphIndent` — → a variable's name, key or id; `null` unbinds and keeps the value; bound after the raw values) |
  | effect | `effects`: `[{type: "drop_shadow" \| "inner_shadow", color, offset: {x, y}, radius, spread?, behindNode?, tokens?}]` and `[{type: "layer_blur" \| "background_blur", radius, tokens?}]`, replacing the effects; `tokens` binds a shadow's `color`, `radius`, `spread`, `offsetX`, `offsetY` or a blur's `radius` to a variable |
  | any | `name`, `description` |

  The style's fonts (now and after) must load (when its font is bound to a variable an earlier op of the batch changes,
  they are checked when the edit applies). The reply is `{id}`.
- A change to a main component (or to a layer inside one or inside a component set) is a source edit too, whichever op
  makes it: a `patch`, a variable mode, prototype interactions, a layer made, moved, deleted or swapped inside it.
  Every instance follows. A layer inside a library component is refused.

With a plugin connected, the dry run asks it what each source edit carries to (`writeImpact`, a read that needs no
"Allow edits"): `affects.nodes` counts the layers that use the variable or style (directly, through an alias, or
through a style bound to the variable; a text by the colours it shows, which can be other than its layer's own), `affects.styles` and `affects.variables` the styles and aliases bound to a
variable, and `affects.instances` a main component's instances. A source edit the file refuses as it is now shows
`refusedByFile` with the reason. With no plugin connected the preview says the counts are missing, rather than
guessing. If a later op of the batch fails, a source edit is put back with the rest, as far as the batch can be (a
variable's old values and aliases, a style's paints, effects, fonts and its bound variables).

**A design system from nothing** is two tables, each one op: `createVariables` makes a collection, its modes and every
variable; `createStyles` makes paint, text and effect styles whose values name variables. Both go before every other
op of a batch (an op before one is refused), and they run first: a `createTree` or a `patch` after them names a new
variable or text style by name, so tokens and the screen that uses them can land in one call. A name the file already
has is updated in place, never duplicated — the collection by its exact local name (its modes matched by name, a
missing one added), a variable by its name within that collection, a style by its name and kind — and the reply says
so per row. Only this file's own count: a library's collection or style with the same name is not matched, and a local
one is made beside it. A new variable that another variable of the file shares a name with (in another collection), or
that two tables make, is refused for the op that names it, since the name would then match two.

- `createVariables` rows are `[name, type, …values]`: `type` is `color`, `number`, `string` or `boolean` (Figma's
  COLOR, FLOAT, STRING, BOOLEAN), then one value per entry of `modes`, in that order (one value, and no `modes`, for a
  collection with one mode: a new one keeps Figma's default mode, an existing one must have one mode). A value is the
  read export's (`values` in variables.json): a hex colour, a number, a string, `true`/`false`, or
  `{aliasOf: <variable>}` — a row of the same table (before or after it), a row of an earlier `createVariables` of the
  batch, or a variable the file (or an enabled library) has, by name, key or id. An alias must hold the same type, and
  a loop of aliases (inside the table, or through the file's own) is refused. A variable's type cannot change: a row
  whose name the collection has with another type is refused. A new mode beyond the file plan's limit is refused by
  Figma; the error names the mode and the plan, and the batch is put back. A new variable takes its first value in an
  existing mode the table leaves out; the variables the table does not list keep their values (and, in an added mode,
  start with the default mode's, as Figma does). New variables keep Figma's default scopes. A name with
  `.`, `{` or `}`, an empty part between slashes, or a part that starts with `$` is refused before anything runs
  (Figma's own variables panel refuses all but the empty part, which it joins: `a//b` becomes `a/b`). A
  table takes at most 1,000 rows (`createStyles` too). The reply is
  `{id, result, modesAdded?, rows}`: the collection's id, `created` / `updated` (it gained modes) / `unchanged`, the
  modes it gained, and per row, in table order, `[variable id, "created" | "updated" | "unchanged"]`.
- `createStyles` rows are `{name, kind, set}`: `set` takes setStyle's fields for that kind (the table under source
  edits), naming variables in the read export's form — a paint bound to a variable is `{type: "solid", tokens: {color:
  <variable>}}` (its `color` may be left out), a text style's fields bound through `tokens`, a shadow's `color`,
  `radius`, `spread`, `offsetX`, `offsetY` and a blur's `radius` through the effect's `tokens`. `set.name` is refused
  (the row's `name` names it). A variable may be a row of a `createVariables` earlier in the batch. A new text style
  starts as Inter Regular. The reply is `{rows}`: per row `[style id, "created" | "updated" | "unchanged"]`.

The dry run (with a plugin connected) gives each create op a `plan`: `create` lists what it would make (`collection
'…'`, `mode '…'` and the new rows' names) and `update` the names the file has already, changed in place. If any op of
the batch fails, everything the tables made is removed (the collection, its added modes, the variables, the styles)
and everything they changed is set back, with the rest of the batch.

**Images** are fills. A paint `{type: "image", file: "<path>"}` names a PNG, JPEG or GIF on disk, relative to the
directory the MCP server was started in; `{type: "image", hash: "<40 hex>"}` names an image the file already has (the
`hash` of an image fill in the read, or one a write's reply gave). Either takes `scaleMode` (`fill`, the default, \|
`fit` \| `tile`), `scale` (a tile's) and `opacity`; the read's `intrinsicSize` is accepted and sets nothing; a crop
(`scaleMode: "crop"`, `transform`), `rotation`, `filters` and `tokens` are refused (not yet). They go wherever paints go:
a `createTree` node's `fills` (a fragment, a row, a copy's edits), a patch's `set.fills`, a paint style's `paints`.

- An image's bytes never go in a spec: a `data`, `bytes`, `base64`, `src` or `url` key, a `data:` URI or a URL as `file`
  or `hash`, is refused before anything is read. So is an `image` key: the server sets it.
- The MCP server reads every file before anything else checks the batch (after a `treeFile` is read in and
  `seedTokens` became its tables), as safely as a token file: inside its directory by name and, once symbolic links are
  followed, by real path; a regular file; at most 8 MB. The format is read from the bytes, not the name: PNG, JPEG or
  GIF (a WebP, an SVG and the rest are refused by what they are), at most 4096 px on either side (Figma's limit). A
  batch's images are at most 32 MB together; the same file named by many paints is read once. Any problem refuses the
  call before the plugin is asked.
- Each paint is sent as `{type: "image", file, image: <sha-256 of the bytes>, …}` and the bytes once per image beside
  the ops (`images`: id → base64), only on the wire to the plugin: never in a reply, the dry run or the spec a keyed
  re-send stores. So a re-send of an unchanged file changes nothing, and one whose file changed updates that fill.
- The plugin looks up each `hash` first, then makes each image (`figma.createImage`) only when the batch runs: once the
  whole batch resolved and, for a write that waits for the designer's review, once it is approved (or previewed), and
  before it touches the document. So a batch refused for another reason, or rejected, loads no image. Bytes Figma
  cannot open, or a hash the file does not have, refuse the whole batch, naming the file or the hash; no image after
  the bad one is made, and none more once "Allow edits" is turned off. A refusal that comes after an image loaded (or
  a library item was imported) says so instead of "Nothing was changed.": "No layer was changed, but the batch had
  already loaded 1 image file into Figma." The
  reply lists each image made from a file as `images: [{file, hash, w, h}]`, to reuse by `hash` in a later spec.
- The dry run reads and checks the files too (it needs no plugin) and gives each step's `images` ("photo.png: PNG
  800×600, 41 kB"); a `hash` is looked up only when the write runs.
- The bridge's frame cap (`FIGMA_BRIDGE_MAX_PAYLOAD_MB`, 128 MB by default) must hold the batch's images as base64
  (about 43 MB at the 32 MB cap); a lower cap refuses a batch that does not fit when it is sent.

**Gradients** are fills too, in the read's own fields: `{type: "gradient", kind, stops: [{pos, color}], transform, opacity?}`.
`kind` is `GRADIENT_LINEAR`, `GRADIENT_RADIAL`, `GRADIENT_ANGULAR` or `GRADIENT_DIAMOND`; `stops` are at least two, in order, `pos` from 0 to
1; `transform` is Figma's gradient transform (two rows of three numbers, with an inverse), which takes the layer's unit
square into the gradient: `[[1,0,0],[0,1,0]]` runs left to right, `[[0,1,0],[-1,0,1]]` top to bottom. They go wherever paints go: a
`createTree` node's `fills`, a patch's `set.fills`, a paint style's `paints`.

- Refused by path, not yet written: a stop bound to a variable (`stops[i].tokens`), a `blend` mode, a gradient on a stroke or
  on a run. `bind: true` leaves a gradient as it is, and it does not count as `unbound`.
- Positions, colours and the transform are compared with a small tolerance when a re-send asks whether the designer
  changed them (Figma keeps them as 32-bit floats), so a gradient nobody touched is never said to be edited.
- Releases up to 0.4.0 do not take one: a plugin that old answers "'gradient' cannot be written yet", and `figma_write`
  then adds that the plugin is older than this dtwin and to run `dtwin plugin update` (it says so whenever a plugin refuses a
  batch's shape that the server's own copy of the check takes; for a plugin newer than dtwin it says to update dtwin). An
  older dtwin's dry run refuses it in the same words: update dtwin.

**Seeding the tables from the project's code tokens** is one op: `seedTokens {file, collection?}`. The MCP server reads
the file and puts the tables it makes in the batch in its place, before anything else checks the batch. So the token
values do not pass through the model (only the short excerpts the `unmapped` and `partly` reasons quote, below), and the dry run, every check, the one undo step and the put-back are the create
tables' own. It goes first in a batch, like them; the 50-op limit counts the tables it made.

- Files read: a DTCG token file (`tokens.dtcg.json`, as design-to-code writes it, or a hand-written DTCG 2025.10 file),
  a DTCG resolver (`tokens.resolver.json` with its set and context files), and a CSS file of custom properties
  (`tokens.css`, Tailwind's `theme.css`; any file ending in `.css`, below). A JSON file's kind is told by its content.
  Sass, Less, script files and native token files (Swift, Kotlin, Dart) are refused: they are out of scope.
  Every file read (the resolver and each `$ref`) stays inside the directory the server was started in, with its
  symbolic links followed (a link inside the directory to a file outside it is refused; the real path is then opened
  without following a final link), is a regular file of at most 2 MB, and is JSON (a `.css` file: UTF-8 text); a byte-order mark at its start is ignored. This guards against a link (or
  `..`) in the project leading out of it, not against a process that rewrites the project directory while it is read. A `$ref` that is a URL, an absolute path, a pointer into the resolver (`#/…`) or
  has a `#fragment` is refused.
- Collections and modes: from a resolver, each set is a collection (its `$extensions["figma.com"].collection`, else
  the set's name), and the modifier of that collection gives its modes, the default first. A context file holds only
  what differs; the rest comes from the set. A token is typed by its set, else (a token only contexts give) by the
  default context; a context that gives it a `$type` making another kind of variable is refused. A token only
  modifiers give, and several collections' modifiers give, is seeded by the first collection whose modifier gives it,
  or not at all: if it fails there, it is in `unmapped` with that collection's reason. Each other collection's value
  for it is noted (in `partly` when it is seeded, else beside it in `unmapped`). From a `tokens.dtcg.json`, the modes are each token's
  `$extensions["figma.com"].modes`, and the collection is `collection`. The default mode goes first (Figma's default):
  the token's `$extensions["figma.com"].defaultMode` (design-to-code writes it), else the one mode whose value is the
  `$value`, else the order of the keys. Tokens with different modes go into one collection per set of modes, named
  `<collection> (<mode> / <mode>)` (a number added when two sets of modes would get the same name); a token with no
  modes goes into the one-mode collection, and so does a token with one mode, which takes that mode's value for a
  variable and a style alike (and, for a colour variable, its `modeOpacity`; a style takes no figma.com opacity, which
  is listed in `partly`). A file is a resolver when it has a `resolutionOrder` list or a set with a
  `sources` list, so a token tree may have a group or a token named `sets`.
- Names and values: the path joined with `/` (`color.brand.primary` is `color/brand/primary`), and `{a.b}` is an
  alias of `a/b`. A colour is a hex (an sRGB colour from its components, each from 0 to 1, or past it by a rounding error; another colour space only through its `hex`);
  a numeric `opacity` in `$extensions["figma.com"]` goes into the alpha. A dimension in px is a number, rem and em
  count 16 px. `number`, `string`, `fontFamily` (the first of a list), `fontWeight` (a named weight is its number), and
  a string token whose `$extensions["figma.com"].originalType` is `boolean`. A group's `$type` holds for the tokens
  in it. A `typography` token is a text style and a `shadow` token an effect style; a `{ref}` in it is bound to that
  variable. A line height that is a multiple of the font size is set as a percentage, not bound. A style has no
  modes: it takes the default mode's value, and a mode whose value differs is listed in `partly`.
- Not seeded, and listed in `unmapped` with the reason: gradient, cubicBezier, duration, border, transition and
  strokeStyle tokens, an unknown `$type`, a value that cannot be read, an alias to a token that is not in the files
  (and a token that aliases one that is not seeded), a loop of aliases, a colour alias with an opacity of its own, a
  token inside another token (a token cannot also be a group; DTCG puts a group's own token in `$root`; a `$root`
  with no `$value` is read as the group itself), a `$value` on the document root (a token needs a name), a name that is
  empty or has `.`, `{` or `}` in it, and every token under such a name. A description is not carried. A collection over 1,000 variables is refused.
- From a CSS file (the Figma text and effect styles in a `tokens.css` / `theme.css` that `tokens.js` wrote are left out, in one `unmapped` entry that names each: they are styles, not variables; a line of yours beside them is seeded, and one that could be either is seeded and listed in `partly`): each custom property is a token, named as written without its `--` (`--color-bg` is `color-bg`; CSS
  has no groups, so write `\/` in a name to keep one: `--color\/bg` is `color/bg`). `:root`, `html` and Tailwind's
  `@theme` (and `@layer` around them) give the base values. A theme selector gives a mode: `[data-theme="dark"]`
  (alone, or on `:root` or `html`), `.dark` or `.light`, a class on `:root` or `html` (`html.sepia`), and
  `@media (prefers-color-scheme: dark) { :root { … } }`; all of them are one set of modes, the theme's, and the same
  mode name from two of them is one mode. In a file `tokens` wrote, a base value it says again for a section in
  another mode is no change, and neither are the values of a parent mode it says again for the brand modes that belong
  to it, nor the base it says again under every theme for a variable only a brand changes: those are written in `:is(…)`, which names no mode, so a brand's collection holds its overrides alone. Another `data-` attribute (`[data-density="compact"]`) is a set of modes of
  its own. The tokens no theme selector sets go into `collection` (one mode); the ones a set of modes changes go into
  a collection of their own whose first mode is the base, `Default` (or the mode a selector list names with `:root`:
  `:root, [data-theme="light"]` makes it `light`; a file mode named `Default` otherwise is refused, as it would take the base's place), and a mode that does not set a token takes its base value, as the
  cascade does. A set of modes' collection is named by it, `<collection> (theme)` (`<collection> (density)` for
  `[data-density]`), so a mode added later seeds into the same collection. A token two sets of modes change is seeded
  in the first (`partly` says so). A theme selector not on `:root` or `html` (`.dark`, `[data-theme="dark"]`) is
  read as if it were on the root element; where the base's declaration wins there (an `!important` one, say) and
  would not on an element inside the root that has the class, `partly` says so. Where a name is set more than once, each mode takes the value the
  browser's cascade would give an element in that mode (`!important`, then `@layer` order, a layer's own declarations
  after its sublayers', then specificity, so `:root` over `html`, then the later one), and `partly` says so when the values differ. A `\r\n` file reads like a
  `\n` one. Values: `var(--x)` is an alias of `x` (a fallback is not read, and said); hex, `rgb()`,
  `hsl()`, `hwb()`, `oklab()`, `oklch()`, `color(srgb …)`, a named colour and `transparent` are a colour (an `oklab`,
  `oklch` or `color(srgb …)` colour outside sRGB is clipped, and `partly` says so); px, rem and em are a dimension (rem and em count 16 px); a
  bare number is a number; a quoted string or plain words are a string (a font stack's first family, and said).
  Listed in `unmapped` with the reason: `calc()` and any other value the browser works out, a value that mixes `var()`
  with more, a shorthand of several parts (a shadow, a border), another unit (`%`, `vh`, `ms`), `lab()`, `lch()` and
  other colour spaces, `light-dark()`, `color-mix()`, `currentColor`, a CSS-wide keyword (`inherit`), a name with `.`,
  `{` or `}`, a token only a theme sets when the base has none, and a custom property set anywhere else (another
  selector, a nested rule, another `@media`, `@supports`, `@container`), said with where. A file that is not
  well-formed CSS (a block or comment never closed, a `}` that closes nothing, blocks nested more than 32 deep) is
  refused, naming the line.
- Limits, checked before anything is built (token-seed.ts): a resolver makes at most 50 collections
  (`MAX_SEED_COLLECTIONS`: one `createVariables` op each, and a batch takes 50 ops) and names at most 200 files
  (`MAX_SEED_FILES`); a seed reads at most 20,000 tokens (`MAX_SEED_TOKENS`: a `tokens.dtcg.json`'s or a CSS file's custom properties, or a resolver's
  across its sets and every context; every token counts, one that is not seeded too, and the read stops once it is
  past the limit; a CSS file's custom properties are counted once the whole file is parsed, which a 2 MB file bounds;
  what a file `tokens` wrote says again under `@scope`, `:where(…)` or `:is(…)` is not counted).
  A resolver's or a CSS file's build reads at most 1,500,000 values (`MAX_SEED_WORK`: a value per mode
  of each name a collection seeds; for a CSS file, checked once the file is parsed, and also counting each declaration
  once per theme selector of its rule). A CSS file gives one set of modes at most 40 modes, its default counted
  (`MAX_CSS_MODES`, Figma's own most for a collection; a plan may allow fewer). One seed's tables, and a batch's seeds
  together, take at most 8 MiB as JSON (`MAX_SEED_BYTES`: UTF-8 bytes of names, modes and values, a value counted once
  per mode it is in; a batch stops at the file that passes it). A CSS file's cascade layers nest at most 32 deep, as
  its blocks do. Past a limit, the seed is refused and the reason says which. The `unmapped` and `partly` reasons
  quote the file: a value or a unit (each cut to 60 characters), a font family or a mode name can appear in them.
- Seeded in part, and listed in `partly` with what was left out: a style's other modes, a token's
  extended-collection overrides, a name two paths make once joined (one value is read for it), a token a second set or
  another collection's modifier also gives (the first is seeded), a
  one-mode token whose `$value` differs from its mode's value, a one-mode colour whose mode's opacity differs from its
  own (the mode's is seeded), a group's `$extends` when the group has its own token. `unmapped` holds only tokens in no table.
- The reply puts one entry at the op's own index: `{seeded: file, tables, unmapped?, partly?}`. Each table is
  `{collection, id, result, modesAdded?, created?, updated?, unchanged}` (or `{styles: true, …}`), where `created` and
  `updated` list `[name, id]` and `unchanged` counts the rest. A second identical seed reports nothing created or
  updated. A failed write's `applied` is folded the same way (only the tables that stay applied), unless the plugin
  put changes back. Then `applied` and `restored` are the plugin's own rows, indexed by the expanded ops (the tables
  the seed became); `failedAt` is still the index of the agent's op. The dry run gives one `seedTokens` step with its
  tables' steps (and their `plan`) under `tables`, and the `unmapped` and `partly` lists. Its `change` counts them
  apart, e.g. "1 style; 1 token is seeded in part; 2 tokens are not seeded", each with the list it is in.

**Components** are tree specs too. A `createTree` root with `type: "COMPONENT"` makes a local main component instead of
a frame (every frame field of a root applies); `type: "COMPONENT_SET"` makes a set of variants from a table: `variant`
(the spec every variant starts from), `columns` (its VARIANT properties) and `rows` (each the values of one variant,
then optionally an object of what that variant changes, with `edits` by layer name), expanded before the spec is checked
into one COMPONENT per row named `"Size=md, State=default"`, the first row the default variant. On a component root
`props` declares its properties — `{"Label": {type: "TEXT", default: "Button"}, "Show icon": {type: "BOOLEAN", default:
false}, "Icon": {type: "INSTANCE_SWAP", default: "Icon/Plus", preferredValues: [...]}}` — and a layer inside is wired to
one with the read's own `propRefs` (`characters` on a TEXT, `visible` on any layer, `mainComponent` on an INSTANCE);
an undeclared or mistyped reference is refused with its path, a declared property no layer uses is a warning. A
component's name is its key: a later spec uses it by name (an INSTANCE's `props` may now give a swap property a
component by name, key or id), and sending the same name again updates the one component of that name a write made in
place, through the keyed re-send (same ids, so its instances follow): variants pair with the old ones by a row's
`handle`, then exact name, then order, so a changed value or a column added, renamed or dropped renames them in place;
only a dropped row's variant is removed (the reply's `warnings` and the dry run say how many instances it leaves
without a main component). Figma cannot read a set whose variants name different properties, or two of which have the
same values. So a new name that would not go with a variant the spec did not make, or with a property renamed in Figma,
is refused before anything runs, and the variant is named. Give the set's properties in Figma and the spec's `columns`
the same names; for two variants with the same values, rename or delete the other one, or change the row. Then send
again. Property definitions are added, edited or deleted where the new spec differs from the last one, and layers whose
wiring changed are wired again. What the designer changed of them by hand stays: a default or
suggestions the new spec does not change, a new name, a property they added. `warnings`, the dry run and the review card
say what was kept. A wired text's `text` (or a wired layer's `hidden`) must match its property's default, and
`__proto__` names no property or column.
One made by hand, two of a name, or a component sent as a set (or back) is refused before anything runs. A spec cannot
use a component another op of the same batch makes (every name resolves before the batch runs): it is refused with
"create it in an earlier call". The reply is `{id, component, created: {…, variants?}, props: {name: "name#id"}}`;
the dry run asks the plugin whether it would create the component or update it in place (and how many instances
follow).

### "Allow edits" — the plugin changes nothing until the designer opts in
The plugin window has an **Allow edits** checkbox, **off by default**. While it is off the plugin only reads:
every `figma_write` batch is refused whole, before any op runs, and the tool returns this error (nothing in the
file changed):

> Edits are off in the Design Twin plugin — tick 'Allow edits' in the plugin window, then retry. Nothing in the file was changed.

That is not something an agent can fix. **Ask the user to tick "Allow edits" in the Design Twin plugin window,
then retry the same call.** The plugin's main thread holds the setting and checks it on every write; nothing on
the bridge side can turn it on.

- **Dry run still works while it is off.** `dryRun: true` previews the batch as before and adds `editsAllowed`
  (read from the plugin's `whoami`): `false` → a real write would be refused right now (the preview also carries
  `wouldRefuse` with the sentence above); `true` → it would be applied; `null` → unknown (no plugin connected,
  several connected with no `client`, or a plugin built before the opt-in). Check it before asking the user to
  review a preview, so the request to tick the box comes in the same breath.
- **The setting is per user, for every file.** It is saved in Figma's `clientStorage`, which is already scoped
  to one user and this plugin. It is not per file: the plugin cannot reliably name a file (`fileKey` is only for
  private plugins, and file names repeat), and a per-file flag stored in the document would itself be an edit.
  Untick it when you are done.

### The designer's review — a write may wait for the designer
Under **Allow edits** the plugin window has a second checkbox, **Review each change first**, **on by default** (on until
the designer clears it; saved per user like Allow edits, and only the window can set it). A `figma_write` batch that
resolves against the file then waits on a card in the window instead of running. Even with the box clear, a batch
**always** waits when it:

- edits a source — `setVariable`, `setStyle`, a create table that changes a variable or style the file has, or any
  change to a main component or a layer inside one (a `patch`, a variable mode, prototype interactions, a layer made,
  moved, deleted or swapped inside it): other layers follow it;
- is a bulk change by rule (`patchWhere`); on Apply its matches are counted again, and the batch is refused when they
  are not the ones the card showed;
- changes a locked layer, or one inside a locked layer: the card's first line names them;
- adds an annotation (`annotate`);
- deletes a layer this plugin session did not create (with everything inside it): only the designer's Undo in Figma
  brings it back, so the card says how many layers go and how many are theirs;
- takes the existing layers changed since the designer's last approval over **25** (patched, moved, deleted or changed by a keyed re-send — a delete counts every layer it takes — plus the
  layers and instances that follow a source edit; layers this plugin session created do not count; an approval starts
  the count again).

The card lists the batch in plain words with old → new values ("30 layers: radius 6 → 20", "Variable 'color/accent':
#3b82f6 → #16a34a — 40 layers follow"; a colour with its opacity, a value with the variable it is bound to), says how
many layers a keyed re-send removes, says why it waited, and has **Show me** per line, **Details** (the dry run's
sentences), **Apply**, and **Reject** with an optional reason. For a source edit, a `patchWhere` or a batch
that changes more than 25 existing layers it also offers **Preview on canvas** (not with a delete or a keyed re-send,
which cannot be put back, nor with an annotation, which everyone could then read), with a picture of the screens before and after: the batch is applied for real (everyone in the file sees it), then **Keep** leaves it applied and
**Put back** restores it (that leaves two undo entries). It restores only what still is as the preview left it: words, a
colour, a width, a section side or anything else the designer changed while the preview was up stays as they made it, which
ends the review, and the window and the agent's reply both name what was kept; a preview left up when the plugin window closes cannot be put
back. A dry run reports `wouldWait` and `waitReason` (and `waitingTicket` if another write is waiting).

**How the call waits — a ticket.** A call holds at most 45 s, counted from when the call arrives (reading its files and
resolving the batch come out of it; MCP clients time a tool call out at 60 s by default).
If the designer has not answered by then, it returns:

```json
{ "pending": true, "ticket": "rv-3-k2x9q", "why": "'Review each change first' is on", "waited": "45 s", "note": "…" }
```

- Call `figma_write {ticket: "rv-3-k2x9q"}` again — **not** the ops — until it answers with the write's normal
  result (or a refusal). Tell the user the change waits for them in the plugin window.
- `figma_write {ticket, cancel: true}` withdraws it: the card comes down, nothing is applied (a preview is put back),
  and the answer is `{cancelled: true, ticket}`. Only a withdrawal that took answers so: a ticket that had already
  ended is answered with that end (applied, rejected, or refused as expired or out of time).
- `dryRun` never acts on a ticket: `figma_write {ticket, dryRun: true}` (with or without `cancel`) is refused and the
  waiting write is left as it is.
- If no call asks within **2 min** of the last pending answer, the card is withdrawn ("the agent stopped waiting");
  no card stays up longer than **15 min**. A late poll is answered with that refusal, which says nothing changed.
- The plugin keeps the ticket and the outcome (the last 20, for 30 min), so asking again after an answer, or after the MCP server restarted,
  answers at once. An unknown ticket is an error (closing the plugin window or reloading Figma drops a waiting card
  and applies nothing).
- One card at a time: a new batch while one waits is refused at once, naming its ticket; a
  Figma toast tells the designer, and the waiting card stays as it is.
- `figma_status` reports `lastFigmaWrite`: how the last write ended, or the ticket waiting now; `unseen: true` when the
  designer answered after the agent stopped asking.

How a card ends:

- **Apply** (or **Keep** on a preview) runs the batch as usual (one Cmd-Z step), resolved again against the file as it is then.
  The file is compared with what the card was made from first: if a value the batch would overwrite (or a layer it would
  remove) changed while the card was up, nothing runs. The same card, same ticket, shows the values the file has now,
  names what changed and waits again; the agent just keeps asking. **Preview on canvas** compares the same way. When
  more than 1,000 changes reached the plugin while a card that removes layers waited, it cannot tell whether those layers
  were among them: it asks once more, and the card says that this is why and that the same answer goes through.
- **Reject** refuses it with nothing changed. The error carries the reason the designer typed (up to 500 characters):

  > The designer rejected this write in the Design Twin plugin window. Nothing in the file was changed. Their reason: "…"

  Act on the reason; don't resend the same batch.
- **Withdrawn, expired or out of time**: refused, nothing changed; the error says which (withdrawn by the agent, no
  call asked within 2 min, or up 15 min).
- **"Allow edits" is unticked while the card is up**: refused at once as edits-off. "Allow edits" off is still checked
  first, before any card.

- **No write is silent.** Each applied batch (and each refused one) shows a Figma toast and a line in the plugin
  window, e.g. "Design Twin applied 3 edits to this file."; a new card takes a stale red toast down.
- `dtwin whoami` prints the state (`edits: off — …` / `edits: ALLOWED — …`) and `editsAllowed` is in its JSON.

### The screen outline — the default inline answer for one screen
`figma_export_url` and `figma_export_selection` answer inline with an **outline**: one line per node (type, name, id,
size, layout, component, text, font, paints, tokens, styles), with values that repeat hoisted into `$X` tables once.
The first line names the level. Over the inline limit it falls back, in order:

| Level | What is on it |
|---|---|
| `full` | every node with its layout, text, fonts, paints, tokens and styles |
| `layout` | every node's identity, size, layout and component, and the first characters of its text |
| `sections` | the screen's top-level sections with their ids, to read one at a time |

The JSON stays the source of truth. A field a level leaves out is counted in a `Not shown` line, and the manifest's
truncation counts and warnings are in the header at every level. `format: "json"` returns the raw node JSON inline
when it fits. A screen too big for that is still written to disk on its own, and its outline then comes as a second
text block beside the JSON index. With `writeToDisk: false` nothing is written and you get the outline alone. `dtwin
outline <screen.json> [--budget N]` prints the same view for a file already on disk, from a `--node` pull or a `--page` / `--all-pages` one.

### `writeToDisk` — the export path that doesn't go through the context window
Every export tool takes `writeToDisk: true` (plus an optional `outDir`). It writes the export through
the same `write-out.ts` the CLI uses — same layout, by construction — and returns a **compact index**
(counts + file paths) instead of the node payloads. The agent then Reads/Greps those files at whatever
granularity it needs. Written JSON is compact with one node per line, so a line offset pages a screen and a
grep hit is one node's line.

Use it for anything past a quick look. Two things make it not optional:
- **Asset bytes are never returned inline** (they'd dump megabytes of base64 into context), so
  `writeToDisk` is the *only* way to get `assets/` out of the MCP path.
- **Inline MCP results are capped** (25k tokens by default, `MAX_MCP_OUTPUT_TOKENS`, and never above
  48,000 characters — under Claude Code's own 50,000-character persist threshold). The server
  measures the result before returning it: one that would not fit is **written to disk on its own**
  and the index's `note` says so (a real design-system export is several times the limit). Passing
  `writeToDisk: false` opts out of that — an oversized result is then an error naming the size,
  never a payload cut off mid-JSON (a screen's outline still comes back, unless you asked for `format: "json"`).

Every export result returned as JSON (written or inline) carries `durationMs {total, request, write}`; a screen's
outline carries the total in its first line (`durationMs=…`). `sourceFile` (the Figma file it came from) is on an
inline JSON result (`file="…"` in an outline's first line) and in the screen files written to disk. When an implicit spill replaces a file whose content differs (the stamps
`exportedAt`/`generatedAt` aside), the previous one is kept one level as `<file>.prev` and the note names it. A screen
spill (`figma_export_url`/`figma_export_selection`) keeps ONLY `<screen>.json.prev` (`wrote.prev`) — its `.vars.json`,
`.assets.json`, `pages/index.json` and the merged `variables.json` are replaced with no copy, so a restored `.prev` is
paired with the NEW siblings. A page/full/design-system spill keeps one per changed JSON file under `pages/` and
`design-system/` plus `design-system.json`, listed in `wrote.prevKept`, with the count. `figma_status` reports
`snapshot` — the export on disk, the verdict `dtwin doctor`'s export line words: `exportedAt`/`ageMs`/`sourceFile`/`file`
of its NEWEST stamp (whichever source was pulled last — not the design system's by default), `warning` when no source
carries a usable stamp, `stale` (older than `staleAfterMs`, 24h), `sources[]` (`{kind: "screens"|"design-system"|
"page-walk"|"screen-doc", sourceFile, count?, exportedAt, ageMs, problem?, file?}` — the screens of each Figma file, `sourceFile:
null` for rows an older bridge did not stamp) and `problems[]` (files there but unusable); `{file, error, problems}` when
the only export file there is unusable; null when nothing is exported — plus
`lastScreenExport` (the newest screen on disk: name, id, file, exportedAt, ageMs) and `lastWrite` (this server process's
last export: tool, time, whether implicit, file, `prev`, `prevKept` count). `figma_whoami`'s `connection` is the addressed
client's. `page`, `screens` and `catalogs` arguments accept an array, a JSON-encoded array string or a bare string.
`design_drift_lint` runs the CLI's own lint run: `screens: string[]` (the CLI's `--screen`) adds `screenCoverage`
with its warnings, `catalogs: string[]` (the CLI's `--catalog`) adds catalogs the map may point into, both under the
working directory. A file the CLI would refuse (exit 2: a missing or non-catalog file, a broken `catalogs` entry, a
non-screen) is a tool error with the CLI's message; an unreadable discovered catalog is a `catalog-unreadable` warning. An interrupted tool call (Claude Code's cancel,
or the session ending) cancels the in-flight read in the plugin; a `figma_write` that has started is never cancelled, since a
write cannot be un-applied, but one still queued behind another run is dropped (a write waiting for the designer is withdrawn only by `figma_write {ticket, cancel: true}`, or
by nobody asking about its ticket for 2 min).

**An answer that is too long is shortened, never cut off.** Claude Code shows at most about 48,000 characters of an answer
(less with a lower `MAX_MCP_OUTPUT_TOKENS`). An export that is longer is written to disk (above). Every other answer, an
error included, comes back as the same JSON with its lists cut to their first entries and `shortened` in front:

```json
{ "shortened": { "note": "SHORTENED: this answer is 612,004 characters, …", "characters": 612004,
    "leftOut": { "pages[].frames": "shown 300 of 5,400" },
    "file": "/path/to/project/design/export/replies/figma_list_pages__1a2b3c4d5e6f.json" },
  "file": "App", "pages": [ … ] }
```

`leftOut` counts what each list is missing, and `file` holds the whole answer, one value to a line, so it can be read with an
offset and a limit, or searched. Inner lists are cut first (every page keeps its row), and warnings and errors last. An
answer that is a bare list comes back as `items`. An error that is plain text keeps its beginning and its last line, and
names a `.txt` file. The newest 20 of these files are kept in `design/export/replies/`, which git ignores; when that folder cannot be written, or is a link,
they go to a private folder in the system's temp directory. `design_get_component` names the component's own file under
`design-system/components/` instead (`detail.shortened.file`), since that already has the node trees whole.
`figma_get_changes` answers with its summary instead of its records (see `--changes` above).
The CLI is not limited: what it prints on stdout is always whole, so it can be piped. On stderr it names the first 50
hygiene lines or warnings (of a listing, a screenshot or a pull), and says where all of them are.

`outDir` resolves against **the directory the MCP server was started in** — i.e. the project you're
building, not this repo. Default `FIGMA_EXPORT_DIR` or `design/export/`, the same var `figma_status` reads. The `design_*` tools'
`exportDir` defaults the same way (`FIGMA_EXPORT_DIR`, else the project's export — `design/export/`, or `design/` on
the older flat layout), and `design_drift_lint`'s `map` to `design/codeconnect.local.json` (or a root
`codeconnect.local.json` an older project still has).
With `writeToDisk: true` or an explicit `outDir` it is checked before the export (inside the project
lexically or by real path), so a refused path never costs a read; a server started at the filesystem root accepts none.

> **One bridge, shared.** Port 8787 has one owner at a time. The MCP server, `dtwin serve` and a plain `dtwin` command all
> publish the bridge they own on a local socket, and everything that starts later — a `dtwin` command,
> a second Claude Code session's MCP server — routes through it instead of binding the port again.
> When the owner exits, the next one that needs the bridge opens it (the plugin reconnects on its own, within about
> 3 seconds, which a fresh bridge waits for before it says that nothing is connected). A read that was running when the
> owner went is sent again. A change to a file is not, because it may have been applied: its error says to look first.
> Two processes that start together share it too: the one that finds the port taken looks for the other's
> socket for up to 3 seconds before it reports the port as in use.
> A plain `dtwin pull` shares its bridge while it runs. If another session is changing a file through it when the pull
> is done, the command waits for that change before it exits.
> **What the log says.** `dtwin serve` and the MCP server write a line when something is new: a window that connected or
> left, a file's name when it is first known or changes, a refused connection, a port that is held. A line that would say
> the same again is left out, so opening another page writes nothing, and a window that keeps dialling with a wrong token,
> or an out-of-date plugin's update note, is one line until it changes or was away.
> **Two bridges.** Sessions with different `FIGMA_BRIDGE_PORT` values can each hold a bridge. Every command still sees the
> files of all of them, goes to the one that has the file, and refuses to guess when several files are open. A `dtwin`
> command or MCP session joins a bridge on another port when that one has files connected, instead of opening a second one.
> This is only for bridges with the **same token**: the two prove it to each other with a random challenge, and neither the
> token nor its fingerprint is sent, stored or logged. The files of a bridge with another token are not used and not
> named. A bridge of another dtwin version is not worked through, so its files are not used either: stop it with the
> command the listing gives and restart that session with the updated dtwin (see [Upgrading](#upgrading)). Both are said
> in the listings, and by `dtwin doctor` and `dtwin status`. **On Windows** the first is different, because the shared
> socket is a named pipe that is named from the token and proves it on every connection (see the `--serve` section). A
> bridge with another token cannot be found there, so nothing names it; its files are not used, as elsewhere. Sharing
> otherwise works the same. `writeToDisk` is still the simplest way to get files from inside an MCP
> session.

**Look before you pull.** `figma_list_pages` (and `figma_list_children` to drill into one frame) return
a cheap structural index — ids, names, types, sizes; no recursion, no assets, no node properties. Every
other read here deep-serializes, so without them the only way to learn what a file holds was to export
all of it: measured 12+ minutes and tens of MB straight into the context window on a real design
system. Use the index to pick a target, then `figma_export_full({ page: ["<id>"] })` — or
`skipAssets: true`, which is close to free here since asset bytes are stripped from MCP results anyway.

`figma_list_libraries` (optional `client`, like every Figma tool) is a side step, not part of that order: it answers **which design
libraries** the file draws on — which library owns a token, or what to name in an `--as-library` pull. Its result is deliberately
compact — libraries, their variable collections, and usage-derived component counts — because a
discovery call that costs context defeats its own purpose. The same three limits apply as for the CLI
flag above (usage-derived counts, UI-only library enablement, empty-is-normal), and the tool reports
them in-result rather than leaving an empty list ambiguous. It is a discovery read (no export) but the
slowest one — a few seconds up to ~15 s (about 2 s on a file with no libraries enabled): it walks every
instance and makes one Figma call per enabled library collection. Recommended order for one
screen: `figma_status` → `figma_list_pages {depth:1}` → `figma_list_children` → `figma_export_url
{url:"<node id>", writeToDisk:true}`; `figma_export_full({ page: [...] })` only for a whole page, and
`figma_list_libraries` when you need to know which library owns a token.

**Only want the design system?** `figma_export_design_system` skips the page/frame walk (and the
assets that walk would produce) and returns just variables/styles/components/hygiene — the MCP twin of
the CLI's `--design-system` flag. Same `writeToDisk`/`outDir` contract as the other export tools; same
one honest gap, too: on a file that CONSUMES a library this returns that file's own tokens plus only the
library variables something in it references — never the library's catalog (that is `--as-library`, CLI
only, run with the library open).

### "Paste a link and ask about it" (`figma_export_url`)
CLI twin: `dtwin pull --node <id>` (see above) — same underlying `exportNode` op, so a pull from
either surface lands in the identical shape.

Keep Claude Code and the MCP running for the whole session; the plugin stays connected to your
open file. Then just paste a Figma link and ask — Claude pulls the node the link points to and
answers from live data, as many times as you like (free, no per-request cap):
```
you: here's the header — https://figma.com/design/KEY/App?node-id=123-456 — what spacing does it use?
→ Claude calls figma_export_url(url); the plugin exports node 123:456 live.
```
It reads the **live open file** — it can't fetch a link cold. The file the link points to must be
open in the Figma desktop app with the plugin running. With only another file connected, the call is refused and
names both files, since the same id there can be another layer (a branch link, or one with no file name in it, can be
told apart only when the plugin reports a `fileKey`, and is else read from the connected file). A link copied before the file was renamed is refused
too: pass the bare id, or name the file with `client`. A URL carries `node-id` in dash form
(`123-456`); the plugin normalises it to Plugin-API colon form (`123:456`). A read by id leaves your
selection, viewport and current page alone (so an agent reading between two of its writes adds no undo step);
to see the node, open the link or select it yourself.

Pre-approve tools in `.claude/settings.json`:
```
{ "permissions": { "allow": ["mcp__designtwin__*"] } }
```

## Notes / limits
- The Figma file must be **open** with the plugin running for either path (never headless).
- One process owns port 8787 at a time, and shares it with everything started later. "Port 8787 is already in use" means
  that something else holds it: another program (refused at once, with the ports to use instead), or a dtwin that does
  not share, which is a plain `dtwin` command from an older version. A `dtwin` command then exits 1; an MCP server stays
  up and only that tool call errors, so retry it once the port is free.
- Windows: the daemon is a named pipe named from the bridge token, and every connection proves the token
  first (`daemon-auth.ts`). A daemon started under an EARLIER token cannot be found or stopped by name —
  `--rotate-token` stops it before rotating, so that only happens to one started with a different
  `FIGMA_BRIDGE_TOKEN`.
- Each response travels as one WebSocket frame, and a frame may be at most `FIGMA_BRIDGE_MAX_PAYLOAD_MB` (default 128; clamped just under
  4096). A value that is not a number above 0 falls back to 128 with a warning — there is no "unlimited".
  An export over it fails with a message quoting the cap in force.
- Image assets travel as base64 (not JSON int-arrays) — ~3.5–4x smaller on the wire.
- Profiling: `DTWIN_TIMINGS=1` prints one `[dtwin] timings {…}` JSON line on stderr at the end of a
  `dtwin` command; `DTWIN_TIMINGS=<file>` appends it to that file instead (JSON Lines). It holds the
  connect / export / write split, when each plugin phase (`queued`, `page`, `designSystem`, `assets`, …)
  was first and last heard, the queue wait, the reply's asset count and decoded bytes, and peak RSS —
  counts and times only, never a file, page or layer name, a key or document content. Off by default.
- Hidden-graphic reuse (`assetFrom`) compares the node's own rotation/flip and box only, not an
  ancestor's, and not which slot of its parent the icon sits in (two icons of one component in one
  parent variant count as one, even if that variant colours them differently); across screens it depends on pull order (a screen pulled before its twin's screen keeps
  `assetSkipped:"hidden"`, and re-pulling it later changes its JSON with nothing changed in Figma), and
  each `.assets.json` row offers one `reuseKey`. With an old plugin still loaded, the geometry warning
  may name hidden nodes — re-run the plugin.
- A cross-screen twin comes from any screen JSON on disk, however old: a screen pulled before its icon
  component was redrawn hands its old file to a hidden node of a screen pulled today (the IR carries no
  component version to check). Re-pull every screen in a sync.
- `list children` (and `list`, for a page's colliding top-level frames) titles a colliding row from its
  "Page Title" slot; when that search runs past its node
  cap (a very large frame), the row's `title` falls back to the first text — which can differ from the
  title the pages index gives the same screen after a pull. `distinctTexts` reads the same way, with a
  budget of 20000 node reads for the whole listing — all pages together for `list` (a group with a row it
  cuts off gets none — see the warning). The title searches have their own budget of 20000 for the whole
  listing in both commands: past it, the remaining colliding rows get no `title`, and one warning names them.

## For contributors

Notes for working on the bridge itself, in a clone of the repo.

- **Languages:** the whole bridge is **TypeScript** (ESM) under `src/` — `figma-pull.ts` (read CLI),
  `server-core.ts` (WS core), `figma-mcp.ts` (MCP server), and the modules they share. From a checkout,
  Bun runs it directly with **zero build** (`bun bridge/src/figma-pull.ts …`, `bun bridge/src/figma-mcp.ts`), and the
  package ships the same TypeScript: its `dtwin` bin — what `bun add -g` or `bun link` puts on your PATH — is `src/figma-pull.ts`,
  whose shebang is `#!/usr/bin/env -S bun --no-install --no-env-file` (so a `.env` or a missing package in the
  project you run it from can neither change its environment nor make Bun fetch a module from the registry;
  `env -S` needs GNU coreutils ≥ 8.30 or a BSD/macOS `env` — on BusyBox, call `bun --no-install --no-env-file` on
  the file yourself, see Install above).
  The WebSocket server is Bun's own (`Bun.serve`), so the only runtime dependencies are the MCP SDK and zod.
  `bun run typecheck` is `tsc --noEmit` (the only check: there is no emit step).
- This repo has no `.mcp.json` on purpose, so the MCP server never starts while you are working *on* the bridge.
- Responses are not chunked. If very large pages outgrow the frame cap, chunking is the fix (see
  [ARCHITECTURE.md, "Verified mechanism details"](https://github.com/its-magdy/design-twin/blob/main/ARCHITECTURE.md#verified-mechanism-details-build-to-these)).
- Write ops are a deliberately small, explicit set — a new op is a name in `WRITE_OP_NAMES` and a row in `WRITE_OPS`
  (`src/commands.ts`), its fields in `figma_write`'s op schema (`src/figma-mcp.ts`), and a case in `applyWrite()` in
  `../figma-plugin/src/writes.ts` (rebuild `code.js`).

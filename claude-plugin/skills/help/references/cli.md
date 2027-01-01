# What the `dtwin` CLI lets Claude do

Loaded from the `help` skill. Running an actual export is the `extract` skill's job; this is the overview,
command by command. `dtwin help` prints every flag, and each command answers `--help` with its own page
(`dtwin screenshot --help`, `dtwin list --help`, `dtwin pull --help`, `dtwin whoami --help`, `dtwin mcp --help`).

- **Anything not working → `dtwin doctor` first.** It checks the token, the port, the daemon, whether the plugin
  can connect (and whether it has the *right* token) and the project, changes nothing, and prints the next step for
  each problem.
- Discover structure cheaply before pulling anything heavy: `dtwin whoami` (which file am I on),
  `dtwin list clients`, `dtwin list pages` / `dtwin list` (pages + their top-level LAYERS with ids — SECTIONs and
  groups too, so on a sectioned file the real screens are one `list children` deeper), `dtwin list children <id>`
  (peek one frame). `dtwin list libraries` answers which library owns a token but is the slowest read there is — a
  few seconds up to ~15 s (about 2 s on a file with no libraries enabled): one Figma call per enabled library
  variable collection, after a walk of every instance in the file. It prints progress while it works.
- Pull a real export: `dtwin pull` (current page, into `design/export`), `--all-pages`, `--selection`,
  `--page <id>`, `--node <id|figma-url>`, `--design-system` (tokens/styles/components only, no page walk),
  `--as-library "<name>"` (a whole library file's catalog — run with the *library* open). On a file that CONSUMES a
  library, `--design-system` returns that file's OWN tokens, styles and components plus only the library variables
  something in the file references — never the library's catalog; for that, open the LIBRARY file and pull
  `--as-library` (CLI only). Add `--variant-visuals` for component variant looks.
- Visually check ONE component after generating code for it: `dtwin screenshot <id>` — an on-demand PNG, cheaper
  than re-exporting and tighter than the one whole-frame reference PNG every export carries.
- Keep the connection warm across several pulls with `dtwin serve` (`dtwin stop` / `dtwin status`): a direct pull
  ends with `done in Xs — waited Ys for the plugin to connect · export Zs · write Ws`, and a long "waited" is the
  plugin re-dialling a fresh bridge, not a slow export — `dtwin serve` keeps the plugin connected so later commands
  skip it.

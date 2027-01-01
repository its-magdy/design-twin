# Resolving a screen by the name a user types

Loaded from the `extract` skill. The visible title is very often NOT the Figma layer name — a layer named `people `
(trailing space) can be the frame whose on-screen `<h1>` reads "Members". Every skill resolves with the one shared
script (`<scripts>` is the plugin's scripts folder — the skill that sent you here gives its real path):

```bash
bun --no-install --no-env-file "<scripts>/resolve-screen.js" <exportDir> "<name-or-id>" design/plan
```

The query may also be a `<Layer>__<id>` basename or a path to the screen's `.json` (or `.vars.json`); a folder that
is not an export root (no `pages/index.json`) prints `not an export root` and the root to pass instead. How it
decides:

- A node id (e.g. `7314:87192`) is tried alone and, if it matches, wins outright — an id is unique.
- Otherwise THREE exact checks — layer name, indexed `title`, a plan's `screenName`/`route` (each trimmed,
  case-insensitive) — form ONE pool: any row matching any of them joins it. Exactly one row resolves — with a
  `stem` line, the `<Layer>__<id>` a NEW plan and the verify set take (the name a verify set of that node already
  has, so a frame renamed in Figma keeps it; an existing plan keeps its own name); more than one
  stops and prints every candidate (name, id, size, node count, `dtwin screenshot <id>`, and which field each
  matched on). The pool is what keeps a layer-name hit from hiding a second row titled the same — the empty-state
  sibling of "Members", layered `members`, is exactly this case.
- A `warn` line on stderr means the newest export of the screen it printed is missing or cannot be read, so the row
  may be an older design. The exit code is still 0: run the `dtwin pull --node <id>` it names, then resolve again.
- With an empty pool (and no node id the query carries, as a `<Layer>__<id>` name or a `?node-id=` URL does), the
  same three fields are compared ignoring spaces, `-`, `_` and case ("OrderList" for "Order List"), then a looser
  case-insensitive substring search over `name`/`title`/`texts[]` runs. Their hits are only a candidate list (exit
  1, the whitespace-insensitive ones first), even a single one: two names that differ only by spacing may be two
  screens, so print the candidate(s) and ask the user to confirm by node id before building, auditing or verifying
  it.
- When not one index row carries a `title`, it says so: the export predates title indexing, and a re-pull of the
  screen (`dtwin pull --node <id>`) fixes it. A screen never pulled cannot be named by its title yet —
  `dtwin list`/`dtwin screenshot` show only Figma layer names — so the FIRST pull of a screen is by node id (from
  `dtwin list` or a screenshot), and title lookup works from the second command on.

# What landed — the long form

Loaded from the `extract` skill. The skill has the short check (the `manifest` keys that mean a failed or degraded
pull, what a `--node` pull writes, the reference PNG); this file is the rest.

## Contents
- The other `manifest` keys
- Warnings about layers and properties Figma could not read
- What each pull writes
- `pages/index.json` rows
- `variables.json` accumulates
- The `warn` lines of a pull
- Assets

## The other `manifest` keys

None of these is a failure.

| key | what a non-zero value means |
|---|---|
| `assetsHidden` | hidden graphics not exported (`assetSkipped:"hidden"`). Normal; the pull prints an info line, and the bridge reuses a visible twin's file where one matches. |
| `hiddenNodes` | nodes hidden themselves or under a hidden ancestor, kept in the tree (only the first carry `hidden:true`). Informational. |
| `assetsGeometryFaded` | vectors at 0% opacity (their own, or a layer's above them). Figma gives no SVG for a layer that does not show, so their outlines are kept as `geometry`. Normal: the pull prints an info line that names them. They are not in the reference picture, so do not look for them there. An export from an older plugin counts them in `assetsGeometry` instead. |
| `assetsSkippedInvisible` | vectors and icon frames with nothing to render (no visible paint, no width or height, or at 0% opacity). Normal. |

## Warnings about layers and properties Figma could not read

A warning that component properties could not be read (`propsUnreadable` on the instance) means its component set
has errors in Figma, usually two variants with the same property values. The instance is exported without `props`;
the designer fixes the set, then pull again. A `--node` pull of a layer Figma cannot read at all fails and names it,
and leaves the files on disk as they were.

## What each pull writes

Check for what your command actually produces:

- Every pull that writes to disk also leaves **`design/export/SCHEMA.md`** (the scripting quick keys: `text` not
  `characters`, `box.w` not `width`, `hidden` on ancestors, `scroll`, `fixedChildren`…), written beside the data and
  the same text as the top of `ir-fields.md`. It is rewritten only when its text changes, and a `SCHEMA.md` you
  wrote yourself is never touched.
- `--node <id>` / a selection → `design/export/pages/<Page>/<Screen>__<node-id>.json` (keys: `exportedAt`,
  `screen`, `page`, `pageId`, `nodeId`, `nodes[]`, `manifest`, `sourceFile`, and `pageSettings` when the page's
  background is not a default), plus three siblings: `…__<id>.vars.json` (the tokens THIS screen binds),
  `…__<id>.assets.json` (which assets it uses, with content hashes), and a row in `design/export/pages/index.json`.
  Also `design/export/variables.json` and `design/export/assets/`. **No `design/export/design-system/`** — that
  directory needs its own pull, and its absence here is normal, not a failed export.
- `--page <id>` / `--all-pages` → the same `pages/` tree, one file per top-level layer, plus `design-system.json` and
  `design-system/`. Screens pulled before keep their rows in the indexes.
- `--design-system` → `design/export/design-system.json` (a slim pointer manifest — every entry under `files`
  resolves to something on disk) + `design/export/design-system/`: `tokens.json`, `components.local.json`,
  `components.library.json` (components this file *consumes* from elsewhere),
  `styles.{paint,text,effect,grid,animation}.json`, `hygiene.json`. No page walk, no assets.

The `reference` field holds a path relative to the export dir (`assets/<id>_ref.png`). Where it sits depends on the
export: a single-screen pull puts it on each node (`nodes[0].reference`), a page-walk layer file puts it at the root
beside `tree`.

**One export directory holds one Figma file's design system**, so give a second file its own output directory.

## `pages/index.json` rows

The filename carries the node id because frame names do not identify a frame: two `Popup`s on one page are two
different screens, and a name ending in a space sanitises to a trailing `_`. Read the **root**
`design/export/pages/index.json` rather than reconstructing filenames or opening a page directory's own
`index.json` one hop down. It carries a row per screen with the Figma layer `name`, the visible `title` (the text on
the frame's own title slot, NOT a sidebar/nav label that repeats on every sibling screen), a `texts[]` fingerprint,
`page`, `pageId`, `id` and the screen `file`. A `--node`/selection row also carries `w`/`h` and, when written,
`reference` and the paths to its `.vars.json` / `.assets.json` siblings; a page-walk row (`--page`, `--all-pages`, a bare `dtwin pull`) carries `bytes` (and `nodes`) but no `w`/`h`; its `reference` sits in the layer file, and it has no
`.vars.json`/`.assets.json`.

## `variables.json` accumulates

`design/export/variables.json` is not per-pull state. Each single-screen pull merges its slice in, keyed on each
variable's Figma key, so pulling screen B keeps screen A's tokens. The raw per-pull slice is also kept verbatim as
the screen's `.vars.json` (every variable defined in the file plus the library variables that screen or those
variables reference, directly or through an alias — more than the ones its nodes actually bind).

- Names are not unique across the union: two different variables (two keys) can both be called `Space 4` with
  different values. Such a pair, and a variable two pulls resolve differently, is recorded under `_conflicts` and as
  a `CONFLICT` line in `hygiene` — read those before generating a theme.
- Brands (a variable's `extensions`) merge one by one: a brand this pull did not read keeps the values last read,
  so pull a screen that uses it to refresh them.
- Of a library, `variables.json` holds only variables bound by pulled nodes, those this file's own variables point
  at, and what either aliases — look up library colours with `--lookup` on the library catalog
  (`theme-tokens.md`, beside this file).

## The `warn` lines of a pull

Read them (MCP: `wrote.warnings`). They carry the plugin's own warnings and what the write replaced:

- `STALE:` screens that left the page in Figma. Their files are kept, so delete them if they are not needed.
- `MISSING:` screens whose newest export is in the index but not on disk while an older file of the same screen is.
  Pull them again before anything reads the older file.
- `UNDATED:` a screen whose row had no date and left the index, so the file on disk may be the older one.
- A design system that belonged to another Figma file.
- An index that was unusable and is kept as `<file>.broken`.

## Assets

**Named after their Figma layer and deduped by content.** `icons/linear/arrow-down` lands as `arrow-down.svg`, not
as a node-id path, and the same artwork reached through several instance paths becomes one file with every node id
recorded on it. Two different icons sharing a leaf name are told apart by a short content hash, never by
overwriting. Image *fills* are the one exception: they carry a `hash` rather than a path, and the byte lands at
`assets/img_<hash>.<ext>` — `…__<id>.assets.json` indexes all of it, so read that instead of deriving the
convention.

**A pull warns about assets too heavy to inline.** A flattened illustration exports as one SVG with thousands of
paths — it can reach megabytes, all of which land in the JS bundle when it is inlined. Import those by URL, or ask
the designer to re-export as a PNG; leave the artwork as exported rather than redrawing or simplifying it.

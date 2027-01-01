# What a pull actually writes

Loaded from the `help` skill. Which files land depends on which pull ran, and expecting the full set after a
single-screen pull is the most common way to conclude an export "failed" when it did exactly what was asked:

| Pull | Writes (all under `design/export/`) |
|---|---|
| `dtwin pull --node <id>` (or a selection) | `pages/<Page>/<Screen>__<node-id>.json` (`exportedAt`, `screen`, `page`, `nodeId`, `nodes[]`, `manifest`, `sourceFile` — the connected Figma file this pull actually talked to, absent on a screen pulled by an older dtwin — the reference PNG path is `nodes[0].reference`), plus `…__<id>.vars.json` (that screen's tokens) and `…__<id>.assets.json` (its assets, with content hashes) beside it, a row in `pages/index.json` (also carrying `sourceFile`), the merged `variables.json`, and `assets/` |
| `dtwin pull` (current page) / `--page <id>` / `--all-pages` | the same `pages/` tree, one file per top-level layer (each with a ROOT `reference`), `assets/`, and `design-system.json` + `design-system/` |
| `dtwin pull --design-system` | `design-system.json` (slim pointer manifest) + `design-system/` (`tokens.json`, `components.local.json`, `components.library.json`, `styles.*.json`, `hygiene.json`). No page walk, no assets |
| every pull that writes to disk | `SCHEMA.md` — the scripting quick keys (the same text as the top of the build-screen skill's `ir-fields.md`); read it before scripting against the JSON. Rewritten only when its text changes; a `SCHEMA.md` you wrote yourself is left alone |
| `dtwin screenshot <id>` | `assets/<id>_ref.png` — the same place a later `--node` pull of that frame writes its own reference, so there is never a second copy. With `--scale N`: `assets/<id>_shot@<N>x.png`, which never takes the reference's name |

Single screens and whole pages land in **one** tree, so nothing downstream has to know which pull produced a file.
The node id is in the filename because a frame NAME does not identify a frame: two `Popup`s on one page are two
screens. Read `pages/index.json`; don't reconstruct filenames.

A single-screen pull writes **no `design-system/`**, and that is normal. `variables.json` **accumulates** — a second
screen's tokens merge in rather than replacing the first's. `dtwin doctor` counts any of these as an export, and
reports when one export mixes more than one Figma file. `design-system/` holds one file's catalog: pulling a second
file's into the same directory replaces it, with a warning, so give each Figma file its own output directory.

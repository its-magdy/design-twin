# Pulling a design system or a library

Loaded from the `extract` skill, for a pull that is not a screen or a page.

## The pulls

- `dtwin pull --design-system` gets tokens/styles/components with **no** page walk and no assets (~15–40 s on a
  real file; progress shows only for clients that send a progress token).
- `dtwin pull --as-library "<name>"` gets a library file's complete catalog (run it with the *library* open, not
  the file consuming it).
- **On a file that CONSUMES a library, `--design-system` returns that file's OWN tokens, styles and components plus
  only the library variables something in the file references** (a page pull adds the ones its nodes bind) — never
  the library's catalog. For that, open the LIBRARY file and `dtwin pull --as-library "<name>"` (CLI only); theme
  from `libraries/<slug>-<fileKey8>/tokens.json`. The tell: `remote: true` on the variables, and `hygiene.json`'s
  count line.
- Pulling a design system to BUILD from (component states, variant looks)? Add `--variant-visuals` (MCP:
  `variantVisuals: true`) — without it `get-component.js` / `design_get_component` return the prop list only. A
  library's components need it on the `--as-library` pull (in the library file).
- `--design-system` counts and `dtwin list libraries` counts legitimately differ: the export includes variables
  this file merely *references* from a published library, flagged `remote: true`, and a line in `hygiene.json` says
  how many. Both numbers are right; they answer different questions.

## `dtwin list libraries`

Which design libraries this file draws on. It is the slowest read there is — a few seconds up to ~15 s against half
a second for `list` (about 2 s on a file with no libraries enabled): it walks every instance in the file and makes
one Figma call per enabled library variable collection. It prints progress while it works. Run it when you need to
know which library owns a token, not as a warm-up.

## What a design-system pull writes

- `--design-system` → `design/export/design-system.json` (a slim pointer manifest — every entry under `files`
  resolves to something on disk) + `design/export/design-system/`: `tokens.json`, `components.local.json`,
  `components.library.json` (components this file *consumes* from elsewhere),
  `styles.{paint,text,effect,grid,animation}.json`, `hygiene.json`. No page walk, no assets.

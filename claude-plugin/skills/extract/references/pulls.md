# Pulls that are not one plain screen

Loaded from the `extract` skill. The plain sequence (`dtwin list` → `list children` → `screenshot` →
`pull --node`) is in the skill; this file is everything around it.

## Contents
- More than one Figma file open: `--client`
- Several frames with the same name
- Re-pulling after the designer edits: `dtwin changes`
- A design system, a library, variant looks
- `dtwin list libraries`

## More than one Figma file open: `--client`

The bridge routes per connected plugin, so with two files connected every command that reaches the plugin refuses
rather than guessing: "2 Figma files are connected to the bridge — say which one to use". That is not a failure —
add `--client <connId|part of the file name>` and re-run:

```
dtwin list clients                              # the address book: connId, file name, fileKey
dtwin list --client Marketing                   # …then scope every command to one file
dtwin pull --node <id> --client Marketing
```

A partial file name works and is what to reach for. The docs also offer `fileKey`, but on a
self-imported plugin (the free-plan setup this tool targets) `figma.fileKey` is gated and reported as
`null` — so that form addresses nothing here. `dtwin doctor` names each connected file and says when
disambiguation will be needed. MCP twin: a `client: "<id|name>"` argument on every plugin-reaching tool.

## Several frames with the same name

Real files have them — one page held two frames with the same name and the same size.

- `list children` gives every row a `childCount`, and rows that share name + size a `title` (the first visible
  text) plus one warning per group — often enough.
- When the titles collide too (a shared section heading), those rows also get `distinctTexts` (up to 3 texts that
  row shows and its twins do not) — read them before pulling. The listing has one node-read budget for titles and
  one for `distinctTexts`; when one runs out the remaining rows get no `title` (or no `distinctTexts`) and one
  warning names them — screenshot those.
- `dtwin list` (MCP `figma_list_pages`) does the same for a page's top-level frames that share name + size, with
  read budgets for the whole listing (all pages together) — so twin screens at the top of a page are told apart
  before any `list children`. When its title budget runs out, one warning names the frames left untitled
  (`list children <page id>` may title more, under its own budget; screenshot those still untitled).
- When `distinctTexts` is empty or missing, don't take the first id: `dtwin screenshot <id>` renders ONE node to
  `design/export/assets/<id>_ref.png` cheaply (no `serialize()`, no asset walk, well under a second warm). Shoot
  each candidate, look, then pull the right one. Ask the user if the renders don't settle it.
- At the default scale that PNG lands in exactly the place a later `--node` pull of the same frame writes its own
  reference, so shooting first costs nothing and leaves no duplicate. A cheap `--scale 0.25` thumbnail is written
  as `<id>_shot@0.25x.png` instead, so it never stands in for the full-size reference.

## Re-pulling after the designer edits: `dtwin changes`

Ask what changed first. `dtwin changes` (MCP: `figma_get_changes`) prints what changed since the plugin started —
created / deleted / changed nodes (with the properties) and styles — and a `cursor`. Keep the cursor, pass it as
`--since` (MCP: `since`) next time, and re-pull only the nodes or pages it names.

Re-pull as usual, not just what it names:

- when the reply has `dropped: true` (records missed, or the plugin restarted since that cursor) or `omitted` (MCP
  cut it to fit: some entries are not in it);
- for a page that is marked `partial` or missing from `watching.pages`. Only pages that have been the current page
  since the plugin started are watched, and a page a review card that removes a layer there has waited on;
  `partial` means since after your cursor.

Library styles are never in it: re-pull after the designer accepts library updates.

## A design system, a library, variant looks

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

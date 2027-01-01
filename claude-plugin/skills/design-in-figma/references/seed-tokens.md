# Tables from the project's token file

`seedTokens {file, collection?}` makes the tables from a token file in the project; the MCP server reads it, so no value
passes through the call. It goes first in a batch, like the tables; the 50-op limit counts the tables it makes.
What the file has already is updated in place, as a table's rows are ([create-tables.md](create-tables.md)).

```json
{"op": "seedTokens", "file": "src/theme/tokens.resolver.json"}
{"op": "seedTokens", "file": "tokens.dtcg.json", "collection": "Theme"}
{"op": "seedTokens", "file": "src/styles/tokens.css", "collection": "Theme"}
```

- Read: a DTCG file (`tokens.dtcg.json`, or hand-written DTCG) and a DTCG resolver with its set and context files
  (`$ref`s next to it), and a CSS file of custom properties (`.css`: `tokens.css`, Tailwind's `theme.css`). Not read:
  Sass, Less, native token files (Swift, Kotlin, Dart). Every file must be inside the project, JSON (or UTF-8 CSS), at
  most 2 MB; a `$ref` that is a URL, absolute, or a `#` pointer is refused.
- A resolver: each set is a collection, its modifier's contexts are the modes (the default first). Two sets of one
  collection name with different `collectionKey`s stay two, each named as its set, `Spacing (<key>)`. A `tokens.dtcg.json`:
  the modes are `$extensions["figma.com"].modes` (the default first: its `defaultMode`, else the mode whose value is the
  `$value`), the collection is `collection`; tokens with other modes go into `<collection> (<mode> / <mode>)`, numbered
  on a clash.
- A CSS file: `:root`, `html` and `@theme` are the base; `[data-theme="dark"]`, `.dark` / `.light`, a class on `:root`
  or `html` and `@media (prefers-color-scheme: dark) { :root {…} }` are the theme's modes (another `data-` attribute is
  a set of its own). Untouched tokens go into `collection`; themed ones into `<collection> (theme)` (the base
  mode is `Default`, or the mode `:root, [data-theme="light"]` names), a mode that does not set a token taking its base
  value (where a name is set twice, the cascade's pick: `!important`, layer, specificity, then the later). A name is the property's without `--` (`--color\/bg` is `color/bg`); `var(--x)` is an alias of `x`; hex, `rgb()`,
  `hsl()`, `hwb()`, `oklch()`, `oklab()`, `color(srgb …)`, named colours → colour (an `oklch()`, `oklab()` or `color(srgb …)` one outside sRGB is clipped, and `partly` says so); px / rem / em → number; words or a quoted string →
  string. `calc()`, shorthands, other units and other selectors are listed in `unmapped`, with why.
- Names: the path joined with `/`; `{a.b}` is an alias of `a/b`. color → hex (sRGB components from 0 to 1, a rounding error aside, else `unmapped`), dimension → px (rem × 16), number,
  string, fontFamily, fontWeight, a boolean kept as a string token → boolean; `typography` → a text style, `shadow` → an
  effect style, their `{ref}`s bound (a style has no modes: the default's value, a differing mode listed).
- `unmapped` lists each token in no table, with why (gradient, duration, an alias to nothing, a loop, a token inside a
  token, …). `partly` lists each token seeded only in part, with what was left out (a style's other modes, a font stack's other families,
  extended-collection overrides, a name given twice). The dry run's `seedTokens` step has the tables' steps (with their
  `plan`) under `tables`, then `unmapped` and `partly`; its `change` counts the two apart.

## Reply

`seedTokens` `{seeded: file, tables: [{collection, id, result, modesAdded?, created?, updated?, unchanged}, …], unmapped?, partly?}`
(`created` / `updated` list `[name, id]`, `unchanged` counts the rest; the styles table is `{styles: true, …}`).

# Source edits

One op on a source, and Figma carries it to everything using it. Only this file's own sources: one from a library is
refused, naming the library when Figma says which.

- `setVariable`: `values: {"<mode name or modeId>": value}`, or `value` for a one-mode collection. A value is a hex
  colour, a number, a string, `true`/`false`, or `{aliasOf: "<variable>"}` (same type; a loop is refused).
- `setStyle`: `set` in the read export's style fields; one kind per style.

  | Kind | Fields |
  |---|---|
  | paint | `paints` (as `fills`: a solid paint is `{type: "solid", color, opacity? (0–1), tokens?: {color: variable}}`; an image [images.md](images.md), a gradient [gradients.md](gradients.md)) |
  | text | `font` (family), `weight` (style name), `size` (≥ 1), `lineHeight` (`{unit: "px" \| "percent", value}` or `{unit: "auto"}`), `letterSpacing` (`{unit: "px" \| "percent", value}`), `case` (`original` \| `upper` \| `lower` \| `title` \| `small_caps` \| `small_caps_forced`), `decoration` (`none` \| `underline` \| `strikethrough`), `paragraphSpacing`, `paragraphIndent`, `tokens` (`fontFamily`, `fontStyle`, `fontWeight`, `fontSize`, `lineHeight`, `letterSpacing`, `paragraphSpacing`, `paragraphIndent` → a variable, or `null` to unbind) |
  | effect | `effects`: `{type: "drop_shadow" \| "inner_shadow", color, offset: {x, y}, radius, spread?, behindNode?: true, tokens?}` (`behindNode` on a drop shadow only) or `{type: "layer_blur" \| "background_blur", radius, tokens?}`, replacing the list; `tokens` binds a shadow's `color`, `radius`, `spread`, `offsetX`, `offsetY` (a blur's `radius`) to a variable |
  | any | `name`, `description` |

- A `patch` of a main component, or of a layer inside it, changes every instance. So do `setVariableMode`,
  `clearVariableMode` and `setReactions` there, and a layer made, moved, deleted or swapped inside it.

The dry run's `affects` (with a plugin connected) counts what follows: `nodes`, `instances`, `styles`, `variables`.

## Replies

`setVariable` `{id, modes}` · `setStyle` `{id}`.

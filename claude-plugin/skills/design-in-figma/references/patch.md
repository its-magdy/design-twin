# Patch

`{op: "patch", nodeId, set}` changes an existing node; only the fields in `set` change, each checked by the tree spec's
rule for that field. Where a row says "as in a tree spec", the field's shape is its row in [tree.md](tree.md): read
that file before you set `layout`, `strokes`, `tokens` or `props`. A solid paint is
`{type: "solid", color, opacity? (0–1), tokens?: {color: variable}}`; an image is in [images.md](images.md), a gradient in
[gradients.md](gradients.md), `effects` in [effects.md](effects.md), `runs` in [rich-text.md](rich-text.md).

| Field | Value |
|---|---|
| `name`, `hidden` | `hidden: true` hides, `false` shows |
| `opacity` | 0–1 |
| `text`, `styles` | a TEXT's characters; `{text: style}`; `{fill: style}` / `{stroke: style}`: a paint style for the node's fills / strokes (set over the paints the patch sets); `{effect: style}`: an effect style for its effects (set over the effects the patch sets) |
| `font` | a TEXT's font in place, as in a tree spec but for `color` (use `fills`): a field given is set on the whole text, one left out stays as it is run by run (a bold word; its variable-font axes, but for those a new `weight` decides (weight; slant or width, as in "Bold Italic"), and not under another family). Off: `case: "original"`, `decoration: "none"`, `valign: "top"`. On a text in a text style only `align` and `valign`; the rest is refused (name another style) |
| `runs` | a TEXT's characters in styled runs, as in a tree spec: the whole text is replaced (each run over the formatting of its first character as it is now, or over its text style — a run with a `font` sets its letter spacing, case and decoration whole; a link or list a run leaves out is cleared) |
| `autoResize` | `width_and_height` \| `height` \| `truncate` \| `none` |
| `fills` | replaces the paints (`[]` for none); paints as in a tree spec |
| `strokes` | any of `colors`, `weight`, `weights`, `align` (as in a tree spec); only those change (`colors: []` removes them) |
| `effects` | replaces the shadows and blurs (`[]` for none); effects as in [effects.md](effects.md) |
| `radius` | a number, or any of `{tl, tr, br, bl}` |
| `layout` | any tree-spec `layout` field but `width`/`height` (a size is `box`), only those change; `flexWrap: "nowrap"`, `alignContent: "auto"`, `reverseZ: false` turn them off; `{mode: "absolute"}` removes auto-layout |
| `box` | `{w, h}` or either: a fixed size |
| `widthMode`, `heightMode` | `fill` \| `hug` \| `fixed` |
| `tokens` | as in a tree spec; `null` unbinds the field and keeps its value |
| `props` | an INSTANCE's property values (an instance-swap property takes a component, as in a tree spec; a library one must be in the file already) |

A patch does not move a node (`x`/`y` → `move`), change its `type` or `children`, or swap an instance's component. Whether the node exists and has each field is checked before anything runs.

## Reply

`patch` `{id, unbound?}`.

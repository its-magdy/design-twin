# Effects (shadows and blurs)

`effects` is a FRAME's or TEXT's list of shadows and blurs, as an effect style row takes them
([sources.md](sources.md)): on a node of a tree spec, or in a patch's `set`, where it replaces the list (`[]` for none).

- A shadow: `{type: "drop_shadow" | "inner_shadow", color, offset: {x, y}, radius, spread?, behindNode?: true, tokens?}`
  (`behindNode` on a drop shadow only).
- A blur: `{type: "layer_blur" | "background_blur", radius, tokens?}`.
- `tokens` binds a shadow's `color`, `radius`, `spread`, `offsetX`, `offsetY` (a blur's `radius`) to a variable: a
  colour variable for `color`, a number variable for the rest.
- A `spread` (raw, or bound through `tokens.spread`) on a text, or on a frame without both `clip: true` and a visible
  fill (a paint with opacity 0 or alpha 0 is none, even one bound to a variable), is accepted with a warning. Figma never
  refuses it, but it draws a spread only on a frame that clips and has a visible fill (elsewhere on a frame it keeps it
  undrawn) and drops it on a text. A spread that comes from a linked effect style (`styles.effect`) is not checked.
- Effects are set after the node's fills, fill style and clip.
- `styles.effect` names an effect style instead: its effects replace the node's own `effects` (which may stay beside
  it, and are not counted as raw).

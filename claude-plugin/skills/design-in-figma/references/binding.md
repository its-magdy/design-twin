# Binding to the file

`{op: "createTree", treeFile, bind: true}` (what `capture-page` prints) binds the spec's raw values to the file before
anything resolves, then builds the bound spec as if it had been written so:

- **What binds.** A solid paint's colour (a frame's, a text's, and a text's `font.color` through `tokens.fills`), each
  stroke colour (all of a node's, or none), `layout.gap`, the wrapped tracks' gap, each `layout.padding` side, a radius
  (one number: all four corners) — to a colour or number variable; a text's font to a text style whose family, style,
  size, line height, letter spacing, case and decoration all equal it and which sets no paragraph indent, paragraph or
  list spacing, leading trim or variable-font axis value (the fields the style sets are then dropped from
  `font`). A node's one solid paint (or a text's `font.color`), or its one stroke colour, that NO variable equals binds
  to the one local paint style equal to it (`styles.fill` / `styles.stroke`): a variable always wins, and only a style
  of exactly one visible, normal-blend solid paint with no variable on it is a candidate (one with an image, gradient
  or video paint, or several paints, never is). A node's `effects`, all of them in order, bind to the one local effect
  style whose effects equal them (`styles.effect`); only a style whose every effect is a visible, normal-blend shadow or
  a plain (not progressive) blur with no variable on it is a candidate. An effect style whose shadow colour is authored
  in another colour space (Display P3, OKLCH, …) never is: Figma gives it projected into the document's profile, so
  what it equals could change with the profile (a paint style is matched on that projection). A node whose effects name a variable
  (`tokens`) is left as written. A text with `runs` in another family, size,
  line height, spacing or case, or with a `paragraphIndent`, keeps its own font (when some runs differ only in spacing or
  line height, the others get the style as `textStyle`). Not bound: sizes, opacity, stroke weights, pictures, a paint with its own `opacity`, an
  effect's own values (to variables), anything inside a copy or an instance — nor a variable or style a
  `setVariable` / `setStyle` of the batch changes (or a variable aliasing one; and while the batch changes a variable,
  no text style bound to one), nor a paint or effect style a `createStyles` of the batch makes or changes.
- **Equal.** A colour by its 8-bit RGBA (the read's hex), a number within 0.01; an effect by its type, a shadow's colour,
  offset, radius, spread (0 when left out) and `behindNode`, a blur's radius. A variable's value is the one in its
  collection's default mode, through its aliases (a broken or looping chain has none). A variable or style is named by
  its name when nothing else in the file or the batch has that name, else (the file's) by its id; one a create table
  earlier in the batch makes (`seedTokens`, `createVariables`, `createStyles`) must be new and made once. So the same
  seed-and-capture batch sent again names each one as the first send did. One whose name reads as an id
  (`VariableID:…`, `S:…`) or a 40-hex key is never bound to: its values stay raw.
- **Several equal.** In order: drop a variable whose `scopes` leave the field out; keep those whose name has a word for
  the field (fill: bg, background, surface, fill; text: text, fg, foreground, content; stroke: border, stroke, outline,
  divider; spacing: space, spacing, gap, padding, inset, gutter; radius: radius, radii, round, corner) when any has; drop
  one another candidate aliases (the semantic name over the primitive). Still several, or several text, paint or effect
  styles: the value stays raw and is listed in `bind.ambiguous` — never guessed.
- **Listed.** Each node bound to a paint or effect style is listed in `bind.styles` (`{path, field, style}`), in the dry
  run a plugin answers and in the reply alike.
- A keyed re-send binds the same way, so only a real change shows; the batch is one Undo step as any `createTree` is.
  A dry run a plugin answers carries the same `bind` counts on the step; with no plugin, binding is the file's to
  decide when the write applies.

## Reply

With `bind: true`, a `createTree`'s reply (a keyed re-send's too) also carries `bind: {bound, instanced, unbound, ambiguous?, styles?}` (and no `unbound` of its
own): the raw values bound, the instances the spec places, the raw values left, `ambiguous: {count, samples:
[{path, field, value, candidates}]}` (at most 5 samples) for values several variables or styles matched, and
`styles: {count, samples: [{path, field, style}]}` (at most 5 samples) for each node bound to a paint or effect
style (`field`: `styles.fill`, `styles.stroke` or `styles.effect`).

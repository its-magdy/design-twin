# Starting from nothing

A design system as two tables, each one op. They go before every other op of the batch and run first, so a
`createTree` or `patch` after them names the new variables and text styles by name. A name the file has is updated in
place, never duplicated: the collection by its local name (modes matched by name, a missing one added), a variable by
its name in that collection, a style by name and kind. A library's collection or style is never matched by name: a
local one is made beside it.

```json
{"op": "createVariables", "collection": "Theme", "modes": ["Light", "Dark"], "variables": [
  ["gray/0", "color", "#ffffff", "#ffffff"],
  ["gray/900", "color", "#18181b", "#18181b"],
  ["color/bg", "color", {"aliasOf": "gray/0"}, {"aliasOf": "gray/900"}],
  ["space/md", "number", 16, 16]
]}
{"op": "createStyles", "styles": [
  {"name": "Surface", "kind": "paint", "set": {"paints": [{"type": "solid", "tokens": {"color": "color/bg"}}]}},
  {"name": "Body", "kind": "text", "set": {"font": "Inter", "weight": "Regular", "size": 16, "tokens": {"fontSize": "space/md"}}},
  {"name": "Card", "kind": "effect", "set": {"effects": [{"type": "drop_shadow", "color": "#00000026", "offset": {"x": 0, "y": 2}, "radius": 8, "tokens": {"color": "gray/900"}}]}}
]}
```

- A row of `createVariables`: `[name, type, …values]`, `type` one of `color`, `number`, `string`, `boolean`, then one
  value per entry of `modes`, in order (one value and no `modes` for a one-mode collection). A value is as in
  `setVariable`; `{aliasOf}` names a row of the same table (before or after), a row of an earlier table of the batch, or
  a variable the file has. A name with `.`, `{` or `}`, an empty part (`a//b`, `/a`) or a part that starts with `$` is refused before anything runs: group with `/`. Same type only; a loop is refused; a variable's type cannot change. A new variable takes
  its first value in an existing mode the table leaves out.
- A row of `createStyles`: `{name, kind, set}`, `set` as in `setStyle` for that kind ([sources.md](sources.md) lists each kind's fields), without `name`. A paint bound to a
  variable is `{type: "solid", tokens: {color}}`. A new text style starts as Inter Regular.
- A new name that another collection of the file has too (or two tables make) is refused for the op naming it: it
  would match two. A mode past the file plan's limit is refused by Figma, naming the plan.
- Sent again, the reply says per row what changed; a failure anywhere in the batch removes what the tables made and
  sets back what they changed.

## Replies

`createVariables` `{id, result, modesAdded?, rows}` (the collection, `created` / `updated` / `unchanged`, then per
row `[id, "created" | "updated" | "unchanged"]` in table order) · `createStyles` `{rows}` (per row `[id, …]`). The
dry run's step has `plan: {create, update}`: the names it would make, and the ones the file has, updated in place.

Limit: a create table takes at most 1,000 rows.

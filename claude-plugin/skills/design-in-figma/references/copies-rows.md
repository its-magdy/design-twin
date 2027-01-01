# Copies, rows, fragments

- **Copy:** `{clone: "<id>", ...patch fields, edits?: {"<layer id or unique name>": {...patch fields}}}` copies an
  existing node with every layer it has. Its own fields are a [patch](patch.md) of the copy; it may also take `x`, `y`,
  `absolute`, `grow`, `alignSelf` and `handle`. `edits` names a layer of the source by its id or by an exact name
  unique in the source. A copy takes no `children` or `type`. The source must be a node id, not a layer inside an
  instance (`I…;…`); as the root its source must be a frame, and it takes no `key` or `hidden`. A main component
  inside the source becomes an instance of it in the copy, so its layers cannot be edited there. The source is left as
  it is.
- **Rows:** an INSTANCE with `rows: [{prop: value}, …]` is one instance per row, each with `props` plus its row (the
  row wins); with `columns: ["A", "B"]`, each row is a list of values in that order. A row table takes no `handle`.
- **Fragments:** the root's `fragments: {name: node spec}` defines parts that are not components; `{use: "name",
  ...fields, edits?: {"<layer name>": {...fields}}}` places one anywhere: its own fields over the fragment's root,
  each edit over the layer of that name (unique in the fragment; `null` drops a field). A fragment may use another,
  never itself. An unused fragment is a warning. A component root is written as the root itself, never placed from
  a fragment.

Rows and fragments are expanded before the spec is checked; a problem is named at the path you wrote
(`tree.children[2].rows[1]`).

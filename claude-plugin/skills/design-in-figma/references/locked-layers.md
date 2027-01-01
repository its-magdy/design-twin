# Locked layers

A layer is locked when it, or a layer it is inside, is locked in Figma, whoever made it. A write never unlocks one.

- Nothing goes into a locked layer: `createFrame`, `createText` and `createTree` into a locked parent or section are
  refused before anything runs, and so are the moves, deletes and swaps of a locked layer ([move-delete.md](move-delete.md), [swap.md](swap.md)).
- `patch`, `setFill`, `setText`, `setReactions`, `setVariableMode` and `clearVariableMode` on one are allowed and
  **always wait for the designer's review**. The card and the dry run's `locked` name them: "Changes 2 locked layers:
  'Badge', 'Title' (inside the locked 'Header')". Tell the user which locked layers the batch would change.
- `patchWhere` skips them ([Patch by rule](patch-where.md)).
- A keyed or component re-send waits the same way when it updates one, and is refused when it adds or reorders a layer
  inside one, or removes one or a layer that holds one. Keep that part of the spec as it is, or ask the designer to unlock it.
  Giving a locked layer a `handle` it did not have changes nothing in Figma (only the plugin's own record of the layer),
  so it does not wait and the dry run does not name it. Keep that handle from then on: a re-send that renames it or
  leaves it out counts the locked layer as removed, and is refused.
- `setVariable`, `setStyle` and a change of a main component reach locked layers as they do the rest.
- One locked while the batch runs stops it: it is put back, and the error says which layer. Send it again.

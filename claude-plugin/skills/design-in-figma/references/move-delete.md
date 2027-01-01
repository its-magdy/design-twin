# Move and delete

`{op: "move", nodeId, parentId, index?}` and `{op: "delete", nodeId}` take any layer, the designer's own included. A
delete takes everything below the node and runs after every other op. A delete that takes a layer this plugin session
did not create (since its window opened) **always waits for the designer's review** and cannot be put back by the
batch (only their Undo in Figma): dry-run it first, tell the user what goes, and send it on its own. A dry run a plugin
answers gives each delete's `deletes: {layers, existing}`. A move is put back if a later op fails; one into, out of or
within a main component changes its instances, so it waits for review as a source edit does. What the designer
approved is compared with the file again in the same step as the first removal: a layer they edited, moved or
swapped an instance in since (up to the moment before the delete) is not removed, and the same card comes up again
with the file as it is; keep asking with the ticket. Not seen: an instance named by hand, swapped in those last
milliseconds between two components that have no layers and look the same.

Refused before anything runs, every problem listed:
- a page, or a layer inside an instance (hide it with a patch `hidden: true`, or patch the main component). An
  instance itself moves and deletes whole.
- a locked layer, one inside a locked layer, a move into one, and a delete of a layer that holds one: ask the designer
  to unlock it in Figma.
- a delete of a main component, set or variant this session did not create, or of a layer that holds one (its instances
  would lose it). Moving one is fine.
- a variant moved out of its set, or a layer moved into a set (reordering a variant within its set is fine); a section
  moved into anything but a page or a section.
- deletes that take more than 500 layers this session did not create in one batch.
- a move into the node itself, into an instance, or past the end of the new parent's children; an op that names a node
  a delete of the same batch removes.

## Replies

`move` `{id, parentId}` · `delete` `{id, deleted: true}`.

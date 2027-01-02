# Keyed re-send

A root `key` is stored on the result. Sending a spec with the same key while that result is in the file updates it
instead of building a second one:

- nodes are matched to last time's by `handle`, then by a name unique among siblings, then by an identical spec, then by
  what they have in common (their words first), in order. A child dropped or added leaves its siblings alone. Give a
  `handle` to children you may reword or remove. One that could be either of two layers, one of which the designer changed
  by hand, refuses the batch: send the last spec again with a `handle` on each (nothing changes), then yours with the same
  handles;
- a matched node keeps its id and gets only the fields that differ from the spec sent last time, so a designer's hand
  edit stays unless the new spec changes that field; a field the spec drops goes back to a fresh build's value (effects
  dropped: none; a paint or effect style dropped: the spec's own paints or effects, set again);
- a layer the designer moved into another frame of the result and changed by hand, which your spec still has where it was,
  refuses the batch: send the `move` the error gives in a write of its own, then the spec again (or put the layer in your
  spec where it is now). One with no change the plugin can tell is built again, and `warnings` says so;
- a layer your spec moves to another frame is built again there, with a new id. Changed by hand, it refuses the batch: send
  the `move` the error gives in a write of its own, then the spec again. Into a frame that is new too: send the spec with
  that frame and the layer still where it was, then the `move`, then your spec. Only its `handle` (keep it in your
  spec) or, for a layer sent without one, the same spec (its `x` and `y` aside) with no other layer like it, tells that
  it is the same layer: give a `handle` to layers you may move;
- a plain text's `font` changes in place: the words and colour the designer gave it stay;
- a node the spec adds is built, one it drops is removed, one whose type or component changed (or whose change cannot
  be made in place) is built anew in its place. A text built anew takes over the words, colour and name the designer gave
  it by hand, unless the new spec changes them; `warnings` says so. Nothing else they set by hand is carried to a layer
  built anew (a text's font, size, line height, letter spacing, case, underline, text style, link, list, paragraph
  spacing, alignment; a text's or a frame's stroke, effects, size, rotation, constraints, blend mode,
  opacity, visibility; a frame's fill, corner radius, auto-layout and clipping; an instance's overrides, its own fill
  and stroke among them, and properties): the review card and `warnings` name each, "'Total' is built anew, and what was set by hand on
  it (font size and line height) is lost" (the card names five layers and counts the rest; for a frame that becomes
  another kind of layer it also counts the edited layers inside it). Prototype links go with a text or a frame built
  anew whoever made them, you with `setReactions` or the designer: the card and `warnings` say so, and you send them
  again with `setReactions` once the layer is built (`rebuilt`: old id → new). Annotations on a layer built anew go too, said
  the same way: pin them again with `annotate` if the user wants them. The dry run's `warnings` say the same, word for word:
  tell the user before sending, or put their values
  in the spec (an edit the new spec sets to the same value is kept and not named). Edits inside
  a drawing or a copy, a variable font's axis, and a layer moved by hand, are not read at all. New `runs` over words they edited are
  refused: put their words in the spec. So are new words over a text they coloured in part: say its `fills`;
- `page` and `section` must be absent or the result's (an update never moves it, nor makes a page or section for it); a key appears once per batch; if the result was deleted, a new one is
  built. Removing a node that holds a layer the key did not build refuses the batch.

## Before you send it again

A keyed re-send overwrites: it changes the existing screen's nodes in place (a designer's hand edit to a field the new
spec changes is lost, any other stays) and removes every node the new spec drops. Its dry run does not list
what it removes: the step counts as a `creates`, its `change` describes the whole spec and says that an existing result of that
key is updated in place instead. With a plugin connected it has `changedLayers` (how many of the file's layers it
would change, this plugin session's own left out), and `refusedByFile` when it would remove a locked layer, add or reorder one
inside a locked layer, or lose a hand edit on a layer moved to another frame. `handEdits` (in the reply too) lists each layer
changed since you last sent it, by the designer or your own `patch`, and whether the write `keeps`, `replaces` or `loses` each change:
tell the user what you would replace or lose. Tell the user plainly which screen it updates and what your spec adds, changes and
drops against the one you sent last time; the real reply then lists `changed`, `created` and `removed`.

## Replies

A keyed re-send: `{id, key, changed?: [{id, handle?, fields}], created?, removed?, reordered?, handles?, rebuilt?, handEdits?}`, or
`{id, key, unchanged: true}`.

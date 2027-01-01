# Swap a copy for an instance

`{op: "replaceWithInstance", nodeId, component, props?}` replaces a layer built by hand as a copy of a component (a
captured page's candidate occurrence, a detached instance) with an instance of that component. Use it only on copies
the user has confirmed. The instance lands where the layer was: the same parent, the same place among its siblings,
its x/y (outside auto-layout), FILL where the layer filled, and the layer's fixed size where the component's differs.
It takes over what matches:

- the variant: the values the layer's name spells (`Size=Large, State=Hover`, each a value the set has), then `props`;
  a combination the set lacks is refused. A variant named as `component` is the starting point; a set starts at its
  default.
- the texts: the layer's layers are paired with the variant's by their place in the tree (child by child, the same
  kind). A paired text whose content differs is carried over: through its text property when the component wires it
  to one, otherwise as an override on the instance's own text. A paired layer shown or hidden unlike the component's
  is carried over the same way (its boolean property, or an override).
- the layer itself: hidden, its opacity, and its prototype links.
- what has no counterpart is lost with the layer: a layer where the component has none or one of another kind, a
  nested instance whose texts differ, links on the layers inside it, links to it from other layers, a flow it starts (a hidden frame's is not listed by Figma, so it is only said to be possible),
  and links of its own that start on drag or go to a layer the batch removes. Its own fills, strokes, effects and layout give way to the component's.

The dry run (with a plugin connected) gives each swap `swap: {component, variant?, carried, lost, resized?, existing}`:
show the user what is carried over and what is lost before sending it. The layers are removed after every instance has
landed, as deletes are, so a failure before them puts the batch back whole (one while they are removed leaves the
frames removed so far gone, with their instances, and the error says so); the batch is one Undo for the designer. A swap of a
layer this plugin session did not create **always waits for the designer's review**, like a delete.

A batch with a swap holds only swaps, each layer once. Refused before anything runs: a layer that is not a frame or a
group (an instance already is one), a locked layer or one inside an instance, a layer that holds a main component or
lies inside the component it is swapped for, a layer inside another the batch swaps, a component the file does not
have (a library component must be placed once first, by key, in a `createTree`), a property or value the
component lacks, and an instance-swap property in `props` (set it on the instance with a later `patch`).

## Reply

`replaceWithInstance` `{id, swapped, carried, lost, flowAdded?}` (the instance, the layer it replaced, and how many values it carried over and lost).

# Components

A root with `type: "COMPONENT"` makes a local main component instead of a frame; every frame field of a root applies
(`box`, `layout`, `fills`, `radius`, `strokes`, `x`/`y`, …), and its children are its layers. `type: "COMPONENT_SET"`
makes a set of variants from a table. Either type is on the root only. A component's `name` is required and is its
key: a later spec uses it by that name (`component: "Button"`), and sending a spec with the same name again updates it
in place (below). It lands like a frame: on `page`, beside the existing frames, built hidden and shown once complete.

- **Properties:** on a component root, `props` declares its properties (on an INSTANCE it stays values):
  `{"<name>": {type: "TEXT" | "BOOLEAN" | "INSTANCE_SWAP", default, preferredValues?}}`. A TEXT's `default` is a string,
  a BOOLEAN's `true`/`false`, an INSTANCE_SWAP's a component (name, key or id; a set means its default variant), and
  only a swap takes `preferredValues` (a list of components). A name holds no `#` and is never `__proto__` (Figma's
  message passing drops that key; nor is a column). A property name, a column and a variant value never start or end
  with a space (Figma trims them). VARIANT properties come from the table, never from `props`; SLOT
  cannot be written yet.
- **Wiring:** a layer inside takes `propRefs` (the read's own field): `{characters: "Label"}` on a TEXT,
  `{visible: "Show icon"}` on any layer, `{mainComponent: "Icon"}` on an INSTANCE, each naming a declared property of
  the matching type. A ref to an undeclared property or of the wrong type is refused with its path; a declared
  property no layer uses is a warning. The component itself is not wired, and `propRefs` outside a component is refused.
  A wired field shows its property's default (Figma keeps it bound): a wired text's `text`, if given, equals its TEXT
  property's `default`, and a wired layer's `hidden`, if given, equals `!default` of its BOOLEAN property (the set's, in
  a set) — anything else is refused at its path. To change what it shows, change the property's `default`.
- **Variants as a table:** a `COMPONENT_SET` root takes `variant` (the spec every variant starts from: a component's
  fields and its `children`, no `name`), `columns` (its VARIANT properties) and `rows`, each the values of one variant
  in column order and, last, an optional object of what that variant changes: its own fields, and
  `edits: {"<layer name unique in the base>": {...fields}}` (`null` drops a field), and `handle` (unique, as any
  handle; a re-send pairs by it first, below — the base `variant` takes none). Each row is one COMPONENT named as
  Figma names a variant (`"Size=md, State=default"`); the options come from the rows in order and the first row is the
  default variant. A duplicate combination, a missing or extra cell, and a value or column holding `=` or `,` are
  refused. The set's own fields (`layout`, `fills`, …) and its `props` (TEXT, BOOLEAN, INSTANCE_SWAP, wired in every
  variant) go on the set. A set without auto-layout lays its variants out in a column; one with it hugs them unless it
  has a size.
- **Sent again:** the one local component (or set) of that name a write made is updated in place, as a
  [keyed re-send](resend.md) is: same ids, so its instances follow. Variants pair with the old ones by the row's
  `handle`, then by exact name, then the rest in order (the old in the set's order, the new in row order): a paired
  variant keeps its node and is renamed in place, so a changed value or a column added, renamed or dropped keeps every
  instance on it. Only old variants left over (rows dropped) are removed — their instances lose their main component,
  and the reply's `warnings` and the dry run's `change` say how many ("removing variant 'Size=sm, State=default' of
  'Button' leaves 3 instances without a main component"); rows left over are built. Property definitions are added,
  edited (`default`, `preferredValues`) or deleted where your spec differs from the one sent last time. What the designer
  changed by hand stays otherwise: a default, suggestions, a new name, a property they added (one they deleted is added
  again while your spec declares it); `warnings` and the dry run's `change` say each, so tell the designer. To replace a
  default they set, send one other than last time's. A layer's references to a property that goes
  are removed first, and the definition itself is deleted last of all. A wired field follows an edited default, and
  each layer whose `propRefs` changed is wired again. A variant or a property deleted cannot be brought back: a failure
  after one names it in the error and in `applied`. A component of that name made by hand, two of that name, or a single component sent as a set (or
  back) is refused before anything runs — change one made by hand with a [patch](patch.md) of its id. A property's type
  cannot change in place (give it a new name). The root takes no `key`; `component` on it is accepted only equal to
  `name` (the read writes it so).

**Undo.** A batch is one Cmd-Z step, except that Figma ends an undo step at each component property a write declares,
edits or deletes (the call included; a plugin cannot merge steps). The batch still runs in op order; each press takes
back the part of it after the previous property call, and a new component still being built when a step ended is left
hidden (one finished earlier in the batch stays as it was). A batch split like that says so in its reply: `undoSteps` (how many presses: the property calls, plus
one if the batch changed the file after the last) and `undoNote` (a sentence to pass on to the designer).

```json
{"op": "createTree", "tree": {
  "type": "COMPONENT_SET", "name": "Button",
  "props": {"Label": {"type": "TEXT", "default": "Button"}, "Show icon": {"type": "BOOLEAN", "default": false},
            "Icon": {"type": "INSTANCE_SWAP", "default": "Icon/Plus", "preferredValues": ["Icon/Plus", "Icon/Arrow"]}},
  "variant": {"layout": {"display": "flex", "alignItems": "center", "gap": 8, "padding": [10, 16, 10, 16]},
              "widthMode": "hug", "heightMode": "hug", "radius": 8, "fills": [{"type": "solid", "tokens": {"color": "color/brand"}}],
              "children": [
                {"component": "Icon/Plus", "name": "Icon", "propRefs": {"visible": "Show icon", "mainComponent": "Icon"}},
                {"name": "Label", "text": "Button", "fills": [{"type": "solid", "tokens": {"color": "color/on-brand"}}], "propRefs": {"characters": "Label"}}]},
  "columns": ["Size", "State"],
  "rows": [["md", "default"], ["md", "hover", {"fills": [{"type": "solid", "tokens": {"color": "color/brand-hover"}}]}],
           ["sm", "default", {"edits": {"Label": {"font": {"size": 14}}}}]]}}
```

Then, in a later call: `{"component": "Button", "props": {"Size": "sm", "Label": "Save", "Show icon": true, "Icon": "Icon/Arrow"}}`.

## Replies

A component: `{id, component, created: {frames, texts, instances?, clones?, variants?}, props?, handles?, unbound?}`;
`props` maps each declared property's name to the key Figma gave it (`"Label#12:0"`). Sent again: the keyed
re-send's reply ([resend.md](resend.md)) with `component` in place of `key`, plus `props?` (the properties added or changed),
`propsRemoved?` and `rewired?` (layers wired anew), or `{id, component, unchanged: true}`.

Its dry run: a component spec
asks the plugin: its step's `change` starts with "would create component 'X'" or "would update component 'X' in
place (N instances follow)", with `plan` and `affects.instances` (or `refusedByFile`, for one made by hand). In a
batch with a component spec, the component names every spec uses are resolved too, so one the same batch makes or
updates is in `refusedByFile` (not a copy's or a patch's swap values).

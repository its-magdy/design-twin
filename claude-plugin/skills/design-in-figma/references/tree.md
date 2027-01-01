# Tree spec (`createTree`)

A spec is the root frame of a screen, written the way the read export writes a node: the same field names and values,
defaults left out, no ids, no parent references. A read node can be fed back in. A node is an `INSTANCE` when it names
a `component`, a `TEXT` when it has `text` or `runs`, an `SVG` when it has `svg` or `svgFile` ([SVG drawings](svg.md)),
else a `FRAME`; the root is a frame (or a copy, below), or a [component](components.md).

| Field | Value |
|---|---|
| `type` | `FRAME` \| `TEXT` \| `INSTANCE` \| `SVG` (optional: inferred as above); on the root also `COMPONENT` \| `COMPONENT_SET` ([Components](components.md)) |
| `name`, `hidden` | the layer name; `hidden: true` builds it hidden |
| `handle` | your own name for the node; the reply returns its id. Unique in the spec; not `__proto__` |
| `key` | the root only: a stable name for the result (≤ 200 characters) — see [Keyed re-send](resend.md) |
| `box` | `{w, h}`: the size (the read's `x`/`y` in it are accepted and set nothing) |
| `renderBox`, `reference`, `fallback`, `parent` | read-export compatibility only, so a read node can be fed back: `renderBox {x, y, w, h}`, `reference` and `fallback` (strings) and `parent` (an object, on a frame or a text) are accepted and set nothing; leave them out of a spec you write |
| `layout` | `{display: "flex", flexDirection: "row" \| "column", gap, padding: [t, r, b, l], justifyContent, alignItems, flexWrap: "wrap", rowGap, columnGap, alignContent: "space-between", reverseZ: true}`, or `{mode: "absolute", width, height}` for no auto-layout. `justifyContent`: `flex-start` \| `center` \| `flex-end` \| `space-between` \| `space-evenly` \| `space-around`; `alignItems`: `flex-start` \| `center` \| `flex-end` \| `baseline` (a row only); `rowGap`/`columnGap`/`alignContent` need `flexWrap` |
| `widthMode`, `heightMode` | `fill` (in an auto-layout parent) \| `hug` (a frame with auto-layout, or a text); fixed when absent |
| `grow` (0 \| 1), `alignSelf` (`min` \| `center` \| `max` \| `stretch`), `absolute: true` | a child's role in its auto-layout parent; an `absolute` child is out of the flow, so it cannot `fill`, `grow: 1` or stretch. Figma aligns all children alike and ignores `min`, `center` and `max` here: to place one child otherwise, put it in a frame with `alignSelf: "stretch"` and its own `alignItems` |
| `x`, `y` | the root: page coordinates; a child: its place in a parent without auto-layout, or an `absolute` one (inside auto-layout they are a warning) |
| `sizeLimits` | `{minWidth, maxWidth, minHeight, maxHeight}`, each above 0; needs auto-layout on the node or its parent |
| `fills` | `[{type: "solid", color, opacity? (0–1), tokens?: {color: variable}}]`, or an image: `{type: "image", file: "<path>"}` (a PNG, JPEG or GIF in the project, at most 8 MB and 4096 px a side, read by the server) or `{type: "image", hash}` (an image the file has: a read's `hash`, or one a write's reply listed in `images`), each with `scaleMode` (`fill` \| `fit` \| `tile`), `scale` (a tile's), `opacity`; never the bytes, a `data:` URI or a URL; or a gradient ([Gradients](gradients.md)). The last paint is on top; a frame without `fills` has none |
| `strokes` | `{colors: [hex], weight, weights: {top, right, bottom, left}, align: "inside" \| "outside" \| "center"}` (`weights` not on a TEXT); `variableWidth: {profile: "uniform"}` is read-export compatibility only (the default; accepted, sets nothing; a taper is refused); `strokesInLayout: true` counts them toward the auto-layout size |
| `radius` | a number, or `{tl, tr, br, bl}` |
| `effects` | a FRAME's or TEXT's shadows and blurs, as an effect style row takes them: `{type: "drop_shadow" \| "inner_shadow", color, offset: {x, y}, radius, spread?, behindNode?: true, tokens?}` (`behindNode` on a drop shadow only) or `{type: "layer_blur" \| "background_blur", radius, tokens?}`; `tokens` binds a shadow's `color`, `radius`, `spread`, `offsetX`, `offsetY` (a blur's `radius`) to a variable. A `spread` (raw, or bound through `tokens.spread`) on a text, or on a frame without both `clip: true` and a visible fill (a paint with opacity 0 or alpha 0 is none, even one bound to a variable), is accepted with a warning. Checked live: Figma never refuses it, but it draws a spread only on a frame that clips and has a visible fill (elsewhere on a frame it keeps it undrawn) and drops it on a text. A spread that comes from a linked effect style (`styles.effect`) is not checked. Effects are set after the node's fills, fill style and clip |
| `opacity` (0–1), `clip: true` | as read; a frame without `clip` does not clip |
| `text` | a TEXT's characters (with `runs`, leave it out: it is the runs joined; given, it must equal them) |
| `font` | `{family, weight (the style name: "Semi Bold", "Bold Italic"), size (≥ 1), color, align, valign, lineHeight: {unit: "px" \| "percent", value} or {unit: "auto"}, letterSpacing: {unit: "px" \| "percent", value}, case, decoration, variationSettings: {wght: 560}}`; Inter Regular when absent. `align`: `left` \| `center` \| `right` \| `justified`; `valign`: `center` \| `bottom` (leave it out for top); `case`: `upper` \| `lower` \| `title` \| `small_caps` \| `small_caps_forced`; `decoration`: `underline` \| `strikethrough` (leave `case`/`decoration` out for none). `weightValue` (a number > 0) is read-export compatibility only: it follows `weight` and sets nothing. Italic is in `weight`, not `fontStyle` |
| `runs` | mixed formatting in one TEXT, the read's own form: `[{text, font?, href?, list?, indent?, paragraphIndent?, textStyle?, tokens?: {fills}}]`, in order ([Rich text](rich-text.md)) |
| `href`, `list`, `indent` | a TEXT without `runs`: the link the whole text opens (a URL), the list every paragraph is in (`ordered` \| `unordered`), its nesting level |
| `autoResize` (`width_and_height` \| `height` \| `truncate`), `truncate: true`, `maxLines` | a text with `box` and no `autoResize` keeps a fixed box; `maxLines` needs `truncate: true` |
| `children` | the child nodes, in order (not on a TEXT, an INSTANCE, an SVG or a copy) |
| `svg`, `svgFile`, `color` | an SVG node's drawing: its markup, or the path of an .svg file in the project; and one colour for it ([SVG drawings](svg.md)) |

Images are uploaded only after the batch passes its checks and the
designer's review, so a dry run or a refused or rejected batch uploads none. One can stay in the file unused only
when the batch then fails and is put back, a library import fails late, a preview is put back, or Figma cannot open an
image: the Plugin API cannot delete an image, and sending the batch again reuses it, since an image's hash is its
content's.

Placement: the root lands on `page`, 100 px right of the rightmost frame there and level with the topmost, unless it
has `x`/`y`. With only one, it is kept and the other avoids overlap: only `y` goes right of everything; only `x` stays
level with the topmost unless that lands on a layer, else 100 px below what is in its column (in a section too). It is built hidden and shown only once every node is in place.

```json
{"op": "createTree", "tree": {
  "name": "Settings", "key": "settings", "box": {"w": 390, "h": 844},
  "layout": {"display": "flex", "flexDirection": "column", "gap": 16, "padding": [24, 16, 24, 16]},
  "fills": [{"type": "solid", "tokens": {"color": "surface/default"}}],
  "children": [
    {"text": "Settings", "styles": {"text": "Heading/Large"}, "fills": [{"type": "solid", "tokens": {"color": "text/primary"}}]},
    {"component": "List item", "props": {"Size": "md"}, "widthMode": "fill", "columns": ["Label", "Show chevron"],
     "rows": [["Account", true], ["Notifications", true], ["Sign out", false]]},
    {"component": "Button", "props": {"Variant": "Primary", "Label": "Save"}, "handle": "save", "widthMode": "fill"}
  ]}}
```

## Design-system references

| Where | What it names |
|---|---|
| `component`, `props` on an INSTANCE | a component set or component by exact name, or a component's key or id; `props` by property name: a variant's value, a text, a boolean, or for an instance-swap property a component (exact name, key or id; a set swaps to its default variant; a library one by its key is imported with the batch) (a property's full `name#id` key works too) |
| `propRefs` on a layer inside a component root | `{characters: "<TEXT property>"}` on a TEXT, `{visible: "<BOOLEAN property>"}` on any layer, `{mainComponent: "<INSTANCE_SWAP property>"}` on an INSTANCE: the property's name as the root's `props` declares it ([Components](components.md)) |
| an INSTANCE_SWAP property's `default`, `preferredValues` | a component by exact name, key or id |
| `fills[].tokens.color` | a colour variable for that paint (the raw `color` may then be left out) |
| `tokens` | a number variable per field: `itemSpacing`, `counterAxisSpacing`, `paddingTop`/`Right`/`Bottom`/`Left`, `topLeftRadius`/`topRightRadius`/`bottomRightRadius`/`bottomLeftRadius`, `width`, `height`, `minWidth`/`maxWidth`/`minHeight`/`maxHeight`, `strokeWeight`, `strokeTopWeight`/`Right`/`Bottom`/`Left`, `opacity`; and `fills` / `strokes` (colour variables, one per paint) |
| `styles.text` on a TEXT | a text style; the `font` fields it sets are then accepted and not set (a warning) |
| `styles.fill` / `styles.stroke` on a FRAME or TEXT | a paint style for its fills / its strokes: the style's paints replace the node's own `fills` / `strokes.colors` (which may stay beside it, and are not counted as raw) |
| `styles.effect` on a FRAME or TEXT | an effect style for its shadows and blurs: the style's effects replace the node's own `effects` (which may stay beside it, and are not counted as raw) |
| `effects[].tokens` | a colour variable for a shadow's `color`, a number variable for its `radius`, `spread`, `offsetX`, `offsetY` or a blur's `radius` |

- Each name is exact (case-sensitive) or a key or id. A library variable is found by name; a library component or text
  style only by its key. An item from a library is imported when the batch applies — itself a write, run only after
  every op resolved and with Allow edits still on.
- A spacing token needs auto-layout on the node; `counterAxisSpacing` needs `flexWrap: "wrap"`; a `width`/`height`
  token cannot sit beside `widthMode`/`heightMode`. A TEXT binds `width`, `height`, `opacity`, `strokeWeight`,
  `fills`, `strokes`; an INSTANCE `width`, `height`, `opacity`.
- An INSTANCE takes only `component`, `props`, `name`, `handle`, `hidden`, `box`, `x`/`y`, `absolute`, `grow`,
  `alignSelf`, `widthMode`/`heightMode`, `opacity`, `tokens` and (inside a component) `propRefs` (and the compatibility-only `renderBox`, `reference`, `fallback`): its content comes from its component.
- A component another op of the same batch makes or updates is not there yet: every name resolves before the batch
  runs, so the spec is refused ("create it in an earlier call" / "use it in a later call"), a copy's swap values
  included. Make the kit in one call, use it in the next. A swap property's suggestions may name a set or component the
  batch updates (itself too), and its default a standalone component the batch updates; a variant of a set the batch
  updates may not be named. A wrong
  variable type, a property the component lacks, a variant value it does not have, or a hugging instance whose
  component has no auto-layout refuses the batch.

## Copies, rows, fragments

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

## Spec from disk

`treeFile` is a path to a JSON file holding the spec, relative to the directory the MCP server runs in and inside it,
at most 2 MB. The server reads it into `tree` before anything else, so it is checked, previewed and applied exactly
like the same spec inline. Only a `createTree` takes it, and never beside `tree`. `capture-page` writes its specs for
this path ([capture.md](capture.md)): send them as it prints them (with `bind: true`). Its candidate components
(`design/capture/<name>@<width>.candidates/*.tree.json`) are `COMPONENT` specs for the same path.

## Replies

- `createTree`: `{id, created: {frames, texts, instances?, svgs?, clones?}, handles?, unbound?, pageCreated?, sectionCreated?}`;
  `handles` maps each `handle` to its node's id, `unbound` counts raw colours, spacing, radii and stroke weights where
  a variable could stand, effects bound to no variable and under no effect style, and texts with no text style, and `pageCreated` / `sectionCreated` are the ids of a page or
  section this op made ([pages.md](pages.md)).
- Its dry-run step: `slotsLeft: {count, samples, unread?}`, when a plugin read the batch, counts the
  instance-swap properties a `createTree`'s instances leave at their default. A `createTree` with no `key`, `bind` or
  `section` reads nothing from the file by itself. `images` and `svgs` list the images and SVG files the step uses.

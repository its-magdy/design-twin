# `figma_write` grammar

The whole write surface as the MCP server and the plugin check it. Inside a tree spec node (and its `layout`, `font`,
`strokes`, `box`, `radius`, `sizeLimits`, `renderBox`, paints, `tokens`, `styles`), a copy, a patch's `set`, a
`setStyle`'s `set` (and its effects), a create table's rows and a variable value, a field not listed here is refused by name with the closest
names, never dropped. The op object itself is looser: a field no op has is refused by name (a `dryRun` inside an op
too: it goes beside `ops`), but one that only another op reads (`nodeId` on a `createTree`) can be ignored — so check the op's own field names against [The ops](#the-ops). Keys you name
yourself (`props` property names, `edits` layer names, `values` modes, `handle`s, `fragments`) are checked against the
file or the spec instead. A hex colour is `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`, with the `#`.

## Contents

- [The call](#the-call) · [The ops](#the-ops) · [Replies](#replies)
- [Tree spec (`createTree`)](#tree-spec-createtree) · [Design-system references](#design-system-references)
- [Copies, rows, fragments](#copies-rows-fragments) · [Components](#components) · [Keyed re-send](#keyed-re-send) · [Spec from disk](#spec-from-disk)
- [Patch](#patch) · [Patch by rule](#patch-by-rule) · [Source edits](#source-edits) · [Starting from nothing](#starting-from-nothing) · [Variable modes](#variable-modes) · [Prototype](#prototype) · [Locked layers](#locked-layers) · [Move and delete](#move-and-delete) · [Swap a copy for an instance](#swap-a-copy-for-an-instance)
- [Gradients](#gradients) · [SVG drawings](#svg-drawings) · [What a write cannot set yet](#what-a-write-cannot-set-yet) · [Limits](#limits)

## The call

`figma_write {ops: [...], dryRun?, client?}` — `ops` in order, at most 50; `dryRun: true` previews without touching
the file; `client` names the file when several are connected (a connId, fileKey or part of the file name).

A write may wait for the designer's review in the plugin window: always while **Review each change first** is on (the
default), and even with it off for a source edit (`setVariable`, `setStyle`, a create table that changes a variable or style the file has, any op that changes a main component or a layer inside one), a `patchWhere`, a change of a locked layer ([below](#locked-layers)), a
`delete` or a `replaceWithInstance` that takes a layer this plugin session did not create, or when the layers changed since their last approval would pass 25. The dry run says so (`wouldWait`, `waitReason`). A call holds
at most 45 s; if they have not answered by then it returns `{pending: true, ticket, why, waited, note}`:

- Call `figma_write {ticket}` again — not the ops — until it returns the write's result or a refusal. Tell the user
  the change waits for them in the Design Twin plugin window.
- Keep asking: with no call for 2 min the card is withdrawn and nothing is applied (15 min at most in all).
- `figma_write {ticket, cancel: true}` withdraws it. Nothing is applied.
- One write waits at a time: a new batch meanwhile is refused, naming the ticket to finish first.
- Lost track? `figma_status` reports `lastFigmaWrite`: the last outcome, or the ticket waiting now.

## The ops

| `op` | Required | Optional |
|---|---|---|
| `createTree` | `tree` (a spec, below) or `treeFile` (a path to the same spec as JSON) | `page` (a page's exact name or id; the current page by default), `section` (a section's exact name or id on that page), `createPage` / `createSection` (`true`: make the page or section when the file has none of that name, [below](#pages-and-sections)), `bind` (`true`: bind raw values to the file's variables, text styles, paint styles and effect styles, [below](#binding-to-the-file)) |
| `patch` | `nodeId`, `set` (the fields to change) | — |
| `patchWhere` | `where` (the rule: any of `text`, `fill`, `variable`, `instanceOf`, `name`), `set` (as a patch's) | `scope` (`"selection"`, `"page"` (the default), `"file"`, or page names), `token` (from its dry run; needed over 25 matches) |
| `setVariable` | `variable` (a local variable's exact name, key or id), and `values` (mode name or modeId → value) or `value` (a one-mode collection) | — |
| `setStyle` | `style` (a local paint, text or effect style's exact name, key or id), `set` | — |
| `createVariables` | `collection` (a local collection's name or id; made when none has it), `variables` (rows `[name, type, …a value per mode]`) | `modes` (mode names, in the rows' value order; none for a one-mode collection) |
| `createStyles` | `styles` (rows `{name, kind: "paint" \| "text" \| "effect", set}`) | — |
| `seedTokens` | `file` (the project's `tokens.dtcg.json`, `tokens.resolver.json` or `tokens.css`) | `collection` (a `tokens.dtcg.json`'s or a CSS file's collection; `Tokens` by default) |
| `setVariableMode` | `nodeId`, `collection`, `mode` | — |
| `clearVariableMode` | `nodeId`, `collection` | — |
| `setReactions` | `nodeId`, `reactions` (the layer's prototype interactions, [below](#prototype); they replace the ones it has, `[]` removes them) | — |
| `setFlowStart` | `nodeId` (a frame at the top of its page), `name` (the flow's) | — |
| `clearFlowStart` | `nodeId` | — |
| `move` | `nodeId`, `parentId` | `index` (0 first; last when absent) |
| `delete` | `nodeId` | — |
| `replaceWithInstance` | `nodeId` (a frame or group built as a copy of a component), `component` (its exact name, key or id; a set or a variant) | `props` (property values by name, as an instance spec's: they win over what is carried over) |
| `createFrame` | — | `parentId`, `name`, `width` + `height` (both or neither), `layoutMode` (`HORIZONTAL` \| `VERTICAL`), `itemSpacing`, `padding` (`[t, r, b, l]`), `fill` (hex) |
| `createText` | `text` | `parentId`, `fontSize`, `fill` (hex) |
| `setFill` | `nodeId`, `color` (hex) | — |
| `setText` | `nodeId`, `text` | — |

The last four are the first ops `figma_write` had, one node per op; a `createTree` or a `patch` does the same in fewer
calls and can bind variables. A create with no `parentId` lands on the current page.

## Replies

- A batch that landed: `{ok: true, applied: [...], warnings?, undoSteps?, undoNote?, images?}`, one entry per op; `undoSteps`
  and `undoNote` only when Figma split it into several undo steps ([Components](#components), Undo); `images`: each image
  made from a file, `{file, hash, w, h}`.
  - `createTree`: `{id, created: {frames, texts, instances?, svgs?, clones?}, handles?, unbound?, pageCreated?, sectionCreated?}`;
    `handles` maps each `handle` to its node's id, `unbound` counts raw colours, spacing, radii and stroke weights where
    a variable could stand, effects bound to no variable and under no effect style, and texts with no text style, and `pageCreated` / `sectionCreated` are the ids of a page or
    section this op made ([Pages and sections](#pages-and-sections)).
  - a keyed re-send: `{id, key, changed?: [{id, handle?, fields}], created?, removed?, notRemoved?, reordered?, handles?}`, or
    `{id, key, unchanged: true}`. `notRemoved`: ids of layers your spec dropped that stay, as an earlier plugin made them
    and they may be the designer's copies; only the designer removes them.
  - with `bind: true`, either one also carries `bind: {bound, instanced, unbound, ambiguous?, styles?}` (and no `unbound` of its
    own): the raw values bound, the instances the spec places, the raw values left, `ambiguous: {count, samples:
    [{path, field, value, candidates}]}` (at most 5 samples) for values several variables or styles matched, and
    `styles: {count, samples: [{path, field, style}]}` (at most 5 samples) for each node bound to a paint or effect
    style (`field`: `styles.fill`, `styles.stroke` or `styles.effect`).
  - a component: `{id, component, created: {frames, texts, instances?, clones?, variants?}, props?, handles?, unbound?}`;
    `props` maps each declared property's name to the key Figma gave it (`"Label#12:0"`). Sent again: the keyed
    re-send's reply with `component` in place of `key`, plus `props?` (the properties added or changed),
    `propsRemoved?` and `rewired?` (layers wired anew), or `{id, component, unchanged: true}`.
  - `createVariables` `{id, result, modesAdded?, rows}` (the collection, `created` / `updated` / `unchanged`, then per
    row `[id, "created" | "updated" | "unchanged"]` in table order) · `createStyles` `{rows}` (per row `[id, …]`).
  - `seedTokens` `{seeded: file, tables: [{collection, id, result, modesAdded?, created?, updated?, unchanged}, …], unmapped?, partly?}`
    (`created` / `updated` list `[name, id]`, `unchanged` counts the rest; the styles table is `{styles: true, …}`).
  - `patch` `{id, unbound?}` · `patchWhere` `{matched, pages, unbound?, skippedLocked?}` (how many layers, on how many pages; no ids; the locked ones it left alone) · `setVariable` `{id, modes}` · `setStyle` `{id}` · a mode op names the `collection` and
    the mode `from` → `to` (`inherited` when none is set) · `setReactions` `{id, reactions, replaced, flowAdded?}` (how many it has
    now, and had; `flowAdded`: the flow Figma started on its own, the page having none) · `setFlowStart` `{id, flow, from?}` · `clearFlowStart` `{id, from}` (`from`: the flow's old name) · `move` `{id, parentId}` · `delete` `{id, deleted: true}` · `replaceWithInstance` `{id, swapped, carried, lost, flowAdded?}` (the instance, the layer it replaced, and how many values it carried over and lost).
- Refused whole, nothing changed (bar a library item already imported for it, which stays): an error saying why (Allow
  edits off, rejected with the designer's reason, withdrawn or not reviewed in time, another write still waiting, Dev Mode, or every problem of the batch with its
  path and up to three candidates).
- Failed partway: `Write failed at op N`, with what was put back (`restored`) and what stays (`applied`). Not all of it
  may come back: with Allow edits turned off mid-batch nothing is put back; a value that cannot be restored is named in
  the error; a node already deleted stays deleted; an imported library item stays, and is not listed in `applied`.
  Read `applied` before a retry, so nothing is made twice.
- A reply too long to return whole is cut: `shortened` comes first, counts what each list is missing and names a file with
  all of it.
- A dry run: `{dryRun: true, applied: false, creates, overwrites, moves?, deletes?, invalid, refusedByFile?, locked?, steps, editsAllowed,
  wouldRefuse?, wouldWait?, waitReason?, waitingTicket?, note}` (`locked`: the locked layers it changes, in one line); each step has `effect`, `target`, a one-sentence `change`, `fields` (one row per field of a
  patch or a style), `warnings`, `invalid` (every problem), for a source edit `affects` and `refusedByFile`, for a `patchWhere` `match` ([below](#patch-by-rule)), for a `delete` `deletes: {layers, existing}`
  (what it takes, and how many of those layers this plugin session did not create), for a `replaceWithInstance`
  `swap: {component, variant?, carried, lost, resized?, existing}` ([below](#swap-a-copy-for-an-instance)), and for a
  create table `plan: {create, update}` (the names it would make, and the ones the file has, updated in place). A keyed
  `createTree` is a `creates` step whose `change` says an existing result of that key would be updated in place, without
  listing what would change or be removed; with a plugin connected it has `changedLayers` (how many of the file's layers it
  would change, this plugin session's own left out), and `refusedByFile` when it would remove a locked layer, add or reorder one
  inside a locked layer, or lose a hand edit on a layer moved to another frame. `slotsLeft: {count, samples, unread?}`, when a plugin read the batch, counts the
  instance-swap properties a `createTree`'s instances leave at their default. A `createTree` with no `key`, `bind` or
  `section` reads nothing from the file by itself. `images` and `svgs` list the images and SVG files the step uses. A component spec
  asks the plugin: its step's `change` starts with "would create component 'X'" or "would update component 'X' in
  place (N instances follow)", with `plan` and `affects.instances` (or `refusedByFile`, for one made by hand). In a
  batch with a component spec, the component names every spec uses are resolved too, so one the same batch makes or
  updates is in `refusedByFile` (not a copy's or a patch's swap values).

## Tree spec (`createTree`)

A spec is the root frame of a screen, written the way the read export writes a node: the same field names and values,
defaults left out, no ids, no parent references. A read node can be fed back in. A node is an `INSTANCE` when it names
a `component`, a `TEXT` when it has `text` or `runs`, an `SVG` when it has `svg` or `svgFile` ([SVG drawings](#svg-drawings)),
else a `FRAME`; the root is a frame (or a copy, below), or a [component](#components).

| Field | Value |
|---|---|
| `type` | `FRAME` \| `TEXT` \| `INSTANCE` \| `SVG` (optional: inferred as above); on the root also `COMPONENT` \| `COMPONENT_SET` ([Components](#components)) |
| `name`, `hidden` | the layer name; `hidden: true` builds it hidden |
| `handle` | your own name for the node; the reply returns its id. Unique in the spec; not `__proto__` |
| `key` | the root only: a stable name for the result (≤ 200 characters) — see [Keyed re-send](#keyed-re-send) |
| `box` | `{w, h}`: the size (the read's `x`/`y` in it are accepted and set nothing) |
| `renderBox`, `reference`, `fallback`, `parent` | read-export compatibility only, so a read node can be fed back: `renderBox {x, y, w, h}`, `reference` and `fallback` (strings) and `parent` (an object, on a frame or a text) are accepted and set nothing; leave them out of a spec you write |
| `layout` | `{display: "flex", flexDirection: "row" \| "column", gap, padding: [t, r, b, l], justifyContent, alignItems, flexWrap: "wrap", rowGap, columnGap, alignContent: "space-between", reverseZ: true}`, or `{mode: "absolute", width, height}` for no auto-layout. `justifyContent`: `flex-start` \| `center` \| `flex-end` \| `space-between` \| `space-evenly` \| `space-around`; `alignItems`: `flex-start` \| `center` \| `flex-end` \| `baseline` (a row only); `rowGap`/`columnGap`/`alignContent` need `flexWrap` |
| `widthMode`, `heightMode` | `fill` (in an auto-layout parent) \| `hug` (a frame with auto-layout, or a text); fixed when absent |
| `grow` (0 \| 1), `alignSelf` (`min` \| `center` \| `max` \| `stretch`), `absolute: true` | a child's role in its auto-layout parent; an `absolute` child is out of the flow, so it cannot `fill`, `grow: 1` or stretch. Figma aligns all children alike and ignores `min`, `center` and `max` here: to place one child otherwise, put it in a frame with `alignSelf: "stretch"` and its own `alignItems` |
| `x`, `y` | the root: page coordinates; a child: its place in a parent without auto-layout, or an `absolute` one (inside auto-layout they are a warning) |
| `sizeLimits` | `{minWidth, maxWidth, minHeight, maxHeight}`, each above 0; needs auto-layout on the node or its parent |
| `fills` | `[{type: "solid", color, opacity? (0–1), tokens?: {color: variable}}]`, or an image: `{type: "image", file: "<path>"}` (a PNG, JPEG or GIF in the project, at most 8 MB and 4096 px a side, read by the server) or `{type: "image", hash}` (an image the file has: a read's `hash`, or one a write's reply listed in `images`), each with `scaleMode` (`fill` \| `fit` \| `tile`), `scale` (a tile's), `opacity`; never the bytes, a `data:` URI or a URL; or a gradient ([Gradients](#gradients)). The last paint is on top; a frame without `fills` has none |
| `strokes` | `{colors: [hex], weight, weights: {top, right, bottom, left}, align: "inside" \| "outside" \| "center"}` (`weights` not on a TEXT); `variableWidth: {profile: "uniform"}` is read-export compatibility only (the default; accepted, sets nothing; a taper is refused); `strokesInLayout: true` counts them toward the auto-layout size |
| `radius` | a number, or `{tl, tr, br, bl}` |
| `effects` | a FRAME's or TEXT's shadows and blurs, as an effect style row takes them: `{type: "drop_shadow" \| "inner_shadow", color, offset: {x, y}, radius, spread?, behindNode?: true, tokens?}` (`behindNode` on a drop shadow only) or `{type: "layer_blur" \| "background_blur", radius, tokens?}`; `tokens` binds a shadow's `color`, `radius`, `spread`, `offsetX`, `offsetY` (a blur's `radius`) to a variable. A `spread` (raw, or bound through `tokens.spread`) on a text, or on a frame without both `clip: true` and a visible fill (a paint with opacity 0 or alpha 0 is none, even one bound to a variable), is accepted with a warning. Checked live: Figma never refuses it, but it draws a spread only on a frame that clips and has a visible fill (elsewhere on a frame it keeps it undrawn) and drops it on a text. A spread that comes from a linked effect style (`styles.effect`) is not checked. Effects are set after the node's fills, fill style and clip |
| `opacity` (0–1), `clip: true` | as read; a frame without `clip` does not clip |
| `text` | a TEXT's characters (with `runs`, leave it out: it is the runs joined; given, it must equal them) |
| `font` | `{family, weight (the style name: "Semi Bold", "Bold Italic"), size (≥ 1), color, align, valign, lineHeight: {unit: "px" \| "percent", value} or {unit: "auto"}, letterSpacing: {unit: "px" \| "percent", value}, case, decoration, variationSettings: {wght: 560}}`; Inter Regular when absent. `align`: `left` \| `center` \| `right` \| `justified`; `valign`: `center` \| `bottom` (leave it out for top); `case`: `upper` \| `lower` \| `title` \| `small_caps` \| `small_caps_forced`; `decoration`: `underline` \| `strikethrough` (leave `case`/`decoration` out for none). `weightValue` (a number > 0) is read-export compatibility only: it follows `weight` and sets nothing. Italic is in `weight`, not `fontStyle` |
| `runs` | mixed formatting in one TEXT, the read's own form: `[{text, font?, href?, list?, indent?, paragraphIndent?, textStyle?, tokens?: {fills}}]`, in order ([Rich text](#rich-text)) |
| `href`, `list`, `indent` | a TEXT without `runs`: the link the whole text opens (a URL), the list every paragraph is in (`ordered` \| `unordered`), its nesting level |
| `autoResize` (`width_and_height` \| `height` \| `truncate`), `truncate: true`, `maxLines` | a text with `box` and no `autoResize` keeps a fixed box; `maxLines` needs `truncate: true` |
| `children` | the child nodes, in order (not on a TEXT, an INSTANCE, an SVG or a copy) |
| `svg`, `svgFile`, `color` | an SVG node's drawing: its markup, or the path of an .svg file in the project; and one colour for it ([SVG drawings](#svg-drawings)) |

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

### Pages and sections

`section` puts the root inside a section on `page` (nested sections too); a section given by id with no `page` is
found on whichever page holds it (by name, it is looked for on `page`, the current page by default): 100 px right of what the section holds and
level with its top, or on a new row 100 px below it when growing right would run the section into a neighbour; at
80 px from its edges when it is empty. In a section the root's `x`/`y` are the section's own. The section grows (never
shrinks) to hold the root with that 80 px margin, and so does each section around it; one that then overlaps a
neighbour is a warning, not a refusal.

`createPage: true` makes `page` when the file has no page of that name, `createSection: true` makes `section` on the
page when it has none (beside what the page holds). A name the file has once is used as it is, so the same batch sent
again lands where the first send did. Making is never guessed: a page or section that matches nothing is refused with
its closest names unless the op asks to make it, and one whose name matches several is refused with their ids (make or
not). A page or section the batch makes is made once, at the first op landing there; every op of the batch naming it
lands in that one. At most 10 new pages and 25 new sections a batch. `createPage` needs `page`, `createSection` needs
`section`; a name to make is not blank, has no spaces at its ends and does not look like a node id. The reply names what
was made on the op that made it (`pageCreated`, `sectionCreated`: ids). If a later op fails, the batch removes them again
(after the frames in them) and shrinks any section it grew — but never a page or section holding a layer the batch did
not make: that one stays, and the error says so. A file in a Starter-plan team holds at most 3 pages (drafts are not
held to it): there Figma refuses a fourth, and the batch is put back.

```json
{"op": "createTree", "page": "Checkout", "createPage": true, "section": "Payment", "createSection": true,
 "tree": {"name": "Card entry", "box": {"w": 390, "h": 844}}}
```

## Design-system references

| Where | What it names |
|---|---|
| `component`, `props` on an INSTANCE | a component set or component by exact name, or a component's key or id; `props` by property name: a variant's value, a text, a boolean, or for an instance-swap property a component (exact name, key or id; a set swaps to its default variant; a library one by its key is imported with the batch) (a property's full `name#id` key works too) |
| `propRefs` on a layer inside a component root | `{characters: "<TEXT property>"}` on a TEXT, `{visible: "<BOOLEAN property>"}` on any layer, `{mainComponent: "<INSTANCE_SWAP property>"}` on an INSTANCE: the property's name as the root's `props` declares it ([Components](#components)) |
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
  existing node with every layer it has. Its own fields are a [patch](#patch) of the copy; it may also take `x`, `y`,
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

## Components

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
  [keyed re-send](#keyed-re-send) is: same ids, so its instances follow. Variants pair with the old ones by the row's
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
  back) is refused before anything runs — change one made by hand with a [patch](#patch) of its id. A property's type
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

## Keyed re-send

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
  and stroke among them): the review card and `warnings` name each, "'Total' is built anew, and what was set by hand on
  it (font size and line height) is lost" (the card names five layers and counts the rest; for a frame that becomes
  another kind of layer it also counts the edited layers inside it). Prototype links go with a text or a frame built
  anew whoever made them, you with `setReactions` or the designer: the card and `warnings` say so, and you send them
  again with `setReactions` once the layer is built. The dry run does not say it, and hand edits inside
  a drawing or a copy, and a layer moved by hand, are not read at all:
  when a re-send will rebuild layers the designer may have styled, tell the user before sending it, or put their values
  in the spec (an edit the new spec sets to the same value is kept and not named). New `runs` over words they edited are
  refused: put their words in the spec. So are new words over a text they coloured in part: say its `fills`;
- `page` and `section` must be absent or the result's (an update never moves it, nor makes a page or section for it); a key appears once per batch; if the result was deleted, a new one is
  built. Removing a node that holds a layer the key did not build refuses the batch.

## Spec from disk

`treeFile` is a path to a JSON file holding the spec, relative to the directory the MCP server runs in and inside it,
at most 2 MB. The server reads it into `tree` before anything else, so it is checked, previewed and applied exactly
like the same spec inline. Only a `createTree` takes it, and never beside `tree`. `capture-page` writes its specs for
this path (SKILL.md, Capture a page): send them as it prints them (with `bind: true`). Its candidate components
(`design/capture/<name>@<width>.candidates/*.tree.json`) are `COMPONENT` specs for the same path.

## Binding to the file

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

## Rich text

A TEXT's `runs` are the read's own: each run is `{text}` and what differs on those characters. Joined, they are the text.

- `font`: `family`, `weight`, `size`, `color`, `lineHeight`, `letterSpacing`, `case`, `decoration`, `variationSettings`
  over the node's `font` (a family or weight left out is the node's; a `letterSpacing`, `case` or `decoration` left out
  of a run's `font` is the default, as the read leaves them out, and a run with no `font` keeps the node's). The node-wide fields (`align`, `valign`) stay
  on the node's `font`; paragraph and list spacing cannot be written yet.
- `href`: a link (a URL). A link to a layer (`linkNode`) cannot be written yet.
- `list` (`ordered` | `unordered`) and `indent` (its nesting level) belong to a paragraph: every run with characters in
  one paragraph gives the same ones (the line break ending a paragraph is its own, and a blank line is a paragraph). A
  list item is at level 1 already; `indent: 2` nests it one level. A line break at the very end of a list text makes an
  empty last item.
- `paragraphIndent` (px, 0 or more): how far a paragraph's first line starts in. A paragraph's too: its runs give the same one.
- `textStyle`: a text style for the run (name, key or id). Over a text style (the run's, or the node's `styles.text`) a
  run sets `decoration`, `color` and `href` and keeps the style. A `weight` that differs from the style's is set too,
  but Figma then takes those characters out of the style (a warning says so): for a bold word in a styled text, give
  the run a bold text style in `textStyle`. Its other font fields are accepted and not set (a warning).
- `decoration: "none"` clears a decoration. On a styled run, the read's `textStyleOverrides: ["text_decoration"]` with no
  `decoration` is a cleared one too.
- `tokens: {fills: "<colour variable>"}` binds the run's colour. A bound colour keeps an alpha of its own (`#00000066`)
  only on a run over the whole text: Figma drops it on part of a text, so such a run lands at full strength (warned) —
  give it a variable whose colour has that alpha. `fillStyle` cannot be written; `textStyleOverrides` (on a
  run or the node), `font.weightValue` and `font.fontStyle: "italic"` are read-export compatibility only (accepted,
  set nothing).
- A text that follows a component property (`propRefs.characters`) has one style: no `runs`. A keyed re-send whose
  `runs` changed builds the text anew.

```json
{"runs": [{"text": "Read the "}, {"text": "terms", "font": {"weight": "Bold"}},
          {"text": " here", "href": "https://example.com/terms", "font": {"decoration": "underline", "color": "#2255ff"}}]}
```

## Patch

`{op: "patch", nodeId, set}` changes an existing node; only the fields in `set` change, each checked by the tree spec's
rule for that field.

| Field | Value |
|---|---|
| `name`, `hidden` | `hidden: true` hides, `false` shows |
| `opacity` | 0–1 |
| `text`, `styles` | a TEXT's characters; `{text: style}`; `{fill: style}` / `{stroke: style}`: a paint style for the node's fills / strokes (set over the paints the patch sets); `{effect: style}`: an effect style for its effects (set over the effects the patch sets) |
| `runs` | a TEXT's characters in styled runs, as in a tree spec: the whole text is replaced (each run over the formatting of its first character as it is now, or over its text style — a run with a `font` sets its letter spacing, case and decoration whole; a link or list a run leaves out is cleared) |
| `autoResize` | `width_and_height` \| `height` \| `truncate` \| `none` |
| `fills` | replaces the paints (`[]` for none); paints as in a tree spec |
| `strokes` | any of `colors`, `weight`, `weights`, `align` (as in a tree spec); only those change (`colors: []` removes them) |
| `effects` | replaces the shadows and blurs (`[]` for none); effects as in a tree spec |
| `radius` | a number, or any of `{tl, tr, br, bl}` |
| `layout` | any tree-spec `layout` field but `width`/`height` (a size is `box`), only those change; `flexWrap: "nowrap"`, `alignContent: "auto"`, `reverseZ: false` turn them off; `{mode: "absolute"}` removes auto-layout |
| `box` | `{w, h}` or either: a fixed size |
| `widthMode`, `heightMode` | `fill` \| `hug` \| `fixed` |
| `tokens` | as in a tree spec; `null` unbinds the field and keeps its value |
| `props` | an INSTANCE's property values (an instance-swap property takes a component, as in a tree spec; a library one must be in the file already) |

A patch does not move a node (`x`/`y` → `move`), change its `type`, `children` or `font` (name a text style instead), or
swap an instance's component. Whether the node exists and has each field is checked before anything runs.

## Patch by rule

`{op: "patchWhere", where, scope?, set, token?}` sets the same `set` (any [patch](#patch) field) on every layer the rule
matches, in one op whose size does not grow with the matches. Every kind given in `where` must hold:

| Kind | Matches |
|---|---|
| `text` | a TEXT whose characters equal it |
| `fill` | a layer with a visible solid fill of that hex colour (`#rrggbbaa`: the alpha pair is the paint's opacity); a text by the colour it shows, not one Figma kept from before its parts were recoloured, and never one in several colours |
| `variable` | a layer bound to that variable (its name, id or key: a local one, or one a layer in scope uses); a text when any part of it shows the variable |
| `instanceOf` | an instance of that component or component set (its name, id or key) |
| `name` | a layer whose name is it; `*` is any run of characters (`"Footer*"`), nothing else is special |

`scope`: `"page"` (the current page; the default), `"file"` (every page), `"selection"` (the selected layers and
everything inside them) or a list of page names or ids. Layers inside an instance, a main component or a component set
are never matched: patch the main component once instead ([Source edits](#source-edits)). A page, variable or component
name that matches nothing or several things refuses the batch with candidates. Every rule picks its layers from the
file as it is before the batch runs: an earlier op of the same batch does not change what it matches (a rule for text
another op just set matches nothing yet — send it in a later call).

Dry-run it first. Its step carries `match: {total, pages: [{page, count}], samples: [{id, name, page}], token,
needsToken}` — counts per page and three samples, never the full list. A real run that matches more than 25 layers must
carry that `token`, which holds until the plugin is reloaded; one whose matches changed since the dry run is refused (dry-run again), and so is one that matches
nothing, or more than 2000 layers. A locked layer the rule fits is skipped: `total` and `token` leave it out, and
`match.locked: {count, layers: [{id, name, inside?}]}` names it. A rule that fits only locked layers is refused. A layer among the matches the patch does not fit refuses the batch, counted with a few
named. A patchWhere always waits for the designer's review (whatever the box says), its card line reading "40 layers
matching text “Terms v1”: text “Terms v1” → “Terms v2” — on 'Flow A' (30), 'Flow B' (10)" with Show me; on Apply the
matches are counted again, and the batch is refused if they are not the ones the card showed. The run is one undo step,
put back whole when an op fails.

## Source edits

One op on a source, and Figma carries it to everything using it. Only this file's own sources: one from a library is
refused, naming the library when Figma says which.

- `setVariable`: `values: {"<mode name or modeId>": value}`, or `value` for a one-mode collection. A value is a hex
  colour, a number, a string, `true`/`false`, or `{aliasOf: "<variable>"}` (same type; a loop is refused).
- `setStyle`: `set` in the read export's style fields; one kind per style.

  | Kind | Fields |
  |---|---|
  | paint | `paints` (as `fills`) |
  | text | `font` (family), `weight` (style name), `size` (≥ 1), `lineHeight` (`{unit: "px" \| "percent", value}` or `{unit: "auto"}`), `letterSpacing` (`{unit: "px" \| "percent", value}`), `case` (`original` \| `upper` \| `lower` \| `title` \| `small_caps` \| `small_caps_forced`), `decoration` (`none` \| `underline` \| `strikethrough`), `paragraphSpacing`, `paragraphIndent`, `tokens` (`fontFamily`, `fontStyle`, `fontWeight`, `fontSize`, `lineHeight`, `letterSpacing`, `paragraphSpacing`, `paragraphIndent` → a variable, or `null` to unbind) |
  | effect | `effects`: `{type: "drop_shadow" \| "inner_shadow", color, offset: {x, y}, radius, spread?, behindNode?: true, tokens?}` (`behindNode` on a drop shadow only) or `{type: "layer_blur" \| "background_blur", radius, tokens?}`, replacing the list; `tokens` binds a shadow's `color`, `radius`, `spread`, `offsetX`, `offsetY` (a blur's `radius`) to a variable |
  | any | `name`, `description` |

- A `patch` of a main component, or of a layer inside it, changes every instance. So do `setVariableMode`,
  `clearVariableMode` and `setReactions` there, and a layer made, moved, deleted or swapped inside it.

The dry run's `affects` (with a plugin connected) counts what follows: `nodes`, `instances`, `styles`, `variables`.

## Starting from nothing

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
- A row of `createStyles`: `{name, kind, set}`, `set` as in `setStyle` for that kind, without `name`. A paint bound to a
  variable is `{type: "solid", tokens: {color}}`. A new text style starts as Inter Regular.
- A new name that another collection of the file has too (or two tables make) is refused for the op naming it: it
  would match two. A mode past the file plan's limit is refused by Figma, naming the plan.
- Sent again, the reply says per row what changed; a failure anywhere in the batch removes what the tables made and
  sets back what they changed.

### Tables from the project's token file

`seedTokens {file, collection?}` makes the tables from a token file in the project; the MCP server reads it, so no value
passes through the call. It goes first in a batch, like the tables; the 50-op limit counts the tables it makes.

```json
{"op": "seedTokens", "file": "src/theme/tokens.resolver.json"}
{"op": "seedTokens", "file": "tokens.dtcg.json", "collection": "Theme"}
{"op": "seedTokens", "file": "src/styles/tokens.css", "collection": "Theme"}
```

- Read: a DTCG file (`tokens.dtcg.json`, or hand-written DTCG) and a DTCG resolver with its set and context files
  (`$ref`s next to it), and a CSS file of custom properties (`.css`: `tokens.css`, Tailwind's `theme.css`). Not read:
  Sass, Less, native token files (Swift, Kotlin, Dart). Every file must be inside the project, JSON (or UTF-8 CSS), at
  most 2 MB; a `$ref` that is a URL, absolute, or a `#` pointer is refused.
- A resolver: each set is a collection, its modifier's contexts are the modes (the default first). Two sets of one
  collection name with different `collectionKey`s stay two, each named as its set, `Spacing (<key>)`. A `tokens.dtcg.json`:
  the modes are `$extensions["figma.com"].modes` (the default first: its `defaultMode`, else the mode whose value is the
  `$value`), the collection is `collection`; tokens with other modes go into `<collection> (<mode> / <mode>)`, numbered
  on a clash.
- A CSS file: `:root`, `html` and `@theme` are the base; `[data-theme="dark"]`, `.dark` / `.light`, a class on `:root`
  or `html` and `@media (prefers-color-scheme: dark) { :root {…} }` are the theme's modes (another `data-` attribute is
  a set of its own). Untouched tokens go into `collection`; themed ones into `<collection> (theme)` (the base
  mode is `Default`, or the mode `:root, [data-theme="light"]` names), a mode that does not set a token taking its base
  value (where a name is set twice, the cascade's pick: `!important`, layer, specificity, then the later). A name is the property's without `--` (`\/` keeps a group); `var(--x)` is an alias of `x`; hex, `rgb()`,
  `hsl()`, `hwb()`, `oklch()`, `oklab()`, `color(srgb …)`, named colours → colour (an `oklch()`, `oklab()` or `color(srgb …)` one outside sRGB is clipped, and `partly` says so); px / rem / em → number; words or a quoted string →
  string. `calc()`, shorthands, other units and other selectors are listed in `unmapped`, with why.
- Names: the path joined with `/`; `{a.b}` is an alias of `a/b`. color → hex (sRGB components from 0 to 1, a rounding error aside, else `unmapped`), dimension → px (rem × 16), number,
  string, fontFamily, fontWeight, a boolean kept as a string token → boolean; `typography` → a text style, `shadow` → an
  effect style, their `{ref}`s bound (a style has no modes: the default's value, a differing mode listed).
- `unmapped` lists each token in no table, with why (gradient, duration, an alias to nothing, a loop, a token inside a
  token, …). `partly` lists each token seeded only in part, with what was left out (a style's other modes,
  extended-collection overrides, a name given twice). The dry run's `seedTokens` step has the tables' steps (with their
  `plan`) under `tables`, then `unmapped` and `partly`; its `change` counts the two apart.

## Variable modes

`setVariableMode {nodeId, collection, mode}` sets a node's explicit mode for one collection (a frame's Theme to Dark);
`clearVariableMode {nodeId, collection}` returns it to the mode it inherits. `collection` is a local collection's exact name, or a
collection's id or key; `mode` is a mode's exact name or modeId. A library collection the file does not use yet is
refused.

## Prototype

Wire screens together once they exist (a `createTree`'s reply gives their ids by `handle`), so a prototype is usually a
second call. `setReactions {nodeId, reactions}` sets what a layer does in a prototype, in the read export's
`reactions` form, so a reaction read from a file is sent back as it is (bar the few a write refuses by name: a reaction with no actions, a node action with no destination, a key trigger with no key codes). The list replaces the layer's reactions;
`[]` removes them all.

```json
{"op": "setReactions", "nodeId": "12:4", "reactions": [
  {"trigger": "on_click", "actions": [{"type": "node", "destination": "Details", "transition": {"type": "smart_animate", "duration": 0.3}}]},
  {"trigger": "after_timeout", "timeout": 2, "actions": [{"type": "back"}]}]}
```

- A reaction is a `trigger` (`on_click` when absent) and its `actions`, run in order (1–10; at most 50 reactions an
  op). Triggers: `on_click`, `on_hover`, `on_press`, `after_timeout` (needs `timeout`, in seconds: 2 is Figma's 2000 ms),
  `mouse_enter`, `mouse_leave`, `mouse_up`, `mouse_down` (each with an optional `delay`, seconds), `on_key_down` (needs
  `keyCodes`; `device`: `keyboard` by default, `xbox_one`, `ps4`, `switch_pro`, `unknown_controller`). A field of
  another trigger is refused.
- Actions: `{type: "back"}`, `{type: "close"}` (closes the overlay), `{type: "url", url, openInNewTab?}`, and
  `{type: "node", destination | destinationId, navigation?, transition?, …}`. `navigation` is `navigate` (the
  default), `overlay`, `swap` (swap the open overlay), `scroll_to` or `change_to`. The node action also takes
  `preserveScroll`, `resetScroll`, `resetVideo`, `resetInteractive` (booleans) and, opening an overlay, `overlayOffset
  {x, y}`, which Figma honours only on an overlay frame set to Manual position. Plugins cannot set that position.
- A destination is a node's exact id (`destinationId`, or `destination` when it reads as an id) or an exact name
  (`destination`). Both are allowed when they name the same node, as the read writes them. What a name is matched
  against depends on `navigation`:
  - `navigate`, `overlay` and `swap`: frames, components and instances at the top of the layer's page, or directly
    in a section on it. A prototype stays on its page.
  - `scroll_to`: other layers inside the layer's own top frame (for a layer of a variant, inside that variant).
  - `change_to`: the variants of the component set the layer is a variant of, or is inside, by variant name, e.g.
    `"State=On"`.

  A name that matches nothing is refused with the closest names; one that matches several is refused with their ids.
- `transition`: `{type, duration?, easing?}`. `type` is `dissolve`, `smart_animate` or `scroll_animate`; or `move_in`,
  `move_out`, `push`, `slide_in` or `slide_out` with a `direction` (`left`, `right`, `top`, `bottom`) and an optional
  `matchLayers`. `duration` is in seconds (0.3 by default, at most 10). `easing` is `ease_out` by default, else
  `ease_in`, `ease_in_and_out`, `linear`, `ease_in_back`, `ease_out_back`, `ease_in_and_out_back`, `gentle`, `quick`,
  `bouncy`, `slow`, `custom_cubic_bezier` (with `cubicBezier {x1, y1, x2, y2}`) or `custom_spring` (with `spring
  {mass, stiffness, damping, initialVelocity}`). An instant change has no `transition`.
- When a page with no flow gets its first connection, Figma starts a flow on its own ("Flow 1", at the layer's
  screen); the reply names it as `flowAdded`, `setFlowStart` renames it, and it goes back with a batch that fails.
- A layer that has a drag interaction now is refused whole: Figma lets no plugin put a drag back, so the user changes it
  in Figma's Prototype panel.
- Not written yet, each refused by name: `on_drag` (Figma refuses it from a plugin), actions that set a variable or a variable mode, `conditional`, media actions
  and media triggers. A frame's overlay settings (`overlay`: position, background, close on click outside) are
  read-only to plugins, so they stay as the designer set them in Figma's Prototype panel.

`setFlowStart {nodeId, name}` makes a frame at the top of its page, or in a section on it, the start of a flow. Sent
for a frame that already starts one, it renames that flow in place. A name another flow on the same page has is
refused. `clearFlowStart {nodeId}` removes the flow the frame starts. All three ops keep what they replace and are put
back when a later op of the batch fails. The flow ops of one batch are checked in order against each other: a clear
frees a name for a later set, and two frames given one name are refused before anything runs. A destination the same
batch deletes, moves or removes from a keyed re-send is refused (wire it in a later batch).

## Locked layers

A layer is locked when it, or a layer it is inside, is locked in Figma, whoever made it. A write never unlocks one.

- Nothing goes into a locked layer: `createFrame`, `createText` and `createTree` into a locked parent or section are
  refused before anything runs, and so are the moves, deletes and swaps below.
- `patch`, `setFill`, `setText`, `setReactions`, `setVariableMode` and `clearVariableMode` on one are allowed and
  **always wait for the designer's review**. The card and the dry run's `locked` name them: "Changes 2 locked layers:
  'Badge', 'Title' (inside the locked 'Header')". Tell the user which locked layers the batch would change.
- `patchWhere` skips them ([Patch by rule](#patch-by-rule)).
- A keyed or component re-send waits the same way when it updates one, and is refused when it adds or reorders a layer
  inside one, or removes one or a layer that holds one. Keep that part of the spec as it is, or ask the designer to unlock it.
  Giving a locked layer a `handle` it did not have changes nothing in Figma (only the plugin's own record of the layer),
  so it does not wait and the dry run does not name it. Keep that handle from then on: a re-send that renames it or
  leaves it out counts the locked layer as removed, and is refused.
- `setVariable`, `setStyle` and a change of a main component reach locked layers as they do the rest.
- One locked while the batch runs stops it: it is put back, and the error says which layer. Send it again.

## Move and delete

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

## Swap a copy for an instance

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

## Gradients

A gradient is a paint in the read's own fields, so an exported one goes back as it is (bar a stop's `tokens` and a `blend`,
below; the read rounds a stop's `pos` to 2 decimals). It goes wherever paints go: a FRAME's or a TEXT's `fills`, a patch's `set.fills`, a paint style's `paints`.

```json
{"type": "gradient", "kind": "GRADIENT_LINEAR",
 "stops": [{"pos": 0, "color": "#6366f1"}, {"pos": 1, "color": "#ec4899"}],
 "transform": [[1, 0, 0], [0, 1, 0]]}
```

- `kind`: `GRADIENT_LINEAR` \| `GRADIENT_RADIAL` \| `GRADIENT_ANGULAR` \| `GRADIENT_DIAMOND`.
- `stops`: at least 2, in order: `pos` from 0 to 1, never going backwards (two at one `pos` make a hard edge), `color` a hex
  colour, its fourth pair the stop's opacity.
- `transform`: Figma's own gradient transform, two rows of three numbers. It takes a point of the layer (0 to 1 across, 0 to 1
  down) to its place in the gradient. For a linear one the first row decides: 0 there is the first colour, 1 the last. To the
  right `[[1, 0, 0], [0, 1, 0]]`, to the bottom `[[0, 1, 0], [-1, 0, 1]]`, to the left `[[-1, 0, 1], [0, -1, 1]]`, to the top
  `[[0, -1, 1], [1, 0, 0]]`. The other kinds have their centre at (0.5, 0.5) and their edge 0.5 from it, so
  `[[1, 0, 0], [0, 1, 0]]` is centred and reaches the layer's sides. One without an inverse is refused.
- `opacity` (0–1): the whole paint's.
- Not written yet, each refused by path: a stop bound to a variable (`stops[i].tokens`), a `blend` mode, a gradient on a
  stroke or on a run (it goes on the whole text's `fills`). `bind` leaves a gradient as it is, and it is not counted as
  `unbound`.
- A re-send with the same gradient changes nothing; one the designer changed by hand stays unless the new spec changes that
  layer's `fills`: then the new one is written, and the reply's `changed` lists the layer and field, not that it was theirs (a
  shadow and `effects` the same). A layer built anew loses it, which the review card and `warnings` say ("colour").
- A Figma plugin older than this dtwin refuses it; the error then says to run `dtwin plugin update` and reopen the plugin.
  Do that rather than rewriting the spec.

## SVG drawings

An icon or a small illustration that is not in the file's components is an `SVG` node: Figma's own SVG import draws
it as a frame of vectors, inside the frame (or the component) the node is in.

```json
{"type": "SVG", "name": "Check", "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\"><path d=\"M4 12l5 5L20 6\" fill=\"none\" stroke=\"#000\" stroke-width=\"2\"/></svg>", "tokens": {"color": "color/icon"}}
```

- `svg` is the whole document (`<svg …>…</svg>`, optionally after `<?xml …?>` and comments); `svgFile` is a path to an
  `.svg` file in the project, read by the server (inside its directory, by real path, UTF-8), so its markup costs no
  tokens. One of the two. A drawing the read exported as an asset goes back as `{"type": "SVG", "svgFile": "<the asset's path>"}`.
- The markup is checked before anything runs, and refused (by path, with the reason) when it holds a script, an event
  handler (`on…`), `<foreignObject>`, a picture (`<image>`: a picture is an image fill), an animation, a DOCTYPE or an
  entity, a processing instruction other than the leading `<?xml …?>`, a link or `url()` to anything but an `#id` in the
  drawing, a CSS `@import`, image function or escape, an element inside a `<style>`, a reference that draws itself, or
  anything that is not well-formed XML (every value quoted).
- `color` (a hex colour) recolours every solid fill and stroke of the drawing, each keeping its own opacity;
  `tokens.color` binds them all to a colour variable (with no `color`, the variable's value). Gradients, and any text
  the markup holds, keep their own. Without either, the markup's colours stay (counted as one raw value).
- The frame Figma's import makes has no fill and clips its content (as the import in the editor does).
- Its size is the markup's (`width`/`height`, else the `viewBox`); `box: {w, h}` scales it (every layer set to scale
  with the frame), as does `widthMode`/`heightMode: "fill"` in an auto-layout parent (no `hug`). A stroke keeps its
  weight when scaled.
- It takes `name`, `handle`, `hidden`, `opacity` (and `tokens.opacity`), `x`/`y`, `absolute`, `grow`, `alignSelf`, and
  inside a component `propRefs: {visible}`; not `fills`, `strokes`, `radius`, `layout` or `children` (its layers come
  from the markup). It is never the root: an icon component is a `COMPONENT` root holding one SVG node.
- A keyed re-send compares the markup (by a digest the plugin stores): the same markup is unchanged, a rename or move is
  patched in place, and new markup, a new colour or a new size draws it anew. A patch does not change a drawing.
- The dry run counts the drawings and lists each file read (`svgs`); the reply counts them in `created.svgs`.

## What a write cannot set yet

Refused by name, each with the reason: grid layout, a shadow's blend mode, a progressive blur or another kind of
effect (noise, texture, glass), a gradient on a stroke or a run or one with a stop bound to a variable, an image's crop, rotation or filters (an image is a fill, above),
a text bound to a variable (`textTokens`), a property bound to a variable (`propTokens`), rotation, blend modes,
masks, vector geometry, prototype reactions inside a spec or a patch (`setReactions` sets them), a frame's overlay
settings (read-only to plugins), annotations, SLOT component properties, a variable value that is a colour with a separate
opacity (`composed`), and a variable's scopes or code syntax. A frame's
mode inside a spec (`variableModes`) is a `setVariableMode` op after the tree lands.

## Limits

- 50 ops per call; a larger job is several calls.
- 500 nodes per spec once its rows and fragments are expanded, nested at most 40 deep; a bigger screen is several
  trees.
- 500 `runs` per text.
- `treeFile` at most 2 MB; `key` at most 200 characters.
- An image file at most 8 MB and 4096 px a side (PNG, JPEG or GIF); a batch's images at most 32 MB together.
- An SVG node's markup at most 262,144 characters, 5,000 elements as written and 5,000 drawn with every `<use>` expanded
  (50,000 with its patterns, masks, clips and markers followed too; an `svgFile` at most 1 MB); a batch's markup at most 2,097,152
  characters together.
- A call holds 45 s for the designer; a waiting card is withdrawn 2 min after the last poll, 15 min at most; a
  rejection reason is cut at 500 characters.
- Names resolve against the file as it was before the batch, except what the batch's create tables make (a component
  the batch makes is used in a later call).
- A create table takes at most 1,000 rows.

# `figma_write` grammar

The whole write surface as the MCP server and the plugin check it. Inside a tree spec node (and its `layout`, `font`,
`strokes`, `box`, `radius`, `sizeLimits`, `renderBox`, paints, `tokens`, `styles`), a copy, a patch's `set`, a
`setStyle`'s `set` (and its effects), a create table's rows and a variable value, a field not listed here is refused by name with the closest
names, never dropped. The op object itself is looser: a field no op has is refused by name (a `dryRun` inside an op
too: it goes beside `ops`), but one that only another op reads (`nodeId` on a `createTree`) can be ignored — so check the op's own field names against [The ops](#the-ops). Keys you name
yourself (`props` property names, `edits` layer names, `values` modes, `handle`s, `fragments`) are checked against the
file or the spec instead. A hex colour is `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`, with the `#`.

## Contents

This file is what every write needs. The rest is one file per topic, beside this one: read a topic's file before you
compose an op of it, and no other.

| File | What is in it |
|---|---|
| [tree.md](tree.md) | `createTree`: every spec field, naming components, variables and styles, images, copies (`clone`), `rows`, `fragments`, `treeFile` |
| [pages.md](pages.md) | `page`, `section`, `createPage`, `createSection` |
| [resend.md](resend.md) | a root `key`: the same spec sent again updates the screen in place |
| [components.md](components.md) | a `COMPONENT` or `COMPONENT_SET` root, its properties and `propRefs`, and how a batch with one is undone |
| [rich-text.md](rich-text.md) | `runs`: mixed formatting, links and lists in one text |
| [gradients.md](gradients.md) | a gradient paint |
| [svg.md](svg.md) | an `SVG` node: an icon or a drawing from markup or an .svg file |
| [binding.md](binding.md) | `bind: true` |
| [patch.md](patch.md) | `patch` |
| [patch-where.md](patch-where.md) | `patchWhere` |
| [sources.md](sources.md) | `setVariable`, `setStyle`, a change of a main component |
| [create-tables.md](create-tables.md) | `createVariables`, `createStyles` |
| [seed-tokens.md](seed-tokens.md) | `seedTokens` |
| [variable-modes.md](variable-modes.md) | `setVariableMode`, `clearVariableMode` |
| [prototype.md](prototype.md) | `setReactions`, `setFlowStart`, `clearFlowStart` |
| [move-delete.md](move-delete.md) | `move`, `delete` |
| [swap.md](swap.md) | `replaceWithInstance` |
| [locked-layers.md](locked-layers.md) | what a write does to a layer the designer locked |
| [capture.md](capture.md) | `capture-page`: a rendered page as a Figma screen |

## The call

`figma_write {ops: [...], dryRun?, client?}` — `ops` in order, at most 50; `dryRun: true` previews without touching
the file; `client` names the file when several are connected (a connId, fileKey or part of the file name).

A write may wait for the designer's review in the plugin window: always while **Review each change first** is on (the
default), and even with it off for a source edit (`setVariable`, `setStyle`, a create table that changes a variable or style the file has, any op that changes a main component or a layer inside one), a `patchWhere`, a change of a locked layer ([locked-layers.md](locked-layers.md)), a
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
| `createTree` | `tree` (a spec, [tree.md](tree.md)) or `treeFile` (a path to the same spec as JSON) | `page` (a page's exact name or id; the current page by default), `section` (a section's exact name or id on that page), `createPage` / `createSection` (`true`: make the page or section when the file has none of that name, [pages.md](pages.md)), `bind` (`true`: bind raw values to the file's variables, text styles, paint styles and effect styles, [binding.md](binding.md)) |
| `patch` | `nodeId`, `set` (the fields to change) | — |
| `patchWhere` | `where` (the rule: any of `text`, `fill`, `variable`, `instanceOf`, `name`), `set` (as a patch's) | `scope` (`"selection"`, `"page"` (the default), `"file"`, or page names), `token` (from its dry run; needed over 25 matches) |
| `setVariable` | `variable` (a local variable's exact name, key or id), and `values` (mode name or modeId → value) or `value` (a one-mode collection) | — |
| `setStyle` | `style` (a local paint, text or effect style's exact name, key or id), `set` | — |
| `createVariables` | `collection` (a local collection's name or id; made when none has it), `variables` (rows `[name, type, …a value per mode]`) | `modes` (mode names, in the rows' value order; none for a one-mode collection) |
| `createStyles` | `styles` (rows `{name, kind: "paint" \| "text" \| "effect", set}`) | — |
| `seedTokens` | `file` (the project's `tokens.dtcg.json`, `tokens.resolver.json` or `tokens.css`) | `collection` (a `tokens.dtcg.json`'s or a CSS file's collection; `Tokens` by default) |
| `setVariableMode` | `nodeId`, `collection`, `mode` | — |
| `clearVariableMode` | `nodeId`, `collection` | — |
| `setReactions` | `nodeId`, `reactions` (the layer's prototype interactions, [prototype.md](prototype.md); they replace the ones it has, `[]` removes them) | — |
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
  and `undoNote` only when Figma split it into several undo steps ([components.md](components.md), Undo); `images`: each image
  made from a file, `{file, hash, w, h}`. What each op's entry holds is under Replies (or Reply) in the op's own file.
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
  patch or a style), `warnings`, `invalid` (every problem), for a source edit `affects` and `refusedByFile`, for a `patchWhere` `match` ([patch-where.md](patch-where.md)), for a `delete` `deletes: {layers, existing}`
  (what it takes, and how many of those layers this plugin session did not create), for a `replaceWithInstance`
  `swap: {component, variant?, carried, lost, resized?, existing}` ([swap.md](swap.md)), and for a
  create table `plan: {create, update}` (the names it would make, and the ones the file has, updated in place). What a
  `createTree` step adds is in [tree.md](tree.md#replies), a keyed one in [resend.md](resend.md), a component's in
  [components.md](components.md), a `bind: true` one in [binding.md](binding.md).

## What a write cannot set yet

Refused by name, each with the reason: grid layout, a shadow's blend mode, a progressive blur or another kind of
effect (noise, texture, glass), a gradient on a stroke or a run or one with a stop bound to a variable, an image's crop, rotation or filters (an image is a fill, [tree.md](tree.md)),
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

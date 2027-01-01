# Patch by rule

`{op: "patchWhere", where, scope?, set, token?}` sets the same `set` (any [patch](patch.md) field) on every layer the rule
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
are never matched: patch the main component once instead ([Source edits](sources.md)). A page, variable or component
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

## Reply

`patchWhere` `{matched, pages, unbound?, skippedLocked?}` (how many layers, on how many pages; no ids; the locked ones it left alone).

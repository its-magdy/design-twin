# Rich text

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

Limit: 500 `runs` per text.

# Gradients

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

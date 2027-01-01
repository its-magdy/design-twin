# SVG drawings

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

Limits: an SVG node's markup at most 262,144 characters, 5,000 elements as written and 5,000 drawn with every `<use>` expanded
(50,000 with its patterns, masks, clips and markers followed too; an `svgFile` at most 1 MB); a batch's markup at most 2,097,152
characters together.

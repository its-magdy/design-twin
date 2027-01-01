# Images

An image is a fill, wherever paints go (a spec's `fills`, a patch's `set.fills`, a paint style's `paints`):
`{type: "image", file: "<path>"}` (a PNG, JPEG or GIF in the project, at most 8 MB and 4096 px a side, read by the
server) or `{type: "image", hash}` (an image the file has: a read's `hash`, or one a write's reply listed in `images`),
each with `scaleMode` (`fill` | `fit` | `tile`), `scale` (a tile's), `opacity`; never the bytes, a `data:` URI or a URL.
An image's crop, rotation and filters cannot be set.

Images are uploaded only after the batch passes its checks and the
designer's review, so a dry run or a refused or rejected batch uploads none. One can stay in the file unused only
when the batch then fails and is put back, a library import fails late, a preview is put back, or Figma cannot open an
image: the Plugin API cannot delete an image, and sending the batch again reuses it, since an image's hash is its
content's.

The reply's `images` lists each image made from a file, `{file, hash, w, h}`; a dry-run step's `images` the files it uses.

Limit: a batch's images at most 32 MB together.

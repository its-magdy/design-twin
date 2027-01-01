# Capture a page

The page must be reachable (a dev server the user runs, a deployed URL, or an HTML file) and the project must have
Playwright with its chromium; `--check` says whether it has (exit 3 names the install command for the user — never run
it yourself). Run it in the directory the MCP server was started in (the project root):

```bash
bun --no-install --no-env-file "${CLAUDE_PLUGIN_ROOT}/scripts/capture-page.js" --url http://localhost:5173/settings --width 1280,390
```

- `--width` takes one width or several (one screen each); `--height` is the viewport's (800), and the whole document's
  height is captured. `--root "<css selector>"` captures one part (a section, the main column) at that element's box.
  `--ready "<selector>"` waits for an element to show before reading the page; `--name` sets the files' slug.
  `--map <file>` names the component map (default `design/codeconnect.local.json`, then a root `codeconnect.local.json`;
  none: no instances), `--no-instances` reads no component, `--no-bind` leaves `bind` off the printed ops.
- It writes `design/capture/<name>@<width>.json` (a tree spec per width), `design/capture/images/` (every picture: a
  PNG, JPEG or GIF as the page loaded it, anything else — WebP, SVG, an inline `<svg>`, a `<canvas>` — as a PNG of that
  element alone), the page map `design/capture/<name>@<width>.paths.json` (which element each node came from, for the check
  below) and the report `design/capture/<name>.capture.json`, and prints one summary line (its counts include what was
  skipped, dropped and approximated; the report says what and where, and its `notes` whether the page grew or was too long
  to scroll through) and the ops, e.g.
  `{"ops":[{"op":"createTree","treeFile":"design/capture/settings@1280.json","bind":true},{"op":"createTree","treeFile":"design/capture/settings@390.json","bind":true}]}`.
- Send those ops as one `figma_write` (several widths: one batch, all or nothing; each new screen is placed beside the
  last). Dry-run it first when the file already holds an earlier capture of the same name: each root carries the key
  `capture:<name>@<width>`, so a re-send updates that screen in place.
- **Check it against the page** once it has landed and you have read its outline: read the new root to disk,
  `figma_export_url {url: "<root id>", writeToDisk: true}`, and pass the path its index gives as `wrote.screen` as it
  is (the file name is sanitised — never build it from the screen's name):

  ```bash
  bun --no-install --no-env-file "${CLAUDE_PLUGIN_ROOT}/scripts/capture-page.js" --verify "<wrote.screen>"
  ```

  It compares the screen in the file with the page it was captured from, layer by layer, with the verify step's own
  scripts (each layer matched to the element it was made from, by the page map every capture writes beside its spec), and
  prints its verdict first (`PASS` / `NOT A PASS`, with how the layers were paired), then the compare's headline
  (`compare: PASS` / `FAIL` / `INCOMPLETE`, for the paired layers). The two count differently: the first line counts
  layers paired with an element, and the texts that are a part of what one says; the compare counts the rows of its
  expectation, which leaves out layers with nothing to compare (an unpainted frame that only holds a text). Exit 0: it
  matches; 1: read
  `design/capture/verify/<Layer>__<id>.report.md` (under the capture's `--out`; never in `design/verify`, so it is no
  screen's verify evidence) for what differs, then `patch` those layers by id or capture
  again. A line `NOT COMPARED — look at these by eye: …` names what the verdict says nothing about, also on a pass: what the
  capture could not write (a tiled gradient, a transform) and pictures. Tell the user about it. Shadows and gradients that
  were written are compared by value (rows `shadow` and `gradient`, which say what differs). A page on a gradient that could not be
  written is never a pass, nor are letters filled by a gradient (a `color` row: the file has a plain colour there). A text in several styles is compared part by part (`color of 'per month'`). A form control is compared like any other layer, a password by its dots and a list box by the options it
  shows; a `<select>`'s arrow, a text area's resize handle or a check box's picture is listed as not checked. It takes a minute or two (the probe also runs its behaviour checks, which are about the page, not the write).
  A screen renamed since: `--name <the capture's name> --width <its width>`; the page moved: `--url`. Layers the
  designer added, removed, retyped or renamed since are not paired: the line says where, and it is no pass (exit 1).
- With `bind: true` the plugin binds, before anything resolves, every raw colour, gap, padding side, corner radius and text
  font that equals exactly one of the file's variables (in its collection's default mode, through aliases) or text
  styles — or one a create table earlier in the batch makes, so `seedTokens` first in the same `figma_write` works. When
  several match, a variable whose scopes leave the field out goes, then one whose name says another kind of field, then
  a primitive another candidate aliases; still several: the value stays raw and the reply lists it under
  `bind.ambiguous`. The reply's `bind: {bound, instanced, unbound}` says what happened; report the counts and every
  ambiguous value. Sizes, opacity, stroke weights and pictures stay raw.
- An element the component map names (its `data-component="Export"` or `"module#Export"` with `data-props` JSON, else
  the component a React development build rendered it with) lands as an instance of the map's Figma component, its
  props read back through the map; the report's `instances` counts them by component and says which props could not be
  translated, `namedUnmapped` lists the code components the map does not name. A component the file does not have
  refuses the batch, naming it — the map is wrong or the library is not enabled; tell the user. An instance's slot (an instance-swap property the map gives `kind: "instance"`) is filled with the component the map names for the code component in it (a component element passed as its `codeProp`, else its `slot`, or a `data-props` string naming one); a slot the code leaves empty, or fills with a component the map does not name, keeps its default: the report's instance warnings name it, and the dry run's `slotsLeft` counts every slot left so (a library component's instances are counted as `unread`: their slots are read once it is imported).
- A part repeated with no component (a card, a list row) is a **candidate component**: the report's `candidates` lists
  each (how often, how big, where) with a spec under `design/capture/<name>@<width>.candidates/` — a `COMPONENT` with
  a text property per text that differs. Offer them; sending one makes the component, but does not replace its copies
  in the captured screen. To replace them, read the captured screen's outline for the copies' ids, confirm with the user
  which frames are copies, then swap them in a later call with `replaceWithInstance` (dry run first). Or map the
  component to its code component and capture again.
- Otherwise what lands is faithful: flex and grid become
  auto-layout, a block's children keep their x/y, text is real text in the font the browser drew it with. **A font the
  file lacks refuses the whole batch**, listing every missing font with the closest names the file has: the report's
  `fonts` lists every family and style up front — tell the user which to install or enable; never edit the spec to
  swap one. One font is written in another's place by the capture itself: text that asks for the generic `monospace`
  family alone (`<pre>`, `<code>`, `<kbd>`, a plain `<textarea>`; also where the font named before it is one the
  browser lacks) is drawn in Courier on a Mac, which is installed there but which Figma does not offer, so there is
  nothing to install. It is written in Courier New, which has the same letter widths, so lines break as on the page;
  its strokes are lighter. The report counts each such text under `approximated` as `generic-font` and says so in
  `notes`; if the file lacks Courier New, that is the font to enable. A font the page names itself is never written as
  another: a page that names Courier is still refused, and `notes` says so before the write, with what to change in
  the page's CSS. Shadows (`box-shadow`, `text-shadow`) land as effects, and linear, radial and conic
  gradients as gradient fills. Not captured, and counted under `dropped`: `::before`/`::after` content, transforms, filters, and what
  Figma cannot draw: a repeating or tiled gradient (stripes, dot grids), one in the letters of a text or fixed to the window,
  the shadow of a box that paints nothing (`notes` says how many and why). What was mapped to the nearest thing is under
  `approximated`: among others a gradient mixed in another colour space (`gradient-space`: every Tailwind 4 gradient of two hues)
  and the shadows Figma draws otherwise: a spread on a layer something sticks out of (`shadow-spread`), and that layer's shadow, which follows
  what sticks out (`shadow-children`); an inset one over what is in its box (`shadow-over`), or beside an uneven or see-through border or an outline centred on the edge (`shadow-inset`); one beside
  a see-through ring (`shadow-ring`); one of a picture with see-through parts (`shadow-picture`, or `shadow-picture-unread` when that could not be read). Tell the user of them. (A shadow
  in a border or ring has another `spread` than the page's CSS on purpose: Figma then draws the page's. It then matches no effect
  style made from that CSS, so the write leaves it `unbound`; `notes` says on how many layers. Tell the user that too.) A
  paragraph that runs on below a float lands as one text per width (a Figma text has one), in a frame of its own. So
  does one with a hanging indent. The room around padded words (`<code>`, a link) is spacing on the letters beside them, or on a
  character without width (U+2060) where a line starts with them; their
  background and border are layers behind the text, one a line; a gradient, picture or shadow there is not drawn (`inline-paint`).
- Exit 5: the page is over 500 nodes (or nests past 40 levels, or has more than 32 MB of pictures over all widths, which land as one batch) —
  capture parts of it with `--root`. Exit 4: the page did not load, `--ready` or `--root` never showed.

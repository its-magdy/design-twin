# Changelog

What changed in each release of Design Twin: the `dtwin` CLI and MCP server (`@design-twin/dtwin` on npm and
Homebrew), the Figma plugin and the Claude Code plugin. All three ship with one version number.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Every GitHub Release starts with its entry from this file, followed by the
list of merged PRs.

## [Unreleased]

### Security

- The Figma plugin and the bridge now prove to each other that they hold the bridge token before anything else is said.
  The plugin never sends the token, and it runs no command and sends nothing about your file until the bridge has
  proved itself. **Update `dtwin` and the plugin together**, then restart dtwin (`dtwin --stop`, and Claude Code): the
  new plugin does not connect to an older dtwin and says "update dtwin". The new dtwin still accepts plugins from
  0.2.0 to 0.3.1 until 0.5.0.
- The bridge takes its port on `[::1]` as well as `127.0.0.1`, and reports the port as in use when another program has
  either.
- Connections that never finish the handshake can no longer keep the plugin from connecting: a new one replaces the
  oldest one waiting.
- Every agent write that changes a main component, or a layer inside one or inside a component set, now waits for your
  Apply, even with "Review each change first" clear, whichever operation makes the change. The card names the component
  and how many layers follow, and a dry run reports the same. "Allow edits" is still required for any write. Update the
  Figma plugin and the CLI together.
- `dtwin token rotate` and `dtwin token forget` now take effect in what is already running. Plugins connected with the
  earlier token are disconnected, within about 2 seconds when the command cannot reach the bridge itself. An MCP server
  needs no restart: its next tool call uses the token that is saved now. `dtwin serve` stops, so start it again. After
  `forget`, an MCP server's tool calls say to run `dtwin token rotate`; it never goes back to the deleted token or makes
  a new one by itself. A token set with `FIGMA_BRIDGE_TOKEN` or a token file works as before.
- A first run that finds a token another process has saved in the meantime uses it, instead of replacing it.
- The check an SVG drawing passes before Figma imports it is stricter:
  - The 5,000-element limit counts what is drawn once every `<use>` is expanded, and a reference that draws itself is
    refused. What patterns, masks, clips and markers repeat is limited too.
  - A `<style>` holds CSS text only: an element inside one is refused. So are `xml:base`, `srcset`, CSS image functions
      and entities XML does not define. The message says what to change.
- The Homebrew install gets fixed versions of 7 indirect dependencies (`@hono/node-server`, `body-parser`, `cross-spawn`,
  `fast-uri`, `hono`, `ip-address`, `qs`), which clears the 20 advisories `bun audit` listed. None is known to be
  reachable through `dtwin`. With npm, upgrading gets fixed versions too. With bun, an upgrade can keep the old ones: run
  `bun remove -g @design-twin/dtwin`, then `bun add -g @design-twin/dtwin`.

### Changed

- The plugin window tells three things apart that all read "token rejected" before: a wrong token, a dtwin that is too
  old, and another program on dtwin's port. It goes on trying the other ports meanwhile.
- A dtwin no longer works through a dtwin of another version that is still running. After an update, a `dtwin serve`
  daemon or Claude Code's MCP server that was already running kept the bridge, and every later command ran through
  the earlier version with nothing saying so. Now a command exits 1, and an MCP tool call returns an error, that says an
  older dtwin is still running and how to stop it: `dtwin --stop`, and quit and reopen Claude Code. `dtwin doctor`
  shows it on its Daemon line. Nothing is stopped for you. To upgrade, in this order: update dtwin, `dtwin --stop`,
  quit Claude Code, `dtwin plugin update`, close the plugin in Figma and run it again,
  `claude plugin marketplace update designtwin-marketplace`, `claude plugin update designtwin@designtwin-marketplace`,
  start Claude Code again ([`docs/setup.md`](docs/setup.md#upgrading)).

### Removed

- Figma plugins older than 0.2.0 can no longer connect. They put the bridge token in the connection address, which
  Figma's console logs; 0.2.0 announced the end of that. Such a plugin says "token rejected", and pasting the token
  again does not help. Reopen the plugin in Figma, with **Plugins → Development → Hot reload plugin** on. If it still
  says so, `dtwin plugin status` says which folder it must be imported from, and whether to run `dtwin plugin update`.
  The bridge's log, `dtwin doctor`, `dtwin list clients`, "not connected" errors and `dtwin --show-token` say this too
  while such a plugin is trying to connect. A script that puts `?token=` in the address gets an HTTP 401 (#290).

### Fixed

- Re-sending a design by key counts each layer it removes once. When one removed layer was moved into another while the
  write ran, `removed` in the reply was too high. The right layers were removed. Update the Figma plugin.
- The Stop hook's "declared nowhere" warning no longer names a colour token that is declared in a source folder called
  `design` (`src/design/theme.css`) or in a Sass, Less or Stylus file. It read only `.css` files, and skipped every folder
  with that name. Design Twin's own `design/` is still left out, and so is the one of another project in the same
  repository.
- The same warning no longer names a colour token whose name Sass or Less puts together (`--color-#{$name}`,
  `--color-@{name}`), when the name is written in the map, list, variable or mixin call that feeds it. A token whose
  name is written nowhere there is still named; where a put-together name has its shape, but not its word (a
  function's result, a map from a package), the warning adds that, and to look in the compiled CSS. In Sass, Less and
  Stylus files the hook now also reads what follows `url(//host/x)` on the same line, for raw colours too, and a name
  inside a string no longer counts as declared.
- In the `tokens.css` and `theme.css` that `tokens` writes, an alias now follows the mode of the section it is used in.
  It stayed at its default value inside a `data-theme="Dark"` section. A section can also go back to the default mode
  inside another one (`data-theme="Light"` in a Dark section), which changed nothing before. An alias with modes or brand
  overrides of its own keeps them there; that part needs a browser with `@scope` (Chrome 118, Safari 17.4, Firefox 146),
  and an older one shows such an alias as before. When two collections share a default mode's name, a warning says which
  attribute goes back to it. Run `tokens` again to get the fix.
- No answer of the MCP server fills the conversation any more, however large the file is. `design_get_component`, a
  `seedTokens` dry run, the page, layer, library and selection lists, a write's reply and long errors could each be more
  than 350,000 characters. One that is too long is now shortened: it is still valid JSON, says how much each list is
  missing, and names a file in `design/export/replies/` with the whole answer. `design_get_component` names the
  component's own file. Exports were written to disk already, and what the CLI prints on stdout is still whole.
- An unknown or ambiguous page name lists at most 40 pages, the likeliest first, and says how to list them all. The note
  about many layers of one name gives the first 20 ids. `dtwin` prints the first 50 hygiene lines or warnings of a listing,
  a screenshot or a pull and says where all of them are. Update the Figma plugin for the first two.
- The log of `dtwin serve` and of the MCP server no longer repeats itself. Opening another page wrote the same
  "identified" line again, with the update note of an out-of-date plugin, and a window with a wrong token was named every
  30 seconds for as long as it was open. A line is written again only when what it says has changed, or when that window
  was away. A reconnect, another file, a rename and another plugin version are still written.
- A `figma_write` batch that fails now leaves the design as it was before it, also around what it changed, and names
  what is not back. A resized text could come back higher, lower or to the side. So could layers held to the edges of
  a frame that was made small, layers beside an instance whose component changed, an absolutely placed layer that was
  put in the auto-layout's flow, and a layer moved into a frame that was then resized and given auto-layout. A layer
  that stretches with such a frame came back mirrored, layers moved within their frame came back in another order, and
  a frame that hugs a layer which fills it came back too small. A text or a hugging frame that also fills its auto-layout
  came back fixed, a layer in an instance came back mirrored, or a text in it a line lower, once its row had been too small for it, and the layers of a
  stretched group came back up to half a pixel off. A text also stayed cut off or lost the variable of its
  words or visibility, its name stopped following its words, an auto-layout grid lost its rows and columns, a group
  was gone after its last layer was moved out, and changes made by hand inside an instance were lost when its variant
  was switched. A preview that is put back does the same. A layer the batch itself moved is no longer taken for one
  you moved, and one you move while the batch waits keeps its place and is named. The same for
  a size, a fill, words or a resizing mode you change between two of its changes to that layer, and a size that only follows from your edit
  (a row that hugs the text you typed in) is no longer reported as one that could not be put back. A layer you put in another frame or a group stays there
  and is named, with the size it had before the batch. If you reorder layers the batch had moved some of, your order stays and is
  named. What Figma lets no plugin put back
  (for example OpenType features on a part of a text, or that an instance's locked proportions follow its component) is now
  named in the error. Update the Figma plugin.
- `figma_write` `move` with an `index` higher than the layer's own, in the same parent, now puts it there. It ended
  one place too low. Update the Figma plugin.
- Re-sending a design by key with its auto-layout and `strokesInLayout` left out no longer fails: Figma takes that
  setting only on an auto-layout. Update the Figma plugin.
- The dry run and the review card of a variable edit count the layers that show the variable. A text recoloured part by part
  still counted for its old variable, and one whose parts were all given the variable could be left out. A
  gradient that uses the variable counts too. The edit itself was right. A dry run of several variable edits reads the file
  once for all its colour edits and once for the others, instead of once for each edit. Update the Figma plugin.
- In `tokens.css` and `theme.css`, a section in a brand mode that does not override a variable no longer keeps the
  override of a brand section around it. It has the value it inherits from the parent collection, in the mode that
  collection is in there. When the parent has modes too, this needs a browser with `@scope`, and an older one shows the
  value as before. A brand that inherits a variable through more than three other brands stays as it was, with a
  warning. Files without brand modes do not change. Run `tokens` again to get the fix. `seedTokens` reads the new files
  back as before, but a large set with brands of brands can now pass its limit of 20,000 declarations. This is how an
  export without `parentModes` is written; with them a brand section follows Figma, in the entry on brand sections below.
- `seedTokens` still reads those files back, but the base mode has its own name (`Light`), not `Default`. If you seeded
  an earlier `tokens.css` into a file, rename that collection's `Default` mode before you seed the new one. A token
  that one brand sets to its base value and another changes goes into the table of the one that changes it. The files
  are longer, so a very large one with many brands can pass the 20,000 declarations a seed reads. CSS you wrote
  yourself is read as before.
- **Some pages change colour.** In `tokens.css` and `theme.css`, a section that sets only a brand's attribute
  (`data-theme-<brand>="<mode>"`) now shows what Figma shows for that brand mode: the values of the parent mode it
  belongs to, with the brand's overrides on top. Before, it showed the brand's overrides over the values of the theme
  set around it, a mix Figma cannot show, so a brand section whose mode belongs to Light, on a page in Dark, had Dark
  values for everything the brand does not override. That section is now light. A `data-theme` on the same element no
  longer decides either: the brand mode's own parent mode wins. Pages that set both attributes to matching modes, and
  files without brands, do not change. Run `tokens` again to get this: `--check` compares the catalog only, so it
  calls the earlier files current.
  - This needs no `@scope` any more, so it also holds in browsers without it, and a brand may inherit through any
    number of other brands. The files say each parent mode's values once more, for the brand modes that belong to it.
  - A theme set inside a brand's section puts the brand aside, as a layer that sets the parent collection's mode
    inside a frame in a brand mode does in Figma: an element with `data-theme` there shows the parent collection's own
    values for that theme, with none of the brand's overrides, also when it is the theme the brand mode belongs to.
    Before, such an element kept the brand's override of a variable that has the same value in every theme (and
    already had the parent's own value for one that differs by theme), a mix Figma never shows. So an override can
    end where a nested `data-theme` starts: to keep the brand there, set the brand's mode that belongs to that theme
    instead of `data-theme`, or beside it (on one element the brand mode wins). The files gain one block,
    `:is([data-theme="…"], …)` of the parent's modes, with a line for each such variable; a parent with one mode gets
    none. Files in which every variable a brand overrides differs by theme, or without `parentModes`, do not change.
  - It works from the export's `parentModes`. For an export without them (an older plugin's, or a parent collection
    that was not read) nothing is guessed: the files are as before, and `tokens` says to pull again. It says so for
    a brand that overrides nothing too, whose attribute then does nothing; such a brand had no warning. It says it
    only where it can show: not when the parent has no variables, or the same values in each of its modes.
  - `seedTokens` reads these files back into the same tables as before: a brand's collection holds its overrides, not
    the values it inherits, and the block for a theme inside a brand's section adds no mode and no value. What such a
    file says again for a section in another mode no longer counts toward the 20,000 declarations a seed reads.
  - `tokens.resolver.json` is not changed: there a brand's context still holds its overrides alone, so pick the
    parent collection's context beside it, and leave the brand's context off for a part that sets the theme inside a
    brand's section (a resolver has no nesting). The native files already had each brand mode's full values; what is
    nested there is the app's own to say.
- `drift-lint` and `map-validate` refuse an extra argument by name, and check nothing. They ignored it before, so a
  screen given without `--screen`, or a second file after one `--catalog`, was left out without a word. `drift-lint`
  exits 2 and `map-validate` exits 1, as for their other usage mistakes. Repeat `--screen` or `--catalog` for each file.
- `tokens` and `design-diff` refuse an argument they would drop, by name, and read and write nothing. They ignored it
  before, so a second file given to a diff, or an output path with a space and no quotes, went unnoticed. `tokens`
  takes the catalog and one output folder, and the catalog alone with `--check` or `--lookup`. A diff takes one file or
  folder; `--snapshot` still takes several. Two different values for a flag that takes one (`--out a.md --out b.md`)
  are refused too, where the last one won before, and so are `--against`, `--out` and `--json` with `--snapshot`,
  `--force` without it, and an empty output folder (`tokens <catalog> ""`, which wrote into the current folder).
  `design-diff` exits 2 and `tokens` exits 1 (2 with `--check` or `--lookup`), as for their other usage mistakes. If a
  script of yours passes such an argument, it now stops there: take the argument out.
  - An empty value is refused by name too, for a flag and for a file: `--against ""`, `--out ""`, `--package ""`,
    `design-diff --snapshot ""`, `tokens ""`. It is what an unset shell variable leaves, and it counted as the flag
    not being there: the diff ran against the snapshot and not the baseline meant, the report was printed and not
    written, the Kotlin file got the default package. (An empty catalog got the usage alone.)
- `design-diff --against <file>` with a file that is missing or not JSON says so in one line. A second line used to
  blame the export for it.
- `tokens` with a folder where one of its files goes (`tokens.resolver.json/`, `tokens.dtcg.json/`, a set file under
  `tokens/`) names it in plain words, writes nothing and exits 1. It ended in a stack trace, and with
  `tokens.resolver.json/` it left a new `tokens.dtcg.json` and `tokens.css` behind.
- `tokens` puts the files of a run in place together, once all of them are written. A run that cannot write one of
  them (a folder it may not write into, a full disk) says which, exits 1 and leaves the output folder as it was, also
  when an earlier run's files are there. Before, the files written up to that point stayed, beside old ones. The folder
  must now allow new files: a run can no longer replace files in a folder that is read-only.
  - A file that is replaced keeps its permissions and its group, and its owner when the run may give files away
    (as root). Its access-control list and extended attributes are not kept: the new file has the folder's, so set
    them again if you use them. A read-only file where one of the run's files goes is not replaced: the run names
    it, writes nothing and exits 1, so make it writable or move it away. (Before these changes the run stopped there
    with the files before it already written.)
  - A link where a file goes is written through as before, along a chain of links too, and each link stays. A file
    that has a second name (a hard link) is written in its place, so both names keep one content. That one write
    is no swap, so it is not all or none: if it stops part-way the run puts back what the file had, and where it
    cannot it says that the file may be cut short, and does not say that nothing was written.
  - A run that is told to stop (Ctrl-C, `kill`) while its files are being put in place finishes that first, which
    takes milliseconds, and stops then. A run that is killed outright can leave
    `<file>.tmp-<machine>-<pid>-<random>` files beside the set: a later run on the same machine takes away those of
    its own files whose run is gone, once they are a minute old, and no other file. One that a run on another
    machine or in another container left in a shared folder stays, as its run may still be going: delete it by hand.
- `tokens` no longer warns that a font family "contains CSS-structural characters; escaped for safety" when it only
  put the name in quotes, as for `a(b`, written `"a(b", sans-serif`. The files were right and do not change. A family
  that is rewritten (a backslash or a line break in the name, an open quote) is still reported.
- **Pages with code now capture on a Mac, with the code text in Courier New.** `capture-page` wrote a `<pre>`, a
  `<code>`, a `<kbd>` or a plain `<textarea>` in Courier, the font a Mac draws the generic `monospace` family with.
  Figma does not offer Courier there although it is installed, so `figma_write` refused the whole screen and there was
  no font to install. Text that asks for `monospace` alone is now written in Courier New, which has the same letter
  widths, so its lines break as on the page; its strokes are lighter. The same holds where the page names a font
  before `monospace` that the browser lacks. The rule that a font is never swapped protects a font the page names, and
  `monospace` names none.
  - Each such text is counted under `approximated` as `generic-font`, with sample paths, and the report's `notes` say
    which font stands for which. If the file has no Courier New, that is the font to enable.
  - Weights 600 and more are Bold and lighter ones Regular, the two faces Courier New has; before, weight 500 asked
    for a `Courier Medium` that does not exist. Slanted text is Italic. Where the page leaves the line height to the
    font, the text gets the line height the browser drew, as Courier New's own lines are higher.
  - A page that names Courier itself is not changed: it is written in Courier, and Figma still refuses it. The
    report's `notes` now say so before the write, and to name a font Figma has (or `monospace` alone) in the page's CSS.
  - `capture-page --verify` compares such text as Courier New and passes; it lists the look of that text as not
    compared.
  - An element's font is read from its own characters. Where all the words in a list item or a paragraph are code (or
    in any other font family than the element's), `capture-page` took the element's font from those words: the item's
    marker was written in the code's font, on a Mac in the Courier that Figma refuses, and the notes said the page
    names Courier itself when it names no font. The marker is now in the item's font, as the browser draws it, and
    that note comes only for a text that is written in a Courier the page names. This changes the marker's font on
    every platform, for such items only. A marker the page gives a font of its own (`li::marker`) is written in that
    font there, as before. `capture-page --verify` reads the marker's font as the capture does, so such a list
    passes also where the first font its CSS names is not on the machine.
  - Pages that name fonts the browser has are written exactly as before.
- The plugin window no longer offers Cancel while an agent's edits are being applied. A write cannot be stopped partway,
  and clicking it made the window say "Export cancelled — nothing was delivered." although the edits were in the file.
  The window now keeps saying what the write did. Update the Figma plugin.
- Clicking Cancel in the plugin window just as an export ends no longer stops the next one waiting. The click now names
  the run the window was showing, and is refused if that run has ended.
- A `dtwin serve` that is busy for more than 1.5 seconds no longer counts as stopped. `dtwin --stop` said "no daemon is
  running" and exited 0 while it ran on, and other commands tried to open a bridge of their own on its port. They now
  wait up to 10 seconds for its answer. If none comes, `--stop`, `--serve` and `--daemon-status` say so and exit 1, and
  `dtwin doctor` no longer reports "none running".
- Two Claude Code sessions that start at the same moment no longer collide with "port in use". The one that finds the
  port taken looks for the other's bridge for up to 3 seconds and shares it. A port held by another program is still an
  error.
- On macOS, an MCP server started without `TMPDIR` (many MCP clients pass on only a few variables) now finds the
  `dtwin serve` a terminal started. When the port is in use and no daemon is found, the error now says which socket was
  looked for, and that a different `TMPDIR` or `XDG_RUNTIME_DIR` hides one.
- The audit no longer misses three kinds of hard-to-read text:
  - Semi Bold and Demi Bold text of 18.66 to 24px was judged as large bold text, so a contrast of 3:1 was enough. WCAG
    counts text of that size as large only when it is bold (700 or more), so it now needs 4.5:1. A variable font goes by
    its weight number, not by its style name. Bold and heavier text still needs 3:1.
  - A text in one colour with parts of different sizes is judged at its strictest part, not at its first. `#888888` on
    white with a 32px part and a 14px part is now reported, and the message quotes the small part.
  - A whole text painted with a gradient or an image gets "check by eye" (`contrast-manual`), as a part painted that way
    already did. Several solid colours on top of each other are measured as the one colour they make.
- Cross-check judges the token pair of a text with one variable in several sizes at its strictest part, as the audit does,
  not at its first (`token-pair-contrast`). A 14px part after a 32px one in a colour that is 3.6:1 on its background is
  now reported. A small space or see-through part before large text no longer makes it ask for 4.5:1.
- Cross-check no longer lists a token pair for a text that draws nothing: one of only spaces, a fully transparent one, or
  one in a layer at opacity 0 (`token-pair-contrast`, `derived-mode-contrast`). The audit already left these out. Text
  that shows, however faint, keeps its pair, and so does text that a variable hides only in the mode drawn.
- `verify-screen` reads the white space at the ends of a text, and of its lines, as it is drawn:
  - A text that ends or starts with a no-break space no longer gets a low `text (invisible character)` row when the page has the
    same one (#517). Nor does one with a no-break space between its words. The no-break and wide spaces a page has at the ends
    of a text no longer count as part of its letters, so they give no false `x` or `width` row.
  - A page that indents only the first line of a text gets a row (#524), by spaces (low `text`) or by a `text-indent` or a padding
    (medium, a new field `line starts`). So does a line of a centred or right-aligned text that spaces after it move, and a text
    of several lines with another `text-align`.
  - Spaces of a centred or right-aligned text are judged by what they do in Figma: those a line starts with, those before a line break, and no-break and wide ones where a
    row wraps all take room; plain ones where a row wraps, or at the end of the whole text, do not. A page without them gets a row, and one that has them no false `x` or `width` row.
  - Em spaces with no room at the end of a row start the next row in Figma. A page where they do not gets a `line starts` row.
  - What was not measured in Figma is listed under `unverifiable`, with the reason, where only that decides: how wide it draws other wide spaces, or any in another font than Arial,
    spaces at the ends of Arabic lines, and no-break or wide spaces that do not fit in their row.
  - Words that are in the page but that nobody can see get a high `text` row that quotes them: a later block or line that is cut off, clipped,
    visually hidden, transparent or not drawn. One that something inside the text fades gets a medium `opacity of 'two'` row.
    Words that a frame around the text cuts off in the design too get none, and a part with a see-through colour in the design may be made with an `opacity`.
  - A text that hugs its words, with a line of only spaces that is the widest, no longer gets false `width` and `x` rows on the right page.
  - A text that starts or ends with an em space or a thin space, wraps after em spaces or has a line of nothing else no longer gets false `x` and `width` rows on the right page.
    A page without the space before a word gets one `x` row, with where the letters should start.
  - List items are compared with the list spacing, not the paragraph spacing, and an item further in than the others gets a medium
    `line starts` row.
  - A page that makes the room of the design's spaces another way, with a padding, a margin or a `text-indent`, gets no false `text` row, and
    a paragraph with its own indent in Figma no false `x` row. A tab the page keeps is no difference where it is as wide as a space, as in Figma; else it is listed under `unverifiable`.
  - A centred or right-aligned text whose later line starts with spaces, built with a padding, gets no false `x` and `width` rows.
  - A line that wraps is judged row by row: the spaces before it are in its first row, those after it in its last. A page whose spaces
    fill a row of their own, or leave other room so that a right-aligned line wraps at other words, gets a low `text` row.
  - An empty line at the start or the end of a text that the page leaves out, or adds, is a low `text` row. Before, nothing said so.
    A padding or a margin as high makes up for it.
  - A text with line breaks that the page builds with blocks (`<p>`, `<div>`, list items) no longer gets a false `text` row. A block drawn
    below another is a line break like a `<br>`, and an empty line or a paragraph spacing can be a margin, a `gap` or an empty block as high.
    Blocks side by side and a break or block too many get a row. What is not read, such as a turned text in blocks, is listed under `unverifiable`.
  - A line that is higher or lower than the design's line height, empty lines and paragraph or list spacing put it gets a low `text` row,
    with blocks and with `<br>`: a later line with a line height of its own, a paragraph spacing left out or added. Before, nothing said so. An emoji or
    letters of another font in a text whose line height is left to the font give no row; what cannot be known there is listed under `unverifiable`.
  - A part of a text in another colour, size or weight than the design gives all of it gets a row (`color of 'two'`). Before, only the
    element's own were compared. Of more than five colours, sizes or weights, the last row is for all that are left and says how many.
  - A gap between two words made by a padding, a margin or a flex `gap` that is not as wide as the design's spaces gets a low `text` row, also
    on a line that is not the widest. One about as wide as a space passes, also with no space in the markup.
  - The width of such a text is that of all its blocks, not of the first. A list gets no false `x` or `width` row for its markers.
  - A text of more than 50,000 characters is not read line by line, and is listed under `unverifiable`.
  - A character without a width (U+200B, a soft hyphen) on one side only is a low row. It was a high one, a change of the copy.
  - A CSS `word-spacing` on the page is a low `word-spacing` row, as Figma has none. On a line that is not the widest, nothing said so.

  Run `verify-screen --expect` again to get the new rows.
- `verify-screen` no longer reports the size, width or colour of a text that is built right. These had a row:
  - A text in several sizes whose element holds a later part's words itself (`font-size`, `line-height`, `letter-spacing`; #546).
  - A text with a see-through colour that the page draws with `opacity`, or the other way round: on the text, on a part of it
    or on what is around it. An emoji is compared as Figma draws it: at full strength whatever the alpha of its colour in the
    export, and faded only by the opacity of a layer. A page that copies that colour fades it, and has a row. That holds for a
    character that is an emoji by itself (a bolt, a flag), also with the text-style selector (U+FE0E) after it, which is listed
    to check by eye too, as a browser may draw that one as a plain sign. A keycap is plain text, with the emoji selector and
    without, and is compared like a letter. A sign with an emoji form that is not an emoji by itself (a heart, a heavy tick, a play
    sign, and also a card suit, an arrow such as `↗`, `‼`, `ℹ`: about 200 characters, of which the first three were measured in
    Figma), with either selector or none, is drawn by the design's
    font where that has it and else as an emoji, which the export does not tell: in a see-through colour it is right as faint as
    that colour and not faded by it, and is listed to check by eye (`opacity (sign or emoji)`); its hue, any other alpha, an
    opacity, and the letters beside it are compared, and in a colour without alpha it is compared like a letter. `©`, `®` and `™`
    are in every text font and are always compared like letters.
  - A text that hugs its words, where Figma's box is a pixel wider than they need (#551), and any text with a letter spacing
    of more than about a pixel, which a browser adds after the last letter too. That also moved a centred or right-aligned text (`x`).
  - A text whose colour is set with `-webkit-text-fill-color`, or as a one-colour background cut to the letters.
  - On Linux, a text in a web font (`width`, `x`): the probe starts Chromium so that letters have the font's own widths, not
    whole pixels (#550). `capture-page` starts it so too.
  - A text with a sign its font does not hold (a star, an emoji), which each machine draws with another font: a `width` or `x` that
    only this can explain is listed to check by eye. Anything else that makes the text wider or narrower keeps its row, also
    the page's `::first-letter`, and any width on a page whose scripts replace what the probe measures this with.

  The width of a text, and where a centred or right-aligned one starts, is now listed to check by eye where nobody can say whether
  it is a difference. That is where the machine draws it with another font than the page names and other letters alone can make the
  difference (not a box it wraps in that is too narrow, a lost line break or another alignment, also of a text with a shadow), where only the whole-pixel letters of
  the machine's font hinting do, and where Figma's box may be the pixel too wide and the export does not say how wide the letters are.
  A page with a text that is not drawn with the design's font (the page does not load it and the machine has not got it, or it was still loading) does not pass: the
  verdict is `incomplete` and names the font. A text of only signs the font does not hold, and SF Pro drawn with macOS's own cut of it, do not count
  (the cut has to draw the letters: a web font of the page that draws any of the text beside the cut counts).
  A font whose name only begins like the designed one counts: `Kelp Mono` drawn with `Kelp` passed before, where the text wraps in a box of its own. A name that
  differs by a weight, a slant or "Variable" is still the same family. Each piece of a text in several is judged by the fonts of its own letters.

  It also compares each part of a text in several styles (size, weight, colour, family, line height, letter spacing), where it
  looked at one part only. A line that its parts and the element around them together make more than 2px higher or lower than
  designed has a `line-height` row, and letters filled with a gradient where the design has one colour are a `color` row. This can
  fail a screen that passed before. Letters that the page raises or lowers (`<sup>`, `<sub>`) are listed to check by eye, with how
  far, which alone does not keep a page from passing, and have a `line-height` row where their own line box makes the line higher or lower. Run `verify-screen --expect` again: with an expectation of an older version such a text is not
  judged, and the verdict is `incomplete` and says so.
- Cross-check no longer reports a border, fill or text nobody can see (#506). A control's border in a layer at opacity 0
  is no token pair (`token-pair-contrast`), nor is one whose paint is fully transparent or lies under an opaque one. The
  variables of what draws nothing no longer count as colours in another mode (`mixed-mode-bindings`): paints and layers at
  opacity 0, borders without a width, texts of only spaces. What shows, however faint, is reported as before, and what a
  variable hides only in the mode drawn still counts there. A border with several bound paints, which was never judged, now
  goes by the one on top, and a gradient of fully transparent colours no longer hides a pair, here or in the audit.
  Nor does the screen use a variable that only such paint binds: a value that differs from the design system's is a warning to confirm
  there, not a `token-name-collision` blocker, as on a hidden layer, unless the design system's value would make the paint show. It is
  not listed as missing (`token-absent-from-design-system`, `unresolvable-token`), and a text nobody can see adds no font or text style.
  For a fill or a border that is switched off in Figma, make an export from 0.3.1 again: it still names the variable.
- Large replies through a running `dtwin serve` or a shared MCP session no longer get slower with the square of their
  size. Sending 40 MB kept the daemon busy for about 2 seconds, and it answered nobody else meanwhile; now it takes about
  0.1 seconds.
- A mistyped `dtwin` command no longer starts a full pull into a folder of that name. `dtwin lst`, `dtwin lsit` and
  `dtwin LIST` suggest the command. A pasted Figma link or a bare node id points at `dtwin pull --node`. Extra words are
  refused instead of ignored. `dtwin my-dir` still pulls into `./my-dir`, and `./name` or an existing folder is always
  taken as one.
- A pasted link is read from the file it points at. The same id in another connected file was read instead when that
  file was the one connected or named. Now the linked file is picked, or the command is refused with both files named
  (`--node`, `--children`, `--screenshot`, and the MCP tools that take a link). A link from before a
  file was renamed is refused as well: pass the bare id, or name the file with `--client`.
- A file renamed while its plugin is connected goes by its new name within about a second, in `dtwin list clients`,
  `--client`, pasted links and messages. `dtwin serve` and the MCP server kept the old name for as long as the plugin
  stayed connected. Update the Figma plugin to get this.
- `dtwin list clients` and `figma_list_clients` show the page that is open now, within about a second of switching or
  renaming it. They kept the page that was open when the plugin connected. Update the Figma plugin to get this.
- When two plugin windows are refused, one no longer hides the other in the bridge's log. It wrote one line per 30
  seconds for all of them, so a window that kept retrying with an old token could hide another one's refusal. The
  limit now counts for each wrong token and each window, at most eight of either in 30 seconds.
- `dtwin init` no longer picks a React profile for Vue, Angular, Svelte or plain Node projects. It writes `profile: null`
  and says what it saw, so build-screen asks. In a project set up earlier, correct `profile` in `design/target.json`.
- `dtwin init --mcp` and `dtwin doctor` understand `${VAR}` in a `.mcp.json` entry. A working entry was reported as
  broken and replaced with this machine's paths.
- `FIGMA_EXPORT_DIR` now moves CLI pulls and screenshots too, and `dtwin doctor` reads the export there. **If you have it
  set, your next pull lands in that folder.**
- An older `dtwin` no longer replaces the Figma plugin a newer one installed. `dtwin plugin status` and `dtwin doctor`
  say the copy is newer.
- `dtwin outline` reads the files a `--page` or `--all-pages` pull writes, not only `--node` ones. The outline's first
  line shows the layer's real name instead of the file-name form.
- `dtwin doctor --wait N` waits for the plugin when `dtwin serve` or Claude Code's MCP server holds the bridge, too. It
  asked once and failed at once. Now it asks again every second, and ends as soon as a plugin connects, when the time is
  up, or when the daemon stops. Without `--wait` a running daemon is still asked only once.
- `dtwin doctor` explains every exit code 1: with no token the plugin check is a ✗, and when it could not run because the
  port is held, the last line says so.
- `dtwin init --dry-run` with no token says it would create one, not that it could not be saved.
- `--scale` (MCP: `scale`) takes at most 4. `Infinity` and `100` were accepted.
- A screenshot that fails says why. For a page id it says to pass a frame's id. Update the Figma plugin.
- `dtwin changes` (MCP: `figma_get_changes`) no longer lists a library's styles as created. Figma announces every one as
  it loads, which on a large file filled the feed with hundreds of entries seconds after the plugin started and could
  push real edits out of it. The file's own styles are listed as before. Update the Figma plugin.
- `dtwin changes` (MCP: `figma_get_changes`) no longer goes on listing a style as created after Undo removed it. Figma
  often sends no event for that, or a misleading one, so the plugin now checks the file's styles itself. A style that Redo brings back is
  listed again. Update the Figma plugin.
- A mistyped argument to an MCP tool is refused by name, before anything runs. `figma_write {ops, dry_run: true}` was
  applied for real, because the unknown argument was dropped; `figma_export_full {pages: […]}` exported the current page.
  A field no op has is refused too, `dryRun` inside an op included. `figma_write` also reads `ops` sent as a JSON string.
- A dry run reports variable names Figma refuses (with `.`, `{` or `}`, an empty part, or a part that starts with `$`) and negative widths, heights, font sizes and
  padding.
- The review card says what it left out. Update the Figma plugin and the CLI together:
  - A colour's opacity ("#3b82f6 → #3b82f6 at 50%") and the variable a value is bound to now. Long texts that start
    alike are shown where they differ.
  - How many layers a re-sent design removes.
  - "what uses it could not be read" when that is so, instead of "nothing uses it yet".
- `replaceWithInstance` keeps the replaced layer's hidden state, opacity and prototype links. It lists what it cannot
  keep: links to the layer, links on layers inside it, the flow it starts, a link that starts on drag.
- A write respects locked layers. A layer counts as locked when it, or a layer it is inside, is locked. Update the Figma
  plugin and the CLI together:
  - Changing a locked layer's text, colour, prototype links or any other value now always waits for your Apply, even with
    "Review each change first" clear. The card names the locked layers in its first line, and the dry run names them too.
  - Nothing new is put into a locked layer or section, and sending a screen or component again no longer adds, reorders or
    removes layers inside one.
  - Sending a screen again with a layer added or rebuilt moves none of the layers around it, locked or not.
    Two layers rebuilt and swapped take each other's places, so your own layer between them stays between them.
  - A change by rule (`patchWhere`) skips locked layers and says how many and which.
  - The card of a main component change says how many of the instances that follow are locked.
  - A layer you lock while the card is up, or while the write runs, is not changed unseen.
- Sending a component again keeps the property changes you made by hand. Before, it put every default back to the spec's
  and deleted the properties you had added. Update the Figma plugin and the CLI together.
  - A default or list of suggested components you changed stays unless the new spec changes it. So do a property you added
    and a name you gave one.
  - The reply and the dry run say what was kept. The review card says that too, and shows each default the write replaces
    and each property it deletes.
- `setReactions` on a layer that has a drag interaction is refused before anything runs, in the dry run too, since Figma would not let the
  plugin put the drag back.
- A batch that deletes two layers no longer fails with one already gone when you move one of them inside the other while
  it runs. It is refused before anything is deleted, and its other changes are put back. `replaceWithInstance` does the
  same. A layer the batch made or changed that you move into one about to go is no longer lost while the reply says
  it was made. Update the Figma plugin.
- Sending a design again no longer loses a layer you move, while the write runs, into a frame the new design drops. The
  write is refused before anything is removed. Before, a new or kept layer went with the
  frame while the reply said the write succeeded. Update the Figma plugin.
- Sending a design again no longer loses your edits on a layer you had moved into another of its frames. The write is
  refused before anything changes, and the error gives the move that puts the layer back. Before, the layer was built
  again from the design, with your words and colours gone and no warning. A moved layer with no edit the plugin can tell
  is still built again in its frame, and the reply now says so. Update the Figma plugin.
- Sending a design again no longer freezes the plugin when it has many unnamed frames nested in each other. The time
  doubled with every level. Now it grows with the number of layers. Update the Figma plugin.
- Sending a design again no longer takes many seconds to plan when one frame has hundreds of unnamed rows and all of them
  changed. In Figma, 498 rows of 200 characters with a word added to each now take 0.3 seconds to plan, and about 2.4 when
  every text is a new one. The same rows are matched as before. Update the Figma plugin.
- Sending a design again with hundreds of changed texts is applied about as fast as building them. In Figma, 498 texts of
  200 characters with a word added to each now take about 4 seconds in all instead of 14. The plugin loaded a font it
  already had again for every text. Clearing "Allow edits" partway still stops the write. Update the Figma plugin.
- `setText` on many texts is faster, and so is a copy whose texts are edited in the same call as a variable, or get a run
  with its own weight over their text style. In Figma, 498 texts now take about 2.7 seconds with `setText` instead of 6.7,
  and those copies about 4.8 instead of 8.7 and 6.3 instead of 10.8. The plugin loaded a font it already had again for
  every text. Update the Figma plugin.
- `createText` on many texts is faster. In Figma, 500 texts now take about 8 seconds instead of 30. The plugin loaded a
  font it already had again for every text. Clearing "Allow edits" partway still stops the write, and a missing font
  still fails with the same message. Update the Figma plugin.
- Sending a component set again with a variant column renamed, added or dropped now works. So does swapping two variants'
  values, or giving a variant the values of one that goes. The write was refused with "changed while the write was being
  applied" though nobody had edited the file. Variants keep their ids and instances follow. If the set has a variant the
  spec did not make, or a property renamed in Figma, that would not go with the new names, the write is refused before
  anything changes and says which one. Update the Figma plugin.
- Sending a design again no longer loses your edits on a layer that the design itself moves to another frame, or puts a
  new frame around. The write is refused, names the layer and says how to move it so that it keeps your edits. The layer
  is recognised by its `handle`, or, if it has none, by a spec that no other layer has. Update the Figma plugin.
- A pull no longer loses what earlier pulls into the same directory wrote:
  - A `--page` pull keeps the index rows of screens pulled with `--node` and of other pages. Before, their files stayed on
    disk but `pages/index.json` no longer listed them.
  - A `--page` pull keeps the canvas backgrounds (`pageSettings`) and Dev Mode measurements (`measurements`) of the pages
    it did not read, in `pages/index.json`. Each entry says when it was read (`exportedAt`) and from which file, and each
    page's own `index.json` has its page's. A page that is pulled again has only what that pull read: to keep its
    measurements, pull it with `--measurements` again. Update the Figma plugin and
    the CLI together. (#325)
  - `pageSettings` no longer lists a page only because its prototype background is the transparent one every new page has.
    A background bound to a variable is now listed even when its colour is a default. `#1e1e1e` stays listed: a file made
    in Figma's dark theme starts on it, and Figma reports a page set to it the same way. Update the Figma plugin. (#369)
  - Two pages whose names become the same directory (names in a non-Latin script, or names that differ only by case) each
    get their own, on later pulls too. Before, the second page's index replaced the first's.
  - Two pulls at once take turns writing, so neither loses index rows or variables.
  - A `variables.json` or index that is not valid JSON, such as one with merge conflict markers, is kept as
    `<file>.broken` and rebuilt from the files beside it, with a warning. Before, it was silently started again.
  - A pull of one page keeps the library variables that earlier pulls of the same file found.
- `variables.json` keeps every library brand (extended collection). Before, a pull of a screen that uses one brand dropped
  the values of the brand an earlier screen used, without a warning. Update the Figma plugin and the CLI together:
  - When a variable's base value changed, a brand that pull did not read keeps the values it overrides, and the modes it
    inherits follow the new base.
  - A brand deleted from the file is removed from `variables.json` and `design-system/tokens.json`, and the pull names it.
    A library brand is kept until a pull reads it again, since a pull cannot tell a deleted one from an unused one. An `--all-pages` pull still leaves only what it read in
    `design-system/tokens.json`.
  - `design-system/tokens.json` no longer keeps an unread brand's inherited values from before the base changed, or a
    variable a brand no longer holds.
- Two library brands (extended collections) with the same name are no longer mixed up in the generated tokens. Before,
  `tokens.dtcg.json` kept only one brand's values, and the resolver files and the native types of both brands held the same
  ones. The files are now told apart by the brand's key, and a warning names the two:
  - `tokens.dtcg.json` and the resolver call them `Brand (<key>)`, as an export's `resolvedModes` does. The resolver's
    files are `tokens/brand-<first 8 of the key>.<mode>.json`, and the native types `Brand<first 8 of the key>Tokens`
    (more of the key when two start alike).
  - A brand named like the collection it extends no longer puts its values into that collection's native type.
  - If your file has such brands, generate the tokens again: `--check` compares only the catalog, so it still calls the
    old files current. Files for brands with different names do not change.
- Two ordinary collections with the same name no longer get each other's tokens in the native files (`--native`). Each
  type now holds only its own collection's tokens, and a token name both have is no longer given a key suffix (`gap/a` is
  `gapA` in both, not `gapA_1a2b3c4d`). The type names are the same as before. If your file has such collections,
  generate the native file again and fix the code that used a suffixed name or read a token from the other type. In an
  older export, a token that does not say which collection it is from stays in both types.
- `tokens` no longer overwrites a `tokens.css`, a `theme.css` or a native file (`DesignTokens.swift`, `DesignTokens.kt`,
  `design_tokens.dart`, `designTokens.ts`) you wrote yourself. When a file it would replace has no `designtwin-source:`
  line, it writes nothing at all, names the file and exits 1. Generated files are still replaced, except those from
  before that line existed: move or delete such a file once. The JSON files it writes have no such line and are replaced
  as before.
- `tokens --native` no longer leaves half its output behind when `styles.text.json` or `styles.effect.json` beside the
  input cannot be read. It still names the file and exits 2, but now before it writes anything. A missing style file is
  fine, as before, and a run without `--native` does not read them.
- `tokens` with an output path that is a file, or that goes through one, says so and names that file, instead of ending
  in a stack trace. It still writes nothing and exits 1. A file named `tokens` in the output folder, where the set files
  go, is refused the same way; before, that run left three files behind. New and existing folders work as before. A `..`
  in the path is worked out first, so `notes.txt/../out` is `out`.
- `capture-page --verify` can pass a page with a form control on it. An `<input>`, `<select>` or `<textarea>` is now
  compared with the frame it was captured as (paint, border, corners, size), and the value or placeholder it shows with
  the text inside (words, font, colour, place, width). Before, those values were listed as not reported, so such a page
  was always incomplete. A control that differs is now a difference on its layer. The text of a turned or
  skewed control, whose place cannot be worked out, is no pass, and the report says so. The arrow of a `<select>` and the picture of a check box, slider or
  date field are listed as not checked. A design→code verify gives the same results as before.
- `capture-page --verify` passes a page that matches. These were reported as different or incomplete though nothing was
  wrong: a text that starts or ends with styled words, was drawn bolder than asked, or starts in another size (#515); a
  paragraph whose words say "placeholder" (#529); a page, or a `--root` screen, without a background (#520); content the page
  shows, loads or changes only when it is scrolled to (#324); text beside a block or an icon, the words in a painted
  box, a paragraph a float divides, a drop cap, and every list, for its markers (#539); a text cut off by an ellipsis or with emoji; pictures, drawings, and an inline element with a background or a padding.
  Capture the page again first: the page map now says which part of an element's words such a text is.
- `capture-page --verify` compares more. In a text with several styles, each part's colour, size, weight, slant, font,
  spacing, case and underline are compared; before, only the first part's colour was. A fill, a border, rounded corners or a
  picture the file has lost is a difference, as are a text moved up or down, a hidden or a turned layer, and so is one the page was given since; a page that shows more elements,
  shadows or gradients than when it was captured is no pass. A change of case is a difference. What it cannot compare
  is said beside the verdict, also on a pass (`NOT COMPARED — look at these by eye`): shadows, gradients, transforms and
  other things the capture could not write, and pictures.
- A captured `--root` element with no background gets the colour the page shows behind it, also when a section around it or
  a see-through colour gives it; before, it was the page's. A page with a background on both `<html>` and `<body>` gets
  `<html>`'s, as in the browser, and a page that is dark by its `color-scheme` alone is no longer white.
- A captured text whose words are all in inline elements, as a price in `<span>$12</span> <span>/month</span>`, keeps each
  part's own size and weight. Before, all of it was written in the first part's.
- A design→code verify measures a text with styled words whole when they are all the element says, instead of only the
  words outside its `<b>`, `<span>` or link (#515).
- `capture-page` writes what the browser draws in a form control and no text of the page holds: the dots of a password
  field, the options a list box (`<select multiple>`, or `size` over 1) shows with their groups' labels, the browser's own
  word on a submit or reset button without a value, and the arrow of a `<select>`, as a small picture that the select's words
  stop at. Before, all four were missing in Figma and the report did not say so. The options a list box is scrolled past are
  counted as skipped; a label or an arrow that cannot be read is counted as dropped. `capture-page --verify` compares the
  dots, options and labels with the page.
- `capture-page` draws form controls as the browser does, in five more ways. The report names what Figma cannot show:
  - A text field, a text area, a `<select>` or a list box the page gives no border, background or corners has the 1 px border
    and the slightly rounded corners the browser draws. A text field came out with 2 px and square corners.
  - A control that keeps the browser's own shaded border under a background, corners or `appearance` of the page's (a button
    with only a background colour) has that border in the mean of its light and dark sides. A button's was black. A stroke in
    Figma has one colour and no dashes here, so the report now counts every border drawn in another style than solid, or in
    several colours, as approximated, on any element.
  - The words of a control stand where the browser draws them. In a `<select>` they were 4 px off, in a right-aligned number
    field 11 px, in a list box about 1 px down, and a `text-indent` was lost. `capture-page --verify` now checks their place
    too, where it said it could not. Words longer than their field start at its edge; Figma ends them with "…" where the
    browser cuts them, and the report says so.
  - A placeholder is written in its own size, spacing, case and opacity, and one the page hides (a floating label's) is not
    written; it came out solid. The spaces inside a one-line field stay, a button's words on several lines stay on several,
    and a text area with `wrap="off"` is not wrapped.
  - A text area with no font of its own is written in the font it is drawn with. It asked Figma for a font called
    `monospace`, which no file has. (On a Mac that font is Courier, which Figma does not offer: it is written in Courier New, in the entry on pages with code above.) Its resize handle is there, as a small picture.
  - A `<meter>` or `<progress>` bar is captured, as a picture; it was missing, and nothing said so. A `<fieldset>` whose
    border makes room for its `<legend>` is counted as approximated.
- `capture-page` writes text hidden by CSS (`-webkit-text-security`, a masked account number for example) as the dots the
  browser draws, wherever it is. Outside a form field, its real characters reached the spec and Figma. They are now also kept
  out of a mapped component's properties, and out of the files `capture-page --verify` and the other verify checks write.
- A captured button (`<input type="submit">`, `button` or `reset`) as wide as its label shows the whole label in Figma. Its
  text box was as narrow as the browser's, a little less than Figma needs, so "Save" could show as "Sav".
- What a field hides never leaves the page. A field that shows dots by CSS (`-webkit-text-security`) was captured with its
  real characters, a password passed as a property to a mapped component went into the instance, and a verify report could
  hold a password in an element's selector or an accessibility snapshot. All of them now have dots.
- Two ordinary collections with the same name are no longer one set in `tokens.resolver.json`. Each is a set of its own,
  with its own modes and default, called `Spacing (<key>)` as same-named brands are, in
  `tokens/spacing-<first 8 of the key>.json` (more of the key when two start alike). Before, one could get the other's
  default, and an empty mode. `seedTokens` makes two collections from such a file. If your file has such collections,
  generate the tokens again; the old `tokens/spacing*.json` files are not removed. An older export, whose collections
  have no key, and collections with different names give the same files as before.
- The change report (`design-diff.ts`, used by `sync-design`) no longer says "Nothing changed" when one of two library
  brands with the same name changes. It compares such brands by key and names the one that changed, as in
  `Brand (key 1a2b3c4d…) / Sun: 5 → 6`. It also no longer lists a change when only the order of the two brands differs.
  Reports for brands with different names do not change.
- The change report prints a token value that only one side has as `Dark: 9 → —`, not `Dark: 9 → undefined`, when a mode
  or a brand's override was added or removed. A component or style that has no key or id shows `—` too.
- A pull says what it used to leave out: the plugin's own warnings, that a second Figma file's design system replaced the
  first one's, and which screens were deleted or renamed in Figma since an earlier pull (their files are kept). An MCP
  result carries the same lines in `wrote.warnings`.
- `capture-page` no longer loses, doubles or moves content without saying so:
  - A picture saved as a screenshot (an SVG, a canvas, a WebP or AVIF image) shows that element alone. Text over it is
    captured once, as text, and what lies behind it is left out: the picture is transparent where it draws nothing.
  - Content that does not show is left out: a collapsed box (`height: 0; overflow: hidden`), a closed `<details>`,
    `content-visibility: hidden`.
  - Text a button, a table cell or a grid centres stays where the page draws it, instead of moving to the top.
  - Text directly in a shadow root, or slotted into one, is captured.
  - The page is scrolled through once before it is read, so content it shows only when scrolled to is there. A page that
    grows while it is scrolled, or is too long to finish, is noted in the report.
  - List markers, a textarea's line breaks, every background image of an element and text cut off with an ellipsis are
    kept. Text that starts beside an inline icon and wraps no longer lands on the icon.
  - Text broken only by line breaks no longer wraps inside a word in Figma when a line fills its box exactly: it sizes to
    its content there. Text the page wraps keeps its width. Text beside a block keeps its `<br>`s too.
  - Text with an empty line in it is as tall as on the page and starts where the page starts it. Each empty line made it
    one line too short, and half a line too low.
  - Preformatted text (`white-space: pre`, `pre-wrap`, `pre-line`) keeps its line breaks when it stands beside a block or
    an icon, or when a part of it is hidden. It became one flowing paragraph.
    Beside an icon, its first line no longer moves onto the icon when the next line is slightly indented.
  - Preformatted text (`pre`, `pre-wrap`, `break-spaces`) keeps its indentation and its repeated spaces, so code samples and
    logs keep their shape. A tab becomes the spaces up to its next tab stop. Beside an icon, the lines below the first are
    a text of their own, at the line's edge. A line that wraps right after its indentation is counted, so what follows it
    is no longer one line too high, and Figma no longer breaks its longest line inside a word. `verify-probe` reads these spaces from the page too, so a design with them matches.
  - Text the page wraps beside a block or an icon breaks at the same words in Figma. Its box was only as wide as its widest
    line, so Figma, which can need slightly more for the same line, moved words down. The box now has the width the page
    gives the text, less a float or a neighbour beside it, and a fraction of a pixel more where a line fills it, in any
    alignment.
  - A paragraph beside a float gets the width the float leaves it. It had its full width, so in Figma its text covered the
    float and broke at other words. A one-line paragraph that is centred or at the right no longer lies on the float
    either.
  - Floats look in Figma as they do on the page. A float is no longer hidden by the background or border of a block that
    follows it. A text that goes on below a float, or runs beside floats of other heights, is written as one text for each
    width, so its lines break at the same words and none runs over the float. That holds for a float in the middle of the
    words, inside a link, moved by `position` or a transform, with a `shape-outside`, or made by `::before`; and for a drop
    cap made with `::first-letter`, which was lost. List markers stand beside the float too. The report counts what Figma
    cannot show: a justified line that ends the part beside a float (`justified-line`), a hyphen the page puts in there
    (`hyphen`), a float in columns or turned (`float-text`), and an order of layers Figma does not have (`float-order`).
  - A tab in preformatted text beside an icon or a float is as many spaces as fit in it on the page. It got too many.
  - Bold, slanted, underlined, coloured, bigger or smaller words inside a text keep their style in Figma. They came out in
    the style of the text around them, and beside a block or an icon the report did not say so. Words around a long bold
    phrase no longer turn bold. The report counts what is still lost: the height of a raised or lowered word (`<sup>`,
    `<sub>`), a gradient in a word, and the styles of a text with more than 500 differently styled parts. It also counts
    texts of several lines with a bigger word in one: Figma spaces such lines a little differently.
  - A flex container aligned to its end (`justify-content` or `align-items: flex-end`), or a reversed one with
    `flex-start`, no longer loses its auto-layout because Chromium 159 reports these values under new names (`flow-end`,
    `flow-start`). One that auto-layout cannot reproduce, such as a right-to-left row, still keeps its children at x/y.
  - A button the page gives no border, background or corners of its own has the thin grey border and the slightly rounded
    corners the browser draws. It came out with a 2 px black border and square corners. A border the page sets is written
    as before, and `capture-page --verify` compares such a button with what the browser draws.
  - A very long text right after a block or an icon, such as a log of thousands of lines, no longer takes the page read
    past `--timeout`, which exported nothing. An 8,500-line log that took over 30 seconds is read in about one. One that stays
    beside an icon through CSS columns is still slow.
  - The summary line says how much was skipped, dropped and approximated at each width.
- `figma_write` with `bind: true` no longer binds a text to a text style when some of its words (`runs`) are in another
  family, size, line height, spacing or case. Over the style those words lost it. Where some characters differ only in their
  spacing or line height, the other words get the style and those keep theirs. Update the Figma plugin.
- `figma_write` puts a new centred or right-aligned text that sizes to its content exactly where its spec says when it has
  a text style or styled words (`runs`). They change its width after it is placed, which moved it. Update the Figma plugin.
- `figma_write` keeps a centred or right-aligned text that sizes to its content where its spec says when the design is sent
  again with other words, another font or another text style. It moved as the text grew or shrank. The same goes for a
  copied text (`clone`) given new words, and for a component's text whose property has a new default. A text the designer
  moved by hand stays where they put it. Update the Figma plugin.
- `figma_write` keeps a middle- or bottom-aligned text of a fixed width (`autoResize: "height"`) where its spec says when
  other words, a font, a text style or a new width change how many lines it has. It moved up as it got more lines and down
  as it got fewer. The same goes for a new one with a text style or styled words, for a copied text given new words, and
  for a component's text whose property has a new default. One the designer moved up or down by hand grows from there.
  Update the Figma plugin.
- A component with two properties of one name (a variant `State` beside a text `State#4:0`) is handled in both directions
  when the component map has both keys. `capture-page` writes each value to its own property, and the drift check
  compares each with its own; both skipped the pair before. When the keys cannot tell the two apart, both still warn and
  leave the property out. A text, boolean or swap the map lists under a whole key (`State#4:0`) is now always written
  under that key, so it no longer lands on another property called `State`.
  The drift check warns when Figma's key for it has changed.
- The export no longer loses or mislabels these values. Update the Figma plugin and the CLI together, then pull again:
  - A gradient, image or stacked fill on part of a text is in `runs[].fills`. `font.color` is the fill on top, not the
    one at the bottom.
  - A rotated or skewed layer has its own width and height in `ownSize`.
  - Two variable collections, or two component properties, with one name no longer overwrite each other. The mode is
    written as `Name (key)`, the second property under its whole Figma key.
  - Prototype conditions name their variables, and `tokens.fills` leaves out hidden paints.
  - Library slot properties keep `preferredValues` and `slotSettings`, and inlined paths keep their fill rule.
  - A stroke lists each solid once, and a stroke of width 0 is left out. Gaps, padding, stroke widths and dashes are
    rounded.
  - An icon at 0% opacity (one that fades in, say) keeps its paths and no longer counts as a failed asset that blocks the
    audit.
  - `--motion` writes the frame's timeline once, not on every layer.
- `--node` with a page's id says it is a page and what to run instead. `dtwin list` includes text on a path and repeat
  groups, and says which other top-level layers it leaves out. A cancel during a screenshot no longer returns the picture.
- What you change by hand while Claude Code edits the file is kept:
  - **Put back** restores only what still is as the preview left it. Words you fixed, a colour, a child's width, a
    variable's value or anything else you changed meanwhile stays as you made it, and the window and Claude Code are told
    what was kept. The same goes for a write that fails partway.
  - **Apply** and **Preview on canvas** compare the file with the card first. If a value the write would overwrite changed
    while the card was up, or while the write was starting, nothing is applied: the card shows the new values, says what
    changed, and waits again.
  - Sending a keyed screen again with another font or font size changes the text in place, so your words, your colour and
    its id stay. A text that still has to be built anew takes over the words, colour and name you gave it, and the reply
    says so. When it cannot (you coloured part of a text and the new words leave that colour no place), the write is
    refused instead. A font you set by hand on such a text is not kept, and the reply says that too.
  - Removing one child of a keyed screen no longer rewrites or rebuilds its same-named or unnamed siblings. Children are
    recognised by what they hold, and by their order only when that is all there is. When that could put your edit on the
    wrong layer, the write is refused and says how to tell the layers apart.
- One layer Figma cannot read no longer stops the whole pull. Before, an instance of a component set with errors (two
  variants with the same values, say) failed the pull with a message that named no layer.
  - That instance is now exported without its `props`, marked `propsUnreadable`, and a warning gives its name and id.
  - Any other layer Figma fails on stays in the tree as a stub marked `unreadable`, with a warning. A `--node` pull of
    that layer alone still fails, now naming it, and leaves the files on disk as they were.
  - A partial export does not pass as a complete one. The audit blocks on each such layer, the diff lists it as unknown
    instead of removed, and the verify step stays incomplete until the layer is fixed and pulled again.

  Update the Figma plugin and the CLI together.
- The `hygiene` line that counts the variables from a published library no longer counts one that is not a library's: a
  variable the file uses that Figma lists neither as the file's own nor as a library's. Its row is still exported. Update
  the Figma plugin. (#385)
- The verify step raises fewer false alarms:
  - A layer with no tag of its own is no longer measured on an element tagged as another layer just because the words
    match (a redesigned table read against the old one's cells). It is listed as not measured, and the reason names
    that element.
  - In a table with `border-collapse: collapse`, the one line two cells share is compared as one line, whichever cell the
    design gave it to. A line neither cell has in the design, or a wrong outer edge, is still a finding. Beside a cell
    that is not in the design, it is listed as unverifiable.
  - An icon drawn from another exported file but turned by a CSS rotation or flip (a down arrow used as the up arrow) is
    listed as unverifiable, to check by eye, instead of a wrong icon.
  - A layer that fades or slides in with a CSS animation that keeps its last state (`forwards`, `both`) is measured as
    it ends. Before, it and everything in it was listed as not measured. A layer that fades out for good is now listed as
    not measured.
  - A table line is compared as one line also when the page or the design puts it on the row. A row border the design does
    not have is a finding, and so is one in a table with separate borders, where a row border is never drawn.
  - The start and width of a large title are compared with its letters' ink, not only its text box.
  - Preformatted text (`pre`, `pre-wrap`, `break-spaces`) that starts with spaces, alone or beside an icon, is measured from
    its letters, as the design's ink is. The spaces gave it a wrong width and x. A design text that itself starts with
    spaces is compared at its letters too, so a build with another indentation is now reported by its x. Run `--expect`
    again to get it. Lines that the page starts with the same spaces are the same text as the design's lines
    without them: their x is compared.
  - Preformatted text that ends with spaces, or that the page wraps after a space, is measured up to its last letter. The
    spaces gave it a wrong width. They still count where the page draws an underline under them, which Figma does not. A no-break space or a tab counts
    where a text that hugs its width ends with one, as in Figma. (#480)
  - Of several solid fills, the colour they show together is expected, not the bottom one. Run `--expect` again to get it.
  - An icon's colour is no longer read from a shape inside its `<mask>` or `<clipPath>`.
  - A stroke or fill the design has fully transparent (`#00000000`) matches a transparent one on the page.
- The behaviour checks no longer fail these: the other tabs and radios of a group (the arrow keys are tried), a focus ring
  on a field's wrapper, a dialog that moves focus within a second, an accordion inside a dialog, and a tooltip that takes
  the first Escape.
- The verify step no longer passes these differences:
  - A container that paints nothing itself but is built see-through, which fades everything in it.
  - Design values it does not compare are listed under "Excluded by method", to check by eye: shadows, blurs, gradient,
    image and stacked fills or strokes, dashed strokes, italics, underline and strikethrough. A missing shadow or a
    gradient built flat used to go unmentioned. Run `--expect` again to get the list.
  - A tagged layer under `opacity: 0`, or in a collapsed box (`height: 0; overflow: hidden`), is listed as not measured.
    One that is fading in or shows on scroll is waited for, and one the design does not show either is measured as
    before.
  - A web font whose file does not load is a `font-family` finding that names the font drawn instead. A font the page
    never declares and the machine lacks is listed once as unverifiable.
  - A wrong icon turned by less than 5° is a wrong icon again, not unverifiable.
  - A character that changes the copy ("25" built as "25%", "Name" as "Name:") is a high finding. An icon beside the
    words, such as a sort caret, stays low.
- The verify step no longer passes a see-through wrapper. A layer with nothing else to compare (a plain group, a gradient,
  an image) built at 50%, a faded element the page adds around a layer, and a group the design fades and the build does
  not are each one finding, however many layers they fade. The same opacity on a wrapper of the page's, or on each layer of
  a faded group, is no longer reported. Run `verify-screen --expect` again to get it.
- The verify step no longer passes an image or icon layer that the page builds hidden, for example at `opacity: 0`. It was
  listed as unverifiable; now it is listed as not measured, which blocks the pass. An image with no tagged element is still
  unverifiable, and one the design does not show either is not held against the page. Run `verify-screen --expect` again to get it.
- The verify step no longer passes the right icon or image when a CSS rotation or flip turns it (an up arrow drawn
  pointing down). It is listed as unverifiable, to check by eye.
- `verify-screen --compare` no longer reports changed code as `verified` from old measurements. The code is hashed when the
  screen is measured, and a file edited, added or removed since, or edited while the page was measured, makes the
  result `incomplete` with a message to measure again. A `measured.json` from an earlier version records no code, so
  measure those screens once more. For a file written by hand (native), send `--status --phase measuring` before the first
  capture.
- A flow of several screens checked as one (`verify-screen --expect a.json b.json`) can now read `verified`. Before,
  `verify-build --status` always said the design had changed. It now checks every screen the flow was built from, and
  names the one that changed or is missing. A screen of the flow that nothing was measured of makes the result
  `incomplete`, even when it has no layer to compare, and screens that share a node id are refused. For a flow checked with an earlier version, run `--expect`, measure and
  `--compare` once more.
- When the screens of a flow have a plan each, a file added to the plan `--compare` used, or edited, reopens the other
  plans straight away, not only after the next `--compare`.
- `verify-build --status` no longer says `verified` for a screen whose current export is missing. When the export index
  files the screen under a new file that is not on disk or cannot be read, the old export left beside it was judged
  instead. The screen, and any flow it is part of, is now `unverified`, with the missing file named and a message to pull
  it again.
- A screen is no longer judged by an older export when a newer one is on disk and only `pages/index.json` is out of date (a
  pull that was stopped, or an earlier copy of the file put back). When the page's own index is dated later, every
  command that looks a screen up uses it, and `verify-build` says that the plan names the old file. Prototype flow starts
  follow the same rule, and when a page was renamed, the pull dates decide, not the files' times.
- `resolve-screen` warns when the newest export of a screen is indexed but its file is missing or cannot be read. It
  printed an older export, or the path of the missing file, without a word, so a screen could be built from an old
  design. The warning is on stderr and names the file and the `dtwin pull` that brings it back. The printed row and the
  exit code are as before.
- `verify-screen --compare` run from the wrong folder no longer adds a note about `mapModule` paths that are fine in the
  right one.
- The verify step no longer reports a wrong placeholder colour on a date field. An `<input type="date">` (and other types
  that never show their placeholder) gave the colour of a filled-in value. It is listed as unverifiable instead.
- The verify step rates a colour that is at most 1 step out of 255 off in each channel (`#121319` built as `#121318`)
  as low instead of high. It stays listed. A bigger difference is rated as before.
- Updating a built screen after a design change no longer works from stale answers or misses changes:
  - Re-running the plan (`plan-skeleton --out`) asks again about a token once the hidden layer that used it is shown, and
    about an instance swapped for another component, which it names. An instance whose properties changed takes the module
    the component map gives for the new ones. Your own answers stay. A row an earlier version left on the old module is
    named in a warning.
  - `design-diff` reports renamed variables and collections, and changed scopes, code syntax and descriptions, instead of
    "Nothing changed". `variables.json` takes a variable's new name too; it used to keep the old one when the value was
    the same.
  - Moving a whole frame on the canvas is no longer a change, and icons are no longer listed as removed when one of the
    two pulls used `--no-assets`. A warning names them, since a redrawn one would not show. A
    layer pulled on its own from inside another frame gets a warning with its old and new position instead.
  - The layers inside an icon frame with no width or no height are no longer listed as removed, or as added, when one of
    the two pulls used `--no-assets`: that pull left them out. The same goes for a boolean group with no visible paint.
    Update the Figma plugin; the first diff against an older `--no-assets` pull still lists them as added.
  - The same goes for the layers inside an icon frame at 0% opacity (one that fades in on hover, say), or inside a layer
    at 0%: a `--no-assets` pull now has them, as a normal pull does. Icons that show, and hidden ones, are as they were.
- A pull no longer warns that vectors at 0% opacity "fell back to raw geometry" (#486). Figma gives no SVG for a layer
  that does not show, its own 0% or that of a layer above it, so nothing failed there. The pull now says them in an
  `info` line of their own and counts them in `manifest.assetsGeometryFaded`, and the warning counts and names only
  vectors that show and still gave no SVG. Before, a few transparent ones could fill the warning's five names and hide a
  real one. A whole-page pull prints both lines too; it printed neither. A layer pulled on its own that is at 0%, or
  under a layer at 0%, gets a warning that its reference picture may be blank. **Update the Figma plugin.** With an
  export from the older plugin, the vectors under a 0% layer in the pull are taken out of the warning; those under a 0%
  layer above the pulled one cannot be told apart there, so pull again.
- An older export of a screen is no longer read as its current design after the newer one's file is lost (#376).
  - A `--page` pull used to drop the index row of a screen whose file was not on disk. When an older export of the same
    screen was still on disk (the page or the layer was renamed between two pulls), nothing said any more that a newer
    one had existed, and `verify-build` and `resolve-screen` took the older file. The row now stays while an older
    export of the screen is on disk, and the pull names both files on a `MISSING:` line. It goes once the screen is
    pulled again or the older file is deleted too. A screen whose only export was deleted still leaves the index.
  - The same happened without a `--page` pull when the newer page's whole directory was deleted: the next `--node`
    pull of any other screen wrote the older row into `pages/index.json` as the screen's export. The newer row now
    stays there, and a `--node` pull prints the `MISSING:` line too.
  - An older row with no date (written by dtwin 0.3.1 or earlier) used to count as the later pull, so the missing
    newer row was dropped beside it, and a readable newer export listed only in its page's index was passed over. It
    counts as the older one now. A command handed the older file by its path (`dtwin outline`, `plan-skeleton`,
    `audit`, `cross-check`, `verify-screen --expect`, `design-diff`) now warns that a newer export of the screen
    is indexed and missing; it used to read the file without a word. A missing row that has no date itself still
    goes with its file: which export is the older cannot be told, and the pull says so on an `UNDATED:` line when another export of the screen is on disk.
    A `--node` pull of another screen says it too, once, and takes the row out of its page's index as a `--page` pull does.
  - A pull that stopped before it wrote the indexes leaves a file that is the screen's current export. Beside the row
    of a missing export dated earlier, a `--node` pull now takes that row out without a line, as a `--page` pull does;
    it used to keep the row, and `verify-build` and `resolve-screen` then named the missing file.
  - A plan that names its screen by `nodeId` alone is now told which file is missing or cannot be read, and to pull the
    screen again. Before, `verify-build` said only that it could not find the plan's export.
- A prototype background set to white or light grey is now listed in `pageSettings` (#391). It was left out with the
  canvas's light defaults, but an unset prototype background is black at 0% opacity, so these were set by somebody. Only
  the unset one is left out now. A screen pulled on its own (`--node`, a selection) now records its page's canvas and
  prototype background too, as `pageSettings` in its own file, when one of them is not a default; before, only a
  whole-page pull kept them. **Update the Figma plugin.** If every page of an older file reports the same prototype
  background that nobody set, each is listed: nothing Figma returns tells it from one that was set.
- A layer pulled on its own now records what holds it in the file (#331): `parent` on the export's root, with the
  holder's id, type and name. `design-diff` uses it:
  - A move on the page, in a section or of a variant in its component set is no change, also for a rotated layer, and
    no longer gets a warning. Neither does a move that the holder's auto layout made.
  - A move inside a frame that was not pulled is listed as a change of `x`/`y`. It was only a warning, and it was missed
    when that frame sat at the page's origin.
  - A layer taken into another frame, or out of one, is listed as a change of `parent`. A layer above it going to 0%
    opacity is listed too. So is a frame that starts or stops placing the layer by auto layout (`parent.auto`), and
    the layer's place in that frame's order (`parent.index`): a reorder there is a change, a move its neighbours
    caused is not.
  - A whole-page export's file of a layer and a later pull of that layer alone compare clean when nothing changed:
    the two files have different envelopes, and only what both record is compared. A warning says so when the pull
    records its page's backgrounds: the whole-page export keeps those in `pages/index.json`, so they are not compared.
    A layer that the later pull found inside a frame is listed with the page's canvas as its earlier `parent`.
  - `pageSettings` showing up in a screen's export for the first time is not listed as a change when the other export
    is from before it was recorded. A warning says that it cannot be told there.
  - An export from before this has no `parent`. It is still read and compared, and the warning about the moved layer now
    says which export lacks the record, so the move cannot be judged there. Pulls from now on have it.
  - In a whole-page export, a frame moved inside its section is no longer listed as changed.
- `design-diff` no longer lists the layers of an icon as removed, or as added, when the icon is one file in one export
  and its layers in the other. That happens when an icon goes to 0% opacity or back, gets or loses its width or height,
  is renamed so that it reads as an icon, or grows past icon size. The icon's own line now says that its layers are in
  its file. Whether one of them was really deleted cannot be told from the two exports, and the line says so.
  A text is the exception: an icon with a text in it is never one file, so a text that is gone from such a frame is
  listed as removed, and one that is new as added. An auto layout on such a frame is named with the note that the
  one-file side does not record it. A frame with an image fill on both sides, against a `--no-assets` pull that has
  it as one leaf, is decided by what the two exports show. When it changed name or size, came back from 0% opacity or
  held a text, it may be one graphic now: its layers are not listed as removed, and its line says to pull both sides
  without `--no-assets` to tell. With none of those it is read as a frame with no layers left: each is listed as
  removed, and a warning says on what that rests and how to confirm it.
- `variables.json` no longer keeps a `hygiene` warning about a variable after you fix or rename it and pull again. A
  warning about something that pull did not read stays: another screen's variable, or a library brand whose values are still in the file.
- `variables.json` has one `hygiene` line for how many of its variables come from a published library, with the count of
  the whole file. Before, it kept the counts of the single screens. The next pull corrects a file that already has them.
- The plugin window no longer stays on "Exporting…" after a pull from the CLI or an agent. It says the export finished,
  or that it failed.
- `figma_write` reads token and spec files more carefully:
  - A JSON token file (`seedTokens`) or spec (`treeFile`) saved with a UTF-8 byte order mark is read. It was refused as
    invalid JSON.
  - A CSS token file with very long white space, or very many comments, inside a value no longer takes minutes to read.
  - An sRGB colour with a component outside 0 to 1 (`[255, 0, 0]`, say) is listed in `unmapped` with the reason, as one
    with such an alpha already was. It was seeded as another colour without a word. A rounding error past 0 or 1 is
    still read.
  - A CSS `color(srgb …)` with a channel outside 0 to 1 (`color(srgb 1.2 0 0)`) is listed in `partly` as clipped, as an
    `oklch()` or `oklab()` colour outside sRGB already was. It was clipped without a word.
  - A very long dimension written as a string (thousands of digits or spaces) in a JSON token file, and a CSS value with
    thousands of escaped quotes, no longer take seconds to read.
- `dtwin seed` reads Code Connect batch files (`*.figma.batch.json`), in both forms Figma documents. Before, it skipped them
  without a word. It also warns about what it could not use: a batch file or entry that is broken, another Code Connect
  file it could not understand, and a mapping it left out (no component name, or a name another component has).
- `dtwin seed` no longer replaces a `components.json` it cannot read (a merge conflict's markers, a trailing comma, a list
  instead of an object), which lost every `import` and `props` written by hand. It says why, writes nothing and exits 2.
  The same goes for a file that is not UTF-8. A run about to write also stops when you saved the file while it was
  scanning. A file saved with a UTF-8 byte order mark is read now; it was replaced too.
- `dtwin seed` no longer ends in a stack trace when a component's entry in `components.json` is text instead of an object,
  such as `"Button": "src/Button.tsx"`. It names each such entry, says what it expects, writes nothing and exits 2. The same
  goes for a number, a list, `true`, `false` and empty text; some of those were replaced, or reported as filled when
  nothing was. `null` is still filled in, and an entry no Code Connect file maps is still left alone.
- The build check that runs when a screen build stops is no longer skipped when the session's shell is in a subfolder of
  the project, or outside it. `verify-build --status` finds the plans from a subfolder too.
- Docs that no longer matched the code: ARCHITECTURE.md gives the right number of `figma_write` ops (19, and `seedTokens`),
  and the MCP options in `bridge/README.md` include `fallbacks`. A test now checks both against the MCP server.
- The visual-verifier's guard reads more of what a shell command runs:
  - A pattern kill or an install inside `if`, `while`, `until`, `{ … }`, a function, or after `!` is refused.
  - So is a kill through a variable: `PIDS=$(pgrep -f vite); kill $PIDS`, a `for` or `while read` loop over found
    processes, or `K=pkill; $K node`. A PID the verifier recorded itself (`kill $DEV_PID`) is allowed as before.
  - `command -v yarn` is no longer refused, since it only looks the program up. Neither are `kill -0`, which only asks
    whether a process runs, `pkill -P $DEV_PID`, and `kill -- -$(ps -o pgid= -p $DEV_PID)`.
- `hsl()` and `hsla()` are read as colours, in the comma and the space syntax, with any angle unit, `none` and alpha (#291):
  - A hard-coded `hsl(0 100% 50%)` whose value the plan resolved to a token now blocks the build check, as
    `rgb(255 0 0)` already did. `hsl(var(--x))` and a token's own definition line do not.
  - A code token written in `hsl()` joins the Figma token of the same value in the plan.
  - `seedTokens` rounds an `hsl()` channel halfway between two steps up, as browsers do. `hsl(0 75% 40%)` is `#b31a1a`;
    it was `#b31919`.
- The build check finds raw colours it used to pass, where the plan resolved the colour to a token (#405):
  - A token's definition no longer hides another spelling of its colour. With `--brand: #ff0000` in a token file,
    `rgb(255 0 0)` or `#FF0000` in a component now blocks. Each spelling is reported on its own, so one that must stay
    needs its own `allowedLiterals` entry, unless the entry's value is the plan row's.
  - Tailwind's underscores are read as spaces: `bg-[rgb(255_0_0)]`, `bg-[linear-gradient(#ff0000_0%,…)]`.
  - `oklch()`, `oklab()` and `color(srgb …)` are looked for. The hue of `oklch()` can have an angle unit (`29deg`),
    here and wherever a CSS colour is read; a percentage hue, which CSS does not allow, is no longer read.
  - A colour function written over several lines is found.
  - A call to another function, such as `custom-hsl(…)` or `my_rgb(…)`, is no longer taken for a colour, nor is an HTML
    character such as `&#169;`, a fragment (`url(#fade)`), a bit mask (`n & 0xffffff`) or a colour in an `@supports`
    condition.
  - More ways to define a token are recognised: a quoted key that starts its line (`'brand-600':
    '#ff0000'`), a top-level Sass or Less variable, a custom property in a `style` attribute or a Tailwind class, a value
    on the line below its name, and `light-dark(…)`.
- The build check reads two rare spellings right (#420): a raw colour passed to a Sass or Less mixin, or a parameter's
  default, on a line with no indentation (`$brand-600: #ff0000` inside `@include btn(…)`) is a use, not the token's definition, and a long comment
  in an `@supports` condition no longer makes a colour after it block the build.
- Docs that no longer matched the code: `dtwin doctor` asks Claude Code's MCP server about the plugin when it can reach
  it, a custom stack profile goes in `design/profile.md` with its name in `design/target.json`, text styles and shadows
  are left out of the generated CSS and Tailwind files while a native file has those its platform can hold, and the
  README's command table lists `dtwin changes` and `dtwin outline`.
- The audit and cross-check no longer report these problems that are not there, and find some they missed:
  - A screen that uses the right variable is no longer blocked by a `token-name-collision` because the design system has
    another variable of the same name. A value none of them has is still a blocker.
  - `foreign-token-library` looks at the collections of this screen, not at those of every screen pulled so far.
  - A token bound in a list, on part of a text, or on an effect, gradient, layout grid or component property counts as
    used. A collision on one is now a blocker, where it was a warning.
  - Contrast takes layer opacity into account, for text and for a control's border: black text at 40% is reported, and a
    10% overlay is no longer read as a solid one. Text in a disabled variant is exempt, as WCAG has it.
  - A layer named "Placeholder" is not a loading state, and "1,500 customers" is not an error state.
- Re-running a release from the start no longer fails because its GitHub Release already exists, so Homebrew gets the
  new version. The release's notes are left as they are. Any other failure still stops the run.
- `bun run release:bump` refuses a version npm would only refuse at the end of a release, like `0.4.0-1`, before it
  changes any file.
- A text in several colours is no longer judged by its first colour alone:
  - The audit measures the contrast of each part and quotes the ones that fail. It says "check by eye" for a part painted
    with a gradient or an image.
  - Cross-check judges the variable of each colour on its background, and counts the variables of every part, gradient
    stops included, when it looks for colours bound in different modes.
  - Verify lists the later parts' colours as not compared (`run colours`), so you know to check them by eye. It reads the
    first part's colour where those words are: `<p><b>Total</b> due</p>` with the right colours is no longer reported.
- A text token can no longer break `tokens.css`. An unclosed `[` took the rest of its block with it, and a bare `!`
  ("Save!") lost the token or marked it `!important`. Both are now written as CSS escapes, with the warning other escaped
  values get. That warning now names every mode it is about, and the brand. Balanced values such as `[full-start] 1fr`,
  and a `!` or an apostrophe inside quotes, stay as they are.
- A text token with a malformed `var()`, such as `var()`, `var(x)` or `var(-->)`, is no longer missing in the browser. It
  is written as CSS escapes, with the same warning. So is a bare `!` in a fallback (`var(--x, a!b)`), which lost the token
  too. A well-formed `var(--x)` or `var(--x, fallback)` stays as it is.
- The same now goes for a malformed `env()`, `attr()`, `if()` or custom function call (`env()`, `attr(1)`, `if(x)`,
  `--foo(a,)`): the text token is written as CSS escapes with a warning, where the browser dropped it without one. Only
  the `!` is escaped where that is all that is wrong (`--foo(a!)`). Well-formed calls stay as they are.
- A text token `#123` stays text. `tokens.dtcg.json` and the resolver files held a colour object under
  `$type: "string"`, and `tokens.css` spelled it `#112233`. Colour variables are written as before.
- A token named `fallthrough` is called `fallthroughToken` in the native files. It is a Swift keyword, so
  `DesignTokens.swift` did not compile. The Compose, Flutter and React Native files use the same name.
- `drift-lint` (and MCP `design_drift_lint`) checks the `when` of each `variantOverrides` entry. A property or an option
  there that Figma no longer has is now an error: such an override never holds, so its instances silently got the
  entry's own code component. Where the catalog has no option list it is a warning.
- A text whose parts a plugin (`figma_write` too) recoloured one by one exports the paint it shows. Figma keeps the
  text's earlier colour, gradient or image on the layer, and the export wrote that as the layer's `fills`,
  `tokens.fills` and `styles.fill` beside the right `runs`. So the outline showed the old colour, cross-check could judge
  the old variable, and the audit could count a raw colour as bound. When the parts differ, the layer has no `fills`
  and no `tokens.fills`, also when one part is still bound: read `runs`. A run in one colour now names its variable in
  `runs[].tokens.fills`, where the export had left it out, so cross-check can judge each part's variable. `--fallbacks`
  goes by the paint that shows too. Update the Figma plugin, then pull again.
- Writes go by the paint such a text shows as well. A `patchWhere` by `fill` or `variable` matched it by the colour or
  variable it had before, and missed it by the one it shows. A keyed re-send did not see the new colour as a hand edit,
  so a text it had to build anew got the spec's colour or the old one back, with no warning. The review card gave the
  old colour as the one being replaced, and `tokens: {fills: null}` painted the old colour back on. A text in several
  colours matches a `variable` rule only when a part of it shows that variable. A text built anew with the
  same words also keeps the paint style of each part when the parts look the same, and a write that is put back brings
  back the opacity of a colour bound to a variable. Update the Figma plugin.
- Cross-check judges the variable of each part of a text that looks one colour. Two variables that are equal in the mode
  drawn were read as one text, so `derived-mode-contrast` said nothing when one of them fails in a mode nobody drew. And a
  variable hidden under an opaque solid is no longer reported as a failing pair, also in a text with a single format: the
  variable on top is judged instead. Pull again with the updated Figma plugin, so that each part names its variable.
- `dtwin serve` names the port it holds when it says how long it stays up. It said 8787 with `FIGMA_BRIDGE_PORT` set to
  another port too. `dtwin init --mcp` goes by `FIGMA_BRIDGE_PORT` as well, and says that Claude Code has to be started
  with it for the MCP server to use that port.
- `dtwin` commands and MCP sessions no longer fail because another one is running. A command, `dtwin serve` or a session
  that started at the same moment as another exited with "port in use", and so did everything started while a plain
  `dtwin pull` ran. Now the first one holds the connection and the others use it (#489).
  - When the one that holds it ends, or is killed, the others go on: a read that was running is sent again, and the next
    command waits for the open files to reconnect instead of reporting that nothing is connected. A `figma_write` that was
    running is not sent again, and its error says to look at the file first.
  - `dtwin serve` with a connection already up exits 0 and says that there is nothing to start. It was an error before.
  - `dtwin stop` leaves a running `dtwin` command alone, and names a connection on another port. For a connection that an
    MCP session holds it no longer says "daemon stopped": it says that the session connects again when it needs to. It
    also says when a change to a file, or a read, was still running and was cut off.
  - A terminal and an MCP server with different `TMPDIR` or `XDG_RUNTIME_DIR` values find each other when both use the
    saved token.
- With two connections on two ports (`FIGMA_BRIDGE_PORT`), every open file is found from every command and session that
  uses the same bridge token. Before, each saw only the files on its own port, and a command without `--client` went to
  the one it saw. It is now refused with the full list when several files are open (#314).
  - A command goes to the file it was meant for or is refused, also when a connection ends, is replaced or stops answering.
    While a file may be open that the list cannot show, a command that does not name its file is refused, and the message
    and the listing say why. Opening the plugin again is enough to go on, unless two files have the same name or the
    session could not check the connection in the last 5 seconds before it ended (it was suspended, the connection did
    not answer, or an older dtwin held it). Then use the id from the listing, or wait 3 minutes 10 seconds.
  - One case is not noticed: a different file with the same name as the missing one, whose plugin is opened while that one
    is missing or in the 5 seconds before, is taken for it. With files that share a name, use the id or the fileKey.
  - The ids in a listing (`c482136001`, before `c1`) are new for every connection, so an old one is refused and never
    reaches another file. In scripts use the file name or the fileKey.
  - The files of a connection with another token, or of an older dtwin on another port, are not used. The listing,
    `dtwin doctor` and `dtwin status` name that connection and say what to do. Two sessions with different tokens each
    keep working with their own file. On Windows a connection with another token cannot be found, so it is not named, and
    the files of an older dtwin with the same token are used.
- When another program holds port 8787, the error says so at once and names the ports to use instead. If dtwin is already
  connected on another port, commands use that connection.
- `capture-page` keeps the spacing, indents and sizes of a page's text, and its lines break at the same words. Update the
  Figma plugin and the CLI together: an older plugin refuses a captured text with an indent.
  - `word-spacing`, and the padding, margin and border of inline elements (`<code>`, `<kbd>`, a link), take their room in
    Figma. So does a word that does not show, and words that run the other way (a name in Hebrew text). A centred line with
    a padded word in it stands where the page has it, and a line that starts with one starts as far in. Where nothing else
    can hold that room (before a padded word that starts a line the page wrapped, after one that ends a centred text of
    several lines), the text gets one character without width, U+2060. `verify-screen` compares without it.
  - The background, border and corners of words inside a text (a `<code>` chip, a `<mark>` highlight) are drawn, as a layer
    behind the words for each line they are on. They were left out. The text stays one text; when its words or width change
    later, those layers stay where they are. A gradient, picture or shadow there is still only counted (`inline-paint`).
    A page with too many layers for one spec gets as many of these as fit, and the report counts the rest (`inline-box`).
  - Words in an inline element with `opacity` are as faint as on the page.
  - Text in CSS columns is a text for each column, where the page has it. It was one text over the whole width.
  - The first line of a list item whose bullet is inside it starts after the bullet, also when it is centred or right to left.
  - `text-indent` is kept. A hanging indent, or one in centred or right-aligned text, makes the first line a text of its own.
  - `::first-letter`, `::first-line` and `initial-letter` are written in their own style.
  - Text under CSS `zoom`, or an even `scale`, has the size the page draws. So do its line height, spacing, padding and
    borders. The report counts an uneven scale, a turn and a skew (`transform`), also when they are set by the `scale` or
    `rotate` property.
  - Plain text beside a longer bold block no longer turns bold.
  - Text with `text-wrap: balance` or `pretty`, and text the page hyphenates, breaks where the page breaks it. The hyphen
    the page draws there is written too.
  - Centred or right-aligned text with letter spacing is no longer half that spacing, or all of it, off.
  - Text that just fills its box no longer breaks inside a word, also in a row or column, and centred, at the right or
    justified. Figma can need up to a pixel more for a line than the browser, more for a very long one. The text gets that
    room and stays where it is; in an auto-layout the space before such a line is that much narrower instead, by a pixel or
    two at most, and the text still wraps with its frame. A line that would need more is left as it is and counted
    (`tight-text`), such as one with a path or an address, which Figma breaks after a `/` and the browser does not. Texts of
    up to 20,000 words get it. (#492)
  - Lines with inline `<code>` on them no longer drift from the page's, nor from the boxes behind their words.
  - An item with an `align-self` of its own is where the page has it. Figma aligns all children of an auto-layout alike, so
    a text or a box in the middle or at the end of its column or row stood at the start. It is now in a frame, `aligned`, that places it.
  - The last item of a full wrapping row, or of a grid, no longer drops to the next line because a text before it is a
    little wider in Figma, or because the rounded widths added up to more than the row. Such a text is in a frame of its
    item's size. (#395)
  - Text in a see-through colour is left out. It came out black.
  - `capture-page --verify` compares the space between words, the lines' indents, the style of a first letter and line, and
    the place of an item that aligns itself. It no longer fails a right screen for a see-through element that holds all of
    a text, for a word that does not show before the text, for `<b>Total</b> <span>$20</span>` and other texts whose words
    are all in inline elements, or for the last items of a long menu, which Figma's whole-pixel text widths move by a few px.
- `figma_write` takes `paragraphIndent` on a text's `runs`: how far a paragraph's first line starts in. Update the Figma plugin.
- When a design sent again rebuilds a layer, the review card now says what you had set on that layer by hand and the new
  one will not have: "'Total' is built anew, and what was set by hand on it (font size and line height) is lost". It
  covers a text's font, size, line height, letter spacing, case, underline, text style, link, list, paragraph spacing
  and alignment; a text's or a frame's stroke, effects, size, rotation, constraints, blend mode,
  opacity and visibility; a frame's fill, corner radius, auto-layout and clipping; and what was overridden inside an
  instance or on the instance itself, such as its own fill. A frame that becomes another kind of layer goes with its
  layers, and the card counts the ones you had changed. Prototype links on a rebuilt text or frame are lost too,
  whether you drew them or the agent set them, so the card does not call them set by hand: it says "the prototype
  links on it are not made again, whoever made them", and the agent's reply tells it to send them again. A text whose text style the new design no longer names is
  checked too. The card said nothing of these before, and the agent's reply named only a font. A card names five such
  layers and counts the rest; the reply lists them all. Nothing is said when the edit is carried over, when the new
  design sets the same value, or for a copy of a faded or hidden layer that nobody touched. Still not checked: edits
  inside a drawing or a copy, and a layer you moved by hand. A dry run does not say what would be lost. Update the
  Figma plugin. (#320)
- A layer you approved for deletion is no longer deleted when you swap an instance inside it for another component in
  the moment before the delete: the card comes up again with the file as it is. An edit, a move or a lock made then was
  already caught. One case is still not seen: an instance you named by hand, swapped in those few milliseconds between two
  components that have no layers and look the same. Update the Figma plugin. (#321)
- A batch that makes a frame or a text and then moves another layer to a numbered place on the same page was put back
  and run a second time once the review card was approved. The result was right, but the work was done twice. It now
  runs once. (#321)
- When very many changes (over 1,000) reach the plugin while a card that deletes layers waits, the card asks once more
  and now says that this is why, and that the same answer goes through. The docs said that only pages you had opened
  are watched for changes; a page such a card waits on is watched too. (#321)
- Giving a locked layer a `handle` when a design is sent again does not wait for your review: nothing that Figma shows
  changes, only the plugin's own note on the layer. This was so before; the docs now say it, with its limits: a changed
  value, name or place still waits and names the layer, and leaving the handle out again later is refused, because the
  locked layer would count as removed. (#443)
- `bridge/README.md` lists `replaceWithInstance` among `figma_write`'s ops, in the tool list and in the op table, and
  describes it. Both lists had left it out, though the server took it. (#411)
- For those who work on Design Twin itself: `bun test/harness.ts` no longer waits for the 30-minute limit when one of
  its cases never ends. The case fails by name after 60 s and the rest still run. The checks that failed on a busy
  machine (a write's hold, the review picture's time limits, a file that reconnects, the probe's drive running out of
  time in a real browser) no longer depend on the machine's speed. A `consent()` call taken out of a single write
  now fails a check that names its file. (#297)

## [0.3.1] - 2026-12-22

### Fixed

- A pull no longer stops with `ENAMETOOLONG` when a layer, component, page or icon has a very long name. The name part
  of the file or folder is shortened and ends in a short hash of the full name, and the node id stays whole. Other
  names keep their file names, except a few very long ones that only just fitted before (a screen or component file name
  over about 180 characters): the next pull writes the shorter name and leaves the old file, which you can delete. For
  long icon names, update the Figma plugin too.
- `dtwin` refuses a flag that takes one value when it is given twice with different values, such as
  `--node 1:2 --node 3:4` or two `--client`s. It used to use the first and ignore the rest. `--page` is still
  repeatable.

## [0.3.0] - 2026-12-22

### Added

- `dtwin pull --fallbacks` (MCP `fallbacks: true`) renders a 2x PNG of each visible node whose look code cannot draw: a
  noise, glass, texture or shader effect, a shader paint, a progressive blur, a diamond gradient, a linear-burn or
  linear-dodge blend, or text on a path. An icon or other container flattened into one asset gets one when a visible
  layer inside it qualifies. The node's `fallback` points at it (`assets/<id>_fallback.png`, covering its `renderBox`
  when it has one) and keeps its children and fields, so a builder can use the picture only where that effect
  matters. `<Screen>.assets.json` lists these under `fallbacks`, outside `count` and `totalBytes` (#245).
- Pulls now include Figma's 3D transform settings (a beta Figma feature): a layer's `transformOrigin` (the point its
  3D transform pivots around), its `transform3d` (Z translation and X/Y/Z rotations, back-face visibility) and a
  frame's `scene3d` (perspective and preserve-3D). Each appears only when it differs from Figma's default, so files
  without 3D work pull exactly as before, and a Figma version without these settings changes nothing. The build-screen
  field reference maps them to CSS `transform-origin`, `transform`, `perspective`, `transform-style` and
  `backface-visibility`. A new build-screen motion card (`references/motion.md`) tells the building agent how to read
  a screen's prototype animation from the export (transitions, the `--motion` keyframes, the 3D fields) and the rules
  for building it: the export's timings and curves verbatim, a 2D rotation track given the stack's rotation sign like
  a static rotation, each element's own transform origin, each animated value in its own transform slot (an absolute
  track replaces the static value, an offset track adds to it) instead of applying it twice, no invented motion, and
  reduced motion honoured. A hidden graphic no longer reuses a visible twin's file when their 3D settings differ, or
  when the twin comes from an older pull whose SVG already has a 3D pose drawn in but whose layer does not say which
  pose. On an exported icon or picture (an `asset` leaf), the 3D pose goes under `sourceTransform` with the rotation
  and flip, because Figma already draws it into the file (an SVG sized to the posed shape, wrapping the flat artwork
  in a CSS 3D transform), so a builder does not apply it twice; a renderer without `foreignObject` support copies the
  file's inner flat artwork out or uses a PNG. The motion card also says how keyframes combine with the static value,
  as measured in Figma: no operation means absolute values, `offset` adds to the static value (0 being the rest pose),
  `scale` multiplies it (#245).
- Two offline reads of an export on disk. `get-component --diff` (MCP: `design_get_component` with `diff: true`)
  shows how a component set's variants differ from its default variant: only the changed fields per layer, layers
  matched by name, plus which property value changes what (`State=Hover` → `fills` on `Background`). The new
  `flow-map` script maps the app's screen flow from the prototype links: flow starts, each screen's inbound and
  outbound links and overlays, destinations that were never exported, and exported screens no flow reaches. Each
  frame inside a section counts as its own screen, and a component set on the page is never called unreached. Each
  page's `index.json` now keeps that page's flow starts (`flows`), so a later `--page` walk no longer drops an
  earlier walk's. (#245)
- An instance scaled with Figma's scale tool (K) carries `scaleFactor` in the export. Figma reports every value under
  it already multiplied (size, radius, stroke, padding, gap, effects, font size), and nothing said so before: a builder
  now knows the instance is its component drawn ×n, and either scales the base component or uses the values as they
  are, never both. A plain resize keeps 1 and writes nothing. The outline shows it, and a screen diff files a change
  under `component`. (#245)
- A live change feed. From the moment it starts, the plugin keeps what changes in the file: nodes created, changed
  (with the properties) and deleted, and styles, from this client or a collaborator. `dtwin changes [--since <cursor>]`
  and the MCP tool `figma_get_changes` print a summary per node and style plus the records, and a cursor to pass back
  next time, so an agent re-pulls only what changed. `dropped: true` says changes were missed (the feed keeps the last
  1000, or the cursor is from another plugin session). Only pages that have been the current page since the plugin
  started are watched, and a delete names only the removed top node. (#245)

### Fixed

- The README's demo loop (`assets/demo.gif`) shows the current flow: `extract` pulls the frame, `audit-design` reviews
  it from disk, `build-screen` and `verify` take the screen name, and the fix comes between two `verify` runs (verify
  itself never changes code; the demo's one medium spacing mismatch grades `incomplete`, not `fail`). It also shows
  the plugin window as it is now.
- The README, the CLI README and the help skill no longer say the design goes to your coding agent "and nowhere
  else" or "only". The plugin sends it only to the bridge on localhost. What the agent then sends to its model is up
  to the agent.

## [0.2.2] - 2026-12-19

### Added

- `figma_write` can write effects. A `createTree` frame or text takes `effects` (drop and inner shadows, layer and
  background blurs) in the same shape an effect style row uses, each field optionally bound to a variable through
  `tokens`, and `styles.effect` links an effect style by name, key or id. A `patch` sets both too, a keyed re-send
  updates them in place, and a failed batch puts back the effects and effect style a node had. With `bind: true`, a
  node's effects bind to the one local effect style whose effects equal them; two equal styles stay raw and are listed
  as ambiguous. Only a style whose effects are all visible, normal-blend, unbound shadows or plain blurs is a
  candidate, and an effect style whose shadow colour is authored in another colour space (Display P3, OKLCH) is never
  one, since Figma gives it projected into the document's profile (paint styles still match on that projection). Every paint or effect style bind is now listed in the reply's and the dry run's `bind.styles`. A shadow's
  `spread` on a text, or on a frame without both `clip: true` and a visible fill, is accepted with a warning: Figma
  keeps it undrawn on such a frame and drops it on a text (a spread from a linked effect style is not checked); effects are set after the fills, fill style and clip (#237).

## [0.2.1] - 2026-12-19

### Added

- A read keeps the geometry of two node types it used to drop. A `TEXT_PATH` (text on a curve) now carries
  `textPath`: the curve as SVG path data in the node's own space and where the text starts on it, so it is no longer
  read as straight text. A `TRANSFORM_GROUP` (a repeat group) now carries `modifiers`: each repeat's kind (`linear`
  along an axis or `radial`), count, offset and unit; its `children` stay the source layers, drawn once.

- A captured page now fills an instance's slots. When a component map entry maps an instance-swap property
  (`kind: "instance"`, with its `codeProp` or `slot`), `capture-page` sets it to the Figma component the map names for
  the code component in that prop. That component can be passed as an element (read from a React dev build) or as a
  string naming it (`data-props`). A slot the code leaves empty, or fills with a component the map does not name,
  keeps its default and is named in the capture report. `figma_write`'s dry run now has `slotsLeft` on each
  `createTree`: how many instance-swap properties its instances leave at their default, with a few named (a library
  component's instances, whose slots are not read before it is imported, are counted as `unread`). A tree
  spec's swap to a library component by key no longer has to be in the file already: it is imported with the batch.

- `figma_write` `bind: true` now binds to paint styles too. A node's one solid colour (or one stroke colour) that no
  variable matches binds to the one local paint style equal to it, through the tree spec's new `styles.fill` /
  `styles.stroke`. A variable always wins, two equal styles stay raw and are listed as ambiguous, and the dry run
  counts them. Only a style made of exactly one visible solid paint is a candidate: one with an image, gradient or
  video paint, or several paints, is skipped. Effect styles are not bound, since a tree spec writes no effects. A
  `createTree` spec and a `patch` can also name a paint style themselves (`styles: {fill, stroke}`), and a keyed
  re-send moves a node to another paint style, or off one, in place (#237).

- `figma_write` has a new op, `replaceWithInstance {nodeId, component, props?}`. It replaces a frame built by hand as a
  copy of a component (a captured page's candidate occurrence, or a detached instance) with an instance of that
  component. The instance takes the frame's place (parent, order, x/y, fill or fixed size) and carries over the variant
  values the frame's name spells (`Size=Large`), then `props`, then every text that differs. A text wired to a text
  property is set through the property; any other text becomes an override. Its dry run lists, for each swap, what is
  carried over and what is lost with the frame (`swap`). The frames are removed after every instance has landed, so a
  failure before them puts the batch back whole, and the batch is one Undo. A swap of a frame the plugin did not create waits for
  the designer's review, like a delete. A batch with a swap holds only swaps.

- `figma_write`'s `seedTokens` now reads a CSS file of custom properties (`tokens.css`, Tailwind's `theme.css`, any
  `.css` file) as well as DTCG JSON. `:root`, `html` and `@theme` give the base values; `[data-theme="…"]`, `.dark` /
  `.light`, a class on `:root` or `html` and `@media (prefers-color-scheme)` give the theme's modes, and another `data-`
  attribute a set of modes of its own. Untouched tokens go into one collection, themed ones into a collection named
  by their set of modes (`Tokens (theme)`), with each mode's value the one the cascade would give, through the same create tables, checks, dry run and single undo step as a DTCG file, with the same
  file-safety rules. `var()` is an alias; hex, `rgb()`, `hsl()`, `hwb()`, `oklch()`, `oklab()` and named colours are
  colours; px, rem and em are numbers. What cannot be mapped (`calc()`, shorthands, other units, other selectors) is
  listed in `unmapped` with the reason. Sass, Less and native token files (Swift, Kotlin, Dart) are still not read.

- `plan-skeleton` now joins a plan to the project's own code through a committed code map, `design/code-map.json` (or
  `--code-map`). Each visible token row gets `codeJoin`, the code token the project already has for it, found in this
  order: the map's `tokens`, then the one code token whose value matches (read from the stylesheets or JSON its
  `tokenFiles` name), then, with `tailwind: true`, a step on Tailwind's default spacing scale (16px → `4`). A value
  that two code tokens hold, or none, stays raw with a `codeJoinWarnings` entry, never a guess. An instance the
  component map does not cover but the map's `icons` names gets its `codeUsage`. A join is a lead: `codeToken` is
  still yours to fill.

- Native token files (`tokens.js --native`) now carry the design system's text styles: `tokens.js` reads
  `styles.text.json` beside the `tokens.json` it is given and writes each style as the platform's own text style in a
  `TypographyTokens` type — a Compose `TextStyle` (each Figma family a `FontFamily` parameter the app fills), a SwiftUI
  `TextStyleToken` with a `.textStyle(_:)` modifier (font, tracking, line spacing), a Flutter `TextStyle`, a React
  Native style object. The file's source line also hashes the style files, so `--check` notices a changed style.
- …and its effect styles, from `styles.effect.json`, in an `EffectTokens` type: each style's drop and inner shadows as the
  platform's shadow type (Compose 1.9+ `Shadow`, a SwiftUI `ShadowToken` with its `ShadowStyle`, Flutter `BoxShadow`,
  React Native `boxShadow` objects) and its layer and background blur as numbers. Noise, glass, texture, shader and
  progressive blurs are left out with a warning.
- A Compose token file also writes Material 3 `LightColorScheme` / `DarkColorScheme` (`lightColorScheme()` /
  `darkColorScheme()`) when one collection's colour names map cleanly onto Material 3's roles: Light/Dark modes, role
  names under one group with none spelled twice, at least primary, onPrimary, surface and onSurface. Roles the file lacks keep
  Material's baseline, and a warning names them. Anything less clean writes no scheme, with a warning saying why when the
  collection looks like an attempt at one.
- Skill evals for `design-in-figma`, `extract`, `audit-design`, `verify` and `sync-design` (`claude-plugin/skills/*/evals/`),
  in the same skill-creator format as the `help` and `build-screen` ones, with small invented fixtures; each set includes
  the traps its skill warns about (the write path and its dry run, discover-then-scope, severity overrides, a pass that is
  computed rather than claimed, patching instead of rebuilding from a snapshot-first diff). Every plugin skill now has evals.
- More of those evals now run on data rather than on what the model says it would do: small fixture projects (a
  three-screen export to audit, a built page with no browser driver to verify, sync projects with and without an older
  copy, a narrower re-pull) and the token sources build-screen's fixtures bind to, with expectations that name the
  exact files, values and commands. The suite re-runs the plugin's own scripts on each fixture so none can go stale.
  `design-in-figma` now names `design_get_component`'s `handle` argument.
- `dtwin list` (and `figma_list_pages`) now tells apart top-level frames that share name and size, as
  `dtwin list children` does: each gets a `title`, plus `distinctTexts` when the titles match too.
- `design-in-figma` now says when an image a write uploaded can stay in the file unused: never after a dry run or a
  refused or rejected batch (images are uploaded only after the checks and the review), only after a failed batch is
  put back, a late library import fails, a preview is put back, or Figma cannot open an image. The Plugin API cannot
  delete an image, and a retry reuses it (#246).

### Fixed

- The IR field reference now documents the radial repeat radius measured in Figma for one rectangular source
  and eight copies. With `unit: "relative"`, the copy-centre radius is `offset × source height / 2`. This replaces
  the note that said it was unmeasured.

- Native token files (`tokens.js --native`) that did not compile, found by running `kotlinc` and `dart analyze` on
  them (a new CI check now does this on every change to the emitter): a token named `typeof`, `assert`, `extends`,
  `finally`, `rethrow`, `runtimeType`, `noSuchMethod`, `double`, `bool` or `lerpDouble` (a token or a mode) is renamed with
  a `Token` suffix, as other reserved words are (so
  are Swift's `deinit`, `subscript`, `throws` and the like); two Compose collections whose mode instances or
  `Local…` names spelled the same top-level name (`Card` with a mode `Tokens A` and `Card tokens` with a mode `A`) now
  get one each, the later with a counter; a Flutter `lerp` reads its fields as `this.x`, so a token named `t` or
  `other` no longer reads lerp's parameter; a Flutter file imports `dart:ui` and material only when it uses them; and a
  bidirectional control character in a Flutter string is written as `\uXXXX` instead of raw.
- The `sync-design` skill no longer says "there is no older copy" on the user's word after a re-pull with no
  snapshot: it runs the diff, then looks in `design/.sync/` (a `.prev` an earlier diff used is never picked up on its
  own) and the export's git history, and diffs against what it finds with `--against`. After a narrower re-pull it
  diffs that pull against the same scope of the old screen and reads the report for that subtree only, so the old
  screen root is no longer read as "removed". New evals cover both, and two eval expectations that contradicted their
  skill are corrected (audit-design #3, help #4; help's troubleshooting entry for `EADDRINUSE` now agrees with its
  own doctor-first rule).
- The `design-in-figma` skill no longer says a change across many layers by a rule is "not available yet": it routes
  that job to `patchWhere` (dry-run first, its `match` counts and `token`, the designer's review, and why layers inside
  instances and main components never match), and lists `patchWhere` among the ops that are dry-run first.
- build-screen's web profiles now say exactly how to set type: line height on every text element (in rem for px
  values; Figma's auto is `leading-[normal]`, since Tailwind's `leading-normal` is 1.5), and how to apply a font
  family in Tailwind without it being read as a font weight.
- `plan-skeleton` now plans a screen that has no `.vars.json` beside it instead of refusing it: bound tokens take the
  design system's variable of the same name (keyless, with a note), and stderr says the file was missing.
- Font-family tokens in `tokens.css` and `theme.css` now end in a generic fallback (`"Inter Display", sans-serif`;
  `monospace` for code faces, `serif` for a serif name or a well-known serif family), so a page that has not loaded
  the font no longer falls back to the browser's default serif. Only a single family name gets one; a list, a quoted
  value or a keyword is left as written, and an alias stays a plain `var()` to the value that carries it. `--check`
  compares the catalog, not the generator, so re-run `tokens.js` once to pick this up.
- `dtwin list children` (and `figma_list_children`) on a node with hundreds of same-name, same-size children no longer
  reads up to 5000 nodes per child for titles: like `dtwin list`, the whole listing reads at most 20000; past that, one
  warning names the untitled rows and suggests a screenshot each.
- Two same-named alias tokens from different collections (`Brand/Primary` → `Blue/600` in a library and in a local
  collection, each with its own `Blue/600`) are no longer folded onto one declaration because they spell the same target
  name: they are compared by the variable each alias actually means. When those targets differ, both are emitted under
  their keys and each points at its own target, where before the local one silently pointed at the library colour.
  When the targets match, the pair is still emitted once.
- Extended-collection overrides now follow the same rule. Two same-named tokens whose overrides hold the same values
  fold to one declaration even when the export lists the modes or keys in a different order, and two whose override
  aliases spell the same name but mean different variables are no longer folded together (they used to be compared as
  raw JSON).
- `dtwin doctor` no longer quits silently when another program takes the bridge port between its port check and its
  plugin probe: the probe now reports the port as held. Doctor now finds the daemon and opens its probe bridge the same
  way every other dtwin command does, so the two can't drift apart.

## [0.2.0] - 2026-12-01

### Changed

- `figma_export_url` and `figma_export_selection` now answer inline with a screen outline: one line per node, with
  repeated styles hoisted into tables (about a third of the compact JSON on the real screens in the test fixtures).
  When it is too big it falls back to layout only, then a list of sections, and the first line says which level came
  back and how to get more. Bindings and truncation notes stay on the outline or are counted in a "Not shown" line.
  Pass `format: "json"` for the old inline JSON; `writeToDisk: true` is unchanged, and a screen too big to return as
  JSON is still written to disk on its own, now with its outline beside the index.
- Export JSON is compact: about 3.2× fewer bytes and a third fewer tokens than before, with one node per line, so a
  300-node screen fits in one Read. MCP results are compact too. The first pull after upgrading rewrites every export
  file, so a committed `design/export/` shows one large diff. The inline limit now counts compact JSON's token density:
  the default stays 48,000 characters, and a lowered `MAX_MCP_OUTPUT_TOKENS` allows fewer characters per token.
- Each `figma_write` call is now its own Cmd-Z step in Figma. Before, one Cmd-Z undid every write since the plugin
  started. A failed write no longer ends with an empty "0 earlier op(s) ... NOT rolled back" list, and one whose mode
  changes were put back lists them.
- A `figma_write` batch is now put back when an op fails: everything the batch already did is put back (values
  restored, created nodes removed, moved nodes returned) and listed as `restored`, as far as it can be (not once Allow
  edits is turned off mid-batch; what stays, bar imported library items, is listed in `applied`). Before, only variable-mode
  changes and `createTree` trees were put back; `createFrame`, `createText`, `setFill` and `setText` stayed applied.
  `figma_write`'s definition grew from 1,184 to 1,304 estimated tokens.

### Added

- The review card draws a change. **Preview on canvas** now pictures each changed screen before and as it landed, side
  by side (up to 4 screens, the rest counted; a new frame shows no before), and the pair stays on the card after **Put
  back**. A card for a delete, which cannot be previewed, pictures what it takes away. Drawing only reads the file, adds
  no undo step, and never holds up Apply or Reject. Pictures appear only in the plugin window, never in the agent's reply.
- `figma_write` can draw SVG: a `createTree` node `{type: "SVG", svg}` (the markup) or `{type: "SVG", svgFile}` (an .svg
  file in the project, read by the MCP server) lands as Figma's own SVG import of it, inside a frame or a component (an
  icon component is a `COMPONENT` holding one). `color` recolours the whole drawing, `tokens.color` binds it to a colour
  variable, and `box` scales it. The markup is checked before anything runs: a script, an event handler, foreign
  content, a picture, an entity, or a link or `url()` that leaves the drawing refuses the batch, by path. A keyed re-send
  redraws it only when its markup, colour or size changed.
- `capture-page --verify <export>` checks a captured screen, once written to Figma and read back to disk, against the
  page it came from, with the verify step's own expect, probe and compare: each layer is matched to the element it was
  made from (every capture now writes a page map, `<name>@<width>.paths.json`, beside its spec), and the compare's
  verdict and report say what differs. A layer added, removed or renamed in the file since is said, and the check is then
  no pass. `verify-probe` takes `--tags` for it.

- `figma_write`'s `move` and `delete` now take any layer of the file, not only one the plugin session created. A
  delete that takes a layer the session did not create always waits for the designer's review, whatever "Review each
  change first" says: the card says how many layers go and how many are theirs, and only the designer's Undo in Figma
  brings them back. Refused before anything runs: a page, a layer inside an instance, a locked layer (or a move into
  one, or a delete of a layer holding one), a delete of a main component, set or variant the session did not create
  (or a layer holding one), a variant moved out of its set or a layer moved into a set, a section moved into a frame,
  and deletes taking more than 500 of the designer's layers in one batch. A move is put back if a later op fails, as
  before; one into, out of or within a main component waits for review like a source edit. A dry run a plugin answers gives each delete's `deletes: {layers, existing}` and any refusal the file gives,
  and its `wouldWait` holds a delete of existing layers. `figma_write`'s definition grew from 1,533 to 1,557 estimated
  tokens.
- `figma_write` can write mixed formatting inside one text: a `createTree` TEXT node, or a `patch`, takes `runs` in the
  read export's own form — bold or coloured words, a size or case on a few characters, links (`href`), ordered and
  unordered lists with nesting, a run's own text style, and a run's colour bound to a variable. A run's family or
  weight left out is the text's; its letter spacing, case or decoration left out is the default, as the read writes
  runs (a run with no `font` keeps the text's). Over a text style a run sets its decoration, colour and link and keeps the style; a
  different weight is set too, but Figma takes those characters out of the style, and the reply says so. A uniform
  text takes `href`, `list` and `indent` on the node. The read's own echo fields (italic, numeric weight, style
  overrides) are accepted and set nothing, so most text read from a file can be sent back. Runs of one paragraph must agree
  on its list, a run font the file does not have refuses the batch before anything runs, and a patch's runs are put
  back with the text's old formatting when a later op fails. Links to layers (`linkNode`), paint styles on a run and
  per-run paragraph spacing are not written yet.

- `figma_write` can wire screens into a prototype. `setReactions` (`nodeId`, `reactions`) replaces a layer's
  interactions with a list in the read export's `reactions` form: a trigger (click, hover, press, after a
  timeout, a mouse event, a key) and its actions (back, close the overlay, open a URL, or go to a node: navigate,
  open or swap an overlay, scroll to a layer, change a variant), with a transition. A destination is given by exact
  name or id, and resolved before anything runs: none or several refuse the batch, with the closest names or the ids.
  `setFlowStart` (`nodeId`, `name`) makes a top frame the start of a flow, and renames it when sent again;
  `clearFlowStart` removes it. Each is put back when a later op of the batch fails, and the review card says the
  change in plain words. Variable, conditional and media actions are not written yet. A frame's overlay position and
  background stay as set in Figma, because plugins can only read them.

- A `createTree` can give a new feature its own page or section in one call: `section` lands the frame inside a section
  of its page (a section id with no `page` finds it on whatever page holds it), and `createPage: true` /
  `createSection: true` make the page or section when the file has none of that name (one it has is used, so the same
  batch sent again lands in the same place). In a section the frame goes beside what it holds without overlap, or on a
  new row when the section would run into a neighbour, never closer to its edge than its margin, and the section grows
  to fit. Coordinates you give are kept; when they put the frame past the section's left or top edge, the reply warns
  that it sticks out (a section grows only right and down). In review, Show me pans to where each frame of the batch
  will land, counting what the ops before it land, resize, move or make. A name that matches nothing or several things is refused before anything runs,
  and what the batch made is put back if a later op fails (a section you resized after the batch grew it keeps your
  size, however many of its ops grew it, and the reply says so; after a preview, the plugin window and Figma's toast
  say it too; a page or section the batch made goes back even when you moved another of its frames into it; if you
  delete one of its frames and then turn "Allow edits" off, while it runs or while its preview is put back, the reply,
  the plugin window and Figma's toast say the frame went and the section it grew keeps its new size, never that nothing
  changed).
  `figma_write`'s definition grew from 1,400 to 1,449 estimated tokens.
- One `figma_write` op changes every layer that matches a rule: `patchWhere {where, scope?, set, token?}`. The rule is
  any of text equals, fill equals, uses a variable, is an instance of a component, and name matches (`*` for any run),
  all of which must hold; the scope is the selection, the current page, listed pages or the whole file. Its dry run
  answers with counts per page, three samples and a token; a run over 25 matches must carry the token, and is refused
  when the matches changed since. It always waits for the designer's review (one card line with Show me), is counted
  again on Apply, and runs as one undo step, put back whole if it fails. Changing one footer text on 12 screens across
  3 pages costs one call and about 46 tokens, against 14 calls and about 5,900 tokens op by op.
- A captured page now lands bound to the Figma file's design system. A `createTree` op takes `bind: true`: before the
  batch runs, the plugin binds every raw colour, gap, padding side, corner radius and text font in the spec that equals
  exactly one of the file's variables (in its collection's default mode, through aliases) or text styles — or one a
  `seedTokens` / create table earlier in the same batch makes — to it. When several match, the variable whose scopes
  allow the field wins, then the one whose name fits the field (`bg`, `text`, `border`, `space`, `radius`, …), then the
  semantic alias over the primitive it names; still several, the value stays raw and the reply lists it. The reply's
  `bind: {bound, instanced, unbound, ambiguous?}` replaces `unbound`, and a dry run with the plugin connected shows the
  same counts. `capture-page` prints its ops with `bind: true` (`--no-bind` leaves it off), and an element the
  component map names — by `data-component` (with `data-props`), or the component a React development build rendered
  it with — lands as an instance of the map's Figma component with its props read back through the map (`--map`
  names the map; `--no-instances` turns this off). The report lists the instances by component, the code components the
  map does not name, and candidate components: parts repeated with no component, each written as a `COMPONENT` spec
  ready to send. Paint styles are not bound, and instance slots are not filled from code yet. The write-cost suite
  records the whole route (seed the tokens, land the capture bound): one call and about 196 tokens.
- The Claude Code plugin ships `scripts/capture-page.js`, which captures a rendered page as a Figma screen: it opens a
  page URL (a dev server, a deployed page or an HTML file) in the project's own Playwright chromium at one or several
  viewport widths, reads what rendered with the probe the verify step uses, and writes a tree spec per width, its
  images and a report under `design/capture/`, then prints the `figma_write` ops that land them by `treeFile` (several
  widths in one batch, all or nothing). The model types no node. Flex and grid become auto-layout, block layout keeps
  each child's position, text is real text in the font the browser drew it with (a font the file lacks refuses the
  batch, naming it, and is never swapped), and pictures land as image fills (a format Figma does not take, an inline
  SVG or a canvas as a PNG of the element). The result has raw values only, no components or variables. Shadows,
  gradients, `::before`/`::after` content, transforms and filters are not written; the report counts them. A capture
  over 500 nodes is refused with a hint to capture part of the page with `--root`; `--check` says whether Playwright
  and chromium are usable. The design-in-figma skill has a "Capture a page" section, and the write-cost suite records a
  capture job: one captured 39-node screen costs one call and about 184 tokens, against about 2,184 typed node by node.
- `figma_write` can paint images. Any `fills` (a `createTree` node, a patch's `set.fills`, a paint style's `paints`)
  takes `{type: "image", file}` (a PNG, JPEG or GIF in the project) or `{type: "image", hash}` (an image the file
  already has), with `scaleMode` `fill`, `fit` or `tile`, a tile's `scale` and `opacity`. The MCP server reads each file
  as safely as a token file (inside its directory by real path, a regular file, at most 8 MB), tells the format by its
  bytes, refuses one over 4096 px a side, and sends each image's bytes once beside the ops (at most 32 MB a batch); an
  image's bytes, a `data:` URI or a URL in a spec are refused. The plugin makes every image and checks every `hash`
  before anything runs, so a bad one refuses the batch whole; the reply lists each image it made with its Figma hash
  (`images`), and the dry run reads the files and says what each is. A keyed re-send of an unchanged file changes
  nothing. A crop, rotation and filters are not written yet.
- `figma_write` can create components: a `createTree` root with `type: "COMPONENT"` makes a local main component, and
  `type: "COMPONENT_SET"` a set of variants from a table (`variant`, `columns`, one row of values per variant with
  optional per-variant fields and `edits`). The root's `props` declares TEXT, BOOLEAN and INSTANCE_SWAP properties and
  `propRefs` wires the layers inside to them. A later spec uses the component by name (and can swap an instance's
  nested icon by name); sending the same name again updates it in place, so its instances follow — properties added,
  edited or deleted to match, and variants paired with the old ones by a row's `handle`, then exact name, then order,
  so a changed value or a column added, renamed or dropped renames them in place; only a dropped row's variant is
  removed, and the reply and the dry run warn how many instances it leaves without a main component. A wired layer's
  `text` or `hidden` must match its property's default (change the default instead), and `__proto__` cannot name a
  property or a variant column. All or nothing, like every write; one made by hand, or a component
  the same batch makes, is refused. A batch is one undo step, except that Figma ends a step at each component property
  declared, edited or deleted (the call included); the reply's `undoSteps` and `undoNote` say how many presses
  take a batch back (a new component still being built when a step ended is left hidden). The dry run's target for a component root says "new component" or "new component set". The write-cost suite records a blank-file job: tokens, a small kit, then one
  screen.
- `figma_write` can seed those tables from the project's code tokens: `seedTokens {file, collection?}` names a
  `tokens.dtcg.json` or a `tokens.resolver.json` (with its set and context files), and the MCP server reads it into
  `createVariables` and `createStyles` ops in its place, so no token value passes through the model and the dry run,
  the checks and the one-undo write are the tables' own. A resolver's sets are collections and its modifiers' contexts
  their modes (the default first); a `tokens.dtcg.json`'s modes come from `$extensions["figma.com"].modes`, one
  collection per set of modes (numbered when two would share a name), the default first: tokens.dtcg.json now records
  it as `$extensions["figma.com"].defaultMode`, and a file without it gives the mode whose value is the `$value`. Names are the path joined with `/`, `{a.b}` an alias. Colours, dimensions (rem × 16),
  numbers, strings, font families and weights, and booleans become variables; `typography` and `shadow` tokens become
  text and effect styles bound to them (a style takes the default mode's value; a mode that differs is listed). What
  cannot be seeded (a gradient, a duration, an alias to nothing, a loop, a token inside a token, …) is listed in
  `unmapped` with the reason. A token seeded only in part (a style's other modes, extended-collection overrides) is
  listed in `partly`, and the dry run counts the two apart. The reply lists only the rows created or updated, with a count of the
  unchanged ones, so a second seed of the same file reports no change. Every file read stays inside the server's
  directory (its symbolic links followed, and the real path opened without following a final link), is JSON and at most 2 MB; a seed
  makes at most 50 collections, reads at most 20,000 tokens (a token not seeded counts too), and a resolver's build
  reads at most 1,500,000 values. A token only modifiers give is seeded by the first collection whose modifier gives
  it, or not at all; another collection's value for it is listed. A `$ref` that is a URL, absolute or a pointer is refused, and so are CSS and
  native token files. A resolver's set files now keep a boolean's origin (`originalType`), as tokens.dtcg.json does.
  The write-cost suite records the start-from-nothing job seeded from a token file: 1,689 estimated tokens.
  `figma_write`'s definition grew from 1,101 to 1,137 estimated tokens.
- `figma_write` can start a design system in a file that has none. `createVariables` (`collection`, `modes`,
  `variables`) makes a collection, its modes and every variable from one table of rows `[name, type, …a value per
  mode]` (`color`, `number`, `string` or `boolean`; a value as the read export writes one, or `{aliasOf}` a row of the
  same table, of an earlier table of the batch, or a variable the file has — same type, no loops). `createStyles`
  (`styles`: `{name, kind, set}` rows) makes paint, text and effect styles with setStyle's fields, their values bound
  to variables in the read export's form (a paint's `tokens.color`, a text style's `tokens`, an effect's `tokens`). A
  name the file already has is updated in place and reported as `updated` (or `unchanged`), never duplicated: a local
  collection by name, its modes by name (a missing one added), a variable by name within the collection, a style by
  name and kind; a library's collection or style with the same name is not matched. Both go first in a batch and run
  first, so a `createTree` or `patch` after them names the new variables and text styles straight away: tokens and the
  screen bound to them land in one call. Everything the tables made is removed, and everything they changed set back,
  when any op of the batch fails; the batch stays one Cmd-Z step. The dry run asks the plugin what each table would
  create and what it would update (`plan`). `setStyle` effects take `tokens` too (a shadow's colour, radius, spread
  and offsets, a blur's radius). The write-cost suite records a start-from-nothing job: a 12-token light/dark theme and
  the 28-node settings screen bound to it in one write, 1,818 estimated tokens, against 1,500 for the four ops, which
  can make no variables and leave 19 raw colours. `figma_write`'s definition grew from 977 to 1,101 estimated tokens.
- A seventh Claude Code skill, `/designtwin:design-in-figma`, for designing in the open Figma file through
  `figma_write`. It says which route fits which job (a new screen as one tree spec composed from the file's
  components, variables and text styles; a copy with only its differences; rows of instances and named fragments; a
  keyed spec re-sent to update in place, or kept on disk; a patch by id; a variable, style or main component changed
  once), which jobs have no route yet (a change across many screens by one rule, starting from a file with no design
  system, capturing a running app, images), and the rule that every batch that overwrites is dry-run and shown to the
  user first. The full grammar of ops, spec and patch fields, replies and limits is a reference file the skill reads
  only before a first write, so a session that never writes does not load it. `figma_write`'s description now
  carries only the op names with a line each, the dry-run rule and a pointer to that reference (its input schema is
  unchanged): its definition shrank from 1,653 to 977 estimated tokens. The rule covers re-sending a keyed spec whose
  result is in the file, which updates it in place and can remove nodes. The help skill, the READMEs, ARCHITECTURE.md
  and SECURITY.md now describe the write surface as built.
- A `figma_write` tree spec can repeat itself cheaply. A node `{clone: "12:34", …}` is a copy of an existing node with
  only its differences: its own fields are a patch of the copy, and `edits` maps a layer of the source (its id, or a
  name unique in it) to a patch of that layer, so several similar screens cost only what differs. An instance takes
  `rows` (each an object of property values, or with `columns` a list of them) and makes one instance per row. The
  root's `fragments` names parts that are not components, placed anywhere with `{use: name, edits?}`. All three are
  checked whole before anything is built and put back with the batch, as far as it can be, if it fails; the reply counts copies as `created.clones`. The
  write-cost suite records the several-similar-screens job on the new route: 1,773 estimated tokens against 2,604 for
  the four ops. `figma_write`'s definition grew by about 90 estimated tokens.
- `figma_write` can change a design-system source once, and Figma carries the change to everything that uses it.
  `setVariable` (`variable`, `values` by mode name or id, or `value` for a collection with one mode) sets a local
  variable's values: a hex colour, a number, a string, a boolean, or `{aliasOf}` another variable (an alias that would
  make a loop is refused). `setStyle` (`style`, `set`) changes a local paint style's `paints`, a text style's font,
  weight, size, line height, letter spacing, case, decoration and paragraph spacing, or an effect style's shadows and
  blurs, plus any style's name and description, in the read export's field names; a text style's `tokens` bind (or,
  with `null`, unbind) its font, size and spacing fields to variables. A `patch` of a main component, or of
  a layer inside one, changes every instance. A variable, style or component that lives in another library file is
  refused, naming the library when Figma says which (it does for variables; for styles and components only the
  file's library registry can). The dry run now asks the connected plugin how much follows: `affects` counts the
  layers using the variable or style (directly, through an alias, or through a style bound to it), the styles and
  aliases bound to a variable, and a main component's instances. On the write-cost suite, the colour update costs 44
  tokens instead of 4,617 (one call instead of ten, and the 24 nodes stay bound to the variable), and the fault in a
  repeated part 804 against 793 for `setFill`. A key now also finds a library variable the file already uses when its
  library is no longer enabled (before, it tried an import that failed). `figma_write`'s definition grew by 174 tokens
  (1,393 → 1,567).
- `figma_write` takes a `createTree` spec from disk: `treeFile` is a path to a JSON file with the spec, inside the
  directory the MCP server runs in. The server reads it into the op before anything else, so it is checked, previewed
  and applied exactly like the same spec inline; a missing file or one that is not JSON is refused with nothing
  changed. The CLI still has no write command.
- A `createTree` spec root can carry a `key`. The plugin stores it on the nodes it builds, and the same key sent again
  updates that result in place instead of building a second one: matched nodes keep their ids and only the fields that
  differ from the last spec are set (so the designer's own edits to other fields stay), added nodes are built, dropped
  ones removed, and a node whose type, component or font changed is built anew in its place. The reply lists only what
  changed (each updated node's id and fields, counts built and removed, new handles), or `unchanged: true`. A node to
  be removed that holds a layer the designer added refuses the batch. The write-cost suite has a seventh job, a new
  screen plus the fix round its check finds: 1,532 tokens for the four ops, 1,406 with a tree and a `patch`, 1,638
  with the spec kept in a file and re-sent by key (the file's first write counts the whole spec as the agent's output;
  the fix itself is an edit of the file and a 25-token reply). `figma_write`'s definition grew by 61 tokens
  (1,332 → 1,393).
- The designer reviews Claude's writes in the plugin window. **Review each change first**, under **Allow edits**, is on
  by default: each `figma_write` batch waits on a card that says in plain words what it changes, with old → new values
  and colour swatches ("30 layers: radius 6 → 20"), why it waited, **Show me** to select the layers, the dry run's
  sentences under **Details**, **Apply**, and **Reject** with a reason that reaches the agent. Even with the box clear, a
  batch waits when it changes a variable, style or main component, or when the existing layers changed since the last
  approval would pass 25 (layers the plugin made this session do not count). For those, **Preview on canvas** applies
  the batch for real (everyone in the file sees it) and offers **Keep** or **Put back** (which leaves two undo entries;
  a preview left up when the plugin window closes stays). A call holds at most 45 s, under the 60 s an MCP client gives
  a tool call; then it returns `{pending, ticket}`, and the agent asks again with `figma_write {ticket}` or withdraws
  with `{ticket, cancel: true}`. The plugin keeps the ticket and the outcome, so an MCP server restart loses nothing; a
  card nobody asks about for 2 min is withdrawn, and none stays up longer than 15 min. One write waits at a time; a
  second is refused, naming the ticket. A dry run reports `wouldWait` and `waitReason`; `figma_status` reports the
  last write's outcome (`lastFigmaWrite`). A new card also takes down a stale red toast, and a width-only frame now
  reads "320 wide, height hugs content" in the dry run instead of "320×undefined". `figma_write`'s definition grew by
  30 tokens (1,257 → 1,287 on the write-cost suite; every job's cost is unchanged).
- `figma_write` can change existing nodes by id: `patch` (`nodeId`, `set`) takes the read export's field names and
  changes only the fields given — name, visibility, opacity, text, text style, fills, strokes, corner radius,
  auto-layout and spacing, size and sizing, text resizing, variable bindings (`null` unbinds) and an instance's
  property values. Variables and text styles are named as in a `createTree` spec and resolved the same way. Before
  anything runs, the plugin checks that each node has each field, and every problem in the batch is listed at once.
  The dry run shows one row per field. On the write-cost suite's fix-one-node job, the patch route costs 777 tokens
  against 775 for `setText`: the job is the same size, and `patch` reaches the fields `setText`/`setFill` cannot.
- `move` and `delete` reparent or remove a node (at first only one this plugin session created; see the entry above for
  the designer's own layers). Deletes run after every other op of the batch.
- A `createTree` spec can name the file's design system instead of raw values: an `INSTANCE` node names a component
  (by exact name, key or id) with its property values, a paint or a spacing, radius or stroke field names a variable,
  and a text names a text style. Every name is resolved before anything runs; one that matches nothing or several
  things, a variable of the wrong type, or a property or variant value the component lacks refuses the whole batch,
  listing every problem with up to three candidates. A library variable is found by name and a library component or
  text style by key; importing it is a write, so it runs only once the whole batch resolved and "Allow edits" is on.
  Raw values still work and the reply counts them as `unbound`. On the write-cost suite's new-screen job this sends
  412 tokens of spec instead of 638.
- `figma_write` can create a whole screen in one op: `createTree` takes one nested spec of frames, auto-layout and text,
  written with the read export's field names and no ids, and an optional `page`. Everything is checked before the
  file is touched (the spec, the page name and the fonts, each miss listed with candidates), and the tree lands whole
  or not at all, beside the existing frames unless it has coordinates. The reply is the root id, the counts and the
  ids of the nodes the spec gave a `handle`; a read field a write cannot set yet is refused by name. What the read
  writes on an ordinary frame or text (variable-font axes, `strokesInLayout`, the derived `weightValue` and
  `renderBox`) is accepted, so a read node can be fed back in. The dry run describes the screen in one sentence.
- A write-cost suite (`bun test/write-cost.test.ts`) measures what an agent spends to write to Figma: estimated tokens
  out and in, and round trips, for the six jobs of the write-plane design (new screen, several similar screens, fix
  one node, the same change on many screens, a colour update, a fault in a repeated part). It runs the real MCP server
  against a fake file, with no live Figma, and records today's four-op route as the baseline later routes are
  compared with.
- `figma_write` can set a node's variable mode: `setVariableMode` (`nodeId`, `collection`, `mode`) makes a dark or
  brand version of a screen one op on its frame, and `clearVariableMode` (`nodeId`, `collection`) puts it back on the
  mode it inherits. Collections and modes are given by exact name or id. A name that matches nothing or several
  things refuses the whole batch before anything runs, with up to three candidates. If a later op in the batch
  fails, the mode changes are put back as far as they can be. A library collection the file doesn't use yet is refused by name.
- `dtwin plugin import` walks you through the one-time import of the Figma plugin: it installs the plugin's copy, puts
  the manifest's path on your clipboard, opens Figma desktop and prints the clicks left. Figma lets no program do the
  import itself. `--print-only` prints the steps without touching the clipboard or Figma.
- When no plugin is connected, the MCP tool `figma_status` now returns `setup`: whether the plugin's files are
  installed, the manifest to import, and the import steps, so an agent can walk you through it.
- `dtwin outline <screen.json> [--budget N]` prints the same outline for a screen already on disk.
- `plan-skeleton` now gives each instance the component map covers a ready `codeUsage`: the module and export (a
  matching `variantOverrides` target included), the code props with translated values, and the slots. Anything the map
  can't translate, such as a variant option with no code mapping, is left out and listed in `codeUsageWarnings` and on
  stderr instead of being guessed.
- `verify-screen --compare` catches the wrong image or icon. The web probe records what draws each exported asset (the
  `<img>` source, the inline `<svg>`) and its content hash, and the compare checks that against the export's assets: the
  expected file passes (renamed by a bundler or inlined too), another exported file is a high delta naming both, and
  what cannot be matched (a re-encoded image, an optimised SVG, a CSS background, a native build) is reported as
  unverified, never passed or failed.
- Extended variable collections export their inherited and override values, and their parent, root and parent modes.
  Generated tokens write a brand's overrides as a layer of their own (CSS under `[data-theme-<collection>="<mode>"]`,
  DTCG and the resolver as override data), and native output gets one full token type per brand.
- The design-system style catalog includes the values of library styles a pull used, as `remote:true` rows. Nothing is
  imported into the Figma file.

### Fixed

- A colour bound to a variable keeps its own opacity in `figma_write` (a fill at 40% bound to a colour variable, in a
  tree spec, a patch, a paint style or a recoloured SVG). Before, Figma set it to 100% when it was applied. A text run's
  colour keeps it only when the run is the whole text (Figma drops it on part of a text); the check warns about one that
  is not.
- Reading a node by id (`dtwin pull --node`, `figma_export_url`) no longer selects it, scrolls to it or switches pages.
  Before, an agent's read between two writes left a selection-only undo step, so the first Cmd-Z didn't undo the
  second write. To see the node, open its link or select it yourself.
- A GitHub Release's notes keep a nested list item on its own line. Before, a CHANGELOG entry's sub-list was run
  into its parent item as one paragraph (as in 0.1.6's notes, since corrected by hand).
- The logo reads on every theme: the npm page and the GitHub README now show the wordmark on its own white tile.
  Before, npm's dark mode hid the dark ink, and GitHub's light theme under an OS dark setting showed the white one.
- The plugin export loses less. An OpenType feature the designer turned off now reaches the IR as `font.openTypeOff`
  (before, only enabled ones survived); each layout grid carries its own variable bindings as `tokens`, on frames and
  grid styles; and an annotation carries its Dev Mode category's label as `category` beside `categoryId`.
- The Figma plugin no longer puts the bridge token in its connection URL, where Figma's dev console showed it on
  every failed connection. It sends the token as the first message once the socket opens; the bridge accepts no
  command and lists no plugin until it checks out, closes a wrong one with 4401, and closes a socket that sends no
  token within 5 seconds. Update the plugin and `dtwin` together: a new plugin against an older bridge shows "token
  rejected".
- A write the plugin refuses before anything changes now says so. That covers an image `hash` the file doesn't have,
  a name that matches nothing, a bad op, Dev Mode, an op that failed and put itself back, and a batch whose file
  changed while it waited for review. Figma's toast and the plugin window's status line say it was refused, that
  nothing changed, and why. Before, the toast stayed silent and the window kept showing "Applying edits…". A write
  that throws now says it could not run. A preview that throws ends its review card as failed, where before the card
  stayed on "Putting it on the canvas…". An empty batch still says nothing, and the window goes back to the line it
  showed before. An op the plugin refuses on arrival (a field missing that the server's schema let through) is said the
  same way. A refusal that came after a library import or an image landed says what landed instead of "nothing
  changed", in the toast, on the status line and in the error the agent gets. A batch refused before it runs, or a
  write the designer rejects on its review card, no longer loads its images from disk into Figma first: they are made
  only when the batch runs, once it resolved and was approved (a preview makes them too, and a card that then ends
  unapplied says they stay). Unticking "Allow edits" while images load stops before the next one, and an image Figma
  cannot open stops the images after it. An image a preview loaded is also said when the card is then refused on
  Apply or on a second preview (the file changed meanwhile), and so is one loaded before an op that failed and put its
  layers back. A variable or style the batch made itself, and put back when it failed, is no longer counted as an
  imported library item. A write sent while another waits for review now gets a toast saying it was refused; the
  waiting card stays as it is. A layer deleted after a preview was put back is now refused on Apply, even when Figma
  still finds it by id: a deleted main component is kept so its instances and an undo can bring it back, and is not
  always marked removed, so a write now counts a layer only when it is on a page of the file (a library component,
  which sits on none, is still found). Before, Apply changed it and said it was applied. The same goes for a layer
  deleted while the write runs, after it was checked (while its images load, say): that op fails as missing, and the
  batch is put back and says what stays. Before, it was changed and the write said it was applied. That now holds during
  an op's own waits too: a patch whose layer goes while its text style is set no longer writes it, and a new tree or a
  keyed re-send no longer builds into a page or frame that went while a text's style was set; each fails as missing
  and is put back. Such a layer is also said to be missing, not met with Figma's own "does not exist" read error. A
  keyed re-send whose reorder Figma refuses partway puts its first moves back, so its "nothing changed" is true. A
  new tree no longer lands, or counts, a text or a copy's layer that went while a style was set, a `createText` with no
  parent no longer writes into a page that went while its font loaded, and a keyed re-send no longer silently leaves a
  deleted layer out of its reorder or reports a layer it changed or built that went meanwhile: each fails as missing.
  A keyed re-send's removals are checked again after their last wait, so a layer the designer drops into a variant
  about to be removed refuses the removal instead of going with it. A layer deleted while the write is still being
  checked (while a page or a font loads) is refused as missing rather than met with Figma's read error. A failed
  build that Figma will not remove is listed in `applied` and said not to be put back, never "nothing changed"; a
  layer the batch made that the designer deleted before a put-back counts as put back. An op that works through
  several layers in turn (a rule's matches, a keyed re-send's new groups, a copy's edited layers) checks each again
  once the last is done, so one that went at a later one's wait fails the op instead of being reported changed or
  built. A rule whose page or layer goes while its pages load or its names resolve, a keyed re-send whose named page
  goes while its result's page loads, and a component that goes between two uses of it are refused as missing (a swap
  to such a component is no longer applied). A `createText` whose own new text goes while its font loads fails as
  missing. A failed tree takes back every layer it made, a text Figma would not put in its frame or one the designer
  moved out of it included, so its "nothing changed" is true; putting back a keyed tree the designer deleted puts the
  key's earlier result back in the file's index, and a keyed re-send no longer removes or counts a variant that left
  the document meanwhile. A refusal that lists several problems says what a preview had loaded once, without "nothing was changed".
  Unticking "Allow edits" while an image preview is on the canvas names the loaded image in the toast and on the
  status line too, and a refusal whose put-back failed says what stays instead of "Nothing was changed". A change to a
  layer the designer deleted while the batch ran (before it was put back, or while it was being put back) is no longer
  listed in `applied` nor called an edit that could not be put back: nothing of it is in the file, and the reply says it
  went with that layer. A failed tree also takes back a layer of a copy that the designer moved out of the copy. A rule
  by `instanceOf` counts an instance only while its main component is in the file, an instance of a set whose default
  variant goes while its swap values resolve takes the set's default as it is then, and a component re-send's dry run
  says its component is missing when it goes while its instances are counted (or a dropped variant's are). A failed
  tree, or one put back, never deletes a layer of the designer's that they moved into one of its layers: that layer
  stays, theirs in it, and the reply says why. A rule by `instanceOf` matches a deleted main component that an instance
  still has by its exact id or key again (not by its name), and a variant moved out of its set while the rule resolves
  is no longer counted as the set's. A layer deleted during a put-back, its own or a later one, takes its change with
  it (never "put back" nor "could not undo"), and rejecting a preview after one of its layers was deleted says so. A
  keyed copy no longer marks a layer the designer moved into it as the key's, so a later re-send that drops the copy
  refuses for that layer instead of deleting it. A tree the designer moved into a later tree of the same batch goes
  back with it, and a put-back refused for a layer it held is tried again once the rest went back, so the reply never
  gives a stale reason. A preview whose layers were all deleted says nothing of it was put back (on Reject and on the
  card's Put back), and a Reject after a Put back still says which change went with a deleted layer, even when the
  last put-back could not all go back. Once "Allow edits" is off, a failed build no longer takes an earlier tree of
  the batch with it, and a created layer that is gone by the end of a put-back (taken back with another, or deleted)
  is never listed as applied or said to stay. "Allow edits" turned off before a refused put-back is tried again is said,
  instead of a reason that may no longer be true.
- Review fixes to the write plane. A `treeFile` spec is read like a token file: a symbolic link out of the project is
  refused, and neither file's JSON parse error is quoted back. A `createVariables` / `createStyles` row (and a
  `seedTokens` file) that gives a variable or style the file has another value waits for the designer, as
  `setVariable` / `setStyle` do, with what follows it counted (one walk of the file for all of a table's changed rows); so do a `setFill` / `setText` of a main component's
  layer and a `createFrame` / `createText` made inside one, as the same `patch` does. A keyed re-send never matches or
  removes a copy the designer made of one of its layers (each keyed layer's stamp now records its own node id; one an
  earlier build stamped without an id is left in place and listed in `notRemoved`, and stays without one when the batch
  is put back). A failed batch's put-back takes
  back only its own flow, never one another editor added. A batch runs no delete until every wait and check is done. A
  keyed child made `absolute` lands at its spec's x and y. A rich-text run's variable-font axes are checked once its
  font is known, after a variable edit too. `figma_write {ticket, dryRun}` is refused instead of acting on the ticket,
  and a cancel says it withdrew the write only when it did (the reply carries `unreviewed`: `withdrawn`, `expired` or
  `timed-out`). A write's ~45 s hold now counts from when the call arrived. The verifier identifies an `<img>` by the
  bytes the browser painted in the pass it measures. `capture-page --verify` writes its verify set under its `--out`
  (`design/capture/verify/`), never in `design/verify`. A fragment placed many times is refused before it is copied
  past the node cap or 16 MB.
- `verify-probe` again names a page load cut short by the page's next navigation in its build-identity note. With
  Playwright 1.65 that response's body fails at once instead of never arriving, and the probe took it for a redirect
  and left it out of the hash without saying so.

### Deprecated

- The bridge token in the connection URL (`?token=…`), which plugins before this release send. The bridge still
  accepts it for this release and logs a line saying so; the next release refuses it.

## [0.1.6] - 2026-11-02

### Changed

- `dtwin mcp --help` now lists all 15 MCP tools by name, grouped as live reads, the one write and the two that read
  the export on disk. Before, it named some and shortened the export tools to `figma_export_*`.
- Internal: one module now decides where a dtwin is installed (a repo checkout, the npm package, a Homebrew keg or a
  bunx cache). `dtwin init`, `dtwin plugin`, the MCP server and the package build all use it, so the paths they hand
  out cannot drift apart. A test now checks that the MCP tool list, `dtwin mcp --help` and the docs name the same
  tools and the same counts.
- When no Figma plugin is connected, the CLI, the MCP server, `dtwin doctor` and `dtwin init` now give the same next
  step: in Figma desktop, open the file and run Plugins → Development → Design Twin, and keep its window open. The
  steps for picking one of several connected files and for pasting the bridge token are also worded the same
  everywhere.
- `figma_whoami` now says who holds the bridge in a `connectionFrom` field, as `dtwin whoami` does ("this process" or
  "the daemon (pid N)"). It used to put a `via` field inside `connection`.
- The dry run of `figma_write` no longer waits for a named `client` that is not connected yet. It reports "Allow
  edits" as unknown instead.
- The web probe's `--ready` screen gate (what each page load waits for, and how a page without the frame's tag is
  judged) is now one module with its own tests. The probe's output is unchanged.
- `verify-screen --compare` checks every property of a node from one table: one row per property (a single radius
  and per-corner radii are one row, as are a single border width and per-side widths). Every gap ("not reported",
  null, unreadable, impossible) is worded in one place. Findings and their wording are the same as before, except
  for the fixes below.
- README: an illustrated demo loop under the intro (`assets/demo.gif`).

### Fixed

- `dtwin pull --help` now names the folder an `--as-library` pull really writes, `libraries/<slug>-<fileKey8>/`
  (it said `libraries/<slug>/`).
- `dtwin whoami` through a daemon too old to relay its socket stats no longer says no daemon is running.
- A component's `visuals.radius` in `design-system/components.local.json` is now written the way a page pull writes
  a node's radius. A fully rounded (pill) component used to show Figma's raw `1000000000`, and a resized one could
  show float dust like `12.000000476837158`. It is now half the shorter side with `radiusFull: true`, or the radius
  rounded to 2 decimal places.
- Docs: the npm page now lists every `dtwin pull` flag (including `--motion`, `--plugin-data`, `--shared-data` and
  `--no-assets`) and `dtwin version`, and says once how `--timeout` works. The Figma plugin README no longer claims
  token suggestions (`inferredVariables`) are exported, and the docs now agree on what blocks an audit, where
  generated token files go and where a library pull lands.
- `verify-screen --compare` now applies its element rules the same way to every property:
  - Padding on a leaf element, an inline element or a `<tr>` says why it is not compared even when the probe left
    padding out. Before, it said "the probe did not report this property" and counted as lost coverage.
  - The same holds for a TEXT's box width on a container element (a padded element, a `<td>`, a `<button>`).
  - A negative box width is a measuring artefact, as a negative width already was. Before, it was compared.
  - A per-corner radius on a leaf or inline element counts toward coverage, as a single radius already did.
  - A layer drawn in a hover state that renders 0×0 at rest now lists every property it states as not measured,
    including padding, per-corner radii, per-side borders and its copy. Before, only the single-value fields were
    listed.
- A waiver on one side of a border (`border-width (bottom)`) now matches within the border tolerance, as one on
  `border-width` does. Before, it had to match exactly.
- `/designtwin:verify`'s behaviour checks now open an overlay the way the interaction drive does: scrolled into view,
  the pointer on the click point first, and the same guards. An opener that is hover-revealed or only clickable while
  hovered used to end the dialog checks with "the check could not run", though the drive had opened it. The two
  probes also wait for a slow dialog by one rule: up to 0.5 s after it first shows.
- Hover points and the submit guard now see inside open shadow roots, as the click check already did. A web
  component's own button in a corner is no longer taken as a free hover point, and an element inside a shadow root
  is no longer reported as covered by its own host.

## [0.1.5] - 2026-11-01

### Added

- The Claude Code plugin has an icon: Bo, the Design Twin mark (#136).

### Fixed

- The npm description and the extract skill no longer say design data never leaves your machine. The Figma plugin
  sends it only to the local bridge, but your coding agent then sends it to its model. They now say what the README
  says: no REST API key, and no cloud service in between (#136).
- `dtwin list`, `pull` and the other commands no longer print "plugin connected — …" when no plugin connected. With
  Figma closed, or with a plugin whose bridge token does not match, they now go straight to the "no Figma plugin
  connected" error and its next step (#137).

## [0.1.4] - 2026-11-01

### Added

- Bo, the Design Twin mark. It appears in the README header, the Figma plugin window (beside the status line, so no
  control moves) and the repository's social card. `dtwin --version` draws it beside the version on an interactive
  terminal; piped output, `--json`, `NO_COLOR` or `TERM=dumb` get the bare version (#132).
- `docs/setup.md`: every way to install, what `dtwin init` writes, step-by-step setup for a coding agent, and
  upgrading (#134).
- This changelog.

### Changed

- The README is rewritten for first-time users: a 5-minute first screen, why Design Twin, and its known limitations
  and platform support (#133, #134).
- Each help page and hint now matches what the code does: `dtwin plugin uninstall`, all 15 MCP tools, the plugin copy
  `dtwin init` makes, the bridge token's section, the real marketplace name, and `design/export/` for manual
  downloads (#131).

### Fixed

- `dtwin init --mcp` gave the wrong next step: it said to enable the MCP server with `/mcp`. It now says to restart
  Claude Code and approve the server when asked; `/mcp` only shows its status (#134).

## [0.1.3] - 2026-10-31

### Fixed

- Homebrew installs the exact dependency tree the release was tested with: the npm package now ships a pinned
  `bun.lock`, and the formula installs from it with `--frozen-lockfile` (#128).

## [0.1.2] - 2026-10-31

### Added

- `dtwin plugin install` puts the Figma plugin in a per-user folder that never moves. You import it into Figma once;
  upgrades update it in place with no re-import (#123).

### Fixed

- The plugin tells you to reopen it with hot reload on. A live check found that Figma keeps running the old code when
  hot reload is off, and picks up new permissions when it is on (#127).

## [0.1.1] - 2026-10-31

### Added

- Install with Homebrew: `brew install its-magdy/tap/dtwin`. Each release updates the formula automatically. `dtwin
  init` and `dtwin doctor` write paths that survive `brew upgrade` (#121).
- The Figma plugin changes nothing in a file until the designer ticks **Allow edits** (#122).

## [0.1.0] - 2026-10-31

The first release on npm: `@design-twin/dtwin`, published from CI with provenance (#118, #119).

- `dtwin` CLI: exports a Figma file to `design/export/` through the Design Twin Figma plugin. It works on the free
  Figma plan with no REST API key. There is also a `dtwin serve` daemon, available on Windows over a named pipe (#61).
- `figma-mcp`: the same reads as live MCP tools, plus `figma_write`, the only write path.
- Claude Code plugin `designtwin`: the help, extract, audit-design, build-screen, verify and sync-design skills, with
  build-screen's core loop condensed (#116).
- Verify: compares a built screen with the design, including per-side borders and inset rings (#114), form-control
  values (#85), focus and hover states (#115), and the cause of size differences (#117).

[Unreleased]: https://github.com/its-magdy/design-twin/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/its-magdy/design-twin/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/its-magdy/design-twin/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/its-magdy/design-twin/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/its-magdy/design-twin/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/its-magdy/design-twin/compare/v0.1.6...v0.2.0
[0.1.6]: https://github.com/its-magdy/design-twin/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/its-magdy/design-twin/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/its-magdy/design-twin/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/its-magdy/design-twin/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/its-magdy/design-twin/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/its-magdy/design-twin/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/its-magdy/design-twin/releases/tag/v0.1.0

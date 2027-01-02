# Write plane — agreed design (ADR)

Status: **accepted, built** (the four ops `figma_write` started with are the baseline this replaces; setting a
node's variable mode by name, `setVariableMode` / `clearVariableMode`, is built; the tree spec, `createTree` — frames,
auto-layout and text, placement, checked whole — is built; design-system references in it — instances of a named
component with property values, variables, text styles, library imports under the consent gate — are built; patch by
id — `patch` with one row per field, `move` and `delete` (of the session's own nodes at first; of any layer within limits since decision 24), the batch put back when an
op fails (as far as it can be: not once Allow edits is turned off, and what stays, bar imported library items, is reported in `applied`), one undo per batch — is built; a spec from disk (`treeFile`) and a root `key` whose re-send updates the
result in place and replies with only what changed are built; source edits — `setVariable` and `setStyle` on this
file's own variables and paint, text and effect styles, a `patch` of a main component, a library's refused naming the
library, and the dry run's count of what follows (`writeImpact`) — are built; clone and patch — a `createTree` node
`clone` that copies an existing node with its own and its layers' differences (`edits`) — and repetition — an
instance's `rows` table and the root's named `fragments` placed by `use` — are built; the designing skill
(`claude-plugin/skills/design-in-figma/`, its grammar in `references/`) and the docs for the write surface
are built; starting from nothing — `createVariables` (a collection, its modes and every variable as one table, aliases
included) and `createStyles` (paint, text and effect styles whose values name variables), a name the file has updated
in place, both first in a batch so the specs and patches after them name what they make — is built; seeding them from
code tokens — `seedTokens`, a project's `tokens.dtcg.json`, `tokens.resolver.json` or `tokens.css` read by the MCP server into those
tables, modes included, the tokens it cannot map listed — is built; creating components — a `createTree` root of type
`COMPONENT`, or `COMPONENT_SET` from a variant table, its TEXT, BOOLEAN and INSTANCE_SWAP properties declared and its
layers wired to them, named by later specs and updated in place when its name is sent again — is built; images — a
paint `{type: "image", file}` or `{type: "image", hash}` — are built; capturing a rendered page as a screen —
`capture-page`, which writes a tree spec per viewport width and its images to disk for `treeFile` ops — is built; binding
the capture to the file — a `createTree` op's `bind: true`, which binds raw values to the file's variables and text
styles, and instances of the components the component map names, read in the write direction — is built; bulk patch
by rule — `patchWhere`, a patch of every layer a rule matches within a scope, its dry run counting per page with a token
the real run carries — is built; placement in a section, and a page or section a `createTree` makes (`section`,
`createPage`, `createSection`) — is built; prototype interactions and flows — `setReactions`, a layer's reactions in
the read form with destinations by exact name or id, and `setFlowStart` / `clearFlowStart` — are built; rich text — a
TEXT node's or a patch's `runs` in the read form (decision 23) — is built; moving and deleting layers the agent did not
create, within limits and with a delete of one always reviewed (decision 24), is built; checking a captured screen once
written against the page it came from — `capture-page --verify`, the verify step's own expect, probe and compare
(decision 25) — is built; raw SVG input — a tree spec node `{type: "SVG", svg | svgFile}` drawn by Figma's SVG import,
its markup checked as untrusted (decision 12) — is built; swapping a layer built by hand as a copy of a component for an
instance of it — `replaceWithInstance` (#239) — is built; pinning a question to its layer as an annotation — `annotate`
(decision 28) — is built)
Date: 2026-11-11

This document records the design agreed for letting an agent write to a Figma file at the lowest token
cost. It complements `ARCHITECTURE.md` (the read/write planes, the consent gate) and `SECURITY.md`.
Where the two disagree once a step below lands, that step updates `ARCHITECTURE.md`.

## Problem

`figma_write` started with four ops (`createFrame`, `createText`, `setFill`, `setText`; the baseline). Every node is one op
carrying a `parentId`, so a tree is built by create, read the id back, create the children. A screen costs
a round trip per level and an op per node, colours are raw hex, and nothing can use a component, a
variable or a style. The cost grows with the node count in both directions: ops out, ids back.

## Scope

In scope first: **compose new screens from the existing design system**, and **patch existing nodes**.
Then, on the same pieces: **starting from a file with no design system** (create variables, styles and
components), and **from an existing app to Figma** (capture a rendered page as a screen).

### Starting from nothing

A file with no components and no variables is the expensive case: every part is described node by node,
and every value is raw. The route is never to draw screens from raw shapes. It is to get a small design
system first, then compose from it by name:

| Starting point | Route |
|---|---|
| A ready-made library can be enabled in the file | compose from it by name; nothing else is needed |
| The project has tokens in code | `seedTokens` reads them (DTCG, a DTCG resolver, or CSS custom properties) into the variable and style tables, landed from disk at almost no token cost (built) |
| Truly blank | create the variables and styles as one table, create a small kit of components once, then compose |

A set of variables or styles is sent as one compact table, not an op each. A component is a tree spec
marked as a component, with its properties declared. Both update in place when sent again.

### From an existing app to Figma

Someone has a working interface and no Figma file for it: an app an AI design tool generated, a
prototype, their own product. The route is mechanical, so the model types none of the values:

1. A script opens the running page, reads what was rendered with the probe the verify step already uses,
   and writes a tree spec to disk. Flex and grid arrive as auto-layout, text as real text.
2. `figma_write` lands the spec from disk. The result is faithful but plain: raw values, no components.

As built (steps 1 and 2): `claude-plugin/scripts/capture-page.js` (`design-to-code/capture-page.ts`) opens a page URL
in the project's own Playwright chromium, resolved and launched as the verify probe does (`probe-browser.ts`), at one
or several `--width`s, each in a fresh context with the probe's init script; it waits for the load, the fonts, an
optional `--ready` selector, scrolls through the document once (half a viewport at a time, over the height it had at the
start, at most 10 s: content shown on scroll is there, and a feed that keeps growing is noted, not chased), waits for a
quiet DOM, and captures the whole document's height (or one `--root` element). A
walker (`probe-capture.ts`) reads which elements show and their layout facts (`flow-start` / `flow-end`, Chromium 159's
names for `flex-start` / `flex-end`, under the older names); the probe's reader (`measureElements`)
every visual value; CDP says which font family Chromium drew each text with. A button, text field, text area or list the page gives no border,
background or corner radius is drawn by the browser, not as its computed style says (2 px `outset` or `inset`, square): which
controls are is asked in the page with a rule in the first cascade layer that any rule of the page wins over, and what one looks like is read
off a picture of a default control of its kind in the same browser (`capture-button.ts`). One that keeps the shaded border
under a background of the page's gets the mean of the shades it is drawn in, as a stroke has one colour (#519); a border
of another style than solid, or in several colours, is counted as approximated on any element (`border-style`,
`border-colors`). A control's words lie in the browser's own shadow tree: CDP gives their box, the box they are laid out in and
their font (`probe-control.ts controlWords`), never their characters, and the spec puts them there. A text CSS masks outside a
field is masked for the time of each page read: its text nodes hold the dots it shows (`page-runtime.ts maskedText`) until the
microtask after it, before any script of the page runs (#536). A `MutationObserver` of such a page is told of the change and
finds the text as it was; a page that masks no text is not touched. What the browser draws in a form control is in
no text of the page either (#528). A value the field hides (a password's, or `-webkit-text-security`) is written as the dots
it draws, one per letter: they are made in the page, so the characters never leave it, nor do they in the
properties of a mapped component. A list box is a frame with a frame per option in view (its label in it) and its groups'
labels; the options it is scrolled past are counted as skipped. The browser's word on a submit or reset button without a value
is read over CDP from its own shadow tree. A select's arrow is read off two pictures of the select, one with the arrow black
and one with it white: what differs is its shape, painted in the select's colour as a picture 4 times its size, in a
layer named `arrow` (`capture-control.ts`). A text area's `resize handle` is read the same way, with what lies under it black,
then white. A meter or progress bar is a picture, as a check box is. A control's words that just fill their box (a
button as wide as its label) get 2 px more, as Figma can need up to a pixel more than the browser and would wrap the last letters away. The pure converter (`capture-spec.ts`)
maps flex to auto-layout (a reversed direction reverses the children, stretch and grow become `alignSelf` and
`grow`), a grid of one column or one row to a column or a row and one of several columns to a wrapping row of
fixed-width cells (an irregular grid keeps its children's positions, noted); every such auto-layout is checked
against where the page put the children (gap, padding, justify, alignment, Figma's line breaks, to the px) and one that
does not reproduce them — a margin, `margin: auto`, a grid row taller than its items, a reversed flex wrapping onto
several lines — is not written, its children keeping their x/y (counted as approximated); block flow to a frame whose children keep
their x/y, absolute children of an auto-layout frame to `absolute: true`, an element of inline text to one TEXT
(words an inline element styles otherwise keep their font, size, colour, spacing, case and underline as `runs`; what no
run says is counted as `mixed-inline`: a word off its line's place (`sup`, `sub`), with a line over it, a gradient or a colour a spec cannot say, or a text of
more than 500 runs, written in one style; several lines with a bigger word in one keep every style, but Figma spaces such
lines otherwise than the page, up to about 3 px seen, counted as `mixed-size-lines`; in a candidate component, a text that follows a property is in one style too)
and text beside blocks to a TEXT per run (two when it starts beside an inline icon and
wraps below it), a single line to a TEXT that hugs it (or keeps its box's width: aligned in a wider box, stretched or
grown), several lines to their box's width (text beside blocks or an icon: the width the page wraps it in, less a float or a
flex or grid neighbour beside it, not that of its widest line; a paragraph beside a float the same, on one line too when
text-align places it; its widest line's where the page does not fill its lines), except that lines which come only from line breaks hug a box they fill.
Figma can need a little more for a line than the browser (measured on 1100 widths, 11 to 64 px in six fonts: at most a quarter of a pixel and a thousandth of the line, never less), and would break a full one inside a word or send the last item of a full
row to the next line (#492, #395). So a box a line fills is wider by 0.4 px and 0.15 % of the line (`extra` in `capture-spec.ts`), but no wider than halfway to where a line would take the next line's
first word; the walk measures both widths (`LineFit`; not known, as in preformatted text or over 20,000 words: a quarter of a pixel more, half where the line fills the box exactly). It grows on the side
text-align leaves open, on both when centred. In an auto-layout a text that follows its frame's width can be no wider than the frame (a layer beside it with a negative gap gives it nothing), and it stays such a text: the line gets that room from letter spacing (`fitted`).
Figma counts the letter spacing of the space it wraps at with the *next* line's width, and draws none of it, so the space before a full line has that much less: no letter moves, no layer is added, and the text wraps again in a narrower or wider frame.
That holds only while the next line's first letter would still fit on the line before (measured live). Else, and in a paragraph's first line, a space inside the line is that much narrower, or, in a line of one word, its letters: which is what Figma draws the line wider by.
The same rule keeps `word-spacing` from being counted twice, and a word off the line above where the page's padding does. With `bind`, only what is spaced otherwise is out of the text style. A word that is all of a line keeps what its padding on the page does by a character that does not show after it (below), not by a wider space. A single word that just fills its item hugs. A word longer than its item
goes over its edge at its own width (in a row, in a frame of its item's size).
A space, or the letters of a line together, get no more than 1 px and that allowance for this (`LEEWAY`), so nothing shows when the text wraps elsewhere. What that does not hold is written as if none of this were there, from that line on, and counted: Figma parts a path or an address after a `/` (`FIGMA_PARTS` in `text-spacing.ts`, measured live),
and starts a word longer than its box on the line before, where the browser does neither. A word its end padding keeps off a line has that padding uncounted on its own line in Figma (measured live), so the line's last space gets it back, or it is counted too.
Lines that no such spacing holds (in a block too), those of a centred text beside a longer word, and words the page parts anywhere (`word-break: break-all`) are counted as `tight-text`.
A text that hugs is in a frame of its
item's size where a pixel more would move something: in a wrapping row that is full, a grid of several columns, a row whose growing item is full. A text with room gets no frame. Nor do the texts of a full
row that does not wrap: nothing in it can drop, what follows moves by a pixel a text at most, and in frames they would no longer push each other when edited. The widths of a wrapping line's items (each rounded to
0.01 px) and its gaps add up to less than the row's inner width: the widest item gives what is over.
What an inline element draws behind its words (its background, border and corners: a `<code>` chip, a `<mark>`) is a frame named by its tag behind the text for each line it is on, in the text's frame
(`absolute` in an auto-layout); the check compares each with the element's box on that line. They do not follow the words when those change. A gradient, picture or shadow there is
counted as `inline-paint`. A page too big for one spec only with all these layers gets as many as fit, in the page's order: first the frames that hold full rows, then the padding beside single lines and the boxes behind words.
What is left out is counted, a row each (`tight-text`; also a line that fills its box with no place for the room), a text each (`inline-gap`) and a box each (`inline-box`).
A text that a float leaves lines of several widths (one that goes on below it, beside floats of other heights, or that a float
stands in the middle of) becomes a TEXT for each width, in a frame for its element, as a Figma text has one width; it stays one where one box breaks
every line as the page does (lines of their own breaks beside a float they do not reach). The room a float takes is its margin box where it is
laid out, whatever moves it (`position: relative`, a transform); beside a `shape-outside` each line is a TEXT; a `::before` float
takes room too, and a letter floated by `::first-letter` is a TEXT in its own style (in a frame `first-letter` when it has a background or border). The page paints a float over the backgrounds
and borders of the blocks around it, so the layer that holds one comes after every sibling that paints under it, and a list marker drawn over a float after that.
What Figma cannot show is counted: `justified-line` (the page spreads the last line beside a float to both edges, Figma no line that ends a text),
`hyphen` (the page parts a word with a hyphen of its own where such a text ends: the text has it as a character), `float-order` (layers no one order can show: words
over a float in a paragraph whose background is under it, a painted block whose float sticks out over a sibling the block itself covers), `float-text` (the room a float takes
is not known: in columns, in vertical text, turned or scaled by `rotate` or `scale`, under a 3D transform). A tab in a text beside a float or an icon is as many spaces as fit in it on the page, to the nearest one.
What CSS puts between and before the letters is written where a text in Figma can have it (#538). `word-spacing` is letter spacing on the spaces; the padding,
margin and border of an inline element (`<code>`, `<kbd>`, a link), and the room of a word that does not show, are letter spacing on the character before
(`design-to-code/text-spacing.ts`; read as the distance between the two letters on the page; between words that run in different directions, as the sides that lie between the two elements, on the space there). A run never
ends inside a character (an emoji of several parts, a letter with its marks). Figma draws a character's spacing at its right, also in words read from the right, so there the room goes to the space beside the word. A line under
the words goes on under their spacing: the room beside underlined words is the next space's.
Figma draws no room before a line's first letter, and none after a paragraph's last (it does count the last letter's spacing of a line it wraps when it centres that). A text of one line stands at the page's place, and in an auto-layout is in a frame
with that room as its padding. At the start of the text or after a line break it is that paragraph's indent (`runs[].paragraphIndent`), also in centred and right-to-left text. In a text of several lines nothing else says it before a word that
starts a line the page wrapped, nor after the last letter of a paragraph that is centred or at the right: there, and between two underlined links with no space between them, the text gets one character that does not show, a word joiner (U+2060), with that
spacing. It takes no room itself, no line breaks beside it and no font lacks it, so the room goes with its word when the text wraps again. Editing the text by hand, it is one more step of the cursor beside that word. The export has it in the text's
characters; `verify-screen`, `capture-page --verify` too, compares without it, and a build needs none. No other text gets one. Words that do not show and take up the start of a line: that line is a TEXT of its own.
The letter spacing after the last letter of a line that is centred or at the right is such room too, from 0.75 px. A text whose first word runs the other way than the page says is read that way by Figma, and counted (`text-direction`).
A line with words of another font (`<code>`) can be further below the last one on the page than the text's line height, where Figma puts it as far as the highest line height on it: a space of such a line, or a letter where it has none, gets the page's height (`WalkSpace.highs`), in a text
that would be more than 1.5 px off without. So the first line and the last are where the page has them, and the boxes behind the words too.
Figma aligns all children of an auto-layout alike: of `alignSelf` it honours only `stretch` (measured live, on texts, frames and shapes). When every child has the same `align-self`, that is the layout's alignment; an item with one of its own is in a frame, `aligned`, that stretches across and aligns it, and
passes `grow` on; the item hugs or fills as it did and its siblings stay. An export states no place in an auto-layout, so `capture-page --verify` works that item's out from the frame and compares it with the page's.
A text that hugs is a whole number of px wide in Figma, so each one in a row moves what follows by up to a px. `capture-page --verify` takes that off the place it expects of a text: the difference between those texts' widths in the file and on the page, a px each at most
(`capture-verify.ts` `roundedRows`; not in a row that wraps). The usual 2 px are allowed on top of that, so an item that really moved is still a difference.
So is `text-indent`, on the first line of the block only, and the room of a list marker inside the item; a hanging indent (negative), and one in centred, right-aligned or right-to-left text, makes the first line a TEXT of its own. A `::first-letter` that does not float and a `::first-line`
are runs in the style their rule gives them (`initial-letter`: a TEXT of its own, at the size its lines make it, the lines beside it a TEXT as beside a float). Lines the page does not
fill (`text-wrap: balance`, `pretty`) are as wide as breaks them alike, or a TEXT each; a word parted by the page's own hyphen ends a TEXT, which gets a `-` (`hyphen`): it is one line, not text that wraps. Text in a see-through colour with
nothing else to show it counts as hidden. A text beside a block is written in the font of its own characters, never of the block's (#511). Under CSS `zoom`, and under a `scale` or `transform: scale()` that is even on both axes,
every size is as drawn: computed lengths come before both (#541; `window.__dt.sizes`, for the capture and its check alike). An uneven scale, a turn or a skew is counted as `transform`. Words in an inline element with `opacity` have a colour that much clearer. Text in CSS columns is a TEXT for each column it is in, at that column's
place and width (with a float in the columns it stays one, counted as `float-text`). A text of more than 500 runs with its word
spacing keeps its styles and loses that spacing (`word-spacing`).
A list marker maps
to a TEXT beside its item, a textarea to its lines, text cut off with an ellipsis to a truncated TEXT; text its box does
not draw from the top (a button, a table cell, a grid's `place-items`) to a frame of the box with the TEXT at its line's
place; borders and rings to strokes, radius,
opacity and clipping as they are; an element with no paint and one child of its box collapses into it. A weight is
named by Figma's common style names (400 italic is "Italic"); a font the file lacks is refused by the plugin's own
check, which lists every missing font with the closest the file has, and is never swapped. One font is written in
another's place, by the capture and not by the write (#543): the font a platform draws a generic CSS family with, where
Figma does not offer it. That is Courier, which Chromium on a Mac draws `monospace` with: it is installed there, Figma
lists no Courier, and so every page with a `<pre>`, a `<code>` or a plain `<textarea>` was refused whole with nothing to
install. The rule protects a font the page's author named, and `monospace` names none, so such text is written in
Courier New: the same advance width (0.6 em), so every line breaks where it did, with lighter strokes. It applies when
the font drawn is Courier, is the platform's (no `@font-face` of the page, also none that loaded and is named before
the generic family, which can be Courier by `src: local()`), and the text's own `font-family` names `monospace` and
does not name Courier; a font named before `monospace` that the browser lacks falls through to it and is treated the
same, and the report names it. The stand-in has a regular and a bold face, so 600 and more is Bold and anything less
Regular, as the browser draws them; oblique is Italic. Where the page's line height is `normal`, the text gets the line
height the browser drew (its lines' height; a control's, that of its words), since Courier New's own is higher. Each
such text is counted as approximated (`generic-font`), and the report's `notes` say which font stands for which and that
Courier New is the one to enable in a file that lacks it. A page that names Courier itself is written in Courier and
still refused where Figma has none; `notes` says so up front, and to name a font Figma has (or the generic family
alone) in the page's CSS. `capture-page --verify` compares such a text as the stand-in, in its weight and with the
font's own line height, and lists its look as not compared (`probe-fonts.ts` `genericPick`). Pictures the page loaded
are saved as they are when Figma takes them, anything else (WebP, AVIF, SVG, an inline `<svg>`, a `<canvas>`) as a
PNG of that element alone (everything else hidden for the shot, transparent where it draws nothing), under `design/capture/images/<sha256>.<ext>`, and painted by `file`. What the page has but does not show is
skipped and counted: `display: none`, a collapsed box that clips, a closed `<details>`, `content-visibility: hidden`; open
shadow roots and their slots are read as they show. Each spec must pass the tree
spec's own check before anything is written; one over 500 nodes or 40 levels, or pictures over all widths (one batch) past the
32 MB batch cap, is refused (capture part of the page with `--root`). Its root is keyed `capture:<name>@<width>`, so
a re-capture sent again updates the screen in place. The report (`<name>.capture.json`) lists every font up front and
counts, with sample paths, what was dropped (pseudo-element content, transforms, filters, the shadows and gradients Figma cannot
draw (below), list markers that are pictures, a button label or a select's arrow that could not be read: not captured) or approximated (the summary line has the totals), and the ops to send (several widths: one batch, all or nothing).

Shadows and gradients (#298) are read as computed strings by the walk and converted by one pure module, `design-to-code/css-paint.ts`,
which the check uses too. The rules:
- `box-shadow` and `text-shadow` become `effects`: offset, blur (Figma's radius) and spread one to one, in reverse (CSS paints the
  first of a list on top, Figma the last). A ring that was read as the stroke is not a shadow as well; what is beside it is.
  A text's shadow is on its TEXT, wherever the page sets it; a text whose words have several, or are
  not all as see-through, gets none (`mixed-inline`); an opacity round all of its words, or a placeholder's, fades it with them.
- Figma draws a spread only on a frame that clips and has a fill. A frame nothing sticks out of (no child, text, shadow or
  ring, nor a square corner over a round one), and with nothing over the stroke inside it, which a frame that clips draws over its
  content, gets `clip: true`; any other keeps the number and is counted (`shadow-spread`).
- An inset shadow beside a border, and an outer one beside a ring or outline outside, are written with another spread than the page's,
  on a frame that clips (measured live: pixel for pixel the page's). CSS starts the first inside the border, Figma at the frame's edge, under the
  stroke: its spread is bigger by the border. CSS shadows the box, Figma the box with its outside stroke: that spread is smaller by the
  ring (`spreadBy`). So a `shadow-md` in a `ring-1` has not the spread of its effect style and is not bound to it: the
  report's `notes` say on how many layers a shadow was fitted so, and the write counts each under `unbound`. Written near, and counted,
  where that does not hold: a border whose sides differ (by the thinnest), that one sees through or that is not written, a frame that cannot
  clip, a shadow the page paints over an inside ring on a frame that clips, one under an outline centred on the edge (not measured: always counted) (`shadow-inset`); a ring one sees through or that a shadow is painted over, a
  frame that cannot clip (`shadow-ring`).
- A layer has one stroke. A line along one side drawn by a hard inset shadow is that stroke, unless the box has an outline that can be
  written (inside, outside or centred on the edge): the page paints the outline over the line, so the outline is the stroke and the line
  stays an inset shadow, counted as any inset shadow under that stroke is. The same holds where several rings leave the stroke free.
- What Figma draws otherwise whatever is written is counted where it can show: an inset shadow over something in the box, which the
  page paints under it (`shadow-over`: only when what is captured inside lies where the shadow is, its blur included); the shadow of a frame that does not clip follows
  what sticks out of it (`shadow-children`); the shadow of a box filled only by pictures or gradients one sees through follows what shows
  of them (`shadow-picture`). A picture's bytes are read for that (`picture-alpha.ts`; what the box or its round corners cut off does not count); one
  that may be see-through but is not read (a palette or 16-bit PNG with alpha, a GIF with a see-through colour) is counted as `shadow-picture-unread`.
- `linear-gradient`, `radial-gradient` and `conic-gradient` that fill their box once become gradient fills in their place among the
  images: angle, corners, sizes, places in % and px, hard stops, stops outside the box, `background-origin` and a bigger
  `background-size` are worked out as CSS does (each held against the browser's own pixels in `test/capture-paint.test.ts`).
  A see-through stop is written in its neighbour's colour, as CSS mixes it. `<body>`'s gradient is the page's, on the root frame.
- Written, but only near, each counted as approximated: a colour hint (`gradient-hint`), mixing in another colour space than sRGB,
  which is what Tailwind 4 asks for (`gradient-space`; also the longer way round the hues, from a colour to itself), two hues of different opacity (`gradient-alpha`), a gradient under a
  see-through or dashed border, where the page starts it again (`gradient-edge`).
- Not written, counted as dropped, with how many of which in the report's `notes`: a repeating or tiled gradient (stripes, a dot grid; also a
  page's own when the page is shorter than its window), one with `background-attachment: fixed`, `background-clip: text` or a
  `background-blend-mode`, a colour or form that is not read; the shadow of a box that paints nothing (Figma would shadow
  its contents); an inset one under a picture; those of a component's instance, whose look is the component's. A background picture
  that is neither a `url()` nor a gradient (`image-set()`, `cross-fade()`) is counted as `image`.

3. Values that equal a variable or style in the file are bound to it, and an element the component map
   names arrives as an instance. The component map is used in the write direction: a code component and
   its props resolve to the Figma component and its property values.

As built (step 3): the ops `capture-page` prints carry `bind: true`. Before the batch's names resolve (and before a keyed
re-send compares its spec with the last one), the plugin gathers the file's local colour and number variables — each
by its collection's default mode, through its aliases, with its scopes — its local text styles, and what the create
tables earlier in the batch make (`figma-plugin/src/bind.ts`), and the pure binder (`bridge/src/bind-values.ts`) rewrites
every raw value equal to exactly one of them into the spec's own reference fields: a solid paint's colour
(`fills[i].tokens.color`; a text's font colour through `tokens.fills`), the stroke colours (`tokens.strokes`, all or
none), the gap, the wrapped tracks' gap, each padding side and the radius (`tokens.<field>`), and a text's font
(`styles.text`, when family, style, size, line height, letter spacing, case and decoration all equal, and no run of the text
is in another family, size, line height, spacing or case). A colour is equal
by its 8-bit RGBA, a number within 0.01. A variable or style is named by its name when that is its alone in the file
and the batch (so `seedTokens` and the capture land in one call, and the same batch sent again names each one as the
first send did: a keyed re-send is unchanged), else by its id. Several equal: those whose scopes leave the field out go, then
those whose name has no word for the field (when one has), then a variable another candidate aliases; still several,
the value stays raw and the reply lists it (decision 15). A node's one solid colour (or its one stroke colour) that no
variable equals binds to the one local paint style of exactly one visible solid paint equal to it (`styles.fill` /
`styles.stroke`, #237); a style with an image, gradient or video paint, or several paints, is never a candidate. A
node's effects, all of them in order, bind to the one local effect style whose effects equal them (`styles.effect`); a
style with a hidden, blended or variable-bound effect, a progressive blur or another kind of effect is never a
candidate, and a node whose effects name a variable is left as written. Sizes, opacity, stroke weights, pictures and an
effect's own values are not bound. The bound refs resolve through the same resolver as any
written by hand, so the batch stays all or nothing and one undo step. The reply's `bind: {bound, instanced, unbound,
ambiguous?, styles?}` replaces `unbound` (decision 20; `styles` lists each node bound to a paint or effect style); a dry
run a plugin answers carries the same.

Instances: the capture's walker reads each element's code component — its `data-component` (`Export` or
`module#Export`, props in `data-props`), else a React development build's fibers (the composite components whose only
host node is the element, outermost first: one that renders several roots, a fragment, is never taken for one of them) — and the first one the component map names (`design/codeconnect.local.json`,
or `--map`) is resolved in the write direction (`design-to-code/code-usage.ts` `figmaUsageOf`: enum values inverted, a
boolean as it is, a `children` string from the rendered text, the `when` values of the one variantOverride whose code
target is the element's and not the entry's own — a value decoded from a code prop the element passed wins, warned when
they differ; a code prop the element does not pass reads back as the one option the read direction writes no code prop
for — mapped to null, or the default with `omitDefault` — else it is left out; a property mapped under
its whole key `Name#1:2` is written under that key, so two properties of one name are told apart, a variant axis going by
its plain name; what cannot be read back is left at the component's default and warned). That element lands as an INSTANCE (by the entry's key, else id, else name) at its
place and size, nothing inside it captured — an inline one too (it is never folded into the text around it), and a
`--root` element the map names is that instance inside the keyed screen frame; a component the file lacks refuses the
batch with candidates, as any name does. A slot (an instance prop the entry maps, `kind: "instance"`) is set to the component the map names for the code component the element puts in its `codeProp` (else `slot`): a component element passed as that prop (a React dev build's fibers) or a string naming one (`data-props`); one left empty or holding a component the map does not name keeps its default, warned, and the dry run's `slotsLeft` counts it (an instance of a library component as `unread`). A swap to a library component the file lacks is imported with the batch. Parts repeated with no component are
listed in the report as candidate components, each written as a `COMPONENT` spec (a TEXT property per text that differs)
for a `createTree` of its own; making one does not replace the captured copies — swap them for instances (`replaceWithInstance`), or map it, then capture again.

With tokens seeded from the code first, this is the whole route from an app to a design system plus its
screens.

## Decisions

### How a write is expressed

1. **Tree spec for creating.** One nested document describes a whole screen and lands in one call. It
   carries no ids, no `parentId` and no references between ops.
2. **Patch ops for changing.** Existing nodes are changed by id, through a typed op table.
   A text's `font` is set in place (#558): each field the patch gives on the whole text, the ones it leaves out as they
   are, run by run (a family alone keeps each run's weight, and every font that makes must load; a weight alone keeps the
   variable-font axes its style does not decide: `wght` goes, `slnt` and `ital` when the old or the new style name says
   italic or oblique, `wdth` when either says a width). A text with a text style on it, or on a part of it, refuses the fields the style decides: a raw font would take it out of the design system, which
   a patch does not do by the way. Another style (`styles.text`) or an edit of the style (`setStyle`) says what is meant.
   `align` and `valign` are no style's and are set. `font.color` is refused: `fills` is the colour's one field.
   A font is looked up before the batch runs; a patch's and a rule's `font` in the dry run too (a patch's `runs` and a
   copy's edits, like a tree spec's fonts, only when the write is sent). One given without its family or its weight takes
   the rest from the text, so after an op of the batch that can change that part of that text's font (a rule counts whatever it matches: that is not
   looked at here) it waits for its own op (`patch.ts` `fontsLaterAt`; a run's and a copy's too), and a missing one then puts the batch back.
3. **No eval.** The plugin never runs code an agent sent. Every write is a row in a fixed, typed table.
4. **Write is the inverse of read.** The spec uses the field names and the compact one-node-per-line form
   of the read export, with defaults omitted. A field the read form has that a write cannot set is
   refused by name, never dropped.
5. **Design-system references are the default path.** A spec names a component (with its property
   values), a variable or a text style; the plugin resolves the name against the file. A component or
   variable key is accepted as exact. Raw values are accepted and counted in the reply as unbound.
   Importing a library component or variable is itself a write, so it runs only under the consent gate.

### The cheap route for each job

| Job | Route | What it costs |
|---|---|---|
| New screen | tree spec with design-system references | one call |
| Several similar screens | clone a node, send only the differences | the delta |
| Fix one node | patch by id | one small op |
| Same change on many screens or pages | one patch with a match rule and a scope | independent of the match count |
| Colour or brand update | change the variable or style once | one op; Figma propagates |
| Fault in a repeated part | patch the local main component once | one op; instances follow |
| Wire screens into a prototype | `setReactions` on each layer that reacts, `setFlowStart` on a flow's first frame | one op per layer, after the screens exist |
| Pin a question to its layer | `annotate`, only when the user asked | one op per question |

6. **Clone and patch.** A spec node may say "copy this node, with these overrides": `{clone: id, edits}`, the
   node's own fields a patch of the copy and each edit a patch of one of its layers (by id, or a name unique in the
   source). Built: `figma-plugin/src/clones.ts`.
7. **Repetition.** An instance takes a table of per-row property values (`rows`, optionally with `columns`); a
   fragment defined once in the spec (the root's `fragments`) is reused by name (`use`, with `edits`) for parts that
   are not components. Both are expanded before the spec is checked (`bridge/src/tree-expand.ts`).
8. **Bulk patch by rule.** A patch may select nodes by a rule (text equals, fill equals, uses a variable,
   is an instance of, name matches) within a scope (selection, page, listed pages, file). Its dry run
   answers with counts per page and a few samples, never the full match list. A real run above a
   threshold must carry the token its dry run returned.

   As built (#171): `{op: "patchWhere", where, scope?, set, token?}` (the pure check, words and token in
   `bridge/src/rule-spec.ts`; the file side in `figma-plugin/src/rules.ts`). `where` holds any of `text` (a text's
   characters equal), `fill` (a visible solid fill equal by its 8-bit channels and opacity), `variable` (bound to it,
   directly), `instanceOf` (an instance of the component or its set) and `name` (`*` is any run of characters), all of
   which must hold; `scope` is `"page"` (the current one, the default), `"file"`, `"selection"` or a list of pages. Layers
   inside an instance, a main component or a set are never matched (patching the main component is the source edit). A
   page, variable or component name resolves under decision 15: the variables are the file's own and those layers in scope
   are bound to, the components those its instances in scope are of. The dry run's step is `match: {total, pages,
   samples (3), token, needsToken}`; the token is the match count and a hash of the rule, scope, `set`, the sorted ids
   with each one's page, and a salt of the plugin session, so it stands for this change on these layers until the plugin is reloaded. A real run over 25 matches (the review's layer limit) without it is
   refused, as is one whose token no longer matches, one that matches nothing and one over 2000 matches. Each match then
   resolves and applies as a patch by id (`patch.ts`): a misfit refuses the batch, counted with three named; each keeps
   what it replaces, so the batch is put back whole and stays one undo step. The reply is `{matched, pages}`. A locked
   match is skipped and said (decision 27).
9. **Source edits.** An existing local variable, local style or local main component may be changed; the
   dry run reports how many nodes or instances follow. Anything that lives in another library file is
   refused, with that file named.
10. **Spec from disk.** `figma_write` takes the spec inline or as a path. A spec a script produced costs
    no model tokens to send, and a corrected one is re-sent without retyping it. Writes stay on the MCP
    server; the CLI gets no write command.
11. **Re-send updates in place.** The spec root carries a key the plugin stores on the node. The same key
    sent again updates the earlier result and reports only what changed. Each node a keyed spec builds is stamped
    with the key and with its own node id: a copy the designer makes of one (Duplicate, copy and paste) carries the
    stamp but not its own id, so it is the designer's, never matched to the spec nor removed by a re-send.
    Which child is which (#285, `bridge/src/tree-match.ts`): by `handle`, by a name only one child on each side has, by an
    identical spec, then between those by the in-order pairing with the most in common — words first, fields where there
    are none; place alone decides only when nothing else does. Each layer is read once per re-send, and a whole subtree is
    compared by a short id from one table for the old and the new tree (#416). Two rows are compared at most once
    per frame. The in-order pairing leaves out rows far from each other when a pairing already found is worth more than any
    with them could be (#421). The plugin marks the layers the designer changed by hand
    (`hand-edits.ts`: words, colour, name, opacity, visibility, as far as the stored spec tells): a pairing that is no better than another is
    refused when one of them is involved, since their edit could land on the wrong layer, and the error gives the way
    out (the same spec with handles, then the new one). A lone child whose words all changed is taken as the same layer,
    with a warning. A plain text's `font` is set in place (only the fields that differ); what still needs a new text (its
    runs, truncation, sizing mode, a dropped style) carries over hand-edited words, colour and name the new spec does not
    change, with a warning, and is refused when new `runs` leave the edited words no place.
    Nothing else the designer set by hand is carried, so each such edit is said (#320, `hand-edits.ts` `lostBy`), on the
    review card they approve as well as in the reply's `warnings`: "'Total' is built anew, and what was set by hand on it
    (font size and line height) is lost". Read for a text: its font, size, line height, letter spacing, letter case,
    underline or strikethrough, text style, link and list, on the whole text and on part of it (each character is held
    to the run of the stored spec it is in, or, on words typed since, to every run), its paragraph spacing and indent,
    alignment, opacity and visibility, and its words, colour and name when the new spec changes those too. A text in a
    text style is held to the style. The batch resolves only the styles the new spec names, so for a text whose style
    the new spec drops (one cause of a text built anew), the styles the text is in are looked up by id before the update
    is planned, and the result is read again after that wait: in none of the name its stored spec gives, the text was
    taken out of its style or put in another, and "text style" is said (also when the style was renamed since). Read for
    a text and a frame alike (`lookEdits`), against what a build of the stored spec leaves: the stroke (its paints or
    paint style and, where one is drawn, weight, sides, dashes, and the side of the edge, which for a text is held to
    the spec only when it says one), the effects (or effect style), the size on each side the spec fixes (a side that
    follows the content, the parent's auto-layout or a sizing mode has none; how a text's box follows its words, and its
    truncation, count as its size and "truncation"), a turn, constraints and a blend mode (no spec
    makes those three, so any is lost); for a frame also its fill, corner radius, auto-layout (on or off, direction, gap,
    padding, alignment, wrapping), size limits and clipping. Prototype links are not among the hand edits: no spec
    makes them either, but a `setReactions` op does, and nothing recorded says whether the designer drew one or an op
    set it. They go with a text or a frame built anew whoever made them, so the card says that apart, and of the layers
    inside it too ("the prototype links on it and on 1 layer inside it are not made again, whoever made them"), and
    the reply says to send them again with `setReactions` (`hand-edits.ts` `linksLost`). Annotations go and are said the same
    way, with `annotate` (`notesLost`; an instance's that its main component has too are not). An edit is lost when
    the layer is other than the stored spec made it and other than the new spec makes it: one the new spec gives it too
    is not said, nor is anything on an update in place. Any other layer built anew (an instance of another component, a
    drawing, a copy, another kind of layer) takes nothing over: said the same way, with every layer of the spec inside
    it counted that has any of the above changed (a frame that becomes a text takes its layers with it), and for an
    instance what Figma lists as overridden, inside it and on the instance itself (a fill, stroke, effects or corners
    of its own; not words and visibility a property decides, and not its size, which Figma lists whenever the spec
    gives one: that is read against the spec's `box`) and its component properties (`propEdits`): each held to the value
    the stored `props` give it, else to the default of its main component, which is looked up before the update is planned
    and read as it is now; a swapped layer by the names a spec can give that component. One the component no longer has, or
    that cannot be told, is not said. Not read, because nothing recorded says what a build left
    there: an instance swapped for another component, a variable font's axis changed alone (a read gives every axis, and the
    value the named style has is not known), the layers of a drawing (its markup's) and a copy with its layers (its source's, as it was then; of a copy,
    only the name, opacity and visibility its own spec gives), a layer's place and its order in its frame, and smaller
    settings no spec gives (layout grids, export settings, corner smoothing, a list's nesting level). A number the spec
    once bound to a variable and a later update unbound keeps the variable's last value, so it reads as set by hand.
    The applied reply's `warnings` and the dry run carry the card's sentences word for word (#558, `lossSaid`), each after the
    layer's place, its id and why it is built anew (`rebuildsSaid`). Both plan through `readPlan` and `readLosses`; the dry run
    resolves the text styles the spec names and loads no font. The dry run cannot know a new layer's id, so the sentence has
    the old one and the reply maps it to the new (`rebuilt`).
    Both also list every layer that is other than its stored spec (`handEdits`, `handsOf`), each change under what the write
    does with it: kept unless the update sets that field, replaced when it does, lost when the layer goes or is built anew
    without it, or when new words leave a part's formatting no place (they take the first character's). It goes by the
    word: a stroke whose colour alone the update sets is replaced, and so is any property the spec gives when one of them
    changes (`props` is set whole). Nothing recorded says who made a change, so a `patch` of
    the agent's own counts. One the new spec makes too is left out, and a component set's own frame, which Figma draws, is not
    read. It is read once the batch is to run, before its first op, and not for the card. The list is always on: it reads each layer
    once more, about 20 fields, in turns of 50 ms with Figma's own work between them, so a large design does not stand still.
    The designer can work in those turns, and at every other await of the batch. Under a card its guard sees that; with no
    card, every layer about to go, dropped or built anew, is read once more right before the first removal (`lateEdit`) and
    held to its reading as the update was planned (`standsOf`): the value behind each hand edit, and each link and annotation.
    Another value, or a new one, fails the op, so the batch is put back and the agent sends it again. Each side of a
    layer's size is judged alone; one the batch can have moved is not compared (`sizeSet`: pinned to both of its frame's
    sides, or scaled, and the frame's length there changed; filling an auto-layout that changed). A link or annotation a dropped
    layer had before the send goes with it unsaid.
    A text that sizes to its content grows around its middle when centred, and to the left when right-aligned, so new
    words, a font or a style move it. Middle- or bottom-aligned, it grows upwards too, and so does one of a fixed width as
    its lines wrap (#525): its `y` alone, for Figma keeps its width. One that stood at its spec's `x`/`y` before the update is put back there (#514,
    `standing` in `tree.ts`; a component's text whose property has a new default too). Each axis is judged alone: one the
    designer moved is not put back, and there the text grows as Figma grows it. Words they typed into it move it too, so
    it counts as moved. So does a shift its own growth does not explain (dragged while the write waits), and a locked text
    that only follows a property is left alone.
    A layer moved into another frame of the result (#372, `bridge/src/tree-stray.ts`): children are matched frame by frame,
    so it would count as new in the one and dropped in the other. Each node records the frame it was in when last built
    or updated (`dtwin.parent`); the update is planned again with the moved layers back there, and one matched then is one
    the spec still has. Changed by hand, it refuses the batch, with the `move` that puts it back; otherwise it is built again
    and `warnings` says so. One the spec has where it is now stays. When that frame was deleted since, or there is no record
    (an older plugin's result), a layer is known by its handle, or by a spec only one layer on each side has.
    The design may move the layer instead (#378, `movedBySpec` in the same file): the new spec has it in another frame, a new
    one around it included. Changed by hand (it, or a layer in it that the new spec still has), it refuses the batch when the
    update would remove it, or take it for another child of its frame. It is known by its handle alone when it has one, else
    by a spec only one layer on each side has, its own `x`/`y` aside; one that is only like it (another text, the same name) is another layer,
    and of several alike none is guessed: those go as any dropped layer does. The error gives the `move` into the new frame,
    after which the same spec keeps the layer, its id and the change; when that frame is new too, the spec goes first with
    the frame and the layer where it was. One nobody changed is built again in its new frame, with a new id. The plugin does
    not move a layer by itself.
    A component's property definitions follow the same rule (#322, `component-build.ts` `planDefs`): each default and list
    of suggestions is compared between the last spec and the new one, never with the file. One the designer changed stays
    unless the new spec changes it, one they renamed is found by the id in its key, which the write that made it records on
    the component (`dtwin.props`), and one they added is never deleted, nor one of theirs the spec has taken over by its name. A text or visibility the new spec changes on a layer they bound to a property of their own is set through that
    property's default, when every layer that follows it changes alike; else
    it is left, and the stored spec keeps the old value, so the same spec tries again. One they deleted and the spec still declares is
    added again, as a deleted layer is built again. The reply's `warnings`, the dry run and the card say each.
    A set's variants get their new names in one step, with nothing read between (#435, `variant-names.ts`): while they
    name different properties, or two have the same values, Figma throws "Component set has existing errors" on every read
    of the set, its variants and their instances (seen live), which the card's check would take for the designer's edit. A
    variant that goes has a stand-in name until it is removed, where its own would not go with the new ones. A variant the spec
    did not make is never renamed: where it would leave the set unreadable, the write is refused.
12. **Images and icons.** An icon is a component instance. An image is a path on disk (the bridge reads
    the bytes) or a reference to an image already in the file. Never base64 in a spec. As built, an image is a
    paint in any `fills` (or a paint style's `paints`): `{type: "image", file}` or `{type: "image", hash}`. The MCP
    server reads each file (inside its directory, by real path; PNG, JPEG or GIF by its bytes; ≤ 8 MB, ≤ 4096 px a
    side; ≤ 32 MB a batch), rewrites the paint to carry the sha-256 of the bytes as `image`, and sends the bytes once
    per image beside the ops; the plugin checks every `hash` with the rest of the batch, and makes the images only
    when the batch runs: once it resolved and, if it waits for review, once it is approved (or previewed). A batch
    refused or rejected first loads no image; one refused after an image loaded says so to the designer and the agent,
    as does an op that failed and put its layers back, and a card's later refusal after a preview it put back.
    The reply lists each made image's Figma hash for reuse. A crop, rotation and filters are not written yet.

    As built (#298), a gradient is a paint in the same places, in the read's own fields: `{type: "gradient", kind, stops,
    transform, opacity?}` (`bridge/src/gradient-spec.ts`; the plugin's half is `figma-plugin/src/gradient-of.ts`). Figma's
    transform rather than a CSS angle, so an exported gradient can be written back and one shape says a linear, radial,
    angular or diamond one; the grammar gives the matrix of each side. At least two stops in order, a transform with an
    inverse. A stop bound to a variable, a blend mode, and a gradient on a stroke or a run are refused by path. A re-send compares
    a gradient in the file with its stored spec within what a 32-bit float keeps (0.001 for a position or a transform
    entry; colours as every other). A plugin from before gradients refuses the batch's shape though the server's own copy of the
    check takes it; `figma_write` then says to update the plugin (`staleness.ts` `otherAgeNote`), whatever the field was.

    As built (#177), a drawing that is no component of the file is an SVG node: `{type: "SVG", svg}` (the markup inline)
    or `{type: "SVG", svgFile}` (an .svg file in the project, read by the MCP server as an image file is: inside its
    directory, by real path; UTF-8; ≤ 1 MB), drawn by Figma's own SVG import (`figma.createNodeFromSvg`) as a frame of
    vectors. The markup is untrusted input, checked whole before anything runs (`bridge/src/svg-spec.ts`, shared by the
    server and the plugin): one `<svg>` document of well-formed XML (a small tokenizer: every value quoted, every element
    closed, a `<style>` holding text only; a bare `&` in drawn text is let through), at most 262,144 characters and 5,000 elements (2,097,152 characters a batch), the
    elements counted as written and again with every `<use>` expanded, at most 50,000 with every pattern, mask, clip and
    marker followed too (`bridge/src/svg-expand.ts`: a graph walk, nothing is expanded), no reference cycle, no script, event handler,
    `<foreignObject>`, `<image>` (a picture is an image paint), animation, DOCTYPE or entity, processing instruction
    other than the leading `<?xml …?>`, link or `url()` to anything but an `#id` of the same document (entities decoded first; an id nothing has is taken),
    CSS `@import`, image function or escape, `xml:base`. The plugin never runs it: Figma's importer parses it. Its one `color` recolours every solid
    fill and stroke of its vectors (each keeping its opacity; a text the markup holds keeps its own, its font being the
    import's), bound to a colour variable by `tokens.color`; `box` (or a `fill` sizing)
    scales it, every layer set to SCALE first. It is a leaf, never the root (an icon component is a COMPONENT root
    holding one), and takes `propRefs.visible` inside a component. A keyed re-send stores a digest of the markup in place
    of it (plugin data is capped at 100 kB), its layers stamped as the key's: the same markup is unchanged, new markup,
    colour or size draws it anew. A patch does not change a drawing. A failure takes it and its layers back with the batch.
13. **Placement.** The spec names a target page (the current one by default) and optionally a section on it, either
    of which it may ask to make; the plugin places a new frame beside what is there without overlap. Explicit
    coordinates are optional.

    As built (#184): a `createTree` op's `page`, `section`, `createPage` and `createSection` (the pure check and the
    dry run's words in `bridge/src/place-spec.ts`; the file side in `figma-plugin/src/places.ts`).
    - **Names, never guesses (decision 15).** `page` and `section` are an exact name or id; a section is looked for on
      the target page, nested ones included. A section given by id with no `page` is the one of that id wherever it is
      in the file, its page then the op's (as every other id a write takes names a node on any page); the dry run says
      it lands "on the page that holds it". A name that matches several is refused with their ids; one that matches
      nothing is refused with its closest names and the field that would make it (a page or section given as an id is
      not made: the refusal says what that id is instead — a section on another page, another kind of layer, or no layer;
      a link's dash form, `6-2`, is still looked up as a name, and missing, is said the same way with its colon form to
      send; a name past the batch's limit is not told to add the field either, nor one missing without it once the batch
      makes the most it may — both are told to send it in another batch). Making is asked for, never inferred
      from a miss: `createPage: true` makes the page when the file has no page of that name, `createSection: true` the
      section when the page has none. A name the file has exactly once is used as it is — so the same batch sent again
      lands where the first send did, and making stays all-or-nothing safe to repeat — and a name it has several of is
      refused even with `create…` (which one is meant is not ours to pick).
    - **Checked on the wire** (writeOpError, the dry run and the plugin alike): only a createTree carries `section`,
      `createPage`, `createSection`; `createPage` needs `page`, `createSection` needs `section`; a name to make is not
      blank, has no spaces at its ends (names match exactly) and does not read as a node id. A section name is never
      blank. The dry run runs the wire check on every op, so an op the write refuses here is `invalid` in it too.
    - **Once per batch.** A page or section to make is planned when the batch resolves, before anything runs: one per
      page name, one per section name on its page. Every op of the batch that names it lands in that one, whether or
      not that op asked to make it. A batch makes at most 10 pages and 25 sections (refused above that). It is made
      when the first op landing there runs, so a batch that is refused or waits for review makes nothing.
    - **Placing in a section.** The frame's `x`/`y` are the section's own (as Figma reads a section child's). Without
      them it goes 100 px right of what the section holds (what each layer covers on the canvas, rotation included),
      level with its top; when growing right would run the section into one of its neighbours, on a new row 100 px
      below instead; in an empty section at 80 px from its edges. The section then grows — never shrinks, keeping its top-left — to hold the frame with that 80 px margin,
      and so does each section around it. A section that still runs into a neighbour (explicit coordinates, or no row
      that avoids it) is a `warning`, never a refusal: no existing layer is moved to make room. A new section is placed
      on its page as a new frame is (right of everything, level with the topmost), then grows to hold its frames.
      A computed `x` or `y` in a section is never less than the 80 px margin: a layer that covers past the section's
      left or top edge (a turned one) does not pull the next frame, or the start of a new row, out with it.
      Coordinates given left of or above the section's edge are kept as given (and the section's top-left stays), so
      the frame sticks out; that is a `warning` too. The frame being built (hidden where Figma makes a new node until
      it lands) is no neighbour of its section.
    - **One coordinate given.** On a page or in a section, the one given is kept and the other is chosen so the frame
      lands on no layer: only `y`, right of everything there; only `x`, level with the topmost when that overlaps
      nothing, else 100 px below what is in its column (the band from `x` to `x` + its width). Neither refused nor
      warned: the coordinate given is honoured and the promise of no overlap kept (both given: exactly there).
    - **What the new frame covers counts too.** Placing it and growing its section measure the new frame as the layers
      it goes beside are measured: what it will cover on the canvas, its turn included (a copy of a rotated layer keeps
      the rotation). Its `x`/`y` are Figma's own (the turned corner), so a placed copy's box starts where the rules
      above say, its `x`/`y` wherever that puts them; given coordinates are kept as given. A computed `x`/`y` is a
      whole pixel: the nearer one, unless rounding would put the frame on a layer the spot was chosen clear of, or
      start what it covers inside a section's margin — then the other, else left unrounded.
    - **All or nothing (decision 14).** A made page and section are Changes on the batch's list, so a later failure
      removes them, newest first, after the frames in them; a section's growth goes back with the frame that caused
      it — each side only while it is still the size the batch gave it: a side the designer resized meanwhile (while a
      preview was up, or while the batch awaited a font or an import) keeps their size, and the error says so (the
      frame still counts as put back). It keeps it through every growth of that side the put-back takes back after: two
      ops that grew the same section are undone newest first, and once the newer finds a side resized, the older leaves
      it too (even when the designer set it to the size the older gave it), the side said once. A preview put back
      that way (Put back, or a card that ends while previewing) ends its review, as any put-back that leaves something
      does; the designer is told too, in the window and in Figma's toast, which side of which section was kept, at what
      size. A page or section that holds a layer the batch did not make (the designer put one in while a preview was up)
      is not removed: it stays with that layer, listed in `applied`, and the error says why (a layer the batch made,
      even by another of its ops, is its own: moved into it, it goes with it, unless it holds the designer's). A frame the
      designer deleted while the batch ran, with nothing put back after ("Allow edits" off), is said to have gone, but the
      section it grew stays the size it gave it, and that is said too (never "none of it stays"), to the agent and, in
      the window and Figma's toast, to the designer (never "nothing changed"); a preview put back so (Put back, or a
      Reject) could not all go back, and ends its review as above. With "Allow edits" left on, the growth goes back
      with the frame. A page that is the
      current one when it goes is left first (the current page is not undo history); after that wait, its layers and
      "Allow edits" are checked again before it is removed, and it stays (listed as kept) when either has changed. A file in a Starter-plan team
      holds at most 3 pages (Figma's limit for team files; drafts are not held to it): Figma refuses a fourth, which is
      only known when it is made, and the batch is then put back like any op Figma refuses.
    - **One undo step (decision 16).** Making a page or section and resizing a section are ordinary plugin edits
      inside the batch's commitUndo pair (seen live: one Undo takes back a batch that made a page, a section on it and
      a frame in that; the harness pins the one checkpoint pair).
    - **A keyed re-send stays where its result is.** `page` and `section` must be absent or the result's; an update
      neither moves its result nor makes a page or section for it (a re-send into a section its result is not in is
      refused, and nothing is made; the refusal says how to reach the result: leave `section` out (`createSection` with
      it), or name the result's section and, when it is on another page, that page — only the page when the op already
      names its section; its section's id instead when either name would match more than one, or its section's name
      looks like an id, sent with no `createSection`. One naming another page is told to leave out `page` and every other placement field it has).
    - **Reply, dry run, card.** The op that made a page or section names it (`pageCreated`, `sectionCreated`: ids);
      a page or section the file had is not named. The dry run says where the frame lands ("in section 'Payment' (made
      when the page has none) on page 'Checkout' (made when the file has none)", "the section grows if needed"); it reads
      no file, so whether the page and section exist is answered when applied. The review card says "lands in section
      'Payment' on page 'Checkout'", "in a new section …", "on a new page …"; Show me pans to where it lands, except on a
      page still to make — worked out by the write's own placing code, over the whole batch in order: each op is placed
      beside what the ops before it will land, in the sections they make (where the write will put them) or grow, and
      beside what they resize, move or make on a page or in a section: a keyed re-send's new `x`/`y` and sides, a
      patch's `box` (a side either leaves out stays as the ops before it left it), a `move` (the node keeps its `x`/`y` in its new parent, as Figma keeps them), a legacy
      `createFrame` (at 0,0, its size or Figma's 100). A legacy `createText` is not counted (its size is its font's,
      known only once built), nor a `delete` (deletes run after every other op); a keyed re-send of a component set
      without a size of its own is counted at its size now. It uses the size the write will measure where that is
      known before the build: each side the spec gives (`box`, else `layout.width` / `layout.height`; a component set
      with neither and no auto-layout, the one column its variants are laid out in, 20 px around and between), else a
      copy's source's size and turn, else a new frame's 100 (a hugging side's
      size is known only once built, so a hugging frame's Show me can be off). A section's growth is said in the card only as "the section grows if needed" in Details; it is
      not counted toward the review's layer limit (a container growing to hold the new frame, not a change to a layer).
    - Not built: moving or resizing an existing section beyond growing it, a section's fills or other fields, page
      dividers, ordering the new page among the others (it is appended), and re-placing a keyed result when the spec
      grows it inside a section (the section is grown only for a new frame).

### Safety

14. **All or nothing, as far as the plugin can put things back.** Everything is checked before the file is touched:
    names resolve, fonts exist, parents exist. A new tree is built to the side and attached only when complete. A patch
    batch keeps the old values and restores them when a later op fails — best effort: nothing is put back once the
    designer turns Allow edits off mid-batch, a restore can fail for one change, an imported library item and a deleted
    node stay. `applied` lists the changes not put back and the deletes already run, not the imported items (a batch
    that fails while importing has an empty `applied`). A refusal whose put-back failed for one change says what stays,
    never that nothing was changed. A node the designer deleted counts as missing even when Figma still hands it back by
    id. A deleted main component is kept, soft-deleted, for its instances and an undo, and is not always `removed` (seen
    live: one deleted after a preview still resolved and passed a `removed` check, though no page showed it). So every
    lookup a write makes counts a node only when it is in the document: not `removed`, and its parent chain climbs to
    the document node. A node with no parent, or under a removed one, is no node, so a write approved after its target
    was deleted is refused, not applied to it. The batch holds what it resolved, and the file can change at any await
    after (an image being made, an import, a font load, a text style being set), so each op checks the node it holds
    again before it reads it at all, and after each of its own awaits: one deleted by then fails the op with the error
    its lookup would have given, and the batch is put back. A tree or a keyed re-send checks its page, and each frame it
    builds into, the same way, so it never builds into one that has gone; once its last await is done it checks every
    node it made or keeps, so it never lands or reports a layer that went meanwhile. A keyed re-send's removals run
    after the batch's last awaits (the orphan counts) and are checked again right before the first one: a layer the
    designer put in a node about to go refuses them. So does one of the key's own layers (just built, or kept) that was in
    no node to be removed when the update was planned (`KeyedUpdate.goes`, #349): it would go too, and the reply would
    still list it. So does a layer another op of the batch names or matches: one it moved out of such a node and someone
    moved back in. The resolve before the first op holds nodes across awaits too (a
    page load, a font load); one gone by then is refused as missing with the rest. (A removed node's handle reads only
    its `id`, `removed` and `type`; Figma throws on reading anything else, so the check comes first.) An op that fails
    partway puts back what it already did, a keyed re-send's reorder included, so a refusal that says nothing changed is
    true. A failed build whose remove() Figma refuses leaves its layers in the file: those are listed in `applied` and
    said not to be put back, never "nothing changed". An op that holds several targets in turn (a rule's matches, a
    keyed re-send's new subtrees, a copy's patched layers, a component two instances name, the components a rule's
    instances are of) checks each again once the last target's awaits are done, so target N never goes unnoticed at
    target N+1's await. A failed build takes back every layer it made, not only its root: a child Figma would not
    append, or one the designer moved out meanwhile (a layer of a copy included), is not below the root. It never takes
    back a layer it did not make: a layer it made that now holds one of the designer's (moved into it meanwhile) stays,
    with theirs in it as they left it, listed in `applied` and said not to be put back. What the batch made is decided
    for the whole batch: a layer one op made, moved into another's meanwhile, goes back with it. Not once Allow edits is
    off: the plugin puts nothing back then, so a build that fails takes back only its own layers, and an earlier op's
    layer moved into it stays, with the layer that holds it. A put-back refused for what a layer held is tried again
    once the older changes went back (one may have moved the designer's layer out), so what the reply says stays, and
    why, is the file as the put-back left it. Allow edits turned off before that second try: the layer is counted with
    what stays because the put-back stopped, never given a reason the file may no longer bear out. A keyed copy marks as
    the key's only the layers it made, never one of the designer's moved into it: a re-send that drops the copy refuses
    for that layer rather than removing it. A change to a layer the designer deleted while the batch ran, before its
    put-back or at any put-back's await (its own, or a later one's: decided once all are done), went with that layer:
    nothing of it is in the file, so it is neither listed in `applied`, nor said to be put back, nor said not to be, and
    the reply (a rejected preview's too) says it went with the layer. A preview whose layers all went says nothing of it
    was put back, never that it was; the card's Put back says so too, and a refusal after it still says what went with a
    deleted layer, even one whose own put-back could not all go back. A layer the batch made is gone as it was before
    the batch, and what else its build made or set (a layer moved out of it, a key's index entry) is still put back. A
    change that made layers, every one of them gone by the end of the put-back (taken back with a layer of the batch
    that held it, or deleted), is as it was before the batch: never listed in `applied`, nor said to stay or not to be
    put back; with nothing put back (Allow edits already off), the reply says it was deleted. A node a keyed re-send
    removes that has left the document by then is neither removed nor counted. A rule's `instanceOf` names a
    soft-deleted main component an instance still has only by its exact id or key, never by its name, and a variant's
    set is the one it is in once every instance's lookup is done. A library component is the one exception: it has no
    parent by design, and is found (to make an instance of it; changing it is refused as the library's).
    A put-back restores what the write set, not what the designer did since (#285, `figma-plugin/src/kept.ts`): each
    change reads the parts it sets, and the ones Figma moves with them (an auto-layout's children), before it, once it is
    done, and when it is put back. A part that reads other than the change left it is the designer's: it stays, is set
    again if putting another part back moved it, and is named in the reply and the window; the change still counts as put
    back. Compared by what it means: a bound field by its variable, a styled paint by its style, a hugging or filling axis
    by its mode. A text is decided part by part (words, font, size, line height and each other field of its font,
    decoration, link, colour, lists: `text-merge.ts`; in a text style the font is one part), its old runs carried over the
    words the designer edited. Newest first, a part one change kept is kept by the older ones too.
    What a change moves beside the parts it sets goes back last, once every change is back (#527,
    `figma-plugin/src/around.ts`): before the batch, and again around each op, the place, turn and size of the layers it can move are read (the layer itself,
    the ones its frame holds by constraints, the frames that hug it and their absolutely placed layers, the followers of a
    number or text variable and of a text style, the instances of a main component), and after it. What is in an instance is
    followed to the outermost instance it is in, and what is in a main component to every instance of it, and on from
    there; who follows a variable is looked for once per batch. The layers are read again right before and after each
    change and each await. A difference Figma's layout explains (the frame's new size and the layer's constraints, a text's
    own growth) is never an edit of the designer's, nor is one across the op's own change; one across an await that the
    layout does not explain is, stays, and is named: what a layer goes back to is how it was before the batch with each such
    edit folded in as it is seen, whatever a later op then does to that layer.
    A layer they put in another parent stays there and is named; its size is an edit only where it is not the one the batch, or
    Figma's layout, had given it. A layer the batch moved goes back beside the nearest layer that nobody moved since
    (`figma-plugin/src/structure.ts` unmoved); where the designer reordered the rest, that order is said to be theirs. An op reads all it can move at most 12 times; what it then cannot tell
    goes back, and is said when it was not back by itself. Only what is not
    Figma's to work out: a layer in an auto-layout flow, a side that hugs or fills and a layer in an instance are left
    to it (but for the size of one in an instance that an op of the batch sets itself). An instance as large as its
    component after an op changed that component followed it; one that is not is judged once the component is back: still
    another size, it is the designer's, unless its frame's new size stretched it too, which cannot be told. A text drifts because it grows from its aligned edge in one resizing mode and shrinks in another. The changes
    a designer made by hand inside an instance are read before a patch of its `props`, or before a layer leaves its main
    component, and set again when they are gone. A group's last layer leaves a hidden stand-in behind, as Figma removes an
    empty group; it goes when the batch lands (in the batch's own undo step), a preview is kept (a step of its own) or the
    put-back is done, also when the layer itself was deleted. If Figma refuses it, the layer moves all the same. With
    "Allow edits" off it stays, and the reply says where it is. What a plugin cannot set is said as not put back:
    OpenType features of a part, the opacity of a part's bound colour, proportions other than the size's.
    Measured in Figma, and what the put-back does about it: a layer that stretches past its other edge is mirrored and stays
    so (its matrix is set back); auto-layout turned on also sets `strokesIncludedInLayout`, which Figma takes only while
    there is an auto-layout (it goes back before the auto-layout does); an index within one parent counts the layer at its old place
    (`node-lookup.ts` putAt); a frame that hugs keeps its size while a layer in it fills (that layer gets its old size first, then
    fills again); a layer that fills while it still says that it hugs, or follows its words, no longer says so once its auto-layout
    gave it another size (`textAutoResize`, both sizing modes: set again once the size is back; read as something else at the same size, it was changed by hand, and stays, but for exactly that across an await that itself
    set that text's look, a style: Figma's own doing; on another layer it is by hand, but in the auto-layouts around a text that follows its words, where a hand edit in that very wait is undone and not named); a group that fills scales its
    layers each time it is laid out (it does not fill while they go back; a layer in it more than 0.6 px from where the scaling has it was dragged, and stays). In an instance that its auto-layout made too small a
    layer is mirrored too, and nothing can be set on that layer: the instance is resized by a pixel and back, so that Figma works it out from the
    component again, by way of its component's size where a maximum width stops that (both measured: they work, and no override is
    lost), and named when that did not bring it back, unless it is where its component has it now. Seen in Figma to stay as it is, and be
    named: a stretched layer in an instance whose maximum width is its component's width, or whose height a variable gives. A text in
    an instance keeps its top as its auto-layout sizes the instance, and the edge its words are aligned on as the instance is resized, so one with
    another number of lines than in the component ended a line lower: the instance then goes to its component's size, and from there its
    auto-layout gives it its own (not measured in Figma yet); not one with locked proportions, which would end as its component's, and one that cannot fill again gets its
    old size. A resize also locks an instance with locked proportions to its own size, so that it no longer follows its component's lock (measured;
    a plugin cannot take that override off alone): the instance is named, by its `overrides` where the numbers are the same. A layer hidden in an instance
    and shown again can leave an auto-layout there no longer hugging, at the same size (measured, by hand too): it is named, as setting it back
    would be an override. A layer in it that is still not where it was, whatever holds it, or no
    longer follows its words, has the instance named, unless the component or a hand edit says so now. Last, the layout fields, the order of the layers and the sizes read before the batch are
    compared with the file, and what is not back is named. A size Figma works out is compared only where everything it follows
    from (a frame's layers and gaps, a text's words, not the layer's own size) is as it was: another one follows from what somebody did there. So
    a row is named that hugs beside a fixed-size text filling it, given a text style and then words: Figma works its height out as words are set, not
    as a style is, so the old words leave it as high as they were in the new style (measured). Order and
    layout fields are compared only on the layers and parents the ops name.
    A text's fonts are loaded before it is changed. One already loaded is waited for again only once 100 ms have gone by
    (#433, #457, #466, `figma-plugin/src/fonts.ts`): each wait costs about 20 ms, but Figma takes a designer's edit, or "Allow edits"
    cleared, only while the plugin waits.
15. **Never guess a name.** A name that matches nothing, or more than one thing, refuses the whole write
    before anything runs, listing every bad name with up to three candidates.
16. **One undo per batch.** Figma ends an undo step at each addComponentProperty, editComponentProperty and
    deleteComponentProperty call, the call included (seen live), and a plugin cannot merge steps. A batch that declares,
    edits or deletes component properties is therefore split: it still runs in op order (reordering it to make the
    first Undo take back all it shows changed what the batch does), each press takes back the part after the previous
    property call, and a new component still being built when a step ended is left hidden. The reply says so: `undoSteps` (the property
    calls, plus one if the batch changed the file after the last) and `undoNote`.
17. **Limited destruction.** Create anywhere; overwrite properties of existing nodes; delete and reparent existing
    layers within the limits of decision 24 (the first build took only nodes created in the same session).
18. **Consent.** "Allow edits" stays the master switch: with it off a batch is refused before it is ever reviewed. On top
    of it the designer reviews the agent's writes in the plugin window (`figma-plugin/src/review.ts`). As built (#174):
    - **The card** lists the batch in plain words, grouped: "30 layers: radius 6 → 20, opacity 100% → 80%", "Variable
      'color/accent': #3b82f6 → #16a34a — 40 layers follow", "New frame 'Settings card', 320 wide, height hugs content —
      lands right of the existing frames". Old → new values, with a colour swatch for a colour; a colour with its opacity and
      any value with the variable it is bound to now ("variable 'color/accent' (#3b82f6) → #16a34a at 50%"); a gradient by its
      kind and colours ("linear gradient #6366f1 → #ec4899", of more than three the first and the last), effects by the first
      ("drop_shadow #0000001a 0,4 6 -1 +1": colour, offset, blur, spread, how many more); two values
      whose short forms read the same are shown where they differ. A keyed re-send says how many layers it removes, and what the
      designer set by hand on each layer it builds anew that the new one will not have (decision 11, #320), and
      followers that could not be read are said, never "nothing uses it yet". No node ids, no
      schematic (a rendered before/after picture is decision 26). The lines come from `bridge/src/review-card.ts` (pure) over what the plugin reads of the
      resolved batch (`figma-plugin/src/review-reads.ts`: names, current values, followers, landing spot); the dry run's
      `change` sentences (`commands.ts` `reviewLines`) sit behind a collapsed **Details**. The card says why the batch
      waited. **Show me** on a line selects and zooms to its layers (or pans to where a new frame lands), **Show all**
      to every line's; selection and viewport are not undo history, so neither adds an undo step. Apply, or Reject with
      an optional reason that goes back to the agent (`refused: "rejected"`, `reason`).
    - **Preview on canvas**, offered for a source edit or a batch over the layer limit by itself (and #171's bulk change
      by rule): the batch is applied as it would be on Apply and the card turns to **Keep** / **Put back**. Keep leaves it
      as an applied write; Put back restores it (the put-back a failed batch uses: what the designer changed meanwhile
      stays and is named, which ends the review, decision 14) and the card waits again. Every action
      on a card runs after the one before it, and the window enables its buttons only when the main thread says where
      the card is, so a Put back clicked while the preview is still landing is done, not dropped. Limits: a preview is in
      the file, so everyone in it sees it (the card says so); a preview that is put back leaves **two** undo entries (the
      preview, then the put-back — a Cmd-Z after Put back brings the preview back; a plugin cannot drop a step); not
      offered when the batch deletes or re-sends a keyed tree, which cannot be put back, or has an `annotate`; and if the plugin window
      closes or Figma reloads while a preview is up, nothing can put it back — it stays as applied. A card that ends
      while previewing (withdrawn, expired, out of time) puts the preview back first, unless "Allow edits" was turned
      off, after which the plugin changes nothing and the reply lists the preview as applied.
    - **When a write waits** (`bridge/src/review-policy.ts`, pure): "Review each change first" is ticked — on when
      never set, saved per user, set only from the window — or, whatever the box says, the batch edits a source
      (setVariable, setStyle, any op that changes a main component, a component set or a layer in one: a patch, a
      `setVariableMode` / `clearVariableMode`, a `setReactions`, a legacy `setFill` / `setText`, a `createFrame` /
      `createText` made inside one, a move into, out of or within one, a delete or a `replaceWithInstance` inside one, a
      keyed re-send whose earlier result sits in one now, a component re-sent in place; a delete or a swap that takes a
      component this session made — a `createVariables` / `createStyles` row — `seedTokens` included — that gives a variable or style the file
      has a value other than the one it holds: a change other layers follow; each op's answer is its row's `source` in
      `WRITE_OPS`, and an op whose layer cannot be read then waits), or it is a
      bulk change by rule (a `patchWhere` sets `bulkByRule`), or it changes a locked layer (decision 27), or it adds an annotation (decision 28), or it deletes a layer this plugin session did not create
      (decision 24), or the existing layers changed since the
      designer's last approval exceed 25 (fixed). Counted: existing layers a batch patches, moves or deletes (a delete:
      every layer it takes, an instance as one; a keyed
      re-send: each layer of its earlier result whose fields change, that changes place among its frame's children, or
      that it removes) plus the layers and instances that follow its source edits, each once; layers this plugin
      session created do not count. The count is per plugin session and goes back to 0 when the designer approves a
      batch or keeps a preview. The dry run reports `wouldWait` and `waitReason` (and `waitingTicket` when one waits)
      by the same rule over what it can see (a keyed re-send's count, `changedLayers`, is the plugin's, planned against
      the spec as sent, or as bound to the file with `bind: true`). On approval the batch is resolved again against the file as it is then; a rule's matches are counted again there
      and the batch is refused when their token is not the one the card was built from.
    - **At Apply, compared again** (#285, `figma-plugin/src/review-compare.ts`). What the batch would overwrite or remove is
      read as the card goes up (only the fields each op sets, whole: not the card's shortened words; for a layer that
      moves or goes, where it is too; for a component, its property definitions; for a layer about to go, also whether Figma's change events name it or
      a layer in it since the card went up, so an edit nobody thought to read is seen), and again in the
      approved run, after it resolved and once more after images and imports, before the first layer changes. Each op then
      checks its own layers in the same turn as its first change to them (`card-guard.ts`), since the designer can type
      while a font loads; what the batch's earlier ops did to a layer is expected. The cost of that is the same for each
      layer however many a rule matches (#321, counted in the plugin's test harness, not yet timed in Figma): each
      field a `patchWhere` sets is read about ten times per matched layer over the whole approved run, at 300 matches
      as at 1,200, and no layer is read once per other match. Other by then, nothing runs (or what
      ran is put back): the card is made anew under the same ticket, with the file's values and a note naming what
      changed, and waits again. So does Preview on canvas. What Figma itself moves as the batch runs (a layout, a
      constraint, an instance following its main) is no edit: when a check trips and the file, put back, is just what the
      card shows, the batch runs again, only the fields that moved left unchecked partway. A target that is gone is refused as missing, as before. A
      layer that joined a main component meanwhile counts as changed, so the designer always sees that a write is a source
      edit.
      Right before the removals (#321): the main component of an instance can only be read with an await, and the
      designer can swap the instance while those reads are out, after its own was answered. So what an instance shows is
      read with the layers that go, and compared in the same turn as the first removal, with no await between: the ids of
      its layers, which are its main component's layers' ids (a swap gives it other ones), for each instance in it too;
      and for one whose main component has no layers, the paints, strokes, effects, corners, layout and size it takes
      from it. Still not seen: a swap, in those few milliseconds, between two components that both have no layers and
      look the same, on an instance named by hand. A move, a lock and an edit by hand in that time were seen before, and
      are tested with it; a lock refuses the removal (decisions 24 and 27) rather than showing the card anew.
      Figma makes a new frame or text on the current page before the op moves it into its parent: that one layer more is
      the op's own for a later op numbered among that page's layers, so such a batch runs once, not twice.
      When more than 1,000 changes reached the plugin while a card that removes layers waited, it cannot tell whether
      those layers were among them: it asks again, and the card says that this is why and that the same answer goes
      through next time.
    - **How the agent waits — a ticket the plugin owns.** MCP clients built on the TypeScript SDK time a tool call out
      at 60 s by default, so one call holds at most 45 s from when it arrived (the MCP server sends what is left of it
      after reading files; `REVIEW_HOLD_MS`; `DTWIN_REVIEW_HOLD_MS` overrides it for
      tests, within 0…50 s): then the plugin answers `{pending, ticket, why, waited, note}` and keeps the card up.
      `figma_write {ticket}` sends `writeTicket`, which the plugin answers with the result once there is one, or
      pending again after the hold; `{ticket, cancel: true}` withdraws it (card down, nothing applied, a preview put
      back), answered within the same hold: when the card is busy longer (an approved batch applying, a preview being
      put back) it answers pending, and the next `{ticket}` gets the outcome (an approved batch already running is not
      withdrawn: its result is the outcome). The server answers `{cancelled: true}` only when the withdrawal took; a
      ticket that had ended another way answers that end, an unanswered one refused `unreviewed` with `unreviewed`:
      `withdrawn`, `expired` or `timed-out`. `dryRun` with a ticket is refused before the plugin is asked. Finished outcomes are kept a while (the newest 20, 30 min), so a repeat answers at once, and an MCP server
      restart loses nothing. A card whose ticket is not asked about within 2 min of its last pending answer ends
      "withdrawn — the agent stopped waiting"; no card stays up longer than 15 min. One waiting card at a time: a second
      batch is refused at once, naming the waiting ticket (`refused: "waiting"`), and a Figma toast tells the designer
      it was refused; the waiting card stays as it is. A late poll gets a refusal that says
      nothing changed. `figma_status` reports the last write's outcome (`lastFigmaWrite`), including one the designer
      answered after the agent stopped asking (`unseen`). A card going up also shows a Figma toast and takes down a
      stale red one. Closing the plugin window or reloading Figma drops a waiting card, applying nothing.

### Cost control

19. **One tool.** `figma_write` stays the single write tool with a short schema. The grammar lives in a
    skill reference that loads only when an agent is about to write. As built, the grammar is
    `claude-plugin/skills/design-in-figma/references/grammar.md`, which that skill reads before a first write, and one
    file per topic beside it, read when the job needs it. The tool's description is the op names with a line each, the dry-run rule and a pointer to that grammar (its size is
    `toolDefinition` in `test/write-cost/baseline.json`); the input schema is unchanged. A client without the skill
    learns the rest from the refusals, which name each offending field by path.
20. **Small replies.** A write answers with the root id, counts, and failures and warnings only. Ids come
    back only for nodes the spec gave a handle. No tree and no screenshot by default; the outline read of
    the new root is the check.
21. **A measured budget.** A fixture suite measures total tokens (spec out, reply in, verify and fix
    rounds) and round trips for each job in the table above, against the fake plugin, with the four-op
    path as the baseline. It is `test/write-cost.test.ts` (`bun test/write-cost.test.ts`); the recorded numbers are in
    `test/write-cost/baseline.json`, and a new route is added to `test/write-cost/routes.ts`. Its seventh job is a new
    screen and the fix round its check leads to; its eighth starts from nothing (a token table, then a screen bound to
    it); its ninth (`create-components` / `blank-file`) starts from a blank file: 7 colour tokens in light and dark, a
    5-component kit (two icons, a 4-variant Button set with TEXT, BOOLEAN and INSTANCE_SWAP properties, an Input, a
    Card), then a sign-up screen of their instances — recorded at 4 calls, 7 ops, about 2,305 tokens (1,101 out, 1,204
    in; the replies' `undoSteps` / `undoNote` count toward the input). Its tenth (`capture-page`) lands one captured
    page: a generic 39-node dashboard captured at 1280 px with three images (`test/fixtures/capture/sample`, the
    converter's output from a committed capture), sent by `treeFile` — recorded at 1 call, 1 op, about 184 tokens
    (28 out, 156 in), against 6 calls, 39 ops and about 2,184 tokens for the four-op route typing it node by node
    (which cannot place its images). Its eleventh (`capture-bind`) is the whole route from an app: the project's 9 code tokens
    (`test/fixtures/capture/bind/tokens.dtcg.json`: 6 colours, one an alias, 2 spacings, a radius) seeded, then a captured
    9-node settings panel with two instances of the file's Button landed with `bind: true` — one call with both ops,
    recorded at 1 call, 2 ops, about 196 tokens (43 out, 153 in; the reply binds 13 values and leaves 10 raw), against 5
    calls, 9 ops and about 698 tokens for the four-op route typing it node by node (no variables, no instances). Adding
    `bind` to `figma_write`'s schema and description took `toolDefinition` from 1,229 to 1,257. The same change on many
    screens (`rule-patch` / `same-change-many`: one footer text on 12 screens across 3 pages) is one `patchWhere` call —
    recorded at 1 call, 1 op, about 46 tokens (34 out, 12 in), against 14 calls, 12 ops and about 5,894 tokens for the
    four-op route (a page list, an outline per screen, then the setText ops), and the op does not grow with the matches. The
    way a run over 25 matches goes (`rule-patch-token`: the dry run, then the run carrying its token) is recorded on the
    same job at 2 calls, 1 op, about 552 tokens (78 out, 474 in: the dry run's preview and `match`).
    Adding `patchWhere` to the schema and description took `toolDefinition` from 1,287 to 1,400; adding `section`,
    `createPage` and `createSection` (#184) took it to 1,449; the three prototype ops and their `reactions` field (#183)
    took it to 1,533. With the ops and fields added since, it is 1,663.

### Prototype

22. **Prototype interactions and flows.** A screen's links are written in the read export's own form, after the
    screens exist: a tree spec carries no ids and no references between ops (decision 1), so a reaction inside a
    `createTree` is refused, pointing at the op below, and the reply's `handles` give the ids to wire.

    As built (#183): `{op: "setReactions", nodeId, reactions}` and `{op: "setFlowStart", nodeId, name}` /
    `{op: "clearFlowStart", nodeId}`. The pure check and the words are in `bridge/src/reaction-spec.ts`; the file side is
    in `figma-plugin/src/reactions.ts`.
    - **The read form, replaced whole.** `reactions` is `prototype.ts`'s list: a `trigger` (`on_click` when absent;
      hover, press, `after_timeout` with `timeout`, mouse enter, leave, up and down with `delay` (both seconds, as
      Figma's plugin API takes them and the read writes them: seen live, a timeout of 2 shows as 2000 ms in the
      Prototype panel; a transition's `duration` is seconds too), `on_key_down`
      with `keyCodes` and `device`) and its `actions` (1–10): `back`, `close`, `url` (`url`, `openInNewTab`), and `node`
      (`destination` / `destinationId`, `navigation` navigate | swap | overlay | scroll_to | change_to, `transition`, the
      reset flags, `overlayOffset`). A reaction read from a file passes as it is (both destination fields, and a preset
      easing's curve, which is accepted and not written), except what a write refuses by name: a reaction with no actions, a node action with no destination, a key trigger with no key codes, and the
      kinds not written yet. A mouse enter or leave is written with Figma's current hover behaviour (the read does not
      say which version a reaction used). The list replaces the layer's reactions, as Figma's
      `setReactionsAsync` does; `[]` removes them, and at most 50 go in one op. A field of another trigger or action
      kind is refused, never dropped. Figma's defaults fill what is left out: ease out, 0.3 s, no transition (instant).
    - **Destinations, never guessed (decision 15).** An exact id (`destinationId`, or `destination` when it reads as one)
      or a name exactly one candidate has, the candidates depending on `navigation`:
      - navigate, swap and overlay: frames, components and instances at the top of the layer's page, or directly in a
        section on it. Figma's prototype links frames of one page.
      - scroll_to: other layers inside the layer's own top frame (for a layer of a variant, that variant).
      - change_to: the variants of the set the layer is a variant of, or is inside.

      Several candidates refuse the batch with their ids, none with the closest names. An id that is the wrong kind is
      told why: on another page, inside a frame, not a variant. An id and a name that disagree are refused. All of it is
      resolved before anything runs, every problem listed at once, and each destination is checked again right before
      the op runs. A destination a `delete` of the same batch removes, a keyed re-send drops, or a `move` puts elsewhere is refused. An `overlayOffset` needs an overlay
      frame set to Manual position.
    - **Flows.** `setFlowStart` puts the frame, which must be at the top of its page or in a section, on its page's
      `flowStartingPoints`. A frame already there keeps its place and gets the new name. A name another frame's flow
      has on that page is refused. `clearFlowStart` removes the frame's flow, and is refused for a frame that starts
      none. The flow ops of a batch are resolved in order against the page's list as the ones before leave it (a clear
      frees a name for a later set; two frames given one name are refused before anything runs), and applied to the
      list as it is when each runs.
    - **All or nothing, one undo step (decisions 14, 16).** Each op keeps what it replaces (the layer's reactions, the
      page's list) and is put back with the batch. Both are ordinary plugin edits inside the batch's commitUndo pair.
      A layer deleted during the await of setReactionsAsync fails the op as missing.
    - **Review (decision 18).** A layer that is not the session's own counts toward the review's layer limit. The card
      reads "Layer 'Sign in': prototype none → on click → go to 'Details' (dissolve 300 ms); after 1.5 s → back" and
      "Frame 'Home': flow start none → 'Main'", with destinations by the names the file has. The dry run says the
      same in a sentence, and that the destinations are checked when applied.
    - **Seen live.** Figma refuses the typings' `deprecatedVersion` on a mouse enter or leave trigger (so it is never
      sent: a hover is written with the current behaviour) and an `on_drag` trigger (refused by name). So a `setReactions`
      on a layer that has a drag now is refused before anything runs: the put-back could not restore it. A page with no
      flow gets one ("Flow 1", at the layer's top frame) with its first connection: the reply names it (`flowAdded`)
      and the op's put-back removes it. Only that flow is the op's (the page had none, and it starts at the layer's own
      frame); one another editor adds meanwhile is never taken back. A flow op's put-back undoes only its own frame's
      entry, and only while it is what the op wrote. One Undo takes back a batch of reactions and flow changes.
    - Not built, each refused by name: `on_drag`, actions that set a variable or a variable mode, conditionals, media actions and
      triggers. A frame's overlay settings (`overlay`: position, background, close on click outside) are read-only to
      plugins in Figma's API, so they stay as the designer sets them.

### Rich text

23. **Mixed formatting inside one text, in the read's form.** A TEXT node of a tree spec, and a patch's `set`, take the
    read export's `runs` (`TextRun`): each run's characters and what differs on them. Joined, they are the text, so `text`
    may be left out beside them (given, it must equal them). A uniform text takes the read's node-level `href`, `list`
    and `indent` instead.

    As built (#186): the pure check, the paragraph rule and the run summary are in `bridge/src/tree-spec.ts`
    (`runsShape`, `runFieldProblems`, `runProblems`, `runParagraphs`, `runSummary`; a patch uses the same, `patch-spec.ts`); the file side is
    `figma-plugin/src/text-runs.ts`.
    - **Fields.** A run's `font` (family, weight, size, colour, line height, letter spacing, case, decoration, axes) is
      over the node's: a family or weight left out is the node's. Its letter spacing, case and decoration are the
      run's whole, as the read writes them (each left out at its default): one a run with a `font` leaves out is the
      default (over a text style, the style's decoration, or none when the run's
      `textStyleOverrides` names `text_decoration`, as the read marks a cleared underline), not the node's, since the read's node `font` is its first
      run's; a run with no `font` keeps the node's. The node-wide font fields are refused on a run by
      name, pointing at the node's `font`. `href` is a URL; `list` (`ordered` | `unordered`) and `indent` are a
      paragraph's (a blank line too), so the runs with characters in one paragraph must agree on them (a line break,
      and a run that is only one, is its paragraph's); `indent` may stand without `list`, as the read writes it. Seen
      live: a list item's level starts at 1 (none, 0 and 1 render alike; 2 nests it), an `indent` with no list is kept
      but shows no offset, and a line break ending a text inside a list makes an empty last item.
      `textStyle` names a text style for the run; `tokens.fills` binds its colour to one
      variable. Refused by name: `linkNode`, `fillStyle`, other `tokens`, a run's paragraph spacing and wrap. `paragraphIndent` (px, 0 or more) is a paragraph's too: how far its first line starts in.
      `weightValue`, `fontStyle: "italic"` and `textStyleOverrides` are accepted and set nothing (they follow the run's
      font; italic is in the style name `weight` gives). Every bad field of every run is listed at once. A text wired to a
      component property (`propRefs.characters`) cannot have runs.
    - **Over a text style.** A styled range in Figma differs from its style only by overrides. Seen live (#186): a
      plugin's range decoration and link keep the range in its style (TEXT_DECORATION, HYPERLINK overrides), and a paint
      is no style's; a range font set from a plugin (a weight, an italic) takes the range out of its style (no
      SEMANTIC_WEIGHT override, unlike ⌘B in the editor), as a size does. So over a text style (the run's own, or the
      node's `styles.text`) a run sets its `decoration` and colour, and its `weight` (a font of the style's family) when
      it differs from the style's, which takes those characters out of the style — the reply warns, naming the text and
      run, and points at a run `textStyle` with that weight to stay in the design system. The other font fields are
      accepted, not set, and warned about, as the node's are (decision 5). Figma keeps override marks once made: a style
      set again, or a value set back, leaves them. `decoration: "none"` (runs only) clears a decoration. The node's
      `textStyleOverrides`, which the read writes, is accepted and sets nothing.
    - **Order.** The characters and the node's font, then the node's text style, then each run's text style, then each
      run's fields, then each paragraph's list and nesting. A run's own font is loaded with the batch's fonts, so a font
      the file does not have refuses the batch before anything runs; a weight over a text style is loaded when it
      applies (the style's family is only known then), and one the family lacks fails the op, which is put back.
    - **Put back.** A patched text is kept run by run before (keepText). On a styled run a decoration or link the batch
      changed is set back even without an override mark (Figma keeps the style through them); a weight or size is set
      back only under the override the run had, since setting one would take the run out of its style.
    - **Patch.** A patch's `runs` replace the text whole: the characters take the first character's formatting (as
      Figma's `characters` does), then the runs apply over it (or over its text style). A link, list or nesting the old
      text had is cleared first: the runs say all of them. A run with a `font` says its letter spacing, case and
      decoration whole (one left out is the default, or the style's decoration), so the first character's do not carry
      onto it; a run with no `font` keeps them, and `decoration: "none"` clears one. A run's font is loaded and its axes checked before the batch
      runs, as a tree spec's are (one given in part can wait for its op: decision 2). Over the patch's own `styles.text` or a run's `textStyle`, style-owned font fields
      are warned about. The text is kept run by run before (keepText), so a later failure puts its old formatting back.
    - **Keyed re-send.** A text whose `runs`, `href`, `list` or `indent` changed is built anew, as one with `runs` whose `font`
      did (a plain text's `font` is set in place, decision 11).
      The `text` beside `runs` is not compared (it is the runs joined); the words of a uniform link or list are, and
      a change of them alone is patched in place (the characters keep the first character's link and list).
    - **Review.** A patch's row shows the new characters and the number of runs.

### Destruction

24. **Moving and deleting what the agent did not create (#178).** `move` and `delete` name any layer of the file, not
    only one this plugin session created. Moving is reversible, so it is treated as a patch; deleting is the one change a
    batch's put-back cannot undo, so it is held to the designer's review.

    As built (#178): the rules are in `figma-plugin/src/structure.ts`, what a delete takes once the batch's moves have run
    (`layersDeletedWith`, `existingDeleteCount`) there too, and the session's list (`layersTaken`) in
    `figma-plugin/src/session.ts`.
    - **Refused before anything runs**, every problem listed (decision 15's way):
      - a page or the document (a write moves and deletes layers only);
      - a layer inside an instance: its layers are its main component's (hide it with a patch `hidden: true`, or change
        the main component); an instance itself moves and deletes whole, as one layer;
      - a locked layer, one inside a locked layer, and a move into one: Figma's lock is the designer's "leave this
        alone", and it does not stop a plugin, so the write keeps it; a delete of a layer that holds a locked one, too;
      - a delete of a main component, a component set or a variant this session did not create, or of a layer that
        holds one: its instances would be left pointing at a deleted component (Figma keeps it soft-deleted, decision
        14). Moving one is allowed: its instances follow it anywhere;
      - a variant moved out of its set, and any layer moved into a set from outside it: a set's variants come from its
        variant table (a re-send of the set's spec); reordering a variant within its set is allowed;
      - a section moved into anything but a page or another section;
      - deletes that take more than 500 layers this session did not create in one batch (`DELETE_LAYER_LIMIT`, counted
        once each, an instance as one, as the batch's moves will leave the tree: a layer moved out first is not
        counted): a wrong id must not empty a page. Delete fewer at a time, or in Figma.

      What a delete takes is checked up front as the batch's moves will leave the tree (only a move can put a locked
      layer or the designer's component below a node), and always again right before the deletes run: a main component
      moved out of a frame, then the frame deleted, in one batch, is allowed. A move's own place (what its new parent
      holds) is checked up front when no earlier op could change it, else right before it runs. Two deletes where one
      takes the other's node are refused, in either order. Every delete, and the batch's limit, is checked once
      more after every other op has landed and before the first delete runs, so a delete never fails while the batch can
      still be put back whole. Nesting is asked again there too (`nestedNow`, #306): a layer to be deleted that was moved
      inside another one while the batch ran refuses the batch, in either order. Deleting the outer one first takes the
      inner one, whose own delete then fails with a layer already gone; deleting the inner one first can empty a group,
      which Figma then removes itself. `replaceWithInstance` is held to the same. So is what the batch would report as
      done and lose: any layer the batch made, or one another of its ops names, matches or updates, moved into one about to
      be deleted or replaced, and a new instance deleted meanwhile.
    - **Review (decision 18).** A batch whose deletes take a layer this session did not create always waits, whatever
      "Review each change first" says, as a source edit does: "it deletes 4 existing layers (only Undo in Figma brings
      them back)". The decision is made from the resolved deletes themselves, not from what the card could read. Its
      line reads "Deletes 'Old screen' and the 3 layers inside it (4 existing layers) — cannot be put back from here;
      only Undo in Figma brings it back". Every layer a delete takes counts toward the layer limit (the session's own
      left out), and a move counts its one layer. A move is never forced to wait by itself, except one into, out of or within a main component
      (any layer below one, not a set's variants reordered): that changes its instances, so it is a source edit, as a
      patch of a layer in one is ("Main component 'Button': moves 'Icon' into 'Row' — 12 layers follow"). Put back, such
      a move returns the layer, but not overrides the instances had on it. A move between two main components counts
      both components' instances, each once; a delete of a layer inside a main component is a source edit too, and so is
      a delete of a component this session made, used or not. A batch that did not wait asks this again right before its
      deletes: a layer moved meanwhile so that a delete would change a main component refuses it, and the changes before
      are put back.
      A batch that did not wait (its deletes took only the session's layers when it resolved) is checked again right
      before the deletes: a layer of the designer's put inside a node about to go while the batch ran refuses it, and
      the batch is put back. A move's checks that no op can change (the node, a locked or instance parent, a set, a
      section) are made up front always. No preview is offered (a
      delete cannot be put back). A delete of only the session's own layers does not wait. On Apply the batch is resolved
      again, as every approved batch is; a layer the designer added inside the deleted one while the card was up goes
      with it.
    - **Put back (decision 14).** Unchanged: a move is a Change put back with the batch, deletes run last, after the
      batch's last await (a keyed re-send's count of the instances its removals orphan) and every check made after it,
      the keyed removals' included: a change the designer makes at that await refuses the batch before anything that
      cannot be brought back runs. One Figma
      refuses partway through the deletes leaves the ones before it gone; the error says so and that the designer's
      Cmd-Z in Figma takes back the whole batch, deletes included (one undo step, decision 16).
    - **Dry run.** The plugin's `writeImpact` answers the batch's moves and deletes against the file as it is, resolved
      as the real write resolves them (the batch's limit, and an op naming a node a delete of the batch removes,
      included): the refusal (`refusedByFile`), and a delete's `deletes: {layers, existing}`, counted after the batch's
      moves, as the card and the limit count it. `wouldWait` counts a delete by its `existing`; one
      no plugin counted is taken as one existing layer, so the dry run never says a delete goes straight through that
      the plugin would hold.
    - **Cost.** A delete is `{op: "delete", nodeId}` and a move `{op: "move", nodeId, parentId, index?}`, whatever the
      layer holds; the reply is one `{id, deleted: true}` or `{id, parentId}` row each. The tool's description grew from
      1,533 to 1,557 tokens (`toolDefinition`).
    - A `createTree` that lands in a section the batch deletes is refused up front.
    - Not built: deleting or moving a page; a delete that keeps the layer's children; telling the agent which prototype
      links point at a deleted frame (Figma leaves them pointing at nothing); refusing a delete whose node the designer
      added layers to while the card was up.
25. **Verify after write, against code (#179).** The check of decision 20 is the outline read of the new root: it says
    what landed, not whether it matches the code it came from. A screen that came from code (a captured page) is checked
    against that code with the compare the verify step already has — not a second one: `verify-screen --expect` on the
    written root's export, `verify-probe` on the page, `verify-screen --compare` — with the file as the design and the page
    as the build. The outline read stays the first look; this is the check behind it, run when the agent (or the
    user) wants to know the screen is the page.

    As built (#179):
    - **Each layer is matched to the element it was made from, never guessed.** The probe matches an untagged page by
      text and, with `--position`, by box; a read states no `x`/`y` for a child of an auto-layout frame, so most frames of
      a captured screen had no match. So every capture writes, beside each width's spec, its page map
      (`<name>@<width>.paths.json`, `design-to-code/capture-verify.ts`): the spec's shape, each node with the page path of
      its element (`capture-spec.ts` `paths`; null for a text that is no element of its own, which has `text` instead: below),
      and how the page was opened (url, `--root`, `--ready`, the viewport). The written screen's export has the same shape (createTree builds the
      spec's nodes in order) and the file's ids, so `tagsFor` pairs them; with `verify-probe --tags` the probe's collect
      pass (`probe-page.ts` `collectCandidates` `pathTags`) treats each paired element as tagged with its layer's id, and
      the match and the compare run unchanged: every paired layer is matched by its tag, reported by its page path.
      A button the browser draws itself is in the page map with the border it draws (`drawn`): the check compares
      with that in place of the computed border (`verify-screen --compare --drawn`; the measured file keeps what the probe read), unless the page has given the button
      a look of its own since (asked again on the page as it is now).
      Nothing is set on the page, so its CSS and scripts never see the pairing, and an attribute of the page naming one
      of the paired ids (a leftover of another build) is not read. The measured file's notes say the pairs came from the
      page map, not the code; the foreign-tag census and the behaviour units' fingerprint read the page's own attributes,
      as before. A paired layer whose path names no element now (the page changed since the capture) is not looked for by
      text or position: it is not measured, and the check is no pass ("capture again"). The designed interactions are not
      driven in a capture check (the drive finds openers by the page's own attributes, which may name another build's
      layers): any the designer added in Figma read as not probed.
    - **What the shapes no longer agree on is not paired**, and said so: where a layer's kind, a frame's name or the
      number of children differs (the designer added, removed, retyped, renamed or moved a layer since), that subtree is
      left to the probe's own rules and counted on both sides ("not paired: 3 layer(s) of the file, 2 of the capture …
      the spec has 2 layers inside, the file 3"), and the check is no pass whatever the compare says (exit 1): a layer the
      file no longer has leaves no row in the expectation to fail. Two siblings of the same kind and name swapped are not
      told apart. An instance's own layers are its component's: never paired. The check's own verdict is written beside
      the page map (`<name>@<width>.verify.json`: the verdict, the compare's verdict for the paired layers and its
      report, the counts and where the shapes part) and is its first line (`PASS` / `NOT A PASS`); the compare's
      headline follows as `compare: …`.
    - **The document's root is the canvas.** A whole-page capture's root is the document (`<html>`, at the page's
      origin), its scroll extent and at least the viewport. For such a capture (the tags file's `document`) the probe
      measures `<html>` so (`probe-page.ts` `canvas`): at the document's origin whatever margin `<html>` has (the frame's
      rect, the root's own x/y and the visual capture's window alike), its size as the capture's walker sizes the
      document, and a transparent `<html>` with no image painted by
      `<body>`'s background when CSS propagates it there (not when either contains its paint or layout). A design→code
      check is measured as before, and so is a `--root` capture's root — that element, `<html>` included.
    - **A page is checked in the state it was captured in** (#324). The capture scrolls through the page once before it
      reads it, so what shows, mounts or changes when it comes into view is in the screen. With `--tags` the probe does the
      same before it measures (`reveal-page.ts`, one function for both). An ordinary verify is as before: it scrolls only
      when a tagged layer does not show.
    - **A root that paints nothing has the colour the page shows behind it** (#520): its ancestors' colours as they lie on
      each other, then `<html>`'s, else `<body>`'s, then the browser's white (dark for a page whose `color-scheme` is dark
      only). The capture writes that under the root and the check measures it, both by `probe-page.ts` `shownBehind`. When a
      picture shows there, or a gradient that could not be written, or an ancestor paints only a part of it, it is no one colour: not
      measured, no pass. (Under a gradient that was written it is the page's own colour, and the gradient is compared.)
    - **A text is measured whole, and part by part** (#515). A captured text's characters are its element's text nodes and its
      inline children's, those that show; its x and width run over all of them. (In a design→code verify the inline
      children count when the element's whole text is the design's: a button's badge is another layer's.) `--expect --capture`
      writes the text's `parts` from the export's `runs`, the probe the same from the page (`styles.parts`: each element's
      characters with the colour, size, weight, slant, letter spacing, line height, case, underline or strike-through, and the
      font Chromium drew them in, read as the capture reads it), and the compare lays the two on each other letter by letter:
      `color of 'per month'`. Room the page gives words inside a text (the padding of a `<code>`) has no place in a Figma
      text: its width is a difference, and the note names the reason. Two widths are only known roughly and are listed to
      check by eye while they are near: a text the page cuts off with an ellipsis, and one with emoji or signs, which Figma
      draws with another font (seen live: 16 px against the browser's 20).
    - **A text that is part of what an element says is found by that part** (#539), never by its words: text beside a block, an
      icon or a float, the words in a painted box, a list's markers, a first letter that floats and the box it is on. The page map gives such a text its element and which of
      the element's runs of text it is (`text: {path, run}`; no `run`: all its words), and the probe runs the capture's own
      walk (`walkCapture`) to read that run as the page draws it now (`probe-runs.ts`): characters, box, parts. A run the
      element no longer has is not measured, no pass. A page map from before has none: those texts are looked for by their
      words, as they were.
    - **Rules about a build's mistakes do not apply to a capture.** The expectation says `capture`, and then: a layer paired
      with an `<img>`, an `<svg>` or an inline element has that element's box (in a build the tag slipped inside the
      container); no text is a placeholder and no layer a hover state by its name or its variable's (#529: a captured text is
      named by its words, a bound colour by its value); words in another case, or with more after them, are a difference that
      counts, also where the page repeats them.
    - **What the file does not have is compared too.** The expectation says what a captured layer paints nothing of (`bare`: no
      fill, no border, square corners, no picture), so a fill, a border or a picture the file lost, or the page was given
      since, is a difference. So is a text without a colour, and one whose first line starts elsewhere (its layer's `y`, stated when the
      frame places it: `textTop`; seen live within 1 px on 172 texts). A layer hidden or turned in the file is not paired. And the page map keeps what the capture's walk counted (`walk`: the elements, the texts, and by kind what
      no spec can say); the check walks the page again, and more of either (a badge, a shadow, a highlight added since) is no
      pass: `the page draws what it did not at the capture`. An instance's own layers are its component's, and listed as not
      compared; its words are looked for in its element.
    - **What was not compared is said beside the verdict**: a line `NOT COMPARED — look at these by eye: …` and `notCompared`
      in the verdict file. It counts, by kind, what the capture could not write (the page map's `lost`: the shadows and
      gradients Figma cannot draw or draws a little otherwise, `::before` / `::after` content, transforms, filters, the background of words inside a text) and what the
      compare lists to check by eye (a picture's pixels, a `<select>`'s arrow). What a form or a border
      loses is in it too: a dashed or shaded style, sides in several colours, a legend's gap, where a field cuts off a long value. A pass is about the rest.
    - **Shadows and gradients are compared by value** (#298). The expectation states each captured frame's and text's shadows and each
      frame's gradients, none among them (`shadows`, `gradients`), the probe reads the element with the capture's own conversion
      (`css-paint.ts`), and one row, `shadow` or `gradient`, names the first thing that differs (`radius 5 in the file, 15 on the
      page`). So a wrong, lost or added one is a difference, on either side. Tolerances: a channel or opacity one step of 255; a
      shadow's offset, radius and spread 0.5 px; a stop's place 0.01; where a gradient puts its colours on the
      box, a hundredth of its own length or half a px (not of the layer's size: on a low, wide one that would hide a wrong one),
      and what a layer of another size than its element makes of it, which its size row says; a turn 1 degree, its centre 1 px or a
      hundredth of the box each way. A page map from before shadows and gradients were captured (without `paints`) has none
      compared: those in the file are named to check by eye. A shadow whose spread
      was fitted to a border or ring is marked in the page map (`fit`), and the page's is fitted the same way before the two are compared, so the row states the fitted spread. So is a text whose words have several shadows now. Limits: what the capture did not write is not compared and is named; which picture a gradient
      lies over is not compared; letters filled by a gradient (`background-clip: text`) are see-through on the page and have a plain colour in the
      file, which is a `color` difference and no pass; Figma's ink of a text with a shadow has the shadow in it, so the width of one that hugs, and
      where the letters of one that is centred or set at the right start, are listed to check by eye. A design→code check
      still lists every shadow and gradient to check by eye.
    - **What Figma computed for itself is not graded as designed** (found live): `--verify` runs `--expect` with
      `--capture`, which lists as not comparable an inferred layout's gap and padding (a frame the capture wrote without
      auto-layout, whose layout Figma reads off the children — `padding: [0, 0, 446, 0]` on a page root with spare height;
      the children's positions are compared instead) and grades a hugging text by its ink width (renderBox, the text-ink
      tolerance), as a fixed-width text already is: Figma sizes the box with its own font metrics (212 px against
      Chromium's 210.83 for a 28 px heading). And the probe measures a captured text by the family Chromium drew it with
      (`probe-fonts.ts`, the capture's own reading): a CSS family the browser lacks is drawn with another, the capture
      writes that one, and the page shows it (Arial drawn as Liberation Sans on Linux; the one font the capture writes
      in another's place, Courier New for the Courier a Mac draws `monospace` with, is compared as that stand-in). A design→code check grades all
      three as before.
    - **A form control is the element its frame was made from** (#522). In a design→code verify a frame's id on an
      `<input>`, `<select>` or `<textarea>` is a tag that slipped inside the field, so its box and paint are not graded. In a
      capture they are the frame's own, and the one text in the frame is what the control shows: its value, else its
      placeholder. With `--tags` the probe reads the controls (`probe-control.ts`) and writes them as the measured file's
      `controls`; only then does the compare grade them. A control's words are in no text node of the page: the place and width of
      one line are read off the browser's own box for it, those of several are worked out with a canvas in the control's font.
      Where the browser cuts the words off or wraps them, the measurement says how far off it can be: within that, the
      value is listed as unverifiable (also when the two agree), beyond it, it is a difference. A hidden value is read as its dots, the browser's own label as the capture reads it, and an option or
      a group's label as a control of its own (#528). An option the page shows and the file has no layer for is not measured,
      so no pass. A select's arrow, or a text area's resize handle, has no row of its own (`arrows` in the expectation): it is unverifiable while the page
      draws one, a difference when it no longer does; a check box's picture is unverifiable. Before a measured file is written (any verify), the values its
      page's fields hide, and the texts CSS masks, are taken out of the selectors, accessibility snapshots and console messages in it. `--expect --capture` takes no text
      for a placeholder by its name: a captured text is named by its words.
    - **One command**, after the written root is read to disk (`figma_export_url {url: "<root id>", writeToDisk:
      true}`, whose index names the screen file): `capture-page --verify <export>`. It finds the capture by the root's
      name (`<name> @<width>`; `--name` and `--width` when renamed, `--url` when the page has moved), writes the tags
      beside the page map (inside the project on disk), runs the three scripts and prints its verdict line (how the
      layers were paired), the probe's match counts and the compare's headline (its notes left out); the compare's report
      is the verify set's, `<out>/verify/<Layer>__<id>.report.json` (default `design/capture/verify/`): never in
      `design/verify`, where a plan's verify reports are found, since it covers only the paired layers and can say pass
      where the check does not. Its exit is 0 when it passes, 1 when not, or the
      step's that stopped it. It writes nothing to Figma.
    - **Cost.** Nothing goes through `figma_write`: the export is written to disk and the check's answer is about ten
      lines. The schema and the tool's description are unchanged.
    - Not built: checking a screen the agent composed from code by hand (no page map pairs its layers; the probe's own
      text and position rules apply when the verify step is run on it directly); a check after every write by default;
      fixing what the compare finds (the agent patches the layers the report names, or captures again).

### Review picture

26. **A rendered before/after picture (#180).** The card's words say what changes; for what is hard to judge from words
    the designer sees it drawn. A picture is drawn only from the file as it is — a plugin cannot draw a change it has not
    made — so the "after" of a change exists only once it is in the file. The picture therefore rides on **Preview on
    canvas** (decision 18), which already puts the batch in the file on the designer's click, and on nothing else: it
    adds no write, no undo step and no put-back of its own. The one kind of change shown without a preview is the one a
    preview cannot take: what a delete (or a keyed re-send's removal) takes away, drawn as it is now.

    Rejected: drawing an after for every card by applying the batch, drawing it and putting it back unasked (the file
    changes before the designer approved anything, everyone in it sees it, every card leaves two undo entries, and a
    window closed mid-drawing leaves the change applied); offering a preview for every batch so any card can get a
    picture (the same costs, for the small batches whose old → new words already say enough); a before alone for every
    card (an export on every card, for a picture of what the canvas already shows).

    As built (#180): the pure half (which screens, the scale, the limits, the words where there is no picture) is
    `bridge/src/review-picture.ts`; finding the screens and drawing them, `figma-plugin/src/review-picture.ts`; when they
    are drawn, `figma-plugin/src/review.ts`.
    - **What is pictured: screens.** A changed layer is drawn as the screen it is on, the top layer holding it on its page
      or in its section, so the change is seen in place. A scrolling page (more than 3 times as tall as wide) is drawn
      by the largest layer within it that holds the change and is not. The layers counted are every existing layer the
      batch changes (a source edit's: every following layer) and the layer each move lands in, not only the ones Show me
      selects (it keeps 200 a line), each looked up once, for at most 4 s in all; the screens holding the most of them
      come first, at most 4, and the rest are counted ("+26 more not pictured"). A layer moved onto a page or into a
      section is a screen of its own after the move, so it is pictured as one before it too, counted once as itself,
      never for the screen it leaves.
    - **A preview is drawn twice.** When the designer clicks Preview on canvas, the before is drawn inside the preview's
      own run, right before the batch applies (the card says "Drawing the before picture…"). Once the card shows Keep /
      Put back, the same screens are drawn again as the preview landed, as an action of the card's own: Keep and Put back
      are live while it draws, and a click stops it from starting another export (exportAsync cannot be cancelled), so
      an after never shows the file put back. A preview not yet on the canvas when an answer, a withdrawal or an
      expiry is queued is not put there: the before stops; the preview's run asks again once the batch has resolved and
      before every change it makes to the file (the "Allow edits" check each op already makes, again after a new text's
      font loads, and before each image made or library item imported), and stops there. What it did is put back as for
      any failed batch (a create table made before an import included; "Allow edits" is still on, so this is no
      edits-off refusal), and a run that leaves nothing — refused on the way (a layer the designer deleted meanwhile), or
      stopped and its put-back whole (no change kept, no part the designer changed since left as they made it, nothing a
      deleted layer grew) — counts as not run: the card ends as asked, not as a failed preview; anything else is said as a failed preview's result. Each side is
      a row per screen, Before | After. A new frame has no before ("New — not in the file before"); its screen is added
      after the ones the before found. Only a screen the preview made is called new; one it did not make that the before
      missed says "Not drawn before the preview". Each preview's after belongs to it: one still queued when a second
      preview has begun draws nothing. The pair stays after Put
      back, titled as previewed: Apply resolves the batch again against the file as it is then, so the picture is what
      the preview was, not a promise. A second preview draws a new pair.
    - **What goes.** A card that offers no preview because the batch deletes layers or a keyed re-send removes them draws
      each delete's layer (the deletes first, then the removals; at most 4, the rest counted) as it is now when the card
      opens, its after "Deleted — only Undo in Figma brings it back" ("Removed by the re-send"). It is drawn beside the
      card's actions, never before them: an Apply or Reject is not held up, and once the window is told the card ended
      (an Apply says so before the batch has run) nothing more of it is drawn or posted.
    - **Limits.** Each layer is exported to fit 560×800 px (shown at half that) by the size it draws at (its render
      bounds when Figma has them: a line's stroke, a shadow), never more than twice its size. One side stops starting
      exports after 8 s, and keeps no picture that would take it past 8 MB; what is left says it is over the limit.
      exportAsync cannot be cancelled, so the drawing waits on one export (or its page loading) at most 4 s, and stops
      waiting within 50 ms once the card moves on (a Put back clicked): the export left running is dropped when it ends,
      and the Put back is not held up by it. Every lookup the picture makes (the before's scan, the after's look for what
      the preview made or moved, each layer before it is drawn) is waited on the same way; one that runs out of time
      says the limit, never that the layer is gone. A side's waits (lookups, page loads, exports, the before's scan and the after's look included) share its 8 s, and the after's
      look for what the preview made or moved has one 4 s limit in all: what it has not found by then is not looked for. Each layer is looked up again right before it is drawn, and again once its
      page is loaded: one the designer deleted meanwhile says "Not in the file any more", a hidden one
      "Hidden", one with no area "Too small to draw", one Figma refuses "Figma could not draw it"; a layer on another page
      is drawn once its page is loaded, without switching pages.
    - **The window closing mid-drawing** leaves nothing behind: drawing reads only. A preview already in the file then
      stays as applied, as decision 18 says; one whose before was still being drawn had not been applied yet.
    - **In the window** the picture sits below the card's buttons, so it never pushes Apply, Keep or Put back out of
      view, and scrolls with the window. The card says nothing changes until Apply only while it waits: not while a
      preview is on the canvas, being put back, or applied (found live).
    - **Cost.** The PNGs go from the plugin's main thread to its window only, through `postMessage` (shown through
      `blob:` URLs, freed when the picture is replaced or the card ends). Nothing reaches the agent: the reply, the
      ticket and the tool's description are unchanged, so the write-cost baseline is too.
    - Not built: a picture for a card that offers no preview and deletes nothing (its words, Show me and the canvas
      say it); a larger view of one picture; an after picture for a write that did not wait.

### Locks

27. **A locked layer is the designer's (#286).** Figma's lock does not stop a plugin, so the write keeps it. A layer is
    locked when it, or any layer above it up to its page, is; one this plugin session made is held to the same.

    As built (#286): the lock is read in `figma-plugin/src/locks.ts` (`lockedAround`), its words are in
    `bridge/src/lock-spec.ts`.
    - **Refused before anything runs:** a new layer (`createFrame`, `createText`, a `createTree` that lands in a section)
      into a locked parent or section; a move, a delete and a `replaceWithInstance` as decision 24 says; a keyed or
      component re-send that adds or reorders a child inside a locked layer, or removes (or builds anew) a locked layer or
      one that holds one. A section the batch is still to make is not locked, and an unlocked container that holds locked
      layers still moves.
    - **Waits, whatever "Review each change first" says:** a change of a locked layer's own values: `patch`, `setFill`,
      `setText`, `setReactions`, `setVariableMode`, `clearVariableMode`, and a re-send that updates one. A component's
      property definitions are its own values, and so is a locked child's place among its siblings when a re-send changes
      it. A re-send moves only the kept children that change place, which are the ones named, and what it builds; a new
      layer goes in beside them, so no other layer, the designer's own included, is moved. Between two kept children, the
      ones built anew take the replaced ones' places in spec order: A, Note, B re-sent as B, A is B, Note, A. The card's first line names them for the whole batch, each once: "Changes 2 locked layers: 'Badge', 'Title'
      (inside the locked 'Header')", five by name and the rest counted, with a Show me of its own.
    - **Skipped by a rule:** a locked layer a `patchWhere` fits is left alone. The match counts and the token are of what
      will change; the skipped ones are `match.locked: {count, layers}` in the dry run, "skips 1 locked layer: 'Badge'" on
      the card's line and `skippedLocked` in the reply. A rule that fits only locked layers is refused, as one that matches
      nothing is.
    - **Not the layer's change:** a variable or a style carries to locked layers as to any other, and a main component to
      its locked instances (its card line says how many: "12 layers follow, 3 of them locked"). A flow start belongs to the
      page.
    - **Nor is the plugin's own record on it (#443).** Each layer a keyed spec built carries this plugin's record of it as
      plugin data (`dtwin.spec`, `dtwin.id`, `dtwin.parent`), which no other plugin reads and Figma shows nowhere. On a
      locked layer a keyed or component re-send keeps, that record is brought to the new spec without waiting, and the
      layer is named neither on the card nor in the dry run (`locked`, `changedLayers`, `wouldWait`), when the re-send sets
      none of the layer's values: it gains a `handle`, or only fields the spec accepts and that set nothing (`renderBox`,
      `reference`, `fallback`, a box's page coordinates). A card for it would show the same layer before and after, and
      would come up for every locked layer the first time an agent gives a design handles. The record is in the batch's
      undo step and goes back with a failed batch. From then on the layer is known by that handle alone. Everything else is
      as above: a value that changes, the name included, waits and is named; so does its place among its siblings; a handle
      renamed or taken off again leaves the layer counted as dropped, which is refused, and so is a child added or reordered
      inside it; a layer locked while the batch runs stops a batch that changes it.
    - **Read again right before each change.** The card's comparison with the file includes each lock, so a layer locked or
      unlocked while the card is up brings it back anew. A rule's matches differ then, so its token refuses the batch. As
      the batch runs, a locked layer that no card named stops it: it is put back, and shown anew when it had a card, or
      refused when it needed none.
    - **Dry run.** `writeImpact` gives the locked layers (`locked`), `wouldWait` counts them, and the refusals above are
      `refusedByFile`. A `bind: true` re-send is bound to the file first (`figma-plugin/src/bind.ts`, which only reads), as the
      write does, so both plan the same update: a locked text whose new font no longer binds its style, say, is refused in both.
28. **An annotation is added, never replaced (#300).** `{op: "annotate", nodeId, text}` puts one Figma annotation on a
    layer, so a question of `audit-design` can sit where the designer works. (`figma-plugin/src/annotations.ts`)
    - **Always waits**, whatever "Review each change first" says: everyone who can open the file can read it. The card
      shows the whole text (at most 1,000 characters). `audit-design` never sends it; an agent does when the user asks. A
      batch with one offers no preview, whatever else is in it: on the canvas everyone could read it before Apply.
    - **The others stay.** Figma sets the list whole, and an annotation can be read with its text twice (`label`,
      `labelMarkdown`). Each one there goes back with one of them, the plain text when both read the same and else the
      markdown, and with its properties and category. The list is read again: one that came back other fails the op and the list is set as it was. The new
      one is a `label`: a question can hold `*`, `_` or `#`, which markdown would take for formatting.
    - **Once.** A text the layer has already, whoever wrote it, is not added again (spaces and line breaks count as one
      space). The dry run, the card and the reply say so, and the layer then counts as neither locked nor followed.
    - **Refused** before anything changes: an empty text, a layer whose kind has no annotations (a group, a section, a
      boolean operation), a layer of a library's component.
    - **Put back:** an annotation has no id, so the one added is found by its content and only it goes. One the designer
      added meanwhile stays; the added one, reworded by them, stays and its layer is named. An annotation they add while the card
      is up does not bring the card up anew, as nothing of it is overwritten.
    - A layer in a main component is a source edit, as for every op that sets a layer's values.

## Build order

Each piece is its own pull request into the write-plane base branch and is usable on its own. Pieces in
one wave can be built in parallel.

1. The measurement suite and its baseline; the tree spec (frames, auto-layout, text, placement, all or
   nothing).
2. Design-system references; patch by id with one undo per batch; a plain approve/reject card; spec from
   disk with stable keys and re-send updating in place. Checked against live Figma before wave 3.
3. Source edits; clone and patch with repetition; the designing skill and the docs. The review prototype
   runs alongside.
4. Starting from nothing: create variables and styles; seed them from code tokens; create components.
5. From an existing app to Figma: images; capture a rendered page as a screen; bind the capture to the
   file's variables and components.
6. Bulk patch by rule, with the dry-run token, once the review prototype has answered.

Starting from nothing comes before bulk patch because its chain of dependencies is the longest. All of it
is new TypeScript on the current op table, the consent gate and the whole-batch check.

## Out of scope for now

Nothing listed. (Deleting or moving nodes the agent did not create is built: decision 24; verify after write against
code, for a captured page, is built: decision 25; raw SVG input is built: decision 12; a rendered before/after picture
in review is built: decision 26.)

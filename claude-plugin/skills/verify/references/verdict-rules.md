# How `--compare` grades — the rules behind the verdict

The verify skill's step 4 names the four verdicts; this file is how each input is graded. Read it when a report
line needs explaining, before telling the user why a node or interaction landed where it did.

## Contents
- [`--record-plan` in full](#--record-plan-in-full)
- Run integrity
- Unmeasured is not passed
- Page overflow at the design width (`overflowX`)
- Interaction states and plan interactions
- Tag coverage, shared shells and foreign tags
- How a node was matched caps its severity
- `match (size)`: the element may not be the node
- Colours
- Text width
- Values a layer cannot show
- Opacity, table rows, strokes
- Excluded by method; numbers are px

## Run integrity

`--compare` reports `incomplete` when the measured file names no expectation, does not match it, or the status says
the verifier had not finished, or the status of the measured file's own run names another measured file, or no
status of the measured file's run records it — even with high mismatches: those numbers belong to an unverified
run, so they are listed but never graded `fail`. Every measured file the probe writes names its run: `--run <id>`'s,
or — without `--run`, build-screen's own loop — a run the probe starts and ends itself (`done`, or `failed` on an exit
3/4), so it is judged by that run like any other. A measured file that names no run (written by hand on a native
stack, or by an older probe) is judged by the run whose status is beside it: `incomplete` unless that run is at
`measured` or `done` and its status records this very file (its sha256 — `--status <Layer>__<id> --phase measured --run
<id>` records it). No timestamp decides which run a file belongs to. With no status beside it at all there is no run to
judge it by: nothing is said, and its interaction rows are agent evidence.

**The page was measured the way the design asks.** The expectation records dark mode and touch (`emulate`, from `--expect
--color-scheme dark` / `--mobile`), the measured file records what the page was opened with, and `--compare` is `incomplete`
when the two differ ("the page was measured in light mode, mouse, but the expectation asks for dark mode, touch"): measure
again. A file that states neither is light, with a mouse. When either is set the headline, the report's first lines and
`inputs.emulate` name it.

**The code measured is the code on disk.** The probe hashes the files of the screen's plan (`files[]` and every mapped
module) before it opens the page and again after it closes it (`measured.code`); for a measured file written by hand,
`--status` does it at `measuring` and at `measured` / `done`. `--compare` is `incomplete` when one of them has other
content now (or is gone), when the plan gained a file since, when the code changed, or was edited and put back, while the screen was being measured, or
when no hashes were recorded (an older probe, a plan written after measuring, or a hand-written file whose run never sent
`measuring`, was there before it, or was published from a folder other than the run's stage). So is one
measured from another project folder than `--compare` runs in: run the probe (or `--status`), `--compare` and
`verify-build --status` all from the project root, the folder that holds `design/plan/`. Every
one is answered by measuring again: another `--compare` of the same measured file cannot pass, though it does once the edit is taken back. The
report's `inputs.code` is the code that was measured. Not seen: a preview or static build made before the last edit
(rebuild first; `SAME BUILD SERVED` hints at it), and an edit the dev server had not served yet.

## Unmeasured is not passed

`notMeasured` has one row per node spec that got no measurement (so `nodesExpected − nodesMeasured` is exactly its
length); `fieldsNotMeasured` lists values a measured node did not report. Both block the pass. Silence is not
evidence.

`unverifiable` lists values the method cannot judge, to check by eye. These do not change the verdict: the headline counts them, and a page with nothing else
open is a `pass`. One thing listed there also has a reason of its own in the verdict: a text that is not drawn with the design's font.

A tagged layer that is rendered but does not show is not measured either: it or an element above it is at `opacity: 0`, or
it sits in a collapsed box that clips it (`height: 0; overflow: hidden`). The reason starts with `hidden:`. The probe first
waits up to 2 seconds for one that is still fading in, then scrolls the page through once for one that shows only when
scrolled to. A CSS animation is measured at its end, so an entrance that keeps its last state (`forwards`, `both`) shows; an
endless or scroll-driven one, and one that waits more than 2 seconds or is paused on a layer that shows without it, is
taken away and the element's own style is measured. Not held against a layer drawn in a hover/focus state, or one the design
does not show either (opacity 0 on it or above it).

**A layer drawn hovered, on a touch device.** With `--mobile` nothing of it is compared, not even what is the same at rest: it
has one row in `fieldsNotMeasured` (`hover state`), as has a hovered layer that states nothing itself, and each keeps the
verdict `incomplete`. Interactions triggered by hover are `not-probed` whatever the evidence says. Check both in a variant
without `--mobile`; the user may descope an interaction, not a layer.

**Evidence taken with a mouse, on a touch device.** With `--mobile` an `ok: true` row of any other trigger that itself says
`activation: "mouse"`, or carries `revealedBy` (a hover showed its opener), is `not-probed` too: tap it, where it shows
without a hover. A failed row stays a fail, and a descope still removes the row. Not caught: a row that states no
`activation` and no `revealedBy` passes on its evidence, whatever pressed it.

## Page overflow at the design width (`overflowX`)

The probe reads `measured.page` in the measurement pass (`scrollWidth` vs `clientWidth` of the document at the
measured viewport). A page that scrolls sideways at the design width is a HIGH delta on the root frame (field
`overflowX`, expected `clientWidth`, actual `scrollWidth`) — waivable: recorded as in step 6 with
`--node <frame id> --field overflowX`, only when the user says it is intended. It is not judged (coverage
`pageOverflow` says why, nothing graded) when the frame is designed to scroll horizontally, the viewport is not the
design width, the overflow is clipped (`overflow-x: hidden`/`clip` on the page: a note only), or the page was not
measured. `position: fixed` elements never count; an off-canvas absolutely-positioned or transformed drawer does.
`coverage.pageOverflow` reads `ok` | `overflows` | `clipped` | `not measured` | `not at design width` |
`designed to scroll`.

## Interaction states and plan interactions

Interaction states, not two: `pass` (driven, with the selector), `fail` (driven, did not work), `not-probed`
(nobody drove it — neither passed nor failed), `undesigned` (its destination was never exported: counted in the
headline, never blocks a pass; a probe showing it working still passes — decided at `--expect` from
`pages/index.json` and every `pages/<page>/index.json`, per Figma file — a `change_to` to a component variant never
counts as undesigned — so re-run `--expect` after exporting that destination), `descoped` (the user decided it
stays inert — see step 6).

The export cannot carry every control a design implies, so the plan's `interactions[]` rows —
`{nodeId, trigger, expect: "dialog" | "url" | "selector:<css>", destinationId}` (`destinationId` required for
`dialog`, whose trigger must be `on_click` or `on_press`) — are merged into the expectation at `--expect`
(`--plan <plan.json>`, else the ONE plan in `design/plan/` that describes the frame — its `nodeId`, else the id its
`<Layer>__<id>.json` name carries; several are exit 2 before anything is written: keep one, or pass `--plan`;
`--compare` picks the plan by the same rule, except that the plan file `--expect` merged from
wins while it still exists — an input note says so — and when that file is gone the reason names both plans and
asks for `--compare … --plan <its path now>` or `--expect … --plan <the plan you intend>`). A row naming no visible
export node, an unknown `expect`, a `dialog` without `destinationId` or on another trigger, or one duplicating an
export row (the export wins) is dropped, and `--expect` says why. Their hash binds the expectation: change
`plan.interactions` after `--expect` and `--compare` is `incomplete` until `--expect` is re-run (with the `--plan`
it names, when it names one; recording a waiver still works). A plan with `navigate` and a probe run without
`--steps` gets an input note. The report's `inputs.reach` records the `--steps` that reached the screen.

## Tag coverage, shared shells and foreign tags

**`untaggedInstanceSets` is tag coverage, not presence.** It lists instance sets the probe could not point at (no
`data-dt-node`, no reported setName). A list rendered by one `.map()` and a shared app shell tagged with another
frame's ids both leave gaps here by design, so it never fails a screen on its own — never read it as "N components
were never built".

**A shared shell is counted apart, for information.** An outermost instance whose nodes matched through another
screen's id (`tag-shared-path`, `tag-alias`, a shared component path) — or that the plan marks
`anchors[<id>].shared: true` — is a shared shell: the headline reads `nodes measured a/b (shared shell c/d)`, and
its untagged sets are listed under `untaggedInstanceSetsInShell`. The split never changes the verdict.

**Foreign tags are informational.** `data-dt-node` values on the page that name no node of this expectation — a
stale id prefix, another screen's id, an alias — are listed in `probe.foreignTags` (classified prefix drift / alias
/ unknown). They never change the verdict; a stale prefix is worth retagging. A layer with no tag of its own is never
measured by its text on an element tagged with such an id (unless that id is its alias or the same node under a drifted
prefix): it is not measured, and the reason names the element, so tag it if it is this layer's.

## How a node was matched caps its severity

Every measured node says how it was found (`matchedBy`). A delta on a node matched by `text-ordinal` or `tag-alias`
is at most medium; by `position` or any other value a hand-written probe invents (`structural`, …), at most low — the
original severity stays on the delta as `cappedFrom`, and `cappedBy` says which cap(s) applied (`"match"` for this
one, `"size"` for the `match (size)` cap below). No cap for `tag`, `tag-shared-path`, `text`, `frame`, a shared
component path, the hand-written synonyms `data-dt-node` and `id` (read as `tag`), or no `matchedBy` at all. A
capped delta keeps its lower severity, but any capped delta blocks a plain pass: the verdict is `incomplete` ("N
delta(s) on low-confidence matches — tag these elements"), never `fail`, never `pass`. A tag on the node's own
element removes the cap.

## `match (size)`: the element may not be the node

When the matched element is at least twice (or at most half) the designed size on an axis AND at least 8px off (a
hug axis that only grew counts only when the other axis is off too; TEXT nodes, leaves and inline matches are
exempt, and a frame root's height that only grew counts only when its width is off too), the report adds one medium
`match (size)` row (designed `[w, h]` → built `[w, h]`) and caps every other delta of that node at low — they may
be measurements of the wrong element. Check which element carries the id. If the user confirms it IS the node, a
waiver on `match (size)` accepts the element and lifts ONLY the size cap — its other deltas count again at their own
severity, unless a match-confidence cap (`position`, `tag-alias`, `text-ordinal`, a hand-written value) also
applies: that one stays until the element is tagged.

## Colours

Colours are compared exactly, as 8-bit red, green, blue and alpha. A colour at most 1 step out of 255 away in every
channel (`#121319` built as `#121318`) is a low delta: it stays listed, with the design's token when it has one, but does
not block a pass. The difference cannot be seen, but the build may have typed the value in instead of using the token,
which would then not follow a theme change: check it. 2 steps in any one channel, or a colour where the other side is
transparent, keeps the usual severity (high; medium for a border colour).

## Text width

Hug text (auto width) is compared box to box, tolerance 1px. Figma's box is whole pixels wide, and now and then one more than the
words need, so a page whose letters' ink is as wide as the design's (within 0.5px) is right too. Where the export does not say how wide
the ink is (an effect or a stroke is in its render bounds), or the measured file does not, a text up to 2px narrower than the box is `unverifiable`.
A browser adds the letter spacing after the last letter too and Figma does not, so it is left out of the measured width, and a centred or
right-aligned text whose letters are where that puts them is right.

Three things make a width, and the `x` of a centred or right-aligned text, `unverifiable`, each only where it explains the difference:
- The text is not drawn with the font the CSS names first (the machine lacks it, or the web font was still loading; the verdict is then `incomplete`, see *Text: extra characters, and the font it is drawn with*). That explains wider or narrower
  letters. It does not explain, and these keep their row: a box to wrap in that is narrower or wider than the design's, other line breaks, a letter
  spacing the design has not, another gap between words, and a centred text's middle or a right-aligned one's end somewhere else (also of a text
  with a shadow or a stroke: its box in the design says where they are).
- A sign in the text that its font does not hold (a star, an arrow, an emoji) is drawn with another font, here and in Figma. The probe sets
  the design's text once more in the design's sizes, weights and letter spacing, hidden, and measures it. Only a text that is as wide as that (within
  0.5px) is `unverifiable`, and only as far as another font can draw the signs of the line that sets the width: a symbol 0.4 to 1.2 of its own font
  size wide, an emoji 0.6 to 1.4, a dash, a dot or a quote 0.1 to 1. A margin, an icon, a letter or word spacing, or a size that is not
  the design's keeps its row, and so does a page rule such as `p::first-letter`, which does not reach the probe's text. Where a script of the page has replaced
  what the probe needs for this (`Intl.Segmenter`, `Element.append`), nothing is excused. What stays hidden is a sign drawn with the wrong font.
- The browser draws the letters whole pixels wide because of the machine's font hinting (Linux; the probe starts Chromium without it, which a
  Chrome of its own, `--browser-path`, and system fonts can ignore), and with the font's own widths the text would be right.

Fixed- or fill-width text is compared by ink: the
built text's width (`textBox`, a `Range` over its characters) against the design's rendered text width
(`renderBox.w`), tolerance 3px, labelled `width (text ink)` — the Figma box of a fixed-width text is listed under
`notComparable`, except where that box sizes its parent: a fixed-width text in a parent that hugs its width (truncated or not) carries
`boxWidth`, compared (as `width (text box)`, tolerance 1px) against the width of the text's own element — not
measured when the id sits on a padded element or a container tag (`<td>`, `<button>`, …), whose box is not the
text's. Width is not comparable only when the DESIGN truncates — its ink fills the box (ink ≥ box − 3px) or
it allows more than one line (`maxLines` > 1); a text set to truncate whose ink ends well inside its box is compared
by ink. A placeholder's width and x are not comparable (no `Range` reaches its characters). A TEXT node's x and
width come from `textBox` only, so the probe reports it for every TEXT node.

The spaces a line of preformatted text starts with (`white-space: pre`, `pre-wrap`, `break-spaces`) are left out of
`textBox`. When the design's own text starts with spaces, its x and width are its ink's too, also for hug text: a build that
indents by another amount, or loses the indentation, is an `x` delta. With an effect, a stroke or an
underline on that text (the ink includes them) its box is compared, spaces included. When the design holds
the letters only and the page starts every line with the same spaces, that is no `text` row: `x` shows where they start.

`x` is the leftmost line's, so the built-in probe also reports where each line of a text starts (`textLines`; in a centred
text its middle, in a right-aligned one its end), and the design's is worked out from its spaces, its paragraph indent and
its alignment:

- A line in another place because of the spaces it starts with, or ends with where they move it, is a low `text` row. How the page
  makes the room does not matter: a padding, a margin or a `text-indent` as wide as the design's spaces is right.
- A line moved by a style alone (a `text-indent`, a padding, another `text-align`) is a medium `line starts` row.
- What Figma does with spaces in a centred or right-aligned text (measured; a page that differs has a row):
  - Spaces a line starts with take room: they move a centred line by half their width, and a right-aligned one not at all.
  - Plain spaces before a line break move the line, also before one that ends the text. At the end of the whole text they move nothing, so a page that
    keeps them there and is moved by them has a row. Nor do plain spaces where a row wraps, however many.
  - No-break and wide spaces always count: before a line break, at the end, and where a row wraps after them. Plain spaces after them at the end, or where the row
    wraps, do not. Those that follow a plain space where a row wraps start the next row when they do not fit.
- Em spaces that do not fit after a word all start the next row in Figma, in any alignment. A browser leaves them out, so the page has a `line starts` row. After a
  Hebrew letter one em space is no place to wrap; a page that wraps there has a low `text` row.
- A hugging text with a line of only white space that can be the widest: its box says nothing of its letters, so `x` and `width` are compared with the ink. Without
  an ink they are `unverifiable`, unless the letters are outside the box.
- Figma's ink holds an em space or a thin space (not U+3000) up to where it starts: at the start of a line, at the end of one or of a row, and in a line of nothing
  else. `x` and `width` are compared with the place and width of the letters without them, so a page that leaves such a space out before a word has an `x` row.
  A hand-written probe does not tell how wide they are: `x` and `width` are `unverifiable` where they differ.
- Not measured in Figma, and `unverifiable` as `line starts` where only that decides: how wide other wide spaces are (an en space, a figure space), and any wide space in
  another font than Arial; spaces at the ends of Arabic lines; no-break or wide spaces that have no room, or just enough, where a row wraps (other than em spaces after one word); a line with no
  room for all the plain spaces before its line break. A build that is wrong either way has its row. The rules above for plain and no-break spaces are applied to every font.
- A tab is right where the page draws it as wide as one space, which is what was measured in Figma. Lost before a line, it is a low `text` row; as
  wide as anything else, `line starts` is `unverifiable`. In a text on one line `x` tells.
- An empty line before or after the words is a low `text` row when the page has it not, unless the place or the height shows that
  something else makes the room: a padding, or a margin beyond the design's own gap. Where the export does not say how high that line is, it is `unverifiable`. A browser draws no line for the last line break of a text.
- A line break is right however the page makes it: a `<br>`, a kept `\n`, or a block (`<p>`, `<div>`, a list item) drawn below the
  one before it. Blocks side by side are one line, so a break the design has there is missing. A break or a block too many is a `text` row,
  also where the design's line only wraps.
- How far down each line is from the one before (from middle to middle) is compared with the design's line height, its empty lines and its
  paragraph or list spacing, whatever makes the room (a line height, a margin, a `gap`, an empty block, a `<br>`): another distance is
  a low `text` row that names both. So a later line with a line height of its own has a row, and so has a paragraph spacing the page
  leaves out or adds. The rows of a line that wraps are compared the same way. A page whose line height is wrong everywhere has only the `line-height` row.
  A `<sup>` or `<sub>` that makes its line higher moves the lines after it, which Figma does not do: `line-height: 0` on it keeps them in place.
- Where the design leaves the line height to the font and the page does too, the lines are where the browser puts them, also those
  with an emoji or letters of another font. Where the page sets one, the design's place is known only from a box that hugs the text and has no such
  letters; else `text (line height)` is `unverifiable`.
- A part of the text in another colour, size or weight than the design gives all of it has a row that names the part (`color of 'two'`:
  high; `font-size of …`, `font-weight of …`: medium). Where the design itself has several parts, each one's size, weight, colour, family, line height and letter spacing is compared at that
  part's letters, whichever element holds them; what is wrong from the first letter on is the text's own row (`font-size`, high). A line is as high as its highest
  part, so a lower line height beside it is no difference, nor is a lower part that takes the height of the line around it.
  A part that sets where its line starts or ends in the design is judged at its own line height, also where the line then is hardly lower.
  Where that makes a row of the page higher that holds only the lower part, it is one (`line-height of …`). Each line is also judged as it is drawn: when
  its height, or how far down in it the words are, is off by more than 2px and none of its parts has a row yet, the part that does the most of it has one. So the
  line height of the element around the parts counts too: a line of small letters in a block of a larger font is drawn too high (put the size on the block, or
  `display: block` on the part). Where all parts have one line height, a line can be as high as that, as in Figma, or as high as a browser makes it.
  Letters the page raises or lowers (`<sup>`, `<sub>`, a `vertical-align`, a `position: relative` with a `top`, a `translate`) by more than 1px are listed as `raised or lowered letters`
  under `unverifiable`, with how far, unless the design raises them with a font feature: a Figma text has one baseline. Like all that is `unverifiable`, that alone does not keep a page from passing. They are no line height: in a text of several sizes or line heights they have a `line-height` row where
  their own line box makes the line higher or lower than designed. Letters filled with a gradient or an image where the design has one colour have a high `color` row. A hand-written probe reads
  no letters (`styledParts`): then only the first part's size and colour are compared, and the others are `unverifiable` (`font sizes`, `font weights`, `text colours` …).
  An expectation from an older version has only the first part: such a text is `unverifiable`, and the verdict is `incomplete` until `--expect` is run again.
  Of more than five colours (or sizes, or weights) that differ, the first four have a row each and the fifth row is for all the others (`color of 20 more parts`).
- Words of the text that are in the page but cannot be seen have a high `text` row that quotes them: cut off (`overflow: hidden` on a box of no or too little
  height or width, a `clip-path`, a visually hidden class), not drawn (`visibility`, `opacity: 0`, `display: none`, no size) or transparent. Part of a text that something
  inside it fades has a medium `opacity of 'two'` row.
- See-through text is right however the page makes it so: in the colour, or by an `opacity` on the text, on a part of it or on what is around it, as long as
  each letter has the design's colour and is as faint as it is there with the layer's own opacity. Twice as faint, or not at all, has a `color` or an `opacity` row.
- Figma draws an emoji at full strength whatever the alpha of its colour in the export, and a browser fades it by that. So one with a see-through colour on the page
  has an `opacity of …` row, and one in a colour without alpha is right. An opacity on the layer, or on one around it, fades it in both and is compared. An emoji in
  one part with letters is `unverifiable` (`opacity (emoji)`) where the page fades it with them; the letters are compared. An emoji here is a character that is one
  by itself (a party popper, a bolt, a flag), with either selector after it or none. Measured in Figma in two fonts: the design's font and the selector change nothing.
  Signs joined into one emoji (U+200D) count as one too, which was not measured.
- A keycap (`1` or `#` + U+20E3, with U+FE0F between them or without) is plain text in Figma, in the text's colour and as faint as its alpha (measured), and is compared
  like a letter. A browser with an emoji font draws the one with U+FE0F as an emoji, wider than Figma draws it, which can have a `width` row.
- A sign that is an emoji only with the emoji selector or where no font has it (with U+FE0E, with U+FE0F or with neither). That is every character with an emoji
  form that is not an emoji by itself, about 200 of them: a heart (U+2764), a heavy tick (U+2714), a play sign (U+25B6), and also the card suits, the arrows
  U+2194 to U+2199, `‼` (U+203C), `ℹ` (U+2139), the small squares U+25AA and U+25AB. Only the heart, the tick and the play sign were measured in Figma; the others
  are taken to be drawn the same way. Not among them: `©`, `®` and `™`, which every text font holds, so they are compared like letters. Figma draws such a sign
  from the design's font if that font has it, in the text's colour and as faint as its alpha, and else as an emoji, which that alpha does not fade. The same heart
  is the one in one font and the other in another (measured), and the export names the text's font, never the one that drew a sign. So where its colour in the design is
  see-through, such a sign by itself (a part or a text of its own) is right on the page as faint as that colour and also not faded by it, and is `unverifiable` as
  `opacity (sign or emoji)`: look at it. Everything else is compared: another hue, an alpha that is neither of the two, an opacity on the layer or around it. In one
  part with letters it is compared as they are, by the design's colour, and listed; a page that draws those letters without the alpha has its `color` row. In a colour
  without alpha nothing is unknown: it is compared like a letter. A star (U+2605), a light tick (U+2713) or an arrow (U+2192) that no emoji font has is a plain sign
  always. Not measured, and compared like a letter: such a sign with a skin tone after it.
- A sign that is an emoji by itself (a bolt, U+26A1), with the text-style selector U+FE0E after it, is an emoji in Figma all the same (measured) and is judged as one:
  with a see-through colour on the page it has an `opacity of …` row. A browser may draw it as a plain sign in the text's colour, which Figma does not: it is
  `unverifiable` as `color (text-style sign)`, its colour is not compared, and it is to look at. In a text of one style without anything see-through it is listed
  only where the page gives it a colour of its own. A lone regional indicator (half a flag) counts as an emoji; Figma draws nothing for it.
  Not told: what a box around the text's own element cuts off, what lies over it. A text with its own truncation in the design (an ellipsis, a number of
  lines) may be cut off anywhere. One that runs past the edge of a frame that clips its content may be cut off where that frame does it: words the
  design shows still have the row. Where the text is in that frame is not always known (a grid, a wrapping list): one larger than the frame may then be cut off anywhere.
- A gap between two words that a padding, a margin or a flex `gap` makes is right when it is as wide as the design's spaces, within half
  a space (at least 2px). Another is a low `text` row, also on a line that is not the widest.
- A text in blocks that is turned, written vertically or over 50,000 characters is `unverifiable` as `text (line breaks)`. List items are apart by the
  list spacing, not the paragraph spacing. The room between an item and a paragraph beside it is `unverifiable` as `text (room between lines)` when the two spacings differ.
- A list's box and ink in Figma hold its markers. Its `x` and `width` pass when the page's element has the design's box; read from
  the ink they are `unverifiable` when they differ. Its items must start as far in as each other when all are of one kind and level and left-aligned; how far that is from its box, and any other list's line starts, are not compared.
- Spaces are as wide as in the font of the words beside them, also when these are of another size than the rest.
- Where a line wraps, the spaces before it are in its first row and those after it in its last. On a right-aligned line they move no
  letter, but leave less room before the first break: another break is a low `text` row, and `line breaks` is `unverifiable` when
  it is too close to tell. A line that wraps after another word for any reason but these and the wide spaces above gets no row.
- A note that names an icon: it takes room in its line, which moves the words of a centred or right-aligned one.
- A text of more than 50,000 characters is not read line by line: `line starts` is `unverifiable`.
- A no-break space (U+00A0) the page has at the same place is no row. One it has not is the low `text (invisible character)`.
- A character without a width (U+200B, a soft hyphen) on one side only is a low `text` row, not a change of the copy.
- Figma has no word spacing: a CSS `word-spacing` that changes a gap between two words is a low `word-spacing` row, beside the `width` row
  when that line is the widest.

A hand-written probe reports no `textLines`. The spaces are then compared as characters: a low `text` row when `x` cannot tell
(`textBox.unwrapped` is not reported: the page wraps a line, or splits the text over
elements), when the design is indented by another amount, and when a later line is indented further than the first.

The spaces a line of preformatted text ends with are left out as well, also those that hang where the page wraps a line. Figma
leaves them out of a text's ink and of a box that hugs it (a no-break space or a tab is in that box, so for a hug text that
ends a line with one only plain spaces are left out). They count where the page draws an underline or strikethrough
under them: Figma draws none there, so the page's line is longer than the design's and has a `width` row (end the
underlined element at the last letter). A background or a border under them belongs to its own layer, whose box is compared: a
`border-bottom` that stands in for a text's underline and runs on under the spaces has no `width` row, so look at it by eye.

## Text: extra characters, and the font it is drawn with

Icon glyphs after the designed words (a sort caret, an arrow, an icon font's character, a "+" after a word) are a low
`text` delta. A character that changes what the words say is a copy change, high: "25" built as "25%", "Name" as "Name:".

`font-family` compares the first family of the CSS stack, then the font Chromium really drew:

- The page's `@font-face` for that family did not load: a `font-family` delta (medium) that names the font drawn instead.
- The page declares no `@font-face` for it and the measuring machine has no such font: `unverifiable`, one row per family, and the verdict
  is `incomplete` and names the font: nothing that depends on the letters could be compared. Either its stylesheet did not load, or it is another
  platform's system font. Load the font on the page, or measure on a machine that has it. A web font that was still loading is the same: measure again.
- Two of these are no fault of the page and leave the verdict alone: the machine has the font and it does not hold the text's characters (a text of only an arrow
  or an emoji, another script) or goes by another name there, and macOS draws SF Pro (Text or Display) with its own cut of it, which `system-ui` after it in
  the stack gives. Look at them by eye. The cut has to draw the text itself: a font of the machine beside it may draw only what a font can lack (an emoji, an arrow,
  letters of another script). Where a serif draws the letters and the cut only an arrow, the verdict is `incomplete` and names both fonts. It is the same wherever
  a web font of the page draws some of the text's own characters beside the cut, also only an emoji or a sign: which of the two drew the letters is not known.
  The fonts of the machine beside the cut may draw, together, one glyph for each emoji, sign or space that is not ASCII and two for each letter or mark that is
  not ASCII, and none of an ASCII character; an emoji that the machine's emoji font draws in pieces, having no one glyph for it, counts as one. A wrong page
  can still pass where another font of the machine draws no more glyphs than that (a text in Cyrillic or Greek with one sign from the cut, a key hint). SF Mono and SF Pro Rounded have no such cut in Chromium, which does not know `ui-monospace` or `ui-rounded` and draws
  the next font it finds: they count as any other font that is not there.
- The font drawn is the family when its name differs from the CSS one only by a weight, a slant or "Variable" (`Kelp Medium` drawn with `Kelp`). A name
  that adds a cut is another font, whose letters are not the design's: `Kelp Mono` drawn with `Kelp`, a condensed, rounded or display cut drawn with the plain one.
- A part of a text that the design has in a family of its own is judged by that one the same way. In a text of several pieces each is judged by the
  fonts of its own letters: a web font in one piece neither hides nor blames the font of the next, and the font named is the one drawn in that piece's place.
  A hand-written probe tells none of this.

## Values a layer cannot show

A radius on a layer that draws nothing (no fill, stroke, effect or clip) is `notComparable`; so is padding a fixed
axis cannot show — per side: in an overfull fixed box only the side the content does not start from (start-aligned
→ the end side; centred, or `space-around`/`space-evenly`, → both), and both sides of a centred axis with equal
padding. On a wrapping auto-layout list's main axis the padding sets where it wraps, so it shows (even when
centred): that axis is overfull only when its largest child alone is wider than the inner width; on its cross axis
the content is the stacked lines (children packed into lines, each as tall as its largest child, plus the gap
between lines). A FRAME/INSTANCE id on a `display: inline` element measures its text's box, not a frame's: its
width, height, x, y, radius and padding are not measured — tag the element that owns the box.

**Content past a fixed box.** When a fixed axis's in-flow content plus padding is larger than the box and the layer
does not clip, Figma shows the content past the box. The spec keeps the nominal size and adds
`nominalOverflow: {w|h: {nominal, content}}`. A size delta on that axis stays a delta at its usual severity (either
size may be what the designer meant), but it carries `cause: "nominal-overflow"` and a note, shown in `report.md`
as `nominal overflow: …`: `height:<nominal>` with visible overflow reproduces the design. On a layer that clips, the
nominal box is what shows and the delta is a plain one.

**Assets built as images.** A FRAME/INSTANCE exported as an asset (an asset file or vector geometry) carries
`asset: true`. Built as an `<img>` or `<svg>` (the file it was exported to), that leaf is the node: its width, height, x and y
are compared. Its paint, stroke, radius and padding are drawn inside the asset file and are not measured. Any other
FRAME/INSTANCE id on a leaf (an asset on an `<input>`, a plain frame on an `<img>`, …) is still read as a tagging mistake (a `...rest` spread): tag the
container.

**Asset identity: is it the right file?** Each exported asset the screen's `.assets.json` lists, built as an `<img>` or
inline `<svg>`, is compared by content, whatever the file is called in the build: a raster by its bytes, an SVG by its
drawing (shape geometry, stroke width, transforms and any embedded image — not its colour, size or defs; `fill` checks colour). `coverage.assetIdentity`
counts `verified`, `wrong` and `unverified`.

- The expected file, an image fill's source file, or a re-export of the same drawing (Figma's noise): verified —
  unless a CSS rotation or flip leaves it turned: then `unverifiable`, compare it by eye with the design. An icon's file
  already has the layer's own rotation, so an extra turn usually draws it the wrong way round (an up arrow pointing
  down). It can also be right: a drawing that looks the same turned, or an image fill's source file.
- Another file of this export (its `assets/`, other screens' too): a high `asset identity` delta naming both files —
  unless a CSS rotation or flip leaves it turned (a down arrow drawn as the up arrow): then `unverifiable`, compare it by eye.
  Turned by less than 5° it is still the wrong file, and high (not when the designer tilted the layer; a flip or a quarter turn is no tilt).
- Anything else is `unverifiable`, never passed and never failed, with its reason: a re-encoded or optimised image, an SVG
  rewritten by an optimiser, a `<use>` sprite, a CSS background or mask, an image whose bytes cannot be read back, a native
  or hand-written measurement. A placeholder image from elsewhere lands here too — read these rows.

An image layer with no other value to compare gets a row for its identity alone (no size is graded); with no matching
element, or drawn in a hover/focus state measured at rest, it is unverifiable rather than not measured. One whose tagged
element is hidden (the reason starts with `hidden:`) is not on screen: that is not measured, and blocks the pass, unless the
design does not show the layer either. A tag on a `display: contents` element has no box to measure: put it on the `<img>`
or `<svg>` itself, or the row stays unverifiable. Re-run `--expect` after a pull to pick the manifest up; without one nothing is
checked, and `--expect` says so.

## Opacity, table rows, strokes

**Opacity is stated on every node that paints or carries copy** (1 when the design leaves it at 100%), so a built
`opacity: 0.5` is a delta (at 0 a tagged layer is not measured at all: see Unmeasured is not passed). A node drawn in a hover/focus state whose opacity was only measured at rest is not measured
for opacity (a hover-revealed control reads 0 at rest).

**What is around a layer fades it too.** The probe reads every see-through element between a measured layer and the
nearest measured layer it sits in, and `--compare` holds their product against the design's own faded layers there. So a
wrapper with nothing else to compare (it has no row), one the page adds, and a group the design fades and the build does
not are each one finding, however many layers they fade: field `opacity` on the design's layer when it is one, else
`opacity (inherited)` on the first layer it fades. The note names the page's element, so fix that one, not the layer in the
row. The same opacity somewhere else (on a wrapper around the layer, or on each layer of a faded group) is as designed. A
transition still running is read where it ends; an endless one of the page's own at its most opaque; what is painted in the top layer (a modal dialog, an open popover) is not
faded by what it sits in. Not seen: a wrapper with no row that is not tagged and holds no measured layer; `filter` and
`mask`; a hand-written measurement without `fades`, or an expectation written before this check (re-run `--expect`).

**Rows don't draw corners.** `border-radius` on a `<tr>` (or `<thead>`/`<tbody>`/`<tfoot>`) does not render,
whatever the computed style says: radius on such an id is not measured — report the corner cells' radii under the
id, or tag the cells.

**Strokes may be rings.** A stroke built as a ring (`box-shadow: 0 0 0 Npx`, Tailwind `ring` / `inset-ring`) or an
outline at offset 0 / −width / −width/2 (a centre stroke) is read as the border (`strokeFrom` says which, `strokeAlign` which side). A real border
width is compared against the design width as CSS draws it (Chromium floors a border to whole pixels, minimum 1px),
a ring's against the designed width; tolerance 0.5px either way, so a 1px design built with no stroke is a delta.

**A collapsed table shares its lines.** With `border-collapse: collapse` two neighbouring cells draw one line, and both
report it (`sharedEdges` names the cells across each side and the line drawn there). Per-side border widths on such an
edge are compared as that one line: designed on either cell, it is right for both. An extra outer edge, a line neither
cell has in the design, or a designed line that is not drawn is a delta; an undesigned line beside a cell that is no node
of the design is `unverifiable`. A line the page puts on the row (`<tr>`) or its row group counts as that same line, and so
does one the design has on the row: a row's own sides are compared with what its cells show. With separate borders a row
draws no border at all, whatever its computed style says, so there only the cells' count. Unverifiable too is every side of a cell in a table that is not a plain one (its display or its rows'
changed, vertical writing, overlapping spans, a collapsed row, generated content between cells, a border on a `<col>`).

## Excluded by method; numbers are px

**Excluded by method** (`notComparable`, `unverifiable`) and the report's `limits` say what this method cannot see
(shadows and blurs, gradient, image and stacked fills or strokes, a dashed stroke, italics, underline and strikethrough: one
`notComparable` row each, so check them by eye — of stacked solid fills the colour they show together is compared, or the
lowest one's when the build draws the others as layers; `::placeholder` colour unless reported, and never on an `<input type="date">` or another type that does not show its
placeholder; `::before`/`::after`, a `rotate` that reads `transform: none`, the fill of
an icon drawn by an `<img>`). Say them; they are not passes.

**Numbers are px.** A number or a `"20px"` string is compared as 20 (`letter-spacing: normal` is 0, and so is
`gap: normal` when the probe reports `display` flex/grid). A percentage, another unit, any other keyword, or a value
CSS cannot produce (a negative size, padding, radius, font-size or gap, opacity above 1, a row gap wider than its
table) is listed as not measured with the reason, never compared as text. An unverifiable value (an `<img>` icon's
fill) is counted in the headline; it does not block the verdict, and it is not a pass — compare the asset file.

## `--record-plan` in full

`--record-plan` writes the plan's `verification.recorded` block from this report, so nobody copies it in by hand. The block is the tool's, written whole every run: the report's file, sha256, verdict, headline and counts, `mode` (`"static-only"` + the measured file's `reason`, and no `renderer`, when it was static-only), `renderer`, `artifacts`, the open high/medium `deltas` and `a11y` (when the behaviour checks ran). Never edit it: `verify-build` **blocks** on a key it does not write, a value of the wrong kind, or a verdict, headline or count that the report it names (same sha256) does not say — or any other key that report decides (mode, reason, renderer, the deltas, a11y); the edit reopens a plan the hook had closed, and `--status` then reads blocked (or failed, when a report says fail — that comes first). Re-run `--compare --record-plan` (or restore the block); a residual the builder keeps goes in `deviations[]`, never in the record. The rest of `verification` — `coverage`, notes — is yours, and `deviations`, `waivers`, `descopes` and `status` are never touched. A plan recorded before the block held all of this (or filled by hand) keeps `mode`, `artifacts`, `deltas`, `a11y`… at the top level of `verification`; the first `--record-plan` removes the ones the new record holds (the record has its own, written from the report), with a note — a hand `a11y`, or a `reason` (static-only) or `renderer` (rendered) this report does not give, stays at the top level and is still read from there — and after that a key the record holds — or a hand `headline`/`verdict` — at the top level is ignored, with a warning; recording never reopens a plan (the hook's hash does not cover `verification`; a hook record from before that change is re-stamped in the same write). The plan is the one the compare already uses (`--plan <plan.json>`, else the ONE plan in `design/plan/` that describes the frame); none, or several and no `--plan`, is exit 2 before anything is compared. The plan records project-relative paths only: a report written outside the project (`--out` elsewhere) is exit 1 — the report stays written, the plan is not updated. If the report is edited or re-run later, `verify-build` warns that `plan.verification` records an older run — re-run `--compare --record-plan`; the report, not the plan, carries the verdict.

# IR field reference — what a node's `tree` can carry

Every field here is **optional**; absent usually means the Figma default. Read this before mapping a
screen, when a node has a key you don't recognise, or before building anything interactive, scrolling,
themed or animated. The audit-design skill reads it too — it is the one field reference, so a field is
described (and corrected) in exactly one place. For *which file to open*, see `export-layout.md`. For
how a value becomes code on your stack, see the profile.

The file has two parts: the *Scripting quick keys* (next — the same text as `design/export/SCHEMA.md`), then the
full field reference, whose **Contents** list follows the quick keys.

<!-- quick-keys:start -->
## Scripting quick keys

Read these before writing ANY script against an export JSON (field names guessed from Figma's Plugin API are wrong).

- **The tree.** A screen file (`pages/<Page>/<Screen>__<id>.json`) holds it in `nodes[]` — a `--node` pull has exactly
  one root, `nodes[0]`; a page-walk layer file holds it at `tree`. `pages/index.json` `layers[]` lists every screen
  — `file` and `texts` on every row (`title` when the frame shows text); a `--node`/selection row also has `w`/`h`
  and, when written, `variables`, `assets`, `reference` (a page-walk row has `nodes`/`bytes`; its `reference` is
  in the layer file) — read it instead of building filenames.
- **Text** is `text`, not `characters`. Type: `font.size`, `font.lineHeight`, `font.weightValue`, `font.letterSpacing`,
  `font.family`, `font.color` (there is no `style`). `runs[]` present = mixed formatting: `font` is then the FIRST
  run's — read every run.
- **Size** is `box.w`/`box.h`; there are no top-level `width`/`height`. A single-screen index row repeats the size
  as `w`/`h`.
- **Position.** `box.x`/`box.y` are PAGE (canvas) coordinates — frame-relative = `box.x − <root>.box.x` (root = `nodes[0]` in a screen file,
  `tree` in a page-walk layer file). A node's
  own `x`/`y` are relative to its nearest frame / component / instance / section ancestor (Figma skips GROUPs and
  boolean operations; the page at top level). Both exist only when the parent does not lay the node out (no auto layout,
  or `absolute:true`); inside an auto-layout parent the position comes from the parent's `layout` (padding, gap,
  order). `layout.inferred:true` is a guess on a frame without auto layout — its children still carry `x`/`y`.
- **`absolute:true`** = out of the parent's auto-layout flow, placed by `x`/`y`; absent = in flow. `layout` describes
  how a node lays out ITS OWN children, so only a node that can hold children has it: `layout.mode:"absolute"` =
  no auto layout inside — it never means the node itself is absolute.
- **Child order.** `children[]` is Figma's layer list: paint order bottom → top (reversed when the parent's
  `layout.reverseZ` is set). In an auto-layout parent it is also the flow order (first = leading); otherwise — and for
  every `absolute:true` child — the visual order comes only from `x`/`y`.
- **Hidden layers stay in the tree.** `hidden:true` sits on the layer that was switched off; its descendants are not
  flagged on its account (they may carry their own). Skip a node when it OR ANY ANCESTOR is hidden. There is no
  node-level `visible` key.
- **Layers Figma could not read.** `unreadable` (Figma's error) marks a STUB: only `type`, `name`, `id` and `hidden` are
  known; its look, text and children are missing, not absent. A table cell can be one too. `propsUnreadable:true` on an
  instance = its `props` are missing because its component set has errors in Figma, not at their defaults.
- **Scroll.** `clip:true`; `scroll` (`horizontal`/`vertical`/`both`, a node field — not under `layout`);
  `fixedChildren:N` = the LAST N entries of `children[]` stay pinned while the rest scrolls (Figma moves fixed layers
  to the top of the layer list); fixed only — "sticky" is not exposed, so a Sticky child is not marked. Each pinned
  child carries `x`/`y` (in an auto-layout frame Figma lets only an `absolute:true` child be fixed); place it by its
  `y` (top bar → sticky top, bottom bar → sticky bottom).
- **Render bounds.** `renderBox` (only when it differs from `box`) = Figma's render bounds: larger than `box` for
  shadow / stroke / blur; on a TEXT usually smaller than `box` (observed).
- **Three `strokes`.** `strokes` is always an object (`colors[]`, `weight` or `weights{}`, `align`…);
  `geometry.strokes` is a list of SVG path strings; `tokens.strokes` is a variable name (or a list).
- **Tokens.** `tokens.<property>` = the bound variable's NAME — a string, or a list when several paints are bound;
  paint-level `fills[].tokens.color`; text `textTokens` / `runs[].tokens`. Never map by the hex beside it.
- **Ids.** Inside an instance a node id looks like `I<instance id>;<layer id>` (observed) and differs per instance;
  the component itself is `mainComponent` (`key`/`setKey`).
- **Files.** `asset` and `reference` are paths relative to `design/export/` (`assets/<file>`); `assetFrom` = a hidden
  graphic reusing a visible twin's file; `assetSkipped` = no file at all. `<Screen>.assets.json`
  (single-screen pulls) lists every file.
- **Older exports.** A file pulled with an older plugin also has `gridColumnStart:-1` / `gridRowStart:-1` on every node,
  `gridAlignSelf` / `gridJustifySelf` on a node whose parent is not a grid, and `layout.mode:"absolute"` on every
  TEXT, shape, SLICE, STICKY and other leaf type (a node TYPE that cannot hold children has no `layout`) — ignore all of it
  (design-diff does).
<!-- quick-keys:end -->

## Contents
- [Handoff: annotations, status, visibility](#handoff-annotations-status-visibility)
- [Tokens, styles and theme modes](#tokens-styles-and-theme-modes)
- [Text](#text)
- [Layout: flex, grid, scroll, sticky](#layout-flex-grid-scroll-sticky)
- [Sizing, boxes and constraints](#sizing-boxes-and-constraints)
- [Fills and strokes](#fills-and-strokes)
- [Effects, blend, masks and transforms](#effects-blend-masks-and-transforms)
- [Components, props and overrides](#components-props-and-overrides)
- [Interaction states (always check this)](#interaction-states-always-check-this)
- [Navigation, prototypes and motion](#navigation-prototypes-and-motion)
- [Images and vectors](#images-and-vectors)
- [Agent-only hints — never render these](#agent-only-hints--never-render-these)
- [Catalog files: states, styles, smells](#catalog-files-states-styles-smells)
- [Not in the export at all](#not-in-the-export-at-all)

## Handoff: annotations, status, visibility

- **`annotations[]`** (`label`/`markdown`/`categoryId`/`category`/`props`) — the designer's written requirements
  on that node. Treat them as constraints (hint priority 2), not decoration. `category` is the Dev Mode
  category's label ("Accessibility", "Interaction"…); absent when `categoryId` no longer resolves.
- **`devStatus`** (`ready_for_dev`/`completed`) + **`devStatusNote`** — whether the node is final.
- **`hidden:true`** — the layer exists but is off by default: usually a conditional state (error
  message, tooltip, empty state). Implement it as conditional UI, don't render it and don't drop it.
  The flag sits on the layer that was switched off itself; its descendants are not flagged on its
  account (they may carry their own), so check every ancestor too (there is no node-level `visible` key).
- Doc-level **`manifest`** (`truncated`/`unreadable`/`assetsFailed`/`warnings`) — read before building.
  `assetsHidden` counts hidden graphics not exported (`assetSkipped:"hidden"`), `hiddenNodes` every node
  kept as hidden (itself or an ancestor).

## Tokens, styles and theme modes

- **`tokens`** — node property → variable name (`{itemSpacing:"space/md", paddingLeft:"space/lg",
  topLeftRadius:"radius/card", fills:"color/surface"}`; a bound property is a string, a list only when
  several paints are bound). Paint-level bindings live on the paint
  (`fills[].tokens.color`, `stops[].tokens`, `effects[].tokens`); text bindings on `textTokens` or
  `runs[].tokens`.
  **These names are the token's identity — the resolved value beside them is only what it happens to
  be in this export's mode.** Two nodes showing the same hex may be bound to two different variables
  that diverge in another theme, so map and name from this field, never from the colour you see. It
  is what the plan's `figmaName` records (build-screen step 2, *Names come from Figma*).
- **`styles`** — `{fill, stroke, effect, text, grid}` → the Figma style NAME (the pre-Variables token
  system). A text style name is the best key into the type scale.
- **`variableModes`** — this subtree is pinned to a theme mode (e.g. Dark) → emit under that theme.
- **`resolvedModes`** (root only) — the **effective** theme inherited from page/ancestors. Use it when
  a single-node export has no `variableModes` of its own, or you'll build Light for a Dark design.
  In both, two collections with one name are each written `Name (key)`, the key being the collection's own `key`.
- **`parent`** (root of a `--node` / selection pull only) — what holds the pulled layer in the file, which the pull
  does not carry: `{id, type, name}`. `type` `PAGE` or `SECTION` means it lies on the canvas, and its `x`/`y` are only
  where the designer parked it; any other holder is a layer it is placed in. `space` is the layer its `x`/`y` are
  measured in when the parent is a group or a boolean operation, `auto: true` means the holder's auto layout places it
  (`index` is then its place among that holder's layers, 0 the first),
  and `faded: true` means a layer above it is at 0% opacity, so nothing in it shows. Nothing to build from: `design-diff`
  reads it. Absent on a whole-page export's layers and on older exports.
- **Color profile**: `design-system.json` `colorProfile`. Hex values are always 8-bit sRGB-clamped; if
  the file is `display_p3`, use the stack's P3 color API where exactness matters.

## Text

- **`text`** — the characters. **Figma's line breaks are not authoritative** (different text engine):
  let text wrap; keep an explicit break only when it's clearly intentional against the `.png`.
- **`font.size`** px. With `runs[]` (mixed text) `font` holds the FIRST run's values — read `runs`;
  `"mixed"` appears only when Figma could not split the text into runs. **`font.family`**, **`font.weight`** = the style
  string verbatim (`"Semibold Italic"` → weight 600 + italic), **`font.weightValue`** numeric when
  available, **`font.fontStyle:"italic"`** when Figma reports the text italic (absent = regular).
  **`font.variationSettings`** `{axis: value}` — the variable-font axis values applied (`{wght: 600, slnt: -10}`)
  → the stack's font-variation settings; absent for a static font.
- **`font.lineHeight`** — `{unit:"auto"}` (the font's natural leading) | `{value, unit:"px"}` |
  `{value, unit:"percent"}` (**percent of font size**: 150 → 1.5×). Figma distributes the extra leading
  half above, half below each line.
- **`font.letterSpacing`** — `{value, unit:"px"|"percent"}`; percent is of font size (−2 → −0.02em).
  Absent = 0.
- **`font.color`** — the solid fill on top that shows, hex (8-digit when alpha < 1).
- **`font.case`** (`upper`/`lower`/`title`/`small_caps`…) → a text transform, not rewritten characters.
  **`font.decoration`** (`underline`/`strikethrough`) + `decorationStyle`, `decorationColor`, `decorationThickness` /
  `decorationOffset` (`{value, unit}`, like `letterSpacing`) and `decorationSkipInk:false` (the line crosses
  descenders instead of skipping them). **`font.openType[]`** —
  enabled features (`TNUM` tabular numbers, `SMCP`, `LIGA`…); **`font.openTypeOff[]`** — features the
  designer turned off. Together they are CSS `font-feature-settings`, lower-cased: `"tnum" 1, "liga" 0`.
- **`font.paragraphSpacing`**, `paragraphIndent`, `listSpacing` (px); **`font.align`** (map to
  start/end for RTL), **`font.valign`** (only when not top); **`font.leadingTrim:"cap_height"`** →
  trims space above caps / below baseline; **`font.textWrap`** (`balance`/`pretty`);
  `hangingList`/`hangingPunctuation`.
- **`runs[]`** — mixed-format text: render each run (`text`, `font`, `textStyle`, `fillStyle`, `tokens`,
  `href` external link / `linkNode` internal link, `list` ordered/unordered, `indent`).
  **`runs[].fills`** appears when the run is painted with more than one solid (a gradient, an image, a stack; same shape
  as a node's `fills`, bottom first): paint the run with it, not with `font.color` alone.
  An export up to 0.3.1 has no `runs[].fills`, and its node `fills` can be a paint the text no longer shows: runs that
  state another colour are right; runs with no colour, or with the bottom solid of the node's `fills`, leave a gradient
  or a stack to the node's `fills`.
  **`runs[].textWrap`** (`balance`/`pretty`) appears only when paragraphs use different wrap styles
  (the node then has no `font.textWrap`); apply it to that run's paragraph. Likewise
  **`runs[].paragraphSpacing`** / **`runs[].paragraphIndent`** (px) appear only when paragraphs differ
  (the node then has no `font.paragraphSpacing` / `font.paragraphIndent`).
- **`textStyleOverrides`** (on a run, or on the node for single-style text) — how this text departs
  from its text style: `semantic_italic`, `semantic_weight`, `hyperlink`, `text_decoration`. Use the
  style's token, then apply the override (e.g. italic) on top rather than inventing a new style.
- **`autoResize`** — `width_and_height` (hugs both axes) | `height` (fixed width, wraps and grows
  down) | `truncate`. **Absent = fixed-size box** — it will clip longer text; decide an overflow rule.
- **`truncate:true`** (ellipsis at end) and **`maxLines:N`** (clamp) — the design's overflow rule.
- **`missingFont`** — Figma is rendering a fallback; the recorded family may not match the `.png`.
  Confirm the real font or flag it.

## Layout: flex, grid, scroll, sticky

- **`layout`** flex: `display:"flex"`, `flexDirection` `row|column`, `gap`, `padding:[t,r,b,l]`
  (physical sides — map to start/end for RTL), `justifyContent` (`center`/`flex-end`/`space-between`/
  `space-evenly`/`space-around`; absent = start), `alignItems` (`center`/`flex-end`/`baseline`; absent
  = start), `flexWrap:"wrap"` + `rowGap` (horizontal) / `columnGap` (vertical) + `alignContent`,
  `reverseZ` (later children paint underneath). Negative `gap` = overlap. `gap` is always the spacing
  between items along `flexDirection` — the main-axis gap, so map it to the main-axis longhand (a `row`'s
  CSS `column-gap`, a `column`'s `row-gap`), not the `gap` shorthand, which also sets the cross-axis gap.
  On a wrapping frame `rowGap`/`columnGap` is the spacing between
  the wrapped tracks — between rows of a `row`, between columns of a `column` (CSS `row-gap`/
  `column-gap` follow the axes, so a `column`'s `gap` is its `row-gap`). An absent track gap means 0:
  set it to 0 explicitly wherever `gap` would otherwise reach the cross axis. `gap` is absent under
  `space-between`/`space-evenly`/`space-around` — Figma ignores the stored spacing under those modes, so
  there is nothing to emit. Likewise the track gap is absent when `alignContent` is `space-between`
  (wrapped tracks are spread by dividing the free space, not by the stored track spacing). When
  `alignContent` is absent on a wrap, the tracks are sized to their largest item and packed and aligned
  like `alignItems` (start when that is absent too), or stretched when every in-flow child is
  `alignSelf:"stretch"` (in-flow: skip children with `absolute:true` — the export can still write their
  `alignSelf`). `alignItems:"baseline"` on a
  wrap aligns the items WITHIN each track; no platform aligns the tracks themselves to a baseline, so the
  tracks pack at start.
- **`layout.inferred:true`** — flex guessed from a non-auto-layout frame. Trust it, but sanity-check
  against the `.png`.
- **`layout.mode:"absolute"`** (+`width`/`height`) — no auto layout inside THIS node; its children
  carry `x`/`y`. Infer a flow layout; do not transcribe coordinates. Only a node that can hold children
  has a `layout` (a TEXT, shape or vector leaf has none); the node's own out-of-flow flag is `absolute:true`.
- **`children[]`** is Figma's layer order, normally bottom → top (paint order; reversed under
  `layout.reverseZ`); flow order only inside an auto-layout parent.
- **`layout.display:"grid"`** → `columns`/`rows`/`columnGap`/`rowGap`/`columnSizes`/`rowSizes`
  (per-track `{type: flex|fixed|hug, value}`)/`autoFlow`/`autoTracks`; children
  `gridColumnSpan`/`gridRowSpan`/`gridColumnStart`/`gridRowStart` (0-based) and
  `gridJustifySelf`/`gridAlignSelf` (`start`/`center`/`end`) — only on an in-flow child of a grid frame. Don't
  flatten a real grid into rows.
- **`clip:true`** + **`scroll`** (`horizontal`/`vertical`/`both`; a node field, not under `layout`)
  → overflow handling.
- **`fixedChildren:N`** — the LAST N entries of `children[]` (the top of Figma's layer list) are pinned
  while the rest scrolls (sticky header/footer/FAB); fixed only — "sticky" is not exposed, so a child
  set to "Sticky" in Figma is not marked in the export. Reported whenever it is above 0, whatever the
  frame's overflow setting. Each pinned child carries `x`/`y` (and `box.x`/`box.y`) even in
  an auto-layout frame, where Figma lets only an `absolute:true` child be fixed; place it by its `y`
  (top bar → sticky top, bottom bar → sticky bottom).
- **`layoutGrids[]`** — column/row guides (`pattern`, `count`, `size`, `gutter`, `offset`,
  `alignment`, and `tokens` per Figma field — `sectionSize`, `count`, `offset`, `gutterSize`): informs
  margins and breakpoints; not a grid container.

## Sizing, boxes and constraints

- **`widthMode`/`heightMode`** — `fill` (stretch in the parent) | `hug` (content-sized); **absent =
  fixed**: the declared `box.w`/`box.h`, kept even inside a hug parent. The profile maps each axis.
- **`grow`** (flex-grow), **`alignSelf:"stretch"`** (cross-axis stretch), **`absolute:true`** (out of
  the parent's auto-layout flow — badges, overlays; positioned by `x`/`y`).
- **`sizeLimits`** `{minWidth,maxWidth,minHeight,maxHeight}` → min/max constraints. **`aspectRatio`** —
  locked ratio.
- **`pin`** `{h,v}` (`min`/`max`/`center`/`stretch`/`scale`) — how a non-auto-layout child resizes with
  its parent. **`strokesInLayout`** → stroke counts toward size (border-box).
- **`box`** `{w,h[,x,y]}` — resolved page-space size, and **the only place a node's size lives**:
  there are no top-level `width`/`height` fields, so read `box.w`/`box.h` (a root frame's `box` is the
  screen size). It is the ground-truth dimension for children with no `x`/`y`. Its `x`/`y` are
  **page-space** coordinates and are routinely large negatives (a real root: `box.x -5535`) — they
  locate the frame on the Figma canvas and mean nothing to your layout. `box.x`/`box.y` and a node's
  own top-level `x`/`y` are present only where the parent does not lay the node out (no auto layout,
  or `absolute:true`). That `x`/`y` is relative to the node's nearest frame / component / instance /
  section ancestor (a screen inside a SECTION is placed against the section) — Figma skips GROUP and
  boolean-operation parents, so a child of a group is placed against the group's container, not the
  group — and is the one to build from; when in doubt derive the
  placement from `box` (page) minus the container's `box`. The two disagreeing is normal, not a bug.
  **`renderBox`** (only when it differs from `box`) — Figma's render bounds: larger than `box` for
  shadow/stroke/blur overflow (inside a `clip:true` parent that overflow is clipped in the design
  too); on a TEXT usually smaller than `box` (observed) — never an outset to add to `box`.

## Fills and strokes

- **`fills[]`** — bottom → top paint stack.
  - `{type:"solid", color, blend, tokens}` — paint opacity is folded into the hex alpha.
  - `{type:"gradient", kind, stops[{pos, color, tokens}], transform, opacity, blend}` — `kind`
    `GRADIENT_LINEAR|RADIAL|ANGULAR|DIAMOND`. `transform` `[[a,c,e],[b,d,f]]` maps the gradient's unit
    square onto the node: **derive the angle/center from it** — never assume top-to-bottom. Diamond has
    no native equivalent (use the asset or `fallback`, or approximate).
  - `{type:"image", scaleMode, hash, scale, rotation, transform, filters, intrinsicSize, opacity}` —
    `fill` = cover, `fit` = contain, `crop` = the `transform` crop rect, `tile` = repeat at `scale`;
    `filters` (`exposure`/`contrast`/`saturation`/`temperature`/`tint`/`highlights`/`shadows`, −1..1).
  - `video`, `pattern` (`sourceNodeId`, `tileType`, `spacing`), `shader` (use the asset or the node's `fallback` PNG).
    A shader paint/effect carries `shaderId` + **`properties`** `{defId: value}` — its inputs keyed by
    Figma's opaque property id (colours `{color:"#hex"}`, points `{x,y}`, lines `{x,y,x2,y2}`, circles
    `{x,y,radius,angle}`, gradients `{stops}`; bound
    inputs named in `tokens` instead). **`propertyDefs`** `{defId: {name, type, default?, description?,
    tokens?}}` names those inputs — read `propertyDefs[defId].name` to name a shader input (the
    identifier the shader's source declares, e.g. `rotationSpeed`; Figma's properties panel can show a
    different label, which the Plugin API does not expose), `type` (lowercased: `number`, `color`, `point`, `gradient`, …) for its kind; it can list inputs
    `properties` omits (a bound one, or one never assigned), and is absent when Figma supplied no
    definitions. A bound `default` (or a bound colour inside a point/gradient default) is left out of
    `default` and named under that definition's own `tokens` (`propertyDefs[defId].tokens`, keys
    `default`, `default.color`, `default.stops.N.color`). Context for the asset, not something to
    re-implement.
- **Node `opacity`** (whole subtree, < 1 only) is different from paint alpha/`opacity` — don't merge them.
- **`strokes`** — `colors[]` (solid hex), `paints[]` (non-solid stroke paints, same shape as fills), `order[]` (with both: the stack bottom first, `color`/`paint`),
  `weight` or per-side `weights{top,right,bottom,left}` (a one-sided stroke = divider/underline),
  **`align`** `inside` | `outside` | `center` (inside ≈ a border within the box; outside/center extend
  past it and don't take layout space unless the stack draws them that way), `dash[]`, `cap`, `join`,
  `miter`, `variableWidth` `{profile, points}` (tapered: a named `profile`, `points[{pos, width}]` only for `custom` —
  SVG only), **`complex`** — a brush (`{type:"brush", brushType, brushName}`; a `scatter` brush adds `gap`, `wiggle`,
  `sizeJitter`, `angularJitter`, `rotation`, a `stretch` brush `direction`) or `dynamic`
  (`frequency`/`wiggle`/`smoothen`) hand-drawn stroke: no code equivalent, use the exported asset.

## Effects, blend, masks and transforms

- **`effects[]`**:
  - `drop_shadow` / `inner_shadow` — `color` (hex8), `offset{x,y}`, `radius` (= CSS blur radius),
    `spread`, `blendMode`, `behindNode`, `tokens`. Several shadows stack bottom to top: the last one is on top.
    CSS `box-shadow` / `text-shadow` put the first on top, so list them there in reverse.
  - `layer_blur` (blurs the node) vs `background_blur` (blurs what's behind it — needs a translucent
    fill to be visible) — `radius`, `blurType:"progressive"` with `startOffset`/`endOffset`/
    `startRadius` (a ramped blur; no platform has one — mask a blur with a gradient, or use the node's `fallback` PNG).
  - `noise` / `glass` / `texture` / `shader` — no code equivalent. Approximate a subtle `noise` as a
    grain overlay; otherwise **use the exported asset** (or the node's `fallback` PNG) when the effect is load-bearing. Don't invent a
    shader. Their fields are context for that choice: `noise` — `noiseType`, `color` / `secondaryColor`,
    `density`, `noiseSize` (or `noiseSizeVector {x,y}`), `opacity`, `blendMode`; `glass` — `lightIntensity`,
    `lightAngle`, `refraction`, `depth`, `dispersion`, `radius`; `texture` — `noiseSize` / `noiseSizeVector`,
    `radius`, `clipToShape`.
- **`blendMode`** (node) / paint `blend` → the stack's blend mode (lowercased CSS names).
- **`mask:true`** + **`maskType`** (`vector` clip | `luminance`; alpha default).
- **`ownSize`** `{w, h}` — the own size of a layer that is turned or skewed, itself or by a layer above it: build it at this size,
  then turn it (or let the turned parent do so).
  `box` is the upright box around the result. Absent on an upright layer and on an `asset` leaf (the file is drawn turned).
- **`rotation`** — **DEGREES**, −180..180, Figma positive = **counter-clockwise** (clockwise-positive
  stacks negate it).
- **`flipped`** — mirrored (check the axis against the `.png`). **`skew`** — degrees.
- **3D transforms** (Figma **beta** fields; each written only when it differs from Figma's default):
  - **`transformOrigin`** `{x:{unit, value}, y:{unit, value}}` → CSS `transform-origin`. `unit:"percent"` is
    relative to the node's width (x) / height (y), `"pixels"` an offset from its top-left corner, e.g.
    `{x:{unit:"pixels", value:0}, y:{unit:"percent", value:50}}` = `transform-origin: 0px 50%` (a hinge on the left
    edge). **Absent = 50% 50% (the centre)** — never assume top-left. It is per element.
  - **`transform3d`** — `{type:"fixed_order", translateZ, rotateX, rotateY, rotateZ}` (px and degrees, all four
    always present) → CSS `transform: translateZ(<translateZ>px) rotateX(<rotateX>deg) rotateY(<rotateY>deg)
    rotateZ(<rotateZ>deg)`, in that order (Figma's fixed order). `backfaceVisible:false` → `backface-visibility:
    hidden` (absent = visible). `visible:false` = the designer turned the 3D transform off, keeping its settings:
    don't apply it. `{type:"freeform"}` is an imported transform whose values the API doesn't expose — match the
    `.png`.
  - **`scene3d`** on a frame/component/instance — `{perspective, preserve3d, visible?}` → CSS `perspective:
    <perspective>px` on that container (a negative value = no perspective; `0` and values below `1` render as
    `1px`; `visible:false` = perspective switched off) and `transform-style: preserve-3d` when `preserve3d` is true (`flat` when false). With `preserve3d:true`
    Figma draws that container without its own opacity, blend mode, effects or clipping.
  - On an `asset` leaf, `transform3d` and `transformOrigin` sit under `sourceTransform` instead: the file
    already draws the pose (see `sourceTransform` under *Images and vectors*).
  - These are separate from the 2D `rotation` above. Animated 3D values (`TRANSFORM_3D_*`,
    `SCENE_3D_PERSPECTIVE` tracks) live under `motion` — see `motion.md`. Figma's typings: 3D transform tracks
    require a `FIXED_ORDER` transform (`transform3d.type: "fixed_order"`).
- **`radius`** — number, or per-corner `{tl,tr,br,bl}`. **`radiusFull:true`** — the corner is Figma's
  "fully rounded" setting: `radius` holds what renders at this size (half the shorter side); emit the stack's
  full-round idiom (CSS `9999px`, a capsule / circle shape) so a pill stays a pill when its height changes. **`cornerSmoothing`** 0..1 — squircle (iOS continuous corners ≈ 0.6).
- **`arc`** `{start,end,innerRadius}` (radians; donut/pie), **`shape`** `{points, innerRadius}`
  (star/polygon), **`booleanOp`** (`union`/`subtract`/`intersect`/`exclude`).
- **`textPath`** `{paths, start:{segment, position}}` (a `TEXT_PATH`, text on a curve) — `paths` are SVG `d`
  strings in the node's own local space (before its rotation; not page space like `box`): set the text along
  them (SVG `<textPath>`, a path-following text view), not as a straight line. `start.segment` indexes Figma's
  vector-network segments, which are not exported, and `position` is 0..1 along that segment — so `start` cannot
  be turned into an exact SVG `startOffset` from `paths` alone; check it against the `.png` (or use the node's
  `fallback` PNG where the exact placement matters).
- **`modifiers`** `[{type:"repeat", repeat, count, unit, offset, axis?}]` (a `TRANSFORM_GROUP`) — Figma repeats the
  group's `children`. As measured in Figma: `count` is the TOTAL number of rendered copies, the source included
  (`count:4` = the source + 3). `linear`: `offset` is the start-to-start step along `axis` (not the gap) —
  `unit:"pixels"` is absolute px (`offset:12` = a 12 px step), `"relative"` multiplies the source's size along
  `axis` (`offset:1.625` on a 20 px source = a 32.5 px step; kept unrounded). In Figma tests with one rectangular
  source and eight `radial` copies, the copy-centre radius was `offset / 2` with `unit:"pixels"` (`offset:80`
  gave a radius of about 40 px) and `offset × source height / 2` with `unit:"relative"` (`offset:7` on a 20×25 px
  source gave a radius of about 87.5 px and a diameter of about 175 px). The radial Units menu offered only Px.
  To test `"relative"`, a relative linear repeat was duplicated and the duplicate was switched to radial. For other
  sources or counts, check the radius against the `.png`. The repeats are NOT in `children` — generate them with a
  loop.

## Components, props and overrides

- **`component`** (name) + **`mainComponent`** `{id, key, remote, setId, setKey, setName, variant}` —
  join to `design/codeconnect.local.json` and the catalogs by `key`/`setKey`, never by name.
- Two properties with one display name: the second is written under its whole Figma key (`Label#12:3`), in `props`, in
  `propRefs` and in the catalog's `props` alike.
  Map both under those exact keys: with only one of them in the component map, the pair is reported as `ambiguous-prop`
  and left out.
- **`props`** `{name: value}` — the instance's variant values, booleans, text and swaps → the code
  component's props. **`propTokens`** — a prop value driven by a variable.
- **`propRefs`** (which prop drives this sublayer's `visible`/`characters`/`mainComponent`),
  **`overrides`** `[{id, fields[]}]` (field NAMES overridden on this instance — read the values from
  the node itself), **`exposedInstances`**. Before writing markup for an instance's sublayer, map it back
  onto the existing component's props/variants rather than hand-building the divergence.
- **`scaleFactor`** (INSTANCE, only when not 1) — the instance was scaled with Figma's scale tool (K): it is
  its component drawn ×`scaleFactor`, and EVERY value in its subtree (box, radius, stroke weight, padding,
  gap, effects, font size, letter spacing) is already multiplied. Either render the component at its base
  size and scale it by `scaleFactor`, or build the values as they are, never both (that scales twice). A
  plain resize keeps 1, so it is absent.
- **`detachedFrom`** (`{key}` or `{componentId}`) — used to be an instance. Reuse that component unless
  the detach was clearly intentional.
- **`tableCells`** — a table's cell grid (`row`, `col`, text fields, `fills`).

## Interaction states (always check this)

Before shipping any interactive element (button, input, link, row, card), check that component's
variant `options` in `design/export/design-system/components.local.json` (or `components.library.json`, where a
`derivedFrom:"instances"` entry lists only a sample, under `observed`). States are usually **variant option values, not separate nodes** — and
often under a property literally named "Property 1" (`["Default","hover","Pressed"]`). Boolean props
like `Disabled`/`Loading` also carry states.

**Focus is the most commonly missed** and an accessibility regression: always implement a visible
focus indicator, even when the design only shows hover. On touch platforms implement pressed feedback.
Undesigned states use the audit's default (derived from tokens) and are reported.

## Navigation, prototypes and motion

- **`reactions[]`** — `{trigger, timeout, delay, keyCodes, device, actions[]}`. `trigger`: `on_click`,
  `on_hover`, `on_press`, `on_drag`, `after_timeout` (+`timeout`), `mouse_enter`/`mouse_leave`/
  `mouse_up`/`mouse_down` (+`delay`), `on_key_down` (+`keyCodes`), `on_media_hit`/`on_media_end`.
- **`actions[]`** — `navigation`: `navigate` (route change) / `overlay` (modal/sheet/popover, with
  `overlayOffset`) / `swap` (replace overlay) / `scroll_to` / `change_to` (variant swap), with
  `destinationId`/`destination`. Or `type`: `back` / `close` / `url` (+`url`, `openInNewTab`) / `set_variable`
  (`variable`, `value`) / `set_variable_mode` (`collection`, `mode` — a theme toggle) / `conditional`
  (`conditionalBlocks[{condition, actions}]`) / `update_media_runtime` (`mediaAction`, with `amountToSkip` for a
  skip or `newTimestamp` for a seek). `preserveScroll`/`resetScroll`, `resetVideo` (reset the video position) and
  `resetInteractive` (reset interactive components) flags when set.
- **`transition`** — `type` (`dissolve`, `smart_animate`, `scroll_animate`, `move_in`/`move_out`/`push`/
  `slide_in`/`slide_out` + `direction`), **`duration` in SECONDS**, `easing` (`ease_in`, `ease_out`,
  `ease_in_and_out`, `linear`, `ease_in_back`/`ease_out_back`/`ease_in_and_out_back`, `gentle`, `quick`,
  `bouncy`, `slow`, `custom_cubic_bezier`, `custom_spring`), `cubicBezier{x1,y1,x2,y2}`, `spring`
  (Figma's config verbatim: `mass`, `stiffness`, `damping`, `initialVelocity`), `matchLayers` (directional types only;
  `true` adds smart-animate layer matching to the directional move). Smart-animate = shared-element /
  matched-geometry transition. A `conditional` action's transitions sit in its `conditionalBlocks[].actions`. Honor reduced motion. Before building any of it,
  read `motion.md` (the prototype animation summary and the motion rules).
- **`overlay`** on a frame — `{position, closeOnClickOutside, background}` (scrim color).
- **`flows[]`** (top level) — `{page, pageId, nodeId, name}` prototype entry points → candidate routes.
- Ignore triggers with no code meaning (`mediaHitTime` scrub points) rather than guessing.
- **`motion`** (opt-in `--motion`) — keyframe timelines/animations; map to the stack's keyframe API.
  `timelines[] {id, duration}`; `manualTracks` (manually keyframed fields, each `{base, keyframes[{t, value,
  easing}]}`) and `animations` (timeline-animated fields, each `{base, duration, tracks[{op?, keyframes}]}`, `op`
  `offset`/`scale`) are keyed by Figma's field name (`TRANSLATION_X`, `OPACITY`, …), plus `fills` / `strokes` /
  `effects` keyed by paint or effect index. Measured live: with `op` absent, keyframe values are the property's
  absolute value; `op: "offset"` keyframes are deltas added to `base` (the node's static value), where `0` is the
  rest pose (the measured entrance presets ended there; keep whatever last value the export has); `op: "scale"`
  keyframes multiply `base`. A `manualTracks` keyframe is absolute too, but its `base` can differ from the static
  value (it read `0` under a static `rotation: 30`), so read the static pose from the node's own field or
  `animations[FIELD].base`. See `motion.md`. A
  `styles[]` row is an applied animation style: `{id, name, styleId, description, duration, timelineOffset, props}`,
  `duration` and `timelineOffset` in SECONDS (`timelineOffset` absent = 0; `description` only when the style has
  one). One with `custom: true` is a custom animation style:
  the row itself has no `duration` or `props`; its `entries[]` are the animations the style plays, in order, each a
  row of that same shape, plus the style's `description` when it has one. `entries: []` is a style that plays no
  animations; with `entries` absent its animations could not be read, so treat them as unknown. A row with a
  `kind` (e.g. `"spring"`) is an animation style kind this exporter doesn't know: only `id`, `name`, `styleId`
  and `timelineOffset` are exported, so treat it as unknown and never read it as a Figma style.

## Images and vectors

- **`asset`** — path of the exported SVG/PNG for this node; the node is a leaf. Import it; never redraw (a
  3D-posed SVG on a renderer without `foreignObject` support: see `sourceTransform` below).
- **`intrinsicSize`** `{w,h}` on image fills → natural aspect ratio for placeholders so layout doesn't
  jump.
- **`geometry`** `{fills[], fillRules[], strokes[], w, h}` (SVG path `d` strings; `fillRules[i]` is the `fill-rule` of
  `fills[i]`: `evenodd` keeps a hole open, `none` is not filled; absent = all `nonzero`) — the SVG export **failed and there
  is NO asset file**. Render the paths in a `0 0 w h` space. This is the one case where you write paths.
  A vector at 0% opacity (its own `opacity: 0`, or that of a layer above it) has `geometry` too: Figma gives no SVG for a
  layer that does not show. Nothing failed there (`manifest.assetsGeometryFaded` counts these), the reference picture
  does not show it, and the paths are what to draw it from in the state where it fades in.
- **`assetSkipped`** — the graphic exists in Figma but wasn't exported. `true`: a `--no-assets` run, or a catalog
  variant tree (`variantsFile`/`nodeFile`), which never has asset files.
  A graphic that draws nothing (no width or height, no visible paint) has no mark in a screen's tree, and neither has a
  shown icon frame at 0% opacity, its own or a parent's.
  `"hidden"`: the graphic is hidden itself or under a hidden ancestor (check the ancestors' `hidden` —
  most such graphics carry no flag of their own), so the plugin did not render it (a conditional state's
  icon). When the bridge found a visible twin (same component and parent variants, same variable
  modes, size, no paint overrides) it points the node at that file: `asset` = the twin's file and
  **`assetFrom`** = the twin's node id; the node keeps `hidden:true` (when it had it) and `assetSkipped`
  is gone. No `asset` and no `assetFrom` means no file — don't draw one. A pulled ROOT that is hidden itself or under a hidden
  ancestor gets a pull warning: every graphic in it is `"hidden"` and its reference PNG may be blank.
- **`sourceTransform`** — on an `asset` leaf: the file already has that rotation/flip drawn into it. Never
  rotate or flip the file again. The same holds for the 3D pose, `sourceTransform.transform3d` + its pivot
  `sourceTransform.transformOrigin` (measured live): the SVG is sized to the posed bounds and wraps the FLAT
  artwork in a `<foreignObject>` carrying the CSS 3D transform. On the web, use the file as is and never apply
  `sourceTransform` again. A renderer without `foreignObject` support (many native SVG importers) skips that
  whole subtree and **draws nothing**: the flat artwork is a nested `<svg>` inside the `<foreignObject>`, in its
  own coordinate space (its own `width`/`height`, the unposed size), not in the outer viewport (the posed
  bounds). There, either (a) copy that inner `<svg>` out of the file unchanged (the exported artwork, not a
  redraw), import it at its own size, and apply `sourceTransform.transform3d` / `transformOrigin` yourself to
  it; or (b) use a PNG export of the node, which has the pose drawn in (apply nothing). A bare
  `rotation`/`flipped` still applies on a `geometry` leaf (and on non-asset nodes), and so do bare `transform3d` /
  `transformOrigin`.
- **`layout` is absent on asset, `geometry` and `assetSkipped` leaves** — the inset is already in the file
  (or the paths), so there is no padding/gap to rebuild. Size the icon box from `box.w`/`box.h`.
- **`exportSettings[]`** `{format, suffix, constraint}` — the designer's own export presets (formats,
  @2x/@3x).
- **`fallback`** (a `--fallbacks` pull only) — path of a 2x PNG render of this node (`assets/<id>_fallback.png`;
  identical renders share one file), present when part of its look has no code equivalent: a `noise` / `glass` /
  `texture` / `shader` effect, a `shader` paint, a progressive blur, a diamond gradient, a `linear_burn` /
  `linear_dodge` blend, or text on a path. An `asset` leaf that is a flattened container (an icon frame) gets one
  when any visible layer inside it is such a layer, since its file may not draw it. Unlike `asset`, the node is NOT
  a leaf: its children and fields are all there, so build it from them as usual. Where the effect is load-bearing,
  use the PNG as the node's picture instead of inventing an approximation. The PNG covers the node's render bounds:
  place and size it by **`renderBox`** when the node has one (a glass edge, a blur or text on a path reaching past
  the box), else by `box`. A layer that blends with what is BEHIND it (`linear_burn` / `linear_dodge`) is rendered
  alone, so its PNG shows its own colours, not the blended result. Listed under `fallbacks` in
  `<Screen>.assets.json`, never counted as shipped.

## Agent-only hints — never render these

`layoutGrids`, `measurements`, `devStatus`/`devStatusNote`, `devResources`, `annotations`, `css`,
`pluginData`, `sharedData` are information for **you**, not UI:

- **`layoutGrids`** → column structure and margins you choose.
- **`measurements`** (Dev Mode redlines `start`/`end`/`offset`/`text`) → cross-check spacing.
- **`css`** — Figma's computed CSS for the node. A strong hint and a verification oracle; reconcile
  against tokens rather than pasting verbatim.
- **`devResources`** (root, `{name, url, nodeId, inheritedNodeId}`; `inheritedNodeId` on an instance whose link is
  inherited from its main component or component set) — linked Jira/Storybook/GitHub URLs; handoff context.
- **`sharedData.tokens`** — Tokens Studio applied tokens (property → token name) on files that don't
  use native variables.

## Catalog files: states, styles, smells

| Concern | File → field |
|---|---|
| Variant states | `design-system/components.local.json` `components[].props[*] {key, type:"VARIANT", options[], default}` — states are option VALUES (property often "Property 1") |
| Component visuals | `components.local.json` entry `visuals {fills, strokes, effects, radius, radiusFull, opacity, blendMode}` — the same values a page pull writes on that node |
| Per-variant trees | entry `variantsFile` / `nodeFile` (opt-in `--variant-visuals`) |
| Slot rules | `components.local.json` `props[*]` with `type:"SLOT"` → `slotSettings {minChildren, maxChildren, allowPreferredValuesOnly, stretchChildOnInsert, displayEmptyByDefault}` (each only as set; no min/max = unlimited) |
| Library components | `components.library.json` — `derivedFrom:"definitions"`: the full `props`; `derivedFrom:"instances"`: props SAMPLED from instances in this file (`observed[]`, no `options`) |
| Token catalog | `design-system/tokens.json` — `collections[] {name, modes, default, theming}`, `variables[] {name, type, collection, collectionKey, tier, values{mode: hex \| number \| string \| boolean \| {aliasOf} \| {composed:{color, opacity 0–100}}}, scopes, codeSyntax{WEB,ANDROID,iOS}, key}` — `collectionKey` is the collection's own key (collection NAMES repeat: two collections can both be "Spacing"); absent on an older export |
| Extended collections (brands) | `tokens.json` `collections[]` with `extended:true` also carry `parent`, `parentKey`, `root`, `rootKey`, `parentModes{mode: parentMode}` and `remote` (`true`: from a library, `false`: defined in this file; absent on an older export); each inherited variable carries `extensions[] {collection, collectionKey, values{mode: value}, overrides[]}` — `values` is every mode as that collection sees it, `overrides` names the modes it changes (the rest inherit). Generated tokens scope overrides under `[data-theme-<collection>="<mode>"]`. Two brands with one name are told apart by key: `[data-theme-<collection>-<first 8 of its key>="<mode>"]` in CSS, `<name> (<key>)` in `extensionOverrides` and as the resolver's modifier (its files are `tokens/<name>-<first 8>.<mode>.json`), `<Name><First 8>Tokens` in native files |
| Text/paint/effect/grid/animation styles | `design-system/styles.{text,paint,effect,grid,animation}.json` — one file per style kind, each `styles[]`; a `remote:true` row is a library style a pulled layer used, with its values (never imported into the file) |
| Smells | `design-system/hygiene.json` `hygiene[]` — ALL_SCOPES, raw semantic values, broken aliases, variant explosion (>30), unnamed/duplicate components. It does NOT check per-node unbound values — `audit.js` does. |
| Color profile | `design-system.json` `colorProfile` (`srgb`/`display_p3`/`legacy`) — hex is always 8-bit sRGB-clamped |

## Not in the export at all

Designer intent that no field carries — it must come from annotations, other frames, or a question to
the designer: loading/empty/error/offline screens (unless drawn as layers), accessibility
labels/roles/focus order, font-scaling and localization behavior, breakpoints and other device sizes,
keyboard behavior, gestures and haptics, validation rules, data formats, analytics, platform-control
preferences, and exact P3 color values.

# Profile: <name>

For a stack the plugin does not bundle: copy this file to `design/profile.md` in your project, fill it in, and set
`profile` in `design/target.json` to its name (start a web stack's name with `web-` so the Stop hook checks its
`data-dt-node` tags). To adjust a bundled profile, write only your additions and changes in `design/profile.md`
instead — build-screen reads it after the bundled profile, and it wins where the two differ.

Describe how to translate the neutral export IR into this stack. Keep it short and concrete.

**Layout (IR → ?)** — map each field:
- `display:flex` / `flexDirection` (row|column) → your container + direction construct.
- `gap:N`, `flexWrap` → your spacing/wrap mechanism (`gap` is the main-axis spacing between items; a wrap's
  track gap is `rowGap` on a row, `columnGap` on a column, and absent means 0 — don't let a both-axes `gap`
  fill it). A wrap's tracks → your cross-axis line alignment: `alignContent`, else from `alignItems`;
  check its default (CSS's `normal` stretches the lines). `alignItems:"baseline"` aligns the items within
  a track; no platform aligns the tracks to a baseline, so they pack at start.
- `padding:[top,right,bottom,left]` → your padding syntax.
- `justifyContent`, `alignItems` → your main/cross-axis alignment.
- **Sizing, per axis** (REQUIRED) — `widthMode`/`heightMode` are `fill` | `hug`, and **absent = fixed**: the
  declared `box.w`/`box.h`, kept even inside a hug parent. Say how each maps on the main and the cross axis, how
  `grow` and `alignSelf` (`min`/`center`/`max`/`stretch`) map, and what your container does with an absent
  `alignItems` (Figma's is start; CSS and Yoga stretch, SwiftUI and Flutter centre) — set it from the IR. The root
  frame of a page is the screen, not its `box`; an `absolute:true` child is placed by `x`/`y` and sized by `box`.
- `layout.mode:"absolute"` → infer a flow layout; do NOT hardcode coordinates.
- `layout.display:"grid"` + `columns`/`rows`/`columnSizes`/`rowSizes`/`columnGap`/`rowGap`/`autoFlow`/
  `autoTracks`, and per-child `gridColumnSpan`/`gridRowSpan`/`gridColumnStart`/`gridRowStart`/
  `gridJustifySelf`/`gridAlignSelf` → your stack's native grid construct (see the other profiles for
  worked examples per stack).
- `clip`/`scroll` (a node field, not under `layout`) → overflow/scroll container; `fixedChildren:N` (if
  present) → the LAST N entries of `children[]` are the sticky/fixed ones inside the scroll container;
  place each by its `y` (top bar → sticky top, bottom bar → sticky bottom).

**Behavior & theming** — `reactions`/`flows` (prototype interactions) → navigation/state, not markup;
`resolvedModes`/`variableModes` → light/dark theming. `layoutGrids`/`measurements`/`devStatus`/
`devResources` are hints for you, never rendered output. `exposedInstances`/`propRefs`/`overrides`/
`detachedFrom` → reuse the mapped component via `design/codeconnect.local.json` instead of regenerating markup.
Effects (`noise`/`glass`/`texture`/`shader`/backdrop blur) → nearest native filter, or the exported
`asset` when there's no equivalent. `truncate`/`maxLines`/`autoResize` → ellipsis/line-clamp (Figma line
breaks are not authoritative — different text engine than browsers). `intrinsicSize` → aspect ratio for
images. `blendMode`/`rotation`/`flipped` → the stack's blend-mode/transform equivalents.

**Units** — the unit and whether values carry a suffix.

**Tokens** — what form the right-hand value in `tokens.json` takes for this stack (CSS var, class,
Swift/Kotlin constant, theme reference) and how to emit it.

**Components** — how to import and instantiate from `design/codeconnect.local.json`, and how Figma `props` map.

**Text** — element/widget + how `font.size/weight/lineHeight` map to the type scale, and how `runs[]` (mixed text)
becomes one styled span per run (`font` is only the first run).

**Assets** — how to consume `design/export/assets/*` (SVG/PNG), including any conversion the user must do.
Also say what a path-heavy vector costs on this stack (`references/export-layout.md`, heavy vector
assets): Figma exports a noise texture as thousands of separate paths, and every vector pipeline pays
for that differently — say whether yours degrades in fidelity, in frame time, or at build time, so
the builder knows what to watch for and asks for a raster re-export instead of coping in code.

**Accessibility naming + touch targets** (REQUIRED — 5–10 lines) — how to give assistive tech a name and a
role on this platform: which construct labels a control, what to do for an **icon-only** control, how to
mark something **decorative** (hidden, not an empty label), how to merge a card/row into one spoken node,
how headings/roles/state are expressed, and the platform's **minimum touch target** (web 24×24 CSS px per
WCAG 2.5.8 AA / 44 recommended; iOS 44pt; Android 48dp; Flutter 48). The base skill demands semantics — this
section is where a profile says *how*, so it is not optional.

**Native controls list** (REQUIRED) — a one-line-per-control mapping from the common Figma widgets to this
stack's built-ins (switch/toggle, checkbox, radio, slider, segmented control, menu/picker, spinner,
progress, text field, tabs, dialog/sheet). Rebuilding a platform control out of boxes is a defect.

**Idiomatic patterns by structure** (REQUIRED) — how to recognize a screen shell / top bar / bottom nav /
list row / card **from the node's STRUCTURE**, not its name, and which native container each becomes.
State the "don't double-inset" rule for this stack (what the platform already pads) and which list
construct replaces a hand-rolled loop. A node name is a hint, never the decision.

**Text metrics** (optional) — `font.lineHeight` (`{unit:"auto"}` | `{value, unit:"px"|"percent"}`, percent
of font size), `font.letterSpacing` (px|percent, absent when 0), `leadingTrim`, font scaling / zoom rules.

**Effects** (optional) — `drop_shadow`/`inner_shadow` `{color, offset, radius, spread}`, `layer_blur`/
`background_blur` `{radius, blurType}`; note how Figma radius maps to the stack's blur/shadow radius.
`rotation` is DEGREES, Figma positive = counter-clockwise (clockwise-positive stacks: negate).

**Strokes** — `strokes.{weight|weights{top,right,bottom,left}, align inside|outside|center, dash}` and
`strokesInLayout` (the stroke takes layout space and counts toward a hug size, like a CSS border with border-box;
absent, it takes none). Say how each `align` is drawn with and without it; the colour is `tokens.strokes`.

**Safe area & insets** (optional) — system bars, notches, keyboard; never render a fake status bar frame.

**Accessibility & RTL** (optional) — min touch target, contrast, focus; `padding` is PHYSICAL → start/end.

**Motion** (optional) — `transition.duration` (SECONDS), `easing.cubicBezier{x1,y1,x2,y2}`, `spring`. The stack-neutral rules are
`references/motion.md`: keep only the syntax here.

**Fit the existing app** (REQUIRED — 8–15 lines) — what to DETECT in the project before emitting, and
what to do for each answer: user-facing strings (the l10n mechanism and key style — including
accessibility labels; literals only when the app has none), navigation (which router; the screen
exposes callbacks and never owns the stack/shell it is pushed into), state & DI (match the
neighbours), theme (one source of truth — the project's existing theme beats a generated token file),
dependencies (use what is installed; ask before adding), and version checks for any API you mark with
one. A profile without this produces screens that match the design and fail code review.

**Output** — file type, one-screen-per-what, where under `outputDir`, any preview/boilerplate. (`outputDir` is the
directory the plan's `architecture` records for the screen — `references/architecture.md` decides it; it is not a
`target.json` field.)

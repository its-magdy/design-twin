# Automated checks — what `audit.js` computes, how to read it, how to do it by hand

`bun --no-install --no-env-file "<scripts>/audit.js" <screen.json>... --platform <p> [--design-system design/export/design-system | design/export/libraries/<dir>] [--catalog components.local.json] [--grid 4] [--out design/audit/<screen>] [--json] [--gate]`

Output: `summary {blockers, warnings, info}`, `tokenBinding {color, typography, spacing, radius, effects}`
(`bound/total/pct`), `components[]` (state coverage, each row naming its `catalog` and `matchedBy`),
`screenStates {loading, empty, error, validation?}` (`designed` / `not-found` / `not-applicable` — `empty`
is not-applicable when every audited root is a dialog; `validation` appears only when an input was audited),
`annotations[]`, `questions[]`, `findings[] {severity, code, message, nodeId, nodeName, screen, path}`.
It exits 0 on findings — they're advice — unless `--gate` is passed (exit 1 on any blocker; `build-screen` uses this).
Blockers are only `export-truncated`, `export-unreadable`, `assets-failed`, `missing-font` and a `token-name-collision` on a token a visible
layer binds; cross-file warnings carry a `confirm` question (also in `questions[]`). A severity decision goes in
`<out>.overrides.json` (read automatically, or `--overrides <file>`) and is applied to both files — see SKILL.md step 6.

## Contents
- [Finding codes](#finding-codes)
- [Known false positives](#known-false-positives)
- [Doing it by hand](#doing-it-by-hand)

## Finding codes

| Code | Severity | Rule | Verify by |
|---|---|---|---|
| `export-truncated` | blocker | `manifest.truncated > 0` | re-export a narrower scope |
| `export-unreadable` | blocker | a visible node marked `unreadable` (Figma threw on it), or a table with such a cell; one finding per layer | open the node in Figma; fix it, pull again |
| `props-unreadable` | warning | instances marked `propsUnreadable`: their component set has errors in Figma | the set in Figma (two variants with the same values); read the props off the screenshot meanwhile |
| `assets-failed` | blocker | `manifest.assetsFailed > 0` | find `geometry` nodes |
| `missing-font` | blocker | `missingFont` on a text node | check the font is in the codebase |
| `not-ready-for-dev` | warning | root `devStatus` not ready/completed | ask if final |
| `fake-status-bar` / `fake-home-indicator` | warning | mobile only; within 2 levels of root, name/component matches status bar / 9:41 / battery (h ≤ 64) or home indicator (h ≤ 40) | screenshot |
| `small-touch-target` | warning | tappable node (`reactions` with click/press/tap/drag, control-like component instance, or control-like frame name) with `box` below web 24 / iOS 44 / Android 48 / RN 44 / Flutter 48; children of an already-checked tappable are skipped | a larger parent may be the real hit area |
| `fixed-size-text` | warning | TEXT with no `autoResize`, `truncate`, or `maxLines` | single-word labels in hugging parents are lower risk |
| `low-contrast` | warning (info if background assumed white) | WCAG ratio of text color composited over ancestor fills (+ earlier non-TEXT, non-icon siblings under it in non-auto-layout parents or under an `absolute` child; a sibling whose page box does not overlap is skipped), each at its layer `opacity`, below 4.5 (3 for ≥24px, or ≥18.66px bold: weight 700 or more, so not Semi Bold). Text in a disabled variant is exempt. Of a text in several colours, each part is measured and the message names the ones that fail. A text in one colour is judged at its strictest part: with a 32px and a 14px part it needs 4.5, and the message names the small part. The message quotes the layer's text beside its name, and the layer opacity when it is part of the number | overlapping siblings in auto layout aren't composited |
| `contrast-manual` | info | an image/gradient/video is in the background stack, or the text itself is painted with a gradient or an image that shows: all of it, or a part of a text in several colours (the message quotes the part) | eyedropper the screenshot |
| `missing-component-states` | warning (info when the catalog row is sampled from instances — `components.library.json`) | control kind from component name → required states vs variant option values + boolean prop names. Lookup (the row's `catalog`/`matchedBy` say which hit): by KEY in `--catalog`, the `--design-system` dir's catalog (`components.local.json`, or a library dir's `components.json`), then each `libraries/<dir>/components.json` beside the export; else by NAME in the same order (a discovered library only if it shares a variable collection with the screen; rows sharing a name are read together), plus the states `components.library.json` saw in use; else `components.library.json` alone (sampled → info) | the state may be a separate component or a boolean |
| `component-states-unchecked` | warning | a control (not an icon exported as an asset) that no catalog defines — its states were not checked; also asked as a question | pass the catalog that defines it (usually a library export) |
| `undesigned-open-state` | info | an input instance that reads like a select/picker (a "Select …"/"Choose …"/"Pick …" prompt, or a chevron/caret/calendar layer) whose component draws no open variant; search and filter fields are skipped | screenshot; ask for the native picker or a designed list |
| `non-text-contrast` | warning (info if background assumed white) | an input/select/toggle border below 3:1 against the colour around the control, with no fill that reaches it; one per border and backdrop on a screen | screenshot |
| `near-token-color` | info | an unbound opaque colour within ΔE 1 of a token's value, not equal to it | ask: typo or deliberate; the build keeps the literal |
| `default-copy-in-instance` | info | instances showing the component's default text where other instances of it override that layer | ask: placeholder or intended copy |
| `duplicate-root-subtree` | warning | an `absolute` direct child of the root with the same visible texts and size as an in-flow node (two texts or more, or at least half the root's width) | screenshot; build the in-flow one |
| `prototype-target-not-exported` | warning | a dialog/overlay the screen opens or swaps to that no index of the export lists; one per screen | search `design/export/pages` for the id, else pull it |
| `detached-instance` | warning | `detachedFrom` | |
| `self-inconsistent-geometry` | warning | padding + the FLOW children's heights (hidden and `absolute` children excluded) contradict `box.h`: content overflows a fixed/fill box, or differs either way from a hug box | compare with the screenshot |
| `low-token-binding` | warning | a category with ≥5 values under 50% bound | |
| `off-grid-spacing` | info | unbound gap/padding not a multiple of `--grid` or non-integer (never on an icon/asset leaf — its inset is in the file) | 34pt bottom padding is often a safe-area value — fine |
| `near-duplicate-colors` | info | unbound opaque hexes with CIE76 ΔE < 3 | |
| `heavy-asset` | info | an entry of the screen's `<Screen>.assets.json` `heavy` list (≥ 250 KB or ≥ 400 `<path>`s) on a visible layer | import by URL / ask for a raster; never redraw (`embeddedRaster` with under 50 `<path>`s: a raster embedded in an SVG shell — use it as an image) |
| `state-in-sibling` | info | a loading/empty/error state not drawn in the audited frame, but a RELATED frame on the same page (same name or on-screen title, or state copy naming the screen) has copy that reads like it — read from that frame's own export | audit both together; the state stays "not found" until confirmed |
| `unexported-frames` | info | `assets/<id>_ref.png` / `_shot@Nx.png` files with no row in `pages/index.json` — screenshotted, never exported | look at the PNG; extract any that is a state of this screen |
| `prototype-navigation` | info | one per destination: visible layers whose prototype `reactions` navigate / open an overlay / swap to another frame (variant `change_to` excluded) | a link copied along with a layer looks the same as a designed one |
| `no-auto-layout` | info | non-root container with >1 child and `layout.mode:"absolute"` | groups are skipped |
| `negative-spacing` | info | gap/padding < 0 | intentional overlap (avatar stacks) |
| `stroke-align` | info | stroke with `align` outside/center — code borders draw inside, so rendered size and layout differ | profile's Strokes section |
| `shadow-spread` | info | iOS/Android: shadow with `spread` | |
| `background-blur` | info | Android/RN: `background_blur` | |
| `progressive-blur`, `exotic-effect`, `diamond-gradient`, `image-scale-mode`, `blend-mode`, `corner-smoothing` | info | property with no direct equivalent on the platform | the profile's approximation |

Component kinds and required states:

| Kind (name matches) | web | touch platforms |
|---|---|---|
| button (button, btn, cta, chip, icon button) | hover, pressed, focus, disabled | pressed, disabled |
| input (input, text field, search, textarea) | focus, error, disabled | focus, error, disabled |
| select (select, dropdown, combobox, multi-select, picker) | hover, focus, disabled, error, open | focus, disabled, error, open |
| toggle (checkbox, radio, switch, toggle) | selected, disabled | selected, disabled |
| tab (tab, segmented, nav item) | selected | selected |
| link | hover, focus | pressed |

State synonyms matched case-insensitively against whole option values: pressed = pressed/press/active/
tapped/down; focus = focus/focused/focus-visible; disabled = disabled/inactive; error = error/invalid
(not danger/destructive, which are style variants); selected = selected/checked/on/active/current; loading =
loading/busy/in progress; open = open/opened/expanded; hover = hover/hovered. Focus and loading are still worth asking about even when not "required".

## Known false positives
- **Screen states** are detected by layer names and copy (loading/skeleton/spinner, empty/no results, error/
  failed/offline/retry, "404", "HTTP 500") across the exported layers only. "Placeholder" is not read as loading, and a
  number in copy ("1,500 customers") or a bare "500" is not read as an error. States on another page or another file show
  as `not-found` — look there before asking.
- **Contrast** of text in several colours is judged part by part (`runs[]`), each at its own size, as one finding per layer:
  the worst part, then the others. A part with no colour in the export (one painted with a gradient, pulled before
  `runs[].fills` existed) is not mentioned: pull again. Text in one colour is judged at the part that needs the most
  contrast; parts of spaces or with no opacity do not count. The cross-check's token pairs go by the variable each part
  shows, also when two variables look the same in the mode drawn; one hidden under an opaque solid is no pair.
  A text with one variable in several sizes is judged there at its strictest part too. A text that draws nothing (only
  spaces, fully transparent, or in a layer at opacity 0) is no pair; `derived-mode-contrast` still judges it when a
  variable is what hides it, as it may show in a mode nobody drew.
  A control's border is judged the same way: none that is fully transparent, without a width, under an opaque paint, or in a
  layer at opacity 0. `mixed-mode-bindings` does not count what draws nothing either, unless a variable hides it in this mode only.
  Contrast ignores blend modes, text shadows, and overlapping siblings inside auto layout. White text in a component whose background is an instance-level override may be
  mis-composited — check the screenshot.
- **Touch targets** use the visual `box`; a 24px icon inside a padded 44pt row is fine if the row is the
  tap target. The audit only knows what's marked tappable.
- **Fixed-size text** also fires for decorative text that never changes. Downgrade it for static copy
  that fits comfortably.
- **Binding %** counts every visible paint, including one-off illustration colors — a low color % on an
  illustration-heavy screen may be fine.

## Doing it by hand
If the script genuinely errors out, do these on the screen JSON (grep is enough for most):
1. **Blockers:** read `manifest`; grep `"missingFont":true`, `"geometry"` (export JSON has no spaces after colons, and each hit is one node's line).
2. **Chrome:** top-level children named Status Bar / 9:41 / Home Indicator.
3. **Touch targets:** nodes with `"reactions"` or control-like `component` names → compare `box.w/h` to
   the platform minimum.
4. **Fixed text:** TEXT nodes without `autoResize`/`truncate`/`maxLines` whose content is data-driven.
5. **Contrast:** for text over solid backgrounds, compute the WCAG ratio:
   `L = 0.2126 R + 0.7152 G + 0.0722 B` with each channel `c/255 → c ≤ 0.04045 ? c/12.92 : ((c+0.055)/1.055)^2.4`,
   ratio `(Lhi + 0.05) / (Llo + 0.05)`. Composite alpha first: `out = a·fg + (1−a)·bg`.
6. **States:** for each control component used, list its VARIANT `options` from
   `components.local.json` and compare with the table above.
7. **Binding:** count solid `fills` with vs without `tokens`/`styles.fill`; same for text styles.
Say in the report which of these you did by hand and which you skipped.

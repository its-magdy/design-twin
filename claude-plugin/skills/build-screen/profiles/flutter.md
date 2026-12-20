# Profile: flutter (Flutter / Dart widgets)

## Contents
Detect · Layout · Grid · Scroll/clip/sticky · Text metrics · Effects · Shapes & strokes · Fills & images ·
Safe area & insets · Accessibility & RTL · Accessibility naming · Theming & tokens · Idiomatic Flutter
(M3 by structure) · Interaction states · Hints, not output · Component reuse · Components ·
Interactions & motion · Vector fallback · Units · Assets · State · Fit the existing app ·
Output

**Detect** — `pubspec.yaml` with a `flutter:` sdk dependency.

**Layout (IR → Row/Column)**
- `flexDirection:"row"` → `Row`; `"column"` → `Column`; `flexWrap:"wrap"` → `Wrap(spacing: gap, runSpacing:)`
  — a row: `runSpacing: rowGap`; a column: `Wrap(direction: Axis.vertical, runSpacing: columnGap)`. The
  tracks' alignment is `runAlignment` (default `WrapAlignment.start`): the IR's `alignContent`, else from
  `alignItems` (`start`/`center`/`end`); `WrapAlignment` has no stretch, so size the children to fill.
  `baseline` → `WrapAlignment.start`: `Wrap` has no baseline alignment at all (`WrapCrossAlignment`, the
  items within a track, is start/end/center), so the items within each track sit at `start` too.
- `gap:N` → `spacing: N` (Flutter 3.27+) or `SizedBox(width/height: N)` between children.
- `padding:[t,r,b,l]` (PHYSICAL) → `Padding(padding: EdgeInsetsDirectional.fromSTEB(l, t, r, b))`.
- `justifyContent` → `mainAxisAlignment` (`start/center/end/spaceBetween/spaceEvenly/spaceAround`);
  `alignItems` → `crossAxisAlignment`
  (`"baseline"` → `CrossAxisAlignment.baseline` **plus** the required `textBaseline:
  TextBaseline.alphabetic` — a `Row` asserts without it).
- Absent `alignItems` is start → `crossAxisAlignment: CrossAxisAlignment.start`: a `Row`/`Column` defaults to
  `center`, which Figma's start is not, so always set it.

**Sizing (per axis)** — size each axis of each child from its own IR fields; the parent's mode never decides it.
- **Absent `widthMode`/`heightMode` = fixed**: the export declares that size (`box.w`/`box.h`) → `SizedBox(width: N)` /
  `height: N`, even inside a hug parent.
- `hug` → no size (a hugging `Row`/`Column` also gets `mainAxisSize: MainAxisSize.min`). Main-axis `fill` or
  `grow` → `Expanded(flex: grow)`.
- Cross-axis `fill` or `alignSelf:"stretch"` → that child's own `width: double.infinity` in a `Column` /
  `height: double.infinity` in a `Row` (the `Row` needs a bounded height — a fixed height or `IntrinsicHeight`).
  The parent's `CrossAxisAlignment.stretch` stretches every sibling, so use it only when every child stretches.
  `alignSelf` `min`/`center`/`max` → wrap that child in `Align`.
- `sizeLimits` → `ConstrainedBox(BoxConstraints(...))`. A fixed TEXT height → `minHeight`, so text scaling fits.
- Exceptions: the screen's root frame fills the screen (`Scaffold` body), not its `box` — a root that is a dialog or
  sheet keeps its declared width; `absolute:true` and `layout.mode:"absolute"` → the next
  bullet; either way a child is sized by its `box`.
- `absolute:true` child → `Stack` + `Positioned` (only for genuine overlays); `layout.mode:"absolute"` →
  infer a flow layout, do NOT hardcode coordinates.

**Grid (`layout.display:"grid"`)** — read `columns`, `columnSizes[]`, `columnGap`/`rowGap` and pick by track type:
- **Every track `{type:"flex"}` with the same `value`** (a uniform card/photo grid) → `GridView.builder` with
  `SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: columns, crossAxisSpacing: columnGap,
  mainAxisSpacing: rowGap, childAspectRatio: cellW / cellH)` — `childAspectRatio` is REQUIRED for the
  cell height to match (default 1.0 = squares); take `cellW`/`cellH` from a child's `box`. Column count
  that should change with width → `SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent:)`.
- **Mixed tracks** (`columnSizes` like `[{type:"fixed",value:72},{type:"flex",value:1},{type:"hug"}]`
  — a form or table row) → one `Row` per grid row: `fixed` → `SizedBox(width: value)`, `flex` →
  `Expanded(flex: value)`, `hug` → the child as is; `columnGap` → `Row(spacing:)`, `rowGap` → the enclosing `Column(spacing:)`. Rows that must share
  column widths → `Table(columnWidths: {0: FixedColumnWidth(72), 1: FlexColumnWidth(), 2:
  IntrinsicColumnWidth()})`.
- **Spans** (a child's `gridColumnSpan`/`gridRowSpan` > 1, placed by `gridColumnStart`/`gridRowStart`) → `flutter_staggered_grid_view` `StaggeredGrid.count` +
  `StaggeredGridTile.count(crossAxisCellCount:, mainAxisCellCount:)` — a new dependency: ask first (see *Fit the existing app*).
- A grid inside a scrolling screen is a **sliver** (`SliverGrid` in the screen's `CustomScrollView`), not
  a `GridView` nested in a scroll view — see the next section.

**Scroll, clip & sticky** — `clip:true` → `ClipRRect`/`clipBehavior: Clip.hardEdge`; `scroll` →
`SingleChildScrollView` (short) or `ListView.builder` (long). `fixedChildren` if present (the LAST N entries of
`children[]`; place each by its `y`) → `CustomScrollView`
with `SliverAppBar(pinned: true)`/`SliverPersistentHeader(pinned: true)`, or keep them outside the scroll.
**A scrollable inside a `Column` (or inside another scrollable on the same axis) throws "Vertical
viewport was given unbounded height"** — the most common generated-Flutter crash. The list that fills
the rest of the screen → `Expanded(child: ListView.builder(...))`. A screen that scrolls as a whole and
contains lists/grids → ONE `CustomScrollView` with `SliverList`/`SliverGrid`/`SliverToBoxAdapter`
children. `shrinkWrap: true` + `NeverScrollableScrollPhysics` silences the error by building every item
eagerly — acceptable only for a short fixed list, never for data-driven content.

**Text metrics** — `TextStyle.height` is a MULTIPLIER: `lineHeight` `px` → px/fontSize, `percent` → pct/100,
`auto` → omit; add `leadingDistribution: TextLeadingDistribution.even` to match Figma's half-leading.
`letterSpacing` is logical px: `percent` → pct/100*fontSize. `font.weight` is the verbatim style string →
`FontWeight.w{weightValue}`. Respect `MediaQuery.textScalerOf`/`TextScaler`; never fixed-height text.
`truncate`/`maxLines` → `maxLines:` + `overflow: TextOverflow.ellipsis`. `runs[]` (mixed text) → `Text.rich(TextSpan(children:
[...]))`, one `TextSpan` per run styled from that run's `font`, colour and `tokens`; the node's `font` is only the first run.

**Effects** — shadows → `BoxDecoration(boxShadow: [BoxShadow(color, offset: Offset(x,y), blurRadius: radius,
spreadRadius: spread)])` (Flutter converts blurRadius to sigma ≈ radius/2 internally, so Figma `radius`
maps directly — verify visually); `inner_shadow` → no native, use a package or asset. `background_blur` →
`ClipRect` + `BackdropFilter(filter: ImageFilter.blur(...))`; `layer_blur` → `ImageFiltered`. `rotation` is
DEGREES, Figma positive = counter-clockwise → `Transform.rotate(angle: -rotation * pi / 180)`.

**Shapes & strokes** — `radius` → `BorderRadius.circular`/`.only(topLeft…)`; `cornerSmoothing` →
`RoundedSuperellipseBorder` (Flutter 3.32+; iOS/Android only — other platforms fall back to a plain
rounded rectangle) or `ContinuousRectangleBorder`. `Border.all(width:)` in a
`BoxDecoration` is inside; `BorderSide.strokeAlign` (`strokeAlignInside`/`Center`/`Outside`) maps `align`
directly. A `Container` adds its decoration's border inset to its padding (inside `w`, center `w/2`, outside 0), but Figma
gives layout space only to an inside stroke with `strokesInLayout`: use `decoration` for that one, and draw every
other stroke (inside without it, center, outside) as `foregroundDecoration`, which takes no space. The
colour is the stroke's own bound token (`tokens.strokes`). Per-side `weights` → `Border(top: BorderSide(...))`;
`dash` → CustomPainter or a package.

**Fills & images** — `LinearGradient(begin, end` from `transform`, `stops` from `stops[].pos)`/
`RadialGradient`/`SweepGradient` (angular); diamond → asset. `scaleMode` `fill` → `BoxFit.cover`, `fit` →
`BoxFit.contain`, `tile` → `ImageRepeat.repeat`. `intrinsicSize` → `AspectRatio`. Hex is 8-bit sRGB.

**Safe area & insets** — a fake status bar / home indicator in the design → insets, never a widget.
**Don't double-inset:** `Scaffold` already insets for what it owns — `appBar:` covers the status bar,
`bottomNavigationBar:` covers the home indicator, and `resizeToAvoidBottomInset` (default true) lifts the
body above the keyboard. So with an `AppBar`, do NOT also wrap the body in `SafeArea` (or use
`SafeArea(top: false)` when only the bottom is unowned), and drop the Figma frame's status-bar-height
top padding instead of reproducing it. No `AppBar` (full-bleed hero, custom header) → `SafeArea` around
the content that must stay clear, with the background painted OUTSIDE it so it still reaches the edges.
Read raw values with `MediaQuery.viewPaddingOf(context)` only for custom geometry.

**Accessibility & RTL** — RTL via `Directionality` + `EdgeInsetsDirectional`/`AlignmentDirectional`.

**Accessibility naming (do this, don't just "add semantics")**
- Material widgets (`FilledButton`, `ListTile`, `Switch`…) already expose role + label from their child —
  don't wrap them in a redundant `Semantics`.
- Icon-only control → `IconButton(tooltip: 'Delete')` (the tooltip *is* the accessible name), or
  `Icon(Icons.x, semanticLabel: 'Delete')` / `Image.asset(..., semanticLabel:)` for a bare icon.
- Decorative art → `ExcludeSemantics(child: …)` or `semanticLabel: null`; never a blank label.
- A custom tappable/section title → `Semantics(button: true, label: …)` / `Semantics(header: true, …)`;
  a card whose several `Text`s should read as one node → `MergeSemantics`.
- State: `Semantics(selected:, enabled:, checked:, value:, onTapHint:)` rather than a hand-built string.
- Touch target ≥48×48 (`kMinInteractiveDimension`): keep `MaterialTapTargetSize.padded` (the default) and
  don't set `materialTapTargetSize: shrinkWrap` to match a small Figma frame — pad instead. Verify with
  `flutter test`'s `meetsGuideline(androidTapTargetGuideline)` / `iOSTapTargetGuideline` / `textContrastGuideline`.

**Theming & tokens** — Material 3 `ThemeData(colorScheme:, textTheme:)` from tokens; brand extras via
`ThemeExtension`; `resolvedModes`/`variableModes` → `theme`/`darkTheme`, or a nested `Theme` for a pinned
subtree. The right-hand value in `tokens.json` is a Dart reference (`Theme.of(context).colorScheme.primary`,
`AppSpacing.md`). Emit these, not literals. The generated native token file (`tokens.js --native flutter`) also holds
the design system's text styles as `TextStyle`s (`TypographyTokens.bodyLarge`, for `textTheme` or a `Text`'s `style`), and its effect styles as `BoxShadow` lists
(`EffectTokens.card` for `BoxDecoration(boxShadow:)`).

**Idiomatic Flutter — recognize Material 3 patterns by STRUCTURE, not node name.** Upgrade generic flex
intent to real widgets; a node name is a hint, never the decision.
- **Screen shell → `Scaffold`** (`appBar:`, `bottomNavigationBar:`, `floatingActionButton:`, `drawer:`).
  It handles insets and the keyboard — don't hand-build bars inside the body and then pad around them.
- **Top bar** (back + title + actions) → `AppBar(title:, leading:, actions:)`; a bar that collapses or
  pins while content scrolls → `CustomScrollView` + `SliverAppBar(pinned:/floating:/expandedHeight:)`.
- **Bottom bar of 3–5 icon+label pairs** → `NavigationBar { NavigationDestination }` (M3; `BottomNavigationBar`
  is the M2 widget); wide/tablet → `NavigationRail`.
- **Repeated similar rows** → `ListView.builder` + `ListTile`/`CheckboxListTile`/`SwitchListTile`, with
  `Divider`/`ListView.separated` for separators — never a `Column` of hand-drawn `Container` hairlines.
- **Cards** → `Card`/`Card.filled`/`Card.outlined`, not a `Container` with a `BoxShadow`.
- **Buttons by emphasis**: `FilledButton` / `FilledButton.tonal` / `ElevatedButton` / `OutlinedButton` /
  `TextButton` / `IconButton` / `FloatingActionButton` — pick from the Figma fill+stroke, then let the
  theme supply the colors.
- **Native controls, not rebuilt ones** — Switch→`Switch`, Checkbox→`Checkbox`, Radio→`Radio`,
  Slider→`Slider`, Segmented→`SegmentedButton`, Menu→`DropdownMenu`/`MenuAnchor`, Chip→`FilterChip`/
  `InputChip`, Spinner→`CircularProgressIndicator`, Progress→`LinearProgressIndicator`, field→`TextField`
  with an `InputDecoration` (`labelText`/`hintText`/`errorText`) rather than a separate label `Text`,
  tabs→`TabBar`/`TabBarView`, sheet→`showModalBottomSheet`, dialog→`AlertDialog`. A picker draws its own text:
  set the picker's text colour explicitly to the drawn tokens (`DropdownButton`'s `style` and its `hint` `Text`
  style; `showDatePicker` through a `DatePickerThemeData`).

**Interaction states** — look up the component in `design/export/design-system/components.local.json`'s
`components` catalog and check its variant `options` for hover/focus/pressed/disabled/error/selected
before shipping. In M3 these are `WidgetStateProperty.resolveWith((states) => …)` on the widget's
`ButtonStyle`/theme (`WidgetState.hovered/focused/pressed/disabled/selected/error`) — one styled widget,
not a copy per state. A bespoke tappable → `InkWell`/`InkResponse` inside a `Material` so the ripple,
`focusColor` and `hoverColor` come for free; always keep a visible focus indicator even if Figma shows
only a pressed state.

**Hints, not output** — `layoutGrids`, `measurements`, `devStatus`/`devStatusNote`, `devResources` inform
your structure and let you sanity-check spacing; never render them as visible UI.

**Component reuse** — before generating widgets for an instance's sublayer, check `exposedInstances`,
`propRefs`, `overrides` on the node: a prop-driven or overridden sublayer maps to a **constructor
param/enum variant** on the already-mapped widget (from `design/codeconnect.local.json`), not new widget code.
`detachedFrom` (`{key}` or `{componentId}`) means the node used to be an instance of a component that may
still exist in `design/codeconnect.local.json` — look it up and reuse it unless the detach looks deliberate.

**Components** — your widgets per `design/codeconnect.local.json`; Figma `props` → constructor params.

**Interactions & motion** — `reactions` navigate → a callback on the widget, wired by the route layer with the project's router (`go_router` `context.go/push`, `Navigator`… — see *Fit the existing app*); overlay →
`showModalBottomSheet`/`showDialog`. `transition.duration` SECONDS → `Duration(milliseconds:)`;
`cubicBezier` → `Cubic(x1,y1,x2,y2)`; `spring` → `SpringDescription(mass:, stiffness:, damping:)`. Honor
`MediaQuery.disableAnimationsOf`. The rules (values verbatim, rotation sign, origin, offset over base) are `references/motion.md`.

**Vector fallback** — `geometry` (`fills`/`strokes` SVG path `d` strings, `w`/`h`) → `CustomPaint` with
`parseSvgPathData` (path_drawing) in a `0 0 w h` space.

**Units** — logical pixels, plain `double`s.

**Assets** — SVG → `flutter_svg` `SvgPicture.asset`; PNG → `assets/images/` with `2.0x/`/`3.0x/` variant
folders, declared in `pubspec.yaml`. Flag anything the user must add.
A path-heavy SVG (see `references/export-layout.md`, heavy vector assets) is the case to
watch: `flutter_svg` parses and rasterises on the Dart side with no persistent cache by default, so a
few thousand paths cost visibly on first frame. Ask for a raster re-export rather than reaching for
`cacheColorFilter` or a manual `precachePicture` to hide it.

**State** — match what the project already uses (check `pubspec.yaml`: `flutter_riverpod`, `provider`,
`flutter_bloc`, `get_it`…); don't introduce a second state library. Screen data states (loading/empty/
error) come from that layer; keep `setState` for purely local UI state (a toggle, the selected tab).

**Fit the existing app (detect before you emit)** — the screen lands in a codebase with conventions; a
generated screen that ignores them is rejected in review however well it matches the design.
- *Strings.* Check `pubspec.yaml`/`l10n.yaml`: with `flutter_localizations` + gen-l10n →
  `AppLocalizations.of(context)!.loginTitle` and a new key in the `.arb` file; with `easy_localization`
  or `slang` → that package's form. `tooltip:`, `semanticLabel:`, hints and errors too. No l10n set up
  → literals are fine; say so.
- *Navigation.* Check `pubspec.yaml` before naming a router (`go_router`, `auto_route`, `beamer`, plain
  `Navigator`). The widget takes callbacks (`onBack`, `onSubmit`) and the route layer calls the
  router — a screen widget that calls `context.go` itself can't be reused or tested in isolation.
- *Shell.* If the app has a shell route or a persistent `Scaffold`/`NavigationBar`, the screen is the
  BODY: no second `Scaffold`/`AppBar` (double chrome, double insets). Look at a neighbouring screen.
- *Theme.* An existing `ThemeData`/`ThemeExtension` wins; add the generated `design_tokens.dart`
  through `ThemeData.extensions`, not as a parallel set of constants.
- *Dependencies.* `flutter_staggered_grid_view`, `path_drawing`, `flutter_svg` and the like are
  additions to someone else's `pubspec.yaml` — use one already there, otherwise ask first or degrade
  (plain `GridView`, a PNG) and report it.

**Output** — one `StatelessWidget`/`StatefulWidget` per screen (`.dart`) under `outputDir`. To see it while
building: a `@Preview`-annotated top-level function (`package:flutter/widget_previews.dart`, run
`flutter widget-preview start`; stable from Flutter 3.47 — check `flutter --version`, and note previews
can't load native plugins or `dart:io`), one per key state. For the verify step, a golden test
(`matchesGoldenFile`) at the frame's size.

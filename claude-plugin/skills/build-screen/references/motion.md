# Motion card: reading a screen's prototype animation, and the rules for building it

Read this when a screen's JSON carries `reactions[].actions[].transition`, `motion`, or a 3D field
(`transformOrigin` / `transform3d` / `scene3d`). Units and every field's shape are in `ir-fields.md`
(*Navigation, prototypes and motion*; *Effects, blend, masks and transforms*). The stack syntax (ms vs seconds,
the easing and spring types, the reduced-motion API) is in your profile's **Motion** paragraph. This card says
what to build from which field, and what never to do.

## Prototype animation summary: one screen's motion surface

Collect it once, before you write any animation code: walk the tree and list every node id that has one of
these fields.

| IR field | What to build | Stack syntax |
|---|---|---|
| `reactions[].actions[].transition` `{type, duration, easing, cubicBezier?, spring?, direction?, matchLayers?}` | the transition between two screens or variants. `duration` is **SECONDS**. `smart_animate` (or `matchLayers`) = a shared-element / matched-geometry transition between the matching layers of the two frames; `move_in`/`push`/`slide_*` + `direction` = a directional screen transition; `dissolve` = a cross-fade | profile **Motion** |
| `reactions[].trigger` + `actions[].navigation` (`navigate`/`overlay`/`swap`/`change_to`/`scroll_to`) | when it runs and what it moves to: route change, modal/sheet, variant swap | profile (routing, overlays) |
| `overlay` on the destination frame | the sheet/modal's position, scrim, close-on-outside-click | profile |
| `flows[]` (top level) | the prototype's entry points: candidate routes, not animation | — |
| `motion.timelines[] {id, duration}` (`--motion` only) | one keyframe timeline per entry, `duration` in seconds | profile **Motion** |
| `motion.manualTracks[FIELD] {base, keyframes[{t, value, easing}]}` | a keyframed property: `t` is the timeline position in **seconds**, `value` the field's absolute value there, `easing` that keyframe's curve; `base` is not the static value (rule 3) | profile **Motion** |
| `motion.animations[FIELD] {base, duration, tracks[{op?, keyframes}]}` | a timeline-animated property; each track's `op` says how its keyframes combine with `base` (below) | profile **Motion** |
| `motion.styles[]` | an applied animation style (`name`, `duration`, `timelineOffset`, `props`): reuse the project's matching preset if it has one | profile **Motion** |
| `transformOrigin` / `transform3d` / `scene3d` | the static pivot, 3D pose and perspective the animation starts from (CSS `transform-origin`, `transform`, `perspective`, `transform-style`) | `ir-fields.md` |

`FIELD` is Figma's property name: `TRANSLATION_X`/`_Y`/`_XY`, `ROTATION`, `SCALE_X`/`_Y`/`_XY`, `OPACITY`, `WIDTH`,
`HEIGHT`, `CORNER_RADIUS`, `PATH_TRIM_START`/`_END`, `TRANSFORM_3D_TRANSLATION_Z`, `TRANSFORM_3D_ROTATION_X`/`_Y`/`_Z`
(degrees, like `transform3d`), `SCENE_3D_PERSPECTIVE` (px), …; `fills`/`strokes`/`effects` are keyed by paint or
effect index.

## Rules

1. **Values verbatim, rotation sign excepted.** Use the export's `duration`, `t`, `easing` / `cubicBezier` /
   `spring`, `transformOrigin` and keyframe `value`s exactly as written, converted only in unit (seconds → your
   stack's unit). Never re-derive a curve from its name, round a duration to a "nice" one, or swap a `spring` for
   a guessed curve: a spring goes through your profile's named spring conversion and nothing else.
   **A 2D `ROTATION` track's `base` and keyframe values go through your profile's rotation-sign rule, like the
   static `rotation`** (Figma positive = counter-clockwise; CSS `rotate(-{value}deg)`), so a track to `90` turns
   the way the static `rotation: 90` does. `TRANSFORM_3D_ROTATION_X`/`_Y`/`_Z` are not negated: Figma's typings say
   they "use degrees, matching Transform3d", whose rotations are "equivalent to CSS `rotateX()`" (`rotateY()`,
   `rotateZ()`).
2. **`transformOrigin` is per element.** Set it on every node that has one, nested scalers included; a child does
   not inherit its parent's. **Absent = 50% 50% (Figma's default, the centre)** — never top-left, even on stacks
   whose default pivot is top-left (set it explicitly there). Figma calls it the origin of the node's 3D
   transform; for a 2D `ROTATION` / `SCALE_*` track, check the pivot against the `.png`. On an `asset` leaf it
   sits under `sourceTransform.transformOrigin` (the file already draws the pose) and is still the pivot of that
   leaf's own tracks.
3. **Animate the offset over the base; never apply a rotation twice.** How keyframes combine with the static pose
   (measured live): with **no `op`** (every `manualTracks` entry, and `animations` tracks without one) a keyframe
   is the property's **absolute** value; with **`op: "offset"`** it is a delta added to `base`, the node's static
   value, and ends at `0` = the rest pose (`TRANSLATION_X` `-200` → `0` slides in from 200 px left); with
   **`op: "scale"`** it multiplies `base` (`1.2` → `1`). **A `manualTracks[FIELD].base` is not the static
   value** (it read `0` under a static `rotation: 30`): read the static pose from the node's own field
   (`rotation`, `transform3d`, `x`, …) or from `animations[FIELD].base`.
   When a node has a static `rotation` (or `transform3d`) AND a `ROTATION` (or `TRANSFORM_3D_ROTATION_*`) track:
   a track with no `op` is absolute, so build `rotate(keyframe)` (through the profile's sign rule) in place of the
   static rotation, never `static rotation + keyframe`; an `offset` track adds to the static value, so keep the
   static transform and animate the keyframes on top of it. One or the other, never both, or the node turns twice
   as far.
4. **Keep layout and motion transforms apart.** A transform that positions the element (centring, the static
   `rotation`/`flipped`, the `transform3d` pose) goes on a wrapper; the animated transform goes on the inner
   element. Otherwise the animation overwrites the layout transform (CSS `transform` is one property) and the
   element jumps. **Every element that carries a transform from that node gets the node's `transformOrigin`**
   (absent = the centre): the wrapper and the inner element both, or the pose and the animation turn about
   different points.
5. **Don't fabricate motion.** A node with no `transition` and no `motion` stays static. Never borrow another
   node's easing or duration, and never add an entrance animation, hover scale or stagger the design does not
   have. A transition's easing belongs to that transition only.
6. **Factor repeated motion.** The same transition or track on many nodes (every row, every card) becomes one
   shared variant / constant / keyframes definition applied N times, never the same block pasted N times.
7. **Reduced motion.** Every animation you add respects the platform's reduce-motion setting (profile's API):
   jump to the end state, or cross-fade, instead of moving.
8. **Validate one end to end first.** Build ONE animation fully (trigger → transition → end state, checked against
   the export's values) before batching the rest the same way.
9. **Exact instance id first.** Inside an instance a node id is `I<instance id>;<layer id>`. A `reactions` or
   `motion` entry on that exact id is the one that applies to that instance; fall back to the same layer in the
   main component (the components catalog, or the component's own node) only when the instance's layer was not
   exported (an `asset` leaf, a truncated subtree). Never apply the component's motion over an instance that has
   its own.
10. **Match the project's motion library.** If the project already animates with a library (its imports, its
    transition presets, its spring constants), express the export's values through it; add a new dependency
    only when there is none.

## When the export is silent

No `transition` on any reaction and no `motion` key anywhere means the design has no motion **in this export** —
build the screen static. `motion` is an opt-in read: if the screen is meant to animate (a designer note, a
`smart_animate` prototype you were told about, an animation style in `styles.animation.json`), re-pull the screen
with `--motion` rather than inventing the animation.

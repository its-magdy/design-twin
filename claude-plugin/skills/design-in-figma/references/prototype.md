# Prototype

Wire screens together once they exist (a `createTree`'s reply gives their ids by `handle`), so a prototype is usually a
second call. `setReactions {nodeId, reactions}` sets what a layer does in a prototype, in the read export's
`reactions` form, so a reaction read from a file is sent back as it is (bar the few a write refuses by name: a reaction with no actions, a node action with no destination, a key trigger with no key codes). The list replaces the layer's reactions;
`[]` removes them all.

```json
{"op": "setReactions", "nodeId": "12:4", "reactions": [
  {"trigger": "on_click", "actions": [{"type": "node", "destination": "Details", "transition": {"type": "smart_animate", "duration": 0.3}}]},
  {"trigger": "after_timeout", "timeout": 2, "actions": [{"type": "back"}]}]}
```

- A reaction is a `trigger` (`on_click` when absent) and its `actions`, run in order (1–10; at most 50 reactions an
  op). Triggers: `on_click`, `on_hover`, `on_press`, `after_timeout` (needs `timeout`, in seconds: 2 is Figma's 2000 ms),
  `mouse_enter`, `mouse_leave`, `mouse_up`, `mouse_down` (each with an optional `delay`, seconds), `on_key_down` (needs
  `keyCodes`; `device`: `keyboard` by default, `xbox_one`, `ps4`, `switch_pro`, `unknown_controller`). A field of
  another trigger is refused.
- Actions: `{type: "back"}`, `{type: "close"}` (closes the overlay), `{type: "url", url, openInNewTab?}`, and
  `{type: "node", destination | destinationId, navigation?, transition?, …}`. `navigation` is `navigate` (the
  default), `overlay`, `swap` (swap the open overlay), `scroll_to` or `change_to`. The node action also takes
  `preserveScroll`, `resetScroll`, `resetVideo`, `resetInteractive` (booleans) and, opening an overlay, `overlayOffset
  {x, y}`, which Figma honours only on an overlay frame set to Manual position. Plugins cannot set that position.
- A destination is a node's exact id (`destinationId`, or `destination` when it reads as an id) or an exact name
  (`destination`). Both are allowed when they name the same node, as the read writes them. What a name is matched
  against depends on `navigation`:
  - `navigate`, `overlay` and `swap`: frames, components and instances at the top of the layer's page, or directly
    in a section on it. A prototype stays on its page.
  - `scroll_to`: other layers inside the layer's own top frame (for a layer of a variant, inside that variant).
  - `change_to`: the variants of the component set the layer is a variant of, or is inside, by variant name, e.g.
    `"State=On"`.

  A name that matches nothing is refused with the closest names; one that matches several is refused with their ids.
- `transition`: `{type, duration?, easing?}`. `type` is `dissolve`, `smart_animate` or `scroll_animate`; or `move_in`,
  `move_out`, `push`, `slide_in` or `slide_out` with a `direction` (`left`, `right`, `top`, `bottom`) and an optional
  `matchLayers`. `duration` is in seconds (0.3 by default, at most 10). `easing` is `ease_out` by default, else
  `ease_in`, `ease_in_and_out`, `linear`, `ease_in_back`, `ease_out_back`, `ease_in_and_out_back`, `gentle`, `quick`,
  `bouncy`, `slow`, `custom_cubic_bezier` (with `cubicBezier {x1, y1, x2, y2}`) or `custom_spring` (with `spring
  {mass, stiffness, damping, initialVelocity}`). An instant change has no `transition`.
- When a page with no flow gets its first connection, Figma starts a flow on its own ("Flow 1", at the layer's
  screen); the reply names it as `flowAdded`, `setFlowStart` renames it, and it goes back with a batch that fails.
- A layer that has a drag interaction now is refused whole: Figma lets no plugin put a drag back, so the user changes it
  in Figma's Prototype panel.
- Not written yet, each refused by name: `on_drag` (Figma refuses it from a plugin), actions that set a variable or a variable mode, `conditional`, media actions
  and media triggers. A frame's overlay settings (`overlay`: position, background, close on click outside) are
  read-only to plugins, so they stay as the designer set them in Figma's Prototype panel.

`setFlowStart {nodeId, name}` makes a frame at the top of its page, or in a section on it, the start of a flow. Sent
for a frame that already starts one, it renames that flow in place. A name another flow on the same page has is
refused. `clearFlowStart {nodeId}` removes the flow the frame starts. All three ops keep what they replace and are put
back when a later op of the batch fails. The flow ops of one batch are checked in order against each other: a clear
frees a name for a later set, and two frames given one name are refused before anything runs. A destination the same
batch deletes, moves or removes from a keyed re-send is refused (wire it in a later batch).

## Replies

`setReactions` `{id, reactions, replaced, flowAdded?}` (how many it has
now, and had; `flowAdded`: the flow Figma started on its own, the page having none) · `setFlowStart` `{id, flow, from?}` · `clearFlowStart` `{id, from}` (`from`: the flow's old name).

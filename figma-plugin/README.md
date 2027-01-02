# Design Twin — plugin (main thread)

The plugin's read/extraction logic is written in **TypeScript** (`src/*.ts`) and bundled to
**`code.js`** — the file `manifest.json` loads as `main`. Its window, **`ui.html`** (`ui`), is built
too: `ui.template.html` (the DOM, the port walk, the reconnect) with `src/relay.ts` — the plugin's
half of the bridge protocol — bundled into its script. Both are committed, so the plugin imports
into Figma with **zero build** for consumers. You only build when you edit `src/` or
`ui.template.html`; never edit `ui.html` by hand.

## Layout

```
src/
  main.ts        entry: showUI, message + bridge wiring, test surface
  bridge.ts      bridge dispatch: each CLI / MCP command -> its collect / list / write function
  collect.ts     collectSelection / collectNode / collectFull / collectScreenshot (+ read options)
  serialize.ts   the recursive SceneNode -> compact JSON serializer
  paint.ts       fills & strokes (Paint union)
  effects.ts     shadows / blur / noise / glass / texture / shader (Effect union)
  layout.ts      auto-layout & grid -> flex/grid intent
  text.ts        TEXT / TEXT_PATH typography + styled-text runs
  text-paint.ts  the paint a text shows when the layer's own `fills` are left over from before a recolour
  variables.ts   design tokens, style refs, variable modes, boundVariables resolution
  prototype.ts   reactions / actions / transitions (the free interaction layer)
  components.ts  whole-file design-system catalog (prop-defs.ts: one property definition, shared with libraries.ts)
  instance-refs.ts  an instance's main component, the props that drive its layers, its overrides
  node-visuals.ts   a node's own paint, read the same way by the walk and the catalog
  transform3d.ts    the 3D transform reads (Figma beta)
  fallback-scan.ts  `fallbacks` for a container flattened into one asset
  change-feed.ts    what changed in the file since the plugin started
  announce.ts       the file and page names the window sends the bridge, told again on a rename or page switch
  libraries.ts   team-library discovery (which libraries the file uses, usage-derived counts)
  motion.ts      motion / animation reads (the `motion` read option)
  assets.ts      vector/icon -> SVG, image -> PNG, reference PNG (whole-frame + on-demand single-node), dev-resource links
  writes.ts      minimal, explicit, no-eval write ops (code -> design), refused while "Allow edits" is off
  write-batch.ts what every op shares: problems found while resolving, and a Change that puts it back on a failure
  kept.ts        what the designer changed since a write: a put-back leaves it, and names it (text-merge.ts: in a text)
  tree.ts        createTree: a whole screen from one spec, built hidden and attached only when complete
  tree-refs.ts   components, variables and text styles a spec or a patch names, resolved (and imported) by name or key
  clones.ts      createTree `clone`: a copy of an existing node with only its differences
  keyed.ts       a keyed spec re-sent: its earlier result updated in place (keyed-store.ts: what it keeps in plugin data;
                 hand-edits.ts: what the designer changed on it since)
  patch.ts       patch: an existing node's fields, by id
  rules.ts       patchWhere: the layers a rule matches, each patched like a patch by id
  swaps.ts       replaceWithInstance: a hand-built copy of a component becomes an instance of it
  creates.ts     createVariables / createStyles (batch-plan.ts: what they will make, so later ops can name it)
  component-build.ts  createTree with a component or component set root (variant-names.ts: variant renames on a re-send)
  places.ts      where a createTree lands: its page and section
  bind.ts        createTree `bind: true`: raw values bound to the file's variables and styles
  images.ts      a batch's image paints
  effect-of.ts   a spec's shadow or blur as Figma's effect
  gradient-of.ts a spec's gradient fill as Figma's gradient paint, and back
  text-runs.ts   a text's mixed-format runs, written range by range
  locks.ts       the designer's locked layers: nothing moved or deleted, a value change waits for review
  node-lookup.ts lookup by id that treats a deleted main component as gone
  around.ts      the layers Figma moves beside what a batch sets, put back on a failure
  fonts.ts       the fonts already loaded, so a batch does not wait for one again at every text; still a wait every 100 ms
  structure.ts   move / delete of any layer, within limits; a delete of one this session did not create waits for review
                 (session.ts keeps the list of what it created)
  sources.ts     setVariable / setStyle and changes to a main component, and the dry run's writeImpact count
  variable-modes.ts  setVariableMode / clearVariableMode on a node
  annotations.ts annotate: one annotation more on a layer, beside the ones it has
  reactions.ts   setReactions / setFlowStart / clearFlowStart: a layer's prototype interactions, a page's flow starts
  edits.ts       the "Allow edits" opt-in: off by default, saved per user in clientStorage
  review.ts      the designer's review: the card a write waits on, its preview, and the ticket the agent polls
  review-reads.ts what the card reads of the file (names, current values, followers, landing spot) and Show me
  review-compare.ts what the write would overwrite, read as the card goes up and again at Apply
                 (card-guard.ts: and once more right before each layer changes)
  review-picture.ts the card's before/after picture
  toast.ts       Figma's toast; a stale red one comes down when a card goes up
  run.ts         one run's context: read options, counters, warnings, asset tables, memo caches, cancel flag
  state.ts       the run scheduler: queue, bracket (opens/closes each run's context), bridge cancels
  progress.ts    export progress frames + the cancellation flag/error (main thread -> ui.html)
  messages.ts    the main thread <-> window message contract
  relay.ts       the window's bridge relay: main-thread messages <-> socket frames (bundled into ui.html)
  bridge-auth.ts the plugin's side of the bridge handshake (bundled into ui.html)
  util.ts        pure helpers (hex, base64, rounding)
figma-augment.d.ts  local typing shims for API newer than the pinned typings (empty by default)
ui.template.html the window's source; build.ts splices the relay bundle in at its `/*@relay*/` marker
build.ts         esbuild build script (code.js + ui.html); build-options.ts holds the options the tests build from
```

## Allow edits

The window's **Allow edits** checkbox is **off by default**. While it is off the plugin only reads the
file: every write from the bridge (`figma_write`) is refused before anything changes, with the message
"Edits are off in the Design Twin plugin — tick 'Allow edits' in the plugin window, then retry." The main
thread decides (`src/edits.ts`, checked in `applyWrites`); the checkbox only shows what it holds, and
nothing on the bridge can set it. The setting is saved per user for every file (`figma.clientStorage`).
Every applied or refused batch shows a Figma toast and a line in the window.

**Review each change first** (on by default, saved the same way) holds a write that resolves against the file on a
card at the top of the window; with it clear, a source edit, a bulk change by rule, a change to a locked layer, a new annotation, a
delete of a layer this session did not create, or one taking the layers changed since the last approval over 25 still
waits (`bridge/src/review-policy.ts`). The card lists the change in plain words
with old → new values, Show me, Details, **Apply**, **Reject** with a reason that goes back to the agent, and for a
source edit or a large batch **Preview on canvas** → **Keep** / **Put back** (`src/review.ts`). Put back leaves what the designer changed meanwhile
(`src/kept.ts`), and Apply shows the card anew when a value it would overwrite changed (`src/review-compare.ts`). The agent waits on a
ticket the plugin keeps (`writeTicket`); the card ends without applying anything when the agent withdraws it, stops
asking for 2 min, after 15 min, or when "Allow edits" is unticked.

## Dev Mode

The manifest's `editorType` is `["figma", "dev"]`, so the plugin also appears in **Dev Mode's** plugin
list — where the developers who consume the export actually work. Every read and export works there.
Dev Mode is read-only for plugins, so the MCP `figma_write` ops are refused with a message to switch
to Design mode (`applyWrites` in `src/writes.ts`). After pulling this change, **re-import the plugin
from its manifest** — Figma reads `editorType` only at import.

## Develop

```sh
bun install          # @figma/plugin-typings + esbuild + typescript
bun run typecheck    # tsc --noEmit  (the whole point: catches property-name / mixed / null bugs)
bun run build        # esbuild src/main.ts -> code.js, ui.template.html + src/relay.ts -> ui.html  (commit both)
bun run watch        # rebuild on save
```

Then in Figma desktop: **Plugins → Development → Import plugin from manifest…** → this folder's
`manifest.json` (`dtwin plugin path` prints it when run from the checkout). Turn on **Plugins →
Development → Hot reload plugin**, then after a rebuild close & reopen the plugin window — with hot
reload off, Figma keeps running the `code.js` / `ui.html` it already loaded.

Using the package rather than a checkout? `dtwin plugin install` copies the built plugin to a per-user
folder and prints the manifest to import once; see `../bridge/README.md` ("The Figma plugin: `dtwin plugin`").

## Type-safety notes

- `tsconfig.json` omits `"dom"` from `lib` on purpose — the plugin main thread has no browser
  globals, and `@figma/plugin-typings` ships its own narrow `console`/`fetch`/timers.
- The Figma globals (`figma`, `__html__`, `RGB`, …) are loaded via `"types": ["@figma/plugin-typings"]`
  with **no explicit `typeRoots`** — bundler module resolution then finds the scoped package. Don't
  switch this back to `typeRoots: ["./node_modules/@figma"]`: the TypeScript 7 native compiler no
  longer auto-includes packages found that way, so the globals would go missing (`Cannot find name
  'figma'`). Adding an explicit `typeRoots` alongside `types` also breaks it (`TS2688`).
- The serializer reads across the whole `SceneNode` union with `"x" in node` guards, with no `any`
  (the `lint:any` suite bans it); the **value-level**
  typing (Paint/Effect/text/variable shapes) lives in the helper modules, which is where the
  historical silent-drop bugs actually were.

## Progress & cancel

A whole-file (`allPages`) pull can run 10+ minutes, so every **exclusive** run — manual *and*
bridge-triggered — is bracketed by `serializeRun` (`src/state.ts`) and reports itself to `ui.html`.
Every bridge command is scheduled by `scheduleRun` there, from the run kind its contract declares
(`bridge/src/commands.ts` `runKind`): exclusive runs one at a time; scene reads (the selection, the
listings) wait on the same chain without being bracketed; identity reads (`ping`, `whoami`) answer at once.

| main → UI | when |
| --- | --- |
| `{type:"run-begin", runId, source:"ui"\|"bridge", label}` | the run actually starts executing (not when it was queued) |
| `{type:"progress", runId, phase:"pages"\|"assets"\|"design-system", source, label, page:{index,of,name,pageId}, nodes, assets}` | page boundaries + phase changes (unthrottled) and at most every ~250ms within a page |
| `{type:"run-end"}` | the run ended; `cancelled:true` when Cancel stopped it, `abandoned:true` when its bridge caller went away, `failed:true` when it threw anything else |
| `{type:"cancel-ack", accepted, label, runId}` | answer to a Cancel click (`accepted:false` = the run it named had already ended) |

| UI → main | |
| --- | --- |
| `{type:"cancel", runId}` | the Cancel button; `runId` is the one from the `run-begin` of the run on screen |

`source:"bridge"` is what lets a designer see that a CLI/MCP pull — and which command — is walking
their file, and stop it. Cancelling only **sets a flag**: an in-flight `exportAsync` cannot be
interrupted, so the walk aborts itself at its next safe point (between pages, between top-level
frames, at each per-node asset export) by throwing `progress.ts`'s cancellation error. That throw is
the guarantee no partial export is ever delivered as a complete one; on a bridge-triggered run it
rides out as `bridge-result.error` so the CLI/MCP **fails fast** instead of waiting out its timeout.
A Cancel stops only the run the window was showing when it was clicked: the click names that run, and one that
arrives after the run has ended is refused, even if the next export has already begun. The flag itself belongs
to the run, so one set too late to reach a safe point ends with it. How a run ended is said from its `run-end`,
never from the click. A **write** has no safe point to stop at, so the window shows its progress without a Cancel
button, and the write's own line (applied, refused, failed, put back) stays when it ends.

## Read options (opt-in)

`collectFull` / `collectSelection` / `collectNode` accept `{ css?, measurements?, pluginData?, motion?, sharedData?, fallbacks?, variantVisuals? }`:

- **`css`** — Figma's own computed CSS per node (`getCSSAsync`), the design-to-code oracle. One
  async call **per node**, so it stays opt-in for large/full exports — but it **auto-enables** for a
  single-node or small (≤60-node) selection (the "inspect one component" path), where the cost is
  negligible. An explicit `css: true`/`false` always wins over the auto-behavior.
- **`measurements`** — Dev-Mode measurement redlines for the current page (`getMeasurements`, sync).
- **`pluginData`** — own-scope `getPluginData` stamped on nodes (round-trip metadata).
- **`motion`** — motion/animation reads (timelines, manual keyframe tracks, animations, applied styles).
- **`sharedData`** — cross-plugin shared data (`getSharedPluginData`), notably **Tokens Studio** applied
  tokens — the semantic token layer on files without native Figma Variables.
- **`fallbacks`** — a 2x PNG render (`exportAsync` over the render bounds, so it covers `renderBox` when the node has one) of each visible node whose look code
  cannot draw (noise/glass/texture/shader effects, shader paints, progressive blurs, diamond gradients,
  linear-burn/dodge blends, text on a path — `bridge/src/fallback-risk.ts`), registered `{kind:"fallback"}` and
  pointed at by the node's `fallback`. A container flattened into one asset gets one when any visible descendant is such a node. The node keeps its children and fields. One render per such node.
- **`variantVisuals`** — walks each `COMPONENT_SET`'s variant children (design-system pull only) and
  attaches `entry.variants[]` with each variant's real `layout`/`fills`/`radius`/`tokens`/`css` — the
  master-component source of truth, not the set wrapper's own selection-chrome visuals. A standalone
  `COMPONENT` (not inside a set) gets the same walk and its tree attached as `entry.node` instead. One
  node walk per variant/component, so it's slower on large systems; off by default.

Image
`intrinsicSize` + original source bytes (`getImageByHash`) and parametric shape reads (ellipse
`arc`, star/polygon `shape`, `booleanOp`, a `TEXT_PATH`'s `textPath` curve, a `TRANSFORM_GROUP`'s repeat
`modifiers`) are always on. Every `INSTANCE` also emits `mainComponent`
(`{name,id,key,remote,setId,setKey,setName,variant}`) alongside the unchanged `component` name string —
the join key back to the component catalog — always on, no flag. Reachable from the bridge: MCP tool
args (`css`/`measurements`/`pluginData`/`motion`/`sharedData`/`fallbacks`/`variantVisuals`) and the `figma-pull`
CLI flags (`--css` / `--measurements` / `--plugin-data` / `--motion` / `--shared-data` / `--fallbacks` / `--variant-visuals`).

## The plugin window

- **Follows Figma's theme.** `showUI` passes `themeColors: true` and `ui.html` takes every color from
  Figma's `--figma-color-*` variables (the old light literals are only `var()` fallbacks).
- **Exporting by hand needs no setup.** The connection controls live in a collapsed **Connect to
  Claude Code (optional)** section; the pill in its header shows the state without opening it:
  `not set up` · `connecting…` · `connected` · `waiting` (the bridge went away — normal after a
  one-shot pull) · `not running` (every allowed port tried, nothing answered) · `token rejected`
  (red; the section opens itself and says to run `dtwin --show-token`) · `update dtwin` (red; the dtwin that
  answered is older than the handshake) · `not dtwin` (red; what answered could not prove it is your dtwin) · `not
  answering` (it took the connection but did not finish the handshake: a busy dtwin or another program; it is retried).
- **The bridge has to prove itself** (`src/bridge-auth.ts`, bundled into `ui.html` with the relay): the token is
  never sent, and until the bridge has shown it holds it too, no command runs and nothing about the file goes out.
- **How the window tells them apart:** a browser socket cannot read an HTTP 401, so the bridge closes a refused
  socket with code `4401`. After the bridge's challenge that is a wrong token; before it, a dtwin that does not
  know the handshake, most likely. The notice stays up while all three ports are still dialled in turn.
- `test/ui.test.ts` runs `ui.html`'s script (built in memory from the current sources) against a fake DOM +
  WebSocket and covers these states; `test/plugin-relay.test.ts` covers each relay translation on its own.


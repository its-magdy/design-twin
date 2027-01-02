# Design Twin — architecture

**Figma ↔ code on the free plan, verified.**

Every API and behavior below was verified against official Figma / Claude Code docs
(checked against those docs in a verification pass). Time-sensitive; re-verify if Figma changes plans/APIs.

## The core constraints (why the design is what it is)

- **REST is unusable on the free plan.** Free = a View/Collab seat; Tier 1 endpoints
  (`GET file`, `GET file nodes`, `GET images`) are capped at **~6/month**, and the cap follows the
  **file's** plan. Variables REST is Enterprise-only. → We never use REST while files are free.
- **The Plugin API is the free, unthrottled path.** It runs client-side in the open file, reads all
  variables/tokens + per-node bindings + components/variants + styles, and exports assets — no plan gate
  on reads (only *extended/inheritance* variable collections are Enterprise).
- **A plugin has two contexts** (verified, `how-plugins-run`):
  - `code.js` **main sandbox** — Figma scene access, **no network / no DOM**.
  - `ui.html` **iframe** — real browser (network, WebSocket), **no scene access**.
  → Any network (a bridge WebSocket) **must live in the UI iframe**, relaying to `code.js` via
  `postMessage`. This is the single load-bearing fact of the bridge design.

## Two front-ends, one bridge, one plugin

Not "CLI = read, MCP = write". The CLI is read-only; the MCP server is **read and write** — 15 of its
16 tools are reads (13 live `figma_*` reads that mirror the CLI, plus 2 `design_*` tools that read the
export on disk), and `figma_write` is the only write surface anywhere. What actually separates the two
is the calling convention, spelled out under the diagram.

```
                         CLI front-end: batch reads → files on disk  — optional (manual export needs no CLI)
  Figma (file open)
    code.js (Plugin API reads) ──postMessage──► ui.html [plugin window iframe, WS client]
                                                       │ ws://localhost:PORT
    figma-pull (CLI)  ── hosts WS server, requests export, writes files, exits ──►
          design/export/design-system.json (manifest) · design-system/{tokens,styles.paint,styles.text,
          styles.effect,styles.grid,styles.animation,components.local,components.library,hygiene}.json ·
          design-system/components/<name>__<id>.json (one per COMPONENT_SET or standalone COMPONENT,
          holding the node tree(s) stripped out of components.local.json's variantsFile/nodeFile pointer) ·
          pages/index.json · pages/<page>/index.json +
          pages/<page>/<name>__<id>.json (+ .vars.json / .assets.json for a single-screen pull) ·
          variables.json (the UNION across screens) · SCHEMA.md (scripting quick keys) · assets/
          each write runs under one lock (.write.lock) and merges into the indexes and variables.json already there
          (export-indexes.ts) — and NOTHING outside design/export/, so design/{target,codeconnect.local}.json,
            design/plan/, design/audit/ and design/verify/ survive a delete-and-re-pull
    Claude Code  ── runs `figma-pull` (Bash), then Reads files selectively ──►

    figma-pull --serve (daemon)  ── holds the WS server open; later invocations become thin
          clients over a unix socket and skip the plugin reconnect ──►

                         MCP front-end: interactive reads + the only WRITE path  — optional
  Claude Code ──MCP (stdio)──► figma-mcp [hosts persistent WS server] ⇄ ws ⇄ ui.html ⇄ code.js
          same reads as the CLI (inline, or to disk via writeToDisk:true) · figma_write (code → design,
          20 typed ops plus the server's own `seedTokens`, dryRun preview, refused in read-only Dev Mode
          and while "Allow edits" is off)
```

**The real split is not CLI-vs-MCP — it is "does the payload go through the context window".**
Both front-ends speak the *same* plugin commands (`figma-plugin/src/bridge.ts`) over the *same*
`createBridge()`, and both write through the *same* `write-out.ts`. What differs is the calling
convention and where the bytes land:
- **Bulk payloads → disk, always.** The CLI has always done this; the MCP export tools do it too via
  `writeToDisk: true`, which returns a compact index (counts + paths) instead of the tree. Inline MCP
  results are capped (25k tokens by default) and asset bytes are never returned inline at all, so for
  anything real this is not an optimisation but the only correct path.
- **Discovery reads → context, always.** `listPages`, `listChildren` and `listLibraries` (which design
  libraries the file draws on) are questions you ask *before* paying for anything, and all are bounded by
  construction. The default order is `listPages` → `listChildren` → a scoped export (`--node <id>` /
  `figma_export_url`; `--page <id>` / `figma_export_full({page:[…]})` for a whole page) — discover, then
  scope. `listLibraries` is a side step, never the default first one: the slowest read, asked to learn
  which library owns a token or before an `--as-library` pull. Two limits are inherent, not implementation gaps —
  Figma exposes **no API to enumerate a library's contents** (so component counts are usage-derived
  from *this* file), and libraries can be enabled **only through the Figma UI**, never via API (so
  every export is silently scoped to whatever was enabled when it ran). Both are reported in the
  result rather than left to look like failures; an empty library list is a normal outcome on a free
  plan or a file with nothing enabled. Reading libraries at all requires the manifest's
  `"permissions": ["teamlibrary"]`, so a plugin imported before that was added returns nothing.
- **Small structured reads → context.** `listPages` / `listChildren` / a single node are exactly what
  belongs inline, and MCP's advantage there is the calling convention: typed schemas, per-tool
  permission gating (`figma_write` is annotated `destructiveHint`), and no process spawn per call.
- **Writes → MCP only.** Many small dependent steps with handles and feedback. The CLI has no write
  surface.

**One bridge, shared.** Port 8787 has one owner. `dtwin serve`, `figma-mcp` and a one-shot command all publish the
bridge they own on the daemon socket (`daemon.ts`, the socket adapter: listen, takeover of a stale socket file,
handshake, signals — around one served session, `served-session.ts`, which owns the frames, the control commands,
forwarding, the idle shutdown and cancel-on-leave on a substitutable clock), and every later `dtwin` command or MCP server —
a second Claude Code session, say — routes through that socket instead of binding the port; an MCP
server re-resolves the owner per call, so it takes the bridge over when the owning session ends. An owning MCP server exits with its client unless others have used its socket, then idles out (`FIGMA_DAEMON_IDLE_MIN`).
A one-shot command shares its bridge for as long as it runs. When it ends, reads that other processes had in flight
are sent again on the next bridge, and a change to a file is waited for. A process that finds the port held and no
socket yet looks again for 3 seconds (`SHARE_WAIT_MS`), so two that start together end up on one bridge.
**Only within one version.** The owner says its dtwin version in `__ping` and `__status`; a process that finds another
version there (none at all from an owner older than 0.4.0) sends nothing through it and stops nothing: it fails with
what is running and the command that stops it (`staleness.ts` `holderVersionProblem`, raised in `bridge-holder.ts`),
and `dtwin doctor` shows the same. That is what a daemon or MCP server left running across an update looks like.
**Several bridges are used as one.** Two can still run, on two of the three ports: different `FIGMA_BRIDGE_PORT` values. Each file is connected to one of them, so `bridge/src/all-bridges.ts` puts the files of all of them behind
one `Upstream`, on the asking side only (it asks the other sockets for their status). A bridge on another port is used
only when it proves that it has the same token (`__prove` on its socket, `daemon-auth.ts` `peerProof`: an HMAC over a
nonce, the asker's half first); the settings' own port is shared as before. A request goes to the bridge its file is on,
one that names no file is refused when there are several, and the settle counts over all bridges.

**A request goes to the file it was meant for, or is refused.** Four things hold that up:
- Connection ids are drawn anew for every bridge (`server-core.ts` `newConnIds`), so an id never names another file.
- `bridge/src/bridge-memory.ts` keeps what a process has seen of each bridge. The files of one that ended count as
  missing until the same plugin instance is back, or for `LOST_FILE_MS`. A plugin that was opened again is a new instance:
  it counts as the lost file when it is the only new window, and that the only lost file, with the name, and this process
  looked at the bridge within the 5 seconds before it found it gone (`LOOKED_MS`). A process that holds a bridge and a
  session that uses one look at every bridge each 2 s, idle or not (`bridge-holder.ts` `watch`); a look counts as no use
  of a bridge, and an older one, which would count it, is not looked at again once it is known. Without an answer for
  longer (the session or the bridge was suspended, or the bridge is an older one) another file with the name may have
  been opened unseen, so the lost one stays in doubt. The limit that is
  left: another file with that name, first seen after that last look and before the lost window is back, is taken for it.
  An id whose connection ended is followed to the same plugin instance and to nothing else.
- While a file is missing, or a bridge is silent or too old to prove its token, a request that could mean one of those
  files is refused (`all-bridges.ts`). A bridge known to have another token is only named: no window can log in to both.
  On Windows the token names the pipe, so such a bridge is not found at all, and one that is too old for the proof has
  already given it in the handshake.
  What is resolved is sent by connection id, with what the caller
  asked for beside it (`asked`).
- The process that holds a bridge checks requests from others against its own memory (`guardServed`), so an older command,
  or one that has just started, is refused too.

A bridge's socket is also written down beside the saved token (`bridge/src/bridge-record.ts`), for a process whose
`TMPDIR` or `XDG_RUNTIME_DIR` differs. The record also names the process: a bridge that is suspended refuses connections
once its queue is full, as the socket of a crashed one does, and only the first counts as "not answering".
`writeToDisk` remains the in-session way to get files.
Those rules live in one module, `bridge/src/bridge-holder.ts`: each front-end picks a lifetime (one-shot CLI
command, `serve`, an MCP session) and turns its own events into "release" or "the client left"; the holder
probes or binds, publishes, watches whether anyone else used the socket, and lets go exactly once. What it
works from — port, effective token and its source, payload cap, idle window — is read once at the entry
(`bridge/src/settings.ts`) and passed in; no bridge module reads them at load. `dtwin doctor` uses the holder's
read-only side (`bridge/src/bridge-observer.ts`): the daemon at the settings' address, else what holds the port,
else a probe bridge of its own for the wait, shared like a one-shot command's — no token commit, no plugin refresh. It finds the daemon
and binds through the holder's own `daemonSide` and `openBridge`, so the two cannot drift (a port taken between the
check and the probe is the probe's error, never an exit). Doctor only words what it says.
Neither front-end nor the daemon orders requests: which commands may run alongside which is declared once
per command (`bridge/src/commands.ts` `runKind` — exclusive, scene read, identity read) and enforced by the
plugin's run scheduler (`figma-plugin/src/state.ts` `scheduleRun`) for every caller, the plugin window's
own buttons included.

**But MANY plugins at once — one per open Figma file.** `server-core.ts` keeps a registry of
connections (`clients`, keyed by a server-minted `connId`) rather than a single socket, so a design
file and the library it draws on are both connected and separately addressable. Both front-ends reach
them through one route (`bridge/src/route.ts`) over two adapters — the bridge this process holds, or the
daemon socket of the process that does — and the route owns the rules: the routing target (`--client` /
`client`), the connect window (a named file waits up to `NAMED_CLIENT_WAIT_MS`), the stall check (a
one-shot CLI bridge only), and where `listClients` / the socket stats come from. Which file a target names
(none, one, or several) is one pure decision (`bridge/src/presence.ts`) that routing, `figma_status`, the
clients listing and doctor all use, and the next step each prints (run the plugin, pick a client, paste the
token) is one sentence in `bridge/src/hints.ts`. Once a command is sent, how it
settles — its budget (re-armed by the request's own `start`), the stall check, a cancel when this side gives up,
a reply only from the connection it went to, a closing connection failing its own — is one module the socket
handlers feed events to (`bridge/src/pending-requests.ts`), on a substitutable clock (`bridge/src/clock.ts`). What a read SENDS is one
pure step above the route (`bridge/src/read-plan.ts`): a scope (a node, the selection, pages, the design
system, a library, a screenshot) and its read options become the command, its arguments and its time budget
— or the options that scope does not take, as each `read-opts.ts` row declares — for both front-ends. One
module runs that plan (`bridge/src/read-run.ts`): through the route to the file named, its progress ticks relayed
(`queued` said once), cancellable, its request and write timed, and its reply stamped with the file that answered
before the writer — the one `writeAny`, for both front-ends — ever sees it. How the MCP server hands a read BACK is another pure step
(`bridge/src/delivery.ts`): inline when it fits the client's limit, written when asked, written on its own
(an implicit spill, keeping `<file>.prev` copies) when it does not fit, refused when `writeToDisk:false`
forbids that — and the note, worded from the change report `writeAny` returns for a spill (the `.prev`
files it kept, the layer files it replaced, the earlier `.prev` files still on disk). A screen's default inline
answer is its outline (`bridge/src/outline.ts`, one module with one function): one line per node, repeated styles
hoisted, falling back from full to layout to a section list by the same limit. Its field table covers every IR field,
so anything a level leaves out is counted in the answer rather than lost. The CLI's `dtwin outline` prints the same view.
Every other answer, and every error, leaves the MCP server through one more step (`bridge/src/fit-reply.ts`, run by the
server's one `tools/call` handler so no tool can go round it): one over the same limit is saved whole under `<export>/replies/`
and comes back as valid JSON with its lists shortened, what was left out counted, and that file named.

This replaced a single-socket rule that terminated the incumbent on every new connection. That rule
did not merely limit you to one file — it was actively unstable: the displaced plugin's
auto-reconnect immediately stole the bridge back, and two open files ping-ponged the connection
indefinitely (observed live, which is how the bug was found). Admitting both connections removes the
contention rather than arbitrating it.

Design decisions worth not re-litigating:

- **The routing key is ours, not the plugin's.** `figma.fileKey` is gated to private plugins with
  `enablePrivatePluginApi` (undefined for an ordinary local import — `--whoami` reports which case you
  are in) and `figma.root.name` is human-editable and shared by duplicated files. Both are *recorded*
  and usable as an address, but the key is always the server-minted `connId`.
- **Discovery, not typed channel names.** `--list-clients` / `figma_list_clients` enumerate; you then
  address by id — the Chrome DevTools Protocol `Target.getTargets` → `sessionId` shape. Other Figma
  bridges use user-typed channel strings, which have no server-side uniqueness and misroute silently
  on a typo or a duplicate.
- **Identity is re-derived, never resumed.** The plugin sends `hello` on connect, on every
  reconnect, and when the file is renamed or another page is opened while connected (its main thread compares
  both names once a second, because Figma has no rename event it can use). There is no session token to persist, so a runtime Figma tore down and re-ran comes back
  correctly labelled by construction.
- **Ambiguity is refused, not guessed.** An unaddressed command with several files connected errors
  and lists them (the `adb` "more than one device" call). A wrong-file export is indistinguishable
  from a correct one, so guessing is the one unrecoverable failure here.
- **Not one port per file.** `devAllowedDomains` pins each port literally — the only wildcard syntax is for
  subdomains (`*.example.com`) or fully-open `*`, never ports. The manifest lists three (8787–8789, below), and
  every plugin window walks all three and stays on whichever bridge answers, so a port cannot pick a file.
  One bridge that admits every file and routes by `connId` can.
- **Output.** `write-out.ts` resolves `outDir` from an argument or `FIGMA_EXPORT_DIR`, so give each
  connected file its own directory and their exports never collide.
- **Isolation.** Pending requests record their `connId`, so one file closing its plugin window fails
  only its own in-flight work — never a long export running in another file.

## Verified mechanism details (build to these)

- **UI iframe holds the socket.** `figma.showUI(__html__, { width: 360, height: 380 })` (`main.ts`) — a
  VISIBLE window, because the manual export buttons and the bridge-token field live in it. The
  API also supports `{ visible: false }` for a headless plugin (the iframe still runs and still holds
  a socket without a window), and `figma.ui.show()` reveals one started hidden — but this plugin does
  not use either. A visible window is what makes bridge state (and any control that needs a click)
  reachable at all; `figma.notify()` is the headless alternative if that ever changes.
- **Messaging:** main→UI `figma.ui.postMessage(msg)` / UI receives `onmessage → e.data.pluginMessage`;
  UI→main `parent.postMessage({ pluginMessage }, '*')` / main receives `figma.ui.onmessage`.
  Payloads must be serializable (objects, strings, `Uint8Array` ok; no functions).
- **Iframe has `null` origin** → the local CLI/MCP server must send `Access-Control-Allow-Origin: *`
  for any HTTP; for WebSocket, origin **cannot** authenticate — the plugin sends `null`, but so does a
  sandboxed attacker iframe (`<iframe sandbox="allow-scripts">`) on any site the user visits. The bridge
  therefore requires a **shared token**, keeping the Origin/Host checks (at the HTTP upgrade) only as
  defense-in-depth. The token is not in the URL (Figma's console logs every failed dial's URL) and not in any
  frame: both sides prove they hold it (`bridge/src/plugin-frames.ts`, and Security posture below). Until then
  the socket is unregistered (nothing routed to it, nothing else it sends read). One older handshake is still
  accepted, until 0.5.0: the token as the first frame (plugins from 0.2.0 to 0.3.1). A token presented that way is compared as SHA-256 digests through `timingSafeEqual`: hashing first
  makes both sides a fixed 32 bytes, so unlike a raw compare guarded by a length check, neither the
  token's content nor its **length** leaks through timing.
- **No documented payload-size cap** on `postMessage`. Nothing is chunked: each response reaches the bridge
  as one WebSocket frame, and the bridge caps a frame at `FIGMA_BRIDGE_MAX_PAYLOAD_MB` (default 128 MB).
  Chunking would be the remedy for a file that outgrows it. The window (`ui.html`) reconnects on its own
  when the socket drops.
- **Network manifest:** `ws`/`wss` and `http(s)://localhost[:PORT]` are permitted in
  `networkAccess.allowedDomains` — **including for a published plugin**, which is what makes the bridge
  survive Community distribution. Figma's docs require a `reasoning` string precisely *because*
  `allowedDomains` may name a local server ("`reasoning` is required if … your `allowedDomains` list
  includes local or development servers"); a published counterexample is Grab's Talk to Figma MCP
  plugin, which ships `ws://localhost:3055` in production `allowedDomains`.
  Match patterns take **no port wildcard**, so every reachable port must be listed literally: we declare
  `ws://localhost:{8787,8788,8789}` and the plugin walks all three. Adding a fourth needs a new
  published version, which is why `FIGMA_BRIDGE_PORT` is validated against that set
  (`bridge/src/ports.ts` `ALLOWED_PORTS`) instead of accepting any number.
- **Whole-document read (dynamic-page, required for new plugins):** `documentAccess: "dynamic-page"`;
  call `figma.loadAllPagesAsync()` before traversing other pages; `findAllWithCriteria` needs pages loaded.
  Under dynamic-page **all reads are async** — use `getMainComponentAsync`, `getLocalPaintStylesAsync`,
  `getStyleByIdAsync`, `getVariableByIdAsync`, etc. (sync forms throw).

- **Library data from a CONSUMING file is descriptors only:** `figma.teamLibrary
  .getAvailableLibraryVariableCollectionsAsync()` returns collections (with `libraryName`), and
  `getVariablesInLibraryCollectionAsync(key)` returns `name`/`key`/`resolvedType` — **no values, no
  modes**. There is no team-library API for components or styles at all. This is why `--list-libraries`
  can only report counts, and why component counts there are usage-derived.
- **Full library values come from running INSIDE the library file** (`--as-library`): every object is
  then local, so `getLocalVariablesAsync` / `getLocal*StylesAsync` / a `COMPONENT|COMPONENT_SET` walk
  return the complete catalog with full per-mode values — no extra permission, no paid plan, no import.
- **`importVariableByKeyAsync` is a WRITE and is deliberately unused.** It would resolve library values
  from a consuming file, but the `import*ByKeyAsync` family **materialises into the current document**
  (the typings state exactly that of its sibling `importShaderAsync`, "mirrors `importComponentByKeyAsync`"),
  which is why those calls fail in read-only/Dev Mode. Using it in the read plane would subscribe the
  user's file to hundreds of variables as a side effect of a "pull". It also reports
  `scopes: ['ALL_SCOPES']` regardless of real scope (known, unfixed Figma bug) and returns the *local*
  variable when called inside the library file itself. The library-file path avoids all three.
- **`getPublishStatusAsync()` → `UNPUBLISHED | CURRENT | CHANGED`** on components, styles, variables and
  variable collections. Only meaningful **inside the library file**: from a consuming file or a branch
  Figma answers `UNPUBLISHED` for everything, so the field is emitted in `--as-library` mode only rather
  than shipped as a confident wrong answer. There is no API to list what the last *published snapshot*
  contained, so it describes local objects' relationship to the library, never a diff of what consumers see.

## Verified extraction API surface (what the plugin reads)

- **Variables/tokens:** `getLocalVariablesAsync`, `getLocalVariableCollectionsAsync`,
  `getVariableByIdAsync`. Per-node bindings via `node.boundVariables` (`fills/strokes/effects/layoutGrids`
  are alias **arrays**; scalar props are single aliases) → resolve to `.name`. `valuesByMode` **does not
  resolve aliases** and is keyed by opaque `modeId` → resolve alias targets + re-key by mode name
  (or use `resolveForConsumer(node)`). Types: COLOR/FLOAT/STRING/BOOLEAN.
- **Components/variants/states:** `componentSet.componentPropertyDefinitions` → for each `type:"VARIANT"`,
  `variantOptions` is the list of states. Instance: `getMainComponentAsync()` + `componentProperties`
  (strip `#id` suffix on BOOLEAN/TEXT/INSTANCE_SWAP keys; VARIANT keys are plain). `variantGroupProperties`
  / `variantProperties` are deprecated. `description` / `documentationLinks` available.
- **Styles (pre-Variables tokens):** system-level `getLocalPaintStylesAsync` / `…TextStylesAsync` /
  `…EffectStylesAsync` / `…GridStylesAsync`; per-node `fillStyleId`/`strokeStyleId`/`effectStyleId`/
  `textStyleId` (guard `figma.mixed`) → `getStyleByIdAsync` → `.name`.
- **Layout:** `layoutMode` ∈ `NONE|HORIZONTAL|VERTICAL|`**`GRID`** (GRID is a 4th value — handle it);
  `primaryAxisAlignItems`/`counterAxisAlignItems`, `itemSpacing`, padding, `layoutWrap`,
  `layoutSizingHorizontal/Vertical` ∈ `FIXED|HUG|FILL`. Absolute (`NONE`) → flag, let the agent infer flow.
- **Paint/stroke/effects:** `fills`/`strokes` (`figma.mixed`-prone), `strokeWeight`/`strokeAlign`/
  `dashPattern`, `cornerRadius` (+ per-corner), `effects` (DROP/INNER_SHADOW, blur; union has grown —
  read defensively), `blendMode`, `opacity`. `SolidPaint.color` is RGB; alpha is separate `opacity`.
- **Text:** `characters`, `fontName`, `fontSize`, `lineHeight` (AUTO has no `value`), `letterSpacing`,
  `textCase`, `textDecoration`, `textAlign*`; `getStyledTextSegments(fields)` for mixed runs. All
  `figma.mixed`-prone — guard before use.
- **Assets:** `exportAsync` — use **`SVG_STRING`** (returns a string) for vectors, `PNG` (Uint8Array) for
  images; `constraint {type:"SCALE",value:2}`. (Plain `"SVG"` is not documented on the export page.)
  PNG bytes are **base64-encoded for transport** (a JSON int-array is ~3.5–4x larger); SVGs travel as strings.
  Container nodes are only flattened to a single SVG when genuinely icon-like (name match **and** ≤96px
  **and** no text descendant) — `exportAsync` flattens the whole subtree, so this preserves real components.
  Symmetrically, a node with an **image fill** is only rasterized to a PNG when it has **no children**; an
  image-*backed* container (a hero/cover/banner with text + buttons over a background image) keeps its
  structure and recurses instead — the image itself survives in `fills`, so no overlaid content is lost.

## What the IR carries (on top of the surface above)

The field-by-field reference is `claude-plugin/skills/build-screen/references/ir-fields.md`; this section
records the design decisions behind it. Every read is guarded by `in` / `figma.mixed`.

- **Interactions:** `node.reactions` → `{trigger, actions:[{navigation, destination, transition}]}`.
  `transition` carries the full free-API motion surface: `matchLayers` (smart-animate) and the exact easing
  curve (`cubicBezier {x1,y1,x2,y2}` or `spring {mass,stiffness,damping,initialVelocity}`). Prototype actions
  include `SET_VARIABLE`/`SET_VARIABLE_MODE`/`CONDITIONAL` (recursive)/`UPDATE_MEDIA_RUNTIME`, carry-over
  flags and overlay settings (`figma-plugin/src/prototype.ts`, `serializeAction`). Animation timelines are
  read only with the opt-in `--motion` flag (`figma-plugin/src/motion.ts`).
- **Responsive/scroll:** `clip`, `scroll`, `pin` (constraints), `sizeLimits`, `grow`, `absolute`, and
  `fixedChildren` (sticky headers/footers). A non-auto-layout frame with `inferredAutoLayout` becomes flex
  intent (`layout.inferred:true`) instead of raw coordinates.
- **Geometry:** `box`/`renderBox` are the resolved pixel bounds (`box.x/y` is omitted under auto-layout/grid
  parents); `rotation`, `skew` (decomposed from `relativeTransform`), `arc` (ellipse arcs/donuts),
  `shape {points,innerRadius}` (stars/polygons), `booleanOp`, `textPath` (a `TEXT_PATH`'s curve and start
  point), `modifiers` (a `TRANSFORM_GROUP`'s repeats), and the Figma-beta 3D reads `transformOrigin`,
  `transform3d` and `scene3d` (`figma-plugin/src/transform3d.ts`, each only when not Figma's default); `TABLE` cells are reached through `cellAt()`
  because tables have no `children`.
- **Paint:** gradient stops, image `scaleMode`/filters/`intrinsicSize`, pattern paints, per-side stroke
  `weights`, per-corner `radius`, `blendMode`, `isMask`, and `stroke.variableWidth` for tapered strokes.
- **Text:** mixed runs from `getStyledTextSegments` → `runs[]` (per-run `href`/`list`, style ids, OpenType
  features), unit-aware `lineHeight`/`letterSpacing`, `fontName.style` verbatim, paragraph spacing,
  `leadingTrim`, `textWrap` (`BALANCE`/`PRETTY`; `AUTO` is skipped), and a `missingFont` flag (plus a
  warning) when a font is substituted. Figma keeps a text's old paint in the node's `fills` once a plugin has
  recoloured every part on its own, so a text's layer-level paint, its variable and its style come from the segments when the two
  disagree (`text-paint.ts`); a `patchWhere` rule, a re-send's check for hand edits and a review card's old value read them the same way.
- **Effects:** the full ordered `effects[]`, type-discriminated (a background blur is not a layer blur),
  including noise/glass/texture fields and progressive-blur offsets (Vectors `{x,y}`).
- **Variables and tokens:** `tier` (primitive/semantic), `scopes`, `codeSyntax {WEB,ANDROID,iOS}`, `remote`,
  `hiddenFromPublishing`, a durable `key`, and `defaultModeId` per collection; COLOR values are folded to hex
  so alpha survives. Bindings are resolved beyond node level: text runs (`runs[].tokens`), effects, gradient
  stops and paints, so they do not degrade to literals. Theme pins: per node `variableModes` (explicit pins,
  `{collectionName: modeName}`); at the export root `resolvedModes` (the effective modes inherited from any
  ancestor, including the page, for multi-mode collections only), which a single-node export needs when the
  theme is pinned above it. Beside it the root of a single-node or selection export has `parent`, the layer that
  holds it (`{id, type, name}`, `space`, `auto` with `index`, `faded`), which is how `design-diff` tells a move on the canvas
  from a move inside a frame that was not pulled. `inferredTokens` (value-coincidence matching) does not exist.
- **Components:** the catalog keeps the real `#uid` prop `key`, `type`, `default`, `options`, `description`,
  INSTANCE_SWAP/SLOT `preferredValues`, the component `key`, `documentationLinks`, the node `id` (which lets
  `dtwin seed` map Code Connect node-ids to names) and `visuals` (the component/variant node's own
  fills/strokes/effects/radius/opacity/blendMode, plain synchronous getters, so always on). Components DEFINED
  in the file only; `remote:true` entries need `--as-library` on the source file. Per node: `propRefs` (which
  prop drives a layer), instance `overrides` (direct `overriddenFields`, capped at 100), `detachedFrom`,
  `exposedInstances`. Every `INSTANCE` also emits `mainComponent {name,id,key,remote,setId,setKey,setName,
  variant}` beside the `component` name string, the join key back to `components.local.json` /
  `components.library.json`. An instance scaled with the K tool also carries `scaleFactor` (every value under it is
  already multiplied by it).
- **`--variant-visuals` (opt-in):** a `COMPONENT_SET` wrapper's own paint is Figma's selection chrome, not a
  design value, so the flag walks each set's variants and attaches `entry.variants[]` with each variant's real
  layout/fills/radius/tokens/css (through the node `serialize()`, injected as a parameter to avoid an import
  cycle; depth-capped, assets skipped, one `try/catch` per variant). A standalone `COMPONENT` gets `entry.node`
  instead. `bridge/src/design-system-layout.ts` moves those node trees into
  `design-system/components/<name>__<id>.json` and leaves a `variantsFile` / `nodeFile` pointer in the slim
  `components.local.json`; `design-to-code/get-component.ts` follows the pointer. Neither `drift-lint.ts` nor
  `map-bootstrap.ts` reads the detail files. Flag off, the catalog is unchanged.
- **Assets and renders:** vector/image export rules are under **Assets** above. Invisible or zero-area vectors
  and zero-area icon frames are skipped before `exportAsync` and counted as `assetsSkippedInvisible`, not
  failures, and `--no-assets` asks this first too, so both pulls walk into the same layers. Figma gives no
  SVG for a layer at 0% opacity (its own or a parent's), so `--no-assets` also walks into an icon frame there.
  A vector there keeps its outlines as `geometry` and is counted in `assetsGeometryFaded`: expected, said in an
  info line, and kept out of `assetsGeometry` and its warning.
  A genuine export failure falls back to `geometry {fills,strokes,w,h}` from `fillGeometry`/`strokeGeometry` (not
  `vectorPaths`, which Figma documents as incomplete); `isAsset` is OR'd into the icon heuristic. Image
  source bytes are exported once per hash (asset `kind:"source"`), and the image-fill PNG export uses
  `useAbsoluteBounds:true` so overhang is not clipped. `collectReference()` renders each top-level frame to a
  PNG (longest side capped near 2048px) as an asset `{kind:"reference"}` plus a `reference` path, because
  structural JSON is not ground truth.
- **On-demand screenshot** (`collectScreenshot()`, bridge command `screenshot`, CLI `--screenshot <id>`, MCP
  `figma_screenshot`): the same render for ONE node by id, skipping `serialize()` and the asset walk. It
  exists for visual validation of one component in a dense screen, where the whole-frame reference is too
  zoomed out; it is deliberately not a bulk pass, which would pay the O(nodes) cost `--no-assets` avoids.
- **Opt-in readers:** `css` (Figma's `getCSSAsync`, automatic when the exported subtree (a single node or a
  one-node selection) is at most 60 nodes; an explicit `css:false` wins), `measurements`, `pluginData`, `motion`, `sharedData` (cross-plugin
  `getSharedPluginData`, which surfaces Tokens Studio applied tokens as `sharedData.tokens.{prop}`),
  `fallbacks` (a 2x PNG `{kind:"fallback"}` of each visible node whose look code cannot draw, by the rule in
  `bridge/src/fallback-risk.ts`, pointed at by the node's `fallback`; the node keeps its children) and
  `variantVisuals`, all registered in `bridge/src/read-opts.ts`. The Tokens Studio document-level
  `values`/`themes` blob (compressed and chunked) is not decoded.
- **Handoff and file facts:** dev resources (`getDevResourcesAsync`, batched once per root), annotations
  (with `categoryId` and its `category` label, read once per run), export settings, `documentColorProfile`, per-page `layersDoc.pageSettings`
  (the canvas background when bound to a variable or not a light default, and every prototype background but the unset one, black at 0%; `#1e1e1e`, where a file made in Figma's dark
  theme starts, is listed because Figma reports a page set to it the same way; a screen pulled alone carries its page's in its own `pageSettings`), and index entries carry `nodes`/`bytes` so a consumer knows a layer file's size before
  opening it.
- **Diagnostics:** every export doc carries a `manifest` (`nodes`/`skipped`/`truncated`/`unreadable`/
  `assetsFailed`/`warnings[]`), so truncation is never silent; warnings aggregate by kind (one line with up to 10 example
  refs). A layer Figma throws on costs itself, not the pull: a stub marked `unreadable` (Figma's error) stays in the
  tree, and an instance of a component set with errors keeps everything but its `props` (`propsUnreadable`). A cancel is
  rethrown, never kept as a stub. Every reader of the tree asks `bridge/src/unreadable.ts`, so a partial export never
  passes as a whole one: the audit blocks, a diff does not call the layer changed, and verify stays incomplete. The design system carries a `hygiene[]` list (ALL_SCOPES, semantic-holds-raw, broken alias,
  variant explosion above 30, unnamed/duplicate components).
- **Deliberately not read:** `gradientHandlePositions` (REST-only), a `SET_STATE` action (does not exist),
  `variantGroupProperties` (deprecated for `componentPropertyDefinitions`), `prototypeDevice` (REST-only,
  absent from the Plugin API), frame `guides` (authoring aid with no rendered effect).
- **Code Connect** (node → codebase component plus prop transforms) needs a paid Dev or Full seat on Figma's side
  (Professional, Organization or Enterprise); it is
  replicated locally in `design-to-code/` (DTCG token emitter, a validated and drift-checked
  `design/codeconnect.local.json` map, a bootstrapper). See `design-to-code/README.md` and
  `docs/design-to-code-spec.md`; validate on real data via the Layer C checklist in `TESTING.md`.

## Claude Code integration (verified)

- **MCP transports:** stdio (default, recommended here), http/streamable-http, sse (deprecated), and
  **ws** (via `.mcp.json` / `claude mcp add-json` only). Our MCP server exposes **stdio** to Claude Code
  and keeps the WebSocket-to-plugin internal.
- **`.mcp.json`** (project scope, committable): `{ "mcpServers": { "designtwin": { "type":"stdio",
  "command":"/abs/path/to/bun", "args":["--no-install","--no-env-file","/abs/path/to/bridge/src/figma-mcp.ts"] } } }`
  (what `dtwin init --mcp` writes: the `bun` that ran it, by absolute path, and the TypeScript entry — there is no
  build) — registered in the project you point the bridge at, never in this repo. `--no-install` / `--no-env-file`
  keep that project's `.env` and its missing packages out of the server: Bun would otherwise load the one into
  `process.env` and auto-install the other from the registry.
- **Permissions:** MCP tools are `mcp__<server>__<tool>`; pre-approve via `permissions.allow`
  (`"mcp__designtwin__*"`). CLI: allowlist `"Bash(dtwin:*)"`.
- **Skill vs MCP:** the skills **orchestrate** — `audit-design` reviews the export before code
  (`design-to-code/audit.ts` does the deterministic checks; the skill adds engineer judgment and
  designer questions), `build-screen` gates on that audit → maps → builds → verifies by rendering;
  MCP/CLI **provide the data**. Complementary. The audit is offline-only (reads `design/`), like
  drift-lint. The write direction has its own skill, `design-in-figma`: the route per job (a tree spec composed from
  the file's components and variables, a copy with its differences, a patch by id, a source edit, a captured page landed by
  `treeFile`), the dry-run rule,
  and the grammar under `references/`: `grammar.md` for every write and one file per topic, each read only when the job
  needs it. So `figma_write`'s own description is only the op names with a line each, the dry-run rule and a pointer to
  the grammar, and a session
  that never writes never loads the grammar.

## Reuse posture — Figma's skills & knowledge

**Reuse the knowledge, not the skills.** Figma's official skills (`figma/mcp-server-guide`:
`figma-use`, `figma-design-to-code`, `figma-generate-design`, `figma-swiftui`, `figma-implement-motion`, …)
are all wired to the **metered/paid MCP tools** (`get_design_context`, `use_figma`, …) — the exact plane
this repo avoids — so they don't *run* in a free Plugin-API pipeline. They also carry **no OSI license**
(Figma Developer Terms, Beta) → **do not vendor their files**; read them, then **re-express** the ideas in
our own `code.js` / `profiles/*.md` / skills. Our `build-screen` skill stays the orchestrator.

- **Knowledge worth lifting (re-authored):** the Plugin-API gotchas (systematic `=== figma.mixed` guards,
  async-under-dynamic-page, `findAllWithCriteria` perf), `variable.codeSyntax {WEB,ANDROID,iOS}` for free
  per-platform token names, the Code-Connect data model (property `#uid` key + type + `defaultValue` +
  `componentPropertyReferences`) for a richer `components.json`, and the `figma-swiftui` structural rules
  (recognize `List`/`NavigationStack`/`TabView`; HIG semantic colors → dark mode; SF Symbols by name).
- **Typings:** ✅ pulled from **npm `@figma/plugin-typings`** (properly licensed, ^1.143.0) — not the
  unlicensed vendored copy in mcp-server-guide. The plugin source is TypeScript checked against it, so there is
  no hand-maintained API list.
- **Community skills (third-party, MIT/CC0):** `export-tokens-figma`, `design-react-api`, the a11y set
  (`lint-design-figma`, `apca-compliance-figma`) — vendorable *with attribution*, applied to our JSON export.
- **Free advantage the paid tools lack:** `node.reactions` (prototype interactions) reads free via the
  Plugin API; `get_motion_context` cannot read it at all. The interaction/UX layer is ours to extract.

## Build order

1. ✅ **Exporter plugin** (done) — full design system + all layers + assets, loopback-only
   `allowedDomains`, read-only, no internet. Manual file handoff. **This is enough to start.** Authored in
   **TypeScript** (`figma-plugin/src/*.ts`, typed against `@figma/plugin-typings`) and bundled to
   `code.js` via esbuild; its window `ui.html` is built from `ui.template.html` with the bridge relay
   (`src/relay.ts`, typed against `bridge/src/plugin-frames.ts`) bundled in. Both are committed so import
   stays zero-build. `tsc --noEmit`
   is the first test gate. See `figma-plugin/README.md`.
2. ✅ **`dtwin` CLI** (done, optional) — the plugin's UI iframe is the WS client
   (`allowedDomains: ["ws://localhost:PORT"]`); the CLI hosts an ephemeral WS server, pulls, writes
   the same files, exits. Removes the manual click. No MCP. Published to npm as `@design-twin/dtwin`
   (`bun add -g @design-twin/dtwin`, or `brew install its-magdy/tap/dtwin`; or from a clone: `bun install`, then
   `bun link` in `bridge/`, or run `bun bridge/src/figma-pull.ts`); it runs as TypeScript on Bun (≥ 1.4.2), with no build step;
   `bridge/src/figma-pull.ts` is its entry point. npm's `files` cannot reach outside `bridge/`, so `prepack`
   (`bridge/pack.ts`) copies in the two things the package needs from beside it: the built Figma plugin
   (`figma-plugin/`) and the self-contained design-to-code bundles the MCP server's two `design_*` tools load
   (`layer/`, from `claude-plugin/scripts/`). bridge/src itself still imports nothing from design-to-code. `dtwin plugin install` copies that plugin to a
   per-user folder that never moves (`bridge/src/plugin-install.ts`), so Figma imports it once and every later dtwin
   refreshes it in place. `dtwin init` sets a consumer project up in one command.
3. ✅ **`dtwin mcp` server** (done, opt-in only) — stdio↔Claude Code, persistent WS↔plugin. The
   interactive front-end: the same reads as the CLI as typed tools, plus `figma_write`, the only
   code→design path. Kept a separate process so the write surface never touches the CLI's read path.
   Writes are still a small fixed set of safe ops with a `dryRun` preview, not a general authoring API, and
   the plugin applies none of them until the designer ticks **Allow edits** in its window (see Security posture).
   A batch is checked whole and put back on failure as far as it can be (`figma-plugin/src/writes.ts`): every op is
   resolved against the file before the first runs, each op that changes the file returns a `Change` that can put it
   back (`write-batch.ts`), and a failure partway puts those back, newest first, then the layers the batch moved beside
   what it set (`around.ts`). That is best effort: when the designer
   turns Allow edits off mid-batch nothing is put back (the plugin changes nothing more, not even to undo its own
   work), a restore can stop partway or fail for one change, a library item imported for the batch stays, and deletes
   run last since a deleted node cannot be restored. `applied` lists the changes not put back and the deletes already run, not the imported library
   items (a batch that fails while importing has an empty `applied`). One batch is one
   Cmd-Z step (`commitUndo` before and after), except that Figma ends a step at each component property declared,
   edited or deleted (the call included); the batch still runs in op order, and the reply's `undoSteps` / `undoNote`
   say how many presses take it back (a new component still being built when a step ended is left hidden).
   The op table (`bridge/src/commands.ts` `WRITE_OPS`, 20 ops) is read by all three places a write is checked —
   the dry run, the plugin's wire check and `applyWrites` — and each spec shape has one pure check module the plugin
   bundle imports too: `createTree`'s tree spec (`tree-spec.ts`, with `tree-check.ts`; rows and fragments expanded
   first by `tree-expand.ts`; where it lands, `place-spec.ts`), `patch` (`patch-spec.ts`), `setVariable` / `setStyle` (`source-spec.ts`),
   `createVariables` / `createStyles` (`create-spec.ts`), the prototype ops `setReactions` / `setFlowStart` /
   `clearFlowStart` (`reaction-spec.ts`), `patchWhere`'s rule (`rule-spec.ts`), `replaceWithInstance` (`swap-spec.ts`), `annotate`'s text (`annotation-spec.ts`). What only the file can answer (names, fonts, pages and
   sections, a node's kind, a prototype's destinations) is resolved by the plugin before the first op runs (`tree-refs.ts`, `places.ts`, `patch.ts`,
   `sources.ts`, `creates.ts`, `reactions.ts`); a page or section a `createTree` asks to make is planned then, once for the batch, and
   made by the first op landing there, as a change the batch puts back on a failure.
   The create tables come first in a batch and run first: what they will make is the batch's plan
   (`figma-plugin/src/batch-plan.ts`), so a later op's name for a new variable or text style resolves, like an import,
   once they have run. A `createTree` root of type COMPONENT or COMPONENT_SET makes a local component
   (`component-spec.ts`; a set's variant table expanded by `tree-expand.ts`), built and updated by
   `figma-plugin/src/component-build.ts`: its name is its key, so the one local component of that name a write made is
   updated in place through the keyed re-send (`keyed.ts`), its property definitions and layer wiring brought to the
   spec; a spec cannot use a component the same batch makes. A spec given as `treeFile` is read by the MCP server
   (`spec-file.ts`) and never reaches the plugin as a path; so is a `seedTokens` op's token file (`seed-file.ts`,
   mapped by `token-seed.ts`), which becomes the create tables in its place, so the plugin sees only those. A page of
   an existing app reaches Figma through that path: `design-to-code/capture-page.ts` (shipped as
   `claude-plugin/scripts/capture-page.js`) renders it in the project's Playwright like the verify probe (the same
   resolution and launch, `probe-browser.ts`; the same init script and reader, `measureElements`, plus a walker of its
   own for layout facts, `probe-capture.ts`), converts it with the pure `capture-spec.ts` and writes the spec and its
   images to disk — files only, never a write; the agent lands them with `treeFile` ops. Those ops carry `bind: true`:
   before the batch resolves, the plugin binds the spec's raw values to the file's variables and text styles where
   exactly one equals them (`figma-plugin/src/bind.ts` gathers the file's and the batch's, the pure
   `bridge/src/bind-values.ts` decides), so the bound names then resolve like any; and an element the component map
   names is captured as an instance, the map read in the write direction (`design-to-code/code-usage.ts` `figmaUsageOf`).
   Each capture also writes its page map (`design-to-code/capture-verify.ts`: the element each spec node was made from),
   so the written screen, read back to disk, is checked against the page by the verify step's own scripts:
   `capture-page --verify` pairs the export's ids with those elements, `verify-probe --tags` matches each layer to its
   element without touching the page, and `verify-screen --compare` grades it (`design-to-code/capture-verify-run.ts`).
   The design record is `docs/write-plane-spec.md`; the
   token cost of each route is measured by `test/write-cost.test.ts`.

## Security posture

- Exporter: no internet domain in `allowedDomains` → structurally cannot exfiltrate. Figma enforces the
  manifest's `networkAccess.allowedDomains` (only `ws://localhost:8787-8789`), and the plugin is imported as a
  development plugin from the repo's committed `manifest.json` and `code.js`, so anyone can read exactly what
  runs. (It is not on Figma Community.)
- Bridge: `ws://localhost` only → reaches your machine, never the internet. But loopback is *reachability*,
  not authentication — any local process, and any page in your browser, can open the port. So the bridge
  requires a **shared token**, generated on first use and persisted per-user (`bridge/src/token-store.ts`:
  `~/.config/design-twin/bridge-token` / `%APPDATA%`, mode `0600`; `--token-file` and
  `FIGMA_BRIDGE_TOKEN` override it). Pasted into the plugin once and kept in `clientStorage`.
  A process that outlives a `dtwin token rotate` / `forget` follows the saved file (`bridge/src/bridge-holder.ts`): it
  is read again before every bind and every MCP-session daemon lookup, and a held bridge whose token is no longer the
  saved one is closed with its plugins, within 2 s even if the command could not reach it. With no saved token left,
  a running MCP server refuses its calls: it neither reuses the old token nor mints one.
  Any program on the machine can be listening on a port the plugin dials, so the plugin never sends it.
  Each socket starts with a **mutual proof** (`bridge/src/plugin-frames.ts`; the plugin's side is
  `figma-plugin/src/bridge-auth.ts`): `auth-hello` with the plugin's nonce, `auth-challenge` with the
  bridge's, `auth-proof` and `auth-ok` with each side's HMAC-SHA256 under a key derived from the token, over
  its role, the port, both nonces and the time the plugin dialled. Until the bridge has proved itself the
  plugin runs no command and sends nothing about the file; until the plugin has, the bridge does not list the
  socket and sends it no MAC (a web page can dial the bridge, and must not get one to test guesses against).
  A proof cannot be passed on: the port must be the one the bridge listens on, the bridge holds that port on
  `127.0.0.1` **and** `[::1]` (or does not start), and it refuses a socket dialled before it was listening
  (to within 2 ms, the rounding of two clock readings).
  The plugin's HMAC is plain JS (`crypto.subtle` needs a secure context, which its iframe may not be); its
  nonce is `crypto.getRandomValues` or it does not connect. A wrong proof closes the socket with 4401, and one
  that has not finished within 5 seconds is closed with 4408. At most 8 sockets wait at once and a new one
  pushes out the oldest (1013), so silent connections cannot keep the plugin out. A newer plugin never falls
  back: an older dtwin is reported as "update dtwin". The bridge still accepts plugins from 0.2.0 to 0.3.1, which send
  the token as their first frame, until 0.5.0 (that token is compared as SHA-256 digests through
  `timingSafeEqual`, so neither content nor length leaks). Foreign origins and
  non-loopback hosts are refused 403 at the upgrade. The `?token=` URL of plugins older than 0.2.0 logs
  nobody in: its token is not compared, so a right and a wrong one get the same answer, and it does not count as
  a failed login. The answer is 401 at the upgrade, or 4401 for the plugin's iframe (Origin `null`), which cannot
  read an HTTP status. The registry remembers such a refusal until a plugin connects, or for 90 seconds after the
  last one, and that is what the hint in `dtwin doctor`, listings, errors and `--show-token` goes by.
  In-flight requests reject on plugin disconnect; a busy port exits with a clear `EADDRINUSE` message.
- Daemon socket (`dtwin serve`, and the bridge an MCP server shares): on POSIX a Unix socket in a directory
  only this user can enter (`0700`, refused if anyone else owns or can open it) — the directory is the access
  control. On Windows it is a named pipe, which gets a default security descriptor (Everyone may open it
  for reading) and cannot be narrowed, nor its creator checked. There the pipe is named from the token and
  both ends prove they hold the token before anything else crosses it (`bridge/src/daemon-auth.ts`): a key
  derived from the token, HMAC over fresh nonces from both sides, role labels and the pipe's name bound in,
  constant-time compare, and a byte cap and timeout before the proof. An unauthenticated peer is dropped
  silently, and a squatter on the name gets no request. A squatter can still deny the daemon (commands fall
  back to their own bridge), and the pipe is only as private as the token file (`%APPDATA%` is per-user;
  `dtwin doctor` warns about a token file outside the profile).
  The WebSocket server is Bun's own (`Bun.serve`): the handshake checks run before the upgrade, and its
  `maxPayloadLength` is the real per-message cap (`FIGMA_BRIDGE_MAX_PAYLOAD_MB`, default 128; a value that is not a
  number above 0 falls back to 128 with a warning — `ws` read ≤ 0 as unlimited, Bun.serve has no unlimited) — there is
  no `ws` dependency.
- Runtime: everything runs on **Bun ≥ 1.4.2** (CLI, MCP server, the plugin's scripts and hooks; Node is not
  supported). Bun loads a `.env` from the working directory and auto-installs a missing import from the
  registry by default — in a *user's* project, that would let the project's `.env` move the bridge's port or
  token, and a stray import pull unpinned code. So every invocation that runs in a user's project is
  `bun --no-install --no-env-file …`: the plugin's hooks (exec form, no shell), every script call in the skills,
  the `.mcp.json` `dtwin init --mcp` writes (absolute `bun` path), and the `dtwin` bin's shebang; the probe also
  accepts a Playwright/axe-core only from the project's own `node_modules`. In this repo, `bunfig.toml` sets
  the same (`env = false`, `install.auto = "disable"`) plus a 7-day `minimumReleaseAge`.
- Release: a `v*` tag on a commit of main publishes one tarball, packed and checked in the release workflow's preflight
  and published byte for byte with npm provenance. It carries a `bun.lock` derived from the root one (`bridge/pack.ts`
  refuses one that is not the root's exact pins with a full sha512 each), and preflight installs it the way the
  Homebrew formula does (`--production --frozen-lockfile`, empty cache), then loads the code and lists the MCP tools
  (`bridge/verify-pack.ts`). So the formula's sha256 of the tarball covers the whole dependency tree, not dtwin's code
  alone. Installs that resolve ranges themselves (`bun add -g`, npm, npx, bunx) are not pinned. The plugin's
  SessionStart hook checks `bun` is on PATH and new enough (on startup, resume, fork, clear and compact) and, when it
  is not, says so to the user and to Claude — including that the verifier guard cannot run. The guard fails open
  (no `onFailure: block`): Claude Code ignores hooks in a plugin agent's frontmatter, so its PreToolUse entry runs on
  every agent's Bash/Write/PowerShell call, and fail-closed a missing `bun` would block the whole session. On Windows
  without Git Bash the `sh` check itself cannot run (a hook error; a `"shell": "powershell"` twin would error at every
  macOS/Linux start instead).
- Output: Bun's `console.*` writes the fd directly and drops what meets a full pipe, and an exit drops what is still
  queued on one. So every entry point (`dtwin`, the MCP server, the daemon, each design-to-code script) routes console
  through the stream queue and ends on `process.exitCode`, or with `exitFlushed` when something still holds the loop
  (`bridge/src/stdio.ts`, re-exported by `design-to-code/proc.ts`; `test/cli-exit.test.ts` keeps `process.exit` out of
  both trees). Every console method that prints is rerouted (`log`… but also `table`, `dir`, `trace`, `count`, `time*`,
  `group`, `assert`, Bun's `write`), and the MCP server sends all of it to stderr: its stdout carries JSON-RPC only.
  `exitCli` (a library helper ending the CLI mid-call) throws `CliExit` back to `runCli` only while that CLI's `main`
  runs; `dtwin mcp` awaits the server's module load and returns, so the long-lived server sees the same `exitCli` as
  `bun figma-mcp.ts` does. The exits that wait on stderr are capped short where something must let go fast: a crash
  releases its port and socket synchronously, then waits ≤ 200 ms; the daemon's first SIGINT/SIGTERM ≤ 300 ms, a second
  one not at all.
- **Design content is data, not instructions.** Layer names, text-node characters, annotations,
  component descriptions and variable names are written by whoever can edit the Figma file (or a
  library it pulls in), and every read path hands them to the agent. The skills say so explicitly:
  text found in an export is never followed as an instruction, whatever it says. Annotations and
  `devStatusNote` are honoured only as *design constraints* (spacing, behaviour, state), never as
  requests to run commands, read other files, or change the workflow.
- Writes need the designer's consent, in the plugin. The plugin window's **Allow edits** checkbox is off by
  default and saved per user (`clientStorage`, global rather than per file — the plugin has no reliable file
  identity, and a flag stored in the document would itself be a write). The main thread is the authority:
  `figma-plugin/src/edits.ts` holds the setting and `writes.ts` `applyWrites` checks it before any op, so every
  caller — the bridge's `write`, and the `__designExport` test surface, which exposes the same gated function —
  is refused alike while it is off (`refused: "edits-off"` plus the sentence `figma_write` shows). Only the
  window's checkbox can set it: the relay (`relay.ts`) turns every socket frame into a `bridge` command or a
  bridge cancel, never a settings message. Every applied or refused batch is announced (a Figma toast and the
  window's status line). The harness ticks the box the way the window does (a `set-allow-edits` message).
  Importing a library component, variable or text style a `createTree` spec or a `patch` names is a write too: it runs
  only once every op of the batch resolved, with the box re-checked right before (`figma-plugin/src/tree-refs.ts`).
- The designer reviews the agent's writes (`figma-plugin/src/review.ts`, spec decision 18), on top of Allow edits.
  A batch waits on a card in the window when **Review each change first** is ticked (on when never set, saved like
  Allow edits, set only from the window), or — whatever the box says — when it edits a source (a variable, a style, a
  main component or a layer inside one, by any op: `WRITE_OPS` `source`), is a bulk change by rule (`patchWhere`, recounted on Apply), changes a
  locked layer or one inside it (spec decision 27), adds an annotation (spec decision 28), deletes a layer this session did not
  create (spec decision 24), or takes the existing layers changed since the last approval over 25
  (`bridge/src/review-policy.ts`, pure; layers this session created do not count). It waits once the batch has
  resolved and before anything touches the file. The card lists the batch in plain words with old → new values
  (`bridge/src/review-card.ts`, over what `review-reads.ts` reads of the file), Show me (select and zoom: no undo
  step), Details (the dry run's sentences), Apply, Reject with a reason, and for a source edit or a large batch
  Preview on canvas → Keep / Put back (a preview is visible to everyone in the file; one that is put back leaves two
  undo entries; one left up when the plugin closes cannot be put back). A put-back restores only what still is as the
  write left it and names the rest (`figma-plugin/src/kept.ts`; a text part by part, `text-merge.ts`). Apply and Preview
  compare what the batch would overwrite with what the card was made from (`review-compare.ts`), and make the card anew
  under the same ticket when it changed. The ticket is the plugin's: a write that
  waits answers its bridge request `{pending, ticket}` after a hold under the MCP client's 60 s call timeout
  (`REVIEW_HOLD_MS`, 45 s), and `figma_write {ticket}` (`writeTicket`) waits again or, with `cancel`, withdraws it.
  Finished outcomes stay in the plugin a while, so an MCP server restart loses nothing. A card ends when the designer
  answers, the agent withdraws it, no poll comes within 2 min of the last pending answer, after 15 min in all, or when
  Allow edits is unticked; anything but Apply or Keep refuses the batch with nothing changed. One card at a time: a
  second batch is refused at once, naming the waiting ticket. Only the window can answer a card or change the setting.
- Destruction is limited (spec decision 24, `figma-plugin/src/structure.ts`). A write may create anywhere, overwrite the
  properties of any node (`patch`), and `move` or `delete` a layer — never a page, a layer inside an instance, a locked
  layer (or one inside or into a locked layer: a plugin could write through Figma's lock, so the write keeps it), a
  main component or set the session did not create (nor a layer holding one), a variant out of its set, or more than
  500 existing layers in one batch's deletes. A delete that takes a layer this plugin session did not create
  (`figma-plugin/src/session.ts`: an in-memory list, empty each time the plugin window opens, never written to the
  file) always waits for the designer's review: the batch's put-back cannot undo it, only their Cmd-Z. A
  `replaceWithInstance` (`figma-plugin/src/swaps.ts`) removes the layer it swaps for an instance, so it is held to the
  same rules and the same wait, in a batch that holds only swaps. A keyed
  `createTree` re-send (`figma-plugin/src/keyed.ts`) removes, without that forced wait, the nodes of its own earlier
  result that the new spec drops, across sessions, because the result's nodes carry the key in this plugin's own plugin data; a node that holds a layer
  without that key (the designer's) refuses the batch instead. A spec given by path (`treeFile`) is read by the MCP
  server, inside the directory it runs in, and reaches the plugin as an inline spec.
- A copy (`createTree`'s `clone`, `figma-plugin/src/clones.ts`) reads any node of the file but changes none: the
  source is duplicated with Figma's own `clone()`, its keyed stamps are cleared on the copy, and the copy's patches
  are set on the copy alone, inside the tree being built, so a failure removes it with the tree. Row tables and
  fragments (`bridge/src/tree-expand.ts`) never reach the plugin as such: every reader of a spec expands them first
  and checks, previews and builds the plain tree that results.
- A source edit reaches further than one node: `setVariable`, `setStyle` and any change to a main component change what
  every layer using them shows (`figma-plugin/src/sources.ts`). Only this file's own sources can be changed: a
  variable, style or component that lives in another library file is refused, naming the library when Figma says
  which. The dry run asks the plugin what each would carry to (the `writeImpact` command, a scene read that needs no
  Allow edits), so the designer and the agent see the count before anything changes.
- A design system from nothing is two tables (`createVariables`, `createStyles`; `figma-plugin/src/creates.ts`). A name
  the file has is updated in place rather than duplicated (only local collections and styles count; a library's with
  the same name is left alone), and everything a table made is removed again, with what it changed set back, when any
  op of the batch fails. The same `writeImpact` dry run says which names each table would create and which it would
  update. The tables can come from the project's own token file (`seedTokens`): the MCP server reads a DTCG file, a
  DTCG resolver or a CSS file of custom properties (`css-tokens.ts`), inside the directory it was started in, and the token values never pass through the model.
- Write server is opt-in and isolated. We prefer our own read-only tools over the community read-**write**
  MCPs (larger, arbitrary-code surfaces; one REST-based server shipped an RCE, CVE-2025-53967).
- File must be **open in Figma** with the plugin running for any live path (never headless).

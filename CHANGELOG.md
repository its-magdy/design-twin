# Changelog

What changed in each release of Design Twin: the `dtwin` CLI and MCP server (`@design-twin/dtwin` on npm and
Homebrew), the Figma plugin and the Claude Code plugin. All three ship with one version number.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Every GitHub Release starts with its entry from this file, followed by the
list of merged PRs.

## [Unreleased]

## [0.5.0] - 2027-01-02

### Changed

- **Upgrade all three parts together, in the order in
  [`docs/setup.md`](https://github.com/its-magdy/design-twin/blob/main/docs/setup.md#upgrading)**: dtwin, the Figma plugin
  and the Claude Code plugin. Run `dtwin --stop` and restart Claude Code on the way: a dtwin does not work through a
  running one of another version. Your bridge token stays.
- **A Figma plugin older than 0.4.0 no longer connects**, as 0.4.0 announced. Those plugins send the bridge token itself,
  and dtwin now refuses that, whatever the token. The plugin's window says `token rejected`, but pasting the token again
  does not help: run `dtwin plugin update`, then close the plugin in Figma and run it again, with **Plugins → Development →
  Hot reload plugin** on. Your token stays. While such a plugin is trying to connect, `dtwin doctor`, `dtwin list clients`,
  "not connected" errors and `dtwin --show-token` say so. A plugin from 0.4.0 connects as before.
- **The MCP server runs on version 2 of the MCP TypeScript SDK** (#294). Nothing to do: the tools, their options and their
  answers are the same, and a client that connects today still does. Only a malformed
  request, which no working client sends, is refused with another error code (`-32602`, was `-32603`). An install brings
  4 packages instead of about 90.
- **The MCP server also speaks the 2026-07-28 MCP protocol** (#578). Nothing to do: a client that knows it gets it, with
  the same tools and answers, and a client of an older protocol reads what it did.
- **A session with Design Twin uses about half the tokens it did.** The MCP server's tool listing, which every session
  pays for, is half the size with the same tools and options. The `design-in-figma`, `extract` and `help` skills load a
  short core and only the references the job needs, so fixing one layer reads about a quarter of what it did. Dry runs,
  failed writes and outlines no longer repeat themselves. In trials of the same job before and after, a one-text fix
  took 63% fewer tokens, a new screen 56%, pulling one screen 47%, and tokens, a starter kit and a screen in an empty
  file 42%. An outline may put repeated `key=value` fields in its `$` table.
- **Tokens whose names are not in English get new names** (#299). The generated files folded every letter outside
  English away: `Größe/klein` was `--Gr--e-klein` in `tokens.css` and `grEKlein` natively, and a Chinese colour name was
  `token`. Now the name keeps its meaning:

  | In Figma | `tokens.css` | `theme.css` | native |
  |---|---|---|---|
  | `Größe/klein` | `--Größe-klein` | `--spacing-figma-grosse-klein` | `grosseKlein` |
  | `Цвет/Основной` | `--Цвет-Основной` | `--color-figma-tsvet-osnovnoy` | `tsvetOsnovnoy` |
  | `颜色/主要` | `--颜色-主要` | `--color-figma-u989c8272-u4e3b8981` | `u989c8272U4e3b8981` |

  - **To migrate:** run `tokens` again into the folder that holds the earlier files. For each file it replaces, it lists
    every renamed token, old name and new. Change those in your code, in `codeToken` in the plans and in
    `code-map.json`, in the order given. Do not lose the list: the next run does not print it. An old name that stood
    for several tokens cannot be found and replaced; the list gives each one's Figma name. Migrate before you change the
    design's tokens: with the same catalog in the same order the list is exact; with another catalog it has only what
    the earlier file shows. A native token's old name is the one that has its Figma name beside it, in its own type, in
    the earlier file, so it is also found when the variables are in another order. Not covered, in the native files:
    - Two tokens with names in English letters that only trade the key at their end, because their order changed, are
      not listed.
    - A token added since, with the earlier name of another and its value in every mode (`a` beside `é/a`, which was
      `a`), is listed with it as two tokens that had one name. Only the other had it.
    - Types that had one earlier name with a counter (`TokenTokens`, `TokenTokens2`), when their collections are in
      another order now or one was added before them: the types and their modes are listed under each other's earlier
      name, and a line can name a type the earlier file never had. Of their tokens, one whose Figma name is in both
      types can be listed under the other type's name, and the others are not listed.
    - A text or effect style that had a key at its end, and has the name without it now because the style before it
      is gone or comes after it, is not listed.
  - A script other than Latin and Cyrillic is spelled as `u` and its code points where only ASCII goes. The comment at
    the top of `theme.css`, and the one on each native token, gives the Figma name. A name with no letter or digit
    (`★/◆`) is its code points in every file.
  - Text and effect styles, modes and collections in the native files, `data-theme-<collection>` and the file names in
    `tokens/` change the same way. The earlier files in `tokens/` are not removed. The paths in `tokens.dtcg.json` do not
    change.
  - A name in English letters does not change, also with an emoji beside them, except for the key at its end
    (`primary-1a2b3c4d`), which tells apart two names that meet. It loses the key when only a name that lost its letters met
    it, and gets one when a name meets it now: `Größe/M` is `grosse-m` in `theme.css`, and so is `Grosse (M)`. The list has
    both.
  - `tokens --check` compares the catalog only, so it calls the earlier files current. A note says how many names a new
    run would change; the exit code is the same.
- `tokens` ends with exit 2 and writes nothing when a style file beside the catalog is there but cannot be read. Before,
  only a run with `--native` read those files (#299).
- **The descriptions say Figma ↔ code.** The README taglines, the npm package description and the Claude Code plugin
  and marketplace descriptions now say that Design Twin also writes to Figma, and name the `verify` and
  `design-in-figma` skills.

### Removed

- **What was kept for formats older than 0.1.0 is gone.** Only these are affected: a project or a daemon that a build
  from before 0.1.0 made, and a project whose files were migrated from such a build's.
  - `verify-screen --migrate` (and `--apply`), which renamed verify sets from before sets were named by node. An
    expectation that is not named `<Layer>__<id>` is still refused: re-run `--expect`, or rename the set's files by hand.
    `--status`, `--expect`, `resolve-screen` and the Stop hook no longer mention such sets. A migration that was cut
    short (`design/verify/.migrate-<S>.json`) is no longer rolled back. A set that `--migrate` renamed keeps the old
    file names inside its measured file, and `--compare` no longer finds its screenshots by them: measure the set again.
  - A `verification.recorded` block with no `schema` is no longer read as an older record. The Stop hook blocks on it, and
    `--compare --record-plan` writes it anew.
  - A `<set>.status.json` with no `schema`, written by hand, is read as no status.
  - A Stop hook record whose plan hash also covered `verification` no longer counts: the hook checks the plan again.
  - In an export, `layout.itemSpacing`, `layout.paddingTop` (and the other three sides) and `grow: true` are no longer
    read: `--expect` takes the gap and padding only from `gap` and `padding`. So are `truncated: true` and colours
    written as `{r, g, b, a}` objects. Pull the screen again.
  - A daemon listening directly in the temp folder: `dtwin --stop` does not stop it, and a port-in-use error does not
    name its socket. End its process.
  - An `.mcp.json` entry that names `figma-mcp.js`, `figma-mcp.mjs` or `figma-mcp.mts` is no longer taken for Design
    Twin's, so `dtwin init --mcp` does not repair it. Remove the entry and run `dtwin init --mcp` again.
  - The reply of a keyed re-send has no `notRemoved`. It listed layers stamped with a key but without their own id.
    Such a layer is now treated as one the designer made.
- `verify-screen --force` is an unknown flag. It did nothing but print that a second set of a node is
  `--expect --variant <slug>`.

### Added

- **`patch` sets a text's `font` in place** (#558): family, weight, size, line height, letter spacing, case, decoration
  and alignment, in a tree spec's shape. The text keeps its id, words and colour, and a bold word or a link in it keeps
  what the patch does not set. A text in a text style refuses it: name another style, or edit the style.
- **Sending a keyed design again says what the designer changed on it** (#558). The reply and the dry run list each layer
  changed by hand since it was last sent, and whether the write keeps, replaces or loses each change (`handEdits`).
- **The dry run of a keyed design says what a rebuild would lose** (#558): the same sentences as the review card and the
  applied reply's `warnings`, which now share one wording, and now name annotations too. The reply's `rebuilt` gives each rebuilt layer's new id.
- **A question can be pinned to its layer as a Figma annotation** (#300). Ask for it after an audit: the new `annotate`
  write adds one annotation per question and keeps the ones already there. It always waits for Apply, as everyone with
  the file can read it, and the same text is not added twice. This needs the new Figma plugin: run `dtwin plugin update`
  and reopen the plugin.
- `capture-page` carries a page's shadows and gradients into Figma (#298). Before, both were left out and only counted,
  so cards, dialogs and hero sections came out flat. This needs the new Figma plugin: run `dtwin plugin update` and
  reopen the plugin.
  - Box shadows become effects: outer and inset ones, several on one box, and one beside a ring. Text shadows are
    written on the text. A shadow that is read as a ring stays a border, as before. Where a box has an outline too, a
    line along one side drawn by a hard inset shadow is written as a shadow and the outline as the border. Before, the
    outline was left out and not counted.
  - Linear, radial and conic gradients that fill their box become gradient fills, the page's own background included.
  - What Figma cannot draw is not written and is counted as dropped, with why in the report's `notes`: a repeating,
    tiled or fixed gradient, one that fills only the letters or is blended, a colour that cannot be read, a shadow on a
    box that paints nothing or on an instance, and an inset shadow under a picture.
  - What Figma draws a little otherwise is written and counted as approximated: `shadow-spread`, `shadow-inset` (an
    inset shadow in an uneven or see-through border, or under an outline centred on the edge), `shadow-ring` (beside a see-through ring), `shadow-over` (an
    inset shadow over what is in its box), `shadow-children` (a box that something sticks out of), `shadow-picture` and
    `shadow-picture-unread` (a picture with see-through parts, or one that may have them), `gradient-hint`,
    `gradient-space` (a gradient mixed in another colour space than sRGB, as Tailwind 4 does), `gradient-alpha` and
    `gradient-edge`.
  - A shadow in an even border or beside a solid ring is written with another spread than the page's CSS, so that
    Figma draws exactly the page. It then no longer has the numbers of an effect style made from that CSS, so
    `figma_write` binds it to none and counts it as `unbound`. The report's `notes` say on how many layers.
  - A page without shadows and gradients is captured as before.
- `figma_write` takes gradient fills (#298): linear, radial, angular and diamond, in the fields the export gives them
  (`{type: "gradient", kind, stops, transform, opacity?}`), so an exported gradient can be written back unchanged.
  - They go wherever paints go: a `createTree` frame or text, a patch's `set.fills` and a paint style's `paints`.
  - Refused by path: a stop bound to a variable, a blend mode, and a gradient on a stroke or on part of a text.
  - The review card describes gradients and shadows. A gradient nobody touched is not reported as edited by hand when
    the screen is sent again.
- `capture-page --verify` compares shadows and gradients by value (#298). A page map from an earlier capture compares
  neither, so a capture that passed still passes; capture the page again to have them compared.
- When the Figma plugin refuses a batch that this dtwin accepts, `figma_write` says that the plugin is older than dtwin
  and to run `dtwin plugin update` (#298). Before, the plugin's own words ("'gradient' cannot be written yet") read as
  if nothing could write it. For a plugin newer than dtwin it says to update dtwin.
- `tokens.css` and `theme.css` hold Figma's text styles, shadows and blurs, when the catalog is a design system's or a
  library's `tokens.json` (#299). Only the native files had them.
  - `tokens.css`: `--text-<Name>` for `font:`, one property for each value (`--text-<Name>-font-size`, …),
    `--shadow-<Name>`, `--blur-<Name>` and `--backdrop-blur-<Name>`. `theme.css`: `text-figma-<name>` with
    `font-figma-<name>`, `shadow-figma-<name>`, `blur-figma-<name>` and `backdrop-blur-figma-<name>`; its first comment
    lists the classes of each style, with those to add for italic, case, underline and wrap.
  - A value bound to a variable follows its modes and brands. Several shadows are in CSS order, the top one first, which
    is the reverse of Figma's list. What CSS cannot hold (a progressive blur, noise, a shadow's blend mode, paragraph
    spacing, …) is named in a warning.
  - The JSON files still hold variables only. `seedTokens` leaves the styles of such a file out and names them.
  - `tokens --check` also tells when a style changed, and says when a file from before holds no styles.
- `tokens` says when the Figma file is Display P3, on stderr and in a comment in each CSS and native file: its colours are
  written as their P3 hex, which code reads as sRGB, so they look more muted than in Figma. `tokens.dtcg.json` has them as
  `display-p3` (#299).
- Verify measures a page in dark mode or as a touch device (#332). Before, every page was measured light, with a mouse,
  so a dark design or a phone design could not be checked. A screen with neither is verified as before.
  - `verify-screen --expect --color-scheme dark` and `--mobile` record it in the expectation. A later `--expect` without
    them keeps what is recorded and says so; `--color-scheme light` and `--no-mobile` go back.
  - The probe then opens every page that way: for the measurement, the interactions, the visual diff and the behaviour
    checks. Its own `--color-scheme` and `--mobile` only confirm, and one the expectation does not record is refused.
  - As a touch device the probe taps, and shows nothing by a hover. A layer drawn hovered and an interaction triggered
    by hover are not checked, are listed by name and keep the verdict `incomplete`: check them in a variant without
    `--mobile`. Evidence that says it was taken with a mouse, or reached by a hover, is not counted.
  - `--compare` is `incomplete` for a page measured another way than the expectation asks, and says both.
  - The limits: dark mode is `prefers-color-scheme` only, so a page that turns dark by a class or a saved setting does
    not react; the user agent stays a desktop one; `capture-page` stays light, with a mouse.

### Fixed

- Sending a keyed design again with auto-layout turned on for a frame no longer shrinks the frame to its content, and
  turning it off no longer fixes a side that fills: the frame keeps its size, as in a fresh build (#558).
- `capture-page` no longer loses a shadow beside a ring without saying so (#298). It was neither written nor counted.
- The Stop hook no longer blocks a build for a colour in the generated `tokens.css` whose token has a Chinese, Arabic or
  other non-Latin name, and no longer reports such a token as declared nowhere. The plan skeleton joins those tokens to the
  project's code. Custom properties and Sass variables (`$größe`) in other scripts are read, and the line that defines a
  Sass or Less variable (`@größe`) is no hard-coded colour, as with an English name (#299).
- `tokens` no longer calls letters outside English "illegal in a CSS custom property" (#299).
- Cross-check took any two Chinese (or other non-Latin) token or text style names for one name spelled two ways, and
  could block a build for it (#299).
- **The docs and the skills say what 0.4.0 does.** Every guide, reference and skill was checked against the code.
  About a hundred statements were corrected or completed: which writes wait for review, what a dry run returns, the
  files a pull writes, the `display_p3` colour profile value, audit finding codes, quoted error messages and limits.
- `dtwin token status` and the token line of `dtwin doctor` name the token the bridge uses when `FIGMA_BRIDGE_TOKEN_FILE`
  is set (#560). They named the saved token, or `FIGMA_BRIDGE_TOKEN`, while the bridge read the file. The status JSON has
  a new `tokenFile`. A token file that is missing, unreadable or empty stops every bridge: status now says so (`problem`,
  no fingerprint) and doctor fails its token line, where both reported the next source as in use.
  - `dtwin token status --token-file <path>` answers for a run that is given that file. It was refused.
  - The status JSON's new `tokenFileSetting` is what named the file, `--token-file` or `FIGMA_BRIDGE_TOKEN_FILE`. The
    error for a token file that cannot be read names that one; it said `--token-file` for both.
  - The first line beside the JSON is `saved token: <path>`. It was `token file: <path>`, the name the other lines use
    for the file a setting points at.
  - The step both give for a setting that is in the way (drop `--token-file`, unset `FIGMA_BRIDGE_TOKEN_FILE` or
    `FIGMA_BRIDGE_TOKEN`) names the source a bridge uses after it: the other token file, `FIGMA_BRIDGE_TOKEN`, the saved
    token, or a new one. It named the saved token whatever else was set. The status JSON has it as `next`.
- The React Native token file lists a style's several shadows in the order `boxShadow` needs. React Native paints the
  first of the list on top, as CSS does, and Figma the last, so a style with two or more drop (or inner) shadows was
  stacked upside down. Those lists are now in reverse of Figma's, as in `tokens.css`; run `tokens --native react-native`
  again to get them. The Compose, SwiftUI and Flutter files keep Figma's order.
- A text style whose weight is a number beside a slant (`350 Italic`) keeps that weight in the native token files and
  in what `verify` expects. It was read as the regular weight, 400. A number under 100 beside a slant is still no
  weight: in a numbered family (`55 Roman`, `56 Italic`) it is the code of the cut, so `56 Italic` stays 400.
- The README's quickstart and the setup guide's prerequisites say before the first build that a web build is measured
  in a browser, which needs the project's dev server and Playwright (#296). The README said it after the build step.
- Hints and help texts that said what the code no longer does (#561):
  - The note about a daemon from before plugin versions said to restart it with `dtwin serve --stop`, which the CLI
    refuses. It says `dtwin --stop`.
  - The plugin window's hint under **Review each change first** lists everything that waits with the box clear. A
    change to a locked layer or one inside it, a change by rule and a delete of a layer Claude Code did not make were
    missing.
  - `dtwin seed --help` names `<outDir>/export/design-system.json`, which a run reads first, before the flat layout's.
  - `capture-page --help`, the capture report's `candidatesNote` and the README say a candidate's copies can be swapped
    in place with `replaceWithInstance`. They gave only mapping the component and capturing again.
  - The hooks description names the fourth thing the `screen-builder` gate blocks on, a hand edit of
    `verification.recorded`.
  - The audit-design skill sent the reader to a comment in `audit.js` for the report's schema. The shipped script has
    no comments; the skill's own list is complete.

## [0.4.0] - 2026-12-30

### Changed

- **Upgrade all three parts together, in this order**
  ([`docs/setup.md`](https://github.com/its-magdy/design-twin/blob/main/docs/setup.md#upgrading)). The new Figma
  plugin does not connect to a dtwin older than itself, and a dtwin no longer works through a running dtwin of another
  version, so a `dtwin serve` or a Claude Code left open from before the update has to be stopped:
  - Update dtwin: `bun add -g @design-twin/dtwin@latest`, or `brew upgrade dtwin`.
  - Stop the dtwin that is still running: `dtwin --stop`.
  - Quit Claude Code. Its MCP server is a dtwin too, and keeps the version it started with.
  - Update the Figma plugin's files: `dtwin plugin update`.
  - In Figma, close the plugin and run it again, with **Plugins → Development → Hot reload plugin** on. Your bridge
    token stays: there is nothing to paste again.
  - Update the Claude Code plugin: `claude plugin marketplace update designtwin-marketplace`, then
    `claude plugin update designtwin@designtwin-marketplace`.
  - Start Claude Code again, and `dtwin serve` if you use it. `dtwin doctor` confirms the result.
- What you see when a step was left out:
  - The plugin window says "update dtwin": it found a dtwin older than itself, and sent it neither your token nor your
    file. Do the first three steps; the window keeps retrying and connects by itself.
  - A command exits 1, and an MCP tool call returns an error, that says an older dtwin is still running and holds the
    bridge, and how to stop it: `dtwin --stop`, and quit and reopen Claude Code. Before, every command ran through the
    earlier version with nothing saying so. `dtwin doctor` shows it on its Daemon line, `dtwin status` prints it, and
    `dtwin serve` exits 1 with it. A newer dtwin that holds the bridge is refused too, with the advice to update the
    one that asked. Nothing is stopped for you; `dtwin --stop` stops a daemon of any version.
  - A command prints `[dtwin] note: plugin v0.3.1 is older than this 0.4.0 bridge` after its answer: the file that
    answered still runs the earlier plugin. It works (the new dtwin accepts plugins from 0.2.0 to 0.3.1 until 0.5.0,
    and its log asks you to update), but nearly every write and export change below needs the new plugin.
- After upgrading, make these again. Earlier files are still read, and each command says where it cannot judge one:
  - Pull your screens again. Exports gain fields (below). `design-diff` against an export from 0.3.1 can warn, once,
    about what the earlier export does not record or what differs only by the exporter's format.
  - Run `tokens` again. `tokens --check` compares the catalog only, so it calls the earlier files current.
  - Run `verify-screen --expect`, measure and `--compare` again. With an expectation from an earlier version a text
    in several styles is not judged, and the verdict is `incomplete` and says so. A `measured.json` from an earlier
    version records no code, so `--compare` asks you to measure once more. The same goes for a flow of several screens.
- **Some pages change colour** (#501). In `tokens.css` and `theme.css`, a section that sets only a brand's attribute
  (`data-theme-<brand>="<mode>"`) now shows what Figma shows for that brand mode: the values of the parent mode it
  belongs to, with the brand's overrides on top. Before, it showed the brand's overrides over the theme set around it,
  so a brand section whose mode belongs to Light, on a page in Dark, had Dark values for everything the brand does not
  override. That section is now light. A `data-theme` on the same element no longer decides either: the brand mode's
  own parent mode wins. Pages that set both attributes to matching modes, and files without brands, do not change.
  - A theme set inside a brand's section puts the brand aside, as in Figma: an element with `data-theme` there shows
    the parent collection's own values, with none of the brand's overrides. Before, it kept the brand's override of a
    variable that has the same value in every theme. To keep the brand there, set the brand's mode that belongs to
    that theme instead of `data-theme`, or beside it. The files gain one `:is([data-theme="…"], …)` block for this.
  - This needs no `@scope`, and a brand may inherit through any number of other brands. It works from the export's
    `parentModes`. For an export without them (an older plugin's, or a parent collection that was not read) nothing is
    guessed, and `tokens` says to pull again, also for a brand that overrides nothing. Such a brand is written the
    earlier way, with one fix: a brand mode without an override no longer keeps the override of a brand section around
    it. That fix needs `@scope` when the parent has modes, and leaves a brand that inherits through more than three
    others as it was, with a warning.
  - An alias follows the mode of the section it is used in. It stayed at its default value inside a
    `data-theme="Dark"` section. A section can go back to the default mode inside another one (`data-theme="Light"` in
    a Dark section). An alias with modes or brand overrides of its own keeps them there in a browser with `@scope`
    (Chrome 118, Safari 17.4, Firefox 146); an older one shows such an alias as before. When two collections share a
    default mode's name, a warning says which attribute goes back to it.
  - `seedTokens` reads the new files back into the same tables, but the base mode has its own name (`Light`), not
    `Default`: if you seeded an earlier `tokens.css` into a file, rename that collection's `Default` mode before you
    seed the new one. A token that one brand sets to its base value and another changes goes into the table of the
    one that changes it. The files are longer. What they say again for a section in another mode does not count toward
    the 20,000 declarations a seed reads, but a very large file with many brands, written without `parentModes`, can
    pass that limit.
  - `tokens.resolver.json` is not changed: a brand's context still holds its overrides alone, so pick the parent
    collection's context beside it, and leave the brand's context off for a part that sets the theme inside a brand's
    section. The native files already had each brand mode's full values.
- `tokens` no longer overwrites a file you wrote yourself, and writes all of a run's files or none:
  - When a `tokens.css`, a `theme.css` or a native file (`DesignTokens.swift`, `DesignTokens.kt`, `design_tokens.dart`,
    `designTokens.ts`) it would replace has no `designtwin-source:` line, it writes nothing, names the file and exits 1.
    A file generated before that line existed counts as yours: move or delete it once. The JSON files have no such line
    and are replaced as before.
  - A run puts its files in place together, once all are written. One that cannot write a file says which, exits 1 and
    leaves the folder as it was. The folder must now allow new files: a run can no longer replace files in a read-only
    folder. A read-only file where one of the run's files goes is not replaced either: the run names it, writes nothing
    and exits 1.
  - A file that is replaced keeps its permissions and group (and its owner, as root), but not its access-control list
    or extended attributes. A link is written through and stays. A file with a second name (a hard link) is written in
    place, which is no swap: if that write stops part-way the run puts the content back, or says that the file may be
    cut short.
  - A run told to stop (Ctrl-C, `kill`) finishes putting its files in place first. One that is killed outright can
    leave `<file>.tmp-<machine>-<pid>-<random>` files: a later run on the same machine removes its own once they are a
    minute old. One left by another machine or container in a shared folder stays: delete it by hand.
- Same-named collections and brands get names of their own in the generated tokens. Files for collections and brands
  with different names do not change. If your file has such names, generate the tokens again and fix the code that
  used the earlier ones:
  - Two library brands (extended collections) with one name were mixed up: `tokens.dtcg.json` kept one brand's values,
    and the resolver files and native types of both held the same ones. They are now `Brand (<key>)` in
    `tokens.dtcg.json` and the resolver, `tokens/brand-<first 8 of the key>.<mode>.json` and
    `Brand<first 8 of the key>Tokens` (more of the key when two start alike), and a warning names the two. A brand
    named like the collection it extends no longer puts its values into that collection's native type.
  - Two ordinary collections with one name are sets of their own in `tokens.resolver.json`, each with its own modes and
    default: `Spacing (<key>)`, in `tokens/spacing-<first 8 of the key>.json`. The earlier `tokens/spacing*.json` files
    are not removed. `seedTokens` makes two collections from such a file.
  - In the native files (`--native`) each type holds only its own collection's tokens, and a token name both have is
    no longer given a key suffix (`gapA`, not `gapA_1a2b3c4d`). In an older export, a token that does not say which
    collection it is from stays in both types.
  - A token named `fallthrough` is `fallthroughToken` in all four native files; as a Swift keyword it kept
    `DesignTokens.swift` from compiling.
  - A text token `#123` stays text. `tokens.dtcg.json` and the resolver files held a colour object under
    `$type: "string"`, and `tokens.css` spelled it `#112233`.
- Commands refuse, by name, what they used to ignore. If a script of yours passes such an argument, it now stops there:
  - `tokens` and `design-diff` refuse an argument they would drop, and read and write nothing: a second file given to
    a diff, an output path with a space and no quotes. `tokens` takes the catalog and one output folder, and the
    catalog alone with `--check` or `--lookup`; a diff takes one file or folder, and `--snapshot` still several. Also
    refused: two different values for a flag that takes one (`--out a.md --out b.md`, where the last one won),
    `--against`, `--out` and `--json` with `--snapshot`, `--force` without it, and an empty value, which an unset shell
    variable leaves (`--against ""`, `--out ""`, `--package ""`, `design-diff --snapshot ""`, `tokens ""`,
    `tokens <catalog> ""`, which wrote into the current folder). `design-diff` exits 2 and `tokens` exits 1 (2 with
    `--check` or `--lookup`).
  - `drift-lint` and `map-validate` refuse an extra argument and check nothing, so a screen given without `--screen`,
    or a second file after one `--catalog`, is no longer left out without a word. `drift-lint` exits 2 and
    `map-validate` exits 1. Repeat `--screen` or `--catalog` for each file.
  - A mistyped `dtwin` command no longer starts a full pull into a folder of that name. `dtwin lst` and `dtwin LIST`
    suggest the command, a pasted Figma link or a bare node id points at `dtwin pull --node`, and extra words are
    refused. `dtwin my-dir` still pulls into `./my-dir`, and `./name` or an existing folder is always taken as one.
  - A mistyped argument to an MCP tool is refused before anything runs. `figma_write {ops, dry_run: true}` was applied
    for real, and `figma_export_full {pages: […]}` exported the current page. A field no op has is refused too,
    `dryRun` inside an op included.
  - `--scale` (MCP: `scale`) takes at most 4. `Infinity` and `100` were accepted.
- `FIGMA_EXPORT_DIR` now moves CLI pulls and screenshots too, and `dtwin doctor` reads the export there. **If you have
  it set, your next pull lands in that folder.**
- `dtwin init` no longer picks a React profile for Vue, Angular, Svelte or plain Node projects. It writes
  `profile: null` and says what it saw, so build-screen asks. In a project set up earlier, correct `profile` in
  `design/target.json`.
- A write respects locked layers. A layer counts as locked when it, or a layer it is inside, is locked:
  - Changing a locked layer's text, colour, prototype links or any other value always waits for your Apply, even with
    "Review each change first" clear. The card names the locked layers in its first line, and the dry run names them.
  - Nothing new is put into a locked layer or section, and sending a screen or component again no longer adds,
    reorders or removes layers inside one. A change by rule (`patchWhere`) skips locked layers and says how many and
    which. The card of a main component change says how many of the instances that follow are locked. A layer you lock
    while the card is up, or while the write runs, is not changed unseen.
  - Giving a locked layer a `handle` when a design is sent again does not wait, as nothing Figma shows changes. A
    changed value, name or place still waits, and leaving the handle out again later is refused, because the locked
    layer would count as removed (#443).
- `figma_write` refuses some writes it used to apply, before anything changes, and says what to do:
  - A re-sent design that would lose your edits: on a layer you had moved into another of its frames, on a layer the
    design itself moves to another frame or puts a new frame around, or where it cannot tell which of several
    same-named or unnamed layers holds your edit. The error says how to keep them. A moved layer with no edit the
    plugin can tell is still built again in its frame, and the reply now says so.
  - A batch whose layers you move while it runs, where a delete or a dropped frame would take one of them with it.
  - `setReactions` on a layer that has a drag interaction, in the dry run too: Figma would not let the plugin put the
    drag back.
  - A re-sent component set that has a variant the spec did not make, or a property renamed in Figma, that would not go
    with the new names.
  - **Apply** and **Preview on canvas** when a value the write would overwrite changed while the card was up: the card
    shows the new values, says what changed, and waits again.
  - `move` with an `index` higher than the layer's own, in the same parent, now puts it there. It ended one place too
    low, so take out a correction you had added for that.
- Sharing the bridge changes what some commands say and return (#489, #314):
  - `dtwin serve` with a connection of the same version already up exits 0 and says that there is nothing to start. It
    was an error.
  - `dtwin stop` leaves a running `dtwin` command alone, and names a connection on another port. For a connection that
    an MCP session holds it says that the session connects again when it needs to, not "daemon stopped". It also says
    when a change to a file, or a read, was cut off.
  - The ids in a listing (`c482136001`, before `c1`) are new for every connection, so an old one is refused and never
    reaches another file. In scripts use the file name or the fileKey.
  - With connections on two ports (`FIGMA_BRIDGE_PORT`), a command without `--client` is refused with the full list
    when several files are open. Before, it went to the one file its own port saw.
- The export changes shape in these places. Pull again to get them:
  - `pages/index.json`: every row has `exportedAt`; `pageSettings` keeps the canvas backgrounds, and `measurements` the
    Dev Mode measurements, of pages a `--page` pull did not read, each entry with `exportedAt` and its file; and
    `pagesRead` lists the pages that pull read. Each page's own `index.json` has its page's (#325).
  - `pageSettings` leaves out only a prototype background nobody set (black at 0% opacity). One set to white or light
    grey is now listed (#391), and so is a background bound to a variable whose colour is a default. It no longer lists
    a page only for the transparent prototype background every new page has (#369). `#1e1e1e` stays listed. A screen
    pulled on its own (`--node`, a selection) records its page's backgrounds too, as `pageSettings` in its own file,
    and the pull says so.
  - A layer pulled on its own records what holds it: `parent` on the export's root, with the holder's id, type and
    name (#331).
  - `manifest` gains `assetsGeometryFaded` and `unreadable`. A layer Figma cannot read is a stub marked `unreadable`,
    and an instance whose properties cannot be read is marked `propsUnreadable` and has no `props`.
  - A text recoloured part by part has no `fills` and no `tokens.fills` on the layer when its parts differ: read
    `runs`. A run in one colour names its variable in `runs[].tokens.fills`. A gradient, image or stacked fill on part
    of a text is in `runs[].fills`, and `font.color` is the fill on top, not the one at the bottom.
  - A rotated or skewed layer has its own width and height in `ownSize`. Two variable collections, or two component
    properties, with one name no longer overwrite each other: the mode is written as `Name (key)`, the second property
    under its whole Figma key.
  - A stroke lists each solid once, and one of width 0 is left out. Gaps, padding, stroke widths and dashes are
    rounded. `tokens.fills` leaves out hidden paints. `--motion` writes the frame's timeline once, not on every layer.
  - `variables.json` has one `hygiene` line for how many of its variables come from a published library, counted over
    the whole file and without a variable that is no library's (#385); it kept the counts of the single screens. Its
    slices gain `sourceFile` and `brands`, and a screen's `.vars.json` gains `exportedAt` and `sourceFile`.
  - A pull prints more: the plugin's own warnings, that a second Figma file's design system replaced the first one's,
    which screens were deleted or renamed in Figma since an earlier pull, and `MISSING:`, `UNDATED:` and `info` lines
    (under Fixed). An MCP result carries them in `wrote.warnings`.
- The verify step judges more, so a screen that passed before can fail or read `incomplete`:
  - Each part of a text in several styles is compared (size, weight, colour, family, line height, letter spacing),
    where only one part was. A line more than 2px higher or lower than designed is a `line-height` row, and letters
    filled with a gradient where the design has one colour are a `color` row.
  - A page whose text is not drawn with the design's font (the page does not load it and the machine has not got it,
    or it was still loading) reads `incomplete`, and names the font. A font whose name only begins like the designed
    one counts as another font. A web font whose file does not load is a `font-family` finding.
  - Design values it does not compare are listed under "Excluded by method", to check by eye: shadows, blurs,
    gradient, image and stacked fills or strokes, dashed strokes, italics, underline and strikethrough.
  - These no longer pass: a see-through wrapper that fades what is in it (one finding, however many layers it fades),
    an image or icon layer the page builds hidden (not measured, which blocks the pass), a tagged layer under
    `opacity: 0` or in a collapsed box (not measured), a character that changes the copy ("25" built as "25%", a high
    finding), words that are in the page but that nobody can see (a high `text` row), and a wrong icon turned by less
    than 5°.
  - `verify-screen --compare` no longer reports changed code as `verified` from old measurements. The code is hashed
    when the screen is measured, and a file edited, added or removed since makes the result `incomplete`. For a file
    written by hand (native), send `--status --phase measuring` before the first capture.
  - `verify-build --status` says `unverified`, not `verified`, for a screen whose current export is missing or cannot
    be read, and for a flow it is part of, with the file named and a message to pull it again.
  - A layer the export marks `unreadable` keeps the verify step incomplete, blocks the audit, and is listed by the diff
    as unknown instead of removed.
- The audit, cross-check and the build check find what they missed, so they can block where they passed:
  - Audit: Semi Bold and Demi Bold text of 18.66 to 24px needs 4.5:1, not 3:1, as WCAG counts that size as large only
    when it is bold (700 or more); a variable font goes by its weight number. A text is judged at its strictest part
    and in each of its colours, not by its first, in the audit and in cross-check (`token-pair-contrast`). Contrast
    takes layer opacity into account, for text and for a control's border: black text at 40% is reported. Text in a
    disabled variant is exempt, as WCAG has it.
  - Cross-check: a token bound in a list, on part of a text, or on an effect, gradient, layout grid or component
    property counts as used, and a collision on one is a blocker, where it was a warning.
  - Build check: a hard-coded `hsl()` or `hsla()` whose value the plan resolved to a token blocks, and a code token
    written in `hsl()` joins the Figma token of the same value in the plan (#291). So do
    another spelling of a token's colour (`rgb(255 0 0)` or `#FF0000` beside `--brand: #ff0000`), Tailwind's
    underscore form, `oklch()`, `oklab()`, `color(srgb …)` and a colour function written over several lines (#405).
    Each spelling is reported on its own, so one that must stay needs its own `allowedLiterals` entry, unless the
    entry's value is the plan row's.
  - `drift-lint` (MCP: `design_drift_lint`) checks the `when` of each `variantOverrides` entry: a property or option
    Figma no longer has is an error, and a warning where the catalog has no option list.
- The MCP server shortens an answer that would fill the conversation. `design_get_component`, a `seedTokens` dry run,
  the page, layer, library and selection lists, a write's reply and long errors could each be more than 350,000
  characters. A shortened one is still valid JSON, says how much each list is missing, and names a file in
  `design/export/replies/` with the whole answer (`design_get_component` names the component's own file). What the
  CLI prints on stdout is still whole. An unknown or ambiguous page name lists at most 40 pages, the note about many
  layers of one name gives the first 20 ids, and `dtwin` prints the first 50 hygiene lines or warnings of a listing, a
  screenshot or a pull and says where the rest is.
- The plugin window tells three things apart that all read "token rejected" before: a wrong token, a dtwin that is too
  old, and another program on dtwin's port. It goes on trying the other ports meanwhile. It no longer offers Cancel
  while an agent's edits are being applied, as a write cannot be stopped partway.
- `capture-page` writes text that asks for `monospace` alone in Courier New, under Added. A list item whose words are
  all code has its marker in the item's font, on every platform; it was in the code's.
- `dtwin seed` refuses a `components.json` it cannot read, and exits 2, where it replaced the file (under Fixed).

### Removed

- Figma plugins older than 0.2.0 can no longer connect. They put the bridge token in the connection address, which
  Figma's console logs; 0.2.0 announced the end of that. Such a plugin says "token rejected", and pasting the token
  again does not help. Reopen the plugin in Figma, with **Plugins → Development → Hot reload plugin** on. If it still
  says so, `dtwin plugin status` says which folder it must be imported from, and whether to run `dtwin plugin update`.
  The bridge's log, `dtwin doctor`, `dtwin list clients`, "not connected" errors and `dtwin --show-token` say this too
  while such a plugin is trying to connect. A script that puts `?token=` in the address gets an HTTP 401 (#290).

### Security

- The Figma plugin and the bridge now prove to each other that they hold the bridge token before anything else is said.
  The plugin never sends the token, and it runs no command and sends nothing about your file until the bridge has
  proved itself. **Update `dtwin` and the plugin together**, then restart dtwin (`dtwin --stop`, and Claude Code): the
  new plugin does not connect to an older dtwin and says "update dtwin". The new dtwin still accepts plugins from
  0.2.0 to 0.3.1 until 0.5.0.
- The bridge takes its port on `[::1]` as well as `127.0.0.1`, and reports the port as in use when another program has
  either.
- Connections that never finish the handshake can no longer keep the plugin from connecting: a new one replaces the
  oldest one waiting.
- Every agent write that changes a main component, or a layer inside one or inside a component set, now waits for your
  Apply, even with "Review each change first" clear, whichever operation makes the change. The card names the component
  and how many layers follow, and a dry run reports the same. "Allow edits" is still required for any write. Update the
  Figma plugin and the CLI together.
- `dtwin token rotate` and `dtwin token forget` now take effect in what is already running. Plugins connected with the
  earlier token are disconnected, within about 2 seconds when the command cannot reach the bridge itself. An MCP server
  needs no restart: its next tool call uses the token that is saved now. `dtwin serve` stops, so start it again. After
  `forget`, an MCP server's tool calls say to run `dtwin token rotate`; it never goes back to the deleted token or makes
  a new one by itself. A token set with `FIGMA_BRIDGE_TOKEN` or a token file works as before.
- A first run that finds a token another process has saved in the meantime uses it, instead of replacing it.
- The check an SVG drawing passes before Figma imports it is stricter:
  - The 5,000-element limit counts what is drawn once every `<use>` is expanded, and a reference that draws itself is
    refused. What patterns, masks, clips and markers repeat is limited too.
  - A `<style>` holds CSS text only: an element inside one is refused. So are `xml:base`, `srcset`, CSS image functions
    and entities XML does not define. The message says what to change.
- What a field hides never leaves the page. `capture-page` writes text hidden by CSS (`-webkit-text-security`, a masked
  account number for example) as the dots the browser draws, in a form field and outside one; its real characters
  reached the spec and Figma. A password passed as a property to a mapped component went into the instance, and a
  verify report could hold one in an element's selector or an accessibility snapshot. All of them now have dots.
- The Homebrew install gets fixed versions of 7 indirect dependencies (`@hono/node-server`, `body-parser`, `cross-spawn`,
  `fast-uri`, `hono`, `ip-address`, `qs`), which clears the 20 advisories `bun audit` listed. None is known to be
  reachable through `dtwin`. With npm, upgrading gets fixed versions too. With bun, an upgrade can keep the old ones: run
  `bun remove -g @design-twin/dtwin`, then `bun add -g @design-twin/dtwin`.

### Added

- `dtwin` commands and MCP sessions share one connection to Figma (#489). A command, `dtwin serve` or a session started
  while another was running exited with "port in use", and so did everything started while a plain `dtwin pull` ran.
  Now the first one holds the connection and the others use it.
  - When the one that holds it ends, or is killed, the others go on: a read that was running is sent again, and the
    next command waits for the open files to reconnect. A `figma_write` that was running is not sent again, and its
    error says to look at the file first.
  - Two Claude Code sessions that start at the same moment share one bridge: the one that finds the port taken looks
    for the other's for up to 3 seconds. A port held by another program is still an error; it says so at once and names
    the ports to use instead, and commands use a connection dtwin already has on another port.
  - A terminal and an MCP server with different `TMPDIR` or `XDG_RUNTIME_DIR` values find each other when both use the
    saved token, and on macOS an MCP server started without `TMPDIR` finds the `dtwin serve` a terminal started. When
    no daemon is found on a port in use, the error says which socket was looked for.
- With connections on two ports (`FIGMA_BRIDGE_PORT`), every open file is found from every command and session that
  uses the same bridge token (#314). Before, each saw only the files on its own port.
  - A command goes to the file it was meant for or is refused, also when a connection ends, is replaced or stops
    answering. While a file may be open that the list cannot show, a command that does not name its file is refused,
    and the message and the listing say why. Opening the plugin again is enough to go on, unless two files have the
    same name or the session could not check the connection in the last 5 seconds before it ended. Then use the id
    from the listing, or wait 3 minutes 10 seconds.
  - One case is not noticed: a different file with the same name as the missing one, whose plugin is opened while that
    one is missing or in the 5 seconds before, is taken for it. With files that share a name, use the id or the fileKey.
  - The files of a connection with another token, or of a dtwin of another version on another port, are not used. The
    listing, `dtwin doctor` and `dtwin status` name that connection and say what to do. Two sessions with different
    tokens each keep working with their own file. On Windows a connection with another token cannot be found, so it is
    not named.
- What you change by hand while Claude Code edits the file is kept:
  - **Put back** restores only what still is as the preview left it. Words you fixed, a colour, a child's width, a
    variable's value or anything else you changed meanwhile stays, and the window and Claude Code are told what was
    kept. The same goes for a write that fails partway.
  - Sending a keyed screen again with another font or font size changes the text in place, so your words, your colour
    and its id stay. A text that still has to be built anew takes over the words, colour and name you gave it, and the
    reply says so; when it cannot, the write is refused. A font you set by hand on such a text is not kept, and the
    reply says that too.
  - Removing one child of a keyed screen no longer rewrites or rebuilds its same-named or unnamed siblings. Sending a
    screen again with a layer added or rebuilt moves none of the layers around it, and two layers rebuilt and swapped
    take each other's places.
  - Sending a component again keeps the property changes you made by hand: a default or a list of suggested components
    you changed stays unless the new spec changes it, and so do a property you added and a name you gave one. Before,
    every default went back to the spec's and added properties were deleted. The reply, the dry run and the review card
    say what was kept, and the card shows each default the write replaces and each property it deletes.
  - A layer you approved for deletion is not deleted when you edit, move, lock or swap something in it in the moment
    before the delete: the card comes up again with the file as it is (#321). One swap is still not seen: an instance
    you named by hand, swapped in those milliseconds between two components that have no layers and look the same.
    When more than 1,000 changes reach the plugin while such a card waits, it asks once more and says why.
    A page such a card waits on is watched for changes too, not only pages you had opened: the docs now say so.
- The review card says what it left out:
  - When a design sent again rebuilds a layer, what you had set on that layer by hand and the new one will not have
    (#320): a text's font, size, line height, letter spacing, case, underline, text style, link, list, paragraph
    spacing and alignment; a text's or a frame's stroke, effects, size, rotation, constraints, blend mode, opacity and
    visibility; a frame's fill, corner radius, auto-layout and clipping; and what was overridden inside an instance or
    on it. Prototype links on a rebuilt layer are lost too, whoever made them, and the reply tells the agent to send
    them again. A card names five such layers and counts the rest; the reply lists them all. Still not checked: edits
    inside a drawing or a copy, and a layer you moved by hand. A dry run does not say what would be lost.
  - A colour's opacity ("#3b82f6 → #3b82f6 at 50%"), the variable a value is bound to, how many layers a re-sent
    design removes, and "what uses it could not be read" instead of "nothing uses it yet". Long texts that start alike
    are shown where they differ.
- `figma_write`:
  - Sending a component set again with a variant column renamed, added or dropped works, and so does swapping two
    variants' values. It was refused with "changed while the write was being applied". Variants keep their ids and
    instances follow.
  - `runs` take `paragraphIndent`: how far a paragraph's first line starts in.
  - `ops` sent as a JSON string is read.
  - A dry run reports variable names Figma refuses (with `.`, `{` or `}`, an empty part, or a part that starts with
    `$`) and negative widths, heights, font sizes and padding.
  - `replaceWithInstance` keeps the replaced layer's hidden state, opacity and prototype links, and lists what it
    cannot keep: links to the layer, links on layers inside it, the flow it starts, a link that starts on drag.
- One layer Figma cannot read no longer stops the whole pull. An instance of a component set with errors (two variants
  with the same values, say) failed it with a message that named no layer. That instance is now exported without its
  `props`, and any other such layer stays in the tree as a stub, each with a warning that gives its name and id. A
  `--node` pull of that layer alone still fails, now naming it, and leaves the files on disk as they were.
- `design-diff` uses a pulled layer's `parent` (#331): a move on the page, in a section or of a variant in its
  component set is no change and gets no warning, nor does a move the holder's auto layout made. A move inside a frame
  that was not pulled is a change of `x`/`y`, where it was only a warning. A layer taken into another frame or out of
  one is a change of `parent`, as are a layer above it going to 0% opacity, auto layout starting or stopping to place
  it (`parent.auto`) and its place in that frame's order (`parent.index`). An export from before has no `parent`: it
  is still compared, and the warning says which export lacks the record.
- `design-diff` reports renamed variables and collections, and changed scopes, code syntax and descriptions, instead
  of "Nothing changed". `variables.json` takes a variable's new name too.
- `dtwin seed` reads Code Connect batch files (`*.figma.batch.json`), in both forms Figma documents. It skipped them
  without a word. It also warns about what it could not use: a broken batch file or entry, another Code Connect file
  it could not understand, and a mapping it left out (no component name, or a name another component has).
- `dtwin outline` reads the files a `--page` or `--all-pages` pull writes, not only `--node` ones, and its first line
  shows the layer's real name. `dtwin list` includes text on a path and repeat groups, and says which other top-level
  layers it leaves out.
- `dtwin doctor --wait N` waits for the plugin when `dtwin serve` or Claude Code's MCP server holds the bridge too,
  asking every second. `dtwin init --mcp` and `dtwin doctor` understand `${VAR}` in a `.mcp.json` entry; a working
  entry was reported as broken and replaced with this machine's paths.
- A flow of several screens checked as one (`verify-screen --expect a.json b.json`) can read `verified`. Before,
  `verify-build --status` always said the design had changed. It checks every screen the flow was built from and names
  the one that changed or is missing; a screen nothing was measured of makes the result `incomplete`, and screens that
  share a node id are refused. When the screens have a plan each, a change to one plan's files reopens the others
  straight away.
- `verify-screen` reads white space, and the parts of a text, as they are drawn (#517, #524):
  - New rows: `line starts` (medium) for a first line the page indents, an item further in than the others, or em
    spaces that start the next row in Figma; `word-spacing` (low); `color of 'two'` and the like for a part in another
    colour, size or weight (of more than five, the last row is for all that are left); `opacity of 'two'` (medium) for
    a part something fades; and a low `text` row for an empty line, a line height, a paragraph or list spacing, or a
    gap between words that the page leaves out, adds or makes another width.
  - A page that makes the design's spaces another way (a padding, a margin, a `text-indent`, a `gap`, blocks for line
    breaks) gets no false row, and no-break, wide, em and thin spaces at the ends of a text or a line no longer give
    false `x`, `width` or `text (invisible character)` rows.
  - What was not measured in Figma is listed under `unverifiable`, with the reason: wide spaces in another font than
    Arial, spaces at the ends of Arabic lines, a tab that is not as wide as a space, a turned text in blocks, and a
    text of more than 50,000 characters, which is not read line by line.
  - A character without a width (U+200B, a soft hyphen) on one side only is a low row. It was a high one.
- `capture-page` writes more of a page as the browser draws it. The report counts what Figma cannot show, and its
  summary line says how much was skipped, dropped and approximated at each width:
  - **Pages with code now capture on a Mac, with the code text in Courier New.** A `<pre>`, `<code>`, `<kbd>` or plain
    `<textarea>` was written in Courier, which Figma does not offer on a Mac, so `figma_write` refused the whole
    screen. Text that asks for `monospace` alone, or names a font before it that the browser lacks, is now written in
    Courier New (Bold from weight 600, Italic when slanted), with the line height the browser drew. Each such text is
    counted under `approximated` as `generic-font`, and the report's `notes` say which font stands for which; if the
    file has no Courier New, that is the font to enable. `capture-page --verify` compares such text as Courier New. A
    page that names Courier itself is still written in Courier and refused; the notes now say so before the write.
    Pages that name fonts the browser has are written as before.
  - Form controls: the dots of a password field, the options and group labels of a list box, the browser's own word
    on a submit or reset button, the arrow of a `<select>` and a text area's resize handle as small pictures, a
    `<meter>` or `<progress>` bar as a picture, the border and corners the browser draws on a control the page gives
    none (a button had a 2 px black border and square corners), a placeholder in its own size, spacing, case and
    opacity, and each control's words where the browser draws them. A button as wide as its label shows the whole
    label ("Save" could show as "Sav"). Every border drawn in another style than solid, or in several colours, is
    counted as approximated, on any element, as is a `<fieldset>` whose border makes room for its `<legend>`.
  - Text: bold, slanted, underlined, coloured, bigger or smaller words keep their style, and words in separate inline
    elements their own size and weight. `word-spacing`, `text-indent`, `::first-letter`, `::first-line`,
    `initial-letter`, CSS `zoom` and an even `scale`, CSS columns, hyphens, `text-wrap: balance` and the padding,
    margin, border, background and `opacity` of inline elements (a `<code>` chip, a `<mark>` highlight) are kept. Where
    nothing else can hold the room of a padded word, the text gets one character without width, U+2060;
    `verify-screen` compares without it. Preformatted text keeps its line breaks, indentation and repeated spaces,
    with a tab as the spaces up to its next tab stop. An older plugin refuses a captured text with an indent.
  - Wrapping: text breaks at the same words as on the page, beside a block, an icon or a float too, and text that just
    fills its box no longer breaks inside a word (#492). A line that would need more room than Figma has is counted as
    `tight-text`. Texts of up to 20,000 words get this.
  - Layout: floats look as on the page, with a text written as one text for each width it runs at, and a drop cap. An
    item with an `align-self` of its own is in a frame, `aligned`, that places it, and the last item of a full wrapping
    row or of a grid is in a frame of its item's size, so it no longer drops to the next line (#395). End-aligned flex
    containers keep their auto-layout in Chromium 159.
  - New counters in the report: `generic-font`, `justified-line`, `hyphen`, `float-text`, `float-order`,
    `inline-paint`, `inline-box`, `tight-text`, `transform` (an uneven scale, a turn, a skew), and counts for the
    height of a raised or lowered word, a gradient in a word, the styles of a text with more than 500 differently
    styled parts, and texts of several lines with a bigger word in one. The options a list box is scrolled past are
    counted as skipped, and a label or an arrow that cannot be read as dropped.
- `capture-page --verify` can pass a page with a form control, and compares more:
  - An `<input>`, `<select>` or `<textarea>` is compared with the frame it was captured as, and the value or
    placeholder it shows with the text inside. Before, such a page was always incomplete. The arrow of a `<select>` and
    the picture of a check box, slider or date field are listed as not checked.
  - In a text with several styles, each part's colour, size, weight, slant, font, spacing, case and underline are
    compared, as are the space between words, the lines' indents and the place of an item that aligns itself. A fill,
    a border, rounded corners or a picture the file has lost is a difference, as are a text moved up or down, a hidden
    or a turned layer, a change of case, and a page that shows more elements, shadows or gradients than when it was
    captured.
  - What it cannot compare is said beside the verdict, also on a pass (`NOT COMPARED — look at these by eye`).
  - Capture the page again first: the page map now says which part of an element's words a text is.

### Fixed

- Writes (`figma_write`):
  - A batch that fails leaves the design as it was before it, also around what it changed, and names what is not
    back. Resized texts, layers held to a frame's edges, layers beside a changed instance, layers moved in or out of
    an auto-layout and stretched groups could come back moved, mirrored, in another order or in another size; a text
    could stay cut off or lose a variable, a grid its rows and columns, an instance its hand-made changes. A preview
    that is put back does the same. What you change while the batch waits keeps your value and is named, and what
    Figma lets no plugin put back (OpenType features on a part of a text, say) is named in the error.
  - The dry run and the review card of a variable edit count the layers that show the variable, a text recoloured part
    by part and a gradient included. The edit itself was right.
  - Writes go by the paint a recoloured text shows. A `patchWhere` by `fill` or `variable` matched it by the colour it
    had before, a keyed re-send did not see the new colour as a hand edit, the review card gave the old colour, and
    `tokens: {fills: null}` painted the old colour back on. A text in several colours matches a `variable` rule only
    when a part of it shows that variable.
  - `bind: true` no longer binds a text to a text style when some of its words (`runs`) are in another family, size,
    line height, spacing or case; those words lost theirs.
  - A centred or right-aligned text that sizes to its content, and a middle- or bottom-aligned one of a fixed width,
    stay where their spec says when a text style, styled words, other words or another width change their size. A
    text you moved by hand stays where you put it.
  - Re-sending a design by key counts each layer it removes once in `removed`, and no longer fails when its
    auto-layout and `strokesInLayout` are both left out.
  - A batch that makes a frame or a text and then moves another layer to a numbered place ran twice once its card was
    approved (#321). The result was right.
  - Sending a design again no longer freezes the plugin on many nested unnamed frames, and is several times faster
    with hundreds of changed rows or texts; so are `setText`, `createText` and copies on many texts. The plugin loaded
    a font it already had again for every text.
  - A JSON token file (`seedTokens`) or spec (`treeFile`) saved with a UTF-8 byte order mark is read. An sRGB colour
    with a component outside 0 to 1 is listed in `unmapped`, and a CSS `color(srgb …)` with such a channel in `partly`
    as clipped; both were seeded or clipped without a word. Token files with very long white space, comments, digits
    or escaped quotes no longer take seconds or minutes to read.
  - `seedTokens` rounds an `hsl()` channel halfway between two steps up, as browsers do: `hsl(0 75% 40%)` is
    `#b31a1a`, where it was `#b31919`.
- The plugin window:
  - It no longer stays on "Exporting…" after a pull from the CLI or an agent, and no longer says "Export cancelled —
    nothing was delivered." after a write whose edits are in the file.
  - Clicking Cancel just as an export ends no longer stops the next one waiting, and a cancel during a screenshot no
    longer returns the picture.
- Pulls and the export:
  - A pull no longer loses what earlier pulls into the same directory wrote: a `--page` pull keeps the index rows of
    screens pulled with `--node` and of other pages; two pages whose names become the same directory each get their
    own; two pulls at once take turns writing; a pull of one page keeps the library variables earlier pulls found. A
    `variables.json` or index that is not valid JSON is kept as `<file>.broken` and rebuilt, with a warning, where it
    was silently started again. A page pulled again has only what that pull read: to keep its measurements, pull it
    with `--measurements` again.
  - `variables.json` keeps every library brand. A pull of a screen that uses one brand dropped the values of the brand
    an earlier screen used. A brand that a pull did not read keeps its overrides and follows a changed base. A brand
    deleted from the file is removed from `variables.json` and `design-system/tokens.json`, and the pull names it; a
    library brand is kept until a pull reads it again. `variables.json` no longer keeps a `hygiene` warning about a
    variable you fixed and pulled again.
  - An older export of a screen is no longer read as its current design (#376). When a newer export's file is lost and
    an older one is still on disk, its index row stays and the pull names both files on a `MISSING:` line, or says on
    an `UNDATED:` line that it cannot tell which is older. A row without a date (from 0.3.1 or earlier) counts as the
    older one. When only `pages/index.json` is out of date, the page's own index decides. `resolve-screen` warns on
    stderr, with the same row and exit code as before, and `dtwin outline`, `plan-skeleton`, `audit`, `cross-check`,
    `verify-screen --expect`, `design-diff` and `verify-build` name the missing file and the pull that brings it back.
  - A pull no longer warns that vectors at 0% opacity "fell back to raw geometry" (#486): Figma gives no SVG for a
    layer that does not show. They are on an `info` line of their own, and the warning names only vectors that show. A
    layer pulled on its own at 0%, or under a layer at 0%, gets a warning that its reference picture may be blank. An
    icon at 0% opacity keeps its paths, no longer counts as a failed asset that blocks the audit, and has the same
    layers with and without `--no-assets`, as do the layers in an icon frame with no width or height.
  - Prototype conditions name their variables, library slot properties keep `preferredValues` and `slotSettings`, and
    inlined paths keep their fill rule.
  - `--node` with a page's id says it is a page and what to run instead. A screenshot that fails says why.
  - `dtwin changes` (MCP: `figma_get_changes`) no longer lists a library's styles as created, which could push real
    edits out of the feed, nor a style after Undo removed it.
- The bridge and the CLI:
  - A pasted link is read from the file it points at, or the command is refused with both files named (`--node`,
    `--children`, `--screenshot`, and the MCP tools that take a link). The same id in another connected file was read
    instead. A link from before a file was renamed is refused: pass the bare id, or name the file with `--client`.
  - A file renamed while its plugin is connected goes by its new name within about a second, and `dtwin list clients`
    and `figma_list_clients` show the page that is open now.
  - A `dtwin serve` that is busy for more than 1.5 seconds no longer counts as stopped. `dtwin --stop` said "no daemon
    is running" and exited 0 while it ran on. Commands now wait up to 10 seconds for its answer; if none comes,
    `--stop`, `--serve` and `--daemon-status` say so and exit 1, and `dtwin doctor` no longer reports "none running".
  - Large replies through `dtwin serve` or a shared MCP session no longer get slower with the square of their size:
    40 MB took about 2 seconds, during which the daemon answered nobody else, and now takes about 0.1.
  - The log of `dtwin serve` and of the MCP server writes a line again only when what it says has changed. When two
    plugin windows are refused, one no longer hides the other: the limit counts for each wrong token and each window,
    at most eight of either in 30 seconds.
  - An older `dtwin` no longer replaces the Figma plugin a newer one installed; `dtwin plugin status` and
    `dtwin doctor` say the copy is newer. This holds from 0.4.0 on: a dtwin 0.3.1 that starts a bridge still writes
    its own plugin files over the copy.
  - `dtwin doctor` explains every exit code 1: with no token the plugin check is a ✗, and when it could not run because
    the port is held, the last line says so. `dtwin init --dry-run` with no token says it would create one.
  - `dtwin serve` names the port it holds, not always 8787, and `dtwin init --mcp` goes by `FIGMA_BRIDGE_PORT` too.
- `tokens`:
  - A text token can no longer break `tokens.css`: an unclosed `[`, a bare `!`, and a malformed `var()`, `env()`,
    `attr()`, `if()` or custom function call are written as CSS escapes, with a warning that names every mode and the
    brand. The browser dropped such a token, or the rest of its block. Well-formed values stay as they are.
  - A folder where one of its files goes, an output path that is a file or goes through one, and a file named `tokens`
    in the output folder are named in plain words; the run writes nothing and exits 1. These ended in a stack trace
    and could leave files behind. `tokens --native` exits 2 for a style file it cannot read before it writes anything.
  - It no longer warns that a font family "contains CSS-structural characters" when it only put the name in quotes.
  - `design-diff --against <file>` with a file that is missing or not JSON says so in one line.
- `dtwin seed` no longer replaces a `components.json` it cannot read (merge conflict markers, a trailing comma, a list,
  not UTF-8), which lost every `import` and `props` written by hand, nor ends in a stack trace on an entry that is not
  an object. It names the problem, writes nothing and exits 2. It also stops when you saved the file while it was
  scanning, and reads a file with a UTF-8 byte order mark.
- `capture-page` no longer loses, doubles or moves content without saying so: a picture saved as a screenshot shows
  that element alone; content that does not show is left out, and a see-through text no longer comes out black; text
  in a shadow root, list markers, a textarea's line breaks, every background image and text cut off with an ellipsis
  are kept; text a button, a table cell or a grid centres stays where the page draws it; the page is scrolled through
  once before it is read; a text with an empty line is as tall as on the page; and a very long text after a block or
  an icon no longer takes the page read past `--timeout`. A `--root` element with no background gets the colour the
  page shows behind it, and a page that is dark by its `color-scheme` alone is no longer white.
- `capture-page --verify` passes a page that matches (#515, #529, #520, #324, #539). Texts with styled words, lists,
  floats, drop caps, emoji, pictures, a page without a background and content shown only when scrolled to were
  reported as different or incomplete.
- A component with two properties of one name (a variant `State` beside a text `State#4:0`) is written by
  `capture-page`, and compared by the drift check, property by property when the component map has both keys. A
  property the map lists under a whole key is always written under that key, and the drift check warns when Figma's
  key for it has changed.
- The verify step:
  - It no longer reports a text that is built right (#546, #550, #551): a see-through colour drawn with `opacity`, a
    text that hugs its words where Figma's box is a pixel wider, a letter spacing of more than about a pixel, a colour
    set with `-webkit-text-fill-color`, a web font on Linux, styled words that are all an element says, and
    preformatted text that starts or ends with spaces (#480). Where nobody can say whether a text's width or start
    differs (the machine draws it with another font, a sign the font does not hold, raised or lowered letters), it is
    listed to check by eye, which alone does not keep a page from passing.
  - Fewer false alarms: a layer measured on an element tagged as another layer because the words match, the shared
    line of a collapsed table border, an icon turned by CSS (now unverifiable, also when it is the right icon), a layer
    that fades or slides in and keeps its last state, a date field's placeholder colour, a fully transparent stroke or
    fill, an icon colour read from its `<mask>`, and a note about `mapModule` paths when run from the wrong folder.
  - Of several solid fills, the colour they show together is expected. A colour at most 1 step out of 255 off in each
    channel is rated low instead of high.
  - The behaviour checks no longer fail the other tabs and radios of a group, a focus ring on a field's wrapper, a
    dialog that moves focus within a second, an accordion inside a dialog, or a tooltip that takes the first Escape.
  - The build check that runs when a screen build stops is no longer skipped when the session's shell is in a
    subfolder of the project or outside it.
- The audit and cross-check:
  - They no longer report what nobody can see (#506): a border, fill or text at opacity 0, fully transparent or under
    an opaque paint is no token pair, and its variables count neither as colours in another mode nor as missing. A text
    of only spaces draws nothing either. For a fill or border switched off in Figma, pull again.
  - A screen that uses the right variable is no longer blocked by a `token-name-collision` because the design system
    has another variable of that name, and `foreign-token-library` looks at this screen's collections only. A layer
    named "Placeholder" is not a loading state, and "1,500 customers" is not an error state.
  - A whole text painted with a gradient or an image gets "check by eye" (`contrast-manual`). Cross-check judges the
    variable of each part of a text, also where two variables are equal in the mode drawn, and the variable on top
    where an opaque solid hides another.
- The build check and the hooks:
  - The Stop hook's "declared nowhere" warning no longer names a colour token declared in a source folder called
    `design`, in a Sass, Less or Stylus file, or under a name Sass or Less puts together (`--color-#{$name}`). In
    those files it now also reads what follows `url(//host/x)` on the same line, for raw colours too, and a name
    inside a string no longer counts as declared.
  - A call to another function (`custom-hsl(…)`), an HTML character such as `&#169;`, a fragment, a bit mask and a
    colour in an `@supports` condition are no longer taken for raw colours, and more ways to define a token are
    recognised (#405, #420).
  - The visual-verifier's guard refuses a pattern kill or an install inside `if`, a loop, `{ … }` or a function, and a
    kill through a variable. It no longer refuses `command -v yarn`, `kill -0` or `pkill -P $DEV_PID`.
- Updating a built screen after a design change:
  - Re-running the plan (`plan-skeleton --out`) asks again about a token once the hidden layer that used it is shown,
    and about an instance swapped for another component. Your own answers stay.
  - `design-diff` no longer lists a moved frame as a change, nor an icon's layers as removed or added when the icon is
    one file in one export and its layers in the other, or when one pull used `--no-assets`. It no longer says
    "Nothing changed" when one of two same-named library brands changes, and prints a value only one side has as `—`,
    not `undefined`.
- Docs that no longer matched the code are corrected, among them the `figma_write` op count and op table
  (`replaceWithInstance` was missing, #411), the MCP options, custom stack profiles and the README's command table.
- For those who work on Design Twin itself: re-running a release no longer fails on an existing GitHub Release,
  `bun run release:bump` refuses a version npm would refuse, and the timed tests no longer depend on the machine's
  speed (#297).

## [0.3.1] - 2026-12-22

### Fixed

- A pull no longer stops with `ENAMETOOLONG` when a layer, component, page or icon has a very long name. The name part
  of the file or folder is shortened and ends in a short hash of the full name, and the node id stays whole. Other
  names keep their file names, except a few very long ones that only just fitted before (a screen or component file name
  over about 180 characters): the next pull writes the shorter name and leaves the old file, which you can delete. For
  long icon names, update the Figma plugin too.
- `dtwin` refuses a flag that takes one value when it is given twice with different values, such as
  `--node 1:2 --node 3:4` or two `--client`s. It used to use the first and ignore the rest. `--page` is still
  repeatable.

## [0.3.0] - 2026-12-22

### Added

- `dtwin pull --fallbacks` (MCP `fallbacks: true`) renders a 2x PNG of each visible node whose look code cannot draw: a
  noise, glass, texture or shader effect, a shader paint, a progressive blur, a diamond gradient, a linear-burn or
  linear-dodge blend, or text on a path. An icon or other container flattened into one asset gets one when a visible
  layer inside it qualifies. The node's `fallback` points at it (`assets/<id>_fallback.png`, covering its `renderBox`
  when it has one) and keeps its children and fields, so a builder can use the picture only where that effect
  matters. `<Screen>.assets.json` lists these under `fallbacks`, outside `count` and `totalBytes` (#245).
- Pulls now include Figma's 3D transform settings (a beta Figma feature): a layer's `transformOrigin` (the point its
  3D transform pivots around), its `transform3d` (Z translation and X/Y/Z rotations, back-face visibility) and a
  frame's `scene3d` (perspective and preserve-3D). Each appears only when it differs from Figma's default, so files
  without 3D work pull exactly as before, and a Figma version without these settings changes nothing. The build-screen
  field reference maps them to CSS `transform-origin`, `transform`, `perspective`, `transform-style` and
  `backface-visibility`. A new build-screen motion card (`references/motion.md`) tells the building agent how to read
  a screen's prototype animation from the export (transitions, the `--motion` keyframes, the 3D fields) and the rules
  for building it: the export's timings and curves verbatim, a 2D rotation track given the stack's rotation sign like
  a static rotation, each element's own transform origin, each animated value in its own transform slot (an absolute
  track replaces the static value, an offset track adds to it) instead of applying it twice, no invented motion, and
  reduced motion honoured. A hidden graphic no longer reuses a visible twin's file when their 3D settings differ, or
  when the twin comes from an older pull whose SVG already has a 3D pose drawn in but whose layer does not say which
  pose. On an exported icon or picture (an `asset` leaf), the 3D pose goes under `sourceTransform` with the rotation
  and flip, because Figma already draws it into the file (an SVG sized to the posed shape, wrapping the flat artwork
  in a CSS 3D transform), so a builder does not apply it twice; a renderer without `foreignObject` support copies the
  file's inner flat artwork out or uses a PNG. The motion card also says how keyframes combine with the static value,
  as measured in Figma: no operation means absolute values, `offset` adds to the static value (0 being the rest pose),
  `scale` multiplies it (#245).
- Two offline reads of an export on disk. `get-component --diff` (MCP: `design_get_component` with `diff: true`)
  shows how a component set's variants differ from its default variant: only the changed fields per layer, layers
  matched by name, plus which property value changes what (`State=Hover` → `fills` on `Background`). The new
  `flow-map` script maps the app's screen flow from the prototype links: flow starts, each screen's inbound and
  outbound links and overlays, destinations that were never exported, and exported screens no flow reaches. Each
  frame inside a section counts as its own screen, and a component set on the page is never called unreached. Each
  page's `index.json` now keeps that page's flow starts (`flows`), so a later `--page` walk no longer drops an
  earlier walk's. (#245)
- An instance scaled with Figma's scale tool (K) carries `scaleFactor` in the export. Figma reports every value under
  it already multiplied (size, radius, stroke, padding, gap, effects, font size), and nothing said so before: a builder
  now knows the instance is its component drawn ×n, and either scales the base component or uses the values as they
  are, never both. A plain resize keeps 1 and writes nothing. The outline shows it, and a screen diff files a change
  under `component`. (#245)
- A live change feed. From the moment it starts, the plugin keeps what changes in the file: nodes created, changed
  (with the properties) and deleted, and styles, from this client or a collaborator. `dtwin changes [--since <cursor>]`
  and the MCP tool `figma_get_changes` print a summary per node and style plus the records, and a cursor to pass back
  next time, so an agent re-pulls only what changed. `dropped: true` says changes were missed (the feed keeps the last
  1000, or the cursor is from another plugin session). Only pages that have been the current page since the plugin
  started are watched, and a delete names only the removed top node. (#245)

### Fixed

- The README's demo loop (`assets/demo.gif`) shows the current flow: `extract` pulls the frame, `audit-design` reviews
  it from disk, `build-screen` and `verify` take the screen name, and the fix comes between two `verify` runs (verify
  itself never changes code; the demo's one medium spacing mismatch grades `incomplete`, not `fail`). It also shows
  the plugin window as it is now.
- The README, the CLI README and the help skill no longer say the design goes to your coding agent "and nowhere
  else" or "only". The plugin sends it only to the bridge on localhost. What the agent then sends to its model is up
  to the agent.

## [0.2.2] - 2026-12-19

### Added

- `figma_write` can write effects. A `createTree` frame or text takes `effects` (drop and inner shadows, layer and
  background blurs) in the same shape an effect style row uses, each field optionally bound to a variable through
  `tokens`, and `styles.effect` links an effect style by name, key or id. A `patch` sets both too, a keyed re-send
  updates them in place, and a failed batch puts back the effects and effect style a node had. With `bind: true`, a
  node's effects bind to the one local effect style whose effects equal them; two equal styles stay raw and are listed
  as ambiguous. Only a style whose effects are all visible, normal-blend, unbound shadows or plain blurs is a
  candidate, and an effect style whose shadow colour is authored in another colour space (Display P3, OKLCH) is never
  one, since Figma gives it projected into the document's profile (paint styles still match on that projection). Every paint or effect style bind is now listed in the reply's and the dry run's `bind.styles`. A shadow's
  `spread` on a text, or on a frame without both `clip: true` and a visible fill, is accepted with a warning: Figma
  keeps it undrawn on such a frame and drops it on a text (a spread from a linked effect style is not checked); effects are set after the fills, fill style and clip (#237).

## [0.2.1] - 2026-12-19

### Added

- A read keeps the geometry of two node types it used to drop. A `TEXT_PATH` (text on a curve) now carries
  `textPath`: the curve as SVG path data in the node's own space and where the text starts on it, so it is no longer
  read as straight text. A `TRANSFORM_GROUP` (a repeat group) now carries `modifiers`: each repeat's kind (`linear`
  along an axis or `radial`), count, offset and unit; its `children` stay the source layers, drawn once.

- A captured page now fills an instance's slots. When a component map entry maps an instance-swap property
  (`kind: "instance"`, with its `codeProp` or `slot`), `capture-page` sets it to the Figma component the map names for
  the code component in that prop. That component can be passed as an element (read from a React dev build) or as a
  string naming it (`data-props`). A slot the code leaves empty, or fills with a component the map does not name,
  keeps its default and is named in the capture report. `figma_write`'s dry run now has `slotsLeft` on each
  `createTree`: how many instance-swap properties its instances leave at their default, with a few named (a library
  component's instances, whose slots are not read before it is imported, are counted as `unread`). A tree
  spec's swap to a library component by key no longer has to be in the file already: it is imported with the batch.

- `figma_write` `bind: true` now binds to paint styles too. A node's one solid colour (or one stroke colour) that no
  variable matches binds to the one local paint style equal to it, through the tree spec's new `styles.fill` /
  `styles.stroke`. A variable always wins, two equal styles stay raw and are listed as ambiguous, and the dry run
  counts them. Only a style made of exactly one visible solid paint is a candidate: one with an image, gradient or
  video paint, or several paints, is skipped. Effect styles are not bound, since a tree spec writes no effects. A
  `createTree` spec and a `patch` can also name a paint style themselves (`styles: {fill, stroke}`), and a keyed
  re-send moves a node to another paint style, or off one, in place (#237).

- `figma_write` has a new op, `replaceWithInstance {nodeId, component, props?}`. It replaces a frame built by hand as a
  copy of a component (a captured page's candidate occurrence, or a detached instance) with an instance of that
  component. The instance takes the frame's place (parent, order, x/y, fill or fixed size) and carries over the variant
  values the frame's name spells (`Size=Large`), then `props`, then every text that differs. A text wired to a text
  property is set through the property; any other text becomes an override. Its dry run lists, for each swap, what is
  carried over and what is lost with the frame (`swap`). The frames are removed after every instance has landed, so a
  failure before them puts the batch back whole, and the batch is one Undo. A swap of a frame the plugin did not create waits for
  the designer's review, like a delete. A batch with a swap holds only swaps.

- `figma_write`'s `seedTokens` now reads a CSS file of custom properties (`tokens.css`, Tailwind's `theme.css`, any
  `.css` file) as well as DTCG JSON. `:root`, `html` and `@theme` give the base values; `[data-theme="…"]`, `.dark` /
  `.light`, a class on `:root` or `html` and `@media (prefers-color-scheme)` give the theme's modes, and another `data-`
  attribute a set of modes of its own. Untouched tokens go into one collection, themed ones into a collection named
  by their set of modes (`Tokens (theme)`), with each mode's value the one the cascade would give, through the same create tables, checks, dry run and single undo step as a DTCG file, with the same
  file-safety rules. `var()` is an alias; hex, `rgb()`, `hsl()`, `hwb()`, `oklch()`, `oklab()` and named colours are
  colours; px, rem and em are numbers. What cannot be mapped (`calc()`, shorthands, other units, other selectors) is
  listed in `unmapped` with the reason. Sass, Less and native token files (Swift, Kotlin, Dart) are still not read.

- `plan-skeleton` now joins a plan to the project's own code through a committed code map, `design/code-map.json` (or
  `--code-map`). Each visible token row gets `codeJoin`, the code token the project already has for it, found in this
  order: the map's `tokens`, then the one code token whose value matches (read from the stylesheets or JSON its
  `tokenFiles` name), then, with `tailwind: true`, a step on Tailwind's default spacing scale (16px → `4`). A value
  that two code tokens hold, or none, stays raw with a `codeJoinWarnings` entry, never a guess. An instance the
  component map does not cover but the map's `icons` names gets its `codeUsage`. A join is a lead: `codeToken` is
  still yours to fill.

- Native token files (`tokens.js --native`) now carry the design system's text styles: `tokens.js` reads
  `styles.text.json` beside the `tokens.json` it is given and writes each style as the platform's own text style in a
  `TypographyTokens` type — a Compose `TextStyle` (each Figma family a `FontFamily` parameter the app fills), a SwiftUI
  `TextStyleToken` with a `.textStyle(_:)` modifier (font, tracking, line spacing), a Flutter `TextStyle`, a React
  Native style object. The file's source line also hashes the style files, so `--check` notices a changed style.
- …and its effect styles, from `styles.effect.json`, in an `EffectTokens` type: each style's drop and inner shadows as the
  platform's shadow type (Compose 1.9+ `Shadow`, a SwiftUI `ShadowToken` with its `ShadowStyle`, Flutter `BoxShadow`,
  React Native `boxShadow` objects) and its layer and background blur as numbers. Noise, glass, texture, shader and
  progressive blurs are left out with a warning.
- A Compose token file also writes Material 3 `LightColorScheme` / `DarkColorScheme` (`lightColorScheme()` /
  `darkColorScheme()`) when one collection's colour names map cleanly onto Material 3's roles: Light/Dark modes, role
  names under one group with none spelled twice, at least primary, onPrimary, surface and onSurface. Roles the file lacks keep
  Material's baseline, and a warning names them. Anything less clean writes no scheme, with a warning saying why when the
  collection looks like an attempt at one.
- Skill evals for `design-in-figma`, `extract`, `audit-design`, `verify` and `sync-design` (`claude-plugin/skills/*/evals/`),
  in the same skill-creator format as the `help` and `build-screen` ones, with small invented fixtures; each set includes
  the traps its skill warns about (the write path and its dry run, discover-then-scope, severity overrides, a pass that is
  computed rather than claimed, patching instead of rebuilding from a snapshot-first diff). Every plugin skill now has evals.
- More of those evals now run on data rather than on what the model says it would do: small fixture projects (a
  three-screen export to audit, a built page with no browser driver to verify, sync projects with and without an older
  copy, a narrower re-pull) and the token sources build-screen's fixtures bind to, with expectations that name the
  exact files, values and commands. The suite re-runs the plugin's own scripts on each fixture so none can go stale.
  `design-in-figma` now names `design_get_component`'s `handle` argument.
- `dtwin list` (and `figma_list_pages`) now tells apart top-level frames that share name and size, as
  `dtwin list children` does: each gets a `title`, plus `distinctTexts` when the titles match too.
- `design-in-figma` now says when an image a write uploaded can stay in the file unused: never after a dry run or a
  refused or rejected batch (images are uploaded only after the checks and the review), only after a failed batch is
  put back, a late library import fails, a preview is put back, or Figma cannot open an image. The Plugin API cannot
  delete an image, and a retry reuses it (#246).

### Fixed

- The IR field reference now documents the radial repeat radius measured in Figma for one rectangular source
  and eight copies. With `unit: "relative"`, the copy-centre radius is `offset × source height / 2`. This replaces
  the note that said it was unmeasured.

- Native token files (`tokens.js --native`) that did not compile, found by running `kotlinc` and `dart analyze` on
  them (a new CI check now does this on every change to the emitter): a token named `typeof`, `assert`, `extends`,
  `finally`, `rethrow`, `runtimeType`, `noSuchMethod`, `double`, `bool` or `lerpDouble` (a token or a mode) is renamed with
  a `Token` suffix, as other reserved words are (so
  are Swift's `deinit`, `subscript`, `throws` and the like); two Compose collections whose mode instances or
  `Local…` names spelled the same top-level name (`Card` with a mode `Tokens A` and `Card tokens` with a mode `A`) now
  get one each, the later with a counter; a Flutter `lerp` reads its fields as `this.x`, so a token named `t` or
  `other` no longer reads lerp's parameter; a Flutter file imports `dart:ui` and material only when it uses them; and a
  bidirectional control character in a Flutter string is written as `\uXXXX` instead of raw.
- The `sync-design` skill no longer says "there is no older copy" on the user's word after a re-pull with no
  snapshot: it runs the diff, then looks in `design/.sync/` (a `.prev` an earlier diff used is never picked up on its
  own) and the export's git history, and diffs against what it finds with `--against`. After a narrower re-pull it
  diffs that pull against the same scope of the old screen and reads the report for that subtree only, so the old
  screen root is no longer read as "removed". New evals cover both, and two eval expectations that contradicted their
  skill are corrected (audit-design #3, help #4; help's troubleshooting entry for `EADDRINUSE` now agrees with its
  own doctor-first rule).
- The `design-in-figma` skill no longer says a change across many layers by a rule is "not available yet": it routes
  that job to `patchWhere` (dry-run first, its `match` counts and `token`, the designer's review, and why layers inside
  instances and main components never match), and lists `patchWhere` among the ops that are dry-run first.
- build-screen's web profiles now say exactly how to set type: line height on every text element (in rem for px
  values; Figma's auto is `leading-[normal]`, since Tailwind's `leading-normal` is 1.5), and how to apply a font
  family in Tailwind without it being read as a font weight.
- `plan-skeleton` now plans a screen that has no `.vars.json` beside it instead of refusing it: bound tokens take the
  design system's variable of the same name (keyless, with a note), and stderr says the file was missing.
- Font-family tokens in `tokens.css` and `theme.css` now end in a generic fallback (`"Inter Display", sans-serif`;
  `monospace` for code faces, `serif` for a serif name or a well-known serif family), so a page that has not loaded
  the font no longer falls back to the browser's default serif. Only a single family name gets one; a list, a quoted
  value or a keyword is left as written, and an alias stays a plain `var()` to the value that carries it. `--check`
  compares the catalog, not the generator, so re-run `tokens.js` once to pick this up.
- `dtwin list children` (and `figma_list_children`) on a node with hundreds of same-name, same-size children no longer
  reads up to 5000 nodes per child for titles: like `dtwin list`, the whole listing reads at most 20000; past that, one
  warning names the untitled rows and suggests a screenshot each.
- Two same-named alias tokens from different collections (`Brand/Primary` → `Blue/600` in a library and in a local
  collection, each with its own `Blue/600`) are no longer folded onto one declaration because they spell the same target
  name: they are compared by the variable each alias actually means. When those targets differ, both are emitted under
  their keys and each points at its own target, where before the local one silently pointed at the library colour.
  When the targets match, the pair is still emitted once.
- Extended-collection overrides now follow the same rule. Two same-named tokens whose overrides hold the same values
  fold to one declaration even when the export lists the modes or keys in a different order, and two whose override
  aliases spell the same name but mean different variables are no longer folded together (they used to be compared as
  raw JSON).
- `dtwin doctor` no longer quits silently when another program takes the bridge port between its port check and its
  plugin probe: the probe now reports the port as held. Doctor now finds the daemon and opens its probe bridge the same
  way every other dtwin command does, so the two can't drift apart.

## [0.2.0] - 2026-12-01

### Changed

- `figma_export_url` and `figma_export_selection` now answer inline with a screen outline: one line per node, with
  repeated styles hoisted into tables (about a third of the compact JSON on the real screens in the test fixtures).
  When it is too big it falls back to layout only, then a list of sections, and the first line says which level came
  back and how to get more. Bindings and truncation notes stay on the outline or are counted in a "Not shown" line.
  Pass `format: "json"` for the old inline JSON; `writeToDisk: true` is unchanged, and a screen too big to return as
  JSON is still written to disk on its own, now with its outline beside the index.
- Export JSON is compact: about 3.2× fewer bytes and a third fewer tokens than before, with one node per line, so a
  300-node screen fits in one Read. MCP results are compact too. The first pull after upgrading rewrites every export
  file, so a committed `design/export/` shows one large diff. The inline limit now counts compact JSON's token density:
  the default stays 48,000 characters, and a lowered `MAX_MCP_OUTPUT_TOKENS` allows fewer characters per token.
- Each `figma_write` call is now its own Cmd-Z step in Figma. Before, one Cmd-Z undid every write since the plugin
  started. A failed write no longer ends with an empty "0 earlier op(s) ... NOT rolled back" list, and one whose mode
  changes were put back lists them.
- A `figma_write` batch is now put back when an op fails: everything the batch already did is put back (values
  restored, created nodes removed, moved nodes returned) and listed as `restored`, as far as it can be (not once Allow
  edits is turned off mid-batch; what stays, bar imported library items, is listed in `applied`). Before, only variable-mode
  changes and `createTree` trees were put back; `createFrame`, `createText`, `setFill` and `setText` stayed applied.
  `figma_write`'s definition grew from 1,184 to 1,304 estimated tokens.

### Added

- The review card draws a change. **Preview on canvas** now pictures each changed screen before and as it landed, side
  by side (up to 4 screens, the rest counted; a new frame shows no before), and the pair stays on the card after **Put
  back**. A card for a delete, which cannot be previewed, pictures what it takes away. Drawing only reads the file, adds
  no undo step, and never holds up Apply or Reject. Pictures appear only in the plugin window, never in the agent's reply.
- `figma_write` can draw SVG: a `createTree` node `{type: "SVG", svg}` (the markup) or `{type: "SVG", svgFile}` (an .svg
  file in the project, read by the MCP server) lands as Figma's own SVG import of it, inside a frame or a component (an
  icon component is a `COMPONENT` holding one). `color` recolours the whole drawing, `tokens.color` binds it to a colour
  variable, and `box` scales it. The markup is checked before anything runs: a script, an event handler, foreign
  content, a picture, an entity, or a link or `url()` that leaves the drawing refuses the batch, by path. A keyed re-send
  redraws it only when its markup, colour or size changed.
- `capture-page --verify <export>` checks a captured screen, once written to Figma and read back to disk, against the
  page it came from, with the verify step's own expect, probe and compare: each layer is matched to the element it was
  made from (every capture now writes a page map, `<name>@<width>.paths.json`, beside its spec), and the compare's
  verdict and report say what differs. A layer added, removed or renamed in the file since is said, and the check is then
  no pass. `verify-probe` takes `--tags` for it.

- `figma_write`'s `move` and `delete` now take any layer of the file, not only one the plugin session created. A
  delete that takes a layer the session did not create always waits for the designer's review, whatever "Review each
  change first" says: the card says how many layers go and how many are theirs, and only the designer's Undo in Figma
  brings them back. Refused before anything runs: a page, a layer inside an instance, a locked layer (or a move into
  one, or a delete of a layer holding one), a delete of a main component, set or variant the session did not create
  (or a layer holding one), a variant moved out of its set or a layer moved into a set, a section moved into a frame,
  and deletes taking more than 500 of the designer's layers in one batch. A move is put back if a later op fails, as
  before; one into, out of or within a main component waits for review like a source edit. A dry run a plugin answers gives each delete's `deletes: {layers, existing}` and any refusal the file gives,
  and its `wouldWait` holds a delete of existing layers. `figma_write`'s definition grew from 1,533 to 1,557 estimated
  tokens.
- `figma_write` can write mixed formatting inside one text: a `createTree` TEXT node, or a `patch`, takes `runs` in the
  read export's own form — bold or coloured words, a size or case on a few characters, links (`href`), ordered and
  unordered lists with nesting, a run's own text style, and a run's colour bound to a variable. A run's family or
  weight left out is the text's; its letter spacing, case or decoration left out is the default, as the read writes
  runs (a run with no `font` keeps the text's). Over a text style a run sets its decoration, colour and link and keeps the style; a
  different weight is set too, but Figma takes those characters out of the style, and the reply says so. A uniform
  text takes `href`, `list` and `indent` on the node. The read's own echo fields (italic, numeric weight, style
  overrides) are accepted and set nothing, so most text read from a file can be sent back. Runs of one paragraph must agree
  on its list, a run font the file does not have refuses the batch before anything runs, and a patch's runs are put
  back with the text's old formatting when a later op fails. Links to layers (`linkNode`), paint styles on a run and
  per-run paragraph spacing are not written yet.

- `figma_write` can wire screens into a prototype. `setReactions` (`nodeId`, `reactions`) replaces a layer's
  interactions with a list in the read export's `reactions` form: a trigger (click, hover, press, after a
  timeout, a mouse event, a key) and its actions (back, close the overlay, open a URL, or go to a node: navigate,
  open or swap an overlay, scroll to a layer, change a variant), with a transition. A destination is given by exact
  name or id, and resolved before anything runs: none or several refuse the batch, with the closest names or the ids.
  `setFlowStart` (`nodeId`, `name`) makes a top frame the start of a flow, and renames it when sent again;
  `clearFlowStart` removes it. Each is put back when a later op of the batch fails, and the review card says the
  change in plain words. Variable, conditional and media actions are not written yet. A frame's overlay position and
  background stay as set in Figma, because plugins can only read them.

- A `createTree` can give a new feature its own page or section in one call: `section` lands the frame inside a section
  of its page (a section id with no `page` finds it on whatever page holds it), and `createPage: true` /
  `createSection: true` make the page or section when the file has none of that name (one it has is used, so the same
  batch sent again lands in the same place). In a section the frame goes beside what it holds without overlap, or on a
  new row when the section would run into a neighbour, never closer to its edge than its margin, and the section grows
  to fit. Coordinates you give are kept; when they put the frame past the section's left or top edge, the reply warns
  that it sticks out (a section grows only right and down). In review, Show me pans to where each frame of the batch
  will land, counting what the ops before it land, resize, move or make. A name that matches nothing or several things is refused before anything runs,
  and what the batch made is put back if a later op fails (a section you resized after the batch grew it keeps your
  size, however many of its ops grew it, and the reply says so; after a preview, the plugin window and Figma's toast
  say it too; a page or section the batch made goes back even when you moved another of its frames into it; if you
  delete one of its frames and then turn "Allow edits" off, while it runs or while its preview is put back, the reply,
  the plugin window and Figma's toast say the frame went and the section it grew keeps its new size, never that nothing
  changed).
  `figma_write`'s definition grew from 1,400 to 1,449 estimated tokens.
- One `figma_write` op changes every layer that matches a rule: `patchWhere {where, scope?, set, token?}`. The rule is
  any of text equals, fill equals, uses a variable, is an instance of a component, and name matches (`*` for any run),
  all of which must hold; the scope is the selection, the current page, listed pages or the whole file. Its dry run
  answers with counts per page, three samples and a token; a run over 25 matches must carry the token, and is refused
  when the matches changed since. It always waits for the designer's review (one card line with Show me), is counted
  again on Apply, and runs as one undo step, put back whole if it fails. Changing one footer text on 12 screens across
  3 pages costs one call and about 46 tokens, against 14 calls and about 5,900 tokens op by op.
- A captured page now lands bound to the Figma file's design system. A `createTree` op takes `bind: true`: before the
  batch runs, the plugin binds every raw colour, gap, padding side, corner radius and text font in the spec that equals
  exactly one of the file's variables (in its collection's default mode, through aliases) or text styles — or one a
  `seedTokens` / create table earlier in the same batch makes — to it. When several match, the variable whose scopes
  allow the field wins, then the one whose name fits the field (`bg`, `text`, `border`, `space`, `radius`, …), then the
  semantic alias over the primitive it names; still several, the value stays raw and the reply lists it. The reply's
  `bind: {bound, instanced, unbound, ambiguous?}` replaces `unbound`, and a dry run with the plugin connected shows the
  same counts. `capture-page` prints its ops with `bind: true` (`--no-bind` leaves it off), and an element the
  component map names — by `data-component` (with `data-props`), or the component a React development build rendered
  it with — lands as an instance of the map's Figma component with its props read back through the map (`--map`
  names the map; `--no-instances` turns this off). The report lists the instances by component, the code components the
  map does not name, and candidate components: parts repeated with no component, each written as a `COMPONENT` spec
  ready to send. Paint styles are not bound, and instance slots are not filled from code yet. The write-cost suite
  records the whole route (seed the tokens, land the capture bound): one call and about 196 tokens.
- The Claude Code plugin ships `scripts/capture-page.js`, which captures a rendered page as a Figma screen: it opens a
  page URL (a dev server, a deployed page or an HTML file) in the project's own Playwright chromium at one or several
  viewport widths, reads what rendered with the probe the verify step uses, and writes a tree spec per width, its
  images and a report under `design/capture/`, then prints the `figma_write` ops that land them by `treeFile` (several
  widths in one batch, all or nothing). The model types no node. Flex and grid become auto-layout, block layout keeps
  each child's position, text is real text in the font the browser drew it with (a font the file lacks refuses the
  batch, naming it, and is never swapped), and pictures land as image fills (a format Figma does not take, an inline
  SVG or a canvas as a PNG of the element). The result has raw values only, no components or variables. Shadows,
  gradients, `::before`/`::after` content, transforms and filters are not written; the report counts them. A capture
  over 500 nodes is refused with a hint to capture part of the page with `--root`; `--check` says whether Playwright
  and chromium are usable. The design-in-figma skill has a "Capture a page" section, and the write-cost suite records a
  capture job: one captured 39-node screen costs one call and about 184 tokens, against about 2,184 typed node by node.
- `figma_write` can paint images. Any `fills` (a `createTree` node, a patch's `set.fills`, a paint style's `paints`)
  takes `{type: "image", file}` (a PNG, JPEG or GIF in the project) or `{type: "image", hash}` (an image the file
  already has), with `scaleMode` `fill`, `fit` or `tile`, a tile's `scale` and `opacity`. The MCP server reads each file
  as safely as a token file (inside its directory by real path, a regular file, at most 8 MB), tells the format by its
  bytes, refuses one over 4096 px a side, and sends each image's bytes once beside the ops (at most 32 MB a batch); an
  image's bytes, a `data:` URI or a URL in a spec are refused. The plugin makes every image and checks every `hash`
  before anything runs, so a bad one refuses the batch whole; the reply lists each image it made with its Figma hash
  (`images`), and the dry run reads the files and says what each is. A keyed re-send of an unchanged file changes
  nothing. A crop, rotation and filters are not written yet.
- `figma_write` can create components: a `createTree` root with `type: "COMPONENT"` makes a local main component, and
  `type: "COMPONENT_SET"` a set of variants from a table (`variant`, `columns`, one row of values per variant with
  optional per-variant fields and `edits`). The root's `props` declares TEXT, BOOLEAN and INSTANCE_SWAP properties and
  `propRefs` wires the layers inside to them. A later spec uses the component by name (and can swap an instance's
  nested icon by name); sending the same name again updates it in place, so its instances follow — properties added,
  edited or deleted to match, and variants paired with the old ones by a row's `handle`, then exact name, then order,
  so a changed value or a column added, renamed or dropped renames them in place; only a dropped row's variant is
  removed, and the reply and the dry run warn how many instances it leaves without a main component. A wired layer's
  `text` or `hidden` must match its property's default (change the default instead), and `__proto__` cannot name a
  property or a variant column. All or nothing, like every write; one made by hand, or a component
  the same batch makes, is refused. A batch is one undo step, except that Figma ends a step at each component property
  declared, edited or deleted (the call included); the reply's `undoSteps` and `undoNote` say how many presses
  take a batch back (a new component still being built when a step ended is left hidden). The dry run's target for a component root says "new component" or "new component set". The write-cost suite records a blank-file job: tokens, a small kit, then one
  screen.
- `figma_write` can seed those tables from the project's code tokens: `seedTokens {file, collection?}` names a
  `tokens.dtcg.json` or a `tokens.resolver.json` (with its set and context files), and the MCP server reads it into
  `createVariables` and `createStyles` ops in its place, so no token value passes through the model and the dry run,
  the checks and the one-undo write are the tables' own. A resolver's sets are collections and its modifiers' contexts
  their modes (the default first); a `tokens.dtcg.json`'s modes come from `$extensions["figma.com"].modes`, one
  collection per set of modes (numbered when two would share a name), the default first: tokens.dtcg.json now records
  it as `$extensions["figma.com"].defaultMode`, and a file without it gives the mode whose value is the `$value`. Names are the path joined with `/`, `{a.b}` an alias. Colours, dimensions (rem × 16),
  numbers, strings, font families and weights, and booleans become variables; `typography` and `shadow` tokens become
  text and effect styles bound to them (a style takes the default mode's value; a mode that differs is listed). What
  cannot be seeded (a gradient, a duration, an alias to nothing, a loop, a token inside a token, …) is listed in
  `unmapped` with the reason. A token seeded only in part (a style's other modes, extended-collection overrides) is
  listed in `partly`, and the dry run counts the two apart. The reply lists only the rows created or updated, with a count of the
  unchanged ones, so a second seed of the same file reports no change. Every file read stays inside the server's
  directory (its symbolic links followed, and the real path opened without following a final link), is JSON and at most 2 MB; a seed
  makes at most 50 collections, reads at most 20,000 tokens (a token not seeded counts too), and a resolver's build
  reads at most 1,500,000 values. A token only modifiers give is seeded by the first collection whose modifier gives
  it, or not at all; another collection's value for it is listed. A `$ref` that is a URL, absolute or a pointer is refused, and so are CSS and
  native token files. A resolver's set files now keep a boolean's origin (`originalType`), as tokens.dtcg.json does.
  The write-cost suite records the start-from-nothing job seeded from a token file: 1,689 estimated tokens.
  `figma_write`'s definition grew from 1,101 to 1,137 estimated tokens.
- `figma_write` can start a design system in a file that has none. `createVariables` (`collection`, `modes`,
  `variables`) makes a collection, its modes and every variable from one table of rows `[name, type, …a value per
  mode]` (`color`, `number`, `string` or `boolean`; a value as the read export writes one, or `{aliasOf}` a row of the
  same table, of an earlier table of the batch, or a variable the file has — same type, no loops). `createStyles`
  (`styles`: `{name, kind, set}` rows) makes paint, text and effect styles with setStyle's fields, their values bound
  to variables in the read export's form (a paint's `tokens.color`, a text style's `tokens`, an effect's `tokens`). A
  name the file already has is updated in place and reported as `updated` (or `unchanged`), never duplicated: a local
  collection by name, its modes by name (a missing one added), a variable by name within the collection, a style by
  name and kind; a library's collection or style with the same name is not matched. Both go first in a batch and run
  first, so a `createTree` or `patch` after them names the new variables and text styles straight away: tokens and the
  screen bound to them land in one call. Everything the tables made is removed, and everything they changed set back,
  when any op of the batch fails; the batch stays one Cmd-Z step. The dry run asks the plugin what each table would
  create and what it would update (`plan`). `setStyle` effects take `tokens` too (a shadow's colour, radius, spread
  and offsets, a blur's radius). The write-cost suite records a start-from-nothing job: a 12-token light/dark theme and
  the 28-node settings screen bound to it in one write, 1,818 estimated tokens, against 1,500 for the four ops, which
  can make no variables and leave 19 raw colours. `figma_write`'s definition grew from 977 to 1,101 estimated tokens.
- A seventh Claude Code skill, `/designtwin:design-in-figma`, for designing in the open Figma file through
  `figma_write`. It says which route fits which job (a new screen as one tree spec composed from the file's
  components, variables and text styles; a copy with only its differences; rows of instances and named fragments; a
  keyed spec re-sent to update in place, or kept on disk; a patch by id; a variable, style or main component changed
  once), which jobs have no route yet (a change across many screens by one rule, starting from a file with no design
  system, capturing a running app, images), and the rule that every batch that overwrites is dry-run and shown to the
  user first. The full grammar of ops, spec and patch fields, replies and limits is a reference file the skill reads
  only before a first write, so a session that never writes does not load it. `figma_write`'s description now
  carries only the op names with a line each, the dry-run rule and a pointer to that reference (its input schema is
  unchanged): its definition shrank from 1,653 to 977 estimated tokens. The rule covers re-sending a keyed spec whose
  result is in the file, which updates it in place and can remove nodes. The help skill, the READMEs, ARCHITECTURE.md
  and SECURITY.md now describe the write surface as built.
- A `figma_write` tree spec can repeat itself cheaply. A node `{clone: "12:34", …}` is a copy of an existing node with
  only its differences: its own fields are a patch of the copy, and `edits` maps a layer of the source (its id, or a
  name unique in it) to a patch of that layer, so several similar screens cost only what differs. An instance takes
  `rows` (each an object of property values, or with `columns` a list of them) and makes one instance per row. The
  root's `fragments` names parts that are not components, placed anywhere with `{use: name, edits?}`. All three are
  checked whole before anything is built and put back with the batch, as far as it can be, if it fails; the reply counts copies as `created.clones`. The
  write-cost suite records the several-similar-screens job on the new route: 1,773 estimated tokens against 2,604 for
  the four ops. `figma_write`'s definition grew by about 90 estimated tokens.
- `figma_write` can change a design-system source once, and Figma carries the change to everything that uses it.
  `setVariable` (`variable`, `values` by mode name or id, or `value` for a collection with one mode) sets a local
  variable's values: a hex colour, a number, a string, a boolean, or `{aliasOf}` another variable (an alias that would
  make a loop is refused). `setStyle` (`style`, `set`) changes a local paint style's `paints`, a text style's font,
  weight, size, line height, letter spacing, case, decoration and paragraph spacing, or an effect style's shadows and
  blurs, plus any style's name and description, in the read export's field names; a text style's `tokens` bind (or,
  with `null`, unbind) its font, size and spacing fields to variables. A `patch` of a main component, or of
  a layer inside one, changes every instance. A variable, style or component that lives in another library file is
  refused, naming the library when Figma says which (it does for variables; for styles and components only the
  file's library registry can). The dry run now asks the connected plugin how much follows: `affects` counts the
  layers using the variable or style (directly, through an alias, or through a style bound to it), the styles and
  aliases bound to a variable, and a main component's instances. On the write-cost suite, the colour update costs 44
  tokens instead of 4,617 (one call instead of ten, and the 24 nodes stay bound to the variable), and the fault in a
  repeated part 804 against 793 for `setFill`. A key now also finds a library variable the file already uses when its
  library is no longer enabled (before, it tried an import that failed). `figma_write`'s definition grew by 174 tokens
  (1,393 → 1,567).
- `figma_write` takes a `createTree` spec from disk: `treeFile` is a path to a JSON file with the spec, inside the
  directory the MCP server runs in. The server reads it into the op before anything else, so it is checked, previewed
  and applied exactly like the same spec inline; a missing file or one that is not JSON is refused with nothing
  changed. The CLI still has no write command.
- A `createTree` spec root can carry a `key`. The plugin stores it on the nodes it builds, and the same key sent again
  updates that result in place instead of building a second one: matched nodes keep their ids and only the fields that
  differ from the last spec are set (so the designer's own edits to other fields stay), added nodes are built, dropped
  ones removed, and a node whose type, component or font changed is built anew in its place. The reply lists only what
  changed (each updated node's id and fields, counts built and removed, new handles), or `unchanged: true`. A node to
  be removed that holds a layer the designer added refuses the batch. The write-cost suite has a seventh job, a new
  screen plus the fix round its check finds: 1,532 tokens for the four ops, 1,406 with a tree and a `patch`, 1,638
  with the spec kept in a file and re-sent by key (the file's first write counts the whole spec as the agent's output;
  the fix itself is an edit of the file and a 25-token reply). `figma_write`'s definition grew by 61 tokens
  (1,332 → 1,393).
- The designer reviews Claude's writes in the plugin window. **Review each change first**, under **Allow edits**, is on
  by default: each `figma_write` batch waits on a card that says in plain words what it changes, with old → new values
  and colour swatches ("30 layers: radius 6 → 20"), why it waited, **Show me** to select the layers, the dry run's
  sentences under **Details**, **Apply**, and **Reject** with a reason that reaches the agent. Even with the box clear, a
  batch waits when it changes a variable, style or main component, or when the existing layers changed since the last
  approval would pass 25 (layers the plugin made this session do not count). For those, **Preview on canvas** applies
  the batch for real (everyone in the file sees it) and offers **Keep** or **Put back** (which leaves two undo entries;
  a preview left up when the plugin window closes stays). A call holds at most 45 s, under the 60 s an MCP client gives
  a tool call; then it returns `{pending, ticket}`, and the agent asks again with `figma_write {ticket}` or withdraws
  with `{ticket, cancel: true}`. The plugin keeps the ticket and the outcome, so an MCP server restart loses nothing; a
  card nobody asks about for 2 min is withdrawn, and none stays up longer than 15 min. One write waits at a time; a
  second is refused, naming the ticket. A dry run reports `wouldWait` and `waitReason`; `figma_status` reports the
  last write's outcome (`lastFigmaWrite`). A new card also takes down a stale red toast, and a width-only frame now
  reads "320 wide, height hugs content" in the dry run instead of "320×undefined". `figma_write`'s definition grew by
  30 tokens (1,257 → 1,287 on the write-cost suite; every job's cost is unchanged).
- `figma_write` can change existing nodes by id: `patch` (`nodeId`, `set`) takes the read export's field names and
  changes only the fields given — name, visibility, opacity, text, text style, fills, strokes, corner radius,
  auto-layout and spacing, size and sizing, text resizing, variable bindings (`null` unbinds) and an instance's
  property values. Variables and text styles are named as in a `createTree` spec and resolved the same way. Before
  anything runs, the plugin checks that each node has each field, and every problem in the batch is listed at once.
  The dry run shows one row per field. On the write-cost suite's fix-one-node job, the patch route costs 777 tokens
  against 775 for `setText`: the job is the same size, and `patch` reaches the fields `setText`/`setFill` cannot.
- `move` and `delete` reparent or remove a node (at first only one this plugin session created; see the entry above for
  the designer's own layers). Deletes run after every other op of the batch.
- A `createTree` spec can name the file's design system instead of raw values: an `INSTANCE` node names a component
  (by exact name, key or id) with its property values, a paint or a spacing, radius or stroke field names a variable,
  and a text names a text style. Every name is resolved before anything runs; one that matches nothing or several
  things, a variable of the wrong type, or a property or variant value the component lacks refuses the whole batch,
  listing every problem with up to three candidates. A library variable is found by name and a library component or
  text style by key; importing it is a write, so it runs only once the whole batch resolved and "Allow edits" is on.
  Raw values still work and the reply counts them as `unbound`. On the write-cost suite's new-screen job this sends
  412 tokens of spec instead of 638.
- `figma_write` can create a whole screen in one op: `createTree` takes one nested spec of frames, auto-layout and text,
  written with the read export's field names and no ids, and an optional `page`. Everything is checked before the
  file is touched (the spec, the page name and the fonts, each miss listed with candidates), and the tree lands whole
  or not at all, beside the existing frames unless it has coordinates. The reply is the root id, the counts and the
  ids of the nodes the spec gave a `handle`; a read field a write cannot set yet is refused by name. What the read
  writes on an ordinary frame or text (variable-font axes, `strokesInLayout`, the derived `weightValue` and
  `renderBox`) is accepted, so a read node can be fed back in. The dry run describes the screen in one sentence.
- A write-cost suite (`bun test/write-cost.test.ts`) measures what an agent spends to write to Figma: estimated tokens
  out and in, and round trips, for the six jobs of the write-plane design (new screen, several similar screens, fix
  one node, the same change on many screens, a colour update, a fault in a repeated part). It runs the real MCP server
  against a fake file, with no live Figma, and records today's four-op route as the baseline later routes are
  compared with.
- `figma_write` can set a node's variable mode: `setVariableMode` (`nodeId`, `collection`, `mode`) makes a dark or
  brand version of a screen one op on its frame, and `clearVariableMode` (`nodeId`, `collection`) puts it back on the
  mode it inherits. Collections and modes are given by exact name or id. A name that matches nothing or several
  things refuses the whole batch before anything runs, with up to three candidates. If a later op in the batch
  fails, the mode changes are put back as far as they can be. A library collection the file doesn't use yet is refused by name.
- `dtwin plugin import` walks you through the one-time import of the Figma plugin: it installs the plugin's copy, puts
  the manifest's path on your clipboard, opens Figma desktop and prints the clicks left. Figma lets no program do the
  import itself. `--print-only` prints the steps without touching the clipboard or Figma.
- When no plugin is connected, the MCP tool `figma_status` now returns `setup`: whether the plugin's files are
  installed, the manifest to import, and the import steps, so an agent can walk you through it.
- `dtwin outline <screen.json> [--budget N]` prints the same outline for a screen already on disk.
- `plan-skeleton` now gives each instance the component map covers a ready `codeUsage`: the module and export (a
  matching `variantOverrides` target included), the code props with translated values, and the slots. Anything the map
  can't translate, such as a variant option with no code mapping, is left out and listed in `codeUsageWarnings` and on
  stderr instead of being guessed.
- `verify-screen --compare` catches the wrong image or icon. The web probe records what draws each exported asset (the
  `<img>` source, the inline `<svg>`) and its content hash, and the compare checks that against the export's assets: the
  expected file passes (renamed by a bundler or inlined too), another exported file is a high delta naming both, and
  what cannot be matched (a re-encoded image, an optimised SVG, a CSS background, a native build) is reported as
  unverified, never passed or failed.
- Extended variable collections export their inherited and override values, and their parent, root and parent modes.
  Generated tokens write a brand's overrides as a layer of their own (CSS under `[data-theme-<collection>="<mode>"]`,
  DTCG and the resolver as override data), and native output gets one full token type per brand.
- The design-system style catalog includes the values of library styles a pull used, as `remote:true` rows. Nothing is
  imported into the Figma file.

### Fixed

- A colour bound to a variable keeps its own opacity in `figma_write` (a fill at 40% bound to a colour variable, in a
  tree spec, a patch, a paint style or a recoloured SVG). Before, Figma set it to 100% when it was applied. A text run's
  colour keeps it only when the run is the whole text (Figma drops it on part of a text); the check warns about one that
  is not.
- Reading a node by id (`dtwin pull --node`, `figma_export_url`) no longer selects it, scrolls to it or switches pages.
  Before, an agent's read between two writes left a selection-only undo step, so the first Cmd-Z didn't undo the
  second write. To see the node, open its link or select it yourself.
- A GitHub Release's notes keep a nested list item on its own line. Before, a CHANGELOG entry's sub-list was run
  into its parent item as one paragraph (as in 0.1.6's notes, since corrected by hand).
- The logo reads on every theme: the npm page and the GitHub README now show the wordmark on its own white tile.
  Before, npm's dark mode hid the dark ink, and GitHub's light theme under an OS dark setting showed the white one.
- The plugin export loses less. An OpenType feature the designer turned off now reaches the IR as `font.openTypeOff`
  (before, only enabled ones survived); each layout grid carries its own variable bindings as `tokens`, on frames and
  grid styles; and an annotation carries its Dev Mode category's label as `category` beside `categoryId`.
- The Figma plugin no longer puts the bridge token in its connection URL, where Figma's dev console showed it on
  every failed connection. It sends the token as the first message once the socket opens; the bridge accepts no
  command and lists no plugin until it checks out, closes a wrong one with 4401, and closes a socket that sends no
  token within 5 seconds. Update the plugin and `dtwin` together: a new plugin against an older bridge shows "token
  rejected".
- A write the plugin refuses before anything changes now says so. That covers an image `hash` the file doesn't have,
  a name that matches nothing, a bad op, Dev Mode, an op that failed and put itself back, and a batch whose file
  changed while it waited for review. Figma's toast and the plugin window's status line say it was refused, that
  nothing changed, and why. Before, the toast stayed silent and the window kept showing "Applying edits…". A write
  that throws now says it could not run. A preview that throws ends its review card as failed, where before the card
  stayed on "Putting it on the canvas…". An empty batch still says nothing, and the window goes back to the line it
  showed before. An op the plugin refuses on arrival (a field missing that the server's schema let through) is said the
  same way. A refusal that came after a library import or an image landed says what landed instead of "nothing
  changed", in the toast, on the status line and in the error the agent gets. A batch refused before it runs, or a
  write the designer rejects on its review card, no longer loads its images from disk into Figma first: they are made
  only when the batch runs, once it resolved and was approved (a preview makes them too, and a card that then ends
  unapplied says they stay). Unticking "Allow edits" while images load stops before the next one, and an image Figma
  cannot open stops the images after it. An image a preview loaded is also said when the card is then refused on
  Apply or on a second preview (the file changed meanwhile), and so is one loaded before an op that failed and put its
  layers back. A variable or style the batch made itself, and put back when it failed, is no longer counted as an
  imported library item. A write sent while another waits for review now gets a toast saying it was refused; the
  waiting card stays as it is. A layer deleted after a preview was put back is now refused on Apply, even when Figma
  still finds it by id: a deleted main component is kept so its instances and an undo can bring it back, and is not
  always marked removed, so a write now counts a layer only when it is on a page of the file (a library component,
  which sits on none, is still found). Before, Apply changed it and said it was applied. The same goes for a layer
  deleted while the write runs, after it was checked (while its images load, say): that op fails as missing, and the
  batch is put back and says what stays. Before, it was changed and the write said it was applied. That now holds during
  an op's own waits too: a patch whose layer goes while its text style is set no longer writes it, and a new tree or a
  keyed re-send no longer builds into a page or frame that went while a text's style was set; each fails as missing
  and is put back. Such a layer is also said to be missing, not met with Figma's own "does not exist" read error. A
  keyed re-send whose reorder Figma refuses partway puts its first moves back, so its "nothing changed" is true. A
  new tree no longer lands, or counts, a text or a copy's layer that went while a style was set, a `createText` with no
  parent no longer writes into a page that went while its font loaded, and a keyed re-send no longer silently leaves a
  deleted layer out of its reorder or reports a layer it changed or built that went meanwhile: each fails as missing.
  A keyed re-send's removals are checked again after their last wait, so a layer the designer drops into a variant
  about to be removed refuses the removal instead of going with it. A layer deleted while the write is still being
  checked (while a page or a font loads) is refused as missing rather than met with Figma's read error. A failed
  build that Figma will not remove is listed in `applied` and said not to be put back, never "nothing changed"; a
  layer the batch made that the designer deleted before a put-back counts as put back. An op that works through
  several layers in turn (a rule's matches, a keyed re-send's new groups, a copy's edited layers) checks each again
  once the last is done, so one that went at a later one's wait fails the op instead of being reported changed or
  built. A rule whose page or layer goes while its pages load or its names resolve, a keyed re-send whose named page
  goes while its result's page loads, and a component that goes between two uses of it are refused as missing (a swap
  to such a component is no longer applied). A `createText` whose own new text goes while its font loads fails as
  missing. A failed tree takes back every layer it made, a text Figma would not put in its frame or one the designer
  moved out of it included, so its "nothing changed" is true; putting back a keyed tree the designer deleted puts the
  key's earlier result back in the file's index, and a keyed re-send no longer removes or counts a variant that left
  the document meanwhile. A refusal that lists several problems says what a preview had loaded once, without "nothing was changed".
  Unticking "Allow edits" while an image preview is on the canvas names the loaded image in the toast and on the
  status line too, and a refusal whose put-back failed says what stays instead of "Nothing was changed". A change to a
  layer the designer deleted while the batch ran (before it was put back, or while it was being put back) is no longer
  listed in `applied` nor called an edit that could not be put back: nothing of it is in the file, and the reply says it
  went with that layer. A failed tree also takes back a layer of a copy that the designer moved out of the copy. A rule
  by `instanceOf` counts an instance only while its main component is in the file, an instance of a set whose default
  variant goes while its swap values resolve takes the set's default as it is then, and a component re-send's dry run
  says its component is missing when it goes while its instances are counted (or a dropped variant's are). A failed
  tree, or one put back, never deletes a layer of the designer's that they moved into one of its layers: that layer
  stays, theirs in it, and the reply says why. A rule by `instanceOf` matches a deleted main component that an instance
  still has by its exact id or key again (not by its name), and a variant moved out of its set while the rule resolves
  is no longer counted as the set's. A layer deleted during a put-back, its own or a later one, takes its change with
  it (never "put back" nor "could not undo"), and rejecting a preview after one of its layers was deleted says so. A
  keyed copy no longer marks a layer the designer moved into it as the key's, so a later re-send that drops the copy
  refuses for that layer instead of deleting it. A tree the designer moved into a later tree of the same batch goes
  back with it, and a put-back refused for a layer it held is tried again once the rest went back, so the reply never
  gives a stale reason. A preview whose layers were all deleted says nothing of it was put back (on Reject and on the
  card's Put back), and a Reject after a Put back still says which change went with a deleted layer, even when the
  last put-back could not all go back. Once "Allow edits" is off, a failed build no longer takes an earlier tree of
  the batch with it, and a created layer that is gone by the end of a put-back (taken back with another, or deleted)
  is never listed as applied or said to stay. "Allow edits" turned off before a refused put-back is tried again is said,
  instead of a reason that may no longer be true.
- Review fixes to the write plane. A `treeFile` spec is read like a token file: a symbolic link out of the project is
  refused, and neither file's JSON parse error is quoted back. A `createVariables` / `createStyles` row (and a
  `seedTokens` file) that gives a variable or style the file has another value waits for the designer, as
  `setVariable` / `setStyle` do, with what follows it counted (one walk of the file for all of a table's changed rows); so do a `setFill` / `setText` of a main component's
  layer and a `createFrame` / `createText` made inside one, as the same `patch` does. A keyed re-send never matches or
  removes a copy the designer made of one of its layers (each keyed layer's stamp now records its own node id; one an
  earlier build stamped without an id is left in place and listed in `notRemoved`, and stays without one when the batch
  is put back). A failed batch's put-back takes
  back only its own flow, never one another editor added. A batch runs no delete until every wait and check is done. A
  keyed child made `absolute` lands at its spec's x and y. A rich-text run's variable-font axes are checked once its
  font is known, after a variable edit too. `figma_write {ticket, dryRun}` is refused instead of acting on the ticket,
  and a cancel says it withdrew the write only when it did (the reply carries `unreviewed`: `withdrawn`, `expired` or
  `timed-out`). A write's ~45 s hold now counts from when the call arrived. The verifier identifies an `<img>` by the
  bytes the browser painted in the pass it measures. `capture-page --verify` writes its verify set under its `--out`
  (`design/capture/verify/`), never in `design/verify`. A fragment placed many times is refused before it is copied
  past the node cap or 16 MB.
- `verify-probe` again names a page load cut short by the page's next navigation in its build-identity note. With
  Playwright 1.65 that response's body fails at once instead of never arriving, and the probe took it for a redirect
  and left it out of the hash without saying so.

### Deprecated

- The bridge token in the connection URL (`?token=…`), which plugins before this release send. The bridge still
  accepts it for this release and logs a line saying so; the next release refuses it.

## [0.1.6] - 2026-11-02

### Changed

- `dtwin mcp --help` now lists all 15 MCP tools by name, grouped as live reads, the one write and the two that read
  the export on disk. Before, it named some and shortened the export tools to `figma_export_*`.
- Internal: one module now decides where a dtwin is installed (a repo checkout, the npm package, a Homebrew keg or a
  bunx cache). `dtwin init`, `dtwin plugin`, the MCP server and the package build all use it, so the paths they hand
  out cannot drift apart. A test now checks that the MCP tool list, `dtwin mcp --help` and the docs name the same
  tools and the same counts.
- When no Figma plugin is connected, the CLI, the MCP server, `dtwin doctor` and `dtwin init` now give the same next
  step: in Figma desktop, open the file and run Plugins → Development → Design Twin, and keep its window open. The
  steps for picking one of several connected files and for pasting the bridge token are also worded the same
  everywhere.
- `figma_whoami` now says who holds the bridge in a `connectionFrom` field, as `dtwin whoami` does ("this process" or
  "the daemon (pid N)"). It used to put a `via` field inside `connection`.
- The dry run of `figma_write` no longer waits for a named `client` that is not connected yet. It reports "Allow
  edits" as unknown instead.
- The web probe's `--ready` screen gate (what each page load waits for, and how a page without the frame's tag is
  judged) is now one module with its own tests. The probe's output is unchanged.
- `verify-screen --compare` checks every property of a node from one table: one row per property (a single radius
  and per-corner radii are one row, as are a single border width and per-side widths). Every gap ("not reported",
  null, unreadable, impossible) is worded in one place. Findings and their wording are the same as before, except
  for the fixes below.
- README: an illustrated demo loop under the intro (`assets/demo.gif`).

### Fixed

- `dtwin pull --help` now names the folder an `--as-library` pull really writes, `libraries/<slug>-<fileKey8>/`
  (it said `libraries/<slug>/`).
- `dtwin whoami` through a daemon too old to relay its socket stats no longer says no daemon is running.
- A component's `visuals.radius` in `design-system/components.local.json` is now written the way a page pull writes
  a node's radius. A fully rounded (pill) component used to show Figma's raw `1000000000`, and a resized one could
  show float dust like `12.000000476837158`. It is now half the shorter side with `radiusFull: true`, or the radius
  rounded to 2 decimal places.
- Docs: the npm page now lists every `dtwin pull` flag (including `--motion`, `--plugin-data`, `--shared-data` and
  `--no-assets`) and `dtwin version`, and says once how `--timeout` works. The Figma plugin README no longer claims
  token suggestions (`inferredVariables`) are exported, and the docs now agree on what blocks an audit, where
  generated token files go and where a library pull lands.
- `verify-screen --compare` now applies its element rules the same way to every property:
  - Padding on a leaf element, an inline element or a `<tr>` says why it is not compared even when the probe left
    padding out. Before, it said "the probe did not report this property" and counted as lost coverage.
  - The same holds for a TEXT's box width on a container element (a padded element, a `<td>`, a `<button>`).
  - A negative box width is a measuring artefact, as a negative width already was. Before, it was compared.
  - A per-corner radius on a leaf or inline element counts toward coverage, as a single radius already did.
  - A layer drawn in a hover state that renders 0×0 at rest now lists every property it states as not measured,
    including padding, per-corner radii, per-side borders and its copy. Before, only the single-value fields were
    listed.
- A waiver on one side of a border (`border-width (bottom)`) now matches within the border tolerance, as one on
  `border-width` does. Before, it had to match exactly.
- `/designtwin:verify`'s behaviour checks now open an overlay the way the interaction drive does: scrolled into view,
  the pointer on the click point first, and the same guards. An opener that is hover-revealed or only clickable while
  hovered used to end the dialog checks with "the check could not run", though the drive had opened it. The two
  probes also wait for a slow dialog by one rule: up to 0.5 s after it first shows.
- Hover points and the submit guard now see inside open shadow roots, as the click check already did. A web
  component's own button in a corner is no longer taken as a free hover point, and an element inside a shadow root
  is no longer reported as covered by its own host.

## [0.1.5] - 2026-11-01

### Added

- The Claude Code plugin has an icon: Bo, the Design Twin mark (#136).

### Fixed

- The npm description and the extract skill no longer say design data never leaves your machine. The Figma plugin
  sends it only to the local bridge, but your coding agent then sends it to its model. They now say what the README
  says: no REST API key, and no cloud service in between (#136).
- `dtwin list`, `pull` and the other commands no longer print "plugin connected — …" when no plugin connected. With
  Figma closed, or with a plugin whose bridge token does not match, they now go straight to the "no Figma plugin
  connected" error and its next step (#137).

## [0.1.4] - 2026-11-01

### Added

- Bo, the Design Twin mark. It appears in the README header, the Figma plugin window (beside the status line, so no
  control moves) and the repository's social card. `dtwin --version` draws it beside the version on an interactive
  terminal; piped output, `--json`, `NO_COLOR` or `TERM=dumb` get the bare version (#132).
- `docs/setup.md`: every way to install, what `dtwin init` writes, step-by-step setup for a coding agent, and
  upgrading (#134).
- This changelog.

### Changed

- The README is rewritten for first-time users: a 5-minute first screen, why Design Twin, and its known limitations
  and platform support (#133, #134).
- Each help page and hint now matches what the code does: `dtwin plugin uninstall`, all 15 MCP tools, the plugin copy
  `dtwin init` makes, the bridge token's section, the real marketplace name, and `design/export/` for manual
  downloads (#131).

### Fixed

- `dtwin init --mcp` gave the wrong next step: it said to enable the MCP server with `/mcp`. It now says to restart
  Claude Code and approve the server when asked; `/mcp` only shows its status (#134).

## [0.1.3] - 2026-10-31

### Fixed

- Homebrew installs the exact dependency tree the release was tested with: the npm package now ships a pinned
  `bun.lock`, and the formula installs from it with `--frozen-lockfile` (#128).

## [0.1.2] - 2026-10-31

### Added

- `dtwin plugin install` puts the Figma plugin in a per-user folder that never moves. You import it into Figma once;
  upgrades update it in place with no re-import (#123).

### Fixed

- The plugin tells you to reopen it with hot reload on. A live check found that Figma keeps running the old code when
  hot reload is off, and picks up new permissions when it is on (#127).

## [0.1.1] - 2026-10-31

### Added

- Install with Homebrew: `brew install its-magdy/tap/dtwin`. Each release updates the formula automatically. `dtwin
  init` and `dtwin doctor` write paths that survive `brew upgrade` (#121).
- The Figma plugin changes nothing in a file until the designer ticks **Allow edits** (#122).

## [0.1.0] - 2026-10-31

The first release on npm: `@design-twin/dtwin`, published from CI with provenance (#118, #119).

- `dtwin` CLI: exports a Figma file to `design/export/` through the Design Twin Figma plugin. It works on the free
  Figma plan with no REST API key. There is also a `dtwin serve` daemon, available on Windows over a named pipe (#61).
- `figma-mcp`: the same reads as live MCP tools, plus `figma_write`, the only write path.
- Claude Code plugin `designtwin`: the help, extract, audit-design, build-screen, verify and sync-design skills, with
  build-screen's core loop condensed (#116).
- Verify: compares a built screen with the design, including per-side borders and inset rings (#114), form-control
  values (#85), focus and hover states (#115), and the cause of size differences (#117).

[Unreleased]: https://github.com/its-magdy/design-twin/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/its-magdy/design-twin/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/its-magdy/design-twin/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/its-magdy/design-twin/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/its-magdy/design-twin/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/its-magdy/design-twin/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/its-magdy/design-twin/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/its-magdy/design-twin/compare/v0.1.6...v0.2.0
[0.1.6]: https://github.com/its-magdy/design-twin/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/its-magdy/design-twin/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/its-magdy/design-twin/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/its-magdy/design-twin/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/its-magdy/design-twin/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/its-magdy/design-twin/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/its-magdy/design-twin/releases/tag/v0.1.0

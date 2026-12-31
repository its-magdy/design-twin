# Design-to-code layer — verified spec (ADR)

Status: **accepted (built; the codegen resolver is the `build-screen` skill; the normalization pass is not built as one step)**
Date: 2026-07-23
Verified by: a research pass against authoritative sources (Figma Code Connect docs,
W3C DTCG format, Style Dictionary, Tokens Studio, Anima/Locofy/Builder.io, and two Figma GitHub issues).

This document is the source of truth for the layer that turns the extractor's faithful JSON into
**reused real components + real tokens**, instead of pixel-regenerated lookalikes. It complements
`ARCHITECTURE.md` (the read/write planes) and the `build-screen` skill (the codegen consumer).

## Problem

`figma-plugin/code.js` extracts *what a design looks like* (comprehensively).
But codegen only ever sees the JSON, so:

1. A Figma component instance has no link to your code component → the AI regenerates a worse copy
   of a `<Button>` you already have.
2. Colors/spacing are literals in the JSON → the AI hardcodes hex instead of referencing your tokens.
3. Real files are often **unstructured** (hardcoded hex, detached frames, no auto-layout) or have a
   **style-guide page** that the screens don't actually reference — so there's nothing wired to hook into.

The extractor is faithful; the fix is a layer *between* extraction and codegen.

## Key insight

The extractor already emits the **entire left-hand side** of every mapping model for free:
per-instance `component` + `props` + a catalog with `componentPropertyDefinitions` (carrying the stable
publish `key`, prop `type`, `default`, VARIANT `options`, INSTANCE_SWAP `preferredValues`), and
tier-classified variables with modes/aliases/`codeSyntax`. This is the same metadata Figma's paid
`figma connect create` fetches from its REST API, and the same input DTCG/Style Dictionary want. So this
is not a big build — it is **authoring the right-hand side (code targets) + two mechanical emitters +
a lint**, plus a normalization pass for degraded input.

## Architecture

```
                         ┌─ tokens.dtcg.json ──▶ Style Dictionary (or built-in CSS emitter)
                         │  + tokens.resolver.json + tokens/*.json (DTCG Resolver Module 2025.10:
                         │    one modifier per multi-mode collection, one set file per mode)
Figma ──▶ extractor ─────┤                        ──▶ per-stack tokens (CSS vars / Tailwind / Swift / Compose)
 (code.js, unchanged)    └─ codeconnect.local.json (authored) ─┐
                                                               ▼
   raw export ─▶ NORMALIZE (grade · snap-to-token · fuzzy-match · harvest page) ─▶ enriched JSON
                                                               ▼
     codegen resolver: instance ──map hit?──▶ real component (mapped island)
                                              └──miss────▶ lean generated markup (fallback)
```

## Decisions (each traceable to a source)

### Tokens — DTCG interchange + preserved references
- **DTCG JSON is the interchange, not the destination.** Emit DTCG, then fan out with Style Dictionary
  (or the built-in CSS emitter). Do not hand-write CSS in the plugin. (Figma resource library; Tokens Studio.)
- **Preserve the reference graph.** `dumpVariables()` already resolves aliases to token *names*; emit
  those as DTCG `{color.neutral.900}` references, NOT flattened hex. `outputReferences: true` in Style
  Dictionary then compiles to `var(--color-neutral-900)` so a mode swap needs zero component edits.
  This is the single biggest themeability lever. (Style Dictionary formats doc; alwaystwisted parts 7–8.)
- **Three tiers, enforced not just recorded.** Literals live only in primitives; semantic/component
  tiers must be references. A "semantic" token holding a raw hex is a themeability smell → flag it.
- **Modes → theme axis.** Primitives once under `:root`; semantic layer per mode
  (`[data-theme="dark"]`, …); `defaultModeId` → base. What shipped (`tokens.ts`, `tokens-native.ts`):
  web `[data-theme]` blocks (`[data-theme-<collection>]` when collections share a mode name) that work on any element: aliases are declared
  again where a mode changes what they point at, under `@scope` when they have modes of their own, and a brand (extended collection) mode has the values of the parent mode it belongs to in Figma (`parentModes`) with its overrides on top, so its attribute alone is enough, and a theme set inside its section shows the parent's own values without the brand's overrides, as Figma does (an export without `parentModes` keeps the earlier output: the inherited value follows the theme around the section); SwiftUI a
  struct with one instance per mode and an `EnvironmentValues` entry; Compose an `@Immutable` data class
  with one instance per mode and a `staticCompositionLocalOf`; Flutter a `ThemeExtension`; React Native
  typed objects keyed by mode. Text and effect styles (`styles.text.json`, `styles.effect.json` beside the catalog) ride in the same file as
  each platform's text style (`TypographyTokens`) and shadow type (`EffectTokens`); in `tokens.css` / `theme.css` as custom properties after the
  variables' (`--text-…`, `--shadow-…`, `--blur-…`, `--backdrop-blur-…`; `tokens-web-styles.ts`), a bound value as `var()` so that it follows the modes. The DTCG and
  resolver files hold variables only. A Compose file also writes Material 3 `lightColorScheme()` /
  `darkColorScheme()` when one collection's colour names map cleanly onto the roles (else none — never a guess). The
  asset-catalog colours first planned here were not built.
- **Names** (`token-naming.ts`): a segment-joined name in each target's spelling. `tokens.css` keeps the letters, marks and digits of every
  script that CSS allows in a name (css-syntax "non-ASCII ident code point"). Tailwind names, native identifiers (Dart's are ASCII), attributes and
  file names are ASCII: Latin without marks, Cyrillic in Latin letters, any other script as `u` + code points. An ASCII name never depends on this, except for its key: it no longer
  takes one for a clash with a name that lost its letters, and takes one for a clash with a name that is now spelled like it (`Grosse (M)`, `Größe/M`).
  A run over a file with the earlier names lists each rename (`token-renames.ts`).
- **Color**: carry `display-p3` components when `documentColorProfile` is P3 (always with a `hex`
  sRGB fallback — do not downgrade at extraction). Keep alpha. (DTCG 2025.10 structured color.)
  Note: Style Dictionary v4 does not yet fully support 2025.10 structured `$value`; the `hex` fallback covers it.
  `tokens.css`, `theme.css` and the native files hold the P3 values as hex, which code reads as sRGB: said on stderr and in a comment, not
  converted, because every build check compares hex.

### Components / variants / props — key-based map + transform vocabulary
- **Key on the stable component `key`; name is a low-confidence fallback only.** Name-matching is the
  documented root cause of breakage. Every serious tool persists an explicit editable map; AI is only
  a suggestion layer. (Code Connect; Anima; Locofy; Builder.io.)
- **Transform vocabulary by Figma property type:** VARIANT → enum prop (value-table, must be
  exhaustive); BOOLEAN → bool prop or child view; TEXT → string/`children`; INSTANCE_SWAP → slot
  (resolved recursively). (Code Connect React/SwiftUI/Compose.)
- **Default-omission:** partial-map → `undefined` → prop dropped; seed defaults from
  `componentPropertyDefinitions.defaultValue`. (SwiftUI `hideDefault`; React `undefined` omission.)
- **Resolution algorithm:** `detachedInfo` → markup guard → key lookup → most-specific
  `variantOverride` wins → prop transforms → recursive slots/children → **override reconciliation**
  (consume covered overrides, escape/demote uncovered ones, never silently drop) → compose mapped
  islands inside lean fallback markup.

### Typing / validation / drift — no-eval data + a lint that beats Figma
- **No-eval is validated by Figma's own design:** Code Connect transforms are declarative value-tables;
  "files are not executed." The map is plain JSON data. Computed transforms only via a **whitelisted
  named-op registry** (e.g. `{ "transform": "pxToRem", "base": 16 }`), never inline functions. No op is built yet:
  the validator refuses a `transform` key.
- **One source of truth for the map shape.** `design-to-code/map-validate-core.ts` both defines and enforces it
  (`map-validate.ts` is its CLI),
  with structured errors and no runtime dependency (matches this repo's zero-dep style). A parallel
  hand-mirrored `map-schema.json` was deleted — nothing read it, and two representations synced by hand
  are the drift this directory exists to catch. If a published JSON Schema is ever needed, generate it
  from the validator's tables; if a build step is later adopted, a Zod schema deriving `z.infer` is the
  upgrade path.
- **Drift-lint beats the paid tool.** Figma Code Connect keys on node-id and has an open, unfixed bug
  (github.com/figma/code-connect/issues/337): a deleted/moved mapped component makes `publish` succeed
  *silently* with a broken link. Because we key on the stable `key`, `design-to-code/drift-lint.ts` catches
  exactly that — plus unmapped components, prop-name mismatches, prop-type/enum-value mismatches, and
  `variantOverrides` conditions on a property or option that is gone —
  at lint time. A pure rename produces zero drift. Optionally, with `FIGMA_FILE_KEY` and `FIGMA_TOKEN` set,
  the drift-lint CLI asks Figma's REST API for the file's `last_modified` and warns when the file changed after
  the snapshot was exported; without them it makes no network call.

### Degraded input — the normalization pass (design deferred build; thresholds need research)
Most real files are unstructured or have a decorative style-guide page. Handle via a pass that runs
only when the fidelity grade is low:
- **Grade** the input (% colors bound vs raw hex, % instances vs detached, % auto-layout vs absolute,
  % named layers) and surface it to the user *before* codegen — file prep is the highest-leverage activity.
- **Snap-to-token**: match raw values against the catalog — exact, then nearest within a ΔE threshold in
  a perceptual color space. Emit the token reference + a confidence in `manifest.warnings`. (ΔE threshold
  and color space still to be pinned by research before hardcoding.)
- **Fuzzy component match**: a detached/raw frame structurally equal to a catalog component → seed a
  `needs-review` map entry. `detachedInfo` is the strongest signal ("this was component X").
- **Harvest the style-guide page**: parse decorative swatches (rect fill + text label) into a synthetic
  token table, then snap screens against it. (Real Variables/Styles are already file-global and dumped.)
- **Clustering fallback** when nothing exists: dedupe distinct colors → local tokens, so even the worst
  input isn't 40 loose hexes. The reference screenshot is the safety net for self-correction.
- **Principles:** confidence on every recovered link; never silent invention; suggestion + human-confirm
  (`needs-review`), not auto-commit; conservative thresholds (leave a literal rather than snap wrong).

## Form factor
Push determinism into scripts + hooks; reserve skills/agents for judgment.
- Scripts `design-to-code/*.ts`: token emitter, validator, drift-lint, bootstrap, the mechanical parts of normalize.
- drift-lint: `build-screen` and `sync-design` run it as a step; wire it into your own CI / pre-commit to
  catch drift automatically. The plugin ships no drift-lint hook — its hooks are the `verify-build.ts`
  plan gate (a Stop hook on `build-screen`/`sync-design`, a SubagentStop hook on `screen-builder`), the
  `verifier-guard.ts` PreToolUse guard on the `visual-verifier` agent (its write scope, pattern kills, installs),
  and a SessionStart check that Bun ≥ 1.4.2 is on PATH (`claude-plugin/hooks/check-bun.sh`).
- Skill: the fuzzy-match confirm loop and the codegen resolver live in `build-screen`, where model
  judgment meets the map. Multi-screen runs fan out to the `screen-builder` agent, which preloads that
  same skill — one screen per agent, so each screen's node JSON stays out of the main context.

## Build status
- **Built:** the token emitters, the map validator, drift-lint and map-bootstrap described above, plus the
  audit, cross-check, plan, verify (including the web probe's visual diff and accessibility checks) and
  design-diff scripts. `design-to-code/README.md` has the table of every script and what it does;
  `test/design-to-code.test.ts` and the other suites cover them, and the **Layer C checklist in TESTING.md**
  validates them on real data. The codegen resolver is the `build-screen` skill: it consults
  `codeconnect.local.json` and the emitted tokens while the model writes the code.

  **Documented low/pathological limitations (not fixed — would risk regressions for scenarios normal use
  can't produce):** (1) bootstrap leaves a stale *guessed* export on an untouched, catalog-renamed stub —
  LOW, the entry is `needs-review` and human-reviewed anyway, no human data lost; (2) `prevByIdent`
  first-writer-wins can silently drop a prev entry whose map key equals a *different* live component's
  key while it is itself orphaned — MEDIUM data-loss but only reachable via a hand-mangled map (a
  bootstrapped map never produces it).
- **Not built as one pass:** the degraded-input normalization pass (its thresholds need ΔE + structural-
  similarity research). Parts of it exist elsewhere: `audit.ts` reports the token-binding share, and
  `cross-check.ts` proposes component matches.

## Sources
Figma Code Connect (react/swiftui/compose docs, CLI reference, issues #337 & #194) · W3C DTCG format
(designtokens.org) · Style Dictionary (styledictionary.com) · Tokens Studio · Anima / Locofy / Builder.io
design-to-code writeups · Figma REST component-types.

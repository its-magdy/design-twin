// types.ts — the shared shapes of every JSON document the design-to-code layer reads or writes.
//
// Types only (plus two one-line JSON type guards and the `bag()` field reader at the bottom). Nothing
// here runs at import time.
//
// The PRODUCER-side shapes (raw JSON, the IR node tree, the documents a pull writes, the design-system
// split files) live in bridge/src/doc-types.ts and are re-exported below, unchanged, so every
// `import type { … } from "./types.ts"` keeps working. This file declares the design-to-code-only
// shapes (map, matching, findings, plan, verify, diff, resolve).
//
// Derived from FOUR sources, reconciled in this order of authority:
//   1. The PRODUCER: figma-plugin/src/serialize.ts (+ paint.ts, text.ts, layout.ts, effects.ts,
//      prototype.ts, variables.ts, components.ts, libraries.ts, assets.ts, collect.ts, run.ts) and the
//      bridge writers that put those documents on disk (bridge/src/pages-layout.ts, design-system-layout.ts,
//      variables-merge.ts, write-out.ts). The plugin types its output as a loose string-keyed bag
//      (util.ts `Obj`), so what it ASSIGNS is what is declared here.
//      RULE: the producer (serialize.ts) is authoritative for IR field names. A field a consumer reads
//      that the producer never writes is declared only when an older export spelling still has to be read
//      (and says so on the field), and is otherwise left out.
//   2. The real exports under test/fixtures/livetest3/ (pages/**, design-system/*.json, variables.json,
//      plan/**, verify/**, mapping.reference.json), test/fixtures/audit/*.json and test/fixtures/livetest4/
//      (a key/kind census over every node of every fixture tree was run for the IR).
//   3. TESTING.md "What the agent verifies in the exported JSON" and docs/design-to-code-spec.md.
//   4. Every property access in design-to-code/*.ts (the consumers), which decided which fields are
//      `?:` and which string values are literal unions (finding codes, kinds, verdicts, platforms).
//
// Conventions: `?:` on every field that a fixture or the producer treats as optional (the producer
// emits nothing rather than an empty object — util.ts `nonEmpty`/`putNonEmpty`). Open vocabularies that
// the producer passes through from the Figma API verbatim (node type, trigger, action type) are a
// literal union plus `(string & {})` so `n.type === "INSTANCE"` narrows while a value this file does not
// list still type-checks. Closed vocabularies this repo owns (finding codes, map kinds, verdicts) are
// plain literal unions.

// ================================================================ re-exported from bridge/src/doc-types.ts
// raw JSON, the IR, the documents a pull writes, the design-system split files (and the collector
// documents the bridge's layout modules split) — declared in the bridge because the bridge's tsc program
// must stay inside its rootDir. Every type there is re-exported here; a local declaration of the same name
// (ScreenDoc below) takes precedence over the star export, so the bridge's wider ScreenDoc is not.
import type {
  JsonValue, JsonObject, IrNodeType, TokenMap, ComponentPropValues, IndexRow, IrNode, LayerFile, ScreenExport,
} from "../bridge/src/doc-types.ts";
import type { CssShadow, PlacedGradient } from "./css-paint.ts";
export type * from "../bridge/src/doc-types.ts";

// ================================================================ the screen documents a reader accepts

/**
 * Any screen document a design-to-code reader accepts: a `--node` pull ({nodes}), a page-walk layer file
 * ({tree}) or a bare node tree. A real union — narrow with export-shape.ts (isScreenExport / isLayerFile /
 * isIrNode), and get the roots with screenRoots(). (bridge/src/doc-types.ts keeps its own `ScreenDoc`,
 * a wide optional bag, for the bridge side; it is deliberately NOT re-exported here.)
 */
export type ScreenDoc = ScreenExport | LayerFile | IrNode;

// ================================================================ codeconnect.local.json (map-validate.ts is THE source of truth)

/** kinds.ts TYPE_TO_KIND values — the transform vocabulary. Note TEXT → "string" (not "text"). */
export type MapPropKind = "enum" | "boolean" | "string" | "instance";
export type MapStatus = "active" | "deprecated" | "needs-review";
export interface EnumPropMap { kind: "enum"; codeProp: string; values?: Record<string, string | number | boolean | null>; default?: string | number | boolean; omitDefault?: boolean }
export interface BooleanPropMap { kind: "boolean"; codeProp: string; default?: boolean; omitDefault?: boolean }
export interface StringPropMap { kind: "string"; codeProp: string }
export interface InstancePropMap { kind: "instance"; codeProp?: string; slot?: string }
export type PropMap = EnumPropMap | BooleanPropMap | StringPropMap | InstancePropMap;
export interface MapCodeTarget { module: string; export: string }
export interface MapEntry {
  figma: { name: string; key?: string; id?: string; unstable?: boolean };
  code: MapCodeTarget & { targets?: Record<string, Partial<MapCodeTarget>> };
  props?: Record<string, PropMap>;
  variantOverrides?: Array<{ when: Record<string, string>; code: MapCodeTarget }>;
  childrenByLayer?: { layerNamePattern?: string; slot?: string };
  status?: MapStatus;
  /** free text for people; no tool reads it */
  note?: string;
}
export interface CodeConnectMap {
  version: 1;
  figmaFileKey?: string;
  /** keyed by publish key (or node id when unpublished, or the SCREEN's instance key for a confirmed re-key proposal) */
  components: Record<string, MapEntry>;
}
/** map-validate.ts validateMap() */
export interface MapValidationResult { ok: boolean; errors: Array<{ path: string; message: string }> }

// ================================================================ component-match.ts

/** What matchByNameAndSignature() reads per instance: plan-skeleton's rows (keys `null`, no screen label) or visibleInstances()' output. */
export interface MatchInstance {
  /** the screen label; absent when the caller matches one screen and lists no screens (plan-skeleton) */
  screen?: string;
  nodeId: string;
  /** the layer name */
  layer: string;
  /** setName || main name || layer name */
  name: string;
  /** absent (visibleInstances) or null (plan-skeleton's rows) when the export has no key */
  key?: string | null;
  setKey?: string | null;
  remote: boolean;
  variant: Record<string, string> | null;
  props: ComponentPropValues;
}
/** component-match.ts visibleInstances(): always labelled; a missing key is absent, never null. */
export interface VisibleInstance extends MatchInstance { screen: string; key?: string; setKey?: string }
export interface MatchTarget { id?: string; key?: string; name: string; type: "COMPONENT" | "COMPONENT_SET"; page?: string }
export interface MatchAlternative { id?: string; key?: string; page?: string; score: number }
export type MatchEvidence = "name+signature" | "name+no-props";
export type MatchTie = "duplicate-definitions" | "different-signatures";
export interface MatchRow {
  name: string;
  instances: number;
  nodeIds: string[];
  screens: string[];
  instanceKeys: string[];
  remote: boolean;
  /** some instance of this name resolves to the catalog by KEY */
  byKey: boolean;
  match: MatchTarget | null;
  alternatives: MatchAlternative[];
  reasons: string[];
  evidence?: MatchEvidence;
  tie?: MatchTie;
  /** every catalog entry sharing this name, in catalog order — set only when there are 2 or more;
   *  nameVerdict's "ambiguous" when none verified; plan-skeleton's `catalog.by:"ambiguous"` lists them) */
  candidates?: MatchCandidate[];
}
/** component-match.ts nameVerdict(): the one name rule cross-check and plan-skeleton share. */
export interface NameVerdict { status: "matched" | "ambiguous" | "unmatched"; reason: string }
/** A same-named catalog entry (MatchRow.candidates, PlanComponentMatch `by:"ambiguous"`). */
export interface MatchCandidate { id?: string; key?: string; name: string }
export interface MatchSummary {
  instances: number; names: number; byKey: number; proposed: number; proposedWithSignature: number; withCandidates: number; unmatched: number; remote: number;
}
/** A row matchByNameAndSignature proposes: it has a catalog match (and none by key). */
export type ProposedMatchRow = MatchRow & { match: MatchTarget };
export interface MatchResult { rows: MatchRow[]; proposals: ProposedMatchRow[]; summary: MatchSummary }
/** cross-check.ts componentProposals[] — a MatchRow reshaped for a person to confirm. */
export interface ComponentProposal {
  name: string; instances: number; screens: string[]; instanceKeys: string[]; remote: boolean;
  catalog: MatchTarget | null; evidence?: MatchEvidence; tie: MatchTie | null; alternatives: MatchAlternative[]; reasons: string[];
  confirmed: boolean;
  /** a label only — this name is already mapped in the project's code-connect map */
  alreadyMapped?: true;
  /** how many OTHER exported screens use the same instance or set key (shared chrome); ordering only */
  sharedWith?: number;
}

// ================================================================ findings (audit.ts / cross-check.ts / drift-lint.ts)

export type Severity = "blocker" | "warning" | "info";
/** the ONLY codes that may be emitted as a blocker (audit.ts `add` / cross-check.ts `push` accept
 *  "blocker" with these codes only — a compile error otherwise). audit.ts BLOCKER_CODES lists them at runtime. */
export type BlockerCode = "export-truncated" | "export-unreadable" | "assets-failed" | "missing-font" | "token-name-collision";
export interface SeverityCounts { blockers: number; warnings: number; info: number }

export type AuditPlatform = "web" | "ios" | "android" | "react-native" | "flutter";
export type AuditFindingCode =
  | "export-truncated" | "export-unreadable" | "props-unreadable" | "assets-failed" | "not-ready-for-dev" | "detached-instance" | "missing-font" | "no-auto-layout"
  | "self-inconsistent-geometry" | "fake-status-bar" | "fake-home-indicator" | "diamond-gradient" | "image-scale-mode"
  | "stroke-align" | "fixed-size-text" | "contrast-manual" | "low-contrast" | "negative-spacing" | "off-grid-spacing"
  | "corner-smoothing" | "shadow-spread" | "background-blur" | "progressive-blur" | "exotic-effect" | "blend-mode"
  | "small-touch-target" | "near-duplicate-colors" | "missing-component-states" | "component-states-unchecked"
  | "low-token-binding" | "heavy-asset" | "prototype-navigation" | "state-in-sibling" | "unexported-frames"
  | "default-copy-in-instance" | "prototype-target-not-exported" | "non-text-contrast" | "undesigned-open-state"
  | "near-token-color" | "duplicate-root-subtree";
export type CrossCheckFindingCode =
  | "foreign-token-library" | "token-library-matches" | "token-name-collision" | "token-name-collision-elsewhere"
  | "token-absent-from-design-system" | "unresolvable-token" | "catalog-rekeyed" | "catalog-covers-nothing"
  | "partial-catalog-coverage" | "catalog-covers-screen" | "name-matched-components" | "ambiguous-component-name"
  | "font-family-stray" | "font-not-in-design-system" | "text-style-near-miss" | "text-style-absent"
  | "sentinel-token-value" | "single-mode-export" | "derived-mode-contrast" | "mixed-mode-bindings" | "token-pair-contrast";

/** One sentinel token value (cross-check's sentinel-token-value). */
export interface SentinelTokenValue { name: string; collection: string | undefined; mode: string; value: number }
/** One text/background token pair below WCAG AA in a mode nobody rendered (cross-check's derived-mode-contrast). */
export interface ContrastFailure { mode: string; fg: string; bg: string; ratio: number; nodes: string[]; sample: string }
/** One token pair below WCAG in a mode a screen RENDERS, deduplicated over the run's screens (cross-check's
 *  token-pair-contrast): text at 4.5:1 (3:1 large), a control's stroke against the background around it at 3:1. */
export interface TokenPairRow { kind: "text" | "non-text"; fg: string; bg: string; mode: string; ratio: number; required: number; screens: string[]; nodes: string[] }
/** One colour collection a screen binds from, in the mode it resolves to (cross-check's mixed-mode-bindings). */
export interface ModeBindingRow { collection: string; mode: string; tokens: string[]; nodes: string[] }
/**
 * The extra fields a finding carries beside severity/code/message, by the code that writes them (the
 * writers are audit.ts `add(…, extra)` and cross-check.ts `push(…, extra)`; a finding of any other code
 * carries none). Typed optional fields rather than an open `[extra: string]` bag, so a reader gets the
 * real type — and a misspelt field is a compile error, not an `unknown`.
 */
export interface FindingExtras {
  // ---- audit.ts
  /** self-inconsistent-geometry */
  statedH?: number; expectedH?: number | null; heightMode?: string;
  /** small-touch-target */
  size?: { w: number; h: number }; min?: number;
  /** low-contrast */
  ratio?: number; required?: number;
  /** low-contrast / contrast-manual / fixed-size-text: the layer's own text (truncated) — the layer NAME often isn't it */
  text?: string;
  /** missing-component-states */
  component?: string; missing?: ControlState[];
  /** component-states-unchecked: the controls no catalog defines */
  controls?: string[];
  /** heavy-asset (the row of <Screen>.assets.json `heavy`) */
  file?: string; bytes?: number; paths?: number; embeddedRaster?: number;
  /** prototype-navigation: where the prototype goes, and from how many visible layers */
  destination?: string; destinationId?: string; navigation?: string; sources?: number;
  /** state-in-sibling: the undrawn state, and the same-page frames whose copy reads like it */
  state?: ScreenStateKey; candidates?: Array<{ id: string; name: string; text: string }>;
  /** unexported-frames: node ids screenshotted into assets/ but never exported */
  ids?: string[];
  /** low-token-binding */
  category?: AuditCategory;
  /** near-duplicate-colors (the hexes, as the export spells them) */
  colors?: string[];
  /** default-copy-in-instance / non-text-contrast / undesigned-open-state / props-unreadable: every node the finding covers (nodeId = the first) */
  nodeIds?: string[];
  /** default-copy-in-instance: the copy the not-overridden instances show, and the copies the others show */
  copies?: { default: string; overridden: string[] };
  /** prototype-navigation: false when the destination was never exported (no index row, not drawn in this tree) */
  exported?: boolean;
  /** non-text-contrast: the stroke and the colour around the control (hex), and the tokens bound to them when any */
  stroke?: string; backdrop?: string; strokeToken?: string; backdropToken?: string;
  /** duplicate-root-subtree: the in-flow node the stray absolute copy duplicates */
  twinId?: string;
  /** a cross-file warning to CONFIRM with the user before building on its default — the question */
  confirm?: string;
  // ---- cross-check.ts
  /** foreign-token-library: the screen's collections the design system does not have */
  collections?: Array<{ name: string; key?: string; twinKey?: string; twinName?: string }>;
  /** foreign-token-library: the screen's variables in those collections, classified by NAME against the design system */
  nameMap?: { agree: number; differ: number; undecidable: number; absent: number;
    /** rows of an export without `collectionKey` whose collection NAME a design-system collection also has — counted by name, so they may belong to either; absent when 0 */
    ambiguous?: number };
  /** token-name-collision */
  token?: string; key?: string; alsoKnownAs?: string; screenValue?: Record<string, string>; designSystemValue?: Record<string, string>;
  usedAt?: Array<{ screen: string; nodeId: string; field: string }>; scope?: string;
  /** token-name-collision-elsewhere */
  keys?: Array<string | undefined>; mine?: Array<string | undefined>;
  /** unresolvable-token: names; token-absent-from-design-system: {name, near}; sentinel-token-value: the values */
  tokens?: string[] | Array<{ name: string; near: string | null }> | SentinelTokenValue[];
  /** catalog-rekeyed */
  rekey?: MatchSummary; proposals?: number;
  /** catalog-covers-nothing / partial-catalog-coverage */
  coverage?: { distinct: number; byLocalKey: number; byKey: number; byName: number; ambiguousName?: number; localPct: number | null };
  /** name-matched-components / ambiguous-component-name */
  components?: Array<{ setName: string; catalogName?: string; catalogKey?: string; propOverlap?: string; verified?: false; candidates?: number }>;
  /** font-family-stray */
  families?: Array<{ family: string; count: number }>;
  /** font-not-in-design-system */
  fonts?: string[]; designSystemFonts?: string[];
  /** text-style-absent: names; text-style-near-miss: {name, near} */
  styles?: string[] | Array<{ name: string; near: string }>;
  /** derived-mode-contrast */
  mode?: string; pairs?: ContrastFailure[];
  /** token-pair-contrast (the rendered modes, deduplicated over the run's screens) */
  tokenPairs?: TokenPairRow[];
  /** mixed-mode-bindings: per bound colour collection, the mode it resolves to and what binds it */
  bindings?: ModeBindingRow[];
  /** single-mode-export */
  collection?: string; exportedMode?: string; modes?: string[];
}
/** One finding: severity/code/message, where it is, and its code's extras (FindingExtras). */
export interface Finding<Code extends string = string> extends FindingExtras {
  severity: Severity;
  code: Code;
  message: string;
  /** `code`, or `code@nodeId`, plus `~n` for the n-th repeat of that pair in one report
   *  (finding-id.ts findingIds) — the same id in audit and cross-check reports */
  id?: string;
  nodeId?: string;
  nodeName?: string;
  screen?: string;
  path?: string;
  /** set when a <out>.overrides.json entry changed this finding's severity */
  overridden?: { from: Severity; reason: string; decidedBy?: string; decidedAt?: string };
}
export type CrossCheckFinding = Finding<CrossCheckFindingCode>;
/** audit.ts findings: its own codes, plus cross-check's (merged in with `crossFile: true`); `overridden`
 *  when a <out>.overrides.json entry changed its severity. */
export type AuditFinding = Finding<AuditFindingCode | CrossCheckFindingCode> & { crossFile?: true };
/** One entry of design/audit/<screen>.overrides.json: which finding(s) (code, narrowed by nodeId / token /
 *  component when given), the severity the user decided, and why. */
export interface AuditOverride {
  code: string; nodeId?: string; token?: string; component?: string; collection?: string; mode?: string; category?: string; state?: string; screen?: string;
  severity: Severity; reason: string; decidedBy?: string; decidedAt?: string;
}
export interface AuditOverridesDoc { overrides: AuditOverride[] }

export type CoverageBucket = "localKey" | "libraryKey" | "proposed" | "nameOnly" | "ambiguous" | "newWork";
export interface CoverageEntry {
  setName: string;
  key?: string;
  matchedBy: "key" | "name" | null;
  scope?: "local" | "library";
  verified?: boolean;
  catalogName?: string;
  catalogKey?: string;
  propOverlap?: string;
  instances: number;
  ambiguous?: true;
  candidates?: number;
  bucket?: CoverageBucket;
  /** why a name-stage entry is unmatched/ambiguous (component-match nameVerdict's reason) */
  reason?: string;
  /** how much a name match proved (component-match's evidence) */
  evidence?: MatchEvidence;
}
export interface CrossCheckCoverage {
  instances: number; distinct: number; matchedByKey: number; matchedByLocalKey: number; matchedByName: number;
  ambiguousName: number; unmatched: number; pct: number | null; localPct: number | null;
  entries: CoverageEntry[];
  rekey?: (MatchSummary & { rekeyed: boolean }) | null;
  buckets?: Record<CoverageBucket, number>;
  hiddenOnly?: number;
}
/** Which inputs crossCheck() was given. `screens` = the screen LABELS (file stems), not paths. */
export interface CrossCheckInputs { screens: string[]; variables: boolean; tokens: boolean; components: boolean; stylesText: boolean }
/** cross-check.ts crossCheck(). audit.ts embeds the same shape (or a stub — see AuditCrossFile) under `crossFile`. */
export interface CrossCheckReport {
  summary: SeverityCounts;
  coverage: CrossCheckCoverage | null;
  componentProposals?: ComponentProposal[];
  componentResidual?: Array<{ name: string; instances: number; reasons: string[] }>;
  findings: CrossCheckFinding[];
  notChecked: string[];
  inputs: CrossCheckInputs;
}
/** audit.ts report.crossFile: the cross-check report, or — no design system given — a stub with coverage:null and `inputs: {}`. */
export type AuditCrossFile = CrossCheckReport | (Omit<CrossCheckReport, "inputs"> & { inputs: Partial<CrossCheckInputs> });

export type ControlKind = "button" | "input" | "select" | "toggle" | "tab" | "link";
export type ControlState = "hover" | "pressed" | "focus" | "disabled" | "error" | "selected" | "loading" | "open";
/** One control's state coverage. `catalog` says which catalog defined it and `matchedBy` how it was found there. */
export interface AuditComponentRow { name: string; kind: ControlKind; known: boolean; sampled?: boolean; present: ControlState[]; missing: ControlState[]; note?: string; catalog?: string; matchedBy?: "key" | "name" }
export interface AuditAnnotation { nodeId: string; nodeName: string; screen: string; label?: string }
export type AuditCategory = "color" | "typography" | "spacing" | "radius" | "effects";
export type ScreenStateKey = "loading" | "empty" | "error";
/** "not-applicable": a state that does not exist for what was audited (an empty LIST state of a dialog). */
export type ScreenStateValue = "designed" | "not-found" | "not-applicable";
/** The fixed three, plus `validation` only when the audited roots hold an input. */
export type AuditScreenStates = Record<ScreenStateKey, ScreenStateValue> & { validation?: ScreenStateValue };
/** The two fields of <Screen>.assets.json (bridge/src/write-out.ts writeScreenAssets) the audit reads. */
export interface ScreenAssetsDoc {
  heavy?: Array<{ file: string; bytes: number; paths?: number; embeddedRaster?: number }>;
  files?: Array<{ file: string; node?: string }>;
}
/** audit.ts audit() — also what --out writes to <out>.json. */
export interface AuditReport {
  platform: AuditPlatform;
  platformAssumed: boolean;
  crossFile: AuditCrossFile | null;
  grid: number;
  gridAssumed?: boolean;
  gridMismatch?: number | null;
  screenStatesScope: { rootsAudited: number; singleFrame: boolean };
  screens: string[];
  /** the root node id(s) audited — absent on older reports */
  nodeIds?: string[];
  summary: SeverityCounts;
  hiddenLayers?: { nodesSkipped: number; crossFileFindingsOmitted: number };
  /** overrides entries NOT applied, each with why (matched nothing / too broad / not a blocker code / no decidedBy) */
  overridesUnmatched?: Array<AuditOverride & { why: string }>;
  tokenBinding: Record<AuditCategory, { bound: number; total: number; pct: number | null }>;
  components: AuditComponentRow[];
  screenStates: AuditScreenStates;
  annotations: AuditAnnotation[];
  questions: string[];
  findings: AuditFinding[];
}

export type DriftCode =
  | "unknown-freshness" | "stale-snapshot" | "ambiguous-prop" | "duplicate-key" | "orphaned-entry" | "stale-name" | "stale-prop"
  | "uncovered-prop" | "kind-mismatch" | "no-variant-options" | "unknown-variant-value" | "unmapped-variant-value"
  | "double-mapped" | "unmapped-component" | "catalog-unreadable";
export interface DriftFinding {
  code: DriftCode;
  message: string;
  mapKey?: string; prop?: string; key?: string; name?: string; keys?: string[]; suggestedKey?: string;
  from?: string; to?: string; exportedAt?: string; ageMs?: number; maxAgeMs?: number;
  /** catalog-unreadable: the discovered catalog file left out */
  file?: string;
}
export interface FreshnessWarning { code: "unknown-freshness" | "stale-snapshot"; message: string }
/** drift-lint.ts driftLint(). (There is no `ok`: the CLI exits 1 on `errors.length`.) */
export interface DriftLintResult {
  errors: DriftFinding[];
  warnings: DriftFinding[];
  freshness: FreshnessWarning | undefined;
  /** mapped: components of the NAMED catalog with an entry; mappedElsewhere: entries resolved in another catalog read beside it */
  summary: { entries: number; catalogComponents: number; mapped: number; mappedElsewhere: number; errorCount: number; warningCount: number };
}
/** drift-lint.ts screenCoverage() */
export interface ScreenCoverage {
  distinct: number; instances: number; hiddenInstances: number; hiddenOnly: number; inCatalog: number; inMap: number;
  catalogPct: number | null; mapPct: number | null;
  unmapped: Array<{ setName?: string; key: string; instances: number }>;
}

// ================================================================ design/plan/<screen>.json (plan-skeleton.ts skeleton())

export type PlanLifecycle = "pending" | "awaiting-user" | "abandoned";
/** What a PERSON sets; "verified"/"static-only" were written by an older hook and are ignored by plan-status.ts. */
export type PlanStoredStatus = PlanLifecycle | "verified" | "static-only" | (string & {});
/** plan-status.ts status() */
export type PlanComputedStatus = PlanLifecycle | "failed" | "blocked" | "stale" | "unverified" | "static-only" | "verified" | "verified-with-deviations";
export type TokenKind =
  | "color" | "fontStyle" | "string" | "boolean" | "radius" | "fontSize" | "fontWeight" | "lineHeight" | "letterSpacing"
  | "spacing" | "borderWidth" | "size" | "opacity" | "number";
export type PlanTokenVerdict = "hidden-only" | "resolved" | "missing" | (string & {});
export type PlanComponentVerdict = "reused" | "new" | "missing" | (string & {});
export interface PlanTokenRow {
  /** the Figma variable's name — plan-skeleton always writes it; older hand-written plans (and raw
   *  unbound values: `null`) have none, and no row without one is compared for token identity */
  figmaName?: string | null;
  key?: string | null;
  collection?: string | null;
  kind: TokenKind | (string & {});
  value: JsonValue;
  mode?: string | null;
  bindings?: string[];
  sites?: { visible: number; hidden: number };
  aliasOf?: string;
  /** `collection` is absent when the export could not name the variable's collection (variables.ts) */
  keyCandidates?: Array<{ key?: string; collection?: string; value: JsonValue }>;
  note?: string;
  designSystem?: { match: "key" | "name"; key: string | null; value: JsonValue; /** null: not compared (the screen has no .vars.json, so the value IS the design system's) */ agrees: boolean | null } | null;
  // filled by the model / a person (plan-skeleton writes both as null; a hand-written row may omit them)
  codeToken: string | null;
  verdict?: PlanTokenVerdict | null;
  decision?: string;
  /** a person's reason for deliberately sharing this row's codeToken with another Figma name (silences
   *  verify-build's merged-token warning for this row) */
  acknowledged?: string;
  /** the sibling plan (`--seed-from`) this row's person-owned answer was copied from */
  seededFrom?: string;
  /** skeleton-owned, present only when a code map was read (code-joins.ts): the code token the project already has for
   *  this row, or null when none joined (codeJoinWarnings says why). A lead for `codeToken`, never written into it. */
  codeJoin?: CodeJoin | null;
  codeJoinWarnings?: CodeJoinWarning[];
}
/** How a token row joined the project's code: its committed code map, the one code token holding its value, or a step
 *  of Tailwind's default spacing scale. */
export type CodeJoinBy = "token-map" | "value" | "tailwind-scale";
export interface CodeJoin { codeToken: string; by: CodeJoinBy }
export type CodeJoinWarningCode = "ambiguous-value" | "no-code-token";
export interface CodeJoinWarning { code: CodeJoinWarningCode; message: string }
/** A component row's catalog entry. `by:"ambiguous"` names the same-named candidates a person must
 *  choose between — it is NEVER a match (no id/key/name of its own); narrow on `by` before reading `name`. */
export type PlanComponentMatch =
  | { by: "key" | MatchEvidence; id?: string; key?: string; name: string; confirmed?: false }
  | { by: "ambiguous"; candidates: MatchCandidate[] };
export type CodeUsageValue = string | number | boolean;
export type CodeUsageWarningCode = "unmapped-variant-value" | "uncovered-prop" | "ambiguous-prop" | "prop-value-mismatch" | "conflicting-code-prop" | "no-slot-name" | "no-code-target" | "ambiguous-variant-override"
  // the instance's props could not be read (IrNode.propsUnreadable): nothing about them is translated
  | "props-unreadable"
  // the write direction (code-usage.ts figmaUsageOf): a code value two Figma options map to; an instance prop (a slot) not written
  | "ambiguous-variant-value" | "slot-not-written";
export interface CodeUsageWarning { code: CodeUsageWarningCode; message: string; prop?: string }
/** An instance as its code component is used (code-usage.ts). Skeleton-owned: refreshed on every merge. */
export interface CodeUsage {
  module: string;
  export: string;
  /** the map entry's status: only "active" is a translation someone confirmed */
  status: MapStatus | null;
  /** code prop -> value, omitDefault applied */
  props: Record<string, CodeUsageValue>;
  /** slot -> the swapped-in component's node id, as the export gives it */
  slots: Record<string, string>;
  /** the entry's per-platform targets, when present */
  targets?: Record<string, Partial<MapCodeTarget>>;
  /** "icon-map": from the code map's `icons` (code-joins.ts), not the component map */
  via?: "icon-map";
}
export interface PlanComponentRow {
  nodeId?: string;
  name: string;
  layer?: string;
  key?: string | null;
  setKey?: string | null;
  variant?: Record<string, string> | null;
  props?: ComponentPropValues;
  catalog?: PlanComponentMatch | null;
  mapped?: { module: string | null; export: string | null; status: MapStatus | null } | null;
  /** present on a mapped row: the translated usage, or null when no code target could be named (see codeUsageWarnings) */
  codeUsage?: CodeUsage | null;
  codeUsageWarnings?: CodeUsageWarning[];
  /** Figma could not read the instance's properties: `props` is unknown, not empty, and `codeUsage` is null */
  propsUnreadable?: true;
  /** a person's answer: the module that renders it (`null`/absent: not decided, or new) */
  mapModule?: string | null;
  /** mapModule equals the map's module, but a person had filled it in first: a later map change does not replace it */
  mapModuleOwn?: true;
  verdict?: PlanComponentVerdict | null;
  decision?: string;
  insideInstance?: string;
  // older hand-written plans
  matchedByName?: string | null;
  figmaName?: string;
  note?: string;
  repoPath?: string;
  /** the sibling plan (`--seed-from`) this row's person-owned answer was copied from */
  seededFrom?: string;
}
/** anchors{}[nodeId]. A node is ANCHORED when one of mapModule/file/symbol/omitted is a non-blank string. */
export interface PlanAnchor { name?: string; type?: IrNodeType; parent?: string | null; mapModule?: string; file?: string; symbol?: string; omitted?: string;
  /** a layout-only wrapper (no paint) the build folded into this ancestor id; --compare checks the claim */
  foldedInto?: string;
  /** this (outermost instance) node is a shared shell — its subtree is counted apart in coverage.sharedShell */
  shared?: boolean }
export interface PlanHiddenRoot { id: string; name: string; type: IrNodeType; nodes: number }
export interface PlanDeviation { id?: string; nodeId?: string; nodeIds?: string[]; field?: string; designed?: JsonValue; built?: JsonValue; reason?: string; what?: string }
/** a person's acceptance of ONE report delta (node + field), bound to the export content and the built value.
 *  Written by `verify-screen --accept`; --compare re-checks every field and reopens it when any moved. */
export interface PlanWaiver {
  nodeId: string;
  /** the exact report delta `field` label ("font-size", "placement", "border-radius (top-left)") */
  field: string;
  /** = delta.expected at accept time */
  designed: JsonValue;
  /** = delta.actual at accept time */
  built: JsonValue;
  /** numeric slack on `built`; default = the field's own tolerance */
  tolerance?: number;
  /** the whole-export content hash at accept time */
  exportContentSha256: string;
  reason: string;
  decidedBy: string;
  /** ISO date */
  decidedAt: string;
  /** the report group id when accepted with --group */
  cause?: string;
}
/** an interaction the owner deliberately left unwired (removed from the graded set before grading). */
export interface PlanDescope {
  nodeId: string;
  trigger: string;
  destinationId?: string;
  exportContentSha256: string;
  reason: string;
  decidedBy: string;
  decidedAt: string;
}
/** A person's exemption. Only one WITH a reason counts (verify-build.ts ignores a reasonless entry — so it may lack one). */
export interface AllowedLiteral { value?: string; file?: string; reason?: string }
/** Pre-filled from an audit with blockers; overridden/reason/decidedBy/decidedAt are a person's. */
export interface PlanAuditGate {
  auditFile: string | null;
  /** `design/audit/<base>.cross.json` when plan-skeleton found it, else null (absent on older plans) */
  crossCheckFile?: string | null;
  verdict: "blocked" | (string & {});
  /** plan-skeleton writes every field below; a person edits them, so any may be missing (verify-build reads them defensively) */
  blockers?: string[];
  overridden?: string[];
  reason?: string | null;
  decidedBy?: string | null;
  decidedAt?: string | null;
}
/** verify-build.ts writes this; never `plan.status`. */
export interface PlanHookRecord {
  result: "pass" | "blocked";
  checkedAt: string;
  blocking: string[];
  warnings: number;
  planHash: string;
  /** rel path → sha256/16, or null when the file is not on disk */
  files: Record<string, string | null>;
  /** web profiles: anchored visible nodes whose id appears in a listed file, of how many */
  tagCoverage?: { tagged: number; anchored: number };
}
/** `schema` of the record plan-record.ts recordPlan() writes into plan.verification.recorded */
export const PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
/** what one report says, as the record counts it: high/medium/low = OPEN deltas; accepted = waived ones */
export interface PlanRecordCounts { high: number; medium: number; low: number; accepted: number; notMeasured: number; inferred: number }
/** one OPEN high/medium report delta, as the record lists it — these keys and no others */
export interface PlanRecordedDelta { nodeId: string; field: string; severity: "high" | "medium"; expected?: JsonValue; actual?: JsonValue }
/** report.behaviour.summary as a plan records it — violations = summary.fail, warnings = summary.warn, report = the report.json it came from */
export interface PlanA11yRecord { tool?: string; violations?: number; warnings?: number; report?: string }
/** The first record (no `schema`): only the report's facts; mode … a11y sat at verification's top level, beside the
 *  agent's keys. Still read (the top-level keys are the fallback); the next --record-plan rewrites it as @2. */
export interface PlanVerificationRecordV1 {
  schema?: undefined;
  by: "verify-screen --record-plan"; at: string; report: string; reportSha256: string; verdict: string; headline: string;
  behaviourHeadline?: string;
  counts: PlanRecordCounts;
}
/** The tool-owned record of one --compare run, written whole by plan-record.ts recordPlan() — a closed set
 *  (doc-guards.ts recordProblems): verify-build blocks on a key outside it, a value of the wrong kind, or a
 *  verdict/headline/count that the report it names (same sha256) does not say. */
export interface PlanVerificationRecord extends Omit<PlanVerificationRecordV1, "schema"> {
  schema: typeof PLAN_VERIFICATION_RECORD_SCHEMA;
  /** "static-only" + the measured file's reason (no renderer) when nothing was rendered */
  mode: "rendered" | "static-only";
  reason?: string;
  renderer?: string;
  /** the report .json/.md and the report's own artifacts that exist on disk, project-relative */
  artifacts: string[];
  deltas: PlanRecordedDelta[];
  /** only when the report's behaviour checks ran */
  a11y?: { tool: string; violations: number; warnings: number; report: string };
}
/** one thing the build does that the design never drew — judged against best practice, never "matched",
 *  never the verdict. kind: plan-declared interaction, an interaction whose destination was never exported, a state
 *  measured on a node whose design draws none, or an agent-written row (measured.json / evidence `inferred[]`). */
export interface InferredRow {
  kind: "plan-interaction" | "undesigned-interaction" | "undrawn-state" | "agent";
  nodeId?: string; name?: string; trigger?: string; state?: string; built?: string; why: string;
}
/** A plan's verification block. `recorded` is the tool's (--compare --record-plan writes it whole), `hook` is
 *  verify-build's, everything else is the agent's. Readers take mode … a11y from a recorded@2 block and fall back to
 *  the top-level keys below only without one (a hand-written or native plan, a recorded@1 plan): beside a recorded@2
 *  those keys — and a hand headline/verdict — are ignored, with a warning (verification-evidence.ts verificationFacts). */
export interface PlanVerification {
  /** the fallback for a plan with no recorded@2 — as are reason, renderer, artifacts, deltas and a11y */
  mode?: "rendered" | "static-only" | (string & {});
  reason?: string;
  renderer?: string;
  /** Documented as arrays; a plan read from disk may hold anything (the guard does not check them — a plan was seen holding objects there). */
  artifacts?: string[] | JsonValue;
  deltas?: JsonValue[] | JsonValue;
  /** the agent's: which states/themes/sizes were rendered, and which were not (with why) */
  coverage?: { rendered?: string[]; notChecked?: Array<string | { what?: string; why?: string }> };
  /** report.behaviour.summary, copied by hand where --record-plan does not run */
  a11y?: PlanA11yRecord;
  /** hand-written; read (against the report) only for a plan with no `recorded` */
  verifyScreenVerdict?: string | { verdict?: string };
  verdict?: string | { verdict?: string };
  hook?: PlanHookRecord;
  /** what `verify-screen --compare --record-plan` recorded (tool-owned; the report is the verdict) */
  recorded?: PlanVerificationRecord | PlanVerificationRecordV1;
  // A model-written verification block often carries more (interactionScript, typecheck, dataDtNode,
  // interactions, …): nothing reads those, and the hook's rewrite carries them through untouched.
}
/** one step of plan.navigate / probe --steps. `goto` is a same-origin path ("/x?y"). Never fill/press:
 *  steps are replayed in many contexts, so they must be idempotent and must never submit anything. */
export type ProbeStep = { click: string } | { waitFor: string } | { goto: string };
/** what a plan interaction's activation should produce; `selector:<css>` = that selector appears. */
export type PlanInteractionExpect = "dialog" | "url" | `selector:${string}`;
/** a plan.interactions[] row — keyed nodeId + trigger like an export reaction. */
export interface PlanInteraction { nodeId: string; trigger: string; expect: PlanInteractionExpect; destinationId?: string; name?: string }
/** one anchor worth filling `mapModule` on first (plan-skeleton.ts suggestAnchors); `covers` = the visible
 *  nodes it stands for (itself + descendants). "screen" is the screen frame itself, listed first. */
export interface AnchorSuggestion { id: string; name: string; why: "screen" | "section" | "instance" | "repeat"; covers: number }
export interface Plan {
  schema?: "designtwin/plan@2" | (string & {});
  /** the plan's own file stem: <Layer>__<id> */
  screen?: string | null;
  screenName?: string | null;
  nodeId?: string | null;
  route?: string | null;
  /** the screen export, project-relative */
  file?: string | null;
  exportedAt?: string | null;
  status?: PlanStoredStatus;
  /** the target profile: "web-tailwind", or {profile: "web-tailwind", stack, …} */
  target?: JsonObject | string | null;
  architecture?: JsonObject | null;
  /** opt out of the web data-dt-node tag check (verify-build.ts); honoured only with a non-empty reason */
  tagging?: { off?: boolean; reason?: string } | null;
  files?: string[];
  tokens?: PlanTokenRow[];
  components?: PlanComponentRow[];
  anchors?: Record<string, PlanAnchor>;
  hidden?: PlanHiddenRoot[];
  /** skeleton-owned, refreshed on every merge, not in counts */
  anchorsSuggested?: AnchorSuggestion[];
  deviations?: PlanDeviation[];
  /** accepted report deltas (verify-screen --accept); excluded from verify-build's planHash */
  waivers?: PlanWaiver[];
  /** interactions deliberately not wired (owner-only); excluded from verify-build's planHash */
  descopes?: PlanDescope[];
  auditGate?: PlanAuditGate | null;
  counts?: { tokens: number; tokensVisible: number; instances: number; anchors: number; hiddenNodes: number };
  allowedLiterals?: AllowedLiteral[];
  verification?: PlanVerification;
  /** the steps that take a freshly loaded page to this screen (a section behind a click). Closed,
   *  navigation-only vocabulary (probe-steps.ts parseSteps); rows are validated where used, not by the plan guard. */
  navigate?: Array<ProbeStep | JsonValue>;
  /** interactions the export does not carry (no prototype reaction) — merged at --expect when valid
   *  (probe-steps.ts / verify-expect.ts); only this list's hash binds the expectation (planInteractions.sha256). */
  interactions?: Array<PlanInteraction | JsonValue>;
  // A filled plan often carries more (layout, states, assets, openQuestions, componentCatalog, …): no
  // reader looks at those, and merge() / the hook's rewrite carry them through untouched.
}

// ================================================================ verify-screen.ts

export type DrawnState = "hover" | "pressed" | "focus";
/** One expectation row: ONLY values the export states (a field the export does not define is absent). */
export interface VerifySpec {
  nodeId: string;
  /** Figma's error on a layer the export could not read: what it should look like is unknown, so --compare lists it as not
   *  measured whatever the build draws, and the verdict stays incomplete until the layer is fixed and pulled again */
  unreadable?: string;
  /** the node draws paint this method does not compare (visible effects, a gradient/image fill) — never foldable */
  decorated?: true;
  name: string;
  type: IrNodeType;
  path?: string;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  lineHeight?: number;
  letterSpacing?: number;
  color?: string | null;
  /** a text in several sizes, weights or colours: its parts in order, each compared at its own letters. (`fontSize`, `color`… are the first
   *  part's: the probe reads them where that one's words are) */
  runs?: TextLook[];
  /** a capture check: the text's characters by style, in order (one part when it has one), each compared where the page draws it */
  parts?: TextPart[];
  /** a captured text's spaces between its words (as measured: MeasuredStyles), and its first line's indent, px */
  spaces?: Array<number | null>;
  indent?: number;
  /** …and its later paragraphs' (of a text with line breaks): [which, px] */
  indents?: Array<[number, number]>;
  /** a capture check: what this frame does not paint, so that what the page paints there is a difference (`radius`: it is
   *  painted, with square corners; `picture`: it holds none) */
  /** …and where this text's first line starts, frame-relative (its layer's box, placed at its top) */
  textTop?: number;
  bare?: { background?: true; border?: true; radius?: true; picture?: true };
  /** a capture check: a frame's or text's drop and inner shadows, and a frame's gradient fills, bottom to top ([]: none), each
   *  held against what the page would be captured with now (css-paint.ts) */
  shadows?: CssShadow[];
  gradients?: PlacedGradient[];
  backgroundColor?: string | null;
  /** an SVG's paint */
  fill?: string | null;
  placeholder?: true;
  /** who says this TEXT is a placeholder: "plan" = a plan deviations[] row with field "placeholder"; absent = its layer or
   *  token name says so */
  placeholderFrom?: "plan";
  placeholderText?: string;
  placeholderColor?: string | null;
  /** some of a text with signs is slanted, in small capitals or has font features, which no field compares */
  ownFace?: true | "slant";
  /** Figma's text case on a TEXT node (font.case); `text` keeps the stored string — compare the rendered one */
  textCase?: "upper" | "lower" | "title";
  /** how a TEXT's lines are aligned: where each starts is then compared (text-lines.ts). Absent: a list, a placeholder, a captured text */
  align?: TextAlign;
  /** px each line of `text` is indented by its paragraph's own setting, when any is */
  lineIndents?: number[];
  /** Figma wraps a line of `text`: it goes on at the box's edge */
  linesWrap?: true;
  /** how wide the box is that `text` wraps in, when it does not hug it */
  lineRoom?: number;
  /** …and where that box starts, frame-relative, of a centred or right-aligned text */
  lineRoomX?: number;
  /** `text` starts with empty lines: where its first words' line is, frame-relative, when the export tells */
  firstLineTop?: number;
  /** …and how far from its box's top. Both also when it ends with empty lines that raise the words of a box of a fixed height */
  firstLineIn?: number;
  /** `text` ends with empty lines: the height of its box with them; null, a box of a fixed height, which they do not change */
  linesHeight?: number | null;
  /** it is a list, or has one: Figma draws its markers inside its box, so its box and ink start further out than its letters */
  list?: true;
  /** what is between each line of `text` with letters and the one before it: px (its paragraph spacing, empty lines of a known height),
   *  and how many more empty lines; null, not known. Absent: nothing but its empty lines */
  lineGaps?: Array<[number, number] | null>;
  /** how high each line of `text` with letters is, px, the least and the most (which of its parts is on which row is not told); null: the
   *  font says. Absent: `lineHeight`, all of them */
  lineHigh?: Array<[number, number] | null>;
  /** …and how high a line is whose largest letters are of this size, when that is the same everywhere in it */
  sizeHigh?: Record<string, number>;
  /** the font says how high a line is, and its box how high that is */
  lineAuto?: number;
  /** its parts have several sizes, or one is a superscript or a subscript, which a font feature draws smaller */
  sizes?: true;
  /** `text` starts or ends with empty lines: the room the design leaves to the layer before it and after it, when its parent stacks them */
  gapAbove?: number; gapBelow?: number;
  /** it hugs its words, but a line of only white space can be the widest: its box says nothing of its letters */
  blankLine?: true;
  /** it has wide spaces whose width or line breaks were not measured in Figma (text-lines.ts wideUnknown) */
  wideUnknown?: true;
  /** the design cuts it off (an ellipsis, a number of lines): what it does not show the page need not show either */
  truncates?: true;
  /** a layer around it that clips its content ends before the text does: from where to where it shows, px from the start of its box (across, when it
   *  is centred or right-aligned: from the middle or the end), null at an end that is not clipped. [0, 0]: not known, as where it is in that layer is not */
  clipped?: { x?: [number | null, number | null]; y?: [number | null, number | null] };
  /** what the plain spaces each line starts and ends with are worth in spaces of the letter beside them, when a part of
   *  another size has them; null: not known, its font or its letter spacing is another too */
  lineSpaces?: Array<[number | null, number | null]>;
  /** the node whose drawn state this spec inherits (the owner — hover the owner, not this node); absent = itself */
  drawnStateFrom?: string;
  borderColor?: string | null;
  borderWidth?: number;
  /** [top, right, bottom, left] when weights are per-side */
  borderWidths?: number[];
  borderRadius?: number;
  radiusCorners?: { tl: number; tr: number; br: number; bl: number };
  gap?: number;
  padding?: number[];
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  positionFrom?: "box" | "renderBox";
  opacity?: number;
  drawnState?: DrawnState;
  drawnStateWhy?: string;
  drawnStateOwn?: true;
  tokens?: TokenMap;
  frameId?: string;
  /** node ids of every ancestor, nearest first, the frame root excluded (a probe scopes a text match to a
   *  tagged ancestor with it; --compare does not read it). Absent on older expectations. */
  ancestorIds?: string[];
  /** the node is absolutely positioned in its auto-layout parent (IrNode.absolute) — never "below the fold" */
  absolute?: true;
  /** the design does not show it: it or an ancestor has opacity 0, or it sits in a clipping box of no size */
  unseen?: true;
  /** the node or an ancestor is one of a frame's fixed children (pinned while scrolling) — never "below the fold" */
  fixed?: true;
  /** a TEXT whose identical string repeats in >=3 sibling rows (placeholder copy); compare may demote its text delta */
  repeatedText?: true;
  /** the rows' group — every spec sharing it is the same text slot in a sibling row */
  repeatedTextGroup?: string;
  /** the ids of the SAME node (component key + visible name path under the outermost instance) in sibling
   *  exports of the same Figma file — a probe may match an element tagged with one of them ("tag-alias") */
  aliases?: string[];
  /** the lowest of several solid fills, when `backgroundColor`/`fill` is what they look like together: a build that draws the
   *  others in layers of their own has this one */
  paintUnder?: string;
  /** `width` is the text's INK width (renderBox.w), compared with tolerance textInk */
  widthFrom?: "renderBox";
  /** `width` is a box that hugs its words, in whole pixels and now and then one more than they need: how wide their ink is, which tells.
   *  null: the export does not say (an effect or a stroke is in its render bounds) */
  inkWidth?: number | null;
  /** …that ink is a text decoration's, which runs from where the text starts to where it ends */
  inkLined?: true;
  /** a fixed-width TEXT's box width (box.w) in a parent that hugs its width — the box sizes the parent, so the text's own
   *  (unpadded) element width is compared against it, field `width (text box)`, tolerance size */
  boxWidth?: number;
  /** a fixed, unclipped axis whose in-flow content (with padding) overflows the box: the nominal size `width`/`height`
   *  states and the content size the design shows. A size delta stays a delta, marked `cause: "nominal-overflow"` */
  nominalOverflow?: { w?: { nominal: number; content: number }; h?: { nominal: number; content: number } };
  /** an exported asset (an asset file or vector geometry): an <img>/<svg> leaf carrying its id is the node, so its box is measured */
  asset?: true;
  /** the files this exported asset may be built from (its own, and an image fill's source) and their identities (content-hash.ts) */
  assetIdentity?: { files: string[]; ids: string[];
    /** the designer tilted the layer, by more than quarter turns and flips (its file holds that): another file turned a little may be the same picture */
    turned?: true };
  /** the row exists only for its asset identity: no matching element leaves it unverified, not "not measured"
   *  (a tagged element that is hidden is not measured) */
  assetOnly?: true;
  /** an assetOnly layer's own opacity, when the design fades it (`opacity` is not stated: its file may hold it already) */
  assetOpacity?: number;
  /** padding sides that cannot be compared (a fixed axis that is overfull or centres its content) */
  paddingSkip?: Array<"top" | "right" | "bottom" | "left">;
  /** how each axis is sized in auto layout (absent = fixed) — a growing hug axis alone is no size suspect */
  sizing?: { w?: "hug" | "fill"; h?: "hug" | "fill" };
  /** the design's stroke alignment (strokes.align) — a ring read on the other side of the box is noted, not a delta */
  strokeAlign?: "inside" | "outside" | "center";
  /** the design's stroke takes layout space (strokesIncludedInLayout) — a hug box drawn with a ring instead is noted */
  strokesInLayout?: true;
}
/** a visible layer with no value of its own to compare, so no row in `nodes`: only how see-through it is counts. */
export interface VerifyWrapper { nodeId: string; name: string; path?: string;
  /** stated when the design fades it (absent: 1) */
  opacity?: number;
  /** as VerifySpec.ancestorIds and frameId */
  ancestorIds: string[]; frameId?: string;
  /** it draws something this method does not compare (VerifySpec.decorated): judged by itself, not only by what it holds */
  paints?: true;
  /** drawn in a hover/focus/pressed state: not looked for at rest */
  drawnState?: DrawnState }
export interface VerifyFrame { nodeId: string; name: string; w?: number; h?: number; x?: number; y?: number; clip?: boolean;
  /** the frame root's prototype scroll direction (IrNode.scroll) — a frame designed to scroll sideways is no overflowX delta */
  scroll?: "horizontal" | "vertical" | "both" }
/** A root frame as an expectation lists it (no position). */
export type VerifyRootFrame = Omit<VerifyFrame, "x" | "y">;
export interface VerifyInstance { nodeId: string; name: string; setName?: string; setKey?: string; variant?: string; props?: ComponentPropValues;
  /** the root it is under, on a multi-root export's second and later roots only (as VerifySpec.frameId) */
  frameId?: string }
export interface VerifyInteraction { nodeId: string; name: string; trigger: string; action?: string; destinationId?: string; destination?: string;
  /** false when destinationId is no node of the export for the SAME Figma file (only false is written) */
  destinationExported?: boolean;
  /** the row came from plan.interactions[] (absent = the export's reactions) */
  source?: "plan";
  /** the plan row's `expect` (dialog | url | selector:<css>) — `action` is derived from it */
  expect?: string;
  /** the destination frame's overlay settings (an overlay/swap whose destination root is exported); `from:
   *  "default"` = the export emits no overlay block for it, i.e. Figma's defaults (centred, no scrim, no click-outside) */
  overlay?: VerifyOverlay }
/** serialize.ts emits a destination root's overlay block only when it differs from the default. */
export interface VerifyOverlay { position: string; closeOnClickOutside: boolean; background: string | null; from: "export" | "default" }
export interface NotComparable { nodeId: string; name: string; field: string; value: JsonValue; why: string }
/** How a page is measured, where it differs from the default (light, with a mouse): `prefers-color-scheme: dark`, and a touch
 *  device (Playwright's isMobile and hasTouch). `{}` is the default; a file that states none was, or is to be, measured so. */
export interface Emulation { colorScheme?: "dark"; mobile?: true }
/** <Screen>.expected.json (verify-expect.ts buildExpectation) */
export interface VerifyExpectation {
  schema: "designtwin/verify-expectation@2" | (string & {});
  screen?: string;
  exportedAt?: string;
  exportContentSha256?: string;
  /** built from several exports (a flow): each of them, in the order exportContentSha256 hashes them */
  exports?: ExportInput[];
  reference?: string | null;
  /** `{}` when the export had no roots */
  frame: Partial<VerifyRootFrame>;
  frames?: Array<Partial<VerifyRootFrame>>;
  coordinates?: string;
  note?: string;
  measuredKeys?: Record<string, string>;
  tolerance?: Record<string, number>;
  counts?: { nodes: number; instances: number; interactions: number; notComparable: number; hidden: { layers: number; nodes: number; specsSkipped: number; instancesSkipped: number; interactionsSkipped: number } };
  nodes: VerifySpec[];
  /** a text in several styles has them all in `runs` (absent on an older expectation, which has its first part's only: such a text is not judged) */
  textRuns?: true;
  /** the visible layers without a row (absent on an older expectation: then no opacity but a row's own is compared) */
  wrappers?: VerifyWrapper[];
  /** the design is a screen written from the page (verify-screen --expect --capture): each layer's element is known, and the
   *  words, paints and boxes are the page's own */
  capture?: true;
  /** --capture: the pictures of the arrows the browser draws on selects, each `in` its select's layer; no spec row */
  arrows?: Array<{ nodeId: string; name: string; path: string; in: string }>;
  instances?: VerifyInstance[];
  interactions?: VerifyInteraction[];
  notComparable?: NotComparable[];
  hidden?: { roots: Array<{ nodeId: string; name: string; path?: string }>; ids: string[] };
  /** the plan whose interactions[] were merged (only their hash binds — a change makes --compare incomplete) */
  planInteractions?: PlanInteractionsInput;
  /** the plan whose placeholder rows (deviations[] field "placeholder") were read — their hash binds like interactions[] */
  planPlaceholders?: PlanPlaceholdersInput;
  /** the reference PNG's geometry over the first frame (absent: an older expectation, or no reference) */
  referenceImage?: VerifyReferenceImage | VerifyReferenceUnusable;
  /** every exported file by identity: a build that draws one of these on the wrong node shows the wrong asset (absent: no asset manifest) */
  assetIds?: Record<string, string>;
  /** how the page is to be measured (--expect --color-scheme / --mobile); absent: light, with a mouse */
  emulate?: Emulation;
}
/** expectation.planInteractions: which plan, the hash of its interactions[] (plan-binding.ts),
 *  how many rows were merged and the ones dropped with why. */
export interface PlanInteractionsInput { plan: string; sha256: string; merged: number; dropped: Array<{ nodeId: string; why: string }> }
/** expectation.planPlaceholders: which plan, the hash of its placeholder rows (plan-binding.ts), the
 *  TEXT nodes compared as placeholders because of them, and the rows dropped with why. */
export interface PlanPlaceholdersInput { plan: string; sha256: string; nodeIds: string[]; dropped: Array<{ nodeId: string; why: string }> }

/** What a probe measures for one element. Keys beyond the canonical ones are reported as unknown, so the bag is open.
 *  `null` = the probe could not read the value (the shipped probe gives the reason in MeasuredNode.unmeasured[key]);
 *  --compare lists it as not measured, never as checked. */
/** who paints an element whose own background-color is transparent. */
export interface PaintedBy { backgroundColor: string; via: "ancestor" | "child"; tag: string; depth: number; dt?: string }
/** A table cell: per side [top, right, bottom, left], the cells across that edge in a `border-collapse: collapse` table —
 *  `dt` the expectation's id for it (else its data-dt-node, null when it has none) — and the width of the ONE line the two
 *  show there. `line` null: who shares the edge could not be worked out. `outer`: a part of the edge with no cell across
 *  (an empty slot). Empty list: nobody shares the edge. */
export type SharedEdges = Array<Array<SharedEdge>>;
/** `by`: the rows and row groups (for a row, its own cells) whose design may state this same line, each with the side of it that
 *  lies here; `dt` null = untagged, and it draws the line. `row`: a row or a group draws it (always set on a row's own edges).
 *  `table` on a party: it is the table itself, on its outer edge. */
export interface SharedEdge { dt: string | null; line: number | null; outer?: true; by?: SharedParty[]; row?: true }
export interface SharedParty { dt: string | null; side: number; table?: true }
/** `id` when the source could be identified, else `why` it could not. */
export type MeasuredAsset = { from: "img" | "svg" | "css" | "none"; src?: string; id?: string; why?: string;
  /** a CSS rotation or flip on it or above it: the picture on screen is not the file's as drawn */
  turned?: true;
  /** with `turned`: how far, in degrees — the larger of what its x and its y axis turn by (a flip: 180) */
  turnedBy?: number;
  /** an inline <svg>'s markup, on its way from the page to the probe only (never written to the measured file) */
  markup?: string };
/** `failed`: the page's @font-face for the family did not load; `loading`: it had not yet; `missing`: the page declares none
 *  and the machine that measured has no such font. `fine`, a missing one that is no fault: "signs", the machine has it, and it does not hold these
 *  characters (an arrow, another script), or goes by another name; "system", it is drawn with the system's own cut of it. */
export interface FontDrawn { family: string; why: "failed" | "loading" | "missing"; fine?: "signs" | "system" }
/** Characters of a text that are no letters are drawn with another font (`family`), as its own does not hold them: `signs`, how many on the line that sets its
 *  width; `as`, px: how wide it is with the design's sizes, weights and spacing on this page; `from`, `to`: and at least and at most, with
 *  those signs drawn as another machine can have them (probe-signs.ts) */
export interface OtherFont { family: string; signs: number; as: number; from: number; to: number }
/** What fades a measured layer besides its own element: every see-through element (opacity below 1) around it, nearest first, up
 *  to the nearest measured layer it sits in (`in`, null: none — then up to the top of the page, or of the top layer it is
 *  painted in), and the ones between it and its text's own characters. */
export interface Fades { in: string | null; by: Fader[];
  /** a text written straight into `in`'s element: its own opacity is that layer's */
  shared?: true }
/** `path` names the element; `dt` its data-dt-node (or the page map's id) */
/** `inner`: between a text's element and the one element that holds all its characters (styledParts has it too) */
export interface Fader { path: string; tag: string; opacity: number; dt?: string; inner?: true }
/** measured.wrappers: a layer of expectation.wrappers found on the page by its tag */
export interface MeasuredWrapper { nodeId: string; path: string; tag: string; opacity: number; fades: Fades }
export interface MeasuredStyles {
  fontFamily?: string | null;
  fontSize?: number | null;
  fontWeight?: number | string | null;
  lineHeight?: number | string | null;
  letterSpacing?: number | null;
  /** px; optional: only of a text whose words it moves apart or together (Figma has none) */
  wordSpacing?: number;
  color?: string | null;
  backgroundColor?: string | null;
  fill?: string | null;
  /** what draws an exported asset's node, and the content identity of it when it can be read */
  assetIdentity?: MeasuredAsset | null;
  borderColor?: string | null;
  borderWidth?: number | null;
  /** [top, right, bottom, left]: the four computed border widths, or the sides a ring draws */
  borderWidths?: Array<number | null> | null;
  /** optional: only on a <td>/<th>/<tr> whose design states its sides one by one */
  sharedEdges?: SharedEdges;
  /** only where the design stacks solid fills: does the element draw anything over its own background (a background image, an
   *  inset shadow, generated content, a child laid over it)? */
  layersOver?: boolean;
  /** the see-through elements around it (absent: a hand-written measurement, or an older probe) */
  fades?: Fades;
  borderRadius?: number | number[] | string | null;
  padding?: Array<number | null> | null;
  gap?: number | Array<number | null> | null;
  gapVisual?: number | null;
  width?: number | null;
  height?: number | null;
  x?: number | null;
  y?: number | null;
  opacity?: number | null;
  text?: string | null;
  placeholderText?: string | null;
  placeholderColor?: string | null;
  /** "none": the control never shows a ::placeholder (an <input type="date">), so its placeholderColor is null and unverifiable */
  placeholderSource?: "none";
  /** computed `text-transform` (inherited) of a TEXT item — optional, not a required style key */
  textTransform?: string | null;
  /** when the element's own background is transparent, the ancestor (or same-box child) that paints it */
  paintedBy?: PaintedBy | null;
  tag?: string | null;
  /** `ink`: the same for the glyphs' ink, by the first and last character's side bearings in the font drawn; `unwrapped`: the page
   *  draws each line on one line, with the spaces it starts with (absent: it does not, or that is not known). Neither width has the letter
   *  spacing after the last letter, which a browser adds and Figma does not (a capture check's `w` has it) */
  textBox?: { x?: number | null; w?: number | null; ink?: { x: number; w: number }; unwrapped?: boolean;
    /** the letter spacing after the last letter, which moves a centred or right-aligned text on the page */
    after?: number;
    /** its letters are in several families, or have several letter spacings */
    several?: true;
    /** the browser draws this text's letters whole pixels wide (a machine's font hinting): how wide it is with their own widths */
    exact?: number;
    /** a capture check: px of padding, border and margin its inline elements have, which a text in Figma cannot */
    room?: number;
    /** a capture check: where its first line's box starts, frame-relative */
    y?: number;
    /** a form control's own words (probe-control.ts): how far x and w can be off, and why */
    slack?: { x?: number; w?: number; why: string } } | null;
  /** the text is NOT drawn with the first family of its stack: the family Chromium drew it with, and why (probe-fonts.ts) */
  fontDrawn?: FontDrawn | null;
  /** …and the later parts that the design has in another family (`want`) and the CSS too, which are not drawn with that one. */
  partFonts?: Array<{ want: string; drawn: FontDrawn }>;
  /** some signs in the text are drawn with another font than its letters (probe-fonts.ts) */
  otherFont?: OtherFont | null;
  /** a capture check: the text's characters by the element that styles them (`path`), as the page draws them */
  parts?: Array<TextPart & { path?: string }>;
  /** the element's own style, when none of its text's words are its own (they are all in inline elements): asDrawnText takes it, no report has it */
  ownPart?: TextPart & { path?: string };
  /** how much more than its white space a captured text has between each word and the next, px: letter and word spacing, and the padding,
   *  margin and border the page has there (null: on two lines, or not compared) */
  spaces?: Array<number | null>;
  /** a capture check: the shadows and gradients of the element (a text's own shadows) as the capture would write them; absent
   *  where it writes none for a reason of its own (words with several, a picture of the element) */
  shadows?: CssShadow[];
  gradients?: PlacedGradient[];
  /** …its words have several shadows: none is written */
  shadowsMixed?: true;
  /** px its first line starts in from where its lines do; `oneLine`: it has no other, so where it starts says it */
  indent?: { px: number; oneLine?: true;
    /** later paragraphs': [which, px] */
    more?: Array<[number, number]> };
  /** getComputedStyle(el).display */
  display?: string | null;
  /** a text's words that something else than white space keeps apart, or draws closer (probe-lines.ts) */
  wordGaps?: WordGap[];
  /** the parts of a text, when it has more than one colour, size, weight or opacity, or the design has (probe-lines.ts) */
  styledParts?: StyledPart[];
  /** …and its rows, when the design has several line heights or sizes in it (probe-lines.ts) */
  styledRows?: StyledRow[];
  /** the letters of it that the page draws higher or lower than the line's others (probe-lines.ts) */
  raisedParts?: RaisedPart[];
  /** where a text's lines start, and the white space at its ends (probe-lines.ts) */
  textLines?: TextLines;
  /** the parts of a text that something inside its element hides or fades (probe-lines.ts); null: in this state none is */
  unseen?: UnseenText | null;
  /** where borderWidth/borderColor were read when the element draws no real border (a ring) */
  strokeFrom?: "border" | "box-shadow" | "outline";
  /** the ring's side of the box (centre: an outline at offset −width/2, straddling the edge) — only when strokeFrom is not "border" */
  strokeAlign?: "inside" | "outside" | "center";
  transform?: string | null;
  rotate?: string | null;
  visible?: boolean | null;
  [key: string]: unknown;
}
export type TextAlign = "left" | "center" | "right";
/** two neighbouring words of a text, and how much further apart they are than the design's spaces between them, px */
export interface WordGap { words: string; off: number }
/** a part of a text in one style, without its white space; `color` null: no one colour; `opacity`: of all between its element and the
 *  text's, which is not in the colour (absent: 1). Of a text the design has in several styles also `family` (the CSS stack), `letterSpacing` and
 *  `lineHeight`: how high the line is at least that it makes, with its block's (null: the font says), and `lineOwn`, its own when that is less */
export interface StyledPart { text: string; color: string | null; size: number; weight: number; opacity?: number; family?: string; letterSpacing?: number; lineHeight?: number | null; lineOwn?: number }
/** A row of a text as the page draws it, px down from the middle of its first letters: `at`, how many letters (without white space) in a row have
 *  their middle where, and `high`, where its line starts and ends (null: not known) */
export interface StyledRow { at: Array<[number, number]>; high: [number, number] | null }
/** Letters that the page raises (`up`, px; lowers: less than 0) from the baseline of the text: the first is letter `from` of it, without white space.
 *  `line`: by a vertical-align, which its line can be higher for; else only where they are drawn (`position: relative`, a translate) */
export interface RaisedPart { text: string; from: number; up: number; line?: true }
/** A part of a design's text: its words, and what the export states of it (`color` null: no one colour). `family`, `lineHeight` and `letterSpacing`
 *  only where its parts differ in it: else the text's own is each part's. */
export interface TextLook { text: string; size?: number; weight?: number; color?: string | null; family?: string; lineHeight?: number; letterSpacing?: number }
/** What of a text cannot be seen although its element can: `shows`, the words that can; `parts`, the others, in order. "cut": its box, a clip path or
 *  the like leaves less than about half of them; "hidden": not drawn; "faded": `opacity`, that of all between them and the text's element */
export interface UnseenText { shows: string; parts: Array<{ text: string; why: "cut" | "hidden" | "faded"; opacity?: number }> }
/** A text's lines on the page (probe-lines.ts). px; one entry a line (between line breaks), empty ones too. */
export interface TextLines {
  /** the text as the page shows it, with the spaces and empty lines at its ends, a tab as a tab */
  shown: string;
  /** where each line's letters start (in a right-aligned design: end, a centred one: have their middle), from the least of all
   *  rows; null, a line without letters. Absent: the text is one row */
  at?: Array<number | null>;
  /** how wide the white space is that each line starts and ends with, as drawn */
  lead?: number[]; tail?: number[];
  /** a line wraps: the furthest place of a row that goes on (with `last`: of one between a line's first and last) */
  wraps?: number;
  /** a line wraps: where the last row of each is, which holds the white space the line ends with; null, a line of one row */
  last?: Array<number | null>;
  /** …how wide the block is that it wraps in */
  wrapIn?: number;
  /** …and how wide its letters are */
  lastWidth?: Array<number | null>;
  /** The design has other white space than plain and no-break spaces at the end of a line: how wide the page's font draws what each line with
   *  letters starts and ends with in the design (a tab as a space; without the plain spaces its last line ends with, which move nothing) */
  design?: Array<[number, number]>;
  /** …and how much further out than the letters, left and right, the design's ink is, which holds the wide spaces among them, where its rows wrap and in its lines without letters */
  wide?: [number, number];
  /** …not told: where the design draws them is not known */
  wideUnread?: true;
  /** in the design a line has no room for the no-break or wide spaces it ends with */
  full?: true;
  /** how wide each line's first row is, and would be with the next row's first word too (null: there is none), and how many words it has; `after`: how wide the no-break and wide
   *  spaces are that the design has after that next word */
  reach?: Array<[first: number, more: number | null, words: number, after?: number] | null>;
  /** the lines whose leading white space is on a row of its own, above their first letter: there was no room beside it */
  leadAbove?: number[];
  /** …and those whose last white space is on one below their last letter */
  tailBelow?: number[];
  /** The rows of a line that wraps which, in the design, end or start with white space that takes room there (no-break and wide spaces), and how wide it is
   *  at each side: a line's first row, its last one (`last`), or, with `at` (its place), one between them, which is then not in `wraps`. `or`: the same
   *  when Figma does the other of two things that were not told apart; `carried`: the row before has no room for the spaces this one starts
   *  with; `elsewhere`: the design does not wrap before this row, but at another word */
  soft?: Array<{ line: number; at?: number; last?: true; lead: number; tail: number; or?: [lead: number, tail: number]; carried?: true; elsewhere?: true }>;
  /** the text's own text-indent, px */
  indent?: number;
  /** a text with white space at the ends of its lines: the box of all it holds, with that and the padding of its words (x, width) */
  held?: [number, number];
  /** how wide one space is, in the text's own font */
  space?: number;
  /** …in the font of each line's first letter, and of its last, when one of them is another */
  spaces?: number[]; tailSpaces?: number[];
  /** its characters have more than one size */
  mixed?: true;
  /** an icon, a picture or another element is inside the text */
  inline?: true;
  /** not read, `shown` is empty: it is longer than the probe reads, or (one in blocks) turned or written vertically */
  unread?: "long" | "turned";
  /** its words are in blocks of their own (<p>, <div>, list items): which of the lines with letters (0, the first) start below another
   *  block's. The empty lines between blocks are in the room between them (`steps`), not in `shown` */
  blocks?: number[];
  /** How far the middle of the row that line `line` (of those with letters) starts with is below that of the last row of the line before it;
   *  `within`, of two rows of that line, where it wraps: the least and the most. `mixed`, their letters have several sizes; `sizes`, the
   *  largest of each, when not all rows have the same, and `strut`, the size of the block's font where that is larger than all letters
   *  of a row, which makes it higher. For a design that
   *  leaves the height to the font: `natural`, how far a browser puts these rows apart by itself, `high`, one row, `set`, the page
   *  has a line-height, `grown`, letters from another font make a row higher */
  steps?: Array<{ line: number; step: number; within?: true; mixed?: true; sizes?: [number, number]; strut?: number; natural?: number; high?: number; set?: true; grown?: true }>;
  /** a text with empty lines at its ends: from its element's top to its first line, the element's top margin, and the room to the
   *  element before it; below it, its bottom margin and the room to the one after it. null: none is there */
  above?: { inner: number; margin: number; gap: number | null }; below?: { margin: number; gap: number | null };
  /** it is read right to left */
  rtl?: true;
  /** where the first line with letters starts, and the leftmost letter of all, frame-relative */
  top?: number; x?: number;
}
/** Some of a text's characters and the style they are drawn in: the design's (verify-expect.ts, only what the export states)
 *  or the page's (probe-page.ts). `color` null: no one colour (a gradient, a picture). */
export interface TextPart { text: string; color?: string | null; family?: string; size?: number; weight?: number; italic?: boolean; decoration?: string;
  /** px; and how its letters are cased when drawn ("upper", "lower", "title", "" as written) */
  letterSpacing?: number; lineHeight?: number; case?: string;
  /** drawn by a ::first-letter or ::first-line rule, or beside such letters: its weight and slant are its style's, not a face's */
  ruled?: true }
/** nodes[] of measured.json: `{nodeId, styles}` (canonical) or the styles flat on the row (older probes). */
export interface MeasuredNode extends MeasuredStyles {
  nodeId: string;
  styles?: MeasuredStyles;
  states?: Record<string, MeasuredStyles | { styles: MeasuredStyles; unmeasured?: Record<string, string> }>;
  /** how the probe found the element: "tag" | "tag-shared-path" | "text" | "text-ordinal" | "position" | "frame"
   *  from the shipped probe; free text from a hand-written one */
  matchedBy?: string;
  note?: string;
  notes?: string;
  selector?: string;
  /** how many elements `selector` matched */
  selectorCount?: number;
  /** why a styles key is null: `{<key>: "<why>"}` */
  unmeasured?: Record<string, string>;
  /** a TEXT spec's typography was read from this descendant of the matched element (e.g. "span") */
  textFrom?: string;
  /** the text is split over several runs; the first run's owner was read */
  textFromMixed?: boolean;
  /** a capture check: the text is a part of what its element says, whose box and paint are another layer's */
  partOf?: true;
  /** where `fill` was read from */
  fillSource?: "svg" | "background" | "img" | "css";
}
export interface MeasuredComponent { setName?: string; name?: string; nodeId?: string; present?: boolean; detail?: string; note?: string }
/** What an interaction visibly did — recorded by whoever drove it, never inferred from `detail`. */
export type InteractionOutcome = "url-changed" | "dialog-opened" | "selector-appeared" | "state-changed" | "none";
export interface InteractionEvidence { nodeId: string; trigger?: string; ok?: boolean | null; result?: "not-probed"; selector?: string; selectorCount?: number; detail?: string;
  /** what the interaction did — a free-text value is read as "no outcome recorded" */
  outcome?: InteractionOutcome | (string & {});
  /** documents LOADED in the main frame during the interaction — a reload or a cross-document navigation
   *  (page 'load' events, or a window marker set before and gone after). An in-page URL change (pushState, a hash)
   *  loads none: it is 0. A reload is not an outcome. */
  navEvents?: number;
  /** how the shipped probe activated the control — "synthetic" (el.click()) is never a user activation (ok:null) */
  activation?: ProbeActivation;
  /** the first dialog-contract selector the opened element matched (":modal", "dialog[open]", …), or "destination-tag" */
  detectedBy?: string;
  /** the hover target that revealed a hover-hidden opener */
  revealedBy?: string;
  /** the destination frame's tag — inside = within (or equal to, or an ancestor of) the opened element */
  destination?: { nodeId: string; inside: boolean; count: number };
  /** what opened, recorded raw — never graded */
  opened?: { selector: string; modal: boolean; position: string; rect: { x: number; y: number; w: number; h: number }; scrollY: number };
  /** the probe's driving budget ran out before this row: no evidence (never overrides anything) */
  cut?: "budget";
  /** replaying the steps failed in the driving page (the row is not-run) */
  stepsFailed?: string }
/** how the probe clicked an opener ("tap": a finger, on a page measured as a touch device). */
export type ProbeActivation = "mouse" | "tap" | "synthetic";
/** measured.reach: the steps the probe replayed to reach the screen. */
export interface ProbeReach { steps: ProbeStep[]; sha256: string; source: string; url: string }
/** measured.page: the document's horizontal overflow at the measured viewport, read in the measurement pass. */
export interface PageOverflow {
  viewport: { w: number; h: number };
  /** documentElement.scrollWidth / clientWidth */
  scrollWidth: number; clientWidth: number;
  /** the viewport's propagated overflow-x (html's, else body's) */
  overflowX: string;
  /** scrollWidth > clientWidth + 1 and overflowX is not hidden/clip — the user can scroll sideways */
  scrollable: boolean;
  /** ≤5 elements with the widest right edges past clientWidth */
  offenders: Array<{ path: string; dt: string | null; right: number }>;
  /** document.compatMode when not "CSS1Compat" (quirks mode measures the viewport off body) — informational */
  compatMode?: string;
}
// ---------------------------------------------------------------- behaviour / a11y
// Never part of the fidelity verdict: compare copies and counts these, nothing else reads them.
export type BehaviourStatus = "pass" | "fail" | "warn" | "not-run" | "unsupported";
export type BehaviourCheckId =
  | "dialog.focus-on-open" | "dialog.focus-trap" | "dialog.escape-closes" | "dialog.focus-return" | "dialog.nested-escape"
  | "dialog.scroll-open" | "dialog.scrim" | "dialog.click-outside"
  | "keyboard.reachable" | "keyboard.activation" | "keyboard.focus-visible"
  | "a11y.name" | "a11y.landmarks" | "a11y.axe"
  | "forced-colors.visible" | "layout.subpixel" | "overflow.mid" | "overflow.narrow";
/** One behaviour/a11y result. Per-element checks: one row per non-pass element (≤20, then a "+N more" row of the same
 *  status with evidence.count) plus one aggregate pass row ("k of n"). */
export interface BehaviourCheck {
  /** a BehaviourCheckId from this probe; a reader keeps unknown ids (older/newer probes interoperate) */
  id: BehaviourCheckId | (string & {});
  status: BehaviourStatus;
  /** the interaction row (dialog.*, keyboard.activation) or the tagged element */
  nodeId?: string; trigger?: string;
  /** "escape" | "close" (focus-return), "y=0" | "y=150" | "y=max" (scroll-open), "design" | "1024x900" | "320x900" (widths) */
  variant?: string;
  /** element path when untagged */
  target?: string;
  detail: string;
  /** a synthetic (headless) observation, not a real-browser one */
  synthetic?: true;
  evidence?: JsonObject;
}
export interface BehaviourLandmark { role: string; name: string | null; depth: number }
export type BehaviourAxe =
  | { ran: true; package: "axe-core"; version: string; violations: Array<{ id: string; impact: string | null; nodes: number; help: string; targets: string[] }> }
  | { ran: false; why: string };
export interface BehaviourWidth {
  role: "design" | "mid" | "narrow";
  overflow: PageOverflow;
  subpixel: Array<{ path: string; dt: string | null; tag: string; width: number; text: string }>;
}
/** measured.behaviour — written by the shipped probe after measuring and driving (never exit 4, never blocks the file). */
export type MeasuredBehaviour =
  | { version: 1; ran: true; browser: { name: string; version: string }; namesComputedBy: string; budgetMs: number; elapsedMs: number;
      cut: boolean; checks: BehaviourCheck[]; landmarks: BehaviourLandmark[] | null; axe: BehaviourAxe; widths: BehaviourWidth[]; artifacts: string[];
      /** the write block's scope, one line — what the battery's pages cannot send and what it does not see */
      writeBlock?: string }
  | { version: 1; ran: false; why: string };
export interface BehaviourSummary { pass: number; fail: number; warn: number; notRun: number; unsupported: number }
/** report.behaviour — always written by --compare (ran:false + why when the measured file has no behaviour block). */
export interface ReportBehaviour {
  ran: boolean; why?: string;
  summary: BehaviourSummary;
  /** the second headline: "BEHAVIOUR/A11Y (not the fidelity verdict) — …" */
  headline: string;
  namesComputedBy?: string;
  axe?: { version: string } | { notRun: string };
  /** sorted fail > warn > not-run > unsupported > pass */
  checks: BehaviourCheck[];
  artifacts?: string[];
  /** measured.behaviour.writeBlock, copied (the write block's scope in one line) */
  writeBlock?: string;
}
// ---------------------------------------------------------------- visual diff
// Never read for the verdict: compare copies it into report.visual, nothing else reads it.
export interface Rect4 { x: number; y: number; w: number; h: number }
/** expectation.referenceImage — the export reference PNG and how it sits over the first frame (--expect). */
export interface VerifyReferenceImage {
  usable: true;
  /** project-relative posix path: "design/export/" + expectation.reference */
  path: string; sha256: string;
  png: { w: number; h: number };
  /** PNG px per design px (4 decimals, as the index) */
  scale: number;
  /** design px: the PNG's top-left relative to the frame box's top-left (renderBox − box; ≤ 0 usually) */
  offset: { x: number; y: number };
  from: "index" | "export";
  /** the frame box inside the PNG, device px, clamped */
  crop: Rect4;
  /** "display_p3" (design-system stamp) and/or "iCCP:<name>" — colours not colour-managed */
  colorProfile?: string;
}
/** expectation.referenceImage when the reference cannot be diffed (missing, not a PNG, a discovery thumbnail) */
export interface VerifyReferenceUnusable { usable: false; path: string | null; why: string }
export interface VisualRegion {
  /** frame-relative CSS px */
  rect: Rect4;
  /** shift-tolerant differing px on the compared grid */
  pixels: number;
  /** pixels / region area · 100 (1 decimal) */
  pct: number;
  /** measured nodeIds overlapping, smallest first, ≤5 */
  built: string[];
  /** expectation nodeIds overlapping by design geometry, smallest first, ≤5 */
  designed: string[];
}
/** measured.visual — written by the shipped probe after measuring and driving (never exit 4, never blocks the file). */
export type MeasuredVisual =
  | { version: 1; ran: true;
      reference: { path: string; sha256: string; scale: number; offset: { x: number; y: number }; from: "index" | "export"; crop: Rect4; colorProfile?: string };
      capture: { dsf: number; clip: Rect4; frame: { nodeId: string; via: string; selector: string | null }; size: { w: number; h: number } };
      grid: "reference" | "1x"; resampled: "none" | "build" | "both";
      /** device px; k = device px per CSS px */
      compared: { w: number; h: number; k: number };
      notCompared?: { pct: number; why: string };
      /** a cell (cellPx², device px) is hot at ≥ max(hotMinPx, hotFraction · cellPx²) shift-tolerant differing px (0.08
       *  and 4; hotMinPx absent = a file written before that rule, where a cell was hot above 0.25 of it) */
      threshold: number; shiftPx: number; cellPx: number; hotFraction: number; hotMinPx?: number;
      /** YIQ + AA excluded (pixelmatch ≤7.2 count) */
      differingPct: number;
      shiftTolerantPct: number; aaPct: number;
      regions: VisualRegion[]; regionsTotal: number;
      diff: string | null; elapsedMs: number; notes: string[] }
  | { version: 1; ran: false; why: string };
/** report.visual — always written by --compare (ran:false + why when the measured file has no visual block). */
export interface ReportVisual {
  ran: boolean; why?: string; headline: string;
  /** plan deviations with field "reference" — the PNG is illustrative there; never waives a delta */
  illustrative?: Array<{ nodeId: string; reason: string }>;
  differingPct?: number; shiftTolerantPct?: number; grid?: "reference" | "1x"; scale?: number;
  /** sha256: the reference PNG's (measured.visual.reference.sha256) — the next round's `against` needs the same one */
  reference?: { path: string; from: "index" | "export"; colorProfile?: string; sha256?: string };
  regions: VisualRegion[]; regionsTotal?: number;
  diff?: { path: string; exists: boolean };
  notes: string[];
  /** the previous round's shiftTolerantPct beside this one's — only when both rounds diffed the same reference (sha256)
   *  on the same grid; never verdict-changing */
  against?: { report: string; before: number; after: number };
}
/** measured.build: what the probe was served — so a stale preview/dist is visible. */
export interface BuildIdentity {
  url: string;
  /** vite-dev when /@vite/client was served; static when same-origin assets were and it was not */
  mode: "vite-dev" | "static" | "unknown";
  /** same-origin document/script/stylesheet responses hashed */
  assets: number;
  /** sha256 over the sorted "<path> <sha256 of body>" lines */
  assetsSha256: string;
  /** same-origin bodies the probe could not hash (unread, failed) — present when > 0: assetsSha256 is partial, never
   *  "the same build" as another (verify-screen's sameBuild is null then) */
  unhashed?: number;
  gitHead: string | null;
  gitDirty: boolean | null;
}
/** The shipped probe's identity (measured.probe; copied to report.inputs.probe). */
export interface ProbeIdentity { name: string; version: string | null; sha256: string; playwright: { package: string; version: string };
  /** executable "custom" when --browser-path named it (the path itself is never written) */
  browser: { name: string; version: string; executable?: "custom" } }
/** The element the probe took as a frame root, and how it found it. */
export interface ProbeFrame { nodeId: string; selector: string; via: "tag" | "size-and-fill" | "viewport"; rect: { x: number; y: number; w: number; h: number } }
/** Main-frame navigations the probe saw, and how many full re-runs they cost. */
export interface ProbeNavigation { events: Array<{ type: string; url: string; at: number }>; afterInitialLoad: number; reruns: number }
/** measured.notMeasured[] from the shipped probe: a spec it could not match, and why. */
export interface ProbeNotMeasured { nodeId: string; why: string }
/** The code a measurement read, by content (measured-code.ts): each file's hash once the page was measured, and the files
 *  that changed meanwhile (the page may show either version). It is one project folder's: the same path in another is
 *  another file. */
export interface MeasuredCode {
  /** the project folder the paths are of, relative to the expectation's (usually `../..`) */
  root: string;
  /** which of the files each plan that could be compared lists or maps, by plan file (relative to the project) */
  plans: Record<string, string[]>;
  /** the ones the plans of each frame of a flow do, by node id ({} for one screen) */
  frames: Record<string, string[]>;
  files: Record<string, string | null>;
  changed?: string[];
}
/** Hashes by project-relative path (null: not on disk). */
export const isCodeHashes = (x: unknown): x is MeasuredCode["files"] => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
const isNames = (x: unknown): x is string[] => Array.isArray(x) && x.every((f) => typeof f === "string");
/** A recorded code state (measured.code, a run status's code). */
export const isMeasuredCode = (x: unknown): x is MeasuredCode => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files)
  && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === undefined || isNames(x.changed));
/** <Screen>.measured.json — the probe's output, read as-is. */
/** A form control a layer of a captured screen was made from (verify-probe --tags; probe-control.ts), as the page shows it. */
export interface MeasuredControl {
  nodeId: string;
  tag: string;
  /** the string it shows, "" for none; null: none that can be read (`why`), or it is a `picture` */
  shows: string | null;
  why?: string;
  picture?: true;
  /** a <select> the browser draws an arrow on */
  arrow?: true;
  /** the expectation's TEXT layers inside its layer */
  texts: string[];
}
/** What the capture's walk counts on a page, before anything is written: its elements, and by kind what it draws that a spec
 *  cannot say. A page that has more of either than at the capture draws what the screen lacks. */
export interface WalkCount { elements: number; texts?: number; draws: Record<string, number> }
export interface VerifyMeasured {
  /** a capture check: counted on the page as it is now */
  walk?: WalkCount;
  measuredAt?: string;
  renderer?: string;
  viewport?: string | JsonObject;
  /** how the page was measured; absent: light, with a mouse */
  emulate?: Emulation;
  theme?: string;
  artifacts?: Array<string | { path?: string }>;
  expectationSha256?: string;
  mode?: "static-only" | (string & {});
  reason?: string;
  nodes?: MeasuredNode[];
  components?: MeasuredComponent[];
  /** the layers of expectation.wrappers found by their tag: how see-through each is */
  wrappers?: MeasuredWrapper[];
  /** a capture check only: the form controls its layers were made from */
  controls?: MeasuredControl[];
  interactions?: InteractionEvidence[];
  consoleErrors?: JsonValue[];
  /** `{nodeId, why}` from the shipped probe; hand-written probes wrote bare ids or `{nodeId, reason}` */
  notMeasured?: Array<ProbeNotMeasured | JsonValue>;
  componentsMissing?: JsonValue[];
  probe?: ProbeIdentity;
  frame?: ProbeFrame;
  frames?: ProbeFrame[];
  navigation?: ProbeNavigation;
  /** the probe's own count per matchedBy value (compare recomputes its census from nodes[]) */
  matchedByCensus?: Record<string, number>;
  /** the shipped probe's run notes (settling, frame fallbacks, state measurement) — informational */
  notes?: string[];
  /** the verify run (status v2) this measurement belongs to */
  runId?: string;
  /** the build the probe was served */
  build?: BuildIdentity;
  /** the code of the screen's plan while it was measured (absent: no plan described the frame, or an older probe) */
  code?: MeasuredCode;
  /** data-dt-node values on visible elements that are no expected/hidden/instance/frame id ({id, elements}: first 50, sorted) */
  tagsNotInExpectation?: { count: number; ids: Array<{ id: string; elements: number }> };
  /** the steps replayed before measuring */
  reach?: ProbeReach;
  /** page overflow at the measured viewport */
  page?: PageOverflow;
  /** behaviour/a11y checks (never read for the verdict) */
  behaviour?: MeasuredBehaviour;
  /** the visual diff against the reference PNG (never read for the verdict) */
  visual?: MeasuredVisual;
}
export type DeltaSeverity = "high" | "medium" | "low";
export interface VerifyDelta {
  severity: DeltaSeverity;
  nodeId: string;
  name?: string;
  path?: string;
  field: string;
  expected: JsonValue;
  actual: JsonValue;
  delta?: number | null;
  unit?: string;
  token?: string;
  measuredIn?: string;
  matchedBy?: string;
  note?: string;
  /** a cause the comparator can name — "nominal-overflow": the design's own content overflows its fixed, unclipped box, so the
   *  design shows the content size (spec.nominalOverflow). Never changes the severity or the verdict */
  cause?: "nominal-overflow";
  /** a plan waiver matched this delta — it stays listed, but leaves the counts and the verdict */
  accepted?: { reason: string; decidedBy: string; decidedAt: string; cause?: string };
  /** presentational group id (one cause) — counts and verdict stay per delta */
  group?: string;
  /** the severity before a match-confidence cap lowered it */
  cappedFrom?: DeltaSeverity;
  /** which caps bound it — "size" (lifted by a waiver on match (size)) and/or "match" (stays) */
  cappedBy?: Array<"size" | "match">;
}
/** coverage.pageOverflow. */
export type PageOverflowCoverage = "ok" | "overflows" | "clipped" | "not measured" | "not at design width" | "designed to scroll";
/** "undesigned": the destination was never exported; "descoped": the owner removed it from the graded set. */
export type InteractionResult = "pass" | "fail" | "not-probed" | "undesigned" | "descoped";
export interface VerifyInteractionResult extends VerifyInteraction { result: InteractionResult; detail?: string; selector?: string; selectorCount?: number; note?: string; outcome?: string; navEvents?: number;
  /** whose row was graded — the run-bound shipped probe's, or the agent's (--interactions / a measured row that is not run-bound) */
  evidenceFrom?: "probe" | "agent";
  activation?: string; detectedBy?: string; revealedBy?: string;
  /** the other side's disagreeing claim that this result overrides */
  overridden?: string }
/** One of measured.artifacts as --compare found it on disk. `listedAs`: the path the measured file lists, when the row reads
 *  the file under its set's new name instead (renamed by verify-screen --migrate after the run). */
export interface ArtifactCheck { path?: string; exists: boolean; image: boolean; sha256?: string; listedAs?: string }
/** One screen export of an expectation built from several (a flow): its first root's node id, its file (project-relative)
 *  and its content hash. */
export interface ExportInput { nodeId?: string; file: string; contentSha256: string }
/** report.inputs.code: which code was measured, by content. `root`: the project folder --compare ran in, relative to the
 *  report's; `frames`: every frame of a flow, the plan's own too: the plans of them all bind the report. */
export interface CodeInputs { plan?: string; root?: string; frames?: string[]; files: Record<string, string | null>; gitHead?: string | null }
export type VerifyVerdict = "pass" | "pass-with-deviations" | "fail" | "incomplete";
/** The verdicts a screen passes with. `pass-with-deviations`: nothing open, ≥1 accepted delta or descoped interaction. */
export const PASSING_VERDICTS = ["pass", "pass-with-deviations"] as const satisfies readonly VerifyVerdict[];
export type PassingVerdict = (typeof PASSING_VERDICTS)[number];
export function isPassingVerdict(v: unknown): v is PassingVerdict {
  return typeof v === "string" && (PASSING_VERDICTS as readonly string[]).includes(v);
}
/** report.waivers: how the plan's waivers fared against this round's deltas. */
export interface VerifyWaiverResult {
  /** waivers that matched a delta (the delta carries `accepted`) */
  applied: number;
  /** waivers (and descopes) that matched a node + field but no longer hold, and why */
  reopened: Array<{ nodeId: string; field: string; why: string }>;
  /** waivers (and descopes) that match nothing this round (fixed? drop them) */
  unused: Array<{ nodeId: string; field: string; why?: string }>;
}
/** <Screen>.report.json (verify-compare.ts compare(), schema @2). An @1 report carries only screen/exportedAt/
 *  measuredAt/renderer/viewport/artifacts/verdict/why/coverage/summary/deltas/missingComponents/interactions/notMeasured. */
export interface VerifyReport {
  schema?: "designtwin/verify-report@2" | "designtwin/verify-report@1" | (string & {});
  screen?: string;
  exportedAt?: string;
  measuredAt?: string;
  renderer?: string;
  viewport?: string | JsonObject;
  artifacts?: Array<string | ArtifactCheck>;
  inputs?: { expectationSchema?: string; expectationSha256?: string; measuredSha256?: string; measuredAgainst?: string; exportContentSha256?: string; exports?: ExportInput[]; code?: CodeInputs;
    /** the shipped probe's identity, or "unknown" for a hand-written measured.json */
    probe?: ProbeIdentity | "unknown";
    /** the plan whose waivers/descopes were applied, and waiversHash() of them (verify-build: stale when it differs) */
    waivers?: { plan: string; sha256: string };
    /** the build the probe was served (measured.build), or "unknown" */
    build?: BuildIdentity | "unknown";
    /** the verify run the measured file belongs to */
    runId?: string;
    /** how the page was measured (measured.emulate); absent: light, with a mouse */
    emulate?: Emulation;
    /** the steps the probe replayed (measured.reach); matchesPlan = their sha equals the plan's navigate (null: no plan navigate) */
    reach?: { sha256: string; steps: number; source: string; matchesPlan: boolean | null } };
  verdict?: VerifyVerdict | (string & {});
  headline?: string;
  /** the behaviour/a11y section — a second headline, never the verdict */
  behaviour?: ReportBehaviour;
  /** the visual diff — a third headline, informational, never the verdict */
  visual?: ReportVisual;
  /** "Inferred, not designed" — never the verdict */
  inferred?: InferredRow[];
  why?: string[];
  /** the why[] entries that say the run itself is unverified — what --accept refuses on ([] for a clean run).
   *  --accept refuses a report without it: re-run --compare, which always writes it. */
  integrity?: string[];
  coverage?: {
    nodesExpected: number; nodesMeasured: number; nodesNotMeasured?: number; nodesMatchedByComponentPath?: number; fieldsChecked: number;
    fieldsNotMeasured?: number; fieldsNeverMeasured?: Array<{ field: string; expectedOn: number; measuredOn: number; probeSent?: string[] }>;
    valuesNotComparable?: number; valuesUnverifiable?: number; assetIdentity?: { verified: number; wrong: number; unverified: number }; hiddenLayersSkipped?: { layers: number; nodes: number; specsSkipped: number; instancesSkipped: number; interactionsSkipped: number };
    instanceSets?: number; instanceSetsWithEvidence?: number; instanceSetsViaSharedPath?: number; componentsBuilt?: number;
    interactionsExpected?: number; interactionsPassed?: number; interactionsFailed?: number; interactionsNotProbed?: number;
    interactionsUndesigned?: number; interactionsDescoped?: number; deltasAccepted?: number; nodesFolded?: number;
    /** measured specs per matching rule (tag, tagSharedPath, text, textOrdinal, position, frame, sharedComponentPath, other, unstated) */
    matchedBy?: Record<string, number>;
    /** informational: outermost instances that are a shared shell, and their specs expected/measured */
    sharedShell?: { instances: Array<{ nodeId: string; name: string; setName?: string; expected: number; measured: number }>; expected: number; measured: number };
    /** interaction results graded on the run-bound shipped probe's rows */
    interactionsByProbe?: number;
    /** the page's horizontal overflow at the design width */
    pageOverflow?: PageOverflowCoverage;
  };
  /** high/medium/low count OPEN deltas only; `accepted` = deltas a plan waiver matched */
  summary?: { high: number; medium: number; low: number; componentsAbsent?: number; interactionsFailed?: number; interactionsNotProbed?: number; missingComponents?: number;
    accepted?: number; descoped?: number; undesigned?: number;
    /** rows of report.inferred — never the verdict */
    inferred?: number;
    /** distinct causes among the open high deltas (a group counts once) */
    highCauses?: number;
    /** open deltas whose severity a match cap lowered (cappedFrom) — any blocks a plain pass */
    lowConfidence?: number };
  waivers?: VerifyWaiverResult;
  /** specs a plan anchor folded into a measured ancestor — out of the denominator */
  folded?: Array<{ nodeId: string; name?: string; into: string; why: string }>;
  deltas?: VerifyDelta[];
  componentsAbsent?: Array<{ setName: string; nodeIds: string[]; detail?: string }>;
  untaggedInstanceSets?: Array<{ setName: string; setKey?: string; nodeIds: string[]; instances: number }>;
  /** untagged instance sets that live inside a shared shell — not this screen's work */
  untaggedInstanceSetsInShell?: Array<{ setName: string; setKey?: string; nodeIds: string[]; instances: number }>;
  /** @1 only */
  missingComponents?: Array<{ setName: string; setKey?: string; nodeIds: string[]; instances: number }>;
  interactions?: VerifyInteractionResult[];
  notMeasured?: Array<{ nodeId: string; name?: string; path?: string; why: string }>;
  fieldsNotMeasured?: Array<{ nodeId: string; name?: string; field: string; why: string }>;
  unverifiable?: Array<{ nodeId: string; name?: string; field: string; expected: JsonValue; why: string }>;
  notComparable?: NotComparable[];
  probe?: { unknownKeys: Array<{ key: string; count: number; canonical?: string }>;
    /** top-level keys of the measured file verify-screen does not read (e.g. `notFound`, `extra`) — listed, never used */
    unknownTopLevelKeys?: Array<{ key: string; canonical?: string }>; duplicateNodeIds: number; interactionEvidenceOnHiddenLayers: number; interactionEvidenceNotInExpectation: number; measuredIdsOnHiddenLayers: number;
    /** measured node ids that match no spec, instance or hidden layer of the expectation (and no shared path) */
    measuredIdsNotInExpectation?: number; measuredIdsNotInExpectationSample?: string[];
    /** malformed optional extras of the measured file that were ignored (a hand-written `probe`, a non-list notMeasured) */
    inputNotes?: string[];
    /** interaction results whose nodeId + trigger match no designed interaction, with a hint when one is near */
    unmatchedInteractionEvidence?: Array<{ nodeId: string; trigger: string; hint?: string }>;
    /** measured tags/ids not in the expectation, classified — prefixDrift: the `;` suffix equals an expected id's;
     *  alias: some spec's alias; unknown: neither */
    foreignTags?: { total: number; prefixDrift: number; alias: number; unknown: number; sample: string[] } };
  /** coverage against the previous report (the one this run overwrote, or --against) */
  against?: VerifyAgainst;
  limits?: string[];
  /** read by verify-build.ts locateReports (a report written under a nickname) */
  nodeId?: string;
}
/** report.against: the previous round's coverage beside this one's. Never changes the verdict. */
export interface VerifyAgainst {
  report: string;
  nodesMeasured: { before: number | null; after: number };
  nodesExpected: { before: number | null; after: number };
  /** true/false when both rounds name a probe sha (or only one does); null when neither does */
  probeChanged: boolean | null;
  /** null when either report lacks inputs.expectationSha256 */
  expectationChanged: boolean | null;
  /** the previous round's deltas (nodeId + field) against this round's; lostCoverage = a previous delta whose
   *  node is not measured now, or whose measured node lacks the value (key absent or null) — neither fixed nor still
   *  open. nowUnverifiable = a previous delta whose value WAS measured but the compare now declines it (an
   *  impossible value, an <img> fill, a method gap) — not lost coverage; reclassified = every difference when the
   *  measured file is the SAME as last round's (inputs.measuredSha256): the compare (or the expectation) changed, not
   *  the build, so nothing is fixed, new or lost. */
  deltas?: { fixed: number; new: number; unchanged: number; lostCoverage: Array<{ nodeId: string; field: string; was: JsonValue; why: string }>;
    nowUnverifiable?: Array<{ nodeId: string; field: string; was: JsonValue; why: string }>;
    sameMeasured?: boolean;
    reclassified?: Array<{ nodeId: string; field: string; change: "gone" | "new"; was: JsonValue }> };
  /** both rounds served the same build (assetsSha256); null when either round records none */
  sameBuild?: boolean | null;
}
type VerifyCoverage = NonNullable<VerifyReport["coverage"]>;
/** report.coverage as compare() writes it (schema @2): every counter present. */
export interface VerifyCoverageV2 extends VerifyCoverage {
  nodesNotMeasured: number; nodesMatchedByComponentPath: number; fieldsNotMeasured: number;
  fieldsNeverMeasured: NonNullable<VerifyCoverage["fieldsNeverMeasured"]>; valuesNotComparable: number; valuesUnverifiable: number;
  instanceSets: number; instanceSetsWithEvidence: number; instanceSetsViaSharedPath: number;
  interactionsExpected: number; interactionsPassed: number; interactionsFailed: number; interactionsNotProbed: number;
  interactionsUndesigned: number; interactionsDescoped: number; deltasAccepted: number; nodesFolded: number;
  matchedBy: Record<string, number>;
}
/**
 * What verify-compare.ts compare() returns (schema @2): every @2 field present. `artifacts` is the CLI's
 * on-disk check when it ran, else the probe's own list passed through as-is (the one field wider than VerifyReport's).
 */
export interface VerifyReportV2 extends Omit<VerifyReport, "artifacts"> {
  artifacts: Array<string | ArtifactCheck | { path?: string }>;
  /** the measured file was static-only (nothing rendered) — absent for a rendered one; `reason` is its why */
  mode?: "static-only";
  reason?: string;
  verdict: VerifyVerdict;
  headline: string;
  /** always written (ran:false + why when the measured file has none) — never the verdict */
  behaviour: ReportBehaviour;
  /** always written (ran:false + why when the measured file has none) — never the verdict */
  visual: ReportVisual;
  why: string[];
  integrity: string[];
  coverage: VerifyCoverageV2;
  summary: NonNullable<VerifyReport["summary"]>;
  deltas: VerifyDelta[];
  componentsAbsent: NonNullable<VerifyReport["componentsAbsent"]>;
  untaggedInstanceSets: NonNullable<VerifyReport["untaggedInstanceSets"]>;
  interactions: VerifyInteractionResult[];
  notMeasured: NonNullable<VerifyReport["notMeasured"]>;
  fieldsNotMeasured: NonNullable<VerifyReport["fieldsNotMeasured"]>;
  unverifiable: NonNullable<VerifyReport["unverifiable"]>;
  notComparable: NotComparable[];
  waivers: VerifyWaiverResult;
  folded: NonNullable<VerifyReport["folded"]>;
  probe: NonNullable<VerifyReport["probe"]>;
  limits: string[];
}

// ================================================================ design-diff.ts

export type DiffCategory =
  | "text" | "typography" | "paint" | "layout" | "shape" | "tokens" | "component" | "visibility" | "asset" | "interaction" | "handoff"
  | "other" | "document" | "collection" | "style" | "manifest";
export interface FieldDiff { field: string; category: DiffCategory; before: string | undefined; after: string | undefined }
export interface DiffNodeRef { id: string; name: string; type: IrNodeType; path: string; parentId: string | null }
export interface DiffSummary { added: number; removed: number; changed: number; reordered?: number; positionOnly?: number;
  /** nodes whose only differences are the old plugin's format noise (−1 grid anchors, `layout` on childless types) */
  formatOnly?: number }
export interface ScreenDiff {
  kind: "screen";
  summary: DiffSummary;
  warnings: string[];
  added: DiffNodeRef[];
  removed: DiffNodeRef[];
  reordered: Array<DiffNodeRef & { before: string[]; after: string[] }>;
  changed: Array<DiffNodeRef & { categories: DiffCategory[]; fields: FieldDiff[] }>;
  /** facts beside the tree (flows, resolvedModes, dev resources) */
  document: FieldDiff[];
}
export interface TokensDiff {
  kind: "tokens";
  summary: DiffSummary;
  warnings: string[];
  /** human labels (collection / name (key …) when the name is ambiguous) */
  added: string[];
  removed: string[];
  /** `modes`: the values that changed; `fields`: what else did (name, collection, scopes, code syntax, description, …) */
  changed: Array<{ name: string; collection?: string; key?: string; modes: Array<{ mode: string; before: string | undefined; after: string | undefined }>; fields: FieldDiff[] }>;
  collections: FieldDiff[];
}
export interface CatalogBrief { key?: string; id?: string; name: string; type?: "COMPONENT" | "COMPONENT_SET" }
export interface CatalogDiff { kind: "catalog"; summary: DiffSummary; warnings: string[]; added: CatalogBrief[]; removed: CatalogBrief[]; changed: Array<CatalogBrief & { fields: FieldDiff[] }> }
export interface StyleBrief { key?: string; id?: string; name: string }
export interface StylesDiff { kind: "styles"; summary: DiffSummary; warnings: string[]; added: StyleBrief[]; removed: StyleBrief[]; changed: Array<StyleBrief & { fields: FieldDiff[] }> }
export interface HygieneDiff { kind: "hygiene"; summary: DiffSummary; warnings: string[]; added: string[]; removed: string[]; changed: never[] }
export interface ManifestDiff { kind: "manifest"; summary: DiffSummary; warnings: string[]; fields: FieldDiff[] }
export type DiffReport = ScreenDiff | TokensDiff | CatalogDiff | StylesDiff | HygieneDiff | ManifestDiff;
/** The CLI's --json result: the diff plus which baseline it was computed against. */
export type DiffResult = DiffReport & { file: string; against: string; baseline: "file" | "snapshot" | "git"; warned: boolean };
/** design-diff on an export directory: one result per file compared, and why each other file was not. */
export interface DirDiffResult { dir: string; results: DiffResult[]; notCompared: Array<{ file: string; reason: string }> }

// ================================================================ resolve-screen.ts

export interface ScreenCandidate {
  name: string; id: string; title: string | null; w?: number; h?: number; nodes?: number; reference: string | null; screenshot: string | null;
  /** which exact-stage (or whitespace-insensitive) field(s) this row matched on */
  matchedVia?: string[];
}
/** Which kind of stage resolved a screen: the node id typed (1), the exact union (2–4) or an id the query carries (4b) —
 *  `stage` is the words for people, `kind` the one to branch on. (A whitespace-insensitive hit, 4c, never resolves.) */
export type ResolveStageKind = "node id" | "exact" | "carried id";
export type ResolveScreenResult =
  | { status: "resolved"; row: IndexRow; stage: string; kind: ResolveStageKind }
  | { status: "ambiguous"; stage: string; candidates: ScreenCandidate[] }
  | { status: "needs-confirmation"; stage: "text search" | "whitespace-insensitive match (layer name / title / plan header)"; candidates: ScreenCandidate[]; noTitles?: true }
  | { status: "not-found"; candidates: ScreenCandidate[]; noTitles?: true; noIndex?: { dir: string; hint: string | null } };

// ================================================================ tiny guards for the raw-JSON boundary

/** A parsed JSON object (not null, not an array). */
export function isJsonObject(x: unknown): x is JsonObject {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
/**
 * Read any object as a string-keyed bag of unknowns — for the generic key loops (design-diff, tests) that
 * compare WHATEVER a document or node carries, named field or not. The interfaces here deliberately have
 * no string index; this is the one place that reads past them. Two steps through `unknown` because an
 * interface and Record<string, unknown> do not overlap for a direct assertion.
 */
export function bag(o: object): Record<string, unknown> {
  const u: unknown = o;
  return u as Record<string, unknown>;
}

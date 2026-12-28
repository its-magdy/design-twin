// cross-check-core.ts — does the screen you are about to build actually come from the design system you
// exported? (The cross-check CLI, cross-check.ts, runs it; audit.ts embeds the same run as its crossFile.)
//
// Every other check in this repo reasons INSIDE one file. audit.ts walks one screen's own JSON;
// drift-lint.ts compares a map against the catalog it was bootstrapped from. Both can return a clean
// green while the screen and the design system are two unrelated Figma files — which is exactly what
// happened on the live run that produced this module:
//
//   * 0 of 65 instance keys on the screen matched any of the 318 components in the catalog, and
//     drift-lint still printed "318/318 components mapped · 0 error(s)" because its coverage metric
//     measures the catalog against itself and never against the screen.
//   * every collection key differed between the screen's variables and the design system's
//     (Semantic Vectors 02 was ebac83f1… in one and 64113d4c… in the other) — the design file had
//     been DUPLICATED, which re-keys everything while leaving names and values identical.
//   * two names collided across the two libraries with DIFFERENT values: `(Space 3)` = 12 on the
//     screen vs `Space 3` = 16 in the design system; `light blue` = #1289db vs #94e2ff. A builder who
//     slugs the name and reaches for the existing token silently gets the wrong number.
//
// None of that is visible from either file alone. It is only visible from the JOIN, which is what
// this module is. It reports; it never rewrites anyone's data.
//
// Inputs are the shapes the plugin already writes, read as-is:
//   screens      [{ doc: design/export/pages/<page>/<Screen>.json, label }]
//   variables    design/export/variables.json                — the tokens the SCREENS bind (their library)
//   tokens       design/export/design-system/tokens.json    — the tokens the DESIGN SYSTEM defines
//   components   design/export/design-system/components.local.json   (+ .library.json, optional)
//   stylesText   design/export/design-system/styles.text.json        (optional)
// Every input is optional: with only screens it still reports the within-screen absurdities (a radius
// of a billion, font strays), and says plainly which cross-file checks it could not run.

import { visibleInstances, matchByNameAndSignature, nameVerdict, isRekeyed } from "./component-match.ts";
import { findingIds } from "./finding-id.ts";
// Every walk here is visible-tree.ts's walkVisible: a layer with `hidden: true` and its whole subtree are skipped,
// and the contrast checks read the backdrop it works out (the same one the audit reads).
import { layerOpacity, paintedInside, walkVisible } from "./visible-tree.ts";
import { colouredRuns, drawnRuns, isClear, unseenText } from "./text-runs.ts";
import type { DrawnRun } from "./text-runs.ts";
import { outermostControl, isDisabledLayer } from "./control-kind.ts";
import { parseHex, contrastRatio, compositeOver } from "./color.ts";
import { variableResolver } from "./variable-resolve.ts";
import type { Rgba } from "./color.ts";
import type { SliceSources } from "./slice-sources.ts";
import { screenExportOf, screenRoots } from "./export-shape.ts";
import type {
  CatalogComponent, CodeConnectMap, ComponentProposal, ComponentsCatalog, ContrastFailure, TokenPairRow, CoverageBucket, FindingExtras, CrossCheckCoverage, CrossCheckFinding, CrossCheckFindingCode, CrossCheckReport,
  BlockerCode, FontSpec, IrNode, TokenMap, MatchResult, MatchRow, Paint, ScreenDoc, Severity, TextRun, TextStyle, TextStylesDoc, TokensDoc, Variable, VariableCollection,
} from "./types.ts";
import { ifDefined } from "../bridge/src/json-util.ts";
import { namedLayers, unreadableIn } from "../bridge/src/unreadable.ts";
import { modeFor, sharedCollectionName } from "../bridge/src/mode-names.ts";
import { alnumKey, getOrInit } from "./map-util.ts";

export const SEVERITY_ORDER: Record<Severity, number> = { blocker: 0, warning: 1, info: 2 };

// Figma's "fully rounded" idiom exports as a literal 1e9 (seen in live exports). Anything at or past this
// is not a designed number, it is a sentinel, and it must never reach generated CSS as `1000000000px`.
const ABSURD_NUMBER = 10000;

// A component-key overlap at or below this is not "partial coverage", it is the wrong catalog.
const WRONG_CATALOG_PCT = 5;

/** One screen handed to crossCheck(): its export, the label findings cite, and its own <Screen>.vars.json slice. */
export interface CrossCheckScreen { doc: ScreenDoc | null | undefined; label: string; vars?: TokensDoc | null }
/** crossCheck()'s input bag — every file optional; `notChecked` says which checks that cost. */
export interface CrossCheckInput {
  screens?: CrossCheckScreen[];
  variables?: TokensDoc | null;
  /** only for the "no collections" note's wording */
  variablesPath?: string | null;
  sliceSources?: SliceSources | null;
  tokens?: TokensDoc | null;
  components?: ComponentsCatalog | null;
  componentsLibrary?: ComponentsCatalog | null;
  stylesText?: TextStylesDoc | null;
  /** the component catalog's file as findings should name it (default "components.local.json"; a
   *  --as-library export's is "components.json") */
  componentsFile?: string;
  /** the design-system dir given IS a --as-library export — changes the "export the library" advice */
  designSystemIsLibrary?: boolean;
  /** The project's component map (codeconnect.local.json) — a proposal it already covers is labelled
   *  `alreadyMapped` and listed last; nothing else changes */
  map?: CodeConnectMap | null;
  /** The OTHER exported screens (exportSiblings), called only when there are proposals — each
   *  proposal's `sharedWith` counts the ones using the same component; null/absent = unknown (no field) */
  siblings?: (() => CrossCheckScreen[]) | null;
}

// "blocker" only with a BlockerCode — any other blocker is a compile error.
// `nodeId` (a Finding field, not an extra): the node a finding is about, when there is one.
type PushExtra = FindingExtras & { nodeId?: string };
interface Push {
  (severity: "blocker", code: BlockerCode & CrossCheckFindingCode, message: string, extra?: PushExtra): void;
  (severity: "warning" | "info", code: CrossCheckFindingCode, message: string, extra?: PushExtra): void;
}

// Names are compared case- and punctuation-insensitively ONLY to find near-misses worth reporting.
// Nothing is ever auto-bound on a normalised name — `Medium/14 Medium` vs `Medium/14 medium`
// (seen in a live run) is precisely the near-miss a name-based mapper gets wrong silently, so it is
// surfaced as a question rather than resolved.

interface UsedAt { screen: string; nodeId: string; field: string }
interface ScreenInstance { screen: string; nodeId: string; name: string; key?: string; setKey?: string; setName: string; propNames: string[] }
interface Collision {
  name: string; key?: string; twins: Variable[]; sv: Variable; alsoKnownAs?: string;
  screen: Record<string, string>; designSystem: Record<string, string>; usedAt: UsedAt[];
}

// crossCheck() runs its passes in report order over one CrossCheckCtx: the inputs, the findings and
// notChecked lists, and what the screens use (screenUsage). The findings are sorted and given ids at the end.
interface CrossCheckCtx {
  input: CrossCheckInput;
  screens: CrossCheckScreen[];
  variables: TokensDoc | null;
  tokens: TokensDoc | null;
  components: ComponentsCatalog | null;
  componentsLibrary: ComponentsCatalog | null;
  stylesText: TextStylesDoc | null;
  catFile: string;
  LIST_LIBRARIES: string;
  EXPORT_LIBRARY: string;
  findings: CrossCheckFinding[];
  notChecked: string[];
  push: Push;
  usedTokenNames: Map<string, UsedAt[]>;
  /** the variables whose own value is why a paint or a border does not show, where another value would show it */
  hidingTokens: Map<string, UsedAt[]>;
  instances: ScreenInstance[];
  fonts: Map<string, number>;
  textStyles: Map<string, number>;
  resolvedModes: Map<string, Set<string>>;
  visible: ReturnType<typeof visibleInstances>;
}
type ScreenUsage = Pick<CrossCheckCtx, "usedTokenNames" | "hidingTokens" | "instances" | "fonts" | "textStyles" | "resolvedModes" | "visible">;
interface ForeignPatch { foreign: Array<{ name: string; key?: string }>; head: string; tail: string; at: number }
interface Provenance { dsCollByKey: Map<string, VariableCollection>; screenColls: VariableCollection[]; foreignPatch: ForeignPatch | null }
interface ScreenVars {
  dsVarsByName: Map<string, [Variable, ...Variable[]]>; sliceSources: SliceSources | null; varScope: string; screenVars: Variable[];
  screenVarsByName: Map<string, [Variable, ...Variable[]]>; screenVarByName: Map<string, Variable>;
  shortKey: (v: Variable | null | undefined) => string | null; fromWhere: (v: Variable) => string;
}

function crossCheck(input: CrossCheckInput): CrossCheckReport {
  const screens = input.screens || [];
  const variables = input.variables || null;
  const tokens = input.tokens || null;
  const components = input.components || null;
  const componentsLibrary = input.componentsLibrary || null;
  const stylesText = input.stylesText || null;
  const catFile = input.componentsFile || "components.local.json";
  // A remediation hint names the MCP twin where there is one: listing libraries has one; exporting a
  // library does not (the MCP export tool's own description points at the CLI's --as-library).
  const LIST_LIBRARIES = "`dtwin list libraries --client <the screen's file>` (MCP: `figma_list_libraries`)";
  const EXPORT_LIBRARY = input.designSystemIsLibrary
    ? "check that the library export you passed is the one the screen consumes (a DUPLICATED library file re-keys everything — re-export the original with `dtwin pull --as-library \"<name>\"`, CLI only)"
    : "export it with `dtwin pull --as-library \"<name>\"` (CLI only — the MCP server has no library export)";

  const findings: CrossCheckFinding[] = [];
  const notChecked: string[] = [];
  const push: Push = (severity: Severity, code: CrossCheckFindingCode, message: string, extra?: PushExtra): void => { findings.push(Object.assign({ severity, code, message }, extra || {})); };
  const usage = screenUsage(screens, variables, tokens);
  const cc: CrossCheckCtx = { input, screens, variables, tokens, components, componentsLibrary, stylesText, catFile, LIST_LIBRARIES, EXPORT_LIBRARY, findings, notChecked, push, ...usage };

  // What Figma could not read was never compared with anything: a gap in the input, never a clean result.
  for (const s of screens) {
    const lost = unreadableIn(screenRoots(s.doc)), layers = lost.layers.filter((l) => !l.hidden), props = lost.props.filter((p) => !p.hidden);
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    if (layers.length) notChecked.push(`${layers.length} layer(s) of ${label} — Figma could not read them, so their tokens, fonts and components are unknown: ${namedLayers(layers)}. Fix them in Figma and pull again.`);
    if (props.length) notChecked.push(`the properties of ${props.length} instance(s) of ${label} — Figma could not read them (their component set has errors): ${namedLayers(props)}.`);
  }

  const sv = screenVariables(cc);
  const prov = collectionProvenance(cc, sv);
  foreignNameMap(cc, prov, sv);
  nameCollisions(cc, sv);
  danglingTokens(cc, sv);
  const { coverage, rekey, proposals } = catalogCoverage(cc);
  fontStrays(cc);
  textStyleStrays(cc);
  sentinelValues(cc);
  singleModeExport(cc, prov.screenColls);

  // ---------------------------------------------------------------- one screen, two modes
  // Every collection in the file appears in a root's resolvedModes (Figma lists them all, each in the mode
  // it inherits), so "the root resolves collections in different modes" is true of every real screen. The
  // signal is narrower: the collections the screen binds a COLOUR from, sharing a mode vocabulary, resolve
  // to different mode names — a Dark screen whose two tags bind a starter-kit collection still in Light.
  mixedModeBindings(screens, variables, tokens, push);

  // ---------------------------------------------------------------- contrast in the modes nobody drew
  //
  // When only the Dark frame was exported, every other mode is DERIVED from variable values and has
  // never been seen rendered. On the live run that derivation was mechanically correct and visually
  // broken in exactly one place: `Backgrounds/Side menu` resolves to `Indigo 400` in Light — still a
  // dark surface — while the sidebar's own label token flips to a dark gray, so the Light sidebar's
  // navigation labels were near-invisible. The audit asked the right question; nothing answered it.
  //
  // Everything needed to answer it is already on disk: each text node carries the token its colour is
  // bound to, its ancestors carry the token their background is bound to, and the variable file gives
  // both tokens' value in EVERY mode. So resolve the pair per mode and do the contrast arithmetic.
  contrastPerMode(screens, variables, tokens, push, cc.resolvedModes);
  // …and in the modes that WERE rendered, one table for the whole run (info: the per-screen audit
  // does not merge cross-file info, so this is never doubled into each screen's own findings).
  contrastRendered(screens, variables, tokens, push);

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.code.localeCompare(b.code));
  // Every finding carries the id a plan's auditGate.overridden names (finding-id.ts) — the same
  // function audit.ts uses, over the report in its final order.
  const ids = findingIds(findings);
  findings.forEach((f, i) => { const id = ids[i]; if (id !== undefined) f.id = id; });
  const count = (s: Severity): number => findings.filter((f) => f.severity === s).length;
  return {
    summary: { blockers: count("blocker"), warnings: count("warning"), info: count("info") },
    coverage,
    // The confirmation list (catalog-rekeyed). Every entry starts unconfirmed; map-bootstrap.ts
    // --from-proposals stubs only the ones a person set "confirmed": true on.
    // Unconfirmed first (shared chrome before screen-only), already-mapped last.
    componentProposals: proposals,
    componentResidual: rekey && coverage.rekey && coverage.rekey.rekeyed ? rekey.rows.filter((r) => !r.match).map((r) => ({ name: r.name, instances: r.instances, reasons: r.reasons })) : [],
    findings,
    notChecked,
    inputs: {
      screens: screens.map((s) => s.label),
      variables: !!variables,
      tokens: !!tokens,
      components: !!components,
      stylesText: !!stylesText,
    },
  };
}

// Every variable a node binds, as [field, name], wherever the export writes a binding: the node's own fields (one name, or
// a list for a field that takes several), its component properties, its text (whole or per run), and each paint, gradient
// stop, effect and layout grid.
function tokenBindings(n: IrNode): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const add = (map: TokenMap | undefined, field?: string): void => {
    for (const [k, v] of Object.entries(map || {})) for (const name of Array.isArray(v) ? v : [v]) if (typeof name === "string" && name) out.push([field ?? k, name]);
  };
  const paints = (list: Paint[] | undefined, field: string): void => {
    for (const p of Array.isArray(list) ? list : []) {
      add(p?.tokens, field);
      if (p?.type === "gradient") for (const s of Array.isArray(p.stops) ? p.stops : []) add(s?.tokens, field);
    }
  };
  add(n.tokens);
  add(n.propTokens);
  add(n.textTokens);
  paints(n.fills, "fills");
  paints(n.strokes?.paints, "strokes");
  for (const r of Array.isArray(n.runs) ? n.runs : []) { add(r?.tokens); paints(r?.fills, "fills"); }
  for (const e of Array.isArray(n.effects) ? n.effects : []) add(e?.tokens, "effects");
  for (const g of Array.isArray(n.layoutGrids) ? n.layoutGrids : []) add(g?.tokens, "layoutGrids");
  return out;
}

// ---------------------------------------------------------------- what the screens actually use
function screenUsage(screens: CrossCheckScreen[], variables: TokensDoc | null, tokens: TokensDoc | null): ScreenUsage {
  const usedTokenNames = new Map<string, UsedAt[]>(); // name -> [{screen, nodeId, field}]
  const hidingTokens = new Map<string, UsedAt[]>();
  const instances: ScreenInstance[] = []; // { screen, nodeId, name, key, setKey, setName, propNames }
  const fonts = new Map<string, number>(); // family -> count
  const textStyles = new Map<string, number>(); // style name -> count
  const resolvedModes = new Map<string, Set<string>>(); // collection name -> Set(mode)

  for (const s of screens) {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen", seen = seenReader(s, variables, tokens);
    for (const root of screenRoots(s.doc)) {
      if (root && root.resolvedModes) {
        for (const [coll, mode] of Object.entries(root.resolvedModes)) {
          getOrInit(resolvedModes, coll, () => new Set<string>()).add(mode);
        }
      }
      // Visible layers only: a token bound on a layer the designer switched off is not built, so it is not
      // a token the build has to resolve (the same rule as audit.ts and verify-expect.ts). Nor is one that only paints what
      // nobody can see (#506); a spacing or a size still takes its room there.
      walkVisible(root, (n, ctx) => {
        const shows = seen(n, ctx.ancestors, root.resolvedModes);
        for (const [field, name] of tokenBindings(n)) {
          const binds = shows.binds(field, name);
          if (!binds && !shows.hides(field, name)) continue;
          const at = getOrInit(binds ? usedTokenNames : hidingTokens, name, () => []);
          if (!at.some((u) => u.screen === label && u.nodeId === n.id && u.field === field)) at.push({ screen: label, nodeId: n.id, field });
        }
        if (!shows.words) return;
        if (n.font && n.font.family) fonts.set(n.font.family, (fonts.get(n.font.family) || 0) + 1);
        const ts = n.styles && n.styles.text;
        if (ts) textStyles.set(ts, (textStyles.get(ts) || 0) + 1);
      });
    }
  }

  // Component instances: VISIBLE ones only. A hidden layer is not built, so it is not a component the
  // build has to map either — counting them put 112 instances / 61 components on a screen that renders
  // 51 / 41, and skewed every percentage below.
  const visible: ReturnType<typeof visibleInstances> = [];
  screens.forEach((s) => {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    for (const i of visibleInstances(s.doc, label)) {
      visible.push(i);
      instances.push({ screen: label, nodeId: i.nodeId, name: i.layer, ...ifDefined("key", i.key), ...ifDefined("setKey", i.setKey), setName: i.name, propNames: Object.keys(i.props || {}) });
    }
  });
  return { usedTokenNames, hidingTokens, instances, fonts, textStyles, resolvedModes, visible };
}

// ---------------------------------------------------------------- (a) collections from elsewhere
// The collections THIS screen binds, by the same scope as its variables (screenVariables): the ones its own slice lists,
// else those its variables in the merged variables.json belong to. The merged file's list is the union over every screen
// pulled, so read whole it reports another screen's library as this one's.
function screenCollections({ screens, variables }: CrossCheckCtx, { varScope, screenVars }: ScreenVars): VariableCollection[] {
  const union = (variables && variables.collections) || [];
  if (varScope === "union") return union;
  const of = (vars: readonly Variable[]): VariableCollection[] => {
    const keys = new Set<string>(), names = new Set<string>();
    for (const v of vars) for (const at of v ? [v, ...(v.extensions || [])] : []) {
      if (at.collectionKey) keys.add(at.collectionKey);
      else if (at.collection) names.add(at.collection);
    }
    return union.filter((c) => (c.key !== undefined && keys.has(c.key)) || names.has(c.name));
  };
  if (varScope !== "own") return of(screenVars);
  const out: VariableCollection[] = [];
  // a slice that lists no collections (an older pull): those its variables belong to
  for (const c of screens.flatMap((s) => s.vars?.collections ?? of(s.vars?.variables ?? []))) {
    if (!out.some((x) => (x.key || c.key ? x.key === c.key : x.name === c.name))) out.push(c);
  }
  return out;
}

function collectionProvenance(cc: CrossCheckCtx, sv: ScreenVars): Provenance {
  const { input, tokens, findings, notChecked, push, LIST_LIBRARIES, EXPORT_LIBRARY } = cc;
  const dsCollByKey = new Map<string, VariableCollection>();
  const dsCollByName = new Map<string, VariableCollection>();
  for (const c of (tokens && tokens.collections) || []) {
    if (c.key) dsCollByKey.set(c.key, c);
    if (c.name) dsCollByName.set(alnumKey(c.name), c);
  }
  const screenColls = screenCollections(cc, sv);
  let foreignPatch: ForeignPatch | null = null;

  if (!tokens) {
    notChecked.push(
      "collection provenance — no design-system tokens.json was given, so nothing could verify that the screen's " +
        "variables come from the design system you exported. Run `dtwin pull --design-system` and pass it."
    );
  } else if (!screenColls.length) {
    notChecked.push(
      (input.variablesPath
        ? `collection provenance — ${input.variablesPath} was checked but carries no collections for this screen, so its own token library is unknown.`
        : `collection provenance — no variables.json was found (looked in design/export/variables.json), so the screen's own token library is unknown.`)
    );
  } else {
    const foreign: Array<{ name: string; key?: string; twinKey?: string; twinName?: string }> = [];
    for (const c of screenColls) {
      if (c.key && dsCollByKey.has(c.key)) continue;
      const twin = dsCollByName.get(alnumKey(c.name));
      foreign.push({ name: c.name, ...ifDefined("key", c.key), ...ifDefined("twinKey", twin && twin.key), ...ifDefined("twinName", twin && twin.name) });
    }
    if (foreign.length) {
      const sameNameDifferentKey = foreign.filter((f) => f.twinKey);
      // A warning to confirm, never a blocker — "you passed the wrong design system" has a default
      // (build from the screen's own .vars.json values) and a question, not a hard stop.
      const all = foreign.length === screenColls.length;
      // The message is finished once the screen's variables are classified by name (below, after
      // sameResolution exists): `head` + the offline counts + `tail`.
      foreignPatch = {
        foreign,
        head:
          `${foreign.length} of ${screenColls.length} variable collection(s) the screen binds are NOT in the design-system export — ` +
          `the screen consumes a DIFFERENT library than the one you pulled. ` +
          (sameNameDifferentKey.length
            ? `${sameNameDifferentKey.length} of them carry a design-system collection's name under a different key ` +
              `(${sameNameDifferentKey.slice(0, 3).map((f) => `'${f.name}'`).join(", ")}), which is the signature of a DUPLICATED Figma file: ` +
              `duplicating a library re-keys everything while leaving names and values identical. `
            : "") +
          `Names and values may still line up (check the collisions below), but nothing here is the same variable. `,
        tail:
          `Only to find the owning file: run ${LIST_LIBRARIES} — variable collections are the ONE thing ` +
          `Figma attributes to a library by name — then open that file and ${EXPORT_LIBRARY}.` +
          (sv.varScope === "union" && input.variablesPath
            ? ` (Read from the MERGED ${input.variablesPath}: this screen's own .vars.json was not available, so a collection listed here may be another screen's — re-pull the screen to be exact.)`
            : ""),
        at: findings.length,
      };
      push(
        "warning",
        "foreign-token-library",
        foreignPatch.head + foreignPatch.tail,
        { collections: foreign, confirm: `${all ? "None" : `Only ${screenColls.length - foreign.length} of ${screenColls.length}`} of the screen's variable collections are in the design system you passed — is it the library this screen uses? Until confirmed, values come from the screen's own .vars.json.` }
      );
    } else {
      push("info", "token-library-matches", `all ${screenColls.length} variable collection(s) the screen binds resolve to the design-system export by key.`, {});
    }
  }
  return { dsCollByKey, screenColls, foreignPatch };
}

// ---------------------------------------------------------------- (c) name collisions and gaps
function screenVariables(cc: CrossCheckCtx): ScreenVars {
  const { input, screens, tokens, variables } = cc;
  const dsVarsByName = variablesByName((tokens && tokens.variables) || []);

  // WHICH variables are this screen's. A variable is its Figma key; its name is not unique. A
  // merged variables.json can hold two `Space 4` (24 from the design system's library, 16
  // from a screen-local one), and a name-keyed map over the UNION keeps the 16 — so every screen is
  // told its `Space 4` collides with the design system's 24, including those whose own slices carry
  // only the 24. A builder who believed it would ship 16.
  // So the comparison runs on THIS screen's own variables: its <Screen>.vars.json when the caller has
  // it (screens[].vars), else the union's variables whose recorded source includes this screen, else
  // — only when nothing better exists — the union itself, and then the message says so.
  const sliceSources = input.sliceSources || null; // Map(key -> [screen label]) for the union
  const labels = screens.map((s) => s.label || screenExportOf(s.doc)?.screen || "screen");
  const own = screens.map((s) => (s && s.vars && Array.isArray(s.vars.variables) ? s.vars.variables : null));
  let varScope = "own";
  let screenVars: Variable[] = [];
  const none: Variable[] = [];
  if (own.length && own.every((o): o is Variable[] => !!o)) {
    screenVars = none.concat(...own);
  } else if (variables && sliceSources && sliceSources.size) {
    varScope = "union-by-source";
    screenVars = ((variables && variables.variables) || []).filter((v) => {
      const from = v.key ? sliceSources.get(v.key) : undefined; // no key, or a key no slice claims: kept
      return !from || from.some((sc) => labels.includes(sc));
    });
  } else {
    varScope = "union";
    screenVars = (variables && variables.variables) || [];
  }
  const screenVarsByName = variablesByName(screenVars);
  const screenVarByName = new Map([...screenVarsByName].map(([n, l]): [string, Variable] => [n, l[0]]));
  const shortKey = (v: Variable | null | undefined): string | null => (v && typeof v.key === "string" && v.key ? v.key.slice(0, 8) + "…" : null);
  const fromWhere = (v: Variable): string => {
    const sc = v && v.key && sliceSources && sliceSources.get(v.key);
    return sc && sc.length ? ` (from ${sc.join(", ")})` : "";
  };
  return { dsVarsByName, sliceSources, varScope, screenVars, screenVarsByName, screenVarByName, shortKey, fromWhere };
}

// name -> every variable called that, distinct by key.
function variablesByName(vars: readonly Variable[]): Map<string, [Variable, ...Variable[]]> {
  const out = new Map<string, [Variable, ...Variable[]]>();
  for (const v of vars) {
    if (!v || !v.name) continue;
    const list = out.get(v.name);
    if (!list) out.set(v.name, [v]);
    else if (!list.some((x) => (x.key && x.key === v.key) || (!x.key && !v.key && x.collection === v.collection))) list.push(v);
  }
  return out;
}

// What a variable resolves to, flattened to a comparable scalar per mode. Aliases compare by their
// TARGET name: two libraries that both alias `Primary/Primary` -> `Purple Shades/Purple 100` agree,
// and that is the common, safe case (seen in a live run) — it must not be reported as a conflict.
function flatten(v: Variable | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [mode, val] of Object.entries((v && v.values) || {})) {
    // A composed colour ({composed: {color, opacity}}) is shown as its JSON — it has no single alias to follow.
    out[mode] = val && typeof val === "object" ? ("aliasOf" in val ? "-> " + val.aliasOf : JSON.stringify(val)) : String(val);
  }
  return out;
}
// Mode NAMES are per-collection and two libraries rarely agree on them: the live case had the screen's
// Spacing on Desktop/Tablet/Mobile and the design system's on a lone "Mode 1". With no shared mode,
// "cannot say" would leave `(Space 3)`=12 vs `Space 3`=16 unreported — the single
// most dangerous collision in the whole run.
//
// Aligning on each collection's `default` mode does not work either, because the thing being detected
// is name collision: that file has TWO collections called `Spacing`, so any map keyed on the collection
// NAME picks the wrong default. So compare the SET of values instead. Sets that share nothing are a
// real disagreement whatever the modes are called; sets that overlap at all are not provably wrong, and
// this reports only what it can prove.
function valueSet(v: Variable): Set<string> {
  return new Set(Object.values(flatten(v)));
}
function sameResolution(a: Variable, b: Variable): boolean | null {
  const fa = flatten(a), fb = flatten(b);
  const shared = Object.keys(fa).filter((m) => m in fb);
  if (shared.length) return shared.every((m) => fa[m] === fb[m]);
  const sa = valueSet(a), sb = valueSet(b);
  if (!sa.size || !sb.size) return null;
  for (const x of sa) if (sb.has(x)) return null; // some overlap — not provably a disagreement
  return false; // disjoint under every mode either side defines
}

// A screen variable against the design-system variables that share its name, which are often several. They are narrowed to
// the variable itself (the same key), else to those of the collection with the same name (a duplicated file re-keys
// both), else every one. `same`: true when one of them resolves the same, false only when every one provably differs,
// null otherwise. `dv` is the one a report shows.
function compareToDesignSystem(sv: Variable, twins: readonly [Variable, ...Variable[]]): { same: boolean | null; dv: Variable } {
  const keyed = sv.key ? twins.filter((v) => v.key === sv.key) : [];
  const collection = sv.collection ? twins.filter((v) => v.collection === sv.collection) : [];
  const among = keyed.length ? keyed : collection.length ? collection : twins;
  const rows = among.map((dv) => ({ same: sameResolution(sv, dv), dv }));
  return rows.find((r) => r.same === true) ?? rows.find((r) => r.same === null) ?? rows[0] ?? { same: null, dv: twins[0] };
}

// Classify the screen's variables in the flagged foreign collections against the design system BY
// NAME (collection-blind): agree / differ / undecidable / absent — the offline answer to "can I map by name?".
// Which variables are IN a foreign collection is decided by the collection's KEY when the row carries one
// (`collectionKey`: names repeat — two `Spacing`, one of them the design system's own). An
// export from before collection keys has only the collection NAME: those rows are matched by name,
// and counted in `ambiguous` when a non-foreign collection of the screen has that name too (the
// row may belong to either of them).
function foreignNameMap(cc: CrossCheckCtx, { dsCollByKey, screenColls, foreignPatch }: Provenance, { screenVars, dsVarsByName }: ScreenVars): void {
  const { findings } = cc;
  if (foreignPatch) {
    const fp = foreignPatch;
    const foreignNames = new Set(fp.foreign.map((f) => f.name));
    const foreignKeys = new Set(fp.foreign.map((f) => f.key).filter((k): k is string => !!k));
    const screenKeys = new Set(screenColls.map((c) => c.key).filter((k): k is string => !!k));
    const sharedNames = new Set(screenColls.filter((c) => c.key && dsCollByKey.has(c.key) && foreignNames.has(c.name)).map((c) => c.name));
    const nameMap = { agree: 0, differ: 0, undecidable: 0, absent: 0 };
    let ambiguous = 0, shared = 0; // shared: agree, but another design-system variable of that name does not
    const seen = new Set<string>();
    for (const v of screenVars) {
      if (!v || !v.name || !v.collection) continue;
      // A key the screen's collection list does not know cannot select anything: fall back to the name.
      const byKey = !!v.collectionKey && screenKeys.has(v.collectionKey);
      if (byKey ? !foreignKeys.has(v.collectionKey ?? "") : !foreignNames.has(v.collection)) continue;
      const id = v.key || `${v.collection}\u0000${v.name}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (!byKey && sharedNames.has(v.collection)) ambiguous++;
      const twins = dsVarsByName.get(v.name);
      if (!twins) { nameMap.absent++; continue; }
      const r = compareToDesignSystem(v, twins).same;
      if (r === true) { nameMap.agree++; if (twins.some((t) => sameResolution(v, t) === false)) shared++; } else if (r === false) nameMap.differ++; else nameMap.undecidable++;
    }
    const n = seen.size;
    let offline = "";
    if (n) {
      offline =
        `Offline check (no Figma needed): of the ${n} variables in those collections, ${nameMap.agree} have a design-system variable of the same name ` +
        `resolving the same in every shared mode, ${nameMap.differ} resolve differently (listed as token-name-collision), ${nameMap.undecidable} cannot be compared ` +
        `(no shared mode), ${nameMap.absent} have no same-name variable. ` +
        (nameMap.differ === 0 && nameMap.agree > shared
          ? `Mapping by NAME is safe for ${shared ? nameMap.agree - shared : `the ${nameMap.agree}`}: the screen's own .vars.json is the ground truth for names and values. `
          : "") +
        (shared
          ? `${shared} of the ${nameMap.agree} share their name with another design-system variable that resolves differently: map those by collection AND name, and check the value. `
          : "") +
        (nameMap.agree === 0 && nameMap.absent === n
          ? `None of them exists here by name — this is not the screen's library; pull the one it uses. `
          : "") +
        (ambiguous
          ? `(${ambiguous} of them come from a collection whose name a design-system collection also has — this export predates collection keys on variables; re-pull to tell them apart.) `
          : "");
    }
    const f = findings[fp.at];
    if (f) { f.message = fp.head + offline + fp.tail; f.nameMap = ambiguous ? { ...nameMap, ambiguous } : nameMap; }
  }
}

function nameCollisions(cc: CrossCheckCtx, vars: ScreenVars): void {
  const { tokens, usedTokenNames, hidingTokens, push } = cc;
  // where a layer uses `name`: also one that it hides here, and would not with the design system's value
  const showsWith = (dv: Variable): boolean => !Object.values(dv.values ?? {}).every((x) => (typeof x === "number" ? x <= 0 : typeof x === "string" && parseHex(x)?.a === 0));
  const usedAt = (name: string, dv: Variable): UsedAt[] => (usedTokenNames.get(name) ?? (showsWith(dv) ? hidingTokens.get(name) : undefined) ?? []).slice(0, 3);
  const { dsVarsByName, varScope, screenVarsByName, screenVarByName, shortKey, fromWhere } = vars;
  if (tokens && screenVarByName.size) {
    const collisions: Collision[] = [], missing: Array<{ name: string; near: string | null }> = [];
    for (const [name, list] of screenVarsByName) {
      const twins = dsVarsByName.get(name);
      if (!twins) {
        // A near-miss on the name is worth more than a flat "missing": it is where a name-based
        // mapper silently binds to the wrong token.
        let near: string | null = null;
        for (const dname of dsVarsByName.keys()) if (alnumKey(dname) === alnumKey(name) && dname !== name) { near = dname; break; }
        if (usedTokenNames.has(name) || near) missing.push({ name, near });
        continue;
      }
      // Every one of THIS screen's variables called `name` is compared on its own — never a
      // last-one-wins pick between them.
      for (const sv of list) {
        const { same, dv } = compareToDesignSystem(sv, twins);
        if (same === false) {
          collisions.push({ name, ...ifDefined("key", sv.key), twins: list, sv, screen: flatten(sv), designSystem: flatten(dv), usedAt: usedAt(name, dv) });
        }
      }
    }
    // Names that differ only by punctuation/case ACROSS the two libraries, where the values differ —
    // `(Space 3)`=12 vs `Space 3`=16 is the live case, and it is worse than a missing token because a
    // slugger maps them onto the same CSS custom property.
    const dsByNorm = new Map<string, Array<{ name: string; twins: [Variable, ...Variable[]] }>>();
    for (const [dname, twins] of dsVarsByName) getOrInit(dsByNorm, alnumKey(dname), () => []).push({ name: dname, twins });
    for (const [name, list] of screenVarsByName) {
      if (dsVarsByName.has(name)) continue;
      const near = dsByNorm.get(alnumKey(name)) || [];
      for (const sv of list) {
        // The same variable under a respelled name is compared with itself only.
        const itself = near.filter((c) => sv.key && c.twins.some((t) => t.key === sv.key));
        for (const cand of itself.length ? itself : near) {
          const { same, dv } = compareToDesignSystem(sv, cand.twins);
          if (same === false) {
            collisions.push({ name, ...ifDefined("key", sv.key), twins: list, sv, alsoKnownAs: cand.name, screen: flatten(sv), designSystem: flatten(dv), usedAt: usedAt(name, dv) });
          }
        }
      }
    }
    const scopeNote =
      varScope === "own" ? "" :
      varScope === "union-by-source" ? " (read from the merged variables.json, restricted to the variables its slice records for this screen — pass the screen's .vars.json to be exact)" :
      " (read from the MERGED variables.json: this screen's own .vars.json was not available, so this may be another screen's variable — check its key)";
    for (const c of collisions) {
      const twinNote = c.twins.length > 1
        ? ` This screen's own variables include ${c.twins.length} DIFFERENT variables called '${c.name}': ` +
          c.twins.map((t) => `${shortKey(t) ? "key " + shortKey(t) : "'" + (t.collection || "") + "'"} = ${JSON.stringify(flatten(t))}${fromWhere(t)}`).join(" vs ") +
          ` — only the one(s) listed as colliding differ from the design system.`
        : "";
      // A clash blocks only when the screen really USES the token (a visible layer binds it); a clash on
      // a variable the slice merely carries is a warning to confirm.
      const used = c.usedAt.length > 0;
      // Both subjects are named, whether the names are identical or only near-identical.
      const message =
        `The screen's '${c.name}'${shortKey(c.sv) ? ` (key ${shortKey(c.sv)})` : ""} and the design system's '${c.alsoKnownAs || c.name}' ` +
          `${c.alsoKnownAs ? "differ only by case or punctuation" : "share a name"} but resolve DIFFERENTLY: ` +
          `screen ${JSON.stringify(c.screen)} vs design system ${JSON.stringify(c.designSystem)}` +
          (Object.keys(c.screen).some((m) => m in c.designSystem) ? ". " : " — no mode name is shared and the two value sets are disjoint. ") +
          `Slugging the name onto the existing token would silently apply the wrong value — namespace the screen's copy, or confirm which library is authoritative.` +
          twinNote + scopeNote;
      const extra: FindingExtras = { token: c.name, ...ifDefined("key", c.key), ...ifDefined("alsoKnownAs", c.alsoKnownAs), screenValue: c.screen, designSystemValue: c.designSystem, usedAt: c.usedAt, scope: varScope };
      if (used) push("blocker", "token-name-collision", message, extra);
      else push("warning", "token-name-collision", message, { ...extra, confirm: `'${c.name}' has different values here and in the design system, but no visible layer on this screen binds it — which one is authoritative if it is used later?` });
    }
    collisionsElsewhere(cc, vars);
    if (missing.length) {
      push(
        "warning",
        "token-absent-from-design-system",
        `${missing.length} token name(s) the screen binds do not exist in the design-system export` +
          (missing.some((m) => m.near)
            ? ` (${missing.filter((m) => m.near).length} differ from a design-system name only by case or punctuation — e.g. ` +
              missing.filter((m) => m.near).slice(0, 2).map((m) => `'${m.name}' vs '${m.near}'`).join(", ") + ")"
            : "") +
          `: ${missing.slice(0, 8).map((m) => "'" + m.name + "'").join(", ")}${missing.length > 8 ? ", …" : ""}. ` +
          `Build these as literals with a recorded decision — do not invent a design-system token for them.`,
        { tokens: missing }
      );
    }
  }
}

// The union's own ambiguity, when it is NOT this screen's: said once, as a note naming the other
// screen, so nobody "fixes" this screen's correct value to match someone else's variable.
function collisionsElsewhere(cc: CrossCheckCtx, sv: ScreenVars): void {
  const { variables, push } = cc;
  const { sliceSources, varScope, screenVars, shortKey, fromWhere } = sv;
  if (variables && varScope !== "union") {
    const mine = new Set(screenVars.map((v) => v.key).filter(Boolean));
    const unionByName = new Map<string, Map<string, Variable>>();
    for (const v of (variables && variables.variables) || []) {
      if (!v || !v.name || !v.key) continue;
      getOrInit(unionByName, v.name, () => new Map<string, Variable>()).set(v.key, v);
    }
    for (const [name, byKey] of unionByName) {
      if (byKey.size < 2) continue;
      const all = [...byKey.values()];
      const others = all.filter((v) => !mine.has(v.key));
      if (!others.length) continue; // the screen carries every one of them — handled above
      // Identical everywhere (`Space 2` = 8 under Desktop/Tablet/Mobile and 8 under Mode 1) is not a
      // collision a builder can get wrong.
      if (new Set(all.flatMap((v) => Object.values(flatten(v)))).size <= 1) continue;
      if (all.every((v) => JSON.stringify(flatten(v)) === JSON.stringify(flatten(all[0])))) continue;
      const ours = all.filter((v) => mine.has(v.key));
      push(
        "info",
        "token-name-collision-elsewhere",
        `'${name}' is ${all.length} different variables in the merged variables.json — ` +
          all.map((v) => `key ${shortKey(v)} = ${JSON.stringify(flatten(v))}${fromWhere(v)}`).join(" vs ") + ". " +
          (ours.length
            // every `v` here was indexed by its (non-empty) key above, so the `v.key &&` never short-circuits
            ? `THIS screen's own variables carry only key ${ours.map(shortKey).join(", ")}, so the ambiguity belongs to ${[...new Set(others.flatMap((v) => (sliceSources && v.key && sliceSources.get(v.key)) || []))].join(", ") || "another screen"} — do not change this screen's value to match it.`
            : `THIS screen carries none of them.`) +
          ` Generate this screen's theme from its own .vars.json (or design-system/tokens.json), not from the union.`,
        { token: name, keys: all.map((v) => v.key), mine: ours.map((v) => v.key) }
      );
    }
  }
}

// Bound names with no definition ANYWHERE (neither library) — the screen references a variable
// neither export carries, which usually means an opt-in read was skipped or the slice is partial.
function danglingTokens(cc: CrossCheckCtx, { dsVarsByName, varScope, screenVarByName }: ScreenVars): void {
  const { variables, usedTokenNames, push } = cc;
  if (variables || varScope === "own") {
    const dangling: string[] = [];
    for (const name of usedTokenNames.keys()) {
      if (screenVarByName.has(name) || dsVarsByName.has(name)) continue;
      dangling.push(name);
    }
    if (dangling.length) {
      push(
        "warning",
        "unresolvable-token",
        `${dangling.length} token name(s) are bound by a node but defined in NEITHER design/export/variables.json nor the design-system export: ` +
          `${dangling.slice(0, 8).map((n) => "'" + n + "'").join(", ")}${dangling.length > 8 ? ", …" : ""}. ` +
          `Re-pull the screen (variables.json now merges, so nothing is lost) or treat the node's raw value as authoritative.`,
        { tokens: dangling }
      );
    }
  }
}

// ---------------------------------------------------------------- (b) catalog coverage
function catalogCoverage(cc: CrossCheckCtx): { coverage: CrossCheckCoverage; rekey: MatchResult | null; proposals: ComponentProposal[] } {
  const { input, components, componentsLibrary, catFile, EXPORT_LIBRARY, visible, instances, notChecked, push } = cc;
  let rekey: MatchResult | null = null;
  let proposals: ComponentProposal[] = [];
  const coverage: CrossCheckCoverage = { instances: instances.length, distinct: 0, matchedByKey: 0, matchedByLocalKey: 0, matchedByName: 0, ambiguousName: 0, unmatched: 0, pct: null, localPct: null, entries: [] };
  // The LOCAL catalog is the one that matters: components.local.json is what map-bootstrap keys
  // codeconnect.local.json on and what build-screen resolves an instance against. components.library.json
  // is the design-system file's own list of components it CONSUMES from elsewhere, so a hit there means
  // "both files use the same third-party icon set", not "this screen is built from your design system".
  // Counted separately for exactly that reason — folding them together turned a 0% local match into a
  // reassuring-looking 13%.
  const localComps = (components && components.components) || [];
  const localKeys = new Set(localComps.map((c) => c.key).filter((k): k is string => !!k));
  const catalog: CatalogComponent[] = localComps.concat((componentsLibrary && componentsLibrary.components) || []);
  if (!catalog.length) {
    notChecked.push(`component coverage — no ${catFile} was given, so every instance counts as new by default.`);
  } else if (!instances.length) {
    notChecked.push("component coverage — the screen export contains no INSTANCE nodes to compare.");
  } else {
    rekey = coverageEntries(cc, coverage, localComps, localKeys, catalog);
    coverage.pct = Math.round((coverage.matchedByKey / coverage.distinct) * 100);
    coverage.localPct = Math.round((coverage.matchedByLocalKey / coverage.distinct) * 100);

    // Before concluding "wrong catalog": the copy/re-key case — `rekey` above.
    // the re-key result, only when it says the catalog was re-keyed (null otherwise)
    const rekeyedBy = rekey && coverage.localPct <= WRONG_CATALOG_PCT && isRekeyed(rekey) ? rekey : null;
    const rekeyed = !!rekeyedBy;
    coverage.rekey = rekey ? Object.assign({ rekeyed }, rekey.summary) : null;

    // ONE bucket per distinct visible component (else the table's rows sum to more than the component count —
    // 62 on a 41-component screen — when an ambiguous name is counted as "left unmatched" AND as "new work",
    // or names the re-key pass proposed still sit in the old buckets). Order of precedence: key
    // (local, then library) > confirmed-able proposal > unverified name twin > ambiguous name > new.
    const proposedNames = new Set(rekeyedBy ? rekeyedBy.proposals.map((r) => r.name) : []);
    const buckets: Record<CoverageBucket, number> = { localKey: 0, libraryKey: 0, proposed: 0, nameOnly: 0, ambiguous: 0, newWork: 0 };
    for (const e of coverage.entries) {
      const b: CoverageBucket = e.matchedBy === "key" ? (e.scope === "local" ? "localKey" : "libraryKey")
        : proposedNames.has(e.setName) ? "proposed"
        : e.matchedBy === "name" ? "nameOnly"
        : e.ambiguous ? "ambiguous"
        : "newWork";
      e.bucket = b;
      buckets[b]++;
    }
    coverage.buckets = buckets; // sums to coverage.distinct, by construction
    // Components used ONLY on hidden layers: not built, so not in any bucket — but said, so the gap
    // between "instances in the file" and "components to build" is explained rather than silent.
    const hiddenOnly = hiddenOnlyComponents(cc);
    coverage.hiddenOnly = hiddenOnly.size;
    if (rekeyedBy) {
      const s = rekeyedBy.summary;
      proposals = labelProposals(rekeyedBy, visible, input.map || null, input.siblings || null);
      const props = proposals;
      const mapped = props.filter((p) => p.alreadyMapped).length, toConfirm = props.length - mapped;
      const shared = props.filter((p) => !p.alreadyMapped && (p.sharedWith || 0) > 0).length;
      const residual = rekeyedBy.rows.filter((r) => !r.match);
      push(
        "warning",
        "catalog-rekeyed",
        `0 of ${s.names} component(s) on this screen resolve to ${catFile} by key, but ${s.proposed} of the ${s.withCandidates} whose NAME is in the catalog ` +
          `also match it by prop signature (variant axes + values, prop names + types)${s.remote ? `, and ${s.remote} of the ${s.instances} visible instance(s) say remote:true` : ""}. ` +
          `That is not a foreign library — it is the SAME components under new keys: one or both Figma files are duplicates (duplicating a file re-mints every ` +
          `component key), or the library was re-published. Proposed matches (confirm each before reuse — nothing is auto-accepted): ` +
          props.slice(0, 12).map((r) => `'${r.name}' → ${r.catalog ? r.catalog.id : "?"}${r.evidence === "name+no-props" ? " (no props to compare — weaker)" : ""}${r.tie === "duplicate-definitions" ? " (duplicate definitions, harmless tie)" : ""}${r.alreadyMapped ? " (already mapped)" : ""}`).join(", ") +
          (props.length > 12 ? `, … (${props.length} in all — see componentProposals)` : "") + `. ` +
          // Labels only — what is already in the map, and what other exported screens share
          (mapped ? (toConfirm ? `${props.length} proposals, ${mapped} already mapped in the component map — confirm only the other ${toConfirm}. ` : `All ${props.length} proposals are already mapped in the component map — nothing is left to confirm. `) : "") +
          (shared ? `${shared} of the proposals to confirm are on other exported screens too (shared chrome) — confirm those once. ` : "") +
          `${residual.length} name(s) are not in ${catFile}` +
          (buckets.libraryKey
            ? ` — of the table's rows, ${buckets.libraryKey} are third-party components.library.json key matches and ${buckets.newWork} new work`
            : ` and stay new work`) +
          (residual.length ? ` (${residual.slice(0, 5).map((r) => `'${r.name}'`).join(", ")}${residual.length > 5 ? ", …" : ""})` : "") + `. ` +
          `To use them: show the user the list, set "confirmed": true on each accepted entry of componentProposals in this report's JSON, then run ` +
          `the map-bootstrap script (\`<${catFile}> --out design/codeconnect.local.json --from-proposals <this report>.json\`) — it stubs ONLY the confirmed ones, keyed by the screen's own instance key.`,
        { rekey: s, proposals: props.length, confirm: `${toConfirm} component(s) match the catalog by name and prop signature but not by key (a duplicated or re-published file)${mapped ? ` — ${mapped} more are already mapped` : ""} — confirm the proposed matches before reusing them as mappings.` }
      );
    } else if (coverage.localPct <= WRONG_CATALOG_PCT) {
      push(
        "warning",
        "catalog-covers-nothing",
        `${coverage.matchedByLocalKey} of ${coverage.distinct} component(s) used on this screen (${coverage.localPct}%) are in ${catFile} by key — ` +
          `the catalog you exported is not the library this screen is built from. ` +
          (coverage.matchedByKey > coverage.matchedByLocalKey
            ? `${coverage.matchedByKey - coverage.matchedByLocalKey} more match components.library.json, which only means both files consume the same third-party set. `
            : "") +
          (coverage.matchedByName ? `${coverage.matchedByName} match BY NAME only and are marked unverified: a lead, not a mapping. ` : "") +
          (coverage.ambiguousName ? `${coverage.ambiguousName} more share a name with SEVERAL catalog entries ('Component 1'-class names) and are deliberately left unmatched. ` : "") +
          `A "318/318 mapped" count measures the catalog against itself and means nothing here. ` +
          `To find the owning library: open any instance in Figma and use right-click > "Go to main component" — it jumps to the file that ` +
          `defines it. Then connect that file and ${EXPORT_LIBRARY}. ` +
          `Until then every instance is correctly a \`verdict:"new"\` build, not a port of the catalog.` +
          (rekey && rekey.summary.withCandidates
            ? ` (Checked for the duplicated-file case too: only ${rekey.summary.proposedWithSignature} of the ${rekey.summary.withCandidates} name twin(s) also agree on prop signature — ` +
              `too few to call it the same library under new keys.)`
            : ""),
        { coverage: { distinct: coverage.distinct, byLocalKey: coverage.matchedByLocalKey, byKey: coverage.matchedByKey, byName: coverage.matchedByName, ambiguousName: coverage.ambiguousName, localPct: coverage.localPct }, confirm: `Only ${coverage.localPct}% of this screen's components are in ${catFile} by key — is that the component library this screen is built from? Until confirmed, every instance is new work.` }
      );
    } else if (coverage.localPct < 100) {
      push(
        "warning",
        "partial-catalog-coverage",
        `${coverage.matchedByLocalKey} of ${coverage.distinct} component(s) on this screen (${coverage.localPct}%) resolve to ${catFile} by key` +
          (coverage.matchedByName ? `, ${coverage.matchedByName} more by name only (unverified)` : "") +
          `. The rest are new work: ${coverage.entries.filter((e) => !e.matchedBy).slice(0, 6).map((e) => "'" + e.setName + "'").join(", ")}.`,
        { coverage: { distinct: coverage.distinct, byLocalKey: coverage.matchedByLocalKey, byKey: coverage.matchedByKey, byName: coverage.matchedByName, localPct: coverage.localPct } }
      );
    } else {
      push("info", "catalog-covers-screen", `all ${coverage.distinct} component(s) on this screen resolve to ${catFile} by key.`, {});
    }
    nameMatchFindings(cc, coverage, proposedNames);
  }
  return { coverage, rekey, proposals };
}

// Fills coverage's counts and entries, one per distinct visible component; returns the name stage's result.
function coverageEntries(cc: CrossCheckCtx, coverage: CrossCheckCoverage, localComps: CatalogComponent[], localKeys: Set<string>, catalog: CatalogComponent[]): MatchResult | null {
  const { components, componentsLibrary, visible, instances, catFile } = cc;
  const byKey = new Map<string, CatalogComponent>();
  for (const c of catalog) if (c.key) byKey.set(c.key, c);
  // The name stage is component-match's — the SAME rows plan-skeleton reads, judged by the same
  // nameVerdict — so the coverage table and the plan's catalog column cannot disagree on a component.
  // Its catalog is the LOCAL one (components.library.json only explains residuals there), so a name
  // that exists only in the library is not a name match here (a key hit there still counts).
  // Duplicating a Figma file re-mints every component key, so 0% by key is ALSO what a duplicated design
  // system looks like — and there the names AND prop signatures still agree. Its matches are only ever
  // proposals for a person to confirm.
  const rekey = localComps.length ? matchByNameAndSignature(visible, components, componentsLibrary) : null;
  const rowByName = new Map<string, MatchRow>((rekey ? rekey.rows : []).map((r): [string, MatchRow] => [r.name, r]));
  // Distinct on the SET key where there is one: a screen using six Button variants is one component
  // to map, not six, and counting variants would flatter the coverage number.
  const distinct = new Map<string, ScreenInstance & { count: number }>();
  for (const i of instances) {
    const id = i.setKey || i.key || "name:" + alnumKey(i.setName);
    getOrInit(distinct, id, () => Object.assign({ count: 0 }, i)).count++;
  }
  coverage.distinct = distinct.size;
  for (const i of distinct.values()) {
    const byKeyHit = (i.setKey && byKey.get(i.setKey)) || (i.key && byKey.get(i.key));
    if (byKeyHit) {
      coverage.matchedByKey++;
      const local = !!byKeyHit.key && localKeys.has(byKeyHit.key);
      if (local) coverage.matchedByLocalKey++;
      coverage.entries.push({ setName: i.setName, ...ifDefined("key", i.setKey || i.key), matchedBy: "key", scope: local ? "local" : "library", verified: true, catalogName: byKeyHit.name, instances: i.count });
      continue;
    }
    // Name fallback. Never authoritative: a name match is a CANDIDATE, carried with `verified: false`
    // so build-screen can say "mapped by name, unverified" instead of either pretending it is a real
    // mapping or throwing away the only lead there is. A match needs the prop SIGNATURE to agree too —
    // that is what separates a real rename from two unrelated components both called `Header` — and a
    // name several entries share is AMBIGUOUS (a coin flip, left unmatched) unless the signature picks
    // one or they are duplicates of one definition (nameVerdict).
    const row = rowByName.get(i.setName);
    const verdict = row ? nameVerdict(row) : null;
    const matched = row && verdict && verdict.status === "matched" ? row.match : null;
    if (row && matched) {
      coverage.matchedByName++;
      // how many of the instance's prop names the matched entry declares (informational)
      const cat = localComps.find((c) => (matched.key ? c.key === matched.key : matched.id !== undefined && c.id === matched.id));
      const props = Object.keys((cat && cat.props) || {}).map((p) => alnumKey(String(p).split("#")[0]));
      const hit = i.propNames.filter((p) => props.includes(alnumKey(String(p).split("#")[0]))).length;
      coverage.entries.push({
        setName: i.setName,
        ...ifDefined("key", i.setKey || i.key),
        matchedBy: "name",
        verified: false,
        catalogName: matched.name,
        ...ifDefined("catalogKey", matched.key),
        ...ifDefined("evidence", row.evidence),
        propOverlap: `${hit}/${i.propNames.length}`,
        instances: i.count,
      });
    } else if (row && verdict && verdict.status === "ambiguous") {
      coverage.ambiguousName++;
      coverage.entries.push({ setName: i.setName, ...ifDefined("key", i.setKey || i.key), matchedBy: null, ambiguous: true, candidates: (row.candidates || []).length, reason: verdict.reason, instances: i.count });
    } else {
      coverage.unmatched++;
      coverage.entries.push({
        setName: i.setName, ...ifDefined("key", i.setKey || i.key), matchedBy: null, verified: false,
        reason: verdict ? verdict.reason : `no ${catFile} to match names against (a components.library.json name alone is not a match)`,
        instances: i.count,
      });
    }
  }
  return rekey;
}

function hiddenOnlyComponents(cc: CrossCheckCtx): Set<string> {
  const { screens, instances } = cc;
  const visibleSets = new Set(instances.map((i) => i.setKey || i.key || "name:" + alnumKey(i.setName)));
  const hiddenOnly = new Set<string>();
  // (`walk` skips hidden layers, so this one count walks everything itself.)
  const everyInstance = (n: IrNode | null | undefined): void => {
    if (!n || typeof n !== "object") return;
    if (n.type === "INSTANCE" && n.mainComponent) {
      const mc = n.mainComponent, id = mc.setKey || mc.key || "name:" + alnumKey(mc.setName || mc.name);
      if (!visibleSets.has(id)) hiddenOnly.add(id);
    }
    for (const c of n.children || []) everyInstance(c);
  };
  for (const s of screens) for (const root of screenRoots(s.doc)) everyInstance(root);
  return hiddenOnly;
}

function nameMatchFindings(cc: CrossCheckCtx, coverage: CrossCheckCoverage, proposedNames: Set<string>): void {
  const { push } = cc;
  // ONE finding for the whole name-matched set. Emitting one per component produced 37 identical
  // paragraphs on a live run — a list nobody reads is the same as no list.
  const named = coverage.entries.filter((e) => e.matchedBy === "name" && !proposedNames.has(e.setName));
  if (named.length) {
    push(
      "info",
      "name-matched-components",
      `${named.length} component(s) have no key in the catalog but DO have an exact name twin there whose prop signature agrees: ` +
        named.slice(0, 10).map((e) => `'${e.setName}' (${e.evidence === "name+no-props" ? "no props to compare" : `props ${e.propOverlap}`})`).join(", ") + (named.length > 10 ? `, …` : "") +
        `. Mapped BY NAME, UNVERIFIED — confirm one with "Go to main component" before reusing any of their code; ` +
        `if that one instance points at the catalog's file, the rest almost certainly do too.`,
      { components: named.map((e) => ({ setName: e.setName, ...ifDefined("catalogName", e.catalogName), ...ifDefined("catalogKey", e.catalogKey), ...ifDefined("propOverlap", e.propOverlap), verified: false })) }
    );
  }
  const amb = coverage.entries.filter((e) => e.ambiguous && !proposedNames.has(e.setName));
  const firstAmb = amb[0]; // set exactly when amb.length
  if (firstAmb) {
    push(
      "warning",
      "ambiguous-component-name",
      `${amb.length} component(s) share their name with SEVERAL catalog entries, and no prop signature picks one of them, so they were left unmatched on purpose: ` +
        amb.slice(0, 8).map((e) => `'${e.setName}' (${e.candidates} candidates)`).join(", ") + (amb.length > 8 ? ", …" : "") +
        `. Generic names like these are what the design system's own hygiene report flags as duplicated/unnamed — ` +
        `binding code to one of them by name would be a guess with a 1-in-${firstAmb.candidates} chance.`,
      { components: amb.map((e) => ({ setName: e.setName, ...ifDefined("candidates", e.candidates) })) }
    );
  }
}

// ---------------------------------------------------------------- font-family strays
function fontStrays(cc: CrossCheckCtx): void {
  const { stylesText, fonts, push } = cc;
  const sorted = [...fonts.entries()].sort((a, b) => b[1] - a[1]);
  const [main, ...strays] = sorted;
  if (fonts.size > 1 && main) {
    const [mainFamily, mainCount] = main;
    const total = sorted.reduce((n, [, c]) => n + c, 0);
    push(
      "warning",
      "font-family-stray",
      `${total} text node(s) use ${sorted.length} different font families: ${sorted.map(([f, c]) => `${f} (${c})`).join(", ")}. ` +
        `'${mainFamily}' carries ${mainCount}; the rest are strays — usually a starter-kit style (Figma's Material 3 kit leaks \`material-theme/*\`) ` +
        `left on a layer. Ask the designer before shipping a second webfont for ${strays.reduce((n, [, c]) => n + c, 0)} node(s).`,
      { families: sorted.map(([family, count]) => ({ family, count })) }
    );
  }
  if (stylesText && fonts.size) {
    const dsFamilies = new Set(stylesText.styles.map((s) => s.font).filter((f): f is string => !!f));
    const foreign = [...fonts.keys()].filter((f) => dsFamilies.size && !dsFamilies.has(f));
    if (foreign.length) {
      push(
        "warning",
        "font-not-in-design-system",
        `font ${foreign.map((f) => `'${f}'`).join(", ")} appears on the screen but NO design-system text style uses it ` +
          `(the design system's text styles are all ${[...dsFamilies].join(", ")}). ` +
          `Nothing in the export declares a font file or a webfont for either, so "is it installed and licensed" is a question only the designer can answer.`,
        { fonts: foreign, designSystemFonts: [...dsFamilies] }
      );
    }
  }
}

// ---------------------------------------------------------------- text-style strays / near-misses
function textStyleStrays(cc: CrossCheckCtx): void {
  const { stylesText, textStyles, push } = cc;
  if (stylesText && stylesText.styles && textStyles.size) {
    const dsByName = new Map((stylesText.styles || []).map((s): [string, TextStyle] => [s.name, s]));
    const dsNorm = new Map<string, string>();
    for (const s of stylesText.styles || []) dsNorm.set(alnumKey(s.name), s.name);
    const absent: string[] = [], nearMiss: Array<{ name: string; near: string }> = [];
    for (const name of textStyles.keys()) {
      if (dsByName.has(name)) continue;
      const near = dsNorm.get(alnumKey(name));
      if (near) nearMiss.push({ name, near });
      else absent.push(name);
    }
    if (nearMiss.length) {
      push(
        "warning",
        "text-style-near-miss",
        `${nearMiss.length} text style name(s) differ from a design-system style ONLY by case or punctuation: ` +
          nearMiss.map((n) => `'${n.name}' vs '${n.near}'`).join(", ") +
          `. That is the exact near-miss a name-based mapping binds wrongly and silently. Confirm they are the same style before reusing it.`,
        { styles: nearMiss, confirm: `${nearMiss.map((n) => `'${n.name}' = '${n.near}'`).join(", ")} — the same style? Until confirmed, use the screen's own text values, not the design-system style.` }
      );
    }
    if (absent.length) {
      push(
        "warning",
        "text-style-absent",
        `${absent.length} of ${textStyles.size} text style(s) used on the screen are not in the design-system export: ` +
          absent.slice(0, 8).map((n) => "'" + n + "'").join(", ") + (absent.length > 8 ? ", …" : "") + ".",
        { styles: absent }
      );
    }
  }
}

// ---------------------------------------------------------------- absurd token values
function sentinelValues(cc: CrossCheckCtx): void {
  const { tokens, variables, push } = cc;
  const absurd: Array<{ name: string; collection: string | undefined; mode: string; value: number }> = [];
  const seenAbsurd = new Set<string>(); // the same variable appears in both the design system and the screen slice
  const allVars: Variable[] = ((tokens && tokens.variables) || []).concat((variables && variables.variables) || []);
  for (const v of allVars) {
    for (const [mode, val] of Object.entries((v && v.values) || {})) {
      // A producer-mismatch read, kept as-is — a boxed `{value: n}` mode value (the producer writes the number itself).
      const n = typeof val === "number" ? val : val && typeof val === "object" && "value" in val && typeof val.value === "number" ? val.value : null;
      if (n == null || Math.abs(n) < ABSURD_NUMBER) continue;
      // a variable whose collection the export could not name (collection absent) is its own bucket
      const id = JSON.stringify([v.collection ?? null, v.name, mode]);
      if (seenAbsurd.has(id)) continue;
      seenAbsurd.add(id);
      absurd.push({ name: v.name, collection: v.collection, mode, value: n });
    }
  }
  const firstAbsurd = absurd[0]; // set exactly when absurd.length
  if (firstAbsurd) {
    push(
      "warning",
      "sentinel-token-value",
      `${absurd.length} token value(s) are sentinels, not measurements: ` +
        absurd.slice(0, 4).map((a) => `'${a.name}' = ${a.value} (${a.mode})`).join(", ") + (absurd.length > 4 ? ", …" : "") +
        `. Figma's "fully rounded" corner exports as a literal 1e9. Emit these as the platform's own idiom ` +
        `(CSS 9999px or 50%, SwiftUI .infinity, Compose CircleShape) — never as \`${firstAbsurd.value}px\`.`,
      { tokens: absurd }
    );
  }
}

// ---------------------------------------------------------------- single-mode export
// Deduped by collection NAME: the same collection is present in both the design system's tokens and
// the screen's slice, and reporting it twice was just noise.
function singleModeExport(cc: CrossCheckCtx, screenColls: VariableCollection[]): void {
  const { tokens, variables, resolvedModes, push } = cc;
  const multiModeColls: VariableCollection[] = [];
  const seenColl = new Set<string>();
  const allColls: VariableCollection[] = ((tokens && tokens.collections) || []).concat(screenColls);
  for (const c of allColls) {
    if (!Array.isArray(c.modes) || c.modes.length <= 1) continue;
    if (seenColl.has(c.name)) continue;
    seenColl.add(c.name);
    multiModeColls.push(c);
  }
  for (const c of multiModeColls) {
    const seen = (c.key === undefined ? undefined : resolvedModes.get(sharedCollectionName(c.name, c.key))) ?? resolvedModes.get(c.name);
    if (!seen || !seen.size) continue;
    const only = seen.size === 1 ? [...seen][0] : undefined; // a Set<string>: set exactly when size is 1
    if (only !== undefined && c.modes.length > 1) {
      const rest = c.modes.filter((m) => m !== only);
      // The example fits the collection — a colour theme's failure is a surface that stays dark; a
      // number collection's (sizes, spacing — often one mode per breakpoint) is a value that never changes.
      const colour = [...((tokens && tokens.variables) || []), ...((variables && variables.variables) || [])].some((v) => v.collection === c.name && v.type === "COLOR");
      const example = colour ? "a dark surface token that stays dark in Light" : `a size or spacing value that should differ in '${rest[0] ?? "another mode"}' but keeps its '${only}' value`;
      push(
        "warning",
        "single-mode-export",
        `every exported frame resolved collection '${c.name}' in mode '${only}', but it defines ${c.modes.length} modes (${c.modes.join(", ")}). ` +
          `The other ${rest.length} mode(s) are DERIVED from variable values, never seen rendered — so any element whose ${only}-mode token has no ` +
          `sensible counterpart (${example}) will be mechanically correct and visually broken. ` +
          `Export a frame in ${rest.map((m) => `'${m}'`).join(" / ")} too, or have the designer confirm the derivation before it ships.`,
        { collection: c.name, exportedMode: only, modes: c.modes }
      );
    }
  }
}


// ---------------------------------------------------------------- proposals, labelled
// On a re-keyed file most proposals are the shell every screen shares (header, sidebar, page title),
// re-proposed on every screen, and several are already in the map. Two LABELS say so — nothing is
// auto-confirmed, no severity changes:
//   * alreadyMapped — the map has an entry under, or whose figma.key is, one of the name's instance keys /
//     set keys (the screen's own keys: an entry under the catalog key alone resolves no re-keyed instance);
//   * sharedWith    — how many OTHER exported screens use the same component (by instance or set key);
//                     absent when the export's other screens are unknown (unexported ones never count).
// Order: to confirm first — shared before screen-only, most-shared first — then the already-mapped ones.
function labelProposals(rekey: MatchResult, visible: ReturnType<typeof visibleInstances>, map: CodeConnectMap | null, siblings: (() => CrossCheckScreen[]) | null): ComponentProposal[] {
  const mapKeys = new Set<string>();
  for (const [k, e] of Object.entries((map && map.components) || {})) {
    mapKeys.add(k);
    if (e && e.figma && e.figma.key) mapKeys.add(e.figma.key);
  }
  // every key and set key the screen's instances of a name carry (proposal.instanceKeys has one per instance)
  const keysOf = new Map<string, Set<string>>();
  for (const i of visible) {
    const ks = getOrInit(keysOf, i.name, () => new Set<string>());
    if (i.key) ks.add(i.key);
    if (i.setKey) ks.add(i.setKey);
  }
  const others = rekey.proposals.length && siblings ? siblings().map((s) => {
    const ks = new Set<string>();
    for (const i of visibleInstances(s.doc, s.label)) { if (i.key) ks.add(i.key); if (i.setKey) ks.add(i.setKey); }
    return ks;
  }) : null;
  const out = rekey.proposals.map((r): ComponentProposal => {
    const keys = keysOf.get(r.name) || new Set<string>(r.instanceKeys);
    // the screen's OWN keys only: a map entry under the catalog key (a map-bootstrap stub) resolves no re-keyed instance
    const mapped = [...keys].some((k) => mapKeys.has(k));
    return {
      name: r.name, instances: r.instances, screens: r.screens, instanceKeys: r.instanceKeys, remote: r.remote,
      catalog: r.match, ...ifDefined("evidence", r.evidence), tie: r.tie || null, alternatives: r.alternatives, reasons: r.reasons, confirmed: false,
      ...(mapped ? { alreadyMapped: true as const } : {}),
      ...ifDefined("sharedWith", others ? others.filter((o) => [...keys].some((k) => o.has(k))).length : undefined),
    };
  });
  const rank = (p: ComponentProposal): number => (p.alreadyMapped ? 2 : (p.sharedWith || 0) > 0 ? 0 : 1);
  return out.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || (b.p.sharedWith || 0) - (a.p.sharedWith || 0) || a.i - b.i).map((x) => x.p);
}

// ---------------------------------------------------------------- contrast (WCAG 2.2: color.ts)
// WCAG AA for body text. Large text is 3:1, but the export does not reliably say which is which and
// over-reporting a heading is far cheaper than missing an unreadable nav label.
const MIN_CONTRAST = 4.5;

/** Whether something that draws nothing in the mode drawn does so in every mode: nothing a variable decides hides it, or every
 *  value of that variable is known and hides it. */
function staysHidden(vars: ReturnType<typeof variableResolver>): { alwaysHides: (bound: unknown, hides: (v: Variable, mode: string) => boolean) => boolean; staysFaded: (n: IrNode) => boolean } {
  const alwaysHides = (bound: unknown, hides: (v: Variable, mode: string) => boolean): boolean => {
    const v = typeof bound === "string" ? vars.target(bound) : null, own = Object.keys(v?.values ?? {});
    return bound === undefined || (v !== null && !v.extensions && own.length > 0 && own.every((mode) => hides(v, mode)));
  };
  const staysFaded = (n: IrNode): boolean => layerOpacity(n) <= 0 && alwaysHides(n.tokens?.opacity, (v, mode) => (vars.number(v, { mode, fallback: "none" }) ?? 1) <= 0);
  return { alwaysHides, staysFaded };
}

function contrastPerMode(screens: CrossCheckScreen[], variables: TokensDoc | null, tokens: TokensDoc | null, push: Push, resolvedModes: Map<string, Set<string>>): void {
  if (![variables, tokens].some((d) => (d && d.variables || []).length)) return;
  // variable-resolve.ts, the screen's own library first (it is what the screen binds). fallback "none": a variable
  // that has several modes and none of them is this one says nothing — do not guess (its only mode stands in for any).
  const vars = variableResolver([variables, tokens]);
  const resolve = (name: string, mode: string): Rgba | null => vars.colour(vars.target(name), { mode, fallback: "none" });

  // Which modes to check: every mode of every collection that actually defines one of the tokens in
  // play. Names are per-collection, so this is a union of names, not a cross-product.
  const modes = new Set<string>(), everyMode = new Set<string>();
  const allColls: VariableCollection[] = ((tokens && tokens.collections) || []).concat((variables && variables.collections) || []);
  for (const c of allColls) {
    for (const m of (c && c.modes) || []) { modes.add(m); everyMode.add(m); }
  }
  // Skip the modes the export was actually RENDERED in. Those already have a contrast check that is
  // strictly better — audit.ts measures the real composited colours, where this one can only judge a
  // backdrop some token names. This check exists for the modes NOBODY HAS SEEN, and saying so is most of its value.
  const rendered = new Set<string>();
  for (const set of (resolvedModes || new Map<string, Set<string>>()).values()) for (const m of set) rendered.add(m);
  for (const m of rendered) modes.delete(m);
  if (!modes.size) return; // every mode of this system was exported — nothing is being derived
  if (!rendered.size) return; // nothing was resolved at all: no basis for calling any mode "derived"

  // A text that draws nothing is no pair, unless a variable is what hides it: in a mode nobody drew it may show. So one
  // that a variable hides is left out only when that variable's every value is known and hides it (staysHidden).
  const { alwaysHides, staysFaded } = staysHidden(vars);
  const staysBlank = (n: IrNode): boolean => alwaysHides(n.tokens?.characters, (v, mode) => { const x = v.values?.[mode]; return typeof x === "string" && !x.trim(); });
  const clearsText = (name: string, drawnIn: Record<string, string>): boolean =>
    vars.colour(vars.target(name), { byCollection: drawnIn, fallback: "default" })?.a === 0 || [...everyMode].some((m) => resolve(name, m)?.a === 0);

  // "fg|bg" -> the pair, the strictest ratio a text of it needs, and whether a text of it shows in the mode drawn
  const pairs = new Map<string, { fg: string; bg: string; nodes: string[]; sample: string; required: number; drawn: boolean }>();
  for (const s of screens) {
    for (const root of screenRoots(s.doc)) {
      walkVisible(root, (n, ctx) => {
        const bgToken = ctx.backdrop.token;
        if (n.type !== "TEXT" || !bgToken) return;
        const unseen = unseenText(n);
        if ((unseen === "blank" && staysBlank(n)) || staysFaded(n) || ctx.ancestors.some((a) => staysFaded(a.node))) return;
        const own = (n.tokens && (n.tokens.fills || n.tokens.textRangeFills)) ||
          ((n.fills || []).map((f) => f && f.tokens && f.tokens.color).find(Boolean));
        // the root's modes, under the ones pinned on the layers down to the text
        const drawnIn = [...ctx.ancestors.map((a) => a.node), n].reduce<Record<string, string>>((m, l) => ({ ...m, ...l.variableModes }), root.resolvedModes || {});
        for (const { fg, font } of runTokens(n) ?? [{ fg: own, font: undefined }]) {
          if (!fg || typeof fg !== "string" || (unseen === "clear" && !clearsText(fg, drawnIn))) continue;
          const pair = getOrInit(pairs, fg + "|" + bgToken, () => ({ fg, bg: bgToken, nodes: [], sample: n.name, required: 0, drawn: false }));
          pair.drawn ||= unseen === null;
          pair.required = Math.max(pair.required, isLargeText(font) ? NON_TEXT_CONTRAST : MIN_CONTRAST); // (a whole text: 4.5 at any size)
          if (pair.nodes.length < 4 && !pair.nodes.includes(n.id)) pair.nodes.push(n.id);
        }
      });
    }
  }
  if (!pairs.size) return;

  const failures: ContrastFailure[] = [];
  for (const p of pairs.values()) {
    for (const mode of modes) {
      const fg = resolve(p.fg, mode);
      const bg = resolve(p.bg, mode);
      if (!fg || !bg) continue; // this pair is not defined in this mode — say nothing rather than guess
      if (fg.a <= 0 && !p.drawn) continue; // it shows neither here nor in the mode drawn
      // A translucent text colour (alpha < 1, e.g. a composed colour) renders as a MIX with its
      // background, and WCAG 2.2's contrast ratio is defined on what renders
      // (https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio): composite it over the background first
      // (color.ts compositeOver — the conventional reading). An opaque fg is used as is, so opaque
      // pairs compute exactly what they did before.
      const r = contrastRatio(fg.a < 1 ? compositeOver(fg, bg) : fg, bg);
      if (r >= p.required) continue;
      failures.push({ mode, fg: p.fg, bg: p.bg, ratio: Number(r.toFixed(2)), nodes: p.nodes, sample: p.sample });
    }
  }
  if (!failures.length) return;

  // Grouped by mode, because the actionable unit is "Light is broken", not thirty separate rows.
  const byMode = new Map<string, ContrastFailure[]>();
  for (const f of failures) {
    getOrInit(byMode, f.mode, () => []).push(f);
  }
  for (const [mode, list] of byMode) {
    push(
      "warning",
      "derived-mode-contrast",
      `in mode '${mode}', ${list.length} text/background token pair(s) fall below WCAG AA (${MIN_CONTRAST}:1): ` +
        list.slice(0, 4).map((f) => `'${f.fg}' on '${f.bg}' = ${f.ratio}:1 (e.g. ${f.sample})`).join("; ") +
        (list.length > 4 ? ", …" : "") +
        `. No frame was exported in '${mode}', so this mode is DERIVED from variable values and nobody has ever seen it rendered — ` +
        `the derivation is mechanically correct and visually broken. Export a '${mode}' frame, or get the designer to say ` +
        `which token each of these should use there. Do not invent an override and call it done.`,
      { mode, pairs: list, confirm: `Mode '${mode}' was never drawn and ${list.length} derived text/background pair(s) in it fail contrast — ship '${mode}' as derived, or will the designer supply it?` }
    );
  }
}

// The colour token a node's fill is bound to (the node-level binding, else the first bound fill paint).
function fillToken(n: IrNode): string | null {
  const own = (n.tokens && n.tokens.fills) || ((n.fills || []).map((f) => f && f.tokens && f.tokens.color).find(Boolean));
  return own && typeof own === "string" ? own : null;
}
// A text node's colour token: its fill binding, a uniform run binding, or the text-level one.
function textToken(n: IrNode): string | null {
  const t = n.tokens || {}, tt = n.textTokens || {};
  for (const x of [t.fills, t.textRangeFills, fillToken(n), tt.fills]) if (typeof x === "string" && x) return x;
  return null;
}
// The parts of a text that looks painted one way, when its layer's one token does not say what they show: they use different
// variables (equal in the mode drawn, not in every other), or the layer's token is hidden under other paint. null: it does.
function alikeParts(n: IrNode): DrawnRun[] | null {
  const runs: TextRun[] = Array.isArray(n.runs) && n.runs.length ? n.runs : [{ text: n.text ?? "", font: n.font ?? {}, ...ifDefined("fills", n.fills) }];
  const parts = drawnRuns({ ...n, runs });
  const [first, ...others] = new Set(parts.map((r) => r.token));
  const own = textToken(n);
  if (first === undefined || (!others.length && first === own)) return null;
  if (others.length || first !== null) return parts;
  // no part shows a variable of its own: the layer's is dropped only when opaque solids cover it, or only spaces
  // have it, wherever a part names it
  const covered = new Set<unknown>(), showing = new Set<unknown>();
  for (const r of runs) {
    const paints = (Array.isArray(r?.fills) ? r.fills : []).filter((p) => p && p.visible !== false && p.opacity !== 0);
    const top = paints.findLastIndex((p) => p.type === "solid" && !p.blend && (parseHex(p.color)?.a ?? 0) >= 1);
    const shows = drawnRuns({ ...n, runs: [r] }).length > 0; // (a part of spaces shows none of its own)
    if (!shows) for (const t of [r?.tokens?.fills].flat()) covered.add(t);
    paints.forEach((p, i) => { for (const t of paintTokens(p)) (i < top || !shows ? covered : showing).add(t); });
  }
  return covered.has(own) && !showing.has(own) ? parts : null;
}
// The variables one paint names: its colour's, or its gradient stops'.
function paintTokens(p: Paint): unknown[] {
  return [p.tokens?.color, ...(p.type === "gradient" && Array.isArray(p.stops) ? p.stops : []).map((s) => s?.tokens?.color)].flat();
}
// The colour token of each part of a text, with the font it is drawn in; null on any other node, and on a text its layer's own
// token speaks for. A part painted with more than one solid has no one token, and a part with none is not a token pair:
// neither is listed.
function runTokens(n: IrNode): Array<{ fg: string; font: FontSpec }> | null {
  const runs = n.type === "TEXT" ? colouredRuns(n) ?? alikeParts(n) : null;
  // (smallest text first: a pair is reported once, with the ratio its first text needs)
  return runs && runs.toSorted((a, b) => Number(isLargeText(a.font)) - Number(isLargeText(b.font))).flatMap((r) => (r.token !== null ? [{ fg: r.token, font: r.font }] : []));
}
// The font to judge a text by when its layer's token speaks for all of it: that of its part that needs the most contrast, as
// in the audit. Spaces and transparent parts do not count, nor does a part whose paint the export does not state, beside one it does.
function strictestFont(n: IrNode): FontSpec | undefined {
  const shown = drawnRuns(n), stated = shown.filter((r) => r.key !== "");
  const among = stated.length ? stated : shown;
  return (among.find((r) => !isLargeText(r.font)) ?? among[0])?.font ?? n.font;
}
// ---- a border, as it shows
/** The width of a layer's border, its widest side's; null when it states none. */
const strokeWidth = (n: IrNode): number | null => {
  const sides = [n.strokes?.weight, ...Object.values(n.strokes?.weights || {})].filter((x): x is number => typeof x === "number");
  return sides.length ? Math.max(...sides) : null;
};
const clearHex = (c: string): boolean => parseHex(c)?.a === 0;
/** The paints of a layer's border that show, bottom first (the topmost opaque colour covers what is under it): a colour, or null
 *  for one that is no solid. */
function shownStrokes(n: IrNode): Array<string | null> {
  const colours = [...(n.strokes?.colors ?? [])], others = [...(n.strokes?.paints ?? [])], out: Array<string | null> = [];
  for (const kind of n.strokes?.order ?? [...colours.map(() => "color"), ...others.map(() => "paint")]) {
    if (kind === "color") { const c = colours.shift(); if (c === undefined || clearHex(c)) continue; if ((parseHex(c)?.a ?? 0) >= 1) out.length = 0; out.push(c); }
    else { const p = others.shift(); if (p && !isClear(p)) out.push(null); }
  }
  return out;
}
/** A variable the layer names and none of its paints show, in `value` as it resolves there: the export leaves out a paint that is
 *  switched off, and keeps its variable's name on the layer. Not said where a paint is no solid, or a value is unknown. */
const switchedOff = (colours: readonly string[], others: readonly unknown[], value: Rgba | null): boolean =>
  value !== null && colours.length > 0 && !others.length && colours.every((c) => { const x = parseHex(c); return !!x && Math.max(Math.abs(x.r - value.r), Math.abs(x.g - value.g), Math.abs(x.b - value.b)) > 2; });
/** Does a layer state what its border is painted with? */
const strokeStated = (n: IrNode): boolean => (n.strokes?.colors ?? []).length + (n.strokes?.paints ?? []).length > 0;
/** Of the solid colours of a layer's border, the ones the variable gave, by its value in the mode drawn (the export names a
 *  border's variables on the layer, not on each paint). */
const coloursOf = (n: IrNode, value: Rgba | null): string[] =>
  (value ? (n.strokes?.colors ?? []).filter((c) => { const x = parseHex(c); return !!x && x.r === value.r && x.g === value.g && x.b === value.b; }) : []);
/** The variable of the border a layer shows; null when it shows none, or one no single variable gives: the paint on top is
 *  raw, or several show. A variable whose value matches none of the colours counts when it is the only one named. */
function strokeToken(n: IrNode, resolve: (name: string) => Rgba | null): string | null {
  const names = [...new Set([n.tokens?.strokes].flat())].filter((x): x is string => typeof x === "string" && x !== ""), only = names.length === 1 ? names[0] ?? null : null;
  if (!names.length || !((strokeWidth(n) ?? 0) > 0)) return null;
  const stack = shownStrokes(n);
  if (!stack.length) return strokeStated(n) ? null : only;
  if ((n.strokes?.colors ?? []).length + (n.strokes?.paints ?? []).length < 2) return only !== null && switchedOff(n.strokes?.colors ?? [], n.strokes?.paints ?? [], resolve(only)) ? null : only;
  const [shown] = stack;
  const given = names.filter((x) => coloursOf(n, resolve(x)).some((c) => stack.includes(c)));
  if (stack.length === 1 && shown !== null && given.length) return given[0] ?? null;
  return only !== null && (given.length > 0 || !coloursOf(n, resolve(only)).length) ? only : null;
}

/** The paints of a stack (bottom first) that show: not fully transparent, nor under an opaque solid. */
function seenPaints(paints: readonly Paint[]): Set<Paint> {
  const top = paints.findLastIndex((p) => p.type === "solid" && !p.blend && !isClear(p) && (parseHex(p.color)?.a ?? 0) >= 1);
  return new Set(paints.filter((p, i) => i >= top && !isClear(p)));
}

// Every COLOUR binding on a node that shows, for the mixed-mode check: fill / stroke keys of `tokens`, bound fill paints, text
// fills (whole or per run, a run's gradient stops too). Not a paint that is fully transparent or under an opaque one, a border
// without a width, or a text (or a part of one) that is only spaces. `unhides`: this variable is itself what makes a paint transparent, and shows it in
// another mode, so which mode it is in still counts.
function colourBindings(n: IrNode, resolve: (name: string) => Rgba | null, unhides: (name: string) => boolean, staysBlank: (n: IrNode) => boolean, noBorder: (n: IrNode) => boolean, statesPaints: boolean): string[] {
  const out: string[] = [];
  const add = (x: unknown): void => { for (const s of Array.isArray(x) ? x : [x]) if (typeof s === "string" && s && !out.includes(s)) out.push(s); };
  const addClear = (x: unknown): void => add([x].flat().filter((s) => typeof s === "string" && unhides(s)));
  const text = n.type === "TEXT", unseen = text ? unseenText(n) : null;
  if (unseen === "blank" && staysBlank(n)) return out;
  const fills = (Array.isArray(n.fills) ? n.fills : []).filter(Boolean);
  const seen = seenPaints(fills), stack = shownStrokes(n);
  // the names only the fills that do not show have
  const shown = new Set([...seen].flatMap(paintTokens)), others = new Set(fills.filter((f) => !seen.has(f)).flatMap(paintTokens));
  const faded = (name: string): boolean => unseen === "clear" || (!text && fills.length > 0 && !seen.size) || (others.has(name) && !shown.has(name));
  for (const [k, v] of Object.entries(n.tokens || {})) {
    if (/^stroke\w*Weight$/.test(k)) continue;
    if (/stroke/i.test(k) && !noBorder(n)) for (const name of [v].flat()) {
      const of = coloursOf(n, resolve(name));
      ((strokeStated(n) && !stack.length) || (of.length > 0 && !of.some((c) => stack.includes(c))) || switchedOff(n.strokes?.colors ?? [], n.strokes?.paints ?? [], resolve(name)) ? addClear : add)(name);
    }
    else if (/fill/i.test(k) && (text || fills.length > 0 || !statesPaints)) for (const name of [v].flat()) (faded(name) || (!text && !others.has(name) && !shown.has(name) && switchedOff(fills.flatMap((f) => (f.type === "solid" ? [f.color] : [])), fills.filter((f) => f.type !== "solid"), resolve(name))) ? addClear : add)(name);
  }
  for (const f of fills) (unseen === "clear" || !seen.has(f) ? addClear : add)(f.tokens?.color);
  (unseen === "clear" ? addClear : add)((n.textTokens || {}).fills);
  for (const r of Array.isArray(n.runs) ? n.runs : []) {
    if (!r) continue;
    const why = unseenText({ ...n, text: r.text, runs: [r] });
    if (why === "blank") continue;
    (why === "clear" ? addClear : add)(r.tokens?.fills);
    const paints = (Array.isArray(r.fills) ? r.fills : []).filter(Boolean), on = seenPaints(paints);
    for (const p of paints) (on.has(p) ? add : addClear)(paintTokens(p));
  }
  return out;
}

// ---------------------------------------------------------------- mixed-mode colour bindings
// Per screen root: each visible colour binding's variable -> its collection (the screen's own .vars.json,
// else the merged variables.json, else the design system's tokens). Only multi-mode collections the root
// resolves (resolvedModes) count. They are grouped by shared mode vocabulary (a collection joins a group
// when it declares a mode name some member declares); in each group the majority mode is the one with the most
// bindings, and a collection bound in another mode is a mix only when it ALSO declares the majority mode
// (Dark/Light). A breakpoint collection on Desktop beside a theme on Dark is not a mix, a Brand 1/Brand 2
// collection never outvotes a theme, and a collection the screen resolves but binds nothing from is not counted
// (every collection in the file is in resolvedModes). One warning per mixed group; `bindings` rows carry at
// most 20 tokens and 8 nodes each.
/** One bound colour collection on one screen root: the mode it resolves in and what binds it. */
interface ModeUse { coll: VariableCollection; mode: string; count: number; tokens: string[]; nodes: string[]; samples: string[] }
/** Whether what a layer binds shows: `binds`, for one of its bindings (tokenBindings), `words`, for its text, `colours`, the colour variables that do. */
interface Seen { colours: string[]; words: boolean; binds: (field: string, name: string) => boolean;
  /** …it does not show because of this variable's own value */ hides: (field: string, name: string) => boolean }
/** Reads what shows on a screen's layers. What a variable hides only in the mode drawn counts as shown. */
function seenReader(s: CrossCheckScreen, variables: TokensDoc | null, tokens: TokensDoc | null): (n: IrNode, ancestors: readonly { node: IrNode }[], modes: Record<string, string> | undefined) => Seen {
  const vars = variableResolver([s.vars || null, variables, tokens]), { alwaysHides, staysFaded } = staysHidden(vars);
  const staysBlank = (n: IrNode): boolean => alwaysHides(n.tokens?.characters, (v, mode) => { const x = v.values?.[mode]; return typeof x === "string" && !x.trim(); });
  const everyMode = [...new Set([s.vars, variables, tokens].flatMap((d) => (d?.collections ?? []).flatMap((c) => c.modes || [])))];
  // An export names a paint's variable on the paint too: a layer that has one on itself only has its fill switched off. (Not in
  // an export that never does.)
  let statesPaints = false;
  for (const root of screenRoots(s.doc)) walkVisible(root, (n) => { statesPaints ||= (Array.isArray(n.fills) ? n.fills : []).some((p) => p?.tokens?.color !== undefined); });
  return (n, ancestors, modes) => {
    // (the modes pinned on the layers down to this one)
    const byCollection = [...ancestors.map((a) => a.node), n].reduce<Record<string, string>>((m, l) => (l.variableModes ? { ...m, ...l.variableModes } : m), modes || {});
    const resolve = (name: string): Rgba | null => vars.colour(vars.target(name), { byCollection, fallback: "default" });
    const unhides = (name: string): boolean => resolve(name)?.a === 0 && everyMode.some((mode) => (vars.colour(vars.target(name), { mode, fallback: "none" })?.a ?? 0) > 0);
    // no border: none of a width, or none the export states (it leaves out one without a width, or whose paints are switched off)
    const noBorder = (l: IrNode): boolean => {
      if (l.strokes && strokeWidth(l) !== 0) return false;
      const widths = Object.entries(l.tokens ?? {}).flatMap(([k, v]) => (/^stroke\w*Weight$/.test(k) ? [v].flat() : []));
      return !widths.some((w) => (vars.number(vars.target(w), { byCollection, fallback: "default" }) ?? 0) <= 0 && !alwaysHides(w, (v, mode) => (vars.number(v, { mode, fallback: "none" }) ?? 1) <= 0));
    };
    const faded = staysFaded(n) || ancestors.some((a) => staysFaded(a.node));
    const colours = faded ? [] : colourBindings(n, resolve, unhides, staysBlank, noBorder, statesPaints), shown = new Set<unknown>(colours);
    const unseen = n.type === "TEXT" ? unseenText(n) : null;
    if (!faded && unseen !== "clear") for (const p of [...seenPaints((Array.isArray(n.fills) ? n.fills : []).filter(Boolean)), ...(noBorder(n) ? [] : (n.strokes?.paints ?? []).filter((x) => x && !isClear(x)))]) for (const t of [...paintTokens(p), ...Object.values(p.tokens ?? {}).flat()]) shown.add(t);
    const border = !faded && !noBorder(n) && (shownStrokes(n).length > 0 || !strokeStated(n) || [n.tokens?.strokes].flat().some((x) => shown.has(x)));
    const effects = new Set<unknown>(faded ? [] : (n.effects ?? []).filter(Boolean).flatMap((e) => { const of = Object.values(e.tokens ?? {}).flat(); return "color" in e && typeof e.color === "string" && clearHex(e.color) && !of.some((x) => typeof x === "string" && unhides(x)) ? [] : of; }));
    return {
      colours, words: !faded && !(unseen === "blank" && staysBlank(n)) && !(unseen === "clear" && !colours.length),
      binds: (field, name) => (/^(fills|strokes|textRangeFills)$/.test(field) ? shown.has(name) : field === "effects" ? effects.has(name) : /^stroke\w*Weight$/.test(field) ? border || n.strokesInLayout === true || (!faded && (!n.strokes || strokeWidth(n) === 0) && !noBorder(n)) : true),
      hides: (field, name) => !faded && (/^(fills|strokes|textRangeFills|effects)$/.test(field) ? resolve(name)?.a === 0 : /^stroke\w*Weight$/.test(field) && (vars.number(vars.target(name), { byCollection, fallback: "default" }) ?? 1) <= 0),
    };
  };
}
function mixedModeBindings(screens: CrossCheckScreen[], variables: TokensDoc | null, tokens: TokensDoc | null, push: Push): void {
  for (const s of screens) {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    const defs = new Map<string, Variable>();
    for (const doc of [tokens, variables, s.vars || null]) for (const v of (doc && doc.variables) || []) if (v.name) defs.set(v.name, v);
    const colls: VariableCollection[] = [...((s.vars && s.vars.collections) || []), ...((variables && variables.collections) || []), ...((tokens && tokens.collections) || [])];
    // Same-named collections exist (a one-mode and a three-mode `Spacing`): the row's `collectionKey` picks one
    // when both sides carry a key; else the one declaring every mode the variable has values for.
    const collOf = (v: Variable): VariableCollection | undefined => {
      const keyed = v.collectionKey ? colls.find((c) => c.key === v.collectionKey && Array.isArray(c.modes)) : undefined;
      if (keyed) return keyed;
      const named = colls.filter((c) => c.name === v.collection && Array.isArray(c.modes));
      const modes = Object.keys(v.values || {});
      return named.find((c) => modes.every((m) => c.modes.includes(m))) ?? named[0];
    };
    const seen = seenReader(s, variables, tokens);
    for (const root of screenRoots(s.doc)) {
      const rm = root.resolvedModes;
      if (!rm) continue;
      const use = new Map<string, ModeUse>();
      walkVisible(root, (n, ctx) => {
        for (const name of seen(n, ctx.ancestors, rm).colours) {
          const v = defs.get(name);
          if (!v || v.type !== "COLOR") continue;
          const c = collOf(v);
          const mode = c ? modeFor(rm, c.name, c.key) : undefined;
          if (!c || c.modes.length < 2 || mode === undefined) continue;
          const u = getOrInit(use, c.key ?? c.name, () => ({ coll: c, mode, count: 0, tokens: [], nodes: [], samples: [] }));
          u.count++;
          if (!u.tokens.includes(name) && u.tokens.length < 20) u.tokens.push(name);
          if (!u.nodes.includes(n.id) && u.nodes.length < 8) u.nodes.push(n.id);
          if (u.samples.length < 3) u.samples.push(`'${name}' on '${n.name}'`);
        }
      });
      // The majority is chosen per group of collections that share a mode vocabulary (connected by "declares a
      // mode name of the other"): a Brand 1 / Brand 2 collection never outvotes Theme=Dark vs Kit=Light.
      const groups: ModeUse[][] = [];
      for (const u of use.values()) {
        const joined = groups.filter((g) => g.some((o) => o.coll.modes.some((m) => u.coll.modes.includes(m))));
        const merged = [...joined.flat(), u];
        for (const g of joined) groups.splice(groups.indexOf(g), 1);
        groups.push(merged);
      }
      for (const group of groups) {
        const perMode = new Map<string, number>();
        for (const u of group) perMode.set(u.mode, (perMode.get(u.mode) || 0) + u.count);
        if (perMode.size < 2) continue;
        const [major] = [...perMode].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
        if (major === undefined) continue;
        const majority = group.filter((u) => u.mode === major);
        const minority = group.filter((u) => u.mode !== major && u.coll.modes.includes(major));
        const first = minority[0];
        if (!first) continue;
        const names = (list: typeof minority): string => list.map((u) => `'${u.coll.name}'`).join(", ");
        const minModes = [...new Set(minority.map((u) => `'${u.mode}'`))].join("/");
        push(
          "warning",
          "mixed-mode-bindings",
          `'${label}' renders ${names(majority)} in '${major}' (×${perMode.get(major)} bindings) but ` +
            minority.map((u) => `'${u.coll.name}' in '${u.mode}' (×${u.count}: ${u.samples.join(", ")}${u.count > u.samples.length ? " …" : ""})`).join(", ") +
            ` — ${minority.length > 1 ? "tokens from these collections show their" : `a token from '${first.coll.name}' shows its`} ${minModes} value in a '${major}' screen. ` +
            `Pin ${names(minority)} to '${major}' in Figma (the frame's variable mode), or alias these tokens under a role name in code — a theme built from one mode per collection gives them their '${major}' value, which nobody drew.`,
          {
            ...ifDefined("nodeId", first.nodes[0]), // the first node binding a minority-mode token
            bindings: [...majority, ...minority].map((u) => ({ collection: u.coll.name, mode: u.mode, tokens: u.tokens, nodes: u.nodes })),
            confirm: `'${label}' binds ${minority.reduce((k, u) => k + u.count, 0)} colour token(s) from ${names(minority)} in ${minModes} while the rest of the screen is '${major}' — intended, or should they follow '${major}'? Until confirmed, build what was drawn (the ${minModes} values).`,
          }
        );
      }
    }
  }
}

// ---------------------------------------------------------------- token pairs in the RENDERED modes
// contrastPerMode covers the modes nobody drew; this covers the ones that WERE drawn, deduplicated over the
// run — the same input-border token on the same field background fails on every screen that has a form,
// and the designer is asked once per pair, not once per screen. Per screen root, each token resolves in the
// mode the root renders its collection in (resolvedModes; else the collection's exported default; a
// one-mode variable's only value). Pairs:
//   * text: the text's colour token on the token-bound background around it — 4.5:1, 3:1 for large text
//     (≥ 24px, or ≥ 18.66px bold — WCAG 2.2's 18pt / 14pt bold). A text in several sizes goes by its strictest part,
//     and one that draws nothing (only spaces, fully transparent, in a layer at opacity 0) is no pair;
//   * non-text (WCAG 1.4.11): a CONTROL's stroke token (the audit's non-text-contrast name rule —
//     the layer or its nearest 3 ancestors named an input / select / toggle; a badge's border is decoration)
//     against the background ABOVE the control's outermost layer — the colour outside the control, never its
//     own fill, even when the fill is on the instance and the border on an inner frame — at 3:1; skipped when
//     what the control paints inside already contrasts 3:1 with that background (the fill draws the boundary).
// The background is visible-tree.ts's backdrop — the audit's: the ancestors and the earlier siblings stacked under
// the node. It is known only while every fill between it and the node is a token-bound opaque solid: a
// gradient / image / raw or translucent fill in between makes it unknown and the pair is not judged (the
// audit's contrast-manual / low-contrast cover it). Disabled variants (control-kind.ts isDisabledLayer, and
// everything inside them) are exempt under both SCs. LINE nodes (dividers) are not checked, nor is a border that draws nothing
// (fully transparent, no width, in a layer at opacity 0).
const LARGE_TEXT_PX = 24, LARGE_BOLD_TEXT_PX = 18.66, NON_TEXT_CONTRAST = 3;
function isLargeText(f: FontSpec | undefined): boolean {
  const size = f && typeof f.size === "number" ? f.size : 0;
  const bold = !!f && (typeof f.weightValue === "number" ? f.weightValue >= 700 : /(^|\s)(extra\s*)?(bold|black|heavy)/i.test(f.weight || "") && !/semi|demi/i.test(f.weight || ""));
  return size >= LARGE_TEXT_PX || (size >= LARGE_BOLD_TEXT_PX && bold);
}
// The audit's rule (control-kind.ts) — "State=Disabled", "Disabled=True", a BOOLEAN `Disabled` prop.
const isDisabledVariant = (n: IrNode): boolean => n.type === "INSTANCE" && isDisabledLayer(n);
function contrastRendered(screens: CrossCheckScreen[], variables: TokensDoc | null, tokens: TokensDoc | null, push: Push): void {
  const rows = new Map<string, TokenPairRow>();
  for (const s of screens) {
    const label = s.label || screenExportOf(s.doc)?.screen || "screen";
    const docs = [s.vars || null, variables, tokens]; // the screen's own variables first: they are what it binds
    if (!docs.some((d) => (d && d.variables || []).length)) continue;
    const vars = variableResolver(docs);
    for (const root of screenRoots(s.doc)) {
      // The mode a variable renders in on this root (variable-resolve.ts): the root's resolvedModes, else its
      // collection's default (by collectionKey when it carries one — resolvedModes is keyed by name only, so it
      // cannot tell same-named collections apart); fallback "default": never an arbitrary first mode.
      const req = { byCollection: root.resolvedModes || {}, fallback: "default" as const };
      const resolve = (name: string): Rgba | null => vars.colour(vars.target(name), req);
      // the mode label a row is keyed by: the modes of the pair's multi-mode variables
      const modeLabel = (...names: string[]): string => {
        const ms: string[] = [];
        for (const nm of names) {
          const v = vars.target(nm);
          const m = v && Object.keys(v.values || {}).length > 1 ? vars.modeOf(v, req) : undefined;
          if (m !== undefined && !ms.includes(m)) ms.push(m);
        }
        return ms.join("/") || "single mode";
      };
      const check = (kind: TokenPairRow["kind"], fgTok: string, bgTok: string, required: number, nodeId: string): void => {
        const fg = resolve(fgTok), bg = resolve(bgTok);
        if (!fg || !bg) return; // not defined in the rendered mode — say nothing rather than guess
        if (kind === "non-text" && fg.a <= 0) return; // a fully transparent border paints nothing to measure
        const r = contrastRatio(fg.a < 1 ? compositeOver(fg, bg) : fg, bg);
        if (r >= required) return;
        const mode = modeLabel(fgTok, bgTok);
        const row = getOrInit(rows, [kind, fgTok, bgTok, mode].join("\u0000"), () => ({ kind, fg: fgTok, bg: bgTok, mode, ratio: Number(r.toFixed(2)), required, screens: [], nodes: [] }));
        if (!row.screens.includes(label)) row.screens.push(label);
        if (row.nodes.length < 4 && !row.nodes.includes(nodeId)) row.nodes.push(nodeId);
      };
      // visible-tree.ts: `ctx.backdrop.token` is the backdrop token around n (null = unknown), the ancestors' frames carry theirs.
      walkVisible(root, (n, ctx) => {
        if (isDisabledVariant(n) || ctx.ancestors.some((a) => isDisabledVariant(a.node))) return;
        // what draws nothing is no pair, as in the audit: a layer at opacity 0, or in one, and a text of spaces or without a colour
        if (layerOpacity(n) <= 0 || ctx.ancestors.some((a) => layerOpacity(a.node) <= 0)) return;
        const above = ctx.backdrop.token;
        if (n.type === "TEXT") {
          if (unseenText(n) !== null) return;
          for (const { fg, font } of runTokens(n) ?? [{ fg: textToken(n), font: strictestFont(n) }])
            if (fg && above) check("text", fg, above, isLargeText(font) ? NON_TEXT_CONTRAST : MIN_CONTRAST, n.id);
        } else if (n.type !== "LINE") {
          // (the modes pinned on the layers down to this one say which paint a variable gave)
          const byCollection = [...ctx.ancestors.map((a) => a.node), n].reduce<Record<string, string>>((m, l) => (l.variableModes ? { ...m, ...l.variableModes } : m), req.byCollection);
          const st = strokeToken(n, (name) => vars.colour(vars.target(name), { byCollection, fallback: "default" }));
          // The colour outside the control is the backdrop under its OUTERMOST layer (the fill may sit on the
          // instance and the border on an inner frame); the fills from that layer down to n may draw the boundary.
          const frames = [...ctx.ancestors, { node: n, hidden: false, backdrop: ctx.backdrop, beneath: ctx.beneath }];
          const outer = st !== null ? outermostControl(frames.slice(-4).reverse().map((f) => f.node)) : -1;
          const inside = outer < 0 ? [] : frames.slice(frames.length - 1 - outer);
          const outside = inside[0]?.backdrop.token ?? null;
          const bg = outside ? resolve(outside) : null;
          if (st !== null && outside && bg) {
            // what the control paints inside, from its outermost layer down to n (and the siblings stacked under each
            // inner layer), over the backdrop — the rendered hex (the exported mode's value); a gradient / image in
            // there leaves the rescue unknown: no row
            const inner = paintedInside(bg, inside, resolve);
            const rescued = !!inner && contrastRatio(inner.color, bg) >= NON_TEXT_CONTRAST;
            if (!rescued && !(inner && inner.complex)) check("non-text", st, outside, NON_TEXT_CONTRAST, n.id);
          }
        }
      });
    }
  }
  if (!rows.size) return;
  const list = [...rows.values()].sort((a, b) => b.screens.length - a.screens.length || a.ratio - b.ratio || a.fg.localeCompare(b.fg));
  push(
    "info",
    "token-pair-contrast",
    `${list.length} token pair(s) fail WCAG in the rendered mode(s) — ask the designer once per pair: ` +
      list.slice(0, 8).map((p) => `${p.kind === "text" ? "" : "stroke "}'${p.fg}' on '${p.bg}' (${p.mode}) ${p.ratio}:1 < ${p.required}:1 — ${p.screens.length} screen(s)`).join("; ") +
      (list.length > 8 ? `; … (${list.length} in all — see tokenPairs)` : "") +
      `. Token-level: the token-bound background (a gradient / image / raw or translucent fill in between is not judged), no compositing — the per-screen audit's low-contrast / non-text-contrast / contrast-manual measure what renders.`,
    { tokenPairs: list }
  );
}

function toMarkdown(res: CrossCheckReport): string {
  const L: string[] = [];
  L.push(`# Cross-file check — ${res.inputs.screens.join(", ") || "(no screens)"}`, "");
  L.push(
    `**${res.summary.blockers} blocker(s)**, ${res.summary.warnings} warning(s), ${res.summary.info} info. ` +
      `Every check here is a JOIN between the screen and the design system — none of it is visible from either file alone.`,
    ""
  );
  const c = res.coverage;
  if (c && c.distinct) {
    L.push("## Component coverage of THIS screen", "");
    L.push(`| | count |`, `|---|---|`);
    L.push(`| visible instances on the screen | ${c.instances} |`);
    L.push(`| **distinct components** (each lands in exactly one row below) | **${c.distinct}** |`);
    const b: Partial<Record<CoverageBucket, number>> = c.buckets || {};
    L.push(`| in **the component catalog** by key (verified) | ${b.localKey || 0} (${c.localPct}%) |`);
    L.push(`| in components.library.json by key (a shared third-party set) | ${b.libraryKey || 0} |`);
    if (c.rekey && c.rekey.rekeyed) L.push(`| same name **and** prop signature as a catalog entry — proposed, confirm below | ${b.proposed || 0} |`);
    L.push(`| exact name twin only (**unverified**) | ${b.nameOnly || 0} |`);
    L.push(`| name shared with several catalog entries — left unmatched | ${b.ambiguous || 0} |`);
    L.push(`| no match at all — new work | ${b.newWork || 0} |`);
    if (c.hiddenOnly) L.push(`| *(not counted: components used only on hidden layers — not built)* | ${c.hiddenOnly} |`);
    L.push("");
  }
  if (res.componentProposals && res.componentProposals.length) {
    L.push("## Proposed component matches — confirm before reuse", "");
    L.push("*Matched by name + prop signature because the keys were re-minted (a duplicated file or a re-published library).",
      "Nothing here is accepted until a person sets `\"confirmed\": true` on the entry in the JSON report.*", "");
    // Grouped by what a person has to do — confirm a shared one once, confirm a screen-only one, or
    // nothing (already mapped). Labels only; every row is still unconfirmed in the JSON.
    const all = res.componentProposals;
    const groups: Array<[string, ComponentProposal[]]> = [
      ["Shared with other exported screens — confirm once", all.filter((p) => !p.alreadyMapped && (p.sharedWith || 0) > 0)],
      [all.some((p) => p.sharedWith !== undefined) ? "This screen only" : "To confirm", all.filter((p) => !p.alreadyMapped && !((p.sharedWith || 0) > 0))],
      ["Already in the component map — nothing to confirm", all.filter((p) => p.alreadyMapped)],
    ];
    for (const [title, list] of groups) {
      if (!list.length) continue;
      L.push(`### ${title} (${list.length})`, "");
      L.push("| instance name | × | → catalog | id | page | evidence | shared with | why |", "|---|--:|---|---|---|---|--:|---|");
      for (const p of list) {
        // crossCheck builds every proposal from a ProposedMatchRow (match typed non-null), so no row is skipped
        const cat = p.catalog;
        if (!cat) continue;
        L.push(`| \`${p.name}\` | ${p.instances} | \`${cat.name}\` | ${cat.id} | ${cat.page || ""} | ${p.evidence}${p.tie ? ` (${p.tie})` : ""} | ${p.sharedWith === undefined ? "?" : `${p.sharedWith} other screen(s)`} | ${p.reasons.join("; ")} |`);
      }
      L.push("");
    }
    if (res.componentResidual && res.componentResidual.length) {
      const twin = new Set((c && c.entries ? c.entries : []).filter((e) => e.bucket === "libraryKey").map((e) => e.setName));
      const fresh = res.componentResidual.filter((r) => !twin.has(r.name)), known = res.componentResidual.filter((r) => twin.has(r.name));
      L.push(`**Not in the component catalog (${res.componentResidual.length}):** ` +
        (known.length ? `${known.length} are in components.library.json by key — third-party, see the table: ${known.map((r) => `\`${r.name}\``).join(", ")}. ` : "") +
        `${fresh.length} are new work${fresh.length ? ": " + fresh.map((r) => `\`${r.name}\``).join(", ") : ""}.`, "");
    }
  }
  for (const sev of ["blocker", "warning", "info"] as const) {
    const fs = res.findings.filter((f) => f.severity === sev);
    if (!fs.length) continue;
    L.push(`## ${sev === "blocker" ? "Blockers" : sev === "warning" ? "Warnings" : "Info"} (${fs.length})`, "");
    for (const f of fs) L.push(`- \`${f.code}\` ${f.message}`);
    L.push("");
  }
  // The run's failing token pairs, one row each — the question to ask the designer once.
  const pairs = res.findings.find((f) => f.code === "token-pair-contrast")?.tokenPairs || [];
  if (pairs.length) {
    L.push("## Token pairs below WCAG in the rendered modes — ask once per pair", "");
    L.push("| kind | foreground | background | mode | ratio | needs | screens | nodes |", "|---|---|---|---|--:|--:|---|---|");
    for (const p of pairs) {
      L.push(`| ${p.kind} | \`${p.fg}\` | \`${p.bg}\` | ${p.mode} | ${p.ratio}:1 | ${p.required}:1 | ${p.screens.length}: ${p.screens.slice(0, 4).join(", ")}${p.screens.length > 4 ? ", …" : ""} | ${p.nodes.join(", ")} |`);
    }
    L.push("");
  }
  if (res.notChecked.length) {
    L.push("## Not checked", "", "*These are gaps in the INPUT, not clean results:*", "");
    for (const n of res.notChecked) L.push(`- ${n}`);
    L.push("");
  }
  return L.join("\n") + "\n";
}

export { crossCheck, toMarkdown, ABSURD_NUMBER, WRONG_CATALOG_PCT };

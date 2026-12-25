// Variables (design tokens) + Figma style references. Resolves opaque ids/aliases to the
// human/agent-readable token names — the key win over the REST export.
import type {
  TokenMap, StyleRefs, ModeMap, Variable as IrVariable, VariableCollection as IrVariableCollection, VariableValue as IrVariableValue,
  VariableAlias as IrVariableAlias, VariableComposedColor as IrVariableComposedColor, VariableExtension as IrVariableExtension,
} from "../../bridge/src/doc-types.ts";
import { anyProp, isList, readOr, rgbaToHex, nonEmpty, putNonEmpty } from "./util";
import type { TextPaint } from "./text-paint";
import { run } from "./run";
import { isUnknownArray, ifDefined } from "../../bridge/src/json-util.ts";
import { sharedCollectionName } from "../../bridge/src/mode-names.ts";

// The one VARIABLE_ALIAS test. Takes `unknown` because it is fed from several untyped-at-runtime
// places (bound-variable maps, valuesByMode entries, nested per-property binding objects).
export function isVariableAlias(v: unknown): v is VariableAlias {
  return !!v && typeof v === "object" && "type" in v && v.type === "VARIABLE_ALIAS";
}

export async function resolveVar(alias: unknown): Promise<string | undefined> {
  if (!isVariableAlias(alias)) return undefined;
  return run().varName(alias.id); // e.g. "color/primary" — the semantic token name
}

// Resolve any Figma boundVariables map -> { field: tokenName } (the key win over REST).
// Works for a node's bindings AND the sub-object bindings on effects, paints, gradient stops,
// styled-text runs, and component properties (each carries its own boundVariables map).
// The shape shared by every per-type `boundVariables` map this is fed (node, paint, gradient stop,
// effect, style, text segment, component property). Node maps hold arrays for fills/strokes/effects/
// layoutGrids/text fields and a NESTED per-property object under `componentProperties`; the nested
// object is not an alias, so it resolves to nothing below — unchanged behaviour.
export type BoundVariableMap = {
  readonly [field: string]: VariableAlias | ReadonlyArray<VariableAlias> | { readonly [key: string]: VariableAlias } | undefined;
};

export async function resolveBoundMap(bound: BoundVariableMap | null | undefined): Promise<TokenMap | undefined> {
  if (!bound) return undefined;
  const out: TokenMap = {};
  for (const key of Object.keys(bound)) {
    const val = bound[key];
    if (Array.isArray(val)) {
      const names = (await Promise.all(val.map(resolveVar))).filter((x): x is string => !!x);
      const [first, ...rest] = names;
      if (first !== undefined) out[key] = rest.length ? names : first; // one name -> the string, several -> the list
    } else {
      const n = await resolveVar(val);
      if (n) out[key] = n;
    }
  }
  return nonEmpty(out);
}

// node.boundVariables -> { property: tokenName }
// `left`: what a text shows when its own paint is left over (text-paint.ts). The node then names a
// variable the text no longer shows, or only a part of it does, so `fills` names the shown paint's instead (none when the
// parts differ: each run has its own).
export async function boundTokens(node: SceneNode, left: TextPaint | null = null): Promise<TokenMap | undefined> {
  const out: TokenMap = (await resolveBoundMap(node.boundVariables)) || {};
  if (left) {
    const [first, ...rest] = isList(left.fills) ? [...(await paintTokens(left.fills.filter((p) => p.visible !== false)))] : [];
    if (first === undefined) delete out.fills;
    else out.fills = rest.length ? [first, ...rest] : first;
    if (out.textRangeFills !== undefined) { // only a variable some part is still bound to
      const drawn = await paintTokens(left.drawn), had = out.textRangeFills;
      const [one, ...more] = (Array.isArray(had) ? had : [had]).filter((n) => drawn.has(n));
      if (one === undefined) delete out.textRangeFills;
      else out.textRangeFills = more.length ? [one, ...more] : one;
    }
  }
  // The node's own lists name a variable per paint, hidden ones too: a name that only hidden paints use is taken out. The
  // others stay as Figma lists them (a gradient's stops, say).
  for (const key of ["fills", "strokes"] as const) {
    if (left && key === "fills") continue;
    const paints: ReadonlyArray<Paint> | PluginAPI["mixed"] | undefined = key === "fills" ? ("fills" in node ? node.fills : undefined) : "strokes" in node ? node.strokes : undefined;
    if (out[key] === undefined || !isList(paints) || paints.every((p) => p.visible !== false)) continue;
    const shown = await paintTokens(paints.filter((p) => p.visible !== false));
    const hidden = await paintTokens(paints.filter((p) => p.visible === false));
    const had = out[key];
    const names = (Array.isArray(had) ? had : [had]).filter((n): n is string => typeof n === "string" && (shown.has(n) || !hidden.has(n)));
    const [first, ...rest] = names;
    if (first === undefined) delete out[key];
    else out[key] = rest.length ? names : first;
  }
  if (out.strokes !== undefined && readOr(() => "strokeWeight" in node && node.strokeWeight === 0, false)) delete out.strokes; // paint.ts writes no stroke at no width
  return nonEmpty(out);
}

// The variables a list of paints is bound to: a solid's colour, a gradient's stops.
async function paintTokens(paints: ReadonlyArray<Paint>): Promise<Set<string>> {
  const bound: unknown[] = [];
  for (const p of paints) {
    if (p.type === "SOLID" && p.boundVariables) bound.push(p.boundVariables.color);
    if ("gradientStops" in p && isList(p.gradientStops)) for (const s of p.gradientStops) if (s.boundVariables) bound.push(s.boundVariables.color);
  }
  return new Set((await Promise.all(bound.map(resolveVar))).filter((x): x is string => !!x));
}

// Per-node Figma STYLE references (fill/text/effect styles) — the pre-Variables way design
// systems name tokens; resolve the id to the style's name.
export async function styleName(id: string | PluginAPI["mixed"] | undefined | null): Promise<string | undefined> {
  if (!id || id === figma.mixed) return undefined;
  return run().styleName(id);
}

// [ node field, output key ]. textStyleId only exists on TEXT nodes, so the `in` check gates it.
const STYLE_FIELDS: Array<[string, keyof StyleRefs]> = [
  ["fillStyleId", "fill"],
  ["strokeStyleId", "stroke"],
  ["effectStyleId", "effect"],
  ["textStyleId", "text"],
  ["gridStyleId", "grid"], // a frame referencing a shared layout-grid style
];

export async function nodeStyles(node: SceneNode, left: TextPaint | null = null): Promise<StyleRefs | undefined> {
  const names = await Promise.all(
    STYLE_FIELDS.map(([field]) => {
      if (!(field in node)) return Promise.resolve(undefined);
      // Style-id fields are `string | figma.mixed`; styleName already returns undefined for mixed.
      if (left && field === "fillStyleId") return styleName(left.styleId);
      const id = anyProp(node, field);
      return typeof id === "string" || id === figma.mixed ? styleName(id) : Promise.resolve(undefined);
    })
  );
  const out: StyleRefs = {};
  STYLE_FIELDS.forEach(([, key], i) => {
    const n = names[i];
    if (n) out[key] = n;
  });
  return nonEmpty(out);
}

// Resolve an opaque {collectionId: modeId} map -> { collectionName: modeName }. Both mode surfaces
// below share this: the remote-collection fallback and the modes lookup live in ONE place, so a
// future change (e.g. resolving mode.parentModeId for extended collections) can't be applied to one
// and missed on the other.
async function resolveModeMap(raw: { [collectionId: string]: string } | undefined, skipSingleMode: boolean, effective?: { [collectionId: string]: string }): Promise<ModeMap | undefined> {
  if (!raw || !Object.keys(raw).length) return undefined;
  const out: ModeMap = {};
  const read = await Promise.all(Object.entries(raw).map(async ([collectionId, modeId]) => ({ collectionId, modeId, c: await run().collection(collectionId) })));
  // Two collections may have one name (a file's own and a library's): each is then said with its key, never one over the
  // other. Asked of the file's own collections and of every one in effect here, not only of the ones listed: a pin on one of
  // the two is named as the root names it, so a reader can lay the pin over the root's modes. (Seen live: a node's
  // effective modes alone did not show the second one, which the layer above had pinned.)
  const named = new Map<string, number>();
  const others = await Promise.all(Object.keys(effective || {}).filter((id) => !(id in raw)).map((id) => run().collection(id)));
  for (const c of read.map((x) => x.c).concat(others)) if (c && Array.isArray(c.modes)) named.set(c.name, (named.get(c.name) || 0) + 1);
  const local = await run().localCollectionNames(), known = run().sharedModeNames;
  named.forEach((n, name) => { if (n > 1) known.add(name); });
  const shared = (c: VariableCollection): boolean => known.has(c.name) || (local.get(c.name) || 0) > (readOr(() => c.remote, false) ? 0 : 1);
  for (const { collectionId, modeId, c } of read) {
    if (!c || !Array.isArray(c.modes)) {
      out[collectionId] = modeId; // collection unreadable (remote) — keep raw ids over dropping the pin
      continue;
    }
    if (skipSingleMode && c.modes.length <= 1) continue; // no theme choice in a single-mode collection
    const m = c.modes.find((x) => x.modeId === modeId);
    out[shared(c) ? sharedCollectionName(c.name, c.key || collectionId) : c.name] = m ? m.name : modeId;
  }
  return nonEmpty(out);
}

// Which variable MODE(s) a subtree is pinned to (e.g. a card forced to "Dark" while the page
// is "Light") — the missing link for multi-theme codegen. Keyed off explicitVariableModes (the
// actual pin points set ON this node).
export function variableModes(node: SceneNode): Promise<ModeMap | undefined> {
  const pins = node.explicitVariableModes;
  // read only where something is pinned, and guarded: the names it settles are no reason to lose the node
  return resolveModeMap(pins, false, pins && Object.keys(pins).length ? readOr(() => node.resolvedVariableModes, undefined) : undefined);
}

/** Before a root's walk: note which collection names two of its effective collections share, so a pin on one of them deep
 *  below is named as the root's `resolvedModes` name it. The modes themselves are read after the walk. */
export async function noteModeNames(node: SceneNode): Promise<void> {
  try { await resolveModeMap(node.resolvedVariableModes, true); } catch (e) { /* the read after the walk says so */ }
}

// The EFFECTIVE variable mode per collection at this node, resolving pins inherited from ANY
// ancestor — including the PAGE — which explicitVariableModes (node-local pins only) misses. This is
// the fix for single-node exports ("paste a Figma link"): a card whose theme is pinned to "Dark" on
// its page reads the collection DEFAULT (Light) via explicitVariableModes alone, silently baking a
// Light build of a Dark design for value-baking targets (SwiftUI / Compose / RN, which resolve tokens
// at build time rather than cascading names at runtime like CSS). Emitted at the EXPORT ROOT only —
// every node inherits some effective mode, so per-node emission would be pure noise. Single-mode
// collections carry no theme choice, so they're skipped (only multi-mode/theming collections matter).
export function resolvedModes(node: SceneNode): Promise<ModeMap | undefined> {
  return resolveModeMap(node.resolvedVariableModes, true);
}

// A composed colour (typings 1.139, Update 139): {color, opacity} where the colour, the opacity or both
// are aliases. The only VariableValue member with an `opacity` key (RGB/RGBA/MotionEasing/VariableAlias
// have none), so this is the one test.
function isComposedColor(v: VariableValue): v is VariableComposedColor {
  return typeof v === "object" && "opacity" in v && "color" in v;
}
// The UNDOCUMENTED runtime shape. figma/plugin-typings issue #375 (open, no reply; filed 2026-09-04 against
// Figma Desktop 126.8.18 / typings 1.138) shows a composed colour authored in the UI coming back from
// valuesByMode as
//   { type: "VARIABLE_EXPRESSION", expressionFunction: "COMPOSE_COLOR",
//     expressionArguments: [ <RGB | RGBA | VariableAlias>, <number | VariableAlias> ] }
// while typings 1.139 declare VariableComposedColor as {color, opacity}. LIVE (Figma Desktop, 2026-09-25,
// §5.2): a colour variable authored in the UI as an alias of another colour variable at 40% opacity
// (the "Control opacity at scale" release of 2026-09-03) came back from valuesByMode as the DOCUMENTED
// shape — `{"color":{"type":"VARIABLE_ALIAS","id":"VariableID:…"},"opacity":40}`, opacity the 0–100
// percentage — and the IR carried it as {composed: {color: {aliasOf}, opacity: 40}}. The expression form
// was not seen (one variable, one mode, alias + literal opacity; a number-variable opacity and a literal
// colour were not exercised). It stays readable: this normalises the expression form into the documented
// one and every path below sees {color, opacity}. Anything else stays on the verbatim path.
function isRgb(x: unknown): x is RGB | RGBA {
  return !!x && typeof x === "object" && "r" in x && typeof x.r === "number" && "g" in x && typeof x.g === "number" && "b" in x && typeof x.b === "number";
}
function composedFromExpression(v: VariableValue): VariableComposedColor | null {
  const u: unknown = v;
  if (!u || typeof u !== "object" || !("type" in u) || u.type !== "VARIABLE_EXPRESSION") return null;
  if (!("expressionFunction" in u) || u.expressionFunction !== "COMPOSE_COLOR") return null;
  if (!("expressionArguments" in u) || !isUnknownArray(u.expressionArguments) || u.expressionArguments.length !== 2) return null;
  const [c, o] = u.expressionArguments;
  if (isVariableAlias(c)) {
    if (isVariableAlias(o) || typeof o === "number") return { color: c, opacity: o };
    return null;
  }
  return isRgb(c) && isVariableAlias(o) ? { color: c, opacity: o } : null;
}
// Either shape, as the documented one; null for anything that is not a composed colour.
function toComposed(v: VariableValue): VariableComposedColor | null {
  return isComposedColor(v) ? v : composedFromExpression(v);
}
// Figma's two members are told apart by whether `color` is an alias; a guard narrows the whole union
// (a property check alone would narrow `color` but not `opacity`).
function colorIsAlias(v: VariableComposedColor): v is Extract<VariableComposedColor, { color: VariableAlias }> {
  return isVariableAlias(v.color);
}
// Every alias id a raw per-mode value holds: a top-level alias, or the nested alias(es) of a composed
// colour. ONE place, so the library pull (aliasTargets) and the "broken alias" hygiene check see a
// composed colour's aliases exactly as they see a top-level one.
function aliasIds(v: VariableValue): string[] {
  if (isVariableAlias(v)) return v.id ? [v.id] : [];
  const c = toComposed(v);
  if (!c) return [];
  const out: string[] = [];
  if (isVariableAlias(c.color) && c.color.id) out.push(c.color.id);
  if (isVariableAlias(c.opacity) && c.opacity.id) out.push(c.opacity.id);
  return out;
}

// An alias -> {aliasOf: target name}, falling back to the raw id when the target cannot be resolved.
async function aliasValue(a: VariableAlias): Promise<IrVariableAlias> {
  return { aliasOf: (await run().varName(a.id)) || a.id };
}

// Each half of a composed colour is emitted the way it would be on its own: an alias as {aliasOf}, the
// raw colour folded to hex (alpha kept), the raw opacity as Figma's number verbatim — a 0–100
// percentage: "An opacity percentage from 0 to 100, or an alias to a FLOAT variable" (REST API
// variables types, VariableComposedColor.opacity, https://developers.figma.com/docs/rest-api/variables-types/).
// It is NOT rescaled to 0–1 here: the IR keeps Figma's number, and each consumer converts (doc-types ComposedColor).
async function composedValue(v: VariableComposedColor): Promise<IrVariableComposedColor> {
  if (colorIsAlias(v)) {
    const [color, opacity] = await Promise.all([aliasValue(v.color), isVariableAlias(v.opacity) ? aliasValue(v.opacity) : v.opacity]);
    return { composed: { color, opacity } };
  }
  return { composed: { color: rgbaToHex(v.color), opacity: await aliasValue(v.opacity) } };
}

// valuesByMode does NOT resolve aliases and is keyed by opaque modeId — resolve alias targets to
// names and re-key by mode name. COLOR values carry alpha ({r,g,b,a}) — fold to hex so alpha survives.
async function resolveModeValue(v: VariableValue, resolvedType: VariableResolvedDataType): Promise<IrVariableValue> {
  if (isVariableAlias(v)) return aliasValue(v);
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (isComposedColor(v)) return composedValue(v);
  const fromExpression = composedFromExpression(v); // not a type guard (the shape is outside VariableValue)
  if (fromExpression) return composedValue(fromExpression);
  if (resolvedType === "COLOR" && "r" in v && typeof v.r === "number") return rgbaToHex(v);
  return verbatimValue(v);
}

// An EASING variable's value is a MotionEasing OBJECT (and an RGB under a non-COLOR type cannot occur).
// It is emitted verbatim, as it always was — but doc-types' VariableValue has no object member other
// than {aliasOf} and {composed}, and widening it there breaks design-to-code's token emitters (tokens.ts dtcgValue,
// tokens-native.ts resolve), which hand the raw value on as a primitive. Until those handle it, this is
// the one place a value is widened into the documented union.
function verbatimValue(v: RGB | RGBA | MotionEasing): IrVariableValue {
  const o: object = v;
  return o as IrVariableValue;
}

// An extended collection (typings: ExtendedVariableCollection omits addMode, so it is not a subtype of
// VariableCollection; the intersection is what lets one object be read as both).
function isExtended(c: VariableCollection): c is VariableCollection & ExtendedVariableCollection {
  return c.isExtension === true;
}
// The name a collection id reads as, its key, and its modes (null when the collection is unreadable).
async function parentCollection(id: string): Promise<VariableCollection | null> {
  return id ? run().collection(id) : null;
}
// parent/root/parentModes of an extended collection, by name: the parent may be a library collection no variable
// in this run reaches, so it is looked up here rather than read from the dump's index. An unreadable parent keeps its
// raw ids, as resolveModeMap does.
async function extensionLineage(e: ExtendedVariableCollection): Promise<Pick<IrVariableCollection, "parent" | "parentKey" | "root" | "rootKey" | "parentModes">> {
  const [parent, root] = await Promise.all([parentCollection(e.parentVariableCollectionId), parentCollection(e.rootVariableCollectionId)]);
  const parentModes: Record<string, string> = {};
  for (const m of e.modes) {
    const pm = parent ? parent.modes.find((x) => x.modeId === m.parentModeId) : undefined;
    parentModes[m.name] = pm ? pm.name : m.parentModeId;
  }
  return {
    parent: parent ? parent.name : e.parentVariableCollectionId,
    ...ifDefined("parentKey", (parent && parent.key) || undefined),
    root: root ? root.name : e.rootVariableCollectionId,
    ...ifDefined("rootKey", (root && root.key) || undefined),
    parentModes,
  };
}

export interface VariablesDump {
  collections: IrVariableCollection[];
  variables: IrVariable[];
  hygiene: string[];
}

// asLibrary: emit per-variable/per-collection publish status. Gated because Figma returns
// "UNPUBLISHED" for every object when asked from a consuming file or a branch — see components.ts's
// publishOf. https://developers.figma.com/docs/plugins/api/PublishStatus/
export async function dumpVariables(opts?: { asLibrary?: string }): Promise<VariablesDump> {
  const asLibrary = !!(opts && opts.asLibrary);
  // Filled during the variable loop, resolved in ONE fan-out afterwards (one round trip per variable,
  // awaited in place, would serialize the whole dump).
  const pendingPublish: { rec: IrVariable; obj: Variable }[] = [];
  const publishOf = async (o: Variable | VariableCollection): Promise<string | undefined> => {
    try {
      if (!asLibrary || !o || typeof o.getPublishStatusAsync !== "function") return undefined;
      const s = await o.getPublishStatusAsync();
      return s ? String(s).toLowerCase() : undefined;
    } catch (e) {
      return undefined;
    }
  };
  const [collections, localVars] = await Promise.all([
    figma.variables.getLocalVariableCollectionsAsync(),
    figma.variables.getLocalVariablesAsync(),
  ]);
  // ONE index keyed by collection id. Name, mode list and mode count are all derived from it, so
  // merging a referenced remote collection is a single insert — the four parallel maps this replaced
  // had to be written in lockstep, and missing one silently degraded the output (opaque mode ids).
  const collById = new Map<string, VariableCollection>(collections.map((c) => [c.id, c]));
  const localCollections = new Set(collections.map((c) => c.id));
  const collOf = (cid: string): VariableCollection | undefined => collById.get(cid);
  const localIds = new Set(localVars.map((v) => v.id));
  const variables: IrVariable[] = [];
  const hygiene: string[] = [];

  // Library (remote) variables this file CONSUMES. getLocalVariablesAsync returns only variables
  // defined in this file ("Returns all local variables in the current file" — Plugin API), but node
  // bindings resolve remote ones by id, so a file whose design system lives in a published library
  // would emit screens full of token names with no matching token definitions: the DTCG/CSS emitters
  // downstream would silently drop exactly the tokens the screens use. The run's varName.ids() is the set of
  // variable ids anything in this run actually referenced — fetch the non-local ones by id and
  // include them, a library's flagged remote:true. Collections/modes for them are resolved on demand below.
  // varName.obj() reads the run's memo cache — the walk ALREADY fetched each of these ids (that's how
  // they got into ids()) and kept only .name, so this reuses that object instead of paying a second
  // round trip per id. What remains is a cache read per id rather than the awaited-in-a-loop fetch
  // this replaced, which serialized hundreds of round trips at the end of every library-backed export.
  // Resolved to a FIXED POINT, because varName.ids() is only a SNAPSHOT of what the run had
  // referenced by this point — i.e. variables bound to NODES. A variable's own alias target is looked
  // up later (resolveModeValue, below), so a library primitive referenced ONLY as another variable's
  // alias was never in this set: its NAME still resolved on demand (so `aliasOf` showed a friendly
  // name) while the variable itself was dropped from `variables[]`. That produced a dangling
  // reference downstream — the exact silent-drop this block exists to prevent, just one level further
  // in — AND a false "broken alias … could not be resolved" hygiene line for a target that resolves
  // fine. Found on a real library-backed file (4 dangling refs, 0 genuinely broken).
  // Alias chains can be several levels deep (semantic -> semantic -> primitive), so iterate until no
  // new ids appear rather than doing one extra pass.
  const aliasTargets = (v: Variable): string[] => {
    const out: string[] = [];
    for (const value of Object.values(v.valuesByMode || {})) out.push(...aliasIds(value));
    return out;
  };
  // EXTENDED collections: `valuesByMode` is keyed by the ROOT collection's modes, so a brand's values live only behind
  // valuesByModeForCollectionAsync. The extensions are the local ones plus any library one a frame pins (a node's mode
  // pin is what looked it up). Every variable an extension holds is read: each inherited one needs its row for the
  // override layer to have a base, so they join the fixed point below.
  const localById = new Map(localVars.map((v) => [v.id, v]));
  for (const c of await Promise.all(run().collectionIds().map((cid) => run().collection(cid)))) {
    if (c && isExtended(c) && !collById.has(c.id)) collById.set(c.id, c);
  }
  const extended = [...collById.values()].filter(isExtended);
  const extensionsOf = new Map<string, { coll: VariableCollection & ExtendedVariableCollection; values: { [modeId: string]: VariableValue } }[]>();
  const extensionAliases: string[] = [];
  await Promise.all(extended.map(async (coll) => {
    let unreadable = 0;
    await Promise.all(coll.variableIds.map(async (id) => {
      try {
        const v = localById.get(id) || (await run().varName.obj(id));
        if (!v) { unreadable++; return; }
        if (v.variableCollectionId === coll.id) return; // the collection's own variable: its row carries its values
        const values = await v.valuesByModeForCollectionAsync(coll);
        const list = extensionsOf.get(id);
        if (list) list.push({ coll, values }); else extensionsOf.set(id, [{ coll, values }]);
        for (const raw of Object.values(values)) extensionAliases.push(...aliasIds(raw));
      } catch (e) {
        unreadable++;
      }
    }));
    if (unreadable) hygiene.push("extended collection '" + coll.name + "': values unreadable for " + unreadable + " variable(s) — their inherited/override values are missing");
  }));

  const remoteVars: Variable[] = [];
  const seen = new Set<string>(localIds);
  // Seed with node-referenced ids AND the alias targets of local variables — a local semantic token
  // pointing at a library primitive is the common case and is not otherwise in ids().
  let frontier = [...new Set(run().varName.ids().concat(...localVars.map(aliasTargets), [...extensionsOf.keys()], extensionAliases))].filter((id) => !seen.has(id));
  while (frontier.length) {
    for (const id of frontier) seen.add(id);
    const fetched = ((await Promise.all(frontier.map((id) => run().varName.obj(id)))))
      .filter(Boolean) as Variable[];
    remoteVars.push(...fetched);
    frontier = [...new Set(([] as string[]).concat(...fetched.map(aliasTargets)))].filter((id) => !seen.has(id));
  }

  // Merge each referenced remote collection so their values key by readable mode names
  // ("Light"/"Dark") rather than opaque mode ids. Independent id lookups — fetch them concurrently.
  const missingCollIds = [...new Set(remoteVars.map((v) => v.variableCollectionId).filter((cid) => cid && !collById.has(cid)))];
  for (const c of await Promise.all(missingCollIds.map((cid) => run().collection(cid)))) {
    if (c) collById.set(c.id, c);
  }
  // Built AFTER the merge so remote modes are included; first collection to claim a modeId wins,
  // which keeps local names ahead of library ones.
  const allCollections = [...collById.values()];
  const modeName: { [modeId: string]: string } = {};
  for (const c of allCollections) for (const m of c.modes) if (!(m.modeId in modeName)) modeName[m.modeId] = m.name;
  // Everything we managed to resolve — local OR fetched by id above. An alias is only
  // genuinely BROKEN when its target is in neither set.
  const resolvedIds = new Set(localIds);
  for (const v of remoteVars) resolvedIds.add(v.id);
  // Not remoteVars.length: Figma can return a variable that it does not list as local and that is no library's
  // either (`remote: false`). Its row stays in `variables`; it is only not counted here.
  const libraryCount = remoteVars.filter((v) => v.remote).length;
  if (libraryCount) {
    hygiene.push(
      libraryCount + " variable(s) referenced by this file come from a published LIBRARY, not this file — " +
        "included below with remote:true (getLocalVariablesAsync cannot enumerate them)"
    );
  }

  // Was `!localIds.has(raw.id)`, which fired on every LEGITIMATE library alias once remote
  // variables started being resolved above — so a library-consuming file's hygiene list filled
  // with non-issues. Only report an alias whose target we genuinely could not resolve.
  const reportBrokenAliases = (v: Variable, ids: string[]): void => {
    for (const id of ids) if (!resolvedIds.has(id)) hygiene.push("broken alias in '" + v.name + "' — target " + id + " could not be resolved");
  };
  // One extended collection's view of `v`: the collection's own mode ids (never the dump-wide modeName, whose first
  // claimant could be another collection) and which of them it overrides.
  const extensionRecord = async (v: Variable, { coll, values: raws }: { coll: VariableCollection & ExtendedVariableCollection; values: { [modeId: string]: VariableValue } }): Promise<IrVariableExtension> => {
    const e: ExtendedVariableCollection = coll;
    const nameOf = (modeId: string): string => { const m = e.modes.find((x) => x.modeId === modeId); return m ? m.name : modeId; };
    const entries = await Promise.all(Object.entries(raws).map(async ([modeId, raw]) => ({ modeId, raw, value: await resolveModeValue(raw, v.resolvedType) })));
    const overridden = (e.variableOverrides && e.variableOverrides[v.id]) || {};
    const values: IrVariableExtension["values"] = {};
    for (const { modeId, raw, value } of entries) { reportBrokenAliases(v, aliasIds(raw)); values[nameOf(modeId)] = value; }
    return { collection: coll.name, ...ifDefined("collectionKey", coll.key || undefined), values, overrides: Object.keys(overridden).filter((m) => m in raws).map(nameOf) };
  };

  for (const v of localVars.concat(remoteVars)) {
    const values: IrVariable["values"] = {};
    let hasAlias = false;
    // Mode values resolve independently, so the (async) resolution fans out while the synchronous
    // alias/hygiene bookkeeping stays a plain loop. Awaited per mode, a 500-variable x 3-mode file
    // chained ~1500 round trips onto the tail of every export.
    const modes = await Promise.all(Object.entries(v.valuesByMode).map(async ([modeId, raw]) =>
      ({ modeId, raw, value: await resolveModeValue(raw, v.resolvedType) })));
    for (const { modeId, raw, value } of modes) {
      // A composed colour always holds at least one alias (Figma's own constraint), so it is an alias
      // for the tier and for the "raw value in a multi-mode collection" hygiene check below.
      if (isVariableAlias(raw) || toComposed(raw)) hasAlias = true;
      // Top-level alias: its id (even an empty one); composed colour: each nested alias id.
      reportBrokenAliases(v, isVariableAlias(raw) ? [raw.id] : aliasIds(raw));
      values[modeName[modeId] || modeId] = value;
    }
    const coll = collOf(v.variableCollectionId);
    // The collection's KEY tells two same-named collections apart ("Spacing" ×2). Read defensively: the
    // typings say only that it is "present on local and published variable collections".
    const collKey: unknown = coll ? coll.key : undefined;
    const rec: IrVariable = {
      name: v.name,
      type: v.resolvedType,
      collection: (coll || ({} as VariableCollection)).name,
      ...ifDefined("collectionKey", typeof collKey === "string" && collKey ? collKey : undefined),
      // tier: alias => semantic; raw+meaningfully-scoped => semantic leaf; raw+unscoped => primitive.
      // ALL_SCOPES is Figma's default catch-all (it pollutes every picker — see the hygiene flag below),
      // so it does NOT count as a meaningful scope; otherwise almost every variable would read semantic.
      tier: hasAlias ? "semantic" : (v.scopes && v.scopes.some((s) => s !== "ALL_SCOPES")) ? "semantic" : "primitive",
      values,
    };
    if (v.scopes && v.scopes.length) rec.scopes = v.scopes;
    putNonEmpty(rec, "codeSyntax", v.codeSyntax); // {WEB,ANDROID,iOS}
    if (v.description) rec.description = v.description; // token-intent annotation (Code Connect stand-in)
    if (v.remote) rec.remote = true;
    // Designer-marked private: hidden when publishing the file as a library. The DTCG emitter should
    // exclude/tag these rather than leak internal primitives into the public token API. Only meaningful
    // for local vars (the API guarantees it's false when remote).
    if (v.hiddenFromPublishing) rec.hiddenFromPublishing = true;
    // Durable cross-file identity (importVariableByKeyAsync) — rename-proof anchor for the design-to-code/ map +
    // drift-lint. Mirrors the component `key` precedent; present on local and published variables.
    if (v.key) rec.key = v.key;
    const views = extensionsOf.get(v.id);
    if (views) rec.extensions = await Promise.all(views.map((x) => extensionRecord(v, x)));
    if (asLibrary) pendingPublish.push({ rec, obj: v });
    variables.push(rec);

    // Hygiene (all computable from what we already read):
    if (v.scopes && v.scopes.indexOf("ALL_SCOPES") !== -1) hygiene.push("ALL_SCOPES on '" + v.name + "' (pollutes every picker)");
    const modeCount = (collOf(v.variableCollectionId) || { modes: [] as VariableCollection["modes"] }).modes.length || 1;
    if (!hasAlias && v.resolvedType === "COLOR" && modeCount > 1) {
      hygiene.push("semantic color '" + v.name + "' holds a raw value in a multi-mode collection (breaks theming)");
    }
  }
  // Publish status, fanned out once: variables first, then collections (a collection carries its own
  // status — a variable can be CURRENT inside a collection that has never been published).
  if (pendingPublish.length) {
    const st = await Promise.all(pendingPublish.map((p) => publishOf(p.obj)));
    for (const [i, p] of pendingPublish.entries()) { const s = st[i]; if (s) p.rec.publish = s; }
  }
  const collPublish: Record<string, string> = {};
  if (asLibrary) {
    const st = await Promise.all(allCollections.map((c) => publishOf(c)));
    for (const [i, c] of allCollections.entries()) { const s = st[i]; if (s) collPublish[c.id] = s; }
  }

  const lineage = new Map(await Promise.all(extended.map(async (c): Promise<[string, Awaited<ReturnType<typeof extensionLineage>>]> => [c.id, await extensionLineage(c)])));

  return {
    // Local collections plus any LIBRARY collection a referenced remote variable belongs to — the
    // token emitters need each collection's default mode to pick the `:root` value.
    collections: allCollections.map((c) => ({
      name: c.name,
      modes: c.modes.map((m) => m.name),
      // Which mode is the base/`:root` default (vs. the override theme) — codegen otherwise guesses.
      ...ifDefined("default", modeName[c.defaultModeId] || undefined),
      theming: c.modes.length > 1,
      // Extended collection (its modes inherit from a parent collection via parentModeId) — codegen
      // should treat it as an override layer, not a standalone theme. Its values are on each inherited
      // variable's `extensions`.
      ...ifDefined<"extended", true>("extended", c.isExtension === true ? true : undefined),
      // Every local one is always read, a library's only when a frame uses it: a later pull that lacks a local one
      // means it was deleted.
      ...ifDefined("remote", c.isExtension === true ? !localCollections.has(c.id) : undefined),
      ...lineage.get(c.id),
      ...ifDefined<"hiddenFromPublishing", true>("hiddenFromPublishing", c.hiddenFromPublishing === true ? true : undefined),
      ...ifDefined("key", c.key || undefined), // durable cross-file collection identity
      ...ifDefined("publish", collPublish[c.id] || undefined), // library mode only
    })),
    variables,
    hygiene,
  };
}

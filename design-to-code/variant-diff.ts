// variant-diff.ts — how the variants of ONE component set differ from its default variant, layer by layer.
//
// `--variant-visuals` exports every variant's whole node tree, and without this a builder diffs N trees by hand to
// learn that `State=Hover` only changes the background fill. This reads the same detail file get-component prints
// and reports, per non-default variant, only what differs — plus a per-property summary (which variant property
// value changes which fields on which layer).
//
// - The DEFAULT variant is Figma's `defaultVariant`. The catalog does not carry it by name, but a VARIANT property's
//   `default` IS the default variant's value for that axis (Figma derives componentPropertyDefinitions defaults from
//   it), so the variant whose `values` match every VARIANT default is it; with no such match (a library entry, an
//   older export), the first variant — chosen among ALL the variants, tree or not. When that variant's tree was not
//   exported there is nothing to diff against, and the answer says so (VariantDiffProblem) rather than diffing
//   against another variant, which would report every change relative to the wrong one.
// - Layers are matched by their NAME PATH from the variant root (variant trees share no node ids), segments joined
//   with " > ". Same-name siblings are told apart by order: the second `Icon` under one parent is `Icon[2]`. So that
//   no real name can take that form or split into two segments, a raw name is escaped: `\` becomes `\\`, `>` becomes
//   `\>`, and a trailing `[<digits>]` gets its `[` escaped (`Icon[2]` as a real name is `Icon\[2]`).
// - "Changed" is screen-diff.ts's notion — the same field categories, leaf paths and format-noise rules design-diff
//   uses — applied to the two trees re-keyed by name path. The variant root's own name/`component` (the variant's
//   name, which always differs) are not reported.
import type { CatalogComponent, CatalogVariant, ComponentDetailFile, DiffCategory, FieldDiff, IrNode, ScreenDiff } from "./types.ts";
import { diffScreens } from "./screen-diff.ts";
import { namedLayers, unreadableIn } from "../bridge/src/unreadable.ts";

export const ROOT_LAYER = "(root)";

export interface VariantLayerRef { layer: string; type: string; id?: string }
export interface VariantLayerChange extends VariantLayerRef { categories: DiffCategory[]; fields: FieldDiff[] }
export interface VariantDiffEntry {
  id: string;
  name: string;
  values?: Record<string, string>;
  /** the axes whose value differs from the default variant's, e.g. {State:"Hover"} */
  differsOn: Record<string, string>;
  summary: { changed: number; onlyInVariant: number; onlyInDefault: number; reordered: number };
  changed: VariantLayerChange[];
  /** top-most layers present in this variant and not in the default (their sublayers come with them) */
  onlyInVariant: VariantLayerRef[];
  /** top-most layers of the default variant this variant does not have */
  onlyInDefault: VariantLayerRef[];
  reordered: Array<VariantLayerRef & { before: string[]; after: string[] }>;
}
/** One property assignment's effect, e.g. "State=Hover": [{layer:"Background", fields:["fills"]}]. */
export interface PropertyEffect { layer: string; fields?: string[]; only?: "variant" | "default"; reordered?: true }
export interface VariantDiff {
  component: string;
  setId?: string;
  defaultVariant: { id: string; name: string; values?: Record<string, string>; chosenBy: "property-defaults" | "first" };
  /** the variant axes and their values, from the variants' `values` */
  axes: Record<string, string[]>;
  variants: VariantDiffEntry[];
  /** keyed by the differing assignments, `Axis=Value` (several joined with ", " when a variant differs on more than one
   *  axis — only the single-axis keys attribute a change to ONE property) */
  byProperty: Record<string, PropertyEffect[]>;
  /** variants with no exported node tree, by name (nothing to diff) */
  skipped: string[];
  /** layers left out of the comparison or not readable in Figma, and why (empty when none) */
  warnings: string[];
}
/** The default variant was found but its node tree was not exported: no diff, and why. */
export interface VariantDiffProblem {
  component: string;
  setId?: string;
  defaultVariant: VariantDiff["defaultVariant"];
  problem: string;
}
export const isVariantDiffProblem = (d: VariantDiff | VariantDiffProblem): d is VariantDiffProblem => "problem" in d;

function chooseDefault(component: CatalogComponent | null, variants: CatalogVariant[]): { variant: CatalogVariant; chosenBy: "property-defaults" | "first" } | null {
  const first = variants[0];
  if (!first) return null;
  const defaults: Array<[string, string]> = [];
  for (const [axis, def] of Object.entries((component && component.props) || {})) {
    if (def.type === "VARIANT" && typeof def.default === "string") defaults.push([axis, def.default]);
  }
  if (defaults.length) {
    const hit = variants.find((v) => defaults.every(([axis, value]) => v.values !== undefined && v.values[axis] === value));
    if (hit) return { variant: hit, chosenBy: "property-defaults" };
  }
  return { variant: first, chosenBy: "first" };
}

// A raw layer name as a path segment: escaped so it can never read as an occurrence suffix (`[2]`) or a separator.
const escapeSegment = (name: string): string => {
  const s = name.replace(/[\\>]/g, "\\$&").replace(/\[(\d+)\]$/, "\\[$1]");
  return s === ROOT_LAYER ? "\\" + s : s; // a layer literally named "(root)" is not the root
};

// The tree re-keyed by name path: every node's `id` becomes its path from the root (the root is ROOT_LAYER) and its
// `name` the path's last segment, so diffScreens matches layers across variants by position in the name hierarchy.
// `real` maps each synthetic id back to the node's own id in this variant. A path met twice (the escaping above makes
// that impossible for real names — a safety net) keeps the first layer and leaves the other out, with a warning,
// rather than letting diffScreens' index by id drop one silently.
function rekey(root: IrNode, real: Map<string, string>, warnings: string[], variantName: string): IrNode {
  const walk = (node: IrNode, key: string, segment: string): IrNode => {
    real.set(key, String(node.id));
    const out: IrNode = { ...node, id: key, name: segment };
    if (Array.isArray(node.children)) {
      const seen = new Map<string, number>();
      const kids: IrNode[] = [];
      for (const child of node.children) {
        const base = escapeSegment(child.name || child.type);
        const n = (seen.get(base) || 0) + 1;
        seen.set(base, n);
        const seg = n === 1 ? base : `${base}[${n}]`;
        const childKey = key === ROOT_LAYER ? seg : `${key} > ${seg}`;
        if (real.has(childKey)) { warnings.push(`${variantName}: two layers share the path '${childKey}' — ${String(child.id)} is left out of the comparison`); continue; }
        kids.push(walk(child, childKey, seg));
      }
      out.children = kids;
    }
    return out;
  };
  const out = walk(root, ROOT_LAYER, ROOT_LAYER);
  delete out.component; // a COMPONENT root's `component` is its own (variant) name
  return out;
}

const topField = (field: string): string => field.split(/[.[]/, 1)[0] || field;

function entryOf(variant: CatalogVariant, d: ScreenDiff, differsOn: Record<string, string>, realDefault: Map<string, string>, realVariant: Map<string, string>): VariantDiffEntry {
  const ref = (r: { id: string; type: string }, real: Map<string, string>): VariantLayerRef => {
    const id = real.get(r.id);
    return id === undefined ? { layer: r.id, type: r.type } : { layer: r.id, type: r.type, id };
  };
  const changed = d.changed.map((c) => ({ ...ref(c, realVariant), categories: c.categories, fields: c.fields }));
  const onlyInVariant = d.added.map((a) => ref(a, realVariant));
  const onlyInDefault = d.removed.map((r) => ref(r, realDefault));
  const reordered = d.reordered.map((r) => ({ ...ref(r, realVariant), before: r.before, after: r.after }));
  const out: VariantDiffEntry = {
    id: variant.id, name: variant.name, differsOn,
    summary: { changed: changed.length, onlyInVariant: onlyInVariant.length, onlyInDefault: onlyInDefault.length, reordered: reordered.length },
    changed, onlyInVariant, onlyInDefault, reordered,
  };
  if (variant.values) out.values = variant.values;
  return out;
}

/** The variant diff of one component set's detail file; a VariantDiffProblem when its default variant has no exported
 *  tree; null when it is not a set with node trees to compare. */
export function variantDiff(detail: ComponentDetailFile, component: CatalogComponent | null = null): VariantDiff | VariantDiffProblem | null {
  const all = detail.variants || [];
  const withTree = all.filter((v) => v.node !== undefined);
  if (!withTree.length) return null;
  const chosen = chooseDefault(component, all);
  if (!chosen) return null;
  const def = chosen.variant;
  const defaultVariant: VariantDiff["defaultVariant"] = { id: def.id, name: def.name, chosenBy: chosen.chosenBy };
  if (def.values) defaultVariant.values = def.values;
  const defNode = def.node;
  if (!defNode) {
    const problem: VariantDiffProblem = {
      component: detail.name, defaultVariant,
      problem: `the default variant '${def.name}' (${chosen.chosenBy === "first" ? "the first listed" : "by its property defaults"}) has no exported node tree, so there is nothing to diff the others against — re-run the export with --variant-visuals (MCP: variantVisuals:true)`,
    };
    if (detail.setId) problem.setId = detail.setId;
    return problem;
  }
  const warnings: string[] = [];
  const axes = Object.create(null) as Record<string, string[]>;
  for (const v of all) for (const [axis, value] of Object.entries(v.values || {})) {
    const list = axes[axis] || (axes[axis] = []);
    if (!list.includes(value)) list.push(value);
  }
  const realDefault = new Map<string, string>();
  // Said here with the layers' own ids: diffScreens names them by the synthetic ids of the re-keyed trees.
  for (const v of withTree) {
    const lost = unreadableIn([v.node]);
    if (lost.layers.length) warnings.push(`${v.name}: Figma could not read ${lost.layers.length} layer(s) (${namedLayers(lost.layers)}) — how they differ is unknown and not listed`);
    if (lost.props.length) warnings.push(`${v.name}: Figma could not read the component properties of ${lost.props.length} instance(s) (${namedLayers(lost.props)}) — a difference in them is not listed`);
  }
  const defTree = rekey(defNode, realDefault, warnings, def.name);
  const byProperty = Object.create(null) as Record<string, PropertyEffect[]>;
  const variants: VariantDiffEntry[] = [];
  for (const v of withTree) {
    if (v === def || !v.node) continue;
    const differsOn = Object.create(null) as Record<string, string>;
    for (const [axis, value] of Object.entries(v.values || {})) if (!def.values || def.values[axis] !== value) differsOn[axis] = value;
    const realVariant = new Map<string, string>();
    // both wrapped as one layer file with the same name/id, so the only differences are in the trees
    const d = diffScreens({ name: detail.name, id: ROOT_LAYER, tree: defTree }, { name: detail.name, id: ROOT_LAYER, tree: rekey(v.node, realVariant, warnings, v.name) });
    const entry = entryOf(v, d, differsOn, realDefault, realVariant);
    variants.push(entry);
    const key = Object.entries(differsOn).map(([axis, value]) => `${axis}=${value}`).join(", ") || v.name;
    const effects: PropertyEffect[] = [
      ...entry.changed.map((c) => ({ layer: c.layer, fields: [...new Set(c.fields.map((f) => topField(f.field)))] })),
      ...entry.onlyInVariant.map((a): PropertyEffect => ({ layer: a.layer, only: "variant" })),
      ...entry.onlyInDefault.map((r): PropertyEffect => ({ layer: r.layer, only: "default" })),
      ...entry.reordered.map((r): PropertyEffect => ({ layer: r.layer, reordered: true })),
    ];
    byProperty[key] = [...(byProperty[key] || []), ...effects];
  }
  const out: VariantDiff = {
    component: detail.name, defaultVariant, axes, variants, byProperty,
    skipped: all.filter((v) => v.node === undefined).map((v) => v.name),
    warnings,
  };
  if (detail.setId) out.setId = detail.setId;
  return out;
}

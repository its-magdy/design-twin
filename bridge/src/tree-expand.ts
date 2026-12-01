// tree-expand.ts — repetition in a tree spec (docs/write-plane-spec.md decision 7): named fragments and instance rows,
// expanded into the plain tree the rest of the write path already knows.
//
//   * A fragment is a node spec defined once under the root's `fragments` (name → spec) and placed by name: a node
//     `{use: "card", ...fields, edits?}` is a copy of the fragment, its own fields laid over the fragment's root and
//     `edits` (a layer name inside the fragment → fields) over the named layers. A field set to null in an edit is
//     dropped. A fragment may use another; one that uses itself is refused.
//   * An instance may take a table of rows: `{component, props?, rows: [{prop: value}, …]}`, or with `columns: [prop, …]`
//     each row a list of values in that order. It is one instance per row, each with the node's `props` and its row's.
//   * A COMPONENT_SET root is a variant table (component-spec.ts): `variant` (the spec every variant starts from),
//     `columns` (its VARIANT properties) and `rows`, each the values of one variant in column order and, last, an
//     optional object of the fields that variant changes (its own fields, and `edits`: a layer name unique in the base →
//     fields). It is the set with one COMPONENT child per row, named as Figma names a variant ("Size=md, State=default").
//     A row's object may give its variant a `handle`: a re-send pairs variants by it first (tree-diff.ts), so a variant
//     can be renamed in place.
//
// The expanded tree is what checkTree (tree-spec.ts) checks, the dry run describes and the plugin builds, so a spec
// using either is held to every rule a spelled-out one is, the all-or-nothing rule included: a problem anywhere refuses
// the whole spec before anything is built. Problems name the path as the agent wrote it (`tree.children[2]`, a row as
// `tree.children[1].rows[3]`, a fragment's layers below the node that uses it), through `labels`.
//
// Pure and dependency-free (bar a pure sibling): the plugin bundle imports it, so it must type-check under
// figma-plugin/tsconfig.json (ES2019 lib, no Node types), and use no `??` or `?.`.
import { PROTO_NAME } from "./component-spec.ts";
import { nearestNames, quoteList } from "./name-match.ts";

/** A row of an instance's table: property name → value, or (with `columns`) the values in column order. */
export type TreeRow = Record<string, string | boolean> | Array<string | boolean>;

export interface Expansion {
  /** the spec with every fragment placed and every row table spread (the spec itself when it uses neither) */
  tree: unknown;
  /** what is wrong with the fragments or rows, each starting with its path; the tree is not usable when there are any */
  problems: string[];
  /** what is accepted but does nothing (a fragment no node uses) */
  warnings: string[];
  /** the path each expanded node has in the spec as written (a node not in it keeps the path its place gives it) */
  labels: Map<object, string>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
/** The fields only repetition reads: none survives expansion. */
const REPEAT_FIELDS = ["use", "fragments", "rows", "columns", "variant"] as const;
/** Fields an edit of a fragment's layer cannot set: they would change what the fragment is, not a value in it. */
const NOT_EDITED = ["use", "fragments", "edits", "key"];
/** Fields a row of a variant table cannot change: what makes it a variant of the set (its name is its values). */
const VARIANT_FIXED: Readonly<Record<string, string>> = {
  type: "every variant is a COMPONENT", name: "a variant's name is its row's values", children: "a variant's layers come from `variant`; change one with `edits` (its layer name → fields)",
  variant: "it is the set's", rows: "it is the set's", columns: "it is the set's", fragments: "fragments are defined once, on the spec's root",
  use: "a variant is not a fragment", key: "a component's name is its key", props: "the set declares the properties (the root's `props`)", component: "a variant is not an instance",
};

/** Set `o[k]` as an own property: a key the agent wrote may be "__proto__", which plain assignment would turn into a
 *  prototype instead of a field. */
function put(o: Record<string, unknown>, k: string, v: unknown): void {
  Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
}
/** `v` (a JSON value) copied, so an expansion never shares an object with the spec or with another copy. */
function copy(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(copy);
  if (!isObj(v)) return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) put(out, k, copy(v[k]));
  return out;
}

/** The most bytes of fragments (and a component set's base) one spec's expansion copies: far above any screen's
 *  (500 nodes of a kilobyte each is half a megabyte), far below what would strain the server. */
export const MAX_EXPANDED_BYTES = 16 * 1024 * 1024;
/** `v`'s size as JSON, in UTF-16 code units (a bound, not an exact byte count). */
function jsonBytes(v: unknown): number {
  try { return JSON.stringify(v).length; } catch { return 0; }
}

/** `spec` names a fragment or a row table anywhere (a spec without either is passed through untouched). */
function repeats(v: unknown, depth: number): boolean {
  if (depth > 200) return true; // the walk below reports it
  if (Array.isArray(v)) return v.some((x) => repeats(x, depth + 1));
  if (!isObj(v)) return false;
  for (const k of REPEAT_FIELDS) if (v[k] !== undefined) return true;
  return Array.isArray(v.children) && v.children.some((c) => repeats(c, depth + 1));
}

/** Every node object of a fragment's own tree (not inside the fragments it uses), for its edits. */
function layersOf(n: unknown, out: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  if (!isObj(n)) return out;
  out.push(n);
  if (Array.isArray(n.children)) for (const c of n.children) layersOf(c, out);
  return out;
}

const propValue = (v: unknown): v is string | boolean => typeof v === "string" || typeof v === "boolean";

/**
 * Expand `spec`'s fragments and row tables. `maxNodes` caps the expanded tree (a fragment used inside a fragment used
 * many times multiplies), so a runaway is refused while it is being expanded, not after.
 */
export function expandTree(spec: unknown, maxNodes: number): Expansion {
  const labels = new Map<object, string>();
  const problems: string[] = [];
  const warnings: string[] = [];
  if (!isObj(spec) || !repeats(spec, 0)) return { tree: spec, problems, warnings, labels };
  const say = (m: string): void => { problems.push(m); };

  const fragments: Record<string, unknown> = {};
  const defs = spec.fragments;
  if (defs !== undefined) {
    if (!isObj(defs)) say("tree.fragments: must be an object of fragment name → node spec");
    else for (const name of Object.keys(defs)) {
      const f = defs[name];
      const at = "tree.fragments[" + JSON.stringify(name) + "]";
      if (!name.trim()) say("tree.fragments: a fragment name must be a non-empty string");
      else if (!isObj(f)) say(at + ": must be a node spec");
      else if (f.key !== undefined) say(at + ".key: a key names a whole result, so only the spec's root carries it");
      else put(fragments, name, f);
    }
  }
  const used = new Set<string>();
  let count = 0;
  let tooMany = false;
  // What a copy costs, checked BEFORE it is made: its nodes (the cap's) and its bytes. A fragment (or a set's base) is
  // copied whole each time it is placed, so a big one placed many times would fill memory long before the node cap
  // stops it (one node of a megabyte placed 500 times is 500 MB).
  let bytes = 0;
  let tooBig = false;
  const sizes = new Map<unknown, { nodes: number; bytes: number }>();
  const sizeOf = (v: unknown): { nodes: number; bytes: number } => {
    let got = sizes.get(v);
    if (!got) { got = { nodes: layersOf(v, []).length, bytes: jsonBytes(v) }; sizes.set(v, got); }
    return got;
  };
  /** Whether copying `v` stays within the caps (it may: nothing is refused yet); sets tooMany / tooBig when not. */
  const affords = (v: unknown): boolean => {
    const z = sizeOf(v);
    if (count + z.nodes > maxNodes) { tooMany = true; return false; }
    if (bytes + z.bytes > MAX_EXPANDED_BYTES) { tooBig = true; return false; }
    bytes += z.bytes;
    return true;
  };

  /** Lay `edits` (a layer name → fields; a null drops the field) over the one layer of `layers` each name matches. */
  const applyEdits = (layers: ReadonlyArray<Record<string, unknown>>, edits: unknown, path: string, of: string, inWhat: string): void => {
    if (!isObj(edits)) { say(path + ": must be an object of a layer name " + inWhat + " → the fields it changes"); return; }
    for (const layer of Object.keys(edits)) {
      const fields = edits[layer];
      const at = path + "[" + JSON.stringify(layer) + "]";
      if (!isObj(fields)) { say(at + ": must be an object of the fields to change"); continue; }
      const hits = layers.filter((l) => l.name === layer);
      if (hits.length !== 1) {
        const names = layers.map((l) => l.name).filter((x): x is string => typeof x === "string");
        say(at + ": " + (hits.length ? "matches " + hits.length + " layers of " + of + "; give them different names"
          : "no layer of " + of + " has that name" + (nearestNames(layer, names).length ? "; closest: " + quoteList(nearestNames(layer, names)) : "")));
        continue;
      }
      const target = hits[0];
      if (!target) continue;
      for (const k of Object.keys(fields)) {
        if (NOT_EDITED.indexOf(k) >= 0) { say(at + "." + k + ": an edit changes a layer's fields; `" + k + "` cannot be edited"); continue; }
        const v = fields[k];
        if (v === null) delete target[k];
        else if (v !== undefined) put(target, k, copy(v));
      }
    }
  };

  /** `n` expanded: the nodes it stands for (a row table stands for several). `path` is where it is in the spec as
   *  written; `stack` the fragments being placed around it (a fragment met again inside itself is a loop). */
  const expand = (n: unknown, path: string, stack: readonly string[], isRoot: boolean): unknown[] => {
    if (tooMany || tooBig) return [];
    if (!isObj(n)) return [n];
    if (!isRoot && n.fragments !== undefined) say(path + ".fragments: fragments are defined once, on the spec's root");
    if (isRoot && n.type === "COMPONENT_SET") return variants(n, path, stack);
    if (isRoot && n.type === "COMPONENT" && (n.variant !== undefined || n.rows !== undefined || n.columns !== undefined)) {
      say(path + ": a variant table (`variant`, `columns`, `rows`) makes a COMPONENT_SET; give the root `type: \"COMPONENT_SET\"`, or leave the table out for one component");
      return [];
    }
    if (n.variant !== undefined) say(path + ".variant: the base of a variant table, which only a COMPONENT_SET root has");
    if (n.use !== undefined) return place(n, path, stack, isRoot);
    if (n.rows !== undefined) return spread(n, path);
    if (n.columns !== undefined) say(path + ".columns: names the values of each row in `rows`, which this node does not have");
    if (++count > maxNodes) { tooMany = true; return []; }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(n)) if (k !== "fragments" && k !== "children") put(out, k, copy(n[k]));
    if (Array.isArray(n.children)) {
      const kids: unknown[] = [];
      n.children.forEach((c, i) => { for (const x of expand(c, path + ".children[" + i + "]", stack, false)) kids.push(x); });
      out.children = kids;
    } else if (n.children !== undefined) out.children = copy(n.children);
    labels.set(out, path);
    return [out];
  };

  /** A `use` node: a copy of the fragment, its edits and own fields laid over it, then expanded in turn. */
  const place = (n: Record<string, unknown>, path: string, stack: readonly string[], isRoot: boolean): unknown[] => {
    const name = n.use;
    if (typeof name !== "string" || !name.trim()) { say(path + ".use: must be a fragment's name"); return []; }
    if (!own(fragments, name)) {
      const near = nearestNames(name, Object.keys(fragments));
      say(path + ".use: no fragment '" + name + "'" + (near.length ? "; closest: " + quoteList(near) : "; define it under the root's `fragments`"));
      return [];
    }
    if (stack.indexOf(name) >= 0) { say(path + ".use: fragment '" + name + "' uses itself (" + stack.concat(name).map((s) => "'" + s + "'").join(" → ") + ")"); return []; }
    used.add(name);
    if (n.children !== undefined) say(path + ".children: a fragment's layers come from the fragment; change one with `edits` (its layer name → fields)");
    if (n.rows !== undefined || n.columns !== undefined) say(path + ": `rows` is on an instance (a node with `component`), not on a fragment");
    if (!affords(fragments[name])) return [];
    const body = copy(fragments[name]);
    if (!isObj(body)) return [];
    if (n.edits !== undefined) applyEdits(layersOf(body, []), n.edits, path + ".edits", "fragment '" + name + "'", "in the fragment");
    for (const k of Object.keys(n)) {
      if (k === "use" || k === "edits" || k === "children" || (k === "fragments" && isRoot)) continue;
      if (n[k] !== undefined) put(body, k, copy(n[k]));
    }
    // A component's name is its identity, read off the root as written (the batch's plan, a re-send's lookup): a root
    // that becomes a component only through a fragment would hide it.
    if (isRoot && (body.type === "COMPONENT" || body.type === "COMPONENT_SET")) {
      say(path + ": a component is written at the root itself (`type`, `name`, its fields), not placed from a fragment");
      return [];
    }
    return expand(body, path + " (fragment '" + name + "')", stack.concat(name), isRoot);
  };

  /** A COMPONENT_SET root: the set, with one COMPONENT child per row of its table, each the base `variant` with the
   *  row's name and fields laid over it, then expanded in turn. */
  const variants = (n: Record<string, unknown>, path: string, stack: readonly string[]): unknown[] => {
    const before = problems.length;
    const base = n.variant;
    const cols = n.columns;
    const rows = n.rows;
    if (n.children !== undefined) say(path + ".children: a component set's variants come from its table: `variant` (what every variant starts from), `columns` and one row of values per variant");
    if (n.use !== undefined) say(path + ".use: a component set is not a fragment");
    if (!isObj(base)) say(path + ".variant: must be the node spec every variant starts from (a component's own fields and its `children`)");
    else {
      if (base.type !== undefined && base.type !== "COMPONENT") say(path + ".variant.type: every variant is a COMPONENT, so the field is not needed");
      if (base.name !== undefined) say(path + ".variant.name: a variant's name is its row's values (\"Size=md, State=default\"); leave `name` out");
      if (base.handle !== undefined) say(path + ".variant.handle: a handle names one variant, and every variant starts from the base; give it in that row's object (`[\"md\", \"default\", {\"handle\": \"primary\"}]`)");
      for (const k of ["key", "props", "use", "rows", "columns", "fragments", "variant", "component"]) {
        const why = VARIANT_FIXED[k];
        if (base[k] !== undefined && why !== undefined) say(path + ".variant." + k + ": not on a variant — " + why);
      }
    }
    if (!Array.isArray(cols) || !cols.length || !cols.every((c) => typeof c === "string" && c.trim().length > 0)) say(path + ".columns: must be a non-empty list of the variant properties, e.g. [\"Size\", \"State\"]");
    else {
      if (new Set(cols).size !== cols.length) say(path + ".columns: names a property twice");
      // Figma trims a variant property's name and value, so " State " is "State": a padded name would slip past the
      // checks below (" __proto__ ", or two rows that become one combination).
      const padded = cols.findIndex((c) => String(c).trim() !== c);
      if (padded >= 0) say(path + ".columns[" + padded + "]: a variant property's name cannot start or end with a space");
      const proto = cols.indexOf("__proto__");
      if (proto >= 0) say(path + ".columns[" + proto + "]: " + PROTO_NAME);
      const odd = cols.findIndex((c) => /[=,]/.test(String(c)));
      if (odd >= 0) say(path + ".columns[" + odd + "]: a variant property's name cannot hold '=' or ',' (Figma writes a variant's name as \"Size=md, State=default\")");
    }
    if (!Array.isArray(rows) || !rows.length) say(path + ".rows: must be a non-empty list of rows, each its variant's values in column order (and, last, an optional object of the fields that variant changes)");
    if (problems.length !== before || !isObj(base) || !Array.isArray(cols) || !Array.isArray(rows)) return [];
    const names: readonly string[] = cols.map(String);
    const seen = new Map<string, number>();
    const kids: unknown[] = [];
    const table: readonly unknown[] = rows;
    table.forEach((row, i) => {
      const r = path + ".rows[" + i + "]";
      const shape = "a list of " + names.length + " value" + (names.length === 1 ? "" : "s") + ", one per column (" + quoteList(names) + "), then optionally an object of the fields this variant changes";
      if (!Array.isArray(row)) { say(r + ": must be " + shape); return; }
      const cells: readonly unknown[] = row;
      const last = cells[names.length];
      const over = cells.length === names.length + 1 && isObj(last) ? last : null;
      if (cells.length !== names.length && !over) { say(r + ": must be " + shape); return; }
      const values = cells.slice(0, names.length);
      const bad = values.findIndex((v) => typeof v !== "string" || !v.trim() || v.trim() !== v || /[=,]/.test(v));
      if (bad >= 0) {
        const v = values[bad];
        say(r + "[" + bad + "]: " + (typeof v !== "string" ? "must be a string (the variant's value of '" + String(names[bad]) + "')" : !v.trim() ? "must be a non-empty value" : v.trim() !== v ? "cannot start or end with a space (Figma trims a variant's values)" : "cannot hold '=' or ',' (Figma writes a variant's name as \"Size=md, State=default\")"));
        return;
      }
      const name = names.map((c, j) => c + "=" + String(values[j])).join(", ");
      const dup = seen.get(name);
      if (dup !== undefined) { say(r + ": " + name + " is rows[" + dup + "]'s combination too; each variant needs its own"); return; }
      seen.set(name, i);
      if (!affords(base)) return;
      const v = copy(base);
      if (!isObj(v)) return;
      put(v, "type", "COMPONENT");
      put(v, "name", name);
      if (over) {
        for (const k of Object.keys(over)) {
          const x = over[k];
          if (k === "edits" || x === undefined) continue;
          const why = own(VARIANT_FIXED, k) ? VARIANT_FIXED[k] : undefined;
          if (why !== undefined) { say(r + "." + k + ": a row cannot change it — " + why); continue; }
          if (x === null) delete v[k];
          else put(v, k, copy(x));
        }
        if (over.edits !== undefined) applyEdits(layersOf(v, []).slice(1), over.edits, r + ".edits", "the base `variant`", "in the base `variant`");
      }
      for (const x of expand(v, r + " (variant '" + name + "')", stack, false)) kids.push(x);
    });
    if (++count > maxNodes) { tooMany = true; return []; }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(n)) if (k !== "variant" && k !== "rows" && k !== "columns" && k !== "children" && k !== "fragments") put(out, k, copy(n[k]));
    out.children = kids;
    labels.set(out, path);
    return [out];
  };

  /** An instance with a row table: one instance per row, each with the node's props and the row's. */
  const spread = (n: Record<string, unknown>, path: string): unknown[] => {
    const at = path + ".rows";
    if (n.component === undefined || (n.type !== undefined && n.type !== "INSTANCE")) { say(at + ": a row table is on an instance (a node with `component`); repeat other parts with a fragment (`use`)"); return []; }
    if (n.handle !== undefined) say(path + ".handle: a handle names one node, and a row table makes several; leave it out");
    if (n.children !== undefined) say(path + ".children: an instance's layers come from its component");
    const cols = n.columns;
    if (cols !== undefined && (!Array.isArray(cols) || !cols.length || !cols.every((c) => typeof c === "string" && c.trim().length > 0))) {
      say(path + ".columns: must be a non-empty list of property names"); return [];
    }
    if (Array.isArray(cols) && new Set(cols).size !== cols.length) { say(path + ".columns: names a property twice"); return []; }
    const rows = n.rows;
    if (!Array.isArray(rows) || !rows.length) { say(at + ": must be a non-empty list of rows" + (Array.isArray(cols) ? " (each a list of values, one per column)" : " (each an object of property name → value)")); return []; }
    if (n.props !== undefined && !isObj(n.props)) { say(path + ".props: must be an object of property name → value (the values every row shares)"); return []; }
    const base = isObj(n.props) ? n.props : {};
    const out: unknown[] = [];
    rows.forEach((row, i) => {
      const r = at + "[" + i + "]";
      let props: Record<string, unknown> | null = null;
      if (Array.isArray(cols)) {
        if (!Array.isArray(row) || row.length !== cols.length) { say(r + ": must be a list of " + cols.length + " value" + (cols.length === 1 ? "" : "s") + ", one per column (" + quoteList(cols.map(String)) + ")"); return; }
        const bad = row.findIndex((v) => !propValue(v));
        if (bad >= 0) { say(r + "[" + bad + "]: must be a string (a variant's value, a text) or a boolean"); return; }
        props = {};
        for (const [j, c] of cols.entries()) put(props, String(c), row[j]);
      } else {
        if (!isObj(row)) { say(r + ": must be an object of property name → value (or give `columns` and a list of values)"); return; }
        const bad = Object.keys(row).find((k) => !propValue(row[k]) || !k.trim());
        if (bad !== undefined) { say(r + (bad.trim() ? "." + bad + ": must be a string (a variant's value, a text) or a boolean" : ": has an empty property name")); return; }
        props = row;
      }
      if (++count > maxNodes) { tooMany = true; return; }
      const inst: Record<string, unknown> = {};
      for (const k of Object.keys(n)) if (k !== "rows" && k !== "columns" && k !== "props" && k !== "handle") put(inst, k, copy(n[k]));
      const merged: Record<string, unknown> = {};
      for (const src of [base, props]) for (const k of Object.keys(src)) put(merged, k, copy(src[k]));
      inst.props = merged;
      labels.set(inst, r);
      out.push(inst);
    });
    return out;
  };

  const [root] = expand(spec, "tree", [], true);
  if (tooMany) say("tree: more than " + maxNodes + " nodes once its fragments and rows are expanded — send a large screen as several trees");
  else if (tooBig) say("tree: more than " + MAX_EXPANDED_BYTES + " bytes once its fragments are placed (each place copies the fragment whole) — make the repeated part smaller, or send the screen as several trees");
  for (const name of Object.keys(fragments)) if (!used.has(name)) warnings.push("tree.fragments[" + JSON.stringify(name) + "]: no node uses it, so it is not built");
  return { tree: root === undefined ? {} : root, problems, warnings, labels };
}

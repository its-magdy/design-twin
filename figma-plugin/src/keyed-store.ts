// What a keyed tree spec leaves in the file (docs/write-plane-spec.md decision 11), as plugin data — this plugin's own,
// which no other plugin reads and which travels with the file:
//   * on every node the spec built: the key (KEY_DATA) and the node's own spec fields as applied (SPEC_DATA, JSON, no
//     children), so the spec sent last time can be read back off the nodes (keyed.ts) whatever the designer did since;
//   * on the document: the root's id under the key (one entry per key), so the result is found without a search.
// Figma caps one entry at 100 kB; a node's own fields are far below it (the children are not in it).
import { ownSpec, type OldNode } from "../../bridge/src/tree-diff.ts";
import type { TreeNodeSpec } from "../../bridge/src/tree-spec.ts";
import { handEdits } from "./hand-edits";

export const KEY_DATA = "dtwin.key";
export const SPEC_DATA = "dtwin.spec";
/** The id of the node a stamp was written on. A copy of a node (Duplicate, copy and paste, an Alt-drag) takes its plugin
 *  data with it, the key included, so the key alone does not say the key built it: the id stamped beside it is the
 *  original's, not the copy's. */
export const ID_DATA = "dtwin.id";
/** The id of the frame a node was in when the key last built or updated it: in another one now, it was moved since
 *  (bridge/src/tree-stray.ts). */
export const PARENT_DATA = "dtwin.parent";
/** On a component a write made: the id of each property its spec declares, by the spec's name for it (JSON). A property's
 *  key is its name and its id ("Label#12:0"), and a rename in Figma changes the name alone. A property the designer
 *  made and the spec took over is marked "theirs": a spec that drops it does not delete it. */
export const PROPS_DATA = "dtwin.props";
export const propId = (key: string): string => key.slice(key.lastIndexOf("#") + 1);
export const propIdData = (keys: ReadonlyMap<string, string>, theirs: ReadonlySet<string> = new Set<string>()): string => (keys.size ? JSON.stringify([...keys].map(([name, key]) => (theirs.has(name) ? [name, propId(key), "theirs"] : [name, propId(key)]))) : "");
/** The recorded ids, or null when there is no record (a component an earlier build made). */
export function readPropIds(n: BaseNode): Map<string, { id: string; theirs: boolean }> | null {
  let v: unknown;
  try { v = JSON.parse(n.getPluginData(PROPS_DATA)) as unknown; } catch { return null; }
  if (!Array.isArray(v)) return null;
  const out = new Map<string, { id: string; theirs: boolean }>();
  for (const e of v as unknown[]) if (Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string") out.set(e[0], { id: e[1], theirs: e[2] === "theirs" });
  return out;
}
const indexEntry = (key: string): string => "dtwin.key:" + key;

/** Mark `n` as one of `key`'s nodes, bound to its own id (`key` "" clears the mark). */
export function markNode(n: BaseNode, key: string): void {
  n.setPluginData(KEY_DATA, key);
  n.setPluginData(ID_DATA, key ? n.id : "");
  if (!key) n.setPluginData(PARENT_DATA, "");
}
/** Mark `n` as built by the spec with `key` from `spec` (its own fields). */
export function stampNode(n: BaseNode, key: string, spec: TreeNodeSpec): void {
  markNode(n, key);
  n.setPluginData(SPEC_DATA, JSON.stringify(ownSpec(spec)));
  n.setPluginData(PARENT_DATA, n.parent ? n.parent.id : "");
}

/** Whose `n` is, for `key`: "ours" (the key built it: its stamp names its own id), "legacy" (stamped with the key by a
 *  build that did not record ids: it cannot be told from a copy of one, so it is never removed), or "foreign" (another
 *  key's, nobody's, or a copy of one of the key's nodes — the designer's). */
export function ownership(n: BaseNode, key: string): "ours" | "legacy" | "foreign" {
  if (!key || n.getPluginData(KEY_DATA) !== key) return "foreign";
  const id = n.getPluginData(ID_DATA);
  return id === n.id ? "ours" : id === "" ? "legacy" : "foreign";
}
/** Whether `key` built `n` (or a build that did not record ids stamped it). */
export const keyBuilt = (n: BaseNode, key: string): boolean => ownership(n, key) !== "foreign";
/** The id the document holds for `key` ("" when none). */
export function readIndex(key: string): string {
  return figma.root.getPluginData(indexEntry(key));
}
/** Record `id` as the result of `key` ("" removes the entry). */
export function writeIndex(key: string, id: string): void {
  figma.root.setPluginData(indexEntry(key), id);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** The node types whose children a keyed spec builds (a frame's layers, a component's, a set's variants). */
const holds = (n: SceneNode): n is FrameNode | ComponentNode | ComponentSetNode => n.type === "FRAME" || n.type === "COMPONENT" || n.type === "COMPONENT_SET";

/** The earlier spec, read back off the nodes `key` built (null when `n`'s stored spec is unreadable). */
export function readOld(n: SceneNode, key: string): OldNode<SceneNode> | null {
  const root = readNode(n, key);
  if (!root) return null;
  const byId = new Map<string, OldNode<SceneNode>>();
  const walk = (o: OldNode<SceneNode>, see: (o: OldNode<SceneNode>) => void): void => { see(o); for (const c of o.children.concat(o.strays || [])) walk(c, see); };
  walk(root, (o) => byId.set(o.ref.id, o));
  walk(root, (o) => {
    if (o === root) return;
    const id = o.ref.getPluginData(PARENT_DATA), home = byId.get(id);
    if (id === "") o.home = "unknown";
    else if (!home) o.home = "gone";
    else if (!o.ref.parent || id !== o.ref.parent.id) o.home = { ref: home.ref, spec: home.spec };
  });
  return root;
}
/** The spec's own layers below a copy or a drawing `n`: moved into it (its own layers have no spec). */
function movedInto(n: SceneNode, key: string): Array<OldNode<SceneNode>> {
  const out: Array<OldNode<SceneNode>> = [];
  if (n.type === "INSTANCE" || !("children" in n)) return out;
  for (const c of n.children) {
    const o = keyBuilt(c, key) ? readNode(c, key) : null;
    if (o) out.push(o); else out.push(...movedInto(c, key));
  }
  return out;
}
function readNode(n: SceneNode, key: string): OldNode<SceneNode> | null {
  let spec: unknown;
  try { spec = JSON.parse(n.getPluginData(SPEC_DATA)) as unknown; } catch { return null; }
  if (!isObj(spec)) return null;
  const children: Array<OldNode<SceneNode>> = [];
  const whole = spec.clone !== undefined || spec.svg !== undefined || spec.svgFile !== undefined;
  const strays = whole ? movedInto(n, key) : [];
  if (!whole && holds(n)) {
    for (const c of n.children) {
      // A layer the designer added (or a copy they made of one of the key's, which carries its stamp): not the spec's.
      if (!keyBuilt(c, key)) continue;
      const o = readNode(c, key);
      if (o) children.push(o);
    }
  }
  const edits = handEdits(n, spec);
  return { ref: n, spec, children, ...(strays.length ? { strays } : {}), ...(edits.length ? { edited: true, edits } : {}) };
}


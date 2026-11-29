// capture-verify.ts — verify after write, against code (docs/write-plane-spec.md decision 25): which element of the page a
// captured screen was made from each layer of that screen in the Figma file is, so the verify step's own probe and compare
// (verify-probe.ts, verify-screen.ts --compare) check the written screen against the page, node by node.
//
// The capture (capture-page.ts) writes, beside each width's tree spec, its page map: the spec's shape, each node with the
// page path of the element it was made from (capture-spec.ts `paths`), and how the page was opened (url, --root, --ready,
// the viewport). After the write, the screen's export (figma_export_url with writeToDisk) has the same shape — createTree
// builds the spec's nodes in order — and carries the file's ids. tagsFor walks the two together and pairs each id with its
// element: the probe treats that element as tagged with the id (verify-probe --tags; nothing is set on the page), so each
// node is matched by its tag, never guessed by text or position.
//
// A layer the designer has since added, removed, retyped, renamed or reordered among siblings of other names is not
// guessed at either: where the two shapes part, that subtree is left untagged (the probe's own text and position rules
// still try it), counted (`unmapped` on the file's side, `missing` on the spec's) and named in `partings` — and the check
// is then no pass (capture-verify-run.ts), since a layer of the spec the file no longer has leaves no row to fail.
// Two siblings of the same kind and name swapped are not told apart (nothing in the read says which was which).
//
// Pure: no filesystem, no browser.
import type { IrNode } from "../bridge/src/doc-types.ts";
import { nodeKind, type TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { isJsonObject } from "./types.ts";

export const PAGE_MAP_SCHEMA = "designtwin.capture-page-map@1";

/** One node of the spec, as the page map keeps it. */
export interface PageMapNode {
  kind: "frame" | "text" | "instance";
  name?: string;
  /** the page path of the element it was made from (page-runtime.ts paths); null: no element of its own */
  path: string | null;
  children?: PageMapNode[];
}
/** `<name>@<width>.paths.json`: one width of a capture — the spec it goes with, how the page was opened, the spec's shape. */
export interface PageMap {
  schema: typeof PAGE_MAP_SCHEMA;
  name: string;
  width: number;
  /** the tree spec file (project-relative) */
  spec: string;
  /** the URL the page was opened at (a file on disk as a file: URL) */
  url: string;
  /** --root: the element captured (null: the whole document) */
  root: string | null;
  /** --ready (null: none) */
  ready: string | null;
  /** the browser viewport the capture used */
  viewport: { w: number; h: number };
  tree: PageMapNode;
}

/** The page map's tree for a spec and its pre-order paths (capture-spec.ts CaptureResult.paths). */
export function pageMapTree(spec: TreeNodeSpec, paths: ReadonlyArray<string | null>): PageMapNode {
  let i = 0;
  const node = (n: TreeNodeSpec): PageMapNode => {
    const k = nodeKind(n);
    const out: PageMapNode = { kind: k === "TEXT" ? "text" : k === "INSTANCE" ? "instance" : "frame", path: paths[i++] ?? null };
    if (n.name !== undefined) out.name = n.name;
    if (n.children && n.children.length) out.children = n.children.map(node);
    return out;
  };
  return node(spec);
}

/** The capture a written root came from, by the name the capture gave it (`<name> @<width>`); null for any other name. */
export function captureOfRoot(name: string): { name: string; width: number } | null {
  const m = /^([a-z0-9][a-z0-9._-]{0,79}) @(\d{3,4})$/i.exec(name);
  return m && m[1] !== undefined ? { name: m[1], width: Number(m[2]) } : null;
}

export interface Tag { nodeId: string; path: string }
export interface Tagging {
  tags: Tag[];
  /** layers paired with an element */
  tagged: number;
  /** layers of the spec that are no element of their own (a text beside other children): matched by the probe's own rules */
  noElement: number;
  /** layers of the export where its shape and the spec's part, and their subtrees: not tagged */
  unmapped: number;
  /** nodes of the spec below where the shapes part: what the file may no longer have */
  missing: number;
  /** where they part (at most 10), e.g. "Card/span: the spec has 2 layers inside, the file 3" */
  partings: string[];
}

const KIND_TYPES: Record<PageMapNode["kind"], readonly string[]> = { frame: ["FRAME"], text: ["TEXT"], instance: ["INSTANCE"] };
const countIr = (n: IrNode): number => 1 + (n.children || []).reduce((s, c) => s + countIr(c), 0);
const countMap = (n: PageMapNode): number => 1 + (n.children || []).reduce((s, c) => s + countMap(c), 0);

/** Pair each layer of the written screen (`root`, its export) with the element of the page its spec node was made from. */
export function tagsFor(root: IrNode, tree: PageMapNode): Tagging {
  const out: Tagging = { tags: [], tagged: 0, noElement: 0, unmapped: 0, missing: 0, partings: [] };
  const part = (at: string, why: string): void => { if (out.partings.length < 10) out.partings.push(`${at}: ${why}`); };
  const seen = new Set<string>();
  const walk = (e: IrNode, s: PageMapNode, at: string, isRoot: boolean): void => {
    const away = (why: string): void => { out.unmapped += countIr(e); out.missing += countMap(s); part(at, why); };
    if (!KIND_TYPES[s.kind].includes(e.type)) return away(`the spec has a ${s.kind} here, the file a ${e.type}`);
    // a frame's or instance's name is the capture's (a text's is Figma's, from its characters); the root's may be renamed
    if (!isRoot && s.kind !== "text" && s.name !== undefined && e.name !== s.name) return away(`the spec's '${s.name}' is '${e.name}' in the file`);
    if (s.path !== null && typeof e.id === "string" && !seen.has(s.path)) {
      seen.add(s.path);
      out.tags.push({ nodeId: e.id, path: s.path });
      out.tagged++;
    } else out.noElement++;
    // an instance's layers are its component's: the page has none of them
    if (s.kind === "instance") return;
    const ek = e.children || [], sk = s.children || [];
    if (ek.length !== sk.length) {
      out.unmapped += ek.reduce((n, c) => n + countIr(c), 0);
      out.missing += sk.reduce((n, c) => n + countMap(c), 0);
      part(at, `the spec has ${sk.length} layer${sk.length === 1 ? "" : "s"} inside, the file ${ek.length}`);
      return;
    }
    ek.forEach((c, i) => { const sc = sk[i]; if (sc) walk(c, sc, at + "/" + (c.name || c.type), false); });
  };
  walk(root, tree, root.name || root.type, true);
  return out;
}

/** A page map read from disk, checked; null when it is not one. */
export function isPageMap(v: unknown): v is PageMap {
  if (!isJsonObject(v) || v.schema !== PAGE_MAP_SCHEMA) return false;
  const vp = v.viewport;
  return typeof v.name === "string" && typeof v.width === "number" && typeof v.spec === "string" && typeof v.url === "string" &&
    (v.root === null || typeof v.root === "string") && (v.ready === null || typeof v.ready === "string") &&
    isJsonObject(vp) && typeof vp.w === "number" && typeof vp.h === "number" && isPageMapNode(v.tree);
}
function isPageMapNode(v: unknown): v is PageMapNode {
  if (!isJsonObject(v) || (v.kind !== "frame" && v.kind !== "text" && v.kind !== "instance")) return false;
  if (v.path !== null && typeof v.path !== "string") return false;
  if (v.name !== undefined && typeof v.name !== "string") return false;
  return v.children === undefined || (Array.isArray(v.children) && v.children.every(isPageMapNode));
}

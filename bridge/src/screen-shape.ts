// screen-shape.ts — whether a JSON value is a screen document, and which of its three shapes (design-to-code/export-shape.ts
// describes them and reads their roots). Here because export-reader.ts asks it too.
import { isRecord } from "./json-util.ts";
import type { IrNode, LayerFile, ScreenExport } from "./doc-types.ts";

/**
 * A serialized IR node: an object with a string `id` and a string `type`, and — when present — an
 * array `children`. `name` is not checked: the producer always writes it, and every reader already
 * tolerates a missing one (`n.name || …`). Children are not checked recursively; each walker guards
 * the entries it visits.
 */
export function isIrNode(x: unknown): x is IrNode {
  return isRecord(x) && typeof x.id === "string" && typeof x.type === "string" && (x.children === undefined || Array.isArray(x.children));
}

/** A `--node`/`--selection` pull: an object whose `nodes` is an array of nodes. */
export function isScreenExport(x: unknown): x is ScreenExport {
  return isRecord(x) && Array.isArray(x.nodes) && x.nodes.every(isIrNode);
}

/** A page-walk layer file: an object whose `tree` is a node (and which has no `nodes` array). */
export function isLayerFile(x: unknown): x is LayerFile {
  return isRecord(x) && !Array.isArray(x.nodes) && isIrNode(x.tree);
}

/** Any of the three screen shapes. (Marked pure so a bundle that never asks it drops it.) */
export const isScreenDoc = /* @__PURE__ */ Object.assign(
  (x: unknown): x is ScreenExport | LayerFile | IrNode => isScreenExport(x) || isLayerFile(x) || isIrNode(x),
  { expected: "a screen export: {nodes:[…]} whose every node has a string id and type, a layer file {tree: node}, or a bare node {id, type, …}" });

// export-shape.ts — the ONE answer to "which nodes does this screen document hold?"
//
// A screen reaches the design-to-code tools in three shapes, all written by this repo's own pull:
//   ScreenExport  a `--node`/`--selection` pull          { exportedAt, screen, nodes: [IrNode…], manifest, … }
//   LayerFile     a page-walk layer file                  { name, id, page, tree: IrNode, … }
//   IrNode        a bare node tree (a tree saved on its own, a catalog variant's node, a test fixture)
// Every module calls screenRoots() rather than re-deriving the roots with its own slightly different rule (one
// requiring `type && id`, another `id || type`, another taking ANY object as a node, another refusing bare trees);
// `ScreenDoc` in types.ts is the union of the three shapes.
// The guards themselves are bridge/src/screen-shape.ts: the export reader asks them too, and bridge/ cannot import this layer.
import { isIrNode, isLayerFile, isScreenDoc, isScreenExport } from "../bridge/src/screen-shape.ts";
import type { IrNode, Manifest, ScreenDoc, ScreenExport } from "./types.ts";

export { isIrNode, isLayerFile, isScreenDoc, isScreenExport };

/**
 * The root node(s) of a screen document, in document order: a ScreenExport's `nodes`, a LayerFile's
 * `tree`, or the bare node itself. Anything else — null, an array, an object of another kind, a
 * `nodes` array holding a non-node — has no roots.
 */
export function screenRoots(doc: unknown): IrNode[] {
  if (isScreenExport(doc)) return doc.nodes;
  if (isLayerFile(doc)) return [doc.tree];
  if (isIrNode(doc)) return [doc];
  return [];
}

/** The document-level fields a reader may want beside the roots (only a ScreenExport carries them). */
export function screenExportOf(doc: ScreenDoc | null | undefined): ScreenExport | null {
  return isScreenExport(doc) ? doc : null;
}

/** The pull's manifest (a ScreenExport's or a LayerFile's; a bare node carries none). */
export function manifestOf(doc: ScreenDoc | null | undefined): Manifest | undefined {
  return isScreenExport(doc) || isLayerFile(doc) ? doc.manifest : undefined;
}

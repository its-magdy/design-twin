// unreadable.ts — what an export could NOT read, off its own tree: the ONE walk every reader asks before it takes the
// tree for the whole design.
//
// A layer Figma throws on does not stop a pull (figma-plugin/src/serialize.ts): a stub stands in its place, with its
// type, name and id and `unreadable` = Figma's error, and nothing else. An instance of a component set with errors
// keeps everything but its `props` (`propsUnreadable`); a table keeps a stub per cell. The marks are read from the tree
// and not from `manifest.unreadable`: a page walk's layer files carry no manifest (it is in pages/index.json).
// Dependency-free and ES2019-safe: the plugin inlines it through pages-layout.ts.
import type { IrNode } from "./doc-types.ts";

/** One layer an export could not read, whole or in part. */
export interface UnreadableLayer {
  id: string;
  name: string;
  /** Figma's error (for a table, the first cell's) */
  why: string;
  /** the layer or an ancestor is hidden: it is not built, so nothing about it blocks a build */
  hidden: boolean;
  /** only this many cells of a table; absent when the whole layer is a stub */
  cells?: number;
}
export interface Unreadable {
  /** the stubs, and the tables with a stub cell, in tree order */
  layers: UnreadableLayer[];
  /** instances exported without `props` */
  props: Array<{ id: string; name: string; hidden: boolean }>;
}

export function unreadableIn(roots: ReadonlyArray<IrNode | null | undefined>): Unreadable {
  const out: Unreadable = { layers: [], props: [] };
  const visit = (n: IrNode | null | undefined, under: boolean): void => {
    if (!n || typeof n !== "object") return;
    const hidden = under || !!n.hidden;
    if (n.unreadable !== undefined) out.layers.push({ id: n.id, name: n.name, why: n.unreadable, hidden });
    if (n.propsUnreadable) out.props.push({ id: n.id, name: n.name, hidden });
    if (Array.isArray(n.tableCells)) {
      const lost = n.tableCells.reduce<string[]>((all, row) => all.concat(row.map((c) => c.unreadable).filter((w): w is string => w !== undefined)), []);
      if (lost[0] !== undefined) out.layers.push({ id: n.id, name: n.name, why: lost[0], hidden, cells: lost.length });
    }
    if (Array.isArray(n.children)) for (const c of n.children) visit(c, hidden);
  };
  for (const r of roots) visit(r, false);
  return out;
}

/** "Card (1:2), Row (1:3), …": the first `max` layers by name and id. */
export function namedLayers(list: ReadonlyArray<{ id: string; name: string }>, max = 5): string {
  return list.slice(0, max).map((l) => l.name + " (" + l.id + ")").join(", ") + (list.length > max ? ", …and " + (list.length - max) + " more" : "");
}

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
import type { DrawnLook } from "./capture-button.ts";
import { ALIGNED, ARROW, HANDLE, WORDS } from "./verify-shared.ts";
import { alignedAt, endsWritten, type CapEl } from "./capture-spec.ts";
import type { TextOf, TextTag } from "./probe-runs.ts";
import { isJsonObject, type MeasuredNode, type VerifySpec, type WalkCount } from "./types.ts";

export const PAGE_MAP_SCHEMA = "designtwin.capture-page-map@1";

/** One node of the spec, as the page map keeps it. */
export interface PageMapNode {
  kind: "frame" | "text" | "instance";
  name?: string;
  /** the page path of the element it was made from (page-runtime.ts paths); null: no element of its own */
  path: string | null;
  /** a button the browser draws itself: the border and corners the spec has, and the ones the page's computed style says */
  drawn?: DrawnButton;
  /** a text that is no element of its own: whose words it is part of, and which part (probe-runs.ts). A frame: the box a
   *  floating first letter is drawn on */
  text?: TextOf;
  /** the room an inline element has beside the one line of its text, which this frame has as padding and its element has not: [left, right], px */
  ends?: [number, number];
  /** a frame that only aligns what is in it (capture-spec.ts place): where across it starts in the element it is in, px (one of the two) */
  aligns?: { x?: number; y?: number };
  /** it paints a picture of its element, which has the element's gradients or inset shadows in it (absent: it has none) */
  shot?: true;
  /** its shadows' spread is fitted to its border or its ring (css-paint.ts spreadBy) */
  fit?: true;
  children?: PageMapNode[];
}
/** What a button is drawn with (capture-button.ts), and `computed`, what its style says instead: the border's four sides, px,
 *  its colour as the page gives it. */
export interface DrawnButton extends DrawnLook { key?: string; computed: { widths: [number, number, number, number]; color: string } }
/** …of one layer of the written screen. */
export interface DrawnRow extends DrawnButton { nodeId: string }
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
  /** its spec has the page's shadows and gradients (absent: a map from before they were captured, whose check compares none) */
  paints?: true;
  /** what the page draws and the spec could not say, by kind (the capture report's `dropped`, and the approximations that
   *  show): how often, and where (page paths). The check compares none of it (absent: a map from before) */
  lost?: Lost;
  /** what the capture's walk counted, and the component names it left whole (null: it read none) */
  walk?: WalkCount & { components: string[] | null };
  tree: PageMapNode;
}
/** What the page draws now that it did not at the capture, by the two walks' counts: more elements, or more of what no spec
 *  can say. ([] when nothing, or for a map from before.) */
export function drawnSince(then: WalkCount | undefined, now: WalkCount | undefined): string[] {
  if (!then || !now) return [];
  // (a map from before the boxes behind words were counted says nothing of them)
  const more = Object.entries(now.draws).flatMap(([k, n]) => (k === "inline-box" && then.draws[k] === undefined ? [] : n > (then.draws[k] ?? 0) ? [`${LOST_WORDS[k] ?? k} \u00d7${n - (then.draws[k] ?? 0)}`] : []));
  const words = (now.texts ?? 0) - (then.texts ?? now.texts ?? 0);
  return [...(now.elements > then.elements ? [`${now.elements - then.elements} element(s)`] : []), ...(words > 0 ? [`${words} text(s)`] : []), ...more];
}
export const isWalkCount = (v: unknown): v is WalkCount => isJsonObject(v) && typeof v.elements === "number" && isJsonObject(v.draws) && Object.values(v.draws).every((n) => typeof n === "number");
export type Lost = Record<string, { count: number; samples: string[] }>;
/** What of a capture's stats the check of the written screen cannot see is missing. (An approximated layout, `flex` or `grid`,
 *  is no loss: the places of what is in it are compared.) */
export const lostOf = (s: { dropped: Lost; approximated: Lost }): Lost => ({ ...s.dropped, ...Object.fromEntries(Object.entries(s.approximated).filter(([k]) => KEPT_APPROX.has(k))) });
const KEPT_APPROX = new Set(["image-fit", "mixed-inline", "justified-line", "border-style", "border-colors", "fieldset-legend", "text-indent", "writing-mode", "control-overflow", "inline-gap", "word-spacing", "tight-text", "text-direction", "align-self", "generic-font", "shadow-spread", "shadow-inset", "shadow-over", "shadow-ring", "shadow-children", "shadow-picture", "shadow-picture-unread", "gradient-hint", "gradient-space", "gradient-alpha", "gradient-edge"]);
const LOST_WORDS: Record<string, string> = {
  shadow: "shadow", gradient: "gradient", "pseudo-element": "::before/::after content", transform: "transform (turned, moved or scaled by CSS)", filter: "filter", "list-marker": "list marker",
  "text-shadow": "text shadow", "clip-path": "clip path or mask", "blend-mode": "blend mode", "text-stroke": "text outline", "border-image": "border image", overline: "overline", "background-picture": "background picture",
  "inline-paint": "gradient, picture or shadow behind words inside a text", "button-label": "button label", "select-arrow": "select arrow", image: "picture", "marker-style": "list marker's own font", "justified-line": "line spread to both edges", "image-fit": "picture's fit in its box", "mixed-inline": "style of words inside a text",
  "resize-handle": "text area's resize handle", "border-style": "border's style (dashed, dotted, double or shaded)", "border-colors": "border sides in several colours", "fieldset-legend": "gap in a fieldset's border for its legend",
  "inline-box": "box behind words inside a text", "tight-text": "room for text that just fills its box or row", "text-direction": "reading direction of a text whose first word runs the other way",
  "align-self": "place of an item aligned otherwise than those beside it", "text-indent": "first line's indent", "writing-mode": "vertical writing", "inline-gap": "room beside words that do not show", "word-spacing": "word spacing of a text with too many words", "control-overflow": "where a field cuts off its long words",
  "shadow-spread": "shadow's spread on a layer that something sticks out of, or lies over the border of (Figma draws it only on one that clips)", "shadow-inset": "place of an inset shadow beside a border or ring (the page starts it inside the border, Figma at the layer's edge)",
  "shadow-over": "inset shadow over what is in its box (the page draws it under that, Figma over it)", "shadow-ring": "shadow beside a ring (Figma shadows the ring too)", "shadow-children": "shadow of a box that something sticks out of (Figma shadows that too)",
  "shadow-picture": "shadow of a picture or gradient with see-through parts (the page shadows its box, Figma what shows of it)", "shadow-picture-unread": "shadow of a picture that may have see-through parts, which could not be read (the page shadows its box, Figma what shows of it)", "gradient-hint": "gradient's midpoint", "gradient-space": "gradient's colour space", "gradient-alpha": "gradient between see-through colours", "gradient-edge": "gradient under a see-through border",
  "generic-font": "look of a generic font family's text (written in a stand-in for the font the browser drew, which Figma does not offer)",
};
/** What a check that ran did not compare, a line's worth each: what the capture could not write, then what the report of the
 *  compare lists to look at by eye (`rows`: its notComparable and unverifiable). */
export function notCompared(lost: Lost | undefined, rows: ReadonlyArray<{ nodeId: string; field: string; why?: string }>): string[] {
  const seen = new Map<string, Set<string>>();
  for (const r of rows) if (/by eye/.test(r.why ?? "")) seen.set(r.field, (seen.get(r.field) ?? new Set()).add(r.nodeId));
  return [...Object.entries(lost ?? {}).map(([k, t]) => `${LOST_WORDS[k] ?? k} \u00d7${t.count} (on the page, not in the capture)`), ...[...seen].map(([field, ids]) => `${field} \u00d7${ids.size}`)];
}

/** The page map's tree for a spec and its pre-order paths (capture-spec.ts CaptureResult.paths); `drawn`: the buttons the
 *  browser draws itself, by path; `textOf`: its texts that are part of what an element says (CaptureResult.textOf); `shots`: the
 *  elements whose picture has a gradient or shadow of theirs in it (CaptureResult.shots); `fits`: those whose shadows are fitted (CaptureResult.fits). */
export function pageMapTree(spec: TreeNodeSpec, paths: ReadonlyArray<string | null>, drawn?: ReadonlyMap<string, DrawnButton>, textOf?: ReadonlyArray<TextOf | null>, shots: readonly string[] = [], fits: readonly string[] = []): PageMapNode {
  let i = 0;
  const shot = new Set(shots), fit = new Set(fits);
  const node = (n: TreeNodeSpec): PageMapNode => {
    const k = nodeKind(n);
    const out: PageMapNode = { kind: k === "TEXT" ? "text" : k === "INSTANCE" ? "instance" : "frame", path: paths[i] ?? null };
    const of = textOf?.[i] ?? null;
    i++;
    if (of && out.path === null) out.text = of;
    if (n.name !== undefined) out.name = n.name;
    const look = out.path !== null && out.kind === "frame" ? drawn?.get(out.path) : undefined;
    if (look) out.drawn = look;
    const ends = out.path !== null ? endsWritten(n) : undefined;
    if (ends) out.ends = ends;
    const aligns = alignedAt(n);
    if (aligns) out.aligns = aligns;
    if (out.path !== null && out.kind === "frame" && shot.has(out.path)) out.shot = true;
    if (out.path !== null && out.kind === "frame" && fit.has(out.path)) out.fit = true;
    if (n.children && n.children.length) out.children = n.children.map(node);
    return out;
  };
  return node(spec);
}

/** The buttons of a capture the browser draws itself, by path. */
export function drawnButtons(root: CapEl): Map<string, DrawnButton> {
  const out = new Map<string, DrawnButton>();
  const walk = (e: CapEl): void => {
    if (e.drawn && e.border) out.set(e.path, { ...e.drawn, computed: { widths: e.border.widths, color: e.border.color } });
    for (const c of e.children) if (c.kind === "el") walk(c);
  };
  walk(root);
  return out;
}

/** The layers of the written screen paired with such a button (`tags`, from tagsFor), each with what it is drawn with. */
export function drawnRows(tags: readonly Tag[], tree: PageMapNode): DrawnRow[] {
  const byPath = new Map<string, DrawnButton>();
  const walk = (n: PageMapNode): void => { if (n.drawn && n.path !== null) byPath.set(n.path, n.drawn); for (const c of n.children || []) walk(c); };
  walk(tree);
  return tags.flatMap((t) => { const d = byPath.get(t.path); return d ? [{ nodeId: t.nodeId, ...d }] : []; });
}

/**
 * What the probe measured, with the border the browser draws on the buttons it draws itself (`rows`) in place of the
 * computed one nobody sees: its width, colour and corners, and the padding that takes up the difference, as the capture
 * writes it. Only where the page still says what it said at the capture (and `rows` are only the buttons still drawn so:
 * capture-page.ts stillDrawn). `nodes` is not changed; `count` says how many rows are.
 */
export function measuredAsDrawn(nodes: readonly MeasuredNode[], rows: readonly DrawnRow[]): { nodes: MeasuredNode[]; count: number } {
  const byId = new Map(rows.map((r) => [r.nodeId, r]));
  let count = 0;
  const out = nodes.map((n): MeasuredNode => {
    const d = byId.get(n.nodeId), s = n.styles;
    if (!d || !s || n.matchedBy !== "tag" || s.strokeFrom !== "border" || s.borderColor !== d.computed.color) return n;
    if (JSON.stringify(s.borderWidths) !== JSON.stringify(d.computed.widths) || (d.radius !== undefined && (s.borderRadius ?? 0) !== 0)) return n;
    count++;
    // (a shaded border: its colour alone is not what the style says)
    const width = d.width;
    if (width === undefined) return { ...n, styles: { ...s, borderColor: d.color } };
    const padding = s.padding?.map((p, i) => (p === null ? null : Math.round(Math.max(0, p + (d.computed.widths[i] ?? 0) - width) * 100) / 100));
    return { ...n, styles: { ...s, ...(padding ? { padding } : {}), borderWidths: [width, width, width, width], borderWidth: width, borderColor: width > 0 ? d.color : null, ...(d.radius !== undefined ? { borderRadius: d.radius } : {}) } };
  });
  return { nodes: out, count };
}

/** The expectation's rows of layers their own frame aligns (`rows`) with the place that gives them, from where the page now has the layer it is in. A place
 *  the export states stays. `specs` is not changed. */
export function placedAsWritten(specs: readonly VerifySpec[], nodes: readonly MeasuredNode[], rows: readonly PlacedRow[]): VerifySpec[] {
  const at = new Map(nodes.map((n) => [n.nodeId, n.styles])), by = new Map(rows.map((r) => [r.nodeId, r]));
  return specs.map((s) => {
    const r = by.get(s.nodeId), of = r && at.get(r.of), out = { ...s };
    if (!of) return s;
    for (const k of ["x", "y"] as const) { const v = r[k], from = of[k]; if (v !== undefined && typeof from === "number" && out[k] === undefined) out[k] = Math.round((from + v) * 100) / 100; }
    return out;
  });
}

/** …with the x of the texts Figma's rounding moves (`rows`) as it would be with the widths the page has: less what each of the others is wider in the file, up to
 *  the px that rounding adds. One the page has where the file has it stays there: no text is off because of it. `specs` is not changed. */
export function unrounded(specs: readonly VerifySpec[], nodes: readonly MeasuredNode[], rows: readonly RoundedRow[]): VerifySpec[] {
  const wide = new Map(nodes.map((n) => [n.nodeId, n.styles?.textBox?.w])), by = new Map(rows.map((r) => [r.nodeId, r.by]));
  const at = new Map(nodes.map((n) => { const t = n.styles?.textBox; return [n.nodeId, [t?.x, t?.ink?.x].filter((x) => typeof x === "number")]; }));
  const more = (nodeId: string, w: number): number => { const own = wide.get(nodeId); return typeof own === "number" && w > own && w - own < 2 ? Math.min(1, w - own) : 0; };
  return specs.map((s) => {
    const off = (by.get(s.nodeId) ?? []).reduce((sum, b) => sum + more(b.nodeId, b.w) * b.part, 0);
    const x = s.x;
    return !off || typeof x !== "number" || at.get(s.nodeId)?.some((have) => Math.abs(have - x) <= 0.5) ? s : { ...s, x: Math.round((x - off) * 100) / 100 };
  });
}

/** The capture a written root came from, by the name the capture gave it (`<name> @<width>`); null for any other name. */
export function captureOfRoot(name: string): { name: string; width: number } | null {
  const m = /^([a-z0-9][a-z0-9._-]{0,79}) @(\d{3,4})$/i.exec(name);
  return m && m[1] !== undefined ? { name: m[1], width: Number(m[2]) } : null;
}

export interface Tag { nodeId: string; path: string; ends?: [number, number]; shot?: true; fit?: true }
/** A layer that its own frame aligns, in an auto-layout: where across it stands in the layer `of` that holds that frame, as the file has it, px (an
 *  export states no place in an auto-layout). */
export interface PlacedRow { nodeId: string; of: string; x?: number; y?: number }
/** A text that Figma's rounding moves along its auto-layout: a text that hugs is a whole number of px wide there, so what follows one in its row starts up to a
 *  px further on. `by`: those texts, each with its width in the file and how much of its rounding moves this one (of one before it in a row that starts at the left: 1;
 *  of its own and those after it in one at the right: -1). */
export interface RoundedRow { nodeId: string; by: Array<{ nodeId: string; w: number; part: number }> }
export interface Tagging {
  tags: Tag[];
  placed: PlacedRow[];
  rounded: RoundedRow[];
  /** texts that are part of what an element says: a text beside a block, the words in a painted box */
  texts: TextTag[];
  /** layers paired with an element */
  tagged: number;
  /** layers of the spec the page map pairs with nothing (a map from before `text`): matched by the probe's own rules */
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

/** The texts of the written screen that the rounding of others moves. (Not in a row that wraps: which texts are on one line is not in the file; nor
 *  in a frame whose layout Figma only infers: nothing in it moves with what is before it.) */
function roundedRows(root: IrNode): RoundedRow[] {
  type By = RoundedRow["by"];
  const out: RoundedRow[] = [], flow = (n: IrNode): IrNode[] => (n.children ?? []).filter((c) => !c.hidden && !c.absolute);
  const across = (n: IrNode): boolean => n.layout?.flexDirection !== "column", fixed = (n: IrNode): boolean => n.layout?.display !== "flex" || n.layout.flexWrap === "wrap" || n.layout.inferred === true;
  /** the texts whose rounding `n` is wider by */
  const wider = (n: IrNode): By => {
    if (n.type === "TEXT") return n.autoResize === "width_and_height" && n.box && n.id ? [{ nodeId: n.id, w: n.box.w, part: 1 }] : [];
    if (n.widthMode !== "hug" || fixed(n)) return [];
    const kids = flow(n);
    return across(n) ? kids.flatMap(wider) : kids.reduce<IrNode[]>((w, c) => (w[0] && (w[0].box?.w ?? 0) >= (c.box?.w ?? 0) ? w : [c]), []).flatMap(wider);
  };
  const times = (by: By, part: number): By => (part ? by.map((b) => ({ ...b, part: b.part * part })) : []);
  const walk = (n: IrNode, by: By): void => {
    if (n.type === "TEXT" && n.id && by.length) out.push({ nodeId: n.id, by });
    const kids = flow(n), l = n.layout, each = kids.map(wider), all = each.flat(), grow = kids.filter((c) => c.widthMode === "fill").length;
    for (const c of n.children ?? []) {
      const i = kids.indexOf(c);
      if (i < 0 || fixed(n)) { walk(c, by); continue; }
      const at = (v: string | undefined): number => (v === "center" ? 0.5 : v === "flex-end" ? 1 : 0);
      if (!across(n)) { walk(c, [...by, ...times(each[i] ?? [], -at(l?.alignItems))]); continue; }
      // (how much of the row's rounding is taken from what is before this item: by one that fills what is left, by the gaps, or by where the row starts)
      const back = n.widthMode === "hug" ? 0 : grow ? kids.slice(0, i).filter((k) => k.widthMode === "fill").length / grow : l?.justifyContent === "space-between" ? i / Math.max(1, kids.length - 1) : at(l?.justifyContent);
      walk(c, [...by, ...each.slice(0, i).flat(), ...times(all, -back)]);
    }
  };
  walk(root, []);
  return out;
}

/** Pair each layer of the written screen (`root`, its export) with the element of the page its spec node was made from. */
export function tagsFor(root: IrNode, tree: PageMapNode): Tagging {
  const out: Tagging = { tags: [], placed: [], rounded: roundedRows(root), texts: [], tagged: 0, noElement: 0, unmapped: 0, missing: 0, partings: [] };
  const part = (at: string, why: string): void => { if (out.partings.length < 10) out.partings.push(`${at}: ${why}`); };
  const seen = new Set<string>();
  const walk = (e: IrNode, s: PageMapNode, at: string, isRoot: boolean): void => {
    const away = (why: string): void => { out.unmapped += countIr(e); out.missing += countMap(s); part(at, why); };
    if (e.hidden) return away("it is hidden in the file");
    const turned = e.sourceTransform;
    if (turned && (turned.rotation || turned.flipped || turned.skew || turned.transform3d)) return away("it is turned, flipped or skewed in the file");
    if (!KIND_TYPES[s.kind].includes(e.type)) return away(`the spec has a ${s.kind} here, the file a ${e.type}`);
    // a frame's or instance's name is the capture's (a text's is Figma's, from its characters); the root's may be renamed
    if (!isRoot && s.kind !== "text" && s.name !== undefined && e.name !== s.name) return away(`the spec's '${s.name}' is '${e.name}' in the file`);
    if (s.path !== null && typeof e.id === "string" && !seen.has(s.path)) {
      seen.add(s.path);
      out.tags.push({ nodeId: e.id, path: s.path, ...(s.ends ? { ends: s.ends } : {}), ...(s.shot ? { shot: true as const } : {}), ...(s.fit ? { fit: true as const } : {}) });
      out.tagged++;
    } else if (s.text && typeof e.id === "string") out.texts.push({ nodeId: e.id, ...s.text });
    else if (s.kind !== "frame" || (s.name !== ARROW && s.name !== HANDLE && s.name !== WORDS && s.name !== ALIGNED)) out.noElement++; // (a select's arrow, a textarea's handle, is asked of its control; the frame round a text is not the page's)
    // an instance's layers are its component's: the page has none of them
    if (s.kind === "instance") return;
    const ek = e.children || [], sk = s.children || [];
    if (ek.length !== sk.length) {
      out.unmapped += ek.reduce((n, c) => n + countIr(c), 0);
      out.missing += sk.reduce((n, c) => n + countMap(c), 0);
      part(at, `the spec has ${sk.length} layer${sk.length === 1 ? "" : "s"} inside, the file ${ek.length}`);
      return;
    }
    for (const [i, c] of ek.entries()) {
      const [item] = c.children ?? [], at = sk[i]?.aligns, on = at?.y !== undefined ? "y" : "x", side = on === "y" ? "h" : "w", room = c.box?.[side], has = item?.box?.[side], align = c.layout?.alignItems;
      if (at?.[on] !== undefined && item?.id && e.id && typeof room === "number" && typeof has === "number") out.placed.push({ nodeId: item.id, of: e.id, [on]: Math.round((at[on] + (align === "center" ? (room - has) / 2 : align === "flex-end" ? room - has : 0)) * 100) / 100 });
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
 (v.walk === undefined || (isWalkCount(v.walk) && isJsonObject(v.walk) && (v.walk.components === null || Array.isArray(v.walk.components)))) &&
    (v.paints === undefined || v.paints === true) &&
    (v.lost === undefined || (isJsonObject(v.lost) && Object.values(v.lost).every((t) => isJsonObject(t) && typeof t.count === "number" && Array.isArray(t.samples)))) &&
    isJsonObject(vp) && typeof vp.w === "number" && typeof vp.h === "number" && isPageMapNode(v.tree);
}
function isPageMapNode(v: unknown): v is PageMapNode {
  if (!isJsonObject(v) || (v.kind !== "frame" && v.kind !== "text" && v.kind !== "instance")) return false;
  if (v.path !== null && typeof v.path !== "string") return false;
  if (v.name !== undefined && typeof v.name !== "string") return false;
  if (v.drawn !== undefined && !isDrawnButton(v.drawn)) return false;
  if (v.ends !== undefined && !(Array.isArray(v.ends) && v.ends.length === 2 && v.ends.every((n) => typeof n === "number"))) return false;
  if (v.aligns !== undefined && !(isJsonObject(v.aligns) && Object.values(v.aligns).every((n) => typeof n === "number"))) return false;
  if ((v.shot !== undefined && v.shot !== true) || (v.fit !== undefined && v.fit !== true)) return false;
  if (v.text !== undefined && !(isJsonObject(v.text) && typeof v.text.path === "string" && (v.text.run === undefined || typeof v.text.run === "number") && (v.text.box === undefined || typeof v.text.box === "number"))) return false;
  return v.children === undefined || (Array.isArray(v.children) && v.children.every(isPageMapNode));
}
function isDrawnButton(v: unknown): v is DrawnButton {
  return isJsonObject(v) && (v.width === undefined || typeof v.width === "number") && typeof v.color === "string" && (v.radius === undefined || typeof v.radius === "number") && (v.key === undefined || typeof v.key === "string") && isJsonObject(v.computed) &&
    typeof v.computed.color === "string" && Array.isArray(v.computed.widths) && v.computed.widths.length === 4 && v.computed.widths.every((w) => typeof w === "number");
}
/** The tags file of a capture check (capture-verify-run.ts), as `verify-screen --compare --drawn` reads it. */
export function isDrawnFile(v: unknown): v is { drawn?: DrawnRow[]; placed?: PlacedRow[]; rounded?: RoundedRow[] } {
  return isJsonObject(v) && (v.drawn === undefined || (Array.isArray(v.drawn) && v.drawn.every((r) => isJsonObject(r) && typeof r.nodeId === "string" && isDrawnButton(r)))) &&
    (v.placed === undefined || (Array.isArray(v.placed) && v.placed.every((r) => isJsonObject(r) && typeof r.nodeId === "string" && typeof r.of === "string" && [r.x, r.y].every((n) => n === undefined || typeof n === "number")))) &&
    (v.rounded === undefined || (Array.isArray(v.rounded) && v.rounded.every((r) => isJsonObject(r) && typeof r.nodeId === "string" && Array.isArray(r.by) && r.by.every((b) => isJsonObject(b) && typeof b.nodeId === "string" && typeof b.w === "number" && typeof b.part === "number"))));
}

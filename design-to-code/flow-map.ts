// flow-map.ts — the app's screen-flow graph, computed offline from an export on disk: which screen leads to which,
// through which layer and trigger, from which prototype flow start. Usage: --help.
//
// The audit reports one screen's outbound prototype links; nothing joined them across screens, so "which screens
// does this flow reach", "who opens this dialog" and "which exported screen does nothing lead to" had no answer
// short of opening every screen file. This reads every screen the export's index lists (export-reader.ts
// readExportIndex — the one reader of the index), walks each tree's `reactions[].actions[]`, CONDITIONAL blocks
// included, and joins them into one graph.
//
// What counts as an EDGE (a move to another screen): a `node` action whose navigation is navigate, swap or overlay,
// with a destination. `back` and `close` are moves with no fixed destination — counted on the screen, never an edge.
// `scroll_to` and `change_to` stay inside the screen (a scroll, a variant swap) and are not counted; a `url` opens
// outside the app and is listed per screen. A layer hidden in the export still contributes, flagged `hidden` (a
// variant or a conditional can show it). A walk files a SECTION as one layer, but a section is no screen: each frame
// directly inside it (nested sections opened) is a screen of its own, carrying the section's file — teams group screens
// in sections, and a link between two of them is an edge, not a self-loop. A section frame that also has an index row
// of its own (pulled again alone) is read from that row; an unreadable section is a warning, no screen. A destination
// NESTED inside a screen is exported, the edge names the screen that holds it (`inScreen`), and the graph joins there
// (Figma refuses a navigate to a frame nested in a frame — measured live — but the data allows one). A component set,
// a component or a loose text filed beside the screens is listed but is never `unreached` or a dead end. Reachability
// follows the edges from every flow start in the index's `flows` — merged across walks by export-reader.ts; a page whose flows the export
// no longer holds (an earlier walk's, written before page indexes kept them) is named in a warning and its screens are
// left out of `unreached`, never reported unreached from a partial list.
import { exportRoot, readExportIndex } from "../bridge/src/export-reader.ts";
import { readJson } from "../bridge/src/read-json.ts";
import { ifDefined } from "../bridge/src/json-util.ts";
import type { Action, IndexRow, IrNode } from "./types.ts";
import { isScreenDoc, screenRoots } from "./export-shape.ts";
import { walkNodes } from "./visible-tree.ts";
import { namedLayers, unreadableIn } from "../bridge/src/unreadable.ts";
import { cliArity, cliParse, scriptCmd } from "./cli-args.ts";
import { parseArgs } from "node:util";
import { runCli } from "./proc.ts";

/** The navigations that are edges between screens. */
const EDGE_NAVIGATIONS = new Set(["navigate", "swap", "overlay"]);
/** What a section holds that is listed (a loose text, vector or shape in a section is not). */
const LISTED_TYPES = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE", "GROUP"]);
/** The types that are screens: only these (or a row with no type) can be `unreached` or a dead end — a component set,
 *  a component, or a loose top-level text or shape on the page is listed but is no screen. */
const SCREEN_TYPES = new Set(["FRAME", "INSTANCE", "GROUP"]);

export interface FlowEdge {
  from: string;
  fromName: string;
  /** the layer that carries the reaction, in the source screen */
  layer: string;
  layerId: string;
  trigger: string;
  navigation: string;
  to: string;
  toName?: string;
  /** the destination is a screen the export's index lists, or a node inside one this run read */
  exported: boolean;
  /** the destination is a node nested inside this exported screen (the graph joins there) */
  inScreen?: string;
  /** the reaction sits inside a CONDITIONAL action's block */
  conditional?: true;
  /** the layer is hidden in the export */
  hidden?: true;
}
export type FlowLink = Omit<FlowEdge, "from" | "fromName">;
export type FlowInbound = Pick<FlowEdge, "from" | "fromName" | "layer" | "layerId" | "trigger" | "navigation"> & { conditional?: true; hidden?: true };
export interface FlowScreen {
  id: string;
  name: string;
  /** the page's name — not unique (two pages can share one); `pageId` is the identity */
  page?: string;
  pageId?: string;
  /** the screen file, relative to the export root; absent for a destination nobody exported */
  file?: string;
  exported: boolean;
  /** the prototype flows that start here */
  flowStarts?: string[];
  outbound: FlowLink[];
  inbound: FlowInbound[];
  /** distinct destinations this screen opens as an overlay */
  overlays: string[];
  back: number;
  close: number;
  urls: string[];
}
export interface FlowMap {
  exportRoot: string;
  /** pages/index.json was read (false: nothing to map, see `warnings`) */
  indexed: boolean;
  entryPoints: Array<{ flow: string; nodeId: string; page?: string; pageId?: string; exported: boolean; inScreen?: string }>;
  screens: FlowScreen[];
  /** destinations some reaction leads to that the export does not hold, with the screens that lead there */
  notExported: Array<{ id: string; name?: string; referencedBy: string[] }>;
  /** exported screens no flow start reaches (empty when the export has no flows; screens of a page whose flows are not
   *  known are left out — see `warnings`) */
  unreached: string[];
  /** exported screens with no way out: no edge, no back, no close, no url */
  deadEnds: string[];
  summary: { screens: number; exported: number; edges: number; overlays: number; notExported: number; unreached: number; deadEnds: number };
  warnings: string[];
}

interface Found { node: IrNode; action: Action; trigger: string; conditional: boolean; hidden: boolean }
// Every action under a node's reactions, CONDITIONAL blocks expanded (to any depth).
function actionsOf(node: IrNode, hidden: boolean, out: Found[]): void {
  const visit = (a: Action, trigger: string, conditional: boolean): void => {
    if (!a || typeof a !== "object") return;
    out.push({ node, action: a, trigger, conditional, hidden });
    for (const block of Array.isArray(a.conditionalBlocks) ? a.conditionalBlocks : []) {
      const inner = block && Array.isArray(block.actions) ? block.actions : [];
      for (const next of inner) visit(next, trigger, true);
    }
  };
  for (const r of Array.isArray(node.reactions) ? node.reactions : []) {
    if (!r || typeof r !== "object") continue;
    for (const a of Array.isArray(r.actions) ? r.actions : []) visit(a, r.trigger || "unknown", false);
  }
}

export function flowMap(root: string): FlowMap {
  const index = readExportIndex(root);
  const warnings: string[] = [];
  if (!index.indexed) warnings.push(index.rootProblem ? `pages/index.json is unusable: ${index.rootProblem}` : "no pages/index.json under the export root — nothing to map (pass the directory that holds pages/, e.g. design/export)");
  for (const p of index.problems) if (p.error !== index.rootProblem) warnings.push(`${p.file}: ${p.error}`);
  const screens = new Map<string, FlowScreen>();
  const newScreen = (id: string, name: string, exported: boolean, row?: IndexRow): FlowScreen => {
    const s: FlowScreen = { id, name, ...(row && row.page ? { page: row.page } : {}), ...(row && row.pageId ? { pageId: row.pageId } : {}),
      ...(row && row.file ? { file: row.file } : {}), exported, outbound: [], inbound: [], overlays: [], back: 0, close: 0, urls: [] };
    screens.set(id, s);
    return s;
  };
  const edges: FlowEdge[] = [];
  // every node of every exported tree this run read -> the screen that holds it (a link may target a nested frame)
  const holder = new Map<string, string>();
  // the screens inside a SECTION row (the walk files a section as one layer; each frame in it is a screen) -> its row
  const inSection = new Map<string, IndexRow>();
  // a screen's own type (a row's, or a section frame's): component types are listed but are never unreached / dead ends
  const typeOf = new Map<string, string>();
  const rowIds = new Set(index.rows.map((r) => r.id));
  for (const row of index.rows) {
    if (screens.has(row.id) || inSection.has(row.id)) continue;
    const file = index.fileOf(row);
    const read = file === null ? null : readJson(file, isScreenDoc);
    const roots = read && "doc" in read ? screenRoots(read.doc) : [];
    // a section row is no screen: its frames are (nested sections opened too; a loose text or shape in one is not a screen)
    const units: Array<{ node: IrNode | null; id: string; name: string }> = [];
    // A frame with an index row of its own (a later single-screen pull of it) is read from that row, never from the
    // section's older copy of it.
    const open = (n: IrNode): void => {
      if (n.type === "SECTION") { for (const c of Array.isArray(n.children) ? n.children : []) open(c); return; }
      if (LISTED_TYPES.has(String(n.type)) && !rowIds.has(String(n.id))) units.push({ node: n, id: String(n.id), name: n.name });
    };
    const sectionRow = row.type === "SECTION" || (!row.type && roots.length === 1 && roots[0]?.type === "SECTION");
    if (sectionRow) for (const r of roots) open(r); // an unreadable section: a warning below, no screen
    else units.push({ node: null, id: row.id, name: row.name });
    for (const u of units) {
      if (screens.has(u.id)) continue;
      newScreen(u.id, u.name, true, row);
      if (u.node) inSection.set(u.id, row);
      const t = u.node ? u.node.type : row.type;
      if (t) typeOf.set(u.id, String(t));
    }
    if (file === null) { warnings.push(`screen '${row.name}' (${row.id}): its index row's file ${JSON.stringify(row.file ?? null)} does not resolve inside the export — its reactions are not in the map`); continue; }
    if (!read || !("doc" in read)) { warnings.push(`${row.file}: ${read ? read.error : "unreadable"} — its reactions are not in the map`); continue; }
    const lost = unreadableIn(roots).layers.filter((l) => l.cells === undefined);
    if (lost.length) warnings.push(`${row.file}: Figma could not read ${lost.length} layer(s) (${namedLayers(lost)}) — a link on or inside one is not in the map`);
    for (const u of units) {
      const from = screens.get(u.id);
      if (!from) continue;
      const found: Found[] = [];
      walkNodes(u.node ? [u.node] : roots, (n, ctx) => {
        const id = String(n.id);
        if (id !== u.id && !holder.has(id)) holder.set(id, u.id);
        actionsOf(n, ctx.hidden, found);
      });
      collect(from, found);
    }
  }
  function collect(from: FlowScreen, found: Found[]): void {
    for (const f of found) {
      const a = f.action;
      if (a.type === "back") { from.back++; continue; }
      if (a.type === "close") { from.close++; continue; }
      if (a.type === "url") { if (typeof a.url === "string" && !from.urls.includes(a.url)) from.urls.push(a.url); continue; }
      if (a.type !== "node" || typeof a.destinationId !== "string" || !a.destinationId) continue;
      const navigation = a.navigation || "navigate";
      if (!EDGE_NAVIGATIONS.has(navigation)) continue; // scroll_to / change_to stay inside the screen
      const edge: FlowEdge = {
        from: from.id, fromName: from.name, layer: f.node.name, layerId: String(f.node.id), trigger: f.trigger, navigation,
        to: a.destinationId, ...ifDefined("toName", a.destination), exported: false,
        ...(f.conditional ? { conditional: true as const } : {}), ...(f.hidden ? { hidden: true as const } : {}),
      };
      edges.push(edge);
    }
  }
  // exported: an index row or a section's screen, else a node inside a tree read above (known only once every screen was read)
  const where = (id: string): { exported: boolean; inScreen?: string } => {
    if (inSection.has(id) || (index.isExported(id) && screens.has(id))) return { exported: true };
    const inScreen = holder.get(id);
    return inScreen === undefined ? { exported: false } : { exported: true, inScreen };
  };
  for (const e of edges) Object.assign(e, where(e.to));
  for (const e of edges) {
    const { from: _from, fromName: _fromName, ...link } = e;
    const src = screens.get(e.from);
    if (src) {
      src.outbound.push(link);
      if (e.navigation === "overlay" && !src.overlays.includes(e.to)) src.overlays.push(e.to);
    }
    const dst = screens.get(e.inScreen ?? e.to) || newScreen(e.to, e.toName || e.to, false);
    if (!dst.exported && dst.name === dst.id && e.toName) dst.name = e.toName;
    dst.inbound.push({ from: e.from, fromName: e.fromName, layer: e.layer, layerId: e.layerId, trigger: e.trigger, navigation: e.navigation,
      ...(e.conditional ? { conditional: true as const } : {}), ...(e.hidden ? { hidden: true as const } : {}) });
  }
  const entryPoints = index.flows.map((fl) => ({ flow: fl.name, nodeId: fl.nodeId, ...ifDefined("page", fl.page), ...ifDefined("pageId", fl.pageId), ...where(fl.nodeId) }));
  for (const fl of index.flows) {
    const s = screens.get(where(fl.nodeId).inScreen ?? fl.nodeId) || newScreen(fl.nodeId, fl.name, false);
    s.flowStarts = [...(s.flowStarts || []), fl.name];
  }
  // reachability from every flow start, along the edges
  const reached = new Set<string>();
  const queue = index.flows.map((fl) => where(fl.nodeId).inScreen ?? fl.nodeId);
  while (queue.length) {
    const id = queue.shift();
    if (id === undefined || reached.has(id)) continue;
    reached.add(id);
    for (const l of screens.get(id)?.outbound || []) if (!reached.has(l.inScreen ?? l.to)) queue.push(l.inScreen ?? l.to);
  }
  const all = [...screens.values()];
  const exported = all.filter((s) => s.exported);
  if (index.indexed && !index.flows.length) warnings.push("the export carries no prototype flows (pages/index.json `flows`) — `unreached` is empty because there is no start to reach from; add a flow starting point in Figma and re-pull, or read `inbound` (a screen nothing leads to has none)");
  const unknown = index.flowsUnknownPages;
  if (index.indexed && unknown.length) {
    const pages = unknown.map((p) => `'${p.page ?? "(no page)"}'${p.pageId ? ` (${p.pageId})` : ""}`).join(", ");
    warnings.push(`the prototype flows of page(s) ${pages} are not in the export (a later walk replaced the root index's flows, or only single-screen pulls filed the page) — their screens are left out of \`unreached\`; re-walk those pages (--page, or --all-pages) to map their flow starts`);
  }
  const flowsUnknown = new Set(index.rows.filter((r) => !index.flowsKnown(r)).map((r) => r.id));
  const unknownFlows = (id: string): boolean => flowsUnknown.has(inSection.get(id)?.id ?? id);
  // a component set / component / loose text filed beside the screens is not a screen: never unreached, never a dead end
  const screensOnly = exported.filter((s) => { const t = typeOf.get(s.id); return t === undefined || SCREEN_TYPES.has(t); });
  const unreached = index.flows.length ? screensOnly.filter((s) => !reached.has(s.id) && !unknownFlows(s.id)).map((s) => s.id) : [];
  const deadEnds = screensOnly.filter((s) => !s.outbound.length && !s.back && !s.close && !s.urls.length).map((s) => s.id);
  const notExported = all.filter((s) => !s.exported && s.inbound.length).map((s) => ({ id: s.id, ...(s.name !== s.id ? { name: s.name } : {}), referencedBy: [...new Set(s.inbound.map((i) => i.from))] }));
  return {
    exportRoot: root, indexed: index.indexed, entryPoints, screens: all, notExported, unreached, deadEnds,
    summary: { screens: all.length, exported: exported.length, edges: edges.length, overlays: edges.filter((e) => e.navigation === "overlay").length, notExported: notExported.length, unreached: unreached.length, deadEnds: deadEnds.length },
    warnings,
  };
}

// A mermaid label: quotes and brackets would end it early.
const label = (s: string): string => s.replace(/["[\]{}<>|]/g, " ").trim() || "?";
/** A short human summary: the graph as a mermaid flowchart, then the lists. */
export function flowMarkdown(m: FlowMap): string {
  const ids = new Map<string, string>();
  const idOf = (id: string): string => { let k = ids.get(id); if (!k) { k = `s${ids.size + 1}`; ids.set(id, k); } return k; };
  const nameOf = new Map(m.screens.map((s) => [s.id, s.name]));
  const L: string[] = ["# Screen flow", "", `${m.summary.exported} exported screen(s), ${m.summary.edges} edge(s) (${m.summary.overlays} overlay), ${m.entryPoints.length} flow start(s).`, ""];
  L.push("```mermaid", "flowchart LR");
  for (const s of m.screens) {
    const text = label(s.name) + (s.exported ? "" : " (not exported)");
    L.push(`  ${idOf(s.id)}${s.exported ? `["${text}"]` : `(["${text}"])`}`);
  }
  for (const s of m.screens) {
    const seen = new Set<string>();
    for (const l of s.outbound) {
      const to = l.inScreen ?? l.to;
      const key = l.navigation + "|" + to;
      if (seen.has(key)) continue;
      seen.add(key);
      L.push(`  ${idOf(s.id)} ${l.navigation === "overlay" ? "-.->" : "-->"}|${l.navigation}| ${idOf(to)}`);
    }
  }
  L.push("```", "");
  const list = (title: string, rows: string[]): void => { if (rows.length) L.push(`## ${title}`, "", ...rows.map((r) => `- ${r}`), ""); };
  const named = (id: string): string => `${nameOf.get(id) ?? id} (${id})`;
  list("Flow starts", m.entryPoints.map((e) => `${e.flow} → ${named(e.nodeId)}${e.inScreen ? ` in ${named(e.inScreen)}` : ""}${e.exported ? "" : " — NOT exported"}`));
  list("Overlays", m.screens.filter((s) => s.overlays.length).map((s) => `${named(s.id)} opens ${s.overlays.map(named).join(", ")}`));
  list("Destinations not exported", m.notExported.map((n) => `${named(n.id)} — from ${n.referencedBy.map(named).join(", ")}`));
  list("Exported screens no flow reaches", m.unreached.map(named));
  list("Dead ends (no way out)", m.deadEnds.map(named));
  list("Warnings", m.warnings);
  return L.join("\n");
}

// CLI: bun design-to-code/flow-map.ts [<design/export dir>] [--md]
export function main(argv: string[]): number {
  const usage = `usage: ${scriptCmd("flow-map")} [<design/export dir>] [--md]
  the screen-flow graph of the export (default: FIGMA_EXPORT_DIR, else this project's design/export) as JSON:
  entryPoints, screens[] with outbound/inbound edges and overlays, notExported, unreached, deadEnds
  --md  print a short markdown summary with a mermaid flowchart instead of the JSON`;
  const options = { md: { type: "boolean" }, help: { type: "boolean", short: "h" } } as const;
  const { values, positionals } = cliParse("flow-map", argv, options, usage, 2, (args) => parseArgs({ args, options, allowPositionals: true }));
  if (values.help) { console.log(usage); return 0; }
  if (!cliArity("flow-map", positionals, 0, 1, usage)) return 2;
  const root = exportRoot(positionals[0]);
  const m = flowMap(root);
  if (!m.indexed) {
    console.error(`error  ${m.warnings[0] ?? "no export index"} (${root})`);
    return 1;
  }
  for (const w of m.warnings) console.error(`warn   ${w}`);
  process.stdout.write((values.md ? flowMarkdown(m) : JSON.stringify(m, null, 2)) + "\n");
  return 0;
}

if (import.meta.main) runCli(main, { name: "flow-map" }); // exitCode, never exit(): every printed line drains first (proc.ts)

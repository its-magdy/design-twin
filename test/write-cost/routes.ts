// The routes: how an agent does each job through the MCP tools. The suite measures every route of every job.
//
// The baseline is `four-op`: today's figma_write with the four ops it started with (createFrame, createText, setFill,
// setText), plus the read tools to find ids. A route makes the calls a careful agent would make and reads their
// replies for what it needs (the ids a write returns, the nodes an outline lists); the agent's own reasoning is not
// modelled, only what crosses the tool boundary, which is what the measurement counts.
//
// The four-op route's rules, the same for every job:
//   - creating builds a tree level by level: one figma_write per level (a node's parentId is only known once the
//     write that made the parent has answered), at most 50 ops per call (figma_write's cap), every level of every
//     new screen batched together;
//   - a colour the file has as a variable is sent as its raw hex (the four ops cannot bind a variable);
//   - finding reads an outline (figma_export_url) of each screen it has to search, after figma_list_pages when the
//     job names no screen;
//   - a new screen is checked by one outline read of its root; a change to existing nodes is checked by the write's
//     own reply (ok, with the applied ids: the plugin fails an op it could not apply), so it costs no read.
//
// Adding a route (a later ticket): write its `jobs` entries (the jobs it has a cheaper way for) and add it to ROUTES.
// The suite runs it on the same fixtures, checks the file afterwards, and prints its cost beside the baseline; record
// its numbers with `bun test/write-cost.test.ts --record`.
import fs from "node:fs";
import path from "node:path";
import type { Phase } from "./meter.ts";
import { isFrame, type Briefs, type CapturedNode, type JobId, type Kit, type KitScreen, type StarterKit, type Token, type Want, type WantFill } from "./jobs.ts";
import { BRAND } from "./jobs.ts";

export interface Reply { text: string; isError: boolean }
/** The agent's side of the MCP connection: one tool call, measured. `file` is the agent's own file tool (Write, Edit)
 *  on the directory the MCP server runs in (`dir`): measured like a tool call, its reply the tool's usual line. Its
 *  `file_path` is relative to `dir` (the temp dir's own path differs from machine to machine, and would change the count). */
export interface Session {
  call(tool: string, args: Record<string, unknown>, phase: Phase): Promise<Reply>;
  file(tool: "Write" | "Edit", args: { file_path: string; content?: string; old_string?: string; new_string?: string }, phase: Phase): Reply;
  dir: string;
}
export type RouteRun<J extends JobId> = (s: Session, brief: Briefs[J]) => Promise<void>;
export interface Route {
  /** the route's name in the table and in baseline.json */
  name: string;
  /** the ticket that adds it */
  ticket: string;
  /** the jobs it has a way for (a job it leaves out is not run for it) */
  jobs: { [J in JobId]?: RouteRun<J> };
}

// ---- reading replies the way an agent does
/** A tool reply that is an error stops the route: the job failed. */
function must(r: Reply, what: string): string {
  if (r.isError) throw new Error(`${what} failed: ${r.text.slice(0, 400)}`);
  return r.text;
}
/** The ids a figma_write reply lists, in op order. */
function appliedIds(text: string): string[] {
  const r = JSON.parse(text) as { ok?: boolean; applied?: Array<{ id?: string }> };
  if (r.ok !== true || !Array.isArray(r.applied)) throw new Error(`figma_write did not apply: ${text.slice(0, 400)}`);
  return r.applied.map((a) => a.id ?? "");
}

/** One node line of an outline (bridge/src/outline.ts): `[TYPE] "name" #id … "text" … fill=#hex …`, indented two
 *  spaces per level. `$X` table references are expanded first. */
export interface OutlineNode { depth: number; type: string; name: string | null; id: string; text: string | null; fill: string | null; mainId: string | null; parent: OutlineNode | null }
export function parseOutline(text: string): OutlineNode[] {
  const lines = text.split("\n");
  const cut = lines.indexOf("---");
  const table = new Map<string, string>();
  for (const l of lines.slice(0, Math.max(cut, 0))) {
    const m = /^\$(\w+) (.*)$/.exec(l);
    if (m?.[1] !== undefined && m[2] !== undefined) table.set(m[1], m[2]);
  }
  const out: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  for (const raw of lines.slice(cut + 1)) {
    const l = raw.replace(/\$(\w+)/g, (all, k: string) => table.get(k) ?? all);
    const m = /^( *)\[(\w+)\](?: ("(?:[^"\\]|\\.)*"))? #(\S+)(.*)$/.exec(l);
    if (!m || m[2] === undefined || m[4] === undefined) continue;
    const depth = (m[1] ?? "").length / 2;
    const rest = m[5] ?? "";
    const quoted = /("(?:[^"\\]|\\.)*")/.exec(rest)?.[1];
    while (stack.length > depth) stack.pop();
    const n: OutlineNode = {
      depth, type: m[2], name: m[3] !== undefined ? (JSON.parse(m[3]) as string) : null, id: m[4],
      text: m[2] === "TEXT" && quoted !== undefined ? (JSON.parse(quoted) as string) : null,
      fill: /\bfill=(#[0-9a-fA-F]{6,8})/.exec(rest)?.[1]?.toLowerCase() ?? null,
      mainId: /→ \{name:"(?:[^"\\]|\\.)*",id:"([^"]+)"/.exec(rest)?.[1] ?? null,
      parent: stack.at(-1) ?? null,
    };
    out.push(n);
    stack.push(n);
  }
  return out;
}
const readOutline = async (s: Session, id: string, phase: Phase): Promise<OutlineNode[]> =>
  parseOutline(must(await s.call("figma_export_url", { url: id }, phase), `the outline of ${id}`));
/** The top-level frames of every page, from figma_list_pages (its default depth lists them). */
async function listScreens(s: Session): Promise<Array<{ id: string; name: string; type: string }>> {
  const r = JSON.parse(must(await s.call("figma_list_pages", {}, "find"), "figma_list_pages")) as { pages: Array<{ frames?: Array<{ id: string; name: string; type: string }> }> };
  return r.pages.flatMap((p) => p.frames ?? []).filter((f) => f.type === "FRAME");
}

// ---- the four ops
const chunks = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const MAX_OPS = 50;
/** A colour as the four ops can send it: raw hex, a variable as the colour it holds. */
const rawHex = (f: WantFill): string => (typeof f === "string" ? f : f.variable === BRAND.name ? BRAND.hex : "#000000");
function createOp(w: Want, parentId: string | undefined): Record<string, unknown> {
  const parent = parentId !== undefined ? { parentId } : {};
  if (!isFrame(w)) return { op: "createText", text: w.text, ...(w.size !== undefined ? { fontSize: w.size } : {}), ...(w.fill !== undefined ? { fill: rawHex(w.fill) } : {}), ...parent };
  return {
    op: "createFrame", name: w.frame,
    ...(w.w !== undefined && w.h !== undefined ? { width: w.w, height: w.h } : {}),
    ...(w.layout ? { layoutMode: w.layout } : {}), ...(w.gap !== undefined ? { itemSpacing: w.gap } : {}),
    ...(w.padding ? { padding: w.padding } : {}), ...(w.fill !== undefined ? { fill: rawHex(w.fill) } : {}),
    ...parent,
  };
}
/** Build each tree, one write per level (several per level past 50 ops); the roots' ids, in order. */
async function buildLevels(s: Session, roots: ReadonlyArray<{ want: Want; parentId?: string }>): Promise<string[]> {
  let level = roots.map((r) => ({ want: r.want, parentId: r.parentId }));
  const rootIds: string[] = [];
  for (let depth = 0; level.length; depth++) {
    const next: typeof level = [];
    for (const chunk of chunks(level, MAX_OPS)) {
      const ids = appliedIds(must(await s.call("figma_write", { ops: chunk.map((c) => createOp(c.want, c.parentId)) }, "write"), "figma_write"));
      chunk.forEach((c, i) => {
        const id = ids[i] ?? "";
        if (depth === 0) rootIds.push(id);
        if (isFrame(c.want)) for (const k of c.want.children ?? []) next.push({ want: k, parentId: id });
      });
    }
    level = next;
  }
  return rootIds;
}
/** One op per node, in calls of at most 50. */
async function patch(s: Session, ops: ReadonlyArray<Record<string, unknown>>): Promise<void> {
  if (!ops.length) throw new Error("nothing to change was found");
  for (const chunk of chunks(ops, MAX_OPS)) appliedIds(must(await s.call("figma_write", { ops: chunk }, "write"), "figma_write"));
}

/** `want` with each token colour as the raw hex it shows in the first mode (the four ops cannot make or bind one). */
function rawTokens(w: Want, tokens: readonly Token[]): Want {
  const light = (name: string): string => {
    for (let t = tokens.find((x) => x.name === name), hops = 0; t && hops < 5; hops++) {
      const v = t.values[0];
      if (typeof v === "string") return v;
      t = typeof v === "object" ? tokens.find((x) => x.name === v.aliasOf) : undefined;
    }
    return "#000000";
  };
  const fill = w.fill === undefined ? {} : { fill: (typeof w.fill === "string" ? w.fill : light(w.fill.variable)) as `#${string}` };
  if (!isFrame(w)) return { ...w, ...fill };
  return { ...w, ...fill, ...(w.children ? { children: w.children.map((k) => rawTokens(k, tokens)) } : {}) };
}

/** The blank file's screen as plain frames and texts, its colours the tokens' (what the four ops can build). */
function screenWant(sc: KitScreen): Want {
  const label = (text: string, size: number, token: string): Want => ({ text, size, fill: { variable: token } });
  return {
    frame: sc.frame, layout: "VERTICAL", w: 390, h: 844, gap: 16, padding: [48, 24, 48, 24], fill: { variable: "color/bg" },
    children: [
      label(sc.title, 28, "color/text"),
      { frame: "Card", layout: "VERTICAL", w: 342, h: 96, gap: 4, padding: [16, 16, 16, 16], fill: { variable: "color/bg" }, children: [label(sc.card.title, 18, "color/text"), label(sc.card.body, 14, "color/muted")] },
      ...sc.inputs.map((p): Want => ({ frame: "Input", layout: "HORIZONTAL", w: 342, h: 44, padding: [0, 12, 0, 12], fill: { variable: "color/bg" }, children: [label(p, 16, "color/muted")] })),
      { frame: "Button", layout: "HORIZONTAL", w: 180, h: 44, gap: 8, padding: [10, 16, 10, 16], fill: { variable: "color/brand" }, children: [label(sc.button.label, 16, "color/on-brand")] },
    ],
  };
}

/** A captured page's spec as the four ops can build it: frames with their size, auto-layout direction, gap, padding and
 *  colour, texts with their size and colour (an image cannot be placed). */
function wantOfSpec(n: CapturedNode): Want {
  const solid = (n.fills ?? []).find((p) => p.type === "solid")?.color;
  if (n.text !== undefined) {
    return { text: n.text, ...(n.font?.size !== undefined ? { size: n.font.size } : {}), ...(n.font?.color !== undefined ? { fill: n.font.color } : {}) };
  }
  const l = n.layout?.display === "flex" ? n.layout : undefined;
  const p = l?.padding;
  return {
    frame: n.name ?? "Frame", ...(n.box ? { w: n.box.w, h: n.box.h } : {}),
    ...(l ? { layout: l.flexDirection === "column" ? "VERTICAL" as const : "HORIZONTAL" as const } : {}),
    ...(l?.gap !== undefined ? { gap: l.gap } : {}),
    ...(p && p.length === 4 ? { padding: [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] ?? 0] as const } : {}),
    ...(solid !== undefined ? { fill: solid } : {}),
    ...(n.children?.length ? { children: n.children.map(wantOfSpec) } : {}),
  };
}

export const fourOp: Route = {
  name: "four-op",
  ticket: "baseline",
  jobs: {
    // No variables can be made: the screen is built level by level in the colours the tokens would have shown.
    "start-from-nothing": async (s, b) => {
      const [root] = await buildLevels(s, [{ want: rawTokens(b.want, b.tokens) }]);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
    // No variables or components can be made: the screen is built level by level, each part spelled out, in raw colours.
    "blank-file": async (s, b) => {
      const [root] = await buildLevels(s, [{ want: rawTokens(screenWant(b.screen), b.tokens) }]);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
    "new-screen": async (s, b) => {
      // A root with no parentId lands on the current page, which is the brief's page.
      const [root] = await buildLevels(s, [{ want: b.want }]);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
    "similar-screens": async (s, b) => {
      await readOutline(s, b.sourceId, "find"); // what the existing screen is made of
      const roots = await buildLevels(s, b.want.map((want) => ({ want })));
      for (const id of roots) await readOutline(s, id, "verify");
    },
    "fix-one-node": async (s, b) => {
      const hit = (await readOutline(s, b.screenId, "find")).filter((n) => n.text === b.wrong);
      await patch(s, hit.map((n) => ({ op: "setText", nodeId: n.id, text: b.right })));
    },
    "same-change-many": async (s, b) => {
      const ops: Array<Record<string, unknown>> = [];
      for (const screen of await listScreens(s)) {
        for (const n of await readOutline(s, screen.id, "find")) if (n.text === b.from) ops.push({ op: "setText", nodeId: n.id, text: b.to });
      }
      await patch(s, ops);
    },
    "colour-update": async (s, b) => {
      const ops: Array<Record<string, unknown>> = [];
      for (const screen of await listScreens(s)) {
        for (const n of await readOutline(s, screen.id, "find")) if (n.fill === b.from) ops.push({ op: "setFill", nodeId: n.id, color: b.to });
      }
      await patch(s, ops);
    },
    "fix-round": async (s, b) => {
      const [root] = await buildLevels(s, [{ want: b.want }]);
      const hit = root === undefined ? [] : (await readOutline(s, root, "verify")).filter((n) => n.text === b.wrong);
      for (const chunk of chunks(hit.map((n) => ({ op: "setText", nodeId: n.id, text: b.right })), MAX_OPS)) appliedIds(must(await s.call("figma_write", { ops: chunk }, "fix"), "figma_write"));
    },
    "repeated-part": async (s, b) => {
      // The part sits inside an instance: the instance's line names its main component, whose outline has the part.
      const part = (await readOutline(s, b.screenId, "find")).find((n) => n.name === b.part);
      let inst = part?.parent ?? null;
      while (inst && inst.mainId === null) inst = inst.parent;
      if (!inst?.mainId) throw new Error(`no instance on the screen holds a "${b.part}"`);
      const inMain = (await readOutline(s, inst.mainId, "find")).filter((n) => n.name === b.part);
      await patch(s, inMain.map((n) => ({ op: "setFill", nodeId: n.id, color: b.to })));
    },
    // The agent types the captured page node by node (what it would do reading the page itself), level by level, in
    // raw colours; its pictures cannot be placed.
    "capture-page": async (s, b) => {
      const [root] = await buildLevels(s, [{ want: wantOfSpec(b.spec) }]);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
    // The same, bound: the four ops can make no variable, bind none and place no instance — the page typed node by node.
    "capture-bind": async (s, b) => {
      const [root] = await buildLevels(s, [{ want: wantOfSpec(b.spec) }]);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
  },
};

// ---- the tree spec (#164): a new screen is one createTree op, so a screen of any depth is one write
/** `want` as a tree spec node (bridge/src/tree-spec.ts): the read export's field names. Colours are raw hex, as in the
 *  four-op route (binding a variable comes with design-system references). */
function treeOf(w: Want): Record<string, unknown> {
  const fills = w.fill !== undefined ? { fills: [{ type: "solid", color: rawHex(w.fill) }] } : {};
  if (!isFrame(w)) return { text: w.text, ...(w.name !== undefined ? { name: w.name } : {}), ...(w.size !== undefined ? { font: { size: w.size } } : {}), ...fills };
  const layout = w.layout ? {
    layout: { display: "flex", flexDirection: w.layout === "VERTICAL" ? "column" : "row", ...(w.gap !== undefined ? { gap: w.gap } : {}), ...(w.padding ? { padding: [...w.padding] } : {}) },
  } : {};
  return {
    name: w.frame, ...(w.w !== undefined && w.h !== undefined ? { box: { w: w.w, h: w.h } } : {}), ...layout, ...fills,
    ...(w.children?.length ? { children: w.children.map(treeOf) } : {}),
  };
}
/** Every screen in one figma_write (one createTree op each, at most 50 per call); the roots' ids, in order. */
async function buildTrees(s: Session, wants: readonly Want[]): Promise<string[]> {
  const ids: string[] = [];
  for (const chunk of chunks(wants, MAX_OPS)) {
    ids.push(...appliedIds(must(await s.call("figma_write", { ops: chunk.map((w) => ({ op: "createTree", tree: treeOf(w) })) }, "write"), "figma_write")));
  }
  return ids;
}

export const treeSpec: Route = {
  name: "tree-spec",
  ticket: "#164",
  jobs: {
    "new-screen": async (s, b) => {
      const [root] = await buildTrees(s, [b.want]);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
    "similar-screens": async (s, b) => {
      await readOutline(s, b.sourceId, "find");
      for (const id of await buildTrees(s, b.want)) await readOutline(s, id, "verify");
    },
  },
};

// ---- design-system references (#165): the same tree spec, composed from the file's design system by name
/** `want` as a tree spec that names the kit: a frame the kit has as a component (its texts named after the
 *  component's TEXT properties) becomes an instance with those property values, and a colour variable is named on
 *  the paint instead of sent as its hex. Everything else is as treeOf writes it. */
function dsTreeOf(w: Want, kit: Kit): Record<string, unknown> {
  const fills = w.fill === undefined ? {} : { fills: [typeof w.fill === "string" ? { type: "solid", color: w.fill } : { type: "solid", tokens: { color: w.fill.variable } }] };
  if (!isFrame(w)) {
    const { fill: _raw, ...text } = w;
    return { ...treeOf(text), ...fills };
  }
  // A frame the kit has as a component, whose children are exactly texts its TEXT properties drive: an instance. Its
  // look (sizes, layout, the texts' colours) comes from the component.
  const props = kit.components[w.frame];
  const kids = w.children ?? [];
  const values: Array<[string, string]> = [];
  for (const k of kids) if (!isFrame(k) && k.name !== undefined && props?.includes(k.name)) values.push([k.name, k.text]);
  if (props && kids.length && values.length === kids.length) return { component: w.frame, props: Object.fromEntries(values) };
  const { fill: _raw, children: _kids, ...frame } = w;
  return { ...treeOf(frame), ...fills, ...(kids.length ? { children: kids.map((k) => dsTreeOf(k, kit)) } : {}) };
}

export const dsRefs: Route = {
  name: "ds-refs",
  ticket: "#165",
  jobs: {
    "new-screen": async (s, b) => {
      const r = must(await s.call("figma_write", { ops: [{ op: "createTree", tree: dsTreeOf(b.want, b.kit) }] }, "write"), "figma_write");
      const [root] = appliedIds(r);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
  },
};

// ---- patch by id (#168): an existing node changed by id through one typed op. Finding the node still takes the
// outline read (the job names a screen, not a node); the change is one `patch` op whose `set` names the read export's
// field, and its reply is checked like the four-op route's: ok, with the node's id.
export const patchById: Route = {
  name: "patch",
  ticket: "#168",
  jobs: {
    "fix-one-node": async (s, b) => {
      const hit = (await readOutline(s, b.screenId, "find")).filter((n) => n.text === b.wrong);
      await patch(s, hit.map((n) => ({ op: "patch", nodeId: n.id, set: { text: b.right } })));
    },
    // The screen as one tree, its check the outline read, the fix a patch of the node the outline names.
    "fix-round": async (s, b) => {
      const [root] = await buildTrees(s, [b.want]);
      const hit = root === undefined ? [] : (await readOutline(s, root, "verify")).filter((n) => n.text === b.wrong);
      if (!hit.length) throw new Error("the check found nothing to fix");
      appliedIds(must(await s.call("figma_write", { ops: hit.map((n) => ({ op: "patch", nodeId: n.id, set: { text: b.right } })) }, "fix"), "figma_write"));
    },
  },
};

// ---- spec from disk, re-sent in place (#167): the agent keeps the screen's spec in a file (one Write), lands it by
// path, and fixes it by editing the file (one small Edit) and sending the same path again. The spec carries a key, so
// the second send updates the screen it built (same ids) and replies with only what changed. The file's Write is
// counted as the agent's output; a spec a script produced would not cost even that.
export const keyedFile: Route = {
  name: "keyed-file",
  ticket: "#167",
  jobs: {
    "fix-round": async (s, b) => {
      const file = "settings.spec.json";
      s.file("Write", { file_path: file, content: JSON.stringify({ key: "settings", ...treeOf(b.want) }) }, "write");
      const [root] = appliedIds(must(await s.call("figma_write", { ops: [{ op: "createTree", treeFile: file }] }, "write"), "figma_write"));
      const hit = root === undefined ? [] : (await readOutline(s, root, "verify")).filter((n) => n.text === b.wrong);
      if (!hit.length) throw new Error("the check found nothing to fix");
      s.file("Edit", { file_path: file, old_string: b.wrong, new_string: b.right }, "fix");
      const r = JSON.parse(must(await s.call("figma_write", { ops: [{ op: "createTree", treeFile: file }] }, "fix"), "figma_write")) as { applied?: Array<{ id?: string; changed?: Array<{ fields: string[] }> }> };
      const fixed = r.applied?.[0];
      if (!fixed || fixed.id !== root || fixed.changed?.length !== hit.length) throw new Error(`the re-send did not update the screen in place: ${JSON.stringify(r).slice(0, 300)}`);
    },
  },
};

// ---- source edits (#172): change the design-system source once and let Figma carry it. The colour update is one
// setVariable naming the variable from the brief (its collection has one mode, so `value`), no read at all; the fault
// in a repeated part is found as the four-op route finds it (the screen's outline names the instance's main component,
// whose outline names the part) and fixed by one patch of the main component's layer, which every instance follows.
export const sourceEdit: Route = {
  name: "source-edit",
  ticket: "#172",
  jobs: {
    "colour-update": async (s, b) => {
      appliedIds(must(await s.call("figma_write", { ops: [{ op: "setVariable", variable: b.variable, value: b.to }] }, "write"), "figma_write"));
    },
    "repeated-part": async (s, b) => {
      const part = (await readOutline(s, b.screenId, "find")).find((n) => n.name === b.part);
      let inst = part?.parent ?? null;
      while (inst && inst.mainId === null) inst = inst.parent;
      if (!inst?.mainId) throw new Error(`no instance on the screen holds a "${b.part}"`);
      const inMain = (await readOutline(s, inst.mainId, "find")).filter((n) => n.name === b.part);
      await patch(s, inMain.map((n) => ({ op: "patch", nodeId: n.id, set: { fills: [{ type: "solid", color: b.to }] } })));
    },
  },
};

// ---- clone and patch, and repetition (#169): several similar screens are copies of the one the file has, each sending
// only its differences — the texts that read otherwise, by the ids the source's outline gave (one read, as the four-op
// route makes) — all in one figma_write. A new screen's runs of instances of one component are one row table each.
/** Every text of `w`, in document order. */
const textsOfWant = (w: Want): string[] => (isFrame(w) ? (w.children ?? []).flatMap(textsOfWant) : [w.text]);
/** `node` (a tree spec from dsTreeOf) with every run of two or more instances of one component, setting the same
 *  properties, written as one instance with a table of rows. */
function withRows(node: Record<string, unknown>): Record<string, unknown> {
  const kids = Array.isArray(node.children) ? (node.children as Array<Record<string, unknown>>).map(withRows) : null;
  if (!kids) return node;
  const out: Array<Record<string, unknown>> = [];
  const plain = (k: Record<string, unknown>): boolean => typeof k.component === "string" && Object.keys(k).every((f) => f === "component" || f === "props");
  const columnsOf = (k: Record<string, unknown>): string[] => Object.keys(k.props ?? {});
  for (let i = 0; i < kids.length;) {
    const first = kids[i];
    if (!first) break;
    let j = i + 1;
    while (j < kids.length && plain(first) && plain(kids[j] ?? {}) && kids[j]?.component === first.component && columnsOf(kids[j] ?? {}).join() === columnsOf(first).join()) j++;
    if (j - i < 2) { out.push(first); i++; continue; }
    const columns = columnsOf(first);
    out.push({ component: first.component, columns, rows: kids.slice(i, j).map((k) => columns.map((c) => ((k.props ?? {}) as Record<string, unknown>)[c])) });
    i = j;
  }
  return { ...node, children: out };
}

export const cloneRepeat: Route = {
  name: "clone-repeat",
  ticket: "#169",
  jobs: {
    "new-screen": async (s, b) => {
      const r = must(await s.call("figma_write", { ops: [{ op: "createTree", tree: withRows(dsTreeOf(b.want, b.kit)) }] }, "write"), "figma_write");
      const [root] = appliedIds(r);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
    "similar-screens": async (s, b) => {
      const texts = (await readOutline(s, b.sourceId, "find")).filter((n) => n.type === "TEXT");
      const ops = b.want.map((want) => {
        const wanted = textsOfWant(want);
        if (!isFrame(want) || wanted.length !== texts.length) throw new Error("the screen to make is not shaped like the source");
        const edits: Record<string, { text: string }> = {};
        texts.forEach((n, i) => { const t = wanted[i]; if (t !== undefined && n.text !== t) edits[n.id] = { text: t }; });
        return { op: "createTree", tree: { clone: b.sourceId, name: want.frame, edits } };
      });
      for (const id of appliedIds(must(await s.call("figma_write", { ops }, "write"), "figma_write"))) await readOutline(s, id, "verify");
    },
  },
};

// ---- a design system from nothing (#181): the whole token table is one createVariables op (primitives, and the
// semantic colours aliasing them per mode), and the screen is one createTree in the same figma_write that names those
// tokens: the ops after a create table resolve what it makes. One write, then the outline read of the new screen.
export const createTokens: Route = {
  name: "create-tokens",
  ticket: "#181",
  jobs: {
    "start-from-nothing": async (s, b) => {
      const table = { op: "createVariables", collection: b.collection, modes: b.modes, variables: b.tokens.map((t) => [t.name, t.type, ...t.values]) };
      const r = must(await s.call("figma_write", { ops: [table, { op: "createTree", tree: dsTreeOf(b.want, { components: {}, variables: [] }) }] }, "write"), "figma_write");
      const [, root] = appliedIds(r);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
  },
};

// ---- the same theme seeded from the project's code tokens (#182): the project already holds them as a DTCG file
// (tokens.dtcg.json, its modes in $extensions["figma.com"].modes), so the agent names the file and no token value
// crosses the tool boundary. The file is the project's, not the agent's work: it is put there unmeasured. One write
// (seedTokens, then the screen naming the tokens), then the outline read of the new screen.
/** A brief's tokens as a DTCG tree, the way design-to-code's toDTCG writes them: groups by `/`, aliases as {a.b}. */
function dtcgOf(b: Briefs["start-from-nothing"]): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  const cell = (v: Token["values"][number]): unknown => (typeof v === "object" ? "{" + v.aliasOf.split("/").join(".") + "}" : v);
  for (const t of b.tokens) {
    const segs = t.name.split("/");
    let node = root;
    for (const seg of segs.slice(0, -1)) {
      const next = node[seg];
      node = typeof next === "object" && next !== null ? (next as Record<string, unknown>) : (node[seg] = {});
    }
    const modes: Record<string, unknown> = {};
    b.modes.forEach((m, i) => { modes[m] = cell(t.values[i] ?? t.values[0] ?? 0); });
    node[segs[segs.length - 1] ?? t.name] = { $type: t.type, $value: cell(t.values[0] ?? 0), $extensions: { "figma.com": { modes } } };
  }
  return root;
}
export const seedTokens: Route = {
  name: "seed-tokens",
  ticket: "#182",
  jobs: {
    "start-from-nothing": async (s, b) => {
      fs.writeFileSync(path.join(s.dir, "tokens.dtcg.json"), JSON.stringify(dtcgOf(b), null, 2));
      const r = must(await s.call("figma_write", { ops: [{ op: "seedTokens", file: "tokens.dtcg.json", collection: b.collection }, { op: "createTree", tree: dsTreeOf(b.want, { components: {}, variables: [] }) }] }, "write"), "figma_write");
      const [, root] = appliedIds(r);
      if (root !== undefined) await readOutline(s, root, "verify");
    },
  },
};

// ---- a blank file's starter kit (#176): the tokens and every component that names no other in the first figma_write
// (a spec may bind a variable a table of the same batch makes), the Button set — whose icon is an instance of a kit icon,
// so it is made in a later call — in the second, and the screen, composed of the kit's instances by name, in the third.
// Then the outline read of the screen.
const fill = (token: string): Record<string, unknown> => ({ fills: [{ type: "solid", tokens: { color: token } }] });
/** A plus and an arrow, as an icon set's SVG files hold them (24×24, one stroked path). */
const ICONS = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
];
function kitOps(k: StarterKit): { first: Array<Record<string, unknown>>; button: Record<string, unknown> } {
  // Each icon a real drawing (#177): its SVG markup, every paint of it bound to the text colour.
  const icon = (name: string, i: number): Record<string, unknown> => ({ op: "createTree", tree: { type: "COMPONENT", name, box: { w: 24, h: 24 }, children: [{ name: "Glyph", svg: ICONS[i % ICONS.length], tokens: { color: "color/text" } }] } });
  const input = { op: "createTree", tree: {
    type: "COMPONENT", name: k.input.name, box: { w: 342, h: 44 }, radius: 8, ...fill("color/bg"), strokes: { colors: ["#d4d4d8"], weight: 1 }, tokens: { strokes: "color/border" },
    layout: { display: "flex", alignItems: "center", padding: [0, 12, 0, 12] }, props: { Placeholder: { type: "TEXT", default: k.input.placeholder } },
    children: [{ name: "Placeholder", text: k.input.placeholder, font: { size: 16 }, ...fill("color/muted"), propRefs: { characters: "Placeholder" } }],
  } };
  const card = { op: "createTree", tree: {
    type: "COMPONENT", name: k.card.name, box: { w: 342, h: 96 }, radius: 12, ...fill("color/bg"), layout: { display: "flex", flexDirection: "column", gap: 4, padding: [16, 16, 16, 16] },
    props: { Title: { type: "TEXT", default: k.card.title }, Body: { type: "TEXT", default: k.card.body } },
    children: [
      { name: "Title", text: k.card.title, font: { size: 18 }, ...fill("color/text"), propRefs: { characters: "Title" } },
      { name: "Body", text: k.card.body, font: { size: 14 }, ...fill("color/muted"), propRefs: { characters: "Body" } },
    ],
  } };
  // One row per size × state: a small button is tighter, a hovered one darker.
  const rows = k.button.sizes.flatMap((size, i) => k.button.states.map((state, j) => {
    const over: Record<string, unknown> = {};
    if (i > 0) { over.layout = { display: "flex", alignItems: "center", gap: 6, padding: [6, 12, 6, 12] }; over.edits = { Label: { font: { size: 14 } } }; }
    if (j > 0) Object.assign(over, fill("color/brand-hover"));
    return Object.keys(over).length ? [size, state, over] : [size, state];
  }));
  const button = { op: "createTree", tree: {
    type: "COMPONENT_SET", name: k.button.name,
    props: { Label: { type: "TEXT", default: k.button.label }, "Show icon": { type: "BOOLEAN", default: false }, Icon: { type: "INSTANCE_SWAP", default: k.icons[0], preferredValues: k.icons } },
    variant: {
      layout: { display: "flex", alignItems: "center", gap: 8, padding: [10, 16, 10, 16] }, widthMode: "hug", heightMode: "hug", radius: 8, ...fill("color/brand"),
      children: [
        { component: k.icons[0], name: "Icon", propRefs: { visible: "Show icon", mainComponent: "Icon" } },
        { name: "Label", text: k.button.label, font: { size: 16 }, ...fill("color/on-brand"), propRefs: { characters: "Label" } },
      ],
    },
    columns: ["Size", "State"], rows,
  } };
  return { first: [...k.icons.map((n, i) => icon(n, i)), input, card], button };
}
function kitScreen(k: StarterKit, s: KitScreen): Record<string, unknown> {
  return {
    name: s.frame, box: { w: 390, h: 844 }, ...fill("color/bg"), layout: { display: "flex", flexDirection: "column", gap: 16, padding: [48, 24, 48, 24] },
    children: [
      { name: "Title", text: s.title, font: { size: 28 }, ...fill("color/text") },
      { component: k.card.name, props: { Title: s.card.title, Body: s.card.body } },
      { component: k.input.name, columns: ["Placeholder"], rows: s.inputs.map((p) => [p]) },
      { component: k.button.name, props: { Size: s.button.size, State: s.button.state, Label: s.button.label, "Show icon": true, Icon: s.button.icon } },
    ],
  };
}
export const createComponents: Route = {
  name: "create-components",
  ticket: "#176",
  jobs: {
    "blank-file": async (s, b) => {
      const table = { op: "createVariables", collection: b.collection, modes: b.modes, variables: b.tokens.map((t) => [t.name, t.type, ...t.values]) };
      const { first, button } = kitOps(b.kit);
      appliedIds(must(await s.call("figma_write", { ops: [table, ...first] }, "write"), "figma_write"));
      appliedIds(must(await s.call("figma_write", { ops: [button] }, "write"), "figma_write"));
      const [root] = appliedIds(must(await s.call("figma_write", { ops: [{ op: "createTree", tree: kitScreen(b.kit, b.screen) }] }, "write"), "figma_write"));
      if (root !== undefined) await readOutline(s, root, "verify");
    },
  },
};

// ---- capture a page (#175): capture-page rendered the page and wrote its spec and images to disk (the script's work,
// not the agent's: put there unmeasured). The agent sends the spec's path: one figma_write whose call names a file and
// whose reply is the root id and counts. No node is typed.
export const captureRoute: Route = {
  name: "capture-page",
  ticket: "#175",
  jobs: {
    "capture-page": async (s, b) => {
      const at = path.join(s.dir, ...b.capture.specFile.split("/"));
      fs.mkdirSync(path.join(path.dirname(at), "images"), { recursive: true });
      fs.copyFileSync(path.join(b.capture.fixtureDir, path.basename(at)), at);
      for (const f of b.capture.images) fs.copyFileSync(path.join(b.capture.fixtureDir, "images", f), path.join(path.dirname(at), "images", f));
      appliedIds(must(await s.call("figma_write", { ops: [{ op: "createTree", treeFile: b.capture.specFile }] }, "write"), "figma_write"));
    },
  },
};

// ---- the whole route from an app (#187): the project's code tokens and the captured page are on disk (put there
// unmeasured: the project's own file and the script's work). One figma_write: seedTokens names the token file (its
// tables come first in the batch), then the page by treeFile with bind:true — the plugin binds each raw value that
// equals exactly one of the new variables, and the elements the component map named arrive as instances. The reply
// counts what was bound, instanced and left raw; the check of the file is the job's.
export const captureBindRoute: Route = {
  name: "capture-bind",
  ticket: "#187",
  jobs: {
    "capture-bind": async (s, b) => {
      const at = path.join(s.dir, ...b.capture.specFile.split("/"));
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.copyFileSync(path.join(b.capture.fixtureDir, path.basename(at)), at);
      fs.copyFileSync(b.tokens, path.join(s.dir, "tokens.dtcg.json"));
      const r = must(await s.call("figma_write", { ops: [{ op: "seedTokens", file: "tokens.dtcg.json" }, { op: "createTree", treeFile: b.capture.specFile, bind: true }] }, "write"), "figma_write");
      appliedIds(r);
      // the reply says what was bound, instanced and left raw (the file itself is the job's check)
      const instances = (n: CapturedNode): number => (n.component !== undefined ? 1 : (n.children ?? []).reduce((a, k) => a + instances(k), 0));
      const bind = (JSON.parse(r) as { applied: Array<{ bind?: { bound: number; instanced: number; unbound: number } }> }).applied[1]?.bind;
      if (!bind || bind.instanced !== instances(b.spec) || bind.bound === 0) throw new Error(`the reply does not count the binding: ${r.slice(0, 300)}`);
    },
  },
};

// ---- bulk patch by rule (#171): the same change on every screen is one patchWhere — the rule the brief gives (the text
// that reads `from`), the whole file as its scope, the new text as its patch. No find: no list of pages, no outline, no
// ids; the reply is one row with the count. Its cost does not grow with the matches (12 here; past 25 a dry run first
// gives the token the run carries). The plugin's review always holds it for the designer (the suite's designer applies).
export const rulePatch: Route = {
  name: "rule-patch",
  ticket: "#171",
  jobs: {
    "same-change-many": async (s, b) => {
      const r = JSON.parse(must(await s.call("figma_write", { ops: [{ op: "patchWhere", where: { text: b.from }, scope: "file", set: { text: b.to } }] }, "write"), "figma_write")) as { ok?: boolean; applied?: Array<{ matched?: number }> };
      if (r.ok !== true || !r.applied?.[0]?.matched) throw new Error(`patchWhere did not apply: ${JSON.stringify(r).slice(0, 300)}`);
    },
  },
};

// ---- the same, the way a run over 25 matches has to go (#171): a dry run first, whose `match` gives the counts and the
// token, then the run carrying it. Measured on the same 12-match job, so the dry run's own cost shows beside rule-patch.
export const rulePatchToken: Route = {
  name: "rule-patch-token",
  ticket: "#171",
  jobs: {
    "same-change-many": async (s, b) => {
      const op = { op: "patchWhere", where: { text: b.from }, scope: "file", set: { text: b.to } };
      const dry = JSON.parse(must(await s.call("figma_write", { ops: [op], dryRun: true }, "find"), "figma_write dry run")) as { steps?: Array<{ match?: { total: number; token: string } }> };
      const match = dry.steps?.[0]?.match;
      if (!match || !match.total) throw new Error(`the dry run gave no match: ${JSON.stringify(dry).slice(0, 300)}`);
      const r = JSON.parse(must(await s.call("figma_write", { ops: [{ ...op, token: match.token }] }, "write"), "figma_write")) as { ok?: boolean; applied?: Array<{ matched?: number }> };
      if (r.ok !== true || r.applied?.[0]?.matched !== match.total) throw new Error(`patchWhere did not apply: ${JSON.stringify(r).slice(0, 300)}`);
    },
  },
};

/** The agent's own file tools, as the suite's sessions run them: the file written or edited, and the tool's reply. */
export function fileTool(dir: string, tool: "Write" | "Edit", args: { file_path: string; content?: string; old_string?: string; new_string?: string }): Reply {
  const file = path.join(dir, args.file_path);
  if (tool === "Write") {
    fs.writeFileSync(file, args.content ?? "");
    return { text: `File created successfully at: ${args.file_path}`, isError: false };
  }
  const was = fs.readFileSync(file, "utf8");
  const from = args.old_string ?? "";
  if (!from || was.split(from).length !== 2) return { text: "String to replace not found exactly once", isError: true };
  fs.writeFileSync(file, was.replace(from, args.new_string ?? ""));
  return { text: `The file ${args.file_path} has been updated.`, isError: false };
}

/** Every route the suite measures; the first is the baseline the others are compared with. */
export const ROUTES: readonly Route[] = [fourOp, treeSpec, dsRefs, patchById, keyedFile, sourceEdit, cloneRepeat, createTokens, seedTokens, createComponents, captureRoute, captureBindRoute, rulePatch, rulePatchToken];
export const BASELINE = fourOp.name;

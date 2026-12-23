// SVG drawings from disk in a write (#177): a createTree node `{type: "SVG", svgFile}` whose file the MCP server reads
// into `svg` (bridge/src/svg-file.ts). The loader on its own (inside the directory, by real path, UTF-8, the markup check,
// the caps, both fields refused, the same file read once, a fragment's node), and figma_write end to end through the MCP
// server with a fake plugin (a dry run that reads the files, the plugin given the markup, the drawing on the page).
// The plugin side and the markup check are the harness's svg area (test/harness/svg.ts).
//   bun test/write-svg.test.ts
//
// Port rule: nothing here binds 8787–8789 (server-core's DT_TEST_EPHEMERAL_PORT seam; HOME and TMPDIR are a temp dir).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { check, report } from "./assert.ts";
import { fakePlugin } from "./fake-plugin.ts";
import { treeWorld } from "./harness/writes.ts";
import { loadSvgFiles, svgPreview, MAX_SVG_FILE_BYTES } from "../bridge/src/svg-file.ts";
import { MAX_BATCH_SVG_CHARS } from "../bridge/src/svg-spec.ts";
import { isUnknownArray } from "../bridge/src/json-util.ts";
import type { WhoamiReply, WriteOp, WritePreviewStep, WriteResult } from "../bridge/src/commands.ts";

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dt-svg-")));
const project = path.join(dir, "project");
fs.mkdirSync(project, { recursive: true });
const put = (name: string, text: string | Uint8Array): string => {
  const p = path.join(project, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  return p;
};
const inside = (p: string, what: string): string => {
  const r = path.resolve(project, p);
  const rel = path.relative(project, r);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`${what} must stay inside the directory (got ${p})`);
  return r;
};
const err = (r: { error: string } | object): string => ("error" in r && typeof r.error === "string" ? r.error : "(no error)");
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M4 12l5 5L20 6" fill="#ff0000"/></svg>';
const tree = (node: Record<string, unknown>) => ({ op: "createTree", tree: { name: "Screen", children: [node] } });
type Op = { op: string; tree?: unknown };
const load = (ops: Op[]) => loadSvgFiles(ops, inside, { root: project });
const nodeOf = (r: ReturnType<typeof load>, i = 0, j = 0): Record<string, unknown> | undefined => {
  if ("error" in r) return undefined;
  const t = r.ops[i]?.tree as { children?: Array<Record<string, unknown>> } | undefined;
  return t?.children?.[j];
};

function loaderCases(): void {
  console.log("the loader:");
  put("icons/check.svg", "﻿" + ICON);
  const r = load([tree({ svgFile: "icons/check.svg", name: "Check" }), { op: "patch" }, tree({ svgFile: "icons/check.svg" })]);
  check("a file is read into `svg` (its BOM dropped), `svgFile` kept beside it, other ops untouched", !("error" in r) && nodeOf(r)?.svg === ICON && nodeOf(r)?.svgFile === "icons/check.svg" && nodeOf(r)?.name === "Check" && "error" in r === false && r.ops[1]?.op === "patch");
  check("the same file named twice is one record, used by both ops, with its size", !("error" in r) && r.records.length === 1 && JSON.stringify(r.records[0]) === JSON.stringify({ file: "icons/check.svg", w: 24, h: 24, chars: ICON.length, ops: [0, 2] }));
  const input = [tree({ svg: ICON })];
  const same = load(input);
  check("inline markup is left as it is (the op itself, not a copy)", !("error" in same) && same.ops[0] === input[0]);
  const frag = load([{ op: "createTree", tree: { name: "S", fragments: { icon: { svgFile: "icons/check.svg" } }, children: [{ use: "icon" }, { name: "F", children: [{ svgFile: "icons/check.svg" }] }] } }]);
  const ft = "error" in frag ? null : (frag.ops[0]?.tree as { fragments: { icon: { svg?: string } }; children: Array<{ children?: Array<{ svg?: string }> }> });
  check("a fragment's node and a nested one are read too", ft !== null && ft.fragments.icon.svg === ICON && ft.children[1]?.children?.[0]?.svg === ICON);
  // A component set's template, a row's edits and a fragment use's edits hold node fields too.
  const set = load([{ op: "createTree", tree: { type: "COMPONENT_SET", name: "B", columns: ["Size"],
    variant: { children: [{ name: "Icon", svgFile: "icons/check.svg" }] },
    rows: [["md"], ["sm", { edits: { Icon: { svgFile: "icons/check.svg" } } }]],
    props: { svgFile: "a property, not a node" } } }]);
  const st = "error" in set ? null : (set.ops[0]?.tree as { variant: { children: Array<{ svg?: string }> }; rows: unknown[][]; props: Record<string, unknown> });
  const rowEdit = st ? (st.rows[1]?.[1] as { edits: { Icon: { svg?: string } } } | undefined) : undefined;
  check("a set's `variant` template and a row's `edits` are read; a property is left alone", st !== null && st.variant.children[0]?.svg === ICON && rowEdit?.edits.Icon.svg === ICON && st.props.svg === undefined);
  const use = load([{ op: "createTree", tree: { name: "S", fragments: { card: { children: [{ name: "Icon", svg: ICON }] } }, children: [{ use: "card", edits: { Icon: { svg: undefined, svgFile: "icons/check.svg" } } }] } }]);
  const ue = "error" in use ? null : (use.ops[0]?.tree as { children: Array<{ edits: { Icon: { svg?: string } } }> });
  check("a fragment use's `edits` are read", ue !== null && ue.children[0]?.edits.Icon.svg === ICON);
  // An edit's keys are layer names, whatever they read like; `null` drops a field, so an edit may switch inline ↔ file.
  const named = load([{ op: "createTree", tree: { type: "COMPONENT_SET", name: "B", columns: ["Size"], variant: { children: [{ name: "layout", svg: ICON }] },
    rows: [["md"], ["sm", { edits: { layout: { svg: null, svgFile: "icons/check.svg" } } }]] } }]);
  const nr = "error" in named ? null : ((named.ops[0]?.tree as { rows: unknown[][] }).rows[1]?.[1] as { edits: { layout: { svg?: string } } } | undefined);
  check(`a layer named like a field ("layout") in an edit is read, and \`svg: null\` beside the file is no clash (${err(named)})`, nr?.edits.layout.svg === ICON);
  check("inline markup with `svgFile: null` (an edit back to markup) is no clash", !("error" in load([tree({ svg: ICON, svgFile: null })])));
  check("a bad file in a set's template is refused by its path", err(load([{ op: "createTree", tree: { type: "COMPONENT_SET", name: "B", variant: { children: [{ svgFile: "icons/none.svg" }] } } }])).includes("ops[0].tree.variant.children[0].svgFile: no file"));
  check("both `svg` and `svgFile`: refused by path", err(load([tree({ svg: ICON, svgFile: "icons/check.svg" })])).includes("ops[0].tree.children[0]: gives both `svg` and `svgFile`"));
  check("a missing file: refused", /ops\[0\]\.tree\.children\[0\]\.svgFile: no file at .*none\.svg/.test(err(load([tree({ svgFile: "icons/none.svg" })]))));
  check("a path outside the directory: refused", err(load([tree({ svgFile: "../x.svg" })])).includes("must stay inside the directory"));
  fs.symlinkSync(path.join(dir, "outside.svg"), path.join(project, "icons", "link.svg"));
  fs.writeFileSync(path.join(dir, "outside.svg"), ICON);
  check("a link leading outside: refused", err(load([tree({ svgFile: "icons/link.svg" })])).includes("outside the directory this server was started in"));
  put("icons/photo.png", "x");
  check("not an .svg file: refused, pointing at an image paint", err(load([tree({ svgFile: "icons/photo.png" })])).includes("is not an .svg file"));
  put("icons/bad.svg", '<svg><script>x</script></svg>');
  check("a file the markup check refuses: refused with the reason", err(load([tree({ svgFile: "icons/bad.svg" })])).includes("icons/bad.svg holds `<script>`"));
  put("icons/loop.svg", '<svg><g id="a"><use href="#a"/></g></svg>');
  check("a file that draws itself without end: refused with the reason", err(load([tree({ svgFile: "icons/loop.svg" })])).includes("icons/loop.svg holds a reference cycle"));
  put("icons/latin.svg", new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e, 0xff, 0x3c, 0x2f, 0x73, 0x76, 0x67, 0x3e]));
  check("not UTF-8: refused", err(load([tree({ svgFile: "icons/latin.svg" })])).includes("is not UTF-8 text"));
  put("icons/huge.svg", "<svg>" + " ".repeat(MAX_SVG_FILE_BYTES) + "</svg>");
  check("past the file cap: refused unread", err(load([tree({ svgFile: "icons/huge.svg" })])).includes("bytes; an SVG file is at most " + MAX_SVG_FILE_BYTES));
  const half = "<svg>" + "<!-- -->".repeat(Math.floor((MAX_BATCH_SVG_CHARS / 2) / 8)) + "</svg>";
  check("the batch's markup past its cap: refused", err(load([tree({ svg: half }), tree({ svg: half }), tree({ svg: ICON })])).includes("more than " + MAX_BATCH_SVG_CHARS + " characters together"));
  const steps: WritePreviewStep[] = [{ index: 0, op: "createTree", effect: "creates", target: "new frame" }, { index: 1, op: "patch", effect: "overwrites", target: "a node" }, { index: 2, op: "createTree", effect: "creates", target: "new frame" }];
  const preview = svgPreview({ steps, note: "x" }, "error" in r ? [] : r.records);
  check("the dry run's lines: each op the files it draws, and a sentence on them", JSON.stringify(preview.steps.map((s) => s.svgs)) === JSON.stringify([["icons/check.svg: SVG 24×24, " + ICON.length + " characters"], undefined, ["icons/check.svg: SVG 24×24, " + ICON.length + " characters"]]) && (preview.note ?? "").startsWith("The SVG files were read and checked (1)"));
}

interface Reply { text: string; isError: boolean }
function replyText(r: unknown): Reply {
  const content: unknown = typeof r === "object" && r !== null && "content" in r ? r.content : undefined;
  const parts = isUnknownArray(content) ? content : [];
  const text = parts.map((c) => (typeof c === "object" && c !== null && "text" in c && typeof c.text === "string" ? c.text : "")).join("\n");
  return { text, isError: typeof r === "object" && r !== null && "isError" in r && r.isError === true };
}
const TOKEN = "write-svg-token";
async function mcpCases(): Promise<void> {
  console.log("\nfigma_write end to end:");
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  for (const k of ["FIGMA_DAEMON_IDLE_MIN", "FIGMA_EXPORT_DIR", "FIGMA_BRIDGE_TOKEN_FILE", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR"]) delete env[k];
  Object.assign(env, {
    HOME: dir, USERPROFILE: dir, APPDATA: path.join(dir, "AppData"), TMPDIR: dir, TEMP: dir, TMP: dir,
    FIGMA_BRIDGE_PORT: "8789", FIGMA_BRIDGE_TOKEN: TOKEN, MAX_MCP_OUTPUT_TOKENS: "", DT_TEST_EPHEMERAL_PORT: "1",
  });
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts")], env, cwd: project, stderr: "pipe" });
  let stderr = "";
  transport.stderr?.on("data", (d: Buffer) => { stderr += String(d); });
  const client = new Client({ name: "write-svg", version: "0.0.0" });
  try {
    await client.connect(transport);
    let port = 0;
    for (let i = 0; i < 400 && !port; i++) {
      const m = /\[bridge\] DT_TEST_EPHEMERAL_PORT: 8789 -> (\d+)/.exec(stderr);
      if (m) port = Number(m[1]); else await sleep(25);
    }
    check("the MCP server is up and its bridge is listening", port > 0);
    if (!port) { console.log(stderr); return; }
    const call = async (args: Record<string, unknown>): Promise<Reply> => replyText(await client.callTool({ name: "figma_write", arguments: args }));
    const batch = [{ op: "createTree", tree: { name: "Icons", children: [{ svgFile: "icons/check.svg", name: "Check", color: "#00ff00" }, { type: "SVG", svg: ICON, name: "Inline" }] } }];
    const dry = await call({ dryRun: true, ops: batch });
    check(`a dry run with no plugin reads the file and counts the drawings (${dry.text.slice(0, 160)}…)`, !dry.isError && dry.text.includes("icons/check.svg: SVG 24×24") && dry.text.includes("2 SVG drawings") && !dry.text.includes("M4 12l5"));
    const bad = await call({ dryRun: true, ops: [tree({ svgFile: "icons/bad.svg" })] });
    check("…and refuses a file the check refuses, saying nothing changed", bad.isError && bad.text.includes("holds `<script>`") && bad.text.includes("Nothing was changed."));
    const inline = await call({ dryRun: true, ops: [tree({ svg: '<svg><path onclick="x"/></svg>' })] });
    check("inline markup with a handler: invalid in the dry run", inline.text.includes("event handler"));

    const w = await treeWorld();
    const writes: Array<{ ops: WriteOp[] }> = [];
    const plugin = fakePlugin(port, {
      token: TOKEN, hello: { instanceId: "fig-svg", file: "Sample App", page: "Page 1" },
      on: {
        whoami: (): WhoamiReply => ({ instanceId: "fig-svg", startedAt: 0, uptimeMs: 1, file: "Sample App", page: "Page 1", pageId: "", editorType: "figma", pluginVersion: "0.0.0", fileKey: null, fileKeyAvailable: false, editsAllowed: true }),
        write: async (a): Promise<WriteResult> => { writes.push(a); return await w.api.applyWrites(a.ops.map((o) => ({ ...o })), a.images); },
      },
    });
    await plugin.opened;
    const real = await call({ ops: batch });
    const sent = JSON.stringify(writes[0]?.ops ?? []);
    check("the plugin gets the file's markup as `svg`", sent.includes("M4 12l5 5L20 6") && sent.includes("\"svgFile\":\"icons/check.svg\""));
    const reply = (() => { try { return JSON.parse(real.text) as WriteResult; } catch { return null; } })();
    check(`the write lands: two drawings (${real.text.slice(0, 160)})`, !real.isError && reply !== null && reply.ok && JSON.stringify(reply.applied[0]?.created) === JSON.stringify({ frames: 1, texts: 0, svgs: 2 }));
    const root = w.alive().find((n) => n.id === reply?.applied[0]?.id);
    const check1 = root?.children?.[0];
    const fill = (check1?.children?.[0]?.fills as Array<{ color: { g: number; r: number } }> | undefined)?.[0];
    check("the file's drawing is on the page, recoloured", check1?.name === "Check" && fill?.color.g === 1 && fill.color.r === 0);
    plugin.close();
  } finally {
    await client.close().catch(() => {});
  }
}

void (async () => {
  try {
    loaderCases();
    await mcpCases();
  } catch (e) {
    check("the cases ran to the end (" + String(e instanceof Error ? e.stack : e) + ")", false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    report();
  }
})();

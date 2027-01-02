// The MCP tool list (bridge/src/mcp-tools.ts MCP_TOOLS) against everything that repeats it by hand: `dtwin mcp --help`,
// the help skill, bridge/README.md and ARCHITECTURE.md's counts. A tool added, renamed or dropped in one place and not
// the others fails here, by name. (test/mcp-smoke.test.ts holds the running server's listTools() to the same list.)
// Also the parameters each tool publishes against bridge/README.md's table, the write op count against ARCHITECTURE.md,
// and figma_write's op names against every list of them (bridge/README.md twice, the design-in-figma grammar, its own description).
// Starts no server process and binds no port: figma-mcp.ts is loaded as a module and asked over an in-memory transport.
// Run with:  bun test/mcp-tools.test.ts
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { check, report } from "./assert.ts";
import { DISK_READS, LIVE_READS, MCP_TOOLS, WRITES, planeOf } from "../bridge/src/mcp-tools.ts";
import { MCP_HELP } from "../bridge/src/cli-commands.ts";
import { WRITE_OPS, WRITE_OP_NAMES } from "../bridge/src/commands.ts";
import { PATCH_FIELD_NAMES } from "../bridge/src/patch-spec.ts";
import { CANDIDATES_NOTE, USAGE as CAPTURE_USAGE } from "../design-to-code/capture-page.ts";

const REPO = path.join(import.meta.dirname, "..");
const NAMES: readonly string[] = MCP_TOOLS.map((t) => t.name);
// Prose wraps: one line, single spaces.
const flat = (s: string): string => s.replace(/\s+/g, " ");
const doc = (rel: string): string => flat(fs.readFileSync(path.join(REPO, rel), "utf8"));
/** The tool names `text` quotes in backticks (with or without the mcp__designtwin__ prefix); wildcards like figma_* aside. */
const quoted = (text: string): Set<string> =>
  new Set([...text.matchAll(/`(?:mcp__designtwin__)?((?:figma|design)_[a-z_]+)`/g)].map((m) => m[1] ?? ""));
const missing = (text: string): string[] => NAMES.filter((n) => !quoted(text).has(n));
const unknown = (text: string): string[] => [...quoted(text)].filter((n) => !NAMES.includes(n));
const say = (what: string, xs: string[]): string => (xs.length ? ` — ${what}: ${xs.join(", ")}` : "");

console.log("MCP_TOOLS itself:");
check("names are unique", new Set(NAMES).size === NAMES.length);
check("figma_write is the only write", WRITES.join() === "figma_write" && planeOf("figma_write") === "write");
check("the three groups cover every tool once", LIVE_READS.length + WRITES.length + DISK_READS.length === MCP_TOOLS.length
  && [...LIVE_READS, ...WRITES, ...DISK_READS].every((n) => NAMES.includes(n)));
check("a name not in the list has no plane", planeOf("figma_delete_everything") === undefined);

console.log("`dtwin mcp --help`:");
const help = flat(MCP_HELP);
check(`names every tool${say("missing", NAMES.filter((n) => !help.includes(n)))}`, NAMES.every((n) => help.includes(n)));
check("gives the count", help.includes(`Its ${MCP_TOOLS.length} tools`));

for (const rel of ["claude-plugin/skills/help/SKILL.md", "bridge/README.md"]) {
  console.log(`${rel}:`);
  const text = doc(rel);
  const gone = missing(text), extra = unknown(text);
  check(`names every tool${say("missing", gone)}`, gone.length === 0);
  check(`names no tool the server does not have${say("unknown", extra)}`, extra.length === 0);
}
{
  const m = /Tools \((\d+)\):/.exec(doc("bridge/README.md"));
  check(`bridge/README.md's "Tools (N):" is ${MCP_TOOLS.length} (says ${m?.[1] ?? "nothing"})`, Number(m?.[1]) === MCP_TOOLS.length);
}

console.log("ARCHITECTURE.md:");
{
  const text = doc("ARCHITECTURE.md");
  const m = /(\d+) of its (\d+) tools are reads \((\d+) live `figma_\*` reads that mirror the CLI, plus (\d+) `design_\*` tools/.exec(text);
  const reads = MCP_TOOLS.filter((t) => t.plane === "read").length;
  check("states the counts in the one sentence this test reads", m !== null);
  if (m) {
    check(`"${m[1]} of its ${m[2]} tools are reads" is ${reads} of ${MCP_TOOLS.length}`, Number(m[1]) === reads && Number(m[2]) === MCP_TOOLS.length);
    check(`"${m[3]} live figma_* reads" is ${LIVE_READS.length}`, Number(m[3]) === LIVE_READS.length);
    check(`"${m[4]} design_* tools" is ${DISK_READS.length}`, Number(m[4]) === DISK_READS.length);
  }
  const extra = unknown(text);
  check(`names no tool the server does not have${say("unknown", extra)}`, extra.length === 0);
  check("names figma_write as the only write", text.includes("`figma_write` is the only write surface"));
}

// What the server publishes for each tool: its parameters, which are required, and figma_write's op names.
const { server } = await import("../bridge/src/figma-mcp.ts");
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await server.connect(serverSide);
const client = new Client({ name: "mcp-tools", version: "0.0.0" });
await client.connect(clientSide);
const { tools } = await client.listTools();
await client.close();
const published = (tool: string): string[] => Object.keys(tools.find((t) => t.name === tool)?.inputSchema.properties ?? {});

// What every session pays before it calls anything: each tool's description and input schema, as a client lists them.
// The total has a budget. A tool or an option that needs more words takes them from another, or the budget is raised on
// purpose, in review.
console.log("the tool listing's size:");
{
  /** Characters of description + input schema over all tools. It was 39,618 before the listing was halved. */
  const DEFINITION_BUDGET = 19_600;
  const sizes = tools.map((t) => ({ name: t.name, chars: (t.description ?? "").length + JSON.stringify(t.inputSchema).length }));
  const total = sizes.reduce((n, t) => n + t.chars, 0);
  const perTool = sizes.toSorted((a, b) => b.chars - a.chars).map((t) => `${t.name} ${t.chars}`).join(", ");
  check(`description + input schema over all ${tools.length} tools is ${total} characters (about ${Math.ceil(total / 4)} tokens), within ${DEFINITION_BUDGET}` +
    (total > DEFINITION_BUDGET ? ` — ${total - DEFINITION_BUDGET} over. Per tool, largest first: ${perTool}. Shorten a description or a .describe() text in bridge/src/figma-mcp.ts or bridge/src/read-opts.ts` : ""),
  total <= DEFINITION_BUDGET);
  // The listed schema leaves out what states a default (bridge/src/slim-schema.ts), and nothing that restricts a call.
  const listed = JSON.stringify(tools.map((t) => t.inputSchema));
  check("no listed schema carries `$schema`, `propertyNames` or an empty `additionalProperties`", !/"\$schema"|"propertyNames"|"additionalProperties":\{\}/.test(listed));
  check("every tool still refuses an argument it does not declare (additionalProperties: false)", tools.every((t) => t.inputSchema.additionalProperties === false));
  const { slimSchema } = await import("../bridge/src/slim-schema.ts");
  const slimmed = slimSchema({
    $schema: "http://json-schema.org/draft-07/schema#", type: "object", additionalProperties: false,
    properties: {
      // an argument may be named like a keyword: it is an argument
      propertyNames: { type: "object", propertyNames: { type: "string" }, additionalProperties: {} },
      closed: { type: "object", propertyNames: { pattern: "^x" }, additionalProperties: { type: "string" } },
      four: { type: "array", items: [{ type: "number" }, { type: "number" }], additionalItems: false, minItems: 2, maxItems: 2 },
      mixed: { type: "array", items: [{ type: "number" }, { type: "string" }], additionalItems: false, minItems: 2, maxItems: 2 },
      // a literal is data, whatever its keys are called
      literal: { const: { additionalProperties: {} }, enum: [{ $schema: "x", additionalProperties: {} }], default: { propertyNames: { type: "string" } } },
    },
  });
  check("slimSchema drops only what states a default, and keeps every restriction",
    JSON.stringify(slimmed) === JSON.stringify({
      type: "object", additionalProperties: false,
      properties: {
        propertyNames: { type: "object" },
        closed: { type: "object", propertyNames: { pattern: "^x" }, additionalProperties: { type: "string" } },
        four: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
        mixed: { type: "array", items: [{ type: "number" }, { type: "string" }], additionalItems: false, minItems: 2, maxItems: 2 },
        literal: { const: { additionalProperties: {} }, enum: [{ $schema: "x", additionalProperties: {} }], default: { propertyNames: { type: "string" } } },
      },
    }));
}
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const at = (v: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((o, k) => (isRec(o) ? o[k] : undefined), v);

/** `text` without its parentheses (nested ones too): what they hold explains a parameter, and is not one. */
function bare(text: string): string {
  let out = text;
  for (let was = ""; was !== out;) { was = out; out = out.replace(/\([^()]*\)/g, ""); }
  return out;
}
/** The parameter names `text` quotes outside parentheses. A command (`dtwin pull`) or a tool name is not one. */
const params = (text: string): string[] => [...bare(text).matchAll(/`([A-Za-z]\w*)`/g)].map((m) => m[1] ?? "").filter((n) => !NAMES.includes(n));
const diff = (says: Iterable<string>, has: Iterable<string>): string => {
  const a = new Set(says), b = new Set(has);
  return say("missing from the docs", [...b].filter((x) => !a.has(x))) + say("not in the code", [...a].filter((x) => !b.has(x)));
};
const agree = (what: string, says: Iterable<string>, has: Iterable<string>): void => { const d = diff(says, has); check(what + d, d === ""); };

console.log("bridge/README.md, each tool's parameters:");
{
  const raw = fs.readFileSync(path.join(REPO, "bridge/README.md"), "utf8");
  /** The sentences of the paragraph that starts with `start`, without their parentheses; each is then found by what it names. */
  const sentences = (start: string): string[] => bare(flat(raw.split(/\n\s*\n/).find((p) => p.startsWith(start)) ?? "")).split(/(?<=\.) /);
  // The rules the table leaves out of its rows.
  const rules = sentences("**Parameters.**");
  const rule = (...names: string[]): string => rules.find((s) => names.every((n) => s.includes(n))) ?? "";
  const walk = params(rules.find((s) => /walk options/i.test(s)) ?? "");
  const clientRule = rule("`client`"), diskRule = rule("`writeToDisk`", "`outDir`");
  check("the paragraph gives the walk options, `client`, and `writeToDisk` with `outDir`", walk.length > 0 && clientRule !== "" && diskRule !== "");
  const shared = (tool: string): string[] => [
    // "every `figma_*` tool", but the ones the sentence names
    ...(clientRule.includes("`figma_*`") && tool.startsWith("figma_") && !quoted(clientRule).has(tool) ? params(clientRule) : []),
    // "every export tool", and the ones the sentence names
    ...((/\bexports?\b/i.test(diskRule) && tool.startsWith("figma_export_")) || quoted(diskRule).has(tool) ? params(diskRule) : []),
  ];
  const rows = new Map([...raw.matchAll(/^\| `((?:figma|design)_[a-z_]+)` \|(.*)\|\s*$/gm)].map((m) => [m[1] ?? "", (m[2] ?? "").split(/(?<!\\)\|/)]));
  for (const tool of NAMES) {
    const [required = "", optional = ""] = rows.get(tool) ?? [];
    const walks = /walk options/i.test(bare(optional)) ? walk : [];
    agree(`${tool}: all of them, and no other`, [...params(required), ...params(optional), ...walks, ...shared(tool)], published(tool));
    // figma_write takes `ops` or `ticket`, which its schema cannot say: it requires neither.
    if (tool !== "figma_write") agree(`${tool}: the required ones`, params(required), tools.find((t) => t.name === tool)?.inputSchema.required ?? []);
  }

  // The tool list says the read flags again, in any order: the walk options, and no other flag. A clause about
  // figma_export_design_system names only what that tool takes, up to a "not": what it does not take may be said too.
  const list = sentences("Tools (").join(" ");
  agree("the tool list: the read flags", params(list), walk);
  const catalog = published("figma_export_design_system");
  const claimed = list.split(/[.;] /).filter((c) => c.includes("`figma_export_design_system`"))
    .flatMap((c) => params(c.split(/\b(?:not|never|cannot|except)\b|n't\b/)[0] ?? ""));
  const wrong = claimed.filter((p) => !catalog.includes(p));
  check(`the tool list: figma_export_design_system takes what it says${say("not in the code", wrong)}`, wrong.length === 0);
}

console.log("ARCHITECTURE.md, the write ops:");
{
  const text = doc("ARCHITECTURE.md");
  // "19 typed ops", "19 ops", "19 write operations": every number of ops it gives.
  const counts = [...text.matchAll(/\b(\d+)\s+(?:[a-z-]+\s+){0,2}op(?:s|erations)\b/gi)].map((m) => Number(m[1]));
  check(`every count of ops is ${WRITE_OP_NAMES.length} (says ${counts.join(", ") || "none"})`, counts.length > 0 && counts.every((n) => n === WRITE_OP_NAMES.length));
  const names = at(tools.find((t) => t.name === "figma_write"), "inputSchema", "properties", "ops", "items", "properties", "op", "enum");
  const ops: unknown[] = Array.isArray(names) ? names : [];
  check(`figma_write takes all ${WRITE_OP_NAMES.length}`, WRITE_OP_NAMES.every((n) => ops.includes(n)));
  // An op only the server has (it never reaches the plugin) is not in that count, so the text names it.
  const own = ops.filter((o): o is string => typeof o === "string" && !(WRITE_OP_NAMES as readonly string[]).includes(o));
  const unsaid = own.filter((o) => !text.includes("`" + o + "`"));
  // …and what the diagram names beside figma_write is an op it takes.
  const gone = params(/figma_write \(((?:[^()]|\([^()]*\))*)\)/.exec(text)?.[1] ?? "").filter((n) => !ops.includes(n));
  check(`the diagram names no op figma_write does not take${say("unknown", gone)}`, gone.length === 0);
  check(`names the ops only the MCP server has${say("missing", unsaid)}`, unsaid.length === 0);
}

// Every place that lists figma_write's ops by hand, against the op names the server publishes (#411: the README's two
// lists had lost `replaceWithInstance`).
console.log("figma_write's ops, wherever they are listed:");
{
  const names = at(tools.find((t) => t.name === "figma_write"), "inputSchema", "properties", "ops", "items", "properties", "op", "enum");
  const ops: string[] = Array.isArray(names) ? names.filter((n): n is string => typeof n === "string") : [];
  check(`the server publishes the ops (${ops.length})`, ops.length > WRITE_OP_NAMES.length - 1);
  /** The ops of the `| \`op\` | Required | Optional |` table that follows `after` in `rel`: op → its Required cell. */
  const opTable = (rel: string, after: string): Map<string, string> => {
    const raw = fs.readFileSync(path.join(REPO, rel), "utf8");
    const from = raw.indexOf("| `op` | Required | Optional |", raw.indexOf(after));
    const block = from < 0 ? "" : raw.slice(from).split(/\n\s*\n/)[0] ?? "";
    return new Map([...block.matchAll(/^\| `([A-Za-z]+)` \|(.*)\|\s*$/gm)].map((m) => [m[1] ?? "", (m[2] ?? "").split(/(?<!\\)\|/)[0] ?? ""] as const).filter(([op]) => op !== "op"));
  };
  for (const [rel, after] of [["bridge/README.md", "`figma_write`'s ops"], ["claude-plugin/skills/design-in-figma/references/grammar.md", "## The ops"]] as const) {
    const table = opTable(rel, after);
    agree(`${rel}, the op table: every op, and no other`, table.keys(), ops);
    // What the plugin requires of an op (commands.ts WRITE_OPS) is in the row's Required cell.
    const unsaid = WRITE_OP_NAMES.flatMap((op) => WRITE_OPS[op].required.filter((f) => !(table.get(op) ?? "").includes("`" + f + "`")).map((f) => `${op}.${f}`));
    check(`${rel}, the op table: each row names what its op requires${say("missing", unsaid)}`, unsaid.length === 0);
  }
  // The fields a patch sets (patch-spec.ts PATCH_FIELDS), in the table of each text that lists them (#558).
  for (const rel of ["bridge/README.md", "claude-plugin/skills/design-in-figma/references/patch.md"]) {
    const raw = fs.readFileSync(path.join(REPO, rel), "utf8");
    const table = raw.slice(raw.indexOf("| Field | Value |", rel === "bridge/README.md" ? raw.indexOf("`patch` changes an existing node by id") : 0)).split(/\n\s*\n/)[0] ?? "";
    agree(`${rel}, the patch table: every field a patch sets, and no other`, [...table.matchAll(/^\| ((?:`\w+`(?:, )?)+) \|/gm)].flatMap((m) => [...(m[1] ?? "").matchAll(/\w+/g)].map((x) => x[0])), PATCH_FIELD_NAMES);
  }
  // The README's tool list: "`figma_write` (batch of safe ops — a (what it is) / b / …; **no arbitrary code".
  const entry = /`figma_write` \(batch of safe ops — (.*?); \*\*no arbitrary/.exec(doc("bridge/README.md"))?.[1] ?? "";
  agree("bridge/README.md, the tool list: every op, and no other", bare(entry).split("/").map((x) => x.trim()).filter((x) => x !== ""), ops);
  // The tool's own description, which a client without the skill reads.
  const described = String(tools.find((t) => t.name === "figma_write")?.description ?? "");
  const silent = ops.filter((o) => !new RegExp("(?<![A-Za-z])" + o + "(?![A-Za-z])").test(described));
  check(`figma_write's description names every op${say("missing", silent)}`, silent.length === 0);
}

// A captured page's candidate component does not replace its occurrences by being made. Every text that says so gives
// the ways there are: the op that swaps a hand-built copy for an instance, and mapping then capturing again (#561:
// capture-page's usage and its report's note, and the README, gave only the second, from before the op existed).
console.log("a capture's candidates, and the op that swaps their copies:");
{
  // The swap op by what it takes, not by its name: the one op that requires a layer and a component.
  const swaps = WRITE_OP_NAMES.filter((op) => ["nodeId", "component"].every((f) => (WRITE_OPS[op].required as readonly string[]).includes(f)));
  const swap = swaps[0] ?? "(none)";
  check(`one write op takes a layer and a component: ${swaps.join(", ")}`, swaps.length === 1);
  const texts: Record<string, string> = {
    "capture-page --help": flat(CAPTURE_USAGE),
    "the capture report's candidatesNote": CANDIDATES_NOTE,
    "bridge/README.md": doc("bridge/README.md"),
    "docs/write-plane-spec.md": doc("docs/write-plane-spec.md"),
    "the design-in-figma skill (references/capture.md)": doc("claude-plugin/skills/design-in-figma/references/capture.md"),
  };
  for (const [name, text] of Object.entries(texts)) {
    // From where it says that making the component leaves the copies: the next few sentences.
    const at = /does(?: not|n't) replace (?:its|the)(?: captured)? (?:occurrences|copies)/.exec(text)?.index ?? -1;
    const said = at < 0 ? "" : text.slice(at, at + 420);
    check(`${name}: where it says the copies stay, it names ${swap} and mapping then capturing again`,
      said.includes(swap) && /map (?:it|the (?:new )?component)/.test(said) && /capture again/.test(said));
  }
  // An op these two name as {op:"…"} is one the server takes, with what it requires beside it.
  for (const [name, text] of [["capture-page --help", CAPTURE_USAGE], ["candidatesNote", CANDIDATES_NOTE]] as const) {
    const named = [...text.matchAll(/\{op:"([A-Za-z]+)"([^}]*)\}/g)].map((m) => ({ op: m[1] ?? "", rest: m[2] ?? "" }));
    const bad = named.filter((n) => !(WRITE_OP_NAMES as readonly string[]).includes(n.op)).map((n) => n.op);
    check(`${name}: every {op:"…"} it gives is a figma_write op${say("unknown", bad)}`, named.length > 0 && bad.length === 0);
  }
  const given = /\{op:"replaceWithInstance"([^}]*)\}/.exec(CANDIDATES_NOTE)?.[1] ?? "";
  check("candidatesNote gives the swap op with what it requires", WRITE_OPS.replaceWithInstance.required.every((f) => given.includes(f)));
}

report();

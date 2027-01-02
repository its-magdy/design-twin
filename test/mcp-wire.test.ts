// What an MCP client reads on the wire, whatever SDK release is underneath: every handshake a client may open with, the
// refusals' exact words, an answer after stdin has ended. The server is the real process and the frames are written by hand, so
// an SDK client that hides a change cannot hide it here. (test/mcp-tools.test.ts holds the tools, mcp-smoke what they do.)
//   bun test/mcp-wire.test.ts
// Binds none of 8787–8789: DT_TEST_EPHEMERAL_PORT, a token and a home of its own per server (as mcp-lifecycle).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { check, report } from "./assert.ts";
import { bridgeEnv, MCP, startMcp, type McpChild } from "./children.ts";
import { fakePlugin, HANG } from "./fake-plugin.ts";
import { malformed } from "./fixtures.ts";
import type { ScreenReply } from "../bridge/src/commands.ts";
import { MCP_TOOLS } from "../bridge/src/mcp-tools.ts";

// (short: a unix socket path is capped at 104 bytes on macOS; /tmp is not there on Windows)
const BASE = fs.realpathSync.native(fs.mkdtempSync(path.join(process.platform === "win32" ? os.tmpdir() : "/tmp", "dtx-")));
type Obj = Record<string, unknown>;
const rec = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? { ...v } : {});
const json = (v: unknown): string => JSON.stringify(v);
const until = async (cond: () => boolean, ms = 5000): Promise<boolean> => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await Bun.sleep(20); return cond(); };
let seq = 0;
function place(): { env: NodeJS.ProcessEnv; cwd: string; token: string } {
  const dir = path.join(BASE, "s" + ++seq), token = `wire-test-token-${seq}`, tmp = path.join(dir, "t"), cwd = path.join(dir, "cwd");
  for (const d of [tmp, cwd]) fs.mkdirSync(d, { recursive: true });
  const set = { HOME: dir, USERPROFILE: dir, APPDATA: path.join(dir, "AppData"), TMPDIR: tmp, TEMP: tmp, TMP: tmp, DT_TEST_EPHEMERAL_PORT: "1", DT_TEST_PEERS: "0", MAX_MCP_OUTPUT_TOKENS: "" };
  return { env: bridgeEnv({ port: 8789, token, unset: ["FIGMA_BRIDGE_TOKEN_FILE", "FIGMA_EXPORT_DIR", "FIGMA_DAEMON_IDLE_MIN", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR"], set }), cwd, token };
}
const running: McpChild[] = [];
const start = (p = place()): McpChild => { const s = startMcp(p); running.push(s); return s; };
const INIT = { capabilities: {}, clientInfo: { name: "wire", version: "0" } };
const initialize = (s: McpChild, protocolVersion = "2025-11-25"): Promise<Obj | null> => s.rpc("initialize", { protocolVersion, ...INIT });
/** What every request of a 2026-07-28 client carries. */
const MODERN = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": INIT.clientInfo, "io.modelcontextprotocol/clientCapabilities": {} };
const names = (r: Obj | null): unknown => (Array.isArray(r?.tools) ? r.tools.map((t) => rec(t).name) : r);
const ALL = json(MCP_TOOLS.map((t) => t.name));
const refused = (r: Obj | null): unknown => (r?.isError === true && Array.isArray(r.content) ? rec(r.content[0]).text : r);

try {
  console.log("the initialize handshake:");
  await Promise.all([["2025-11-25"], ["2025-06-18"], ["2025-03-26"], ["2024-11-05"], ["2024-10-07"], ["2099-01-01", "2025-11-25"]].map(async ([asked = "", answered = asked]) => {
    const s = start(), r = await initialize(s, asked);
    s.notify("notifications/initialized");
    const listed = names(await s.rpc("tools/list", {}));
    check(`a client that asks for ${asked} gets ${answered}, and the tools (${json(r?.protocolVersion ?? r)})`, r?.protocolVersion === answered && rec(r.serverInfo).name === "designtwin" &&
      json(r.capabilities) === '{"tools":{"listChanged":true}}' && /^`client` on a figma_\* tool/.test(String(r.instructions)) && json(listed) === ALL);
    s.kill();
  }));

  console.log("what a call is answered with:");
  {
    const s = start();
    await initialize(s);
    const list = await s.rpc("tools/list", {});
    check("a listed tool has these keys and no others", Array.isArray(list?.tools) && list.tools.every((t) => Object.keys(rec(t)).join() === "name,description,inputSchema,annotations,execution" && json(rec(t).execution) === '{"taskSupport":"forbidden"}'));
    const call = async (name: string, args: object, more: object = {}): Promise<unknown> => refused(await s.rpc("tools/call", { name, arguments: args, ...more }));
    const said = async (what: string, got: unknown, want: string): Promise<void> => { const g = await got; check(`${what}: ${json(g)}`, (typeof g === "string" ? g : json(g)) === want); };
    await said("an unknown tool is a tool result, not a protocol error", call("nope", {}), "MCP error -32602: Tool nope not found");
    await said("…also one named like a property every object has", call("toString", {}), "MCP error -32602: Tool toString not found");
    await said("a missing argument", call("figma_list_children", {}), "MCP error -32602: Input validation error: Invalid arguments for tool figma_list_children: Invalid input: expected string, received undefined at nodeId");
    await said("an argument no tool has", call("figma_status", { clent: "x" }), "MCP error -32602: Input validation error: Invalid arguments for tool figma_status: figma_status does not take `clent` (did you mean `client`?); its arguments are client. Nothing was run.");
    await said("two bad fields deep in a batch, one to a line", call("figma_write", { dryRun: true, ops: [{ op: "setFill", nodeId: "1:2", color: "red" }, { op: "createVariables", variables: [5] }] }),
      'MCP error -32602: Input validation error: Invalid arguments for tool figma_write: must be a hex colour like #1A2B3C (#rgb, #rgba, #rrggbb or #rrggbbaa) at ops[0].color\nInvalid input: expected array, received number at ops[1].variables[0]');
    await said("a call that asks for a task is refused, not run", call("figma_list_clients", {}, { task: { ttl: 1000 } }), json({ rpcError: { code: -32603, message: "Server does not support task creation (required for tools/call)" } }));
    await said("an unknown method", s.rpc("foo/bar", {}), json({ rpcError: { code: -32601, message: "Method not found" } }));
    await said("ping", s.rpc("ping", {}), "{}");
    s.kill();
  }

  console.log("a client that has closed stdin and still reads:");
  {
    const s = start();
    await initialize(s);
    await s.waitFor(/MCP server up/, 10_000);
    // waits for a file of that name (15 s), so it is in flight when stdin ends
    s.send({ id: 900, method: "tools/call", params: { name: "figma_get_selection", arguments: { client: "no-such-file" } } });
    await Bun.sleep(200);
    s.child.stdin?.end();
    const done = await until(() => s.exit() !== null);
    check(`the call in flight is answered, then the server exits 0 (${s.replyLine(900) ?? "no answer"})`, done && s.exit()?.code === 0 && /stdin closed/.test(s.replyLine(900) ?? ""));
  }

  console.log("the 2026-07-28 protocol:");
  {
    const s = start(), older = start();
    await initialize(older);
    const found = await s.rpc("server/discover", { _meta: MODERN });
    check("server/discover names the version, the tools capability and the instructions", json(found?.supportedVersions) === '["2026-07-28"]' && json(found?.capabilities) === '{"tools":{"listChanged":true}}' && /^`client` on a figma_\* tool/.test(String(found?.instructions)));
    const list = await s.rpc("tools/list", { _meta: MODERN }), old = await older.rpc("tools/list", {});
    const without = Array.isArray(old?.tools) ? old.tools.map((t) => { const { execution, ...rest } = rec(t); return execution === undefined ? null : rest; }) : null;
    check("the listing is the older one without `execution`", json(names(list)) === ALL && json(list?.tools) === json(without));
    const stamp = { resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": rec(list?._meta)["io.modelcontextprotocol/serverInfo"] } };
    check(`a reply says it is complete, and who answered (${json(stamp)})`, list?.resultType === "complete" && rec(stamp._meta["io.modelcontextprotocol/serverInfo"]).name === "designtwin");
    for (const [what, params] of Object.entries({
      "an unknown tool": { name: "nope", arguments: {} }, "one named like a property every object has": { name: "toString", arguments: {} },
      "a missing argument": { name: "figma_list_children", arguments: {} }, "an argument no tool has": { name: "figma_status", arguments: { clent: "x" } },
      "a bad field deep in a batch": { name: "figma_write", arguments: { dryRun: true, ops: [{ op: "setFill", nodeId: "1:2", color: "red" }] } },
    })) {
      const got = await s.rpc("tools/call", { ...params, _meta: MODERN }), was = await older.rpc("tools/call", params);
      check(`${what} is refused in the older client's words: ${json(refused(got))}`, was?.isError === true && json(got) === json({ ...was, ...stamp }));
    }
    const task = { name: "figma_list_clients", arguments: {}, task: { ttl: 1000 } }, asked = await s.rpc("tools/call", { ...task, _meta: MODERN });
    check(`a call that asks for a task is refused, not run (${json(asked)})`, json(asked) === json({ rpcError: { code: -32603, message: "Server does not support task creation (required for tools/call)" } }) && json(asked) === json(await older.rpc("tools/call", task)));
    check("a request of this protocol on a connection that opened with `initialize` is answered like the rest of it", json(await older.rpc("tools/list", { _meta: MODERN })) === json(old));
    s.kill();
    older.kill();
  }
  {
    const s = start(), unknown = await s.rpc("server/discover", { _meta: { ...MODERN, "io.modelcontextprotocol/protocolVersion": "2099-01-01" } });
    check(`server/discover for a version the server does not know names those it does (${json(unknown)})`, json(unknown) === json({ rpcError: { code: -32022, message: "Unsupported protocol version: 2099-01-01", data: { supported: ["2026-07-28"], requested: "2099-01-01" } } }));
    const found = await s.rpc("server/discover", { _meta: MODERN }), r = await initialize(s, "2025-06-18"), list = await s.rpc("tools/list", {});
    check("…and a client that asked, and then opens with initialize, gets the older protocol", found?.resultType === "complete" && r?.protocolVersion === "2025-06-18" && Array.isArray(list?.tools) && json(Object.keys(list)) === '["tools"]' && json(names(list)) === ALL && list.tools.every((t) => rec(t).execution !== undefined));
    s.kill();
  }
  {
    const p = place(), s = start(p), port = (): string | undefined => /DT_TEST_EPHEMERAL_PORT: 8789 -> (\d+)/.exec(s.stderr())?.[1];
    await until(() => port() !== undefined);
    let hang = false;
    const plugin = fakePlugin(Number(port()), { token: p.token, unhandled: HANG, on: {
      ping: () => ({ pong: true, page: "Page A", file: "Sample File" }),
      exportSelection: (_a, ctx) => {
        if (hang) return HANG;
        for (const index of [1, 2]) ctx.progress({ phase: "pages", page: { index, of: 2, name: "P" + index }, nodes: index });
        return malformed<ScreenReply>({ screenName: "Sample", screen: { screen: "Sample", nodes: [{ id: "9:1", name: "Sample", type: "FRAME", box: { x: 0, y: 0, w: 10, h: 10 } }] }, variables: { collections: [], variables: [], hygiene: [] }, assets: [] });
      },
    } });
    await plugin.opened;
    const got = await s.rpc("tools/call", { name: "figma_export_selection", arguments: {}, _meta: { ...MODERN, progressToken: "p" } });
    const frames = s.stdout().split("\n").filter(Boolean).map((l) => rec(JSON.parse(l) as unknown)), kinds = json(frames.map((f) => f.method ?? "result"));
    check(`an export's progress reaches it, before the result (${kinds})`, got?.isError !== true && got?.resultType === "complete" && kinds === '["notifications/progress","notifications/progress","result"]' && rec(frames[0]?.params).progressToken === "p");
    hang = true;
    s.send({ id: 901, method: "tools/call", params: { name: "figma_export_selection", arguments: {}, _meta: MODERN } });
    await until(() => plugin.commands("exportSelection").length === 2);
    s.notify("notifications/cancelled", { requestId: 901, _meta: MODERN });
    const cancelled = await until(() => plugin.cancels.length === 1), after = await s.rpc("tools/call", { name: "nope", arguments: {}, _meta: MODERN });
    check("a cancelled call is cancelled in the plugin, and not answered", cancelled && after?.resultType === "complete" && s.replyLine(901) === undefined);
    plugin.terminate();
    s.kill();
  }
  {
    const s = start();
    await s.waitFor(/MCP server up/, 10_000);
    // (a subscription left open must not keep the server either)
    s.send({ id: 899, method: "subscriptions/listen", params: { notifications: { toolsListChanged: true }, _meta: MODERN } });
    s.send({ id: 900, method: "tools/call", params: { name: "figma_get_selection", arguments: { client: "no-such-file" }, _meta: MODERN } });
    await Bun.sleep(200);
    s.child.stdin?.end();
    const done = await until(() => s.exit() !== null), line = s.replyLine(900) ?? "";
    check(`a call in flight when stdin closes is answered, then the server exits 0 (${line || "no answer"})`, done && s.exit()?.code === 0 && /stdin closed/.test(line) && /"resultType":"complete"/.test(line));
  }
  {
    const p = place(), env = Object.fromEntries(Object.entries(p.env).filter((e): e is [string, string] => e[1] !== undefined));
    const c = new Client({ name: "wire", version: "0" }, { versionNegotiation: { mode: "auto" } });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [MCP], env, cwd: p.cwd, stderr: "ignore" }));
    const listed = (await c.listTools()).tools.map((t) => t.name);
    check(`the SDK's own client, told to take the newest it can, takes it and lists them (${c.getNegotiatedProtocolVersion()})`, c.getNegotiatedProtocolVersion() === "2026-07-28" && json(listed) === ALL);
    await c.close();
  }
} finally {
  for (const s of running) s.kill();
}

console.log("two servers from the factory, in one process:");
{
  const { createServer } = await import("../bridge/src/figma-mcp.ts");
  const open = async (version: string): Promise<Client> => {
    const [mine, its] = InMemoryTransport.createLinkedPair(), c = new Client({ name: "wire", version: "0" }, { supportedProtocolVersions: [version] });
    await createServer().connect(its);
    await c.connect(mine);
    return c;
  };
  const [a, b] = await Promise.all([open("2025-11-25"), open("2024-11-05")]);
  check("each has its own connection and handshake, and the same tools", a.getNegotiatedProtocolVersion() === "2025-11-25" && b.getNegotiatedProtocolVersion() === "2024-11-05" && json(await a.listTools()) === json(await b.listTools()));
  await a.close();
  check("…and one closing leaves the other open", (await b.listTools()).tools.length === MCP_TOOLS.length);
  await b.close();
}
fs.rmSync(BASE, { recursive: true, force: true });
report();

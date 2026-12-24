// What `dtwin init` and `dtwin doctor` conclude from a project (bridge/src/init.ts, doctor.ts): the stack it names, a
// .mcp.json entry spelt with ${VAR}, the token line of a dry run, and FIGMA_EXPORT_DIR. Each guess that was wrong sits
// beside the ones that must stay.
//   bun test/init-guesses.test.ts
// Temp dirs only; no bridge, no port.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { detectProfile, isOurMcpEntry, mcpEntryProblems, mcpEntryUnset, plan } from "../bridge/src/init.ts";
import type { McpEntry, PlanOptions } from "../bridge/src/init.ts";
import { checkProject } from "../bridge/src/doctor.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-guesses-"));
let n = 0;
function project(files: Record<string, unknown>): string {
  const d = path.join(root, String(n++));
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), typeof body === "string" ? body : JSON.stringify(body));
  }
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const saved: PlanOptions["token"] = { source: "file", path: "/x/bridge-token", created: false };

console.log("\nthe stack — a bundled profile only for a project that shows it:");
{
  const profile = (pkg: object): string | null => detectProfile(project({ "package.json": pkg }))?.profile ?? null;
  const deps = (...names: string[]) => ({ dependencies: Object.fromEntries(names.map((x) => [x, "1"])) });
  for (const p of ["vue", "nuxt", "@angular/core", "svelte", "solid-js", "astro", "express"]) check(`${p}: no profile, so build-screen asks`, profile(deps(p)) === null);
  check("an empty package.json: no profile", profile({}) === null);
  check("Tailwind in a Vue or Angular project is not web-tailwind (that profile writes React)", profile(deps("vue", "tailwindcss")) === null && profile(deps("@angular/core", "@tailwindcss/postcss")) === null);
  check("React (react, next, dev or peer dependency) is still web-css-modules", profile(deps("react")) === "web-css-modules" && profile(deps("next")) === "web-css-modules" && profile({ devDependencies: { react: "18" } }) === "web-css-modules" && profile({ peerDependencies: { react: "18" } }) === "web-css-modules");
  check("Tailwind, with React or with no framework named, is still web-tailwind", profile(deps("react", "tailwindcss")) === "web-tailwind" && profile(deps("tailwindcss")) === "web-tailwind");
  check("Astro with React is a React project", profile(deps("astro", "react")) === "web-css-modules");
  check("React Native is still react-native, and an optional peer on it is not", profile(deps("react", "react-native")) === "react-native" && profile({ peerDependencies: { react: "18", "react-native": "1" } }) === "web-css-modules");
  const target = (pkg: object): { doc: string; note: string } => {
    const a = plan(project({ "package.json": pkg }), { token: saved }).find((x) => x.kind === "write" && x.path === path.join("design", "target.json"));
    return a?.kind === "write" ? { doc: a.content, note: a.note } : { doc: "", note: "" };
  };
  const vue = target(deps("vue"));
  check("target.json for Vue: profile null, and it says Vue was seen", /"profile": null/.test(vue.doc) && /Vue is in package\.json/.test(vue.doc) && /Vue/.test(vue.note));
}

console.log("\n.mcp.json — an entry spelt with ${VAR}:");
{
  const srv = path.resolve(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts");
  const dir = path.dirname(srv);
  const flags = ["--no-install", "--no-env-file"];
  const fresh: McpEntry = { command: process.execPath, args: [...flags, srv] };
  const shared = { command: "${DT_BUN}", args: [...flags, "${DT_SRC}/figma-mcp.ts"] };
  const env = { DT_BUN: process.execPath, DT_SRC: dir };
  const planned = (entry: unknown, e: Record<string, string>) => {
    const d = project({ ".mcp.json": { mcpServers: { designtwin: entry } } });
    const a = plan(d, { mcp: true, mcpEntry: fresh, token: saved, probe: { env: e } }).find((x) => "path" in x && x.path === ".mcp.json");
    const wrote = a?.kind === "write" ? (JSON.parse(a.content) as { mcpServers: { designtwin: McpEntry } }).mcpServers.designtwin : null;
    return { kind: a?.kind, note: a?.note ?? "", wrote };
  };
  check("variables that lead to a working server: no problem, and init leaves the entry alone", mcpEntryProblems(shared, { env }).length === 0 && planned(shared, env).kind === "skip");
  check("${VAR:-default} is read when the variable is unset, and the variable wins when set", mcpEntryProblems({ command: process.execPath, args: [...flags, `\${DT_SRC:-${dir}}/figma-mcp.ts`] }, { env: {} }).length === 0
    && mcpEntryProblems({ command: process.execPath, args: [...flags, "${DT_SRC:-/nowhere}/figma-mcp.ts"] }, { env }).length === 0);
  const unset = planned(shared, {});
  check("a variable this shell does not have: left alone, and named", unset.kind === "skip" && /DT_BUN, DT_SRC are not set in this shell/.test(unset.note) && mcpEntryUnset(shared, {}).join() === "DT_BUN,DT_SRC");
  const gone = planned(shared, { ...env, DT_SRC: "/nowhere" });
  check("variables that lead nowhere: still repaired, showing where they led", gone.kind === "write" && /\/nowhere\/figma-mcp\.ts\) does not exist/.test(gone.note) && gone.wrote?.args[2] === srv);
  const bare = planned({ command: "${DT_BUN}", args: ["${DT_SRC}/figma-mcp.ts"] }, env);
  check("only bun's flags missing: they are added, and the variables stay", JSON.stringify(bare.wrote) === JSON.stringify(shared));
  const flagVar = { command: process.execPath, args: ["${BUN_NO_INSTALL}", "--no-env-file", srv] };
  check("a flag held in a variable this shell does not have: left alone", planned(flagVar, {}).kind === "skip" && planned(flagVar, { BUN_NO_INSTALL: "--no-install" }).kind === "skip" && planned(flagVar, { BUN_NO_INSTALL: "" }).kind === "write");
  const second = (key: string, entry: unknown) => plan(project({ ".mcp.json": { mcpServers: { [key]: entry } } }), { mcp: true, mcpEntry: fresh, token: saved, probe: { env: {} } }).find((x) => "path" in x && x.path === ".mcp.json");
  check("a script named only by an unset DTWIN_MCP: no second server is registered beside it", second("figma", { command: "bun", args: ["${DTWIN_MCP}"] })?.kind === "skip");
  check("…whatever the entry and the variable are called", second("design", { command: "bun", args: ["--no-install", "run", "${MCP_SCRIPT}"] })?.kind === "skip");
  check("a bun flag that is missing for certain is still reported beside an unset variable", mcpEntryProblems({ command: process.execPath, args: ["--conditions=${CONDITIONS}", srv] }, { env: {} }).some((p) => /without --no-install and --no-env-file/.test(p)));
  check("another server with an unset variable of its own does not stop the registration", second("figma-mcp-proxy", { command: "npx", args: ["mcp-remote", "${PROXY_URL}"] })?.kind === "write" && second("search", { command: "npx", args: ["search-mcp", "${SEARCH_KEY}"] })?.kind === "write");
  check("a literal path that is gone is still repaired", planned({ command: process.execPath, args: [...flags, "/nowhere/figma-mcp.ts"] }, env).kind === "write");
  check("the whole script path in one variable is recognised as ours", isOurMcpEntry({ command: "bun", args: ["${DT_MCP}"] }, { DT_MCP: srv }) && !isOurMcpEntry({ command: "bun", args: ["${DT_MCP}"] }, {}));
  const doc = (e: Record<string, string>) => checkProject(project({ ".mcp.json": { mcpServers: { designtwin: shared } } }), Date.now(), e).find((c) => c.id === "mcp");
  check("doctor: ok with the variables set, a note naming them when unset, a failure when they lead nowhere", doc(env)?.status === "ok" && doc({})?.status === "warn" && /DT_SRC/.test(doc({})?.detail ?? "") && doc({ ...env, DT_SRC: "/nowhere" })?.status === "fail");
}

console.log("\nthe token line:");
{
  const line = (token: PlanOptions["token"]): string => plan(project({}), { token }).find((a) => a.kind === "token")?.note ?? "";
  check("a dry run with no token says it would create one", line({ source: "ephemeral", path: null, created: false }) === "would create a bridge token");
  check("a token that really could not be saved still says so", /could NOT be saved/.test(line({ source: "ephemeral", path: null, created: false, persistError: new Error("EACCES") })));
}

console.log("\ndoctor — FIGMA_EXPORT_DIR:");
{
  const exported = { "pages/index.json": { layers: [] }, "design-system.json": { exportedAt: new Date().toISOString(), file: "App" } };
  const away = project(exported);
  const at = (d: string, env: Record<string, string>) => checkProject(d, Date.now(), env);
  const id = (cs: ReturnType<typeof at>, want: string) => cs.filter((c) => c.id === want);
  for (const [what, d] of [["with a design/", project({ "design/target.json": { profile: "web-tailwind" } })], ["with no design/", project({})]] as const) {
    const cs = at(d, { FIGMA_EXPORT_DIR: away });
    check(`${what}: doctor names that folder and reads the export in it`, (id(cs, "layout")[0]?.detail ?? "").includes(away) && id(cs, "export")[0]?.status === "ok");
  }
  const local = project({ "design/target.json": { profile: "web-tailwind" }, "design/export/design-system.json": exported["design-system.json"] });
  const plain = at(local, {});
  check("unset or empty: design/export, as before", id(plain, "layout").length === 0 && id(plain, "export")[0]?.status === "ok" && JSON.stringify(at(local, { FIGMA_EXPORT_DIR: "" })) === JSON.stringify(plain));
}
fs.rmSync(root, { recursive: true, force: true });
report();

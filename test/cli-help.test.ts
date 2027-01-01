// CLI help surface: per-verb help pages, the `--out` hint, the port override.
//   bun test/cli-help.test.ts
// No bridge, no plugin and no port: every case is a pure function or a `--help`/`token status` spawn.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import { bunSync, dtwinSync } from "./children.ts";
import { HELP, OWN_HELP_ROUTED, VERBS, VerbError, dtwinPortWarning, translate, verbHelp } from "../bridge/src/verbs.ts";
import { daemonRowStalenessNote } from "../bridge/src/staleness.ts";
import { UsageError, parseArgs } from "../bridge/src/figma-pull.ts";
import { COMMAND_ROWS, COMMAND_SUMMARY, MODIFIERS, VERB_DEFS } from "../bridge/src/cli-commands.ts";
import { checkPort } from "../bridge/src/doctor.ts";

const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "cli-help-"));
// FIGMA_BRIDGE_TOKEN keeps every spawn off the user's saved token; DTWIN_PORT is stripped unless a case sets it.
const run = (args: string[], extra: Record<string, string> = {}) => {
  const env: Record<string, string | undefined> = { ...process.env, FIGMA_BRIDGE_TOKEN: "t", ...extra };
  if (!("DTWIN_PORT" in extra)) delete env.DTWIN_PORT;
  return dtwinSync(args, { cwd, timeoutMs: 15000, env });
};
const usageError = (fn: () => unknown): string | null => {
  try { fn(); return null; } catch (e) { return e instanceof UsageError ? e.message : "not a UsageError: " + String(e); }
};

/** Why the CLI refuses a command line (the parser's or the verb table's message), or null when it takes it. */
const usageErrorOf = (fn: () => unknown): string | null => {
  try { fn(); return null; } catch (e) { if (e instanceof UsageError || e instanceof VerbError) return e.message; throw e; }
};

try {
  // Every verb row (cli-commands.ts VERB_ROWS) answers --help with ITS OWN page.
  console.log("\ncli help — per-verb pages, walking the verb table:");
  check("VERBS is exactly the verb table's words", JSON.stringify(VERBS) === JSON.stringify(VERB_DEFS.map((v) => v.word)));
  for (const { word: v, help } of VERB_DEFS) {
    if (v === "help") continue; // its page IS the full usage — below
    check(`${v}: has a HELP page, or answers through its own entry point`, (help !== undefined && HELP[v] === help) || OWN_HELP_ROUTED.includes(v));
    const r = run([v, "--help"]);
    check(`\`dtwin ${v} --help\` exits 0 and its first line starts "dtwin ${v}"`, r.status === 0 && r.stdout.startsWith(`dtwin ${v}`));
    if (help !== undefined) check(`${v}: the spawned page is the table's page (no full-usage fallthrough)`, r.stdout.trim() === help);
    if (help !== undefined && !OWN_HELP_ROUTED.includes(v) && v !== "seed" && v !== "mcp") check(`${v}: verbHelp answers with the row's page`, verbHelp([v, "--help"]) === help);
  }
  check("OWN_HELP_ROUTED is exactly the routed verbs without a page of their own",
    JSON.stringify(OWN_HELP_ROUTED) === JSON.stringify(VERB_DEFS.filter((v) => v.to === "routed" && !("help" in v)).map((v) => v.word)));
  const full = run(["help", "--help"]);
  check("`dtwin help --help` prints the full usage", full.status === 0 && full.stdout.startsWith("dtwin — pull a design") && full.stdout.includes("dtwin --stop"));
  check("`dtwin --help` carries every verb row's summary line, in row order", full.stdout.includes(COMMAND_SUMMARY + "\n"));
  const undocumented = [...COMMAND_ROWS.flatMap((r) => (r.flag ? [r.flag] : [])), ...MODIFIERS.map((m) => m.flag)].filter((f) => !new RegExp(`${f}\\b`).test(full.stdout));
  for (const f of undocumented) console.log("      undocumented: " + f);
  check("`dtwin --help` documents every command and modifier flag in the table", undocumented.length === 0);
  check("the whoami page says `connection` is the ADDRESSED file's socket", /ADDRESSED file/.test(HELP.whoami ?? ""));
  check("the serve page covers the idle shutdown", /FIGMA_DAEMON_IDLE_MIN/.test(HELP.serve ?? ""));
  check("`dtwin version --help` prints the page, not the bare version", !/^\d+\.\d+\.\d+\s*$/.test(run(["version", "--help"]).stdout));

  // `--out` and friends: outDir is positional.
  console.log("\ncli help — the --out hint:");
  for (const flag of ["--out", "-o", "--output", "--out-dir", "--outdir", "--dir"]) {
    const m = usageError(() => parseArgs(["--screenshot", "1:2", flag, "x.png"]));
    check(`${flag} x.png → "outDir is positional" + the right spelling`, !!m && /outDir is positional/.test(m) && /dtwin screenshot <id> <outDir>/.test(m) && /dtwin pull <outDir> --node <id>/.test(m));
  }
  const eq = usageError(() => parseArgs(["--screenshot", "1:2", "--out=x.png"]));
  check("--out=x.png (with =value) gets the same hint", !!eq && /outDir is positional/.test(eq));
  const typo = usageError(() => parseArgs(["--lsit"]));
  check("an ordinary typo still gets did-you-mean, not the outDir hint", !!typo && /did you mean --list/.test(typo) && !/outDir is positional/.test(typo));
  check("a positional outDir still parses", usageError(() => parseArgs(["--screenshot", "1:2", "shots"])) === null);
  const cli = run(["screenshot", "1:2", "--out", "x.png"]);
  check("end to end: `dtwin screenshot 1:2 --out x.png` exits 1 with the hint, before any bridge starts",
    cli.status === 1 && /outDir is positional/.test(cli.stderr) && !/listening/.test(cli.stderr));

  // the port override is documented, and DTWIN_PORT is called out.
  console.log("\ncli help — the port override:");
  check("`dtwin --help` documents FIGMA_BRIDGE_PORT", /FIGMA_BRIDGE_PORT/.test(run(["--help"]).stdout));
  check("…and says there is no --port flag and DTWIN_PORT is not read", /no --port flag/.test(run(["--help"]).stdout) && /DTWIN_PORT is not read/.test(run(["--help"]).stdout));
  const free = checkPort(8788, { free: true }, null, "8788");
  check("doctor's free-port line names FIGMA_BRIDGE_PORT=8788 when it is set", free.status === "ok" && /FIGMA_BRIDGE_PORT=8788/.test(free.detail));
  const dflt = checkPort(8787, { free: true }, null);
  check("…and says how to select another port when it is the default", dflt.status === "ok" && /default; FIGMA_BRIDGE_PORT selects 8788\/8789/.test(dflt.detail));
  check("dtwinPortWarning: unset → null, set → the FIGMA_BRIDGE_PORT sentence",
    dtwinPortWarning({}) === null && /DTWIN_PORT is not read — use FIGMA_BRIDGE_PORT/.test(dtwinPortWarning({ DTWIN_PORT: "8788" }) ?? ""));
  const warned = run(["token", "status"], { DTWIN_PORT: "8788" });
  check("`dtwin token status` with DTWIN_PORT=8788 prints the warning", /DTWIN_PORT is not read — use FIGMA_BRIDGE_PORT \(8787\/8788\/8789\)/.test(warned.stderr));
  check("…and without DTWIN_PORT there is no such warning", !/DTWIN_PORT/.test(run(["token", "status"]).stderr));
  check("--help stays side-effect free: no warning there", !/DTWIN_PORT is not read —/.test(run(["--help"], { DTWIN_PORT: "8788" }).stderr));

  // the cost of `list libraries` is told straight: one Figma call per enabled library
  // collection plus a whole-document instance walk, ~2 s with no libraries — never a bare "5-15s", and the MCP
  // tool does not call it CHEAP. The MCP descriptions are string literals in figma-mcp.ts (not exported).
  console.log("\ncli help — time wording:");
  const pageList = HELP.list ?? "";
  const mcpSrc = (() => { try { return fs.readFileSync(path.join(import.meta.dirname, "..", "bridge", "src", "figma-mcp.ts"), "utf8"); } catch { return ""; } })();
  const libTool = (/"figma_list_libraries",\s*\{\s*description:([\s\S]*?)inputSchema/.exec(mcpSrc)?.[1] ?? "").replace(/"\s*\+\s*"/g, "");
  check("the list page gives a range with its cause and the no-libraries case, not a bare 5-15", /few seconds to ~15 s/.test(pageList) && /about 2 s when no\s+libraries are enabled/.test(pageList) && !/5-15/.test(pageList));
  check("no help page says \"5-15\" without the no-libraries clause", Object.values(HELP).every((h) => !/5-15/.test(h) || /no\s+libraries|~2 s/.test(h)));
  check("the MCP figma_list_libraries description was found in the source", libTool.length > 200);
  check("…and is not \"CHEAP discovery\": it calls itself the slowest discovery read, ~2 s with no libraries", !/CHEAP discovery/.test(libTool) && /SLOWEST discovery read/.test(libTool) && /about 2 s when no libraries are enabled/.test(libTool));
  check("figma-mcp.ts has no \"CHEAP discovery\" anywhere", mcpSrc.length > 0 && !/CHEAP discovery/.test(mcpSrc));
  check("the MCP description keeps figma_list_libraries out of the default order (never \"Call this BEFORE exporting\")",
    !/Call this BEFORE exporting/.test(libTool) && /Not part of the default discovery order \(figma_status -> figma_list_pages -> figma_list_children -> figma_export_url\)/.test(libTool));
  check("the per-collection reads are one call each (fanned out), never \"one at a time\" — list page and MCP description",
    !/one at a time/.test(libTool) && !/one at a time/.test(pageList) && /one Figma call per enabled library variable collection/.test(libTool) && /one Figma\s+call per enabled library variable collection/.test(pageList));
  const dsTool = (/"figma_export_design_system",\s*\{\s*description:([\s\S]*?)inputSchema/.exec(mcpSrc)?.[1] ?? "").replace(/"\s*\+\s*"/g, "");
  check("the MCP design-system description gives ~15–40 s and the progress-token caveat", /~15–40 s on a real file/.test(dsTool) && /progress only to clients that send a progress token/.test(dsTool));
  check("…and says the pull is not the library's catalog, with the --as-library route (no \"fewer of them\")", /never the library's catalog/.test(dsTool) && /--as-library/.test(dsTool) && !/fewer of them/.test(dsTool));
  check("the pull help page says the same for --design-system", /CONSUMES a library/.test(HELP.pull ?? "") && /never the library's\s+catalog/.test(HELP.pull ?? ""));
  check("the list page documents children's childCount and `title`; the screenshot page says \"at the default scale\"", /childCount/.test(pageList) && /`title`/.test(pageList) && /at the default scale it leaves no duplicate/.test(HELP.screenshot ?? ""));

  // A command a hint, a help page or a guide tells the user to run must be one the CLI takes (#561: a hint said
  // `dtwin serve --stop`, a pair the parser refuses). Every `dtwin …` between backticks in the sources and the docs is
  // run through the real parser; one with a placeholder in it (<id>, [flags], …) or built from a variable is not read.
  console.log("\ncli help — every quoted `dtwin …` command is one the CLI takes:");
  {
    const ROOT = path.join(import.meta.dirname, "..");
    const WHERE = ["bridge/src", "design-to-code", "figma-plugin/src", "figma-plugin/ui.template.html", "claude-plugin/hooks", "claude-plugin/skills", "claude-plugin/agents",
      "docs", "README.md", "ARCHITECTURE.md", "bridge/README.md", "claude-plugin/README.md"];
    // Named in a sentence, not given to run: a command without its value, and the ones shown as what the CLI refuses
    // (verbs.ts, and the README on a word that is not a folder).
    const NAMED_NOT_RUN = ["dtwin list children", "dtwin screenshot", "dtwin pull --as-library", "dtwin export", "dtwin whomai",
      "dtwin ls", "dtwin check", "dtwin lst", "dtwin lsit", "dtwin LIST", "dtwin whoami x"];
    const routed = new Set<string>(VERB_DEFS.filter((v) => v.to === "routed").map((v) => v.word));
    const files = WHERE.flatMap((w) => {
      const at = path.join(ROOT, w);
      if (!fs.existsSync(at)) return [];
      if (fs.statSync(at).isFile()) return [w];
      return (fs.readdirSync(at, { recursive: true }) as string[]).map((f) => path.join(w, f)).filter((f) => /\.(ts|md|html)$/.test(f) && !f.includes("node_modules") && !/[\\/]evals[\\/]/.test(f));
    });
    const refused: string[] = [];
    const named = new Set<string>();
    let read = 0;
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const m of src.matchAll(/\\?`((?:FIGMA_BRIDGE_PORT=\d+ )?dtwin(?: [^`\\\n]*)?)\\?`/g)) {
        const cmd = (m[1] ?? "").replace(/^FIGMA_BRIDGE_PORT=\d+ /, "").trim();
        if (/[<>…$[\]|{}"'+]|\.\.\./.test(cmd)) continue;
        const argv = cmd.split(/\s+/).slice(1);
        read++;
        // doctor, init, plugin, … answer through their own entry points; --help and the version never reach the parser.
        if ((argv[0] !== undefined && routed.has(argv[0])) || argv.includes("--help") || argv[0] === "version" || argv[0] === "--version") continue;
        const why = usageErrorOf(() => parseArgs(translate(argv)));
        if (why === null) continue;
        if (NAMED_NOT_RUN.includes(cmd)) named.add(cmd);
        else refused.push(`${f}: \`${cmd}\` — ${why}`);
      }
    }
    for (const r of refused) console.log("      refused: " + r);
    check(`the sources and docs were read (${files.length} files, ${read} commands)`, files.length > 100 && read > 300);
    check("none of them is refused by the parser", refused.length === 0);
    check("the list of commands that are only named is not stale", NAMED_NOT_RUN.every((c) => named.has(c)));
    check("`dtwin serve --stop` is what the parser refuses, and `dtwin --stop` / `dtwin stop` what it takes",
      /different commands/.test(usageErrorOf(() => parseArgs(translate(["serve", "--stop"]))) ?? "") && usageErrorOf(() => parseArgs(["--stop"])) === null && usageErrorOf(() => parseArgs(translate(["stop"]))) === null);
    const staleRow = daemonRowStalenessNote({ connId: "c1" }) ?? "";
    check("the old-daemon note gives a restart the parser takes", /`dtwin --stop` then `dtwin serve`/.test(staleRow));
  }

  // \x60dtwin seed --help\x60 says where a mapping with only a node id gets its name. The places it names, in the order it
  // names them, are the ones a run reads (#561: it named <outDir>/design-system.json alone, which is the fallback).
  console.log("\ncli help \u2014 the seed page names the export a run reads:");
  {
    const page = HELP.seed ?? "";
    const places = [...page.matchAll(/<outDir>\/((?:export\/)?design-system\.json)/g)].map((m) => m[1] ?? "");
    check("the page names <outDir>/export/design-system.json first, then the flat layout's", places.join(" ") === "export/design-system.json design-system.json");
    /** A project whose one Code Connect file has a node id and no component name, with a catalog at each of \x60at\x60. */
    const seeded = (at: readonly string[]): string[] => {
      const proj = fs.mkdtempSync(path.join(cwd, "seed-"));
      fs.writeFileSync(path.join(proj, "card.figma.tsx"), "// url=https://figma.com/design/x?node-id=1-2\n// source=Card.tsx\n");
      for (const rel of at) {
        const file = path.join(proj, "design", rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ components: [{ id: "1:2", name: "Named by " + rel }] }));
      }
      const r = run(["seed", proj, path.join(proj, "design")]);
      const map = path.join(proj, "design", "components.json");
      if (r.status !== 0) return ["exit " + String(r.status)];
      if (!fs.existsSync(map)) return /1 mapping\(s\) skipped/.test(r.stderr) ? [] : ["nothing written, and no warning"];
      return Object.keys(JSON.parse(fs.readFileSync(map, "utf8")) as Record<string, unknown>);
    };
    check("with both there, a run takes the name from the first place the page names", seeded(places).join() === "Named by " + String(places[0]));
    check("with only the second, a run takes it from there", seeded(places.slice(1)).join() === "Named by " + String(places[1]));
    check("with neither, the mapping is skipped with a warning, as the page says", seeded([]).length === 0 && /without it, such a mapping is\s+skipped/.test(page));
  }

  // claude-plugin/build-scripts.ts takes the output dir as argv[2]; a flag must not be taken for it (`--help` would write
  // the bundles into ./--help). Run it with a temp cwd so a regression cannot litter the repo.
  console.log("\ncli help — build-scripts --help:");
  const BUILD = path.join(import.meta.dirname, "..", "claude-plugin", "build-scripts.ts");
  const bs = (arg: string) => bunSync([BUILD, arg], { cwd, timeoutMs: 30000 });
  const h = bs("--help");
  const bad = bs("--nope");
  check("`build-scripts.ts --help` exits 0, prints usage and creates no `--help` directory; another dash argument is a usage error (exit 2, stderr), also writing nothing",
    h.status === 0 && /usage: bun claude-plugin\/build-scripts\.ts/.test(h.stdout) && !fs.existsSync(path.join(cwd, "--help"))
    && bad.status === 2 && /usage:/.test(bad.stderr) && !fs.existsSync(path.join(cwd, "--nope")));
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}

report();

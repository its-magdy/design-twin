// `dtwin init` — one command to set a PROJECT up for Design Twin, run from that project's root.
//
// Before this, onboarding was eleven manual steps across four docs: create design/, hand-write
// target.json, find the bridge token, hand-write a .mcp.json with an absolute path, remember the two
// `claude plugin` commands. Each is small; together they are where a new user gives up. init does
// every one that can be done from a terminal and PRINTS the two that cannot (importing the plugin
// into Figma and pasting the token are clicks in Figma's UI — nothing can do them for you).
//
// Rules it keeps:
//   - Never overwrites. Every file it would write is skipped, and said so, if it already exists;
//     .mcp.json is MERGED (an existing "figma" entry is left exactly as it is). The one exception is
//     an entry of OURS that can no longer start (mcpEntryProblems: a bun or figma-mcp.ts that is gone or spelt through a versioned Homebrew Cellar folder,
//     a Node-era `node …/dist/figma-mcp.js`, bun without its two flags, a `bunx @design-twin/dtwin mcp` that fetches the
//     package at start-up): --mcp re-points that entry, under
//     its own key and keeping its other fields, at this install — and says so (--dry-run only says so).
//   - Needs no bridge, no plugin, no port: it only touches the project directory and the per-user
//     token file, so it works while a daemon or the MCP server holds 8787.
//   - The MCP registration is opt-in (--mcp): the MCP server binds the same port as the CLI, so a
//     project that registers it cannot run one-shot `dtwin` pulls while Claude Code is open —
//     a trade-off the user should choose, not inherit from a setup command.
//
//   dtwin init            # design/, design/target.json (detected stack), bridge token, next steps
//   dtwin init --mcp      # …and register the MCP server in ./.mcp.json
//   dtwin init --dry-run  # say what it would do, write nothing

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import * as tokenStore from "./token-store.ts";
import type { ResolvedToken } from "./token-store.ts";
import * as LAYOUT from "./project-layout.ts";
import { ifDefined, isRecord } from "./json-util.ts";
import { exitCli } from "./stdio.ts";
import { errMsg } from "./errmsg.ts";
import { ALLOWED_PORTS, parsePortEnv } from "./ports.ts";
import { hiddenHint, importStep, installPlugin, nextSteps, pluginHome, statusWords } from "./plugin-install.ts";
import { bunxCacheOf, installOf, stableBunPath, stableKegPath } from "./install-layout.ts";
import { pasteToken, runPlugin, sentence } from "./hints.ts";

/** One .mcp.json server entry, as init writes it. */
export interface McpEntry {
  command: string;
  args: string[];
}

/** The part of .mcp.json init (and doctor) reads: `mcpServers`, when present, must be an object. A
 *  `null`, array or string there would crash init or be spread character-by-character into the
 *  rewritten file. Loose: every other key passes the check and is carried through untouched. */
// A JSON value's kind, for a message a person reads ("not a string", not zod's "received string").
const jsonKind = (x: unknown): string => (x === null ? "null" : Array.isArray(x) ? "an array" : typeof x === "object" ? "an object" : "a " + typeof x);
const McpJsonSchema = z.looseObject(
  { mcpServers: z.record(z.string(), z.unknown(), { error: (iss) => `\`mcpServers\` must be an object of server entries, not ${jsonKind(iss.input)}` }).optional() },
  { error: (iss) => `must be a JSON object, not ${jsonKind(iss.input)}` },
);

/** Check a parsed .mcp.json. On success, `doc` and `servers` are the user's OWN objects, not zod's
 *  copies: zod moves the keys it knows to the front and drops a key named "__proto__", and init
 *  rewrites this file — it must keep its key order and every entry. `error` is one line. */
function readMcpJson(raw: unknown): { doc: Record<string, unknown>; servers: Record<string, unknown> } | { error: string } {
  const r = McpJsonSchema.safeParse(raw);
  if (!r.success || !isRecord(raw)) return { error: r.success ? "must be a JSON object" : r.error.issues.map((i) => i.message).join("; ") };
  return { doc: raw, servers: isRecord(raw.mcpServers) ? raw.mcpServers : {} };
}

/** One step of init's plan (see `plan`), discriminated on `kind`: the file-touching kinds carry their
 *  `path`, "write" its `content` (and `merge` for the one write allowed onto an existing file). */
export type InitAction =
  | { kind: "skip"; path: string; note: string }
  | { kind: "mkdir"; path: string; note: string }
  | { kind: "write"; path: string; content: string; merge?: boolean; note: string }
  | { kind: "note"; note: string }
  | { kind: "token"; note: string };

export interface PlanOptions {
  mcp?: boolean;
  mcpEntry?: McpEntry;
  /** Why no entry may be written from this install (bunxRefusal), or absent. */
  refuseMcp?: string;
  /** How entries already in .mcp.json are looked at (mcpEntryProblems). */
  probe?: EntryProbe;
  /** FIGMA_BRIDGE_PORT as init was started with it: which port the note on a new MCP entry names. */
  portEnv?: string;
  /** The resolved bridge token (token-store resolve()) — only these fields are read. */
  token: Pick<ResolvedToken, "source" | "path" | "created" | "persistError">;
}

// The profiles build-screen ships. Named in target.json when detection finds nothing, so the user can
// fill it in without going to look for the list.
export const PROFILES = ["web-tailwind", "web-css-modules", "react-native", "swiftui", "android-compose", "flutter"];

// The key the MCP server is registered under in .mcp.json — matches the server's own name
// (bridge/src/figma-mcp.ts), so its tools surface as mcp__designtwin__figma_status etc.
const MCP_KEY = "designtwin";

// Is this .mcp.json entry Design Twin's server, under ANY key? It points at figma-mcp.{ts,js} (what
// init writes: bridge/src/figma-mcp.ts — or the bridge/dist/figma-mcp.js / .mjs / .mts an older init
// wrote), or runs `@design-twin/dtwin mcp` (the npx/bunx form — ours, but one init repairs; `designtwin` is the package's
// name before it moved under the npm org). One rule for init (don't double-register) and doctor (report it).
const PACKAGE_NAMES: readonly string[] = ["@design-twin/dtwin", "designtwin"];
// `env` is what a ${VAR} in the entry is read from (expandMcpVars): `"${DTWIN_MCP}"` can name the script too.
const isOurMcpEntry = (e: unknown, env: Env = process.env): boolean => {
  // Untyped JSON from the user's .mcp.json: only an object can carry `args` (JSON has no other shape that does).
  const args: unknown = e && typeof e === "object" ? (e as { args?: unknown }).args : undefined;
  return !!e && Array.isArray(args) && (args.some((a) => FIGMA_MCP_SCRIPT.test(expandMcpVars(String(a), env).text)) || (args.some((a) => PACKAGE_NAMES.includes(String(a))) && args.includes("mcp")));
};
const FIGMA_MCP_SCRIPT = /(^|[\\/])figma-mcp\.(mjs|mts|ts|js)$/;

type Env = Record<string, string | undefined>;

/** `${VAR}` and `${VAR:-default}` in a .mcp.json value, expanded the way Claude Code does it when it starts the
 *  server (code.claude.com/docs/en/mcp, "Environment variable expansion in .mcp.json"). `unset` names each variable
 *  this shell has no value for and the entry gives no default: its text stays as written, so nothing may be concluded from it. */
function expandMcpVars(s: string, env: Env): { text: string; unset: string[] } {
  const unset: string[] = [];
  const text = s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (whole: string, name: string, fallback: string | undefined) => {
    const v = env[name] ?? fallback;
    // A default that itself holds a variable is not something this reads.
    if (v !== undefined && !v.includes("${")) return v;
    unset.push(name);
    return whole;
  });
  return { text, unset };
}

/** An entry that may be ours, though this shell cannot say: bun (or node, or a command that is itself unset) runs a script
 *  whose whole path is a variable it has no value for. Registering beside it could start the server twice. A variable
 *  anywhere else (another server's URL or key) says nothing about whose it is. */
function maybeOurMcpEntry(e: unknown, env: Env = process.env): boolean {
  if (!isRecord(e) || typeof e.command !== "string" || !Array.isArray(e.args)) return false;
  const cmd = expandMcpVars(e.command, env);
  if (!cmd.unset.length && !/^(bun|node)(\.exe)?$/i.test(path.basename(cmd.text))) return false;
  const script = e.args.map((a) => expandMcpVars(String(a), env).text).find((a) => !a.startsWith("-") && a !== "run");
  return script !== undefined && /^\$\{[^}]*\}$/.test(script);
}

/** The variables an entry's command and arguments use that this shell cannot give a value for. Claude Code may be
 *  started with them set, so init leaves such a path alone and doctor says it was not checked. */
function mcpEntryUnset(e: unknown, env: Env = process.env): string[] {
  if (!isRecord(e)) return [];
  const parts = [e.command, ...(Array.isArray(e.args) ? (e.args as unknown[]) : [])].filter((x) => typeof x === "string");
  return [...new Set(parts.flatMap((x) => expandMcpVars(x, env).unset))];
}

// The flags every user-facing bun invocation carries (the bin shebang's): no auto-install from the registry, and the
// project's .env stays out of the server's environment.
const BUN_FLAGS = ["--no-install", "--no-env-file"] as const;

const bunxRefusal = (cache: string): string =>
  `this dtwin runs from a bunx cache (${cache}) that Bun replaces or deletes on its own — a .mcp.json entry pointing into it would stop starting one day. ` +
  "Install it for good (`bun add -g @design-twin/dtwin`, or in a clone: `bun install`, then `cd bridge && bun link`), and run `dtwin init --mcp` from that install";

/** How to look at the machine (seams for the suites): does a path exist, and what does a bare command resolve to. */
export interface EntryProbe {
  exists?: (p: string) => boolean;
  which?: (cmd: string) => string | null;
  /** What a ${VAR} in the entry expands from. */
  env?: Env;
  /** Where a relative path in the entry resolves from (Claude Code starts the server in the project root). */
  cwd?: string;
}

/** A path that works today but sits in a versioned Homebrew folder the next `brew upgrade` deletes — when the opt
 *  spelling of it exists (stableKegPath), so init's repair has somewhere stable to point. Empty otherwise. */
function kegProblem(what: string, p: string): string[] {
  const stable = stableKegPath(p);
  return stable === p ? [] : [`${what} ${p} is in a versioned Homebrew folder the next \`brew upgrade\` deletes (the stable spelling is ${stable})`];
}

/** What is wrong with an .mcp.json entry of OURS (isOurMcpEntry), one phrase each — empty when it will start: its command
 *  exists, it runs on Bun (not Node, not the old bridge/dist build), it names a server script (not a package bunx would
 *  fetch), that script exists outside a bunx cache, neither is spelt through a versioned Homebrew Cellar folder, and bun gets the two flags before that script. The ONE rule for init (repair it) and doctor (report it). */
function mcpEntryProblems(e: unknown, { exists = fs.existsSync, which = (c) => Bun.which(c), cwd = process.cwd(), env = process.env }: EntryProbe = {}): string[] {
  if (!isRecord(e) || typeof e.command !== "string" || e.command === "") return ["it has no `command`"];
  const rawArgs = Array.isArray(e.args) ? e.args.map(String) : [];
  // Judged as Claude Code will run it, named as the file spells it.
  const cmd = expandMcpVars(e.command, env);
  const command = cmd.text;
  const args = rawArgs.map((a) => expandMcpVars(a, env).text);
  const spelt = (raw: string, text: string): string => (raw === text ? raw : `${raw} (${text})`);
  const shown = spelt(e.command, command);
  const out: string[] = [];
  const base = path.basename(command).toLowerCase().replace(/\.(exe|cmd|bat)$/, "");
  const nodeShaped = ["node", "nodejs", "npx", "npm"].includes(base);
  if (nodeShaped) out.push(`it runs on Node (\`${shown}\`) — Design Twin runs on Bun only`);
  if (!cmd.unset.length) {
    const found = /[\\/]/.test(command) ? exists(path.resolve(cwd, command)) : which(command) !== null;
    if (!found) out.push(`its command \`${shown}\` ${/[\\/]/.test(command) ? "does not exist" : "is not on PATH"}`);
    else if (/[\\/]/.test(command)) out.push(...kegProblem("its command", path.resolve(cwd, command)));
  }
  const i = args.findIndex((a) => FIGMA_MCP_SCRIPT.test(a));
  const script = args[i];
  // No server script: the package-runner form (`bunx @design-twin/dtwin mcp`, `bun x @design-twin/dtwin mcp`, an older `npx designtwin
  // mcp`). It names a package, not this install: bunx fetches it from the registry at start-up (network, unpinned, outside
  // any lockfile) and, with or without --no-install, may run whatever copy sits in its own cache — the one Bun replaces or
  // deletes on its own. That is the ephemeral registration init refuses to write, so it is one to repair, not to keep.
  if (script === undefined) {
    out.push(`it runs the server by package name (\`${[e.command, ...rawArgs].join(" ")}\`) — bunx fetches that from the registry, or a bunx cache Bun replaces or deletes on its own, at every start`);
    return out;
  }
  const abs = path.resolve(cwd, script);
  const shownScript = spelt(rawArgs[i] ?? script, script);
  const scriptKnown = !expandMcpVars(rawArgs[i] ?? script, env).unset.length;
  // figma-mcp.js / .mjs (bridge/dist, or the older bridge/figma-mcp.mjs) is the Node-era build: the package ships .ts now
  if (/\.m?js$/.test(script)) out.push(`it points at the old Node build (${shownScript})`);
  else if (scriptKnown && !exists(abs)) out.push(`its server script ${shownScript} does not exist`);
  else if (scriptKnown) out.push(...kegProblem("its server script", abs));
  const cache = bunxCacheOf(abs);
  if (cache) out.push(`its server script is in a bunx cache (${cache}) that Bun replaces or deletes on its own`);
  if (!nodeShaped) {
    if (base !== "bun" && !cmd.unset.length) out.push(`it does not run the server with bun (\`${shown}\`)`);
    else {
      // An argument this shell cannot expand may BE the flag: nothing to conclude, as with a path.
      const unread = rawArgs.slice(0, i).some((a) => expandMcpVars(a, env).text.startsWith("${"));
      const missing = unread ? [] : BUN_FLAGS.filter((f) => { const at = args.indexOf(f); return at < 0 || at > i; });
      if (missing.length) out.push(`bun runs it without ${missing.join(" and ")} (a project's .env would reach the server, and a missing import would be fetched from the registry)`);
    }
  }
  return out;
}

/** "FOO is not set in this shell", for the entries whose paths could not be checked. */
const unsetNote = (names: string[]): string => `${names.join(", ")} ${names.length === 1 ? "is" : "are"} not set in this shell, and Claude Code needs ${names.length === 1 ? "it" : "them"} to start the server`;

/** What to write over a broken entry: this install's command and script, unless the entry spells its paths with
 *  variables (a file shared by a team) and lacks only bun's flags — then its own spelling, with the flags added. */
function repairedMcpEntry(old: Record<string, unknown>, mcpEntry: McpEntry, probe: EntryProbe): McpEntry {
  if (typeof old.command !== "string" || !Array.isArray(old.args)) return mcpEntry;
  const args = old.args.map(String);
  const own: McpEntry = { command: old.command, args: [...BUN_FLAGS, ...args.filter((a) => !(BUN_FLAGS as readonly string[]).includes(a))] };
  const usesVars = [own.command, ...own.args].some((x) => expandMcpVars(x, {}).text !== x || expandMcpVars(x, {}).unset.length > 0);
  return usesVars && mcpEntryProblems(own, probe).length === 0 ? own : mcpEntry;
}

// Does package.json list vite in dependencies or devDependencies?
function usesVite(cwd: string): boolean {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8")) as unknown; } catch { return false; }
  return isRecord(raw) && [raw.dependencies, raw.devDependencies].filter(isRecord).some((d) => "vite" in d);
}

// Does package.json list Tailwind v4 (tailwindcss not pinned to v3, or its v4-only Vite/PostCSS plugin) in dependencies or devDependencies?
function usesTailwind(cwd: string): boolean {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8")) as unknown; } catch { return false; }
  if (!isRecord(raw)) return false;
  const deps = [raw.dependencies, raw.devDependencies].filter(isRecord);
  // @tailwindcss/vite and @tailwindcss/postcss exist only for v4. `tailwindcss` itself counts unless its
  // range is clearly v3 (^3 / ~3 / 3.x / >=3 <4): v3 scans only its `content` globs, so the note would be wrong.
  if (deps.some((d) => "@tailwindcss/vite" in d || "@tailwindcss/postcss" in d)) return true;
  const range = deps.map((d) => d.tailwindcss).find((v) => v !== undefined);
  if (range === undefined) return false;
  // Each `||` alternative on its own: "^3.0.0 || ^4.0.0" allows v4, so it still gets the note.
  const isV3 = (r: string): boolean => /^\s*(?:[\^~]|>=?\s*)?v?3(?:$|[.\s<x*])/.test(r) && (!/^\s*>/.test(r) || /<\s*v?4/.test(r)); // ">=3" alone may be v4
  return !(typeof range === "string" && range.split("||").every(isV3));
}

// Web frameworks no bundled profile covers: both web profiles write React components. By the package each one's
// projects list, with the name a person knows it by.
const OTHER_FRAMEWORKS: Record<string, string> = {
  vue: "Vue", nuxt: "Nuxt", "@angular/core": "Angular", svelte: "Svelte", "@sveltejs/kit": "SvelteKit", "solid-js": "Solid", preact: "Preact",
  "@builder.io/qwik": "Qwik", "@qwik.dev/core": "Qwik", lit: "Lit", "ember-source": "Ember", astro: "Astro",
};
const REACT_PACKAGES = ["react", "react-dom", "next", "gatsby", "@remix-run/react"];

/** The dependencies package.json lists, or null without a readable one. React also counts as a peer dependency: a component library names it there. */
function projectDeps(cwd: string): Record<string, unknown> | null {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8")) as unknown; } catch { return null; }
  if (!isRecord(raw)) return null;
  const peer = isRecord(raw.peerDependencies) ? raw.peerDependencies : {};
  return { ...Object.fromEntries(REACT_PACKAGES.filter((p) => p in peer).map((p) => [p, peer[p]])), ...(isRecord(raw.dependencies) ? raw.dependencies : {}), ...(isRecord(raw.devDependencies) ? raw.devDependencies : {}) };
}

/** The framework a project uses that no bundled profile covers, as a person names it, or null. A project that also
 *  lists React (Astro with React islands) is a React one, except beside Vue or Angular, where nobody can tell which it builds with. */
function otherFramework(deps: Record<string, unknown>): string | null {
  const hit = Object.keys(OTHER_FRAMEWORKS).find((p) => p in deps);
  if (hit === undefined) return null;
  const react = REACT_PACKAGES.some((p) => p in deps);
  return react && !["vue", "nuxt", "@angular/core"].some((p) => p in deps) ? null : OTHER_FRAMEWORKS[hit] ?? null;
}

// Same detection order build-screen's step 0 documents — first match wins, most specific first. A guess is written
// only when the project shows it: a wrong one is never asked about again (build-screen asks on profile:null).
function detectProfile(cwd: string): { profile: string; because: string } | null {
  const has = (f: string) => fs.existsSync(path.join(cwd, f));
  const read = (f: string): string => { try { return fs.readFileSync(path.join(cwd, f), "utf8"); } catch { return ""; } };
  const ls: string[] = (() => { try { return fs.readdirSync(cwd); } catch { return []; } })();
  const deps = projectDeps(cwd);
  if (deps) {
    if ("react-native" in deps || "expo" in deps) return { profile: "react-native", because: "react-native/expo in package.json" };
    if (("tailwindcss" in deps || "@tailwindcss/vite" in deps || "@tailwindcss/postcss" in deps) && otherFramework(deps) === null) return { profile: "web-tailwind", because: "tailwindcss in package.json" };
  }
  if (has("pubspec.yaml") && /^\s*flutter\s*:/m.test(read("pubspec.yaml"))) return { profile: "flutter", because: "flutter in pubspec.yaml" };
  if (has("Package.swift") || ls.some((f) => f.endsWith(".xcodeproj") || f.endsWith(".xcworkspace"))) return { profile: "swiftui", because: "an Xcode project / Package.swift" };
  for (const g of ["build.gradle.kts", "build.gradle", "app/build.gradle.kts", "app/build.gradle"]) {
    if (/compose/i.test(read(g))) return { profile: "android-compose", because: "Compose in " + g };
  }
  const react = deps && otherFramework(deps) === null ? REACT_PACKAGES.find((p) => p in deps) : undefined;
  if (react !== undefined) return { profile: "web-css-modules", because: `${react} in package.json, with no Tailwind` };
  return null;
}

// Which port the MCP server will hold. The entry sets none: the server reads FIGMA_BRIDGE_PORT from the environment
// Claude Code is started with, which need not be this shell's — so a port other than the default is named with that condition.
function mcpPortNote(raw: string | undefined): string {
  const { port, invalid } = parsePortEnv(raw);
  if (invalid !== undefined) return `It will not start where FIGMA_BRIDGE_PORT=${invalid} is set: the port must be one of ${ALLOWED_PORTS.join(", ")}`;
  const held = port === ALLOWED_PORTS[0] ? `port ${port}` : `port ${port} if Claude Code is started with FIGMA_BRIDGE_PORT=${port} too, else port ${ALLOWED_PORTS[0]}`;
  return `While it runs it holds ${held} — use its writeToDisk:true instead of one-shot dtwin pulls`;
}

// Pure planner: what init WOULD do in `cwd`. Returns { actions:[{kind, path?, content?, note}], steps:[…] }.
// Split from the writer so the test suite can assert the plan without touching a real HOME.
function plan(cwd: string, { mcp = false, mcpEntry, refuseMcp, probe, portEnv, token }: PlanOptions): InitAction[] {
  const actions: InitAction[] = [];
  const rel = (p: string) => path.relative(cwd, p) || ".";

  const designDir = path.join(cwd, LAYOUT.DESIGN_DIR);
  actions.push(fs.existsSync(designDir) ? { kind: "skip", path: rel(designDir), note: "exists" } : { kind: "mkdir", path: rel(designDir), note: "your decisions live here" });

  // design/export/ is created up front, empty, precisely so the split is visible BEFORE the first
  // pull rather than discovered after one. dtwin writes only here.
  const exportDir = path.join(cwd, LAYOUT.EXPORT_DIR);
  actions.push(fs.existsSync(exportDir) ? { kind: "skip", path: rel(exportDir), note: "exists" } : { kind: "mkdir", path: rel(exportDir), note: "where every pull lands — safe to delete and re-pull" });

  // The README is the only thing that can tell a future reader which half of design/ a re-pull is
  // allowed to destroy. A comment in our source cannot; a directory name alone only hints.
  const readme = path.join(designDir, "README.md");
  if (fs.existsSync(readme)) actions.push({ kind: "skip", path: rel(readme), note: "exists — left as is" });
  else actions.push({ kind: "write", path: rel(readme), content: LAYOUT.README, note: "what dtwin owns vs what you own" });

  // target.json is written ALWAYS, even when no stack could be detected.
  //
  // Skipping it in that case would make `dtwin init --help`'s own promise ("Creates design/
  // and design/target.json") false, and leave every later step reading a file that is simply not there
  // — the verify skill's step 1 `cat`s it and would move on in silence. A file that
  // says "nobody has decided yet" is a far better artifact than an absent one: build-screen can fill
  // it in, and everything downstream has one place to look.
  const targetFile = path.join(cwd, LAYOUT.TARGET_FILE);
  if (fs.existsSync(targetFile)) actions.push({ kind: "skip", path: rel(targetFile), note: "exists — left as is" });
  else {
    const d = detectProfile(cwd);
    const deps = d ? null : projectDeps(cwd);
    const other = deps && otherFramework(deps);
    // What was seen, so the person can tell "we do not cover this" from "we did not look".
    const seen = other ? `${other} is in package.json, and no bundled profile covers it` : deps ? "package.json names no UI framework a bundled profile covers" : "no stack was detected in this directory";
    const doc = d
      ? { profile: d.profile, detectedFrom: d.because }
      : { profile: null, note: sentence(seen) + " build-screen asks on its first run and writes the answer here; audit-design reads it to pick touch-target minimums. Set it by hand if you already know: one of " + PROFILES.join(", ") + "." };
    actions.push({
      kind: "write",
      path: rel(targetFile),
      content: JSON.stringify(doc, null, 2) + "\n",
      note: d ? `stack detected: ${d.profile} (${d.because})` : `${seen} — written with profile:null so build-screen asks and records the answer`,
    });
  }

  // design/ holds regenerable exports AND hand-owned decisions; only the second kind is lost forever.
  // Say so where the user will see it, rather than editing their .gitignore for them.
  const gi = path.join(cwd, ".gitignore");
  const ignored = fs.existsSync(gi) && /^\/?design\/?\s*$/m.test(fs.readFileSync(gi, "utf8"));
  if (ignored) actions.push({ kind: "note", note: ".gitignore ignores design/ — target.json, codeconnect.local.json, plan/ and audit/ under it are hand-authored and are NOT regenerable. Ignore only the export: replace `design/` with `design/export/`" });

  // Suggest only: a Tailwind project would otherwise compile class names quoted in design/.
  const tailwind = usesTailwind(cwd);
  if (tailwind) actions.push({ kind: "note", note: LAYOUT.TAILWIND_SOURCE_NOT_NOTE });

  // Suggest only: with Tailwind v4 scanning design/, a rewrite there makes Vite reload the open page
  // (proven only for vite + Tailwind v4 — see VITE_WATCH_IGNORED_NOTE for why vite alone gets no note).
  if (tailwind && usesVite(cwd)) actions.push({ kind: "note", note: LAYOUT.VITE_WATCH_IGNORED_NOTE });
  // design/verify/ already ignored — any spelling: design/verify, /design/verify/, design/verify/**, design/verify/*
  // (or the whole design/ tree, which the note above already warns about)
  const verifyIgnored = /^\/?design(?:\/verify)?(?:\/(?:\*\*?)?)?\s*$/m.test(fs.existsSync(gi) ? fs.readFileSync(gi, "utf8") : "");
  if (!verifyIgnored) actions.push({ kind: "note", note: LAYOUT.VERIFY_GITIGNORE_NOTE });

  if (mcp) {
    const file = path.join(cwd, ".mcp.json");
    let doc: object = {};
    let servers: Record<string, unknown> = {};
    let bad: string | null = null;
    if (fs.existsSync(file)) {
      let raw: unknown;
      try { raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown; } catch { bad = "exists but is not valid JSON"; }
      if (bad === null) {
        const r = readMcpJson(raw);
        if ("error" in r) bad = r.error;
        else { doc = r.doc; servers = r.servers; }
      }
    }
    if (bad !== null) actions.push({ kind: "skip", path: rel(file), note: bad + " — fix it, then re-run with --mcp" });
    else {
      // Registered as "designtwin", never "figma": that is the name Figma's own MCP server is usually
      // given, and Claude Code loads only one server per name — sharing it would silently drop one.
      // Ours under ANY key (older inits wrote "figma"): a second entry would start a second server
      // and the two would fight over port 8787.
      const mine = Object.keys(servers).find((k) => isOurMcpEntry(servers[k], probe?.env));
      const maybe = mine === undefined ? Object.keys(servers).find((k) => maybeOurMcpEntry(servers[k], probe?.env)) : undefined;
      // Ours, but it cannot start: a bun or a figma-mcp.ts that has since moved (a deleted clone, a Homebrew upgrade, a
      // bunx cache Bun cleaned), a Node-era entry (`node …/bridge/dist/figma-mcp.js`), or one that starts only as long
      // as bunx can fetch the package (`bunx @design-twin/dtwin mcp`). Left as is, Claude Code would
      // show a failed server and no tools; the one write that fixes it is re-pointing THAT entry, under its own key, at
      // this install. Every other field the user put on it (env, …) is kept.
      const broken = mine === undefined ? [] : mcpEntryProblems(servers[mine], { cwd, ...probe });
      const unset = mine === undefined ? [] : mcpEntryUnset(servers[mine], probe?.env);
      const old = mine === undefined ? undefined : servers[mine];
      if (mine !== undefined && broken.length && refuseMcp) actions.push({ kind: "skip", path: rel(file), note: `the "${mine}" entry needs repair (${broken.join("; ")}), but ${refuseMcp}` });
      else if (mine !== undefined && broken.length && mcpEntry && isRecord(old)) {
        const fixed = repairedMcpEntry(old, mcpEntry, { cwd, ...probe });
        const next = { ...doc, mcpServers: { ...servers, [mine]: { ...old, command: fixed.command, args: fixed.args } } };
        actions.push({ kind: "write", merge: true, path: rel(file), content: JSON.stringify(next, null, 2) + "\n", note: `REPAIRED the "${mine}" MCP server entry — ${broken.join("; ")}. It now runs ${[fixed.command, ...fixed.args].join(" ")} (restart Claude Code to pick it up)` });
      }
      else if (mine) actions.push({ kind: "skip", path: rel(file), note: `Design Twin's MCP server is already registered as "${mine}" — left as is${broken.length ? ` (it needs repair: ${broken.join("; ")})` : unset.length ? ` (its paths were not checked: ${unsetNote(unset)})` : ""}` });
      else if (maybe !== undefined) actions.push({ kind: "skip", path: rel(file), note: `"${maybe}" may already be Design Twin's MCP server, but its arguments could not be read: ${unsetNote(mcpEntryUnset(servers[maybe], probe?.env))} — left as is, and no second entry added` });
      else if (servers[MCP_KEY]) actions.push({ kind: "skip", path: rel(file), note: `already has a "${MCP_KEY}" server that is not Design Twin's — left as is` });
      else if (refuseMcp) actions.push({ kind: "skip", path: rel(file), note: `not registered: ${refuseMcp}` });
      else {
        const next = { ...doc, mcpServers: { ...servers, [MCP_KEY]: mcpEntry } };
        // merge:true — the ONE write allowed onto an existing file: it re-serialises the user's own
        // document with one key added. Everything else is written with "wx" and cannot clobber.
        actions.push({ kind: "write", merge: fs.existsSync(file), path: rel(file), content: JSON.stringify(next, null, 2) + "\n", note: `registered the "${MCP_KEY}" MCP server (restart Claude Code here and approve it when asked; /mcp shows its status). ${mcpPortNote(portEnv)}` });
      }
    }
  }

  actions.push({ kind: "token", note: token.created ? `bridge token created (${token.path})` : token.source === "env" ? "bridge token: using FIGMA_BRIDGE_TOKEN from the environment" : token.source === "ephemeral" && !token.persistError ? "would create a bridge token" : token.source === "ephemeral" ? "bridge token could NOT be saved (read-only config dir?) — it will change every run" : `bridge token already saved (${token.path})` });
  return actions;
}

function apply(cwd: string, actions: InitAction[], log: (m: string) => void): void {
  for (const a of actions) {
    if (a.kind === "mkdir") fs.mkdirSync(path.join(cwd, a.path), { recursive: true });
    if (a.kind === "write") { fs.mkdirSync(path.dirname(path.join(cwd, a.path)), { recursive: true }); fs.writeFileSync(path.join(cwd, a.path), a.content, { flag: a.merge ? "w" : "wx" }); }
    const tag = a.kind === "write" ? "wrote " : a.kind === "mkdir" ? "created" : a.kind === "skip" ? "skipped" : a.kind === "note" ? "note   " : "token  ";
    log(`${tag} ${"path" in a ? a.path + " — " : ""}${a.note}`);
  }
}

// Step 3 is already done for anyone who reached init THROUGH the installed plugin's help skill —
// which is the documented path. Claude Code records installed plugins under ~/.claude; when the
// marker is there, saying "install the plugin" is noise at best and confusing at worst.
function claudePluginInstalled(home: string | undefined = process.env.HOME || process.env.USERPROFILE): boolean {
  if (!home) return false;
  const root = path.join(home, ".claude", "plugins");
  // installed_plugins.json is the authoritative record; the per-plugin directories under data/ and
  // repos/ are the fallback for older layouts. Any of them naming designtwin means step 3 is done.
  try {
    if (/designtwin/i.test(fs.readFileSync(path.join(root, "installed_plugins.json"), "utf8"))) return true;
  } catch { /* absent — try the directories */ }
  for (const p of ["data", "repos", "marketplaces", "."]) {
    try {
      if (fs.readdirSync(path.join(root, p)).some((d) => /designtwin/i.test(d))) return true;
    } catch { /* not there — fall through */ }
  }
  return false;
}

function main(argv: string[]): void {
  const known = ["--mcp", "--dry-run", "--help", "-h"];
  const bad = argv.filter((a) => !known.includes(a));
  if (bad.length) { console.error(`[dtwin init] error: unknown argument${bad.length > 1 ? "s" : ""}: ${bad.join(", ")}. Usage: dtwin init [--mcp] [--dry-run]`); exitCli(1); }
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(
      "dtwin init [--mcp] [--dry-run]\n\n" +
      "  Run in the root of the project you are BUILDING. In it, creates exactly these four things\n" +
      "  (plus ./.mcp.json with --mcp):\n" +
      "    design/                  the directory your decisions live under\n" +
      "    design/export/           where every dtwin pull lands, empty at first — safe to delete and re-pull\n" +
      "    design/README.md         which half of design/ a re-pull is allowed to destroy\n" +
      "    design/target.json       the detected stack, or profile:null for build-screen to fill in\n" +
      "  It does NOT create codeconnect.local.json, plan/, audit/ or verify/ — those are written later,\n" +
      "  on demand, by map-bootstrap.ts, build-screen, audit-design and verify respectively.\n" +
      "  Outside the project it makes sure a bridge token exists and installs (or refreshes) the Figma\n" +
      "  plugin's per-user copy (`dtwin plugin install`; a repo checkout imports its own instead), then\n" +
      "  prints the steps left.\n\n" +
      "  --mcp      also register the Design Twin MCP server in ./.mcp.json (merged, never overwritten;\n" +
      "             an entry of ours that can no longer start — a moved bun or figma-mcp.ts, a Node-era\n" +
      "             entry — is repaired in place, and the output says so)\n" +
      "  --dry-run  print what would happen; write nothing (no token is created either)\n\n" +
      "  Never overwrites an existing file."
    );
    exitCli(0);
  }
  const dry = argv.includes("--dry-run");
  const cwd = process.cwd();
  const log = (m: string) => console.error("[dtwin init] " + (dry ? "(dry run) " : "") + m);

  const token = tokenStore.resolve({ persist: !dry });
  // Absolute paths to THIS install's server and to the bun running it now: works for a repo clone and a
  // global install alike, and needs no network at Claude Code start-up (unlike `bunx @design-twin/dtwin mcp`).
  // The server is the figma-mcp.ts that sits beside THIS file (a checkout and an install both carry the
  // source; there is no build). The command is an absolute bun, not "bun": Claude Code starts the server
  // with ITS environment, whose PATH may not have the ~/.bun/bin a shell profile adds — and the bun that
  // ran init is one this package is known to work with, spelt the way that survives its upgrades
  // (stableBunPath). The flags are the shebang's (figma-pull.ts): no auto-install from the network, and
  // the project's .env stays out of the server's environment.
  // Under Homebrew this file runs from a versioned Cellar folder, so the directory is spelt through opt (stableKegPath).
  const layout = installOf();
  const here = layout.stable(import.meta.dirname);
  const mcpEntry: McpEntry = { command: stableBunPath(), args: [...BUN_FLAGS, path.join(here, "figma-mcp.ts")] };
  // Run through `bunx @design-twin/dtwin init`: this very file is in bunx's cache, so no entry may point at it.
  const cache = layout.bunxCache;
  const refuseMcp = cache ? bunxRefusal(cache) : undefined;
  if (cache && !argv.includes("--mcp")) log(`note    this dtwin runs from a bunx cache (${cache}) — install it for good (\`bun add -g @design-twin/dtwin\`, or in a clone: \`bun install\`, then \`cd bridge && bun link\`) to have \`dtwin\` on PATH and to register the MCP server`);
  const actions = plan(cwd, { mcp: argv.includes("--mcp"), mcpEntry, ...ifDefined("refuseMcp", refuseMcp), ...ifDefined("portEnv", process.env.FIGMA_BRIDGE_PORT), token });
  if (dry) for (const a of actions) log(`${a.kind === "write" ? "would write" : a.kind === "mkdir" ? "would create" : a.kind} ${"path" in a ? a.path + " — " : ""}${a.note}`);
  else apply(cwd, actions, log);

  // The Figma plugin's manifest: a repo checkout's own figma-plugin/, else the per-user copy (plugin-install.ts),
  // installed — or refreshed — here from the files the npm package carries, so the path to import never moves.
  // Neither: the step names the repo instead.
  const manifest = ((): string | null => {
    const source = layout.pluginSource;
    if (!source) return null;
    if (source.kind === "checkout") return path.join(source.dir, "manifest.json");
    if (dry) { log(`would install the Figma plugin to ${pluginHome()} (dtwin plugin install)`); return path.join(pluginHome(), "manifest.json"); }
    try {
      const r = installPlugin(source);
      log(`plugin  Figma plugin v${r.version ?? "?"} ${statusWords(r)} at ${r.home}`);
      if (r.status !== "installed") for (const s of nextSteps(r)) log("        " + s);
      return r.manifest;
    } catch (e) {
      log(`warn    could not install the Figma plugin to ${pluginHome()} (${errMsg(e)}); import the package's own copy instead`);
      // Spelt through opt under Homebrew: Figma remembers the path, and a Cellar one is gone after an upgrade.
      return path.join(layout.stable(source.dir), "manifest.json");
    }
  })();
  const pluginInstalled = claudePluginInstalled();

  const steps = [
    "In Figma DESKTOP, once: " + importStep(manifest ?? "figma-plugin/manifest.json from a clone of the Design Twin repo (this install does not include it)") +
      (manifest && hiddenHint(manifest) ? ` (${hiddenHint(manifest) ?? ""})` : "") +
      (manifest ? " — or run `dtwin plugin import`: it puts that path on your clipboard and opens Figma" : ""),
    sentence(`${runPlugin}; then, once, ${pasteToken}`),
  ];
  if (!pluginInstalled) {
    steps.push("In Claude Code, once:  claude plugin marketplace add its-magdy/design-twin  then  claude plugin install designtwin@designtwin-marketplace");
  }
  steps.push(
    "Then, with the Figma file open and the plugin running:  dtwin list   →  /designtwin:extract  →  /designtwin:audit-design <screen>  →  /designtwin:build-screen <screen>"
  );
  console.log("\nNext — the steps only you can do:\n" + steps.map((s, i) => `  ${i + 1}. ${s}`).join("\n"));
  // The one refusal a first command reliably hits. doctor names it after the fact; saying it here, in
  // the output whose whole job is "the steps left", is what stops `dtwin list` failing on step 4
  // for anyone with two Figma files open.
  console.log(
    "\n  If more than one Figma file is connected, every command needs to say which:\n" +
    "    dtwin list clients                 # the address book\n" +
    "    dtwin list --client <part of the file name>\n" +
    "  `dtwin doctor` tells you how many are connected and lists them.\n"
  );
}

export { detectProfile, plan, apply, main, claudePluginInstalled, isOurMcpEntry, mcpEntryProblems, mcpEntryUnset, unsetNote, stableBunPath, stableKegPath, bunxCacheOf, readMcpJson, usesTailwind, usesVite };

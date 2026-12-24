// verifier-guard.ts — the visual-verifier subagent's PreToolUse guard. Usage in --help (USAGE below).
//
// Registered in claude-plugin/hooks/hooks.json (PreToolUse, matcher `Bash|Write|PowerShell`: the agent's tools are
// Read, Glob, Grep, Bash and Write, and the matcher sends only the ones that change things — PowerShell is matched
// as defense in depth, should the agent ever be given it, the way Edit/MultiEdit are judged below): Claude Code
// ignores `hooks` in a plugin-shipped agent's frontmatter, so a rule meant
// for one plugin agent has to be a plugin-level hook that looks at who is calling. Every PreToolUse
// payload carries `agent_type` when the call comes from inside a subagent (`designtwin:visual-verifier`
// for this plugin's agent — the plugin-scoped name); a call from anywhere else is not this hook's
// business and gets no answer at all, so the normal permission flow applies.
//
// For the verifier it refuses exactly what the agent's own instructions forbid and a measuring agent
// never needs:
//   - a file write (Write; Edit/MultiEdit/NotebookEdit are judged the same way defensively, should the agent
//     ever be given them — the matcher does not send them today) anywhere but its own outputs — design/verify/
//     (except the files the tools own: the expectation, the report, the status, the diff) and the run
//     cache (`node_modules/.cache/designtwin-verify/`, or `designtwin-verify/` under a temp dir when the
//     project has no package.json). An allow-list: it measures, it never edits app code, config or plans.
//   - a pattern kill (pkill, killall, `fuser -k`, `taskkill /IM`, a kill fed by pgrep/pidof/lsof/ps, and
//     `kill -1` / `kill 0`): it takes down the user's own servers and editors. `kill <pid>` of a PID it
//     recorded, `kill -- -<pgid>` of its own process group, and `pkill -P <pid>` / `kill $(pgrep -P <pid>)`
//     (the children of a PID — no name or pattern) stay allowed. A kill is read inside `if` / `while` / `{ … }` / after
//     `!`, and through a variable the same command line fills (class Vars): `PIDS=$(pgrep x); kill $PIDS` is one too.
//   - a dependency install or reinstall (npm/pnpm/yarn/bun install, ci, add, …, also a package manager run as a package:
//     `bunx bun install`, `npx npm i`), a Playwright browser install and `bun upgrade` (it replaces the user's bun): the
//     user's call, and `npm ci`/`npm install` clear node_modules/.cache with the live status and the staged evidence in it.
//   - a Bash or PowerShell call with `dangerouslyDisableSandbox`: a permission denial is not a sandbox violation.
//   - `verify-screen --migrate`: it renames verify sets and rewrites plans — the caller's call.
// A PowerShell call (tool_name `PowerShell`, the same `command` field) is judged like a Bash one, with PowerShell's
// quoting: `Stop-Process -Name` / `kill -Name` / `Get-Process … | Stop-Process` are pattern kills (`Stop-Process -Id <pid>`
// stays allowed), and `pwsh -c` / `cmd /c` / `iex` bodies are read. As for Bash, the files a command writes are not read.
// Gaps both shells share: .NET calls ((Get-Process node).Kill(), [IO.File]::WriteAllText), `Start-Process npm -ArgumentList
// install` and Invoke-CimMethod Terminate.
// A refusal is a PreToolUse decision on stdout (permissionDecision "deny" + the reason, which Claude
// sees) with exit 0 — not exit 2, which PowerShell turns into 1, a non-blocking error.
//
// It never bricks a session: a payload that is missing, unparsable or not shaped like a tool call, and
// any error of its own, is logged to stderr and answered with nothing (allow), exit 0.
import fs from "node:fs";
import os from "node:os";
import { readHookInput } from "./hook-input.ts";
import { shellCommands, simpleCommands } from "./shell-words.ts";
import type { ShellCommand, Words } from "./shell-words.ts";
import { scriptCmd } from "./cli-args.ts";
import { isJsonObject } from "./types.ts";
import type { JsonObject } from "./types.ts";
import { runCli } from "./proc.ts";
import { VERIFY_DIR as VERIFY_PATH } from "../bridge/src/project-layout.ts";
import { CACHE_NAME, RUN_CACHE_SEGMENTS } from "./run-cache.ts";
import { SET_FILE, isToolOwned } from "./verify-sets.ts";

/** The agent this guard applies to: the plugin-scoped name, or the bare one (the same agent copied into a project's .claude/agents/). */
export const VERIFIER_AGENT = /^(designtwin:)?visual-verifier$/;

/** Where the guard resolves a relative path and which directories count as the OS temp dir. */
export interface GuardCtx { cwd: string; tmpRoots: readonly string[] }

const HOOK_WAIT_MS = 1000;
const HOOK_HARD_MS = 5000;

// ================================================================ file writes

// Never written by hand: what only the verify tools write (verify-sets.ts isToolOwned — the expectation the build is
// graded against, the report and its markdown, the run status, a --migrate journal, which the next --migrate --apply acts
// on), and the probe's visual diff (it writes it; a hand-drawn one would pass for its measurement).
const handWriteRefused = (name: string): boolean => isToolOwned(name) || name.toLowerCase().endsWith(SET_FILE.diff);
const CACHE_RUN = RUN_CACHE_SEGMENTS.map((s) => s.toLowerCase());
const VERIFY_DIR = VERIFY_PATH.split(/[\\/]/).map((s) => s.toLowerCase());

// A path as lower-cased segments, `.`/`..` resolved — `/` and `\` alike, so a Windows path reads the same on
// any host. A relative path is taken from cwd (Claude Code passes file paths absolute; this is the fallback).
function segments(p: string, cwd: string): string[] {
  const norm = (s: string): string => s.replaceAll("\\", "/");
  const abs = (s: string): boolean => s.startsWith("/") || /^[A-Za-z]:\//.test(s);
  const full = abs(norm(p)) ? norm(p) : norm(cwd) + "/" + norm(p);
  const out: string[] = [];
  for (const s of full.toLowerCase().split("/")) {
    if (s === "" || s === ".") continue;
    if (s === "..") out.pop(); else out.push(s);
  }
  return out;
}

// Index just past the first run of `want` in `segs` that still has a file name after it, or -1.
function after(segs: readonly string[], want: readonly string[]): number {
  for (let i = 0; i + want.length < segs.length; i++) if (want.every((w, j) => segs[i + j] === w)) return i + want.length;
  return -1;
}

const startsWith = (segs: readonly string[], root: readonly string[]): boolean => root.length > 0 && root.length <= segs.length && root.every((r, i) => segs[i] === r);

/** Why a write to `file` is refused, or null when it is one of the verifier's own outputs. */
export function writeVerdict(file: string, ctx: GuardCtx): string | null {
  const segs = segments(file, ctx.cwd);
  if (after(segs, CACHE_RUN) >= 0) return null;
  for (const root of ctx.tmpRoots) {
    const r = segments(root, "/");
    if (startsWith(segs, r) && after(segs.slice(r.length), [CACHE_NAME]) >= 0) return null;
  }
  if (after(segs, VERIFY_DIR) >= 0) {
    if (!handWriteRefused(segs[segs.length - 1] ?? "")) return null;
    return `${file} is the verify tools' own (the expectation, report, status, diff and migration journal), never written by hand. `
      + `Report progress with \`${scriptCmd("verify-screen")} --status <Layer>__<id> --phase <phase> --run <id>\`; the caller runs --expect and --compare.`;
  }
  return `the visual-verifier measures, it never edits app code: it writes only design/verify/ (its measured file and screenshots) `
    + `and the run cache node_modules/.cache/designtwin-verify/ (stage/<runId>/ for evidence, scratch/ for throwaway scripts). ${file} is outside both. `
    + "Put a scratch script in node_modules/.cache/designtwin-verify/scratch/, and report a defect in the build as a measurement or a note — never fix it.";
}

// ================================================================ shell commands

// The program a word names: its basename, lower-cased, without a Windows executable extension.
const prog = (w: string): string => (w.split(/[\\/]/).pop() ?? "").toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");
const isAssign = (w: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w);

// The first word that is not an option, skipping the value of each option in `valued`. Returns its index (or words.length).
function firstArg(words: Words, from: number, valued: ReadonlySet<string> = new Set()): number {
  let i = from;
  while (i < words.length) {
    const w = words[i] ?? "";
    if (w === "--") return i + 1;
    if (!w.startsWith("-") || w === "-") return i;
    i += valued.has(w) ? 2 : 1;
  }
  return i;
}

// Wrappers that run the rest of their words as a command: they are looked through.
const WRAPPER_VALUED: Record<string, ReadonlySet<string>> = {
  sudo: new Set(["-u", "-g", "-C", "-D", "-h", "-p", "-r", "-t", "-U"]),
  env: new Set(["-u", "-C", "-S", "--unset", "--chdir"]),
  nice: new Set(["-n"]),
  timeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
  xargs: new Set(["-n", "-I", "-L", "-P", "-d", "-E", "-s", "-a", "-i", "--max-args", "--max-procs", "--delimiter", "--arg-file", "--replace"]),
  doas: new Set(["-u", "-C"]),
  nohup: new Set(), command: new Set(), builtin: new Set(), exec: new Set(), time: new Set(), stdbuf: new Set(), setsid: new Set(),
};
// Shell keywords a command can follow (`if pkill x`, `then …`, `! …`, `{ …; }`): looked through like the wrappers, as are
// PowerShell's before a script block. Only at the start of a command, where the shell itself reads them as keywords.
const KEYWORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "coproc"]);
const PS_KEYWORDS = new Set(["else", "do", "try", "catch", "finally", "begin", "process", "end", "trap"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);

// Package-manager subcommands that install, reinstall, add, remove or update the project's dependencies.
const NPM_DEPS = new Set(["install", "i", "in", "ins", "inst", "insta", "instal", "isnt", "isnta", "isntal", "isntall", "add",
  "ci", "clean-install", "ic", "install-clean", "isntall-clean", "install-test", "it", "install-ci-test", "cit", "clean-install-test", "sit",
  "update", "up", "upgrade", "udpate", "uninstall", "unlink", "remove", "rm", "r", "un", "dedupe", "ddp", "prune",
  // `npm init <initializer>` / `npm create …` runs create-<initializer>: `npm init playwright@latest` is Playwright's own installer
  "init", "create", "innit"]);
const PNPM_DEPS = new Set(["install", "i", "add", "update", "up", "upgrade", "remove", "rm", "un", "uninstall", "prune", "dedupe", "install-test", "it", "ci", "fetch", "import", "create"]);
const YARN_DEPS = new Set(["install", "add", "remove", "up", "upgrade", "upgrade-interactive", "dedupe", "create"]);
// Bun's own: `ci` (a frozen install), `r`/`uninstall`, `up`, `init` (installs @types/bun), `c` (create), `link`/`unlink`
// (a linked package into node_modules), `patch`/`patch-commit` (edits an installed package, then package.json).
const BUN_DEPS = new Set(["install", "i", "ci", "add", "a", "remove", "rm", "r", "uninstall", "update", "up", "create", "c", "init",
  "link", "unlink", "patch", "patch-commit"]);
// Each package manager's global options that take a value (so the value is not read as the subcommand). Per manager:
// pnpm's `-w` is the boolean --workspace-root, npm's is --workspace <name>.
const NPM_VALUED = new Set(["--prefix", "-C", "--workspace", "-w", "--loglevel", "--cache", "--userconfig", "--globalconfig", "--registry", "--tag", "--omit", "--include", "--before", "--otp", "--scope"]);
const PNPM_VALUED = new Set(["-C", "--dir", "--filter", "-F", "--loglevel", "--reporter", "--registry", "--store-dir"]);
const YARN_VALUED = new Set(["--cwd", "--cache-folder", "--modules-folder", "--global-folder", "--registry", "--network-timeout"]);
// Options of `bun` (and of bunx / npx / npm exec) KNOWN to take no value. Which word such a command runs is read without a
// list of the options that do take one — bun has dozens (--jsx-factory, --extension-order, --fetch-preconnect, …) and a
// new release adds more, so any list misses one: `bun --jsx-factory h playwright install` runs playwright. Instead every
// word after an option is taken as possibly that option's value, and the word after it is judged as well (bunTargets).
// These are the exceptions that stop that walk early — the plugin's own `bun --no-install --no-env-file <script> …` runs
// <script>, and what follows is <script>'s — so an option missing here costs only a stricter reading, never a bypass.
const BUN_BOOLEAN = new Set(["--no-install", "--no-env-file", "--bun", "-b", "--smol", "--hot", "--watch", "--no-clear-screen", "--if-present", "--silent",
  "--prefer-offline", "--prefer-latest", "--no-macros", "--preserve-symlinks", "-i"]);
const NPX_BOOLEAN = new Set(["--yes", "-y", "--no", "--no-install", "--bun", "-b", "--silent", "--quiet", "-q", "--verbose", "--prefer-offline", "--prefer-online", "--offline"]);
const PM_BOOLEAN = new Set(["--silent", "-s", "--quiet", "-q", "--verbose", "--yes", "-y", "--global", "-g", "--offline", "--prefer-offline", "--frozen-lockfile", "--no-color"]);
// The package managers: one run as a package (`bunx bun install`, `npx npm i`, `npm exec npm install`) or as the bin
// `bun` runs (`bun x npm ci`, `bun run pnpm add x`) is judged as the command it then is.
const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "yarnpkg", "bun", "npx", "pnpx", "bunx"]);
const PLAYWRIGHT_PKG = /^(@playwright\/test|playwright|playwright-core|playwright-chromium)(@.*)?$/;
const PID_LOOKUPS = new Set(["pgrep", "pidof", "lsof", "ps", "fuser"]);
// PowerShell/Windows lookups of processes by name, command line or port (`ps` is Get-Process's alias, above).
const PS_LOOKUPS = new Set(["get-process", "gps", "get-nettcpconnection", "get-netudpconnection", "get-ciminstance", "get-wmiobject", "netstat", "tasklist"]);
const POWERSHELLS = new Set(["pwsh", "powershell"]);
// A playwright CLI run by path: …/playwright/cli.js, …/playwright-core/cli.js, …/@playwright/test/cli.js.
const PLAYWRIGHT_CLI = /(^|[\\/])(@playwright[\\/][^\\/]+|playwright[^\\/]*)[\\/]cli\.js$/i;

// A PID the command names: a number (or several), or a variable holding one (`$DEV_PID`, `$!`). One the line itself fills
// from a lookup is found by the variable reading (Vars), not here.
const isPid = (w: string): boolean => /^(\d+|\$(\w+|\{\w+\}|[!$]))(,(\d+|\$(\w+|\{\w+\}|[!$])))*$/.test(w);

// `ps` asked about PIDs it is given (`ps -o pgid= -p "$DEV_PID"`: the group of a process the verifier started) — no pattern.
function psByPid(args: Words): boolean {
  let byPid = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    const value = /^(-p|--pid|--ppid)$/.test(a) ? args[++i] ?? "" : /^(-p|--pid=|--ppid=)/.test(a) ? a.replace(/^(-p|--pid=|--ppid=)/, "") : null;
    if (value !== null) { if (!isPid(value)) return false; byPid = true; continue; }
    if (a === "-o") { i++; continue; }
    if (/^(-o.+|-h|--no-headers|\d*>.*)$/.test(a)) continue;
    return false;
  }
  return byPid;
}

// pkill / pgrep selecting ONLY by parent PID (`-P 123`, `-P123`, `--parent=123`, plus a signal option): the children
// of a process the verifier started and recorded — no name, no pattern. Anything else is a pattern match.
function parentOnly(args: Words): boolean {
  let parent = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    const next = args[i + 1] ?? "";
    if ((a === "-P" || a === "--parent") && isPid(next)) { parent = true; i++; continue; }
    if (/^(-P|--parent=)/.test(a) && isPid(a.replace(/^(-P|--parent=)/, ""))) { parent = true; continue; }
    if (a === "--signal" && next) { i++; continue; }
    if (/^(--signal=\S+|-\d+|-(SIG)?[A-Z]+[0-9]*)$/.test(a)) continue; // -9, -TERM, -SIGTERM, -RTMIN1
    return false;
  }
  return parent;
}

// Does `text` (a command line, or a substitution's raw text) look PIDs up by name, pattern or port? `pgrep -P <pid>` and
// `ps -p <pid>` do not.
function lookupByPattern(text: string, ps = false): boolean {
  return simpleCommands(text, { powershell: ps }).some(isLookup); // a $( … ) / backtick in `text` is lifted out as a command of its own
}

// Is this one command (its program first) a PID lookup by name, pattern or port?
function isLookup(w: Words): boolean {
  const p = prog(w[0] ?? "");
  if ((p === "get-process" || p === "gps") && (w[1] ?? "").startsWith("-") && w.some((a) => /^-(id|pid)$/i.test(a))
    && !w.some((a) => /^-(n|na|nam|name|pr\w*)$/i.test(a))) return false; // Get-Process -Id <pid> [-ErrorAction …]: no pattern
  if (!PID_LOOKUPS.has(p) && !PS_LOOKUPS.has(p)) return false;
  return !((p === "pgrep" && parentOnly(w.slice(1))) || (p === "ps" && psByPid(w.slice(1))));
}

// PowerShell's Stop-Process (and its aliases `kill`, `spps`, in a PowerShell call): a pattern kill when it selects by
// -Name / -ProcessName, or takes no PID of its own and is fed by a lookup (`Get-Process node | Stop-Process`,
// `Stop-Process -Id (Get-Process node).Id`). `Stop-Process -Id 4242` / `Stop-Process $devPid` stay allowed.
function psStopIsPatternKill(args: Words, line: string, vars: Vars): boolean {
  if (args.some((a) => /^-(na|nam|name|pr|pro|proc|proce|proces|process|processn|processna|processnam|processname)(:.*)?$/i.test(a))) return true;
  const ids: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (/^-(id|pid)$/i.test(a)) { if (i + 1 < args.length) ids.push(args[++i] ?? ""); continue; }
    if (/^-(id|pid):/i.test(a)) { ids.push(a); continue; }
    if (!a.startsWith("-")) ids.push(a);
  }
  if (ids.some((w) => vars.holdsLookup(w))) return true;
  const fed = ids.length === 0 || ids.some((w) => (w.includes("$(") || w.includes("`")) && lookupByPattern(w, true));
  return fed && lookupByPattern(line, true);
}

// The PIDs a kill names (after its signal option): `kill -1` (every process the user may signal), `kill -9 -1`,
// `kill -- -1` and `kill 0` (the caller's whole process group) reach far beyond anything the verifier started.
function killsEverything(args: Words): boolean {
  if (args.length === 1 && args[0] === "-1") return true;
  const pids: string[] = [];
  let signal = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "--") { pids.push(...args.slice(i + 1)); break; }
    if (a === "-s" || a === "-n") { signal = true; i++; continue; }
    if (a.startsWith("-") && !signal) { signal = true; continue; }
    pids.push(a);
  }
  return pids.some((p) => p === "-1" || p === "0" || p === "-0");
}

const REASON = {
  kill: "pattern kills (pkill, killall, fuser -k, taskkill /IM, Stop-Process -Name / Get-Process … | Stop-Process, a kill fed by pgrep/pidof/lsof/ps, kill -1 / kill 0) take down the user's own servers and editors. "
    + "Close only what you opened: stop only a PID you started and recorded (`kill <pid>`) — its whole tree with `kill -- -<pgid>` (the process group you started) "
    + "or its children with `pkill -P <pid>` — and reuse a dev server the user already runs (PowerShell: `Stop-Process -Id <pid>`).",
  install: "installing or reinstalling dependencies is the user's call, never the verifier's — and `npm ci`/`npm install` clear node_modules/.cache, "
    + "the live status and your staged evidence with it. Write status `blocked` with the command as the detail and hand it back to the caller.",
  upgrade: "`bun upgrade` replaces the user's own bun — the one every project and tool of theirs runs on — and is the user's call, never the verifier's. "
    + "Write status `blocked` with the command as the detail and hand it back to the caller.",
  playwright: "installing Playwright or its browsers is the user's call (it edits the project's dependencies and downloads ~150 MB). "
    + `No usable renderer (\`${scriptCmd("verify-probe")} --check\` exit 3): stop and ask the user, with the install line the probe printed and its cost.`,
  sandbox: "a permission denial is not a sandbox violation: never bypass the sandbox. Retry a transient no-verdict denial unchanged (at most twice); "
    + "otherwise write status `blocked` and hand back \"blocked on permissions: done / remaining\" with a narrow allow rule for the owner to add.",
  migrate: "`verify-screen --migrate` renames verify sets and rewrites the plans in design/plan/ — the caller's call, never the verifier's. "
    + "Name the legacy-named set (and its node id) in your hand-back instead.",
} as const;

// `verify-screen --migrate` run as a script (`node …/verify-screen.js --migrate`, `./verify-screen.js --migrate`, through a
// runner such as npx tsx or yarn node): the script is the first word, or a word of a runner's command line.
const VERIFY_SCREEN = /(^|[\\/])verify-screen\.[cm]?[jt]s$/i;
const SCRIPT_RUNNERS = new Set(["node", "bun", "deno", "tsx", "ts-node", "npx", "pnpx", "bunx", "yarn", "pnpm", "npm"]);
function runsMigrate(words: Words, p: string): boolean {
  const s = words.findIndex((w) => VERIFY_SCREEN.test(w));
  return s >= 0 && (s === 0 || SCRIPT_RUNNERS.has(p)) && words.slice(s + 1).some((w) => w === "--migrate" || w.startsWith("--migrate="));
}

// Is words[i…] `playwright install` (or install-deps)?
const playwrightInstall = (words: Words, i: number): boolean => {
  const sub = words[firstArg(words, i)] ?? "";
  return sub === "install" || sub === "install-deps";
};

// A command with everything it is run through taken off: keywords, assignments before it, wrappers (sudo, env, timeout, …).
// `keywords` lists the keywords passed, `xargs` whether its arguments come from xargs. Null words: `command -v <name>`
// (and -V) only looks <name> up, it runs nothing.
function unwrap(cmd: Words, ps: boolean): { words: Words | null; keywords: string[]; xargs: boolean } {
  let words = ps ? unbrace(cmd) : cmd;
  const keywords: string[] = [];
  let xargs = false;
  for (;;) {
    let i = 0;
    while (i < words.length && isAssign(words[i] ?? "")) i++;
    words = words.slice(i);
    const first = words[0] ?? "";
    let k = 0;
    while (k < words.length && (ps ? PS_KEYWORDS : KEYWORDS).has(ps ? (words[k] ?? "").toLowerCase() : words[k] ?? "")) k++;
    if (k) { keywords.push(...new Set(words.slice(0, k))); words = words.slice(k); continue; }
    if (!ps && first === "function") { words = words.slice(2); continue; } // function <name> { …
    const p = prog(first);
    const valued = WRAPPER_VALUED[p];
    if (!valued) break;
    if (p === "xargs") xargs = true;
    let j = firstArg(words, 1, valued);
    if (p === "command" && words.slice(1, j).some((w) => /^-[pvV]*[vV][pvV]*$/.test(w))) return { words: null, keywords, xargs };
    if (p === "env") while (j < words.length && isAssign(words[j] ?? "")) j++;
    if (p === "timeout") j++; // its duration
    words = words.slice(j);
  }
  return { words: ps ? unbrace(words) : words, keywords, xargs };
}

// The longest text of a variable that is followed: a program's name and options, never a value that doubles itself (`A=$A$A; …`).
const MAX_KNOWN = 4096;

// What a command line's variables hold, as far as a kill needs it: `K=pkill; $K node` and `PIDS=$(pgrep x); kill $PIDS` are the
// pattern kills they spell. Followed: assignments (plain, arrays, export/local/…), `for V in …`, `read` / `mapfile` from a
// pipe or a redirect (its own, or the loop's `done < <(pgrep x)`), and PowerShell's `$v = …` / `foreach ($v in …)`. A
// value it cannot tell is unknown, and an unknown one is no reason to refuse (`kill $DEV_PID`). Not followed: a file, a function's
// arguments, a variable from an earlier call.
/** A loop: the command that opens it, its `done`, and the loop around it. */
interface Loop { start: ShellCommand; end: ShellCommand | null; outer: Loop | null }

class Vars {
  private readonly fed = new Set<string>(); // filled from a PID lookup
  private readonly text = new Map<string, string>(); // holding known text
  private depth = 0; // open if / loop / case blocks: an assignment inside one may not have run
  private saved: { fed: string[]; text: Array<[string, string]> } | null = null; // the variables as they were before a subshell
  private readonly ps: boolean;
  private readonly loops = new Map<ShellCommand, Loop>(); // a command → the innermost loop around it
  constructor(cmds: readonly ShellCommand[], ps: boolean, outer?: Vars) {
    this.ps = ps;
    if (outer) { outer.fed.forEach((v) => this.fed.add(v)); outer.text.forEach((t, v) => this.text.set(v, t)); }
    if (ps) return;
    let loop: Loop | null = null;
    for (const c of cmds) {
      if (loop && c.words[0] === "done") { loop.end = c; loop = loop.outer; }
      const { words, keywords } = unwrap(c.words, false);
      if (keywords.some((k) => k === "while" || k === "until") || /^(for|select)$/.test(words?.[0] ?? "")) loop = { start: c, end: null, outer: loop };
      if (loop) this.loops.set(c, loop);
    }
  }

  private names(w: string): string[] {
    return [...w.matchAll(/\$\{?([A-Za-z_]\w*)/g)].map((m) => this.key(m[1] ?? ""));
  }
  private key(v: string): string { return this.ps ? v.toLowerCase() : v; }

  /** Does this word hold PIDs a lookup found: a variable filled from one, or a substitution that is one? */
  holdsLookup(w: string): boolean {
    return this.names(w).some((v) => this.fed.has(v)) || (/\$\(|`|[<>]\(/.test(w) && shellCommands(w, { powershell: this.ps }).some((c) => this.looksUp(c.words, false)));
  }
  // `inner`: also read the substitutions in its words (off for the commands of a substitution, which are lifted out beside it)
  private looksUp(cmd: Words, inner = true): boolean {
    const { words } = unwrap(cmd, this.ps);
    return words !== null && (isLookup(words) || (inner && words.some((w) => this.holdsLookup(w))));
  }
  /** Is the command's input what a lookup printed, through any filters between them (`pgrep x | sort | …`)? */
  private pipedFrom(c: ShellCommand): boolean {
    for (let up = c.piped; up; up = up.piped) if (this.looksUp(up.words)) return true;
    return false;
  }
  private inputIsLookup(c: ShellCommand): boolean {
    const redirect = (x: ShellCommand): boolean => x.words.some((w) => w.startsWith("<"));
    const read = (x: ShellCommand): boolean => x.words.some((w, i) => (w.startsWith("<") || (x.words[i - 1] ?? "").startsWith("<")) && this.holdsLookup(w));
    // its own redirect or pipe, else that of the nearest loop around it which has one
    if (redirect(c)) return read(c);
    if (c.piped) return this.pipedFrom(c);
    for (let l = this.loops.get(c) ?? null; l; l = l.outer) {
      if (l.end && redirect(l.end)) return read(l.end);
      if (l.start.piped) return this.pipedFrom(l.start);
    }
    return false;
  }

  private set(name: string, fed: boolean, text: string | null, sure: boolean): void {
    const v = this.key(name);
    if (fed) this.fed.add(v); else if (sure) this.fed.delete(v);
    // an assignment that may not have run leaves a variable that already held another text unknown
    if (text === null || (!sure && this.text.has(v) && this.text.get(v) !== text)) this.text.delete(v); else this.text.set(v, text);
  }

  /** Called before each command is judged: what a bash subshell or substitution assigned is gone once it is over. */
  enter(c: ShellCommand): void {
    if (this.ps || c.sub === (this.saved !== null)) return;
    if (c.sub) { this.saved = { fed: [...this.fed], text: [...this.text] }; return; }
    this.fed.clear(); this.text.clear();
    this.saved?.fed.forEach((v) => this.fed.add(v)); this.saved?.text.forEach(([v, t]) => this.text.set(v, t));
    this.saved = null;
  }

  /** Take in what `c` does to the variables (called for each command in order, after its own verdict). */
  take(c: ShellCommand, next: ShellCommand | undefined): void {
    if (this.ps) {
      const w = unbrace(c.words), v = /^\$(\w+)$/.exec(w[0] ?? "")?.[1];
      if (v === undefined || !(w[1] === "=" || w[1]?.toLowerCase() === "in")) return;
      const value = w.slice(2);
      this.set(v, value.length ? this.looksUp(value) : next?.op === "(" && this.looksUp(next.words), null, w[1] === "=" && c.op !== "(");
      return;
    }
    const { words, keywords } = unwrap(c.words, false);
    const head = words?.[0] ?? "";
    if (/^(fi|done|esac)$/.test(head)) this.depth = Math.max(0, this.depth - 1);
    const sure = this.depth === 0 && c.op !== "&&" && c.op !== "||" && !keywords.length;
    if (keywords.some((k) => k === "if" || k === "while" || k === "until") || /^(for|select|case)$/.test(head)) this.depth++;
    if (words === null) return;
    // assignments that stay: a command of nothing else, or a declaration's
    const assigns = !words.length ? c.words : /^(export|local|declare|typeset|readonly)$/.test(head) || /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/.test(head) ? words : [];
    for (const w of assigns) {
      const m = /^([A-Za-z_]\w*)(\[[^\]]*\])?(\+)?=([\s\S]*)$/.exec(w);
      if (!m) continue;
      const value = m[4] ?? "", whole = m[2] === undefined && m[3] === undefined;
      this.set(m[1] ?? "", this.holdsLookup(value), whole ? this.known(value) : null, whole && sure);
    }
    if (head === "for" || head === "select") {
      if (words[1] !== undefined) this.set(words[1], words.slice(3).some((w) => this.holdsLookup(w)), null, sure);
    } else if (head === "read" || head === "mapfile" || head === "readarray") {
      const fed = this.inputIsLookup(c);
      const until = words.findIndex((w) => /^\d*[<>]/.test(w));
      const into = words.slice(1, until < 0 ? undefined : until).filter((w) => /^[A-Za-z_]\w*$/.test(w));
      for (const v of into.length ? into : [head === "read" ? "REPLY" : "MAPFILE"]) this.set(v, fed, null, sure);
    }
  }

  // the text a value is, when that can be told: no expansion left in it, or the program `$(command -v x)` finds
  private known(value: string): string | null {
    const t = this.fill(value);
    return t.length > MAX_KNOWN || /[$`(]/.test(t) ? null : t;
  }
  private fill(w: string): string {
    const found = /^(?:\$\(|`)\s*(?:command\s+-[vV]|which)\s+([\w./-]+)(?:\s+\d*>\s*\S+)*\s*[)`]$/.exec(w);
    if (found) return found[1] ?? w;
    return w.replace(/\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/g, (all, a?: string, b?: string) => this.text.get(a ?? b ?? "") ?? all);
  }
  /** The words with the known variables filled in; one in the program's place may hold its arguments too (`K="pkill -f"; $K x`). */
  expand(words: Words): Words {
    if (this.ps) return words;
    const [first, ...rest] = words.map((w) => this.fill(w));
    if (first === undefined) return words;
    return first === words[0] ? [first, ...rest] : [...first.split(/\s+/).filter(Boolean), ...rest];
  }
}

// The verdict on one simple command; `line` is the whole command line it came from (for a piped kill), `vars` what the
// commands before it on that line put in its variables.
function commandVerdict(cmd: Words, line: string, depth: number, ps: boolean, vars: Vars = new Vars([], ps)): string | null {
  const direct = unwrap(cmd, ps);
  if (direct.words === null) return null;
  const { words: run, xargs } = unwrap(vars.expand(direct.words), ps);
  if (run === null) return null;
  const words = run, viaXargs = direct.xargs || xargs;
  const p = prog(words[0] ?? "");
  const args = words.slice(1);
  if (!p) return null;
  if (runsMigrate(words, p)) return REASON.migrate;

  if (SHELLS.has(p)) {
    const c = args.findIndex((a) => /^-[a-z]*c[a-z]*$/i.test(a) || a === "--command");
    const body = c >= 0 ? (args[c + 1] === "--" ? args[c + 2] : args[c + 1]) : undefined;
    return body !== undefined && depth < 4 ? bashVerdict(body, depth + 1, false, vars) : null;
  }
  if (p === "eval") return depth < 4 ? bashVerdict(args.join(" "), depth + 1, false, vars) : null;
  if (p === "iex" || p === "invoke-expression") return depth < 4 ? bashVerdict(args.join(" "), depth + 1, true) : null;
  if (POWERSHELLS.has(p)) { // pwsh -c "<script>": the rest of the words are the script (-Command is the default, too)
    const body = psCommandBody(args);
    return body && depth < 4 ? bashVerdict(body, depth + 1, true) : null;
  }
  if (p === "cmd") {
    const c = args.findIndex((a) => /^\/[ck]$/i.test(a));
    return c >= 0 && depth < 4 ? bashVerdict(args.slice(c + 1).join(" "), depth + 1, true) : null; // cmd has no backslash escapes: PowerShell quoting reads its paths
  }

  if (p === "killall" || (p === "pkill" && (!parentOnly(args) || args.some((a) => vars.holdsLookup(a))))) return REASON.kill;
  if (p === "fuser" && args.some((a) => /^-[a-z]*k/i.test(a))) return REASON.kill;
  // `/IM` from cmd or PowerShell, `//IM` from Git Bash (which would otherwise rewrite `/IM` as a path), `-IM`
  if (p === "taskkill" && args.some((a) => /^(\/\/?|-)(im|fi)$/i.test(a))) return REASON.kill;
  if (p === "stop-process" || p === "spps") return psStopIsPatternKill(args, line, vars) ? REASON.kill : null;
  if (p === "kill") {
    if (ps && psStopIsPatternKill(args, line, vars)) return REASON.kill;
    if (!ps && (/^-(0|l|L)$/.test(args[0] ?? "") || (/^-[sn]$/.test(args[0] ?? "") && args[1] === "0"))) return null; // only asks whether it runs, or lists signals
    if (killsEverything(args)) return REASON.kill;
    if (viaXargs && lookupByPattern(line)) return REASON.kill;
    if (args.some((a) => vars.holdsLookup(a))) return REASON.kill;
    return null;
  }

  // npm / pnpm / yarn: each word that may be the subcommand is judged — the first after the options with the listed ones'
  // values skipped, and every word pmTargets finds (an unlisted option's value: `npm --fetch-retries 3 install`)
  if (p === "npm") {
    for (const s of pmTargets(words, NPM_VALUED)) {
      const sub = (words[s] ?? "").toLowerCase();
      if (NPM_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "exec" || sub === "x") { const v = npxVerdict(words, s + 1, line, depth, ps); if (v) return v; }
    }
    return null;
  }
  if (p === "npx" || p === "pnpx" || p === "bunx") return npxVerdict(words, 1, line, depth, ps);
  if (p === "pnpm") {
    for (const s of pmTargets(words, PNPM_VALUED)) {
      const sub = (words[s] ?? "").toLowerCase();
      if (PNPM_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "dlx" || sub === "exec" || sub === "x") { const v = npxVerdict(words, s + 1, line, depth, ps); if (v) return v; }
      if (PLAYWRIGHT_PKG.test(sub) && playwrightInstall(words, s + 1)) return REASON.playwright;
    }
    return null;
  }
  if (p === "yarn") {
    // a bare `yarn` (options only, e.g. --frozen-lockfile) installs; `yarn --version` / `--help` do not
    if (firstArg(words, 1, YARN_VALUED) >= words.length && !args.some((a) => /^(-v|--version|-h|--help)$/.test(a))) return REASON.install;
    for (let s of pmTargets(words, YARN_VALUED)) {
      // `yarn workspace <name> <command…>` runs the command in that workspace
      if ((words[s] ?? "").toLowerCase() === "workspace" && s + 2 < words.length) s += 2;
      const sub = (words[s] ?? "").toLowerCase();
      if (YARN_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "dlx" || sub === "exec") { const v = npxVerdict(words, s + 1, line, depth, ps); if (v) return v; }
      if (PLAYWRIGHT_PKG.test(sub) && playwrightInstall(words, s + 1)) return REASON.playwright;
    }
    return null;
  }
  if (p === "bun") {
    // `bun --no-install --no-env-file <script> …` is how the plugin runs its own scripts (the migrate check above reads it);
    // what is refused here is a subcommand that installs (or `upgrade`, which replaces the user's bun), a package's bin run
    // by name (`bun playwright install`, `bun run playwright install`), a Playwright CLI run by path, a package manager run
    // as a bin (`bun run npm ci`), and `bun exec <shell script>` (its body is judged like bash -c).
    // The Playwright CLI's install is refused wherever it stands on the line: which word bun runs depends on which of its
    // options take a value, and a `playwright install` that bun does not run is no command a verifier needs.
    for (let k = 1; k < words.length; k++) if (runsPlaywrightCli(words, k)) return REASON.playwright;
    for (const s of bunTargets(words, 1, BUN_BOOLEAN)) {
      const sub = (words[s] ?? "").toLowerCase();
      if (BUN_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "upgrade") return REASON.upgrade;
      if (sub === "pm" && (words[firstArg(words, s + 1)] ?? "").toLowerCase() === "trust") return REASON.install; // runs install scripts, edits package.json
      if (sub === "x") { const v = npxVerdict(words, s + 1, line, depth, ps); if (v) return v; continue; }
      if (sub === "exec") { if (depth < 4) { const v = bashVerdict(words.slice(firstArg(words, s + 1)).join(" "), depth + 1); if (v) return v; } continue; }
      for (const t of sub === "run" ? bunTargets(words, s + 1, BUN_BOOLEAN) : [s]) {
        const v = packageManagerVerdict(words, t, line, depth, ps);
        if (v) return v;
      }
    }
    return null;
  }
  if (PLAYWRIGHT_PKG.test(p) && playwrightInstall(words, 1)) return REASON.playwright;
  // node's options that take a value (--require x, --import tsx, …) are not listed either — refused wherever it stands, as for bun
  if (p === "node") for (let k = 1; k < words.length; k++) if (runsPlaywrightCli(words, k)) return REASON.playwright;
  return null;
}

// `<pm> init|create playwright…` (or create-playwright; bun's `c` is create): Playwright's installer, refused with its own reason.
const createsPlaywright = (words: Words, s: number): boolean => {
  const sub = (words[s] ?? "").toLowerCase();
  return (sub === "init" || sub === "innit" || sub === "create" || sub === "c") && /^(create-)?playwright(@.*)?$/i.test(words[firstArg(words, s + 1)] ?? "");
};

// The words from `from` on that a `bun …` (or bunx / npx / npm exec) command line may take as its subcommand, script, bin
// or package — every one is judged. Bun dispatches on the first word not starting with "-" (`bun --cwd install x` IS `bun
// install x`, run in ./install), while its option parser gives each option that takes a value the word after it (`bun
// --jsx-factory h playwright install` runs playwright; `bun --cwd . install` runs the script or bin named install). With
// no table of which options take a value, the walk takes the first word after the options, and goes on past it while the
// option just before it could have taken it as its value — not `--x=v`, not one of `booleans` — through the options
// after it, to the next such word. After `--` the next word is the target, and nothing past it.
function bunTargets(words: Words, from: number, booleans: ReadonlySet<string>): number[] {
  const out: number[] = [];
  const option = (w: string): boolean => w.startsWith("-") && w !== "-";
  for (let i = from; i < words.length; i++) {
    const w = words[i] ?? "";
    if (w === "--") { if (i + 1 < words.length) out.push(i + 1); break; }
    if (option(w)) continue;
    out.push(i);
    const prev = words[i - 1] ?? "";
    if (i > from && option(prev) && !prev.includes("=") && !booleans.has(prev)) continue; // maybe prev's value: the next word may be the target
    break;
  }
  return out;
}

// The words of an npm / pnpm / yarn command line that may be its subcommand: the first one after the options with the
// values of the `valued` ones skipped, and those bunTargets finds (no option of theirs is taken for boolean).
function pmTargets(words: Words, valued: ReadonlySet<string>): number[] {
  const first = firstArg(words, 1, valued);
  return [...new Set([...(first < words.length ? [first] : []), ...bunTargets(words, 1, PM_BOOLEAN)])];
}

// words[t] (a package bunx/npx runs, or the bin bun runs) is a package manager: judged as that command, with the words
// after it as its own (`bunx bun@1.4 install` → `bun install`; `npx npm i` → `npm i`).
function packageManagerVerdict(words: Words, t: number, line: string, depth: number, ps: boolean): string | null {
  const w = (words[t] ?? "").toLowerCase();
  const name = prog(/^@/.test(w) ? w : w.replace(/@.*$/, "")); // bun@1.4 → bun; a scoped package (@x/npm) is not npm
  if (!PACKAGE_MANAGERS.has(name) || depth >= 4) return null;
  return commandVerdict([name, ...words.slice(t + 1)], line, depth + 1, ps);
}

// Does words[s…] run the Playwright CLI's install: a Playwright package's bin by name (`playwright`, as `bun playwright`
// or `bun run playwright` resolve it from node_modules/.bin) or by path (node_modules/.bin/playwright), or its cli.js?
function runsPlaywrightCli(words: Words, s: number): boolean {
  const w = words[s] ?? "";
  return (PLAYWRIGHT_PKG.test(w.toLowerCase()) || PLAYWRIGHT_PKG.test(prog(w)) || PLAYWRIGHT_CLI.test(w)) && playwrightInstall(words, s + 1);
}

// npx / npm exec / pnpm dlx / yarn dlx / bunx: what runs is the package named first — read like bun's target (bunTargets:
// `npx --loglevel silent playwright install` runs playwright, whatever options npm adds), and a package manager run that
// way is judged as the command it then is.
function npxVerdict(words: Words, from: number, line: string, depth: number, ps: boolean): string | null {
  const c = words.findIndex((w, k) => k >= from && (w === "-c" || w === "--call"));
  if (c >= 0 && words[c + 1] !== undefined) return depth < 4 ? bashVerdict(words[c + 1] ?? "", depth + 1, ps) : null;
  for (const s of bunTargets(words, from, NPX_BOOLEAN)) {
    const pkg = (words[s] ?? "").toLowerCase();
    if (/^create-playwright(@.*)?$/.test(pkg)) return REASON.playwright;
    if (PLAYWRIGHT_PKG.test(pkg) && playwrightInstall(words, s + 1)) return REASON.playwright;
    const v = packageManagerVerdict(words, s, line, depth, ps);
    if (v) return v;
  }
  return null;
}

/** Why a shell command line is refused, or null. `ps`: read it as PowerShell (its quoting, its cmdlets). */
export function bashVerdict(command: string, depth = 0, ps = false, outer?: Vars): string | null {
  const cmds = shellCommands(command, { powershell: ps });
  const vars = new Vars(cmds, ps, outer);
  for (const [i, c] of cmds.entries()) {
    vars.enter(c);
    const v = commandVerdict(c.words, command, depth, ps, vars);
    if (v) return v;
    vars.take(c, cmds[i + 1]);
  }
  return null;
}

// The script a `pwsh` / `powershell` invocation runs: the words after -Command (also its default), joined.
function psCommandBody(args: Words): string {
  const c = args.findIndex((a) => /^-c(o(m(m(a(nd?)?)?)?)?)?$/i.test(a));
  return (c >= 0 ? args.slice(c + 1) : args.filter((a, k) => !a.startsWith("-") && !/^-(f|file)$/i.test(args[k - 1] ?? ""))).join(" ");
}

// A PowerShell script block's braces are not part of the command inside: `{ Set-Content x }` → `Set-Content x`.
function unbrace(words: Words): Words {
  const out = words.filter((w) => w !== "{" && w !== "}");
  if (out.length) { out[0] = (out[0] ?? "").replace(/^\{+/, ""); out[out.length - 1] = (out[out.length - 1] ?? "").replace(/\}+$/, ""); }
  return out;
}

// ================================================================ the decision

const FILE_TOOLS: Record<string, string> = { Write: "file_path", Edit: "file_path", MultiEdit: "file_path", NotebookEdit: "notebook_path" };

/**
 * The guard's answer to one PreToolUse payload: the reason a call is refused, null when it has no
 * objection (not the verifier, or an allowed call), or `{ malformed }` when the payload is not a tool call
 * it can read (logged and allowed by the caller).
 */
export function decide(payload: unknown, ctx: GuardCtx): { deny: string } | { malformed: string } | null {
  if (!isJsonObject(payload)) return { malformed: "the payload is not a JSON object" };
  const agent = payload.agent_type;
  if (typeof agent !== "string" || !VERIFIER_AGENT.test(agent)) return null;
  const tool = payload.tool_name;
  const input = payload.tool_input;
  if (typeof tool !== "string" || !isJsonObject(input)) return { malformed: `a ${agent} call with no tool_name/tool_input` };
  const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : ctx.cwd;
  const here: GuardCtx = { cwd, tmpRoots: ctx.tmpRoots };
  if (tool === "Bash" || tool === "PowerShell") {
    if (input.dangerouslyDisableSandbox === true) return { deny: REASON.sandbox };
    if (typeof input.command !== "string") return { malformed: `a ${tool} call with no command` };
    const v = bashVerdict(input.command, 0, tool === "PowerShell");
    return v ? { deny: v } : null;
  }
  const key = FILE_TOOLS[tool];
  if (key) {
    const file = input[key];
    if (typeof file !== "string" || !file) return { malformed: `a ${tool} call with no ${key}` };
    const v = writeVerdict(file, here);
    return v ? { deny: v } : null;
  }
  return null;
}

/** The directories that count as the OS temp dir: os.tmpdir() (and its real path), $TMPDIR/$TEMP/$TMP, and the POSIX defaults. */
export function tempRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const roots = [os.tmpdir(), env.TMPDIR, env.TEMP, env.TMP];
  try { roots.push(fs.realpathSync(os.tmpdir())); } catch { /* not there: os.tmpdir() alone */ }
  if (process.platform !== "win32") roots.push("/tmp", "/private/tmp", "/var/folders", "/private/var/folders");
  return [...new Set(roots.filter((r): r is string => typeof r === "string" && r !== ""))];
}

/** The PreToolUse JSON that refuses a call (printed on stdout, exit 0). */
export function denyOutput(reason: string): JsonObject {
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `designtwin visual-verifier guard: ${reason}` } };
}

const USAGE = [
  `usage: ${scriptCmd("verifier-guard")}        (PreToolUse hook: reads the hook JSON from stdin when stdin is not a terminal)`,
  "",
  "Refuses, for the designtwin:visual-verifier subagent only: a file write outside design/verify/ and the run cache",
  "(node_modules/.cache/designtwin-verify/), or to a tool-owned file in design/verify/; a pattern kill (pkill, killall, …);",
  "a dependency install, `bun upgrade` or a Playwright browser install; a Bash or PowerShell call with dangerouslyDisableSandbox;",
  "verify-screen --migrate (it renames verify sets and rewrites plans).",
  "(A PowerShell call is judged like a Bash one; as for Bash, the files a command writes are not read.)",
  "A refusal is {\"hookSpecificOutput\":{\"permissionDecision\":\"deny\",…}} on stdout; every answer exits 0.",
  "A call from any other agent, or a payload it cannot read, is allowed (the latter logged to stderr).",
].join("\n");

async function main(argv: readonly string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) { console.log(USAGE); return 0; }
  // fail open here too: on PreToolUse a non-zero exit would read as an error of the hook, never as the agent's
  if (argv.length) { console.error(`verifier-guard: unexpected argument ${argv.join(" ")} — ignored, allowing the call\n${USAGE}`); return 0; }
  const r = await readHookInput({ waitMs: HOOK_WAIT_MS, hardMs: HOOK_HARD_MS, stalled: (bytes) => `no end-of-file on stdin after ${HOOK_HARD_MS / 1000} s (${bytes} byte(s) received)` });
  if (r.error || !r.payload) { console.error(`verifier-guard: ${r.error ?? "no hook payload"} — allowing the call`); return 0; }
  if (!Object.keys(r.payload).length) { console.error(`verifier-guard: no hook payload on stdin (${r.source ?? "?"}) — allowing the call`); return 0; }
  const d = decide(r.payload, { cwd: process.cwd(), tmpRoots: tempRoots() });
  if (d && "malformed" in d) console.error(`verifier-guard: ${d.malformed} — allowing the call`);
  else if (d) console.log(JSON.stringify(denyOutput(d.deny)));
  return 0;
}

export { USAGE, main };

// an error of its own is logged and answered with nothing (allow), exit 0 — fail open, like an unreadable payload
if (import.meta.main) runCli(main, { name: "verifier-guard", errorCode: 0, errorLine: (e) => `verifier-guard: ${(e instanceof Error && e.stack) || String(e)} — allowing the call` });

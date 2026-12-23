// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/verifier-guard.ts
import fs3 from "node:fs";
import os from "node:os";

// design-to-code/hook-input.ts
import fs from "node:fs";

// design-to-code/types.ts
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => Array.isArray(x) && x.every((c) => isJsonObject(c) && typeof c.root === "string" && isCodeHashes(c.files) && isJsonObject(c.plans) && Object.values(c.plans).every(isNames) && isNames(c.others) && (c.changed === void 0 || isNames(c.changed)));
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

// design-to-code/hook-input.ts
function parseHookPayload(raw) {
  if (!raw.trim()) return {};
  try {
    const v = JSON.parse(raw);
    return isJsonObject(v) ? v : {};
  } catch {
    return {};
  }
}
function readHookInput(opts) {
  if (process.stdin.isTTY) return Promise.resolve({ payload: {}, source: "tty" });
  let st;
  try {
    st = fs.fstatSync(0);
  } catch {
    return Promise.resolve({ payload: {}, source: "closed" });
  }
  if (st.isFile() || st.isCharacterDevice()) {
    try {
      return Promise.resolve({ payload: parseHookPayload(fs.readFileSync(0, "utf8")), source: "file" });
    } catch {
      return Promise.resolve({ payload: {}, source: "unreadable" });
    }
  }
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0, finished = false;
    const done = (value) => {
      if (finished) return;
      finished = true;
      clearTimeout(first);
      clearTimeout(hard);
      process.stdin.removeAllListeners("data");
      process.stdin.removeAllListeners("end");
      try {
        process.stdin.pause();
        process.stdin.unref && process.stdin.unref();
      } catch {
      }
      resolve(value);
    };
    const first = setTimeout(() => {
      if (!bytes) done({ payload: {}, source: "silent-pipe" });
    }, opts.waitMs);
    const hard = setTimeout(() => done({ error: opts.stalled(bytes) }), opts.hardMs);
    process.stdin.on("data", (c) => {
      bytes += c.length;
      chunks.push(c);
    });
    process.stdin.on("end", () => done({ payload: parseHookPayload(Buffer.concat(chunks).toString("utf8")), source: "pipe" }));
    process.stdin.on("error", () => done({ payload: {}, source: "error" }));
    process.stdin.resume();
  });
}

// design-to-code/shell-words.ts
function simpleCommands(src, opts = {}) {
  const ps = opts.powershell === true;
  const cmds = [];
  const stack = [];
  let words = [], word = "", inWord = false, quote = null;
  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCmd = () => {
    endWord();
    if (words.length) cmds.push(words);
    words = [];
  };
  const open = (closer, start) => {
    stack.push({ words, word, inWord, quote, closer, start });
    words = [];
    word = "";
    inWord = false;
    quote = null;
  };
  const close = (end) => {
    endCmd();
    const f = stack.pop();
    if (!f) return;
    ({ words, word, quote } = f);
    word += src.slice(f.start, end + 1);
    inWord = true;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src.charAt(i);
    if (quote === "'") {
      if (c === "'") quote = null;
      else word += c;
      continue;
    }
    const top = stack[stack.length - 1];
    if (c === "`" && ps) {
      if (i + 1 < src.length) {
        word += src.charAt(++i);
        inWord = true;
      }
      continue;
    }
    if (c === "`") {
      if (top?.closer === "`") close(i);
      else open("`", i);
      continue;
    }
    if (c === "$" && src.charAt(i + 1) === "(") {
      open(")", i);
      i++;
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === "\\" && !ps && '$`"\\\n'.includes(src.charAt(i + 1)) && i + 1 < src.length) word += src.charAt(++i);
      else word += c;
      continue;
    }
    if (c === ")" && top?.closer === ")") {
      close(i);
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      inWord = true;
      continue;
    }
    if (c === "\\" && !ps) {
      if (i + 1 < src.length && src.charAt(i + 1) !== "\n") {
        word += src.charAt(i + 1);
        inWord = true;
      }
      i++;
      continue;
    }
    if (c === "#" && !inWord) {
      while (i + 1 < src.length && src.charAt(i + 1) !== "\n") i++;
      continue;
    }
    if (";&|\n()".includes(c)) {
      endCmd();
      continue;
    }
    if (/\s/.test(c)) {
      endWord();
      continue;
    }
    word += c;
    inWord = true;
  }
  while (stack.length) close(src.length - 1);
  endCmd();
  return cmds;
}

// design-to-code/cli-args.ts
import path from "node:path";
import { fileURLToPath } from "node:url";

// bridge/src/stdio.ts
import { format, inspect } from "node:util";
function installQueuedConsole(o = {}) {
  trackWrites(process.stdout);
  trackWrites(process.stderr);
  const out = o.logTo === "stderr" ? process.stderr : process.stdout;
  const err = process.stderr;
  let indent = "";
  const write = (s, text) => {
    s.write((indent ? text.replace(/^/gm, indent) : text) + "\n");
  };
  const line = (s) => (...a) => {
    write(s, format(...a));
  };
  console.log = console.info = console.debug = line(out);
  console.warn = console.error = line(err);
  console.dir = (item, options) => {
    write(out, inspect(item, { customInspect: false, ...options }));
  };
  console.dirxml = line(out);
  console.table = (data) => {
    write(out, inspect(data));
  };
  console.write = (...data) => {
    let n = 0;
    for (const d of data) {
      const b = typeof d === "string" ? Buffer.from(d) : d instanceof ArrayBuffer ? Buffer.from(d) : Buffer.from(d.buffer, d.byteOffset, d.byteLength);
      if (b.length) {
        out.write(b);
        n += b.length;
      }
    }
    return n;
  };
  console.clear = () => {
    if (out.isTTY) out.write("\x1B[1;1H\x1B[0J");
  };
  console.trace = (...a) => {
    const e = new Error(format(...a));
    e.name = "Trace";
    Error.captureStackTrace(e, console.trace);
    write(err, e.stack ?? `Trace: ${e.message}`);
  };
  console.assert = (cond, ...a) => {
    if (!cond) write(err, a.length ? "Assertion failed: " + format(...a) : "Assertion failed");
  };
  console.group = console.groupCollapsed = (...a) => {
    if (a.length) write(out, format(...a));
    indent += "  ";
  };
  console.groupEnd = () => {
    indent = indent.slice(0, -2);
  };
  const counts = /* @__PURE__ */ new Map();
  console.count = (label = "default") => {
    const n = (counts.get(label) ?? 0) + 1;
    counts.set(label, n);
    write(out, `${label}: ${n}`);
  };
  console.countReset = (label = "default") => {
    counts.delete(label);
  };
  const timers = /* @__PURE__ */ new Map();
  const elapsed = (label) => {
    const t = timers.get(label);
    return t === void 0 ? null : `${label}: ${(performance.now() - t).toFixed(3)}ms`;
  };
  console.time = (label = "default") => {
    timers.set(label, performance.now());
  };
  console.timeLog = (label = "default", ...a) => {
    const e = elapsed(label);
    if (e === null) write(err, `Warning: No such label '${label}' for console.timeLog()`);
    else write(out, [e, ...a.map((x) => format(x))].join(" "));
  };
  console.timeEnd = (label = "default") => {
    const e = elapsed(label);
    timers.delete(label);
    write(e === null ? err : out, e ?? `Warning: No such label '${label}' for console.timeEnd()`);
  };
}
var inFlight = /* @__PURE__ */ new Map();
function trackWrites(s) {
  if (inFlight.has(s)) return;
  const st = { n: 0, idle: [] };
  inFlight.set(s, st);
  const write = s.write.bind(s);
  const settle = () => {
    if (--st.n === 0) for (const r of st.idle.splice(0)) r();
  };
  s.write = (chunk, encoding, cb) => {
    const done = typeof encoding === "function" ? encoding : cb;
    const enc = typeof encoding === "function" ? void 0 : encoding;
    if (chunk.length === 0) return write(chunk, enc, done);
    st.n++;
    let called = false;
    return write(chunk, enc, (err) => {
      if (!called) {
        called = true;
        settle();
      }
      done?.(err);
    });
  };
}
var CliExit = class extends Error {
  code;
  constructor(code) {
    super(`exit ${code}`);
    this.name = "CliExit";
    this.code = code;
  }
};
var cliDepth = 0;
function runCli(main2, o, argv = process.argv.slice(2)) {
  installQueuedConsole();
  const done = o.done ?? ((code) => {
    process.exitCode = code;
  });
  const fail = (e) => {
    if (e instanceof CliExit) return done(e.code);
    console.error(o.errorLine ? o.errorLine(e) : `${o.name}: ${e instanceof Error && e.stack || String(e)}`);
    done(o.errorCode ?? 1);
  };
  cliDepth++;
  let settled = false;
  const leave = () => {
    if (!settled) {
      settled = true;
      cliDepth--;
    }
  };
  try {
    const r = main2(argv);
    if (typeof r === "number") {
      leave();
      done(r);
    } else r.then((c) => {
      leave();
      done(c);
    }, (e) => {
      leave();
      fail(e);
    });
  } catch (e) {
    leave();
    fail(e);
  }
}

// design-to-code/proc.ts
var pause = new Int32Array(new SharedArrayBuffer(4));

// design-to-code/cli-args.ts
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var siblingScript = (name) => path.join(path.dirname(SELF), name + path.extname(SELF));
var scriptCmd = (name) => `${SCRIPT_RUNNER} ${shellQuote(siblingScript(name))}`;

// bridge/src/project-layout.ts
import path2 from "node:path";
var DESIGN_DIR = "design";
var EXPORT_SUBDIR = "export";
var EXPORT_DIR = path2.join(DESIGN_DIR, EXPORT_SUBDIR);
var TARGET_FILE = path2.join(DESIGN_DIR, "target.json");
var MAP_FILE = path2.join(DESIGN_DIR, "codeconnect.local.json");
var PLAN_DIR = path2.join(DESIGN_DIR, "plan");
var AUDIT_DIR = path2.join(DESIGN_DIR, "audit");
var VERIFY_DIR = path2.join(DESIGN_DIR, "verify");
var SNAPSHOT_DIR = path2.join(DESIGN_DIR, ".sync");
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path2.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;

// bridge/src/file-lock.ts
import fs2 from "node:fs";
var LIVE_STALE_MS = 2 * 6e4;
var PID_NS = (() => {
  if (process.platform !== "linux") return "";
  try {
    return fs2.readlinkSync("/proc/self/ns/pid");
  } catch {
    return "";
  }
})();
var sleeper = new Int32Array(new SharedArrayBuffer(4));

// design-to-code/run-cache.ts
var CACHE_NAME = "designtwin-verify";
var RUN_CACHE_SEGMENTS = ["node_modules", ".cache", CACHE_NAME];

// design-to-code/verify-sets.ts
import path3 from "node:path";

// design-to-code/verify-status.ts
var STATUS_SCHEMA = "designtwin/verify-status@2";
var STATUS_PHASES = ["queued", "starting", "renderer-found", "renderer-ready", "measuring", "measured", "driving", "done", "failed", "blocked"];
var isPhase = (x) => typeof x === "string" && STATUS_PHASES.some((p) => p === x);
var optStr = (x) => x === void 0 || typeof x === "string";
var isCodeBefore = (x) => isJsonObject(x) && Array.isArray(x.at) && x.at.every((c) => isMeasuredCode([c]) && isJsonObject(c) && typeof c.from === "string" && isJsonObject(c.written) && Object.values(c.written).every((t) => typeof t === "number")) && (x.captures === void 0 || Array.isArray(x.captures) && x.captures.every((c) => typeof c === "string"));
var isOwnRunStamp = (x) => isJsonObject(x) && typeof x.pid === "number" && typeof x.host === "string" && optStr(x.ns) && typeof x.startedAt === "string" && typeof x.deadline === "string";
var isFailureCount = (x) => typeof x === "number" && Number.isInteger(x) && x >= 0;
var isReplacedRun = (x) => isJsonObject(x) && typeof x.runId === "string" && isPhase(x.phase) && typeof x.at === "string";
function isVerifyStatusV2(x) {
  return isJsonObject(x) && x.schema === STATUS_SCHEMA && typeof x.screen === "string" && typeof x.runId === "string" && typeof x.rev === "number" && isPhase(x.phase) && typeof x.detail === "string" && typeof x.at === "string" && (x.by === "verify-probe" || x.by === "agent" || x.by === "orchestrator") && optStr(x.expectationSha256) && optStr(x.measuredSha256) && optStr(x.evidenceSha256) && (x.code === void 0 || isMeasuredCode(x.code)) && (x.codeBefore === void 0 || isCodeBefore(x.codeBefore)) && (x.published === void 0 || Array.isArray(x.published) && x.published.every((p) => typeof p === "string")) && (x.ownRun === void 0 || isOwnRunStamp(x.ownRun)) && (x.probeFailures === void 0 || isFailureCount(x.probeFailures)) && (x.replaced === void 0 || isReplacedRun(x.replaced));
}
isVerifyStatusV2.expected = "a verify status @2 {schema, screen, runId, rev, phase, detail, at, by}";

// design-to-code/verify-sets.ts
var SET_FILE = {
  /** the expectation (verify-screen --expect) — what names the set */
  expected: ".expected.json",
  /** the expectation --expect replaced, kept beside it */
  expectedPrev: ".expected.prev.json",
  /** the report and its markdown (verify-screen --compare) */
  report: ".report.json",
  reportMd: ".report.md",
  /** what the probe (or the verifier) measured */
  measured: ".measured.json",
  /** the run's status (verify-run.ts: the live one is in the run cache, the final one published here) */
  status: ".status.json",
  /** the interactions the verifier drove (--interactions) */
  evidence: ".evidence.json",
  /** the probe's visual diff and forced-colors screenshot */
  diff: ".diff.png",
  forcedColors: ".forced-colors.png",
  /** an expectation moved aside: history, never a live set (allSets) */
  retired: ".expected.json.retired"
};
var EXPECTED_SUFFIX = SET_FILE.expected;
var JOURNAL_RE = /^\.migrate-.+\.json$/i;
var isJournalFile = (fileName) => JOURNAL_RE.test(fileName);
var TOOL_OWNED_KINDS = ["expected", "expectedPrev", "report", "reportMd", "status"];
function isToolOwned(fileName) {
  const f = fileName.toLowerCase();
  return isJournalFile(f) || TOOL_OWNED_KINDS.some((k) => f.endsWith(SET_FILE[k]));
}
var TRAILING_SEP = path3.sep === "\\" ? /[\\/]+$/ : /\/+$/;

// design-to-code/verifier-guard.ts
var VERIFIER_AGENT = /^(designtwin:)?visual-verifier$/;
var HOOK_WAIT_MS = 1e3;
var HOOK_HARD_MS = 5e3;
var handWriteRefused = (name) => isToolOwned(name) || name.toLowerCase().endsWith(SET_FILE.diff);
var CACHE_RUN = RUN_CACHE_SEGMENTS.map((s) => s.toLowerCase());
var VERIFY_DIR2 = VERIFY_DIR.split(/[\\/]/).map((s) => s.toLowerCase());
function segments(p, cwd) {
  const norm = (s) => s.replaceAll("\\", "/");
  const abs = (s) => s.startsWith("/") || /^[A-Za-z]:\//.test(s);
  const full = abs(norm(p)) ? norm(p) : norm(cwd) + "/" + norm(p);
  const out = [];
  for (const s of full.toLowerCase().split("/")) {
    if (s === "" || s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return out;
}
function after(segs, want) {
  for (let i = 0; i + want.length < segs.length; i++) if (want.every((w, j) => segs[i + j] === w)) return i + want.length;
  return -1;
}
var startsWith = (segs, root) => root.length > 0 && root.length <= segs.length && root.every((r, i) => segs[i] === r);
function writeVerdict(file, ctx) {
  const segs = segments(file, ctx.cwd);
  if (after(segs, CACHE_RUN) >= 0) return null;
  for (const root of ctx.tmpRoots) {
    const r = segments(root, "/");
    if (startsWith(segs, r) && after(segs.slice(r.length), [CACHE_NAME]) >= 0) return null;
  }
  if (after(segs, VERIFY_DIR2) >= 0) {
    if (!handWriteRefused(segs[segs.length - 1] ?? "")) return null;
    return `${file} is the verify tools' own (the expectation, report, status, diff and migration journal), never written by hand. Report progress with \`${scriptCmd("verify-screen")} --status <Layer>__<id> --phase <phase> --run <id>\`; the caller runs --expect and --compare.`;
  }
  return `the visual-verifier measures, it never edits app code: it writes only design/verify/ (its measured file and screenshots) and the run cache node_modules/.cache/designtwin-verify/ (stage/<runId>/ for evidence, scratch/ for throwaway scripts). ${file} is outside both. Put a scratch script in node_modules/.cache/designtwin-verify/scratch/, and report a defect in the build as a measurement or a note \u2014 never fix it.`;
}
var prog = (w) => (w.split(/[\\/]/).pop() ?? "").toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");
var isAssign = (w) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w);
function firstArg(words, from, valued = /* @__PURE__ */ new Set()) {
  let i = from;
  while (i < words.length) {
    const w = words[i] ?? "";
    if (w === "--") return i + 1;
    if (!w.startsWith("-") || w === "-") return i;
    i += valued.has(w) ? 2 : 1;
  }
  return i;
}
var WRAPPER_VALUED = {
  sudo: /* @__PURE__ */ new Set(["-u", "-g", "-C", "-D", "-h", "-p", "-r", "-t", "-U"]),
  env: /* @__PURE__ */ new Set(["-u", "-C", "-S", "--unset", "--chdir"]),
  nice: /* @__PURE__ */ new Set(["-n"]),
  timeout: /* @__PURE__ */ new Set(["-s", "-k", "--signal", "--kill-after"]),
  xargs: /* @__PURE__ */ new Set(["-n", "-I", "-L", "-P", "-d", "-E", "-s", "-a", "-i", "--max-args", "--max-procs", "--delimiter", "--arg-file", "--replace"]),
  doas: /* @__PURE__ */ new Set(["-u", "-C"]),
  nohup: /* @__PURE__ */ new Set(),
  command: /* @__PURE__ */ new Set(),
  builtin: /* @__PURE__ */ new Set(),
  exec: /* @__PURE__ */ new Set(),
  time: /* @__PURE__ */ new Set(),
  stdbuf: /* @__PURE__ */ new Set(),
  setsid: /* @__PURE__ */ new Set()
};
var SHELLS = /* @__PURE__ */ new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
var NPM_DEPS = /* @__PURE__ */ new Set([
  "install",
  "i",
  "in",
  "ins",
  "inst",
  "insta",
  "instal",
  "isnt",
  "isnta",
  "isntal",
  "isntall",
  "add",
  "ci",
  "clean-install",
  "ic",
  "install-clean",
  "isntall-clean",
  "install-test",
  "it",
  "install-ci-test",
  "cit",
  "clean-install-test",
  "sit",
  "update",
  "up",
  "upgrade",
  "udpate",
  "uninstall",
  "unlink",
  "remove",
  "rm",
  "r",
  "un",
  "dedupe",
  "ddp",
  "prune",
  // `npm init <initializer>` / `npm create …` runs create-<initializer>: `npm init playwright@latest` is Playwright's own installer
  "init",
  "create",
  "innit"
]);
var PNPM_DEPS = /* @__PURE__ */ new Set(["install", "i", "add", "update", "up", "upgrade", "remove", "rm", "un", "uninstall", "prune", "dedupe", "install-test", "it", "ci", "fetch", "import", "create"]);
var YARN_DEPS = /* @__PURE__ */ new Set(["install", "add", "remove", "up", "upgrade", "upgrade-interactive", "dedupe", "create"]);
var BUN_DEPS = /* @__PURE__ */ new Set([
  "install",
  "i",
  "ci",
  "add",
  "a",
  "remove",
  "rm",
  "r",
  "uninstall",
  "update",
  "up",
  "create",
  "c",
  "init",
  "link",
  "unlink",
  "patch",
  "patch-commit"
]);
var NPM_VALUED = /* @__PURE__ */ new Set(["--prefix", "-C", "--workspace", "-w", "--loglevel", "--cache", "--userconfig", "--globalconfig", "--registry", "--tag", "--omit", "--include", "--before", "--otp", "--scope"]);
var PNPM_VALUED = /* @__PURE__ */ new Set(["-C", "--dir", "--filter", "-F", "--loglevel", "--reporter", "--registry", "--store-dir"]);
var YARN_VALUED = /* @__PURE__ */ new Set(["--cwd", "--cache-folder", "--modules-folder", "--global-folder", "--registry", "--network-timeout"]);
var BUN_BOOLEAN = /* @__PURE__ */ new Set([
  "--no-install",
  "--no-env-file",
  "--bun",
  "-b",
  "--smol",
  "--hot",
  "--watch",
  "--no-clear-screen",
  "--if-present",
  "--silent",
  "--prefer-offline",
  "--prefer-latest",
  "--no-macros",
  "--preserve-symlinks",
  "-i"
]);
var NPX_BOOLEAN = /* @__PURE__ */ new Set(["--yes", "-y", "--no", "--no-install", "--bun", "-b", "--silent", "--quiet", "-q", "--verbose", "--prefer-offline", "--prefer-online", "--offline"]);
var PM_BOOLEAN = /* @__PURE__ */ new Set(["--silent", "-s", "--quiet", "-q", "--verbose", "--yes", "-y", "--global", "-g", "--offline", "--prefer-offline", "--frozen-lockfile", "--no-color"]);
var PACKAGE_MANAGERS = /* @__PURE__ */ new Set(["npm", "pnpm", "yarn", "yarnpkg", "bun", "npx", "pnpx", "bunx"]);
var PLAYWRIGHT_PKG = /^(@playwright\/test|playwright|playwright-core|playwright-chromium)(@.*)?$/;
var PID_LOOKUPS = /* @__PURE__ */ new Set(["pgrep", "pidof", "lsof", "ps", "fuser"]);
var PS_LOOKUPS = /* @__PURE__ */ new Set(["get-process", "gps", "get-nettcpconnection", "get-netudpconnection", "get-ciminstance", "get-wmiobject", "netstat", "tasklist"]);
var POWERSHELLS = /* @__PURE__ */ new Set(["pwsh", "powershell"]);
var PLAYWRIGHT_CLI = /(^|[\\/])(@playwright[\\/][^\\/]+|playwright[^\\/]*)[\\/]cli\.js$/i;
function parentOnly(args) {
  let parent = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    const next = args[i + 1] ?? "";
    if ((a === "-P" || a === "--parent") && /^\d+(,\d+)*$/.test(next)) {
      parent = true;
      i++;
      continue;
    }
    if (/^(-P|--parent=)\d+(,\d+)*$/.test(a)) {
      parent = true;
      continue;
    }
    if (a === "--signal" && next) {
      i++;
      continue;
    }
    if (/^(--signal=\S+|-\d+|-(SIG)?[A-Z]+[0-9]*)$/.test(a)) continue;
    return false;
  }
  return parent;
}
function lookupByPattern(text, ps = false) {
  return simpleCommands(text, { powershell: ps }).some((w) => {
    const p = prog(w[0] ?? "");
    if ((p === "get-process" || p === "gps") && /^-(id|pid)$/i.test(w[1] ?? "") && w.length === 3) return false;
    return PID_LOOKUPS.has(p) || PS_LOOKUPS.has(p) ? !(p === "pgrep" && parentOnly(w.slice(1))) : false;
  });
}
function psStopIsPatternKill(args, line) {
  if (args.some((a) => /^-(na|nam|name|pr|pro|proc|proce|proces|process|processn|processna|processnam|processname)(:.*)?$/i.test(a))) return true;
  const ids = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (/^-(id|pid)$/i.test(a)) {
      if (i + 1 < args.length) ids.push(args[++i] ?? "");
      continue;
    }
    if (/^-(id|pid):/i.test(a)) {
      ids.push(a);
      continue;
    }
    if (!a.startsWith("-")) ids.push(a);
  }
  const fed = ids.length === 0 || ids.some((w) => (w.includes("$(") || w.includes("`")) && lookupByPattern(w, true));
  return fed && lookupByPattern(line, true);
}
function killsEverything(args) {
  if (args.length === 1 && args[0] === "-1") return true;
  const pids = [];
  let signal = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "--") {
      pids.push(...args.slice(i + 1));
      break;
    }
    if (a === "-s" || a === "-n") {
      signal = true;
      i++;
      continue;
    }
    if (a.startsWith("-") && !signal) {
      signal = true;
      continue;
    }
    pids.push(a);
  }
  return pids.some((p) => p === "-1" || p === "0" || p === "-0");
}
var REASON = {
  kill: "pattern kills (pkill, killall, fuser -k, taskkill /IM, Stop-Process -Name / Get-Process \u2026 | Stop-Process, a kill fed by pgrep/pidof/lsof/ps, kill -1 / kill 0) take down the user's own servers and editors. Close only what you opened: stop only a PID you started and recorded (`kill <pid>`) \u2014 its whole tree with `kill -- -<pgid>` (the process group you started) or its children with `pkill -P <pid>` \u2014 and reuse a dev server the user already runs (PowerShell: `Stop-Process -Id <pid>`).",
  install: "installing or reinstalling dependencies is the user's call, never the verifier's \u2014 and `npm ci`/`npm install` clear node_modules/.cache, the live status and your staged evidence with it. Write status `blocked` with the command as the detail and hand it back to the caller.",
  upgrade: "`bun upgrade` replaces the user's own bun \u2014 the one every project and tool of theirs runs on \u2014 and is the user's call, never the verifier's. Write status `blocked` with the command as the detail and hand it back to the caller.",
  playwright: `installing Playwright or its browsers is the user's call (it edits the project's dependencies and downloads ~150 MB). No usable renderer (\`${scriptCmd("verify-probe")} --check\` exit 3): stop and ask the user, with the install line the probe printed and its cost.`,
  sandbox: 'a permission denial is not a sandbox violation: never bypass the sandbox. Retry a transient no-verdict denial unchanged (at most twice); otherwise write status `blocked` and hand back "blocked on permissions: done / remaining" with a narrow allow rule for the owner to add.',
  migrate: "`verify-screen --migrate` renames verify sets and rewrites the plans in design/plan/ \u2014 the caller's call, never the verifier's. Name the legacy-named set (and its node id) in your hand-back instead."
};
var VERIFY_SCREEN = /(^|[\\/])verify-screen\.[cm]?[jt]s$/i;
var SCRIPT_RUNNERS = /* @__PURE__ */ new Set(["node", "bun", "deno", "tsx", "ts-node", "npx", "pnpx", "bunx", "yarn", "pnpm", "npm"]);
function runsMigrate(words, p) {
  const s = words.findIndex((w) => VERIFY_SCREEN.test(w));
  return s >= 0 && (s === 0 || SCRIPT_RUNNERS.has(p)) && words.slice(s + 1).some((w) => w === "--migrate" || w.startsWith("--migrate="));
}
var playwrightInstall = (words, i) => {
  const sub = words[firstArg(words, i)] ?? "";
  return sub === "install" || sub === "install-deps";
};
function commandVerdict(cmd, line, depth, ps) {
  let words = ps ? unbrace(cmd) : cmd;
  let viaXargs = false;
  for (let guard = 0; guard < 8; guard++) {
    let i = 0;
    while (i < words.length && isAssign(words[i] ?? "")) i++;
    words = words.slice(i);
    const p2 = prog(words[0] ?? "");
    const valued = WRAPPER_VALUED[p2];
    if (!valued) break;
    if (p2 === "xargs") viaXargs = true;
    let j = firstArg(words, 1, valued);
    if (p2 === "env") while (j < words.length && isAssign(words[j] ?? "")) j++;
    if (p2 === "timeout") j++;
    words = words.slice(j);
  }
  if (ps) words = unbrace(words);
  const p = prog(words[0] ?? "");
  const args = words.slice(1);
  if (!p) return null;
  if (runsMigrate(words, p)) return REASON.migrate;
  if (SHELLS.has(p)) {
    const c = args.findIndex((a) => /^-[a-z]*c[a-z]*$/i.test(a) || a === "--command");
    const body = c >= 0 ? args[c + 1] === "--" ? args[c + 2] : args[c + 1] : void 0;
    return body !== void 0 && depth < 4 ? bashVerdict(body, depth + 1) : null;
  }
  if (p === "eval") return depth < 4 ? bashVerdict(args.join(" "), depth + 1) : null;
  if (p === "iex" || p === "invoke-expression") return depth < 4 ? bashVerdict(args.join(" "), depth + 1, true) : null;
  if (POWERSHELLS.has(p)) {
    const body = psCommandBody(args);
    return body && depth < 4 ? bashVerdict(body, depth + 1, true) : null;
  }
  if (p === "cmd") {
    const c = args.findIndex((a) => /^\/[ck]$/i.test(a));
    return c >= 0 && depth < 4 ? bashVerdict(args.slice(c + 1).join(" "), depth + 1, true) : null;
  }
  if (p === "killall" || p === "pkill" && !parentOnly(args)) return REASON.kill;
  if (p === "fuser" && args.some((a) => /^-[a-z]*k/i.test(a))) return REASON.kill;
  if (p === "taskkill" && args.some((a) => /^(\/\/?|-)(im|fi)$/i.test(a))) return REASON.kill;
  if (p === "stop-process" || p === "spps") return psStopIsPatternKill(args, line) ? REASON.kill : null;
  if (p === "kill") {
    if (ps && psStopIsPatternKill(args, line)) return REASON.kill;
    if (killsEverything(args)) return REASON.kill;
    if (viaXargs && lookupByPattern(line)) return REASON.kill;
    if (args.some((a) => (a.includes("$(") || a.includes("`")) && lookupByPattern(a))) return REASON.kill;
    return null;
  }
  if (p === "npm") {
    for (const s of pmTargets(words, NPM_VALUED)) {
      const sub = (words[s] ?? "").toLowerCase();
      if (NPM_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "exec" || sub === "x") {
        const v = npxVerdict(words, s + 1, line, depth, ps);
        if (v) return v;
      }
    }
    return null;
  }
  if (p === "npx" || p === "pnpx" || p === "bunx") return npxVerdict(words, 1, line, depth, ps);
  if (p === "pnpm") {
    for (const s of pmTargets(words, PNPM_VALUED)) {
      const sub = (words[s] ?? "").toLowerCase();
      if (PNPM_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "dlx" || sub === "exec" || sub === "x") {
        const v = npxVerdict(words, s + 1, line, depth, ps);
        if (v) return v;
      }
      if (PLAYWRIGHT_PKG.test(sub) && playwrightInstall(words, s + 1)) return REASON.playwright;
    }
    return null;
  }
  if (p === "yarn") {
    if (firstArg(words, 1, YARN_VALUED) >= words.length && !args.some((a) => /^(-v|--version|-h|--help)$/.test(a))) return REASON.install;
    for (let s of pmTargets(words, YARN_VALUED)) {
      if ((words[s] ?? "").toLowerCase() === "workspace" && s + 2 < words.length) s += 2;
      const sub = (words[s] ?? "").toLowerCase();
      if (YARN_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "dlx" || sub === "exec") {
        const v = npxVerdict(words, s + 1, line, depth, ps);
        if (v) return v;
      }
      if (PLAYWRIGHT_PKG.test(sub) && playwrightInstall(words, s + 1)) return REASON.playwright;
    }
    return null;
  }
  if (p === "bun") {
    for (let k = 1; k < words.length; k++) if (runsPlaywrightCli(words, k)) return REASON.playwright;
    for (const s of bunTargets(words, 1, BUN_BOOLEAN)) {
      const sub = (words[s] ?? "").toLowerCase();
      if (BUN_DEPS.has(sub)) return createsPlaywright(words, s) ? REASON.playwright : REASON.install;
      if (sub === "upgrade") return REASON.upgrade;
      if (sub === "pm" && (words[firstArg(words, s + 1)] ?? "").toLowerCase() === "trust") return REASON.install;
      if (sub === "x") {
        const v = npxVerdict(words, s + 1, line, depth, ps);
        if (v) return v;
        continue;
      }
      if (sub === "exec") {
        if (depth < 4) {
          const v = bashVerdict(words.slice(firstArg(words, s + 1)).join(" "), depth + 1);
          if (v) return v;
        }
        continue;
      }
      for (const t of sub === "run" ? bunTargets(words, s + 1, BUN_BOOLEAN) : [s]) {
        const v = packageManagerVerdict(words, t, line, depth, ps);
        if (v) return v;
      }
    }
    return null;
  }
  if (PLAYWRIGHT_PKG.test(p) && playwrightInstall(words, 1)) return REASON.playwright;
  if (p === "node") {
    for (let k = 1; k < words.length; k++) if (runsPlaywrightCli(words, k)) return REASON.playwright;
  }
  return null;
}
var createsPlaywright = (words, s) => {
  const sub = (words[s] ?? "").toLowerCase();
  return (sub === "init" || sub === "innit" || sub === "create" || sub === "c") && /^(create-)?playwright(@.*)?$/i.test(words[firstArg(words, s + 1)] ?? "");
};
function bunTargets(words, from, booleans) {
  const out = [];
  const option = (w) => w.startsWith("-") && w !== "-";
  for (let i = from; i < words.length; i++) {
    const w = words[i] ?? "";
    if (w === "--") {
      if (i + 1 < words.length) out.push(i + 1);
      break;
    }
    if (option(w)) continue;
    out.push(i);
    const prev = words[i - 1] ?? "";
    if (i > from && option(prev) && !prev.includes("=") && !booleans.has(prev)) continue;
    break;
  }
  return out;
}
function pmTargets(words, valued) {
  const first = firstArg(words, 1, valued);
  return [.../* @__PURE__ */ new Set([...first < words.length ? [first] : [], ...bunTargets(words, 1, PM_BOOLEAN)])];
}
function packageManagerVerdict(words, t, line, depth, ps) {
  const w = (words[t] ?? "").toLowerCase();
  const name = prog(/^@/.test(w) ? w : w.replace(/@.*$/, ""));
  if (!PACKAGE_MANAGERS.has(name) || depth >= 4) return null;
  return commandVerdict([name, ...words.slice(t + 1)], line, depth + 1, ps);
}
function runsPlaywrightCli(words, s) {
  const w = words[s] ?? "";
  return (PLAYWRIGHT_PKG.test(w.toLowerCase()) || PLAYWRIGHT_PKG.test(prog(w)) || PLAYWRIGHT_CLI.test(w)) && playwrightInstall(words, s + 1);
}
function npxVerdict(words, from, line, depth, ps) {
  const c = words.findIndex((w, k) => k >= from && (w === "-c" || w === "--call"));
  if (c >= 0 && words[c + 1] !== void 0) return depth < 4 ? bashVerdict(words[c + 1] ?? "", depth + 1, ps) : null;
  for (const s of bunTargets(words, from, NPX_BOOLEAN)) {
    const pkg = (words[s] ?? "").toLowerCase();
    if (/^create-playwright(@.*)?$/.test(pkg)) return REASON.playwright;
    if (PLAYWRIGHT_PKG.test(pkg) && playwrightInstall(words, s + 1)) return REASON.playwright;
    const v = packageManagerVerdict(words, s, line, depth, ps);
    if (v) return v;
  }
  return null;
}
function bashVerdict(command, depth = 0, ps = false) {
  for (const cmd of simpleCommands(command, { powershell: ps })) {
    const v = commandVerdict(cmd, command, depth, ps);
    if (v) return v;
  }
  return null;
}
function psCommandBody(args) {
  const c = args.findIndex((a) => /^-c(o(m(m(a(nd?)?)?)?)?)?$/i.test(a));
  return (c >= 0 ? args.slice(c + 1) : args.filter((a, k) => !a.startsWith("-") && !/^-(f|file)$/i.test(args[k - 1] ?? ""))).join(" ");
}
function unbrace(words) {
  const out = words.filter((w) => w !== "{" && w !== "}");
  if (out.length) {
    out[0] = (out[0] ?? "").replace(/^\{+/, "");
    out[out.length - 1] = (out[out.length - 1] ?? "").replace(/\}+$/, "");
  }
  return out;
}
var FILE_TOOLS = { Write: "file_path", Edit: "file_path", MultiEdit: "file_path", NotebookEdit: "notebook_path" };
function decide(payload, ctx) {
  if (!isJsonObject(payload)) return { malformed: "the payload is not a JSON object" };
  const agent = payload.agent_type;
  if (typeof agent !== "string" || !VERIFIER_AGENT.test(agent)) return null;
  const tool = payload.tool_name;
  const input = payload.tool_input;
  if (typeof tool !== "string" || !isJsonObject(input)) return { malformed: `a ${agent} call with no tool_name/tool_input` };
  const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : ctx.cwd;
  const here = { cwd, tmpRoots: ctx.tmpRoots };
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
function tempRoots(env = process.env) {
  const roots = [os.tmpdir(), env.TMPDIR, env.TEMP, env.TMP];
  try {
    roots.push(fs3.realpathSync(os.tmpdir()));
  } catch {
  }
  if (process.platform !== "win32") roots.push("/tmp", "/private/tmp", "/var/folders", "/private/var/folders");
  return [...new Set(roots.filter((r) => typeof r === "string" && r !== ""))];
}
function denyOutput(reason) {
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `designtwin visual-verifier guard: ${reason}` } };
}
var USAGE = [
  `usage: ${scriptCmd("verifier-guard")}        (PreToolUse hook: reads the hook JSON from stdin when stdin is not a terminal)`,
  "",
  "Refuses, for the designtwin:visual-verifier subagent only: a file write outside design/verify/ and the run cache",
  "(node_modules/.cache/designtwin-verify/), or to a tool-owned file in design/verify/; a pattern kill (pkill, killall, \u2026);",
  "a dependency install, `bun upgrade` or a Playwright browser install; a Bash or PowerShell call with dangerouslyDisableSandbox;",
  "verify-screen --migrate (it renames verify sets and rewrites plans).",
  "(A PowerShell call is judged like a Bash one; as for Bash, the files a command writes are not read.)",
  'A refusal is {"hookSpecificOutput":{"permissionDecision":"deny",\u2026}} on stdout; every answer exits 0.',
  "A call from any other agent, or a payload it cannot read, is allowed (the latter logged to stderr)."
].join("\n");
async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  if (argv.length) {
    console.error(`verifier-guard: unexpected argument ${argv.join(" ")} \u2014 ignored, allowing the call
${USAGE}`);
    return 0;
  }
  const r = await readHookInput({ waitMs: HOOK_WAIT_MS, hardMs: HOOK_HARD_MS, stalled: (bytes) => `no end-of-file on stdin after ${HOOK_HARD_MS / 1e3} s (${bytes} byte(s) received)` });
  if (r.error || !r.payload) {
    console.error(`verifier-guard: ${r.error ?? "no hook payload"} \u2014 allowing the call`);
    return 0;
  }
  if (!Object.keys(r.payload).length) {
    console.error(`verifier-guard: no hook payload on stdin (${r.source ?? "?"}) \u2014 allowing the call`);
    return 0;
  }
  const d = decide(r.payload, { cwd: process.cwd(), tmpRoots: tempRoots() });
  if (d && "malformed" in d) console.error(`verifier-guard: ${d.malformed} \u2014 allowing the call`);
  else if (d) console.log(JSON.stringify(denyOutput(d.deny)));
  return 0;
}
if (import.meta.main) runCli(main, { name: "verifier-guard", errorCode: 0, errorLine: (e) => `verifier-guard: ${e instanceof Error && e.stack || String(e)} \u2014 allowing the call` });
export {
  USAGE,
  VERIFIER_AGENT,
  bashVerdict,
  decide,
  denyOutput,
  main,
  tempRoots,
  writeVerdict
};

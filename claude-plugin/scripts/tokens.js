// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/tokens.ts
import crypto2 from "node:crypto";
import fs4 from "node:fs";
import os from "node:os";
import path4 from "node:path";

// design-to-code/catalog-input.ts
import fs2 from "node:fs";

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

// bridge/src/read-json.ts
import fs from "node:fs";

// bridge/src/errmsg.ts
var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);
var errCode = (e) => e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : void 0;

// bridge/src/read-json.ts
var anyJson = (_x) => true;
function readFailure(e) {
  const code = e && typeof e === "object" && "code" in e ? e.code : void 0;
  if (code === "ENOENT") return { error: "does not exist", missing: true };
  return {
    error: code === "EISDIR" ? "is a directory, not a file" : code === "EACCES" ? "is not readable (permission denied)" : `could not be read (${String(code || e)})`
  };
}
function readJson(file, guard) {
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    return readFailure(e);
  }
  if (buf.length >= 2 && (buf[0] === 255 && buf[1] === 254 || buf[0] === 254 && buf[1] === 255)) {
    return { error: "is UTF-16, not UTF-8 \u2014 re-save it as UTF-8" };
  }
  let raw = buf.toString("utf8");
  if (raw.charCodeAt(0) === 65279) raw = raw.slice(1);
  let parsed;
  try {
    const value = JSON.parse(raw);
    parsed = value;
  } catch (e) {
    return { error: `is not valid JSON \u2014 ${errMsg(e)}` };
  }
  if (!guard(parsed)) return { error: `is not ${guard.expected || "the expected kind of document"}` };
  return { doc: parsed };
}
function readJsonOrNull(file, guard) {
  const r = readJson(file, guard);
  return "doc" in r ? r.doc : null;
}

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
function exitCli(code) {
  if (cliDepth > 0) throw new CliExit(code);
  process.exit(code);
}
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

// design-to-code/catalog-input.ts
function isManifest(doc, payloadKey) {
  return isJsonObject(doc) && isJsonObject(doc.files) && !Array.isArray(doc[payloadKey]);
}
function manifestProblem(doc, givenPath, payloadKey, wantFile) {
  if (!isManifest(doc, payloadKey)) return null;
  return `'${givenPath}' is the design-system MANIFEST (a pointer map), not the '${payloadKey}' catalog.
       Since the design-system split it carries only a stamp, a \`files\` map and \`counts\`.
       Pass the split file instead \u2014 e.g. ${doc.files[payloadKey === "variables" ? "tokens" : "componentsLocal"] || wantFile} (relative to the export dir that holds ${givenPath}).`;
}
function readDocFile(file, what, guard, hint) {
  return docOrExit(loadDocFile(file, what, guard, hint));
}
function loadDocFile(file, what, guard, hint, readAt = file) {
  const r = readJson(readAt, guard);
  if ("doc" in r) return r;
  const ioFailure = r.missing || /^(is a directory|is not readable|could not be read)/.test(r.error);
  return { error: `${what}: '${file}' ${r.error}${ioFailure ? "." : ""}` + (ioFailure && hint ? `
       ${hint}` : "") };
}
function docOrExit(r) {
  if ("doc" in r) return r.doc;
  console.error(`error  ${r.error}`);
  exitCli(2);
}
function readOptionalDoc(file, what, guard) {
  return fs2.existsSync(file) ? readDocFile(file, what, guard) : null;
}
function readSplitFile(file, what, guard, payloadKey, wantFile, hint) {
  return docOrExit(loadSplitFile(file, what, guard, payloadKey, wantFile, hint));
}
function loadSplitFile(file, what, guard, payloadKey, wantFile, hint) {
  const r = loadDocFile(file, what, anyJson, hint);
  if ("error" in r) return r;
  const manifest = manifestProblem(r.doc, file, payloadKey, wantFile);
  if (manifest !== null) return { error: manifest };
  if (guard(r.doc)) return { doc: r.doc };
  return { error: `${what}: '${file}' is not ${guard.expected || "the expected kind of document"}` };
}
var NO_DESIGN_SYSTEM_HINT = "A single-screen pull (`dtwin pull --node <id>`) exports only that screen \u2014 it does not\n       write design/export/design-system/. Run `dtwin pull --design-system` to create it.";

// bridge/src/json-util.ts
function nullProto() {
  return /* @__PURE__ */ Object.create(null);
}
function isStringArray(x) {
  return Array.isArray(x) && x.every((v) => typeof v === "string");
}
function ifDefined(key, v) {
  const o = {};
  if (v !== void 0) o[key] = v;
  return o;
}

// design-to-code/doc-guards.ts
function optArrayOf(x, each) {
  return x === void 0 || Array.isArray(x) && x.every(each);
}
var optObj = (x) => x === void 0 || isJsonObject(x);
var optStr = (x) => x === void 0 || typeof x === "string";
var anyObject = (x) => isJsonObject(x);
var isAlias = (v) => !!v && typeof v === "object" && "aliasOf" in v && typeof v.aliasOf === "string";
var isComposed = (v) => {
  if (!v || typeof v !== "object" || !("composed" in v)) return false;
  const c = v.composed;
  if (!c || typeof c !== "object" || !("color" in c) || !("opacity" in c)) return false;
  const colorOk = typeof c.color === "string" || isAlias(c.color);
  const opacityOk = typeof c.opacity === "number" || isAlias(c.opacity);
  return colorOk && opacityOk && (isAlias(c.color) || isAlias(c.opacity));
};
var NUMERIC_TEXT = /^-?\d+(?:\.\d+)?$/;
function isVariable(x) {
  return isJsonObject(x) && typeof x.name === "string" && typeof x.type === "string" && isJsonObject(x.values) && optStr(x.collection) && optArrayOf(x.extensions, anyObject);
}
function isVariableCollection(x) {
  return isJsonObject(x) && typeof x.name === "string" && isStringArray(x.modes);
}
function isTokensDoc(x) {
  return isJsonObject(x) && optArrayOf(x.variables, isVariable) && optArrayOf(x.collections, isVariableCollection) && optArrayOf(x._slices, anyObject) && optArrayOf(x._conflicts, anyObject) && (x.hygiene === void 0 || isStringArray(x.hygiene));
}
isTokensDoc.expected = "a token catalog: an object whose `variables` (each {name, type, values}) and `collections` (each {name, modes[]}), when present, are arrays";
function isCatalogComponent(x) {
  return isJsonObject(x) && typeof x.name === "string" && optStr(x.key) && optStr(x.id) && optObj(x.props) && optArrayOf(x.variants, anyObject);
}
function isComponentsCatalog(x) {
  return isJsonObject(x) && Array.isArray(x.components) && x.components.every(isCatalogComponent);
}
isComponentsCatalog.expected = "a component catalog: an object with a `components` array of {name, type, key?, id?, props?}";
function isComponentDetailFile(x) {
  return isJsonObject(x) && typeof x.name === "string" && optArrayOf(x.variants, anyObject) && optObj(x.node);
}
isComponentDetailFile.expected = "a component detail file: an object with a `name` and `variants[]` or `node`";
function isTextStylesDoc(x) {
  return isJsonObject(x) && Array.isArray(x.styles) && x.styles.every((s) => isJsonObject(s) && typeof s.name === "string");
}
isTextStylesDoc.expected = "a text-style sheet: an object with a `styles` array of {name, \u2026}";
function isEffectStylesDoc(x) {
  return isJsonObject(x) && Array.isArray(x.styles) && x.styles.every((s) => isJsonObject(s) && typeof s.name === "string" && (s.effects === void 0 || Array.isArray(s.effects)));
}
isEffectStylesDoc.expected = "an effect-style sheet: an object with a `styles` array of {name, effects?: [\u2026]}";
function isScreenAssetsDoc(x) {
  return isJsonObject(x) && optArrayOf(x.heavy, (h) => isJsonObject(h) && typeof h.file === "string" && typeof h.bytes === "number" && (h.paths === void 0 || typeof h.paths === "number") && (h.embeddedRaster === void 0 || typeof h.embeddedRaster === "number")) && optArrayOf(x.files, (f) => isJsonObject(f) && typeof f.file === "string" && optStr(f.node));
}
isScreenAssetsDoc.expected = "a screen asset manifest: an object whose `heavy` ({file, bytes}) and `files` ({file, node?}), when present, are arrays";
function isLibrariesIndex(x) {
  return isJsonObject(x) && Array.isArray(x.libraries) && x.libraries.every((r) => isJsonObject(r) && typeof r.dir === "string" && optStr(r.libraryName) && (r.collectionKeys === void 0 || isStringArray(r.collectionKeys)));
}
isLibrariesIndex.expected = "a library index: an object with a `libraries` array of {dir, libraryName?, collectionKeys?}";
var SEVERITIES = ["blocker", "warning", "info"];
function isAuditOverridesDoc(x) {
  return isJsonObject(x) && Array.isArray(x.overrides) && x.overrides.every((o) => isJsonObject(o) && typeof o.code === "string" && typeof o.severity === "string" && SEVERITIES.includes(o.severity) && typeof o.reason === "string" && o.reason.trim() !== "" && ["nodeId", "token", "component", "collection", "mode", "category", "state", "screen", "decidedBy", "decidedAt"].every((k) => optStr(o[k])));
}
isAuditOverridesDoc.expected = "an audit overrides file: { overrides: [{ code, severity: blocker|warning|info, reason (non-empty), nodeId?, token?, component?, collection?, mode?, category?, state?, screen?, decidedBy?, decidedAt? }] }";
function isAuditReport(x) {
  return isJsonObject(x) && isJsonObject(x.summary) && Array.isArray(x.findings) && x.findings.every((f) => isJsonObject(f) && typeof f.severity === "string" && typeof f.code === "string");
}
isAuditReport.expected = "an audit report (written by the audit script's --out): an object with `summary` and a `findings` array of {severity, code, message}";
function isProposal(x) {
  return isJsonObject(x) && typeof x.name === "string";
}
function isProposalList(x) {
  return Array.isArray(x) && x.every(isProposal);
}
isProposalList.expected = "a list of component proposals: an array of {name, catalog, confirmed, \u2026}";
function isEmulation(x) {
  return isJsonObject(x) && Object.entries(x).every(([k, v]) => k === "colorScheme" && v === "dark" || k === "mobile" && v === true);
}
function isVerifyExpectation(x) {
  return isJsonObject(x) && isJsonObject(x.frame) && Array.isArray(x.nodes) && x.nodes.every((n) => isJsonObject(n) && typeof n.nodeId === "string") && optArrayOf(x.instances, anyObject) && optArrayOf(x.interactions, anyObject) && optArrayOf(x.notComparable, anyObject) && optArrayOf(x.frames, anyObject) && (x.emulate === void 0 || isEmulation(x.emulate));
}
isVerifyExpectation.expected = 'a verify expectation (the verify-screen script\'s --expect output): an object with `frame`, a `nodes` array of {nodeId, \u2026} and, for a flow, a `frames` array (`emulate`, when present, is {colorScheme: "dark", mobile: true} or one of the two)';
var isNameVersion = (x) => isJsonObject(x) && typeof x.version === "string" && (typeof x.package === "string" || typeof x.name === "string");
function isProbeIdentity(x) {
  return isJsonObject(x) && typeof x.name === "string" && (x.version === null || typeof x.version === "string") && typeof x.sha256 === "string" && isNameVersion(x.playwright) && isNameVersion(x.browser);
}
function isBuildIdentity(x) {
  return isJsonObject(x) && typeof x.url === "string" && (x.mode === "vite-dev" || x.mode === "static" || x.mode === "unknown") && typeof x.assets === "number" && typeof x.assetsSha256 === "string" && (x.unhashed === void 0 || typeof x.unhashed === "number") && (x.gitHead === null || typeof x.gitHead === "string") && (x.gitDirty === null || typeof x.gitDirty === "boolean");
}
var isProbeFrame = (x) => isJsonObject(x) && typeof x.nodeId === "string" && typeof x.selector === "string" && typeof x.via === "string" && isJsonObject(x.rect);
var isCountMap = (x) => isJsonObject(x) && Object.values(x).every((v) => typeof v === "number");
var isNavigation = (x) => isJsonObject(x) && Array.isArray(x.events) && typeof x.afterInitialLoad === "number" && typeof x.reruns === "number";
var isTagsNotInExpectation = (x) => isJsonObject(x) && typeof x.count === "number" && Array.isArray(x.ids) && x.ids.every((r) => isJsonObject(r) && typeof r.id === "string" && typeof r.elements === "number");
var isReasonMap = (x) => isJsonObject(x) && Object.values(x).every((v) => typeof v === "string");
var isNum = (x) => typeof x === "number" && Number.isFinite(x);
function isProbeReach(x) {
  return isJsonObject(x) && Array.isArray(x.steps) && x.steps.every(isJsonObject) && typeof x.sha256 === "string" && typeof x.source === "string" && typeof x.url === "string";
}
function isPageOverflow(x) {
  return isJsonObject(x) && isJsonObject(x.viewport) && isNum(x.viewport.w) && isNum(x.viewport.h) && isNum(x.scrollWidth) && isNum(x.clientWidth) && typeof x.overflowX === "string" && typeof x.scrollable === "boolean" && Array.isArray(x.offenders) && x.offenders.every((o) => isJsonObject(o) && typeof o.path === "string" && (o.dt === null || typeof o.dt === "string") && isNum(o.right)) && optStr(x.compatMode);
}
var BEHAVIOUR_STATUSES = ["pass", "fail", "warn", "not-run", "unsupported"];
var isBehaviourStatus = (x) => typeof x === "string" && BEHAVIOUR_STATUSES.some((s) => s === x);
function isBehaviourCheck(x) {
  return isJsonObject(x) && typeof x.id === "string" && isBehaviourStatus(x.status) && typeof x.detail === "string";
}
function isMeasuredBehaviour(x) {
  return isJsonObject(x) && x.version === 1 && typeof x.ran === "boolean" && (x.ran ? Array.isArray(x.checks) && x.checks.every(isBehaviourCheck) : typeof x.why === "string");
}
function isMeasuredVisual(x) {
  return isJsonObject(x) && x.version === 1 && typeof x.ran === "boolean" && (x.ran ? isNum(x.differingPct) && isNum(x.shiftTolerantPct) && Array.isArray(x.regions) : typeof x.why === "string");
}
var MEASURED_EXTRAS = [
  ["probe", isProbeIdentity, "the shipped probe's identity {name, version, sha256, playwright:{package, version}, browser:{name, version}} \u2014 read as probe: unknown"],
  ["frame", isProbeFrame, "a probe frame {nodeId, selector, via, rect}"],
  ["frames", (x) => Array.isArray(x) && x.every(isProbeFrame), "a list of probe frames {nodeId, selector, via, rect}"],
  ["navigation", isNavigation, "a navigation log {events[], afterInitialLoad, reruns}"],
  ["matchedByCensus", isCountMap, "a {rule: count} map"],
  ["notMeasured", Array.isArray, "a list \u2014 the probe's reasons for unmatched nodes are not used"],
  // the run it belongs to and the build it was served
  ["runId", (x) => typeof x === "string" && x !== "", "a run id (string) \u2014 the measurement is tied to no verify run"],
  ["build", isBuildIdentity, "a build identity {url, mode: vite-dev|static|unknown, assets, assetsSha256, gitHead, gitDirty} \u2014 read as build: unknown"],
  ["code", isMeasuredCode, "the measured code {root, plans, frames, files: {path: hash}, changed?: [path]} \u2014 read as no code recorded"],
  // the shipped probe's foreign tags
  ["tagsNotInExpectation", isTagsNotInExpectation, "a foreign-tag list {count, ids: [{id, elements}]}"],
  // the steps replayed, the page's overflow, the behaviour/a11y block
  ["reach", isProbeReach, "the probe's steps {steps[], sha256, source, url}"],
  ["page", isPageOverflow, "a page overflow {viewport:{w,h}, scrollWidth, clientWidth, overflowX, scrollable, offenders[]} \u2014 page overflow not measured"],
  ["behaviour", isMeasuredBehaviour, "a behaviour block {version: 1, ran: true, checks: [{id, status: pass|fail|warn|not-run|unsupported, detail}], \u2026} or {version: 1, ran: false, why} \u2014 behaviour/a11y not reported"],
  // how it was measured: a malformed one no longer matches an expectation that asks for dark mode or touch
  ["emulate", isEmulation, 'how the page was measured {colorScheme: "dark", mobile: true} \u2014 read as light, with a mouse'],
  // the visual diff (informational)
  ["visual", isMeasuredVisual, "a visual block {version: 1, ran: true, differingPct, shiftTolerantPct, regions: [\u2026], \u2026} or {version: 1, ran: false, why} \u2014 the visual diff not reported"]
];
function isMeasuredCore(x) {
  return isJsonObject(x) && optArrayOf(x.nodes, (n) => isJsonObject(n) && typeof n.nodeId === "string") && optArrayOf(x.components, anyObject) && optArrayOf(x.interactions, anyObject) && (x.artifacts === void 0 || Array.isArray(x.artifacts)) && optStr(x.mode) && optStr(x.expectationSha256);
}
function isVerifyMeasured(x) {
  return isMeasuredCore(x) && MEASURED_EXTRAS.every(([k, ok2]) => x[k] === void 0 || ok2(x[k])) && (x.nodes === void 0 || Array.isArray(x.nodes) && x.nodes.every((n) => !isJsonObject(n) || n.unmeasured === void 0 || isReasonMap(n.unmeasured)));
}
isVerifyMeasured.expected = "probe measurements: an object whose `nodes` (each {nodeId, styles}), `components`, `interactions` and `artifacts`, when present, are arrays";
function isEvidence(x) {
  return isJsonObject(x) && typeof x.nodeId === "string";
}
function isInteractionEvidenceList(x) {
  return Array.isArray(x) && x.every(isEvidence);
}
isInteractionEvidenceList.expected = "interaction evidence: a JSON array of {nodeId, trigger, ok, selector, selectorCount, detail}";
function isMeasuredComponentList(x) {
  return Array.isArray(x) && x.every((c) => isJsonObject(c) && optStr(c.setName) && optStr(c.name) && optStr(c.nodeId) && (c.present === void 0 || typeof c.present === "boolean"));
}
isMeasuredComponentList.expected = "component evidence: a JSON array of {setName|nodeId, present: true|false}";
function isVerifyReport(x) {
  return isJsonObject(x) && optStr(x.schema) && optStr(x.verdict) && optStr(x.screen) && optStr(x.nodeId) && optStr(x.headline) && (x.why === void 0 || isStringArray(x.why)) && (x.integrity === void 0 || isStringArray(x.integrity)) && optArrayOf(x.deltas, anyObject) && optObj(x.inputs);
}
isVerifyReport.expected = "a verify report (the verify-screen script's --compare output): an object with `verdict`, `why[]`, `deltas[]`, `inputs`";
var PLAN_ARRAYS = ["files", "tokens", "components", "hidden", "anchorsSuggested", "deviations", "allowedLiterals", "waivers", "descopes"];
var PLAN_OBJECTS = ["anchors", "verification", "counts"];
var PLAN_STRINGS = ["schema", "screen", "screenName", "nodeId", "route", "file", "exportedAt", "status"];
function planProblem(x) {
  if (!isJsonObject(x)) return "is not a plan (the file holds " + (Array.isArray(x) ? "an array" : x === null ? "null" : typeof x) + ", not an object)";
  for (const k of PLAN_ARRAYS) if (x[k] !== void 0 && !Array.isArray(x[k])) return `is not a valid plan: \`${k}\` must be an array`;
  for (const k of PLAN_OBJECTS) if (x[k] !== void 0 && !isJsonObject(x[k])) return `is not a valid plan: \`${k}\` must be an object`;
  for (const k of PLAN_STRINGS) if (x[k] !== void 0 && x[k] !== null && typeof x[k] !== "string") return `is not a valid plan: \`${k}\` must be a string`;
  if (x.files !== void 0 && !isStringArray(x.files)) return "is not a valid plan: `files` must be an array of paths (strings)";
  for (const k of ["tokens", "components", "allowedLiterals", "deviations", "hidden", "anchorsSuggested", "waivers", "descopes"]) {
    const list = x[k];
    if (Array.isArray(list) && !list.every(isJsonObject)) return `is not a valid plan: every \`${k}\` entry must be an object`;
  }
  if (Array.isArray(x.tokens) && !x.tokens.every((t) => isJsonObject(t) && (t.figmaName === null || optStr(t.figmaName)))) return "is not a valid plan: a `tokens` row's `figmaName` must be a string";
  if (Array.isArray(x.components) && !x.components.every((c) => isJsonObject(c) && typeof c.name === "string")) return "is not a valid plan: every `components` row needs its `name`";
  if (isJsonObject(x.anchors) && !Object.values(x.anchors).every(isJsonObject)) return "is not a valid plan: every `anchors` entry must be an object";
  if (x.auditGate !== void 0 && x.auditGate !== null && !isJsonObject(x.auditGate)) return "is not a valid plan: `auditGate` must be an object or null";
  if (x.target !== void 0 && x.target !== null && typeof x.target !== "string" && !isJsonObject(x.target)) return "is not a valid plan: `target` must be a profile name, an object or null";
  if (x.tagging !== void 0 && x.tagging !== null && !(isJsonObject(x.tagging) && (x.tagging.off === void 0 || typeof x.tagging.off === "boolean") && optStr(x.tagging.reason))) return 'is not a valid plan: `tagging` must be {"off": true, "reason": "\u2026"}';
  if (Array.isArray(x.tokens) && !x.tokens.every((t) => isJsonObject(t) && optStr(t.acknowledged))) return "is not a valid plan: a `tokens` row's `acknowledged` must be a string (the reason)";
  if (isJsonObject(x.verification) && x.verification.hook !== void 0 && !isJsonObject(x.verification.hook)) return "is not a valid plan: `verification.hook` must be an object";
  if (isJsonObject(x.verification) && x.verification.recorded !== void 0 && !isJsonObject(x.verification.recorded)) return "is not a valid plan: `verification.recorded` must be an object";
  for (const k of ["navigate", "interactions"]) if (x[k] !== void 0 && !Array.isArray(x[k])) return `is not a valid plan: \`${k}\` must be an array`;
  return null;
}
function isPlan(x) {
  return planProblem(x) === null;
}
isPlan.expected = "a plan (started by the plan-skeleton script): an object whose files/tokens/components/deviations are arrays of objects and whose anchors/verification are objects";
var recIsCount = (x) => typeof x === "number" && Number.isFinite(x);
var recIsStr = (v) => typeof v === "string";
var recNeed = (ok2) => ({ need: true, ok: ok2 });
var recOpt = (ok2) => ({ need: false, ok: ok2 });
var RECORD_COUNTS = Object.fromEntries(["high", "medium", "low", "accepted", "notMeasured", "inferred"].map((k) => [k, recNeed(recIsCount)]));
var RECORD_DELTA = { nodeId: recNeed(recIsStr), field: recNeed(recIsStr), severity: recNeed((v) => v === "high" || v === "medium"), expected: recOpt(() => true), actual: recOpt(() => true) };
var RECORD_A11Y = { tool: recNeed(recIsStr), violations: recNeed(recIsCount), warnings: recNeed(recIsCount), report: recNeed(recIsStr) };
var RECORD_FIELDS = {
  schema: recNeed((v) => v === PLAN_VERIFICATION_RECORD_SCHEMA),
  by: recNeed(recIsStr),
  at: recNeed(recIsStr),
  report: recNeed(recIsStr),
  reportSha256: recNeed(recIsStr),
  verdict: recNeed(recIsStr),
  headline: recNeed(recIsStr),
  behaviourHeadline: recOpt(recIsStr),
  counts: recNeed(isJsonObject),
  mode: recNeed((v) => v === "rendered" || v === "static-only"),
  reason: recOpt(recIsStr),
  renderer: recOpt(recIsStr),
  artifacts: recNeed(isStringArray),
  deltas: recNeed(Array.isArray),
  a11y: recOpt(isJsonObject)
};
var RECORD_KEYS = Object.keys(RECORD_FIELDS);
var reqStr = (v) => typeof v === "string" && v.trim() !== "";
function isPlanWaiver(x) {
  return isJsonObject(x) && reqStr(x.nodeId) && reqStr(x.field) && x.designed !== void 0 && x.built !== void 0 && reqStr(x.exportContentSha256) && reqStr(x.reason) && reqStr(x.decidedBy) && reqStr(x.decidedAt) && (x.tolerance === void 0 || typeof x.tolerance === "number" && x.tolerance >= 0) && optStr(x.cause);
}
isPlanWaiver.expected = "a plan waiver {nodeId, field, designed, built, exportContentSha256, reason, decidedBy, decidedAt, tolerance?, cause?}";
function isPlanDescope(x) {
  return isJsonObject(x) && reqStr(x.nodeId) && reqStr(x.trigger) && optStr(x.destinationId) && reqStr(x.exportContentSha256) && reqStr(x.reason) && reqStr(x.decidedBy) && reqStr(x.decidedAt);
}
isPlanDescope.expected = "a plan descope {nodeId, trigger, destinationId?, exportContentSha256, reason, decidedBy, decidedAt}";
function isStringRecord(x) {
  return isJsonObject(x) && Object.values(x).every((v) => typeof v === "string");
}
isStringRecord.expected = "an object of strings";

// bridge/src/design-system-layout.ts
var TOKENS = "tokens.json";
var COMPONENTS_LOCAL = "components.local.json";
var COMPONENTS_LIBRARY = "components.library.json";
var HYGIENE = "hygiene.json";
var MANIFEST = "design-system.json";
var STYLE_KIND_ROWS = {
  paint: { kind: "paint", file: "styles.paint.json", key: "stylesPaint" },
  text: { kind: "text", file: "styles.text.json", key: "stylesText" },
  effect: { kind: "effect", file: "styles.effect.json", key: "stylesEffect" },
  grid: { kind: "grid", file: "styles.grid.json", key: "stylesGrid" },
  animation: { kind: "animation", file: "styles.animation.json", key: "stylesAnimation" }
  // local custom animation styles
};
var STYLE_KINDS = Object.values(STYLE_KIND_ROWS);
var DESIGN_SYSTEM_FILE_NAMES = [TOKENS, ...STYLE_KINDS.map((row) => row.file), COMPONENTS_LOCAL, COMPONENTS_LIBRARY, HYGIENE, MANIFEST];

// design-to-code/cli-args.ts
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var shellArg = (a) => /^[\w@%+=:,./-]+$/.test(a) ? a : shellQuote(a);
var siblingScript = (name) => path.join(path.dirname(SELF), name + path.extname(SELF));
var scriptCmd = (name) => `${SCRIPT_RUNNER} ${shellQuote(siblingScript(name))}`;
function joinNegativeValues(argv, options) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i], next = argv[i + 1];
    if (tok === void 0) continue;
    if (tok === "--") {
      out.push(...argv.slice(i));
      break;
    }
    const name = tok.startsWith("--") ? tok.slice(2) : void 0;
    if (name !== void 0 && next !== void 0 && options[name]?.type === "string" && /^-\d/.test(next)) {
      out.push(`${tok}=${next}`);
      i++;
    } else out.push(tok);
  }
  return out;
}
function badShortWords(args, options) {
  const shorts = /* @__PURE__ */ new Map();
  for (const o of Object.values(options)) if (o.short) shorts.set(o.short, o.type);
  const bad = [];
  let takesNext = false;
  for (const a of args) {
    if (a === "--") break;
    if (takesNext) {
      takesNext = false;
      continue;
    }
    if (a.startsWith("--")) {
      takesNext = !a.includes("=") && options[a.slice(2)]?.type === "string";
      continue;
    }
    if (!/^-[^-]/.test(a)) continue;
    let ok2 = true;
    for (const [i, c] of [...a.slice(1)].entries()) {
      const type = shorts.get(c);
      if (type === void 0) {
        ok2 = false;
        break;
      }
      if (type === "string") {
        takesNext = i === a.length - 2;
        break;
      }
    }
    if (!ok2) bad.push(a);
  }
  return bad;
}
function cliParse(tool, argv, options, usage, exitCode, parse) {
  const args = joinNegativeValues(argv, options);
  const unknownFlags = () => {
    const { tokens } = parseArgs({ args, options, strict: false, allowPositionals: true, tokens: true });
    const long = tokens.flatMap((t) => t.kind === "option" && t.rawName.startsWith("--") && args[t.index]?.startsWith("--") && !(t.name in options) ? [{ name: t.rawName, at: t.index }] : []);
    const short = badShortWords(args, options);
    const hint = short.some((w) => w.length > 2) ? ' (a value starting with "-": put -- before it, or use --flag=value)' : "";
    const named = [...long, ...short.map((w) => ({ name: w, at: args.indexOf(w) }))].sort((a, b) => a.at - b.at).map((n) => n.name);
    return `${tool}: unknown flag ${[...new Set(named)].join(", ")}${hint}
${usage}`;
  };
  let failure;
  try {
    const parsed = parse(args);
    if (!badShortWords(args, options).length) return parsed;
    failure = unknownFlags();
  } catch (e) {
    const code = errCode(e);
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
      failure = unknownFlags();
    } else if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      const msg = e instanceof Error ? e.message : "";
      const names = /Option '([^']*)'/.exec(msg)?.[1]?.match(/--?[\w-]+/g) ?? [];
      const typed = names.find((n) => args.some((a) => a === n || a.startsWith(n + "="))) ?? names.at(-1);
      failure = `${tool}: ${typed ?? "an option"} ${/does not take an argument/.test(msg) ? "takes no value" : "needs a value"}
${usage}`;
    } else {
      failure = `${tool}: ${errMsg(e)}
${usage}`;
    }
  }
  console.error(failure);
  exitCli(exitCode);
}
function cliArity(tool, positionals, min, max, usage) {
  if (positionals.length < min) {
    console.error(usage);
    return false;
  }
  if (positionals.length > max) {
    console.error(`${tool}: unexpected argument ${positionals.slice(max).map((p) => p === "" ? '""' : p).join(", ")}
${usage}`);
    return false;
  }
  return true;
}
function cliOnce(tool, argv, options, usage) {
  const { tokens } = parseArgs({ args: joinNegativeValues(argv, options), options, strict: false, allowPositionals: true, tokens: true });
  const given = /* @__PURE__ */ new Map();
  for (const t of tokens) {
    const o = t.kind === "option" ? options[t.name] : void 0;
    if (t.kind !== "option" || !o || o.type !== "string" || o.multiple || t.value === void 0) continue;
    const list = given.get(t.name) ?? [];
    given.set(t.name, list);
    if (!list.includes(t.value)) list.push(t.value);
  }
  const twice = [...given].filter(([, values]) => values.length > 1);
  if (!twice.length) return true;
  console.error(twice.map(([name, values]) => `${tool}: --${name} takes one value, and it was given ${values.length}: ${values.join(", ")}`).join("\n") + `
${usage}`);
  return false;
}
function cliNoEmpty(tool, flags, usage, positionals = []) {
  const empty = Object.entries(flags).filter(([, v]) => v === "" || Array.isArray(v) && v.includes("")).map(([name]) => "--" + name);
  const blank = positionals.flatMap((p, i) => p === "" ? [i + 1] : []);
  if (!empty.length && !blank.length) return true;
  const lines = [
    ...empty.length ? [`${tool}: ${empty.join(", ")} ${empty.length > 1 ? "are" : "is"} "" (an unset variable?): give ${empty.length > 1 ? "each" : "it"} a value, or leave ${empty.length > 1 ? "them" : "it"} out`] : [],
    ...blank.length ? [`${tool}: argument ${blank.join(", ")} is "" (an unset variable?): give a file or folder there, or leave it out`] : []
  ];
  console.error(lines.join("\n") + `
${usage}`);
  return false;
}

// design-to-code/tokens.ts
import { parseArgs as parseArgs2 } from "node:util";

// design-to-code/slice-sources.ts
import path3 from "node:path";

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
var MERGED_VARIABLES_FILE = "variables.json";
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path2.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;
var CSS_MODES_NOTE = "/* Modes: set the attribute on any element. The base values and the aliases are said again below, for a section in another mode. */";

// design-to-code/slice-sources.ts
function sourcesOf(doc, docPath) {
  const out = /* @__PURE__ */ new Map();
  const add = (key, screen) => {
    if (typeof key !== "string" || !key || !screen) return;
    const list = out.get(key) || [];
    if (!list.includes(screen)) list.push(screen);
    out.set(key, list);
  };
  const base = docPath ? path3.dirname(docPath) : ".";
  for (const sl of doc && Array.isArray(doc._slices) ? doc._slices : []) {
    if (!sl) continue;
    let read = false;
    if (typeof sl.file === "string") {
      const slice = readJsonOrNull(path3.join(base, sl.file.replace(/\.json$/, ".vars.json")), isTokensDoc);
      if (slice) {
        for (const v of slice.variables || []) add(v.key, sl.screen);
        read = true;
      }
    }
    if (!read) for (const k of Array.isArray(sl.keys) ? sl.keys : []) add(k, sl.screen);
  }
  for (const c of doc && Array.isArray(doc._conflicts) ? doc._conflicts : []) {
    for (const vr of c && "variants" in c && c.variants || []) for (const sc of vr.screens || []) add(vr.key, sc);
  }
  if (!out.size && docPath && /\.vars\.json$/.test(docPath)) {
    for (const v of doc && doc.variables || []) add(v.key, path3.basename(docPath, ".vars.json"));
  }
  return out;
}

// bridge/src/hex-color.ts
function formatHex(c) {
  const to = (x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0");
  const a = Math.round(c.a * 255);
  return "#" + to(c.r) + to(c.g) + to(c.b) + (a < 255 ? to(a) : "");
}
function hslRgb(h, s, l) {
  const hue = (h % 360 + 360) % 360;
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 1e12) / 1e12;
  };
  return [f(0), f(8), f(4)];
}

// design-to-code/color.ts
var HEX = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
function normHex(v) {
  if (typeof v !== "string") return null;
  const g = HEX.exec(v.trim())?.[1];
  if (g === void 0) return null;
  const h = g.toLowerCase();
  return "#" + (h.length <= 4 ? h.split("").map((c) => c + c).join("") : h);
}
function colorKey(v) {
  const h = normHex(v);
  return h === null ? null : h.length === 7 ? h + "ff" : h;
}
function parseHex(v) {
  const k = colorKey(v);
  if (k === null) return null;
  const n = (i) => parseInt(k.slice(i, i + 2), 16);
  return { r: n(1), g: n(3), b: n(5), a: n(7) / 255 };
}
var NUM = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[+-]?\\d+)?";
var PCT = `${NUM}%`;
var CH = `${NUM}%?`;
var CH_OR_NONE = `(?:${CH}|none)`;
var legacy = (ch) => `\\(\\s*(${ch})\\s*,\\s*(${ch})\\s*,\\s*(${ch})\\s*(?:,\\s*(${CH})\\s*)?\\)`;
var RGB_LEGACY = new RegExp(`^rgba?(?:${legacy(PCT)}|${legacy(NUM)})$`);
var RGB_MODERN = new RegExp(`^rgba?\\(\\s*(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var HUE = `${NUM}(?:deg|grad|rad|turn)?`;
var HSL_LEGACY = new RegExp(`^hsla?\\(\\s*(${HUE})\\s*,\\s*(${PCT})\\s*,\\s*(${PCT})\\s*(?:,\\s*(${CH})\\s*)?\\)$`);
var HSL_MODERN = new RegExp(`^hsla?\\(\\s*(${HUE}|none)\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var ok = (name, third) => new RegExp(`^${name}\\(\\s*(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s+(${third})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var OKLAB = ok("oklab", CH_OR_NONE);
var OKLCH = ok("oklch", `${HUE}|none`);
var SRGB = new RegExp(`^color\\(\\s*srgb\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s+(${CH_OR_NONE})\\s*(?:/\\s*(${CH_OR_NONE})\\s*)?\\)$`);
var comp = (x, pct) => x === void 0 || x === "none" ? 0 : x.endsWith("%") ? Number(x.slice(0, -1)) / 100 * pct : Number(x);
var clamp = (n, hi) => Math.min(hi, Math.max(0, n));
var alphaOf = (x) => x === void 0 ? 1 : clamp(comp(x, 1), 1);
var DEGREES = [["deg", 1], ["grad", 0.9], ["rad", 180 / Math.PI], ["turn", 360]];
var degreesOf = (x) => {
  const unit = DEGREES.find(([u]) => x?.endsWith(u));
  return x !== void 0 && unit ? Number(x.slice(0, -unit[0].length)) * unit[1] : comp(x, 1);
};
function parseCssColor(v) {
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase();
  if (t === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (t.startsWith("#")) return parseHex(t);
  const leg = RGB_LEGACY.exec(t);
  const rgb = leg ? leg[1] !== void 0 ? leg.slice(1, 5) : leg.slice(5, 9) : RGB_MODERN.exec(t)?.slice(1, 5);
  if (rgb) {
    const ch = (x) => clamp(comp(x, 255), 255);
    const c = { r: ch(rgb[0]), g: ch(rgb[1]), b: ch(rgb[2]), a: alphaOf(rgb[3]) };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  const hsl = HSL_LEGACY.exec(t) ?? HSL_MODERN.exec(t);
  if (hsl) {
    const sl = (x) => clamp(comp(x, 100), 100) / 100;
    const [r, g, b] = hslRgb(degreesOf(hsl[1]), sl(hsl[2]), sl(hsl[3]));
    const c = { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255), a: alphaOf(hsl[4]) };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  const lab = OKLAB.exec(t), okv = lab ?? OKLCH.exec(t);
  if (okv) {
    const L = clamp(comp(okv[1], 1), 1);
    let a, b;
    if (lab) {
      a = comp(okv[2], 0.4);
      b = comp(okv[3], 0.4);
    } else {
      const C = Math.max(0, comp(okv[2], 0.4)), h = degreesOf(okv[3]) * Math.PI / 180;
      a = C * Math.cos(h);
      b = C * Math.sin(h);
    }
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s3 = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const enc = (c2) => Math.round(255 * clamp(c2 <= 31308e-7 ? 12.92 * c2 : 1.055 * c2 ** (1 / 2.4) - 0.055, 1));
    const c = {
      r: enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s3),
      g: enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s3),
      b: enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s3),
      a: alphaOf(okv[4])
    };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  const srgb = SRGB.exec(t);
  if (srgb) {
    const ch = (x) => Math.round(clamp(comp(x, 1) * 255, 255));
    const c = { r: ch(srgb[1]), g: ch(srgb[2]), b: ch(srgb[3]), a: alphaOf(srgb[4]) };
    return Number.isFinite(c.r + c.g + c.b + c.a) ? c : null;
  }
  return null;
}
function clampOpacityPct(n) {
  return Math.min(100, Math.max(0, n));
}
function composeAlpha(alpha, opacityPct) {
  return alpha * (clampOpacityPct(opacityPct) / 100);
}

// design-to-code/tokens-core.ts
var segsCache = /* @__PURE__ */ new Map();
function segs(name) {
  const key = String(name || "");
  let v = segsCache.get(key);
  if (v === void 0) {
    v = key.split("/").map((s) => s.trim().replace(/[.{}$]/g, "").replace(/\s+/g, "-")).filter(Boolean);
    segsCache.set(key, v);
  }
  return v;
}
var COMMENT_CONTROLS = /\r\n|[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
var commentText = (s) => String(s).replace(COMMENT_CONTROLS, " ").replace(/\*\//g, "* /");

// design-to-code/variable-class.ts
function narrowedScopes(v) {
  const scopes = v.scopes || [];
  return scopes.length && !scopes.every((s) => s === "ALL_SCOPES") ? scopes : null;
}
var qualifiedName = (v) => (v.collection ?? "") + "/" + v.name;
var UNITLESS_SCOPES = /* @__PURE__ */ new Set(["OPACITY", "COLOR_OPACITY", "FONT_WEIGHT"]);
var UNITLESS_NAME_SEGMENTS = /* @__PURE__ */ new Set(["opacity", "fontweight"]);
function unitlessName(name) {
  return segs(name).some((seg) => UNITLESS_NAME_SEGMENTS.has(seg.replace(/[-_ ]/g, "").toLowerCase()));
}
function scopesSayUnitless(scopes) {
  return !!scopes.length && scopes.every((s) => UNITLESS_SCOPES.has(s));
}
function unitDecision(variable, opts) {
  if (opts && opts.unitless && opts.unitless.has && opts.unitless.has(variable.name)) return "override";
  const scopes = variable.scopes || [];
  if (scopesSayUnitless(scopes)) return "scopes";
  if (!narrowedScopes(variable) && unitlessName(variable.name)) return "name";
  return "px";
}
var PERCENT_SCOPES = /* @__PURE__ */ new Set(["OPACITY", "COLOR_OPACITY"]);
function lengthClass(v) {
  const scopes = narrowedScopes(v);
  if (scopes) return scopes.includes("CORNER_RADIUS") ? "radius" : scopes.includes("FONT_SIZE") ? "fontSize" : "length";
  if (/radius|corner|rounded/i.test(v.name)) return "radius";
  if (/font.?size|text.?size|type.?size/i.test(qualifiedName(v))) return "fontSize";
  return "length";
}
function classifyVariable(v, opts) {
  switch (v.type) {
    case "COLOR":
      return "color";
    case "BOOLEAN":
      return "bool";
    case "STRING": {
      const scopes = narrowedScopes(v);
      const font = scopes ? scopes.includes("FONT_FAMILY") : /font.?family|typeface/i.test(qualifiedName(v));
      return font ? "fontFamily" : "string";
    }
    case "FLOAT": {
      const unit = unitDecision(v, opts);
      if (unit === "px") return lengthClass(v);
      return unit === "scopes" && (v.scopes || []).every((s) => PERCENT_SCOPES.has(s)) ? "percent" : "number";
    }
    // a type this file's Variable does not know (a newer export) has no emitter either
    case "EASING":
    case "TIMING":
    default:
      return null;
  }
}
var isLengthClass = (c) => c === "length" || c === "radius" || c === "fontSize";
var SENTINEL_MIN = 1e4;
function mayBeRadius(v) {
  const scopes = narrowedScopes(v);
  if (scopes) return scopes.includes("CORNER_RADIUS");
  return /radius|corner|round/i.test(qualifiedName(v));
}
function isSentinel(v, raw) {
  if (!v || v.type !== "FLOAT" || isAlias(raw)) return false;
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(n) && Math.abs(n) >= SENTINEL_MIN && mayBeRadius(v);
}

// bridge/src/mode-names.ts
var sharedCollectionName = (name, key) => name + " (" + key + ")";
function modeFor(modes, name, key) {
  if (!modes) return void 0;
  const own2 = key === void 0 ? void 0 : modes[sharedCollectionName(name, key)];
  return own2 !== void 0 ? own2 : modes[name];
}

// design-to-code/map-util.ts
function getOrInit(m, k, init) {
  const have = m.get(k);
  if (have !== void 0) return have;
  const made = init();
  m.set(k, made);
  return made;
}

// design-to-code/token-naming.ts
var KEY_TAG_LEN = 8;
var keyTag = (key) => typeof key === "string" && key ? key.slice(0, KEY_TAG_LEN).toLowerCase() : null;
var SUFFIX_SEP = { css: "-", native: "_" };
var disambiguated = (id, suffix, target) => id + SUFFIX_SEP[target] + suffix;
var CSS_IDENT = "\\u{c0}-\\u{d6}\\u{d8}-\\u{f6}\\u{f8}-\\u{37d}\\u{37f}-\\u{1fff}\\u{2070}-\\u{218f}\\u{2c00}-\\u{2fef}\\u{3001}-\\u{d7ff}\\u{f900}-\\u{fdcf}\\u{fdf0}-\\u{fffd}\\u{10000}-\\u{10ffff}";
var LETTER = `(?![\\p{Extended_Pictographic}\\p{Default_Ignorable_Code_Point}])(?=[${CSS_IDENT}])[\\p{L}\\p{N}]`;
var MARK = `(?!\\p{Default_Ignorable_Code_Point})(?=[${CSS_IDENT}])[\\p{Mn}\\p{Mc}]`;
var UNITS = new RegExp(`((?:[A-Za-z0-9]|${LETTER})(?:${MARK})*(?:[\\u200c\\u200d](?=${LETTER}))?)|[\\s\\S]`, "gu");
var HAS_LETTER = new RegExp(`[A-Za-z0-9]|${LETTER}`, "u");
var isAscii = (s) => /^[\x00-\x7f]*$/.test(s);
var composed = (s) => s.replace(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu, (w) => w.normalize("NFC"));
var unitsCache = /* @__PURE__ */ new Map();
function unitsOf(name) {
  let v = unitsCache.get(name);
  if (v === void 0) unitsCache.set(name, v = [...composed(name).matchAll(UNITS)].map((m) => ({ text: m[0], letter: m[1] !== void 0 })));
  return v;
}
var codePoints = (s) => [...s].map((c) => (c.codePointAt(0) ?? 0).toString(16).padStart(4, "0")).join("");
var LATIN = new Map(Object.entries({
  \u00DF: "ss",
  \u00E6: "ae",
  \u0153: "oe",
  \u00F8: "o",
  \u0142: "l",
  \u0111: "d",
  \u00F0: "d",
  \u00FE: "th",
  \u0131: "i",
  \u014B: "ng",
  \u0127: "h",
  \u0167: "t",
  \u0259: "e",
  "\u02BB": "",
  "\u02BC": "",
  "\xB7": "",
  \u0430: "a",
  \u0431: "b",
  \u0432: "v",
  \u0433: "g",
  \u0434: "d",
  \u0435: "e",
  \u0451: "yo",
  \u0436: "zh",
  \u0437: "z",
  \u0438: "i",
  \u0439: "y",
  \u043A: "k",
  \u043B: "l",
  \u043C: "m",
  \u043D: "n",
  \u043E: "o",
  \u043F: "p",
  \u0440: "r",
  \u0441: "s",
  \u0442: "t",
  \u0443: "u",
  \u0444: "f",
  \u0445: "kh",
  \u0446: "ts",
  \u0447: "ch",
  \u0448: "sh",
  \u0449: "shch",
  \u044A: "",
  \u044B: "y",
  \u044C: "",
  \u044D: "e",
  \u044E: "yu",
  \u044F: "ya",
  \u0456: "i",
  \u0457: "yi",
  \u0454: "ye",
  \u0491: "g",
  \u045E: "u",
  \u0452: "dj",
  \u0458: "j",
  \u0459: "lj",
  \u045A: "nj",
  \u045B: "c",
  \u045F: "dz",
  \u0455: "dz",
  \u04D9: "a",
  \u0493: "g",
  \u049B: "q",
  \u04A3: "ng",
  \u04E9: "o",
  \u04B1: "u",
  \u04AF: "u",
  \u04BB: "h"
}));
function digitValue(c) {
  const at = c.codePointAt(0) ?? 0;
  let n = 0;
  while (/^\p{Nd}$/u.test(String.fromCodePoint(at - n - 1))) n++;
  return n % 10;
}
function latinOf(letter) {
  const lower = letter.toLowerCase(), known = LATIN.get(lower);
  if (known !== void 0) return known;
  let out = "";
  for (const c of lower.normalize("NFKD").replace(/\p{M}+/gu, "")) {
    const latin = /^[a-z0-9]$/.test(c) ? c : LATIN.get(c) ?? (/^\p{Nd}$/u.test(c) ? String(digitValue(c)) : null);
    if (latin === null) return null;
    out += latin;
  }
  return out;
}
function asciiPieces(name, bare = !HAS_LETTER.test(name), codeAll = false) {
  if (isAscii(name) || asciiNamesOnly) return [{ text: name, coded: false }];
  const units = unitsOf(name);
  const out = [];
  const add = (text, coded) => {
    const last = out.at(-1);
    if (last?.coded === coded) last.text += text;
    else out.push({ text: coded ? "u" + text : text, coded });
  };
  const isUpper = (u) => u?.letter ? u.text !== u.text.toLowerCase() : void 0;
  units.forEach((u, i) => {
    if (isAscii(u.text)) {
      add(u.text, false);
      return;
    }
    const latin = u.letter && !codeAll ? latinOf(u.text) : null;
    if (latin === null) {
      if (u.letter || bare) add(codePoints(u.text), true);
      else add("-", false);
      return;
    }
    add(!isUpper(u) ? latin : latin.length < 2 || (isUpper(units[i + 1]) ?? isUpper(units[i - 1])) ? latin.toUpperCase() : latin.charAt(0).toUpperCase() + latin.slice(1), false);
  });
  return codeAll || !HAS_LETTER.test(name) || out.some((p) => /[A-Za-z0-9]/.test(p.text)) ? out : asciiPieces(name, bare, true);
}
var asciiFold = (name) => asciiPieces(name).map((p) => p.coded ? `-${p.text}-` : p.text).join("");
var isCoded = (name) => asciiPieces(segs(name).join("-")).some((p) => p.coded);
var hasLetter = (name) => HAS_LETTER.test(name);
var isRespelled = (name) => !isAscii(name) && (!HAS_LETTER.test(name) || unitsOf(name).some((u) => u.letter && !isAscii(u.text)));
function respelledNote(file, names, why) {
  return `${file} spells ${names.length} token name(s) in ASCII, ${why}: ${names.slice(0, 4).map((n) => `'${n.name}' is ${n.id}`).join(", ")}${names.length > 4 ? `, \u2026 +${names.length - 4} more` : ""}`;
}
var asciiNamesOnly = false;
function withNamesBefore(run) {
  const was = asciiNamesOnly;
  asciiNamesOnly = true;
  try {
    return run();
  } finally {
    asciiNamesOnly = was;
  }
}
var varNameCache = /* @__PURE__ */ new Map();
function cssVarName(tokenName) {
  const key = String(tokenName || "");
  if (asciiNamesOnly) return "--" + segs(key).join("-").replace(/[^A-Za-z0-9-]/g, "-");
  let v = varNameCache.get(key);
  if (v === void 0) varNameCache.set(key, v = "--" + cssNamePart(segs(key).join("-")));
  return v;
}
function cssNamePart(name) {
  if (isAscii(name)) return name.replace(/[^A-Za-z0-9-]/g, "-");
  if (!HAS_LETTER.test(name)) return asciiPieces(name).map((p) => p.coded ? p.text : p.text.replace(/[^A-Za-z0-9-]/g, "-")).join("");
  return unitsOf(name).map((u) => u.letter || u.text === "-" ? u.text : "-".repeat(u.text.length)).join("");
}
var TW_NAMESPACE = { color: "color", dimension: "spacing", radius: "radius", fontSize: "text", fontFamily: "font" };
var TW_PREFIX = "figma-";
function twSlug(name) {
  const slug = asciiFold(segs(name).join("-")).replace(/[^A-Za-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  return slug || "token";
}
var tailwindVarName = (tokenName, kind) => "--" + (kind ? TW_NAMESPACE[kind] + "-" : "") + TW_PREFIX + twSlug(tokenName);
var styleStem = (styleName, file) => file === "tokens.css" ? cssVarName(styleName).slice(2) : twSlug(styleName);
var styleStemExact = (styleName, file) => file === "tokens.css" ? cssVarName(styleName) === "--" + segs(styleName).join("-") : /^[A-Za-z0-9-]+$/.test(segs(styleName).join("-"));
var cssStyleVarName = (ns, stem, part) => `--${ns}-${stem}${part ? "-" + part : ""}`;
var tailwindStyleVarName = (ns, stem, part) => `--${ns}-${TW_PREFIX}${stem}${part ? "--" + part : ""}`;
var TW_CLASSES = [
  ["--color-", ["text-", "shadow-"]],
  ["--text-", ["text-"]],
  ["--font-", ["font-"]],
  ["--shadow-", ["shadow-"]],
  ["--backdrop-blur-", ["backdrop-blur-"]],
  ["--blur-", ["blur-", "backdrop-blur-"]]
];
function tailwindClasses(prop) {
  const row = TW_CLASSES.find(([prefix]) => prop.startsWith(prefix));
  if (!row) return [];
  const name = prop.slice(row[0].length);
  return name.includes("--") ? [] : row[1].map((c) => c + name);
}
var RESERVED = new Set("default,class,object,in,is,as,do,if,else,for,while,return,var,val,let,func,fun,import,package,switch,case,break,continue,true,false,null,nil,self,super,this,new,static,final,const,enum,struct,extension,protocol,init,internal,public,private,open,operator,typealias,interface,when,try,catch,throw,void,with,get,set,dynamic,external,factory,mixin,part,required,show,hide,on,type,function,delete,export,yield,await,async,inout,repeat,guard,defer,where,any,some,lerp,copyWith,hashCode,toString,description,typeof,assert,extends,finally,rethrow,runtimeType,noSuchMethod,double,bool,lerpDouble,associatedtype,deinit,fallthrough,fileprivate,precedencegroup,rethrows,subscript,throws".split(","));
var words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
function nativeIdentifier(parts, suffix = []) {
  const bare = !HAS_LETTER.test(parts.join(""));
  const w = [...parts.flatMap((p) => asciiPieces(p, bare)), ...suffix.map((text) => ({ text, coded: false }))].flatMap((p) => p.coded ? [p] : words(p.text).map((text) => ({ text, coded: false })));
  let id = w.map(({ text: x }, i) => i === 0 ? x.charAt(0).toLowerCase() + x.slice(1) : (w[i - 1]?.coded && /^[0-9]/.test(x) ? "_" : "") + x.charAt(0).toUpperCase() + x.slice(1)).join("");
  if (!id) id = "token";
  if (/^[0-9]/.test(id)) id = "n" + id;
  if (RESERVED.has(id)) id += "Token";
  return id;
}
var CATEGORY_PREFIXES = [.../* @__PURE__ */ new Set([
  ...Object.values(TW_NAMESPACE),
  "colors",
  "space",
  "rounded",
  "font-size",
  "font-weight",
  "leading",
  "tracking",
  "shadow",
  "bg",
  "border",
  "fill",
  "stroke",
  "ring",
  "outline",
  "gap",
  "gap-x",
  "gap-y",
  "p",
  "px",
  "py",
  "pt",
  "pr",
  "pb",
  "pl",
  "m",
  "mx",
  "my",
  "mt",
  "mr",
  "mb",
  "ml",
  "w",
  "h",
  "size",
  "inset",
  "top",
  "left",
  "right",
  "bottom"
])].sort((a, b) => b.length - a.length);
var CATEGORY = new RegExp(`^(${CATEGORY_PREFIXES.join("|")})-`);
var KEY_TAG = new RegExp(`[${Object.values(SUFFIX_SEP).join("")}][0-9a-f]{${KEY_TAG_LEN}}$`);
var NAME_CHAR = String.raw`[\w\u0080-\uffff-]`;
var CUSTOM_PROPERTY = `--${NAME_CHAR}+`;
var VAR_WITH_FALLBACK = new RegExp(String.raw`var\(\s*(${CUSTOM_PROPERTY})\s*,[^)]*\)`, "g");
var VAR_CALL = new RegExp(String.raw`^var\((${CUSTOM_PROPERTY})\)$`);
var V4_PROPERTY = new RegExp(String.raw`^[a-z-]+-\((${CUSTOM_PROPERTY})\)$`);

// design-to-code/variable-resolve.ts
function extensionOverrides(v) {
  const out = [];
  for (const extension of v.extensions || []) {
    for (const mode of extension.overrides || []) {
      const value = (extension.values || {})[mode];
      if (value !== void 0) out.push({ extension, mode, value });
    }
  }
  return out;
}
function extensionRow(v, e) {
  return { name: v.name, type: v.type, tier: v.tier, collection: e.collection, values: e.values, ...e.collectionKey ? { collectionKey: e.collectionKey } : {}, ...v.key ? { key: v.key } : {} };
}
function brandsOf(source) {
  const byName = /* @__PURE__ */ new Map();
  const at = (name) => {
    const b = byName.get(name) ?? { declared: /* @__PURE__ */ new Set(), keylessCollections: 0, viewed: /* @__PURE__ */ new Set(), keylessView: false };
    byName.set(name, b);
    return b;
  };
  for (const c of source?.collections || []) {
    if (!c || c.extended !== true) continue;
    if (c.key) at(c.name).declared.add(c.key);
    else at(c.name).keylessCollections++;
  }
  for (const v of source?.variables || []) for (const e of v?.extensions || []) {
    if (e.collectionKey) at(e.collection).viewed.add(e.collectionKey);
    else at(e.collection).keylessView = true;
  }
  const keysOf = (b) => [.../* @__PURE__ */ new Set([...b.declared, ...b.viewed])].sort();
  const undeclaredOf = (b) => [...b.viewed].filter((k) => !b.declared.has(k)).sort();
  const isShared = (b) => !!b && keysOf(b).length + Math.max(0, b.keylessCollections - undeclaredOf(b).length) > 1;
  const label = (name, key) => {
    if (!key || !isShared(byName.get(name))) return name;
    let l = sharedCollectionName(name, key);
    while (byName.has(l)) l += "'";
    return l;
  };
  return {
    label,
    tag(name, key) {
      const b = byName.get(name);
      if (!key || !isShared(b)) return void 0;
      let n = KEY_TAG_LEN;
      while (n < key.length && keysOf(b).some((k) => k !== key && k.slice(0, n).toLowerCase() === key.slice(0, n).toLowerCase())) n++;
      return key.slice(0, n).toLowerCase();
    },
    owns(c, e) {
      if (e.collection !== c.name) return false;
      const b = byName.get(c.name);
      if (!isShared(b)) return true;
      return c.key ? e.collectionKey === c.key : !e.collectionKey || !b.declared.has(e.collectionKey);
    },
    listed(e) {
      const b = byName.get(e.collection);
      return !isShared(b) || !e.collectionKey || b.keylessCollections > 0 || b.declared.has(e.collectionKey) || !b.declared.size;
    },
    clashes: [...byName].flatMap(([name, b]) => isShared(b) ? [{
      name,
      labels: keysOf(b).map((k) => label(name, k)),
      keyless: b.keylessCollections > 0 || b.keylessView,
      undeclared: b.keylessCollections ? [] : undeclaredOf(b).map((k) => label(name, k))
    }] : [])
  };
}
function extensionValue(v, req) {
  for (const e of v.extensions || []) {
    const want = req.brand ? req.brand(e) ? req.mode : void 0 : modeFor(req.byCollection, e.collection, e.collectionKey);
    if (want === void 0) continue;
    const values = e.values || {};
    const lower = want.toLowerCase();
    const mode = values[want] !== void 0 ? want : Object.keys(values).find((m) => m.toLowerCase() === lower);
    const raw = mode === void 0 ? void 0 : values[mode];
    if (mode !== void 0 && raw !== void 0) return { mode, raw };
  }
  return void 0;
}
var cmpStr = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var definedModes = (v) => {
  const vals = v.values || {};
  return Object.keys(vals).filter((m) => vals[m] !== void 0);
};
var sameVariable = (a, b) => a === b || !!a.key && a.key === b.key;
var sameCollection = (a, b) => a.collectionKey && b.collectionKey ? a.collectionKey === b.collectionKey : a.collection !== void 0 && a.collection === b.collection;
function defaultAmong(v, modes, collections) {
  const hasDefault = (c) => c.default !== void 0 && modes.includes(c.default);
  const byKey = v.collectionKey ? collections.find((c) => c.key === v.collectionKey && hasDefault(c)) : void 0;
  return (byKey ?? (v.collection === void 0 ? void 0 : collections.find((c) => c.name === v.collection && hasDefault(c))))?.default;
}
function defaultModeName(v, collections) {
  const modes = definedModes(v);
  return defaultAmong(v, modes, collections || []) ?? modes[0];
}
function baseValue(v, collections, def) {
  const m = def !== void 0 && (v.values || {})[def] !== void 0 ? def : defaultModeName(v, collections);
  return m === void 0 ? void 0 : (v.values || {})[m];
}
var isLegacyRgba = (x) => !!x && typeof x === "object" && "r" in x && "g" in x && "b" in x && typeof x.r === "number" && typeof x.g === "number" && typeof x.b === "number";
function readColour(raw) {
  if (typeof raw === "string") return parseHex(raw);
  if (!isLegacyRgba(raw)) return null;
  const a = raw.a === void 0 ? 1 : Number(raw.a);
  return { r: raw.r * 255, g: raw.g * 255, b: raw.b * 255, a: Number.isNaN(a) ? 1 : a };
}
var readNumber = (raw) => {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && NUMERIC_TEXT.test(raw) ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
};
var isSourceList = (x) => Array.isArray(x);
var colourOf = (r) => r.fold ?? readColour(r.value);
function variableResolver(input) {
  const sources = isSourceList(input) ? input : [input];
  const byName = /* @__PURE__ */ new Map();
  const collections = [];
  let order = 0;
  for (const [source, src] of sources.entries()) {
    for (const v of src && src.variables || []) {
      if (!v || typeof v.name !== "string") continue;
      const list = byName.get(v.name);
      const entry = { v, source, order: order++ };
      if (list) list.push(entry);
      else byName.set(v.name, [entry]);
    }
    for (const c of src && src.collections || []) if (c) collections.push(c);
  }
  const entries = (name, referrer) => (byName.get(name) || []).filter((e) => !referrer || !sameVariable(e.v, referrer));
  function target(name, referrer) {
    const cands = entries(name, referrer);
    if (cands.length <= 1) return cands[0]?.v ?? null;
    const own2 = (e) => referrer && sameCollection(e.v, referrer) ? 0 : 1;
    return cands.slice().sort((a, b) => own2(a) - own2(b) || a.source - b.source || cmpStr(a.v.key || "", b.v.key || "") || a.order - b.order)[0]?.v ?? null;
  }
  function modeOf(v, req = {}) {
    const modes = definedModes(v);
    const fromFrame = v.collection === void 0 ? void 0 : modeFor(req.byCollection, v.collection, v.collectionKey);
    for (const want of [fromFrame, req.mode]) {
      if (want === void 0) continue;
      if (modes.includes(want)) return want;
      const lower = want.toLowerCase();
      const ci = modes.find((m) => m.toLowerCase() === lower);
      if (ci !== void 0) return ci;
    }
    if (modes.length === 1) return modes[0];
    const fallback = req.fallback ?? "first";
    if (fallback === "none") return void 0;
    const def = defaultAmong(v, modes, collections);
    if (def !== void 0 || fallback === "default") return def;
    return modes[0];
  }
  function walk(v, req, seen) {
    const none = (mode2) => ({ value: void 0, variable: null, mode: mode2, via: [] });
    if (!v || seen.has(v)) return none();
    const ext = extensionValue(v, req);
    const mode = ext ? ext.mode : modeOf(v, req);
    if (mode === void 0) return none();
    const raw = ext ? ext.raw : (v.values || {})[mode];
    const next = new Set(seen).add(v);
    if (isAlias(raw)) {
      const r = walk(target(raw.aliasOf, v), req, next);
      return { ...r, mode, via: [raw.aliasOf, ...r.via] };
    }
    if (isComposed(raw)) {
      const c = composed2(v, raw.composed, req, next);
      return c ? { value: formatHex(c), variable: v, mode, via: [], fold: c } : none(mode);
    }
    if (raw === void 0 || !!raw && typeof raw === "object" && "composed" in raw) return none(mode);
    return { value: raw, variable: v, mode, via: [] };
  }
  function composed2(owner, half, req, seen) {
    const c = isAlias(half.color) ? colourOf(walk(target(half.color.aliasOf, owner), req, seen)) : readColour(half.color);
    const o = isAlias(half.opacity) ? readNumber(walk(target(half.opacity.aliasOf, owner), req, seen).value) : readNumber(half.opacity);
    return c && o !== null ? { ...c, a: composeAlpha(c.a, o) } : null;
  }
  function closure(v) {
    const vars = [];
    let complete = true;
    const done = /* @__PURE__ */ new Set();
    const path5 = /* @__PURE__ */ new Set();
    const visit = (x) => {
      if (path5.has(x)) {
        complete = false;
        return;
      }
      if (done.has(x)) return;
      vars.push(x);
      path5.add(x);
      for (const val of [...Object.values(x.values || {}), ...extensionOverrides(x).map((o) => o.value)]) {
        const names = isAlias(val) ? [val.aliasOf] : isComposed(val) ? [val.composed.color, val.composed.opacity].filter(isAlias).map((a) => a.aliasOf) : [];
        for (const n of names) {
          const t = target(n, x);
          if (t) visit(t);
          else complete = false;
        }
      }
      path5.delete(x);
      done.add(x);
    };
    visit(v);
    return { vars, complete };
  }
  return {
    candidates: (name, referrer) => entries(name, referrer).map((e) => e.v),
    target,
    modeOf,
    resolve: (v, req = {}) => {
      const { value, variable, mode, via } = walk(v, req, /* @__PURE__ */ new Set());
      return { value, variable, mode, via };
    },
    colour: (v, req = {}) => colourOf(walk(v, req, /* @__PURE__ */ new Set())),
    number: (v, req = {}) => readNumber(walk(v, req, /* @__PURE__ */ new Set()).value),
    closure
  };
}

// design-to-code/verify-shared.ts
var TOLERANCE = {
  fontSize: 0.5,
  // a browser rounds; a different token does not
  fontWeight: 0,
  // 500 vs 600 is a different style, never a rendering artifact
  lineHeight: 2,
  // normal/unitless line-heights and font-metric rounding genuinely differ
  letterSpacing: 0.2,
  radius: 0.5,
  padding: 1,
  gap: 1,
  // 1, not 2: a 2px box error is exactly a border put on the wrong side of the box — the filter button
  // measured 111.83×38 against 110×36, which an inclusive 2px tolerance would let through.
  size: 1,
  // Frame-relative x/y. Loose enough for sub-pixel layout and a glyph's side-bearing, tight enough that
  // a column 18.94px out of place or a bar 130px below the frame cannot hide.
  position: 2,
  opacity: 0.02,
  // a stroke's own tolerance, inclusive — a lost 1px border (1 → 0) is a delta; the padding tolerance (1) would let it pass
  stroke: 0.5,
  // a fixed/fill-width TEXT's INK width (renderBox.w) against a Range's width (the layout advance box,
  // side bearings included). Empirical: hand-written textBox.w − renderBox.w was −0.63..+2.41 px (p5..p95, n=157)
  // in the field runs. Known miss: heavy italics/overhang can exceed it.
  textInk: 3
};
function normColor(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase();
  const key = colorKey(s);
  if (key) return key.endsWith("00") ? "transparent" : key;
  const c = parseCssColor(s);
  if (c === null) return s;
  if (c.a === 0) return "transparent";
  return colorKey(formatHex(c)) ?? s;
}
var WEIGHTS = {
  thin: 100,
  extralight: 200,
  ultralight: 200,
  light: 300,
  normal: 400,
  regular: 400,
  book: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  ultrabold: 800,
  black: 900,
  heavy: 900
};
function normWeight(v) {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const s = String(v).trim();
  const NUMBER = /^\d+(?:\.\d+)?$/;
  if (NUMBER.test(s)) return Number(s);
  const upright = s.replace(/\b(?:italic|oblique)\b/gi, "").trim();
  if (NUMBER.test(upright) && Number(upright) >= 100 && Number(upright) <= 1e3) return Number(upright);
  const name = s.toLowerCase().replace(/[^a-z]/g, "");
  const key = name === "italic" || name === "oblique" ? "regular" : name.replace(/(italic|oblique)$/, "");
  return WEIGHTS[key] != null ? WEIGHTS[key] : null;
}
var cssWeight = (v) => typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 1e3 ? v : null;
function fontWeightOf(f) {
  return cssWeight(f.weightValue) ?? cssWeight(f.variationSettings ? f.variationSettings.wght : void 0) ?? cssWeight(normWeight(f.weight));
}
function normFamily(v) {
  if (v == null) return null;
  const s = String(v).trim();
  const q = s[0];
  if (q === '"' || q === "'") {
    let out = "";
    for (let i = 1; i < s.length; i++) {
      const c = s[i];
      if (c === "\\" && i + 1 < s.length) {
        out += s[++i];
        continue;
      }
      if (c === q) return out.trim().toLowerCase();
      out += c;
    }
    return out.trim().toLowerCase();
  }
  return (s.split(",")[0] ?? "").trim().toLowerCase();
}
var PAD_SIDES = ["top", "right", "bottom", "left"];
var BOX_RULES = ["leaf", "inline"];
var ASSET_IDENTITY = "asset identity";
var CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
var field = (key, label, tol, extra = {}) => ({ spec: key, label, measured: key, census: key, parse: tol !== null && !extra.parse ? "px" : "norm", compare: "field", tol, ...extra });
var PROPERTIES = [
  { key: "fontFamily", norm: normFamily, typography: true, applies: [], shapes: [field("fontFamily", "font-family", null)] },
  { key: "fontSize", unit: "px", high: true, typography: true, applies: [], shapes: [field("fontSize", "font-size", TOLERANCE.fontSize, { nonNegative: true, paints: true })] },
  { key: "fontWeight", norm: normWeight, high: true, typography: true, applies: [], shapes: [field("fontWeight", "font-weight", TOLERANCE.fontWeight, { parse: "norm" })] },
  { key: "lineHeight", unit: "px", typography: true, applies: [], shapes: [field("lineHeight", "line-height", TOLERANCE.lineHeight, { nonNegative: true })] },
  { key: "letterSpacing", unit: "px", typography: true, applies: [], shapes: [field("letterSpacing", "letter-spacing", TOLERANCE.letterSpacing)] },
  { key: "color", norm: normColor, high: true, colour: true, typography: true, applies: ["drawnState"], shapes: [field("color", "color", null, { paints: true })] },
  { key: "backgroundColor", norm: normColor, high: true, colour: true, applies: ["drawnState", "leaf"], shapes: [field("backgroundColor", "background", null, { paints: true })] },
  { key: "fill", norm: normColor, high: true, colour: true, pixels: true, applies: ["drawnState"], shapes: [field("fill", "fill (SVG paint)", null, { paints: true, doc: "an SVG's paint" })] },
  {
    key: "placeholderColor",
    norm: normColor,
    high: true,
    colour: true,
    optional: true,
    applies: ["drawnState"],
    shapes: [field("placeholderColor", "placeholder colour", null, {
      doc: "the ::placeholder colour",
      absentWhy: "a ::placeholder colour is not readable from getComputedStyle(el) \u2014 report placeholderColor to have it checked"
    })]
  },
  { key: "borderColor", norm: normColor, colour: true, applies: ["drawnState", "leaf"], shapes: [field("borderColor", "border-color", null, { paints: true })] },
  // one border width, or four sides (a divider with only a bottom stroke) — read off a border, or a ring (box-shadow/outline)
  { key: "border", unit: "px", applies: ["leaf"], shapes: [
    field("borderWidth", "border-width", TOLERANCE.stroke, { nonNegative: true, paints: true }),
    {
      spec: "borderWidths",
      label: "border-width",
      parts: PAD_SIDES,
      measured: "borderWidths",
      census: "borderWidths",
      parse: "sides",
      compare: "sides",
      tol: TOLERANCE.stroke,
      as: "px border widths [t,r,b,l]",
      noun: "a border width",
      doc: "[t,r,b,l] \u2014 a ring's sides when it draws the stroke",
      paints: true
    }
  ] },
  // one radius, or four unequal corners (a table header rounded only at the top) — both read off borderRadius
  { key: "radius", unit: "px", applies: [...BOX_RULES, "rowTag"], shapes: [
    field("borderRadius", "border-radius", TOLERANCE.radius, { parse: "corners", as: "a px radius", noun: "a radius", doc: "number | [tl,tr,br,bl]", paints: true }),
    {
      spec: "radiusCorners",
      label: "border-radius",
      parts: CORNERS,
      measured: "borderRadius",
      census: "borderRadius",
      parse: "corners",
      compare: "corners",
      tol: TOLERANCE.radius,
      as: "a px radius",
      noun: "a radius",
      paints: true
    }
  ] },
  { key: "gap", unit: "px", applies: ["leaf", "tableGap"], shapes: [field("gap", "gap", TOLERANCE.gap, { read: "gapVisual", nonNegative: true })] },
  { key: "width", unit: "px", box: true, applies: [...BOX_RULES, "textDiffers", "textBoxAbsent", "textOnContainer"], shapes: [
    field("width", "width (text ink)", TOLERANCE.textInk, { when: "textInk", read: "textBox", nonNegative: true }),
    field("width", "width", TOLERANCE.size, { read: "textBox", nonNegative: true })
  ] },
  { key: "height", unit: "px", box: true, applies: [...BOX_RULES, "textOnContainer", "textHeight"], shapes: [field("height", "height", TOLERANCE.size, { nonNegative: true })] },
  { key: "x", unit: "px", box: true, applies: [...BOX_RULES, "textDiffers", "textBoxAbsent", "textOnContainer"], shapes: [field("x", "x (frame-relative)", TOLERANCE.position, { read: "textBox" })] },
  { key: "y", unit: "px", box: true, applies: [...BOX_RULES, "textOnContainer"], shapes: [field("y", "y (frame-relative)", TOLERANCE.position)] },
  { key: "opacity", applies: ["revealed"], shapes: [field("opacity", "opacity", TOLERANCE.opacity, { nonNegative: true, paints: true })] },
  // a fixed-width TEXT's box in a parent that hugs its width: the width of the text's own element
  {
    key: "textBoxWidth",
    unit: "px",
    applies: ["boxOnContainer"],
    shapes: [{ spec: "boxWidth", label: "width (text box)", measured: "width", census: "width", parse: "px", compare: "textBox", tol: TOLERANCE.size, nonNegative: true }]
  },
  {
    key: "padding",
    unit: "px",
    applies: ["tableRow", ...BOX_RULES],
    shapes: [{ spec: "padding", label: "padding", measured: "padding", census: "padding", parse: "sides", compare: "padding", tol: TOLERANCE.padding, as: "px padding [t,r,b,l]", noun: "padding", doc: "[t,r,b,l]" }]
  },
  { key: "placeholderText", applies: [], shapes: [{
    spec: "placeholderText",
    label: "placeholder text",
    measured: "placeholderText",
    census: "placeholderText",
    parse: "string",
    compare: "placeholder",
    tol: null,
    doc: "el.placeholder",
    absentWhy: "this layer is an input placeholder: report el.placeholder as placeholderText (textContent of an empty input is '')",
    paints: true
  }] },
  { key: "text", applies: [], shapes: [{
    spec: "text",
    label: "text",
    measured: "text",
    census: "text",
    parse: "string",
    compare: "copy",
    tol: null,
    absent: "unlisted",
    nullWhy: "the probe reported text: null \u2014 an element with child elements still has text; report its textContent",
    paints: true
  }] },
  // the exported file this node draws: never a CSS property, so a probe that cannot say leaves it unverified, not unmeasured
  { key: "assetIdentity", optional: true, applies: [], shapes: [{
    spec: "assetIdentity",
    label: ASSET_IDENTITY,
    measured: "assetIdentity",
    census: "assetIdentity",
    parse: "string",
    compare: "asset",
    tol: null,
    doc: "{from, src?, id?, why?} \u2014 what draws the node and its content identity (content-hash.ts assetIdentity)",
    absentWhy: "the probe did not report which file this node draws (a native or hand-written measurement) \u2014 compare the asset by eye"
  }] }
];
var SHAPES = PROPERTIES.flatMap((p) => p.shapes.map((s) => ({ p, s })));
var isFieldKey = (k) => SHAPES.some(({ s }) => s.compare === "field" && s.spec === k);
var FIELDS = SHAPES.filter(({ s }) => s.compare === "field" && !s.when).flatMap(({ p, s }) => isFieldKey(s.spec) ? [{
  key: s.spec,
  tol: s.tol,
  ...p.norm ? { norm: p.norm } : {},
  label: s.label,
  ...p.unit ? { unit: p.unit } : {},
  ...p.high ? { high: true } : {},
  ...p.colour ? { colour: true } : {},
  ...p.box ? { box: true } : {},
  ...p.optional ? { optional: true } : {}
}] : []);
var STYLE_KEYS = [...FIELDS.map((f) => f.key), "borderWidths", "padding", "gapVisual", "text", "tag", "textBox", "placeholderText", "display", "assetIdentity"];
var STYLE_KEY_SHAPE = {
  ...Object.fromEntries(SHAPES.flatMap(({ s }) => s.doc ? [[s.measured, s.doc]] : [])),
  textBox: "{x,w} of a Range over the text",
  tag: "tagName, lower-case",
  display: "getComputedStyle(el).display"
};

// design-to-code/tokens-native.ts
var FULL = Object.freeze({ fullyRounded: true });
var PLATFORMS = {
  swiftui: { file: "DesignTokens.swift" },
  compose: { file: "DesignTokens.kt" },
  flutter: { file: "design_tokens.dart" },
  "react-native": { file: "designTokens.ts" }
};
var PROFILE_ALIASES = { "android-compose": "compose", ios: "swiftui", swift: "swiftui", android: "compose", rn: "react-native", dart: "flutter" };
var camel = nativeIdentifier;
var upperFirst = (id) => id.charAt(0).toUpperCase() + id.slice(1);
var pascal = (parts) => upperFirst(camel(parts));
var NATIVE_KIND = {
  color: "color",
  bool: "bool",
  string: "string",
  fontFamily: "string",
  fontSize: "fontSize",
  length: "dimension",
  radius: "dimension",
  percent: "number",
  number: "number"
};
var hasComposedKey = (x) => !!x && typeof x === "object" && "composed" in x;
var isNativeScalar = (x) => typeof x === "string" || typeof x === "number" || typeof x === "boolean";
function literal(vars, v, req) {
  const r = vars.resolve(v, req).value;
  return isNativeScalar(r) ? r : void 0;
}
function model(designSystem, warnings, opts) {
  const collections = designSystem && designSystem.collections || [];
  const vars = designSystem && designSystem.variables || [];
  const resolver = variableResolver(designSystem);
  const brands = brandsOf(designSystem);
  const typeNames = /* @__PURE__ */ new Set();
  const out = [], members = [];
  const emitted2 = /* @__PURE__ */ new Set();
  const twinTypes = [];
  for (const c of collections) {
    const brand = c.extended === true, brandTag = brand ? brands.tag(c.name, c.key) : void 0;
    const namesake = collections.some((o) => o.name === c.name && o.extended === true !== brand);
    const keyed = (v) => !!v.collectionKey && collections.some((o) => o.name === c.name && o.key === v.collectionKey);
    const named = (v) => v.collection === c.name && (!(namesake || brandTag) || (keyed(v) ? v.collectionKey === c.key : !brand || !namesake));
    const twins = brand ? [] : collections.filter((o) => o !== c && o.name === c.name && o.extended !== true);
    const own2 = (v) => named(v) && (!twins.length || (keyed(v) ? v.collectionKey === c.key : !v.collectionKey || !c.key || twins.every((o) => !!o.key)));
    const views = (e) => (brand || !namesake) && brands.owns(c, e);
    const viewed = (v) => (v.extensions || []).some(views);
    const mine = vars.filter((v) => own2(v) || viewed(v));
    const modesIn = (list) => (c.modes && c.modes.length ? c.modes : [...new Set(list.flatMap((v) => Object.keys(v.values || {})))]).map(String);
    const modeNames = modesIn(mine);
    const [firstModeName, ...otherModeNames] = modeNames;
    const byName = twins.length ? vars.filter((v) => named(v) || viewed(v)) : mine;
    if (!byName.length || !modesIn(byName).length) continue;
    const typeBase = pascal(brandTag ? [c.name, brandTag] : [c.name]);
    let type = `${typeBase}Tokens`;
    for (let n = 2; typeNames.has(type); n++) type = `${typeBase}Tokens${n}`;
    typeNames.add(type);
    if (twins.length) twinTypes.push({ name: c.name, type });
    if (!mine.length || firstModeName === void 0) continue;
    const ids = /* @__PURE__ */ new Set();
    const fields = [];
    const cands = [];
    for (const v of mine) {
      const cls = classifyVariable(v, opts);
      const kind = cls && NATIVE_KIND[cls];
      if (!segs(v.name).length) continue;
      if (!kind) {
        warnings.push(`${v.name}: skipped \u2014 a ${v.type} variable has no native token form (only COLOR, FLOAT, STRING and BOOLEAN are emitted)`);
        continue;
      }
      const pct = cls === "percent";
      const values = nullProto();
      let ok2 = true;
      for (const m of modeNames) {
        const req = { mode: m, brand: views };
        const r = literal(resolver, v, req);
        if (r === void 0 || kind === "color" && !normHex(r)) {
          ok2 = false;
          break;
        }
        if (pct) {
          const n = resolver.number(v, req);
          if (n === null) {
            ok2 = false;
            break;
          }
          const clamped = clampOpacityPct(n);
          if (clamped !== n) warnings.push(`${v.name} (mode ${m}): opacity ${n} is outside Figma's 0\u2013100 range; clamped to ${clamped} (as Figma does) and written as ${clamped / 100}`);
          values[m] = clamped / 100;
          continue;
        }
        values[m] = isSentinel(v, r) ? FULL : r;
      }
      if (!ok2 && Object.values(v.values || {}).some(hasComposedKey)) {
        warnings.push(`${v.name}: skipped \u2014 a composed colour (colour + separate opacity) whose colour or opacity could not be resolved inside this file has no native literal; tokens.dtcg.json carries it (colour reference in $value, opacity in $extensions["figma.com"].opacity)`);
        continue;
      }
      if (!ok2) {
        warnings.push(`${v.name}: skipped \u2014 its value could not be resolved inside this file (an alias to a library variable that was not exported?)`);
        continue;
      }
      cands.push({ v, kind, values, id: camel(segs(v.name)) });
    }
    const tag = (v) => keyTag(v.key);
    const label = (x) => `${x.v.name}${x.v.key ? ` (key ${tag(x.v)}\u2026)` : ""} = ${JSON.stringify(x.v.values || {})}`;
    const byId = /* @__PURE__ */ new Map();
    for (const x of cands) {
      const list = byId.get(x.id);
      if (list) list.push(x);
      else byId.set(x.id, [x]);
    }
    for (const [id, list] of byId) {
      const distinct = [list[0]];
      for (const x of list.slice(1)) if (!distinct.some((d) => JSON.stringify(d.values) === JSON.stringify(x.values))) distinct.push(x);
      if (list.length > distinct.length) warnings.push(`${list.map(label).join(" and ")}: identical in every mode, so "${id}" in ${type} is emitted once`);
      if (distinct.length === 1) {
        distinct[0].final = id;
        continue;
      }
      const sameName = distinct.every((x) => x.v.name === distinct[0].v.name);
      const lossless = distinct.filter((x) => /^[A-Za-z0-9 /_-]+$/.test(String(x.v.name)));
      const keeper = sameName ? null : lossless.length === 1 ? lossless[0] : distinct[0];
      const names = [];
      distinct.forEach((x, i) => {
        if (x === keeper) {
          x.final = id;
          ids.add(id);
          names.push(`${label(x)} \u2192 "${id}"`);
          return;
        }
        const t = tag(x.v);
        let next = t ? disambiguated(id, t, "native") : `${id}${i + 1}`;
        for (let n = 2; ids.has(next) || byId.has(next); n++) next = (t ? disambiguated(id, t, "native") : id) + n;
        ids.add(next);
        x.final = next;
        names.push(`${label(x)} \u2192 "${next}"`);
      });
      warnings.push(`${distinct.length} different variables fold onto "${id}" in ${type} and DIFFER \u2014 none is dropped: ${names.join("; ")}`);
    }
    for (const x of cands) {
      if (!x.final) continue;
      if (ids.has(x.final) && fields.some((f) => f.id === x.final)) continue;
      ids.add(x.final);
      fields.push({ id: x.final, kind: x.kind, source: x.v.name, values: x.values });
    }
    if (!fields.length) continue;
    const units = fields.reduce((n, f) => n + (f.kind === "color" || f.kind === "fontSize" ? 2 : 1), 0) + Math.ceil(fields.length / 32) + 2;
    if (modeNames.length > 1 && units > 255) warnings.push(`${c.name}: ${fields.length} tokens in one multi-mode collection need ${units} JVM parameter units (Color and TextUnit count double) \u2014 over the 255 limit, so the Compose data class will not compile; split the collection in Figma`);
    const modeIds = /* @__PURE__ */ new Set();
    const modeOf = (name) => {
      let id = camel([name]);
      if (ids.has(id)) id += "Mode";
      for (let n = 2, base = id; modeIds.has(id); n++) id = base + n;
      modeIds.add(id);
      return { name, id };
    };
    const modes = [modeOf(firstModeName), ...otherModeNames.map(modeOf)];
    const defMode = modes.find((m) => m.name === String(c.default)) ?? modes[0];
    if (!brand) emitted2.add(c.name);
    members.push(cands.map((x) => ({ figma: x.v.name, key: tag(x.v), id: x.final ?? (byId.get(x.id) ?? []).find((o) => o.final !== void 0 && JSON.stringify(o.values) === JSON.stringify(x.values))?.final ?? x.id })));
    out.push({ name: brands.label(c.name, brand ? c.key : void 0), type, modes, default: defMode.name, defaultId: defMode.id, fields });
  }
  return { cols: out, taken: /* @__PURE__ */ new Set([...out.map((c) => c.type), ...twinTypes.filter((u) => emitted2.has(u.name)).map((u) => u.type)]), members };
}
var finite = (x) => typeof x === "number" && Number.isFinite(x);
function lenOf(spec) {
  if (!spec || typeof spec !== "object" || !finite(spec.value)) return void 0;
  return spec.unit === "px" ? { px: spec.value } : spec.unit === "percent" ? { pct: spec.value } : void 0;
}
var lenPx = (l, size) => "px" in l ? l.px : size === void 0 ? null : size * l.pct / 100;
function uniqueIds(rows, keyOf, typeName, warnings, taken = /* @__PURE__ */ new Set()) {
  const first = /* @__PURE__ */ new Map();
  for (const r of rows) {
    if (!taken.has(r.id)) {
      taken.add(r.id);
      first.set(r.id, r);
      continue;
    }
    const was = r.id, t = keyTag(keyOf(r));
    const base = t ? disambiguated(was, t, "native") : was;
    let next = t ? base : `${was}2`;
    for (let n = 2; taken.has(next); n++) next = `${base}${n}`;
    taken.add(next);
    r.id = next;
    const other = first.get(was);
    warnings.push(`${other ? `"${other.source}" and ` : ""}"${r.source}" both spell "${was}" in ${typeName}: the later one is "${next}"`);
  }
  return rows;
}
function aliasTargets(x, out) {
  if (Array.isArray(x)) for (const y of x) aliasTargets(y, out);
  else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) {
    if (k === "aliasOf" && typeof y === "string") out.push(y);
    else aliasTargets(y, out);
  }
  return out;
}
function modeBoundNotes(ds, warnings, written = "the native value") {
  const byName = /* @__PURE__ */ new Map();
  for (const v of ds && ds.variables || []) {
    const l = byName.get(v.name);
    if (l) l.push(v);
    else byName.set(v.name, [v]);
  }
  const memo = /* @__PURE__ */ new Map();
  const varies = (v, seen = /* @__PURE__ */ new Set()) => {
    const known = memo.get(v);
    if (known !== void 0) return known;
    if (seen.has(v)) return false;
    seen.add(v);
    const values = [...Object.values(v.values || {}), ...(v.extensions || []).flatMap((e) => Object.values(e.values || {}))];
    const same = (x) => {
      if (typeof x !== "string") return x;
      const h = normHex(x);
      return h === null ? x : h.length === 9 && h.endsWith("ff") ? h.slice(0, 7) : h;
    };
    const r = new Set(values.map((x) => JSON.stringify(same(x)) ?? "")).size > 1 || aliasTargets(values, []).some((n) => (byName.get(n) || []).some((t) => varies(t, seen)));
    memo.set(v, r);
    return r;
  };
  return (label, tokens) => {
    if (!tokens || typeof tokens !== "object") return;
    const fields = [];
    for (const [field2, bound] of Object.entries(tokens)) {
      const themed = (Array.isArray(bound) ? bound : [bound]).map(String).filter((n) => (byName.get(n) || []).some((v) => varies(v)));
      if (themed.length) fields.push(`${field2} \u2192 ${themed.join(", ")}`);
    }
    if (fields.length) warnings.push(`${label}: bound to a variable whose value differs between modes (${fields.join("; ")}) \u2014 ${written} is the one mode Figma exported; a mode switch does not change it`);
  };
}
var APPLE_SYSTEM_FAMILY = /^\.?SF (Pro|Compact)( (Text|Display))?$/i;
var systemNote = (t) => t.family !== void 0 && APPLE_SYSTEM_FAMILY.test(t.family) ? ` \xB7 "${commentText(t.family)}" is the system font: no family` : "";
function textModel(styles, ds, typeName, warnings) {
  const bound = modeBoundNotes(ds, warnings);
  const rows = [];
  for (const s of styles || []) {
    if (!s || typeof s !== "object" || typeof s.name !== "string" || !segs(s.name).length) continue;
    const t = { id: camel(segs(s.name)), source: s.name, italic: false, extra: [] };
    if (typeof s.key === "string") t.key = s.key;
    if (typeof s.font === "string" && s.font.trim()) t.family = s.font;
    if (finite(s.size) && s.size > 0) t.size = s.size;
    else if (s.size !== void 0) warnings.push(`text style "${s.name}": font size ${JSON.stringify(s.size)} is not a positive number \u2014 left out`);
    if (typeof s.weight === "string" && s.weight.trim()) {
      const w = fontWeightOf({ weight: s.weight });
      if (w === null) warnings.push(`text style "${s.name}": font style "${s.weight}" names no weight this emitter can read \u2014 written without one (the platform's regular)`);
      else t.weight = w;
      t.italic = /italic|oblique/i.test(s.weight);
    }
    const lh = lenOf(s.lineHeight), ls = lenOf(s.letterSpacing);
    if (lh) t.lineHeight = lh;
    if (ls) t.letterSpacing = ls;
    if (typeof s.case === "string" && s.case) t.textCase = s.case;
    if (s.decoration === "underline" || s.decoration === "strikethrough") t.decoration = s.decoration;
    for (const [k, label] of [["leadingTrim", "leading trim"], ["paragraphSpacing", "paragraph spacing"], ["paragraphIndent", "paragraph indent"], ["listSpacing", "list spacing"], ["textWrap", "text wrap"]]) {
      const v = s[k];
      if (v !== void 0 && v !== null && v !== "") t.extra.push(`${label} ${String(v)}`);
    }
    bound(`text style "${s.name}"`, s.tokens);
    rows.push(t);
  }
  return uniqueIds(rows, (r) => r.key, typeName, warnings);
}
var EFFECT_SUFFIX = { drop: [], inner: ["Inner"], blur: ["Blur"], backgroundBlur: ["Background", "Blur"] };
function effectModel(styles, ds, typeName, warnings) {
  const bound = modeBoundNotes(ds, warnings);
  const rows = [];
  for (const s of styles || []) {
    if (!s || typeof s !== "object" || typeof s.name !== "string" || !segs(s.name).length) continue;
    const what = `effect style "${s.name}"`;
    const shadows = [];
    const blurs = {};
    for (const e of Array.isArray(s.effects) ? s.effects : []) {
      if (!e || typeof e !== "object") continue;
      if (e.type === "drop_shadow" || e.type === "inner_shadow") {
        const color = normHex(e.color);
        if (color === null) {
          warnings.push(`${what}: a ${e.type.replace("_", " ")} with no readable colour (${JSON.stringify(e.color)}) \u2014 left out`);
          continue;
        }
        if (e.blendMode) warnings.push(`${what}: a ${e.type.replace("_", " ")}'s blend mode "${e.blendMode}" has no native token form \u2014 written as a normal shadow`);
        const n = (x) => finite(x) ? x : 0;
        shadows.push({ color, x: n(e.offset && e.offset.x), y: n(e.offset && e.offset.y), radius: n(e.radius), spread: n(e.spread), inner: e.type === "inner_shadow" });
        bound(`${what} (a ${e.type.replace("_", " ")})`, e.tokens);
      } else if (e.type === "layer_blur" || e.type === "background_blur") {
        const slot = e.type === "layer_blur" ? "blur" : "backgroundBlur";
        const label = e.type === "layer_blur" ? "layer blur" : "background blur";
        if (e.blurType === "progressive") {
          warnings.push(`${what}: a progressive ${label} has no native token form (a uniform blur would not be it) \u2014 left out`);
          continue;
        }
        if (!finite(e.radius)) {
          warnings.push(`${what}: a ${label} with no radius \u2014 left out`);
          continue;
        }
        if (blurs[slot] !== void 0) {
          warnings.push(`${what}: a second ${label} \u2014 the first (${blurs[slot]}) is kept`);
          continue;
        }
        blurs[slot] = e.radius;
        bound(`${what} (a ${label})`, e.tokens);
      } else {
        warnings.push(`${what}: a ${String(e.type)} effect has no native token form \u2014 left out`);
      }
    }
    bound(what, s.tokens);
    const base = segs(s.name);
    const add = (row) => {
      rows.push(typeof s.key === "string" ? { ...row, key: s.key } : row);
    };
    const drop = shadows.filter((x) => !x.inner), inner = shadows.filter((x) => x.inner);
    if (drop.length) add({ id: camel(base, EFFECT_SUFFIX.drop), source: s.name, kind: "drop", shadows: drop });
    if (inner.length) add({ id: camel(base, EFFECT_SUFFIX.inner), source: s.name, kind: "inner", shadows: inner });
    if (blurs.blur !== void 0) add({ id: camel(base, EFFECT_SUFFIX.blur), source: s.name, kind: "blur", radius: blurs.blur });
    if (blurs.backgroundBlur !== void 0) add({ id: camel(base, EFFECT_SUFFIX.backgroundBlur), source: s.name, kind: "backgroundBlur", radius: blurs.backgroundBlur });
    if (!drop.length && !inner.length && blurs.blur === void 0 && blurs.backgroundBlur === void 0) warnings.push(`${what}: no shadow or blur a native file can hold \u2014 left out`);
  }
  return uniqueIds(rows, (r) => r.key, typeName, warnings);
}
var EFFECT_LABEL = { drop: "drop shadows", inner: "inner shadows", blur: "layer blur", backgroundBlur: "background blur" };
var M3_ROLES = [
  "primary",
  "onPrimary",
  "primaryContainer",
  "onPrimaryContainer",
  "inversePrimary",
  "secondary",
  "onSecondary",
  "secondaryContainer",
  "onSecondaryContainer",
  "tertiary",
  "onTertiary",
  "tertiaryContainer",
  "onTertiaryContainer",
  "background",
  "onBackground",
  "surface",
  "onSurface",
  "surfaceVariant",
  "onSurfaceVariant",
  "surfaceTint",
  "inverseSurface",
  "inverseOnSurface",
  "error",
  "onError",
  "errorContainer",
  "onErrorContainer",
  "outline",
  "outlineVariant",
  "scrim",
  "surfaceBright",
  "surfaceContainer",
  "surfaceContainerHigh",
  "surfaceContainerHighest",
  "surfaceContainerLow",
  "surfaceContainerLowest",
  "surfaceDim"
];
var M3_SINCE_1_2 = /* @__PURE__ */ new Set(["surfaceBright", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest", "surfaceContainerLow", "surfaceContainerLowest", "surfaceDim"]);
var M3_REQUIRED = ["primary", "onPrimary", "surface", "onSurface"];
var M3_FIXED = [
  "primaryFixed",
  "primaryFixedDim",
  "onPrimaryFixed",
  "onPrimaryFixedVariant",
  "secondaryFixed",
  "secondaryFixedDim",
  "onSecondaryFixed",
  "onSecondaryFixedVariant",
  "tertiaryFixed",
  "tertiaryFixedDim",
  "onTertiaryFixed",
  "onTertiaryFixedVariant"
];
var roleKey = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
var M3_BY_KEY = new Map(M3_ROLES.map((r) => [roleKey(r), r]));
var M3_FIXED_BY_KEY = new Map(M3_FIXED.map((r) => [roleKey(r), r]));
function m3Plan(cols, warnings) {
  const plans = [];
  for (const c of cols) {
    const schemes = c.modes.flatMap((m) => {
      const k = roleKey(m.name);
      return k === "light" ? [{ dark: false, mode: m }] : k === "dark" ? [{ dark: true, mode: m }] : [];
    });
    const hits = [];
    const fixed = [];
    for (const field2 of c.fields) {
      if (field2.kind !== "color") continue;
      const parts = segs(field2.source);
      const last = parts[parts.length - 1];
      if (last === void 0) continue;
      const role = M3_BY_KEY.get(roleKey(last));
      if (role !== void 0) hits.push({ role, field: field2, group: parts.slice(0, -1).join("/") });
      else if (M3_FIXED_BY_KEY.has(roleKey(last))) fixed.push(field2.source);
    }
    if (!hits.length) continue;
    const attempt = hits.some((h) => /^on[A-Z]/.test(h.role)) || M3_REQUIRED.every((r) => hits.some((h) => h.role === r));
    const why = (reason) => {
      if (attempt) warnings.push(`Material 3 colour scheme not written from collection "${c.name}": ${reason} \u2014 its colour names do not map cleanly onto Material 3's roles, and nothing is guessed`);
    };
    if (!schemes.length) {
      why(`no mode is named Light or Dark (${c.modes.map((m) => m.name).join(", ")})`);
      continue;
    }
    if (schemes.filter((x) => !x.dark).length > 1 || schemes.filter((x) => x.dark).length > 1) {
      why(`more than one mode is named Light or Dark (${schemes.map((x) => x.mode.name).join(", ")})`);
      continue;
    }
    const groups = [...new Set(hits.map((h) => h.group))];
    if (groups.length > 1) {
      why(`the role names sit under different groups (${groups.map((g) => g ? `"${g}/\u2026"` : "top level").join(", ")})`);
      continue;
    }
    const byRole = /* @__PURE__ */ new Map();
    for (const h of hits) {
      const l = byRole.get(h.role);
      if (l) l.push(h.field);
      else byRole.set(h.role, [h.field]);
    }
    const twice = [...byRole].filter(([, l]) => l.length > 1);
    if (twice.length) {
      why(`a role is spelled by more than one token (${twice.map(([r, l]) => `${r}: ${l.map((x) => x.source).join(" and ")}`).join("; ")})`);
      continue;
    }
    const missing = M3_REQUIRED.filter((r) => !byRole.has(r));
    if (missing.length) {
      why(`it has no ${missing.join(", ")}`);
      continue;
    }
    plans.push({ col: c, schemes, roles: M3_ROLES.flatMap((r) => {
      const l = byRole.get(r);
      return l && l[0] ? [{ role: r, field: l[0] }] : [];
    }), baseline: M3_ROLES.filter((r) => !byRole.has(r)), fixed });
  }
  if (plans.length > 1) {
    warnings.push(`Material 3 colour scheme not written: ${plans.length} collections map onto its roles (${plans.map((p) => `"${p.col.name}"`).join(", ")}) and which one the app's theme is cannot be told \u2014 none is guessed`);
    return null;
  }
  return plans[0] ?? null;
}
function freeTypeName(base, taken) {
  let name = `${base}Tokens`;
  for (let n = 2; taken.has(name); n++) name = `${base}Tokens${n}`;
  return name;
}
var extraNote = (t) => t.extra.length ? ` \xB7 not part of a text style: ${t.extra.map(commentText).join(", ")}` : "";
var caseNote = (t, how) => t.textCase && !smallCaps(t).length ? ` \xB7 Figma case: ${t.textCase} (${how})` : "";
var smallCaps = (t) => t.textCase === "small_caps" ? ["smcp"] : t.textCase === "small_caps_forced" ? ["smcp", "c2sc"] : [];
var num = (raw) => {
  const n = Number(raw);
  return Number.isFinite(n) ? String(Math.round(n * 1e4) / 1e4) : "0";
};
var str = (raw) => JSON.stringify(String(raw));
var hex4 = (c) => c.toString(16).padStart(4, "0");
var quoteWith = (raw, esc) => {
  const s = String(raw);
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
    if (c >= 55296 && c <= 56319 && next >= 56320 && next <= 57343) {
      out += s.slice(i, i + 2);
      i++;
      continue;
    }
    out += esc(c) ?? s.charAt(i);
  }
  return out + '"';
};
var isSurrogate = (c) => c >= 55296 && c <= 57343;
var LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
var isControl = (c) => c < 32 || c === 127;
var KOTLIN_ESC = { 34: '\\"', 92: "\\\\", 36: "\\$", 10: "\\n", 13: "\\r", 9: "\\t", 8: "\\b" };
var kotlinStr = (raw) => quoteWith(raw, (c) => KOTLIN_ESC[c] ?? (isControl(c) || isSurrogate(c) ? `\\u${hex4(c)}` : void 0));
var SWIFT_ESC = { 34: '\\"', 92: "\\\\", 10: "\\n", 13: "\\r", 9: "\\t" };
var swiftStr = (raw) => quoteWith(raw, (c) => SWIFT_ESC[c] ?? (isControl(c) ? `\\u{${hex4(c)}}` : isSurrogate(c) ? "\\u{fffd}" : void 0));
var DART_ESC = { 34: '\\"', 92: "\\\\", 36: "\\$", 10: "\\n", 13: "\\r", 9: "\\t", 8: "\\b", 12: "\\f", 11: "\\v" };
var isBidiControl = (c) => c >= 8234 && c <= 8238 || c >= 8294 && c <= 8297;
var dartStr = (raw) => quoteWith(raw, (c) => DART_ESC[c] ?? (isControl(c) || isSurrogate(c) || isBidiControl(c) ? `\\u${hex4(c)}` : void 0));
var bool = (raw) => String(raw === true || raw === "true");
var hexOf = (raw) => {
  const h = normHex(raw);
  if (h === null) throw new Error(`tokens-native: colour value ${JSON.stringify(raw)} was not validated`);
  return h;
};
var argb = (raw) => {
  const h = hexOf(raw);
  return "0x" + (h.length === 9 ? h.slice(7) + h.slice(1, 7) : "ff" + h.slice(1)).toUpperCase();
};
var valueIn = (f, mode) => {
  const r = f.values[mode];
  if (r === void 0) throw new Error(`tokens-native: field ${f.id} has no value for mode ${JSON.stringify(mode)}`);
  return r;
};
var HEADER = "GENERATED by Design Twin (tokens.js --native) from design-system/tokens.json \u2014 do not edit by hand; re-run after a token pull.";
function compose(cols, styles, opts) {
  const T = { color: "Color", dimension: "Dp", fontSize: "TextUnit", number: "Float", bool: "Boolean", string: "String" };
  const lit2 = (k, r) => r === FULL ? k === "fontSize" ? "9999.sp" : k === "number" ? "9999f" : "9999.dp /* Figma 'fully rounded' \u2014 use CircleShape */" : k === "color" ? `Color(${argb(r)})` : k === "dimension" ? `${num(r)}.dp` : k === "fontSize" ? `${num(r)}.sp` : k === "number" ? `${num(r)}f` : k === "bool" ? bool(r) : kotlinStr(r);
  const text = styles.text;
  const L = [
    `// ${HEADER}`,
    `package ${opts && opts.package || "design.tokens"}`,
    "",
    "import androidx.compose.runtime.Immutable",
    "import androidx.compose.runtime.staticCompositionLocalOf",
    "import androidx.compose.ui.graphics.Color",
    ...text.length ? [
      "import androidx.compose.ui.text.TextStyle",
      "import androidx.compose.ui.text.font.FontFamily",
      "import androidx.compose.ui.text.font.FontStyle",
      "import androidx.compose.ui.text.font.FontWeight",
      "import androidx.compose.ui.text.style.LineHeightStyle",
      "import androidx.compose.ui.text.style.TextDecoration"
    ] : [],
    "import androidx.compose.ui.unit.Dp",
    "import androidx.compose.ui.unit.TextUnit",
    "import androidx.compose.ui.unit.dp",
    ...text.length ? ["import androidx.compose.ui.unit.em"] : [],
    "import androidx.compose.ui.unit.sp"
  ];
  if (styles.effects.some((e) => "shadows" in e)) {
    L.splice(L.indexOf("import androidx.compose.ui.graphics.Color") + 1, 0, "import androidx.compose.ui.graphics.shadow.Shadow");
    L.splice(L.indexOf("import androidx.compose.ui.unit.Dp") + 1, 0, "import androidx.compose.ui.unit.DpOffset");
  }
  const top = /* @__PURE__ */ new Set([...cols.map((c) => c.type), ...text.length ? [styles.textType] : [], ...styles.effects.length ? [styles.effectType] : []]);
  const claim = (base) => {
    let name = base;
    for (let n = 2; top.has(name); n++) name = `${base}${n}`;
    top.add(name);
    return name;
  };
  const topOf = /* @__PURE__ */ new Map();
  for (const c of cols) {
    if (c.modes.length === 1) continue;
    const local = claim(`Local${c.type}`);
    topOf.set(c, { local, instances: new Map(c.modes.map((m) => [m.id, claim(`${c.type}${upperFirst(m.id)}`)])) });
  }
  for (const c of cols) {
    L.push("", `// Figma collection "${commentText(c.name)}"`);
    const [m0, m1] = c.modes;
    if (m1 === void 0) {
      L.push(`object ${c.type} {`, ...c.fields.map((f) => `    val ${f.id}: ${T[f.kind]} = ${lit2(f.kind, valueIn(f, m0.name))} // ${commentText(f.source)}`), "}");
      continue;
    }
    const names = topOf.get(c);
    if (names === void 0) throw new Error(`tokens-native: no top-level names for ${c.type}`);
    const inst = (id) => {
      const n = names.instances.get(id);
      if (n === void 0) throw new Error(`tokens-native: no instance name for mode ${id} of ${c.type}`);
      return n;
    };
    L.push("@Immutable", `data class ${c.type}(`, ...c.fields.map((f) => `    val ${f.id}: ${T[f.kind]}, // ${commentText(f.source)}`), ")");
    for (const m of c.modes) L.push("", `val ${inst(m.id)} = ${c.type}(`, ...c.fields.map((f) => `    ${f.id} = ${lit2(f.kind, valueIn(f, m.name))},`), ")");
    const active = c.modes.find((m) => m.name !== c.default) ?? m1;
    L.push(
      "",
      `// Provide the active mode once, near the root: CompositionLocalProvider(${names.local} provides ${inst(active.id)}) { \u2026 }`,
      `val ${names.local} = staticCompositionLocalOf { ${inst(c.defaultId)} }`
    );
  }
  if (text.length) composeTypography(L, text, styles.textType, claim(`Local${styles.textType}`), styles.warnings);
  if (styles.effects.length) composeEffects(L, styles.effects, styles.effectType);
  const m3 = m3Plan(cols, styles.warnings);
  if (m3) {
    const names = topOf.get(m3.col);
    const instOf = (m) => {
      if (m3.col.modes.length === 1) return m3.col.type;
      const n = names && names.instances.get(m.id);
      if (n === void 0) throw new Error(`tokens-native: no instance name for mode ${m.id} of ${m3.col.type}`);
      return n;
    };
    const schemes = m3.schemes.map((x) => ({ ...x, inst: instOf(x.mode), name: claim(x.dark ? "DarkColorScheme" : "LightColorScheme") }));
    const light = schemes.find((x) => !x.dark), dark = schemes.find((x) => x.dark);
    L.splice(
      L.indexOf("import androidx.compose.runtime.Immutable"),
      0,
      "import androidx.compose.material3.ColorScheme",
      ...dark ? ["import androidx.compose.material3.darkColorScheme"] : [],
      ...light ? ["import androidx.compose.material3.lightColorScheme"] : []
    );
    if (m3.baseline.length) styles.warnings.push(`Material 3 colour schemes written from collection "${m3.col.name}" with ${m3.roles.length} of ${M3_ROLES.length} roles; the other ${m3.baseline.length} keep Material's baseline colours (${m3.baseline.join(", ")}) \u2014 a component that reads one shows Material's default, not the design's colour${m3.baseline.some((r) => r.startsWith("surfaceContainer")) ? " (cards and navigation bars read surfaceContainer\u2026)" : ""}`);
    L.push(
      "",
      `// Material 3 colour schemes from Figma collection "${commentText(m3.col.name)}": ${m3.roles.length} of ${M3_ROLES.length} roles from it${m3.baseline.length ? `; the others keep Material's baseline (${m3.baseline.join(", ")})` : ""}.`,
      ...m3.roles.some((r) => M3_SINCE_1_2.has(r.role)) ? ["// Needs androidx.compose.material3 1.2 or later (the surfaceBright / surfaceDim / surfaceContainer\u2026 roles)."] : [],
      ...m3.fixed.length ? [`// Not written: ${m3.fixed.map((x) => commentText(x)).join(", ")} \u2014 the fixed roles are not in lightColorScheme() before material3 1.4.`] : [],
      `// MaterialTheme(colorScheme = ${light && dark ? `if (isSystemInDarkTheme()) ${dark.name} else ${light.name}` : (light || dark || { name: "" }).name}) { \u2026 }`
    );
    for (const x of schemes) {
      L.push("", `val ${x.name}: ColorScheme = ${x.dark ? "dark" : "light"}ColorScheme(`, ...m3.roles.map((r) => `    ${r.role} = ${x.inst}.${r.field.id},`), ")");
    }
  }
  return L.join("\n") + "\n";
}
function composeEffects(L, effects, type) {
  L.push(
    "",
    "// Figma effect styles. A shadow is Compose's Shadow (1.9+): Modifier.dropShadow(shape, it) for each drop shadow, before the",
    "// background; Modifier.innerShadow(shape, it) for each inner one (\u2026Inner), after it. Its radius is Figma's blur radius. A blur",
    "// (\u2026Blur, \u2026BackgroundBlur) is Figma's value: CSS's blur() takes half of it. Compose has no background blur built in.",
    `object ${type} {`
  );
  effects.forEach((e, i) => {
    L.push(...i ? [""] : [], `    // ${commentText(e.source)} \u2014 ${EFFECT_LABEL[e.kind]}`);
    if (!("shadows" in e)) {
      L.push(`    val ${e.id}: Dp = ${num(e.radius)}.dp`);
      return;
    }
    L.push(
      `    val ${e.id}: List<Shadow> = listOf(`,
      ...e.shadows.map((x) => `        Shadow(radius = ${num(x.radius)}.dp, color = Color(${argb(x.color)}), spread = ${num(x.spread)}.dp, offset = DpOffset(${num(x.x)}.dp, ${num(x.y)}.dp)),`),
      "    )"
    );
  });
  L.push("}");
}
function familyIds(text) {
  const famIds = /* @__PURE__ */ new Map();
  const taken = new Set(text.map((t) => t.id));
  for (const t of text) {
    if (t.family === void 0 || famIds.has(t.family)) continue;
    let id = camel([t.family], ["Family"]);
    for (let n = 2, base = id; taken.has(id); n++) id = `${base}${n}`;
    taken.add(id);
    famIds.set(t.family, id);
  }
  return famIds;
}
function composeTypography(L, text, type, local, warnings) {
  const famIds = familyIds(text);
  const len = (l) => "px" in l ? `${num(l.px)}.sp` : `${num(l.pct / 100)}.em`;
  const [firstFam] = famIds.values();
  L.push(
    "",
    ...firstFam === void 0 ? ["// Figma text styles (none names a family: the platform font)."] : [
      "// Figma text styles. Compose loads a font from the app's resources (res/font, downloadable fonts), never by family name,",
      `// so each family is a parameter \u2014 ${type}(${firstFam} = FontFamily(Font(R.font.\u2026), \u2026)); FontFamily.Default until the app passes one.`
    ],
    "@Immutable",
    `class ${type}(`,
    ...[...famIds].map(([name, id]) => `    val ${id}: FontFamily = FontFamily.Default, // ${commentText(name)}`),
    ") {"
  );
  text.forEach((t, i) => {
    const args = [];
    const famId = t.family === void 0 ? void 0 : famIds.get(t.family);
    if (famId !== void 0) args.push(`fontFamily = ${famId}`);
    if (t.weight !== void 0) args.push(`fontWeight = FontWeight(${Math.round(t.weight)})`);
    if (t.italic) args.push("fontStyle = FontStyle.Italic");
    if (t.size !== void 0) args.push(`fontSize = ${num(t.size)}.sp`);
    if (t.lineHeight) args.push(`lineHeight = ${len(t.lineHeight)}`, "lineHeightStyle = LineHeightStyle(alignment = LineHeightStyle.Alignment.Center, trim = LineHeightStyle.Trim.None)");
    if (t.letterSpacing) args.push(`letterSpacing = ${len(t.letterSpacing)}`);
    if (t.decoration) args.push(`textDecoration = TextDecoration.${t.decoration === "underline" ? "Underline" : "LineThrough"}`);
    if (smallCaps(t).length) args.push(`fontFeatureSettings = ${kotlinStr(smallCaps(t).join(", "))}`);
    if (!args.length) warnings.push(`text style "${t.source}": no value Compose's TextStyle holds \u2014 written as TextStyle()`);
    L.push(
      ...i ? [""] : [],
      `    // ${commentText(t.source)}${caseNote(t, "not a TextStyle field: transform the string")}${extraNote(t)}`,
      `    val ${t.id}: TextStyle = TextStyle(`,
      ...args.map((a) => `        ${a},`),
      "    )"
    );
  });
  L.push("}", "", `// Provide it once, near the root: CompositionLocalProvider(${local} provides ${type}(\u2026)) { \u2026 }`, `val ${local} = staticCompositionLocalOf { ${type}() }`);
}
function swiftModeHint(c) {
  const ids = c.modes.map((m) => m.id);
  if (ids.includes("light") && ids.includes("dark")) return "colorScheme == .dark ? .dark : .light" + (ids.length > 2 ? ` /* also: ${ids.filter((i) => i !== "light" && i !== "dark").map((i) => "." + i).join(", ")} */` : "");
  return `.${(c.modes.find((m) => m.name !== c.default) || c.modes[0]).id} /* one of: ${ids.map((i) => "." + i).join(", ")} \u2014 the app picks */`;
}
var swiftColor = (raw) => {
  const h = hexOf(raw);
  const chan = (i) => num(parseInt(h.slice(i, i + 2), 16) / 255);
  return `Color(.sRGB, red: ${chan(1)}, green: ${chan(3)}, blue: ${chan(5)}, opacity: ${h.length === 9 ? chan(7) : "1"})`;
};
function swiftui(cols, styles) {
  const T = { color: "Color", dimension: "CGFloat", fontSize: "CGFloat", number: "Double", bool: "Bool", string: "String" };
  const lit2 = (k, r) => {
    if (r === FULL) return ".infinity";
    if (k === "color") return swiftColor(r);
    return k === "bool" ? bool(r) : k === "string" ? swiftStr(r) : num(r);
  };
  const L = [`// ${HEADER}`, "import SwiftUI"];
  for (const c of cols) {
    L.push("", `// Figma collection "${commentText(c.name)}"`);
    if (c.modes.length === 1) {
      L.push(`public enum ${c.type} {`, ...c.fields.map((f) => `    public static let ${f.id}: ${T[f.kind]} = ${lit2(f.kind, valueIn(f, c.modes[0].name))} // ${commentText(f.source)}`), "}");
      continue;
    }
    L.push(
      `public struct ${c.type}: Sendable, Equatable {`,
      ...c.fields.map((f) => `    public let ${f.id}: ${T[f.kind]} // ${commentText(f.source)}`),
      "",
      `    public init(${c.fields.map((f) => `${f.id}: ${T[f.kind]}`).join(", ")}) {`,
      ...c.fields.map((f) => `        self.${f.id} = ${f.id}`),
      "    }"
    );
    for (const m of c.modes) L.push("", `    public static let ${m.id} = ${c.type}(`, c.fields.map((f) => `        ${f.id}: ${lit2(f.kind, valueIn(f, m.name))}`).join(",\n"), "    )");
    const env = c.type.charAt(0).toLowerCase() + c.type.slice(1);
    const defId = c.defaultId;
    L.push(
      "}",
      "",
      `private struct ${c.type}Key: EnvironmentKey { static let defaultValue = ${c.type}.${defId} }`,
      "public extension EnvironmentValues {",
      `    // Set once near the root: .environment(\\.${env}, ${swiftModeHint(c)}); read with @Environment(\\.${env}).`,
      `    var ${env}: ${c.type} {`,
      `        get { self[${c.type}Key.self] }`,
      `        set { self[${c.type}Key.self] = newValue }`,
      "    }",
      "}"
    );
  }
  if (styles.text.length) swiftTypography(L, styles.text, styles.textType, styles.warnings);
  if (styles.effects.length) swiftEffects(L, styles.effects, styles.effectType);
  return L.join("\n") + "\n";
}
function swiftEffects(L, effects, type) {
  L.push(
    "",
    "// Figma effect styles. A ShadowToken keeps Figma's values; `.style` is SwiftUI's ShadowStyle (radius halved, as SwiftUI's",
    "// shadow radius is about half of Figma's blur): Rectangle().fill(.white.shadow(token.style)). SwiftUI's shadows have no",
    "// spread \u2014 kept here for a shape drawn that much larger. A blur (\u2026Blur, \u2026BackgroundBlur) is Figma's value: CSS's blur() takes half.",
    "public struct ShadowToken: Sendable, Equatable {",
    "    public let color: Color",
    "    /// Figma's blur radius",
    "    public let radius: CGFloat",
    "    public let x: CGFloat",
    "    public let y: CGFloat",
    "    public let spread: CGFloat",
    "    public let inner: Bool",
    "",
    "    public init(color: Color, radius: CGFloat, x: CGFloat, y: CGFloat, spread: CGFloat, inner: Bool) {",
    "        self.color = color",
    "        self.radius = radius",
    "        self.x = x",
    "        self.y = y",
    "        self.spread = spread",
    "        self.inner = inner",
    "    }",
    "}",
    "",
    "@available(iOS 16, macOS 13, tvOS 16, watchOS 9, *)",
    "public extension ShadowToken {",
    "    var style: ShadowStyle {",
    "        inner ? .inner(color: color, radius: radius / 2, x: x, y: y) : .drop(color: color, radius: radius / 2, x: x, y: y)",
    "    }",
    "}",
    "",
    `public enum ${type} {`
  );
  for (const e of effects) {
    L.push(`    /// ${commentText(e.source)} \u2014 ${EFFECT_LABEL[e.kind]}`);
    if (!("shadows" in e)) {
      L.push(`    public static let ${e.id}: CGFloat = ${num(e.radius)}`);
      continue;
    }
    L.push(
      `    public static let ${e.id}: [ShadowToken] = [`,
      ...e.shadows.map((x) => `        ShadowToken(color: ${swiftColor(x.color)}, radius: ${num(x.radius)}, x: ${num(x.x)}, y: ${num(x.y)}, spread: ${num(x.spread)}, inner: ${x.inner}),`),
      "    ]"
    );
  }
  L.push("}");
}
var SWIFT_WEIGHTS = ["thin", "ultraLight", "light", "regular", "medium", "semibold", "bold", "heavy", "black"];
var swiftWeight = (w) => SWIFT_WEIGHTS[Math.min(8, Math.max(0, Math.round(w / 100) - 1))] ?? "regular";
function swiftTypography(L, text, type, warnings) {
  const rows = [];
  for (const t of text) {
    if (t.size === void 0) {
      warnings.push(`text style "${t.source}": no font size \u2014 SwiftUI's Font needs one, so it is left out of the Swift file`);
      continue;
    }
    const size = t.size;
    const pts = (l) => l === void 0 ? null : num("px" in l ? l.px : size * l.pct / 100);
    const family = t.family === void 0 || APPLE_SYSTEM_FAMILY.test(t.family) ? "nil" : swiftStr(t.family);
    const lh = pts(t.lineHeight), ls = pts(t.letterSpacing);
    const notes = `${systemNote(t)}${t.decoration ? ` \xB7 Figma decoration: ${t.decoration} (apply .${t.decoration === "underline" ? "underline" : "strikethrough"}())` : ""}${t.textCase === "upper" || t.textCase === "lower" ? ` \xB7 Figma case: ${t.textCase} (apply .textCase(.${t.textCase}case))` : caseNote(t, "not a Font property: transform the string")}${smallCaps(t).length ? ` \xB7 Figma case: ${t.textCase} (apply .font(style.font.smallCaps()${smallCaps(t).length > 1 ? ".uppercaseSmallCaps()" : ""}))` : ""}`;
    rows.push(
      `    /// ${commentText(t.source)}${notes}${extraNote(t)}`,
      `    public static let ${t.id} = TextStyleToken(family: ${family}, size: ${num(size)}, weight: .${swiftWeight(t.weight ?? 400)}, italic: ${t.italic}, lineHeight: ${lh ?? "nil"}, tracking: ${ls ?? "0"})`
    );
  }
  if (!rows.length) return;
  L.splice(L.indexOf("import SwiftUI") + 1, 0, "#if canImport(UIKit)", "import UIKit", "#elseif canImport(AppKit)", "import AppKit", "#endif");
  L.push(
    "",
    "// Figma text styles. SwiftUI's Font holds the face and size; line height and letter spacing are separate modifiers,",
    "// so each style is a TextStyleToken and Text(\u2026).textStyle(_:) applies all three. A family must be registered with the app",
    "// (UIAppFonts / ATSApplicationFontsPath); nil is the system font.",
    "public struct TextStyleToken: Sendable, Equatable {",
    "    public let family: String?",
    "    public let size: CGFloat",
    "    public let weight: Font.Weight",
    "    public let italic: Bool",
    `    /// Figma's line height in points; nil is the font's own (Figma "Auto")`,
    "    public let lineHeight: CGFloat?",
    "    /// letter spacing in points",
    "    public let tracking: CGFloat",
    "",
    "    public init(family: String?, size: CGFloat, weight: Font.Weight, italic: Bool, lineHeight: CGFloat?, tracking: CGFloat) {",
    "        self.family = family",
    "        self.size = size",
    "        self.weight = weight",
    "        self.italic = italic",
    "        self.lineHeight = lineHeight",
    "        self.tracking = tracking",
    "    }",
    "",
    "    public var font: Font {",
    "        let base = family.map { Font.custom($0, size: size) } ?? Font.system(size: size)",
    "        return italic ? base.weight(weight).italic() : base.weight(weight)",
    "    }",
    "",
    "    /// What .lineSpacing adds between lines so each is `lineHeight` tall: the gap over the family's own line height (the",
    "    /// system font's when the family is not registered with the app).",
    "    public var lineSpacing: CGFloat {",
    "        guard let lineHeight else { return 0 }",
    "        #if canImport(UIKit)",
    "        let face = family.flatMap { UIFont.familyNames.contains($0) ? UIFont(descriptor: UIFontDescriptor(fontAttributes: [.family: $0]), size: size) : nil }",
    "        let natural = (face ?? UIFont.systemFont(ofSize: size)).lineHeight",
    "        #elseif canImport(AppKit)",
    "        let face = family.flatMap { NSFontManager.shared.availableFontFamilies.contains($0) ? NSFont(descriptor: NSFontDescriptor(fontAttributes: [.family: $0]), size: size) : nil }",
    "        let f = face ?? NSFont.systemFont(ofSize: size)",
    "        let natural = f.ascender - f.descender + f.leading",
    "        #else",
    "        let natural = lineHeight // no font metrics to measure against: no extra spacing",
    "        #endif",
    "        return max(0, lineHeight - natural)",
    "    }",
    "}",
    "",
    "@available(iOS 16, macOS 13, tvOS 16, watchOS 9, *)",
    "public extension View {",
    "    /// A Figma text style: its font, tracking and line spacing.",
    "    func textStyle(_ style: TextStyleToken) -> some View {",
    "        font(style.font).tracking(style.tracking).lineSpacing(style.lineSpacing)",
    "    }",
    "}",
    "",
    `public enum ${type} {`,
    ...rows,
    "}"
  );
}
function flutter(cols, styles) {
  const T = { color: "Color", dimension: "double", fontSize: "double", number: "double", bool: "bool", string: "String" };
  const lit2 = (k, r) => r === FULL ? "double.infinity" : k === "color" ? `Color(${argb(r)})` : k === "bool" ? bool(r) : k === "string" ? dartStr(r) : num(r);
  const lerp = (f) => f.kind === "color" ? `Color.lerp(this.${f.id}, other.${f.id}, t)!` : T[f.kind] === "double" ? `lerpDouble(this.${f.id}, other.${f.id}, t)!` : `t < 0.5 ? this.${f.id} : other.${f.id}`;
  const themed = cols.filter((c) => c.modes.length > 1);
  const needsLerpDouble = themed.some((c) => c.fields.some((f) => f.kind !== "color" && T[f.kind] === "double"));
  const needsMaterial = themed.length > 0 || cols.some((c) => c.fields.some((f) => f.kind === "color")) || styles.text.length > 0 || styles.effects.some((e) => "shadows" in e);
  const L = [
    `// ${HEADER}`,
    "// ignore_for_file: constant_identifier_names",
    ...needsLerpDouble ? ["import 'dart:ui' show lerpDouble;"] : [],
    ...needsLerpDouble && needsMaterial ? [""] : [],
    ...needsMaterial ? ["import 'package:flutter/material.dart';"] : []
  ];
  for (const c of cols) {
    L.push("", `/// Figma collection "${commentText(c.name)}"`);
    if (c.modes.length === 1) {
      L.push(`abstract final class ${c.type} {`, ...c.fields.map((f) => `  static const ${T[f.kind]} ${f.id} = ${lit2(f.kind, valueIn(f, c.modes[0].name))}; // ${commentText(f.source)}`), "}");
      continue;
    }
    L.push(
      `/// Register per theme: ThemeData(extensions: [${c.type}.${c.modes[0].id}]); read: Theme.of(context).extension<${c.type}>()!`,
      "@immutable",
      `class ${c.type} extends ThemeExtension<${c.type}> {`,
      `  const ${c.type}({`,
      ...c.fields.map((f) => `    required this.${f.id},`),
      "  });",
      "",
      ...c.fields.map((f) => `  final ${T[f.kind]} ${f.id}; // ${commentText(f.source)}`)
    );
    for (const m of c.modes) L.push("", `  static const ${m.id} = ${c.type}(`, ...c.fields.map((f) => `    ${f.id}: ${lit2(f.kind, valueIn(f, m.name))},`), "  );");
    L.push(
      "",
      "  @override",
      `  ${c.type} copyWith({`,
      ...c.fields.map((f) => `    ${T[f.kind]}? ${f.id},`),
      "  }) {",
      `    return ${c.type}(`,
      ...c.fields.map((f) => `      ${f.id}: ${f.id} ?? this.${f.id},`),
      "    );",
      "  }",
      "",
      "  @override",
      `  ${c.type} lerp(ThemeExtension<${c.type}>? other, double t) {`,
      `    if (other is! ${c.type}) return this;`,
      `    return ${c.type}(`,
      ...c.fields.map((f) => `      ${f.id}: ${lerp(f)},`),
      "    );",
      "  }",
      "}"
    );
  }
  if (styles.text.length) flutterTypography(L, styles.text, styles.textType, styles.warnings);
  if (styles.effects.length) flutterEffects(L, styles.effects, styles.effectType);
  return L.join("\n") + "\n";
}
function flutterEffects(L, effects, type) {
  L.push(
    "",
    "/// Figma effect styles. A shadow list is BoxDecoration(boxShadow: \u2026); BoxShadow's blurRadius is Figma's radius. An inner",
    "/// shadow (\u2026Inner) has no BoxShadow form \u2014 Flutter has no inset shadow \u2014 so that list is its values, for a package or a",
    "/// CustomPainter. A blur (\u2026Blur, \u2026BackgroundBlur) is Figma's value: ImageFilter.blur's sigma is half of it.",
    `abstract final class ${type} {`
  );
  effects.forEach((e, i) => {
    L.push(...i ? [""] : [], `  /// ${commentText(e.source)} \u2014 ${EFFECT_LABEL[e.kind]}`);
    if (!("shadows" in e)) {
      L.push(`  static const double ${e.id} = ${num(e.radius)};`);
      return;
    }
    L.push(
      `  static const List<BoxShadow> ${e.id} = [`,
      ...e.shadows.map((x) => `    BoxShadow(color: Color(${argb(x.color)}), offset: Offset(${num(x.x)}, ${num(x.y)}), blurRadius: ${num(x.radius)}, spreadRadius: ${num(x.spread)}),`),
      "  ];"
    );
  });
  L.push("}");
}
var hundred = (w) => Math.min(900, Math.max(100, Math.round(w / 100) * 100));
function flutterTypography(L, text, type, warnings) {
  L.push("", "/// Figma text styles. A family is the name declared under `fonts:` in pubspec.yaml.", `abstract final class ${type} {`);
  text.forEach((t, i) => {
    const args = [];
    if (t.family !== void 0 && !APPLE_SYSTEM_FAMILY.test(t.family)) args.push(`fontFamily: ${dartStr(t.family)}`);
    if (t.size !== void 0) args.push(`fontSize: ${num(t.size)}`);
    if (t.weight !== void 0) args.push(`fontWeight: FontWeight.w${hundred(t.weight)}`);
    if (t.italic) args.push("fontStyle: FontStyle.italic");
    if (t.lineHeight) {
      const lh = t.lineHeight;
      const height = "pct" in lh ? lh.pct / 100 : t.size === void 0 ? null : lh.px / t.size;
      if (height === null) warnings.push(`text style "${t.source}": a line height in px has no Flutter \`height\` (a multiple of the font size) without a font size \u2014 left out of the Dart file`);
      else args.push(`height: ${num(height)}`, "leadingDistribution: TextLeadingDistribution.even");
    }
    if (t.letterSpacing) {
      const ls = lenPx(t.letterSpacing, t.size);
      if (ls === null) warnings.push(`text style "${t.source}": a percent letter spacing has no logical-pixel value without a font size \u2014 left out of the Dart file`);
      else args.push(`letterSpacing: ${num(ls)}`);
    }
    if (t.decoration) args.push(`decoration: TextDecoration.${t.decoration === "underline" ? "underline" : "lineThrough"}`);
    if (smallCaps(t).length) args.push(`fontFeatures: [${smallCaps(t).map((x) => `FontFeature.enable(${dartStr(x)})`).join(", ")}]`);
    L.push(
      ...i ? [""] : [],
      `  /// ${commentText(t.source)}${systemNote(t)}${caseNote(t, "not a TextStyle field: transform the string")}${extraNote(t)}`,
      `  static const TextStyle ${t.id} = TextStyle(`,
      ...args.map((a) => `    ${a},`),
      "  );"
    );
  });
  L.push("}");
}
function reactNative(cols, styles) {
  const T = { color: "string", dimension: "number", fontSize: "number", number: "number", bool: "boolean", string: "string" };
  const lit2 = (k, r) => r === FULL ? "9999" : k === "color" ? str(hexOf(r)) : k === "bool" ? bool(r) : k === "string" ? str(r) : num(r);
  const L = [`// ${HEADER}`, "// Numbers are density-independent units, as React Native styles expect. Pick a mode with useColorScheme()."];
  for (const c of cols) {
    const v = c.type.charAt(0).toLowerCase() + c.type.slice(1);
    L.push("", `/** Figma collection "${commentText(c.name)}" */`);
    if (c.modes.length === 1) {
      L.push(`export const ${v} = {`, ...c.fields.map((f) => `  ${f.id}: ${lit2(f.kind, valueIn(f, c.modes[0].name))}, // ${commentText(f.source)}`), "} as const;");
      continue;
    }
    L.push(
      `export interface ${c.type} {`,
      ...c.fields.map((f) => `  ${f.id}: ${T[f.kind]}; // ${commentText(f.source)}`),
      "}",
      "",
      `export type ${c.type}Mode = ${c.modes.map((m) => str(m.id)).join(" | ")};`,
      `export const ${v}DefaultMode: ${c.type}Mode = ${str(c.defaultId)};`,
      "",
      `export const ${v}: Record<${c.type}Mode, ${c.type}> = {`
    );
    for (const m of c.modes) L.push(`  ${m.id}: {`, ...c.fields.map((f) => `    ${f.id}: ${lit2(f.kind, valueIn(f, m.name))},`), "  },");
    L.push("};");
  }
  if (styles.text.length) rnTypography(L, styles.text, styles.textType, styles.warnings);
  if (styles.effects.length) rnEffects(L, styles.effects, styles.effectType);
  return L.join("\n") + "\n";
}
function rnEffects(L, effects, type) {
  const v = type.charAt(0).toLowerCase() + type.slice(1);
  L.push(
    "",
    "/** Figma effect styles. A shadow list is the boxShadow style (React Native 0.76+, New Architecture); blurRadius is Figma's",
    " *  radius. Several shadows are in reverse of Figma's list: boxShadow paints its first on top, as CSS does, and Figma its last.",
    " *  A blur (\u2026Blur, \u2026BackgroundBlur) is Figma's value: the blur filter takes half of it. */",
    `export const ${v} = {`
  );
  for (const e of effects) {
    L.push(`  /** ${commentText(e.source)} \u2014 ${EFFECT_LABEL[e.kind]} */`);
    if (!("shadows" in e)) {
      L.push(`  ${e.id}: ${num(e.radius)},`);
      continue;
    }
    L.push(`  ${e.id}: [${[...e.shadows].reverse().map((x) => `{ offsetX: ${num(x.x)}, offsetY: ${num(x.y)}, blurRadius: ${num(x.radius)}, spreadDistance: ${num(x.spread)}, color: ${str(hexOf(x.color))}${x.inner ? ", inset: true" : ""} }`).join(", ")}],`);
  }
  L.push("} as const;");
}
var RN_CASE = /* @__PURE__ */ new Map([["upper", "uppercase"], ["lower", "lowercase"], ["title", "capitalize"]]);
function rnTypography(L, text, type, warnings) {
  const v = type.charAt(0).toLowerCase() + type.slice(1);
  L.push("", "/** Figma text styles, as React Native text style objects. A family is the font's name as linked into the app. */", `export const ${v} = {`);
  for (const t of text) {
    const props = [];
    if (t.family !== void 0 && !APPLE_SYSTEM_FAMILY.test(t.family)) props.push(`fontFamily: ${str(t.family)}`);
    if (t.size !== void 0) props.push(`fontSize: ${num(t.size)}`);
    if (t.weight !== void 0) props.push(`fontWeight: "${hundred(t.weight)}"`);
    if (t.italic) props.push(`fontStyle: "italic"`);
    for (const [what, prop, l] of [["line height", "lineHeight", t.lineHeight], ["letter spacing", "letterSpacing", t.letterSpacing]]) {
      if (!l) continue;
      const px2 = lenPx(l, t.size);
      if (px2 === null) warnings.push(`text style "${t.source}": a percent ${what} has no dp value without a font size \u2014 left out of the React Native file`);
      else props.push(`${prop}: ${num(px2)}`);
    }
    if (t.decoration) props.push(`textDecorationLine: "${t.decoration === "underline" ? "underline" : "line-through"}"`);
    const tc = t.textCase === void 0 ? void 0 : RN_CASE.get(t.textCase);
    if (tc !== void 0) props.push(`textTransform: "${tc}"`);
    if (smallCaps(t).length) props.push(`fontVariant: ["small-caps"] as "small-caps"[]`);
    const forced = t.textCase === "small_caps_forced" ? " \xB7 Figma case: small_caps_forced (React Native has no capitals-to-small-caps variant: capitals stay capitals)" : "";
    L.push(`  /** ${commentText(t.source)}${systemNote(t)}${tc === void 0 ? caseNote(t, "no textTransform for it") : ""}${forced}${extraNote(t)} */`, `  ${t.id}: { ${props.join(", ")} },`);
  }
  L.push("} as const;");
}
var EMIT = { compose, swiftui, flutter, "react-native": reactNative };
function platformOf(name) {
  const key = String(name || "").toLowerCase();
  const p = PROFILE_ALIASES[key] || key;
  return PLATFORMS[p] ? p : null;
}
function toNative(designSystem, platform, opts) {
  const p = platformOf(platform);
  if (!p) throw new Error(`unknown native platform "${String(platform)}" \u2014 use one of: ${Object.keys(PLATFORMS).join(", ")}`);
  const warnings = [];
  const { cols, taken } = model(designSystem, warnings, opts);
  const textType = freeTypeName("Typography", taken);
  const effectType = freeTypeName("Effect", taken);
  const styles = {
    text: textModel(opts && opts.textStyles, designSystem, textType, warnings),
    textType,
    effects: effectModel(opts && opts.effectStyles, designSystem, effectType, warnings),
    effectType,
    warnings
  };
  if (p === "swiftui") {
    for (const c of cols) for (const f of c.fields) if (f.kind === "string") for (const [m, v] of Object.entries(f.values)) {
      if (v !== FULL && LONE_SURROGATE.test(String(v))) warnings.push(`${f.source} (mode ${m}): a lone UTF-16 surrogate has no Swift spelling (\\u{n} takes Unicode scalars only), so it is written as U+FFFD`);
    }
  }
  const target = PLATFORMS[p], emit = EMIT[p];
  if (target === void 0 || emit === void 0) throw new Error(`tokens-native: platform "${p}" has no emitter`);
  const respelled = [...cols.flatMap((c) => c.fields), ...styles.text, ...styles.effects].filter((r) => isRespelled(r.source)).map((r) => ({ name: r.source, id: r.id }));
  if (respelled.length) warnings.push(respelledNote(target.file, respelled, "as an identifier has to be on every platform") + " \u2014 each one's comment has its Figma name");
  return { file: target.file, text: emit(cols, styles, opts), warnings };
}
function nativeNames(designSystem, platform, opts) {
  const p = platformOf(platform), quiet = [];
  const { cols, taken, members } = model(designSystem, quiet, opts);
  const of = (type) => p === "react-native" ? type.charAt(0).toLowerCase() + type.slice(1) : type;
  const rows = [];
  const member = (type, figma, id, key, commented = true) => {
    const plain = key === void 0 ? void 0 : camel(segs(figma));
    rows.push({ figma, name: `${of(type)}.${id}`, word: id, commented, ...plain === void 0 ? {} : { also: [...key ? [disambiguated(plain, key, "native")] : [], plain] } });
  };
  cols.forEach((c, i) => {
    rows.push({ figma: c.name, name: of(c.type) });
    if (p === "react-native") rows.push({ figma: c.name, name: c.type });
    if (p === "compose") rows.push({ figma: c.name, name: `Local${c.type}` });
    for (const m of c.modes) {
      if (p === "compose") rows.push({ figma: `${c.name}, mode ${m.name}`, name: c.type + upperFirst(m.id) });
      else member(c.type, `${c.name}, mode ${m.name}`, m.id, void 0, false);
    }
    for (const x of members[i] ?? []) member(c.type, x.figma, x.id, x.key);
  });
  const textType = freeTypeName("Typography", taken), effectType = freeTypeName("Effect", taken);
  const text = textModel(opts && opts.textStyles, designSystem, textType, quiet);
  for (const [type, what] of [[textType, "text styles"], [effectType, "effect styles"]]) for (const name of /* @__PURE__ */ new Set([of(type), type])) rows.push({ figma: what, name, inUse: true });
  for (const t of text) member(textType, t.source, t.id);
  if (p === "compose") for (const [family, id] of familyIds(text)) rows.push({ figma: `font ${family}`, name: id });
  for (const e of effectModel(opts && opts.effectStyles, designSystem, effectType, quiet)) member(effectType, e.source, e.id);
  return rows;
}

// design-to-code/tokens-web-styles.ts
var lit = (css) => ({ css, deps: [] });
var finite2 = (x) => typeof x === "number" && Number.isFinite(x);
var round = (x) => Math.round(x * 1e4) / 1e4;
var num2 = (x) => String(round(x));
var px = (x) => round(x) === 0 ? "0" : num2(x) + "px";
function boundNames(tokens, field2) {
  if (!tokens || typeof tokens !== "object" || !Object.hasOwn(tokens, field2)) return [];
  const b = tokens[field2];
  return (Array.isArray(b) ? b : [b]).filter((x) => typeof x === "string" && x !== "");
}
function noteBadBindings(tokens, label, warnings) {
  if (tokens === void 0 || tokens === null) return;
  const bad = typeof tokens !== "object" || Array.isArray(tokens) ? [JSON.stringify(tokens)] : Object.entries(tokens).flatMap(([field2, b]) => (Array.isArray(b) ? b : [b]).filter((x) => x !== void 0 && x !== null && (typeof x !== "string" || x === "")).map((x) => `${field2} \u2192 ${JSON.stringify(x)}`));
  if (bad.length) warnings.push(`${label}: a binding that is not a variable's name (${bad.join("; ")}) \u2014 written as the value Figma exported, not as var()`);
}
function noteLost(label, missing, loose, warnings) {
  if (missing.length) warnings.push(`${label}: bound to a variable this catalog does not hold, or that has no line in the file (${missing.join("; ")}) \u2014 written as the value Figma exported, not as var()`);
  if (loose.length) warnings.push(`${label}: bound to a variable that aliases one this catalog does not hold, or itself (${loose.join("; ")}) \u2014 written as the value Figma exported, not as var()`);
}
function binder(env, label, tokens, warnings) {
  const missing = [], loose = [], literal2 = {};
  noteBadBindings(tokens, label, warnings);
  return {
    /** `literalCss`: the value Figma exported, as CSS (undefined: the style has none). `form` null: no variable can be written here. */
    value(field2, literalCss, form, wrap) {
      const names = boundNames(tokens, field2), [name] = names;
      if (name === void 0) return literalCss === void 0 ? void 0 : lit(literalCss);
      const b = form === null || names.length > 1 ? { why: "form" } : env.bound(name, form, `${label} (${field2})`);
      if ("prop" in b) return { css: wrap ? wrap(`var(${b.prop})`) : `var(${b.prop})`, deps: [b.prop] };
      for (const n of names) {
        const why = b.why === "missing" ? "missing" : env.broken(n);
        if (why) (why === "missing" ? missing : loose).push(`${field2} \u2192 '${n}' (${literalCss ?? "the export has no value"})`);
      }
      literal2[field2] = names;
      return literalCss === void 0 ? void 0 : lit(literalCss);
    },
    done() {
      noteLost(label, missing, loose, warnings);
      if (Object.keys(literal2).length) env.literalNote(label, literal2);
    }
  };
}
var CASE_TRANSFORM = { upper: "uppercase", lower: "lowercase", title: "capitalize" };
var CASE_CAPS = { small_caps: "small-caps", small_caps_forced: "all-small-caps" };
var DECORATION = { underline: "underline", strikethrough: "line-through" };
var WRAP = { balance: "balance", pretty: "pretty" };
var own = (table, key) => typeof key === "string" && Object.hasOwn(table, key) ? table[key] : void 0;
function lengthCss(spec, pct, auto) {
  if (!spec || typeof spec !== "object") return void 0;
  if (spec.unit === "auto") return auto;
  if (!finite2(spec.value)) return void 0;
  return spec.unit === "px" ? px(spec.value) : spec.unit === "percent" ? pct(spec.value) : void 0;
}
function textModel2(s, env, warnings) {
  const label = `text style "${s.name}"`;
  const b = binder(env, label, s.tokens, warnings);
  const t = { italic: false };
  const set = (k, v) => {
    if (v !== void 0) t[k] = v;
  };
  const odd = (what, v, is) => {
    if (v !== void 0 && v !== null && !is(v)) warnings.push(`${label}: ${what} ${JSON.stringify(v)} is not a value this emitter can read \u2014 left out`);
  };
  const isWord = (v) => typeof v === "string";
  odd("font family", s.font, (v) => typeof v === "string" && v.trim() !== "");
  odd("font style", s.weight, (v) => typeof v === "string" && v.trim() !== "");
  odd("paragraph indent", s.paragraphIndent, finite2);
  odd("paragraph spacing", s.paragraphSpacing, finite2);
  odd("list spacing", s.listSpacing, finite2);
  odd("text case", s.case, isWord);
  odd("text decoration", s.decoration, isWord);
  odd("text wrap", s.textWrap, isWord);
  odd("leading trim", s.leadingTrim, isWord);
  const family = typeof s.font === "string" && s.font.trim() ? env.family(s.font, s.name) : void 0;
  if (family?.escaped) warnings.push(`${label}: font family ${JSON.stringify(s.font)} contains CSS-structural characters; escaped for safety`);
  set("family", b.value("fontFamily", family?.css, "family"));
  const sizeOk = finite2(s.size) && s.size > 0;
  if (s.size !== void 0 && !sizeOk) warnings.push(`${label}: font size ${JSON.stringify(s.size)} is not a positive number \u2014 left out`);
  set("size", b.value("fontSize", sizeOk && finite2(s.size) ? px(s.size) : void 0, "length"));
  let weight;
  if (typeof s.weight === "string" && s.weight.trim()) {
    t.italic = /italic|oblique/i.test(s.weight);
    const w = fontWeightOf({ weight: s.weight });
    if (w === null) warnings.push(`${label}: font style "${s.weight}" names no weight from 1 to 1000 this emitter can read \u2014 written without a font weight`);
    else weight = num2(w);
  }
  set("weight", b.value("fontWeight", weight, "number"));
  b.value("fontStyle", weight, null);
  const lhPx = s.lineHeight?.unit === "px", lsPx = s.letterSpacing?.unit === "px";
  set("lineHeight", b.value("lineHeight", lengthCss(s.lineHeight, (v) => num2(v / 100), "normal"), lhPx ? "length" : null));
  set("letterSpacing", b.value("letterSpacing", lengthCss(s.letterSpacing, (v) => round(v / 100) === 0 ? "0" : num2(v / 100) + "em"), lsPx ? "length" : null));
  for (const [k, spec] of [["line height", s.lineHeight], ["letter spacing", s.letterSpacing]]) {
    if (spec !== void 0 && spec !== null && (typeof spec !== "object" || spec.unit !== "auto" && (!finite2(spec.value) || spec.unit !== "px" && spec.unit !== "percent"))) warnings.push(`${label}: ${k} ${JSON.stringify(spec)} is not a px or percent length \u2014 left out`);
  }
  if (typeof s.case === "string" && s.case) {
    set("transform", own(CASE_TRANSFORM, s.case));
    set("caps", own(CASE_CAPS, s.case));
    if (t.transform === void 0 && t.caps === void 0) warnings.push(`${label}: text case "${s.case}" has no CSS form this emitter knows \u2014 left out`);
  }
  if (typeof s.decoration === "string" && s.decoration) {
    set("decoration", own(DECORATION, s.decoration));
    if (t.decoration === void 0) warnings.push(`${label}: text decoration "${s.decoration}" has no CSS form this emitter knows \u2014 left out`);
  }
  set("indent", b.value("paragraphIndent", finite2(s.paragraphIndent) && s.paragraphIndent !== 0 ? px(s.paragraphIndent) : void 0, "length"));
  if (typeof s.textWrap === "string" && s.textWrap) {
    set("wrap", own(WRAP, s.textWrap));
    if (t.wrap === void 0) warnings.push(`${label}: text wrap "${s.textWrap}" has no CSS form this emitter knows \u2014 left out`);
  }
  const extra = [];
  for (const [field2, what, how] of [["paragraphSpacing", "paragraph spacing", "a margin between paragraphs"], ["listSpacing", "list spacing", "a margin between list items"]]) {
    const v = s[field2], names = boundNames(s.tokens, field2);
    if (finite2(v) && v !== 0 || names.length) extra.push(`${what} ${finite2(v) ? v : 0}${names.map((x) => `, bound to '${x}'`).join("")} (${how})`);
  }
  if (typeof s.leadingTrim === "string" && s.leadingTrim) extra.push(`leading trim ${s.leadingTrim} (text-box-trim on the element)`);
  if (extra.length) warnings.push(`${label}: ${extra.join(", ")} \u2014 not a value of the text itself in CSS, so not written; set it where the style is used`);
  b.done();
  return t;
}
function textCss(t, stem) {
  const p = (part) => cssStyleVarName("text", stem, part);
  const out = [];
  const add = (part, v) => {
    if (!v) return null;
    out.push({ prop: p(part), css: v.css, deps: v.deps });
    return p(part);
  };
  const family = add("font-family", t.family), size = add("font-size", t.size), weight = add("font-weight", t.weight);
  const style = add("font-style", t.italic ? lit("italic") : void 0), lineHeight = add("line-height", t.lineHeight);
  add("letter-spacing", t.letterSpacing);
  add("text-transform", t.transform === void 0 ? void 0 : lit(t.transform));
  add("font-variant-caps", t.caps === void 0 ? void 0 : lit(t.caps));
  add("text-decoration-line", t.decoration === void 0 ? void 0 : lit(t.decoration));
  add("text-indent", t.indent);
  add("text-wrap", t.wrap === void 0 ? void 0 : lit(t.wrap));
  if (size !== null && family !== null) {
    const parts = [style, weight].filter((x) => x !== null);
    out.push({ prop: p(), css: [...parts.map((x) => `var(${x})`), `var(${size})` + (lineHeight !== null ? `/var(${lineHeight})` : ""), `var(${family})`].join(" "), deps: [...parts, size, ...lineHeight !== null ? [lineHeight] : [], family] });
  }
  return out;
}
function textTailwind(t, stem) {
  const out = [], dropped = [];
  const add = (ns, part, v) => {
    if (v) out.push({ prop: tailwindStyleVarName(ns, stem, part), css: v.css, deps: v.deps });
  };
  if (t.size) {
    add("text", void 0, t.size);
    add("text", "line-height", t.lineHeight);
    add("text", "letter-spacing", t.letterSpacing);
    add("text", "font-weight", t.weight);
  } else {
    if (t.lineHeight) dropped.push(`line height ${t.lineHeight.css}`);
    if (t.letterSpacing) dropped.push(`letter spacing ${t.letterSpacing.css}`);
    if (t.weight) dropped.push(`font weight ${t.weight.css}`);
  }
  add("font", void 0, t.family);
  const extras = [
    ...t.italic ? ["italic"] : [],
    ...t.transform !== void 0 ? [t.transform] : [],
    ...t.caps !== void 0 ? [`[font-variant-caps:${t.caps}]`] : [],
    ...t.decoration !== void 0 ? [t.decoration] : [],
    ...t.indent ? [`[text-indent:${t.indent.css}]`] : [],
    ...t.wrap !== void 0 ? [`text-${t.wrap}`] : []
  ];
  return { decls: out, extras, dropped };
}
function effectModel2(s, env, warnings) {
  const what = `effect style "${s.name}"`;
  const m = { shadows: [] };
  const half = (v) => `calc(${v} / 2)`;
  const read = /* @__PURE__ */ new Set();
  for (const e of Array.isArray(s.effects) ? s.effects : []) {
    if (!e || typeof e !== "object") {
      warnings.push(`${what}: an effect that is no object (${JSON.stringify(e ?? null)}) \u2014 left out`);
      continue;
    }
    for (const field2 of Object.keys(e.tokens || {})) for (const name of boundNames(e.tokens, field2)) read.add(name);
    if (e.type === "drop_shadow" || e.type === "inner_shadow") {
      const kind = e.type.replace("_", " "), label = `${what} (a ${kind})`;
      const b = binder(env, label, e.tokens, warnings);
      const hex = normHex(e.color);
      const color = b.value("color", hex ?? void 0, "color");
      if (!color) {
        warnings.push(`${what}: a ${kind} with no readable colour (${JSON.stringify(e.color)}) \u2014 left out`);
        continue;
      }
      if (e.blendMode) warnings.push(`${what}: a ${kind}'s blend mode "${e.blendMode}" has no box-shadow form \u2014 written as a normal shadow`);
      if (e.type === "drop_shadow" && e.behindNode === true) warnings.push(`${what}: a drop shadow that shows behind the layer's own fill \u2014 a box-shadow is never drawn under its box, so it only shows around it`);
      const zeroed = [];
      const len = (field2, said, v, min = -Infinity) => {
        const ok2 = finite2(v) && v >= min, val = b.value(field2, ok2 ? px(v) : "0", "length") ?? lit("0");
        if (!ok2 && v !== void 0 && !val.deps.length) zeroed.push(`${said} ${JSON.stringify(v)}`);
        return val;
      };
      const at = e.offset, isPoint = typeof at === "object" && at !== null;
      if (at !== void 0 && !isPoint) zeroed.push(`offset ${JSON.stringify(at)}`);
      m.shadows.push({ inset: e.type === "inner_shadow", x: len("offsetX", "offset x", isPoint ? e.offset?.x : void 0), y: len("offsetY", "offset y", isPoint ? e.offset?.y : void 0), blur: len("radius", "radius", e.radius, 0), spread: len("spread", "spread", e.spread), color });
      if (zeroed.length) warnings.push(`${what}: a ${kind}'s ${zeroed.join(", ")} is not a length \u2014 written as 0`);
      b.done();
    } else if (e.type === "layer_blur" || e.type === "background_blur") {
      const slot = e.type === "layer_blur" ? "blur" : "backdrop";
      const kind = e.type === "layer_blur" ? "layer blur" : "background blur";
      if (e.blurType === "progressive") {
        warnings.push(`${what}: a progressive ${kind} has no CSS blur() form (a uniform blur would not be it) \u2014 left out`);
        continue;
      }
      if (!finite2(e.radius) || e.radius < 0) {
        warnings.push(`${what}: a ${kind} with no radius${e.radius === void 0 ? "" : ` (${JSON.stringify(e.radius)})`} \u2014 left out`);
        continue;
      }
      const was = m[slot];
      if (was !== void 0) {
        warnings.push(`${what}: a second ${kind} \u2014 the first (${was.css}) is kept`);
        continue;
      }
      const b = binder(env, `${what} (a ${kind})`, e.tokens, warnings);
      m[slot] = b.value("radius", px(e.radius / 2), "half-length", half) ?? lit("0");
      b.done();
    } else {
      warnings.push(`${what}: a ${String(e.type)} effect has no CSS token form \u2014 left out`);
    }
  }
  noteBadBindings(s.tokens, what, warnings);
  const rest = Object.keys(s.tokens || {}).map((field2) => [field2, boundNames(s.tokens, field2).filter((name) => !read.has(name))]);
  const lost = (why) => rest.flatMap(([field2, names]) => names.filter((name) => env.broken(name) === why).map((name) => `${field2} \u2192 '${name}'`));
  noteLost(what, lost("missing"), lost("loose"), warnings);
  env.literalNote(what, Object.fromEntries(rest));
  return m;
}
function effectDecls(m, stem, name) {
  const out = [];
  if (m.shadows.length) {
    const shadows = [...m.shadows].reverse();
    const parts = shadows.map((sh) => [sh.x, sh.y, sh.blur, sh.spread, sh.color]);
    out.push({
      prop: name("shadow", stem),
      css: shadows.map((sh, i) => (sh.inset ? "inset " : "") + (parts[i] ?? []).map((v) => v.css).join(" ")).join(", "),
      deps: [...new Set(parts.flat().flatMap((v) => v.deps))]
    });
  }
  if (m.blur) out.push({ prop: name("blur", stem), css: m.blur.css, deps: m.blur.deps });
  if (m.backdrop) out.push({ prop: name("backdrop-blur", stem), css: m.backdrop.css, deps: m.backdrop.deps });
  return out;
}
var sig = (u) => JSON.stringify([u.build("\0").map((d) => [d.prop, d.css]), u.extras]);
function planStems(units, env, warnings) {
  const out = [];
  for (const kind of ["text", "effect"]) {
    const groups = /* @__PURE__ */ new Map();
    for (const u of units) if (u.kind === kind) {
      const g = groups.get(u.stem);
      if (g) g.push(u);
      else groups.set(u.stem, [u]);
    }
    const taken = new Set(groups.keys());
    for (const [stem, list] of groups) {
      const byKey = /* @__PURE__ */ new Map();
      list.forEach((u, i) => byKey.set(u.key !== null ? "k:" + u.key : "i:" + i, u));
      const members = [...byKey.values()];
      const first = members[0];
      if (first === void 0) continue;
      if (members.length === 1) {
        out.push(first);
        continue;
      }
      const names = members.map((u) => `'${u.name}'`).join(", ");
      if (members.every((u) => sig(u) === sig(first))) {
        out.push(first);
        warnings.push(`${members.length} Figma ${kind} styles (${names}) fold onto one name in ${env.file} and hold the same values \u2014 written ONCE, as ${first.build(stem)[0]?.prop ?? stem}`);
        continue;
      }
      const exact = members.filter((u) => styleStemExact(u.name, env.file));
      const exactOne = exact.length === 1 ? exact[0] : void 0;
      const keeper = exactOne && members.filter((u) => u.name === exactOne.name).length === 1 ? exactOne : null;
      const as = [];
      for (const u of members) {
        if (u !== keeper) {
          const tag = keyTag(u.key);
          let next = tag !== null ? disambiguated(stem, tag, "css") : "";
          for (let n = 2; next === "" || taken.has(next); n++) next = disambiguated(tag !== null ? disambiguated(stem, tag, "css") : stem, String(n), "css");
          taken.add(next);
          u.stem = next;
        }
        out.push(u);
        as.push(`'${u.name}' ${u.build(u.stem)[0]?.prop ?? u.stem}`);
      }
      warnings.push(`${members.length} different Figma ${kind} styles (${names}) fold onto one name in ${env.file} and DIFFER \u2014 none is dropped, each keeps its own name: ${as.join(" / ")}. The name spelled exactly as written keeps the plain one; the others carry their key (a counter without one).`);
    }
  }
  return out.sort((a, b) => a.kind === b.kind ? units.indexOf(a) - units.indexOf(b) : a.kind === "text" ? -1 : 1);
}
function webStyles(text, effects, env) {
  const warnings = [], units = [];
  const tw = env.file === "theme.css";
  const named = (s, kind) => {
    if (!s || typeof s !== "object") return false;
    if (typeof s.name === "string" && segs(s.name).length) return true;
    warnings.push(`a${kind === "effect" ? "n" : ""} ${kind} style without a name (${JSON.stringify(s.name ?? null)}) \u2014 left out`);
    return false;
  };
  for (const s of text || []) {
    if (!named(s, "text")) continue;
    const m = textModel2(s, env, warnings);
    const t = tw ? textTailwind(m, "x") : null;
    if (t && t.dropped.length) warnings.push(`text style "${s.name}" has no font size, so theme.css has no text-figma-\u2026 key for it and leaves out what that key carries: ${t.dropped.join(", ")}`);
    units.push({
      kind: "text",
      name: s.name,
      key: typeof s.key === "string" && s.key ? s.key : null,
      stem: styleStem(s.name, env.file),
      extras: t ? t.extras : [],
      build: (stem) => tw ? textTailwind(m, stem).decls : textCss(m, stem)
    });
  }
  for (const s of effects || []) {
    if (!named(s, "effect")) continue;
    const m = effectModel2(s, env, warnings);
    units.push({
      kind: "effect",
      name: s.name,
      key: typeof s.key === "string" && s.key ? s.key : null,
      stem: styleStem(s.name, env.file),
      extras: [],
      build: (stem) => effectDecls(m, stem, tw ? tailwindStyleVarName : cssStyleVarName)
    });
  }
  const decls = [], legend = [], held = new Map(env.holders);
  const heldClass = /* @__PURE__ */ new Map();
  const hold = (prop, who) => {
    held.set(prop, who);
    if (tw) {
      for (const c of tailwindClasses(prop)) if (!heldClass.has(c)) heldClass.set(c, who);
    }
  };
  for (const [prop, who] of env.holders) hold(prop, who);
  const needExtras = [];
  for (const u of planStems(units, env, warnings)) {
    const who = `${u.kind} style '${u.name}'`;
    let rows = u.build(u.stem);
    if (!rows.length) {
      warnings.push(`${u.kind} style "${u.name}": nothing ${env.file} can hold (${u.kind === "text" ? "no font size or family" : "no shadow or blur"}) \u2014 left out`);
      continue;
    }
    const clash = (list) => {
      for (const d of list) {
        const h = held.get(d.prop);
        if (h !== void 0) return `${d.prop} in ${env.file}, the name of ${h}`;
        for (const c of tw ? tailwindClasses(d.prop) : []) {
          const by = heldClass.get(c);
          if (by !== void 0) return `${d.prop} in ${env.file}, whose class ${c} ${by} gives too (Tailwind applies only one of them)`;
        }
      }
      return null;
    };
    const hit = clash(rows);
    if (hit) {
      const base = disambiguated(u.stem, "style", "css");
      let stem = base;
      for (let n = 2; clash(u.build(stem)); n++) stem = disambiguated(base, String(n), "css");
      u.stem = stem;
      rows = u.build(stem);
      warnings.push(`${who} would be written as ${hit}: that one keeps it, and the style is written under ${rows[0]?.prop ?? stem}${rows.length > 1 ? " (all its properties)" : ""}`);
    }
    for (const d of rows) {
      hold(d.prop, who);
      decls.push(d);
    }
    if (tw) {
      const classes = rows.filter((d) => !/--[a-z-]+$/.test(d.prop.slice(2))).map((d) => d.prop.slice(2));
      legend.push(`${commentText(u.name)}: ${[...classes, ...u.extras].join(" ")}`);
      if (u.extras.length) needExtras.push(u.name);
    }
  }
  if (needExtras.length) {
    warnings.push(`theme.css: ${needExtras.length} text style(s) have italic, case, decoration, indent or wrap, which no Tailwind theme key holds (${needExtras.slice(0, 4).map((x) => `'${x}'`).join(", ")}${needExtras.length > 4 ? `, \u2026 +${needExtras.length - 4} more` : ""}) \u2014 the comment at the top of theme.css lists, per style, the classes to add beside text-figma-\u2026`);
  }
  return { decls, warnings, legend };
}

// design-to-code/token-renames.ts
var CSS_WORDS = new RegExp(String.raw`${CUSTOM_PROPERTY}|(?<=\[)data-theme[\w-]*`, "g");
var CSS_VALUE = /\s*:([^;}]*)/y;
var NATIVE_WORDS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|\n|[A-Za-z_]\w*/g;
function namesIn(text, kind) {
  const out = /* @__PURE__ */ new Map();
  const of = (name) => getOrInit(out, name, () => []);
  if (kind === "resolver") {
    for (const m of text.matchAll(/"(tokens\/[^"\n]+)"/g)) of(m[1] ?? "");
  } else if (kind === "css") {
    const code = text.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"/g, (m) => m.startsWith("/*") ? " " : m);
    const bare = code.replace(/"(?:[^"\\\n]|\\.)*"/g, (m) => " ".repeat(m.length));
    for (const m of bare.matchAll(CSS_WORDS)) {
      const said = of(m[0]), end = CSS_VALUE.lastIndex = m.index + m[0].length, value = CSS_VALUE.exec(bare);
      if (value) said.push(code.slice(end, end + value[0].length).trim().slice(1).trim());
    }
  } else {
    let code = false, declared = null, above = null;
    let top = false, around = [];
    const say = (name, c) => {
      for (const key of [name, ...around.map((a) => `${a}.${name}`)]) of(key).push(c);
    };
    for (const { 0: t, index } of text.matchAll(NATIVE_WORDS)) {
      if (t.startsWith("/")) {
        const c = t.replace(/^\/[/*]+|\*\/$/g, "").trim();
        if (!code) above = c;
        else if (declared !== null) say(declared, c);
      } else if (t === "\n") {
        if (code) above = null;
        code = top = false;
        declared = null;
      } else if (!t.startsWith('"')) {
        of(t);
        if (!code && (index === 0 || text[index - 1] === "\n")) {
          top = true;
          around = [];
        }
        if (top) around.push(t);
        code = true;
        if (declared === null && /^ ?[:=;]/.test(text.slice(index + t.length, index + t.length + 2))) {
          declared = t;
          if (above !== null) say(t, above);
        }
      }
    }
  }
  return out;
}
var wordOf = (r) => r.word ?? r.name;
var NOTED = /^(?:$| — (?:drop shadows|inner shadows|layer blur|background blur)$| · (?:"|Figma case: |Figma decoration: |not part of a text style: ))/;
var typesAround = (x) => {
  const type = x.name.slice(0, x.name.length - wordOf(x).length);
  return [type, type.charAt(0).toUpperCase() + type.slice(1)];
};
function renamesOf(before, now, old, text, sameCatalog = false) {
  const rows = now.flatMap((n, i) => {
    const b = before[i];
    return n && b && !n.inUse && text.has(wordOf(n)) ? [{ b, n, changed: b.name !== n.name }] : [];
  });
  const inUse = new Set(now.flatMap((n) => n && n.inUse ? [wordOf(n)] : []));
  const earlierWords = new Set(before.flatMap((b) => b ? [wordOf(b)] : []));
  const changed = rows.filter((r) => r.changed);
  const isOf = (r, word) => {
    if (!r.n.commented) {
      const said = old.get(word)?.[0];
      return said !== void 0 && said === text.get(wordOf(r.n))?.[0];
    }
    const name = commentText(r.n.figma).trim();
    const types = [...word === wordOf(r.n) ? typesAround(r.n) : [], ...word !== wordOf(r.n) || word === wordOf(r.b) ? typesAround(r.b) : []];
    return types.some((type) => (old.get(type + word) ?? []).some((c) => c.startsWith(name) && NOTED.test(c.slice(name.length))));
  };
  if (sameCatalog && changed.every((r) => old.has(wordOf(r.n)) && (!r.n.commented || isOf(r, wordOf(r.n))))) return [];
  const spellings = (r) => [wordOf(r.b), ...sameCatalog && !r.n.commented ? [] : r.b.also ?? []];
  const owners = /* @__PURE__ */ new Map(), called = /* @__PURE__ */ new Map(), together = /* @__PURE__ */ new Map();
  for (const r of rows) {
    getOrInit(owners, wordOf(r.n), () => []).push(r);
    for (const x of [wordOf(r.n), ...spellings(r)]) getOrInit(called, x, () => /* @__PURE__ */ new Set()).add(r);
    if (r.n.commented) getOrInit(together, r.b.name, () => []).push(r);
  }
  const theirs = /* @__PURE__ */ new Map();
  const meant = (word) => getOrInit(theirs, word, () => [...called.get(word) ?? []].filter((o) => isOf(o, word)));
  const written = (r, word) => isOf(r, word) || ![wordOf(r.n), ...spellings(r)].some((x) => x !== word && isOf(r, x)) && meant(word).some((o) => o !== r && o.b.name === r.b.name);
  const earlier = (r, word) => (together.get(r.b.name) ?? []).some((o) => isRespelled(o.n.figma) && (sameCatalog ? written(o, word) : isOf(o, word)));
  const answers = /* @__PURE__ */ new Map();
  const claim = (r, word) => {
    const known = getOrInit(answers, r, () => /* @__PURE__ */ new Map()), have = known.get(word);
    if (have !== void 0) return have;
    known.set(word, "no");
    const answer = judged(r, word);
    known.set(word, answer);
    return answer;
  };
  const wasElsewhere = (o, word) => o.changed && spellings(o).some((x) => x !== word && old.has(x) && claim(o, x) === "yes");
  const judged = (r, word) => {
    if (r.n.commented) return !written(r, word) ? "no" : earlier(r, word) ? "yes" : "maybe";
    if (sameCatalog) return "yes";
    const mine = isOf(r, word), another = () => meant(word).length > (mine ? 1 : 0);
    if (word === wordOf(r.n)) return !mine && another() ? "no" : "maybe";
    const others = owners.get(word) ?? [];
    if (others.length && others.every((o) => wasElsewhere(o, word))) return "yes";
    const stylesType = inUse.has(word) && !earlierWords.has(wordOf(r.n));
    if (old.has(wordOf(r.n)) && (others.length > 0 || stylesType || isOf(r, wordOf(r.n)) && !mine)) return "no";
    if (another() && !mine) return "no";
    return isRespelled(r.n.figma) && (!others.length || mine !== another()) ? "yes" : "maybe";
  };
  const byWord = /* @__PURE__ */ new Map();
  for (const r of rows) {
    for (const word of new Set(spellings(r))) {
      const is = old.has(word) ? claim(r, word) : "no";
      if (is === "no") continue;
      getOrInit(byWord, r.b.name.slice(0, r.b.name.length - wordOf(r.b).length) + word, () => []).push({ r, word, sure: is === "yes" });
      break;
    }
  }
  const isOld = [...byWord.values()].some((claims) => claims.some((c) => c.sure && c.r.changed && c.word !== wordOf(c.r.n)));
  const renames = [];
  for (const [from, claims] of byWord) {
    const sure = claims.filter((c) => c.sure), those = sure.length ? sure : isOld ? claims : [];
    const to = /* @__PURE__ */ new Map();
    for (const { r } of those) getOrInit(to, r.n.name, () => /* @__PURE__ */ new Set()).add(r.n.figma);
    if (to.size < 2 && those.every((c) => c.r.n.name === from || c.word === wordOf(c.r.n))) continue;
    renames.push({ from, now: [...to].map(([name, figma]) => ({ to: name, figma: [...figma] })), reused: text.has(from) });
  }
  return inOrder(renames);
}
function inOrder(renames) {
  const byFrom = new Map(renames.map((r) => [r.from, r])), members = /* @__PURE__ */ new Map();
  const typeOf = (name) => name.includes(".") && !name.includes("/") ? name.slice(0, name.indexOf(".")) : null;
  for (const r of renames) {
    const type = typeOf(r.from);
    if (type !== null) getOrInit(members, type, () => []).push(r);
  }
  const first = (r) => [r.from, ...r.now.map((n) => n.to)].flatMap((name) => {
    const type = typeOf(name);
    return [byFrom.get(name), ...type !== null ? [name === r.from ? void 0 : byFrom.get(type)] : typeOf(r.from) === null ? members.get(name) ?? [] : []];
  }).filter((q) => q !== void 0 && q !== r);
  const out = [], open = [], at = /* @__PURE__ */ new Map(), done = /* @__PURE__ */ new Set();
  const visit = (r) => {
    const mine = at.size;
    let least = mine;
    at.set(r, mine);
    open.push(r);
    for (const q of first(r)) if (!done.has(q)) least = Math.min(least, at.get(q) ?? visit(q));
    if (least === mine) {
      const group = open.splice(open.indexOf(r));
      group.forEach((g) => done.add(g));
      out.push(group);
    }
    return least;
  };
  const rank = (r) => r.now.length > 1 ? 0 : typeOf(r.from) !== null ? 1 : 2;
  for (const r of [...renames].sort((a, b) => rank(a) - rank(b))) if (!at.has(r)) visit(r);
  return out;
}
var renameCount = (renames) => renames.flat().reduce((n, r) => n + (r.now.length > 1 ? r.now.reduce((k, x) => k + x.figma.length, 0) : 1), 0);
function renameNote(file, kind, renames) {
  if (!renames.length) return [];
  const out = [`note  ${renameCount(renames)} name(s) in '${file}' changed: names that are not in English now keep their meaning. ` + (kind === "resolver" ? "The JSON files have their new names; those under the old ones are still there, delete them:" : `Change them in your code, in the plans' codeToken (design/plan/) and in code-map.json. Replace whole names only, in this order${kind === "native" ? " (a token is given with its type; the code can read it through another object)" : file.endsWith("theme.css") ? " (a class has the part after the first word: bg-figma-\u2026)" : ""}:`)];
  const named = (figma) => figma.map((f) => `'${commentText(f)}'`).join(", ");
  let plain = true;
  const say = (r) => {
    const [only] = r.now;
    if (r.now.length === 1 && only) {
      if (!plain) out.push("      Then:");
      plain = true;
      out.push(`        ${r.from} -> ${only.to}` + (kind !== "resolver" ? `  (${named(only.figma)})` : r.reused ? "  (the old name is another collection's file now: keep that one)" : ""));
      return;
    }
    plain = false;
    const all = r.now.flatMap((n) => n.figma.map((f) => `        ${named([f])} is ${n.to}`));
    out.push(`      ${r.from} was one name for ${all.length} tokens, so it cannot be found and replaced. Look at each place that uses it, and take the one Figma has there:`, ...all);
  };
  for (const group of renames) {
    if (group.length > 1) {
      out.push(`      The next ${group.length} old names are also new names of each other, so no order is safe. Change all of them in one step, or give each a name of its own first (${group.map((r) => r.from).join(", ")}):`);
      plain = true;
    }
    group.forEach(say);
    if (group.length > 1) plain = false;
  }
  return out;
}

// bridge/src/hash.ts
import crypto from "node:crypto";
var sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

// bridge/src/atomic-write.ts
import fs3 from "node:fs";
var RENAME_RETRY_MS = 2e3;
var RENAME_TRANSIENT = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);
var sleeper = new Int32Array(new SharedArrayBuffer(4));
function renameOver(from, to) {
  const t0 = Date.now();
  for (let delay = 5; ; delay = Math.min(delay * 2, 100)) {
    try {
      fs3.renameSync(from, to);
      return;
    } catch (e) {
      const code = errCode(e);
      if (process.platform !== "win32" || code === void 0 || !RENAME_TRANSIENT.has(code) || Date.now() - t0 >= RENAME_RETRY_MS) throw e;
      let dir = false;
      try {
        dir = fs3.statSync(to).isDirectory();
      } catch {
      }
      if (dir) throw e;
      Atomics.wait(sleeper, 0, 0, delay);
    }
  }
}

// bridge/src/css-styles.ts
var CSS_STYLES_NOTE = "/* Figma text and effect styles, not variables (from the style files beside the catalog). */";
var cssStylesEnd = (lines) => `/* End of the Figma styles: ${lines} lines. */`;
var VAR = "var\\(--[^\\s()]+\\)";
var NUM2 = "-?\\d+(?:\\.\\d+)?";
var LEN = `(?:0|${NUM2}px|${VAR})`;
var SHADOW = `(?:inset )?${LEN} ${LEN} ${LEN} ${LEN} (?:#[0-9a-f]{6}(?:[0-9a-f]{2})?|${VAR})`;
var whole = (re) => new RegExp(`^(?:${re})$`);
var LENGTH = whole(LEN);
var WEIGHT = whole(`${NUM2}|${VAR}`);
var LINE_HEIGHT = whole(`normal|${NUM2}|${LEN}`);
var SPACING = whole(`${NUM2}em|${LEN}`);
var SHADOWS = whole(`${SHADOW}(?:, ${SHADOW})*`);
var BLUR = whole(`${LEN}|calc\\(${VAR} / 2\\)`);
var SHORTHAND = whole(`(?:${VAR} ){1,3}${VAR}|${VAR}/${VAR} ${VAR}|(?:${VAR} ){1,2}${VAR}/${VAR} ${VAR}`);

// design-to-code/tokens.ts
var isLeaf = (n) => n !== void 0 && n.$value !== void 0;
var round2 = (x) => Math.round(x * 1e4) / 1e4;
var dtcgRef = (tokenName) => "{" + segs(tokenName).join(".") + "}";
function identityOf(v) {
  if (v && typeof v.key === "string" && v.key) return "k:" + v.key;
  return "n:" + String(v && v.collection || "") + "\0" + String(v && v.name || "");
}
var shortKey = (v) => v ? keyTag(v.key) : null;
var foldedSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
var suffixSlug = (s) => foldedSlug(asciiFold(String(s || "")));
function equivalentVars(a, b, collections, resolver, ctx = { memo: /* @__PURE__ */ new Map(), assumed: null }) {
  if (a.type !== b.type || (a.extensions || []).length !== (b.extensions || []).length) return false;
  const pair = identityOf(a) + "" + identityOf(b);
  const known = ctx.memo.get(pair);
  if (known !== void 0) return known;
  if (ctx.assumed) {
    if (ctx.assumed.has(pair)) return true;
    ctx.assumed.add(pair);
    const r2 = sameModeValues(a, b, collections, resolver, ctx);
    if (!r2) ctx.memo.set(pair, false);
    return r2;
  }
  const assumed = /* @__PURE__ */ new Set([pair]);
  const r = sameModeValues(a, b, collections, resolver, { memo: ctx.memo, assumed });
  if (r) for (const p of assumed) ctx.memo.set(p, true);
  else ctx.memo.set(pair, false);
  return r;
}
function sameModeValues(a, b, collections, resolver, ctx) {
  const sameTarget = (x, y) => {
    if (!resolver) return x === y;
    const tx = resolver.target(x, a), ty = resolver.target(y, b);
    if (!tx || !ty) return !tx && !ty && x === y;
    return tx === ty || identityOf(tx) === identityOf(ty) || x === y && equivalentVars(tx, ty, collections, resolver, ctx);
  };
  const sameHalf = (x, y) => isAlias(x) && isAlias(y) ? sameTarget(x.aliasOf, y.aliasOf) : !isAlias(x) && !isAlias(y) && JSON.stringify(x) === JSON.stringify(y);
  const sameValue = (x, y) => {
    if (isComposed(x) && isComposed(y)) return sameHalf(x.composed.color, y.composed.color) && sameHalf(x.composed.opacity, y.composed.opacity);
    if (isComposed(x) || isComposed(y)) return false;
    return sameHalf(x, y);
  };
  const ba = baseValue(a, collections), bb = baseValue(b, collections);
  if (!sameValue(ba, bb)) return false;
  const at = (v, base, m) => {
    const x = (v.values || {})[m];
    return x === void 0 ? base : x;
  };
  for (const m of /* @__PURE__ */ new Set([...Object.keys(a.values || {}), ...Object.keys(b.values || {})])) if (!sameValue(at(a, ba, m), at(b, bb, m))) return false;
  const extB = [...b.extensions || []];
  for (const ea of a.extensions || []) {
    const i = extB.findIndex((eb2) => sameExtensionCollection(ea, eb2));
    const eb = extB[i];
    if (!eb) return false;
    extB.splice(i, 1);
    const oa = new Set(ea.overrides || []), ob = new Set(eb.overrides || []);
    if (oa.size !== ob.size || [...oa].some((m) => !ob.has(m))) return false;
    const va = ea.values || {}, vb = eb.values || {};
    for (const m of /* @__PURE__ */ new Set([...Object.keys(va), ...Object.keys(vb)])) {
      if (va[m] === void 0 !== (vb[m] === void 0) || !sameValue(va[m], vb[m])) return false;
    }
  }
  return true;
}
var sameExtensionCollection = (x, y) => x.collectionKey && y.collectionKey ? x.collectionKey === y.collectionKey : x.collection === y.collection;
function planIds(vars, idOf, suffix, collections, output, exact) {
  const groups = /* @__PURE__ */ new Map();
  for (const v of vars) {
    const id = idOf(v);
    if (id == null) continue;
    getOrInit(groups, id, () => []).push(v);
  }
  const ids = /* @__PURE__ */ new Map(), canonical = /* @__PURE__ */ new Map(), notes = [];
  const taken = new Set(groups.keys());
  const resolver = variableResolver({ variables: vars, collections });
  const memo = /* @__PURE__ */ new Map();
  for (const [id, list] of groups) {
    const byIdent = /* @__PURE__ */ new Map();
    for (const v of list) byIdent.set(identityOf(v), v);
    const members = [...byIdent.values()];
    const clusters = [];
    for (const v of members) {
      const c = clusters.find((cl) => equivalentVars(cl[0], v, collections, resolver, { memo, assumed: null }));
      if (c) c.push(v);
      else clusters.push([v]);
    }
    const onlyCluster = clusters.length === 1 ? clusters[0] : void 0;
    if (onlyCluster) {
      for (const v of list) ids.set(v, id);
      canonical.set(onlyCluster[0], id);
      if (members.length > 1) notes.push({ output, id, differ: false, members: members.map((v) => ({ v, id })) });
      continue;
    }
    const assigned = /* @__PURE__ */ new Map(), memberIds = [];
    const exactOnes = exact ? members.filter((v) => exact(v)) : [];
    const exactOne = exactOnes.length === 1 ? exactOnes[0] : void 0;
    const keeper = exactOne && members.filter((v) => v.name === exactOne.name).length === 1 ? exactOne : null;
    for (const v of members) {
      if (v === keeper) {
        assigned.set(identityOf(v), id);
        canonical.set(v, id);
        memberIds.push({ v, id });
        continue;
      }
      const s = shortKey(v) || foldedSlug(v.collection) || "alt";
      let nid = suffix(id, s);
      for (let n = 2; taken.has(nid); n++) nid = suffix(id, s + "-" + n);
      taken.add(nid);
      assigned.set(identityOf(v), nid);
      canonical.set(v, nid);
      memberIds.push({ v, id: nid });
    }
    for (const v of list) {
      const got = assigned.get(identityOf(v));
      if (got !== void 0) ids.set(v, got);
    }
    notes.push({ output, id, differ: true, members: memberIds });
  }
  return { id: (v) => ids.get(v), canonical, notes, vars: resolver };
}
function aliasTargetId(plan, name, referrer, warn, who) {
  const v = plan.vars.target(name, referrer);
  const id = v ? plan.id(v) : void 0;
  if (!v || id === void 0) return null;
  const cands = plan.vars.candidates(name, referrer).filter((c) => plan.id(c) !== void 0);
  if (warn && new Set(cands.map((c) => plan.id(c))).size > 1) {
    warn(`${who !== void 0 ? `${who}: its variable` : `alias '${referrer ? referrer.name : "?"}' ->`} '${name}' is AMBIGUOUS: the export names an alias target by name, and ${cands.length} different variables are called '${name}' (${cands.map((c) => (shortKey(c) ? "key " + shortKey(c) + "\u2026" : "'" + (c.collection ?? "") + "'") + " " + JSON.stringify(c.values)).join(", ")}) \u2014 pointed at ${id}; confirm in Figma which one it really ${who !== void 0 ? "is" : "aliases"}`);
  }
  return { v, id };
}
function aliasTarget(plan, name, referrer) {
  const t = aliasTargetId(plan, name, referrer);
  return t ? t.v : null;
}
var aliasIds = (plan, referrer, raw) => aliasNames(raw).flatMap((name) => aliasTargetId(plan, name, referrer)?.id ?? []);
function collisionMessages(notes, opts) {
  const sources = opts && opts.sources || null;
  const bySet = /* @__PURE__ */ new Map();
  for (const n of notes) {
    const k = (n.differ ? "D" : "S") + n.members.map((m) => identityOf(m.v)).sort().join("|");
    const group = bySet.get(k);
    if (group) group.push(n);
    else bySet.set(k, [n]);
  }
  const out = [];
  for (const group of bySet.values()) {
    const first = group[0];
    const members = first.members.map((m) => m.v);
    const names = [...new Set(members.map((v) => v.name))];
    const who = (v) => {
      const k = shortKey(v);
      const where2 = k && sources ? sources.get(String(v.key)) : null;
      return (k ? `key ${k}\u2026` : `'${v.collection || ""}'`) + ` = ${JSON.stringify(v.values || {})}` + (where2 && where2.length ? ` (from ${where2.join(", ")})` : "");
    };
    const m0 = members[0];
    const oneColl = m0 !== void 0 && members.every((v) => v.collection === m0.collection) && m0.collection;
    const subject = names.length === 1 ? `${members.length} different Figma variables share the name '${names[0]}'${oneColl ? ` (collection '${oneColl}')` : ""}` : `${members.length} different Figma variables (${names.map((n) => `'${n}'`).join(", ")}) fold onto one identifier`;
    const where = group.map((n) => `${n.output} ${n.members.map((m) => m.id).join(" / ")}`).join("; ");
    if (first.differ) {
      out.push(`${subject} and resolve DIFFERENTLY \u2014 none is dropped, each keeps its own name: ${members.map(who).join(" vs ")}. Emitted as: ${where}. ` + (names.length === 1 ? `Pick by key, never by name. A screen's own .vars.json usually carries only one of them under the plain name \u2014 generate that screen's theme from it (or from design-system/tokens.json), not from the merged variables.json.` : `The name spelled exactly as the identifier keeps it; a name that only reached it once its other characters were changed carries its key.`));
    } else {
      out.push(`${subject} but resolve identically in every mode \u2014 emitted ONCE: ${members.map(who).join(" and ")} \u2192 ${where}.`);
    }
  }
  return out;
}
var WEB_FULL_ROUND = 9999;
var webNumber = (v, raw) => isSentinel(v, raw) ? WEB_FULL_ROUND : raw;
var isHexish = (v) => typeof v === "string" && /^#/.test(v);
var isScalar = (v) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
function aliasNames(v) {
  if (isAlias(v)) return [v.aliasOf];
  if (!isComposed(v)) return [];
  const out = [];
  if (isAlias(v.composed.color)) out.push(v.composed.color.aliasOf);
  if (isAlias(v.composed.opacity)) out.push(v.composed.opacity.aliasOf);
  return out;
}
var CSS_UNSAFE = /[\0\\\n\r\f;{}]/g;
var hexEsc = (c) => "\\" + (c.codePointAt(0) ?? 0).toString(16) + " ";
var NAME_START = String.raw`(?:(?<=<!--)|(?<![-\w#@\u0080-\uffff]|\\[0-9a-f]+ ))`;
var NAME_CHAR2 = String.raw`(?:[-\w\u0080-\uffff]|\\[0-9a-f]+ )`;
var IDENT = String.raw`(?:--|-?(?:[a-z_\u0080-\uffff]|\\[0-9a-f]+ ))${NAME_CHAR2}*(?!${NAME_CHAR2})`;
var CSS_URL_OPEN = new RegExp(String.raw`${NAME_START}url\((?!\s*["'])`, "iy");
var CSS_URL = /url\([ \t]*(?:\\[0-9a-f]+ |[^"'()\\\x00-\x20\x7f])*[ \t]*\)/iy;
var CSS_CALL_OPEN = new RegExp(String.raw`${NAME_START}(var|env|attr|if|--${NAME_CHAR2}+)\(`, "iy");
var ATTR_TYPE = String.raw`(?:<(?:length|number|percentage|length-percentage|color|image|integer|angle|time|resolution|transform-function|custom-ident|string)>[+#]?|<transform-list>|(?!(?:initial|inherit|unset|revert|revert-layer|revert-rule|default)[ \t|)+#])${IDENT}[+#]?)`;
var CSS_CALL_HEAD = {
  var: new RegExp(String.raw`[ \t]*--${NAME_CHAR2}+[ \t]*(?=[,)])`, "iy"),
  env: new RegExp(String.raw`[ \t]*${IDENT}(?:[ \t]*(?:\+?\d+|-0+)(?!\d))*[ \t]*(?=[,)])`, "iy"),
  attr: new RegExp(String.raw`[ \t]*${IDENT}(?:[ \t]*%(?=[,)])|[ \t]+${IDENT}|[ \t]+type\([ \t]*(?:\*|${ATTR_TYPE}(?:[ \t]*\|[ \t]*${ATTR_TYPE})*)[ \t]*\))?[ \t]*(?=[,)])`, "iy")
};
var CSS_BAD_ARG = new RegExp(String.raw`,[ \t]*[,)]|[(,][ \t]*--${NAME_CHAR2}+[ \t]*:`, "iy");
var IF_TEST = String.raw`(?:${IDENT})?\(\)`;
var CSS_IF_TEST = new RegExp(String.raw`^[ \t]*(?:else|not[ \t]+${IF_TEST}|${IF_TEST}(?:(?:[ \t]*and[ \t]+${IF_TEST})*|(?:[ \t]*or[ \t]+${IF_TEST})*))[ \t]*$`, "i");
var CSS_QUERY_OPEN = /(?<=(?:^|[ \t])(?<!\\[0-9a-f]+ ))(?:style|supports|media)$/i;
var CSS_QUERY_TESTS = new RegExp(String.raw`^[ \t]*(?:not[ \t]+)?${IF_TEST}`, "i");
var queryRest = (op) => String.raw`(?:[ \t]*${op}[ \t]+${IF_TEST})*(?:[ \t]*${op}(?!${NAME_CHAR2}|\(|[ \t]+${IF_TEST}).*)?`;
var CSS_QUERY_OK = new RegExp(String.raw`^[ \t]*(?:not[ \t]+${IF_TEST}|${IF_TEST}(?:${queryRest("and")}|${queryRest("or")}))[ \t]*$`, "i");
var CSS_COMPARES = new RegExp(String.raw`(?:[<=]|(?<!(?<!${NAME_CHAR2})--)>)=?[ \t]*[^ \t=]`);
var queryDropped = (query, text, held) => CSS_QUERY_TESTS.test(text) && !CSS_QUERY_OK.test(text) && !(query === "style" && CSS_COMPARES.test(text) && cssBareBangs(held) !== null);
function cssBareBangs(s) {
  const open = [], bangs = [];
  for (let i = 0; i < s.length; i++) {
    const top = open.at(-1), inTest = top?.inTest || top?.test !== void 0;
    CSS_URL_OPEN.lastIndex = CSS_URL.lastIndex = CSS_CALL_OPEN.lastIndex = i;
    const joined = bangs.at(-1) === i - 1;
    if (!joined && CSS_URL_OPEN.test(s)) {
      if (!CSS_URL.test(s)) return null;
      if (top?.test !== void 0) top.test += "'";
      i = CSS_URL.lastIndex - 1;
      continue;
    }
    const name = joined || inTest ? void 0 : CSS_CALL_OPEN.exec(s)?.[1]?.toLowerCase();
    if (name) {
      i = CSS_CALL_OPEN.lastIndex - 1;
      const head = CSS_CALL_HEAD[name], list = name.startsWith("--");
      CSS_BAD_ARG.lastIndex = i;
      if (list && CSS_BAD_ARG.test(s)) return null;
      if (head) {
        head.lastIndex = i + 1;
        const [held] = head.exec(s) ?? [];
        if (held === void 0 || /<[a-z-]*[A-Z]|[^ \t][ \t]+(?:number|raw-string)[ \t]+$/.test(held)) return null;
        i = head.lastIndex - 1;
      }
      open.push({ close: ")", value: true, list, isIf: name === "if", test: name === "if" ? "" : void 0 });
      continue;
    }
    const ch = s.charAt(i), at = i;
    CSS_BAD_ARG.lastIndex = i;
    if (ch === '"' || ch === "'") {
      i = s.indexOf(ch, i + 1);
      if (i < 0) return null;
    } else if (ch === "(") {
      const query = top?.isIf ? CSS_QUERY_OPEN.exec(top.test ?? "")?.[0].toLowerCase() : void 0;
      open.push({ close: ")", inTest, query, from: i + 1, test: query && "" });
    } else if (ch === "[") open.push({ close: "]", inTest });
    else if (ch === ")" || ch === "]") {
      if (top?.close !== ch) return null;
      if (top.test !== void 0 && (!top.query || queryDropped(top.query, top.test, s.slice(top.from, i)))) return null;
      open.pop();
      const outer = open.at(-1);
      if (outer?.test !== void 0) outer.test += ch === ")" ? "()" : "[]";
      continue;
    } else if (ch === "," && top?.list && CSS_BAD_ARG.test(s)) return null;
    else if (ch === ":" && top?.isIf && top.test !== void 0) {
      if (!CSS_IF_TEST.test(top.test)) return null;
      top.test = void 0;
    } else if (s.startsWith("<!--", i)) i += 3;
    else if (ch === "!" && top?.test === void 0 && (top ? top.value : true)) bangs.push(i);
    if (top?.test !== void 0 && ch !== "(" && ch !== "[") top.test += i > at ? "'" : ch;
  }
  return open.length ? null : bangs;
}
var cssNeedsEscape = (s) => typeof s === "string" && cssEscapeText(s) !== s;
var CSS_ATTR_UNSAFE = /["\\\n\r\f]/g;
var cssAttrEscape = (s) => String(s).replace(CSS_ATTR_UNSAFE, hexEsc);
var cssAttrNeedsEscape = (s) => cssAttrEscape(s) !== String(s);
function cssEscapeText(s) {
  const raw = String(s);
  let out = raw.replace(CSS_UNSAFE, hexEsc);
  out = out.replace(/\/\*/g, "/" + hexEsc("*")).replace(/\*\//g, hexEsc("*") + "/");
  for (; ; ) {
    const bangs = cssBareBangs(out);
    if (bangs === null) return out.replace(/[()[\]"'!]/g, hexEsc);
    if (!bangs.length) return out;
    for (const i of bangs.reverse()) out = out.slice(0, i) + hexEsc("!") + out.slice(i + 1);
  }
}
var isP3 = (colorProfile) => colorProfile === "display_p3" || colorProfile === "display-p3";
function hexToColorValue(hex, colorProfile) {
  const e = normHex(hex);
  if (!e) return null;
  const n = (i) => parseInt(e.slice(i, i + 2), 16) / 255;
  const value = { colorSpace: isP3(colorProfile) ? "display-p3" : "srgb", components: [round2(n(1)), round2(n(3)), round2(n(5))] };
  if (e.length === 9) value.alpha = round2(n(7));
  value.hex = e.slice(0, 7);
  return value;
}
var DTCG_TYPE = { COLOR: "color", FLOAT: "number", STRING: "string" };
var EMITTED_TYPES = /* @__PURE__ */ new Set(["COLOR", "FLOAT", "STRING", "BOOLEAN"]);
var emitted = (v) => EMITTED_TYPES.has(v.type);
function dtcgValue(type, raw, colorProfile, dimension, ref) {
  if (isAlias(raw)) return ref ? ref(raw.aliasOf) : dtcgRef(raw.aliasOf);
  if (isComposed(raw)) {
    const { color } = raw.composed;
    return isAlias(color) ? ref ? ref(color.aliasOf) : dtcgRef(color.aliasOf) : hexToColorValue(color, colorProfile);
  }
  if (!isScalar(raw)) return null;
  if (dimension) {
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) ? { value: n, unit: "px" } : raw;
  }
  const c = type === "COLOR" && isHexish(raw) ? hexToColorValue(raw, colorProfile) : null;
  return c || raw;
}
function dtcgOpacity(raw, ref) {
  if (!isComposed(raw)) return void 0;
  const { opacity } = raw.composed;
  return isAlias(opacity) ? ref ? ref(opacity.aliasOf) : dtcgRef(opacity.aliasOf) : opacity;
}
var SKIP = /* @__PURE__ */ Symbol("resolver-set omits this token");
var DTCG_SEP = "\0";
function dtcgPlan(designSystem) {
  const ds = designSystem || {};
  return planIds(
    ds.variables || [],
    (v) => {
      const p = segs(v.name);
      return p.length ? p.join(DTCG_SEP) : null;
    },
    (id, s) => id + "-" + s,
    ds.collections,
    "tokens.dtcg.json",
    (v) => !/[.{}$]/.test(String(v.name))
  );
}
function buildTree(designSystem, warn, opts, pick, withExtensions, plan) {
  const root = {};
  const ds = designSystem || {};
  const { colorProfile } = ds;
  plan = plan || dtcgPlan(designSystem);
  const brands = brandsOf(designSystem);
  const ref = (referrer) => (name) => {
    const t = aliasTargetId(plan, name, referrer, warn);
    return t ? "{" + t.id.split(DTCG_SEP).join(".") + "}" : dtcgRef(name);
  };
  for (const v of designSystem && designSystem.variables || []) {
    if (!segs(v.name).length) {
      warn(`variable with empty/degenerate name skipped: '${v.name}'`);
      continue;
    }
    if (!emitted(v)) {
      warn(`token '${v.name}' is a ${v.type} variable \u2014 its values are not colours, numbers or strings, so no DTCG token is emitted for it (skipped)`);
      continue;
    }
    const planned = plan.canonical.get(v);
    if (planned === void 0) continue;
    const path5 = planned.split(DTCG_SEP);
    if (path5.some((s) => s === "__proto__" || s === "constructor" || s === "prototype")) {
      warn(`token '${v.name}' uses a reserved key (__proto__/constructor/prototype) \u2014 skipped`);
      continue;
    }
    const bv = pick(v);
    if (bv === SKIP) continue;
    if (bv === void 0) {
      warn(`token '${v.name}' has no value in any mode \u2014 skipped`);
      continue;
    }
    let node = root, collided = false;
    for (const [i, seg] of path5.slice(0, -1).entries()) {
      let child = node[seg];
      if (child === void 0) child = node[seg] = {};
      else if (isLeaf(child)) {
        warn(`token '${v.name}' collides with token '${path5.slice(0, i + 1).join("/")}' (a name is used as both a value and a group) \u2014 skipped`);
        collided = true;
        break;
      }
      node = child;
    }
    if (collided) continue;
    const leafKey = path5[path5.length - 1] ?? "";
    const existing = node[leafKey];
    if (existing !== void 0 && !isLeaf(existing)) {
      warn(`token '${v.name}' collides with a group of the same name \u2014 skipped`);
      continue;
    }
    if (existing !== void 0) {
      warn(`token '${v.name}' lands on '${path5.join("/")}', which another token already holds \u2014 skipped, nothing overwritten`);
      continue;
    }
    let type = DTCG_TYPE[v.type];
    if (v.type === "COLOR" && isHexish(bv) && !normHex(bv)) warn(`token '${v.name}' has malformed hex '${bv}'`);
    const cls = classifyVariable(v, opts);
    const dimension = isLengthClass(cls);
    if (dimension) type = "dimension";
    if (isComposed(bv) && v.type !== "COLOR") {
      warn(`token '${v.name}' is a ${v.type} variable holding a composed colour value \u2014 skipped`);
      continue;
    }
    const aliasRef = ref(v);
    const dv = dtcgValue(v.type, webNumber(v, bv), colorProfile, dimension, aliasRef);
    if (dv === null) {
      warn(`token '${v.name}' has a non-scalar value ${JSON.stringify(bv)} \u2014 skipped`);
      continue;
    }
    let value = dv;
    if (v.type === "BOOLEAN") {
      type = "string";
      if (!isAlias(bv)) value = String(value);
      warn(`token '${v.name}' is BOOLEAN \u2014 DTCG has no boolean type; emitted as $type:"string" (origin kept in $extensions)`);
    }
    if (!type) {
      warn(`token '${v.name}' (type ${v.type}) maps to no DTCG $type \u2014 skipped (a typeless token is invalid per DTCG 2025.10)`);
      continue;
    }
    const leaf = { $type: type, $value: value };
    if (v.description) leaf.$description = v.description;
    const opacity = dtcgOpacity(bv, aliasRef);
    if (!withExtensions) {
      const setExt = {};
      if (opacity !== void 0) setExt.opacity = opacity;
      if (cls === "percent") setExt.unit = "percent";
      if (v.type === "BOOLEAN") setExt.originalType = "boolean";
      if (Object.keys(setExt).length) leaf.$extensions = { "figma.com": setExt };
      node[leafKey] = leaf;
      continue;
    }
    const values = v.values || {};
    const modeKeys = Object.keys(values);
    const ext = {};
    if (opacity !== void 0) ext.opacity = opacity;
    if (modeKeys.length > 1) {
      const modes = nullProto();
      for (const m of modeKeys) {
        const mv = values[m] === void 0 ? null : dtcgValue(v.type, webNumber(v, values[m]), colorProfile, dimension, aliasRef);
        if (mv !== null) modes[m] = mv;
      }
      ext.modes = modes;
      const def = defaultModeName(v, ds.collections);
      if (def !== void 0 && modes[def] !== void 0) ext.defaultMode = def;
    }
    if (modeKeys.length > 1 && modeKeys.some((m) => isComposed(values[m]))) {
      const byMode = nullProto();
      for (const m of modeKeys) {
        const o = dtcgOpacity(values[m], aliasRef);
        if (o !== void 0) byMode[m] = o;
      }
      ext.modeOpacity = byMode;
    }
    if (typeof v.key === "string" && v.key) ext.key = v.key;
    for (const { extension, mode, value: value2 } of extensionOverrides(v)) {
      const dv2 = dtcgValue(v.type, webNumber(v, value2), colorProfile, dimension, aliasRef);
      if (dv2 === null) continue;
      const overrides = ext.extensionOverrides ??= nullProto();
      const layer = overrides[brands.label(extension.collection, extension.collectionKey)] ??= { modes: nullProto() };
      layer.modes[mode] = dv2;
      const o = dtcgOpacity(value2, aliasRef);
      if (o !== void 0) (layer.modeOpacity ??= nullProto())[mode] = o;
    }
    if (isSentinel(v, bv)) ext.sentinel = { figmaValue: bv, meaning: "fully rounded \u2014 emitted as the platform idiom" };
    if (v.scopes && v.scopes.length) ext.scopes = v.scopes;
    if (cls === "percent") ext.unit = "percent";
    if (v.codeSyntax && Object.keys(v.codeSyntax).length) ext.codeSyntax = v.codeSyntax;
    if (v.type === "BOOLEAN") ext.originalType = "boolean";
    if (Object.keys(ext).length) leaf.$extensions = { "figma.com": ext };
    node[leafKey] = leaf;
  }
  return root;
}
function toDTCG(designSystem, warnings, opts, notes) {
  const warn = (m) => {
    if (warnings) warnings.push(m);
  };
  const collections = designSystem?.collections;
  const plan = dtcgPlan(designSystem);
  const tree = buildTree(designSystem, warn, opts, (v) => baseValue(v, collections), true, plan);
  if (notes) notes.push(...plan.notes);
  else for (const m of collisionMessages(plan.notes, opts)) warn(m);
  return tree;
}
function numberUnit(variable, opts) {
  const cls = classifyVariable(variable, opts);
  return cls === "percent" ? "%" : isLengthClass(cls) ? "px" : "";
}
var pctOutOfRange = (n) => n < 0 || n > 100;
var cssPercent = (s) => (pctOutOfRange(Number(s)) ? String(clampOpacityPct(Number(s))) : s) + "%";
function cssPercentVar(plan, v, opts) {
  if (!v) return false;
  const { vars, complete } = plan.vars.closure(v);
  return complete && vars.every((x) => {
    const vals = Object.values(x.values || {}).filter((val) => val !== void 0);
    return classifyVariable(x, opts) === "percent" && vals.length > 0 && vals.every((val) => isAlias(val) || typeof val === "number" || typeof val === "string" && NUMERIC_TEXT.test(val));
  });
}
function cssValue(type, raw, unit, ref, pctRef) {
  if (isAlias(raw)) return "var(" + (ref ? ref(raw.aliasOf) : cssVarName(raw.aliasOf)) + ")";
  if (isComposed(raw)) {
    const { color, opacity } = raw.composed;
    const c = cssValue("COLOR", color, "", ref);
    const pct = isAlias(opacity) ? pctRef && pctRef(opacity.aliasOf) ? cssValue("FLOAT", opacity, "", ref) : null : cssPercent(String(opacity));
    return pct === null ? c : `color-mix(in srgb, ${c} ${pct}, transparent)`;
  }
  const e = type === "COLOR" && isHexish(raw) ? normHex(raw) : null;
  if (e) return e;
  const fmtNum = (s) => unit === "%" ? cssPercent(s) : s === "0" ? "0" : unit ? s + unit : s;
  if (typeof raw === "number") return fmtNum(String(raw));
  if (typeof raw === "string" && NUMERIC_TEXT.test(raw)) return fmtNum(raw);
  if (typeof raw === "boolean") return String(raw);
  if (typeof raw === "string") return cssEscapeText(raw);
  return String(raw);
}
function cssPlan(designSystem) {
  const ds = designSystem || {};
  return planIds(
    ds.variables || [],
    (v) => segs(v.name).length ? cssVarName(v.name) : null,
    (id, s) => disambiguated(id, s, "css"),
    ds.collections,
    "tokens.css",
    (v) => cssVarName(v.name) === "--" + segs(v.name).join("-")
  );
}
var MAX_VIA = 3;
function collectionOf(v, collections) {
  const named = collections.filter((c) => c.name === v.collection);
  if (named.length <= 1) return named[0];
  const byKey = v.collectionKey ? named.find((c) => c.key === v.collectionKey) : void 0;
  if (byKey) return byKey;
  const modes = Object.keys(v.values || {});
  return named.find((c) => modes.every((m) => (c.modes || []).includes(m))) ?? named[0];
}
function planModeScopes(designSystem) {
  const collections = designSystem && designSystem.collections || [];
  const vars = designSystem && designSystem.variables || [];
  const brands = brandsOf(designSystem);
  const overridesOf = (v) => extensionOverrides(v).filter((o) => brands.listed(o.extension));
  const groupIds = /* @__PURE__ */ new Map();
  collections.forEach((c, i) => groupIds.set(c, "c" + i));
  const groupOf = (v) => {
    const c = collectionOf(v, collections);
    return c ? groupIds.get(c) ?? "" : "";
  };
  const collOfGroup = /* @__PURE__ */ new Map();
  for (const [c, id] of groupIds) collOfGroup.set(id, c);
  const groupsPerMode = /* @__PURE__ */ new Map();
  const modesIn = (g, v) => {
    const c = collOfGroup.get(g);
    const def = c ? c.default ?? (c.modes || [])[0] : defaultModeName(v, collections);
    return { def, others: (c ? c.modes || [] : Object.keys(v.values || {})).filter((m) => m !== def) };
  };
  const isExtended = (g) => collOfGroup.get(g)?.extended === true;
  const overrideCount = /* @__PURE__ */ new Map();
  const defaultOf = /* @__PURE__ */ new Map();
  for (const v of vars) {
    if (!segs(v.name).length || !emitted(v)) continue;
    for (const { extension } of overridesOf(v)) {
      const g2 = groupOf(extensionRow(v, extension));
      overrideCount.set(g2, (overrideCount.get(g2) ?? 0) + 1);
    }
    if (baseValue(v, collections) === void 0) continue;
    const g = groupOf(v);
    if (isExtended(g)) continue;
    const { def, others } = modesIn(g, v);
    if (def !== void 0 && others.length) getOrInit(defaultOf, def, () => /* @__PURE__ */ new Set()).add(g);
    for (const m of others) {
      const list = getOrInit(groupsPerMode, m, () => []);
      if (!list.includes(g)) list.push(g);
    }
  }
  const qualified = /* @__PURE__ */ new Set();
  for (const list of groupsPerMode.values()) if (list.length > 1) for (const g of list) qualified.add(g);
  for (const g of collOfGroup.keys()) if (isExtended(g)) qualified.add(g);
  const nameOf = (g) => collOfGroup.get(g)?.name;
  const slugOf = (g) => suffixSlug(nameOf(g) ?? "no collection") || "collection";
  const slugCount = /* @__PURE__ */ new Map();
  const attrOf = /* @__PURE__ */ new Map();
  const used = /* @__PURE__ */ new Set();
  const nameAttrs = (groups) => {
    const list = [...groups];
    for (const g of list) slugCount.set(slugOf(g), (slugCount.get(slugOf(g)) ?? 0) + 1);
    for (const g of list) {
      const slug = slugOf(g);
      const c = collOfGroup.get(g), key = c?.key;
      let attr = "data-theme-" + slug + ((slugCount.get(slug) ?? 0) > 1 && key ? "-" + suffixSlug(c.extended && brands.tag(c.name, key) || keyTag(key)) : "");
      for (let n = 2; used.has(attr); n++) attr = "data-theme-" + slug + "-" + n;
      used.add(attr);
      attrOf.set(g, attr);
    }
  };
  nameAttrs(qualified);
  const isShared = (m) => (groupsPerMode.get(m) || []).length > 1;
  const plainModes = (g) => [...groupsPerMode].some(([m, list]) => list.includes(g) && !isShared(m));
  const sharedDefault = (g, m) => [...defaultOf.get(m) || [], ...groupsPerMode.get(m) || []].some((o) => o !== g);
  const ownDefault = /* @__PURE__ */ new Map();
  for (const [m, groups] of defaultOf) for (const g of groups) if (plainModes(g) && sharedDefault(g, m)) getOrInit(ownDefault, m, () => []).push(g);
  nameAttrs(new Set([...ownDefault.values()].flat().filter((g) => !attrOf.has(g))));
  const warnings = [];
  for (const [m, list] of groupsPerMode) {
    if (list.length < 2) continue;
    const label = (g) => nameOf(g) ?? "(no collection)";
    warnings.push(`mode '${m}' exists in ${list.length} collections (${list.map(label).join(", ")}); their blocks are scoped per collection instead of [data-theme="${m}"]: set ${list.map((g) => `${attrOf.get(g) ?? "data-theme"}="${m}"`).join(" / ")} on the element that picks each collection's mode`);
  }
  for (const [m, list] of ownDefault) {
    const attrs = list.map((g) => `${attrOf.get(g) ?? "data-theme"}="${m}"`).join(" / ");
    warnings.push(`default mode '${m}' is also a mode of another collection: to go back to it inside a section in another mode, set ${attrs}, not data-theme="${m}"`);
  }
  const scope = (g, m) => {
    return { collection: nameOf(g), attribute: isShared(m) || isExtended(g) ? attrOf.get(g) ?? "data-theme" : "data-theme" };
  };
  const defaultScopes = (g, m) => {
    const attrs = /* @__PURE__ */ new Set();
    for (const [other, list] of groupsPerMode) {
      if (!list.includes(g)) continue;
      attrs.add(isShared(other) || sharedDefault(g, m) ? attrOf.get(g) ?? "data-theme" : "data-theme");
    }
    return attrs.size ? [...attrs].map((attribute) => ({ collection: nameOf(g), attribute })) : [scope(g, m)];
  };
  const parentOf = (c) => {
    const byKey = c.parentKey ? collections.find((o) => o.key === c.parentKey) : void 0;
    const named = collections.filter((o) => o !== c && o.name === c.parent);
    return byKey ?? (named.length === 1 ? named[0] : void 0);
  };
  const lineages = collections.filter((c) => c.extended === true).map((c) => {
    const chain = /* @__PURE__ */ new Set([c]);
    let up = parentOf(c);
    for (; up?.extended === true && !chain.has(up); up = parentOf(up)) chain.add(up);
    const [group = "", ...via] = [...chain].map((x) => groupIds.get(x) ?? "");
    return { group, modes: c.modes || [], via, root: up && up.extended !== true ? groupIds.get(up) : void 0 };
  });
  const viewsOf = /* @__PURE__ */ new Map();
  const viewOf = (c) => {
    const known = viewsOf.get(c);
    if (known !== void 0) return known;
    viewsOf.set(c, null);
    const parent = parentOf(c), group = groupIds.get(c) ?? "", parentGroup = parent ? groupIds.get(parent) ?? "" : "";
    const above = !parent ? null : parent.extended === true ? viewOf(parent) : void 0;
    const view = /* @__PURE__ */ new Map();
    for (const mode of c.modes || []) {
      const to = c.parentModes && Object.hasOwn(c.parentModes, mode) ? c.parentModes[mode] : void 0;
      if (!parent || above === null || to === void 0 || !(parent.modes || []).includes(to)) return null;
      const up = above?.get(to);
      if (above !== void 0 && !up) return null;
      view.set(mode, up ? { group, mode, up: [{ group: parentGroup, mode: to }, ...up.up], rootMode: up.rootMode } : { group, mode, up: [], rootMode: to });
    }
    viewsOf.set(c, view);
    return view;
  };
  const extendedOnes = collections.filter((c) => c.extended === true);
  const resolved = new Set(extendedOnes.filter((c) => viewOf(c) !== null).map((c) => groupIds.get(c) ?? ""));
  const brandModesByRoot = /* @__PURE__ */ new Map();
  for (const [i, c] of extendedOnes.entries()) {
    const root = lineages[i]?.root, view = viewOf(c);
    if (root !== void 0 && view) getOrInit(brandModesByRoot, root, () => []).push(...view.values());
  }
  const depthOf = (g) => resolved.has(g) ? lineages.find((l) => l.group === g)?.via.length ?? 0 : 0;
  const heirsOf = (v) => {
    const g = groupOf(v), views = new Set((v.extensions || []).filter((e) => brands.listed(e)).map((e) => groupOf(extensionRow(v, e))));
    const overriding = new Set(overridesOf(v).map((o) => groupOf(extensionRow(v, o.extension))));
    return lineages.filter((l) => !resolved.has(l.group) && (l.root === void 0 ? views.has(l.group) : l.root === g)).map((l) => {
      const nearest = l.via.findIndex((b) => overriding.has(b));
      return { ...l, via: nearest < 0 ? [] : l.via.slice(nearest) };
    });
  };
  const manyModes = (c) => (c?.modes || []).length > 1;
  const differs = (c) => {
    const g = groupIds.get(c), modes = c.modes || [];
    return modes.length > 1 && (c.extended === true || vars.some((v) => groupOf(v) === g && new Set(modes.map((m) => JSON.stringify(v.values?.[m] ?? null))).size > 1));
  };
  const brandLine = (c, g, n) => {
    const named = `extended collection '${c?.name ?? nameOf(g) ?? "(no collection)"}' overrides ${n} value(s) under [${attrOf.get(g) ?? "data-theme"}="<mode>"]: set that attribute on the element that picks the collection`;
    const view = c?.extended === true ? viewOf(c) : null;
    if (c && view) {
      const root = lineages.find((l) => l.group === g)?.root, rootColl = root === void 0 ? void 0 : collOfGroup.get(root);
      if (!n && !manyModes(rootColl)) return null;
      const belongs = [...view.values()].map((b) => `${b.mode}: ${b.rootMode}`).join(", ");
      return `${named}; each mode of it also has the values of the mode of '${rootColl?.name ?? c.parent ?? "its parent"}' it belongs to in Figma (${belongs}), whatever theme is set around the section, so the section needs no other attribute`;
    }
    const chain = [];
    for (let up = c?.extended === true ? parentOf(c) : void 0; up && !chain.includes(up); up = up.extended === true ? parentOf(up) : void 0) chain.push(up);
    const shows = c?.extended === true && (!chain.length || chain.at(-1)?.extended === true || chain.some(differs));
    if (!n) return shows ? `extended collection '${c?.name ?? nameOf(g) ?? "(no collection)"}' overrides nothing, and this export does not say which mode of the parent each of its modes belongs to (parentModes), so the files have nothing for it: a section that sets [${attrOf.get(g) ?? "data-theme"}="<mode>"] shows the theme set around it where Figma shows that mode's own. Pull again with the current plugin, or set the parent's attribute on the section` : null;
    return `${named}; inherited values keep following the parent collection's own blocks` + (shows ? `: this export does not say which mode of the parent each of its modes belongs to (parentModes), so a section in one of them shows the theme set around it where Figma shows that mode's own. Pull again with the current plugin, or set the parent's attribute beside it` : "");
  };
  for (const [g, n] of overrideCount) {
    const w = brandLine(collOfGroup.get(g), g, n);
    if (w !== null) warnings.push(w);
  }
  for (const c of extendedOnes) {
    const g = groupIds.get(c) ?? "", w = overrideCount.has(g) ? null : brandLine(c, g, 0);
    if (w !== null) warnings.push(w);
  }
  const brandsOver = (v) => heirsOf(v).filter((l) => l.via.length <= MAX_VIA);
  const tooDeep = /* @__PURE__ */ new Map();
  for (const v of vars) {
    if (!segs(v.name).length || !emitted(v) || !overridesOf(v).length) continue;
    const own2 = new Set(overridesOf(v).map((o) => groupOf(extensionRow(v, o.extension)) + "\0" + o.mode));
    for (const l of heirsOf(v)) if (l.via.length > MAX_VIA && l.modes.some((m) => !own2.has(l.group + "\0" + m))) tooDeep.set(l.group, (tooDeep.get(l.group) ?? 0) + 1);
  }
  for (const [g, n] of tooDeep) {
    warnings.push(`extended collection '${nameOf(g) ?? "(no collection)"}' ([${attrOf.get(g) ?? "data-theme"}]) inherits ${n} variable(s) through more than ${MAX_VIA} other extended collections: in tokens.css/theme.css, a section in a mode of it that does not override one of them keeps the value of the section around it`);
  }
  return { groupOf, overridesOf, brandsOver, brandModesOf: (v) => brandModesByRoot.get(groupOf(v)) ?? [], depthOf, scope, modesOf: (v) => modesIn(groupOf(v), v), defaultScopes, attributes: [...attrOf].map(([g, attribute]) => ({ collection: nameOf(g) ?? "(no collection)", attribute })), warnings };
}
var HEIR_NOTE = "/* A brand mode has the values of the parent mode it belongs to in Figma, whatever theme is set around it. */";
var PIN_NOTE = "/* A theme set inside a brand mode's section has the parent's own values, without the brand's overrides, as in Figma. */";
var ROOT = { css: ":root", rank: -1, group: null };
function themeBlocks(scopes) {
  const layers = { default: /* @__PURE__ */ new Map(), mode: /* @__PURE__ */ new Map(), pin: /* @__PURE__ */ new Map(), heir: /* @__PURE__ */ new Map(), brand: /* @__PURE__ */ new Map() };
  const pinModes = /* @__PURE__ */ new Map();
  const views = /* @__PURE__ */ new Map(), heirs = /* @__PURE__ */ new Map();
  const decls = /* @__PURE__ */ new Map();
  const inheriting = /* @__PURE__ */ new Map();
  const repeats = [];
  const line = (prop, value) => `  ${prop}: ${value.css};`;
  const declare = (v, prop, base, value) => {
    const states = [];
    const add = (kind, group2, mode, val) => {
      const key = group2 + "\0" + mode;
      getOrInit(layers[kind], key, () => ({ group: group2, mode, kind, lines: [] })).lines.push(line(prop, val));
      states.push({ key, group: group2, brand: kind === "brand", value: val });
    };
    const values = v.values || {}, baseStr = JSON.stringify(base), baseValueOf = value(base), group = scopes.groupOf(v);
    const { def, others } = scopes.modesOf(v);
    const differs = (m) => values[m] !== void 0 && JSON.stringify(values[m]) !== baseStr;
    const modes = [.../* @__PURE__ */ new Set([...Object.keys(values), ...others])].filter((m) => m !== def);
    if (modes.some(differs)) {
      for (const m of modes) {
        const raw = values[m];
        if (raw !== void 0 && differs(m)) add("mode", group, m, value(raw));
      }
      for (const m of modes) if (!differs(m)) repeats.push(() => add("mode", group, m, baseValueOf));
      if (def !== void 0) add("default", group, def, baseValueOf);
    }
    for (const { extension, mode, value: raw } of scopes.overridesOf(v)) add("brand", scopes.groupOf(extensionRow(v, extension)), mode, value(raw));
    const own2 = new Set(states.filter((s) => s.brand).map((s) => s.key));
    if (modes.some(differs) || own2.size) {
      const at = (m) => {
        const raw = values[m];
        return raw !== void 0 && m !== def && differs(m) ? value(raw) : baseValueOf;
      };
      const overridden = new Map(states.filter((s) => s.brand).map((s) => [s.key, s.value]));
      const rootModes = /* @__PURE__ */ new Set();
      for (const b of scopes.brandModesOf(v)) {
        const key = b.group + "\0" + b.mode;
        views.set(key, b);
        rootModes.add(b.rootMode);
        const heirKey = group + "\0" + b.rootMode;
        getOrInit(heirs, "heir\0" + heirKey, () => /* @__PURE__ */ new Set()).add(key);
        if (own2.has(key)) continue;
        const from = b.up.map((u) => u.group + "\0" + u.mode).find((k) => overridden.has(k));
        if (from !== void 0) getOrInit(heirs, "brand\0" + from, () => /* @__PURE__ */ new Set()).add(key);
        states.push({ key, group: b.group, brand: true, value: (from !== void 0 ? overridden.get(from) : void 0) ?? at(b.rootMode) });
      }
      for (const m of rootModes) getOrInit(layers.heir, group + "\0" + m, () => ({ group, mode: m, kind: "heir", lines: [] })).lines.push(line(prop, at(m)));
      const said = new Set(scopes.brandModesOf(v).map((b) => b.group));
      if (!modes.some(differs) && def !== void 0 && modes.length && states.some((s) => s.brand && own2.has(s.key) && said.has(s.group))) {
        getOrInit(layers.pin, group, () => ({ group, mode: def, kind: "pin", lines: [] })).lines.push(line(prop, baseValueOf));
        const all = getOrInit(pinModes, group, () => /* @__PURE__ */ new Set([def]));
        for (const m of [def, ...modes]) {
          all.add(m);
          states.push({ key: group + "\0" + m, group, brand: false, value: baseValueOf });
        }
      }
    }
    const brands = !own2.size ? [] : scopes.brandsOver(v).map(({ group: g, modes: names, via }) => {
      const all = names.map((mode) => {
        const key = g + "\0" + mode;
        inheriting.set(key, { group: g, mode });
        return key;
      });
      return { group: g, via, all, keys: all.filter((k) => !own2.has(k)) };
    });
    decls.set(prop, { base: baseValueOf, states, brands: brands.some((b) => b.keys.length) ? brands : [] });
  };
  const switchesOf = (value) => {
    const seen = /* @__PURE__ */ new Set(), todo = [...value.deps], keys = /* @__PURE__ */ new Set();
    for (let id = todo.pop(); id !== void 0; id = todo.pop()) {
      const d = seen.has(id) ? void 0 : decls.get(id);
      seen.add(id);
      if (!d) continue;
      todo.push(...d.base.deps);
      for (const s of d.states) {
        keys.add(s.key);
        todo.push(...s.value.deps);
      }
      for (const b of d.brands) for (const k of b.keys) keys.add(k);
    }
    return keys;
  };
  const render = (selector) => {
    for (const add of repeats.splice(0)) add();
    const text = (mode, sc) => selector ? selector(mode, sc) : `[${sc.attribute}="${cssAttrEscape(mode)}"]`;
    const brandBlocks = [...layers.brand.values()].map((b) => ({ b, depth: scopes.depthOf(b.group) })).sort((x, y) => x.depth - y.depth).map((x) => x.b);
    const blocks = [...layers.default.values(), ...layers.mode.values(), ...layers.pin.values(), ...layers.heir.values(), ...brandBlocks];
    const selectors = /* @__PURE__ */ new Map();
    const viewSel = (key) => {
      const b = views.get(key);
      return b ? text(b.mode, scopes.scope(b.group, b.mode)) : "";
    };
    let out = blocks.length ? "\n" + CSS_MODES_NOTE + "\n" : "";
    blocks.forEach((b, rank) => {
      if (b.kind === "pin") {
        const list2 = [...pinModes.get(b.group) ?? []].map((m) => {
          const css2 = (m === b.mode ? scopes.defaultScopes(b.group, m) : [scopes.scope(b.group, m)]).map((sc) => text(m, sc)).join(", ");
          if (!selectors.has(b.group + "\0" + m)) selectors.set(b.group + "\0" + m, { css: css2, rank, group: b.group });
          return css2;
        });
        out += `${rank ? "\n" : ""}${blocks[rank - 1]?.kind === "pin" ? "" : PIN_NOTE + "\n"}:is(${list2.join(", ")}) {
${b.lines.join("\n")}
}
`;
        return;
      }
      const key = b.group + "\0" + b.mode;
      const also = [...heirs.get((b.kind === "heir" ? "heir" : "brand") + "\0" + key) ?? []].map(viewSel);
      const more = b.kind !== "heir" && b.kind !== "brand" || !also.length ? "" : `:is(${also.join(", ")})`;
      if (b.kind === "heir") {
        out += `${rank ? "\n" : ""}${blocks[rank - 1]?.kind === "heir" ? "" : HEIR_NOTE + "\n"}${more} {
${b.lines.join("\n")}
}
`;
        return;
      }
      const list = b.kind === "default" ? scopes.defaultScopes(b.group, b.mode) : [scopes.scope(b.group, b.mode)];
      const css = list.map((sc) => text(b.mode, sc)).join(", ");
      selectors.set(key, { css, rank, group: b.group });
      out += `${rank ? "\n" : ""}${b.kind === "default" ? ":root, " : ""}${css}${more && ", " + more} {
${b.lines.join("\n")}
}
`;
    });
    for (const [key, b] of views) {
      if (!selectors.has(key)) selectors.set(key, { css: viewSel(key), rank: selectors.size + blocks.length, group: b.group });
    }
    for (const [key, { group, mode }] of inheriting) {
      if (!selectors.has(key)) selectors.set(key, { css: text(mode, scopes.scope(group, mode)), rank: selectors.size, group });
    }
    const pickSel = (keys) => [...keys].flatMap((k) => {
      const x = selectors.get(k);
      return x ? [x] : [];
    }).sort((x, y) => x.rank - y.rank);
    const listOf = (sels) => sels.map((x) => x.css).join(", ");
    const except = (x, others) => {
      const later = others.filter((o) => o.rank > x.rank && o.group !== x.group);
      return later.length ? `${/,/.test(x.css) ? `:is(${x.css})` : x.css}:not(${listOf(later)})` : x.css;
    };
    const scopeOf = (from, to) => {
      const ends = to.map((t) => except(t, from));
      return `@scope (${from.map((f) => except(f, to)).join(", ")})` + (ends.length ? ` to (${ends.join(", ")})` : "");
    };
    const seenBy = (d, via) => d.states.filter((s) => !s.brand || via.includes(s.group));
    const heirsOf = (d, brands) => {
      const byVia = /* @__PURE__ */ new Map();
      for (const b of brands) getOrInit(byVia, b.via.join(), () => []).push(b);
      return [...byVia.values()].flatMap((list) => {
        const keys = list.flatMap((b) => b.keys), via = list[0]?.via ?? [];
        if (!keys.length) return [];
        return [{ via, sel: { css: listOf(pickSel(keys)), rank: ROOT.rank, group: null }, all: listOf(pickSel(list.flatMap((b) => b.all))), fixed: !seenBy(d, via).length }];
      });
    };
    const placesOf = (d, value, via) => {
      const states = via ? seenBy(d, via) : d.states, isBase = value.css === d.base.css;
      const heirs2 = heirsOf(d, via ? d.brands.filter((b) => via.includes(b.group)) : d.brands);
      const fixed2 = heirs2.filter((h) => h.fixed).map((h) => h.sel), following = heirs2.filter((h) => !h.fixed);
      const from = [...isBase ? [ROOT, ...fixed2] : [], ...pickSel(states.filter((s) => s.value.css === value.css).map((s) => s.key))];
      const to = [...isBase ? [] : fixed2, ...following.map((h) => h.sel), ...pickSel(states.filter((s) => s.value.css !== value.css).map((s) => s.key))];
      const picks = pickSel(states.map((s) => s.key));
      return [
        ...from.length ? [[scopeOf(from, to)]] : [],
        ...following.flatMap((h) => {
          const inside = scopeOf([h.sel], [...heirs2.filter((o) => o !== h).map((o) => o.sel), ...picks]);
          return placesOf(d, value, h.via).map((outer) => [...outer, inside]);
        })
      ];
    };
    const rules = /* @__PURE__ */ new Map(), inherited = /* @__PURE__ */ new Map();
    const again = (to, within, on, l) => {
      getOrInit(to, [...within, on].join("\0"), () => ({ scopes: within, on, lines: [] })).lines.push(l);
    };
    for (const [prop, d] of decls) {
      if (!d.states.length) {
        const on = pickSel(switchesOf(d.base));
        if (on.length) again(rules, [], listOf(on), line(prop, d.base));
        continue;
      }
      const own2 = /* @__PURE__ */ new Set([...d.states.map((s) => s.key), ...d.brands.flatMap((b) => b.keys)]);
      const values = new Map([d.base, ...d.states.map((s) => s.value)].map((v) => [v.css, v]));
      for (const h of heirsOf(d, d.brands)) {
        const on = `:where(${h.all})`;
        if (h.fixed) again(inherited, [], on, line(prop, d.base));
        else for (const value of values.values()) for (const place of placesOf(d, value, h.via)) again(inherited, place, on, line(prop, value));
      }
      for (const value of values.values()) {
        const on = pickSel([...switchesOf(value)].filter((k) => !own2.has(k)));
        if (on.length) for (const place of placesOf(d, value)) again(rules, place, listOf(on), line(prop, value));
      }
    }
    const write = (r) => {
      const pad = "  ".repeat(r.scopes.length);
      return r.scopes.map((sc, i) => `${"  ".repeat(i)}${sc} {
`).join("") + `${pad}${r.on} {
${r.lines.map((l) => pad + l).join("\n")}
${pad}}
` + r.scopes.map((_sc, i) => `${"  ".repeat(r.scopes.length - 1 - i)}}
`).join("");
    };
    if (inherited.size) out += "\n/* A brand mode without an override has the value it inherits, also inside another brand mode's section. */\n" + [...inherited.values()].map(write).join("");
    if (rules.size) out += "\n/* Aliases, declared again where a mode changes what they point at: var() is resolved where it is declared. */\n" + [...rules.values()].map(write).join("");
    return out;
  };
  const fixed = /* @__PURE__ */ new Set();
  const root = () => {
    const of = (styles) => [...decls].filter(([prop]) => fixed.has(prop) === styles).map(([prop, d]) => line(prop, d.base));
    return [...of(false), ...fixed.size ? ["  " + CSS_STYLES_NOTE, ...of(true), "  " + cssStylesEnd(fixed.size)] : []];
  };
  return { declare, declareFixed: (prop, value) => {
    fixed.add(prop);
    decls.set(prop, { base: value, states: [], brands: [] });
  }, has: (prop) => decls.has(prop), root, render };
}
function declareStyles(blocks, plan, fontIds, file, ds, opts) {
  const text = opts?.textStyles ?? [], effects = opts?.effectStyles ?? [];
  if (!text.length && !effects.length) return { decls: [], warnings: [], legend: [] };
  const warnings = [];
  const isZero = (raw) => (typeof raw === "number" || typeof raw === "string" && NUMERIC_TEXT.test(raw)) && Number(raw) === 0;
  const hasForm = (v, id, form) => {
    const { vars, complete } = plan.vars.closure(v);
    if (!complete) return false;
    if (form === "color") return v.type === "COLOR" && vars.every((x) => x.type === "COLOR" || x.type === "FLOAT");
    if (form === "family") return fontIds.has(id);
    const unit = form === "number" ? "" : "px";
    if (!vars.every((x) => x.type === "FLOAT" && numberUnit(x, opts) === unit)) return false;
    return form !== "half-length" || !vars.some((x) => [...Object.values(x.values || {}), ...extensionOverrides(x).map((o) => o.value)].some((raw) => raw !== void 0 && isZero(raw)));
  };
  const holders = /* @__PURE__ */ new Map();
  for (const [v, id] of plan.canonical) if (blocks.has(id)) holders.set(id, `variable '${v.name}'`);
  const out = webStyles(text, effects, {
    file,
    bound: (name, form, who) => {
      const t = aliasTargetId(plan, name, null, (m) => warnings.push(m), who);
      if (!t || !blocks.has(t.id)) return { why: "missing" };
      return hasForm(t.v, t.id, form) ? { prop: t.id } : { why: "form" };
    },
    broken: (name) => {
      const v = plan.vars.target(name, null);
      return !v ? "missing" : plan.vars.closure(v).complete ? null : "loose";
    },
    holders,
    family: fontFamilyValue,
    literalNote: modeBoundNotes(ds, warnings, "the value written")
  });
  for (const d of out.decls) blocks.declareFixed(d.prop, d);
  return { ...out, warnings: [...warnings, ...out.warnings] };
}
function toCSS(designSystem, opts, notes, warnings) {
  const collections = designSystem && designSystem.collections || [];
  const vars = designSystem && designSystem.variables || [];
  const plan = cssPlan(designSystem);
  if (notes) notes.push(...plan.notes);
  const ref = (referrer) => (name) => {
    const t = aliasTargetId(plan, name, referrer);
    return t ? t.id : cssVarName(name);
  };
  const pctRef = (referrer) => (name) => cssPercentVar(plan, aliasTarget(plan, name, referrer), opts);
  const blocks = themeBlocks(planModeScopes(designSystem));
  const fontNames = fontFamilyNames(plan, vars, opts);
  for (const v of vars) {
    if (!segs(v.name).length) continue;
    if (!emitted(v)) continue;
    const varName = plan.canonical.get(v);
    if (varName === void 0) continue;
    const base = baseValue(v, collections);
    if (base === void 0) continue;
    const unit = numberUnit(v, opts);
    const r = ref(v), p = pctRef(v);
    const font = fontNames.format.has(varName);
    const val = (raw) => font && typeof raw === "string" ? cssFontFamily(raw, v.name) : cssValue(v.type, webNumber(v, raw), unit, r, p);
    blocks.declare(v, varName, base, (raw) => ({ css: val(raw), deps: aliasIds(plan, v, raw) }));
  }
  const styles = declareStyles(blocks, plan, fontNames.format, "tokens.css", designSystem, opts);
  if (warnings) warnings.push(...styles.warnings);
  const root = blocks.root();
  return (root.length ? ":root {\n" + root.join("\n") + "\n}\n" : "") + blocks.render(opts && opts.selector);
}
var twName = (v, opts) => tailwindVarName(v.name, twKind(v, opts));
var TW_KIND = { color: "color", length: "dimension", radius: "radius", fontSize: "fontSize", fontFamily: "fontFamily" };
function twKind(v, opts) {
  const cls = classifyVariable(v, opts);
  return (cls && TW_KIND[cls]) ?? null;
}
function fontFamilyValue(raw, hint) {
  const s = raw.trim();
  if (!s || /[,'"!]/.test(s) || GENERIC_FAMILY.test(s) || CSS_WIDE.test(s)) {
    const css = cssEscapeText(raw);
    return { css, escaped: css !== raw };
  }
  const text = s.replace(/["\\\n\r\f]/g, hexEsc);
  const family = /^[A-Za-z_-][A-Za-z0-9_-]*$/.test(s) ? s : '"' + text + '"';
  return { css: family + ", " + genericFamily(s, hint), escaped: text !== s };
}
var cssFontFamily = (raw, hint) => fontFamilyValue(raw, hint).css;
function fontFamilyNames(plan, vars, opts) {
  const fonts = vars.filter((v) => classifyVariable(v, opts) === "fontFamily");
  const chain = /* @__PURE__ */ new Set(), fontIds = /* @__PURE__ */ new Set(), inChain = /* @__PURE__ */ new Set();
  for (const v of fonts) {
    const own2 = plan.id(v);
    if (own2 !== void 0) {
      chain.add(own2);
      fontIds.add(own2);
    }
    for (const t of plan.vars.closure(v).vars.slice(1)) {
      if (t.type !== "STRING") continue;
      inChain.add(t);
      const id = plan.id(t);
      if (id !== void 0) chain.add(id);
    }
  }
  const plainUse = /* @__PURE__ */ new Set();
  for (const r of vars) {
    if (fonts.includes(r) || inChain.has(r)) continue;
    for (const t of plan.vars.closure(r).vars.slice(1)) {
      const id = plan.id(t);
      if (id !== void 0) plainUse.add(id);
    }
  }
  const format2 = new Set([...chain].filter((id) => fontIds.has(id) || !plainUse.has(id)));
  return { chain, format: format2 };
}
var GENERIC_FAMILY = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong)$/i;
var CSS_WIDE = /^(inherit|initial|unset|revert|revert-layer|default)$/i;
function genericFamily(family, name) {
  return genericOf(family) ?? genericOf(name) ?? "sans-serif";
}
function genericOf(s) {
  if (/\b(mono|monospace|code)\b|courier|consol|menlo|monaco/i.test(s)) return "monospace";
  if (/\bserif\b/i.test(s) && !/\bsans\b/i.test(s)) return "serif";
  if (/\b(times|georgia|garamond|baskerville|caslon|bodoni|didot|palatino|cambria|merriweather|lora|playfair)\b/i.test(s)) return "serif";
  if (/\bsans\b/i.test(s)) return "sans-serif";
  return null;
}
var themePlan = (ds, opts) => planIds(
  ds && ds.variables || [],
  (v) => segs(v.name).length ? twName(v, opts) : null,
  (id, s) => disambiguated(id, s, "css"),
  ds && ds.collections || [],
  "theme.css",
  (v) => /^[A-Za-z0-9-]+$/.test(segs(v.name).join("-"))
);
function toTailwind(designSystem, opts, notes) {
  const collections = designSystem && designSystem.collections || [];
  const vars = designSystem && designSystem.variables || [];
  const plan = themePlan(designSystem, opts);
  const warnings = [];
  if (notes) notes.push(...plan.notes);
  else warnings.push(...collisionMessages(plan.notes, opts));
  const scopes = planModeScopes(designSystem);
  const blocks = themeBlocks(scopes);
  warnings.push(...scopes.warnings);
  const fontNames = fontFamilyNames(plan, vars, opts);
  const leftOut = [], respelled = [];
  let utilities = 0;
  for (const v of vars) {
    if (!segs(v.name).length) continue;
    if (!emitted(v)) continue;
    const name = plan.canonical.get(v);
    if (name === void 0) continue;
    const base = baseValue(v, collections);
    if (base === void 0) continue;
    const kind = twKind(v, opts);
    const font = fontNames.format.has(name);
    if (v.type === "STRING" && !kind && !fontNames.chain.has(name)) {
      if (!leftOut.includes(v.name)) leftOut.push(v.name);
      continue;
    }
    if (kind) utilities++;
    if (isRespelled(v.name)) respelled.push({ name: v.name, id: name });
    const unit = numberUnit(v, opts);
    const ref = (n) => {
      const t = aliasTargetId(plan, n, v);
      return t ? t.id : tailwindVarName(n, null);
    };
    const pctRef = (n) => cssPercentVar(plan, aliasTarget(plan, n, v), opts);
    const val = (raw) => font && typeof raw === "string" ? cssFontFamily(raw, v.name) : cssValue(v.type, webNumber(v, raw), unit, ref, pctRef);
    blocks.declare(v, name, base, (raw) => ({ css: val(raw), deps: aliasIds(plan, v, raw) }));
  }
  if (leftOut.length) {
    warnings.push(`theme.css leaves out ${leftOut.length} STRING token(s) that are not font families (${leftOut.slice(0, 4).map((n) => `'${n}'`).join(", ")}${leftOut.length > 4 ? `, \u2026 +${leftOut.length - 4} more` : ""}) \u2014 a value like 'Semi Bold' is not usable in @theme and generates no utility. They are kept in tokens.dtcg.json and tokens.css (written with --also-generic); scope a font-family STRING to FONT_FAMILY in Figma to get a --font-figma-* utility`);
  }
  const styles = declareStyles(blocks, plan, fontNames.format, "theme.css", designSystem, opts);
  warnings.push(...styles.warnings);
  let out = '@import "tailwindcss";\n/* GENERATED by Design Twin (tokens.js --web tailwind) \u2014 do not edit by hand; re-run after a token pull.\n   Every design-system variable sits under a `figma-` name (rounded-figma-xl, p-figma-space-4, bg-figma-\u2026),\n   so Tailwind\'s own scale (rounded-xl, p-4, \u2026) keeps its framework meaning. */\n' + (styles.legend.length ? `/* Figma styles, and the classes that give each one:
${styles.legend.map((l) => `   ${l}
`).join("")}*/
` : "");
  const coded = respelled.filter((r) => isCoded(r.name));
  if (respelled.length) warnings.push(respelledNote("theme.css", respelled, "so that each makes a plain class name") + (coded.length ? " \u2014 the comment at the top of theme.css has the Figma name of each one written as code points (u\u2026)" : ""));
  if (coded.length) out += `/* Names written as code points (u + hex), and what each is in Figma:
${coded.map((r) => `   ${r.id.slice(r.id.indexOf(TW_PREFIX) + TW_PREFIX.length)}: ${commentText(r.name)}
`).join("")}*/
`;
  const theme = blocks.root();
  if (theme.length) out += "\n@theme {\n" + theme.join("\n") + "\n}\n";
  out += blocks.render();
  const lines = styles.decls.length;
  return { text: out, utilities: utilities + lines, tokens: theme.length - (lines ? 2 : 0), warnings };
}
var RESOLVER_VERSION = "2025.10";
var RESOLVER_SCHEMA = "https://www.designtokens.org/schemas/2025.10/resolver.json";
var RESOLVER_DIR = "tokens";
var ptrEsc = (s) => String(s).replace(/~/g, "~0").replace(/\//g, "~1");
function fileSlug(s, fallback) {
  const out = asciiFold(String(s == null ? "" : s).trim()).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-._]+|[-._]+$/g, "");
  return out || fallback;
}
function toResolver(designSystem, warnings, opts) {
  const seen = new Set(warnings || []);
  const warn = (m) => {
    if (warnings && !seen.has(m)) {
      seen.add(m);
      warnings.push(m);
    }
  };
  const ds = designSystem || {};
  const collections = ds.collections || [];
  const vars = ds.variables || [];
  const declared = /* @__PURE__ */ new Map(), plain = /* @__PURE__ */ new Map();
  for (const c of collections) {
    if (!c || c.name == null) continue;
    const name = String(c.name);
    if (!declared.has(name)) declared.set(name, c);
    if (c.extended === true) continue;
    const list = getOrInit(plain, name, () => []);
    if (!c.key || !list.some((o) => o.key === c.key)) list.push(c);
  }
  const groups = /* @__PURE__ */ new Map();
  for (const v of vars) {
    const name = String(v && v.collection || ""), named = plain.get(name) ?? [];
    const twin = named.filter((c) => c.key).length > 1 ? collectionOf(v, named) : void 0;
    getOrInit(groups, twin ?? name, () => ({ name, ...ifDefined("twin", twin), vars: [] })).vars.push(v);
  }
  const twinTag = (name, key) => {
    const others = (plain.get(name) ?? []).filter((o) => o.key !== key);
    let n = KEY_TAG_LEN;
    while (n < key.length && others.some((o) => o.key?.slice(0, n).toLowerCase() === key.slice(0, n).toLowerCase())) n++;
    return key.slice(0, n).toLowerCase();
  };
  const plan = dtcgPlan(ds);
  const takenFiles = /* @__PURE__ */ new Map();
  function reserveFile(base, ext, owner) {
    let candidate = `${RESOLVER_DIR}/${base}${ext}`, n = 1;
    while (takenFiles.has(candidate.toLowerCase())) {
      n += 1;
      const next = `${RESOLVER_DIR}/${base}-${n}${ext}`;
      warn(`resolver file '${candidate}' for ${owner} collides with ${takenFiles.get(candidate.toLowerCase())} after sanitizing the name \u2014 wrote '${next}' instead`);
      candidate = next;
    }
    takenFiles.set(candidate.toLowerCase(), owner);
    return candidate;
  }
  const takenKeys = { set: /* @__PURE__ */ new Set(), modifier: /* @__PURE__ */ new Set() };
  function reserveKey(name, kind) {
    let candidate = name, n = 1;
    while (takenKeys[kind].has(candidate)) {
      n += 1;
      const next = `${name} ${n}`;
      warn(`resolver ${kind} name '${candidate}' is already used \u2014 renamed to '${next}'`);
      candidate = next;
    }
    takenKeys[kind].add(candidate);
    return candidate;
  }
  const sets = nullProto();
  const modifiers = nullProto();
  const files = nullProto();
  const resolutionOrder = [];
  const modifierRefs = [];
  for (const { name: collName, twin, vars: groupVars } of groups.values()) {
    const c = twin ?? declared.get(collName), twinKey = twin?.key || void 0;
    const label = twinKey ? sharedCollectionName(collName, twinKey) : collName || "tokens";
    const fileBase = fileSlug(twinKey ? `${collName}-${twinTag(collName, twinKey)}` : label, "tokens");
    const figma = { collection: collName || null, ...ifDefined("collectionKey", twinKey) };
    const sub = { ...ifDefined("colorProfile", ds.colorProfile), collections, variables: groupVars };
    const base = buildTree(sub, warn, opts, (v) => baseValue(v, collections), false, plan);
    if (!Object.keys(base).length) continue;
    const setName = reserveKey(label, "set");
    const setFile = reserveFile(fileBase, ".json", `set '${label}'`);
    files[setFile] = base;
    sets[setName] = { description: `${label} (default mode values)`, sources: [{ $ref: setFile }], $extensions: { "figma.com": figma } };
    resolutionOrder.push({ $ref: `#/sets/${ptrEsc(setName)}` });
    const modes = [];
    for (const m of c && c.modes || []) if (!modes.includes(m)) modes.push(m);
    for (const v of groupVars) for (const m of Object.keys(v && v.values || {})) if (!modes.includes(m)) modes.push(m);
    if (modes.length < 2) continue;
    const contexts = nullProto();
    let nonEmpty = 0;
    for (const m of modes) {
      const tree = buildTree(sub, warn, opts, (v) => {
        const values = v && v.values || {};
        const def2 = defaultModeName(v, collections);
        if (m === def2 || values[m] === void 0) return SKIP;
        const bv = baseValue(v, collections, def2);
        return JSON.stringify(values[m]) === JSON.stringify(bv) ? SKIP : values[m];
      }, false, plan);
      if (!Object.keys(tree).length) {
        contexts[m] = [];
        continue;
      }
      const file = reserveFile(`${fileBase}.${fileSlug(m, "mode")}`, ".json", `collection '${label}' mode '${m}'`);
      files[file] = tree;
      contexts[m] = [{ $ref: file }];
      nonEmpty += 1;
    }
    if (!nonEmpty) continue;
    const modName = reserveKey(label, "modifier");
    const def = c && c.default != null && modes.includes(c.default) ? c.default : modes[0] ?? "";
    modifiers[modName] = { description: `${label} mode`, contexts, default: def, $extensions: { "figma.com": { ...figma, defaultMode: def } } };
    modifierRefs.push({ $ref: `#/modifiers/${ptrEsc(modName)}` });
  }
  const brands = brandsOf(ds);
  for (const c of collections) {
    if (!c || c.extended !== true) continue;
    const name = String(c.name), label = brands.label(name, c.key), tag = brands.tag(name, c.key);
    const fileBase = fileSlug(tag ? `${name}-${tag}` : name, "tokens");
    let off = "none";
    for (let n = 2; (c.modes || []).includes(off); n++) off = "none-" + n;
    const contexts = nullProto();
    contexts[off] = [];
    let overridden = 0;
    for (const m of c.modes || []) {
      const tree = buildTree(ds, warn, opts, (v) => {
        const hit = extensionOverrides(v).find((o) => brands.owns(c, o.extension) && o.mode === m);
        return hit ? hit.value : SKIP;
      }, false, plan);
      if (!Object.keys(tree).length) {
        contexts[m] = [];
        continue;
      }
      const file = reserveFile(`${fileBase}.${fileSlug(m, "mode")}`, ".json", `extended collection '${label}' mode '${m}'`);
      files[file] = tree;
      contexts[m] = [{ $ref: file }];
      overridden += 1;
    }
    if (!overridden) continue;
    const modName = reserveKey(label, "modifier");
    modifiers[modName] = { description: `${label} overrides (extended collection)`, contexts, default: off, $extensions: { "figma.com": { collection: name, ...ifDefined("collectionKey", tag ? c.key : void 0), defaultMode: off } } };
    modifierRefs.push({ $ref: `#/modifiers/${ptrEsc(modName)}` });
  }
  for (const r of modifierRefs) resolutionOrder.push(r);
  const resolver = {
    $schema: RESOLVER_SCHEMA,
    ...ds.file ? { name: String(ds.file) } : {},
    // optional, but the filename alone rarely says which Figma file
    version: RESOLVER_VERSION,
    // REQUIRED, MUST be "2025.10"
    sets,
    ...Object.keys(modifiers).length ? { modifiers } : {},
    // omitted rather than empty: nothing to condition on
    resolutionOrder
    // REQUIRED
  };
  return { resolver, files };
}
function lintTokens(designSystem, opts) {
  const warnings = [];
  const notes = [];
  toDTCG(designSystem, warnings, opts, notes);
  notes.push(...cssPlan(designSystem).notes);
  warnings.push(...collisionMessages(notes, opts));
  lintNames(designSystem, opts, warnings);
  if (opts?.textStyles?.length || opts?.effectStyles?.length) {
    if (cssFilesOf(opts).includes("tokens.css")) toCSS(designSystem, opts, [], warnings);
    if (opts.tailwind) warnings.push(...toTailwind(designSystem, opts, []).warnings);
  }
  return dedupe(warnings);
}
var dedupe = (list) => [...new Set(list)];
function cssFilesOf(opts) {
  return opts && opts.cssFiles ? [...opts.cssFiles] : opts && opts.tailwind ? ["tokens.css", "theme.css"] : ["tokens.css"];
}
function lintNames(designSystem, opts, warnings) {
  const base = designSystem && designSystem.variables || [];
  const rows = base.flatMap((v) => (v.extensions || []).map((e) => ({ of: v, row: {
    ...extensionRow(v, e),
    ...ifDefined("scopes", v.scopes),
    values: Object.fromEntries(extensionOverrides(v).filter((o) => o.extension === e).map((o) => [o.mode, o.value]))
  } })));
  const vars = base.concat(rows.map((r) => r.row));
  const origin = base.concat(rows.map((r) => r.of));
  const files = cssFilesOf(opts);
  const inCss = files.join("/") || "the CSS";
  for (const b of brandsOf(designSystem).clashes) {
    warnings.push(`several extended collections are named '${b.name}': each is told apart by its key (${b.labels.map((l) => `'${l}'`).join(", ") || "none has one"})` + (b.keyless ? " \u2014 but one of them has no key in this export, so its values may be mixed with another's: pull again, or give them different names in Figma" : "") + (b.undeclared.length ? ` \u2014 but this export does not list ${b.undeclared.map((l) => `'${l}'`).join(", ")} as a collection, so only tokens.dtcg.json has its values: pull again` : ""));
  }
  warnings.push(...planModeScopes(designSystem).warnings);
  const names = new Set(vars.map((v) => segs(v.name).join(".")).filter(Boolean));
  for (const v of vars) for (const m of Object.keys(v.values || {})) {
    for (const target of aliasNames(v.values[m])) {
      if (!names.has(segs(target).join("."))) warnings.push(`token '${v.name}' (mode ${m}) references undefined token '${target}'`);
    }
  }
  let plan = null;
  for (const v of vars) {
    if (v.type !== "COLOR") continue;
    for (const m of Object.keys(v.values || {})) {
      const raw = v.values[m];
      if (!isComposed(raw)) continue;
      const { opacity } = raw.composed;
      if (isAlias(opacity)) {
        plan = plan || cssPlan(designSystem);
        if (!cssPercentVar(plan, aliasTarget(plan, opacity.aliasOf, v), opts)) {
          warnings.push(`token '${v.name}' (mode ${m}) is a composed colour whose opacity '${opacity.aliasOf}' is not an OPACITY/COLOR_OPACITY-scoped number (its CSS is not a percentage); ${inCss} carr${files.length > 1 ? "y" : "ies"} the colour only \u2014 the opacity is in tokens.dtcg.json $extensions["figma.com"]`);
          break;
        }
      } else if (pctOutOfRange(opacity)) {
        warnings.push(`token '${v.name}' (mode ${m}) is a composed colour with opacity ${opacity}, outside Figma's 0\u2013100 range; clamped to ${clampOpacityPct(opacity)}% in ${inCss} (as Figma does); tokens.dtcg.json keeps ${opacity}`);
      }
    }
  }
  for (const v of vars) {
    if (classifyVariable(v, opts) !== "percent") continue;
    for (const m of Object.keys(v.values || {})) {
      const raw = v.values[m];
      const txt = typeof raw === "number" ? String(raw) : typeof raw === "string" && NUMERIC_TEXT.test(raw) ? raw : null;
      if (txt !== null && pctOutOfRange(Number(txt))) warnings.push(`token '${v.name}' (mode ${m}) is an opacity of ${txt}, outside Figma's 0\u2013100 range; clamped to ${clampOpacityPct(Number(txt))}% in ${inCss} (as Figma does); tokens.dtcg.json keeps ${txt}`);
    }
  }
  const brands = brandsOf(designSystem);
  const fontPlan = plan ?? cssPlan(designSystem);
  const fontIds = fontFamilyNames(fontPlan, base, opts).format;
  const asFont = (i) => {
    const o = origin[i], id = o && fontPlan.id(o);
    return id !== void 0 && fontIds.has(id);
  };
  for (const [i, v] of vars.entries()) {
    if (v.type !== "STRING") continue;
    const font = asFont(i);
    const rewritten = (raw) => font && typeof raw === "string" ? fontFamilyValue(raw, v.name).escaped : cssNeedsEscape(raw);
    const modes = Object.keys(v.values || {}).filter((m) => rewritten(v.values[m]));
    const of = i < base.length ? "" : ` of '${brands.label(v.collection ?? "", v.collectionKey)}'`;
    if (modes.length) warnings.push(`token '${v.name}' (mode ${modes.join(", ")}${of}) contains CSS-structural characters; escaped for safety in ${inCss}`);
  }
  const modeNames = /* @__PURE__ */ new Set();
  for (const c of designSystem && designSystem.collections || []) for (const m of c.modes || []) modeNames.add(m);
  for (const v of vars) for (const m of Object.keys(v.values || {})) modeNames.add(m);
  for (const m of modeNames) {
    if (cssAttrNeedsEscape(m)) warnings.push(`mode '${m}' contains a quote, backslash or line break; escaped in its ${inCss} selector`);
  }
  for (const v of vars) {
    if (v.type === "FLOAT" && unitDecision(v, opts) === "name") {
      warnings.push(`token '${v.name}' has no narrowed scopes (Figma's ALL_SCOPES default); emitted UNITLESS because its name reads as an opacity/font-weight \u2014 scope it in Figma to make this explicit`);
    }
    const s = segs(v.name);
    if (!s.length) continue;
    const folded = cssVarName(v.name);
    if (!hasLetter(v.name) && isRespelled(v.name)) {
      if (files.includes("tokens.css")) warnings.push(`token '${v.name}' has no letter or digit, so its name is the code points of its characters: ${folded} in tokens.css`);
    } else if (folded.normalize("NFC") !== ("--" + s.join("-")).normalize("NFC")) {
      const as = files.map((f) => `${f === "theme.css" ? twName(v, opts) : folded} in ${f}`).join(", ");
      warnings.push(`token '${v.name}' contains characters that are illegal in a CSS custom property; emitted as ${as}`);
    }
  }
  return warnings;
}
function emitTokens(designSystem, opts) {
  const warnings = [];
  const notes = [];
  const dtcg = toDTCG(designSystem, warnings, opts, notes);
  const styleWarnings = [];
  const css = toCSS(designSystem, opts, notes, cssFilesOf(opts).includes("tokens.css") ? styleWarnings : void 0);
  const tailwind = opts && opts.tailwind ? toTailwind(designSystem, opts, notes) : void 0;
  const { resolver, files } = toResolver(designSystem, warnings, opts);
  const collisions = collisionMessages(notes, opts);
  if (tailwind) warnings.push(...tailwind.warnings);
  lintNames(designSystem, opts, warnings);
  warnings.push(...styleWarnings);
  return { dtcg, css, tailwind, resolver, resolverFiles: files, warnings: dedupe(collisions.concat(warnings)), collisions };
}
function webNames(ds, opts, file) {
  const plan = file === "tokens.css" ? cssPlan(ds) : themePlan(ds, opts);
  const plain = (v) => file === "tokens.css" ? cssVarName(v.name) : twName(v, opts);
  return [...(ds.variables || []).map((v) => {
    const name = plan.id(v), tag = shortKey(v);
    return name === void 0 ? null : { figma: v.name, name, also: [...tag ? [disambiguated(plain(v), tag, "css")] : [], plain(v)] };
  }), ...planModeScopes(ds).attributes.map((a) => ({ figma: a.collection, name: a.attribute }))];
}
function resolverNames(ds, opts) {
  const { sets, modifiers } = toResolver(ds, [], opts).resolver;
  const rows = (figma, refs) => refs.flatMap((s) => s && typeof s === "object" && "$ref" in s ? [{ figma, name: String(s.$ref) }] : []);
  return [...Object.entries(sets ?? {}).flatMap(([name, s]) => rows(name, s.sources)), ...Object.entries(modifiers ?? {}).flatMap(([name, m]) => Object.entries(m.contexts).flatMap(([mode, refs]) => rows(`${name}, mode ${mode}`, refs)))];
}
var hasRespelled = (ds, styles) => [...(ds.variables || []).map((v) => v.name), ...(ds.collections || []).flatMap((c) => [c.name, ...c.modes || []]), ...styles.text.flatMap((s) => [s.name, s.font]), ...styles.effect.map((s) => s.name)].some((n) => typeof n === "string" && isRespelled(n));
var cssWritten = (ds, opts, name, text) => ({ name, kind: "css", text, names: () => webNames(ds, opts, name) });
var nativeWritten = (ds, platform, styles, out) => ({ name: out.file, kind: "native", text: out.text, names: () => nativeNames(ds, platform, { textStyles: styles.text, effectStyles: styles.effect }) });
function renamesOver(f, was, source, sha) {
  const m = source === void 0 ? null : sourceLineOf(source);
  const same = m !== null && m[3] === sha.catalog && (f.kind !== "native" || m[5] === sha.styles);
  return renamesOf(withNamesBefore(f.names), f.names(), namesIn(was, f.kind), namesIn(f.text, f.kind), same);
}
function renameNotes(files, old, shown, ds, styles) {
  if (!old.size) return [];
  const sha = { catalog: catalogProvenance(ds).sha, styles: stylesProvenance(styles).sha };
  return files.flatMap((f) => {
    const was = old.get(f.name);
    if (was === void 0) return [];
    return renameNote(shown(f.name), f.kind, renamesOver(f, was, f.kind === "resolver" ? old.get("tokens.css") : was, sha));
  });
}
var canonJson = (x) => {
  if (Array.isArray(x)) return "[" + x.map(canonJson).join(",") + "]";
  if (x && typeof x === "object") {
    return "{" + Object.entries(x).filter(([, v]) => v !== void 0).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => JSON.stringify(k) + ":" + canonJson(v)).join(",") + "}";
  }
  return JSON.stringify(x) ?? "null";
};
var cmpStr2 = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function catalogProvenance(ds) {
  const collections = (ds.collections || []).map((c) => canonJson(c)).sort(cmpStr2);
  const variables = (ds.variables || []).map((v) => ({ sort: [v.collection ?? "", v.name, v.key ?? ""].join("\0"), json: canonJson(v) })).sort((a, b) => cmpStr2(a.sort, b.sort) || cmpStr2(a.json, b.json)).map((v) => v.json);
  const sha = sha256Hex(`{"collections":[${collections.join(",")}],"variables":[${variables.join(",")}]}`).slice(0, 12);
  return { count: (ds.variables || []).length, sha };
}
var PROVENANCE_RE = /designtwin-source: (.+?) · (\d+) variables · sha256 ([0-9a-f]{12})(?: · (\d+) styles · sha256 ([0-9a-f]{12}))?/;
function stylesBeside(input) {
  const dir = path4.dirname(input);
  const text = readOptionalDoc(path4.join(dir, STYLE_KIND_ROWS.text.file), "text styles", isTextStylesDoc);
  const effect = readOptionalDoc(path4.join(dir, STYLE_KIND_ROWS.effect.file), "effect styles", isEffectStylesDoc);
  return { text: text ? text.styles : [], effect: effect ? effect.styles : [] };
}
function stylesNotIn(input) {
  const dir = path4.dirname(input), out = { text: [], effect: [] };
  const text = path4.join(dir, STYLE_KIND_ROWS.text.file), effect = path4.join(dir, STYLE_KIND_ROWS.effect.file);
  if (fs4.existsSync(text)) {
    const r = loadDocFile(text, "text styles", isTextStylesDoc);
    if ("error" in r) return r;
    out.text = r.doc.styles;
  }
  if (fs4.existsSync(effect)) {
    const r = loadDocFile(effect, "effect styles", isEffectStylesDoc);
    if ("error" in r) return r;
    out.effect = r.doc.styles;
  }
  return out;
}
var stylesCount = (s) => `${s.text.length} text styles, ${s.effect.length} effect styles`;
function stylesProvenance(s) {
  const inOrder2 = (list) => list.map(canonJson).join(",");
  return { count: s.text.length + s.effect.length, sha: sha256Hex(`{"text":[${inOrder2(s.text)}],"effect":[${inOrder2(s.effect)}]}`).slice(0, 12) };
}
function sourceName(input) {
  const abs = path4.resolve(input);
  const parent = path4.basename(path4.dirname(abs));
  return parent ? `${parent}/${path4.basename(abs)}` : path4.basename(abs);
}
function provenanceLine(input, ds, comment, styles) {
  const { count, sha } = catalogProvenance(ds);
  const st = styles && stylesProvenance(styles);
  const body = `designtwin-source: ${commentText(sourceName(input))} \xB7 ${count} variables \xB7 sha256 ${sha}${st ? ` \xB7 ${st.count} styles \xB7 sha256 ${st.sha}` : ""}`;
  return comment === "css" ? `/* ${body} */
` : `// ${body}
`;
}
var P3_SAYS = "its P3 values written as hex, which code reads as sRGB (more muted than in Figma). tokens.dtcg.json has them as display-p3";
function p3Line(ds, comment) {
  if (!isP3(ds.colorProfile)) return "";
  const body = `This Figma file is Display P3: the colours below are ${P3_SAYS}.`;
  return comment === "css" ? `/* ${body} */
` : `// ${body}
`;
}
function lookupColor(ds, query) {
  const q = normHex(query);
  if (q === null) return null;
  const withAlpha = q.length === 9;
  const same = (hex) => withAlpha ? (hex.length === 7 ? hex + "ff" : hex) === q : hex.slice(0, 7) === q.slice(0, 7);
  const resolver = variableResolver(ds);
  const hits = [];
  for (const v of ds.variables || []) {
    if (v.type !== "COLOR") continue;
    for (const mode of Object.keys(v.values || {})) {
      const r = resolver.resolve(v, { mode });
      const hex = r.variable && r.variable.type === "COLOR" && isHexish(r.value) ? normHex(r.value) : null;
      if (hex !== null && same(hex)) hits.push({ name: v.name, collection: v.collection ?? "(no collection)", mode, hex, via: r.via });
    }
  }
  return hits;
}
function mixedRootModes(ds) {
  const collections = ds.collections || [];
  const colour = /* @__PURE__ */ new Set();
  for (const v of ds.variables || []) {
    if (v.type !== "COLOR") continue;
    const c = collectionOf(v, collections);
    if (c && (c.modes || []).length > 1) colour.add(c);
  }
  const list = [...colour];
  const assumed = (c) => c.default === void 0 || !c.modes.includes(c.default);
  const defOf = (c) => assumed(c) ? c.modes[0] ?? "?" : c.default ?? "?";
  const mixed = /* @__PURE__ */ new Set();
  for (const a of list) {
    for (const b of list) {
      if (a !== b && defOf(a) !== defOf(b) && a.modes.some((m) => b.modes.includes(m))) {
        mixed.add(a);
        mixed.add(b);
      }
    }
  }
  if (!mixed.size) return null;
  const byDefault = /* @__PURE__ */ new Map();
  for (const c of list) if (mixed.has(c)) getOrInit(byDefault, defOf(c), () => []).push(c);
  const groups = [...byDefault].sort((x, y) => y[1].length - x[1].length || cmpStr2(x[0], y[0]));
  const named = (cs) => cs.map((c) => `'${c.name}'${assumed(c) ? " (the export names no default mode \u2014 its first mode assumed)" : ""}`).join(", ");
  return `:root mixes modes: ` + groups.map(([mode, cs], i) => `${named(cs)} ${i ? "" : cs.length > 1 ? "default " : "defaults "}to '${mode}'`).join("; ") + ` \u2014 :root takes each collection's DEFAULT mode, so a screen drawn in one of these modes shows the other mode's values for the other collections' tokens. Set each collection's mode on the screen's root element (its export's resolvedModes says which), or have the designer give these collections one default`;
}
var sourceLineOf = (text) => PROVENANCE_RE.exec(text.slice(0, 4096));
function notOurs(file) {
  let text;
  try {
    text = fs4.readFileSync(file, "utf8");
  } catch (e) {
    const code = e instanceof Error && "code" in e ? e.code : void 0;
    return code === "ENOENT" || code === "ENOTDIR" ? null : `it is there and could not be read (${errMsg(e)})`;
  }
  return sourceLineOf(text) ? null : "it has no designtwin-source line, so it may be hand-written";
}
function inTheWayOf(dir) {
  for (let p = path4.resolve(dir); ; p = path4.dirname(p)) {
    let unread;
    const shown = p === path4.resolve(dir) ? dir : path4.isAbsolute(dir) ? p : path4.relative("", p) || ".";
    try {
      return fs4.statSync(p).isDirectory() ? null : { at: shown, what: "a file, not a folder" };
    } catch (e) {
      unread = e;
    }
    try {
      if (fs4.lstatSync(p).isSymbolicLink()) return { at: shown, what: errCode(unread) === "ENOENT" ? "a link that leads nowhere" : `a link that cannot be followed (${errMsg(unread)})` };
    } catch {
    }
    if (p === path4.dirname(p)) return null;
  }
}
function leadsTo(file) {
  let p = file;
  for (let hops = 0; ; hops++) {
    let link;
    try {
      link = fs4.readlinkSync(p);
    } catch {
      return p;
    }
    if (hops >= 40) throw Object.assign(new Error(`ELOOP: too many links to follow, '${file}'`), { code: "ELOOP" });
    p = path4.resolve(path4.dirname(p), link);
  }
}
var signalsHeld = false;
function holdSignals() {
  if (signalsHeld) return;
  signalsHeld = true;
  for (const sig2 of process.platform === "win32" ? ["SIGINT", "SIGTERM"] : ["SIGINT", "SIGTERM", "SIGHUP"]) {
    const on = () => {
      process.off(sig2, on);
      process.kill(process.pid, sig2);
    };
    try {
      process.on(sig2, on);
    } catch {
    }
  }
}
var HOST_TAG = crypto2.createHash("sha256").update(os.hostname()).digest("hex").slice(0, 8);
var tmpName = () => `.tmp-${HOST_TAG}-${process.pid}-${crypto2.randomBytes(4).toString("hex")}`;
var STALE_TMP_MS = 6e4;
function staleBeside(to) {
  const dir = path4.dirname(to), name = path4.basename(to);
  let names = [];
  try {
    names = fs4.readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    const m = n.startsWith(name + ".tmp-") ? /^([0-9a-f]{8})-(\d+)-[0-9a-f]{8}$/.exec(n.slice(name.length + 5)) : null, pid = Number(m?.[2]);
    if (!m || m[1] !== HOST_TAG || !Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) return [];
    try {
      process.kill(pid, 0);
      return [];
    } catch (e) {
      if (errCode(e) !== "ESRCH") return [];
    }
    try {
      const st = fs4.lstatSync(path4.join(dir, n));
      return st.isFile() && Date.now() - st.mtimeMs >= STALE_TMP_MS ? [path4.join(dir, n)] : [];
    } catch {
      return [];
    }
  });
}
function keepOwner(tmp, was) {
  let now;
  try {
    now = fs4.statSync(tmp);
  } catch {
    return;
  }
  if (now.uid === was.uid && now.gid === was.gid) return;
  try {
    fs4.chownSync(tmp, was.uid, was.gid);
    return;
  } catch {
  }
  if (now.gid !== was.gid) {
    try {
      fs4.chownSync(tmp, now.uid, was.gid);
    } catch {
    }
  }
}
function makeFolder(dir) {
  const there = () => {
    try {
      return fs4.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  };
  if (there()) return void 0;
  try {
    return fs4.mkdirSync(dir, { recursive: true });
  } catch (e) {
    if (errCode(e) === "EEXIST" && there()) return void 0;
    throw e;
  }
}
function writeTogether(files, staged) {
  const made = [], ready = [];
  const drop = (from) => {
    for (const s of ready.slice(from)) {
      try {
        fs4.rmSync(s.tmp, { force: true });
      } catch {
      }
    }
  };
  const unmake = (dir) => {
    let names = [];
    try {
      names = fs4.readdirSync(dir);
    } catch {
      return;
    }
    for (const n of names) unmake(path4.join(dir, n));
    try {
      fs4.rmdirSync(dir);
    } catch {
    }
  };
  const places = [];
  for (const { file, text } of files) {
    let to;
    try {
      to = leadsTo(file);
    } catch (e) {
      return `cannot write '${file}' (${errMsg(e)}).
Nothing was written.`;
    }
    let was = null;
    try {
      was = fs4.statSync(to);
    } catch {
    }
    places.push({ file, text, to, was });
  }
  const locked = places.filter((p) => {
    if (!p.was?.isFile()) return false;
    try {
      fs4.accessSync(p.to, fs4.constants.W_OK);
      return false;
    } catch {
      return true;
    }
  });
  if (locked.length) {
    return locked.map((p) => `cannot write the file '${p.file}': it is read-only${p.to === p.file ? "" : ` (the link leads to '${p.to}')`}.`).join("\nerror  ") + `
Nothing was written. Make ${locked.length > 1 ? "those files" : "it"} writable or move ${locked.length > 1 ? "them" : "it"} away, and run this again.`;
  }
  holdSignals();
  let at = "";
  try {
    for (const { file, text, to, was } of places) {
      at = file;
      const first = makeFolder(path4.dirname(file));
      if (first !== void 0) made.push(first);
      for (const old2 of staleBeside(to)) {
        try {
          fs4.rmSync(old2, { force: true });
        } catch {
        }
      }
      const tmp = to + tmpName(), inPlace = was !== null && was.isFile() && was.nlink > 1;
      let old = null;
      if (inPlace) {
        try {
          old = fs4.readFileSync(to);
        } catch {
        }
      }
      ready.push({ tmp, to, file, text, inPlace, old });
      fs4.writeFileSync(tmp, text, { flag: "wx" });
      if (was?.isFile() && process.platform !== "win32") {
        keepOwner(tmp, was);
        fs4.chmodSync(tmp, was.mode & 4095);
      }
    }
    staged?.();
  } catch (e) {
    drop(0);
    for (const dir of made.reverse()) unmake(dir);
    return `cannot write '${at}' (${errMsg(e)}).
Nothing was written.`;
  }
  for (const [i, s] of ready.entries()) {
    try {
      if (s.inPlace) {
        fs4.writeFileSync(s.to, s.text);
        fs4.rmSync(s.tmp, { force: true });
      } else renameOver(s.tmp, s.to);
    } catch (e) {
      drop(i);
      const done = ready.slice(0, i).map((x) => `'${x.file}'`);
      let cut = false;
      if (s.inPlace) {
        let now = null;
        try {
          now = fs4.readFileSync(s.to);
        } catch {
        }
        if (!s.old || !now || !now.equals(s.old)) {
          try {
            if (!s.old) throw e;
            fs4.writeFileSync(s.to, s.old);
          } catch {
            cut = true;
          }
        }
      }
      if (cut) {
        return `cannot put '${s.file}' in place (${errMsg(e)}).
'${s.file}' has another name too (a hard link), so it is written in its place and not swapped in whole: that write stopped part-way and what the file had could not be put back, so it may be cut short. ${done.length ? `Already replaced: ${done.join(", ")}; the` : "No other file was written: the"} other files are as they were, so the set is mixed \u2014 run this again once that is solved.`;
      }
      return `cannot put '${s.file}' in place (${errMsg(e)}).
${done.length ? `Already replaced: ${done.join(", ")}; the other files are as they were, so the set is mixed \u2014 run this again once that is solved.` : "Nothing was written."}`;
    }
  }
  return null;
}
function oldNamesIn(generated, text, ds, styles) {
  if (!hasRespelled(ds, styles)) return 0;
  const platform = Object.keys(PLATFORMS).find((p) => path4.extname(PLATFORMS[p]?.file ?? "") === path4.extname(generated).toLowerCase());
  const theme = /^\s*@theme\b/m.test(text), opts = { tailwind: theme };
  const now = platform !== void 0 ? nativeWritten(ds, platform, styles, toNative(ds, platform, { textStyles: styles.text, effectStyles: styles.effect })) : theme ? cssWritten(ds, opts, "theme.css", toTailwind(ds, opts).text) : cssWritten(ds, opts, "tokens.css", toCSS(ds, opts));
  return renameCount(renamesOver(now, text, text, { catalog: catalogProvenance(ds).sha, styles: stylesProvenance(styles).sha }));
}
function checkGenerated(ds, input, generated, cmd) {
  let text;
  try {
    text = fs4.readFileSync(generated, "utf8");
  } catch (e) {
    console.error(`error  --check: '${generated}' could not be read (${errMsg(e)}).`);
    return 2;
  }
  const m = sourceLineOf(text);
  if (!m) {
    console.error(`no designtwin-source line in '${generated}' \u2014 it was generated before the line existed, or by hand: regenerate once with ${cmd} <outDir> [the same flags], then --check works (a file without the line is never replaced: move this one away first).`);
    return 2;
  }
  if (m[5] === void 0) {
    const there = stylesNotIn(input);
    if ("error" in there) console.error(`note  ${generated} has no text or effect styles in its source line, so only its variables are checked; the style files beside ${input} cannot be read: ${there.error}`);
    else if (there.text.length + there.effect.length) console.error(`note  ${generated} holds none of the styles beside ${input} (${stylesCount(there)}), so only its variables are checked \u2014 re-run ${cmd} <outDir> [the same flags] to add them`);
  }
  const now = catalogProvenance(ds);
  const styles = m[5] === void 0 ? { text: [], effect: [] } : stylesBeside(input), stylesNow = m[5] === void 0 ? null : stylesProvenance(styles);
  const stylesSame = stylesNow === null || stylesNow.sha === m[5];
  const sayOldNames = () => {
    const n = oldNamesIn(generated, text, ds, styles);
    if (n) console.error(`note  ${n} name(s) in ${generated} are spelled as in 0.4.0 and earlier, without the letters that are not in English: a new run renames them. Write it over this file (its folder as <outDir>): only then does it list each old name with its new one, for you to change in the code`);
  };
  if (m[3] === now.sha && stylesSame) {
    sayOldNames();
    console.log(`current  ${generated} was generated from ${m[1]} (${m[2]} variables, sha ${m[3]}${stylesNow ? `; ${m[4]} styles, sha ${m[5]}` : ""}) \u2014 same content as ${input}${stylesNow ? " and the style files beside it" : ""}`);
    return 0;
  }
  const here = sourceName(input);
  if (m[1] !== commentText(m[1]?.includes("/") ? here : path4.basename(input))) {
    console.error(`other source  ${generated} was generated from ${m[1]}, not ${here} \u2014 pass that file: ${scriptCmd("tokens")} <path to ${m[1]}> --check ${shellArg(generated)}`);
    return 2;
  }
  sayOldNames();
  if (m[3] === now.sha && stylesNow !== null) {
    console.error(`stale  ${generated} was generated from ${m[4]} styles (sha ${m[5]}); the style files beside ${input} now hold ${stylesNow.count} (sha ${stylesNow.sha}) \u2014 re-run ${cmd} <outDir> [the same flags]`);
    return 1;
  }
  console.error(`stale  ${generated} was generated from ${m[2]} variables (sha ${m[3]}); ${input} now has ${now.count} (sha ${now.sha})${stylesSame ? "" : ", and the style files beside it changed too"} \u2014 re-run ${cmd} <outDir> [the same flags]`);
  return 1;
}
function main(args) {
  const USAGE = `usage: ${scriptCmd("tokens")} <design/export/design-system/tokens.json | design/export/variables.json> [outDir]
       [--native swiftui|compose|flutter|react-native] [--package <kotlin.package>] [--web tailwind] [--also-generic]
       With --web/--native, ONLY the target's file is written to [outDir]; pass --also-generic to
       additionally write the generic set (tokens.dtcg.json, tokens.css, tokens.resolver.json, tokens/).
       A CSS / native file already there with no \`designtwin-source:\` line (a hand-written one) is never replaced: the run writes nothing and exits 1.
       So does a run whose [outDir] is a file, or whose tokens/ folder in it is, or that finds a folder, or a read-only file, where one of its files goes.
       The files of a run are put in place together, once all are written: a run that cannot write one of them leaves the folder as it was.
       Without a target flag, only the generic set is written (unchanged).
       The style files beside the catalog (styles.text.json, styles.effect.json) are read too: into a native file's typography and effects, and into
       tokens.css / theme.css as --text-\u2026, --shadow-\u2026, --blur-\u2026 and --backdrop-blur-\u2026 properties (not into the JSON files, which hold variables only);
       one that is there but cannot be read ends the run with exit 2 and nothing written.
       Every CSS / native file it writes starts with a \`designtwin-source:\` line (input as <parent dir>/<name>, variable count, hash of its content;
       a native file's also counts and hashes those style files, and so does a CSS file's when there are styles).
       Names that are not in English keep their letters in tokens.css and are spelled in ASCII in the other files. When a file this run replaces has names
       made before that, every renamed token is listed, old name and new: change them in your code.
       A Display P3 file's colours are written as their P3 hex, unconverted: a warning, and a comment under that line, say so.
       ${scriptCmd("tokens")} <catalog> --check <generated file>   writes nothing: exit 0 when the file is current, 1 when the catalog has changed since, 2 when it has no source line or was generated from a different file or the command line is wrong
       ${scriptCmd("tokens")} <catalog> --lookup <hex> [--lookup <hex> \u2026]   writes nothing (ffbc1c, or quote '#ffbc1c': an unquoted # is a shell comment): every COLOR variable that resolves to that hex, per mode, directly or through an alias (exit 1 when none, 2 on a usage error)`;
  const OPTIONS = { native: { type: "string" }, web: { type: "string" }, package: { type: "string" }, "also-generic": { type: "boolean" }, check: { type: "string" }, lookup: { type: "string", multiple: true }, help: { type: "boolean", short: "h" } };
  const readOnlyRun = args.some((x) => /^--(check|lookup)(=|$)/.test(x));
  const usageExit = readOnlyRun ? 2 : 1;
  const { values: flags, positionals } = cliParse("tokens", args, OPTIONS, USAGE, usageExit, (a) => parseArgs2({ args: a, options: OPTIONS, allowPositionals: true }));
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  const { native, web, package: kotlinPackage } = flags;
  const alsoGeneric = !!flags["also-generic"];
  const input = positionals[0];
  if (input === "") {
    console.error(`tokens: the catalog is "" (an unset variable?): give the tokens.json or variables.json to read
${USAGE}`);
    return usageExit;
  }
  if (!input) {
    console.error(USAGE);
    return usageExit;
  }
  if (!cliOnce("tokens", args, OPTIONS, USAGE)) return usageExit;
  if (!cliNoEmpty("tokens", flags, USAGE)) return usageExit;
  if (readOnlyRun && positionals.length > 1) {
    console.error(`tokens: unexpected argument ${positionals.slice(1).join(", ")} (--check and --lookup write nothing, so they take the catalog alone)
${USAGE}`);
    return usageExit;
  }
  if (!cliArity("tokens", positionals, 1, 2, USAGE)) return usageExit;
  if (positionals[1] === "") {
    console.error(`tokens: the output folder is "" (an unset variable?): leave it out to write into the current folder
${USAGE}`);
    return usageExit;
  }
  const outDir = positionals[1] ?? ".";
  if (native !== void 0 && !platformOf(native)) {
    console.error(`--native: unknown platform "${native}"
${USAGE}`);
    return usageExit;
  }
  const WEB_TARGETS = { tailwind: "theme.css", "web-tailwind": "theme.css" };
  const webFile = web === void 0 ? void 0 : WEB_TARGETS[web];
  if (web !== void 0 && !webFile) {
    console.error(`--web: unknown target "${web}" (known: tailwind)
${USAGE}`);
    return usageExit;
  }
  const ds = readSplitFile(
    input,
    "token catalog",
    isTokensDoc,
    "variables",
    "design-system/tokens.json",
    NO_DESIGN_SYSTEM_HINT + "\n       A single-screen pull DOES write design/export/variables.json \u2014 pass that instead."
  );
  const lookups = flags.lookup || [];
  if (flags.check !== void 0 || lookups.length) {
    if (flags.check !== void 0 && lookups.length) {
      console.error(`--check and --lookup are separate runs
${USAGE}`);
      return usageExit;
    }
    const cmd = `${scriptCmd("tokens")} ${shellArg(input)}`;
    if (flags.check !== void 0) return checkGenerated(ds, input, flags.check, cmd);
    let status = 0;
    for (const q of lookups) {
      const hits = lookupColor(ds, q);
      if (hits === null) {
        console.error(`error  --lookup '${q}' is not a hex colour (#rgb, #rrggbb or #rrggbbaa)`);
        return 2;
      }
      for (const h of hits) console.log(`${h.name}  [${h.collection} / ${h.mode}]  ${h.hex}  (${h.via.length ? "via " + h.via.join(" -> ") : "direct"})`);
      if (!hits.length) {
        console.error(`no variable in ${input} resolves to ${normHex(q)} in any mode \u2014 a catalog holds only the variables its pulled nodes bind${/[\\/]libraries[\\/]/.test(path4.resolve(input)) ? "" : "; try the library catalog: design/export/libraries/<dir>/tokens.json"}`);
        status = 1;
      }
    }
    return status;
  }
  const hasTarget = web !== void 0 || native !== void 0;
  const writeGeneric = !hasTarget || alsoGeneric;
  const cssFiles = [...writeGeneric ? ["tokens.css"] : [], ...webFile !== void 0 ? [webFile] : []];
  const nativeFile = PLATFORMS[platformOf(native) ?? ""]?.file;
  const refused = [...cssFiles, ...nativeFile !== void 0 ? [nativeFile] : []].flatMap((name) => {
    const file = path4.join(outDir, name), why = notOurs(file);
    return why === null ? [] : [`error  this would overwrite '${file}': ${why}.`];
  });
  if (refused.length) {
    refused.forEach((line) => console.error(line));
    console.error(`Nothing was written. Pass another directory, or move ${refused.length > 1 ? "those files" : "that file"} away (or delete ${refused.length > 1 ? "them, if they are old generated ones" : "it, if it is an old generated one"}) and run this again.`);
    return 1;
  }
  const styles = stylesBeside(input);
  const hasStyles = styles.text.length + styles.effect.length > 0;
  const { dtcg, css, tailwind, resolver, resolverFiles, warnings } = emitTokens(ds, { tailwind: web !== void 0, sources: sourcesOf(ds, input), cssFiles, textStyles: styles.text, effectStyles: styles.effect });
  const genericCount = Object.keys(resolverFiles).length;
  const cssHead = provenanceLine(input, ds, "css", hasStyles ? styles : void 0) + p3Line(ds, "css");
  const nativeOut = native === void 0 ? null : toNative(ds, native, { ...ifDefined("package", kotlinPackage || void 0), textStyles: styles.text, effectStyles: styles.effect });
  const nativeText = nativeOut && provenanceLine(input, ds, "line", styles) + p3Line(ds, "line") + nativeOut.text;
  const files = [];
  const put = (text, ...at) => {
    files.push({ file: path4.join(outDir, ...at), text });
  };
  if (writeGeneric) {
    put(JSON.stringify(dtcg, null, 2), "tokens.dtcg.json");
    put(cssHead + css, "tokens.css");
    put(JSON.stringify(resolver, null, 2), "tokens.resolver.json");
    for (const rel of Object.keys(resolverFiles)) put(JSON.stringify(resolverFiles[rel], null, 2), ...rel.split("/"));
  }
  let canonicalFile = null;
  const tw = tailwind;
  if (web !== void 0 && webFile !== void 0 && tw !== void 0) {
    const file = webFile;
    put(cssHead + tw.text, file);
    canonicalFile = file;
    if (tw.tokens && !tw.utilities) warnings.push(`--web ${web}: no variable mapped to a Tailwind namespace, so ${file} generates no utilities \u2014 every token is a plain custom property you must reference with var()`);
    else if (tw.tokens > tw.utilities) warnings.push(`--web ${web}: ${tw.tokens - tw.utilities} of ${tw.tokens} token(s) match no Tailwind namespace (unitless FLOATs like opacity/font-weight, booleans, strings a font family aliases) \u2014 emitted as plain --figma-* properties, usable via var() but generating no utility`);
  }
  const styleCounts = nativeOut || hasStyles ? `, ${stylesCount(styles)}` : "";
  if (nativeOut && nativeText !== null) {
    put(nativeText, nativeOut.file);
    warnings.push(...nativeOut.warnings);
    canonicalFile = nativeOut.file;
  }
  for (const dir of /* @__PURE__ */ new Set([outDir, ...files.map((f) => path4.dirname(f.file))])) {
    const found = inTheWayOf(dir);
    if (found === null) continue;
    console.error(`error  cannot write to the folder '${dir}': '${found.at}' is ${found.what}.
Nothing was written. Pass another folder, or move '${found.at}' away and run this again.`);
    return 1;
  }
  const isFolder = (p) => {
    try {
      return fs4.statSync(p).isDirectory();
    } catch {
      return false;
    }
  };
  const folders = files.filter((f) => isFolder(f.file));
  if (folders.length) {
    for (const f of folders) console.error(`error  cannot write the file '${f.file}': a folder is there.`);
    console.error(`Nothing was written. Pass another folder, or move ${folders.length > 1 ? "those folders" : `'${folders[0]?.file}'`} away and run this again.`);
    return 1;
  }
  const written = [];
  const emitOpts = { tailwind: web !== void 0 };
  if (writeGeneric) written.push(cssWritten(ds, emitOpts, "tokens.css", css), { name: "tokens.resolver.json", kind: "resolver", text: JSON.stringify(resolver, null, 2), names: () => resolverNames(ds, emitOpts) });
  if (tw !== void 0) written.push(cssWritten(ds, emitOpts, "theme.css", tw.text));
  if (native !== void 0 && nativeOut) written.push(nativeWritten(ds, native, styles, nativeOut));
  const old = /* @__PURE__ */ new Map();
  if (hasRespelled(ds, styles)) for (const f of written) {
    try {
      old.set(f.name, fs4.readFileSync(path4.join(outDir, f.name), "utf8"));
    } catch {
    }
  }
  const failed = writeTogether(files);
  if (failed !== null) {
    console.error("error  " + failed);
    return 1;
  }
  const vars = ds.variables || [];
  const slice = /\.vars\.json$/i.test(input) || path4.basename(input) === MERGED_VARIABLES_FILE;
  if (!slice && vars.length && vars.every((v) => v.remote === true)) {
    warnings.push(`all ${vars.length} variable(s) in ${input} are remote:true \u2014 this is a design-system pull of a file that CONSUMES a library (only the library variables it references), not the library's catalog; open the library file and run \`dtwin pull --as-library "<name>"\` for the catalog`);
  }
  if (isP3(ds.colorProfile)) warnings.push(`this Figma file is Display P3: ${[...cssFiles, ...nativeOut ? [nativeOut.file] : []].join(", ")} hold${cssFiles.length + (nativeOut ? 1 : 0) > 1 ? "" : "s"} ${P3_SAYS}${writeGeneric ? "" : " (pass --also-generic to write it)"}`);
  const mixedRoot = mixedRootModes(ds);
  if (mixedRoot) warnings.push(mixedRoot);
  warnings.forEach((w) => console.error("warn  " + w));
  if (writeGeneric && hasStyles) console.error(`note  tokens.dtcg.json, tokens.resolver.json and ${RESOLVER_DIR}/ hold variables only: the ${stylesCount(styles)} beside the catalog are in ${[...cssFiles, ...nativeOut ? [nativeOut.file] : []].join(", ")}`);
  for (const line of renameNotes(written, old, (name) => path4.join(outDir, name), ds, styles)) console.error(line);
  if (webFile !== void 0) console.error("note  " + TAILWIND_SOURCE_NOT_NOTE);
  if (hasTarget) {
    const genericNote = writeGeneric ? ` (+ the generic set: tokens.dtcg.json, tokens.css, tokens.resolver.json, ${genericCount} file(s) under ${RESOLVER_DIR}/ \u2014 also written here because --also-generic was passed)` : ` \u2014 the generic handoff set (tokens.dtcg.json, tokens.css, tokens.resolver.json, tokens/) was NOT written here; it belongs under design/, not the app's source tree (pass --also-generic to also write it to ${outDir})`;
    console.log(`wrote ${canonicalFile} to ${outDir} \u2014 this is the file your app should import${genericNote} (${(ds.variables || []).length} variables${styleCounts})`);
  } else {
    console.log(`wrote tokens.dtcg.json + tokens.css + tokens.resolver.json (+${genericCount} set files under ${RESOLVER_DIR}/) (${(ds.variables || []).length} variables${styleCounts})`);
  }
  return 0;
}
if (import.meta.main) runCli(main, { name: "tokens" });
export {
  STALE_TMP_MS,
  WEB_FULL_ROUND,
  emitTokens,
  hexToColorValue,
  lintTokens,
  main,
  toCSS,
  toDTCG,
  toResolver,
  toTailwind,
  writeTogether
};

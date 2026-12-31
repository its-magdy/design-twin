// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/get-component.ts
import path2 from "node:path";

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function bag(o) {
  const u = o;
  return u;
}

// bridge/src/json-util.ts
function isRecord(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function isStringArray(x) {
  return Array.isArray(x) && x.every((v) => typeof v === "string");
}

// design-to-code/doc-guards.ts
function optArrayOf(x, each) {
  return x === void 0 || Array.isArray(x) && x.every(each);
}
var optObj = (x) => x === void 0 || isJsonObject(x);
var optStr = (x) => x === void 0 || typeof x === "string";
var anyObject = (x) => isJsonObject(x);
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
  return isMeasuredCore(x) && MEASURED_EXTRAS.every(([k, ok]) => x[k] === void 0 || ok(x[k])) && (x.nodes === void 0 || Array.isArray(x.nodes) && x.nodes.every((n) => !isJsonObject(n) || n.unmeasured === void 0 || isReasonMap(n.unmeasured)));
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
var recNeed = (ok) => ({ need: true, ok });
var recOpt = (ok) => ({ need: false, ok });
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

// bridge/src/read-json.ts
import fs from "node:fs";

// bridge/src/errmsg.ts
var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);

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
var bareArgs = (argv) => argv[0] === "--" ? argv.slice(1) : argv;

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
function loadDocFile(file, what, guard, hint, readAt = file) {
  const r = readJson(readAt, guard);
  if ("doc" in r) return r;
  const ioFailure = r.missing || /^(is a directory|is not readable|could not be read)/.test(r.error);
  return { error: `${what}: '${file}' ${r.error}${ioFailure ? "." : ""}` + (ioFailure && hint ? `
       ${hint}` : "") };
}
function loadSplitFile(file, what, guard, payloadKey, wantFile, hint) {
  const r = loadDocFile(file, what, anyJson, hint);
  if ("error" in r) return r;
  const manifest = manifestProblem(r.doc, file, payloadKey, wantFile);
  if (manifest !== null) return { error: manifest };
  if (guard(r.doc)) return { doc: r.doc };
  return { error: `${what}: '${file}' is not ${guard.expected || "the expected kind of document"}` };
}

// bridge/src/unreadable.ts
function unreadableIn(roots) {
  const out = { layers: [], props: [] };
  const visit = (n, under) => {
    if (!n || typeof n !== "object") return;
    const hidden = under || !!n.hidden;
    if (n.unreadable !== void 0) out.layers.push({ id: n.id, name: n.name, why: n.unreadable, hidden });
    if (n.propsUnreadable) out.props.push({ id: n.id, name: n.name, hidden });
    if (Array.isArray(n.tableCells)) {
      const lost = n.tableCells.reduce((all, row) => all.concat(row.map((c) => c.unreadable).filter((w) => w !== void 0)), []);
      if (lost[0] !== void 0) out.layers.push({ id: n.id, name: n.name, why: lost[0], hidden, cells: lost.length });
    }
    if (Array.isArray(n.children)) for (const c of n.children) visit(c, hidden);
  };
  for (const r of roots) visit(r, false);
  return out;
}
function namedLayers(list, max = 5) {
  return list.slice(0, max).map((l) => l.name + " (" + l.id + ")").join(", ") + (list.length > max ? ", \u2026and " + (list.length - max) + " more" : "");
}

// bridge/src/design-system-layout.ts
var DIR = "design-system";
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
var DESIGN_SYSTEM_DIR = DIR;
var DESIGN_SYSTEM_FILE_NAMES = [TOKENS, ...STYLE_KINDS.map((row) => row.file), COMPONENTS_LOCAL, COMPONENTS_LIBRARY, HYGIENE, MANIFEST];

// bridge/src/screen-shape.ts
function isIrNode(x) {
  return isRecord(x) && typeof x.id === "string" && typeof x.type === "string" && (x.children === void 0 || Array.isArray(x.children));
}
function isScreenExport(x) {
  return isRecord(x) && Array.isArray(x.nodes) && x.nodes.every(isIrNode);
}
function isLayerFile(x) {
  return isRecord(x) && !Array.isArray(x.nodes) && isIrNode(x.tree);
}

// design-to-code/export-shape.ts
function screenRoots(doc) {
  if (isScreenExport(doc)) return doc.nodes;
  if (isLayerFile(doc)) return [doc.tree];
  if (isIrNode(doc)) return [doc];
  return [];
}
function manifestOf(doc) {
  return isScreenExport(doc) || isLayerFile(doc) ? doc.manifest : void 0;
}

// design-to-code/screen-diff.ts
var CATEGORY = {
  text: ["text", "runs", "truncate", "maxLines", "autoResize"],
  typography: ["font", "textTokens", "missingFont", "textStyleOverrides"],
  // overrides sit over the text STYLE the font came from
  paint: ["fills", "strokes", "effects", "opacity", "blendMode", "mask", "maskType"],
  layout: [
    "ownSize",
    "layout",
    "widthMode",
    "heightMode",
    "sizeLimits",
    "aspectRatio",
    "grow",
    "alignSelf",
    "absolute",
    "pin",
    "clip",
    "fixedChildren",
    "strokesInLayout",
    "layoutGrids",
    "gridColumnSpan",
    "gridRowSpan",
    "gridColumnStart",
    "gridRowStart",
    "gridJustifySelf",
    "gridAlignSelf",
    "size",
    "scroll"
  ],
  shape: ["radius", "cornerSmoothing", "rotation", "flipped", "skew", "transformOrigin", "transform3d", "scene3d", "sourceTransform", "arc", "shape", "booleanOp", "textPath", "modifiers"],
  tokens: ["tokens", "styles", "variableModes", "propTokens"],
  component: ["component", "mainComponent", "props", "propRefs", "overrides", "exposedInstances", "detachedFrom", "scaleFactor", "tableCells"],
  visibility: ["hidden"],
  asset: ["asset", "assetFrom", "geometry", "assetSkipped", "exportSettings", "fallback"],
  interaction: ["reactions", "overlay", "motion"],
  handoff: ["annotations", "devStatus", "devStatusNote", "name", "type"]
};
var isDiffCategory = (k) => Object.hasOwn(CATEGORY, k);
var CATEGORY_OF = /* @__PURE__ */ new Map();
for (const cat of Object.keys(CATEGORY)) if (isDiffCategory(cat)) for (const f of CATEGORY[cat] || []) CATEGORY_OF.set(f, cat);
var IGNORED = /* @__PURE__ */ new Set(["children", "box", "renderBox", "id", "css", "measurements", "pluginData", "sharedData", "parent"]);
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var brief = (v) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s === void 0 ? void 0 : s.length > 160 ? s.slice(0, 157) + "\u2026" : s;
};
var MAX_LEAVES = 12;
var isObj = (v) => v !== null && typeof v === "object";
function leaves(before, after, at, out = []) {
  if (same(before, after)) return out;
  if (!isObj(before) || !isObj(after) || Array.isArray(before) !== Array.isArray(after)) {
    out.push({ at, before, after });
    return out;
  }
  const keys = Array.isArray(before) && Array.isArray(after) ? Array.from({ length: Math.max(before.length, after.length) }, (_, i) => i) : [.../* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])];
  for (const k of keys) leaves(bag(before)[k], bag(after)[k], typeof k === "number" ? `${at}[${k}]` : `${at}.${k}`, out);
  return out;
}
function fieldDiffs(key, before, after, category) {
  const all = leaves(before, after, key);
  const out = all.slice(0, MAX_LEAVES).map((l) => ({ field: l.at, category, before: brief(l.before), after: brief(l.after) }));
  if (all.length > MAX_LEAVES) out.push({ field: key, category, before: void 0, after: `\u2026 and ${all.length - MAX_LEAVES} more difference(s) under \`${key}\`` });
  return out;
}
function index(doc) {
  const out = /* @__PURE__ */ new Map();
  const walk = (node, parent, trail, canvas, held, under) => {
    if (!node || typeof node !== "object" || node.id === void 0) return;
    const here = [...trail, node.name || node.type || node.id];
    const kids = Array.isArray(node.children) ? node.children : [];
    const faded = under || node.opacity === 0;
    out.set(String(node.id), { node, parent, parentId: parent ? String(parent.id) : null, path: here.join(" > "), childIds: kids.map((k) => String(k && k.id)), canvas, held, faded });
    for (const k of kids) walk(k, node, here, node.type === "GROUP" ? canvas : node.type === "SECTION" && k && !k.absolute ? k : null, null, faded);
  };
  for (const r of screenRoots(doc)) {
    const held = rootHeld(doc, r);
    walk(r, null, [], r.absolute ? null : r, held, held.faded);
  }
  return out;
}
var CANVAS_HOLDERS = /* @__PURE__ */ new Set(["PAGE", "SECTION", "COMPONENT_SET"]);
function rootHeld(doc, root) {
  const p = root.parent;
  if (!p || typeof p !== "object" || typeof p.type !== "string") return "tree" in doc ? { kind: "canvas", faded: false, walk: true } : { kind: "unknown", faded: false };
  const holder = p.space ?? p;
  return { kind: CANVAS_HOLDERS.has(holder.type) ? "canvas" : p.auto ? "auto" : "placed", in: { id: holder.id, type: holder.type, name: holder.name }, faded: p.faded === true, ...p.auto && typeof p.index === "number" ? { index: p.index } : {} };
}
var holderName = (h) => h.in ? `${h.in.type} ${h.in.name} (${h.in.id})` : h.walk ? "the page's canvas (a page walk's layer)" : "unknown";
var ROOT_IGNORED = /* @__PURE__ */ new Set(["tree", "nodes", "exportedAt", "manifest", "snapshot", "assets", "screen", "file", "reference"]);
var nameOf = (idx, id) => {
  const e = idx.get(id);
  return e ? e.node.name || e.node.type || id : id;
};
var describe = (e) => ({ id: String(e.node.id), name: e.node.name, type: e.node.type, path: e.path, parentId: e.parentId });
var CONTAINERS = /* @__PURE__ */ new Set([
  "FRAME",
  "COMPONENT",
  "COMPONENT_SET",
  "INSTANCE",
  "GROUP",
  "BOOLEAN_OPERATION",
  "SECTION",
  "TRANSFORM_GROUP",
  "SLOT",
  "SLIDE",
  "SLIDE_ROW",
  "SLIDE_GRID",
  "PAGE"
]);
var GRID_CHILD_KEYS = ["gridColumnStart", "gridRowStart", "gridColumnSpan", "gridRowSpan", "gridJustifySelf", "gridAlignSelf"];
var ABSOLUTE_ONLY = /* @__PURE__ */ new Set(["mode", "width", "height"]);
function formatNoise(n, parent) {
  const lay = n.layout, isAssetLeaf = n.asset !== void 0 || n.geometry !== void 0 || n.assetSkipped !== void 0;
  const gridItem = !!parent && !n.absolute && parent.layout?.display === "grid";
  const dropGrid = GRID_CHILD_KEYS.filter((k) => n[k] !== void 0 && (!gridItem || (k === "gridColumnStart" || k === "gridRowStart") && n[k] === -1));
  const dropLayout = !!lay && !n.children && (isAssetLeaf || !CONTAINERS.has(n.type) && lay.mode === "absolute" && Object.keys(lay).every((k) => ABSOLUTE_ONLY.has(k)));
  if (!dropGrid.length && !dropLayout) return n;
  const out = { ...n };
  for (const k of dropGrid) delete out[k];
  if (dropLayout) delete out.layout;
  return out;
}
var hasNoise = (e) => formatNoise(e.node, e.parent) !== e.node;
var cellLost = (n) => (n.tableCells || []).some((row) => row.some((c) => c.unreadable !== void 0));
function readCells(a, b) {
  if (!cellLost(a) && !cellLost(b)) return [a, b];
  const at = (c) => `${c.row},${c.col}`;
  const lost = new Set([a, b].flatMap((n) => (n.tableCells || []).flat().filter((c) => c.unreadable !== void 0).map(at)));
  const keep = (n) => {
    const grid = [];
    for (const c of (n.tableCells || []).flat()) if (!lost.has(at(c))) (grid[c.row] ??= [])[c.col] = c;
    return { ...n, tableCells: grid };
  };
  return [keep(a), keep(b)];
}
function movedWithCanvas(old, neu, key) {
  if (!old.canvas || !neu.canvas) return false;
  if (old.held?.kind === "placed" && neu.held?.kind === "placed" && old.held.in?.id === neu.held.in?.id && old.canvas === old.node && neu.canvas === neu.node) return false;
  const off = (e, root) => (e.node[key] ?? 0) - (root[key] ?? 0);
  return Math.abs(off(old, old.canvas) - off(neu, neu.canvas)) <= 0.02;
}
var ASSET_KEYS = /* @__PURE__ */ new Set(["asset", "assetFrom", "assetSkipped", "geometry"]);
var VECTORS = /* @__PURE__ */ new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "POLYGON", "ELLIPSE"]);
var noArea = (n) => n.box?.w === 0 || n.box?.h === 0;
var hasGraphic = (n) => n.asset !== void 0 || n.geometry !== void 0;
var skippedBeside = (a, b) => a.assetSkipped === true && b.assetSkipped !== true && (hasGraphic(b) || b.assetSkipped === "hidden" || VECTORS.has(b.type) || noArea(b));
var assetUnknown = (a, b) => skippedBeside(a, b) || skippedBeside(b, a);
var bareTransform = (n) => {
  const { sourceTransform, ...rest } = n;
  return { ...rest, ...sourceTransform };
};
var hasImageFill = (n) => (n.fills ?? []).some((f) => f.type === "image");
var holdsText = (n) => n.type === "TEXT" || (n.children ?? []).some(holdsText);
var iconTurn = (leaf, walked) => leaf.node.name !== walked.node.name || leaf.node.box?.w !== walked.node.box?.w || leaf.node.box?.h !== walked.node.box?.h || walked.faded && !leaf.faded || holdsText(walked.node);
var fileless = (leaf, walked) => leaf.node.asset === void 0 && leaf.node.assetSkipped !== void 0 && !leaf.node.children?.length && walked.childIds.length > 0 && hasImageFill(leaf.node) && hasImageFill(walked.node) ? iconTurn(leaf, walked) ? "icon?" : "emptied" : null;
var isPicture = (leaf, walked) => hasImageFill(leaf.node) && !(typeof leaf.node.asset === "string" && /\.svg$/i.test(leaf.node.asset)) && fileless(leaf, walked) !== "icon?";
var isLeafGraphic = (leaf, walked) => {
  const n = leaf.node;
  return !n.children?.length && (n.asset !== void 0 || n.geometry !== void 0 || n.assetSkipped !== void 0) && !isPicture(leaf, walked);
};
var flattenedBeside = (leaf, walked) => isLeafGraphic(leaf, walked) && walked.childIds.length > 0;
var ownLayout = (n) => !!n.layout && !(n.layout.mode === "absolute" && Object.keys(n.layout).every((k) => ABSOLUTE_ONLY.has(k)));
var flatFlip = (a, b) => flattenedBeside(b, a) ? "now" : flattenedBeside(a, b) ? "before" : null;
function nodeFields(old, neu, raw = false) {
  let [before, after] = readCells(raw ? old.node : formatNoise(old.node, old.parent), raw ? neu.node : formatNoise(neu.node, neu.parent));
  const noAsset = assetUnknown(before, after), flip = flatFlip(old, neu) !== null;
  if (noAsset) [before, after] = [bareTransform(before), bareTransform(after)];
  const fields = [];
  const noProps = before.propsUnreadable || after.propsUnreadable;
  for (const key of /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (noProps && (key === "props" || key === "propTokens" || key === "propsUnreadable")) continue;
    if (noAsset && ASSET_KEYS.has(key)) continue;
    if (key === "layout" && flip) continue;
    if ((key === "x" || key === "y") && movedWithCanvas(old, neu, key)) continue;
    if (IGNORED.has(key) || same(bag(before)[key], bag(after)[key])) continue;
    fields.push(...fieldDiffs(key, bag(before)[key], bag(after)[key], CATEGORY_OF.get(key) || "other"));
  }
  if (flip) {
    const [lb, la] = [old.node.layout, neu.node.layout];
    if (lb && la) {
      if (!same(lb, la)) fields.push(...fieldDiffs("layout", lb, la, "layout"));
    } else if (ownLayout(old.node) || ownLayout(neu.node)) {
      const drawn = "not recorded: this side has the frame as one graphic, with its layout drawn into the file \u2014 whether the layout changed cannot be told from these two exports";
      fields.push({ field: "layout", category: "layout", before: lb ? brief(lb) : drawn, after: la ? brief(la) : drawn });
    }
  }
  const fixedW = !after.widthMode && !before.widthMode, fixedH = !after.heightMode && !before.heightMode;
  const b = before.box || {}, a = after.box || {};
  if (fixedW && b.w !== a.w || fixedH && b.h !== a.h) fields.push({ field: "size", category: "layout", before: `${b.w}\xD7${b.h}`, after: `${a.w}\xD7${a.h}` });
  return fields;
}
var truncatedOf = (m) => m && m.truncated;
function diffScreens(oldDoc, newDoc, opts = {}) {
  const redrawn = opts.redrawn || /* @__PURE__ */ new Set();
  const A = index(oldDoc), B = index(newDoc);
  const added = [], removed = [], changed = [], reordered = [];
  let positionOnly = 0, formatOnly = 0;
  const swapped = /* @__PURE__ */ new Map();
  for (const [id, b] of B) {
    const a = A.get(id);
    if (a && !same(a.node.mainComponent, b.node.mainComponent)) swapped.set(id, { gone: 0, came: 0 });
  }
  const underSwap = (idx, e) => {
    for (let p = e.parentId; p !== null && p !== void 0; p = idx.get(p)?.parentId) {
      const sw = swapped.get(p);
      if (sw) return sw;
    }
    return null;
  };
  const lostIn = (idx, has) => [...idx.values()].filter((e) => has(e.node)).map((e) => ({ id: String(e.node.id), name: e.node.name }));
  const stub = (n) => n.unreadable !== void 0;
  const stubsNew = lostIn(B, stub), stubsOld = lostIn(A, stub), noPropsAny = [...new Map([...lostIn(A, (n) => !!n.propsUnreadable), ...lostIn(B, (n) => !!n.propsUnreadable)].map((l) => [l.id, l])).values()];
  const cellsAny = [...new Map([...lostIn(A, cellLost), ...lostIn(B, cellLost)].map((l) => [l.id, l])).values()];
  const noAssets = [...B].flatMap(([id, b]) => {
    const a = A.get(id);
    return a && assetUnknown(a.node, b.node) && (hasGraphic(a.node) || hasGraphic(b.node)) ? [{ id, name: b.node.name }] : [];
  });
  const flat = /* @__PURE__ */ new Map();
  for (const [id, b] of B) {
    const a = A.get(id), f = a ? flatFlip(a, b) : null;
    if (f) flat.set(id, { now: f === "now", layers: 0 });
  }
  const emptied = [...B].flatMap(([id, b]) => {
    const a = A.get(id);
    return a && (fileless(b, a) === "emptied" || fileless(a, b) === "emptied") ? [{ id, name: b.node.name }] : [];
  });
  const underFlat = (idx, e) => {
    for (let p = e.parentId; p !== null && p !== void 0; p = idx.get(p)?.parentId) {
      const f = flat.get(p);
      if (f) return f;
    }
    return null;
  };
  const stubIds = new Set([...stubsNew, ...stubsOld].map((l) => l.id));
  const underStub = (idx, e) => {
    for (let p = e.parentId; p !== null && p !== void 0; p = idx.get(p)?.parentId) if (stubIds.has(p)) return true;
    return false;
  };
  for (const [id, e] of B) if (!A.has(id) && !underStub(B, e)) {
    const sw = underSwap(B, e), fl = sw ? null : underFlat(B, e);
    if (sw) sw.came++;
    else if (fl) {
      if (e.node.type === "TEXT") added.push(describe(e));
      else fl.layers++;
    } else if (e.parentId === null || A.has(e.parentId)) added.push(describe(e));
  }
  for (const [id, e] of A) if (!B.has(id) && !underStub(A, e)) {
    const sw = underSwap(A, e), fl = sw ? null : underFlat(A, e);
    if (sw) sw.gone++;
    else if (fl) {
      if (e.node.type === "TEXT") removed.push(describe(e));
      else fl.layers++;
    } else if (e.parentId === null || B.has(e.parentId)) removed.push(describe(e));
  }
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || stubIds.has(id)) continue;
    const fields = nodeFields(a, b);
    if (a.parentId !== b.parentId) fields.push({ field: "parent", category: "layout", before: a.path, after: b.path });
    if (typeof b.node.asset === "string" && b.node.asset === a.node.asset && redrawn.has(b.node.asset)) fields.push({ field: "asset bytes", category: "asset", before: "the previous render", after: `re-drawn \u2014 ${b.node.asset} has different contents under the same node id` });
    if (typeof b.node.fallback === "string" && b.node.fallback === a.node.fallback && redrawn.has(b.node.fallback)) fields.push({ field: "fallback bytes", category: "asset", before: "the previous render", after: `re-drawn \u2014 ${b.node.fallback} has different contents under the same node id` });
    const fl = flat.get(id);
    if (fl?.layers) {
      const noFile = (fl.now ? fileless(b, a) : fileless(a, b)) === "icon?";
      const inTree = `${fl.layers} layer(s) listed in the tree`, oneFile = noFile ? "one leaf with an image fill and no file (--no-assets): an icon drawn as one graphic, its layers in it, or a picture, which a frame is only once it holds no layers" : "one graphic: its layers are drawn into its file, and the tree lists none";
      fields.push({
        field: "layers",
        category: "asset",
        before: fl.now ? inTree : oneFile,
        after: (fl.now ? oneFile : inTree) + ` \u2014 none of them is listed as ${fl.now ? "removed" : "added"}. Whether one was really ${fl.now ? "deleted" : "added"} cannot be told from these two exports` + (noFile ? ": pull both sides without `--no-assets` and compare again (an SVG of the frame has its layers drawn in; a PNG means it holds none)" : "")
      });
    }
    if (a.held && b.held && a.held.kind !== "unknown" && b.held.kind !== "unknown") {
      const onCanvas = a.held.kind === "canvas" && b.held.kind === "canvas";
      if (!onCanvas && a.held.in?.id !== b.held.in?.id) fields.push({ field: "parent", category: "layout", before: holderName(a.held), after: holderName(b.held) });
      const sameHolder = !onCanvas && a.held.in?.id === b.held.in?.id;
      if (sameHolder && a.held.kind !== b.held.kind) fields.push({ field: "parent.auto", category: "layout", before: brief(a.held.kind === "auto"), after: brief(b.held.kind === "auto") + ` \u2014 ${holderName(b.held)} ${b.held.kind === "auto" ? "places the layer by auto layout now: its x/y follow from its neighbours" : "no longer places the layer by auto layout: its x/y are set by hand"}` });
      if (sameHolder && a.held.kind === "auto" && b.held.kind === "auto" && a.held.index !== void 0 && b.held.index !== void 0 && a.held.index !== b.held.index) fields.push({
        field: "parent.index",
        category: "layout",
        before: brief(a.held.index),
        after: brief(b.held.index) + ` \u2014 its place among the layers ${holderName(b.held)} lays out changed (0 is the first): it was reordered there, or a layer before it was added or removed`
      });
      if (a.held.faded !== b.held.faded) fields.push({ field: "parent.faded", category: "visibility", before: brief(a.held.faded), after: brief(b.held.faded) + (b.held.faded ? " \u2014 a layer above it is at 0% opacity now, so nothing in it shows" : " \u2014 no layer above it is at 0% opacity any more") });
    }
    const sw = swapped.get(id);
    if (sw && (sw.gone || sw.came)) fields.push({ field: "sublayers", category: "component", before: `${sw.gone} from the old main component`, after: `${sw.came} from the new one (regenerated by the swap \u2014 not listed)` });
    if (fields.length) changed.push({ ...describe(b), categories: [...new Set(fields.map((f) => f.category))], fields });
    else if (hasNoise(a) !== hasNoise(b) && nodeFields(a, b, true).length || a.held?.kind === "unknown" !== (b.held?.kind === "unknown")) formatOnly++;
    else if (!same(a.node.box, b.node.box)) positionOnly++;
    const keptBefore = a.childIds.filter((c) => b.childIds.includes(c)), keptAfter = b.childIds.filter((c) => a.childIds.includes(c));
    if (!same(keptBefore, keptAfter)) reordered.push({ ...describe(b), before: keptBefore.map((c) => nameOf(A, c)), after: keptAfter.map((c) => nameOf(B, c)) });
  }
  const document = [];
  const warnings = [];
  const mixed = "tree" in oldDoc !== "tree" in newDoc;
  const predates = (doc) => !("tree" in doc) && bag(doc).pageSettings === void 0 && screenRoots(doc).every((r) => r.parent === void 0);
  for (const key of /* @__PURE__ */ new Set([...Object.keys(oldDoc), ...Object.keys(newDoc)])) {
    if (ROOT_IGNORED.has(key)) continue;
    if (mixed && (bag(oldDoc)[key] === void 0 || bag(newDoc)[key] === void 0)) {
      const walkIsOld = "tree" in oldDoc, said = bag(walkIsOld ? newDoc : oldDoc).pageSettings;
      if (key === "pageSettings" && said !== void 0) warnings.push(`the ${walkIsOld ? "OLD" : "NEW"} export is a page walk's file of the layer, which does not carry its page's canvas and prototype backgrounds (a walk records them in its export's \`pages/index.json\`), so the other's \u2014 ${brief(said)} \u2014 are not compared here: whether they changed cannot be told from these two files. Compare them with \`pageSettings\` in that index.`);
      continue;
    }
    if (key === "pageSettings" && (predates(oldDoc) || predates(newDoc)) && !same(bag(oldDoc)[key], bag(newDoc)[key])) {
      warnings.push(`the ${predates(oldDoc) ? "OLD" : "NEW"} export does not record its page's canvas and prototype backgrounds (an export made before a screen's own file carried \`pageSettings\`), so the other's \u2014 ${brief(bag(oldDoc)[key] ?? bag(newDoc)[key])} \u2014 are not listed as a change: whether they changed cannot be told from these two exports.`);
      continue;
    }
    document.push(...fieldDiffs(key, bag(oldDoc)[key], bag(newDoc)[key], "document"));
  }
  const trunc = truncatedOf(manifestOf(newDoc));
  if (trunc) warnings.push(`the NEW export is truncated (${trunc === true ? "some" : trunc} subtree(s) past the depth limit) \u2014 anything under "Removed" may simply not have been exported. Re-pull a narrower scope before acting on removals.`);
  if (stubsNew.length) warnings.push(`the NEW export is PARTIAL: Figma could not read ${stubsNew.length} layer(s) \u2014 ${namedLayers(stubsNew)}. What changed in them, or inside them, is unknown and not listed. Fix them in Figma and pull again before acting on this diff.`);
  if (stubsOld.length) warnings.push(`the OLD export could not read ${stubsOld.length} layer(s) \u2014 ${namedLayers(stubsOld)}. What changed in them, or inside them, since then is unknown and not listed.`);
  if (cellsAny.length) warnings.push(`some cells of ${cellsAny.length} table(s) could not be read on one side or both, so a change in them is not listed: ${namedLayers(cellsAny)}.`);
  if (noPropsAny.length) warnings.push(`the component properties of ${noPropsAny.length} instance(s) could not be read on one side or both, so a change of theirs is not listed: ${namedLayers(noPropsAny)}.`);
  const settled = (e) => e.held?.kind === "unknown" ? e.node.x === e.node.box?.x && e.node.y === e.node.box?.y : e.held !== null && e.held.kind !== "placed";
  for (const [id, b] of B) {
    const a = A.get(id);
    if (!a || !a.held || !b.held || stubIds.has(id) || a.node.absolute || b.node.absolute || a.node.x === b.node.x && a.node.y === b.node.y) continue;
    const blind = [a.held.kind === "unknown" ? "OLD" : "", b.held.kind === "unknown" ? "NEW" : ""].filter(Boolean);
    if (!blind.length || settled(a) && settled(b)) continue;
    warnings.push(`the pulled layer ${namedLayers([{ id, name: b.node.name }])} itself moved: x/y ${a.node.x}, ${a.node.y} \u2192 ${b.node.x}, ${b.node.y}. That is a change only if it sits inside another frame; on the canvas or in a section it is not. Which it is cannot be told here: ${blind.length === 2 ? "neither export says" : `the ${blind[0]} export does not say`} what holds the layer (an export made before that was recorded). Pulls made from now on record it.`);
  }
  if (emptied.length) warnings.push(`the layers of ${emptied.length} frame(s) with an image fill are listed as removed (or added) though one side, pulled with --no-assets, has no file of the frame to say so: ${namedLayers(emptied)}. Nothing in the two exports says the frame became one graphic (it shows on both sides, with the same name and size, and held no text), so it is read as a frame that holds no layers there. To confirm, pull without --no-assets: a PNG of the frame means it holds none, an SVG has them drawn in.`);
  if (noAssets.length) warnings.push(`one side was pulled with --no-assets, so ${noAssets.length} graphic(s) have a file on the other side only and a redrawn one is not listed: ${namedLayers(noAssets)}. Pull without --no-assets to compare them.`);
  if (formatOnly) warnings.push(`${formatOnly} node(s) differ only by the exporter's format (an export from an older plugin: grid-child fields off a grid, layout on text/shapes/leaves or asset leaves, or no record of what holds the pulled layer) \u2014 not listed. The export's content hash changed, so verification reopens once: re-run verify-screen --expect and --compare.`);
  return { kind: "screen", summary: { added: added.length, removed: removed.length, changed: changed.length + (document.length ? 1 : 0), reordered: reordered.length, positionOnly, formatOnly }, warnings, added, removed, reordered, changed, document };
}

// design-to-code/variant-diff.ts
var ROOT_LAYER = "(root)";
var isVariantDiffProblem = (d) => "problem" in d;
function chooseDefault(component, variants) {
  const first = variants[0];
  if (!first) return null;
  const defaults = [];
  for (const [axis, def] of Object.entries(component && component.props || {})) {
    if (def.type === "VARIANT" && typeof def.default === "string") defaults.push([axis, def.default]);
  }
  if (defaults.length) {
    const hit = variants.find((v) => defaults.every(([axis, value]) => v.values !== void 0 && v.values[axis] === value));
    if (hit) return { variant: hit, chosenBy: "property-defaults" };
  }
  return { variant: first, chosenBy: "first" };
}
var escapeSegment = (name) => {
  const s = name.replace(/[\\>]/g, "\\$&").replace(/\[(\d+)\]$/, "\\[$1]");
  return s === ROOT_LAYER ? "\\" + s : s;
};
function rekey(root, real, warnings, variantName) {
  const walk = (node, key, segment) => {
    real.set(key, String(node.id));
    const out2 = { ...node, id: key, name: segment };
    if (Array.isArray(node.children)) {
      const seen = /* @__PURE__ */ new Map();
      const kids = [];
      for (const child of node.children) {
        const base = escapeSegment(child.name || child.type);
        const n = (seen.get(base) || 0) + 1;
        seen.set(base, n);
        const seg = n === 1 ? base : `${base}[${n}]`;
        const childKey = key === ROOT_LAYER ? seg : `${key} > ${seg}`;
        if (real.has(childKey)) {
          warnings.push(`${variantName}: two layers share the path '${childKey}' \u2014 ${String(child.id)} is left out of the comparison`);
          continue;
        }
        kids.push(walk(child, childKey, seg));
      }
      out2.children = kids;
    }
    return out2;
  };
  const out = walk(root, ROOT_LAYER, ROOT_LAYER);
  delete out.component;
  return out;
}
var topField = (field) => field.split(/[.[]/, 1)[0] || field;
function entryOf(variant, d, differsOn, realDefault, realVariant) {
  const ref = (r, real) => {
    const id = real.get(r.id);
    return id === void 0 ? { layer: r.id, type: r.type } : { layer: r.id, type: r.type, id };
  };
  const changed = d.changed.map((c) => ({ ...ref(c, realVariant), categories: c.categories, fields: c.fields }));
  const onlyInVariant = d.added.map((a) => ref(a, realVariant));
  const onlyInDefault = d.removed.map((r) => ref(r, realDefault));
  const reordered = d.reordered.map((r) => ({ ...ref(r, realVariant), before: r.before, after: r.after }));
  const out = {
    id: variant.id,
    name: variant.name,
    differsOn,
    summary: { changed: changed.length, onlyInVariant: onlyInVariant.length, onlyInDefault: onlyInDefault.length, reordered: reordered.length },
    changed,
    onlyInVariant,
    onlyInDefault,
    reordered
  };
  if (variant.values) out.values = variant.values;
  return out;
}
function variantDiff(detail, component = null) {
  const all = detail.variants || [];
  const withTree = all.filter((v) => v.node !== void 0);
  if (!withTree.length) return null;
  const chosen = chooseDefault(component, all);
  if (!chosen) return null;
  const def = chosen.variant;
  const defaultVariant = { id: def.id, name: def.name, chosenBy: chosen.chosenBy };
  if (def.values) defaultVariant.values = def.values;
  const defNode = def.node;
  if (!defNode) {
    const problem = {
      component: detail.name,
      defaultVariant,
      problem: `the default variant '${def.name}' (${chosen.chosenBy === "first" ? "the first listed" : "by its property defaults"}) has no exported node tree, so there is nothing to diff the others against \u2014 re-run the export with --variant-visuals (MCP: variantVisuals:true)`
    };
    if (detail.setId) problem.setId = detail.setId;
    return problem;
  }
  const warnings = [];
  const axes = /* @__PURE__ */ Object.create(null);
  for (const v of all) for (const [axis, value] of Object.entries(v.values || {})) {
    const list = axes[axis] || (axes[axis] = []);
    if (!list.includes(value)) list.push(value);
  }
  const realDefault = /* @__PURE__ */ new Map();
  for (const v of withTree) {
    const lost = unreadableIn([v.node]);
    if (lost.layers.length) warnings.push(`${v.name}: Figma could not read ${lost.layers.length} layer(s) (${namedLayers(lost.layers)}) \u2014 how they differ is unknown and not listed`);
    if (lost.props.length) warnings.push(`${v.name}: Figma could not read the component properties of ${lost.props.length} instance(s) (${namedLayers(lost.props)}) \u2014 a difference in them is not listed`);
  }
  const defTree = rekey(defNode, realDefault, warnings, def.name);
  const byProperty = /* @__PURE__ */ Object.create(null);
  const variants = [];
  for (const v of withTree) {
    if (v === def || !v.node) continue;
    const differsOn = /* @__PURE__ */ Object.create(null);
    for (const [axis, value] of Object.entries(v.values || {})) if (!def.values || def.values[axis] !== value) differsOn[axis] = value;
    const realVariant = /* @__PURE__ */ new Map();
    const d = diffScreens({ name: detail.name, id: ROOT_LAYER, tree: defTree }, { name: detail.name, id: ROOT_LAYER, tree: rekey(v.node, realVariant, warnings, v.name) });
    const entry = entryOf(v, d, differsOn, realDefault, realVariant);
    variants.push(entry);
    const key = Object.entries(differsOn).map(([axis, value]) => `${axis}=${value}`).join(", ") || v.name;
    const effects = [
      ...entry.changed.map((c) => ({ layer: c.layer, fields: [...new Set(c.fields.map((f) => topField(f.field)))] })),
      ...entry.onlyInVariant.map((a) => ({ layer: a.layer, only: "variant" })),
      ...entry.onlyInDefault.map((r) => ({ layer: r.layer, only: "default" })),
      ...entry.reordered.map((r) => ({ layer: r.layer, reordered: true }))
    ];
    byProperty[key] = [...byProperty[key] || [], ...effects];
  }
  const out = {
    component: detail.name,
    defaultVariant,
    axes,
    variants,
    byProperty,
    skipped: all.filter((v) => v.node === void 0).map((v) => v.name),
    warnings
  };
  if (detail.setId) out.setId = detail.setId;
  return out;
}

// design-to-code/get-component.ts
function findComponent(catalog, handle) {
  const comps = catalog && catalog.components || [];
  const byKey = comps.find((c) => c.key === handle);
  if (byKey) return byKey;
  const byId = comps.find((c) => c.id === handle);
  if (byId) return byId;
  const byName = comps.filter((c) => c.name === handle);
  const only = byName.length === 1 ? byName[0] : void 0;
  if (only) return only;
  if (byName.length > 1) {
    const err = new Error(`'${handle}' matches ${byName.length} components by name \u2014 use its key or id instead (${byName.map((c) => c.key || c.id).join(", ")})`);
    err.code = "ambiguous-name";
    throw err;
  }
  return null;
}
function resolveVariantsFile(catalogFile, variantsFile) {
  const catalogDir = path2.dirname(catalogFile);
  const root = path2.basename(catalogDir) === DESIGN_SYSTEM_DIR ? path2.dirname(catalogDir) : catalogDir;
  return path2.join(root, variantsFile);
}
function readOrThrow(file, guard) {
  const r = readJson(file, guard);
  if ("doc" in r) return r.doc;
  throw new Error(`'${file}' ${r.error}`);
}
function getComponent(catalogFile, handle) {
  const loaded = loadSplitFile(catalogFile, "component catalog", isComponentsCatalog, "components", "design-system/components.local.json");
  if ("error" in loaded) throw new Error(loaded.error);
  const catalog = loaded.doc;
  const comp = findComponent(catalog, handle);
  if (!comp) return { found: false };
  const pointer = comp.variantsFile || comp.nodeFile;
  if (!pointer) return { found: true, component: comp, detail: null };
  const detailPath = resolveVariantsFile(catalogFile, pointer);
  const detail = readOrThrow(detailPath, isComponentDetailFile);
  return { found: true, component: comp, detail, detailPath };
}
function main(argv) {
  const usage = `usage: ${scriptCmd("get-component")} [--diff] <design-system/components.local.json> <key|id|name>
  --diff  a COMPONENT_SET only: print how each variant differs from the default variant, not the whole trees`;
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage);
    return 0;
  }
  const diff = argv[0] === "--diff";
  const positionals = bareArgs(diff ? argv.slice(1) : argv);
  if (!cliArity("get-component", positionals, 2, 2, usage)) return 2;
  const [catalogFile, handle] = positionals;
  if (!catalogFile || !handle) {
    console.error(usage);
    return 2;
  }
  try {
    const res = getComponent(catalogFile, handle);
    if (!res.found) {
      console.error(`error  no component matches '${handle}' in ${catalogFile}`);
      return 1;
    }
    if (!res.detail && diff) {
      console.error(`error  '${handle}' has no variantsFile (no variant trees were exported for it) \u2014 re-run the export with \`--variant-visuals\` (MCP: variantVisuals:true) before --diff`);
      return 1;
    }
    if (!res.detail) {
      console.error(`warn   '${handle}' has no variantsFile/nodeFile (no node trees were exported for it \u2014 re-run the export with \`--variant-visuals\` (MCP: variantVisuals:true)) \u2014 printing the catalog entry only`);
      process.stdout.write(JSON.stringify(res.component, null, 2) + "\n");
      return 0;
    }
    if (diff) {
      const d = variantDiff(res.detail, res.component);
      if (!d) {
        console.error(`error  '${handle}' is not a component set with exported variant trees \u2014 --diff compares the variants of a COMPONENT_SET`);
        return 1;
      }
      if (isVariantDiffProblem(d)) {
        console.error(`error  '${handle}': ${d.problem}`);
        return 1;
      }
      for (const w of d.warnings) console.error(`warn   ${w}`);
      process.stdout.write(JSON.stringify(d, null, 2) + "\n");
      return 0;
    }
    process.stdout.write(JSON.stringify(res.detail, null, 2) + "\n");
  } catch (e) {
    const message = e && typeof e === "object" && "message" in e ? e.message : void 0;
    console.error(`error  ${String(message)}`);
    return 2;
  }
  return 0;
}
if (import.meta.main) runCli(main, { name: "get-component" });
export {
  findComponent,
  getComponent,
  main,
  resolveVariantsFile,
  variantDiff
};

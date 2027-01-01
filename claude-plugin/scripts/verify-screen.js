// GENERATED from design-to-code/ by claude-plugin/build-scripts.js — edit the source, then rebuild.


// design-to-code/verify-screen.ts
import fs22 from "node:fs";
import path23 from "node:path";

// bridge/src/hash.ts
import crypto from "node:crypto";
var sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

// design-to-code/plan-record.ts
import fs12 from "node:fs";
import path11 from "node:path";

// bridge/src/json-file.ts
import fs3 from "node:fs";

// bridge/src/atomic-write.ts
import crypto2 from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// bridge/src/errmsg.ts
var errMsg = (e) => typeof e === "string" ? e : String(e && e.message || e);
var firstLine = (e) => errMsg(e).split("\n")[0] ?? "";
var errCode = (e) => e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : void 0;

// bridge/src/atomic-write.ts
var tmpSuffix = () => `.tmp-${process.pid}-${crypto2.randomBytes(4).toString("hex")}`;
var RENAME_RETRY_MS = 2e3;
var RENAME_TRANSIENT = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);
var sleeper = new Int32Array(new SharedArrayBuffer(4));
function renameOver(from, to) {
  const t0 = Date.now();
  for (let delay = 5; ; delay = Math.min(delay * 2, 100)) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      const code = errCode(e);
      if (process.platform !== "win32" || code === void 0 || !RENAME_TRANSIENT.has(code) || Date.now() - t0 >= RENAME_RETRY_MS) throw e;
      let dir = false;
      try {
        dir = fs.statSync(to).isDirectory();
      } catch {
      }
      if (dir) throw e;
      Atomics.wait(sleeper, 0, 0, delay);
    }
  }
}
function syncDir(dir) {
  if (process.platform === "win32") return;
  try {
    const fd = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
  }
}
function writeFileAtomic(file, data, opts = {}) {
  const dir = path.dirname(path.resolve(file));
  fs.mkdirSync(dir, { recursive: true });
  const tmp = file + tmpSuffix();
  try {
    if (opts.sync) {
      const fd = fs.openSync(tmp, "wx", opts.mode);
      try {
        fs.writeFileSync(fd, data);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    } else {
      fs.writeFileSync(tmp, data, { flag: "wx", ...opts.mode === void 0 ? {} : { mode: opts.mode } });
    }
    if (opts.mode !== void 0) fs.chmodSync(tmp, opts.mode);
    renameOver(tmp, file);
  } catch (e) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
    }
    throw e;
  }
  if (opts.sync) syncDir(dir);
}

// bridge/src/file-lock.ts
import crypto3 from "node:crypto";
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
var STALE_MS = 3e4;
var WAIT_MS = 1e4;
var POLL_MS = 25;
var LIVE_STALE_MS = 2 * 6e4;
var UNWRITTEN_STALE_MS = 2e3;
var TRANSIENT_MS = 2e3;
var TRANSIENT_CODES = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);
var lockFileOf = (file) => file + ".lock";
var breakGuardOf = (lockFile) => lockFile + ".break";
var LockBusy = class extends Error {
  lockFile;
  constructor(lockFile, message) {
    super(message);
    this.name = "LockBusy";
    this.lockFile = lockFile;
  }
};
var LockLost = class extends LockBusy {
  constructor(lockFile) {
    super(lockFile, `${lockFile} was taken over by another writer while this one held it \u2014 nothing more written; retry`);
    this.name = "LockLost";
  }
};
var PID_NS = (() => {
  if (process.platform !== "linux") return "";
  try {
    return fs2.readlinkSync("/proc/self/ns/pid");
  } catch {
    return "";
  }
})();
function holderOf(text) {
  try {
    const v = JSON.parse(text);
    if (v === null || typeof v !== "object" || !("pid" in v) || !("host" in v) || !("at" in v) || !("token" in v)) return null;
    const { pid, host, at, token } = v;
    const ns = "ns" in v ? v.ns : "";
    return typeof pid === "number" && Number.isInteger(pid) && pid > 0 && typeof host === "string" && typeof at === "number" && typeof token === "string" && typeof ns === "string" ? { pid, host, at, token, ns } : null;
  } catch {
    return null;
  }
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errCode(e) === "EPERM";
  }
}
var sameMachine = (h) => h.host === os.hostname() && h.ns === PID_NS;
var thisProcess = () => ({ pid: process.pid, host: os.hostname(), ...PID_NS ? { ns: PID_NS } : {} });
function processState(p) {
  if (!Number.isInteger(p.pid) || p.pid <= 0 || !sameMachine({ host: p.host, ns: p.ns ?? "" })) return "unknown";
  return pidAlive(p.pid) ? "alive" : "gone";
}
var read = (file) => {
  try {
    return fs2.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};
var ageOf = (t) => Math.abs(Date.now() - t);
var describeHolder = (text) => {
  const h = text === null ? null : holderOf(text);
  return h ? `process ${h.pid}${h.host !== os.hostname() ? ` on ${h.host}` : ""} since ${new Date(h.at).toISOString()}` : "another process";
};
function isStale(file, text, staleMs, liveStaleMs = LIVE_STALE_MS) {
  const h = holderOf(text);
  if (h === null) {
    try {
      return ageOf(fs2.statSync(file).mtimeMs) > Math.min(staleMs, UNWRITTEN_STALE_MS);
    } catch {
      return false;
    }
  }
  const state = processState(h);
  if (state !== "unknown") return state === "gone" || ageOf(h.at) > Math.max(staleMs, liveStaleMs);
  return ageOf(h.at) > staleMs;
}
var stampOf = (token) => JSON.stringify({ ...thisProcess(), at: Date.now(), token });
function claim(file, token) {
  const fd = fs2.openSync(file, "wx");
  const mine = stampOf(token);
  try {
    fs2.writeSync(fd, mine);
  } catch (e) {
    fs2.closeSync(fd);
    fs2.rmSync(file, { force: true });
    throw e;
  }
  fs2.closeSync(fd);
  return read(file) === mine ? mine : null;
}
function breakStale(lockFile, seen, staleMs = STALE_MS, liveStaleMs = LIVE_STALE_MS) {
  const guard = breakGuardOf(lockFile);
  let mine;
  try {
    mine = claim(guard, crypto3.randomBytes(8).toString("hex"));
  } catch (e) {
    if (errCode(e) !== "EEXIST") throw e;
    const g = read(guard);
    if (g !== null && isStale(guard, g, staleMs) && read(guard) === g) try {
      fs2.unlinkSync(guard);
    } catch {
    }
    return false;
  }
  if (mine === null) return false;
  try {
    if (read(lockFile) !== seen || !isStale(lockFile, seen, staleMs, liveStaleMs)) return false;
    if (read(guard) !== mine) return false;
    try {
      fs2.unlinkSync(lockFile);
    } catch (e) {
      if (errCode(e) === "ENOENT") return false;
      throw e;
    }
    return true;
  } finally {
    if (read(guard) === mine) try {
      fs2.rmSync(guard, { force: true });
    } catch {
    }
  }
}
var maybeTransient = (code) => process.platform === "win32" && code !== void 0 && TRANSIENT_CODES.has(code);
var sleeper2 = new Int32Array(new SharedArrayBuffer(4));
var sleepSync = (ms) => {
  Atomics.wait(sleeper2, 0, 0, ms);
};
function acquireFileLock(lockFile, opts = {}) {
  const staleMs = opts.staleMs ?? STALE_MS, waitMs = opts.waitMs ?? WAIT_MS, liveStaleMs = opts.liveStaleMs ?? LIVE_STALE_MS;
  const token = crypto3.randomBytes(8).toString("hex");
  fs2.mkdirSync(path2.dirname(path2.resolve(lockFile)), { recursive: true });
  const t0 = Date.now();
  let firstTransientAt = null;
  const transientYet = (e) => {
    if (!maybeTransient(errCode(e))) return false;
    firstTransientAt ??= Date.now();
    return Date.now() - firstTransientAt < TRANSIENT_MS;
  };
  for (; ; ) {
    let mine = null, text = null, transient = false;
    let refused = null;
    try {
      mine = claim(lockFile, token);
    } catch (e) {
      const code = errCode(e);
      if (code === "EEXIST") {
        text = read(lockFile);
        if (text !== null && isStale(lockFile, text, staleMs, liveStaleMs)) {
          try {
            if (breakStale(lockFile, text, staleMs, liveStaleMs)) continue;
          } catch (be) {
            if (transientYet(be)) transient = true;
            else refused = be;
          }
        }
      } else if (transientYet(e)) transient = true;
      else throw e;
    }
    if (!transient) firstTransientAt = null;
    if (mine !== null) {
      const held = mine;
      const stillMine = () => read(lockFile) === held;
      return {
        // only our own lock: one broken as stale and taken by another holder is theirs now
        release: () => {
          if (stillMine()) try {
            fs2.rmSync(lockFile, { force: true });
          } catch {
          }
        },
        stillMine,
        assertMine: () => {
          if (!stillMine()) throw new LockLost(lockFile);
        }
      };
    }
    const waited = Date.now() - t0;
    if (waited >= waitMs) {
      if (refused !== null) throw refused;
      if (transient) throw new LockBusy(lockFile, `${lockFile} could not be created for ${Math.round((Date.now() - (firstTransientAt ?? t0)) / 100) / 10}s (a lock just released is still being removed, or a scan holds it); retry`);
      throw new LockBusy(lockFile, `${lockFile} is held by ${describeHolder(text)} \u2014 another write was still in progress after ${Math.round(waited / 100) / 10}s; retry once it is done`);
    }
    sleepSync(Math.min(POLL_MS, waitMs - waited));
  }
}

// bridge/src/json-file.ts
var indentOf = (text) => /\n([ \t]+)\S/.exec(text)?.[1] ?? "  ";
function formatJsonLike(value, raw) {
  if (raw === null) return JSON.stringify(value, null, 2) + "\n";
  const bom = raw.charCodeAt(0) === 65279 ? "\uFEFF" : "";
  const text = raw.slice(bom.length);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return bom + JSON.stringify(value, null, indentOf(text)).split("\n").join(eol) + (/\n$/.test(text) ? eol : "");
}
var UPDATE_TRIES = 3;
var readIfThere = (file) => {
  try {
    return fs3.readFileSync(file, "utf8");
  } catch (e) {
    if (errCode(e) === "ENOENT") return null;
    throw e;
  }
};
function updateJsonLike(file, fn, opts = {}) {
  const { lockFile = lockFileOf(file), afterWrite, lockRefused, ...lockOpts } = opts;
  let lock;
  try {
    lock = acquireFileLock(lockFile, lockOpts);
  } catch (e) {
    throw lockRefused ? lockRefused(e) : e;
  }
  try {
    for (let tries = 1; ; tries++) {
      const raw = readIfThere(file);
      const out = formatJsonLike(fn(raw), raw);
      if (out === raw) return false;
      if (readIfThere(file) === raw) {
        lock.assertMine();
        writeFileAtomic(file, out);
        afterWrite?.();
        return true;
      }
      if (tries >= UPDATE_TRIES) throw new Error(`${file} kept changing while it was being updated (${UPDATE_TRIES} tries) \u2014 retry once its other writer is done`);
    }
  } finally {
    lock.release();
  }
}

// bridge/src/json-util.ts
function isRecord(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function isUnknownArray(x) {
  return Array.isArray(x);
}
function isStringArray(x) {
  return Array.isArray(x) && x.every((v) => typeof v === "string");
}
function ifDefined(key, v) {
  const o = {};
  if (v !== void 0) o[key] = v;
  return o;
}
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v).filter(([, x]) => x !== void 0).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

// design-to-code/types.ts
var PLAN_VERIFICATION_RECORD_SCHEMA = "designtwin/plan-verification-record@2";
var isCodeHashes = (x) => isJsonObject(x) && Object.values(x).every((v) => v === null || typeof v === "string");
var isNames = (x) => Array.isArray(x) && x.every((f) => typeof f === "string");
var isMeasuredCode = (x) => isJsonObject(x) && typeof x.root === "string" && isCodeHashes(x.files) && isJsonObject(x.plans) && Object.values(x.plans).every(isNames) && isJsonObject(x.frames) && Object.values(x.frames).every(isNames) && (x.changed === void 0 || isNames(x.changed));
var PASSING_VERDICTS = ["pass", "pass-with-deviations"];
function isPassingVerdict(v) {
  return typeof v === "string" && PASSING_VERDICTS.includes(v);
}
function isJsonObject(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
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
var isRect4 = (x) => isJsonObject(x) && isNum(x.x) && isNum(x.y) && isNum(x.w) && isNum(x.h);
function isMeasuredVisual(x) {
  return isJsonObject(x) && x.version === 1 && typeof x.ran === "boolean" && (x.ran ? isNum(x.differingPct) && isNum(x.shiftTolerantPct) && Array.isArray(x.regions) : typeof x.why === "string");
}
function isVisualRegion(x) {
  return isJsonObject(x) && isRect4(x.rect) && isNum(x.pixels) && isNum(x.pct) && isStringArray(x.built) && isStringArray(x.designed);
}
function isReportBehaviour(x) {
  return isJsonObject(x) && typeof x.ran === "boolean" && isJsonObject(x.summary) && ["pass", "fail", "warn", "notRun", "unsupported"].every((k) => isJsonObject(x.summary) && isNum(x.summary[k])) && Array.isArray(x.checks) && x.checks.every(isBehaviourCheck) && optStr(x.why) && optStr(x.headline);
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
function readableMeasured(x) {
  if (!isMeasuredCore(x)) return null;
  const copy = { ...x };
  const notes = [];
  const dropped = [];
  for (const [k, ok2, what] of MEASURED_EXTRAS) {
    if (copy[k] !== void 0 && !ok2(copy[k])) {
      notes.push(`measured.${k} is not ${what}; ignored`);
      dropped.push(k);
      delete copy[k];
    }
  }
  if (Array.isArray(copy.nodes)) {
    let dropped2 = 0;
    copy.nodes = copy.nodes.map((n) => {
      if (!isJsonObject(n) || n.unmeasured === void 0 || isReasonMap(n.unmeasured)) return n;
      dropped2++;
      const { unmeasured: _drop, ...rest } = n;
      return rest;
    });
    if (dropped2) notes.push(`${dropped2} node(s) carry an \`unmeasured\` that is not a {key: reason} map; ignored (their nulls read as 'reported null')`);
  }
  return isVerifyMeasured(copy) ? { doc: copy, notes, dropped } : null;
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
function parsePlan(x) {
  return isPlan(x) ? { plan: x } : { error: planProblem(x) || "is not a plan" };
}
var recIsCount = (x) => typeof x === "number" && Number.isFinite(x);
var recIsStr = (v) => typeof v === "string";
var recNeed = (ok2) => ({ need: true, ok: ok2 });
var recOpt = (ok2) => ({ need: false, ok: ok2 });
var recClosed = (o, at, fields) => {
  const out = Object.keys(o).filter((k) => !Object.hasOwn(fields, k)).map((k) => `${at}${k}`);
  for (const [k, f] of Object.entries(fields)) if (o[k] === void 0 ? f.need : !f.ok(o[k])) out.push(`${at}${k}`);
  return out;
};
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
var RECORD_V1_KEYS = ["by", "at", "report", "reportSha256", "verdict", "headline", "behaviourHeadline", "counts"];
function recordV2OnlyKeys(rec) {
  return Object.keys(rec).filter((k) => !RECORD_V1_KEYS.includes(k) && RECORD_KEYS.includes(k));
}
function isRecordV2Shaped(rec) {
  return rec.schema !== void 0 || recordV2OnlyKeys(rec).length > 0;
}
function recordV1HandKeys(rec) {
  return isRecordV2Shaped(rec) ? [] : Object.keys(rec).filter((k) => !RECORD_KEYS.includes(k));
}
function recordProblems(rec) {
  const out = recClosed(rec, "", RECORD_FIELDS);
  if (isJsonObject(rec.counts)) out.push(...recClosed(rec.counts, "counts.", RECORD_COUNTS));
  if (Array.isArray(rec.deltas)) rec.deltas.forEach((d, i) => out.push(...isJsonObject(d) ? recClosed(d, `deltas[${i}].`, RECORD_DELTA) : [`deltas[${i}]`]));
  if (isJsonObject(rec.a11y)) out.push(...recClosed(rec.a11y, "a11y.", RECORD_A11Y));
  return out;
}
function isVerificationRecord(x) {
  return isJsonObject(x) && isRecordV2Shaped(x) && recordProblems(x).length === 0;
}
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

// design-to-code/verification-evidence.ts
import fs10 from "node:fs";
import path9 from "node:path";

// bridge/src/read-json.ts
import fs4 from "node:fs";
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
    buf = fs4.readFileSync(file);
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
function readRegularFile(file) {
  try {
    if (!fs4.statSync(file).isFile()) return null;
  } catch {
    return null;
  }
  let fd;
  try {
    fd = fs4.openSync(file, "r");
  } catch {
    return null;
  }
  try {
    return fs4.fstatSync(fd).isFile() ? fs4.readFileSync(fd) : null;
  } catch {
    return null;
  } finally {
    fs4.closeSync(fd);
  }
}
function readJsonOrNull(file, guard) {
  const r = readJson(file, guard);
  return "doc" in r ? r.doc : null;
}

// design-to-code/cli-args.ts
import path4 from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// design-to-code/proc.ts
import { spawn, spawnSync } from "node:child_process";
import fs5 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";

// bridge/src/stdio.ts
import { format, inspect } from "node:util";
function installQueuedConsole(o = {}) {
  trackWrites(process.stdout);
  trackWrites(process.stderr);
  const out = o.logTo === "stderr" ? process.stderr : process.stdout;
  const err = process.stderr;
  let indent2 = "";
  const write2 = (s, text) => {
    s.write((indent2 ? text.replace(/^/gm, indent2) : text) + "\n");
  };
  const line = (s) => (...a) => {
    write2(s, format(...a));
  };
  console.log = console.info = console.debug = line(out);
  console.warn = console.error = line(err);
  console.dir = (item, options) => {
    write2(out, inspect(item, { customInspect: false, ...options }));
  };
  console.dirxml = line(out);
  console.table = (data) => {
    write2(out, inspect(data));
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
    write2(err, e.stack ?? `Trace: ${e.message}`);
  };
  console.assert = (cond, ...a) => {
    if (!cond) write2(err, a.length ? "Assertion failed: " + format(...a) : "Assertion failed");
  };
  console.group = console.groupCollapsed = (...a) => {
    if (a.length) write2(out, format(...a));
    indent2 += "  ";
  };
  console.groupEnd = () => {
    indent2 = indent2.slice(0, -2);
  };
  const counts = /* @__PURE__ */ new Map();
  console.count = (label = "default") => {
    const n = (counts.get(label) ?? 0) + 1;
    counts.set(label, n);
    write2(out, `${label}: ${n}`);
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
    if (e === null) write2(err, `Warning: No such label '${label}' for console.timeLog()`);
    else write2(out, [e, ...a.map((x) => format(x))].join(" "));
  };
  console.timeEnd = (label = "default") => {
    const e = elapsed(label);
    timers.delete(label);
    write2(e === null ? err : out, e ?? `Warning: No such label '${label}' for console.timeEnd()`);
  };
}
var inFlight = /* @__PURE__ */ new Map();
function trackWrites(s) {
  if (inFlight.has(s)) return;
  const st = { n: 0, idle: [] };
  inFlight.set(s, st);
  const write2 = s.write.bind(s);
  const settle2 = () => {
    if (--st.n === 0) for (const r of st.idle.splice(0)) r();
  };
  s.write = (chunk, encoding, cb) => {
    const done = typeof encoding === "function" ? encoding : cb;
    const enc = typeof encoding === "function" ? void 0 : encoding;
    if (chunk.length === 0) return write2(chunk, enc, done);
    st.n++;
    let called = false;
    return write2(chunk, enc, (err) => {
      if (!called) {
        called = true;
        settle2();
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
var readBytes = (f) => {
  try {
    return fs5.readFileSync(f);
  } catch {
    return Buffer.alloc(0);
  }
};
function syncOnce(cmd, args, o, attempt) {
  const t0 = Date.now();
  const opts = { cwd: o.cwd, env: o.env, input: o.input, timeout: o.timeoutMs, windowsHide: true, killSignal: "SIGKILL", maxBuffer: 256 * 1024 * 1024, shell: false };
  const stdin = o.input !== void 0 ? "pipe" : "ignore";
  const done = (s, stdout, stderr) => ({
    status: s.error !== void 0 && !s.pid ? null : s.status ?? null,
    signal: s.signal ?? null,
    stdout,
    stderr,
    ms: Date.now() - t0,
    ...s.error ? { error: s.error } : {},
    ...s.pid ? { pid: s.pid } : {},
    timedOut: s.error !== void 0 && "code" in s.error && s.error.code === "ETIMEDOUT",
    attempts: attempt
  });
  const piped = () => {
    const s = spawnSync(cmd, args, { ...opts, stdio: [stdin, "pipe", "pipe"] });
    const bytes = Buffer.isBuffer(s.stdout) ? s.stdout : Buffer.from(String(s.stdout ?? ""));
    return { ...done(s, bytes.toString("utf8"), String(s.stderr ?? "")), ...o.binary ? { stdoutBytes: bytes } : {} };
  };
  let dir = null;
  if (o.capture !== "pipe") try {
    dir = fs5.mkdtempSync(path3.join(os2.tmpdir(), "dt-spawn-"));
  } catch {
  }
  if (dir === null) return piped();
  const outF = path3.join(dir, "out"), errF = path3.join(dir, "err");
  try {
    let out = null, err = null;
    try {
      out = fs5.openSync(outF, "wx+");
      err = fs5.openSync(errF, "wx+");
    } catch {
      if (out !== null) fs5.closeSync(out);
      return piped();
    }
    let s;
    try {
      s = spawnSync(cmd, args, { ...opts, stdio: [stdin, out, err] });
    } finally {
      fs5.closeSync(out);
      fs5.closeSync(err);
    }
    const bytes = readBytes(outF);
    return { ...done(s, bytes.toString("utf8"), readBytes(errF).toString("utf8")), ...o.binary ? { stdoutBytes: bytes } : {} };
  } finally {
    try {
      fs5.rmSync(dir, { recursive: true, force: true });
    } catch {
    }
  }
}
function runSync(cmd, args, o = {}) {
  const valid = (r3) => o.expect === void 0 ? true : o.expect === "stdout" ? r3.stdout.length > 0 : o.expect instanceof RegExp ? o.expect.test(r3.stdout) || o.expect.test(r3.stderr) : o.expect(r3);
  let r = syncOnce(cmd, args, o, 1);
  if (!valid(r) && r.status === 0 && !r.error) {
    if (!o.quiet) process.stderr.write(`[spawn-helper] ${path3.basename(cmd)} ${args.slice(0, 2).join(" ")}: exit 0 but its output failed the check (stdout ${r.stdout.length} B) \u2014 re-running once
`);
    r = syncOnce(cmd, args, o, 2);
  }
  if (!valid(r)) r.lost = `output failed its check after ${r.attempts} run(s) (stdout ${r.stdout.length} B, status ${r.status})`;
  return r;
}
var pause = new Int32Array(new SharedArrayBuffer(4));

// design-to-code/cli-args.ts
var SELF = fileURLToPath(import.meta.url);
var shellQuote = (p) => /["$`\\!]/.test(p) ? `'${p.replaceAll("'", `'\\''`)}'` : `"${p}"`;
var SCRIPT_RUNNER = "bun --no-install --no-env-file";
var shellArg = (a) => /^[\w@%+=:,./-]+$/.test(a) ? a : shellQuote(a);
var siblingScript = (name) => path4.join(path4.dirname(SELF), name + path4.extname(SELF));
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
    const short2 = badShortWords(args, options);
    const hint = short2.some((w) => w.length > 2) ? ' (a value starting with "-": put -- before it, or use --flag=value)' : "";
    const named = [...long, ...short2.map((w) => ({ name: w, at: args.indexOf(w) }))].sort((a, b) => a.at - b.at).map((n) => n.name);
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

// design-to-code/verify-sets.ts
import fs9 from "node:fs";
import path8 from "node:path";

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

// bridge/src/pages-layout.ts
function safe(id) {
  return String(id).replace(/[^a-zA-Z0-9]/g, "_");
}
var MAX_STEM = 180;
function fitName(name, max) {
  if (name.length <= max) return name;
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  const hash = (h >>> 0).toString(16).padStart(8, "0");
  return name.slice(0, Math.max(1, max - hash.length - 1)) + "_" + hash;
}
function nodeStem(name, id) {
  const tail = "__" + safe(id);
  return fitName(safe(name), MAX_STEM - tail.length) + tail;
}
var SAFE_NODE_ID_RE = /^(?:\d+_\d+|I\d+_\d+(?:_\d+_\d+)+)$/;
function nodeIdFromSafe(safeId) {
  if (!SAFE_NODE_ID_RE.test(safeId)) return null;
  return safeId.replace(/(\d+)_(\d+)/g, "$1:$2").replace(/_/g, ";");
}
function nodeIdFromStem(stem) {
  const s = String(stem || "");
  const i = s.lastIndexOf("__");
  return i < 0 ? null : nodeIdFromSafe(s.slice(i + 2));
}
function screenStem(name, id) {
  return nodeStem(name || "layer", id);
}
var isObjectLike = (x) => !!x && typeof x === "object";
var samePage = (l, entry) => !!entry.pageId && l.pageId === entry.pageId && (l.page ?? null) === (entry.page ?? null);
var sameFigmaFile = (l, entry) => {
  if (l.sourceFile && entry.sourceFile) {
    return l.sourceFileKey && entry.sourceFileKey ? l.sourceFileKey === entry.sourceFileKey : l.sourceFile === entry.sourceFile;
  }
  if (entry.sourceFile) return !!entry.pageId && l.pageId === entry.pageId;
  return samePage(l, entry);
};
var notSameRow = (entry) => (l) => {
  if (!isObjectLike(l)) return !!l;
  if (l.file === entry.file) return false;
  if (l.id !== entry.id) return true;
  return !sameFigmaFile(l, entry);
};
var sameScreenRow = (older, newer) => isObjectLike(older) && !notSameRow(newer)(older);

// bridge/src/project-layout.ts
import fs6 from "node:fs";
import path5 from "node:path";
var DESIGN_DIR = "design";
var EXPORT_SUBDIR = "export";
var EXPORT_DIR = path5.join(DESIGN_DIR, EXPORT_SUBDIR);
var TARGET_FILE = path5.join(DESIGN_DIR, "target.json");
var MAP_FILE = path5.join(DESIGN_DIR, "codeconnect.local.json");
var PLAN_DIR = path5.join(DESIGN_DIR, "plan");
var AUDIT_DIR = path5.join(DESIGN_DIR, "audit");
var VERIFY_DIR = path5.join(DESIGN_DIR, "verify");
var SNAPSHOT_DIR = path5.join(DESIGN_DIR, ".sync");
var MERGED_VARIABLES_FILE = "variables.json";
var TAILWIND_SOURCE_NOT_NOTE = `Tailwind v4 scans every file git does not ignore, ${DESIGN_DIR}/ included, so class names quoted in ${DESIGN_DIR}/ notes, audits and plans end up in your CSS. Next to \`@import "tailwindcss";\` in your CSS entry, add \`@source not "<path from that CSS file to ${DESIGN_DIR}/>";\` (e.g. \`@source not "../${DESIGN_DIR}";\` for src/app.css) \u2014 Tailwind v4.1+`;
var VITE_WATCH_IGNORED_NOTE = `With Tailwind v4's automatic source detection, rewriting an existing text file under ${DESIGN_DIR}/ (a re-export, a verify report) makes Vite fully reload the open page. Either add \`server: { watch: { ignored: ['**/${DESIGN_DIR}/**'] } }\` in vite.config (merge it with any existing \`server.watch\` options), or the Tailwind \`@source not\` above \u2014 both stop it`;
var slashed = (p) => p.split(path5.sep).join("/");
var VERIFY_GITIGNORE_NOTE = `${slashed(VERIFY_DIR)}/ is regenerated on every verify run (measurements, screenshots, reports) \u2014 consider adding \`${slashed(VERIFY_DIR)}/\` to .gitignore; decisions live in ${slashed(PLAN_DIR)}/ and are not affected`;
var EXPORT_MARKERS = ["pages", "design-system", "design-system.json", MERGED_VARIABLES_FILE, "assets", "libraries"];
function looksLikeExportDir(dir) {
  try {
    if (!fs6.statSync(dir).isDirectory()) return false;
  } catch {
    return false;
  }
  return EXPORT_MARKERS.some((m) => fs6.existsSync(path5.join(dir, m)));
}
function findExportDir(cwd) {
  const modern = path5.join(cwd, EXPORT_DIR);
  const legacy2 = path5.join(cwd, DESIGN_DIR);
  const modernExists = looksLikeExportDir(modern);
  const legacyExists = looksLikeExportDir(legacy2);
  if (modernExists) return { dir: modern, layout: "export-subdir", rel: EXPORT_DIR, parallelLegacy: legacyExists };
  if (legacyExists) return { dir: legacy2, layout: "legacy-flat", rel: DESIGN_DIR };
  return { dir: modern, layout: "none", rel: EXPORT_DIR };
}
function listPlans(dir) {
  if (!fs6.existsSync(dir)) return [];
  return fs6.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
}

// design-to-code/verify-status.ts
import path7 from "node:path";
import fs8 from "node:fs";

// design-to-code/run-cache.ts
import fs7 from "node:fs";
import os3 from "node:os";
import path6 from "node:path";
var CACHE_NAME = "designtwin-verify";
var RUN_CACHE_SEGMENTS = ["node_modules", ".cache", CACHE_NAME];
var shortSha = (s) => sha256Hex(s).slice(0, 16);
var isDir = (p) => {
  try {
    return fs7.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
var exists = (p) => fs7.existsSync(p);
function realpath(p) {
  if (typeof fs7.realpathSync.native === "function") {
    try {
      return fs7.realpathSync.native(p);
    } catch {
    }
  }
  return fs7.realpathSync(p);
}
function canonical2(p) {
  const abs = path6.resolve(p);
  try {
    return realpath(abs);
  } catch {
    const parent = path6.dirname(abs);
    return parent === abs ? abs : path6.join(canonical2(parent), path6.basename(abs));
  }
}
var hasPnp = (d) => exists(path6.join(d, ".pnp.cjs")) || exists(path6.join(d, ".pnp.js"));
function isWorkspaceRoot(d) {
  if (exists(path6.join(d, "pnpm-workspace.yaml"))) return true;
  const r = readJson(path6.join(d, "package.json"), anyJson);
  return "doc" in r && isJsonObject(r.doc) && r.doc.workspaces !== void 0;
}
function installRootOf(dir) {
  let P = null;
  for (let d = dir; ; d = path6.dirname(d)) {
    if (exists(path6.join(d, "package.json"))) {
      P = d;
      break;
    }
    if (exists(path6.join(d, ".git")) || path6.dirname(d) === d) return null;
  }
  if (isDir(path6.join(P, "node_modules"))) return P;
  let ws = null;
  for (let d = P; ; d = path6.dirname(d)) {
    if (isWorkspaceRoot(d)) {
      ws = d;
      break;
    }
    if (exists(path6.join(d, ".git")) || path6.dirname(d) === d) break;
  }
  if (ws !== null && isDir(path6.join(ws, "node_modules"))) return ws;
  if (hasPnp(P) || ws !== null && hasPnp(ws)) return null;
  return P;
}
function runCacheOf(verifyDir) {
  const v = canonical2(verifyDir);
  const root = installRootOf(v);
  if (root !== null) {
    const cache = path6.join(root, ...RUN_CACHE_SEGMENTS);
    const rel = path6.relative(root, v).split(path6.sep).join("/");
    return { dir: rel === VERIFY_DIR.split(path6.sep).join("/") ? cache : path6.join(cache, "dirs", shortSha(rel)), root };
  }
  return { dir: path6.join(os3.tmpdir(), CACHE_NAME, shortSha(v)), root: v };
}
function runCacheDir(verifyDir) {
  return runCacheOf(verifyDir).dir;
}
function planLockOf(planFile) {
  const abs = canonical2(planFile);
  const root = installRootOf(path6.dirname(abs));
  if (root === null) return { lockFile: lockFileOf(planFile), cache: null };
  const rel = path6.relative(root, abs).split(path6.sep).join("/");
  const dir = path6.join(root, ...RUN_CACHE_SEGMENTS);
  return { lockFile: path6.join(dir, "plan-locks", `${path6.basename(abs)}.${shortSha(rel)}.lock`), cache: { dir, root } };
}
var planLockFile = (planFile) => planLockOf(planFile).lockFile;
var PLAN_LOCK_UNWRITABLE = /* @__PURE__ */ new Set(["EACCES", "EPERM", "EROFS"]);
function planLockRefused(planFile, e) {
  const code = errCode(e);
  const { cache } = planLockOf(planFile);
  return cache !== null && code !== void 0 && PLAN_LOCK_UNWRITABLE.has(code) ? new RunCacheUnwritable(cache.dir, cache.root, code) : e;
}
var UNWRITABLE_CODES = /* @__PURE__ */ new Set(["EACCES", "EPERM", "EROFS", "ENOENT", "ENOTDIR"]);
var GONE_CODES = /* @__PURE__ */ new Set(["ENOENT", "ENOTDIR"]);
var RunCacheUnwritable = class extends Error {
  cacheDir;
  root;
  /** `code`: the refusal's errno, or "read" when the run cache exists but cannot be read (--wait). ENOENT / ENOTDIR are
   *  not a permission: a directory on the way was removed while the run wrote there */
  constructor(cacheDir, root, code) {
    super(GONE_CODES.has(code) ? `run cache ${cacheDir} disappeared \u2014 was node_modules reinstalled during the run? (a reinstall clears node_modules/.cache: the live status and the staged files with it) \u2014 start a new run once it is back` : `run cache ${cacheDir} is not ${code === "read" ? "readable" : "writable"} (sandbox write scope?) \u2014 run from ${root} or allow ${code === "read" ? "access" : "writes"} there`);
    this.name = "RunCacheUnwritable";
    this.cacheDir = cacheDir;
    this.root = root;
  }
};

// design-to-code/verify-status.ts
var STATUS_SCHEMA = "designtwin/verify-status@2";
var STATUS_PHASES = ["queued", "starting", "renderer-found", "renderer-ready", "measuring", "measured", "driving", "done", "failed", "blocked"];
var TERMINAL_PHASES = ["done", "failed", "blocked"];
var MEASURED_PHASES = ["measured", "done"];
var isPhase = (x) => typeof x === "string" && STATUS_PHASES.some((p) => p === x);
var optStr2 = (x) => x === void 0 || typeof x === "string";
var isCodeBefore = (x) => isJsonObject(x) && isJsonObject(x.at) && isMeasuredCode(x.at) && typeof x.at.from === "string" && isJsonObject(x.at.written) && Object.values(x.at.written).every((t) => typeof t === "number") && (x.captures === void 0 || Array.isArray(x.captures) && x.captures.every((c) => typeof c === "string"));
var isOwnRunStamp = (x) => isJsonObject(x) && typeof x.pid === "number" && typeof x.host === "string" && optStr2(x.ns) && typeof x.startedAt === "string" && typeof x.deadline === "string";
var isFailureCount = (x) => typeof x === "number" && Number.isInteger(x) && x >= 0;
var isReplacedRun = (x) => isJsonObject(x) && typeof x.runId === "string" && isPhase(x.phase) && typeof x.at === "string";
function isVerifyStatusV2(x) {
  return isJsonObject(x) && x.schema === STATUS_SCHEMA && typeof x.screen === "string" && typeof x.runId === "string" && typeof x.rev === "number" && isPhase(x.phase) && typeof x.detail === "string" && typeof x.at === "string" && (x.by === "verify-probe" || x.by === "agent" || x.by === "orchestrator") && optStr2(x.expectationSha256) && optStr2(x.measuredSha256) && optStr2(x.evidenceSha256) && (x.code === void 0 || isMeasuredCode(x.code)) && (x.codeBefore === void 0 || isCodeBefore(x.codeBefore)) && (x.published === void 0 || Array.isArray(x.published) && x.published.every((p) => typeof p === "string")) && (x.ownRun === void 0 || isOwnRunStamp(x.ownRun)) && (x.probeFailures === void 0 || isFailureCount(x.probeFailures)) && (x.replaced === void 0 || isReplacedRun(x.replaced));
}
isVerifyStatusV2.expected = "a verify status @2 {schema, screen, runId, rev, phase, detail, at, by}";
var liveStatusFile = (base) => path7.join(runCacheDir(path7.dirname(base)), setFile(path7.basename(base), "status"));
function readStatusFile(file) {
  const r = readJson(file, anyJson);
  if (!("doc" in r)) return null;
  if (isVerifyStatusV2(r.doc)) return r.doc;
  if (isJsonObject(r.doc) && (r.doc.ownRun !== void 0 || r.doc.code !== void 0 || r.doc.codeBefore !== void 0 || r.doc.probeFailures !== void 0 || r.doc.replaced !== void 0)) {
    const { ownRun, probeFailures, replaced, code, codeBefore: codeBefore2, ...rest } = r.doc;
    const kept = {
      ...rest,
      ...isOwnRunStamp(ownRun) ? { ownRun } : {},
      ...isFailureCount(probeFailures) ? { probeFailures } : {},
      ...isReplacedRun(replaced) ? { replaced } : {},
      ...isMeasuredCode(code) ? { code } : {},
      ...isCodeBefore(codeBefore2) ? { codeBefore: codeBefore2 } : {}
    };
    if (isVerifyStatusV2(kept)) return kept;
  }
  return isJsonObject(r.doc) && r.doc.schema === void 0 && typeof r.doc.phase === "string" ? "v1" : null;
}
function runCommands(base, open) {
  const vs = scriptCmd("verify-screen"), S = shellArg(path7.basename(base)), id = shellArg(open.runId), dir = shellArg(path7.resolve(path7.dirname(base)));
  return { waitIt: `${vs} --wait ${S} --run ${id} --dir ${dir}`, endIt: `${vs} --status ${S} --phase failed --run ${id} --dir ${dir}` };
}
function openRunSets(verifyDir) {
  let files;
  try {
    files = fs8.readdirSync(runCacheDir(verifyDir), { withFileTypes: true });
  } catch {
    return [];
  }
  return files.filter((e) => e.isFile() && setBaseOf(e.name, "status") !== null).map((e) => setBaseOf(e.name, "status") ?? e.name).filter((name) => {
    const st = readStatusFile(liveStatusFile(path7.join(verifyDir, name)));
    return st !== null && st !== "v1" && !TERMINAL_PHASES.includes(st.phase);
  }).sort();
}

// design-to-code/verify-sets.ts
var RESERVED_SLUGS = /* @__PURE__ */ new Set(["expected", "report", "measured", "status", "evidence", "prev", "retired", "diff", "forced-colors", "json", "md", "png", "tmp"]);
var MAX_SLUG = 32;
var VARIANT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var STEM_RE = /^[A-Za-z0-9_]+$/;
var isVariantSlug = (s) => s.length <= MAX_SLUG && VARIANT_RE.test(s) && !RESERVED_SLUGS.has(s);
function variantSlug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function variantProblem(s) {
  if (isVariantSlug(s)) return null;
  if (RESERVED_SLUGS.has(s)) return `variant '${s}' is reserved \u2014 it names a file of the set (${[...RESERVED_SLUGS].join(", ")} are never slugs); pick another`;
  if (s.length > MAX_SLUG) return `variant '${s}' is ${s.length} characters long \u2014 a slug is at most ${MAX_SLUG}`;
  const fixed = variantSlug(s);
  return `variant '${s}' is not a slug (lower-case letters and digits, words joined by single "-")${fixed !== s && isVariantSlug(fixed) ? ` \u2014 use '${fixed}'` : ""}`;
}
function variantOverlap(slug, others) {
  for (const o of others) if (o !== slug && (slug.startsWith(o + "-") || o.startsWith(slug + "-"))) return o;
  return null;
}
function parseSetName(name) {
  const dot = name.indexOf(".");
  const stem = dot < 0 ? name : name.slice(0, dot);
  const variant = dot < 0 ? null : name.slice(dot + 1);
  if (!STEM_RE.test(stem)) return null;
  const nodeId = nodeIdFromStem(stem);
  if (nodeId === null) return null;
  if (variant !== null && !isVariantSlug(variant)) return null;
  return { stem, nodeId, variant };
}
function formatSetName(stem, variant) {
  if (variant === void 0 || variant === null) return stem;
  const why = variantProblem(variant);
  if (why !== null) throw new Error(why);
  return `${stem}.${variant}`;
}
function nodeIdFromSetName(name) {
  const dot = name.indexOf(".");
  return nodeIdFromStem(dot < 0 ? name : name.slice(0, dot));
}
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
var setFile = (base, kind) => base + SET_FILE[kind];
var setBaseOf = (file, kind) => file.endsWith(SET_FILE[kind]) ? file.slice(0, -SET_FILE[kind].length) : null;
var siblingFile = (file, from, to) => {
  const b = setBaseOf(file, from);
  return b === null ? file : setFile(b, to);
};
var EXPECTED_SUFFIX = SET_FILE.expected;
var journalFile = (verifyDir, set) => path8.join(verifyDir, `.migrate-${set}.json`);
var JOURNAL_RE = /^\.migrate-.+\.json$/i;
var isJournalFile = (fileName) => JOURNAL_RE.test(fileName);
var TOOL_OWNED_KINDS = ["expected", "expectedPrev", "report", "reportMd", "status"];
function isToolOwned(fileName) {
  const f = fileName.toLowerCase();
  return isJournalFile(f) || TOOL_OWNED_KINDS.some((k) => f.endsWith(SET_FILE[k]));
}
function setNameOfFile(file) {
  const b = path8.basename(file);
  return b.endsWith(EXPECTED_SUFFIX) ? b.slice(0, -EXPECTED_SUFFIX.length) : b.endsWith(".json") ? b.slice(0, -".json".length) : b;
}
function statusBaseOf(expectedFile) {
  return path8.join(path8.dirname(expectedFile), setNameOfFile(expectedFile));
}
var TRAILING_SEP = path8.sep === "\\" ? /[\\/]+$/ : /\/+$/;
var endsInSep = (p) => TRAILING_SEP.test(p);
var trimSep = (p) => p.replace(TRAILING_SEP, "") || p;
function projectOfSet(file, fallback) {
  const dir = path8.resolve(path8.dirname(file));
  return dir.endsWith(path8.sep + VERIFY_DIR) ? path8.dirname(path8.dirname(dir)) : fallback;
}
var underRoot = (p, root) => root === void 0 || p === "" || path8.isAbsolute(p) ? p : `${root}${path8.sep}${p}`;
function outBaseOf(out, setName, defaultDir, root) {
  if (out === void 0) return { base: path8.join(defaultDir, setName), dir: defaultDir, deprecated: false };
  const why = `--out takes the verify directory; this set is ${setName}`;
  let st = null;
  try {
    st = fs9.statSync(underRoot(out, root));
  } catch {
  }
  if (st?.isDirectory()) return { base: path8.join(out, setName), dir: out, deprecated: false };
  if (st) return { error: `--out ${out} is a file \u2014 ${why}` };
  if (endsInSep(out) || path8.resolve(root ?? "", out) === path8.resolve(root ?? "", VERIFY_DIR)) return { base: path8.join(out, setName), dir: trimSep(out), deprecated: false };
  if (path8.basename(out) === setName) return { base: out, dir: path8.dirname(out), deprecated: true };
  return { error: `--out ${out} is not a directory (a new one ends in "/") \u2014 ${why}` };
}
function expectationSetProblem(expectedFile, frameNodeId, verifyDir) {
  const name = setNameOfFile(expectedFile);
  const p = parseSetName(name);
  if (p === null) return `${expectedFile} is a legacy-named verify set \u2014 run verify-screen --migrate --dir ${verifyDir}, then use ${path8.join(verifyDir, "<the new name it prints>")}${EXPECTED_SUFFIX}`;
  if (frameNodeId !== void 0 && p.nodeId !== frameNodeId) return `${expectedFile} is named for node ${p.nodeId}, its frame is ${frameNodeId} \u2014 re-run --expect for the frame (it names the set)`;
  return null;
}
function openVerifySet(expectedFile, frameNodeId, out, root) {
  const dir = path8.dirname(expectedFile);
  const problem = expectationSetProblem(expectedFile, frameNodeId, dir);
  if (problem !== null) return { error: problem };
  const name = setNameOfFile(expectedFile);
  const ob = outBaseOf(out, name, dir, root);
  if ("error" in ob) return ob;
  return { name, outBase: ob.base, statusBase: statusBaseOf(expectedFile), notes: ob.deprecated ? [`--out ${out ?? ""} names the set: pass the directory ${ob.dir}`] : [] };
}
var NAMING_KINDS = ["expected", "report", "measured"];
var namedBy = (f) => {
  for (const k of NAMING_KINDS) if (f.endsWith(SET_FILE[k])) return f.slice(0, -SET_FILE[k].length);
  return null;
};
function allSets(verifyDir) {
  let files;
  try {
    files = fs9.readdirSync(verifyDir);
  } catch {
    return [];
  }
  const have = new Set(files);
  const names = /* @__PURE__ */ new Set();
  for (const f of files) {
    const named = namedBy(f);
    if (named !== null) names.add(named);
    else if (f.endsWith(SET_FILE.retired)) names.add(f.slice(0, -SET_FILE.retired.length));
  }
  return [...names].sort().map((name) => ({ name, retired: !have.has(setFile(name, "expected")) && have.has(setFile(name, "retired")) }));
}
function verifySets(verifyDir) {
  return allSets(verifyDir).filter((s) => !s.retired).map((s) => s.name);
}
function setFacts(verifyDir, name) {
  const exp = readJsonOrNull(setFile(path8.join(verifyDir, name), "expected"), isJsonObject);
  const rep = readJsonOrNull(setFile(path8.join(verifyDir, name), "report"), isJsonObject);
  return setFactsOf(exp, rep);
}
function setFactsOf(exp, rep) {
  const str3 = (x) => typeof x === "string" && x ? x : null;
  const e = isJsonObject(exp) ? exp : null;
  const frame = e && isJsonObject(e.frame) ? e.frame : null;
  const r = isJsonObject(rep) ? rep : null;
  return { expectedId: str3(frame && frame.nodeId), expectedName: str3(frame && frame.name), reportId: str3(r && r.nodeId), reportScreen: str3(r && r.screen) };
}
function stemHolders(verifyDir, stems, open) {
  const onDisk = new Set(verifySets(verifyDir).map((n) => parseSetName(n)?.stem));
  return stems.map((stem) => {
    const set = onDisk.has(stem) ? void 0 : open.find((n) => parseSetName(n)?.stem === stem);
    const st = set !== void 0 ? readStatusFile(liveStatusFile(path8.join(verifyDir, set))) : null;
    if (set === void 0 || st === null || st === "v1") return stem;
    return `an open run ${st.runId} under ${set} (no file of it yet; end it: ${runCommands(path8.join(verifyDir, set), st).endIt})`;
  }).join(", ");
}
function variantsOf(verifyDir, stem) {
  return verifySets(verifyDir).flatMap((name) => {
    const p = parseSetName(name);
    return p !== null && p.stem === stem && p.variant !== null ? [p.variant] : [];
  });
}

// design-to-code/verification-evidence.ts
var TOOL_KEYS = ["mode", "reason", "renderer", "artifacts", "deltas", "a11y"];
function verificationFacts(v) {
  const top = v && typeof v === "object" ? v : {};
  const rec = top.recorded;
  if (!isJsonObject(rec) || !isRecordV2Shaped(rec)) {
    return { at: "verification", a11yAt: "verification", record: null, mode: top.mode, reason: top.reason, renderer: top.renderer, artifacts: top.artifacts, deltas: top.deltas, a11y: top.a11y };
  }
  const r = rec;
  const has = (k) => r[k] !== void 0;
  const str3 = (x) => typeof x === "string" ? x : void 0;
  const num4 = (x) => typeof x === "number" ? x : void 0;
  const a = r.a11y;
  const a11y = isJsonObject(a) ? { ...ifDefined("tool", str3(a.tool)), ...ifDefined("violations", num4(a.violations)), ...ifDefined("warnings", num4(a.warnings)), ...ifDefined("report", str3(a.report)) } : void 0;
  return {
    at: "verification.recorded",
    a11yAt: has("a11y") ? "verification.recorded" : "verification",
    record: isVerificationRecord(r) ? r : null,
    mode: has("mode") ? str3(r.mode) : top.mode,
    reason: has("reason") ? str3(r.reason) : top.reason,
    renderer: has("renderer") ? str3(r.renderer) : top.renderer,
    artifacts: has("artifacts") ? r.artifacts : top.artifacts,
    deltas: has("deltas") ? r.deltas : top.deltas,
    a11y: has("a11y") ? a11y : top.a11y
  };
}
var slash = (x) => x.split(path9.sep).join("/").split("\\").join("/");
var asJson = (x) => siblingFile(x, "reportMd", "report");
function recordedRel(report, cwd) {
  if (typeof report !== "string" || !report.trim()) return null;
  return asJson(slash(path9.relative(cwd, path9.resolve(cwd, report.trim()))));
}
var recordedName = (plan) => {
  const v = plan.verification;
  const rec = isJsonObject(v) ? v.recorded : void 0;
  return isJsonObject(rec) ? rec.report : void 0;
};
function recordedReport(plan, cwd) {
  const v = plan.verification;
  const rec = isJsonObject(v) ? v.recorded : void 0;
  const rel = recordedRel(recordedName(plan), cwd);
  if (!isJsonObject(rec) || rel === null) return { kind: "none" };
  return reportNamed(rel, rec.reportSha256, cwd);
}
function reportNamed(report, sha, cwd) {
  if (!fs10.existsSync(path9.resolve(cwd, report))) return { kind: "missing", report };
  const bytes = readRegularFile(path9.resolve(cwd, report));
  if (!bytes) return { kind: "unreadable", report };
  if (typeof sha !== "string" || sha256Hex(bytes) !== sha) return { kind: "rewritten", report };
  let parsed = null;
  try {
    const x = JSON.parse(bytes.toString("utf8"));
    parsed = x;
  } catch {
  }
  return isVerifyReport(parsed) ? { kind: "names", report, doc: parsed } : { kind: "not-a-report", report };
}
function reportRecordNames(report, reportSha256, cwd) {
  const rel = recordedRel(report, cwd);
  if (rel === null) return null;
  const r = reportNamed(rel, reportSha256, cwd);
  return r.kind === "names" ? r.doc : null;
}
var measuredMs = (r) => {
  const t = r.measuredAt === null ? NaN : Date.parse(r.measuredAt);
  return Number.isNaN(t) ? -Infinity : t;
};
function ownAmong(reports, recorded) {
  const named = recorded === null ? void 0 : reports.find((r) => r.rel === recorded);
  if (named) return named;
  const own = reports.filter((r) => r.matchedBy === "name");
  const later = (r, best) => measuredMs(r) > measuredMs(best) || measuredMs(r) === measuredMs(best) && r.mtimeMs > best.mtimeMs;
  return (own.length ? own : reports).reduce((best, r) => !best || later(r, best) ? r : best, null);
}
function verificationEvidence(plan, located, ctx) {
  const facts = verificationFacts(plan.verification);
  const recorded = recordedRel(recordedName(plan), ctx.cwd);
  const recordedRef = recorded === null ? null : located.find((r) => r.rel === recorded) ?? null;
  const own = ownAmong(located, recorded);
  return {
    facts,
    recorded,
    recordedRef,
    located,
    own,
    shapeWarnings: () => [
      ...checkVerification(facts, ctx.cwd),
      ...missingEvidence(plan, facts),
      ...recordWarnings(plan, located, ctx.cwd),
      ...recordedShadowWarnings(plan),
      ...contradictions(plan, facts, located, recorded)
    ],
    behaviourWarnings: () => behaviourWarnings(facts, located, own, recorded, ctx)
  };
}
function checkVerification(f, cwd) {
  const at = f.at;
  if (f.mode === void 0) {
    return ['no `verification.mode` in the plan \u2014 record how the build was checked: {mode:"rendered", renderer, artifacts:[\u2026], deltas:[\u2026]} after rendering and comparing (references/verify.md), or {mode:"static-only", reason} if the project genuinely has no way to render'];
  }
  if (f.mode === "rendered") {
    const shape = (x) => x === null ? "null" : Array.isArray(x) ? "an array" : typeof x === "object" ? "an object" : typeof x;
    const wrongShape = [];
    if (f.artifacts !== void 0 && !Array.isArray(f.artifacts))
      wrongShape.push(`${at}.artifacts must be an array of paths, got ${shape(f.artifacts)} \u2014 e.g. ["design/verify/<Layer>__<id>.png", "design/verify/<Layer>__<id>.report.json"]`);
    if (f.deltas !== void 0 && !Array.isArray(f.deltas))
      wrongShape.push(`${at}.deltas must be an array of the residual differences, got ${shape(f.deltas)} \u2014 the counts live in the report; list each difference ([] if none were found)`);
    if (wrongShape.length) return f.deltas === void 0 ? [...wrongShape, `${at}.deltas is missing \u2014 list the residual differences against the reference ([] if none were found)`] : wrongShape;
    const artifacts = Array.isArray(f.artifacts) ? f.artifacts : [];
    if (!artifacts.length) return [`${at}.mode is "rendered" but \`artifacts\` is empty \u2014 list the screenshot(s)/report the render produced`];
    const missing = artifacts.filter((a) => !fs10.existsSync(path9.join(cwd, String(a))));
    if (missing.length) return [`${at} artifact(s) not found on disk: ${missing.join(", ")} \u2014 render the screen, or record mode "static-only" with the reason`];
    if (!Array.isArray(f.deltas)) return [`${at}.deltas is missing \u2014 list the residual differences against the reference ([] if none were found)`];
    return [];
  }
  if (f.mode === "static-only") {
    if (f.reason) return [];
    return [at === "verification.recorded" ? 'verification.recorded.mode is "static-only" with no `reason` \u2014 the measured file gave none: put what was checked for and not found (dev server, Playwright, simulator\u2026) in the measured file\'s `reason`, then re-run --compare --record-plan' : 'verification.mode is "static-only" with no `reason` \u2014 say what was checked for and not found (dev server, Playwright, simulator\u2026)'];
  }
  return [`${at}.mode must be "rendered" or "static-only", got ${JSON.stringify(f.mode)}`];
}
function missingEvidence(plan, f) {
  const v = plan.verification;
  if (!v || f.mode !== "rendered") return [];
  const out = [];
  const c = v.coverage;
  if (!c || !Array.isArray(c.rendered) || !c.rendered.length)
    out.push('verification.coverage is missing \u2014 record {rendered:[\u2026], notChecked:[{what, why}]} so the report can say which states/themes/sizes were never rendered (references/verify.md, "Beyond the ideal frame")');
  if (!f.a11y) out.push(f.at === "verification.recorded" ? "verification.recorded has no a11y \u2014 the recorded report's behaviour/a11y checks did not run; re-run the probe with them and --compare --record-plan, or say in the report that accessibility was not checked" : "verification.a11y is missing \u2014 copy report.behaviour.summary into it ({tool, violations: summary.fail, warnings: summary.warn, report: the report.json it came from}) \u2014 `verify-screen --compare --record-plan` writes it; when no behaviour checks ran, no accessibility check is recorded \u2014 say so in the report rather than implying one ran");
  return out;
}
function recordWarnings(plan, located, cwd) {
  const r = recordedReport(plan, cwd);
  if (r.kind === "missing") {
    return [`plan.verification.recorded names ${r.report}, which is not on disk (renamed or deleted) \u2014 the record cannot be checked against its report: run verify-screen --migrate for a legacy-named verify set, else re-run verify-screen --compare --record-plan`];
  }
  const out = [];
  if (r.kind === "rewritten") out.push(`plan.verification records an older run of ${r.report} \u2014 re-run ${scriptCmd("verify-screen")} --compare --record-plan (the report is the verdict)`);
  if ((r.kind === "names" || r.kind === "rewritten") && !located.some((x) => x.rel === r.report))
    out.push(`plan.verification.recorded names ${r.report}, which is not a verify report found for this plan in design/verify/ (${located.length ? `found: ${located.map((x) => x.rel).join(", ")}` : "none found"}) \u2014 the status and the a11y check read the reports found; re-run ${scriptCmd("verify-screen")} --compare --record-plan for this plan's screen`);
  return out;
}
var HAND_VERDICT_KEYS = ["headline", "verdict", "verifyScreenVerdict"];
function recordedShadowWarnings(plan) {
  const v = plan.verification;
  const rec = v && typeof v === "object" ? v.recorded : void 0;
  if (!v || !isJsonObject(rec)) return [];
  const v2 = isRecordV2Shaped(rec);
  if (v2 && !isVerificationRecord(rec)) return [];
  const top = Object.keys(v);
  const keys = [...v2 ? TOOL_KEYS.filter((k) => top.includes(k) && rec[k] !== void 0) : [], ...HAND_VERDICT_KEYS.filter((k) => top.includes(k))];
  return keys.length ? [`verification.${keys.join(", verification.")} ${keys.length > 1 ? "are" : "is"} ignored \u2014 verification.recorded is the record (${scriptCmd("verify-screen")} --compare --record-plan writes it); remove ` + (keys.length > 1 ? "them" : "it") + " from the top level: a residual goes in deviations[] (with the why), anything else in notes"] : [];
}
var A11Y = /\b(a11y|axe|accessib)/i;
function contradictions(plan, f, located, recorded) {
  const v = plan.verification;
  if (!v || typeof v !== "object") return [];
  const out = [];
  const notChecked = v.coverage && Array.isArray(v.coverage.notChecked) ? v.coverage.notChecked : [];
  const what = (e) => String(e && typeof e === "object" ? e.what || "" : e || "");
  const rendered = v.coverage && Array.isArray(v.coverage.rendered) ? v.coverage.rendered.map((x) => String(x).trim().toLowerCase()) : [];
  if (f.a11y && typeof f.a11y === "object" && f.a11y.violations !== void 0) {
    const nc = notChecked.find((e) => A11Y.test(what(e)));
    if (nc) out.push(`verification contradicts itself: \`${f.a11yAt === "verification" ? "" : "recorded."}a11y\` records ${JSON.stringify(f.a11y.violations)} violation(s) from ${JSON.stringify(f.a11y.tool || "an a11y scan")}, while \`coverage.notChecked\` says "${what(nc)}" was not checked${typeof nc === "object" && nc.why ? ` (${nc.why})` : ""} \u2014 keep the one that is true`);
  }
  for (const e of notChecked) if (rendered.includes(what(e).trim().toLowerCase())) out.push(`verification contradicts itself: "${what(e)}" is listed both in coverage.rendered and in coverage.notChecked`);
  const rec = v.recorded;
  for (const r of located) {
    const recordedHere = r.rel === recorded;
    if (!recordedHere && Array.isArray(f.deltas) && !f.deltas.length && Array.isArray(r.deltas) && r.deltas.length)
      out.push(`${f.at}.deltas is [] but ${r.rel} lists ${r.deltas.length} delta(s) \u2014 ` + (f.at === "verification.recorded" ? `the record is of another report; if ${r.rel} is this build's, record it (${scriptCmd("verify-screen")} --compare --record-plan)` : "copy them (or the ones you judged real, with why) into the plan"));
    if (rec !== void 0) continue;
    for (const k of ["verifyScreenVerdict", "verdict"]) {
      const claimed = v[k];
      const s = claimed && typeof claimed === "object" ? claimed.verdict : claimed;
      if (typeof s === "string" && /pass/i.test(s) && !isPassingVerdict(r.verdict))
        out.push(`verification.${k} says ${JSON.stringify(s)} but ${r.rel} says verdict ${JSON.stringify(r.verdict)} \u2014 the report is the verdict; the plan cannot overrule it`);
      else if (typeof s === "string" && /^\s*pass\s*$/i.test(s) && r.verdict === "pass-with-deviations")
        out.push(`verification.${k} says "pass" but ${r.rel} says "pass-with-deviations" \u2014 say the accepted deviations, not a plain pass`);
    }
  }
  return out;
}
function a11yReportOf(named, located, own, recorded, ctx) {
  if (named === void 0 || !named.trim()) return { ref: own };
  const want = slash(named.trim());
  const rels = /* @__PURE__ */ new Set([asJson(want.replace(/^\.\//, "")), recordedRel(named, ctx.cwd) ?? ""]);
  if (ctx.planFile !== void 0) rels.add(asJson(slash(path9.relative(ctx.cwd, path9.resolve(path9.dirname(path9.resolve(ctx.cwd, ctx.planFile)), named.trim())))));
  const exact = located.find((r) => rels.has(r.rel));
  if (exact) return { ref: exact };
  const base = asJson(path9.posix.basename(want));
  const byBase = located.filter((r) => path9.posix.basename(r.rel) === base);
  if (byBase.length) return { ref: byBase.length === 1 ? byBase[0] ?? null : ownAmong(byBase, recorded) };
  return { ref: null, missing: want };
}
function behaviourWarnings(f, located, own, recorded, ctx) {
  const out = [];
  const a11y = f.a11y;
  const copied = a11y && typeof a11y === "object" ? a11y.violations : void 0;
  const target = a11yReportOf(a11y && typeof a11y === "object" && typeof a11y.report === "string" ? a11y.report : void 0, located, own, recorded, ctx);
  if (copied !== void 0 && target.missing !== void 0 && located.some((r3) => r3.behaviour && r3.behaviour.ran))
    out.push(`${f.a11yAt}.a11y.report names ${target.missing}, which is not a verify report found for this plan in design/verify/ \u2014 the a11y count was not checked against it`);
  const r = target.ref ?? own;
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const failWarning = (ref2, fail, failed) => {
    const ids = [...new Set(failed)];
    return `${ref2.rel}: behaviour/a11y \u2014 ${n(fail, "failure", "failures")} (${ids.slice(0, 6).join(", ")}${ids.length > 6 ? `, +${ids.length - 6} more` : ""}) \u2014 not the fidelity verdict, but a measurable accessibility failure is never waived: fix it or raise a designer question`;
  };
  const otherFails = located.filter((x) => x !== r).flatMap((x) => x.behaviour && x.behaviour.ran && x.behaviour.fail > 0 ? [failWarning(x, x.behaviour.fail, x.behaviour.failed)] : []);
  const b = r ? r.behaviour : null;
  if (!r || !b) return [...out, ...otherFails];
  if (!b.ran) {
    if (b.why !== "--behaviour off" && !r.shippedProbe) return out;
    out.push(b.why === "--behaviour off" ? `${r.rel}: behaviour/a11y checks were not run (--behaviour off) \u2014 a switch for the probe's own tests only; re-run the probe without it before claiming accessibility` : `${r.rel}: behaviour/a11y checks did not run (${b.why || "no reason recorded"}) \u2014 re-run the shipped probe, or say in the report that accessibility was not checked`);
    return [...out, ...otherFails];
  }
  if (b.fail > 0) out.push(failWarning(r, b.fail, b.failed));
  if (copied !== void 0 && target.missing === void 0 && copied !== b.fail)
    out.push(`${f.a11yAt}.a11y records ${JSON.stringify(copied)} ${copied === 1 ? "violation" : "violations"} but ${r.rel} behaviour has ${n(b.fail, "failure", "failures")} \u2014 ` + (f.a11yAt === "verification.recorded" ? "re-run --compare --record-plan against that report" : "copy report.behaviour.summary"));
  return [...out, ...otherFails];
}

// design-to-code/content-hash.ts
import fs11 from "node:fs";
import path10 from "node:path";
function stripPullTimes(v, parentKey) {
  if (isUnknownArray(v)) return v.map((x) => stripPullTimes(x, parentKey));
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "exportedAt") continue;
    if (k === "at" && parentKey === "_slices") continue;
    out[k] = stripPullTimes(x, k);
  }
  return out;
}
function exportContentSha256(docs) {
  const list = isUnknownArray(docs) ? docs : [docs];
  return sha256Hex(JSON.stringify(list.map((d) => stripPullTimes(d))));
}
function fileHashes(files, cwd, cached) {
  const out = {};
  for (const rel of isUnknownArray(files) ? files.map(String) : []) {
    try {
      out[rel] = sha256Hex(cached?.(rel) ?? fs11.readFileSync(path10.join(cwd, rel))).slice(0, 16);
    } catch {
      out[rel] = null;
    }
  }
  return out;
}
var RESOLVE_EXT = ["tsx", "ts", "jsx", "js"];
var isFile = (abs) => {
  try {
    return fs11.statSync(abs).isFile();
  } catch {
    return false;
  }
};
function mappedModulePath(raw, cwd) {
  if (typeof raw !== "string") return null;
  const s = (raw.split("#")[0] ?? "").trim().split("\\").join("/");
  if (!s || s.startsWith("/") || /^[A-Za-z]:/.test(s) || /^[@~]/.test(s) || s.includes(":")) return null;
  const rel = path10.posix.normalize(s).replace(/\/+$/, "");
  if (rel === ".." || rel.startsWith("../") || rel === "." || !rel) return null;
  const dotted = /\.[A-Za-z0-9]+$/.test(path10.posix.basename(rel));
  if (cwd === void 0) return dotted ? rel : null;
  if (dotted && isFile(path10.join(cwd, rel))) return rel;
  const tries = [...RESOLVE_EXT.map((e) => `${rel}.${e}`), ...RESOLVE_EXT.map((e) => `${rel}/index.${e}`)];
  return tries.find((t) => isFile(path10.join(cwd, t))) ?? (dotted ? rel : null);
}
function mapModules(plan) {
  const out = [];
  if (isRecord(plan.anchors)) {
    for (const a of Object.values(plan.anchors)) if (isRecord(a)) out.push(a.mapModule);
  }
  if (isUnknownArray(plan.components)) {
    for (const c of plan.components) if (isRecord(c)) out.push(c.mapModule);
  }
  return out;
}
function planCodeFiles(plan, cwd) {
  const listed4 = isUnknownArray(plan.files) ? plan.files.map(String) : [];
  const seen = new Set(listed4.map((f) => path10.posix.normalize(f.trim().split("\\").join("/"))));
  const extra = /* @__PURE__ */ new Set();
  for (const m of mapModules(plan)) {
    const rel = mappedModulePath(m, cwd);
    if (rel !== null && !seen.has(rel)) extra.add(rel);
  }
  return [...listed4, ...[...extra].sort()];
}
function planCodeSkipped(plan, cwd) {
  const out = /* @__PURE__ */ new Set();
  for (const m of mapModules(plan)) {
    if (typeof m !== "string" || !m.trim()) continue;
    const rel = mappedModulePath(m, cwd);
    if (rel === null || !isFile(path10.join(cwd, rel))) out.add(m.trim());
  }
  return [...out].sort();
}
function planCodeSkippedNote(plan, cwd) {
  const s = planCodeSkipped(plan, cwd);
  return s.length ? `mapModule path(s) not hashed with this plan's code: ${s.slice(0, 6).join(", ")}${s.length > 6 ? `, +${s.length - 6} more` : ""} \u2014 not a file under the project (an \`@/\`/\`~/\` alias, a package, a path outside the project, or a path that names no file even with .tsx/.ts/.jsx/.js or /index added), so an edit to it does not reopen the plan; for code this project owns write the project-relative file path` : null;
}
function planHash(plan) {
  const copy = { ...plan || {} };
  delete copy.status;
  delete copy.waivers;
  delete copy.descopes;
  delete copy.verification;
  return sha256Hex(JSON.stringify(copy)).slice(0, 16);
}
function legacyPlanHash(plan) {
  const copy = structuredClone({ ...plan || {} });
  delete copy.status;
  delete copy.waivers;
  delete copy.descopes;
  if (isRecord(copy.verification)) {
    const v = { ...copy.verification };
    delete v.hook;
    if (Object.keys(v).length) copy.verification = v;
    else delete copy.verification;
  }
  return sha256Hex(JSON.stringify(copy)).slice(0, 16);
}
function hookHashOf(hook, plan) {
  const h = hook && typeof hook.planHash === "string" ? hook.planHash : null;
  if (h === null) return null;
  if (h === planHash(plan)) return "current";
  return h === legacyPlanHash(plan) ? "legacy" : null;
}
var SVG_GEOMETRY = {
  path: ["d"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  polygon: ["points"],
  polyline: ["points"]
};
var attrOf = (tag, name) => new RegExp(`(?<![\\w:-])${name}\\s*=\\s*(["'])(.*?)\\1`, "s").exec(tag)?.[2] ?? null;
function svgGeometry(svg) {
  const drawn = svg.replace(/<(defs|clipPath|mask|symbol|pattern)\b[\s\S]*?<\/\1\s*>/gi, "");
  if (/<use\b/i.test(drawn)) return null;
  const tokens = [];
  for (const [tag = "", name = ""] of drawn.matchAll(/<(g|path|rect|circle|ellipse|line|polygon|polyline)\b[^>]*>/gi)) {
    const kind = name.toLowerCase();
    if (kind === "g" && attrOf(tag, "transform") === null) continue;
    tokens.push(`${kind} ${[...SVG_GEOMETRY[kind] ?? [], "stroke-width", "transform"].map((a) => (attrOf(tag, a) ?? "").replace(/\s+/g, " ").trim()).join("|")}`);
  }
  for (const [tag = ""] of svg.matchAll(/<image\b[^>]*>/gi)) tokens.push(`image ${attrOf(tag, "href") ?? attrOf(tag, "xlink:href") ?? ""}`);
  return tokens.some((t) => !t.startsWith("g ")) ? tokens.join("\n") : null;
}
var identityOfDrawing = (geometry) => geometry === null ? null : `s:${sha256Hex(geometry).slice(0, 16)}`;
function assetGeometry(content) {
  const head = Buffer.from(content.subarray(0, 4096)).toString("utf8").trimStart();
  return head.startsWith("<") && /<svg[\s>]/i.test(head) ? svgGeometry(Buffer.from(content).toString("utf8")) : null;
}
function assetIdentity(content) {
  const head = Buffer.from(content.subarray(0, 4096)).toString("utf8").trimStart();
  if (head.startsWith("<") && /<svg[\s>]/i.test(head)) return identityOfDrawing(assetGeometry(content));
  return content.length ? `b:${sha256Hex(content).slice(0, 16)}` : null;
}

// design-to-code/plan-record.ts
var slash2 = (p) => p.split(path11.sep).join("/").split("\\").join("/");
var formatPlan = formatJsonLike;
var updatePlan = (file, fn, opts = {}) => updateJsonLike(file, fn, { lockFile: planLockFile(file), lockRefused: (e) => planLockRefused(file, e), ...opts });
var reportFileText = (report) => JSON.stringify(report, null, 2) + "\n";
function parsePlanText(raw, file) {
  const parsed = JSON.parse(raw.charCodeAt(0) === 65279 ? raw.slice(1) : raw);
  const pp = parsePlan(parsed);
  if (!("plan" in pp)) throw new Error(`${file} ${pp.error}`);
  return pp.plan;
}
var TOOL_KEYS2 = ["mode", "reason", "renderer", "artifacts", "deltas", "a11y"];
function recordFacts(report, reportAt) {
  const count2 = (x) => typeof x === "number" && Number.isFinite(x) ? x : 0;
  const text = (x) => typeof x === "string" && x ? x : void 0;
  const s = report.summary;
  const all = Array.isArray(report.deltas) ? report.deltas : [];
  const b = report.behaviour;
  const notMeasured = report.coverage && typeof report.coverage.nodesNotMeasured === "number" ? report.coverage.nodesNotMeasured : Array.isArray(report.notMeasured) ? report.notMeasured.length : 0;
  const counts = {
    high: count2(s && s.high),
    medium: count2(s && s.medium),
    low: count2(s && s.low),
    accepted: s && typeof s.accepted === "number" ? count2(s.accepted) : all.filter((d) => d.accepted).length,
    notMeasured: count2(notMeasured),
    inferred: s && typeof s.inferred === "number" ? count2(s.inferred) : Array.isArray(report.inferred) ? report.inferred.length : 0
  };
  const deltas = [];
  for (const d of all) {
    if (d.accepted || typeof d.nodeId !== "string" || typeof d.field !== "string") continue;
    const severity = d.severity === "high" ? "high" : d.severity === "medium" ? "medium" : null;
    if (severity) deltas.push({ nodeId: d.nodeId, field: d.field, severity, ...ifDefined("expected", d.expected), ...ifDefined("actual", d.actual) });
  }
  const staticOnly = report.mode === "static-only";
  const ran = !!b && b.ran === true;
  const tool = b && b.axe && "version" in b.axe && typeof b.axe.version === "string" ? `axe-core ${b.axe.version}` : "verify-probe behaviour checks";
  return {
    verdict: typeof report.verdict === "string" ? report.verdict : "",
    headline: typeof report.headline === "string" ? report.headline : "",
    ...ifDefined("behaviourHeadline", text(b && b.headline)),
    counts,
    mode: staticOnly ? "static-only" : "rendered",
    ...staticOnly ? ifDefined("reason", text(report.reason)) : ifDefined("renderer", text(report.renderer)),
    deltas,
    ...ran && b ? { a11y: { tool, violations: count2(b.summary && b.summary.fail), warnings: count2(b.summary && b.summary.warn), report: reportAt } } : {}
  };
}
function recordPlan(planFile, report, reportRel, opts = {}) {
  const cwd = opts.cwd ?? process.cwd();
  const abs = path11.resolve(cwd, planFile);
  let notes = [];
  const written = updatePlan(abs, (raw) => {
    notes = [];
    if (raw === null) throw new Error(`${planFile} does not exist`);
    const plan = parsePlanText(raw, planFile);
    const inside2 = (r) => !(r === ".." || r.startsWith("../") || path11.isAbsolute(r) || /^[A-Za-z]:/.test(r));
    const realOf = (p) => {
      try {
        return fs12.realpathSync(p);
      } catch {
        return p;
      }
    };
    const rel = (p) => {
      const lex = slash2(path11.relative(cwd, path11.resolve(cwd, p)));
      if (inside2(lex)) return lex;
      const real = slash2(path11.relative(realOf(cwd), realOf(path11.resolve(cwd, p))));
      return inside2(real) ? real : null;
    };
    const reportAt = rel(reportRel);
    if (reportAt === null) throw new Error(`the report ${slash2(reportRel)} is outside the project (${slash2(cwd)}) \u2014 the plan records project-relative paths only; write the report inside the project (--out design/verify)`);
    const exists3 = (p) => {
      try {
        return fs12.statSync(path11.resolve(cwd, p)).isFile();
      } catch {
        return false;
      }
    };
    const artifacts = [];
    const outside = [];
    const addArtifact = (p) => {
      if (!p || !exists3(p)) return;
      const r = rel(p);
      if (r === null) {
        if (!outside.includes(slash2(p))) outside.push(slash2(p));
      } else if (!artifacts.includes(r)) artifacts.push(r);
    };
    addArtifact(reportAt);
    addArtifact(siblingFile(reportAt, "report", "reportMd"));
    for (const a of report.artifacts) {
      if (typeof a === "string") addArtifact(a);
      else if (a && typeof a.path === "string" && !("exists" in a && a.exists === false)) addArtifact(a.path);
    }
    if (outside.length) notes.push(`${outside.length} artifact(s) outside the project not recorded in verification.recorded.artifacts (project-relative paths only): ${outside.join(", ")}`);
    const text = reportFileText(report);
    const reportSha256 = sha256Hex(text);
    let onDisk = null;
    try {
      onDisk = fs12.readFileSync(path11.resolve(cwd, reportAt));
    } catch {
    }
    if (onDisk === null) notes.push(`${reportAt} is not on disk \u2014 recorded the sha256 of the report as --compare writes it`);
    else if (sha256Hex(onDisk) !== reportSha256) notes.push(`${reportAt} on disk is not the report this run wrote (another --compare rewrote it?) \u2014 recorded this run's report; verify-build warns that the plan records an older run until --compare --record-plan runs again`);
    const b = report.behaviour;
    const asWritten = JSON.parse(text);
    const facts = recordFacts(isVerifyReport(asWritten) ? asWritten : report, reportAt);
    const recorded = {
      schema: PLAN_VERIFICATION_RECORD_SCHEMA,
      by: "verify-screen --record-plan",
      at: opts.now ?? (/* @__PURE__ */ new Date()).toISOString(),
      report: reportAt,
      reportSha256,
      verdict: facts.verdict,
      headline: facts.headline,
      ...ifDefined("behaviourHeadline", facts.behaviourHeadline),
      counts: facts.counts,
      mode: facts.mode,
      ...ifDefined("reason", facts.reason),
      ...ifDefined("renderer", facts.renderer),
      artifacts,
      deltas: facts.deltas,
      ...ifDefined("a11y", facts.a11y)
    };
    const v = plan.verification ?? {};
    const hook = v.hook;
    if (hook && hookHashOf(hook, plan) === "legacy") {
      hook.planHash = planHash(plan);
      notes.push("the hook's record held an older plan hash that also covered verification \u2014 re-stamped with the current one, so this record does not reopen the plan");
    }
    const prev = v.recorded;
    const before = verificationFacts(v);
    if (isJsonObject(prev) && typeof prev.at === "string" && canonical({ ...prev, at: "" }) === canonical({ ...recorded, at: "" })) recorded.at = prev.at;
    const foreign = isJsonObject(prev) ? Object.keys(prev).filter((k) => !RECORD_KEYS.includes(k)) : [];
    if (foreign.length) notes.push(`verification.recorded held ${foreign.map((k) => `\`${k}\``).join(", ")}, which --record-plan does not write \u2014 dropped (the block is the tool's): put a residual in deviations[] (with the why), anything else in notes`);
    if (!b.ran && before.a11y !== void 0) notes.push(`behaviour/a11y checks did not run (${b.why || "no reason recorded"}) \u2014 this record has no a11y`);
    const present = TOOL_KEYS2.filter((k) => v[k] !== void 0);
    const replaced = present.filter((k) => recorded[k] !== void 0);
    const stale = present.filter((k) => recorded[k] === void 0 && k === (recorded.mode === "static-only" ? "renderer" : "reason"));
    const kept = present.filter((k) => !replaced.includes(k) && !stale.includes(k));
    for (const k of [...replaced, ...stale]) delete v[k];
    const list = (ks) => ks.map((k) => `verification.${k}`).join(", ");
    if (replaced.length || stale.length) notes.push([
      ...replaced.length ? [`${list(replaced)}: the record's ${replaced.length > 1 ? "keys are" : "key is"} kept in verification.recorded now (written from this report) \u2014 the top-level ${replaced.length > 1 ? "ones are" : "one is"} removed`] : [],
      ...stale.length ? [`${list(stale)} removed: ${recorded.mode === "static-only" ? "this report is static-only, so no renderer is claimed" : 'this report was rendered, so the "why no render" no longer holds'}`] : [],
      ...kept.length ? [`${list(kept)} ${kept.length > 1 ? "stay" : "stays"} at the top level: this report gives none, so ${kept.length > 1 ? "they are" : "it is"} still read from there`] : []
    ].join("; ") + "; coverage and notes stay yours, and a residual goes in deviations[] (with the why)");
    v.recorded = recorded;
    plan.verification = v;
    return plan;
  });
  return { written, notes };
}
var COUNT_KEYS = ["high", "medium", "low", "accepted", "notMeasured", "inferred"];
var RECORD_FACT_KEYS = ["verdict", "headline", "behaviourHeadline", "mode", "reason", "renderer", "deltas", "a11y"];
function recordedV1Edits(rec, cwd) {
  const report = reportRecordNames(rec.report, rec.reportSha256, cwd);
  if (!report || typeof rec.report !== "string") return [];
  const said = recordFacts(report, recordedRel(rec.report, cwd) ?? rec.report);
  const edited = [];
  for (const k of ["verdict", "headline", "behaviourHeadline"]) if (rec[k] === void 0 !== (said[k] === void 0) || canonical(rec[k]) !== canonical(said[k])) edited.push(k);
  const counts = rec.counts;
  if (!isJsonObject(counts)) edited.push("counts");
  else for (const k of COUNT_KEYS) if (counts[k] !== said.counts[k]) edited.push(`counts.${k}`);
  return edited.map((k) => ({
    fact: `verification.recorded.${k} is not what the report its reportSha256 names says (a hand edit, or an older record of a report another --compare rewrote)`,
    advice: "re-run verify-screen --compare --record-plan (it rewrites the block in the current format), or restore the block; residuals go in deviations[]"
  }));
}
function recordedEdits(plan, cwd) {
  return recordedEditFacts(plan, cwd).map((e) => `${e.fact} \u2014 ${e.advice}`);
}
function recordedEditFacts(plan, cwd) {
  const rec = plan.verification && typeof plan.verification === "object" ? plan.verification.recorded : void 0;
  if (!isJsonObject(rec)) return [];
  const added = recordV1HandKeys(rec);
  if (added.length) {
    const named = added.map((k) => `\`${k}\``).join(", ");
    const them = added.length > 1 ? "them" : "it";
    if (!Object.keys(rec).some((k) => RECORD_V1_KEYS.includes(k)))
      return [{
        fact: `verification.recorded holds only ${named}, which no record writes`,
        advice: `remove ${them}, or re-run verify-screen --compare --record-plan (it writes the block); residuals go in deviations[], anything else in notes`
      }];
    return [{
      fact: `verification.recorded is a record in the first format (no schema) with ${named} added by hand, which verify-screen --compare --record-plan never writes`,
      advice: `remove ${them}, or re-run verify-screen --compare --record-plan (it rewrites the block in the current format and drops ${them}); residuals go in deviations[], anything else in notes`
    }];
  }
  if (!isRecordV2Shaped(rec)) return recordedV1Edits(rec, cwd);
  const all = recordProblems(rec);
  const lacks = rec.schema === void 0 ? all.filter((k) => RECORD_KEYS.includes(k) && rec[k] === void 0) : [];
  const edited = all.filter((k) => !lacks.includes(k));
  if (!edited.length && isVerificationRecord(rec)) {
    const report = reportRecordNames(rec.report, rec.reportSha256, cwd);
    if (report) {
      const said = recordFacts(report, recordedRel(rec.report, cwd) ?? rec.report);
      const a = rec.a11y;
      const held = a && typeof a.report === "string" ? { ...rec, a11y: { ...a, report: recordedRel(a.report, cwd) ?? a.report } } : rec;
      for (const k of RECORD_FACT_KEYS) if (held[k] === void 0 !== (said[k] === void 0) || canonical(held[k]) !== canonical(said[k])) edited.push(k);
      for (const k of COUNT_KEYS) if (rec.counts[k] !== said.counts[k]) edited.push(`counts.${k}`);
    }
  }
  const advice = "re-run verify-screen --compare --record-plan (or restore the block); residuals go in deviations[]";
  const out = edited.map((k) => ({ fact: `verification.recorded.${k} is tool-owned and was edited`, advice }));
  if (lacks.length) {
    const held = recordV2OnlyKeys(rec).map((k) => `\`${k}\``).join(", ");
    out.push({ fact: `verification.recorded has no schema but holds ${held}, which only a @2 record writes; it lacks ${lacks.map((k) => `\`${k}\``).join(", ")}`, advice });
  }
  return out;
}

// design-to-code/catalog-input.ts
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

// bridge/src/hex-color.ts
var HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
var HEX_COLOR_HINT = "a hex colour like #1A2B3C (#rgb, #rgba, #rrggbb or #rrggbbaa)";
function parseHexColor(value) {
  if (typeof value !== "string" || !HEX_COLOR_RE.test(value)) return null;
  let h = value.slice(1);
  if (h.length <= 4) h = h.split("").map((c2) => c2 + c2).join("");
  const chan = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
  const c = { r: chan(0), g: chan(2), b: chan(4) };
  if (h.length === 8) c.a = chan(6);
  return c;
}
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
  const unit2 = DEGREES.find(([u]) => x?.endsWith(u));
  return x !== void 0 && unit2 ? Number(x.slice(0, -unit2[0].length)) * unit2[1] : comp(x, 1);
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
function compositeOver(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1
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
function oneStepColour(a, b) {
  const HEX8 = /^#[0-9a-f]{8}$/;
  if (typeof a !== "string" || typeof b !== "string" || a === b || !HEX8.test(a) || !HEX8.test(b)) return false;
  if (a.endsWith("00") !== b.endsWith("00")) return false;
  return [1, 3, 5, 7].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1);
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
  const NUMBER2 = /^\d+(?:\.\d+)?$/;
  if (NUMBER2.test(s)) return Number(s);
  const upright = s.replace(/\b(?:italic|oblique)\b/gi, "").trim();
  if (NUMBER2.test(upright) && Number(upright) >= 100 && Number(upright) <= 1e3) return Number(upright);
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
function lineHeightPx(lh, fontSize) {
  if (lh == null) return null;
  if (typeof lh === "number") return lh;
  const size2 = typeof fontSize === "number" ? fontSize : typeof fontSize === "string" ? Number(fontSize) : NaN;
  const of = (factor) => Number.isFinite(size2) && size2 > 0 && Number.isFinite(factor) ? r2(factor * size2) : null;
  if (typeof lh === "string") {
    const s = lh.trim().toLowerCase();
    if (s === "normal") return null;
    const n = parseFloat(s);
    if (Number.isNaN(n)) return null;
    if (s.endsWith("%")) return of(n / 100);
    if (s.endsWith("px")) return n;
    return of(n);
  }
  if (typeof lh === "object") {
    const unit2 = String(lh.unit ?? "px").toLowerCase();
    if (unit2 === "percent" || unit2 === "%") return typeof lh.value === "number" ? of(lh.value / 100) : null;
    if (unit2 === "auto") return null;
    if (unit2 === "px" || unit2 === "pixels") return typeof lh.value === "number" ? lh.value : null;
    return null;
  }
  return null;
}
var EXPECTATION_SCHEMA = "designtwin/verify-expectation@2";
var REPORT_SCHEMA = "designtwin/verify-report@2";
var num = (v) => typeof v === "number" && Number.isFinite(v);
var r2 = (v) => Math.round(v * 100) / 100;
var PX_RE = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?(?:px)?\s*$/i;
function cssPx(v) {
  if (num(v)) return v;
  if (typeof v !== "string" || !PX_RE.test(v)) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}
function fourSides(v) {
  const parts = num(v) ? [v] : Array.isArray(v) ? v : typeof v === "string" ? v.trim().split(/\s+/) : [];
  const p = parts.map(cssPx);
  if (p.length < 1 || p.length > 4 || p.some((x) => x === null)) return null;
  const [p0, p1 = p0, p2 = p0, p3 = p1] = p.filter((x) => x !== null);
  return p0 === void 0 || p1 === void 0 || p2 === void 0 || p3 === void 0 ? null : [p0, p1, p2, p3];
}
var PAD_SIDES = ["top", "right", "bottom", "left"];
var TEXT_BOX_HEIGHT = "text box height";
var scaleText = (n) => `${Math.round(n * 1e4) / 1e4}x`;
var RULES = [
  "drawnState",
  // a colour of a layer the designer drew in a state, measured at rest
  "revealed",
  // the opacity of any layer inside a drawn state, measured at rest (hover-revealed content reads 0)
  "tableRow",
  // padding on a <tr>: it lives on the cells
  "leaf",
  // a FRAME/INSTANCE id spread onto a leaf <input>/<img>/<svg> inside the element that implements it
  "inline",
  // a FRAME/INSTANCE id on an inline element, whose box is its text's
  "rowTag",
  // a radius on a table row or row group, which draws none
  "textDiffers",
  // a TEXT's x/width while its copy differs
  "textBoxAbsent",
  // a TEXT's x/width without a textBox
  "textOnContainer",
  // a TEXT's box read off a container element
  "boxOnContainer",
  // a TEXT's box width read off a container element
  "textHeight",
  // a TEXT's height from a Range — the font's content area, not the line box (skipped, not listed)
  "tableGap"
  // a gap on a <table>, which spaces rows with border-spacing
];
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
var CHECK_ORDER = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "color",
  "backgroundColor",
  "fill",
  "placeholderColor",
  "borderColor",
  "borderWidth",
  "borderRadius",
  "gap",
  "width",
  "height",
  "x",
  "y",
  "opacity",
  "boxWidth",
  "radiusCorners",
  "borderWidths",
  "padding",
  "placeholderText",
  "text",
  "assetIdentity"
];
var SHAPES = PROPERTIES.flatMap((p) => p.shapes.map((s) => ({ p, s })));
var labelsOf = (s) => s.parts ? s.parts.map((x) => `${s.label} (${x})`) : [s.label];
var toleranceOf = (label) => SHAPES.find(({ s }) => labelsOf(s).includes(label))?.s.tol;
var ARROW = "arrow";
var HANDLE = "resize handle";
var WORDS = "words";
var ALIGNED = "aligned";
var wrappersOf = (e) => (Array.isArray(e.wrappers) ? e.wrappers : []).filter((w) => isJsonObject(w) && typeof w.nodeId === "string" && Array.isArray(w.ancestorIds));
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
var measuredKeysDoc = () => ({
  "nodes[].nodeId": "the Figma node id the measurement is FOR (from data-dt-node, or matched by text/position)",
  // GENERATED from STYLE_KEYS, so the list a probe is told to send cannot drift from the list compared (`fill` must be in it)
  "nodes[].styles": `computed values, EVERY key on every node \u2014 lengths as px numbers (a "20px" string is read as 20; %, other units and keywords are not) \u2014 (null when it cannot be read, with the reason under unmeasured): ${STYLE_KEYS.map((k) => k + (STYLE_KEY_SHAPE[k] ? ` (${STYLE_KEY_SHAPE[k]})` : "")).join(" ")}`,
  "nodes[].unmeasured": "{<styles key>: why} for every styles key reported null \u2014 a null is listed as not measured, never as checked",
  "nodes[].styles.fill": "an SVG's paint: getComputedStyle(<path|rect|circle>).fill \u2014 never background-color",
  "nodes[].styles.textBox": "{x,w} of a Range over a TEXT node's characters, frame-relative \u2014 required for every TEXT node: its x/width are never read off the element's box; optional ink {x,w}: the same for the glyphs' ink; optional unwrapped: true when x is where the letters of its indented lines start and the page draws each on one line, the spaces before it too",
  "nodes[].styles.display": "getComputedStyle(el).display \u2014 a FRAME/INSTANCE id on an inline element measures its text's box, not a frame's",
  "nodes[].styles.strokeFrom / strokeAlign": "where borderWidth/borderColor were read: border, or a ring (box-shadow spread / outline) and its side (inside | outside)",
  "nodes[].styles.gapVisual": "the rendered distance between consecutive children \u2014 required for a <table> (border-spacing, not gap)",
  "nodes[].styles.placeholderText / placeholderColor": "el.placeholder / the ::placeholder colour (getComputedStyle(el,'::placeholder').color or the stylesheet rule)",
  "nodes[].styles.tag": "the element's tagName, lower-case",
  "nodes[].styles.textTransform": "getComputedStyle(el).textTransform of a TEXT node's element (inherited) \u2014 optional; with it the build's RENDERED string is compared with the design's (spec textCase)",
  "nodes[].styles.paintedBy": "{backgroundColor, via: ancestor|child, tag, depth} \u2014 optional: when the element's own background is transparent, the nearest containing ancestor (or same-box child) that paints it",
  "nodes[].states.<hover|pressed|focus>": "the same styles, measured with the OWNER in that state (the spec's drawnStateFrom, else the node itself; focus lands on the owner or its first focusable descendant, as :focus-within) \u2014 required for a node whose spec has drawnState; beside styles, never inside it; a state on a node whose spec has no drawnState is not compared (listed under Inferred, not designed)",
  "inferred[]": "{nodeId?, state, built, why?} \u2014 something the build does that the design never drew (an error message, an empty list, an open state): listed under Inferred, not designed; never graded",
  "interactions[]": "{nodeId, trigger, ok: true|false|null, selector, selectorCount, detail} \u2014 `ok:true` needs the selector you drove and how many elements it matched (>=1); ok:null = not probed",
  "components[]": "{setName|nodeId, present: true|false} \u2014 present:false is an explicit claim of absence",
  "notMeasured[]": "{nodeId, why} for every spec the probe could not find \u2014 the one top-level key for it (not notFound/notFoundInDom); other unknown top-level keys are listed in the report",
  "expectationSha256": "sha256 of the .expected.json you measured against"
});
var pctText = (n) => n > 0 && n < 0.05 ? "<0.1" : (Math.round(n * 10) / 10).toFixed(1);
function emulationOf(flags, recorded = {}) {
  const dark = flags["color-scheme"] === void 0 ? recorded.colorScheme === "dark" : flags["color-scheme"] === "dark";
  const mobile = flags.mobile ? true : flags["no-mobile"] ? false : recorded.mobile === true;
  return { ...dark ? { colorScheme: "dark" } : {}, ...mobile ? { mobile: true } : {} };
}
var schemeProblem = (v) => v === void 0 || v === "light" || v === "dark" ? null : `--color-scheme must be light or dark, got '${v}'`;
var sameEmulation = (a, b) => a?.colorScheme === b?.colorScheme && a?.mobile === b?.mobile;
var isEmulated = (e) => !sameEmulation(e, {});
var emulationText = (e) => [...e?.colorScheme === "dark" ? ["dark mode"] : [], ...e?.mobile ? ["touch"] : []].join(", ") || "light mode, mouse";
var fmt = (v) => Array.isArray(v) ? v.join("/") : String(v);

// design-to-code/owner-decisions.ts
function waiversHash(plan) {
  const waivers = Array.isArray(plan?.waivers) ? plan.waivers : [];
  const descopes = Array.isArray(plan?.descopes) ? plan.descopes : [];
  return sha256Hex(canonical({ descopes, waivers }));
}
function waiversChanged(recorded, plan) {
  return (recorded || waiversHash(null)) !== waiversHash(plan);
}
function whyNotWaivable(gaps, nodeId, field2) {
  const absent = gaps.componentsAbsent.find((c) => c.nodeIds.includes(nodeId));
  if (absent) return `component set '${absent.setName}' is reported ABSENT \u2014 a missing component is never waivable; build it`;
  if (gaps.interactionsFailed.some((i) => i.nodeId === nodeId)) return "a failed interaction is never waivable \u2014 fix it, or have the owner descope it (plan.descopes) if it is deliberately inert";
  if (gaps.notMeasured.some((n) => n.nodeId === nodeId)) return "the node was not measured \u2014 only a measured delta can be accepted; measure it (or fold it: plan anchor foldedInto) first";
  if (field2 !== void 0 && gaps.fieldsNotMeasured.some((g) => g.nodeId === nodeId && g.field === field2)) return "that value was not measured this round \u2014 only a measured delta can be accepted";
  return null;
}
var gapsOfReport = (rep) => ({
  notMeasured: rep.notMeasured || [],
  fieldsNotMeasured: rep.fieldsNotMeasured || [],
  componentsAbsent: rep.componentsAbsent || [],
  interactionsFailed: (rep.interactions || []).filter((i) => i.result === "fail")
});
function selectForAccept(rep, sel) {
  const integrity = rep.integrity;
  if (!Array.isArray(integrity)) return { error: "the report records no integrity[] \u2014 nothing says whether its run was verified; re-run --compare, then accept against the new report" };
  if (integrity.length) return { error: `the report's run is unverified (${integrity.join("; ")}) \u2014 nothing in it can be accepted; re-measure and --compare, then accept against the new report` };
  const deltas = Array.isArray(rep.deltas) ? rep.deltas : [];
  const picked = sel.group !== void 0 ? deltas.filter((d) => d.group === sel.group) : deltas.filter((d) => d.nodeId === sel.node && (sel.field === void 0 || d.field === sel.field));
  if (picked.length) return { deltas: picked };
  if (sel.group !== void 0) {
    const gs = [...new Set(deltas.map((d) => d.group).filter((g) => !!g))];
    return { error: `no delta in the report belongs to group '${sel.group}'${gs.length ? ` (groups: ${gs.join(", ")})` : " (the report has no groups)"}` };
  }
  const id = String(sel.node);
  const why = whyNotWaivable(gapsOfReport(rep), id, sel.field);
  if (why !== null) return { error: `${id}${sel.field !== void 0 ? ` (${sel.field})` : ""}: ${why}` };
  const fields = deltas.filter((d) => d.nodeId === id).map((d) => d.field);
  return { error: `no delta in the report for ${id}${sel.field !== void 0 ? ` field '${sel.field}'` : ""}${fields.length ? ` (its deltas: ${fields.join(", ")})` : ""}` };
}
function acceptInto(waivers, deltas, decision) {
  const { exportContentSha256: exportContentSha2562, reason, decidedBy, decidedAt, cause } = decision;
  const out = Array.isArray(waivers) ? [...waivers] : [];
  const wrote = [];
  for (const d of deltas) {
    const row = { nodeId: d.nodeId, field: d.field, designed: d.expected, built: d.actual, exportContentSha256: exportContentSha2562, reason, decidedBy, decidedAt, ...ifDefined("cause", cause) };
    const at = out.findIndex((w) => isJsonObject(w) && w.nodeId === d.nodeId && w.field === d.field);
    if (at >= 0) out[at] = row;
    else out.push(row);
    wrote.push({ delta: d, replaced: at >= 0 });
  }
  return { waivers: out, wrote };
}
var REEXPORTED = (what) => `design re-exported: the export content changed since ${what}`;
function descopeRound(rows, interactions, exportSha) {
  const notes = [], reopened = [], unused = [];
  const descopes = [];
  rows.forEach((d, i) => {
    if (isPlanDescope(d)) descopes.push(d);
    else notes.push(`plan descopes[${i}] is not ${isPlanDescope.expected}; ignored`);
  });
  const used = /* @__PURE__ */ new Set();
  const descoped = /* @__PURE__ */ new Map();
  for (const i of interactions) {
    const hits = descopes.filter((d) => d.nodeId === i.nodeId && d.trigger.toLowerCase() === i.trigger && (d.destinationId === void 0 || d.destinationId === i.destinationId));
    for (const d of hits) used.add(d);
    const live = hits.find((d) => d.exportContentSha256 === exportSha);
    if (live) descoped.set(i, live);
    else for (const d of hits) reopened.push({ nodeId: d.nodeId, field: `interaction (${d.trigger})`, why: REEXPORTED("it was descoped") });
  }
  for (const d of descopes) if (!used.has(d)) unused.push({ nodeId: d.nodeId, field: `interaction (${d.trigger})`, why: "no designed interaction with this node and trigger this round" });
  return { notes, reopened, unused, descopeOf: (i) => descoped.get(i) };
}
function waiverTolerance(label) {
  const own = toleranceOf(label);
  if (own !== void 0) return own;
  if (label === "placement") return TOLERANCE.position;
  if (label === "match (size)") return TOLERANCE.size;
  if (label === "overflowX") return TOLERANCE.position;
  return null;
}
var NUM_IN_TEXT = /-?\d+(?:\.\d+)?/g;
function sameWithin(a, b, tol) {
  const t = tol ?? 0;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= t + 1e-9;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => {
    const y = b[i];
    return y !== void 0 && sameWithin(x, y, tol);
  });
  if (typeof a === "string" && typeof b === "string") {
    if (tol == null) return a.trim() === b.trim();
    if (a.replace(NUM_IN_TEXT, "#") !== b.replace(NUM_IN_TEXT, "#")) return false;
    const na = a.match(NUM_IN_TEXT) || [], nb = b.match(NUM_IN_TEXT) || [];
    return na.length === nb.length && na.every((x, i) => Math.abs(Number(x) - Number(nb[i])) <= t + 1e-9);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}
function waiverRound(rows, round) {
  const { deltas, exportSha, gaps, inkWidthNodes } = round;
  const notes = [], reopened = [], unused = [];
  let applied = 0;
  rows.forEach((w, i) => {
    if (!isPlanWaiver(w)) {
      notes.push(`plan waivers[${i}] is not ${isPlanWaiver.expected}; ignored`);
      return;
    }
    const cands = deltas.filter((d2) => d2.nodeId === w.nodeId && d2.field === w.field && !d2.accepted);
    if (!cands.length) {
      const inkNow = w.field === "width" && (deltas.some((d2) => d2.nodeId === w.nodeId && d2.field === "width (text ink)") || inkWidthNodes.has(w.nodeId)) ? "this TEXT's width is compared as 'width (text ink)' \u2014 re-accept against the new report" : void 0;
      unused.push({ nodeId: w.nodeId, field: w.field, why: whyNotWaivable(gaps, w.nodeId, w.field) ?? inkNow ?? "no such delta this round \u2014 fixed? drop the waiver" });
      return;
    }
    if (!exportSha || w.exportContentSha256 !== exportSha) {
      reopened.push({ nodeId: w.nodeId, field: w.field, why: exportSha ? REEXPORTED("the waiver was accepted") : "the expectation records no export content hash \u2014 regenerate it with --expect" });
      return;
    }
    const tol = waiverTolerance(w.field);
    const d = cands.find((x) => sameWithin(w.designed, x.expected, tol) && sameWithin(w.built, x.actual, w.tolerance ?? tol));
    if (d) {
      d.accepted = { reason: w.reason, decidedBy: w.decidedBy, decidedAt: w.decidedAt, ...ifDefined("cause", w.cause) };
      applied++;
      return;
    }
    const c0 = cands.find((x) => sameWithin(w.designed, x.expected, tol));
    reopened.push({
      nodeId: w.nodeId,
      field: w.field,
      why: c0 ? `built value moved: was ${fmt(w.built)}, now ${fmt(c0.actual)}` : `designed value changed: was ${fmt(w.designed)}, now ${fmt(cands[0]?.expected)}`
    });
  });
  return { notes, reopened, unused, applied };
}

// design-to-code/plan-binding.ts
import path12 from "node:path";

// design-to-code/probe-steps.ts
var STEP_KINDS = ["click", "waitFor", "goto"];
var isStepKind = (k) => STEP_KINDS.includes(k);
var REFUSED = {
  fill: "a typed value may submit a form when the steps are replayed",
  type: "a typed value may submit a form when the steps are replayed",
  press: "a key press may submit a form when the steps are replayed",
  hover: "a hover is not a navigation (hover-revealed openers are revealed by the probe itself)",
  check: "a checked box is state, not navigation",
  select: "a selected option is state, not navigation"
};
function isSameOriginPath(v) {
  return v.startsWith("/") && !v.startsWith("//") && !/[\\\s\u0000-\u001f\u007f]/.test(v);
}
function parseSteps(x) {
  if (isJsonObject(x) && x.navigate === void 0) return { steps: [], noNavigate: true };
  const list = Array.isArray(x) ? x : isJsonObject(x) ? x.navigate : void 0;
  if (!Array.isArray(list)) {
    return { error: isJsonObject(x) ? "holds a `navigate` that is not a list \u2014 pass a JSON array of steps, or a plan with navigate: [...]" : "is not a list of steps (a JSON array, or a plan with navigate: [...])" };
  }
  const steps = [];
  for (const [i, raw] of list.entries()) {
    const at = `step ${i + 1}`;
    if (!isJsonObject(raw)) return { error: `${at} is not an object like {"click": "<selector>"}` };
    const keys = Object.keys(raw);
    const k = keys[0];
    if (keys.length !== 1 || k === void 0) return { error: `${at} has ${keys.length ? `${keys.length} keys (${keys.join(", ")})` : "no key"} \u2014 exactly one of ${STEP_KINDS.join(" / ")}` };
    const v = raw[k];
    if (!isStepKind(k)) {
      const lk = k.toLowerCase();
      const why = Object.hasOwn(REFUSED, k) ? REFUSED[k] : Object.hasOwn(REFUSED, lk) ? REFUSED[lk] : void 0;
      return { error: `${at} {${k}: \u2026} is not a step \u2014 the vocabulary is ${STEP_KINDS.join(" / ")} (navigation only)${why ? `: ${why}` : ""}` };
    }
    if (typeof v !== "string" || v.trim() === "") return { error: `${at} {${k}: \u2026} needs a non-empty string` };
    if (k === "goto" && !isSameOriginPath(v)) return { error: `${at} {goto: ${JSON.stringify(v)}} must be a same-origin path starting with "/" (e.g. "/orders?tab=open") \u2014 never "//" or "/\\", and no backslash, whitespace or control character` };
    steps.push(k === "click" ? { click: v } : k === "waitFor" ? { waitFor: v } : { goto: v });
  }
  return { steps };
}
function stepsSha256(steps) {
  return sha256Hex(canonical(steps));
}
function isPlanExpect(x) {
  return x === "dialog" || x === "url" || typeof x === "string" && x.startsWith("selector:") && x.length > "selector:".length;
}
function actionForExpect(expect) {
  return expect === "dialog" ? "overlay" : expect === "url" ? "navigate" : "other";
}

// design-to-code/plan-binding.ts
function placeholderRows(plan) {
  return (Array.isArray(plan?.deviations) ? plan.deviations : []).filter((d) => d && d.field === "placeholder");
}
var interactionRows = (plan) => Array.isArray(plan?.interactions) ? plan.interactions : [];
var rowIds = (d) => [d.nodeId, ...Array.isArray(d.nodeIds) ? d.nodeIds : []].filter((v) => typeof v === "string" && v.trim() !== "").map((v) => v.trim());
var INTERACTIONS = {
  key: "planInteractions",
  rows: interactionRows,
  name: "the plan's interactions[]",
  verb: "merged",
  noun: "plan interactions",
  same: "interactions[]",
  unread: (file) => `the plan's interactions[] changed since --expect (${file}: the expectation merged none)`,
  uncheckedBlocks: false
};
var PLACEHOLDERS = {
  key: "planPlaceholders",
  rows: placeholderRows,
  name: `the plan's placeholder rows (deviations[] field "placeholder")`,
  verb: "read",
  noun: "placeholder rows",
  same: "placeholder rows",
  unread: (file, n) => `the plan declares ${n} placeholder row(s) (deviations[] field "placeholder") the expectation never read (${file})`,
  uncheckedBlocks: true
};
var SECTIONS = [INTERACTIONS, PLACEHOLDERS];
var sectionSha = (s, plan) => sha256Hex(canonical(s.rows(plan)));
var planInteractionsSha256 = (plan) => sectionSha(INTERACTIONS, plan);
function samePlanFile(a, b) {
  return path12.resolve(a) === path12.resolve(b);
}
function choosePlan(flagged, found, frameId) {
  const { hits: all, idless, several: several3 } = found;
  if (flagged) {
    const others = all.filter((h) => !samePlanFile(h.file, flagged.file));
    return { hit: { ...flagged, choice: "flag" }, all, idless, ...others.length ? { note: `using ${flagged.file} (--plan); design/plan/ also describes node ${frameId ?? "?"} in ${others.map((h) => h.file).join(", ")}` } : {} };
  }
  if (all.length === 1 && all[0]) return { hit: { ...all[0], choice: "only" }, all, idless };
  if (several3 !== null) return { all, idless, error: `${several3}, or pass --plan <plan.json> (a multi-frame plan)` };
  return { all, idless };
}
function planAtExpect(planIn) {
  const rows = planIn ? placeholderRows(planIn.plan) : [];
  const placeholderIds = new Set(rows.flatMap(rowIds));
  return {
    isPlaceholder: (id) => placeholderIds.has(id),
    // plan.interactions[] — interactions the export cannot carry (a control with no prototype reaction). Merged only when
    // the row can be graded like an export row: a visible node of this export, a known `expect` (→ the action
    // OUTCOMES_FOR_ACTION grades), a dialog naming the frame it opens, and no export row with the same nodeId + trigger
    // (the export wins). Every other row is dropped with why. exportContentSha256 does not change (waivers bind the
    // export, not the plan); only the rows' own hash binds (planInteractions.sha256).
    mergeInteractions(own, nodes) {
      if (!(planIn && Array.isArray(planIn.plan.interactions))) return void 0;
      const dropped = [];
      const added = [];
      const keys = new Set(own.map((r) => `${r.nodeId}|${r.trigger}`));
      planIn.plan.interactions.forEach((raw, k) => {
        const at = `interactions[${k}]`;
        const o = isJsonObject(raw) ? raw : null;
        const id = o && typeof o.nodeId === "string" && o.nodeId.trim() ? o.nodeId.trim() : null;
        const drop = (why) => {
          dropped.push({ nodeId: id ?? `(${at})`, why });
        };
        if (!o) return drop(`${at} is not an object`);
        if (id === null) return drop(`${at} has no nodeId \u2014 a plan interaction is keyed by its node like an export reaction`);
        if (typeof o.trigger !== "string" || !o.trigger.trim()) return drop("no trigger (on_click, on_press, \u2026)");
        if (!isPlanExpect(o.expect)) return drop(`expect ${JSON.stringify(o.expect ?? null)} is not dialog | url | selector:<css>`);
        if (o.destinationId !== void 0 && (typeof o.destinationId !== "string" || !o.destinationId.trim())) return drop("destinationId is not a node id");
        if (o.expect === "dialog" && o.destinationId === void 0) return drop("expect dialog needs the destinationId of the frame it opens (its root is tagged with it)");
        const node = nodes.visible(id);
        if (!node) return drop(nodes.hidden(id) ? "the node is a hidden layer \u2014 it is not built or driven" : "no visible node of this export has that id");
        const trigger = o.trigger.trim().toLowerCase();
        if (o.expect === "dialog" && trigger !== "on_click" && trigger !== "on_press") return drop(`expect dialog needs trigger on_click or on_press (the probe opens a dialog by clicking its opener), not ${trigger}`);
        if (keys.has(`${id}|${trigger}`)) return drop(`duplicates ${own.some((r) => r.nodeId === id && r.trigger === trigger) ? "the export's own interaction" : "an earlier plan row"} for this node and trigger (${trigger})`);
        keys.add(`${id}|${trigger}`);
        const destinationId = typeof o.destinationId === "string" ? o.destinationId.trim() : void 0;
        added.push({ row: { nodeId: id, name: node.name, trigger, action: actionForExpect(o.expect), expect: o.expect, ...ifDefined("destinationId", destinationId), source: "plan" }, file: node.file });
      });
      return { added, record: { plan: planIn.file, sha256: planInteractionsSha256(planIn.plan), merged: added.length, dropped } };
    },
    // the plan's placeholder rows — a TEXT the builder built as a form control's placeholder attribute. Read only from the
    // plan, never guessed: its copy and colour move to placeholderText / placeholderColor (compared, never waived). A row
    // naming no visible TEXT layer of this export is dropped with why.
    placeholders(nodes) {
      if (!planIn || !rows.length) return void 0;
      const nodeIds = [], dropped = [];
      rows.forEach((d, k) => {
        const ids = rowIds(d);
        if (!ids.length) dropped.push({ nodeId: `(placeholder row #${k})`, why: "the row names no nodeId \u2014 a placeholder is declared per TEXT layer" });
        for (const id of ids) {
          const type = nodes.visible(id)?.type;
          if (type === "TEXT") {
            if (!nodeIds.includes(id)) nodeIds.push(id);
          } else dropped.push({ nodeId: id, why: type !== void 0 ? `a ${type} layer, not TEXT \u2014 only a text layer can be a placeholder` : nodes.hidden(id) ? "the node is a hidden layer \u2014 it is not built" : "no visible node of this export has that id" });
        }
      });
      return { plan: planIn.file, sha256: sectionSha(PLACEHOLDERS, planIn.plan), nodeIds, dropped };
    }
  };
}
var recordOf = (exp, s) => {
  const v = exp[s.key];
  return isJsonObject(v) && typeof v.plan === "string" && typeof v.sha256 === "string" ? { plan: v.plan, sha256: v.sha256 } : void 0;
};
function recordedPlanOf(exp) {
  const named = SECTIONS.flatMap((s) => {
    const v = exp[s.key];
    return isJsonObject(v) && typeof v.plan === "string" ? [{ s, file: v.plan }] : [];
  });
  const [first, ...rest] = named;
  const clash = rest.find((r) => first && !samePlanFile(r.file, first.file));
  if (first && clash) return { error: `the expectation names two plans \u2014 interactions from ${first.file}, placeholder rows from ${clash.file} \u2014 one --expect reads one plan: re-run --expect` };
  return first ? { file: first.file, section: first.s.key } : {};
}
function recordedPlanFile(exp) {
  const r = recordedPlanOf(exp);
  return "file" in r ? r.file : void 0;
}
function resolvePlan(exp, sel, flagged, read2) {
  const rec = recordedPlanOf(exp);
  if ("error" in rec) return rec;
  let now = sel.hit ?? null;
  let recordedGone, note;
  if (rec.file !== void 0 && !(now && samePlanFile(now.file, rec.file))) {
    const r = read2(rec.file);
    if (!("doc" in r)) recordedGone = r.missing ? "no longer exists" : `is not a readable plan now (${r.error})`;
    else if (!flagged) {
      const foundNow = now ? ` instead of ${now.file}, the plan found in design/plan/ now` : sel.all.length ? `; ${sel.all.length} plans in design/plan/ describe this frame now (${sel.all.map((h) => h.file).join(", ")})` : "; no plan in design/plan/ describes this frame";
      note = `using ${rec.file} (the plan --expect ${rec.section === "planInteractions" ? "merged interactions from" : "read placeholder rows from"})${foundNow} \u2014 its interactions[], placeholder rows, waivers, descopes, anchors and navigate apply; pass --plan <plan.json> to use another`;
      now = { file: rec.file, plan: r.doc, choice: "recorded" };
    }
  }
  if (!now && sel.error !== void 0) return { error: sel.error };
  return { now, ...ifDefined("recordedGone", recordedGone), ...ifDefined("note", note) };
}
function sectionDrift(s, exp, recorded, r) {
  const rec = recordOf(exp, s), now = r.now, gone = r.recordedGone;
  if (!now) {
    if (!rec) return {};
    const text = `the expectation ${s.verb} ${s.noun} from ${rec.plan}${gone ? `, which ${gone},` : ","} and no plan describes this frame now \u2014 ${s.uncheckedBlocks ? "whether they still hold is not checked" : "not checked"}; pass --compare \u2026 --plan <plan.json>, or re-run --expect \u2026 --plan <plan.json>`;
    return s.uncheckedBlocks ? { reason: text } : { note: text };
  }
  const n = s.rows(now.plan).length, sha = sectionSha(s, now.plan);
  const otherPlan = recorded !== void 0 && !samePlanFile(recorded, now.file);
  if (rec ? rec.sha256 === sha : n === 0) {
    return rec && otherPlan && gone ? { note: `the expectation ${s.verb} ${s.noun} from ${rec.plan}, which ${gone}; ${now.file} (used now) declares the same ${s.same}` } : {};
  }
  const rerun = now.choice === "flag" || now.choice === "recorded" || otherPlan ? ` --plan ${now.file}` : "";
  if (!rec) return { reason: `${s.unread(now.file, n)} \u2014 re-run --expect${rerun}` };
  const was = `${rec.sha256.slice(0, 12)}\u2026`, is = `${sha.slice(0, 12)}\u2026`;
  if (otherPlan && now.choice === "flag") return { reason: `${s.name} differ from those --expect ${s.verb} (${now.file}, passed by --plan: sha256 ${is}; --expect ${s.verb} ${rec.plan}'s${gone ? `, which ${gone}` : ""}: ${was}) \u2014 re-run --expect --plan ${now.file}${gone ? "" : `, or drop --plan at --compare to check against ${rec.plan}`}` };
  if (otherPlan) return { reason: `${s.name} at --expect came from ${rec.plan}, which ${gone ?? "--compare did not use"}; the plan found now, ${now.file}, declares others (sha256 ${was} at --expect, ${is} now) \u2014 if that plan moved, re-run --compare \u2026 --plan <its path now>; otherwise re-run --expect \u2026 --plan <the plan you intend> (--plan ${now.file} to adopt this one)` };
  return { reason: `${s.name} changed since --expect (${now.file}: sha256 ${was} at --expect, ${is} now) \u2014 re-run --expect${rerun}` };
}
function planAtCompare(exp, r) {
  const res = r ?? { now: null };
  const plan = res.now ? res.now.plan : null;
  const recorded = recordedPlanFile(exp);
  const reasons = [], notes = [];
  for (const s of SECTIONS) {
    const d = sectionDrift(s, exp, recorded, res);
    if (d.reason) reasons.push(d.reason);
    if (d.note) notes.push(d.note);
  }
  const reference = [];
  for (const d of plan && Array.isArray(plan.deviations) ? plan.deviations : []) {
    if (!isJsonObject(d) || d.field !== "reference") continue;
    const nodeIds = [...typeof d.nodeId === "string" && d.nodeId ? [d.nodeId] : [], ...Array.isArray(d.nodeIds) ? d.nodeIds.filter((x) => typeof x === "string" && x !== "") : []];
    reference.push({ nodeIds, reason: typeof d.reason === "string" && d.reason ? d.reason : typeof d.what === "string" ? d.what : "" });
  }
  return {
    file: res.now ? res.now.file : null,
    waivers: plan && Array.isArray(plan.waivers) ? plan.waivers : [],
    descopes: plan && Array.isArray(plan.descopes) ? plan.descopes : [],
    anchors: plan && isJsonObject(plan.anchors) ? plan.anchors : {},
    ...res.now ? { waiversInput: { plan: res.now.file, sha256: waiversHash(plan) } } : {},
    navigate: plan && plan.navigate !== void 0 ? { parsed: parseSteps({ navigate: plan.navigate }), declared: Array.isArray(plan.navigate) && plan.navigate.length > 0 } : null,
    reference,
    reasons,
    notes
  };
}

// design-to-code/verify-run.ts
import fs17 from "node:fs";
import path18 from "node:path";
import crypto4 from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

// design-to-code/report-freshness.ts
import fs15 from "node:fs";
import path15 from "node:path";

// design-to-code/measured-code.ts
import fs14 from "node:fs";
import path14 from "node:path";

// design-to-code/node-artefacts.ts
import fs13 from "node:fs";
import path13 from "node:path";

// design-to-code/map-util.ts
var alnumKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
function getOrInit(m, k, init) {
  const have = m.get(k);
  if (have !== void 0) return have;
  const made = init();
  m.set(k, made);
  return made;
}

// design-to-code/node-artefacts.ts
function planNode(plan, file) {
  return plan.nodeId || (file !== void 0 ? nodeIdFromStem(path13.basename(file).replace(/\.json$/i, "")) : null);
}
function setIdsOf(name, f) {
  return [...new Set([nodeIdFromSetName(name), f.expectedId, f.reportId].filter((x) => x !== null))].sort();
}
function setNodeOf(name, f) {
  const ids = setIdsOf(name, f);
  return ids.length === 1 ? ids[0] ?? null : null;
}
function readPlan(file) {
  const r = readJson(file, anyJson);
  if (!("doc" in r)) return { file, error: r.error };
  const p = parsePlan(r.doc);
  return "plan" in p ? { file, plan: p.plan } : { file, error: p.error };
}
var isPlanFile = (p) => "plan" in p;
var article = (kind) => kind === "audit report" ? "an" : "a";
var several = (kind, nodeId, holders, shown = holders.join(", ")) => ({ ok: false, why: `node ${nodeId} has ${holders.length} ${kind}s (${shown}) \u2014 one node, one ${kind}: keep one`, holders, reason: "several" });
var already = (kind, nodeId, holders, shown = holders.join(", ")) => ({ ok: false, why: `node ${nodeId} already has ${article(kind)} ${kind} (${shown}) \u2014 one node, one ${kind}`, holders, reason: "held" });
var slash3 = (p) => p.split(path13.sep).join("/");
function nodeArtefacts(root, dirs = {}) {
  const planDir = dirs.planDir ?? PLAN_DIR;
  const verifyDir = dirs.verifyDir ?? VERIFY_DIR;
  const auditDir = dirs.auditDir ?? AUDIT_DIR;
  const abs = (p) => path13.resolve(root, p);
  const spell = (dir, name) => path13.isAbsolute(dir) ? path13.join(dir, name) : slash3(path13.join(dir, name));
  const verifyAbs = abs(verifyDir);
  const open = () => dirs.openSets ?? openRunSets(verifyAbs);
  function plans() {
    const out = [], bad = [];
    for (const f of listPlans(abs(planDir))) {
      const file = spell(planDir, f);
      const r = readPlan(abs(file));
      if (isPlanFile(r)) out.push({ file, plan: r.plan, nodeId: planNode(r.plan, f) });
      else bad.push({ file, error: r.error });
    }
    return { plans: out, bad };
  }
  const plansOf = (nodeId) => plans().plans.filter((p) => p.nodeId === nodeId);
  const setIds = (name) => setIdsOf(name, setFacts(verifyAbs, name));
  const setNode = (name) => setNodeOf(name, setFacts(verifyAbs, name));
  function setHolders(nodeId, runs) {
    const stems = /* @__PURE__ */ new Set(), conflicted = [], legacy2 = [];
    for (const name of [.../* @__PURE__ */ new Set([...verifySets(verifyAbs), ...runs])].sort()) {
      const ids = setIds(name);
      if (!ids.includes(nodeId)) continue;
      const p = parseSetName(name);
      if (p === null) {
        legacy2.push(name);
        continue;
      }
      stems.add(p.stem);
      if (ids.length > 1) conflicted.push({ name, ids });
    }
    return { stems: [...stems].sort(), conflicted, legacy: legacy2 };
  }
  function auditReports() {
    let files;
    try {
      files = fs13.readdirSync(abs(auditDir)).filter((f) => f.endsWith(".json") && !f.slice(0, -5).includes(".")).sort();
    } catch {
      return [];
    }
    return files.map((f) => {
      const doc = readJsonOrNull(path13.join(abs(auditDir), f), isJsonObject);
      const ids = doc && Array.isArray(doc.nodeIds) ? doc.nodeIds.filter((x) => typeof x === "string") : [];
      return { f, stem: f.slice(0, -5), nodeIds: ids.length ? ids : null };
    });
  }
  const auditNodeIs = (r, nodeId) => r.nodeIds ? r.nodeIds.includes(nodeId) : nodeIdFromStem(r.stem) === nodeId;
  const auditNamesNode = (r) => r.nodeIds !== null || nodeIdFromStem(r.stem) !== null;
  const auditsOf = (nodeId) => auditReports().filter((r) => auditNodeIs(r, nodeId)).map((r) => spell(auditDir, r.f));
  function auditFor(nodeId, hints = {}) {
    if (!fs13.existsSync(abs(auditDir))) return null;
    if (hints.screenFile) {
      const own = path13.basename(hints.screenFile, ".json") + ".json";
      if (fs13.existsSync(path13.join(abs(auditDir), own))) return spell(auditDir, own);
    }
    if (nodeId) {
      const held = auditsOf(nodeId)[0];
      if (held !== void 0) return held;
    }
    const want = alnumKey(hints.screenName);
    if (!want) return null;
    const pool = auditReports().filter((r) => !nodeId || !auditNamesNode(r));
    const nameOf = (s) => {
      const i = s.lastIndexOf("__");
      return i > 0 ? s.slice(0, i) : null;
    };
    const hit = pool.find((r) => alnumKey(r.stem) === want) ?? pool.find((r) => {
      const n = nameOf(r.stem);
      return n !== null && alnumKey(n) === want;
    });
    return hit ? spell(auditDir, hit.f) : null;
  }
  function claimSet2(nodeId, o) {
    const runs = open();
    const { stems, conflicted, legacy: legacy2 } = setHolders(nodeId, runs);
    const shown = (names) => stemHolders(verifyAbs, names, runs);
    const mixed = conflicted[0];
    if (mixed !== void 0) {
      return {
        ok: false,
        why: `node ${nodeId}'s verify set ${mixed.name} also carries node ${mixed.ids.filter((x) => x !== nodeId).join(", ")} (its name, expectation and report disagree) \u2014 one node, one verify set: keep one node's files`,
        holders: conflicted.map((c) => c.name),
        reason: "held"
      };
    }
    if (o.target !== void 0) {
      const others = stems.filter((s) => s !== o.target);
      if (others.length) return already("verify set", nodeId, others, shown(others));
      return { ok: true, name: o.target, existing: stems.includes(o.target), legacy: legacy2 };
    }
    if (stems.length > 1) return several("verify set", nodeId, stems, shown(stems));
    const have = stems[0];
    return { ok: true, name: have ?? screenStem(o.layerName ?? "", nodeId), existing: have !== void 0, legacy: legacy2 };
  }
  function claimPlan(nodeId, o) {
    const held = plansOf(nodeId).map((p) => p.file);
    if (held.length > 1) return several("plan", nodeId, held);
    const target = o.target !== void 0 ? abs(o.target) : void 0;
    const have = held[0];
    if (have !== void 0) return target === void 0 || abs(have) === target ? { ok: true, name: have, existing: true, legacy: [] } : already("plan", nodeId, held);
    const s = claimSet2(nodeId, { layerName: o.layerName });
    if (!s.ok) return s;
    const name = spell(planDir, s.name + ".json");
    if (target !== void 0 && path13.basename(target) !== path13.basename(name)) return { ok: false, why: `a new plan of node ${nodeId} is named by its node: ${name}, not ${path13.basename(target)}`, holders: [], reason: "misnamed" };
    return { ok: true, name, existing: false, legacy: [] };
  }
  function claimAudit(nodeId, target) {
    const t = abs(target);
    const own = path13.basename(t, ".json");
    const held = auditsOf(nodeId).filter((f) => abs(f) !== t && !own.startsWith(path13.basename(f, ".json") + "."));
    return held.length ? already("audit report", nodeId, held) : { ok: true, name: target, existing: false, legacy: [] };
  }
  function claim2(kind, nodeId, o = {}) {
    if (kind === "plan") return claimPlan(nodeId, o);
    if (kind === "verify set") return claimSet2(nodeId, o);
    if (o.target === void 0) throw new Error("claim('audit report') takes the target it is about to write");
    return claimAudit(nodeId, o.target);
  }
  return {
    root,
    planDir,
    verifyDir,
    auditDir,
    plans,
    plansOf,
    idlessPlans: () => plans().plans.filter((p) => p.nodeId === null).map((p) => p.file),
    setIds,
    setNode,
    setsOf: (nodeId) => {
      const h = setHolders(nodeId, open());
      return { stems: h.stems, legacy: h.legacy };
    },
    auditsOf,
    auditFor,
    claim: claim2
  };
}
function plansFound(root, nodeId) {
  const art = nodeArtefacts(root);
  const hits = nodeId === void 0 ? [] : art.plansOf(nodeId);
  const c = nodeId !== void 0 && hits.length > 1 ? art.claim("plan", nodeId) : null;
  return { hits, idless: art.idlessPlans(), several: c && !c.ok ? c.why : null };
}
var idlessNote = (idless) => idless.length ? ` (${idless.join(", ")} name${idless.length === 1 ? "s" : ""} no node \u2014 add "nodeId")` : "";

// design-to-code/measured-code.ts
var rootFrom = (file, root) => path14.relative(canonical2(path14.dirname(file)), canonical2(root)).split(path14.sep).join("/") || ".";
var planKey = (root, file) => path14.relative(path14.resolve(root), path14.resolve(root, file)).split(path14.sep).join("/");
function lastWrites(root, files) {
  const out = {};
  for (const f of files) try {
    out[f] = fs14.statSync(path14.join(root, f)).ctimeMs;
  } catch {
  }
  return out;
}
function flowFrames(exp) {
  const ids = [...new Set([exp.frame, ...exp.frames ?? []].flatMap((f) => typeof f?.nodeId === "string" ? [f.nodeId] : []))];
  return ids.length > 1 ? ids : [];
}
var plansOfFrames = (root, ids) => ids.flatMap((id) => plansFound(root, id).hits);
function frameCode(root, exp, named) {
  const own = [...plansFound(root, exp.frame?.nodeId).hits];
  for (const file of [recordedPlanFile(exp), named]) {
    if (file === void 0) continue;
    const p = readPlan(path14.resolve(root, file));
    if (isPlanFile(p)) own.push({ file, plan: p.plan });
  }
  const flow = flowFrames(exp).map((id) => [id, plansOfFrames(root, [id])]);
  if (!own.length && !flow.some(([, p]) => p.length)) return null;
  const plans = Object.fromEntries(own.map((p) => [planKey(root, p.file), planCodeFiles(p.plan, root)]));
  const frames = Object.fromEntries(flow.map(([id, p]) => [id, [...new Set(p.flatMap((x) => planCodeFiles(x.plan, root)))]]));
  return { plans, frames, files: fileHashes([.../* @__PURE__ */ new Set([...Object.values(plans).flat(), ...Object.values(frames).flat()])], root) };
}
function codeBefore(expFile, exp, named) {
  const cwd = process.cwd();
  for (const root of /* @__PURE__ */ new Set([cwd, projectOfSet(expFile, cwd)])) {
    const c = frameCode(root, exp, named);
    if (c) return { root, from: rootFrom(expFile, root), ...c, written: lastWrites(root, Object.keys(c.files)) };
  }
  return null;
}
function measuredCode(before) {
  const names = Object.keys(before.files), files = fileHashes(names, before.root), written = lastWrites(before.root, names);
  const changed = names.filter((f) => before.files[f] !== files[f] || before.written[f] !== written[f]);
  return { root: before.from, plans: before.plans, frames: before.frames, files, ...changed.length ? { changed } : {} };
}

// design-to-code/report-freshness.ts
var OBJECT_ID_LINE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})\s*$/;
var systemGit = {
  head(cwd) {
    try {
      const r = runSync("git", ["rev-parse", "HEAD"], { cwd, timeoutMs: 2e3, expect: OBJECT_ID_LINE });
      const h = r.status === 0 && r.stdout.trim();
      return h && OBJECT_ID_LINE.test(h) ? h : null;
    } catch {
      return null;
    }
  },
  dirty(cwd) {
    try {
      const r = runSync("git", ["status", "--porcelain=v2", "--branch", "--", ".", ":(exclude)design"], { cwd, timeoutMs: 5e3, expect: /^# branch\.oid /m });
      return r.status === 0 && !r.lost ? r.stdout.split("\n").some((l) => l !== "" && !l.startsWith("#")) : null;
    } catch {
      return null;
    }
  }
};
var str = (x) => typeof x === "string" && x ? x : null;
function exportInputs(x) {
  if (!Array.isArray(x) || !x.length) return null;
  const rows = x.flatMap((r) => {
    const file = isJsonObject(r) ? str(r.file) : null, sha = isJsonObject(r) ? str(r.contentSha256) : null, nodeId = isJsonObject(r) ? str(r.nodeId) : null;
    return file !== null && sha !== null ? [{ ...nodeId !== null ? { nodeId } : {}, file, contentSha256: sha }] : [];
  });
  return rows.length === x.length ? rows : null;
}
function reportInputs(report) {
  const i = isJsonObject(report.inputs) ? report.inputs : {};
  const code = isJsonObject(i.code) && isJsonObject(i.code.files) ? i.code : null;
  const files = {};
  if (code && isJsonObject(code.files)) for (const [k, v] of Object.entries(code.files)) files[k] = typeof v === "string" ? v : null;
  const exports = exportInputs(i.exports);
  return {
    exportContentSha256: str(i.exportContentSha256),
    ...exports ? { exports } : {},
    expectationSha256: str(i.expectationSha256),
    code: code ? {
      ...typeof code.plan === "string" ? { plan: code.plan } : {},
      ...typeof code.root === "string" ? { root: code.root } : {},
      ...Array.isArray(code.frames) ? { frames: code.frames.filter((f) => typeof f === "string") } : {},
      files,
      ...code.gitHead === null || typeof code.gitHead === "string" ? { gitHead: code.gitHead } : {}
    } : null,
    waiversSha256: isJsonObject(i.waivers) ? str(i.waivers.sha256) : null
  };
}
var listed = (files) => `${files.slice(0, 6).join(", ")}${files.length > 6 ? `, +${files.length - 6} more` : ""}`;
var missingAdvice = (files) => files.some((f) => f.endsWith(" (missing)")) ? "; a missing file: restore it, or correct its path in the plan's files[]" : "";
var WAIVERS_CHANGED = "waivers changed since the last compare \u2014 re-run --compare (with --plan <plan.json> when several plans describe the frame)";
function staleText(rel, r) {
  switch (r.kind) {
    case "no-export-sha":
      return `${rel} does not record the content hash of the export it measured (inputs.exportContentSha256) \u2014 re-run ${scriptCmd("verify-screen")} --expect and --compare`;
    case "no-export":
      if (r.file !== void 0) return `cannot find ${r.file}, one of the screens ${rel} was computed from \u2014 pull it again, or re-run --expect and --compare on the screens there are`;
      return `cannot find this plan's screen export to compare with ${rel}'s inputs.exportContentSha256 \u2014 give the plan its \`file\` header`;
    case "export-missing":
      return `the export index files ${r.nodeId !== null ? `node ${r.nodeId}` : "this screen"} under ${r.filed}, which is missing or cannot be read${r.file ? `, so ${r.file} may be an older design and was not read` : ", and no other export of it is known"} \u2014 pull the screen again`;
    case "export-changed":
      return `the design changed since ${rel} was computed (${r.file !== void 0 ? `${r.file}: ` : ""}export content sha256 ${r.was.slice(0, 12)}\u2026 \u2192 ${r.now.slice(0, 12)}\u2026, timestamps ignored) \u2014 re-run --expect and --compare`;
    case "expectation-changed":
      return `${rel} was computed against a different ${r.expectation} than the one on disk (inputs.expectationSha256 no longer matches) \u2014 re-run --compare`;
    case "no-code":
      return `${rel} does not record which code it measured (inputs.code) \u2014 re-measure the screen from the project root, where design/plan/ lists this screen's files, then --compare`;
    case "code-elsewhere":
      return `${rel} was compared in another project folder than this plan's \u2014 run --compare from the folder that holds design/plan/ for this screen`;
    case "code-changed":
      return `${rel} measured different code \u2014 changed since: ${listed(r.files)} \u2014 re-measure the screen, then --compare (comparing the old measurements again cannot verify it)${missingAdvice(r.files)}`;
    case "waivers-changed":
      return `${rel}: ${WAIVERS_CHANGED} (the plan's waivers[]/descopes[] are not the ones the report applied)`;
  }
}
function stampEvidence(o) {
  const against = str(o.measured.expectationSha256), exportSha = str(o.expectation.exportContentSha256), exports = exportInputs(o.expectation.exports);
  return {
    ...o.expectationSha256 ? { expectationSha256: o.expectationSha256 } : {},
    ...o.measuredSha256 ? { measuredSha256: o.measuredSha256 } : {},
    ...against !== null ? { measuredAgainst: against } : {},
    // WHAT was measured, by content — the design, timestamps stripped
    ...exportSha !== null ? { exportContentSha256: exportSha } : {},
    ...exports ? { exports } : {}
  };
}
var MEASURED_PHRASES = {
  otherExpectation: "the measurements were taken against a DIFFERENT expectation",
  noExpectation: "measured file names no expectation (expectationSha256)",
  otherMeasured: "names a different measured file"
};
var short = (sha) => `${sha.slice(0, 12)}\u2026`;
function measuredText(r, subject = "its run") {
  switch (r.kind) {
    case "no-expectation":
      return MEASURED_PHRASES.noExpectation;
    case "other-expectation":
      return `${MEASURED_PHRASES.otherExpectation} (${short(r.measured)} vs ${short(r.current)})`;
    case "other-run":
      return `the measured file was taken in run ${r.measuredRun}, not run ${r.run}`;
    case "other-measured":
      return `${subject} ${MEASURED_PHRASES.otherMeasured} (sha ${short(r.recorded)}, this one ${short(r.now)})`;
  }
}
function codeText(r) {
  switch (r.kind) {
    case "code-unrecorded":
      return `the measured file does not record which code it measured (an older probe, no plan listing the screen's files then, or a hand-written file with no \`--status --phase measuring\` before its first capture) \u2014 re-measure; if the reason stays, name the plan when measuring: the probe's --steps ${r.plan}, or --plan ${r.plan} on --status for a file written by hand`;
    case "code-elsewhere":
      return `the code was measured in another project folder (${r.project}, seen from the one this --compare runs in) \u2014 the same path there is another file, so both run in one folder: run --compare from that one, or re-measure from this one`;
    case "code-differs":
      return `the code changed since it was measured: ${listed(r.files)} \u2014 re-measure (comparing the same measured file again cannot verify it)${missingAdvice(r.files)}` + (r.files.some((f) => f.endsWith(" (not recorded when measured)")) ? "; a file not recorded: the plan gained it since, or the measurement was not given this plan (the probe's --steps, --plan on --status)" : "");
    case "code-moved":
      return `the code changed while the screen was being measured: ${listed(r.files)} \u2014 the page may show either version; re-measure once the edits are done`;
  }
}
function bindCode(was, o) {
  const out = [];
  const now = { ...o.now, ...o.hash(o.scope.filter((f) => !Object.hasOwn(o.now, f))) };
  const differ = Object.keys(now).filter((f) => !Object.hasOwn(was.files, f) || was.files[f] !== now[f] || now[f] === null && o.listed.has(f)).map((f) => now[f] === null ? `${f} (missing)` : !Object.hasOwn(was.files, f) ? `${f} (not recorded when measured)` : f);
  if (differ.length) out.push({ kind: "code-differs", files: differ });
  const moved = (was.changed ?? []).filter((f) => Object.hasOwn(now, f));
  if (moved.length) out.push({ kind: "code-moved", files: moved });
  return out;
}
var listedFiles = (plan) => new Set(Array.isArray(plan?.files) ? plan.files.map(String) : []);
function reportFreshness(root, o = {}) {
  const git = o.git ?? systemGit;
  const codeNow = (plan) => fileHashes(planCodeFiles(plan, root), root, o.cached);
  function expectationChanged(rel, inputs) {
    const want = inputs.expectationSha256;
    if (!want) return null;
    const expRel = siblingFile(rel, "report", "expected");
    try {
      return sha256Hex(fs15.readFileSync(path15.resolve(root, expRel))) !== want ? expRel : null;
    } catch {
      return null;
    }
  }
  function exportStale(inputs, was, exportDoc, exportOf) {
    if (!exportDoc) return { kind: "no-export" };
    const own = exportContentSha256(exportDoc);
    if (!inputs.exports || !exportOf) return own === was ? null : { kind: "export-changed", was, now: own };
    const docs = [];
    for (const x of inputs.exports) {
      const found = exportOf(x);
      if (!found) return { kind: "no-export", file: x.file };
      if ("missing" in found) return { kind: "export-missing", ...found.missing };
      const doc = found.doc;
      const now = exportContentSha256(doc);
      if (now !== x.contentSha256) return { kind: "export-changed", was: x.contentSha256, now, file: x.file };
      docs.push(doc);
    }
    const all = exportContentSha256(docs);
    if (all !== was) return { kind: "export-changed", was, now: all };
    return inputs.exports.some((x) => x.contentSha256 === own) ? null : { kind: "export-changed", was, now: own };
  }
  function flowPlans(code, plan, planFile) {
    if (!code.frames?.length) return [];
    const own = planNode(plan, planFile), read2 = code.plan !== void 0 ? readPlan(path15.resolve(root, code.plan)) : null;
    const used = code.plan !== void 0 && read2 && isPlanFile(read2) ? { file: code.plan, plan: read2.plan } : null;
    const usedNode = used ? planNode(used.plan, used.file) : null;
    return [...used && (planFile === void 0 || planKey(root, used.file) !== planKey(root, planFile)) ? [used] : [], ...plansOfFrames(root, code.frames.filter((f) => f !== own && f !== usedNode))];
  }
  function codeOf(plan, others) {
    const all = [...plan ? [plan] : [], ...others.map((x) => x.plan)];
    const now = {};
    for (const x of all) Object.assign(now, codeNow(x));
    return { now, listed: new Set(all.flatMap((x) => [...listedFiles(x)])) };
  }
  return {
    stamp(p, m) {
      const own = p ? planNode(p.plan, p.file) : null, frames = (m.frames ?? []).filter((f) => f !== own);
      const others = plansOfFrames(root, frames), { now, listed: listed4 } = codeOf(p?.plan ?? null, others);
      const code = (files) => p && listedFiles(p.plan).size ? { code: { plan: p.file, root: rootFrom(m.report, root), ...m.frames?.length ? { frames: m.frames } : {}, files, gitHead: git.head(root) } } : {};
      if (m.staticOnly) return { ...code(p ? codeNow(p.plan) : {}), reasons: [] };
      const was = m.code;
      if (!was) {
        const plan = [...p ? [p] : [], ...others].find((x) => planCodeFiles(x.plan, root).length)?.file;
        return { reasons: plan !== void 0 ? [{ kind: "code-unrecorded", plan }] : [] };
      }
      if (was.root !== rootFrom(m.expectation, root)) {
        const project = path15.relative(canonical2(root), path15.resolve(canonical2(path15.dirname(m.expectation)), was.root));
        return { reasons: [{ kind: "code-elsewhere", project: project.split(path15.sep).join("/") }] };
      }
      const then = p ? was.plans[planKey(root, p.file)] : void 0;
      const scope = then ? [...then, ...frames.flatMap((f) => was.frames[f] ?? [])] : Object.keys(was.files);
      const names = [.../* @__PURE__ */ new Set([...Object.keys(now), ...scope])].filter((f) => Object.hasOwn(was.files, f));
      return { ...code(Object.fromEntries(names.map((f) => [f, was.files[f] ?? null]))), reasons: bindCode(was, { now, listed: listed4, scope, hash: (files) => fileHashes(files, root, o.cached) }) };
    },
    judge(rel, inputs, now) {
      const out = [];
      const exp = expectationChanged(rel, inputs);
      if (!inputs.exportContentSha256) {
        if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
        out.push({ kind: "no-export-sha" });
        return out;
      }
      const design = exportStale(inputs, inputs.exportContentSha256, now.exportDoc, now.exportOf);
      if (design?.kind === "no-export" || design?.kind === "export-missing") return [design];
      if (design) out.push(design);
      if (exp !== null) out.push({ kind: "expectation-changed", expectation: exp });
      const measured = inputs.code && listedFiles(now.plan).size ? inputs.code : null;
      if (!measured) out.push({ kind: "no-code" });
      else if (measured.root !== void 0 && measured.root !== rootFrom(path15.resolve(root, rel), root)) out.push({ kind: "code-elsewhere" });
      else {
        const { now: own, listed: listed4 } = codeOf(now.plan, flowPlans(measured, now.plan, now.planFile)), was = measured.files;
        const h = { ...own, ...fileHashes(Object.keys(was).filter((f) => !Object.hasOwn(own, f)), root, o.cached) };
        const differ = Object.keys(h).filter((f) => was[f] !== h[f] || h[f] === null && listed4.has(f)).map((f) => h[f] === null ? `${f} (missing)` : was[f] === void 0 ? `${f} (not recorded)` : f);
        if (differ.length) out.push({ kind: "code-changed", files: differ });
      }
      if (waiversChanged(inputs.waiversSha256, now.plan)) out.push({ kind: "waivers-changed" });
      return out;
    },
    waiversChanged: (inputs, plan) => waiversChanged(inputs.waiversSha256, plan)
  };
}
function codeChanged(before, after) {
  if (!before || !after) return false;
  const common = Object.keys(before.files).filter((f) => Object.hasOwn(after.files, f));
  if (common.length) return common.some((f) => before.files[f] !== after.files[f]);
  return !!(before.gitHead && after.gitHead && before.gitHead !== after.gitHead);
}
function bindMeasured(o) {
  const out = [];
  const named = str(o.measured.expectationSha256);
  if (o.expectationSha256) {
    if (named === null) out.push({ kind: "no-expectation" });
    else if (named !== o.expectationSha256) out.push({ kind: "other-expectation", measured: named, current: o.expectationSha256 });
  }
  const measuredRun = str(o.measured.runId);
  const run = o.run;
  if (run && measuredRun !== null && measuredRun !== run.runId) out.push({ kind: "other-run", measuredRun, run: run.runId });
  if (run && run.measuredSha256 && o.measuredSha256 && run.measuredSha256 !== o.measuredSha256) out.push({ kind: "other-measured", recorded: run.measuredSha256, now: o.measuredSha256 });
  return out;
}

// bridge/src/node-id.ts
var ID = "[A-Za-z0-9%:;_-]+";
var NODE_ID_RE = new RegExp("node-id=(" + ID + ")");
function decode(s) {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
}
var COLON_ID_RE = /^I?\d+:\d+(?:[;:]\d+:\d+)*$/;
function isNodeId(s) {
  return COLON_ID_RE.test(s);
}
function normalizeNodeId(raw) {
  if (!raw) return void 0;
  const s = decode(String(raw).trim()).replace(/-/g, ":");
  return COLON_ID_RE.test(s) || /^\d+$/.test(s) ? s : void 0;
}
function parseNodeId(input) {
  if (!input) return void 0;
  const s = String(input).trim();
  try {
    const nid = new URL(s).searchParams.get("node-id");
    if (nid) return normalizeNodeId(nid);
  } catch (e) {
  }
  const m = s.match(NODE_ID_RE);
  if (m) return normalizeNodeId(m[1]);
  return normalizeNodeId(s);
}
function toNodeId(raw) {
  return parseNodeId(raw) || (raw == null ? "" : String(raw));
}

// design-to-code/resolve-screen-core.ts
import path17 from "node:path";

// bridge/src/export-reader.ts
import fs16 from "node:fs";
import path16 from "node:path";

// bridge/src/design-system-layout.ts
var DIR = "design-system";
var COMPONENTS_DIR = "components";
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
var DESIGN_SYSTEM_FILES = { TOKENS, COMPONENTS_LOCAL, COMPONENTS_LIBRARY, COMPONENTS_DIR, HYGIENE, MANIFEST };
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
var isScreenDoc = /* @__PURE__ */ Object.assign(
  (x) => isScreenExport(x) || isLayerFile(x) || isIrNode(x),
  { expected: "a screen export: {nodes:[\u2026]} whose every node has a string id and type, a layer file {tree: node}, or a bare node {id, type, \u2026}" }
);

// bridge/src/export-reader.ts
var PAGES = "pages";
var INDEX = "index.json";
function resolveInside(base, rel, within = base) {
  const root = path16.resolve(within), file = path16.resolve(base, ...rel.split("/"));
  return file.startsWith(root + path16.sep) ? file : null;
}
var inside = (root, rel) => typeof rel === "string" && rel && !path16.isAbsolute(rel) ? resolveInside(root, rel) : null;
var relOf = (root, file) => path16.relative(root, file).split(path16.sep).join("/");
var problemOf = (root, file, read2) => "error" in read2 && !read2.missing ? { file: relOf(root, file), error: read2.error } : null;
var optStr3 = (x) => x === void 0 || typeof x === "string";
var isIndexRowLike = (x) => isRecord(x) && typeof x.id === "string" && typeof x.name === "string";
var isRowList = (x) => Array.isArray(x) && x.every((r) => r === null || isIndexRowLike(r));
var isFlowLike = (x) => isRecord(x) && typeof x.nodeId === "string" && typeof x.name === "string" && optStr3(x.page) && optStr3(x.pageId);
var isPagesRootIndex = /* @__PURE__ */ Object.assign(
  (x) => isRecord(x) && Array.isArray(x.pageDirs) && x.pageDirs.every((d) => isRecord(d) && optStr3(d.dir) && optStr3(d.index)) && (x.layers === void 0 || isRowList(x.layers)) && optStr3(x.exportedAt),
  { expected: "the export's pages/index.json: an object with a `pageDirs` array (and `layers`, when present, an array of {id, name, file})" }
);
var isPageIndex = /* @__PURE__ */ Object.assign(
  (x) => isRecord(x) && isRowList(x.layers),
  { expected: "a page index (pages/<Page>/index.json): an object with a `layers` array of {id, name, file}" }
);
function screenSiblingFile(screenFile, kind) {
  return screenFile.replace(/\.json$/i, "") + "." + kind + ".json";
}
var rootIndexFile = (exportRoot) => path16.join(exportRoot, PAGES, INDEX);
var hasExportIndex = (exportRoot) => fs16.existsSync(rootIndexFile(exportRoot));
function pagesRootOfScreen(screenFile) {
  const pages = path16.dirname(path16.dirname(path16.resolve(screenFile)));
  return path16.basename(pages) === PAGES ? path16.dirname(pages) : null;
}
function findExportRoot(dir) {
  const abs = path16.resolve(dir);
  for (let d = path16.dirname(abs); ; d = path16.dirname(d)) {
    if (hasExportIndex(d)) return d;
    if (path16.dirname(d) === d) break;
  }
  for (const sub of [EXPORT_SUBDIR, EXPORT_DIR]) {
    if (hasExportIndex(path16.join(abs, sub))) return path16.join(abs, sub);
  }
  return null;
}
function pulledLater(a, b) {
  const when = (x) => {
    const t = Date.parse(x.at ?? "");
    return Number.isNaN(t) ? x.written : t;
  };
  return a.written >= 0 && b.written >= 0 && when(a) !== when(b) ? when(a) > when(b) : a.written > b.written;
}
var pageKey = (pageId, page) => typeof pageId === "string" && pageId ? "id:" + pageId : "name:" + (typeof page === "string" && page ? page : "(no page)");
function pageIndexFiles(root, pageDirs) {
  const files = [];
  const add = (f) => {
    if (f !== null && !files.includes(path16.resolve(f))) files.push(path16.resolve(f));
  };
  const ofDir = (dir) => dir && !/[\\/]/.test(dir) && dir !== ".." && dir !== "." ? path16.join(root, PAGES, dir, INDEX) : null;
  for (const pd of pageDirs) add(pd.index ? inside(root, pd.index) : ofDir(pd.dir));
  let dirs = [];
  try {
    dirs = fs16.readdirSync(path16.join(root, PAGES), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {
  }
  for (const d of dirs) add(ofDir(d));
  return files;
}
function readExportIndex(exportRoot) {
  const root = exportRoot;
  const rootFile = rootIndexFile(root);
  const read2 = readJson(rootFile, isPagesRootIndex);
  const rootDoc = "doc" in read2 ? read2.doc : null;
  const problems = [];
  const rootProblem = problemOf(root, rootFile, read2);
  if (rootProblem) problems.push(rootProblem);
  const rows = [];
  const byId = /* @__PURE__ */ new Map();
  const files = /* @__PURE__ */ new Set();
  const fromRoot = /* @__PURE__ */ new Set();
  const leftOut = [];
  const overRoot = /* @__PURE__ */ new Set();
  const written = /* @__PURE__ */ new Map();
  const writtenAt = (row) => {
    let t = written.get(row);
    if (t === void 0) {
      const f = inside(root, row.file);
      try {
        t = f === null ? -1 : fs16.statSync(f).mtimeMs;
      } catch {
        t = -1;
      }
      written.set(row, t);
    }
    return t;
  };
  const hasFile = (row) => {
    const file = row.file;
    return typeof file === "string" && file !== "";
  };
  const probeOf = (row) => hasFile(row) ? row : { ...row, file: "\0no file " + rows.length };
  const sameScreen = (older, newer) => hasFile(older) && older.file === newer.file || sameScreenRow(probeOf(older), newer);
  const keep = (row, isRoot) => {
    rows.push(row);
    const bucket = byId.get(row.id);
    if (bucket) bucket.push(row);
    else byId.set(row.id, [row]);
    if (hasFile(row)) files.add(row.file);
    if (isRoot) fromRoot.add(row);
  };
  const rootStamp = rootDoc?.exportedAt || void 0;
  const exportedAtOf = (row) => typeof row.exportedAt === "string" && row.exportedAt || (fromRoot.has(row) ? rootStamp : void 0);
  const dateOf = (row) => Date.parse(exportedAtOf(row) ?? "");
  const datedAfter = (a, b) => !Number.isNaN(dateOf(a)) && !(dateOf(b) >= dateOf(a));
  const readable = (row) => {
    const f = inside(root, row.file);
    return f !== null && "doc" in readJson(f, isScreenDoc);
  };
  const take = (row, isRoot) => {
    const candidates = [...byId.get(row.id) ?? [], ...hasFile(row) && files.has(row.file) ? rows.filter((k) => k.file === row.file && k.id !== row.id) : []];
    if (isRoot) {
      if (!candidates.some((k) => sameScreen(row, k))) keep(row, true);
      return;
    }
    const newer = (k) => fromRoot.has(k) || overRoot.has(k) ? datedAfter(row, k) && readable(row) : pulledLater({ at: exportedAtOf(row), written: writtenAt(row) }, { at: exportedAtOf(k), written: writtenAt(k) });
    const conflicts = candidates.filter((k) => newer(k) ? sameScreen(k, row) : sameScreen(row, k));
    if (!conflicts.length) {
      keep(row, false);
      return;
    }
    if (conflicts.some((k) => !newer(k))) {
      if (hasFile(row)) leftOut.push(row);
      return;
    }
    const at = Math.min(...conflicts.map((k) => rows.indexOf(k)));
    if (conflicts.some((k) => fromRoot.has(k) || overRoot.has(k))) overRoot.add(row);
    for (const k of conflicts) {
      if (hasFile(k)) leftOut.push(k);
      rows.splice(rows.indexOf(k), 1);
      const bucket = byId.get(k.id) ?? [];
      bucket.splice(bucket.indexOf(k), 1);
      if (!bucket.length) byId.delete(k.id);
      if (hasFile(k) && !rows.some((r) => r.file === k.file)) files.delete(k.file);
    }
    keep(row, false);
    rows.splice(rows.length - 1, 1);
    rows.splice(at, 0, row);
  };
  for (const row of rootDoc?.layers ?? []) if (row) take(row, true);
  const flowsByPage = /* @__PURE__ */ new Map();
  const rootFlows = Array.isArray(rootDoc?.flows) ? rootDoc.flows.filter(isFlowLike) : [];
  for (const fl of rootFlows) {
    const k = pageKey(fl.pageId, fl.page);
    const list = flowsByPage.get(k);
    if (list) list.push(fl);
    else flowsByPage.set(k, [fl]);
  }
  const fromRootFlows = new Set(flowsByPage.keys());
  const walkOf = (w) => ({
    at: typeof w.exportedAt === "string" ? Date.parse(w.exportedAt) : NaN,
    source: { ...typeof w.sourceFile === "string" ? { sourceFile: w.sourceFile } : {}, ...typeof w.sourceFileKey === "string" ? { sourceFileKey: w.sourceFileKey } : {} }
  });
  const flowsFrom = new Map([...fromRootFlows].map((k) => [k, walkOf(isRecord(rootDoc) ? rootDoc : {})]));
  let pageIndexFlows = false;
  for (const f of pageIndexFiles(root, rootDoc?.pageDirs ?? [])) {
    const page = readJson(f, isPageIndex);
    const problem = problemOf(root, f, page);
    if (problem) problems.push(problem);
    if (!("doc" in page)) continue;
    for (const row of page.doc.layers) if (row) take(row, false);
    if (!Array.isArray(page.doc.flows)) continue;
    pageIndexFlows = true;
    const k = pageKey(page.doc.pageId, page.doc.page);
    const walk2 = walkOf(isRecord(page.doc.walk) ? page.doc.walk : {}), had = flowsFrom.get(k);
    const id = { page: typeof page.doc.page === "string" ? page.doc.page : null, pageId: typeof page.doc.pageId === "string" ? page.doc.pageId : null };
    if (had && !(walk2.at > had.at && sameFigmaFile({ ...id, ...had.source }, { ...id, ...walk2.source }))) continue;
    flowsByPage.set(k, page.doc.flows.filter(isFlowLike));
    flowsFrom.set(k, walk2);
    fromRootFlows.delete(k);
  }
  if (!pageIndexFlows) {
    const walked = /* @__PURE__ */ new Set();
    const settings = Array.isArray(rootDoc?.pageSettings) ? rootDoc.pageSettings : [];
    for (const s of settings) if (isRecord(s) && (s.exportedAt === void 0 || s.exportedAt === rootDoc?.exportedAt)) walked.add(pageKey(s.pageId, s.page));
    const names = /* @__PURE__ */ new Set();
    if (typeof rootDoc?.page === "string" && rootDoc.page) names.add(rootDoc.page);
    const pages = Array.isArray(rootDoc?.pages) ? rootDoc.pages : [];
    for (const p of pages) if (typeof p === "string" && p) names.add(p);
    const covered = (pd) => walked.size ? walked.has(pageKey(pd.pageId, pd.page)) : names.size ? typeof pd.page === "string" && names.has(pd.page) : true;
    for (const pd of rootDoc?.pageDirs ?? []) {
      const k = pageKey(pd.pageId, pd.page);
      if (!flowsByPage.has(k) && covered(pd)) flowsByPage.set(k, []);
    }
  }
  const flowsKnown = (row) => flowsByPage.has(pageKey(row.pageId, row.page));
  const unknownPages = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const k = pageKey(row.pageId, row.page);
    if (flowsByPage.has(k) || unknownPages.has(k)) continue;
    const p = {};
    if (typeof row.page === "string" && row.page) p.page = row.page;
    if (typeof row.pageId === "string" && row.pageId) p.pageId = row.pageId;
    unknownPages.set(k, p);
  }
  const flows = [...rootFlows.filter((fl) => fromRootFlows.has(pageKey(fl.pageId, fl.page))), ...[...flowsByPage].filter(([k]) => !fromRootFlows.has(k)).flatMap(([, list]) => list)];
  const label = (v) => typeof v === "string" && v ? v : void 0;
  const rootLabel = rootDoc ? label(rootDoc.file) ?? label(rootDoc.sourceFile) : void 0;
  const newerLeftOutOf = (row) => {
    return leftOut.filter((l) => l.id === row.id && datedAfter(l, row) && (sameScreen(row, l) || sameScreen(l, row))).sort((a, b) => dateOf(b) - dateOf(a))[0];
  };
  return {
    root,
    indexed: rootDoc !== null,
    rootProblem: rootProblem && rootProblem.error,
    problems,
    rows,
    rootExportedAt: rootStamp,
    rootSourceFile: rootLabel,
    flows,
    flowsUnknownPages: [...unknownPages.values()],
    flowsKnown,
    isExported: (id) => byId.has(id),
    fileOf: (row) => inside(root, row.file),
    exportedAtOf,
    newerLeftOutOf,
    leftOut
  };
}
function olderThanIndexed(file) {
  try {
    const root = pagesRootOfScreen(file);
    if (root === null) return null;
    const read2 = readJson(file, isScreenDoc);
    if (!("doc" in read2)) return null;
    const doc = read2.doc;
    if (!isRecord(doc)) return null;
    const rel = path16.relative(root, path16.resolve(file)).split(path16.sep).join("/");
    const ix = readExportIndex(root);
    const all = [...ix.rows, ...ix.leftOut];
    const own = all.find((r) => r.file === rel);
    const text = (v) => typeof v === "string" && v ? v : void 0;
    const first = Array.isArray(doc.nodes) ? doc.nodes[0] : void 0;
    const id = own?.id ?? text(doc.nodeId) ?? (isRecord(first) ? text(first.id) : void 0) ?? text(doc.id);
    if (id === void 0) return null;
    const at = Date.parse(text(doc.exportedAt) ?? (own ? ix.exportedAtOf(own) : void 0) ?? "");
    const source = { sourceFile: text(doc.sourceFile) ?? own?.sourceFile, sourceFileKey: text(doc.sourceFileKey) ?? own?.sourceFileKey };
    const otherFile = (r) => !!source.sourceFile && !!r.sourceFile && (source.sourceFileKey && r.sourceFileKey ? source.sourceFileKey !== r.sourceFileKey : source.sourceFile !== r.sourceFile);
    const newer = all.filter((r) => r.id === id && typeof r.file === "string" && r.file !== "" && r.file !== rel && !otherFile(r)).map((r) => ({ r, t: Date.parse(ix.exportedAtOf(r) ?? "") })).filter((x) => !Number.isNaN(x.t) && !(at >= x.t)).sort((a, b) => b.t - a.t)[0];
    if (!newer) return null;
    const f = inside(root, newer.r.file);
    const there = f === null ? { error: "its path leads outside the export" } : readJson(f, isScreenDoc);
    if ("doc" in there) return null;
    return `a newer export of this screen is indexed, ${newer.r.file} (pulled ${ix.exportedAtOf(newer.r)}), but that file ${"missing" in there && there.missing ? "is missing" : `cannot be read (${there.error})`}; ${rel} is an older design: pull the screen again (\`dtwin pull --node ${id.includes(";") ? `"${id}"` : id}\`) before using it`;
  } catch {
    return null;
  }
}
var isStampLike = (x) => isRecord(x) && optStr3(x.exportedAt) && optStr3(x.file) && optStr3(x.colorProfile);
var isDesignSystemManifest = /* @__PURE__ */ Object.assign(
  (x) => isStampLike(x) && isRecord(x) && (x.files === void 0 || isRecord(x.files)),
  { expected: "a design-system manifest: an object whose `exportedAt`, `file` and `colorProfile`, when present, are strings and whose `files`, when present, is an object of pointers" }
);
var isStampedPart = /* @__PURE__ */ Object.assign(
  isStampLike,
  { expected: "a design-system part: an object whose `exportedAt`, `file` and `colorProfile`, when present, are strings" }
);
var designSystemManifestFile = (root) => path16.join(root, DESIGN_SYSTEM_FILES.MANIFEST);
var readDesignSystemManifest = (root) => readJson(designSystemManifestFile(root), isDesignSystemManifest);
var stampOf2 = (doc) => {
  const s = {};
  if (doc.exportedAt !== void 0) s.exportedAt = doc.exportedAt;
  if (doc.file !== void 0) s.file = doc.file;
  if (doc.colorProfile !== void 0) s.colorProfile = doc.colorProfile;
  return s;
};
function readDesignSystemStamp(root) {
  const problems = [];
  const manifestFile = designSystemManifestFile(root);
  const manifest = readDesignSystemManifest(root);
  if ("doc" in manifest && manifest.doc.exportedAt) return { stamp: stampOf2(manifest.doc), from: manifestFile, problems };
  const mp = problemOf(root, manifestFile, manifest);
  if (mp) problems.push(mp);
  const tokensFile = path16.join(root, DESIGN_SYSTEM_DIR, DESIGN_SYSTEM_FILES.TOKENS);
  const tokens = readJson(tokensFile, isStampedPart);
  const tp = problemOf(root, tokensFile, tokens);
  if (tp) problems.push(tp);
  if ("doc" in tokens && tokens.doc.exportedAt) return { stamp: stampOf2(tokens.doc), from: tokensFile, problems };
  if ("doc" in manifest) return { stamp: stampOf2(manifest.doc), from: manifestFile, problems };
  return "doc" in tokens ? { stamp: stampOf2(tokens.doc), from: tokensFile, problems } : { stamp: null, from: null, problems };
}

// design-to-code/export-shape.ts
function screenRoots(doc) {
  if (isScreenExport(doc)) return doc.nodes;
  if (isLayerFile(doc)) return [doc.tree];
  if (isIrNode(doc)) return [doc];
  return [];
}
function screenExportOf(doc) {
  return isScreenExport(doc) ? doc : null;
}

// design-to-code/resolve-screen-core.ts
var STEM_TAIL_RE = /(?:\.[A-Za-z0-9-]+)*$/;
function queryIds(q) {
  const out = [];
  const base = q.split(/[\\/]/).pop() ?? q;
  const carried = nodeIdFromStem(base.replace(STEM_TAIL_RE, ""));
  if (carried) out.push(carried);
  const t = toNodeId(q);
  if (t !== q && isNodeId(t)) out.push(t);
  return out;
}
function planRows(planDir) {
  if (!planDir) return [];
  return nodeArtefacts(process.cwd(), { planDir }).plans().plans.flatMap(({ file, plan, nodeId }) => plan.screenName || nodeId ? [{ file: path17.basename(file), ...ifDefined("screenName", plan.screenName), ...ifDefined("nodeId", nodeId), ...ifDefined("route", plan.route) }] : []);
}
function describe(row, matchedVia) {
  const out = {
    name: row.name,
    id: row.id,
    title: row.title || null,
    ...ifDefined("w", row.w),
    ...ifDefined("h", row.h),
    ...ifDefined("nodes", row.nodes),
    reference: row.reference || null,
    screenshot: row.id ? `dtwin screenshot ${row.id}` : null
  };
  if (matchedVia && matchedVia.length) out.matchedVia = matchedVia;
  return out;
}
var fold = (s) => String(s || "").trim().toLowerCase();
var FOLD_STAGE = "whitespace-insensitive match (layer name / title / plan header)";
var foldCompact = (s) => String(s || "").replace(/[\s_-]+/g, "").toLowerCase();
var FILE_TAIL_RE = /(?:\.(?:measured|expected|vars))?\.json$|\.png$/i;
var PATH_DIR_RE = /^design[\\/]|[\\/](?:plan|verify|export)[\\/]/i;
function compactKeys(q) {
  const keys = [];
  const asPath = FILE_TAIL_RE.test(q) || PATH_DIR_RE.test(q);
  for (const cand of asPath ? [q, q.split(/[\\/]/).pop() ?? q] : [q]) {
    const k = foldCompact(cand.trim().replace(FILE_TAIL_RE, ""));
    if (k && !keys.includes(k)) keys.push(k);
  }
  return keys;
}
function resolveScreen(exportDir, query, opts) {
  const options = opts || {};
  const rows = (options.index ?? readExportIndex(exportDir)).rows;
  const q = String(query || "").trim();
  const qFold = fold(q);
  const noTitles = rows.length > 0 && !rows.some((r) => r.title);
  if (!hasExportIndex(exportDir)) {
    return { status: "not-found", candidates: [], noIndex: { dir: exportDir, hint: findExportRoot(exportDir) } };
  }
  const byId = (id) => {
    const idMatches = rows.filter((r) => r.id === id);
    return idMatches.length === 1 ? idMatches[0] : void 0;
  };
  const typed = isNodeId(q) ? byId(q) : void 0;
  if (typed) return { status: "resolved", row: typed, stage: "node id", kind: "node id" };
  const plans = planRows(options.planDir);
  const planHit = qFold ? plans.filter((p) => fold(p.screenName) === qFold || fold(p.route) === qFold) : [];
  const planIds = new Set(planHit.map((p) => p.nodeId).filter((id) => !!id));
  const union = /* @__PURE__ */ new Map();
  const join = (row, via) => {
    const key = row.id || row.file || JSON.stringify(row);
    getOrInit(union, key, () => ({ row, via: /* @__PURE__ */ new Set() })).via.add(via);
  };
  for (const r of rows) {
    if (fold(r.name) === qFold) join(r, "exact layer name");
    if (r.title && fold(r.title) === qFold) join(r, "indexed title");
    if (planIds.has(r.id)) join(r, "plan screenName/route");
  }
  const unionRows = [...union.values()];
  const only = unionRows.length === 1 ? unionRows[0] : void 0;
  if (only) {
    return { status: "resolved", row: only.row, stage: [...only.via].join(" + "), kind: "exact" };
  }
  if (unionRows.length > 1) {
    return {
      status: "ambiguous",
      stage: "exact match (layer name / title / plan header)",
      candidates: unionRows.map((u) => describe(u.row, [...u.via]))
    };
  }
  for (const id of isNodeId(q) ? [] : queryIds(q)) {
    const hit = byId(id);
    if (hit) return { status: "resolved", row: hit, stage: "node id", kind: "carried id" };
  }
  let folded = [];
  for (const qCompact of compactKeys(q)) {
    const planCompactIds = new Set(
      plans.filter((p) => foldCompact(p.screenName) === qCompact || foldCompact(p.route) === qCompact).map((p) => p.nodeId).filter((id) => !!id)
    );
    const compact = /* @__PURE__ */ new Map();
    const joinCompact = (row, via) => {
      const key = row.id || row.file || JSON.stringify(row);
      getOrInit(compact, key, () => ({ row, via: /* @__PURE__ */ new Set() })).via.add(via);
    };
    for (const r of rows) {
      if (foldCompact(r.name) === qCompact) joinCompact(r, "layer name ignoring spaces");
      if (r.title && foldCompact(r.title) === qCompact) joinCompact(r, "indexed title ignoring spaces");
      if (planCompactIds.has(r.id)) joinCompact(r, "plan screenName/route ignoring spaces");
    }
    const compactRows = [...compact.values()];
    if (compactRows.length) {
      folded = compactRows.map((u) => describe(u.row, [...u.via]));
      break;
    }
  }
  const textMatches = rows.filter(
    (r) => r.name && fold(r.name).includes(qFold) || r.title && fold(r.title).includes(qFold) || Array.isArray(r.texts) && r.texts.some((t) => fold(t).includes(qFold))
  );
  if (folded.length || textMatches.length) {
    const foldedIds = new Set(folded.map((c) => c.id));
    const candidates = [...folded, ...textMatches.filter((r) => !foldedIds.has(r.id)).map((r) => describe(r))];
    return Object.assign(
      { status: "needs-confirmation", stage: folded.length ? FOLD_STAGE : "text search", candidates },
      noTitles ? { noTitles: true } : null
    );
  }
  return Object.assign({ status: "not-found", candidates: rows.map((r) => describe(r)) }, noTitles ? { noTitles: true } : null);
}

// design-to-code/screen-key.ts
function claimSet(opts) {
  const verifyDir = opts.verifyDir ?? null;
  if (verifyDir === null) return (nodeId, o) => ({ ok: true, name: o.target ?? screenStem(o.layerName ?? "", nodeId), existing: false, legacy: [] });
  const art = nodeArtefacts(process.cwd(), { verifyDir, openSets: opts.openSets ?? [] });
  return (nodeId, o) => art.claim("verify set", nodeId, o);
}
var FILE_TAIL_RE2 = /\.(?:expected\.prev|expected|report|measured|status|evidence|vars|assets)\.json$|\.json$/;
function screenKey(query, opts = {}) {
  const q = String(query ?? "").trim();
  const claim2 = claimSet(opts);
  const exportDir = opts.exportDir ?? null;
  if (exportDir && hasExportIndex(exportDir)) {
    const r = resolveScreen(exportDir, q, { planDir: opts.planDir ?? null });
    if (r.status !== "resolved") {
      const why = r.status === "ambiguous" ? `'${q}' matches ${r.candidates.length} screens at the '${r.stage}' stage \u2014 pass the node id` : r.status === "needs-confirmation" ? `'${q}' matched only ${r.stage === "text search" ? "by text search" : 'ignoring spaces, "-" and "_"'} \u2014 pass the node id or the exact name` : `'${q}' matches no screen in ${exportDir}`;
      return { status: "unresolved", why, candidates: r.candidates };
    }
    const k = claim2(r.row.id, { layerName: r.row.name });
    if (!k.ok) return { status: "unresolved", why: k.why, candidates: [] };
    return { status: "resolved", nodeId: r.row.id, stem: k.name, via: r.stage, name: r.row.name, existing: k.existing, legacy: k.legacy };
  }
  const lit = (q.split(/[\\/]/).pop() ?? q).replace(FILE_TAIL_RE2, "");
  const fromStem = STEM_RE.test(lit) ? nodeIdFromStem(lit) : null;
  if (fromStem !== null) {
    const k = claim2(fromStem, { target: lit });
    if (!k.ok) return { status: "unresolved", why: `${k.why}: pass that name`, candidates: [] };
    return { status: "resolved", nodeId: fromStem, stem: lit, via: "canonical stem", name: null, existing: k.existing, legacy: k.legacy };
  }
  if (isNodeId(q)) {
    const k = claim2(q, {});
    if (!k.ok) return { status: "unresolved", why: k.why, candidates: [] };
    if (k.existing) return { status: "resolved", nodeId: q, stem: k.name, via: "node id (existing verify set)", name: null, existing: true, legacy: k.legacy };
    return { status: "unresolved", why: `no export index to name node ${q} by \u2014 pass its stem (<Layer>__<id>) or the export dir`, candidates: [] };
  }
  return { status: "unresolved", why: `no export index to resolve '${q}' against \u2014 pass the stem (<Layer>__<id>), or the export dir`, candidates: [] };
}
function setKey(query, opts = {}) {
  const q = String(query ?? "").trim();
  const verifyDir = opts.verifyDir ?? null;
  const base = q.split(/[\\/]/).pop() ?? q;
  const lit = base.replace(FILE_TAIL_RE2, "");
  const p = parseSetName(lit);
  if (p !== null) {
    const k2 = claimSet(opts)(p.nodeId, { target: p.stem });
    if (!k2.ok) return { status: "unresolved", why: `${k2.why}: pass that name`, candidates: [] };
    return { status: "resolved", nodeId: p.nodeId, stem: p.stem, variant: p.variant, name: lit, via: "set name", existing: k2.existing, legacy: k2.legacy };
  }
  if (verifyDir && lit && verifySets(verifyDir).includes(lit)) {
    return { status: "unresolved", why: `${lit} is a legacy-named verify set \u2014 run verify-screen --migrate --apply --dir ${verifyDir}, then pass the name it prints (<Layer>__<id>)`, candidates: [], legacySet: lit };
  }
  const k = screenKey(lit !== base ? lit : q, opts);
  if (k.status !== "resolved") return k;
  return { status: "resolved", nodeId: k.nodeId, stem: k.stem, variant: null, name: k.stem, via: k.via, existing: k.existing, legacy: k.legacy };
}

// design-to-code/verify-run.ts
var PROBE_ATTEMPTS = 2;
function probeAttemptNote(n, exit) {
  const next = n >= PROBE_ATTEMPTS ? "the probe ended the run failed" : exit === 3 ? "ask the user to make a renderer available, then re-run the probe once in this run" : "re-run the probe once in this run";
  return `failed probe attempt ${n} of ${PROBE_ATTEMPTS}: ${next}`;
}
var overdue = (o) => Date.parse(o.deadline) < Date.now();
var statusFile = (base) => setFile(base, "status");
function sha256File(file) {
  try {
    return sha256Hex(fs17.readFileSync(file));
  } catch {
    return null;
  }
}
function inRunCache(verifyDir, fn) {
  try {
    return fn();
  } catch (e) {
    const code = errCode(e);
    if (code !== void 0 && UNWRITABLE_CODES.has(code)) {
      const c = runCacheOf(verifyDir);
      throw new RunCacheUnwritable(c.dir, c.root, code);
    }
    throw e;
  }
}
var EXIT_RUN_CACHE = 6;
var lockFileOfStatus = (base) => lockFileOf(liveStatusFile(base));
var stageDirOf = (base, runId) => path18.join(runCacheDir(path18.dirname(base)), "stage", runId);
function newRunId() {
  return (/* @__PURE__ */ new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z") + "-" + crypto4.randomBytes(3).toString("hex");
}
function readStatusAt(base) {
  for (const file of [liveStatusFile(base), statusFile(base)]) {
    const status = readStatusFile(file);
    if (status !== null) return { file, status };
  }
  return null;
}
function readStatus(base) {
  const r = readStatusAt(base);
  return r ? r.status : null;
}
var RunEnded = class extends Error {
  constructor(runId, phase, detail) {
    super(`run ${runId} already ended at ${phase}${detail ? ` (${detail})` : ""} \u2014 start a new run with --new-run`);
    this.name = "RunEnded";
  }
};
function endedRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId === runId && TERMINAL_PHASES.includes(prev.phase) ? new RunEnded(prev.runId, prev.phase, prev.detail) : null;
}
var RunOpen = class extends Error {
  constructor(base, open) {
    const { waitIt, endIt } = runCommands(base, open);
    const o = open.ownRun, S = path18.basename(base);
    super(o ? `run ${open.runId} of ${S} ${ownRunOpen(open, o)} \u2014 a probe without --run starts a run of its own only when no other run of the screen is open; if no probe is running, end it: ${endIt}` : `run ${open.runId} of ${S} is open (phase ${open.phase}, rev ${open.rev}, by ${open.by}, ${open.at}) \u2014 a probe without --run starts a run of its own only when no other run of the screen is open: that run's verifier passes --run ${open.runId}; anyone else waits for it (${waitIt}) or, only if nobody is running it any more, ends it (${endIt})`);
    this.name = "RunOpen";
  }
};
function ownRunOpen(open, o, why) {
  return `is a probe's own run (no --run), started at ${o.startedAt} by pid ${o.pid} on ${o.host} and still open (phase ${open.phase})` + (why !== void 0 ? `, but the probe that started it ${why}` : "");
}
function abandonedWhy(o) {
  return processState(o) === "gone" ? "is gone" : `is past the run's deadline ${o.deadline}`;
}
var RunReplaced = class extends Error {
  constructor(runId, by) {
    super(`run ${runId} was replaced by run ${by.runId} (${by.phase}) while this probe ran \u2014 nothing more is written in it`);
    this.name = "RunReplaced";
  }
};
function replacedRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId !== runId ? new RunReplaced(runId, prev) : null;
}
function abandonedRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId !== runId && !TERMINAL_PHASES.includes(prev.phase) && prev.ownRun && (processState(prev.ownRun) === "gone" || overdue(prev.ownRun)) ? prev : null;
}
function otherOpenRun(prev, runId) {
  return prev && prev !== "v1" && prev.runId !== runId && !TERMINAL_PHASES.includes(prev.phase) ? prev : null;
}
function openRun(base, prev, runId) {
  const open = otherOpenRun(prev, runId);
  return open && !abandonedRun(open, runId) ? new RunOpen(base, open) : null;
}
var RunNotCurrent = class extends Error {
  constructor(base, runId, open) {
    const { waitIt, endIt } = runCommands(base, open);
    const o = open.ownRun, S = path18.basename(base);
    super(o ? `run ${runId} is not the current run of ${S}: run ${open.runId} ${ownRunOpen(open, o, abandonedRun(open, runId) ? abandonedWhy(o) : void 0)} \u2014 nothing is written; if no probe is running, end it: ${endIt}` : `run ${runId} is not the current run of ${S}: run ${open.runId} is open (phase ${open.phase}, rev ${open.rev}, by ${open.by}, ${open.at}) \u2014 nothing is written; wait for it (${waitIt}) or, only if nobody is running it any more, end it (${endIt})`);
    this.name = "RunNotCurrent";
  }
};
function notCurrentRun(base, prev, runId) {
  const open = otherOpenRun(prev, runId);
  return open ? new RunNotCurrent(base, runId, open) : null;
}
function admitWrite(base, prev, runId, writer) {
  const refusal = endedRun(prev, runId) ?? (writer.run === "own" ? openRun(base, prev, runId) : null) ?? (writer.run === "named" ? notCurrentRun(base, prev, runId) : null) ?? (writer.measuring ? replacedRun(prev, runId) : null);
  if (refusal) return { refused: refusal };
  const left = writer.run === "own" ? abandonedRun(prev, runId) : null;
  return left ? { ends: left } : null;
}
var STATUS_LOCK = { waitMs: 15e3 };
function writeStatus(base, p, hooks = {}) {
  const live = liveStatusFile(base), dir = path18.dirname(base);
  const lock = inRunCache(dir, () => acquireFileLock(lockFileOfStatus(base), STATUS_LOCK));
  try {
    const prev = readStatus(base);
    const writer = hooks.writer ?? { run: "new" };
    const admission = admitWrite(base, prev, p.runId, writer);
    if (admission && "refused" in admission) throw admission.refused;
    const put = (doc2) => {
      lock.assertMine();
      inRunCache(dir, () => writeFileAtomic(live, JSON.stringify(doc2, null, 2) + "\n"));
    };
    const left = admission?.ends;
    if (left?.ownRun) {
      const o = left.ownRun;
      const endDoc = {
        ...left,
        rev: left.rev + 1,
        phase: "failed",
        at: (/* @__PURE__ */ new Date()).toISOString(),
        by: "verify-probe",
        detail: `abandoned \u2014 the probe that started it (pid ${o.pid} on ${o.host}, ${o.startedAt}) ${abandonedWhy(o)}; ended by the next probe`
      };
      put(endDoc);
      hooks.abandoned?.(endDoc);
    }
    const same = prev && prev !== "v1" && prev.runId === p.runId ? prev : null;
    lock.assertMine();
    const w = hooks.before ? { ...p, ...hooks.before() } : p;
    const pick = (k) => {
      const v = w[k] ?? (same ? same[k] : void 0);
      return v !== void 0 ? { [k]: v } : {};
    };
    const code = w.code ?? (same && (w.measuredSha256 === void 0 || w.measuredSha256 === same.measuredSha256) ? same.code : void 0);
    const cb = same?.codeBefore ?? w.codeBefore;
    const codeBefore2 = cb && w.foreignCapture !== void 0 ? { ...cb, captures: [.../* @__PURE__ */ new Set([...cb.captures ?? [], w.foreignCapture])] } : cb;
    const published = w.published !== void 0 || same && same.published ? [.../* @__PURE__ */ new Set([...same && same.published || [], ...w.published || []])].sort() : void 0;
    const failures = w.probeFailed !== void 0 ? (same?.probeFailures ?? 0) + 1 : same?.probeFailures;
    const phase = w.probeFailed !== void 0 && failures !== void 0 && failures >= PROBE_ATTEMPTS ? "failed" : w.phase;
    const detail = w.probeFailed !== void 0 && failures !== void 0 ? `${w.detail ?? ""} (${probeAttemptNote(failures, w.probeFailed)})` : w.detail ?? "";
    const ownRun = w.ownRun ?? (same && (writer.run === "own" || TERMINAL_PHASES.includes(phase)) ? same.ownRun : void 0);
    const over = writer.run === "named" && prev && prev !== "v1" && prev.runId !== p.runId ? { runId: prev.runId, phase: prev.phase, at: prev.at } : same?.replaced;
    const doc = {
      schema: STATUS_SCHEMA,
      screen: path18.basename(base),
      runId: w.runId,
      rev: same ? same.rev + 1 : 1,
      phase,
      detail,
      at: (/* @__PURE__ */ new Date()).toISOString(),
      by: w.by,
      ...pick("expectationSha256"),
      ...pick("measuredSha256"),
      ...pick("evidenceSha256"),
      ...code !== void 0 ? { code } : {},
      ...codeBefore2 !== void 0 ? { codeBefore: codeBefore2 } : {},
      ...published !== void 0 ? { published } : {},
      ...ownRun !== void 0 ? { ownRun } : {},
      ...failures !== void 0 ? { probeFailures: failures } : {},
      ...over !== void 0 ? { replaced: over } : {}
    };
    put(doc);
    hooks.after?.(doc);
    return doc;
  } finally {
    lock.release();
  }
}
function publishStatus(base, doc) {
  const { ownRun: _private, codeBefore: _local, ...durable } = doc;
  writeFileAtomic(statusFile(base), JSON.stringify(durable, null, 2) + "\n");
}
function replacedNote(doc) {
  const r = doc.replaced;
  return r && doc.rev === 1 ? `note  run ${doc.runId} replaced run ${r.runId} (ended at ${r.phase}, ${r.at}) as the screen's last run \u2014 recorded as \`replaced\` in run ${doc.runId}'s status` : null;
}
var statusRefusalOf = (e) => e instanceof LockLost ? "lost" : e instanceof LockBusy ? "busy" : "cache";
function measuredRefusedWhy(by, runId, phase = "measured") {
  if (by === "lost") return `another writer took over the status lock of run ${runId} while the probe's \`${phase}\` status write held it, so that write was not made`;
  if (by === "busy") return `another status write held the status lock of run ${runId} for the whole wait, so the probe's \`${phase}\` status write was not made`;
  return `the run cache refused the probe's \`${phase}\` status write for run ${runId}`;
}
function probeAttemptLine(doc, exit) {
  const note = probeAttemptNote(doc.probeFailures ?? 0, exit);
  return doc.phase === "failed" ? `status run ${doc.runId} failed \u2014 ${note} (a retry is a new run: --new-run)` : `status run ${doc.runId} ${doc.phase} \u2014 ${note} (--run ${doc.runId}); the next failed attempt ends it failed`;
}
function probeAttemptUncounted(o) {
  const why = o.by === "lost" ? "another writer took over the status lock while the probe held it" : o.by === "busy" ? "another status write held the status lock for the whole wait" : "the run cache refused the write";
  const rerun = `${o.exit === 3 ? "Ask the user to make a renderer available, then re-run" : "Re-run"} the probe once in this run (--run ${o.runId})`;
  const head = `status run ${o.runId} not counted \u2014 this failed attempt (exit ${o.exit}) is not in the run's status (${why}). `;
  if (o.by === "cache") {
    return head + `Until the run cache takes writes (the warning above says how), no status write of this run is recorded \u2014 a verify-screen --status write that ends it would be refused the same way. ${rerun} once it does; if that attempt fails too, end the run failed (verify-screen --status \u2026 --phase failed --run ${o.runId}) whatever its own line says`;
  }
  return head + `${rerun}; if that attempt fails too, whatever its own line says, end the run: ${scriptCmd("verify-screen")} --status ${shellArg(o.screen)} --phase failed --run ${o.runId} --detail ${shellArg(`probe exit ${o.exit} twice`)} --dir ${shellArg(o.verifyDir)}`;
}
function joinRun(base, o) {
  const log = o.log ?? ((line) => {
    console.error(line);
  });
  const probe = o.by === "verify-probe";
  const c = o.choice;
  const own = c.run === "own";
  const runId = c.run === "named" ? c.id : newRunId();
  const exp = o.expectationSha256 !== void 0 ? { expectationSha256: o.expectationSha256 } : {};
  let measuringRecorded = false, armed = false, stopped = false;
  let lastRefusal = "cache";
  const writer = () => ({ run: c.run, measuring: measuringRecorded });
  const checked = (e) => {
    log(probe ? `verify-probe: ${e.message}` : e.message);
    return { kind: "over", refusal: e, exit: 2 };
  };
  const start = admitWrite(base, o.status !== void 0 ? o.status : readStatus(base), runId, writer());
  if (start && "refused" in start) return checked(start.refused);
  const disarm = () => {
    armed = false;
    o.stops?.disarm();
  };
  const overLine = (e) => !probe ? e.message : e instanceof RunEnded ? `verify-probe: ${e.message} \u2014 it ended while this probe ran; its status is left as it is` : e instanceof RunOpen ? `verify-probe: another run opened while this probe ran; nothing is written \u2014 ${e.message}` : e instanceof RunNotCurrent ? `verify-probe: another run opened while this probe ran \u2014 ${e.message}` : `verify-probe: ${e.message}`;
  const abandoned = (d) => {
    log(`note  run ${d.runId} \u2014 ${d.detail}`);
  };
  const put = (w, hooks = {}) => {
    try {
      const doc = writeStatus(base, { ...w, runId, by: o.by }, { ...hooks, writer: writer(), ...own ? { abandoned } : {} });
      const note = replacedNote(doc);
      if (note !== null) log(note);
      return { kind: "ok", doc };
    } catch (e) {
      if (e instanceof RunEnded || e instanceof RunOpen || e instanceof RunNotCurrent || e instanceof RunReplaced) {
        log(overLine(e));
        disarm();
        return { kind: "over", refusal: e, exit: 2 };
      }
      if (!(e instanceof RunCacheUnwritable) && !(e instanceof LockBusy)) throw e;
      lastRefusal = statusRefusalOf(e);
      log(probe ? `warning  ${e.message}` : lastRefusal === "cache" ? e.message : `refused  ${e.message}`);
      return { kind: "refused", why: lastRefusal, exit: lastRefusal === "cache" ? EXIT_RUN_CACHE : 1 };
    }
  };
  const lastPhase = own ? "done" : "measured";
  const participant = {
    runId,
    own,
    get measuringRecorded() {
      return measuringRecorded;
    },
    measuring(detail) {
      const ownRun = c.run === "own" ? { ownRun: { ...thisProcess(), startedAt: (/* @__PURE__ */ new Date()).toISOString(), deadline: new Date(Date.now() + c.deadlineMs).toISOString() } } : {};
      const r = put({ phase: "measuring", detail, ...exp, ...ownRun });
      measuringRecorded = r.kind === "ok";
      if (own && measuringRecorded && o.stops) {
        armed = true;
        o.stops.arm((d) => {
          participant.stop(d);
        });
      }
      return r;
    },
    write(w, hooks) {
      return put(w, hooks);
    },
    finish(detail, files) {
      let written = false;
      const before = () => {
        const r3 = files();
        written = true;
        return r3;
      };
      const publish = (d) => {
        try {
          publishStatus(base, d);
        } catch (e) {
          log(`warning  ${statusFile(base)}: ${firstLine(e)} \u2014 the durable status is not written (the live one says done)`);
        }
      };
      const r = put({ phase: lastPhase, detail, ...exp }, { before, ...own ? { after: publish } : {} });
      disarm();
      if (r.kind !== "refused") return r;
      if (!written) {
        const now = admitWrite(base, readStatus(base), runId, writer());
        if (now && "refused" in now) return checked(now.refused);
        files();
      }
      return r;
    },
    fail(exit) {
      if (exit !== 3 && exit !== 4 || own && !measuringRecorded) return null;
      const r = put({ phase: own ? "failed" : "measuring", detail: `probe exit ${exit} \u2014 nothing written`, ...exp, ...own ? {} : { probeFailed: exit } });
      if (own) disarm();
      if (!own && r.kind === "ok" && r.doc.probeFailures !== void 0) log(probeAttemptLine(r.doc, exit));
      else if (!own && r.kind === "refused") log(probeAttemptUncounted({ runId, exit, by: r.why, screen: path18.basename(base), verifyDir: path18.resolve(path18.dirname(base)) }));
      return r;
    },
    stop(detail) {
      if (!armed || stopped) return;
      stopped = true;
      try {
        put({ phase: "failed", detail, ...exp });
      } catch (e) {
        log(`warning  run ${runId} is not ended: ${firstLine(e)}`);
      }
    },
    unrecordedWarning(outBase) {
      const outDir = path18.resolve(path18.dirname(outBase)), verifyDir = path18.resolve(path18.dirname(base));
      const findable = outDir === verifyDir || !own && outDir === path18.resolve(stageDirOf(base, runId));
      return `warning  ${outBase}.measured.json is written, but ${measuredRefusedWhy(lastRefusal, runId, lastPhase)}` + (measuringRecorded ? " \u2014 the live status still says measuring, so --compare reports the run incomplete" : " (its `measuring` write was refused too) \u2014 no live status of the run exists, so --compare will report the run as unrecorded") + `. Record it${lastRefusal === "cache" ? ", from where the run cache takes writes," : ""} with: ${scriptCmd("verify-screen")} --status ${shellArg(path18.basename(base))} --phase ${lastPhase} --run ${runId} --dir ${shellArg(verifyDir)}` + (findable ? "" : ` \u2014 after moving ${outBase}.measured.json to ${base}.measured.json (it reads the verify dir${own ? "" : " or the run's stage dir"})`);
    }
  };
  return { kind: "joined", participant };
}
function prepareStaged(stageDir, destDir) {
  let entries;
  try {
    entries = fs17.readdirSync(stageDir, { withFileTypes: true });
  } catch (e) {
    return { error: `--publish ${stageDir}: ${firstLine(e)}` };
  }
  if (canonical2(stageDir) === canonical2(destDir)) return { error: `--publish ${stageDir} is the verify directory itself \u2014 stage outside the project` };
  const files = entries.filter((d) => d.isFile()).map((d) => d.name).sort();
  const owned = files.filter(isToolOwned);
  if (owned.length) return { error: `--publish refuses ${owned.join(", ")} \u2014 expected/report/status files and migration journals are written by verify-screen itself, never copied in` };
  fs17.mkdirSync(destDir, { recursive: true });
  const suffix = tmpSuffix();
  const tmpOf = (name) => path18.join(destDir, name) + suffix;
  const abort = () => {
    for (const f of files) try {
      fs17.rmSync(tmpOf(f), { force: true });
    } catch {
    }
  };
  for (const f of files) {
    try {
      fs17.copyFileSync(path18.join(stageDir, f), tmpOf(f));
    } catch (e) {
      abort();
      return { error: `--publish: copying ${f} failed (${firstLine(e)}) \u2014 nothing was published` };
    }
  }
  return { files, tmpOf, abort, commit: () => {
    for (const f of files) renameOver(tmpOf(f), path18.join(destDir, f));
  } };
}
function runBase(screen, dir, at) {
  const asPath = dir === void 0 && /[\\/]/.test(screen);
  const verifyDir = dir ?? (asPath ? path18.dirname(screen) : VERIFY_DIR);
  const opts = { exportDir: EXPORT_DIR, planDir: PLAN_DIR, verifyDir, openSets: openRunSets(verifyDir) };
  const k = setKey(asPath ? path18.basename(screen) : screen, opts);
  if (k.status === "unresolved") {
    const open = k.legacySet !== void 0 ? readStatus(path18.join(verifyDir, k.legacySet)) : null;
    const waited = open !== null && open !== "v1" && at.kind === "wait" && at.run === open.runId;
    if (k.legacySet !== void 0 && open !== null && open !== "v1" && (waited || !TERMINAL_PHASES.includes(open.phase))) {
      const S = k.legacySet;
      const ends = at.kind === "wait" ? at.run === void 0 || at.run === open.runId : !at.newRun && at.run === open.runId && TERMINAL_PHASES.includes(at.phase);
      const once = TERMINAL_PHASES.includes(open.phase) ? "" : ` once run ${open.runId} ends,`;
      if (ends) return { base: path18.join(verifyDir, S), notes: [`note  ${S} is a legacy-named verify set \u2014${once} verify-screen --migrate renames it`] };
      const { waitIt, endIt } = runCommands(path18.join(verifyDir, S), open);
      return { error: `'${screen}' names no verify set: ${S} is a legacy-named verify set, and its run ${open.runId} is open (phase ${open.phase}) \u2014 only that run's end is written under the old name: wait for it (${waitIt}) or end it (${endIt}, or --phase done|blocked), then run verify-screen --migrate --apply` };
    }
    const name = asPath ? path18.basename(screen) : screen;
    const own = at.kind === "status" && !at.newRun && TERMINAL_PHASES.includes(at.phase) && opts.openSets.includes(name) ? readStatus(path18.join(verifyDir, name)) : null;
    if (own !== null && own !== "v1" && own.runId === at.run) {
      return { base: path18.join(verifyDir, name), notes: [`note  another verify set holds ${name}'s node \u2014 only run ${own.runId}'s end is written under ${name}`] };
    }
    return { error: [`'${screen}' names no verify set: ${k.why}`, ...k.candidates.map((c) => `  ${c.id}  ${c.name}${c.title ? ` (title: "${c.title}")` : ""}`)].join("\n") };
  }
  if (at.kind === "status" && at.newRun && k.via === "set name" && !k.existing && readStatus(path18.join(verifyDir, k.name)) === null) {
    const c = screenKey(k.nodeId, opts);
    if (c.status === "resolved" && c.stem !== k.stem) {
      const want = k.variant !== null ? `${c.stem}.${k.variant}` : c.stem;
      return { error: `'${screen}' is not node ${k.nodeId}'s verify set: the export index names the node ${JSON.stringify(c.name ?? "")}, so its set is ${want} \u2014 pass --status ${shellArg(want)}` };
    }
  }
  const legacy2 = k.legacy.length ? `legacy-named verify set(s) ${k.legacy.join(", ")} of node ${k.nodeId}` : null;
  if (legacy2 !== null && !k.existing && at.kind === "status") {
    return { error: `${legacy2}, and none named ${k.stem} \u2014 a run of ${k.name} would start a second set for the node: run ${scriptCmd("verify-screen")} --migrate --apply${dir !== void 0 ? ` --dir ${shellArg(dir)}` : ""}, then --status ${shellArg(k.name)}` };
  }
  return { base: path18.join(verifyDir, k.name), notes: legacy2 !== null ? [`note  ${legacy2} \u2014 verify-screen --migrate renames them to ${k.stem}`] : [] };
}
function checkMeasured(base, measFile, runId, sameRun, prev) {
  const exp = sha256File(setFile(base, "expected"));
  if (!exp) return { refused: `${base}.expected.json does not exist \u2014 nothing to be done against` };
  const meas = sha256File(measFile);
  if (!meas) return { refused: `${measFile} does not exist \u2014 measure first (the probe on web; on native write it with expectationSha256) (phase stays ${prev ? prev.phase : "unset"})` };
  const r = readJson(measFile, anyJson);
  if (!("doc" in r)) return { refused: `${measFile} ${r.error} \u2014 re-run the probe` };
  if (!isJsonObject(r.doc)) return { refused: `${measFile} is not a JSON object \u2014 re-run the probe` };
  const why = bindMeasured({ expectationSha256: exp, measured: r.doc, measuredSha256: meas, run: { runId, measuredSha256: sameRun?.measuredSha256 } })[0];
  if (why === void 0) return { expectationSha256: exp, measuredSha256: meas, doc: r.doc };
  const next = why.kind === "no-expectation" || why.kind === "other-expectation" ? "re-run the probe" : `${why.kind === "other-measured" ? "measured again outside this run? " : ""}re-run the probe with --run ${runId}`;
  return { refused: `${measFile}: ${measuredText(why)} \u2014 ${next}` };
}
var measuredByHand = (m) => m.probe === void 0 && m.runId === void 0;
function codeOfSet(base, plan) {
  const file = setFile(base, "expected"), r = readJson(file, isVerifyExpectation);
  return "doc" in r ? codeBefore(file, r.doc, plan !== void 0 ? path18.resolve(plan) : void 0) : null;
}
function codeOfHandMeasured(base, measured, sha, before, foreign) {
  if (!measuredByHand(measured) || isMeasuredCode(measured.code)) return void 0;
  for (const file of [liveStatusFile(base), statusFile(base)]) {
    const st = readStatusFile(file);
    if (st !== null && st !== "v1" && st.measuredSha256 === sha) return st.code;
  }
  const rep = readJson(setFile(base, "report"), isVerifyReport);
  if ("doc" in rep && rep.doc.inputs?.measuredSha256 === sha) return void 0;
  return before && foreign !== sha && !before.captures?.includes(sha) ? measuredCode(before.at) : void 0;
}
var RUN_ID = /^[\w.:-]+$/;
function statusMain(screen, f, usage) {
  try {
    return statusRun(screen, f, usage);
  } catch (e) {
    if (e instanceof RunCacheUnwritable) {
      console.error(e.message);
      return EXIT_RUN_CACHE;
    }
    throw e;
  }
}
function statusRun(screen, f, usage) {
  if (!screen) {
    console.error("--status needs the verify set: --status <Layer>__<id> --phase <phase>\n" + usage);
    return 2;
  }
  if (!isPhase(f.phase)) {
    console.error(`--status needs --phase ${STATUS_PHASES.join("|")}${f.phase !== void 0 ? ` (got '${f.phase}')` : ""}
` + usage);
    return 2;
  }
  if (f.run !== void 0 && f["new-run"]) {
    console.error("pass --run <id> or --new-run, not both\n" + usage);
    return 2;
  }
  if (f.run !== void 0 && !RUN_ID.test(f.run)) {
    console.error(`--run must be a run id (letters, digits, . : _ -), got '${f.run}'
` + usage);
    return 2;
  }
  if (f.by !== void 0 && f.by !== "agent" && f.by !== "orchestrator") {
    console.error(`--by must be agent or orchestrator (got '${f.by}')
` + usage);
    return 2;
  }
  const by = f.by === "orchestrator" ? "orchestrator" : "agent";
  const key = runBase(screen, f.dir, { kind: "status", phase: f.phase, run: f.run, newRun: !!f["new-run"] });
  if ("error" in key) {
    console.error(key.error);
    return 2;
  }
  for (const n of key.notes) console.error(n);
  const base = key.base;
  const phase = f.phase;
  const prev = readStatus(base);
  const prevV2 = prev && prev !== "v1" ? prev : null;
  let choice;
  if (f.run !== void 0) choice = { run: "named", id: f.run };
  else if (f["new-run"]) choice = { run: "new" };
  else if (prevV2 && !TERMINAL_PHASES.includes(prevV2.phase)) choice = { run: "named", id: prevV2.runId };
  else {
    console.error(`pass --run <id> or --new-run \u2014 ${prevV2 ? `the last run (${prevV2.runId}) ended at ${prevV2.phase}` : prev === "v1" ? "the status on disk is an older hand-written one" : "there is no run in progress"}, so there is nothing to continue
` + usage);
    return 2;
  }
  const joined = joinRun(base, { by, choice, status: prev });
  if (joined.kind === "over") return joined.exit;
  const run = joined.participant, runId = run.runId;
  const sameRun = prevV2 && prevV2.runId === runId ? prevV2 : null;
  const S = path18.basename(base), dir = path18.dirname(base);
  const cache = runCacheDir(dir);
  inRunCache(dir, () => {
    fs17.mkdirSync(cache, { recursive: true });
    const probe = path18.join(cache, `.w-${process.pid}`);
    fs17.writeFileSync(probe, "");
    fs17.rmSync(probe, { force: true });
  });
  const shas = {};
  const foreign = f.publish !== void 0 && canonical2(f.publish) !== canonical2(stageDirOf(base, runId)) ? sha256File(setFile(path18.join(f.publish, S), "measured")) ?? void 0 : void 0;
  if (foreign !== void 0) shas.foreignCapture = foreign;
  if (phase === "measuring") {
    const before = codeOfSet(base, f.plan);
    const captures = [base, path18.join(stageDirOf(base, runId), S)].flatMap((b) => sha256File(setFile(b, "measured")) ?? []);
    if (before) shas.codeBefore = { at: before, ...captures.length ? { captures } : {} };
  }
  if (phase === "done" || phase === "measured") {
    const staged = phase === "done" ? f.publish !== void 0 ? setFile(path18.join(f.publish, S), "measured") : null : setFile(path18.join(stageDirOf(base, runId), S), "measured");
    const measFile = staged !== null && fs17.existsSync(staged) ? staged : setFile(base, "measured");
    const checked = checkMeasured(base, measFile, runId, sameRun, prevV2);
    if ("refused" in checked) {
      console.error(`refused  ${checked.refused}`);
      return 1;
    }
    shas.expectationSha256 = checked.expectationSha256;
    shas.measuredSha256 = checked.measuredSha256;
    const code = codeOfHandMeasured(base, checked.doc, checked.measuredSha256, sameRun?.codeBefore, foreign);
    if (code) shas.code = code;
    if (!code && measuredByHand(checked.doc) && checked.doc.code === void 0 && checked.doc.mode !== "static-only")
      console.error("note  which code this file measured is not recorded \u2014 --compare will ask for another measurement when a plan lists the screen's code: in a new run, send --phase measuring before the first capture");
    if (code?.changed) console.error(`note  the code changed while the screen was being measured: ${code.changed.join(", ")} \u2014 --compare asks for another measurement when the plan it uses lists it`);
  }
  let prep;
  if (f.publish !== void 0) {
    const r = prepareStaged(f.publish, dir);
    if ("error" in r) {
      console.error(`refused  ${r.error}`);
      return 1;
    }
    prep = r;
  }
  if (phase === "done") {
    const evName = setFile(S, "evidence");
    const ev = prep?.files.includes(evName) ? sha256File(prep.tmpOf(evName)) : sameRun?.published?.includes(evName) ? sha256File(setFile(base, "evidence")) : null;
    if (ev) shas.evidenceSha256 = ev;
    else if (fs17.existsSync(setFile(base, "evidence"))) console.error(`note  ${setFile(base, "evidence")} was not published in run ${runId} \u2014 not recorded as this run's evidence`);
  }
  let wrote;
  try {
    wrote = run.write({ phase, ...f.detail !== void 0 ? { detail: f.detail } : {}, ...shas, ...prep ? { published: prep.files } : {} }, {
      after: (d) => {
        prep?.commit();
        if (phase === "done") publishStatus(base, d);
      }
    });
  } catch (e) {
    prep?.abort();
    throw e;
  }
  if (wrote.kind !== "ok") {
    prep?.abort();
    return wrote.exit;
  }
  const doc = wrote.doc;
  if (prep) console.error(`published ${prep.files.length} file(s) from ${f.publish} into ${dir}${prep.files.length ? `: ${prep.files.join(", ")}` : ""}`);
  const stage = stageDirOf(base, runId);
  if (!TERMINAL_PHASES.includes(phase)) inRunCache(dir, () => fs17.mkdirSync(stage, { recursive: true }));
  console.log(`run ${doc.runId} rev ${doc.rev}`);
  console.error(`status ${shellArg(liveStatusFile(base))}${phase === "done" ? ` (published to ${shellArg(statusFile(base))})` : ""}`);
  if (!TERMINAL_PHASES.includes(phase)) console.error(`stage  ${shellArg(stage)}`);
  return 0;
}
var seconds = (v, dflt) => {
  if (v === void 0) return dflt;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
async function waitMain(screen, f, usage) {
  if (!screen || f.run === void 0) {
    console.error("--wait needs the verify set and the run: --wait <Layer>__<id> --run <id>\n" + usage);
    return 2;
  }
  const timeout = seconds(f.timeout, 1200), stall = seconds(f.stall, 300), interval = seconds(f.interval, 2);
  if (timeout === null || stall === null || interval === null) {
    console.error("--timeout / --stall / --interval must be positive numbers of seconds\n" + usage);
    return 2;
  }
  const key = runBase(screen, f.dir, { kind: "wait", run: f.run });
  if ("error" in key) {
    console.error(key.error);
    return 2;
  }
  for (const n of key.notes) console.error(n);
  const base = key.base;
  console.error(`wait  run ${f.run} on ${liveStatusFile(base)} (then ${statusFile(base)})`);
  const t0 = Date.now();
  let lastKey = "", lastChange = Date.now(), noted = "";
  for (; ; ) {
    const unreadable2 = cacheUnreadable(base);
    if (unreadable2) {
      console.error(unreadable2.message);
      return EXIT_RUN_CACHE;
    }
    const at = readStatusAt(base);
    const st = at ? at.status : null;
    const key2 = st && st !== "v1" ? `${st.runId}#${st.rev}` : String(st);
    if (key2 !== lastKey) {
      lastKey = key2;
      lastChange = Date.now();
    }
    if (st && st !== "v1" && st.runId === f.run) {
      if (st.phase === "failed" || st.phase === "blocked") {
        console.error(`run ${st.runId} ${st.phase} (rev ${st.rev}, ${st.at})${st.detail ? `: ${st.detail}` : ""}`);
        return 1;
      }
      if (st.phase === "done") {
        const onDisk = sha256File(setFile(base, "measured"));
        const evOnDisk = st.evidenceSha256 ? sha256File(setFile(base, "evidence")) : null;
        if (st.measuredSha256 && onDisk === st.measuredSha256 && evOnDisk === (st.evidenceSha256 ?? null)) {
          const ev = st.evidenceSha256 ? ` --interactions ${shellArg(setFile(base, "evidence"))}` : "";
          console.error(`run ${st.runId} done (rev ${st.rev}, ${st.at})`);
          console.log(`${scriptCmd("verify-screen")} --compare ${shellArg(setFile(base, "expected"))} ${shellArg(setFile(base, "measured"))}${ev} --out ${shellArg(path18.dirname(base))}`);
          return 0;
        }
        const [file, sha, named] = st.measuredSha256 && onDisk === st.measuredSha256 ? [SET_FILE.evidence, evOnDisk, st.evidenceSha256] : [SET_FILE.measured, onDisk, st.measuredSha256];
        const why = `run ${st.runId} says done, but ${base}${file} ${sha ? `is not the file it names (sha ${sha.slice(0, 12)}\u2026 vs ${(named || "none").slice(0, 12)}\u2026)` : "does not exist"} \u2014 still waiting`;
        if (why !== noted) {
          console.error(`note  ${why}`);
          noted = why;
        }
      }
    } else if (st && st !== "v1" && noted !== st.runId) {
      console.error(`note  ${at ? at.file : liveStatusFile(base)} is run ${st.runId} (${st.phase}), not ${f.run} \u2014 waiting for run ${f.run}`);
      noted = st.runId;
    }
    const now = Date.now();
    if (now - t0 >= timeout * 1e3) {
      console.error(`timed out after ${timeout}s waiting for run ${f.run} (${describe2(st)})`);
      return 5;
    }
    if (now - lastChange >= stall * 1e3) {
      console.error(`stalled: ${at ? at.file : liveStatusFile(base)} has not changed for ${stall}s (${describe2(st)}) \u2014 the verifier may be stuck; check it before re-running`);
      return 5;
    }
    await sleep(Math.min(interval * 1e3, Math.max(1, timeout * 1e3 - (now - t0))));
  }
}
function cacheUnreadable(base) {
  const c = runCacheOf(path18.dirname(base));
  const checks = [[c.dir, fs17.constants.R_OK | fs17.constants.X_OK], [liveStatusFile(base), fs17.constants.R_OK]];
  for (const [p, mode] of checks) {
    try {
      fs17.accessSync(p, mode);
    } catch (e) {
      const code = errCode(e);
      if (code === "EACCES" || code === "EPERM") return new RunCacheUnwritable(c.dir, c.root, "read");
    }
  }
  return null;
}
var describe2 = (st) => st === null ? "no status file" : st === "v1" ? "an older v1 status file, not written by the tools" : `last: run ${st.runId} rev ${st.rev} ${st.phase} at ${st.at}`;

// design-to-code/verify-screen.ts
import { parseArgs as parseArgs2 } from "node:util";

// bridge/src/name-match.ts
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  let last = b.length;
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let diag = i - 1;
    let left = i;
    for (const [k, up] of row.slice(1).entries()) {
      const cur = Math.min(up + 1, left + 1, diag + (a[i - 1] === b[k] ? 0 : 1));
      next.push(cur);
      diag = up;
      left = cur;
    }
    row = next;
    last = left;
  }
  return last;
}
var MAX_CANDIDATES = 3;
function nearestNames(ref2, names, max = MAX_CANDIDATES) {
  const r = ref2.toLowerCase();
  const scored = [...new Set(names)].map((n, i) => {
    const l = n.toLowerCase();
    return { n, i, contains: l.includes(r) || r.includes(l) ? 0 : 1, d: distance(r, l) };
  });
  scored.sort((a, b) => a.contains - b.contains || a.d - b.d || a.i - b.i);
  return scored.slice(0, max).map((s) => s.n);
}
function quoteList(names) {
  return names.map((n) => "'" + n + "'").join(", ");
}

// bridge/src/component-spec.ts
var PROP_REF_FIELDS = ["characters", "visible", "mainComponent"];
var RESERVED_KEY_PREFIX = "dtwin/";
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function propRefsShape(v) {
  if (!isObj(v)) return "must be an object {characters?, visible?, mainComponent?} of the property each field follows";
  const fields = PROP_REF_FIELDS;
  for (const k of Object.keys(v)) {
    const x = v[k];
    if (x === void 0) continue;
    if (fields.indexOf(k) < 0) {
      const near2 = nearestNames(k, fields);
      return "." + k + ": not a field a property drives" + (near2.length ? "; closest: " + quoteList(near2) : "") + " (characters, visible, mainComponent)";
    }
    if (typeof x !== "string" || !x.trim()) return "." + k + " must be a property's name (as the component root's `props` declares it)";
  }
  return null;
}

// bridge/src/tree-expand.ts
var MAX_EXPANDED_BYTES = 16 * 1024 * 1024;

// bridge/src/image-spec.ts
var IMAGE_HASH = /^[0-9a-f]{40}$/;
var IMAGE_ID = /^[0-9a-f]{64}$/;
var IMAGE_BYTES_REASON = "an image is a path on disk (`file`, read by the server) or the hash of an image already in the file (`hash`); its bytes never go in a spec";
var IMAGE_BYTES_KEYS = ["data", "bytes", "base64", "src", "url"];
var isInlineOrUrl = (v) => /^\s*data:/i.test(v) || /^\s*[a-z][a-z0-9+.-]*:\/\//i.test(v);
var MAX_IMAGE_PATH = 1024;
var isBareBase64 = (v) => {
  const s = v.trim();
  return /^(iVBORw0KGgo|\/9j\/|R0lGOD)/.test(s) || s.length >= 64 && s.indexOf(".") < 0 && /^[A-Za-z0-9+/\s]+={0,2}$/.test(s);
};
function inlineImageProblem(p) {
  for (const k of IMAGE_BYTES_KEYS) if (p[k] !== void 0) return "." + k + ": " + IMAGE_BYTES_REASON;
  for (const k of ["file", "hash"]) {
    const v = p[k];
    if (typeof v === "string" && isInlineOrUrl(v)) return "." + k + ": is " + (/^\s*data:/i.test(v) ? "a data: URI" : "a URL") + "; " + IMAGE_BYTES_REASON;
  }
  const f = p.file;
  if (typeof f === "string" && isBareBase64(f)) return ".file: is base64 text, not a path; " + IMAGE_BYTES_REASON;
  if (typeof f === "string" && f.length > MAX_IMAGE_PATH) return ".file: is " + f.length + " characters, longer than a path (" + MAX_IMAGE_PATH + "); " + IMAGE_BYTES_REASON;
  return null;
}

// bridge/src/svg-expand.ts
var MAX_SVG_REFERENCED = 5e4;
var CAP = 1e9;
var FILL = 1;
var STROKE = 2;
var START = 3;
var END = 4;
var MID = 5;
var OTHER = 6;
var CLIP = 7;
var MASK = 8;
var OWN = 9;
var STRIDE = 10;
var ALL_SLOTS = 1022;
var adds = (slot) => slot === OTHER || slot === OWN;
var HIDDEN = /* @__PURE__ */ new Set(["defs", "symbol", "clipPath", "mask", "pattern", "marker", "linearGradient", "radialGradient", "filter"]);
var FREE = /* @__PURE__ */ new Set(["lineargradient", "radialgradient", "filter"]);
var NOT_PAINTED = /* @__PURE__ */ new Set(["svg", "g", "defs", "symbol", "clippath", "mask", "pattern", "marker", "lineargradient", "radialgradient", "filter", "stop", "style", "title", "desc", "metadata", "a", "switch"]);
var holder = () => ({ refs: [], pass: 0, set: 0 });
var localOf = (name) => name.slice(name.lastIndexOf(":") + 1).toLowerCase();
function slotOf(prop) {
  if (prop === "fill") return FILL;
  if (prop === "stroke") return STROKE;
  if (prop === "marker-start") return START;
  if (prop === "marker-end") return END;
  if (prop === "marker" || prop === "marker-mid") return MID;
  if (prop === "clip-path") return CLIP;
  if (/^(-webkit-)?mask(-image)?$/.test(prop)) return MASK;
  if (/^(filter|-webkit-clip-path|(-webkit-)?mask-.*)$/.test(prop)) return OWN;
  return OTHER;
}
function idsOf(ref2) {
  const id = ref2.trim();
  if (id.indexOf("%") < 0) return [id];
  try {
    return [id, decodeURIComponent(id).trim()];
  } catch {
    return [id];
  }
}
function urlIds(value) {
  const out = [];
  const re = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))/gi;
  let m;
  while ((m = re.exec(value)) !== null) {
    const t = (m[1] || m[2] || m[3] || "").replace(/^[\s"']+/, "").trim();
    if (t.charAt(0) === "#") out.push(...idsOf(t.slice(1)));
  }
  return out;
}
function vertices(prop, value) {
  const nums = (s) => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).length;
  if (prop === "points") return Math.ceil(nums(value) / 2);
  const per = { h: 1, v: 1, m: 2, l: 2, t: 2, q: 4, s: 4, c: 6, a: 5 };
  let n = 0;
  const re = /([mlhvcsqtaz])([^mlhvcsqtaz]*)/gi;
  let m;
  while ((m = re.exec(value)) !== null) n += Math.max(1, Math.ceil(nums(m[2] || "") / (per[(m[1] || "").toLowerCase()] || 1)));
  return n;
}
var PASSES = /\b(?:inherit|unset|revert|revert-layer)\b|var\s*\(/i;
var PAINT = /^(?:none|currentcolor|transparent|black|white|#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|url\(\s*(?:"#[^"]+"|'#[^']+'|#[^"'()\s]+)\s*\))$/i;
function declare(h, prop, value, sure) {
  const slot = slotOf(prop);
  if (PASSES.test(value)) h.pass |= prop === "all" ? ALL_SLOTS : 1 << slot;
  else if (sure && (slot === FILL || slot === STROKE) && ASCII.test(value) && PAINT.test(value.replace(/!\s*important\s*$/i, "").trim())) h.set |= 1 << slot;
  if (/url/i.test(value)) for (const id of urlIds(value)) h.refs.push({ slot, id });
}
var CSS_SPACE = /[ \t\r\n\f]+/;
var ASCII = /^[\x00-\x7f]*$/;
var balanced = (s) => {
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s.charAt(k);
    if (c === "(") depth++;
    else if (c === ")") {
      if (--depth < 0) return false;
    } else if (c === "[" || c === "]") return false;
  }
  return depth === 0;
};
function readCss(css, inline, on) {
  let formed = true;
  let sure = true;
  let depth = 0;
  const re = /\/\*[^]*?(?:\*\/|$)|"[^"\n]*(?:["\n]|$)|'[^'\n]*(?:['\n]|$)|url\(\s*[^"')\s][^)]*\)?|[{};]/gi;
  let buf = "";
  let from = 0;
  const flush = () => {
    const colon = buf.indexOf(":");
    if (!balanced(buf)) formed = false;
    if (colon > 0) on.decl(buf.slice(0, colon).trim().toLowerCase(), buf.slice(colon + 1), sure && ASCII.test(buf));
    buf = "";
    sure = true;
  };
  let m;
  while ((m = re.exec(css)) !== null) {
    const t = m[0];
    buf += css.slice(from, m.index);
    from = m.index + t.length;
    if (t === "{") {
      if (inline || !balanced(buf)) formed = false;
      on.open(buf, sure);
      buf = "";
      sure = true;
      depth++;
    } else if (t === "}") {
      if (--depth < 0) formed = false;
      flush();
      on.close();
    } else if (t === ";") {
      if (!inline && depth <= 0 && !/^\s*@charset/i.test(buf)) formed = false;
      flush();
    } else if (t.startsWith("/*")) {
      if (sure && /^[ \t\r\n\f]*$/.test(buf)) buf = "";
      else sure = false;
    } else {
      const last = t.charAt(t.length - 1);
      if (/^url/i.test(t) ? last !== ")" : t.length < 2 || last !== t.charAt(0)) formed = false;
      buf += t;
    }
  }
  buf += css.slice(from);
  if (!inline && (depth !== 0 || buf.trim() !== "")) formed = false;
  flush();
  return formed;
}
var MAX_SELECTOR_TESTS = 2e5;
var MAX_ANCESTOR_TESTS = 5e5;
var EXACT = /^(?:(?:[a-z]+|[a-z]*(?:[.#]-?[A-Za-z_][\w-]*)+)[ \t\r\n\f]+)?(?:[a-z]+|[a-z]*(?:[.#]-?[A-Za-z_][\w-]*)+)$/;
function namesIn(compound) {
  const own = (compound.slice(compound.lastIndexOf("|") + 1).split(":")[0] || "").replace(/^\*/, "");
  const names = own.match(/[.#][^.#]+/g) || [];
  const tag = /^[^.#]+/.exec(own);
  if (tag && !/^(from|to)$/i.test(tag[0])) names.push(tag[0].toLowerCase());
  return names;
}
function selectorsOf(prelude) {
  const out = [];
  if (/[()[\]&@%"']/.test(prelude)) return [{ names: ["*"], above: [], exact: false }];
  const list = prelude.split(",").map((s) => s.replace(/^[ \t\r\n\f]+/, "").split(CSS_SPACE).filter((p) => p !== "").join(" "));
  const exact = list.every((s) => s.length < 1e3 && EXACT.test(s));
  for (const sel of list) {
    const parts = sel.split("<!--").join(" ").split("-->").join(" ").trim().split(/([ >+~]+)/);
    const names = namesIn(parts[parts.length - 1] || "");
    const above = [];
    for (let k = 0; k + 2 < parts.length; k += 2) {
      if (/[+~]/.test(parts[k + 1] || "")) continue;
      const of = namesIn(parts[k] || "");
      if (of.length) above.push(of);
    }
    out.push({ names: names.length ? names : ["*"], above, exact });
  }
  return out;
}
function expansionProblem(els, sheets, maxDrawn) {
  const n = els.length;
  const locals = els.map((e) => localOf(e.name));
  const kids = els.map(() => []);
  const holders = els.map(holder);
  const hrefs = els.map(() => /* @__PURE__ */ new Set());
  const ids = /* @__PURE__ */ new Map();
  let marked = false;
  let sheetVertices = 0;
  const keys = /* @__PURE__ */ new Map();
  const readSheet = ({ css, plain: plain2 }) => {
    const top = holders.length;
    holders.push(holder());
    const open = [];
    const made = [[top, "*"]];
    const unsure = /* @__PURE__ */ new Set([top]);
    const formed = readCss(css, false, {
      open: (prelude, sure) => {
        if (!sure || open.length) unsure.add(holders.length);
        if (open.length) unsure.add(open[open.length - 1] || 0);
        if (/^\s*@(?!media|supports|font-face|(?:-webkit-)?keyframes)/i.test(prelude)) plain2 = false;
        open.push(holders.length);
        made.push([holders.length, prelude]);
        holders.push(holder());
      },
      close: () => {
        open.pop();
      },
      decl: (prop, value, sure) => {
        const h = holders[open.length ? open[open.length - 1] || 0 : top];
        if (h) declare(h, prop, value, sure);
        if (prop === "d") sheetVertices = Math.max(sheetVertices, vertices(prop, value));
      }
    });
    for (const [b, prelude] of made) {
      const h = holders[b];
      if (!h) continue;
      const set = plain2 && formed && !unsure.has(b) ? h.set : 0;
      if (!h.refs.length && !h.pass && !set) continue;
      selectorsOf(prelude).forEach(({ names, above, exact }) => {
        const k = names.join(" ") + "|" + above.map((a) => a.join(" ")).join("|");
        const e = keys.get(k) || { names, above, blocks: [], pass: 0, set: 0 };
        if (e.blocks[e.blocks.length - 1] === b) return;
        e.blocks.push(b);
        e.pass |= h.pass;
        if (exact) e.set |= set;
        keys.set(k, e);
      });
    }
  };
  for (const css of sheets) readSheet(css);
  let odd = false;
  const shapeText = els.map(() => []);
  for (let i = 0; i < n; i++) {
    const e = els[i], h = holders[i], links = hrefs[i], shape = shapeText[i];
    if (!e || !h || !links || !shape) continue;
    const up = kids[e.parent];
    if (up) up.push(i);
    const decl = (prop, value, sure) => {
      if (prop === "d" || prop === "points") shape.push([prop, value]);
      else declare(h, prop, value, sure);
    };
    for (const [written, value] of e.attrs) {
      const name = written.toLowerCase();
      if (name === "id" || name === "xml:id") {
        const id = value.trim();
        if (written !== "id" || id !== value) odd = true;
        const list = ids.get(id);
        if (!list) ids.set(id, [i]);
        else if (list[list.length - 1] !== i) list.push(i);
      } else if (localOf(name) === "href") {
        if (locals[i] === "a") continue;
        const target = value.trim().slice(1);
        if (locals[i] === "use" && !target.trim()) return "holds a `<" + e.name + ">` of the whole drawing (`#`), which draws itself without end (point it at the id of an element that does not hold it)";
        for (const id of idsOf(target)) links.add(id);
      } else if (name === "style") {
        const before = h.set;
        if (!readCss(value, true, { open: () => {
        }, close: () => {
        }, decl }) || written !== name) h.set = before;
      } else if (name !== "class") decl(name, value, written === name);
      else if (written !== name || !ASCII.test(value)) odd = true;
    }
  }
  for (const h of holders) if (h.refs.some((r) => r.slot === MID)) marked = true;
  let mostVertices = 1;
  const vertexCount = els.map(() => 1);
  if (marked) {
    shapeText.forEach((list, i) => {
      let v = Math.max(1, sheetVertices);
      for (const [prop, value] of list) v = Math.max(v, vertices(prop, value));
      vertexCount[i] = v + 1;
      mostVertices = Math.max(mostVertices, v + 1);
    });
  }
  const matches = els.map(() => []);
  const keyBase = holders.length * STRIDE;
  const keyBlocks = [];
  if (keys.size) {
    const rulesBy = /* @__PURE__ */ new Map();
    keys.forEach((k) => {
      const first = k.names[0] || "*";
      const list = rulesBy.get(first) || [];
      list.push({ node: keyBase + keyBlocks.length * STRIDE, pass: k.pass, set: odd ? 0 : k.set, names: k.names, above: k.above });
      rulesBy.set(first, list);
      keyBlocks.push(k.blocks);
    });
    const namesOf = els.map((e, i) => {
      const names = /* @__PURE__ */ new Set(["*", locals[i] || ""]);
      for (const [written, value] of e.attrs) {
        const name = written.toLowerCase();
        if (name === "class") for (const c of value.split(CSS_SPACE)) names.add("." + c);
        else if (name === "id" || name === "xml:id") names.add("#" + value).add("#" + value.trim());
      }
      return names;
    });
    const testsBy = /* @__PURE__ */ new Map();
    rulesBy.forEach((list, name) => {
      testsBy.set(name, list.reduce((sum, r) => sum + r.names.length, 0));
    });
    let tests = 0;
    for (const names of namesOf) names.forEach((name) => {
      tests += testsBy.get(name) || 0;
    });
    if (tests <= MAX_SELECTOR_TESTS) {
      const under = /* @__PURE__ */ new Map();
      let left = MAX_ANCESTOR_TESTS;
      let guessed = false;
      const hasAbove = (i, compound) => {
        const k = compound.join(" ");
        let has = under.get(k);
        if (!has) {
          left -= n * compound.length;
          if (left < 0) {
            guessed = true;
            return true;
          }
          has = new Uint8Array(n);
          for (let j = 1; j < n; j++) {
            const p = (els[j] || { parent: 0 }).parent;
            const names = namesOf[p];
            if (has[p] || names && compound.every((x) => names.has(x))) has[j] = 1;
          }
          under.set(k, has);
        }
        return has[i] === 1;
      };
      namesOf.forEach((names, i) => names.forEach((name) => {
        for (const r of rulesBy.get(name) || []) if (r.names.every((x) => names.has(x)) && r.above.every((a) => hasAbove(i, a))) (matches[i] || []).push(r);
      }));
      if (guessed) for (const list of matches) for (let k = 0; k < list.length; k++) {
        const r = list[k];
        if (r) list[k] = { node: r.node, pass: r.pass, set: 0 };
      }
    } else {
      const merged = /* @__PURE__ */ new Map();
      const blocksOf = keyBlocks.splice(0);
      rulesBy.forEach((list, name) => {
        const blocks = /* @__PURE__ */ new Set();
        let pass = 0;
        for (const r of list) {
          pass |= r.pass;
          for (const b of blocksOf[(r.node - keyBase) / STRIDE] || []) blocks.add(b);
        }
        merged.set(name, { node: keyBase + keyBlocks.length * STRIDE, pass, set: 0, names: [name], above: [] });
        keyBlocks.push(Array.from(blocks));
      });
      namesOf.forEach((names, i) => names.forEach((name) => {
        const r = merged.get(name);
        if (r) (matches[i] || []).push(r);
      }));
    }
  }
  const idBase = keyBase + keyBlocks.length * STRIDE;
  const idAt = /* @__PURE__ */ new Map();
  const idNames = [];
  const idHolders = [];
  ids.forEach((list, name) => {
    idAt.set(name, idBase + idNames.length * 2);
    idNames.push(name);
    idHolders.push(list);
  });
  const total = idBase + idNames.length * 2;
  const cost = new Float64Array(total);
  const drawn = new Float64Array(total);
  const state = new Uint8Array(total);
  const painted = (i) => {
    const l = locals[i] || "";
    return !NOT_PAINTED.has(l) && l.slice(0, 2) !== "fe";
  };
  const refNodes = (h, slot) => {
    const out = /* @__PURE__ */ new Set();
    if (h) {
      for (const r of h.refs) if (r.slot === slot) {
        const at = idAt.get(r.id);
        if (at !== void 0) out.add(at + 1);
      }
    }
    return Array.from(out);
  };
  const linkNodes = (i) => {
    const out = [];
    (hrefs[i] || /* @__PURE__ */ new Set()).forEach((id) => {
      const at = idAt.get(id);
      if (at !== void 0) out.push(at);
    });
    return out;
  };
  const needs = (node) => {
    if (node >= idBase) {
      const k = node - idBase;
      const list = idHolders[k >> 1] || [];
      return (k & 1 ? list.filter((i2) => !FREE.has(locals[i2] || "")) : list).map((i2) => i2 * STRIDE);
    }
    const slot = node % STRIDE;
    if (node >= keyBase) return (keyBlocks[(node - keyBase - slot) / STRIDE] || []).map((b) => b * STRIDE + slot);
    const i = (node - slot) / STRIDE;
    const h = holders[i];
    if (slot) {
      const out2 = refNodes(h, slot);
      if (i >= n || !h) return out2;
      let pass = h.pass, set = h.set;
      for (const k of matches[i] || []) {
        out2.push(k.node + slot);
        pass |= k.pass;
        set |= k.set;
      }
      const parent = (els[i] || { parent: -1 }).parent;
      const bit = 1 << slot;
      if (parent >= 0 && (pass & bit || slot <= OTHER && !(set & bit))) out2.push(parent * STRIDE + slot);
      return out2;
    }
    const out = (kids[i] || []).map((k) => k * STRIDE).concat(linkNodes(i), node + CLIP, node + MASK, node + OWN);
    if (painted(i)) for (let s = FILL; s <= OTHER; s++) out.push(node + s);
    return out;
  };
  const finish = (node, deps) => {
    const at = (x) => cost[x] || 0;
    let c = 0, d = 0;
    if (node >= idBase) for (const x of deps) {
      c = Math.max(c, at(x));
      d = Math.max(d, drawn[x] || 0);
    }
    else if (node >= n * STRIDE || node % STRIDE) {
      const block = node >= n * STRIDE && node < keyBase;
      const own = block ? deps.length : node < n * STRIDE ? refNodes(holders[(node - node % STRIDE) / STRIDE], node % STRIDE).length : 0;
      let most = 0;
      deps.forEach((x, k) => {
        if (k < own || adds(node % STRIDE)) c += at(x);
        else most = Math.max(most, at(x));
      });
      c = Math.max(c, most);
    } else {
      const i = node / STRIDE;
      let links = 0;
      for (const x of linkNodes(i)) {
        links += at(x);
        if (locals[i] === "use") d += drawn[x] || 0;
      }
      d += 1;
      for (const k of kids[i] || []) {
        c += at(k * STRIDE);
        if (!HIDDEN.has((els[k] || { name: "" }).name.split(":").pop() || "")) d += drawn[k * STRIDE] || 0;
      }
      c += at(node + CLIP) + at(node + MASK) + at(node + OWN);
      if (!painted(i)) c += 1 + links;
      else {
        const paint = 1 + at(node + FILL) + at(node + STROKE) + at(node + OTHER);
        const ends = at(node + START) + at(node + END), mid = at(node + MID);
        c += locals[i] === "use" ? (1 + links) * (paint + ends + mid * mostVertices) : (1 + links + ends + mid * (vertexCount[i] || 1)) * paint;
      }
    }
    cost[node] = Math.min(c, CAP);
    drawn[node] = Math.min(d, CAP);
    state[node] = 2;
  };
  const stack = [{ node: 0, deps: needs(0), next: 0 }];
  state[0] = 1;
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (!top) break;
    const dep = top.deps[top.next++];
    if (dep === void 0) {
      finish(top.node, top.deps);
      stack.pop();
      continue;
    }
    if (state[dep] === 2) continue;
    if (state[dep] === 1) {
      let id = "";
      for (let k = stack.length - 1; k >= 0; k--) {
        const node = (stack[k] || top).node;
        if (node >= idBase) {
          id = idNames[node - idBase >> 1] || "";
          break;
        }
        if (node === dep) break;
      }
      if (!id && dep >= idBase) id = idNames[dep - idBase >> 1] || "";
      return "holds a reference cycle: `#" + (id.length > 40 ? id.slice(0, 40) + "\u2026" : id) + "` is drawn inside itself (point the `<use>`, link or `url(#\u2026)` at an element that does not hold it" + (keys.size ? "; if only a style rule makes it look so, put its paint on the elements themselves" : "") + ")";
    }
    state[dep] = 1;
    stack.push({ node: dep, deps: needs(dep), next: 0 });
  }
  if ((drawn[0] || 0) > maxDrawn) return "draws more than " + maxDrawn + " elements once every `<use>` is expanded (use fewer copies, or split the drawing)";
  if ((cost[0] || 0) > MAX_SVG_REFERENCED) return "draws more than " + MAX_SVG_REFERENCED + " elements once every reference is followed (its copies, patterns, masks, clips and markers repeat each other: use fewer, or flatten them)";
  return null;
}

// bridge/src/svg-spec.ts
var MAX_SVG_CHARS = 256 * 1024;
var MAX_SVG_ELEMENTS = 5e3;
var MAX_BATCH_SVG_CHARS = 2 * 1024 * 1024;
var REFUSED_ELEMENTS = {
  script: "a script (a write never runs code)",
  foreignobject: "foreign content (HTML inside an SVG)",
  image: 'a picture inside the SVG (a picture is an image paint: `fills: [{type: "image", file}]`)',
  feimage: "a filter picture (it can load a file or a link)",
  iframe: "an embedded page",
  embed: "embedded content",
  object: "embedded content",
  audio: "media",
  video: "media",
  canvas: "a canvas",
  handler: "an event handler",
  listener: "an event listener",
  set: "an animation (Figma draws one still frame; an animation can also set a link)",
  animate: "an animation (Figma draws one still frame; an animation can also set a link)",
  animatemotion: "an animation (Figma draws one still frame)",
  animatetransform: "an animation (Figma draws one still frame)",
  animatecolor: "an animation (Figma draws one still frame)",
  discard: "an animation element",
  link: "a link to another file",
  meta: "a page's metadata (it can load another page)",
  base: "a base address (it moves every link)"
};
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|lt|gt|amp|quot|apos);?/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "amp") return "&";
    if (k === "quot") return '"';
    if (k === "apos") return "'";
    const code = k.charAt(1) === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return isFinite(code) && code > 0 && code <= 1114111 ? String.fromCharCode(code > 65535 ? 65533 : code) : m;
  });
}
function entityProblem(raw) {
  const re = /&([a-z][a-z0-9]*);/gi;
  let m;
  while ((m = re.exec(raw)) !== null) if (!/^(lt|gt|amp|quot|apos)$/i.test(m[1] || "")) return "an entity XML does not define (`" + (m[0].length > 40 ? m[0].slice(0, 40) + "\u2026" : m[0]) + "`; write the character itself)";
  return null;
}
function cssProblem(css) {
  if (css.indexOf("\\") >= 0) return "a CSS escape (`\\`) in a style (it can hide a link)";
  if (/@import/i.test(css)) return "a CSS `@import` (it loads another file)";
  if (/image-set\(|cross-fade\(|\b(image|src)\(\s*["']/i.test(css)) return "a CSS image function (it can load another file)";
  if (/expression\s*\(|-moz-binding|behavior\s*:/i.test(css)) return "a CSS expression or binding (code)";
  return null;
}
function linkProblem(text) {
  const re = /url\s*\(\s*(['"]?)\s*([^'")\s]*)/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const target = m[2] || "";
    if (/^#xpointer\(/i.test(target)) return "a `url(#xpointer\u2026)` (name the element by its id: `url(#id)`)";
    if (target.charAt(0) !== "#") return "a `url(" + (target.length > 40 ? target.slice(0, 40) + "\u2026" : target) + ")` outside the drawing (only `url(#id)` of an element in it)";
  }
  return null;
}
function attrProblem(name, value) {
  const colon = name.lastIndexOf(":");
  const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
  if (local.indexOf("on") === 0) return "an event handler (`" + name + "`)";
  if (local === "base" && colon >= 0) return "`" + name + "` (it moves every link of the drawing to another address; remove it)";
  if (local === "srcset") return "`" + name + "` (it loads another file)";
  if (local === "href" || local === "src") {
    const v = value.trim();
    if (/^#\s*xpointer\s*\(/i.test(v)) return "`" + name + "` by xpointer (name the element by its id: `#id`)";
    if (v.charAt(0) !== "#") return "`" + name + "` to " + (/^data:/i.test(v) ? "a data: URI" : v.length > 40 ? "'" + v.slice(0, 40) + "\u2026'" : "'" + v + "'") + ", outside the drawing (only `#id` of an element in it)";
  }
  return cssProblem(value) || linkProblem(value);
}
function plainSheet(e) {
  return e !== void 0 && e.name === "style" && e.attrs.every(([k, v]) => k === "xmlns" || k === "id" || k === "type" && (v === "text/css" || v === ""));
}
var isSpace = (c) => c === " " || c === "	" || c === "\n" || c === "\r";
var NAME = /^[A-Za-z_][\w:.-]*/;
function parseSvg(svg) {
  const bad = (problem) => ({ problem });
  if (typeof svg !== "string") return bad("must be SVG markup (a string starting `<svg`)");
  if (!svg.trim()) return bad("is empty");
  if (svg.length > MAX_SVG_CHARS) return bad("is " + svg.length + " characters; an SVG node takes at most " + MAX_SVG_CHARS + " (simplify the drawing, or split it)");
  const s = svg.charAt(0) === "\uFEFF" ? svg.slice(1) : svg;
  let i = 0;
  while (i < s.length && isSpace(s.charAt(i))) i++;
  if (s.startsWith("<?xml", i) && isSpace(s.charAt(i + 5))) {
    const end = s.indexOf("?>", i + 5);
    if (end < 0) return bad("has an XML declaration that is never closed");
    i = end + 2;
  }
  const open = [];
  const root = /* @__PURE__ */ Object.create(null);
  let sawRoot = false;
  const els = [];
  const parents = [];
  const sheets = [];
  let foreign = false;
  let style = null;
  let textFrom = i;
  for (; ; ) {
    const lt = s.indexOf("<", i);
    const text = s.slice(textFrom, lt < 0 ? s.length : lt);
    if (!open.length) {
      for (let k = 0; k < text.length; k++) if (!isSpace(text.charAt(k))) return bad(sawRoot ? "holds text after the root `</svg>`" : "does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
    } else if (style !== null) {
      const p = entityProblem(text);
      if (p !== null) return bad("holds " + p + " in a `<style>`");
      style += decodeEntities(text);
    }
    if (lt < 0) break;
    if (s.startsWith("<!--", lt)) {
      const end = s.indexOf("-->", lt + 4);
      if (end < 0) return bad("has a comment that is never closed");
      if (style !== null) {
        const hidden = s.slice(lt + 4, end);
        const c = cssProblem(hidden) || linkProblem(hidden);
        if (c !== null) return bad("holds " + c + " in a comment inside `<style>` (remove the comment)");
      }
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", lt)) {
      if (!open.length) return bad("has a CDATA section outside the `<svg>` element");
      const end = s.indexOf("]]>", lt + 9);
      if (end < 0) return bad("has a CDATA section that is never closed");
      if (style !== null) style += s.slice(lt + 9, end);
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<?", lt)) return bad("holds a processing instruction (only a leading `<?xml \u2026?>` is taken)");
    if (s.startsWith("<!", lt)) return bad("holds a DOCTYPE or ENTITY declaration (refused: an entity can expand without end or name a file)");
    if (s.charAt(lt + 1) === "/") {
      const end = s.indexOf(">", lt + 2);
      if (end < 0) return bad("has a closing tag that is never closed");
      const name2 = s.slice(lt + 2, end).trim();
      const top = open.pop();
      parents.pop();
      if (top !== name2) return bad("has `</" + name2 + ">` where " + (top === void 0 ? "nothing is open" : "`<" + top + ">` is open") + " (it closes the wrong element)");
      if (style !== null) {
        const c = cssProblem(style) || linkProblem(style);
        if (c !== null) return bad("holds " + c);
        sheets.push({ css: style, plain: plainSheet(els[els.length - 1]) });
        style = null;
      }
      i = textFrom = end + 1;
      continue;
    }
    const nm = NAME.exec(s.slice(lt + 1, lt + 201));
    if (!nm) return bad("has a `<` that starts no tag (write it `&lt;`)");
    const name = nm[0];
    if (sawRoot && !open.length) return bad("holds content after the root `</svg>`");
    if (!sawRoot && name !== "svg") return bad("does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
    if (style !== null) return bad("holds `<" + name + ">` inside a `<style>` (a style holds CSS text only: move the element out, or write a `<` of the CSS as `&lt;`)");
    const colon = name.lastIndexOf(":");
    const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
    if (els.length >= MAX_SVG_ELEMENTS) return bad("has more than " + MAX_SVG_ELEMENTS + " elements (simplify the drawing, or split it)");
    const why = Object.prototype.hasOwnProperty.call(REFUSED_ELEMENTS, local) ? REFUSED_ELEMENTS[local] : void 0;
    if (why !== void 0) return bad("holds `<" + name + ">`: " + why);
    const attrs = [];
    const parent = parents[parents.length - 1];
    els.push({ name, parent: parent === void 0 ? -1 : parent, attrs });
    const seen = /* @__PURE__ */ Object.create(null);
    let j = lt + 1 + name.length;
    let closed = false;
    let selfClosed = false;
    while (j < s.length) {
      const before = j;
      while (j < s.length && isSpace(s.charAt(j))) j++;
      const c = s.charAt(j);
      if (c === ">") {
        closed = true;
        j++;
        break;
      }
      if (c === "/" && s.charAt(j + 1) === ">") {
        closed = true;
        selfClosed = true;
        j += 2;
        break;
      }
      if (j === before) return bad("has a tag `<" + name + ">` that is not well-formed XML near character " + j + " (attributes are separated by white space)");
      const an = NAME.exec(s.slice(j, j + 201));
      if (!an) return bad("has a tag `<" + name + ">` that is not well-formed XML near character " + j);
      const attr = an[0];
      j += attr.length;
      while (j < s.length && isSpace(s.charAt(j))) j++;
      if (s.charAt(j) !== "=") return bad("has an attribute `" + attr + "` on `<" + name + ">` with no value (XML gives every attribute a quoted value)");
      j++;
      while (j < s.length && isSpace(s.charAt(j))) j++;
      const q = s.charAt(j);
      if (q !== '"' && q !== "'") return bad("has an unquoted value for `" + attr + "` on `<" + name + ">` (XML quotes every value)");
      const endQ = s.indexOf(q, j + 1);
      if (endQ < 0) return bad("has a value for `" + attr + "` that is never closed");
      const raw = s.slice(j + 1, endQ);
      if (raw.indexOf("<") >= 0) return bad("has a `<` in the value of `" + attr + "` on `<" + name + ">` (write it `&lt;`)");
      if (seen[attr]) return bad("gives `" + attr + "` twice on `<" + name + ">`");
      seen[attr] = true;
      const value = decodeEntities(raw);
      attrs.push([attr, value]);
      if (attr === "xmlns" && value !== "http://www.w3.org/2000/svg") foreign = true;
      const p = entityProblem(raw) || attrProblem(attr, value);
      if (p !== null) return bad("holds " + p + " on `<" + name + ">`");
      if (!sawRoot) Object.defineProperty(root, attr, { value, enumerable: true, writable: true, configurable: true });
      j = endQ + 1;
    }
    if (!closed) return bad("has a tag `<" + name + ">` that is never closed");
    sawRoot = true;
    if (!selfClosed) {
      open.push(name);
      parents.push(els.length - 1);
      if (local === "style") style = "";
    }
    i = textFrom = j;
  }
  if (!sawRoot) return bad("does not start with an `<svg>` element (optionally after `<?xml \u2026?>` and comments)");
  if (open.length) return bad("has `<" + (open[open.length - 1] || "svg") + ">` that is never closed (it does not end with `</svg>`)");
  const expanded = expansionProblem(els, foreign ? sheets.map(({ css }) => ({ css, plain: false })) : sheets, MAX_SVG_ELEMENTS);
  if (expanded !== null) return bad(expanded);
  return { root };
}
function svgProblem(svg) {
  const r = parseSvg(svg);
  return "problem" in r ? r.problem : null;
}

// bridge/src/gradient-spec.ts
var GRADIENT_KINDS = ["GRADIENT_LINEAR", "GRADIENT_RADIAL", "GRADIENT_ANGULAR", "GRADIENT_DIAMOND"];
var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isNum2 = (v) => typeof v === "number" && Number.isFinite(v);
var isGradientKind = (v) => typeof v === "string" && GRADIENT_KINDS.indexOf(v) >= 0;
function gradientKindWord(kind) {
  return kind === "GRADIENT_LINEAR" ? "linear" : kind === "GRADIENT_RADIAL" ? "radial" : kind === "GRADIENT_ANGULAR" ? "angular" : kind === "GRADIENT_DIAMOND" ? "diamond" : "";
}
function gradientStopsProblem(v) {
  if (!Array.isArray(v)) return "must be a list of stops ({pos, color}), at least 2";
  if (v.length < 2) return "has " + v.length + " stop" + (v.length === 1 ? "" : "s") + "; a gradient needs at least 2 (for one colour, write a solid paint)";
  let before = -Infinity;
  for (let i = 0; i < v.length; i++) {
    const s = v[i];
    const at = "[" + i + "]";
    if (!isObj2(s)) return at + " must be a stop object {pos, color}";
    for (const k of Object.keys(s)) {
      if (s[k] === void 0 || k === "pos" || k === "color") continue;
      if (k === "tokens") return at + ".tokens: a gradient stop cannot be bound to a variable yet; give its `color`";
      return at + "." + k + ": not a field of a gradient stop (`pos` and `color` are)";
    }
    if (s.pos === void 0) return at + " is missing pos (where the stop is, from 0 to 1)";
    if (s.color === void 0) return at + " is missing color (a hex colour)";
    if (!isNum2(s.pos) || s.pos < 0 || s.pos > 1) return at + ".pos must be a number from 0 to 1";
    if (s.pos < before) return at + ".pos (" + s.pos + ") is before the stop ahead of it (" + before + "); stops go in order";
    if (!parseHexColor(s.color)) return at + ".color is not " + HEX_COLOR_HINT;
    before = s.pos;
  }
  return null;
}
function isGradientTransform(v) {
  return Array.isArray(v) && v.length === 2 && v.every((row) => Array.isArray(row) && row.length === 3 && row.every(isNum2));
}
function gradientTransformProblem(v) {
  if (!isGradientTransform(v)) return "must be two rows of three numbers, [[a, b, c], [d, e, f]] (Figma's gradient transform; [[1, 0, 0], [0, 1, 0]] runs left to right)";
  const [[a, b], [d, e]] = v;
  if (Math.abs(a * e - b * d) < 1e-9) return "has no inverse (its two rows point the same way), so it places no gradient";
  return null;
}
var anchors = (kind) => kind === "GRADIENT_LINEAR" ? [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }] : [{ x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.5, y: 1 }];
function handlesOf(kind, transform, box) {
  if (gradientTransformProblem(transform) !== null) return null;
  const [[a, b, c], [d, e, f]] = transform;
  const det = a * e - b * d;
  const at = (g) => {
    const x = g.x - c, y = g.y - f;
    return { x: (e * x - b * y) / det * box.w, y: (a * y - d * x) / det * box.h };
  };
  const [g0, g1, g2] = anchors(kind);
  return { start: at(g0), end: at(g1), width: at(g2) };
}

// bridge/src/tree-spec.ts
var NUMBER_TOKEN_FIELDS = [
  "itemSpacing",
  "counterAxisSpacing",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "topLeftRadius",
  "topRightRadius",
  "bottomRightRadius",
  "bottomLeftRadius",
  "width",
  "height",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "strokeWeight",
  "strokeTopWeight",
  "strokeRightWeight",
  "strokeBottomWeight",
  "strokeLeftWeight",
  "opacity"
];
var MAX_TEXT_RUNS = 500;
var MAX_KEY_LENGTH = 200;
var NOT_YET = { refuse: "" };
var refuse = (why) => ({ refuse: why });
var isRefuse = (r) => typeof r !== "function";
var isObj3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isNum3 = (v) => typeof v === "number" && Number.isFinite(v);
var str2 = (v) => typeof v === "string" ? null : "must be a string";
var num2 = (v) => isNum3(v) ? null : "must be a number";
var nonNeg = (v) => isNum3(v) && v >= 0 ? null : "must be a number \u2265 0";
var MIN_SIZE = 0.01;
var size = (v) => isNum3(v) && v >= MIN_SIZE ? null : "must be a number \u2265 " + MIN_SIZE;
var nonEmpty = (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be a non-empty string";
var count = (v) => isNum3(v) && Number.isInteger(v) && v >= 1 ? null : "must be a whole number \u2265 1";
var positive = (v) => isNum3(v) && v > 0 ? null : "must be a number > 0 (leave it out for no limit)";
var unit = (v) => isNum3(v) && v >= 0 && v <= 1 ? null : "must be a number from 0 to 1";
var trueOnly = (v) => v === true ? null : "must be true (omit it for false)";
var oneOf = (...vals) => (v) => typeof v === "string" && vals.includes(v) ? null : "must be one of " + vals.join(" | ");
var hex = (v) => parseHexColor(v) ? null : "is not " + HEX_COLOR_HINT;
var fourNums = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => isNum3(n) && n >= 0) ? null : "must be four numbers \u2265 0 [top, right, bottom, left]";
var firstOr = (list) => {
  for (const e of list) if (e !== null) return e;
  return null;
};
var objOf = (rules) => (v) => isObj3(v) ? firstOr(objectProblems(v, rules, "")) : "must be an object";
var LAYOUT_RULES = {
  display: (v) => v === "flex" ? null : v === "grid" ? "'grid' cannot be written yet (flex can)" : 'must be "flex"',
  mode: oneOf("absolute"),
  width: size,
  height: size,
  flexDirection: oneOf("row", "column"),
  gap: num2,
  padding: fourNums,
  justifyContent: oneOf("flex-start", "center", "flex-end", "space-between", "space-evenly", "space-around"),
  alignItems: oneOf("flex-start", "center", "flex-end", "baseline"),
  flexWrap: oneOf("wrap"),
  rowGap: nonNeg,
  columnGap: nonNeg,
  alignContent: oneOf("space-between"),
  reverseZ: trueOnly,
  inferred: refuse("it says the read guessed the auto-layout; a write sets a real one"),
  columns: refuse("grid layout cannot be written yet"),
  rows: refuse("grid layout cannot be written yet"),
  columnSizes: refuse("grid layout cannot be written yet"),
  rowSizes: refuse("grid layout cannot be written yet"),
  autoFlow: refuse("grid layout cannot be written yet"),
  autoTracks: refuse("grid layout cannot be written yet")
};
var LENGTH = (units, value = num2) => (v) => {
  if (!isObj3(v)) return "must be an object {unit, value}";
  const bad = objOf({ unit: oneOf(...units), value })(v);
  if (bad !== null) return bad;
  return v.unit === void 0 ? "is missing unit" : v.value === void 0 ? "is missing value" : null;
};
var FONT_RULES = {
  size: (v) => v === "mixed" ? "'mixed' cannot be written (one size per text node)" : isNum3(v) && v >= 1 ? null : "must be a number \u2265 1",
  family: nonEmpty,
  weight: nonEmpty,
  color: hex,
  align: oneOf("left", "center", "right", "justified"),
  valign: oneOf("center", "bottom"),
  lineHeight: (v) => {
    if (!isObj3(v) || v.unit !== "auto") return LENGTH(["px", "percent"], nonNeg)(v);
    const extra = Object.keys(v).filter((k) => k !== "unit" && v[k] !== void 0);
    return extra.length ? "." + extra[0] + ': not a field of an `auto` line height (it is `{unit:"auto"}` alone)' : null;
  },
  letterSpacing: LENGTH(["px", "percent"]),
  case: oneOf("upper", "lower", "title", "small_caps", "small_caps_forced"),
  decoration: oneOf("underline", "strikethrough"),
  // The read writes it on every text; it follows the style named in `weight`, so it is accepted and sets nothing.
  // No upper bound: Figma takes a `wght` axis past 1000 (seen live: 5000) and the read then writes that weight.
  weightValue: (v) => isNum3(v) && v > 0 ? null : "must be a number > 0 (it follows `weight`, and sets nothing)",
  variationSettings: (v) => {
    if (!isObj3(v)) return 'must be an object of axis tag \u2192 number, e.g. {"wght": 560}';
    for (const [k, x] of Object.entries(v)) if (!isNum3(x)) return "." + k + " must be a number";
    return null;
  },
  // The read writes it on an italic text; italic is part of the style name in `weight`, so it is accepted and sets nothing.
  fontStyle: (v) => v === "italic" ? null : 'must be "italic" (it follows `weight`, which names the italic style, e.g. "Italic"; it sets nothing)',
  decorationStyle: NOT_YET,
  decorationColor: NOT_YET,
  decorationThickness: NOT_YET,
  decorationOffset: NOT_YET,
  decorationSkipInk: NOT_YET,
  openType: NOT_YET,
  openTypeOff: NOT_YET,
  paragraphSpacing: NOT_YET,
  paragraphIndent: refuse("give it on the paragraph's runs (`runs[].paragraphIndent`)"),
  listSpacing: NOT_YET,
  leadingTrim: NOT_YET,
  textWrap: NOT_YET,
  hangingList: NOT_YET,
  hangingPunctuation: NOT_YET
};
var WHOLE_TEXT = refuse("it is the whole text's: set it on the node's `font`");
var RUN_FONT_RULES = {
  ...FONT_RULES,
  align: WHOLE_TEXT,
  valign: WHOLE_TEXT,
  paragraphSpacing: WHOLE_TEXT,
  paragraphIndent: WHOLE_TEXT,
  listSpacing: WHOLE_TEXT,
  leadingTrim: WHOLE_TEXT,
  textWrap: WHOLE_TEXT,
  hangingList: WHOLE_TEXT,
  hangingPunctuation: WHOLE_TEXT,
  decoration: oneOf("underline", "strikethrough", "none")
};
var MAX_HREF = 2048;
var href = (v) => typeof v !== "string" || !v.trim() ? "must be a non-empty URL" : /\s/.test(v) ? "must be a URL without spaces" : v.length > MAX_HREF ? "must be at most " + MAX_HREF + " characters" : null;
var listType = oneOf("ordered", "unordered");
var indent = (v) => isNum3(v) && Number.isInteger(v) && v >= 0 ? null : "must be a whole number \u2265 0 (the paragraph's nesting level)";
var LINK_NODE = refuse("a link to a layer cannot be written yet; give `href` (a URL)");
var runFills = (v) => typeof v === "string" ? ref(v) : Array.isArray(v) && v.length === 1 ? ref(v[0]) : "must be a colour variable's name, key or id (one: a run has one paint)";
var RUN_RULES = {
  text: (v) => typeof v === "string" && v.length > 0 ? null : "must be a non-empty string (the run's characters)",
  font: objOf(RUN_FONT_RULES),
  href,
  linkNode: LINK_NODE,
  list: listType,
  indent,
  textStyle: nonEmpty,
  // a reference (`ref`, defined below)
  fills: refuse("a run is painted with one solid here: give `font.color`, or bind `tokens.fills`; a gradient or image goes on the whole text's `fills`"),
  fillStyle: refuse("bind the run's colour to a variable instead: `tokens.fills`"),
  tokens: (v) => {
    if (!isObj3(v)) return "must be an object {fills: colour variable}";
    for (const k of Object.keys(v)) {
      if (v[k] === void 0) continue;
      if (k !== "fills") return "." + k + ": a run's " + k + " cannot be bound to a variable yet; name a text style in `textStyle` (only `fills`, the run's colour, can be bound)";
      const bad = runFills(v[k]);
      if (bad !== null) return ".fills " + bad;
    }
    return null;
  },
  textWrap: NOT_YET,
  paragraphSpacing: NOT_YET,
  paragraphIndent: nonNeg,
  // The read writes it on a styled run: what differs from the style, which the run's own font says. Accepted, sets nothing.
  textStyleOverrides: (v) => Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings (it follows the run's font, and sets nothing)"
};
var runsShape = (v) => {
  if (!Array.isArray(v) || !v.length) return "must be a non-empty list of runs ({text, font?, href?, list?, \u2026})";
  if (v.length > MAX_TEXT_RUNS) return "has more than " + MAX_TEXT_RUNS + " runs";
  for (const [i, r] of v.entries()) if (!isObj3(r)) return "[" + i + "] must be a run object {text, \u2026}";
  return null;
};
var SIDES = { top: nonNeg, right: nonNeg, bottom: nonNeg, left: nonNeg };
var STROKE_RULES = {
  colors: (v) => Array.isArray(v) && v.length > 0 ? firstOr(v.map(hex)) : "must be a non-empty list of hex colours",
  weight: nonNeg,
  weights: objOf(SIDES),
  align: oneOf("inside", "outside", "center"),
  paints: refuse("only solid stroke `colors` can be written yet"),
  // The read writes `{profile:"uniform"}` on an ordinary stroke: that default is accepted (it sets nothing); a taper is not yet.
  order: refuse("it is read-only (how a mixed stroke stacks)"),
  variableWidth: (v) => isObj3(v) && v.profile === "uniform" && Object.keys(v).every((k) => k === "profile") ? null : 'only the default {profile:"uniform"} can be written yet (a tapered or custom-width stroke cannot)',
  dash: NOT_YET,
  cap: NOT_YET,
  join: NOT_YET,
  miter: NOT_YET,
  complex: NOT_YET
};
var BOX_RULES2 = {
  w: size,
  h: size,
  // The read's page coordinates of the node's own `x`/`y` (written alongside them): accepted, and they set nothing.
  x: num2,
  y: num2
};
var RADIUS_RULES = { tl: nonNeg, tr: nonNeg, br: nonNeg, bl: nonNeg };
var LIMIT_RULES = { minWidth: positive, maxWidth: positive, minHeight: positive, maxHeight: positive };
var RENDER_BOX_RULES = { x: num2, y: num2, w: nonNeg, h: nonNeg };
var FILL_RULES = {
  type: (v) => v === "solid" || v === "image" || v === "gradient" ? null : typeof v === "string" ? "'" + v + "' cannot be written yet (solid, image and gradient can)" : 'must be "solid", "image" or "gradient"',
  color: hex,
  opacity: unit,
  tokens: (v) => {
    if (!isObj3(v)) return "must be an object {color: variable}";
    const bad = firstOr(objectProblems(v, PAINT_TOKEN_RULES, ""));
    return bad !== null ? bad : v.color === void 0 ? "is missing color (the colour variable's name, key or id)" : null;
  },
  blend: NOT_YET,
  visible: refuse("an invisible paint is never written; leave it out")
};
var IMAGE_FILL_RULES = {
  type: oneOf("image"),
  file: (v) => typeof v === "string" && v.trim().length > 0 ? null : "must be the path of an image file (PNG, JPEG or GIF), relative to the directory the server was started in",
  hash: (v) => typeof v === "string" && IMAGE_HASH.test(v) ? null : "is not an image hash (40 lowercase hex characters: the `hash` an image fill has in the read)",
  // Put there by the MCP server once it has read `file` (image-file.ts): the id of the bytes it sends beside the ops.
  image: (v) => typeof v === "string" && IMAGE_ID.test(v) ? null : "is set by the server (the id of the bytes it read from `file`); leave it out",
  scaleMode: (v) => v === "crop" ? "'crop' cannot be written yet (fill, fit and tile can)" : oneOf("fill", "fit", "tile")(v),
  scale: (v) => isNum3(v) && v > 0 ? null : "must be a number > 0 (the tile's scale)",
  opacity: unit,
  // The read writes it (the image's own size): accepted, and it sets nothing.
  intrinsicSize: (v) => isObj3(v) ? objOf({ w: nonNeg, h: nonNeg })(v) : "must be an object {w, h} (it sets nothing)",
  transform: refuse("an image's crop cannot be written yet"),
  rotation: NOT_YET,
  filters: NOT_YET,
  tokens: refuse("an image paint has no colour to bind to a variable"),
  color: refuse("an image paint has no colour; a solid paint has"),
  blend: NOT_YET,
  visible: refuse("an invisible paint is never written; leave it out"),
  data: refuse(IMAGE_BYTES_REASON),
  bytes: refuse(IMAGE_BYTES_REASON),
  base64: refuse(IMAGE_BYTES_REASON),
  src: refuse(IMAGE_BYTES_REASON),
  url: refuse(IMAGE_BYTES_REASON)
};
function imageFillProblem(p) {
  const inline = inlineImageProblem(p);
  if (inline !== null) return inline;
  const bad = objectProblems(p, IMAGE_FILL_RULES, "")[0];
  if (bad) return bad;
  if (p.file !== void 0 && p.hash !== void 0) return "gives both `file` and `hash`; an image is one of them";
  if (p.file === void 0 && p.hash === void 0) return p.image !== void 0 ? ".image: is set by the server (the id of the bytes it read from `file`); give `file`" : "is missing `file` (a path to a PNG, JPEG or GIF on disk) or `hash` (an image already in the file)";
  if (p.file !== void 0 && p.image === void 0) return ".file: an image file is read by figma_write on the MCP server, which sends its bytes with the batch; this one came without them";
  if (p.hash !== void 0 && p.image !== void 0) return ".image: is set by the server for a `file`; a `hash` paint has none";
  if (p.scale !== void 0 && p.scaleMode !== "tile") return `.scale: is the tile's scale; give scaleMode "tile" with it`;
  return null;
}
var NOT_A_GRADIENTS = "it is an image paint's; a gradient paint has `kind`, `stops`, `transform` and `opacity`";
var GRADIENT_FILL_RULES = {
  type: oneOf("gradient"),
  kind: (v) => isGradientKind(v) ? null : "must be one of " + GRADIENT_KINDS.join(" | "),
  stops: gradientStopsProblem,
  transform: gradientTransformProblem,
  opacity: unit,
  blend: NOT_YET,
  visible: refuse("an invisible paint is never written; leave it out"),
  color: refuse("a gradient's colours are its `stops`; a solid paint has `color`"),
  tokens: refuse("a gradient cannot be bound to a variable yet; a solid paint's colour can"),
  file: refuse(NOT_A_GRADIENTS),
  hash: refuse(NOT_A_GRADIENTS),
  image: refuse(NOT_A_GRADIENTS),
  scaleMode: refuse(NOT_A_GRADIENTS),
  scale: refuse(NOT_A_GRADIENTS)
};
var GRADIENT_NEEDS = [
  ["kind", GRADIENT_KINDS.join(" | ")],
  ["stops", "its colours in order: [{pos, color}, \u2026]"],
  ["transform", "Figma's gradient transform: [[1, 0, 0], [0, 1, 0]] runs left to right"]
];
function gradientFillProblem(p) {
  const bad = objectProblems(p, GRADIENT_FILL_RULES, "")[0];
  if (bad) return bad;
  for (const [k, what] of GRADIENT_NEEDS) if (p[k] === void 0) return "is missing `" + k + "` (" + what + ")";
  return null;
}
var fillsCheck = (v) => {
  if (!Array.isArray(v)) return 'must be a list of paints ({type:"solid", color}, {type:"image", file | hash} or {type:"gradient", kind, stops, transform})';
  for (const [i, p] of v.entries()) {
    if (!isObj3(p)) return "[" + i + "] must be a paint object";
    if (p.type === void 0 && (p.file !== void 0 || p.hash !== void 0)) return "[" + i + '] is missing type: "image"';
    if (p.type === void 0 && (p.stops !== void 0 || p.kind !== void 0)) return "[" + i + '] is missing type: "gradient"';
    if (p.type === "image") {
      const img = imageFillProblem(p);
      if (img !== null) return "[" + i + "]" + (img.startsWith(".") ? "" : " ") + img;
      continue;
    }
    if (p.type === "gradient") {
      const g = gradientFillProblem(p);
      if (g !== null) return "[" + i + "]" + (g.startsWith(".") ? "" : " ") + g;
      continue;
    }
    const bad = objectProblems(p, FILL_RULES, "")[0];
    if (bad) return "[" + i + "]" + (bad.startsWith(".") ? "" : " ") + bad;
    if (p.color === void 0 && p.tokens === void 0) return "[" + i + "] is missing color (a hex colour, or a colour variable in `tokens.color`)";
  }
  return null;
};
var ref = nonEmpty;
var refs = (v) => typeof v === "string" ? ref(v) : Array.isArray(v) && v.length > 0 ? firstOr(v.map((x, i) => {
  const bad = ref(x);
  return bad === null ? null : "[" + i + "] " + bad;
})) : "must be a variable's name, key or id, or a non-empty list of them";
var PAINT_TOKEN_RULES = { color: ref };
var TOKEN_RULES = {
  ...Object.fromEntries(NUMBER_TOKEN_FIELDS.map((k) => [k, ref])),
  fills: refs,
  strokes: refs,
  // An SVG node's one colour (`color`), bound: every solid paint of the drawing.
  color: ref,
  characters: refuse("a text's content cannot be bound to a variable yet; give `text`"),
  visible: refuse("visibility cannot be bound to a variable yet; give `hidden`"),
  cornerRadius: refuse("bind each corner: topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius")
};
var FRAME_TOKENS = [...NUMBER_TOKEN_FIELDS, "fills", "strokes"];
var STYLE_RULES = {
  text: ref,
  fill: ref,
  stroke: ref,
  effect: ref,
  grid: refuse("layout grids cannot be written yet")
};
var xy = (v) => isObj3(v) && isNum3(v.x) && isNum3(v.y) && Object.keys(v).every((k) => k === "x" || k === "y") ? null : "must be {x, y}";
var SHADOW_TOKEN_FIELDS = ["color", "radius", "spread", "offsetX", "offsetY"];
var effectTokens = (fields) => (v) => {
  if (!isObj3(v)) return "must be an object of field \u2192 variable (" + fields.join(", ") + ")";
  const keys = Object.keys(v).filter((k) => v[k] !== void 0);
  if (!keys.length) return "is empty";
  for (const k of keys) {
    if (fields.indexOf(k) < 0) {
      const near2 = nearestNames(k, fields);
      return "." + k + ": not a field a variable binds to here" + (near2.length ? "; closest: " + quoteList(near2) : "");
    }
    if (typeof v[k] !== "string" || !String(v[k]).trim()) return "." + k + " must be a variable's name, key or id";
  }
  return null;
};
var SHADOW_RULES = {
  type: oneOf("drop_shadow", "inner_shadow"),
  color: hex,
  offset: xy,
  radius: nonNeg,
  spread: num2,
  behindNode: (v) => v === true ? null : "must be true (omit it for false)",
  blendMode: refuse("a shadow's blend mode cannot be written yet"),
  tokens: effectTokens(SHADOW_TOKEN_FIELDS)
};
var BLUR_RULES = {
  type: oneOf("layer_blur", "background_blur"),
  radius: nonNeg,
  blurType: refuse("a progressive blur cannot be written yet"),
  startOffset: refuse("a progressive blur cannot be written yet"),
  endOffset: refuse("a progressive blur cannot be written yet"),
  startRadius: refuse("a progressive blur cannot be written yet"),
  tokens: effectTokens(["radius"])
};
var effectsCheck = (v) => {
  if (!Array.isArray(v)) return "must be a list of effects ([] removes them)";
  for (const [i, e] of v.entries()) {
    const at = "[" + i + "]";
    if (!isObj3(e)) return at + " must be an effect object";
    const shadow = e.type === "drop_shadow" || e.type === "inner_shadow";
    const blur = e.type === "layer_blur" || e.type === "background_blur";
    if (!shadow && !blur) return at + ".type: " + (typeof e.type === "string" ? "'" + e.type + "' cannot be written yet (drop_shadow, inner_shadow, layer_blur and background_blur can)" : "must be drop_shadow | inner_shadow | layer_blur | background_blur");
    const bad = objectProblems(e, shadow ? SHADOW_RULES : BLUR_RULES, "")[0];
    if (bad) return at + (bad.startsWith(".") ? "" : " ") + bad;
    const need = shadow ? ["color", "offset", "radius"] : ["radius"];
    for (const k of need) if (e[k] === void 0) return at + " is missing " + k;
    if (e.behindNode !== void 0 && e.type !== "drop_shadow") return at + ".behindNode: only a drop_shadow shows behind its node";
  }
  return null;
};
var propsCheck = (v) => {
  if (!isObj3(v)) return "must be an object of property name \u2192 value";
  for (const [k, x] of Object.entries(v)) {
    if (!k.trim()) return "has an empty property name";
    if (x !== void 0 && typeof x !== "string" && typeof x !== "boolean") return "." + k + " must be a string (a variant's value, a text, a swap's component) or a boolean";
  }
  return null;
};
var DS_REF = "binding a text field to a variable cannot be written yet; name a text style in `styles.text`";
var NODE_RULES = {
  type: str2,
  children: (v) => Array.isArray(v) ? null : "must be a list of nodes",
  name: str2,
  // "__proto__" is refused: Figma's own main-thread → UI message copy drops a key of that name (seen live), so the
  // reply could not carry it back however the plugin builds it.
  handle: (v) => typeof v !== "string" || v.length === 0 ? "must be a non-empty string" : v === "__proto__" ? "'__proto__' cannot be a handle (Figma's message passing drops that key); pick another name" : null,
  // Stored on the node as plugin data (an entry is capped at 100 kB by Figma; a key is far below it).
  key: (v) => typeof v !== "string" || !v.trim() ? "must be a non-empty string" : v.length > MAX_KEY_LENGTH ? "must be at most " + MAX_KEY_LENGTH + " characters" : v.indexOf(RESERVED_KEY_PREFIX) === 0 ? "cannot start with '" + RESERVED_KEY_PREFIX + "' (the plugin keeps it for the components it builds)" : null,
  id: refuse("a new node gets its id from Figma; give it a `handle` to get the id back"),
  hidden: trueOnly,
  x: num2,
  y: num2,
  box: objOf(BOX_RULES2),
  layout: objOf(LAYOUT_RULES),
  absolute: trueOnly,
  grow: (v) => v === 0 || v === 1 ? null : "must be 0 or 1",
  alignSelf: oneOf("min", "center", "max", "stretch"),
  widthMode: oneOf("fill", "hug"),
  heightMode: oneOf("fill", "hug"),
  sizeLimits: objOf(LIMIT_RULES),
  clip: trueOnly,
  fills: fillsCheck,
  strokes: objOf(STROKE_RULES),
  radius: (v) => isNum3(v) ? nonNeg(v) : objOf(RADIUS_RULES)(v),
  opacity: unit,
  text: str2,
  font: objOf(FONT_RULES),
  autoResize: oneOf("width_and_height", "height", "truncate"),
  truncate: trueOnly,
  maxLines: count,
  component: ref,
  props: propsCheck,
  tokens: objOf(TOKEN_RULES),
  styles: objOf(STYLE_RULES),
  // Shadows and blurs, as an effect style takes them (`styles.effect` names one instead).
  effects: effectsCheck,
  // An SVG drawing (#177): its markup, checked whole (svg-spec.ts); a file the server reads into it; one colour for it.
  svg: (v) => svgProblem(v),
  svgFile: (v) => typeof v !== "string" || !v.trim() ? "must be the path of an .svg file in the project" : v.length > 1024 ? "is " + v.length + " characters, longer than a path (1024)" : /^\s*(data:|[a-z][a-z0-9+.-]*:\/\/)/i.test(v) ? "must be a path on disk, not a URL or data: URI" : /^\s*</.test(v) ? "is markup, not a path: give it as `svg`" : null,
  color: hex,
  // Read fields a write does not set (yet). Each is refused by name.
  propTokens: refuse("a property bound to a variable cannot be written yet; give its value in `props`"),
  mainComponent: refuse("name the component in `component` (its name, key or id)"),
  propRefs: propRefsShape,
  overrides: NOT_YET,
  exposedInstances: NOT_YET,
  detachedFrom: NOT_YET,
  scaleFactor: refuse("an instance's scale (Figma's scale tool) cannot be written yet; give the instance its component's size, or build the scaled values on plain nodes"),
  renderBox: objOf(RENDER_BOX_RULES),
  // it follows `box`: accepted, sets nothing
  layoutGrids: NOT_YET,
  scroll: NOT_YET,
  gridColumnSpan: NOT_YET,
  gridRowSpan: NOT_YET,
  gridColumnStart: NOT_YET,
  gridRowStart: NOT_YET,
  gridJustifySelf: NOT_YET,
  gridAlignSelf: NOT_YET,
  pin: NOT_YET,
  fixedChildren: NOT_YET,
  strokesInLayout: trueOnly,
  radiusFull: refuse("set `radius` to the size it should render at"),
  ownSize: refuse("it is a turned layer's own size, and `rotation` cannot be written yet; give `box` for an upright one"),
  rotation: NOT_YET,
  flipped: NOT_YET,
  skew: NOT_YET,
  transformOrigin: NOT_YET,
  transform3d: NOT_YET,
  scene3d: NOT_YET,
  blendMode: NOT_YET,
  mask: NOT_YET,
  maskType: NOT_YET,
  cornerSmoothing: NOT_YET,
  aspectRatio: NOT_YET,
  arc: NOT_YET,
  shape: NOT_YET,
  booleanOp: NOT_YET,
  textPath: NOT_YET,
  modifiers: NOT_YET,
  exportSettings: NOT_YET,
  overlay: refuse("a frame's overlay settings (position, background, close on click outside) are read-only to plugins in Figma's API; set them in Figma's Prototype panel"),
  textTokens: refuse(DS_REF),
  reactions: refuse("wire a layer's prototype with a setReactions op once the tree lands (the reply's `handles` give the ids)"),
  variableModes: refuse("set a frame's mode with a setVariableMode op after the tree lands"),
  resolvedModes: refuse("it is read-only (what the frame inherits)"),
  annotations: NOT_YET,
  devStatus: NOT_YET,
  devStatusNote: NOT_YET,
  css: refuse("it is read-only"),
  pluginData: NOT_YET,
  sharedData: NOT_YET,
  motion: NOT_YET,
  asset: refuse('a vector drawing goes back as an SVG node, `{type: "SVG", svgFile: "<the asset\'s path>"}`; an image is a fill: `fills: [{type: "image", file}]` (a path on disk) or `{type: "image", hash}` (one already in the file)'),
  assetSkipped: refuse("it is read-only"),
  assetFrom: refuse("it is read-only"),
  unreadable: refuse("Figma could not read this layer, so it is a stub, not a design; fix it in Figma and read it again"),
  propsUnreadable: refuse("Figma could not read this instance's properties, so its `props` are missing; fix its component set in Figma and read it again"),
  sourceTransform: refuse("it is read-only"),
  geometry: NOT_YET,
  tableCells: NOT_YET,
  reference: str2,
  // the read's path to its reference PNG: accepted, sets nothing
  fallback: str2,
  // the read's path to a --fallbacks render: accepted, sets nothing (the node's own fields are what is written)
  devResources: NOT_YET,
  // The read's record of what holds a pulled layer: accepted, sets nothing (where a tree lands is the op's `parent`).
  parent: (v) => v !== null && typeof v === "object" && !Array.isArray(v) ? null : "must be an object (a read's record of what holds the layer; it sets nothing)",
  // Mixed-format text (#186): the read's runs, and a uniform text's link and list.
  runs: runsShape,
  href,
  list: listType,
  indent,
  linkNode: LINK_NODE,
  // The read writes it on a styled text (what differs from the style, which the node's own fields say): accepted, and it
  // sets nothing, so a text read from a file goes back as it is.
  textStyleOverrides: (v) => Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings (it follows the text's fields, and sets nothing)",
  missingFont: refuse("it is read-only")
};
function objectProblems(o, rules, path24) {
  const out = [];
  for (const [k, v] of Object.entries(o)) {
    if (v === void 0) continue;
    const at = path24 + "." + k;
    const rule = Object.prototype.hasOwnProperty.call(rules, k) ? rules[k] : void 0;
    if (rule === void 0) {
      const near2 = nearestNames(k, Object.keys(rules).filter((r) => {
        const x = rules[r];
        return x !== void 0 && !isRefuse(x);
      }));
      out.push(at + ": not a field the write accepts" + (near2.length ? "; closest: " + quoteList(near2) : ""));
    } else if (isRefuse(rule)) {
      out.push(at + ": a read field a write cannot set yet" + (rule.refuse ? " \u2014 " + rule.refuse : ""));
    } else {
      const bad = rule(v);
      if (bad !== null) out.push(at + (bad.startsWith(".") || bad.startsWith("[") ? "" : " ") + bad);
    }
  }
  return out;
}
var NODE_ID = /^[^\s:;]+:[^\s:;]+$/;
var INSTANCE_LAYER = /^I[^\s]*;/;
var CLONE_RULES = {
  clone: (v) => typeof v !== "string" ? 'must be the id of the node to copy (e.g. "12:34")' : INSTANCE_LAYER.test(v) ? "'" + v + "' is a layer inside an instance, which is not copied on its own; copy the instance or a frame that holds it" : NODE_ID.test(v) ? null : 'must be a node id (e.g. "12:34", as the read gives it); a copy names its source by id, never by name',
  edits: (v) => isObj3(v) ? null : "must be an object of a layer of the source (its exact name, or its id) \u2192 the fields it changes",
  handle: NODE_RULES.handle,
  key: NODE_RULES.key,
  x: num2,
  y: num2,
  absolute: trueOnly,
  grow: NODE_RULES.grow,
  alignSelf: NODE_RULES.alignSelf
};

// design-to-code/css-paint.ts
var r22 = (n) => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};
var r4 = (n) => {
  const r = Math.round(n * 1e4) / 1e4;
  return r === 0 ? 0 : r;
};
var NUMBER = "-?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?";
var PX = new RegExp(`^${NUMBER}(?:px)?$`, "i");
var ONE = new RegExp(`^(${NUMBER})(px|%|deg|grad|rad|turn)?$`, "i");
function placedGradient(g, box) {
  if (!isGradientKind(g.kind) || !isGradientTransform(g.transform) || !g.stops) return null;
  const h = handlesOf(g.kind, g.transform, box);
  if (!h) return null;
  return {
    kind: g.kind,
    stops: g.stops.map((s) => ({ pos: r4(s.pos), color: s.color ?? "" })),
    at: (g.kind === "GRADIENT_LINEAR" ? [h.start, h.end] : [h.start, h.end, h.width]).map((p) => [r22(p.x), r22(p.y)]),
    box: [r22(box.w), r22(box.h)],
    ...g.opacity !== void 0 && g.opacity < 1 ? { opacity: g.opacity } : {},
    ...g.blend !== void 0 && g.blend !== "normal" ? { blend: g.blend } : {}
  };
}
function sameColour(a, b) {
  const x = parseCssColor(a), y = parseCssColor(b);
  return a === b || x !== null && y !== null && [x.r - y.r, x.g - y.g, x.b - y.b, (x.a - y.a) * 255].every((d) => Math.abs(d) <= 1.01);
}
var off = (what, want, got) => `${what} ${want} in the file, ${got} on the page`;
var several2 = (n, what, i) => n > 1 ? `${what} ${i + 1} of ${n}: ` : "";
function shadowsDiffer(want, got) {
  if (want.length !== got.length) return `the file has ${want.length || "none"}, the page ${got.length || "none"}`;
  for (const [i, w] of want.entries()) {
    const g = got[i], at = several2(want.length, "shadow", i);
    if (!g) continue;
    if (w.type !== g.type) return at + off("a", w.type.replace("_", " "), g.type.replace("_", " "));
    if (!sameColour(w.color, g.color)) return at + off("colour", w.color, g.color);
    for (const [what, a, b] of [["x", w.offset.x, g.offset.x], ["y", w.offset.y, g.offset.y], ["radius", w.radius, g.radius], ["spread", w.spread ?? 0, g.spread ?? 0]]) if (!(Math.abs(a - b) <= 0.5)) return at + off(what, a, b);
  }
  return null;
}
var apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
function along(at, x, y) {
  const [o, e, s] = at;
  if (!o || !e) return null;
  const a = e[0] - o[0], b = e[1] - o[1], px = x - o[0], py = y - o[1];
  let t;
  if (s) {
    const c = s[0] - o[0], d = s[1] - o[1], det = a * d - b * c;
    t = Math.hypot((px * d - py * c) / det, (py * a - px * b) / det);
  } else t = (px * a + py * b) / (a * a + b * b);
  return Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : null;
}
var GRID = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
function strays(kind, a, b, [w, h], slack) {
  const [o, e, s] = b, [c] = a;
  if (!o || !e || !c) return true;
  if (kind === "GRADIENT_ANGULAR") {
    const angle = (at, k) => {
      const [m, p] = [at[0], at[k]];
      return m && p ? Math.atan2(p[1] - m[1], p[0] - m[0]) : NaN;
    };
    const turned = [1, 2].some((k) => {
      const by = Math.abs(angle(a, k) - angle(b, k)) % (2 * Math.PI);
      return !(Math.min(by, 2 * Math.PI - by) <= Math.PI / 180);
    });
    return turned || !(Math.abs(c[0] - o[0]) <= Math.max(1, w / 100)) || !(Math.abs(c[1] - o[1]) <= Math.max(1, h / 100)) || !(Math.abs(stretch(a) / stretch(b) - 1) <= 0.1);
  }
  const tol = Math.max(0.01, 0.5 / Math.min(apart(o, e), s ? apart(o, s) : Infinity)) + slack;
  const points = [...GRID.flatMap((u) => GRID.map((v) => [u * w, v * h])), ...[...a, ...b].filter(([x, y]) => x >= 0 && y >= 0 && x <= w && y <= h)];
  return points.some(([x, y]) => {
    const p = along(a, x, y), q = along(b, x, y);
    return p === null || q === null || Math.abs(p - q) > tol;
  });
}
var stretch = (at) => {
  const [o, e, s] = at;
  return o && e && s ? apart(s, o) / apart(e, o) : 1;
};
function gradientsDiffer(want, got) {
  if (want.length !== got.length) return `the file has ${want.length || "none"}, the page ${got.length || "none"}`;
  for (const [i, w] of want.entries()) {
    const g = got[i], at = several2(want.length, "gradient", i);
    if (!g) continue;
    if (w.kind !== g.kind) return at + off("a", gradientKindWord(w.kind) + " one", gradientKindWord(g.kind) + " one");
    if (Math.abs((w.opacity ?? 1) - (g.opacity ?? 1)) > 0.02) return at + off("opacity", w.opacity ?? 1, g.opacity ?? 1);
    if (w.blend !== g.blend) return at + off("blend", w.blend ?? "normal", g.blend ?? "normal");
    if (w.stops.length !== g.stops.length) return at + off("stops", w.stops.length, g.stops.length);
    for (const [k2, s] of w.stops.entries()) {
      const t = g.stops[k2];
      if (t && !sameColour(s.color, t.color)) return at + off(`stop ${k2 + 1} colour`, s.color, t.color);
      if (t && Math.abs(s.pos - t.pos) > 0.0101) return at + off(`stop ${k2 + 1} at`, s.pos, t.pos);
    }
    const sx = g.box[0] / w.box[0], sy = g.box[1] / w.box[1], slack = (Math.abs(1 - sx) + Math.abs(1 - sy)) / 2;
    if (![w.at, w.at.map(([x, y]) => [x * sx, y * sy])].every((a) => strays(w.kind, a, g.at, g.box, slack))) continue;
    const names = w.kind === "GRADIENT_LINEAR" ? ["start", "end"] : ["centre", "end", "width"], by = names.map((_, k2) => {
      const [p2, q2] = [w.at[k2], g.at[k2]];
      return p2 && q2 ? apart(p2, q2) : 0;
    });
    const k = w.kind === "GRADIENT_ANGULAR" && (by[0] ?? 0) <= 1 ? 1 : by.findIndex((d) => d >= 0.95 * Math.max(...by)), [p, q] = [w.at[k], g.at[k]];
    if (w.kind === "GRADIENT_ANGULAR" && !(Math.abs(stretch(w.at) / stretch(g.at) - 1) <= 0.1)) return at + off("its turn is stretched", `${r22(stretch(w.at))}:1`, `${r22(stretch(g.at))}:1`);
    return p && q ? at + off(names[k] ?? "", `at ${p[0]},${p[1]}`, `at ${q[0]},${q[1]}`) : at + "its place cannot be read";
  }
  return null;
}
var shadowsText = (l) => l.map((e) => `${e.type.replace("_", " ")} ${e.color} ${e.offset.x},${e.offset.y} ${e.radius} ${e.spread ?? 0}`).join(", ") || "none";
var gradientsText = (l) => l.map((g) => `${gradientKindWord(g.kind)} ${g.stops.map((s) => `${s.color} ${Math.round(s.pos * 100)}%`).join(" \u2192 ")}`).join(", ") || "none";

// bridge/src/patch-spec.ts
var bool = (v) => typeof v === "boolean" ? null : "must be true or false";
var PATCH_LAYOUT_RULES = {
  ...LAYOUT_RULES,
  width: refuse("set the size with `box`"),
  height: refuse("set the size with `box`"),
  flexWrap: oneOf("wrap", "nowrap"),
  alignContent: oneOf("space-between", "auto"),
  reverseZ: bool
};
var PATCH_STROKE_RULES = {
  colors: (v) => Array.isArray(v) ? (() => {
    for (const [i, c] of v.entries()) {
      const bad = hex(c);
      if (bad !== null) return "[" + i + "] " + bad;
    }
    return null;
  })() : "must be a list of hex colours ([] removes the strokes)",
  weight: nonNeg,
  weights: objOf(SIDES),
  align: oneOf("inside", "outside", "center"),
  paints: refuse("only solid stroke `colors` can be written yet")
};
var tokenValue = (v) => v === null ? null : ref(v);
var tokenList = (v) => v === null ? null : typeof v === "string" ? ref(v) : Array.isArray(v) && v.length > 0 ? (() => {
  for (const [i, x] of v.entries()) {
    const bad = ref(x);
    if (bad !== null) return "[" + i + "] " + bad;
  }
  return null;
})() : "must be a variable's name, key or id, a non-empty list of them, or null to unbind";
var PATCH_TOKEN_RULES = {
  ...Object.fromEntries(NUMBER_TOKEN_FIELDS.map((k) => [k, tokenValue])),
  fills: tokenList,
  strokes: tokenList,
  characters: refuse("a text's content cannot be bound to a variable yet; give `text`"),
  visible: refuse("visibility cannot be bound to a variable yet; give `hidden`"),
  cornerRadius: refuse("bind each corner: topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius")
};
var BOX_RULES3 = {
  w: size,
  h: size,
  x: refuse("a patch does not move a node; `move` changes its parent"),
  y: refuse("a patch does not move a node; `move` changes its parent")
};
var PATCH_FIELDS = {
  props: propsCheck,
  name: str2,
  hidden: bool,
  opacity: unit,
  layout: objOf(PATCH_LAYOUT_RULES),
  box: (v) => {
    if (!isObj3(v)) return "must be an object {w, h}";
    const bad = objOf(BOX_RULES3)(v);
    return bad !== null ? bad : v.w === void 0 && v.h === void 0 ? "needs `w`, `h` or both" : null;
  },
  widthMode: oneOf("fill", "hug", "fixed"),
  heightMode: oneOf("fill", "hug", "fixed"),
  radius: NODE_RULES.radius,
  fills: fillsCheck,
  strokes: (v) => {
    if (!isObj3(v)) return "must be an object";
    const bad = objOf(PATCH_STROKE_RULES)(v);
    return bad !== null ? bad : Object.keys(v).every((k) => v[k] === void 0) ? "is empty" : null;
  },
  effects: effectsCheck,
  styles: objOf(STYLE_RULES),
  text: str2,
  runs: NODE_RULES.runs,
  autoResize: oneOf("width_and_height", "height", "truncate", "none"),
  tokens: objOf(PATCH_TOKEN_RULES)
};
var PATCH_FIELD_NAMES = Object.keys(PATCH_FIELDS);

// design-to-code/text-spacing.ts
var r23 = (n) => Math.round(n * 100) / 100;
var JOINER = "\u2060";
var unjoined = (text) => text.includes(JOINER) ? text.replaceAll(JOINER, "") : text;
function spacesOf(parts) {
  const out = [];
  let sum = 0, n = 0, broken = false, any = false;
  for (const p of parts) for (const ch of unjoined(p.text).split("")) {
    if (/\s/.test(ch)) {
      sum += p.letterSpacing ?? 0;
      n++;
      broken ||= ch === "\n";
      continue;
    }
    if (any && n) out.push(broken ? null : r23(sum));
    any = true;
    sum = p.letterSpacing ?? 0;
    n = 0;
    broken = false;
  }
  return out;
}

// design-to-code/capture-verify.ts
function measuredAsDrawn(nodes, rows) {
  const byId = new Map(rows.map((r) => [r.nodeId, r]));
  let count2 = 0;
  const out = nodes.map((n) => {
    const d = byId.get(n.nodeId), s = n.styles;
    if (!d || !s || n.matchedBy !== "tag" || s.strokeFrom !== "border" || s.borderColor !== d.computed.color) return n;
    if (JSON.stringify(s.borderWidths) !== JSON.stringify(d.computed.widths) || d.radius !== void 0 && (s.borderRadius ?? 0) !== 0) return n;
    count2++;
    const width = d.width;
    if (width === void 0) return { ...n, styles: { ...s, borderColor: d.color } };
    const padding = s.padding?.map((p, i) => p === null ? null : Math.round(Math.max(0, p + (d.computed.widths[i] ?? 0) - width) * 100) / 100);
    return { ...n, styles: { ...s, ...padding ? { padding } : {}, borderWidths: [width, width, width, width], borderWidth: width, borderColor: width > 0 ? d.color : null, ...d.radius !== void 0 ? { borderRadius: d.radius } : {} } };
  });
  return { nodes: out, count: count2 };
}
function placedAsWritten(specs, nodes, rows) {
  const at = new Map(nodes.map((n) => [n.nodeId, n.styles])), by = new Map(rows.map((r) => [r.nodeId, r]));
  return specs.map((s) => {
    const r = by.get(s.nodeId), of = r && at.get(r.of), out = { ...s };
    if (!of) return s;
    for (const k of ["x", "y"]) {
      const v = r[k], from = of[k];
      if (v !== void 0 && typeof from === "number" && out[k] === void 0) out[k] = Math.round((from + v) * 100) / 100;
    }
    return out;
  });
}
function unrounded(specs, nodes, rows) {
  const wide = new Map(nodes.map((n) => [n.nodeId, n.styles?.textBox?.w])), by = new Map(rows.map((r) => [r.nodeId, r.by]));
  const at = new Map(nodes.map((n) => {
    const t = n.styles?.textBox;
    return [n.nodeId, [t?.x, t?.ink?.x].filter((x) => typeof x === "number")];
  }));
  const more = (nodeId, w) => {
    const own = wide.get(nodeId);
    return typeof own === "number" && w > own && w - own < 2 ? Math.min(1, w - own) : 0;
  };
  return specs.map((s) => {
    const off2 = (by.get(s.nodeId) ?? []).reduce((sum, b) => sum + more(b.nodeId, b.w) * b.part, 0);
    const x = s.x;
    return !off2 || typeof x !== "number" || at.get(s.nodeId)?.some((have) => Math.abs(have - x) <= 0.5) ? s : { ...s, x: Math.round((x - off2) * 100) / 100 };
  });
}
function isDrawnButton(v) {
  return isJsonObject(v) && (v.width === void 0 || typeof v.width === "number") && typeof v.color === "string" && (v.radius === void 0 || typeof v.radius === "number") && (v.key === void 0 || typeof v.key === "string") && isJsonObject(v.computed) && typeof v.computed.color === "string" && Array.isArray(v.computed.widths) && v.computed.widths.length === 4 && v.computed.widths.every((w) => typeof w === "number");
}
function isDrawnFile(v) {
  return isJsonObject(v) && (v.drawn === void 0 || Array.isArray(v.drawn) && v.drawn.every((r) => isJsonObject(r) && typeof r.nodeId === "string" && isDrawnButton(r))) && (v.placed === void 0 || Array.isArray(v.placed) && v.placed.every((r) => isJsonObject(r) && typeof r.nodeId === "string" && typeof r.of === "string" && [r.x, r.y].every((n) => n === void 0 || typeof n === "number"))) && (v.rounded === void 0 || Array.isArray(v.rounded) && v.rounded.every((r) => isJsonObject(r) && typeof r.nodeId === "string" && Array.isArray(r.by) && r.by.every((b) => isJsonObject(b) && typeof b.nodeId === "string" && typeof b.w === "number" && typeof b.part === "number")));
}

// design-to-code/compare-run.ts
import fs18 from "node:fs";
import path19 from "node:path";
function migratedArtifact(listed4, o) {
  const at = (p) => underRoot(p, o.root);
  const st = o.status;
  if (fs18.existsSync(at(listed4)) || st === null || st === "v1" || st.screen === o.setName) return null;
  if (o.measuredRun === void 0 || st.runId !== o.measuredRun || st.measuredSha256 !== o.measuredSha) return null;
  if (path19.resolve(o.root, path19.dirname(listed4)) !== path19.resolve(o.verifyDir)) return null;
  const base = path19.basename(listed4);
  if (!base.startsWith(st.screen + ".") && !base.startsWith(st.screen + "-")) return null;
  const old = st.screen.toLowerCase();
  if (verifySets(o.verifyDir).some((n) => n.toLowerCase() === old)) return null;
  const candidate = listed4.slice(0, listed4.length - base.length) + o.setName + base.slice(st.screen.length);
  return fs18.existsSync(at(candidate)) ? candidate : null;
}
function interactionsOf(file, abs) {
  const r = loadDocFile(file, "interaction evidence", anyJson, "Write a JSON array of {nodeId, trigger, ok, selector, selectorCount, detail}.", abs);
  if ("error" in r) return { error: `error  ${r.error}` };
  const raw = r.doc;
  const obj = isJsonObject(raw) ? raw : null;
  const list = isInteractionEvidenceList(raw) ? raw : obj && isInteractionEvidenceList(obj.interactions) ? obj.interactions : obj && obj.interactions === void 0 && (obj.components !== void 0 || obj.inferred !== void 0) ? [] : null;
  const comps = obj && obj.components !== void 0 ? isMeasuredComponentList(obj.components) ? obj.components : null : [];
  if (!list || !comps) return { error: `--interactions ${file}: expected a JSON array or {interactions:[\u2026], components:[\u2026], inferred:[\u2026]}` };
  return { list, components: comps, inferred: obj ? obj.inferred : void 0 };
}
function gatherCompareRun(expFile, measuredFile, flags, root) {
  const notes = [];
  const note = (n) => {
    notes.push(n);
  };
  const refuse2 = (message) => ({ ok: false, message, notes });
  const at = (p) => underRoot(p, root);
  const sha = (file) => sha256Hex(fs18.readFileSync(file));
  const e = loadDocFile(expFile, "expectation", isVerifyExpectation, void 0, at(expFile));
  if ("error" in e) return refuse2(`error  ${e.error}`);
  const expectation = e.doc;
  const m = loadDocFile(
    measuredFile,
    "probe measurements",
    anyJson,
    "Render the built screen and write {measuredAt, renderer, viewport, artifacts, expectationSha256, nodes:[{nodeId,styles}], components:[], interactions:[]}.",
    at(measuredFile)
  );
  if ("error" in m) return refuse2(`error  ${m.error}`);
  const readable = readableMeasured(m.doc);
  if (!readable) return refuse2(`error  probe measurements: '${measuredFile}' is not ${isVerifyMeasured.expected}`);
  const measured = readable.doc;
  for (const n of readable.notes) note(`${measuredFile}: ${n}`);
  const evidence = flags.interactions !== void 0 && flags.interactions !== "" ? interactionsOf(flags.interactions, at(flags.interactions)) : null;
  if (evidence && "error" in evidence) return refuse2(evidence.error);
  const frameId = expectation.frame && expectation.frame.nodeId;
  const set = openVerifySet(expFile, frameId, flags.out, root);
  if ("error" in set) return refuse2(`error  ${set.error}`);
  for (const n of set.notes) note(n);
  const { name: setName, outBase, statusBase } = set;
  const found = readStatusAt(statusBase);
  const status = found ? { file: found.file === statusFile(statusBase) ? path19.basename(found.file) : `${path19.basename(found.file)} (live, ${found.file})`, status: found.status, screen: setName } : null;
  const measuredRun = typeof measured.runId === "string" && measured.runId ? measured.runId : void 0;
  const measuredSha = sha(at(measuredFile));
  const migrated = (listed4) => migratedArtifact(listed4, { root, setName, verifyDir: path19.dirname(expFile), status: found ? found.status : null, measuredRun, measuredSha });
  const artifactNotes = [];
  const movedNote = (listed4, now) => {
    const n = `${listed4} is listed under the set's name before --migrate (run ${measuredRun ?? "?"}) \u2014 read as ${now}`;
    artifactNotes.push(n);
    note(n);
  };
  const artifactCheck = (measured.artifacts || []).map((a) => {
    const listed4 = typeof a === "string" ? a : a && a.path;
    const moved = listed4 ? migrated(listed4) : null;
    if (listed4 && moved !== null) movedNote(listed4, moved);
    const p = moved ?? listed4;
    const exists3 = !!p && fs18.existsSync(at(p));
    return { ...ifDefined("path", p), exists: exists3, image: !!p && /\.(png|jpe?g|webp)$/i.test(p), ...ifDefined("sha256", exists3 ? sha(at(p)) : void 0), ...moved !== null ? { listedAs: listed4 } : {} };
  });
  const compareNotes = [];
  let flagged;
  if (flags.plan !== void 0) {
    const r = readJson(at(flags.plan), isPlan);
    if (!("doc" in r)) return refuse2(`--plan '${flags.plan}' ${r.error}`);
    flagged = { file: flags.plan.split(path19.sep).join("/"), plan: r.doc };
  }
  const chosen = choosePlan(flagged, plansFound(root, frameId), frameId);
  if (chosen.note !== void 0) note(chosen.note);
  const resolved = resolvePlan(expectation, chosen, !!flagged, (file) => readJson(at(file), isPlan));
  if ("error" in resolved) return refuse2(`error  ${resolved.error}`);
  const { note: using, ...plan } = resolved;
  if (using !== void 0) {
    compareNotes.push(using);
    note(using);
  }
  const planHit = plan.now;
  if (flags.recordPlan && !planHit) return refuse2(`--record-plan: no plan in design/plan/ describes this frame${idlessNote(chosen.idless)} (run from the project root) \u2014 pass --plan <plan.json>`);
  const st = found && found.status !== "v1" && found.status.measuredSha256 === measuredSha ? found.status : null;
  const measuredCode2 = measured.code ?? (measuredByHand(measured) ? st?.code : void 0);
  const stamped = reportFreshness(root).stamp(planHit, {
    code: measuredCode2,
    staticOnly: measured.mode === "static-only",
    frames: flowFrames(expectation),
    expectation: at(expFile),
    report: at(setFile(outBase, "report"))
  });
  let code;
  if (planHit?.plan.files?.length) {
    code = stamped.code;
    const skipped = stamped.reasons.some((r) => r.kind === "code-elsewhere") ? null : planCodeSkippedNote(planHit.plan, root);
    if (skipped) {
      compareNotes.push(`${planHit.file}: ${skipped}`);
      note(`${planHit.file}: ${skipped}`);
    }
  } else {
    note(planHit ? `${planHit.file} lists no files[] \u2014 the report records no code hashes, so verify-build --status cannot tie it to the code` : `no plan in design/plan/ describes this frame${idlessNote(chosen.idless)} \u2014 the report records no code hashes (run from the project root), so verify-build --status cannot tie it to the code`);
  }
  let against;
  if (flags.against !== void 0) {
    const r = readJson(at(flags.against), isVerifyReport);
    if (!("doc" in r)) return refuse2(`--against '${flags.against}' ${r.error}`);
    against = { file: flags.against, report: r.doc };
  } else {
    const own = setFile(outBase, "report");
    const r = readJson(at(own), isVerifyReport);
    if ("doc" in r) against = { file: own, report: r.doc };
    else if (!r.missing) note(`${own} ${r.error} \u2014 no coverage baseline this round (it is about to be overwritten)`);
  }
  const vd = measured.visual && measured.visual.ran ? measured.visual.diff : void 0;
  let visualDiff = null;
  if (typeof vd === "string" && vd) {
    const beside = path19.join(path19.dirname(measuredFile), path19.basename(vd));
    const asRecorded = fs18.existsSync(at(vd)), besideIt = fs18.existsSync(at(beside));
    const moved = asRecorded || besideIt ? null : migrated(vd);
    if (moved !== null) movedNote(vd, moved);
    visualDiff = asRecorded ? { path: vd, exists: true } : besideIt ? { path: beside.split(path19.sep).join("/"), exists: true } : moved !== null ? { path: moved, exists: true } : { path: vd, exists: false };
  }
  const inputNotes = [...readable.notes, ...compareNotes, ...artifactNotes];
  const options = {
    status,
    ...readable.dropped.includes("behaviour") ? { behaviourMalformed: true } : {},
    ...readable.dropped.includes("visual") ? { visualMalformed: true } : {},
    ...visualDiff ? { visualDiff } : {},
    ...inputNotes.length ? { inputNotes } : {},
    ...evidence ? { interactions: evidence.list } : {},
    ...evidence && evidence.components.length ? { components: evidence.components } : {},
    ...evidence && evidence.inferred !== void 0 ? { inferred: evidence.inferred } : {},
    expectationSha256: sha(at(expFile)),
    measuredSha256: measuredSha,
    artifactCheck,
    ...ifDefined("code", code),
    ...stamped.reasons.length ? { codeReasons: stamped.reasons } : {},
    ...ifDefined("against", against),
    plan
  };
  return { ok: true, expectation, measured, options, set: { name: setName, outBase, statusBase }, recordInto: flags.recordPlan ? planHit : null, notes };
}

// design-to-code/verify-expect.ts
import path20 from "node:path";

// design-to-code/text-runs.ts
var BLANK = /^[\s\u200b-\u200d\u2060\ufeff]*$/;
var oneName = (t) => {
  const n = Array.isArray(t) && t.length === 1 ? t[0] : t;
  return typeof n === "string" && n ? n : null;
};
function paintOf(r, font) {
  let solids = [], byEye = false, token = null;
  const stack = Array.isArray(r.fills) && r.fills.length > 0;
  const paints = stack ? r.fills ?? [] : font.color ? [{ type: "solid", color: font.color }] : [];
  for (const p of paints) {
    if (!p || p.visible === false || p.opacity === 0) continue;
    if (p.type !== "solid") {
      byEye = true;
      continue;
    }
    const c = parseHex(p.color);
    if (!c || c.a <= 0) continue;
    const under = solids[0];
    if (p.blend) byEye = true;
    else if (c.a >= 1) {
      solids = [c];
      byEye = false;
      token = stack ? oneName(p.tokens?.color) : oneName(r.tokens?.fills);
    } else if (solids.length === 1 && under && under.a >= 1) {
      solids = [compositeOver(c, under)];
      token = null;
    } else {
      token = solids.length ? null : stack ? oneName(p.tokens?.color) : oneName(r.tokens?.fills);
      solids.push(c);
    }
  }
  return { solids, byEye, token: byEye ? null : token };
}
function drawnRuns(n) {
  const out = [];
  for (const r of Array.isArray(n.runs) ? n.runs : []) {
    if (!r || typeof r.text !== "string" || BLANK.test(r.text)) continue;
    const font = r.font || {};
    const paint = paintOf(r, font);
    if (!paint.byEye && !paint.solids.length && font.color) continue;
    out.push({ text: r.text, font, ...paint, key: paint.byEye ? JSON.stringify(r.fills) : paint.solids.map(formatHex).join() });
  }
  return out;
}
var isClear = (p) => !p || p.visible === false || p.opacity === 0 || (p.type === "solid" ? parseHex(p.color)?.a === 0 : p.type === "gradient" && Array.isArray(p.stops) && p.stops.length > 0 && p.stops.every((s) => parseHex(s?.color)?.a === 0));
function colouredRuns(n) {
  const runs = drawnRuns(n);
  const paints = new Set(runs.map((r) => r.key));
  if (runs[0]?.key !== "") paints.delete("");
  return paints.size > 1 ? runs : null;
}
function firstColour(n) {
  const first = drawnRuns(n)[0];
  return (first ? first.font : n.font)?.color;
}

// design-to-code/visible-tree.ts
var hiddenSelf = (node) => !!(node && typeof node === "object" && "hidden" in node && node.hidden);
var isHidden = (node, ancestorHidden) => !!ancestorHidden || hiddenSelf(node);
var WHITE = { r: 255, g: 255, b: 255, a: 1 };
var NOTHING = { color: null, complex: false, token: null };
var paintToken = (p) => {
  const t = p.tokens && p.tokens.color;
  const s = Array.isArray(t) ? t[0] : t;
  return typeof s === "string" && s ? s : null;
};
function paintOver(base, n) {
  if (n.type === "TEXT") return base;
  if (n.unreadable !== void 0) return { ...base, complex: true, token: null };
  const fills = (Array.isArray(n.fills) ? n.fills : []).filter(Boolean);
  const nodeTok = n.tokens && typeof n.tokens.fills === "string" && n.tokens.fills ? n.tokens.fills : null;
  if (!fills.length) return nodeTok ? { ...base, token: nodeTok } : base;
  let { color, complex, token } = base;
  for (const f of fills) {
    if (isClear(f)) continue;
    if (f.type !== "solid") {
      complex = true;
      token = null;
      continue;
    }
    const c = parseHex(f.color);
    const tok = paintToken(f) ?? (fills.length === 1 ? nodeTok : null);
    if (!c) {
      token = tok;
      continue;
    }
    if (c.a <= 0) continue;
    color = color ? compositeOver(c, color) : c.a >= 1 ? c : compositeOver(c, WHITE);
    if (c.a >= 1) {
      complex = false;
      token = tok;
    } else token = null;
  }
  return { color, complex, token };
}
var layerOpacity = (n) => typeof n.opacity === "number" ? Math.min(1, Math.max(0, n.opacity)) : 1;
var fade = (base, c, o) => compositeOver({ ...c, a: o }, base);
function laidOver(base, n) {
  const o = layerOpacity(n), p = o > 0 ? paintOver(base, n) : base;
  if (o >= 1 || p === base) return p;
  return { color: p.color && fade(base.color || WHITE, p.color, o), complex: base.complex || p.complex, token: null };
}
var INK_TYPES = /* @__PURE__ */ new Set(["VECTOR", "BOOLEAN_OPERATION", "LINE", "FRAME", "INSTANCE", "GROUP", "COMPONENT"]);
function isIconInk(n) {
  if (!(n.asset || n.geometry || n.assetSkipped) || !INK_TYPES.has(String(n.type))) return false;
  return !(Array.isArray(n.fills) && n.fills.some((f) => f.type === "image" || f.type === "gradient"));
}
function overlaps(a, b) {
  if (!a || !b || typeof a.x !== "number" || typeof a.y !== "number" || typeof b.x !== "number" || typeof b.y !== "number") return true;
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
var paintsSurface = (n) => !hiddenSelf(n) && n.type !== "TEXT" && !isIconInk(n) && (n.unreadable !== void 0 || Array.isArray(n.fills) && n.fills.length > 0);
function beneathOf(parent, kids, i) {
  const child = kids[i];
  if (!child) return [];
  const stacks = !parent.layout || parent.layout.mode === "absolute";
  if (!stacks && !child.absolute) return kids.slice(0, i).filter((s) => s && s.unreadable !== void 0 && paintsSurface(s));
  return kids.slice(0, i).filter((s) => s && typeof s === "object" && paintsSurface(s) && overlaps(s.box, child.box));
}
function memo(fn) {
  let cell = null;
  return () => (cell ??= { v: fn() }).v;
}
function walk(root, fn, prune, opts) {
  const pathOf = opts && opts.pathOf || ((n, i) => n.name || n.type || String(i));
  (function go(node, parentHidden, path24, ancestors, under, beneath) {
    if (!node || typeof node !== "object") return;
    const hidden = isHidden(node, parentHidden);
    if (hidden && prune) return;
    const backdrop = memo(() => beneath().reduce(laidOver, under()));
    const parentFrame = ancestors[ancestors.length - 1];
    const frame = { node, hidden, get backdrop() {
      return backdrop();
    }, get beneath() {
      return beneath();
    } };
    fn(node, {
      hidden,
      parentHidden: !!parentHidden,
      path: path24,
      parent: parentFrame ? parentFrame.node : null,
      depth: ancestors.length,
      ancestors,
      get backdrop() {
        return backdrop();
      },
      get beneath() {
        return beneath();
      }
    });
    const kids = Array.isArray(node.children) ? node.children : [];
    if (!kids.length) return;
    const inside2 = memo(() => paintOver(backdrop(), node));
    const chain = [...ancestors, frame];
    for (const [i, kid] of kids.entries()) go(kid, hidden, (path24 ? path24 + " > " : "") + pathOf(kid, i), chain, inside2, memo(() => beneathOf(node, kids, i)));
  })(root, false, root ? pathOf(root, 0) : "", [], () => NOTHING, () => []);
}
function walkWithHidden(root, fn, opts) {
  walk(root, fn, false, opts);
}

// bridge/src/svg-normalize.ts
var SVG_TOL = 0.01;
var TOL_EPS = 1e-9;
var ID_DEF_RE = /(?<![\w:-])id\s*=\s*(["'])(.*?)\1/g;
var ID_MARK = "\0";
var TOKEN_RE = /(\u0000id\d+\u0000)|(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-]))|(base64,[A-Za-z0-9+/=]+)|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function canonicalIds(svg) {
  const order = /* @__PURE__ */ new Map();
  ID_DEF_RE.lastIndex = 0;
  for (let m = ID_DEF_RE.exec(svg); m; m = ID_DEF_RE.exec(svg)) {
    const id = m[2];
    if (id && !order.has(id)) order.set(id, ID_MARK + "id" + order.size + ID_MARK);
  }
  if (!order.size) return svg;
  const alts = [...order.keys()].sort((x, y) => y.length - x.length).map(escapeRe).join("|");
  const re = new RegExp(`(?<![\\w:-])(id\\s*=\\s*["'])(` + alts + `)(?=["'])|#(` + alts + ")(?![\\w.:-])", "g");
  return svg.replace(re, (m, attr, defined, ref2) => {
    if (attr !== void 0 && defined !== void 0) return attr + (order.get(defined) ?? defined);
    if (ref2 !== void 0) return "#" + (order.get(ref2) ?? ref2);
    return m;
  });
}
var REL_TAG_RE = /<(?:use|image|pattern)\b[^>]*>/g;
var TRANSFORM_ATTR_RE = /(?<![\w:-])transform\s*=\s*(["'])([^"']*)\1/g;
var PATTERN_ATTR_RE = /(?<![\w:-])(?:x|y|width|height|patternTransform)\s*=\s*(["'])([^"']*)\1/g;
function relSpans(svg) {
  const spans = [];
  REL_TAG_RE.lastIndex = 0;
  for (let t = REL_TAG_RE.exec(svg); t; t = REL_TAG_RE.exec(svg)) {
    const re = t[0].startsWith("<pattern") ? /patternUnits\s*=\s*["']userSpaceOnUse/.test(t[0]) ? null : PATTERN_ATTR_RE : TRANSFORM_ATTR_RE;
    if (!re) continue;
    re.lastIndex = 0;
    for (let a = re.exec(t[0]); a; a = re.exec(t[0])) {
      const start = t.index + a.index + a[0].length - 1 - (a[2] || "").length;
      spans.push([start, start + (a[2] || "").length]);
    }
  }
  return spans;
}
function svgFingerprint(svg) {
  const nums = [];
  const rel = [];
  const text = canonicalIds(svg);
  const spans = relSpans(text);
  const inRel = (at) => spans.some(([s, e]) => at >= s && at < e);
  const skeleton = text.replace(TOKEN_RE, (m, _id, _hex, _b64, num4, at) => {
    if (num4 === void 0) return m;
    if (spans.length && inRel(at)) {
      rel.push(Number(num4));
      return "%";
    }
    nums.push(Number(num4));
    return "#";
  });
  return { skeleton, nums: Float64Array.from(nums), rel: Float64Array.from(rel) };
}
function numsWithin(a, b, tol = SVG_TOL) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x !== y && !(Math.abs(x - y) <= tol + TOL_EPS)) return false;
  }
  return true;
}
function relWithin(a, b, tol = SVG_TOL) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x !== y && !(Math.abs(x - y) <= Math.min(tol, tol * Math.max(Math.abs(x), Math.abs(y))) + TOL_EPS)) return false;
  }
  return true;
}
function sameSvg(a, b, tol = SVG_TOL) {
  const fa = svgFingerprint(a), fb = svgFingerprint(b);
  return fa.skeleton === fb.skeleton && numsWithin(fa.nums, fb.nums, tol) && relWithin(fa.rel, fb.rel, tol);
}

// bridge/src/png.ts
import { crc32, deflateSync, inflateSync } from "node:zlib";
var PngError = class extends Error {
};
var SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function chunks(b) {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new PngError("not a PNG (bad signature)");
  const out = [];
  let o = 8;
  while (o + 12 <= buf.length) {
    const len = buf.readUInt32BE(o);
    if (o + 12 + len > buf.length) throw new PngError("truncated PNG chunk");
    const type = buf.toString("latin1", o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
    if (crc32(buf.subarray(o + 4, o + 8 + len)) >>> 0 !== buf.readUInt32BE(o + 8 + len)) throw new PngError(`bad CRC in the ${type} chunk`);
    out.push({ type, data });
    o += 12 + len;
    if (type === "IEND") break;
  }
  if (!out.length || out[0]?.type !== "IHDR") throw new PngError("not a PNG (no IHDR)");
  return out;
}
function pngInfo(b) {
  let cs;
  try {
    cs = chunks(b);
  } catch {
    return null;
  }
  const ihdr = cs[0];
  if (!ihdr || ihdr.data.length < 13) return null;
  const d = ihdr.data;
  const info = { w: d.readUInt32BE(0), h: d.readUInt32BE(4), bitDepth: d[8] ?? 0, colorType: d[9] ?? 0, interlace: d[12] ?? 0, srgb: false, gama: null, iccp: null };
  for (const c of cs) {
    if (c.type === "sRGB") info.srgb = true;
    else if (c.type === "gAMA" && c.data.length >= 4) info.gama = c.data.readUInt32BE(0);
    else if (c.type === "iCCP") {
      const z = c.data.indexOf(0);
      info.iccp = c.data.toString("latin1", 0, z < 0 ? Math.min(79, c.data.length) : z);
    }
  }
  return info;
}
var MAX_DECODE_SIDE = 4096;
var MAX_DECODE_PIXELS = MAX_DECODE_SIDE * MAX_DECODE_SIDE;

// design-to-code/probe-match.ts
var CANONICAL_MATCHED_BY = ["tag", "tag-shared-path", "tag-alias", "text", "text-ordinal", "position", "frame"];
var normText = (s) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
var idSuffix = (id) => {
  const i = id.indexOf(";");
  return i === -1 ? null : id.slice(i + 1);
};
var PAINT_TYPES = /* @__PURE__ */ new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "POLYGON", "LINE"]);
function isSharedEdges(x) {
  return Array.isArray(x) && x.length === 4 && x.every((side) => Array.isArray(side) && side.every((n) => typeof n === "object" && n !== null && "dt" in n && (n.dt === null || typeof n.dt === "string") && "line" in n && (n.line === null || typeof n.line === "number" && n.line >= 0) && (!("outer" in n) || n.outer === true) && (!("row" in n) || n.row === true) && (!("by" in n) || Array.isArray(n.by) && n.by.every((b) => typeof b === "object" && b !== null && "dt" in b && (b.dt === null || typeof b.dt === "string") && "side" in b && (b.side === 0 || b.side === 1 || b.side === 2 || b.side === 3)))));
}

// design-to-code/text-lines.ts
var WIDE = /[\u1680\u2000-\u200a\u202f\u205f\u3000]/;
var wideUnknown = (text, families) => WIDE.test(text) && (/[\u1680\u2000-\u2002\u2004-\u2008\u200a\u202f\u205f]/.test(text) || families.some((f) => f !== "Arial"));
var ARABIC = /[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/;
var num3 = (x) => typeof x === "number";
var r24 = (n) => Math.round(n * 100) / 100;
var leadOf = (l) => /^\s*/.exec(l)?.[0] ?? "";
var tailOf = (l) => /\S/.test(l) ? /\s*$/.exec(l)?.[0] ?? "" : "";
var plain = (t) => t.replace(/\u00a0/g, " ");
function splitEnds(t) {
  const lines = t.split("\n"), first = lines.findIndex((l) => l.trim() !== ""), last = lines.findLastIndex((l) => l.trim() !== "");
  return first < 0 ? { before: 0, after: 0, body: "" } : { before: first, after: lines.length - 1 - last, body: lines.slice(first, last + 1).join("\n") };
}
var bareLines = (t) => t.split("\n").map((l) => l.trim()).join("\n");
var lettered = (t) => t.split("\n").flatMap((l, i) => l.trim() === "" ? [] : [i]);
function fitBlocks(design, lines, text) {
  const want = lettered(design), cuts = new Set(lines.blocks);
  if (!cuts.size || lettered(lines.shown).length !== want.length) return { lines, text };
  const fit = (t) => {
    const has = lettered(t);
    return t.split("\n").flatMap((_l, i) => {
      const k = has.indexOf(i);
      return [...k > 0 && cuts.has(k) ? Array.from({ length: (want[k] ?? 0) - (want[k - 1] ?? 0) - 1 }, () => null) : [], i];
    });
  };
  const order = fit(lines.shown), put = (t) => {
    const l = t.split("\n");
    return fit(t).map((i) => i === null ? "" : l[i] ?? "").join("\n");
  };
  const move = (list, none) => list && order.map((i) => i === null ? none : list[i] ?? none);
  const { at, lead, tail, spaces, tailSpaces, last, lastWidth, reach, leadAbove, tailBelow, soft } = lines, space = lines.space ?? 0;
  const moved = {
    at: move(at, null),
    lead: move(lead, 0),
    tail: move(tail, 0),
    spaces: move(spaces, space),
    tailSpaces: move(tailSpaces, space),
    last: move(last, null),
    lastWidth: move(lastWidth, null),
    reach: move(reach, null),
    leadAbove: leadAbove?.map((i) => order.indexOf(i)),
    tailBelow: tailBelow?.map((i) => order.indexOf(i)),
    soft: soft?.map((s) => ({ ...s, line: order.indexOf(s.line) }))
  };
  return { lines: { ...lines, ...Object.fromEntries(Object.entries(moved).filter(([, v]) => v !== void 0)), shown: put(lines.shown) }, text: put(text) };
}
function stepsOff(spec, design, lines, built, tolerance) {
  const want = lettered(design), off2 = [], unknown = [];
  if (lettered(lines.shown).length !== want.length) return { off: off2, unknown };
  const highOf = (i, size2, strut) => {
    const own = spec.lineHigh?.[i] && size2 !== void 0 ? spec.sizeHigh?.[String(size2)] : void 0;
    return own !== void 0 ? [own, strut ? Math.max(own, spec.sizeHigh?.[String(strut)] ?? Math.max(...Object.values(spec.sizeHigh ?? {}))) : own] : spec.lineHigh ? spec.lineHigh[i] ?? null : spec.lineHeight === void 0 ? null : [spec.lineHeight, spec.lineHeight];
  };
  for (const s of lines.steps ?? []) {
    const a = highOf(s.within ? s.line : s.line - 1, s.sizes?.[0], s.strut), b = highOf(s.line, s.sizes?.[1], s.strut), of = { line: s.line, ...s.within ? { within: true } : {} }, tol = (s.mixed ? 2 * tolerance : tolerance) + 0.01;
    const empty = s.within ? 0 : (want[s.line] ?? 0) - (want[s.line - 1] ?? 0) - 1, gap = s.within ? [0, 0] : spec.lineGaps ? spec.lineGaps[s.line - 1] ?? null : [0, empty];
    const fits = ([lo, hi], room2, by = s.step) => by >= lo + room2 - tol && by <= hi + room2 + tol;
    const byFont = s.natural === void 0 ? null : [s.natural, s.natural], auto = !s.set || built === null ? byFont : spec.lineAuto !== void 0 && !s.grown ? [Math.min(spec.lineAuto, s.natural ?? spec.lineAuto), Math.max(spec.lineAuto, s.natural ?? spec.lineAuto)] : null;
    const known = a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : !a && !b ? auto : null, base = known ?? byFont;
    if (!base) {
      unknown.push({ ...of, why: "height" });
      continue;
    }
    const row = spec.lineHeight ?? (s.set ? spec.lineAuto : void 0) ?? s.high ?? base[0], room = gap ? gap[0] + gap[1] * row : 0;
    if (!gap) {
      if (s.step < base[0] - tol && known) off2.push({ ...of, want: r24(base[0]), got: s.step });
      else unknown.push({ ...of, why: "spacing" });
      continue;
    }
    if (fits(base, room)) continue;
    if (!known) {
      unknown.push({ ...of, why: "height" });
      continue;
    }
    const more = built !== null && spec.lineHeight !== void 0 && Math.abs(built - spec.lineHeight) > tolerance && !spec.lineHigh ? built - spec.lineHeight : 0;
    if (more && (fits(base, room, s.step - more) || fits(base, room, s.step - more * (1 + empty)))) continue;
    off2.push({ ...of, want: r24((s.step < base[0] + room ? base[0] : base[1]) + room), got: s.step });
  }
  return { off: off2, unknown };
}
function judgeLines(spec, ends, lines, tolerance) {
  const by = (way) => judgeAs(spec, ends, lines, tolerance, way), first = by({}), right = first?.kind === "same";
  if (first === null || first.kind === "unknown") return first;
  const doubts = [
    [spec.wideUnknown === true, right ? [{ wide: 0 }] : Array.from({ length: 31 }, (_x, i) => ({ wide: 0.5 + i / 20 })), "how wide Figma draws the wide spaces of this text, or how it breaks a line at them, was not measured (only an em space, a thin space and U+3000 in Arial were)"],
    [lines.soft?.some((s) => s.or) === true, [{ other: true }], "a row has no room, or just enough, for the no-break or wide spaces after it, and whether Figma starts the next row with them was not measured"],
    [ARABIC.test(ends.body), [{ none: true }], "whether spaces at the ends of a line move Arabic text in Figma was not measured"]
  ];
  const why = doubts.find(([has, ways]) => has && ways.some((w) => by(w)?.kind === "same" !== right))?.[2];
  return why === void 0 ? first : { kind: "unknown", moot: true, why: `${why}, and only that decides whether the build is right` };
}
function judgeAs(spec, { body, before, after }, lines, tolerance, way) {
  const page = splitEnds(lines.shown), D = body.split("\n"), H = page.body.split("\n"), at = lines.at?.slice(page.before, page.before + H.length);
  if (!at || !lines.lead || !lines.tail || D.length !== H.length || D.some((l, i) => l.trim() === "" !== (at[i] === null || at[i] === void 0))) return null;
  const align = spec.align ?? "left";
  const wide = (want, have, shown, space, worth, own2) => {
    const w = want === "" || way.none ? 0 : space && worth !== null && /^ *$/.test(plain(want)) ? (worth ?? want.length) * space : own2 !== void 0 && !spec.lineSpaces ? own2 : plain(want) === plain(have) ? shown : null;
    return w !== null && spec.wideUnknown && way.wide !== void 0 && WIDE.test(want) ? w * way.wide : w;
  };
  const nth = lettered(body), own = (i) => lines.design?.[nth.indexOf(i)];
  const leads = D.map((l, i) => wide(leadOf(l), leadOf(H[i] ?? ""), lines.lead?.[page.before + i] ?? 0, lines.spaces?.[page.before + i] ?? lines.space, spec.lineSpaces?.[before + i]?.[0], own(i)?.[0]));
  const atEnd = (i) => after === 0 && i === D.length - 1;
  const tails = (hang) => D.map((l, i) => {
    const t = tailOf(l), bare = t.replace(/ +$/, ""), kept = hang || atEnd(i) ? bare : t;
    const all = spec.lineSpaces?.[before + i]?.[1], space = lines.tailSpaces?.[page.before + i] ?? lines.space, wideAs = own(i)?.[1];
    return wide(kept, tailOf(H[i] ?? ""), lines.tail?.[page.before + i] ?? 0, space, all && all * (kept.length / t.length), wideAs === void 0 || !space ? void 0 : wideAs + (kept.length - (atEnd(i) ? bare : t).length) * space);
  });
  const text = D.map((l) => l.trim() !== ""), got = at.filter((x) => typeof x === "number");
  const indent2 = (i) => spec.lineIndents?.[i + before] ?? 0;
  const shift = (l, t) => align === "left" ? lines.rtl ? t : l : align === "right" ? -(lines.rtl ? l : t) : (lines.rtl ? -1 : 1) * (l - t) / 2;
  const placed = (w, l, t) => {
    const room2 = spec.lineRoom;
    if (!num3(w) || !num3(room2) || l + w + t <= room2) return shift(l, t);
    return align === "center" ? (rtl ? -1 : 1) * (l + w / 2 - room2 / 2) : usesLead ? shift(l, t) : (align === "right" ? 1 : -1) * (l + w - room2);
  };
  const known = leads.filter((x, i) => text[i] === true && x !== null), sized = known.length > 0 && Math.max(...known) - Math.min(...known) > 0.5;
  const last = lines.last?.slice(page.before, page.before + H.length), wraps = lines.wraps !== void 0 || (last?.some((x) => x !== null) ?? false), edge = wraps || spec.linesWrap === true, alike = !edge && !sized && new Set(D.filter((_l, i) => text[i]).map((l) => plain(leadOf(l)))).size === 1;
  const rtl = lines.rtl === true, usesLead = align === "center" || align === "left" !== rtl, usesTail = align === "center" || align === "left" === rtl;
  if (usesLead && !alike && leads.some((x, i) => text[i] && x === null)) {
    const flat = got.every((x) => Math.abs(x) <= tolerance);
    return flat && !edge ? { kind: "off", want: [], got } : { kind: "unknown", why: "its lines start with a tab or another space than the page's, whose width in Figma is not known" };
  }
  const other = (i) => plain(leadOf(D[i] ?? "")) !== plain(leadOf(H[i] ?? ""));
  if (lines.tailBelow?.length) return { kind: "below" };
  if (lines.leadAbove?.some((i) => other(i - page.before))) return { kind: "above" };
  let breaks = false;
  if (!usesLead && num3(spec.lineRoom)) for (const [i] of D.entries()) {
    const at2 = lines.reach?.[page.before + i], lead = leads[i];
    if (!text[i] || !other(i) && Math.abs((lines.indent ?? 0) - (lines.indent ? indent2(0) : 0)) <= tolerance) continue;
    if (!at2 || !num3(lead)) {
      breaks ||= num3(last?.[i]);
      continue;
    }
    const from = lead + indent2(i), room2 = spec.lineRoom, after2 = tails(true)[i];
    const full2 = from + at2[0] + (at2[1] === null ? after2 ?? 0 : 0);
    if (full2 > room2 + 1 && at2[2] > 1 || at2[1] !== null && from + at2[1] + (at2[3] ?? 0) * (spec.wideUnknown ? way.wide ?? 1 : 1) + (after2 ?? 0) < room2 - 1) return { kind: "breaks" };
    breaks ||= after2 === null || full2 > room2 + 0.1 && (at2[2] > 1 || / /.test(leadOf(D[i] ?? ""))) || at2[1] !== null && from + at2[1] < room2 - 0.1;
  }
  const softs = lines.soft ?? [], room = (s) => {
    const [l, t] = s === void 0 || way.none ? [0, 0] : way.other && s.or ? s.or : [s.lead, s.tail], k = spec.wideUnknown ? way.wide ?? 1 : 1;
    return [l * k, t * k];
  };
  const softOf = (i, last2) => room(softs.find((x) => x.at === void 0 && x.last === (last2 || void 0) && x.line === page.before + i));
  if (softs.some((s) => s.elsewhere && !(way.other && s.or))) return { kind: "breaks", wide: true };
  if (!usesLead && num3(spec.lineRoom)) for (const s of softs) {
    const w = s.last ? lines.lastWidth?.[s.line] : void 0;
    breaks ||= s.carried === true && num3(w) && room(s)[0] + w > spec.lineRoom;
  }
  let off2 = null;
  const t0 = tails(false), full = usesTail && num3(spec.lineRoom) && D.some((l, i) => {
    const w = num3(last?.[i]) ? lines.lastWidth?.[page.before + i] : lines.reach?.[page.before + i]?.[0], room2 = spec.lineRoom;
    return text[i] === true && !atEnd(i) && / $/.test(l) && num3(w) && num3(room2) && (num3(last?.[i]) ? 0 : (leads[i] ?? 0) + indent2(i)) + w + (t0[i] ?? 0) > room2;
  });
  for (const hang of full ? [false, true] : [false]) {
    const t = hang ? tails(true) : t0;
    if (usesTail && t.some((x, i) => text[i] && x === null)) return { kind: "unknown", why: "its lines end with a tab or another space than the page's, whose width in Figma is not known" };
    const wants = D.flatMap((_l, i) => text[i] ? [placed(lines.reach?.[page.before + i]?.[0], lines.leadAbove?.includes(page.before + i) ? 0 : (alike ? 0 : leads[i] ?? 0) + indent2(i), num3(last?.[i]) ? softOf(i, false)[1] : t[i] ?? 0)] : []);
    const ends = D.flatMap((_l, i) => num3(last?.[i]) ? [{ want: placed(lines.lastWidth?.[page.before + i], softOf(i, true)[0], t[i] ?? 0), got: last[i] }] : []);
    const middle = [...lines.wraps === void 0 ? [] : [{ want: 0, got: lines.wraps }], ...softs.flatMap((s) => s.at === void 0 ? [] : [{ want: shift(...room(s)), got: s.at }])];
    const rows = [...wants.map((want, i) => ({ want, got: got[i] ?? 0 })), ...ends, ...middle], base = Math.min(...rows.map((x) => x.want), ...edge && !ends.length ? [0] : []);
    if (rows.every((x) => Math.abs(x.want - base - (x.got ?? 0)) <= tolerance)) return hang ? { kind: "unknown", why: "a line has no room for all the spaces after it, and whether Figma moves it by those that fit is not known" } : { kind: "same", ...breaks ? { breaks: true } : {} };
    off2 ??= { kind: "off", want: rows.map((x) => r24(x.want - base)), got: rows.map((x) => x.got ?? 0) };
  }
  if (off2 && lines.design && D.some((l) => /\t/.test((usesLead ? leadOf(l) : "") + (usesTail ? tailOf(l) : ""))))
    return !edge && got.every((x) => Math.abs(x) <= tolerance) ? { kind: "off", want: [], got } : { kind: "unknown", why: "its lines start or end with a tab, whose width in Figma is not known" };
  return off2;
}
function lettersOf(spec, designText, lines, box) {
  if (spec.positionFrom !== "renderBox" && spec.widthFrom !== "renderBox" || !/[\u1680\u2000-\u200a\u202f\u205f]/.test(designText)) return spec;
  if (!lines?.wide) return lines?.wideUnread || !lines && (spec.lineRoom !== void 0 || WIDE_END.test(designText)) ? "unread" : spec;
  const [l, r] = lines.wide, w = box?.w;
  if (l === 0 && r === 0) return spec;
  if (spec.wideUnknown) {
    if (spec.widthFrom !== "renderBox" || !num3(spec.width) || !num3(w)) return "unread";
    if (Math.abs(spec.width - w) <= 1) return spec;
    if (Math.abs(spec.width - w - l - r) > 1) return "unread";
  }
  return { ...spec, ...spec.positionFrom === "renderBox" && num3(spec.x) ? { x: r24(spec.x + l) } : {}, ...spec.widthFrom === "renderBox" && num3(spec.width) ? { width: r24(spec.width - l - r) } : {} };
}
var WIDE_END = /(^|\n)[^\S\n]*[\u1680\u2000-\u200a\u202f\u205f]|[\u1680\u2000-\u200a\u202f\u205f][^\S\n]*(\n|$)/;
function boxHolds(spec, designText, lines, el, tolerance, field2) {
  const D = splitEnds(designText), body = D.body.split("\n"), align = spec.align ?? "left";
  if (field2 === "x" && spec.positionFrom === "box" && lines.rtl && align === "left" && num3(spec.x) && num3(lines.held?.[0]) && Math.abs(lines.held[0] - spec.x) <= tolerance && plain(tailOf(D.body)) === plain(tailOf(splitEnds(lines.shown).body)) && /[^\S \n] *(\n|$)/.test(D.body)) return lines.at === void 0 || judgeLines(spec, D, lines, tolerance)?.kind === "same";
  if (spec.positionFrom !== "box" || spec.widthFrom || !num3(spec.x) || !num3(spec.width) || !num3(lines.x) || !/(^|\n)[^\S\n]+\S|\S[^\S\n]+(\n|$)/.test(D.body)) return false;
  const { x, width } = spec, judged = lines.at ? judgeLines(spec, D, lines, tolerance) : body.length > 1 ? null : { kind: "same" };
  if (judged?.kind !== "same" && !(judged?.kind === "unknown" && judged.moot) || ![lines.held ?? [], [el.x, el.w]].some(([l, w]) => num3(l) && num3(w) && Math.abs(l - x) <= tolerance && Math.abs(w - width) <= 1)) return false;
  const { space, design } = lines, leads = body.filter((l) => l.trim() !== "").map((l) => leadOf(l));
  if (!design && !leads.every((l) => /^ *$/.test(plain(l))) || spec.lineSpaces || lines.spaces || !num3(space)) return false;
  if (align !== "left" && !lines.last && !lines.wraps && !spec.lineIndents) {
    const tail = (l, i) => design?.[i]?.[1] ?? (i === lettered(D.body).length - 1 && !D.after ? tailOf(l).replace(/ +$/, "") : tailOf(l)).length * space, page = splitEnds(lines.shown), nth = lettered(page.body);
    const at = body.filter((l) => l.trim() !== "").map((l, i, all) => {
      const w = all.length === 1 ? el.letters : lines.reach?.[page.before + (nth[i] ?? 0)]?.[0], lead = design?.[i]?.[0] ?? leadOf(l).length * space, [a, b] = lines.rtl ? [tail(l, i), lead] : [lead, tail(l, i)];
      return num3(w) ? x + (align === "right" ? width - b - w : (width + a - b - w) / 2) : null;
    });
    return !at.every(num3) || Math.abs(lines.x - Math.min(...at)) <= tolerance;
  }
  return align !== "left" || lines.rtl === true || Math.abs(lines.x - x - Math.min(...leads.map((l, i) => design?.[i]?.[0] ?? l.length * space))) <= tolerance;
}
function sharedLead(t) {
  const leads = t.split("\n").filter((l) => l.trim() !== "").map((l) => plain(leadOf(l)));
  let out = leads[0] ?? "";
  for (const l of leads) while (!l.startsWith(out)) out = out.slice(0, -1);
  return out;
}
function sharedPlace(spec, body, lines, ink, tolerance) {
  const want = sharedLead(body), have = sharedLead(splitEnds(lines.shown).body);
  if (want === have) return true;
  if (spec.x === void 0 || lines.x === void 0 || spec.list) return null;
  if (spec.positionFrom === "box" && want === "" && !/^\s|[^\S \n] *$/m.test(body)) return Math.abs(spec.x - lines.x) <= tolerance;
  if (spec.positionFrom === "renderBox") return spec.x >= lines.x - tolerance && spec.x <= lines.x + Math.max(0, ink) + tolerance;
  return (spec.align ?? "left") !== "left" || !/^ *$/.test(want) || lines.space === void 0 || spec.lineSpaces || lines.spaces?.some((w) => w !== lines.spaces?.[0]) ? null : Math.abs(spec.x + want.length * (lines.spaces?.[0] ?? lines.space) - lines.x) <= tolerance;
}
var NO_WIDTH = /[\u00ad\u200b\u200e\u200f\u2060\ufeff]|(?<=^|\s)[\u200c\u200d]|[\u200c\u200d](?=\s|$)/gu;
var dropNoWidth = (t) => t.replace(NO_WIDTH, "");
var noWidthIn = (t) => [...new Set(t.match(NO_WIDTH) ?? [])].map((ch) => `\\u${(ch.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`).join(", ");

// design-to-code/verify-expect.ts
function paintsShown(fills) {
  const shown = fills.filter((p) => !!p && p.visible !== false);
  const cover = shown.findLastIndex((p) => p.type === "solid" && !p.blend && parseCssColor(p.color)?.a === 1);
  return shown.slice(Math.max(0, cover));
}
function solidDrawn(fills) {
  const shown = paintsShown(fills), from = shown.findIndex((p) => p.type === "solid");
  if (from < 0) return null;
  const rest = shown.slice(from), end = rest.findIndex((p) => p.type !== "solid");
  const run = (end < 0 ? rest : rest.slice(0, end)).filter((p) => p.type === "solid");
  const base = run[0];
  if (!base) return null;
  if (run.length === 1) return { color: normColor(base.color) };
  let seen = parseCssColor(base.color);
  for (const p of run.slice(1)) {
    const top = parseCssColor(p.color);
    if (!top || !seen || p.blend) return { color: null };
    const a = top.a + seen.a * (1 - top.a), mix = (t, u, ua) => a === 0 ? 0 : (t * top.a + u * ua * (1 - top.a)) / a;
    seen = { r: mix(top.r, seen.r, seen.a), g: mix(top.g, seen.g, seen.a), b: mix(top.b, seen.b, seen.a), a };
  }
  const under = normColor(base.color);
  return { color: seen && normColor(formatHex(seen)), ...under !== null ? { under } : {} };
}
var STATE_WORD = /(?:^|[^a-z])(hover(?:ed)?|pressed|focus(?:ed)?)(?:[^a-z]|$)/i;
var normState = (w) => /^hover/i.test(w) ? "hover" : /^press/i.test(w) ? "pressed" : "focus";
function drawnStateOf(n) {
  const fillTok = n.tokens && typeof n.tokens.fills === "string" && n.tokens.fills || Array.isArray(n.fills) && n.fills.map((f) => f && f.tokens && f.tokens.color).find((t) => typeof t === "string") || null;
  const word = fillTok ? STATE_WORD.exec(fillTok)?.[1] : void 0;
  if (word !== void 0) return { state: normState(word), why: `its fill is bound to '${fillTok}'` };
  for (const [k, v] of Object.entries(n.props || {})) {
    if (typeof v === "string" && /^\s*(hover(?:ed)?|pressed|focus(?:ed)?)\s*$/i.test(v)) return { state: normState(v.trim()), why: `variant ${k}=${v}` };
  }
  for (const pair of String(n.component || "").split(",")) {
    const [k, v] = pair.split("=").map((s) => s && s.trim());
    if (k && v && /^(hover(?:ed)?|pressed|focus(?:ed)?)$/i.test(v)) return { state: normState(v), why: `variant ${k}=${v}` };
  }
  return null;
}
var isPaintNode = (n) => PAINT_TYPES.has(n.type) || typeof n.asset === "string" && /\.svg$/i.test(n.asset);
function isPlaceholder(n) {
  if (n.type !== "TEXT") return false;
  const toks = [n.tokens && n.tokens.fills, ...Array.isArray(n.fills) ? n.fills.map((f) => f && f.tokens && f.tokens.color) : []];
  return toks.some((t) => typeof t === "string" && /placeholder/i.test(t)) || /placeholder/i.test(n.name || "");
}
var indentedInk = (n, capture = false) => n.type === "TEXT" && typeof n.text === "string" && (/^\s+\S/.test(n.text) || /\S/.test(n.text) && indentsFirst(n) || spacedInBox(n, n.text) || !capture && blankIsWidest(n)) && num(n.renderBox?.x) && num(n.renderBox?.w) && !(Array.isArray(n.effects) && n.effects.length > 0) && !n.strokes && !n.font?.decoration && !(n.runs ?? []).some((r) => r.font?.decoration);
var spacedInBox = (n, text) => (n.font?.align === "center" || n.font?.align === "right") && /(^|[\n\u2028\u2029])[^\S\n\u2028\u2029]+\S|\S[^\S\n\u2028\u2029]+[\n\u2028\u2029]|\S\s*[^\S \n\u2028\u2029] *$/.test(text);
var blankIsWidest = (n) => {
  const sizes = [n.font, ...(n.runs ?? []).map((r) => r.font)].flatMap((f) => num(f?.size) ? [f.size] : []), w = n.box?.w, apart2 = n.font?.letterSpacing;
  const most = Math.max(...sizes), more = num(apart2?.value) ? Math.max(0, apart2.unit === "px" ? apart2.value : apart2.value / 100 * most) : 0;
  return n.type === "TEXT" && n.autoResize === "width_and_height" && typeof n.text === "string" && /\S/.test(n.text) && num(w) && n.text.split(/[\n\u2028\u2029]/).some((l) => l !== "" && l.trim() === "" && Array.from(l).reduce((s, c) => s + (/[ \t\u00a0]/.test(c) ? 0.65 : 1.15) * most + more, 0) >= w);
};
var indentsFirst = (n) => ((n.font?.paragraphIndent ?? n.runs?.[0]?.paragraphIndent) || 0) > 0;
var shadowed = (n) => Array.isArray(n.effects) && n.effects.length > 0;
function framePosition(n, frame, capture = false) {
  if (!frame || !num(frame.x) || !num(frame.y)) return null;
  const b = n.box || {}, rb = n.renderBox;
  if (n.type === "TEXT") {
    const align = n.font && n.font.align;
    if (capture && shadowed(n) && n.autoResize !== "width_and_height" && align !== void 0 && align !== "left") return null;
    if (num(b.x) && !indentedInk(n, capture) && (n.autoResize === "width_and_height" || align === void 0 || align === "left")) return { x: r2(b.x - frame.x), source: "box" };
    if (rb && num(rb.x)) return { x: r2(rb.x - frame.x), source: "renderBox" };
    if (num(b.x)) return { x: r2(b.x - frame.x), source: "box" };
    return null;
  }
  if (num(b.x) && num(b.y)) return { x: r2(b.x - frame.x), y: r2(b.y - frame.y), source: "box" };
  if (rb && num(rb.x) && num(rb.y) && num(b.w) && num(b.h) && Math.abs(rb.w - b.w) <= 0.5 && Math.abs(rb.h - b.h) <= 0.5) {
    return { x: r2(rb.x - frame.x), y: r2(rb.y - frame.y), source: "renderBox" };
  }
  return null;
}
var inFlowChildren = (n) => (Array.isArray(n.children) ? n.children : []).filter((c) => c && !c.hidden && !c.absolute);
var growsAlong = (c, dir) => {
  const lc = c;
  return lc.grow === 1 || lc.grow === true || (dir === "column" ? lc.heightMode === "fill" : lc.widthMode === "fill");
};
var PAD_KEYS = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
function wrapLines(mainSizes, crossSizes, inner, gap, crossGap) {
  if (!num(inner) || !mainSizes.every(num) || !crossSizes.every(num)) return void 0;
  const lines = [];
  let used = -1;
  mainSizes.forEach((w, i) => {
    const h = crossSizes[i] ?? 0;
    if (used >= 0 && used + gap + w <= inner + 1) {
      used += gap + w;
      lines[lines.length - 1] = Math.max(lines[lines.length - 1] ?? 0, h);
    } else {
      used = w;
      lines.push(h);
    }
  });
  return lines.reduce((s, v) => s + v, 0) + crossGap * Math.max(0, lines.length - 1);
}
function trackGap(L, dir) {
  if (dir === "row") return typeof L.rowGap === "number" ? L.rowGap : 0;
  return typeof L.columnGap === "number" ? L.columnGap : typeof L.rowGap === "number" ? L.rowGap : 0;
}
function padOf(L) {
  const pad = Array.isArray(L.padding) ? L.padding.slice(0, 4) : PAD_KEYS.map((k) => L[k]);
  return [0, 1, 2, 3].map((i) => {
    const v = pad[i];
    return typeof v === "number" ? v : 0;
  });
}
function contentExtent(n, L, ax) {
  const b = n.box;
  if (!b || L.display === "grid" || L.mode === "absolute") return null;
  const dir = L.flexDirection === "column" ? "column" : "row";
  const flow = inFlowChildren(n);
  const sizes = flow.map((c) => c.box ? ax === "x" ? c.box.w : c.box.h : void 0);
  if (!flow.length || !sizes.every(num)) return null;
  const spaced = L.justifyContent === "space-between" || L.justifyContent === "space-evenly" || L.justifyContent === "space-around";
  const g = !spaced && typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" && !spaced ? L.itemSpacing : 0;
  const main2 = dir === "row" === (ax === "x");
  const wraps = L.flexWrap === "wrap";
  if (main2 && !wraps) return sizes.reduce((s, v) => s + v, 0) + g * Math.max(0, flow.length - 1);
  if (!main2 && wraps) {
    const pad = padOf(L);
    const mainSize = ax === "x" ? b.h : b.w;
    const [m0, m1] = ax === "x" ? [0, 2] : [3, 1];
    const mainSizes = flow.map((c) => c.box ? ax === "x" ? c.box.h : c.box.w : void 0);
    return wrapLines(mainSizes, sizes, mainSize - (pad[m0] ?? 0) - (pad[m1] ?? 0), g, trackGap(L, dir)) ?? Math.max(...sizes);
  }
  return Math.max(...sizes);
}
function paddingNotShown(n, L, pad) {
  const b = n.box;
  if (!b || L.display === "grid" || L.mode === "absolute") return [];
  const dir = L.flexDirection === "column" ? "column" : "row";
  const flow = inFlowChildren(n);
  const out = [];
  for (const ax of ["x", "y"]) {
    if (ax === "x" ? n.widthMode : n.heightMode) continue;
    const size2 = ax === "x" ? b.w : b.h;
    const [i0, i1] = ax === "x" ? [3, 1] : [0, 2];
    const a = pad[i0] ?? 0, z = pad[i1] ?? 0;
    if (!num(size2) || a === 0 && z === 0) continue;
    const sides = ax === "x" ? ["left", "right"] : ["top", "bottom"];
    const main2 = dir === "row" === (ax === "x");
    const dim = ax === "x" ? "width" : "height";
    const wraps = L.flexWrap === "wrap";
    const content = contentExtent(n, L, ax);
    if (content !== null) {
      if (a + z + content > size2 + 1) {
        const al0 = main2 ? L.justifyContent : L.alignItems;
        const al = al0 === "space-around" || al0 === "space-evenly" ? "center" : al0;
        const lost = al === "center" ? sides : al === "flex-end" ? [sides[0] ?? "left"] : [sides[1] ?? "right"];
        const shown = lost.filter((sd) => (pad[PAD_SIDES.indexOf(sd)] ?? 0) !== 0);
        if (shown.length) out.push({ sides: shown, why: `padding ${a}+${z} plus its content (${r2(content)}px) exceeds the fixed ${size2}px ${dim}, and the content is ${al === "center" ? "centred" : al === "flex-end" ? "end-aligned" : "start-aligned"} \u2014 the design cannot show the ${shown.join("/")} padding, so the build need not have it` });
        continue;
      }
    }
    const centred = main2 ? L.justifyContent === "center" : L.alignItems === "center" && !(wraps && L.alignContent === "space-between");
    const grows = flow.some((c) => main2 ? growsAlong(c, dir) : (ax === "x" ? c.widthMode === "fill" : c.heightMode === "fill") || c.alignSelf === "stretch");
    if (flow.length && centred && a === z && !grows && !(main2 && wraps))
      out.push({ sides, why: `content centred in a fixed ${size2}px ${dim} with equal padding (${a}) \u2014 the padding moves nothing, so the build need not have it` });
  }
  return out;
}
function stackedAt(p, n, ax) {
  const L = p.layout, size2 = ax === "x" ? p.box?.w : p.box?.h, own = ax === "x" ? n.box?.w : n.box?.h;
  if (!L || !num(size2) || !num(own) || n.absolute || L.display === "grid" || L.mode === "absolute" || L.flexWrap === "wrap") return null;
  const pad = padOf(L), [start = 0, end = 0] = ax === "x" ? [pad[3], pad[1]] : [pad[0], pad[2]], flow = inFlowChildren(p), main2 = L.flexDirection !== "column" === (ax === "x"), content = contentExtent(p, L, ax);
  if (!main2) {
    const by = n.alignSelf ?? L.alignItems;
    return by === "center" ? (start + size2 - end - own) / 2 : by === "max" || by === "flex-end" ? size2 - end - own : by === "baseline" ? null : start;
  }
  if (content === null || L.justifyContent === "space-around" || L.justifyContent === "space-evenly") return null;
  const spread = L.justifyContent === "space-between", gap = spread ? Math.max(0, (size2 - start - end - content) / Math.max(1, flow.length - 1)) : L.gap ?? 0;
  const before = flow.slice(0, flow.indexOf(n)).reduce((s, c) => s + ((ax === "x" ? c.box?.w : c.box?.h) ?? 0) + gap, 0), free = size2 - start - end - content;
  return start + before + (spread ? 0 : L.justifyContent === "center" ? free / 2 : L.justifyContent === "flex-end" ? free : 0);
}
function clippedOf(n, around) {
  if (n.type !== "TEXT" || !around.some((a) => a.clip === true)) return void 0;
  const plain2 = !n.strokes && !(n.effects ?? []).length, align = n.font?.align;
  const of = (ax) => {
    const sizeOf = (b) => ax === "x" ? b?.w : b?.h;
    let at = null, lo = -Infinity, hi = Infinity, least = Infinity;
    for (const [i, a] of [...around, n].entries()) {
      const p = around[i - 1], own = a.box?.[ax], within = p && at !== null ? stackedAt(p, a, ax) : null;
      at = num(own) ? own : at !== null && within !== null ? at + within : null;
      const size3 = sizeOf(a.box);
      if (a === n || a.clip !== true || !num(size3)) continue;
      if (at === null) least = Math.min(least, size3);
      else {
        lo = Math.max(lo, at);
        hi = Math.min(hi, at + size3);
      }
    }
    const size2 = sizeOf(n.box), ink = n.renderBox?.[ax], inkSize = sizeOf(n.renderBox), inked = plain2 && num(ink) && num(inkSize);
    if (!num(size2)) return void 0;
    if (size2 > least + 1 || at === null && size2 > hi - lo + 1) return [0, 0];
    if (at === null) return void 0;
    const from = inked ? Math.min(at, ink) : at, to = inked ? Math.max(at + size2, ink + inkSize) : at + size2, zero = at + (ax === "y" ? 0 : align === "center" ? size2 / 2 : align === "right" ? size2 : 0);
    return from < lo - 1 || to > hi + 1 ? [from < lo - 1 ? r2(lo - zero) : null, to > hi + 1 ? r2(hi - zero) : null] : void 0;
  };
  const x = of("x"), y = of("y");
  return x || y ? { ...x ? { x } : {}, ...y ? { y } : {} } : void 0;
}
var lineBoxWhy = (lh, h) => `the line box (${r2(lh)}px) is taller than the fixed text box (${r2(h)}px): Figma lets the line overflow the box \u2014 the build chooses: line-height ${r2(lh)} (the text overflows its box, as in Figma) or ${r2(h)} (the glyphs sit about ${r2((lh - h) / 2)}px higher); the TEXT height is not compared`;
function expectNode(n, ctx = {}) {
  const spec = { nodeId: n.id, name: n.name, type: n.type, ...ifDefined("path", ctx.path) };
  const notComparable = [];
  const skip = (field2, value, why) => notComparable.push({ nodeId: n.id, name: n.name, field: field2, value, why });
  const placeholder = n.type === "TEXT" && (ctx.planPlaceholder === true || !ctx.capture && isPlaceholder(n));
  const x = { n, spec, skip, paints: Array.isArray(n.fills) ? n.fills : [], placeholder, ...ifDefined("parentWidthMode", ctx.parentWidthMode), ...ctx.capture ? { capture: true } : {}, ...placeholder && ctx.planPlaceholder === true ? { placeholderFrom: "plan" } : {} };
  expectText(x);
  expectFont(x);
  if (ctx.capture) {
    expectParts(x);
    expectBare(x, ctx.frame);
    expectPaints(x);
  } else {
    expectLines(x, ctx.frame);
    expectLineGaps(x);
  }
  expectPaint(x);
  expectPlaceholder(x);
  expectStroke(x);
  expectRadius(x);
  expectLayout(x);
  if (n.box) expectSize(x, n.box);
  expectPosition(x, ctx.frame);
  expectOpacity(x);
  if (!ctx.capture) expectDrawnState(x, ctx.inheritedState);
  expectUncompared(x);
  if (n.tokens && Object.keys(n.tokens).length) spec.tokens = n.tokens;
  if (ctx.frameId) spec.frameId = ctx.frameId;
  return { spec, notComparable };
}
function expectText({ n, spec, skip }) {
  if (n.text != null) spec.text = n.text;
  const fcase = n.font ? n.font.case : void 0;
  if (n.text != null && (fcase === "upper" || fcase === "lower" || fcase === "title")) spec.textCase = fcase;
  else if (n.text != null && (fcase === "small_caps" || fcase === "small_caps_forced"))
    skip("text case", fcase, "small caps (font-variant) not compared \u2014 Figma draws the stored characters as small capitals; the build's font-variant is not measured");
}
function expectLineGaps({ n, spec, placeholder }) {
  const runs = Array.isArray(n.runs) ? n.runs : [], font = n.font, text = spec.text;
  if (n.type !== "TEXT" || text === void 0 || placeholder || !font) return;
  if (wideUnknown(text, [font.family, ...runs.map((r) => r?.font?.family ?? font.family)])) spec.wideUnknown = true;
  const own = runs.flatMap((r) => Array.from({ length: r?.text?.length ?? 0 }, () => r)), gaps = [];
  const highOf = (r) => lineHeightPx(r?.font?.lineHeight ?? font.lineHeight, r?.font?.size ?? font.size), lines = [];
  let at = 0, sum = [0, 0], began = false;
  for (const [i, part] of text.split(/([\n\u2028\u2029])/).entries()) {
    const r = own[at], next = own[at + 1];
    if (i % 2 === 1) {
      const apart2 = r?.paragraphSpacing ?? font.paragraphSpacing ?? 0, items = font.listSpacing ?? 0, listed4 = runs.length ? !!r?.list : !!n.list;
      if (part === "\n" && runs.length && listed4 !== !!(next ?? r)?.list && apart2 !== items) sum = null;
      else if (part === "\n" && sum) sum[0] += listed4 ? items : apart2;
    } else if (part.trim() !== "") {
      if (began) gaps.push(sum && [r2(sum[0]), sum[1]]);
      began = true;
      sum = [0, 0];
      const highs = (own.length ? [...new Set(own.slice(at, at + part.length))] : [void 0]).map(highOf), known = highs.filter(num), most = Math.max(...known);
      lines.push(known.length < highs.length ? null : [n.autoResize === "width_and_height" ? most : Math.min(...known), most]);
    } else if (sum) {
      const high = highOf(r);
      if (high == null) sum[1]++;
      else sum[0] += high;
    }
    at += part.length;
  }
  if ([n, ...runs].some((r) => r?.list)) spec.list = true;
  if (gaps.some((g) => g === null || g[0] !== 0 || g[1] !== 0)) spec.lineGaps = gaps;
  if (lines.some((l) => l === null ? spec.lineHeight !== void 0 : l[0] !== spec.lineHeight || l[1] !== spec.lineHeight)) {
    spec.lineHigh = lines;
    const by = Map.groupBy(runs.filter((q) => q?.text?.trim()), (q) => q.font?.size ?? font.size);
    const known = [...by].flatMap(([size2, of]) => {
      const highs = [...new Set(of.map(highOf))];
      return num(size2) && highs.length === 1 && num(highs[0]) ? [[String(size2), highs[0]]] : [];
    });
    if (known.length) spec.sizeHigh = Object.fromEntries(known);
  }
  const spaced = (font.paragraphSpacing ?? 0) !== 0 || (font.listSpacing ?? 0) !== 0;
  if (spec.lineHeight === void 0 && n.autoResize === "width_and_height" && num(n.box?.h) && !runs.length && !spaced && !font.leadingTrim) spec.lineAuto = r2(n.box.h / text.split(/[\n\u2028\u2029]/).length);
}
function expectLines({ n, spec, placeholder }, frame) {
  const runs = Array.isArray(n.runs) ? n.runs : [], font = n.font, text = spec.text;
  if (n.type !== "TEXT" || text === void 0 || placeholder || !font || font.hangingPunctuation) return;
  const listed4 = [n, ...runs].some((r) => r?.list || r?.indent), items = runs.length ? runs : [n];
  if (listed4 && (new Set(items.map((r) => `${String(r?.list)} ${String(r?.indent)}`)).size > 1 || !items[0]?.list || (font.align ?? "left") !== "left" || font.paragraphIndent || runs.some((r) => r?.paragraphIndent) || /^\s*[\n\u2028\u2029]|[\n\u2028\u2029]\s*$/.test(text))) return;
  spec.align = font.align === "center" || font.align === "right" ? font.align : "left";
  const own = runs.flatMap((r) => Array.from({ length: r?.text?.length ?? 0 }, () => r)), indents = [], worth = [];
  const spacesOf2 = (from, to, by) => {
    const f = own[by]?.font, size2 = num(f?.size) ? f.size : font.size;
    let sum = 0;
    for (const r of own.slice(from, to)) {
      const g = r?.font, high2 = num(g?.size) ? g.size : font.size;
      if ((g?.family ?? font.family) !== (f?.family ?? font.family) || JSON.stringify(g?.letterSpacing) !== JSON.stringify(f?.letterSpacing) || !num(size2) || !num(high2) || size2 <= 0) return null;
      sum += high2 / size2;
    }
    return r2(sum);
  };
  let at = 0;
  for (const [i, part] of text.split(/([\n\u2028\u2029])/).entries()) {
    if (i % 2 === 0) {
      indents.push(i > 0 && text[at - 1] !== "\n" ? 0 : font.paragraphIndent ?? own[at]?.paragraphIndent ?? 0);
      const lead = leadOf(part).length, tail = tailOf(part).length, end = at + part.length;
      worth.push([lead < part.length ? spacesOf2(at, at + lead, at + lead) : 0, spacesOf2(end - tail, end, end - tail - 1)]);
      if (own.length === text.length && (worth.at(-1)?.[0] !== (lead < part.length ? lead : 0) || worth.at(-1)?.[1] !== tail)) spec.lineSpaces = worth;
    }
    at += part.length;
  }
  if (listed4) return;
  if (indents.some((x) => x !== 0)) spec.lineIndents = indents;
  if (n.autoResize !== "width_and_height" && num(n.box?.w)) {
    spec.lineRoom = n.box.w;
    if (spec.align !== "left" && num(n.box.x) && num(frame?.x)) spec.lineRoomX = r2(n.box.x - frame.x);
  }
  if (n.autoResize === "height" && num(n.box?.h) && spec.lineHeight !== void 0 && spec.lineHeight > 0 && !font.paragraphSpacing && !runs.length && Math.round(n.box.h / spec.lineHeight) > indents.length) spec.linesWrap = true;
  const { before, after, body } = splitEnds(text);
  const hugs = n.autoResize === "height" || n.autoResize === "width_and_height", h = n.box?.h, high = spec.lineHeight ?? (n.autoResize === "width_and_height" && num(h) && !runs.length && !font.paragraphSpacing ? h / indents.length : void 0);
  const inked = !n.strokes && !(n.effects ?? []).length && num(n.renderBox?.h) && num(font.size) && high !== void 0 ? 1 + Math.max(0, Math.round((n.renderBox.h - font.size) / high)) : void 0;
  const free = hugs || font.valign === void 0 ? 0 : num(h) && high !== void 0 && inked !== void 0 ? (h - (before + inked + after) * high) * (font.valign === "bottom" ? 1 : 0.5) : void 0;
  if (body && (before || after && !hugs && font.valign !== void 0) && high !== void 0 && free !== void 0) {
    spec.firstLineIn = r2(free + before * high);
    if (num(n.box?.y) && num(frame?.y)) spec.firstLineTop = r2(n.box.y - frame.y + free + before * high);
  }
  if (after && body) {
    if (!hugs) {
      if (font.valign === void 0 || free !== void 0) spec.linesHeight = null;
    } else if (num(n.box?.h)) spec.linesHeight = n.box.h;
  }
}
function spacingPx(f) {
  const ls = f.letterSpacing;
  if (!ls || typeof ls.value !== "number") return void 0;
  if (String(ls.unit).toLowerCase() !== "percent") return ls.value;
  return typeof f.size === "number" ? r2(ls.value / 100 * f.size) : void 0;
}
function expectFont({ n, spec, skip, capture }) {
  if (!n.font) return;
  const worded = capture || n.type !== "TEXT" ? void 0 : (n.runs ?? []).find((r) => typeof r?.text === "string" && r.text.trim() !== ""), font = worded && worded !== n.runs?.[0] ? { ...n.font, ...worded.font } : n.font;
  if (font.family !== void 0) spec.fontFamily = font.family;
  if (typeof font.size === "number") spec.fontSize = font.size;
  const parts = Array.isArray(n.runs) ? n.runs.filter((r) => typeof r?.text === "string" && r.text.trim() !== "") : [], partSizes = [...new Set(parts.map((r) => r.font?.size ?? n.font?.size))];
  const raised = (f) => f?.openType?.some((t) => /^(sups|subs|sinf|ordn)$/i.test(t)) ?? false;
  if (n.type === "TEXT" && !capture && (partSizes.length > 1 || [n.font, ...parts.map((r) => r.font)].some(raised))) spec.sizes = true;
  if (spec.sizes && [n.font, ...parts.map((r) => r.font)].some(raised)) skip("superscript or subscript size", parts.find((r) => raised(r.font))?.text ?? n.text ?? null, "a font feature draws these characters smaller than the size the export states \u2014 check by eye how large they are");
  const runWeights = [...new Set((Array.isArray(n.runs) ? n.runs : []).map((r) => r && r.font ? fontWeightOf(r.font) : null).filter((w2) => w2 != null))];
  const w = fontWeightOf(n.font);
  if (runWeights.length <= 1 && w != null) spec.fontWeight = w;
  const lh = lineHeightPx(font.lineHeight, font.size);
  if (lh != null) spec.lineHeight = lh;
  const ls = spacingPx(font);
  if (ls !== void 0) spec.letterSpacing = ls;
  const runs = colouredRuns(n), colour = firstColour(n);
  if (n.type === "TEXT" && !capture) expectRuns(n, spec, raised);
  if (!runs) {
    if (colour) spec.color = normColor(colour);
    return;
  }
  const first = shownColour(runs[0]);
  if (first !== null) spec.color = first;
}
var shownColour = (r) => {
  const c = r && !r.byEye && r.solids.length === 1 ? r.solids[0] : void 0;
  return c ? normColor(formatHex(c)) : null;
};
function expectRuns(n, spec, raised) {
  const looks = (n.runs ?? []).map((r) => ({
    text: r?.text ?? "",
    ...raised(r?.font) || !num(r?.font?.size ?? n.font?.size) ? {} : { size: Number(r?.font?.size ?? n.font?.size) },
    ...ifDefined("weight", fontWeightOf(r?.font ?? {}) ?? void 0),
    // (null: a gradient, an image, several see-through paints, or a part nobody can see)
    color: shownColour(drawnRuns({ ...n, runs: [r] })[0])
  }));
  const more = (n.runs ?? []).map((r) => ({ family: r?.font?.family, lineHeight: lineHeightPx(r?.font?.lineHeight, r?.font?.size ?? n.font?.size) ?? void 0, letterSpacing: spacingPx(r?.font ?? {}) ?? 0 }));
  for (const key of ["family", "lineHeight", "letterSpacing"]) if (new Set(more.flatMap((m, i) => looks[i]?.text.trim() ? [m[key]] : [])).size > 1) for (const [i, l] of looks.entries()) Object.assign(l, ifDefined(key, more[i]?.[key]));
  const styles = (n.runs ?? []).flatMap((r, i) => r?.text?.trim() ? [JSON.stringify([{ ...looks[i], text: "" }, r.font?.family, r.font?.letterSpacing, r.font?.lineHeight])] : []);
  if (new Set(styles).size > 1) spec.runs = looks;
}
function expectBare({ n, spec, paints }, frame) {
  if (n.type === "TEXT" && num(n.box?.y) && num(frame?.y) && n.font?.valign === void 0) spec.textTop = r2(n.box.y - frame.y);
  if (n.type === "TEXT") {
    spec.bare = { background: true, border: true };
    return;
  }
  if (n.type !== "FRAME") return;
  const shown = paintsShown(paints), st = n.strokes, line = !!st && ((st.colors ?? []).length > 0 || (st.paints ?? []).length > 0);
  const square = n.radius === void 0 || n.radius === 0;
  if (n.id === frame?.nodeId && n.children?.length === 1 && n.children[0]?.type === "INSTANCE") return;
  const bare = { ...shown.length ? {} : { background: true }, ...line ? {} : { border: true }, ...square && (shown.length || line) ? { radius: true } : {}, ...shown.some((p) => p.type === "image") || n.asset ? {} : { picture: true } };
  if (Object.keys(bare).length) spec.bare = bare;
}
function expectPaints({ n, spec, paints }) {
  if (n.type !== "FRAME" && n.type !== "TEXT") return;
  const shadows = (Array.isArray(n.effects) ? n.effects : []).flatMap((e) => e.type === "drop_shadow" || e.type === "inner_shadow" ? [e] : []);
  if (shadows.every((e) => typeof e.color === "string" && e.behindNode !== true && (e.blendMode === void 0 || e.blendMode === "normal"))) spec.shadows = shadows.map((e) => ({ type: e.type, color: e.color ?? "", offset: { x: e.offset?.x ?? 0, y: e.offset?.y ?? 0 }, radius: e.radius ?? 0, ...e.spread ? { spread: e.spread } : {} }));
  const box = n.box;
  if (n.type !== "FRAME" || !box || !num(box.w) || !num(box.h)) return;
  const all = paints.flatMap((p) => p && p.type === "gradient" && p.visible !== false ? [p] : []), placed = all.flatMap((p) => placedGradient(p, box) ?? []);
  if (placed.length === all.length) spec.gradients = placed;
}
function expectParts({ n, spec }) {
  if (n.type !== "TEXT" || typeof n.text !== "string") return;
  const runs = Array.isArray(n.runs) && n.runs.length ? n.runs : [{ text: n.text, ...ifDefined("font", n.font) }];
  const drawn = drawnRuns(n);
  spec.spaces = spacesOf(runs.map((r) => ({ text: r.text ?? "", ...ifDefined("letterSpacing", spacingPx(r.font ?? {})) })));
  const indent2 = n.font?.paragraphIndent ?? runs[0]?.paragraphIndent;
  if (indent2) spec.indent = indent2;
  const later = [];
  let line = 0;
  for (const r of runs) for (const [i, part] of (r.text ?? "").split("\n").entries()) {
    if (i) line++;
    const by = r.paragraphIndent ?? n.font?.paragraphIndent;
    if (line && part && by && later[later.length - 1]?.[0] !== line) later.push([line, by]);
  }
  if (later.length) spec.indents = later;
  spec.parts = runs.flatMap((r) => {
    if (typeof r?.text !== "string" || !r.text.trim()) return [];
    const f = r.font ?? {}, w = fontWeightOf(f), paint = drawn.find((d) => d.text === r.text && d.font === r.font);
    const one = paint && !paint.byEye && paint.solids.length === 1 ? paint.solids[0] : void 0;
    const color = paint ? one ? normColor(formatHex(one)) : paint.byEye || paint.solids.length ? null : void 0 : normColor(f.color);
    return [{
      text: r.text,
      ...ifDefined("color", color ?? (color === null && paint ? null : void 0)),
      ...ifDefined("family", f.family),
      ...typeof f.size === "number" ? { size: f.size } : {},
      ...ifDefined("weight", w ?? void 0),
      italic: f.fontStyle === "italic" || /italic|oblique/i.test(f.weight ?? ""),
      decoration: f.decoration === "strikethrough" ? "line-through" : f.decoration ?? "",
      ...ifDefined("letterSpacing", spacingPx(f)),
      ...ifDefined("lineHeight", lineHeightPx(f.lineHeight, f.size) ?? void 0),
      case: /^(upper|lower|title)$/.test(f.case ?? "") ? f.case ?? "" : ""
    }];
  });
}
function expectPaint({ n, spec, paints }) {
  const fill = solidDrawn(Array.isArray(n.fills) ? n.fills : []);
  if (fill && n.type !== "TEXT") {
    if (fill.color === null) spec.decorated = true;
    else if (isPaintNode(n)) spec.fill = fill.color;
    else spec.backgroundColor = fill.color;
    if (fill.under !== void 0) spec.paintUnder = fill.under;
  }
  if (fill && fill.color !== null && n.type === "TEXT" && !spec.color) spec.color = fill.color;
  if (Array.isArray(n.effects) && n.effects.length > 0 || paints.some((p) => p && p.type !== "solid" && p.visible !== false)) spec.decorated = true;
}
function expectPlaceholder({ spec, placeholder, placeholderFrom }) {
  if (placeholder) {
    spec.placeholder = true;
    if (placeholderFrom) spec.placeholderFrom = placeholderFrom;
    if (spec.text !== void 0) {
      spec.placeholderText = spec.text;
      delete spec.text;
    }
    if (spec.color !== void 0) {
      spec.placeholderColor = spec.color;
      delete spec.color;
    }
  }
}
function expectStroke({ n, spec }) {
  const st = n.strokes;
  if (st && typeof st === "object" && Array.isArray(st.colors) && st.colors.length) {
    spec.borderColor = st.paints ? normColor(st.colors[0]) : solidDrawn(st.colors.map((color) => ({ type: "solid", color })))?.color ?? normColor(st.colors[0]);
    if (typeof st.weight === "number") spec.borderWidth = st.weight;
    else if (st.weights && typeof st.weights === "object") {
      const ws = st.weights;
      spec.borderWidths = ["top", "right", "bottom", "left"].map((k) => {
        const v = ws[k];
        return typeof v === "number" ? v : 0;
      });
    }
    if (st.align) spec.strokeAlign = st.align;
    if (n.strokesInLayout) spec.strokesInLayout = true;
  }
}
function expectRadius({ n, spec, skip, paints }) {
  const st = n.strokes;
  const drawsBox = paints.some((p) => p && p.visible !== false) || !!(st && (Array.isArray(st.colors) && st.colors.length > 0 || Array.isArray(st.paints) && st.paints.some((p) => p && p.visible !== false))) || Array.isArray(n.effects) && n.effects.length > 0 || n.clip === true;
  if (n.radius !== void 0 && n.radius !== null && !drawsBox && n.type !== "TEXT") {
    const r = n.radius;
    const rv = typeof r === "number" ? r : { ...ifDefined("tl", r.tl), ...ifDefined("tr", r.tr), ...ifDefined("br", r.br), ...ifDefined("bl", r.bl) };
    if (typeof r !== "number" || r !== 0) skip(
      "border-radius",
      rv,
      "radius on a layer that draws nothing (no visible fill, stroke or effect, and it does not clip its content) \u2014 its corners are invisible in the design too"
    );
  } else if (typeof n.radius === "number") spec.borderRadius = n.radius;
  else if (n.radius && typeof n.radius === "object") {
    const rc = n.radius;
    const corner = (v) => num(v) ? v : 0;
    const c = { tl: corner(rc.tl), tr: corner(rc.tr), br: corner(rc.br), bl: corner(rc.bl) };
    if (c.tr === c.tl && c.br === c.tl && c.bl === c.tl) spec.borderRadius = c.tl;
    else spec.radiusCorners = c;
  }
}
function expectLayout(x) {
  const { n, skip } = x;
  const L = n.layout;
  if (L && typeof L === "object" && (n.asset || n.geometry || n.assetSkipped)) {
    const BAKED = "inset baked into the exported asset";
    const g = typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" ? L.itemSpacing : void 0;
    if (g !== void 0) skip("gap", g, BAKED);
    const pad = Array.isArray(L.padding) ? L.padding.slice(0, 4) : PAD_KEYS.some((k) => typeof L[k] === "number") ? PAD_KEYS.map((k) => L[k]) : null;
    if (pad && pad.some((v) => typeof v === "number" && v !== 0)) skip("padding", pad.map((v) => typeof v === "number" ? v : 0), BAKED);
  } else if (L && typeof L === "object" && x.capture && L.inferred) {
    const INFERRED = "an inferred layout (the frame has no auto-layout): its gap and padding are a reading of the children's positions, which are compared instead";
    const g = typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" ? L.itemSpacing : void 0;
    if (g !== void 0) skip("gap", g, INFERRED);
    const pad = Array.isArray(L.padding) ? L.padding.slice(0, 4) : PAD_KEYS.some((k) => typeof L[k] === "number") ? PAD_KEYS.map((k) => L[k]) : null;
    if (pad && pad.some((v) => typeof v === "number" && v !== 0)) skip("padding", pad.map((v) => typeof v === "number" ? v : 0), INFERRED);
  } else if (L && typeof L === "object") {
    expectGap(x, L);
    expectPadding(x, L);
  }
}
function expectGap({ n, spec, skip }, L) {
  const g = typeof L.gap === "number" ? L.gap : typeof L.itemSpacing === "number" ? L.itemSpacing : void 0;
  if (g !== void 0) {
    const dir = L.flexDirection === "column" ? "column" : "row";
    const flow = inFlowChildren(n);
    if (flow.length < 2) skip("gap", g, `fewer than two laid-out children (${flow.length}) \u2014 a gap has nothing to separate`);
    else if (L.justifyContent === "space-between" || L.justifyContent === "space-evenly" || L.justifyContent === "space-around")
      skip("gap", g, `${L.justifyContent}: Figma ignores item spacing here, so the stored value is slack, not a gap`);
    else if (flow.some((c) => growsAlong(c, dir))) skip(
      "gap",
      g,
      "a child fills the main axis, so the stored gap and that child's size trade off \u2014 placement is checked through the children's positions and sizes instead"
    );
    else spec.gap = g;
  }
}
function expectPadding({ n, spec, skip }, L) {
  let pad = null;
  if (Array.isArray(L.padding)) pad = L.padding.slice(0, 4);
  else if (PAD_KEYS.some((k) => typeof L[k] === "number")) pad = PAD_KEYS.map((k) => L[k]);
  if (pad && pad.some((v) => typeof v === "number" && v !== 0)) {
    const p4 = pad.map((v) => typeof v === "number" ? v : 0);
    const skipped = [];
    for (const ax of paddingNotShown(n, L, p4)) {
      skipped.push(...ax.sides);
      skip(`padding (${ax.sides.join("/")})`, ax.sides.map((sd) => p4[PAD_SIDES.indexOf(sd)] ?? 0), ax.why);
    }
    if (skipped.length < 4) spec.padding = p4;
    if (skipped.length && skipped.length < 4) spec.paddingSkip = skipped;
  }
}
function expectSize(x, box) {
  const { n, spec } = x;
  if (n.type === "TEXT") expectTextSize(x, box);
  else {
    if (typeof box.w === "number") spec.width = box.w;
    if (typeof box.h === "number") spec.height = box.h;
    if (n.widthMode || n.heightMode) spec.sizing = { ...ifDefined("w", n.widthMode), ...ifDefined("h", n.heightMode) };
    if (n.asset || n.geometry) spec.asset = true;
    else expectNominalOverflow(x, box);
  }
}
function expectNominalOverflow({ n, spec }, box) {
  const L = n.layout;
  if (!L || typeof L !== "object" || n.clip === true || n.assetSkipped) return;
  const pad = padOf(L);
  const over = {};
  for (const ax of ["x", "y"]) {
    if (ax === "x" ? n.widthMode : n.heightMode) continue;
    const size2 = ax === "x" ? box.w : box.h;
    const extent = contentExtent(n, L, ax);
    if (!num(size2) || extent === null) continue;
    const content = r2(extent + (ax === "x" ? (pad[3] ?? 0) + (pad[1] ?? 0) : (pad[0] ?? 0) + (pad[2] ?? 0)));
    if (content > size2 + 1) over[ax === "x" ? "w" : "h"] = { nominal: size2, content };
  }
  if (over.w || over.h) spec.nominalOverflow = over;
}
function expectTextSize({ n, spec, skip, placeholder, parentWidthMode, capture }, box) {
  const rb = n.renderBox;
  const lines = typeof n.maxLines === "number" ? n.maxLines : 0;
  const truncSet = n.autoResize === "truncate" || n.truncate === true || lines > 0;
  const truncated = truncSet && (lines > 1 || !rb || !num(rb.w) || rb.w >= box.w - TOLERANCE.textInk);
  const shaded = shadowed(n);
  if (!capture && truncated && !placeholder) spec.truncates = true;
  if (!capture && !placeholder && blankIsWidest(n)) spec.blankLine = true;
  const sizesParent = !placeholder && !n.widthMode && n.autoResize !== "width_and_height" && parentWidthMode === "hug" && num(box.w);
  if (sizesParent && (truncated || shaded || rb && num(rb.w))) spec.boxWidth = box.w;
  if (placeholder) skip("width", box.w, "an input placeholder: its characters are not in the DOM (the placeholder attribute), so no Range measures their width");
  else if (truncated) skip("width", box.w, "truncated text (ellipsis / line clamp) the design truncates or wraps: a Range over it measures the full unclipped string, not the box");
  else if (n.autoResize === "width_and_height" && capture && shaded) skip("width", box.w, "a hugging text with a shadow: its box is sized by Figma's own font metrics, and its ink (renderBox) has the shadow in it \u2014 check it by eye");
  else if (n.autoResize === "width_and_height" && capture && rb && num(rb.w)) {
    spec.width = rb.w;
    spec.widthFrom = "renderBox";
    skip("width (text box)", box.w, "a hugging text box Figma sized with its own font metrics \u2014 the ink width (renderBox) is compared instead");
  } else if (n.autoResize === "width_and_height" && rb && indentedInk(n, capture)) {
    spec.width = rb.w;
    spec.widthFrom = "renderBox";
    skip("width (text box)", box.w, "a hugging text box with the spaces its text starts with \u2014 the width of its letters (the ink, renderBox) is compared instead, and their x");
  } else if (n.autoResize === "width_and_height") {
    spec.width = box.w;
    if (!capture && !blankIsWidest(n) && ![n, ...n.runs ?? []].some((r) => r?.list) && !/(^|[\n\u2028\u2029])\s|[^\S\n\u2028\u2029]+[\n\u2028\u2029]|[^\S ] *$/.test(n.text ?? "")) {
      const lined = !!n.font?.decoration || (n.runs ?? []).some((r) => r?.font?.decoration);
      spec.inkWidth = rb && num(rb.w) && !shaded && !n.strokes ? rb.w : null;
      if (lined && spec.inkWidth !== null) spec.inkLined = true;
    }
  } else if (shaded) skip("width", box.w, "text with an effect (shadow/blur): its render bounds include the effect, so neither box nor ink width is the text's");
  else if (rb && num(rb.w)) {
    spec.width = rb.w;
    spec.widthFrom = "renderBox";
    if (spec.boxWidth === void 0) skip("width (text box)", box.w, `fixed-width text box (${n.widthMode === "fill" ? "fills its parent" : "set by the designer"}) wider than its words \u2014 the build's text hugs them, so the ink width (renderBox) is compared instead`);
  } else spec.width = box.w;
  const lh = spec.lineHeight;
  if (num(lh) && num(box.h) && lh > box.h + 0.5 && n.autoResize !== "width_and_height" && n.autoResize !== "height") {
    skip(TEXT_BOX_HEIGHT, box.h, lineBoxWhy(lh, box.h));
  }
}
function expectPosition({ n, spec, skip, placeholder, capture }, frame) {
  const pos = placeholder ? null : framePosition(n, frame, capture);
  if (pos) {
    spec.x = pos.x;
    if (pos.y !== void 0) spec.y = pos.y;
    spec.positionFrom = pos.source;
  } else if (capture && n.type === "TEXT" && shadowed(n)) skip("x (frame-relative)", n.box?.x ?? null, "a text with a shadow that is centred or set at the right: where its letters start is not in the export, whose ink (renderBox) has the shadow in it \u2014 check it by eye");
}
function expectOpacity({ n, spec }) {
  if (typeof n.opacity === "number" && n.opacity !== 1) spec.opacity = n.opacity;
  else if (spec.text !== void 0 || spec.placeholderText !== void 0 || spec.color !== void 0 || spec.backgroundColor !== void 0 || spec.fill !== void 0 || spec.borderColor !== void 0 || spec.decorated)
    spec.opacity = 1;
}
function expectUncompared({ n, spec, skip, paints, capture }) {
  if (n.asset) return;
  const byEye = (what) => `${what} not compared \u2014 check it by eye against the design`;
  for (const e of Array.isArray(n.effects) ? n.effects : []) {
    if (!e || !e.type || spec.shadows && (e.type === "drop_shadow" || e.type === "inner_shadow")) continue;
    const shadow = e.type === "drop_shadow" || e.type === "inner_shadow";
    skip(
      e.type.replace(/_/g, " "),
      shadow ? `${e.offset?.x ?? 0} ${e.offset?.y ?? 0} ${e.radius ?? 0} ${e.spread ?? 0} ${e.color ?? ""}`.trim() : "radius" in e && num(e.radius) ? e.radius : null,
      byEye(shadow ? "a shadow (box-shadow, text-shadow, filter) is" : "this effect is")
    );
  }
  const listPaint = (p, on, stacked) => {
    if (p.type === "gradient") skip(`gradient ${on}`, (p.stops ?? []).map((s) => s.color).join(" \u2192 ") || null, byEye(`a gradient (a build may draw it as one flat colour) is`));
    else if (p.type !== "solid") skip(`${p.type} ${on}`, null, byEye(`a ${p.type} ${on} is`));
    else if (stacked) skip(`stacked ${on}`, p.color, byEye(`a see-through or blended solid on top of another ${on} is`));
  };
  const shown = paintsShown(paints);
  const first = shown.findIndex((p) => p.type === "solid");
  shown.forEach((p, i) => {
    if (!(spec.gradients && p.type === "gradient")) listPaint(p, "fill", i !== first);
  });
  const st = n.strokes;
  if (st && typeof st === "object") {
    for (const p of Array.isArray(st.paints) ? st.paints : []) if (p && p.visible !== false) listPaint(p, "stroke", true);
    if (Array.isArray(st.colors)) {
      for (const p of (st.paints ? st.colors.map((color) => ({ type: "solid", color })) : paintsShown(st.colors.map((color) => ({ type: "solid", color })))).slice(1)) if (p.type === "solid") skip("stacked stroke", p.color, byEye("a solid on top of another stroke is"));
    }
    if (Array.isArray(st.dash) && st.dash.some((d) => d > 0)) skip("dashed stroke", st.dash, byEye("a dash pattern (a build may draw a solid border) is"));
  }
  if (n.type !== "TEXT") return;
  const onRuns = /* @__PURE__ */ new Set();
  for (const r of Array.isArray(n.runs) ? n.runs : []) for (const [i, p] of (r && Array.isArray(r.fills) ? r.fills : []).filter((f) => f && f.visible !== false).entries()) {
    const key = JSON.stringify(p);
    if (!onRuns.has(key) && !paints.some((q) => JSON.stringify(q) === key)) {
      onRuns.add(key);
      listPaint(p, "fill", i > 0);
    }
  }
  if (capture) return;
  const fonts = [n.font, ...(Array.isArray(n.runs) ? n.runs : []).map((r) => r && r.font)].filter((f) => f != null);
  if (typeof spec.text === "string" && /[^\p{L}\p{N}\s\x21-\x7e]/u.test(spec.text)) {
    if (fonts.some((f) => f.openType?.length || String(f.case).startsWith("small_caps"))) spec.ownFace = true;
    else if (fonts.some((f) => f.fontStyle === "italic" || /italic|oblique/i.test(f.weight ?? ""))) spec.ownFace = "slant";
  }
  if (fonts.some((f) => f.fontStyle === "italic" || /italic|oblique/i.test(f.weight ?? ""))) skip("italic", "italic", byEye("the slant (font-style) is"));
  for (const d of new Set(fonts.map((f) => f.decoration))) if (d) skip("text decoration", d, byEye(`the ${d} (text-decoration) is`));
}
function expectDrawnState({ n, spec }, inheritedState) {
  const own = drawnStateOf(n);
  if (own) {
    spec.drawnState = own.state;
    spec.drawnStateWhy = own.why;
    spec.drawnStateOwn = true;
  } else if (inheritedState) {
    spec.drawnState = inheritedState.state;
    spec.drawnStateWhy = `inside '${inheritedState.from}', which ${inheritedState.why}`;
    spec.drawnStateFrom = inheritedState.fromId;
  }
}
function checkable(spec) {
  if (spec.bare) return true;
  return ["text", "placeholderText", "fontSize", "color", "backgroundColor", "fill", "borderRadius", "radiusCorners", "gap", "padding", "borderColor", "x"].some((k) => spec[k] !== void 0);
}
var COORDINATES = "x/y are FRAME-RELATIVE: the node's page-space position minus the frame's own box.x/box.y. Measure el.getBoundingClientRect() minus the rendered frame element's rect (the viewport origin when the frame IS the page). A TEXT node's x and width are read ONLY from textBox {x,w} \u2014 a Range over its characters, never the element's box. Its width is the text box for hug text (autoResize width_and_height) and the INK width (the export's renderBox, widthFrom renderBox) for fixed- or fill-width text, whose box is wider than its words; neither has the letter spacing after the last letter, so leave that out; its x is the box's left edge for hug or left-aligned text, else the ink start. A text that starts with spaces has the ink's x and width, also when it hugs (not with an effect, a stroke or an underline, which the ink includes); the spaces a line of preformatted text starts or ends with are left out of the Range (the ones it ends with stay where the page draws an underline under them; a no-break space or a tab stays where a hug text ends a line with one, as its box has it). A fixed-width text in a parent that hugs its width also carries boxWidth: its box sizes the parent, so its own element's width (never a padded container's) is compared against it. TEXT nodes carry no y and no height (vertical ink and line boxes depend on font metrics). Auto-layout children carry no position (the export does not state one); their parent's is compared.";
var actionsOf = (r) => (Array.isArray(r.actions) ? r.actions : []).filter((a) => a && (a.type || a.navigation));
var triggerOf = (r) => String(r.trigger || "on_click").toLowerCase();
function shellIndex(roots) {
  const out = /* @__PURE__ */ new Map();
  const index = (inst) => {
    const m = /* @__PURE__ */ new Map();
    const textOf = /* @__PURE__ */ new Map();
    const noText = [];
    const go = (n, p, chain, anc) => {
      if (n.hidden) return [];
      const mc = n.type === "INSTANCE" ? n.mainComponent : void 0;
      const here = `${chain}/${n.type}${mc ? `[${mc.key ?? ""}|${mc.setName ?? mc.name}]` : ""}`;
      const texts = n.type === "TEXT" && typeof n.text === "string" ? [n.text] : [];
      for (const c of Array.isArray(n.children) ? n.children : []) if (c) texts.push(...go(c, p === "" && n === inst ? c.name : `${p}\0${c.name}`, here, [n, ...anc]));
      const text = texts.join(" ").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
      textOf.set(n, text);
      if (n.id) {
        m.set(p, m.has(p) ? null : { id: n.id, sig: text ? `text:${text}` : `shape:${here}` });
        if (!text) noText.push({ p, anc });
      }
      return texts;
    };
    go(inst, "", "", []);
    for (const { p, anc } of noText) {
      const e = m.get(p);
      const owner = anc.find((a) => (textOf.get(a) ?? "") !== "");
      if (e && owner) e.sig += `|in:${textOf.get(owner) ?? ""}`;
    }
    return m;
  };
  const walk2 = (n) => {
    if (n.hidden) return;
    const key = n.type === "INSTANCE" && n.mainComponent ? n.mainComponent.key : void 0;
    if (key) {
      getOrInit(out, key, () => []).push(index(n));
      return;
    }
    for (const c of Array.isArray(n.children) ? n.children : []) if (c) walk2(c);
  };
  for (const r of roots) walk2(r);
  return out;
}
function rowSignature(n) {
  const mc = n.type === "INSTANCE" ? n.mainComponent : void 0;
  if (mc) return `I:${mc.setKey || mc.key || mc.setName || mc.name || ""}`;
  return `${n.type}(${(Array.isArray(n.children) ? n.children : []).filter((c) => c && !c.hidden).map(rowSignature).join(",")})`;
}
function markRepeatedText(root, specById) {
  const visibleKids = (n) => (Array.isArray(n.children) ? n.children : []).filter((c) => c && !c.hidden);
  const texts = (n, rel, out) => {
    if (n.type === "TEXT" && typeof n.text === "string" && n.id) getOrInit(out, rel, () => []).push({ id: n.id, text: n.text.trim() });
    visibleKids(n).forEach((c, i) => texts(c, rel ? `${rel}/${i}` : String(i), out));
  };
  (function go(p) {
    if (p.hidden) return;
    const kids = visibleKids(p);
    const bySig = /* @__PURE__ */ new Map();
    for (const k of kids) getOrInit(bySig, rowSignature(k), () => []).push(k);
    for (const rows of bySig.values()) {
      if (rows.length < 3) continue;
      const slots = /* @__PURE__ */ new Map();
      for (const r of rows) texts(r, "", slots);
      for (const [rel, list] of slots) {
        const byText = /* @__PURE__ */ new Map();
        for (const e of list) if (e.text) getOrInit(byText, e.text, () => []).push(e.id);
        let k = 0;
        for (const ids of byText.values()) {
          if (ids.length < 3) continue;
          const group = `${p.id}>${rel || "."}#${k++}`;
          for (const id of ids) {
            const spec = specById.get(id);
            if (spec && spec.type === "TEXT" && spec.text !== void 0 && !spec.repeatedText) {
              spec.repeatedText = true;
              spec.repeatedTextGroup = group;
            }
          }
        }
      }
    }
    for (const k of kids) go(k);
  })(root);
}
function buildExpectation(docs, opts) {
  const bx = expectBuildCtx(opts);
  for (const input of docs) readInput(bx, input);
  const plan = planRows2(bx);
  const specById = new Map(bx.nodes.map((s) => [s.nodeId, s]));
  if (!bx.capture) for (const r of bx.roots) markRepeatedText(r, specById);
  markUndesigned(bx);
  if (bx.index && bx.readSibling) addAliases(bx, specById);
  addOverlays(bx);
  const assetIds = bx.assets?.known();
  const referenceImage = firstReferenceImage(bx, opts);
  return { ...expectationOf(bx, docs, plan, referenceImage), ...ifDefined("assetIds", assetIds) };
}
var tilted = ({ sourceTransform: t }) => !!t && (!!t.skew || !!t.transform3d || Math.abs((t.rotation ?? 0) - Math.round((t.rotation ?? 0) / 90) * 90) > 0.01);
function assetIdentities(opts) {
  const assets = opts?.assets;
  if (!assets) return null;
  const memo2 = /* @__PURE__ */ new Map();
  const read2 = (pointer) => getOrInit(memo2, pointer, () => {
    const b = assets.read(pointer);
    return b ? { id: assetIdentity(b), drawing: assetGeometry(b) } : { id: null, drawing: null };
  });
  const idOf = (pointer) => read2(pointer).id;
  const listed4 = new Set(assets.rows.map((r) => r.file));
  const sourceOf2 = new Map(assets.rows.flatMap((r) => r.node?.startsWith("img:") ? [[r.node.slice(4), r.file]] : []));
  return {
    of: (n) => {
      if (typeof n.asset !== "string" || !listed4.has(n.asset)) return void 0;
      const sources = (Array.isArray(n.fills) ? n.fills : []).flatMap((f) => {
        const file = f.type === "image" && f.hash ? sourceOf2.get(f.hash) : void 0;
        return file ? [file] : [];
      });
      const files = [.../* @__PURE__ */ new Set([n.asset, ...sources])].filter((f) => idOf(f) !== null);
      if (!files.length) return void 0;
      const drawings = files.flatMap((f) => {
        const d = read2(f).drawing;
        return d === null ? [] : [d];
      });
      const twins = [...listed4, ...assets.others].filter((p) => {
        const d = read2(p).drawing;
        return d !== null && drawings.some((w) => sameSvg(w, d));
      });
      return { files, ids: [...new Set([...files, ...twins].map((f) => idOf(f) ?? ""))], ...tilted(n) ? { turned: true } : {} };
    },
    known: () => {
      const known = {};
      for (const pointer of [...listed4, ...assets.others]) {
        const id = idOf(pointer);
        if (id !== null && known[id] === void 0) known[id] = pointer;
      }
      return known;
    }
  };
}
function expectBuildCtx(opts) {
  const readSibling = opts && opts.readSibling;
  const siblingCache = /* @__PURE__ */ new Map();
  const sibling = (file) => {
    if (!readSibling) return null;
    if (!siblingCache.has(file)) siblingCache.set(file, readSibling(file) ?? null);
    return siblingCache.get(file) ?? null;
  };
  return {
    nodes: [],
    wrappers: [],
    arrows: [],
    instances: [],
    interactions: [],
    notComparable: [],
    hidden: { roots: [], ids: [], specsSkipped: 0, instancesSkipped: 0, interactionsSkipped: 0 },
    frames: [],
    seen: /* @__PURE__ */ new Set(),
    screen: void 0,
    exportedAt: void 0,
    reference: null,
    idsByFile: /* @__PURE__ */ new Map(),
    rootsByFile: /* @__PURE__ */ new Map(),
    interactionFile: /* @__PURE__ */ new Map(),
    roots: [],
    referenceOf: /* @__PURE__ */ new Map(),
    rootNodesByFile: /* @__PURE__ */ new Map(),
    visibleById: /* @__PURE__ */ new Map(),
    index: opts && opts.index,
    readSibling,
    sibling,
    assets: assetIdentities(opts),
    capture: !!(opts && opts.capture),
    plan: planAtExpect(opts && opts.plan)
  };
}
function readInput(bx, { doc, label }) {
  const exp = screenExportOf(doc);
  const sf = doc && "sourceFile" in doc ? doc.sourceFile : exp ? exp.sourceFile : void 0;
  const sourceFile = typeof sf === "string" && sf ? sf : void 0;
  const fileIds = getOrInit(bx.idsByFile, sourceFile ?? "", () => /* @__PURE__ */ new Set());
  if (!bx.screen) bx.screen = exp && exp.screen || label;
  if (!bx.exportedAt) bx.exportedAt = exp ? exp.exportedAt : void 0;
  for (const root of screenRoots(doc)) readRoot(bx, root, exp, sourceFile, fileIds, rootReference(doc, root));
}
function rootReference(doc, root) {
  if (typeof root.reference === "string" && root.reference) return root.reference;
  return isLayerFile(doc) && doc.tree === root && typeof doc.reference === "string" && doc.reference ? doc.reference : void 0;
}
function readRoot(bx, root, exp, sourceFile, fileIds, reference) {
  if (root.id) {
    const names = getOrInit(getOrInit(bx.rootsByFile, sourceFile ?? "", () => /* @__PURE__ */ new Map()), root.id, () => /* @__PURE__ */ new Set());
    for (const n of [root.name, exp && exp.nodeId === root.id ? exp.screen : void 0]) if (typeof n === "string" && n) names.add(n);
  }
  getOrInit(bx.rootNodesByFile, sourceFile ?? "", () => []).push(root);
  if (reference) bx.referenceOf.set(root, reference);
  if (!bx.reference && reference) bx.reference = reference;
  const b = root.box || {};
  const frame = {
    nodeId: root.id,
    name: root.name,
    ...ifDefined("w", b.w),
    ...ifDefined("h", b.h),
    ...ifDefined("x", b.x),
    ...ifDefined("y", b.y),
    clip: root.clip === true,
    ...ifDefined("scroll", root.scroll)
  };
  bx.frames.push(frame);
  const w = {
    frame,
    frameId: bx.frames.length > 1 ? root.id : void 0,
    sourceFile,
    stateOf: /* @__PURE__ */ new WeakMap(),
    // node -> inherited drawn-state { state, why, from }
    // node -> the ancestorIds its CHILDREN get: itself then its own ancestors (the frame root contributes none)
    chainOf: /* @__PURE__ */ new WeakMap(),
    // a frame's fixed children (pinned while scrolling) and everything inside them. Figma keeps them "on
    // top of scrolling children" (plugin typings, numberOfFixedChildren) — the LAST N of children[], which is bottom-to-top.
    fixedNodes: /* @__PURE__ */ new WeakSet(),
    unseenNodes: /* @__PURE__ */ new WeakSet()
  };
  bx.roots.push(root);
  walkWithHidden(root, (n, c) => {
    if (n.id) fileIds.add(n.id);
    if (c.hidden) hiddenNode(bx, n, c);
    else visibleNode(bx, w, n, c);
  });
}
function hiddenNode(bx, n, c) {
  const { hidden } = bx;
  if (!c.parentHidden) hidden.roots.push({ nodeId: n.id, name: n.name, path: c.path });
  if (n.id) hidden.ids.push(n.id);
  if (checkable(expectNode(n, { path: c.path }).spec)) hidden.specsSkipped++;
  if (n.type === "INSTANCE" && n.mainComponent) hidden.instancesSkipped++;
  for (const r of Array.isArray(n.reactions) ? n.reactions : []) hidden.interactionsSkipped += actionsOf(r).length;
}
var without = (o, k) => {
  const { [k]: _k, ...rest } = o;
  return rest;
};
function withoutJoiners(n) {
  if (n.type !== "TEXT" || typeof n.text !== "string" || !n.text.includes(JOINER)) return n;
  const runs = Array.isArray(n.runs) ? n.runs.map((r) => typeof r.text === "string" ? { ...r, text: unjoined(r.text) } : r).filter((r) => r.text !== "") : void 0;
  const first = runs?.[0], font = first && n.runs?.[0]?.text !== void 0 && unjoined(n.runs[0].text) === "" && n.font ? { font: { ...without(n.font, "letterSpacing"), ...first.font } } : {};
  return { ...n, ...font, text: unjoined(n.text), ...typeof n.name === "string" ? { name: unjoined(n.name) } : {}, ...runs ? { runs } : {} };
}
function visibleNode(bx, w, read2, c) {
  const n = withoutJoiners(read2);
  const { stateOf, chainOf, fixedNodes, unseenNodes } = w;
  const inherited = c.parent ? stateOf.get(c.parent) : void 0;
  const ancestorIds = c.parent ? chainOf.get(c.parent) ?? [] : [];
  chainOf.set(n, c.parent ? [...n.id ? [n.id] : [], ...ancestorIds] : []);
  if (n.id && bx.seen.has(n.id)) return;
  if (n.id) bx.seen.add(n.id);
  if (n.id) bx.visibleById.set(n.id, { name: n.name, file: w.sourceFile ?? "", type: n.type });
  if (bx.capture && n.id && n.type === "FRAME" && c.parent?.id && (n.name === ARROW ? /^select(#|$)/ : n.name === HANDLE ? /^textarea(#|$)/ : /$^/).test(c.parent.name ?? "") && !n.children?.length) {
    bx.arrows.push({ nodeId: n.id, name: n.name, path: c.path, in: c.parent.id });
    return;
  }
  if (bx.capture && n.type === "FRAME" && !n.fills?.length && !n.strokes && !n.clip && (n.name === WORDS || n.name === ALIGNED)) return;
  if (bx.capture && n.type !== "TEXT" && n.id?.includes(";")) {
    bx.notComparable.push({ nodeId: n.id, name: n.name, field: "layer inside an instance", value: null, why: "its component's own layer, no element of the page: not compared \u2014 check it by eye" });
    return;
  }
  const lost = unreadableIn([{ ...n, children: [] }]).layers[0] ?? (n.propsUnreadable && !n.component ? { why: "neither its component properties nor its component, so the state it is drawn in is unknown", cells: void 0 } : void 0);
  if (lost) {
    bx.nodes.push({ nodeId: n.id, name: n.name, type: n.type, path: c.path, unreadable: lost.cells ? `${lost.cells} of its cells: ${lost.why}` : lost.why, ...ifDefined("frameId", w.frameId), ancestorIds });
    return;
  }
  const planPlaceholder = !!n.id && bx.plan.isPlaceholder(n.id);
  const { spec, notComparable: gaps } = expectNode(n, {
    path: c.path,
    frame: w.frame,
    ...ifDefined("inheritedState", inherited),
    ...ifDefined("frameId", w.frameId),
    ...planPlaceholder ? { planPlaceholder } : {},
    ...ifDefined("parentWidthMode", c.parent?.widthMode),
    ...bx.capture ? { capture: true } : {}
  });
  spec.ancestorIds = ancestorIds;
  if (!bx.capture && spec.text !== void 0 && !spec.truncates) {
    const clipped = clippedOf(n, c.ancestors.map((a) => a.node));
    if (clipped) spec.clipped = clipped;
  }
  if (n.absolute) spec.absolute = true;
  const par = c.parent;
  const sibs = par && Array.isArray(par.children) ? par.children : [];
  if (par?.layout?.flexDirection === "column" && spec.align !== void 0 && /^\s*[\n\u2028]|[\n\u2028]\s*$/.test(spec.text ?? "")) {
    const flow = inFlowChildren(par), i = flow.indexOf(n), gap = par.layout.gap ?? 0;
    if (num(gap) && !/^space-/.test(par.layout.justifyContent ?? "")) {
      if (i > 0) spec.gapAbove = gap;
      if (i >= 0 && i < flow.length - 1) spec.gapBelow = gap;
    }
  }
  const nFixed = par && typeof par.fixedChildren === "number" ? par.fixedChildren : 0;
  if (par && (fixedNodes.has(par) || nFixed > 0 && sibs.indexOf(n) >= sibs.length - nFixed)) {
    fixedNodes.add(n);
    spec.fixed = true;
  }
  if (c.parent && unseenNodes.has(c.parent) || n.opacity === 0) {
    unseenNodes.add(n);
    spec.unseen = true;
  } else if (n.clip === true && n.box && (n.box.w < 1 || n.box.h < 1)) unseenNodes.add(n);
  if (spec.drawnState) stateOf.set(n, inherited || { state: spec.drawnState, why: spec.drawnStateWhy || "", from: n.name || n.id, fromId: n.id });
  const worth = checkable(spec), identity = bx.assets?.of(n);
  if (identity) {
    spec.assetIdentity = identity;
    if (!worth) {
      spec.assetOnly = true;
      if (spec.opacity !== void 0 && spec.opacity !== 1) spec.assetOpacity = spec.opacity;
      delete spec.width;
      delete spec.height;
      delete spec.y;
      delete spec.opacity;
      delete spec.sizing;
    }
  }
  if (worth || identity) bx.nodes.push(spec);
  else {
    if (n.id && !spec.unseen) bx.wrappers.push({
      nodeId: n.id,
      name: n.name,
      ...ifDefined("path", spec.path),
      ...num(n.opacity) && n.opacity !== 1 ? { opacity: n.opacity } : {},
      ancestorIds,
      ...ifDefined("frameId", w.frameId),
      ...ifDefined("paints", spec.decorated),
      ...ifDefined("drawnState", spec.drawnState)
    });
    const g11 = gaps.filter((g) => g.field === "border-radius" || g.field.startsWith("padding ("));
    if (g11.length) gaps.push({
      nodeId: n.id,
      name: n.name,
      field: "node",
      value: null,
      why: gaps.some((g) => g.field === "border-radius") ? "node not checked: it draws nothing (no fill, stroke, effect or clip) \u2014 its radius was its only stated value" : `node not checked: every value it states is excluded by method (${g11.map((g) => g.field).join(", ")})`
    });
  }
  if (n.propsUnreadable) gaps.push({ nodeId: n.id, name: n.name, field: "props", value: null, why: "Figma could not read the instance's component properties (its component set has errors) \u2014 fix the set and pull again" });
  bx.notComparable.push(...gaps);
  addInstance(bx, n, w.frameId);
  addReactions(bx, n, w.sourceFile);
}
function addInstance(bx, n, frameId) {
  if (n.type === "INSTANCE" && n.mainComponent) {
    bx.instances.push({
      nodeId: n.id,
      name: n.name,
      setName: n.mainComponent.setName || n.mainComponent.name,
      ...ifDefined("setKey", n.mainComponent.setKey || n.mainComponent.key),
      ...ifDefined("variant", n.mainComponent.variant),
      ...ifDefined("props", n.props || void 0),
      ...ifDefined("frameId", frameId)
    });
  }
}
function addReactions(bx, n, sourceFile) {
  for (const r of Array.isArray(n.reactions) ? n.reactions : []) {
    const trigger = triggerOf(r);
    for (const a of actionsOf(r)) {
      const row = {
        nodeId: n.id,
        name: n.name,
        trigger,
        ...ifDefined("action", a.navigation || a.type),
        ...ifDefined("destinationId", a.destinationId),
        ...ifDefined("destination", a.destination)
      };
      bx.interactions.push(row);
      bx.interactionFile.set(row, sourceFile ?? "");
    }
  }
}
function planRows2(bx) {
  const hiddenIds = new Set(bx.hidden.ids);
  const nodes = { visible: (id) => bx.visibleById.get(id), hidden: (id) => hiddenIds.has(id) };
  const merged = bx.plan.mergeInteractions(bx.interactions, nodes);
  for (const { row, file } of merged ? merged.added : []) {
    bx.interactions.push(row);
    bx.interactionFile.set(row, file);
  }
  return { ...ifDefined("planInteractions", merged && merged.record), ...ifDefined("planPlaceholders", bx.plan.placeholders(nodes)) };
}
function markUndesigned(bx) {
  const { idsByFile, interactionFile } = bx;
  const unnamedIds = idsByFile.get("");
  for (const row of bx.interactions) {
    const file = interactionFile.get(row);
    if (!row.destinationId || file === void 0 || String(row.action).toLowerCase() === "change_to") continue;
    const known = idsByFile.get(file);
    if (!known || known.has(row.destinationId) || unnamedIds && unnamedIds.has(row.destinationId)) continue;
    const candidates = candidatesOf(bx, file)?.rows ?? null;
    if (candidates && !candidates.some((l) => l.id === row.destinationId)) row.destinationExported = false;
  }
}
function candidatesOf(bx, file) {
  const { index } = bx;
  if (!index) return null;
  const own = bx.rootsByFile.get(file);
  const sameName = (l) => {
    const names = own?.get(l.id);
    return !!names && (!names.size || l.name === void 0 || names.has(l.name));
  };
  const covering = own ? index.layers.filter((l) => sameName(l) && (file === "" || !l.sourceFile || l.sourceFile === file)) : [];
  if (!covering.length) return null;
  let f = file;
  if (f === "") {
    const named = new Set(covering.map((l) => l.sourceFile).filter((x) => !!x));
    if (named.size > 1) return null;
    if (named.size === 0 || covering.some((l) => !l.sourceFile)) return { rows: index.layers, resolved: null };
    f = [...named][0] ?? "";
  }
  return { rows: index.layers.filter((l) => !l.sourceFile || l.sourceFile === f), resolved: f || null };
}
function namesOtherFile(sib, resolved) {
  const sx = screenExportOf(sib);
  const sibFile = "sourceFile" in sib ? sib.sourceFile : sx ? sx.sourceFile : void 0;
  return !!resolved && typeof sibFile === "string" && !!sibFile && sibFile !== resolved;
}
function addAliases(bx, specById) {
  const ownRootIds = new Set(bx.roots.map((r) => r.id));
  const specSuffixes = new Set(bx.nodes.map((n) => idSuffix(n.nodeId)).filter((x) => x !== null));
  const aliases = /* @__PURE__ */ new Map();
  for (const [file, fileRoots] of bx.rootNodesByFile) {
    const co = candidatesOf(bx, file);
    if (!co) continue;
    const cands = co.rows;
    const own = shellIndex(fileRoots);
    if (!own.size) continue;
    const read2 = /* @__PURE__ */ new Set();
    for (const row of cands) {
      if (ownRootIds.has(row.id) || !row.file || read2.has(row.file)) continue;
      read2.add(row.file);
      const sib = bx.sibling(row.file);
      if (!sib) continue;
      if (namesOtherFile(sib, co.resolved)) continue;
      shellAliases(own, shellIndex(screenRoots(sib)), specSuffixes, aliases);
    }
  }
  for (const [id, set] of aliases) {
    const sp = specById.get(id);
    if (sp) sp.aliases = [...set].sort();
  }
}
function shellAliases(own, theirs, specSuffixes, aliases) {
  for (const [key, mine] of own) {
    const other = theirs.get(key);
    const a = mine.length === 1 ? mine[0] : void 0, b = other && other.length === 1 ? other[0] : void 0;
    if (!a || !b) continue;
    for (const [p, mine1] of a) {
      const their1 = b.get(p);
      if (!mine1 || !their1 || mine1.sig !== their1.sig) continue;
      const id = mine1.id, sid = their1.id;
      if (sid === id) continue;
      const s2 = idSuffix(sid);
      if (s2 !== null && specSuffixes.has(s2)) continue;
      getOrInit(aliases, id, () => /* @__PURE__ */ new Set()).add(sid);
    }
  }
}
function addOverlays(bx) {
  for (const row of bx.interactions) {
    const act = String(row.action).toLowerCase();
    if (!row.destinationId || act !== "overlay" && act !== "swap" || row.destinationExported === false) continue;
    const dest = destinationRoot(bx, row.destinationId, bx.interactionFile.get(row) ?? "");
    if (!dest) continue;
    const ov = dest.overlay;
    row.overlay = {
      position: ov && typeof ov.position === "string" ? ov.position : "center",
      closeOnClickOutside: !!ov && ov.closeOnClickOutside === true,
      background: ov && typeof ov.background === "string" ? ov.background : null,
      from: ov ? "export" : "default"
    };
  }
}
function destinationRoot(bx, destId, file) {
  const own = [...bx.rootNodesByFile.get(file) ?? [], ...file !== "" ? bx.rootNodesByFile.get("") ?? [] : []].find((r) => r.id === destId);
  if (own) return own;
  const co = candidatesOf(bx, file);
  for (const row of co ? co.rows : []) {
    if (row.id !== destId || !row.file) continue;
    const sib = bx.sibling(row.file);
    if (!sib) continue;
    if (co && namesOtherFile(sib, co.resolved)) continue;
    const hit = screenRoots(sib).find((r) => r.id === destId);
    if (hit) return hit;
  }
  return void 0;
}
function firstReferenceImage(bx, opts) {
  const readReference = opts && opts.readReference;
  if (!readReference) return void 0;
  const first = bx.roots[0];
  const firstFile = first ? [...bx.rootNodesByFile].find(([, rs]) => rs.includes(first))?.[0] : void 0;
  const { index } = bx;
  return referenceImageFor({
    reference: bx.reference,
    root: first,
    rootReference: first ? bx.referenceOf.get(first) : void 0,
    sourceFile: firstFile || void 0,
    rows: index ? index.layers : [],
    readReference,
    colorProfile: opts && typeof opts.colorProfile === "string" ? opts.colorProfile : null
  });
}
var rootFrame = (f) => ({ ...ifDefined("nodeId", f.nodeId), ...ifDefined("name", f.name), ...ifDefined("w", f.w), ...ifDefined("h", f.h), ...ifDefined("clip", f.clip), ...ifDefined("scroll", f.scroll) });
function expectationOf(bx, docs, plan, referenceImage) {
  const { nodes, instances, interactions, notComparable, hidden, frames } = bx;
  const f0 = frames[0] || {};
  const files = docs.flatMap((d) => d.file === void 0 ? [] : [{ ...ifDefined("nodeId", screenRoots(d.doc)[0]?.id), file: d.file, contentSha256: exportContentSha256(d.doc) }]);
  return {
    schema: EXPECTATION_SCHEMA,
    textRuns: true,
    ...ifDefined("screen", bx.screen),
    ...ifDefined("exportedAt", bx.exportedAt),
    // the design's identity without the pull's timestamps, so a no-change
    // re-pull (only `exportedAt` differs) is recognised as the same design by content, not by clock.
    exportContentSha256: exportContentSha256(docs.map((d) => d.doc)),
    // a flow's exports one by one, in the order hashed: a plan's status finds each again (report-freshness.ts judge)
    ...docs.length > 1 && files.length === docs.length ? { exports: files } : {},
    reference: bx.reference,
    frame: rootFrame(f0),
    ...frames.length > 1 ? { frames: frames.map(rootFrame) } : {},
    coordinates: COORDINATES,
    note: "Generated from the export \u2014 do NOT retype these numbers into code comments. Every row is the value the design states; a field the export does not define is absent rather than defaulted. Layers the designer switched off (hidden: true on the node or an ancestor) have NO row: do not build, measure or drive them \u2014 their ids are listed under `hidden`. Feed this to a renderer probe and compare with `verify-screen.js --compare`; the probe's field names are listed under `measuredKeys`.",
    measuredKeys: measuredKeysDoc(),
    tolerance: TOLERANCE,
    counts: {
      nodes: nodes.length,
      instances: instances.length,
      interactions: interactions.length,
      notComparable: notComparable.length,
      hidden: { layers: hidden.roots.length, nodes: hidden.ids.length, specsSkipped: hidden.specsSkipped, instancesSkipped: hidden.instancesSkipped, interactionsSkipped: hidden.interactionsSkipped }
    },
    nodes,
    wrappers: bx.wrappers,
    ...bx.capture ? { capture: true } : {},
    ...bx.arrows.length ? { arrows: bx.arrows } : {},
    instances,
    interactions,
    notComparable,
    hidden: { roots: hidden.roots, ids: hidden.ids },
    ...plan,
    ...ifDefined("referenceImage", referenceImage)
  };
}
var round4 = (n) => Math.round(n * 1e4) / 1e4;
var figmaReferenceScale = (w, h) => Math.min(2, 2048 / (Math.max(w, h) || 1));
var REFERENCE_SCALE_SLACK = 0.02;
function referenceImageFor(o) {
  const { reference, root } = o;
  const unusable = (p2, why) => ({ usable: false, path: p2, why });
  if (!reference) return unusable(null, "the export has no reference PNG for this screen \u2014 re-pull it with its reference");
  const p = "design/export/" + reference;
  if (resolveInside(path20.resolve(EXPORT_DIR), reference) === null) return unusable(p, `the reference pointer ${reference} leads outside design/export \u2014 re-pull the screen`);
  if (!root || o.rootReference !== reference) return unusable(p, "the reference PNG belongs to another frame than the first one \u2014 only the first frame is diffed");
  const box = root.box;
  if (!box || !(num(box.w) && box.w > 0) || !(num(box.h) && box.h > 0)) return unusable(p, "the frame has no size in the export (box.w/h) \u2014 the reference cannot be placed");
  const bytes = o.readReference(reference);
  if (!bytes) return unusable(p, `the reference PNG ${p} is missing on disk (relative to the project root --expect runs from) \u2014 re-pull the screen`);
  const png = pngInfo(bytes);
  if (!png) return unusable(p, `the reference ${p} is not a PNG or is damaged \u2014 re-pull the screen`);
  if (png.bitDepth !== 8 || png.colorType !== 2 && png.colorType !== 6 || png.interlace !== 0)
    return unusable(p, `the reference ${p} is a PNG of colour type ${png.colorType} / depth ${png.bitDepth}${png.interlace ? " / interlaced" : ""} \u2014 the visual diff reads 8-bit RGB/RGBA, non-interlaced`);
  if (!png.w || !png.h) return unusable(p, `the reference ${p} is an empty PNG`);
  const row = o.rows.find((r) => r.id === root.id && (!r.sourceFile || !o.sourceFile || r.sourceFile === o.sourceFile) && r.reference === reference && num(r.referenceScale) && r.referenceScale > 0);
  const rb = root.renderBox && num(root.renderBox.w) && root.renderBox.w > 0 ? root.renderBox : void 0;
  const exportOffset = !rb ? { x: 0, y: 0 } : num(rb.x) && num(rb.y) && num(box.x) && num(box.y) ? { x: rb.x - box.x, y: rb.y - box.y } : null;
  const rowOffset = row && row.referenceOffset && num(row.referenceOffset.x) && num(row.referenceOffset.y) ? { x: row.referenceOffset.x, y: row.referenceOffset.y } : null;
  const stated = row && num(row.referenceScale) ? row.referenceScale : round4(png.w / (rb ? rb.w : box.w));
  const offset = rowOffset ?? exportOffset;
  if (!offset) return unusable(p, "the export root has render bounds but no position (box.x/y) \u2014 where the reference sits over the frame is unknown");
  const s0 = figmaReferenceScale(box.w, box.h), onDisk = png.w / (rb ? rb.w : box.w);
  if (![stated, onDisk].every((v) => Math.abs(v - s0) <= REFERENCE_SCALE_SLACK * s0))
    return unusable(p, `the reference is a ${png.w} px image, not the export reference (a discovery thumbnail) \u2014 re-pull the screen`);
  const refW = rb ? rb.w : box.w, refH = rb && num(rb.h) && rb.h > 0 ? rb.h : box.h;
  const ew = Math.round(refW * stated), eh = Math.round(refH * stated), tolH = 2 + Math.floor(refH * (1 / refW + 5e-5));
  if (Math.abs(png.w - ew) > 2 || Math.abs(png.h - eh) > tolH)
    return unusable(p, `the reference ${p} is ${png.w}\xD7${png.h} px, but the frame's render bounds at ${stated}x are ${ew}\xD7${eh} \u2014 a stale or foreign PNG under the pointer; re-pull the screen, then re-run --expect`);
  const scale = Math.abs(stated - s0) <= 1 / refW + 5e-5 ? s0 : stated;
  const x = Math.min(Math.max(0, Math.round(-offset.x * scale)), png.w), y = Math.min(Math.max(0, Math.round(-offset.y * scale)), png.h);
  const crop = { x, y, w: Math.max(0, Math.min(Math.round(box.w * scale), png.w - x)), h: Math.max(0, Math.min(Math.round(box.h * scale), png.h - y)) };
  const profiles = [o.colorProfile === "display_p3" ? "display_p3" : null, png.iccp !== null ? `iCCP:${png.iccp || "unnamed"}` : null].filter((v) => v !== null);
  return {
    usable: true,
    path: p,
    sha256: sha256Hex(bytes),
    png: { w: png.w, h: png.h },
    scale,
    offset,
    from: row ? "index" : "export",
    crop,
    ...profiles.length ? { colorProfile: profiles.join(" + ") } : {}
  };
}

// design-to-code/verify-compare.ts
import fs19 from "node:fs";
var KNOWN_NODE_KEYS = /* @__PURE__ */ new Set([
  "nodeId",
  "styles",
  "states",
  "matchedBy",
  "partOf",
  "note",
  "notes",
  "selector",
  "selectorCount",
  "unmeasured",
  "textFrom",
  "textFromMixed",
  "fillSource"
]);
var KNOWN_STYLE_KEYS = /* @__PURE__ */ new Set([
  // every key a probe is told to send (verify-shared.ts STYLE_KEYS), and the optional ones it may add:
  ...STYLE_KEYS,
  "transform",
  "rotate",
  "visible",
  // where the probe read borderWidth/borderColor (a real border, or a ring drawn by box-shadow/outline)
  "strokeFrom",
  "strokeAlign",
  // a TEXT's computed text-transform; who paints a transparent element (optional keys)
  "textTransform",
  "paintedBy",
  // the control never shows a ::placeholder (an optional key)
  "placeholderSource",
  // who shares each edge of a collapsed table's cell (an optional key)
  "sharedEdges",
  "layersOver",
  // what fades it from around (an optional key)
  "fades",
  // the family a text is drawn with when it is not the one its stack names first (an optional key)
  "fontDrawn",
  "partFonts",
  // …and the one its signs are drawn with, which its own does not hold (an optional key)
  "otherFont",
  // a captured text's characters by style (an optional key)
  "parts",
  // where a text's lines start, and the white space at its ends (an optional key)
  "textLines",
  // the CSS word-spacing between its words (an optional key)
  "wordSpacing",
  // the gaps between them that something else makes, the parts of it in another style, and those nobody can see (optional keys)
  "wordGaps",
  "styledParts",
  "styledRows",
  "raisedParts",
  "unseen",
  // free text, never read for a judgement — tolerated on either level
  "note",
  "notes"
]);
var KNOWN_MEASURED_KEYS = /* @__PURE__ */ new Set([...KNOWN_NODE_KEYS, ...KNOWN_STYLE_KEYS]);
var KEY_HINTS = {
  radius: "borderRadius",
  borderTopLeftRadius: "borderRadius",
  background: "backgroundColor",
  bg: "backgroundColor",
  w: "width",
  h: "height",
  svgFill: "fill",
  placeholder: "placeholderText",
  rowGap: "gapVisual",
  columnGap: "gap",
  // a node-level key written INSIDE styles is not read there (a styles.fillSource "img" would not exempt the fill)
  ...Object.fromEntries([...KNOWN_NODE_KEYS].filter((k) => k !== "nodeId" && k !== "styles" && k !== "note" && k !== "notes").map((k) => [k, `nodes[].${k} (beside styles, not inside)`]))
};
var TOKEN_KEYS = {
  color: ["fills", "color"],
  backgroundColor: ["fills"],
  fill: ["fills"],
  placeholderColor: ["fills"],
  borderColor: ["strokes"],
  borderWidth: ["strokeWeight", "strokeTopWeight"],
  fontSize: ["fontSize"],
  fontWeight: ["fontWeight"],
  fontFamily: ["fontFamily"],
  lineHeight: ["lineHeight"],
  letterSpacing: ["letterSpacing"],
  gap: ["itemSpacing", "gap"],
  width: ["width", "minWidth"],
  height: ["height", "minHeight"],
  opacity: ["opacity"],
  padding: ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"],
  "radius.tl": ["topLeftRadius"],
  "radius.tr": ["topRightRadius"],
  "radius.br": ["bottomRightRadius"],
  "radius.bl": ["bottomLeftRadius"],
  borderRadius: ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius", "cornerRadius"]
};
function tokenFor(spec, key) {
  const t = spec && spec.tokens;
  if (!t) return void 0;
  const names = [...new Set((TOKEN_KEYS[key] || []).map((k) => t[k]).filter((v) => typeof v === "string"))];
  return names.length ? names.join(" / ") : void 0;
}
function compareField(p, s, want, got) {
  const nw = p.norm ? p.norm(want) : want;
  const ng = p.norm ? p.norm(got) : got;
  if (nw == null || ng == null) return null;
  if (s.tol == null) return nw === ng ? null : { want: nw, got: ng, delta: null };
  const a = Number(nw), b = Number(ng);
  if (Number.isNaN(a) || Number.isNaN(b)) return nw === ng ? null : { want: nw, got: ng, delta: null };
  const delta = Math.abs(a - b);
  return delta <= s.tol ? null : { want: a, got: b, delta: Number(delta.toFixed(3)) };
}
function comparePadding(want, got, skip) {
  if (!Array.isArray(want)) return null;
  const w = want.map(Number);
  if (w.some(Number.isNaN)) return null;
  const worst = Math.max(0, ...w.map((v, i) => skip && skip.includes(PAD_SIDES[i] ?? "") ? 0 : Math.abs(v - (got[i] ?? 0))));
  return worst <= TOLERANCE.padding ? null : { want: w, got: [...got], delta: Number(worst.toFixed(3)) };
}
function radiusCorners(v) {
  return v == null ? null : fourSides(v);
}
var clampRadius = (r, w, h) => num(w) && num(h) && w > 0 && h > 0 ? Math.min(r, Math.min(w, h) / 2) : r;
var designRadius = (spec, r) => clampRadius(r, spec.width, spec.height);
var builtRadius = (spec, got, r) => clampRadius(r, num(got.width) ? got.width : spec.width, num(got.height) ? got.height : spec.height);
var TABLE_TAGS = /* @__PURE__ */ new Set(["table", "thead", "tbody", "tfoot", "tr"]);
var ROW_TAGS = /* @__PURE__ */ new Set(["tr", "thead", "tbody", "tfoot"]);
var ROW_RADIUS_WHY = "a table row/row-group does not draw border-radius \u2014 report the corner cells' radii under this id, or tag the cells";
var inlineWhy = (tag) => `the id sits on an inline <${tag || "element"}>, whose box is its text's \u2014 tag the element that owns the box`;
var cssBorderWidth = (d) => d <= 0 ? 0 : d < 1 ? 1 : Math.floor(d);
var isRing = (got) => got.strokeFrom === "box-shadow" || got.strokeFrom === "outline";
function drawnStroke(want, ring) {
  const w = ring ? want : cssBorderWidth(want);
  return w === want ? { want } : { want: w, note: `the design's ${want}px stroke draws as a ${w}px CSS border (computed border widths are whole px, at least 1)` };
}
var ONE_STEP_NOTE = "at most 1 step out of 255 apart in each channel \u2014 too small to see (rounding, or a typed-in value beside the design's token): check the build uses the design's own colour or token";
var STROKE_LAYOUT_NOTE = "stroke drawn without layout space \u2014 the design's stroke takes layout space (strokesInLayout); use a real border with box-sizing: border-box, not a box-shadow ring";
var isPaintedBy = (x) => isJsonObject(x) && typeof x.backgroundColor === "string" && (x.via === "ancestor" || x.via === "child") && typeof x.tag === "string" && typeof x.depth === "number" && (x.dt === void 0 || typeof x.dt === "string");
function applyFigmaCase(t, c) {
  if (c === "upper") return t.toUpperCase();
  if (c === "lower") return t.toLowerCase();
  if (c === "title") return t.toLowerCase().replace(/(^|\s)(\S)/gu, (_m, sp, ch) => sp + ch.toUpperCase());
  return t;
}
function applyCssTransform(t, tt) {
  const v = tt.trim().toLowerCase();
  if (v === "none") return t;
  if (v === "uppercase") return t.toUpperCase();
  if (v === "lowercase") return t.toLowerCase();
  if (v === "capitalize") return t.replace(/(^|[\s\-\u2010-\u2015])([^\p{L}\p{N}\s\-]*)([\p{L}\p{N}])/gu, (_m, b, punct, ch) => b + punct + ch.toUpperCase());
  return null;
}
var nbspTrim = (t) => t.replace(/\u00a0/g, " ").replace(/(?<![ \t])[ \t]+(?=\n)/g, "").trim();
var unindent = (t) => {
  const lines = t.replace(/\u00a0/g, " ").split("\n").map((l) => l.replace(/(?<![ \t])[ \t]+$/, ""));
  let shared = null;
  for (const l of lines) {
    if (!l) continue;
    const own = l.slice(0, l.search(/[^ \t]/));
    if (shared === null) shared = own;
    while (!own.startsWith(shared)) shared = shared.slice(0, -1);
  }
  const cut = shared?.length ?? 0;
  return lines.map((l) => l.slice(cut)).join("\n").replace(/^\n+|\n+$/g, "");
};
var xSeesIndent = ({ spec, tb }) => spec.x !== void 0 && num(tb?.x) && tb?.unwrapped === true && !/^\s/.test(String(spec.text));
var HTML_WS = /[ \t\n\r\f]+/g;
var looseCollapse = (t) => nbspTrim(t).replace(HTML_WS, " ");
var strictCollapse = (t) => t.trim().replace(HTML_WS, " ").replace(/\u00a0/g, " ");
var spaceNorm = (t) => strictCollapse(t).replace(/[^\S\ufeff]/g, " ");
var designRender = (t) => t.trim().replace(/[ \u00a0]+/g, (r) => " ".repeat(r.length));
var buildRender = (t) => t.trim().replace(/[ \u00a0]+/g, (r) => " ".repeat(r.split("\xA0").filter(Boolean).length + (r.match(/\u00a0/g) || []).length));
function gapCmp(want, have) {
  if (/[\t\n\r\f]/.test(want + have)) return null;
  const dw = designRender(want), bw = buildRender(have);
  const wt = dw.split(/ +/), bt = bw.split(/ +/);
  if (wt.length !== bt.length || wt.some((x, i) => x !== bt[i])) return null;
  const dg = dw.match(/ +/g) || [], bg = bw.match(/ +/g) || [];
  let wider = false, narrower = false;
  dg.forEach((g, i) => {
    const b = bg[i]?.length ?? 0;
    if (b > g.length) wider = true;
    else if (b < g.length) narrower = true;
  });
  return wider ? "wider" : narrower ? "narrower" : "same";
}
var designBreaks = (t) => t.replace(/[\u2028\u2029]/g, "\n");
var OTHER_SPACES = {
  "\v": "line tabulation",
  "\u1680": "ogham space mark",
  "\u2000": "en quad",
  "\u2001": "em quad",
  "\u2002": "en space",
  "\u2003": "em space",
  "\u2004": "three-per-em space",
  "\u2005": "four-per-em space",
  "\u2006": "six-per-em space",
  "\u2007": "figure space",
  "\u2008": "punctuation space",
  "\u2009": "thin space",
  "\u200A": "hair space",
  "\u2028": "line separator",
  "\u2029": "paragraph separator",
  "\u202F": "narrow no-break space",
  "\u205F": "medium mathematical space",
  "\u3000": "ideographic space"
};
var spaceName = (ch) => `\\u${(ch.codePointAt(0) ?? 0).toString(16).padStart(4, "0")} (${OTHER_SPACES[ch] ?? "space"})`;
function spaceKindWhy(want, have) {
  const kinds = (t) => new Set([...t].filter((ch) => OTHER_SPACES[ch] !== void 0));
  const w = kinds(want), h = kinds(have);
  const list = (s, other) => [...s].filter((ch) => !other.has(ch)).map(spaceName).join(", ");
  const wOnly = list(w, h), hOnly = list(h, w);
  const where = wOnly || hOnly ? `the design has ${wOnly || "ordinary spaces"} where the build has ${hOnly || "ordinary spaces"}` : "the two use the same space characters in different places";
  return `differs only in the kind of space: ${where} \u2014 HTML collapses only spaces, tabs and line breaks; any other space character is kept as written and renders its own width (U+3000 a full-width gap, U+200A a hair-thin one), so check which one the design means`;
}
var breaksIn = (t) => (t.match(/\r\n|[\n\r]/g) || []).length;
function gapsIn(t) {
  const u = t.replace(/[ \t\f]*(\r\n|[\n\r])[ \t\f]*/g, "$1");
  return { spaces: (u.match(/ /g) || []).length, tabs: (u.match(/[\t\f]/g) || []).length };
}
function whitespaceWhy(want, have) {
  const wb = breaksIn(want), hb = breaksIn(have);
  const n = (k) => `${k || "no"} line break${k === 1 ? "" : "s"}`;
  if (wb > hb) return `the design has ${n(wb)} here and the build ${n(hb)} \u2014 HTML renders a newline as a space unless white-space is pre, pre-wrap, pre-line or break-spaces (or a <br> breaks the line); check the lines break where the design's do`;
  if (hb > wb) return `the build has ${n(hb)} here and the design ${n(wb)} \u2014 a <br>, or a newline kept by white-space pre, pre-wrap, pre-line or break-spaces; check the design means the line to break there`;
  const w = gapsIn(want), h = gapsIn(have);
  const tabs = (k) => `${k || "no"} tab${k === 1 ? "" : "s"}`;
  if (w.tabs > h.tabs) return `the design has ${tabs(w.tabs)} here and the build ${tabs(h.tabs)} \u2014 HTML collapses a tab like a space (a run of spaces and tabs becomes one space) unless white-space is pre, pre-wrap or break-spaces, which keep it at its tab stop; use a space, or keep the gap one of those ways if it is meant to show`;
  if (h.tabs > w.tabs) return `the build has ${tabs(h.tabs)} here and the design ${tabs(w.tabs)} \u2014 HTML collapses a tab like a space unless white-space is pre, pre-wrap or break-spaces, which keep it at its tab stop, so it reads as designed unless one of those is set`;
  if (w.spaces > h.spaces) return "the design has repeated spaces where the build has fewer \u2014 HTML collapses a run of spaces and tabs to one space unless white-space is pre, pre-wrap or break-spaces, or the extra ones are &nbsp; (the built-in probe reports the spaces the page shows). Keep the gap one of those ways if it is meant to show; otherwise it is a stray space in the design";
  if (h.spaces > w.spaces) return "the build's text has a run of spaces where the design has fewer \u2014 it shows only if white-space is pre, pre-wrap or break-spaces (the built-in probe reports the spaces the page shows); HTML collapses it to one space otherwise, and it reads as designed";
  return "it sits beside a line break or in another order \u2014 it renders the same once HTML collapses it, unless white-space is pre, pre-wrap or break-spaces";
}
function gapWidthWhy(want, have) {
  const gaps = (t, render) => (render(t).match(/ +/g) || []).map((g) => g.length);
  const wg = gaps(want, designRender), hg = gaps(have, buildRender);
  const k = wg.findIndex((len, i) => len !== hg[i]);
  const wide = (len) => `${len ?? 0} space${len === 1 ? "" : "s"} wide`;
  return `differs only in the width of a gap: the design's is ${wide(wg[k])} and the build's ${wide(hg[k])} \u2014 HTML collapses ordinary spaces and tabs to one space but keeps every non-breaking space (&nbsp;, U+00A0), so the two render at different widths; make the gaps match`;
}
function renderedText(stored, textCase, built, transform, norm) {
  built = unjoined(built);
  const designed = applyFigmaCase(stored, textCase);
  const tt = typeof transform === "string" ? transform : null;
  const shown = tt !== null ? applyCssTransform(built, tt) : null;
  if (shown !== null) return { want: designed, have: shown, same: norm(designed) === norm(shown), transform: tt };
  const want = norm(built) === norm(stored) ? stored : designed;
  return { want, have: built, same: norm(want) === norm(built), transform: null };
}
var CONTAINER_TAGS = /* @__PURE__ */ new Set(["th", "td", "tr", "button", "label", "li", "a", "section", "article", "header", "footer", "nav", "table", "input"]);
var LEAF_TAGS = /* @__PURE__ */ new Set(["input", "textarea", "select", "img", "svg", "path", "video", "canvas"]);
var CONTAINER_TYPES = /* @__PURE__ */ new Set(["FRAME", "INSTANCE", "COMPONENT", "GROUP", "SECTION"]);
var PIXEL_TAGS = /* @__PURE__ */ new Set(["img", "picture", "canvas", "object", "embed"]);
var isContainer = (got) => !!(got.tag && CONTAINER_TAGS.has(String(got.tag).toLowerCase()) || Array.isArray(got.padding) && got.padding.some((v) => (cssPx(v) ?? 0) > 0));
var ICON_GLYPH = /[\p{Co}\u2190-\u21ff\u2300-\u23ff\u2500-\u2775\u2794-\u27bf\u27f0-\u297f\u2b00-\u2bff\u22ee\u22ef\u203a\u2039\u00bb\u00ab\ufe0e\ufe0f\u200d\u{1f000}-\u{1faff}\s]/gu;
var isIconText = (words, extra) => {
  const rest = extra.replace(ICON_GLYPH, "");
  return rest === "" || /^[+\u00d7]$/.test(rest) && /\p{L}{2}$/u.test(words.trimEnd());
};
var SMALL_TURN = 5;
var LIMITS = [
  "::before/::after content and any other pseudo-element are invisible to a computed-style probe; the export cannot say which layers a build draws that way, so they are compared only if the probe reports them under the node's id.",
  "::placeholder colour is compared only when the probe reports placeholderColor (getComputedStyle(el,'::placeholder') or the stylesheet rule); otherwise it is listed under `unverifiable`, never passed.",
  "A <table> with border-spacing (border-collapse: separate) also puts that spacing between its edge and the outer rows \u2014 above the first and below the last (CSS 2.1 \xA717.6.1): a container-height delta of twice the spacing is the table model, not a layout bug.",
  "A rotation applied with the CSS `rotate` property reads `transform: none` (Tailwind v4 `rotate-180`) \u2014 read `rotate` too before calling a rotation missing.",
  "An icon drawn by an <img> (or <canvas>, <object>) has no readable fill: the SVG inside is a separate document, so its fill is listed under `unverifiable` \u2014 compare the asset file instead.",
  "Asset identity is by content: a rendered file that matches the node's exported asset is verified and one that matches ANOTHER exported asset is a delta. Anything else is listed under `unverifiable`, never passed and never failed: a re-encoded image, a rewritten (optimised) SVG, a <use> sprite, a CSS background and a native build cannot be matched, and an exported file (the right one too) turned by a CSS rotation or flip must be looked at (a wrong one turned by less than 5\xB0 is still a delta). An SVG's colour is not part of its identity.",
  'Numbers are read as px: a number or a px string ("20px"). A percentage, another unit or a keyword (other than letter-spacing: normal = 0) is listed as not measured; so is a value CSS cannot produce (a negative gap, padding or size).',
  "Positions are compared only where the export states one (absolute layers, render/ink boxes); auto-layout children are placed by their parent, whose position is compared.",
  "A TEXT node's height is not compared (neither a Range nor its element gives the line box Figma's text box has), and the width of text the design truncates is not either (a Range spans the unclipped string). A fixed- or fill-width text is compared at its ink width within 3px \u2014 an empirical bound (field runs: \u22120.6\u2026+2.4px); heavy italics or overhanging glyphs may exceed it. An x or width the export gives as ink is right anywhere between the build's text box and its own ink (textBox.ink), so a large title's side bearing is no delta. A text that hugs its words is compared with its box within 1px, or with the ink where the box is a pixel wider than the words need. Its width, and the x of a centred or right-aligned one, is listed under unverifiable where it is drawn with another font than the CSS names first and other letters alone can make the difference (not where it wraps in a box that is not as wide as the design's, has other line breaks, a letter or word spacing of its own, or its middle or right end is elsewhere), and where only the whole-pixel letters of a machine's font hinting make the difference.",
  "Where each line of a text starts is compared when the probe reports textLines (the built-in one does, for a text on several lines). It does not for a form control or a placeholder, a list with items of several kinds or levels, a centred or right-aligned one, or one with a paragraph indent (its lines and the room between them are), a text with hanging punctuation, a text turned, skewed or written vertically, one in blocks beside words that are not the design's, a centred or right-aligned one the browser hyphenates, or one of more than 50,000 characters (listed under unverifiable): look at those by eye. Its place is worked out from its spaces by what Figma does with them, measured with Latin and Hebrew text in Arial. Listed under unverifiable where only that decides: how wide Figma draws an em space or another wide space in another font, and any but an em space, a thin space and U+3000; spaces at the ends of Arabic lines; no-break or wide spaces with no room, or just enough, where a row wraps or a line ends (a run of em spaces with none after one word is known); a line with no room for all the plain spaces before its line break; and a tab the build draws wider or narrower than a space. The report does not say when a line wraps after another word than in the design. The exceptions: spaces the line starts with leave its first row other room, or push its words to the next row, or the build wraps at a wide space where Figma does not. A text in blocks of its own (<p>, <div>, list items) is read as the lines they are drawn on; it is listed under unverifiable when it is turned, written vertically or longer than that. A word-spacing on the page is a low row, except on turned or vertical text, and where no gap between two words shows it.",
  "How far each line and row of a text is below the one before it is compared with the design's line height, empty lines and paragraph or list spacing, within 2px, or 4px where the letters of the two are of several sizes. Not compared: a text that is turned, skewed or written vertically (also one without blocks), a form control's, the lines a line clamp leaves out, and how high the first line is. A line height of its own on part of a text that is one row moves no other line, and gets no row. Where the design leaves the line height to the font and the page sets one, it is listed under unverifiable unless the design's box tells how high a line is.",
  "Words of a text that something inside its element cuts off, hides or makes transparent have a high text row, and words it fades an opacity row. Not seen: words that a box around the text's element cuts off, that something lies over, or that a clip-path of another shape than a rectangle cuts; words cut off in a text the design cuts off itself (an ellipsis, a number of lines), or that a layer around it that clips its content cuts off in the design too; and words less than about half cut off.",
  "Of the parts of a text, only a colour, a size or a weight that the design gives all of it is compared: not another family, slant, letter spacing, case or underline on one part. A text the design itself has in several styles is compared part by part (also its family, line height and letter spacing), each at its own letters, when the probe reports styledParts (the built-in one does); else in its first part's, and the others are listed under unverifiable. A gap between two words that something else than white space makes is compared with the design's spaces, within half a space or 2px: not on a line that is read in both directions, a line stretched to its box, a text cut off with an ellipsis, a turned one, a form control's, or across an icon.",
  "A transparent element's background is compared through the element that paints it (paintedBy): its only same-box child, else its nearest painting ancestor that holds it. A sibling or an absolutely positioned overlay painting over it is not seen \u2014 when the ancestor's colour is the designed one the node may PASS although the overlay shows another; a transparent element whose own children paint all of it gets no painter (compared as transparent).",
  "Border widths are compared as CSS draws them: Chromium floors a computed border width to whole px, at least 1 (a 1.5px stroke is a 1px border). A ring (box-shadow spread, outline) is compared with the design's own width.",
  "Severity follows the match: a node matched by position or a non-canonical rule is at most low, by text-ordinal or another screen's id (tag-alias) at most medium; a matched element far from the design's size gets one 'match (size)' row and its other deltas are capped at low (cappedFrom keeps the original, cappedBy says which cap). An open capped delta blocks a plain pass (verdict incomplete, never fail on its own); a waiver on 'match (size)' lifts only the size cap \u2014 a match-confidence cap stays."
];
var fieldBase = (f) => f.replace(/\s*\(.*\)$/, "");
var INTEGRITY_PHRASES = {
  unfinished: "\u2014 the verifier had not finished",
  unrecorded: "no status of that run records it"
};
function excludedNow(d, nc) {
  const rows = nc.filter((g) => g.nodeId === d.nodeId && fieldBase(g.field) === fieldBase(d.field));
  if (!rows.length) return void 0;
  if (d.field !== "padding") return rows[0];
  const skipped = new Set(rows.flatMap((g) => (/^padding \((.*)\)$/.exec(g.field)?.[1] ?? "").split("/")));
  const e = Array.isArray(d.expected) ? d.expected : [], a = Array.isArray(d.actual) ? d.actual : [];
  const differs = PAD_SIDES.filter((_, i) => {
    const x = e[i], y = a[i];
    return typeof x === "number" && typeof y === "number" && Math.abs(x - y) > TOLERANCE.padding;
  });
  return differs.length && differs.every((sd) => skipped.has(sd)) ? rows[0] : void 0;
}
function deltaChanges(prev, cur, now) {
  const keyOf = (d) => typeof d.nodeId === "string" && typeof d.field === "string" ? `${d.nodeId}\0${d.field}` : null;
  const curByKey = /* @__PURE__ */ new Map();
  for (const d of cur) {
    const k = keyOf(d);
    if (k !== null && !curByKey.has(k)) curByKey.set(k, d);
  }
  const prevByKey = /* @__PURE__ */ new Map();
  for (const d of prev) {
    const k = isJsonObject(d) ? keyOf(d) : null;
    if (k !== null && !prevByKey.has(k)) prevByKey.set(k, d);
  }
  const out = { fixed: 0, new: 0, unchanged: 0, lostCoverage: [] };
  const was = (d) => d.actual === void 0 ? null : d.actual;
  if (now.sameMeasured) {
    const reclassified = [];
    for (const [k, d] of curByKey) if (!prevByKey.has(k)) reclassified.push({ nodeId: d.nodeId, field: d.field, change: "new", was: null });
    for (const [k, d] of prevByKey) {
      if (curByKey.has(k)) out.unchanged++;
      else if (now.specIds.has(d.nodeId) || d.field === "overflowX") reclassified.push({ nodeId: d.nodeId, field: d.field, change: "gone", was: was(d) });
    }
    return { ...out, sameMeasured: true, reclassified };
  }
  for (const k of curByKey.keys()) if (!prevByKey.has(k)) out.new++;
  const unmeasuredNodes = new Set(now.notMeasured.map((n) => n.nodeId));
  const nowUnverifiable = [];
  const sameField = (g, d) => g.nodeId === d.nodeId && (g.field === d.field || fieldBase(g.field) === fieldBase(d.field));
  for (const [k, d] of prevByKey) {
    if (curByKey.has(k)) {
      out.unchanged++;
      continue;
    }
    if (d.field === "overflowX") {
      const po = now.pageOverflow;
      if (po === void 0 || po === "not measured" || po === "not at design width")
        out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: po === "not at design width" ? "the page was not measured at the design width this round" : "page overflow was not measured this round" });
      else if (po === "designed to scroll") nowUnverifiable.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: "the frame is designed to scroll sideways now" });
      else if (po === "clipped") nowUnverifiable.push({
        nodeId: d.nodeId,
        field: d.field,
        was: was(d),
        why: "the page is still wider than the design width but clips it now (overflow-x hidden/clip) \u2014 clipped, not fixed"
      });
      else out.fixed++;
      continue;
    }
    if (!now.specIds.has(d.nodeId)) continue;
    if (unmeasuredNodes.has(d.nodeId)) {
      out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: "the node was not measured this round" });
      continue;
    }
    if (now.fadesUnread?.(d)) {
      out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: "how see-through it is was not read this round (is its data-dt-node still there?)" });
      continue;
    }
    const gapRow = now.fieldsNotMeasured.find((g) => sameField(g, d) || g.nodeId === d.nodeId && g.field === HOVER_STATE);
    const absent = gapRow ? now.absent.has(`${gapRow.nodeId}\0${gapRow.field}`) : now.absent.has(k) || [...now.absent].some((a) => a.startsWith(`${d.nodeId}\0`) && fieldBase(a.slice(d.nodeId.length + 1)) === fieldBase(d.field));
    if (absent) {
      out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: `not measured this round: ${gapRow ? gapRow.why : "the probe did not report this property"}` });
      continue;
    }
    const derived = d.field === "placement" ? now.placementGaps?.get(d.nodeId) : void 0;
    if (derived && derived.absent) {
      out.lostCoverage.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: `not measured this round: ${derived.why}` });
      continue;
    }
    if (derived) {
      nowUnverifiable.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: derived.why });
      continue;
    }
    const method = gapRow ?? now.unverifiable.find((g) => sameField(g, d)) ?? excludedNow(d, now.notComparable || []);
    if (method) {
      nowUnverifiable.push({ nodeId: d.nodeId, field: d.field, was: was(d), why: method.why });
      continue;
    }
    out.fixed++;
  }
  return nowUnverifiable.length ? { ...out, nowUnverifiable } : out;
}
var PAINT_SHAPES = PROPERTIES.flatMap((p) => p.shapes.filter((s) => s.paints));
var PAINT_KEYS = [
  "decorated",
  ...PAINT_SHAPES.filter((s) => s.parse === "string").map((s) => s.spec),
  ...PAINT_SHAPES.filter((s) => s.parse !== "string").map((s) => s.spec)
];
var paintOf2 = (s) => PAINT_KEYS.filter((k) => s[k] !== void 0);
var MATCH_BUCKET = {
  tag: "tag",
  "data-dt-node": "tag",
  id: "tag",
  "tag-shared-path": "tagSharedPath",
  "tag-alias": "tagAlias",
  text: "text",
  "text-ordinal": "textOrdinal",
  position: "position",
  frame: "frame"
};
var MATCH_BUCKETS = ["tag", "tagSharedPath", "tagAlias", "text", "textOrdinal", "position", "frame", "sharedComponentPath", "other", "unstated"];
var MATCH_LABEL = {
  tag: "tag",
  tagSharedPath: "shared path",
  tagAlias: "alias",
  text: "text",
  textOrdinal: "ordinal",
  position: "position",
  frame: "frame",
  sharedComponentPath: "shared component path",
  other: "other",
  unstated: "unstated"
};
var CANONICAL_MATCH = new Set(CANONICAL_MATCHED_BY);
var MATCH_SYNONYM = { "data-dt-node": "tag", id: "tag" };
var NO_CAP = /* @__PURE__ */ new Set(["tag", "tag-shared-path", "text", "frame"]);
var MEDIUM_CAP = /* @__PURE__ */ new Set(["text-ordinal", "tag-alias"]);
var SEVERITY_RANK = { high: 0, medium: 1, low: 2 };
var NEVER_MEASURED_HEADLINE_MIN = 2;
var MEASURED_TOP_KEYS = {
  measuredAt: true,
  renderer: true,
  viewport: true,
  theme: true,
  artifacts: true,
  expectationSha256: true,
  mode: true,
  reason: true,
  nodes: true,
  components: true,
  interactions: true,
  consoleErrors: true,
  notMeasured: true,
  componentsMissing: true,
  probe: true,
  frame: true,
  frames: true,
  navigation: true,
  matchedByCensus: true,
  notes: true,
  runId: true,
  build: true,
  code: true,
  tagsNotInExpectation: true,
  reach: true,
  page: true,
  behaviour: true,
  visual: true,
  wrappers: true,
  controls: true,
  walk: true,
  emulate: true
};
var MEASURED_UNTYPED_TOP_KEYS = /* @__PURE__ */ new Set(["inferred"]);
var TOP_KEY_HINTS = {
  notFound: "notMeasured",
  notFoundInDom: "notMeasured",
  notMeasuredByProbe: "notMeasured",
  missing: "notMeasured",
  measurements: "nodes",
  elements: "nodes",
  navEvents: "navigation"
};
var INTERACTION_OUTCOMES = ["url-changed", "dialog-opened", "selector-appeared", "state-changed", "none"];
var ANY_BUT_NONE = INTERACTION_OUTCOMES.filter((o) => o !== "none");
var OUTCOMES_FOR_ACTION = {
  navigate: ["url-changed", "selector-appeared"],
  overlay: ["dialog-opened", "selector-appeared"],
  change_to: ["state-changed", "selector-appeared"],
  swap: ["state-changed", "selector-appeared"],
  other: ANY_BUT_NONE
};
var URL_ACTIONS = /* @__PURE__ */ new Set(["navigate", "back", "url"]);
var isOutcome = (x) => typeof x === "string" && INTERACTION_OUTCOMES.some((o) => o === x);
function outcomesFor(action) {
  return action === "navigate" || action === "overlay" || action === "change_to" || action === "swap" ? OUTCOMES_FOR_ACTION[action] : OUTCOMES_FOR_ACTION.other;
}
function evidenceGaps(hit, action) {
  const gaps = [];
  const count2 = Number(hit.selectorCount);
  if (!hit.selector) gaps.push("no selector named");
  else if (!(count2 >= 1)) gaps.push(`selector '${hit.selector}' matched ${Number.isFinite(count2) ? count2 : "an unreported number of"} element(s)`);
  else if (count2 !== 1) gaps.push(`selector '${hit.selector}' matched ${count2} elements \u2014 which one was driven? (needs exactly 1)`);
  const allowed = outcomesFor(action);
  if (hit.outcome === void 0) gaps.push("no outcome recorded (url-changed | dialog-opened | selector-appeared | state-changed | none)");
  else if (!isOutcome(hit.outcome)) gaps.push(`outcome '${String(hit.outcome)}' is not one of ${INTERACTION_OUTCOMES.join(" | ")}`);
  else if (!allowed.includes(hit.outcome)) gaps.push(`outcome '${hit.outcome}' is not what ${action ? `${/^[aeiou]/.test(action) ? "an" : "a"} ${action}` : "this action"} does (${allowed.join(" or ")})`);
  const nav = hit.navEvents;
  if (nav === void 0) gaps.push("no navEvents recorded (documents loaded during the interaction: a reload or a full navigation)");
  else if (typeof nav !== "number" || !Number.isInteger(nav) || nav < 0) gaps.push(`navEvents ${JSON.stringify(nav)} is not a count`);
  else if (nav > 0 && !(action !== void 0 && URL_ACTIONS.has(action) && hit.outcome === "url-changed"))
    gaps.push(`${nav} document(s) loaded during the interaction (a reload or a full navigation) \u2014 a reload is not an outcome${hit.outcome === "url-changed" ? `; only a navigate, back or url action may load a document` : ""}`);
  return gaps;
}
function compare(expectation, measured, opts) {
  const cx = compareCtx(expectation, measured || {}, opts || {});
  for (const spec of cx.specs) compareSpec(cx, spec);
  controlRows(cx);
  fontsNotDrawnRows(cx);
  fadedRows(cx);
  hoveredWrappers(cx);
  const { pageNotes, rootF, pageOverflow } = pageOverflowOf(cx);
  typographyNotes(cx);
  const { measuredIdsNotInExpectation } = idsNotInExpectation(cx);
  const { foreignTags } = foreignTagsOf(cx, { measuredIdsNotInExpectation });
  const { fieldsNeverMeasured } = fieldsNeverMeasuredOf(cx);
  const { comps, bySet, untaggedInstanceSets, setsViaSharedPath } = componentEvidence(cx);
  const { sharedShell, untaggedInstanceSetsInShell, untaggedOnScreen } = sharedShellOf(cx, { untaggedInstanceSets });
  const { componentsAbsent } = componentsAbsentOf({ comps, bySet });
  const { st, integrity, measuredRun } = runIntegrity(cx);
  const {
    measuredRows,
    allEvidence,
    probeBound,
    probeRows,
    exercised,
    interactionEvidenceOnHidden,
    expectedKeys
  } = interactionEvidence(cx, { st, integrity, measuredRun });
  const {
    exportSha,
    interactions,
    interactionsFailed,
    interactionsNotProbed,
    interactionsPassed,
    interactionsUndesigned,
    interactionsDescoped
  } = gradeInteractions(cx, { pageNotes, measuredRows, probeBound, probeRows, exercised });
  const { unexpectedInteractionEvidence, unmatchedInteractionEvidence } = unmatchedEvidence(cx, { allEvidence, expectedKeys });
  const { inferred, inferredHead, inferredUndesigned } = inferredRows(cx, { interactions });
  paintedByNote(cx);
  const { applied } = applyWaivers(cx, { componentsAbsent, exportSha, interactionsFailed });
  liftSizeCaps(cx);
  groupDeltas(cx);
  const { open, high, medium, accepted, highCauses } = openCounts(cx);
  cx.inputNotes.push(...cx.plan.notes);
  const { reachInput } = reachInputOf(cx);
  const { probeIdentity, buildNow, inputs, staticOnly, artifactCheck, noRender } = evidenceInputs(cx, { st, measuredRun, reachInput });
  const { nodesExpected, reasons, lowConfidence, verdict } = verdictOf(cx, {
    fieldsNeverMeasured,
    componentsAbsent,
    integrity,
    interactionsFailed,
    interactionsNotProbed,
    interactionsDescoped,
    open,
    high,
    medium,
    accepted,
    staticOnly,
    noRender
  });
  const { coverage } = coverageOf(cx, {
    pageOverflow,
    fieldsNeverMeasured,
    bySet,
    untaggedInstanceSets,
    setsViaSharedPath,
    sharedShell,
    probeBound,
    interactions,
    interactionsFailed,
    interactionsNotProbed,
    interactionsPassed,
    interactionsUndesigned,
    interactionsDescoped,
    accepted,
    nodesExpected
  });
  const { against } = againstOf(cx, { pageOverflow, probeIdentity, buildNow, nodesExpected });
  const { headline } = headlineOf(cx, {
    foreignTags,
    fieldsNeverMeasured,
    bySet,
    sharedShell,
    interactions,
    interactionsFailed,
    interactionsNotProbed,
    interactionsPassed,
    interactionsUndesigned,
    interactionsDescoped,
    unmatchedInteractionEvidence,
    inferredHead,
    inferredUndesigned,
    high,
    medium,
    accepted,
    highCauses,
    nodesExpected,
    lowConfidence,
    verdict,
    coverage,
    against
  });
  const { visual } = visualOf(cx, { rootF });
  return reportOf(cx, {
    measuredIdsNotInExpectation,
    foreignTags,
    untaggedInstanceSetsInShell,
    untaggedOnScreen,
    componentsAbsent,
    integrity,
    interactionEvidenceOnHidden,
    interactions,
    interactionsFailed,
    interactionsNotProbed,
    interactionsUndesigned,
    interactionsDescoped,
    unexpectedInteractionEvidence,
    unmatchedInteractionEvidence,
    inferred,
    applied,
    open,
    high,
    medium,
    accepted,
    highCauses,
    inputs,
    staticOnly,
    artifactCheck,
    reasons,
    lowConfidence,
    verdict,
    coverage,
    against,
    headline,
    visual
  });
}
function indexMeasurements(expectation, measured, hiddenSet, specs) {
  const byId = /* @__PURE__ */ new Map();
  let duplicateNodeIds = 0;
  const unknownKeys = /* @__PURE__ */ new Map();
  const keysSeen = /* @__PURE__ */ new Set();
  for (const m of measured.nodes || []) {
    if (!m || m.nodeId == null) continue;
    const id = String(m.nodeId);
    if (byId.has(id)) {
      duplicateNodeIds++;
      continue;
    }
    byId.set(id, m);
    const s = m.styles || m;
    const known = m.styles ? KNOWN_STYLE_KEYS : KNOWN_MEASURED_KEYS;
    for (const k of Object.keys(s)) {
      keysSeen.add(k);
      if (!known.has(k)) unknownKeys.set(k, (unknownKeys.get(k) || 0) + 1);
    }
  }
  const expectedIds = /* @__PURE__ */ new Set([...specs.map((s) => String(s.nodeId)), ...(expectation.instances || []).map((i) => String(i.nodeId))]);
  const suffix = (id) => {
    const i = id.indexOf(";");
    return i === -1 ? null : id.slice(i + 1);
  };
  const foreignBySuffix = /* @__PURE__ */ new Map();
  for (const id of byId.keys()) {
    if (expectedIds.has(id) || hiddenSet.has(id)) continue;
    const sfx = suffix(id);
    if (sfx) foreignBySuffix.set(sfx, (foreignBySuffix.get(sfx) || []).concat(id));
  }
  const viaSharedPath = (id) => {
    const sfx = suffix(String(id));
    const c = sfx && foreignBySuffix.get(sfx);
    const only = c && c.length === 1 ? c[0] : void 0;
    return only ?? null;
  };
  const probeWhy = /* @__PURE__ */ new Map();
  for (const e of Array.isArray(measured.notMeasured) ? measured.notMeasured : []) {
    const row = e;
    if (!isJsonObject(row) || typeof row.nodeId !== "string") continue;
    const w = typeof row.why === "string" ? row.why : typeof row.reason === "string" ? row.reason : void 0;
    if (w && !probeWhy.has(row.nodeId)) probeWhy.set(row.nodeId, w);
  }
  return { byId, duplicateNodeIds, unknownKeys, keysSeen, expectedIds, viaSharedPath, probeWhy };
}
function compareCtx(expectation, measured, opts) {
  const hiddenSet = new Set((expectation.hidden && expectation.hidden.ids || []).map(String));
  const legacy2 = expectation.schema !== EXPECTATION_SCHEMA;
  const specs = (expectation.nodes || []).filter((s) => !hiddenSet.has(String(s.nodeId)));
  const frameOf = (spec) => spec.frameId && (expectation.frames || []).find((f) => f.nodeId === spec.frameId) || expectation.frame || {};
  const { byId, duplicateNodeIds, unknownKeys, keysSeen, expectedIds, viaSharedPath, probeWhy } = indexMeasurements(expectation, measured, hiddenSet, specs);
  const deltas = [];
  const notMeasured = [];
  const fieldsNotMeasured = [];
  const unverifiable = [];
  const census = /* @__PURE__ */ new Map();
  const tally = (key, present) => {
    const c = census.get(key) || { expected: 0, present: 0 };
    c.expected++;
    if (present) c.present++;
    census.set(key, c);
  };
  let fieldsChecked = 0, nodesMeasured = 0, nodesMatchedByComponentPath = 0, fieldsReportedNull = 0;
  const matchedByCensus = Object.fromEntries(MATCH_BUCKETS.map((b) => [b, 0]));
  const typographyOn = /* @__PURE__ */ new Map();
  const matchKind = /* @__PURE__ */ new Map();
  const matchCapOf = /* @__PURE__ */ new Map();
  const absentGaps = /* @__PURE__ */ new Set();
  const placementGaps = /* @__PURE__ */ new Map();
  const undrawnStates = [];
  const paintedVia = [];
  const lineBoxWhyOf = new Map((expectation.notComparable || []).filter((g) => g.field === TEXT_BOX_HEIGHT).map((g) => [g.nodeId, g.why]));
  const gap = (spec, field2, why, absent = false) => {
    if (absent) absentGaps.add(`${spec.nodeId}\0${field2}`);
    return fieldsNotMeasured.push({ nodeId: spec.nodeId, name: spec.name, field: field2, why });
  };
  const push = (spec, field2, severity, bad, extra) => deltas.push(Object.assign({
    severity,
    nodeId: spec.nodeId,
    name: spec.name,
    ...ifDefined("path", spec.path),
    field: field2,
    expected: bad.want,
    actual: bad.got,
    delta: bad.delta
  }, extra));
  const plan = planAtCompare(expectation, opts.plan);
  const folded = [];
  const probeFrames = [...Array.isArray(measured.frames) ? measured.frames : [], ...measured.frame ? [measured.frame] : []];
  const multiFrame = (expectation.frames || []).length > 1;
  const frameMeasured = (id) => probeFrames.some((f) => f.nodeId === id);
  const builtTexts = /* @__PURE__ */ new Map();
  for (const s of specs) {
    if (!s.repeatedTextGroup) continue;
    const mm = byId.get(String(s.nodeId));
    const t = mm ? (mm.styles || mm).text : void 0;
    if (typeof t === "string") getOrInit(builtTexts, s.repeatedTextGroup, () => []).push(nbspTrim(t));
  }
  const inputNotes = [...Array.isArray(opts.inputNotes) ? opts.inputNotes : []];
  const reopened = [];
  const unused = [];
  return {
    outdated: /* @__PURE__ */ new Set(),
    oldParts: new Set((expectation.notComparable ?? []).filter((g) => /^(font sizes|font-weight|run colours)$/.test(g.field) && /^mixed text/.test(g.why)).map((g) => g.nodeId)),
    expectation,
    measured,
    opts,
    hiddenSet,
    legacy: legacy2,
    specs,
    specById: new Map(specs.map((s) => [String(s.nodeId), s])),
    frameOf,
    byId,
    duplicateNodeIds,
    unknownKeys,
    keysSeen,
    expectedIds,
    viaSharedPath,
    probeWhy,
    deltas,
    notMeasured,
    fieldsNotMeasured,
    unverifiable,
    census,
    tally,
    fieldsChecked,
    assetsVerified: 0,
    assetsWrong: 0,
    assetsUnplaced: 0,
    nodesMeasured,
    nodesMatchedByComponentPath,
    fieldsReportedNull,
    matchedByCensus,
    typographyOn,
    matchKind,
    matchCapOf,
    absentGaps,
    placementGaps,
    undrawnStates,
    fontsNotDrawn: /* @__PURE__ */ new Map(),
    paintedVia,
    lineBoxWhyOf,
    gap,
    push,
    designOpacity: designOpacities(expectation),
    faded: [],
    bareWrappers: bareWrappers(expectation, measured),
    controls: measuredControls(measured),
    holding: /* @__PURE__ */ new Set(),
    wrappers: new Map(wrappersOf(expectation).map((w) => [w.nodeId, w])),
    fadeRead: /* @__PURE__ */ new Set(),
    plan,
    folded,
    probeFrames,
    multiFrame,
    frameMeasured,
    builtTexts,
    inputNotes,
    reopened,
    unused
  };
}
function unmeasuredFrames({ expectation, specs, byId, multiFrame, frameMeasured }) {
  if (!multiFrame) return [];
  const first = expectation.frame?.nodeId;
  return (expectation.frames || []).flatMap(({ nodeId: id, name }) => typeof id !== "string" || frameMeasured(id) || byId.has(id) || specs.some((s) => (s.frameId ?? first) === id && byId.has(String(s.nodeId))) ? [] : [name ? `${name} (${id})` : id]);
}
var HOVER_STATE = "hover state";
var NOT_ON_TOUCH = "a touch device has no hover: not checked. Check it in a set without --mobile (--variant <slug>)";
var HOVER_TRIGGERS = /* @__PURE__ */ new Set(["on_hover", "mouse_enter", "mouse_leave"]);
var NOT_BY_MOUSE = (how) => `the evidence was ${how}, and a touch device has neither a mouse nor a hover: not checked. Tap it (Playwright's tap()), where it shows without a hover`;
var undrawnOnTouch = (cx, l) => cx.expectation.emulate?.mobile === true && l.drawnState === "hover";
var hoverGap = (cx, l) => {
  cx.gap(l, HOVER_STATE, `the designer drew this layer hovered${l.drawnStateWhy ? ` (${l.drawnStateWhy})` : ""}, and ${NOT_ON_TOUCH}`, true);
};
function hoveredWrappers(cx) {
  for (const w of cx.wrappers.values()) if (undrawnOnTouch(cx, w) && !cx.hiddenSet.has(w.nodeId)) hoverGap(cx, w);
}
function compareSpec(cx, spec) {
  const listed4 = cx.notMeasured.length;
  const hit = matchSpec(cx, spec);
  if (!hit) {
    if (undrawnOnTouch(cx, spec) && cx.notMeasured.length === listed4) hoverGap(cx, spec);
    return;
  }
  const n = readNode(cx, spec, hit.m, hit.matchedBy);
  if (!n) return;
  checkProperties(cx, n);
  if (n.looks) compareLooks(cx, n, n.looks);
  compareRaised(cx, n);
  partFonts(cx, n);
  comparePaintless(cx, n);
  compareTop(cx, n);
  comparePaints(cx, n);
  checkPlacement(cx, n);
  const { own, sizeRow } = checkMatchSize(cx, n);
  capSeverity(cx, n, own, sizeRow);
}
function matchSpec(cx, spec) {
  const { frameOf, byId, viaSharedPath, probeWhy, notMeasured, plan: { anchors: anchors2 }, folded, frameMeasured } = cx;
  if (spec.unreadable !== void 0) {
    notMeasured.push({ nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), why: `Figma could not read this layer (${spec.unreadable}), so what it should look like is unknown \u2014 fix it in Figma, pull again and re-run --expect` });
    return null;
  }
  let m = byId.get(String(spec.nodeId));
  let matchedBy = m ? m.matchedBy || "id" : null;
  if (!m) {
    const alt = viaSharedPath(spec.nodeId);
    if (alt) {
      m = byId.get(alt);
      matchedBy = `shared-component-path (${alt})`;
      cx.nodesMatchedByComponentPath++;
    }
  }
  if (!m) {
    let why = probeWhy.get(String(spec.nodeId)) ?? "no measurement for this node id";
    if (spec.assetOnly && cx.expectation.wrappers !== void 0 && why.startsWith("hidden:") && !spec.unseen && spec.drawnState === void 0) {
      notMeasured.push({ nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), why });
      return null;
    }
    const anchor = anchors2[spec.nodeId];
    const into = anchor && typeof anchor.foldedInto === "string" && anchor.foldedInto.trim() ? anchor.foldedInto.trim() : null;
    const paint = paintOf2(spec);
    const frameId = frameOf(spec).nodeId;
    if (into) {
      const refuse2 = paint.length ? `it states ${paint.join("/")} \u2014 a node that paints or carries copy is built, never folded` : !((spec.ancestorIds || []).includes(into) || into === frameId) ? `${into} is not an ancestor of this node in the export` : !(byId.has(into) || viaSharedPath(into) || frameMeasured(into)) ? `${into} was not measured, so nothing stands in for this node` : null;
      if (!refuse2) {
        folded.push({ nodeId: spec.nodeId, name: spec.name, into, why: `plan anchor foldedInto ${into}: a layout-only wrapper the build merged into that measured ancestor` });
        return null;
      }
      why += ` \u2014 plan anchor foldedInto ${into} refused: ${refuse2}`;
    } else if (!paint.length) {
      const parent = (spec.ancestorIds || [])[0] ?? frameId;
      why += ` \u2014 foldable (no paint \u2014 anchor it foldedInto its parent${parent ? ` ${parent}` : ""} if the build merged it there)`;
    }
    if (spec.assetOnly) {
      cx.assetsUnplaced++;
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: ASSET_IDENTITY, expected: spec.assetIdentity?.files[0] ?? null, why: `${why} \u2014 no element carries this exported asset's id, so which file draws it is unknown` });
      return null;
    }
    notMeasured.push({ nodeId: spec.nodeId, name: spec.name, ...ifDefined("path", spec.path), why });
    return null;
  }
  return { m, matchedBy };
}
function readNode(cx, spec, m, matchedBy) {
  const { deltas, tally, matchedByCensus, typographyOn, matchKind, placementGaps, undrawnStates, gap } = cx;
  cx.nodesMeasured++;
  const rawMatch = typeof m.matchedBy === "string" ? m.matchedBy : "";
  matchKind.set(String(spec.nodeId), matchedBy && matchedBy.startsWith("shared-component-path") ? "shared-component-path" : rawMatch);
  const bucket = matchedBy && matchedBy.startsWith("shared-component-path") ? "sharedComponentPath" : rawMatch === "" ? "unstated" : MATCH_BUCKET[rawMatch] ?? "other";
  matchedByCensus[bucket] = (matchedByCensus[bucket] ?? 0) + 1;
  const base = m.styles || m;
  if (undrawnOnTouch(cx, spec)) {
    hoverGap(cx, spec);
    if (spec.assetIdentity) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: ASSET_IDENTITY, expected: spec.assetIdentity.files[0] ?? null, why: NOT_ON_TOUCH });
    if (isFades(base.fades)) seenThrough(cx, base.fades);
    return null;
  }
  let got = base, measuredIn2 = "rest";
  const state = spec.drawnState;
  if (!state && m.states && isJsonObject(m.states)) for (const s of Object.keys(m.states)) undrawnStates.push({ spec, state: s });
  const st = state && m.states && m.states[state];
  if (st) {
    got = Object.assign({}, base, st.styles || st);
    measuredIn2 = state;
  }
  const stUm = st ? st.unmeasured : void 0;
  const um = {
    ...isJsonObject(m.unmeasured) ? m.unmeasured : {},
    ...isJsonObject(stUm) ? Object.fromEntries(Object.entries(stUm).filter((e) => typeof e[1] === "string")) : {}
  };
  const nullWhy = (keys, fallback) => {
    for (const k of keys) {
      const w = um[k];
      if (typeof w === "string" && w) return w;
    }
    return fallback;
  };
  const gapNull = (field2, keys, fallback = "reported null") => {
    cx.fieldsReportedNull++;
    gap(spec, field2, nullWhy(keys, fallback), true);
  };
  const zeroAtRest = num(base.width) && num(base.height) && base.width === 0 && base.height === 0;
  const stateWhy = state ? `the designer drew this ${spec.drawnStateOwn ? "layer" : "layer's container"} in its ${state} state (${spec.drawnStateWhy}) \u2014 measure it ${state === "hover" ? "hovered" : state} and report the values under states.${state}` : "";
  if (state && measuredIn2 === "rest" && zeroAtRest) {
    for (const { s, want } of statedShapes(spec, spec.type === "TEXT")) {
      tally(s.census, false);
      if (s.spec === "assetIdentity") cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `renders 0\xD70 at rest: ${stateWhy}` });
      else gap(spec, s.label, `renders 0\xD70 at rest: ${stateWhy}`);
    }
    placementGaps.set(String(spec.nodeId), { absent: false, why: `renders 0\xD70 at rest: ${stateWhy}` });
    return null;
  }
  const isText = spec.type === "TEXT";
  const container = isText && isContainer(got);
  const tb = got.textBox && typeof got.textBox === "object" ? got.textBox : null;
  const tagLc = typeof got.tag === "string" ? got.tag.toLowerCase() : "";
  if (isText && tagLc && (CONTAINER_TAGS.has(tagLc) || tagLc === "div") && m.textFrom === void 0) typographyOn.set(String(spec.nodeId), tagLc);
  const table = got.tag && TABLE_TAGS.has(String(got.tag).toLowerCase());
  const captured = cx.expectation.capture === true && rawMatch === "tag";
  const onLeaf = !!(CONTAINER_TYPES.has(spec.type) && got.tag && LEAF_TAGS.has(String(got.tag).toLowerCase())) && !captured && !cx.controls.has(String(spec.nodeId));
  const assetLeaf = onLeaf && spec.asset === true && (tagLc === "img" || tagLc === "svg");
  const leafWhy = assetLeaf ? `this ${spec.type} is an exported asset built as an <${String(got.tag).toLowerCase()}>: only its box is measured \u2014 the rest is drawn inside the asset file` : onLeaf ? `this ${spec.type}'s id sits on a leaf <${String(got.tag).toLowerCase()}> inside the element that implements it (a ...rest spread?) \u2014 tag and measure the container` : "";
  const rowTag = ROW_TAGS.has(tagLc);
  const inline = CONTAINER_TYPES.has(spec.type) && typeof got.display === "string" && got.display.trim() === "inline" && !captured;
  const textDiffers = isText && spec.text !== void 0 && typeof got.text === "string" && !renderedText(spec.text, spec.textCase, got.text, got.textTransform, cx.expectation.capture === true ? normText : (t) => normText(dropNoWidth(t))).same;
  const firstDelta = deltas.length;
  const letters = isText && cx.expectation.capture !== true && spec.text !== void 0 ? lettersOf(spec, designBreaks(String(spec.text)), isTextLines(got.textLines) ? got.textLines : void 0, tb) : spec, wideInk = letters === "unread";
  return { spec: letters === "unread" ? spec : letters, wideInk, looks: isText ? readLooks(cx, spec, got, state !== void 0 && measuredIn2 === "rest") : null, m, matchedBy, rawMatch, base, got, measuredIn: measuredIn2, state, st, um, gapNull, zeroAtRest, stateWhy, isText, container, tb, tagLc, table, onLeaf, assetLeaf, leafWhy, rowTag, inline, textDiffers, firstDelta };
}
var SHAPES_OF = /* @__PURE__ */ new Map();
for (const p of PROPERTIES) for (const s of p.shapes) getOrInit(SHAPES_OF, s.spec, () => []).push({ p, s });
var ABSENT = "the probe did not report this property";
var NEGATIVE = "CSS cannot make it negative";
var unreadable = (shown, as) => `could not read '${shown}' as ${as}`;
var impossible = (shown, noun, range = NEGATIVE) => `${shown} is impossible for ${noun} (${range})`;
var artefact = (claim2, hint = "") => `${claim2} \u2014 a measuring artefact${hint}; not compared`;
var ACROSS = " (children not laid out in one line, or rows read across columns?)";
var quoted = (v) => typeof v === "string" ? v : JSON.stringify(v);
var TR_PADDING_WHY = "a table row's padding lives on its cells \u2014 report the first/last cell's padding under this id";
var TEXT_DIFFERS_WHY = "the text differs from the design's, so its width (and a centred or right-aligned start) does too \u2014 compared once the copy matches";
var TEXT_BOX_WHY = "report textBox {x,w} \u2014 a Range over the text's characters; a TEXT's x/width are never read off its element's box";
var onContainer = (got) => `this TEXT node's id sits on a <${got.tag || "container"}>${Array.isArray(got.padding) && got.padding.some((v) => (cssPx(v) ?? 0) > 0) ? " with padding" : ""}, whose box is not the text's`;
function statedShapes(spec, isText) {
  const out = [];
  for (const key of CHECK_ORDER) {
    const want = spec[key];
    if (want === void 0) continue;
    const hit = SHAPES_OF.get(key)?.find(({ s }) => !(s.when === "textInk" && !(isText && spec.widthFrom === "renderBox")));
    if (hit) out.push({ ...hit, want });
  }
  return out;
}
function readShape(n, s) {
  const { got, isText, tb } = n;
  const own = got[s.measured];
  if (s.read === "textBox" && isText) {
    const val = tb ? s.spec === "x" ? tb.x : tb.w : got.textBox === null ? null : void 0;
    return { val, present: val !== void 0, nullKeys: ["textBox", s.measured] };
  }
  if (s.read === "gapVisual" && got.gapVisual !== void 0 && (got.gapVisual !== null || own == null)) return { val: got.gapVisual, present: true, nullKeys: ["gapVisual", "gap"] };
  return { val: own, present: own !== void 0, nullKeys: [s.measured] };
}
var gapped = ({ cx, n, s }, why, absent = false) => {
  cx.gap(n.spec, s.label, why, absent);
  return true;
};
var RULE = {
  // (opacity too — hover-revealed content reads 0 at rest; any layer inside a drawn state, not only the owner)
  drawnState: (a) => !!a.n.state && a.n.measuredIn === "rest" && !!a.n.spec.drawnStateOwn && gapped(a, a.n.stateWhy),
  revealed: (a) => !!a.n.state && a.n.measuredIn === "rest" && gapped(a, a.n.stateWhy),
  tableRow: (a) => a.n.tagLc === "tr" && gapped(a, TR_PADDING_WHY),
  leaf: (a) => a.n.onLeaf && !(a.n.assetLeaf && a.p.box) && gapped(a, a.n.leafWhy),
  inline: (a) => a.n.inline && !(a.n.assetLeaf && a.p.box) && gapped(a, inlineWhy(a.n.tagLc)),
  rowTag: (a) => a.n.rowTag && gapped(a, ROW_RADIUS_WHY),
  textDiffers: (a) => a.n.isText && a.s.read === "textBox" && a.n.textDiffers && gapped(a, TEXT_DIFFERS_WHY),
  textBoxAbsent: (a) => a.n.isText && a.s.read === "textBox" && a.r.val === void 0 && gapped(a, TEXT_BOX_WHY, true),
  textOnContainer: (a) => {
    const { n, s } = a;
    if (!(n.isText && n.container && !n.tb && s.read !== "textBox")) return false;
    if (n.got.textBox === null && s.spec !== "height") {
      n.gapNull(s.label, ["textBox"]);
      return true;
    }
    return gapped(a, `${onContainer(n.got)} \u2014 report textBox (a Range over the text) instead`);
  },
  boxOnContainer: (a) => a.n.container && gapped(a, `${onContainer(a.n.got)} \u2014 tag the text's own element to have its fixed box width compared`),
  textHeight: (a) => a.n.isText && !!a.n.tb && a.s.spec === "height",
  // a Range's height is the font's content area, not the line box
  tableGap: (a) => {
    const { n, s } = a;
    if (!(n.table && n.got.gapVisual == null)) return false;
    if (n.got.gapVisual === null) {
      n.gapNull(s.label, ["gapVisual"]);
      return true;
    }
    return gapped(a, `the element is a <${n.got.tag}>, which spaces rows with border-spacing, not gap \u2014 report gapVisual (the distance between consecutive rows)`);
  }
};
function admit(a, want) {
  const { cx, n, p, s, r } = a;
  const { spec, got } = n;
  const val = r.val;
  if (val === void 0) {
    if (p.optional) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: s.absentWhy ?? ABSENT });
    else if (s.absent === "unlisted") cx.absentGaps.add(`${spec.nodeId}\0${s.label}`);
    else gapped(a, s.absentWhy ?? ABSENT, true);
    return null;
  }
  if (val === null || s.parse !== "string" && Array.isArray(val) && val.includes(null)) {
    n.gapNull(s.label, r.nullKeys, s.nullWhy);
    return null;
  }
  if (s.parse === "corners" || s.parse === "sides") {
    const four = s.parse === "corners" ? radiusCorners(val) : fourSides(val);
    if (!four) {
      gapped(a, unreadable(JSON.stringify(val), s.as ?? s.label));
      return null;
    }
    if (four.some((v) => v < 0)) {
      gapped(a, artefact(impossible(JSON.stringify(val), s.noun ?? s.label)));
      return null;
    }
    return { v: val, four };
  }
  if (s.parse === "norm" && p.norm && (p.norm(val) == null || typeof val !== "string" && typeof val !== "number")) {
    gapped(a, unreadable(quoted(val), s.label));
    return null;
  }
  if (s.parse !== "px") return { v: val, four: null };
  const flexOrGrid = typeof got.display === "string" && /(^|-)(flex|grid)$/.test(got.display.trim());
  const x = val === "normal" && (s.spec === "letterSpacing" || s.spec === "gap" && flexOrGrid) ? 0 : cssPx(val);
  if (x === null) {
    const kw = val !== "normal" ? "" : s.spec === "gap" ? " (0 in flex/grid, not applicable in block layout \u2014 report display, or a number)" : " (its px value depends on the font's metrics)";
    gapped(a, unreadable(quoted(val), `a px number${kw}`));
    return null;
  }
  const box = Math.max(cssPx(got.width) ?? 0, cssPx(got.height) ?? 0);
  const visual = s.spec === "gap" && r.nullKeys[0] === "gapVisual";
  const why = s.nonNegative && x < 0 && !(s.spec === "gap" && num(want) && want < 0) ? impossible(String(r2(x)), s.label) : s.spec === "opacity" && x > 1 ? impossible(String(r2(x)), "opacity", "0 to 1") : visual && box > 0 && x > box ? `${r2(x)}px is larger than the element measured (${r2(box)}px)` : null;
  if (!why) return { v: x, four: null };
  const cssGap = visual && !n.table ? cssPx(got.gap) : null;
  if (cssGap !== null && cssGap >= 0) return { v: cssGap, four: null };
  gapped(a, artefact(why, ACROSS));
  return null;
}
function checkProperties(cx, n) {
  const evenedOut = fadesAround(cx, n);
  for (const { p, s, want } of statedShapes(n.spec, n.isText)) {
    if (p.pixels && (PIXEL_TAGS.has(n.tagLc) || n.m.fillSource === "img")) {
      cx.unverifiable.push({
        nodeId: n.spec.nodeId,
        name: n.spec.name,
        field: s.label,
        expected: want,
        why: `drawn by an <${PIXEL_TAGS.has(n.tagLc) ? n.tagLc : "img"}>: its paint is pixels, not a CSS property \u2014 the SVG's own fill cannot be read from the element's computed style`
      });
      continue;
    }
    if (p.key === "placeholderColor" && n.got.placeholderSource === "none" && n.got.placeholderColor === null) {
      cx.unverifiable.push({
        nodeId: n.spec.nodeId,
        name: n.spec.name,
        field: s.label,
        expected: want,
        why: `${n.um.placeholderColor ?? "this control never shows a placeholder"} \u2014 check the hint's colour by eye`
      });
      continue;
    }
    if (cx.outdated.has(n.spec.nodeId) && (p.typography || s.spec === "color" || s.spec === "opacity")) {
      cx.tally(s.census, n.got[s.measured] !== void 0);
      cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: s.label, expected: want, why: "the expectation was written by an older version, which has only the first part of a text in several styles \u2014 run verify-screen --expect again" });
      continue;
    }
    if (s.spec === "lineHeight" && n.looks?.letters[0] && num(n.looks.letters[0].have.lineHeight) && linesWrong(n, n.looks).get(n.looks.letters[0]) !== null) {
      cx.tally(s.census, n.got[s.measured] !== void 0);
      cx.fieldsChecked++;
      continue;
    }
    if (n.looks && (s.spec === "color" || s.spec === "fontSize" || s.spec === "fontWeight")) {
      cx.tally(s.census, n.got[s.measured] !== void 0);
      continue;
    }
    const a = { cx, n, p, s, r: readShape(n, s) };
    cx.tally(s.census, a.r.present);
    if (RULES.some((rule) => p.applies.includes(rule) && RULE[rule](a))) continue;
    const v = admit(a, want);
    if (v && s.spec === "opacity" && (evenedOut || n.looks !== null && n.looks.kind !== "own")) {
      cx.fieldsChecked++;
      continue;
    }
    if (v) COMPARE[s.compare](a, want, v);
  }
  const seen = n.spec.opacity === void 0 && n.spec.unseen !== true && !n.isText && !/^(input|select|textarea)$/.test(n.tagLc) && !(n.state && n.measuredIn === "rest") ? cssPx(n.got.opacity) : null;
  const full = n.spec.assetOpacity ?? 1;
  if (seen !== null && seen >= 0 && 1 - seen > TOLERANCE.opacity && Math.abs(full - seen) > TOLERANCE.opacity && !evenedOut) {
    cx.fieldsChecked++;
    cx.push(n.spec, "opacity", "medium", { want: full, got: seen, delta: Number(Math.abs(full - seen).toFixed(3)) }, { note: full === 1 ? "the design draws this layer fully opaque; everything in it is faded" : "the design fades this layer to another opacity", ...matchedByOf(n) });
  }
}
var near = (a, b) => Math.abs(a - b) <= TOLERANCE.opacity;
var pageFade = (by) => by.reduce((p, f) => p * f.opacity, 1);
var designFade = (cx, ids) => ids.reduce((p, id) => p * (cx.designOpacity.get(id) ?? 1), 1);
var isFades = (x) => isJsonObject(x) && (x.in === null || typeof x.in === "string") && Array.isArray(x.by) && x.by.every((f) => isJsonObject(f) && typeof f.path === "string" && typeof f.tag === "string" && num(f.opacity) && f.opacity >= 0 && f.opacity <= 1);
function designOpacities(e) {
  return new Map([...(e.nodes || []).map((s) => [s.nodeId, s.opacity ?? s.assetOpacity ?? 1]), ...wrappersOf(e).map((w) => [w.nodeId, num(w.opacity) ? w.opacity : 1])]);
}
function bareWrappers(e, measured) {
  const paints = new Map(wrappersOf(e).map((w) => [w.nodeId, w.paints === true]));
  return new Map((Array.isArray(measured.wrappers) ? measured.wrappers : []).filter((m) => m && paints.get(m.nodeId) === false && num(m.opacity) && isFades(m.fades)).map((m) => [m.nodeId, m]));
}
var isControl = (x) => isJsonObject(x) && typeof x.nodeId === "string" && typeof x.tag === "string" && (x.shows === null || typeof x.shows === "string") && Array.isArray(x.texts);
var measuredControls = (measured) => new Map((Array.isArray(measured.controls) ? measured.controls : []).filter(isControl).map((x) => [x.nodeId, x]));
function seenThrough(cx, fades, looks = null) {
  let { in: inside2, shared } = fades, by = looks ? fades.by.filter((f) => !f.inner) : fades.by;
  const passed = /* @__PURE__ */ new Set();
  for (; ; ) {
    const w = inside2 === null || passed.has(inside2) ? void 0 : cx.bareWrappers.get(inside2);
    if (!w) break;
    passed.add(w.nodeId);
    cx.holding.add(w.nodeId);
    by = [...by, ...shared || w.opacity >= 1 ? [] : [{ path: w.path, tag: w.tag, opacity: w.opacity, dt: w.nodeId }], ...w.fades.by.map((f) => ({ ...f, holds: w.nodeId }))];
    inside2 = w.fades.in;
    shared = void 0;
  }
  return { in: inside2, by: [...by], ...ifDefined("shared", shared) };
}
function designChain(cx, l) {
  const root = l.frameId ?? cx.expectation.frame?.nodeId;
  return [...l.ancestorIds ?? [], ...root !== void 0 && root !== l.nodeId ? [root] : []];
}
function judgedAround(cx, inside2) {
  const holder2 = inside2 === null ? void 0 : cx.specById.get(inside2) ?? cx.wrappers.get(inside2);
  return holder2 ? [holder2.nodeId, ...designChain(cx, holder2)] : [];
}
var fadedIds = (cx, ids, judged) => ids.filter((id) => !judged.includes(id) && (cx.designOpacity.get(id) ?? 1) !== 1);
function asDrawn(cx, id, state) {
  const m = cx.byId.get(id), l = cx.specById.get(id), want = cx.designOpacity.get(id) ?? 1;
  if (!m || !l) return true;
  const st = (state === "rest" ? void 0 : m.states?.[state]) ?? m, s = isJsonObject(st.styles) ? st.styles : st, at = cssPx(s.opacity);
  if (at === null || near(at, want)) return at !== null;
  if (!isFades(s.fades)) return false;
  const { in: inside2, by } = seenThrough(cx, s.fades);
  return near(at * pageFade(by), want * designFade(cx, fadedIds(cx, designChain(cx, l), judgedAround(cx, inside2))));
}
function surroundings(cx, l, read2, own, state = "rest", looks = null) {
  const { in: inside2, by } = seenThrough(cx, read2, looks), chain = designChain(cx, l);
  for (const id of [l.nodeId, ...chain]) cx.fadeRead.add(id);
  const judged = judgedAround(cx, inside2), ids = fadedIds(cx, chain, judged);
  for (const id of judged.filter((x) => !chain.includes(x) && x !== l.nodeId)) {
    const opacity = cx.designOpacity.get(id) ?? 1;
    if (opacity < 1 && asDrawn(cx, id, state)) by.push({ path: `layer ${id}`, tag: "", opacity, astray: id });
  }
  const want = designFade(cx, ids), got = pageFade(by);
  if (!near(want, got) && own && near(want * own.want, got * own.got)) return true;
  if (ids.length || by.length) cx.faded.push({ of: l, by, ids, chain });
  return false;
}
function fadesAround(cx, n) {
  const { spec, got } = n;
  if (cx.expectation.wrappers === void 0 || spec.unseen || cx.outdated.has(spec.nodeId)) return false;
  if (n.state && isFades(n.base.fades)) seenThrough(cx, n.base.fades);
  if (!isFades(got.fades) || n.state && n.measuredIn === "rest") return false;
  const control = /^(input|select|textarea)$/.test(n.tagLc), at = cssPx(got.opacity), want = spec.opacity ?? spec.assetOpacity ?? 1;
  if (got.fades.shared && !cx.bareWrappers.has(got.fades.in ?? "")) {
    surroundings(cx, spec, got.fades, null, n.measuredIn, n.looks);
    return want === 1 && !(control && cx.specById.get(got.fades.in ?? "")?.opacity === void 0);
  }
  const evened = surroundings(cx, spec, got.fades, at === null || at < 0 || control && spec.opacity === void 0 ? null : n.looks?.even ?? { want, got: at }, n.measuredIn, n.looks);
  if (evened && n.looks?.even) n.looks.kind = "right";
  return evened;
}
function fadedRows(cx) {
  const { wrappers } = cx;
  const finding = (of, field2, want, got, note) => {
    cx.fieldsChecked++;
    const r3 = (v) => Number(v.toFixed(3));
    cx.push(of, field2, "medium", { want: r3(want), got: r3(got), delta: r3(Math.abs(want - got)) }, { note });
  };
  for (const m of Array.isArray(cx.measured.wrappers) ? [...cx.measured.wrappers].reverse() : []) {
    const w = m && wrappers.get(m.nodeId);
    if (!w || cx.hiddenSet.has(m.nodeId) || cx.holding.has(m.nodeId) || !num(m.opacity) || !isFades(m.fades)) continue;
    const want = w.opacity ?? 1, own = /^(input|select|textarea)$/.test(m.tag) ? null : { want, got: m.opacity };
    if (surroundings(cx, w, m.fades, own) || !own) continue;
    cx.fadeRead.add(w.nodeId);
    if (near(want, m.opacity)) cx.fieldsChecked++;
    else finding(w, "opacity", want, m.opacity, want === 1 ? "the design draws this layer fully opaque; everything in it is faded" : "it fades everything in it");
  }
  const told = { by: /* @__PURE__ */ new Set(), ids: /* @__PURE__ */ new Set() }, asDesigned = (s) => near(designFade(cx, s.ids), pageFade(s.by));
  const designed = (f) => cx.designOpacity.get(f.dt ?? "") ?? 1;
  const faded = cx.faded.map((s) => {
    const all = s.by.filter((f) => f.dt !== void 0 && s.ids.includes(f.dt)), own = asDesigned(s) ? all.filter((f) => near(f.opacity, designed(f))) : all;
    for (const f of own) if (!near(f.opacity, designed(f)) && !told.by.has(f.path)) {
      told.by.add(f.path);
      finding(wrappers.get(f.dt ?? "") ?? s.of, "opacity", designed(f), f.opacity, `what is in this layer is not as see-through as designed \u2014 on the page <${f.tag}> (${f.path})`);
    }
    return own.length ? { ...s, by: s.by.filter((f) => !own.includes(f)), ids: s.ids.filter((id) => !own.some((f) => f.dt === id)) } : s;
  });
  const right = faded.filter(asDesigned);
  for (const s of faded.filter((x) => !asDesigned(x)).sort((a, b) => a.by.length + a.ids.length - b.by.length - b.ids.length)) {
    let { by, ids } = s;
    for (const r of right) if (r.by.every((f) => by.some((x) => x.path === f.path)) && r.ids.every((id) => ids.includes(id))) {
      by = by.filter((f) => !r.by.some((x) => x.path === f.path));
      ids = ids.filter((id) => !r.ids.includes(id));
    }
    by = by.filter((f) => !told.by.has(f.path));
    ids = ids.filter((id) => !told.ids.has(id));
    const want = designFade(cx, ids), got = pageFade(by);
    if (near(want, got)) {
      if (by.length || ids.length) right.push({ ...s, by, ids });
      continue;
    }
    for (const f of by) told.by.add(f.path);
    for (const id of ids) told.ids.add(id);
    const around = (id) => id !== void 0 && s.chain.includes(id) ? wrappers.get(id) : void 0;
    const layer = [...by.map((f) => f.dt), ...ids].map(around).find((w) => w !== void 0);
    const of = layer ?? around(by[0]?.holds) ?? s.of;
    const inIt = faded.filter((o) => o !== s && !asDesigned(o) && (by.length ? o.by.some((f) => by.some((x) => x.path === f.path)) : o.ids.some((id) => ids.includes(id)))).length;
    const more = inIt ? ` (and ${inIt} more)` : "", nameOf = (id) => `${(cx.specById.get(id) ?? wrappers.get(id))?.name ?? id} (${id})`;
    const page = by.map((f) => f.astray !== void 0 ? `it sits in ${nameOf(f.astray)} at opacity ${f.opacity}, which the design does not have around it` : `<${f.tag}> at opacity ${f.opacity} (${f.path})`).join(", ");
    const design = ids.map((id) => `${nameOf(id)} at ${cx.designOpacity.get(id) ?? 1}`).join(", ");
    finding(
      of,
      layer ? "opacity" : "opacity (inherited)",
      want,
      got,
      `${layer ? `what is in this layer is not as see-through as designed: '${s.of.name}'${more}` : `not this layer's own opacity: it${more} is faded by what is around it`} \u2014 on the page ${page || "nothing around it is see-through"}; in the design ${design || "nothing is"}`
    );
  }
}
var INK_SAME = 0.5;
var matchedByOf = (n) => ifDefined("matchedBy", n.matchedBy !== "id" ? n.matchedBy || void 0 : void 0);
function sharedLine(cx, n, i, want, have, tol) {
  const across = isSharedEdges(n.got.sharedEdges) ? n.got.sharedEdges[i] ?? [] : [];
  if (!across.length) return null;
  const ownRight = Math.abs(drawnStroke(want, false).want - have) <= tol;
  const stylesOf = (other) => {
    const m = other ? cx.byId.get(String(other.nodeId)) : void 0;
    return m ? m.styles || m : void 0;
  };
  const reports = (other) => {
    const s = other?.borderWidths && other.drawnState === void 0 && n.measuredIn === "rest" ? stylesOf(other) : void 0;
    return !!s && !isRing(s) && Array.isArray(s.borderWidths) && isSharedEdges(s.sharedEdges);
  };
  let unknown = false;
  const partOf = (p, other, line) => {
    if (p.table && p.dt === null) return (n.spec.ancestorIds ?? []).map((id) => cx.specById.get(id)).map((s2) => s2?.borderWidths?.[p.side] ?? s2?.borderWidth ?? 0).find((w) => w > 0 && Math.abs(drawnStroke(w, false).want - line) <= tol) ?? 0;
    const near2 = p.dt ?? (p.side === i ? n.spec : other)?.ancestorIds?.[0];
    const s = near2 === void 0 ? void 0 : cx.specById.get(near2);
    return isRing(stylesOf(s) ?? {}) ? 0 : s?.borderWidths?.[p.side] ?? s?.borderWidth ?? 0;
  };
  for (const { dt, line, outer, by, row } of across) {
    if (line === null) {
      unknown = true;
      continue;
    }
    const other = dt === null ? void 0 : cx.specById.get(dt);
    const theirs = isRing(stylesOf(other) ?? {}) ? 0 : other?.borderWidths?.[(i + 2) % 4] ?? other?.borderWidth ?? 0;
    const designed = drawnStroke(Math.max(want, theirs, ...(by ?? []).map((p) => partOf(p, other, line))), false).want;
    if (Math.abs(designed - line) <= tol) continue;
    if (want === 0 && (by ?? []).some((p) => p.table && p.dt === null)) {
      unknown = true;
      continue;
    }
    if (ownRight && line < designed && Math.max(want, theirs) < designed && (by ?? []).some((p) => p.dt !== null && partOf(p, other, line) > Math.max(want, theirs) && (p.table ? cx.byId.has(p.dt) : reports(cx.specById.get(p.dt))))) continue;
    if (!row && ownRight && line >= have && reports(other)) continue;
    if (!other && !outer && want === 0 && (!row || (by ?? []).every((p) => p.side !== i || p.dt !== null))) {
      unknown = true;
      continue;
    }
    return { want: designed, got: line };
  }
  return unknown ? "unknown" : "ok";
}
var spannedLine = (cx, n, i, want, tol) => cx.expectation.capture === true && n.tagLc === "tr" && isSharedEdges(n.got.sharedEdges) && (n.got.sharedEdges[i] ?? []).some((e) => e.line !== null && Math.abs(e.line - want) <= tol) && (n.got.sharedEdges[i] ?? []).some((e) => e.line === 0);
function fontAsDrawn(cx, n, s, want) {
  if (notDrawn(cx, n, s.label, s.label, want, n.got.fontDrawn)) cx.fieldsChecked--;
}
function partFonts(cx, n) {
  const parts = n.got.partFonts;
  if (cx.expectation.capture === true || !Array.isArray(parts)) return;
  for (const p of parts) if (isJsonObject(p) && typeof p.want === "string") {
    const text = n.spec.runs?.find((r) => normFamily(r.family) === normFamily(p.want))?.text.trim().slice(0, 40) ?? "";
    notDrawn(cx, n, "font-family", `font-family of '${text}'`, p.want, p.drawn);
  }
}
function notDrawn(cx, n, label, field2, want, fd) {
  if (!isJsonObject(fd) || typeof fd.family !== "string") return false;
  if (fd.why === "failed") {
    cx.push(n.spec, field2, "medium", { want, got: fd.family, delta: null }, { note: "the CSS names the designed font first, but its @font-face file did not load, so the text is drawn with another", ...matchedByOf(n) });
    return false;
  }
  if (fd.why !== "loading" && fd.why !== "missing") return false;
  const fine = fd.fine === "signs" || fd.fine === "system" ? fd.fine : void 0, key = `${normFamily(want)}\0${fine ?? fd.why}`, row = cx.fontsNotDrawn.get(key), drawn = fd.family.split(", ");
  if (row) {
    row.more++;
    for (const f of drawn) row.drawn.add(f);
  } else cx.fontsNotDrawn.set(key, { spec: n.spec, label, want, drawn: new Set(drawn), why: fd.why, ...ifDefined("fine", fine), more: 0 });
  return true;
}
function fontMakes(n, across, want, have, signs = false) {
  const { spec, got, tb } = n, lines = isTextLines(got.textLines) ? got.textLines : void 0;
  if (across !== null) {
    const inked = spec.positionFrom === "renderBox", wide = inked ? spec.widthFrom === "renderBox" ? spec.width : spec.inkWidth : spec.widthFrom ? void 0 : spec.width;
    const at = inked && tb?.ink ? tb.ink : { x: have, w: tb?.w };
    const ends = [...num(wide) ? [{ x: want + wide * across, by: at }] : [], ...num(spec.lineRoom) && num(spec.lineRoomX) ? [{ x: spec.lineRoomX + spec.lineRoom * across, by: { x: have, w: tb?.w } }] : []];
    const near2 = (signs ? TOLERANCE.position / 2 : TOLERANCE.position) + (inked ? 0.05 * (spec.fontSize ?? 16) : 0), after = [0, num(tb?.after) ? tb.after * across : 0];
    return ends.some(({ x, by }) => {
      if (num(by.w)) {
        const off2 = by.x + by.w * across - x;
        return after.some((more) => Math.abs(off2 + more) <= near2);
      }
      const w = (x - by.x) / across;
      return w > 0 && !(num(wide) && (w > 3 * wide || wide > 3 * w)) && !(num(spec.lineRoom) && w > spec.lineRoom - near2);
    });
  }
  if (isWordGaps(got.wordGaps) && got.wordGaps.length || got.wordSpacing !== void 0 && cssPx(got.wordSpacing) !== 0) return false;
  const spaced = (n.looks?.letters ?? []).filter((l) => l.have.letterSpacing !== void 0).map((l) => [l.want.letterSpacing ?? spec.letterSpacing ?? 0, l.have.letterSpacing ?? 0]), own = cssPx(got.letterSpacing);
  if ((spaced.length ? spaced : [[spec.letterSpacing ?? 0, own ?? 0]]).some(([a, b]) => Math.abs(a - b) > TOLERANCE.letterSpacing) || !spec.runs && tb?.several && !signs) return false;
  const breaks = (t) => t.trim().split("\n").length;
  if (typeof got.text === "string" && breaks(got.text) !== breaks(designBreaks(String(spec.text)))) return false;
  const room = spec.lineRoom ?? (spec.widthFrom ? void 0 : spec.width), wraps = lines?.last?.some((x) => x !== null) === true;
  if (num(room) && wraps && num(lines?.wrapIn) && lines.wrapIn < room - TOLERANCE.textInk) return false;
  if (num(room) && spec.lineRoom !== void 0 && (wraps || spec.linesWrap) && have > room + TOLERANCE.textInk) return false;
  return have <= 3 * want && want <= 3 * have;
}
function signsMake(n, across, want, have, tol) {
  const by = n.got.otherFont, w = n.tb?.w;
  if (!isOtherFont(by) || !num(w) || Math.abs(w - by.as) > SIGNS_SAME) return false;
  const wide = across === null ? want : by.as + (have - want) / across, off2 = tol / (across ?? 1);
  return wide >= by.from - off2 && wide <= by.to + off2 && fontMakes(n, across, want, have, true);
}
var SIGNS_SAME = 0.5;
var isOtherFont = (x) => isJsonObject(x) && typeof x.family === "string" && [x.signs, x.as, x.from, x.to].every(num);
function fontsNotDrawnRows(cx) {
  for (const f of cx.fontsNotDrawn.values()) cx.unverifiable.push({
    nodeId: f.spec.nodeId,
    name: f.spec.name,
    field: f.label,
    expected: f.want,
    why: `the CSS names it first, but this text${f.more ? ` and ${f.more} more` : ""} ${f.more ? "are" : "is"} drawn with ${[...f.drawn].join(", ")}: ${f.why === "loading" ? "the web font was still loading when measured \u2014 measure again" : f.fine === "signs" ? "the machine that measured has that font, which does not hold these characters or goes by another name there \u2014 compare them by eye" : f.fine === "system" ? "the system's own cut of that font, which can be another version of it" : "the page declares no @font-face for it (did its font stylesheet load?) and the machine that measured has no such font \u2014 load the font, or check on one that has it"}`
  });
}
var COMPARE = {
  /** one value against one (the stroke and radius as CSS draws them, a background through its painter) */
  field: ({ cx, n, p, s }, want0, { v, four }) => {
    const { spec, got, base, st, measuredIn: measuredIn2 } = n;
    cx.fieldsChecked++;
    let want = want0, have = v;
    let strokeNote;
    if (s.spec === "borderWidth" && typeof want0 === "number") {
      const ring = isRing(got);
      ({ want, note: strokeNote } = drawnStroke(want0, ring));
      if (ring && got.strokeAlign && spec.strokeAlign && spec.strokeAlign !== "center" && got.strokeAlign !== spec.strokeAlign)
        strokeNote = `read from a ${got.strokeFrom} ring ${got.strokeAlign === "center" ? "centred on the edge of" : got.strokeAlign} the box; the design's stroke is ${spec.strokeAlign}`;
    }
    if (s.spec === "borderRadius" && four) {
      if (typeof want === "number") want = designRadius(spec, want);
      const target = Number(want);
      have = four.map((r) => builtRadius(spec, got, r)).reduce((acc, r) => Math.abs(r - target) > Math.abs(acc - target) ? r : acc, builtRadius(spec, got, four[0]));
    }
    let paintNote;
    if (s.spec === "backgroundColor" && normColor(have) === "transparent" && normColor(want) !== "transparent") {
      const stBag = st ? st.styles || st : void 0;
      const pb = isJsonObject(stBag) && stBag.backgroundColor !== void 0 ? stBag.paintedBy : base.paintedBy;
      if (isPaintedBy(pb)) {
        have = pb.backgroundColor;
        paintNote = pb.via === "child" ? `background painted by its same-box child <${pb.tag}> \u2014 the element itself is transparent` : `background painted by its <${pb.tag}>${pb.depth > 1 ? ` (${pb.depth} levels up)` : ""} \u2014 the element itself is transparent`;
        cx.paintedVia.push({ nodeId: spec.nodeId, how: `${pb.via === "child" ? "child" : "ancestor"} <${pb.tag}>` });
      }
    }
    let bad = compareField(p, s, want, have);
    if (bad && (s.spec === "backgroundColor" || s.spec === "fill") && spec.paintUnder !== void 0 && normColor(have) === normColor(spec.paintUnder) && got.layersOver !== false) bad = null;
    const ink = n.isText ? n.tb?.ink : void 0, axisInk = s.spec === "x" && spec.positionFrom === "renderBox" ? ink?.x : s.spec === "width" && spec.widthFrom === "renderBox" ? ink?.w : void 0;
    if (bad && num(axisInk) && num(want) && num(have) && want >= Math.min(have, axisInk) - (s.tol ?? 0) && want <= Math.max(have, axisInk) + (s.tol ?? 0)) bad = null;
    const inkRight = (shift) => s.spec === "width" && n.isText && num(spec.inkWidth) && num(have) && (spec.inkLined === true || num(ink?.w)) && Math.abs(spec.inkWidth - (spec.inkLined === true ? have : ink?.w ?? 0) - shift) <= INK_SAME;
    if (bad && inkRight(0)) bad = null;
    const across = s.spec === "width" ? 1 : spec.align === "center" ? 0.5 : spec.align === "right" ? 1 : 0, spaced = s.spec === "x" && num(n.tb?.after) ? n.tb.after * across : 0;
    if (bad && spaced && cx.expectation.capture !== true && num(want) && num(have) && want >= Math.min(have, num(axisInk) ? axisInk : have) + spaced - (s.tol ?? 0) && want <= Math.max(have, num(axisInk) ? axisInk : have) + spaced + (s.tol ?? 0)) bad = null;
    if (bad && n.isText && s.read === "textBox" && (s.spec === "x" || s.spec === "width") && isTextLines(got.textLines) && boxHolds(spec, designBreaks(String(spec.text)), fitBlocks(designBreaks(String(spec.text)), got.textLines, "").lines, { x: got.x, w: got.width, letters: n.tb?.w }, TOLERANCE.position, s.spec)) bad = null;
    if (bad && n.isText && s.read === "textBox" && cx.expectation.capture !== true && num(want) && num(have)) {
      const fd = got.fontDrawn, more = num(n.tb?.exact) && num(n.tb.w) ? n.tb.exact - n.tb.w : 0;
      const byOwn = have + (s.spec === "width" ? more : -more * across), inkBy = num(axisInk) ? axisInk + byOwn - have : byOwn;
      const why = across && isJsonObject(fd) && (fd.why === "missing" || fd.why === "loading") && fontMakes(n, s.spec === "x" ? across : null, want, have) ? `the text is drawn with ${String(fd.family)}, as ${fd.why === "loading" ? "the web font was still loading when measured" : fd.fine === "signs" ? "the font the CSS names does not hold these characters, or goes by another name there" : fd.fine === "system" ? "the system's own cut of the font the CSS names" : "the machine that measured has not the font the CSS names"}` : across && isOtherFont(got.otherFont) && signsMake(n, s.spec === "x" ? across : null, want, have, s.tol ?? 0) ? `the text's font does not hold ${got.otherFont.signs === 1 ? "a sign" : "signs"} in it, drawn with ${got.otherFont.family} here and with a font of its own machine in Figma, which can be as much wider or narrower (the rest of the text is as wide as designed)` : across && more !== 0 && (want >= Math.min(byOwn, inkBy) - (s.tol ?? 0) && want <= Math.max(byOwn, inkBy) + (s.tol ?? 0) || inkRight(more)) ? `this browser draws the letters whole pixels wide (the machine's font hinting), and with their own widths it would be about ${r2(byOwn)}px` : s.spec === "width" && spec.inkWidth !== void 0 && (spec.inkWidth === null || !(spec.inkLined === true || num(ink?.w))) && want - have > 0 && want - have <= 2 * TOLERANCE.size ? `the design's box hugs the words in whole pixels and can be one wider than they need, and ${spec.inkWidth === null ? "the export does not say how wide their ink is" : "the page's ink was not measured"}` : void 0;
      if (why !== void 0) {
        cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${r2(have)}px: ${why} \u2014 check it by eye` });
        cx.fieldsChecked--;
        return;
      }
    }
    if (bad && (spec.blankLine || n.wideInk) && n.isText && num(have) && num(want) && (s.spec === "width" ? have < want : s.spec === "x" && have > want && !(num(n.tb?.w) && num(spec.width) && have + n.tb.w > want + spec.width + (s.tol ?? 0)) && (spec.align !== "left" || !/(^|\n)\S/.test(String(spec.text))))) {
      const ink2 = (s.spec === "x" ? spec.positionFrom : spec.widthFrom) === "renderBox";
      if (ink2 ? n.wideInk : spec.blankLine) {
        cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${String(have)}px: ${ink2 ? "the design's ink can hold wide spaces beside its letters, and how wide those are in it is not known" : "the design has a line of only spaces, and the export gives the width of its box with that line, not of its letters"} \u2014 check it by eye` });
        cx.fieldsChecked--;
        return;
      }
    }
    if (bad && spec.list && n.isText && s.read === "textBox" && (s.spec === "x" || s.spec === "width") && num(want)) {
      const ink2 = s.spec === "x" ? spec.positionFrom === "renderBox" : spec.widthFrom === "renderBox", box = s.spec === "x" ? got.x : got.width;
      if (ink2) {
        cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${String(have)}px from its letters: the design's is of the list with its markers, which the probe does not measure \u2014 check it by eye` });
        cx.fieldsChecked--;
        return;
      }
      if (num(box) && Math.abs(box - want) <= (s.tol ?? 0)) bad = null;
    }
    const loose = n.isText && s.read === "textBox" ? n.tb?.slack : void 0, by = s.spec === "x" ? loose?.x : loose?.w;
    if (loose && num(by) && num(want) && num(have) && Math.abs(want - have) <= by + (s.tol ?? 0)) {
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `${loose.why} (worked out as about ${r2(have)}px, up to ${r2(by)}px off) \u2014 check it by eye` });
      cx.fieldsChecked--;
      return;
    }
    const signs = bad && n.isText && s.read === "textBox" && cx.expectation.capture === true ? (String(spec.text ?? "").match(/\p{Extended_Pictographic}|\p{So}|\p{Sm}/gu) ?? []).length : 0;
    if (signs && num(want) && num(have) && Math.abs(want - have) <= signs * 0.7 * (spec.fontSize ?? 16) + (s.tol ?? 0)) {
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why: `measured ${r2(have)}px: the ${signs} sign(s) in it are drawn with another font in Figma than in the browser \u2014 check it by eye` });
      cx.fieldsChecked--;
      return;
    }
    if (!bad) {
      if (s.spec === "fontFamily") fontAsDrawn(cx, n, s, want);
      return;
    }
    const axis = s.spec === "width" ? "w" : s.spec === "height" ? "h" : null;
    let layoutNote;
    if (axis && spec.strokesInLayout && spec.sizing?.[axis] === "hug" && isRing(got) && typeof bad.want === "number" && typeof bad.got === "number") {
      const [t = 0, r = 0, b = 0, l = 0] = spec.borderWidths ?? [];
      const strokes = spec.borderWidths ? axis === "w" ? l + r : t + b : 2 * (spec.borderWidth ?? 0);
      const short2 = bad.want - bad.got;
      if (strokes > 0 && short2 > 0 && Math.abs(short2 - strokes) <= TOLERANCE.textInk) layoutNote = STROKE_LAYOUT_NOTE;
    }
    const over = axis ? spec.nominalOverflow?.[axis] : void 0;
    const overNote = over ? `the design's content overflows its fixed box; ${s.spec}:${over.nominal} with visible overflow reproduces it (the design shows ${over.content}px)` : void 0;
    const inside2 = s.spec === "width" && n.isText ? n.tb?.room : void 0, roomNote = num(inside2) ? `the page gives words inside this text ${inside2}px of padding, border or margin of their own, which a text in Figma has only as spacing of the letters beside them` : void 0;
    const oneStep = p.colour === true && oneStepColour(bad.want, bad.got);
    cx.push(spec, s.label, oneStep ? "low" : p.high ? "high" : "medium", bad, {
      ...ifDefined("unit", p.unit),
      ...ifDefined("token", tokenFor(spec, s.spec)),
      ...measuredIn2 !== "rest" ? { measuredIn: measuredIn2 } : {},
      ...matchedByOf(n),
      ...s.spec === "borderRadius" && spec.borderRadius !== want ? { note: `design radius ${spec.borderRadius} on a ${spec.width}\xD7${spec.height} box draws ${String(want)}` } : {},
      ...over ? { cause: "nominal-overflow" } : {},
      ...ifDefined("note", [oneStep ? ONE_STEP_NOTE : void 0, strokeNote, paintNote, layoutNote, s.spec === "lineHeight" ? cx.lineBoxWhyOf.get(spec.nodeId) : void 0, overNote, roomNote].filter((x) => x !== void 0).join("; ") || void 0)
    });
  },
  /** a fixed-width TEXT's box in a parent that hugs its width (spec.boxWidth): the box sizes the parent, so the width of the
   *  text's own element is compared — never a container's (a padded element, a <td>, a <button>), whose box is not the text's */
  textBox: (a, want, { v }) => {
    const { cx, n, s } = a;
    cx.fieldsChecked++;
    const have = Number(v), d = Math.abs(have - Number(want));
    if (d > (s.tol ?? 0)) cx.push(n.spec, s.label, "medium", { want, got: have, delta: Number(d.toFixed(3)) }, { unit: "px", ...matchedByOf(n) });
  },
  /** a per-corner radius (unequal corners), corner by corner — as each corner can draw */
  corners: ({ cx, n, s }, _want, { four }) => {
    const { spec, got } = n;
    const rc = spec.radiusCorners;
    if (!rc || !four) return;
    ["tl", "tr", "br", "bl"].forEach((k, i) => {
      cx.fieldsChecked++;
      const want = designRadius(spec, rc[k]), have = builtRadius(spec, got, four[i] ?? 0);
      const d = Math.abs(want - have);
      if (d > (s.tol ?? 0)) cx.push(spec, `${s.label} (${s.parts?.[i] ?? k})`, "medium", { want, got: have, delta: Number(d.toFixed(3)) }, { unit: "px", ...ifDefined("token", tokenFor(spec, "radius." + k)) });
    });
  },
  /** per-side border widths (a divider with only a bottom stroke), side by side — as CSS draws them */
  sides: ({ cx, n, s }, _want, { four }) => {
    const { spec, got } = n;
    const ws = spec.borderWidths;
    if (!ws || !four) return;
    const ring = isRing(got);
    PAD_SIDES.forEach((side, i) => {
      cx.fieldsChecked++;
      const { want, note } = drawnStroke(ws[i] ?? 0, ring), h = four[i] ?? 0;
      const d = Math.abs(want - h);
      const shared = ring ? null : sharedLine(cx, n, i, ws[i] ?? 0, h, s.tol ?? 0);
      if (shared === "ok" || shared !== null && spannedLine(cx, n, i, want, s.tol ?? 0) || shared === null && d <= (s.tol ?? 0)) return;
      if (shared === "unknown") {
        cx.unverifiable.push({
          nodeId: spec.nodeId,
          name: spec.name,
          field: `${s.label} (${side})`,
          expected: want,
          why: "a collapsed table draws one line between this cell and its neighbour, and whose it is cannot be told (the neighbour is no node of this design, the table is not a plain one, or a column has a border): check it by eye"
        });
        return;
      }
      if (shared) {
        const off2 = Number(Math.abs(shared.want - shared.got).toFixed(3));
        cx.push(spec, `${s.label} (${side})`, "medium", { want: shared.want, got: shared.got, delta: off2 }, { unit: "px", note: n.tagLc === "tr" ? "the line the table shows on this edge of the row (a row's own border is drawn only in a collapsed table)" : "the one line a collapsed table shows on this edge of the cell" });
        return;
      }
      cx.push(spec, `${s.label} (${side})`, "medium", { want, got: h, delta: Number(d.toFixed(3)) }, { unit: "px", ...note ? { note } : {} });
    });
  },
  /** padding, side by side (a side the design cannot show is skipped) */
  padding: ({ cx, n }, _want, { four }) => {
    const { spec, got } = n;
    if (!four) return;
    cx.fieldsChecked++;
    const bad = comparePadding(spec.padding, four, spec.paddingSkip);
    const allZero = four.every((v) => v === 0);
    const skipNote = spec.paddingSkip && spec.paddingSkip.length ? `${spec.paddingSkip.join("/")} not compared (the design cannot show that padding \u2014 see notComparable)` : void 0;
    const zeroNote = allZero && !got.tag ? "measured 0 on every side \u2014 if this id sits on a <tr> or a wrapper, the padding lives on its cells/child: report `tag` and measure the element that carries it" : void 0;
    const padNote = [zeroNote, skipNote].filter((x) => !!x).join("; ");
    if (bad) cx.push(spec, "padding", "medium", bad, { unit: "px", ...ifDefined("token", tokenFor(spec, "padding")), ...padNote ? { note: padNote } : {} });
  },
  /** an input placeholder's text */
  placeholder: ({ cx, n }, want, { v }) => {
    cx.fieldsChecked++;
    compareWordSpacing(cx, n);
    if (!renderedText(String(want), n.spec.textCase, String(v), void 0, nbspTrim).same) cx.push(n.spec, "placeholder text", "high", { want, got: v, delta: null });
  },
  /** the copy, as rendered (text case / text-transform), and a non-breaking space in it */
  copy: ({ cx, n }) => compareCopy(cx, n),
  /** which exported file the node draws, by content: only evidence of ANOTHER exported file is a delta */
  asset: ({ cx, n, s }, want, { v }) => {
    const { spec } = n;
    if (!spec.assetIdentity) return;
    const { files, ids } = spec.assetIdentity;
    const got = isJsonObject(v) ? v : {};
    const unverified = (why) => {
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: s.label, expected: want, why });
    };
    if (n.state && n.measuredIn === "rest") {
      unverified(n.stateWhy);
      return;
    }
    const src = typeof got.src === "string" ? ` (${got.src})` : "";
    if (typeof got.id !== "string") {
      unverified(typeof got.why === "string" ? `${got.why}${src}` : "the measured value names no identity");
      return;
    }
    const other = cx.expectation.assetIds?.[got.id];
    const right = ids.includes(got.id);
    if (!right && other === void 0) {
      unverified(`the rendered content${src} matches no exported file \u2014 re-encoded, optimised or from elsewhere: check it by eye`);
      return;
    }
    const slight = !right && num(got.turnedBy) && got.turnedBy < SMALL_TURN && spec.assetIdentity.turned !== true;
    if (got.turned === true && !slight) {
      unverified(right ? `draws the right file${src}, but a CSS rotation or flip turns it, so it may not look as designed: check it by eye against the design` : `draws ${other}${src} with a CSS rotation or flip, which can make it the same picture: check it by eye`);
      return;
    }
    cx.fieldsChecked++;
    if (right || other === void 0) {
      cx.assetsVerified++;
      return;
    }
    cx.assetsWrong++;
    cx.push(spec, s.label, "high", { want: files[0] ?? null, got: other, delta: null }, { ...src || slight ? { note: [src && `rendered from${src}`, slight && `turned ${String(got.turnedBy)}\xB0 by CSS, too little to make it the designed picture`].filter(Boolean).join("; ") } : {}, ...matchedByOf(n) });
  }
};
function textEnds(cx, n, designText) {
  const { spec, got, tb } = n, fitted = isTextLines(got.textLines) ? fitBlocks(designText, got.textLines, String(got.text)) : null, lines = fitted?.lines, have = fitted?.text ?? String(got.text);
  if (cx.expectation.capture !== true && lines?.unread) return { want: designText, have, rows: () => {
    cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line starts", expected: null, why: "the text is longer than the probe reads line by line \u2014 check by eye the spaces and empty lines at its ends, and where each line starts" });
  } };
  if (cx.expectation.capture === true || !lines || n.base.text !== got.text || normText(lines.shown) !== normText(have)) return { want: designText, have, rows: () => void 0 };
  const D = splitEnds(designText), P = splitEnds(lines.shown), tol = TOLERANCE.position, ink = num(tb?.ink?.x) && num(tb?.x) ? tb.ink.x - tb.x : 0;
  const one = !D.body.includes("\n") && lines.at === void 0, judged = one ? { kind: "same" } : judgeLines(spec, D, lines, tol);
  const starts = lines.wraps !== void 0 || lines.last !== void 0 || judged?.kind === "off" || judged?.kind === "unknown" && judged.moot ? true : sharedPlace(spec, D.body, lines, ink, tol);
  const xTells = starts === true || num(tb?.x) && num(lines.x) && spec.x !== void 0 && Math.abs(tb.x - lines.x) <= tol && !/^\s/.test(D.body);
  let said = false;
  if (judged === null || !one && !xTells) return { want: designText, have, shownAll: lines.shown, rows: (told) => {
    if (judged !== null && !told) endRows();
  } };
  const page = splitEnds(have).body;
  function spaceRow(note) {
    if (!said) cx.push(spec, "text", "low", { want: designText, got: lines === void 0 ? null : got.textLines?.shown ?? null, delta: null }, { note: `differs only in whitespace: ${note}` });
    said = true;
  }
  function endRows() {
    const n1 = (k) => `${k || "no"} empty line${k === 1 ? "" : "s"}`, out = [];
    const near2 = (x, y, tolerance = tol) => num(x) && num(y) && Math.abs(x - y) <= tolerance;
    const { above, below } = got.textLines ?? {}, over = above ? above.inner + (num(spec.gapAbove) && num(above.gap) ? above.gap - spec.gapAbove : above.margin) : void 0;
    const loose = got.textLines?.mixed ? 2 * tol : tol, height = num(got.height) ? got.height : void 0;
    const inPlace = near2(spec.firstLineTop, got.textLines?.top, loose) || above !== void 0 && (near2(spec.firstLineIn, above.inner, loose) || near2(spec.firstLineIn, over, loose));
    const byEye = (which) => {
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "text (empty lines)", expected: null, why: `the design ${which} with empty lines the build has not, and the export does not say how high they are \u2014 check by eye that the build leaves as much room` });
    };
    if (D.before !== P.before && !inPlace) {
      if (D.before > P.before && spec.firstLineIn === void 0 && num(over) && over > tol) byEye("starts");
      else out.push(`the design starts with ${n1(D.before)} and the build with ${n1(P.before)}, so its words are higher or lower unless a padding or margin makes up for it`);
    }
    if (D.after !== P.after && spec.linesHeight === null) {
      if (spec.firstLineIn !== void 0 && D.before === P.before && !inPlace) out.push(`the design ends with ${n1(D.after)} and the build with ${n1(P.after)}, which raise the words of a box of this height`);
    } else if (D.after !== P.after) {
      const under = below === void 0 ? 0 : num(spec.gapBelow) && num(below.gap) ? below.gap - spec.gapBelow : below.margin, on = D.before !== P.before && above !== void 0 && num(over) ? over - above.inner : 0;
      if (height === void 0 || ![0, under].some((x) => [0, on].some((y) => near2(spec.linesHeight ?? void 0, height + x + y, TOLERANCE.size)))) out.push(`the design ends with ${n1(D.after)} and the build with ${n1(P.after)} (a browser draws none for the last line break), so its box is higher or lower unless a padding or margin makes up for it`);
    }
    if (out.length) spaceRow(out.join("; "));
    return out.length > 0;
  }
  return { want: bareLines(D.body), have: bareLines(page), shown: bareLines(P.body), shownAll: lines.shown, rows: (told) => {
    said = told;
    if (one && !xTells && starts === false && !cx.deltas.slice(n.firstDelta).some((d) => /^(x|width)\b/.test(d.field))) {
      spaceRow("the build starts this text with other white space than the design, and its letters are not where the design has them");
      return;
    }
    if (one && starts === null) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "x (first letter)", expected: null, why: "the design and the build start this text with other white space, and the export does not say where its letters start \u2014 check it by eye" });
    if (judged.kind === "same" && judged.breaks) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line breaks", expected: null, why: "a row of a line that wraps starts with other spaces in the design than in the build; they do not move it, but it may wrap at other words \u2014 check by eye where it does" });
    if (lines.full && judged.kind === "same") cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line breaks", expected: null, why: "a line of the design ends with no-break or wide spaces it has no room for, and where Figma wraps it then was not measured \u2014 check by eye where it does" });
    if (one && lines.tailBelow?.length) {
      spaceRow("the spaces the build ends this text with go to a row of their own, so its box is higher");
      return;
    }
    if (one || judged.kind === "same") {
      cx.fieldsChecked++;
      endRows();
      return;
    }
    if (judged.kind === "unknown") {
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line starts", expected: null, why: `${judged.why} \u2014 check by eye where each line starts` });
      endRows();
      return;
    }
    cx.fieldsChecked++;
    if (judged.kind === "breaks") {
      spaceRow(judged.wide ? "the page wraps a line at a wide space where Figma does not: it keeps such a space with the word before it when both do not fit in the row, or when there is only one after a Hebrew letter, and wraps at another word" : "a line starts with other spaces in the design than in the build, which leave another room in its first row, so it wraps at other words");
      return;
    }
    if (judged.kind === "below") {
      spaceRow("the spaces the build ends a line with go to a row of their own (white-space: break-spaces), which Figma draws none for, so what follows is lower");
      return;
    }
    if (judged.kind === "above") {
      spaceRow("the spaces the build starts a line with leave no room for its first word, which goes to the next row");
      return;
    }
    const plain2 = (x) => x.replace(/\u00a0/g, " "), leads = (t) => spec.align === "right" && !lines.rtl ? "" : plain2(t.split("\n").map(leadOf).join("\n")), tails = (t) => spec.align === "left" && !lines.rtl ? "" : plain2(t.split("\n").map(tailOf).join("\n"));
    const ahead = leads(D.body) !== leads(P.body), behind = ![D.body, ...D.after ? [] : [D.body.replace(/ +$/, "")]].some((t) => tails(t) === tails(P.body));
    if (ahead || behind) {
      spaceRow(`its lines ${judged.want.length ? `start ${judged.got.join(", ")}px in on the page, and ${judged.want.join(", ")}px in the design` : "are indented in the design and not on the page"} (spaces a line ${ahead && behind ? "starts or ends" : ahead ? "starts" : "ends"} with show only if white-space is pre, pre-wrap or break-spaces, or they are &nbsp;)`);
      return;
    }
    const delta = Math.max(...judged.want.map((w, i) => Math.abs(w - (judged.got[i] ?? 0))));
    cx.push(spec, "line starts", "medium", { want: judged.want, got: judged.got, delta: r2(delta) }, {
      unit: "px",
      ...matchedByOf(n),
      note: `${lines.soft?.some((s) => s.carried) ? "em spaces with no room at the end of a row start the next row in Figma, all of them, and a browser leaves them out; or else, " : ""}${!D.after && spec.align !== "left" && / $/.test(P.body) ? "the spaces the page keeps at the end of the text move its last line, which Figma's do not (leave them out); or else, " : ""}${lines.inline ? "an icon or another element inside the text takes room in its line, which moves the words of a centred or right-aligned one; or else, " : ""}${spec.align === "left" ? "where each line starts" : spec.align === "right" ? "where each line ends" : "the middle of each line"}, from the least of them: a text-indent, a padding or margin of some of its words, or another text-align moves lines of this text that the design has ${spec.align === "left" ? "at its left edge" : spec.align === "right" ? "at its right edge" : "centred"}`
    });
    endRows();
  } };
}
var isTextLines = (x) => isJsonObject(x) && typeof x.shown === "string" && (x.at === void 0 || Array.isArray(x.at) && x.at.every((v) => v === null || typeof v === "number")) && (x.last === void 0 || Array.isArray(x.last) && x.last.every((v) => v === null || num(v))) && [x.lead, x.tail, x.spaces, x.tailSpaces, x.wide].every((l) => l === void 0 || Array.isArray(l) && l.every(num)) && (x.wide === void 0 || Array.isArray(x.wide) && x.wide.length === 2) && (x.design === void 0 || Array.isArray(x.design) && x.design.every((d) => Array.isArray(d) && d.every(num))) && (x.lastWidth === void 0 || Array.isArray(x.lastWidth) && x.lastWidth.every((v) => v === null || num(v))) && (x.blocks === void 0 || Array.isArray(x.blocks) && x.blocks.every(num)) && (x.steps === void 0 || Array.isArray(x.steps) && x.steps.every((b) => isJsonObject(b) && num(b.line) && num(b.step) && [b.natural, b.high].every((v) => v === void 0 || num(v))));
function compareSteps(cx, n, designText) {
  const lines = n.got.textLines;
  if (cx.expectation.capture === true || !isTextLines(lines) || !lines.steps?.length || normText(lines.shown) !== normText(String(n.got.text))) return false;
  const { off: off2, unknown } = stepsOff(n.spec, designText, lines, n.got.lineHeight == null ? null : cssPx(n.got.lineHeight), TOLERANCE.position);
  const nth = (o) => o.within ? `rows of line ${o.line + 1}` : `lines ${o.line} and ${o.line + 1}`;
  const byEye = (field2, which, why) => {
    if (which.length) cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: field2, expected: null, why: `${why} between ${[...new Set(which.map(nth))].slice(0, 5).join(", ")}${which.length > 5 ? " and more" : ""} \u2014 check that by eye` });
  };
  cx.fieldsChecked++;
  byEye("text (room between lines)", unknown.filter((u) => u.why === "spacing"), "one of two lines is a list item and the other is not, and the list spacing is not the paragraph spacing: the export does not say which Figma draws");
  byEye("text (line height)", unknown.filter((u) => u.why === "height"), "the design leaves the height of a line to the font, the page sets another, and the export does not say how far apart Figma draws the lines");
  if (!off2.length) return false;
  cx.push(n.spec, "text", "low", { want: designText, got: lines.shown, delta: null }, { note: `the words are the same, but a line is higher or lower than in the design (by a line height of its own, an empty line, a margin, the paragraph spacing, a word raised or lowered${lines.inline ? ", an icon in it" : ""}): from middle to middle, ${off2.slice(0, 5).map((o) => `${nth(o)} are ${o.got}px apart on the page and ${o.want}px in the design`).join("; ")}${off2.length > 5 ? `; and ${off2.length - 5} more` : ""} (lines counted without the empty ones)` });
  return true;
}
var isWordGaps = (x) => Array.isArray(x) && x.every((g) => isJsonObject(g) && typeof g.words === "string" && num(g.off));
var isStyledParts = (x) => Array.isArray(x) && x.every((p) => isJsonObject(p) && typeof p.text === "string" && (p.color === null || typeof p.color === "string") && num(p.size) && num(p.weight) && [p.opacity, p.letterSpacing, p.lineOwn, p.lineHeight ?? void 0].every((v) => v === void 0 || num(v)) && (p.family === void 0 || typeof p.family === "string"));
function compareWordGaps(cx, n) {
  const gaps = n.got.wordGaps;
  if (cx.expectation.capture === true || !isWordGaps(gaps) || !gaps.length) return false;
  cx.push(n.spec, "text", "low", { want: String(n.spec.text), got: String(n.got.text), delta: null }, { note: `the words are the same, with another gap between some of them (a padding, a margin, a flex gap): ${gaps.map((g) => `'${g.words}' is ${Math.abs(g.off)}px ${g.off > 0 ? "further apart" : "closer"} than the design's spaces`).join("; ")}` });
  return true;
}
function compareStyled(cx, n) {
  const { spec, got } = n, parts = got.styledParts;
  if (n.looks || cx.expectation.capture === true || cx.outdated.has(n.spec.nodeId) || !isStyledParts(parts)) return;
  const found = /* @__PURE__ */ new Map(), own = normColor(got.color), size2 = cssPx(got.fontSize), weight = Number(got.fontWeight);
  const row = (field2, p, severity, want, have) => {
    const key = `${field2} ${String(have)}`, known = found.get(key);
    if (known) known.parts++;
    else found.set(key, { field: field2, text: p.text, severity, want, have, parts: 1 });
  };
  cx.fieldsChecked++;
  const styled = [];
  for (const p of parts) {
    const colour = normColor(p.color), signs = !/[\p{L}\p{N}]/u.test(p.text);
    if (typeof spec.color === "string" && !spec.runs && colour !== null && colour !== spec.color && colour !== own && !(colour === "transparent" && got.unseen)) {
      if (!colourless(p.text)) row("color", p, oneStepColour(spec.color, colour) ? "low" : "high", spec.color, colour);
      else if (TEXT_STYLE.test(p.text)) styled.push(p.text);
    }
    if (spec.fontSize !== void 0 && !spec.sizes && Math.abs(p.size - spec.fontSize) > TOLERANCE.fontSize && !(num(size2) && Math.abs(p.size - size2) <= TOLERANCE.fontSize)) row("font-size", p, "medium", spec.fontSize, p.size);
    if (num(spec.fontWeight) && !signs && p.weight !== spec.fontWeight && p.weight !== weight) row("font-weight", p, "medium", spec.fontWeight, p.weight);
  }
  textStyleSigns(cx, n, styled);
  partRows(cx, n, [...found.values()], (field2) => `the design has one ${field2} for all of this text`);
}
function partRows(cx, n, found, why) {
  const rank = { high: 0, medium: 1, low: 2 };
  for (const [field2, list] of Map.groupBy(found, (d) => d.field)) {
    const all = list.toSorted((a, b) => rank[a.severity] - rank[b.severity]), shown = all.length > 5 ? all.slice(0, 4) : all, rest = all.slice(shown.length), [next] = rest;
    for (const d of shown) cx.push(n.spec, d.first ? field2 : `${field2} of '${d.text.slice(0, 40)}'`, d.severity, { want: d.want, got: d.have, delta: null }, { ...matchedByOf(n), note: `${d.note ?? why(field2)}${d.parts > 1 ? `; ${d.parts - 1} more part(s) of it are drawn so` : ""}` });
    if (next) cx.push(n.spec, `${field2} of ${rest.reduce((s, d) => s + d.parts, 0)} more parts`, next.severity, { want: next.want, got: `${rest.slice(0, 5).map((d) => String(d.have)).join(", ")}${rest.length > 5 ? ` and ${rest.length - 5} more` : ""}`, delta: null }, { ...matchedByOf(n), note: `${why(field2)}; from '${next.text.slice(0, 40)}' on, parts of it are drawn in ${rest.length} more` });
  }
}
var isUnseen = (x) => isJsonObject(x) && typeof x.shows === "string" && Array.isArray(x.parts) && x.parts.every((p) => isJsonObject(p) && typeof p.text === "string" && (p.why === "cut" || p.why === "hidden" || p.why === "faded" && num(p.opacity)));
var lettersIn = (t) => Array.from(t.replace(/[\s\u200b-\u200f\u2060\ufeff\u00ad]+/g, "").toLowerCase()).join("");
var alphaOf2 = (c) => c === "transparent" ? 0 : parseHex(c ?? null)?.a ?? 1;
var sameHue = (a, b) => a.slice(0, 7) === b.slice(0, 7);
var EMOJI = String.raw`\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f(?=\u200d|\p{Extended_Pictographic})`;
var ONLY_EMOJI = new RegExp(String.raw`(${EMOJI}|\u200d\p{Extended_Pictographic}|[\p{Emoji_Modifier}\p{M}\u200d\u{e0020}-\u{e007f}\s])+`, "gu");
var AN_EMOJI = new RegExp(EMOJI, "u");
var EACH_EMOJI = new RegExp(String.raw`(${EMOJI})(\u200d\p{Extended_Pictographic})*`, "gu");
var colourless = (t) => t.replace(ONLY_EMOJI, "") === "";
var TEXT_STYLE = /\p{Emoji_Presentation}\ufe0e/u;
function textStyleSigns(cx, n, texts) {
  const [first] = texts;
  if (first === void 0 || cx.unverifiable.some((u) => u.nodeId === n.spec.nodeId && u.field === "color (text-style sign)")) return;
  cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "color (text-style sign)", expected: n.spec.color ?? null, why: `${texts.slice(0, 3).map((t) => `'${t.slice(0, 40)}'`).join(", ")}${texts.length > 3 ? ` and ${texts.length - 3} more` : ""} ${texts.length > 1 ? "have" : "has"} a sign that is an emoji by itself, with the text-style selector (U+FE0E) after it. Figma draws it as an emoji all the same, in its own colours and as strong whatever the alpha of its colour, and it is judged so: by how faint it is, not by its colour. A browser may draw it as a plain sign in the text's colour \u2014 check by eye that the page draws the emoji (without the selector a browser does)` });
}
var FONT_SIGN = String.raw`(?![0-9#*\u00a9\u00ae\u2122]|\p{Emoji_Presentation})\p{Emoji}`;
var A_FONT_SIGN = new RegExp(FONT_SIGN, "u");
var ONLY_FONT_SIGNS = new RegExp(String.raw`(${FONT_SIGN}|[\p{M}\s])+`, "gu");
var signInAlpha = (l) => typeof l.want.color === "string" && !near(alphaOf2(l.want.color), 1) && A_FONT_SIGN.test(l.text.replace(EACH_EMOJI, ""));
var eitherWay = (l) => signInAlpha(l) && l.text.replace(ONLY_FONT_SIGNS, "") === "";
var EITHER_WAY = "Figma draws this sign from the design's font where the font has it, as faint as the alpha of its colour, and else as an emoji, which that alpha does not fade: it is right as faint as either, and here it is as faint as neither";
function fontSigns(cx, n, found) {
  const [first] = found;
  if (first === void 0) return;
  const alone = found.some(eitherWay), among = found.some((l) => !eitherWay(l));
  cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "opacity (sign or emoji)", expected: first.want.color ?? null, why: `${found.slice(0, 3).map((l) => `'${l.text.slice(0, 40)}'`).join(", ")}${found.length > 3 ? ` and ${found.length - 3} more` : ""} ${found.length > 1 ? "have" : "has"} a sign in a see-through colour that Figma draws from the design's font if the font has it, as faint as the alpha of that colour, and else as an emoji, which that alpha does not fade (only an opacity does). The export does not say which font drew it${alone ? " \u2014 by itself the sign is right on the page as faint as its colour and also not faded by it; its hue, any other alpha and every opacity are compared" : ""}${among ? " \u2014 in one part with letters it is judged as they are, by the colour the design gives them" : ""}; check by eye that it is as faint as in Figma` });
}
var coloured = (l) => typeof l.want.color === "string" && l.have.color !== null && !l.have.hidden && !colourless(l.text);
var asFaint = (l, wantO, haveO) => {
  const a = alphaOf2(l.want.color), b = alphaOf2(l.have.color);
  if (eitherWay(l) && near(wantO, b * haveO)) return true;
  return near(wantO, haveO) ? l.want.color === l.have.color : near(a * wantO, b * haveO);
};
var asSeen = (l, wantO, haveO) => {
  const t = seenAs(l);
  return coloured(l) ? asFaint(l, wantO, haveO) : near(t.want * wantO, t.have * haveO);
};
var seenAs = (l) => typeof l.want.color === "string" && l.have.color !== null ? { want: colourless(l.text) ? 1 : alphaOf2(l.want.color), have: alphaOf2(l.have.color) } : { want: 1, have: 1 };
var holdsEmoji = (t) => AN_EMOJI.test(t) && !colourless(t);
var unlike = (l) => typeof l.want.color === "string" && l.have.color === null;
function readLooks(cx, spec, got, atRest) {
  if (cx.expectation.capture === true || atRest || outdated(cx, spec, got) || typeof spec.text !== "string" || spec.unseen) return null;
  const read2 = got.styledParts, own = cssPx(got.opacity) ?? 1, size2 = cssPx(got.fontSize), weight = Number(got.fontWeight), colour = normColor(got.color);
  const all = isStyledParts(read2) ? read2.map((p) => ({ ...p, color: normColor(p.color) })) : !spec.runs && size2 !== null && Number.isFinite(weight) && colour !== null ? [{ text: spec.text, color: colour, size: size2, weight, opacity: void 0 }] : null;
  if (!all) return null;
  const parts = spec.runs ?? [{ text: spec.text, ...ifDefined("size", spec.fontSize), ...ifDefined("weight", spec.fontWeight), ...ifDefined("color", spec.color) }];
  if (!spec.runs && alphaOf2(spec.color) === 1 && (spec.opacity ?? 1) === 1 && all.every((p) => alphaOf2(p.color) === 1 && (p.color !== null || spec.color === void 0)) && (!isStyledParts(read2) || read2.some((p) => normColor(p.color) === colour))) return null;
  const want = parts.map((p) => lettersIn(p.text)), have = all.map((p) => lettersIn(p.text));
  if (want.join("") !== have.join("") || want.join("") === "") return null;
  const wantO = spec.opacity ?? 1, haveO = isFades(got.fades) && got.fades.shared ? 1 : own, letters = [];
  const told = isUnseen(got.unseen) && got.unseen.parts.some((p) => p.why === "hidden");
  for (let at = 0, i = 0, j = 0, a = 0, b = 0; i < want.length && j < have.length; ) {
    const w = want[i] ?? "", h = have[j] ?? "", n = Math.min(w.length - a, h.length - b), p = parts[i], q = all[j];
    if (n > 0 && p && q) letters.push({ text: n === w.length ? p.text.trim().replace(/\s+/g, " ") : w.slice(a, a + n), from: at, part: i, want: { ...p, o: wantO }, have: { ...q, o: haveO * (q.opacity ?? 1), ...told && q.color === "transparent" ? { hidden: true } : {} } });
    at += n;
    a += n;
    b += n;
    if (a >= w.length) {
      i++;
      a = 0;
    }
    if (b >= h.length) {
      j++;
      b = 0;
    }
  }
  const judged = letters.filter((l) => !l.have.hidden && !unlike(l)), hues = judged.every((l) => !coloured(l) || sameHue(l.want.color ?? "", l.have.color ?? "")), first = judged[0], worded = /[\p{L}\p{N}]/u.test(want.join(""));
  if (!first) return { letters, worded, kind: "own" };
  if (hues && judged.every((l) => asSeen(l, l.want.o, l.have.o))) return { letters, worded, kind: "right" };
  if (hues && haveO > 0 && judged.every((l) => asSeen(l, 1, l.have.o / haveO))) return { letters, worded, kind: "own", even: { want: wantO, got: haveO } };
  const total = (l) => ({ want: seenAs(l).want * l.want.o, got: seenAs(l).have * l.have.o }), of = total(first);
  const even = hues && of.got > 0 && judged.every((l) => {
    const t = total(l);
    return near(t.want * of.got, t.got * of.want);
  }) ? of : void 0;
  return { letters, worded, kind: "parts", ...ifDefined("even", even) };
}
var lookOf = (color, o) => {
  const c = parseHex(color);
  return c && !near(o, 1) ? normColor(formatHex({ ...c, a: c.a * o })) ?? color : color;
};
function compareLooks(cx, n, looks) {
  const found = /* @__PURE__ */ new Map(), rank = { high: 0, medium: 1, low: 2 };
  const row = (field2, l, severity, want, have, note) => {
    const key = `${field2} ${l.part} ${String(have)}`, known = found.get(key);
    if (known) {
      known.parts++;
      if (rank[severity] < rank[known.severity]) known.severity = severity;
    } else found.set(key, { field: field2, text: l.text, severity, want, have, parts: 1, ...l.from === 0 ? { first: true } : {}, ...ifDefined("note", note) });
  };
  const top = (l) => l.from === 0 ? "high" : "medium", bySize = !n.spec.sizes || !!n.spec.runs;
  cx.fieldsChecked++;
  const shown = looks.letters.filter((l) => !l.have.hidden && !unlike(l));
  if (looks.kind === "parts" && looks.even && shown.some((l) => !near(l.want.o, l.have.o))) {
    const [l] = shown, { want, got } = looks.even;
    if (l) row("opacity", { ...l, from: 0 }, "medium", r2(want), r2(got));
  }
  const evenly = found.size > 0, laid = (key, l) => (n.spec.runs ?? []).some((r) => r[key] !== void 0) ? l.want[key] : { family: n.spec.fontFamily, lineHeight: n.spec.lineHeight, letterSpacing: n.spec.letterSpacing }[key], [head] = looks.letters;
  const later = (field2, l, want, have, want0, have0) => {
    if (want !== void 0 && have !== void 0 && have !== null && l !== head && !(want === want0 && have === have0)) row(field2, l, "medium", want, have);
  };
  const lines = linesWrong(n, looks);
  let unread = false;
  for (const l of looks.letters) {
    const { want, have } = l, signs = !/[\p{L}\p{N}]/u.test(l.text) && looks.worded, family = laid("family", l), spacing = laid("letterSpacing", l);
    if (typeof have.family === "string" && !/^[^\p{L}\p{N}]*$/u.test(l.text) && family !== void 0 && normFamily(family) !== normFamily(have.family)) later("font-family", l, normFamily(family), normFamily(have.family), normFamily(head ? laid("family", head) : null), normFamily(head?.have.family));
    const line = lines.get(l);
    if (line) row("line-height", l, "medium", line.want, line.have, line.note);
    else if (l !== head && have.lineHeight === null && head?.have.lineHeight !== null && !unread && lines.has(l)) {
      unread = true;
      cx.gap(n.spec, "line-height", `line-height: normal on '${l.text.slice(0, 40)}' \u2014 its pixel value depends on the font's metrics`);
    } else if (lines.has(l)) later("line-height", l, laid("lineHeight", l), have.lineHeight, ...head && lines.has(head) ? [laid("lineHeight", head), head.have.lineHeight] : [void 0, void 0]);
    if (num(spacing) && num(have.letterSpacing) && Math.abs(spacing - have.letterSpacing) > TOLERANCE.letterSpacing) later("letter-spacing", l, spacing, have.letterSpacing, head && laid("letterSpacing", head), head?.have.letterSpacing);
    if (bySize && num(want.size) && Math.abs(want.size - have.size) > TOLERANCE.fontSize) row("font-size", l, top(l), want.size, have.size);
    if (num(want.weight) && !signs && want.weight !== have.weight) row("font-weight", l, top(l), want.weight, have.weight);
    if (typeof want.color === "string" && have.color === null) {
      row("color", l, "high", lookOf(want.color, want.o), "a gradient or an image");
      continue;
    }
    if (have.hidden) continue;
    if (!coloured(l) || typeof want.color !== "string" || have.color === null) {
      if (looks.kind === "parts" && !evenly && !asSeen(l, want.o, have.o)) {
        const t = seenAs(l);
        row("opacity", l, "medium", r2(t.want * want.o), r2(t.have * have.o), colourless(l.text) && alphaOf2(want.color) !== 1 ? "Figma draws an emoji as strong whatever the alpha of its colour in the export, and a browser fades it by that: on the page, give it a colour without alpha (only an opacity of a layer fades it in Figma)" : void 0);
      }
      continue;
    }
    if (!sameHue(want.color, have.color)) {
      const w = lookOf(want.color, want.o), h = lookOf(have.color, have.o);
      row("color", l, oneStepColour(w, h) ? "low" : "high", w, h);
    } else if (looks.kind === "parts" && !evenly && !asFaint(l, want.o, have.o)) {
      const note = eitherWay(l) ? EITHER_WAY : void 0;
      if (near(want.o, have.o)) row("color", l, oneStepColour(want.color, have.color) ? "low" : "high", want.color, have.color, note);
      else row("opacity", l, "medium", r2(alphaOf2(want.color) * want.o), r2(alphaOf2(have.color) * have.o), note);
    }
  }
  const strong = looks.letters.filter((l) => !l.have.hidden && coloured(l) && holdsEmoji(l.text) && asSeen(l, l.want.o, l.have.o) && !near(l.want.o, seenAs(l).have * l.have.o));
  textStyleSigns(cx, n, looks.letters.filter((l) => !l.have.hidden && TEXT_STYLE.test(l.text)).map((l) => l.text));
  fontSigns(cx, n, shown.filter(signInAlpha));
  if (strong.length) cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "opacity (emoji)", expected: r2(strong[0]?.want.o ?? 1), why: `the emoji in ${strong.slice(0, 3).map((l) => `'${l.text.slice(0, 40)}'`).join(", ")}${strong.length > 3 ? ` and ${strong.length - 3} more` : ""} is as see-through on the page as the letters beside it, and Figma does not fade an emoji by the alpha of its colour \u2014 check by eye how faint it is (an element of its own, with a colour without alpha, draws it as Figma does)` });
  partRows(cx, n, [...found.values()], (field2) => field2 === "opacity" ? "how see-through these letters look, by their colour and by the opacity on them, on the text and in it" : n.spec.runs ? `the design's own ${field2} of this part` : `the design has one ${field2} for all of this text`);
}
var highIn = (n, l) => severalHigh(n) ? l.want.lineHeight : n.spec.lineHeight;
var severalHigh = (n) => (n.spec.runs ?? []).some((r) => r.lineHeight !== void 0);
function drawnRows(n, looks) {
  const rows = n.got.styledRows, raised = isRaisedParts(n.got.raisedParts) ? n.got.raisedParts.filter((p) => p.line) : [], ends = looks.letters.map((l) => ({ l, end: l.from + lettersIn(l.text).length }));
  if (!isStyledRows(rows) || rows.reduce((s, r) => s + r.at.reduce((k, [m]) => k + m, 0), 0) !== ends.reduce((s, x) => s + x.end - x.l.from, 0)) return null;
  let at = 0;
  return rows.map((r) => {
    const on = [];
    for (const [m, mid] of r.at) {
      for (const { l, end } of ends) if (l.from < at + m && end > at) on.push({ l, mid, ...ifDefined("raised", raised.find((p) => p.from < Math.min(at + m, end) && p.from + lettersIn(p.text).length > Math.max(at, l.from))?.up) });
      at += m;
    }
    const reach = on.flatMap(({ l, mid }) => {
      const high = highIn(n, l);
      return num(high) ? [{ mid, half: high / 2 }] : [];
    });
    return { on, line: r.high && reach.length === on.length ? { high: r.high, want: [Math.min(...reach.map((x) => x.mid - x.half)), Math.max(...reach.map((x) => x.mid + x.half))], ...severalHigh(n) ? {} : ifDefined("least", n.spec.lineHeight) } : null };
  });
}
var lineUnknown = (l, rows) => rows?.some(({ on, line }) => !line && on.some((x) => x.l === l && x.raised !== void 0)) ?? false;
var rowRight = ({ high, want, least }, up, down) => {
  const top = want[0] - high[0], bottom = high[1] - want[1], whole = TOLERANCE.lineHeight;
  return top <= up && bottom <= down && top + bottom <= whole && (top >= -up && bottom >= -down && top + bottom >= -whole || least !== void 0 && high[1] - high[0] >= least - whole);
};
var reachOver = (high, mid, [top, bottom]) => Math.max(0, top - mid + high / 2) + Math.max(0, mid + high / 2 - bottom);
function rowsRight(l, half, rows) {
  let unknown = false;
  const whole = TOLERANCE.lineHeight, { lineHeight: high } = l.have;
  for (const { on, line } of rows) {
    const mine = on.filter((x) => x.l === l).map((x) => x.mid);
    if (!mine.length) continue;
    if (!line) {
      unknown = true;
      continue;
    }
    const up = mine.some((mid) => mid - half <= line.want[0]) ? whole / 2 : whole, down = mine.some((mid) => mid + half >= line.want[1]) ? whole / 2 : whole;
    if (!rowRight(line, up, down) && !(num(high) && high > 2 * half && Math.max(...mine.map((mid) => reachOver(high, mid, line.want))) <= Math.min(up, down))) return false;
  }
  return unknown ? null : true;
}
function linesWrong(n, looks) {
  if (looks.linesWrong) return looks.linesWrong;
  const rows = drawnRows(n, looks), whole = TOLERANCE.lineHeight;
  const wrong = new Map(looks.letters.filter((l) => !lineRight(n, l, looks, rows) && !lineUnknown(l, rows)).map((l) => [l, null]));
  for (const { on, line } of rows ?? []) {
    const [first] = on;
    if (!line || !first || rowRight(line, whole, whole) || on.some(({ l }) => wrong.has(l))) continue;
    const { high, want } = line, by = on.flatMap(({ l, mid }) => {
      const a = highIn(n, l), b = l.have.lineHeight;
      return num(a) && num(b) && Math.abs(a - b) > whole ? [{ l, want: a, have: b, by: b > a ? reachOver(b, mid, want) : reachOver(a, mid, high) }] : [];
    });
    const up = by.length ? void 0 : on.find((x) => x.raised !== void 0);
    if (up?.raised !== void 0) {
      wrong.set(up.l, { want: r2(want[1] - want[0]), have: r2(high[1] - high[0]), note: `the line with these words is ${r2(high[1] - high[0])}px high on the page and ${r2(want[1] - want[0])}px in the design: its vertical-align has '${up.l.text.slice(0, 40)}' ${Math.abs(up.raised)}px ${up.raised > 0 ? "higher" : "lower"} than the words beside it, and its line height goes along (line-height: 0 on it keeps the line as it is)` });
      continue;
    }
    if (!by.length && on.some(({ l }) => num(l.want.size) && Math.abs(l.want.size - l.have.size) > TOLERANCE.fontSize)) continue;
    const most = by.reduce((a, x) => a.by >= x.by ? a : x, by[0] ?? { l: first.l, want: r2(want[1] - want[0]), have: r2(high[1] - high[0]), by: 0 }), lower = r2(want[0] - high[0]);
    wrong.set(most.l, { want: most.want, have: most.have, note: `the line with these words is ${r2(high[1] - high[0])}px high on the page and ${r2(want[1] - want[0])}px in the design${lower ? `, and they are ${Math.abs(lower)}px ${lower > 0 ? "further down" : "higher up"} in it` : ""}: the line heights of all its parts, and that of the element around them, make it so together` });
  }
  return looks.linesWrong = wrong;
}
var isRaisedParts = (x) => Array.isArray(x) && x.every((p) => isJsonObject(p) && typeof p.text === "string" && num(p.from) && num(p.up));
function compareRaised(cx, n) {
  const { spec, got } = n, parts = got.raisedParts;
  if (cx.expectation.capture === true || cx.outdated.has(spec.nodeId) || !isRaisedParts(parts) || spec.sizes && !spec.runs) return;
  const found = parts.filter((p) => !n.looks?.letters.some((l) => spec.runs && l.want.size === void 0 && l.from < p.from + lettersIn(p.text).length && l.from + lettersIn(l.text).length > p.from));
  const unknown = n.looks && drawnRows(n, n.looks)?.some(({ on, line }) => !line && on.some((x) => x.raised !== void 0));
  if (found.length) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "raised or lowered letters", expected: 0, why: `the page draws ${found.slice(0, 5).map((p) => `'${p.text.slice(0, 40)}' ${Math.abs(p.up)}px ${p.up > 0 ? "higher" : "lower"}`).join(", ")}${found.length > 5 ? ` and ${found.length - 5} more` : ""} than the baseline of its text (a vertical-align, a position or a translate), and the design's text has one baseline \u2014 check by eye how high these letters are${unknown ? ", and whether their line is as high as designed, which was not measured (line-height: normal, or a box of its own)" : ""}` });
}
var isStyledRows = (x) => Array.isArray(x) && x.every((r) => isJsonObject(r) && Array.isArray(r.at) && r.at.every((a) => Array.isArray(a) && a.length === 2 && a.every(num)) && (r.high === null || Array.isArray(r.high) && r.high.length === 2 && r.high.every(num)));
function lineRight(n, l, looks, rows) {
  const several3 = severalHigh(n), want = highIn(n, l), { lineOwn } = l.have, high = l.have.lineHeight === null ? 0 : l.have.lineHeight, same = (a, b) => Math.abs(a - b) <= TOLERANCE.lineHeight;
  if (!num(want) || !num(high) || same(want, high)) return true;
  if (rows && rowsRight(l, want / 2, rows)) return true;
  const lines = isTextLines(n.got.textLines) ? n.got.textLines : void 0, end = (x) => x.from + lettersIn(x.text).length;
  if (high < want && !lines?.last?.some((x) => x !== null)) {
    let at = 0;
    const on = designBreaks(String(n.spec.text)).split("\n").map((t) => ({ a: at, z: at += lettersIn(t).length })).filter((r) => r.a < end(l) && r.z > l.from);
    if (on.every((r) => looks.letters.some((o) => o.from < r.z && end(o) > r.a && num(o.have.lineHeight) && o.have.lineHeight > high + TOLERANCE.lineHeight))) return true;
  }
  return several3 && num(lineOwn) && same(want, lineOwn) && looks.letters.some((o) => num(o.want.lineHeight) && same(o.want.lineHeight, high));
}
function outdated(cx, spec, got) {
  if (cx.expectation.textRuns === true || cx.expectation.capture === true || spec.type !== "TEXT" || spec.runs) return false;
  const old = "colorOf" in spec || cx.oldParts.has(spec.nodeId) || isStyledParts(got.styledParts) && got.styledParts.length > 1;
  if (old) cx.outdated.add(spec.nodeId);
  return old;
}
function looksUnread(cx, n) {
  const runs = n.spec.runs?.filter((r) => r.text.trim() !== "") ?? [];
  const byEye = (field2, key) => {
    if (["family", "lineHeight", "letterSpacing"].includes(key) && runs.every((r) => r[key] === void 0)) return;
    const all = [...new Set(runs.map((r) => r[key] ?? null))];
    if (all.length > 1) cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: field2, expected: all, why: `the design has this text in several parts (${all.map(String).join(" / ")}), and the probe did not read the style of each of the page's letters${key === "weight" ? "" : " \u2014 only the first part's is compared"}: check them by eye` });
  };
  byEye("font sizes", "size");
  byEye("font weights", "weight");
  byEye("text colours", "color");
  byEye("font families", "family");
  byEye("line heights", "lineHeight");
  byEye("letter spacings", "letterSpacing");
}
function compareUnseen(cx, n) {
  const { spec, got } = n, unseen = got.unseen;
  if (cx.expectation.capture === true || !isUnseen(unseen) || n.state && n.measuredIn === "rest") return;
  const quote = (list) => `${list.slice(0, 3).map((p) => `'${p.text.slice(0, 40)}${p.text.length > 40 ? "\u2026" : ""}'`).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;
  const cut = unseen.parts.filter((p) => p.why === "cut"), hidden = unseen.parts.filter((p) => p.why === "hidden"), faded = unseen.parts.filter((p) => p.why === "faded");
  if (cut.length || hidden.length) cx.push(spec, "text", "high", { want: String(spec.text), got: unseen.shows, delta: null }, { ...matchedByOf(n), note: `the words are in the page, but part of them cannot be seen: ${[
    cut.length ? `${quote(cut)} is cut off (a height, a width or a clip-path with overflow hidden, or a visually hidden class)` : "",
    hidden.length ? `${quote(hidden)} is not drawn (visibility, opacity 0, display none, a transparent colour or no size)` : ""
  ].filter(Boolean).join("; ")}` });
  const want = spec.opacity ?? 1, own = cssPx(got.opacity) ?? 1, found = /* @__PURE__ */ new Map();
  for (const p of n.looks || cx.outdated.has(spec.nodeId) ? [] : faded) {
    const have = r2(own * (p.opacity ?? 1)), known = found.get(have);
    if (Math.abs(have - want) <= TOLERANCE.opacity) continue;
    if (known) known.parts++;
    else found.set(have, { field: "opacity", text: p.text, severity: "medium", want, have, parts: 1 });
  }
  if (found.size && spec.runs) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "opacity (parts)", expected: want, why: `the page fades ${quote(faded)}, and the design has several colours in this text, of which only the first part's is compared \u2014 check by eye that the parts are as faint as designed` });
  else partRows(cx, n, [...found.values()], () => "something inside this text fades this part of it, and the design has one opacity for all of it");
}
function compareWordSpacing(cx, n) {
  const { got } = n;
  const apart2 = cx.expectation.capture === true || got.wordSpacing === void 0 ? null : cssPx(got.wordSpacing);
  if (apart2 !== null && Math.abs(apart2) > TOLERANCE.letterSpacing) cx.push(n.spec, "word-spacing", "low", { want: 0, got: apart2, delta: apart2 }, { unit: "px", ...matchedByOf(n), note: "the page's CSS word-spacing changes the gaps between the words; Figma has no such setting, so the design's are plain spaces" });
}
function compareCopy(cx, n) {
  const { deltas, push, builtTexts } = cx;
  const { spec, got } = n;
  compareWordSpacing(cx, n);
  if (got.text === void 0 || got.text === null) return;
  cx.fieldsChecked++;
  const designText = designBreaks(String(spec.text)), unread = cx.expectation.capture !== true && isTextLines(got.textLines) && got.textLines.blocks ? got.textLines.unread : void 0;
  if (unread && renderedText(designText, spec.textCase, String(got.text), got.textTransform, (t) => t.replace(/\s+/g, "")).same) {
    cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "text (line breaks)", expected: designText, why: `the words are the design's, in blocks of their own, and the probe does not read which are on one line ${unread === "long" ? "in a text this long" : "in a text that is turned, skewed or written vertically"} \u2014 check its line breaks and empty lines by eye` });
    compareUnseen(cx, n);
    return;
  }
  const ends = textEnds(cx, n, designText);
  const judge = (built2) => renderedText(ends.want, spec.textCase, built2, got.textTransform, nbspTrim);
  const asShown = ends.shown === void 0 ? null : judge(ends.shown), rt = asShown?.same ? asShown : judge(ends.have);
  const w = nbspTrim(rt.want);
  const g = nbspTrim(rt.have);
  const caseShown = spec.textCase !== void 0 || rt.transform !== null && rt.transform.trim().toLowerCase() !== "none";
  const renderNote = !caseShown ? void 0 : `the design renders '${w}' (stored '${designText.trim()}'${spec.textCase ? `, text case ${spec.textCase}` : ""}); the build renders '${g}' (text '${String(got.text).trim()}'${rt.transform !== null ? `, text-transform ${rt.transform}` : ", text-transform not reported"})`;
  const gc = (/\u00a0/.test(rt.want) || /\u00a0/.test(rt.have)) && rt.want !== rt.have ? gapCmp(rt.want, rt.have) : null;
  const same = gc !== null ? gc === "same" : rt.same || xSeesIndent(n) && renderedText(ends.want, spec.textCase, ends.have, got.textTransform, unindent).same;
  const wsR = same ? null : renderedText(ends.want, spec.textCase, ends.have, got.textTransform, strictCollapse);
  const wsOnly = gc !== null ? gc === "narrower" : wsR !== null && wsR.same;
  const spaceKind = gc === null && !same && !wsOnly && renderedText(ends.want, spec.textCase, ends.have, got.textTransform, spaceNorm).same;
  const noWidth = !same && noWidthIn(ends.want + "\n" + ends.have) !== "" && cx.expectation.capture !== true && renderedText(ends.want, spec.textCase, ends.have, got.textTransform, (t) => nbspTrim(dropNoWidth(t))).same;
  if (!same) {
    const caseOnly = !wsOnly && !spaceKind && strictCollapse(rt.want).toLowerCase() === strictCollapse(rt.have).toLowerCase();
    const caseWs = caseOnly && w.toLowerCase() !== g.toLowerCase();
    const nbspGap = gc === "wider" || !wsOnly && !spaceKind && !caseOnly && looseCollapse(rt.want).toLowerCase() === looseCollapse(rt.have).toLowerCase();
    const extraGlyphs = !wsOnly && !spaceKind && !caseOnly && !nbspGap && g.startsWith(w) && isIconText(w, g.slice(w.length));
    const rowTexts = spec.repeatedText && spec.repeatedTextGroup ? builtTexts.get(spec.repeatedTextGroup) : void 0;
    const distinct = rowTexts ? new Set(rowTexts).size : 0;
    const asDesigned = rowTexts ? rowTexts.filter((t) => t === w).length : 0;
    const realData = !wsOnly && !spaceKind && !caseOnly && !nbspGap && !extraGlyphs && !!rowTexts && distinct >= 3 && asDesigned * 2 <= rowTexts.length;
    const caseHead = caseWs ? "differs only in case and whitespace" : "differs only in case";
    const why = noWidth ? `differs only in characters without a width (${[noWidthIn(rt.want), noWidthIn(rt.have)].map((x, i) => `${i ? "the build" : "the design"} has ${x || "none"}`).join(", ")}), which cannot be seen; they only say where a line may break or how it is read` : wsR !== null && wsOnly ? `differs only in whitespace: ${gc !== null ? whitespaceWhy(designRender(rt.want), buildRender(rt.have)) : whitespaceWhy(nbspTrim(wsR.want), nbspTrim(wsR.have))}` : spaceKind ? spaceKindWhy(w, g) : nbspGap ? gapWidthWhy(rt.want, rt.have) : caseOnly ? `${caseShown ? `${caseHead}, as rendered` : `${caseHead} \u2014 check for a text-transform, which Figma applies at render time while storing the original`}${caseWs ? ` \u2014 the whitespace: ${whitespaceWhy(w, g)}` : ""}` : extraGlyphs ? `the designed text is intact, followed by '${g.slice(w.length).trim()}' (an icon or caret inside the same element?)` : realData ? `repeated placeholder copy: the design shows '${w}' in every sibling row; the build shows ${distinct} different values across them (real data?) \u2014 check the copy is the data the design means` : void 0;
    const note = [why, renderNote].filter((x) => x !== void 0).join(" \u2014 ");
    const small = wsOnly || spaceKind || noWidth || cx.expectation.capture !== true && (caseOnly || extraGlyphs || realData);
    push(
      spec,
      "text",
      small ? "low" : "high",
      { want: spec.textCase ? rt.want : designText, got: caseShown && rt.transform !== null ? rt.have : got.text, delta: null },
      {
        ...note ? { note } : {}
      }
    );
  }
  if (same || wsOnly || spaceKind || noWidth) {
    const line = same && compareSteps(cx, n, designText), apart2 = same && compareWordGaps(cx, n);
    ends.rows(!same || line || apart2);
  }
  if (same || wsOnly || spaceKind || noWidth) {
    compareStyled(cx, n);
    compareUnseen(cx, n);
  }
  if (cx.expectation.capture !== true && spec.runs && !n.looks) looksUnread(cx, n);
  if (spec.parts) compareParts(cx, n, spec.parts, same);
  const built = ends.shownAll ?? String(got.text), spaced = (t) => t.replace(/[ \t\r\n\f]+/g, " ").replace(/^ | $/g, "").toLowerCase();
  if (!(spec.parts && same) && /\u00a0/.test(String(spec.text)) && !(cx.expectation.capture !== true && spaced(designText) === spaced(built))) {
    const show = (t) => String(t).replace(/\u00a0/g, "\\u00a0");
    const builtNbsp = /\u00a0/.test(built), atEnd = same && !/\S\u00a0+\S/.test(designText);
    deltas.push({
      severity: "low",
      nodeId: spec.nodeId,
      name: spec.name,
      field: "text (invisible character)",
      expected: show(spec.text),
      actual: show(built),
      note: builtNbsp ? "the designed string contains a non-breaking space (U+00A0) \u2014 a Figma auto-substitution. The build has one too, but not in the same places; decide deliberately which words it is to keep on one line." : atEnd ? "the designed string starts or ends with a non-breaking space (U+00A0), which the build does not have there; it holds no words together, so leaving it out is fine where the letters are in their place." : "the designed string contains a non-breaking space (U+00A0) \u2014 a Figma auto-substitution; the build uses an ordinary space there, which is fine unless the non-breaking space was meant to keep the words on one line."
    });
  }
}
function comparePaintless(cx, n) {
  const { spec, got } = n, bare = spec.bare;
  if (!bare || cx.expectation.capture !== true || n.rawMatch !== "tag" || n.isText && n.m.partOf === true) return;
  const root = spec.nodeId === cx.frameOf(spec).nodeId, seen = normColor(root && isPaintedBy(got.paintedBy) ? got.paintedBy.backgroundColor : got.backgroundColor);
  const add = (field2, severity, have, note) => cx.push(spec, field2, severity, { want: null, got: have, delta: null }, { note, ...matchedByOf(n) });
  cx.fieldsChecked++;
  if (bare.picture && (PICTURE_TAGS.has(n.tagLc) || cx.controls.get(spec.nodeId)?.picture)) return void add("picture", "high", `<${n.tagLc}>`, "the page shows a picture here, the layer has none");
  if (bare.background && seen !== null && seen !== "transparent") add("background", "high", seen, "the page paints this, the layer has no fill");
  const widths = Array.isArray(got.borderWidths) ? got.borderWidths.map((w) => cssPx(w) ?? 0) : [cssPx(got.borderWidth) ?? 0], line = Math.max(...widths);
  if (bare.border && line > TOLERANCE.stroke && normColor(got.borderColor) !== null && normColor(got.borderColor) !== "transparent") {
    if (!bare.picture && !n.isText) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "border", expected: null, why: "the page draws a border here and the layer has none, but its picture may show it \u2014 check it by eye" });
    else add("border-width", "medium", line, "the page draws a border, the layer has none");
  }
  const round = Math.max(...(Array.isArray(got.borderRadius) ? got.borderRadius : [got.borderRadius]).map((r) => cssPx(r) ?? 0));
  if (bare.radius && round > TOLERANCE.radius) add("border-radius", "medium", round, "the page rounds these corners, the layer does not");
}
function comparePaints(cx, n) {
  const { spec, got } = n;
  if (cx.expectation.capture !== true) return;
  const paired = n.rawMatch === "tag";
  const one = (field2, want, have, differ, text) => {
    if (!Array.isArray(want)) return;
    if (!paired || !Array.isArray(have)) {
      if (want.length || paired && field2 === "shadow" && got.shadowsMixed) cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: field2, expected: text(want), why: `the page's ${field2}s here are none this can hold the layer's to (words with several, a picture of the element, a layer with no element of its own, or a page map from before they were captured) \u2014 check it by eye` });
      return;
    }
    cx.fieldsChecked++;
    const why = differ(want, have);
    if (why !== null) cx.push(spec, field2, "medium", { want: text(want), got: text(have), delta: null }, { note: why, ...matchedByOf(n) });
  };
  one("shadow", spec.shadows, got.shadows, shadowsDiffer, shadowsText);
  one("gradient", spec.gradients, got.gradients, gradientsDiffer, gradientsText);
}
function compareTop(cx, n) {
  const want = n.spec.textTop, have = n.tb?.y;
  if (!num(want) || n.rawMatch !== "tag" || !n.tb || n.tb.slack) return;
  if (!num(have)) {
    cx.unverifiable.push({ nodeId: n.spec.nodeId, name: n.spec.name, field: "y (frame-relative)", expected: want, why: `${n.m.partOf && n.m.textFrom && /^(input|textarea|select)$/.test(n.m.textFrom) ? `a <${n.m.textFrom}> draws its words itself` : "its words are not all as high, or not on one line"}: where its first line starts is not read \u2014 check it by eye` });
    return;
  }
  cx.fieldsChecked++;
  const off2 = Math.abs(want - have);
  if (off2 > TOLERANCE.position) cx.push(n.spec, "y (frame-relative)", "medium", { want, got: have, delta: r2(off2) }, { unit: "px", ...matchedByOf(n) });
}
var PICTURE_TAGS = /* @__PURE__ */ new Set(["img", "svg", "canvas", "video", "iframe", "meter", "progress"]);
function compareParts(cx, n, want, sameWords) {
  const { spec, got } = n, have = got.parts;
  const notSeen = (why) => {
    if (want.length > 1 || want.some((p) => p.italic || p.decoration)) cx.gap(spec, "text styles", why);
  };
  if (!Array.isArray(have)) return notSeen("the styles of this text's parts were not read on the page \u2014 check them by eye");
  const letters = (parts) => parts.flatMap((p, i) => Array.from(unjoined(p.text).replace(/\s+/g, "").toLowerCase()).map((ch) => ({ ch, i })));
  const a = letters(want), b = letters(have);
  if (a.length !== b.length || a.some((x, i) => x.ch !== b[i]?.ch)) {
    if (sameWords) notSeen("this text's words could not be laid on the page's, so the styles of its parts are not compared \u2014 check them by eye");
    return;
  }
  const ends = /* @__PURE__ */ new Set(), words = unjoined(String(spec.text ?? "")).trim().split(/\s+/);
  let upTo = 0;
  words.forEach((word, i) => {
    upTo += Array.from(word.toLowerCase()).length;
    if (i === words.length - 1 || got.spaces?.length === words.length - 1 && got.spaces[i] === null && upTo + i < 2e3) ends.add(upTo - 1);
  });
  const told = /* @__PURE__ */ new Set();
  a.forEach((x, k) => {
    const w = want[x.i], h = have[b[k]?.i ?? -1];
    if (!w || !h || told.has(`${x.i}>${b[k]?.i}`)) return;
    told.add(`${x.i}>${b[k]?.i}`);
    const signs = !/[\p{L}\p{N}]/u.test(w.text) || !/[\p{L}\p{N}]/u.test(h.text), named = want.length > 1 ? w : have.length > 1 ? h : null, of = named ? ` of '${named.text.trim().replace(/\s+/g, " ").slice(0, 40)}'` : "";
    const one = (field2, wanted, seen, ok2, severity, delta = null) => {
      if (wanted === void 0 || told.has(`${x.i} ${field2}`)) return;
      cx.fieldsChecked++;
      if (ok2) return;
      told.add(`${x.i} ${field2}`);
      cx.push(spec, field2 + of, severity, { want: wanted, got: seen ?? null, delta }, matchedByOf(n));
    };
    const first = x.i === 0 && b[k]?.i === 0, colour = normColor(h.color);
    if (w.color === void 0 && colour !== null && colour !== "transparent") one("color", null, colour, false, "high");
    if (first) {
      if (spec.letterSpacing === void 0) one("letter-spacing", 0, h.letterSpacing ?? 0, Math.abs(h.letterSpacing ?? 0) <= TOLERANCE.letterSpacing, "medium");
      if (spec.textCase === void 0) one("text case", "", h.case ?? "", (h.case ?? "") === "", "medium");
    }
    if (w.lineHeight === void 0 && h.lineHeight !== void 0 && !told.has("line-height unstated")) {
      told.add("line-height unstated");
      cx.unverifiable.push({ nodeId: spec.nodeId, name: spec.name, field: "line-height", expected: null, why: `the page's is ${h.lineHeight}px, the file leaves it to the font \u2014 check it by eye` });
    }
    if (!first) {
      if (typeof w.color === "string") one("color", w.color, colour, w.color === colour, oneStepColour(w.color, colour) ? "low" : "high");
      if (w.size !== void 0) one("font-size", w.size, h.size, Math.abs(w.size - (h.size ?? 0)) <= TOLERANCE.fontSize, "medium");
    }
    if (!signs && (!first || want.length > 1)) one("font-weight", w.weight, h.weight, w.weight === h.weight, "medium");
    if (!first) {
      const spacing = (w.letterSpacing ?? 0) - (h.letterSpacing ?? 0);
      one("letter-spacing", w.letterSpacing ?? 0, h.letterSpacing ?? 0, Math.abs(spacing) <= TOLERANCE.letterSpacing || spacing > 0 && ends.has(k) && a[k + 1]?.i !== x.i || /^[-\u2010\u2013/]$/.test(w.text) && spacing < 0 && spacing >= -1.05, "medium");
      if (h.lineHeight !== void 0) one("line-height", w.lineHeight, h.lineHeight, Math.abs((w.lineHeight ?? 0) - h.lineHeight) <= TOLERANCE.lineHeight, "medium");
      one("text case", w.case ?? "", h.case ?? "", (w.case ?? "") === (h.case ?? ""), "medium");
    }
    if (!signs && !first) one("font-family", w.family, h.family, normFamily(w.family) === normFamily(h.family), "medium");
    if (!signs) one("italic", w.italic === true, h.italic === true, w.italic === true === (h.italic === true), "medium");
    one("text decoration", w.decoration ?? "", h.decoration ?? "", (w.decoration ?? "") === (h.decoration ?? ""), "medium");
  });
  compareSpaces(cx, n);
}
function compareSpaces(cx, n) {
  const { spec, got } = n, want = spec.spaces, have = got.spaces, words = String(spec.text ?? "").trim().split(/\s+/);
  if (want && Array.isArray(have) && want.length === have.length) {
    let told = 0;
    let fitted = String(spec.text ?? "").split("\n").length;
    want.forEach((w, i) => {
      const h = have[i];
      if (w === null || !num(h)) return;
      cx.fieldsChecked++;
      const off2 = Math.abs(w - h);
      if (off2 > SPACE_TOLERANCE && w < h && off2 <= 1.05 && fitted-- > 0) return;
      if (off2 > SPACE_TOLERANCE && told++ < 3) cx.push(spec, `space after '${(words[i] ?? "").slice(-40)}'`, "medium", { want: w, got: h, delta: r2(off2) }, { unit: "px", note: "px more than the font's own space, as measured between the words", ...matchedByOf(n) });
    });
  }
  const indent2 = got.indent, by = spec.indent ?? 0;
  const theirs = new Map(spec.indents ?? []), ours = new Map(indent2?.more ?? []);
  for (const line of indent2 ? [.../* @__PURE__ */ new Set([...theirs.keys(), ...ours.keys()])].sort((a, b) => a - b).slice(0, 3) : []) {
    const w = theirs.get(line) ?? 0, h = ours.get(line) ?? 0;
    cx.fieldsChecked++;
    if (Math.abs(w - h) > TOLERANCE.position) cx.push(spec, `indent after line break ${line}`, "medium", { want: w, got: h, delta: r2(Math.abs(w - h)) }, { unit: "px", ...matchedByOf(n) });
  }
  if (!indent2 || indent2.oneLine && by === 0) return;
  cx.fieldsChecked++;
  if (Math.abs(by - indent2.px) > TOLERANCE.position) cx.push(spec, "first line's indent", "medium", { want: by, got: indent2.px, delta: r2(Math.abs(by - indent2.px)) }, { unit: "px", ...matchedByOf(n) });
}
var SPACE_TOLERANCE = 0.3;
function viewportOf(measured) {
  const ok2 = (w, h) => num(w) && num(h) && w > 0 && h > 0 ? { w, h } : null;
  const page = measured.page;
  if (isPageOverflow(page)) {
    const v = ok2(page.viewport.w, page.viewport.h);
    if (v) return v;
  }
  const vp = measured.viewport;
  if (typeof vp === "string") {
    const m = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/.exec(vp.trim());
    return m ? ok2(Number(m[1]), Number(m[2])) : null;
  }
  return isJsonObject(vp) ? ok2(vp.w ?? vp.width, vp.h ?? vp.height) : null;
}
function checkPlacement(cx, n) {
  const { frameOf, deltas, placementGaps, probeFrames, multiFrame, measured } = cx;
  const { spec, got, zeroAtRest } = n;
  const fr = frameOf(spec);
  if (fr.nodeId !== void 0 && spec.nodeId === fr.nodeId) return;
  const bx = got;
  if (num(fr.w) && num(fr.h)) {
    const BOX_KEYS = ["x", "y", "width", "height"];
    const missing = BOX_KEYS.filter((k) => bx[k] === void 0 || bx[k] === null);
    const unread = BOX_KEYS.filter((k) => bx[k] !== void 0 && bx[k] !== null && !num(bx[k]));
    if (missing.length) placementGaps.set(String(spec.nodeId), { absent: true, why: `the probe did not report ${missing.join("/")} (placement is derived from the box)` });
    else if (unread.length) placementGaps.set(String(spec.nodeId), { absent: false, why: `could not read ${unread.join("/")} as px numbers (placement is derived from the box)` });
  }
  if (num(fr.w) && num(fr.h) && (num(bx.x) || num(bx.y))) {
    const w = num(bx.width) ? bx.width : 0, h = num(bx.height) ? bx.height : 0;
    const tol = TOLERANCE.position;
    const fitsDesign = (!num(spec.width) || spec.width <= fr.w + 2 * tol) && (!num(spec.height) || spec.height <= fr.h + 2 * tol);
    const inDesign = fitsDesign && (!num(spec.x) || spec.x >= -tol && spec.x + (spec.width || 0) <= fr.w + tol) && (!num(spec.y) || spec.y >= -tol && spec.y + (spec.height || 0) <= fr.h + tol);
    const out = [];
    const over = [];
    let bottomOnly = true;
    if (num(bx.y) && bx.y + h > fr.h + tol) {
      out.push(`bottom edge at y=${r2(bx.y + h)} in a ${fr.h}-high frame`);
      over.push(bx.y + h - fr.h);
    }
    if (num(bx.y) && bx.y < -tol) {
      out.push(`top edge at y=${r2(bx.y)}`);
      over.push(-bx.y);
      bottomOnly = false;
    }
    if (num(bx.x) && bx.x + w > fr.w + tol) {
      out.push(`right edge at x=${r2(bx.x + w)} in a ${fr.w}-wide frame`);
      over.push(bx.x + w - fr.w);
      bottomOnly = false;
    }
    if (num(bx.x) && bx.x < -tol) {
      out.push(`left edge at x=${r2(bx.x)}`);
      over.push(-bx.x);
      bottomOnly = false;
    }
    if (inDesign && out.length && !zeroAtRest) {
      const pf = probeFrames.find((f) => f.nodeId === fr.nodeId) ?? (!multiFrame && probeFrames.length === 1 ? probeFrames[0] : void 0);
      const pageGrew = !!pf && (pf.via === "viewport" || isJsonObject(pf.rect) && num(pf.rect.h) && pf.rect.h > fr.h + tol);
      const belowFoldRule = bottomOnly && pageGrew && !spec.absolute && !spec.fixed && !multiFrame;
      const rr = pf && pf.via !== "viewport" && isJsonObject(pf.rect) && num(pf.rect.w) && num(pf.rect.h) && num(pf.rect.x) && num(pf.rect.y) ? { x: pf.rect.x, y: pf.rect.y, w: pf.rect.w, h: pf.rect.h } : null;
      const vp = viewportOf(measured);
      const inRendered = rr !== null && vp !== null && (rr.w > fr.w + tol || rr.h > fr.h + tol) && num(bx.x) && bx.x >= -tol && bx.x + w <= rr.w + tol && rr.x + bx.x >= -tol && rr.x + bx.x + w <= vp.w + tol && num(bx.y) && bx.y >= -tol && bx.y + h <= rr.h + tol && rr.y + bx.y >= -tol && rr.y + bx.y + h <= vp.h + tol;
      const belowFold = belowFoldRule && !inRendered;
      deltas.push({
        severity: belowFold || inRendered ? "medium" : "high",
        nodeId: spec.nodeId,
        name: spec.name,
        ...ifDefined("path", spec.path),
        field: "placement",
        expected: "inside the frame",
        actual: out.join(", "),
        delta: r2(Math.max(...over)),
        // px past the frame (no `unit`: `actual` is prose, printed as-is)
        note: belowFold ? "below the fold: the page renders taller than the design's frame and this node sits past its bottom edge \u2014 reachable by scrolling; accept it (verify-screen --accept) if the longer page is intended" : inRendered && rr ? `outside the designed ${fr.w}\xD7${fr.h} frame but inside the frame as rendered (${r2(rr.w)}\xD7${r2(rr.h)}): the frame itself renders larger (its width/height delta) \u2014 this node is within the rendered frame and the viewport, not past either edge; fix the frame's size and this goes with it` : "the design places this node inside the frame; the build renders it outside, where the user cannot see it without scrolling"
      });
    }
  }
}
function checkMatchSize(cx, n) {
  const { frameOf, deltas } = cx;
  const { spec, matchedBy, got, isText, onLeaf, inline, firstDelta } = n;
  const own = deltas.slice(firstDelta);
  let sizeRow;
  if (!isText && !onLeaf && !inline) {
    const ew = num(spec.width) ? spec.width : null, eh = num(spec.height) ? spec.height : null;
    const mw = cssPx(got.width), mh = cssPx(got.height);
    const off2 = (e, m) => e !== null && m !== null && Math.abs(m - e) >= 8 && (Math.min(e, m) <= 0 || Math.max(m / e, e / m) >= 2);
    const frameRoot = spec.nodeId === frameOf(spec).nodeId;
    const growOnlyW = spec.sizing?.w === "hug" && ew !== null && mw !== null && mw > ew;
    const growOnlyH = (spec.sizing?.h === "hug" || frameRoot) && eh !== null && mh !== null && mh > eh;
    const rawW = off2(ew, mw), rawH = off2(eh, mh);
    if (rawW && (!growOnlyW || rawH) || rawH && (!growOnlyH || rawW)) {
      const dist = Math.max(ew !== null && mw !== null ? Math.abs(mw - ew) : 0, eh !== null && mh !== null ? Math.abs(mh - eh) : 0);
      sizeRow = {
        severity: "medium",
        nodeId: spec.nodeId,
        name: spec.name,
        ...ifDefined("path", spec.path),
        field: "match (size)",
        expected: [ew, eh],
        actual: [mw, mh],
        delta: r2(dist),
        unit: "px",
        ...ifDefined("matchedBy", matchedBy !== "id" ? matchedBy || void 0 : void 0),
        note: `the matched element is far from the design's size \u2014 likely the wrong element (a wrapper, a page root, a neighbour); this node's other deltas are capped at low. Tag the element the design means, or accept the match (verify-screen --accept --field "match (size)")`
      };
      deltas.push(sizeRow);
    }
  }
  return { own, sizeRow };
}
function controlRows(cx) {
  const arrows = Array.isArray(cx.expectation.arrows) ? cx.expectation.arrows : [], drawn = new Set(arrows.map((a) => a.in));
  for (const a of arrows) {
    const c = cx.controls.get(a.in), of = { nodeId: a.nodeId, name: a.name, path: a.path };
    if (!c) {
      cx.gap(of, "arrow", "the control it is on was not found on the page");
      continue;
    }
    if (c.arrow) continue;
    cx.fieldsChecked++;
    cx.push(of, "arrow", "high", { want: c.tag === "textarea" ? "a resize handle" : "an arrow", got: null, delta: null }, { note: `the <${c.tag}> on the page draws none` });
  }
  for (const c of cx.controls.values()) {
    const spec = cx.specById.get(c.nodeId), layer = spec ?? cx.wrappers.get(c.nodeId);
    const of = { nodeId: c.nodeId, name: layer?.name ?? c.tag, ...ifDefined("path", layer?.path) };
    if (c.arrow) cx.unverifiable.push({ nodeId: of.nodeId, name: of.name, field: "arrow", expected: null, why: `the ${c.tag === "textarea" ? "resize handle" : "arrow"} the browser draws on this <${c.tag}> ${drawn.has(c.nodeId) ? "is a picture in the capture: not compared" : "has no layer"} \u2014 check it by eye` });
    if (spec?.type === "TEXT") continue;
    if (typeof c.why === "string") cx.gap(of, "text", c.why);
    else if (c.picture && spec?.assetIdentity) continue;
    else if (c.picture) cx.unverifiable.push({ nodeId: of.nodeId, name: of.name, field: "picture", expected: null, why: `what this <${c.tag}> draws itself is a picture in the capture: its box is compared, the picture is not \u2014 check it by eye` });
    else if (typeof c.shows === "string") {
      if (c.texts.length) continue;
      cx.fieldsChecked++;
      if (normText(c.shows)) cx.push(of, "text", "high", { want: null, got: c.shows, delta: null }, { note: `the <${c.tag}> shows these words, its layer has no text` });
    }
  }
}
function capSeverity(cx, n, own, sizeRow) {
  const { matchCapOf } = cx;
  const { spec, rawMatch } = n;
  const canon = MATCH_SYNONYM[rawMatch] ?? rawMatch;
  const cap = rawMatch === "" || NO_CAP.has(canon) ? null : MEDIUM_CAP.has(canon) ? "medium" : "low";
  if (cap) matchCapOf.set(String(spec.nodeId), cap);
  for (const d of [...own, ...sizeRow ? [sizeRow] : []]) {
    let sev = d.severity;
    const why = [];
    const by = [];
    if (sizeRow && d !== sizeRow && SEVERITY_RANK[sev] < SEVERITY_RANK.low) {
      sev = "low";
      by.push("size");
      why.push("capped at low: the matched element's size is far from the design's (see match (size))");
    }
    if (cap && SEVERITY_RANK[d.severity] < SEVERITY_RANK[cap]) by.push("match");
    if (cap && SEVERITY_RANK[sev] < SEVERITY_RANK[cap]) {
      sev = cap;
      why.push(`capped at ${cap}: matched by ${rawMatch}${canon === rawMatch && !CANONICAL_MATCH.has(canon) ? " (not a canonical matchedBy)" : ""}, not by its data-dt-node tag \u2014 the element measured may not be the one the design means`);
    }
    if (sev !== d.severity) {
      d.cappedFrom = d.severity;
      d.cappedBy = by;
      d.severity = sev;
      d.note = d.note ? `${d.note}; ${why.join("; ")}` : why.join("; ");
    }
  }
}
function pageOverflowOf(cx) {
  const { expectation, measured, deltas } = cx;
  const pageRaw = measured.page;
  const page = isPageOverflow(pageRaw) ? pageRaw : void 0;
  const pageNotes = [];
  if (pageRaw !== void 0 && !page) pageNotes.push("measured.page is not a page overflow block; ignored (page overflow: not measured)");
  const rootF = expectation.frame || {};
  let pageOverflow = "not measured";
  if (page) {
    const over = page.scrollWidth - page.clientWidth;
    if (!num(rootF.w) || Math.abs(page.viewport.w - rootF.w) > 1) {
      pageOverflow = "not at design width";
      pageNotes.push(`page overflow was measured at a ${page.viewport.w}px viewport${num(rootF.w) ? `, the design is ${rootF.w}px wide` : " and the expectation states no frame width"} \u2014 not judged (measure at the design width)`);
    } else if (rootF.scroll === "horizontal" || rootF.scroll === "both") pageOverflow = "designed to scroll";
    else if (over <= 1) pageOverflow = "ok";
    else if (!page.scrollable) {
      pageOverflow = "clipped";
      pageNotes.push(`the page is ${page.scrollWidth}px wide in a ${page.clientWidth}px viewport but its root clips it (overflow-x: ${page.overflowX}) \u2014 content past the right edge cannot be scrolled to`);
    } else {
      pageOverflow = "overflows";
      const widest = page.offenders.slice(0, 3).map((o) => `${o.dt ? `\`${o.dt}\` ` : ""}${o.path} \u2192 ${r2(o.right)}px`).join(", ");
      if (typeof rootF.nodeId === "string") {
        deltas.push({
          severity: "high",
          nodeId: rootF.nodeId,
          ...ifDefined("name", rootF.name),
          field: "overflowX",
          expected: page.clientWidth,
          actual: page.scrollWidth,
          delta: r2(over),
          unit: "px",
          note: `the page scrolls sideways at the design width${widest ? ` (widest: ${widest})` : ""} \u2014 accept it (verify-screen --accept --node ${rootF.nodeId} --field overflowX) only if intended`
        });
      }
    }
    const probeNotedQuirks = Array.isArray(measured.notes) && measured.notes.some((n) => typeof n === "string" && n.includes("quirks mode"));
    if (page.compatMode && page.compatMode !== "CSS1Compat" && !probeNotedQuirks) pageNotes.push(`the page renders in quirks mode (document.compatMode ${page.compatMode}) \u2014 its overflow is measured off <body>`);
  }
  return { pageNotes, rootF, pageOverflow };
}
function typographyNotes(cx) {
  const { deltas, typographyOn } = cx;
  const addNote = (d, note) => {
    d.note = d.note ? `${d.note}; ${note}` : note;
  };
  const typoLabels = new Set(PROPERTIES.filter((p) => p.typography).flatMap((p) => p.shapes.map((s) => s.label)));
  for (const d of deltas) {
    const tag = typographyOn.get(String(d.nodeId));
    if (tag && typoLabels.has(d.field)) addNote(d, `typography read from a <${tag}>, not the text run \u2014 if the text sits in a child element, measure that element (the shipped probe does, and says textFrom)`);
  }
}
function idsNotInExpectation(cx) {
  const { expectation, hiddenSet, byId, expectedIds, viaSharedPath } = cx;
  const knownIds = /* @__PURE__ */ new Set([...expectedIds, ...hiddenSet, ...[expectation.frame, ...expectation.frames || []].map((f) => f && f.nodeId).filter((id) => typeof id === "string")]);
  for (const id of expectedIds) {
    const alt = viaSharedPath(id);
    if (alt) knownIds.add(alt);
  }
  const measuredIdsNotInExpectation = [...byId.keys()].filter((id) => !knownIds.has(id));
  return { measuredIdsNotInExpectation };
}
function foreignTagsOf(cx, g) {
  const { measured, specs, expectedIds } = cx;
  const { measuredIdsNotInExpectation } = g;
  const tniRaw = measured.tagsNotInExpectation;
  const tni = isJsonObject(tniRaw) && typeof tniRaw.count === "number" && Array.isArray(tniRaw.ids) ? { count: tniRaw.count, ids: tniRaw.ids.filter(isJsonObject).map((r) => r.id).filter((x) => typeof x === "string") } : null;
  const foreignListed = [.../* @__PURE__ */ new Set([...tni ? tni.ids : [], ...measuredIdsNotInExpectation])];
  const foreignTotal = (tni ? Math.max(tni.count, tni.ids.length) : 0) + measuredIdsNotInExpectation.filter((id) => !(tni && tni.ids.includes(id))).length;
  const expectedSuffixes = new Set([...expectedIds].map(idSuffix).filter((x) => x !== null));
  const aliasIds = new Set(specs.flatMap((sp) => sp.aliases || []));
  const foreignClass = (id) => {
    const sf = idSuffix(id);
    return sf !== null && expectedSuffixes.has(sf) ? "prefixDrift" : aliasIds.has(id) ? "alias" : "unknown";
  };
  const prefixDrift = foreignListed.filter((id) => foreignClass(id) === "prefixDrift").length;
  const aliasTags = foreignListed.filter((id) => foreignClass(id) === "alias").length;
  const foreignTags = foreignTotal > 0 ? {
    total: foreignTotal,
    prefixDrift,
    alias: aliasTags,
    unknown: foreignTotal - prefixDrift - aliasTags,
    sample: [...foreignListed.filter((id) => foreignClass(id) === "unknown"), ...foreignListed.filter((id) => foreignClass(id) !== "unknown")].slice(0, 5)
  } : void 0;
  return { foreignTags };
}
function fieldsNeverMeasuredOf(cx) {
  const { unknownKeys, census } = cx;
  const fieldsNeverMeasured = [];
  for (const [key, c] of census) {
    if (PROPERTIES.some((p) => p.optional && p.shapes.some((s) => s.census === key))) continue;
    if (c.expected > 0 && c.present === 0) {
      const hinted = [...unknownKeys.keys()].filter((k) => KEY_HINTS[k] === key);
      fieldsNeverMeasured.push({ field: key, expectedOn: c.expected, measuredOn: 0, ...hinted.length ? { probeSent: hinted } : {} });
    }
  }
  return { fieldsNeverMeasured };
}
function componentEvidence(cx) {
  const { expectation, measured, opts, hiddenSet, byId, viaSharedPath } = cx;
  const comps = [...Array.isArray(measured.components) ? measured.components : [], ...Array.isArray(opts.components) ? opts.components : []];
  const reported = comps.filter((c) => c && c.present !== false);
  const namesSeen = new Set(reported.map((c) => String(c.setName || c.name || c)));
  const idsSeen = /* @__PURE__ */ new Set([...reported.map((c) => c.nodeId).filter(Boolean).map(String), ...byId.keys()]);
  const bySet = /* @__PURE__ */ new Map();
  for (const i of expectation.instances || []) {
    if (hiddenSet.has(String(i.nodeId))) continue;
    const k = i.setName || i.name;
    const e = getOrInit(bySet, k, () => ({ setName: k, ...ifDefined("setKey", i.setKey), nodeIds: [], instances: 0 }));
    e.instances++;
    e.nodeIds.push(i.nodeId);
  }
  const untaggedInstanceSets = [];
  let setsViaSharedPath = 0;
  for (const [k, v] of bySet) {
    if (namesSeen.has(k) || v.nodeIds.some((id) => idsSeen.has(String(id)))) continue;
    if (v.nodeIds.some((id) => viaSharedPath(id))) {
      setsViaSharedPath++;
      continue;
    }
    untaggedInstanceSets.push(v);
  }
  return { comps, bySet, untaggedInstanceSets, setsViaSharedPath };
}
function sharedShellOf(cx, g) {
  const { expectation, hiddenSet, specs, matchKind, plan: { anchors: anchors2 }, folded } = cx;
  const { untaggedInstanceSets } = g;
  const visibleInstances = (expectation.instances || []).filter((i) => !hiddenSet.has(String(i.nodeId)));
  const instanceById = new Map(visibleInstances.map((i) => [String(i.nodeId), i]));
  const outermostOf = (id) => {
    const outer = id.startsWith("I") && id.includes(";") ? id.slice(1, id.indexOf(";")) : id;
    return instanceById.has(outer) ? outer : null;
  };
  const foldedIds = new Set(folded.map((f) => f.nodeId));
  const shellGroups = /* @__PURE__ */ new Map();
  for (const sp of specs) {
    const id = String(sp.nodeId);
    const outer = outermostOf(id);
    if (!outer || foldedIds.has(id)) continue;
    const g2 = getOrInit(shellGroups, outer, () => ({ expected: 0, measured: 0, viaOther: false }));
    g2.expected++;
    const how = matchKind.get(id);
    if (how !== void 0) g2.measured++;
    if (how === "tag-shared-path" || how === "tag-alias" || how === "shared-component-path") g2.viaOther = true;
  }
  const shellIds = new Set([...shellGroups].filter(([id, g2]) => g2.viaOther || anchors2[id] && anchors2[id].shared === true).map(([id]) => id));
  const sharedShell = shellIds.size ? (() => {
    const rows = [...shellIds].map((id) => {
      const i = instanceById.get(id);
      const g2 = shellGroups.get(id);
      return { nodeId: id, name: i ? i.name : id, ...ifDefined("setName", i && i.setName), expected: g2 ? g2.expected : 0, measured: g2 ? g2.measured : 0 };
    });
    return { instances: rows, expected: rows.reduce((a, r) => a + r.expected, 0), measured: rows.reduce((a, r) => a + r.measured, 0) };
  })() : void 0;
  const untaggedInstanceSetsInShell = untaggedInstanceSets.filter((v) => shellIds.size > 0 && v.nodeIds.every((id) => {
    const o = outermostOf(String(id));
    return o !== null && shellIds.has(o);
  }));
  const untaggedOnScreen = untaggedInstanceSets.filter((v) => !untaggedInstanceSetsInShell.includes(v));
  return { sharedShell, untaggedInstanceSetsInShell, untaggedOnScreen };
}
function componentsAbsentOf(g) {
  const { comps, bySet } = g;
  const componentsAbsent = [];
  for (const c of comps.filter((c2) => c2 && c2.present === false)) {
    const set = [...bySet.values()].find((v) => v.setName === (c.setName || c.name) || c.nodeId !== void 0 && v.nodeIds.includes(c.nodeId));
    if (set) componentsAbsent.push({ setName: set.setName, nodeIds: set.nodeIds, ...ifDefined("detail", c.detail || c.note) });
  }
  return { componentsAbsent };
}
function runIntegrity(cx) {
  const { measured, opts } = cx;
  const st = opts.status && opts.status.status !== "v1" ? opts.status.status : null;
  const bound = bindMeasured({ expectationSha256: opts.expectationSha256, measured, measuredSha256: opts.measuredSha256, run: st });
  const has = (k) => bound.find((r) => r.kind === k);
  const integrity = [];
  const otherExp = has("other-expectation"), noExp = has("no-expectation");
  let otherMeasured;
  if (otherExp) integrity.push(`${measuredText(otherExp)} \u2014 re-measure`);
  if (noExp) integrity.push(`${measuredText(noExp)} \u2014 nothing ties these numbers to this design; re-measure with the shipped probe`);
  if (measured.mode !== "static-only" && !sameEmulation(cx.expectation.emulate, measured.emulate))
    integrity.push(`the page was measured in ${emulationText(measured.emulate)}, but the expectation asks for ${emulationText(cx.expectation.emulate)}: re-measure`);
  for (const r of opts.codeReasons ?? []) integrity.push(codeText(r));
  const measuredRun = typeof measured.runId === "string" && measured.runId ? measured.runId : void 0;
  const screen = opts.status?.screen;
  const S = screen !== void 0 ? shellArg(screen) : "<Layer>__<id>";
  if (measuredRun !== void 0 && opts.status !== void 0 && (st === null || has("other-run"))) {
    integrity.push(`the measured file was taken in run ${measuredRun}, but ${st ? `${opts.status ? opts.status.file : "the status"} is run ${st.runId}` : opts.status && opts.status.status === "v1" ? `${opts.status.file} is an older hand-written status` : "no status file was found"} \u2014 ${INTEGRITY_PHRASES.unrecorded}; ${!st ? `record it with --status ${S} --phase measured --run ${measuredRun}, or re-measure` : st.phase === "done" ? "measure again" : TERMINAL_PHASES.includes(st.phase) ? `measure again (a record of run ${measuredRun} now would hide run ${st.runId}'s ${st.phase} outcome)` : `run ${st.runId} is the current run \u2014 re-measure in it (never record run ${measuredRun} over it)`}`);
  } else if (st) {
    const stFile = opts.status ? opts.status.file : "status.json";
    const record = measuredRun === void 0 && TERMINAL_PHASES.includes(st.phase) ? ` \u2014 a measured file that names no run is tied to a run by recording it: --status ${S} --phase starting --new-run, then --status ${S} --phase measured --run <id>` : "";
    if (!MEASURED_PHASES.includes(st.phase)) integrity.push(`${stFile} (run ${st.runId}, rev ${st.rev}) is at phase ${st.phase} ${INTEGRITY_PHRASES.unfinished}${st.detail ? ` (${st.detail})` : ""}`);
    else if ((otherMeasured = has("other-measured")) !== void 0)
      integrity.push(`${measuredText(otherMeasured, stFile)} \u2014 measured again outside run ${st.runId}?${record}`);
    else if (measuredRun === void 0 && !st.measuredSha256)
      integrity.push(`${stFile} (run ${st.runId}, phase ${st.phase}) records no measured file, and this one names no run \u2014 nothing ties it to that run${record}`);
  }
  return { st, integrity, measuredRun };
}
function interactionEvidence(cx, g) {
  const { expectation, measured, opts, hiddenSet } = cx;
  const { st, integrity, measuredRun } = g;
  const measuredRows = Array.isArray(measured.interactions) ? measured.interactions : [];
  const allEvidence = [...measuredRows, ...Array.isArray(opts.interactions) ? opts.interactions : []];
  const probeBound = isProbeIdentity(measured.probe) && measuredRun !== void 0 && st !== null && st.runId === measuredRun && !!st.measuredSha256 && st.measuredSha256 === opts.measuredSha256 && integrity.length === 0;
  const fromMeasured = new Set(measuredRows);
  const probeRows = /* @__PURE__ */ new Map();
  const exercised = /* @__PURE__ */ new Map();
  let interactionEvidenceOnHidden = 0;
  const expectedKeys = new Set((expectation.interactions || []).map((i) => String(i.nodeId) + "|" + i.trigger));
  for (const r of allEvidence) {
    if (!r || r.nodeId == null) continue;
    if (hiddenSet.has(String(r.nodeId))) {
      interactionEvidenceOnHidden++;
      continue;
    }
    const key = String(r.nodeId) + "|" + String(r.trigger || "on_click").toLowerCase();
    if (probeBound && fromMeasured.has(r)) {
      if (r.cut !== "budget") probeRows.set(key, r);
      continue;
    }
    exercised.set(key, r);
  }
  return { measuredRows, allEvidence, probeBound, probeRows, exercised, interactionEvidenceOnHidden, expectedKeys };
}
function gradeInteractions(cx, g) {
  const { expectation, measured, plan, hiddenSet, inputNotes, reopened, unused } = cx;
  const { pageNotes, measuredRows, probeBound, probeRows, exercised } = g;
  const exportSha = expectation.exportContentSha256;
  inputNotes.push(...pageNotes);
  if (expectation.tolerance && isJsonObject(expectation.tolerance) && expectation.tolerance.textInk === void 0)
    inputNotes.push("expectation written by an older verify-screen (TEXT box widths, no aliases) \u2014 re-run --expect");
  const designed = (expectation.interactions || []).filter((i) => !hiddenSet.has(String(i.nodeId)));
  const scopes = descopeRound(plan.descopes, designed, exportSha);
  inputNotes.push(...scopes.notes);
  reopened.push(...scopes.reopened);
  if (!probeBound && isProbeIdentity(measured.probe) && measuredRows.length)
    inputNotes.push("the measured file's interaction rows are not run-bound (no finished run's status names this measured file) \u2014 graded as agent evidence");
  const interactions = designed.map((i) => {
    const key = String(i.nodeId) + "|" + i.trigger;
    const p = probeRows.get(key), a = exercised.get(key);
    const gapsOf = (h) => h && h.ok === true && h.result !== "not-probed" ? evidenceGaps(h, i.action) : null;
    const act = String(i.action).toLowerCase();
    const needsInside = !!i.destinationId && (act === "overlay" || act === "swap");
    const pGaps = gapsOf(p);
    const pInside = !needsInside || !!p && !!p.destination && p.destination.inside === true && p.destination.nodeId === i.destinationId;
    const pPass = pGaps !== null && pGaps.length === 0 && pInside;
    const hit = p && pPass ? p : a ?? p;
    const fromProbe = !!hit && hit === p;
    const insideMiss = fromProbe && pGaps !== null && pGaps.length === 0 && !pInside;
    const gaps = fromProbe ? insideMiss ? [] : pGaps : gapsOf(hit);
    const worked = fromProbe ? pPass : gaps !== null && gaps.length === 0;
    const overridden = fromProbe && pPass && a && !(a.ok === true && (gapsOf(a) ?? []).length === 0) ? `agent row ok: ${a.ok === void 0 ? "(none)" : String(a.ok)}${a.detail ? ` \u2014 ${a.detail}` : ""}` : void 0;
    if (overridden) inputNotes.push(`${i.nodeId} (${i.trigger}): the run-bound probe's pass overrides the agent's row (${overridden})`);
    const row = {
      nodeId: i.nodeId,
      name: i.name,
      trigger: i.trigger,
      ...ifDefined("action", i.action),
      ...ifDefined("destinationId", i.destinationId),
      ...i.destinationExported === false ? { destinationExported: false } : {},
      ...i.source === "plan" ? { source: "plan", ...ifDefined("expect", i.expect) } : {}
    };
    const str3 = (v) => typeof v === "string" && v ? v : void 0;
    const said = hit ? {
      ...ifDefined("outcome", typeof hit.outcome === "string" ? hit.outcome : void 0),
      ...ifDefined("navEvents", typeof hit.navEvents === "number" ? hit.navEvents : void 0),
      ...probeBound ? { evidenceFrom: fromProbe ? "probe" : "agent" } : {},
      ...ifDefined("activation", str3(hit.activation)),
      ...ifDefined("detectedBy", str3(hit.detectedBy)),
      ...ifDefined("revealedBy", str3(hit.revealedBy)),
      ...ifDefined("overridden", overridden)
    } : {};
    const saidBy = fromProbe ? "probe said" : "agent evidence said";
    const noHover = expectation.emulate?.mobile === true && HOVER_TRIGGERS.has(String(i.trigger).toLowerCase());
    const byMouse = expectation.emulate?.mobile === true && !noHover && hit?.ok === true && hit.result !== "not-probed" ? [...String(hit.activation).toLowerCase() === "mouse" ? ["taken with a mouse"] : [], ...str3(hit.revealedBy) !== void 0 ? [`reached by a hover (on ${hit.revealedBy})`] : []].join(" and ") : "";
    const scoped = scopes.descopeOf(i);
    if (scoped) return Object.assign(row, {
      result: "descoped",
      detail: `descoped by ${scoped.decidedBy} (${scoped.decidedAt}): ${scoped.reason}`,
      ...worked && !noHover && !byMouse ? { note: "descoped but works \u2014 the probe drove it successfully; drop the descope?" } : {}
    });
    if (i.destinationExported === false && (!worked || noHover || byMouse)) return Object.assign(
      row,
      { result: "undesigned", detail: `destination ${i.destinationId} is not in this Figma file's export \u2014 nothing designed to check it against${hit && hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}` }
    );
    if (noHover) return Object.assign(row, { result: "not-probed", detail: `${NOT_ON_TOUCH}${hit && hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}` });
    if (hit && byMouse) return Object.assign(row, { result: "not-probed", detail: `${NOT_BY_MOUSE(byMouse)}${hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}`, ...ifDefined("selector", hit.selector), ...said });
    if (!hit) return Object.assign(row, { result: "not-probed", detail: "no probe result for this node and trigger" });
    const count2 = Number(hit.selectorCount);
    if (hit.result === "not-probed" || hit.ok === null || hit.ok === void 0) return Object.assign(row, { result: "not-probed", ...ifDefined("detail", hit.detail), ...probeBound ? said : {} });
    if (hit.ok === false) return Object.assign(row, { result: "fail", ...ifDefined("detail", hit.detail), ...ifDefined("selector", hit.selector), ...said });
    if (insideMiss) {
      return Object.assign(row, {
        result: "not-probed",
        detail: `probe pass without the destination tag inside the opened element \u2014 tag the root of what opens with data-dt-node="${i.destinationId}"${p && p.destination ? ` (the probe found ${p.destination.count} element(s) tagged ${p.destination.nodeId}, none inside it)` : ""}${hit.detail ? `; probe said: ${hit.detail}` : ""}`,
        ...ifDefined("selector", hit.selector),
        ...said
      });
    }
    if (!worked || !hit.selector) {
      return Object.assign(row, {
        result: "not-probed",
        detail: `reported ok without evidence \u2014 ${(gaps || []).join("; ")}${hit.detail ? `; ${saidBy}: ${hit.detail}` : ""}`,
        ...ifDefined("selector", hit.selector),
        ...said
      });
    }
    return Object.assign(row, { result: "pass", ...ifDefined("detail", hit.detail), selector: hit.selector, selectorCount: count2, ...said });
  });
  const interactionsFailed = interactions.filter((i) => i.result === "fail");
  const interactionsNotProbed = interactions.filter((i) => i.result === "not-probed");
  const interactionsPassed = interactions.filter((i) => i.result === "pass");
  const interactionsUndesigned = interactions.filter((i) => i.result === "undesigned");
  const interactionsDescoped = interactions.filter((i) => i.result === "descoped");
  unused.push(...scopes.unused);
  return { exportSha, interactions, interactionsFailed, interactionsNotProbed, interactionsPassed, interactionsUndesigned, interactionsDescoped };
}
function unmatchedEvidence(cx, g) {
  const { expectation, hiddenSet, specs } = cx;
  const { allEvidence, expectedKeys } = g;
  const unexpectedRows = allEvidence.filter((r) => r && r.nodeId != null && !hiddenSet.has(String(r.nodeId)) && !expectedKeys.has(String(r.nodeId) + "|" + String(r.trigger || "on_click").toLowerCase()));
  const unexpectedInteractionEvidence = unexpectedRows.length;
  const designed = (expectation.interactions || []).filter((i) => !hiddenSet.has(String(i.nodeId)));
  const specAnc = new Map(specs.map((sp) => [String(sp.nodeId), sp.ancestorIds || []]));
  const unmatchedInteractionEvidence = [];
  const unmatchedSeen = /* @__PURE__ */ new Set();
  for (const r of unexpectedRows) {
    const nodeId = String(r.nodeId), trigger = String(r.trigger || "on_click");
    const key = nodeId + "|" + trigger.toLowerCase();
    if (unmatchedSeen.has(key)) continue;
    unmatchedSeen.add(key);
    const bare = trigger.toLowerCase().replace(/\s*[(:[].*$/, "").trim();
    const sameNode = designed.filter((i) => String(i.nodeId) === nodeId);
    const exact = sameNode.find((i) => i.trigger === bare);
    const kin = designed.find((i) => i.trigger === bare && (specAnc.get(String(i.nodeId)) || []).includes(nodeId)) ?? designed.find((i) => i.trigger === bare && (specAnc.get(nodeId) || []).includes(String(i.nodeId)));
    const hint = exact ? `use the expectation's trigger \`${exact.trigger}\` verbatim (not \`${trigger}\`)` : sameNode.length ? `this node's designed trigger is ${sameNode.map((i) => `\`${i.trigger}\``).join(" / ")}, not \`${trigger}\`` : kin ? `${(specAnc.get(String(kin.nodeId)) || []).includes(nodeId) ? "an ancestor" : "a descendant"} of the designed \`${kin.nodeId}\` ${kin.name || ""} (${kin.trigger}) \u2014 report the result under the designed node's id`.replace("  (", " (") : void 0;
    unmatchedInteractionEvidence.push({ nodeId, trigger, ...ifDefined("hint", hint) });
  }
  return { unexpectedInteractionEvidence, unmatchedInteractionEvidence };
}
function inferredRows(cx, g) {
  const { measured, opts, specs, undrawnStates, inputNotes } = cx;
  const { interactions } = g;
  const inferred = [];
  let inferredHead = 0, inferredUndesigned = 0;
  for (const i of interactions) {
    if (i.source === "plan" || i.destinationExported === false) {
      if (i.result === "undesigned") inferredUndesigned++;
      else inferredHead++;
    }
    if (i.source === "plan") inferred.push({
      kind: "plan-interaction",
      nodeId: i.nodeId,
      ...ifDefined("name", i.name),
      trigger: i.trigger,
      built: i.result,
      why: `declared by the plan (expect ${i.expect ?? "?"}) \u2014 the export carries no prototype link for it; graded as an interaction, but what it does was never drawn`
    });
    if (i.destinationExported === false) inferred.push({
      kind: "undesigned-interaction",
      nodeId: i.nodeId,
      ...ifDefined("name", i.name),
      trigger: i.trigger,
      built: i.result,
      why: `its destination ${i.destinationId ?? "?"} was never exported \u2014 what it opens is the build's own reading of the design`
    });
  }
  const undrawnBy = /* @__PURE__ */ new Map();
  for (const u of undrawnStates) {
    undrawnBy.set(u.state, (undrawnBy.get(u.state) ?? 0) + 1);
    inferredHead++;
    inferred.push({
      kind: "undrawn-state",
      nodeId: u.spec.nodeId,
      ...ifDefined("name", u.spec.name),
      state: u.state,
      why: `measured in its ${u.state} state, but the design draws no ${u.state} state for this node \u2014 the build's ${u.state} look is its own (not compared)`
    });
  }
  for (const [st0, n] of undrawnBy) inputNotes.push(`states.${st0} measured on ${n} node(s) whose design draws no ${st0} state \u2014 not compared (listed under Inferred, not designed)`);
  const specName = new Map(specs.map((sp) => [String(sp.nodeId), sp.name]));
  const unknownIds = /* @__PURE__ */ new Set();
  const agentRows = (raw, from) => {
    if (raw === void 0) return;
    if (!Array.isArray(raw)) {
      inputNotes.push(`${from} inferred is not a list of {nodeId?, state, built, why?}; ignored`);
      return;
    }
    raw.forEach((r, k) => {
      const bad = () => {
        inputNotes.push(`${from} inferred[${k}] is not {nodeId?, state, built, why?} (state and built: non-empty strings); ignored`);
      };
      if (!isJsonObject(r)) return bad();
      const { nodeId, state: rs, built, why } = r;
      if (typeof rs !== "string" || !rs.trim() || typeof built !== "string" || !built.trim() || nodeId !== void 0 && typeof nodeId !== "string" || why !== void 0 && typeof why !== "string") return bad();
      if (nodeId !== void 0 && !specName.has(nodeId)) unknownIds.add(nodeId);
      inferredHead++;
      inferred.push({
        kind: "agent",
        ...ifDefined("nodeId", nodeId),
        ...ifDefined("name", nodeId !== void 0 ? specName.get(nodeId) : void 0),
        state: rs.trim(),
        built: built.trim(),
        why: why !== void 0 && why.trim() ? why.trim() : "reported by the verifier: built, but the design draws no such state"
      });
    });
  };
  agentRows("inferred" in measured ? measured.inferred : void 0, "measured.json");
  agentRows(opts.inferred, "the --interactions evidence file's");
  if (unknownIds.size) inputNotes.push(`inferred[] row(s) name ${unknownIds.size} node id(s) not in this expectation: ${[...unknownIds].slice(0, 5).join(", ")}${unknownIds.size > 5 ? ", \u2026" : ""} \u2014 listed as written (another screen's id, or a typo?)`);
  return { inferred, inferredHead, inferredUndesigned };
}
function paintedByNote(cx) {
  const { paintedVia, inputNotes } = cx;
  if (paintedVia.length) inputNotes.push(`background compared through the element that paints it on ${paintedVia.length} node(s) whose own background is transparent (paintedBy): ${paintedVia.slice(0, 5).map((p) => `${p.nodeId} by its ${p.how}`).join(", ")}${paintedVia.length > 5 ? `, \u2026and ${paintedVia.length - 5} more` : ""}`);
}
function applyWaivers(cx, g) {
  const { plan, specs, deltas, notMeasured, fieldsNotMeasured, inputNotes, reopened, unused } = cx;
  const { componentsAbsent, exportSha, interactionsFailed } = g;
  const inkWidthNodes = new Set(specs.filter((sp) => sp.widthFrom === "renderBox").map((sp) => sp.nodeId));
  const r = waiverRound(plan.waivers, { deltas, exportSha, gaps: { notMeasured, fieldsNotMeasured, interactionsFailed, componentsAbsent }, inkWidthNodes });
  inputNotes.push(...r.notes);
  reopened.push(...r.reopened);
  unused.push(...r.unused);
  return { applied: r.applied };
}
function liftSizeCaps(cx) {
  const { deltas, matchCapOf } = cx;
  for (const sz of deltas.filter((d) => d.field === "match (size)" && d.accepted)) {
    const mcap = matchCapOf.get(String(sz.nodeId));
    for (const d of deltas) {
      if (d === sz || d.nodeId !== sz.nodeId || !d.cappedFrom || !(d.cappedBy || []).includes("size")) continue;
      const orig = d.cappedFrom;
      const sev = mcap && SEVERITY_RANK[orig] < SEVERITY_RANK[mcap] ? mcap : orig;
      d.severity = sev;
      if (sev === orig) {
        delete d.cappedFrom;
        delete d.cappedBy;
      } else d.cappedBy = ["match"];
      d.note = `${d.note ? `${d.note}; ` : ""}size cap lifted: the owner accepted this element (waiver on match (size))${sev !== orig ? ` \u2014 still capped at ${sev} by how it was matched` : ""}`;
    }
  }
}
function groupDeltas(cx) {
  const { specs, deltas } = cx;
  const specOf = new Map(specs.map((sp) => [String(sp.nodeId), sp]));
  const placed = /* @__PURE__ */ new Map();
  for (const d of deltas) if (d.field === "placement") placed.set(String(d.nodeId), d);
  for (const d of placed.values()) {
    const anc = (specOf.get(String(d.nodeId))?.ancestorIds || []).filter((a) => placed.has(a));
    const root = anc[anc.length - 1];
    if (root) {
      d.group = `placement:${root}`;
      const r = placed.get(root);
      if (r) r.group = `placement:${root}`;
    }
  }
  const sameKey = /* @__PURE__ */ new Map();
  for (const d of deltas) if (!d.group) getOrInit(sameKey, JSON.stringify([d.field, d.expected, d.actual]), () => []).push(d);
  for (const [k, list] of sameKey) {
    if (list.length < 2) continue;
    const gid = `same:${sha256Hex(k).slice(0, 8)}`;
    for (const d of list) d.group = gid;
  }
}
function openCounts(cx) {
  const { deltas } = cx;
  const open = deltas.filter((d) => !d.accepted);
  const high = open.filter((d) => d.severity === "high").length;
  const medium = open.filter((d) => d.severity === "medium").length;
  const accepted = deltas.length - open.length;
  const openHigh = open.filter((d) => d.severity === "high");
  const highCauses = new Set(openHigh.map((d, i) => d.group ?? `#${i}`)).size;
  return { open, high, medium, accepted, highCauses };
}
function reachInputOf(cx) {
  const { measured, inputNotes, plan } = cx;
  const reachRaw = measured.reach;
  const reach = isProbeReach(reachRaw) ? reachRaw : void 0;
  if (reachRaw !== void 0 && !reach && !inputNotes.some((n) => n.startsWith("measured.reach "))) inputNotes.push("measured.reach is not the probe's steps block; ignored");
  let reachInput;
  if (reach) {
    const nav = plan.navigate && plan.navigate.parsed;
    const planSha = nav && "steps" in nav ? stepsSha256(nav.steps) : null;
    const matchesPlan = nav === null ? null : planSha !== null && planSha === reach.sha256;
    reachInput = { sha256: reach.sha256, steps: reach.steps.length, source: reach.source, matchesPlan };
    if (matchesPlan === false) inputNotes.push(nav && "error" in nav ? `the plan's navigate ${nav.error} \u2014 the probe's steps (sha ${reach.sha256.slice(0, 12)}\u2026) were not checked against it` : `the probe's steps (sha ${reach.sha256.slice(0, 12)}\u2026, ${reach.source}) are not the plan's navigate (sha ${(planSha ?? "").slice(0, 12)}\u2026) \u2014 measured another way than the plan says`);
  } else if (reachRaw === void 0 && plan.file !== null && plan.navigate?.declared) {
    inputNotes.push(`the plan declares navigate steps but the probe ran without --steps (${plan.file}) \u2014 it measured whatever the URL shows first; re-run the probe with --steps ${plan.file}`);
  }
  return { reachInput };
}
function evidenceInputs(cx, g) {
  const { expectation, measured, opts, inputNotes, plan } = cx;
  const { st, measuredRun, reachInput } = g;
  const probeRaw = measured.probe;
  const probeIdentity = isProbeIdentity(probeRaw) ? probeRaw : void 0;
  const buildRaw = measured.build;
  const buildNow = isBuildIdentity(buildRaw) ? buildRaw : void 0;
  if (buildRaw !== void 0 && !buildNow && !inputNotes.some((n) => n.startsWith("measured.build "))) inputNotes.push("measured.build is not a build identity; ignored (build: unknown)");
  if (opts.status && opts.status.status === "v1") inputNotes.push(`${opts.status.file} is an older hand-written status (no run id, no shas) \u2014 not checked; write it with verify-screen --status`);
  const runId = measuredRun ?? (st && st.measuredSha256 !== void 0 && st.measuredSha256 === opts.measuredSha256 ? st.runId : void 0);
  if (probeRaw !== void 0 && !probeIdentity && !inputNotes.some((n) => n.startsWith("measured.probe "))) inputNotes.push("measured.probe is not the shipped probe's identity; ignored (probe: unknown)");
  const inputs = {
    expectationSchema: expectation.schema || "(none)",
    // what this report was computed against (report-freshness.ts: stampEvidence here; the code and waivers its `stamp`
    // gave the CLI) — what verify-build's freshness judge reads back
    ...stampEvidence({ expectation, expectationSha256: opts.expectationSha256, measuredSha256: opts.measuredSha256, measured }),
    ...ifDefined("code", opts.code || void 0),
    // Which probe produced these numbers: a hand-written probe is "unknown", and its numbers are not
    // comparable round to round — a changed probe changes what "measured" means.
    probe: probeIdentity ?? "unknown",
    ...ifDefined("waivers", plan.waiversInput),
    // the build the probe was served — "unknown" when it records none (a hand-written probe, an older one)
    build: buildNow ?? "unknown",
    ...ifDefined("runId", runId),
    ...isEmulated(measured.emulate) ? { emulate: measured.emulate } : {},
    ...ifDefined("reach", reachInput)
  };
  const staticOnly = measured.mode === "static-only";
  const artifactCheck = Array.isArray(opts.artifactCheck) ? opts.artifactCheck : null;
  const noRender = !!artifactCheck && !artifactCheck.some((a) => a.exists && a.image);
  return { probeIdentity, buildNow, inputs, staticOnly, artifactCheck, noRender };
}
function verdictOf(cx, g) {
  const { expectation, measured, legacy: legacy2, specs, notMeasured, fieldsNotMeasured, fieldsReportedNull, folded, plan } = cx;
  const {
    fieldsNeverMeasured,
    componentsAbsent,
    integrity,
    interactionsFailed,
    interactionsNotProbed,
    interactionsDescoped,
    open,
    high,
    medium,
    accepted,
    staticOnly,
    noRender
  } = g;
  const nodesExpected = specs.length - folded.length - cx.assetsUnplaced;
  const reasons = [];
  reasons.push(...integrity);
  const integrityFailed = integrity.length > 0;
  const lowConfidence = open.filter((d) => d.cappedFrom !== void 0).length;
  if (lowConfidence) reasons.push(`${lowConfidence} delta(s) on low-confidence matches \u2014 tag these elements`);
  reasons.push(...plan.reasons);
  if (legacy2) reasons.push(`the expectation is ${expectation.schema || "unversioned"}, which predates hidden-layer filtering \u2014 regenerate it with --expect before trusting any number here`);
  if (cx.outdated.size) reasons.push(`${cx.outdated.size} text(s) in several styles were not judged: the expectation was written by an older version, which has only the first part's style \u2014 run verify-screen --expect again`);
  if (expectation.capture !== true) {
    for (const f of cx.fontsNotDrawn.values()) if (!f.fine) reasons.push(`${f.more + 1} text(s) are not drawn with the design's font ${String(f.want)} but with ${[...f.drawn].join(", ")}: ${f.why === "loading" ? "the web font was still loading \u2014 measure again" : "the page declares no @font-face for it and the machine that measured has no such font \u2014 load it on the page, or measure on a machine that has it"}`);
  }
  if (staticOnly) reasons.push(`not rendered \u2014 the probe reported static-only${measured.reason ? ` (${measured.reason})` : ""}`);
  if (noRender) reasons.push("no screenshot of this render exists on disk \u2014 nothing ties these numbers to a picture (write design/verify/<Layer>__<id>.png and list it in artifacts)");
  for (const f of fieldsNeverMeasured) reasons.push(`field '${f.field}' was present on 0 of the ${f.expectedOn} measured node(s) whose spec states it${f.probeSent ? ` (the probe sent '${f.probeSent.join("', '")}' \u2014 the canonical key is '${f.field}')` : ""}`);
  if (notMeasured.length) reasons.push(`${notMeasured.length} of ${nodesExpected} node spec(s) were never measured`);
  const bare = unmeasuredFrames(cx);
  if (bare.length && !staticOnly) reasons.push(`${bare.length} of the flow's ${(expectation.frames || []).length} screens were never measured: ${bare.join(", ")} \u2014 render each one and tag its root with its data-dt-node`);
  if (high) reasons.push(`${high} high-severity value mismatch(es)`);
  if (medium) reasons.push(`${medium} medium-severity value mismatch(es)`);
  if (componentsAbsent.length) reasons.push(`${componentsAbsent.length} component set(s) reported ABSENT from the build by the probe`);
  if (interactionsFailed.length) reasons.push(`${interactionsFailed.length} designed interaction(s) failed`);
  if (interactionsNotProbed.length) reasons.push(`${interactionsNotProbed.length} designed interaction(s) were not probed`);
  const hovered = fieldsNotMeasured.filter((f) => f.field === HOVER_STATE).length, fieldGapsOther = fieldsNotMeasured.length - hovered;
  if (hovered) reasons.push(`${hovered} layer(s) drawn hovered were not checked: a touch device has no hover`);
  if (fieldGapsOther) reasons.push(`${fieldGapsOther} value(s) on measured nodes were not reported by the probe${fieldsReportedNull ? ` (${fieldsReportedNull} reported null \u2014 the probe could not read them)` : ""}`);
  const verdict = reasons.length === 0 ? accepted || interactionsDescoped.length ? "pass-with-deviations" : "pass" : integrityFailed ? "incomplete" : high || componentsAbsent.length || interactionsFailed.length ? "fail" : "incomplete";
  return { nodesExpected, reasons, lowConfidence, verdict };
}
function assetCoverage(cx) {
  const unverified = cx.unverifiable.filter((u) => u.field === ASSET_IDENTITY).length;
  return cx.assetsVerified + cx.assetsWrong + unverified ? { assetIdentity: { verified: cx.assetsVerified, wrong: cx.assetsWrong, unverified } } : {};
}
function coverageOf(cx, g) {
  const { expectation, notMeasured, fieldsNotMeasured, unverifiable, fieldsChecked, nodesMeasured, nodesMatchedByComponentPath, matchedByCensus, folded } = cx;
  const {
    pageOverflow,
    fieldsNeverMeasured,
    bySet,
    untaggedInstanceSets,
    setsViaSharedPath,
    sharedShell,
    probeBound,
    interactions,
    interactionsFailed,
    interactionsNotProbed,
    interactionsPassed,
    interactionsUndesigned,
    interactionsDescoped,
    accepted,
    nodesExpected
  } = g;
  const coverage = {
    nodesExpected,
    nodesMeasured,
    nodesNotMeasured: notMeasured.length,
    nodesMatchedByComponentPath,
    fieldsChecked,
    fieldsNotMeasured: fieldsNotMeasured.length,
    fieldsNeverMeasured,
    valuesNotComparable: (expectation.notComparable || []).length,
    valuesUnverifiable: unverifiable.length,
    ...assetCoverage(cx),
    ...ifDefined("hiddenLayersSkipped", expectation.counts && expectation.counts.hidden || void 0),
    instanceSets: bySet.size,
    instanceSetsWithEvidence: bySet.size - untaggedInstanceSets.length,
    instanceSetsViaSharedPath: setsViaSharedPath,
    interactionsExpected: interactions.length,
    interactionsPassed: interactionsPassed.length,
    interactionsFailed: interactionsFailed.length,
    interactionsNotProbed: interactionsNotProbed.length,
    interactionsUndesigned: interactionsUndesigned.length,
    interactionsDescoped: interactionsDescoped.length,
    deltasAccepted: accepted,
    nodesFolded: folded.length,
    matchedBy: matchedByCensus,
    ...ifDefined("sharedShell", sharedShell),
    ...probeBound ? { interactionsByProbe: interactions.filter((i) => i.evidenceFrom === "probe").length } : {},
    pageOverflow
  };
  return { coverage };
}
function againstOf(cx, g) {
  const { expectation, opts, specs, deltas, notMeasured, fieldsNotMeasured, unverifiable, nodesMeasured, absentGaps, placementGaps } = cx;
  const { pageOverflow, probeIdentity, buildNow, nodesExpected } = g;
  let against;
  if (opts.against) {
    const prev = opts.against.report;
    const pb = prev.inputs ? prev.inputs.build : void 0;
    const prevBuild = isBuildIdentity(pb) ? pb : null;
    const pc = prev.coverage;
    const shaOf = (p) => isJsonObject(p) && typeof p.sha256 === "string" ? p.sha256 : null;
    const prevSha = shaOf(prev.inputs && prev.inputs.probe), curSha = probeIdentity ? probeIdentity.sha256 : null;
    const prevExp = prev.inputs && typeof prev.inputs.expectationSha256 === "string" ? prev.inputs.expectationSha256 : null;
    against = {
      report: opts.against.file,
      nodesMeasured: { before: pc && num(pc.nodesMeasured) ? pc.nodesMeasured : null, after: nodesMeasured },
      nodesExpected: { before: pc && num(pc.nodesExpected) ? pc.nodesExpected : null, after: nodesExpected },
      probeChanged: prevSha === null && curSha === null ? null : prevSha !== curSha,
      expectationChanged: prevExp && opts.expectationSha256 ? prevExp !== opts.expectationSha256 : null,
      ...Array.isArray(prev.deltas) ? { deltas: deltaChanges(
        prev.deltas,
        deltas,
        {
          notMeasured,
          fieldsNotMeasured,
          unverifiable,
          notComparable: expectation.notComparable || [],
          specIds: new Set([...specs, ...cx.wrappers.values()].map((sp) => String(sp.nodeId))),
          fadesUnread: (d) => (d.field === "opacity (inherited)" || cx.wrappers.has(d.nodeId)) && !cx.fadeRead.has(d.nodeId),
          absent: absentGaps,
          placementGaps,
          pageOverflow,
          sameMeasured: !!(opts.measuredSha256 && prev.inputs && prev.inputs.measuredSha256 === opts.measuredSha256)
        }
      ) } : {},
      // unknown when either side's hash is partial (bodies left out) — never "the same build" on a partial hash
      sameBuild: prevBuild && buildNow && !prevBuild.unhashed && !buildNow.unhashed ? prevBuild.assetsSha256 === buildNow.assetsSha256 : null
    };
  }
  return { against };
}
function headlineOf(cx, g) {
  const { opts, keysSeen, unverifiable, fieldsChecked, nodesMeasured, folded, reopened } = cx;
  const {
    foreignTags,
    fieldsNeverMeasured,
    bySet,
    sharedShell,
    interactions,
    interactionsFailed,
    interactionsNotProbed,
    interactionsPassed,
    interactionsUndesigned,
    interactionsDescoped,
    unmatchedInteractionEvidence,
    inferredHead,
    inferredUndesigned,
    high,
    medium,
    accepted,
    highCauses,
    nodesExpected,
    lowConfidence,
    verdict,
    coverage,
    against
  } = g;
  const prevCode = opts.against && opts.against.report.inputs ? opts.against.report.inputs.code : void 0;
  const sameBuildServed = !!(against && against.sameBuild === true && codeChanged(prevCode, opts.code));
  const lost = against && against.deltas ? against.deltas.lostCoverage.length : 0;
  const unmatchedCount = unmatchedInteractionEvidence.length;
  const fell = against && against.nodesMeasured.before !== null && against.nodesMeasured.after < against.nodesMeasured.before;
  const mark = verdict.toUpperCase();
  const systemic = fieldsNeverMeasured.filter((f) => f.expectedOn >= NEVER_MEASURED_HEADLINE_MIN || f.probeSent || !keysSeen.has(f.field));
  const headline = `${mark} \u2014 ` + (systemic.length ? `NEVER MEASURED: ${systemic.map((f) => `'${f.field}' present on 0 of ${f.expectedOn} nodes that state it${f.probeSent ? ` (probe sent '${f.probeSent.join("', '")}')` : ""}`).join("; ")} \xB7 ` : "") + `nodes measured ${nodesMeasured}/${nodesExpected}${folded.length ? ` (${folded.length} folded)` : ""}${sharedShell ? ` (shared shell ${sharedShell.measured}/${sharedShell.expected})` : ""} \xB7 ${fieldsChecked} values compared \xB7 ${high} high${highCauses < high ? ` (${highCauses} cause${highCauses === 1 ? "" : "s"})` : ""}, ${medium} medium` + (lowConfidence ? ` (+${lowConfidence} capped on low-confidence matches)` : "") + (accepted ? ` \xB7 ${accepted} accepted` : "") + (reopened.length ? ` \xB7 ${reopened.length} waiver(s) REOPENED` : "") + " \xB7 " + // (not a verdict reason, like ::placeholder colour — but never silent: an <img> icon's fill is not a pass)
  (unverifiable.length ? `${unverifiable.length} value(s) unverifiable by method \xB7 ` : "") + `interactions ${interactionsPassed.length} pass, ${interactionsFailed.length} fail, ${interactionsNotProbed.length} not-probed` + (interactionsUndesigned.length ? `, ${interactionsUndesigned.length} undesigned` : "") + (interactionsDescoped.length ? `, ${interactionsDescoped.length} descoped` : "") + ` of ${interactions.length} \xB7 data-dt-node/component evidence ${coverage.instanceSetsWithEvidence}/${bySet.size} instance sets (tag coverage, not presence)` + (against && fell ? ` \xB7 COVERAGE FELL ${against.nodesMeasured.before}\u2192${against.nodesMeasured.after} vs ${against.report}` : "") + (against && against.probeChanged === true ? " \xB7 probe changed" : "") + // unmatched probe results — informational, never the verdict
  (unmatchedCount ? ` \xB7 ${unmatchedCount} probe result(s) matched no designed interaction` : "") + (inferredHead ? ` \xB7 ${inferredHead} inferred (not designed${inferredUndesigned ? `; the ${inferredUndesigned} undesigned interaction(s) are counted above` : ""})` : "") + (lost ? ` \xB7 LOST COVERAGE on ${lost} earlier delta(s)` : "") + (foreignTags ? ` \xB7 ${foreignTags.total} foreign tag(s) (${foreignTags.prefixDrift} prefix drift, ${foreignTags.alias} alias, ${foreignTags.unknown} unknown)` : "") + (sameBuildServed && against ? ` \xB7 SAME BUILD SERVED as ${against.report} although the code changed (stale preview/dist?)` : "") + // (light with a mouse is not said: it is what every other report is)
  (isEmulated(cx.measured.emulate) ? ` \xB7 ${emulationText(cx.measured.emulate)}` : "");
  return { headline };
}
function visualOf(cx, g) {
  const { measured, opts, inputNotes, plan } = cx;
  const { rootF } = g;
  const visual = visualReport(measured.visual, opts.visualMalformed === true, { diff: opts.visualDiff ?? null, against: opts.against ?? null, noProbe: !isProbeIdentity(measured.probe) });
  const illustrative = [];
  for (const { nodeIds, reason } of plan.reference)
    for (const id of nodeIds.length ? nodeIds : typeof rootF.nodeId === "string" ? [rootF.nodeId] : []) illustrative.push({ nodeId: id, reason });
  if (illustrative.length && plan.file !== null) {
    visual.illustrative = illustrative;
    visual.headline += ` (the plan marks the reference illustrative for ${illustrative.length} node(s))`;
    inputNotes.push(`${plan.file} marks the reference PNG illustrative (deviations field "reference") for ${illustrative.map((r) => r.nodeId).join(", ")} \u2014 the visual diff there shows a stand-in; no delta is waived or changed`);
  }
  return { visual };
}
function reportOf(cx, g) {
  const {
    expectation,
    measured,
    opts,
    hiddenSet,
    byId,
    duplicateNodeIds,
    unknownKeys,
    deltas,
    notMeasured,
    fieldsNotMeasured,
    unverifiable,
    folded,
    inputNotes,
    reopened,
    unused
  } = cx;
  const {
    measuredIdsNotInExpectation,
    foreignTags,
    untaggedInstanceSetsInShell,
    untaggedOnScreen,
    componentsAbsent,
    integrity,
    interactionEvidenceOnHidden,
    interactions,
    interactionsFailed,
    interactionsNotProbed,
    interactionsUndesigned,
    interactionsDescoped,
    unexpectedInteractionEvidence,
    unmatchedInteractionEvidence,
    inferred,
    applied,
    open,
    high,
    medium,
    accepted,
    highCauses,
    inputs,
    staticOnly,
    artifactCheck,
    reasons,
    lowConfidence,
    verdict,
    coverage,
    against,
    headline,
    visual
  } = g;
  return {
    schema: REPORT_SCHEMA,
    ...ifDefined("screen", expectation.screen),
    ...ifDefined("exportedAt", expectation.exportedAt),
    measuredAt: measured.measuredAt || (/* @__PURE__ */ new Date()).toISOString(),
    renderer: measured.renderer || "unknown",
    ...ifDefined("viewport", measured.viewport),
    artifacts: artifactCheck || (Array.isArray(measured.artifacts) ? measured.artifacts : []),
    // --record-plan records a static-only run as static-only, with its why
    ...staticOnly ? { mode: "static-only", ...ifDefined("reason", measured.reason || void 0) } : {},
    inputs,
    verdict,
    headline,
    // copied and counted, read by nothing above
    behaviour: behaviourReport(measured.behaviour, opts.behaviourMalformed === true),
    // copied, read by nothing above
    visual,
    why: reasons,
    integrity,
    coverage,
    summary: {
      high,
      medium,
      low: open.filter((d) => d.severity === "low").length,
      componentsAbsent: componentsAbsent.length,
      interactionsFailed: interactionsFailed.length,
      interactionsNotProbed: interactionsNotProbed.length,
      accepted,
      descoped: interactionsDescoped.length,
      undesigned: interactionsUndesigned.length,
      inferred: inferred.length,
      highCauses,
      lowConfidence
    },
    deltas: deltas.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]),
    componentsAbsent,
    untaggedInstanceSets: untaggedOnScreen,
    ...untaggedInstanceSetsInShell.length ? { untaggedInstanceSetsInShell } : {},
    interactions,
    ...inferred.length ? { inferred } : {},
    notMeasured,
    fieldsNotMeasured,
    unverifiable,
    notComparable: expectation.notComparable || [],
    waivers: { applied, reopened, unused },
    folded,
    probe: {
      unknownKeys: [...unknownKeys].map(([key, count2]) => ({ key, count: count2, ...ifDefined("canonical", KEY_HINTS[key]) })),
      unknownTopLevelKeys: Object.keys(measured).filter((k) => !Object.hasOwn(MEASURED_TOP_KEYS, k) && !MEASURED_UNTYPED_TOP_KEYS.has(k)).map((key) => ({ key, ...ifDefined("canonical", TOP_KEY_HINTS[key]) })),
      duplicateNodeIds,
      interactionEvidenceOnHiddenLayers: interactionEvidenceOnHidden,
      interactionEvidenceNotInExpectation: unexpectedInteractionEvidence,
      ...unmatchedInteractionEvidence.length ? { unmatchedInteractionEvidence } : {},
      measuredIdsOnHiddenLayers: [...byId.keys()].filter((id) => hiddenSet.has(id)).length,
      measuredIdsNotInExpectation: measuredIdsNotInExpectation.length,
      measuredIdsNotInExpectationSample: measuredIdsNotInExpectation.slice(0, 5),
      ...ifDefined("foreignTags", foreignTags),
      ...inputNotes.length ? { inputNotes } : {}
    },
    ...ifDefined("against", against),
    limits: LIMITS
  };
}
var VISUAL_NO_BLOCK = "the measured file carries no visual diff (hand-written, or a probe that predates the visual diff)";
var VISUAL_NOT_APPLICABLE = "not applicable (no web probe)";
var VISUAL_MALFORMED = "the measured file's visual block is malformed \u2014 ignored (see the input notes)";
var VISUAL_PREFIX = "VISUAL (informational \u2014 never the verdict) \u2014 ";
function visualHeadline(r, shiftPx, notComparedPct) {
  if (!r.ran) return r.why === VISUAL_NOT_APPLICABLE ? VISUAL_PREFIX + VISUAL_NOT_APPLICABLE : `${VISUAL_PREFIX}not run (${r.why || "no reason recorded"})`;
  const n = r.regionsTotal ?? r.regions.length;
  const parts = [
    `${pctText(r.shiftTolerantPct ?? 0)}% of pixels differ (${pctText(r.differingPct ?? 0)}% before ${shiftPx ?? 1}-px shift tolerance)`,
    `${n} hot region${n === 1 ? "" : "s"}`
  ];
  const at = r.reference ? ` (${r.reference.from})` : "";
  parts.push(r.grid === "1x" ? `resampled to 1x (reference ${r.scale ?? "?"}x${at}) \u2014 resampling can hide a difference` : `at the reference's ${r.scale ?? "?"}x${at}`);
  if (notComparedPct) parts.push(`${pctText(notComparedPct)}% of the design window not compared`);
  if (r.reference && r.reference.colorProfile) parts.push(`${r.reference.colorProfile}: colours not colour-managed`);
  if (r.diff) parts.push(r.diff.exists ? r.diff.path : `${r.diff.path} (missing)`);
  return VISUAL_PREFIX + parts.join(" \xB7 ");
}
function visualReport(v, malformed = false, o) {
  const none = (why) => {
    const r3 = { ran: false, why, regions: [], notes: [] };
    return { ...r3, headline: visualHeadline(r3) };
  };
  if (v === void 0) return none(malformed ? VISUAL_MALFORMED : o && o.noProbe ? VISUAL_NOT_APPLICABLE : VISUAL_NO_BLOCK);
  if (!isMeasuredVisual(v)) return none(VISUAL_MALFORMED);
  if (!v.ran) return none(v.why);
  const notes = [];
  const raw = v.regions;
  const regions = raw.filter(isVisualRegion);
  if (regions.length < raw.length) notes.push(`${raw.length - regions.length} malformed region row(s) left out`);
  const rt = v.regionsTotal, ref2 = v.reference, grid = v.grid, cap = v.capture, nc = v.notCompared, sp = v.shiftPx, dp = v.diff;
  const from = isJsonObject(ref2) ? ref2.from === "index" ? "index" : ref2.from === "export" ? "export" : null : null;
  const reference = isJsonObject(ref2) && typeof ref2.path === "string" && from ? { path: ref2.path, from, ...ifDefined("colorProfile", typeof ref2.colorProfile === "string" ? ref2.colorProfile : void 0), ...ifDefined("sha256", typeof ref2.sha256 === "string" ? ref2.sha256 : void 0) } : void 0;
  const refScale = isJsonObject(ref2) && num(ref2.scale) ? ref2.scale : void 0;
  const scale = refScale ?? (isJsonObject(cap) && num(cap.dsf) ? cap.dsf : void 0);
  const g = grid === "reference" ? "reference" : grid === "1x" ? "1x" : void 0;
  const notCompared = isJsonObject(nc) && num(nc.pct) ? { pct: nc.pct, why: typeof nc.why === "string" ? nc.why : "" } : void 0;
  if (notCompared && notCompared.pct > 0) notes.push(`${pctText(notCompared.pct)}% of the design window not compared${notCompared.why ? ` (${notCompared.why})` : ""}`);
  const own = Array.isArray(v.notes) ? v.notes : [];
  notes.unshift(...own.filter((n) => typeof n === "string"));
  const diff = typeof dp === "string" && dp ? o && o.diff ? o.diff : { path: dp, exists: fs19.existsSync(dp) } : void 0;
  let against;
  const pv = o && o.against ? o.against.report.visual : void 0;
  if (o && o.against && isJsonObject(pv) && pv.ran === true && num(pv.shiftTolerantPct) && pv.grid === g && reference && reference.sha256 && isJsonObject(pv.reference) && pv.reference.sha256 === reference.sha256) against = { report: o.against.file, before: pv.shiftTolerantPct, after: v.shiftTolerantPct };
  const r = {
    ran: true,
    differingPct: v.differingPct,
    shiftTolerantPct: v.shiftTolerantPct,
    ...ifDefined("grid", g),
    ...ifDefined("scale", scale),
    ...ifDefined("reference", reference),
    regions,
    regionsTotal: num(rt) ? rt : regions.length,
    ...ifDefined("diff", diff),
    notes,
    ...ifDefined("against", against)
  };
  return { ...r, headline: visualHeadline(r, num(sp) ? sp : void 0, notCompared ? notCompared.pct : void 0) };
}
var BEHAVIOUR_ORDER = { fail: 0, warn: 1, "not-run": 2, unsupported: 3, pass: 4 };
var BEHAVIOUR_NO_BLOCK = "the measured file carries no behaviour checks (hand-written, or a probe that predates the behaviour checks)";
var BEHAVIOUR_MALFORMED = "the measured file's behaviour block is malformed \u2014 ignored (see the input notes)";
var NAMES_LABEL = "names computed by Playwright (Chromium), not screen-reader verified";
var BEHAVIOUR_PREFIX = "BEHAVIOUR/A11Y (not the fidelity verdict) \u2014 ";
function moreCount(c) {
  const ev = c.evidence;
  const n = ev ? ev.count : void 0;
  if (!ev || c.status === "pass" || typeof n !== "number" || !Number.isInteger(n) || n <= 0) return null;
  if (ev.more === true) return n;
  return ev.more === void 0 && c.detail.startsWith(`+${n} more `) ? n : null;
}
function behaviourSummary(checks) {
  const s = { pass: 0, fail: 0, warn: 0, notRun: 0, unsupported: 0 };
  for (const c of checks) {
    const n = moreCount(c) ?? 1;
    if (c.status === "not-run") s.notRun += n;
    else s[c.status] += n;
  }
  return s;
}
function behaviourHeadline(summary, o) {
  if (!o.ran) return `${BEHAVIOUR_PREFIX}not run (${o.why || "no reason recorded"})`;
  const parts = [`${summary.fail} fail`, `${summary.warn} warn`, `${summary.pass} pass`, `${summary.notRun} not run`];
  if (summary.unsupported) parts.push(`${summary.unsupported} unsupported`);
  if (o.cut) parts.push("cut by the time budget");
  if (o.axe) parts.push("version" in o.axe ? `axe-core ${o.axe.version}` : "axe-core not run");
  parts.push(NAMES_LABEL);
  return BEHAVIOUR_PREFIX + parts.join(" \xB7 ");
}
function behaviourReport(b, malformed = false) {
  const none = (why) => {
    const summary2 = behaviourSummary([]);
    return { ran: false, why, summary: summary2, headline: behaviourHeadline(summary2, { ran: false, why }), checks: [] };
  };
  if (b === void 0) return none(malformed ? BEHAVIOUR_MALFORMED : BEHAVIOUR_NO_BLOCK);
  if (!isMeasuredBehaviour(b)) return none(BEHAVIOUR_MALFORMED);
  if (!b.ran) return none(b.why);
  const checks = b.checks.map((c, i) => ({ c, i })).sort((x, y) => BEHAVIOUR_ORDER[x.c.status] - BEHAVIOUR_ORDER[y.c.status] || x.i - y.i).map((x) => x.c);
  const summary = behaviourSummary(checks);
  const ax = b.axe;
  const axe = !isJsonObject(ax) ? void 0 : ax.ran === true && typeof ax.version === "string" ? { version: ax.version } : ax.ran === false ? { notRun: typeof ax.why === "string" ? ax.why : "no reason recorded" } : void 0;
  const artifacts = b.artifacts;
  const arts = Array.isArray(artifacts) ? artifacts.filter((a) => typeof a === "string") : [];
  const names = b.namesComputedBy;
  const cut = b.cut;
  const block = b.writeBlock;
  return {
    ran: true,
    summary,
    headline: behaviourHeadline(summary, { ran: true, axe, cut: cut === true }),
    ...ifDefined("namesComputedBy", typeof names === "string" ? names : void 0),
    ...ifDefined("axe", axe),
    checks,
    ...arts.length ? { artifacts: arts } : {},
    ...ifDefined("writeBlock", typeof block === "string" ? block : void 0)
  };
}

// design-to-code/verify-report-md.ts
function matchedLine(census) {
  const c = census || {};
  const always = ["tag", "text", "textOrdinal", "position"];
  const keys = [...always, ...MATCH_BUCKETS.filter((b) => !always.includes(b) && (c[b] ?? 0) > 0)];
  return keys.map((k) => `${MATCH_LABEL[k] ?? k} ${c[k] ?? 0}`).join(" \xB7 ");
}
function probeLine(r) {
  const p = r.inputs && r.inputs.probe;
  const who = p && p !== "unknown" ? `probe ${p.name} ${p.version ?? "(no version)"} (sha ${p.sha256.slice(0, 12)}\u2026) \xB7 ${p.playwright.package} ${p.playwright.version} \xB7 ${p.browser.name} ${p.browser.version}` : "probe unknown (hand-written \u2014 not comparable round to round)";
  return `${who} \xB7 matched: ${matchedLine(r.coverage && r.coverage.matchedBy)}`;
}
var measuredIn = (e) => isEmulated(e) ? [`Measured in ${emulationText(e)}.`, ""] : [];
var VISUAL_MD_ROWS = 10;
function visualMarkdown(v, emulate) {
  const L = ["## Visual diff \u2014 informational, not part of the verdict", ""];
  L.push("*The pixel diff never changes the fidelity verdict above. Font rasterisation alone differs 1\u20133% on text-heavy screens (Figma's renderer vs Chromium), so read the regions, not the percentage.*", "");
  if (!v.ran) {
    L.push(v.why === VISUAL_NOT_APPLICABLE ? "Not applicable (no web probe)." : `Not run (${mdText(v.why) || "no reason recorded"}).`, "");
    return L;
  }
  L.push(...measuredIn(emulate));
  L.push(`${pctText(v.shiftTolerantPct ?? 0)}% of the compared pixels differ after the shift tolerance (${pctText(v.differingPct ?? 0)}% before it; anti-aliased edge pixels excluded) \xB7 ${v.regionsTotal ?? v.regions.length} hot region(s).`, "");
  if (v.reference) L.push(`Reference: ${mdText(v.reference.path)} at ${v.scale !== void 0 ? scaleText(v.scale) : "?x"} (geometry from the ${v.reference.from === "index" ? "export index" : "export root, recomputed"}).`, "");
  if (v.grid === "1x") L.push("Grid: **resampled to 1x** \u2014 the capture and the reference crop differ by more than 2 px, so both were resampled to the design size (up or down); resampling can hide a difference.", "");
  else if (v.grid) L.push("Grid: the reference's own pixel grid (the build rendered at the reference's scale).", "");
  if (v.reference && v.reference.colorProfile) L.push(`Colour profile: ${mdText(v.reference.colorProfile)} \u2014 colours are compared without colour management, so colour differences are unreliable.`, "");
  if (v.regions.length) {
    L.push("| Region (x, y) | Size | Differ | Built nodes | Designed nodes |", "|---|---|---|---|---|");
    for (const g of v.regions.slice(0, VISUAL_MD_ROWS)) {
      L.push(`| ${Math.round(g.rect.x)}, ${Math.round(g.rect.y)} | ${Math.round(g.rect.w)}\xD7${Math.round(g.rect.h)} | ${pctText(g.pct)}% (${g.pixels} px) | ${g.built.map(mdText).join(", ")} | ${g.designed.map(mdText).join(", ")} |`);
    }
    const total = v.regionsTotal ?? v.regions.length;
    if (total > Math.min(v.regions.length, VISUAL_MD_ROWS)) L.push(`| \u2026and ${total - Math.min(v.regions.length, VISUAL_MD_ROWS)} more (the largest are listed) | | | | |`);
    L.push("");
  }
  if (v.diff) L.push(`Diff image: ${mdText(v.diff.path)}${v.diff.exists ? "" : " (missing on disk)"}`, "");
  if (v.against) L.push(`Against the previous round (${mdText(v.against.report)}): visual: ${pctText(v.against.before)} % \u2192 ${pctText(v.against.after)} % (same reference, same grid; never the verdict).`, "");
  for (const n of v.notes) L.push(`- ${mdText(n)}`);
  if (v.notes.length) L.push("");
  return L;
}
var mdText = (x) => (x ?? "").replace(/\r?\n|\r/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/`/g, "\\`");
var behaviourWhere = (c) => [c.nodeId ? mdText(c.nodeId) : "", c.trigger ? `(${mdText(c.trigger)})` : "", c.target ? mdText(c.target) : ""].filter(Boolean).join(" ");
var BEHAVIOUR_MD_ROWS = 80;
function behaviourMarkdown(b, emulate) {
  const L = ["## Behaviour and accessibility \u2014 not part of the verdict", ""];
  L.push("*These checks never change the fidelity verdict above. A failed check is still a measurable accessibility failure: fix it or raise a designer question.*", "");
  if (!b.ran) {
    L.push(`Not run (${mdText(b.why) || "no reason recorded"}).`, "");
    return L;
  }
  L.push(...measuredIn(emulate));
  const s = b.summary;
  L.push(`${s.fail} fail \xB7 ${s.warn} warn \xB7 ${s.pass} pass \xB7 ${s.notRun} not run${s.unsupported ? ` \xB7 ${s.unsupported} unsupported` : ""}`, "");
  const fails = b.checks.filter((c) => c.status === "fail");
  if (fails.length) {
    L.push(`### Failed (${fails.length})`, "");
    for (const c of fails) L.push(`- **${mdText(c.id)}**${behaviourWhere(c) ? ` ${behaviourWhere(c)}` : ""}${c.variant ? ` [${mdText(c.variant)}]` : ""} \u2014 ${mdText(c.detail)}`);
    L.push("");
  }
  if (b.checks.length) {
    L.push("| Status | Check | Node/target | Variant | Detail |", "|---|---|---|---|---|");
    for (const c of b.checks.slice(0, BEHAVIOUR_MD_ROWS))
      L.push(`| ${c.status} | ${mdText(c.id)} | ${behaviourWhere(c)} | ${mdText(c.variant)} | ${mdText(c.detail)}${c.synthetic ? " *(synthetic (headless), not a real-browser observation)*" : ""} |`);
    if (b.checks.length > BEHAVIOUR_MD_ROWS) L.push(`| \u2026and ${b.checks.length - BEHAVIOUR_MD_ROWS} more (report.json lists all) | | | | |`);
    L.push("");
  }
  L.push(`Accessible names: ${NAMES_LABEL}${b.namesComputedBy ? ` (${mdText(b.namesComputedBy)})` : ""}.`, "");
  if (b.axe) L.push("version" in b.axe ? `axe-core ${mdText(b.axe.version)} ran on the main frame (iframes not scanned): critical/serious violations fail, moderate/minor warn.` : `axe-core: not run \u2014 ${mdText(b.axe.notRun)}.`, "");
  if (b.artifacts && b.artifacts.length) L.push(`Behaviour artifacts: ${b.artifacts.map(mdText).join(", ")}`, "");
  if (b.writeBlock) L.push(`Write block: ${mdText(b.writeBlock)}`, "");
  return L;
}
function reportToMarkdown(r) {
  const L = [];
  L.push(...headMarkdown(r));
  L.push(...coverageMarkdown(r));
  L.push(...behaviourMarkdown(r.behaviour, r.inputs?.emulate));
  L.push(...visualMarkdown(r.visual, r.inputs?.emulate));
  if (r.against) L.push(...againstMarkdown(r, r.against));
  L.push(...matchedMarkdown(r));
  if (r.deltas.length) L.push(...deltasMarkdown(r.deltas));
  L.push(...waiversMarkdown(r));
  L.push(...nodeListsMarkdown(r));
  L.push(...interactionsMarkdown(r));
  L.push(...gapsMarkdown(r));
  L.push(...probeInputMarkdown(r));
  L.push("## Limits of this method", "");
  for (const l of r.limits || []) L.push(`- ${l}`);
  return L.join("\n") + "\n";
}
function artifactText(a) {
  if (typeof a === "string") return mdText(a);
  if (!a.path) return "";
  const listed4 = "listedAs" in a && a.listedAs ? ` (listed as ${mdText(a.listedAs)})` : "";
  const missing = "exists" in a && !a.exists ? " (missing on disk)" : "";
  return mdText(a.path) + listed4 + missing;
}
function headMarkdown(r) {
  const L = [];
  L.push(`# Verify \u2014 ${r.screen}`, "");
  L.push(`**${r.headline || r.verdict.toUpperCase()}**`, "");
  L.push(`**${mdText(r.behaviour.headline)}**`, "");
  L.push(mdText(r.visual.headline), "");
  L.push(`renderer ${r.renderer}${r.viewport ? ` at ${typeof r.viewport === "object" ? JSON.stringify(r.viewport) : r.viewport}` : ""}${isEmulated(r.inputs?.emulate) ? ` in ${emulationText(r.inputs.emulate)}` : ""} \xB7 measured ${r.measuredAt}` + (r.inputs && r.inputs.expectationSha256 ? ` \xB7 against expectation ${r.inputs.expectationSha256.slice(0, 12)}\u2026` : "") + (r.inputs && r.inputs.runId ? ` \xB7 run ${r.inputs.runId}` : ""), "");
  const rc = r.inputs && r.inputs.reach;
  if (rc) L.push(`Reached by ${rc.steps} step(s) (sha ${rc.sha256.slice(0, 12)}\u2026, ${rc.source})${rc.matchesPlan === true ? " \u2014 the plan's navigate" : rc.matchesPlan === false ? " \u2014 **not the plan's navigate**" : ""}.`, "");
  const b = r.inputs && r.inputs.build;
  L.push(b && b !== "unknown" ? `Build served: ${b.mode} ${b.url} \xB7 ${b.assets} asset(s), sha256 ${b.assetsSha256.slice(0, 12)}\u2026${b.unhashed ? ` (partial: ${b.unhashed} body(ies) not hashed)` : ""} \xB7 git ${b.gitHead ? b.gitHead.slice(0, 12) : "none"}${b.gitDirty ? " (uncommitted changes)" : ""}` : "Build served: build identity unknown (the measured file records none \u2014 measured by a hand-written or older probe).", "");
  const arts = (r.artifacts || []).map(artifactText).filter((t) => t !== "");
  if (arts.length) L.push(`Artifacts: ${arts.join(", ")}`, "");
  if (r.why.length) {
    L.push("Why this is not a pass:", "");
    for (const w of r.why) L.push(`- ${w}`);
    L.push("");
  }
  return L;
}
function coverageMarkdown(r) {
  const L = [];
  const c = r.coverage;
  L.push("## What was actually checked", "");
  L.push("| | |", "|---|---|");
  L.push(`| node specs measured | ${c.nodesMeasured} / ${c.nodesExpected}${c.nodesMatchedByComponentPath ? ` (${c.nodesMatchedByComponentPath} via a shared component's internal path)` : ""}${c.nodesFolded ? ` (+${c.nodesFolded} folded into a measured ancestor, out of the count)` : ""} |`);
  if (c.sharedShell) L.push(`| of which in a shared shell (informational \u2014 matched through another screen's id, or plan anchors[id].shared) | ${c.sharedShell.measured} / ${c.sharedShell.expected} in ${c.sharedShell.instances.map((i) => `${i.name} \`${i.nodeId}\` ${i.measured}/${i.expected}`).join(", ")} |`);
  L.push(`| individual values compared | ${c.fieldsChecked} |`);
  L.push(`| values on measured nodes the probe did not report | ${c.fieldsNotMeasured} |`);
  if (c.fieldsNeverMeasured.length) L.push(`| **fields present in 0 measurements** | ${c.fieldsNeverMeasured.map((f) => `\`${f.field}\`${f.probeSent ? ` (probe sent \`${f.probeSent.join("`, `")}\`)` : ""}`).join(", ")} |`);
  L.push(`| design values excluded by method (listed below) | ${c.valuesNotComparable} |`);
  L.push(`| values the method cannot read unaided | ${c.valuesUnverifiable} |`);
  if (c.assetIdentity) L.push(`| exported assets: verified / wrong / unverified | ${c.assetIdentity.verified} / ${c.assetIdentity.wrong} / ${c.assetIdentity.unverified} |`);
  if (c.hiddenLayersSkipped) L.push(`| hidden layers skipped (not built, not measured, not driven) | ${c.hiddenLayersSkipped.layers} layer(s) \xB7 ${c.hiddenLayersSkipped.specsSkipped} spec(s) \xB7 ${c.hiddenLayersSkipped.instancesSkipped} instance(s) \xB7 ${c.hiddenLayersSkipped.interactionsSkipped} interaction(s) |`);
  L.push(`| instance sets the probe could point at (data-dt-node / component evidence \u2014 coverage, NOT presence) | ${c.instanceSetsWithEvidence} / ${c.instanceSets} |`);
  L.push(`| designed interactions: pass / fail / not-probed | ${c.interactionsPassed} / ${c.interactionsFailed} / ${c.interactionsNotProbed} of ${c.interactionsExpected}${c.interactionsUndesigned ? ` \xB7 ${c.interactionsUndesigned} undesigned (destination never exported)` : ""}${c.interactionsDescoped ? ` \xB7 ${c.interactionsDescoped} descoped by the owner` : ""}${c.interactionsByProbe ? ` \xB7 ${c.interactionsByProbe} driven by the shipped probe (dialog contract)` : ""} |`);
  if (c.pageOverflow !== void 0) L.push(`| page overflow at the design width (overflowX) | ${c.pageOverflow} |`);
  if (c.deltasAccepted) L.push(`| value mismatches accepted by a plan waiver (listed, out of the counts) | ${c.deltasAccepted} |`);
  L.push("");
  return L;
}
function againstMarkdown(r, a) {
  const L = [];
  L.push(`Against the previous round (${a.report}): nodes measured ${a.nodesMeasured.before ?? "?"} \u2192 ${a.nodesMeasured.after}, expected ${a.nodesExpected.before ?? "?"} \u2192 ${a.nodesExpected.after}${a.probeChanged === true ? " \xB7 **the probe changed**" : a.probeChanged === null ? " \xB7 probe identity unknown on both rounds" : ""}${a.expectationChanged ? " \xB7 the expectation changed" : ""}. This never changes the verdict.`, "");
  const d = a.deltas;
  if (d && d.sameMeasured) L.push(...sameMeasuredMarkdown(d));
  else if (d) L.push(...deltaChangesMarkdown(d));
  if (a.sameBuild === true && r.headline.includes("SAME BUILD SERVED"))
    L.push("**The same build was served as last round although the code changed** \u2014 a stale preview or dist? Rebuild before measuring a preview.", "");
  if (d && d.lostCoverage.length) {
    L.push(`## Lost coverage (${d.lostCoverage.length})`, "", "*A previous delta that is gone only because its node or value was not measured \u2014 not a fix.*", "", "| Node | Field | Was | Why |", "|---|---|---|---|");
    for (const x of d.lostCoverage.slice(0, 40)) L.push(`| \`${x.nodeId}\` | ${x.field} | ${fmt(x.was)} | ${x.why} |`);
    if (d.lostCoverage.length > 40) L.push(`| \u2026and ${d.lostCoverage.length - 40} more | | | |`);
    L.push("");
  }
  return L;
}
function sameMeasuredMarkdown(d) {
  const L = [];
  const rc = d.reclassified || [];
  L.push(`Previous deltas (node + field): **the same measured file as last round** \u2014 nothing about the build changed, so nothing is fixed, new or lost; ${d.unchanged} still open${rc.length ? `, ${rc.length} reclassified by the compare (or the expectation): ${rc.filter((x) => x.change === "gone").length} no longer a delta, ${rc.filter((x) => x.change === "new").length} newly a delta` : ""}.`, "");
  if (rc.length) {
    L.push(`## Reclassified (${rc.length})`, "", "*Same measured file \u2014 the compare changed, not the build.*", "", "| Node | Field | Change | Was |", "|---|---|---|---|");
    for (const x of rc.slice(0, 40)) L.push(`| \`${x.nodeId}\` | ${x.field} | ${x.change === "gone" ? "no longer a delta" : "newly a delta"} | ${x.change === "gone" ? fmt(x.was) : ""} |`);
    if (rc.length > 40) L.push(`| \u2026and ${rc.length - 40} more | | | |`);
    L.push("");
  }
  return L;
}
function deltaChangesMarkdown(d) {
  const L = [];
  const nu = d.nowUnverifiable || [];
  L.push(`Previous deltas (node + field): ${d.fixed} fixed \xB7 ${d.unchanged} still open \xB7 ${d.new} new \xB7 ${d.lostCoverage.length ? `**${d.lostCoverage.length} lost coverage** (gone only because they were not measured this round)` : "0 lost coverage"}${nu.length ? ` \xB7 ${nu.length} now unverifiable by method (measured, but the compare no longer reads it)` : ""}.`, "");
  if (nu.length) {
    L.push(
      `## Now unverifiable by method (${nu.length})`,
      "",
      "*A previous delta whose value was measured this round, but the compare now declines it \u2014 not lost coverage, not a fix.*",
      "",
      "| Node | Field | Was | Why |",
      "|---|---|---|---|"
    );
    for (const x of nu.slice(0, 40)) L.push(`| \`${x.nodeId}\` | ${x.field} | ${fmt(x.was)} | ${x.why} |`);
    if (nu.length > 40) L.push(`| \u2026and ${nu.length - 40} more | | | |`);
    L.push("");
  }
  return L;
}
function matchedMarkdown(r) {
  const L = [];
  const c = r.coverage;
  L.push("## How nodes were matched", "");
  const ip = r.inputs && r.inputs.probe;
  L.push(ip && ip !== "unknown" ? `Probe: ${ip.name} ${ip.version ?? "(no version)"} \xB7 sha256 ${ip.sha256.slice(0, 12)}\u2026 \xB7 ${ip.playwright.package} ${ip.playwright.version} \xB7 ${ip.browser.name} ${ip.browser.version}` : "Probe: unknown (a hand-written measured.json \u2014 its numbers are not comparable round to round).", "");
  L.push("| rule | node specs |", "|---|---|");
  for (const b of MATCH_BUCKETS) if ((c.matchedBy[b] ?? 0) > 0 || b === "tag") L.push(`| ${MATCH_LABEL[b] ?? b} | ${c.matchedBy[b] ?? 0} |`);
  L.push("");
  return L;
}
function deltasMarkdown(deltas) {
  const L = [];
  const groups = /* @__PURE__ */ new Map();
  for (const d of deltas) if (d.group) getOrInit(groups, d.group, () => []).push(d);
  if (groups.size) {
    L.push(`## Grouped causes (${groups.size})`, "", "*Presentational: every row still counts on its own.*", "");
    for (const [g, list] of groups) {
      const rootId = g.startsWith("placement:") ? g.slice("placement:".length) : null;
      const root = rootId ? list.find((d) => d.nodeId === rootId) : void 0;
      const open = list.filter((d) => !d.accepted);
      L.push(`- \`${g}\` \u2014 ${list[0]?.field ?? ""}, **${list.length} rows**${root ? ` (${root.name || root.nodeId} and ${list.length - 1} inside it)` : ` (${fmt(list[0]?.expected)} \u2192 ${fmt(list[0]?.actual)})`}${open.length < list.length ? ` \xB7 ${list.length - open.length} accepted` : ""} \u2014 accept together: \`--accept <report> --group ${g} --reason \u2026 --by \u2026\``);
    }
    L.push("");
  }
  L.push(`## Value mismatches (${deltas.length})`, "", "| Severity | Node | Field | Expected | Actual | Token | Group / accepted |", "|---|---|---|---|---|---|---|");
  for (const d of deltas) {
    const status = d.accepted ? `accepted \u2014 ${mdText(d.accepted.reason)} (${mdText(d.accepted.decidedBy)}, ${mdText(d.accepted.decidedAt)})` : d.group ? `\`${d.group}\`` : "";
    const tx = isTextRow(d.field);
    const cell = (v) => mdText(tx ? showText(v) : withUnit(v, d.unit));
    const why = d.cause === "nominal-overflow" ? ` \u2014 nominal overflow: ${mdText(d.note)}` : tx && d.note ? ` \u2014 ${mdText(d.note)}` : "";
    L.push(`| ${d.accepted ? `~~${d.severity}~~` : d.severity} | ${mdText(d.name)} \`${d.nodeId}\` | ${d.field}${why} | ${cell(d.expected)} | ${cell(d.actual)} | ${d.token ? mdText(d.token) : "\u2014"} | ${status} |`);
  }
  L.push("");
  return L;
}
function waiversMarkdown(r) {
  const L = [];
  const wv = r.waivers;
  if (wv && (wv.reopened.length || wv.unused.length)) {
    L.push("## Plan waivers that no longer apply", "");
    for (const w of wv.reopened) L.push(`- **reopened** \`${w.nodeId}\` (${w.field}) \u2014 ${w.why}`);
    for (const w of wv.unused) L.push(`- unused \`${w.nodeId}\` (${w.field})${w.why ? ` \u2014 ${w.why}` : ""}`);
    L.push("");
  }
  return L;
}
function nodeListsMarkdown(r) {
  const L = [];
  if (r.folded && r.folded.length) {
    L.push(`## Folded into a measured ancestor (${r.folded.length} node specs, out of the count)`, "");
    for (const f of r.folded) L.push(`- \`${f.nodeId}\` ${f.name || ""} \u2192 \`${f.into}\` \u2014 ${f.why}`);
    L.push("");
  }
  if (r.componentsAbsent.length) {
    L.push(`## Components the probe reported ABSENT (${r.componentsAbsent.length})`, "");
    for (const m of r.componentsAbsent) L.push(`- **${m.setName}** \u2014 e.g. \`${m.nodeIds[0]}\`${m.detail ? ` \u2014 ${m.detail}` : ""}`);
    L.push("");
  }
  if (r.untaggedInstanceSets.length) {
    L.push(
      `## Instance sets with no evidence in the probe (${r.untaggedInstanceSets.length})`,
      "",
      "*Tag coverage, not presence: these carry no `data-dt-node` and no reported setName. They may well be built \u2014 a repeated row rendered by one `.map()` or a shared shell is expected to leave gaps here. Not a failure on its own.*",
      ""
    );
    for (const m of r.untaggedInstanceSets.slice(0, 40)) L.push(`- ${m.setName} \u2014 ${m.instances} instance(s), e.g. \`${m.nodeIds[0]}\``);
    if (r.untaggedInstanceSets.length > 40) L.push(`- \u2026and ${r.untaggedInstanceSets.length - 40} more`);
    L.push("");
  }
  const inShell = r.untaggedInstanceSetsInShell || [];
  if (inShell.length) {
    L.push(`## Instance sets with no evidence, inside the shared shell (${inShell.length})`, "", "*Built once for every screen \u2014 listed apart, not this screen's work. Not a failure on its own.*", "");
    for (const m of inShell.slice(0, 40)) L.push(`- ${m.setName} \u2014 ${m.instances} instance(s), e.g. \`${m.nodeIds[0]}\``);
    if (inShell.length > 40) L.push(`- \u2026and ${inShell.length - 40} more`);
    L.push("");
  }
  return L;
}
function interactionsMarkdown(r) {
  const L = [];
  const bad = r.interactions.filter((i) => i.result === "fail" || i.result === "not-probed");
  if (bad.length) {
    L.push(`## Designed interactions not confirmed (${bad.length})`, "");
    for (const i of bad) L.push(`- \`${i.nodeId}\` ${i.name || ""} \u2014 ${i.trigger} \u2192 ${i.action}${i.destinationId ? ` (${i.destinationId})` : ""}${i.source === "plan" ? " [plan]" : ""}: **${i.result}**${i.detail ? ` \u2014 ${i.detail}` : ""}`);
    L.push("");
  }
  const um = r.probe && r.probe.unmatchedInteractionEvidence || [];
  if (um.length) {
    L.push(`## Probe results that matched no designed interaction (${um.length})`, "", "*Copy nodeId and trigger verbatim from the expectation's interactions[]; these results were not graded.*", "");
    for (const u of um.slice(0, 40)) L.push(`- \`${u.nodeId}\` ${u.trigger}${u.hint ? ` \u2014 ${u.hint}` : ""}`);
    if (um.length > 40) L.push(`- \u2026and ${um.length - 40} more`);
    L.push("");
  }
  const ungraded = r.interactions.filter((i) => i.result === "undesigned" || i.result === "descoped");
  if (ungraded.length) {
    L.push(`## Interactions not graded (${ungraded.length})`, "", "*undesigned: the destination was never exported; descoped: the owner removed it (plan.descopes).*", "");
    for (const i of ungraded) L.push(`- \`${i.nodeId}\` ${i.name || ""} \u2014 ${i.trigger} \u2192 ${i.action}${i.destinationId ? ` (${i.destinationId})` : ""}: **${i.result}**${i.detail ? ` \u2014 ${i.detail}` : ""}${i.note ? ` \u2014 ${i.note}` : ""}`);
    L.push("");
  }
  const inf = r.inferred || [];
  if (inf.length) {
    L.push(`## Inferred, not designed (${inf.length})`, "", "*What the build does that the design never drew \u2014 judged against best practice and the design's intent, never 'matched'. Not part of the verdict.*", "");
    for (const x of inf.slice(0, 40)) {
      const what = [x.trigger, x.state ? `state ${x.state}` : void 0].filter((v) => !!v).join(", ");
      L.push(`- ${x.nodeId ? `\`${x.nodeId}\` ` : ""}${x.name ? `${mdText(x.name)} ` : ""}[${x.kind}]${what ? ` ${mdText(what)}` : ""}${x.built ? ` \u2014 built: ${mdText(x.built)}` : ""} \u2014 ${mdText(x.why)}`);
    }
    if (inf.length > 40) L.push(`- \u2026and ${inf.length - 40} more`);
    L.push("");
  }
  return L;
}
function gapsMarkdown(r) {
  const L = [];
  if (r.notMeasured.length) {
    L.push(`## Not measured (${r.notMeasured.length} node specs)`, "", "*Gaps in the probe, not clean results.*", "");
    for (const n of r.notMeasured.slice(0, 40)) L.push(`- \`${n.nodeId}\` ${n.name || ""} \u2014 ${n.why}`);
    if (r.notMeasured.length > 40) L.push(`- \u2026and ${r.notMeasured.length - 40} more`);
    L.push("");
  }
  if (r.fieldsNotMeasured.length) {
    L.push(`## Values the probe did not report on measured nodes (${r.fieldsNotMeasured.length})`, "");
    for (const n of r.fieldsNotMeasured.slice(0, 40)) L.push(`- \`${n.nodeId}\` ${n.name || ""} (${n.field}) \u2014 ${n.why}`);
    if (r.fieldsNotMeasured.length > 40) L.push(`- \u2026and ${r.fieldsNotMeasured.length - 40} more`);
    L.push("");
  }
  if (r.notComparable.length || r.unverifiable.length) {
    L.push(`## Excluded by method (${r.notComparable.length + r.unverifiable.length})`, "", "*Stated so they are not mistaken for passes.*", "");
    for (const n of [...r.unverifiable, ...r.notComparable].slice(0, 40)) L.push(`- \`${n.nodeId}\` ${n.name || ""} (${n.field}${"value" in n && n.value !== void 0 ? ` ${fmt(n.value)}` : ""}) \u2014 ${n.why}`);
    if (r.notComparable.length + r.unverifiable.length > 40) L.push(`- \u2026and ${r.notComparable.length + r.unverifiable.length - 40} more`);
    L.push("");
  }
  return L;
}
function probeInputMarkdown(r) {
  const L = [];
  const p = r.probe || {};
  if (p.unknownKeys && p.unknownKeys.length || p.unknownTopLevelKeys && p.unknownTopLevelKeys.length || p.duplicateNodeIds || p.interactionEvidenceOnHiddenLayers || p.measuredIdsOnHiddenLayers || p.measuredIdsNotInExpectation || p.foreignTags || p.inputNotes && p.inputNotes.length) {
    L.push("## About the probe's input", "");
    for (const k of p.unknownKeys || []) L.push(`- key \`${k.key}\` (${k.count}\xD7) is not read by verify-screen${k.canonical ? ` \u2014 the canonical key is \`${k.canonical}\`` : ""}`);
    for (const k of p.unknownTopLevelKeys || []) L.push(`- top-level key \`${k.key}\` is not read by verify-screen${k.canonical ? ` \u2014 the canonical key is \`${k.canonical}\`` : ""}`);
    if (p.duplicateNodeIds) L.push(`- ${p.duplicateNodeIds} duplicate node id(s) in nodes[] \u2014 the first measurement of each id was used`);
    if (p.measuredIdsOnHiddenLayers) L.push(`- ${p.measuredIdsOnHiddenLayers} measurement(s) are for hidden layers and were ignored`);
    for (const n of p.inputNotes || []) L.push(`- ${n}`);
    if (p.measuredIdsNotInExpectation) L.push(`- ${p.measuredIdsNotInExpectation} measured node id(s) are not in the expectation (e.g. ${(p.measuredIdsNotInExpectationSample || []).map((id) => `\`${id}\``).join(", ")}) \u2014 measured against another screen or an older expectation?`);
    if (p.interactionEvidenceOnHiddenLayers) L.push(`- ${p.interactionEvidenceOnHiddenLayers} interaction result(s) are for hidden layers and were ignored \u2014 a hidden layer cannot be driven`);
    const ft = p.foreignTags;
    if (ft) L.push(`- ${ft.total} tag(s)/id(s) on the page name no node of this expectation (informational): ${ft.prefixDrift} prefix drift (an expected node's \`;\` path under another instance id \u2014 a stale or other screen's id table?), ${ft.alias} another screen's id for one of these nodes (alias), ${ft.unknown} unknown${ft.sample.length ? ` \u2014 e.g. ${ft.sample.map((id) => `\`${id}\``).join(", ")}` : ""}`);
    L.push("");
  }
  return L;
}
var isTextRow = (field2) => /^(text|placeholder text)\b/.test(field2);
var showText = (v) => String(v).replace(/\r\n|[\n\r]/g, "\\n").replace(/\t/g, "\\t").replace(/ {2,}/g, (m) => " " + "\xB7".repeat(m.length - 1)).replace(/[^\S \t\n\r]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
var withUnit = (v, unit2) => {
  const t = fmt(v);
  return unit2 && !t.endsWith(unit2) ? t + unit2 : t;
};

// design-to-code/verify-migrate.ts
import fs21 from "node:fs";
import path22 from "node:path";

// design-to-code/verify-locate.ts
import fs20 from "node:fs";
import path21 from "node:path";
function exportDirOf(cwd) {
  const e = path21.join(cwd, EXPORT_DIR);
  return fs20.existsSync(path21.join(e, "pages")) ? e : path21.join(cwd, DESIGN_DIR);
}
function exportIndexOf(exportDir, cache) {
  if (!cache) return readExportIndex(exportDir);
  let ix = cache.indexes.get(exportDir);
  if (!ix) {
    ix = readExportIndex(exportDir);
    cache.indexes.set(exportDir, ix);
  }
  return ix;
}
function missingExport(hit, cwd) {
  if (!hit || hit.doc !== null) return null;
  return { nodeId: hit.nodeId, filed: path21.relative(cwd, hit.file).split(path21.sep).join("/"), file: hit.staleFile ?? "" };
}
var docNodeId = (doc) => screenExportOf(doc)?.nodeId || screenRoots(doc)[0]?.id || null;
var sameFile = (a, b) => path21.resolve(a) === path21.resolve(b) || canonical2(a) === canonical2(b);
function sourceOf(doc) {
  const exp = screenExportOf(doc);
  const file = exp ? exp.sourceFile : isLayerFile(doc) ? doc.sourceFile : void 0;
  if (!file) return null;
  return { file, key: exp?.sourceFileKey || null };
}
function keyedSource(src, file, exportDir, rows) {
  if (!src || src.key) return src;
  const dir = path21.relative(exportDir, path21.dirname(file)).split(path21.sep).join("/") + "/";
  const keys = new Set(rows.filter((r) => typeof r.file === "string" && r.file.startsWith(dir)).map((r) => r.sourceFileKey ?? null));
  return keys.size === 1 ? { file: src.file, key: [...keys][0] ?? null } : src;
}
function sameSource(r, src) {
  if (!src || !r.sourceFile) return null;
  return r.sourceFileKey && src.key ? r.sourceFileKey === src.key : r.sourceFile === src.file;
}
function oneSource(rows) {
  const first = rows.find((r) => r.sourceFile);
  if (!first?.sourceFile) return true;
  if (new Set(rows.flatMap((r) => r.sourceFile && r.sourceFileKey ? [r.sourceFileKey] : [])).size > 1) return false;
  const src = { file: first.sourceFile, key: first.sourceFileKey || null };
  return rows.every((r) => !r.sourceFile || sameSource(r, src) === true);
}
var filesIn = (dir) => {
  try {
    return fs20.readdirSync(dir).sort();
  } catch {
    return [];
  }
};
var pageDirsOf = (exportDir) => {
  try {
    return fs20.readdirSync(path21.join(exportDir, "pages"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path21.join(exportDir, "pages", d.name)).sort();
  } catch {
    return [];
  }
};
function locateExport(plan, planFile, cwd, cache) {
  const exportDir = exportDirOf(cwd);
  const tryFile = (rel) => {
    if (!rel) return null;
    for (const f of [path21.resolve(cwd, rel), path21.resolve(exportDir, rel)]) {
      const doc = readJsonOrNull(f, isScreenDoc);
      if (doc) return { file: f, doc };
    }
    return null;
  };
  let hit = tryFile(plan.file && /\.json$/i.test(plan.file) ? plan.file : null);
  const ix = exportIndexOf(exportDir, cache);
  const rows = ix.rows;
  const unread = (r) => ({ file: ix.fileOf(r) ?? path21.resolve(exportDir, r.file), doc: null });
  const tryRow = (r) => {
    const f = ix.fileOf(r);
    const doc = f === null ? null : readJsonOrNull(f, isScreenDoc);
    return f !== null && doc ? { file: f, doc } : unread(r);
  };
  const ids = [planNode(plan, planFile), nodeIdFromStem(plan.screen)].filter((id) => !!id);
  let row = null;
  for (const id of ids) {
    row = rows.find((r) => r.id === id) || null;
    if (row) break;
  }
  let staleFile = null;
  let noRow = false;
  let headerId = null;
  let beside = null;
  if (hit?.doc && plan.file) {
    const header = { file: hit.file, doc: hit.doc };
    const id = headerId = docNodeId(header.doc) || plan.nodeId || null;
    const filed = (id ? rows.filter((r) => r.id === id && typeof r.file === "string" && r.file) : []).map((r) => ({ r, now: tryRow(r) }));
    const own = filed.find((x) => sameFile(x.now.file, header.file));
    if (own) {
      if (!row || row.id === id) row = own.r;
    } else {
      const src = keyedSource(sourceOf(header.doc), header.file, exportDir, [...rows, ...ix.leftOut]);
      const fromSource = filed.filter((x) => sameSource(x.r, src) === true);
      const unknown = filed.filter((x) => sameSource(x.r, src) === null && (src !== null || !x.r.sourceFile || oneSource(rows)));
      const candidates = fromSource.length ? fromSource : unknown, readable = candidates.filter((x) => x.now.doc);
      const shared = !!src && !src.key && new Set(rows.flatMap((r) => r.sourceFile === src.file && r.sourceFileKey ? [r.sourceFileKey] : [])).size > 1;
      const pick = readable.length === 1 ? readable[0] : !readable.length && (fromSource.length ? !shared : unknown.length === 1) ? candidates[0] : void 0;
      const at = (doc) => Date.parse(doc && screenExportOf(doc)?.exportedAt || "");
      const headerIsLater = !!pick && at(header.doc) > (at(pick.now.doc) || Date.parse(ix.exportedAtOf(pick.r) ?? ""));
      if (pick && headerIsLater) beside = pick.r;
      if (pick && !headerIsLater) {
        hit = pick.now;
        row = pick.r;
        staleFile = plan.file;
      } else {
        row = null;
        noRow = true;
      }
    }
  }
  if (!hit && row) {
    const now = tryRow(row);
    if (now.doc || typeof row.file === "string" && row.file) {
      hit = now;
      headerId = row.id;
    }
  }
  if (!hit) return null;
  const known = beside ?? (hit.doc && row && sameFile(tryRow(row).file, hit.file) ? row : null);
  const newer = known ? ix.newerLeftOutOf(known) : void 0;
  const readAt = Date.parse(hit.doc && screenExportOf(hit.doc)?.exportedAt || "");
  if (newer && !tryRow(newer).doc && !(readAt >= Date.parse(newer.exportedAt ?? ""))) {
    staleFile = path21.relative(cwd, hit.file).split(path21.sep).join("/");
    row = newer;
    hit = unread(newer);
  }
  if (!hit.doc && staleFile === null && row) {
    const unreadFile = hit.file, of = row;
    const other = pageDirsOf(exportDir).flatMap((d) => filesIn(d).filter((n) => /\.json$/i.test(n) && nodeIdFromStem(n.slice(0, -5)) === of.id).map((n) => path21.join(d, n))).find((f) => {
      const doc = sameFile(f, unreadFile) ? null : readJsonOrNull(f, isScreenDoc);
      return !!doc && sameSource(of, sourceOf(doc)) !== false;
    });
    if (other) staleFile = path21.relative(cwd, other).split(path21.sep).join("/");
  }
  const root = hit.doc ? screenRoots(hit.doc)[0] : void 0;
  const exp = hit.doc && screenExportOf(hit.doc);
  const nodeId = hit.doc ? docNodeId(hit.doc) : headerId;
  const layerName = String(exp && exp.screen || root && root.name || !hit.doc && row?.name || "");
  if (!row && !noRow) row = rows.find((r) => r.id === nodeId) || null;
  return Object.assign(hit, { row, nodeId, layerName, sameNameRows: rows.filter((r) => String(r.name || "").trim() === layerName.trim()).length, staleFile });
}
function behaviourRef(x) {
  if (!isReportBehaviour(x)) return null;
  return { ran: x.ran, why: x.why ?? null, fail: x.summary.fail, warn: x.summary.warn, failed: x.checks.filter((c) => c.status === "fail").map((c) => c.id) };
}
function reportEntries(dir) {
  if (!fs20.existsSync(dir)) return null;
  const out = [];
  for (const f of fs20.readdirSync(dir).filter((x) => setBaseOf(x, "report") !== null).sort()) {
    const abs = path21.join(dir, f);
    const r = readJsonOrNull(abs, isVerifyReport);
    if (!r) continue;
    const stem = setBaseOf(f, "report") ?? f;
    if (!fs20.existsSync(setFile(path21.join(dir, stem), "expected")) && fs20.existsSync(setFile(path21.join(dir, stem), "retired"))) continue;
    out.push({ f, abs, stem, r, facts: null, mtimeMs: null });
  }
  return out;
}
var factsOf = (dir, x) => x.facts ??= setFactsOf(readJsonOrNull(setFile(path21.join(dir, x.stem), "expected"), isJsonObject), x.r);
function locateReports(plan, planFile, cwd, exp, cache) {
  const dir = path21.join(cwd, VERIFY_DIR);
  let entries = cache ? cache.reports.get(dir) : void 0;
  if (entries === void 0) {
    entries = reportEntries(dir);
    if (cache) cache.reports.set(dir, entries);
  }
  if (entries === null) return [];
  const e = exp === void 0 ? locateExport(plan, planFile, cwd, cache) : exp;
  const stems = new Set([
    plan.file ? path21.basename(String(plan.file)).replace(/\.json$/i, "") : null,
    e ? path21.basename(e.file).replace(/\.json$/i, "") : null,
    planFile ? path21.basename(planFile, ".json") : null,
    plan.screen ? String(plan.screen) : null
  ].filter((s) => !!s));
  const nodeId = planNode(plan, planFile);
  const layer = e ? e.layerName.trim() : null;
  const out = [];
  for (const x of entries) {
    const { r, stem, abs } = x;
    let by = null;
    if (stems.has(stem)) by = "name";
    else if (nodeId && setNodeOf(stem, factsOf(dir, x)) === nodeId) by = factsOf(dir, x).expectedId === nodeId ? "expectation frame" : "nodeId";
    else if (e && layer && e.sameNameRows <= 1 && String(r.screen || "").trim() === layer) by = "layer name";
    if (!by) continue;
    if (x.mtimeMs === null) {
      x.mtimeMs = 0;
      try {
        x.mtimeMs = fs20.statSync(abs).mtimeMs;
      } catch {
      }
    }
    out.push({
      rel: path21.relative(cwd, abs).split(path21.sep).join("/"),
      matchedBy: by,
      schema: r.schema || null,
      verdict: r.verdict || null,
      headline: r.headline || null,
      why: r.why || [],
      integrity: r.integrity || [],
      deltas: r.deltas || null,
      measuredAt: r.measuredAt || null,
      mtimeMs: x.mtimeMs,
      inputs: reportInputs(r),
      behaviour: behaviourRef(r.behaviour),
      shippedProbe: isProbeIdentity(r.inputs && r.inputs.probe)
    });
  }
  return out;
}

// design-to-code/plan-status.ts
var LIFECYCLE = /* @__PURE__ */ new Set(["pending", "awaiting-user", "abandoned"]);
var COMPUTED_STORED = /* @__PURE__ */ new Set(["verified", "verified-with-deviations", "static-only"]);
var storedText = (doc) => isJsonObject(doc) && typeof doc.status === "string" ? doc.status : null;
var isLifecycle = (s) => LIFECYCLE.has(s);
function lifecycleOf(doc) {
  const s = (storedText(doc) ?? "").trim().toLowerCase();
  return isLifecycle(s) ? s : "pending";
}
function storedComputed(doc) {
  const s = storedText(doc);
  return s !== null && COMPUTED_STORED.has(s.trim().toLowerCase()) ? s : null;
}
var REPORT_SCHEMA_V2 = "designtwin/verify-report@2";
var listed2 = (xs) => `${xs.slice(0, 6).join(", ")}${xs.length > 6 ? `, +${xs.length - 6} more` : ""}`;
function planStatus(root, o = {}) {
  const codeHashes = (plan) => fileHashes(planCodeFiles(plan || {}, root), root, o.cached);
  function codeDiff(plan, recorded) {
    const now = codeHashes(plan);
    const files = new Set(Array.isArray(plan.files) ? plan.files.map(String) : []);
    const changed = [], unhashed = [];
    for (const f of /* @__PURE__ */ new Set([...Object.keys(recorded), ...Object.keys(now)])) {
      if (recorded[f] === now[f]) continue;
      if (now[f] === void 0) changed.push(`${f} (no longer hashed: not in files[] nor a mapped module that resolves)`);
      else if (recorded[f] === void 0) {
        if (files.has(f)) changed.push(`${f} (added to files[])`);
        else unhashed.push(`${f} (now hashed: mapped module)`);
      } else changed.push(now[f] === null ? `${f} (missing)` : f);
    }
    return { changed, unhashed };
  }
  function hook(plan) {
    const h = plan.verification && plan.verification.hook;
    if (!h || !h.result) return { kind: "unchecked" };
    const matches = hookHashOf(h, plan) !== null;
    if (h.planHash && !matches) return { kind: "plan-changed" };
    if (h.result !== "pass") return { kind: "blocked", blocking: h.blocking && h.blocking.length ? h.blocking : ["the hook's last check blocked"] };
    const d = h.files ? codeDiff(plan, h.files) : { changed: [], unhashed: [] };
    const edits = recordedEdits(plan, root);
    if (edits.length) return { kind: "edited", edits, unhashed: d.unhashed };
    if (d.changed.length) return { kind: "stale", changed: d.changed, unhashed: d.unhashed };
    return { kind: "passed", complete: matches && !!h.files, unhashed: d.unhashed };
  }
  const open = (plan) => {
    if (lifecycleOf(plan) !== "pending") return false;
    const h = hook(plan);
    return h.kind !== "passed" || !h.complete;
  };
  const reports = (plan, planFile, exp) => locateReports(plan, planFile, root, exp, o.locate);
  const exportGone = (exp) => {
    const missing = missingExport(exp, root);
    return missing && staleText("", { kind: "export-missing", ...missing });
  };
  function reportVerdict(plan, planFile, exp, found) {
    const ev = verificationEvidence(plan, found, { cwd: root });
    const f = ev.facts;
    if (!found.length) {
      if (f.mode === "static-only") return { status: "static-only", reasons: [`built and checked statically \u2014 not rendered (${f.reason || "no reason recorded"})`] };
      return { status: "unverified", reasons: [`no verify report found for this screen in design/verify/ \u2014 run ${scriptCmd("verify-screen")} --expect/--compare (the report's verdict is what grants "verified")`] };
    }
    const legacy2 = found.filter((r) => r.schema !== REPORT_SCHEMA_V2);
    if (legacy2.length) return { status: "unverified", reasons: legacy2.map((r) => `${r.rel} is ${r.schema || "an unversioned report"} (its verdict: ${JSON.stringify(r.verdict)}) \u2014 it predates ${REPORT_SCHEMA_V2}, whose counts exclude hidden layers, so its verdict and figures are not reliable. Regenerate it: ${scriptCmd("verify-screen")} --expect, then --compare`) };
    const said = (r) => `${r.rel} says verdict ${JSON.stringify(r.verdict)}${r.headline ? ` (${r.headline})` : r.why.length ? `: ${r.why.join("; ")}` : ""}`;
    const fresh = reportFreshness(root, { ...o.cached ? { cached: o.cached } : {} });
    const failing = found.filter((r) => r.verdict === "fail");
    if (failing.length) return { status: "failed", reasons: failing.map((r) => said(r) + (fresh.waiversChanged(r.inputs, plan) ? ` \u2014 ${WAIVERS_CHANGED}` : "")) };
    const notPass = found.filter((r) => !isPassingVerdict(r.verdict));
    if (notPass.length) return { status: "unverified", reasons: notPass.map((r) => said(r) + (r.headline && r.integrity?.length ? ` \u2014 ${r.integrity.join("; ")}` : "")) };
    const gone = exportGone(exp);
    if (gone !== null) return { status: "unverified", reasons: [gone] };
    for (const r of found) {
      const stale = fresh.judge(r.rel, r.inputs, {
        plan,
        planFile,
        exportDoc: exp ? exp.doc : null,
        exportOf: (x) => {
          const hit = locateExport({ file: x.file, ...ifDefined("nodeId", x.nodeId) }, void 0, root, o.locate), missing = missingExport(hit, root);
          return missing ? { missing } : hit && { doc: hit.doc };
        }
      })[0];
      if (stale !== void 0) return { status: "unverified", reasons: [staleText(r.rel, stale)] };
    }
    const head = [ev.own, ...found].map((r) => r && r.inputs.code && r.inputs.code.gitHead).find(Boolean);
    const withDeviations = found.filter((r) => r.verdict === "pass-with-deviations");
    const says = withDeviations.length ? `says pass (${withDeviations.map((r) => r.rel).join(", ")}: pass-with-deviations \u2014 accepted deltas / descoped interactions are listed in the report)` : "says pass";
    return {
      status: withDeviations.length ? "verified-with-deviations" : "verified",
      reasons: [`${found.map((r) => r.rel).join(", ")} ${says} and measured this design and exactly these files (by content)${head ? ` \u2014 at git ${head.slice(0, 12)}` : ""}`]
    };
  }
  function status(plan, so = {}) {
    const notes = [];
    const stored = storedComputed(plan);
    if (stored !== null) notes.push(`the stored "status": "${stored}" was not confirmed by the current hook and is ignored \u2014 status is computed, never stored`);
    const life = lifecycleOf(plan);
    if (life !== "pending") return { status: life, reasons: [life === "abandoned" ? 'retired by hand ("status": "abandoned")' : 'paused on a question for the user ("status": "awaiting-user")'], reports: [] };
    const exp = so.export === void 0 ? locateExport(plan, so.planFile, root, o.locate) : so.export;
    const found = so.reports || reports(plan, so.planFile, exp);
    const rv = reportVerdict(plan, so.planFile, exp, found);
    const h = hook(plan);
    let hookState = null, hookWhy = [];
    switch (h.kind) {
      case "unchecked":
        hookState = "pending";
        hookWhy = ["the build-screen Stop hook has not checked this plan"];
        break;
      case "plan-changed":
        hookState = "pending";
        hookWhy = ["the plan changed after the hook's last check"];
        break;
      case "blocked":
        hookState = "blocked";
        hookWhy = h.blocking;
        break;
      case "edited":
        hookState = "blocked";
        hookWhy = h.edits;
        break;
      case "stale":
        hookState = "stale";
        hookWhy = [`file(s) changed since the hook passed: ${listed2(h.changed)}`];
        break;
      case "passed":
        break;
    }
    const unhashed = "unhashed" in h ? h.unhashed : [];
    const unhashedWhy = unhashed.length ? [`hook: not hashed by the hook's last check (its record predates hashing of mapped modules), so not a change: ${listed2(unhashed)} \u2014 the hook's next check of this plan records it; until then an edit to it does not reopen the plan (\`verify-build <plan>\` re-checks now)`] : [];
    const gone = rv.status === "unverified" ? exportGone(exp) : null;
    if (gone !== null && !rv.reasons.includes(gone)) rv.reasons.unshift(gone);
    const reportWhy = rv.reasons.map((r) => (hookState ? "report: " : "") + r);
    if (rv.status === "failed") return { status: "failed", reasons: notes.concat(reportWhy, hookWhy.map((x) => "hook: " + x), unhashedWhy), reports: found };
    if (hookState) return { status: hookState, reasons: notes.concat(hookWhy, reportWhy, unhashedWhy), reports: found };
    return { status: rv.status, reasons: notes.concat(rv.status === "verified" || rv.status === "verified-with-deviations" ? ["hook passed; " + rv.reasons[0]] : rv.reasons, unhashedWhy), reports: found };
  }
  return { root, codeHashes, hook, open, reports, status };
}

// design-to-code/verify-migrate.ts
var slash4 = (p) => p.split(path22.sep).join("/");
var exists2 = (p) => fs21.existsSync(p);
function sameFile2(a, b) {
  try {
    const x = fs21.statSync(a, { bigint: true }), y = fs21.statSync(b, { bigint: true });
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return false;
  }
}
function openRunOf(base) {
  const st = readStatus(base);
  return st && st !== "v1" && !TERMINAL_PHASES.includes(st.phase) ? `run ${st.runId} of ${path22.basename(base)} is open (phase ${st.phase}, ${st.at}) \u2014 wait for it to end, then --migrate` : null;
}
var HAND_FIELDS = ["verification.a11y.report", "verification.artifacts"];
function rewriteRefs(plan, map, write2) {
  const changed = [];
  const v = plan.verification;
  if (!isJsonObject(v)) return changed;
  const one = (o, key, field2) => {
    const ref2 = o[key];
    if (typeof ref2 !== "string") return;
    const to = map(ref2, field2);
    if (to === null) return;
    if (write2) o[key] = to;
    if (!changed.includes(field2)) changed.push(field2);
  };
  const list = (arts, field2) => {
    if (Array.isArray(arts)) arts.forEach((a, i) => {
      if (typeof a !== "string") return;
      const to = map(a, field2);
      if (to === null) return;
      if (write2) arts[i] = to;
      if (!changed.includes(field2)) changed.push(field2);
    });
  };
  const rec = v.recorded;
  if (isJsonObject(rec)) {
    one(rec, "report", "verification.recorded.report");
    if (isJsonObject(rec.a11y)) one(rec.a11y, "report", "verification.recorded.a11y.report");
    list(rec.artifacts, "verification.recorded.artifacts");
  }
  if (isJsonObject(v.a11y)) one(v.a11y, "report", "verification.a11y.report");
  list(v.artifacts, "verification.artifacts");
  return changed;
}
function recordedReport2(plan) {
  const v = plan.verification;
  const rec = isJsonObject(v) ? v.recorded : void 0;
  return isJsonObject(rec) && typeof rec.report === "string" && rec.report ? { report: rec.report, sha: rec.reportSha256 } : null;
}
function migrate(opts) {
  const out = opts.out ?? ((l) => {
    console.log(l);
  });
  const err = opts.err ?? ((l) => {
    console.error(l);
  });
  const cwd = path22.resolve(opts.cwd);
  const verifyDir = path22.resolve(cwd, opts.verifyDir);
  const planDir = path22.resolve(cwd, opts.planDir ?? PLAN_DIR);
  const exportDir = opts.exportDir !== void 0 ? path22.resolve(cwd, opts.exportDir) : findExportDir(cwd).dir;
  const shown = (abs) => slash4(path22.relative(cwd, abs)) || ".";
  const roots = [cwd, canonical2(cwd)];
  const shownAnywhere = (abs) => {
    for (const root of roots) {
      const rel = path22.relative(root, abs);
      if (rel && !rel.startsWith("..") && !path22.isAbsolute(rel)) return slash4(rel);
    }
    return slash4(abs);
  };
  const link = opts.link ?? fs21.linkSync;
  const skip = (result2, set, why) => {
    result2.skipped.push({ set, why });
    err(`skip    ${shown(path22.join(verifyDir, set))}: ${why[0] ?? ""}`);
    for (const w of why.slice(1)) err(`        ${w}`);
  };
  const first = { steps: [], done: [], skipped: [], rolledBack: [] };
  for (const file of listJournals(verifyDir)) {
    const j = readJournal(file);
    if ("why" in j) {
      skip(first, path22.basename(file), [`${shown(file)}: ${j.why} \u2014 not a journal --migrate wrote; remove it by hand`]);
      continue;
    }
    const what = `an interrupted migration of ${j.set} -> ${j.to} (${j.at}) left ${shown(file)}`;
    if (!opts.apply) {
      skip(first, j.set, [`${what} \u2014 --migrate --apply rolls it back first (every file to its old name, every plan it rewrote to its old bytes), then migrates`]);
      continue;
    }
    opts.journalRead?.(file);
    const rb = rollbackJournal(file, j, { cwd, verifyDir, planDir, link });
    if ("gone" in rb) {
      err(`note  ${shown(file)} is gone: the migration of ${j.set} -> ${j.to} ended while its status locks were awaited \u2014 nothing to roll back`);
      continue;
    }
    const now = `an interrupted migration of ${rb.j.set} -> ${rb.j.to} (${rb.j.at}) left ${shown(file)}`;
    if (rb.retry) {
      skip(first, j.set, [`${now} \u2014 rolled back in part; the journal stays, so --migrate --apply tries again:`, ...rb.left.map((x) => `  ${x}`)]);
      continue;
    }
    first.rolledBack.push(j.set);
    out(`rolled back ${shown(path22.join(verifyDir, j.set))}: ${now} \u2014 every file is under its old name again`);
    for (const x of rb.left) err(`note  ${x}`);
  }
  if (first.skipped.length) {
    err(`nothing migrated: ${first.skipped.length} interrupted migration(s) to roll back first`);
    return first;
  }
  const steps = planMigration({ cwd, verifyDir, planDir, exportDir });
  const result = { ...first, steps };
  for (const s of steps) {
    if (s.kind === "skip") {
      skip(result, s.set, s.why);
      continue;
    }
    if (s.kind === "retire") {
      out(`${opts.apply ? "retire " : "would retire"}  ${shown(s.file.from)} -> ${path22.basename(s.file.to)} (node ${s.nodeId} already has ${shown(path22.join(verifyDir, s.canonical))}; its other files stay under ${s.set})`);
    } else {
      out(`${opts.apply ? "migrate" : "would migrate"} ${shown(path22.join(verifyDir, s.set))} -> ${s.to} (node ${s.nodeId}): ${s.files.length} file(s)`);
      for (const f of s.files) out(`  rename  ${path22.basename(f.from)} -> ${path22.basename(f.to)}`);
      const liveOld = liveStatusFile(path22.join(verifyDir, s.set)), liveNew = liveStatusFile(path22.join(verifyDir, s.to));
      if (exists2(liveOld) && !exists2(liveNew)) out(`  live    ${shownAnywhere(liveOld)} -> ${path22.basename(liveNew)}`);
      for (const p of s.plans) out(`  plan    ${p.rel}: ${[...p.names].map(([a, b]) => `${a} -> ${b}`).join(", ")}`);
    }
    if (!opts.apply) continue;
    const r = s.kind === "retire" ? applyRetire(s, { cwd, verifyDir, planDir, link }) : applyRename(s, { cwd, verifyDir, planDir, link, postCheck: opts.postCheck, crashAt: opts.crashAt });
    if (r.why.length) skip(result, s.set, r.why);
    else result.done.push(s.set);
    for (const n of r.notes) err(`note  ${n}`);
  }
  const moving = steps.filter((s) => s.kind !== "skip").length;
  if (!steps.length) err(`nothing to migrate: every verify set in ${shown(verifyDir)} is named <Layer>__<id> or <Layer>__<id>.<variant>`);
  else if (!opts.apply) err(`dry run \u2014 nothing written: ${moving} set(s) to migrate or retire, ${result.skipped.length} skipped; pass --apply to do it`);
  else err(`${result.done.length} set(s) migrated or retired, ${result.skipped.length} skipped`);
  return result;
}
function readPlans(planDir, cwd) {
  const out = [];
  for (const f of listPlans(planDir)) {
    const file = path22.join(planDir, f);
    try {
      out.push({ file, rel: slash4(path22.relative(cwd, file)), plan: parsePlanText(fs21.readFileSync(file, "utf8"), file) });
    } catch {
    }
  }
  return out;
}
function namedFile(ref2, field2, planFile, d) {
  if (field2 !== "verification.a11y.report") {
    const abs = path22.resolve(d.cwd, ref2);
    return path22.dirname(abs) === d.verifyDir ? path22.basename(abs) : null;
  }
  for (const abs of [path22.resolve(d.cwd, ref2), path22.resolve(path22.dirname(planFile), ref2)]) {
    if (path22.dirname(abs) === d.verifyDir) return path22.basename(abs);
  }
  return /[\\/]/.test(ref2) ? null : ref2;
}
var respell = (ref2, from, to) => ref2.endsWith(from) ? ref2.slice(0, ref2.length - from.length) + to : to;
var RECORD_THE_NODE = "run verify-screen --expect (no --variant; it writes the node's <Layer>__<id> base set), measure that set and run --compare --record-plan on it (it replaces the block), then --migrate retires this set (a base set) or renames it (a variant)";
function planBlocks(p, names, d) {
  const edits = recordedEditFacts(p.plan, d.cwd);
  if (edits.length) {
    return [
      `${p.rel} has a hand-edited record, and it cannot be re-recorded under this legacy name (verify-screen --compare refuses one) \u2014 restore the block (undo the edit); or ${RECORD_THE_NODE}; residuals go in deviations[]. The record's findings:`,
      ...edits.map((e) => `  ${e.fact}`)
    ];
  }
  const rec = recordedReport2(p.plan);
  if (rec) {
    const name = namedFile(rec.report, "verification.recorded.report", p.file, d);
    if (name !== null && names.has(name) && reportRecordNames(rec.report, rec.sha, d.cwd) === null) {
      return [`${p.rel}: verification.recorded.reportSha256 does not name ${rec.report} as it is on disk (an older record, or the report changed) \u2014 restore the report the record names; or ${RECORD_THE_NODE}. Renaming now would hide the difference`];
    }
  }
  return [];
}
var freshRefs = (d) => (p) => planStatus(d.cwd).reports(p.plan, p.file);
function plansFinding(plans, set, d, refsOf) {
  if (path22.resolve(d.verifyDir) !== path22.join(d.cwd, VERIFY_DIR)) return [];
  const rel = slash4(path22.relative(d.cwd, setFile(path22.join(d.verifyDir, set), "report")));
  return plans.flatMap((p) => {
    const ref2 = refsOf(p).find((r) => r.rel === rel);
    return ref2 ? [{ p, ref: ref2 }] : [];
  });
}
function nameOnlyBlocks(plans, set, id, d, refsOf) {
  return plansFinding(plans, set, d, refsOf).filter((f) => f.ref.matchedBy === "name").flatMap(({ p }) => {
    const pid = planNode(p.plan, p.file);
    if (pid === id) return [];
    if (pid === null) return [`${p.rel} finds this set only by its name \u2014 add \`"nodeId": "${id}"\` to it, then --migrate`];
    return [`${p.rel} is a plan of node ${pid}, and finds this set (of node ${id}) only by its name \u2014 if the plan is of node ${id}, give it \`"nodeId": "${id}"\`; if not, the set is another screen's: retire it or verify node ${pid} under its own set; then --migrate`];
  });
}
function dashFiles(verifyDir, set) {
  const own = /* @__PURE__ */ new Set([`${set}-diff.png`]);
  for (const tail of [SET_FILE.measured, SET_FILE.report]) {
    const doc = readJsonOrNull(path22.join(verifyDir, set + tail), isJsonObject);
    const arts = doc && Array.isArray(doc.artifacts) ? doc.artifacts : [];
    for (const a of arts) if (typeof a === "string" && path22.basename(a).startsWith(set + "-")) own.add(path22.basename(a));
  }
  return own;
}
function planMigration(d) {
  const sets = allSets(d.verifyDir);
  if (!sets.length) return [];
  const names = sets.map((s) => s.name).sort((a, b) => b.length - a.length);
  const dashCache = /* @__PURE__ */ new Map();
  const ownsDash = (set, file) => getOrInit(dashCache, set, () => dashFiles(d.verifyDir, set)).has(file);
  const filesOf = /* @__PURE__ */ new Map();
  for (const e of fs21.readdirSync(d.verifyDir, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const longest = names.find((n) => e.name.startsWith(n + ".") || e.name.startsWith(n + "-"));
    const owner = longest !== void 0 && (e.name.startsWith(longest + ".") || ownsDash(longest, e.name)) ? longest : void 0;
    if (owner !== void 0) filesOf.set(owner, [...filesOf.get(owner) ?? [], e.name]);
  }
  const live = sets.filter((s) => !s.retired).map((s) => s.name);
  const legacy2 = live.filter((n) => parseSetName(n) === null);
  if (!legacy2.length) return [];
  const steps = [];
  const hasIndex = hasExportIndex(d.exportDir);
  const art = nodeArtefacts(d.cwd, { verifyDir: d.verifyDir });
  const byId = /* @__PURE__ */ new Map();
  for (const name of legacy2) {
    const ids = art.setIds(name);
    if (ids.length > 1) {
      steps.push({ kind: "skip", set: name, why: [`its name, expectation and report carry nodes ${ids.join(" and ")} \u2014 retire the stale one by hand`] });
      continue;
    }
    let id = ids[0] ?? null;
    if (id === null) {
      const k = screenKey(name, { exportDir: d.exportDir, planDir: d.planDir });
      if (k.status !== "resolved") {
        steps.push({ kind: "skip", set: name, why: [`no node id: its expectation and report name none, and the name gives none (${k.why})`] });
        continue;
      }
      id = k.nodeId;
    }
    byId.set(id, [...byId.get(id) ?? [], name]);
  }
  const plans = readPlans(d.planDir, d.cwd);
  const refCache = /* @__PURE__ */ new Map();
  const fresh = freshRefs(d);
  const refsOf = (p) => getOrInit(refCache, p.file, () => fresh(p));
  const taken = new Set(sets.map((s) => s.name));
  for (const [id, group] of byId) {
    const row = hasIndex ? resolveScreen(d.exportDir, id) : null;
    const indexed = row && row.status === "resolved" ? row.row.name : null;
    const layerOf = (name) => {
      if (indexed !== null) return indexed;
      const f = setFacts(d.verifyDir, name);
      return f.expectedName ?? f.reportScreen;
    };
    const first = group[0] ?? "";
    const k = art.claim("verify set", id, { layerName: layerOf(first) ?? first });
    if (!k.ok) {
      for (const name of group) steps.push({ kind: "skip", set: name, why: [`${k.why}, then --migrate`] });
      continue;
    }
    const T = k.name;
    const baseExists = live.includes(T);
    const parentOf = /* @__PURE__ */ new Map();
    const cutOf = /* @__PURE__ */ new Map();
    for (const name of group) {
      const cands = /* @__PURE__ */ new Set([T, ...group.filter((g) => g !== name)]);
      for (let i = 1; i < name.length; i++) {
        const p = name.slice(0, i);
        if (".@-".includes(name[i] ?? "") && /^[A-Za-z0-9_]+$/.test(p) && nodeIdFromStem(p) === id) cands.add(p);
      }
      let best;
      for (const c of cands) if (name.length > c.length + 1 && name.startsWith(c) && ".@-".includes(name[c.length] ?? "") && (best === void 0 || c.length > best.length)) best = c;
      if (best !== void 0) {
        parentOf.set(name, best);
        cutOf.set(name, best.length + 1);
        continue;
      }
      const layer = layerOf(name);
      if (layer === null) continue;
      for (let i = 1; i < name.length - 1; i++) {
        if (".@".includes(name[i] ?? "") && safe(name.slice(0, i)) === safe(layer)) {
          parentOf.set(name, T);
          cutOf.set(name, i + 1);
          break;
        }
      }
    }
    const slugOf = (name) => {
      const p = parentOf.get(name);
      if (p === void 0) return "";
      const own = variantSlug(name.slice(cutOf.get(name) ?? p.length + 1));
      const up = group.includes(p) ? slugOf(p) : "";
      return up && own ? `${up}-${own}` : up || own;
    };
    const roots = group.filter((n) => !parentOf.has(n));
    const rootOf = (name) => {
      let n = name;
      for (let p = parentOf.get(n); p !== void 0 && group.includes(p); p = parentOf.get(n)) n = p;
      return n;
    };
    const wanted = /* @__PURE__ */ new Map();
    const plannedTo = /* @__PURE__ */ new Map();
    for (const name of group) {
      if (roots.length > 1 && roots.includes(rootOf(name))) continue;
      const isRoot = !parentOf.has(name);
      const slug = slugOf(name);
      if (!isRoot && !slug) {
        steps.push({ kind: "skip", set: name, why: [`its name extends ${parentOf.get(name) ?? "?"} by nothing a variant slug can keep \u2014 rename it by hand`] });
        continue;
      }
      if (!isRoot && !isVariantSlug(slug)) {
        steps.push({ kind: "skip", set: name, why: [`variant '${slug}' is not a slug a set can take (${RESERVED_SLUGS.has(slug) ? "reserved: it names a file of a set" : `longer than ${MAX_SLUG} characters`}) \u2014 rename it by hand`] });
        continue;
      }
      const to = isRoot ? T : formatSetName(T, slug);
      plannedTo.set(name, to);
      wanted.set(to, [...wanted.get(to) ?? [], name]);
    }
    if (roots.length > 1) {
      const why = `${roots.length} legacy sets of node ${id} extend no other name (${roots.join(", ")}) \u2014 which one is the screen is your call: retire the others (mv <S>.expected.json <S>.expected.json.retired), then --migrate`;
      for (const name of group) if (roots.includes(rootOf(name))) steps.push({ kind: "skip", set: name, why: [why] });
    }
    const variantsAfter = [...variantsOf(d.verifyDir, T), ...[...plannedTo.values()].flatMap((t) => {
      const v = parseSetName(t)?.variant;
      return v ? [v] : [];
    })];
    for (const [name, to] of plannedTo) {
      const rivals = wanted.get(to) ?? [];
      if (rivals.length > 1) {
        steps.push({ kind: "skip", set: name, why: [`${rivals.join(" and ")} would both become ${to} \u2014 retire one by hand`] });
        continue;
      }
      const slug = parseSetName(to)?.variant ?? null;
      const overlap = slug !== null ? variantOverlap(slug, variantsAfter) : null;
      if (slug !== null && overlap !== null) {
        steps.push({ kind: "skip", set: name, why: [`variant '${slug}' overlaps '${overlap}' by "-" (<set>-<state>.png of one names a screenshot of the other) \u2014 rename one by hand`] });
        continue;
      }
      const open = openRunOf(path22.join(d.verifyDir, name)) ?? openRunOf(path22.join(d.verifyDir, to));
      if (open) {
        steps.push({ kind: "skip", set: name, why: [open] });
        continue;
      }
      const files = (filesOf.get(name) ?? []).sort();
      const report = setFile(name, "report");
      if (to === T && baseExists) {
        const recording = plans.filter((p) => {
          const r = recordedReport2(p.plan);
          return r !== null && namedFile(r.report, "verification.recorded.report", p.file, d) === report;
        }).map((p) => p.rel);
        if (recording.length) {
          steps.push({ kind: "skip", set: name, why: [`node ${id} already has ${T}, and ${recording.join(", ")} still record${recording.length === 1 ? "s" : ""} ${report} \u2014 re-run verify-screen --compare --record-plan on ${T}, then --migrate`] });
          continue;
        }
        const byName = nameOnlyBlocks(plans, name, id, d, refsOf);
        if (byName.length) {
          steps.push({ kind: "skip", set: name, why: byName });
          continue;
        }
        const from = setFile(path22.join(d.verifyDir, name), "expected");
        if (!exists2(from)) {
          steps.push({ kind: "skip", set: name, why: [`node ${id} already has ${T}, and this set has no expectation to retire \u2014 move its files aside by hand`] });
          continue;
        }
        const retired = setFile(path22.join(d.verifyDir, name), "retired");
        if (exists2(retired) && !sameFile2(from, retired)) {
          steps.push({ kind: "skip", set: name, why: [`${path22.basename(retired)} already exists \u2014 refusing to replace it`] });
          continue;
        }
        steps.push({ kind: "retire", set: name, nodeId: id, canonical: T, file: { from, to: retired } });
        continue;
      }
      if (taken.has(to)) {
        steps.push({ kind: "skip", set: name, why: [`${to} already exists in the verify dir \u2014 refusing to merge two sets; retire one by hand`] });
        continue;
      }
      const moves = files.map((f) => ({ from: path22.join(d.verifyDir, f), to: path22.join(d.verifyDir, to + f.slice(name.length)) }));
      const clash = moves.filter((m) => exists2(m.to) && !sameFile2(m.from, m.to)).map((m) => path22.basename(m.to));
      if (clash.length) {
        steps.push({ kind: "skip", set: name, why: [`refusing to replace ${clash.join(", ")}`] });
        continue;
      }
      const nameMap = new Map(files.map((f) => [f, to + f.slice(name.length)]));
      const edits = [];
      const blocks = [];
      for (const p of plans) {
        const used = /* @__PURE__ */ new Map();
        rewriteRefs(p.plan, (ref2, field2) => {
          const n = namedFile(ref2, field2, p.file, d);
          const nn = n === null ? void 0 : nameMap.get(n);
          if (n !== null && nn !== void 0) used.set(n, nn);
          return null;
        }, false);
        if (!used.size) continue;
        blocks.push(...planBlocks(p, nameMap, d));
        edits.push({ file: p.file, rel: p.rel, names: used });
      }
      blocks.push(...nameOnlyBlocks(plans, name, id, d, refsOf));
      if (blocks.length) {
        steps.push({ kind: "skip", set: name, why: blocks });
        continue;
      }
      steps.push({ kind: "rename", set: name, to, nodeId: id, files: moves, plans: edits });
      taken.add(to);
    }
  }
  const order = new Map(legacy2.map((n, i) => [n, i]));
  return steps.sort((a, b) => (order.get(a.set) ?? 0) - (order.get(b.set) ?? 0));
}
var STATUS_LOCK2 = { waitMs: 15e3 };
function lockStatuses(bases) {
  const locks = [];
  const taken = [];
  for (const file of [...new Set(bases.map(lockFileOfStatus))].sort()) {
    if (taken.some((t) => t.toLowerCase() === file.toLowerCase() && sameFile2(t, file))) continue;
    try {
      locks.push(acquireFileLock(file, STATUS_LOCK2));
      taken.push(file);
    } catch (e) {
      for (const l of locks) l.release();
      return { why: `the status lock ${file} could not be taken: ${errMsg(e)}` };
    }
  }
  return { locks };
}
var NO_HARD_LINKS = /* @__PURE__ */ new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EXDEV", "EMLINK"]);
function noHardLinks(code, platform = process.platform) {
  return code !== void 0 && (NO_HARD_LINKS.has(code) || code === "EISDIR" && platform === "win32");
}
function moveNoReplace(from, to, link) {
  try {
    link(from, to);
  } catch (e) {
    const code = errCode(e);
    const noLinks = noHardLinks(code);
    if (code === "EEXIST" || noLinks && exists2(to)) throw new Error(`${path22.basename(to)} appeared during the move \u2014 refusing to replace it`);
    if (!noLinks) throw e;
    fs21.renameSync(from, to);
    return;
  }
  try {
    fs21.unlinkSync(from);
  } catch (e) {
    try {
      fs21.unlinkSync(to);
    } catch {
    }
    throw e;
  }
}
function doMove(m, link) {
  if (m.tmp === void 0) {
    moveNoReplace(m.from, m.to, link);
    return;
  }
  fs21.renameSync(m.from, m.tmp);
  try {
    moveNoReplace(m.tmp, m.to, link);
  } catch (e) {
    fs21.renameSync(m.tmp, m.from);
    throw e;
  }
}
function listed3(p) {
  try {
    return fs21.readdirSync(path22.dirname(p)).includes(path22.basename(p));
  } catch {
    return false;
  }
}
function undoMove(m, link) {
  const name = path22.basename;
  try {
    if (m.tmp !== void 0 && listed3(m.tmp)) {
      if (listed3(m.from)) return `${name(m.tmp)} and ${name(m.from)} both exist \u2014 keep one by hand`;
      if (listed3(m.to) && sameFile2(m.tmp, m.to)) fs21.unlinkSync(m.to);
      moveNoReplace(m.tmp, m.from, link);
      return null;
    }
    const atFrom = listed3(m.from), atTo = listed3(m.to);
    if (atFrom && atTo) {
      if (!sameFile2(m.from, m.to)) return `${name(m.from)} and ${name(m.to)} both exist \u2014 keep one by hand`;
      fs21.unlinkSync(m.to);
      return null;
    }
    if (atFrom) return null;
    if (!atTo) return `${name(m.from)} is gone and ${name(m.to)} is not there \u2014 restore it by hand`;
    if (m.from.toLowerCase() !== m.to.toLowerCase()) {
      moveNoReplace(m.to, m.from, link);
      return null;
    }
    const tmp = m.to + tmpSuffix();
    fs21.renameSync(m.to, tmp);
    try {
      moveNoReplace(tmp, m.from, link);
    } catch (e) {
      fs21.renameSync(tmp, m.to);
      throw e;
    }
    return null;
  } catch (e) {
    return `${name(m.to)} could not be renamed back to ${name(m.from)}: ${errMsg(e)}`;
  }
}
var readText = (file) => {
  try {
    return fs21.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};
function restorePlan(w, cwd) {
  const rel = slash4(path22.relative(cwd, w.file));
  try {
    const lock = acquireFileLock(planLockFile(w.file));
    try {
      const now = readText(w.file);
      if (now === w.before) return null;
      if (now !== w.after) return { why: `${rel} was written again after the migration rewrote it \u2014 left as it is (a path in it may name a renamed file: fix it by hand)`, final: true };
      writeFileAtomic(w.file, w.before);
      return null;
    } finally {
      lock.release();
    }
  } catch (e) {
    return { why: `${rel} could not be restored: ${errMsg(e)}`, final: false };
  }
}
function settle(plans, moves, link) {
  const all = [...plans, ...moves.map((m) => {
    const why = undoMove(m, link);
    return why === null ? null : { why, final: false };
  })].filter((x) => x !== null);
  return { left: all.map((x) => x.why), retry: all.some((x) => !x.final) };
}
var JOURNAL_SCHEMA = "designtwin/verify-migrate-journal@1";
function listJournals(verifyDir) {
  try {
    return fs21.readdirSync(verifyDir).filter(isJournalFile).sort().map((f) => path22.join(verifyDir, f));
  } catch {
    return [];
  }
}
var isName = (x) => typeof x === "string" && x !== "" && x !== "." && x !== ".." && !/[\\/]/.test(x);
function readJournal(file) {
  let j;
  try {
    const x = JSON.parse(fs21.readFileSync(file, "utf8"));
    j = x;
  } catch (e) {
    return { why: `unreadable (${errMsg(e)})` };
  }
  if (!isJsonObject(j) || j.schema !== JOURNAL_SCHEMA) return { why: `no ${JOURNAL_SCHEMA} schema` };
  const { set, to, at, moves, live, plans } = j;
  if (!isName(set) || !isName(to) || typeof at !== "string" || typeof live !== "boolean" || !Array.isArray(moves) || !Array.isArray(plans)) return { why: "malformed" };
  const ms = [];
  for (const m of moves) {
    if (!isJsonObject(m) || !isName(m.from) || !isName(m.to) || m.tmp !== void 0 && !isName(m.tmp)) return { why: "a move that is not two file names" };
    ms.push({ from: m.from, to: m.to, ...m.tmp !== void 0 ? { tmp: m.tmp } : {} });
  }
  const ps = [];
  for (const p of plans) {
    if (!isJsonObject(p) || !isName(p.file) || !p.file.endsWith(".json") || typeof p.before !== "string" || p.after !== void 0 && typeof p.after !== "string") return { why: "a plan entry that is not a plan file name and its bytes" };
    ps.push({ file: p.file, before: p.before, ...p.after !== void 0 ? { after: p.after } : {} });
  }
  return { schema: JOURNAL_SCHEMA, set, to, at, moves: ms, live, plans: ps };
}
function journalMoves(j, verifyDir) {
  const abs = (n) => path22.join(verifyDir, n);
  const files = j.moves.map((m) => ({ from: abs(m.from), to: abs(m.to), ...m.tmp !== void 0 ? { tmp: abs(m.tmp) } : {} }));
  return j.live ? [...files, { from: liveStatusFile(abs(j.set)), to: liveStatusFile(abs(j.to)) }] : files;
}
function rollbackJournal(file, read2, d) {
  const held = lockStatuses([path22.join(d.verifyDir, read2.set), path22.join(d.verifyDir, read2.to)]);
  if ("why" in held) return { j: read2, left: [held.why], retry: true };
  try {
    if (!exists2(file)) return { gone: true };
    const j = readJournal(file);
    if ("why" in j) return { j: read2, left: [`${path22.basename(file)} is ${j.why} now \u2014 run --migrate again`], retry: true };
    if (j.set !== read2.set || j.to !== read2.to) return { j: read2, left: [`${path22.basename(file)} names another migration now (${j.set} -> ${j.to}) \u2014 run --migrate again`], retry: true };
    const plans = j.plans.flatMap((p) => p.after === void 0 ? [] : [restorePlan({ file: path22.join(d.planDir, p.file), before: p.before, after: p.after }, d.cwd)]);
    const { left, retry } = settle(plans, journalMoves(j, d.verifyDir).reverse(), d.link);
    if (!retry) fs21.rmSync(file, { force: true });
    return { j, left, retry };
  } finally {
    for (const l of held.locks) l.release();
  }
}
var Crash = class extends Error {
};
function applyRetire(s, d) {
  const base = path22.join(d.verifyDir, s.set);
  const held = lockStatuses([base]);
  if ("why" in held) return { why: [held.why], notes: [] };
  try {
    const open = openRunOf(base);
    if (open) return { why: [open], notes: [] };
    const report = setFile(s.set, "report");
    const plans = readPlans(d.planDir, d.cwd);
    const recording = plans.filter((p) => {
      const r = recordedReport2(p.plan);
      return r !== null && namedFile(r.report, "verification.recorded.report", p.file, d) === report;
    });
    if (recording.length) return { why: [`${recording.map((p) => p.rel).join(", ")} now record${recording.length === 1 ? "s" : ""} ${report} \u2014 re-run verify-screen --compare --record-plan on ${s.canonical}, then --migrate`], notes: [] };
    const byName = nameOnlyBlocks(plans, s.set, s.nodeId, d, freshRefs(d));
    if (byName.length) return { why: byName, notes: [] };
    if (exists2(s.file.to)) {
      if (!sameFile2(s.file.from, s.file.to)) return { why: [`${path22.basename(s.file.to)} already exists \u2014 refusing to replace it`], notes: [] };
      fs21.unlinkSync(s.file.from);
      return { why: [], notes: [`${path22.basename(s.file.from)} and ${path22.basename(s.file.to)} were one file (a retire that was interrupted) \u2014 finished`] };
    }
    moveNoReplace(s.file.from, s.file.to, d.link);
    return { why: [], notes: [] };
  } catch (e) {
    return { why: [`retiring failed: ${errMsg(e)}`], notes: [] };
  } finally {
    for (const l of held.locks) l.release();
  }
}
function applyRename(s, d) {
  const oldBase = path22.join(d.verifyDir, s.set), newBase = path22.join(d.verifyDir, s.to);
  const held = lockStatuses([oldBase, newBase]);
  if ("why" in held) return { why: [held.why], notes: [] };
  const notes = [];
  const moved = [];
  const writes = [];
  const journal = journalFile(d.verifyDir, s.set);
  let journaled = false;
  const rollback = () => {
    const { left, retry } = settle(writes.map((w) => restorePlan(w, d.cwd)), [...moved].reverse(), d.link);
    if (journaled && !retry) fs21.rmSync(journal, { force: true });
    keepJournal = journaled && retry;
    return left;
  };
  let keepJournal = false;
  const undone = (left) => !left.length ? "every rename undone and every plan restored" : keepJournal ? `undone in part (${path22.basename(journal)} stays: --migrate --apply tries again)` : "undone in part (see below)";
  const crash = () => {
    if (!d.crashAt) return;
    try {
      d.crashAt({ moved: moved.length, plansWritten: writes.length });
    } catch (e) {
      throw new Crash(errMsg(e));
    }
  };
  try {
    const open = openRunOf(oldBase) ?? openRunOf(newBase);
    if (open) return { why: [open], notes };
    const clash = s.files.filter((m) => !exists2(m.from) || exists2(m.to) && !sameFile2(m.from, m.to));
    if (clash.length) return { why: [`the verify dir changed since it was read (${clash.map((m) => path22.basename(m.from)).join(", ")}) \u2014 run --migrate again`], notes };
    if (exists2(journal)) return { why: [`${path22.basename(journal)} already exists \u2014 run --migrate again (it rolls that migration back first)`], notes };
    const plans = readPlans(d.planDir, d.cwd);
    const nameMap = new Map(s.files.map((m) => [path22.basename(m.from), path22.basename(m.to)]));
    const touched = plans.filter((p) => rewriteRefs(p.plan, (ref2, field2) => {
      const n = namedFile(ref2, field2, p.file, d);
      return n !== null && nameMap.has(n) ? "" : null;
    }, false).length > 0);
    const refsOf = freshRefs(d);
    const blocks = [...touched.flatMap((p) => planBlocks(p, nameMap, d)), ...nameOnlyBlocks(plans, s.set, s.nodeId, d, refsOf)];
    if (blocks.length) return { why: blocks, notes };
    const finders = plansFinding(plans, s.set, d, refsOf).map((f) => f.p);
    const newReportRel = slash4(path22.relative(d.cwd, setFile(newBase, "report")));
    const hadRecord = new Set(touched.filter((p) => {
      const r = recordedReport2(p.plan);
      return r !== null && reportRecordNames(r.report, r.sha, d.cwd) !== null;
    }).map((p) => p.file));
    const moves = s.files.filter((m) => m.from !== m.to).map((m) => m.from.toLowerCase() === m.to.toLowerCase() || sameFile2(m.from, m.to) ? { ...m, tmp: m.from + tmpSuffix() } : m);
    const liveOld = liveStatusFile(oldBase), liveNew = liveStatusFile(newBase);
    const live = exists2(liveOld) && !exists2(liveNew);
    const jdoc = {
      schema: JOURNAL_SCHEMA,
      set: s.set,
      to: s.to,
      at: (/* @__PURE__ */ new Date()).toISOString(),
      live,
      moves: moves.map((m) => ({ from: path22.basename(m.from), to: path22.basename(m.to), ...m.tmp !== void 0 ? { tmp: path22.basename(m.tmp) } : {} })),
      plans: touched.map((p) => ({ file: path22.basename(p.file), before: readText(p.file) ?? "" }))
    };
    const saveJournal = () => {
      writeFileAtomic(journal, JSON.stringify(jdoc, null, 2) + "\n", { sync: true });
    };
    saveJournal();
    journaled = true;
    if (live) moves.push({ from: liveOld, to: liveNew });
    for (const m of moves) {
      moved.push(m);
      doMove(m, d.link);
      crash();
    }
    touched.forEach((p, i) => {
      const entry = jdoc.plans[i];
      const w = {};
      let fields = [];
      updatePlan(p.file, (raw) => {
        if (raw === null) throw new Error(`${p.rel} disappeared`);
        const plan = parsePlanText(raw, p.rel);
        const hook = plan.verification && plan.verification.hook;
        const restamp = hookHashOf(hook, plan) === "legacy";
        fields = rewriteRefs(plan, (ref2, field2) => {
          const n = namedFile(ref2, field2, p.file, d);
          const nn = n === null ? void 0 : nameMap.get(n);
          return n !== null && nn !== void 0 ? respell(ref2, n, nn) : null;
        }, true);
        if (restamp && hook) hook.planHash = planHash(plan);
        const after = formatPlan(plan, raw);
        w.before = raw;
        w.after = after;
        if (entry) {
          entry.before = raw;
          entry.after = after;
          saveJournal();
        }
        return plan;
      });
      if (w.before !== void 0 && w.after !== void 0) writes.push({ file: p.file, before: w.before, after: w.after });
      for (const f of HAND_FIELDS.filter((h) => fields.includes(h))) notes.push(`${p.rel}: ${f} is yours (hand-written) \u2014 rewritten to the renamed ${f === "verification.artifacts" ? "files" : "report"}`);
      crash();
    });
    const problems = [];
    for (const p of touched) {
      const plan = parsePlanText(fs21.readFileSync(p.file, "utf8"), p.rel);
      for (const e of recordedEdits(plan, d.cwd)) problems.push(`${p.rel}: ${e}`);
      const r = recordedReport2(plan);
      if (hadRecord.has(p.file) && (r === null || reportRecordNames(r.report, r.sha, d.cwd) === null)) problems.push(`${p.rel}: verification.recorded no longer names its report`);
      if (d.postCheck) for (const x of d.postCheck(p.file, plan)) problems.push(`${p.rel}: ${x}`);
    }
    for (const p of finders) {
      const plan = parsePlanText(fs21.readFileSync(p.file, "utf8"), p.rel);
      if (!planStatus(d.cwd).reports(plan, p.file).some((r) => r.rel === newReportRel)) problems.push(`${p.rel}: its status no longer reads ${path22.basename(newReportRel)}`);
    }
    if (problems.length) {
      const left = rollback();
      return { why: [`the plans failed the check after the move \u2014 ${undone(left)}:`, ...problems.map((x) => `  ${x}`), ...left.map((x) => `  ${x}`)], notes: [] };
    }
    fs21.rmSync(journal, { force: true });
    return { why: [], notes };
  } catch (e) {
    if (e instanceof Crash) throw e;
    const left = rollback();
    return { why: [`the move failed (${errMsg(e)}) \u2014 ${undone(left)}${left.length ? ":" : ""}`, ...left.map((x) => `  ${x}`)], notes: [] };
  } finally {
    for (const l of held.locks) l.release();
  }
}
function migrateMain(f) {
  const cwd = process.cwd();
  const verifyDir = path22.resolve(cwd, f.dir ?? VERIFY_DIR);
  if (!exists2(verifyDir)) {
    console.error(`--migrate: ${f.dir ?? VERIFY_DIR} does not exist (run from the project root, or pass --dir)`);
    return 2;
  }
  const r = migrate({ cwd, verifyDir, apply: !!f.apply });
  return r.skipped.length ? 1 : 0;
}

// design-to-code/verify-screen.ts
var STATUS_STALL_MS = 3e5;
function runStatusNote(base, now = Date.now()) {
  const found = readStatusAt(base);
  if (!found) return null;
  const st = found.status, name = path23.basename(base);
  if (st === "v1") return `${found.file} is a hand-written status (no run id) \u2014 not checked`;
  const detail = st.detail ? ` (${st.detail})` : "";
  if (st.phase === "failed" && st.ownRun) return `the last run of ${name} (run ${st.runId}) was a probe's own run (no --run) that ended failed${detail} \u2014 it recorded no measured file; this expectation is safe to re-measure against`;
  if (st.phase === "failed" || st.phase === "blocked") return `the last run of ${name} (run ${st.runId}) ended at phase ${st.phase}${detail} \u2014 its measured/report files are partial; this expectation is safe to re-measure against`;
  if (TERMINAL_PHASES.includes(st.phase)) return null;
  const age = now - Date.parse(st.at);
  if (Number.isFinite(age) && age >= STATUS_STALL_MS) return `the last run of ${name} (run ${st.runId}) never finished \u2014 still at phase ${st.phase}${detail}, ${Math.round(age / 1e3)} s ago; its measured/report files are partial`;
  return `a run of ${name} (run ${st.runId}) is in progress \u2014 phase ${st.phase}${detail}${Number.isFinite(age) ? `, ${Math.round(age / 1e3)} s ago` : ""}; it measures against the expectation it started with`;
}
function flowProblem(docs) {
  if (docs.length < 2) return null;
  const inFile = /* @__PURE__ */ new Map();
  for (const d of docs) {
    const roots = screenRoots(d.doc);
    if (!roots.length) return `${d.file} holds no screen \u2014 pull it again, or leave it out`;
    const twice = roots.find((r, i) => r.id && roots.findIndex((x) => x.id === r.id) !== i);
    if (twice) return `${d.file} holds two screens of the node id ${twice.id} \u2014 a build cannot be matched to both; pull it again`;
    let shared = null;
    const walk2 = (n) => {
      const had = n.id ? inFile.get(n.id) : void 0;
      if (had && had !== d) shared ??= { id: n.id, file: had.file };
      else if (n.id) inFile.set(n.id, d);
      if (Array.isArray(n.children)) n.children.forEach(walk2);
    };
    for (const r of roots) walk2(r);
    const hit = shared;
    if (hit) return `${hit.file} and ${d.file} both hold the node id ${hit.id} \u2014 a build cannot be matched to both; run --expect on each one alone`;
  }
  return null;
}
function expectDirOf(out) {
  if (out === void 0) return VERIFY_DIR;
  let dir = false;
  try {
    dir = fs22.statSync(out).isDirectory();
  } catch {
  }
  if (dir || path23.resolve(out) === path23.resolve(VERIFY_DIR)) return out;
  if (endsInSep(out)) return trimSep(out);
  return path23.dirname(out);
}
var planFor = (flagged, frameId) => choosePlan(flagged, plansFound(process.cwd(), frameId), frameId);
function main(argv) {
  const USAGE = `usage:
  ${scriptCmd("verify-screen")} --expect <screen.json>... [--out design/verify] [--variant <slug>] [--plan <plan.json>] [--capture]
      [--color-scheme light|dark] [--mobile | --no-mobile]
      writes <Layer>__<id>.expected.json \u2014 the design's own numbers, as data, for VISIBLE layers only.
      --capture (capture-page --verify passes it): the design is a screen written from the page, so what Figma computed for
      itself is listed as not comparable instead of graded \u2014 an inferred layout's gap and padding, a hugging text's box (its
      ink width is compared, as a fixed-width text's is).
      The plan for this frame (--plan, else the one plan in design/plan/ that describes it) adds its interactions[]
      ({nodeId, trigger, expect: dialog|url|selector:<css>, destinationId?}) the export cannot carry; a row that cannot
      be graded is dropped with why. Their hash binds the expectation: change them \u2192 re-run --expect.
      Its deviations[] rows with field "placeholder" ({nodeId, field, designed, built, reason}) mark a TEXT layer built as a
      form control's placeholder attribute: compared as placeholderText/placeholderColor; their hash binds the same way.
      Run it from the project root: a screen of another project's design/export is refused (exit 2), naming that project.
      Read them; never retype them. --out is the verify directory (default design/verify; a new one ends in "/"): the set is
      named by the frame's node, <Layer>__<id> \u2014 the name a set of that node there already has (a frame renamed in Figma keeps
      it). Any other --out basename is refused (exit 2): one node, one set. --variant <slug> writes the variant set
      <Layer>__<id>.<slug> instead (a dark theme, a narrow width): lower-case letters and digits, words joined by single "-",
      at most 32; a file tail of the set is no slug, nor one that extends another variant of the node by "-" (exit 2).
      --color-scheme dark: the page is to be measured with prefers-color-scheme: dark (a page that turns dark by a class or
      a saved setting does not react to it: reach that state with the probe's --steps or --url). --mobile: as a touch device
      (pointer: coarse, hover: none, touch events, a phone's layout viewport). The expectation records them and the probe
      reads them there, so every measurement of the set uses the same. A re-run without them keeps what is recorded;
      --color-scheme light and --no-mobile go back to the default (light, with a mouse). A variant's name sets neither, and a
      new variant starts from the default. Not with --capture: a captured page is checked as it was captured.
      Replacing one that differs keeps the old bytes as
      <Layer>__<id>.expected.prev.json (one generation) and says why: the export changed, how the page is to be measured
      did, or verify-screen did (same export content). It notes a last run of <Layer>__<id> that failed, was blocked or never finished (its files are partial).
  ${scriptCmd("verify-screen")} --compare <Layer>__<id>.expected.json <measured.json> [--interactions <file>] [--against <report.json>] [--plan <plan.json>] [--record-plan] [--out <dir>]
      writes <Layer>__<id>.report.json + .md and exits 1 unless the verdict passes (pass / pass-with-deviations). It has NO browser: it compares
      two JSON files. Interaction results come from measured.json's interactions[] and/or --interactions <file>
      (a JSON array, or {interactions:[\u2026], components:[\u2026], inferred:[\u2026]}, of {nodeId, trigger, ok, selector, selectorCount, detail};
      components[] rows {setName|nodeId, present} are merged with measured.json's; inferred[] rows {nodeId?, state, built, why?}
      \u2014 what the build does that the design never drew \u2014 are listed under 'Inferred, not designed', never graded).
      --out is the verify directory (default: the expectation's own, as verify-probe's); the report takes the expectation's set name. A legacy-named
      expectation, or one named for another node than its frame, is refused (exit 2: verify-screen --migrate / re-run --expect).
      --drawn (capture-page --verify passes it): the buttons of a captured page the browser draws itself are compared with the
      border it draws, as the capture read it, not with their computed one; the report's input notes say how many.
      Coverage is compared with the report this run overwrites (or --against <report.json>): a drop in nodes
      measured prints COVERAGE FELL, a different probe prints 'probe changed'. Neither changes the verdict.
      Integrity first: a measured file naming no or another expectation, or a run status not finished / naming another
      measured file, makes the verdict 'incomplete' even with high mismatches (the numbers belong to an unverified run).
      The plan for this frame (--plan <plan.json>; else the plan file --expect merged interactions from, while it exists;
      else design/plan/ as at --expect) supplies waivers[] and descopes[]: an accepted
      delta stays listed but leaves the counts; with nothing else open the verdict is 'pass-with-deviations' (exit 0).
      --record-plan: then writes that plan's verification.recorded from the report, whole \u2014 report sha, verdict,
      counts, mode, renderer, artifacts, open high/medium deltas, a11y; hand keys (coverage, notes) stay. Of the
      record's keys at verification's top level (an older record, a hand-written plan), one the new record holds is
      removed (the record has its own, from the report); one it lacks stays \u2014 an a11y, or the reason of a static-only
      or the renderer of a rendered report that gives none.
      No plan, or several and no --plan: exit 2 before comparing. A failed record \u2014 e.g. a report outside the project
      (the plan records project-relative paths only) \u2014 leaves the report written (exit 1).
  ${scriptCmd("verify-screen")} --accept <Layer>__<id>.report.json (--node <id> (--field <label> | --all-fields) | --group <gid>) --reason "<why>" --by "<who>" [--plan <plan.json>]
      writes one plan waiver per node + field from the report's delta(s), bound to the export content, the designed
      and the built value (any change reopens it). Only on the owner's explicit word. Refuses a node with no delta:
      absent components, failed interactions and unmeasured nodes are never waivable. Refuses a report whose run is
      unverified (its integrity[]), or that records no integrity[] (re-run --compare first). Re-run --compare to apply.
  ${scriptCmd("verify-screen")} --status <Layer>__<id> --phase <${STATUS_PHASES.join("|")}> [--run <id> | --new-run] [--detail "\u2026"] [--by agent|orchestrator] [--dir design/verify] [--publish <stageDir>] [--plan <plan.json>]
      writes the run's LIVE status (status v2: runId, rev, machine time) atomically in the run cache \u2014
      node_modules/.cache/designtwin-verify/<Layer>__<id>.status.json (the project's: the nearest package.json at or above <dir>, or the
      workspace root its dependencies are hoisted to, never past .git; the OS temp dir, not shared between sandboxed and unsandboxed
      commands, with no package.json or Yarn PnP) \u2014 <dir> resolves against the cwd \u2014 outside every dev-server
      watch, so a heartbeat never reloads the page being measured \u2014 and prints \`run <id> rev <n>\` (stdout), the live file and the run's
      stage dir (stderr). A run that has ended (done/failed/blocked) takes no more writes, with or without --run (exit 2: start a --new-run),
      and without --new-run nothing is written while ANOTHER run is open (exit 2: wait for it or end it; a probe's own run is named as
      one \u2014 when and by which pid it started, whether that probe is gone or past its deadline \u2014 with only the command that ends
      it). Over another run that has ended it is written and says so: a \`note  run <id> replaced run <other> \u2026\` line, and
      replaced {runId, phase, at} in the status (carried through the run, kept in the published copy). \`done\` checks first \u2014 refuses (exit 1)
      a missing measured file (the staged one when --publish holds it), one measured against another expectation, in another run, or
      not the one the probe recorded in this run \u2014 then publishes, records the sha256 of <Layer>__<id>.expected/.measured.json (and
      .evidence.json when this run published it), and writes the final status into <dir>/<Layer>__<id>.status.json. --publish copies every
      file of a staging directory into <dir> (tmp file in <dir>, then rename) \u2014 stage in the run cache while any page of the app is open.
      For a measured file written by hand (native; no probe), \`measuring\` and \`measured\`/\`done\` also record the content hashes of the
      screen's code \u2014 --compare refuses to pass a measurement of other code (the probe records its own). --plan names the plan when
      the frame's node does not lead to it.
  ${scriptCmd("verify-screen")} --wait <Layer>__<id> --run <id> [--timeout <s>=1200] [--stall <s>=300] [--interval <s>=2] [--dir design/verify]
      waits (on the live status, else <dir>/<Layer>__<id>.status.json) until run <id> is done and <Layer>__<id>.measured.json (and the
      evidence this run published) is the file it names, then prints the --compare command (exit 0; with --interactions only for evidence this run published);
      exit 1 when the run failed or is blocked (prints why), 5 on timeout or when the status did not change for --stall seconds,
      6 when the run cache exists but cannot be read.
  ${scriptCmd("verify-screen")} --migrate [--apply] [--dir design/verify]
      renames each legacy-named verify set (a nickname, <Screen>@320, <Screen>-r1) to its screen's key <Layer>__<id> \u2014 a variant of
      it to <Layer>__<id>.<slug> \u2014 with every file of the set (the live status too), and rewrites the paths a plan's
      verification.recorded (report, a11y.report, artifacts), verification.a11y.report and verification.artifacts name.
      A dry run unless --apply. A legacy base set whose node already has its <Layer>__<id> base set has its expectation retired
      (<S>.expected.json.retired; its other files stay under <S>).
      Skips a set (says why) whose node is unknown or ambiguous, with an open run, whose new name is taken, or that a plan
      records with a hand-edited record or finds by its name alone with no node id of the set's (add "nodeId" to it).
      Also skips a set whose plan's reportSha256 no longer names the report on disk, and two legacy sets of one node that
      extend no other name (which one is the screen is your call). Most skips say what to do.
      Never rewrites a report, measured file or expectation; plans are never renamed.
      A run that dies part way leaves design/verify/.migrate-<S>.json (its journal): the next --migrate reports it and does
      nothing else; --migrate --apply rolls it back first (files to their old names, each plan it rewrote to its old bytes
      unless written again since), then migrates.
exit (--status): 0 wrote \xB7 1 refused \xB7 2 usage \xB7 6 the run cache is not writable (sandbox write scope? \u2014 run from the project root).
exit (--migrate): 0 nothing skipped \xB7 1 a set skipped or refused, or an interrupted migration awaits its rollback (a dry run,
      or --apply whose rollback could not finish) \xB7 2 usage.`;
  if (argv.includes("--help") || argv.includes("-h") || !argv.length) {
    console.log(USAGE);
    return argv.length ? 0 : 2;
  }
  const OPTIONS = {
    out: { type: "string" },
    interactions: { type: "string" },
    against: { type: "string" },
    force: { type: "boolean" },
    expect: { type: "boolean" },
    compare: { type: "boolean" },
    variant: { type: "string" },
    accept: { type: "boolean" },
    node: { type: "string" },
    field: { type: "string" },
    group: { type: "string" },
    reason: { type: "string" },
    by: { type: "string" },
    plan: { type: "string" },
    "all-fields": { type: "boolean" },
    capture: { type: "boolean" },
    drawn: { type: "string" },
    "color-scheme": { type: "string" },
    mobile: { type: "boolean" },
    "no-mobile": { type: "boolean" },
    status: { type: "string" },
    wait: { type: "string" },
    phase: { type: "string" },
    run: { type: "string" },
    "new-run": { type: "boolean" },
    detail: { type: "string" },
    dir: { type: "string" },
    publish: { type: "string" },
    timeout: { type: "string" },
    stall: { type: "string" },
    interval: { type: "string" },
    "record-plan": { type: "boolean" },
    migrate: { type: "boolean" },
    apply: { type: "boolean" },
    help: { type: "boolean", short: "h" }
  };
  const { values: flags, positionals: files } = cliParse("verify-screen", argv, OPTIONS, USAGE, 2, (args) => parseArgs2({ args, options: OPTIONS, allowPositionals: true }));
  if (flags.force !== void 0) {
    console.error("--force is gone: one node, one set \u2014 a second set of the node is a variant (--expect --variant <slug>); a legacy-named set: verify-screen --migrate\n" + USAGE);
    return 2;
  }
  if (flags.migrate) {
    const other = Object.entries(flags).filter(([k, v]) => v !== void 0 && !["migrate", "apply", "dir"].includes(k)).map(([k]) => k);
    if (other.length || files.length) {
      console.error(`--migrate takes none of ${[...other.map((k) => `--${k}`), ...files].join(", ")}
` + USAGE);
      return 2;
    }
    return migrateMain({ apply: flags.apply, dir: flags.dir });
  }
  if (flags.apply !== void 0) {
    console.error("--apply only applies to --migrate\n" + USAGE);
    return 2;
  }
  const runFlags = ["phase", "run", "new-run", "detail", "dir", "publish", "timeout", "stall", "interval"];
  if (flags.status !== void 0 || flags.wait !== void 0) {
    if (flags.status !== void 0 && flags.wait !== void 0) {
      console.error("pass --status or --wait, not both\n" + USAGE);
      return 2;
    }
    const other = ["expect", "compare", "accept", "out", "interactions", "against", "variant", "node", "field", "group", "reason", "all-fields", "record-plan", "capture", "drawn", "color-scheme", "mobile", "no-mobile"].filter((k) => flags[k] !== void 0);
    if (other.length || files.length) {
      console.error(`--${flags.status !== void 0 ? "status" : "wait"} takes none of ${[...other.map((k) => `--${k}`), ...files].join(", ")}
` + USAGE);
      return 2;
    }
    if (flags.wait !== void 0) {
      const bad2 = ["phase", "new-run", "detail", "publish", "by", "plan"].filter((k) => flags[k] !== void 0);
      if (bad2.length) {
        console.error(`--wait takes none of ${bad2.map((k) => `--${k}`).join(", ")}
` + USAGE);
        return 2;
      }
      return waitMain(flags.wait, flags, USAGE);
    }
    const bad = ["timeout", "stall", "interval"].filter((k) => flags[k] !== void 0);
    if (bad.length) {
      console.error(`--status takes none of ${bad.map((k) => `--${k}`).join(", ")}
` + USAGE);
      return 2;
    }
    return statusMain(flags.status, flags, USAGE);
  }
  for (const k of runFlags) if (flags[k] !== void 0) {
    console.error(`--${k} only applies to --status / --wait
` + USAGE);
    return 2;
  }
  const { interactions: interactionsFile, against: againstFile } = flags;
  const doExpect = !!flags.expect, doCompare = !!flags.compare, doAccept = !!flags.accept;
  if ([doExpect, doCompare, doAccept].filter(Boolean).length !== 1) {
    console.error("pass exactly one of --expect / --compare / --accept\n" + USAGE);
    return 2;
  }
  for (const k of ["node", "field", "group", "reason", "by", "all-fields"]) if (flags[k] !== void 0 && !doAccept) {
    console.error(`--${k} only applies to --accept
` + USAGE);
    return 2;
  }
  if (flags.capture !== void 0 && !doExpect) {
    console.error("--capture only applies to --expect\n" + USAGE);
    return 2;
  }
  if (flags.variant !== void 0 && !doExpect) {
    console.error("--variant only applies to --expect (the set's name carries it after that)\n" + USAGE);
    return 2;
  }
  const emulationFlags = ["color-scheme", "mobile", "no-mobile"].filter((k) => flags[k] !== void 0);
  for (const k of emulationFlags) {
    if (!doExpect) {
      console.error(`--${k} only applies to --expect (the expectation carries it after that)
` + USAGE);
      return 2;
    }
    if (flags.capture) {
      console.error(`--${k} does not apply to --capture: a captured page is checked as it was captured: light, with a mouse
` + USAGE);
      return 2;
    }
  }
  const schemeWhy = schemeProblem(flags["color-scheme"]);
  if (schemeWhy !== null) {
    console.error(schemeWhy + "\n" + USAGE);
    return 2;
  }
  if (flags.mobile && flags["no-mobile"]) {
    console.error("pass --mobile or --no-mobile, not both\n" + USAGE);
    return 2;
  }
  if (doAccept) return acceptMain(files, flags, USAGE);
  if (interactionsFile !== void 0 && !doCompare) {
    console.error("--interactions only applies to --compare\n" + USAGE);
    return 2;
  }
  if (againstFile !== void 0 && !doCompare) {
    console.error("--against only applies to --compare\n" + USAGE);
    return 2;
  }
  if (flags.drawn !== void 0 && !doCompare) {
    console.error("--drawn only applies to --compare\n" + USAGE);
    return 2;
  }
  const recordPlanFlag = !!flags["record-plan"];
  if (recordPlanFlag && !doCompare) {
    console.error("--record-plan only applies to --compare\n" + USAGE);
    return 2;
  }
  if (doExpect) return expectMain(files, flags, USAGE);
  return compareMain(files, flags, USAGE);
}
function write(doExpect, base, obj, md) {
  if (!base) {
    process.stdout.write(reportFileText(obj));
    return;
  }
  const written = setFile(base, doExpect ? "expected" : "report");
  writeFileAtomic(written, reportFileText(obj));
  if (md) writeFileAtomic(setFile(base, "reportMd"), md);
  console.error(`wrote ${written}${md ? " and " + setFile(base, "reportMd") : ""}`);
}
function expectMain(files, flags, USAGE) {
  const { out, plan: planFlag, variant } = flags;
  const firstFile = files[0];
  if (firstFile === void 0) {
    console.error("--expect needs at least one screen export\n" + USAGE);
    return 2;
  }
  const slugWhy = variant === void 0 ? null : variantProblem(variant);
  if (slugWhy !== null) {
    console.error(`error  --variant: ${slugWhy}`);
    return 2;
  }
  const realOf = (p) => {
    try {
      return fs22.realpathSync(p);
    } catch {
      return path23.resolve(p);
    }
  };
  const ownExport = realOf(EXPORT_DIR);
  for (const f of files) {
    const root = pagesRootOfScreen(f);
    if (root === null || realOf(root) === ownExport) continue;
    const project = path23.basename(root) === path23.basename(EXPORT_DIR) && path23.basename(path23.dirname(root)) === path23.dirname(EXPORT_DIR) ? path23.dirname(path23.dirname(root)) : null;
    console.error(project !== null ? `error  ${f} is a screen of the export in ${project}, not of this working directory (${process.cwd()}) \u2014 run --expect from ${project}: the expectation's reference path, plans and verify sets are relative to the project root` : `error  ${f} sits in the export at ${root}, not in this project's ${EXPORT_DIR.split(path23.sep).join("/")} \u2014 pull the screen into ${EXPORT_DIR.split(path23.sep).join("/")} and run --expect from the project root`);
    return 2;
  }
  const docs = files.map((f) => ({ doc: readDocFile(f, "screen export", isScreenDoc), label: path23.basename(f, ".json"), file: planKey(process.cwd(), f) }));
  for (const f of files) {
    const older = olderThanIndexed(f);
    if (older) console.error(`warn  ${older}`);
  }
  const problem = flowProblem(docs);
  if (problem !== null) {
    console.error(`error  ${problem}`);
    return 2;
  }
  const ix = readExportIndex(EXPORT_DIR);
  if (ix.rootProblem !== null) console.error(`note  ${rootIndexFile(EXPORT_DIR)} ${ix.rootProblem} \u2014 interaction destinations are checked against the given export(s) only`);
  const layers = [...ix.rows];
  const exportRoot = EXPORT_DIR;
  const readSibling = (file) => {
    const f = ix.fileOf({ file });
    return f === null ? null : readJsonOrNull(f, isScreenDoc);
  };
  let flagged;
  if (planFlag !== void 0) {
    const r = readJson(planFlag, isPlan);
    if (!("doc" in r)) {
      console.error(`--plan '${planFlag}' ${r.error}`);
      return 2;
    }
    flagged = { file: planFlag.split(path23.sep).join("/"), plan: r.doc };
  }
  const firstRoot = docs.map((d) => screenRoots(d.doc)[0]).find((r) => r !== void 0);
  const chosen = planFor(flagged, firstRoot && firstRoot.id);
  if (chosen.error !== void 0) {
    console.error(`error  ${chosen.error}`);
    return 2;
  }
  if (chosen.note !== void 0) console.error(`note  ${chosen.note}`);
  const planForExpect = chosen.hit;
  const readReference = (pointer) => {
    const file = resolveInside(exportRoot, pointer);
    if (file === null) return null;
    try {
      return fs22.readFileSync(file);
    } catch {
      return null;
    }
  };
  const colorProfile = readDesignSystemStamp(exportRoot).stamp?.colorProfile ?? null;
  const manifests = files.map((f) => readJsonOrNull(screenSiblingFile(f, "assets"), isScreenAssetsDoc));
  const assetRows = manifests.flatMap((m) => m?.files ?? []);
  const assetsDir = (() => {
    try {
      return fs22.readdirSync(path23.join(exportRoot, "assets")).map((f) => `assets/${f}`);
    } catch {
      return [];
    }
  })();
  const expOpts = {
    ...ix.indexed || layers.length ? { index: { layers }, readSibling } : {},
    ...planForExpect ? { plan: planForExpect } : {},
    readReference,
    colorProfile,
    ...assetRows.length ? { assets: { rows: assetRows, others: assetsDir, read: readReference } } : {},
    ...flags.capture ? { capture: true } : {}
  };
  const exp = buildExpectation(docs, Object.keys(expOpts).length ? expOpts : null);
  if (exp.nodes.some((n) => n.asset) && manifests.includes(null)) console.error("note  no <Screen>.assets.json beside a screen export \u2014 the identity of its assets is not checked; re-pull the screen with its assets");
  const stubs = exp.nodes.filter((n) => n.unreadable !== void 0);
  if (stubs.length) console.error(`warn  the export is PARTIAL: Figma could not read ${stubs.length} layer(s) (${namedLayers(stubs.map((n) => ({ id: n.nodeId, name: n.name })))}) \u2014 the verdict stays incomplete until they are fixed in Figma and pulled again`);
  const pi = exp.planInteractions;
  if (pi) {
    console.error(`${pi.plan}: ${pi.merged} plan interaction(s) merged${pi.dropped.length ? `, ${pi.dropped.length} dropped` : ""} (plan interactions sha256 ${pi.sha256.slice(0, 12)}\u2026)`);
    for (const d of pi.dropped) console.error(`warn  plan interaction ${d.nodeId} dropped: ${d.why}`);
  }
  const pp = exp.planPlaceholders;
  if (pp) {
    console.error(`${pp.plan}: ${pp.nodeIds.length} TEXT layer(s) compared as input placeholders (deviations[] field "placeholder")${pp.dropped.length ? `, ${pp.dropped.length} row id(s) dropped` : ""} (placeholder rows sha256 ${pp.sha256.slice(0, 12)}\u2026)`);
    for (const d of pp.dropped) console.error(`warn  plan placeholder ${d.nodeId} dropped: ${d.why}`);
  }
  const nodeId = exp.frame.nodeId;
  if (!nodeId) {
    console.error(`error  the export's frame has no node id \u2014 its set cannot be named; re-pull the screen`);
    return 2;
  }
  const layerName = layers.find((l) => l.id === nodeId)?.name ?? exp.frame.name ?? "";
  const kDir = expectDirOf(out);
  const k = nodeArtefacts(process.cwd(), { verifyDir: kDir }).claim("verify set", nodeId, { layerName });
  if (!k.ok) {
    console.error(`error  ${k.why}`);
    return 2;
  }
  const setName = formatSetName(k.name, variant);
  const ob = outBaseOf(out, setName, VERIFY_DIR);
  if ("error" in ob) {
    console.error(`error  ${ob.error}`);
    return 2;
  }
  if (variant !== void 0) {
    const clash = variantOverlap(variant, variantsOf(ob.dir, k.name));
    if (clash !== null) {
      console.error(`error  --variant ${variant} overlaps the variant ${k.name}.${clash} of node ${nodeId} by "-": <set>-<state>.png of one names a screenshot of the other \u2014 pick a slug that neither extends`);
      return 2;
    }
  }
  if (ob.deprecated) console.error(`note  --out ${out} names the set: pass the directory ${ob.dir}`);
  if (k.legacy.length) console.error(`note  legacy-named verify set(s) ${k.legacy.join(", ")} of node ${nodeId} \u2014 verify-screen --migrate renames them to ${k.name}`);
  const outBase = ob.base;
  const target = setFile(outBase, "expected");
  const prev = fs22.existsSync(target) ? fs22.readFileSync(target, "utf8") : null;
  let prevContent = null;
  let recorded = {}, prevRest = null;
  if (prev !== null) {
    recorded = null;
    try {
      const prevDoc = JSON.parse(prev);
      if (isJsonObject(prevDoc)) {
        prevContent = prevDoc.exportContentSha256;
        const { emulate: had, ...rest } = prevDoc;
        if (had === void 0) recorded = {};
        else if (isEmulation(had)) recorded = had;
        prevRest = JSON.stringify(rest, null, 2) + "\n";
      } else prevContent = null;
    } catch {
    }
  }
  const emulate = flags.capture ? {} : emulationOf(flags, recorded ?? {});
  const schemeOpen = flags["color-scheme"] === void 0, touchOpen = flags.mobile === void 0 && flags["no-mobile"] === void 0;
  if (!flags.capture) {
    const kept = { ...schemeOpen && recorded?.colorScheme ? { colorScheme: recorded.colorScheme } : {}, ...touchOpen && recorded?.mobile ? { mobile: recorded.mobile } : {} };
    if (isEmulated(kept)) console.error(`note  kept from the expectation on disk: ${emulationText(kept)} (--color-scheme light / --no-mobile to change it)`);
    if (recorded === null && (schemeOpen || touchOpen)) console.error(`warn  ${target} cannot be read for how the page is to be measured \u2014 nothing kept from it: ${emulationText(emulate)} now (--color-scheme dark / --mobile if it was)`);
    if (variant !== void 0 && prev === null && schemeOpen && touchOpen) {
      const base = readJsonOrNull(setFile(path23.join(ob.dir, k.name), "expected"), isJsonObject)?.emulate;
      if (isEmulation(base) && isEmulated(base)) console.error(`note  the set ${k.name} is to be measured in ${emulationText(base)}, this new variant is not: ${emulationText(emulate)} (--color-scheme dark / --mobile if it should be)`);
    }
  }
  const doc = isEmulated(emulate) ? { ...exp, emulate } : exp;
  const next = JSON.stringify(doc, null, 2) + "\n";
  const onlyExportedAt = prev !== null && prev !== next && !!prevContent && prevContent === exp.exportContentSha256 && prev.replace(/"exportedAt": "[^"]*"/, "") === next.replace(/"exportedAt": "[^"]*"/, "");
  const h = sha256Hex(onlyExportedAt && prev !== null ? prev : next);
  const prevFile = setFile(outBase, "expectedPrev");
  if (prev !== null && prev !== next && !onlyExportedAt) writeFileAtomic(prevFile, prev);
  if (!onlyExportedAt) write(true, outBase, doc);
  const runNote = runStatusNote(outBase);
  if (runNote) console.error(`note  ${runNote}`);
  if (prev !== null && prev === next) console.error(`note  ${target} is byte-identical to the expectation on disk (same export inputs, sha256 ${h.slice(0, 12)}\u2026) \u2014 unchanged; this says nothing about the build: re-measure to check the code`);
  else if (onlyExportedAt) {
    console.error(`note  ${target}: only exportedAt changed (export content sha256 ${exp.exportContentSha256.slice(0, 12)}\u2026 unchanged) \u2014 kept as it is; existing measurements and report still apply`);
  } else if (prev !== null) {
    const remeasured = recorded !== null && sameEmulation(recorded, emulate) ? null : `measured in ${recorded === null ? "a way that cannot be read" : emulationText(recorded)} \u2192 ${emulationText(emulate)}`;
    const undated = (s) => s.replace(/"exportedAt": "[^"]*"/, "");
    const onlyRemeasured = remeasured !== null && prevRest !== null && undated(prevRest) === undated(JSON.stringify(exp, null, 2) + "\n");
    const other = typeof prevContent === "string" && prevContent === exp.exportContentSha256 ? "same export content \u2014 the expectation generator changed (verify-screen upgrade)" : typeof prevContent === "string" ? `the export changed (content sha ${prevContent.slice(0, 12)}\u2026 \u2192 ${exp.exportContentSha256.slice(0, 12)}\u2026)` : `the expectation recorded no export hash (exportContentSha256) \u2014 cannot tell whether the export or the expectation generator changed`;
    const why = remeasured === null ? other : onlyRemeasured ? remeasured : `${remeasured}; ${other}`;
    console.error(`note  REPLACED an existing ${target} that differed (sha256 ${sha256Hex(prev).slice(0, 12)}\u2026 \u2192 ${h.slice(0, 12)}\u2026): ${why}; the previous one is kept as ${prevFile}`);
    const stale = ["measured", "report", "reportMd"].map((k2) => setFile(outBase, k2)).filter((f) => fs22.existsSync(f));
    if (stale.length) console.error(`warn  ${stale.join(", ")} ${stale.length > 1 ? "were" : "was"} computed against the PREVIOUS expectation \u2014 re-measure and re-compare before reading ${stale.length > 1 ? "them" : "it"}.`);
  }
  const hc = exp.counts.hidden;
  const lineBoxes = exp.notComparable.filter((g) => g.field === TEXT_BOX_HEIGHT).length;
  console.error(`${exp.counts.nodes} node spec(s), ${exp.counts.instances} instance(s), ${exp.counts.interactions} designed interaction(s) \u2014 visible layers only; skipped ${hc.layers} hidden layer(s) (${hc.specsSkipped} spec(s), ${hc.instancesSkipped} instance(s), ${hc.interactionsSkipped} interaction(s)); ${exp.counts.notComparable} design value(s) excluded by method (listed in notComparable${lineBoxes ? `; ${lineBoxes} a line box taller than its fixed text box \u2014 the build chooses its line-height` : ""}) \xB7 expectation sha256 ${h.slice(0, 12)}\u2026`);
  if (isEmulated(emulate)) console.error(`to be measured in ${emulationText(emulate)}`);
  const ri = exp.referenceImage;
  if (ri) console.error(ri.usable ? `reference ${ri.path} ${ri.png.w}\xD7${ri.png.h} at ${scaleText(ri.scale)} (${ri.from})${ri.offset.x || ri.offset.y ? `, offset ${ri.offset.x},${ri.offset.y}` : ""}${ri.colorProfile ? ` \u2014 ${ri.colorProfile}: colours are compared without colour management` : ""}` : `note  no visual diff for this screen: ${ri.why}`);
  if (!exp.counts.interactions) console.error("note  this export declares no `reactions` on visible layers \u2014 interaction coverage cannot be checked, and the report will say so rather than passing.");
  return 0;
}
function compareMain(files, flags, USAGE) {
  const [expFile, measuredFile] = files;
  if (!expFile || !measuredFile) {
    console.error("--compare needs <expected.json> <measured.json>\n" + USAGE);
    return 2;
  }
  const run = gatherCompareRun(expFile, measuredFile, { out: flags.out, interactions: flags.interactions, against: flags.against, plan: flags.plan, recordPlan: !!flags["record-plan"] }, process.cwd());
  for (const n of run.notes) console.error(`note  ${n}`);
  if (!run.ok) {
    console.error(run.message);
    return 2;
  }
  let measured = run.measured, expectation = run.expectation;
  if (flags.drawn !== void 0) {
    const d = readJson(flags.drawn, isDrawnFile);
    if (!("doc" in d)) {
      console.error(`--drawn '${flags.drawn}' ${d.error}`);
      return 2;
    }
    const as = measuredAsDrawn(measured.nodes ?? [], d.doc.drawn ?? []);
    if (d.doc.rounded?.length) expectation = { ...expectation, nodes: unrounded(expectation.nodes ?? [], measured.nodes ?? [], d.doc.rounded) };
    if (d.doc.placed?.length) expectation = { ...expectation, nodes: placedAsWritten(expectation.nodes ?? [], measured.nodes ?? [], d.doc.placed) };
    if (as.count) {
      measured = { ...measured, nodes: as.nodes };
      run.options.inputNotes = [...run.options.inputNotes ?? [], `${as.count} button(s) the browser draws itself: compared with the border and corners it draws, not with the computed ones in the measured file`];
    }
  }
  const rep = compare(expectation, measured, run.options);
  write(false, run.set.outBase, rep, reportToMarkdown(rep));
  console.error(rep.headline);
  console.error(probeLine(rep));
  console.error(rep.behaviour.headline);
  console.error(rep.visual.headline);
  for (const r of rep.integrity) console.error(`unverified  ${r}`);
  const nie = rep.probe.measuredIdsNotInExpectation || 0;
  if (nie) console.error(`note  ${nie} measured node id(s) are not in the expectation (e.g. ${(rep.probe.measuredIdsNotInExpectationSample || []).join(", ")}) \u2014 measured against another screen or an older expectation?`);
  for (const w of rep.waivers.reopened) console.error(`warn  waiver REOPENED ${w.nodeId} (${w.field}): ${w.why}`);
  if (rep.waivers.unused.length) console.error(`note  ${rep.waivers.unused.length} plan waiver(s)/descope(s) match nothing this round: ${rep.waivers.unused.map((w) => `${w.nodeId} (${w.field})`).join(", ")} \u2014 fixed? drop them`);
  const planHit = run.recordInto;
  if (planHit) {
    const realOf = (p) => {
      try {
        return fs22.realpathSync(p);
      } catch {
        return p;
      }
    };
    const reportRel = path23.relative(realOf(process.cwd()), realOf(path23.resolve(setFile(run.set.outBase, "report")))).split(path23.sep).join("/");
    try {
      const r = recordPlan(planHit.file, rep, reportRel, { cwd: process.cwd() });
      for (const n of r.notes) console.error(`note  ${n}`);
      console.error(r.written ? `recorded ${reportRel} in ${planHit.file} (plan.verification.recorded)` : `${planHit.file}: plan.verification.recorded already records ${reportRel} \u2014 unchanged`);
    } catch (e) {
      console.error(`error  --record-plan: ${errMsg(e)} \u2014 ${reportRel} is written; ${planHit.file} was not updated`);
      return 1;
    }
  }
  return isPassingVerdict(rep.verdict) ? 0 : 1;
}
function acceptMain(files, flags, USAGE) {
  const reportFile = files[0];
  if (!reportFile || files.length > 1) {
    console.error("--accept needs exactly one <Layer>__<id>.report.json\n" + USAGE);
    return 2;
  }
  if (flags.node === void 0 === (flags.group === void 0)) {
    console.error("--accept needs exactly one of --node <id> / --group <gid>\n" + USAGE);
    return 2;
  }
  if ((flags.field !== void 0 || flags["all-fields"]) && flags.group !== void 0) {
    console.error("--field / --all-fields go with --node, not --group\n" + USAGE);
    return 2;
  }
  if (flags.node !== void 0 && flags.field === void 0 === !flags["all-fields"]) {
    console.error('--accept --node needs exactly one of --field "<label>" / --all-fields\n' + USAGE);
    return 2;
  }
  const reason = (flags.reason || "").trim(), by = (flags.by || "").trim();
  if (!reason || !by) {
    console.error(`--accept needs ${!reason ? '--reason "<why this deviation is intended>"' : ""}${!reason && !by ? " and " : ""}${!by ? '--by "<who decided>"' : ""} \u2014 a waiver without a reason and a decider is not recorded
` + USAGE);
    return 2;
  }
  const r = readJson(reportFile, isVerifyReport);
  if (!("doc" in r)) {
    console.error(`error  report: '${reportFile}' ${r.error}`);
    return 2;
  }
  const report = r.doc;
  const exportSha = report.inputs && report.inputs.exportContentSha256;
  if (!exportSha) {
    console.error(`error  ${reportFile} records no inputs.exportContentSha256 \u2014 re-run --expect and --compare, then accept against the new report`);
    return 1;
  }
  const sel = selectForAccept(report, { node: flags.node, field: flags.field, group: flags.group });
  if ("error" in sel) {
    console.error(`refused  ${sel.error}`);
    return 1;
  }
  const recorded = report.inputs && report.inputs.waivers && report.inputs.waivers.plan || report.inputs && report.inputs.code && report.inputs.code.plan || void 0;
  let planFile = flags.plan ?? (recorded && fs22.existsSync(recorded) ? recorded : void 0);
  if (!planFile) {
    const set = setBaseOf(path23.basename(reportFile), "report") ?? path23.basename(reportFile);
    const nodeId = nodeArtefacts(process.cwd(), { verifyDir: path23.dirname(reportFile) }).setNode(set);
    if (nodeId === null) {
      console.error(`error  the set ${set} names no node (its expectation and report name different nodes, or neither names one) \u2014 pass --plan <plan.json>`);
      return 1;
    }
    const { hits, idless, several: several3 } = plansFound(process.cwd(), nodeId);
    if (several3 !== null) {
      console.error(`error  ${several3}, or pass --plan <plan.json>`);
      return 2;
    }
    const only = hits[0];
    if (!only) {
      console.error(`error  no plan in design/plan/ describes this screen${idlessNote(idless)} (run from the project root, or pass --plan <plan.json>)`);
      return 1;
    }
    planFile = only.file;
  }
  const pr = readJson(planFile, isPlan);
  if (!("doc" in pr)) {
    console.error(`error  plan: '${planFile}' ${pr.error}`);
    return 1;
  }
  const decidedAt = (/* @__PURE__ */ new Date()).toISOString();
  const target = planFile;
  let wrote = [];
  try {
    updatePlan(target, (raw) => {
      if (raw === null) throw new Error(`${target} does not exist`);
      const plan = parsePlanText(raw, target);
      const acc = acceptInto(plan.waivers, sel.deltas, { exportContentSha256: exportSha, reason, decidedBy: by, decidedAt, cause: flags.group });
      wrote = acc.wrote.map(({ delta: d, replaced }) => `${replaced ? "replaced" : "added"}  ${d.nodeId} ${d.name ? `(${d.name}) ` : ""}${d.field}: designed ${fmt(d.expected)}, built ${fmt(d.actual)}`);
      plan.waivers = acc.waivers;
      return plan;
    });
  } catch (e) {
    console.error(`error  plan: ${errMsg(e)} \u2014 no waiver written`);
    return 1;
  }
  console.error(`wrote ${wrote.length} waiver(s) to ${planFile} (decided by ${by}: ${reason})`);
  for (const w of wrote) console.error(`  ${w}`);
  console.error(`re-run --compare to apply ${wrote.length === 1 ? "it" : "them"}: an accepted delta stays listed, leaves the counts, and reopens if the design is re-exported or the built value moves.`);
  return 0;
}
if (import.meta.main) runCli(main, { name: "verify-screen", errorLine: (e) => `verify-screen: ${errMsg(e)}` });
export {
  main
};

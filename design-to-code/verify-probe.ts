// verify-probe.ts — the shipped web probe: render the built screen, measure every expectation row the same
// way every time, write <Layer>__<id>.measured.json for `verify-screen.js --compare`. Flags and exit codes: --help.
//
// Why it exists: a verifier left to write its own Playwright script matches elements differently each time
// (first element with the text; the <li> instead of the <button>; the <h2> of a CLOSED dialog), leaves keys
// out (`fill` in 0 of 185 measurements), reads a text's font off its container, crashes on a dev-server
// reload, and is patched mid-run — so the same unchanged screen measured 185 nodes one round and 42 the
// next, and nothing said why. This probe fixes the method: one matching order (probe-match.ts), every
// STYLE_KEY on every node with a reason for every null, the probe's own identity (version, sha256 of this
// file, Playwright + browser versions) in the output, and a reload during measurement answered by ONE full
// re-run, then exit 4 with nothing written.
//
// Playwright is the PROJECT's (probe-browser.ts): resolved with createRequire(<project>/package.json) — playwright, then
// @playwright/test, then playwright-core — never bundled, never installed, and no browser is ever
// downloaded by this script. Its types are `import type` only (erased from the bundle). A package is only resolved once a
// node_modules/<name>/package.json of the project or an ancestor is on disk (packageDirInProject): asked for a package the
// project does not have, Bun's resolver installs it from npm into its global cache (auto-install) — a download, before any
// check on the answer could refuse it. The hooks and skills run this script with `bun --no-install`; the look-before-resolve
// holds even when a caller forgets the flag, and what does resolve must still be inside that node_modules/<name>
// (installedInProject), or it is not loaded.
//
// The whole run is bounded (--max-time: a page whose script never yields would hang the verifier for good).
// Every measurement belongs to a run, named in the measured file: --run <id>'s, else one the probe starts itself and
// ends (`done`, or `failed` on an exit 3/4) — never beside another open run of the screen (a verifier's writes the same
// files). The probe writes the run's status itself — `measuring` before the browser starts, `measured` (its own run:
// `done`) + the measured file's sha256 after it is closed, and nothing while a page is open; with --run it counts its
// own failed attempts (exit 3/4) and ends the run `failed` at the second. Every load waits for --ready, by default
// the frame's tag, so a redirect or another section is never measured as the screen (a page that shows at
// least half of the expectation's own tags but not the frame's, and no other screen's tagged root, is the screen with
// an untagged root, measured with a note; every later load of the run waits for the same). Files are
// written atomically, the screenshot first and measured.json last (a reader that sees the measured file
// sees its picture); measured.build records what was served (to expose a stale preview).
//
// After the measurement pass come three evidence-only stages, none of them the fidelity verdict, none an
// exit 4 (a failure is {ran:false, why}): the overlay interactions are DRIVEN, each on a fresh page
// (probe-drive.ts → measured.interactions); the built frame is captured once more at the reference's scale
// (probe-visual.ts; a reference-less expectation skips it; `--behaviour off` does not) and diffed against the Figma
// reference in Node after the browser is closed (visual-diff.ts → measured.visual, <out>.diff.png); and the
// behaviour/accessibility checks run (probe-behaviour.ts → measured.behaviour; `--behaviour off`, test-only, skips them; the
// browser is closed capped — CDP Browser.close, then close — because the units run arbitrary page code). The
// reference PNG is read from the project that owns the expectation (the directory above design/verify/ of
// --expected, else --project — a monorepo).
//
// Navigation accounting: a navigation is a main-frame document LOAD (a reload, a cross-document
// link) — never a `framenavigated`, which also fires for same-document history changes (pushState, a hash). Loads the
// probe causes itself (the goto, a step that loads a page) are not "after the initial load". A click step owns the
// navigation it causes however late it starts, as long as it goes to ANOTHER URL (a reload of the same URL is never a
// step's — except the load of a click on a link to the URL the page already shows: a refresh step, owned like a goto's);
// a reload after a click changed the page in place loses that state — the pass is re-run once.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sha256Hex } from "../bridge/src/hash.ts";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import type { Browser, Page, Request, Response } from "playwright";
import { besideSystemCut, fontNotDrawn, onMachine, signFonts, platformFonts, renderedFamilies, drawnWeight, faceStyle, genericPick, markerFamilies, ownFaces, ownFamilies, ownFonts, standInOf, standInWeight, type Rendered } from "./probe-fonts.ts";
import { signsOf } from "./probe-signs.ts";
import { collectCandidates, declaredFonts, focusablePath, focusableWithin, focusInfo, freeHoverPoint, installedFonts, layoutViewport, measureElements, rawHoverPoint, readFades } from "./probe-page.ts";
import { controlsOf, hiddenValues, normalLines, withoutHidden, type Hidden } from "./probe-control.ts";
import type { ControlRead } from "./probe-control.ts";
import { measureTextLines } from "./probe-lines.ts";
import type { LinesItem } from "./probe-lines.ts";
import { byPath } from "./page-runtime.ts";
import { scrollThrough, walkCapture } from "./probe-capture.ts";
import type { InlineBox, WalkRun } from "./probe-capture.ts";
import { asInlineBox, asLetterBox, asRun, boxesByPath, edgeLetters, elsByPath, mixedTops, partsOf, asDrawnText, pathsFound, putPaints, putShade, runOwner, runsByPath, spacingOf, textsByPath, sideBearings, walkCount } from "./probe-runs.ts";
import type { TextTag } from "./probe-runs.ts";
import { revealPage } from "./reveal-page.ts";
import type { Candidate, CollectOutput, FadeItem, FadesRead, MeasureInput, MeasureItem, Rect } from "./probe-page.ts";
import { buildPool, census, chooseMatch, claimOnce, identifyAssets, isMatch, nameEdges, notShowing, isPaintSpec, ownerHover, positionBoxes, resolveFrame, shapeNode, shows, specText, normText } from "./probe-match.ts";
import type { Match, NoMatch, ResolvedFrame } from "./probe-match.ts";
import { STYLE_KEYS, emulationOf, emulationText, isEmulated, normFamily, normWeight, sameEmulation, schemeProblem, wrappersOf } from "./verify-shared.ts";
import { isVerifyExpectation } from "./doc-guards.ts";
import { anyJson, readJson, readJsonOrNull } from "../bridge/src/read-json.ts";
import { cliParse, scriptCmd, shellArg } from "./cli-args.ts";
import { isJsonObject } from "./types.ts";
import type { WalkCount, BuildIdentity, Emulation, InteractionEvidence, MeasuredBehaviour, MeasuredComponent, MeasuredVisual, MeasuredNode, MeasuredStyles, PageOverflow, ProbeFrame, ProbeIdentity, ProbeNavigation, ProbeNotMeasured, ProbeStep, VerifyMeasured,
  VerifySpec, JsonValue, MeasuredControl, MeasuredWrapper, TextPart } from "./types.ts";
import { describeStep, parseSteps, stepsSha256 } from "./probe-steps.ts";
import { drivable, driveInteractions, raf2, readPageOverflow, submitGuard } from "./probe-drive.ts";
import type { DriveResult } from "./probe-drive.ts";
import { runBehaviour } from "./probe-behaviour.ts";
import { captureVisual, finishVisual, prepareVisual, referenceRoot, visualLine } from "./probe-visual.ts";
import { StepError, closeCapped, contextOptions, endBrowser, openSession, recordLaunchPid } from "./probe-session.ts";
import type { VisualCapture, VisualPrep } from "./probe-visual.ts";
import { systemGit } from "./report-freshness.ts";
import type { Git } from "./report-freshness.ts";
import { codeBefore, measuredCode } from "./measured-code.ts";
import { joinRun, liveStatusFile } from "./verify-run.ts";
import { writeFileAtomic } from "../bridge/src/atomic-write.ts";
import type { StatusWrite } from "./verify-run.ts";
import type { Expectation } from "./verify-shared.ts";
import { errMsg, firstLine } from "../bridge/src/errmsg.ts";
import { pwErrorKind, pwFirstLine } from "./pw-errors.ts";
import { exitFlushed, runCli } from "./proc.ts";
import { openVerifySet, setFile } from "./verify-sets.ts";
import { SCREEN_LOOK_CAP_MS, ScreenGate, settleMiss } from "./screen-gate.ts";
import type { ScreenJudgement, ScreenMiss } from "./screen-gate.ts";
import { ifDefined } from "../bridge/src/json-util.ts";
import { INIT_SCRIPT, browserPathError, launch, rendererUnavailable, resolveAxe, resolvePlaywright } from "./probe-browser.ts";

// The project's Playwright, its launch and the init script live in probe-browser.ts (the page capture uses them too);
// re-exported here for the callers that know them by this module.
export { INIT_SCRIPT, LAUNCH_ARGS, PLAYWRIGHT_PACKAGES, browserPathError, installHint, installedInProject, isPlaywrightModule, packageDirInProject, projectRequire, resolveAxe, resolvePlaywright } from "./probe-browser.ts";
export type { AxeResolution, PlaywrightModule, Resolution } from "./probe-browser.ts";

// ---------------------------------------------------------------- identity
const SELF = fileURLToPath(import.meta.url);
function probeVersion(): string | null {
  // scripts/verify-probe.js → ../.claude-plugin/plugin.json; design-to-code/verify-probe.ts → ../claude-plugin/.claude-plugin/plugin.json
  for (const p of [path.join(path.dirname(SELF), "..", ".claude-plugin", "plugin.json"), path.join(path.dirname(SELF), "..", "claude-plugin", ".claude-plugin", "plugin.json")]) {
    const doc = readJsonOrNull(p, isJsonObject);
    if (doc && typeof doc.version === "string") return doc.version;
  }
  return null;
}
const selfSha256 = (): string => sha256Hex(fs.readFileSync(SELF));

// what was SERVED. Every same-origin document/script/stylesheet response body is hashed (by path, the
// query dropped: Vite's ?v=/?t= stamps change without the code changing), so two runs against an unchanged
// `vite preview` of a stale dist carry the same assetsSha256 whatever the source tree says.
type ServedBuild = Omit<BuildIdentity, "gitHead" | "gitDirty">;
const BUILD_TYPES = new Set(["document", "script", "stylesheet"]);
/** `unhashed` (LOW a): same-origin bodies left out of assetsSha256 (unread or failed) — recorded when > 0: a partial hash,
 *  which verify-screen never calls the same build as another. */
export function buildFrom(url: string, served: ReadonlyMap<string, string>, viteClient: boolean, unhashed = 0): ServedBuild {
  const lines = [...served].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([p, h]) => `${p} ${h}`);
  return { url, mode: viteClient ? "vite-dev" : served.size ? "static" : "unknown", assets: served.size, assetsSha256: sha256Hex(lines.join("\n")), ...(unhashed > 0 ? { unhashed } : {}) };
}
/** The project's git state — null when it is not a git work tree. Changes under design/ (the verifier's own files) do not count. */
function gitState(dir: string, git: Git = systemGit): { gitHead: string | null; gitDirty: boolean | null } {
  const head = git.head(dir);
  return head ? { gitHead: head, gitDirty: git.dirty(dir) } : { gitHead: null, gitDirty: null };
}

// ---------------------------------------------------------------- readiness + navigation
const QUIET_MS = 500, QUIET_CAP_MS = 10_000, POLL_MS = 100;
/** How long a tagged layer that does not show yet is waited for (an entrance animation), and how often it is looked at. */
const APPEAR_MS = 2_000, APPEAR_POLL_MS = 250, SCROLL_CAP_MS = 5_000, REVEAL_SCROLL_MS = 10_000, REVEAL_IMAGE_MS = 5_000;

/** What a Playwright error during measurement means: the document was replaced (a reload → re-run), the
 *  browser/page is gone (a crash → exit 4, never read as a reload), or something else — a timeout included (the
 *  callers that wait on one ask pwErrorKind). `page` given: a closed page is gone whatever the message says. */
export function errorKind(e: unknown, page?: { isClosed(): boolean }): "gone" | "navigated" | "other" {
  const kind = pwErrorKind(e, page);
  return kind === "timeout" ? "other" : kind;
}

class NavigatedError extends Error {}
/** a reload replaced the document after a click step had changed it in place — the steps' state is gone (the one
 *  re-run replays them; a second time is exit 4 with this step named, not the dev-server hint). */
class StepStateLostError extends NavigatedError {}
class BrowserGoneError extends Error {}
const gone = (e: unknown): BrowserGoneError => new BrowserGoneError(`the page or browser closed or crashed during measurement (${pwFirstLine(e)})`);
class KeptNavigatingError extends Error {}
class UnreachableError extends Error {
  /** the screen gate's miss, when its --ready wait is what missed (its exit-4 hint is ScreenGate.hint) */
  readonly miss: ScreenMiss | null;
  constructor(m: string, miss: ScreenMiss | null = null) { super(m); this.miss = miss; }
}

/** A URL without its fragment (a hash change never makes a new document). */
const docUrl = (u: string): string => { const i = u.indexOf("#"); return i < 0 ? u : u.slice(0, i); };
/** H-a: a main-frame navigation request to ANOTHER document URL than the one the page shows as it is issued is a
 *  navigation; to the same URL it is a reload. (Chromium 153: page.url() when the request is issued is still the current
 *  document's URL, a pushState included — so a reload of a pushed URL is a reload.) */
export function isNavigationAway(requestUrl: string, pageUrl: string): boolean {
  return docUrl(requestUrl) !== docUrl(pageUrl);
}

/** The navigation log of a page (main-frame document LOADS count, framenavigated never does).
 *  navs = loads; gotos = the loads the probe started itself (its goto, a goto step's, a click step's own navigation). */
interface NavLog {
  events: ProbeNavigation["events"];
  navs: number;
  gotos: number;
  t0: number;
  /** the step that owns main-frame navigations right now: a goto step while it loads (any URL: its load is the step's);
   *  a click step from its click until the next goto/click step or the end of the steps — only a navigation that leaves
   *  the page's URL (a same-URL request is a reload, never the click's, even while the click runs); "reload": a click on
   *  a link to the URL the page already shows — while that click runs (Playwright issues the link's own request
   *  before click() resolves) it owns any main-frame navigation request, like a goto step; then it is a "click" again
   *  (a later same-URL load is a reload, a later navigation away still the step's) */
  owner: { kind: "goto" | "click" | "reload" } | null;
  /** a main-frame navigation request was issued since the last load (or since the probe's own goto gave up waiting
   *  for its committed document's load) — a load without one is the CURRENT document's own late load: never a new document,
   *  never a reload that loses the steps' state */
  requested: boolean;
  /** loads a navigation request brought in (navs minus the current documents' own late loads) — what settle() and
   *  the measurement count as "the page navigated" */
  docLoads: number;
  /** the newest main-frame navigation request was a step's own: its load is the probe's, not "after the initial load" */
  pendingOwned: boolean;
  /** the document may hold state a click built in place: the step that clicked (set from the click on; null: a fresh
   *  document — any load clears it) */
  live: string | null;
  /** set when a load no step owned replaced a live document: the steps' state is gone (→ StepStateLostError) */
  lost: string | null;
  /** documents (by token) whose load already timed out in a settle, with that settle's note — later settles on the
   *  same document (the next step's, the final --ready one) do not wait for its load again: the cap is per document */
  loadTimedOut: Map<string, string>;
}

/** The current document's token (INIT_SCRIPT) — null while a navigation has no document to evaluate in. */
async function docTokenOrNull(page: Pick<Page, "evaluate" | "isClosed">): Promise<string | null> {
  try { const v: unknown = await page.evaluate("window.__dtProbeDoc || ''"); return String(v); } catch (e) {
    if (errorKind(e, page) === "gone") throw gone(e);
    if (errorKind(e) === "navigated") return null;
    throw e;
  }
}

/** The current document's token as docTokenOrNull reads it (null: a navigation with no document to evaluate in), or
 *  undefined when the page does not answer within `capMs` (a hung or busy main thread does not answer a page.evaluate):
 *  no evidence of another document. */
export async function docTokenWithin(page: Pick<Page, "evaluate" | "isClosed">, capMs: number): Promise<string | null | undefined> {
  const read = docTokenOrNull(page);
  read.catch(() => undefined); // a page gone after the race ended is the next call's to find
  return Promise.race([read, sleep(Math.max(1, capMs), undefined, { ref: false })]);
}

/** What settle() found: a note for the measured file (or null), and the token of the document it saw quiet (the
 *  measurement compares against THIS token, so a document that replaced it after settling is never measured as settled). */
interface Settled { note: string | null; token: string | null }

/**
 * Wait until the page is ready (its load, fonts, --ready) and its DOM has been quiet for QUIET_MS (≤ 10 s).
 * M-a: a document still loading (a step's navigation committed before settling began) is waited for — its load first —
 * so a quiet but half-loaded document is never taken as settled (past the cap it is measured anyway, with a note).
 * a NEW document — told by the per-document token changing between two quiet polls, or by a main-frame load
 * — is waited for (its load) and settling starts over on it; a load event alone is not enough, because a reloaded
 * document can sit quiet, half-loaded, for longer than the quiet window before its load fires. when that load was a
 * reload replacing a document a click step had changed in place (NavLog.lost), the steps' state is gone →
 * StepStateLostError (the pass is re-run once and the steps replayed); a step's own navigation is settled on.
 * A --ready wait that runs out on a document that stays — after a navigation too (a redirect to a login page or another
 * origin) — is UnreachableError (settleMiss) with the gate's typed miss, never "kept navigating"; the gate may take the
 * page for the screen instead (ScreenGate.judge: the default --ready's untagged root), and then settling goes on.
 * Without a gate (the settles before the steps) there is no --ready wait.
 */
async function settle(page: Page, log: NavLog, gate: ScreenGate | undefined, timeout: number): Promise<Settled> {
  const cap = Math.min(QUIET_CAP_MS, timeout);
  /** the settle-wide bound on navigation churn: a NEW document after it is "kept navigating" */
  const deadline = Date.now() + cap;
  /** the current document's own bound — at most `cap` per document (its load, --ready, the quiet window), then it
   *  is measured anyway with a note; a new document gets a fresh one */
  let docDeadline = deadline;
  const started = Date.now();
  const navAtStart = log.docLoads;
  let newDocs = 0;
  let loadNote: string | null = null;
  const moved = (): boolean => log.docLoads !== navAtStart || newDocs > 0;
  const kept = (): KeptNavigatingError => new KeptNavigatingError(`the page kept navigating for ${Math.round((Date.now() - started) / 1000)}s${log.navs > 0 ? " after load" : ""} ` +
    `(${Math.max(log.docLoads - navAtStart, newDocs)} navigation(s)) and never settled`);
  const stateLost = (): void => { if (log.lost !== null) throw new StepStateLostError(log.lost); };
  stateLost();
  let token = await docTokenOrNull(page);
  /** a new document replaced the one settling began on: start over on it with its own per-document bound (its load is
   *  waited for at the top of the loop, ≤ the cap, then measured with the note) — or end the pass: lost state, or
   *  ANOTHER new document seen after the settle-wide bound (the page keeps navigating; the first one is seen whenever the
   *  --ready wait ends, which can be after the bound for a navigation made well within it) */
  const newDocument = async (): Promise<void> => {
    newDocs++;
    // a document no step's request made replaced one a click changed in place — lost already at its commit (its load
    // may never come: no load wait decides it)
    if (log.live !== null && !log.pendingOwned && log.lost === null) log.lost = lostState(page.url(), log.live);
    stateLost();
    if (Date.now() >= deadline && newDocs > 1) throw kept();
    docDeadline = Date.now() + cap;
    loadNote = null; // the previous document's
    token = await docTokenOrNull(page);
  };
  /** LOW b: the load note only while the document is still not complete (one that finished since is not "measured anyway") */
  const noteNow = async (tok: string): Promise<string | null> => {
    if (loadNote === null) return null;
    let state: unknown = null;
    try { state = await page.evaluate("document.readyState"); } catch (e) {
      if (errorKind(e, page) === "gone") throw gone(e);
      return loadNote;
    }
    if (state !== "complete") return loadNote;
    if (tok !== "") log.loadTimedOut.delete(tok);
    return null;
  };
  for (;;) {
    /** the wait that threw was the --ready one (not the load or the fonts) */
    let readyWait = false;
    /** how long that wait was given */
    let readyMs = timeout;
    try {
      // M-a: its load first (a document whose load is still pending can be quiet and half drawn)
      // a document whose load already timed out (in this settle or an earlier one) is not waited for again
      // LOW c: an empty token (INIT_SCRIPT could not define one) is never a known document
      const known = token !== null && token !== "" ? log.loadTimedOut.get(token) : undefined;
      // LOW b: a remembered note is attached only while that document is still loading
      const state: unknown = await page.evaluate("document.readyState");
      if (state === "complete") { if (known !== undefined && token !== null) log.loadTimedOut.delete(token); }
      else if (known !== undefined) loadNote = known;
      else {
        try {
          await page.waitForLoadState("load", { timeout: Math.max(1, docDeadline - Date.now()) });
        } catch (e) {
          if (errorKind(e, page) === "gone") throw gone(e);
          if (errorKind(e) === "navigated") throw e;
          loadNote = `the document had not finished loading after ${Math.round(cap / 1000)}s (document.readyState "${String(state)}") — measured anyway`;
          // remembered for THIS document (the token it has now): no later settle waits for its load again
          const now = await docTokenOrNull(page);
          if (now !== null && now !== "" && (token === null || now === token)) {
            token = now;
            log.loadTimedOut.set(now, loadNote);
            // this document (measured anyway) is the current one — its late load is its own, never a reload (a request
            // still pending now brings a new document, caught by the token change in newDocument)
            log.requested = false;
          }
        }
        stateLost();
      }
      await page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true");
      // the full --timeout for a page that has not navigated since load; what is left of the quiet cap otherwise
      if (gate?.ready !== undefined) {
        readyWait = true;
        readyMs = moved() ? Math.max(1, docDeadline - Date.now()) : timeout;
        await gate.wait(page, readyMs);
      }
    } catch (e) {
      if (e instanceof StepStateLostError || e instanceof BrowserGoneError) throw e;
      if (errorKind(e, page) === "gone") throw gone(e);
      // bounded like the look below: a page that does not answer (undefined) shows no other document, so it is taken
      // as the one the wait ran on — the look then says it did not answer, or a busy page gets its look
      const now = await docTokenWithin(page, SCREEN_LOOK_CAP_MS);
      const unanswered = now === undefined;
      if (!unanswered && now !== null && token !== null && now !== token) { await newDocument(); continue; }
      // the document the wait ran on is still the current one (an empty token tells no documents apart)
      const sameDocument = token !== null && token !== "" && (unanswered || now === token);
      if (token === null && !unanswered && now !== null) token = now;
      const next = settleMiss({ readyWait, navigated: errorKind(e) === "navigated", sameDocument, moved: moved(), pastDocDeadline: Date.now() >= docDeadline });
      if (next === "retry") { await sleep(POLL_MS); continue; }
      if (next === "kept") throw kept();
      // the gate judges the miss: the default --ready's untagged root (the screen — measured, said in a note), else not
      // the screen (its typed miss)
      if (gate === undefined) throw new UnreachableError(firstLine(e));
      let judged: ScreenJudgement;
      try { judged = await gate.judge(page, e, readyWait, readyMs); } catch (e2) {
        if (errorKind(e2, page) === "gone") throw gone(e2);
        throw e2;
      }
      if (judged.kind === "miss") throw new UnreachableError(judged.message, judged.miss);
      // the frame's wait used up this document's window: its quiet window gets one of its own
      docDeadline = Date.now() + cap;
    }
    let mark = log.docLoads;
    let last = "", since = Date.now();
    for (;;) {
      await sleep(POLL_MS);
      let tok: string, sig: string;
      try {
        const v: unknown = await page.evaluate("[window.__dtProbeDoc || '', document.getElementsByTagName('*').length + ':' + (document.body && document.body.textContent || '').length]");
        if (!Array.isArray(v)) throw new Error("the page returned no settle signature");
        tok = String(v[0]); sig = String(v[1]);
      } catch (e) {
        if (errorKind(e, page) === "gone") throw gone(e);
        if (errorKind(e) !== "navigated") throw e;
        if (Date.now() >= docDeadline) throw kept();
        continue;
      }
      if (token === null) token = tok;
      // a load with the token unchanged is this document's own late load event (no token to tell by: count it as new)
      if (tok !== token || (log.docLoads !== mark && tok === "")) { await newDocument(); break; } // restart: load, fonts, --ready, a fresh quiet window
      stateLost();
      mark = log.docLoads;
      if (sig !== last) { last = sig; since = Date.now(); }
      if (Date.now() - since >= QUIET_MS) return { note: await noteNow(tok), token: tok };
      if (Date.now() >= docDeadline) {
        // a new document had its own full window (per document); a navigation that never made one never settled
        if (moved() && newDocs === 0) throw kept();
        return { note: (await noteNow(tok)) ?? `the DOM was still changing after ${Math.round(cap / 1000)}s${newDocs ? " on the document a navigation loaded" : " (no navigation)"} — measured anyway`, token: tok };
      }
    }
  }
}

// ---------------------------------------------------------------- one full measurement pass
export interface ProbeOptions {
  expectation: Expectation;
  url: string;
  /** what every load waits for (--ready, by default the frame's tag) and how a wait that ran out is judged */
  gate?: ScreenGate;
  viewport: { w: number; h: number };
  /** dark mode and touch, as the expectation asks (`{}`: light, with a mouse) — required, so no caller forgets it */
  emulate: Emulation;
  position: boolean;
  timeout: number;
  /** replayed after every load, before --ready is waited for */
  steps?: ProbeStep[];
  /** --tags: the element each path names carries that id in the collect pass (capture-verify.ts) — nothing is set on the
   *  page; `paints`: the capture has the page's shadows and gradients (a page map from before says none); `document`: the capture was the whole page, whose root is the canvas (MeasureInput.canvas); `result` what the
   *  measured pass found */
  tags?: { list: Array<{ nodeId: string; path: string; ends?: [number, number]; shot?: true; fit?: true }>; document: boolean; paints?: boolean; texts?: TextTag[]; root?: string | null; components?: string[] | null; result?: { found: number; missing: Array<{ nodeId: string; path: string }> } };
}

// ---------------------------------------------------------------- reaching the screen (goto, --steps, --ready)
const STEP_WAIT_CAP_MS = 5_000;
/** the most elements the walk for a capture check's runs of text keeps (as capture-page's) */
const MAX_WALK = 5000;
const isTextTag = (t: unknown): t is TextTag => isJsonObject(t) && typeof t.nodeId === "string" && typeof t.path === "string" && (t.run === undefined || typeof t.run === "number") && (t.box === undefined || typeof t.box === "number");

/** The visible element a step's selector names, waiting ≤ min(--timeout, 5 s): a click needs EXACTLY one (it must be
 *  unambiguous what was clicked); a waitFor is met by one or more (e.g. "the list has rows"). Returns the first's index. */
async function oneVisible(page: Page, sel: string, wait: number, name: string, atLeastOne = false): Promise<number> {
  const deadline = Date.now() + wait;
  let last = { visible: 0, all: 0 };
  for (;;) {
    try {
      const loc = page.locator(sel);
      const all = await loc.count();
      const vis: number[] = [];
      for (let i = 0; i < all; i++) if (await loc.nth(i).isVisible()) vis.push(i);
      const only = vis[0];
      if (only !== undefined && (vis.length === 1 || atLeastOne)) return only;
      last = { visible: vis.length, all };
    } catch (e) {
      const kind = errorKind(e, page);
      if (kind === "gone") throw gone(e);
      if (kind === "other") throw new StepError(`${name}: ${firstLine(e)}`);
    }
    if (Date.now() >= deadline) {
      throw new StepError(`${name} matched ${last.visible} visible element(s)${last.all !== last.visible ? ` (${last.all} in the document)` : ""} after ${Math.round(wait / 1000)}s — ` +
        `${atLeastOne ? "a waitFor needs at least one" : "a click needs exactly one"}`);
    }
    await sleep(POLL_MS);
  }
}

/** In the page (Locator.evaluate): the absolute URL a click on this element follows in the main frame — its own href or
 *  its closest a[href]'s — or null: another tab/window (its target, or the document's <base target>), a download, an SVG
 *  <a> (its href is not a string). _top / _parent are the main frame here (steps run in it). SELF-CONTAINED. */
export interface LinkElement {
  closest(selector: string): { href?: unknown; target?: unknown; hasAttribute(name: string): boolean } | null;
  ownerDocument: { querySelector(selector: string): { getAttribute(name: string): string | null } | null };
}
export function linkHref(el: LinkElement): string | null {
  const a = el.closest("a[href], area[href]");
  if (a === null || typeof a.href !== "string" || a.hasAttribute("download")) return null;
  const own = typeof a.target === "string" ? a.target : "";
  const base = el.ownerDocument.querySelector("base[target]");
  const target = (own || (base ? base.getAttribute("target") || "" : "")).toLowerCase();
  if (target !== "" && target !== "_self" && target !== "_top" && target !== "_parent") return null;
  return a.href;
}

/** the probe's OWN load (the --url goto, a goto step): waited for up to --timeout. Past it a document
 *  that committed (its response arrived) is measured anyway — the "had not finished loading" note, remembered for that
 *  document (log.loadTimedOut: no settle waits for it again) and its load, when it comes, is its own late load; one that
 *  never answered rethrows (the caller's "could not load"). An interrupting navigation is left to the settle. */
async function ownGoto(page: Page, log: NavLog, url: string, timeout: number): Promise<void> {
  let committed = false;
  const onResponse = (r: Response): void => {
    try {
      const st = r.status();
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame() && (st < 300 || st >= 400)) committed = true;
    } catch { /* a service worker's response has no frame */ }
  };
  // committed = the NEWEST main-frame navigation was answered — a page that arrives, then (before its load) goes on
  // to a server that never answers is "could not load", not measured (its evaluates would wait on that request for good)
  // a newest navigation the browser cancelled (net::ERR_ABORTED — the page's own `location.href = …; window.stop()`)
  // brought no new document: the one before it (committed or not) is still the page — restore its state. A 204 or a
  // download commits (response < 300) and then fails ERR_ABORTED, so it goes back to the state before it: no document.
  let newest: Request | null = null;
  let before = false;
  const onRequest = (r: Request): void => {
    try {
      if (r.isNavigationRequest() && r.frame() === page.mainFrame() && r.redirectedFrom() === null) { newest = r; before = committed; committed = false; }
    } catch { /* no frame */ }
  };
  const onFailed = (r: Request): void => {
    // a cancelled navigation that was redirected fails on its LAST hop: compare the chain's first request
    let root: Request = r;
    for (let up = root.redirectedFrom(); up !== null; up = up.redirectedFrom()) root = up;
    if (root === newest && /net::ERR_ABORTED/.test(r.failure()?.errorText ?? "")) committed = before;
  };
  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onFailed);
  try {
    await page.goto(url, { waitUntil: "load", timeout });
  } catch (e) {
    if (errorKind(e, page) === "gone") throw gone(e);
    if (/interrupted by another navigation/i.test(errMsg(e))) return;
    if (!committed || pwErrorKind(e) !== "timeout") throw e;
    let state: unknown = "unknown";
    try { state = await page.evaluate("document.readyState"); } catch { /* the settle reads it again */ }
    // what happened — the goto stopped waiting (the document measured may have arrived later in a chain); the
    // note is dropped again by the settle once that document is complete (it was then measured fully loaded)
    const note = `the page had not finished loading when the goto gave up after ${Math.round(timeout / 1000)}s (document.readyState "${String(state)}") — measured anyway`;
    const tok = await docTokenOrNull(page);
    if (tok !== null && tok !== "") log.loadTimedOut.set(tok, note);
    log.requested = false; // its committed document is the current one: its late load is its own
  } finally {
    page.off("response", onResponse);
    page.off("request", onRequest);
    page.off("requestfailed", onFailed);
  }
}

/** a plain-language cause for a failed load (Playwright's first line otherwise). A 204 and a download both end
 *  net::ERR_ABORTED as a request; only the goto's thrown message tells them apart ("Download is starting"). */
export function loadFailureWhy(message: string): string {
  const first = message.split("\n")[0] ?? "";
  if (/Download is starting/i.test(first)) return "the URL started a file download, not a page — point it at the page that renders the screen";
  if (/net::ERR_ABORTED/.test(first)) {
    return "the browser cancelled the navigation before any page arrived (net::ERR_ABORTED) — the URL answered with no document (e.g. 204 No Content) or the page stopped its own load; " +
      "point it at the page that renders the screen";
  }
  return first;
}

/** Replay the steps (each settles after it). Which loads are the steps' own (added to log.gotos, never "after the initial
 *  load") is judged per navigation request (attachNavLog): a goto step's load; a click step's navigation — one that goes
 *  to another URL than the page shows, issued while the click runs or LATER (an app that awaits a request, then sets
 *  location), until the next goto/click step or the end of the steps (a same-URL request never, not even one the
 *  click's handler issues at once). Any other load is the page's own and
 *  counts; a reload (same URL) that replaces a document a click changed in place loses that state → StepStateLostError,
 *  the one re-run, which replays the steps. */
async function runSteps(page: Page, log: NavLog, o: ProbeOptions): Promise<void> {
  const steps = o.steps || [];
  let origin = "";
  try { origin = new URL(o.url).origin; } catch { /* the goto reported it */ }
  for (const [i, s] of steps.entries()) {
    const name = describeStep(s, i);
    const wait = Math.min(o.timeout, STEP_WAIT_CAP_MS);
    if ("goto" in s) {
      let target: URL;
      try { target = new URL(s.goto, o.url); } catch { throw new StepError(`${name} is not a path`); }
      if (target.origin !== origin) throw new StepError(`${name} leaves the origin ${origin} — a goto step is a same-origin path`);
      log.owner = { kind: "goto" }; // the goto's load is the step's own (even at the URL the page is on)
      try {
        // its load up to --timeout; a committed document that never finishes loading is measured with the note
        await ownGoto(page, log, target.href, o.timeout);
      } catch (e) {
        if (e instanceof BrowserGoneError) throw e;
        throw new StepError(`${name} could not load ${target.href}: ${loadFailureWhy(errMsg(e))}`);
      } finally {
        log.owner = null; // a goto ends the previous click's ownership too
      }
      log.live = null; // a fresh document the probe loaded
    } else {
      const sel = "click" in s ? s.click : s.waitFor;
      const idx = await oneVisible(page, sel, wait, name, "waitFor" in s);
      if ("click" in s) {
        const loc = page.locator(sel).nth(idx);
        try {
          // where Playwright will click — it scrolls the element into view first, then clicks the middle of what shows
          await loc.scrollIntoViewIfNeeded({ timeout: wait }).catch(() => undefined);
          const submits = await loc.evaluate(submitGuard, undefined, { timeout: wait });
          if (submits !== null) throw new StepError(`${name} would submit a form (${submits}) — a step must navigate, never submit`);
          // a link (the element or its closest a[href]) to the document the page already shows is a refresh step — its
          // load is the step's own, like a goto's (a URL-tab link to the tab --url shows): it owns the navigation requests
          // issued while the click runs (only then)
          const href = await loc.evaluate(linkHref, undefined, { timeout: wait });
          const refresh = href !== null && !href.includes("#") && docUrl(href) === docUrl(page.url());
          // its navigations to ANOTHER URL are its own from here on, however late; from the click on, the document
          // may hold what the click builds in place, so a reload (a same-URL load, never the click's — even one its handler
          // starts at once: `draw(); location.reload()`) loses that state; the click's own navigation clears it on load (a
          // refresh link's too; one an app intercepts in place keeps it)
          log.owner = { kind: refresh ? "reload" : "click" };
          log.live = name;
          try {
            await loc.click({ timeout: wait });
          } finally {
            log.owner = { kind: "click" }; // a later same-URL load is a reload; a later navigation away the step's
          }
        } catch (e) {
          if (e instanceof StepError) throw e;
          const kind = errorKind(e, page);
          if (kind === "gone") throw gone(e);
          // a click that started a document load is a step's navigation (settled below); anything else failed the step
          if (kind === "other") throw new StepError(`${name} could not be clicked: ${firstLine(e)}`);
        }
      }
    }
    await settle(page, log, undefined, o.timeout);
    // a reload between two steps (no settle saw it) lost the state too
    if (log.lost !== null) throw new StepStateLostError(log.lost);
  }
}

/** …and, for a capture check (--tags), in the state the capture read it in: scrolled through once, its images loaded. */
async function reachPage(page: Page, log: NavLog, o: ProbeOptions): Promise<Settled> {
  const reached = await reachUrl(page, log, o);
  if (!o.tags) return reached;
  try {
    await revealPage(page, { scrollMs: Math.min(REVEAL_SCROLL_MS, o.timeout / 2), imageMs: () => REVEAL_IMAGE_MS, run: (step) => step });
    await page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true");
  } catch (e) {
    if (errorKind(e, page) === "gone") throw gone(e);
    if (errorKind(e) === "navigated") throw new NavigatedError(firstLine(e));
    throw e;
  }
  return reached;
}
/** goto → settle (with --ready only when there are no steps) → the steps → settle with --ready. */
async function reachUrl(page: Page, log: NavLog, o: ProbeOptions): Promise<Settled> {
  // a fresh start (the re-run reuses the log): no step owns anything, the document holds no step's state
  log.owner = null; log.pendingOwned = false; log.live = null; log.lost = null;
  log.gotos++;
  try {
    // its load up to --timeout (the settles then start on a loaded document: its own load never reads as "moved");
    // a committed document that never finishes loading is measured with the note, not "could not load"
    await ownGoto(page, log, o.url, o.timeout);
  } catch (e) {
    if (e instanceof BrowserGoneError) throw e;
    throw new UnreachableError(`could not load ${o.url}: ${loadFailureWhy(errMsg(e))}`);
  }
  const steps = o.steps || [];
  if (!steps.length) return settle(page, log, o.gate, o.timeout);
  try {
    await settle(page, log, undefined, o.timeout);
    await runSteps(page, log, o);
    // the last click still owns its late navigation while --ready is waited for
    const last = await settle(page, log, o.gate, o.timeout);
    if (log.lost !== null) throw new StepStateLostError(log.lost);
    // LOW b: the last settle's note only — the first one's may be about a document the steps replaced, or one that has
    // finished loading since (the last settle re-checks that document's readyState)
    return { note: last.note, token: last.token };
  } finally {
    log.owner = null; // measuring: no load is the steps' own from here
  }
}

const lostState = (url: string, live: string): string => `the page reloaded (${docUrl(url)} again, not a navigation) after ${live} had changed it in place — the steps' state is gone`;

/** The navigation log of a page: main-frame document loads; framenavigated is logged, never counted;
 *  each main-frame navigation request is judged as it is issued — a step's own (NavLog.owner) or not — and its load
 *  credited accordingly; a load no step owned that replaces a document a click changed in place sets `lost`. */
function attachNavLog(page: Page): NavLog {
  const log: NavLog = { events: [], navs: 0, gotos: 0, t0: Date.now(), owner: null, pendingOwned: false, live: null, lost: null, loadTimedOut: new Map(), requested: false, docLoads: 0 };
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) log.events.push({ type: "framenavigated", url: f.url(), at: Date.now() - log.t0 }); });
  page.on("request", (r) => {
    try {
      if (!r.isNavigationRequest() || r.frame() !== page.mainFrame() || r.redirectedFrom() !== null) return;
      const o = log.owner;
      log.requested = true;
      log.pendingOwned = o !== null && (o.kind !== "click" || isNavigationAway(r.url(), page.url()));
    } catch { /* a service worker's request has no frame */ }
  });
  page.on("load", () => {
    log.navs++;
    const url = page.url();
    // no navigation request since the last load — the current document's own late load (measured "anyway" before
    // it): no new document, nothing the steps built is lost
    const fresh = log.requested;
    log.requested = false;
    if (fresh) log.docLoads++;
    if (log.pendingOwned) log.gotos++;
    else if (fresh && log.live !== null && log.lost === null) log.lost = lostState(url, log.live);
    log.events.push({ type: "load", url, at: Date.now() - log.t0 });
    log.pendingOwned = false;
    if (fresh) log.live = null; // a fresh document
  });
  return log;
}
/** The text of a form control's layer, measured as the words the control shows (probe-control.ts): the string and the line it is
 *  drawn on, and for a placeholder the ::placeholder's own style. `frameX`: the frame's left edge; `asHint`: the expectation
 *  states it as a placeholder (its layer's name says so). */
function asShown(node: MeasuredNode, c: ControlRead, frameX: number, asHint: boolean): void {
  const s = node.styles, um: Record<string, string> = node.unmeasured ?? {};
  if (!s) return;
  const set = (k: "text" | "color" | "textBox" | "fontFamily" | "fontSize" | "fontWeight" | "letterSpacing" | "placeholderText" | "placeholderColor", v: JsonValue | undefined, why: string): void => {
    Object.assign(s, { [k]: v ?? null });
    if (v === null || v === undefined) um[k] = why;
    else delete um[k];
  };
  node.textFrom = c.tag;
  const why = c.why ?? "the control shows no words";
  // (a <textarea> keeps every space, as preformatted text does)
  if (c.shows === null) set("text", null, why);
  else if (c.tag === "textarea") set("text", c.shows.trimEnd(), why);
  // (…and so does an <input>, between its words)
  else if (c.tag === "input") set("text", c.shows.trim(), why);
  // (nor is what a hidden value, an option or a browser's own label shows in the element's own text)
  else set("text", normText(c.shows), why);
  const b = c.box, x = (v: number): number => Math.round((v - frameX) * 100) / 100;
  set("textBox", b ? { x: x(b.x), w: b.w, ink: { x: x(b.ink.x), w: b.ink.w }, ...(b.slack ? { slack: b.slack } : {}) } : null, c.boxWhy ?? why);
  if (c.placeholder) {
    const p = c.placeholder, rgb = /^rgba?\(([^,]+),([^,]+),([^,)]+)(?:,([^)]+))?\)$/.exec(typeof s.placeholderColor === "string" ? s.placeholderColor : "");
    const faded = rgb && p.opacity < 1 ? `rgba(${rgb[1]},${rgb[2]},${rgb[3]}, ${Math.round(Number(rgb[4] ?? 1) * p.opacity * 1000) / 1000})` : s.placeholderColor;
    set("color", faded, um.placeholderColor ?? "no computed ::placeholder colour");
  } else if (c.label) set("color", c.label.color, "no computed colour");
  const p = c.placeholder ?? c.label;
  if (p) {
    set("fontFamily", p.fontFamily || null, "no computed font-family");
    set("fontSize", parseFloat(p.fontSize) || null, "no computed font size");
    set("fontWeight", parseFloat(p.fontWeight) || null, "no computed font weight");
    set("letterSpacing", parseFloat(p.letterSpacing) || 0, "");
    if (p.textTransform) s.textTransform = p.textTransform;
  }
  if (asHint) {
    set("placeholderText", s.text, why);
    set("placeholderColor", s.color, um.color ?? why);
  }
  if (Object.keys(um).length) node.unmeasured = um;
  else delete node.unmeasured;
}
interface PassResult {
  nodes: MeasuredNode[];
  notMeasured: ProbeNotMeasured[];
  frames: ResolvedFrame[];
  components: MeasuredComponent[];
  wrappers: MeasuredWrapper[];
  /** the values the page's fields hide: taken out of what is written, never written themselves */
  hidden: Hidden;
  /** --tags: the form controls among the paired elements */
  controls?: MeasuredControl[];
  /** --tags: what the capture's walk counts on the page now */
  walk?: WalkCount;
  png: Buffer;
  notes: string[];
  tagsNotInExpectation: NonNullable<VerifyMeasured["tagsNotInExpectation"]>;
  /** the page's horizontal overflow, read in this pass */
  page: PageOverflow;
  /** where the page was when it was measured (after the steps) */
  url: string;
  /** the data-dt-node ids on a visible element with a box at rest (outside closed dialogs) — the fingerprint the
   *  behaviour units' pages are compared with; never written to the measured file */
  visibleTags: string[];
}

/** every data-dt-node on a VISIBLE element that names no expected spec/instance/hidden id and no frame —
 *  a stale prefix, another screen's id, a typo. {count, ids: the first 50 sorted, elements = how many carry it}. */
export function foreignTags(tagged: Candidate[], expectedIds: ReadonlySet<string>, frameIds: ReadonlySet<string>): NonNullable<VerifyMeasured["tagsNotInExpectation"]> {
  const n = new Map<string, number>();
  for (const c of tagged) {
    if (c.dt === null || expectedIds.has(c.dt) || frameIds.has(c.dt) || !(c.flags.box && c.flags.visible && !c.flags.inClosedDialog)) continue;
    n.set(c.dt, (n.get(c.dt) || 0) + 1);
  }
  const ids = [...n.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, 50).map((id) => ({ id, elements: n.get(id) ?? 0 }));
  return { count: n.size, ids };
}

const docToken = async (page: Page): Promise<string> => { const v: unknown = await page.evaluate("window.__dtProbeDoc || ''"); return String(v); };

/** How long one rendered image's bytes may take to read back for its identity — past it the asset is unverified. */
const ASSET_READ_MS = 5000;
/** The most image responses a page keeps for asset identity (the newest; an older one past it is unverified). */
const PAINTED_MAX = 2000;
/** Each page's image responses, by every URL of their request (a redirect's first URL too): the bytes Chromium was
 *  given for an <img>, which are what it painted. A second request for the same URL (a negotiated one: another
 *  Accept, no `Sec-Fetch-Dest: image`) can be answered with other bytes, so it is never made. */
const paintedImages = new WeakMap<Page, Map<string, Response>>();
function watchImages(page: Page): Map<string, Response> {
  const seen = new Map<string, Response>();
  paintedImages.set(page, seen);
  page.on("response", (res) => {
    try {
      if (res.request().resourceType() !== "image") return;
      for (let r: Request | null = res.request(); r; r = r.redirectedFrom()) { seen.delete(r.url()); seen.set(r.url(), res); }
      for (const k of seen.keys()) { if (seen.size <= PAINTED_MAX) break; seen.delete(k); }
    } catch { /* a response of a request with no frame: not an image the page drew */ }
  });
  return seen;
}
/** The bytes Chromium was given for the image at `url` on `page`, read off its own response (bounded by
 *  ASSET_READ_MS); throws when the page holds none (its identity is then unverifiable, never read again elsewhere). */
async function paintedBytes(page: Page, url: string): Promise<Uint8Array> {
  const res = paintedImages.get(page)?.get(url);
  if (!res) throw new Error("the browser's own response for it was not kept (served from its memory cache, or loaded before the probe watched)");
  if (!res.ok()) throw new Error(`HTTP ${res.status()}`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`its bytes were not read within ${ASSET_READ_MS} ms`)), ASSET_READ_MS); });
  try { return await Promise.race([res.body(), late]); } finally { clearTimeout(timer); }
}
async function pass(page: Page, log: NavLog, o: ProbeOptions): Promise<PassResult> {
  const exp = o.expectation;
  const hiddenIds = new Set((exp.hidden && exp.hidden.ids) || []);
  const specs: VerifySpec[] = (exp.nodes || []).filter((s) => !hiddenIds.has(s.nodeId));
  const frameRows = (exp.frames && exp.frames.length ? exp.frames : [exp.frame || {}]).filter((f) => typeof f.nodeId === "string");
  const frameIn = frameRows.map((f) => ({ nodeId: String(f.nodeId), w: typeof f.w === "number" ? f.w : null, h: typeof f.h === "number" ? f.h : null }));

  // the visible layers without a row, looked for by their tag at rest
  const bare = wrappersOf(exp).filter((w) => !hiddenIds.has(w.nodeId) && w.drawnState === undefined);

  const reached = await reachPage(page, log, o);
  const settleNote = reached.note;

  try {
    // L-a: the document settle saw quiet (after the steps: a step's own load is not a reload during measurement) —
    // one that replaced it since is caught by the check after the screenshot, never measured as the settled one
    const token = reached.token ?? await docToken(page);
    // LOW c: an empty token ("" — the init script defined none) is shared by every document: a load decides then
    const navsAtReach = log.docLoads;
    const reachedUrl = page.url();
    const texts = [...new Set(specs.map(specText).filter((t) => t !== null).map((t) => t.text))];
    const collect = async (): Promise<CollectOutput> => {
      const c: CollectOutput = await page.evaluate(collectCandidates, { frames: frameIn, texts, positions: [], ...(o.tags ? { pathTags: o.tags.list } : {}) });
      return o.emulate.mobile ? { ...c, viewport: { ...c.viewport, ...(await page.evaluate(layoutViewport)) } } : c;
    };
    let collected = await collect();
    // a tagged layer at opacity 0 or in a collapsed box may be about to appear (an entrance fade the quiet window does not
    // see: it changes no element): waited for, then left to finish, before it is called hidden
    // — and one the page shows only once it was scrolled to is scrolled to, as the reader would
    // (a layer without a row too: it may be all there is of what fades in)
    const waited = [...specs, ...bare.map((w) => ({ nodeId: w.nodeId, type: "GROUP" as const }))];
    const unshown = notShowing(waited, collected.tagged).length;
    if (unshown) {
      let left = unshown;
      const appear = async (): Promise<void> => { for (const until = Date.now() + APPEAR_MS; left && Date.now() < until;) { await sleep(APPEAR_POLL_MS); collected = await collect(); left = notShowing(waited, collected.tagged).length; } };
      await appear();
      if (left) { await page.evaluate(scrollThrough, { capMs: SCROLL_CAP_MS }); await appear(); }
      if (left < unshown) { await sleep(QUIET_MS); collected = await collect(); }
    }
    if (o.tags && collected.pathTags) o.tags.result = { found: collected.pathTags.found, missing: collected.pathTags.missing };
    // the page's own tags (its attributes): the foreign-tag census and the behaviour units' fingerprint read those
    const domTagged = collected.pathTags ? collected.pathTags.domTagged : collected.tagged;
    const frames = new Map<string, ResolvedFrame | null>();
    frameIn.forEach((f, i) => {
      const tagged = collected.tagged.filter((c) => c.dt === f.nodeId);
      const fr = resolveFrame(f, tagged, (collected.frames[f.nodeId] || { sized: [] }).sized, collected.viewport, i === 0);
      // a whole-page capture's root paired with <html>: the frame is the canvas, at the document's origin (an <html> with
      // a margin is not where the capture's coordinates start)
      const canvasRoot = o.tags && o.tags.document && collected.pathTags && fr && fr.via === "tag" && tagged.some((c) => c.mapped && c.tag === "html" && c.path === fr.path);
      frames.set(f.nodeId, canvasRoot && fr && collected.pathTags ? { ...fr, rect: { x: 0, y: 0, w: collected.pathTags.canvas.w, h: collected.pathTags.canvas.h } } : fr);
    });
    const expectedIds = new Set<string>([...specs.map((s) => s.nodeId), ...(exp.instances || []).map((i) => i.nodeId), ...hiddenIds]);
    const pool = buildPool(collected, specs, expectedIds, frames, frameIn[0]?.nodeId ?? null);
    if (o.position) {
      const boxes = positionBoxes(specs.filter((s) => !(pool.byTag.get(s.nodeId) || []).length), pool);
      if (boxes.length) {
        const more: CollectOutput = await page.evaluate(collectCandidates, { frames: [], texts: [], positions: boxes, ...(o.tags ? { pathTags: o.tags.list } : {}) });
        pool.collect = { ...pool.collect, positions: more.positions };
      }
    }

    // --tags: a paired layer whose element the page map's path no longer names is not looked for by text or position
    const lost = new Map((o.tags?.result?.missing ?? []).map((t) => [t.nodeId, t.path]));
    const matches: Array<{ spec: VerifySpec; m: Match | NoMatch }> = specs.map((spec) => {
      const gone = lost.get(spec.nodeId);
      return { spec, m: gone !== undefined ? { nodeId: spec.nodeId, why: `the capture's page map pairs it with ${gone}, which names no element on the page now — capture the page again` } : chooseMatch(spec, pool, { position: o.position }) };
    });
    // --tags: the form controls the layers were made from. The one text in a control's layer is what the control shows, its
    // value or its placeholder: matched to it by the page map, whatever other control shows the same words.
    const shown = new Map((o.tags ? await controlsOf(page.context(), page, o.tags.list) : []).map((c) => [c.nodeId, c]));
    const controlOf = new Map<string, ControlRead>(), textsIn = new Map<string, string[]>();
    if (shown.size) {
      // (a component's text may sit deeper in its layer)
      const insideOf = (spec: VerifySpec): string | undefined => [...(spec.ancestorIds ?? []), spec.frameId ?? frameIn[0]?.nodeId ?? ""].find((id) => id !== spec.nodeId && shown.has(id));
      for (const { spec } of matches) { const layer = spec.type === "TEXT" ? insideOf(spec) : undefined; if (layer !== undefined) textsIn.set(layer, [...(textsIn.get(layer) ?? []), spec.nodeId]); }
      for (const x of matches) {
        if (x.spec.type !== "TEXT") continue;
        const own = shown.get(x.spec.nodeId), layer = insideOf(x.spec) ?? "", of = own ?? (textsIn.get(layer)?.length === 1 ? shown.get(layer) : undefined);
        if (!of) continue;
        if (!own) {
          const path = o.tags?.list.find((t) => t.nodeId === layer)?.path, cand = pool.byTag.get(layer)?.find((c) => c.path === path);
          if (path === undefined || !cand || !cand.flags.box || !cand.flags.visible || cand.flags.inClosedDialog) continue;
          x.m = { nodeId: x.spec.nodeId, matchedBy: "tag", selector: path, selectorCount: 1, path, cand, sharesWith: layer, textOf: true };
        }
        if (isMatch(x.m)) controlOf.set(x.spec.nodeId, of);
      }
    }
    // --tags: the texts that are part of what an element says, by the page map: a run of it, or all its words
    // (the page is walked as the capture walked it: with the same components left whole)
    const walked = o.tags ? await page.evaluate(walkCapture, { root: o.tags.root ?? null, maxElements: MAX_WALK, identity: !!o.tags.components, components: o.tags.components ?? [], measure: true as const }) : null;
    const texted = new Map((o.tags?.texts ?? []).map((t) => [t.nodeId, t])), runOf = new Map<string, WalkRun>(), boxOf = new Map<string, InlineBox>();
    if (texted.size) {
      const runs = runsByPath(walked?.root ?? null), boxes = boxesByPath(walked?.root ?? null);
      const there = new Set<string>(await page.evaluate(pathsFound, [...new Set([...texted.values()].map((t) => t.path))]));
      for (const x of matches) {
        const t = texted.get(x.spec.nodeId);
        if (!t || controlOf.has(x.spec.nodeId)) continue;
        const run = t.run === undefined ? undefined : runs.get(t.path)?.[t.run];
        if (!there.has(t.path)) { x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with the words of ${t.path}, which names no element on the page now — capture the page again` }; continue; }
        if (t.box !== undefined) {
          // (a box behind words: the inline element's, on the line it is of)
          const b = boxes.get(t.path)?.[t.box];
          if (!b) { x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with the box ${t.path} draws behind its words on line ${t.box + 1} of them, and it draws none there now \u2014 capture the page again` }; continue; }
          x.m = { nodeId: t.nodeId, matchedBy: "tag", selector: t.path, selectorCount: 1, path: t.path, cand: [...pool.byTag.values()].flat().find((c) => c.path === t.path) ?? null, textOf: true };
          boxOf.set(t.nodeId, b);
          continue;
        }
        if (t.run !== undefined && !run) { x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with text ${t.run + 1} of ${t.path}, which has only ${runs.get(t.path)?.length ?? 0} beside its boxes now — capture the page again` }; continue; }
        if (x.spec.type !== "TEXT" && x.spec.type !== "INSTANCE" && !run?.letter) { x.m = { nodeId: t.nodeId, why: `the capture's page map pairs it with the box of a first letter of ${t.path}, which floats in none now — capture the page again` }; continue; }
        const at = run ? runOwner(t, run) : t.path, cand = [...pool.byTag.values()].flat().find((c) => c.path === at) ?? null;
        x.m = { nodeId: t.nodeId, matchedBy: "tag", selector: at, selectorCount: 1, path: at, cand, textOf: true, ...(cand && cand.dt !== null && cand.dt !== t.nodeId ? { sharesWith: cand.dt } : {}) };
        if (run) runOf.set(t.nodeId, run);
      }
    }
    // one element, one spec (five rows' identical dates all landed on one cell)
    const claimed = claimOnce(matches.map(({ m }) => m));
    matches.forEach((x, i) => { const c = claimed[i]; if (c) x.m = c; });
    // a text with an indented line whose x or width is its box's is measured with those spaces, as the box holds them; one
    // that starts with spaces and is compared by its ink, at its letters
    const indentOf = (spec: VerifySpec): Pick<MeasureItem, "indentSpec"> => {
      if (spec.type !== "TEXT" || typeof spec.text !== "string" || !/^[^\S\r\n]+\S/m.test(spec.text)) return {};
      const first = /^\s/.test(spec.text);
      if ((first && spec.positionFrom === "box") || (spec.width !== undefined && !spec.widthFrom)) return { indentSpec: "box" };
      return first || (spec.align !== undefined && spec.align !== "left" && spec.positionFrom === "renderBox" && spec.widthFrom === "renderBox") ? { indentSpec: "ink" } : {};
    };
    // …and one whose width is its box's, with a no-break space or a tab at the end of a line, with that: Figma's box has it
    const tailOf = (spec: VerifySpec): Pick<MeasureItem, "tailSpec"> =>
      spec.type === "TEXT" && typeof spec.text === "string" && spec.width !== undefined && !spec.widthFrom && /[^\S \r\n] *$/m.test(spec.text) ? { tailSpec: "box" } : {};
    const item = (spec: VerifySpec, m: Match): MeasureItem =>
      ({ nodeId: spec.nodeId, path: m.path, isText: spec.type === "TEXT", isPaint: isPaintSpec(spec), isPlaceholder: controlOf.has(spec.nodeId) ? controlOf.get(spec.nodeId)?.placeholder !== undefined : spec.placeholder === true, sharesWith: m.sharesWith ?? null,
      ...(typeof spec.backgroundColor === "string" || spec.bare?.background ? { backgroundSpec: true } : {}), ...ifDefined("firstPart", spec.runs?.find((r) => r.text.trim() !== "")?.text), ...(spec.assetIdentity ? { assetSpec: true } : {}), ...(spec.borderWidths ? { sidesSpec: spec.borderWidths } : {}), ...(spec.paintUnder !== undefined ? { layersSpec: true } : {}), ...(spec.positionFrom === "renderBox" || spec.widthFrom || (typeof spec.inkWidth === "number" && !spec.inkLined) ? { inkSpec: true } : {}),
      ...(spec.type === "TEXT" && typeof spec.text === "string" ? { words: spec.text } : {}), ...(o.tags && spec.type !== "TEXT" && spec.type !== "INSTANCE" && m.textOf ? { element: true as const } : {}), ...(o.tags && spec.type === "TEXT" && m.matchedBy === "tag" && !controlOf.has(spec.nodeId) && (m.textOf || m.cand?.dt === spec.nodeId) ? (runOf.has(spec.nodeId) ? { element: true as const } : { whole: true as const }) : {}),
      ...indentOf(spec), ...tailOf(spec) });
    const frameOf = (spec: VerifySpec): ResolvedFrame | null | undefined => frames.get(spec.frameId ?? frameIn[0]?.nodeId ?? "");
    const frameRectOf = (spec: VerifySpec): Rect => { const f = frameOf(spec); return f ? f.rect : { x: 0, y: 0, w: o.viewport.w, h: o.viewport.h }; };
    const measureIn = (spec: VerifySpec, items: MeasureItem[]): MeasureInput => ({ frameRect: frameRectOf(spec), framePath: frameOf(spec)?.path ?? null, keys: STYLE_KEYS, items, ...(o.tags ? (o.tags.document ? { canvas: true } : { behind: true }) : {}), ...(o.tags ? { mapped: o.tags.list } : {}) });

    // measure, one evaluate per frame (x/y/textBox are relative to that frame's root)
    const nodes = new Map<string, MeasuredNode>();
    const found = matches.flatMap(({ m }) => (isMatch(m) ? [m] : []));
    const ownParts = new Map<string, TextPart & { path?: string }>();
    const runParts: Array<{ node: MeasuredNode; run: WalkRun; parts: NonNullable<MeasuredStyles["parts"]>; frame: Rect }> = [];
    const byFrame = new Map<string, Array<{ spec: VerifySpec; m: Match }>>();
    for (const { spec, m } of matches) if (isMatch(m)) { const k = spec.frameId ?? ""; byFrame.set(k, [...(byFrame.get(k) || []), { spec, m }]); }
    for (const group of byFrame.values()) {
      const first = group[0];
      if (!first) continue;
      const raw = await page.evaluate(measureElements, measureIn(first.spec, group.map(({ spec, m }) => item(spec, m))));
      group.forEach(({ spec, m }, i) => { const r = raw[i]; if (!r) return; const node = shapeNode(spec, m, r, STYLE_KEYS), mine = node.styles?.ownPart; if (mine) { ownParts.set(spec.nodeId, mine); delete node.styles?.ownPart; } const control = controlOf.get(spec.nodeId); if (control) asShown(node, control, frameRectOf(spec).x, spec.placeholder === true); const run = runOf.get(spec.nodeId), own = node.styles?.parts?.[0]; const box = boxOf.get(spec.nodeId); if (box) asInlineBox(node, box, frameRectOf(spec)); else if (run?.letter && spec.type !== "TEXT") asLetterBox(node, run.letter, frameRectOf(spec)); else if (run && own) { const parts = partsOf(run, own); if (node.styles && !run.marker) Object.assign(node.styles, spacingOf(run, own)); runParts.push({ node, run, parts, frame: frameRectOf(spec) }); } if (node.styles) nameEdges(node.styles, found); nodes.set(spec.nodeId, node); });
    }

    // (a frame with the room beside its text's one line as its padding, which is an inline element's on the page: where the words are is compared)
    for (const { nodeId, ends } of o.tags?.list ?? []) {
      const pad = ends ? nodes.get(nodeId)?.styles?.padding : undefined;
      if (ends && Array.isArray(pad) && typeof pad[1] === "number" && typeof pad[3] === "number") { pad[1] = Math.round((pad[1] + ends[1]) * 100) / 100; pad[3] = Math.round((pad[3] + ends[0]) * 100) / 100; }
    }
    if (!o.tags) await readLines(page, matches.flatMap(({ spec, m }) => (isMatch(m) ? [{ spec, path: m.path, styles: nodes.get(spec.nodeId)?.styles, frame: frameRectOf(spec) }] : [])));

    // (a text whose words are of several heights starts where the walk says)
    const tops = mixedTops(walked?.root ?? null), drawnTexts = textsByPath(walked?.root ?? null);
    for (const { spec, m } of matches) {
      const tb = nodes.get(spec.nodeId)?.styles?.textBox, y = isMatch(m) && !runOf.has(spec.nodeId) ? tops.get(m.path) : undefined;
      if (tb && y !== undefined && spec.type === "TEXT") tb.y = Math.round((y - frameRectOf(spec).y) * 100) / 100;
      const node = nodes.get(spec.nodeId), whole = node && isMatch(m) && spec.type === "TEXT" && !runOf.has(spec.nodeId) && !controlOf.has(spec.nodeId) ? drawnTexts.get(m.path) : undefined;
      if (node && whole && isMatch(m)) asDrawnText(node, whole, m.path, frameRectOf(spec), ownParts.get(spec.nodeId));
    }
    // (--tags: the shadows and gradients of each layer's element, by the same reading as the capture's)
    if (walked && o.tags?.paints) {
      const elements = elsByPath(walked.root), tagged = new Map((o.tags?.list ?? []).map((t) => [t.nodeId, t])), own = new Set((o.tags?.list ?? []).map((t) => t.nodeId));
      for (const { spec, m } of matches) {
        const node = nodes.get(spec.nodeId);
        if (!node?.styles || !isMatch(m)) continue;
        if (spec.type === "TEXT") putShade(node.styles, runOf.get(spec.nodeId), elements.get(m.path));
        else if (own.has(spec.nodeId) && !boxOf.has(spec.nodeId) && !runOf.has(spec.nodeId)) putPaints(node, walked, m.path, elements.get(m.path), { shot: tagged.get(spec.nodeId)?.shot === true, fit: tagged.get(spec.nodeId)?.fit === true });
      }
    }
    // the runs of text, as the page draws each (the letters at its edges in the fonts the page asks for)
    const edges = runParts.map((r) => edgeLetters(r.run, r.parts)), bearings = edges.length ? await page.evaluate(sideBearings, edges.flatMap((e) => e ?? [])) : [];
    let letter = 0;
    runParts.forEach((r, i) => { const a = edges[i] ? bearings[letter++] : undefined, z = edges[i] ? bearings[letter++] : undefined; asRun(r.node, r.run, r.parts, a && z ? { start: a.start, end: z.end } : undefined, r.frame); });

    // how see-through each measured layer is made by what is around it, and the layers without a row themselves (one element each)
    const wrapperItems: FadeItem[] = bare.flatMap((w) => {
      const hits = collected.tagged.filter((c) => c.dt === w.nodeId && c.flags.box && c.flags.visible && !c.flags.inClosedDialog);
      const p = hits.length ? (hits.length === 1 ? hits[0]?.path : undefined) : frames.get(w.nodeId)?.path;
      return p === undefined ? [] : [{ nodeId: w.nodeId, path: p }];
    });
    // (a captured text's letters have the opacity of the elements inside it in their colour, which is compared)
    const fadeItem = (spec: VerifySpec, m: Match): FadeItem => ({ nodeId: spec.nodeId, path: m.path, ...(spec.type === "TEXT" && spec.placeholder !== true && !o.tags ? { inner: true as const } : {}), ...(m.sharesWith !== undefined ? { sharesWith: m.sharesWith } : {}) });
    const matched = matches.flatMap(({ spec, m }) => (isMatch(m) ? [{ spec, m }] : []));
    // (a text written into another layer's element comes after that layer: the element is the layer's)
    const marks = [...matched.filter(({ m }) => m.sharesWith === undefined).map(({ m }) => ({ nodeId: m.nodeId, path: m.path })), ...wrapperItems];
    // (in a hover/focus state a layer without a row that paints nothing is read again, with what is around it: its opacity at rest is not the state's)
    const paints = new Set(bare.filter((w) => w.paints).map((w) => w.nodeId)), stateMarks = marks.filter((x) => paints.has(x.nodeId) || !wrapperItems.some((w) => w.nodeId === x.nodeId));
    const fadesOf = (items: FadeItem[], around = marks): Promise<Array<FadesRead | null>> => (items.length ? page.evaluate(readFades, { items, marks: around, ...(o.tags ? { mapped: o.tags.list } : {}) }) : Promise.resolve([]));
    const fadesRead = await fadesOf([...matched.map(({ spec, m }) => fadeItem(spec, m)), ...wrapperItems]);
    matched.forEach(({ spec }, i) => { const st = nodes.get(spec.nodeId)?.styles, f = fadesRead[i]; if (st && f) st.fades = f.fades; });
    const wrappers: MeasuredWrapper[] = wrapperItems.flatMap((w, i) => { const f = fadesRead[matched.length + i]; return f ? [{ nodeId: w.nodeId, path: w.path, ...f }] : []; });

    const stateNotes = new Set<string>();
    // a minimal hover / focus for specs drawn in that state (pressed stays with the agent)
    for (const { spec, m } of matches) {
      const node = nodes.get(spec.nodeId);
      const state = spec.drawnState;
      if (!node || !isMatch(m) || (state !== "hover" && state !== "focus")) continue;
      // (the browser still matches :hover to a mouse moved over a touch page: measured, it would be a state no finger reaches)
      if (state === "hover" && o.emulate.mobile) { node.note = `${node.note ? `${node.note}; ` : ""}hover state not measured: a touch device has no hover`; continue; }
      const own = m.hoverVia ?? hoverTarget(m.cand, pool.byTag) ?? m.path;
      let focusPath: string | null = null;
      try {
        if (state === "hover") {
          await page.mouse.move(0, 0);
          const via = await hoverDrawnState(page, spec, m, own, pool.byTag);
          if (via.note !== null) node.note = node.note ? `${node.note}; ${via.note}` : via.note;
          // never measured where another element is on top: that is not this element's hover
          if (via.hovered === null) continue;
          if (via.hovered !== m.path) node.hoverVia = via.hovered;
          if (via.rawPointer) node.hoverBy = "raw-pointer";
        } else {
          // focus lands inside the OWNER of the drawn state (as hover: ownerHover — :focus-within, a label beside its
          // field's <input>), else on the element or its closest focusable ancestor — or nowhere (then no state is written)
          const oh = ownerHover(spec, m, pool.byTag);
          if (oh.kind === "owner") for (const c of [oh, ...oh.next]) if ((focusPath = await page.evaluate(focusableWithin, c.path)) !== null) break;
          // a label written into its owner's own element (it shares it): ownerHover says none, the owner is that element
          if (oh.kind === "none" && spec.drawnStateFrom !== undefined && spec.drawnStateFrom !== spec.nodeId) focusPath = await page.evaluate(focusableWithin, m.path);
          focusPath ??= await page.evaluate(focusablePath, m.path);
          if (focusPath === null) { node.note = "focus state not measured: the element is not focusable (nor is any ancestor)"; continue; }
          // keyboard first (programmatic focus, then Shift+Tab, Tab) so :focus-visible applies as for a user;
          // programmatic focus() alone when the Tab order does not come back to it
          await byPath(page, focusPath).first().focus({ timeout: 2000 });
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("Tab");
          let info = await page.evaluate(focusInfo, focusPath);
          node.focusVia = "keyboard";
          if (!info.focused) {
            await byPath(page, focusPath).first().focus({ timeout: 2000 });
            info = await page.evaluate(focusInfo, focusPath);
            node.focusVia = "programmatic";
            stateNotes.add("a focus state was measured after a programmatic focus(), which Chromium may not match to :focus-visible");
          }
          if (!info.focused) { delete node.focusVia; node.note = "focus state not measured: the element would not take focus"; continue; }
        }
        await raf2(page);
        const [r] = await page.evaluate(measureElements, measureIn(spec, [item(spec, m)]));
        if (r) {
          // nulls stay (with their reasons): a value the probe could not read in the state is not the resting one
          const shaped = shapeNode(spec, m, r, STYLE_KEYS);
          if (shaped.styles) nameEdges(shaped.styles, found);
          const [f] = await fadesOf([fadeItem(spec, m)], stateMarks);
          if (shaped.styles && f) shaped.styles.fades = f.fades;
          if (shaped.styles && !o.tags && spec.type === "TEXT") {
            // (a font only this state asks for starts to load now)
            await Promise.race([page.evaluate("document.fonts.ready.then(() => true)"), sleep(APPEAR_MS, undefined, { ref: false })]);
            await readFontsDrawn(page, [{ spec, path: m.path, styles: shaped.styles }]);
            await readLines(page, [{ spec, path: m.path, styles: shaped.styles, frame: frameRectOf(spec) }], true);
          }
          node.states = { [state]: { styles: shaped.styles || {}, ...(shaped.unmeasured ? { unmeasured: shaped.unmeasured } : {}) } };
        }
      } catch (e) {
        if (errorKind(e, page) !== "other") throw e;
        node.note = `${state} state not measured: ${firstLine(e)}`;
      } finally {
        if (state === "hover") await page.mouse.move(0, 0).catch(() => undefined);
        else if (focusPath !== null) await byPath(page, focusPath).first().blur({ timeout: 2000 }).catch(() => undefined);
      }
    }
    if (matches.some(({ spec }) => spec.drawnState === "hover")) await raf2(page);
    // a capture check (--tags): a text is measured by the family Chromium drew it with, as the capture wrote it (a CSS
    // family the browser lacks is drawn with another: the page shows that one, and so does the written screen)
    if (o.tags) {
      const texts = matches.flatMap(({ spec, m }) => {
        const node = nodes.get(spec.nodeId);
        return spec.type === "TEXT" && isMatch(m) && node && node.styles && typeof node.styles.fontFamily === "string" ? [{ node, path: m.path }] : [];
      });
      // each part of a text by the font its own characters are drawn in, as the capture wrote it; a text's is its first part's
      const partsOf = texts.flatMap((t) => t.node.styles?.parts ?? []), own = await ownFamilies(page.context(), page, new Map(partsOf.flatMap((p) => (p.path !== undefined ? [[p.path, { paths: [p.path], words: true }] as const] : []))));
      // (an element all of whose characters are a first letter has none of its own to ask: then the element's, as the capture)
      const around = await renderedFamilies(page.context(), page, [...new Set(partsOf.flatMap((p) => (p.path !== undefined && !own.has(p.path) ? [p.path] : [])))]);
      const drawn = await renderedFamilies(page.context(), page, [...new Set(texts.filter((t) => !t.node.styles?.parts).map((t) => t.path))]);
      // (a list marker whose item has no words in the item's own font, or one in a font of its own: the marker's font, as the capture)
      const markerParts = new Set<unknown>(runParts.flatMap((r) => (r.run.marker ? r.parts : [])));
      const markers = await markerFamilies(page.context(), page, partsOf.flatMap((p) => (markerParts.has(p) && p.path !== undefined && !own.has(p.path) && !around.has(p.path) ? [p.path] : [])));
      // The platform's pick for a generic family that Figma does not offer (Courier for `monospace` on a Mac) is in the file as
      // its stand-in, in a weight that one has: the capture wrote it so, and counted it as approximated (genericPick).
      const controls = [...controlOf.values()].flatMap((c) => (c.drawnWith !== undefined ? [c.drawnWith] : []));
      const faces = [...own.values(), ...around.values(), ...drawn.values(), ...markers.values()].map((d) => d.family).concat(controls).some((f) => standInOf(f) !== null) ? await ownFaces(page) : new Set<string>();
      const pairs = new Set<string>();
      const standIn = (d: Rendered, stack: string): string | null => { const pick = genericPick(d, stack, faces); if (pick && "standIn" in pick) pairs.add(`${pick.standIn} for ${pick.drawn}`); return pick && "standIn" in pick ? pick.standIn : null; };
      let stoodIn = 0;
      const inStandIn = new Set<unknown>();
      for (const p of partsOf) {
        const d = p.path !== undefined ? own.get(p.path) ?? around.get(p.path) ?? (markerParts.has(p) ? markers.get(p.path) : undefined) : undefined, face = d && faceStyle(d.face);
        if (!d || !face) continue;
        const as = standIn(d, p.family ?? ""), weight = (w: number): number => (as === null ? w : standInWeight(w));
        Object.assign(p, { family: as ?? d.family, ...(p.ruled ? (as !== null && p.weight !== undefined ? { weight: weight(p.weight) } : {}) : { weight: weight(drawnWeight(face.weight, p.weight ?? 400)), italic: p.italic === true || face.italic }) });
        if (as !== null) { stoodIn++; inStandIn.add(p); }
      }
      let swapped = 0;
      for (const t of texts) {
        const first = t.node.styles?.parts?.[0];
        if (first && t.node.styles) {
          if (normFamily(first.family) !== normFamily(t.node.styles.fontFamily)) { t.node.styles.fontFamily = first.family ?? null; swapped++; }
          if (first.weight !== undefined) t.node.styles.fontWeight = first.weight;
          if (inStandIn.has(first)) inStandIn.add(t);
          continue;
        }
        // (a control's words are in the browser's own tree, which the element's fonts do not tell of; a placeholder's and a group's label ask for their own family)
        const control = controlOf.get(t.node.nodeId), d = control?.drawnWith !== undefined ? { family: control.drawnWith, face: "" } : drawn.get(t.path);
        if (!d || !t.node.styles) continue;
        const as = standIn(d, control?.placeholder?.fontFamily ?? control?.label?.fontFamily ?? String(t.node.styles.fontFamily ?? ""));
        if (as !== null) { stoodIn++; inStandIn.add(t); if (typeof t.node.styles.fontWeight === "number") t.node.styles.fontWeight = standInWeight(t.node.styles.fontWeight); }
        if (normFamily(as ?? d.family) !== normFamily(t.node.styles.fontFamily)) { t.node.styles.fontFamily = as ?? d.family; swapped++; }
      }
      // …with the line height the browser drew, where the page leaves that to the font: the stand-in's own is another
      const unset = texts.filter((t) => inStandIn.has(t) && t.node.styles && t.node.styles.lineHeight === null && t.node.unmeasured?.lineHeight !== undefined);
      const highs = unset.length ? await page.evaluate(normalLines, unset.map((t) => ({ path: t.path, hint: controlOf.get(t.node.nodeId)?.placeholder !== undefined }))).catch(() => []) : [];
      unset.forEach((t, i) => { const high = highs[i]; if (typeof high !== "number" || !t.node.styles || !t.node.unmeasured) return; t.node.styles.lineHeight = Math.round(high * 100) / 100; delete t.node.unmeasured.lineHeight; if (!Object.keys(t.node.unmeasured).length) delete t.node.unmeasured; });
      if (stoodIn) stateNotes.add(`--tags: ${stoodIn} text(s) ask for a generic font family only and are drawn in a font Figma does not offer: compared as the stand-in the capture wrote them in (${[...pairs].join(", ")}: the same letter widths, lighter strokes), which the capture counts as approximated — its look is not compared`);
      if (swapped) stateNotes.add(`--tags: ${swapped} text(s) measured by the font Chromium drew them with (CSS.getPlatformFontsForNode), not the CSS family it lacks — as the capture wrote them`);
    }
    // the stack may name the design's font first and the text still be drawn with the next one (its file did not load)
    else await readFontsDrawn(page, matches.flatMap(({ spec, m }) => { const st = nodes.get(spec.nodeId)?.styles; return st && isMatch(m) ? [{ spec, path: m.path, styles: st }] : []; }));
    // Each <img> by the bytes the browser painted (its own response), never a second request for its URL.
    await identifyAssets(nodes.values(), (url) => paintedBytes(page, url));

    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    // the page's sideways overflow at this viewport — before the token check, so a reload re-runs it too
    const { compatMode, ...overflow } = await page.evaluate(readPageOverflow, null);
    const pageOverflow: PageOverflow = { ...overflow, ...(o.emulate.mobile ? { viewport: await page.evaluate(layoutViewport) } : {}), compatMode };
    // (before the check below: read off the page that was measured, never off one it went to since)
    const hidden = await page.evaluate(hiddenValues);
    const tokenNow = await docToken(page);
    if (tokenNow !== token || (token === "" && log.docLoads !== navsAtReach)) throw new NavigatedError("the page loaded a new document during measurement");
    if (compatMode !== "CSS1Compat") stateNotes.add(`the page renders in quirks mode (document.compatMode ${compatMode}: no <!doctype html>) — ` +
      `its layout and page overflow measure differently from a standards-mode build`);

    const components: MeasuredComponent[] = [];
    for (const i of exp.instances || []) {
      if (hiddenIds.has(i.nodeId)) continue;
      // (an instance at opacity 0 or in a collapsed box is not there for anybody — as its own spec is judged)
      const own = specs.find((s) => s.nodeId === i.nodeId);
      if ((pool.byTag.get(i.nodeId) || []).some((c) => c.flags.box && c.flags.visible && (own === undefined || c.flags.inClosedDialog || shows(c, own)))) components.push({ nodeId: i.nodeId, ...(i.setName !== undefined ? { setName: i.setName } : {}) });
    }
    const controls: MeasuredControl[] = [...shown.values()].map((c) => ({ nodeId: c.nodeId, tag: c.tag, shows: c.shows, ...(c.why !== undefined ? { why: c.why } : {}), ...(c.picture ? { picture: true as const } : {}), ...(c.arrow ? { arrow: true as const } : {}), texts: textsIn.get(c.nodeId) ?? [] }));
    const notes = [settleNote, ...[...frames.values()].map((f) => f?.note ?? null), ...stateNotes].filter((n): n is string => typeof n === "string");
    return {
      nodes: specs.map((s) => nodes.get(s.nodeId)).filter((n): n is MeasuredNode => n !== undefined),
      hidden,
      ...(controls.length ? { controls } : {}),
      ...(walked ? { walk: walkCount(walked) } : {}),
      notMeasured: matches.flatMap(({ m }) => (isMatch(m) ? [] : [{ nodeId: m.nodeId, why: m.why }])),
      frames: [...frames.values()].filter((f): f is ResolvedFrame => f !== null),
      components,
      wrappers,
      png,
      notes,
      tagsNotInExpectation: foreignTags(domTagged, expectedIds, new Set(frameIn.map((f) => f.nodeId))),
      page: pageOverflow,
      url: reachedUrl,
      // the page's own tags: the behaviour units read the page's attributes (the page map's pairs are this pass's only)
      visibleTags: [...new Set(domTagged.flatMap((c) => (c.dt !== null && c.flags.box && c.flags.visible && !c.flags.inClosedDialog ? [c.dt] : [])))],
    };
  } catch (e) {
    if (e instanceof NavigatedError || e instanceof UnreachableError || e instanceof BrowserGoneError || e instanceof StepError) throw e;
    if (errorKind(e, page) === "gone") throw gone(e);
    if (errorKind(e) === "navigated") throw new NavigatedError(firstLine(e));
    throw e;
  }
}

/** Where each text's lines start on the page (probe-lines.ts), as its styles' textLines, its wordSpacing and wordGaps, its styledParts and what of it is unseen (`state`: null when nothing is, so that the resting one is not taken for it); its `text` with the line breaks its blocks make. */
async function readLines(page: Page, items: ReadonlyArray<{ spec: VerifySpec; path: string; styles: MeasuredStyles | undefined; frame: Rect }>, state = false): Promise<void> {
  const frames = new Map<Rect, Array<{ item: LinesItem; styles: MeasuredStyles }>>();
  for (const { spec, path: p, styles, frame } of items) {
    const words = spec.text ?? spec.placeholderText;
    if (styles && words !== undefined) frames.set(frame, [...(frames.get(frame) ?? []), { item: { path: p, words, ...(spec.align !== undefined && styles.textBox ? { align: spec.align } : {}), ...(spec.lineIndents ? { indents: spec.lineIndents } : {}), ...(spec.placeholder === true ? { hint: true as const } : {}), ...(spec.lineRoom !== undefined ? { room: spec.lineRoom } : {}), ...(spec.wideUnknown ? { odd: true as const } : {}), ...(spec.truncates ? { cut: true as const } : {}), ...(spec.runs ? { runs: true as const } : {}), ...(spec.runs?.some((r) => r.lineHeight !== undefined) || (spec.lineHeight !== undefined && new Set(spec.runs?.map((r) => r.size)).size > 1) ? { heights: true as const } : {}), ...(spec.clipped ? { clipped: spec.clipped } : {}), ...(spec.lineHigh ? (spec.lineHigh.includes(null) ? { auto: true as const } : {}) : spec.lineHeight === undefined ? { auto: true as const } : {}) }, styles }]);
  }
  for (const [frame, list] of frames) {
    const read = await page.evaluate(measureTextLines, { items: list.map((l) => l.item), frame: { x: frame.x, y: frame.y } });
    for (const [i, l] of list.entries()) { const r = read[i]; if (r?.lines) l.styles.textLines = r.lines; if (r?.text !== undefined) l.styles.text = r.text; if (r?.wordSpacing) l.styles.wordSpacing = r.wordSpacing; if (r?.gaps) l.styles.wordGaps = r.gaps; if (r?.styled) l.styles.styledParts = r.styled; if (r?.rows) l.styles.styledRows = r.rows; if (r?.raised) l.styles.raisedParts = r.raised; else if (state) delete l.styles.raisedParts; if (r?.unseen || state) l.styles.unseen = r?.unseen ?? null; }
  }
}

/** Say on each text's styles (fontDrawn; partFonts for its parts in other families) when it is not drawn with the design's font although its CSS names
 *  that first — null when it is, so a state's own reading replaces the resting one. */
async function readFontsDrawn(page: Page, items: ReadonlyArray<{ spec: VerifySpec; path: string; styles: MeasuredStyles }>): Promise<void> {
  const texts = items.flatMap(({ spec, path: p, styles }) => {
    if (spec.type !== "TEXT") return [];
    const main = spec.fontFamily !== undefined && typeof styles.fontFamily === "string" && normFamily(styles.fontFamily) === normFamily(spec.fontFamily) ? spec.fontFamily : undefined;
    const later = [...new Map((spec.runs ?? []).flatMap((r) => (r.family !== undefined && normFamily(r.family) !== normFamily(spec.fontFamily) ? [[normFamily(r.family), r.family] as const] : []))).values()];
    return main !== undefined || later.length ? [{ spec, main, later, path: p, styles }] : [];
  });
  if (!texts.length) return;
  const drawn = await platformFonts(page.context(), page, [...new Set(texts.map((t) => t.path))]);
  const { faces, runs } = await page.evaluate(declaredFonts, texts.map((t) => t.path));
  // a text in several pieces: each is judged by the fonts of its own letters (the element's are those of all its pieces together, so that a web
  // font in one would hide another font in the next, and a font named would be another piece's); one that has none to read, by the element's
  // …and so is a text in one piece that the system's own cut of its font draws beside another font: that one may draw its letters, or only its `::before`
  const asked = new Set(texts.flatMap((t, i) => { const r = runs[i] ?? []; return r.length > 1 || [t.main, ...t.later].some((f) => f !== undefined && besideSystemCut(f, drawn.get(t.path) ?? [])) ? r.map((x) => x.path) : []; }));
  const pieces = await ownFonts(page.context(), page, [...asked]);
  // each piece asks for its own weight and slant (an <i> in an upright text); a piece in another family is not this font of the design's
  const read = texts.map((t, i) => (t.main === undefined ? t.later : [t.main, ...t.later]).map((family) => {
    const own = (runs[i] ?? []).filter((r) => normFamily(r.family) === normFamily(family)), found = own.flatMap((r) => { const piece = pieces.get(r.path); return fontNotDrawn(family, faces, piece ?? drawn.get(t.path) ?? [], r.text, normWeight(r.weight), r.style, piece === undefined && asked.has(r.path)) ?? []; });
    return { family, text: own.map((r) => r.text).join(" "), by: found.find((d) => d.why === "failed") ?? found.find((d) => !d.fine) ?? found[0] ?? null };
  }));
  const missing = [...new Set(read.flat().flatMap((f) => (f.by?.why === "missing" && !f.by.fine ? [f.family] : [])))], here = new Set(missing.length ? await page.evaluate(installedFonts, missing) : []);
  const signed: Array<{ spec: VerifySpec; path: string; styles: MeasuredStyles; stack: string; families: string[] }> = [];
  for (const [i, t] of texts.entries()) {
    const judged = (read[i] ?? []).map((f) => ({ want: f.family, drawn: f.by?.why === "missing" && !f.by.fine && here.has(f.family) ? onMachine(f.by, f.text) : f.by }));
    if (t.later.length) t.styles.partFonts = judged.slice(t.main === undefined ? 0 : 1).flatMap((f) => (f.drawn ? [{ want: f.want, drawn: f.drawn }] : []));
    if (t.main === undefined) continue;
    const by = judged[0]?.drawn ?? null;
    t.styles.fontDrawn = by;
    t.styles.otherFont = null;
    const families = by ? [] : signFonts(t.main, drawn.get(t.path) ?? [], (runs[i] ?? []).map((r) => r.text).join(" "));
    if (families.length && t.styles.textBox) signed.push({ spec: t.spec, path: t.path, styles: t.styles, stack: String(t.styles.fontFamily), families });
  }
  for (const [i, by] of (await signsOf(page, signed)).entries()) { const t = signed[i]; if (t) t.styles.otherFont = by; }
}

/** hover for a drawn hover state. A spec whose state is its owner's (drawnStateFrom — a control in a row drawn
 *  hovered) hovers the OWNER's tagged element at a free point (outside the control, not over another control — freeHoverPoint),
 *  so the row's :hover is on and the control's own is not; no free point, or no tagged owner → the element itself
 *  (`own`), with a note. When Playwright's hover of the element gives up (it waits for the element to take the
 *  pointer: an overlay over its centre defeats it), the raw pointer moves to a point where elementFromPoint is the
 *  element or inside it (rawHoverPoint; `rawPointer`, a note names that point); none → `hovered` null, the note names
 *  what covers it. Returns the path hovered. */
async function hoverDrawnState(page: Page, spec: VerifySpec, m: Match, own: string, byTag: Map<string, Candidate[]>): Promise<{ hovered: string | null; rawPointer: boolean; note: string | null }> {
  const oh = ownerHover(spec, m, byTag);
  let note: string | null = null;
  if (oh.kind === "untagged") note = `hovered the element itself: its drawn-hovered container ${oh.owner} has no visible tagged element (tag it with data-dt-node="${oh.owner}")`;
  if (oh.kind === "owner") {
    // the owner's element first, then the other tagged candidates below it — a same-box wrapper has no free point
    const tried: string[] = [];
    let covered: string | null = null;
    for (const c of [{ id: oh.id, path: oh.path }, ...oh.next]) {
      const loc = byPath(page, c.path).first();
      await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => undefined);
      const position = await page.evaluate(freeHoverPoint, { owner: c.path, avoid: m.path });
      tried.push(c.id);
      if (position === null) continue;
      // a covered point is retried until the timeout — elementFromPoint said it is free, so a short one
      try { await loc.hover({ position, timeout: 1000 }); return { hovered: c.path, rawPointer: false, note: null }; } catch (e) {
        if (errorKind(e, page) !== "other") throw e;
        covered ??= `the free point on ${c.id} was covered (${firstLine(e)})`;
        await page.mouse.move(0, 0);
      }
    }
    const on = `its drawn-hovered container ${tried[0]}${tried.length > 1 ? ` (nor on ${tried.slice(1).join(", ")})` : ""}`;
    note = covered !== null ? `hovered the element itself: no usable free point on ${on} — ${covered}` : `hovered the element itself: no free point on ${on}`;
  }
  const withNote = (n: string): string => (note !== null ? `${note}; ${n}` : n);
  let refused: string;
  try { await byPath(page, own).first().hover({ timeout: 2000 }); return { hovered: own, rawPointer: false, note }; } catch (e) {
    if (errorKind(e, page) !== "other") throw e;
    refused = firstLine(e);
  }
  await page.mouse.move(0, 0);
  const at = await page.evaluate(rawHoverPoint, { path: own, at: null });
  if (at === null) throw new Error("the element is gone");
  if ("covered" in at) return { hovered: null, rawPointer: false, note: withNote(`hover state not measured: ${at.covered === null ? "no point of the element is in the viewport" : `covered by ${at.covered}`}`) };
  await page.mouse.move(at.x, at.y);
  await raf2(page);
  // the hover itself may have put something on top (a tooltip): checked again where the pointer is
  const still = await page.evaluate(rawHoverPoint, { path: own, at: { x: at.x, y: at.y } });
  if (still === null) throw new Error("the element is gone");
  if ("covered" in still) return { hovered: null, rawPointer: false, note: withNote(`hover state not measured: covered by ${still.covered ?? "nothing"} once hovered`) };
  return { hovered: own, rawPointer: true, note: withNote(`hovered with the raw pointer at (${at.x}, ${at.y}), where elementFromPoint is ${still.hit} (Playwright's hover: ${refused})`) };
}

/** The element to hover for a drawn hover state: the matched one, or — when it has no size at rest (hover-only
 *  content) — its nearest visible tagged ancestor. */
function hoverTarget(c: Candidate | null, byTag: Map<string, Candidate[]>): string | null {
  if (!c || (c.flags.visible && !c.flags.zeroSize)) return null;
  for (const a of c.taggedAncestors) {
    const hit = (byTag.get(a) || []).find((x) => x.flags.box && x.flags.visible && !x.flags.zeroSize);
    if (hit) return hit.path;
  }
  return null;
}

export type ProbeRun =
  | { kind: "ok"; result: PassResult; navigation: ProbeNavigation; consoleErrors: string[]; build: ServedBuild }
  | { kind: "navigation"; why: string; navigation: ProbeNavigation }
  /** H-a: a reload lost what a click step built in place, on the first pass and again on the re-run */
  | { kind: "step-state"; why: string; navigation: ProbeNavigation }
  | { kind: "browser-gone"; why: string; navigation: ProbeNavigation }
  | { kind: "steps"; why: string; navigation: ProbeNavigation };

/** Build identity: one same-origin response body being read. */
interface BodyRead { path: string; state: "pending" | "hashed" | "no body" | "cut short" | "failed"; done: Promise<unknown> }
/** how long the end of a pass waits for its response bodies (each normally lands within milliseconds). */
export const BODY_WAIT_MS = 2_000;
/** A 3xx response has no body to read; any other response whose body rejects was cut short. */
const isRedirect = (status: number): boolean => status >= 300 && status < 400;
/** Wait ≤ BODY_WAIT_MS for this pass's bodies; a note naming the paths left out of assetsSha256 (unread or failed, and
 *  not hashed from another response of the same path), or null. */
async function bodiesRead(reads: readonly BodyRead[], served: ReadonlyMap<string, string>): Promise<{ note: string; unhashed: number } | null> {
  await Promise.race([Promise.allSettled(reads.map((r) => r.done)), sleep(BODY_WAIT_MS, undefined, { ref: false })]);
  const missed = new Map<string, string>();
  for (const r of reads) {
    if (served.has(r.path) || r.state === "hashed" || r.state === "no body") continue;
    missed.set(r.path, r.state === "failed" ? "the request failed"
      : r.state === "cut short" ? "a load cut short by another navigation"
      : `not received within ${BODY_WAIT_MS / 1000} s — a load cut short by another navigation`);
  }
  if (!missed.size) return null;
  const list = [...missed].slice(0, 5).map(([p, why]) => `${p} (${why})`).join(", ");
  return { note: `build identity: ${missed.size} same-origin response body(ies) not hashed — ${list}${missed.size > 5 ? ", …" : ""}; measured.build.assetsSha256 leaves them out (build.unhashed)`,
    unhashed: missed.size };
}

/** Measure with one automatic full re-run after a reload; a second one is exit 4. */
export async function runProbe(browser: Browser, o: ProbeOptions): Promise<ProbeRun> {
  const context = await browser.newContext(contextOptions(o.viewport, 1, o.emulate));
  const page = await context.newPage();
  // every Playwright action waits at most --timeout (the default is 30 s, but only for some calls)
  page.setDefaultTimeout(o.timeout);
  await page.addInitScript({ content: INIT_SCRIPT });
  // same-origin responses of the current pass (a re-run starts a new generation)
  let origin = "";
  try { origin = new URL(o.url).origin; } catch { /* goto reports the bad url */ }
  const served = new Map<string, string>();
  // the bodies of THIS pass only (a re-run starts a new list). The body of a response whose headers arrived but whose
  // load another navigation cut short (the re-run's goto aborting a slow reload) either never settles, with no
  // requestfailed/finished for it either (Playwright <= 1.64), or rejects at once — "navigated away from" (1.65+). So the
  // wait for them is bounded (BODY_WAIT_MS), a rejected non-redirect body counts as cut short, and what is left unread
  // is named in a note instead of hanging the run until --max-time or passing silently.
  let bodies: BodyRead[] = [];
  let gen = 0, viteClient = false;
  page.on("response", (res) => {
    if (!BUILD_TYPES.has(res.request().resourceType())) return;
    let u: URL;
    try { u = new URL(res.url()); } catch { return; }
    if (u.origin !== origin) return;
    if (u.pathname === "/@vite/client") viteClient = true;
    const g = gen;
    const read: BodyRead = { path: u.pathname, state: "pending", done: Promise.resolve() };
    const body = res.body().then((b) => { if (g === gen) served.set(u.pathname, sha256Hex(b)); read.state = "hashed"; }, () => { read.state = isRedirect(res.status()) ? "no body" : "cut short"; }); // a redirect has no body
    // a request that failed (aborted, refused) says so here — its body is never waited for
    const failed = res.finished().then((err) => { if (!err) return body; read.state = "failed"; return undefined; }, () => { read.state = "failed"; });
    read.done = Promise.race([body, failed]);
    bodies.push(read);
  });
  const log = attachNavLog(page);
  const painted = watchImages(page);
  const consoleErrors: string[] = [];
  page.on("console", (msg) => { if (msg.type() === "error" && consoleErrors.length < 20) consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => { if (consoleErrors.length < 20) consoleErrors.push(err.message); });
  const nav = (reruns: number): ProbeNavigation => ({ events: log.events, afterInitialLoad: Math.max(0, log.navs - log.gotos), reruns });
  let reruns = 0;
  try {
    for (;;) {
      try {
        // a re-run reads only its own navigation's images: an earlier one's response may be another build's bytes
        gen++; served.clear(); painted.clear(); viteClient = false; bodies = [];
        const result = await pass(page, log, o);
        const unread = await bodiesRead(bodies, served);
        if (unread !== null) result.notes.push(unread.note);
        // the re-run reloads in the SAME context — session/local storage set by the first pass stays
        if (reruns && o.steps && o.steps.length) result.notes.push("the re-run replayed the steps in the same browser context (session and local storage from the first pass kept)");
        return { kind: "ok", result, navigation: nav(reruns), consoleErrors, build: buildFrom(o.url, served, viteClient, unread !== null ? unread.unhashed : 0) };
      } catch (e) {
        if (e instanceof BrowserGoneError) return { kind: "browser-gone", why: e.message, navigation: nav(reruns) };
        if (e instanceof KeptNavigatingError) return { kind: "navigation", why: e.message, navigation: nav(reruns) };
        if (e instanceof StepError) return { kind: "steps", why: e.message, navigation: nav(reruns) };
        if (!(e instanceof NavigatedError)) throw e;
        if (reruns >= 1) {
          if (e instanceof StepStateLostError) return { kind: "step-state", why: e.message, navigation: nav(reruns) };
          return { kind: "navigation", why: `the page reloaded during measurement twice (${e.message})`, navigation: nav(reruns) };
        }
        reruns++;
      }
    }
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** What the probe keeps of a drive: its evidence, or — when the browser stopped answering — none, a note, and
 *  wedged (no visual capture or behaviour; the browser is killed at once). */
export function driveOutcome(r: DriveResult): { driven: InteractionEvidence[] | null; driveNote: string | null; wedged: boolean } {
  if (r.wedged) return { driven: null, driveNote: "driving the interactions did not finish within its budget (the browser stopped answering) — none recorded", wedged: true };
  return { driven: r.evidence, driveNote: null, wedged: false };
}

/** The probe's one-line behaviour summary (stderr) — never the verdict. */
export function behaviourLine(b: MeasuredBehaviour): string {
  if (!b.ran) return `behaviour not run (${b.why})`;
  const n = (st: string): number => b.checks.filter((c) => c.status === st).length;
  return `behaviour (not the fidelity verdict) ${n("fail")} fail · ${n("warn")} warn · ${n("pass")} pass · ${n("not-run")} not run${n("unsupported") ? ` · ${n("unsupported")} unsupported` : ""}` +
    ` · axe ${b.axe.ran ? `axe-core ${b.axe.version}` : `not run (${b.axe.why})`} · ${Math.round(b.elapsedMs / 1000)}s of ${Math.round(b.budgetMs / 1000)}s${b.cut ? " — CUT by the time budget" : ""}` +
    (b.artifacts.length ? ` · ${b.artifacts.join(", ")}` : "");
}

// ---------------------------------------------------------------- CLI
/** The test-only switch that lets --behaviour off through: a run without the behaviour checks is no verification. */
export const BEHAVIOUR_OFF_ENV = "DESIGNTWIN_TEST_BEHAVIOUR_OFF";
/** What only a caller of main() in code can hand a run: the probe's own tests (test/probe-plan-ahead.ts). The script run
 *  as a command takes none of it: no flag and no environment variable sets it.
 *  planAheadMs is the test clock of the browser phases' time plan (probe-session.ts): with it N, the drive, the visual
 *  capture and the behaviour checks take their share of --max-time as if N ms more of it were already spent. The run's own
 *  clock (the --max-time watchdog) is not moved. So a test of a share that has run out says how much is left, whatever
 *  time the machine took to launch and measure; the measured file's notes say the clock was on (PLAN_AHEAD_NOTE). */
export interface ProbeTestSeam { planAheadMs?: number }
/** How the measured file's note of a run under the test clock starts. */
export const PLAN_AHEAD_NOTE = "test plan clock";
const USAGE =
  "usage:\n" +
  `  ${scriptCmd("verify-probe")} --expected design/verify/<Layer>__<id>.expected.json --url <url> [--out design/verify]\n` +
  "      [--ready <selector> | none] [--viewport WxH] [--project <dir>] [--position] [--timeout <ms>] [--run <id>] [--max-time <ms>]\n" +
  "      [--steps <steps.json | plan.json>] [--behaviour on|off] [--browser-path <executable>] [--tags <tags.json>]\n" +
  "      [--color-scheme light|dark] [--mobile]\n" +
  "      renders <url> in the PROJECT's Playwright (chromium), matches every expectation row (tag → shared path → alias →\n" +
  "      text → text-ordinal → --position), and writes <out>.measured.json + <out>.png for verify-screen --compare.\n" +
  "      --out is the directory the files go to (default: the expectation's; a new one ends in \"/\"): <out> is <dir>/<the\n" +
  "      expectation's set name>, never another name (any other --out basename is exit 2). A legacy-named expectation, or one\n" +
  "      named for another node than its frame, is refused (exit 2: verify-screen --migrate / re-run --expect) before anything\n" +
  "      starts. --viewport defaults to the frame's w×h; --project to cwd.\n" +
  "      Every measurement belongs to a run, and measured.runId names it. --run <id> (from verify-screen --status … --new-run):\n" +
  "      that run. Without --run the probe starts a run of its own (`run <id>` on stderr) and ends it — `done` with the files\n" +
  "      (published as <Layer>__<id>.status.json beside the expectation), `failed` on an exit 3/4 (a re-run is a new run); refused\n" +
  "      before anything starts (exit 2) while another run of the screen is open — a verifier's writes the same files: wait for\n" +
  "      it, or end one nobody runs any more. Every other non-zero exit, an error or SIGINT/SIGTERM/SIGHUP (exit 128+n) ends\n" +
  "      its own run `failed`. One left at measuring — a SIGKILL, or an exit whose last status write was refused — names the\n" +
  "      probe's pid and host and a deadline (start + --max-time + 120 s): the next probe without --run ends it `failed` once\n" +
  "      that pid is gone (same machine) or, on any host, the deadline has passed, and goes on; before the deadline it refuses\n" +
  "      when it cannot tell (another host, or the pid runs). A probe that finds its own run replaced by such a later one\n" +
  "      (it was stopped or slept past its deadline) writes nothing more (exit 2; 128+n after a stop signal, 1 after an\n" +
  "      error). The probe writes the run's LIVE status (the run cache,\n" +
  "      node_modules/.cache/designtwin-verify/<Layer>__<id>.status.json — never the project tree a dev server watches) — `measuring`\n" +
  "      before the browser starts, `measured` (its own run: `done`) + the measured file's sha256 after it is closed. With --run an\n" +
  "      exit 3/4 is a failed attempt the status counts (probeFailures): the first leaves the run at measuring for one re-run\n" +
  "      (after an exit 3, once the user has fixed the renderer), the second ends the run `failed` — the probe writes it (a\n" +
  "      `status run <id> …` line on stderr says which; an attempt the run cache would not count says how to end the run). A --run\n" +
  "      is refused before anything starts when it already ended (done/failed/blocked), or while the status names ANOTHER run that\n" +
  "      has not ended (a newer run of the screen — a stale verifier never writes over it); over another run that has ENDED its\n" +
  "      first write is taken, with a `note  run <id> replaced run <other> …` line and replaced in the status. A run that ends,\n" +
  "      beside which another run opens, or that another run replaces (one that started — and maybe ended — after its measuring\n" +
  "      write) while the page is measured gets no files and no status write (exit 2 every way).\n" +
  "      --max-time bounds the whole run (default 180000 ms, at most 2147483647): past it the browser is closed and nothing is written (exit 4).\n" +
  "      --ready: after every page load (and the steps) the probe waits for this selector to be visible before measuring —\n" +
  "      by default the frame's tag [data-dt-node=\"<frame id>\"] (expectation.frame.nodeId), so a page that is not the screen\n" +
  "      (a login redirect, another section) is an exit 4, never measured — unless it shows at least half of the expectation's own\n" +
  "      tags and no other screen's tagged root: then the root is untagged and the page is measured, with a note (later loads\n" +
  "      wait for the same); --ready none waits for nothing. With no frame\n" +
  "      id in the expectation, or a --steps plan with tagging.off, there is no default (a note says so). Not visible within\n" +
  "      --timeout → exit 4.\n" +
  "      --steps: a JSON list of steps (or a plan whose `navigate` holds them; a plan with none is no steps — a note says so)\n" +
  "      replayed after every page load, before --ready,\n" +
  "      to reach a screen that is a section of the app (not a URL): {\"click\": \"<selector>\"} | {\"waitFor\": \"<selector>\"} |\n" +
  "      {\"goto\": \"/same-origin/path\"}. A click's selector must match exactly one visible element (a waitFor's at least one);\n" +
  "      a click never submits a form. A click's navigation to another URL is the step's own, however late; a reload after a\n" +
  "      click changed the page in place re-runs the pass once (twice: exit 4); a click on a link to the URL the page shows is\n" +
  "      a refresh (its load is the step's own). A step that fails while measuring is exit 4\n" +
  "      (nothing written). Recorded as measured.reach.\n" +
  "      After measuring, the expectation's overlay interactions (on_click/on_press overlay/swap, plan expect:\"dialog\") are\n" +
  "      driven, each on a fresh page: measured.interactions (evidence; ok:true or ok:null, never false).\n" +
  "      Then the behaviour/accessibility checks run, each unit on a fresh page within min(90 s, what --max-time leaves less\n" +
  "      20 s): landmarks, axe-core (when the project has it), a Tab walk (reachable, visible focus, names), forced colours,\n" +
  "      1024/320 px widths, and the keyboard/scroll battery on modal overlays — measured.behaviour (+ <out>.forced-colors.png),\n" +
  "      never the fidelity verdict and never an exit 4. --behaviour off skips them (measured.behaviour says so) — for the\n" +
  "      probe's own tests only: every other run is refused (exit 2).\n" +
  "      Before them, when the expectation carries a usable referenceImage (--expect), the frame is captured once more at the\n" +
  "      reference's scale and diffed against the Figma reference after the browser closes: measured.visual + <out>.diff.png\n" +
  "      (informational — never the verdict, never an exit 4; not skipped by --behaviour off). Its design/export/… PNG is read\n" +
  "      from the project that owns the expectation (the folder above design/verify/), else from --project.\n" +
  "      --tags: {\"tags\": [{\"nodeId\", \"path\"}, …], \"document\"?: true, \"paints\"?: true} — the element each page path names is matched\n" +
  "      as if tagged data-dt-node=\"<nodeId>\" (nothing is set on the page; an attribute of the page naming one of those ids\n" +
  "      is not read), so a screen written from this page is matched by its layers' ids (capture-page --verify writes the file\n" +
  "      from the capture's page map). document: the capture was the whole page — a frame root on <html> is measured as the\n" +
  "      canvas (the document's scroll extent, at least the viewport; <body>'s background where CSS propagates it). With\n" +
  "      --tags, --ready defaults to none. measured.notes says how many paths named an element and which named none.\n" +
  "      Dark mode and touch are the expectation's (verify-screen --expect --color-scheme dark / --mobile): every page the probe\n" +
  "      opens has them, and measured.emulate records them. --color-scheme / --mobile here only confirm what it records; one\n" +
  "      that differs is refused (exit 2) before a run or a browser starts. As a touch device nothing is hovered: a layer drawn\n" +
  "      hovered is a gap in the report, openers are tapped, and one that shows only on hover is not driven.\n" +
  "      --browser-path: launch this Chromium executable instead of the one Playwright installed (a cached browser) — only\n" +
  "      guaranteed with the bundled Chromium; on macOS the binary inside the .app (…/Contents/MacOS/…). Not an executable\n" +
  "      file → exit 3. measured.probe.browser.executable says \"custom\"; the path is printed, never written to a file.\n" +
  `  ${scriptCmd("verify-probe")} --check [--project <dir>] [--browser-path <executable>]\n` +
  "      resolves the project's Playwright and launches chromium once — nothing measured, nothing written.\n" +
  "exit: 0 wrote · 2 usage, or (--run) the run already ended / ended while the probe ran / the status names another run\n" +
  "      that has not ended / another run replaced it while the probe ran, or (no --run) another run of the\n" +
  "      screen is open, or replaced its own — also instead of a 3 or 4 · 3\n" +
  "      renderer unavailable (ask the user to install; never installed here; with --run, re-run once in the run after they\n" +
  "      do) · 4 the page kept navigating / reloaded twice\n" +
  "      during measurement / was unreachable / timed out / passed --max-time / a --steps step failed /\n" +
  "      the page or browser closed or crashed (re-run once; if it recurs, run --check) (nothing written; with --run the\n" +
  "      second failed attempt has ended the run `failed`).";

const MAX_TIME_DEFAULT = 180_000;
/** The largest --max-time: setTimeout's own bound (a 32-bit signed delay; a longer one fires at once). */
const MAX_TIME_LIMIT = 2_147_483_647;
/** What its own run's deadline allows past --max-time — the steps after the watchdog that are bounded, with room to
 *  spare: closing a browser that does not yield (closeCapped: two CLOSE_STEP_CAP_MS steps + the kill within KILL_STEP_CAP_MS, ~13 s),
 *  the git state (2 s + 5 s), two status-lock waits (the `measuring`/`done` writes, 15 s each), and the visual diff in
 *  Node. Past it the next probe without --run takes the run for abandoned; this probe's later writes then find the
 *  status naming the run that replaced it, and write nothing (RunReplaced). */
const OWN_RUN_GRACE_MS = 120_000;


/** Whether a --steps document is a plan that opts out of tagging — `"tagging": {"off": true, "reason": "…"}` (no
 *  reason, no opt-out, as the Stop hook reads it). */
export function planTaggingOff(doc: unknown): boolean {
  if (!isJsonObject(doc) || !isJsonObject(doc.tagging)) return false;
  const { off, reason } = doc.tagging;
  return off === true && typeof reason === "string" && reason.trim() !== "";
}
/** The probe's own run (no --run) while it is open: armed once its `measuring` write is recorded (with how to end it),
 *  disarmed once a write ends it or says the run is over for this probe. */
interface OwnRunGuard { arm(end: (detail: string) => void): void; disarm(): void }
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/**
 * Run the probe. On every non-zero exit (1 included), a throw, or SIGINT / SIGTERM / SIGHUP (then exit 128 + the
 * signal's number) an armed own run is ended `failed`. A SIGKILL cannot be answered, and a refused last write leaves the
 * run at measuring: the run records its probe's pid, host and deadline (ownRun), and the next probe without --run ends
 * it once that pid is gone or the deadline has passed (verify-run.ts admitWrite).
 */
export async function main(argv: string[], seam?: ProbeTestSeam): Promise<number> {
  // (an object: set inside the closures)
  const armed: { end: ((detail: string) => void) | null } = { end: null };
  const onSignal = (sig: (typeof STOP_SIGNALS)[number]): void => {
    // taken once: a second signal (or main's own ender) before the exit lands writes nothing more; the listeners stay,
    // so that signal does not fall back to Node's default unflushed kill
    const end = armed.end;
    armed.end = null;
    end?.(`probe stopped by ${sig} — nothing written`);
    process.exitCode = 128 + os.constants.signals[sig];
    exitFlushed(process.exitCode);
  };
  const own: OwnRunGuard = {
    arm: (e) => { armed.end = e; for (const s of STOP_SIGNALS) process.on(s, onSignal); },
    disarm: () => { armed.end = null; for (const s of STOP_SIGNALS) process.off(s, onSignal); },
  };
  let code = 1;
  try {
    code = await probeMain(argv, own, seam);
    return code;
  } catch (e) {
    armed.end?.(`probe error: ${firstLine(e)} — nothing written`);
    own.disarm();
    throw e;
  } finally {
    if (code !== 0) armed.end?.(`probe exit ${code} — nothing written`);
    own.disarm();
  }
}

async function probeMain(argv: string[], own: OwnRunGuard, seam?: ProbeTestSeam): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) { console.log(USAGE); return 0; }
  if (!argv.length) { console.error(USAGE); return 2; }
  const OPTIONS = {
    expected: { type: "string" }, url: { type: "string" }, out: { type: "string" }, ready: { type: "string" }, viewport: { type: "string" },
    project: { type: "string" }, position: { type: "boolean" }, timeout: { type: "string" }, check: { type: "boolean" }, help: { type: "boolean", short: "h" },
    run: { type: "string" }, "max-time": { type: "string" }, steps: { type: "string" }, behaviour: { type: "string" }, "browser-path": { type: "string" },
    tags: { type: "string" }, "color-scheme": { type: "string" }, mobile: { type: "boolean" },
  } as const;
  const { values: f } = cliParse("verify-probe", argv, OPTIONS, USAGE, 2, (args) => parseArgs({ args, options: OPTIONS, allowPositionals: false }));
  const project = path.resolve(f.project ?? ".");
  const timeout = f.timeout === undefined ? 30_000 : Number(f.timeout);
  if (!Number.isFinite(timeout) || timeout <= 0) { console.error(`verify-probe: --timeout must be a positive number of milliseconds\n${USAGE}`); return 2; }
  const maxTime = f["max-time"] === undefined ? MAX_TIME_DEFAULT : Number(f["max-time"]);
  if (!Number.isFinite(maxTime) || maxTime <= 0 || maxTime > MAX_TIME_LIMIT) {
    console.error(`verify-probe: --max-time must be a positive number of milliseconds, at most ${MAX_TIME_LIMIT}\n${USAGE}`); return 2;
  }
  // a switch for the probe's own tests only (the env var) — the measured file then says behaviour did not run and why
  if (f.behaviour !== undefined && f.behaviour !== "on" && f.behaviour !== "off") { console.error(`verify-probe: --behaviour must be on or off, got '${f.behaviour}'\n${USAGE}`); return 2; }
  if (f.behaviour !== undefined && f.check) { console.error(`verify-probe: --behaviour does not apply to --check\n${USAGE}`); return 2; }
  if (f.behaviour === "off" && process.env[BEHAVIOUR_OFF_ENV] !== "1") {
    console.error(`verify-probe: --behaviour off is for the probe's own tests only — a run without the behaviour checks is not a verification\n${USAGE}`); return 2;
  }
  const emulationFlag = f["color-scheme"] !== undefined ? "--color-scheme" : f.mobile !== undefined ? "--mobile" : null;
  if (emulationFlag !== null && f.check) { console.error(`verify-probe: ${emulationFlag} does not apply to --check\n${USAGE}`); return 2; }
  const schemeWhy = schemeProblem(f["color-scheme"]);
  if (schemeWhy !== null) { console.error(`verify-probe: ${schemeWhy}\n${USAGE}`); return 2; }
  if (f.ready !== undefined && f.ready.trim() === "") { console.error(`verify-probe: --ready must be a selector or none, got '${f.ready}'\n${USAGE}`); return 2; }
  // the test clock (ProbeTestSeam): from a caller in code only, never from the command line or the environment
  const planAhead = seam?.planAheadMs ?? 0;
  if (!Number.isFinite(planAhead) || planAhead < 0) { console.error(`verify-probe: the ${PLAN_AHEAD_NOTE} (for the probe's own tests only) must be a number of milliseconds, 0 or more, got '${String(planAhead)}'`); return 2; }
  const behaviourOn = f.behaviour !== "off";
  if (f.run !== undefined && (f.check || !/^[\w.:-]+$/.test(f.run))) {
    console.error(`verify-probe: ${f.check ? "--run does not apply to --check" : `--run must be a run id (letters, digits, . : _ -), got '${f.run}'`}\n${USAGE}`); return 2;
  }

  if (!f.check) {
    if (!f.expected || !f.url) { console.error(`verify-probe: --expected and --url are both required\n${USAGE}`); return 2; }
  } else if (f.steps !== undefined) { console.error(`verify-probe: --steps does not apply to --check\n${USAGE}`); return 2; }
  // the steps — a JSON list, or a plan's navigate[]; refused whole when any step is outside the vocabulary
  let steps: ProbeStep[] = [];
  let stepsSource: string | null = null;
  /** the --steps plan opts out of tagging: there is no frame tag to wait for by default */
  let taggingOff = false;
  if (f.steps !== undefined) {
    const r = readJson(f.steps, anyJson);
    if ("error" in r) { console.error(`verify-probe: --steps '${f.steps}' ${r.error}`); return 2; }
    taggingOff = planTaggingOff(r.doc);
    const parsed = parseSteps(r.doc);
    if ("error" in parsed) { console.error(`verify-probe: --steps '${f.steps}' ${parsed.error}\n${USAGE}`); return 2; }
    // a plan with no navigate list: the screen is reached by --url alone — no steps, no reach recorded
    if (parsed.noNavigate) console.error(`note  --steps '${f.steps}' is a plan with no \`navigate\` list — no steps run: the screen is measured where --url lands`);
    else {
      steps = parsed.steps;
      stepsSource = `--steps ${(path.relative(process.cwd(), path.resolve(f.steps)) || f.steps).split(path.sep).join("/")}`;
    }
  }
  // --tags: the elements a captured screen was made from, by its layers' ids (capture-page --verify writes it)
  let tags: { list: Array<{ nodeId: string; path: string; ends?: [number, number]; shot?: true; fit?: true }>; document: boolean; paints: boolean; texts: TextTag[]; root: string | null; components: string[] | null } | null = null;
  if (f.tags !== undefined) {
    if (f.check) { console.error(`verify-probe: --tags does not apply to --check\n${USAGE}`); return 2; }
    const r = readJson(f.tags, anyJson);
    if ("error" in r) { console.error(`verify-probe: --tags '${f.tags}' ${r.error}`); return 2; }
    const list = isJsonObject(r.doc) && Array.isArray(r.doc.tags) ? r.doc.tags : null;
    const ok = list !== null && list.every((t: unknown) => isJsonObject(t) && typeof t.nodeId === "string" && t.nodeId !== "" && typeof t.path === "string" && t.path !== "");
    if (!ok || list === null) { console.error(`verify-probe: --tags '${f.tags}' is not {"tags": [{"nodeId", "path"}, …]}\n${USAGE}`); return 2; }
    tags = { list: list.map((t: unknown) => (isJsonObject(t) ? { nodeId: String(t.nodeId), path: String(t.path), ...(Array.isArray(t.ends) && typeof t.ends[0] === "number" && typeof t.ends[1] === "number" ? { ends: [t.ends[0], t.ends[1]] as [number, number] } : {}), ...(t.shot === true ? { shot: true as const } : {}), ...(t.fit === true ? { fit: true as const } : {}) } : { nodeId: "", path: "" })),
      document: isJsonObject(r.doc) && r.doc.document === true, paints: isJsonObject(r.doc) && r.doc.paints === true, root: isJsonObject(r.doc) && typeof r.doc.root === "string" ? r.doc.root : null,
      components: isJsonObject(r.doc) && Array.isArray(r.doc.components) ? r.doc.components.filter((c): c is string => typeof c === "string") : null,
      texts: isJsonObject(r.doc) && Array.isArray(r.doc.texts) ? r.doc.texts.flatMap((t: unknown) => (isTextTag(t) ? [t] : [])) : [] };
  }
  let expectation: Expectation | null = null, expBytes: Buffer | null = null;
  let viewport = { w: 1280, h: 800 };
  let emulate: Emulation = {};
  const notes: string[] = [];
  if (!f.check && f.expected) {
    const r = readJson(f.expected, isVerifyExpectation);
    if ("error" in r) { console.error(`verify-probe: '${f.expected}' ${r.error}`); return 2; }
    expectation = r.doc;
    expBytes = fs.readFileSync(f.expected);
    // Dark mode and touch are what the expectation records, never what this command says: a run measured another way than
    // recorded would let the next one, without the option, stand in for it. The options only confirm.
    const recorded = expectation.emulate ?? {};
    if (!sameEmulation(emulationOf(f, recorded), recorded)) {
      const said = [...(f["color-scheme"] !== undefined ? [`--color-scheme ${f["color-scheme"]}`] : []), ...(f.mobile ? ["--mobile"] : [])].join(" ");
      console.error(`verify-probe: ${said}, but ${f.expected} is to be measured in ${emulationText(recorded)}. The expectation says how the page is measured, so that every run uses the same: ` +
        `${scriptCmd("verify-screen")} --expect <export> ${said} (add --variant <slug> to keep both)`);
      return 2;
    }
    emulate = recorded;
    const fr = expectation.frame || {};
    if (f.viewport !== undefined) {
      const m = /^(\d+)x(\d+)$/i.exec(f.viewport.trim());
      if (!m) { console.error(`verify-probe: --viewport must be WxH (e.g. 1440x900), got '${f.viewport}'\n${USAGE}`); return 2; }
      viewport = { w: Number(m[1]), h: Number(m[2]) };
    } else if (typeof fr.w === "number" && typeof fr.h === "number") viewport = { w: Math.round(fr.w), h: Math.round(fr.h) };
    else notes.push("the expectation states no frame size — measured at 1280x800; pass --viewport");
  }
  // what every load waits for: --ready, else the frame's tag, with the default's way out for an untagged screen root
  // (--check measures nothing: no wait)
  const frameNodeId = expectation?.frame?.nodeId;
  // --tags are set once the page is reached, so no default --ready waits for a tag: none, unless --ready names one
  const gate = f.check ? null : new ScreenGate({ flag: f.ready ?? (tags !== null ? "none" : undefined), frameId: frameNodeId, expectation: expectation ?? null, taggingOff });

  // the expectation's set name names the files: a legacy name, or one of another node than its frame, is refused before
  // any status is read or written and before anything is launched (--migrate renames a legacy set; --expect names the
  // set by its frame). --out is the directory the files go to (default: the expectation's); the set's name is never the
  // caller's — any other --out basename is refused, the older `<dir>/<set>` spelling taken with a note.
  let outBase = "", statusBase = "";
  if (!f.check && f.expected) {
    // the run's status is the set's ONE status base, the expectation's (<its dir>/<set>, statusBaseOf) — the same key
    // --status, --wait and --compare use — even when --out writes the files elsewhere; it is written to the run cache
    // (liveStatusFile), never into the watched project tree
    const set = openVerifySet(f.expected, frameNodeId, f.out);
    if ("error" in set) { console.error(`verify-probe: ${set.error}`); return 2; }
    for (const n of set.notes) console.error(`note  ${n}`);
    outBase = set.outBase;
    statusBase = set.statusBase;
  }
  const expSha = expBytes ? sha256Hex(expBytes) : undefined;
  // The run's participant (verify-run.ts joinRun): its --run (a named run), else a run of its own — the screen's only open
  // run, started with the probe's first status write and ended by its last. An ended run (done/failed/blocked) takes no
  // more writes, a --run is never written while the status names ANOTHER run that has not ended, and once its `measuring` is
  // recorded every later write continues the run. Checked here, before anything is resolved, and again under the lock of
  // every write; the files are written inside the `measured` (own run: `done`) one — a run ended, or another opened beside
  // it, while the page was measured gets none of them. A refused write (the run cache, the lock) is a warning: the probe
  // keeps its exit contract (0/2/3/4); a run over for it exits 2, no files, no next step. Every measured file the probe
  // writes names that run (none for --check).
  // (without --check, --expected and --url are required above: statusBase is set, so there is no run only for --check)
  const joined = f.check || !statusBase ? null
    : joinRun(statusBase, { by: "verify-probe", choice: f.run !== undefined ? { run: "named", id: f.run } : { run: "own", deadlineMs: maxTime + OWN_RUN_GRACE_MS },
      ...(expSha !== undefined ? { expectationSha256: expSha } : {}), stops: own });
  if (joined?.kind === "over") return joined.exit;
  const participant = joined?.participant ?? null;
  // an exit 3/4: a --run counts a failed probe attempt of that run, its own run ends `failed` (RunParticipant.fail). Any
  // other non-zero exit, a throw or a stop signal ends its own run in main.
  const ended = (code: number): number => participant?.fail(code)?.kind === "over" ? 2 : code;
  // checked before anything else is resolved or launched (a flag, no env var: shell state does not persist between calls)
  const browserPath = f["browser-path"];
  if (browserPath !== undefined) { const bad = browserPathError(browserPath); if (bad !== null) return ended(rendererUnavailable(bad, null)); }
  const res = resolvePlaywright(project);
  if (!res.ok) return ended(rendererUnavailable(res.reason, res.hint));
  // written BEFORE the browser starts, and outside the project tree; not recorded when refused (or no run: --check)
  const measuring = participant?.measuring(`verify-probe measuring ${f.url ?? ""}`);
  // ended (or, its own run, another opened) between the check above and this write: launch nothing
  if (measuring?.kind === "over") return measuring.exit;
  if (participant?.own) console.error(`run    ${participant.runId} — this probe's own (no --run): it ends it, done with the files or failed on an exit 3/4`);
  if (participant?.measuringRecorded) console.error(`status ${shellArg(liveStatusFile(statusBase))}`);
  if (gate) console.error(gate.startNote);
  if (!f.check && isEmulated(emulate)) console.error(`emulate ${emulationText(emulate)} (from the expectation)`);

  // the screen's code, hashed before the browser starts and again once it has closed: --compare holds these numbers to it
  const before = expectation && f.expected ? codeBefore(f.expected, expectation, f.steps !== undefined ? path.resolve(f.steps) : undefined) : null;

  // one bound over launch → measure → close. Past it the browser is closed (at most 10 s more) and nothing is written.
  const held: { browser?: Browser; timedOut?: boolean } = {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const runDeadline = Date.now() + maxTime;
  const watchdog = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), maxTime); });
  const work = (async (): Promise<number | { run: Extract<ProbeRun, { kind: "ok" }>; identity: ProbeIdentity; driven: InteractionEvidence[] | null; driveNote: string | null; behaviour: MeasuredBehaviour;
    forcedPng: Buffer | null; prep: VisualPrep; visualCap: VisualCapture | { why: string }; captureMs: number }> => {
    const launched = await launch(res, project, browserPath);
    if ("error" in launched) return rendererUnavailable(launched.error, launched.hint);
    const browser = launched.browser;
    held.browser = browser;
    await recordLaunchPid(browser);
    const identity: ProbeIdentity = { name: "verify-probe", version: probeVersion(), sha256: selfSha256(), playwright: { package: res.pkg, version: res.version },
      browser: { name: "chromium", version: browser.version(), ...(browserPath !== undefined ? { executable: "custom" as const } : {}) } };
    // the path is printed (stdout/stderr), never written into a file
    const browserLine = `chromium ${identity.browser.version}${browserPath !== undefined ? ` (--browser-path ${browserPath})` : ""}`;

    if (f.check || !expectation || !expBytes || !f.expected || !f.url) {
      await browser.close();
      console.log(`ok  ${res.pkg} ${res.version} (from ${path.relative(project, res.file) || res.file}) · ${browserLine} · verify-probe ${identity.version ?? "?"} (sha ${identity.sha256.slice(0, 12)}…)`);
      return 0;
    }

    let run: ProbeRun;
    const probeOpts: ProbeOptions = { expectation, url: f.url, ...(gate !== null ? { gate } : {}), viewport, emulate, position: !!f.position, timeout, ...(steps.length ? { steps } : {}),
      ...(tags !== null ? { tags: { ...tags } } : {}) };
    try {
      run = await runProbe(browser, probeOpts);
    } catch (e) {
      await browser.close().catch(() => undefined);
      if (e instanceof UnreachableError) {
        // the default --ready that never showed, nor enough of the expectation's tags: the page is not the screen (a
        // redirect, another section, another screen's tagged root), or nothing on it is tagged
        const hint = e.miss !== null && gate !== null ? gate.hint(e.miss, steps.length > 0) : "";
        console.error(`verify-probe: ${e.message} — nothing written.` + (hint ? `\n  ${hint}` : ""));
        return 4;
      }
      // runProbe answers a page gone during measurement with browser-gone itself; this is one gone outside it (the context
      // or page could not be opened) — the same exit 4. After the watchdog's close it is that close, which said so itself.
      if (pwErrorKind(e) === "gone") {
        if (!held.timedOut) console.error(`verify-probe: the page or browser closed or crashed (${pwFirstLine(e)}) — nothing written. This is not a page reload: re-run the probe; if it recurs, run --check.`);
        return 4;
      }
      if (pwErrorKind(e) === "timeout") { console.error(`verify-probe: timed out — ${firstLine(e)} — nothing written.`); return 4; }
      throw e;
    }
    // the frame's tag never showed, but the page showed the expectation's own tags: measured as the screen (no note
    // when the tag showed after all and the measurement found the root by it)
    const gateNote = gate?.note(run.kind === "ok" ? run.result.frames[0]?.via : undefined) ?? null;
    if (gateNote !== null) notes.push(gateNote);
    const tagged = probeOpts.tags?.result;
    if (tags !== null && tagged) {
      notes.push(`--tags ${(path.relative(process.cwd(), path.resolve(f.tags ?? "")) || f.tags || "").split(path.sep).join("/")}: ${tagged.found} of ${tags.list.length} element(s) paired by the capture's page map, not tagged by the code (nothing is set on the page)` +
        (tagged.missing.length ? ` — ${tagged.missing.length} path(s) name no element on the page now, those layers not measured (first: ${tagged.missing.slice(0, 3).map((t) => t.path).join(", ")})` : ""));
    }
    // the browser phases share one session: each unit reached like the measurement pass, each phase its share of --max-time
    if (planAhead > 0) notes.push(`${PLAN_AHEAD_NOTE}: the drive, the visual capture and the behaviour checks planned their time as if ${planAhead} ms more of --max-time were spent (a switch for the probe's own tests)`);
    const session = openSession(browser, { viewport, emulate, timeout, initScript: INIT_SCRIPT, deadline: runDeadline, ...(planAhead > 0 ? { now: () => Date.now() + planAhead } : {}),
      reach: async (page) => { await reachPage(page, attachNavLog(page), probeOpts); } });
    // drive the overlay interactions, each on a fresh page, after the measurement pass and before the
    // browser closes — within min(60 s, what --max-time leaves less 15 s). Never blocks the measured file, never exit 4.
    let driven: InteractionEvidence[] | null = null, driveNote: string | null = null;
    /** the browser stopped answering while driving: no behaviour, and it is killed at once (no capped close steps to wait for) */
    let wedged = false;
    // a capture check (--tags) drives nothing: the drive finds openers by the page's own attributes, which name another
    // build's layers if any — the designed interactions read as not probed
    const rows = run.kind === "ok" && tags === null ? drivable(expectation) : [];
    if (tags !== null && run.kind === "ok" && drivable(expectation).length) notes.push(`--tags: the designed interactions are not driven in a capture check (the drive finds openers by the page's own data-dt-node) — they read as not probed`);
    if (rows.length) {
      try {
        // The drive's own budget (its evidence never depends on the behaviour checks). The drive returns by its budget +
        // a cut row's settle (CUT_SETTLE_MS); a cut row whose close and wind-down did not fit that settle means the browser
        // stopped answering: the finished measurement is still written (exit 0), with no interaction evidence and a note
        ({ driven, driveNote, wedged } = driveOutcome(await driveInteractions(session, { rows, budgetMs: session.budget("drive") })));
      } catch (e) {
        driveNote = `driving the interactions failed (${firstLine(e)}) — none recorded`;
      }
    }
    // The visual capture — after the drive (it can never cut verdict-affecting rows), before behaviour (one capped
    // load: behaviour's budget is computed afterwards from what is left). No reference → skipped at once. Never exit 4.
    // the reference is read from the project that owns the expectation; prepareVisual never throws, and the try keeps it
    // so (a throw here would leave the browser open and the process hanging)
    let prep: VisualPrep = { ok: false, why: "not measured" };
    if (run.kind === "ok") {
      try { prep = prepareVisual(expectation, referenceRoot(f.expected, project)); } catch (e) { prep = { ok: false, why: `the reference could not be read (${firstLine(e)})` }; }
    }
    const visualAt = Date.now();
    let visualCap: VisualCapture | { why: string } = { why: prep.ok ? "not captured" : prep.why };
    if (run.kind === "ok" && prep.ok) {
      const fr0 = run.result.frames[0];
      if (wedged) visualCap = { why: "the browser stopped answering while the interactions were driven" };
      else {
        visualCap = await captureVisual(session, {
          ref: prep.ref, frame: fr0 ? { nodeId: fr0.nodeId, selector: fr0.selector, via: fr0.via, rect: fr0.rect } : null,
          frameSize: prep.frameSize, nodes: run.result.nodes, budgetMs: session.budget("visual"), ...(tags !== null && tags.document ? { canvas: true } : {}), ...(tags !== null ? { paths: true } : {}),
        });
      }
    }
    // the capture's own time — the behaviour battery runs between it and finishVisual, so it is not counted
    const captureMs = Date.now() - visualAt;
    // The behaviour/a11y checks — after the measurement pass and the drive, each unit on a fresh page, within
    // min(90 s, what --max-time leaves less 20 s). Never exit 4, never blocks the measured file: a failure is {ran:false, why}.
    let behaviour: MeasuredBehaviour = { version: 1, ran: false, why: "--behaviour off" };
    let forcedPng: Buffer | null = null;
    if (wedged && behaviourOn) behaviour = { version: 1, ran: false, why: "the browser stopped answering while the interactions were driven" };
    else if (run.kind === "ok" && behaviourOn) {
      const budgetMs = session.budget("behaviour");
      if (budgetMs <= 0) behaviour = { version: 1, ran: false, why: "no time left within --max-time after measuring and driving" };
      else {
        try {
          const axe = resolveAxe(project);
          const r = await runBehaviour(session, {
            expectation, driven, budgetMs, measuredTags: run.result.visibleTags,
            axe: axe.ok ? { source: axe.source, version: axe.version } : { why: axe.why },
            forcedPng: setFile(outBase, "forcedColors").split(path.sep).join("/"),
          });
          behaviour = r.behaviour;
          forcedPng = r.forcedPng;
        } catch (e) {
          behaviour = { version: 1, ran: false, why: `the behaviour checks failed (${firstLine(e)})` };
        }
      }
    }
    await endBrowser(browser, { wedged });

    if (held.timedOut) return 4; // the watchdog closed it — its own message says so
    if (run.kind === "browser-gone") {
      console.error(`verify-probe: ${run.why} — nothing written. This is not a page reload: re-run the probe; if it recurs, run --check.`);
      return 4;
    }
    if (run.kind === "navigation") {
      console.error(`verify-probe: ${run.why} — nothing written.\n` +
        "  the page reloaded during measurement: move writes out of the dev-server watch tree (see verify.md), or serve a production build.\n" +
        "  navigation log:\n" + run.navigation.events.map((ev) => `    +${ev.at}ms ${ev.type} ${ev.url}`).join("\n"));
      return 4;
    }
    if (run.kind === "step-state") {
      // H-a: not the dev-server hint — on the replay the same click was followed by a reload again, so the click (or the
      // app's answer to it) most likely reloads the page itself
      console.error(`verify-probe: ${run.why}, on the first pass and again on the re-run (the steps replayed) — nothing written.\n` +
        `  a reload brings the page back without what the click built in place, so the --steps (${stepsSource ?? "?"}) cannot hold the screen: ${steps.map((s, i) => describeStep(s, i)).join(" → ")}\n` +
        "  if that click reloads the page itself (location.reload(), or a navigation to the URL the page is already on), it is not a\n" +
        "  navigation step: reach the screen by its own URL (--url, or a {\"goto\": \"/path\"} step) or by a click that navigates to\n" +
        "  another URL. A click whose navigation goes to another URL is the step's own, however late it starts.\n" +
        "  navigation log:\n" + run.navigation.events.map((ev) => `    +${ev.at}ms ${ev.type} ${ev.url}`).join("\n"));
      return 4;
    }
    if (run.kind === "steps") {
      console.error(`verify-probe: ${run.why} — nothing written.\n` +
        `  the --steps (${stepsSource ?? "?"}) did not reach the screen: ${steps.map((s, i) => describeStep(s, i)).join(" → ")}\n` +
        "  navigation log:\n" + run.navigation.events.map((ev) => `    +${ev.at}ms ${ev.type} ${ev.url}`).join("\n"));
      return 4;
    }
    return { run, identity, driven, driveNote, behaviour, forcedPng, prep, visualCap, captureMs };
  })().catch(async (e: unknown): Promise<never> => {
    // every throw after the launch closes the browser first (a connected browser keeps the process alive forever)
    const b = held.browser;
    if (b && !held.timedOut) await closeCapped(b);
    throw e;
  });
  // the watchdog's timer is cleared however the race ends (a rejected work must not keep the process up to --max-time)
  const first = await Promise.race([work, watchdog]).finally(() => clearTimeout(timer));
  if (first === "timeout") {
    held.timedOut = true;
    work.catch(() => undefined); // it rejects once its browser is gone
    const b = held.browser;
    if (b) await closeCapped(b);
    console.error(`verify-probe: timed out after ${maxTime / 1000}s (--max-time) — the browser was closed, nothing written.\n` +
      "  a page that never settles (a script that does not yield, a request that never ends): re-run the probe once; if it times out again, report it —\n" +
      "  the probe writes the run's `failed` status itself (with --run at the second failed attempt; its own run at once).");
    return ended(4);
  }
  if (typeof first === "number") return ended(first);
  const { run, identity, driven, driveNote, behaviour, forcedPng, prep, visualCap, captureMs } = first;
  if (!expectation || !expBytes || !f.expected || !f.url || participant === null) return 2; // (--check returned above)

  // Everything below runs after browser.close(): nothing is written while the page is live (a write into the
  // dev server's watch tree is what reloaded it mid-measurement).
  const png = outBase + ".png";
  const r = run.result;
  const frameOut = (fr: ResolvedFrame): ProbeFrame => ({ nodeId: fr.nodeId, selector: fr.selector, via: fr.via, rect: fr.rect });
  const firstFrame = r.frames[0];
  // Decode, diff and draw in Node (the browser is closed). The diff image is written BEFORE the measured text is built: a
  // failed write leaves visual.diff null (the measured file never names a missing file). A run that drew none removes an earlier
  // run's diff. Never in measured.artifacts (compare's artifact check stays verdict-neutral).
  const diffPath = setFile(outBase, "diff");
  let visual: MeasuredVisual = { version: 1, ran: false, why: prep.ok ? "not captured" : prep.why };
  let diffPng: Buffer | null = null;
  if (prep.ok) ({ visual, diffPng } = finishVisual({ expectation, prep, capture: visualCap, diffPath: diffPath.split(path.sep).join("/"), captureMs }));
  const code = before ? measuredCode(before) : undefined;
  if (code?.changed) notes.push(`the code changed while the screen was being measured: ${code.changed.join(", ")} — the page may show either version; --compare asks for another measurement when the plan it uses lists it`);
  // (a page that did not react is not looked for: one that is always dark is right too, and one that stayed light fails on its colours)
  if (emulate.colorScheme === "dark") notes.push("measured with prefers-color-scheme: dark. A page that turns dark by a class, an attribute or a saved setting does not react to it: reach that state with --steps or the URL");
  if (emulate.mobile) {
    if (Math.abs(r.page.clientWidth - viewport.w) > 1) notes.push(`as a phone the page is laid out ${r.page.clientWidth} px wide, not ${viewport.w}: usually it has no <meta name="viewport" content="width=device-width">`);
    notes.push("measured as a touch device, but the user agent is still a desktop one: a page chosen by user agent is the desktop page");
  }
  const allNotes = [...notes, ...r.notes, ...(driveNote !== null ? [driveNote] : [])];
  // The measured file but its visual part (which says whether the diff image got written), built before the status
  // lock is taken: the git state spawns git (up to its timeout), and the lock is held only for the writes.
  const measuredBase: Omit<VerifyMeasured, "visual"> = {
    measuredAt: new Date().toISOString(),
    renderer: "playwright-chromium",
    viewport: `${viewport.w}x${viewport.h}`,
    ...(isEmulated(emulate) ? { emulate } : {}),
    artifacts: [png.split(path.sep).join("/")],
    expectationSha256: sha256Hex(expBytes),
    probe: identity,
    ...(firstFrame ? { frame: frameOut(firstFrame) } : {}),
    ...(r.frames.length > 1 ? { frames: r.frames.map(frameOut) } : {}),
    navigation: run.navigation,
    matchedByCensus: { ...census(r.nodes, r.notMeasured) },
    nodes: r.nodes,
    notMeasured: r.notMeasured,
    components: r.components,
    ...(r.wrappers.length ? { wrappers: r.wrappers } : {}),
    ...(r.controls ? { controls: r.controls } : {}),
    ...(r.walk ? { walk: r.walk } : {}),
    tagsNotInExpectation: r.tagsNotInExpectation,
    ...(run.consoleErrors.length ? { consoleErrors: run.consoleErrors } : {}),
    runId: participant.runId,
    build: { ...run.build, ...gitState(project) },
    ...(code ? { code } : {}),
    ...(stepsSource !== null ? { reach: { steps, sha256: stepsSha256(steps), source: stepsSource, url: r.url } } : {}),
    page: r.page,
    ...(driven ? { interactions: driven } : {}),
    behaviour,
  };
  // Every file of this measurement, written (or an earlier run's removed) in one step: inside the `measured` (own run:
  // `done`) status write's lock after its admission (admitWrite: the ended-run, other-run and replaced-run checks), so a run
  // ended, another opened beside it, or one that replaced it while the page was measured gets
  // none (RunParticipant.finish). Returns the measured file's sha for that record.
  const writeFiles = (): Pick<StatusWrite, "measuredSha256"> => {
    try {
      if (diffPng !== null) writeFileAtomic(diffPath, diffPng);
      else if (fs.existsSync(diffPath)) fs.rmSync(diffPath, { force: true });
    } catch (e) {
      console.error(`warning  ${diffPath}: ${firstLine(e)} — the visual diff image is not written`);
      if (visual.ran) visual = { ...visual, diff: null, notes: [...visual.notes, `the diff image could not be written (${firstLine(e)})`] };
    }
    const measured: VerifyMeasured = { ...measuredBase, visual };
    // atomic, the picture first — a reader that sees measured.json sees the screenshot it lists
    const measuredText = JSON.stringify(withoutHidden(allNotes.length ? { ...measured, notes: allNotes } : measured, r.hidden), null, 2) + "\n";
    writeFileAtomic(png, r.png);
    // Listed in behaviour.artifacts only (never measured.artifacts: compare's artifact check stays verdict-neutral). A run
    // that takes none removes an earlier run's (that exact path) — it would sit unlisted next to a measured file that never saw
    // it. Never a reason to lose measured.json: a failure here is a note on stderr.
    const forcedPath = setFile(outBase, "forcedColors");
    try {
      if (forcedPng !== null) writeFileAtomic(forcedPath, forcedPng);
      else if (fs.existsSync(forcedPath)) fs.rmSync(forcedPath, { force: true });
    } catch (e) { console.error(`warning  ${forcedPath}: ${firstLine(e)} — the behaviour screenshot is not written`); }
    writeFileAtomic(setFile(outBase, "measured"), measuredText);
    return { measuredSha256: sha256Hex(measuredText) };
  };
  // --run: `measured` (the verifier's run goes on); its own run: `done`, published as the durable record beside the
  // expectation (the page is closed). Refused (the cache, the lock): the files are written all the same, and the warning
  // below says how to record them (a run left at measuring by a probe that has exited is ended by the next probe without --run)
  const wrote = participant.finish(`measured ${r.nodes.length} of ${r.nodes.length + r.notMeasured.length} spec(s)`, writeFiles);
  if (wrote.kind === "over") return wrote.exit; // ended (or another run opened beside it) while the page was measured: no files, no next step
  const c = census(r.nodes, r.notMeasured);
  console.error(`wrote ${outBase}.measured.json and ${png}`);
  console.error(`measured ${r.nodes.length} of ${r.nodes.length + r.notMeasured.length} spec(s) — tag ${c.tag} · shared path ${c.sharedPath} · alias ${c.tagAlias} · text ${c.text} · ordinal ${c.textOrdinal} · ` +
    `position ${c.position} · frame ${c.frame} · not measured ${c.notMeasured}` +
    ` · frame root via ${firstFrame ? firstFrame.via : "none"} · navigations after load ${run.navigation.afterInitialLoad}, re-runs ${run.navigation.reruns}`);
  const tn = r.tagsNotInExpectation;
  if (tn.count) console.error(`note  ${tn.count} data-dt-node value(s) on visible elements are not in the expectation (e.g. ${tn.ids.slice(0, 5).map((x) => x.id).join(", ")}) — --compare classifies them`);
  if (stepsSource !== null) console.error(`reach ${steps.length} step(s) from ${stepsSource} (sha ${stepsSha256(steps).slice(0, 12)}…) → ${r.url}`);
  const pg = r.page;
  console.error(`page  scrollWidth ${pg.scrollWidth} at clientWidth ${pg.clientWidth} (overflow-x ${pg.overflowX})` +
    `${pg.scrollWidth > pg.clientWidth + 1 ? (pg.scrollable ? ` — scrolls sideways (widest: ` +
      `${pg.offenders.slice(0, 3).map((o) => o.dt ? `data-dt-node="${o.dt}"` : o.path).join(", ") || "?"})` : " — overflows but clipped") : ""}`);
  for (const ev of driven || []) console.error(`drive ${ev.nodeId} ${ev.trigger ?? ""} → ${ev.ok === true ? "ok" : "ok:null"} · ${ev.detail ?? ""}`);
  console.error(code ? `code  ${Object.keys(code.files).length} file(s) of the screen's plan recorded` : "code  no plan describes this frame — the measured file does not record which code it measured");
  console.error(behaviourLine(behaviour));
  console.error(visualLine(visual));
  for (const n of allNotes) console.error(`note  ${n}`);
  console.error(`probe verify-probe ${identity.version ?? "?"} (sha ${identity.sha256.slice(0, 12)}…) · ${res.pkg} ${res.version} · chromium ` +
    `${identity.browser.version}${browserPath !== undefined ? ` (--browser-path ${browserPath})` : ""}`);
  // which write was refused, what --compare will make of it, and the command that records the measured file
  if (wrote.kind === "refused") console.error(participant.unrecordedWarning(outBase));
  console.error(`next  ${scriptCmd("verify-screen")} --compare ${shellArg(f.expected)} ${shellArg(setFile(outBase, "measured"))} --out ${shellArg(path.dirname(outBase))}`);
  return 0;
}

/** A browser told to quit can be slow to go, and Playwright's browser.close() then waits up to 30 s for it (a ref'd timer and
 *  the browser's pipes), keeping this process up past --max-time — where killBrowser kills nothing (Windows, with the
 *  browser's pid unknown, its taskkill failed, or `exited`: the close resolved or the browser disconnected). So a process still up EXIT_GRACE_MS after main is done exits, stdio
 *  flushed first (process.exit drops what an async pipe has not written yet): Playwright's exit hook then kills each
 *  browser this process launched that is still running (taskkill /T /F on Windows, its process group on POSIX). A process that drains on its own never reaches the timer. */
const EXIT_GRACE_MS = 1_000;
function exitWhenDone(code: number): void {
  process.exitCode = code;
  setTimeout(() => exitFlushed(code), EXIT_GRACE_MS).unref();
}
// exitFlushed (proc.ts) exits once stderr and stdout have flushed, or after 2 s when a reader never drains them — used by
// the grace timer above, and a stop signal (its listener replaces the runtime's default exit; Playwright's SIGTERM/SIGHUP
// listeners only close the browser, and its SIGINT one exits 130 only after a browser has launched).

/** The probe as a process entry. Run as a command it takes no seam; the probe's own tests call it from a script of
 *  theirs with one (test/probe-plan-ahead.ts), so they run this very file, ended the same way. */
export function cli(seam?: ProbeTestSeam, argv: string[] = process.argv.slice(2)): void {
  runCli((args) => main(args, seam), { name: "verify-probe", errorLine: (e) => `verify-probe: ${errMsg(e)}`, done: exitWhenDone }, argv);
}
if (import.meta.main) cli();

// capture-page.ts — the shipped page capture: open a page URL in the PROJECT's Playwright (chromium), read what it
// rendered with the probe the verify step uses, and write a tree spec per viewport width that
// `figma_write {op:"createTree", treeFile}` lands (docs/write-plane-spec.md, "From an existing app to Figma"). The model
// types no node. Flags and exit codes: --help.
//
// How: one fresh browser context per width (the probe's context options and init script: no animations, the page
// runtime window.__dt). The page is loaded, its fonts and --ready waited for, it is scrolled through once (what it reveals on scroll shows), its lazy images made
// eager, a quiet DOM waited for.
// The walker (probe-capture.ts) gives the visible element tree with its layout facts; the probe's reader (probe-page.ts
// measureElements) gives every visual value; Chromium says, over CDP, which font family it actually drew each text with.
// Images the page loaded are saved as they are when Figma takes them (PNG, JPEG, GIF, ≤ 8 MB, ≤ 4096 px), anything else
// (WebP, AVIF, SVG, an inline <svg>, a <canvas>, a <video>) as a PNG screenshot of that element alone (nothing over or behind
// it, transparent where it draws nothing); files go to
// <out>/images/<sha256>.<ext>, named by their bytes. The converter (capture-spec.ts) turns it into a spec, which must pass
// the tree spec's own check before anything is written. Nothing is written unless every width converted.
//
// The component map (design/codeconnect.local.json, or --map) is read in the write direction (code-usage.ts
// figmaUsageOf): an element whose code component it names (data-component, else a React dev build's fibers: the walker
// reads them) lands as an instance with its props. The ops it prints carry `bind: true` (the plugin binds raw values to
// the file's variables and text styles), and every part repeated with no component is written as a candidate
// component spec beside the screen's.
//
// Writes stay on the MCP server: this script writes files only (the specs, their images, a report); it is not a write
// command. A font the Figma file lacks is never swapped: the plugin's createTree check refuses the batch, listing every
// missing font with the closest names the file has, and the report lists every family and style up front. The one font
// written in another's place is the platform's pick for a generic CSS family that Figma does not offer (Courier for
// `monospace` on a Mac, as Courier New: probe-fonts.ts genericPick), counted as approximated; a font the page names is not.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Browser, Page } from "playwright";
import { INIT_SCRIPT, browserPathError, launch, rendererUnavailable, resolvePlaywright } from "./probe-browser.ts";
import { revealPage } from "./reveal-page.ts";
import { controlShade, shadeOf, walkCount, type TextOf } from "./probe-runs.ts";
import type { WalkCount } from "./types.ts";
import { drawnControls, hideChildren, showAlone, walkCapture, type WalkEl, type WalkFont, type WalkOutput, type WalkRun, type WalkSpace, type WalkStyles } from "./probe-capture.ts";
import { measureElements, type MeasureItem, type MeasureResult, type PValue } from "./probe-page.ts";
import { byPath } from "./page-runtime.ts";
import { contextOptions } from "./probe-session.ts";
import { STYLE_KEYS } from "./verify-shared.ts";
import { backgroundsOf, isGradientLayer, onCanvas, ringOf, shadowsOf, textShadowsOf } from "./css-paint.ts";
import { seeThrough, type SeeThrough } from "./picture-alpha.ts";
import { drawnLooks, type DrawnLook } from "./capture-button.ts";
import { arrowPng, arrowSize, readArrow, type ArrowShape } from "./capture-control.ts";
import { fadedColor } from "./color.ts";
import { captureSpec, checkCaptured, firstFamily, type CapBorder, type CapEl, type CapFont, type CapImage, type CapText, type Candidate, type CaptureDoc, type CaptureStats } from "./capture-spec.ts";
import { figmaUsageOf, mapEntriesByCode, type CodeIndex } from "./code-usage.ts";
import { isCodeConnectMap } from "./map-validate-core.ts";
import { readJson } from "../bridge/src/read-json.ts";
import { findMapFile } from "../bridge/src/project-layout.ts";
import { sniffImage, MAX_BATCH_IMAGE_BYTES, MAX_IMAGE_BYTES, MAX_IMAGE_SIDE } from "../bridge/src/image-file.ts";
import { MAX_TREE_NODES } from "../bridge/src/tree-spec.ts";
import type { TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { sha256Hex } from "../bridge/src/hash.ts";
import { nullProto } from "../bridge/src/json-util.ts";
import { writeFileAtomic } from "../bridge/src/atomic-write.ts";
import { errMsg, firstLine } from "../bridge/src/errmsg.ts";
import { pwErrorKind } from "./pw-errors.ts";
import { cliParse, scriptCmd } from "./cli-args.ts";
import { runCli } from "./proc.ts";
import { controlWords, nativeLabels, type ControlWords } from "./probe-control.ts";
import { drawnWeight, faceStyle, genericPick, markerFamilies, ownFaces, ownFamilies, renderedFamilies, standInOf, standInWeight, type FontGroup, type Rendered } from "./probe-fonts.ts";
import { PAGE_MAP_SCHEMA, drawnButtons, lostOf, pageMapTree, type PageMap } from "./capture-verify.ts";
import { verifyCapture } from "./capture-verify-run.ts";

const TOOL = "capture-page";
export const USAGE =
  "usage:\n" +
  `  ${scriptCmd(TOOL)} --url <url> [--width 1280[,390,…]] [--height 800] [--root <css selector>] [--name <slug>]\n` +
  "      [--out design/capture] [--project <dir>] [--ready <selector> | none] [--timeout <ms>] [--browser-path <executable>]\n" +
  "      [--map <codeconnect.local.json>] [--no-instances] [--no-bind]\n" +
  "      opens <url> (local or remote) in the PROJECT's Playwright (chromium) at each --width (px; default 1280) with a\n" +
  "      --height px viewport (default 800), waits for its load, its fonts, --ready (a selector that must be visible; default\n" +
  "      none), scrolls through it once (content shown on scroll), waits for a quiet DOM, and captures the whole document's height — or only the --root element's box. It writes, under\n" +
  "      --out (default design/capture, inside --project, the directory the MCP server is started in; default cwd):\n" +
  "        <name>@<width>.json   a tree spec per width, for figma_write {op:\"createTree\", treeFile:\"…\"}\n" +
  "        images/<sha256>.<ext> every image the spec paints (PNG, JPEG or GIF as the page loaded it; anything else as a PNG\n" +
  "                              screenshot of that element)\n" +
  "        <name>.capture.json   the report: per width the node count, frames / texts / instances / images, every font\n" +
  "                              (family + style) the spec uses, what was dropped or approximated (counts and sample paths),\n" +
  "                              the instances by component (and what their props could not say), the code components the\n" +
  "                              map does not name, the candidate components, and the ops\n" +
  "        <name>@<width>.paths.json   the page map: the element each node of the spec was made from (for --verify)\n" +
  "        <name>@<width>.candidates/<n>-<tag>.tree.json   a COMPONENT spec per part repeated with no component (a card, a\n" +
  "                              row), a TEXT property per text that differs; making it does not replace the occurrences\n" +
  "                              (swap each for an instance with figma_write {op:\"replaceWithInstance\"}, or map the new\n" +
  "                              component to its code, then capture again)\n" +
  "      and prints one summary line (with how much was skipped, dropped and approximated), then the figma_write ops as JSON (several widths: one batch, all or nothing).\n" +
  "      --name: the files' slug (letters, digits, . _ -; default from the URL's path, else its host). The root of each spec\n" +
  "      is the frame '<name> @<width>' keyed capture:<name>@<width>, so sending it again updates that frame in place.\n" +
  "      Flex and grid become auto-layout, text real text in the font Chromium drew it with (a font the Figma file lacks is\n" +
  "      refused when the spec lands, never swapped; but text in the generic monospace family alone, which a Mac draws in a\n" +
  "      Courier that Figma does not offer, is written in Courier New and counted as approximated). An element the component map names (its data-component, \"Export\" or\n" +
  "      \"module#Export\" with its props in data-props JSON, else a React dev build's component) lands as an instance of the\n" +
  "      Figma component, its props read back through the map (a slot: the component the map names for the code component\n" +
  "      in it; one left empty keeps its default, warned). --map: the map (default design/codeconnect.local.json, then\n" +
  "      ./codeconnect.local.json; none: no instances); --no-instances reads none. The ops carry bind:true, so the file's\n" +
  "      variables and text styles that equal a raw value are bound when the spec lands; --no-bind leaves it off.\n" +
  "      Shadows (box-shadow, text-shadow) become effects, gradients that fill their box once gradient paints. Not captured, and\n" +
  "      counted as dropped: a gradient that repeats, is tiled or is in the letters of a text, the shadow of a box that paints\n" +
  "      nothing, pseudo-element content, transforms and filters (the report's notes say which and why).\n" +
  `      A capture over ${MAX_TREE_NODES} nodes is refused (exit 5): capture part of the page with --root <selector>.\n` +
  "      --browser-path: launch this Chromium executable instead of the one Playwright installed (a cached browser).\n" +
  `  ${scriptCmd(TOOL)} --verify <the written screen's export.json> [--name <slug> [--width <px>]] [--url <url>] [--out design/capture]\n` +
  "      [--project <dir>] [--timeout <ms>] [--browser-path <executable>]\n" +
  "      verify after write: checks a captured screen, written to Figma and read back to disk (figma_export_url {url: \"<root\n" +
  "      id>\", writeToDisk: true}), against the page it was captured from, with the verify step's own scripts: verify-screen\n" +
  "      --expect on the export, verify-probe on the page (each layer matched by its element: the capture's page map,\n" +
  "      <name>@<width>.paths.json, which every capture writes beside its spec), verify-screen --compare. It prints how the\n" +
  "      layers were paired (its verdict, also in <name>@<width>.verify.json) and the compare's headline; the verify set\n" +
  "      (the compare's report <Layer>__<id>.report.json, + .md) is under <out>/verify/, never design/verify: the report\n" +
  "      covers the paired layers only, so it is not a screen's verify evidence.\n" +
  "      The capture is found by the root's name ('<name> @<width>'; --name and --width when it was renamed); --url when the\n" +
  "      page has moved since. Layers the designer has added, removed, retyped or renamed since are not paired, and said so:\n" +
  "      then it is no pass. Nothing is set on the page. Exit: 0 it passes, 1 it does not (the compare's verdict, or the\n" +
  "      shapes part), 2 usage or no page map, or the exit of the step that stopped it (3 renderer, 4 page).\n" +
  `  ${scriptCmd(TOOL)} --check [--project <dir>] [--browser-path <executable>]\n` +
  "      resolves the project's Playwright and launches chromium once — nothing captured, nothing written.\n" +
  "exit: 0 wrote · 2 usage · 3 renderer unavailable (ask the user to install; never installed here) · 4 the page could\n" +
  "      not be loaded or captured (unreachable, timed out, --ready or --root not found, the browser closed) · 5 the capture\n" +
  `      is too large (over ${MAX_TREE_NODES} nodes or the nesting limit, or more than 32 MB of images over all widths: they are one\n` +
  "      batch) — nothing written. --timeout (default 30000) bounds the page's load, fonts, --ready, images and quiet DOM together,\n" +
  "      then reading what it rendered (its elements, fonts drawn and image bytes) together.";

/** The most elements the walk keeps: far past a spec's node cap, so a refused capture still says how big the page is. */
const MAX_WALK = 5000;
const SCROLL_CAP_MS = 10_000, IMAGE_WAIT_MS = 5_000, CLOSE_MS = 5_000;

/** Why a capture stopped (exit 4 or 5), with nothing written. */
/** The report's note on its candidate components: how to make one, and the two ways to replace its occurrences. */
export const CANDIDATES_NOTE = "a candidate is a part repeated with no component: send its specFile as figma_write {op:\"createTree\", treeFile} to make it a component. " +
  "That does not replace its occurrences in the screen: swap each for an instance with figma_write {op:\"replaceWithInstance\", nodeId, component} (its paths say which frames they are; dry run first), " +
  "or map the new component to its code component (design/codeconnect.local.json), then capture again";

export class CaptureError extends Error {
  readonly exit: 4 | 5;
  constructor(message: string, exit: 4 | 5) { super(message); this.exit = exit; }
}

/** `p`, or a CaptureError (exit 4) once `deadline` (epoch ms) passes: a page.evaluate has no timeout of its own (a font
 *  load that never ends would hang the capture past --timeout, its browser never closed). The timer is cleared either
 *  way; a late rejection of `p` (the context closed under it) is swallowed. */
export async function within<T>(p: Promise<T>, deadline: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new CaptureError(`${what} did not finish within --timeout`, 4)), Math.max(0, deadline - Date.now())); });
  p.catch(() => undefined);
  try { return await Promise.race([p, late]); } finally { clearTimeout(timer); }
}

/** The images of one batch — every width's, since all widths land in one figma_write — by sha-256: each counted once,
 *  refused past MAX_BATCH_IMAGE_BYTES (what the MCP server would refuse) before anything is written. */
export class ImageBudget {
  private readonly seen = new Map<string, number>();
  total = 0;
  readonly max: number;
  constructor(max = MAX_BATCH_IMAGE_BYTES) { this.max = max; }
  /** Counts the image in; the refusal's reason when it would take the batch past the cap (it is then not counted). */
  add(sha: string, size: number): string | null {
    if (this.seen.has(sha)) return null;
    if (this.total + size > this.max) return `the images of the capture are more than ${this.max / (1024 * 1024)} MB together (every width is one figma_write batch): capture fewer widths, or part of the page with --root <selector>`;
    this.seen.set(sha, size);
    this.total += size;
    return null;
  }
}

/** The exit-4 refusal once `deadline` (epoch ms) has passed, else null: a failure past it is the read running out of
 *  --timeout (a canvas that never holds still, a body that never ends), never an image quietly dropped. */
export function pastDeadline(deadline: number, what: string): CaptureError | null {
  return Date.now() >= deadline ? new CaptureError(`${what} did not finish within --timeout`, 4) : null;
}

/** A screenshot's bytes, kept: a screenshot that cannot be taken is null (the caller notes the image dropped); a refusal
 *  of what was taken (the batch's image cap, a CaptureError) is not swallowed, nor is a failure once `deadline` passed. */
export async function keptShot(take: () => Promise<Buffer>, keep: (b: Buffer) => Kept | null, deadline = Infinity): Promise<Kept | null> {
  let b: Buffer;
  try { b = await take(); } catch (e) {
    if (e instanceof CaptureError) throw e;
    const late = pastDeadline(deadline, "taking an element's screenshot");
    if (late) throw late;
    return null;
  }
  return keep(b);
}

/**
 * Why writing under `project` would leave it on disk, or null. Lexically inside is not enough: a symlinked --out, its
 * images/ or any directory above them inside the project can lead out of it. Every directory in `dirs` that exists (or
 * its nearest existing ancestor) must resolve (realpath) inside the project's own realpath; a file in `files` that
 * exists as a symlink is refused (writeFileAtomic's rename would replace the link, but the MCP server reads through it).
 */
export function outputEscape(project: string, dirs: readonly string[], files: readonly string[]): string | null {
  const real = fs.realpathSync(project);
  const inside = (p: string): boolean => { const r = path.relative(real, p); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };
  const lexists = (p: string): boolean => { try { fs.lstatSync(p); return true; } catch { return false; } };
  for (const d of dirs) {
    let at = path.resolve(d);
    while (!lexists(at) && path.dirname(at) !== at) at = path.dirname(at);
    let r: string;
    try { r = fs.realpathSync(at); } catch { return `${at} is a link that leads nowhere`; }
    if (!inside(r)) return `${at} leads out of --project (${project}) to ${r}`;
    if (lexists(d) && !fs.statSync(d).isDirectory()) return `${d} is not a directory`;
  }
  for (const f of files) {
    let st: fs.Stats | null = null;
    try { st = fs.lstatSync(f); } catch { st = null; }
    if (st && st.isSymbolicLink()) return `${f} is a symbolic link (never written through)`;
    if (st && !st.isFile()) return `${f} is not a file`;
  }
  return null;
}

/** A slug for the files from the URL: its path's segments, else its host; generic, lower case. */
export function nameFromUrl(url: string): string {
  let u: URL | null = null;
  try { u = new URL(url); } catch { u = null; }
  const clean = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const noExt = (s: string): string => s.replace(/\.[a-z0-9]+$/i, "");
  if (!u) return clean(noExt(url)).slice(0, 60) || "page";
  const segs = u.pathname.split("/").filter((s) => s !== "" && !/^index\.html?$/i.test(s)).map((s) => clean(noExt(s))).filter((s) => s !== "");
  const host = clean(u.hostname.replace(/^www\./, ""));
  return (segs.length ? segs.join("-") : host || "page").slice(0, 60) || "page";
}

// ---------------------------------------------------------------- loading the page
// Every wait is bounded by one deadline, --timeout from the start: Playwright's own waits get what is left of it, a
// page.evaluate (no timeout of its own) races it (within).
// Returns what the report should say about it.
async function settle(page: Page, url: string, ready: string | null, timeout: number): Promise<string[]> {
  const notes: string[] = [];
  const deadline = Date.now() + timeout;
  // never 0: to Playwright a 0 timeout is none
  const left = (): number => Math.max(1, deadline - Date.now());
  const fonts = async (): Promise<unknown> => await within(page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true").catch(() => undefined), deadline, `the page's fonts (document.fonts.ready, ${timeout} ms)`);
  try { await page.goto(url, { waitUntil: "load", timeout: left() }); } catch (e) {
    const kind = pwErrorKind(e, page);
    throw new CaptureError(kind === "timeout" ? `${url} did not finish loading within ${timeout} ms` : `${url} could not be loaded (${firstLine(e)})`, 4);
  }
  await fonts();
  if (ready !== null) {
    try { await page.locator(ready).first().waitFor({ state: "visible", timeout: left() }); } catch (e) {
      throw new CaptureError(`--ready ${ready} was not visible within ${timeout} ms (${firstLine(e)})`, 4);
    }
  }
  // the whole height is captured, not the first screen: what the page shows once it is scrolled to is there first (at most
  // half of what is left of --timeout), and lazy images load now
  const capMs = Math.min(SCROLL_CAP_MS, left() / 2);
  // (an image that never ends takes at most half of what is left: the quiet DOM and the fonts still get their turn)
  const s = await revealPage(page, { scrollMs: capMs, imageMs: () => Math.min(IMAGE_WAIT_MS, left() / 2), run: (step, what) => within(step, deadline, `${what} (${timeout} ms)`) });
  if (s && s.reached < s.height) notes.push(`the page is ${s.height} px high and could only be scrolled through to ${s.reached} px (at most ${Math.round(capMs / 1000)} s): content it only shows when scrolled to may be missing below that (a longer --timeout, or --root on a part)`);
  if (s && s.grew > 1) notes.push(`the page grew by ${Math.round(s.grew)} px when it was scrolled: content it only shows when scrolled to may be missing from what was added`);
  await fonts();
  return notes;
}

// ---------------------------------------------------------------- reading the values
const num = (v: PValue | undefined, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: PValue | undefined): string => (typeof v === "string" ? v : "");
const sides = (v: PValue | undefined): [number, number, number, number] => {
  const a = Array.isArray(v) ? v : [];
  return [num(a[0]), num(a[1]), num(a[2]), num(a[3])];
};
const TRANSPARENT = /^(transparent|rgba\([^)]*,\s*0(?:\.0+)?\s*\))$/;
const paint = (v: PValue | undefined): string | null => { const c = str(v).trim(); return c && !TRANSPARENT.test(c) ? c : null; };

// ---------------------------------------------------------------- images
export interface Kept { bytes: Buffer; ext: "png" | "jpg" | "gif"; sha: string; w: number; h: number }
const EXT = { PNG: "png", JPEG: "jpg", GIF: "gif" } as const;
/** The bytes of a data: URL, or null. */
function dataUrlBytes(u: string): Buffer | null {
  const m = /^data:([^,]*),(.*)$/s.exec(u);
  if (!m) return null;
  const meta = m[1] || "", body = m[2] || "";
  try { return /;base64$/i.test(meta) ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body), "utf8"); } catch { return null; }
}

/** One width's images: what the page loaded (by URL), what was kept (by sha-256), counted into the batch's budget. */
class Images {
  readonly kept = new Map<string, Kept>();
  private readonly page: Page;
  private readonly loaded: Map<string, Promise<Buffer | null>>;
  private readonly outRel: string;
  private readonly timeout: number;
  private readonly budget: ImageBudget;
  /** epoch ms: every wait while the images are collected (a body that never ends, a page stuck in a script) stops here */
  private readonly deadline: number;
  constructor(page: Page, loaded: Map<string, Promise<Buffer | null>>, outRel: string, timeout: number, budget: ImageBudget, deadline: number) {
    this.page = page; this.loaded = loaded; this.outRel = outRel; this.timeout = timeout; this.budget = budget; this.deadline = deadline;
  }
  /** What is left of the deadline, for Playwright's own timeouts (never 0: to Playwright that is none). */
  private left(): number { return Math.max(1, this.deadline - Date.now()); }
  /** Bytes Figma takes, kept; null when they are not (a format it does not take, too big, too many pixels). */
  private keep(b: Buffer): Kept | null {
    if (b.length > MAX_IMAGE_BYTES) return null;
    const s = sniffImage(b);
    if ("error" in s || s.w < 1 || s.h < 1 || s.w > MAX_IMAGE_SIDE || s.h > MAX_IMAGE_SIDE) return null;
    const sha = sha256Hex(b);
    const had = this.kept.get(sha);
    if (had) return had;
    const over = this.budget.add(sha, b.length);
    if (over !== null) throw new CaptureError(over, 5);
    const k: Kept = { bytes: b, ext: EXT[s.format], sha, w: s.w, h: s.h };
    this.kept.set(sha, k);
    return k;
  }
  fileOf(k: Kept): string { return this.outRel + "/images/" + k.sha + "." + k.ext; }
  /** A PNG made here (a select's arrow), kept. */
  made(b: Buffer): Kept | null { return this.keep(b); }
  /** The image at `url` as the page loaded it, when Figma takes it. */
  async source(url: string): Promise<Kept | null> {
    if (!url) return null;
    let b: Buffer | null = null;
    if (/^data:/i.test(url)) b = dataUrlBytes(url);
    else if (/^https?:/i.test(url)) {
      // the body the page received: a response whose headers came but whose body never ends is bounded too
      b = await within(this.loaded.get(url) ?? Promise.resolve(null), this.deadline, `reading the image ${url.slice(0, 120)}`);
      if (!b) {
        try {
          const r = await this.page.request.get(url, { timeout: this.left() });
          b = r.ok() ? await r.body() : null;
        } catch {
          const late = pastDeadline(this.deadline, `reading the image ${url.slice(0, 120)}`);
          if (late) throw late;
          b = null;
        }
      }
    }
    return b ? this.keep(b) : null;
  }
  /** A PNG of the element alone — nothing over it or behind it, transparent where it draws nothing; its children hidden too
   *  when `hide` — or null when it cannot be taken or is too big. */
  async screenshot(p: string, hide: boolean): Promise<Kept | null> {
    try {
      return await keptShot(async () => {
        if (hide) await within(this.page.evaluate(hideChildren, { path: p, hide: true }), this.deadline, "hiding an element's content for its screenshot");
        await within(this.page.evaluate(showAlone, { path: p, alone: true }), this.deadline, "hiding what is around an element for its screenshot");
        return await byPath(this.page, p).screenshot({ timeout: Math.min(this.timeout, this.left()), animations: "disabled", scale: "css", omitBackground: true });
      }, (b) => this.keep(b), this.deadline);
    } finally {
      // a restore that fails in time leaves only this element's styles changed (the page is read, not kept); one that
      // runs out of --timeout is the read's timeout
      const back = async (undo: Promise<boolean>): Promise<void> => {
        await within(undo, this.deadline, "restoring an element after its screenshot").catch((e: unknown) => {
          if (e instanceof CaptureError) throw e;
          const late = pastDeadline(this.deadline, "restoring an element after its screenshot");
          if (late) throw late;
        });
      };
      await back(this.page.evaluate(showAlone, { path: p, alone: false }));
      if (hide) await back(this.page.evaluate(hideChildren, { path: p, hide: false }));
    }
  }
}

/** object-fit as an image paint's scale mode, with the note when it is not exact. */
function fitOf(fit: string, img: Kept, box: { w: number; h: number }): { scaleMode: CapImage["scaleMode"]; note?: string } {
  if (fit === "cover") return { scaleMode: "fill" };
  if (fit === "contain") return { scaleMode: "fit" };
  if (fit === "none" || fit === "scale-down") return { scaleMode: "fit", note: `object-fit ${fit} → fit` };
  // `fill` (the default) stretches; Figma has no stretch: exact when the box has the image's proportions
  const same = box.w > 0 && box.h > 0 && Math.abs(img.w / img.h - box.w / box.h) < 0.01 * (img.w / img.h);
  return same ? { scaleMode: "fill" } : { scaleMode: "fill", note: "a stretched image (object-fit fill) → fill (cropped)" };
}
function bgFitOf(size: string, repeat: string, img: Kept, box: { w: number; h: number }): { scaleMode: CapImage["scaleMode"]; scale?: number; note?: string } {
  const s = size.trim() || "auto";
  const r = repeat.trim() || "repeat";
  if (s === "cover") return { scaleMode: "fill" };
  if (s === "contain") return { scaleMode: "fit" };
  if (!/no-repeat/.test(r) && (s === "auto" || s === "auto auto")) return { scaleMode: "tile", scale: 1 };
  const exact = Math.abs(img.w - box.w) < 1 && Math.abs(img.h - box.h) < 1;
  return exact ? { scaleMode: "fill" } : { scaleMode: "fill", note: `background-size ${s} / ${r} → fill` };
}

// ---------------------------------------------------------------- one width
/** What one width's instances say: how many by component, and what their props could not say (the first few). */
export interface InstanceReport { count: number; byComponent: Record<string, number>; warnings: string[]; moreWarnings: number }
export interface WidthResult {
  doc: CaptureDoc; spec: TreeNodeSpec; paths: Array<string | null>; stats: CaptureStats; textOf: Array<TextOf | null>; shots: string[]; fits: string[]; walk: WalkCount & { components: string[] | null }; images: Kept[]; skipped: Record<string, number>; notes: string[]; outRel: string;
  instances: InstanceReport; namedUnmapped: Record<string, number>; candidates: Candidate[];
}
export interface CaptureOptions {
  url: string; name: string; root: string | null; height: number; ready: string | null; timeout: number; outRel: string; budget: ImageBudget;
  /** the component map by code component (null: no instances) */
  map: CodeIndex | null;
}
/** How many instance warnings a report keeps per width (the rest are counted). */
const MAX_INSTANCE_WARNINGS = 10;

/** A control's words as they are written: a textarea's lines, an <input>'s with the spaces between them (those around them only
 *  move them), any other's as a text's. */
function controlText(c: NonNullable<WalkEl["control"]>, tag: string, words: ControlWords | undefined): string {
  const text = c.text.replace(/\r\n?/g, "\n");
  if (c.multiline) return text;
  return tag === "input" ? (words && words.lines > 1 ? text : text.replace(/\n/g, " ")).trim() : text.replace(/\s+/g, " ").trim();
}
/** A CSS colour as an opacity over it leaves it. */
function fadedBy(color: string, opacity: number): string {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(color);
  return m && opacity < 1 ? `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${Math.round(Number(m[4] ?? 1) * opacity * 1000) / 1000})` : color;
}

export async function captureWidth(browser: Browser, width: number, o: CaptureOptions): Promise<WidthResult> {
  const context = await browser.newContext(contextOptions({ w: width, h: o.height }));
  try {
    await context.addInitScript({ content: INIT_SCRIPT });
    const page = await context.newPage();
    page.setDefaultTimeout(o.timeout);
    const loaded = new Map<string, Promise<Buffer | null>>();
    page.on("response", (r) => {
      if (r.request().resourceType() === "image" && r.ok()) loaded.set(r.url(), r.body().catch(() => null));
    });
    const notes = await settle(page, o.url, o.ready, o.timeout);
    // reading it — the walk, the measurement, the fonts drawn, the images — gets one --timeout of its own
    const deadline = Date.now() + o.timeout;
    const walked: WalkOutput = await within(page.evaluate(walkCapture, { root: o.root, maxElements: MAX_WALK, identity: o.map !== null, components: o.map ? o.map.names : [] }), deadline, `reading the page's elements (${o.timeout} ms)`);
    if (!walked.root) throw new CaptureError(walked.missing ?? "nothing to capture", 4);
    if (walked.elements > MAX_WALK) throw new CaptureError(`the page at ${width} px shows more than ${MAX_WALK} elements (${walked.elements}); one spec holds ${MAX_TREE_NODES} nodes — capture part of it with --root <selector>`, 5);

    const walk: WalkCount & { components: string[] | null } = { ...walkCount(walked), components: o.map ? o.map.names : null };
    // every element, and the page's background (body, else html)
    const els: WalkEl[] = [];
    const collect = (e: WalkEl): void => { els.push(e); for (const c of e.children) if (c.kind === "el") collect(c); };
    collect(walked.root);
    // the browser's own words on a submit or reset button without a value
    const unnamed = els.filter((e) => e.ownLabel && !e.component);
    if (unnamed.length) {
      const labels = await within(nativeLabels(context, page, unnamed.map((e) => e.path)), deadline, `reading the browser's own button labels (${o.timeout} ms)`);
      for (const e of unnamed) { const text = labels.get(e.path); if (text === undefined) e.dropped.push("button-label"); else if (text.trim()) e.control = { text, placeholder: false, multiline: false }; }
    }
    const items: MeasureItem[] = els.map((e, i) => ({ nodeId: e.path, path: e.path, isText: e.text !== null, isPaint: false, isPlaceholder: e.control !== null && e.control.placeholder, sharesWith: null, assetSpec: e.media === "img", ...(i === 0 ? { backgroundSpec: true } : {}), ...(e.text?.styles ? { ownStyle: true as const } : {}) }));
    for (const p of [walked.htmlPath, walked.bodyPath]) if (p) items.push({ nodeId: "page:" + p, path: p, isText: false, isPaint: false, isPlaceholder: false, sharesWith: null, ...(p === walked.htmlPath ? { backgroundSpec: true } : {}) });
    const rootRect = walked.root.rect;
    const measured: MeasureResult[] = await within(page.evaluate(measureElements, { frameRect: rootRect, framePath: walked.root.path, keys: STYLE_KEYS, items, capture: true, ...(o.root === null ? { canvas: true } : { behind: true }) }), deadline, `measuring the page's elements (${o.timeout} ms)`);
    const byPathM = new Map<string, MeasureResult>(measured.map((m) => [m.nodeId, m]));
    const gone = measured.filter((m) => !m.found).length;
    if (gone) notes.push(`${gone} element(s) were gone by the time they were measured (the page changed while it was read)`);

    // the family Chromium drew each text with: a text element's own, a run's parent's
    const textPaths = new Set<string>();
    for (const e of els) {
      if (e.text || e.control || e.children.some((c) => c.kind === "run" && !c.marker)) textPaths.add(e.path);
      for (const c of e.children) if (c.kind === "run" && c.marker) textPaths.add(c.marker.of);
    }
    const reading = `reading the fonts the page drew (${o.timeout} ms)`;
    // a text in several styles: each font by the characters it draws, the element's own by its own
    const groups = new Map<string | WalkFont, FontGroup>();
    for (const e of els) {
      const styles = [e.text, ...e.children].flatMap((t) => (t && "styles" in t && t.styles ? [t.styles] : []));
      // (text beside a block: never the whole element's font, which the block's own words count in too)
      const beside = e.children.flatMap((c) => (c.kind === "run" && !c.marker && !c.letter ? [c.own ?? []] : []));
      if (styles.length || beside.length) groups.set(e.path, { paths: [e.path, ...styles.flatMap((s) => s.own), ...beside.flat()], words: true });
      for (const f of styles.flatMap((s) => s.fonts)) if (f.face) groups.set(f, { paths: f.paths, words: false });
    }
    const ownDrawn = await within(ownFamilies(context, page, groups), deadline, reading);
    const families = await within(renderedFamilies(context, page, [...textPaths].filter((p) => !ownDrawn.has(p))), deadline, reading);
    // An item none of whose words ask for its own family (all of it code, or a block in another font) has drawn that family
    // in its marker alone: the marker's font is read there, as the check of the capture reads it (markerFamilies). (Never
    // the fonts under the item: they are other elements'.)
    const markers = await within(markerFamilies(context, page, els.flatMap((e) => e.children.flatMap((c) => (c.kind === "run" && c.marker && !ownDrawn.has(c.marker.of) && !families.has(c.marker.of) ? [c.marker.of] : [])))), deadline, reading);

    // where the browser draws the words of each control, and with which font
    const worded = els.filter((e) => e.control && !e.component).map((e) => e.path);
    const wordsOf: Map<string, ControlWords> = worded.length ? await within(controlWords(context, page, worded), deadline, `reading where the words of the page's controls are (${o.timeout} ms)`) : new Map<string, ControlWords>();

    // the controls the browser draws itself: their computed border is not what shows
    const controls = els.filter((e) => /^(button|input|textarea|select)$/.test(e.tag) && !e.media).map((e) => e.path);
    const drawn = new Map<string, DrawnLook & { key: string }>();
    if (controls.length) {
      const own = await within(page.evaluate(drawnControls, controls), deadline, `reading which controls the browser draws itself (${o.timeout} ms)`);
      const looks = own.length ? await within(drawnLooks(browser, own.map((u) => u.key), o.timeout).catch(() => null), deadline, `reading how the browser draws a control (${o.timeout} ms)`) : null;
      let unread = 0;
      // a zoomed one's border is drawn in whole pixels
      const thick = (w: number, zoom: number): number => (zoom === 1 || w === 0 ? w : Math.max(1, Math.floor(w * zoom)));
      for (const { path, key, zoom } of own) {
        const look = looks?.get(key);
        if (look) drawn.set(path, { key, color: look.color, ...(look.width !== undefined ? { width: thick(look.width, zoom) } : {}), ...(look.radius !== undefined ? { radius: look.radius * zoom } : {}) });
        else unread++;
      }
      if (unread) notes.push(`${unread} control(s) the browser draws itself in a way this could not read: written with their computed border, which is not what shows`);
    }

    const images = new Images(page, loaded, o.outRel, o.timeout, o.budget, deadline);
    const styleOf = (e: WalkEl): Record<string, PValue> => byPathM.get(e.path)?.styles ?? {};
    // the page's own fonts, read only when a text is drawn with a font that a stand-in is written for
    const pageFaces = [...ownDrawn.values(), ...families.values(), ...markers.values(), ...[...wordsOf.values()].flatMap((w) => (w.font ? [w.font] : []))].some((d) => standInOf(d.family) !== null) ? await within(ownFaces(page), deadline, reading) : new Set<string>();
    // the fonts a page names before a generic family that the browser did not draw, where a stand-in is written
    const passedOver = new Set<string>();
    /** the family a text drawn with `drawn` is written in. A platform's pick for a generic family that Figma does not offer
     *  (probe-fonts.ts genericPick: Courier for `monospace` on a Mac) is written as its stand-in when the page named no such
     *  font itself: `standsFor` says so, and the text is counted as approximated. */
    const familyOf = (drawn: Rendered, stack: string): Pick<CapFont, "family" | "standsFor"> => {
      const pick = genericPick(drawn, stack, pageFaces), first = firstFamily(stack);
      // (a font the page names before the generic family, which the browser lacks)
      if (pick && "standIn" in pick && first !== "" && !/^(ui-)?monospace$/i.test(first)) passedOver.add(first);
      return pick && "standIn" in pick ? { family: pick.standIn, standsFor: pick.drawn } : { family: drawn.family };
    };
    /** a font in another face: its family, weight and slant, and whether that family stands for another */
    const inFace = (font: CapFont, face: Partial<Pick<CapFont, "family" | "weight" | "italic" | "standsFor">>): CapFont => {
      if (face.family === undefined) return { ...font, ...face };
      const { standsFor: _was, ...rest } = font;
      return { ...rest, ...face };
    };
    /** the font a text asking for these is drawn in: `drawn`, else what it asks for */
    const faceOf = (drawn: Rendered | undefined, stack: string, asked: number, slanted: boolean): Pick<CapFont, "family" | "weight" | "italic" | "standsFor"> => {
      // the face drawn names the style when it is at least as bold as asked (a heavier face is what shows; a lighter one is
      // a variable font's default instance, or a bold the browser made up — the asked weight then)
      const face = drawn ? faceStyle(drawn.face) : { weight: null, italic: false };
      const family = drawn ? familyOf(drawn, stack) : { family: firstFamily(stack) }, weight = drawnWeight(face.weight, asked);
      return {
        ...family,
        // (a stand-in has a regular and a bold face only)
        weight: family.standsFor !== undefined ? standInWeight(weight) : weight,
        italic: face.italic || slanted,
      };
    };
    const fontOf = (e: WalkEl, placeholder = false, marker = false): CapFont => {
      const s = styleOf(e), hint = placeholder ? e.control?.hint : undefined;
      return {
        // (a placeholder's words ask for the ::placeholder's own family)
        ...faceOf(wordsOf.get(e.path)?.font ?? ownDrawn.get(e.path) ?? families.get(e.path) ?? (marker ? markers.get(e.path) : undefined), (hint?.family ?? "") || str(s.fontFamily), num(s.fontWeight, 400), /italic|oblique/.test(str(s.fontStyle) || e.fontStyle)),
        size: num(s.fontSize, 16),
        lineHeight: typeof s.lineHeight === "number" ? s.lineHeight : null, letterSpacing: num(s.letterSpacing),
        color: (placeholder ? str(s.placeholderColor) : "") || str(s.color) || "rgb(0, 0, 0)",
        textAlign: e.textAlign, direction: e.direction, textTransform: str(s.textTransform), textDecoration: str(s.textDecoration) || e.textDecoration,
        ...(hint ? { size: hint.size || num(s.fontSize, 16), letterSpacing: hint.letterSpacing, textTransform: hint.transform, color: fadedBy(str(s.placeholderColor) || str(s.color) || "rgb(0, 0, 0)", hint.opacity) } : {}),
      };
    };
    /** what a text of `e` says of its styles: its characters by font, and that something of them is not kept */
    const styled = (t: { styles?: WalkStyles; mixed?: true; space?: WalkSpace }, e: WalkEl, text: string): Partial<Pick<CapText, "font" | "runs" | "box" | "mixed" | "space">> => {
      const st = t.styles, space = t.space && !(st && st.parts.map((p) => p.text).join("") !== text) ? { space: t.space } : {};
      // the page changed between the walk and the measurement
      if (st && st.parts.map((p) => p.text).join("") !== text) return { mixed: true };
      if (!st) return { ...(t.mixed ? { mixed: true as const } : {}), ...space };
      const own = fontOf(e), stack = str(styleOf(e).fontFamily);
      // (the face Chromium names can be the one of a first line that is most of the text)
      const asked = (w: number): number => (own.standsFor !== undefined ? standInWeight(w) : w);
      if (st.fonts.some((f) => f.rule)) Object.assign(own, { weight: asked(num(styleOf(e).fontWeight, 400)), italic: /italic|oblique/.test(e.fontStyle) });
      // Signs alone (an emoji, a star) can be drawn with a font that has no bold or slanted face, which a file would be asked
      // for: beside words of the same CSS family they are in those words' font, and Figma falls back as the browser does. An
      // emoji shows no weight; another sign's is lost.
      const worded = (i: number | undefined): boolean => st.parts.some((p) => p.font === i && /[\p{L}\p{N}]/u.test(p.text));
      if (!worded(undefined)) {
        const words = st.fonts.find((f, i) => f.face && !f.rule && f.family === stack && worded(i)), drawn = words && ownDrawn.get(words);
        // (its own weight and slant: with nothing but an emoji to read them from, the font read is the styled words')
        Object.assign(own, { weight: asked(num(styleOf(e).fontWeight, 400)), italic: /italic|oblique/.test(e.fontStyle) });
        if (drawn && words) { const as = familyOf(drawn, words.family); delete own.standsFor; Object.assign(own, as, as.standsFor !== undefined ? { weight: standInWeight(own.weight) } : {}); }
      }
      let flat = false;
      const signs = (f: WalkFont, i: number): boolean => {
        const drawn = ownDrawn.get(f), face = drawn && faceStyle(drawn.face), slanted = /italic|oblique/.test(f.style);
        if (!drawn || !face || f.family !== stack || worded(i) || familyOf(drawn, f.family).family === own.family) return false;
        if ((face.weight ?? 0) >= Math.min(f.weight, 700) && (face.italic || !slanted)) return false;
        if (!/emoji/i.test(drawn.family)) flat = true;
        return true;
      };
      const fonts = st.fonts.map((f, i): CapFont => ({
        ...inFace(own, f.rule && f.face && f.family === stack ? { weight: own.standsFor !== undefined ? standInWeight(f.weight) : f.weight, italic: /italic|oblique/.test(f.style) } : f.face && !signs(f, i) ? faceOf(ownDrawn.get(f), f.family, f.weight, /italic|oblique/.test(f.style)) : {}),
        size: f.size, lineHeight: f.lineHeight, letterSpacing: f.letterSpacing, wordSpacing: f.wordSpacing ?? 0, color: fadedColor(f.color, f.opacity), textTransform: f.transform, textDecoration: f.decoration,
      }));
      const runs = st.parts.map((p) => { const font = p.font === undefined ? undefined : fonts[p.font]; return { text: p.text, ...(font ? { font } : {}) }; });
      return { font: own, runs, ...space, ...(st.box ? { box: st.box } : {}), ...(t.mixed || flat ? { mixed: true as const } : {}) };
    };
    // the arrows the browser draws on selects: one is read for each kind of select (its size, border, zoom…), in any colour
    const arrows = new Map<string, ArrowShape>(), missed = new Map<string, number>();
    // (two pictures each: at most half of the time left goes to them, so that a page with many still lands)
    const arrowsEnd = Date.now() + Math.max(0, deadline - Date.now()) / 2;
    let unreadArrows = 0;
    const arrowOf = async (e: WalkEl, color: string): Promise<CapEl["arrow"] | null> => {
      const kind = e.arrow ?? "";
      let shape = arrows.get(kind);
      // (one may be out of view in a scrolled box, where another of its kind is not; not tried for ever)
      if (!shape && Date.now() >= arrowsEnd) unreadArrows++;
      else if (!shape && (missed.get(kind) ?? 0) < 3) {
        const read = await readArrow(context, page, { path: e.path, handle: e.tag === "textarea" }, async (p) => await within(p, deadline, `reading the arrow of a <select> (${o.timeout} ms)`)).catch((err: unknown) => { if (err instanceof CaptureError) throw err; return null; });
        if (read) { if (!read.cut) arrows.set(kind, read); shape = read; } else missed.set(kind, (missed.get(kind) ?? 0) + 1);
      }
      const png = shape && arrowPng(shape, color), k = png && images.made(png);
      if (!shape || !k) return null;
      const size = arrowSize(shape), corner = e.tag === "textarea" ? shape.of : undefined;
      return { image: { file: images.fileOf(k), sha256: k.sha, w: k.w, h: k.h, from: "source", scaleMode: "fill" }, rect: { x: e.rect.x + shape.x + (corner && e.direction !== "rtl" ? e.rect.w - corner.w : 0), y: e.rect.y + shape.y + (corner ? e.rect.h - corner.h : 0), ...size } };
    };
    const borderOf = (s: Record<string, PValue>): CapBorder | null => {
      const from = str(s.strokeFrom);
      const widths = sides(s.borderWidths);
      const color = paint(s.borderColor);
      if (!color || !widths.some((w) => w > 0) || (from !== "border" && from !== "box-shadow" && from !== "outline")) return null;
      const align = str(s.strokeAlign);
      return { widths, color, from, align: align === "outside" || align === "center" ? align : "inside" };
    };
    // the texts in a font the page names itself that Figma does not offer where the browser has it (written as it is), by font
    const namedPicks = new Map<string, { like: string; count: number }>();
    // …and those in a stand-in for the font the browser drew, by that font
    const stoodIn = new Map<string, { as: string; count: number }>();
    /** A text as it is handed over. One in a stand-in font gets the line height the browser drew, where the page's is
     *  `normal`: that of the stand-in is another (Courier New's lines are higher than Courier's), and its lines would end
     *  lower down. A control's: that of its words. */
    const handed = (t: CapText): CapText => {
      // the fonts its characters are written in (capture-spec.ts runsOver): the text's own only where a part that shows is in it
      const inked = (t.runs ?? []).filter((r) => r.text.trim() !== ""), fonts = inked.length ? [...new Set(inked.map((r) => r.font ?? t.font))] : [t.font];
      for (const family of new Set(fonts.filter((f) => f.standsFor === undefined).map((f) => f.family))) {
        const like = standInOf(family), had = namedPicks.get(family);
        if (like === null) continue;
        if (had) had.count++; else namedPicks.set(family, { like, count: 1 });
      }
      for (const [was, as] of new Map(fonts.flatMap((f) => (f.standsFor !== undefined ? [[f.standsFor, f.family] as const] : [])))) {
        const had = stoodIn.get(was);
        if (had) had.count++; else stoodIn.set(was, { as, count: 1 });
      }
      const line = t.control ? (t.words && t.words.lines > 0 ? t.words.h / t.words.lines : 0) : t.rect.h / Math.max(1, t.lines);
      const drawn = (f: CapFont): CapFont => (f.standsFor !== undefined && f.lineHeight === null && line > 0 ? { ...f, lineHeight: line } : f);
      if (drawn(t.font) === t.font && !(t.runs ?? []).some((r) => r.font && drawn(r.font) !== r.font)) return t;
      return { ...t, font: drawn(t.font), ...(t.runs ? { runs: t.runs.map((r) => (r.font ? { ...r, font: drawn(r.font) } : r)) } : {}) };
    };
    /** a text's shadow, as CapText has it */
    const shaded = ({ value, fade }: ReturnType<typeof shadeOf>): Pick<CapText, "effects" | "shade"> => {
      if (value === null) return { shade: "mixed" };
      const { effects, lost } = textShadowsOf(value, fade);
      return { ...(effects.length ? { effects } : {}), ...(lost.length ? { shade: "color" as const } : {}) };
    };
    const runText = (r: WalkRun, parent: WalkEl): CapText => {
      const t: CapText = { kind: "text", text: r.text, rect: r.rect, lines: r.lines, ...(r.unwrapped ? { unwrapped: true as const } : {}), ...(r.room ? { room: r.room } : {}), ...(r.fit ? { fit: r.fit } : {}), ...(r.paints ? { paints: r.paints } : {}), font: fontOf(parent), ...styled(r, parent, r.text), ...(r.spread ? { spread: true } : {}), ...(r.unsure ? { unsure: true } : {}), ...(r.over ? { over: true } : {}), ...(r.hyphen ? { hyphen: true } : {}), ...(r.letter ? { letter: r.letter } : {}), ...(r.cut !== undefined ? { cut: r.cut } : {}), ...shaded(shadeOf(r)) };
      const m = r.marker;
      const item = m ? parent.children.find((c): c is WalkEl => c.kind === "el" && c.path === m.of) : undefined;
      if (!m || !item) return handed(t);
      // a list marker: its item's font, its own colour, never the item's alignment or decoration
      return handed({ ...t, marker: true, font: { ...fontOf(item, false, true), color: m.color || str(styleOf(item).color) || t.font.color, textAlign: "start", textTransform: "none", textDecoration: "none" } });
    };
    // the instances: the component map read in the write direction (code-usage.ts figmaUsageOf)
    // counts by user names: prototype-free records (a component called `constructor` counts from zero)
    const instances: InstanceReport = { count: 0, byComponent: nullProto<number>(), warnings: [], moreWarnings: 0 };
    const namedUnmapped = nullProto<number>();
    const noteInstance = (msg: string): void => { if (instances.warnings.length < MAX_INSTANCE_WARNINGS) instances.warnings.push(msg); else instances.moreWarnings++; };

    /** Whether one sees through what the element paints, where its layer has no colour of its own (one, a see-through one too, is the whole
     *  box to Figma's shadow: measured live). */
    const holesOf = (el: CapEl): SeeThrough => {
      if (el.background !== null && el.image?.from !== "screenshot" && el.backgroundImage?.from !== "screenshot") return null;
      const layers = [...(el.image ? [el.image] : []), ...(el.layers ?? [...(el.backgroundImage ? [el.backgroundImage] : []), ...(el.moreBackgroundImages ?? [])])];
      const said = layers.map((l): SeeThrough => {
        if ("type" in l) return l.stops.some((s) => /^#[0-9a-f]{6}00$/i.test(s.color)) ? "yes" : null;
        const k = images.kept.get(l.sha256), r = el.radius;
        return k ? seeThrough(k, l.scaleMode, el.rect, Array.isArray(r) ? r : [r ?? 0, r ?? 0, r ?? 0, r ?? 0]) : "unread";
      });
      return said.includes(null) || !said.length ? null : said.includes("yes") ? "yes" : "unread";
    };
    const convert = async (e: WalkEl, isRoot: boolean): Promise<CapEl> => {
      const s = styleOf(e);
      const radius = s.borderRadius;
      const border = borderOf(s);
      const look = border ? drawn.get(e.path) : undefined;
      // (shadows and gradients are written, or said with why: `effects`, `layers`, `unwritten`; a text's shadow with the text)
      const dropped = e.dropped.filter((d) => d !== "shadow" && d !== "gradient" && d !== "text-shadow");
      // (an untouched control's border is even, whatever its style says)
      const approximated = (e.approximated ?? []).filter((a) => (/^border-/.test(a) ? border !== null && border.from === "border" && look?.width === undefined : a !== "fieldset-legend" || border !== null));
      const el: CapEl = {
        kind: "el", path: e.path, tag: e.tag, name: e.name, rect: e.rect,
        display: e.display, position: e.position, zIndex: e.zIndex, ...(e.float ? { float: true } : {}), ...(e.lifted ? { lifted: true } : {}), ...(e.sticking ? { sticking: e.sticking } : {}),
        flexDirection: e.flexDirection, flexWrap: e.flexWrap, justifyContent: e.justifyContent, alignItems: e.alignItems, alignSelf: e.alignSelf, flexGrow: e.flexGrow, order: e.order,
        gridColumns: e.gridColumns, gridRows: e.gridRows, gridPlaced: e.gridPlaced, rowGap: e.rowGap, columnGap: e.columnGap,
        padding: sides(s.padding),
        background: isRoot && o.root === null ? null : paint(s.backgroundColor),
        border, ...(look ? { drawn: look } : {}), radius: typeof radius === "number" ? (radius > 0 ? radius : null) : Array.isArray(radius) ? sides(radius) : null,
        opacity: num(s.opacity, 1), clip: e.clip,
        media: e.media, image: null, backgroundImage: null, text: null, dropped, ...(approximated.length ? { approximated } : {}), children: [],
      };
      if (e.component && o.map) {
        const hit = o.map.get(e.component.name);
        if (hit && "entry" in hit) {
          // the props as own keys of a prototype-free record (`__proto__`, `constructor` are props like any other)
          const codeProps = nullProto<string | number | boolean>();
          for (const [k, v] of e.component.props) Object.defineProperty(codeProps, k, { value: v, enumerable: true, writable: true, configurable: true });
          // its slots: the code component each prop holds, set as the swap property's component the map names for it
          const given = nullProto<string>();
          for (const [k, v] of e.component.slots ?? []) Object.defineProperty(given, k, { value: v, enumerable: true, writable: true, configurable: true });
          const u = figmaUsageOf(hit.entry, codeProps, e.component.text, e.component.name, { given, index: o.map });
          el.instance = { component: u.component, props: u.props, name: hit.entry.figma.name };
          // (one in a colour that is not read is there as well)
          const has = (s: { effects: unknown[]; lost: unknown[] }): boolean => s.effects.length + s.lost.length > 0;
          const of = [...(has(shadowsOf(e.boxShadow, ringOf(border))) ? ["shadow" as const] : []), ...(e.dropped.includes("gradient") ? ["gradient" as const] : []), ...(e.component.text.trim() && has(textShadowsOf(e.textShadow)) ? ["text-shadow" as const] : [])];
          if (of.length) el.unwritten = of.map((kind) => ({ kind, why: "instance" }));
          instances.count++;
          instances.byComponent[hit.entry.figma.name] = (instances.byComponent[hit.entry.figma.name] ?? 0) + 1;
          for (const w of u.warnings) noteInstance(`${e.path}: ${w.message}`);
          return el;
        }
      }
      if (e.codeName !== undefined && o.map) {
        const hit = o.map.get(e.codeName);
        if (hit && "ambiguous" in hit) noteInstance(`${e.path}: ${e.codeName} is the code target of ${hit.ambiguous.length} map entries (${hit.ambiguous.slice(0, 3).map((x) => x.figma.name).join(", ")}): captured as plain layers, not an instance; give each its own export in the map`);
        else namedUnmapped[e.codeName] = (namedUnmapped[e.codeName] ?? 0) + 1;
      }
      if (e.text) {
        // the walk's drawn characters when part of the content is not drawn (the measured text counts it), else the measured text
        const text = e.text.drawn ?? str(s.text);
        el.text = { kind: "text", text, rect: e.text.rect, lines: e.text.lines, ...(e.text.unwrapped ? { unwrapped: true as const } : {}), ...(e.text.room ? { room: e.text.room } : {}), ...(e.text.fit ? { fit: e.text.fit } : {}), ...(e.text.paints ? { paints: e.text.paints } : {}), font: fontOf(e), ...styled(e.text, e, text), ...(e.text.unsure ? { unsure: true } : {}), ...(e.text.over ? { over: true } : {}), ...(e.text.cut !== undefined ? { cut: e.text.cut } : {}), ...shaded(shadeOf(e.text)), of: { path: e.path } };
        el.text = el.text.text ? handed(el.text) : null;
      }
      const words = wordsOf.get(e.path);
      if (e.control && e.control.text) el.text = handed({ kind: "text", text: controlText(e.control, e.tag, words), rect: e.rect, lines: 1, font: fontOf(e, e.control.placeholder), control: e.control.multiline ? "lines" : true, ...(e.control.unwrapped ? { unwrapped: true as const } : {}), ...(words ? { words } : {}), ...shaded(controlShade(e)) });
      if (e.arrow !== undefined) { const arrow = await arrowOf(e, str(s.color)); if (arrow) el.arrow = arrow; else el.dropped.push(e.tag === "textarea" ? "resize-handle" : "select-arrow"); }
      // what the element draws itself: an <img> as the page loaded it (else a screenshot), anything else a screenshot
      if (e.media) {
        let k: Kept | null = null, from: CapImage["from"] = "source";
        if (e.media === "img") {
          const a = s.assetIdentity;
          const src = a && typeof a === "object" && !Array.isArray(a) && typeof a.src === "string" ? a.src : e.src ?? "";
          k = await images.source(src);
        }
        if (!k) { k = await images.screenshot(e.path, false); from = "screenshot"; }
        if (k) el.image = { file: images.fileOf(k), sha256: k.sha, w: k.w, h: k.h, from, ...(from === "source" ? fitOf(e.objectFit, k, e.rect) : { scaleMode: "fill" as const }) };
      }
      // (<body>'s are the page's, over the whole canvas, when <html> has none)
      const page = isRoot ? walked.canvas : undefined;
      const back = e.backgrounds && (page ? (page.from === "html" ? backgroundsOf(e.backgrounds, page.body) : backgroundsOf(onCanvas(e.backgrounds, page.edges), e.rect, page.html)) : backgroundsOf(e.backgrounds, e.rect));
      const shot = el.image?.from === "screenshot";
      if (back && !shot) el.unwritten = back.lost.map((why) => ({ kind: "gradient", why }));
      if (e.backgroundImages.length && !e.media) {
        // each url() layer as the page loaded it; one Figma does not take and the element's whole background is a screenshot
        const layers: CapImage[] = [];
        for (const b of e.backgroundImages) {
          const k = await images.source(b.url);
          if (!k) break;
          layers.push({ file: images.fileOf(k), sha256: k.sha, w: k.w, h: k.h, from: "source", ...bgFitOf(b.size, b.repeat, k, e.rect) });
        }
        const [top, ...under] = layers;
        if (top && layers.length === e.backgroundImages.length) {
          el.backgroundImage = top;
          if (under.length) el.moreBackgroundImages = under;
        } else {
          const shot = await images.screenshot(e.path, e.children.length > 0 || e.text !== null);
          if (shot) {
            el.backgroundImage = { file: images.fileOf(shot), sha256: shot.sha, w: shot.w, h: shot.h, from: "screenshot", scaleMode: "fill" };
            // its gradients are in the picture
            delete el.unwritten;
          } else el.dropped.push("image");
        }
      }
      if (back && !shot && el.backgroundImage?.from !== "screenshot" && back.layers.some(isGradientLayer)) {
        const pictures = [...(el.backgroundImage ? [el.backgroundImage] : []), ...(el.moreBackgroundImages ?? [])];
        el.layers = back.layers.flatMap((l) => { const p = isGradientLayer(l) ? l : pictures.shift(); return p ? [p] : []; });
        el.layers.push(...pictures);
        if (back.approx.length) el.approximated = [...(el.approximated ?? []), ...back.approx];
      }
      if ((shot || el.backgroundImage?.from === "screenshot") && (e.backgrounds || e.boxShadow !== undefined)) el.pictured = true;
      if (e.boxShadow !== undefined) {
        // (a ring outside an element that is a picture is no stroke of it)
        const { effects, lost, overRing } = shadowsOf(e.boxShadow, el.image?.from === "screenshot" || el.backgroundImage?.from === "screenshot" ? null : ringOf(border));
        if (effects.length) el.effects = effects;
        if (overRing) el.overRing = true;
        if (e.insetBorder) el.insetBorder = e.insetBorder;
        const holes = effects.some((s) => s.type === "drop_shadow") ? holesOf(el) : null;
        if (holes) el.seeThrough = holes;
        if (lost.length) el.unwritten = [...(el.unwritten ?? []), ...lost.map((why) => ({ kind: "shadow" as const, why }))];
      }
      // (a picture made of the element has it)
      if (e.oddPicture && !e.media && el.backgroundImage?.from !== "screenshot" && !el.dropped.includes("image")) el.dropped.push("image");
      if (!el.unwritten?.length) delete el.unwritten;
      let run = 0;
      for (const c of e.children) el.children.push(c.kind === "el" ? await convert(c, false) : { ...runText(c, e), of: { path: e.path, run: run++ } });
      return el;
    };
    const root = await convert(walked.root, true);
    for (const [was, { as, count }] of stoodIn) notes.push(`${count} text(s) ask for a generic font family only and are drawn in ${was}, which Figma does not offer: written in ${as} (the same letter widths, so the lines break as on the page; its strokes are lighter) and counted as approximated (generic-font)${passedOver.size ? `; the browser has none of ${[...passedOver].slice(0, 5).map((f) => `"${f}"`).join(", ")}, named before the generic family` : ""}. A file without ${as} refuses the write: ${as} is the font to enable then, not ${was}`);
    for (const [family, { like, count }] of namedPicks) notes.push(`${count} text(s) are in ${family}, a font the page names itself: written in ${family}, never in another. Figma does not offer ${family} where the browser has it (on a Mac), so figma_write refuses this screen unless the file has that font, and there is none to install — name a font Figma has in the page's CSS (${like} has the same letter widths) or the generic family alone, then capture again`);
    if (unreadArrows) notes.push(`${unreadArrows} arrow(s) of a <select> or resize handle(s) of a <textarea> were not read, to keep within --timeout: counted as dropped (a longer --timeout reads them)`);
    // a read that ran past --timeout is refused, whatever it collected on the way
    const late = pastDeadline(deadline, `reading the page at ${width} px (${o.timeout} ms)`);
    if (late) throw late;
    const htmlBg = paint(byPathM.get("page:" + walked.htmlPath)?.styles.backgroundColor);
    const bodyBg = walked.bodyPath ? paint(byPathM.get("page:" + walked.bodyPath)?.styles.backgroundColor) : null;
    // under a root that paints none of its own: what the page shows there, as the check of the written screen reads it
    const behind = byPathM.get(o.root === null ? "page:" + walked.htmlPath : walked.root.path)?.styles.paintedBy;
    const shownBg = behind !== null && typeof behind === "object" && !Array.isArray(behind) ? paint(behind.backgroundColor) : null;
    // <html> and <body> each with a background (<html>'s is the page's, and <body> a box on it), or a <body> with a border: a
    // layer for each
    const box = byPathM.get("page:" + (walked.bodyPath ?? ""))?.styles, at = box ? { x: num(box.x) + rootRect.x, y: num(box.y) + rootRect.y, w: num(box.width), h: num(box.height) } : null;
    // (a gradient of <html>'s, or of <body>'s on its behalf, is on the page's own layer)
    const canvas = walked.canvas, ownHtml = canvas?.from === "html", htmlBack = canvas?.backgrounds && backgroundsOf(canvas.backgrounds, root.rect, canvas.html);
    const onPage: Pick<CapEl, "layers" | "unwritten"> = { ...(htmlBack?.layers.some(isGradientLayer) ? { layers: htmlBack.layers.filter(isGradientLayer) } : {}), ...(htmlBack?.lost.length ? { unwritten: htmlBack.lost.map((why) => ({ kind: "gradient" as const, why })) } : {}) };
    const { layers, unwritten: _unwritten, effects: _effects, ...bare } = root, { layers: _layers, ...own } = root, bodyPaints = ownHtml && (bodyBg !== null || layers !== undefined || root.backgroundImage !== null);
    // (a picture of <html>'s beside its gradient)
    const htmlDropped = htmlBack && (canvas?.oddPicture || htmlBack.layers.some((l) => !isGradientLayer(l))) ? ["image"] : [], htmlApprox = htmlBack?.approx.length ? { approximated: htmlBack.approx } : {};
    const onHtml: CapEl | null = o.root === null && ((htmlBg !== null && bodyBg !== null && htmlBg !== bodyBg) || root.border !== null || bodyPaints) && at && at.w > 0 && at.h > 0 && !root.instance
      ? { ...bare, path: walked.htmlPath, tag: "html", name: "html", display: "block", padding: [0, 0, 0, 0], background: null, border: null, radius: null, opacity: 1, image: null, backgroundImage: null, text: null, dropped: htmlDropped,
        ...(canvas ? (ownHtml ? { ...onPage, ...htmlApprox } : layers ? { layers } : {}) : {}),
        children: [{ ...(canvas && !ownHtml && layers ? { ...own, backgroundImage: null, moreBackgroundImages: [] } : root), rect: at, background: bodyBg, clip: false }] } : null;
    if (!onHtml && ownHtml) Object.assign(root, onPage, htmlApprox, { dropped: [...root.dropped, ...htmlDropped] });
    const doc: CaptureDoc = { name: o.name, width, url: o.url, document: o.root === null, background: ownHtml ? htmlBg : shownBg ?? htmlBg ?? bodyBg, root: onHtml ?? root };
    const r = captureSpec(doc);
    if (!r.ok) throw new CaptureError(`${r.error} — capture part of the page with --root <selector> (a section, the main column)`, 5);
    for (const [kind, by] of Object.entries(r.why)) {
      const n = r.stats.dropped[kind]?.count ?? 0;
      notes.push(`${kind.replace("-", " ")} not written on ${n} element(s): ${Object.entries(by).map(([w, c]) => `${w} (${c})`).join("; ")}`);
    }
    // (a fitted shadow draws as the page's, so nothing counts it; its numbers are no longer the CSS's, which is all the write's binding has to go by)
    if (r.fits.length) notes.push(`${r.fits.length} layer(s) have a shadow beside a border or ring written with another spread than the page's CSS, so that Figma draws the page's: such a shadow no longer has the numbers of an effect style of the file made from that CSS, so figma_write binds it to none and counts it under unbound`);
    const ids = new Map<string, string>([...images.kept.values()].map((k) => [images.fileOf(k), k.sha]));
    const problems = checkCaptured(r.spec, (f) => ids.get(f) ?? null);
    if (problems.length) throw new Error(`the spec for ${width} px fails the tree spec's own check — a bug in the capture, nothing written:\n${problems.slice(0, 10).join("\n")}`);
    for (const c of r.candidates) {
      const bad = checkCaptured(c.spec, (f) => ids.get(f) ?? null);
      if (bad.length) throw new Error(`the candidate component ${c.name} for ${width} px fails the tree spec's own check — a bug in the capture, nothing written:\n${bad.slice(0, 10).join("\n")}`);
    }
    // the whole document's root is the document: <html>, at the page's origin and (the verify probe measures it so) the
    // canvas, at least the viewport — not the <body> it was walked from
    const paths = o.root === null ? [walked.htmlPath, ...r.paths.slice(1)] : r.paths;
    return { doc, spec: r.spec, paths, textOf: r.textOf, shots: r.shots, fits: r.fits, walk, stats: r.stats, images: [...images.kept.values()], skipped: walked.skipped, notes, outRel: o.outRel, instances, namedUnmapped, candidates: r.candidates };
  } finally {
    // bounded too: a page stuck in a script must not keep the capture from returning
    await within(context.close(), Date.now() + CLOSE_MS, "closing the page").catch(() => undefined);
  }
}

/** Which of `paths` are, on the page as it is now, controls the browser draws otherwise than their style says, each with what
 *  that depends on; null when the page could not be read. */
async function stillDrawn(o: { project: string; browserPath: string | undefined; timeout: number }, at: { url: string; map: PageMap }, paths: string[]): Promise<Map<string, string> | null> {
  const res = resolvePlaywright(o.project);
  if (!res.ok) return null;
  const launched = await launch(res, o.project, o.browserPath);
  if ("error" in launched) return null;
  try {
    const context = await launched.browser.newContext(contextOptions(at.map.viewport));
    await context.addInitScript({ content: INIT_SCRIPT });
    const page = await context.newPage();
    page.setDefaultTimeout(o.timeout);
    await settle(page, at.url, at.map.ready, o.timeout);
    const found = await within(page.evaluate(drawnControls, paths), Date.now() + o.timeout, "reading which controls the browser draws itself");
    return new Map(found.map((u) => [u.path, u.key]));
  } catch { return null; } finally {
    await within(launched.browser.close(), Date.now() + CLOSE_MS, "closing the browser").catch(() => undefined);
  }
}

/** The first line of stdout: per width what was captured, and how much was not captured as it is on the page. */
export function summaryLine(name: string, results: readonly WidthResult[], fonts: number, reportRel: string): string {
  const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, n) => a + n, 0);
  const total = (o: CaptureStats["dropped"]): number => Object.values(o).reduce((a, t) => a + t.count, 0);
  const per = results.map((r) => `${r.doc.width}: ${r.stats.nodes} nodes (${r.stats.frames} frames, ${r.stats.texts} texts, ${r.stats.instances} instances, ${r.stats.images} images, ${r.candidates.length} candidate components; ${sum(r.skipped)} skipped, ${total(r.stats.dropped)} dropped, ${total(r.stats.approximated)} approximated)`).join(" · ");
  return `${TOOL}: ${name} — ${per}; ${fonts} font${fonts === 1 ? "" : "s"} → ${reportRel}`;
}

// ---------------------------------------------------------------- the CLI
export async function main(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) { console.log(USAGE); return 0; }
  if (!argv.length) { console.error(USAGE); return 2; }
  const OPTIONS = {
    url: { type: "string" }, width: { type: "string" }, height: { type: "string" }, root: { type: "string" }, name: { type: "string" },
    out: { type: "string" }, project: { type: "string" }, ready: { type: "string" }, timeout: { type: "string" }, "browser-path": { type: "string" },
    map: { type: "string" }, "no-instances": { type: "boolean" }, "no-bind": { type: "boolean" },
    check: { type: "boolean" }, verify: { type: "string" }, help: { type: "boolean", short: "h" },
  } as const;
  const { values: f } = cliParse(TOOL, argv, OPTIONS, USAGE, 2, (args) => parseArgs({ args, options: OPTIONS, allowPositionals: false }));
  const usage = (msg: string): number => { console.error(`${TOOL}: ${msg}\n${USAGE}`); return 2; };
  const project = path.resolve(f.project ?? ".");
  if (!fs.existsSync(project) || !fs.statSync(project).isDirectory()) return usage(`--project ${project} is not a directory`);
  const timeout = f.timeout === undefined ? 30_000 : Number(f.timeout);
  if (!Number.isFinite(timeout) || timeout <= 0) return usage("--timeout must be a positive number of milliseconds");
  if (f.check) {
    for (const k of ["url", "width", "height", "root", "name", "out", "ready", "map", "no-instances", "no-bind", "verify"] as const) if (f[k] !== undefined) return usage(`--${k} does not apply to --check`);
  } else if (f.verify !== undefined) {
    for (const k of ["height", "root", "ready", "map", "no-instances", "no-bind"] as const) if (f[k] !== undefined) return usage(`--${k} does not apply to --verify (the capture's page map says how the page was opened)`);
    const vWidth = f.width === undefined ? undefined : Number(f.width);
    if (vWidth !== undefined && !(f.width !== undefined && /^\d+$/.test(f.width) && vWidth >= 100 && vWidth <= 4096)) return usage(`--width with --verify is the one width the screen was captured at (100 to 4096 px), got '${f.width ?? ""}'`);
    if (f.verify.trim() === "") return usage("--verify must name the written screen's export");
    if (f.name !== undefined && !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(f.name)) return usage(`--name must be letters, digits, . _ - (at most 80, starting with a letter or digit), got '${f.name}'`);
    const vOut = path.resolve(project, f.out ?? path.join("design", "capture"));
    const vOutRel = path.relative(project, vOut).split(path.sep).join("/");
    if (vOutRel === "" || vOutRel.startsWith("..") || path.isAbsolute(vOutRel)) return usage(`--out must be a directory inside --project (${project})`);
    return await verifyCapture({ project, stillDrawn: (at, paths) => stillDrawn({ project, browserPath: f["browser-path"], timeout }, at, paths), exportFile: f.verify, outRel: vOutRel, name: f.name, width: vWidth, url: f.url, timeout, browserPath: f["browser-path"], tool: TOOL,
      escapes: (files, dirs) => outputEscape(project, [vOut, ...(dirs ?? [])], files) });
  } else if (!f.url) return usage("--url is required");
  const widths = (f.width ?? "1280").split(",").map((w) => w.trim());
  if (!widths.every((w) => /^\d+$/.test(w) && Number(w) >= 100 && Number(w) <= 4096)) return usage(`--width must be one width or a comma list, each a whole number of px from 100 to 4096 (got '${f.width ?? ""}')`);
  const widthList = [...new Set(widths.map(Number))];
  const height = f.height === undefined ? 800 : Number(f.height);
  if (!Number.isInteger(height) || height < 100 || height > 4096) return usage("--height must be a whole number of px from 100 to 4096");
  if (f.ready !== undefined && f.ready.trim() === "") return usage("--ready must be a selector or none");
  if (f.root !== undefined && f.root.trim() === "") return usage("--root must be a CSS selector");
  const name = f.name ?? nameFromUrl(f.url ?? "");
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(name)) return usage(`--name must be letters, digits, . _ - (at most 80, starting with a letter or digit), got '${name}'`);
  const outAbs = path.resolve(project, f.out ?? path.join("design", "capture"));
  const outRel = path.relative(project, outAbs).split(path.sep).join("/");
  if (outRel === "" || outRel.startsWith("..") || path.isAbsolute(outRel)) return usage(`--out must be a directory inside --project (${project}), where the MCP server reads it from`);
  // inside on disk too, checked before anything is captured (the image files once they are known, before any is written)
  const fileOf = (rel: string): string => path.join(project, ...rel.split("/"));
  const specRel = (w: number): string => `${outRel}/${name}@${w}.json`;
  const pageMapRel = (w: number): string => `${outRel}/${name}@${w}.paths.json`;
  const reportRel = `${outRel}/${name}.capture.json`;
  const outDirs = [outAbs, path.join(outAbs, "images")];
  const escaped = f.check ? null : outputEscape(project, outDirs, [...widthList.flatMap((w) => [fileOf(specRel(w)), fileOf(pageMapRel(w))]), fileOf(reportRel)]);
  if (escaped !== null) return usage(`--out must stay inside --project on disk: ${escaped} — nothing written`);
  let url = f.url ?? "";
  if (!f.check && !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    // a path on disk: as a file: URL
    const file = path.resolve(url);
    if (!fs.existsSync(file)) return usage(`--url ${url} is not a URL, and no file is there`);
    url = "file://" + file.split(path.sep).join("/").replace(/^([A-Za-z]):/, "/$1:");
  }

  if (f.map !== undefined && f["no-instances"]) return usage("--map and --no-instances: give one (--no-instances reads no component)");
  // The component map, read in the write direction: --map, else the project's own (design/, then the legacy root file).
  let map: CodeIndex | null = null;
  let mapRel: string | null = null;
  if (!f.check && !f["no-instances"]) {
    const found = findMapFile(project);
    const file = f.map !== undefined ? path.resolve(project, f.map) : found.missing ? null : found.file;
    if (file !== null) {
      if (!fs.existsSync(file)) return usage(`--map ${f.map ?? file} is not a file`);
      const m = readJson(file, isCodeConnectMap);
      if (!("doc" in m)) return usage(`cannot read the component map ${file}: ${m.error}`);
      map = mapEntriesByCode(m.doc);
      mapRel = path.relative(project, file).split(path.sep).join("/");
    }
  }

  const browserPath = f["browser-path"];
  if (browserPath !== undefined) { const bad = browserPathError(browserPath); if (bad !== null) return rendererUnavailable(bad, null, TOOL, "captured or written"); }
  const res = resolvePlaywright(project);
  if (!res.ok) return rendererUnavailable(res.reason, res.hint, TOOL, "captured or written");
  const launched = await launch(res, project, browserPath);
  if ("error" in launched) return rendererUnavailable(launched.error, launched.hint, TOOL, "captured or written");
  const browser = launched.browser;
  const results: WidthResult[] = [];
  const budget = new ImageBudget();
  try {
    if (f.check) {
      console.log(`ok  ${res.pkg} ${res.version} (from ${path.relative(project, res.file) || res.file}) · chromium ${browser.version()}${browserPath !== undefined ? ` (--browser-path ${browserPath})` : ""} — ready to capture`);
      return 0;
    }
    const ready = f.ready === undefined || f.ready === "none" ? null : f.ready;
    for (const w of widthList) results.push(await captureWidth(browser, w, { url, name, root: f.root ?? null, height, ready, timeout, outRel, budget, map }));
  } catch (e) {
    if (e instanceof CaptureError) { console.error(`${TOOL}: ${e.message} — nothing written.`); return e.exit; }
    if (pwErrorKind(e) === "gone") { console.error(`${TOOL}: the page or browser closed or crashed (${firstLine(e)}) — nothing written. Run again; if it recurs, run --check.`); return 4; }
    if (pwErrorKind(e) === "timeout") { console.error(`${TOOL}: timed out — ${firstLine(e)} — nothing written.`); return 4; }
    throw e;
  } finally {
    await within(browser.close(), Date.now() + CLOSE_MS, "closing the browser").catch(() => undefined);
  }

  // every width converted: write the images, the specs, the report — once the files are checked again, all of them
  const images = new Map<string, Kept>();
  for (const r of results) for (const k of r.images) images.set(r.outRel + "/images/" + k.sha + "." + k.ext, k);
  // bind: the file's variables and text styles that equal a raw value are bound when the spec lands (bind-values.ts)
  const ops = results.map((r) => ({ op: "createTree", treeFile: specRel(r.doc.width), ...(f["no-bind"] ? {} : { bind: true }) }));
  const candidateRel = (w: number, c: Candidate): string => `${outRel}/${name}@${w}.candidates/${c.slug}.tree.json`;
  const candidateDirs = results.map((r) => path.join(outAbs, `${name}@${r.doc.width}.candidates`));
  const candidateFiles = results.flatMap((r) => r.candidates.map((c) => candidateRel(r.doc.width, c)));
  const late = outputEscape(project, [...outDirs, ...candidateDirs], [...[...images.keys(), ...ops.map((o) => o.treeFile), ...results.map((r) => pageMapRel(r.doc.width)), ...candidateFiles, reportRel].map(fileOf)]);
  if (late !== null) return usage(`--out must stay inside --project on disk: ${late} — nothing written`);
  fs.mkdirSync(path.join(outAbs, "images"), { recursive: true });
  for (const [rel, k] of images) if (!fs.existsSync(fileOf(rel))) writeFileAtomic(fileOf(rel), k.bytes);
  const imageFiles = new Set(images.keys());
  results.forEach((r, i) => writeFileAtomic(fileOf(ops[i]?.treeFile ?? ""), JSON.stringify(r.spec, null, 1) + "\n"));
  // each width's page map: which element each node of its spec was made from, and how the page was opened (--verify)
  const readySel = f.ready === undefined || f.ready === "none" ? null : f.ready;
  results.forEach((r, i) => {
    const pm: PageMap = { schema: PAGE_MAP_SCHEMA, name, width: r.doc.width, spec: ops[i]?.treeFile ?? "", url, root: f.root ?? null, ready: readySel,
      viewport: { w: r.doc.width, h: height }, paints: true, ...(Object.keys(lostOf(r.stats)).length ? { lost: lostOf(r.stats) } : {}), walk: r.walk, tree: pageMapTree(r.spec, r.paths, drawnButtons(r.doc.root), r.textOf, r.shots, r.fits) };
    writeFileAtomic(fileOf(pageMapRel(r.doc.width)), JSON.stringify(pm) + "\n");
  });
  // each width's candidate components, in a directory of their own: one an earlier capture wrote is not left beside them
  results.forEach((r, i) => {
    const dirAbs = candidateDirs[i] ?? "";
    for (const old of fs.existsSync(dirAbs) ? fs.readdirSync(dirAbs) : []) if (old.endsWith(".tree.json")) fs.rmSync(path.join(dirAbs, old), { force: true });
    if (!r.candidates.length) return;
    fs.mkdirSync(dirAbs, { recursive: true });
    for (const c of r.candidates) writeFileAtomic(fileOf(candidateRel(r.doc.width, c)), JSON.stringify(c.spec, null, 1) + "\n");
  });
  const fonts: Array<{ family: string; style: string }> = [];
  for (const r of results) for (const ft of r.stats.fonts) if (!fonts.some((x) => x.family === ft.family && x.style === ft.style)) fonts.push(ft);
  const report = {
    url: f.url, name,
    fonts,
    fontsNote: "every family and style the specs use; a font the Figma file lacks is refused when the spec lands (with the closest names it has), never swapped"
      // (the one font written in another's place: said only where it is)
      + (results.some((r) => r.stats.approximated["generic-font"]) ? " — but for text that asks for a generic CSS family only (monospace) and that the browser draws in a font Figma does not offer (Courier, on a Mac): it is written in the font of the same letter widths that Figma has (Courier New) and counted under approximated as generic-font; a font the page names itself is never written as another" : ""),
    map: mapRel,
    widths: results.map((r, i) => ({
      width: r.doc.width, height: r.doc.root.rect.h, spec: ops[i]?.treeFile, pageMap: pageMapRel(r.doc.width),
      nodes: r.stats.nodes, frames: r.stats.frames, texts: r.stats.texts, images: r.stats.images, depth: r.stats.depth,
      fonts: r.stats.fonts, dropped: r.stats.dropped, approximated: r.stats.approximated, skipped: r.skipped, notes: r.notes,
      instances: { count: r.instances.count, byComponent: r.instances.byComponent, warnings: r.instances.warnings, ...(r.instances.moreWarnings ? { moreWarnings: r.instances.moreWarnings } : {}) },
      namedUnmapped: r.namedUnmapped,
      candidates: r.candidates.map((c) => ({ name: c.name, count: c.count, nodes: c.nodes, paths: c.paths, specFile: candidateRel(r.doc.width, c) })),
    })),
    candidatesNote: CANDIDATES_NOTE,
    images: [...imageFiles],
    notWritten: "a gradient that Figma cannot draw (one that repeats, is tiled, stays with the window or is in the letters of a text) and the shadow of a box that paints nothing (each width's notes say how many of which), pseudo-element content (::before/::after), transforms and filters, and a button label, a select's arrow or a textarea's resize handle that could not be read: not captured",
    ops,
  };
  writeFileAtomic(fileOf(reportRel), JSON.stringify(report, null, 2) + "\n");
  console.log(summaryLine(name, results, fonts.length, reportRel));
  console.log(JSON.stringify({ ops }));
  return 0;
}

if (import.meta.main) runCli(main, { name: TOOL, errorLine: (e) => `${TOOL}: ${errMsg(e)}` });

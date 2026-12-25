#!/usr/bin/env -S bun --no-install --no-env-file
// seed-components — pre-populate design/components.json from Code Connect files in the codebase.
//
// Code Connect files ARE the Figma-component -> code-component mapping you'd otherwise hand-author,
// and they're plain source files, so reading them is FREE (no MCP, no REST, no paid plan). This turns
// components.json from fully hand-authored into mostly-generated; you only fill prop maps by hand.
//
// It recognizes all four shapes Code Connect uses:
//   1) Template files (.figma.js/.ts) — `// url=` + `// component=` + `// source=` header comments
//      (the format the current Figma CLI/MCP emit; gives component + source DIRECTLY, most reliable).
//   2) Legacy React    — `figma.connect(Component, "https://…node-id=1-2", {…})`.
//   3) SwiftUI/Compose — `FigmaConnect` with `let component = Button.self` / `component = Button::class`.
//   4) Batch files (.figma.batch.json) — many components through one template (code-connect-batch.ts).
//
// Usage:
//   dtwin seed [codeRoot=.] [outDir=design] [--dry-run]              (routed by figma-pull.ts)
//   bun bridge/src/seed-components.ts [codeRoot=.] [outDir=design] [--dry-run]    (the same, run directly)
//
// Merges into design/components.json fill-missing-only (never clobbers hand-authored fields) and, for
// forms that carry only a node-id, resolves it to the Figma component NAME via the export's design-system.json
// (design/export/, or design/ itself on the older flat layout).

import fs from "node:fs";
import path from "node:path";
import { ID, parseNodeId } from "./node-id.ts";
import { ifDefined, isRecord, nullProto } from "./json-util.ts";
import { exportInDesignDir, readComponentCatalog } from "./export-reader.ts";
import { writeJsonLike } from "./json-file.ts";
import { errCode, errMsg } from "./errmsg.ts";
import { BATCH_EXT, readBatchFile, templateHeader } from "./code-connect-batch.ts";
import { exitCli, runCli } from "./stdio.ts";
import { SEED_HELP } from "./verbs.ts"; // the one help text, shared with `dtwin seed --help`

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", "out", "vendor", "Pods", ".build"]);
const CODE_EXT = /\.(tsx?|jsx?|mjs|cjs|swift|kt|kts)$/;

// Hoisted: extractMappings runs once per candidate file and `walk` enumerates the whole repo tree, so
// building these per call recompiled three regexes thousands of times. Safe to share — every one is
// driven by a `while ((m = re.exec(text)))` loop that runs until exec returns null, which resets
// lastIndex to 0.
const URL_COMMENT_RE = new RegExp("\\/\\/\\s*url=(\\S*node-id=" + ID + "\\S*)", "g");
const JS_CONNECT_RE = new RegExp("figma\\.connect\\(\\s*([A-Za-z0-9_$.]+)?\\s*,?\\s*[\"'`]([^\"'`]*node-id=" + ID + "[^\"'`]*)[\"'`]", "g");
const NATIVE_URL_RE = new RegExp("[\"'`]([^\"'`]*node-id=" + ID + "[^\"'`]*)[\"'`]", "g");
const NATIVE_COMP_RE = /component\s*=\s*([A-Za-z0-9_]+)\s*(?:\.self|::class)/g;

/** How many files (or mappings) a warning lists before it only counts the rest. */
const LISTED = 10;

// isCodeConnect sees each source file of the project, so no pattern below may go back over a long line, or a run of
// blank ones, from every place it could start.
/** Comments and string literals; one that never closes runs to the end of the file (a plain string: of its line). */
const NOT_CODE_RE = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|`(?:\\[\s\S]|[^`\\])*(?:`|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/g;
const FIGMA_MODULE_RE = /^["'](?:@figma\/code-connect(?:\/[^"']*)?|figma)["']$/;
/** An import (or require) of Figma's Code Connect module; a `}` line ends an import written over several lines. */
const FIGMA_IMPORT_RE = /^[ \t]*(?:import\b[^"'\n]*|\}[ \t]*from[ \t]*|(?:const|let|var)\b[^"'\n]*\brequire\([ \t]*)["'][^"'\n]+["']/m;
const KOTLIN_RE = /^[ \t]*@FigmaConnect[ \t]*\(/m;
const SWIFT_TYPE_RE = /^[ \t]*(?:(?:public|internal|private|fileprivate|final)[ \t]+)*(?:struct|class|enum|extension)[ \t]+\w/;

/** The same for Swift and Kotlin, whose long strings are in triple quotes. */
const NOT_NATIVE_CODE_RE = /"""[\s\S]*?(?:"""|$)|\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"?/g;

/** `struct X: FigmaConnect` on one line; the wrapper's own name may hold the word too (`struct TagFigmaConnect: …`). */
function isSwiftConnect(line: string): boolean {
  const colon = line.indexOf(":");
  return colon > 0 && SWIFT_TYPE_RE.test(line.slice(0, colon)) && /\bFigmaConnect\b/.test(line.slice(colon + 1).split("{", 1)[0] ?? "");
}

/** True when a file no mapping came out of is Code Connect all the same, so the run has to say it was not understood.
 *  Stricter than the gate in run(): code that only mentions Code Connect or links to a Figma layer is no such file. */
function isCodeConnect(name: string, text: string): boolean {
  if (/\.(?:swift|kts?)$/.test(name)) {
    if (!text.includes("FigmaConnect")) return false;
    const native = text.replace(NOT_NATIVE_CODE_RE, "");
    return name.endsWith(".swift") ? native.split("\n").some(isSwiftConnect) : KOTLIN_RE.test(native);
  }
  // a template is known by its name (a batch template has another one: readBatchFile reads it), a call by itself
  const template = /\.figma(?:\.template)?\.[tj]sx?$/.test(name);
  if (!template && !text.includes("figma.connect")) return false;
  const header = template ? templateHeader(text) : {};
  if (header.url) return true;
  // the code alone: the only strings left are the names of Figma's own modules, for the import
  const code = text.replace(NOT_CODE_RE, (s) => (FIGMA_MODULE_RE.test(s) ? s : ""));
  const imported = FIGMA_IMPORT_RE.test(code);
  if (imported && /\bfigma\.connect\s*\(/.test(code)) return true;
  // Figma Make's property definitions are named like templates; Figma's CLI skips them too
  return template && !text.includes("codeProperties") && (imported || !!header.component || !!header.source);
}

function walk(dir: string, hits: string[]): void {
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(full, hits);
    } else if (CODE_EXT.test(e.name) || BATCH_EXT.test(e.name)) {
      hits.push(full);
    }
  }
}

/** One Code Connect mapping found in a source file. */
// `| undefined`: an optional regex capture (JS_CONNECT_RE's identifier) or a `(match || [])[1]` read is
// assigned straight in; every reader tests these fields for truthiness, so undefined and absent read alike.
// `name` is what the entry is filed under when the export does not name the node (default: the identifier).
interface Mapping { identifier?: string | undefined; name?: string | undefined; url: string; source?: string | undefined }

// Extract { identifier?, url, source? } mappings from one file's text, across all three shapes.
function extractMappings(text: string): Mapping[] {
  const out: Mapping[] = [];
  const seen = new Set<string>();
  const push = (o: Mapping) => { if (o.url && !seen.has(o.url)) { seen.add(o.url); out.push(o); } };

  // 1) Template files: header comments. `url=` may be a placeholder (documentUrlSubstitutions),
  //    so key off node-id, not scheme. component/source are declared right there — no name lookup needed.
  let m: RegExpExecArray | null;
  while ((m = URL_COMMENT_RE.exec(text))) {
    const win = text.slice(Math.max(0, m.index - 600), m.index + 600); // comments cluster together
    const comp = (win.match(/\/\/\s*component=([^\s]+)/) || [])[1];
    const src = (win.match(/\/\/\s*source=([^\s]+)/) || [])[1];
    const url = m[1];
    if (url === undefined) continue; // cannot happen: group 1 is not optional, so a match always sets it
    push({ identifier: comp, url, source: src });
  }

  // 2) Legacy React call form.
  while ((m = JS_CONNECT_RE.exec(text))) {
    const url = m[2];
    if (url === undefined) continue; // cannot happen: group 2 is not optional (group 1, the identifier, is)
    push({ identifier: m[1], url });
  }

  // 3) SwiftUI / Compose: the real component is `component = X.self` / `X::class`, NOT the wrapper type.
  if (/FigmaConnect/.test(text)) {
    const comps: Array<{ name: string; index: number }> = [];
    let c: RegExpExecArray | null;
    while ((c = NATIVE_COMP_RE.exec(text))) {
      const name = c[1];
      if (name !== undefined) comps.push({ name, index: c.index }); // always set: group 1 is not optional
    }
    while ((m = NATIVE_URL_RE.exec(text))) {
      // nearest `component = X.self` to this URL; fall back to the enclosing type name.
      let best: string | undefined, bestD = Infinity;
      for (const cc of comps) { const d = Math.abs(cc.index - m.index); if (d < bestD) { bestD = d; best = cc.name; } }
      if (!best) {
        const before = text.slice(Math.max(0, m.index - 500), m.index);
        const t = (before.match(/(?:struct|class|object)\s+([A-Za-z0-9_]+)/g) || []).pop();
        if (t) best = t.split(/\s+/).pop();
      }
      const url = m[1];
      if (url === undefined) continue; // cannot happen: group 1 is not optional
      push({ ...ifDefined("identifier", best), url });
    }
  }
  return out;
}

/** Ends the run without writing: a person wrote the map's `import` and `props`, and writing over it would lose them. */
function refuseMap(file: string, why: string, fix: string): never {
  console.error(`[seed-components] error: ${file} ${why}. Nothing was written, so your own entries are safe: ${fix}, then run this again`);
  exitCli(2);
}

/** What a value that should have been an object is, in a person's words. */
function kindOf(value: unknown): string {
  if (typeof value === "string") return "text";
  return Array.isArray(value) ? "a list" : `${typeof value === "number" ? "the number " : ""}${String(value)}`;
}

/** The map's bytes; null when there is no such file. One that is there but cannot be read ends the run. */
function mapBytes(file: string): Buffer | null {
  try { return fs.readFileSync(file); } catch (e) {
    return errCode(e) === "ENOENT" ? null : refuseMap(file, `could not be read (${errMsg(e)})`, "fix the file or move it aside");
  }
}

/** The map to merge into, from its bytes (empty when there is no file yet). One that cannot be used ends the run. */
function parseMap(file: string, bytes: Buffer | null): Record<string, ComponentsEntry | undefined> {
  if (!bytes) return {};
  let text: string, map: unknown;
  // fatal: in another encoding the JSON can still parse, with every letter it does not know replaced. Drops a BOM.
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return refuseMap(file, "is not UTF-8 text", "save it as UTF-8"); }
  try { map = JSON.parse(text) as unknown; } catch (e) { return refuseMap(file, `is not valid JSON — ${errMsg(e)}`, "fix the file or move it aside"); }
  return isRecord(map) ? map as Record<string, ComponentsEntry | undefined> : refuseMap(file, "is not a JSON object of components by name", "fix the file or move it aside");
}

// id -> component name, from an existing export (optional; only needed for Code Connect forms that
// give a node-id URL but no component identifier).
//
// The catalog is export-reader.ts readComponentCatalog's — design-system.json's `files.componentsLocal` pointer (inside
// the export only), else the inline components[] of an export from before the design-system split — so a node-id-only
// mapping is never silently dropped because the slim manifest has no `components` of its own (the silent-wrong-answer
// failure design-to-code/catalog-input.ts exists to prevent). The export is the one the design dir holds (design/export,
// or design/ itself on the older flat layout). `problem` is why an export that IS there could not be read (none when
// nothing is exported); only a row whose `id` AND `name` are strings can be a lookup entry.
function loadIdToName(designDir: string): { idToName: Map<string, string>; problem: string | null } {
  const idToName = new Map<string, string>();
  const catalog = readComponentCatalog(exportInDesignDir(designDir));
  if ("error" in catalog) return { idToName, problem: catalog.missing ? null : catalog.error };
  for (const c of catalog.components) {
    if (!isRecord(c)) continue;
    const { id, name } = c;
    if (typeof id === "string" && id && typeof name === "string") idToName.set(id, name);
  }
  return { idToName, problem: null };
}

/** One components.json entry (hand-authored or seeded). */
export interface ComponentsEntry { component?: unknown; source?: unknown; nodeId?: unknown; import?: unknown; props?: unknown }

interface SeedOptions { codeRoot: string; outDir: string; dryRun: boolean }

// argv is everything AFTER the command: `process.argv.slice(2)` when run directly, `argv.slice(1)` of
// `dtwin seed …`. Positions are unchanged from the original script: [codeRoot=.] [outDir=design], with
// an empty string falling back to the default exactly as `argv[n] || default` always did. A help probe
// wins over everything else and has no side effects; an unknown flag is refused instead of being taken
// as a codeRoot spelled `--something`.
export function main(argv: string[]): void {
  if (argv.some((a) => a === "--help" || a === "-h")) {
    console.log(SEED_HELP);
    exitCli(0);
  }
  let dryRun = false;
  const positional: string[] = [];
  for (const a of argv) {
    if (a === "--dry-run") dryRun = true;
    else if (a.startsWith("-") && a !== "-") {
      console.error(`[seed-components] error: unknown flag ${a} — use: dtwin seed [codeRoot] [outDir] [--dry-run]`);
      exitCli(2);
    } else positional.push(a);
  }
  run({ codeRoot: positional[0] || ".", outDir: positional[1] || "design", dryRun });
}

function run({ codeRoot, outDir, dryRun }: SeedOptions): void {
  const outPath = path.join(outDir, "components.json");
  const bytes = mapBytes(outPath); // read once: what is checked, merged and compared before the write is the same
  // Null-prototype: this map is keyed by UNTRUSTED component names. On a plain object a component
  // named "__proto__" (or "constructor"/"toString") resolves to an inherited Object.prototype member,
  // so the entry looks like it already exists — it is silently dropped from components.json AND the
  // `cur.x = ...` backfills below land on Object.prototype, after which every OTHER entry's
  // `=== undefined` check is false and its source/nodeId are never filled either. Object.assign onto
  // a null-prototype target turns those names back into ordinary own keys. JSON.stringify is unaffected.
  const existing: Record<string, ComponentsEntry | undefined> = Object.assign(nullProto<ComponentsEntry | undefined>(), parseMap(outPath, bytes));

  const { idToName, problem } = loadIdToName(outDir);
  if (problem) console.error(`[seed-components] warning: ${problem} — node-id-only mappings cannot be named`);

  const files: string[] = [];
  walk(codeRoot, files);
  // Batch files last: the merge is first-come, so an entry another file already gave keeps what that file said.
  const ordered = [...files.filter((f) => !BATCH_EXT.test(f)), ...files.filter((f) => BATCH_EXT.test(f))];
  const warnings: string[] = [];
  const notUnderstood: string[] = [];
  const unnamed: string[] = [];
  const badId: string[] = [];
  const collided: string[] = [];
  const nodeOf = new Map<string, string>(); // the node each name has: components.json's own, else the first found
  for (const [name, entry] of Object.entries(existing)) {
    const id = typeof entry?.nodeId === "string" ? parseNodeId(entry.nodeId) : undefined;
    if (id) nodeOf.set(name, id);
  }

  const found: Array<{ name: string; identifier: string | undefined; nodeId: string | undefined; source: string }> = [];
  for (const f of ordered) {
    const rel = path.relative(codeRoot, f);
    // What `source` says when the file names none. components.json is shared between machines, so a batch file's path has
    // "/" on Windows too; the older forms write the path as the system does, and that stays as it was.
    const own = BATCH_EXT.test(f) ? rel.split(path.sep).join("/") : rel;
    let mappings: Mapping[] = [];
    if (BATCH_EXT.test(f)) {
      const batch = readBatchFile(f);
      mappings = batch.mappings;
      for (const p of batch.problems) warnings.push(`${rel}: ${p}`);
    } else {
      let text = "";
      try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
      // Gate: a Code Connect signal of any kind — a node-id URL, the call form, or the native marker.
      if (text.includes("node-id=") || text.includes("figma.connect") || text.includes("FigmaConnect")) mappings = extractMappings(text);
      if (!mappings.length && isCodeConnect(f, text)) notUnderstood.push(rel);
    }
    for (const mp of mappings) {
      const nodeId = parseNodeId(mp.url);
      const name = (nodeId && idToName.get(nodeId)) || mp.name || mp.identifier;
      if (!name) { unnamed.push(`${rel} (${nodeId ?? mp.url})`); continue; }
      if (!nodeId) badId.push(`${rel} (${name})`);
      else if (!nodeOf.has(name)) nodeOf.set(name, nodeId);
      else if (nodeOf.get(name) !== nodeId) {
        collided.push(`${name} (${nodeId}, in ${rel})`);
        // it is another component's: nothing of it may fill that one's row. (The older forms always filled a missing
        // `source` this way, and their output stays as it was.)
        if (BATCH_EXT.test(f)) continue;
      }
      found.push({ name, identifier: mp.identifier, nodeId, source: mp.source || own });
    }
  }
  const list = (items: string[]): string => items.slice(0, LISTED).join(", ") + (items.length > LISTED ? ` and ${items.length - LISTED} more` : "");
  if (notUnderstood.length) {
    warnings.push(`${notUnderstood.length} Code Connect file(s) not understood, so nothing was read from them: ${list(notUnderstood)}. ` +
      "The Figma link has to be written out in the file, with its node-id");
  }
  if (unnamed.length) {
    warnings.push(`${unnamed.length} mapping(s) skipped, with no component name in the file or in the export: ${list(unnamed)}`);
  }
  if (badId.length) warnings.push(`${badId.length} mapping(s) without a nodeId, since the node-id in their link is not a valid one: ${list(badId)}`);
  if (collided.length) {
    warnings.push(`${collided.length} mapping(s) left out, since another Figma component already has their name, here or in ${outPath}: ${list(collided)}` +
      (idToName.size ? "" : ". Export the design system first, so each one gets its own name"));
  }
  for (const w of warnings) console.error(`[seed-components] warning: ${w}`);

  if (!found.length && !collided.length) {
    console.error("[seed-components] no Code Connect mappings found under " + path.resolve(codeRoot) + ".");
    console.error("[seed-components] (looked for `// url=`+`// component=` templates, `figma.connect(...)`, `@FigmaConnect`, and `.figma.batch.json` files.)");
    exitCli(0);
  }

  // A person wrote these, so they are neither replaced nor guessed at. (`null` holds nothing: it is filled like a missing
  // entry.) One no mapping is for is not looked at: it may be no component at all, such as a "$schema" or a note.
  const mapped = new Set(found.map((m) => m.name));
  const notObjects = Object.entries<unknown>(existing).flatMap(([name, cur]) =>
    !mapped.has(name) || cur === null || isRecord(cur) ? [] : [`${JSON.stringify(name)} is ${kindOf(cur)}`]);
  if (notObjects.length) {
    refuseMap(outPath, `has ${notObjects.length} entr(ies) that should be an object: ${notObjects.join(", ")}`, // all of them: each has to be put right
      'write each one as { "component": …, "source": …, "import": …, "props": … }, or remove it to have it filled in');
  }

  let added = 0, filled = 0;
  for (const m of found) {
    const cur = existing[m.name];
    if (!cur) {
      existing[m.name] = {
        component: m.identifier || m.name,
        source: m.source,
        nodeId: m.nodeId,
        import: "", // yours to fill — codegen reuses the component once you do
        props: {},
      };
      added++;
    } else {
      if (cur.source === undefined) { cur.source = m.source; filled++; }
      if (cur.nodeId === undefined && m.nodeId) { cur.nodeId = m.nodeId; filled++; }
      if (cur.component === undefined) cur.component = m.identifier || m.name;
    }
  }

  // --dry-run: everything above only READ; the merge result is computed in memory and dropped here.
  const dry = dryRun ? "(dry run, nothing written) " : "";
  if (!dryRun) {
    // the scan can take a while on a large project, and a person may have saved the map meanwhile
    const now = mapBytes(outPath);
    if (now && bytes ? !now.equals(bytes) : now !== bytes) refuseMap(outPath, "changed while the code was being scanned", "check that it is as you want it");
    writeJsonLike(outPath, existing); // a person's hand-edited map: atomic, in its own format
  }
  console.error(`[seed-components] ${dry}${found.length} mapping(s) from ${files.length} scanned file(s) → ${outPath}`);
  console.error(`[seed-components] ${dry}${added} new entr(ies), ${filled} field(s) filled. Fill in each entry's "import" and "props".`);
  if (!idToName.size && !problem) console.error("[seed-components] tip: export design-system.json first so node-id-only mappings resolve to real component names.");
}

// Only when RUN directly (it is a CLI, driven by the tests as a subprocess). `dtwin seed` imports this
// module and calls main() itself, so the guard is what keeps that import from also scanning the tree.
if (import.meta.main) runCli((argv) => { main(argv); return Number(process.exitCode ?? 0); }, { name: "[seed-components] error" });

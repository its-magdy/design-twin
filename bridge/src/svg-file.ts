// svg-file.ts — figma_write's SVG drawings from disk (#177; svg-spec.ts for the node and its markup check).
//
// A createTree node `{type: "SVG", svgFile}` names an .svg file in the project. The MCP server reads every such file
// BEFORE anything else looks at the batch (after a `treeFile` is read in, beside the images: image-file.ts), the same
// way it reads those: inside the directory it was started in (by name, then by real path, opened without following a
// final link; project-file.ts), a regular file, at most MAX_SVG_FILE_BYTES, UTF-8 text. The markup must pass the same
// check an inline `svg` does (svgProblem) before the node is given it as `svg`; the batch's markup together (inline and
// read) is at most MAX_BATCH_SVG_CHARS. Any problem refuses the call before the plugin is asked.
//
// The node keeps `svgFile` beside the `svg` it was given (a keyed re-send compares the markup, by its digest), and the
// same file named by several nodes is read once.
import fs from "node:fs";
import path from "node:path";
import { MAX_BATCH_SVG_CHARS, MAX_SVG_CHARS, svgProblem, svgSize } from "./svg-spec.ts";
import { nodeProjectIo, readProjectFile, type ProjectIo } from "./project-file.ts";
import type { WritePreviewStep } from "./commands.ts";

/** The biggest .svg file read: its markup is then held to MAX_SVG_CHARS characters. */
export const MAX_SVG_FILE_BYTES = MAX_SVG_CHARS * 4;

/** One SVG file of the batch, for the dry run: the path as given, its size, its length, and the ops that draw it. */
export interface SvgRecord { file: string; w: number | null; h: number | null; chars: number; ops: number[] }

const SVG_WORDS = { noun: "an SVG file", inside: "an SVG file", retry: "write again" };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `v` with every object at or below it that `fn` gives a new object for replaced (each object is offered, then its
 *  fields are walked: a node's `children`, a root's `fragments` and a set's `variant`, a row of a variant table, a
 *  fragment use's or a row's `edits` — wherever a node or a node's fields can be); the objects and lists on the way are
 *  copied, the rest shared. A path is the spec's own (`.children[1]`, `.rows[2][1]`, `.edits["Icon"]`). */
/** A node's fields whose values are never a node nor a node's fields: not walked (a property named `svg` is a value). */
const VALUE_FIELDS = ["props", "tokens", "styles", "font", "runs", "fills", "strokes", "layout", "box", "renderBox", "sizeLimits", "radius", "propRefs", "columns"];
function mapNodes(v: unknown, at: string, fn: (n: Record<string, unknown>, path: string) => Record<string, unknown> | null, dict = false): unknown {
  if (Array.isArray(v)) {
    let list: unknown[] | null = null;
    v.forEach((c, i) => {
      const next = mapNodes(c, at + "[" + i + "]", fn);
      if (next !== c) { if (!list) list = v.slice(); list[i] = next; }
    });
    return list || v;
  }
  if (!isObj(v)) return v;
  // A dictionary (`edits`: a layer name → its fields; `fragments`: a name → a node): its keys are names, not fields, so
  // every entry is walked whatever its name ("layout" may be a layer's).
  const self = dict ? null : fn(v, at);
  const base = self || v;
  let out: Record<string, unknown> | null = self;
  for (const k of Object.keys(base)) {
    const f = base[k];
    if (!isObj(f) && !Array.isArray(f)) continue;
    if (!dict && VALUE_FIELDS.indexOf(k) >= 0) continue;
    const next = mapNodes(f, at + (!dict && /^[A-Za-z_$][\w$]*$/.test(k) ? "." + k : "[" + JSON.stringify(k) + "]"), fn, !dict && (k === "edits" || k === "fragments"));
    if (next === f) continue;
    if (!out) out = { ...base };
    // Own properties, whatever the key ("__proto__" is the check's to refuse, not a prototype here).
    Object.defineProperty(out, k, { value: next, enumerable: true, writable: true, configurable: true });
  }
  return out || v;
}

/**
 * Every createTree node with an `svgFile` given that file's markup as `svg` — or the first problem: a node with both
 * `svg` and `svgFile`, a file that is refused, not read, not UTF-8 or not markup the check takes, a batch whose markup is
 * past MAX_BATCH_SVG_CHARS. `resolve` turns a path into the file to read and throws, with the reason, when it refuses it;
 * `root` is the directory every file must be in once its links are followed; `label` gives an op's index as the agent
 * sent it (seedTokens expanded ops).
 */
export function loadSvgFiles<T extends { op: string }>(
  ops: readonly T[], resolve: (p: string, what: string) => string,
  opts: { root?: string; label?: (i: number) => number; io?: ProjectIo } = {},
): { ops: T[]; records: SvgRecord[] } | { error: string } {
  const root = opts.root ?? process.cwd();
  const label = opts.label ?? ((i: number) => i);
  let realRoot: string;
  try { realRoot = fs.realpathSync(root); } catch { realRoot = path.resolve(root); }
  const read = new Map<string, { svg: string } | { error: string }>();
  const records = new Map<string, SvgRecord>();
  let total = 0;
  const out: T[] = [];
  for (const [i, op] of ops.entries()) {
    const rec = op as T & { tree?: unknown };
    if (op.op !== "createTree" || !isObj(rec.tree)) { out.push(op); continue; }
    const state: { failed: string | null } = { failed: null };
    const tree = mapNodes(rec.tree, `ops[${label(i)}].tree`, (n, p) => {
      if (state.failed !== null) return null;
      if (typeof n.svg === "string") {
        if (n.svgFile !== undefined && n.svgFile !== null) { state.failed = `${p}: gives both \`svg\` and \`svgFile\`; a drawing is one of them`; return null; }
        total += n.svg.length;
        if (total > MAX_BATCH_SVG_CHARS) state.failed = `${p}: the batch's SVG markup is more than ${MAX_BATCH_SVG_CHARS} characters together; send the rest in another call`;
        return null;
      }
      if (typeof n.svgFile !== "string" || !n.svgFile.trim()) return null; // the check refuses it, by path
      // `null` drops a field in an edit (tree-expand.ts): an edit from inline markup to a file gives `svg: null`.
      if (n.svg !== undefined && n.svg !== null) { state.failed = `${p}: gives both \`svg\` and \`svgFile\`; a drawing is one of them`; return null; }
      const given = n.svgFile;
      let file: string;
      try { file = resolve(given, `${p}.svgFile`); } catch (e) { state.failed = e instanceof Error ? e.message : String(e); return null; }
      let got = read.get(file);
      if (!got) {
        got = readSvg(file, given, `${p}.svgFile`, realRoot, opts.io ?? nodeProjectIo);
        read.set(file, got);
      }
      if ("error" in got) { state.failed = got.error; return null; }
      total += got.svg.length;
      if (total > MAX_BATCH_SVG_CHARS) { state.failed = `${p}.svgFile: the batch's SVG markup is more than ${MAX_BATCH_SVG_CHARS} characters together (with ${given}); send the rest in another call`; return null; }
      const r = records.get(file) ?? (() => { const s = svgSize(got.svg); const x: SvgRecord = { file: given, w: s ? s.w : null, h: s ? s.h : null, chars: got.svg.length, ops: [] }; records.set(file, x); return x; })();
      if (!r.ops.includes(i)) r.ops.push(i);
      const next: Record<string, unknown> = {};
      for (const k of Object.keys(n)) Object.defineProperty(next, k, { value: n[k], enumerable: true, writable: true, configurable: true });
      next.svg = got.svg;
      return next;
    });
    if (state.failed !== null) return { error: state.failed };
    out.push(tree === rec.tree ? op : { ...op, tree });
  }
  return { ops: out, records: [...records.values()] };
}

/** One .svg file read, decoded and checked: its markup, or the problem. */
function readSvg(file: string, given: string, at: string, realRoot: string, io: ProjectIo): { svg: string } | { error: string } {
  if (!/\.svg$/i.test(given)) return { error: `${at}: ${given} is not an .svg file (a picture is an image paint: \`fills: [{type: "image", file}]\`)` };
  const r = readProjectFile(file, at, realRoot, MAX_SVG_FILE_BYTES, SVG_WORDS, io);
  if ("error" in r) return r;
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(r.bytes); } catch { return { error: `${at}: ${given} is not UTF-8 text` }; }
  text = text.replace(/^﻿/, "");
  const bad = svgProblem(text);
  if (bad !== null) return { error: `${at}: ${given} ${bad}` };
  return { svg: text };
}

/** A dry run's steps with the SVG files each op draws (`svgs`, one line each), and a sentence on them in `note`. */
export function svgPreview<P extends { steps: WritePreviewStep[]; note?: string }>(p: P, records: readonly SvgRecord[]): P {
  if (!records.length) return p;
  const lines = new Map<number, string[]>();
  for (const r of records) for (const i of r.ops) {
    const l = lines.get(i) ?? [];
    l.push(`${r.file}: SVG${r.w !== null && r.h !== null ? " " + Math.round(r.w * 100) / 100 + "×" + Math.round(r.h * 100) / 100 : ""}, ${r.chars} characters`);
    lines.set(i, l);
  }
  const steps = p.steps.map((s, i) => { const l = lines.get(i); return l ? { ...s, svgs: l } : s; });
  return { ...p, steps, note: `The SVG files were read and checked (${records.length}); each is drawn by Figma's own SVG import when the write runs. ` + (p.note ?? "") };
}

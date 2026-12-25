// spec-file.ts — a createTree spec given as a path (docs/write-plane-spec.md decision 10).
//
// figma_write takes a tree spec inline (`tree`) or as a JSON file on disk (`treeFile`). A spec a script produced costs
// the model no tokens to send, and a corrected one is re-sent by path without retyping it. The MCP server reads the
// file and puts its content in the op as `tree` BEFORE anything else looks at the batch, so a spec given by path goes
// through exactly the checks, the dry run and the write the same spec inline does: the plugin never sees a path.
//
// Writes stay on the MCP server: the CLI has no write command, and this is not one.
import fs from "node:fs";
import path from "node:path";
import { nodeProjectIo, readProjectFile, type ProjectIo } from "./project-file.ts";

/** The biggest spec file read: a 500-node spec (tree-spec.ts MAX_TREE_NODES) is far below it. */
export const MAX_SPEC_FILE_BYTES = 2 * 1024 * 1024;

const SPEC_WORDS = { noun: "a spec file", inside: "a spec file", retry: "send it again" };

/** A project file's bytes as JSON (one leading byte-order mark dropped), or null when they are not JSON. The parser's own message is never passed on: it can
 *  quote the file's text (Bun names the token it stopped at), and a reply goes to the model. */
export function parseProjectJson(bytes: Buffer): { json: unknown } | null {
  const text = bytes.toString("utf8");
  try { return { json: JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as unknown }; } catch { return null; }
}

/** An op as figma_write receives it: the wire fields, and `treeFile`. */
type InOp = { op: string; tree?: unknown; treeFile?: string | undefined } & Record<string, unknown>;

/**
 * Every op with the spec its `treeFile` names read into `tree` (and `treeFile` gone), or the first problem: a path on an
 * op other than createTree, a path beside an inline spec, a file that is missing, outside `root` once its symbolic links
 * are followed, too big or not JSON. `resolve` turns the given path into the file to read (the server keeps it inside
 * the directory it was started in, by name) and throws, with the reason, when it refuses it; the file is then read
 * like a token file (project-file.ts readProjectFile: its real path inside `root`'s, opened without following a final
 * link, size-capped).
 */
export function loadSpecFiles<T extends InOp>(ops: readonly T[], resolve: (p: string, what: string) => string, root: string = process.cwd(), io: ProjectIo = nodeProjectIo): { ops: T[] } | { error: string } {
  let realRoot: string;
  try { realRoot = fs.realpathSync(root); } catch { realRoot = path.resolve(root); }
  const out: T[] = [];
  for (const [i, o] of ops.entries()) {
    if (o.treeFile === undefined) { out.push(o); continue; }
    const at = `ops[${i}].treeFile`;
    if (o.op !== "createTree") return { error: `${at}: only a createTree op takes a spec from a file` };
    if (o.tree !== undefined) return { error: `ops[${i}]: give the spec inline (\`tree\`) or as a path (\`treeFile\`), not both` };
    let file: string;
    try { file = resolve(o.treeFile, at); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    const r = readProjectFile(file, at, realRoot, MAX_SPEC_FILE_BYTES, SPEC_WORDS, io);
    if ("error" in r) return { error: /is (more than )?\d+ bytes; a spec file is at most \d+$/.test(r.error) ? `${r.error} (send a large screen as several trees)` : r.error };
    const parsed = parseProjectJson(r.bytes);
    if (parsed === null) return { error: `${at}: ${file} is not valid JSON` };
    const tree = parsed.json;
    const { treeFile: _path, ...rest } = o;
    out.push({ ...rest, tree } as T);
  }
  return { ops: out };
}

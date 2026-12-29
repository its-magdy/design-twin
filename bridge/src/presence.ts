// presence.ts — which connected file a target names: none of them, exactly one, or several.
//
// The one decision behind every "is the plugin there, and which file do I mean?" answer: server-core's resolveClient
// (route the request, or refuse it), the waits in its awaitClient, figma_status and the dry run's "Allow edits" read
// (figma-mcp), `dtwin list clients`, and doctor. Each used to count rows for itself (0 / 1 / > 1, with or without a
// target); they now ask this, and only word the answer.
//
// The target rules, in order: an exact connId, then an exact fileKey, then a case-insensitive substring of the file
// name (the whole name, for a target in the form of a connId). No target names every connected file. A substring matching several files is "ambiguous", never the first.
// Pure: rows in, an answer out — the registry's entries, a listing's rows, or a daemon's relayed rows all fit.
// refusal() words the two answers that route nowhere, for one bridge (server-core) and for several (all-bridges.ts).

import { oldPluginNote, pickClient, runPlugin, sentence } from "./hints.ts";
import { isConnId } from "./route.ts";

/** What presence() reads of a row. */
export interface Addressable {
  connId?: string | null | undefined;
  fileKey?: string | null | undefined;
  file?: string | null | undefined;
}

export type Presence<R> =
  | { kind: "none" }
  | { kind: "one"; row: R }
  | { kind: "ambiguous"; rows: R[] };

/** The rows `target` names (every row for no target). */
export function matchTarget<R extends Addressable>(rows: readonly R[], target: string | null | undefined): R[] {
  if (target === undefined || target === null || target === "") return [...rows];
  const byId = rows.find((r) => r.connId === target);
  if (byId) return [byId];
  const byKey = rows.find((r) => r.fileKey && r.fileKey === target);
  if (byKey) return [byKey];
  const lower = target.toLowerCase();
  // An id whose connection has ended is not part of a file name ("c1" in "Doc1").
  if (isConnId(target)) return rows.filter((r) => r.file?.toLowerCase() === lower);
  return rows.filter((r) => r.file && r.file.toLowerCase().includes(lower));
}

/** none | one(row) | ambiguous(rows) for `target` among `rows`. */
export function presence<R extends Addressable>(rows: readonly R[], target?: string | null): Presence<R> {
  const matched = matchTarget(rows, target);
  const [only] = matched;
  if (only === undefined) return { kind: "none" };
  if (matched.length === 1) return { kind: "one", row: only };
  return { kind: "ambiguous", rows: matched };
}

/** Why a request for `target` goes to none of `rows` — call it only when presence() is not `one`. `old`: a plugin that is
 *  refused for its age is trying to connect (server-core.ts oldPlugin). */
export function refusal(rows: readonly Addressable[], target?: string | null, old = false): Error {
  if (!rows.length) return new Error(`Figma plugin not connected — ${runPlugin}.${old ? "\n" + oldPluginNote : ""}`);
  const list = rows.map((e) => `  ${e.connId}  ${JSON.stringify(e.file || "(unidentified)")}${e.fileKey ? "  fileKey " + e.fileKey : ""}`).join("\n");
  if (target === undefined || target === null || target === "") {
    return new Error(`${rows.length} Figma files are connected to the bridge — say which one to use.\n${list}\n${sentence(pickClient)}`);
  }
  const p = presence(rows, target);
  if (p.kind === "ambiguous") return new Error(`'${target}' matches ${p.rows.length} connected files — be more specific, or use the connId.\n${list}`);
  return new Error(`no connected Figma file matches '${target}'. Connected:\n${list}`);
}

// Annotations (write: annotate; docs/write-plane-spec.md decision 28): one more on a layer, beside the ones it has.
//
// Plugin API facts this leans on (@figma/plugin-typings, AnnotationsMixin): `annotations` is a plain writable list, set
// whole, and an annotation has no id. Frames, components, sets, instances, texts and shapes have it; a group, a section and
// a boolean operation do not. One that is read can carry its text twice, as `label` and as `labelMarkdown`; the typings do
// not say both may be written, so the ones already there go back with one of them (writable): a plain text reads the same
// in both, one with formatting does not. A new one is a `label`: a question can hold "*", "_" or "#", which markdown would
// take for formatting.
import type { AppliedWrite, WriteOp } from "../../bridge/src/commands.ts";
import { keptSentence } from "./kept";
import { goneFrom, nodeById, noNode, stillInDocument } from "./node-lookup";
import { errMsg } from "./util";
import type { Change, OpProblem } from "./write-batch";

type NotedNode = SceneNode & AnnotationsMixin;
/** An annotate op whose layer exists and can have annotations; `name` as the batch resolved it. */
export interface NoteTarget { node: NotedNode; name: string; text: string }

/** Why `n` can have no annotation, or null. */
export function noteProblem(n: BaseNode): string | null {
  return "annotations" in n ? null : "'" + n.name + "' (" + n.id + ") is a " + n.type + ", which has no annotations in Figma; name a frame, component, instance, text or shape";
}
const listOf = (n: BaseNode): readonly Annotation[] => ("annotations" in n && n.annotations) || [];
const words = (s: string | undefined): string => (s || "").replace(/\s+/g, " ").trim();
const has = (list: readonly Annotation[], text: string): boolean => list.some((a) => words(a.label) === words(text) || words(a.labelMarkdown) === words(text));
/** `n` has an annotation with this text, whoever made it. */
export const isNoted = (n: BaseNode, text: string | undefined): boolean => has(listOf(n), text || "");

/** `a` as Figma takes it back: its text once, as the markdown when that says more than the plain text. */
function writable(a: Annotation): Annotation {
  return {
    ...(a.labelMarkdown && a.labelMarkdown !== a.label ? { labelMarkdown: a.labelMarkdown } : a.label ? { label: a.label } : {}),
    ...(a.properties && a.properties.length ? { properties: a.properties.map((p) => ({ type: p.type })) } : {}),
    ...(a.categoryId ? { categoryId: a.categoryId } : {}),
  };
}
const keyOf = (a: Annotation): string => JSON.stringify([a.label || "", a.labelMarkdown || "", (a.properties || []).map((p) => p.type), a.categoryId || ""]);
/** The annotations of `list` that `other` does not have, each counted once. */
function beyond(list: readonly Annotation[], other: readonly Annotation[]): Annotation[] {
  const left = other.map(keyOf);
  return list.filter((a) => { const at = left.indexOf(keyOf(a)); if (at >= 0) left.splice(at, 1); return at < 0; });
}

/** Resolve every annotate op of a batch against the file. */
export async function resolveNoteOps(ops: readonly WriteOp[]): Promise<{ targets: Map<number, NoteTarget>; problems: OpProblem[] }> {
  const targets = new Map<number, NoteTarget>();
  const problems: OpProblem[] = [];
  for (const [index, op] of ops.entries()) {
    if (op.op !== "annotate") continue;
    const bad = (message: string): void => { problems.push({ index, op: op.op, message }); };
    const nodeId = op.nodeId || "";
    const n = await nodeById(nodeId);
    if (!n) { bad(noNode(nodeId)); continue; }
    const wrong = noteProblem(n);
    if (wrong !== null) bad(wrong); else targets.set(index, { node: n as NotedNode, name: n.name, text: op.text || "" });
  }
  // Each lookup awaits: the ones found before are checked again.
  for (const [index, t] of targets) if (goneFrom(t.node, (message) => { problems.push({ index, op: "annotate", message }); })) targets.delete(index);
  return { targets, problems };
}

/** Add a resolved op's annotation, unless the layer has its text by now. Nothing awaits in it. */
export function applyNote(t: NoteTarget, changes: Change[]): AppliedWrite {
  const { node, text } = t;
  stillInDocument(node);
  const before = listOf(node).slice();
  if (has(before, text)) return { id: node.id, annotations: before.length, unchanged: true };
  const who = "'" + t.name + "' (" + node.id + ")";
  try { node.annotations = [...before.map(writable), { label: text }]; } catch (e) { throw new Error("Figma refused the annotation on " + who + ": " + errMsg(e)); }
  const after = listOf(node).slice();
  // One of theirs reads other than before: all of them are set again, without the new one.
  if (beyond(before, after).length) {
    node.annotations = before.map(writable);
    throw new Error("Figma did not take back the annotations " + who + " already had as they were, so none is added" + (beyond(before, listOf(node)).length ? "; not all of them are as they were: check them in Figma" : ""));
  }
  const added = beyond(after, before);
  const mine = added.filter((a) => has([a], text))[0] || added[added.length - 1];
  const applied: AppliedWrite = { id: node.id, annotations: after.length };
  changes.push({
    applied, kind: "annotation", what: "the annotation on " + who, on: node,
    // Only the one it added goes: the list is read again, so one the designer added or changed since stays.
    restore() {
      const now = listOf(node);
      const at = mine ? now.map(keyOf).lastIndexOf(keyOf(mine)) : -1;
      if (at >= 0) { node.annotations = now.filter((_, i) => i !== at).map(writable); return undefined; }
      // Not there: removed by hand, or reworded, which makes it theirs.
      return beyond(now, after).length ? [keptSentence(who, ["annotation"])] : undefined;
    },
  });
  return applied;
}

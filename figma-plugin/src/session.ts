// The nodes this plugin session created (docs/write-plane-spec.md decisions 17 and 24: create anywhere, overwrite
// properties of existing nodes, move and delete any layer within limits — a delete that takes a layer the session did
// not create always waits for the designer, and the review counts only the layers the session did not create).
//
// A session is one run of the plugin: the set lives in the main thread's memory, so it starts empty each time the
// plugin window opens and nothing about it is written to the file. Every node a write creates is recorded with all
// the nodes below it (a createTree root and its frames, texts and instances); an instance's own sublayers belong to
// the instance and are not recorded. An id is recorded once its op has landed; a node a failed batch removes again
// is simply gone, so its id no longer resolves.

const created = new Set<string>();

/** Record `node` and every node below it (not inside an instance) as created this session. */
export function markCreated(node: BaseNode): void {
  created.add(node.id);
  if (node.type === "INSTANCE" || !("children" in node)) return;
  for (const c of node.children) markCreated(c);
}

/** `id` names a node this plugin session created. */
export function createdThisSession(id: string): boolean {
  return created.has(id);
}

/** Every layer a delete of `node` takes, `node` first, an instance as one layer (its sublayers are its main
 *  component's, and go with it). */
export function layersTaken(node: BaseNode, out: BaseNode[] = []): BaseNode[] {
  out.push(node);
  if (node.type === "INSTANCE" || !("children" in node)) return out;
  for (const c of node.children) layersTaken(c, out);
  return out;
}

/** The layers of layersTaken(`node`) this session did not create — what makes a delete wait for the designer. */
export function existingTaken(node: BaseNode): BaseNode[] {
  return layersTaken(node).filter((n) => !created.has(n.id));
}

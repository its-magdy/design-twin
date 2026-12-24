// The designer's locks (docs/write-plane-spec.md decision 27). A layer is locked when it, or any layer above it up to its page, is.
// Figma's lock does not stop a plugin (`locked` is only read by the editor), so the write keeps it: nothing is put into,
// moved, deleted or swapped out of a locked layer; a change of one's own values waits for the designer, whatever
// "Review each change first" says, and the card names it; a rule skips it (rules.ts).
//
// Those answers are read as the batch resolves. The designer can lock a layer after that: while the card is up
// (review-compare.ts reads each lock again), or while the batch awaits. So each op asks once more right before it
// changes a layer (stillUnlocked): one that is locked and was not named to the designer stops the batch, which is put
// back.
import type { LockedLayer } from "../../bridge/src/lock-spec.ts";
import { ShownChanged } from "./card-guard";

const label = (n: BaseNode): string => "'" + n.name + "' (" + n.id + ")";

/** The locked layer `n` is, or is inside (the first one up from `n`), or null. */
export function lockedAround(n: BaseNode): BaseNode | null {
  for (let p: BaseNode | null = n; p && p.type !== "PAGE" && p.type !== "DOCUMENT"; p = p.parent) if ("locked" in p && p.locked) return p;
  return null;
}
/** lockedAround for many layers read in one turn (a rule's matches): what is above them is read once. */
export function lockFinder(): (n: BaseNode) => BaseNode | null {
  const seen = new Map<string, BaseNode | null>();
  const find = (n: BaseNode | null): BaseNode | null => {
    if (!n || n.type === "PAGE" || n.type === "DOCUMENT") return null;
    const was = seen.get(n.id);
    if (was !== undefined) return was;
    const lock = "locked" in n && n.locked ? n : find(n.parent);
    seen.set(n.id, lock);
    return lock;
  };
  return find;
}
/** `n` as the card and the replies name it, `lock` being the locked layer around it. */
export const lockedAs = (n: BaseNode, lock: BaseNode): LockedLayer => ({ id: n.id, name: n.name, ...(lock.id === n.id ? {} : { inside: lock.name }) });
/** The id of the lock around `n`, or null: what a comparison of the file with the card reads. */
export const lockOf = (n: BaseNode): string | null => { const l = lockedAround(n); return l ? l.id : null; };

/** Why nothing may be put into `parent` (`what`: how the refusal names it), or null. */
export function intoLocked(parent: BaseNode, what = "parent"): string | null {
  const lock = lockedAround(parent);
  return lock ? what + " " + label(parent) + (lock.id === parent.id ? " is locked" : " is inside the locked layer " + label(lock)) + ": the designer locked it, so a write puts nothing into it (unlock it in Figma first)" : null;
}
/** intoLocked, thrown: right before an op puts a layer there. */
export function refuseIntoLocked(parent: BaseNode, what = "parent"): void {
  const wrong = intoLocked(parent, what);
  if (wrong !== null) throw new Error(wrong);
}

/** The layers the designer was told are locked, by id (none: a batch that did not wait); null when no batch runs. */
let named: ReadonlySet<string> | null = null;
export function guardLocks(ids: ReadonlySet<string> | null): void { named = ids; }
/** Right before the running op changes `n`, nothing awaited in between: throws when it is locked and the designer was not
 *  told so. */
export function stillUnlocked(n: BaseNode): void {
  if (!named || n.removed || named.has(n.id) || !lockedAround(n)) return; // (one gone is the op's to refuse as missing)
  throw new ShownChanged(label(n) + " was locked while the write was being applied, so it is not changed without the designer seeing it; send the batch again");
}

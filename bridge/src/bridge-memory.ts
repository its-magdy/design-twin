// bridge-memory.ts — what a process has seen of the bridges it uses: which files were on each, and which connection an
// id stood for. all-bridges.ts decides by it when the bridges that answer NOW are not the whole picture:
//
//   - a bridge that has ended leaves its files on their way to another one. Until one has connected again (told by the
//     plugin's own instance id, or its fileKey) or LOST_FILE_MS are over, it may be the file a request means;
//   - a connection id lives as long as its connection. The file behind one listed earlier is found again by the plugin's
//     instance id and nothing else: a file name is no proof, two files can share one.
//
// Kept for the process's life, in memory only.
import type { Clock } from "./clock.ts";
import type { ClientRow } from "./server-core.ts";
import { LOST_FILE_MS } from "./timeouts.ts";

/** A file that was on a bridge that has ended. `row` null: that bridge was there, but its files were never known. */
export interface Lost { port: number; row: ClientRow | null; at: number }

// How many connection ids are remembered: far more than one conversation lists.
const MAX_IDS = 2000;

/** Is it certainly the same open file (or the same file, opened twice)? */
export const sameFile = (a: ClientRow, b: ClientRow): boolean =>
  (!!a.instanceId && a.instanceId === b.instanceId) || (!!a.fileKey && a.fileKey === b.fileKey);

export type BridgeMemory = ReturnType<typeof bridgeMemory>;

export function bridgeMemory(clock: Clock, lostMs = LOST_FILE_MS) {
  const last = new Map<number, { run: string; pid: number | null; rows: readonly ClientRow[] }>();
  let lost: Lost[] = [];
  const ids = new Map<string, ClientRow>();

  function gone(port: number, rows: readonly ClientRow[]): void {
    for (const row of rows) lost.push({ port, row, at: clock.now() });
  }
  /** The bridge on `port` answered: `run` tells it from the next one there. Another run than before: that one ended. */
  function saw(port: number, run: string, pid: number | null, rows: readonly ClientRow[]): void {
    const was = last.get(port);
    if (was && was.run !== run) gone(port, was.rows);
    last.set(port, { run, pid, rows });
    for (const r of rows) if (!ids.has(r.connId)) remember(r);
  }
  function remember(r: ClientRow): void {
    ids.delete(r.connId);
    ids.set(r.connId, r);
    if (ids.size > MAX_IDS) for (const oldest of ids.keys()) { ids.delete(oldest); break; }
  }
  /** Nothing answers on `port` any more. `unknown`: something was there whose files were never known. */
  function ended(port: number, unknown = false): void {
    const was = last.get(port);
    last.delete(port);
    if (was) gone(port, was.rows);
    else if (unknown) lost.push({ port, row: null, at: clock.now() });
  }
  return {
    saw, ended,
    /** The rows a person or an agent has been shown: from now on these ids mean them. */
    shown(rows: readonly ClientRow[]): void { rows.forEach(remember); },
    lastOf: (port: number) => last.get(port) ?? null,
    /** The files still missing, with `present` the ones connected somewhere now. */
    missing(present: readonly ClientRow[]): readonly Lost[] {
      const now = clock.now();
      lost = lost.filter(({ row, at }) => now - at < lostMs && !(row && present.some((p) => sameFile(row, p))));
      return lost;
    },
    /** The connection `id` stood for when it was listed, or null when it never was here. */
    known: (id: string): ClientRow | null => ids.get(id) ?? null,
    /** The row among `rows` that `id` means: that very connection, or the same plugin window on a new one.
     *  None when two older bridges have each given it out. */
    find(id: string, rows: readonly ClientRow[]): ClientRow | null {
      const was = ids.get(id);
      const [row, twin] = rows.filter((r) => r.connId === id);
      if (twin) return null;
      // An older bridge starts its ids at c1 every time: the same id is the same connection only with the same start.
      if (row && (!was || was.connectedAt === row.connectedAt || (!!was.instanceId && was.instanceId === row.instanceId))) return row;
      return was?.instanceId ? rows.find((r) => r.instanceId === was.instanceId) ?? null : null;
    },
  };
}

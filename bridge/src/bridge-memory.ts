// bridge-memory.ts — what a process has seen of the bridges it uses: which files were on each, and which connection an
// id stood for. all-bridges.ts decides by it when the bridges that answer NOW are not the whole picture:
//
//   - a bridge that has ended leaves its files on their way to another one. Until one has connected again (told by the
//     plugin's own instance id, or its fileKey; a plugin that was opened again has a new id and often no fileKey, so then
//     by its name, when that can mean only one and the bridge was looked at just before it was found gone: back() below) or
//     LOST_FILE_MS are over, it may be the file a request means;
//   - a connection id lives as long as its connection. The file behind one listed earlier is found again by the plugin's
//     instance id and nothing else: a file name is no proof, two files can share one.
//
// What the name rule cannot tell: another file with the lost one's name, whose plugin this process sees for the first time
// after its last look at the ended bridge and before the lost window is back (or LOST_FILE_MS are over), is taken for it.
//
// Kept for the process's life, in memory only.
import type { Clock } from "./clock.ts";
import type { ClientRow } from "./server-core.ts";
import { LOST_FILE_MS } from "./timeouts.ts";

/** A file that was on a bridge that has ended. `row` null: that bridge was there, but its files were never known.
 *  `fresh`: that bridge was looked at within LOOKED_MS before it was found gone, so a file opened on it since can hardly
 *  have been missed. */
export interface Lost { port: number; row: ClientRow | null; at: number; fresh: boolean }

/** How long before a bridge is found gone the last look at it may lie for a name to tell which file is back (back() below).
 *  A process that holds a bridge, and a session that uses one, look every 2 s (TOKEN_RECHECK_MS): one look may be late.
 *  When there was no answer for longer (the session or the bridge was suspended, or the bridge is an older version, which
 *  is not looked at: bridge-holder.ts watch), another file with the name can have been opened in between. */
export const LOOKED_MS = 5000;

// How many connection ids are remembered: far more than one conversation lists.
const MAX_IDS = 2000;

/** Is it certainly the same open file (or the same file, opened twice)? */
export const sameFile = (a: ClientRow, b: ClientRow): boolean =>
  (!!a.instanceId && a.instanceId === b.instanceId) || (!!a.fileKey && a.fileKey === b.fileKey);

export type BridgeMemory = ReturnType<typeof bridgeMemory>;

export function bridgeMemory(clock: Clock, lostMs = LOST_FILE_MS) {
  const last = new Map<number, { run: string; pid: number | null; rows: readonly ClientRow[]; asked: number }>();
  let lost: Lost[] = [];
  const ids = new Map<string, ClientRow>();
  // Every plugin window by its instance id: when it was first connected, and whether it already stands for a lost file.
  const windows = new Map<string, { since: number; taken: boolean }>();

  function meet(rows: readonly ClientRow[]): void {
    for (const r of rows) if (r.instanceId && !windows.has(r.instanceId)) windows.set(r.instanceId, { since: r.connectedAt, taken: false });
  }
  /** Take the lost files that are open again out of `lost`. `used`: the files requests can go to; `others`: those on a
   *  bridge that is not used, where only the very same window counts. */
  function back(used: readonly ClientRow[], others: readonly ClientRow[] = []): void {
    meet(used);
    meet(others);
    lost = lost.filter(({ row }) => !(row && [...used, ...others].some((p) => sameFile(row, p))));
    // A window that was never seen while `row` was there. One that was is another file, on a new connection or not.
    const newer = (row: ClientRow) => used.filter((p) => {
      const w = p.instanceId ? windows.get(p.instanceId) : undefined;
      return !!p.file && !!w && !w.taken && w.since > row.connectedAt + row.uptimeMs;
    });
    const take = (l: Lost, p: ClientRow): void => {
      const w = windows.get(p.instanceId ?? "");
      if (w) w.taken = true;
      lost = lost.filter((x) => x !== l);
    };
    for (const l of lost) {
      if (!l.row?.file || !l.fresh) continue;
      const name = l.row.file;
      const [now, ...more] = newer(l.row).filter((p) => p.file === name);
      // Two of one name on either side could be either file; a fileKey on only one side is a sign of another file.
      if (now && !more.length && !now.fileKey && !l.row.fileKey && lost.filter((x) => x.row?.file === name).length === 1) take(l, now);
    }
    // One lost before it said its file has nothing to be known by: the next new window that says its own stands for it.
    for (const l of lost) {
      const [now] = l.row && !l.row.file && l.fresh ? newer(l.row) : [];
      if (now) take(l, now);
    }
  }
  function gone(port: number, { rows, asked }: { rows: readonly ClientRow[]; asked: number }): void {
    // What was back until now is not lost twice.
    back([...last.values()].flatMap((b) => b.rows));
    const at = clock.now();
    for (const row of rows) lost.push({ port, row, at, fresh: at - asked <= LOOKED_MS });
  }
  /** The bridge on `port` answered: `run` tells it from the next one there. Another run than before: that one ended.
   *  `asked`: when it was asked (this memory's clock). The answer may be used seconds later, and says nothing of those. */
  function saw(port: number, run: string, pid: number | null, rows: readonly ClientRow[], asked = clock.now()): void {
    const was = last.get(port);
    if (was && asked < was.asked) return; // a later question has been answered already
    if (was && was.run !== run) gone(port, was);
    last.set(port, { run, pid, rows, asked });
    meet(rows);
    for (const r of rows) if (!ids.has(r.connId)) remember(r);
  }
  function remember(r: ClientRow): void {
    ids.delete(r.connId);
    ids.set(r.connId, r);
    if (ids.size > MAX_IDS) for (const oldest of ids.keys()) { ids.delete(oldest); break; }
  }
  /** Nothing answers on `port` any more. `unknown`: something was there whose files were never known. `asked` as in saw(). */
  function ended(port: number, unknown = false, asked = clock.now()): void {
    const was = last.get(port);
    if (was && asked < was.asked) return;
    if (was) gone(port, was);
    else if (unknown) lost.push({ port, row: null, at: clock.now(), fresh: false });
    last.delete(port);
  }
  return {
    saw, ended,
    /** The rows a person or an agent has been shown: from now on these ids mean them. */
    shown(rows: readonly ClientRow[]): void { rows.forEach(remember); },
    lastOf: (port: number) => last.get(port) ?? null,
    /** The files still missing, with the ones connected now: `used` and `others` as in back(). */
    missing(used: readonly ClientRow[], others: readonly ClientRow[] = []): readonly Lost[] {
      const now = clock.now();
      lost = lost.filter(({ at }) => now - at < lostMs);
      back(used, others);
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

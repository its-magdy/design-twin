// bridge-record.ts — where a running bridge listens, written down beside the saved token.
//
// A bridge is found by its socket, whose folder comes from XDG_RUNTIME_DIR or TMPDIR (daemon.ts). Two processes with
// different values — a terminal and a sandboxed shell, an MCP client that passes few variables on — look in different
// folders, and the second one would find the port held and nobody to share it with. Both read the same saved token,
// though, so the process that shares its bridge also names the socket in a small file next to it, and a lookup that
// finds nothing at its own place looks there. Only for a process that uses the saved token (one with another token may
// be set apart on purpose), and not on Windows, where the pipe's name depends on no folder.
//
// The file is a hint, never a permission: it counts only when this user owns it and nobody else can write it, and the
// socket it names goes through the same check of its folder and owner as every socket (daemon.ts checkedSock).
//
// It also tells a bridge that is suspended from one that crashed (holderRunning). Both leave a socket that refuses
// connections: a crash at once, a suspended bridge when its queue of waiting connections is full.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./atomic-write.ts";
import { addressOfSocket } from "./daemon.ts";
import type { ReachableAddress } from "./daemon.ts";
import { errCode } from "./errmsg.ts";
import { isRecord } from "./json-util.ts";
import { thisHost } from "./settings.ts";
import type { BridgeSettings } from "./settings.ts";

/** The record's file for the settings' port, or null when these settings use none. */
function recordFile(s: BridgeSettings): string | null {
  if (thisHost().uid === undefined || !s.token.ok) return null;
  const { source, path: tokenFile } = s.token.resolved;
  return source === "file" && tokenFile !== null ? path.join(path.dirname(tokenFile), `bridge-${s.port}.json`) : null;
}

/** The process that shares its bridge at `address`, as it wrote itself down at `at` (ms since the epoch). `started`: its
 *  start as Linux counts it (startMark); absent elsewhere, and in a record from an older version. */
interface Recorded { address: ReachableAddress; pid: number | null; at: number; started: string | null }

function readRecord(s: BridgeSettings): Recorded | null {
  const file = recordFile(s);
  const { uid, platform } = thisHost();
  if (file === null || uid === undefined) return null;
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.uid !== uid || (st.mode & 0o022) !== 0) return null;
    const r = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    const address = isRecord(r) && typeof r.sock === "string" ? addressOfSocket(r.sock, s.port, uid, platform) : null;
    if (!isRecord(r) || !address) return null;
    return {
      address,
      pid: typeof r.pid === "number" && Number.isInteger(r.pid) && r.pid > 0 ? r.pid : null,
      at: typeof r.at === "number" ? r.at : st.mtimeMs,
      started: typeof r.started === "string" ? r.started : null,
    };
  } catch { return null; }
}

/** The address the record names, or null: none, not to be trusted, or not a socket for this port. */
export const recordedAddress = (s: BridgeSettings): ReachableAddress | null => readRecord(s)?.address ?? null;

/** Where the recorded bridge listens and its pid, when that very process still runs; null when it is gone, also when
 *  another program has its pid by now. The process is only looked up, never sent a signal. */
export async function holderRunning(s: BridgeSettings): Promise<{ address: ReachableAddress; pid: number } | null> {
  const r = readRecord(s);
  return r !== null && r.pid !== null && await stillRuns(r.pid, r.at, r.started) ? { address: r.address, pid: r.pid } : null;
}

// Is there a process with this pid? Signal 0 asks the system and sends nothing.
function exists(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return errCode(e) === "EPERM"; }
}

// How much later than it was seen a process may seem to have started: `ps` gives whole seconds.
const START_SLACK_MS = 2000;

/** Is the process that had `pid` at `at` (ms since the epoch) the one that has it now? With its `started` mark, by that.
 *  Else by when it started: after `at`, it got the pid later. A process that has ended and was not collected by its parent
 *  yet (Z) is gone. Where the start cannot be learned (`ps` may not run in a sandbox; Windows), the pid alone counts: a
 *  bridge taken as present costs a refusal with its reason, one taken as absent can cost a change in the wrong file. */
export async function stillRuns(pid: number, at: number, started: string | null = null): Promise<boolean> {
  if (!exists(pid)) return false;
  if (process.platform === "win32") return true;
  if (process.platform === "linux") {
    const mark = startMark(pid);
    return mark !== null && (started !== null ? mark === started : !(bootedAt() + Number(mark) * 10 > at + START_SLACK_MS));
  }
  const said = await new Promise<string | null>((resolve) => {
    execFile("/bin/ps", ["-o", "stat=", "-o", "lstart=", "-p", String(pid)], { timeout: 2000, env: { LC_ALL: "C", TZ: "UTC" } },
      // Exit 1 with nothing said: no such process.
      (e, out) => { resolve(e && e.code !== 1 ? null : out.trim()); });
  });
  if (said === null) return true;
  const [, state = "Z", start = ""] = /^(\S+)\s+(.+)$/.exec(said) ?? [];
  return !state.startsWith("Z") && !(Date.parse(start + " UTC") > at + START_SLACK_MS);
}

// When Linux booted (ms since the epoch), or NaN. The ticks counted from there are hundredths of a second (USER_HZ).
function bootedAt(): number {
  try { return Number(/^btime (\d+)$/m.exec(fs.readFileSync("/proc/stat", "utf8"))?.[1]) * 1000; } catch { return NaN; }
}

// When a process started, in clock ticks since the boot (field 22 of /proc/<pid>/stat, proc_pid_stat(5)): with the pid it
// names one process, whatever the wall clock does. Null: not Linux, no such process, or one that has ended (Z, X).
function startMark(pid: number): string | null {
  if (process.platform !== "linux") return null;
  try {
    // The name, in parentheses, may hold anything; the fields after it start with the state.
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return /^[ZX]/.test(fields[0] ?? "Z") ? null : fields[19] ?? null;
  } catch { return null; }
}

/** Write down that this process shares its bridge at `sock`; the returned function takes it back. A config folder that
 *  cannot be written only means that a process with another TMPDIR does not find it. */
export function recordBridge(s: BridgeSettings, sock: string): () => void {
  const file = recordFile(s);
  if (file === null) return () => { /* nothing written */ };
  const started = startMark(process.pid);
  const text = JSON.stringify({ sock, pid: process.pid, at: Date.now(), ...(started === null ? {} : { started }) }) + "\n";
  try { writeFileAtomic(file, text, { mode: 0o600 }); } catch { return () => { /* nothing written */ }; }
  // Only our own: a bridge that has started since wrote its own over it.
  return () => { try { if (fs.readFileSync(file, "utf8") === text) fs.unlinkSync(file); } catch { /* already gone */ } };
}

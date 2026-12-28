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
import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./atomic-write.ts";
import { addressOfSocket } from "./daemon.ts";
import type { ReachableAddress } from "./daemon.ts";
import { isRecord } from "./json-util.ts";
import { thisHost } from "./settings.ts";
import type { BridgeSettings } from "./settings.ts";

/** The record's file for the settings' port, or null when these settings use none. */
function recordFile(s: BridgeSettings): string | null {
  if (thisHost().uid === undefined || !s.token.ok) return null;
  const { source, path: tokenFile } = s.token.resolved;
  return source === "file" && tokenFile !== null ? path.join(path.dirname(tokenFile), `bridge-${s.port}.json`) : null;
}

/** The address the record names, or null: none, not to be trusted, or not a socket for this port. */
export function recordedAddress(s: BridgeSettings): ReachableAddress | null {
  const file = recordFile(s);
  const { uid, platform } = thisHost();
  if (file === null || uid === undefined) return null;
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.uid !== uid || (st.mode & 0o022) !== 0) return null;
    const r = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    return isRecord(r) && typeof r.sock === "string" ? addressOfSocket(r.sock, s.port, uid, platform) : null;
  } catch { return null; }
}

/** Write down that this process shares its bridge at `sock`; the returned function takes it back. A config folder that
 *  cannot be written only means that a process with another TMPDIR does not find it. */
export function recordBridge(s: BridgeSettings, sock: string): () => void {
  const file = recordFile(s);
  if (file === null) return () => { /* nothing written */ };
  const text = JSON.stringify({ sock, pid: process.pid }) + "\n";
  try { writeFileAtomic(file, text, { mode: 0o600 }); } catch { return () => { /* nothing written */ }; }
  // Only our own: a bridge that has started since wrote its own over it.
  return () => { try { if (fs.readFileSync(file, "utf8") === text) fs.unlinkSync(file); } catch { /* already gone */ } };
}

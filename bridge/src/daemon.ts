// daemon.ts — hold the bridge open across many CLI invocations.
//
// WHY this shape. A one-shot `figma-pull` pays a full plugin reconnect every run, and only one
// process can hold port 8787 (server-core.ts exits on EADDRINUSE), so back-to-back pulls are both
// slow and mutually exclusive. The obvious fix — "a flag that opens the connection and leaves it
// open" — does NOT work on its own: a long-running CLI has no way to receive further commands, so it
// would occupy the port while being unreachable, blocking the MCP server and every other CLI call.
//
// So: ONE long-lived process owns the bridge (`--serve`), and every other invocation becomes a thin
// client that forwards its request over a unix socket and exits. Existing commands route through the
// daemon automatically when one is running, and fall back to opening their own bridge when it isn't —
// so nothing about the current usage changes, it just gets faster when a daemon is up.
//
// A unix socket, not a second TCP port: it gets filesystem permissions for free (no login
// equivalent to write), and it cannot be reached from a browser tab the way a loopback port can.
//
// Windows: a named pipe, and a handshake in place of the directory. node:net's IPC there is a named pipe,
// and Bun (libuv underneath) gives it the default security descriptor — Everyone may read it — with no way to
// narrow it, nor for a client to ask who created the server end: another local user could create the name
// first and answer with forged replies. Nothing there plays the part of the 0700 directory below. So on
// win32 the pipe's NAME is derived from the bridge token (daemon-auth.ts pipeName), and before any frame
// both ends prove they hold that token (daemon-auth.ts, which says what that does and does not stop). Every
// serve / stop / lookup below takes that path where its address says so (daemonAddress): win32 by default, and anywhere a
// caller asks (`handshake: true` — the POSIX suites drive the whole exchange that way).
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { AUTH_TIMEOUT_MS, clientHandshake, ipcKey, macEqual, nonce, peerProof, pipeName, serverHandshake } from "./daemon-auth.ts";
import type { IpcAuth } from "./daemon-auth.ts";
import { errMsg, errCode } from "./errmsg.ts";
import { onceLog } from "./once-log.ts";
import { ifDefined, isRecord } from "./json-util.ts";
import { abortReason } from "./abort-reason.ts";
import { deadline, systemClock } from "./clock.ts";
import { replyShapeError } from "./commands.ts";
import type { Cmd, Commands } from "./commands.ts";
import type { ClientRow, ProgressTick } from "./server-core.ts";
import type { Sent } from "./route.ts";
import { exitFlushed } from "./stdio.ts";
import { MAX_TIMER_MS } from "./timeouts.ts";
import { CONTROL, createServedSession } from "./served-session.ts";
import type { About, BridgeGone, DaemonActivity, DaemonBridge, DaemonCommandRequest, DaemonControlRequest, DaemonReply, DaemonStatus, Running, Stopped } from "./served-session.ts";
import type { Clock } from "./clock.ts";

// ---- the daemon socket protocol (newline-delimited JSON, one request -> one reply per connection). The frames, how a
// request frame is checked and what the daemon answers are the served session's (served-session.ts), which reads them;
// this module is the socket around it (serve) and the client end (request / connect / stop / status).
export { daemonRequestError, isDaemonRequest } from "./served-session.ts";
export type { DaemonActivity, DaemonBridge, DaemonCommandRequest, DaemonControlRequest, DaemonRequest, DaemonStatus, Stopped } from "./served-session.ts";

/** A client row as relayed over the socket: the one field routing needs (`connId`) is checked, the rest
 *  is read as the bridge's own describe() wrote it. */
function isClientRow(x: unknown): x is ClientRow {
  return isRecord(x) && typeof x.connId === "string";
}

const finiteOrNull = (v: unknown): v is number | null => v === null || (typeof v === "number" && Number.isFinite(v));
const stringOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
/** The tick exactly as server-core's parseTick normalises it (every field present, null when absent).
 *  Foreign JSON from another process — possibly another build — so it is checked, never cast. */
function isProgressTick(x: unknown): x is ProgressTick {
  if (!isRecord(x)) return false;
  const p = x.page;
  const pageOk = p === null || (isRecord(p) && typeof p.index === "number" && Number.isFinite(p.index) && typeof p.of === "number" && Number.isFinite(p.of) && stringOrNull(p.name));
  return stringOrNull(x.phase) && pageOk && finiteOrNull(x.nodes) && finiteOrNull(x.assets);
}

/** Is this frame a progress frame at all: `progress` present and no `ok` (every reply has `ok`). */
const isProgressShaped = (x: unknown): x is Record<string, unknown> => isRecord(x) && !("ok" in x) && "progress" in x;

function parseDaemonReply(x: unknown): DaemonReply | null {
  if (!isRecord(x)) return null;
  if (x.ok === true) return { ok: true, result: x.result, ...(isClientRow(x.client) ? { client: x.client } : {}) };
  if (x.ok === false) return { ok: false, error: typeof x.error === "string" ? x.error : "daemon error", ...(x.gone === "before" || x.gone === "during" ? { gone: x.gone } : {}) };
  return null;
}

/** What status() hands back: `daemon: true` is the one field every daemon has sent; a daemon from an
 *  OLDER bridge may omit the newer ones (see staleness.ts daemonRowStalenessNote), so the rest is Partial. */
export type DaemonStatusView = Partial<DaemonStatus> & { daemon: true };

function isDaemonStatus(x: unknown): x is DaemonStatusView {
  return isRecord(x) && x.daemon === true;
}

export interface ServeOptions {
  log?: (m: string) => void;
  /** The idle window in ms (0 = none): the holder passes its settings' (settings.ts idleMs). */
  idleMs: number;
  signals?: boolean;
  /** Install installCrashHandlers for this process. Defaults to `signals`: a serve() that owns the
   *  process's signals owns its lifetime too (`dtwin serve`); a host with its own lifetime (the MCP
   *  server passes signals:false) installs its own, and an in-process test passes false. */
  crashHandlers?: boolean;
  /** what holds the bridge (served-session.ts) */
  about?: About;
  /** what `__prove` answers with (served-session.ts) */
  proofKey?: Buffer;
  /** What the session's idle clock runs on (clock.ts; systemClock when absent) — a suite's fake one steps it. */
  clock?: Clock;
  /** the version it reports (served-session.ts): a suite's stand-in for another dtwin; null for one older than 0.4.0 */
  version?: string | null;
}

/** What a request through the daemon takes beside its frame (the frame carries the command, its budget, target
 *  and connect window). Every field optional.
 *  `guardMs`: the outer guard for a daemon that stopped answering entirely (route.ts sizes it, daemonGuardMs).
 *  While ticks arrive it is a SILENCE budget — each tick re-arms it (request() below says why). Absent: none.
 *  `onProgress` opts the request into progress frames and receives each tick, in order, before the promise
 *  settles. A daemon older than progress frames sends none; the request still answers.
 *  `signal`: the caller giving up. Aborting it closes this request's socket, which the daemon reads as its
 *  client leaving — a request still waiting for its plugin is never sent, a sent one gets the plugin a cancel
 *  frame (the served session's leave, served-session.ts), which drops it from the plugin's queue or stops it at its next safe point. Any
 *  daemon, old or new, treats a closed socket that way. */
export interface DaemonRequestOptions {
  guardMs?: number | undefined;
  onProgress?: ((tick: ProgressTick) => void) | undefined;
  signal?: AbortSignal | undefined;
}

/** connect()'s answer when a daemon is live: its socket, and the one way to send a command through it — the
 *  reply, and the connected file the daemon's bridge used (null from an older daemon). */
export interface DaemonConnection {
  sock: string;
  /** the dtwin version of the process behind it, as its `__ping` said; null from one older than 0.4.0, which says none.
   *  The bridge holder does not route through another version (staleness.ts holderVersionProblem). */
  version: string | null;
  /** that process, when its `__ping` said */
  pid: number | null;
  request<C extends Cmd>(msg: DaemonCommandRequest<C>, o?: DaemonRequestOptions): Promise<Sent<C>>;
}

// ---- the address: where the daemon is reached, and keyed on what — resolved ONCE, from values
//
// The socket answers without a token, so on POSIX its DIRECTORY is the access control: only a directory that
// this user owns and nobody else can enter is safe. os.tmpdir() alone is not — on macOS it is a
// per-user 0700 directory, but on Linux it is usually /tmp (mode 1777, shared), where another local
// user could bind the socket name first: our CLI would then take forged replies from their process,
// and our `serve` could not remove their file (sticky bit).
//
// So, on POSIX: $XDG_RUNTIME_DIR when it is an absolute path to a directory that passes the check
// below (the XDG Base Directory spec requires it to be owned by the user with mode 0700); otherwise
// `<tmpdir>/designtwin-<uid>`, created 0700. An existing directory is used only if it is a real
// directory (not a symlink), owned by this uid, with no group/other permission bits. One that fails is
// REFUSED, never chmod-ed: we never create it looser than 0700, so a looser one was opened by someone,
// and whatever it already holds cannot be trusted. Inside a directory that passes, no other user can
// create, replace or remove an entry, so the socket file in it is ours; it is still checked (owner)
// before use, as a second line.
//
// The address is resolved once (daemonAddress); the directory and the socket file are checked again at
// EVERY use (checkedSock), because a long-lived process (the MCP server) resolves it once and uses it for
// hours: a directory someone makes or opens up after the resolution is never trusted unchecked.
//
// No POSIX uids (an injected uid of undefined): the tmpdir unchanged, and no mode bits to check.
// Windows: a named pipe named from the token (daemon-auth.ts pipeName) — no directory, no file, no length
// or owner check: a pipe is not a path in any filesystem, and goes away with the process that holds it.
//
// Length: the kernel limits a Unix socket address to sockaddr_un.sun_path — 108 bytes on Linux, 104 on
// macOS, each with its terminating NUL. Bun does not hand a longer path to the kernel as it is: on Linux
// it binds and connects through /proc/self/fd/<dir fd>/<name> (bun-usockets bsd.c), so any length works
// there. On macOS, only a recent Bun has the equivalent (fchdir into the directory, then the bare name);
// an older one fails with ENAMETOOLONG — and Node (before the Bun port) silently TRUNCATED the path and bound a
// different file. So on macOS a path over 103 bytes is refused here, with the fix named
// (MAX_SOCK_PATH_BYTES), rather than left to whichever of those the running Bun does. It takes a long
// TMPDIR to get there: a default macOS tmpdir is ~48 bytes, so `<tmpdir>/designtwin-<uid>/designtwin-<port>.sock`
// is ~84 bytes; /run/user/<uid>/designtwin-<port>.sock (Linux, XDG_RUNTIME_DIR) ~36.

/** What a daemon address is resolved from — values only: an entry passes its settings' (settings.ts
 *  daemonAddressOf), a suite whichever platform and uid it is checking. Nothing here reads the environment. */
export interface AddressInput {
  /** the bridge port the daemon serves (keyed by port, so two bridges on two ports get two daemons) */
  port: number;
  /** the bridge token the pipe name and the handshake key on (settings.ts daemonTokenOf); null = none saved */
  token: string | null;
  /** win32 is a named pipe, and handshakes by default */
  platform: NodeJS.Platform;
  /** the owner the socket directory and file must have; undefined = no POSIX uids (Windows) */
  uid: number | undefined;
  /** the base for the fallback socket directory, and where an earlier build's socket lived (os.tmpdir()) */
  tmpdir: string;
  /** XDG_RUNTIME_DIR as the entry read it */
  runtimeDir?: string | undefined;
  /** prove the token before any frame (daemon-auth.ts) — on for win32 unless told otherwise, elsewhere only when
   *  asked (the POSIX suites drive the whole exchange that way). Both ends of one daemon must agree: a handshaking
   *  client never writes before the hello, and a handshaking server drops a frame that comes first. */
  handshake?: boolean;
}

/** Where a daemon is reached: its socket or pipe and the handshake a connection starts with — or why there is
 *  none (daemonAddress). */
export type DaemonAddress = ReachableAddress | RefusedAddress;

export interface ReachableAddress {
  readonly ok: true;
  readonly port: number;
  readonly platform: NodeJS.Platform;
  /** the socket path (POSIX) or the pipe name (win32) */
  readonly sock: string;
  readonly pipe: boolean;
  /** the handshake, or null where the socket's directory is the check */
  readonly auth: IpcAuth | null;
  /** POSIX with uids: the directory checked at every use, and whether this module makes it (the fallback under the
   *  tmpdir — never XDG_RUNTIME_DIR, which is the system's) */
  readonly dir: { readonly path: string; readonly uid: number; readonly make: boolean } | null;
  readonly legacy: LegacyPlace | null;
}

/** Where a daemon from an earlier build listened (<tmpdir>/designtwin-<port>.sock) when that is not the current socket,
 *  and the owner a socket there must have to be ours. Kept on a refused address too (a current path too long): that
 *  old daemon may well be what holds the port. */
export interface LegacyPlace { readonly sock: string; readonly uid: number }

export interface RefusedAddress {
  readonly ok: false;
  readonly port: number;
  readonly why: string;
  /** refused for want of a token (a pipe, or a handshake, with none saved): no daemon of ours can be there */
  readonly noToken: boolean;
  readonly legacy: LegacyPlace | null;
}

/** Why a handshaking daemon cannot be named or served: no token to key it on. */
export const NO_DAEMON_TOKEN = "no bridge token is saved yet, so the daemon's pipe cannot be named — start a bridge once (any dtwin command that connects to Figma saves one) and try again";

/** THE resolution: the daemon's socket (POSIX) or pipe (win32) for `port`, and its handshake — or a refusal with
 *  its reason (no token to name a pipe or key a handshake; a socket path too long for the platform). The only
 *  filesystem look is whether XDG_RUNTIME_DIR is private now; the directory chosen is checked again at each use. */
export function daemonAddress(i: AddressInput): DaemonAddress {
  const { port, token, platform, uid } = i;
  const handshake = i.handshake ?? platform === "win32";
  const refuse = (why: string, noToken = false, legacy: LegacyPlace | null = null): RefusedAddress => ({ ok: false, port, why, noToken, legacy });
  if (token === null && (handshake || platform === "win32")) return refuse(NO_DAEMON_TOKEN, true);
  const authFor = (sock: string): IpcAuth | null => (handshake && token !== null ? { key: ipcKey(token), name: sock } : null);
  if (platform === "win32" && token !== null) {
    const sock = pipeName(token, port);
    return { ok: true, port, platform, sock, pipe: true, auth: authFor(sock), dir: null, legacy: null };
  }
  const name = `designtwin-${port}.sock`;
  const xdg = i.runtimeDir;
  const dir = uid === undefined ? null
    : xdg && path.isAbsolute(xdg) && privateDirProblem(xdg, uid) === null ? { path: xdg, uid, make: false }
    : { path: path.join(i.tmpdir, `designtwin-${uid}`), uid, make: true };
  const sock = path.join(dir?.path ?? i.tmpdir, name);
  // No build ever served a daemon on Windows before the pipe; without uids the current location IS the tmpdir.
  const old = path.join(i.tmpdir, name);
  const legacy = dir && old !== sock ? { sock: old, uid: dir.uid } : null;
  const tooLong = sockLengthProblem(sock, platform);
  if (tooLong) return refuse(tooLong, false, legacy);
  return { ok: true, port, platform, sock, pipe: false, auth: authFor(sock), dir, legacy };
}

/** The address of a socket somebody else named (bridge-record.ts), or null when it cannot be a daemon's for `port`. Its
 *  folder and owner are checked at every use, as for one resolved here (checkedSock); nothing is ever created for it. */
export function addressOfSocket(sock: string, port: number, uid: number, platform: NodeJS.Platform): ReachableAddress | null {
  if (!path.isAbsolute(sock) || path.basename(sock) !== `designtwin-${port}.sock` || sockLengthProblem(sock, platform)) return null;
  return { ok: true, port, platform, sock, pipe: false, auth: null, dir: { path: path.dirname(sock), uid, make: false }, legacy: null };
}

/** The refusal when something that cannot prove the token holds the daemon's name: not ours, and nothing
 *  was sent to it. ONE spelling (serve, and a request whose daemon fails the handshake). */
export function foreignHolder(sock: string): Error {
  return new Error(`${sock} is held by a process that could not prove it knows your bridge token — not a dtwin daemon of yours, so nothing was sent to it. ` +
    "If it outlives your own dtwin sessions, another user may be squatting the name: `dtwin --rotate-token` moves the daemon to a new one.");
}

/** Why `dir` is not safe to hold this user's socket, or null when it is. */
export function privateDirProblem(dir: string, uid: number): string | null {
  let st: fs.Stats;
  try { st = fs.lstatSync(dir); } catch (e) { return "cannot stat it (" + errMsg(e) + ")"; }
  if (st.isSymbolicLink()) return "it is a symlink";
  if (!st.isDirectory()) return "it is not a directory";
  if (st.uid !== uid) return `it is owned by uid ${st.uid}, not ${uid}`;
  if ((st.mode & 0o077) !== 0) return `its mode is ${(st.mode & 0o777).toString(8).padStart(4, "0")} (group/other may access it; it must be 0700)`;
  return null;
}

/** What to do about a refused socket location — quoted by every refusal, and by `dtwin doctor`. */
export const SOCK_FIX = "Remove it (or have its owner remove it), or point XDG_RUNTIME_DIR or TMPDIR at a directory only you can access.";

/** Why the existing file at `sock` must not be used (connected to, or removed), or null — also null
 *  when there is no file yet. */
export function sockFileProblem(sock: string, uid: number): string | null {
  let st: fs.Stats;
  try { st = fs.lstatSync(sock); } catch { return null; }
  return st.uid === uid ? null : `it is owned by uid ${st.uid}, not ${uid}`;
}

/** The longest socket path (bytes, without the NUL) `platform` is held to — see "Length" above. Only
 *  macOS has one: on Linux Bun reaches any length through /proc/self/fd. */
export const MAX_SOCK_PATH_BYTES: Partial<Record<NodeJS.Platform, number>> = { darwin: 103 };

/** Why `sock` is too long to be a socket path on `platform`, or null. */
export function sockLengthProblem(sock: string, platform: NodeJS.Platform = process.platform): string | null {
  const max = MAX_SOCK_PATH_BYTES[platform];
  const bytes = Buffer.byteLength(sock);
  if (max === undefined || bytes <= max) return null;
  return `refusing to use ${sock} as the dtwin daemon socket: it is ${bytes} bytes, and a Unix socket path on ${platform === "darwin" ? "macOS" : platform} is limited to ${max}. ` +
    "Point XDG_RUNTIME_DIR or TMPDIR at a shorter directory only you can access.";
}

// The socket of `a`, its directory checked NOW. `make` (serve, assertNoDaemon): the fallback directory is created
// if it is missing. A lookup (`make` false) creates nothing: a directory that does not exist yet is null — no
// daemon can be listening in it. Throws the refusal when the directory, or a socket file already in it, is not
// this user's own.
function checkedSock(a: ReachableAddress, make: boolean): string | null {
  if (!a.dir) return a.sock;
  const { path: dir, uid } = a.dir;
  if (make && a.dir.make) {
    // mode is narrowed further by the umask, never widened; an existing directory is left as it is and
    // judged by the check below.
    try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (e) { if (errCode(e) !== "EEXIST") throw e; }
  } else if (!make) {
    try { fs.lstatSync(dir); } catch (e) { if (errCode(e) === "ENOENT") return null; }
  }
  const bad = privateDirProblem(dir, uid);
  if (bad) throw new Error(`refusing to use ${dir} for the dtwin daemon socket: ${bad}. ${SOCK_FIX}`);
  const file = sockFileProblem(a.sock, uid);
  if (file) throw new Error(`refusing to use ${a.sock} as the dtwin daemon socket: ${file}. ${SOCK_FIX}`);
  return a.sock;
}

/** The socket to serve at `a` — its directory created if needed, and checked (stop and the lookups create nothing).
 *  Throws the address's refusal, or the location's. */
export function sockPath(a: DaemonAddress): string {
  if (!a.ok) throw new Error(a.why);
  return checkedSock(a, true) ?? a.sock;
}

/** The directory the daemon socket lives in — created if needed, and checked (POSIX: a pipe has none, and throws). */
export function sockDir(a: DaemonAddress): string {
  if (a.ok && a.pipe) throw new Error(`${a.sock} is a named pipe: it has no socket directory`);
  return path.dirname(sockPath(a));
}

/** Why the daemon at `a` cannot be used, or null when it can — the refusal as a value, without creating anything.
 *  Null for a pipe (the handshake is its check) and for want of a token (no daemon of ours can be there). */
export function sockProblem(a: DaemonAddress): string | null {
  if (!a.ok) return a.noToken ? null : a.why;
  try { checkedSock(a, false); return null; } catch (e) { return errMsg(e); }
}

// A refused location must not take every command down with it. Anyone able to create
// <tmpdir>/designtwin-<uid> first (a shared /tmp) could otherwise lock this user out of dtwin
// entirely. So the "is a daemon running?" lookups (connect, status) read a refusal as "no daemon" —
// the one-shot path then runs exactly as it does without a daemon — and say so ONCE per process, on
// stderr (stdout is the MCP server's protocol channel, and a CLI's data). No token is no daemon, silently.
let refusalWarned = false;
function lookup(a: DaemonAddress, quiet = false): ReachableAddress | null {
  const warn = (why: string): null => {
    if (!refusalWarned && !quiet) {
      refusalWarned = true;
      console.error("[dtwin] " + why + " Going on without a daemon.");
    }
    return null;
  };
  if (!a.ok) return a.noToken ? null : warn(a.why);
  try { return checkedSock(a, false) === null ? null : a; } catch (e) { return warn(errMsg(e)); }
}

/** The socket of a daemon started by an earlier dtwin build, which listened directly in the tmpdir
 *  (<tmpdir>/designtwin-<port>.sock) — when a socket owned by this user is there and it is not the
 *  current location; otherwise null. Only ever used to stop that daemon or to name it in an error. */
export function legacySock(a: DaemonAddress): string | null {
  if (!a.legacy) return null;
  const { sock, uid } = a.legacy;
  let st: fs.Stats;
  try { st = fs.lstatSync(sock); } catch { return null; }
  return st.isSocket() && st.uid === uid ? sock : null;
}

// Newline-delimited JSON. JSON.stringify escapes literal newlines, so a bare "\n" is an unambiguous
// frame terminator even for a 24MB export — but the frame can arrive in many chunks, so callers must
// buffer until they see one. Both sides use this to avoid two subtly different reassembly loops.
// Chunks are strings: every socket fed here has setEncoding("utf8"), whose decoder holds back a
// multi-byte character split across reads. Only the NEW chunk is searched for "\n", and the pieces
// of an unfinished frame are joined once, when its newline arrives: appending to one buffer and
// searching it from the start on every chunk is quadratic in the frame size (a 100 MB export in
// 64 KB reads spent tens of seconds just being split).
export function framer(onFrame: (line: string) => void): (chunk: string) => void {
  let parts: string[] = [];
  return (chunk) => {
    let start = 0;
    let i;
    while ((i = chunk.indexOf("\n", start)) >= 0) {
      const tail = chunk.slice(start, i);
      start = i + 1;
      let line = tail;
      if (parts.length) { parts.push(tail); line = parts.join(""); parts = []; }
      if (line) onFrame(line);
    }
    if (start < chunk.length) parts.push(start ? chunk.slice(start) : chunk);
  };
}

// How much of a frame one socket write carries (frameWriter).
const WRITE_BYTES = 64 * 1024;

/** The part of a net.Socket a frameWriter uses. */
export interface WireSocket {
  write(chunk: Uint8Array): boolean;
  end(): unknown;
  once(event: "drain", fn: () => void): unknown;
}

/** One connection's outgoing frames. */
export interface FrameWriter {
  /** Queues one frame (a line, without its newline) behind every frame sent before it. */
  send(line: string): void;
  /** The peer sent its last byte: what is queued still goes out, then our side ends. Later frames are dropped. */
  end(): void;
  /** The connection is gone: drops what is queued. */
  close(): void;
}

// The sending half of framer. A frame goes out in WRITE_BYTES pieces, the next one only once the socket has room again
// ("drain"): Bun moves everything it has not sent yet to the front of its buffer each time the peer reads a little, so
// one write of the whole frame takes quadratic time (40 MB: 2 s of CPU, and a daemon that answers nobody else in it).
// Queueing every piece in the socket at once is no better: they are joined into one write again.
// Frames never mix: one starts only after the last piece of the one before it. The pieces are cut in the encoded
// BYTES, so a character may be split between two; the reader's setEncoding decoder puts it together (framer, above).
export function frameWriter(conn: WireSocket): FrameWriter {
  let waiting: string[] = [];
  let frame: Buffer | null = null; // the frame being sent…
  let at = 0;                      // …and how much of it has been written
  let full = false;                // the last write filled the socket; its "drain" goes on
  let state: "open" | "ending" | "closed" = "open";
  const close = (): void => { state = "closed"; waiting = []; frame = null; };
  const pump = (): void => {
    try {
      while (!full && state !== "closed") {
        if (!frame) {
          const line = waiting.shift();
          if (line === undefined) break;
          frame = Buffer.from(line + "\n", "utf8");
          at = 0;
        }
        const piece = frame.subarray(at, at + WRITE_BYTES);
        at += piece.length;
        if (at >= frame.length) frame = null;
        if (!conn.write(piece)) {
          full = true;
          conn.once("drain", () => { full = false; pump(); });
        }
      }
      // end() lets the socket finish what it still holds, so a full one needs no wait here.
      if (state === "ending" && !frame && !waiting.length) { state = "closed"; conn.end(); }
    } catch { close(); /* the client went away mid-reply */ }
  };
  return {
    send(line) { if (state === "open") { waiting.push(line); pump(); } },
    end() { if (state === "open") { state = "ending"; pump(); } },
    close,
  };
}

// ---------------------------------------------------------------- server

/** The refusal `--serve` gives when a daemon already holds this socket. ONE spelling: figma-pull.ts
 *  asks before it opens a bridge of its own, and serve() asks again right before listening. */
export class AlreadyRunningError extends Error {
  constructor(sock: string) {
    super(`a dtwin daemon is already running on ${sock} — stop it with --stop`);
    this.name = "AlreadyRunningError";
  }
}
export const alreadyRunning = (sock: string): Error => new AlreadyRunningError(sock);

/** Something accepted the connection at `sock` and then said nothing for the whole wait: a daemon too busy to answer
 *  (or suspended), or a process that is no daemon at all. Which one cannot be told, so it is neither used nor stopped
 *  nor replaced. `outcome`: what the caller did, or did not do, about it. */
export class SilentHolderError extends Error {
  /** the process, when it is known */
  readonly pid: number | null;
  /** `waited`: for how long (ms); or the pid of a process that takes no more connections, as many are waiting already
   *  (it is suspended: bridge-record.ts holderRunning) */
  constructor(sock: string, waited: number | { pid: number }, outcome = "") {
    super((typeof waited === "number"
      ? `the process that holds ${sock} did not answer within ${Math.round(waited / 100) / 10}s. It may be a dtwin daemon that is busy or stuck.`
      : `the dtwin process that holds ${sock} (pid ${waited.pid}) is running but takes no more connections. It is suspended or stuck.`) +
      `${outcome && " " + outcome} Try again in a moment, or end that process yourself if it stays like this.`);
    this.name = "SilentHolderError";
    this.pid = typeof waited === "number" ? null : waited.pid;
  }
}

/** A connection that had no answer in time and was left open for it. A process that is suspended never takes a connection
 *  off its queue, closed or not, so one that is asked again and again keeps this one instead of making the next. `over`:
 *  it was answered or has ended, so there is something to look at. It never keeps this process alive. */
export interface Unanswered { over: Promise<void>; drop(): void }
/** Takes the connection over; without one it is closed when the time is up. */
export type Hold = (u: Unanswered) => void;
function leaveOpen(conn: net.Socket, hold: Hold): () => void {
  let settle: () => void = () => {};
  const over = new Promise<void>((r) => { settle = r; });
  const end = (): void => { try { conn.destroy(); } catch { /* already gone */ } settle(); };
  conn.unref();
  hold({ over, drop: end });
  return end;
}

// Why a socket cannot be served on, by what the probe found there; null when nothing holds it.
function takenBy(held: ProbeResult, sock: string, waitedMs: number): Error | null {
  if (held === "live") return alreadyRunning(sock);
  if (held === "foreign") return foreignHolder(sock);
  if (held === "silent") return new SilentHolderError(sock, waitedMs, "Not starting another one on that socket.");
  return null;
}

/** The socket path at `a` — or a throw: the address's refusal, a refused location, a LIVE daemon already answering on
 *  it, something that accepted and never answered (SilentHolderError), or (handshaking) something that cannot prove
 *  the token holding the name (foreignHolder). */
export async function assertNoDaemon(a: DaemonAddress, waitMs = ANSWER_WAIT_MS): Promise<string> {
  return (await unclaimed(a, waitMs)).sock;
}

async function unclaimed(a: DaemonAddress, waitMs = ANSWER_WAIT_MS): Promise<ReachableAddress> {
  if (!a.ok) throw new Error(a.why);
  const sock = sockPath(a);
  // A socket file left by a crashed daemon is NOT a running daemon. Probing it first (rather than
  // unlinking unconditionally) is what keeps `--serve` from silently stealing a live daemon's socket.
  const taken = takenBy(await probePatiently(sock, a.auth, waitMs), sock, waitMs);
  if (taken) throw taken;
  return a;
}

// The `exit` hook that removes the socket file when a `signals: false` host (the MCP server) goes
// away. Registered ONCE per process, over a set of live socket paths: figma-mcp re-serves after every
// `dtwin stop`, and a listener per serve() call would pile up (and warn) over a long session.
const exitUnlink = new Set<string>();
let exitHooked = false;
function unlinkOnExit(sock: string): () => void {
  exitUnlink.add(sock);
  if (!exitHooked) {
    exitHooked = true;
    process.on("exit", () => { for (const s of exitUnlink) { try { fs.unlinkSync(s); } catch { /* already gone */ } } });
  }
  return () => { exitUnlink.delete(sock); };
}

// Last-resort handlers for the LONG-LIVED processes only (the `dtwin serve` daemon, the MCP server) —
// never a one-shot CLI run, where the runtime's default (print the stack, exit non-zero) is already right.
// Both log ONE line through errMsg, so the cause reaches stderr the process's own log format.
//  - uncaughtException: log, run `cleanup` (synchronous only), then exit 1. The Node docs are explicit
//    that carrying on is unsafe: "The correct use of 'uncaughtException' is to perform synchronous
//    cleanup of allocated resources (e.g. file descriptors, handles, etc) before shutting down the
//    process. It is not safe to resume normal operation after 'uncaughtException'."
//  - unhandledRejection: log only. A stray rejected promise (a tool whose caller went away, a late
//    socket write) must not take down the user's whole stdio MCP session or a daemon mid-export with it.
// Installed at most once per process: figma-mcp re-serves after every `dtwin stop`. Each call's `cleanup` is kept,
// though (the MCP server installs first, with its own; a serve() that installs too adds the daemon's shutdown), and all
// of them run, in order, each in its own try — the returned function drops that cleanup again (a stopped daemon).
// The cleanups are what release the PORT and the socket: Bun.serve's stop() and net.Server's close() stop listening
// synchronously, so by the time the exit waits on stderr the port is already free for the next bridge. That wait is
// capped short (CRASH_FLUSH_CAP_MS): a host restarting the server right away must not find the old process still
// holding 8787 — or still alive — because a reader stopped draining its stderr.
const CRASH_FLUSH_CAP_MS = 200;
// The first SIGINT / SIGTERM's wait for stderr (serve() below); a second one does not wait at all.
const SIGNAL_FLUSH_CAP_MS = 300;
let crashHandlersInstalled = false;
const crashCleanups = new Set<() => void>();
export function installCrashHandlers(log: (m: string) => void, cleanup?: () => void): () => void {
  if (cleanup) crashCleanups.add(cleanup);
  const forget = (): void => { if (cleanup) crashCleanups.delete(cleanup); };
  if (crashHandlersInstalled) return forget;
  crashHandlersInstalled = true;
  process.on("unhandledRejection", (reason) => {
    log("unhandled promise rejection (continuing): " + errMsg(reason));
  });
  process.on("uncaughtException", (e) => {
    // Say why, release (synchronously: the port and socket are free before anything waits), then wait — briefly — for
    // those lines to reach stderr.
    log("uncaught exception — exiting: " + errMsg(e));
    for (const c of [...crashCleanups]) { try { c(); } catch { /* exiting anyway */ } }
    exitFlushed(1, CRASH_FLUSH_CAP_MS);
  });
  return forget;
}

/** serve()'s handle: the socket it listens on, and the served session's own (served-session.ts) — `activity()` (what
 *  the socket has seen, which a host reads to decide whether OTHER processes use it), `idleOut(ms)` ((re)arms the idle
 *  shutdown with a window of `ms`, 0 disarms it, and checks once AT ONCE) and `shutdown()`. */
export interface ServeHandle {
  sock: string;
  shutdown: () => void;
  /** shut down once no change to a file is running through the socket (served-session.ts); true when that was at once */
  retire(): boolean;
  activity(): DaemonActivity;
  idleOut(ms: number): void;
}

// serve() is the socket adapter around the served session (served-session.ts): the net.Server, the listen race and
// takeover of a stale socket file, the handshake, and the process's signals and crash hooks. What a frame is, what the
// daemon answers, the idle decision and cancel-on-leave are the session's.
export function serve(bridge: DaemonBridge, at: DaemonAddress, { log, idleMs: idleWindow, signals = true, crashHandlers = signals, clock, about, proofKey, version }: ServeOptions): Promise<ServeHandle> {
  return unclaimed(at).then(({ sock, pipe, auth }) => {
    // A pipe (win32) has no file: nothing stale to remove before listening, or after. `auth`: every client proves
    // the token before its first frame is read (null: the directory is the check).
    if (!pipe) { try { fs.unlinkSync(sock); } catch { /* nothing to clean up */ } }

    let forgetExit: (() => void) | null = null;
    let forgetCrash: (() => void) | null = null;
    // The session's shutdown lets the socket go FIRST (release), synchronously: stop listening, remove the socket file,
    // drop the process hooks — then it aborts its requests and closes the bridge.
    const session = createServedSession(bridge, {
      idleMs: idleWindow,
      ...ifDefined("clock", clock),
      ...ifDefined("log", log),
      ...ifDefined("about", about),
      ...ifDefined("proofKey", proofKey),
      ...ifDefined("version", version),
      release: () => {
        try { server.close(); } catch { /* already closed */ }
        if (!pipe) { try { fs.unlinkSync(sock); } catch { /* already gone */ } }
        if (forgetExit) { forgetExit(); forgetExit = null; }
        if (forgetCrash) { forgetCrash(); forgetCrash = null; }
        // A connection its client never closes (a suspended process) must not keep this process alive. After a moment, so
        // that the last replies still go out.
        setTimeout(() => { for (const c of conns) c.destroy(); }, 2000).unref();
      },
    });
    const conns = new Set<net.Socket>();
    const shutdown = session.shutdown;

    // allowHalfOpen: without it the socket ends our side itself as soon as the peer ends its own, cutting off the part
    // of a reply that frameWriter has not written yet. The 'end' handler below ends it instead, after that part.
    const server = net.createServer({ allowHalfOpen: true }, (conn) => {
      conn.setEncoding("utf8");
      const out = frameWriter(conn);
      const client = session.connect((frame) => { try { out.send(JSON.stringify(frame)); } catch { /* not sendable */ } });
      // 'end' counts as leaving too: our side ends right after a reply already on its way, so no later one could be
      // sent. Ended BEFORE leave(), whose aborted requests would each still answer with an error frame.
      conn.on("end", () => { out.end(); client.leave(); });
      conns.add(conn);
      conn.on("close", () => { conns.delete(conn); out.close(); client.leave(); });
      // A client that dies mid-export must not take the daemon with it: a write would emit EPIPE on a dead
      // socket, which is an unhandled 'error' event => process exit.
      conn.on("error", () => { out.close(); client.leave(); });
      const onFrames = framer(client.line);
      if (!auth) { conn.on("data", onFrames); return; }
      // Handshaking: until the client has proved the token, its bytes go to the handshake (capped, timed),
      // never to the frame reader — so no __ping, no __status and no request is read, and no activity
      // counted, before that. A failure is a silent destroy: the peer learns only that the pipe closed.
      const hs = serverHandshake(auth, {
        write: (line) => { try { conn.write(line + "\n"); } catch { /* the client went away */ } },
        sink: onFrames,
        fail: () => { try { conn.destroy(); } catch { /* already gone */ } },
      });
      conn.on("data", hs.data);
      conn.on("close", hs.stop);
    });

    // Ctrl-C / kill must remove the socket file, or the next --serve refuses to start against a
    // socket nobody is listening on. `as const`: process.on's overload wants NodeJS.Signals, not string.
    // shutdown() releases the socket file, the socket and the port synchronously; the exit then waits for the log lines
    // to reach stderr — briefly (SIGNAL_FLUSH_CAP_MS: Ctrl-C must feel instant, and a supervisor's SIGKILL follows its
    // SIGTERM soon after). A SECOND signal is a person (or supervisor) insisting: exit at once, waiting on nothing.
    if (signals) {
      let signalled = false;
      for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => {
        if (signalled) { exitFlushed(0, 0); return; }
        signalled = true;
        shutdown();
        exitFlushed(0, SIGNAL_FLUSH_CAP_MS);
      });
    }
    // A host that exits some other way (the MCP server ends when its stdio closes) still must not
    // leave the socket file behind for the next probe to trip over. One process-level hook, and this
    // socket is forgotten again on shutdown (the MCP server re-serves after every `dtwin stop`).
    else if (!pipe) forgetExit = unlinkOnExit(sock);
    // shutdown() is synchronous (closes the servers, unlinks the socket file), so it is exactly the
    // "synchronous cleanup" the Node docs allow an uncaughtException handler before it exits.
    if (crashHandlers) forgetCrash = installCrashHandlers(log ?? ((m) => console.error("[dtwin] " + m)), shutdown);

    const handle: ServeHandle = { sock, shutdown, retire: session.retire, activity: session.activity, idleOut: session.idleOut };
    return new Promise<ServeHandle>((resolve, reject) => {
      const onListening = () => {
        if (log) log(`daemon listening on ${sock} (pid ${process.pid}) — stop it with: dtwin --stop`);
        resolve(handle);
      };
      // The probe-then-unlink-then-listen window is a race: another `--serve` can bind between our
      // probe and our listen. EADDRINUSE from listen() is that case — re-probe, and either refuse
      // (it is alive) or take over the stale file it left (it is not), exactly once.
      // A pipe has no stale file to take over: a name that is taken is held by a live process, ours
      // (alreadyRunning) or not (foreignHolder). And ANY listen error there is read as "taken, maybe":
      // Bun has reported a taken pipe name as ERR_INVALID_ARG_TYPE, not EADDRINUSE, so the re-probe
      // decides, and an error with nothing holding the name is passed on as it came.
      const failed = (e: NodeJS.ErrnoException): void => {
        if (!pipe && e.code !== "EADDRINUSE") return reject(e);
        probePatiently(sock, auth, ANSWER_WAIT_MS).then((held) => {
          const taken = takenBy(held, sock, ANSWER_WAIT_MS);
          if (taken) return reject(taken);
          if (pipe) return reject(e);
          try { fs.unlinkSync(sock); } catch { /* gone already */ }
          server.once("error", reject);
          server.listen(sock, onListening);
        }, reject);
      };
      server.once("error", failed);
      // A listen that throws instead of emitting (a runtime's pipe-path bug) takes the same road.
      try { server.listen(sock, onListening); } catch (e) { server.removeListener("error", failed); failed(e as NodeJS.ErrnoException); }
    });
  });
}

// ---------------------------------------------------------------- client

// Is there a LIVE daemon? A stale socket file (crashed daemon) answers ECONNREFUSED at once, and must read as "no
// daemon" rather than hanging or erroring — otherwise one crash makes every later CLI run fail. A daemon whose event
// loop is busy (serializing a large reply, say) looks different: the kernel accepts the connection for it, and the
// answer comes once it is free. So an accepted connection gets ANSWER_WAIT_MS, and one that stays silent for all of it
// is "silent", never "none": it holds the socket, whatever it is.

/** What holds `sock`: "live" — a daemon that answered (and, handshaking, proved the token); "none" — nothing, a stale
 *  file, a daemon that says it has shut down, or (not handshaking) something that hung up or answered as no daemon does; "silent" — something that accepted
 *  the connection and had not answered when the time ran out: a busy daemon, or no daemon at all; "foreign" —
 *  handshaking, something that hung up or did not prove the token (a squatter). */
export type ProbeResult = "live" | "none" | "silent" | "foreign";

// How long a daemon gets to answer a __ping, a __status or a __shutdown. It answers them itself, never the plugin, so
// only its own busy spells count: a few seconds for a very large export. A process that never answers holds a command
// up by this much and no more.
const ANSWER_WAIT_MS = 10_000;
// When a wait for the answer is worth a line on stderr.
const ANSWER_NOTICE_MS = 1500;

// The lines about a holder that is slow or silent: a session looks at the socket on every call, and one line is enough
// until the holder answers.
const holders = onceLog((line) => { console.error("[dtwin] " + line); });

// ask(), which says on stderr that it is waiting once that takes a while.
async function askPatiently(sock: string, auth: IpcAuth | null, cmd: Asked, waitMs: number, look = false, hold?: Hold): Promise<{ held: ProbeResult; reply: DaemonReply | null }> {
  const notice = setTimeout(() => {
    holders.say("wait " + sock, `the process that holds ${sock} has not answered yet (a daemon may be busy) — waiting up to ${Math.round(waitMs / 1000)}s for it.`);
  }, ANSWER_NOTICE_MS);
  try {
    const r = await ask(sock, auth, cmd, waitMs, look, {}, hold);
    if (r.held !== "silent") for (const topic of ["wait ", "silent "]) holders.over(topic + sock);
    return r;
  } finally { clearTimeout(notice); }
}

async function probePatiently(sock: string, auth: IpcAuth | null, waitMs: number, look = false): Promise<ProbeResult> {
  return (await pingPatiently(sock, auth, waitMs, look)).held;
}
// The same, with what a live one answered.
async function pingPatiently(sock: string, auth: IpcAuth | null, waitMs: number, look = false): Promise<{ held: ProbeResult; reply: DaemonReply | null }> {
  const first = await askPatiently(sock, auth, "__ping", waitMs, look);
  if (first.held !== "foreign") return first;
  // A daemon that ended while it was being waited for hung up just as a squatter does. A second look tells: its name
  // is free now.
  const again = await ask(sock, auth, "__ping", Math.min(waitMs, ANSWER_NOTICE_MS), look);
  return again.held === "silent" ? { held: "foreign", reply: null } : again;
}

/** Is a live daemon answering on `sock` right now, within `timeoutMs`? */
export function probe(sock: string, timeoutMs = ANSWER_WAIT_MS, auth: IpcAuth | null = null): Promise<boolean> {
  return ask(sock, auth, "__ping", timeoutMs).then((r) => r.held === "live");
}

// One control frame (`__ping`, `__status`) on ONE connection, with the probe's reading of what holds the socket: the
// daemon's reply when it is "live". A status is its own probe — no second connection after a __ping.
type Asked = "__ping" | "__status" | "__prove";
function ask(sock: string, auth: IpcAuth | null, cmd: Asked, timeoutMs: number, look = false, more: Partial<DaemonControlRequest> = {}, hold?: Hold): Promise<{ held: ProbeResult; reply: DaemonReply | null }> {
  return new Promise<{ held: ProbeResult; reply: DaemonReply | null }>((resolve) => {
    let done = false;
    let connected = false;
    let stopHs = (): void => {};
    let left: (() => void) | null = null; // left open after the time was up (leaveOpen)
    let c: net.Socket | null = null;
    // Handshaking, a peer that accepted and then failed holds the name: "foreign", not "none".
    const failed = (): ProbeResult => (connected && auth ? "foreign" : "none");
    // One more turn of the loop before giving up, as the handshake's own timeout does (daemon-auth.ts gate): when it is
    // THIS process that was blocked, the answer may already be waiting to be read.
    const t = setTimeout(() => setImmediate(() => finish("silent")), timeoutMs);
    function finish(v: ProbeResult, reply: DaemonReply | null = null): void {
      if (done) { left?.(); return; }
      done = true;
      clearTimeout(t);
      if (v === "silent" && hold && c) {
        left = leaveOpen(c, hold);
        return resolve({ held: v, reply });
      }
      stopHs();
      try { if (v === "live") c?.end(); else c?.destroy(); } catch { /* already gone */ }
      resolve({ held: v, reply });
    }
    try { c = net.createConnection(sock); } catch { return finish("none"); }
    const conn = c;
    conn.on("error", () => finish(failed()));
    // Hung up without an answer (a daemon killed while it was being waited for): nothing more will come.
    conn.on("close", () => finish(failed()));
    conn.setEncoding("utf8");
    const ping = (): void => { try { conn.write(JSON.stringify({ ...more, cmd, ...(look ? { look } : {}) }) + "\n"); } catch { finish(failed()); } };
    // Only a daemon REPLY is a daemon: a handshaking daemon's hello reaching a client that does not handshake
    // (it wrote its __ping first) is not one, and neither is anything else that happens to write a line.
    const onFrame = framer((line) => {
      let parsed: unknown;
      try { parsed = JSON.parse(line) as unknown; } catch { return finish(failed()); }
      const reply = parseDaemonReply(parsed);
      if (!reply) return finish(failed());
      // One that has shut down still answers a connection it took before that, and says so: there is no daemon any more.
      if (!reply.ok && reply.gone === "before") return finish("none");
      finish("live", reply);
    });
    if (!auth) {
      conn.on("data", onFrame);
      conn.on("connect", () => { connected = true; ping(); });
      return;
    }
    const hs = clientHandshake(auth, {
      write: (l) => { try { conn.write(l + "\n"); } catch { /* the error handler settles it */ } },
      sink: onFrame,
      ready: ping,
      fail: () => finish("foreign"),
      // `t` above ends a silent exchange first: silence is not a failed proof. One left open has no end.
      timeoutMs: hold ? MAX_TIMER_MS : timeoutMs * 2,
    });
    stopHs = hs.stop;
    conn.on("data", hs.data);
    conn.on("connect", () => { connected = true; });
  });
}

/** The process that held the bridge ended before it answered. `when`: whether the request can have reached the plugin —
 *  the bridge holder (bridge-holder.ts) sends one that did not, and any read, again on the next bridge. */
export class BridgeGoneError extends Error {
  readonly when: BridgeGone;
  constructor(when: BridgeGone, why: string) {
    super(`the dtwin process that held the bridge ended before it answered (${why}). ` + (when === "before"
      ? "Nothing was sent to Figma: try again."
      : "If this was a change to the file, look at the file before you send it again: it may have been applied."));
    this.name = "BridgeGoneError";
    this.when = when;
  }
}

// One request through a running daemon. Rejects (rather than falling back) once connected: a daemon
// that answered __ping and then failed is a real error the caller should see, not a reason to
// silently open a second bridge that would then hit EADDRINUSE against the daemon itself.
//
// `onProgress` opts the request into progress frames (`progress: true` on the wire) and receives each
// well-formed tick. A progress frame is never the reply: it is dispatched and the reader reads on. A
// malformed one (a bad tick, or a frame this client never asked for) is DROPPED, not fatal — a tick is
// advisory, and losing one must never cost the caller its export. A throwing listener is its own
// failure, as in server-core's relay.
//
// Timeout: `timeoutMs` is the outer guard for a daemon that stopped answering entirely (the daemon's
// own per-command budget, msg.timeoutMs, still bounds the whole command on the bridge side). Every
// progress frame RE-ARMS it: a tick is proof the daemon and the plugin are both alive. So with progress
// flowing the guard is a silence budget; without progress it is the same total budget it always was. It is
// clock.ts's deadline — the rule the bridge's own budgets run on (pending-requests.ts), stepped by the suites.
//
// `signal` (optional): aborted → the socket is DESTROYED and the promise rejects at once, with the
// signal's reason when it is an Error of the caller's own, else "request aborted by the caller" — the
// same rule as server-core's request. Destroying (not ending) the socket is the cancel: the
// daemon sees its client go and abandons the request on the wire. Aborted before the call → nothing
// is connected or sent.
//
// `auth` (handshaking): nothing is written until the daemon has proved the token; one that cannot is
// refused with foreignHolder and never sees the request.
function request<C extends Cmd>(sock: string, msg: DaemonCommandRequest<C> | DaemonControlRequest, timeoutMs?: number, onProgress?: (tick: ProgressTick) => void, signal?: AbortSignal, auth: IpcAuth | null = null): Promise<{ result: unknown; client: ClientRow | null }> {
  return new Promise<{ result: unknown; client: ClientRow | null }>((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal, "request aborted before it was sent"));
    const c = net.createConnection(sock);
    c.setEncoding("utf8");
    let settled = false;
    let stopHs = (): void => {};
    // Removed on settle, so a long-lived signal shared by many requests never accumulates listeners.
    let onAbort: (() => void) | null = null;
    const unlisten = () => { if (signal && onAbort) signal.removeEventListener("abort", onAbort); onAbort = null; };
    const done = <V>(fn: (v: V) => void, v: V) => { if (!settled) { settled = true; unlisten(); stopHs(); try { c.end(); } catch { /* already gone */ } fn(v); } };
    // The daemon's own per-command budget still applies; this is the outer guard for a daemon that
    // stopped answering entirely. Generous by design — an --all-pages export legitimately runs long.
    // The deadline rule (clock.ts) the bridge's own budgets run on: armed now, re-armed by every tick.
    const guard = timeoutMs ? deadline(systemClock, timeoutMs, () => done(reject, new Error("daemon did not respond within " + Math.round(timeoutMs / 1000) + "s"))) : null;
    const disarm = (): void => { guard?.cancel(); };
    const arm = (): void => { guard?.rearm(); };
    // Written at all, a request counts as sent: how much of it arrived cannot be told from here.
    let sent = false;
    c.on("error", (e) => { disarm(); done(reject, new BridgeGoneError(sent ? "during" : "before", errMsg(e))); });
    c.on("close", () => { disarm(); done(reject, new BridgeGoneError(sent ? "during" : "before", "daemon closed the connection before replying")); });
    const onFrames = framer((line) => {
      if (settled) return;
      let parsed: unknown;
      try { parsed = JSON.parse(line) as unknown; } catch (e) { disarm(); return done(reject, new Error("bad reply frame: " + errMsg(e))); }
      if (isProgressShaped(parsed)) {
        arm(); // activity: the silence budget starts over (see above)
        if (onProgress && isProgressTick(parsed.progress)) {
          try { onProgress(parsed.progress); } catch { /* a listener's failure is its own; the request goes on */ }
        }
        return;
      }
      disarm();
      const r = parseDaemonReply(parsed);
      if (!r) return done(reject, new Error("bad reply frame: not a daemon reply"));
      if (r.ok) done(resolve, { result: r.result, client: r.client ?? null });
      else done(reject, r.gone ? new BridgeGoneError(r.gone, r.error) : new Error(r.error));
    });
    // `progress: true` only with a listener: a request without one is byte-identical on the wire to
    // what it always was, so no daemon ever has a reason to send it a progress frame.
    const frame = onProgress && !CONTROL.has(msg.cmd) ? { ...msg, progress: true } : msg;
    const send = (): void => { sent = true; c.write(JSON.stringify(frame) + "\n"); };
    if (!auth) {
      c.on("data", onFrames);
      c.on("connect", send);
    } else {
      const hs = clientHandshake(auth, {
        write: (l) => { try { c.write(l + "\n"); } catch { /* the close handler settles it */ } },
        sink: onFrames,
        ready: send,
        fail: () => { disarm(); done(reject, foreignHolder(sock)); try { c.destroy(); } catch { /* already gone */ } },
        // A request follows a probe that already saw this daemon prove the token, so a slow answer here is a
        // busy daemon, not a stranger: it gets the request's own budget, never less than the handshake's.
        timeoutMs: Math.max(AUTH_TIMEOUT_MS, timeoutMs ?? 0),
      });
      stopHs = hs.stop;
      c.on("data", hs.data);
    }
    if (signal) {
      const sig = signal;
      onAbort = () => {
        if (settled) return;
        disarm();
        done(reject, abortReason(sig, "request aborted by the caller"));
        try { c.destroy(); } catch { /* already gone */ }
      };
      sig.addEventListener("abort", onAbort, { once: true });
    }
  });
}

// The routing decision every CLI command makes: use the daemon if one is live, otherwise report that
// there isn't one and let the caller open its own bridge exactly as it does without a daemon. The probe proves
// it is live; each request then opens its own connection (the protocol is one request per connection).
// Something that never answered is no daemon to route through, but it is not passed over in silence: if it is a stuck
// daemon after all, the caller's own bridge will find the port held, and this line says by what.
export async function connect(at: DaemonAddress, waitMs = ANSWER_WAIT_MS, look = false): Promise<DaemonConnection | null> {
  const a = lookup(at);
  if (!a) return null;
  const { sock, auth } = a;
  const { held, reply } = await pingPatiently(sock, auth, waitMs, look);
  if (held === "silent") holders.say("silent " + sock, new SilentHolderError(sock, waitMs, "Going on without a daemon.").message);
  if (held !== "live") return null;
  // Who answered: foreign JSON, from another build, so read field by field.
  const who = reply?.ok && isRecord(reply.result) ? reply.result : {};
  const version = typeof who.version === "string" && who.version ? who.version : null;
  const pid = typeof who.pid === "number" ? who.pid : null;
  // The daemon's reply to a forwarded command is the plugin's own reply. The daemon's bridge already
  // checked it against commands.ts on arrival, but that was another process (and possibly an older
  // build), so it is checked again here — which is what makes the typed reply below honest rather
  // than a guess about what came over the socket.
  const send = async <C extends Cmd>(msg: DaemonCommandRequest<C>, o: DaemonRequestOptions = {}): Promise<Sent<C>> => {
    const r = await request(sock, msg, o.guardMs, o.onProgress, o.signal, auth);
    const bad = replyShapeError(msg.cmd, r.result);
    if (bad) throw new Error(`the daemon relayed an unexpected shape for ${msg.cmd}: ${bad}`);
    return { reply: r.result as Commands[C]["reply"], client: r.client };
  };
  return { sock, version, pid, request: send };
}

// Stops what holds `sock` if it is a live daemon: it must answer a __ping before a __shutdown is sent, so nothing else
// is ever told to stop. What it answered; false when no daemon is there; a throw when that cannot be told (SilentHolderError).
async function shutDown(sock: string, auth: IpcAuth | null, waitMs: number): Promise<Stopped | false> {
  const held = await probePatiently(sock, auth, waitMs);
  if (held === "silent") throw new SilentHolderError(sock, waitMs, "Nothing was stopped.");
  if (held !== "live") return false;
  const { result: r } = await request(sock, { cmd: "__shutdown" }, waitMs, undefined, undefined, auth);
  const count = (v: unknown): number => (typeof v === "number" && v > 0 ? v : 0);
  const running: Running | undefined = isRecord(r) && isRecord(r.running) ? { changes: count(r.running.changes), reads: count(r.running.reads) } : undefined;
  return {
    stopped: true, ...ifDefined("running", running),
    ...(isRecord(r) && (r.holder === "serve" || r.holder === "session") ? { holder: r.holder } : {}), ...(isRecord(r) && r.clientGone === true ? { clientGone: true } : {}),
  };
}

/** Stops the live daemon at `at`: what it said when one was stopped (what held the bridge, what was cut off), false when
 *  none was running. A refused socket location throws, and so does a holder that never answered (SilentHolderError): it may be a daemon, still running.
 *  No saved token (a pipe, or a handshake) means no daemon of ours to stop: false. */
export async function stop(at: DaemonAddress, waitMs = ANSWER_WAIT_MS): Promise<Stopped | false> {
  if (!at.ok) {
    if (at.noToken) return false;
    throw new Error(at.why);
  }
  const sock = checkedSock(at, false);
  return sock === null ? false : shutDown(sock, at.auth, waitMs);
}

/** Stops a live daemon from an earlier build (legacySock); returns its socket, or null when there is
 *  none. For `--stop` after stop() found nothing at the current location; throws as stop() does. */
export async function stopLegacy(at: DaemonAddress, waitMs = ANSWER_WAIT_MS): Promise<string | null> {
  const sock = legacySock(at);
  return sock && await shutDown(sock, null, waitMs) ? sock : null;
}

/** What a bare connect finds at `at`: "yes", something takes it; "refused", the socket is there and nobody does (a crash
 *  left it, or its owner is stopped and has more connections waiting than fit); "no", there is no socket. Sends nothing:
 *  for a check made again and again, which must not count as use there. */
export type Listening = "yes" | "refused" | "no";
export function listening(at: DaemonAddress): Promise<Listening> {
  const a = at.ok ? at : null;
  try { if (!a || checkedSock(a, false) === null) return Promise.resolve("no"); } catch { return Promise.resolve("no"); }
  return new Promise<Listening>((resolve) => {
    const c = net.createConnection(a.sock);
    const done = (v: Listening): void => { clearTimeout(t); c.destroy(); resolve(v); };
    const t = setTimeout(() => done("refused"), ANSWER_NOTICE_MS);
    c.on("connect", () => done("yes"));
    c.on("error", (e) => done(errCode(e) === "ENOENT" ? "no" : "refused"));
  });
}

/** listening(), for a bridge that must not be asked anything (an older one counts every question as use): it also waits
 *  up to `waitMs` for a sign that the connection was taken. A bridge ends a connection whose other side has ended, and
 *  one that starts with the handshake says hello. Without a sign the answer is still "yes" and `hold` gets the connection. */
export function knock(at: DaemonAddress, waitMs: number, hold: Hold): Promise<Listening> {
  const a = at.ok ? at : null;
  try { if (!a || checkedSock(a, false) === null) return Promise.resolve("no"); } catch { return Promise.resolve("no"); }
  return new Promise<Listening>((resolve) => {
    const c = net.createConnection(a.sock);
    let left: (() => void) | null = null;
    let connected = false;
    const done = (v: Listening): void => { clearTimeout(t); if (left) left(); else c.destroy(); resolve(v); };
    const t = setTimeout(() => { left = leaveOpen(c, hold); resolve("yes"); }, waitMs);
    c.on("connect", () => { connected = true; if (!a.auth) c.end(); });
    c.on("data", () => done("yes"));
    c.on("close", () => done(connected ? "yes" : "refused"));
    c.on("error", (e) => done(connected ? "yes" : errCode(e) === "ENOENT" ? "no" : "refused"));
  });
}

/** Does the bridge at `at` let plugins in with `token`? Each side proves it to the other (daemon-auth.ts peerProof); null
 *  when that cannot be told: it did not answer, or is too old to be asked. */
export async function sameToken(at: DaemonAddress, token: string, waitMs = ANSWER_WAIT_MS): Promise<boolean | null> {
  const a = lookup(at);
  if (!a) return null;
  const key = ipcKey(token), nc = nonce();
  // Where a connection starts with the handshake (Windows), whatever answers has proved the token the address is keyed on,
  // old or new. Asked as a look: it must not count as use there.
  if (a.auth) return (await ask(a.sock, a.auth, "__ping", waitMs, true)).held === "live" ? a.auth.key.equals(key) : null;
  const { held, reply } = await ask(a.sock, a.auth, "__prove", waitMs, true, { nc, mac: peerProof(key, "asker", a.port, nc) });
  if (held !== "live" || !reply?.ok || !isRecord(reply.result)) return null;
  return reply.result.same === true && macEqual(reply.result.mac, peerProof(key, "bridge", a.port, nc));
}

/** The live daemon's own __status, or null when none is running at `at` — one connection: the __status is the probe.
 *  Throws when something there did not answer in time (SilentHolderError). `timeoutMs`: a wait of the caller's own,
 *  for one that polls — it says nothing on stderr meanwhile. `hold`: takes the connection that had no answer. */
export async function status(at: DaemonAddress, timeoutMs?: number, look = false, hold?: Hold): Promise<DaemonStatusView | null> {
  const a = lookup(at, timeoutMs !== undefined);
  if (!a) return null;
  const { held, reply } = await (timeoutMs === undefined ? askPatiently(a.sock, a.auth, "__status", ANSWER_WAIT_MS, look, hold) : ask(a.sock, a.auth, "__status", timeoutMs, look, {}, hold));
  if (held === "silent") throw new SilentHolderError(a.sock, timeoutMs ?? ANSWER_WAIT_MS);
  if (held !== "live" || !reply) return null;
  if (!reply.ok) throw new Error(reply.error);
  // `daemon: true` is checked, the rest is read as optional (a daemon from an OLDER bridge may omit newer
  // fields — see staleness.ts daemonRowStalenessNote).
  if (!isDaemonStatus(reply.result)) throw new Error("the daemon answered __status with an unexpected shape");
  return reply.result;
}

// Shared bridge core: hosts a localhost WebSocket server that the Figma plugin's
// UI iframe (the plugin window) connects to, and correlates request/response by id.
// Used by both figma-pull (CLI, read) and figma-mcp (write server).
//
// The plugin is always the WebSocket CLIENT (a browser iframe cannot listen);
// this process is the SERVER. Loopback only — no internet exposure.
//
// The server is Bun's own (Bun.serve with a `websocket` handler), not the `ws` package: under Bun,
// `import "ws"` resolves to Bun's built-in compatibility shim, which IGNORES ws's `maxPayload` and
// enforces a hard 16 MiB frame cap instead — a real asset-heavy export (~60–120 MB in one reply)
// then dies as a bare close 1006 "Received too big message" with no error event, and
// FIGMA_BRIDGE_MAX_PAYLOAD_MB could not raise it. Bun.serve honours `maxPayloadLength`.

import type { Server, ServerWebSocket } from "bun";
import crypto from "node:crypto";
import os from "node:os";
import { EventEmitter } from "node:events";
import * as tokenStore from "./token-store.ts";
import { macEqual } from "./daemon-auth.ts";
import { PLUGIN_PROOF_LABEL, PLUGIN_AUTH_PROTO, proofText } from "./plugin-frames.ts";
import { errCode, errMsg } from "./errmsg.ts";
import { ifDefined, isRecord } from "./json-util.ts";
import { abortReason } from "./abort-reason.ts";
import { systemClock } from "./clock.ts";
import type { Clock } from "./clock.ts";
import { createPendingRequests } from "./pending-requests.ts";
import { createRefusalLog } from "./refusal-log.ts";
import { onceLog } from "./once-log.ts";
import { TIMEOUTS, HEARTBEAT_MS, NAMED_CLIENT_WAIT_MS, SETTLE_MS, MAX_TIMER_MS, IDENTIFY_GRACE_MS } from "./timeouts.ts";
// The ONLY ports the plugin can reach (its manifest's allowedDomains) — shared with doctor.ts.
import { ALLOWED_PORTS } from "./ports.ts";
import { daemonAddressOf, daemonPlaceNote } from "./settings.ts";
import type { BridgeSettings } from "./settings.ts";
import { legacySock } from "./daemon.ts";
import { isConnId, connectionFor } from "./route.ts";
import type { UpstreamRequest } from "./route.ts";
// The command/reply contract shared with the plugin: `request()` is typed per command from it, and
// every reply is checked against it once, at the point it enters this process (see the message handler).
import { replyShapeError } from "./commands.ts";
import type { Cmd, Commands } from "./commands.ts";

// Version reporting lives in staleness.ts so the CLI's pure helpers and doctor.ts can use it without
// loading this module; callers import it from there.
import { pluginStalenessNote } from "./staleness.ts";
import { presence, refusal } from "./presence.ts";
import { exitFlushed } from "./stdio.ts";

// The handshake check keeps the CALLBACK shape of ws's async verifyClient — done(ok, code, message) —
// that it was written against: the check runs in Bun.serve's fetch() (see createBridge), and its unit
// tests drive it through exactly that shape.
type VerifyClientCallback = (ok: boolean, code?: number, message?: string) => void;

// Nothing here runs at load: the port, the token and the limits a bridge uses are a BridgeSettings value its
// process resolved once at its entry (settings.ts) and hands to createBridge.
//
// The token is the REAL access control: loopback binding and the Origin check below are both defeatable — a
// sandboxed attacker iframe on any site the user visits also sends "Origin: null" — so without the token any
// local page/process could drive the plugin. See AgentSeal's Figma-MCP CSWSH writeup. token-store.ts owns
// everything ABOUT the token that isn't this handshake (precedence, per-OS path, the file's 0600 mode); settings.ts
// resolves it without persisting, the bridge holder commits it (settings.ts commitToken) before its first bind, and
// createBridge only admits with it.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

// Compare the SHA-256 digests, not the raw tokens. timingSafeEqual throws on unequal lengths, so the
// previous `ba.length === bb.length && ...` guard short-circuited before the constant-time compare
// and leaked the token's LENGTH through timing. Hashing first makes both sides a fixed 32 bytes, so
// every comparison takes the same path regardless of what was presented.
// Strings only: an earlier `unknown` signature ran String() on both sides, so a null TOKEN (a failed
// resolution) would have compared equal to the literal token "null". The expected token is narrowed
// to a real string once, in createBridge, and threaded through verifyClientWith below.
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Failed-handshake accounting. Two jobs, one counter:
//
//  1. DIAGNOSIS. The plugin caches its token in figma.clientStorage and retries on its own, so a token
//     that does not match any more (usually: someone ran --rotate-token and didn't re-paste) becomes a
//     silent reconnect loop. The bridge is the only side that can see WHY, so it says so —
//     once for each reason, not sixty times a minute (refusal-log.ts).
//  2. THROTTLE. Nothing here is a serious brute-force defence (the token is 192 bits; a local
//     attacker guessing it is not the threat model — see the Origin note above). It exists so a
//     runaway client can't spin the handshake path, and so the log stays readable.
let authFailures = 0;
const refusalLog = createRefusalLog(systemClock);
// The most recent refused token, by fingerprint only — what `dtwin doctor` reads to tell "no plugin is
// running" apart from "a plugin is running with the WRONG token", which look identical from outside. `proof`: it was a
// handshake proof made with another token, which says that and nothing about which one (no fingerprint).
let lastBadToken: { at: number; fingerprint: string | null; proof?: boolean } | null = null;

/** Record a refused token, or (`proof`: the dial time it carries) a refused handshake proof, and say so. */
function rejectBadToken(presented: string, expected: string, proof?: number): string {
  authFailures++;
  const fingerprint = presented ? tokenStore.fingerprint(presented) : null;
  lastBadToken = { at: Date.now(), fingerprint, ...(proof !== undefined ? { proof: true } : {}) };
  if (proof !== undefined ? refusalLog.proof(proof) : refusalLog.token(fingerprint)) {
    const detail = proof !== undefined ? `its proof does not match — most likely it has a different token, expected ${tokenStore.fingerprint(expected)}` : fingerprint
      ? `presented ${fingerprint}, expected ${tokenStore.fingerprint(expected)}`
      : "no token presented";
    console.error(
      `[bridge] rejected a connection: ${detail}` +
        (authFailures > 1 ? ` (${authFailures} failures so far)` : "") +
        ". Re-paste the plugin's \"Bridge token\" field — `dtwin --show-token` prints the current one."
    );
  }
  return "bad or missing token";
}

// A connection whose frames are not the handshake: not the plugin (or one from a later version). Said, at the same pace,
// but not recorded as a bad token — `dtwin doctor` reads that record as "a plugin is running with another token".
function noteNotHandshake(): void {
  if (!refusalLog.handshake()) return;
  console.error("[bridge] closed a connection that did not follow the handshake — not the Design Twin plugin, or a newer one than this dtwin.");
}

/** The failed-handshake record (process-wide, like the counters above) and the fingerprint `token` is checked against. */
const authStatsFor = (token: string) => ({ failures: authFailures, lastBadToken, expected: tokenStore.fingerprint(token) });

// The handshake fields the check reads (the shape of ws's verifyClient `info`, which it was written
// against): createBridge's fetch() builds one from the upgrade Request, and the test suite drives the
// check with hand-built ones. `| undefined` on url/host: an absent header is absent, not "".
interface HandshakeInfo {
  origin?: string;
  req: { url?: string | undefined; headers: { host?: string | undefined } };
}

/** The handshake check, bound to the ONE expected token. */
type VerifyClient = (info: HandshakeInfo, done: VerifyClientCallback) => void;

// Runs during the WS handshake, before the connection is accepted. A factory, so the expected token
// is a real string by construction (createBridge narrows it once) rather than a module-level
// `string | null` every comparison has to trust.
function verifyClientWith(token: string): VerifyClient {
  return (info, done) => verifyClientAgainst(token, info, done);
}

/** Why the upgrade's Origin or Host is refused (403), or null when both pass. Checked on EVERY upgrade, whichever way
 *  the token arrives: before any frame can be read. */
function originHostRefusal(info: HandshakeInfo): string | null {
  const req = info.req;
  // Origin: the plugin iframe sends "null" (sandboxed). Block real websites as cheap
  // defense-in-depth — but a sandboxed attacker iframe ALSO sends "null", so the token
  // is what actually authenticates.
  const origin = info.origin;
  const originOk = !origin || origin === "null" || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!originOk) return "forbidden origin";
  // Host header must be loopback (mitigates DNS-rebinding, where Origin looks fine). Parsed by URL, not
  // split on ":" — splitting "[::1]:8787" yielded "[", stripped to "", and an empty host SKIPPED the
  // check, so any bracketed IPv6 Host passed. URL strips the port and lowercases; its hostname keeps
  // IPv6 brackets ("[::1]"), dropped here to match LOOPBACK_HOSTS. FAIL-CLOSED: a missing or
  // unparseable Host is refused — HTTP/1.1 requires one (RFC 7230 §5.4) and every WS client sends it.
  let host = "";
  try {
    host = new URL("http://" + (req.headers.host || "")).hostname.replace(/^\[|\]$/g, "");
  } catch { /* unparseable: stays "", refused below */ }
  if (!host || !LOOPBACK_HOSTS.has(host)) return "forbidden host";
  return null;
}

/** The `?token=` the upgrade URL carries — the handshake of plugins before #189 — or null when it has none (the
 *  current plugin, whose token arrives in its first frame). An empty `?token=` is a token presented, and wrong. */
function urlToken(url: string | undefined): string | null {
  try {
    return new URL(String(url), "http://127.0.0.1").searchParams.get("token");
  } catch { return null; /* unparseable URL: no token presented in it */ }
}

/** One token check, wherever the token arrived (URL or first frame): true on a match, which clears the backoff — a
 *  mis-paste then a fix shouldn't stay penalised; a mismatch is recorded (rejectBadToken). */
function tokenMatches(presented: string, expected: string): boolean {
  if (!safeEqual(presented, expected)) { rejectBadToken(presented, expected); return false; }
  authFailures = 0;
  return true;
}

// The LEGACY handshake check: Origin, Host, and the token in the URL. Kept for one release, for plugins that still
// put the token there (#189); the bridge's admission (admitWith) runs it only for an upgrade that carries `?token=`.
function verifyClientAgainst(expected: string, info: HandshakeInfo, done: VerifyClientCallback): void {
  const refusal = originHostRefusal(info);
  if (refusal) return done(false, 403, refusal);
  const token = urlToken(info.req.url) || "";
  if (!tokenMatches(token, expected)) return done(false, 401, "bad or missing token");
  done(true);
}

// A browser WebSocket can never see an HTTP status: a handshake refused with 401 surfaces in the
// plugin as an opaque close 1006, byte-identical to "nothing is listening". So the plugin could not
// tell "start the bridge" from "re-paste the token", and showed one useless "offline" for both.
//
// On the LEGACY `?token=` handshake, for the plugin ONLY (its sandboxed iframe sends Origin "null"; a CLI/server
// client sends none and CAN read the 401), a handshake that passed Origin + Host and failed on the TOKEN alone is
// admitted, flagged, and closed at once with an application close code the iframe can read. It is never registered
// as a client and every frame it sends is ignored, so it can neither receive a command nor send a result — what
// an unauthenticated caller gains over the 401 is one bit it already had ("a bridge is here").
// Origin/Host failures are still refused outright at the HTTP layer. The first-frame handshake (below) closes a
// wrong token with the same code, whatever the Origin: by then the socket is open, and a close code is all there is.
const CLOSE_BAD_TOKEN = 4401; // 4000-4999 is the range RFC 6455 reserves for applications

// THE HANDSHAKE IN FRAMES. The plugin dials a bare URL (a browser logs a failed WebSocket dial's URL in its console, so
// nothing secret may be in it, #189), and an upgrade with no `?token=` that passes Origin + Host is admitted
// UNAUTHENTICATED: not registered, so nothing is routed to it and it is not listed, and only the handshake is read from
// it. That is a mutual proof of the token (plugin-frames.ts THE HANDSHAKE): auth-hello, auth-challenge, auth-proof,
// auth-ok. A plugin up to 0.3.1 sends the token itself as its first frame instead (AuthFrame), which is still taken —
// the bridge learns nothing it does not have — until 0.5.0. A wrong token or proof, or any other frame, is closed with
// CLOSE_BAD_TOKEN, like a bad URL token. A plugin reads that code BEFORE a challenge as "a dtwin from before this
// handshake", so it must never answer a well-formed auth-hello. A socket that has not finished AUTH_TIMEOUT_MS after it
// opened, however far it got, is closed with CLOSE_AUTH_TIMEOUT.
const CLOSE_AUTH_TIMEOUT = 4408;
/** How long an admitted socket has for the whole handshake. The plugin starts it the moment the socket opens. */
const AUTH_TIMEOUT_MS = 5000;
/** At most this many sockets wait to authenticate at once: one more takes the place of the OLDEST, which is closed with
 *  CLOSE_TRY_AGAIN. Dropping the newest instead would let a page that opens this many silent sockets, over and over, keep
 *  every plugin out. A real handshake is two loopback round trips, so it is over long before this many newer sockets
 *  have opened behind it. Bun buffers a whole frame (up to the payload cap) before any handler sees it, so the count is
 *  what bounds what unauthenticated peers can make the bridge hold: that is why it is not simply large. */
const MAX_PENDING_AUTH = 8;
/** The close for a proof whose plugin dialled before this bridge was listening: that socket was accepted by somebody
 *  else and passed on (plugin-frames.ts THE HANDSHAKE, `at`) — or the clock moved. The plugin redials as for any close. */
const CLOSE_STALE_DIAL = 4409;
/** The rounding in comparing two whole-millisecond clock readings: one for each. */
const DIAL_SLACK_MS = 2;
/** The largest handshake frame read once a challenge is out (a proof is ~130 characters). */
const MAX_PROOF_FRAME = 1024;
/** RFC 6455 "Try Again Later": the close for the socket MAX_PENDING_AUTH pushes out. The plugin redials as for any close. */
const CLOSE_TRY_AGAIN = 1013;
/** The largest first frame read as an auth frame: a minted token is 48 characters, so this is room to spare; a bigger
 *  first frame is refused without being parsed. A configured token (FIGMA_BRIDGE_TOKEN, --token-file) has no length
 *  limit, so the bridge raises the cap to fit its own token (authFrameCap). */
const MAX_AUTH_FRAME = 4096;
/** The auth-frame cap for a bridge whose token is `token`: MAX_AUTH_FRAME, or room for `{"type":"auth","token":…}` with
 *  that token in it when it is longer — up to 6 characters each (JSON's `\uXXXX`), so a token the legacy `?token=`
 *  handshake accepts is never refused here for its length. */
function authFrameCap(token: string): number {
  return Math.max(MAX_AUTH_FRAME, token.length * 6 + 64);
}

// ---- the plugin <-> bridge protocol on the wire: plugin-frames.ts, the one module both sides type against.
export type { AuthChallengeFrame, AuthFrame, AuthHelloFrame, AuthOkFrame, AuthProofFrame, BridgeFrame, CancelFrame, CommandFrame, HelloFrame, PluginWireFrame, ProgressFrame, ReplyFrame } from "./plugin-frames.ts";
import type { AuthChallengeFrame, AuthOkFrame, BridgeFrame } from "./plugin-frames.ts";

// ---- the plugin <-> bridge protocol, as this module sees it.

/** A plugin progress tick as the plugin's relay (figma-plugin/src/relay.ts) sends it: `{type:"progress", phase, page, nodes, assets}` — the
 *  counters figma-plugin/src/progress.ts emits, each absent when the phase has none. Read defensively:
 *  it is foreign JSON, and only a human-readable progress message is ever built from it. */
export interface ProgressTick {
  phase: string | null;
  page: { index: number; of: number; name: string | null } | null;
  nodes: number | null;
  assets: number | null;
}

/** One frame from the plugin (its relay, figma-plugin/src/relay.ts), after parsePluginFrame: a `hello` identity
 *  announcement, an unsolicited `progress` tick, or the reply to one command (`{id, ok, result, error}`).
 *  Anything else — a non-object, a reply whose id is not a string — is dropped (null). */
type PluginFrame =
  | { type: "progress"; tick: ProgressTick; requestId: string | null }
  | { type: "hello"; instanceId: string | null; file: string | null; fileKey: string | null; page: string | null; pluginVersion: string | null }
  | { type: "reply"; id: string; ok: boolean; result: unknown; error: unknown };

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function parseTick(m: Record<string, unknown>): ProgressTick {
  const p = isRecord(m.page) ? m.page : null;
  const index = p ? num(p.index) : null;
  const of = p ? num(p.of) : null;
  return {
    phase: str(m.phase),
    page: p && index !== null && of !== null ? { index, of, name: str(p.name) } : null,
    nodes: num(m.nodes),
    assets: num(m.assets),
  };
}

function parsePluginFrame(parsed: unknown): PluginFrame | null {
  // JSON.parse can return a non-object (null, number, string) — guard before reading .id so a
  // malformed frame (e.g. the literal `null`) can't throw an uncaught TypeError and kill the process.
  if (!isRecord(parsed)) return null;
  const m = parsed;
  if (m.type === "progress") return { type: "progress", tick: parseTick(m), requestId: str(m.requestId) };
  if (m.type === "hello") {
    return { type: "hello", instanceId: str(m.instanceId), file: str(m.file), fileKey: str(m.fileKey), page: str(m.page), pluginVersion: str(m.pluginVersion) };
  }
  // Request ids are always strings ("r<nonce>-<N>"), so a frame whose id is anything else matches nothing.
  if (typeof m.id !== "string") return null;
  return { type: "reply", id: m.id, ok: !!m.ok, result: m.result, error: m.error };
}

/** The part of a socket the registry reads: whether it is still open. A Bun ServerWebSocket in the
 *  bridge; the test suite drives the registry with plain objects of this shape. */
interface RegistrySocket {
  readyState: number;
}

/** WebSocket readyState OPEN (RFC 6455 / WHATWG: CONNECTING 0, OPEN 1, CLOSING 2, CLOSED 3) — the same
 *  number on a ServerWebSocket and on the registry's test doubles. */
const WS_OPEN = 1;

/** How a socket stands with the token (Bun.serve's per-socket `data.auth`, set at upgrade): "ok" — authenticated
 *  (a valid legacy `?token=`, or a valid auth frame since); "bad" — refused, being closed with CLOSE_BAD_TOKEN (see
 *  `admit`); "pending" — admitted with no token in the URL, its first frame not read yet (the FIRST-FRAME HANDSHAKE). */
type SocketAuth = "ok" | "bad" | "pending";

/** What each server socket carries (Bun.serve's per-socket `data`, set at upgrade): its `auth` state; `entry`, its
 *  registry entry once it is authenticated and registered — never for a bad-token or pending socket; `authTimer`, the
 *  pending socket's CLOSE_AUTH_TIMEOUT. */
interface SocketData {
  auth: SocketAuth;
  entry: ClientEntry | null;
  authTimer: ReturnType<typeof setTimeout> | null;
  /** the two nonces, once this socket's auth-hello has been answered with a challenge */
  challenge: { nc: string; ns: string } | null;
}
type BridgeSocket = ServerWebSocket<SocketData>;

/** One registry entry: a connected plugin socket plus what its `hello` said. */
interface ClientEntry<S extends RegistrySocket = BridgeSocket> {
  ws: S;
  connId: string;
  /** wall clock (Date.now), for display: the rows' connectedAt / uptimeMs */
  connectedAt: number;
  /** monotonic clock (performance.now), for the waits: the identification grace counts from it */
  connectedMono: number;
  instanceId: string | null;
  file: string | null;
  fileKey: string | null;
  page: string | null;
  pluginVersion: string | null;
  /** heartbeat: cleared before each ping, set again by the pong (the ws README's "How to detect and
   *  close broken connections?" recipe). Still false at the next tick = the peer is gone, and it is terminated. */
  isAlive: boolean;
}

/** One connection as `describe()` presents it — the rows of listClients(), figma_list_clients and `dtwin list clients`. */
export interface ClientRow {
  connId: string;
  file: string | null;
  fileKey: string | null;
  page: string | null;
  instanceId: string | null;
  connectedAt: number;
  uptimeMs: number;
  identified: boolean;
  pluginVersion: string | null;
  pluginStale: string | null;
  /** On a request's outcome only, and only when the file was renamed before the answer landed: the name it had when the
   *  request was sent. The answer is that file's, so a pasted link's check of who answered (link-route.ts) goes by it;
   *  `file` is the name it has now. */
  routedAs?: string;
}

/** connectionInfo(): the socket half of `whoami`. */
export interface ConnectionInfo {
  connId: string | null;
  connected: boolean;
  connectedAt: number | null;
  connectionUptimeMs: number;
  connectionsThisRun: number;
  clientsConnected: number;
  clients: ClientRow[];
  takeovers: number;
  lastTakeoverAt: number | null;
}

/** What a request resolved with, plus WHICH connected file answered it (the client resolveClient picked). */
export interface RequestOutcome<C extends Cmd> {
  reply: Commands[C]["reply"];
  client: ClientRow;
}

/** The admission decision for one upgrade request: let it through in auth state `auth` (see SocketAuth), or refuse
 *  it with an HTTP status and body. `legacy`: it presented a valid token in its URL (the deprecated handshake). */
type Admission = { admit: true; auth: SocketAuth; legacy: boolean } | { admit: false; code: number; message: string };

function admitWith(token: string): (info: HandshakeInfo) => Admission {
  const verify = verifyClientWith(token);
  return (info) => {
    // No token in the URL: the first-frame handshake. Origin and Host are still checked here, before any frame.
    if (urlToken(info.req.url) === null) {
      const refusal = originHostRefusal(info);
      return refusal ? { admit: false, code: 403, message: refusal } : { admit: true, auth: "pending", legacy: false };
    }
    // `?token=` in the URL: the legacy handshake, unchanged. verify answers synchronously, through the callback
    // shape it keeps (see VerifyClientCallback).
    let out: Admission = { admit: false, code: 401, message: "" };
    verify(info, (ok, code, msg) => {
      if (ok) out = { admit: true, auth: "ok", legacy: true };
      else if (code === 401 && info.origin === "null") out = { admit: true, auth: "bad", legacy: true };
      else out = { admit: false, code: code || 401, message: msg || "" };
    });
    return out;
  };
}

/** A frame of the handshake as an object, or null when it is none. Read defensively: an unauthenticated peer sent it. */
function handshakeFrame(data: string | Buffer, cap: number): Record<string, unknown> | null {
  if (typeof data !== "string" || data.length > cap) return null;
  try { const v = JSON.parse(data) as unknown; return isRecord(v) ? v : null; } catch { return null; }
}
const HEX64 = /^[0-9a-f]{64}$/;

/** Does this machine have the IPv6 loopback address? Asked of the interfaces: Bun.serve reports every failed bind as
 *  EADDRINUSE, so the error cannot tell "no such address" from "somebody holds it". */
const hasLoopback6 = (): boolean => Object.values(os.networkInterfaces()).some((l) => (l ?? []).some((i) => i.address === "::1"));

// The status texts the bridge answers with. A refusal's body is its message, or this text without one —
// the status line, headers and body ws's own abortHandshake wrote for a verifyClient refusal, so a client
// sees exactly the 401/403 it saw when ws ran the check.
const STATUS_TEXT: Record<number, string> = { 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 426: "Upgrade Required" };
function refuseUpgrade(code: number, message?: string): Response {
  return new Response(message || STATUS_TEXT[code] || "", { status: code, headers: { Connection: "close", "Content-Type": "text/html" } });
}

/** The bind refusal when `port` is already held (EADDRINUSE). A daemon from an earlier dtwin build listens on
 *  a socket this build does not look at, so neither routing through it nor `dtwin --stop`'s first look finds
 *  it — the text names it instead (`legacy`, daemon.ts legacySock). On Windows the daemon's pipe is named from the bridge
 *  token (daemon.ts daemonAddress), so one started under an EARLIER token is unreachable by name in the same way — the text says so.
 *  `place` (settings.ts daemonPlaceNote): where this process looked for a daemon, since one started with another
 *  TMPDIR listens elsewhere. */
function portInUseMessage(port: number, platform: NodeJS.Platform = process.platform, legacy: string | null = null, place: string | null = null): string {
  const others = `set FIGMA_BRIDGE_PORT to one of the other allowed ports (${ALLOWED_PORTS.filter((p) => p !== port).join(", ")}) — the plugin walks all three.`;
  if (platform === "win32") {
    return `[bridge] port ${port} is already in use — another dtwin bridge or MCP server is running. Stop it first, or ${others} ` +
      "A dtwin daemon started under a different bridge token cannot be found by this one (its pipe is named from the token), so `dtwin --stop` does not reach it — end that process instead.";
  }
  const old = legacy ? ` A dtwin daemon from an earlier version may be holding it (socket ${legacy}) — \`dtwin --stop\` stops it.` : "";
  return `[bridge] port ${port} is already in use — another dtwin bridge or MCP server is running. Stop it first, or ${others}${old}${place ? " " + place : ""}`;
}

// ---- the client registry: which plugin sockets are connected, what each `hello` said, and who addresses which.

type Hello = Extract<PluginFrame, { type: "hello" }>;

/** createRegistry options. `settleMs` is timeouts.ts SETTLE_MS (the test suites shorten it, or pass 0). */
interface RegistryOptions {
  settleMs?: number;
  /** the number in the first connection's id (newConnIds); 1 when absent */
  firstConnId?: number;
}

/** The number of a bridge's first connection id: drawn for each bridge, so that no two of them give the same id. One that
 *  was listed earlier, or by a bridge on another port (all-bridges.ts), then names that connection or none, never the
 *  file another bridge has given it to. */
const newConnIds = (): number => crypto.randomInt(100_000, 1_000_000) * 1000 + 1;

/**
 * The client registry, kept apart from the sockets so the test suite can drive it with plain objects. Every
 * change (a client added, identified or removed, the registry cleared) is announced on one event, which
 * is what awaitClient waits on. Its waits run on the monotonic clock (performance.now), so a wall-clock
 * step cannot end or stretch one.
 */
function createRegistry<S extends RegistrySocket = BridgeSocket>(opts: RegistryOptions = {}) {
  const clients = new Map<string, ClientEntry<S>>(); // connId -> { ws, connId, connectedAt, instanceId, file, fileKey, page }
  const firstConnId = opts.firstConnId ?? 1;
  const settleMs = opts.settleMs !== undefined && Number.isFinite(opts.settleMs) && opts.settleMs >= 0 ? opts.settleMs : SETTLE_MS;
  const changes = new EventEmitter();
  // One listener per waiting request. Several tool calls can wait at once, which is not a leak — but
  // hundreds would be, so the warning stays armed above any plausible number of concurrent waits.
  changes.setMaxListeners(64);
  let connSeq = 0;
  let closed = false;
  // Since when windows are expected here with nothing connected: the start, until the first one is.
  let expectedSince: number | null = performance.now();
  // When the settle window started (monotonic): the registry went from no live client to one, or a client
  // left while others stayed. The window counts from it.
  let liveSince: number | null = null;
  // When the last client left, with none staying.
  let emptiedAt: number | null = null;
  const changed = (): void => { changes.emit("change"); };

  function add(ws: S): ClientEntry<S> {
    const connId = "c" + (firstConnId + connSeq++);
    const now = performance.now();
    if (!live().length) liveSince = now;
    expectedSince = null;
    const entry: ClientEntry<S> = { ws, connId, connectedAt: Date.now(), connectedMono: now, instanceId: null, file: null, fileKey: null, page: null, pluginVersion: null, isAlive: true };
    clients.set(connId, entry);
    changed();
    return entry;
  }

  function identify(entry: ClientEntry<S>, hello: Hello): void {
    entry.instanceId = hello.instanceId;
    entry.file = hello.file;
    entry.fileKey = hello.fileKey;
    entry.page = hello.page;
    // The plugin's own build version (figma-plugin/package.json, baked in at build
    // time — see figma-plugin/build.ts). `null` for a plugin bundle old enough to predate this
    // field entirely, which is itself a useful signal (definitely stale).
    entry.pluginVersion = hello.pluginVersion;
    changed();
  }

  // Only forget THIS entry. A connId is never reused, but the check keeps a late close of a socket the
  // heartbeat already dropped from touching anything else.
  function remove(entry: ClientEntry<S>): void {
    if (clients.get(entry.connId) !== entry) return;
    clients.delete(entry.connId);
    // A window that leaves usually comes back a redial later (a reload, a Figma restart). Until then the
    // clients that remain are not the whole picture, so an unaddressed request waits the settle again.
    if (live().length) liveSince = performance.now();
    else emptiedAt = performance.now();
    changed();
  }

  // The bridge is closing: nothing will connect any more, so every wait ends now instead of at its window.
  function clear(): void {
    clients.clear();
    closed = true;
    changed();
  }

  const isLive = (e: ClientEntry<S> | undefined): e is ClientEntry<S> => !!e && !!e.ws && e.ws.readyState === WS_OPEN;
  const live = (): ClientEntry<S>[] => [...clients.values()].filter(isLive);

  // One connection, described for a human or an agent choosing between them. `describe` is what a
  // listing shows and what an ambiguity error quotes, so the two can never disagree about what a
  // client is called.
  const describe = (e: ClientEntry<S>): ClientRow => ({
    connId: e.connId,
    file: e.file,
    fileKey: e.fileKey,
    page: e.page,
    instanceId: e.instanceId,
    connectedAt: e.connectedAt,
    uptimeMs: Date.now() - e.connectedAt,
    identified: !!e.instanceId,
    pluginVersion: e.pluginVersion || null,
    pluginStale: e.instanceId ? pluginStalenessNote(e.pluginVersion) : null,
  });

  // Which connection does a command go to? The rules, in order:
  //   no target + exactly one client  -> that one (the overwhelmingly common case: one file open)
  //   no target + several clients     -> REFUSE, and list them. Silently picking one would send an
  //                                      export to whichever file happened to connect first, write it
  //                                      to the caller's outDir, and look completely successful. adb
  //                                      makes the same call ("more than one device") for the same
  //                                      reason: guessing is worse than asking.
  //   target                          -> exact connId, then exact fileKey, then case-insensitive
  //                                      substring of the file name. A substring matching several
  //                                      files is refused rather than resolved to the first.
  // The target rules above are presence.ts's (matchTarget / presence): resolveClient turns the outcome into the
  // routed entry or the error; awaitClient waits on it (a `none` may become a `one` while a second plugin window is
  // still redialling).
  function resolveClient(target?: unknown): ClientEntry<S> {
    const entries = live();
    const t = target === undefined || target === null || target === "" ? null : String(target);
    const p = presence(entries, t);
    if (p.kind === "one") return p.row;
    throw refusal(entries, t);
  }

  // How much of the settle window is left: 0 once it has passed. A bridge nothing has connected to yet has one too, from
  // its start: it has often just taken over from one that ended, and every open file is on its way (one walk of the
  // ports). After that, with nothing connected, 0: there is nothing to route, and the request's own error says so.
  function settleLeft(): number {
    const since = live().length ? liveSince : expectedSince;
    return since === null ? 0 : Math.max(0, since + settleMs - performance.now());
  }

  /**
   * Wait, bounded, until `target` can be routed — the one wait every front-end uses before a request
   * (figma-pull's own bridge, the daemon for a request that carries a connect window, the MCP server for
   * a named `client`, and any request while the bridge is still settling). Resolves when:
   *   - a NAMED target (file name or fileKey, not a connId) matches: at once for a single match by fileKey,
   *     or for several matches once no connected client is still waiting to identify itself (the ambiguity
   *     is resolveClient's to report, and its list then names every file); a single match by file name
   *     only once the bridge has settled and no connected client is still waiting to identify itself
   *     (below). File names are not unique and a name matches as a substring, so one match is not yet the
   *     only candidate. Every open plugin window redials on its own clock (figma-plugin ui.html), so with
   *     two files open whichever lands first is all there is for a moment (seen live: `--client "Design
   *     System"` failed with only the other file listed, and that file connected two seconds later). And a
   *     socket that is open is not yet identified: its `hello`, which carries the file name, arrives a beat
   *     later ("one run in four failed");
   *   - a connId: that connection is live (it needs no identification), or every live client has identified
   *     itself (or been connected IDENTIFY_GRACE_MS without doing so), so a connId that is not there fails
   *     with the connected list, every file in it named, instead of holding the window;
   *   - no target: every live client has identified itself, or has been connected for IDENTIFY_GRACE_MS
   *     without doing so — and the bridge has settled or several clients are already connected (resolveClient
   *     then refuses to guess). So a listing (--list-clients) right after a window's socket opens waits the
   *     few milliseconds to its `hello` and shows the file name; a client that never sends one is listed
   *     unidentified once its grace has passed;
   *   - the window runs out: `waitMs` (Infinity: no end) for a first live client; once one is live, a
   *     named target gets min(waitMs, NAMED_CLIENT_WAIT_MS) from that moment, so a name that never
   *     matches fails with the connected list instead of holding the whole connect window. A window (> 0)
   *     that ends before the settle does is stretched to it for a target that is not a connId, since
   *     routing at the window would take the first file to land;
   *   - the CAP: once some client has been live without a gap since moment L, the wait ends by
   *     L + max(min(waitMs, NAMED_CLIENT_WAIT_MS), settleMs) + IDENTIFY_GRACE_MS (18 s at most with the
   *     defaults — the CLI's connect window is longer than the 15 s cap), whatever the settle and the graces say — a
   *     socket that opens and closes without a hello faster than the settle restarts it on every leave and
   *     brings a fresh grace each time, and would otherwise hold the wait for good. With nothing live, only
   *     the window ends it (Infinity still waits for a first plugin, or, with no target or a connId, for a
   *     client that stays connected long enough to say hello or outlast its grace — as before the cap);
   *   - `signal` aborts, or the registry is cleared (the bridge closed).
   * SETTLED: settleMs (timeouts.ts SETTLE_MS) have passed since the settle window started — the registry
   * went from no live client to one, or a client left while others stayed (it is probably redialling).
   * Until then a target that is not routed by connId or fileKey could go to the first file to land while
   * another open file's window is a redial behind — a silent wrong-file export — so it waits. A bridge
   * whose plugins have been connected longer pays nothing.
   * Never rejects: resolveClient, run afterwards, says what is wrong with whatever is connected then.
   * Woken by the registry's change event (a connect, a `hello`, a close) — no polling; the one timer is the
   * next moment the answer can change without an event (the window, the cap, the settle, an identification grace),
   * unref'd so a wait never keeps a process alive by itself, and cleared on every exit, as is the listener.
   * `namedCapMs` is NAMED_CLIENT_WAIT_MS (the test suite shortens it).
   */
  function awaitClient(target: string | null | undefined, waitMs: number, signal?: AbortSignal, namedCapMs: number = NAMED_CLIENT_WAIT_MS): Promise<void> {
    const t = target ?? "";
    const connId = t !== "" && isConnId(t);
    const named = t !== "" && !connId;
    const windowMs = waitMs > 0 ? waitMs : 0; // NaN, 0 and below: no wait; Infinity: no end
    const capMs = namedCapMs >= 0 ? namedCapMs : NAMED_CLIENT_WAIT_MS; // NaN or negative: the default, not a timer that never settles
    // Only an id names one socket: file names repeat ("Untitled") and match as substrings ("App" in "App (Copy)").
    const exact = (e: ClientEntry<S>): boolean => e.connId === t || (e.fileKey !== null && e.fileKey === t);
    const start = performance.now();
    let firstLiveAt: number | null = null;
    let liveFrom: number | null = null; // since when some client has been live without a gap (null: none now)
    let timer: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    return new Promise<void>((resolve) => {
      const finish = (): void => {
        // emit() still calls a listener removed during that same emit (nodejs.org/api/events.html), hence `done`.
        if (done) return;
        done = true;
        changes.off("change", check);
        signal?.removeEventListener("abort", finish);
        if (timer) clearTimeout(timer);
        timer = null;
        resolve();
      };
      function check(): void {
        if (done) return;
        if (closed || signal?.aborted) return finish();
        const now = performance.now();
        const entries = live();
        if (entries.length && firstLiveAt === null) firstLiveAt = now;
        const settleAt = liveSince === null ? now : liveSince + settleMs;
        const settled = now >= settleAt;
        // A client that has not sent its hello yet may be another window of the file being asked for.
        const identifying = entries.some((e) => !e.instanceId && now - e.connectedMono < IDENTIFY_GRACE_MS);
        // Every outcome that does not route to one matched file — a refusal or a "no match" that lists the
        // connected files, a no-target request with several, `--list-clients` — waits out a hello still due,
        // so a window whose socket opened a moment ago is listed by its file name, not as unidentified.
        let ready: boolean;
        if (named) {
          const p = presence(entries, t);
          ready = (p.kind === "ambiguous" && !identifying) || (p.kind === "one" && (exact(p.row) || (settled && !identifying)));
        } else {
          const there = connId && entries.some((e) => e.connId === t); // a connId names one socket: identification adds nothing
          ready = there || (entries.length > 0 && !identifying && (connId || settled || entries.length > 1));
        }
        if (ready) return finish();
        let deadline = named && firstLiveAt !== null ? firstLiveAt + Math.min(windowMs, capMs) : start + windowMs;
        // A window that ends inside the settle would route to whichever file has landed so far.
        if (!connId && windowMs > 0 && entries.length && !settled) deadline = Math.max(deadline, settleAt);
        // The settle restarts on every leave and every new socket brings its own grace, so a socket that
        // keeps opening and closing without a hello could push both forever: the cap counts from the moment
        // this wait last saw a client go live and nothing moves it.
        if (!entries.length) liveFrom = null;
        else if (liveFrom === null) liveFrom = now;
        const capAt = liveFrom === null ? Number.POSITIVE_INFINITY : liveFrom + Math.max(Math.min(windowMs, capMs), settleMs) + IDENTIFY_GRACE_MS;
        if (now >= deadline || now >= capAt) return finish();
        // The next moment the answer can change without an event: the window, the cap, the settle, or an
        // unidentified client's grace.
        let wake = Math.min(deadline, capAt);
        if (!connId && entries.length && !settled) wake = Math.min(wake, settleAt);
        for (const e of entries) if (!e.instanceId && now - e.connectedMono < IDENTIFY_GRACE_MS) wake = Math.min(wake, e.connectedMono + IDENTIFY_GRACE_MS);
        if (timer) clearTimeout(timer);
        timer = setTimeout(check, Math.min(Math.max(Math.ceil(wake - now), 1), MAX_TIMER_MS));
        timer.unref();
      }
      changes.on("change", check);
      signal?.addEventListener("abort", finish, { once: true });
      check();
    });
  }

  // How much is left of the settle window of a last client that left. Not part of settleLeft: here there is nothing to
  // route to; for a command that uses several bridges it may be about to come up on another (all-bridges.ts).
  function backLeft(): number {
    return emptiedAt === null || live().length ? 0 : Math.max(0, emptiedAt + settleMs - performance.now());
  }

  return {
    clients, add, identify, remove, clear, live, describe, resolveClient, awaitClient, settleLeft, backLeft,
    /** connections registered so far (bad-token sockets are never registered) */
    connections: (): number => connSeq,
    /** test seam: how many waits are listening for registry changes right now */
    waiting: (): number => changes.listenerCount("change"),
  };
}

/** createBridge options. `onListenError` is for a caller that must SURVIVE a failed bind (the MCP
 * server: a held port is a tool error there, not a reason to kill the stdio session). Without it, a
 * held port prints the fix and exits 1 — the CLI behaviour, unchanged. `heartbeatMs` overrides the
 * ping interval (timeouts.ts HEARTBEAT_MS); the test suite shortens it, or passes 0 = no interval at
 * all, and steps the returned `heartbeatTick()` itself. */
interface BridgeOptions {
  onListenError?: (e: Error) => void;
  heartbeatMs?: number;
  /** the registry's settle window (timeouts.ts SETTLE_MS); the test suite passes 0 where it is not under test */
  settleMs?: number;
  /** the number in the first connection's id, for a suite that expects c1; drawn when absent (newConnIds) */
  firstConnId?: number;
  /** a port to listen on in place of the settings' (a suite's own, off the three real ones) */
  bindPort?: number;
  /** the clock the pending requests' budgets and stall checks run on (clock.ts; systemClock when absent) */
  clock?: Clock;
  /** how long an admitted socket has for the whole handshake (AUTH_TIMEOUT_MS); the test suite shortens it */
  authTimeoutMs?: number;
  /** how many sockets may wait to authenticate at once (MAX_PENDING_AUTH); the test suite lowers it */
  maxPendingAuth?: number;
}

function createBridge(settings: BridgeSettings, opts: BridgeOptions = {}) {
  const port = settings.port;
  // A token that could not be resolved (a mistyped --token-file) surfaces HERE, where the caller's error handling
  // turns it into a one-line message. Before the server is even constructed, so a failed start leaves nothing
  // listening. The token is admitted as given: saving a minted one and saying which is in play is the commit before a
  // bridge first binds (settings.ts commitToken, run by the bridge holder), not a side effect of constructing one.
  if (!settings.token.ok) throw settings.token.error;
  const token = settings.token.resolved.token;
  const authCap = authFrameCap(token);

  // The per-frame cap (settings.ts maxPayloadFromEnv): FIGMA_BRIDGE_MAX_PAYLOAD_MB, or 128 MB.
  const payload = settings.maxPayload;
  if (payload.warning) console.error("[bridge] " + payload.warning);
  const { mb: maxPayloadMb, bytes: maxPayloadBytes } = payload;
  const admit = admitWith(token);

  // MULTI-CLIENT registry. Every connected plugin instance gets an entry, keyed by a server-minted
  // `connId` — one Figma file per entry, so a design file and the library file it draws on can be
  // driven from the same bridge instead of stealing the socket from each other.
  //
  // Why the server mints the key rather than trusting the plugin: `figma.fileKey` is gated to private
  // plugins (undefined for an ordinary local import — `--whoami` reports which case you are in) and
  // `figma.root.name` is a human-editable display string that duplicated files share, so neither is a
  // dependable identity on its own. Both are RECORDED (they are what a human recognises in a listing,
  // and fileKey is genuinely unique when present) but the routing key is always ours. This mirrors the
  // Chrome DevTools Protocol shape — discover targets, then address a server-assigned id — rather than
  // the user-typed "channel name" other Figma bridges use, which has no uniqueness guarantee and
  // misroutes silently on a typo or a duplicate.
  const firstConnId = opts.firstConnId ?? newConnIds();
  const registry = createRegistry({ ...ifDefined("settleMs", opts.settleMs), firstConnId });
  const clients = registry.clients;
  // Every command sent and not yet settled, and the rules for how each settles (pending-requests.ts): the handlers
  // below feed it what each socket says, request() opens an entry as it sends, and a request given up on is cancelled
  // on its own socket.
  const pending = createPendingRequests<ClientEntry, ProgressTick>({ clock: opts.clock ?? systemClock, sendCancel: cancelOnWire });
  // Request ids are `r<nonce>-<seq>`, the nonce minted once per bridge. A bare per-process counter
  // restarted at r1 in every bridge, so a plugin still finishing a run for a bridge that has since
  // gone (a one-shot CLI that stalled out and exited) posted ITS r1 to whatever socket was current —
  // and the next bridge's own r1 (a daemon's first forwarded request) settled with that stale run's
  // reply: "export cancelled: … abandoned" for a request nobody had abandoned (seen live), or
  // another node's tree had the old run succeeded. With the nonce such a reply names an id nobody here
  // knows, and is dropped. Opaque to the plugin, which only ever echoes it back.
  const nonce = crypto.randomBytes(3).toString("hex");
  let seq = 0;
  let takeovers = 0; // kept ONLY for the historical whoami field; nothing displaces anything.
  let lastTakeoverAt = 0;

  // The socket handlers Bun.serve calls (its `websocket` option, below). A socket's registry entry rides
  // on its own `data`, set once it is authenticated; a bad-token or pending socket has none, so every handler
  // ignores what it sends (bar a pending socket's first frame) — it can neither receive a command nor send a result.
  const authTimeoutMs = opts.authTimeoutMs ?? AUTH_TIMEOUT_MS;
  const maxPendingAuth = opts.maxPendingAuth ?? MAX_PENDING_AUTH;
  // Sockets admitted with no token in the URL and not yet authenticated: close() must end them too.
  const unauthed = new Set<BridgeSocket>();
  // An older plugin's handshake is said once per bridge, not on every reconnect of the same plugin.
  let legacyNoted = false;
  // What the bridge has said about each connection and each file's plugin.
  const said = onceLog((line) => { console.error("[bridge] " + line); });
  function noteLegacy(what: string, until: string): void {
    if (legacyNoted) return;
    legacyNoted = true;
    console.error(`[bridge] a plugin connected that ${what} — an older Design Twin plugin. This still works for now, ` +
      `but ${until} refuses it: update the plugin (dtwin plugin update), then reopen it in Figma.`);
  }
  const proofKey = crypto.createHmac("sha256", token).update(PLUGIN_PROOF_LABEL).digest();
  // When the server below started listening, on the wall clock as it reads NOW: kept as an age on the monotonic clock,
  // so a clock set back or forward since does not make every later dial look older than the bridge.
  let boundMono = 0;
  const listeningSince = (): number => Date.now() - (performance.now() - boundMono);

  // Close a socket whose token was refused, and back the close up with terminate() in case the peer never
  // completes it. No registry entry, ever.
  function refuse(ws: BridgeSocket, code: number, reason: string): void {
    ws.data.auth = "bad";
    try { ws.close(code, reason); } catch { /* already gone */ }
    setTimeout(() => { try { ws.terminate(); } catch { /* already gone */ } }, 2000).unref();
  }

  // Every connection is kept. The previous single-socket rule terminated the incumbent here, which
  // made two open Figma files fight: the displaced plugin's auto-reconnect immediately stole the
  // bridge back, and the two ping-ponged forever (observed live). Admitting both removes the
  // contention rather than arbitrating it.
  function register(ws: BridgeSocket): void {
    ws.data.auth = "ok";
    const entry = registry.add(ws);
    ws.data.entry = entry;
    console.error(`[bridge] plugin connected: ${entry.connId} (${clients.size} connected).`);
  }

  function onOpen(ws: BridgeSocket): void {
    // Admitted only to be told why it is refused (see `admit`). Before anything else: no registry entry.
    if (ws.data.auth === "bad") return refuse(ws, CLOSE_BAD_TOKEN, "bad token");
    // No token yet: held unregistered until its first frame (onMessage), for authTimeoutMs at most.
    if (ws.data.auth === "pending") {
      // Checked at open(), the first handler a socket reaches and before any of its frames: over the cap, the oldest
      // makes room (a Set iterates in insertion order).
      for (const oldest of unauthed) {
        if (unauthed.size < maxPendingAuth) break;
        stopWaiting(oldest);
        refuse(oldest, CLOSE_TRY_AGAIN, "too many connections waiting to authenticate");
      }
      unauthed.add(ws);
      ws.data.authTimer = setTimeout(() => {
        unauthed.delete(ws);
        ws.data.authTimer = null;
        if (ws.data.auth === "pending") refuse(ws, CLOSE_AUTH_TIMEOUT, "not authenticated in time");
      }, authTimeoutMs);
      ws.data.authTimer.unref();
      return;
    }
    register(ws);
  }

  // A pending socket stops waiting: decided, closed, or pushed out.
  function stopWaiting(ws: BridgeSocket): void {
    if (ws.data.authTimer) { clearTimeout(ws.data.authTimer); ws.data.authTimer = null; }
    unauthed.delete(ws);
  }

  // A pending socket's frame. An auth-hello is answered with a challenge and the socket goes on waiting, on the same
  // timer; every other frame decides it: the proof for that challenge, or an older plugin's token, registers it, and
  // anything else — a wrong one, a second hello, a forged reply, a binary frame — closes it with CLOSE_BAD_TOKEN.
  function authenticate(ws: BridgeSocket, data: string | Buffer): void {
    const sent = ws.data.challenge;
    const m = handshakeFrame(data, sent ? MAX_PROOF_FRAME : authCap);
    if (!sent && m?.type === "auth-hello" && m.proto === PLUGIN_AUTH_PROTO && typeof m.nc === "string" && HEX64.test(m.nc)) {
      const ns = crypto.randomBytes(32).toString("hex");
      ws.data.challenge = { nc: m.nc, ns };
      ws.send(JSON.stringify({ type: "auth-challenge", proto: PLUGIN_AUTH_PROTO, ns } satisfies AuthChallengeFrame));
      return;
    }
    stopWaiting(ws);
    if (sent) {
      const at = m?.type === "auth-proof" && typeof m.mac === "string" && HEX64.test(m.mac) && Number.isSafeInteger(m.at) ? m.at as number : null;
      const proof = (role: "plugin" | "bridge", when: number): string =>
        crypto.createHmac("sha256", proofKey).update(proofText(role, server?.port ?? 0, sent.nc, sent.ns, when)).digest("hex");
      if (at === null || !macEqual(m?.mac, proof("plugin", at))) {
        if (at === null) noteNotHandshake();
        else rejectBadToken("", token, at);
        return refuse(ws, CLOSE_BAD_TOKEN, "bad token");
      }
      authFailures = 0; // the right token, as tokenMatches
      if (at + DIAL_SLACK_MS < listeningSince()) return refuse(ws, CLOSE_STALE_DIAL, "dialled before this bridge was listening");
      ws.send(JSON.stringify({ type: "auth-ok", mac: proof("bridge", at) } satisfies AuthOkFrame));
      return register(ws);
    }
    const presented = m?.type === "auth" && typeof m.token === "string" ? m.token : null;
    if (presented !== null && tokenMatches(presented, token)) {
      noteLegacy("sent the bridge token itself", "0.5.0");
      return register(ws);
    }
    if (presented === null) noteNotHandshake();
    refuse(ws, CLOSE_BAD_TOKEN, "bad token");
  }

  function onMessage(ws: BridgeSocket, data: string | Buffer): void {
    if (ws.data.auth === "pending") return authenticate(ws, data);
    const entry = ws.data.entry;
    if (!entry) return;
    const connId = entry.connId;
    // The plugin only ever sends text frames (JSON.stringify in ui.html); Bun hands a text frame over
    // as a string and a binary one as a Buffer, which is nothing the protocol has.
    if (typeof data !== "string") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data) as unknown;
    } catch {
      return;
    }
    const msg = parsePluginFrame(parsed);
    if (!msg) return;
    // ANY message from this client is a sign of life — heard unconditionally, before the
    // type-specific handling below, so a request's stall check (pending-requests.ts) can tell "the plugin
    // is genuinely walking a big file and periodically reporting progress" from "nothing has been
    // heard from this socket since the command was sent", which a plain reply-or-timeout wait
    // cannot: a real pull measured a 300s/908s silent wait, on a bridge that WAS connected, for
    // work that took 7.5-8.8s once a daemon kept the connection warm.
    pending.heard(connId);
    // An unsolicited progress frame relayed from the plugin's own UI (figma-plugin/src/progress.ts
    // posts these to the iframe DOM; ui.html forwards a bridge-triggered run's frames over this
    // socket too). Is never a reply (a `requestId` on it only routes it, below) and needs no reply; it exists
    // to show life during a long walk — and to feed the progress listener of any
    // request in flight on THIS connection (the MCP server forwards them as notifications/progress).
    // A frame that names its request (`requestId`: the plugin's `start` / `queued` for one run) goes to
    // that request only — a request executing must not hear that another one is queued. An id-less frame
    // (page ticks, an older plugin) keeps the fan-out; an id this connection has no pending request for
    // feeds nothing (it already counted as life above).
    // A request's OWN `start` (named by id — an id-less one could be anyone's) re-arms its budget (pending-requests.ts BUDGET).
    if (msg.type === "progress") return pending.progress(connId, msg.requestId, msg.tick, msg.tick.phase === "start");
    // Unsolicited identity announcement, sent by the plugin UI on connect, on every reconnect, when the file is renamed,
    // and when another page is opened or the open one is renamed.
    // Re-announcing is the whole point: identity is DERIVED from the environment each time rather
    // than issued by us and replayed, so a plugin that Figma tore down and re-ran comes back
    // correctly labelled without any resumable-session machinery. A `hello` carries no request id,
    // so it can never be confused with a reply.
    // The log gets a line when it says something new (#487): the page is not in it (`dtwin list clients` has it), so
    // walking through the pages writes nothing. The update note is about the file's plugin, not the connection: one
    // line, until that plugin is another version.
    if (msg.type === "hello") {
      registry.identify(entry, msg);
      const file = JSON.stringify(entry.file || "(unnamed file)");
      said.say(connId, `${connId} identified: ${file}` +
        (entry.fileKey ? ` [fileKey ${entry.fileKey}]` : " [no fileKey — private-plugin API not in effect]") +
        ` [plugin v${entry.pluginVersion || "unknown"}]`);
      const note = pluginStalenessNote(entry.pluginVersion), about = `update ${entry.fileKey || file}`;
      if (note) said.say(about, `${file}: ${note}`); else said.over(about);
      return;
    }
    // Settled only by the connection it was SENT to (pending-requests.ts REPLY); its shape is checked in dispatch.
    pending.reply(connId, msg.id, msg.ok ? { ok: true, result: msg.result } : { ok: false, error: new Error(String(msg.error || "plugin error")) });
  }

  // The close code and reason are the whole diagnosis of a mid-export disconnect: Bun.serve reports no
  // per-socket error event (ws did, and that error was where "max payload size exceeded" showed up).
  // A frame over maxPayloadLength closes the socket with 1009, or — what Bun 1.4 actually reports to
  // this handler — 1006 "Received too big message"; a peer that closes with 1009 itself says the same.
  function onClose(ws: BridgeSocket, code: number, reason: string): void {
    stopWaiting(ws);
    const entry = ws.data.entry;
    if (!entry) return; // a bad-token or never-authenticated socket: never registered, nothing in flight
    const connId = entry.connId;
    // Only forget THIS connection. A single-socket guard (`socket === ws`)
    // would do the same job by accident; with a registry it has to be explicit, or one file closing
    // its plugin window would drop the entry a different file is actively using.
    registry.remove(entry);
    said.over(connId);
    const label = entry.file ? ` (${entry.file})` : "";
    console.error(`[bridge] plugin disconnected: ${connId}${label} (${clients.size} still connected).`);
    let why = `Figma plugin disconnected before replying (close ${code || "?"}${reason ? ": " + reason : ""}).`;
    // 1009 is the one a caller can actually act on, and the likeliest failure on a big file:
    // the export outgrew the frame limit, so name the knob instead of making them find it.
    if (code === 1009 || /max payload|too large|too big/i.test(reason)) {
      why += ` The export exceeded the ${maxPayloadMb} MB frame limit — raise FIGMA_BRIDGE_MAX_PAYLOAD_MB,` +
             ` or pull less at once (a single page instead of --all-pages).`;
    } else {
      // Anything else => the peer went away on its own: a plugin-side crash/OOM, or the window was
      // closed. That surfaces in Figma's console, not here — say so.
      why += ` No socket error was reported, so the plugin itself likely stopped (crash/OOM, or the` +
             ` window was closed). Check Plugins → Development → Open Console in Figma.`;
    }
    // Fail in-flight requests fast instead of hanging until their timeout — but ONLY the ones sent to
    // the socket that just died. Rejecting the whole map (as a single-client bridge could, when the
    // whole map could only ever belong to one socket) would abort a long export running happily
    // in ANOTHER file because an unrelated one closed its plugin window.
    pending.lost(connId, () => new Error(why));
  }

  // Heartbeat, as in the ws README's "How to detect and close broken connections?": "Sometimes, the
  // link between the server and the client can be interrupted in a way that keeps both the server and
  // the client unaware of the broken state of the connection ... In these cases, ping messages can be
  // used as a means to verify that the remote endpoint is still responsive." A client still not alive
  // at the next tick missed the last pong: it leaves the registry at once (so no command is routed to
  // it) and is terminated, whose close event fails its in-flight requests like every other disconnect.
  // unref'd: the heartbeat must never be what keeps a one-shot CLI process alive.
  const heartbeatTick = (): void => {
    for (const [id, e] of clients) {
      if (!e.isAlive) {
        registry.remove(e);
        console.error(`[bridge] ${id} did not answer a heartbeat ping — terminating it.`);
        try { e.ws.terminate(); } catch { /* already gone */ }
        continue;
      }
      e.isAlive = false;
      try { e.ws.ping(); } catch { /* not open any more; its close handler removes it */ }
    }
  };
  const heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
  const heartbeat = heartbeatMs > 0 ? setInterval(heartbeatTick, heartbeatMs) : undefined;
  heartbeat?.unref();

  // The server. Bound to 127.0.0.1 and [::1]: strictly loopback. fetch() runs the admission (Origin + Host +
  // shared token, fail-closed, and the plugin's null-origin bad-token admit-then-4401) on every upgrade
  // request, and either upgrades it or refuses it with the 401/403 ws used to write. A plain
  // (non-upgrade) request is answered 426, as ws's internal server did — `dtwin doctor` reads that 426
  // as "a websocket server holds this port".
  // The websocket options, each against a Bun default that would change what the bridge does:
  //   sendPings false, idleTimeout 0 — no automatic pings and no idle cut-off: the heartbeat above is the
  //     one liveness rule (a plugin can legitimately sit idle for hours between commands), and its tests
  //     count the pings exactly;
  //   perMessageDeflate false — ws's server default too; compressing a 100 MB export costs more than the
  //     loopback copy it saves;
  //   backpressureLimit = maxPayloadBytes — the bridge's own frames are small (commands, cancels), but a
  //     send past the limit is DROPPED (send() returns 0), so the limit is never below a frame the bridge
  //     would accept; sendFrame() reports a drop instead of leaving the request to time out.
  // TEST SEAM: DT_TEST_EPHEMERAL_PORT=1 binds an ephemeral port instead of `port` and prints the real one
  // on stderr (`[bridge] DT_TEST_EPHEMERAL_PORT: <port> -> <real port>`), so a test that spawns a server
  // never takes 8787–8789 from a live Figma session or another test run. `port` keeps naming everything
  // else (the daemon socket, status output). No user-facing path sets it.
  const ephemeral = settings.ephemeralPort;
  let server: Server<SocketData> | null = null;
  let server6: Server<SocketData> | null = null;
  let bindError: Error | null = null;
  try {
    const serveOn = (hostname: string, onPort: number): Server<SocketData> => Bun.serve<SocketData>({
      hostname,
      port: onPort,
      // reusePort false, stated, never left to the default: Bun 1.4 turns SO_REUSEPORT ON whenever
      // `development` is false — set here, and also Bun's own default under NODE_ENV=production — and two
      // bridges would then BOTH bind 8787, with the kernel dealing plugin connections between them at
      // random, instead of the second getting EADDRINUSE (the port-in-use refusal, and the daemon
      // routing every front-end relies on). Found by test/cli-pull.test.ts: a second one-shot command
      // "bound" the port a first one held.
      reusePort: false,
      development: false,
      fetch(req, srv) {
        if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
          return new Response(STATUS_TEXT[426], { status: 426, headers: { "Content-Type": "text/plain" } });
        }
        const origin = req.headers.get("origin");
        const host = req.headers.get("host");
        const a = admit({ ...(origin !== null ? { origin } : {}), req: { url: req.url, headers: { host: host ?? undefined } } });
        if (!a.admit) return refuseUpgrade(a.code, a.message);
        if (a.legacy && a.auth === "ok") noteLegacy("has the bridge token in its URL", "the next release");
        // false: not a valid WebSocket handshake after all (no Sec-WebSocket-Key, a version other than 13).
        return srv.upgrade(req, { data: { auth: a.auth, entry: null, authTimer: null, challenge: null } }) ? undefined : refuseUpgrade(400);
      },
      websocket: {
        maxPayloadLength: maxPayloadBytes,
        backpressureLimit: maxPayloadBytes,
        sendPings: false,
        idleTimeout: 0,
        perMessageDeflate: false,
        open: onOpen,
        message: onMessage,
        pong(ws) { if (ws.data.entry) ws.data.entry.isAlive = true; },
        close: onClose,
      },
    });
    // Both loopback addresses, one port. The plugin can only dial `localhost`, which a browser may take to [::1] before
    // 127.0.0.1: a listener of somebody else's there would get the plugin's sockets, and could pass the handshake on to
    // this bridge with the port matching. So the port is ours on both or not at all. A machine without IPv6 has only
    // the one to hold. An ephemeral port (tests) is drawn again when only its IPv6 side is taken.
    for (let tries = ephemeral || port === 0 ? 5 : 1; ; tries--) {
      const v4 = serveOn("127.0.0.1", opts.bindPort ?? (ephemeral ? 0 : port));
      if (hasLoopback6()) {
        try {
          server6 = serveOn("::1", v4.port ?? port);
        } catch {
          void v4.stop(true).catch(() => { /* never used */ });
          if (tries > 1) continue;
          throw new Error(`[bridge] port ${port} is already in use on [::1], the IPv6 side of localhost, by another program — the plugin could reach that instead of this bridge. ` +
            `Stop it, or set FIGMA_BRIDGE_PORT to one of the other allowed ports (${ALLOWED_PORTS.filter((p) => p !== port).join(", ")}).`);
        }
      }
      server = v4;
      break;
    }
    boundMono = performance.now();
    if (ephemeral) console.error(`[bridge] DT_TEST_EPHEMERAL_PORT: ${port} -> ${server.port}`);
  } catch (e) {
    bindError = e instanceof Error ? e : new Error(errMsg(e));
  }

  // Resolves once the port is bound. Never rejects: a bind failure goes to onListenError (or exits),
  // so a caller that only wants "is it up yet" cannot leak an unhandled rejection.
  // Bun.serve binds synchronously (it throws on a held port), but the failure is still reported a turn
  // later, as node:http's 'error' event was: createBridge() returns first, so a caller that keeps the
  // bridge (figma-mcp's resolveHolder) has it in hand when onListenError runs, and can close() it.
  const listening = server ? Promise.resolve() : new Promise<void>(() => {});
  if (bindError) {
    const e = bindError;
    setImmediate(() => {
      const err = errCode(e) === "EADDRINUSE" ? Object.assign(new Error(portInUseMessage(port, process.platform, legacySock(daemonAddressOf(settings, port)), daemonPlaceNote(settings, port))), { code: "EADDRINUSE" })
        : e.message.startsWith("[bridge] ") ? e : new Error(`[bridge] could not listen on 127.0.0.1:${port}: ${errMsg(e)}`);
      if (opts.onListenError) return opts.onListenError(err);
      console.error(err.message);
      // Off the CLI's call stack (a turn later), and the caller is awaiting `listening`, which never settles: an
      // explicit exit, once that line is out.
      exitFlushed(1);
    });
  }

  // A frame to one plugin socket. Bun's send() answers -1 (queued behind backpressure; it goes out on
  // drain), 0 (DROPPED: the socket is closed, or its buffer is past backpressureLimit) or the bytes
  // written. Only a drop is a failure: false, so the caller can say so instead of waiting on a reply to
  // a frame that never left.
  const sendFrame = (ws: BridgeSocket, frame: BridgeFrame): boolean => ws.send(JSON.stringify(frame)) !== 0;

  const liveClients = registry.live;
  const describe = registry.describe;
  const resolveClient = registry.resolveClient;
  const awaitClient = registry.awaitClient;

  function isConnected(): boolean {
    return liveClients().length > 0;
  }

  function listClients(): ClientRow[] {
    return liveClients().map(describe);
  }

  // Server-side half of the whoami probe. The plugin reports who IT is (instanceId, file, fileKey);
  // this reports what the SOCKETS did. `takeovers` is retained and always 0 since connections
  // coexist — kept rather than removed so an older reader of this field sees "no displacement is
  // happening" instead of the key vanishing.
  // `connId`: describe THAT connection (the one a request was addressed to) instead of the
  // first live one; see connectionFor. Omitted = the first live connection.
  function connectionInfo(connId?: string): ConnectionInfo {
    const live = liveClients();
    const first = live[0];
    const info: ConnectionInfo = {
      connId: first ? first.connId : null,
      connected: live.length > 0,
      connectedAt: first ? first.connectedAt : null,
      connectionUptimeMs: first ? Date.now() - first.connectedAt : 0,
      connectionsThisRun: registry.connections(),
      clientsConnected: live.length,
      clients: live.map(describe),
      takeovers,
      lastTakeoverAt: lastTakeoverAt || null,
    };
    return connectionFor(info, connId);
  }

  // `stallMs` (opt-in — undefined leaves the behaviour untouched for every other caller, including the
  // daemon and MCP paths) is a SEPARATE, SHORTER wait for any sign of life from this specific client,
  // checked independently of the real per-command timeout (pending-requests.ts STALL): a real pull measured
  // a 300s/908s silent wait — on a connected, identified bridge — for work that takes
  // 7.5-8.8s once a daemon keeps the plugin warm. A stalled one-shot connection (the shape of both
  // measurements: no `dtwin serve` running) shows NO activity at all on the socket — not even a
  // progress frame — for the whole wait, where a genuinely large/slow export shows life through the
  // progress relay (the message handler above). Only
  // figma-pull.ts's own one-shot bridge (no daemon) opts into this, and only for export-class
  // commands — a cheap `whoami`/`list` finishing in under a second never needs it, and the daemon path
  // deliberately does NOT pass it: a persistent connection is exactly the case that is
  // already fast, so there is nothing here worth protecting against on that path.
  // The clock starts at SEND, after the caller's connect + identify waits, so a stall never measures
  // the plugin's reconnect. A current plugin answers within moments of the send even when it cannot
  // start yet: a `queued` frame when its run waits behind another, a `start` frame when the run begins
  // (figma-plugin state.ts / ui.html). So silence here means a plugin too busy to dispatch the frame
  // at all (a long synchronous stretch of an earlier run) — or an older plugin with neither frame.
  //
  // CANCEL. Whenever this side gives up on a request it has already sent —
  // the per-command timeout, the stall check, close(), or the caller's `signal` — the plugin is told,
  // or it keeps walking the export for nobody and queues every later command behind it. The frame is
  // `{ type: "cancel", id }` (no `cmd`): best-effort, sent only on an OPEN socket, and nothing is ever
  // awaited back. A plugin that already finished, or never heard of `id`, ignores it; so does an older
  // plugin bundle that predates the frame (it reads a frame without `cmd` as nothing to run). A
  // duplicate for the same id is equally harmless. A socket that CLOSES is itself a cancel on the
  // plugin side, which is why the one-shot CLI (whose exit closes the socket) needs nothing more.
  function cancelOnWire(client: ClientEntry, id: string): void {
    if (client.ws.readyState !== WS_OPEN) return;
    try { sendFrame(client.ws, { type: "cancel", id }); } catch { /* socket went away — closing it is a cancel too */ }
  }

  // ONE way to send a command, in the request shape every caller already speaks (route.ts UpstreamRequest): the
  // route's adapters, the daemon's forwarding and the suites pass their options straight through. Typed per
  // command from commands.ts: `args` is what the plugin reads for `cmd`, and the reply is what it sends back —
  // checked structurally on arrival (the message handler above), so the type here is a promise the runtime keeps
  // rather than a cast. It answers WHICH connected file the command went to too — the client resolveClient picked
  // for `target`, described exactly as listClients() would (figma-pull.ts stamps it onto a screen export as
  // `sourceFile` without re-implementing the matching rules).
  //
  //   timeoutMs   the per-command budget (TIMEOUTS.command when absent) — see dispatch for how it is armed.
  //   target      connId / fileKey / file-name substring; absent = the only connected file.
  //   waitMs      > 0: wait for `target` first, with that connect window (awaitClient) — the MCP server passes it
  //               for a named `client`, the daemon for a request that carries a connect window. Without it the
  //               target is resolved against whatever is connected now — once the bridge has settled.
  //   stallMs     > 0: the stall check (see STALL_POLL_MS above) — the one-shot CLI's own bridge only.
  //   onProgress  every progress tick the chosen connection sends while this request is in flight.
  //   signal      the caller giving up. Already aborted, or aborted during the wait → rejects with the signal's
  //               reason when that is an Error of the caller's own, else "request aborted before it was sent",
  //               and nothing is sent; aborted while pending → the cancel frame goes to the plugin, the request
  //               is forgotten, and the promise rejects with the signal's reason when that is an Error of the
  //               caller's own (the daemon passes one naming its departed client), else "request aborted by the
  //               caller".
  function request<C extends Cmd>(cmd: C, args: Commands[C]["args"], o: UpstreamRequest = {}): Promise<RequestOutcome<C>> {
    const { timeoutMs = TIMEOUTS.command, target, stallMs, onProgress, signal } = o;
    if (signal?.aborted) return Promise.reject(abortReason(signal, "request aborted before it was sent"));
    // A bridge that is still settling holds every request for the rest of that window (awaitClient routes
    // a connId or fileKey at once), so a fresh bridge never routes a vague one to the first file to land.
    // A connect window shorter than the rest of the settle is stretched to it inside awaitClient.
    const asked = o.waitMs ?? 0;
    const waitMs = Math.max(asked > 0 ? asked : 0, registry.settleLeft());
    if (!(waitMs > 0)) return dispatch(cmd, args, timeoutMs, target, stallMs, onProgress, signal);
    return awaitClient(target, waitMs, signal).then(() => {
      if (signal?.aborted) throw abortReason(signal, "request aborted before it was sent");
      return dispatch(cmd, args, timeoutMs, target, stallMs, onProgress, signal);
    });
  }

  // What a stalled request says. Only reachable after connect + identify (the clock starts at send), so the plugin IS
  // connected: say that, and name what keeps a connected plugin silent. Built only when the stall fires — `args` is
  // what the caller sent, and the daemon forwards a frame's absent args as absent.
  function stalled<C extends Cmd>(cmd: C, args: Commands[C]["args"], stallMs: number): Error {
    const nodeId = "nodeId" in args && typeof args.nodeId === "string" ? args.nodeId : "";
    const node = nodeId ? ` (node ${nodeId})` : "";
    return new Error(
      `the plugin is connected but sent nothing for '${cmd}'${node} in ${Math.round(stallMs / 1000)}s — it is busy (an earlier export ` +
      `still running in that file, possibly one this command's predecessor abandoned, or a long cold first read of a large page). ` +
      `Retry; a warm plugin (\`dtwin serve\` in another terminal) answers in seconds; if it keeps happening, check the plugin window.`
    );
  }

  // request() after its wait: resolve the target now, open its entry, send, and settle on the reply.
  function dispatch<C extends Cmd>(cmd: C, args: Commands[C]["args"], timeoutMs: number, target: string | null | undefined, stallMs: number | undefined, onProgress: ((tick: ProgressTick) => void) | undefined, signal: AbortSignal | undefined): Promise<RequestOutcome<C>> {
    let client: ClientEntry;
    try {
      client = resolveClient(target);
    } catch (e) {
      return Promise.reject(e);
    }
    const conn = client;
    // The name this request is routed by (ClientRow.routedAs).
    const routedAs = conn.file;
    const id = "r" + nonce + "-" + ++seq;
    // The budget and the stall check are pending-requests.ts's (BUDGET, STALL); what each says when it runs out is here.
    const settled = pending.open({
      id, conn, signal, onProgress,
      budgetMs: timeoutMs,
      // We only get here AFTER isConnected() passed and the command was sent, so the socket is
      // up and the file IS open — never blame those. The real causes are a slow export (big
      // file / --all-pages) or a plugin-side throw, which surfaces in the plugin window, not here.
      timedOut: () => new Error(
        `the Figma plugin connected but did not answer '${cmd}' within ${Math.round(timeoutMs / 1000)}s. ` +
        `A large file (especially --all-pages) can legitimately take longer — from the dtwin CLI, ` +
        `retry with --timeout <seconds>; from MCP, export one page at a time (page:[id]) rather than the whole file. ` +
        `If it never finishes, check the plugin window for a red error.`
      ),
      stall: typeof stallMs === "number" && stallMs > 0 ? {
        ms: stallMs,
        error: () => stalled(cmd, args, stallMs),
      } : undefined,
    });
    // Not pending right after open only when its signal was already aborted (open refused it): then nothing is sent.
    // A send that throws (args that do not serialise) rejects the request as the throw, as it always did.
    if (pending.has(id)) {
      let dropped = false;
      try { dropped = !sendFrame(conn.ws, { id, cmd, args }); } catch (e) { pending.fail(id, e instanceof Error ? e : new Error(errMsg(e))); }
      // Dropped (see sendFrame): nothing will ever answer it, so fail it now rather than at its timeout.
      if (dropped) {
        pending.fail(id, new Error(
          `could not send '${cmd}' to the Figma plugin (${conn.connId}): its socket is closing, or its send buffer is past ` +
          `the ${maxPayloadMb} MB limit (FIGMA_BRIDGE_MAX_PAYLOAD_MB). Retry once the plugin has reconnected.`
        ));
      }
    }
    return settled.then((result) => {
      // The ONE place a reply enters this process, so the ONE place its shape is checked against the
      // contract (commands.ts). A plugin that answers `listPages` with something that has no `pages`
      // — an older bundle, a half-migrated command — fails HERE, named, instead of as a TypeError in
      // whichever reader touches the missing field first. Checked, the typed reply is a promise the
      // runtime kept: the one assertion below is that hand-off, not a guess about the plugin.
      const bad = replyShapeError(cmd, result);
      if (bad) throw new Error(`plugin replied with an unexpected shape for ${cmd}: ${bad}`);
      return { reply: result as Commands[C]["reply"], client: { ...describe(conn), ...(routedAs !== null && routedAs !== conn.file ? { routedAs } : {}) } };
    });
  }

  // Shut the server down so the process can exit ON ITS OWN. Without this a caller's only way out was
  // process.exit(), which on a PIPE discards whatever stdout hasn't flushed — stdout is async for pipes
  // (seen under Node, before the Bun port), so a large `--list` payload was silently cut at one 64KB
  // pipe buffer (measured: 369,799 bytes written, 65,536 delivered). Letting the event loop drain instead is the only fix
  // that keeps the whole payload; the WS server is what was holding the loop open, so it has to go.
  function close(): void {
    clearInterval(heartbeat);
    // Cancel frames FIRST, while the sockets are still open: every request still pending here is work
    // the plugin would otherwise finish for nobody (see cancelOnWire). The socket close below is a
    // cancel on the plugin side too; the explicit frame names the exact request and costs nothing.
    pending.close(() => new Error("bridge closed"));
    // Close EVERY client, not just one — otherwise a second connected
    // file would hold the event loop open and the process would never exit on its own, which is the
    // whole reason this function exists.
    // close() starts a closing handshake that waits for the peer to answer it; a plugin iframe that is
    // busy (or gone) can hold this process open meanwhile. terminate() after a grace period drops the
    // socket regardless — the same backstop the bad-token path uses.
    for (const e of clients.values()) {
      try { e.ws.close(); } catch { /* already gone */ }
      setTimeout(() => { try { e.ws.terminate(); } catch { /* already gone */ } }, 2000).unref();
    }
    // A socket still waiting to authenticate holds the loop open just the same.
    for (const ws of unauthed) {
      if (ws.data.authTimer) { clearTimeout(ws.data.authTimer); ws.data.authTimer = null; }
      refuse(ws, 1001, "bridge closed");
    }
    unauthed.clear();
    registry.clear(); // and every wait for a client ends now
    // Stop listening. stop(false) leaves the sockets just closed above to finish their handshake (or be
    // terminated); its promise settles when they have, which nothing here needs to wait for.
    for (const s of [server, server6]) if (s) void s.stop(false).catch(() => { /* already stopped */ });
    server = server6 = null;
  }

  /** The port actually bound — `port` itself, except under createBridge(0) or DT_TEST_EPHEMERAL_PORT
   *  (an ephemeral one); null when the bind failed or after close(). Test seam: a suite binds port 0 and
   *  dials this, so it never collides with a live bridge or a concurrent run. */
  const boundPort = (): number | null => server?.port ?? null;

  return {
    request, isConnected, awaitClient, settleLeft: registry.settleLeft, backLeft: registry.backLeft, run: String(firstConnId), connectionInfo, listClients, resolveClient, close, port, listening, boundPort,
    /** the failed-handshake record, and the fingerprint of the token this bridge checks against (doctor reads both) */
    authStats: () => authStatsFor(token),
    /** test seam: one heartbeat round, run by hand — with `heartbeatMs: 0` it is the only one. */
    heartbeatTick,
  };
}

// The object createBridge() returns — what route.ts's own adapter (and through it the daemon) drives.
export type Bridge = ReturnType<typeof createBridge>;
export type { BridgeOptions };

// verifyClientWith/safeEqual are exported for the test suite (test/bridge.test.ts). With the first-frame check
// (createBridge's authenticate) they are the bridge's real access control, so they get direct unit coverage
// rather than being reachable only through a live WebSocket handshake; the first-frame check is covered live.
// isConnId and connectionFor live in route.ts (which takes only types from this module); re-exported for the suites
// that test them here.
export { createBridge, createRegistry, connectionFor, isConnId, verifyClientWith, CLOSE_BAD_TOKEN, CLOSE_AUTH_TIMEOUT, CLOSE_STALE_DIAL, AUTH_TIMEOUT_MS, safeEqual, portInUseMessage, IDENTIFY_GRACE_MS };

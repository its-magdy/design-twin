// settings.ts — what a bridge process is configured with, resolved ONCE at its entry (the dtwin CLI, the MCP
// server, doctor) and passed down: into the bridge holder (bridge-holder.ts), the bridge itself (server-core.ts
// createBridge), the daemon socket it serves or looks up (daemon.ts), and nothing else reads the environment for
// these again. No load-time effects, and nothing here exits: a bad value is a result the entry decides about.
//
//   port         FIGMA_BRIDGE_PORT — one of the three the plugin can reach (ports.ts), else a problem.
//   token        the effective bridge token and its source, by token-store.ts's precedence (--token-file >
//                FIGMA_BRIDGE_TOKEN > the saved file > mint). Resolved without persisting: the bridge holder commits
//                it (commitToken) once, before it first binds — a minted one is saved then, and the notice printed.
//                A resolution that FAILS (an unreadable --token-file) is kept as that failure, not thrown: commands
//                that never open a bridge (--token-status) still run, which is exactly when you want to diagnose
//                it; the bridge or daemon that needs the token reports it.
//                The one setting a long-lived process reads AGAIN: the saved file can be replaced or deleted
//                (`dtwin token rotate` / `forget`) while it runs, so the holder asks refreshToken before it binds or
//                looks for a daemon. A token from FIGMA_BRIDGE_TOKEN or a token file stays as given at the start.
//   maxPayload   FIGMA_BRIDGE_MAX_PAYLOAD_MB — the per-frame cap (maxPayloadFromEnv).
//   idleMs       FIGMA_DAEMON_IDLE_MIN — how long a shared bridge stays up with nothing using it (idleMsFromEnv).
//   ephemeralPort  DT_TEST_EPHEMERAL_PORT=1 — the TEST SEAM: bind an ephemeral port instead of `port` (server-core).
//   peers        the other two ports, where another bridge of this user's may run (all-bridges.ts). DT_TEST_PEERS=0 — a
//                TEST SEAM: none, so a suite never reaches a bridge somebody is using.
//   runtimeDir   XDG_RUNTIME_DIR — where the daemon socket lives when private (daemonAddressOf; daemon.ts never reads env).
//
// --token-file used to reach server-core by being written into process.env before a dynamic import, because the
// token was resolved at that module's load. It is now an argument here.
import * as tokenStore from "./token-store.ts";
import type { TokenSetting } from "./token-store.ts";
import { ALLOWED_PORTS, parsePortEnv, portProblem } from "./ports.ts";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { daemonAddress, sockProblem } from "./daemon.ts";
import { errMsg } from "./errmsg.ts";
import type { DaemonAddress } from "./daemon.ts";

/** The effective token, or why none could be resolved. */
export type { TokenSetting };

export interface MaxPayload { mb: number; bytes: number; warning?: string }

export interface BridgeSettings {
  readonly port: number;
  readonly token: TokenSetting;
  readonly maxPayload: MaxPayload;
  readonly idleMs: number;
  /** FIGMA_DAEMON_IDLE_MIN as given (undefined when unset), for a message that says why the window is off */
  readonly idleRaw: string | undefined;
  readonly ephemeralPort: boolean;
  /** the other ports a bridge of this user's may hold (all-bridges.ts); absent: none is looked at */
  readonly peers?: readonly number[];
  /** XDG_RUNTIME_DIR — where the daemon socket lives when it is private to this user (daemon.ts daemonAddress) */
  readonly runtimeDir?: string | undefined;
}

export interface SettingsInput {
  /** the environment to read (defaults to process.env). token-store itself reads FIGMA_BRIDGE_TOKEN and the saved
   *  file's location from process.env, so only FIGMA_BRIDGE_TOKEN_FILE of the token's inputs comes from here. */
  env?: NodeJS.ProcessEnv;
  /** `--token-file` (wins over FIGMA_BRIDGE_TOKEN_FILE in `env`) */
  tokenFile?: string | null;
}

export type SettingsResult = { ok: true; settings: BridgeSettings } | { ok: false; problem: string };

/** Every setting, or the one problem that leaves a bridge here nothing to do (a port no plugin can reach). */
export function readSettings({ env = process.env, tokenFile }: SettingsInput = {}): SettingsResult {
  const p = parsePortEnv(env.FIGMA_BRIDGE_PORT);
  if (p.port === undefined) return { ok: false, problem: portProblem(p.invalid) };
  return {
    ok: true,
    settings: {
      port: p.port,
      token: tokenSetting({ env, ...(tokenFile !== undefined ? { tokenFile } : {}) }),
      maxPayload: maxPayloadFromEnv(env.FIGMA_BRIDGE_MAX_PAYLOAD_MB),
      idleMs: idleMsFromEnv(env),
      idleRaw: env.FIGMA_DAEMON_IDLE_MIN,
      ephemeralPort: env.DT_TEST_EPHEMERAL_PORT === "1",
      peers: env.DT_TEST_PEERS === "0" ? [] : ALLOWED_PORTS.filter((other) => other !== p.port),
      runtimeDir: env.XDG_RUNTIME_DIR,
    },
  };
}

/** THE token resolution every caller goes through: `tokenFile` (the flag) or FIGMA_BRIDGE_TOKEN_FILE, then
 *  token-store's precedence. Never persists, never throws. `dtwin token status` and doctor report on its result
 *  (token-store.ts status), so they name the source a bridge uses.
 *  `next` is the same resolution with the setting in use taken away (the flag, else FIGMA_BRIDGE_TOKEN_FILE, else
 *  FIGMA_BRIDGE_TOKEN), so a line that says what comes next names what a bridge would then pick. */
export function tokenSetting({ env = process.env, tokenFile }: SettingsInput = {}): TokenSetting {
  const active = resolveToken(env, tokenFile, true);
  const file = tokenFile ?? (env.FIGMA_BRIDGE_TOKEN_FILE || null);
  const without = file && tokenFile != null ? resolveToken(env, undefined, true)
    : file ? resolveToken({ ...env, FIGMA_BRIDGE_TOKEN_FILE: undefined }, undefined, true)
    : active.ok && active.resolved.source === "env" ? resolveToken(env, undefined, false)
    : null;
  return { ...active, next: without ? tokenStore.sourceOf(without) : null };
}

function resolveToken(env: NodeJS.ProcessEnv, tokenFile: string | null | undefined, envToken: boolean): TokenSetting {
  const file = tokenFile ?? (env.FIGMA_BRIDGE_TOKEN_FILE || null);
  // Which of the two named the file: an error and `dtwin token status` name that one.
  const tokenFileSetting = tokenFile != null ? "--token-file" : "FIGMA_BRIDGE_TOKEN_FILE";
  try {
    return { ok: true, resolved: tokenStore.resolve({ tokenFile: file, tokenFileSetting, persist: false, envToken }) };
  } catch (e) {
    return { ok: false, error: e };
  }
}

/** What committing the settings' token on first use did (token-store.ts commit): the settings as every later bridge
 *  and daemon lookup of this process should see them, and the lines to tell the user. */
export interface TokenCommit {
  readonly settings: BridgeSettings;
  readonly minted: boolean;
  readonly saveFailed: boolean;
  readonly notice: readonly string[];
}

/** Commit the token before a bridge first uses it: save a minted one, and say which token is in play (printing it
 *  only on the commit that mints it). A resolution that failed commits nothing — the bridge reports it. */
export function commitToken(s: BridgeSettings): TokenCommit {
  if (!s.token.ok) return { settings: s, minted: false, saveFailed: false, notice: [] };
  const c = tokenStore.commit(s.token.resolved);
  return { settings: { ...s, token: { ok: true, resolved: c.resolved } }, minted: c.minted, saveFailed: c.saveFailed, notice: c.notice };
}

/** The saved token a running process relied on is no longer there to use: deleted, or its file cannot be read. */
export class SavedTokenError extends Error {
  readonly reason: "deleted" | "unreadable";
  constructor(reason: "deleted" | "unreadable", file: string, cause?: unknown) {
    super(reason === "deleted"
      ? `the saved bridge token was deleted (${file}), so nothing can connect. Run \`dtwin token rotate\` to save a new one and paste it into the plugin's "Bridge token" field, then try again.`
      : `the saved bridge token could not be read (${file}: ${errMsg(cause)}). Make the file readable by you, then try again.`);
    this.name = "SavedTokenError";
    this.reason = reason;
  }
}

/** The settings with the saved token as it is NOW — the same object when nothing changed. Reads only: it never mints,
 *  and never answers a token that is no longer the saved one.
 *    - FIGMA_BRIDGE_TOKEN or a token file (and one that failed to resolve): as given, not looked at again;
 *    - the saved file: its token now, or a SavedTokenError when it was deleted or cannot be read;
 *    - nothing saved when these settings were read (a token minted for this run): the saved token once there is one. */
export function refreshToken(s: BridgeSettings): BridgeSettings {
  const t = s.token;
  const wasSaved = t.ok ? t.resolved.source === "file" : t.error instanceof SavedTokenError;
  if (!wasSaved && !(t.ok && t.resolved.source === "ephemeral")) return s;
  const file = tokenStore.tokenPath();
  const now = tokenStore.readSaved(file);
  if (now.kind === "token") {
    if (wasSaved && t.ok && t.resolved.token === now.token) return s;
    return { ...s, token: { ok: true, resolved: { token: now.token, source: "file", path: file, created: false } } };
  }
  if (!wasSaved) return s;
  const reason = now.kind === "none" ? "deleted" : "unreadable";
  if (!t.ok && t.error instanceof SavedTokenError && t.error.reason === reason) return s;
  return { ...s, token: { ok: false, error: new SavedTokenError(reason, file, now.kind === "unreadable" ? now.error : undefined) } };
}

/** Is `s`'s token known to be no longer the saved one (replaced or deleted)? A file that cannot be read right now says
 *  neither, so it is not a reason to drop a live connection; the next bind still refuses to go on without it. */
export function tokenRevoked(s: BridgeSettings): boolean {
  const now = refreshToken(s);
  return now !== s && !(now.token.ok === false && now.token.error instanceof SavedTokenError && now.token.error.reason === "unreadable");
}

/** The token a daemon's pipe is named from and its handshake keys on: the effective one — except a token nothing
 *  saved yet (no daemon anyone could have started under it: a bridge commits the token it mints before it serves) and
 *  a resolution that failed, both null. */
export function daemonTokenOf(t: TokenSetting): string | null {
  return t.ok && t.resolved.source !== "ephemeral" ? t.resolved.token : null;
}

/** What the daemon's address takes from the machine rather than the settings: the platform (win32 is a pipe), the
 *  uid its socket directory must belong to, and the tmpdir that directory falls back under. */
export interface Host {
  readonly platform: NodeJS.Platform;
  readonly uid: number | undefined;
  readonly tmpdir: string;
}
export const thisHost = (): Host => ({ platform: process.platform, uid: process.getuid?.(), tmpdir: hostTmpdir() });

/** os.tmpdir(), except on macOS with no TMPDIR: many MCP clients start a server with only a few variables, and it would
 *  look for the daemon under /tmp while a terminal's daemon is under the user's own temp directory. macOS names that
 *  directory whatever the environment says, so it is asked — once per process. No answer: os.tmpdir() as before. The
 *  socket directory in it is checked like any other (daemon.ts checkedSock). */
export function hostTmpdir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, ask: () => string = darwinTmpdir): string {
  if (platform !== "darwin" || env.TMPDIR || env.TMP || env.TEMP) return os.tmpdir();
  const dir = ask();
  return path.isAbsolute(dir) ? dir : os.tmpdir();
}

let darwinTmp: string | null = null;
function darwinTmpdir(): string {
  if (darwinTmp === null) {
    try {
      darwinTmp = execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch { darwinTmp = ""; }
  }
  return darwinTmp;
}

/** For the port-in-use message: where this process looked for a running daemon, and why one may be somewhere else.
 *  Null for a pipe (named from the token, not a folder) and with no token to look one up by. */
export function daemonPlaceNote(s: BridgeSettings, port: number = s.port, env: NodeJS.ProcessEnv = process.env, host: Host = thisHost()): string | null {
  const at = daemonAddressOf(s, port, host);
  if (at.ok ? at.pipe : at.noToken) return null;
  const problem = sockProblem(at);
  if (problem || !at.ok) return `No running daemon could be looked up: ${problem}`;
  const unset = [...(env.TMPDIR ? [] : ["TMPDIR"]), ...(s.runtimeDir || host.platform === "darwin" ? [] : ["XDG_RUNTIME_DIR"])];
  return `This process looks for a running daemon only at ${at.sock} and could use none there. One started with a different TMPDIR or XDG_RUNTIME_DIR listens somewhere else: ` +
    `give both the same values${unset.length ? ` (${unset.join(" and ")} ${unset.length > 1 ? "are" : "is"} not set here)` : ""}.`;
}

/** Where this process's daemon is looked up or served (daemon.ts daemonAddress): at `port` (the settings' own unless
 *  given — `dtwin --rotate-token` looks at all three), keyed on the token as these settings have it. Resolved once
 *  per settings value: a token committed since (commitToken) is a new settings value, and a new address. */
export function daemonAddressOf(s: BridgeSettings, port: number = s.port, host: Host = thisHost()): DaemonAddress {
  return daemonAddress({ port, token: daemonTokenOf(s.token), ...host, runtimeDir: s.runtimeDir });
}

/** Does something other than the saved token file decide the token (FIGMA_BRIDGE_TOKEN or a token file)? Then
 *  replacing or deleting the saved file changes nothing for a running bridge. */
export function tokenOverridden(t: TokenSetting): boolean {
  return t.ok ? t.resolved.source === "env" || t.resolved.source === "token-file" : true;
}

const DEFAULT_MAX_PAYLOAD_MB = 128;
const MiB = 1024 * 1024;
/** The bridge's per-frame cap from FIGMA_BRIDGE_MAX_PAYLOAD_MB. It bounds a single frame so a malformed/huge payload can't
 *  OOM the process; 128 MB is ~2x a realistic asset-heavy full export, and an unusually large file can raise it. Bun.serve
 *  takes it as `maxPayloadLength`, an unsigned 32-bit byte count, so a value past 4096 MB is clamped to just under 4 GiB
 *  and `mb` says so (the too-big diagnosis quotes it — the cap in force, not the number typed).
 *  A value that is not a finite number above 0 falls back to the default, with a `warning`: `ws` read 0 (and below) as
 *  "unlimited", but Bun.serve has no unlimited — 0 there refuses every non-empty frame — and a typo must not become either one. */
export function maxPayloadFromEnv(raw: string | undefined): MaxPayload {
  const v = (raw ?? "").trim();
  if (v === "") return { mb: DEFAULT_MAX_PAYLOAD_MB, bytes: DEFAULT_MAX_PAYLOAD_MB * MiB };
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) {
    return { mb: DEFAULT_MAX_PAYLOAD_MB, bytes: DEFAULT_MAX_PAYLOAD_MB * MiB, warning: `FIGMA_BRIDGE_MAX_PAYLOAD_MB=${JSON.stringify(raw)} is not a number of megabytes above 0 — using the default ${DEFAULT_MAX_PAYLOAD_MB} MB (there is no "unlimited")` };
  }
  const bytes = Math.max(1, Math.min(Math.floor(n * MiB), 0xffffffff));
  return { mb: Math.round((bytes / MiB) * 100) / 100, bytes };
}

/** The idle window a shared bridge uses: FIGMA_DAEMON_IDLE_MIN minutes (default 120), in ms. 0 — and an unparsable
 *  value, as it always was — disables the idle shutdown. */
export function idleMsFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  return minutesToMs(env.FIGMA_DAEMON_IDLE_MIN ?? 120);
}
export const minutesToMs = (min: unknown): number => Math.max(0, Number(min)) * 60000 || 0;

// The idle window for a log line (human-ms.ts, a leaf the served session imports directly).
export { humanMs } from "./human-ms.ts";

// Where the bridge token LIVES between runs — the one place that knows the path, the precedence,
// and the file's permissions.
//
// The token is not env-var-or-nothing: `server-core.ts` reads FIGMA_BRIDGE_TOKEN, and minting a fresh
// random one PER RUN and printing it would leave the plugin's saved token wrong on the very next `dtwin`,
// so the user would re-paste forever. The fix is not a better banner, it's persistence: generate once,
// store it, reuse it.
//
// Deliberately dependency-free. `env-paths` is the usual answer for per-OS config dirs, but the logic is
// ~15 lines, so it lives here rather than costing a dependency.
//
// Not a `.env` file either: a project-local `.env` would be the wrong CONVENTION — `.env` is for the
// secrets of the app you are building, not for a tool's own credential, and putting it in the repo makes "did we gitignore it" a permanent live footgun.
// Real CLIs (gh, wrangler, vercel) keep their own auth in a user config dir. So do we.
//
// Not the OS keychain either: keytar is archived, and its live replacements (@napi-rs/keyring,
// keyring-node) are native binaries with per-platform install friction. That is disproportionate for
// a loopback-only token that grants no authority beyond "drive a Figma plugin the same user already
// has open". The honest limit of the 0600 file, stated so it isn't a surprise: it stops OTHER users
// on the machine, not another process running as YOU.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { tmpSuffix, writeFileAtomic } from "./atomic-write.ts";
import { sha256Hex } from "./hash.ts";
import { errCode, errMsg } from "./errmsg.ts";

/** Where the token in play came from. "ephemeral" = minted for this run only, never stored. */
export type TokenSource = "token-file" | "env" | "file" | "ephemeral";

/** The setting a token file is named by: the flag, or the environment variable. */
export type TokenFileSetting = "--token-file" | "FIGMA_BRIDGE_TOKEN_FILE";

/** What resolve() returns. `path` is the file the token lives in (null for env/ephemeral). */
export interface ResolvedToken {
  token: string;
  source: TokenSource;
  path: string | null;
  /** for a "token-file" source: the setting that named the file */
  setting?: TokenFileSetting;
  /** true only on the run that minted AND stored a new token */
  created: boolean;
  /** why a minted token could not be stored (the result is then "ephemeral") */
  persistError?: unknown;
}

export interface ResolveOptions {
  tokenFile?: string | null;
  /** the setting `tokenFile` came from (the flag when not given) */
  tokenFileSetting?: TokenFileSetting;
  persist?: boolean;
  /** false: as if FIGMA_BRIDGE_TOKEN were not set (what comes after it) */
  envToken?: boolean;
}

/** The token a bridge would use, or why none could be resolved (settings.ts tokenSetting makes it). `next` is what
 *  the same resolution gives with the setting now in use taken away (null: there is none to take away). */
export type TokenSetting = ({ ok: true; resolved: ResolvedToken } | { ok: false; error: unknown }) & { next?: NextToken | null };

/** A source of the token, without the token: which one, the token file it reads, and why it cannot be read. */
export interface NextToken {
  source: TokenSource;
  /** the token file it reads (--token-file or FIGMA_BRIDGE_TOKEN_FILE), null for the other sources */
  tokenFile: string | null;
  tokenFileSetting: TokenFileSetting | null;
  /** why no bridge could start on it: its token file is missing, unreadable or empty */
  problem?: string;
}

/** A token file (--token-file / FIGMA_BRIDGE_TOKEN_FILE) that is missing, unreadable or empty. */
export class TokenFileError extends Error {
  readonly code = "TOKEN_FILE_UNREADABLE";
  readonly file: string;
  /** the setting that named the file, which the message names too */
  readonly setting: TokenFileSetting;
  constructor(file: string, setting: TokenFileSetting = "--token-file") {
    super(`${setting === "--token-file" ? "--token-file " : "FIGMA_BRIDGE_TOKEN_FILE="}${file}: not readable, or empty.`);
    this.name = "TokenFileError";
    this.file = file;
    this.setting = setting;
  }
}

/** What --token-status prints: everything about the token except the token. */
export interface TokenStatus {
  /** the file of the saved token */
  path: string;
  stored: boolean;
  envSet: boolean;
  /** the token file a bridge reads first (--token-file or FIGMA_BRIDGE_TOKEN_FILE), null when none is set */
  tokenFile: string | null;
  /** the setting that names `tokenFile`, null when none is set */
  tokenFileSetting: TokenFileSetting | null;
  activeSource: TokenSource;
  fingerprint: string | null;
  loosePerms: boolean;
  /** a saved token that another source with a DIFFERENT token wins over */
  shadowed: boolean;
  /** why no bridge can start: the token file is set but missing, unreadable or empty */
  problem?: string;
  /** what a bridge would use with the setting now in use (the token file's, or FIGMA_BRIDGE_TOKEN) taken away;
   *  null when the saved token or none is in use */
  next: NextToken | null;
}

const APP = "design-twin";
const FILE = "bridge-token";

// 24 bytes = 192 bits from the OS CSPRNG, hex-encoded. Matches what server-core minted before.
export const generate = (): string => crypto.randomBytes(24).toString("hex");

// Per-OS config directory.
//
// macOS gets ~/.config, NOT ~/Library/Application Support: `gh` does the same, and the Apple location
// is really for plist-shaped data managed by `defaults`, not a hand-editable secret a user may well
// want to `cat`. Honouring XDG_CONFIG_HOME when it is set also gives the Linux-conventions-on-macOS
// crowd what they expect.
//
// DESIGNTWIN_CONFIG_DIR overrides everything — the tests need a config dir that is not the real
// user's, and a container/CI run may want one explicitly.
export function configDir(): string {
  const override = process.env.DESIGNTWIN_CONFIG_DIR;
  if (override && path.isAbsolute(override)) return override;

  if (process.platform === "win32") {
    const appData = process.env.APPDATA;
    if (appData && path.isAbsolute(appData)) return path.join(appData, APP);
    return path.join(os.homedir(), "AppData", "Roaming", APP);
  }
  // The XDG spec is explicit that a RELATIVE value here is invalid and must be ignored rather than
  // resolved against cwd — otherwise the token file's location would depend on where you ran dtwin.
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg && path.isAbsolute(xdg)) return path.join(xdg, APP);
  return path.join(os.homedir(), ".config", APP);
}

export const tokenPath = (): string => path.join(configDir(), FILE);

// A stable, non-secret way to say "the same token?" in logs, `--token-status`, and a 401 hint.
// Truncated SHA-256, never the token itself — the whole point of persisting is to stop printing it.
export const fingerprint = (tok: unknown): string | null => (tok ? sha256Hex(String(tok)).slice(0, 8) : null);

// Read one token from a path. Trims: a token written with `echo tok > file` carries a trailing
// newline, which would otherwise fail the handshake with a "bad token" that looks nothing like the
// whitespace bug it is. Returns null for missing/empty/unreadable rather than throwing — every
// caller's next move is "fall through to the next source".
export function readFrom(file: string): string | null {
  try {
    const raw = fs.readFileSync(file, "utf8").trim();
    return raw || null;
  } catch (e) {
    return null;
  }
}

/** The saved token file as it is right now: its token, "none" (missing or empty), or that it is there but could not be
 *  read. readFrom() folds the last two together, which is right for picking a source at start; a running bridge
 *  asking whether ITS token is still the saved one (settings.ts refreshToken) must tell them apart. */
export type SavedToken = { kind: "token"; token: string } | { kind: "none" } | { kind: "unreadable"; error: unknown };

export function readSaved(file: string = tokenPath()): SavedToken {
  try {
    const token = fs.readFileSync(file, "utf8").trim();
    return token ? { kind: "token", token } : { kind: "none" };
  } catch (error) {
    const code = errCode(error);
    // ENOTDIR: a parent of the file is not a directory, so there is no such file either.
    return code === "ENOENT" || code === "ENOTDIR" ? { kind: "none" } : { kind: "unreadable", error };
  }
}

// Is the file readable by anyone but the owner? POSIX only: on Windows the mode bits are not
// meaningful (%APPDATA% is already per-user by ACL), so reporting on them would be a warning the
// user cannot act on.
export function loosePerms(file: string): boolean {
  if (process.platform === "win32") return false;
  try {
    return (fs.statSync(file).mode & 0o077) !== 0;
  } catch (e) {
    return false;
  }
}

// Write atomically, owner-only.
//
// tmp + rename (atomic-write.ts) because a token half-written by an interrupted run is worse than no token
// at all: it would fail every handshake with a 401 until someone thought to look at the file. The 0600 mode
// is set on the tmp file before the rename, so the token is never visible with wider permissions.
export function write(token: string, file: string = tokenPath()): string {
  const dir = path.dirname(file);
  // 0700: the XDG spec asks for exactly this when creating a config dir that does not exist.
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileAtomic(file, token + "\n", { mode: 0o600 });
  return file;
}

/** Save a freshly minted token only when none is saved: answers the token the file holds afterwards, `token` or the one
 *  another process saved first (two first runs at once, a `dtwin token rotate` in between). The whole file is linked
 *  into place, which fails when the name is taken, so there is no moment between a check and the write. Only over an
 *  empty file, or on a filesystem without hard links, is it a check and then a replace: two writers can both pass the
 *  check, the last one stays, and a server holding the other token moves to it (bridge-holder.ts dropIfRevoked).
 *  Throws when it cannot be saved, a saved file that is there but unreadable included. */
export function writeFirst(token: string, file: string = tokenPath()): string {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + tmpSuffix();
  try {
    fs.writeFileSync(tmp, token + "\n", { flag: "wx", mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    try {
      fs.linkSync(tmp, file);
      return token;
    } catch {
      // Taken, or a filesystem without hard links: what is there decides. An empty file is no token.
      const now = readSaved(file);
      if (now.kind === "token") return now.token;
      if (now.kind === "unreadable") throw now.error;
      write(token, file);
      return token;
    }
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
  }
}

export function remove(file: string = tokenPath()): boolean {
  try {
    fs.unlinkSync(file);
    return true;
  } catch (e) {
    return false; // already gone — `--forget-token` twice is not an error
  }
}

// THE precedence chain, in one place: explicit flag > environment > stored file > mint a new one.
//
// Order follows the usual CLI layering (flag beats env beats persisted config beats default). Env
// stays ABOVE the file so CI and one-off overrides keep working unchanged, and so anyone who already
// exported FIGMA_BRIDGE_TOKEN is unaffected by this file existing.
//
// Note there is deliberately no `--token <value>` flag anywhere in the CLI, only `--token-file`:
// process arguments are world-readable via `ps` / /proc/<pid>/cmdline, so a value flag would leak the
// secret to every other user on the machine.
//
// `persist: false` lets a caller ask "what WOULD be used" without creating a file as a side effect —
// which is what --token-status needs.
export function resolve({ tokenFile = null, tokenFileSetting = "--token-file", persist = true, envToken = true }: ResolveOptions = {}): ResolvedToken {
  if (tokenFile) {
    const tok = readFrom(tokenFile);
    if (!tok) throw new TokenFileError(tokenFile, tokenFileSetting);
    return { token: tok, source: "token-file", path: tokenFile, setting: tokenFileSetting, created: false };
  }

  const fromEnv = envToken ? (process.env.FIGMA_BRIDGE_TOKEN || "").trim() : "";
  if (fromEnv) return { token: fromEnv, source: "env", path: null, created: false };

  const file = tokenPath();
  const stored = readFrom(file);
  if (stored) return { token: stored, source: "file", path: file, created: false };

  const token = generate();
  if (!persist) return { token, source: "ephemeral", path: null, created: false };
  try {
    const saved = writeFirst(token, file);
    return { token: saved, source: "file", path: file, created: saved === token };
  } catch (e) {
    // Read-only filesystem, no HOME, a locked-down container. Falling back to a per-run token keeps
    // the bridge USABLE instead of failing to start over a convenience feature —
    // the caller reports why so it isn't a silent downgrade.
    return { token, source: "ephemeral", path: null, created: false, persistError: e };
  }
}

/** What committing a token on its first use did (commit). */
export interface CommittedToken {
  /** the token as every later use should see it: a minted one now the saved file's, or kept ephemeral with why */
  resolved: ResolvedToken;
  /** this commit minted it (saved or not) — the one time the token itself is printed */
  minted: boolean;
  /** the mint could not be saved: it changes every run */
  saveFailed: boolean;
  /** what to tell the user, one line each */
  notice: string[];
}

// THE first use of a resolved token: save it when nothing has (resolve() with persist:false leaves a minted token
// "ephemeral"), and say which token is in play.
//
// The token itself is printed ONCE — on the commit that mints it — and never again. It is stable from here on, the
// plugin has it saved in clientStorage, and reprinting a live secret into terminal scrollback on every single run is
// exactly the habit this store exists to end. `--show-token` reveals it on demand; `--token-status` answers "which one
// is in play" without disclosing it. Committing again what a commit returned saves and prints nothing new.
// It expects an UNSAVED resolution (resolve() with persist:false, as settings.ts does) or its own output: a token resolve()
// minted with persist:true and failed to save carries persistError already, and is taken as reported — its paste line
// is resolve()'s caller's to print.
// A token saved by another process in the meantime is taken instead of the minted one, never written over.
export function commit(t: ResolvedToken, file: string = tokenPath()): CommittedToken {
  const fp = fingerprint(t.token);
  if (t.source === "ephemeral" && t.persistError === undefined) {
    const paste = "auth token (paste into the plugin's \"Bridge token\" field): " + t.token;
    try {
      const saved = writeFirst(t.token, file);
      if (saved !== t.token) return commit({ token: saved, source: "file", path: file, created: false }, file);
      return {
        resolved: { ...t, source: "file", path: file, created: true }, minted: true, saveFailed: false,
        notice: [paste, `saved to ${file} — you won't be asked to paste it again.`, "see it later with `dtwin --show-token`; replace it with `dtwin --rotate-token`."],
      };
    } catch (e) {
      // Couldn't persist (read-only FS, no HOME, locked-down container). Still works — but say so, because the user
      // WILL have to paste again next run and deserves to know why.
      return {
        resolved: { ...t, persistError: e }, minted: true, saveFailed: true,
        notice: [paste, `could not save it (${errMsg(e)}) — it changes every run. Set FIGMA_BRIDGE_TOKEN to a stable value instead.`],
      };
    }
  }
  const done = (...notice: string[]): CommittedToken => ({ resolved: t, minted: false, saveFailed: false, notice });
  if (t.source === "token-file") return done(`auth: token read from ${t.path} (${fp}).`);
  if (t.source === "env") return done(`auth: using FIGMA_BRIDGE_TOKEN from the environment (${fp}).`);
  if (t.source === "ephemeral") return done(`auth: using this run's unsaved token (${fp}).`);
  const notice = [`auth: using the saved token from ${t.path} (${fp}).`];
  if (t.path !== null && loosePerms(t.path)) notice.push(`warning: ${t.path} is readable by other users — chmod 600 it.`);
  return done(...notice);
}

// What --token-status prints: everything about the token except the token.
//
// `active` is the token a bridge here would use (settings.ts tokenSetting), so this and a bridge can never name
// different sources: a token file first, then FIGMA_BRIDGE_TOKEN, then the saved token. A token file that is set but
// cannot be read is what a bridge fails on (it never falls through to the next source), and is reported as that.
export function status(active: TokenSetting): TokenStatus {
  const file = tokenPath();
  const stored = readFrom(file);
  const envTok = (process.env.FIGMA_BRIDGE_TOKEN || "").trim();
  const used = active.ok ? active.resolved : null;
  const at = sourceOf(active);
  return {
    path: file,
    stored: !!stored,
    envSet: !!envTok,
    tokenFile: at.tokenFile,
    tokenFileSetting: at.tokenFileSetting,
    // Which source actually wins right now — the point of the whole command is that "there is a file"
    // and "the file is what the bridge uses" are different questions when another source is also set.
    activeSource: at.source,
    // No fingerprint for an ephemeral token. It is resolved without persisting, so the
    // "ephemeral" branch mints a THROWAWAY that nothing will ever use and that differs on every
    // call — printing its fingerprint invites the user to compare it against the plugin's, which is
    // exactly the wrong thing to do. A fingerprint is only meaningful for a token that persists.
    fingerprint: used && used.source !== "ephemeral" ? fingerprint(used.token) : null,
    loosePerms: stored ? loosePerms(file) : false,
    // A stored token that is being SHADOWED by a DIFFERENT token from the env var or a token file is the
    // confusing case worth naming — a project that always exports FIGMA_BRIDGE_TOKEN set to the SAME value as
    // the saved file has nothing to fix, and warning on every run just trains the user to ignore the note.
    shadowed: !!stored && !!used && (used.source === "env" || used.source === "token-file") && stored !== used.token,
    ...(at.problem !== undefined ? { problem: at.problem } : {}),
    next: active.next ?? null,
  };
}

/** The source a resolution landed on, without its token. A token file that could not be read is still the source. */
export function sourceOf(t: TokenSetting): NextToken {
  if (t.ok) {
    const viaFile = t.resolved.source === "token-file";
    return { source: t.resolved.source, tokenFile: viaFile ? t.resolved.path : null, tokenFileSetting: viaFile ? t.resolved.setting ?? "--token-file" : null };
  }
  const failed = t.error instanceof TokenFileError ? t.error : null;
  return { source: failed ? "token-file" : "ephemeral", tokenFile: failed ? failed.file : null, tokenFileSetting: failed ? failed.setting : null, problem: errMsg(t.error) };
}

/** The step that takes the setting in use away, and the source a bridge uses then: "unset FIGMA_BRIDGE_TOKEN_FILE to
 *  use FIGMA_BRIDGE_TOKEN". What comes next is `st.next`, which the settings resolved (settings.ts tokenSetting), so
 *  this never names a source a bridge would not pick. null when no setting is in use. */
export function fallbackStep(st: TokenStatus): string | null {
  const n = st.next;
  if (!n) return null;
  const step = st.tokenFileSetting === "--token-file" ? "drop --token-file" : st.tokenFile !== null ? "unset FIGMA_BRIDGE_TOKEN_FILE" : "unset FIGMA_BRIDGE_TOKEN";
  const nextFile = `the token file ${n.tokenFile} (${n.tokenFileSetting})`;
  if (n.problem !== undefined) return `${step} and fix ${nextFile}, which comes next and is missing, not readable, or empty too`;
  return step + (n.source === "token-file" ? ` to use ${nextFile}`
    : n.source === "env" ? " to use FIGMA_BRIDGE_TOKEN"
    : n.source === "file" ? " to use the saved token"
    : " to start with a new token (none is saved)");
}

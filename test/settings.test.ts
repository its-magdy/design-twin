// What a bridge process is configured with (bridge/src/settings.ts), read once at its entry: the port, the effective
// token and its source, the payload cap and the idle window — as values, never an exit. And server-core, which used
// to resolve the token and read the port at load, can now be loaded under any environment.
//   bun test/settings.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { check, report } from "./assert.ts";
import { bunSync, dtwinSync } from "./children.ts";
import {
  commitToken, daemonAddressOf, daemonPlaceNote, daemonTokenOf, hostTmpdir, humanMs, idleMsFromEnv, readSettings, refreshToken, SavedTokenError, tokenOverridden, tokenRevoked, tokenSetting,
} from "../bridge/src/settings.ts";
import { commit, fingerprint, writeFirst } from "../bridge/src/token-store.ts";
import type { TokenStatus } from "../bridge/src/token-store.ts";
import { pipeName } from "../bridge/src/daemon-auth.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-settings-"));
// token-store reads FIGMA_BRIDGE_TOKEN and the saved file's place from process.env: an empty config dir, no env token.
process.env.DESIGNTWIN_CONFIG_DIR = dir;
delete process.env.FIGMA_BRIDGE_TOKEN;
delete process.env.FIGMA_BRIDGE_TOKEN_FILE;

console.log("\nport:");
{
  const bad = readSettings({ env: { FIGMA_BRIDGE_PORT: "9999" } });
  check("a port no plugin can reach is a problem to report, not an exit", !bad.ok && bad.problem.includes("9999"));
  const r = readSettings({ env: { FIGMA_BRIDGE_PORT: " 8788" } });
  check("one of the three is taken as parsed", r.ok && r.settings.port === 8788);
  const d = readSettings({ env: {} });
  check("unset is the first", d.ok && d.settings.port === 8787);
}

console.log("\ntoken:");
{
  const minted = tokenSetting({ env: {} });
  check("nothing saved → a token that would be minted, reported as ephemeral; nothing written (no persist)",
    minted.ok && minted.resolved.source === "ephemeral" && !fs.existsSync(path.join(dir, "bridge-token")));
  check("…which keys no daemon (nobody can have started one under it)", daemonTokenOf(minted) === null);

  const envFile = path.join(dir, "env-token");
  const flagFile = path.join(dir, "flag-token");
  fs.writeFileSync(envFile, "from-env-file\n");
  fs.writeFileSync(flagFile, "from-flag\n");
  const viaEnv = tokenSetting({ env: { FIGMA_BRIDGE_TOKEN_FILE: envFile } });
  check("FIGMA_BRIDGE_TOKEN_FILE is read", viaEnv.ok && viaEnv.resolved.token === "from-env-file" && viaEnv.resolved.source === "token-file");
  const viaFlag = tokenSetting({ env: { FIGMA_BRIDGE_TOKEN_FILE: envFile }, tokenFile: flagFile });
  check("--token-file wins over FIGMA_BRIDGE_TOKEN_FILE", viaFlag.ok && viaFlag.resolved.token === "from-flag");
  check("a token file overrides the saved one; so does FIGMA_BRIDGE_TOKEN", tokenOverridden(viaFlag));

  const missing = tokenSetting({ tokenFile: path.join(dir, "nope") });
  check("an unreadable --token-file is kept as a failure, not thrown", !missing.ok && String(missing.error).includes("not readable"));
  check("…keys no daemon, and counts as overridden", daemonTokenOf(missing) === null && tokenOverridden(missing));
  const s = readSettings({ env: {}, tokenFile: path.join(dir, "nope") });
  check("…and readSettings still answers (commands that never open a bridge run on)", s.ok && !s.settings.token.ok);

  process.env.FIGMA_BRIDGE_TOKEN = "env-tok";
  const env = readSettings({ env: { FIGMA_BRIDGE_PORT: "8789" } });
  check("FIGMA_BRIDGE_TOKEN is the effective token; the daemon is looked up at this port, keyed on it",
    env.ok && env.settings.token.ok && env.settings.token.resolved.source === "env" &&
    ((a) => a.ok && a.port === 8789 && a.sock === pipeName("env-tok", 8789))(daemonAddressOf(env.settings, undefined, { platform: "win32", uid: undefined, tmpdir: dir })));
  delete process.env.FIGMA_BRIDGE_TOKEN;
}

console.log("\ncommitting the token on first use:");
{
  const saved = path.join(dir, "bridge-token");
  const first = readSettings({ env: {} });
  if (!first.ok) throw new Error("readSettings");
  const minted = first.settings.token.ok ? first.settings.token.resolved.token : "";
  const c = commitToken(first.settings);
  check("nothing saved → the commit mints it and SAVES it, reporting minted (and not save-failed)",
    c.minted && !c.saveFailed && fs.existsSync(saved) && fs.readFileSync(saved, "utf8").trim() === minted && minted.length === 48);
  check("…the committed settings carry it as the saved file's, so it keys the daemon from here on",
    c.settings.token.ok && c.settings.token.resolved.source === "file" && c.settings.token.resolved.path === saved && daemonTokenOf(c.settings.token) === minted);
  check("…and the notice prints it once, to paste into the plugin, and says it was saved",
    c.notice.filter((l) => l.includes(minted)).length === 1 && c.notice.some((l) => /saved to .*won't be asked to paste it again/.test(l)));
  const again = commitToken(c.settings);
  check("committing what a commit returned saves nothing new and never reprints the secret",
    !again.minted && !again.saveFailed && fs.readFileSync(saved, "utf8").trim() === minted && !again.notice.some((l) => l.includes(minted)));
  const next = readSettings({ env: {} });
  const second = next.ok ? commitToken(next.settings) : null;
  check("a SECOND run reuses the saved token instead of minting, and names it by fingerprint, not the secret",
    second !== null && !second.minted && second.settings.token.ok && second.settings.token.resolved.token === minted &&
    !second.notice.some((l) => l.includes(minted)) && second.notice.some((l) => l.includes(String(fingerprint(minted)))));
  fs.chmodSync(saved, 0o644);
  const loose = next.ok ? commitToken(next.settings) : null;
  check("a saved token readable by other users gets the chmod warning",
    process.platform === "win32" || (loose !== null && loose.notice.some((l) => /readable by other users — chmod 600/.test(l))));
  fs.rmSync(saved);

  // Another process saved one between this run's resolution and its commit.
  fs.writeFileSync(saved, "theirs\n");
  const late = commit({ token: "mine", source: "ephemeral", path: null, created: false });
  check("a token saved by another process first → the commit takes it, writes nothing over it and prints no secret",
    !late.minted && !late.saveFailed && late.resolved.token === "theirs" && late.resolved.source === "file" &&
    fs.readFileSync(saved, "utf8") === "theirs\n" && !late.notice.some((l) => /mine|theirs/.test(l)));
  fs.writeFileSync(saved, "");
  check("an empty file is no token: the first save fills it, owner-only, and leaves no temporary file",
    writeFirst("mine") === "mine" && fs.readFileSync(saved, "utf8") === "mine\n" &&
    (process.platform === "win32" || (fs.statSync(saved).mode & 0o777) === 0o600) && !fs.readdirSync(dir).some((f) => f.includes(".tmp-")));
  fs.rmSync(saved);

  // An unwritable config dir (no HOME, a read-only FS): the place a directory should be is a file.
  const blocker = path.join(dir, "blocker");
  fs.writeFileSync(blocker, "");
  process.env.DESIGNTWIN_CONFIG_DIR = path.join(blocker, "config");
  const ro = readSettings({ env: {} });
  const failed = ro.ok ? commitToken(ro.settings) : null;
  check("an unwritable config dir: the minted token is still used — save-failed, kept ephemeral, keying no daemon",
    failed !== null && failed.minted && failed.saveFailed && failed.settings.token.ok &&
    failed.settings.token.resolved.source === "ephemeral" && daemonTokenOf(failed.settings.token) === null);
  const failedTok = failed?.settings.token.ok ? failed.settings.token.resolved.token : "?";
  check("…printed once to paste, with why it could not be saved and the stable alternative",
    failed !== null && failed.notice.filter((l) => l.includes(failedTok)).length === 1 &&
    failed.notice.some((l) => /could not save it \(.+\) — it changes every run\. Set FIGMA_BRIDGE_TOKEN/.test(l)));
  const retried = failed ? commitToken(failed.settings) : null;
  check("…and committing it again neither retries the save nor reprints it",
    retried !== null && !retried.minted && !retried.saveFailed && !retried.notice.some((l) => l.includes(failedTok)));
  process.env.DESIGNTWIN_CONFIG_DIR = dir;

  process.env.FIGMA_BRIDGE_TOKEN = "env-tok";
  const env = readSettings({ env: {} });
  const viaEnv = env.ok ? commitToken(env.settings) : null;
  check("FIGMA_BRIDGE_TOKEN: nothing saved, the notice names the variable and its fingerprint",
    viaEnv !== null && !viaEnv.minted && !fs.existsSync(saved) && viaEnv.notice.length === 1 &&
    viaEnv.notice[0] === `auth: using FIGMA_BRIDGE_TOKEN from the environment (${fingerprint("env-tok")}).`);
  delete process.env.FIGMA_BRIDGE_TOKEN;

  const bad = readSettings({ env: {}, tokenFile: path.join(dir, "nope") });
  const badCommit = bad.ok ? commitToken(bad.settings) : null;
  check("a resolution that failed commits nothing: no file, no notice, the failure kept for the bridge to report",
    badCommit !== null && !badCommit.minted && badCommit.notice.length === 0 && !badCommit.settings.token.ok && !fs.existsSync(saved));
}

console.log("\nthe saved token read again:");
{
  const file = path.join(dir, "bridge-token");
  const read = () => { const r = readSettings({ env: {} }); if (!r.ok) throw new Error("readSettings"); return r.settings; };
  const token = (s: ReturnType<typeof read>) => (s.token.ok ? s.token.resolved.token : null);
  const none = read();
  check("nothing saved, still nothing → the same settings, and nothing written", refreshToken(none) === none && !fs.existsSync(file));
  fs.writeFileSync(file, "one\n");
  check("nothing saved then, a token since → that token, as the saved file's", token(refreshToken(none)) === "one" && daemonTokenOf(refreshToken(none).token) === "one");
  const one = read();
  check("unchanged → the same settings object, not revoked", refreshToken(one) === one && !tokenRevoked(one));
  fs.writeFileSync(file, "two\n");
  check("rotated → the new token; the old one is revoked", token(refreshToken(one)) === "two" && tokenRevoked(one));
  fs.rmSync(file);
  const gone = refreshToken(one);
  check("deleted → a failure (no token, no daemon key), revoked, and nothing minted",
    !gone.token.ok && gone.token.error instanceof SavedTokenError && gone.token.error.reason === "deleted" && daemonTokenOf(gone.token) === null && tokenRevoked(one) && !fs.existsSync(file));
  check("…still deleted → the same settings", refreshToken(gone) === gone);
  fs.mkdirSync(file); // there, but not readable as a file
  const unread = refreshToken(one);
  check("there but unreadable → a failure too (a bind is refused), but no proof of a rotation: a live bridge is kept",
    !unread.token.ok && unread.token.error instanceof SavedTokenError && unread.token.error.reason === "unreadable" && !tokenRevoked(one));
  fs.rmdirSync(file);
  fs.writeFileSync(file, "three\n");
  check("saved again after a deletion → that token", token(refreshToken(gone)) === "three");
  const other = path.join(dir, "other-token");
  fs.writeFileSync(other, "mine\n");
  const viaFile = readSettings({ env: {}, tokenFile: other });
  process.env.FIGMA_BRIDGE_TOKEN = "env-tok";
  const viaEnv = readSettings({ env: {} });
  delete process.env.FIGMA_BRIDGE_TOKEN;
  const bad = readSettings({ env: {}, tokenFile: path.join(dir, "nope") });
  check("FIGMA_BRIDGE_TOKEN, a token file and one that failed to resolve stay as given",
    [viaFile, viaEnv, bad].every((r) => r.ok && refreshToken(r.settings) === r.settings && !tokenRevoked(r.settings)));
  fs.rmSync(file);
}

// `dtwin token status` against `dtwin --show-token`, which prints the token a bridge here uses: the two must name
// the same token in every mix of the three sources (#560: status did not read FIGMA_BRIDGE_TOKEN_FILE).
console.log("\ntoken status names the token a bridge uses:");
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dt-token-status-"));
  const other = path.join(home, "other-token");
  fs.writeFileSync(other, "from-the-token-file\n");
  fs.writeFileSync(path.join(home, "empty-token"), "\n");
  const second = path.join(home, "second-token");
  fs.writeFileSync(second, "from-the-second-file\n");
  const cli = (argv: string[], set: Record<string, string>) => {
    // TMPDIR too: --show-token looks for a daemon's socket, and it must not be the developer's own.
    const env: NodeJS.ProcessEnv = { ...process.env, DESIGNTWIN_CONFIG_DIR: home, TMPDIR: home, TEMP: home, TMP: home };
    for (const k of ["XDG_RUNTIME_DIR", "FIGMA_BRIDGE_TOKEN", "FIGMA_BRIDGE_TOKEN_FILE", "DTWIN_PORT"]) delete env[k];
    return dtwinSync(argv, { env: { ...env, ...set }, timeoutMs: 30_000 });
  };
  /** A check that prints what status said when it fails. */
  const told = (name: string, said: string, cond: boolean): void => { if (!check(name, cond)) console.log("      " + said); };
  // `flag`: the path given as --token-file, to status and to --show-token alike. It wins over FIGMA_BRIDGE_TOKEN_FILE.
  const cases: Array<{ name: string; saved: boolean; set: Record<string, string>; flag?: string; source: string | null; shadowed: boolean }> = [
    { name: "a token file beside a saved token", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: other }, source: "token-file", shadowed: true },
    { name: "a token file beside FIGMA_BRIDGE_TOKEN and a saved token", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: other, FIGMA_BRIDGE_TOKEN: "from-the-variable" }, source: "token-file", shadowed: true },
    { name: "a token file with nothing saved", saved: false, set: { FIGMA_BRIDGE_TOKEN_FILE: other }, source: "token-file", shadowed: false },
    { name: "FIGMA_BRIDGE_TOKEN beside a saved token", saved: true, set: { FIGMA_BRIDGE_TOKEN: "from-the-variable" }, source: "env", shadowed: true },
    { name: "only a saved token", saved: true, set: {}, source: "file", shadowed: false },
    { name: "FIGMA_BRIDGE_TOKEN_FILE set to nothing", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: "" }, source: "file", shadowed: false },
    { name: "a token file that is missing", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: path.join(home, "nope") }, source: null, shadowed: false },
    { name: "a token file that is empty", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: path.join(home, "empty-token"), FIGMA_BRIDGE_TOKEN: "from-the-variable" }, source: null, shadowed: false },
    { name: "a token file that is a folder", saved: false, set: { FIGMA_BRIDGE_TOKEN_FILE: home }, source: null, shadowed: false },
    { name: "--token-file beside a saved token", saved: true, set: {}, flag: other, source: "token-file", shadowed: true },
    { name: "--token-file beside another FIGMA_BRIDGE_TOKEN_FILE and FIGMA_BRIDGE_TOKEN", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: second, FIGMA_BRIDGE_TOKEN: "from-the-variable" }, flag: other, source: "token-file", shadowed: true },
    { name: "--token-file with nothing saved", saved: false, set: {}, flag: other, source: "token-file", shadowed: false },
    { name: "--token-file that is missing, beside a good FIGMA_BRIDGE_TOKEN_FILE", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: second }, flag: path.join(home, "nope"), source: null, shadowed: false },
    { name: "--token-file beside FIGMA_BRIDGE_TOKEN and a saved token", saved: true, set: { FIGMA_BRIDGE_TOKEN: "from-the-variable" }, flag: other, source: "token-file", shadowed: true },
    { name: "--token-file beside a FIGMA_BRIDGE_TOKEN_FILE that is missing", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: path.join(home, "nope"), FIGMA_BRIDGE_TOKEN: "from-the-variable" }, flag: other, source: "token-file", shadowed: true },
    { name: "--token-file and FIGMA_BRIDGE_TOKEN_FILE both missing", saved: true, set: { FIGMA_BRIDGE_TOKEN_FILE: path.join(home, "nope") }, flag: path.join(home, "nope-too"), source: null, shadowed: false },
    { name: "a token file that is missing, beside FIGMA_BRIDGE_TOKEN with nothing saved", saved: false, set: { FIGMA_BRIDGE_TOKEN_FILE: path.join(home, "nope"), FIGMA_BRIDGE_TOKEN: "from-the-variable" }, source: null, shadowed: false },
  ];
  for (const c of cases) {
    const savedFile = path.join(home, "bridge-token");
    if (c.saved) fs.writeFileSync(savedFile, "the-saved-token\n", { mode: 0o600 });
    else fs.rmSync(savedFile, { force: true });
    const given = c.flag !== undefined ? ["--token-file", c.flag] : [];
    // The setting that names the token file, which every line about it must name, and the path it names.
    const setting = c.flag !== undefined ? "--token-file" : "FIGMA_BRIDGE_TOKEN_FILE", named = c.flag ?? c.set.FIGMA_BRIDGE_TOKEN_FILE;
    const shown = cli(["--show-token", ...given], c.set);
    const st = cli(["token", "status", ...given], c.set);
    let json: TokenStatus | null = null;
    try { json = JSON.parse(st.stdout) as TokenStatus; } catch { /* reported below */ }
    const said = `${JSON.stringify(json)} ${st.stderr.trim()}`;
    if (c.source !== null) {
      told(`${c.name}: the fingerprint is the one of the token a bridge uses, from ${c.source}`, said,
        shown.status === 0 && st.status === 0 && json !== null && json.fingerprint === fingerprint(shown.stdout.trim()) && json.activeSource === c.source
        && json.shadowed === c.shadowed && json.problem === undefined && json.tokenFile === (c.source === "token-file" ? other : null)
        && json.tokenFileSetting === (c.source === "token-file" ? setting : null));
      check(`…and the line beside it names that source${c.shadowed ? ", and what wins over the saved token" : ""}`,
        (c.source === "token-file" ? st.stderr.includes(`in use: the token file ${other} (${setting})`) : !/token file/.test(st.stderr))
        && /WINS over the saved token/.test(st.stderr) === c.shadowed
        && (!c.shadowed || st.stderr.includes(c.source !== "token-file" ? "note: FIGMA_BRIDGE_TOKEN is set" : c.flag !== undefined ? "note: --token-file is given" : "note: FIGMA_BRIDGE_TOKEN_FILE is set")));
    } else {
      // A bridge fails on it and never falls back to the next source: status says so, still exits 0, and names no token.
      told(`${c.name}: a bridge cannot start, and status says that instead of naming the next source`, said,
        shown.status === 1 && st.status === 0 && json !== null
        && json.activeSource === "token-file" && json.fingerprint === null && json.shadowed === false && json.tokenFile === named
        && /not readable, or empty/.test(json.problem ?? "") && /in use: none — the token file .* so no bridge can start/.test(st.stderr) && !/in use: (the saved|FIGMA_BRIDGE_TOKEN from)/.test(st.stderr));
      // The error a bridge gives and status's `problem` are one text: it names the setting that gave the path, not the other one.
      const other2 = setting === "--token-file" ? "FIGMA_BRIDGE_TOKEN_FILE" : "--token-file";
      told(`…and both name ${setting}, which set the path, and not ${other2}`, `${said} | ${shown.stderr.trim()}`,
        json !== null && json.tokenFileSetting === setting && (json.problem ?? "").startsWith(setting) && !(json.problem ?? "").includes(other2)
        && shown.stderr.trim().startsWith("[dtwin] error: " + json.problem) && st.stderr.includes(`(${setting}) is missing`)
        // Up to the step: the step names the other setting when that one comes next.
        && !(st.stderr.split(" Fix the file, or ")[0] ?? "").includes(other2));
    }
    // The step status gives is followed: the setting it names is taken away, and --show-token must then print the token
    // of the source status said comes next (it named the saved token whatever else was set).
    const advice = /(drop --token-file|unset FIGMA_BRIDGE_TOKEN_FILE|unset FIGMA_BRIDGE_TOKEN)\b(?: to use (the saved token|FIGMA_BRIDGE_TOKEN|the token file (\S+) \((\S+)\))| to (start with a new token) \(none is saved\)| and fix the token file (\S+) \((\S+)\), which comes next and is missing)/i.exec(st.stderr);
    if (c.shadowed || c.source === null) told(`…and it gives a step, with the source that comes next`, said, advice !== null && json?.next != null);
    else check("…and no step where no setting is in use to take away", advice === null && json !== null && (json.next === null) === (c.source === "file"));
    if (advice) {
      const stepSaid = advice[1] ?? "";
      const dropsFlag = /^drop /i.test(stepSaid);
      const setAfter = { ...c.set };
      if (!dropsFlag) delete setAfter[stepSaid.slice("unset ".length)];
      const givenAfter = dropsFlag ? [] : given;
      const after = cli(["--show-token", ...givenAfter], setAfter);
      const stAfter = cli(["token", "status", ...givenAfter], setAfter);
      let jsonAfter: TokenStatus | null = null;
      try { jsonAfter = JSON.parse(stAfter.stdout) as TokenStatus; } catch { /* reported below */ }
      const got = after.stdout.trim();
      const kept = advice[2] === "the saved token" ? got === "the-saved-token"
        : advice[2] === "FIGMA_BRIDGE_TOKEN" ? got === "from-the-variable"
        : advice[3] !== undefined ? got === fs.readFileSync(advice[3], "utf8").trim() && advice[4] === (givenAfter.length ? "--token-file" : "FIGMA_BRIDGE_TOKEN_FILE")
        : advice[5] !== undefined ? after.status === 0 && /nothing is saved yet/.test(after.stderr)
        : after.status === 1 && after.stderr.includes(`${advice[7]}=${advice[6]}: not readable, or empty`);
      told(`…and after "${advice[0]}", --show-token gives what the step said`, `${said} | then: ${after.status} ${after.stderr.trim()} ${JSON.stringify(jsonAfter)}`,
        kept && json?.next != null && jsonAfter !== null && json.next.source === jsonAfter.activeSource && json.next.tokenFile === jsonAfter.tokenFile
        && json.next.tokenFileSetting === jsonAfter.tokenFileSetting && json.next.problem === jsonAfter.problem);
    }
    // Two files, two names: the saved token's file is never called a "token file", which is what the setting points at.
    const lines = st.stderr.split("\n");
    told("…and the saved token's file is named as that, on a line apart from any token file", said,
      lines.some((l) => l.startsWith("[dtwin] saved token: " + savedFile)) && lines.every((l) => !/token file/.test(l) || (!l.includes(savedFile) && [named, json?.next?.tokenFile].some((f) => typeof f === "string" && l.includes(f)))));
    check("…and the tokens themselves are never printed by status", !/the-saved-token|from-the-token-file|from-the-second-file|from-the-variable/.test(st.stdout + st.stderr));
  }
  fs.rmSync(home, { recursive: true, force: true });
}

console.log("\nlimits:");
{
  check("idleMsFromEnv: default 120 min, 0 and an unparsable value disable it, 0.5 → 30 s",
    idleMsFromEnv({}) === 7200000 && idleMsFromEnv({ FIGMA_DAEMON_IDLE_MIN: "0" }) === 0 &&
    idleMsFromEnv({ FIGMA_DAEMON_IDLE_MIN: "soon" }) === 0 && idleMsFromEnv({ FIGMA_DAEMON_IDLE_MIN: "0.5" }) === 30000);
  check("humanMs: 2 h → \"120 min\", 1.2 s → \"1s\"", humanMs(7200000) === "120 min" && humanMs(1200) === "1s");
  const r = readSettings({ env: { FIGMA_DAEMON_IDLE_MIN: "soon", FIGMA_BRIDGE_MAX_PAYLOAD_MB: "64", DT_TEST_EPHEMERAL_PORT: "1" } });
  check("readSettings carries the idle window (and its raw value), the payload cap and the test seam",
    r.ok && r.settings.idleMs === 0 && r.settings.idleRaw === "soon" && r.settings.maxPayload.mb === 64 && r.settings.ephemeralPort);
  const x = readSettings({ env: { XDG_RUNTIME_DIR: "/run/user/1000" } });
  check("readSettings carries XDG_RUNTIME_DIR, the one place the daemon's socket directory is read from the environment",
    x.ok && x.settings.runtimeDir === "/run/user/1000");
}

console.log("\nwhere the daemon is looked for:");
{
  const own = () => "/var/folders/ab/cd/T/";
  const none = () => "";
  check("macOS without TMPDIR: the user's own temp directory, as the system names it", hostTmpdir({}, "darwin", own) === own() && hostTmpdir({ TMPDIR: "" }, "darwin", own) === own());
  check("…with TMPDIR (or TMP / TEMP) set, or no answer from the system: os.tmpdir()",
    [{ TMPDIR: "/x" }, { TMP: "/x" }, { TEMP: "/x" }].every((e) => hostTmpdir(e, "darwin", own) === os.tmpdir()) && hostTmpdir({}, "darwin", none) === os.tmpdir());
  check("elsewhere: os.tmpdir(), and the system is not asked", hostTmpdir({}, "linux", () => { throw new Error("asked"); }) === os.tmpdir());

  const r = readSettings({ env: {} });
  if (!r.ok) throw new Error(r.problem);
  const uid = process.getuid?.() ?? 1000;
  const linux = { platform: "linux" as const, uid, tmpdir: dir };
  const note = daemonPlaceNote(r.settings, 8788, {}, linux) ?? "";
  check("daemonPlaceNote names the socket it looked at, the two variables that move it, and which are not set here",
    note.includes(path.join(dir, `designtwin-${uid}`, "designtwin-8788.sock")) && /different TMPDIR or XDG_RUNTIME_DIR listens somewhere else/.test(note) && /\(TMPDIR and XDG_RUNTIME_DIR are not set here\)/.test(note));
  check("…only TMPDIR on macOS, and neither when both are set",
    /\(TMPDIR is not set here\)/.test(daemonPlaceNote(r.settings, 8788, {}, { ...linux, platform: "darwin", tmpdir: "/tmp/x" }) ?? "") &&
    !/not set here/.test(daemonPlaceNote({ ...r.settings, runtimeDir: "/run/user/1" }, 8788, { TMPDIR: dir }, linux) ?? "not set here"));
  if (process.getuid) {
    const open = path.join(dir, `designtwin-${uid}`);
    fs.mkdirSync(open);
    fs.chmodSync(open, 0o777);
    check("…a socket folder open to others is named as the reason instead, and left alone",
      /No running daemon could be looked up: refusing to use .*its mode is 0777/.test(daemonPlaceNote(r.settings, 8788, {}, linux) ?? "") && (fs.statSync(open).mode & 0o777) === 0o777);
  }
  check("…nothing for a Windows pipe", daemonPlaceNote({ ...r.settings, token: { ok: true, resolved: { token: "t", source: "env", path: null, created: false } } }, 8788, {}, { platform: "win32", uid: undefined, tmpdir: dir }) === null);
}

console.log("\nno load-time effects:");
{
  const core = pathToFileURL(path.resolve(import.meta.dirname, "../bridge/src/server-core.ts")).href;
  const env: Record<string, string | undefined> = { ...process.env, FIGMA_BRIDGE_PORT: "9999", DESIGNTWIN_CONFIG_DIR: dir };
  delete env.FIGMA_BRIDGE_TOKEN;
  const r = bunSync(["-e", `await import(${JSON.stringify(core)}); console.log("loaded");`], { env, timeoutMs: 10000 });
  check("server-core loads under a bad FIGMA_BRIDGE_PORT and with no token saved: no exit, no token minted",
    r.status === 0 && r.stdout.trim() === "loaded" && !fs.existsSync(path.join(dir, "bridge-token")));
}

fs.rmSync(dir, { recursive: true, force: true });
report();

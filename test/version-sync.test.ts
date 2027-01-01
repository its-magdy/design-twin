// One version across what a release ships (bridge/release-bump.ts): the CLI/MCP package, the Figma plugin and the
// Claude Code plugin. A tree where they differ would publish a plugin whose hello reports another version than the
// bridge beside it (staleness.ts would call a fresh install stale, or a stale one fresh). Also the versions release:bump refuses, and
// release.yml's "Create GitHub Release" step run against a stand-in gh. One temp dir, no ports, no network.
// Run with:  bun test/version-sync.test.ts
import { check, report } from "./assert.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHANGELOG, VERSION_FILES, changelogEntry, promoteUnreleased, releaseNotes, readVersion, versionProblem } from "../bridge/release-bump.ts";

console.log("one release version:");
const versions = VERSION_FILES.map((f) => ({ f, v: readVersion(f) }));
for (const { f, v } of versions) check(`${f} has a version (${String(v)})`, typeof v === "string" && /^\d+\.\d+\.\d+/.test(v));
const first = versions[0]?.v;
check(`all equal bridge/package.json's (${String(first)}): ` + versions.map(({ f, v }) => `${f}=${String(v)}`).join(", "),
  versions.every(({ v }) => v === first));

// The release's GitHub notes are its CHANGELOG.md entry (release.yml's preflight refuses a tag without one).
console.log("CHANGELOG.md:");
const log = fs.readFileSync(path.join(import.meta.dirname, "..", CHANGELOG), "utf8");
check(`has a "## [${String(first)}]" entry with notes`, changelogEntry(log, String(first)) !== null);
check(`links ${String(first)}'s compare view`, log.includes(`[${String(first)}]: https://github.com/its-magdy/design-twin/`));

console.log("promoteUnreleased:");
const base = "https://github.com/its-magdy/design-twin/compare";
const before = `# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- a fix\n\n## [1.0.0] - 2026-01-01\n\n- first\n\n[Unreleased]: ${base}/v1.0.0...HEAD\n[1.0.0]: x\n`;
const after = promoteUnreleased(before, "1.0.1", "2026-02-02");
check("moves the Unreleased notes into the new entry", changelogEntry(after, "1.0.1") === "### Fixed\n\n- a fix");
check("leaves an empty Unreleased above it", after.includes("## [Unreleased]\n\n## [1.0.1] - 2026-02-02\n") && changelogEntry(after, "Unreleased") === null);
check("keeps the older entry", changelogEntry(after, "1.0.0") === "- first");
check("updates the compare links", after.includes(`[Unreleased]: ${base}/v1.0.1...HEAD\n[1.0.1]: ${base}/v1.0.0...v1.0.1\n[1.0.0]: x`));
check("leaves a changelog that already has the entry alone", promoteUnreleased(after, "1.0.1", "2027-01-01") === after);
let threw = false;
try { promoteUnreleased(after, "1.0.2", "2026-03-03"); } catch { threw = true; }
check("refuses a release with no Unreleased notes", threw);
check("release notes join a list item's wrapped lines", releaseNotes("### Added\n\n- one\n  two\n- three") === "### Added\n\n- one two\n- three");
check("release notes keep a nested item on its own line and join its wrapped lines",
  releaseNotes("- parent:\n  - child\n    wrapped\n  - next\n- last") === "- parent:\n  - child wrapped\n  - next\n- last");

console.log("versionProblem:");
check(`the version in the tree can be published (${String(versionProblem(String(first)))})`, versionProblem(String(first)) === null);
for (const v of ["0.4.0", "10.20.30", "0.4.0-alpha.1", "0.4.0-alpha", "0.4.0-beta1", "0.4.0-rc.0", "0.4.0-1x", "0.4.0-1-2", "0.4.0-v01"]) {
  check(`accepts ${v}`, versionProblem(v) === null);
}
// npm: "Tag name must not be a valid SemVer range"
for (const v of ["0.4.0-1", "0.4.0-0", "0.4.0-1.alpha", "0.4.0-x", "0.4.0-X.1", "0.4.0-v1", "0.4.0-vx"]) {
  check(`refuses ${v}, naming the npm tag`, versionProblem(v)?.includes(`npm tag "${v.slice(6).split(".")[0] ?? ""}"`) === true);
}
for (const v of ["", "0.4", "v0.4.0", "00.4.0", "0.4.0-", "0.4.0-.1", "0.4.0-alpha..1", "0.4.0-alpha.01", "0.4.0-01", "0.4.0+1", "0.4.0\n"]) {
  check(`refuses ${JSON.stringify(v)} as no version`, versionProblem(v)?.includes("is not a version") === true);
}

const REPO = path.join(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtwin-version-sync-"));
try {
  // The command itself, in a copy holding only the files it would write first (it resolves them from its own place).
  console.log("release:bump, a refused version:");
  const copy = path.join(tmp, "copy");
  const files = [CHANGELOG, ...VERSION_FILES, "bridge/release-bump.ts"];
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(copy, f)), { recursive: true });
    fs.copyFileSync(path.join(REPO, f), path.join(copy, f));
  }
  // Notes to release, so nothing but the version can stop the run.
  fs.writeFileSync(path.join(copy, CHANGELOG), before);
  const state = (): string => files.map((f) => fs.readFileSync(path.join(copy, f), "utf8")).join("\0");
  const was = state();
  const r = Bun.spawnSync([process.execPath, path.join(copy, "bridge/release-bump.ts"), "0.4.0-1"], { cwd: copy, stdout: "pipe", stderr: "pipe" });
  check("exits 1 and says which npm tag is the problem", r.exitCode === 1 && r.stderr.toString().includes('npm tag "1"'));
  check("changes no file", state() === was);

  console.log("release.yml, the GitHub Release step:");
  type Step = { name?: string; run?: string };
  type Job = { needs?: string; permissions?: Record<string, string>; steps: Step[] };
  const wf = Bun.YAML.parse(fs.readFileSync(path.join(REPO, ".github/workflows/release.yml"), "utf8")) as { permissions: Record<string, string>; jobs: Record<string, Job> };
  const perms = Object.entries(wf.jobs).map(([name, j]) => `${name}=${JSON.stringify(j.permissions)}`).join(" ");
  check(`no job has more permissions than it needs (${perms})`, JSON.stringify(wf.permissions) === "{}" &&
    perms === 'preflight={"contents":"read"} publish-npm={"id-token":"write"} release={"contents":"write"} homebrew={}');
  check("the Homebrew job follows the release job", wf.jobs["homebrew"]?.needs === "release");
  const script = wf.jobs["release"]?.steps.find((s) => s.name === "Create GitHub Release")?.run ?? "";
  check("the step has a script", script !== "");
  if (process.platform === "win32") {
    console.log("  (the step runs on Linux; its script is not run on Windows)");
  } else {
    const bin = path.join(tmp, "bin");
    const calls = path.join(tmp, "calls");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(tmp, "step.sh"), script);
    // `gh release view` answers with $VIEW (or fails when it is empty); `gh release create` exits with $CREATE.
    fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh
echo "$*" >> "$CALLS"
case "$1 $2" in
  "release view") [ -n "$VIEW" ] || { echo "release not found" >&2; exit 1; }; echo "$VIEW" ;;
  "release create") [ "$CREATE" = 0 ] || echo "HTTP 422: Validation Failed" >&2; exit "$CREATE" ;;
  *) echo "unexpected: gh $*" >&2; exit 64 ;;
esac
`, { mode: 0o755 });
    const step = (tag: string, view: string, create: number): { code: number | null; calls: string[] } => {
      fs.writeFileSync(calls, "");
      // -e, as Actions runs a step with no `shell:`
      const p = Bun.spawnSync(["bash", "-e", path.join(tmp, "step.sh")], {
        env: { PATH: `${bin}:${process.env["PATH"] ?? ""}`, CALLS: calls, VIEW: view, CREATE: String(create), TAG: tag, GITHUB_REPOSITORY: "owner/repo", RUNNER_TEMP: tmp },
        stdout: "pipe", stderr: "pipe",
      });
      return { code: p.exitCode, calls: fs.readFileSync(calls, "utf8").trim().split("\n") };
    };
    const created = (c: string[]): string[] => c.filter((l) => l.startsWith("release create "));
    const none = step("v0.4.0", "", 0);
    check("no release yet: creates it with the notes, not as a prerelease", none.code === 0 && created(none.calls).length === 1 &&
      created(none.calls)[0] === `release create v0.4.0 --repo owner/repo --verify-tag --notes-file ${tmp}/release-notes/notes.md --generate-notes`);
    const pre = step("v0.4.0-alpha.1", "", 0);
    check("a prerelease tag: created as a prerelease", pre.code === 0 && created(pre.calls)[0]?.endsWith(" --prerelease") === true);
    const exists = step("v0.4.0", "false", 1);
    check(`the release exists: the step passes and only looks (${exists.calls.join(" | ")})`,
      exists.code === 0 && exists.calls.length === 1 && exists.calls[0]?.startsWith("release view v0.4.0 --repo owner/repo ") === true);
    check("a failed lookup is never taken for an existing release: create decides", none.calls.length === 2 && none.calls[0]?.startsWith("release view ") === true);
    const failed = step("v0.4.0", "", 1);
    check("the lookup and create both fail: the step fails", failed.code === 1 && created(failed.calls).length === 1);
    const draft = step("v0.4.0", "true", 1);
    check("only a draft exists: not taken for the release, and a failing create fails the step", draft.code === 1 && created(draft.calls).length === 1);
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

report();

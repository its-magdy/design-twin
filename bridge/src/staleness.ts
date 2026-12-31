// staleness.ts — the plugin/daemon version-staleness notes, split out of server-core.ts so the CLI's
// pure, test-driven helpers (figma-pull.ts formatClients) and doctor.ts use them without loading the bridge
// itself. This module's only load-time effect is reading bridge/package.json for
// BRIDGE_VERSION. Every caller, server-core.ts included, imports the three public names from here.
import fs from "node:fs";
import { PLUGIN_MENU } from "./hints.ts";

// The plugin reports a version so that a stale bundle in Figma (several fixes live only in
// figma-plugin/code.js — SVG normalisation, case-folded asset names) can be told apart from a fresh
// one — a plugin instance's startedAt and code.js's own mtime can land in the same minute either way.
// `BRIDGE_VERSION` is this PACKAGE's version (bridge/package.json — the CLI/MCP the user is actually
// running); `pluginStalenessNote` compares it against whatever the connected plugin
// announced in its `hello`. A simple numeric [major,minor,patch] compare, not semver ranges: this is an
// internal tool with one version number moving in one repo, not a published dependency graph.
export const BRIDGE_VERSION: string | null = (() => {
  try {
    return (JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
  } catch (e) { return null; }
})();
type Version = [number, number, number];
function parseVersion(v: unknown): Version | null {
  if (typeof v !== "string") return null;
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function versionOlder(a: Version, b: Version): boolean {
  const [aMajor, aMinor, aPatch] = a;
  const [bMajor, bMinor, bPatch] = b;
  if (aMajor !== bMajor) return aMajor < bMajor;
  if (aMinor !== bMinor) return aMinor < bMinor;
  if (aPatch !== bPatch) return aPatch < bPatch;
  return false;
}
/** What follows the number of a prerelease ("alpha.1" of 0.4.1-alpha.1), "" for a release. */
function prerelease(v: string): string {
  return /^\d+\.\d+\.\d+-([0-9A-Za-z.-]+)/.exec(v)?.[1] ?? "";
}
/** Whether `version` is newer than this package's. An unreadable one is not. */
export function newerThanBridge(version: unknown): boolean {
  const v = parseVersion(version), b = parseVersion(BRIDGE_VERSION);
  return !!v && !!b && versionOlder(b, v);
}

// `null` means "nothing to warn about" — the plugin reported a version, and it isn't older than this
// CLI/MCP. Everything else IS worth a warn, including a MISSING version: a real daemon + a real Figma plugin
// both running code from before version reporting would say nothing if the logic only compared two
// REAL version strings (`list clients --json` would print `pluginVersion: null, pluginStale: null` for
// both files) and treated "didn't report one" as "nothing to check," which is backwards: no version at
// all is the ONE case we can be certain predates this feature, so it is unconditionally worth a
// warning, not a silent pass.
export function pluginStalenessNote(pluginVersion: unknown): string | null {
  if (typeof pluginVersion !== "string" || !pluginVersion) {
    return "plugin bundle predates version reporting (or the daemon was started before this bridge was updated) — " +
      `re-run ${PLUGIN_MENU} in Figma and restart \`dtwin serve\``;
  }
  const p = parseVersion(pluginVersion), b = parseVersion(BRIDGE_VERSION);
  if (!p || !b || !versionOlder(p, b)) return null;
  return `plugin v${pluginVersion} is older than this ${BRIDGE_VERSION} bridge — reload the plugin in Figma (${PLUGIN_MENU}) to pick up recent fixes`;
}

/** What to add to a plugin's refusal of a batch's SHAPE that this package's own copy of the same check takes. Both run
 *  one module (commands.ts argsShapeError), so the two are of different ages: nearly always a plugin from before a field
 *  the batch uses, whose own words ("'gradient' cannot be written yet") read as if nothing could write it. One known to
 *  be newer than this package is not told to update. No version is named as the first that takes a field, so it serves
 *  the next field too. */
export function otherAgeNote(pluginVersion: unknown): string {
  if (newerThanBridge(pluginVersion)) {
    return `The plugin running in Figma (v${String(pluginVersion)}) is newer than this dtwin (v${BRIDGE_VERSION ?? "?"}), and the two do not agree on what a batch may hold: update dtwin (bun add -g @design-twin/dtwin), restart this server, then send the batch again.`;
  }
  return "The plugin running in Figma is older than this dtwin and does not know something this batch uses (a gradient fill is one such thing): " +
    `run \`dtwin plugin update\`, reopen the plugin in Figma (${PLUGIN_MENU}) with Plugins → Development → Hot reload plugin on, then send the batch again.`;
}

// Distinct from the above: this fires when the CLIENT ROW ITSELF has no `pluginVersion` KEY at all
// (`"pluginVersion" in row` is false), which is not the same as the key being present and `null`.
// `describe()` in server-core.ts always sets the key — to a string or explicitly to `null` — for any bridge
// running this code, so a row with the key entirely absent can only have come from an OLDER daemon's
// own older `describe()`, read back over its status socket by a NEWER `dtwin` CLI. That is a
// second, independent kind of staleness this tool can detect: not just "the Figma plugin is old" but
// "the long-running `dtwin serve` process itself predates this bridge version and needs restarting" —
// which reloading the Figma plugin alone will not fix, since the daemon in front of it is what's stale.
export function daemonRowStalenessNote(row: unknown): string | null {
  if (row && typeof row === "object" && !("pluginVersion" in row)) {
    return "the `dtwin serve` daemon in front of this connection predates plugin-version reporting — restart it (`dtwin serve --stop` then `dtwin serve`) to pick up recent fixes";
  }
  return null;
}

// A third kind: the dtwin that HOLDS the bridge (a `dtwin serve` daemon, an MCP session, a command at work) is another
// version than the one that asks. Found after an update: the daemon, or Claude Code's MCP server, started before it
// goes on running the old code, and every later command would run through that — the read, the checks and the write
// plane of the version the user just replaced — with nothing saying so. So the asking side compares (bridge-holder.ts)
// and refuses with this text; doctor shows it as its Daemon line. A holder says its version in `__ping` and `__status`
// (served-session.ts) from 0.4.0 on: one that says none is older than that, whatever this package's version is.
/** What a dtwin from before it reported its version is called. */
const BEFORE_VERSIONS = "from before 0.4.0";
/** The update commands, as the plugin window names them (figma-plugin/ui.template.html). */
const UPDATE_DTWIN = "bun add -g @design-twin/dtwin@latest, or brew upgrade dtwin";

/** The dtwin that holds the bridge. `version`: what it reported, absent from one older than 0.4.0. `own`: false when
 *  `port` is not the one this dtwin is set to, so that a plain `dtwin --stop` would not reach that holder. */
export interface BridgeHolderSeen { version: unknown; pid?: number | null | undefined; port: number; own?: boolean }

/** `h` is another version than this dtwin: what is the case and what to do, each a sentence without its full stop —
 *  or null when it is the same version (or this package's own cannot be read). `own` is this dtwin's version, given by
 *  the tests only. */
export function holderVersion(h: BridgeHolderSeen, own: string | null = BRIDGE_VERSION): { what: string; fix: string } | null {
  const mine = parseVersion(own);
  if (!mine || own === null || h.version === own) return null;
  const theirs = parseVersion(h.version);
  // With the same number, a release is newer than its prereleases, and a later prerelease than an earlier one.
  const pre = prerelease(own), theirPre = theirs ? prerelease(String(h.version)) : "";
  const newer = !!theirs && (versionOlder(mine, theirs)
    || (!versionOlder(theirs, mine) && pre !== "" && (theirPre === "" || pre.localeCompare(theirPre, "en", { numeric: true }) < 0)));
  const pid = typeof h.pid === "number" ? `, pid ${h.pid}` : "";
  const stop = h.own === false ? `FIGMA_BRIDGE_PORT=${h.port} dtwin --stop` : "dtwin --stop";
  const claude = "A Claude Code that has been open since before dtwin was updated still runs the earlier one as its MCP server, and takes the bridge again: quit and reopen it too";
  const here = `this one is v${own} and does not work through another version`;
  if (newer) {
    return {
      what: `a newer dtwin (v${String(h.version)}${pid}) is running and holds the bridge on port ${h.port}; ${here}`,
      fix: `Update this one (${UPDATE_DTWIN}). Or, to use this one, stop the other first: \`${stop}\`. ${claude}`,
    };
  }
  return {
    what: `an older dtwin (${theirs ? "v" + String(h.version) : BEFORE_VERSIONS}${pid}) is still running and holds the bridge on port ${h.port}; ${here}`,
    fix: `Stop the older one: \`${stop}\`, then run this again. ${claude}`,
  };
}

/** holderVersion as one text: why the dtwin that holds the bridge is not used by this one, and what to do. */
export function holderVersionProblem(h: BridgeHolderSeen): string | null {
  const v = holderVersion(h);
  return v && `${v.what}. ${v.fix}.`;
}

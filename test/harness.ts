// Offline validation harness for the Figma plugin's main thread (figma-plugin/src, built in memory).
// Each case builds its own fake-figma world (test/fake-figma.ts) over the representative file in
// test/harness/scene.ts — a fresh VM, so no case sees another's file or the plugin's run state — then
// drives serialize()/collect*/buildDesignSystem()/the bridge handler and asserts the emitted JSON.
// This needs NO Figma app — run it with:  bun test/harness.ts [area…]   (the areas are the files in test/harness/)
import fs from "node:fs";
import path from "node:path";
import { ok, report } from "./assert.ts";
import { committedBundleFresh } from "./fake-figma.ts";
import { runCase, type Case } from "./harness/helpers.ts";

// In run order. Every file in test/harness/ is an area and must be listed, apart from the two shared modules.
const AREAS: readonly string[] = [
  // the selection read and what serialize() emits per node
  "screen-read", "layout", "paint-effects", "text", "instances-reactions", "design-system", "motion", "read-misc",
  "assets", "fallbacks", "library-variables", "pages", "page-loads", "writes", "put-back", "put-back-random", "structure", "locks", "swaps", "forced-review", "places", "review", "review-picture", "keep-edits", "patch-font", "hand-list", "annotate", "announce", "rules", "reactions", "sources", "creates", "rich-text", "svg", "components", "repeat",
  "vectors", "manifest-warnings", "geometry", "quick-keys", "page-docs", "library", "change-feed",
  // the bridge side: the run chain, the wire guard, cancel / abandon / liveness
  "progress-cancel", "run-order", "wire-args", "args-shape", "unread", "abandon", "live", "screenshot",
  "hidden-graphics", "same-name-children", "run-context", "hidden-preservation", "metadata-warnings", "unreadable", "export-values",
];
const SHARED = ["helpers", "scene"];

// A new area file that is not listed would run nothing and fail nothing, so a mismatch stops the run (as run-suites.ts
// does for SUITES).
const onDisk = fs.readdirSync(path.join(import.meta.dirname, "harness")).filter((f) => f.endsWith(".ts")).map((f) => f.slice(0, -3));
const problems = [
  ...onDisk.filter((a) => !AREAS.includes(a) && !SHARED.includes(a)).map((a) => `test/harness/${a}.ts is not in AREAS (test/harness.ts) — add it`),
  ...AREAS.filter((a) => !onDisk.includes(a)).map((a) => `AREAS lists ${a} but test/harness/${a}.ts does not exist`),
];
const asked = process.argv.slice(2);
const unknown = asked.filter((a) => !AREAS.includes(a));
if (unknown.length > 0) problems.push(`unknown harness area: ${unknown.join(", ")} (one of: ${AREAS.join(", ")})`);
if (problems.length > 0) {
  for (const p of problems) console.error(p);
  process.exit(2);
}

// The cases run against src/, so a committed code.js that is not what src/ builds to would otherwise pass here and
// only fail CI's diff after a push.
ok("figma-plugin/code.js is what figma-plugin/src builds to (else run `bun figma-plugin/build.ts`)", committedBundleFresh);
// A case gets CASE_MS (DT_CASE_TIMEOUT_MS; the slowest takes about 4 s): one still waiting then fails by name, and the
// rest still run. At the third the run stops: when that many wait, the plugin is broken, not a case.
const CASE_MS = ((v) => (Number.isFinite(v) && v > 0 ? v : 60_000))(Number(process.env.DT_CASE_TIMEOUT_MS));
const STUCK_MAX = 3;
// The watch itself, on cases that end each way (a few ms: the first never answers, so its time always runs out).
const never: Case = { name: "never answers", run: () => new Promise<void>(() => {}) };
const ends = [await runCase(never, 20), await runCase({ name: "ends", run: async () => {} }, CASE_MS), await runCase({ name: "throws", run: async () => { throw new Error("no"); } }, CASE_MS)];
ok(`a case that never ends is stopped and named; one that ends or throws is not (${JSON.stringify(ends)})`,
  JSON.stringify(ends) === JSON.stringify([{ end: "stuck" }, { end: "done" }, { end: "threw", message: "no" }]));
let stuck = 0;
areas: for (const area of asked.length > 0 ? asked : AREAS) {
  const mod = (await import(`./harness/${area}.ts`)) as { cases: Case[] };
  for (const c of mod.cases) {
    // A case that throws fails by name and the rest still run (its world is its own, so nothing is left half-patched).
    const r = await runCase(c, CASE_MS);
    if (r.end === "threw") ok(`[${area}] ${c.name}: ran to the end (threw: ${r.message})`, false);
    if (r.end !== "stuck") continue;
    ok(`[${area}] ${c.name}: ran to the end (still waiting after ${CASE_MS / 1000} s: it waits on something that never answers; the checks it printed last show where)`, false);
    if (++stuck < STUCK_MAX) continue;
    console.error(`${STUCK_MAX} cases never ended: the run stops here, the cases after "[${area}] ${c.name}" did not run.`);
    break areas;
  }
}
report();

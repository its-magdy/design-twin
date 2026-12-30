// probe-plan-ahead.ts — runs a verify-probe script under its test clock (ProbeTestSeam.planAheadMs in
// design-to-code/verify-probe.ts): the script's own code, in a process of its own, ended the way the script ends itself.
//
//   bun test/probe-plan-ahead.ts <script> <ms> <the probe's arguments…>
//
// <script> is the built bundle (claude-plugin/scripts/verify-probe.js) or the source. The clock is handed to the script's
// cli() in code: the script run as a command has no flag and no environment variable for it, so this file (which no
// install ships) is the only way to it. Not a suite: test/verify-probe-drive-e2e.test.ts and test/verify-probe.test.ts run it.
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { cli as Cli } from "../design-to-code/verify-probe.ts";

const [script, ms, ...args] = process.argv.slice(2);
if (script === undefined || ms === undefined) {
  console.error("usage: bun test/probe-plan-ahead.ts <verify-probe script> <ms> <the probe's arguments…>");
  process.exit(2);
}
const mod = (await import(pathToFileURL(path.resolve(script)).href)) as { cli?: typeof Cli };
if (typeof mod.cli !== "function") {
  console.error(`probe-plan-ahead: ${script} exports no cli()`);
  process.exit(2);
}
mod.cli({ planAheadMs: Number(ms) }, args);

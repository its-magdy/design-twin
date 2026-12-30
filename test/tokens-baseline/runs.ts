// test/tokens-baseline/runs.ts — every file the tokens command writes for catalog/variables.json, by its place under
// golden/: the generic set and theme.css (`--web tailwind --also-generic`), and one native file per platform.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { main as tokensMain } from "../../design-to-code/tokens.ts";
import { runMainSync } from "../in-process.ts";

const NATIVE = ["swiftui", "compose", "flutter", "react-native"] as const;

/** `here` is this folder. Returns [path under golden/, text], sorted by path. */
export function baselineRuns(here: string): Array<[string, string]> {
  const catalog = path.join(here, "catalog", "variables.json");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tokens-baseline-"));
  const out: Array<[string, string]> = [];
  try {
    const runs: Array<[string, string[]]> = [["web", ["--web", "tailwind", "--also-generic"]], ...NATIVE.map((p): [string, string[]] => [p, ["--native", p]])];
    for (const [name, flags] of runs) {
      const dir = path.join(tmp, name);
      const r = runMainSync(tokensMain, [catalog, dir, ...flags], {});
      if (r.status !== 0) throw new Error(`tokens-baseline: the ${name} run exited ${r.status}: ${r.err}`);
      for (const f of fs.readdirSync(dir, { recursive: true }).map(String).sort()) {
        const file = path.join(dir, f);
        if (!fs.statSync(file).isDirectory()) out.push([`${name}/${f.split(path.sep).join("/")}`, fs.readFileSync(file, "utf8")]);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return out.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// test/tokens-baseline/update.ts — writes golden/ from catalog/variables.json with the tokens command as it is now.
//
// The goldens are what a project with ASCII names and NO style files beside its catalog gets, in every file the
// command writes. test/tokens-web-styles.test.ts compares a fresh run against them byte for byte, so a change that
// moves one byte of that output fails there. Run this ONLY when such a change is meant, and read the diff:
//   bun test/tokens-baseline/update.ts
import fs from "node:fs";
import path from "node:path";
import { baselineRuns } from "./runs.ts";

const HERE = import.meta.dirname;
const GOLDEN = path.join(HERE, "golden");
fs.rmSync(GOLDEN, { recursive: true, force: true });
for (const [rel, text] of baselineRuns(HERE)) {
  const file = path.join(GOLDEN, ...rel.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
console.log(`wrote ${GOLDEN}`);

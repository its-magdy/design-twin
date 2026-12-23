// test/measured-code.test.ts — a measurement is of the code it was taken with (#280): `--compare` of an old measured file
// after an edit is never a pass, and measuring again is what brings the screen back. The real CLI (verify-screen --compare,
// --status) and the plan's computed status, on temp projects with invented names. The probe's own part — the hashes it
// takes around a real page load — is verify-probe-e2e.test.ts's.
// Run with:  bun test/measured-code.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sha256Hex } from "../bridge/src/hash.ts";
import { fileHashes, planCodeFiles, planHash } from "../design-to-code/content-hash.ts";
import { isPlan, isVerifyReport } from "../design-to-code/doc-guards.ts";
import { codeBefore, frameCode, measuredCode } from "../design-to-code/measured-code.ts";
import { planStatus } from "../design-to-code/plan-status.ts";
import type { VerifyMeasured, VerifyReport } from "../design-to-code/types.ts";
import { buildExpectation } from "../design-to-code/verify-expect.ts";
import { main as verifyScreenMain } from "../design-to-code/verify-screen.ts";
import { readStatus, stageDirOf } from "../design-to-code/verify-run.ts";
import { check, report } from "./assert.ts";
import { cliRunner } from "./cli-runner.ts";
import { must, readFixture, screenExport } from "./fixtures.ts";

const verifyScreen = cliRunner(path.join(import.meta.dirname, "..", "design-to-code", "verify-screen.ts"), verifyScreenMain);
const S = "Garden_Plots__1_1";
const PLAN = `design/plan/${S}.json`, EXPORT = `design/export/pages/Garden/${S}.json`;
const EXP = `design/verify/${S}.expected.json`, MEAS = `design/verify/${S}.measured.json`, REP = `design/verify/${S}.report.json`;
const exportDoc = screenExport([{ type: "FRAME", id: "1:1", name: "Garden Plots", box: { w: 100, h: 100 }, children: [] }], { exportedAt: "2026-10-26T00:00:00Z", screen: "Garden Plots" });

/** A project whose plan the Stop hook passed: one screen, src/A.tsx in files[] and src/shell/Bar.tsx mapped. */
function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dt-measured-code-"));
  const put = (rel: string, v: unknown): void => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v, null, 2) + "\n");
  };
  put("package.json", { name: "plots" });
  put("src/A.tsx", "export const A = 1;\n");
  put("src/shell/Bar.tsx", "export const Bar = 1;\n");
  put(EXPORT, exportDoc);
  put(EXP, buildExpectation([{ doc: exportDoc, label: "Garden Plots" }], null));
  put(`design/verify/${S}.png`, "png");
  const setPlan = (plan: object): void => {
    const p = { nodeId: "1:1", file: EXPORT, files: ["src/A.tsx"], anchors: { "1:2": { mapModule: "src/shell/Bar" } }, verification: { mode: "rendered" }, ...plan };
    put(PLAN, p);
  };
  setPlan({});
  const plan = () => readFixture(path.join(root, PLAN), isPlan);
  const n = { measured: 0 };
  /** a new measurement: the root frame measured as designed, taken `with` this code (default: as it is on disk now) */
  const measure = (extra: Partial<VerifyMeasured> = { code: { root: "../..", files: fileHashes(planCodeFiles(plan(), root), root) } }): void => put(MEAS, {
    measuredAt: new Date(Date.UTC(2026, 9, 26, 1, n.measured++)).toISOString(), renderer: "test", viewport: "100x100", artifacts: [`design/verify/${S}.png`],
    expectationSha256: sha256Hex(fs.readFileSync(path.join(root, EXP))), nodes: [{ nodeId: "1:1", styles: { x: 0, y: 0, width: 100, height: 100 } }], components: [], interactions: [], ...extra });
  const run = (...args: string[]) => verifyScreen(args, { cwd: root });
  const compare = (...args: string[]): VerifyReport & { exit: number | null; stderr: string } => {
    const r = run("--compare", EXP, MEAS, ...args);
    if (r.status === 2) console.log(r.stderr);
    return { ...readFixture(path.join(root, REP), isVerifyReport), exit: r.status, stderr: r.stderr };
  };
  /** the plan's computed status, the Stop hook having passed the code as it is now */
  const status = () => {
    const p = plan(), ps = planStatus(root);
    const hook = { result: "pass" as const, checkedAt: "2026-10-26T02:00:00Z", blocking: [], warnings: 0, planHash: planHash(p), files: ps.codeHashes(p) };
    return ps.status({ ...p, verification: { ...p.verification, hook } }, { planFile: path.join(root, PLAN) });
  };
  const st = (phase: string, runId: string, ...args: string[]) => run("--status", S, "--phase", phase, "--run", runId, ...args);
  const openRun = (): string => /^run (\S+) /m.exec(run("--status", S, "--phase", "queued", "--new-run").stdout)?.[1] ?? "";
  return { root, put, setPlan, plan, measure, run, compare, status, st, openRun, rm: (rel: string) => fs.rmSync(path.join(root, rel)), done: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const integrity = (r: VerifyReport): string => (r.integrity ?? []).join(" | ");

console.log("the steps of #280 — measure, edit, --compare the same measured file:");
{
  const p = project();
  p.measure();
  const first = p.compare();
  check(`measured and compared: pass, exit 0, the screen is verified (got ${first.verdict} / ${p.status().status}: ${integrity(first)}${first.why?.join(" | ") ?? ""})`,
    first.exit === 0 && first.verdict === "pass" && p.status().status === "verified");
  p.put("src/A.tsx", "export const A = 2;\n");
  const edited = p.status();
  check(`the source edited: unverified, and the way back is a new measurement, not another --compare (got ${edited.reasons.join(" | ")})`,
    edited.status === "unverified" && /src\/A\.tsx — re-measure the screen, then --compare/.test(edited.reasons.join()) && !/re-run --compare/.test(edited.reasons.join()));
  const again = p.compare();
  check(`--compare again on the same measured file: incomplete, exit 1, an integrity reason naming the file, still unverified (got ${again.verdict} / ${p.status().status}: ${integrity(again)})`,
    again.exit === 1 && again.verdict === "incomplete" && again.integrity?.length === 1 && integrity(again).startsWith("the code changed since it was measured: src/A.tsx — re-measure") && p.status().status === "unverified");
  check("…and the terminal says it too, with what to do", /^unverified {2}the code changed since it was measured: src\/A\.tsx — re-measure/m.test(again.stderr) && !/^unverified/m.test(first.stderr));
  check("…the report records the code that was measured, not the code on disk", again.inputs?.code?.files["src/A.tsx"] === sha256Hex("export const A = 1;\n").slice(0, 16));
  p.measure();
  const re = p.compare();
  check(`measured again: pass, verified (got ${re.verdict} / ${p.status().status})`, re.verdict === "pass" && p.status().status === "verified");

  p.put("src/shell/Bar.tsx", "export const Bar = 2;\n");
  check("a mapped shell edited: the same", integrity(p.compare()).includes("src/shell/Bar.tsx"));
  p.put("src/shell/Bar.tsx", "export const Bar = 1;\n");
  check("the edit taken back (same content): pass again on the same measured file, verified", p.compare().verdict === "pass" && p.status().status === "verified");
  p.done();
}

console.log("files added or removed since, an older measured file, code that moved under the page:");
{
  const p = project();
  p.measure();
  p.put("src/B.tsx", "export const B = 1;\n");
  p.setPlan({ files: ["src/A.tsx", "src/B.tsx"] });
  const added = p.compare();
  check(`a file added to the plan since: incomplete, named as not recorded (got ${integrity(added)})`, added.verdict === "incomplete" && integrity(added).includes("src/B.tsx (not recorded when measured)"));
  p.measure();
  check("…measured again: pass", p.compare().verdict === "pass");
  p.rm("src/B.tsx");
  check("a listed file deleted since: incomplete, named missing", integrity(p.compare()).includes("src/B.tsx (missing)"));
  p.setPlan({});
  check("…and dropped from the plan too: still incomplete — the page was measured with it", integrity(p.compare()).includes("src/B.tsx (missing)"));

  p.measure({});
  const old = p.compare();
  check(`a measured file with no code hashes (an older probe): incomplete, says so and to re-measure, the report records no code (got ${integrity(old)})`,
    old.verdict === "incomplete" && /^the measured file does not record which code it measured .* re-measure/.test(integrity(old)) && old.inputs?.code === undefined && p.status().status === "unverified");
  p.measure({ runId: "run-old" });
  p.put(`design/verify/${S}.status.json`, { schema: "designtwin/verify-status@2", screen: S, runId: "run-old", rev: 2, phase: "done", detail: "", at: "2026-10-26T01:00:00Z", by: "verify-probe",
    measuredSha256: sha256Hex(fs.readFileSync(path.join(p.root, MEAS))), code: { root: "../..", files: frameCode(p.root, { frame: { nodeId: "1:1" } }) ?? {} } });
  check("…one an older probe wrote (it names its run): hashes in the run's status do not stand in for its own", integrity(p.compare()).includes("does not record which code it measured"));
  fs.rmSync(path.join(p.root, `design/verify/${S}.status.json`));

  const now = fileHashes(planCodeFiles(p.plan(), p.root), p.root);
  p.measure({ code: { root: "../..", files: now, changed: ["src/A.tsx"] } });
  const moved = p.compare();
  check(`code that changed while the page was measured: incomplete, whatever is on disk now (got ${integrity(moved)})`,
    moved.verdict === "incomplete" && integrity(moved).startsWith("the code changed while the screen was being measured: src/A.tsx"));
  p.measure({ mode: "static-only", reason: "no renderer" });
  const stat = p.compare();
  check(`a static-only file measured no page: never a pass, and no integrity reason about code (got ${stat.verdict}: ${integrity(stat)})`, stat.verdict === "incomplete" && stat.integrity?.length === 0 && stat.inputs?.code !== undefined);
  p.done();
}

console.log("code the plan stops naming, and plans in other places:");
{
  const p = project();
  p.measure();
  p.setPlan({ anchors: {} });
  check("a mapped module dropped from the plan, unchanged: pass, verified", p.compare().verdict === "pass" && p.status().status === "verified");
  p.put("src/shell/Bar.tsx", "export const Bar = 2;\n");
  check(`…edited after that compare: unverified without another one (got ${p.status().reasons.join()})`, p.status().status === "unverified" && /src\/shell\/Bar\.tsx/.test(p.status().reasons.join()));
  p.setPlan({ files: undefined });
  check("a plan with mapped modules and no files[]: the edit is still an integrity reason", integrity(p.compare()).includes("src/shell/Bar.tsx"));
  p.rm(PLAN);
  check("the plan gone: so it is", integrity(p.compare()).includes("src/shell/Bar.tsx"));
  p.done();
}
{
  const p = project();
  p.put("src/Panel.tsx", "export const Panel = 1;\n");
  p.put("design/plan/Panel__2_1.json", { nodeId: "2:1", files: ["src/Panel.tsx"] });
  const two = frameCode(p.root, { frame: { nodeId: "1:1" }, frames: [{ nodeId: "1:1" }, { nodeId: "2:1" }] });
  check("an expectation of two frames: the files of both frames' plans are hashed", Object.keys(two ?? {}).join() === "src/A.tsx,src/shell/Bar.tsx,src/Panel.tsx");
  const flow = buildExpectation([{ doc: exportDoc, label: "Garden Plots" }], null);
  p.put(EXP, { ...flow, frames: [{ ...flow.frame }, { nodeId: "2:1" }] });
  p.measure({ code: { root: "../..", files: two ?? {} } });
  check(`…compared unchanged: pass (got ${integrity(p.compare())})`, p.compare().verdict === "pass");
  p.put("src/Extra.tsx", "export const Extra = 1;\n");
  p.put("design/plan/Panel__2_1.json", { nodeId: "2:1", files: ["src/Panel.tsx", "src/Extra.tsx"] });
  check("…a file the second frame's plan gained since: incomplete, named", integrity(p.compare()).includes("src/Extra.tsx (not recorded when measured)"));
  p.measure({ code: { root: "../..", files: frameCode(p.root, { frame: { nodeId: "1:1" }, frames: [{ nodeId: "2:1" }] }) ?? {} } });
  check(`…measured again: pass, verified (got ${p.compare().verdict} / ${p.status().status})`, p.compare().verdict === "pass" && p.status().status === "verified");
  p.put("src/More.tsx", "export const More = 1;\n");
  p.put("design/plan/Panel__2_1.json", { nodeId: "2:1", files: ["src/Panel.tsx", "src/Extra.tsx", "src/More.tsx"] });
  check(`…and a file it gains after that compare: unverified without another one (got ${p.status().reasons.join()})`, p.status().status === "unverified" && p.status().reasons.join().includes("src/More.tsx (not recorded)"));
  p.put(EXP, { ...flow, frames: [null, { nodeId: 7 }] });
  p.measure({ code: { root: "../..", files: frameCode(p.root, { frame: { nodeId: "1:1" } }) ?? {} } });
  check("an expectation with malformed frames[] rows: read as none, no crash", p.compare().exit !== null && p.st("measuring", p.openRun()).status === 0);
  p.put(EXP, flow);
  // the workspace root holds the plan, the app the expectation: the root is where the plan's files are
  const app = path.join(p.root, "apps/garden"), appExp = path.join(app, EXP);
  p.put(path.join("apps/garden", EXP), fs.readFileSync(path.join(p.root, EXP), "utf8"));
  const from = (cwd: string, file: string, node = "1:1", named?: string): string | undefined => { const was = process.cwd(); process.chdir(cwd); try { return codeBefore(file, { frame: { nodeId: node } }, named)?.root; } finally { process.chdir(was); } };
  const same = (a: string | undefined, b: string): boolean => a !== undefined && fs.realpathSync(a) === fs.realpathSync(b);
  check("the plan in the workspace root, the expectation in an app: hashed under the root the command runs in, as --compare does", same(from(p.root, appExp), p.root));
  check("run from the app's folder on the workspace's expectation: hashed under the workspace root", same(from(app, path.join(p.root, EXP)), p.root));
  p.put("scratch/flow.json", { nodeId: "9:9", files: ["src/A.tsx"] });
  p.put("apps/garden/src/A.tsx", "export const A = 'the app\'s own';\n");
  check("…with a workspace plan named and a file of the same path in the app: still the workspace root", same(from(app, path.join(p.root, EXP), "8:8", path.join(p.root, "scratch/flow.json")), p.root));
  check("…and with the expectation in the app too, the plan's own project", same(from(app, appExp, "8:8", path.join(p.root, PLAN)), p.root));
  p.put("apps/garden/design/plan/Bed__7_7.json", { nodeId: "7:7", files: ["src/A.tsx"] });
  check("…run from the workspace root with an app's own plan named: the app, though the workspace has a file of that path", same(from(p.root, appExp, "7:7", path.join(app, "design/plan/Bed__7_7.json")), app));
  // the same capture, compared from the workspace: its src/A.tsx is another file
  const flowRun = (cwd: string, ...args: string[]) => verifyScreen(args, { cwd });
  p.put("src/A.tsx", "export const A = 'shared';\n");
  fs.copyFileSync(path.join(p.root, "src/A.tsx"), path.join(app, "src/A.tsx"));
  p.put("apps/garden/package.json", { name: "garden" });
  p.put(`apps/garden/design/plan/${S}.json`, { nodeId: "1:1", files: ["src/A.tsx"] });
  p.put(`apps/garden/design/verify/${S}.png`, "png");
  const appRun = /^run (\S+) /m.exec(flowRun(app, "--status", S, "--phase", "measuring", "--new-run").stdout)?.[1] ?? "";
  p.measure({});
  fs.renameSync(path.join(p.root, MEAS), path.join(app, MEAS));
  flowRun(app, "--status", S, "--phase", "done", "--run", appRun);
  const here = flowRun(app, "--compare", EXP, MEAS);
  check(`a capture of the app, compared in the app: pass (got ${here.status}: ${here.stderr.slice(0, 200)})`, here.status === 0);
  p.put("apps/garden/src/A.tsx", "export const A = 'edited';\n");
  const there = flowRun(p.root, "--compare", path.join("apps/garden", EXP), path.join("apps/garden", MEAS), "--plan", `apps/garden/design/plan/${S}.json`);
  check(`…compared from the workspace after the app's file was edited: refused, naming the folder (got ${there.status}: ${/^unverified.*$/m.exec(there.stderr)?.[0] ?? ""})`,
    there.status === 1 && /^unverified {2}the code was measured in another project folder \(apps\/garden,.*re-measure/m.test(there.stderr));
  p.put("scratch/flow.json", { nodeId: "9:9", files: ["src/New.tsx"] });
  p.put("apps/garden/src/New.tsx", "export const New = 1;\n");
  check("…and when none of the plan's files exists yet: never the app's copy", same(from(app, path.join(p.root, EXP), "8:8", path.join(p.root, "scratch/flow.json")), p.root));
  p.done();
}

{
  const p = project();
  const before = must(codeBefore(path.join(p.root, EXP), { frame: { nodeId: "1:1" } }), "the code before");
  check("nothing written while measuring: no file changed", measuredCode(before).changed === undefined);
  const abs = path.join(p.root, "src/A.tsx"), text = fs.readFileSync(abs, "utf8"), was = fs.statSync(abs);
  Bun.sleepSync(30); // past a coarse file clock's tick
  fs.writeFileSync(abs, "export const A = 9;\n");
  fs.writeFileSync(abs, text);
  fs.utimesSync(abs, was.atime, was.mtime);
  check("edited and put back while measuring, its modification time too: changed — the page may have shown the edit", measuredCode(before).changed?.join() === "src/A.tsx");
  p.done();
}

{
  const p = project();
  p.setPlan({ files: ["src/A.tsx", "src/Gone.tsx"] });
  p.measure();
  const gone = p.compare();
  check(`a listed file that was never on disk: incomplete, named missing, saying what to do (got ${gone.verdict} / ${p.status().status}: ${integrity(gone)})`,
    gone.verdict === "incomplete" && /src\/Gone\.tsx \(missing\).*correct its path in the plan's files\[\]/.test(integrity(gone)) && p.status().status === "unverified");
  check(`…and the status says so too (got ${p.status().reasons.join()})`, /src\/Gone\.tsx \(missing\)/.test(p.status().reasons.join()));
  // two plans of the frame, one of them named: only its code is the measurement's
  p.setPlan({});
  p.put("src/Other.tsx", "export const Other = 1;\n");
  p.put("design/plan/Second.json", { nodeId: "1:1", files: ["src/Other.tsx"] });
  check("two plans of the frame, one named when measuring: only the named one's files are hashed", Object.keys(frameCode(p.root, { frame: { nodeId: "1:1" } }, PLAN) ?? {}).join() === "src/A.tsx,src/shell/Bar.tsx");
  p.rm("design/plan/Second.json");
  p.setPlan({ files: [], anchors: {} });
  p.measure();
  const bare = p.compare();
  check(`a plan that lists no code at all: nothing ties the report to code, never verified (got ${bare.verdict} / ${p.status().status}: ${p.status().reasons.join()})`,
    p.status().status === "unverified" && /does not record which code it measured/.test(p.status().reasons.join()));
  p.done();
}

console.log("a measured file written by hand (a native stack): the run's status records the code");
{
  const p = project();
  const measuredBy = (id: string, during: () => void = () => {}): void => {
    p.st("measuring", id);
    during();
    p.measure({});
    p.st("measured", id);
  };
  const r1 = p.openRun();
  measuredBy(r1);
  const done = p.st("done", r1);
  const first = p.compare();
  check(`measuring → the file → measured → done: pass, verified, the measured code in the report (got ${first.verdict}: ${integrity(first)} ${done.stderr})`,
    done.status === 0 && first.verdict === "pass" && first.inputs?.code?.files["src/A.tsx"] !== undefined && p.status().status === "verified");
  p.put("src/A.tsx", "export const A = 2;\n");
  check("edited, compared again: incomplete", integrity(p.compare()).startsWith("the code changed since it was measured: src/A.tsx"));
  // recording the OLD file in a new run must not make it a measurement of the new code
  const r2 = p.openRun();
  p.st("measured", r2);
  check(`the same file recorded in a new run after the edit: still the old code — incomplete (got ${integrity(p.compare())})`, integrity(p.compare()).startsWith("the code changed since it was measured: src/A.tsx"));
  p.st("failed", r2);
  fs.rmSync(path.join(p.root, `design/verify/${S}.status.json`));
  const r3 = p.openRun();
  p.st("measured", r3);
  check("…nor with only the report left: what was measured is not known", integrity(p.compare()).startsWith("the measured file does not record which code it measured"));
  p.st("done", r3);

  const r4 = p.openRun();
  measuredBy(r4, () => p.put("src/A.tsx", "export const A = 3;\n"));
  check(`an edit between \`measuring\` and \`measured\`: incomplete (got ${integrity(p.compare())})`, integrity(p.compare()).startsWith("the code changed while the screen was being measured: src/A.tsx"));
  p.st("done", r4);
  const r5 = p.openRun();
  measuredBy(r5);
  p.st("done", r5);
  check("measured again in a new run: pass, verified", p.compare().verdict === "pass" && p.status().status === "verified");

  // captured, edited, and only then reported: nothing says which code the capture shows
  const late = p.openRun();
  p.measure({});
  p.put("src/A.tsx", "export const A = 4;\n");
  const lateDone = p.st("done", late);
  check(`no \`measuring\` before the capture: no hashes are made up at \`done\` — a note, and incomplete (got ${integrity(p.compare())})`,
    lateDone.status === 0 && /which code this file measured is not recorded/.test(lateDone.stderr) && integrity(p.compare()).startsWith("the measured file does not record which code it measured"));

  // an old capture brought into a run that measured nothing: from another folder, or lying there when the run began
  p.put("src/A.tsx", "export const A = 5;\n");
  p.measure({});
  p.put("old/" + S + ".measured.json", fs.readFileSync(path.join(p.root, MEAS), "utf8"));
  const good = p.openRun();
  measuredBy(good);
  p.st("done", good);
  p.compare();
  p.put("src/A.tsx", "export const A = 6;\n");
  const pub = p.openRun();
  p.st("measuring", pub);
  const published = p.st("done", pub, "--publish", "old");
  check(`an old capture published from another folder after an edit: incomplete (exit ${published.status}, got ${integrity(p.compare())})`, published.status === 0 && integrity(p.compare()).startsWith("the measured file does not record which code it measured"));
  const mid = p.openRun();
  p.st("measuring", mid, "--publish", "old");
  p.st("done", mid);
  check(`…published already at \`measuring\`: incomplete (got ${integrity(p.compare())})`, integrity(p.compare()).startsWith("the measured file does not record which code it measured"));
  const later = p.openRun();
  p.st("measuring", later);
  p.st("driving", later, "--publish", "old");
  p.st("done", later);
  check("…or at a phase after it: incomplete", integrity(p.compare()).startsWith("the measured file does not record which code it measured"));
  p.measure({});
  p.put("src/A.tsx", "export const A = 7;\n");
  const lying = p.openRun();
  p.st("measuring", lying);
  p.st("done", lying);
  check("a capture already there when the run sent `measuring`: incomplete", integrity(p.compare()).startsWith("the measured file does not record which code it measured"));
  const early = p.openRun();
  const stageOf = (run: string): string => stageDirOf(path.join(p.root, "design/verify", S), run); // (the printed path is shell-quoted)
  const earlyStage = stageOf(early);
  p.st("starting", early);
  p.measure({});
  fs.renameSync(path.join(p.root, MEAS), path.join(earlyStage, S + ".measured.json"));
  p.put("src/A.tsx", "export const A = 8;\n");
  p.st("measuring", early);
  p.st("done", early, "--publish", earlyStage);
  check("…or already in the run's own stage: incomplete", integrity(p.compare()).startsWith("the measured file does not record which code it measured"));
  const staged = p.openRun();
  const stage = stageOf(staged);
  p.st("measuring", staged);
  p.measure({});
  fs.renameSync(path.join(p.root, MEAS), path.join(stage, S + ".measured.json"));
  p.st("done", staged, "--publish", stage);
  check(`…captured into the run's own stage and published: pass (got ${integrity(p.compare())})`, p.compare().verdict === "pass");

  // a plan the frame's node does not lead to
  p.rm(PLAN);
  p.put("scratch/flow.json", { nodeId: "9:9", files: ["src/A.tsx"] });
  const r6 = p.openRun();
  measuredBy(r6);
  p.st("done", r6);
  const unnamed = p.compare("--plan", "scratch/flow.json");
  check(`--compare --plan of a plan nothing named when measuring: incomplete, saying how to name it (got ${integrity(unnamed)})`, /--steps scratch\/flow\.json, or --plan scratch\/flow\.json on --status/.test(integrity(unnamed)));
  const r7 = p.openRun();
  p.st("measuring", r7, "--plan", "scratch/flow.json");
  p.measure({});
  p.st("measured", r7, "--plan", "scratch/flow.json");
  const named = p.compare("--plan", "scratch/flow.json");
  check(`…named with --plan on --status: pass (got ${named.verdict}: ${integrity(named)})`, named.verdict === "pass");
  const status = readStatus(path.join(p.root, "design/verify", S));
  check("…the live status holds the code with the file it was recorded for", status !== null && status !== "v1" && Object.keys(status.code?.files ?? {}).join() === "src/A.tsx");
  p.done();
}

report();

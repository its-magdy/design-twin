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
import { isPlan, isVerifyExpectation, isVerifyReport } from "../design-to-code/doc-guards.ts";
import { codeBefore, measuredCode } from "../design-to-code/measured-code.ts";
import { planStatus } from "../design-to-code/plan-status.ts";
import type { VerifyMeasured, VerifyReport } from "../design-to-code/types.ts";
import { buildExpectation } from "../design-to-code/verify-expect.ts";
import { main as verifyScreenMain } from "../design-to-code/verify-screen.ts";
import { main as verifyBuildMain } from "../design-to-code/verify-build.ts";
import { readStatus, stageDirOf } from "../design-to-code/verify-run.ts";
import { check, report } from "./assert.ts";
import { cliRunner } from "./cli-runner.ts";
import { codeOfFiles, must, readFixture, screenExport } from "./fixtures.ts";

const verifyScreen = cliRunner(path.join(import.meta.dirname, "..", "design-to-code", "verify-screen.ts"), verifyScreenMain);
const verifyBuild = cliRunner(path.join(import.meta.dirname, "..", "design-to-code", "verify-build.ts"), verifyBuildMain);
const S = "Garden_Plots__1_1";
const PLAN = `design/plan/${S}.json`, EXPORT = `design/export/pages/Garden/${S}.json`;
const EXP = `design/verify/${S}.expected.json`, MEAS = `design/verify/${S}.measured.json`, REP = `design/verify/${S}.report.json`;
const exportDoc = screenExport([{ type: "FRAME", id: "1:1", name: "Garden Plots", box: { w: 100, h: 100 }, children: [] }], { exportedAt: "2026-10-26T00:00:00Z", screen: "Garden Plots" });

/** what the probe records of the code, measuring now, run in the project (no plan there: nothing) */
function taken(root: string, named?: string): Partial<VerifyMeasured> {
  const was = process.cwd();
  process.chdir(root);
  try {
    const b = codeBefore(EXP, readFixture(EXP, isVerifyExpectation), named !== undefined ? path.resolve(named) : undefined);
    return b ? { code: measuredCode(b) } : {};
  } finally { process.chdir(was); }
}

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
  const measure = (extra: Partial<VerifyMeasured> = taken(root)): void => put(MEAS, {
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
    measuredSha256: sha256Hex(fs.readFileSync(path.join(p.root, MEAS))), code: codeOfFiles(p.root, ["src/A.tsx", "src/shell/Bar.tsx"]) });
  check("…one an older probe wrote (it names its run): hashes in the run's status do not stand in for its own", integrity(p.compare()).includes("does not record which code it measured"));
  fs.rmSync(path.join(p.root, `design/verify/${S}.status.json`));

  const now = fileHashes(planCodeFiles(p.plan(), p.root), p.root);
  p.measure({ code: codeOfFiles(p.root, Object.keys(now), { changed: ["src/A.tsx"] }) });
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
  const flow = buildExpectation([{ doc: exportDoc, label: "Garden Plots" }], null);
  p.put(EXP, { ...flow, frames: [{ ...flow.frame }, { nodeId: "2:1" }] });
  const both = { nodes: ["1:1", "2:1"].map((nodeId) => ({ nodeId, styles: { x: 0, y: 0, width: 100, height: 100 } })) };
  p.measure({ ...taken(p.root), ...both });
  const whole = p.compare();
  check(`a flow of two frames, a plan each: pass, verified, both plans' files in the report (got ${whole.verdict} / ${p.status().status}: ${integrity(whole)})`,
    whole.verdict === "pass" && p.status().status === "verified" && Object.keys(whole.inputs?.code?.files ?? {}).sort().join() === "src/A.tsx,src/Panel.tsx,src/shell/Bar.tsx");
  p.put("src/Extra.tsx", "export const Extra = 1;\n");
  p.put("design/plan/Panel__2_1.json", { nodeId: "2:1", files: ["src/Panel.tsx", "src/Extra.tsx"] });
  check(`…a file the second frame's plan gained since: unverified without another compare (got ${p.status().reasons.join()})`, p.status().status === "unverified" && p.status().reasons.join().includes("src/Extra.tsx (not recorded)"));
  check("…and incomplete with one", integrity(p.compare()).includes("src/Extra.tsx (not recorded when measured)"));
  // the second frame's plan is the one named: the first frame's code is still what was measured
  const SECOND = "design/plan/Panel__2_1.json";
  p.measure({ ...taken(p.root, SECOND), ...both });
  check(`the second frame's plan named: pass (got ${integrity(p.compare("--plan", SECOND))})`, p.compare("--plan", SECOND).verdict === "pass");
  p.put("src/A.tsx", "export const A = 3;\n");
  check("…the first frame's code edited: incomplete, named", integrity(p.compare("--plan", SECOND)).includes("src/A.tsx"));
  p.put("src/A.tsx", "export const A = 1;\n");
  // the report written elsewhere than beside the expectation
  p.measure({ ...taken(p.root), ...both });
  fs.mkdirSync(path.join(p.root, "design/verify/sub"));
  fs.copyFileSync(path.join(p.root, EXP), path.join(p.root, "design/verify/sub", path.basename(EXP)));
  const sub = p.run("--compare", path.join("design/verify/sub", path.basename(EXP)), MEAS, "--out", "design/verify");
  check(`…compared from an expectation in another folder: the measurement is that folder's project's (got ${sub.status}: ${/^unverified.*$/m.exec(sub.stderr)?.[0] ?? ""})`, sub.status === 1 && /another project folder/.test(sub.stderr));
  p.compare();
  fs.rmSync(path.join(p.root, "design/verify/sub"), { recursive: true });
  fs.renameSync(path.join(p.root, EXP), path.join(p.root, "kept.json"));
  p.put("src/More.tsx", "export const More = 1;\n");
  p.put("design/plan/Panel__2_1.json", { nodeId: "2:1", files: ["src/Panel.tsx", "src/Extra.tsx", "src/More.tsx"] });
  check("…with no expectation beside the report, the second frame's plan still binds it", p.status().status === "unverified" && p.status().reasons.join().includes("src/More.tsx (not recorded)"));
  fs.renameSync(path.join(p.root, "kept.json"), path.join(p.root, EXP));
  // only the second frame has a plan, the measured file is an older probe's
  p.rm(PLAN);
  p.measure({});
  check("only the second frame has a plan, no hashes recorded: incomplete", integrity(p.compare()).startsWith("the measured file does not record which code it measured"));
  for (const frames of [{}, [null], [{ nodeId: 7 }]]) {
    p.put(EXP, { ...flow, frames });
    const r = p.run("--compare", EXP, MEAS), st = p.st("measuring", p.openRun());
    check(`an expectation whose frames is ${JSON.stringify(frames)}: said or passed over, never a crash (got ${r.status} / ${st.status})`, !/TypeError|\n\s+at /.test(r.stderr + st.stderr) && (Array.isArray(frames) && frames[0] !== null ? r.status !== 2 : r.status === 2 && /a `frames` array/.test(r.stderr)));
  }
  p.done();
}
{
  // an app inside a workspace, both with a src/A.tsx of the same content when measured: whose file it is is never guessed
  const p = project();
  const app = path.join(p.root, "apps/garden"), APP_PLAN = `apps/garden/${PLAN}`;
  p.put("apps/garden/package.json", { name: "garden" });
  p.put("apps/garden/src/A.tsx", "export const A = 1;\n");
  p.put(`apps/garden/${EXP}`, fs.readFileSync(path.join(p.root, EXP), "utf8"));
  p.put(`apps/garden/design/verify/${S}.png`, "png");
  p.put(`apps/garden/${EXPORT}`, exportDoc);
  p.setPlan({ anchors: {} });
  const at = (cwd: string, ...args: string[]) => verifyScreen(args, { cwd });
  const why = (r: { stderr: string }): string => /^unverified.*$/m.exec(r.stderr)?.[0] ?? "";
  /** a hand-written capture of the app's screen, both commands run in `cwd` */
  const capture = (cwd: string, ...plan: string[]): void => {
    const dir = ["--dir", path.join(app, "design/verify")];
    const id = /^run (\S+) /m.exec(at(cwd, "--status", S, "--phase", "measuring", "--new-run", ...dir, ...plan).stdout)?.[1] ?? "";
    p.measure({});
    fs.renameSync(path.join(p.root, MEAS), path.join(app, MEAS));
    const r = at(cwd, "--status", S, "--phase", "done", "--run", id, ...dir);
    if (r.status !== 0) console.log(r.stderr);
  };
  const compareIn = (cwd: string, ...plan: string[]) => at(cwd, "--compare", path.join(app, EXP), path.join(app, MEAS), ...plan);
  const wsPlan = ["--plan", path.join(p.root, PLAN)], both = { "src/A.tsx": "export const A = 1;\n", "apps/garden/src/A.tsx": "export const A = 1;\n" };
  const reset = (): void => { for (const [f, t] of Object.entries(both)) p.put(f, t); };

  const refused = (r: ReturnType<typeof compareIn>, folder: string): boolean => r.status === 1 && why(r).startsWith(`unverified  the code was measured in another project folder (${folder},`) && /re-measure/.test(why(r));
  capture(app, ...wsPlan);
  check(`the workspace's plan named, both commands in the app: pass (got ${why(compareIn(app, ...wsPlan))})`, compareIn(app, ...wsPlan).status === 0);
  check(`…compared in the workspace: refused, naming the folder (got ${why(compareIn(p.root, ...wsPlan))})`, refused(compareIn(p.root, ...wsPlan), "apps/garden"));
  p.put("src/A.tsx", "export const A = 2;\n");
  check("…the workspace's file edited: the app's measurement still holds in the app", compareIn(app, ...wsPlan).status === 0);
  reset();
  p.put("apps/garden/src/A.tsx", "export const A = 2;\n");
  check("…the app's edited: incomplete in the app", compareIn(app, ...wsPlan).status === 1);
  reset();
  capture(p.root);
  check(`the workspace's plan, both commands in the workspace: pass (got ${why(compareIn(p.root))})`, compareIn(p.root).status === 0);

  // each has a plan of the screen: the app is measured, edited, and compared in the workspace, whose file is as it was
  p.put(APP_PLAN, { nodeId: "1:1", file: EXPORT, files: ["src/A.tsx"], verification: { mode: "rendered" } });
  capture(app);
  check(`the app's own plan, both commands in the app: pass (got ${why(compareIn(app))})`, compareIn(app).status === 0);
  p.put("apps/garden/src/A.tsx", "export const A = 2;\n");
  check(`…edited, compared in the workspace: refused (got ${why(compareIn(p.root))})`, refused(compareIn(p.root), "apps/garden"));
  reset();
  // run in a folder that has no plan of the screen: the project the expectation belongs to
  fs.mkdirSync(path.join(p.root, "tools"));
  capture(path.join(p.root, "tools"));
  check(`measured from a folder with no plan: the expectation's project (got ${why(compareIn(app))})`, compareIn(app).status === 0);
  // the app's plan named in the workspace, both commands there: the report is not the app's, whose plan it cannot verify
  capture(p.root, "--plan", path.join(p.root, APP_PLAN));
  p.put("apps/garden/src/A.tsx", "export const A = 2;\n");
  compareIn(p.root, "--plan", APP_PLAN);
  const appPlan = readFixture(path.join(p.root, APP_PLAN), isPlan), ps = planStatus(app);
  const st = ps.status({ ...appPlan, verification: { ...appPlan.verification, hook: { result: "pass", checkedAt: "2026-10-26T02:00:00Z", blocking: [], warnings: 0, planHash: planHash(appPlan), files: ps.codeHashes(appPlan) } } }, { planFile: path.join(p.root, APP_PLAN) });
  check(`the app's file edited, compared in the workspace: the app's plan is not verified by it (got ${st.status}: ${st.reasons.join()})`, st.status === "unverified" && /another project folder/.test(st.reasons.join()));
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
  // another plan --compare does not use: its code is not this measurement's
  p.setPlan({});
  p.put("src/Other.tsx", "export const Other = 1;\n");
  for (const other of ["design/plan/Second.json", "scratch/second.json"]) {
    p.put(other, { nodeId: "1:1", files: ["src/Other.tsx"] });
    p.measure(taken(p.root, other));
    p.put("src/Other.tsx", "export const Other = 2;\n");
    const used = p.compare("--plan", PLAN), unused = p.compare("--plan", other);
    check(`${other} edited: the compare with the frame's plan passes, the one with it does not (got ${used.verdict} / ${unused.verdict}: ${integrity(used)})`, used.verdict === "pass" && integrity(unused).includes("src/Other.tsx"));
    p.put("src/Other.tsx", "export const Other = 1;\n");
  }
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

// ---------------------------------------------------------------- the index files the screen under a file that is not there
console.log("#342 — verified, then its index row moved to a file that is missing, the old export still on disk:");
{
  const p = project(), NEW = "design/export/pages/Garden/Plots_Renamed__1_1.json", INDEX = "design/export/pages/index.json";
  const index = (file: string): void => p.put(INDEX, { pageDirs: [], layers: [{ id: "1:1", name: "Garden Plots", file: file.slice("design/export/".length) }] });
  const GONE = `the export index files node 1:1 under ${NEW}, which is missing or cannot be read, so ${EXPORT} may be an older design and was not read — pull the screen again`;
  index(EXPORT);
  p.measure();
  const r = p.compare();
  check(`the index files it where it is: verified (got ${p.status().status}: ${p.status().reasons.join(" | ")})`, r.verdict === "pass" && p.status().status === "verified");
  index(NEW);
  const gone = p.status();
  check(`filed under a missing file: unverified, saying which file and to pull it (got ${gone.status}: ${gone.reasons.join(" | ")})`, gone.status === "unverified" && gone.reasons.join() === GONE);
  const cli = verifyBuild(["--status", PLAN], { cwd: p.root }).stdout;
  check(`verify-build --status prints the same (got ${cli})`, cli.includes(GONE) && !/says pass/.test(cli));
  p.put(REP, { ...r, exit: undefined, stderr: undefined, verdict: "incomplete" });
  const inc = p.status();
  check(`an incomplete report: the missing export first, then the report (got ${inc.reasons.join(" | ")})`, inc.status === "unverified" && inc.reasons[0] === GONE && inc.reasons.length === 2);
  p.put(REP, { ...r, exit: undefined, stderr: undefined, verdict: "fail" });
  check("a failing report stays failed", p.status().status === "failed");
  p.rm(REP);
  const none = p.status();
  check(`no report: pull first, then verify-screen (got ${none.reasons.join(" | ")})`, none.reasons[0] === GONE && /no verify report found/.test(none.reasons[1] ?? ""));
  p.put(REP, { ...r, exit: undefined, stderr: undefined });
  p.put(NEW, exportDoc);
  check(`pulled again, the design unchanged: verified (got ${p.status().reasons.join(" | ")})`, p.status().status === "verified");
  p.put(NEW, { ...exportDoc, notes: "x" });
  check(`pulled again, the design changed: unverified, the design changed (got ${p.status().reasons.join(" | ")})`, p.status().status === "unverified" && /the design changed/.test(p.status().reasons.join()));
  p.done();
}
console.log("#363 — verified, then pulled again under a new name by a pull that wrote the page index and not the root:");
{
  const p = project(), NEW = "design/export/pages/Garden/Plots_Renamed__1_1.json", DIR = "design/export/pages/Garden/index.json";
  const row = (file: string, day: string) => ({ id: "1:1", name: "Garden Plots", page: "Garden", pageId: "0:1", sourceFile: "Farm", exportedAt: `2026-10-0${day}T00:00:00Z`, file: file.slice("design/export/".length) });
  const pageIndex = (file: string, day: string): void => p.put(DIR, { page: "Garden", pageId: "0:1", layers: [row(file, day)] });
  p.put("design/export/pages/index.json", { pageDirs: [], layers: [row(EXPORT, "1")] });
  pageIndex(EXPORT, "1");
  p.measure();
  check("the indexes agree: verified", p.compare().verdict === "pass" && p.status().status === "verified");
  p.put(NEW, { ...exportDoc, notes: "x" });
  pageIndex(NEW, "2");
  const s = p.status();
  check(`the root still names the old export, the design changed: unverified (got ${s.status}: ${s.reasons.join(" | ")})`, s.status === "unverified" && /the design changed/.test(s.reasons.join()));
  const cli = verifyBuild(["--status", PLAN], { cwd: p.root }).stdout;
  check(`verify-build --status prints the same (got ${cli})`, /the design changed/.test(cli) && !/says pass/.test(cli));
  p.put(NEW, exportDoc);
  check(`…the design unchanged: still verified (got ${p.status().reasons.join(" | ")})`, p.status().status === "verified");
  p.done();
}

// ---------------------------------------------------------------- a flow of two exported screens (#311, #323)
/** Two screens, an export and a plan each, built into one expectation by the real --expect, measured and compared. */
function flowProject() {
  const p = project();
  const SECOND = "design/plan/Panel__2_1.json", PANEL = "design/export/pages/Garden/Panel__2_1.json";
  const panel = (w = 100, exportedAt = "2026-10-26T00:00:00Z") => screenExport([{ type: "FRAME", id: "2:1", name: "Panel", box: { w, h: 100 }, children: [] }], { exportedAt, screen: "Panel" });
  p.put("src/Panel.tsx", "export const Panel = 1;\n");
  p.put(PANEL, panel());
  p.put(SECOND, { nodeId: "2:1", file: PANEL, screen: S, files: ["src/Panel.tsx"] }); // (screen: how a second plan names the flow's set)
  const expect = () => p.run("--expect", EXPORT, PANEL);
  const measure = (named?: string) => p.measure({ ...taken(p.root, named), nodes: ["1:1", "2:1"].map((nodeId) => ({ nodeId, styles: { x: 0, y: 0, width: 100, height: 100 } })) });
  /** a plan's status from its report alone (the hook has not run here: "report: …") */
  const of = (file: string) => {
    const plan = readFixture(path.join(p.root, file), isPlan), ps = planStatus(p.root);
    const hook = { result: "pass" as const, checkedAt: "2026-10-26T02:00:00Z", blocking: [], warnings: 0, planHash: planHash(plan), files: ps.codeHashes(plan) };
    const st = ps.status({ ...plan, verification: { ...plan.verification, hook } }, { planFile: path.join(p.root, file) });
    return { status: st.status, why: st.reasons.join() };
  };
  return { ...p, SECOND, PANEL, panel, expect, measure, of };
}
{
  const p = flowProject(), { SECOND, PANEL, panel } = p;
  const e = p.expect();
  p.measure();
  const r = p.compare();
  check(`[flow] two exports, both screens as designed: pass, and both plans verified (got ${e.status} / ${r.verdict} / ${p.of(PLAN).status}: ${p.of(PLAN).why} / ${p.of(SECOND).status}: ${p.of(SECOND).why})`,
    r.verdict === "pass" && p.of(PLAN).status === "verified" && p.of(SECOND).status === "verified");
  check("[flow] the report names every export and every frame", r.inputs?.exports?.map((x) => `${x.nodeId} ${x.file}`).join() === `1:1 ${EXPORT},2:1 ${PANEL}` && r.inputs.code?.frames?.join() === "1:1,2:1");
  const stale = (why: RegExp, file = PLAN): boolean => p.of(file).status === "unverified" && why.test(p.of(file).why);

  p.put(PANEL, panel(100, "2026-11-01T00:00:00Z"));
  check("[flow] the second screen pulled again with nothing changed: still verified", p.of(PLAN).status === "verified" && p.of(SECOND).status === "verified");
  p.put(PANEL, panel(120));
  check(`[flow] the second screen's design changed: neither plan verified, the screen named (got ${p.of(PLAN).why})`, stale(/the design changed.*Panel__2_1\.json/) && stale(/Panel__2_1\.json/, SECOND));
  p.rm(PANEL);
  check(`[flow] …its export gone: the first plan is not verified (got ${p.of(PLAN).why})`, stale(/cannot find .*Panel__2_1\.json/));
  p.put(PANEL, panel());
  p.put(EXPORT, { ...exportDoc, notes: "x" });
  check("[flow] the first screen's design changed: neither plan verified", stale(/the design changed.*Garden_Plots__1_1\.json/) && stale(/Garden_Plots__1_1\.json/, SECOND));
  p.put(EXPORT, exportDoc);
  check("[flow] both as they were: verified again", p.of(PLAN).status === "verified");

  // a layer rename leaves the old file behind; the index says where the node's export is now
  const MOVED = "design/export/pages/Garden/Drawer__2_1.json";
  const index = (file: string): void => p.put("design/export/pages/index.json", { pageDirs: [], layers: [{ id: "1:1", name: "Garden Plots", file: EXPORT.slice("design/export/".length) }, { id: "2:1", name: "Panel", file: file.slice("design/export/".length) }] });
  index(PANEL);
  check(`[flow] with an index: verified (got ${p.of(PLAN).why})`, p.of(PLAN).status === "verified");
  p.put(MOVED, panel(130));
  index(MOVED);
  check(`[flow] the second screen filed elsewhere since, changed: the old file left behind verifies nothing (got ${p.of(PLAN).why})`, stale(/the design changed/));
  p.rm(MOVED);
  // …and that file is not on disk (#342): nobody can say the old export is the design, for either plan
  const again = /the export index files .*2:1 under design\/export\/pages\/Garden\/Drawer__2_1\.json, which is missing or cannot be read.*pull (it|the screen) again/;
  check(`[flow] the second screen filed under a file that is missing: neither plan is verified by the old export, the missing file named (got ${p.of(PLAN).why} / ${p.of(SECOND).why})`,
    stale(again) && stale(again, SECOND));
  p.put(MOVED, "{ not json");
  check(`[flow] …one that cannot be read: the same (got ${p.of(PLAN).why})`, stale(again) && stale(again, SECOND));
  p.put(MOVED, panel());
  check(`[flow] …pulled again, the design unchanged: both verified (got ${p.of(PLAN).why} / ${p.of(SECOND).why})`, p.of(PLAN).status === "verified" && p.of(SECOND).status === "verified");
  p.rm(MOVED);
  p.rm("design/export/pages/index.json");

  // a report that does not say, or says less than, what it was computed from
  const report0 = fs.readFileSync(path.join(p.root, REP), "utf8");
  const exports = r.inputs?.exports ?? [];
  for (const [what, x] of [["no exports (an older report)", undefined], ["only the first", exports.slice(0, 1)], ["an unreadable row", [exports[0], { nodeId: "2:1" }]]] as const) {
    p.put(REP, { ...r, exit: undefined, stderr: undefined, inputs: { ...r.inputs, exports: x } });
    check(`[flow] a report recording ${what}: not verified (got ${p.of(PLAN).status})`, p.of(PLAN).status === "unverified");
  }
  p.put(REP, report0);
  // a plan of a third screen that calls itself by the flow's set name
  const THIRD = "design/plan/Shed__3_1.json", SHED = "design/export/pages/Garden/Shed__3_1.json";
  p.put(SHED, screenExport([{ type: "FRAME", id: "3:1", name: "Shed", box: { w: 100, h: 100 }, children: [] }], { exportedAt: "2026-10-26T00:00:00Z", screen: "Shed" }));
  p.put(THIRD, { nodeId: "3:1", file: SHED, screen: S, files: ["src/Panel.tsx"] });
  check(`[flow] a screen the flow does not hold: not verified by its report (got ${p.of(THIRD).status})`, p.of(THIRD).status === "unverified");
  p.rm(THIRD);

  // code: the plan --compare used gains a file, another plan's is edited
  p.put("src/Extra.tsx", "export const Extra = 1;\n");
  p.setPlan({ files: ["src/A.tsx", "src/Extra.tsx"] });
  check(`[flow] a file the plan used gained since: both plans unverified, no compare in between (got ${p.of(PLAN).why} / ${p.of(SECOND).why})`, stale(/src\/Extra\.tsx \(not recorded\)/) && stale(/src\/Extra\.tsx \(not recorded\)/, SECOND));
  p.measure();
  p.compare();
  check("[flow] …measured again: both verified", p.of(PLAN).status === "verified" && p.of(SECOND).status === "verified");
  p.put("src/Extra.tsx", "export const Extra = 2;\n");
  check("[flow] …that file edited: both unverified", stale(/src\/Extra\.tsx/) && stale(/src\/Extra\.tsx/, SECOND));
  p.put("src/Extra.tsx", "export const Extra = 1;\n");
  p.put("src/Panel.tsx", "export const Panel = 2;\n");
  check("[flow] the second screen's code edited: both unverified", stale(/src\/Panel\.tsx/) && stale(/src\/Panel\.tsx/, SECOND));
  p.put("src/Panel.tsx", "export const Panel = 1;\n");
  // the plan used renamed since: its frame still leads to it
  fs.renameSync(path.join(p.root, PLAN), path.join(p.root, "design/plan/Plots.json"));
  check("[flow] the plan used renamed: the other plan still verified", p.of(SECOND).status === "verified");
  p.put("design/plan/Plots.json", { nodeId: "1:1", file: EXPORT, files: ["src/A.tsx", "src/Extra.tsx", "src/More.tsx"] });
  check(`[flow] …and gaining a file: the other plan is not (got ${p.of(SECOND).why})`, stale(/src\/More\.tsx/, SECOND));
  p.done();
}
{
  // two plans of the first frame, one named to --compare: the one not used binds nobody, the one used binds the flow
  const p = flowProject(), { SECOND } = p;
  const NAMED = "scratch/named.json";
  p.put("src/Named.tsx", "export const Named = 1;\n");
  p.put(NAMED, { nodeId: "1:1", file: EXPORT, screen: S, files: ["src/Named.tsx"] });
  p.setPlan({ files: ["src/A.tsx"], anchors: {} });
  p.expect();
  p.measure(NAMED);
  const r = p.compare("--plan", NAMED);
  p.setPlan({ files: ["src/A.tsx", "src/New.tsx"], anchors: {} });
  check(`[flow] a file gained by a plan of the frame that --compare did not use: the second plan stays verified (got ${r.verdict} / ${p.of(SECOND).why})`, r.verdict === "pass" && p.of(SECOND).status === "verified");
  p.put(NAMED, { nodeId: "1:1", file: EXPORT, screen: S, files: ["src/Named.tsx", "src/New.tsx"] });
  check(`[flow] …by the one it used: unverified (got ${p.of(SECOND).why})`, p.of(SECOND).status === "unverified" && p.of(SECOND).why.includes("src/New.tsx"));
  p.setPlan({ files: ["src/A.tsx"], anchors: {} });
  check(`[flow] …and so is the frame's other plan (got ${p.of(PLAN).why})`, p.of(PLAN).status === "unverified" && p.of(PLAN).why.includes("src/New.tsx"));
  p.put(NAMED, { nodeId: "1:1", file: EXPORT, screen: S, files: ["src/Named.tsx"] });
  check("[flow] …taken out again: the second plan verified", p.of(SECOND).status === "verified");
  p.done();
}
{
  // a screen nothing was measured of, though it states nothing to compare
  const p = flowProject(), { SECOND } = p, one = { nodeId: "1:1", styles: { x: 0, y: 0, width: 100, height: 100 } };
  p.expect();
  const base = taken(p.root);
  p.put(MEAS, {});
  const only = (extra: Partial<VerifyMeasured>): VerifyReport => {
    p.put(MEAS, { measuredAt: "2026-10-26T01:00:00.000Z", renderer: "test", viewport: "100x100", artifacts: [`design/verify/${S}.png`],
      expectationSha256: sha256Hex(fs.readFileSync(path.join(p.root, EXP))), nodes: [one], components: [], interactions: [], ...base, ...extra });
    return p.compare();
  };
  const half = only({});
  check(`[flow] only the first screen measured: incomplete, the other named, neither plan verified (got ${half.verdict}: ${half.why?.join()})`,
    half.verdict === "incomplete" && /1 of the flow's 2 screens were never measured: Panel \(2:1\)/.test(half.why?.join() ?? "") && p.of(PLAN).status === "unverified" && p.of(SECOND).status === "unverified");
  const frame = (nodeId: string) => ({ nodeId, selector: "x", via: "tag" as const, rect: { x: 0, y: 0, w: 100, h: 100 } });
  check("[flow] …the probe found both frames: pass", only({ frames: [frame("1:1"), frame("2:1")] }).verdict === "pass");
  p.done();
}
{
  // two Figma files can use one node id; a linked export is the one the link leads to now
  const p = flowProject(), { PANEL, panel } = p;
  p.put("other/Twin.json", screenExport([{ type: "FRAME", id: "1:1", name: "Twin", box: { w: 100, h: 100 }, children: [] }], { exportedAt: "2026-10-26T00:00:00Z", screen: "Twin" }));
  const twin = p.run("--expect", EXPORT, "other/Twin.json");
  check(`[flow] two screens of one node id: refused (got ${twin.status}: ${twin.stderr})`, twin.status === 2 && /both hold the node id 1:1/.test(twin.stderr));
  const text = (id: string) => ({ type: "TEXT" as const, id, name: "Label", text: "Hi", box: { w: 10, h: 10 } });
  p.put("other/Inner.json", screenExport([{ type: "FRAME", id: "4:1", name: "Inner", box: { w: 100, h: 100 }, children: [text("2:1")] }], { exportedAt: "2026-10-26T00:00:00Z", screen: "Inner" }));
  const inner = p.run("--expect", "other/Inner.json", PANEL);
  check(`[flow] …or one's layer has the other's id: refused (got ${inner.status}: ${inner.stderr})`, inner.status === 2 && /both hold the node id 2:1/.test(inner.stderr));
  p.put("other/Empty.json", { nodes: [] });
  const root = { type: "FRAME" as const, id: "5:1", name: "Odd", box: { w: 100, h: 100 } };
  p.put("other/Double.json", { screen: "Odd", nodes: [root, root] });
  const double = p.run("--expect", EXPORT, "other/Double.json");
  check(`[flow] an export that holds one screen twice: refused (got ${double.status}: ${double.stderr})`, double.status === 2 && /holds two screens of the node id 5:1/.test(double.stderr));
  p.put("other/Odd.json", { screen: "Odd", nodes: [{ ...root, children: [{ ...root, id: "5:2", children: {} }] }] });
  check("[flow] a layer whose children is no list: read as before", p.run("--expect", EXPORT, "other/Odd.json").status === 0);
  const empty = p.run("--expect", EXPORT, "other/Empty.json");
  check(`[flow] an export that holds no screen: refused (got ${empty.status}: ${empty.stderr})`, empty.status === 2 && /Empty\.json holds no screen/.test(empty.stderr));
  const LINK = "other/Panel.json", link = path.join(p.root, LINK);
  p.put("other/Changed.json", panel(140));
  fs.symlinkSync(path.join(p.root, PANEL), link);
  p.run("--expect", EXPORT, LINK);
  p.measure();
  p.compare();
  check(`[flow] an export given through a link: verified (got ${p.of(PLAN).why})`, p.of(PLAN).status === "verified");
  fs.rmSync(link);
  fs.symlinkSync(path.join(p.root, "other/Changed.json"), link);
  check("[flow] …the link leading to a changed export: not verified", p.of(PLAN).status === "unverified");
  fs.rmSync(link);
  check("[flow] …the link gone: not verified", p.of(PLAN).status === "unverified");
  p.done();
}
{
  // --compare from the wrong folder: the plan's paths are the measured folder's, so nothing is said about them
  const p = project(), app = path.join(p.root, "apps/garden");
  for (const f of [EXP, PLAN, EXPORT, "src/A.tsx", "src/shell/Bar.tsx", `design/verify/${S}.png`]) p.put(`apps/garden/${f}`, fs.readFileSync(path.join(p.root, f), "utf8"));
  p.rm("src/shell/Bar.tsx");
  p.measure(taken(app));
  fs.copyFileSync(path.join(p.root, MEAS), path.join(app, MEAS));
  const NOTE = /mapModule path\(s\) not hashed/;
  const wrong = verifyScreen(["--compare", `apps/garden/${EXP}`, `apps/garden/${MEAS}`, "--out", "design/verify"], { cwd: p.root });
  check(`compared from another folder: refused for that, with no note about its paths (got ${wrong.status}: ${wrong.stderr})`, wrong.status === 1 && /another project folder/.test(wrong.stderr) && !NOTE.test(wrong.stderr)
    && !NOTE.test(JSON.stringify(readFixture(path.join(p.root, REP), isVerifyReport))));
  p.measure();
  check("…a path missing in the measurement's own folder: the note stays", NOTE.test(p.compare().stderr));
  p.done();
}

report();

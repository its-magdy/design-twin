// A suite whose cases spend their time waiting (a settle, a redial, a silent process), in parts that run at the same time.
//
//   part("lost", async () => { … check(…); … });
//   part("silent", async () => { … });
//   runParts(import.meta.path, cleanup);          // bun test/x.test.ts          every part
//                                                 // bun test/x.test.ts silent   one part, in this process
//
// Each part is a process of its own running the suite's file, so the parts share no environment variable, temp folder,
// port or clock. What a part prints comes out whole and in the order of the parts, the first unfinished one live, and its
// checks count as this suite's. A part that ends any other way than through its own summary is a failed check.
import { check, report } from "./assert.ts";
import { startChild } from "./children.ts";

const parts = new Map<string, () => Promise<void>>();
export const part = (name: string, run: () => Promise<void>): void => { parts.set(name, run); };

type Line = { from: "stdout" | "stderr"; text: string };

/** `cleanup` runs at the end, in every part and in the process that started them. */
export function runParts(file: string, cleanup: () => void | Promise<void>): void {
  void (async () => {
    const one = process.argv[2];
    if (one === undefined) await everyPart(file);
    else {
      const run = parts.get(one);
      if (!run) throw new Error(`no part "${one}": ${[...parts.keys()].join(", ")}`);
      await run();
    }
    // Windows removes no file that is still in use: said as a failed check, or the results would be lost with it.
    try { await cleanup(); } catch (e) { check(`its temp folder can be removed at the end (${String(e)})`, false); }
    report();
  })();
}

async function everyPart(file: string): Promise<void> {
  const running = [...parts.keys()].map((name, i) => {
    // A number of its own for each part (bridge-procs.ts takes its ports by it). Made from this process's id, so that two
    // suites at the same time differ too; a part's own id will not do: Windows gives out only multiples of 4, so that two of
    // ten parts often had the same ports.
    const { child, done } = startChild([file, name], { env: { ...process.env, DT_TEST_SLOT: String(process.pid * 13 + i) } });
    const early: Line[] = [];
    let show = (l: Line): void => { early.push(l); };
    const ends = (["stdout", "stderr"] as const).map((from) => {
      let rest = "";
      child[from]?.setEncoding("utf8");
      child[from]?.on("data", (d: string) => {
        const lines = (rest + d).split("\n");
        rest = lines.pop() ?? "";
        for (const text of lines) show({ from, text });
      });
      return (): void => { if (rest) show({ from, text: rest }); };
    });
    return { name, done, ends, watch(to: (l: Line) => void): void { early.splice(0).forEach(to); show = to; } };
  });
  for (const { name, done, ends, watch } of running) {
    let passed = 0, failed = 0, summary = "", blank = false;
    watch(({ from, text }) => {
      const [, mark, what = ""] = (from === "stdout" && /^ {2}(✓|✗ FAIL) (.*)$/.exec(text)) || [];
      if (mark) { if (check(what, mark === "✓")) passed++; else failed++; }
      else if (from === "stdout" && /^\d+\/\d+ checks passed$/.test(text)) summary = text;
      else if (from === "stdout" && text === "") blank = true; // the one before the summary is not printed
      else {
        if (blank) console.log("");
        blank = false;
        (from === "stdout" ? console.log : console.error)(text);
      }
    });
    const { status, signal } = await done;
    for (const end of ends) end();
    const whole = passed + failed > 0 && summary === `${passed}/${passed + failed} checks passed` && status === (failed ? 1 : 0);
    if (!whole) check(`the part "${name}" ran to its end (exit ${status ?? signal ?? "unknown"}, ${summary || "no summary"})`, false);
  }
}

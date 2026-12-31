// The file a request reaches when the bridges change under it: one ends, stops answering, uses another token, is older.
// The guarantee: a request goes to the file it was meant for, or is refused with what to do. Never a guess.
//   bun test/bridge-files.test.ts            (its parts run at the same time; `… silent` runs one: parts.ts)
//   DT_FUZZ_SEED=<n> bun test/bridge-files.test.ts random-1      repeats a random run
// The rig is bridge-procs.ts: real bridges, sockets and handshakes, off the real ports.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { check } from "./assert.ts";
import { at, BASE, errOf, fileOf, files, fresh, frozen, freePort, open, plugins, posix, proc, shared, TOKEN, until, win, type Proc } from "./bridge-procs.ts";
import { bridgeEnv, DTWIN, dtwin, startChild, startMcp, type Child, type McpChild } from "./children.ts";
import { HANG, fakePlugin, type FakePlugin } from "./fake-plugin.ts";
import { clientRow, malformed } from "./fixtures.ts";
import { fakeClock } from "./fake-clock.ts";
import { part, runParts } from "./parts.ts";
import { settingsAt, tokenOf } from "./bridge-settings.ts";
import { daemonAddressOf } from "../bridge/src/settings.ts";
import { bridgeObserver } from "../bridge/src/bridge-observer.ts";
import { oldPluginNote } from "../bridge/src/hints.ts";
import { bridgeMemory, LOOKED_MS } from "../bridge/src/bridge-memory.ts";
import { daemonSide } from "../bridge/src/bridge-holder.ts";
import { stillRuns } from "../bridge/src/bridge-record.ts";
import { macEqual, ipcKey, peerProof } from "../bridge/src/daemon-auth.ts";
import type { WriteReply } from "../bridge/src/commands.ts";
import { createBridge } from "../bridge/src/server-core.ts";
import { servedBridge } from "../bridge/src/route.ts";
import { LOST_FILE_MS, SETTLE_MS } from "../bridge/src/timeouts.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";

const wrote = malformed<WriteReply>({ ok: true, applied: [], failed: [] });
/** How long each of the three random runs goes on. */
const RANDOM_MS = 12_000;
/** A file whose writes are noted in `landed`. */
let landed: string[] = [];
const file = (port: number, name: string, o: Parameters<typeof open>[2] = {}): FakePlugin => open(port, name, { ...o, on: { write: () => { landed.push(name); return wrote; }, ...o.on } });
const write = (p: Proc, target?: string): Promise<string> => errOf(p.route.request("write", malformed({ ops: [] }), target === undefined ? {} : { target }));
const idOf = async (p: Proc, name: string): Promise<string> => (await p.route.listClients()).find((r) => r.file === name)?.connId ?? "?";
const start = async (): Promise<void> => { await fresh(); landed = []; };
/** Alpha and Beta on one session's bridge, with a second session that uses it. */
async function pair(firstConnId?: number): Promise<{ a: Proc; b: Proc; alpha: FakePlugin; beta: FakePlugin }> {
  await start();
  const quick = { settleMs: 200, ...(firstConnId !== undefined ? { firstConnId } : {}) };
  const a = proc("session", 8787, quick), b = proc("session", 8787, quick);
  await a.h.upstream();
  await shared(a);
  const alpha = file(8787, "Alpha");
  await alpha.opened;
  const beta = file(8787, "Beta");
  await beta.opened;
  return { a, b, alpha, beta };
}

part("ids", async () => {
  console.log("\na connection id, after its bridge has ended:");
  {
    const { a, b } = await pair();
    const alpha = await idOf(b, "Alpha");
    a.h.release();
    const asked = write(b, alpha);
    // Beta is the first to come back: with ids that start again, it would have Alpha's.
    await until(() => b.h.held().kind === "own");
    await file(8787, "Beta").opened;
    await sleep(300);
    void file(8787, "Alpha");
    const err = await asked;
    check(`a change for Alpha's id reaches Alpha on the next bridge (landed on ${landed.join()}; ${err})`, err === "" && landed.join() === "Alpha");
    check("…and so does a later call with that id", await fileOf(b, alpha) === "Alpha");
  }
  {
    const { a, b, alpha } = await pair();
    await until(() => false, 250);
    let hang = true;
    const slow = file(8787, "Slow", { redialMs: 700, on: { ping: () => (hang ? HANG : { pong: true, page: "Home", file: "Slow" }) } });
    await slow.opened;
    const id = await idOf(b, "Slow");
    const asked = fileOf(b, id);
    await until(() => slow.commands("ping").length === 1);
    hang = false;
    alpha.stop();
    a.h.release();
    setTimeout(() => { void file(8787, "Beta", { redialMs: 50 }); }, 100);
    check("a read under way for an id is asked again on the next bridge, of the same file", await asked === "Slow");
  }
  for (const [what, firstConnId] of [["", undefined], [" (a bridge whose ids start at c1 again)", 1]] as const) {
    const { a, b } = await pair(firstConnId);
    const id = await idOf(b, "Alpha");
    a.h.release();
    const other = file(8787, "Gamma", { redialMs: 50 });
    await until(() => b.h.held().kind === "own" || other.commands().length > 0, 100);
    const err = await write(b, id);
    check(`the id of a file that does not come back is refused, saying to list again${what}`, landed.length === 0 && err.includes(`no connected Figma file matches '${id}'`) && /has ended/.test(err) && /list the files again/i.test(err));
  }
  {
    // Another process listed it: this one has never seen that id.
    const { a, b, alpha, beta } = await pair();
    const id = await idOf(b, "Alpha");
    a.h.release(); b.h.release(); alpha.stop(); beta.stop();
    const c = proc("one-shot", 8787, { settleMs: 200 });
    file(8787, "Beta", { redialMs: 50 });
    const err = await write(c, id);
    check("…also in a command that never saw the bridge it is from", landed.length === 0 && err.includes(`matches '${id}'`));
  }
  {
    await start();
    const a = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream();
    await file(8787, "Doc1 c17").opened;
    check("an id is never read as part of a file name", /no connected Figma file matches 'c17'/.test(await write(a, "c17")) && landed.length === 0);
  }

  console.log("\na bridge that ends right after it was seen:");
  {
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8788, { settleMs: 0 });
    await a.h.upstream(); await b.h.upstream(); await shared(b);
    await file(8787, "Alpha").opened;
    const beta = file(8788, "Beta");
    await beta.opened;
    check("(the listing has both files)", await files(a) === "Alpha,Beta");
    b.h.release();
    beta.stop();
    const t0 = performance.now();
    const err = await write(a);
    check("a change that names no file, sent at once, does not take the one that is left", landed.length === 0 && /not certain which Figma file/.test(err) && /"Beta" was open/.test(err) && /"Alpha"/.test(err));
    check("…after waiting the time a window that redials needs", performance.now() - t0 >= SETTLE_MS - 200);
    check("…nor does a read, however much later", /not certain/.test(await fileOf(a) ?? "") && landed.length === 0);
    check("the file that is there is reached by its name and its id", await write(a, "Alpha") === "" && await write(a, await idOf(a, "Alpha")) === "" && landed.join() === "Alpha,Alpha");
    const seen = await a.route.listing();
    check("the listing says which file has not come back", !seen.sure && seen.notes.some((n) => /"Beta" was open.*has not connected again/.test(n)));
    await file(8787, "Beta").opened;
    check("once it is back, both are listed and nothing is said to be missing", await files(a) === "Alpha,Beta" && (await a.route.listing()).notes.length === 0);
  }
});

part("own look", async () => {
  console.log("\na bridge that only the holder's own look saw:");
  {
    // Nobody asked while the other bridge was up: only the holder's own look every 2 s saw it.
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8788, { settleMs: 0 });
    await a.h.upstream(); await b.h.upstream(); await shared(a); await shared(b);
    await file(8787, "Alpha").opened;
    await file(8788, "Beta").opened;
    check("(the holder has looked)", await until(() => a.sees(8788, "Beta") > 0, 15_000));
    // An older dtwin asks the bridge itself, with no idea of the others.
    const old = await daemonSide(settingsAt(8787)).connect();
    const ask = (): Promise<string> => errOf(old?.request({ cmd: "write", args: malformed({ ops: [] }) }) ?? Promise.reject(new Error("no bridge")));
    const beside = await ask();
    check("an older command that names no file is refused by the bridge while another bridge has one", landed.length === 0 && /not certain/.test(beside) && /port 8788/.test(beside) && !/Beta/.test(beside));
    b.h.release();
    const after = await ask();
    check("…and after that bridge has ended", landed.length === 0 && /has not connected again/.test(after) && !/Beta/.test(after));
    // A command that starts only now: it never saw the bridge that ended, the one it joins did.
    const c = proc("one-shot", 8787);
    check("…and so is a new command, which joins the one that knows", /not certain/.test(await write(c)) && landed.length === 0);
    check("a file that is named is still reached", await write(c, "Alpha") === "" && landed.join() === "Alpha");
  }
  {
    // As above, and the first request ever comes only after the other bridge has ended.
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8788, { settleMs: 0 });
    await a.h.upstream(); await b.h.upstream(); await shared(b);
    await file(8787, "Alpha").opened;
    await file(8788, "Beta").opened;
    // Twice: the second look starts only when the first has been taken in.
    check("(the holder has looked twice)", await until(() => a.sees(8788, "Beta") > 1, 15_000));
    b.h.release();
    check("a bridge that only the holder's own look saw counts too", /"Beta" was open/.test(await write(a)) && landed.length === 0);
  }
});

part("opened again", async () => {
  console.log("\nwhat is remembered of a bridge that has ended:");
  {
    const clock = fakeClock();
    const m = bridgeMemory(clock);
    const alpha = clientRow({ connId: "c1", file: "Alpha", instanceId: "i-a" }), beta = clientRow({ connId: "c2", file: "Beta", instanceId: "i-b" });
    m.saw(8788, "1", 1, [alpha, beta]);
    m.ended(8788);
    check("the files of a bridge that ended are missing until they are back", m.missing([]).length === 2 && m.missing([clientRow({ connId: "c9", file: "Alpha", instanceId: "i-a" })]).length === 1);
    check("…a file of the same name in another window is not taken for one", m.missing([clientRow({ connId: "c9", file: "Beta", instanceId: "i-x" })]).length === 1);
    clock.advance(LOST_FILE_MS - 1);
    const before = m.missing([]).length;
    clock.advance(1);
    check("…or as long as a hidden window needs for three ports, a minute each", LOST_FILE_MS > 180_000 && before === 1 && m.missing([]).length === 0);
    m.saw(8787, "1", 1, [alpha]);
    m.saw(8787, "2", 1, [beta]);
    check("a new bridge on a port means the one before it has ended", m.missing([beta]).length === 1);
  }

  console.log("\na file whose plugin was opened again, after its bridge has ended:");
  {
    const back = (o: { fileKey?: string; on?: number } = {}): FakePlugin => {
      const p = fakePlugin(at(o.on ?? 8787), { token: TOKEN, hello: { instanceId: "i-again", file: "Alpha", pluginVersion: BRIDGE_VERSION, ...(o.fileKey ? { fileKey: o.fileKey } : {}) }, on: { write: () => { landed.push("Alpha again"); return wrote; } } });
      plugins.push(p);
      return p;
    };
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream(); await shared(a);
    const alpha = file(8787, "Alpha");
    await alpha.opened;
    const id = await idOf(b, "Alpha");
    a.h.release(); alpha.stop();
    await b.h.upstream();
    await back().opened;
    check("the only open file is used without a name, and by its name", await write(b) === "" && await write(b, "Alpha") === "" && landed.join() === "Alpha again,Alpha again");
    check("…nothing is said to be missing", (await b.route.listing()).sure);
    check("…and the id of the old window still names only that window", /has ended/.test(await write(b, id)) && landed.length === 2);

    const row = (connId: string, file: string | null, instanceId: string | null, connectedAt: number, fileKey: string | null = null) => clientRow({ connId, file, instanceId, connectedAt, uptimeMs: 1000 - Math.min(connectedAt, 1000), fileKey });
    /** A bridge with `rows`, seen last at 1000, has ended. */
    const lost = (...rows: Array<ReturnType<typeof row>>) => { const m = bridgeMemory(fakeClock()); m.saw(8788, "1", 1, rows); m.ended(8788); return m; };
    const one = row("c1", "Beta", "i-1", 10), again = row("c9", "Beta", "i-9", 2000);
    check("one lost and one newer window with that name: it is back", lost(one).missing([again]).length === 0);
    check("two lost files with that name, one newer window: both stay missing", lost(one, row("c2", "Beta", "i-2", 20)).missing([again]).length === 2);
    check("one lost, two newer windows with that name: it stays missing", lost(one).missing([again, row("c8", "Beta", "i-8", 2100)]).length === 1);
    check("a window that was open beside it is not it", lost(one).missing([row("c3", "Beta", "i-3", 500)]).length === 1);
    check("a name that only looks alike is not it", lost(one).missing([row("c9", "beta", "i-9", 2000)]).length === 1);
    check("a file key that differs, or that only one has, is not it", lost(row("c1", "Beta", "i-1", 10, "K1")).missing([row("c9", "Beta", "i-9", 2000, "K2")]).length === 1 && lost(one).missing([row("c9", "Beta", "i-9", 2000, "K2")]).length === 1);
    check("nor is a window on a bridge that is not used", lost(one).missing([], [again]).length === 1 && lost(one).missing([], [row("c9", "Beta", "i-1", 2000)]).length === 0);
    {
      // Both were open; one is only on a new connection.
      const m = bridgeMemory(fakeClock());
      m.saw(8787, "1", 1, [row("c3", "Beta", "i-3", 500)]);
      m.saw(8788, "1", 1, [one]);
      m.ended(8787); m.ended(8788);
      check("a window seen before, on a new connection, is itself and no other", m.missing([row("c9", "Beta", "i-3", 2000)]).map((l) => l.row?.instanceId).join() === "i-1");
    }
    {
      const m = bridgeMemory(fakeClock());
      m.saw(8787, "1", 1, [row("c3", "Beta", "i-3", 500)]);
      m.saw(8788, "1", 1, [one]);
      m.ended(8788);
      const first = m.missing([again]).length;
      m.ended(8787);
      check("one newer window stands for one lost file, not for the next one too", first === 0 && m.missing([again]).map((l) => l.row?.instanceId).join() === "i-3");
    }
    {
      const m = lost(one);
      m.saw(8788, "2", 1, [again]);
      m.ended(8788);
      check("opened again and lost again before anyone asked: one file, not two", m.missing([]).length === 1 && m.missing([row("c10", "Beta", "i-10", 5000)]).length === 0);
    }
    {
      // Nobody looked for a while before the end: a second Beta can have been opened in that time, and be the one that connects.
      const late = (ms: number, ...rows: Array<ReturnType<typeof row>>) => { const clock = fakeClock(), m = bridgeMemory(clock); m.saw(8788, "1", 1, rows); clock.advance(ms); return { m, clock }; };
      const ended = (ms: number, r = one): number => { const { m } = late(ms, r); m.ended(8788); return m.missing([again]).length; };
      check("the name counts when the bridge was looked at in the last seconds before it was found gone, and not after a longer time", ended(LOOKED_MS) === 0 && ended(LOOKED_MS + 1) === 1);
      check("…the same for a window lost before it said its file", ended(LOOKED_MS, row("c2", null, null, 990)) === 0 && ended(LOOKED_MS + 1, row("c2", null, null, 990)) === 1);
      const { m, clock } = late(LOOKED_MS + 1, one);
      m.saw(8788, "2", 1, [again]);
      check("…and when the next bridge on that port is what shows the end", m.missing([again]).length === 1);
      clock.advance(1000);
      check("…asking again soon does not make it sure", m.missing([again]).length === 1 && m.missing([row("c9", "Beta", "i-1", 2000)]).length === 0);
      const slow = late(LOOKED_MS + 1);
      slow.m.saw(8788, "1", 1, [one], 0);
      slow.m.ended(8788);
      check("…a look counts from when it was asked for, not from when its answer was used", slow.m.missing([again]).length === 1);
    }
    {
      // Two looks at once: the one that was asked first is answered last, and says what was.
      const clock = fakeClock(), m = bridgeMemory(clock);
      clock.advance(100);
      m.saw(8788, "2", 1, [again], 100);
      m.saw(8788, "1", 1, [one], 50);
      m.ended(8788, false, 50);
      check("an answer to an earlier question does not undo a later one", m.lastOf(8788)?.run === "2" && m.missing([]).length === 0);
    }
    const nameless = row("c2", null, null, 990);
    check("a window lost before it said its file: missing until a newer window has said its own", lost(nameless).missing([]).length === 1 && lost(nameless).missing([row("c9", null, null, 2000)]).length === 1 && lost(nameless).missing([again]).length === 0);
    check("…not when the file beside it comes back", lost(one, nameless).missing([row("c9", "Beta", "i-1", 2000)]).length === 1);
    check("…and one newer window does not stand for two of them, or for one and a named file", lost(nameless, row("c3", null, null, 991)).missing([again]).length === 1 && lost(nameless, one).missing([again]).length === 1);

    // Two windows on files of one name, both open.
    await start();
    const c = proc("session", 8787, { settleMs: 0 }), d = proc("session", 8788, { settleMs: 0 });
    await c.h.upstream(); await d.h.upstream(); await shared(d);
    await back().opened;
    const gone = file(8788, "Alpha");
    await gone.opened;
    await files(c);
    d.h.release(); gone.stop();
    const err = await write(c, "Alpha");
    check("a second file with the same name is still in doubt, and the message says so", landed.length === 0 && /not certain/.test(err) && /same name/.test(err) && /connId/.test(err) && await write(c, await idOf(c, "Alpha")) === "" && landed.join() === "Alpha again");
  }
});

/** Another window on a file named `name`: a plugin that was opened again, or a second file with that name. */
const another = (port: number, name: string, instanceId: string): FakePlugin => {
  const p = fakePlugin(at(port), { token: TOKEN, hello: { instanceId, file: name, pluginVersion: BRIDGE_VERSION }, on: { write: () => { landed.push(instanceId); return wrote; } } });
  plugins.push(p);
  return p;
};

part("idle", async () => {
  console.log("\na file whose plugin was opened again, after an idle time:");
  /** A session with Alpha on its bridge, and one that shares it, asked once. */
  const idle = async (): Promise<{ a: Proc; b: Proc; first: FakePlugin }> => {
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream(); await shared(a);
    const first = file(8787, "Alpha");
    await first.opened;
    await files(b);
    return { a, b, first };
  };
  {
    const { a, b, first } = await idle();
    const said = b.logs.length;
    await sleep(LOOKED_MS + 1000);
    a.h.release(); first.stop();
    await b.h.upstream();
    await another(8787, "Alpha", "i-again").opened;
    const err = await write(b, "Alpha");
    check(`a session that only uses the bridge and was idle: the plugin opened again is reached by its name (${err.split("\n")[0]})`, err === "" && landed.join() === "i-again");
    check("…also without a name, and nothing is said to be missing", await write(b) === "" && (await b.route.listing()).sure);
    check("…the looks it took in between write no log line", b.logs.slice(said).every((l) => !/not answer|waiting|looking/.test(l)));
  }
  {
    // A second file with the name was opened while the session was idle, and is the one that connects.
    const { a, b, first } = await idle();
    await another(8787, "Alpha", "i-second").opened;
    const n = b.sees(8787, "Alpha");
    check("(the idle session has looked since)", await until(() => b.sees(8787, "Alpha") >= n + 4, 15_000));
    a.h.release(); first.stop();
    await b.h.upstream();
    await another(8787, "Alpha", "i-second").opened;
    const err = await write(b, "Alpha"), bare = await write(b);
    check("after an idle time, another file with the lost one's name does not get its change", landed.length === 0 && /not certain/.test(err) && /same name/.test(err) && /give its connId/.test(err) && /not certain/.test(bare));
    check("…its connId works at once", await write(b, await idOf(b, "Alpha")) === "" && landed.join() === "i-second");
  }
  {
    // The bridge took the session's looks and answered none of them in the last seconds.
    const { a, b, first } = await idle();
    frozen.add(8787);
    await sleep(LOOKED_MS + 300);
    await another(8787, "Alpha", "i-second").opened;
    frozen.delete(8787);
    a.h.release(); first.stop();
    await b.h.upstream();
    await another(8787, "Alpha", "i-second").opened;
    check("a session whose looks had no answer: the name stays in doubt", /not certain/.test(await write(b, "Alpha")) && landed.length === 0);
  }
});

part("looks", async () => {
  console.log("\nwhat a session's looks cost the bridges it uses:");
  const quick = { settleMs: 0, tokenRecheckMs: 100 };
  {
    await start();
    const a = proc("session", 8787, { ...quick, settings: { idleMs: 1500 } }), b = proc("session", 8787, quick);
    await a.h.upstream(); await shared(a);
    await file(8787, "Alpha").opened;
    await files(b);
    a.h.clientLeft("stdin closed");
    check("(the bridge serves on: another session used it)", a.h.held().kind === "own");
    const n = b.sees(8787, "Alpha"), t0 = performance.now();
    check("a bridge whose session has gone still ends when idle, looked at the whole time", await until(() => a.h.held().kind === "none", 10_000) && performance.now() - t0 >= 1000 && b.sees(8787, "Alpha") > n + 3);
    await sleep(400);
    check("…and the session that looked opens none by itself", b.h.held().kind !== "own");
  }
  {
    await start();
    const a = proc("session", 8788, quick), b = proc("session", 8789, quick);
    await a.h.upstream(); await shared(a);
    await b.h.upstream();
    await file(8788, "Alpha").opened;
    const c = proc("session", 8787, quick);
    await files(c); // it uses a bridge on another port
    const n = c.sees(8788, "Alpha");
    check("a session that uses a bridge on another port looks at that one", c.h.held().kind === "daemon" && await until(() => c.sees(8788, "Alpha") > n + 2));
    c.h.release();
    await sleep(200);
    const after = c.sees(8788, "Alpha");
    await sleep(500);
    check("…and stops when it ends", c.sees(8788, "Alpha") === after);
    b.h.release();
    const one = proc("one-shot", 8788, quick);
    await files(one);
    const asked = one.sees(8788, "Alpha");
    await sleep(500);
    check("a command does not look by itself", one.sees(8788, "Alpha") === asked);
  }
  {
    // What 0.3.x answers: no run. It counts every question as use.
    await start();
    const old = createBridge(settingsAt(8787), { bindPort: at(8787), settleMs: 0, firstConnId: 1 });
    const { request, isConnected, close } = servedBridge(old);
    const h = await daemonSide(settingsAt(8787)).serve({ port: 8787, request, isConnected, close, listClients: () => old.listClients(), connectionInfo: () => old.connectionInfo() }, { idleMs: 0, signals: false, log: () => {} });
    await file(8787, "Alpha").opened;
    const b = proc("session", 8787, quick);
    await files(b);
    await sleep(150); // a look that was under way
    const n = b.sees(8787, "Alpha");
    await sleep(600);
    check("an older bridge, which counts every look as use, is not looked at", n > 0 && b.sees(8787, "Alpha") === n);
    h.shutdown();
    await sleep(300);
    const next = proc("session", 8787, quick);
    await next.h.upstream(); await shared(next);
    await file(8787, "Alpha").opened;
    check("…until it has ended: the next one is", await until(() => b.sees(8787, "Alpha") > n));
  }
});

// Two MCP sessions as processes, one bridge between them; `second` shares it and is idle when `owner` is killed.
async function sessions(): Promise<{ owner: McpChild; second: McpChild; dial: (from: McpChild, file: string, instanceId: string) => FakePlugin; list: (client: string) => Promise<string>; bound: () => Promise<boolean>; got: string[]; end: () => Promise<void> }> {
  await start();
  const cwd = path.join(BASE, "mcp");
  fs.mkdirSync(cwd, { recursive: true });
  const env = bridgeEnv({ port: 8787, token: TOKEN, set: { DT_TEST_EPHEMERAL_PORT: "1" } });
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } };
  const got: string[] = [];
  const portOf = (m: McpChild): number => Number([...m.stderr().matchAll(/DT_TEST_EPHEMERAL_PORT: \d+ -> (\d+)/g)].at(-1)?.[1] ?? 0);
  const dial = (from: McpChild, name: string, instanceId: string): FakePlugin => {
    const p = fakePlugin(portOf(from), { token: TOKEN, hello: { instanceId, file: name, pluginVersion: BRIDGE_VERSION }, on: { listPages: () => { got.push(instanceId); return malformed({ pages: [], manifest: {} }); } } });
    plugins.push(p);
    return p;
  };
  const owner = startMcp({ env, cwd });
  await owner.rpc("initialize", init);
  await owner.waitFor(/daemon listening/, 20_000);
  const second = startMcp({ env, cwd });
  await second.rpc("initialize", init);
  return {
    owner, second, dial, got,
    list: async (client) => (await second.call("figma_list_pages", { client }, 30_000))?.text ?? "no answer",
    bound: () => until(() => portOf(second) > 0, 20_000),
    end: async () => { second.kill(); owner.kill(); await Promise.all([second.done, owner.done]); },
  };
}

part("processes", async () => {
  console.log("\nreal sessions, the one that holds the bridge killed:");
  const { owner, second, dial, list, bound, got, end } = await sessions();
  await dial(owner, "Alpha", "i-Alpha").opened;
  const beta = dial(owner, "Beta", "i-Beta");
  await beta.opened;
  check("(the second session reaches both)", !/not certain/.test(await list("Beta")) && got.join() === "i-Beta");
  await sleep(LOOKED_MS + 1000);
  owner.kill("SIGKILL");
  await owner.done;
  beta.stop();
  const asked = list("Beta");
  await bound();
  dial(second, "Alpha", "i-Alpha");
  dial(second, "Beta", "i-again");
  const said = await asked;
  check(`a file whose plugin was closed and opened again is reached by its name, however long the session was idle (${said.split("\n")[0]})`, got.join() === "i-Beta,i-again");
  await end();
});

if (posix) part("suspended", async () => {
  console.log("\na real session that was suspended:");
  const { owner, second, dial, list, bound, got, end } = await sessions();
  const beta = dial(owner, "Beta", "i-Beta");
  await beta.opened;
  await list("Beta");
  second.kill("SIGSTOP");
  await sleep(LOOKED_MS + 300);
  await dial(owner, "Beta", "i-second").opened; // it cannot see this one
  owner.kill("SIGKILL");
  await owner.done;
  beta.stop();
  second.kill("SIGCONT");
  const asked = list("Beta");
  await bound();
  dial(second, "Beta", "i-second");
  const said = await asked;
  check("a second file with the name, opened while the session could not look, is not taken for the lost one", got.join() === "i-Beta" && /not certain/.test(said) && /same name/.test(said));
  await end();
});

part("silent", async () => {
  console.log("\na window that never said its file:");
  {
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream(); await shared(a);
    const w = fakePlugin(at(8787), { token: TOKEN, hello: false });
    plugins.push(w);
    await w.opened;
    const seen = await b.route.listClients();
    a.h.release(); w.stop();
    await b.h.upstream();
    await file(8787, "Alpha").opened;
    check("a window lost before it said its file does not block the one that says it next", seen.length === 1 && await write(b) === "" && landed.join() === "Alpha");
  }

  console.log("\na bridge that does not answer:");
  {
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8788, { settleMs: 0 });
    await a.h.upstream(); await b.h.upstream(); await shared(b);
    await file(8787, "Alpha").opened;
    await file(8788, "Beta").opened;
    await files(a);
    frozen.add(8788);
    const err = await write(a);
    check("a change that names no file is refused, saying which bridge is silent", landed.length === 0 && /not certain/.test(err) && /port 8788.*is not answering/.test(err));
    check("…a read too", /not certain/.test(await fileOf(a) ?? ""));
    const seen = await a.route.listing();
    check("the listing says so, with the files it had", seen.clients.length === 1 && !seen.sure && seen.notes.some((n) => /not answering/.test(n) && /"Beta"/.test(n)));
    check("a file that is here is reached by name", await write(a, "Alpha") === "" && landed.join() === "Alpha");
    check("one that is there is refused with the reason", /no connected Figma file matches 'Beta'[\s\S]*not answering/.test(await write(a, "Beta")));
    frozen.delete(8788);
    check("it is used again as soon as it answers", await files(a) === "Alpha,Beta" && await write(a, "Beta") === "" && landed.join() === "Alpha,Beta");
  }
});

if (posix) part("stopped", async () => {
  console.log("\na process that is stopped:");
  {
    // The same with a real process that is stopped.
    await start();
    const a = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream();
    await file(8787, "Alpha").opened;
    const cwd = path.join(BASE, "cwd2");
    fs.mkdirSync(cwd, { recursive: true });
    const s = startChild([DTWIN, "serve"], { cwd, env: bridgeEnv({ port: 8788, token: TOKEN, set: { DT_TEST_EPHEMERAL_PORT: "1" } }) });
    await s.waitFor(/daemon listening/, 20_000);
    const port = Number([...s.stderr().matchAll(/DT_TEST_EPHEMERAL_PORT: \d+ -> (\d+)/g)].at(-1)?.[1]);
    const beta = fakePlugin(port, { token: TOKEN, hello: { instanceId: "i-Beta", file: "Beta", pluginVersion: BRIDGE_VERSION }, on: { write: () => { landed.push("Beta"); return wrote; } } });
    plugins.push(beta);
    await beta.opened;
    check("(both files are listed)", await files(a) === "Alpha,Beta");
    s.kill("SIGSTOP");
    check("a stopped process: a change that names no file is refused", /not answering/.test(await write(a)) && landed.length === 0);
    const t0 = performance.now();
    check("…and so is the next, without the long wait", /not answering/.test(await write(a)) && landed.length === 0 && performance.now() - t0 < 5000);
    s.kill("SIGCONT");
    let back = "";
    for (const t0 = performance.now(); back !== "Alpha,Beta" && performance.now() - t0 < 10_000; await sleep(50)) back = await files(a);
    check("it goes on: its file is there again", back === "Alpha,Beta" && /2 Figma files/.test(await write(a)));
    s.kill("SIGTERM");
    await s.done;
  }
});

/** `dtwin serve` as a process, for port 8788. `token`: undefined is the saved one. */
async function serveChild(token?: string): Promise<{ s: Child; port: number }> {
  const cwd = path.join(BASE, "cwd3");
  fs.mkdirSync(cwd, { recursive: true });
  const s = startChild([DTWIN, "serve"], { cwd, env: bridgeEnv({ port: 8788, token: token ?? "", set: { DT_TEST_EPHEMERAL_PORT: "1" } }) });
  await s.waitFor(/daemon listening/, 20_000);
  return { s, port: Number([...s.stderr().matchAll(/DT_TEST_EPHEMERAL_PORT: \d+ -> (\d+)/g)].at(-1)?.[1]) };
}
/** Every connection this process has made to `sock` since. */
function dialled(sock: string): { all: net.Socket[]; stop(): void } {
  const made: net.Socket[] = [], real = net.createConnection;
  const spy = (...a: unknown[]): net.Socket => { const c = Reflect.apply(real, net, a) as net.Socket; if (a[0] === sock) made.push(c); return c; };
  net.createConnection = spy;
  return { all: made, stop() { net.createConnection = real; } };
}
const sockOf = (port: number): string => { const a = daemonAddressOf(settingsAt(port)); return a.ok ? a.sock : ""; };

if (posix) part("queue", async () => {
  console.log("\nlooks at a process that is stopped:");
  // Looks fifty times as often as the real ones, each with a wait as much shorter.
  const often = { settleMs: 0, tokenRecheckMs: 20, askMs: 40 };
  {
    await start();
    const a = proc("session", 8787, often), b = proc("session", 8787, often);
    await a.h.upstream(); await shared(a);
    await file(8787, "Alpha").opened;
    const { s, port } = await serveChild(TOKEN);
    const beta = fakePlugin(port, { token: TOKEN, hello: { instanceId: "i-Beta", file: "Beta", pluginVersion: BRIDGE_VERSION } });
    plugins.push(beta);
    await beta.opened;
    await files(b);
    check("(both look at it)", await until(() => a.sees(8788, "Beta") > 0 && b.sees(8788, "Beta") > 1));
    s.kill("SIGSTOP");
    await sleep(100);
    const d = dialled(sockOf(8788));
    await sleep(2000);
    // One each, or none where the last look before was the one that stayed.
    check(`a hundred turns later each process has at most one connection waiting there (${d.all.length} made)`, d.all.length <= 2);
    const before = d.all.length;
    const said = [await write(a), await write(a), await write(b), await write(a)];
    check(`…requests are refused, and add none (${d.all.length - before})`, said.every((e) => /not answering/.test(e)) && landed.length === 0 && d.all.length === before);
    const n = a.sees(8788, "Beta"), t0 = performance.now();
    s.kill("SIGCONT");
    check("it is seen soon after it goes on", await until(() => a.sees(8788, "Beta") > n, 5000) && performance.now() - t0 < 2000);
    check("…its files are used again", await files(a) === "Alpha,Beta");
    s.kill("SIGSTOP");
    await sleep(300);
    s.kill("SIGKILL");
    await s.done;
    check("killed while they wait for it: its file is known to be missing at once", await until(() => a.h.held().kind === "own") && /"Beta" was open/.test(await write(a)) && landed.length === 0);
    const now = d.all.length;
    a.h.release(); b.h.release();
    await sleep(100);
    check(`…and no connection is left open (${now} made)`, d.all.every((c) => c.destroyed));
    d.stop();
  }
  {
    // One of an older version, which is only connected to: it answers a status without a run.
    await start();
    fs.mkdirSync(path.dirname(sockOf(8788)), { recursive: true, mode: 0o700 });
    fs.rmSync(sockOf(8788), { force: true }); // the one that was killed left it
    const script = path.join(BASE, "older.ts");
    fs.writeFileSync(script, `import net from "node:net";
      let asked = 0;
      net.createServer((c) => { c.on("error", () => {}); c.on("data", () => { asked++; c.write(JSON.stringify({ ok: true, result: { daemon: true, pid: process.pid, clients: [], asked } }) + "\\n"); }); }).listen(process.argv[2], () => console.error("up"));`);
    const old = startChild([script, sockOf(8788)]);
    check("(it is up)", await old.waitFor(/up/, 10_000));
    const a = proc("session", 8787, often);
    await a.h.upstream();
    const d = dialled(sockOf(8788));
    check("(it is looked at)", await until(() => d.all.length > 5));
    check("an older one that answers: every connection is closed again", await until(() => d.all.slice(0, -2).every((c) => c.destroyed)));
    old.kill("SIGSTOP");
    await sleep(200);
    const n = d.all.length;
    await sleep(1000);
    check(`an older one that is stopped: no more connections either (${d.all.length - n})`, d.all.length - n <= 1);
    const m = d.all.length;
    old.kill("SIGCONT");
    check("…and it is looked at again once it goes on", await until(() => d.all.length > m + 3));
    old.kill();
    await old.done;
    d.stop();
  }
});

if (posix) part("full queue", async () => {
  console.log("\na process that is stopped and takes no more connections:");
  await start();
  const config = process.env.DESIGNTWIN_CONFIG_DIR ?? "", saved = path.join(config, "bridge-token"), record = path.join(config, "bridge-8788.json");
  fs.mkdirSync(config, { recursive: true, mode: 0o700 });
  fs.writeFileSync(saved, TOKEN + "\n", { mode: 0o600 });
  const settings = { token: { ok: true, resolved: { token: TOKEN, source: "file", path: saved, created: false } } } as const;
  const a = proc("session", 8787, { settleMs: 0, settings });
  await a.h.upstream(); await shared(a);
  await file(8787, "Alpha").opened;
  const { s, port } = await serveChild();
  const beta = fakePlugin(port, { token: TOKEN, hello: { instanceId: "i-Beta", file: "Beta", pluginVersion: BRIDGE_VERSION } });
  plugins.push(beta);
  await beta.opened;
  s.kill("SIGSTOP");
  const waiting: net.Socket[] = [];
  const more = (): Promise<boolean> => new Promise((r) => {
    const c = net.createConnection(sockOf(8788));
    waiting.push(c);
    const t = setTimeout(() => r(false), 1000);
    c.on("connect", () => { clearTimeout(t); r(true); });
    c.on("error", () => { clearTimeout(t); r(false); });
  });
  while (waiting.length < 10_000 && await more());
  check(`(its queue is full: ${waiting.length - 1})`, waiting.length < 10_000);
  // Each command is new: it never saw that bridge, and asks the session, which shares its own.
  const command = async (): Promise<{ err: string; ms: number }> => {
    const c = proc("one-shot", 8787, { settings }), t0 = performance.now();
    const err = await write(c);
    c.h.release();
    return { err, ms: performance.now() - t0 };
  };
  const { err } = await command();
  check(`a new command that names no file is refused, and told which process it is (${err.split("\n")[0]})`, landed.length === 0 && /not certain/.test(err) && err.includes(`port 8788 (pid ${s.child.pid}) is not answering`));
  const at8788 = daemonSide({ ...settingsAt(8788), ...settings });
  check("…stop and serve do not take it for gone either", /takes no more connections.*Nothing was stopped/.test(await errOf(at8788.stop())) && /takes no more connections/.test(await errOf(at8788.assertNoDaemon())) && fs.existsSync(sockOf(8788)));

  const text = fs.readFileSync(record, "utf8");
  s.kill("SIGKILL");
  await s.done;
  for (const c of waiting) c.destroy();
  check("(it left its socket and its record behind)", fs.existsSync(record) && fs.existsSync(sockOf(8788)));
  a.h.release();
  await sleep(100);
  // A session that never saw the one that crashed.
  const b = proc("session", 8787, { settleMs: 0, settings });
  await b.h.upstream(); await shared(b);
  await file(8787, "Alpha").opened;
  const crashed = await command();
  check(`after a crash nothing is refused, nor held up (${crashed.ms.toFixed(0)} ms; ${crashed.err})`, crashed.err === "" && landed.join() === "Alpha" && crashed.ms < 3000);
  // Its pid has gone to another program, which started later. ps counts whole seconds.
  const other = startChild(["-e", "console.error('up'); setInterval(() => {}, 1000)"]);
  await other.waitFor(/up/, 10_000);
  const was = JSON.parse(text) as { at: number };
  fs.writeFileSync(record, JSON.stringify({ ...was, pid: other.child.pid, at: was.at - 5000 }) + "\n", { mode: 0o600 });
  const reused = await command();
  check(`…nor when another program has its pid by now (${reused.ms.toFixed(0)} ms; ${reused.err})`, reused.err === "" && landed.join() === "Alpha,Alpha" && reused.ms < 3000);
  check("…which goes on undisturbed", other.exit() === null);
  const pid = other.child.pid ?? 0, now = Date.now();
  check("the same where no record says it: a process seen now runs, one that started since it was seen is another", await stillRuns(pid, now) && !await stillRuns(pid, now - 60_000));
  other.kill();
  await other.done;
  check("…and one that ended is gone", !await stillRuns(pid, now));
  const again = await serveChild();
  check("…and a new bridge takes the place", again.port > 0 && /daemon listening/.test(again.s.stderr()));
  again.s.kill("SIGTERM");
  await again.s.done;
});

part("token", async () => {
  console.log("\nanother token, or a bridge that cannot show which it uses:");
  {
    await start();
    const a = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream(); await shared(a);
    await file(8787, "Alpha").opened;
    const other = proc("session", 8788, { settleMs: 0, settings: { token: tokenOf("another-token") } });
    await other.h.upstream(); await shared(other);
    const mine = await other.route.listing();
    // On Windows the token names the pipe, so a bridge with another one cannot be found: nothing is said of it there.
    const told = (notes: readonly string[]): boolean => (posix ? notes.some((n) => /port 8787.*different bridge token/.test(n) && !/Alpha/.test(n)) : notes.length === 0);
    check(`a session with another token sees no file of the other port's bridge, and ${posix ? "is told of that bridge" : "nothing tells it of that bridge (Windows)"}`, mine.clients.length === 0 && mine.sure && told(mine.notes));
    check("…and reaches none, by name or by id", /not connected|no connected/.test(await write(other, "Alpha")) && /no connected/.test(await write(other, await idOf(a, "Alpha"))) && landed.length === 0);
    await open(8788, "Beta", { token: "another-token", on: { write: () => { landed.push("Beta"); return wrote; } } }).opened;
    check("a request that names no file goes to its own file: no window can be on both", await write(other) === "" && landed.join() === "Beta");
    check("…from the other session too", await write(a) === "" && landed.join() === "Beta,Alpha");
    check("its own file is reached by name", await write(other, "Beta") === "" && landed.join() === "Beta,Alpha,Beta");
    const both = await other.route.listing();
    check(posix ? "the listing still names that bridge, as something that leaves no doubt" : "the listing has its own file and leaves no doubt (Windows)", both.sure && both.clients.map((c) => c.file).join() === "Beta" && told(both.notes));
    const absent = await write(other, "Alpha");
    check(posix ? "…and so does the refusal of a file that is not here" : "…a file that is not here is refused, without a word of that bridge (Windows)",
      /no connected Figma file matches 'Alpha'/.test(absent) && /different bridge token/.test(absent) === posix && landed.join() === "Beta,Alpha,Beta");

    const right = daemonSide(settingsAt(8787), true);
    check("a bridge proves its token to one that has it, and to nobody else", await right.sameToken(TOKEN) === true && await right.sameToken("another-token") === false);
    const status = JSON.stringify(await right.status());
    check("its status says nothing about the token", !/oken|ingerprint/.test(status));
    const key = ipcKey(TOKEN), nc = "a".repeat(64);
    check("the two halves of the proof differ, and hold for one port", !macEqual(peerProof(key, "asker", 8787, nc), peerProof(key, "bridge", 8787, nc)) && !macEqual(peerProof(key, "bridge", 8788, nc), peerProof(key, "bridge", 8787, nc)));

    // doctor's look, on a port of its own.
    const seen = await bridgeObserver({ ...settingsAt(await freePort()), peers: [8787, 8788] }).holder();
    check(`dtwin doctor sees the files of the bridge with its token, and ${posix ? "names the other bridge" : "cannot name the other bridge (Windows)"}`, "via" in seen && seen.via === "daemon" && (seen.status.clients ?? []).map((c) => c.file).join() === "Alpha" && (posix ? (seen.beside ?? []).some((n) => /port 8788/.test(n)) : !seen.beside));

    other.h.release();
    check("once that bridge has ended, its files are not missed", await write(a) === "" && landed.join() === "Beta,Alpha,Beta,Alpha" && (await a.route.listing()).sure);
  }
  {
    await start();
    // What 0.3.x answers: no run, no proof, no version, and ids that start at c1.
    const old = createBridge(settingsAt(8788), { bindPort: at(8788), settleMs: 0, firstConnId: 1 });
    const { request, isConnected, close } = servedBridge(old);
    const h = await daemonSide(settingsAt(8788)).serve({ port: 8788, request, isConnected, close, listClients: () => old.listClients(), connectionInfo: () => old.connectionInfo() }, { idleMs: 0, signals: false, log: () => {}, version: null });
    const a = proc("session", 8787, { settleMs: 0 });
    await a.h.upstream();
    await file(8787, "Alpha").opened;
    check("an older bridge with no file on it does not get in the way", await write(a) === "" && landed.join() === "Alpha");
    await file(8788, "Beta").opened;
    const err = await write(a);
    // Another dtwin version is not worked through, whether or not it can show its token (it can on Windows, where the
    // pipe proves it): the refusal names it and how to stop it.
    const older = /An older dtwin \(from before 0\.4\.0, pid \d+\) is still running and holds the bridge on port 8788/;
    check(`with one, a request that names no file is refused, saying what that bridge is and how to stop it (#314) (${err})`, landed.join() === "Alpha" && /not certain/.test(err) && older.test(err) && err.includes("`FIGMA_BRIDGE_PORT=8788 dtwin --stop`"));
    check("the file that is here is reached by name; the other is not used", await write(a, "Alpha") === "" && older.test(await write(a, "Beta")) && landed.join() === "Alpha,Alpha");
    landed = [];
    // On its own port too (the 0.3.1 → 0.4.0 upgrade: the daemon left running was used, by its old code, without a word).
    const b = proc("session", 8788);
    const refused = await write(b, "Beta");
    check(`a session on that bridge's own port does not use it either, and says how to stop it (${refused})`,
      /^an older dtwin \(from before 0\.4\.0, pid \d+\) is still running and holds the bridge on port 8788; this one is v/.test(refused) && refused.includes("Stop the older one: `dtwin --stop`") && landed.length === 0 && b.h.held().kind === "none");
    check("…and it is still running: nothing was stopped", (await daemonSide(settingsAt(8788)).status())?.daemon === true);
    h.shutdown();
  }
});

part("old plugin", async () => {
  console.log("\na plugin from before 0.2.0:");
  {
    await start();
    const a = proc("session", 8787, { settleMs: 0 }), b = proc("session", 8788, { settleMs: 0 });
    await a.h.upstream(); await shared(a);
    await b.h.upstream(); await shared(b);
    const said = async (p: Proc): Promise<string> => [await write(p), await write(p, "Alpha"), await write(p, "c1"), ...(await p.route.listing()).notes].join("\n");
    // The command its window names, as a process: it asks the bridges that are up over their sockets, all in this suite's folder.
    const showToken = () => dtwin(["--show-token"], { env: bridgeEnv({ token: TOKEN, set: { DT_TEST_PEERS: "0" } }) });
    const before = await showToken();
    check("none: no word of one in an error, a listing, doctor's look or --show-token", !(await said(a)).includes("0.2.0") && before.stdout.trim() === TOKEN && before.stderr === "");
    await fakePlugin(at(8788), { token: TOKEN, legacyUrlToken: true }).opened.catch(() => {});
    check("one refused on another port's bridge: every refusal and the listing say so, once each", (await said(a)).split(oldPluginNote).length === 5);
    const doctorSees = async (): Promise<boolean> => { const s = await bridgeObserver({ ...settingsAt(await freePort()), peers: [8787, 8788] }).holder(); return "via" in s && s.via === "daemon" && s.status.oldPlugin === true; };
    check("…and so does doctor's look", await doctorSees());
    const shown = await showToken();
    check("--show-token adds it on stderr; stdout is the token alone", shown.status === 0 && shown.stdout === TOKEN + "\n" && shown.stderr === `[dtwin] note: ${oldPluginNote}\n`);
    await file(8788, "Alpha").opened;
    check("a current plugin has connected: nothing says it any more", !(await said(a)).includes("0.2.0") && !(await doctorSees()) && (await showToken()).stderr === "");
  }
});

for (const run of [1, 2, 3]) part(`random-${run}`, async () => {
  console.log(`\nat random (${run} of 3):`);
  {
    // Three windows walking the ports, sessions on all three; bridges start, end and stop answering in any order. Every
    // command says which file it is meant for (or none), and the files note what reached them.
    const seed = (Number(process.env.DT_FUZZ_SEED) || (Date.now() % 1_000_000)) + (run - 1) * 1_000_003;
    let state = seed;
    const rnd = (n: number): number => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 0x80000000) * n); };
    const pick = <T>(xs: readonly T[]): T | undefined => xs[rnd(xs.length)];
    await start();
    const got = new Map<number, string[]>();
    const names = ["Alpha", "Beta", "Gamma"];
    // Gamma is slow, as a hidden window is: its walk of the ports outlasts every settle.
    names.forEach((n, i) => win(n, [60, 200, 1500][i] ?? 60, (_cmd, args) => { const k = (args as { ops?: Array<{ k: number }> }).ops?.[0]?.k ?? -1; got.set(k, [...(got.get(k) ?? []), n]); return wrote; }, 8787 + i));
    interface Live { p: Proc; knows: boolean; ids: Map<string, string> }
    const live: Live[] = [];
    const add = (): void => { live.push({ p: proc("session", 8787 + rnd(3), { settleMs: 300, shareWaitMs: 200 }), knows: false, ids: new Map() }); };
    add(); add();
    const wrong: string[] = [];
    let served = 0, refused = 0, k = 0;
    const jobs: Promise<void>[] = [];
    // Longer on a machine so busy that hardly anything was served.
    const t0 = performance.now(), going = (): boolean => { const ms = performance.now() - t0; return ms < RANDOM_MS || (served <= 20 && ms < RANDOM_MS + 30_000); };
    while (going()) {
      const act = rnd(20);
      if (act === 0 && live.length < 4) add();
      else if (act === 1 && live.length > 1) live.splice(rnd(live.length), 1)[0]?.p.h.release();
      else if (act === 2) { const port = 8787 + rnd(3); frozen.add(port); setTimeout(() => frozen.delete(port), 200 + rnd(1200)); }
      else if (act < 6) {
        const l = pick(live);
        if (l) jobs.push(l.p.route.listing().then(({ clients }) => {
          for (const c of clients) if (c.file) l.ids.set(c.connId, c.file);
          if (clients.length === names.length) l.knows = true;
        }, () => { /* no bridge right now */ }));
      } else {
        const l = pick(live);
        if (l) {
          const n = ++k, how = rnd(3), id = pick([...l.ids]), name = pick(names) ?? "";
          const [target, meant] = how === 0 ? [undefined, null] : how === 1 || !id ? [name, name] : id;
          const knew = l.knows;
          jobs.push(errOf(l.p.route.request("write", malformed({ ops: [{ k: n }] }), target === undefined ? {} : { target })).then((err) => {
            const on = got.get(n) ?? [];
            if (err === "") served++; else refused++;
            // A session that has seen all three can never take one of them for the only one.
            const good = on.length === 0 || (on.length === 1 && (meant === null ? !knew : on[0] === meant));
            if (!good) wrong.push(`#${n} for ${meant ?? "no file"} (${target ?? "-"}) reached ${on.join()}`);
          }));
        }
      }
      await sleep(rnd(120));
    }
    frozen.clear();
    await Promise.race([Promise.all(jobs), sleep(60_000)]);
    check(`every change reached the file it was meant for, once, or none (seed ${seed}: ${served} served, ${refused} refused${wrong.length ? "; WRONG " + wrong.slice(0, 5).join("; ") : ""})`, wrong.length === 0 && served > 20 && refused > 0);
  }
});

runParts(import.meta.path, async () => {
  await fresh();
  fs.rmSync(BASE, { recursive: true, force: true });
});

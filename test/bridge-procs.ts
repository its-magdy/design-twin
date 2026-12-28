// Several dtwin "processes" in one: each a bridge holder of its own, with real bridges (server-core), real daemon sockets
// and the real plugin handshake. For the suites about bridges that several processes share (bridge-sessions, bridge-files).
// Nothing here comes near ports 8787-8789 or a real session's socket: the three ports are mapped to free ones, and TMPDIR
// and the config folder are private to the suite that imports this.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fakePlugin, type FakePlugin, type Handlers } from "./fake-plugin.ts";
import { settingsAt } from "./bridge-settings.ts";
import { bridgeHolder, daemonSide, type Holder, type Lifetime } from "../bridge/src/bridge-holder.ts";
import { SilentHolderError } from "../bridge/src/daemon.ts";
import type { BridgeSettings } from "../bridge/src/settings.ts";
import { createBridge } from "../bridge/src/server-core.ts";
import { createRoute, type Route } from "../bridge/src/route.ts";
import { portHolder } from "../bridge/src/port-probe.ts";
import { BRIDGE_VERSION } from "../bridge/src/staleness.ts";

export const posix = process.platform !== "win32";
// Its own for each process: on Windows the token names the pipe, and a suite's parts run at the same time (parts.ts).
export const TOKEN = `bridge-sessions-test-token-${process.pid}`;
export const BASE = fs.mkdtempSync(path.join(posix ? "/tmp" : os.tmpdir(), "dt-bs-")); // short: a socket path has a limit
export const setTmp = (dir: string): void => { fs.mkdirSync(dir, { recursive: true }); for (const k of ["TMPDIR", "TEMP", "TMP"]) process.env[k] = dir; };
setTmp(path.join(BASE, "t"));
delete process.env.XDG_RUNTIME_DIR;
delete process.env.FIGMA_BRIDGE_TOKEN_FILE;
process.env.DESIGNTWIN_CONFIG_DIR = path.join(BASE, "config");
process.env.FIGMA_BRIDGE_TOKEN = TOKEN;
process.env.DT_TEST_PEERS = "1";

// Outside the range the system picks ports from for itself: there, any connection made between this look and the bind
// can take the port. Each process starts at a hundred of its own (DT_TEST_SLOT: parts.ts).
const FROM = 20_000, PORTS = 12_000;
let nextPort = (Number(process.env.DT_TEST_SLOT ?? process.pid * 13) * 100) % PORTS;
/** A port nothing listens on, not given out before by this process. */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = FROM + (nextPort++ % PORTS);
    if (await new Promise<boolean>((r) => { const s = net.createServer().on("error", () => r(false)).listen(port, "127.0.0.1", () => s.close(() => r(true))); })) return port;
  }
}
let real = new Map<number, number>();
export const at = (port: number): number => real.get(port) ?? 0;
export const all: Holder[] = [];
export const plugins: FakePlugin[] = [];
export const servers: Array<{ stop(): unknown }> = [];
const wins: Win[] = [];
/** Everything of the last case let go, and three ports nobody has used. */
export async function fresh(): Promise<void> {
  for (const p of plugins.splice(0)) p.stop();
  for (const w of wins.splice(0)) w.stop();
  for (const h of all.splice(0)) h.release();
  for (const s of servers.splice(0)) s.stop();
  frozen.clear();
  await sleep(30);
  real = new Map([[8787, await freePort()], [8788, await freePort()], [8789, await freePort()]]);
}

/** `sees`: how often it has had an answer from the bridge on `port` with `file` on it, whoever in it asked. */
export interface Proc { h: Holder; logs: string[]; route: Route; sees(port: number, file: string): number }
/** The ports whose bridge takes connections and answers nothing, as a stopped or very busy process does. */
export const frozen = new Set<number>();
/** A failed bind says which real port it was, too: the message has only the mapped one. */
const realPortSaid = (port: number, tell?: (e: Error) => void): { onListenError?: (e: Error) => void } =>
  (tell ? { onListenError: (e) => { e.message += ` [in this suite: really port ${at(port)}]`; tell(e); } } : {});
/** One "process": a holder with the real factory and socket. `socketMs`: how long after its port its socket comes up; `socketAfter`: what that waits for. `askMs`: no question to a bridge waits longer. */
export function proc(lifetime: Lifetime, port = 8787, o: { socketMs?: number; socketAfter?: Promise<unknown>; settings?: Partial<BridgeSettings>; settleMs?: number; shareWaitMs?: number; firstConnId?: number; tokenRecheckMs?: number; askMs?: number } = {}): Proc {
  const logs: string[] = [];
  const answers: string[] = [];
  const base = settingsAt(port);
  const h = bridgeHolder(lifetime, {
    settings: { ...base, peers: [8787, 8788, 8789].filter((p) => p !== port), ...o.settings },
    createBridge: (s, opts) => createBridge(s, { ...opts, ...realPortSaid(s.port, opts.onListenError), bindPort: at(s.port), ...(o.settleMs !== undefined ? { settleMs: o.settleMs } : {}), ...(o.firstConnId !== undefined ? { firstConnId: o.firstConnId } : {}) }),
    daemon(s, look) {
      const d = daemonSide(s, look);
      const still = (): boolean => frozen.has(s.port);
      const silent = async (): Promise<never> => { await sleep(20); throw new SilentHolderError("the test socket", 20); };
      return {
        ...d,
        async status(ms, hold) {
          const st = await (still() ? silent() : d.status(o.askMs === undefined ? ms : Math.min(ms ?? Infinity, o.askMs), hold));
          for (const c of st?.clients ?? []) answers.push(`${s.port} ${c.file}`);
          return st;
        },
        connect: async () => (still() ? null : d.connect()),
        listening: async () => (still() ? "yes" : d.listening()),
        knock: async (ms, hold) => (still() ? "yes" : d.knock(Math.min(ms, o.askMs ?? ms), hold)),
        async serve(b, so) { await sleep(o.socketMs ?? 0); await o.socketAfter; return d.serve(b, { ...so, signals: false }); },
      };
    },
    portHolder: (p, ms) => portHolder(at(p), ms),
    ...(o.shareWaitMs !== undefined ? { shareWaitMs: o.shareWaitMs } : {}),
    ...(o.tokenRecheckMs !== undefined ? { tokenRecheckMs: o.tokenRecheckMs } : {}),
    log: (m) => logs.push(m),
  });
  all.push(h);
  const oneShot = lifetime === "one-shot";
  let up: ReturnType<Holder["upstream"]> | null = null;
  return { h, logs, sees: (on, file) => answers.filter((x) => x === `${on} ${file}`).length, route: createRoute(() => (oneShot ? (up ??= h.upstream()) : h.upstream()), { connectWaitMs: oneShot ? 8000 : 0, oneShot, namedWaitMs: 4000 }) };
}
export function open(port: number, file: string, o: { on?: Handlers; token?: string; redialMs?: number; key?: string } = {}): FakePlugin {
  const p = fakePlugin(at(port), {
    token: o.token ?? TOKEN, hello: { instanceId: "i-" + file, file, page: "Home", pluginVersion: BRIDGE_VERSION, ...(o.key ? { fileKey: o.key } : {}) },
    on: { ping: () => ({ pong: true, page: "Home", file }), ...o.on },
    ...(o.redialMs ? { redial: { everyMs: o.redialMs } } : {}),
  });
  plugins.push(p);
  return p;
}
export const errOf = async (p: Promise<unknown>): Promise<string> => { try { await p; return ""; } catch (e) { return e instanceof Error ? e.message : String(e); } };
/** The file that answers a ping, or the error: a check then fails by name instead of ending the suite. */
export const fileOf = (p: Proc, target?: string): Promise<string | null> => p.route.request("ping", {}, target === undefined ? {} : { target }).then((r) => r.reply.file, (e: unknown) => String(e));
export const files = async (p: Proc): Promise<string> => (await p.route.listClients()).map((r) => r.file).sort().join(",");
export const until = async (fn: () => boolean, ms = 5000): Promise<boolean> => { for (const t0 = performance.now(); performance.now() - t0 < ms; await sleep(10)) if (fn()) return true; return fn(); };
/** Its socket is up: other processes can find its bridge. A holder answers upstream() once it has the port, and its socket
 *  comes up after that, so a case where another process is to find the bridge waits for this first. */
export const shared = (p: Proc): Promise<boolean> => until(() => { const h = p.h.held(); return h.kind === "own" && h.sock !== null; });

/** An open plugin window that looks for a bridge as the real one does: one port of the three each `everyMs`, until one
 *  takes it, and again when that one has gone. `got` hears every command that reaches it. */
export interface Win { file: string; everyMs: number; port(): number | null; stop(): void }
export function win(file: string, everyMs: number, got: (cmd: string, args: unknown) => unknown, start = 8787): Win {
  let next = start, stopped = false, now: { p: FakePlugin; port: number } | null = null;
  const dial = (): void => {
    if (stopped) return;
    const port = next;
    next = port === 8789 ? 8787 : port + 1;
    const p = fakePlugin(at(port), {
      token: TOKEN, hello: { instanceId: "i-" + file, file, page: "Home", pluginVersion: BRIDGE_VERSION },
      on: { ping: (a) => { got("ping", a); return { pong: true, page: "Home", file }; }, write: (a) => got("write", a) as never },
    });
    const again = (): void => { now = null; setTimeout(dial, everyMs); };
    p.ws.on("close", again);
    p.opened.then(() => { if (stopped) p.stop(); else now = { p, port }; }, () => { /* the close dials again */ });
  };
  dial();
  const w: Win = { file, everyMs, port: () => now?.port ?? null, stop() { stopped = true; now?.p.stop(); } };
  wins.push(w);
  return w;
}

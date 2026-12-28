// The mutual handshake between the plugin's window and the bridge (bridge/src/plugin-frames.ts THE HANDSHAKE): the
// plugin's side (figma-plugin/src/bridge-auth.ts) against the real bridge (server-core.ts), and against everything that
// is not one — an impostor, a relay, a recording. Every bridge here is on an ephemeral port, never 8787-8789. What the
// window says and does about each outcome is test/ui.test.ts's.
//   bun test/bridge-auth.test.ts
import crypto from "node:crypto";
import net from "node:net";
import os from "node:os";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { check, report } from "./assert.ts";
import { settingsAt } from "./bridge-settings.ts";
import { must } from "./fixtures.ts";
import { fakePlugin } from "./fake-plugin.ts";
import { WsClient, type RawData } from "./ws-client.ts";
import { createBridgeAuth, hmacSha256, nonceHex, sha256, utf8 } from "../figma-plugin/src/bridge-auth.ts";
import { PLUGIN_PROOF_LABEL, PLUGIN_AUTH_PROTO, proofText } from "../bridge/src/plugin-frames.ts";
import type { PingReply } from "../bridge/src/commands.ts";

const TOKEN = "handshake-test-token-0123456789";
process.env.FIGMA_BRIDGE_TOKEN = TOKEN;
const core = await import("../bridge/src/server-core.ts");
const { checkPlugin } = await import("../bridge/src/doctor.ts");
type Opts = NonNullable<Parameters<typeof core.createBridge>[1]>;

const until = async (cond: () => boolean, capMs = 5000): Promise<boolean> => {
  const end = Date.now() + capMs;
  while (!cond()) { if (Date.now() >= end) return false; await sleep(5); }
  return true;
};
const newBridge = (opts: Opts = {}) => {
  const bridge = core.createBridge(settingsAt(0), { settleMs: 0, ...opts });
  return { bridge, port: must(bridge.boundPort(), "bound port") };
};
const ping = (file: string) => ({ ping: (): PingReply => ({ pong: true, page: "P", file }) });
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

/** The plugin's side on a socket dialled at `dialPort`, saying it dialled `opts.port`. Records every frame both ways. */
function client(dialPort: number, opts: { token?: string; port?: number; at?: () => number; onOpen?: (send: (f: unknown) => void) => void } = {}) {
  const at = Date.now();
  const auth = createBridgeAuth({ token: opts.token ?? TOKEN, port: opts.port ?? dialPort, nonce: must(nonceHex(crypto.webcrypto), "nonce"), dialledAt: opts.at ?? (() => at) });
  const c = new WsClient(`ws://127.0.0.1:${dialPort}/`, { origin: "null" });
  const r = { c, auth, sent: [] as string[], got: [] as string[], open: false, foreign: false, code: -1 };
  const send = (f: unknown): void => { const t = JSON.stringify(f); r.sent.push(t); c.send(t); };
  c.on("open", () => { if (opts.onOpen) opts.onOpen(send); else send(auth.hello); });
  c.on("message", (raw: RawData) => {
    r.got.push(String(raw));
    if (r.open || opts.onOpen) return;
    const step = auth.receive(String(raw));
    if (step.kind === "send") send(step.frame);
    else if (step.kind === "open") r.open = true;
    else { r.foreign = true; c.close(); }
  });
  c.on("close", (code: number) => { r.code = code; });
  c.on("error", () => { if (r.code === -1) r.code = 1006; });
  return r;
}
const settled = (r: { open: boolean; code: number }) => until(() => r.open || r.code !== -1);

console.log("the plugin's own SHA-256 and HMAC, against node:crypto:");
{
  const lengths = [...Array.from({ length: 200 }, (_, i) => i), 1000, 4096, 70000];
  const bytes = (n: number) => new Uint8Array(crypto.randomBytes(n));
  check("sha256 agrees at every length across the block and padding edges", lengths.every((n) => { const b = bytes(n); return hex(sha256(b)) === crypto.createHash("sha256").update(b).digest("hex"); }));
  check("sha256 of FIPS 180-4's \"abc\"", hex(sha256(utf8("abc"))) === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  check("hmacSha256 agrees for keys shorter than, equal to and longer than a block", [0, 1, 31, 32, 63, 64, 65, 128, 500].every((k) => [0, 55, 64, 300].every((n) => {
    const key = bytes(k), msg = bytes(n);
    return hex(hmacSha256(key, msg)) === crypto.createHmac("sha256", key).update(msg).digest("hex");
  })));
  check("utf8 agrees with node, unpaired surrogates included", ["", "token", "clé", "ключ", "鍵", "🔑x", "\ud800", "a\udc00b", "\ud83d\ud83d\udd11"].every((s) => hex(utf8(s)) === Buffer.from(s, "utf8").toString("hex")));
}
check("nonceHex: 32 random bytes; null with no getRandomValues, or when it throws", (() => {
  const a = nonceHex(crypto.webcrypto), b = nonceHex(crypto.webcrypto);
  return a !== null && /^[0-9a-f]{64}$/.test(a) && a !== b && nonceHex(undefined) === null && nonceHex({}) === null && nonceHex({ getRandomValues: () => { throw new Error("no"); } }) === null;
})());

console.log("the frames, exactly (two builds must agree on them):");
{
  const auth = createBridgeAuth({ token: "a".repeat(48), port: 8787, nonce: "2".repeat(64), dialledAt: () => 1700000000000 });
  const step = auth.receive(JSON.stringify({ type: "auth-challenge", proto: "dtwin-plugin/1", ns: "1".repeat(64) }));
  const key = crypto.createHmac("sha256", "a".repeat(48)).update("dtwin-plugin-ws/v1").digest();
  const mac = (role: string) => crypto.createHmac("sha256", key).update(`${role}\0${8787}\0${"2".repeat(64)}\0${"1".repeat(64)}\x001700000000000`).digest("hex");
  check("auth-hello", JSON.stringify(auth.hello) === `{"type":"auth-hello","proto":"dtwin-plugin/1","nc":"${"2".repeat(64)}"}`);
  check("auth-proof: HMAC over role, port, both nonces and the dial time, under a key of its own",
    step.kind === "send" && JSON.stringify(step.frame) === `{"type":"auth-proof","at":1700000000000,"mac":"${mac("plugin")}"}`);
  check("auth-ok: the bridge's role over the same", auth.receive(JSON.stringify({ type: "auth-ok", mac: mac("bridge") })).kind === "open");
  check("the key label is not the daemon socket's", !PLUGIN_PROOF_LABEL.includes("daemon"));
}

console.log("the real bridge:");
{
  const { bridge, port } = newBridge();
  const p = fakePlugin(port, { token: TOKEN, hello: { file: "Design" }, on: ping("Design") });
  await p.opened;
  check("the right token on both sides connects, and commands run", (await bridge.request("ping", {}, { timeoutMs: 5000 })).reply.file === "Design");
  const r = client(port);
  await settled(r);
  check("…the token is in no frame either way, nor its key", r.open && ![...r.sent, ...r.got].some((f) => f.includes(TOKEN) || f.includes(hex(hmacSha256(utf8(TOKEN), utf8(PLUGIN_PROOF_LABEL))))));
  check("…and the exchange is the four frames, then the bridge's own", [...r.sent, ...r.got].map((f) => (JSON.parse(f) as { type: string }).type).join() === "auth-hello,auth-proof,auth-challenge,auth-ok");
  await until(() => bridge.listClients().length === 2);

  const wrong = client(port, { token: "not-the-token" });
  await settled(wrong);
  check("a wrong token is closed 4401 after the challenge, which the plugin reads as 'wrong token'", wrong.code === 4401 && wrong.auth.refusal(wrong.code) === "token");
  check("…having been given no MAC to test guesses against, and never registered", wrong.got.length === 1 && !wrong.got.join().includes("mac") && bridge.listClients().length === 2);
  const bad = bridge.authStats().lastBadToken;
  check("…and dtwin doctor says a plugin has a different token, claiming no fingerprint for it", bad?.proof === true && bad.fingerprint === null
    && /most likely it has a different token \(expected fingerprint [0-9a-f]{8}\)/.test(checkPlugin({ badToken: bad, expected: bridge.authStats().expected }).detail));

  const failures = bridge.authStats().failures;

  // Replay: the plugin's half of a good exchange, sent again on a new socket.
  const replay = client(port, { onOpen: (send) => { for (const f of r.sent) send(JSON.parse(f) as unknown); } });
  await settled(replay);
  check("a recorded plugin half is refused on a new socket", replay.code === 4401 && replay.got.length === 1 && bridge.listClients().length === 2);
  // …and the bridge's half, to a new plugin.
  const fresh = createBridgeAuth({ token: TOKEN, port, nonce: must(nonceHex(crypto.webcrypto), "nonce"), dialledAt: Date.now });
  check("a recorded bridge half is refused by a new plugin socket", fresh.receive(r.got[0]).kind === "send" && fresh.receive(r.got[1]).kind === "foreign");

  for (const [what, frames] of [
    ["a second auth-hello", [r.auth.hello, r.auth.hello]],
    ["a proof with no hello before it", [JSON.parse(must(r.sent[1], "proof")) as unknown]],
    ["a hello, then the token", [r.auth.hello, { type: "auth", token: TOKEN }]],
    ["a hello, then a hello frame", [r.auth.hello, { type: "hello", file: "intruder" }]],
    ["a hello of another protocol version", [{ ...r.auth.hello, proto: "dtwin-plugin/2" }]],
    ["a short nonce", [{ ...r.auth.hello, nc: "ab" }]],
    ["a proof with no time in it", [r.auth.hello, { type: "auth-proof", mac: "0".repeat(64) }]],
  ] as Array<[string, unknown[]]>) {
    const x = client(port, { onOpen: (send) => { for (const f of frames) send(f); } });
    await settled(x);
    check(`${what} is closed 4401, not registered`, x.code === 4401 && bridge.listClients().length === 2 && !x.got.join().includes("mac"));
  }
  check("…and none of those counts as a plugin with another token (only the replayed proof did)", bridge.authStats().failures === failures + 1);
  // The bridge's own challenge answered with the bridge's role: only somebody with the token could make it, but it is not ours.
  const roles = client(port, { onOpen: (send) => send(r.auth.hello) });
  await until(() => roles.got.length === 1);
  const ns = (JSON.parse(must(roles.got[0], "challenge")) as { ns: string }).ns;
  const now = Date.now();
  const key = crypto.createHmac("sha256", TOKEN).update(PLUGIN_PROOF_LABEL).digest();
  roles.c.send(JSON.stringify({ type: "auth-proof", at: now, mac: crypto.createHmac("sha256", key).update(proofText("bridge", port, r.auth.hello.nc, ns, now)).digest("hex") }));
  await settled(roles);
  check("a MAC of the bridge's role is no proof for the plugin", roles.code === 4401);

  const old = fakePlugin(port, { token: TOKEN, sendsToken: true, hello: { file: "Old plugin" } });
  await old.opened;
  check("a plugin up to 0.3.1 (the token as its first frame) still connects", await until(() => bridge.listClients().some((c) => c.file === "Old plugin")));
  p.stop(); old.stop(); r.c.close();
  bridge.close();
}
{
  const { bridge, port } = newBridge({ authTimeoutMs: 300 });
  const t0 = performance.now();
  const stalled = client(port, { onOpen: (send) => { setTimeout(() => send({ type: "auth-hello", proto: PLUGIN_AUTH_PROTO, nc: "3".repeat(64) }), 200); } });
  await settled(stalled);
  const took = performance.now() - t0;
  check(`the time limit is on the whole handshake: a peer that says hello and stalls is closed 4408, not given the time again (${Math.round(took)} ms)`, stalled.code === 4408 && stalled.got.length === 1 && took < 490);
  bridge.close();
}

console.log("not the bridge:");
{
  // An impostor listening on a port the plugin dials: it answers as far as it can and records what it is sent.
  const heard: string[] = [];
  const impostor = Bun.serve({
    hostname: "127.0.0.1", port: 0, fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("")),
    websocket: { message(ws, d) {
      heard.push(String(d));
      ws.send(JSON.stringify(heard.length === 1 ? { type: "auth-challenge", proto: PLUGIN_AUTH_PROTO, ns: "4".repeat(64) } : { type: "auth-ok", mac: "5".repeat(64) }));
      ws.send(JSON.stringify({ id: "r1-1", cmd: "ping", args: {} }));
    } },
  });
  let ran = 0;
  const p = fakePlugin(must(impostor.port, "port"), { token: TOKEN, hello: { file: "SecretFile" }, on: { ping: () => { ran++; return { pong: true, page: "P", file: "F" }; } } });
  await until(() => p.ws.readyState === WsClient.CLOSED);
  check("an impostor hears the handshake and nothing else: no token, no file name, no reply", heard.length >= 1 && heard.every((f) => /^\{"type":"auth-(hello|proof)"/.test(f)) && !/SecretFile/.test(heard.join()) && !heard.join().includes(TOKEN));
  check("…and no command of its runs", ran === 0);
  void impostor.stop(true);
}
{
  // A relay: a listener on its own port that passes every byte on to the real bridge.
  const { bridge, port } = newBridge();
  const relay = net.createServer((a) => { const b = net.connect(port, "127.0.0.1"); a.pipe(b); b.pipe(a); a.on("error", () => b.destroy()); b.on("error", () => a.destroy()); });
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", () => r()));
  const relayPort = (relay.address() as AddressInfo).port;
  const control = client(relayPort, { port });
  await settled(control);
  check("control: this relay does pass a handshake on (one that names the bridge's port goes through)", control.open);
  control.c.close();
  await until(() => bridge.listClients().length === 0);
  const via = client(relayPort);
  await settled(via);
  check("a relay on another port cannot pass the plugin's handshake to the real bridge: refused, neither side opens", !via.open && via.code === 4401 && bridge.listClients().length === 0);
  relay.close();
  bridge.close();
}
/** The same port, one after the other: a listener takes the first socket `dial` opens, gives the port up, and passes that
 *  socket on to the bridge that starts there next (`run`). A dial that
 *  lands while a bridge is still starting can be refused the same way. False when this OS does not let the port change hands with a socket open. */
async function dialledTooEarly<T>(dial: (port: number) => T, run: (dialled: T, bridge: ReturnType<typeof core.createBridge>) => Promise<void>, done: (dialled: T) => void): Promise<boolean> {
  const held: net.Socket[] = [];
  const squatter = net.createServer((s) => { s.pause(); s.on("error", () => {}); held.push(s); });
  await new Promise<void>((r) => squatter.listen(0, "127.0.0.1", () => r()));
  const port = (squatter.address() as AddressInfo).port;
  const dialled = dial(port);
  await until(() => held.length === 1);
  await sleep(50);
  squatter.close();
  let failed: Error | null = null;
  const bridge = core.createBridge(settingsAt(port), { settleMs: 0, onListenError: (e) => { failed = e; } });
  await sleep(20);
  const handed = failed === null;
  if (handed) {
    const a = must(held[0], "the early socket"), b = net.connect(port, "127.0.0.1");
    b.on("error", () => {});
    a.pipe(b); b.pipe(a);
    await run(dialled, bridge);
  }
  done(dialled);
  for (const s of held) s.destroy();
  bridge.close();
  return handed;
}
const NOT_HANDED = "(this OS does not let the port change hands with a socket still open: nothing to pass on)";
if (!await dialledTooEarly((port) => client(port), async (victim, bridge) => {
  await settled(victim);
  check("a socket dialled before the bridge was listening is refused 4409, though its proof is right", victim.code === core.CLOSE_STALE_DIAL && !victim.open && bridge.listClients().length === 0);
}, (victim) => victim.c.terminate())) check(NOT_HANDED, true);
// The suites' own fake plugin, dialled that early (#367: it said it was connected, and the test stopped dialling).
if (!await dialledTooEarly((port) => fakePlugin(port, { token: TOKEN, hello: { file: "Early" } }), async (p, bridge) => {
  const outcome = await Promise.race([p.opened.then(() => "opened", (e: unknown) => String(e)), sleep(5000).then(() => "nothing in 5 s")]);
  check(`a fake plugin refused as too early says so, never that it is open (${outcome})`, /code 4409/.test(outcome) && bridge.listClients().length === 0);
}, (p) => p.stop())) check(NOT_HANDED, true);
if (!await dialledTooEarly((port) => fakePlugin(port, { token: TOKEN, hello: { file: "Early" }, redial: { everyMs: 20 } }), async (_p, bridge) => {
  await until(() => bridge.listClients().length === 1);
  check("…and one that redials is connected by its next dial", bridge.listClients().length === 1);
}, (p) => p.stop())) check(NOT_HANDED, true);
{
  const { bridge, port } = newBridge();
  const early = client(port, { at: () => Date.now() - 60_000 });
  await settled(early);
  check("a dial time from before the bridge is refused 4409 with no MAC, and the plugin blames nobody", early.code === 4409 && early.got.length === 1 && early.auth.refusal(early.code) === null && bridge.listClients().length === 0);
  bridge.close();
  const n = 40;
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const x = newBridge();
    const c = client(x.port);
    await settled(c);
    if (c.open) ok++;
    x.bridge.close();
  }
  check(`a plugin that dials the moment a bridge is up is never taken for an early one (${ok}/${n})`, ok === n);
}
if (Object.values(os.networkInterfaces()).flat().some((i) => i?.address === "::1")) {
  const { bridge, port } = newBridge();
  const six = new WsClient(`ws://[::1]:${port}/`, { origin: "null" });
  let opened = false;
  six.on("open", () => { opened = true; });
  six.on("error", () => {});
  check("the bridge answers on [::1] too, where a browser may take `localhost`", await until(() => opened));
  let took = false;
  try { void Bun.serve({ hostname: "::1", port, reusePort: false, fetch: () => new Response("") }).stop(true); took = true; } catch { /* held */ }
  check("…so nobody else can listen there on the bridge's port", !took);
  six.close();
  bridge.close();
  const other = Bun.serve({ hostname: "::1", port: 0, fetch: () => new Response("") });
  let err: Error | null = null;
  const late = core.createBridge(settingsAt(must(other.port, "port")), { settleMs: 0, onListenError: (e) => { err = e; } });
  await until(() => err !== null);
  check("a port somebody already has on [::1] is no port for the bridge: it says so and holds neither side", /already in use on \[::1\]/.test(String(err)) && late.boundPort() === null
    && await new Promise<boolean>((r) => { const s = net.connect(must(other.port, "port"), "127.0.0.1"); s.on("connect", () => { s.destroy(); r(false); }); s.on("error", () => r(true)); }));
  late.close();
  void other.stop(true);
} else console.log("  (no IPv6 loopback on this machine: the [::1] checks do not apply)");

console.log("the log of refused connections (#313):");
{
  const { AWAY_MS, createRefusalLog, MAX_REASONS, REFUSAL_LOG_MS } = await import("../bridge/src/refusal-log.ts");
  const { fakeClock } = await import("./fake-clock.ts");
  // `windows` plugin windows, each first dialling at its own `from` and then once per `every` ms, for `forMs`: when each line is said.
  const lines = (windows: Array<{ from: number; every?: number; until?: number }>, forMs: number): number[] => {
    const clock = fakeClock(), log = createRefusalLog(clock), said: number[] = [];
    for (let t = 0; t <= forMs; t++, clock.advance(1)) {
      for (const w of windows) if (t >= w.from && t <= (w.until ?? forMs) && (t - w.from) % (w.every ?? 3000) === 0 && log.proof(1.7e12 + t)) said.push(t);
    }
    return said;
  };
  check("one window that keeps failing its proof is said once, however long it goes on", lines([{ from: 0 }], 3 * 60_000).join() === "0");
  check("…also when the background slows its redial to 4 or 6 s", [4000, 6000].every((every) => lines([{ from: 0, every }], 29_999).length === 1));
  const gaps = [0, 1, 500, 1500, 2899, 2950, 3000, 10_000, 10_001, 13_500, 20_999];
  check("a second window is said within one more walk, wherever in the first one's walk it starts, and each only once",
    gaps.every((from) => { const s = lines([{ from: 0 }, { from }], 30_000); return s.length === 2 && must(s[1], "second line") <= from + 3000; }));
  check("a window that comes after the first has gone is said at once", lines([{ from: 0, until: 0 }, { from: 9500 }], 20_000).join() === "0,9500");
  {
    // The bridge was busy for 2.9 s and reads two dials of one window back to back.
    const clock = fakeClock(), log = createRefusalLog(clock);
    check("one window's dials read late, back to back, are still one window's", log.proof(1000) && !log.proof(4000) && !log.proof(7001));
  }
  {
    const clock = fakeClock(), log = createRefusalLog(clock);
    check("a wrong token is said once, another one and none at all on their own", log.token("aaaaaaaa") && !log.token("aaaaaaaa") && log.token("bbbbbbbb") && log.token(null) && !log.token(null));
    check("…and neither hides a failed proof or a connection that is no plugin", log.proof(0) && log.handshake() && !log.handshake());
    let again = 0;
    for (let i = 0; i < 100; i++) { clock.advance(REFUSAL_LOG_MS); if (log.token("aaaaaaaa")) again++; if (log.handshake()) again++; }
    check("…nothing again while they keep coming", again === 0);
    clock.advance(AWAY_MS);
    check("…nor after a while with none", !log.token("aaaaaaaa") && !log.handshake());
    clock.advance(AWAY_MS + 1);
    check("…and each again once it was away for longer than that", log.token("aaaaaaaa") && log.token("bbbbbbbb") && log.handshake());
  }
  {
    // 100 refusals a second for 2 minutes, a new token or an arbitrary dial time each.
    const flood = (say: (log: ReturnType<typeof createRefusalLog>, i: number) => boolean): number[] => {
      const clock = fakeClock(), log = createRefusalLog(clock), said: number[] = [];
      for (let i = 0; i < 12_000; i++, clock.advance(10)) if (say(log, i)) said.push(i * 10);
      return said;
    };
    // Never over the cap in 30 s, and said again in the last 30 s: the cap must not silence the log for good.
    const capped = (said: number[]): boolean => must(said.at(-1), "a line") > 120_000 - REFUSAL_LOG_MS - 1000 && said.every((t) => said.filter((u) => u >= t && u - t <= REFUSAL_LOG_MS).length <= MAX_REASONS);
    check("a new wrong token every time is said at most MAX_REASONS times per 30 s", capped(flood((log, i) => log.token(`t${i}`))));
    check("…and so is a failed proof with any dial time", [(i: number) => i, (i: number) => i * 10, (i: number) => -i * 50_000, (i: number) => i * 50_000, (i: number) => (i * 7919) % 100_003]
      .every((at) => capped(flood((log, i) => log.proof(at(i))))));
  }

  {
    // Nine at once, one more than is said in 30 s: the ninth is said when there is room, not hidden for good.
    const clock = fakeClock(), log = createRefusalLog(clock), said: string[] = [];
    for (let t = 0; t < 40; t++, clock.advance(1000)) for (let i = 0; i <= MAX_REASONS; i++) if (log.token(`t${i}`)) said.push(`t${i}`);
    check("one more reason than fits is said as soon as there is room, though the others keep coming", said.length === MAX_REASONS + 1 && new Set(said).size === said.length);
    const from = Array.from({ length: MAX_REASONS + 1 }, (_, i) => ({ from: i * 150 }));
    check("…windows with a failed proof too", lines(from, 40_000).length === MAX_REASONS + 1);
  }

  check("windows that come one after another are each said, past MAX_REASONS of them too", (() => {
    const starts = Array.from({ length: MAX_REASONS + 4 }, (_, i) => i * 60_000);
    return lines(starts.map((from) => ({ from, until: from })), MAX_REASONS * 60_000 + 200_000).join() === starts.join();
  })());

  // The same on a real bridge. The log is one per process and the checks above were refused too, so in one of its own.
  const child = Bun.spawnSync([process.execPath, "-e", `
    import * as core from "../bridge/src/server-core.ts";
    import { settingsAt } from "./bridge-settings.ts";
    import { fakePlugin } from "./fake-plugin.ts";
    import { WsClient } from "./ws-client.ts";
    import { createBridgeAuth, nonceHex } from "../figma-plugin/src/bridge-auth.ts";
    const bridge = core.createBridge(settingsAt(0), { settleMs: 0 });
    const refused = (o) => new Promise((res) => { const p = fakePlugin(bridge.boundPort(), { hello: false, ...o }); p.opened.catch(() => {}); p.ws.on("close", res); });
    for (const o of [{ token: "stale-token-one" }, { token: "stale-token-two" },
      { token: "old-plugin-one", sendsToken: true }, { token: "old-plugin-one", sendsToken: true }, { token: "old-plugin-two", sendsToken: true }]) await refused(o);
    // One window's next two dials, read back to back: the dial time in the proof is what counts.
    for (const later of [60000, 63000]) await new Promise((res) => {
      const at = Date.now() + later, port = bridge.boundPort();
      const auth = createBridgeAuth({ token: "stale-token-late", port, nonce: nonceHex(crypto), dialledAt: () => at });
      const ws = new WsClient("ws://127.0.0.1:" + port + "/", { origin: "null" });
      ws.on("open", () => ws.send(JSON.stringify(auth.hello)));
      ws.on("message", (raw) => ws.send(JSON.stringify(auth.receive(String(raw)).frame)));
      ws.on("close", res);
    });
    console.log(JSON.stringify(bridge.authStats()));
    bridge.close();
  `], { cwd: import.meta.dir, env: { ...process.env, FIGMA_BRIDGE_TOKEN: TOKEN }, timeout: 20_000 });
  const log = child.stderr.toString(), said = log.split("\n").filter((l) => l.includes("rejected a connection"));
  const print = (t: string) => crypto.createHash("sha256").update(t).digest("hex").slice(0, 8);
  check("a real bridge says each of three windows' failed proofs, and each wrong token, once", said.length === 5 && said.filter((l) => l.includes("its proof does not match")).length === 3
    && ["old-plugin-one", "old-plugin-two"].every((t) => said.filter((l) => l.includes(`presented ${print(t)}`)).length === 1));
  check("…with no token in the log, and every refusal still counted", !/stale-token|old-plugin/.test(log) && !log.includes(TOKEN)
    && (JSON.parse(child.stdout.toString()) as { failures: number }).failures === 7);
}

console.log("a flood of silent sockets:");
{
  // Where eviction bites, step by step: a client that has been challenged and then sees seven newer sockets arrive
  // before its proof is still there to give it; the eighth takes its place, like any waiting socket's. Challenged
  // sockets get no preference: a stranger can be challenged too, so seven that were would make the next plugin first to go.
  const { bridge, port } = newBridge();
  const slow = (extra: number) => {
    const auth = createBridgeAuth({ token: TOKEN, port, nonce: must(nonceHex(crypto.webcrypto), "nonce"), dialledAt: Date.now });
    const c = new WsClient(`ws://127.0.0.1:${port}/`, { origin: "null" });
    const newer: WsClient[] = [];
    const r = { open: false, code: -1 };
    c.on("open", () => c.send(JSON.stringify(auth.hello)));
    c.on("close", (code: number) => { r.code = code; });
    c.on("message", (raw: RawData) => {
      const step = auth.receive(String(raw));
      if (step.kind === "open") { r.open = true; return; }
      void (async () => {
        for (let i = 0; i < extra; i++) {
          const w = new WsClient(`ws://127.0.0.1:${port}/`, { origin: "null" });
          let up = false;
          w.on("open", () => { up = true; }); w.on("error", () => {});
          newer.push(w);
          await until(() => up);
        }
        await sleep(20);
        if (step.kind === "send" && r.code === -1) c.send(JSON.stringify(step.frame));
      })();
    });
    return { r, end: () => { c.terminate(); for (const w of newer) w.terminate(); } };
  };
  const seven = slow(7);
  await settled(seven.r);
  check("a plugin between challenge and proof outlasts seven newer sockets and connects", seven.r.open);
  seven.end();
  await sleep(50);
  const eight = slow(8);
  await settled(eight.r);
  check("…and is pushed out (1013) only by an eighth", !eight.r.open && eight.r.code === 1013);
  eight.end();
  bridge.close();
}
{
  const { bridge, port } = newBridge();
  let stop = false, opened = 0;
  // What a sandboxed page can do: hold every waiting slot with sockets that say nothing, and reopen each one it loses.
  const hold = (): void => {
    if (stop) return;
    const w = new WsClient(`ws://127.0.0.1:${port}/`, { origin: "null" });
    w.on("open", () => { opened++; });
    w.on("error", () => {});
    w.on("close", () => { setTimeout(hold, 20); });
    held.push(w);
  };
  const held: WsClient[] = [];
  for (let i = 0; i < 8; i++) hold();
  await until(() => opened >= 8);
  await sleep(50);
  const N = 20;
  let ok = 0;
  for (let i = 0; i < N; i++) {
    const p = fakePlugin(port, { token: TOKEN, hello: { file: "Design " + i }, on: ping("Design") });
    if (await p.opened.then(() => p.ws.readyState === WsClient.OPEN, () => false)) ok++;
    p.stop();
  }
  check(`with all 8 waiting slots held and reopened, every plugin with the token still connects (${ok}/${N})`, ok === N);
  stop = true;
  for (const w of held) w.terminate();
  bridge.close();
}

report();

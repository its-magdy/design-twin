// Offline tests for figma-plugin/ui.html — the plugin window's script, run against a fake DOM and a
// fake WebSocket. Covers the bridge connection states (the part a designer reads) and the markup the
// script depends on.
//   bun test/ui.test.ts
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { PLUGIN_PROOF_LABEL, PLUGIN_AUTH_PROTO, proofText, type AuthHelloFrame, type AuthProofFrame } from "../bridge/src/plugin-frames.ts";
import { check, report } from "./assert.ts";
import { must } from "./fixtures.ts";
import { PLUGIN_REDIAL_MS } from "../bridge/src/timeouts.ts";
import { UI_HTML, renderUiHtml } from "../figma-plugin/build-options.ts";
import type { ReviewCardLine } from "../figma-plugin/src/messages.ts";
import { REVIEW_LAYER_LIMIT, reviewDecision, type ReviewFacts } from "../bridge/src/review-policy.ts";
import { lockedLayers, lockedLine } from "../bridge/src/lock-spec.ts";

// The window as build.ts makes it from the current ui.template.html + src/relay.ts, so a stale committed ui.html
// cannot pass here; the freshness check below fails on one instead.
const html = await renderUiHtml();
const scriptMatch = must(/<script>([\s\S]*)<\/script>/.exec(html), "<script> in ui.html");
const script = must(scriptMatch[1], "<script> capture group in ui.html");
const manifest = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "figma-plugin", "manifest.json"), "utf8")) as { networkAccess: { allowedDomains: string[] } };

// Fake DOM element / WebSocket / timer shapes — only what ui.html's script touches.
interface FakeEl {
  id: string; textContent: string; className: string; hidden: boolean; open: boolean; disabled: boolean;
  value: string; style: Record<string, string>; appendChild(c: FakeEl): void; innerHTML: string;
  /** what appendChild added, in order */
  kids: FakeEl[];
  checked?: boolean;
  src?: string; alt?: string;
  onclick?: () => void;
  onchange?: () => void;
}
interface FakeSocket {
  url: string; readyState: number;
  onopen?: () => void; onclose?: (e: { code: number }) => void; onmessage?: (e: { data: string }) => void;
  /** every frame the script sent on this socket, as sent (JSON text) */
  sent: string[];
  close(): void; send(d: string): void;
}
interface Timer { fn: (() => void) | null; ms: number }
interface PictureRow { name: string; before: { png?: Uint8Array; note?: string }; after: { png?: Uint8Array; note?: string } }
interface PluginMsg { message?: string; kind?: string; rows?: PictureRow[]; more?: number; drawing?: boolean; putBack?: boolean; type: string; runId?: number; accepted?: boolean; cancelled?: boolean; allowed?: unknown; on?: unknown; action?: unknown; index?: unknown; state?: string; note?: string; reason?: unknown; lines?: ReviewCardLine[]; details?: string[]; why?: string; previewable?: boolean; waitMs?: number; end?: string; applied?: number; text?: string; token?: string; source?: string; label?: string; phase?: string; requestId?: string; id?: string; scope?: string; ok?: boolean; result?: unknown; identity?: unknown; count?: number; name?: string | null; nodes?: number; page?: { index: number; of: number; name: string }; files?: unknown[]; assets?: unknown[]; summary?: string; warnings?: number }

// One plugin window: returns handles to drive it. `sockets` collects every WebSocket the script opens.
function boot(o: { crypto?: unknown } = {}) {
  const els: Record<string, FakeEl> = {};
  const make = (id: string): FakeEl => {
    let html = "";
    const e: FakeEl = { id, textContent: "", className: "", hidden: false, open: false, disabled: false, value: "", style: {}, kids: [], appendChild(c) { e.kids.push(c); },
      // Emptying an element (innerHTML = "") drops what was appended to it, as the DOM does.
      get innerHTML() { return html; }, set innerHTML(v: string) { html = v; if (v === "") e.kids = []; } };
    return e;
  };
  const el = (id: string): FakeEl => (els[id] ||= make(id));
  const sockets: FakeSocket[] = [];
  const posted: PluginMsg[] = [];
  const timers: Timer[] = [];
  // blob: URLs the window made for pictures, and the ones it freed
  const urls = { made: [] as string[], freed: [] as string[] };
  class FakeBlob { parts: unknown[]; type: string; constructor(parts: unknown[], o: { type: string }) { this.parts = parts; this.type = o.type; } }
  class FakeWS implements FakeSocket {
    url: string; readyState = 0;
    sent: string[] = [];
    // assigned by the script under test; `declare` keeps them off the instance until it does
    declare onopen?: () => void; declare onclose?: (e: { code: number }) => void; declare onmessage?: (e: { data: string }) => void;
    constructor(url: string) { this.url = url; sockets.push(this); }
    close() { this.readyState = 3; }
    send(d: string) { this.sent.push(d); }
  }
  const ctx: Record<string, unknown> & { onmessage?: (e: { data: { pluginMessage: PluginMsg } }) => void } = {
    document: { getElementById: el, readyState: "complete", createElement: (tag: string) => make("<" + tag + ">"), addEventListener() {} },
    window: {},
    parent: { postMessage: (m: { pluginMessage: PluginMsg }) => posted.push(m.pluginMessage) },
    WebSocket: FakeWS,
    setTimeout: (fn: () => void, ms: number) => { const t: Timer = { fn, ms }; timers.push(t); return t; },
    clearTimeout: (t: Timer | null) => { if (t) t.fn = null; },
    performance, crypto: "crypto" in o ? o.crypto : crypto.webcrypto,
    encodeURIComponent, JSON, String, Math, Uint8Array, console,
    Blob: FakeBlob,
    URL: { createObjectURL: (b: FakeBlob) => { const u = "blob:" + urls.made.length + ":" + b.type; urls.made.push(u); return u; }, revokeObjectURL: (u: string) => { urls.freed.push(u); } },
  };
  ctx.window = ctx; // the script assigns window.onmessage / window.onerror
  vm.runInNewContext(script, ctx);
  const msg = (m: PluginMsg) => ctx.onmessage?.({ data: { pluginMessage: m } });
  const runTimers = () => { const due = timers.splice(0); for (const t of due) t.fn?.(); };
  return { el, sockets, posted, timers, msg, runTimers, urls, last: () => must(sockets[sockets.length - 1], "last socket") };
}
// The bridge's side of the handshake, in node:crypto: a socket that opens, one that is challenged too, and one whose
// bridge proves `token` (openIt: what every check below that is not about the handshake wants).
const NS = "ab".repeat(32);
const frame = (s: FakeSocket, i: number) => JSON.parse(must(s.sent[i], "frame " + i)) as unknown;
const say = (s: FakeSocket, f: unknown) => { s.onmessage?.({ data: JSON.stringify(f) }); };
const rawOpen = (s: FakeSocket) => { s.readyState = 1; s.onopen?.(); };
const challenge = (s: FakeSocket) => { rawOpen(s); say(s, { type: "auth-challenge", proto: PLUGIN_AUTH_PROTO, ns: NS }); };
const portOf = (s: FakeSocket) => Number(must(/:(\d+)\//.exec(s.url)?.[1], "port in " + s.url));
const bridgeMac = (s: FakeSocket, token: string, role: "plugin" | "bridge" = "bridge", port = portOf(s)) => {
  const key = crypto.createHmac("sha256", token).update(PLUGIN_PROOF_LABEL).digest();
  return crypto.createHmac("sha256", key).update(proofText(role, port, (frame(s, 0) as AuthHelloFrame).nc, NS, (frame(s, 1) as AuthProofFrame).at)).digest("hex");
};
const openIt = (s: FakeSocket, token = "t") => { challenge(s); say(s, { type: "auth-ok", mac: bridgeMac(s, token) }); };
const rejectIt = (s: FakeSocket) => { challenge(s); closeIt(s, 4401); };
const closeIt = (s: FakeSocket, code: number) => { s.readyState = 3; s.onclose?.({ code }); };

console.log("build output:");
check("figma-plugin/ui.html is what ui.template.html + src/relay.ts build to (else run `bun figma-plugin/build.ts`)",
  fs.existsSync(UI_HTML) && fs.readFileSync(UI_HTML, "utf8") === html);
check("the relay is bundled into the window's one script, which stays sloppy-mode as it always ran",
  /var DesignTwinRelay = /.test(script) && !/^\s*"use strict"/.test(script));

console.log("markup the script depends on:");
const ids = ["status", "banner", "progress", "bar", "run-sel", "run-full", "cancel", "downloads", "layers", "assets", "lcount", "acount", "connect", "pill", "token", "save-token", "bridge", "allow-edits", "edits-state"];
check("every element id the script looks up exists in the markup", ids.every((id) => new RegExp(`id="${id}"`).test(html)));
check("the token input has a real <label for>, not just a placeholder", /<label[^>]*for="token"/.test(html));
check("status and banner are live regions (a finished export is announced)", /id="status"[^>]*aria-live/.test(html) && /id="banner"[^>]*role="alert"/.test(html));
check("the connection section is a <details> that is NOT open by default", /<details id="connect">/.test(html));
check("the ports the UI dials are exactly the ports the manifest allows", (() => {
  const bridgePortsMatch = must(/BRIDGE_PORTS = (\[[^\]]+\])/.exec(script), "BRIDGE_PORTS match in script");
  const dialled = JSON.parse(must(bridgePortsMatch[1], "BRIDGE_PORTS capture group")) as number[];
  const allowed = manifest.networkAccess.allowedDomains.map((d) => Number(d.split(":").pop()));
  return JSON.stringify(dialled) === JSON.stringify(allowed);
})());

console.log("theming:");
const styleMatch = must(/<style>([\s\S]*)<\/style>/.exec(html), "<style> in ui.html");
const css = must(styleMatch[1], "<style> capture group in ui.html").replace(/\/\*[\s\S]*?\*\//g, "");
check("no color is hardcoded without going through a Figma theme variable", (() => {
  const bare = css.split("\n").filter((l) => /#[0-9a-fA-F]{3,8}\b/.test(l.replace(/var\(--figma-color-[a-z-]+,\s*#[0-9a-fA-F]{3,8}\)/g, "")));
  if (bare.length) console.log("    bare literals:", bare.map((l) => l.trim()));
  return bare.length === 0;
})());
check("main.ts asks Figma for the theme variables", /showUI\(__html__,\s*\{[^}]*themeColors:\s*true/.test(fs.readFileSync(path.join(import.meta.dirname, "..", "figma-plugin", "src", "main.ts"), "utf8")));

console.log("connection states:");
check("no token saved → 'not set up', neutral, section stays closed, nothing is dialled", (() => {
  const w = boot(); w.msg({ type: "token", token: "" });
  return w.el("pill").textContent === "not set up" && w.el("pill").className === "" && w.el("connect").open === false && w.sockets.length === 0;
})());
check("connected → green 'connected' naming the port", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); openIt(w.last());
  return w.el("pill").textContent === "connected" && w.el("bridge").className === "on" && /8787/.test(w.el("bridge").textContent);
})());
check("our proof refused (4401 after a challenge) → 'token rejected': red, says what to run, OPENS the section", (() => {
  const w = boot(); w.msg({ type: "token", token: "stale" }); rejectIt(w.last());
  return w.el("pill").textContent === "token rejected" && w.el("bridge").className === "bad" && /dtwin --show-token/.test(w.el("bridge").textContent)
    && w.el("connect").open === true;
})());
check("…and stays up while the walk goes on at its usual pace, that port included: a bridge restarted there sees this file within one walk", (() => {
  const w = boot(); w.msg({ type: "token", token: "stale" }); rejectIt(w.last());
  const ports: number[] = [];
  let kept = true;
  for (let i = 0; i < 6; i++) {
    const due = w.timers.filter((t) => t.fn);
    w.runTimers(); ports.push(portOf(w.last()));
    kept = kept && due.length === 1 && due[0]?.ms === PLUGIN_REDIAL_MS && w.el("pill").textContent === "token rejected";
    if (portOf(w.last()) === 8787) rejectIt(w.last()); else closeIt(w.last(), 1006);
  }
  return kept && ports.join() === "8788,8789,8787,8788,8789,8787";
})());
check("…and a section the designer closed is not opened again by the same refusal", (() => {
  const w = boot(); w.msg({ type: "token", token: "stale" }); rejectIt(w.last());
  w.el("connect").open = false;
  for (let i = 0; i < 3; i++) { w.runTimers(); if (portOf(w.last()) === 8787) rejectIt(w.last()); else closeIt(w.last(), 1006); }
  return !w.el("connect").open && w.el("pill").textContent === "token rejected";
})());
check("…so a bridge with the right token on another port still connects, and the notice goes", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); rejectIt(w.last()); w.runTimers(); openIt(w.last());
  return portOf(w.last()) === 8788 && w.el("pill").textContent === "connected";
})());
check("…and the notice goes too once that port answers nothing any more (the bridge that refused is gone)", (() => {
  const w = boot(); w.msg({ type: "token", token: "stale" }); rejectIt(w.last());
  for (let i = 0; i < 3; i++) { w.runTimers(); closeIt(w.last(), 1006); }
  return w.el("pill").textContent === "not running";
})());
check("an identity answer that arrives after a 4401 close leaves 'token rejected' up (the socket opened, then was refused)", (() => {
  const w = boot(); w.msg({ type: "token", token: "stale" }); const s = w.last(); rejectIt(s);
  w.msg({ type: "identity", identity: { instanceId: "i-1", file: "F", page: "P", fileKey: null, fileKeyAvailable: false, pluginVersion: "0.1.0" } });
  return w.el("pill").textContent === "token rejected" && w.el("bridge").className === "bad";
})());
check("nothing listening → walks every allowed port, THEN says 'not running' (neutral, not an error) with how to start one", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" });
  closeIt(w.last(), 1006); const afterOne = w.el("pill").textContent; w.runTimers();
  closeIt(w.last(), 1006); w.runTimers();
  closeIt(w.last(), 1006);
  const ports = w.sockets.map((s) => must(/:(\d+)\//.exec(s.url), `port in socket url '${s.url}'`)[1]).join(",");
  return afterOne === "connecting…" && ports === "8787,8788,8789" && w.el("pill").textContent === "not running" && w.el("bridge").className === ""
    && /dtwin --serve/.test(w.el("bridge").textContent) && w.el("connect").open === false;
})());
check("a bridge that WAS connected and went away → 'waiting', worded as normal (a one-shot dtwin pull ended)", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); openIt(w.last()); closeIt(w.last(), 1000);
  return w.el("pill").textContent === "waiting" && w.el("bridge").className === "" && /reconnects by itself/.test(w.el("bridge").textContent);
})());
check("saving a new token after a rejection reconnects at once, not at the next redial", (() => {
  const w = boot(); w.msg({ type: "token", token: "stale" }); rejectIt(w.last());
  const before = w.sockets.length;
  w.el("token").value = "fresh"; w.el("save-token").onclick?.();
  const s = w.last(); openIt(s, "fresh");
  return w.sockets.length === before + 1 && portOf(s) !== 0 && w.el("pill").textContent === "connected" && w.posted.some((p) => p.type === "set-token" && p.token === "fresh");
})());
// #189: Figma's console logs a failed dial's URL, so the token must never be in it; nor in any frame, whoever answers.
check("the token is in no socket URL and no frame; the handshake comes first, the hello only after the bridge's proof", (() => {
  const w = boot(); w.msg({ type: "token", token: "s3cr3t-tok" });
  const urls: string[] = [];
  closeIt(w.last(), 1006); w.runTimers(); closeIt(w.last(), 1006); w.runTimers();
  const s = w.last(); const unsentBeforeOpen = s.sent.length === 0;
  openIt(s, "s3cr3t-tok");
  w.msg({ type: "identity", identity: { instanceId: "i-1", file: "F", page: "P", fileKey: null, fileKeyAvailable: false, pluginVersion: "0.1.0" } });
  for (const x of w.sockets) urls.push(x.url);
  return urls.length === 3 && urls.every((u) => !/s3cr3t|token/.test(u) && /^ws:\/\/localhost:\d+\/$/.test(u)) && unsentBeforeOpen
    && !s.sent.join().includes("s3cr3t") && s.sent.map((d) => (JSON.parse(d) as { type?: string }).type).join() === "auth-hello,auth-proof,hello";
})());

console.log("who answered:");
const IDENTITY: PluginMsg = { type: "identity", identity: { instanceId: "i-1", file: "SecretFile", page: "P", fileKey: null, fileKeyAvailable: false, pluginVersion: "0.1.0" } };
/** Nothing of the file reached the socket, nothing from the socket reached the main thread, and the token stayed here. */
const gaveNothing = (w: ReturnType<typeof boot>, s: FakeSocket) => {
  w.msg(IDENTITY);
  w.msg({ type: "bridge-result", id: "r-1", ok: true, result: "SecretDesign" });
  return !/Secret|s3cr3t|"hello"/.test(s.sent.join()) && !w.posted.some((p) => p.type === "bridge" || p.type === "get-identity");
};
check("a dtwin from before the handshake (4401 to our first frame) → 'update dtwin', red, says how; the token is NOT sent", (() => {
  const w = boot(); w.msg({ type: "token", token: "s3cr3t" }); const s = w.last(); rawOpen(s); closeIt(s, 4401);
  return w.el("pill").textContent === "update dtwin" && w.el("bridge").className === "bad" && /brew upgrade dtwin/.test(w.el("bridge").textContent)
    && w.el("connect").open === true && s.sent.length === 1 && gaveNothing(w, s);
})());
for (const [who, act] of [
  ["a listener that sends a command at once", (s: FakeSocket) => { rawOpen(s); say(s, { id: "r-1", cmd: "exportFull", args: {} }); }],
  ["one that sends auth-ok with no challenge", (s: FakeSocket) => { rawOpen(s); say(s, { type: "auth-ok", mac: "0".repeat(64) }); }],
  ["one that challenges, then sends a command", (s: FakeSocket) => { challenge(s); say(s, { id: "r-1", cmd: "exportFull", args: {} }); }],
  ["one whose proof is made with another token", (s: FakeSocket) => { challenge(s); say(s, { type: "auth-ok", mac: bridgeMac(s, "guess") }); }],
  ["one that sends our own proof back", (s: FakeSocket) => { challenge(s); say(s, { type: "auth-ok", mac: (frame(s, 1) as AuthProofFrame).mac }); }],
  ["one with a real bridge's proof for another port", (s: FakeSocket) => { challenge(s); say(s, { type: "auth-ok", mac: bridgeMac(s, "s3cr3t", "bridge", 8789) }); }],
] as const) {
  check(`${who} → 'not dtwin', closed; no command runs, nothing is sent to it, and the walk goes on`, (() => {
    const w = boot(); w.msg({ type: "token", token: "s3cr3t" }); const s = w.last(); act(s);
    const said = w.el("pill").textContent === "not dtwin" && w.el("bridge").className === "bad" && s.readyState === 3;
    const nothing = gaveNothing(w, s);
    w.runTimers();
    return said && nothing && portOf(w.last()) === 8788;
  })());
}
check("while the handshake is still going, what the main thread says of the file (an identity, a run's result) stays here", [rawOpen, challenge].every((stage) => {
  const w = boot(); w.msg({ type: "token", token: "s3cr3t" }); const s = w.last(); stage(s);
  return s.readyState === 1 && gaveNothing(w, s) && w.el("pill").textContent !== "connected";
}));
check("one that opens and never answers holds nothing up: the walk keeps its pace, and that port gets a fresh dial on its next turn (whoever took the first may be gone)", (() => {
  const w = boot(); w.msg({ type: "token", token: "s3cr3t" }); const stalled = w.last(); rawOpen(stalled);
  const waits: Array<number | undefined> = [];
  const ports: number[] = [];
  for (let i = 0; i < 3; i++) {
    waits.push(w.timers.find((t) => t.fn)?.ms);
    w.runTimers();
    ports.push(portOf(w.last()));
    if (i < 2) closeIt(w.last(), 1006);
  }
  const said = w.el("pill").textContent === "not answering" && w.el("bridge").className === "" && stalled.readyState === 3 && gaveNothing(w, stalled);
  openIt(w.last(), "s3cr3t");
  return said && waits.every((ms) => ms === PLUGIN_REDIAL_MS) && ports.join() === "8788,8789,8787" && w.last() !== stalled
    && w.el("pill").textContent === "connected" && !w.timers.some((t) => t.fn);
})());
check("'not running' is said once EVERY port has been tried, not after three failures on fewer", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); closeIt(w.last(), 1006); w.runTimers(); closeIt(w.last(), 1006); w.runTimers();
  const third = w.last(); w.runTimers(); closeIt(w.last(), 1006); // 8787 again, while 8789 has not answered yet
  const early = w.el("pill").textContent;
  closeIt(third, 1006);
  return portOf(third) === 8789 && early === "connecting…" && w.el("pill").textContent === "not running";
})());
check("…and a slow bridge that proves itself while another port is being dialled is taken, that dial dropped", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const slow = w.last(); challenge(slow); w.runTimers();
  const other = w.last();
  say(slow, { type: "auth-ok", mac: bridgeMac(slow, "t") });
  const taken = w.el("pill").textContent === "connected" && other !== slow && other.readyState === 3 && !w.timers.some((t) => t.fn);
  say(slow, { id: "r-1", cmd: "ping", args: {} });
  return taken && w.posted.some((p) => p.type === "bridge" && p.id === "r-1");
})());
check("a dial that never opens is given up the same way, and blames nobody", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const first = w.last();
  for (let i = 0; i < 3; i++) w.runTimers();
  return first.readyState === 3 && portOf(w.last()) === 8787 && w.el("pill").textContent === "connecting…";
})());
check("a socket that opened and closed before the proof, whatever the code → 'not answering', no accusation, still said once the other ports are tried", [1000, 1001, 1006, 1013, 4408, 4409].every((code) => [rawOpen, challenge].every((stage) => {
  const w = boot(); w.msg({ type: "token", token: "t" }); stage(w.last()); closeIt(w.last(), code);
  for (let i = 0; i < 2; i++) { w.runTimers(); closeIt(w.last(), 1006); }
  return w.el("pill").textContent === "not answering" && w.el("bridge").className === "" && w.el("connect").open === false;
})));
check("…and once nothing takes the socket there any more, 'not running'", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); challenge(w.last()); closeIt(w.last(), 1006);
  for (let i = 0; i < 3; i++) { w.runTimers(); closeIt(w.last(), 1006); }
  return w.el("pill").textContent === "not running";
})());
check("each socket gets a nonce of its own", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" });
  for (let i = 0; i < 4; i++) { rawOpen(w.last()); closeIt(w.last(), 1006); w.runTimers(); }
  return new Set(w.sockets.slice(0, 4).map((s) => (frame(s, 0) as AuthHelloFrame).nc)).size === 4;
})());
check("no crypto.subtle is needed: getRandomValues alone connects", (() => {
  const w = boot({ crypto: { getRandomValues: (a: Uint8Array) => crypto.webcrypto.getRandomValues(a) } }); w.msg({ type: "token", token: "t" }); openIt(w.last());
  return w.el("pill").textContent === "connected";
})());
check("no crypto.getRandomValues → nothing is dialled and the window says why (never a weaker nonce)", [undefined, {}].every((c) => {
  const w = boot({ crypto: c }); w.msg({ type: "token", token: "t" });
  return w.sockets.length === 0 && w.el("pill").textContent === "cannot connect" && w.el("bridge").className === "bad";
}));
console.log("reconnecting:");
check("a missed dial redials after REDIAL_MS (1 s), the interval the bridge's settle window is built from", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); closeIt(w.last(), 1006);
  const pending = w.timers.filter((t) => t.fn);
  return pending.length === 1 && pending[0]?.ms === 1000 && pending[0].ms === PLUGIN_REDIAL_MS;
})());
check("only ONE reconnect is ever pending, however many closes arrive", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last();
  closeIt(s, 1006); closeIt(s, 1006);
  return w.timers.filter((t) => t.fn).length === 1;
})());

console.log("liveness frames relayed to the bridge:");
// The bridge's stall check reads any frame as life. A bridge run's run-begin sends a progress frame at once,
// so a cold export is not silent on the socket until its first asset tick.
/** What the window sent after its half of the handshake. */
const afterAuth = (s: FakeSocket): string[] => s.sent.slice(2);
const progressFrames = (s: FakeSocket) => s.sent.filter((d) => (JSON.parse(d) as { type?: string }).type === "progress");
check("run-begin of a BRIDGE run → the socket gets {type:\"progress\",phase:\"start\"} at once", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  w.msg({ type: "run-begin", source: "bridge", label: "exportNode" });
  return progressFrames(s).join("|") === '{"type":"progress","phase":"start"}';
})());
check("run-begin of a UI run → nothing on the socket", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  w.msg({ type: "run-begin", source: "ui", label: "current selection" });
  return progressFrames(s).length === 0 && w.el("run-full").disabled === true; // …while the window's own chrome still opens
})());
check("a `queued` frame is relayed over the socket but does NOT open the run chrome (the run has not begun)", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  const statusBefore = w.el("status").textContent;
  w.msg({ type: "progress", phase: "queued", source: "bridge", label: "exportNode" });
  const relayed = progressFrames(s).map((d) => (JSON.parse(d) as { phase?: string }).phase).join(",");
  return relayed === "queued" && w.el("run-full").disabled === false && w.el("cancel").textContent === "" && w.el("status").textContent === statusBefore;
})());
check("…and during a UI run a `queued` frame leaves that run's status line alone", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); openIt(w.last());
  w.msg({ type: "run-begin", source: "ui", label: "current selection" });
  const during = w.el("status").textContent;
  w.msg({ type: "progress", phase: "queued", source: "bridge", label: "exportNode" });
  return w.el("status").textContent === during && /Exporting/.test(during);
})());
// A scene read that waited (state.ts scheduleRun) begins without a run of the window's own: the plugin posts a
// request-scoped `start` progress frame instead of run-begin. Relayed (the bridge re-arms that request's budget on it),
// with no run chrome — and during a run, that run's status line is left alone.
check("an unbracketed `start` progress frame is relayed with its requestId but does NOT open the run chrome", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  const statusBefore = w.el("status").textContent;
  w.msg({ type: "progress", phase: "start", source: "bridge", label: "listPages", requestId: "rS-1" });
  return progressFrames(s).join("|") === '{"type":"progress","phase":"start","requestId":"rS-1"}'
    && w.el("run-full").disabled === false && w.el("cancel").textContent === "" && w.el("status").textContent === statusBefore;
})());
check("…and during a UI run it leaves that run's status line alone", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); openIt(w.last());
  w.msg({ type: "run-begin", source: "ui", label: "current selection" });
  const during = w.el("status").textContent;
  w.msg({ type: "progress", phase: "start", source: "bridge", label: "listPages", requestId: "rS-2" });
  return w.el("status").textContent === during && /Exporting/.test(during);
})());
// the frames name their run's request, so the bridge delivers them to that request only.
check("run-begin of a bridge run with a requestId → the `start` frame carries it; a `queued` frame keeps its requestId", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  w.msg({ type: "progress", phase: "queued", source: "bridge", label: "exportNode", requestId: "rB-2" });
  w.msg({ type: "run-begin", source: "bridge", label: "exportNode", requestId: "rA-1" });
  return progressFrames(s).join("|") === '{"type":"progress","phase":"queued","requestId":"rB-2"}|{"type":"progress","phase":"start","requestId":"rA-1"}';
})());

console.log("the bridge relay, wired into the window (each translation: test/plugin-relay.test.ts):");
check("socket open → get-identity to the main thread; its identity answer → the hello on the socket", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  const asked = w.posted.some((p) => p.type === "get-identity");
  w.msg({ type: "identity", identity: { instanceId: "i-1", file: "F", page: "P", fileKey: "K", fileKeyAvailable: true, pluginVersion: "0.1.0" } });
  return asked && afterAuth(s).join("|") === '{"type":"hello","instanceId":"i-1","file":"F","fileKey":"K","page":"P","pluginVersion":"0.1.0"}'
    && w.el("bridge").textContent.includes('"F"');
})());
check("a command frame → posted as {type:bridge}; its bridge-result → the reply frame on the socket", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  s.onmessage?.({ data: JSON.stringify({ id: "r-1", cmd: "ping", args: {} }) });
  const fwd = w.posted.find((p) => p.type === "bridge");
  w.msg({ type: "bridge-result", id: "r-1", ok: true, result: { pong: true } });
  return fwd?.id === "r-1" && afterAuth(s).join("|") === '{"id":"r-1","ok":true,"result":{"pong":true}}';
})());
check("a socket cancel {id} → a main-thread cancel of that id; an id-less one → nothing", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); openIt(s);
  s.onmessage?.({ data: JSON.stringify({ type: "cancel", id: "r-2" }) });
  s.onmessage?.({ data: JSON.stringify({ type: "cancel" }) });
  const cancels = w.posted.filter((p) => p.type === "cancel");
  return cancels.length === 1 && cancels[0]?.id === "r-2";
})());
check("socket close (and a 4401 close) → cancel scope:bridge to the main thread", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); openIt(w.last()); closeIt(w.last(), 1006);
  const w2 = boot(); w2.msg({ type: "token", token: "t" }); rejectIt(w2.last());
  const scoped = (x: typeof w) => x.posted.filter((p) => p.type === "cancel" && p.scope === "bridge").length === 1;
  return scoped(w) && scoped(w2);
})());
check("a frame for a socket that is not open is dropped, not thrown", (() => {
  const w = boot(); w.msg({ type: "token", token: "t" }); const s = w.last(); // still CONNECTING
  w.msg({ type: "bridge-result", id: "r-3", ok: true, result: 1 });
  return s.sent.length === 0 && w.el("status").className !== "err";
})());

console.log("Allow edits:");
check("the checkbox is labelled 'Allow edits', unchecked in the markup, and outside the collapsed connection section", (() => {
  const box = /<input id="allow-edits" type="checkbox"[^>]*>/.exec(html)?.[0] ?? "";
  const connectAt = html.indexOf('<details id="connect">');
  return box !== "" && !/checked/.test(box) && /<label id="edits-row" for="allow-edits">[\s\S]*?Allow edits/.test(html)
    && html.indexOf('id="allow-edits"') < connectAt;
})());
check("the window asks the main thread for the saved setting on load, and keeps the box disabled until it answers", (() => {
  const w = boot(); // the fake DOM does not parse markup, so the initial `disabled` is read from the markup itself
  return w.posted.some((p) => p.type === "get-allow-edits") && /<input id="allow-edits" type="checkbox" disabled/.test(html);
})());
check("allow-edits from the main thread drives the box and its on/off tag (the main thread is the truth)", (() => {
  const w = boot();
  w.msg({ type: "allow-edits", allowed: true });
  const on = w.el("allow-edits").checked === true && !w.el("allow-edits").disabled && w.el("edits-state").textContent === "on";
  w.msg({ type: "allow-edits", allowed: false });
  return on && w.el("allow-edits").checked === false && w.el("edits-state").textContent === "off";
})());
check("ticking the box posts set-allow-edits {allowed:true} and disables it until the answer", (() => {
  const w = boot();
  w.msg({ type: "allow-edits", allowed: false });
  const box = w.el("allow-edits"); box.checked = true; box.onchange?.();
  const sent = w.posted.filter((p) => p.type === "set-allow-edits");
  return sent.length === 1 && sent[0]?.allowed === true && box.disabled === true;
})());
check("a write notice from the main thread lands on the status line (red when refused)", (() => {
  const w = boot();
  w.msg({ type: "writes", applied: 2, ok: true, text: "Design Twin applied 2 edits to this file." });
  const shown = w.el("status").textContent === "Design Twin applied 2 edits to this file." && w.el("status").className !== "err";
  w.msg({ type: "writes", applied: 0, ok: false, text: "Design Twin refused an edit request — 'Allow edits' is off." });
  return shown && /refused/.test(w.el("status").textContent) && w.el("status").className === "err";
})());
// An empty bridge write (#206) runs and ends with no `writes` notice: the window must not keep "Applying edits…" once the
// run is over, so it goes back to the line it showed before; a run that said something keeps what it said.
check("a write run that ends saying nothing puts back the line from before it; one that said something keeps it", (() => {
  const w = boot();
  w.msg({ type: "selection", count: 0 });
  const before = w.el("status").textContent;
  w.msg({ type: "run-begin", source: "bridge", label: "write", requestId: "e1" });
  const during = w.el("status").textContent;
  w.msg({ type: "run-end" });
  const back = w.el("status").textContent === before && w.el("status").className !== "err";
  // A red line from before (an earlier refusal) comes back red.
  w.msg({ type: "writes", applied: 0, ok: false, text: "Design Twin refused an edit request — 'Allow edits' is off." });
  w.msg({ type: "run-begin", source: "bridge", label: "write", requestId: "e2" });
  w.msg({ type: "run-end" });
  const backRed = /'Allow edits' is off/.test(w.el("status").textContent) && w.el("status").className === "err";
  // A run that said something keeps it.
  w.msg({ type: "run-begin", source: "bridge", label: "write", requestId: "e3" });
  w.msg({ type: "writes", applied: 1, ok: true, text: "Design Twin applied 1 edit to this file." });
  w.msg({ type: "run-end" });
  const kept = w.el("status").textContent === "Design Twin applied 1 edit to this file.";
  // …as does one that put a review card up.
  w.msg({ type: "run-begin", source: "bridge", label: "write", requestId: "e4" });
  w.msg({ type: "review", id: "rv-e-a", lines: [], details: [], why: "x", previewable: false, waitMs: 900000 });
  w.msg({ type: "run-end" });
  const card = /review it below/.test(w.el("status").textContent);
  return during === "Applying edits requested over the bridge…" && back && backRed && kept && card;
})());
// A bridge pull's result goes to the socket, so run-end is all the window hears of how it ended.
console.log("a bridge pull's end:");
{
  const pull = (end: Record<string, unknown>, mid?: (w: ReturnType<typeof boot>) => void) => {
    const w = boot();
    w.msg({ type: "run-begin", source: "bridge", label: "exportNode", requestId: "p1" });
    w.msg({ type: "progress", phase: "pages", source: "bridge", label: "exportNode", nodes: 1204, page: { index: 1, of: 1, name: "Home" } });
    const during = w.el("status").textContent;
    mid?.(w);
    w.msg({ type: "run-end", ...end });
    return { during, text: w.el("status").textContent, red: w.el("status").className === "err", w };
  };
  check("a pull that completed → 'Export finished', not the progress line it left behind", (() => {
    const r = pull({});
    return /^Exporting page/.test(r.during) && r.text === "Export finished. [bridge: exportNode]" && !r.red && r.w.el("cancel").hidden === true && r.w.el("progress").hidden === true;
  })());
  check("…also one too short to send a progress frame", (() => {
    const w = boot();
    w.msg({ type: "run-begin", source: "bridge", label: "screenshot" });
    w.msg({ type: "run-end" });
    return w.el("status").textContent === "Export finished. [bridge: screenshot]";
  })());
  check("a pull that failed → says so in red, never 'finished'", (() => { const r = pull({ failed: true }); return /^Export failed/.test(r.text) && r.red; })());
  check("an abandoned pull keeps its own sentence", (() => { const r = pull({ abandoned: true }); return r.text === "Export cancelled — the caller went away." && r.red; })());
  const click = (w: ReturnType<typeof boot>): void => { w.el("cancel").onclick?.(); };
  check("Cancel: a stopped pull → 'cancelled', in red", (() => { const r = pull({ cancelled: true }, click); return /^Export cancelled — nothing was delivered/.test(r.text) && r.red; })());
  check("a Cancel too late to stop it: the pull's real end is said, and the refused ack after it does not replace it", (() => {
    const late = (end: Record<string, unknown>): string => { const { w } = pull(end, click); w.msg({ type: "cancel-ack", accepted: false }); return w.el("status").textContent; };
    return /^Export finished/.test(late({})) && /^Export failed/.test(late({ failed: true })) && /caller went away/.test(late({ abandoned: true }));
  })());
  check("a refused ack with no run-end before it still resolves 'Cancelling…'", (() => {
    const w = boot();
    w.msg({ type: "run-begin", source: "bridge", label: "exportNode" });
    click(w);
    w.msg({ type: "cancel-ack", accepted: false });
    return /^Nothing to cancel/.test(w.el("status").textContent);
  })());
  // #309: a click names the run on screen, so it can only stop that one.
  const cancels = (w: ReturnType<typeof boot>): unknown[] => w.posted.filter((m) => m.type === "cancel").map((m) => m.runId);
  check("Cancel names the run the window is showing, whoever started it", (() => {
    const w = boot();
    w.msg({ type: "run-begin", runId: 4, source: "bridge", label: "exportNode" });
    click(w);
    w.msg({ type: "run-end", cancelled: true });
    w.msg({ type: "run-begin", runId: 5, source: "ui", label: "current selection" });
    click(w);
    return cancels(w).join() === "4,5";
  })());
  for (const source of ["bridge", "ui"]) {
    check(`a refused late Cancel leaves the next run's (${source}) button, progress and line alone, and it can still be cancelled`, (() => {
      const w = boot();
      w.msg({ type: "run-begin", runId: 1, source: "bridge", label: "exportNode" });
      click(w);
      w.msg({ type: "run-end" });
      w.msg({ type: "run-begin", runId: 2, source, label: "exportFull" });
      const line = w.el("status").textContent;
      w.msg({ type: "cancel-ack", accepted: false, runId: 1 });
      const kept = w.el("status").textContent === line && w.el("cancel").hidden === false && w.el("progress").hidden === false && w.el("run-full").disabled === true;
      click(w);
      const again = cancels(w).join() === "1,2" && /^Cancelling/.test(w.el("status").textContent);
      w.msg({ type: "run-end", cancelled: true });
      return kept && again && /^Export cancelled — nothing was delivered/.test(w.el("status").textContent);
    })());
  }
  check("…also when that next run was cancelled before the refusal arrived", (() => {
    const w = boot();
    w.msg({ type: "run-begin", runId: 1, source: "bridge", label: "exportNode" });
    click(w);
    w.msg({ type: "run-end" });
    w.msg({ type: "run-begin", runId: 2, source: "bridge", label: "exportNode" });
    click(w);
    w.msg({ type: "cancel-ack", accepted: false, runId: 1 });
    w.msg({ type: "progress", runId: 2, phase: "pages", source: "bridge", label: "exportNode", nodes: 3 });
    return /^Cancelling/.test(w.el("status").textContent) && w.el("cancel").hidden === false && w.el("cancel").disabled === true;
  })());
  // #445: a write that is applying cannot be stopped, so what it says it did stands, whatever is clicked.
  check("a write offers no Cancel; a click during it sends nothing and its own line stays", (() => {
    const during = (notice: Record<string, unknown> | null, end: Record<string, unknown> = {}): { ok: boolean; text: string; red: boolean } => {
      const w = boot();
      w.msg({ type: "selection", count: 0 });
      w.msg({ type: "run-begin", runId: 1, source: "bridge", label: "exportNode" });
      const offered = w.el("cancel").hidden === false;
      w.msg({ type: "run-end" });
      w.msg({ type: "run-begin", runId: 2, source: "bridge", label: "write" });
      const hidden = w.el("cancel").hidden === true && w.el("progress").hidden === false;
      click(w);
      const applying = w.el("status").textContent === "Applying edits requested over the bridge…";
      if (notice) w.msg({ type: "writes", ...notice });
      w.msg({ type: "run-end", ...end });
      return { ok: offered && hidden && applying && cancels(w).length === 0, text: w.el("status").textContent, red: w.el("status").className === "err" };
    };
    const applied = during({ applied: 3, ok: true, text: "Design Twin applied 3 edits to this file." });
    const refused = during({ applied: 0, ok: false, text: "Design Twin refused an edit request — 'Allow edits' is off." });
    const threw = during({ applied: 0, ok: false, text: "A Design Twin edit failed." }, { failed: true });
    const silent = during(null);
    return applied.ok && applied.text === "Design Twin applied 3 edits to this file." && !applied.red
      && refused.ok && /refused/.test(refused.text) && refused.red
      && threw.ok && threw.text === "A Design Twin edit failed." && threw.red
      && silent.ok && silent.text === "Export finished. [bridge: exportNode]" && !silent.red;
  })());
  check("Cancel shows again for the run after a write", (() => {
    const w = boot();
    w.msg({ type: "run-begin", runId: 1, source: "bridge", label: "write" });
    w.msg({ type: "run-end" });
    w.msg({ type: "run-begin", runId: 2, source: "ui", label: "current selection" });
    return w.el("cancel").hidden === false;
  })());
  check("the window's own export: cancelled → says so; a Cancel too late → what really ended it", (() => {
    const own = (end: Record<string, unknown>, last: PluginMsg): string[] => {
      const w = boot();
      w.msg({ type: "run-begin", runId: 1, source: "ui", label: "current selection" });
      click(w);
      w.msg({ type: "run-end", ...end });
      const between = w.el("status").textContent;
      w.msg(last);
      return [between, w.el("status").textContent];
    };
    const stopped = own({ cancelled: true }, { type: "error", message: "export cancelled by the designer in Figma" });
    const failed = own({ failed: true }, { type: "error", message: "The page could not be read." });
    const done = own({}, { type: "files", files: [], assets: [], summary: "Home — 0 asset(s)", warnings: 0 });
    return stopped.every((t) => t === "Export cancelled — nothing was delivered.")
      && !/^Export cancelled/.test(String(failed[0])) && failed[1] === "The page could not be read."
      && !/^Export cancelled/.test(String(done[0])) && /^Ready: Home/.test(String(done[1]));
  })());
  check("a line something else wrote during the pull is kept", (() => {
    const r = pull({}, (w) => { w.msg({ type: "writes", applied: 1, ok: true, text: "Design Twin applied 1 edit to this file." }); });
    return r.text === "Design Twin applied 1 edit to this file.";
  })());
  check("the window's own export still ends on its files message", (() => {
    const w = boot();
    w.msg({ type: "run-begin", source: "ui", label: "current selection" });
    w.msg({ type: "run-end" });
    const between = w.el("status").textContent;
    w.msg({ type: "files", files: [], assets: [], summary: "Home — 0 asset(s)", warnings: 0 });
    return !/finished/.test(between) && /^Ready: Home/.test(w.el("status").textContent);
  })());
}

console.log("Review each change first:");
/** An element's text with its children's (a card line is built of spans). */
const textOf = (e: FakeEl): string => e.textContent + e.kids.map(textOf).join("");
const LINES: ReviewCardLine[] = [
  { head: "30 layers", rows: [{ field: "radius", from: "6", to: "20" }, { field: "fill", from: "#3b82f6", to: "#16a34a" }], show: { n: 30, total: 30 } },
  { head: "<img src=x onerror=alert(1)>", rows: [] },
  { head: "New frame 'Card', 320 wide, height hugs content", rows: [], tail: "lands right of the existing frames", show: { n: 0, total: 0, spot: true } },
];
const card = (id: string, previewable = false) => ({ type: "review", id, lines: LINES, details: ["patch: sets radius on 30 nodes"], why: "it changes 30 existing layers (over 25)", previewable, waitMs: 900000 });
check("the review card and its controls are in the markup, hidden until a write waits; the checkbox sits under Allow edits", (() => {
  const reviewIds = ["review", "review-why", "review-lines", "review-show-all", "review-details", "review-wait", "review-reason", "review-apply", "review-reject", "review-preview", "review-keep", "review-putback", "review-writes"];
  const connectAt = html.indexOf('<details id="connect">');
  return reviewIds.every((id) => new RegExp(`id="${id}"`).test(html)) && /<div id="review"[^>]*hidden/.test(html) && /<details id="review-details">/.test(html)
    && /<input id="review-writes" type="checkbox" disabled/.test(html) && html.indexOf('id="review-writes"') > html.indexOf('id="allow-edits"')
    && html.indexOf('id="review-writes"') < connectAt && /Review each change first/.test(html);
})());
// The hint under the two checkboxes lists what waits with the box clear. It is checked against review-policy.ts, which
// decides it: each fact that alone makes a batch wait has its words here, and a fact added to ReviewFacts does not
// compile until it has a row (#561: the hint left out a locked layer, a change by rule and a delete).
{
  const hint = (/<div class="hint" id="edits-hint"[^>]*>([^<]*)<\/div>/.exec(html)?.[1] ?? "");
  const quiet: ReviewFacts = { checkbox: false, sourceEdits: 0, bulkByRule: false, annotations: 0, repeated: 0, lockedLayers: 0, existingDeletes: 0, layers: 0, sinceApproval: 0 };
  const WAITS: Record<Exclude<keyof ReviewFacts, "checkbox">, { alone: Partial<ReviewFacts>; said: RegExp }> = {
    sourceEdits: { alone: { sourceEdits: 1 }, said: /a variable, a style or a main component/ },
    bulkByRule: { alone: { bulkByRule: true }, said: /picked by a rule/ },
    annotations: { alone: { annotations: 1 }, said: /a change that adds an annotation/ },
    repeated: { alone: { repeated: 1 }, said: /a change that adds an annotation/ },
    lockedLayers: { alone: { lockedLayers: 1 }, said: /a change to a locked layer or one inside it,/ },
    existingDeletes: { alone: { existingDeletes: 1 }, said: /a delete of a layer Claude Code did not make/ },
    layers: { alone: { layers: REVIEW_LAYER_LIMIT + 1 }, said: new RegExp("since your last approval over " + REVIEW_LAYER_LIMIT + "\\b") },
    sinceApproval: { alone: { sinceApproval: REVIEW_LAYER_LIMIT, layers: 1 }, said: new RegExp("since your last approval over " + REVIEW_LAYER_LIMIT + "\\b") },
  };
  check("the hint under the checkboxes was found, and nothing waits with the box clear and no such fact", hint.length > 100 && !reviewDecision(quiet).wait);
  for (const [fact, w] of Object.entries(WAITS)) {
    check(`with the box clear a batch waits for ${fact} alone, and the hint says so`, reviewDecision({ ...quiet, ...w.alone }).wait && w.said.test(hint));
  }
  // A layer inside a locked layer is one of the locked layers the policy counts (lock-spec.ts `inside`), so the hint names it.
  check("a layer inside a locked layer counts as locked, and the hint names it",
    /^Changes 1 locked layer: .* \(inside the locked /.test(lockedLine(lockedLayers([{ id: "1:2", name: "Title", inside: "Header" }]))) && / or one inside it\b/.test(hint));
  const listed = (/Even with it off, these wait: (.*)\.$/.exec(hint)?.[1] ?? "").split(/, (?:and )?(?=a (?:change|delete) )/);
  check(`the hint lists one thing per reason the policy has, no more (${listed.length})`, listed.length === new Set(Object.values(WAITS).map((w) => w.said.source)).size);
}
check("the window asks for the saved Review setting on load; the main thread's answer drives the box; clearing it posts set-review-writes", (() => {
  const w = boot();
  const asked = w.posted.some((p) => p.type === "get-review-writes");
  w.msg({ type: "review-writes", on: true });
  const shown = w.el("review-writes").checked === true && !w.el("review-writes").disabled;
  const box = w.el("review-writes"); box.checked = false; box.onchange?.();
  const sent = w.posted.filter((p) => p.type === "set-review-writes");
  return asked && shown && sent.length === 1 && sent[0]?.on === false && box.disabled === true;
})());
check("a waiting write shows the card: why, one item per line as TEXT (never markup), colour swatches, Show me, Details; Cancel hidden", (() => {
  const w = boot();
  w.msg({ type: "run-begin", source: "bridge", label: "write" });
  w.msg(card("rv-1-a"));
  const items = w.el("review-lines").kids;
  const swatches = (items[0]?.kids ?? []).flatMap((k) => k.kids).filter((k) => k.className === "rv-sw");
  const shows = items.map((li) => li.kids.find((k) => k.className === "rv-show")?.textContent);
  return !w.el("review").hidden && items.length === 3
    && textOf(must(items[0], "line 0")).startsWith("30 layers: radius 6 → 20, fill #3b82f6 → #16a34a") && swatches.length === 2 && swatches[0]?.style.background === "#3b82f6"
    && textOf(must(items[1], "line 1")).startsWith("<img src=x onerror=alert(1)>") && items.every((li) => li.innerHTML === "")
    && shows[0] === "Show me" && shows[1] === undefined && shows[2] === "Show where" && !w.el("review-show-all").hidden
    && w.el("review-detail-lines").kids[0]?.textContent === "patch: sets radius on 30 nodes" && /^Waiting because it changes 30 existing layers/.test(w.el("review-why").textContent)
    && w.el("cancel").hidden === true && /15 min/.test(w.el("review-wait").textContent) && /review it below/.test(w.el("status").textContent) && w.el("review-preview").hidden;
})());
check("Show me / Show all post review-show with the line's index (-1 for all)", (() => {
  const w = boot();
  w.msg(card("rv-2-a"));
  w.el("review-lines").kids[0]?.kids.find((k) => k.className === "rv-show")?.onclick?.();
  w.el("review-show-all").onclick?.();
  w.msg({ type: "review-shown", text: "Showing 30 layers." });
  const sent = w.posted.filter((p) => p.type === "review-show");
  return sent.length === 2 && sent[0]?.index === 0 && sent[1]?.index === -1 && sent[0]?.id === "rv-2-a" && w.el("review-shown").textContent === "Showing 30 layers.";
})());
check("Apply posts review-answer {action:'apply'} with no reason, and disables the buttons until the main thread says where the card is", (() => {
  const w = boot();
  w.msg(card("rv-3-a"));
  w.el("review-reason").value = "ignored on apply";
  w.el("review-apply").onclick?.();
  const sent = w.posted.filter((p) => p.type === "review-answer");
  return sent.length === 1 && sent[0]?.id === "rv-3-a" && sent[0]?.action === "apply" && sent[0]?.reason === undefined
    && w.el("review-apply").disabled && w.el("review-reject").disabled;
})());
check("Reject posts review-answer {action:'reject'} with the typed reason", (() => {
  const w = boot();
  w.msg(card("rv-4-a"));
  w.el("review-reason").value = "Use the token.";
  w.el("review-reject").onclick?.();
  const sent = w.posted.filter((p) => p.type === "review-answer");
  return sent.length === 1 && sent[0]?.action === "reject" && sent[0]?.reason === "Use the token.";
})());
check("a previewable card: Preview on canvas, then the main thread's 'previewing' turns it to Keep / Put back, and 'waiting' back", (() => {
  const w = boot();
  w.msg(card("rv-5-a", true));
  const offered = !w.el("review-preview").hidden && /everyone in this file sees it/.test(w.el("review-note").textContent);
  w.el("review-preview").onclick?.();
  const asked = w.posted.filter((p) => p.type === "review-answer").at(-1)?.action === "preview" && w.el("review-preview").disabled;
  w.msg({ type: "review-state", id: "rv-5-a", state: "previewing", note: "On the canvas now" });
  const previewing = w.el("review-ask").hidden && !w.el("review-previewing").hidden && !w.el("review-putback").disabled && w.el("review-note").textContent === "On the canvas now";
  w.el("review-putback").onclick?.();
  const putBack = w.posted.filter((p) => p.type === "review-answer").at(-1)?.action === "put-back";
  w.msg({ type: "review-state", id: "rv-5-a", state: "waiting", note: "Put back." });
  const back = !w.el("review-ask").hidden && w.el("review-previewing").hidden && !w.el("review-apply").disabled;
  w.msg({ type: "review-state", id: "other", state: "previewing" });
  return offered && asked && previewing && putBack && back && w.el("review-previewing").hidden;
})());
check("a preview's picture: a row per screen, its before and after side by side through blob: URLs, 'Drawing…' until drawn, a note where there is none", (() => {
  const w = boot();
  w.msg(card("rv-p-a", true));
  const hiddenFirst = w.el("review-picture").hidden;
  const png = new Uint8Array([137, 80, 78, 71]);
  w.msg({ type: "review-picture", id: "rv-p-a", kind: "preview", rows: [{ name: "Screen", before: { png }, after: {} }, { name: "Added", before: { note: "New — not in the file before" }, after: {} }], more: 2, drawing: true, putBack: false });
  const rows = w.el("review-picture-rows").kids;
  const side = (r: number, k: number): FakeEl | undefined => rows[r]?.kids[1]?.kids[k];
  const drawing = !w.el("review-picture").hidden && rows.length === 3 && rows[0]?.kids[0]?.textContent === "Screen"
    && side(0, 0)?.kids[1]?.src === "blob:0:image/png" && side(0, 1)?.kids[1]?.textContent === "Drawing…" && /^New/.test(side(1, 0)?.kids[1]?.textContent ?? "")
    && rows[2]?.textContent === "+2 more not pictured" && w.el("review-picture-title").textContent === "Before, and as previewed";
  w.msg({ type: "review-picture", id: "rv-p-a", kind: "preview", rows: [{ name: "Screen", before: { png }, after: { png } }], more: 0, drawing: false, putBack: true });
  const replaced = w.urls.freed.join(",") === "blob:0:image/png" && w.el("review-picture-rows").kids.length === 1 && /put back now/.test(w.el("review-picture-title").textContent);
  w.msg({ type: "review-picture", id: "other", kind: "goes", rows: [{ name: "X", before: {}, after: {} }], more: 0, drawing: false, putBack: false });
  const ignored = w.el("review-picture-rows").kids[0]?.kids[0]?.textContent === "Screen";
  w.msg({ type: "review-end", id: "rv-p-a", end: "rejected" });
  const freed = w.urls.freed.length === 3 && w.el("review-picture").hidden;
  return hiddenFirst && drawing && replaced && ignored && freed;
})());
check("the picture sits below the card's buttons (it never pushes Apply / Keep / Put back out of the window), with no scroll of its own", (() => {
  const at = (x: string): number => html.indexOf('id="' + x + '"');
  return at("review-picture") > at("review-putback") && at("review-picture") > at("review-apply") && at("review-picture") < html.indexOf("</div>\n<div id=\"progress\"")
    && !/#review-picture-rows\s*\{[^}]*overflow/.test(html);
})());
check("while previewing or being put back, the card no longer says nothing changes until Apply; waiting again, it does", (() => {
  const w = boot();
  w.msg(card("rv-w-a", true));
  w.msg({ type: "review-state", id: "rv-w-a", state: "previewing" });
  const hid = w.el("review-wait").hidden;
  // Put back clicked: busy while the preview is still in the file.
  w.msg({ type: "review-state", id: "rv-w-a", state: "busy" });
  const busy = w.el("review-wait").hidden;
  w.msg({ type: "review-state", id: "rv-w-a", state: "waiting" });
  return hid && busy && !w.el("review-wait").hidden;
})());
check("what a delete takes: titled so, its after says it goes", (() => {
  const w = boot();
  w.msg(card("rv-g-a"));
  w.msg({ type: "review-picture", id: "rv-g-a", kind: "goes", rows: [{ name: "Old screen", before: {}, after: { note: "Deleted — only Undo in Figma brings it back" } }], more: 0, drawing: true, putBack: false });
  const row = w.el("review-picture-rows").kids[0];
  const ok1 = w.el("review-picture-title").textContent === "What it takes away" && row?.kids[1]?.kids[0]?.kids[1]?.textContent === "Drawing…" && /^Deleted/.test(row?.kids[1]?.kids[1]?.kids[1]?.textContent ?? "");
  // A new card starts with no picture.
  w.msg(card("rv-g-b"));
  return ok1 && w.el("review-picture").hidden && w.el("review-picture-rows").innerHTML === "";
})());
check("review-end takes the card down, and says why when no click ended it (out of time, expired, withdrawn)", (() => {
  const w = boot();
  w.msg(card("rv-6-a"));
  w.msg({ type: "review-end", id: "other", end: "timed-out" });
  const stillUp = !w.el("review").hidden;
  w.msg({ type: "review-end", id: "rv-6-a", end: "timed-out" });
  const timedOut = w.el("review").hidden && /waited too long/.test(w.el("status").textContent) && w.el("status").className === "err";
  w.msg(card("rv-7-a"));
  w.msg({ type: "review-end", id: "rv-7-a", end: "expired" });
  const expired = w.el("review").hidden && /the agent stopped waiting/.test(w.el("status").textContent);
  w.msg(card("rv-8-a"));
  w.msg({ type: "review-end", id: "rv-8-a", end: "withdrawn" });
  const withdrawn = w.el("review").hidden && /withdrew/.test(w.el("status").textContent);
  w.el("review-apply").onclick?.();
  return stillUp && timedOut && expired && withdrawn && !w.posted.some((p) => p.type === "review-answer");
})());

report();

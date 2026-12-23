// The plugin's side of the bridge handshake (bridge/src/plugin-frames.ts says what crosses the wire, and why). The
// window (ui.html) dials a port and hands every frame to one of these until it says the bridge proved the token:
//   hello      -> the frame to send the moment the socket opens
//   receive()  -> what the bridge's next frame means: send this proof, open, or not our bridge
//   refusal()  -> what a close before that means: a wrong token, a dtwin from before this handshake, or nothing special
// The token never leaves this file except as a key: no frame carries it.
//
// SHA-256 and HMAC are written out here, not taken from crypto.subtle. That API exists only in a secure context, which
// a plugin iframe (origin `null`) may not be, and it is asynchronous. One small path that is always there, held to the
// bridge's node:crypto by test/bridge-auth.test.ts, beats two of which one would only ever run on some machines. The
// randomness is not written out: nonceHex takes crypto.getRandomValues (present in every context) or answers null, and
// the window then does not connect.
import { isRecord } from "../../bridge/src/json-util.ts";
import { PLUGIN_AUTH_KEY_LABEL, PLUGIN_AUTH_PROTO, proofText } from "../../bridge/src/plugin-frames.ts";
import type { AuthHelloFrame, AuthProofFrame } from "../../bridge/src/plugin-frames.ts";

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA-256 (FIPS 180-4) of `bytes`. */
export function sha256(bytes: Uint8Array): Uint8Array {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  // The message, a 1 bit, zeros, and its length in bits as 64 bits, in whole 64-byte blocks.
  const padded = new Uint8Array(((bytes.length + 8) >> 6 << 6) + 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(padded.length - 4, (bytes.length << 3) >>> 0);
  const w = new Uint32Array(64);
  const at = (a: ArrayLike<number>, i: number): number => a[i] as number;
  const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = at(w, i - 15), y = at(w, i - 2);
      w[i] = at(w, i - 16) + (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) + at(w, i - 7) + (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10));
    }
    const s = Array.from(h);
    for (let i = 0; i < 64; i++) {
      const a = at(s, 0), b = at(s, 1), c = at(s, 2), e = at(s, 4), f = at(s, 5), g = at(s, 6);
      const t1 = (at(s, 7) + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + at(K, i) + at(w, i)) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      s.pop();
      s.unshift((t1 + t2) | 0);
      s[4] = (at(s, 4) + t1) | 0;
    }
    for (let i = 0; i < 8; i++) h[i] = at(h, i) + at(s, i);
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  h.forEach((x, i) => outView.setUint32(i * 4, x));
  return out;
}

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};

/** HMAC-SHA256 (RFC 2104). */
export function hmacSha256(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? sha256(key) : key);
  return sha256(concat(block.map((b) => b ^ 0x5c), sha256(concat(block.map((b) => b ^ 0x36), msg))));
}

/** `s` as UTF-8, an unpaired surrogate as U+FFFD — what node:crypto makes of the same string. */
export function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    let c = ch.codePointAt(0) as number;
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

const hex = (b: Uint8Array): string => Array.from(b, (x) => (x < 16 ? "0" : "") + x.toString(16)).join("");
const HEX64 = /^[0-9a-f]{64}$/;

/** 32 fresh random bytes, hex, from `source` (the window's `crypto`), or null when it has no getRandomValues or that
 *  fails: there is no weaker source to fall back to. */
export function nonceHex(source: { getRandomValues?: (a: Uint8Array) => unknown } | null | undefined): string | null {
  if (!source || typeof source.getRandomValues !== "function") return null;
  const b = new Uint8Array(32);
  try { source.getRandomValues(b); } catch { return null; }
  return hex(b);
}

export interface BridgeAuthOptions {
  token: string;
  /** the port this socket was dialled on: a proof for one port is none on another */
  port: number;
  /** nonceHex()'s answer, a new one per socket */
  nonce: string;
  /** when this socket was dialled, on the wall clock as it reads now (whole ms) */
  dialledAt: () => number;
}

/** What a bridge frame means before the bridge is proved: `send` this proof; `open`: it holds the token, the relay may
 *  start; `foreign`: not our bridge, close the socket. */
export type AuthStep = { kind: "send"; frame: AuthProofFrame } | { kind: "open" } | { kind: "foreign" };

export interface BridgeAuth {
  hello: AuthHelloFrame;
  receive(data: unknown): AuthStep;
  /** Why the socket closed with `code` before it was proved: "token" — it knows the handshake and refused our proof;
   *  "old" — most likely a dtwin from before it, which refuses any first frame but the token; "busy" — a bridge that
   *  ran out of time or of waiting slots, or that we dialled too early; null — a bridge shutting down, or none. What
   *  closed it has proved nothing, so each is the likely cause, not a fact. */
  refusal(code: number | undefined): "token" | "old" | "busy" | null;
}

/** server-core.ts's close codes: a refused token or proof, and the three that only mean "again" (CLOSE_AUTH_TIMEOUT,
 *  CLOSE_STALE_DIAL, CLOSE_TRY_AGAIN). */
const CLOSE_BAD_TOKEN = 4401;
const CLOSE_AGAIN = [4408, 4409, 1013];

export function createBridgeAuth(o: BridgeAuthOptions): BridgeAuth {
  const key = hmacSha256(utf8(o.token), utf8(PLUGIN_AUTH_KEY_LABEL));
  const mac = (role: "plugin" | "bridge", ns: string, at: number): string => hex(hmacSha256(key, utf8(proofText(role, o.port, o.nonce, ns, at))));
  let expected: string | null = null; // the bridge's proof, once ours has been sent
  const parse = (data: unknown): Record<string, unknown> | null => {
    if (typeof data !== "string" || data.length > 1024) return null;
    try { const v = JSON.parse(data) as unknown; return isRecord(v) ? v : null; } catch { return null; }
  };
  return {
    hello: { type: "auth-hello", proto: PLUGIN_AUTH_PROTO, nc: o.nonce },
    receive(data) {
      const m = parse(data);
      if (!m) return { kind: "foreign" };
      if (expected === null) {
        if (m.type !== "auth-challenge" || m.proto !== PLUGIN_AUTH_PROTO || typeof m.ns !== "string" || !HEX64.test(m.ns)) return { kind: "foreign" };
        const at = o.dialledAt();
        expected = mac("bridge", m.ns, at);
        return { kind: "send", frame: { type: "auth-proof", at, mac: mac("plugin", m.ns, at) } };
      }
      return m.type === "auth-ok" && m.mac === expected ? { kind: "open" } : { kind: "foreign" };
    },
    refusal: (code) => (code === CLOSE_BAD_TOKEN ? (expected === null ? "old" : "token") : code !== undefined && CLOSE_AGAIN.includes(code) ? "busy" : null),
  };
}

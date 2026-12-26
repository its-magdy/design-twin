// plugin-frames.ts — the plugin <-> bridge protocol on the wire: the JSON each side sends over the socket.
// The bridge's side is server-core.ts (it sends BridgeFrames and parses what comes back); the plugin's side is
// figma-plugin/src/relay.ts, bundled into ui.html, which turns main-thread messages into these frames and these
// frames into main-thread messages. The test suites' fake plugin (test/fake-plugin.ts) drives that same relay.
//
// Dependency-free apart from type imports of commands.ts: the plugin's relay imports it, so it must type-check
// under figma-plugin/tsconfig.json (ES2019 lib, no Node types). server-core.ts re-exports the wire frames.
import type { Cmd, Commands } from "./commands.ts";

/** bridge -> plugin: run one command; the plugin answers with a ReplyFrame carrying the same id. */
export interface CommandFrame<C extends Cmd = Cmd> { id: string; cmd: C; args: Commands[C]["args"] }
/** bridge -> plugin: the bridge gave up on request `id` (timed out, stalled out, or its caller left). */
export interface CancelFrame { type: "cancel"; id: string }
export type BridgeFrame = CommandFrame | CancelFrame;

// THE HANDSHAKE. Both sides prove they hold the bridge token before anything else crosses the socket, and the token
// itself never does: whatever listens on a port the plugin dials learns nothing it could use.
//   plugin -> bridge  {type:"auth-hello", proto, nc}       nc: 32 random bytes, hex
//   bridge -> plugin  {type:"auth-challenge", proto, ns}   ns: the same, the bridge's
//   plugin -> bridge  {type:"auth-proof", at, mac}         mac: HMAC(k, proofText("plugin", port, nc, ns, at))
//   bridge -> plugin  {type:"auth-ok", mac}                mac: HMAC(k, proofText("bridge", port, nc, ns, at))
// k = HMAC-SHA256(token, PLUGIN_PROOF_LABEL): a key for this alone (daemon-auth.ts derives its own). What each part
// is for:
//   - a fresh nonce from each side in both MACs: a recorded exchange is worth nothing on the next socket;
//   - the role: neither side's proof can be sent back to it as the other's;
//   - the port the plugin DIALLED, checked against the one the bridge listens on: a listener on one port cannot pass
//     the exchange on to the real bridge on another;
//   - `at`, when the plugin dialled (wall clock, ms), which the bridge checks against when it started listening: a
//     listener cannot accept the plugin, give the port up, and pass that socket on to a bridge that starts there next
//     (to within the clocks' rounding, 2 ms: server-core.ts DIAL_SLACK_MS).
//     The third way to share a port — one listener on 127.0.0.1, another on [::1] — is shut by the bridge holding both;
//   - the plugin proves first: a web page may dial the bridge, and gets no MAC to test token guesses against.
// The plugin's side is figma-plugin/src/bridge-auth.ts, the bridge's server-core.ts.
export const PLUGIN_AUTH_PROTO = "dtwin-plugin/1";
export const PLUGIN_PROOF_LABEL = "dtwin-plugin-ws/v1";
/** What each side MACs. Every field has a fixed alphabet with no NUL in it, so no two inputs share a text. */
export const proofText = (role: "plugin" | "bridge", port: number, nc: string, ns: string, at: number): string =>
  [role, port, nc, ns, at].join("\0");
export interface AuthHelloFrame { type: "auth-hello"; proto: string; nc: string }
export interface AuthChallengeFrame { type: "auth-challenge"; proto: string; ns: string }
export interface AuthProofFrame { type: "auth-proof"; at: number; mac: string }
export interface AuthOkFrame { type: "auth-ok"; mac: string }
/** plugin -> bridge: the bridge token as the first frame, from plugins up to 0.3.1 (#189). Accepted until 0.5.0; this
 *  plugin never sends it, whatever answers. */
export interface AuthFrame { type: "auth"; token: string }
/** plugin -> bridge: who this plugin is, sent on every socket open and when the file's name or the open page's changes. The
 *  relay sends null for what it does not know; a plugin older than version reporting omits pluginVersion. */
export interface HelloFrame {
  type: "hello";
  instanceId?: string | null; file?: string | null; fileKey?: string | null; page?: string | null; pluginVersion?: string | null;
}
/** plugin -> bridge: an unsolicited progress tick (figma-plugin/src/progress.ts), for the run serving `requestId`. */
export interface ProgressFrame {
  type: "progress";
  requestId?: string | null; phase?: string; page?: { index: number; of: number; name?: string | null } | null;
  nodes?: number | null; assets?: number | null;
}
/** plugin -> bridge: the answer to command `id`. */
export type ReplyFrame = { [C in Cmd]: { id: string; ok: true; result: Commands[C]["reply"] } }[Cmd] | { id: string; ok: false; error: string };
/** A ReplyFrame as the relay sends it: the main thread's result, whose shape server-core checks on arrival
 *  (commands.ts replyShapeError) — the relay forwards it, it cannot know it. */
export type RelayedReplyFrame = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: string };
export type PluginWireFrame = AuthFrame | AuthHelloFrame | AuthProofFrame | HelloFrame | ProgressFrame | ReplyFrame;

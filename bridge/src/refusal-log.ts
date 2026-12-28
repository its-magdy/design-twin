// refusal-log.ts — which refused connections the bridge says in its log, and how often (server-core.ts).
//
// The plugin redials on its own, so one window with a stale token is refused every few seconds, for as long as it is
// open. Each reason is said once, and not again while it keeps coming: the line would say the same. Each is on its own
// clock: one limit for all let a window that keeps retrying hide the refusal of another (#313). One that was away and
// comes back is said again. What counts as a reason of its own:
//   token      a wrong token the bridge was sent (plugins up to 0.3.1), by its fingerprint; "no token" is one too.
//   proof      a failed handshake proof (the current plugin). It says nothing about WHICH token made it, so two windows
//              cannot be told apart by what they send, only by when they dial: a window comes back to the same port once
//              per walk of the ports (timeouts.ts PLUGIN_REDIAL_MS), sooner only when a token is saved in it, which is
//              worth a line too. A dial within a walk of the ones already known is therefore another window. A window
//              in the background can walk at half that pace, and then two that take turns can pass for one. The proof's own dial time is compared, not when it was read
//              here: a busy bridge reads late and then in a bunch.
//   handshake  something that did not follow the handshake, so most likely not the plugin.
// Unauthenticated peers choose the tokens and the dial times, so both are capped: past MAX_REASONS lines of one kind in
// REFUSAL_LOG_MS nothing more of that kind is said until one of them is older, and at most MAX_REMEMBERED reasons of a kind
// are remembered (the one heard least recently is forgotten first). That bounds the log and the memory, and keeps a
// flood of one kind from hiding the others. Only log lines depend on this, never who is let in.
import type { Clock } from "./clock.ts";
import { ALLOWED_PORTS } from "./ports.ts";
import { PLUGIN_REDIAL_MS } from "./timeouts.ts";

export const REFUSAL_LOG_MS = 30000;
/** At most this many wrong tokens, and this many windows with a failed proof, are said per REFUSAL_LOG_MS. */
export const MAX_REASONS = 8;
export const MAX_REMEMBERED = 64;
/** A wrong token, or a stranger, not heard from for this long was away: longer than a hidden window's timers can be
 *  held back (once a minute). */
export const AWAY_MS = 5 * 60_000;
/** How long a window takes to come back to the same port. */
const WALK_MS = ALLOWED_PORTS.length * PLUGIN_REDIAL_MS;
/** Rounding in the dial times. A timer is never early, so nothing more is needed. */
const WALK_SLACK_MS = 100;
/** A window not heard from for this long counts as gone, and the next dial as a new one's. Longer than a walk in the
 *  background (timers on whole seconds: up to 6 s), and short, so that a window opened after another was fixed is said. */
const GONE_MS = 3 * WALK_MS;

export interface RefusalLog {
  /** Say that this token was refused? By fingerprint, never the token; null: none was presented. */
  token(fingerprint: string | null): boolean;
  /** Say that this proof was refused? `dialledAt`: the dial time it carries, wall-clock ms. */
  proof(dialledAt: number): boolean;
  /** Say that this connection did not follow the handshake? */
  handshake(): boolean;
}

export function createRefusalLog(clock: Pick<Clock, "now">): RefusalLog {
  const tokens = new Map<string | null, number>(); // fingerprint -> when it was last refused, the latest last
  let tokenLines: number[] = []; // when the last lines about a token were written
  let windows: Array<{ dialledAt: number }> = []; // the same order
  let proofLines: number[] = [];
  let handshakeAt = -Infinity;
  const recent = (saidAt: number): boolean => clock.now() - saidAt <= REFUSAL_LOG_MS;
  return {
    token(fingerprint) {
      const seen = tokens.get(fingerprint);
      const known = seen !== undefined && clock.now() - seen <= AWAY_MS;
      tokenLines = tokenLines.filter(recent);
      if (!known && tokenLines.length >= MAX_REASONS) return false; // not remembered either: said when there is room
      tokens.delete(fingerprint);
      tokens.set(fingerprint, clock.now());
      for (const f of tokens.keys()) { if (tokens.size <= MAX_REMEMBERED) break; tokens.delete(f); }
      if (!known) tokenLines.push(clock.now());
      return !known;
    },
    proof(dialledAt) {
      const since = (w: { dialledAt: number }): number => dialledAt - w.dialledAt;
      // The latest dial it can be the next one of: an older one is more likely a window that has gone.
      let known: (typeof windows)[number] | undefined;
      for (const w of windows) {
        if (since(w) >= WALK_MS - WALK_SLACK_MS && since(w) <= GONE_MS && (!known || w.dialledAt > known.dialledAt)) known = w;
      }
      const from = known;
      if (from) {
        windows = [...windows.filter((w) => w !== from), { dialledAt }];
        return false;
      }
      proofLines = proofLines.filter(recent);
      if (proofLines.length >= MAX_REASONS) return false;
      windows = [...windows.filter((w) => Math.abs(since(w)) <= GONE_MS), { dialledAt }].slice(-MAX_REMEMBERED);
      proofLines.push(clock.now());
      return true;
    },
    handshake() {
      const known = clock.now() - handshakeAt <= AWAY_MS;
      handshakeAt = clock.now();
      return !known;
    },
  };
}

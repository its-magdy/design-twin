// refusal-log.ts — which refused connections the bridge says in its log, and how often (server-core.ts).
//
// The plugin redials on its own, so one window with a stale token is refused every few seconds. Each reason is said at
// most once per REFUSAL_LOG_MS, and each on its own clock: one limit for all let a window that keeps retrying hide the
// refusal of another (#313). What counts as a reason of its own:
//   token      a wrong token the bridge was sent (plugins up to 0.3.1), by its fingerprint; "no token" is one too.
//   proof      a failed handshake proof (the current plugin). It says nothing about WHICH token made it, so two windows
//              cannot be told apart by what they send, only by when they dial: a window comes back to the same port once
//              per walk of the ports (timeouts.ts PLUGIN_REDIAL_MS), sooner only when a token is saved in it, which is
//              worth a line too. A dial within a walk of the ones already known is therefore another window. A window
//              in the background can walk at half that pace, and then two that take turns can pass for one. The proof's own dial time is compared, not when it was read
//              here: a busy bridge reads late and then in a bunch.
//   handshake  something that did not follow the handshake, so most likely not the plugin.
// Unauthenticated peers choose the tokens and the dial times, so the reasons remembered are capped: past MAX_REASONS
// of one kind in one interval nothing more of that kind is said. That bounds the log and the memory, and keeps a flood of
// one kind from hiding the others. Only log lines depend on this, never who is let in.
import type { Clock } from "./clock.ts";
import { ALLOWED_PORTS } from "./ports.ts";
import { PLUGIN_REDIAL_MS } from "./timeouts.ts";

export const REFUSAL_LOG_MS = 30000;
/** At most this many wrong tokens, and this many windows with a failed proof, are said per REFUSAL_LOG_MS. */
export const MAX_REASONS = 8;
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
  const tokens = new Map<string | null, number>(); // fingerprint -> when it was said
  let windows: Array<{ dialledAt: number; saidAt: number }> = [];
  let handshakeAt = -Infinity;
  const recent = (saidAt: number): boolean => clock.now() - saidAt <= REFUSAL_LOG_MS;
  return {
    token(fingerprint) {
      for (const [f, saidAt] of tokens) if (!recent(saidAt)) tokens.delete(f);
      if (tokens.has(fingerprint) || tokens.size >= MAX_REASONS) return false;
      tokens.set(fingerprint, clock.now());
      return true;
    },
    proof(dialledAt) {
      const since = (w: { dialledAt: number }): number => dialledAt - w.dialledAt;
      // The latest dial it can be the next one of: an older one is more likely a window that has gone.
      let known: (typeof windows)[number] | undefined;
      for (const w of windows) {
        if (since(w) >= WALK_MS - WALK_SLACK_MS && since(w) <= GONE_MS && (!known || w.dialledAt > known.dialledAt)) known = w;
      }
      if (known) {
        known.dialledAt = dialledAt;
        if (recent(known.saidAt)) return false;
        known.saidAt = clock.now();
        return true;
      }
      // One that has gone still counts against the cap until its line is REFUSAL_LOG_MS old.
      windows = windows.filter((w) => recent(w.saidAt) || Math.abs(since(w)) <= GONE_MS);
      if (windows.length >= MAX_REASONS) return false;
      windows.push({ dialledAt, saidAt: clock.now() });
      return true;
    },
    handshake() {
      if (recent(handshakeAt)) return false;
      handshakeAt = clock.now();
      return true;
    },
  };
}

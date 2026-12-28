// bridge-observer.ts — the bridge holder's read-only lifetime: find out who holds the bridge and whether a plugin is on
// it, and change nothing.
//
// bridge-holder.ts takes the bridge (one-shot, serve, session): it commits the token, refreshes an installed plugin
// copy, binds, and may publish on the daemon socket. `dtwin doctor` must do none of that — it is safe to run at any
// moment, including while a daemon or the MCP server holds the port — so it used to re-derive the holder's order
// itself (the daemon address, the socket check, its status, a port probe, a bridge of its own) and read the settings
// again on the way. This module is that order, once, with the holder's own settings and no side effects. It finds the
// daemon and binds through the holder's own pieces — daemonSide (the address the settings resolve to) and openBridge
// (the one bind) — so doctor cannot look for the daemon somewhere else, or bind another way, than the holder does:
//
//   holder()  the daemon at the address the settings resolve to, or one on another port → { via: "daemon", status }, its
//             status with the files of every bridge that is up (all-bridges.ts); else the port: free
//             → { via: "free" }, held by something else → { heldBy: websocket | http | unknown } (a plain HTTP GET:
//             a bridge answers 426 — never a WebSocket, which would register as a plugin client on whoever holds it).
//   watch()   only after holder() said free: a bridge of this process's own, with the token as resolved (never
//             committed, so a token nobody saved is never minted to disk), for up to `waitMs`, then closed —
//             { via: "own", clients, badToken, expected, oldPlugin }, or { error } when it could not be opened (the port taken
//             since holder() looked, too: openBridge's held-port error, never server-core's exit).
//   awaitDaemon()  only after holder() said daemon: ask that daemon (`dtwin serve`, or the MCP server) for its status
//             again, once a second, until a plugin is on it or `waitMs` is over. One small question at a time, on a
//             connection of its own, which the daemon answers itself: its plugins and other clients see nothing.
//
// doctor.run takes an observer as a dependency (a suite passes a fake) and only words what it says.
import type { DaemonStatusView, ServeHandle } from "./daemon.ts";
import type { BridgeSettings } from "./settings.ts";
import { daemonSide, openBridge, bridgesElsewhere, elsewhereNote } from "./bridge-holder.ts";
import type { Elsewhere } from "./bridge-holder.ts";
import { serve, SilentHolderError } from "./daemon.ts";
import { servedBridge } from "./route.ts";
import { daemonAddressOf } from "./settings.ts";
import { ipcKey } from "./daemon-auth.ts";
import { errMsg } from "./errmsg.ts";
import { probePort } from "./port-probe.ts";
import type { PortProbe } from "./port-probe.ts";
import { systemClock } from "./clock.ts";
import type { Clock } from "./clock.ts";
import type { Bridge, ClientRow } from "./server-core.ts";

export { probePort } from "./port-probe.ts";
export type { PortProbe } from "./port-probe.ts";

/** Who holds the bridge. `port` is the probe of the settings' port; `refused` is why the daemon socket's location
 *  cannot be used (daemon.sockProblem) — then no daemon was looked up there. `silent`: something holds the daemon
 *  socket but did not answer (daemon.SilentHolderError's message), so whether a daemon runs is not known. */
export type Holding = HeldBy & {
  /** what to know of the bridges on the other ports whose files are not used (bridge-holder.ts elsewhereNote) */
  beside?: string[];
};
type HeldBy =
  | { via: "daemon"; status: DaemonStatusView; port: PortProbe; refused: null }
  | { via: "free"; port: PortProbe; refused: string | null; silent?: string }
  | { heldBy: "websocket" | "http" | "unknown"; detail?: string; port: PortProbe; refused: string | null; silent?: string };

/** A token the probe bridge refused (server-core authStats().lastBadToken). */
export interface BadToken { at: number; fingerprint: string | null; proof?: boolean }

/** What a bridge of this process's own saw in its window. */
export type OwnView =
  | { via: "own"; clients: ClientRow[]; badToken: BadToken | null; expected: string | null; /** a plugin that is refused for its age came, and no other */ oldPlugin?: boolean }
  | { error: string };

/** How the wait on a daemon ended: its last status (a plugin on it, or none in time), or no daemon answering any more
 *  and what the port probe said then. */
export type DaemonWait =
  | { status: DaemonStatusView }
  | { status: null; port: PortProbe };

export interface BridgeObserver {
  holder(): Promise<Holding>;
  /** Only when holder() said `free`. Always closes what it opened. */
  watch(waitMs: number): Promise<OwnView>;
  /** Only when holder() said `daemon`, with no plugin on it. */
  awaitDaemon(waitMs: number): Promise<DaemonWait>;
}

/** The real observer, for `settings` (read once, at the entry). */
export function bridgeObserver(settings: BridgeSettings): BridgeObserver {
  return {
    async holder() {
      // The daemon is looked up where the holder looks it up (daemonSide): the address the settings resolve to — its
      // socket, or on Windows the pipe named from the token as the settings have it. A refused socket location is
      // reported, not read as "no daemon" (status() alone would only warn on stderr and return null).
      const side = daemonSide(settings);
      const refused = side.refused();
      let silent: { silent?: string } = {};
      const others = await bridgesElsewhere(settings);
      const status = await allStatus(others, refused ? async () => null : () => side.status().catch((e: unknown) => {
        if (e instanceof SilentHolderError) silent = { silent: e.message };
        return null;
      }));
      const notes = others.map(elsewhereNote).filter((n) => n !== null), beside = notes.length ? { beside: notes } : {};
      const port = await probePort(settings.port);
      if (status) return { via: "daemon", status, port, refused: null, ...beside };
      if (port.free) return { via: "free", port, refused, ...silent, ...beside };
      return { heldBy: port.holder ?? "unknown", ...(port.detail !== undefined ? { detail: port.detail } : {}), port, refused, ...silent, ...beside };
    },
    watch: (waitMs) => probePlugin(settings, waitMs),
    awaitDaemon(waitMs) {
      const side = daemonSide(settings);
      return awaitDaemonPlugin({ status: async (ms) => allStatus(await bridgesElsewhere(settings), () => side.status(ms)), port: () => probePort(settings.port) }, waitMs);
    },
  };
}

// The settings' own daemon as `own` reads it, else the first on another port, with the files of all of them that use the
// same token.
async function allStatus(others: readonly Elsewhere[], own: () => Promise<DaemonStatusView | null>): Promise<DaemonStatusView | null> {
  const mine = await own();
  const all = [mine, ...others.map((o) => (o.same === true ? o.status : null))].filter((s) => s !== null);
  const [first] = all;
  if (!first || all.length === 1) return first ?? null;
  return { ...first, pluginConnected: all.some((s) => s.pluginConnected), clients: all.flatMap((s) => s.clients ?? []), ...(all.some((s) => s.oldPlugin) ? { oldPlugin: true } : {}) };
}

// How often a daemon is asked again, and how often once a plugin is there but has not said its file name yet.
const DAEMON_POLL_MS = 1000;
const NAME_POLL_MS = 250;
// How long a connected plugin gets to name its file (its `hello` comes a beat after the socket; an old build never
// sends one). This, too, may run past the wait.
const NAME_GRACE_MS = 2000;
// One status question's budget: a busy daemon may be slow to read it, but near the end of the wait it is cut short,
// so a daemon that hangs holds doctor past its limit by this and the port probe at most.
const ASK_MAX_MS = 5000;
const ASK_MIN_MS = 1000;

/** With no daemon answering: whether the port shows it has stopped (free, or a plain HTTP server on it now). */
export const daemonGone = (port: PortProbe): boolean => port.free || port.holder === "http";

/** The wait behind awaitDaemon, over `look` (the daemon's status, the port) and a clock. A daemon that does not answer
 *  is not taken for gone at once: it may be busy, or another MCP server may be taking the bridge over. The wait ends
 *  early only when two looks in a row find no daemon and the port free or held by a plain HTTP server. */
export async function awaitDaemonPlugin(
  look: { status(timeoutMs: number): Promise<DaemonStatusView | null>; port(): Promise<PortProbe> },
  waitMs: number, clock: Clock = systemClock,
): Promise<DaemonWait> {
  const end = clock.now() + waitMs;
  let nameBy: number | null = null; // set while a plugin is connected but not named
  let gone = 0;
  for (;;) {
    const left = (nameBy ?? end) - clock.now();
    await new Promise<void>((r) => { clock.after(Math.min(nameBy === null ? DAEMON_POLL_MS : NAME_POLL_MS, Math.max(0, left)), r); });
    const budget = Math.min(ASK_MAX_MS, Math.max(ASK_MIN_MS, end - clock.now()));
    const status = await look.status(budget).catch(() => null);
    if (!status) {
      nameBy = null;
      const port = await look.port();
      gone = daemonGone(port) ? gone + 1 : 0;
      if (gone >= 2 || clock.now() >= end) return { status: null, port };
      continue;
    }
    gone = 0;
    if (!status.pluginConnected) nameBy = null;
    else if ((status.clients ?? []).every((c) => c.identified !== false)) return { status };
    else nameBy ??= clock.now() + NAME_GRACE_MS;
    if (clock.now() >= (nameBy ?? end)) return { status };
  }
}

// Open a real bridge on the (free) port and see whether a plugin shows up. The plugin retries every second, one of
// three ports at a time (slower in a background window), hence the wait. The bridge's own stderr chatter is muted for
// the duration: doctor reports the same facts itself, in one place. server-core is imported lazily, so a doctor run
// that never probes does not load it. Bound as a session binds (openBridge, surviving): a port another process took
// since holder() found it free is this probe's error — before, server-core's exit ended doctor, its message muted.
// Shared on the daemon socket while it is up, as a command's own bridge is (bridge-holder.ts), so that a command started
// meanwhile uses it instead of finding the port held. ALWAYS closes.
export async function probePlugin(settings: BridgeSettings, waitMs: number): Promise<OwnView> {
  const realError = console.error;
  console.error = () => {};
  let bridge: Bridge | null = null;
  let shared: ServeHandle | null = null;
  let closed = (): void => {};
  const down = new Promise<void>((r) => { closed = r; });
  try {
    const core = await import("./server-core.ts");
    const b = await openBridge(core.createBridge, settings, true);
    bridge = b;
    const proofKey = settings.token.ok ? { proofKey: ipcKey(settings.token.resolved.token) } : {};
    shared = await serve(servedBridge(b, () => { b.close(); closed(); }), daemonAddressOf(settings), { idleMs: 0, signals: false, about: { holder: "one-shot" }, ...proofKey }).catch(() => null);
    const start = Date.now();
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // Only a refusal from THIS probe counts — the last bad token is kept process-wide. A plugin refused for its age does not
    // end the wait: one that can connect may be a redial behind it.
    const refused = () => { const bad = b.authStats().lastBadToken; return bad && bad.at >= start ? bad : null; };
    while (Date.now() - start < waitMs && !b.isConnected() && !refused()) await sleep(200);
    if (b.isConnected()) {
      // The file name arrives in a hello just after the socket opens, and a second open file may be a redial behind:
      // the bridge's own unaddressed wait (server-core awaitClient) covers both — the settle, then each socket's hello
      // or its identification grace — so the files are listed by name. Not bounded by the wait: every window is
      // stretched to the settle, so a probe whose plugin connects pays the settle (3.5 s) after it even with one file
      // open; a window that leaves meanwhile restarts the settle, up to the bridge's cap. A diagnostic can afford
      // that; naming a second open file is worth it.
      await b.awaitClient(null, Math.max(1, waitMs - (Date.now() - start)));
      return { via: "own", clients: b.listClients(), badToken: null, expected: b.authStats().expected };
    }
    return { via: "own", clients: [], badToken: refused(), expected: b.authStats().expected, ...(b.oldPlugin() ? { oldPlugin: true } : {}) };
  } catch (e) {
    return { error: errMsg(e) };
  } finally {
    if (shared) { shared.retire(); await down; } // a change another session sent through it lands first
    else if (bridge) bridge.close();
    console.error = realError;
  }
}

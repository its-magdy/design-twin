// What every harness area shares: the case shape, and reading the plugin's output without trusting its realm or
// narrowing a union first.
import type { Paint, Effect, VariableValue, ComposedColor } from "../../bridge/src/doc-types.ts";

/** One harness case: it builds its own world (scene.ts `world()`), so it runs the same in any order. */
export interface Case { name: string; run(): Promise<void> }

/** A caught error's message, without trusting its realm: code.js throws the VM context's Error, which
 *  is not `instanceof` this realm's. */
export interface Thrown { message: string }
export const thrown = (e: unknown): Thrown =>
  (typeof e === "object" && e !== null && "message" in e && typeof e.message === "string" ? { message: e.message } : { message: String(e) });

/** Whether `work` (synchronous) takes under `ms`: the best of up to three goes. A check on how the work grows (a
 *  pattern that backtracks, a count that multiplies) is slow every time it is wrong, so the best go fails it as surely
 *  as the first; one go the machine was busy during does not. */
export function within(ms: number, work: () => unknown): boolean {
  for (let go = 0; go < 3; go++) {
    const t = performance.now();
    work();
    if (performance.now() - t < ms) return true;
  }
  return false;
}

/** How one case ended: it ran through, it threw, or it was still waiting when its time ran out. */
export type CaseEnd = { end: "done" } | { end: "threw"; message: string } | { end: "stuck" };
/** Run `c`, for at most `ms`. A case that waits on something that never answers (a fake that answers one call when a
 *  broken plugin makes two, a card nobody presses) would otherwise hold the whole harness until the runner's cap for a
 *  suite, and name nothing: "stuck" lets the harness fail it by name and go on. The case itself is left as it is (it
 *  waits on a promise, so it does nothing more); its world is its own. */
export async function runCase(c: Case, ms: number): Promise<CaseEnd> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<CaseEnd>((res) => { timer = setTimeout(() => { res({ end: "stuck" }); }, ms); });
  const ran = (async (): Promise<CaseEnd> => { await c.run(); return { end: "done" }; })().catch((e: unknown): CaseEnd => ({ end: "threw", message: thrown(e).message }));
  try { return await Promise.race([ran, late]); } finally { clearTimeout(timer); }
}

// ---- driving the run chain (state.ts serializeRun) from outside
/** The error a bridge run fails with once its caller abandoned it (state.ts abandonedError). */
export const ABANDONED = "export cancelled: the bridge request that asked for it was abandoned (its caller timed out, stalled out, or disconnected)";
/** A promise a fake's callback waits on until the case opens it: holds a run mid-walk while another arrives. */
export const gate = (): { p: Promise<void>; open: () => void } => {
  let open = (): void => {};
  const p = new Promise<void>((r) => { open = r; });
  return { p, open };
};
/** A run's outcome without a rejection escaping: its value, or what it threw. */
export const settle = <T>(p: Promise<T>): Promise<{ v: T | null; err: Thrown | null }> =>
  p.then((v) => ({ v, err: null }), (e: unknown) => ({ v: null, err: thrown(e) }));

/** Move a fake clock (fake-clock.ts, as the plugin realm's time: fake-figma.ts clockRealm) on by `step` ms at a time
 *  until `until` holds: the clock's time that took, or null when `limit` ms passed without it. Between two steps the
 *  event loop turns a few times, so what a timer set going runs before time moves again. Nothing here reads the
 *  machine's clock: a busy machine makes the wait longer, never the answer different. */
export async function passUntil(clock: { advance(ms: number): void; now(): number }, until: () => boolean, limit: number, step = 50): Promise<number | null> {
  const from = clock.now();
  for (;;) {
    for (let i = 0; i < 4 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
    if (until()) return clock.now() - from;
    if (clock.now() - from >= limit) return null;
    clock.advance(step);
  }
}

/** The run the window is showing: the last run-begin it was sent (0, no run's id, before any). */
export const shownRun = (posted: ReadonlyArray<{ type: string; runId?: number }>): number => posted.findLast((m) => m.type === "run-begin")?.runId ?? 0;
/** What the window sends when its Cancel button is clicked now. */
export const cancelClick = (posted: ReadonlyArray<{ type: string; runId?: number }>): { type: "cancel"; runId: number } => ({ type: "cancel", runId: shownRun(posted) });

// ---- reading union-typed output without narrowing first (the assertions check `type` themselves)
/** Every field any member of a discriminated union may carry, all optional. Each member is assignable
 *  to it, so `flat()` is a widening, not a cast: a field the actual member lacks reads `undefined`,
 *  exactly as it did untyped. */
export type AnyOf<U> = { [K in U extends unknown ? keyof U : never]?: U extends unknown ? (K extends keyof U ? U[K] : never) : never };
export const flatPaint = (p: Paint): AnyOf<Paint> => p;
export const flatEffect = (e: Effect): AnyOf<Effect> => e;
/** A variable's per-mode value's alias target — `undefined` for a raw value, like `.aliasOf` on it was. */
export const aliasOf = (v: VariableValue): string | undefined => (typeof v === "object" && "aliasOf" in v ? v.aliasOf : undefined);
/** A variable's per-mode value's composed-colour halves — `undefined` for anything else. */
export const composedOf = (v: VariableValue | undefined): ComposedColor | undefined => (typeof v === "object" && "composed" in v ? v.composed : undefined);

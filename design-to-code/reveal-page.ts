// reveal-page.ts — a loaded page brought to the state the page capture reads it in: scrolled through once from top to
// bottom and back (what it shows, mounts or swaps when it comes into view is there), its lazy images loaded, its DOM quiet.
// The capture (capture-page.ts) reads the page so, and so does the check of the written screen (verify-probe --tags): the
// two must see the same page, or a right screen is reported as different.
import { setTimeout as sleep } from "node:timers/promises";
import type { Page } from "playwright";
import { eagerImages, scrollThrough } from "./probe-capture.ts";

const QUIET_MS = 500, QUIET_CAP_MS = 10_000;

export interface RevealOptions {
  /** the most the scroll through the page takes, and the wait for its images (read once the scroll is over), ms */
  scrollMs: number;
  imageMs: () => number;
  /** one step in the page, `what` it does: the caller bounds it by its own deadline */
  run: <T>(step: Promise<T>, what: string) => Promise<T>;
}

/** Scroll through the page, load its images, wait for a quiet DOM. What the scroll reached (null: it failed). */
export async function revealPage(page: Page, o: RevealOptions): Promise<Awaited<ReturnType<typeof scrollThrough>> | null> {
  const scrolled = await o.run(page.evaluate(scrollThrough, { capMs: o.scrollMs }).catch(() => null), "scrolling through the page");
  const end = Date.now() + o.imageMs();
  const eager = async (): Promise<number> => await o.run(page.evaluate(eagerImages), "making the page's images load");
  for (let loading = await eager(); loading > 0 && Date.now() < end; loading = await eager()) await sleep(100);
  // a quiet DOM: no mutation for QUIET_MS (at most QUIET_CAP_MS)
  await o.run(page.evaluate(`new Promise((done) => {
    let last = Date.now();
    const o = new MutationObserver(() => { last = Date.now(); });
    o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    const start = Date.now();
    const tick = () => { if (Date.now() - last >= ${QUIET_MS} || Date.now() - start >= ${QUIET_CAP_MS}) { o.disconnect(); done(true); } else setTimeout(tick, 50); };
    tick();
  })`).catch(() => undefined), "waiting for a quiet DOM");
  return scrolled;
}

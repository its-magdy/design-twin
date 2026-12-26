// Who this file is, told to the window, which sends it to the bridge as the `hello` (relay.ts). The window asks on every
// socket open. While the socket stays open the file can be renamed, and another page opened or the open one renamed: the
// bridge's listing would keep the old names. So from the first ask on both names are compared once a second, and a new
// one is announced the same way. Figma has no event for a rename that this plugin could listen to: `documentchange`
// needs every page loaded first (see change-feed.ts). The open page has one (`currentpagechange`), but the check is there
// anyway, sees a renamed page too, and says pages passed through quickly once.
import { errMsg } from "./util";
import { handleBridge } from "./bridge";
import type { IdentityMsg } from "./messages";

/** The names the bridge lists this file by. */
interface Names { file: string; page: string }

const NAME_CHECK_MS = 1000;

const namesNow = (): Names | null => { try { return { file: figma.root.name, page: figma.currentPage.name }; } catch { return null; } };

/** The answer to the window's get-identity: posts the identity, and again whenever the file's name or the open page's changes. */
export function createAnnouncer(post: (m: IdentityMsg) => void): () => Promise<void> {
  let told: Names | null = null; // the names last posted
  let watching = false;

  // Reuses the `whoami` handler, so the announcement and the --whoami probe can never report different identities.
  async function announce(): Promise<void> {
    const names = namesNow();
    const identity = await handleBridge("whoami", {});
    // The names read before the wait: a change during it is then seen by the next check, at worst announced twice.
    told = names;
    post({ type: "identity", identity });
  }

  function watch(): void {
    setTimeout(() => {
      const names = namesNow();
      const changed = names !== null && (told === null || names.file !== told.file || names.page !== told.page);
      // A read that fails posts nothing (the bridge keeps what it has) and is tried again at the next check.
      (changed ? announce() : Promise.resolve())
        .catch((e: unknown) => { console.error("[export] could not announce the file's new name or open page:", e); })
        .then(watch, watch);
    }, NAME_CHECK_MS);
  }

  return async () => {
    try { await announce(); } catch (e) { post({ type: "identity", identity: { error: errMsg(e) } }); }
    if (!watching) { watching = true; watch(); }
  };
}

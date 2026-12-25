// Who this file is, told to the window, which sends it to the bridge as the `hello` (relay.ts). The window asks on every
// socket open. A file renamed while the socket stays open would keep its old name on the bridge, so from the first ask on
// the name is compared once a second, and a new one is announced the same way. Figma has no event for a rename that this
// plugin could listen to: `documentchange` needs every page loaded first (see change-feed.ts).
import { errMsg } from "./util";
import { handleBridge } from "./bridge";
import type { IdentityMsg } from "./messages";

const NAME_CHECK_MS = 1000;

const nameNow = (): string | null => { try { return figma.root.name; } catch { return null; } };

/** The answer to the window's get-identity: posts the identity, and again whenever the file's name changes. */
export function createAnnouncer(post: (m: IdentityMsg) => void): () => Promise<void> {
  let told: string | null = null; // the name last posted
  let watching = false;

  // Reuses the `whoami` handler, so the announcement and the --whoami probe can never report different identities.
  async function announce(): Promise<void> {
    const name = nameNow();
    const identity = await handleBridge("whoami", {});
    // The name read before the wait: a rename during it is then seen by the next check, at worst announced twice.
    told = name;
    post({ type: "identity", identity });
  }

  function watch(): void {
    setTimeout(() => {
      const name = nameNow();
      const renamed = name !== null && name !== told;
      // A read that fails posts nothing (the bridge keeps what it has) and is tried again at the next check.
      (renamed ? announce() : Promise.resolve())
        .catch((e: unknown) => { console.error("[export] could not announce the file's new name:", e); })
        .then(watch, watch);
    }, NAME_CHECK_MS);
  }

  return async () => {
    try { await announce(); } catch (e) { post({ type: "identity", identity: { error: errMsg(e) } }); }
    if (!watching) { watching = true; watch(); }
  };
}

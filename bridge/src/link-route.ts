// link-route.ts — a node id taken from a pasted Figma link is only right in the file the link points at.
//
// Ids repeat across files ("1:2" is in nearly every one), so an id read from whichever file happens to be connected can
// name another layer, and nothing in the answer says so. A route made here sends to the linked file when it is connected,
// and refuses when the answer would come from a different one. Both front-ends use it for every id a person can paste as
// a link: the CLI's --node / --children / --screenshot, and the MCP tools that take one.
//
// A branch is a file of its own, with its own key, so a branch link is never answered by its main file.
// A connected file whose key is unknown (an older plugin, or a plugin without the private API) is read as before: there is
// nothing to compare. A bare id carries no file, and gets the route unchanged.
import type { ClientRow } from "./server-core.ts";
import type { Route } from "./route.ts";
import { linkFileKey } from "./node-id.ts";
import { matchTarget } from "./presence.ts";
import { runPlugin } from "./hints.ts";

const named = (c: ClientRow): string => `${JSON.stringify(c.file || "(unidentified)")} (fileKey ${c.fileKey ?? "unknown"})`;

function wrongFile(key: string, rows: readonly ClientRow[]): Error {
  return new Error(`that link is to the Figma file (or branch) ${key}, but this would read ${rows.map(named).join(", ")}, where the same id can be another layer. ` +
    `For the linked file: ${runPlugin}. To read that id from a file you name instead (a copy, or the main file of a branch), pass the bare id with \`--client\` (MCP: \`client\`).`);
}

/** `route`, with every request bound to the file `link` points at; `route` itself when `link` names no file. */
export function routeForLink(route: Route, link: string | null | undefined): Route {
  const key = linkFileKey(link);
  if (key === null) return route;
  const other = (c: ClientRow): boolean => !!c.fileKey && c.fileKey !== key;
  return {
    ...route,
    // A one-shot route waits here and never again, so it waits for the linked file rather than for the first to land.
    connect: (target, o) => route.connect(target || key, o),
    async request(cmd, args, o = {}) {
      // Asked for by its key, the route waits for the linked file as for any named one (its window may be a redial behind).
      const byKey = async () => {
        let sent;
        try {
          sent = await route.request(cmd, args, { ...o, target: key });
        } catch (e) {
          if (o.signal?.aborted) throw e;
          const now = await route.listClients();
          if (now.length && now.every(other)) throw wrongFile(key, now);
          throw e;
        }
        // A target also matches part of a file NAME, and a name can hold a key.
        if (sent.client && other(sent.client)) throw wrongFile(key, [sent.client]);
        return sent;
      };
      const rows = await route.listClients();
      if (o.target) {
        const [only, ...more] = matchTarget(rows, o.target);
        if (only && !more.length && other(only)) throw wrongFile(key, [only]);
      } else if (rows.some((c) => c.fileKey === key) || (rows.length && rows.every(other))) {
        return byKey();
      }
      let sent;
      try {
        sent = await route.request(cmd, args, o);
      } catch (e) {
        // Several files may have connected after the look above, so that "say which one" is asked: the link says it.
        if (o.target || o.signal?.aborted || !(await route.listClients()).some((c) => c.fileKey === key)) throw e;
        return byKey();
      }
      if (!sent.client || !other(sent.client)) return sent;
      // Another file connected after the look above and answered. Nothing has been written: ask for the linked one.
      if (o.target) throw wrongFile(key, [sent.client]);
      return byKey();
    },
  };
}

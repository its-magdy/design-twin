// link-route.ts — a node id taken from a pasted Figma link is only right in the file the link points at.
//
// Ids repeat across files ("1:2" is in nearly every one), so an id read from whichever file happens to be connected can
// name another layer, and nothing in the answer says so. A route made here sends to the linked file when it is connected,
// and refuses when the answer would come from a different one. Both front-ends use it for every id a person can paste as
// a link: the CLI's --node / --children / --screenshot, and the MCP tools that take one.
//
// A connected file whose key is unknown (an older plugin, or a plugin without the private API) is read as before: there is
// nothing to compare. A bare id carries no file, and gets the route unchanged.
import type { ClientRow } from "./server-core.ts";
import type { Route } from "./route.ts";
import { linkFileKeys } from "./node-id.ts";
import { matchTarget } from "./presence.ts";
import { runPlugin } from "./hints.ts";

const named = (c: ClientRow): string => `${JSON.stringify(c.file || "(unidentified)")} (fileKey ${c.fileKey ?? "unknown"})`;

function wrongFile(keys: readonly string[], rows: readonly ClientRow[]): Error {
  return new Error(`that link is to the Figma file ${keys.join(" / ")}, but ${rows.map(named).join(", ")} ${rows.length === 1 ? "is" : "are"} what this would read, and the same id there is another layer. ` +
    `For the linked file: ${runPlugin}. To read that id from a file you name instead (a copy of the linked one), pass the bare id with its --client / \`client\`.`);
}

/** `route`, with every request bound to the file `link` points at; `route` itself when `link` names no file. */
export function routeForLink(route: Route, link: string | null | undefined): Route {
  const keys = linkFileKeys(link);
  if (!keys.length) return route;
  const other = (c: ClientRow): boolean => !!c.fileKey && !keys.includes(c.fileKey);
  return {
    ...route,
    async request(cmd, args, o = {}) {
      const rows = await route.listClients();
      let target = o.target;
      let waiting = false;
      if (target) {
        const [only, ...more] = matchTarget(rows, target);
        if (only && !more.length && other(only)) throw wrongFile(keys, [only]);
      } else {
        const hit = keys.map((k) => rows.find((c) => c.fileKey === k)).find((c) => c !== undefined);
        if (hit) target = hit.fileKey;
        else if (rows.length && rows.every(other)) {
          // The linked file's window may be a redial behind the others: named, the route waits for it as for any file.
          target = keys[0];
          waiting = true;
        }
      }
      let sent;
      try {
        sent = await route.request(cmd, args, { ...o, target });
      } catch (e) {
        if (!waiting || o.signal?.aborted) throw e;
        const now = await route.listClients();
        if (now.length && now.every(other)) throw wrongFile(keys, now);
        throw e;
      }
      // Whoever answered decides: a file that connected after the look above is caught here, before anything is written.
      if (sent.client && other(sent.client)) throw wrongFile(keys, [sent.client]);
      return sent;
    },
  };
}

// link-route.ts — a node id taken from a pasted Figma link is only right in the file the link points at.
//
// Ids repeat across files ("1:2" is in nearly every one), so an id read from whichever file happens to be connected can
// name another layer, and nothing in the answer says so. A route made here sends to the linked file when it is connected,
// and refuses when the answer would come from a different one. Both front-ends use it for every id a person can paste as
// a link: the CLI's --node / --children / --screenshot, and the MCP tools that take one.
//
// How a connected file is told apart, in order:
//   - by its key, when the plugin reports one. An ordinary import of the plugin does not (Figma gives figma.fileKey to
//     private plugins only), so this is the rare case;
//   - else by its name, which a copied link carries too (`/design/<key>/<File-Name>?…`). A renamed file no longer matches
//     its old links: the refusal says to pass the bare id, and a file named with --client / `client` is taken at its word;
//   - else (no name in the link, or a branch link: whose name it carries is not documented) it is read as before.
// A bare id carries no file, and gets the route unchanged.
import type { ClientRow } from "./server-core.ts";
import type { Listing, Route, Sent } from "./route.ts";
import { linkFile } from "./node-id.ts";
import { matchTarget } from "./presence.ts";
import { runPlugin } from "./hints.ts";

const words = (s: string, apart: RegExp): string => s.normalize("NFKC").toLowerCase().split(apart).filter((w) => w !== "").join("-");
const letters = (s: string): string => words(s, /[^\p{L}\p{N}]+/u);
const ascii = (s: string): string => words(s, /[^a-z0-9]+/);

/** Whether a link's file name is this file's. The link spells what is not a letter or digit as "-", so the words are
 *  compared, in order; a link that kept only the Latin letters still counts. */
export function sameFileName(inLink: string, file: string): boolean {
  const a = letters(inLink);
  return a === letters(file) || (a !== "" && a === ascii(file));
}

/** `route`, with every request bound to the file `link` points at; `route` itself when `link` names no file. */
export function routeForLink(route: Route, link: string | null | undefined): Route {
  const file = linkFile(link);
  if (file === null) return route;
  const { key } = file;
  // A name of which the link kept no letter ("----") says nothing.
  const name = file.name !== null && letters(file.name) !== "" ? file.name : null;
  const otherKey = (c: ClientRow): boolean => !!c.fileKey && c.fileKey !== key;
  // Who answered is told by the name the request was sent to: a rename while it ran is not another file.
  const nameOf = (c: ClientRow): string | null => c.routedAs ?? c.file;
  const otherName = (c: ClientRow): boolean => { const f = nameOf(c); return !c.fileKey && !!f && name !== null && !sameFileName(name, f); };
  const other = (c: ClientRow): boolean => otherKey(c) || otherName(c);
  const sameName = (c: ClientRow): boolean => !c.fileKey && !!c.file && name !== null && sameFileName(name, c.file);

  const wrongFile = (rows: readonly ClientRow[]): Error => {
    const said = (c: ClientRow): string => JSON.stringify(c.file || "(unidentified)") + (c.fileKey ? ` (fileKey ${c.fileKey})` : "");
    return new Error(`that link is to the Figma file ${name === null ? "" : `"${name}" `}(${key}), but this would read ${rows.map(said).join(", ")}, where the same id can be another layer. ` +
      `For the linked file: ${runPlugin}. If the linked file was only renamed, or to read that id from this one anyway (a copy, or the main file of a branch), pass the bare id instead of the link.`);
  };
  /** The connected file the link means, as a target: by key, else the only one with its name. */
  const pick = (rows: readonly ClientRow[]): string | null => {
    if (rows.some((c) => c.fileKey === key)) return key;
    const [only, ...more] = rows.filter(sameName);
    return only && !more.length ? only.connId : null;
  };
  /** The same, for a request. While a file may be open that the listing cannot show, a name is not enough to choose one:
   *  the route gets the name, and decides (all-bridges.ts). */
  const choose = ({ clients, sure }: Listing): string | null => {
    const t = pick(clients);
    return t === null || t === key || sure ? t : clients.find((c) => c.connId === t)?.file ?? t;
  };

  return {
    ...route,
    async request(cmd, args, o = {}) {
      const to = async (target: string, retry = true): Promise<Sent<typeof cmd>> => {
        let sent;
        try {
          sent = await route.request(cmd, args, { ...o, target });
        } catch (e) {
          if (o.signal?.aborted) throw e;
          const listed = await route.listing(), now = listed.clients;
          if (now.length && now.every(other)) throw wrongFile(now);
          // Its window redialled in between: the same file, on a new connection.
          const again = retry ? choose(listed) : null;
          if (again !== null && again !== target) return to(again, false);
          throw e;
        }
        // A target also matches part of a file NAME, and a name can hold a key.
        if (sent.client && other(sent.client)) throw wrongFile([sent.client]);
        return sent;
      };
      const listed = await route.listing(), rows = listed.clients;
      if (o.target) {
        // Named by the caller: only a key that says otherwise outweighs that.
        const [only, ...more] = matchTarget(rows, o.target);
        if (only && !more.length && otherKey(only)) throw wrongFile([only]);
        const sent = await route.request(cmd, args, o);
        if (sent.client && otherKey(sent.client)) throw wrongFile([sent.client]);
        return sent;
      }
      const hit = choose(listed);
      if (hit !== null) return to(hit);
      if (listed.sure && rows.length && rows.every(other)) {
        // Asked for by key, the route waits for a window that is a redial behind. Without keys there is nothing to wait on.
        if (rows.every((c) => !c.fileKey)) {
          const [only, ...more] = rows;
          // The connection's name can be behind a rename (by a second, or for good with an older plugin): ask the plugin
          // what it is called now.
          const now = only && !more.length ? (await route.request("whoami", {}, { target: only.connId, signal: o.signal })).reply.file : null;
          if (!only || !now || name === null || !sameFileName(name, now)) throw wrongFile(rows);
          return route.request(cmd, args, { ...o, target: only.connId });
        }
        return to(key);
      }
      let sent;
      try {
        sent = await route.request(cmd, args, o);
      } catch (e) {
        // Several files may have connected after the look above, so that "say which one" is asked: the link says it.
        const late = o.signal?.aborted ? null : choose(await route.listing());
        if (late === null) throw e;
        return to(late);
      }
      if (!sent.client || !other(sent.client)) return sent;
      // Another file connected after the look and answered. Nothing has been written: ask for the linked one if it is there.
      const late = choose(await route.listing());
      if (late === null) throw wrongFile([sent.client]);
      return to(late);
    },
  };
}

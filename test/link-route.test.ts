// A pasted link's file (bridge/src/link-route.ts, node-id.ts linkFileKey): its id is read from the file it points at,
// or not at all — while a bare id, and a connected file whose key is unknown, are read as they always were.
//   bun test/link-route.test.ts
// No bridge, no port: the route underneath is a fake that records what it was sent.
import { check, report } from "./assert.ts";
import { clientRow } from "./fixtures.ts";
import { linkFileKey } from "../bridge/src/node-id.ts";
import { routeForLink } from "../bridge/src/link-route.ts";
import { matchTarget } from "../bridge/src/presence.ts";
import type { Route, RouteRequest } from "../bridge/src/route.ts";
import type { ClientRow } from "../bridge/src/server-core.ts";

const LINK = "https://www.figma.com/design/AAA111/App?node-id=1-2&t=x";
const app = clientRow({ connId: "c1", file: "App", fileKey: "AAA111" });
const kit = clientRow({ connId: "c2", file: "Kit", fileKey: "BBB222" });
const old = clientRow({ connId: "c3", file: "Old", fileKey: null });

console.log("\nlinkFileKey — the file a link points at:");
{
  const is = (input: unknown, want: string): boolean => (linkFileKey(input) ?? "") === want;
  check("design, file, proto and board links name their file", is(LINK, "AAA111") && is("figma.com/file/AAA111/x", "AAA111") && is("https://www.figma.com/proto/AAA111/x?node-id=1-2", "AAA111") && is("https://www.figma.com/board/AAA111", "AAA111"));
  check("a branch link names the branch, not its main file", is("https://www.figma.com/design/AAA111/branch/CCC333/App?node-id=1-2", "CCC333"));
  check("a bare id, a node-id fragment, a community page and nothing name none", ["1:2", "1-2", "?node-id=1-2", "https://www.figma.com/community/file/123", "", null, undefined].every((x) => is(x, "")));
}

/** A route over `rows` that answers as server-core would: the target's client, or the refusal. `later` connects when a request is sent. */
function fake(rows: ClientRow[], ...later: ClientRow[][]) {
  const connects: Array<string | null | undefined> = [];
  const targets: Array<string | null | undefined> = [];
  const base: Route = {
    connect: async (target) => { connects.push(target); return { waitedMs: 0 }; },
    listClients: async () => [...rows],
    connectionInfo: async () => { throw new Error("not used"); },
    request: (async (_cmd: string, _args: unknown, o: RouteRequest = {}) => {
      targets.push(o.target);
      rows.push(...(later.shift() ?? []));
      const hit = matchTarget(rows, o.target);
      if (hit.length !== 1) throw new Error(hit.length ? "say which one" : "no connected Figma file matches");
      return { reply: { ok: true }, client: hit[0] ?? null };
    }) as Route["request"],
  };
  return { base, targets, connects };
}
async function ask(f: ReturnType<typeof fake>, link: string | null, target?: string): Promise<string> {
  try { return (await routeForLink(f.base, link).request("ping", {}, { target })).client?.file ?? "?"; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

console.log("\nrouteForLink — the linked file, or a refusal:");
{
  check("two files connected, no client named: the linked one is read", await ask(fake([kit, app]), LINK) === "App");
  const wrong = fake([kit]);
  const said = await ask(wrong, LINK);
  check("only another file connected: refused, naming the link's file and the connected one", said.includes("AAA111") && said.includes('"Kit" (fileKey BBB222)'));
  const byName = fake([kit, app]);
  const refused = await ask(byName, LINK, "Kit");
  check("client names a different file than the link: refused before anything is sent", refused.includes('"Kit"') && byName.targets.length === 0);
  check("the linked file connects a moment after the other: it is waited for and read", await ask(fake([kit], [app]), LINK) === "App");
  check("another file connects only after the look: its answer is refused, not returned", (await ask(fake([], [kit]), LINK)).includes("AAA111"));
  const branch = "https://www.figma.com/design/AAA111/branch/CCC333/App?node-id=1-2";
  check("a branch link is read from the branch, and never from its main file", await ask(fake([app, clientRow({ connId: "c4", file: "Branch", fileKey: "CCC333" })]), branch) === "Branch" && (await ask(fake([app]), branch)).includes("CCC333"));
  const late = fake([], [kit], [app]);
  check("another file lands first and answers, the linked one a moment later: the linked one is read", await ask(late, LINK) === "App" && late.targets.join() === ",AAA111");
  check("a main file whose NAME holds the branch's key does not answer for it", (await ask(fake([clientRow({ connId: "c5", file: "App CCC333", fileKey: "AAA111" })]), branch)).includes("fileKey AAA111"));
  check("both files connect after the look: the link says which, so nobody is asked", await ask(fake([], [kit, app]), LINK) === "App" && await ask(fake([], [kit, old]), LINK) === "say which one");
  const waits = fake([app]);
  await routeForLink(waits.base, LINK).connect(null);
  await routeForLink(waits.base, LINK).connect("Kit");
  check("a one-shot route's only wait is for the linked file, or the one --client names", waits.connects.join() === "AAA111,Kit");
}

console.log("\nrouteForLink — what reads as before:");
{
  const f = fake([kit]);
  check("a bare id gets the very same route", routeForLink(f.base, "1:2") === f.base && routeForLink(f.base, null) === f.base);
  check("a file that does not report its key is read as before", await ask(fake([old]), LINK) === "Old" && await ask(fake([old, kit]), LINK, "Old") === "Old");
  check("client naming the linked file works by name and by connId", await ask(fake([kit, app]), LINK, "App") === "App" && await ask(fake([kit, app]), LINK, "c1") === "App");
  check("several files, none known to be the linked one: the bridge's own question stands", await ask(fake([old, kit]), LINK) === "say which one");
}
report();

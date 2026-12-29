// A pasted link's file (bridge/src/link-route.ts, node-id.ts linkFile): its id is read from the file it points at,
// or not at all, told apart by key when the plugin reports one and by the name in the link when it does not (an ordinary
// import) — while a bare id, and a link with nothing to compare, are read as they always were.
//   bun test/link-route.test.ts
// No bridge, no port: the route underneath is a fake that records what it was sent.
import { check, report } from "./assert.ts";
import { clientRow } from "./fixtures.ts";
import { linkFile } from "../bridge/src/node-id.ts";
import { routeForLink, sameFileName } from "../bridge/src/link-route.ts";
import { matchTarget } from "../bridge/src/presence.ts";
import type { Route, RouteRequest } from "../bridge/src/route.ts";
import type { ClientRow } from "../bridge/src/server-core.ts";

const LINK = "https://www.figma.com/design/AAA111/App?node-id=1-2&t=x";
const app = clientRow({ connId: "c1", file: "App", fileKey: "AAA111" });
const kit = clientRow({ connId: "c2", file: "Kit", fileKey: "BBB222" });
const NAMELESS = "https://www.figma.com/design/AAA111?node-id=1-2";
const old = clientRow({ connId: "c3", file: "Old", fileKey: null });
const plainApp = clientRow({ connId: "c6", file: "App", fileKey: null });

console.log("\nlinkFile — the file a link points at:");
{
  const is = (input: unknown, want: string): boolean => (linkFile(input)?.key ?? "") === want;
  check("design, file, proto and board links name their file", is(LINK, "AAA111") && is("figma.com/file/AAA111/x", "AAA111") && is("https://www.figma.com/proto/AAA111/x?node-id=1-2", "AAA111") && is("https://www.figma.com/board/AAA111", "AAA111"));
  check("a branch link names the branch, not its main file", is("https://www.figma.com/design/AAA111/branch/CCC333/App?node-id=1-2", "CCC333"));
  check("a bare id, a node-id fragment, a community page and nothing name none", ["1:2", "1-2", "?node-id=1-2", "https://www.figma.com/community/file/123", "", null, undefined].every((x) => is(x, "")));
}

/** A route over `rows` that answers as server-core would: the target's client, or the refusal. `later` connects when a request is sent. */
function fake(rows: ClientRow[], ...later: ClientRow[][]) {
  const connects: Array<string | null | undefined> = [], asked: string[] = [];
  const targets: Array<string | null | undefined> = [];
  /** `now`: what whoami says the file is called; `redial`: the connection that replaces every other when a request is sent. */
  const world: { now?: string; redial?: ClientRow; sure?: boolean } = {};
  const base: Route = {
    connect: async (target) => { connects.push(target); return { waitedMs: 0 }; },
    listClients: async () => [...rows],
    listing: async () => ({ clients: [...rows], notes: [], sure: world.sure ?? true }),
    connectionInfo: async () => { throw new Error("not used"); },
    request: (async (cmd: string, _args: unknown, o: RouteRequest = {}) => {
      targets.push(o.target);
      asked.push(cmd);
      rows.push(...(later.shift() ?? []));
      if (world.redial) { rows.splice(0, rows.length, world.redial); delete world.redial; }
      const hit = matchTarget(rows, o.target);
      if (hit.length !== 1) throw new Error(hit.length ? "say which one" : "no connected Figma file matches");
      return { reply: { ok: true, file: cmd === "whoami" ? world.now ?? hit[0]?.file : undefined }, client: hit[0] ?? null };
    }) as Route["request"],
  };
  return Object.assign(world, { base, targets, connects, asked });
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
  const late = fake([], [kit, app]);
  check("both land after the look: the linked one is read", await ask(late, LINK) === "App" && late.targets.join() === ",AAA111");
  check("a main file whose NAME holds the branch's key does not answer for it", (await ask(fake([clientRow({ connId: "c5", file: "App CCC333", fileKey: "AAA111" })]), branch)).includes("fileKey AAA111"));
  check("both files connect after the look: the link says which, so nobody is asked", await ask(fake([], [kit, app]), LINK) === "App" && await ask(fake([], [kit, plainApp]), LINK) === "App" && await ask(fake([], [kit, old]), LINK) === "say which one");
  const waits = fake([app]);
  await routeForLink(waits.base, LINK).connect(null);
  check("connecting waits no longer for a link than for a bare id (a file with no key never answers to one)", waits.connects.join() === "");
}

console.log("\nrouteForLink — no file reports its key (an ordinary import of the plugin): the name in the link decides:");
{
  check("the file of that name is read", await ask(fake([plainApp]), LINK) === "App");
  check("of several, the one of that name is picked without --client", await ask(fake([old, plainApp]), LINK) === "App");
  const wrong = fake([old]);
  const said = await ask(wrong, LINK);
  check("only another file is connected: refused with nothing read, naming both and the bare id", said.includes('"App" (AAA111)') && said.includes('"Old"') && /pass the bare id/.test(said) && wrong.asked.join() === "whoami");
  check("…also when it connects only after the look", (await ask(fake([], [old]), LINK)).includes('"Old"'));
  check("a renamed file: --client says it is the one", await ask(fake([old]), LINK, "Old") === "Old");
  check("a name the link kept no letter of decides nothing", await ask(fake([old]), "https://www.figma.com/design/AAA111/----?node-id=1-2") === "Old");
  const renamed = fake([old]);
  renamed.now = "App";
  check("the file was renamed after it connected: its new link is read", await ask(renamed, LINK) === "Old" && renamed.targets.join() === "c3,c3");
  const moved = fake([plainApp]);
  moved.redial = clientRow({ connId: "c9", file: "App", fileKey: null });
  check("its window redials between the look and the request: read on the new connection", await ask(moved, LINK) === "App" && moved.targets.join() === "c6,c9");
  const unsure = fake([plainApp, kit]);
  unsure.sure = false;
  await ask(unsure, LINK);
  check("a file may be missing from the listing: the route is asked for the name, so that it can refuse, not for an id", unsure.targets.join() === "App");
  check("two files of that name: asked which", await ask(fake([plainApp, clientRow({ connId: "c7", file: "App", fileKey: null })]), LINK) === "say which one");
  const same: Array<[string, string]> = [["My-App--v2-", "My App (v2)"], ["my-app", "My App"], ["Caf%C3%A9-Menu", "Café Menu"], ["Menu", "Menu ✨"], ["App-", "App تطبيق"], ["Bob-s-file", "Bob's file"]];
  check("the link's spelling of a name is that name", same.every(([slug, file]) => sameFileName(linkFile(`https://www.figma.com/design/AAA111/${slug}?node-id=1-2`)?.name ?? "", file)));
  check("a copy, a prefix and another name are not", ![["App", "App (Copy)"], ["App", "Application"], ["A-B", "AB"], ["Quarterly-Design-Review", "Quarterly Design Review Archive"], ["Kit", "App"], ["---", "App"]].some(([a, b]) => sameFileName(a ?? "", b ?? "")));
}

console.log("\nrouteForLink — what reads as before:");
{
  const f = fake([kit]);
  check("a bare id gets the very same route", routeForLink(f.base, "1:2") === f.base && routeForLink(f.base, null) === f.base);
  check("no key, and a link with no name or a branch link: read as before", await ask(fake([old]), NAMELESS) === "Old" && await ask(fake([old]), "https://www.figma.com/design/AAA111/branch/CCC333/App?node-id=1-2") === "Old");
  check("client naming the linked file works by name and by connId", await ask(fake([kit, app]), LINK, "App") === "App" && await ask(fake([kit, app]), LINK, "c1") === "App");
  check("several files, none known to be the linked one: the bridge's own question stands", await ask(fake([old, kit]), NAMELESS) === "say which one");
}
report();

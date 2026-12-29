// A file renamed while its plugin is connected (#366): the plugin says its new name on the socket it already has
// (figma-plugin/src/announce.ts), so listings, `--client` and pasted links go by the name the file has now.
// Another page opened in it (#383) is said the same way, so the listing shows the page that is open now.
//   bun test/renamed-file.test.ts
// The plugin side is the real main-thread bundle on a fake clock; the bridge side is a real one on an ephemeral port,
// which hears each announcement through the plugin's real relay (test/fake-plugin.ts).
import { setTimeout as sleep } from "node:timers/promises";
import { check, report } from "./assert.ts";
import { settingsAt } from "./bridge-settings.ts";
import { fakeClock } from "./fake-clock.ts";
import { must } from "./fixtures.ts";
import { clockTimers, fakeWorld } from "./fake-figma.ts";
import { fakePlugin } from "./fake-plugin.ts";
import { helloFrame } from "../figma-plugin/src/relay.ts";

const TOKEN = "renamed-file-test-token";
process.env.FIGMA_BRIDGE_TOKEN = TOKEN;
const { createBridge } = await import("../bridge/src/server-core.ts");
const { createRoute, ownUpstream } = await import("../bridge/src/route.ts");
const { routeForLink } = await import("../bridge/src/link-route.ts");

/** The plugin's main thread in a file called `name`; `said` is every identity it posted to its window. */
function mainThread(name: string) {
  const clock = fakeClock();
  const w = fakeWorld({}, { timers: clockTimers(clock) });
  w.figma.root.name = name;
  const said: unknown[] = [];
  const read = (): void => { for (const m of w.posted.splice(0)) if (m.type === "identity" && "identity" in m) said.push(m.identity); };
  return {
    figma: w.figma, clock, said,
    /** the designer opens the page called `page` */
    turnTo(page: string) { w.events.setCurrentPage({ id: `page:${page}`, type: "PAGE", name: page, children: [] }); },
    /** the window's get-identity, as on every socket open */
    async ask() { await w.send({ type: "get-identity" }); read(); },
    /** `ms` pass; whatever that starts is finished */
    async pass(ms: number) { clock.advance(ms); await sleep(0); await sleep(0); read(); },
  };
}
const names = (said: readonly unknown[]): string => said.map((i) => String(helloFrame(i).file)).join();

console.log("the plugin's main thread:");
{
  const m = mainThread("App");
  check("before the window has asked who this is, nothing is watched", m.clock.armed() === 0);
  await m.ask();
  for (let i = 0; i < 5; i++) await m.pass(1000);
  check("a file that keeps its name is announced once", names(m.said) === "App");
  m.figma.root.name = "Brochure";
  await m.pass(1000);
  check("renamed: the new name is announced within a second, with the same instance id", names(m.said) === "App,Brochure" &&
    helloFrame(m.said[0]).instanceId !== null && helloFrame(m.said[0]).instanceId === helloFrame(m.said[1]).instanceId);
  for (let i = 0; i < 5; i++) await m.pass(1000);
  check("…once", names(m.said) === "App,Brochure");
  m.figma.root.name = "App";
  await m.pass(1000);
  check("renamed back: announced again", names(m.said) === "App,Brochure,App");
  await m.ask();
  await m.ask();
  check("a reconnect still gets its own answer, and starts no second watch", names(m.said) === "App,Brochure,App,App,App" && m.clock.armed() === 1);
  m.figma.root.name = "Offline name";
  await m.ask();
  await m.pass(1000);
  check("a name a reconnect has already told is not told twice", names(m.said) === "App,Brochure,App,App,App,Offline name");
}
{
  const m = mainThread("App");
  await m.ask();
  const root = m.figma.root;
  Object.defineProperty(m.figma, "root", { configurable: true, get() { throw new Error("not readable now"); } });
  await m.pass(1000);
  const quiet = names(m.said);
  Object.defineProperty(m.figma, "root", { configurable: true, writable: true, value: root });
  root.name = "Brochure";
  await m.pass(1000);
  check("a name that cannot be read for a moment announces nothing, and the watch goes on", quiet === "App" && names(m.said) === "App,Brochure");
}

{
  const pages = (said: readonly unknown[]): string => said.map((i) => `${helloFrame(i).file}/${helloFrame(i).page}`).join();
  const m = mainThread("App");
  m.turnTo("Home");
  await m.ask();
  for (let i = 0; i < 5; i++) await m.pass(1000);
  check("a page that stays open is announced once", pages(m.said) === "App/Home");
  m.turnTo("Tokens");
  await m.pass(1000);
  for (let i = 0; i < 5; i++) await m.pass(1000);
  check("another page opened: announced within a second, once", pages(m.said) === "App/Home,App/Tokens");
  for (const p of ["Home", "Drafts", "Icons"]) m.turnTo(p);
  await m.pass(1000);
  check("pages passed through quickly: only the one that is open is announced", pages(m.said) === "App/Home,App/Tokens,App/Icons");
  m.turnTo("Home");
  m.turnTo("Icons");
  await m.pass(1000);
  check("away and back between two checks: nothing to announce", m.said.length === 3);
  m.figma.currentPage.name = "Glyphs";
  await m.pass(1000);
  check("the open page renamed: announced", pages(m.said.slice(3)) === "App/Glyphs");
  m.figma.root.name = "Brochure";
  m.turnTo("Home");
  await m.pass(1000);
  await m.pass(1000);
  check("file renamed and page changed together: one announcement with both", pages(m.said.slice(4)) === "Brochure/Home");
  m.turnTo("Tokens");
  await m.ask();
  await m.pass(1000);
  check("a page a reconnect has already told is not told twice", pages(m.said.slice(5)) === "Brochure/Tokens" && m.clock.armed() === 1);
}

console.log("\nthe bridge, with two files open:");
{
  const bridge = createBridge(settingsAt(0), { firstConnId: 1, settleMs: 0, heartbeatMs: 0 });
  const port = must(bridge.boundPort(), "bound port");
  let held: Promise<void> = Promise.resolve(); // what a ping waits for before it is answered
  const open = async (name: string) => {
    const m = mainThread(name);
    await m.ask();
    const p = fakePlugin(port, { token: TOKEN, hello: helloFrame(m.said[0]), on: { ping: async () => { await held; return { pong: true, page: "Home", file: m.figma.root.name }; } } });
    await p.opened;
    return {
      p,
      rename: (to: string) => after(() => { m.figma.root.name = to; }),
      turnTo: (page: string) => after(() => { m.turnTo(page); }),
    };
    /** `change` happens in Figma, a second goes by, and the bridge has read whatever the plugin said about it */
    async function after(change: () => void): Promise<void> {
      change();
      const from = m.said.length;
      await m.pass(1000);
      for (const i of m.said.slice(from)) p.hello(helloFrame(i));
      const read = new Promise<void>((r) => p.ws.once("pong", () => r()));
      p.ws.ping();
      await read;
    }
  };
  const first = await open("App");
  const second = await open("Kit");
  const route = createRoute(async () => ownUpstream(bridge), { connectWaitMs: 0, oneShot: false });
  const read = async (o: { target?: string; link?: string }): Promise<string> => {
    try {
      const sent = await routeForLink(route, o.link ? `https://www.figma.com/design/AAA111/${o.link}?node-id=1-2` : null).request("ping", {}, { target: o.target, timeoutMs: 5000 });
      return `${sent.client?.connId} ${sent.reply.file}${sent.client?.file === sent.reply.file ? "" : ` (client says ${sent.client?.file})`}`;
    } catch (e) { return e instanceof Error ? e.message : String(e); }
  };
  const listed = (): string => bridge.listClients().map((c) => `${c.connId} ${c.file}`).join();

  check("not renamed: listed, named and linked to by the names they have", listed() === "c1 App,c2 Kit" && await read({ target: "App" }) === "c1 App" && await read({ link: "App" }) === "c1 App");
  check("…and a link to a file that is not open is refused", /that link is to the Figma file "Elsewhere"/.test(await read({ link: "Elsewhere" })));

  await first.rename("Brochure");
  check("renamed: the listing has the new name, on the same connection", listed() === "c1 Brochure,c2 Kit");
  check("…`--client` takes the new name", await read({ target: "Brochure" }) === "c1 Brochure");
  check("…and no longer the old one: the refusal lists the names the files have now", /no connected Figma file matches 'App'/.test(await read({ target: "App" })) && /"Brochure"/.test(await read({ target: "App" })));
  check("…a link with the new name is read from it", await read({ link: "Brochure" }) === "c1 Brochure");
  check("…a link to a different file is still refused, naming what is open", /"Elsewhere".*"Brochure", "Kit"/.test(await read({ link: "Elsewhere" })));
  check("…the other file is as it was", await read({ target: "Kit" }) === "c2 Kit" && await read({ link: "Kit" }) === "c2 Kit");

  await second.rename("App");
  check("another file takes the old name: that name and its link mean this one now, not the file that had it", await read({ target: "App" }) === "c2 App" && await read({ link: "App" }) === "c2 App");

  const asked = first.p.commands("ping").length;
  let answer = (): void => {};
  held = new Promise<void>((r) => { answer = r; });
  const slow = read({ link: "Brochure" });
  for (let i = 0; i < 400 && first.p.commands("ping").length < asked + 1; i++) await sleep(5);
  await first.rename("Leaflet");
  answer();
  check("renamed while a linked read runs: the answer is still the linked file's, under its new name", await slow === "c1 Leaflet");
  check("…and the listing has the new name", listed() === "c1 Leaflet,c2 App");

  await first.turnTo("Home");
  await second.turnTo("Tokens");
  const paged = (): string => bridge.listClients().map((c) => `${c.connId} ${c.file} ${c.page}`).join();
  check("each file is listed with the page open in it", paged() === "c1 Leaflet Home,c2 App Tokens");
  const before = first.p.commands("ping").length;
  held = new Promise<void>((r) => { answer = r; });
  const during = read({ target: "Leaflet" });
  for (let i = 0; i < 400 && first.p.commands("ping").length < before + 1; i++) await sleep(5);
  await first.turnTo("Drafts");
  await first.turnTo("Icons");
  check("pages switched while a read runs: the listing follows, on the same connection", paged() === "c1 Leaflet Icons,c2 App Tokens");
  answer();
  check("…and the read is answered as if nothing happened, sent once", await during === "c1 Leaflet" && first.p.commands("ping").length === before + 1);

  first.p.close();
  second.p.close();
  bridge.close();
}

report();

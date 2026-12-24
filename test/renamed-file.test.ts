// A file renamed while its plugin is connected (#366): the plugin says its new name on the socket it already has
// (figma-plugin/src/announce.ts), so listings, `--client` and pasted links go by the name the file has now.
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

console.log("\nthe bridge, with two files open:");
{
  const bridge = createBridge(settingsAt(0), { settleMs: 0, heartbeatMs: 0 });
  const port = must(bridge.boundPort(), "bound port");
  let held: Promise<void> = Promise.resolve(); // what a ping waits for before it is answered
  const open = async (name: string) => {
    const m = mainThread(name);
    await m.ask();
    const p = fakePlugin(port, { token: TOKEN, hello: helloFrame(m.said[0]), on: { ping: async () => { await held; return { pong: true, page: "Home", file: m.figma.root.name }; } } });
    await p.opened;
    return {
      p,
      /** renamed in Figma, a second goes by, and the bridge has read whatever the plugin said about it */
      async rename(to: string) {
        m.figma.root.name = to;
        const from = m.said.length;
        await m.pass(1000);
        for (const i of m.said.slice(from)) p.hello(helloFrame(i));
        const read = new Promise<void>((r) => p.ws.once("pong", () => r()));
        p.ws.ping();
        await read;
      },
    };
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

  first.p.close();
  second.p.close();
  bridge.close();
}

report();

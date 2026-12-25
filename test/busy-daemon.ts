// A child for daemon-busy.test.ts: a real daemon socket (daemon.ts serve) over a bridge that holds no port, whose event
// loop the suite blocks from outside, as serializing a very large reply does.
//   bun test/busy-daemon.ts <port> <tmpdir> <token>        (handshaking when <token> is not "-")
// stdin: `block <ms>` — answers "blocking" on stdout, then runs nothing at all for that long.
import * as daemon from "../bridge/src/daemon.ts";
import type { DaemonBridge } from "../bridge/src/daemon.ts";
import type { Cmd, Commands } from "../bridge/src/commands.ts";
import { writeSync } from "node:fs";

const [port = "", tmpdir = "", token = "-"] = process.argv.slice(2);
const at = daemon.daemonAddress({
  port: Number(port), token: token === "-" ? null : token, platform: process.platform, uid: process.getuid?.(), tmpdir,
  handshake: token !== "-",
});
const bridge: DaemonBridge = {
  port: Number(port), isConnected: () => false, close: () => { process.stdin.destroy(); },
  request: <C extends Cmd>(_cmd: C, _args: Commands[C]["args"] | undefined) => Promise.reject(new Error("no plugin here")),
  listClients: () => [],
};
await daemon.serve(bridge, at, { idleMs: 0 });
process.stdin.setEncoding("utf8");
process.stdin.on("data", daemon.framer((line) => {
  const ms = Number(/^block (\d+)$/.exec(line)?.[1]);
  writeSync(1, "blocking\n");
  Bun.sleepSync(ms);
}));
writeSync(1, "ready\n");

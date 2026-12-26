// port-probe.ts — what holds a bridge port, told from a plain HTTP GET: a bridge answers 426, and never sees a
// WebSocket from here (one would register as a plugin client on whoever holds the port).
import net from "node:net";
import http from "node:http";
import { errCode, errMsg } from "./errmsg.ts";

/** What answers on a held port: a WebSocket server (426 — a dtwin bridge does), a plain HTTP server, or neither. */
export interface PortHolder { holder: "websocket" | "http" | "unknown"; detail?: string }

/** probePort()'s answer: the port free, or what kind of thing holds it. */
export interface PortProbe {
  free: boolean;
  holder?: PortHolder["holder"];
  detail?: string;
}

/** Ask what holds `port`, for at most `timeoutMs` in all: http's own `timeout` starts over with every byte, so a program
 *  that keeps sending without finishing its headers would hold it for good. Binds nothing, so it is safe while another
 *  process is trying to take the port. */
export function portHolder(port: number, timeoutMs = 1500): Promise<PortHolder> {
  return new Promise<PortHolder>((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/" }, (res) => {
      res.destroy(); // the status is all that is read: a body that never ends must not keep the caller waiting
      settle(res.statusCode === 426 ? { holder: "websocket" } : { holder: "http", detail: `an HTTP server, answered ${res.statusCode}` });
    });
    const limit = setTimeout(() => {
      settle({ holder: "unknown", detail: "not an HTTP server: no HTTP answer" });
      req.destroy();
    }, timeoutMs);
    const settle = (h: PortHolder): void => { clearTimeout(limit); resolve(h); };
    req.on("error", (err) => settle({ holder: "unknown", detail: "not an HTTP server: " + errMsg(err) }));
  });
}

// Is the port free, and if not, what kind of thing holds it? Binds 127.0.0.1 as the bridge does, then lets go at once.
// (The bridge takes [::1] too; a program holding only that is the watch's bind error, which says so.)
export function probePort(port: number): Promise<PortProbe> {
  return new Promise<PortProbe>((resolve) => {
    const srv = net.createServer();
    srv.once("error", (e: NodeJS.ErrnoException) => {
      if (errCode(e) !== "EADDRINUSE") return resolve({ free: false, holder: "unknown", detail: errMsg(e) });
      void portHolder(port).then((h) => resolve({ free: false, ...h }));
    });
    srv.listen(port, "127.0.0.1", () => srv.close(() => resolve({ free: true })));
  });
}

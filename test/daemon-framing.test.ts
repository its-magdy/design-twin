// The daemon socket's newline-delimited frames (bridge/src/daemon.ts): the reassembly (framer) and the sending in
// pieces (frameWriter, on a socket the test fills and drains by hand). No port, no socket file, so this suite can run
// next to anything. The framer is fed the way a socket with setEncoding("utf8") feeds it: string chunks cut anywhere.
// The socket round trips (a real server-core bridge behind a real daemon) live in bridge.test.ts.
// Run with:  bun test/daemon-framing.test.ts
import { PassThrough } from "node:stream";
import { check, report } from "./assert.ts";
import { frameWriter, framer } from "../bridge/src/daemon.ts";

/** Every frame `framer` hands out for these chunks, in order. */
function frames(chunks: readonly string[]): string[] {
  const out: string[] = [];
  const feed = framer((l) => out.push(l));
  for (const c of chunks) feed(c);
  return out;
}
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

console.log("framer — reassembly:");
check("one frame in one chunk", same(frames(['{"a":1}\n']), ['{"a":1}']));
check("one frame cut into many chunks comes out whole, once", same(frames(['{"a"', ":", "1", "}\n"]), ['{"a":1}']));
check("several frames in one chunk come out in order", same(frames(['{"a":1}\n{"b":2}\n{"c":3}\n']), ['{"a":1}', '{"b":2}', '{"c":3}']));
check("a chunk that ends one frame and starts the next", same(frames(['{"a":', '1}\n{"b"', ':2}\n']), ['{"a":1}', '{"b":2}']));
check("a newline that is the whole chunk ends the frame before it", same(frames(['{"a":1}', "\n", '{"b":2}', "\n"]), ['{"a":1}', '{"b":2}']));
check("a chunk that starts with the newline ends the frame before it", same(frames(['{"a":1}', '\n{"b":2}\n']), ['{"a":1}', '{"b":2}']));
check("an unfinished frame is held, not handed out", same(frames(['{"a":1}\n{"b":']), ['{"a":1}']));
check("empty lines are skipped (blank chunks too)", same(frames(["\n\n", "", '{"a":1}\n\n', "\n"]), ['{"a":1}']));
{
  // Every way to cut a few frames into two or three chunks gives the same frames.
  const wire = '{"x":"é😀"}\n\n{"y":[1,2]}\n{"z":null}\n';
  const want = ['{"x":"é😀"}', '{"y":[1,2]}', '{"z":null}'];
  let all = true;
  for (let i = 0; i <= wire.length; i++) {
    for (let j = i; j <= wire.length; j++) {
      if (!same(frames([wire.slice(0, i), wire.slice(i, j), wire.slice(j)]), want)) all = false;
    }
  }
  check("every two- and three-way cut of the same bytes gives the same frames", all);
}
{
  // A large frame in small reads: whole, and in linear time. Appending every read to one buffer and
  // searching it from the start is quadratic — about 4 s for this 4 MB frame in 1 KB reads (and tens
  // of seconds for a 100 MB export in 64 KB reads); the linear framer takes milliseconds.
  const body = '{"result":"' + "x".repeat(4 * 1024 * 1024) + '"}';
  const wire = body + "\n";
  const chunks: string[] = [];
  for (let i = 0; i < wire.length; i += 1024) chunks.push(wire.slice(i, i + 1024));
  const t = performance.now();
  const got = frames(chunks);
  const ms = performance.now() - t;
  check(`a 4 MB frame in 1 KB reads comes out whole (${ms.toFixed(0)} ms)`, got.length === 1 && got[0] === body);
  check("…and is split in well under a second", ms < 1000);
}
{
  // The socket's own decoder: setEncoding("utf8") holds back a character whose bytes are split across
  // reads, so the framer never sees half of one. A PassThrough uses the same Readable decoder a
  // net.Socket does.
  const s = new PassThrough();
  s.setEncoding("utf8");
  const got: string[] = [];
  s.on("data", framer((l) => got.push(l)));
  const bytes = Buffer.from('{"t":"ü€😀"}\n{"u":"ok"}\n', "utf8");
  for (let i = 0; i < bytes.length; i++) s.write(bytes.subarray(i, i + 1)); // one byte per read
  s.end();
  await new Promise((r) => s.once("end", r));
  check("multi-byte characters split across reads arrive intact (setEncoding decoder + framer)", same(got, ['{"t":"ü€😀"}', '{"u":"ok"}']));
}

console.log("\nframeWriter — sending:");
{
  /** A socket with room for one write at a time: `drain()` makes room for the next. */
  const slowSocket = (roomy = false) => {
    const writes: Buffer[] = [];
    let onDrain: (() => void) | null = null;
    let ended = 0;
    return {
      writes,
      get ended() { return ended; },
      get waiting() { return onDrain !== null; },
      text: () => Buffer.concat(writes).toString("utf8"),
      drain() { const fn = onDrain; onDrain = null; fn?.(); },
      drainAll() { while (onDrain) this.drain(); },
      write(b: Uint8Array) { if (ended) throw new Error("write after end"); writes.push(Buffer.from(b)); return roomy; },
      end() { ended++; },
      once(_: "drain", fn: () => void) { if (onDrain) throw new Error("two drain listeners"); onDrain = fn; },
    };
  };
  const LIMIT = 64 * 1024;
  const big = JSON.stringify({ result: "x".repeat(LIMIT * 5) });

  {
    const c = slowSocket();
    frameWriter(c).send('{"ok":true}');
    check("a small frame is one write, at once", c.writes.length === 1 && c.text() === '{"ok":true}\n');
  }
  {
    const c = slowSocket();
    frameWriter(c).send(big);
    check("a large frame starts with one piece and waits for the socket to drain", c.writes.length === 1 && c.waiting);
    c.drain();
    check("…then sends the next piece, and waits again", c.writes.length === 2 && c.waiting);
    c.drainAll();
    check("…and arrives whole, no piece above 64 KB", c.text() === big + "\n" && c.writes.every((w) => w.length <= LIMIT));
  }
  {
    const c = slowSocket(true);
    frameWriter(c).send(big);
    check("a socket that never fills gets every piece without waiting", c.text() === big + "\n" && !c.waiting);
  }
  {
    const c = slowSocket();
    const w = frameWriter(c);
    w.send('{"progress":1}');
    w.send(big);
    c.drain();
    w.send('{"progress":2}');
    w.send(big);
    c.drain();
    w.send('{"ok":true}');
    c.drainAll();
    check("frames sent while another is half-sent follow it whole, in order",
      same(frames([c.text()]), ['{"progress":1}', big, '{"progress":2}', big, '{"ok":true}']));
  }
  {
    // Four paddings put a piece's edge at each place in a 4-byte character: three inside it, one between two.
    let all = true, split = 0;
    for (let pad = 0; pad < 4; pad++) {
      const line = JSON.stringify("a".repeat(pad) + "😀".repeat(LIMIT / 2));
      const c = slowSocket();
      frameWriter(c).send(line);
      c.drainAll();
      if (c.writes.some((w) => ((w[0] ?? 0) & 0xc0) === 0x80)) split++;
      const s = new PassThrough();
      s.setEncoding("utf8");
      const got: string[] = [];
      s.on("data", framer((l) => got.push(l)));
      for (const w of c.writes) s.write(w);
      s.end();
      await new Promise((r) => s.once("end", r));
      if (!same(got, [line])) all = false;
    }
    check("a character split between two pieces arrives intact", all && split === 3);
  }
  {
    const c = slowSocket();
    const w = frameWriter(c);
    w.send(big);
    w.send('{"id":"2"}');
    w.end();
    check("end() mid-frame does not end the socket yet", c.ended === 0);
    w.send('{"late":1}');
    c.drainAll();
    check("…what was queued goes out first, a later frame does not, and the socket is ended once", c.text() === big + '\n{"id":"2"}\n' && c.ended === 1);
    const idle = slowSocket();
    frameWriter(idle).end();
    check("end() with nothing queued ends the socket at once", idle.ended === 1 && idle.writes.length === 0);
  }
  {
    const c = slowSocket();
    const w = frameWriter(c);
    w.send(big);
    w.close();
    c.drain();
    w.send('{"late":1}');
    check("after close() nothing more is written", c.writes.length === 1 && c.ended === 0);
  }
  {
    const c = slowSocket();
    const w = frameWriter({ write: () => { throw new Error("EPIPE"); }, end: () => c.end(), once: () => { /* never drains */ } });
    let threw = false;
    try { w.send(big); w.send("{}"); w.end(); } catch { threw = true; }
    check("a write that throws is swallowed", !threw);
  }
}

report();

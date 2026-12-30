// A TrueType font made in memory: every printable ASCII character is the same 500×700 box. For tests that need a web font a
// browser really loads (its sanitizer refuses a file with a missing or malformed table), with a name of the test's choosing.
// `glyphs`: other characters, or other widths: [advance, left, right] in thousandths of the size, nothing drawn when left is right. What the
// font does not hold is drawn with a font of the machine, as wide as that one has it. Linux draws a web font with whole-pixel letters
// unless the page asks for `text-rendering:geometricPrecision`, or the browser is started as the probe starts it (LAUNCH_ARGS).
const u16 = (...v: number[]): Buffer => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16BE(x & 0xffff, i * 2)); return b; };
const u32 = (...v: number[]): Buffer => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
const sum = (b: Buffer): number => { const p = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); let s = 0; for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0; return s; };

export function boxFont(family: string, glyphs: Readonly<Record<string, readonly [number, number, number]>> = {}): Buffer {
  const FIRST = 0x20, LAST = 0x7e, count = LAST - FIRST + 1;
  // one contour, four on-curve points: (50,0) (50,700) (550,700) (550,0)
  const outline = (left: number, right: number): Buffer => {
    if (left === right) return Buffer.alloc(0);
    const box = Buffer.concat([u16(1, left, 0, right, 700, 3, 0), Buffer.from([1, 1, 1, 1]), u16(left, 0, right - left, 0), u16(0, 700, 0, -700)]);
    return Buffer.concat([box, Buffer.alloc((4 - (box.length % 4)) % 4)]);
  };
  // glyph 0 (no such character) and 1 are the box, then the caller's
  const extra = Object.entries(glyphs).map(([ch, metrics], i) => ({ cp: ch.codePointAt(0) ?? 0, id: i + 2, metrics }));
  const all = [[600, 50, 550] as const, [600, 50, 550] as const, ...extra.map((g) => g.metrics)], outlines = all.map(([, left, right]) => outline(left, right));
  const starts = [0];
  for (const o of outlines) starts.push((starts.at(-1) ?? 0) + o.length);
  const xMin = Math.min(...all.map(([, left]) => left)), xMax = Math.max(...all.map(([, , right]) => right)), widest = Math.max(...all.map(([w]) => w));
  // segments: the ASCII range through a glyph id array, then the closing 0xFFFF one
  const sub = Buffer.concat([u16(4, 32 + count * 2, 0, 4, 4, 1, 0, LAST, 0xffff, 0, FIRST, 0xffff, 0, 1, 4, 0), u16(...Array.from({ length: count }, (_, i) => extra.find((g) => g.cp === FIRST + i)?.id ?? 1))]);
  // …and with the caller's characters a table of every code point (format 12), one group each, in order
  const byCode = new Map([...Array.from({ length: count }, (_, i) => [FIRST + i, 1] as const), ...extra.map((g) => [g.cp, g.id] as const)]);
  const groups = [...byCode].sort(([a], [b]) => a - b).map(([cp, id]) => u32(cp, cp, id));
  const full = Buffer.concat([u16(12, 0), u32(16 + groups.length * 12, 0, groups.length), ...groups]);
  const names = [family, "Regular", `${family} 1`, family, "Version 1.0", family.replace(/[^A-Za-z0-9]/g, "")].map((s) => Buffer.from(s, "utf16le").swap16());
  let at = 0;
  const records = names.map((s, i) => { const r = u16(3, 1, 0x409, i + 1, s.length, at); at += s.length; return r; });
  const tables: Record<string, Buffer> = {
    "OS/2": Buffer.concat([u16(4, 600, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0), Buffer.alloc(10), u32(1, 0, 0, 0), Buffer.from("TEST"), u16(0x40, FIRST, LAST, 800, -200, 0, 900, 200), u32(1, 0), u16(500, 700, 0, FIRST, 1)]),
    cmap: extra.length ? Buffer.concat([u16(0, 2, 3, 1), u32(20), u16(3, 10), u32(20 + sub.length), sub, full]) : Buffer.concat([u16(0, 1, 3, 1), u32(12), sub]),
    glyf: Buffer.concat(outlines),
    head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, 1000), Buffer.alloc(16), u16(xMin, 0, xMax, 700, 0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(800, -200, 0, widest, xMin, Math.min(...all.map(([w, , right]) => w - right)), xMax, 1, 0, 0, 0, 0, 0, 0, 0, all.length)]),
    hmtx: u16(...all.flatMap(([w, left]) => [w, left])),
    loca: u32(...starts),
    maxp: Buffer.concat([u32(0x10000), u16(all.length, 4, 1, 0, 0, 2, 0, 0, 0, 0, extra.length ? 1 : 0, 0, 0, 0)]),
    name: Buffer.concat([u16(0, names.length, 6 + names.length * 12), ...records, ...names]),
    post: u32(0x30000, 0, 0, 0, 0, 0, 0, 0),
    // instructions that do nothing (push a 0, pop it). FreeType reshapes and widens the letters of a font that has none (its
    // auto-hinter, for which up to 7 bytes are none), also where a canvas measures them, which no text-rendering reaches
    ...(extra.length ? { prep: Buffer.from([0xb0, 0, 0x21, 0xb0, 0, 0x21, 0xb0, 0, 0x21]) } : {}),
  };
  const tags = Object.keys(tables).sort(), n = tags.length;
  let offset = 12 + n * 16;
  const dir: Buffer[] = [], body: Buffer[] = [];
  for (const tag of tags) {
    const data = tables[tag] ?? Buffer.alloc(0), padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    dir.push(Buffer.concat([Buffer.from(tag), u32(sum(data), offset, data.length)]));
    body.push(padded);
    offset += padded.length;
  }
  const file = Buffer.concat([u32(0x10000), u16(n, 128, 3, n * 16 - 128), ...dir, ...body]);
  // head.checkSumAdjustment
  const head = 12 + n * 16 + tags.slice(0, tags.indexOf("head")).reduce((s, tag) => { const l = tables[tag]?.length ?? 0; return s + l + ((4 - (l % 4)) % 4); }, 0);
  file.writeUInt32BE((0xb1b0afba - sum(file)) >>> 0, head + 8);
  return file;
}

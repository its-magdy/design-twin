// A TrueType font made in memory: every printable ASCII character is the same 500×700 box. For tests that need a web font a
// browser really loads (its sanitizer refuses a file with a missing or malformed table), with a name of the test's choosing.
const u16 = (...v: number[]): Buffer => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16BE(x & 0xffff, i * 2)); return b; };
const u32 = (...v: number[]): Buffer => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
const sum = (b: Buffer): number => { const p = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); let s = 0; for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0; return s; };

export function boxFont(family: string): Buffer {
  const FIRST = 0x20, LAST = 0x7e, count = LAST - FIRST + 1;
  // one contour, four on-curve points: (50,0) (50,700) (550,700) (550,0)
  const box = Buffer.concat([u16(1, 50, 0, 550, 700, 3, 0), Buffer.from([1, 1, 1, 1]), u16(50, 0, 500, 0), u16(0, 700, 0, -700)]);
  const glyph = Buffer.concat([box, Buffer.alloc((4 - (box.length % 4)) % 4)]);
  // segments: the ASCII range through a glyph id array, then the closing 0xFFFF one
  const sub = Buffer.concat([u16(4, 32 + count * 2, 0, 4, 4, 1, 0, LAST, 0xffff, 0, FIRST, 0xffff, 0, 1, 4, 0), u16(...Array.from({ length: count }, () => 1))]);
  const names = [family, "Regular", `${family} 1`, family, "Version 1.0", family.replace(/[^A-Za-z0-9]/g, "")].map((s) => Buffer.from(s, "utf16le").swap16());
  let at = 0;
  const records = names.map((s, i) => { const r = u16(3, 1, 0x409, i + 1, s.length, at); at += s.length; return r; });
  const tables: Record<string, Buffer> = {
    "OS/2": Buffer.concat([u16(4, 600, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0), Buffer.alloc(10), u32(1, 0, 0, 0), Buffer.from("TEST"), u16(0x40, FIRST, LAST, 800, -200, 0, 900, 200), u32(1, 0), u16(500, 700, 0, FIRST, 1)]),
    cmap: Buffer.concat([u16(0, 1, 3, 1), u32(12), sub]),
    glyf: Buffer.concat([glyph, glyph]),
    head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, 1000), Buffer.alloc(16), u16(50, 0, 550, 700, 0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(800, -200, 0, 600, 50, 50, 550, 1, 0, 0, 0, 0, 0, 0, 0, 2)]),
    hmtx: u16(600, 50, 600, 50),
    loca: u32(0, glyph.length, glyph.length * 2),
    maxp: Buffer.concat([u32(0x10000), u16(2, 4, 1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)]),
    name: Buffer.concat([u16(0, names.length, 6 + names.length * 12), ...records, ...names]),
    post: u32(0x30000, 0, 0, 0, 0, 0, 0, 0),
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

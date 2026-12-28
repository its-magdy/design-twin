// How Figma lays a text out, for the tests that draw a capture's spec back in a browser (test/capture-text.test.ts): what was measured
// in Figma itself, where it differs from what a browser does with the same letters, spacing and width. In the page: every `.text`
// element with the layers' runs as spans, a paragraph a <div>, laid out line by line, each letter moved to its place.
//   - A line can need more than in the browser: up to 0.25 px and a thousandth of its width (`EXTRA` times that here). Never less.
//   - Letter spacing is drawn at the right of its character, in words read from the right too. After a paragraph's last letter it is
//     nothing (so for the first of a line read from the right); after the last letter of a line the text wraps it moves a centred or right-aligned line, and takes no room for wrapping.
//   - The spacing of the space (or - \u2010 \u2013 /) a line ends with, less that of the letters after it, is counted with the NEXT line's width when that is
//     fitted in the box, and not drawn; so is that of a character without width (U+2060) before the first letter. But only when that letter would still fit
//     on the line before: else neither is counted (the second is drawn all the same).
//   - That character has its spacing like any other, and gives the one before it its own; no line breaks beside it.
//   - A word wider than the box is divided where the line is full, starting on the line it follows. A soft hyphen draws nothing.
//   - A paragraph's indent is part of its first line's width, at the side the paragraph is read from.
//   - A line without a bigger letter is as high as the highest line height on it, the room more over its words. (The page adds up what is over and under the baseline.)
//   - A text that hugs is a whole number of px wide, rounded up.
import type { TreeNodeSpec, TreeRunFont } from "../bridge/src/tree-spec.ts";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "'");
const fontCss = (f: TreeRunFont | undefined): string => (f ? [
  f.family && `font-family:'${f.family}'`, f.weight && `font-weight:${/Bold/.test(f.weight) ? 700 : 400};font-style:${/Italic/.test(f.weight) ? "italic" : "normal"}`, f.size && `font-size:${f.size}px`,
  f.color && `color:${f.color}`, f.lineHeight?.value !== undefined && `line-height:${f.lineHeight.value}px`, f.decoration && `text-decoration:${f.decoration === "strikethrough" ? "line-through" : f.decoration}`,
  `text-transform:${f.case === "upper" ? "uppercase" : f.case === "lower" ? "lowercase" : f.case === "title" ? "capitalize" : "none"}`,
].filter(Boolean).join(";") + ";" : "");

/** A TEXT of a spec, for LAYOUT to lay out. `place`: where its box is, as CSS. */
export function textHtml(n: TreeNodeSpec, place: string): string {
  const paragraphs: Array<{ html: string; indent: number }> = [{ html: "", indent: 0 }], own = n.font?.letterSpacing?.value ?? 0;
  for (const r of n.runs ?? [{ text: n.text ?? "" }]) r.text.split("\n").forEach((t, i) => {
    if (i) paragraphs.push({ html: "", indent: 0 });
    const last = paragraphs[paragraphs.length - 1];
    if (!last || !t) return;
    if (r.paragraphIndent) last.indent = r.paragraphIndent;
    // (a run with a font says its spacing whole)
    last.html += `<span data-ls="${r.font ? r.font.letterSpacing?.value ?? 0 : own}" style="${esc(fontCss(r.font))}">${esc(t)}</span>`;
  });
  return `<div class="text" data-align="${n.font?.align ?? "left"}" data-hug="${n.autoResize === "width_and_height" ? 1 : ""}" style="${esc(`${place}${fontCss(n.font)}white-space:pre;`)}">` +
    paragraphs.map((q) => `<div data-indent="${q.indent}">${q.html || "<br>"}</div>`).join("") + "</div>";
}

/** The script that lays the texts out; `extra`: how much of what Figma can need more, 0 to 1. */
export const layout = (extra: number): string => `<script>(() => {
  const EXTRA = ${extra}, wider = (w) => w + EXTRA * (0.25 + 0.001 * w), cut = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const RTL = /[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc]/, STRONG = /[A-Za-z\\u00c0-\\u024f\\u0590-\\u08ff]/, CARRY = /[ \\u00a0\\-\\u2010\\u2013/]/, BREAK = /[ \\u200b\\-\\u2010-\\u2014/\\u2e80-\\u9fff]/;
  const texts = [...document.querySelectorAll(".text")], hugs = (e) => !!e.dataset.hug;
  // (what hugs first: the others get what is left)
  for (const el of [...texts.filter(hugs), ...texts.filter((e) => !hugs(e))]) {
    const hug = hugs(el), align = el.dataset.align, box = hug ? Infinity : el.getBoundingClientRect().width, out = [];
    for (const p of [...el.children]) {
      const rtl = RTL.test((p.textContent.match(STRONG) || [""])[0]), chars = [];
      for (const s of p.querySelectorAll("span")) { const all = [...cut.segment(s.textContent)].map((q) => q.segment).flatMap((c) => (c.length > 1 && c.includes("\\u2060") ? c.split(/(\\u2060)/).filter(Boolean) : [c])); s.textContent = ""; for (const c of all) { const q = s.cloneNode(); q.textContent = c; s.before(q); chars.push({ c, el: q, ls: Number(s.dataset.ls) }); } s.remove(); }
      if (!chars.length) { out.push({ p }); continue; }
      const measure = document.createElement("div");
      measure.style.cssText = "position:absolute;width:max-content;direction:" + (rtl ? "rtl" : "ltr");
      el.append(measure);
      measure.append(...chars.map((q) => q.el));
      for (const q of chars) q.w = /[\\u00ad\\u2060]/.test(q.c) ? 0 : q.el.getBoundingClientRect().width;
      const indent = Number(p.dataset.indent), n = chars.length;
      /** the room the characters a..z (without the spaces after them) need, the last one's spacing left out */
      const need = (a, z, carry, free = false) => { while (z > a && chars[z - 1].c === " ") z--; let w = carry + (a === 0 ? indent : 0); for (let i = a, first = true; i < z; i++) { if (chars[i].c !== "\\u2060") first = false; w += chars[i].w + (i < z - 1 && !(free && first) ? chars[i].ls : 0); } return wider(w); };
      const lines = [];
      let from = 0, carry = 0, free = false;
      const spaced = (i) => { let k = i; while (k < n - 1 && chars[k].c === "\\u2060") k++; const last = chars[i - 1]; return last && CARRY.test(last.c) ? last.ls - (chars[k]?.ls ?? 0) : 0; };
      const end = (z) => {
        // (whether the next line's first letter fits after this one)
        let k = z;
        while (k < n - 1 && chars[k].c === "\\u2060") k++;
        const on = k < n && need(from, k + 1, carry, free) <= box;
        lines.push([from, z]);
        carry = on ? spaced(z) : 0;
        free = !on;
        from = z;
      };
      for (let i = 0; i < n;) {
        // the next word, with the spaces after it
        let z = i;
        while (z < n) { const c = chars[z].c; z++; if (c === " ") { while (z < n && chars[z].c === " ") z++; break; } if (BREAK.test(c) && chars[z]?.c !== "\\u2060" && chars[z]?.c !== " ") break; if (c === "\\u00ad") break; }
        const fits = (a, b) => need(a, b, carry, free) <= box + 0.005;
        if (fits(from, z)) { i = z; continue; }
        if (from === i || need(i, z, i && need(from, i + 1, carry, free) <= box ? spaced(i) : 0) > box + 0.005) {
          let k = i;
          while (k < z && (fits(from, k + 1) || k === from)) k++;
          if (k > from) end(k);
          i = from;
        } else { end(i); }
      }
      if (from < n) end(n);
      out.push({ p, chars, lines, indent, rtl });
      for (const q of chars) q.el.remove();
      measure.remove();
    }
    /** what a line is wide where it is aligned */
    const seen = (t, k) => { let [a, z] = t.lines[k]; while (z > a && t.chars[z - 1].c === " ") z--; let w = a === 0 ? t.indent : 0; for (let i = a; i < z; i++) w += t.chars[i].w + ((t.rtl ? i > a : i < z - 1 || k < t.lines.length - 1) ? t.chars[i].ls : 0); return { a, z, w }; };
    const width = hug ? Math.ceil(wider(Math.max(0, ...out.flatMap((t) => (t.lines ? t.lines.map((_, k) => seen(t, k).w) : [0])))) - 0.001) : box;
    if (hug) el.style.width = width + "px";
    const top = el.getBoundingClientRect().left;
    for (const t of out) {
      if (!t.lines) continue;
      t.p.textContent = "";
      t.lines.forEach((_, k) => {
        const { a, z, w } = seen(t, k), row = document.createElement("div"), mine = t.chars.slice(a, z), by = k || a ? 0 : t.indent;
        row.style.cssText = "width:max-content;direction:" + (t.rtl ? "rtl" : "ltr");
        row.append(...mine.map((q) => q.el));
        t.p.append(row);
        // (a line of letters no bigger than the text's is as high as the highest line height on it, whatever fonts share its baseline)
        const highs = mine.map((q) => parseFloat(getComputedStyle(q.el).lineHeight)).filter((v) => v > 0), high = highs.length ? Math.max(...highs) : 0;
        const own = getComputedStyle(el), size = (e) => parseFloat(getComputedStyle(e).fontSize);
        if (high && mine.every((q) => size(q.el) <= parseFloat(own.fontSize)) && mine.some((q) => getComputedStyle(q.el).fontFamily !== own.fontFamily || size(q.el) !== parseFloat(own.fontSize))) { const base = parseFloat(own.lineHeight) || high; row.style.height = row.style.lineHeight = base + "px"; if (t.p.previousElementSibling || row.previousElementSibling) row.style.marginTop = high - base + "px"; for (const q of mine) q.el.style.lineHeight = base + "px"; }
        const last = k === t.lines.length - 1, spread = align === "justified" && !last, side = align === "justified" ? (t.rtl ? "right" : "left") : align;
        // (scaled to what it needs)
        const scale = w > 0 ? wider(w) / w : 1, blanks = mine.filter((q) => q.c === " ").length, more = spread && blanks ? (width - w * scale) / blanks : 0;
        let x = side === "center" ? (width - w * scale) / 2 : side === "right" ? width - w * scale : 0;
        if (spread) x = 0;
        if (!t.rtl) x += by * scale;
        const order = mine.map((q, i) => ({ q, i, at: q.el.getBoundingClientRect() })).sort((m, o) => m.at.left - o.at.left || (t.rtl ? o.i - m.i : m.i - o.i));
        for (const { q, at } of order) { q.x = x; q.at = at.left - top; x += (q.w + q.ls) * scale + (q.c === " " ? more : 0); }
        for (const q of mine) { q.el.style.position = "relative"; q.el.style.left = q.x - q.at + "px"; }
      });
    }
  }
})()</script>`;

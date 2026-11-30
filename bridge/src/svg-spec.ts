// svg-spec.ts — an SVG drawing as a tree spec node (docs/write-plane-spec.md decision 12, #177).
//
// A node `{type: "SVG", svg: "<svg …>…</svg>"}` (or `svgFile`, a path the MCP server reads into `svg`: svg-file.ts) is
// drawn by Figma's own SVG import (figma.createNodeFromSvg), which makes a frame holding the drawing's vectors. The markup
// is untrusted input, so before anything is built it must pass `svgProblem`: an SVG document and nothing else — no
// script, no event handler, no foreign content, no picture inside it (a picture is an image paint), no DOCTYPE or entity,
// no link or `url()` that leaves the drawing (only `#id` references within it), no CSS import or escape, at most
// MAX_SVG_CHARS characters and MAX_SVG_ELEMENTS elements. The plugin never runs it: Figma's importer parses it.
//
// Pure and dependency-free: the plugin bundle imports it (tree-spec.ts's node check, the plugin's tree.ts), so it must
// type-check under figma-plugin/tsconfig.json (ES2019 lib, no Node types) and use no `??` or `?.`.

/** The longest markup one SVG node takes: an icon is a few hundred characters, an illustration a few tens of thousands. */
export const MAX_SVG_CHARS = 256 * 1024;
/** The most elements one drawing may have (each becomes a layer, or part of one). */
export const MAX_SVG_ELEMENTS = 5000;
/** The most SVG markup one batch sends, every node together. */
export const MAX_BATCH_SVG_CHARS = 2 * 1024 * 1024;

/** Elements refused anywhere in a drawing, by local name (lowercase), with why. */
const REFUSED_ELEMENTS: Readonly<Record<string, string>> = {
  script: "a script (a write never runs code)",
  foreignobject: "foreign content (HTML inside an SVG)",
  image: "a picture inside the SVG (a picture is an image paint: `fills: [{type: \"image\", file}]`)",
  feimage: "a filter picture (it can load a file or a link)",
  iframe: "an embedded page", embed: "embedded content", object: "embedded content",
  audio: "media", video: "media", canvas: "a canvas",
  handler: "an event handler", listener: "an event listener",
  set: "an animation (Figma draws one still frame; an animation can also set a link)",
  animate: "an animation (Figma draws one still frame; an animation can also set a link)",
  animatemotion: "an animation (Figma draws one still frame)", animatetransform: "an animation (Figma draws one still frame)",
  animatecolor: "an animation (Figma draws one still frame)", discard: "an animation element",
};

/** The XML entities a value may hold, decoded as the importer would read them (an encoded `url(` is still one). */
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|lt|gt|amp|quot|apos);?/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "amp") return "&";
    if (k === "quot") return "\"";
    if (k === "apos") return "'";
    const code = k.charAt(1) === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCharCode(code > 0xffff ? 0xfffd : code) : m;
  });
}

/** What CSS text (a `style` attribute, a `<style>` element) holds that reaches outside the drawing or hides it, or null. */
function cssProblem(css: string): string | null {
  if (css.indexOf("\\") >= 0) return "a CSS escape (`\\`) in a style (it can hide a link)";
  if (/@import/i.test(css)) return "a CSS `@import` (it loads another file)";
  if (/expression\s*\(|-moz-binding|behavior\s*:/i.test(css)) return "a CSS expression or binding (code)";
  return null;
}

/** What CSS or an attribute value holds that reaches outside the drawing, or null: a `url()` to anything but `#id`. */
function linkProblem(text: string): string | null {
  const re = /url\s*\(\s*(['"]?)\s*([^'")\s]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const target = m[2] || "";
    if (target.charAt(0) !== "#") return "a `url(" + (target.length > 40 ? target.slice(0, 40) + "…" : target) + ")` outside the drawing (only `url(#id)` of an element in it)";
  }
  return null;
}

/** One attribute's problem (`name` as written, `value` decoded), or null. Every value is read as CSS may read it (a
 *  presentation attribute is CSS), so an escape or an import is refused in any of them. */
function attrProblem(name: string, value: string): string | null {
  const colon = name.lastIndexOf(":");
  const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
  if (local.indexOf("on") === 0) return "an event handler (`" + name + "`)";
  if (local === "href" || local === "src") {
    const v = value.trim();
    if (v.charAt(0) !== "#") return "`" + name + "` to " + (/^data:/i.test(v) ? "a data: URI" : v.length > 40 ? "'" + v.slice(0, 40) + "…'" : "'" + v + "'") + ", outside the drawing (only `#id` of an element in it)";
  }
  return cssProblem(value) || linkProblem(value);
}

const isSpace = (c: string): boolean => c === " " || c === "\t" || c === "\n" || c === "\r";
const NAME = /^[A-Za-z_][\w:.-]*/;

/**
 * The markup read with a small XML tokenizer, or what is wrong with it. The document is: an optional `<?xml …?>` first,
 * comments and white space, one `<svg>` element, comments and white space. Element names match exactly (XML is case
 * sensitive), every attribute is quoted and given once, no raw `<` is in a value; anything the tokenizer cannot read
 * as XML is refused, never guessed. Each comment, tag and value is scanned once (no backtracking pattern over the
 * document). A `<style>` element's text is checked whole, its text and CDATA sections joined.
 */
function parseSvg(svg: unknown): { problem: string } | { root: Record<string, string> } {
  const bad = (problem: string): { problem: string } => ({ problem });
  if (typeof svg !== "string") return bad("must be SVG markup (a string starting `<svg`)");
  if (!svg.trim()) return bad("is empty");
  if (svg.length > MAX_SVG_CHARS) return bad("is " + svg.length + " characters; an SVG node takes at most " + MAX_SVG_CHARS + " (simplify the drawing, or split it)");
  const s = svg.charAt(0) === "\uFEFF" ? svg.slice(1) : svg;
  let i = 0;
  while (i < s.length && isSpace(s.charAt(i))) i++;
  if (s.startsWith("<?xml", i) && isSpace(s.charAt(i + 5))) {
    const end = s.indexOf("?>", i + 5);
    if (end < 0) return bad("has an XML declaration that is never closed");
    i = end + 2;
  }
  const open: string[] = []; // the open elements, by name as written (the root first)
  const root: Record<string, string> = Object.create(null) as Record<string, string>;
  let sawRoot = false;
  let elements = 0;
  let style: string | null = null; // a <style> element's text so far, while inside one
  let textFrom = i;
  for (;;) {
    const lt = s.indexOf("<", i);
    const text = s.slice(textFrom, lt < 0 ? s.length : lt);
    if (!open.length) {
      for (let k = 0; k < text.length; k++) if (!isSpace(text.charAt(k))) return bad(sawRoot ? "holds text after the root `</svg>`" : "does not start with an `<svg>` element (optionally after `<?xml …?>` and comments)");
    } else if (style !== null) style += decodeEntities(text);
    if (lt < 0) break;
    if (s.startsWith("<!--", lt)) {
      const end = s.indexOf("-->", lt + 4);
      if (end < 0) return bad("has a comment that is never closed");
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", lt)) {
      if (!open.length) return bad("has a CDATA section outside the `<svg>` element");
      const end = s.indexOf("]]>", lt + 9);
      if (end < 0) return bad("has a CDATA section that is never closed");
      if (style !== null) style += s.slice(lt + 9, end); // literal: not entity-decoded
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<?", lt)) return bad("holds a processing instruction (only a leading `<?xml …?>` is taken)");
    if (s.startsWith("<!", lt)) return bad("holds a DOCTYPE or ENTITY declaration (refused: an entity can expand without end or name a file)");
    if (s.charAt(lt + 1) === "/") {
      const end = s.indexOf(">", lt + 2);
      if (end < 0) return bad("has a closing tag that is never closed");
      const name = s.slice(lt + 2, end).trim();
      const top = open.pop();
      if (top !== name) return bad("has `</" + name + ">` where " + (top === undefined ? "nothing is open" : "`<" + top + ">` is open") + " (it closes the wrong element)");
      if (style !== null && /(^|:)style$/i.test(name)) {
        const c = cssProblem(style) || linkProblem(style);
        if (c !== null) return bad("holds " + c);
        style = null;
      }
      i = textFrom = end + 1;
      continue;
    }
    const nm = NAME.exec(s.slice(lt + 1, lt + 201));
    if (!nm) return bad("has a `<` that starts no tag (write it `&lt;`)");
    const name = nm[0];
    if (sawRoot && !open.length) return bad("holds content after the root `</svg>`");
    if (!sawRoot && name !== "svg") return bad("does not start with an `<svg>` element (optionally after `<?xml …?>` and comments)");
    const colon = name.lastIndexOf(":");
    const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
    if (++elements > MAX_SVG_ELEMENTS) return bad("has more than " + MAX_SVG_ELEMENTS + " elements (simplify the drawing, or split it)");
    const why = Object.prototype.hasOwnProperty.call(REFUSED_ELEMENTS, local) ? REFUSED_ELEMENTS[local] : undefined;
    if (why !== undefined) return bad("holds `<" + name + ">`: " + why);
    // Its attributes, one by one, to the end of the tag.
    const seen: Record<string, true> = Object.create(null) as Record<string, true>;
    let j = lt + 1 + name.length;
    let closed = false;
    let selfClosed = false;
    while (j < s.length) {
      const before = j;
      while (j < s.length && isSpace(s.charAt(j))) j++;
      const c = s.charAt(j);
      if (c === ">") { closed = true; j++; break; }
      if (c === "/" && s.charAt(j + 1) === ">") { closed = true; selfClosed = true; j += 2; break; }
      if (j === before) return bad("has a tag `<" + name + ">` that is not well-formed XML near character " + j + " (attributes are separated by white space)");
      const an = NAME.exec(s.slice(j, j + 201));
      if (!an) return bad("has a tag `<" + name + ">` that is not well-formed XML near character " + j);
      const attr = an[0];
      j += attr.length;
      while (j < s.length && isSpace(s.charAt(j))) j++;
      if (s.charAt(j) !== "=") return bad("has an attribute `" + attr + "` on `<" + name + ">` with no value (XML gives every attribute a quoted value)");
      j++;
      while (j < s.length && isSpace(s.charAt(j))) j++;
      const q = s.charAt(j);
      if (q !== "\"" && q !== "'") return bad("has an unquoted value for `" + attr + "` on `<" + name + ">` (XML quotes every value)");
      const endQ = s.indexOf(q, j + 1);
      if (endQ < 0) return bad("has a value for `" + attr + "` that is never closed");
      const raw = s.slice(j + 1, endQ);
      if (raw.indexOf("<") >= 0) return bad("has a `<` in the value of `" + attr + "` on `<" + name + ">` (write it `&lt;`)");
      if (seen[attr]) return bad("gives `" + attr + "` twice on `<" + name + ">`");
      seen[attr] = true;
      const value = decodeEntities(raw);
      const p = attrProblem(attr, value);
      if (p !== null) return bad("holds " + p + " on `<" + name + ">`");
      if (!sawRoot) Object.defineProperty(root, attr, { value, enumerable: true, writable: true, configurable: true });
      j = endQ + 1;
    }
    if (!closed) return bad("has a tag `<" + name + ">` that is never closed");
    sawRoot = true;
    if (!selfClosed) {
      open.push(name);
      if (local === "style") style = "";
    }
    i = textFrom = j;
  }
  if (!sawRoot) return bad("does not start with an `<svg>` element (optionally after `<?xml …?>` and comments)");
  if (open.length) return bad("has `<" + (open[open.length - 1] || "svg") + ">` that is never closed (it does not end with `</svg>`)");
  return { root };
}

/**
 * What is wrong with SVG markup, or null when it may be drawn (parseSvg: one well-formed `<svg>` document; no script,
 * event handler, foreign content, picture, animation, DOCTYPE or entity, other processing instruction, link or `url()`
 * outside the drawing, CSS import, escape or expression; within MAX_SVG_CHARS and MAX_SVG_ELEMENTS).
 */
export function svgProblem(svg: unknown): string | null {
  const r = parseSvg(svg);
  return "problem" in r ? r.problem : null;
}

/** A short digest of markup (its length and a 53-bit hash), stored by a keyed spec in place of the markup itself (a
 *  node's plugin data is capped at 100 kB) and compared on a re-send: the same markup is the same drawing. */
export function svgDigest(svg: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < svg.length; i++) {
    const c = svg.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return svg.length + ":" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/** The size the markup gives its drawing (the root's `width`/`height` in px or unitless, else its `viewBox`; one side
 *  given keeps the viewBox's aspect), or null (also for markup svgProblem refuses). */
export function svgSize(svg: string): { w: number; h: number } | null {
  const r = parseSvg(svg);
  if ("problem" in r) return null;
  const attr = (n: string): string | null => (Object.prototype.hasOwnProperty.call(r.root, n) ? r.root[n] || "" : null);
  const len = (v: string | null): number | null => { if (v === null) return null; const x = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/i.exec(v); return x ? Number(x[1]) : null; };
  const w = len(attr("width")), h = len(attr("height"));
  if (w !== null && h !== null && w > 0 && h > 0) return { w, h };
  const vb = attr("viewBox");
  const p = vb ? vb.trim().split(/[\s,]+/).map(Number) : [];
  const vw = p[2], vh = p[3];
  if (p.length === 4 && vw !== undefined && vh !== undefined && vw > 0 && vh > 0) {
    if (w !== null && w > 0) return { w, h: (w * vh) / vw };
    if (h !== null && h > 0) return { w: (h * vw) / vh, h };
    return { w: vw, h: vh };
  }
  return null;
}

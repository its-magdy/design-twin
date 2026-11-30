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

/** What text holds that reaches outside the drawing, or null: a `url()` to anything but `#id`, a `javascript:` link. */
function linkProblem(text: string): string | null {
  const re = /url\s*\(\s*(['"]?)\s*([^'")\s]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const target = m[2] || "";
    if (target.charAt(0) !== "#") return "a `url(" + (target.length > 40 ? target.slice(0, 40) + "…" : target) + ")` outside the drawing (only `url(#id)` of an element in it)";
  }
  if (/javascript\s*:/i.test(text)) return "a `javascript:` link";
  return null;
}

/** One attribute's problem (`name` as written, `value` decoded), or null. */
function attrProblem(name: string, value: string): string | null {
  const colon = name.lastIndexOf(":");
  const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
  if (local.indexOf("on") === 0) return "an event handler (`" + name + "`)";
  if (local === "href" || local === "src") {
    const v = value.trim();
    if (v.charAt(0) !== "#") return "`" + name + "` to " + (/^data:/i.test(v) ? "a data: URI" : v.length > 40 ? "'" + v.slice(0, 40) + "…'" : "'" + v + "'") + ", outside the drawing (only `#id` of an element in it)";
  }
  if (local === "style") { const c = cssProblem(value); if (c !== null) return c; }
  return linkProblem(value);
}

/**
 * What is wrong with SVG markup, or null when it may be drawn. `svg` is the whole document: optional `<?xml …?>` and
 * comments, then one `<svg>` element to the end. Read with a small tokenizer (quoted attribute values may hold `>`), so
 * no attribute or element is missed; anything the tokenizer cannot read as XML is refused, never guessed.
 */
export function svgProblem(svg: unknown): string | null {
  if (typeof svg !== "string") return "must be SVG markup (a string starting `<svg`)";
  if (!svg.trim()) return "is empty";
  if (svg.length > MAX_SVG_CHARS) return "is " + svg.length + " characters; an SVG node takes at most " + MAX_SVG_CHARS + " (simplify the drawing, or split it)";
  const s = svg.replace(/^\uFEFF/, "");
  if (!/^\s*(<\?xml\s[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>/]/i.test(s)) return "does not start with an `<svg>` element (optionally after `<?xml …?>` and comments)";
  if (!/(<\/svg\s*>|\/>)\s*$/i.test(s)) return "does not end with `</svg>`";
  let elements = 0;
  /** the open elements, by local name (the root first); `done` once the root has closed */
  const open: string[] = [];
  let done = false;
  let styleFrom = -1; // where a <style> element's text starts, while inside one
  let i = 0;
  let textFrom = 0;
  const textProblem = (to: number): string | null => {
    const text = decodeEntities(s.slice(textFrom, to));
    return styleFrom >= 0 ? cssProblem(text) || linkProblem(text) : linkProblem(text);
  };
  for (;;) {
    const lt = s.indexOf("<", i);
    if (lt < 0) break;
    const t = textProblem(lt);
    if (t !== null) return "holds " + t;
    if (s.startsWith("<!--", lt)) {
      const end = s.indexOf("-->", lt + 4);
      if (end < 0) return "has a comment that is never closed";
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", lt)) {
      const end = s.indexOf("]]>", lt + 9);
      if (end < 0) return "has a CDATA section that is never closed";
      const body = s.slice(lt + 9, end); // not entity-decoded: CDATA is literal
      const c = styleFrom >= 0 ? cssProblem(body) || linkProblem(body) : linkProblem(body);
      if (c !== null) return "holds " + c;
      i = textFrom = end + 3;
      continue;
    }
    if (s.startsWith("<?", lt)) {
      // Only the XML declaration, before the root (checked above); `<?xml-stylesheet …?>` would load a file.
      if (lt !== s.search(/<\?xml\s/i) || elements > 0) return "holds a processing instruction (only a leading `<?xml …?>` is taken)";
      const end = s.indexOf("?>", lt + 2);
      if (end < 0) return "has an XML declaration that is never closed";
      i = textFrom = end + 2;
      continue;
    }
    if (s.startsWith("<!", lt)) return "holds a DOCTYPE or ENTITY declaration (refused: an entity can expand without end or name a file)";
    if (s.charAt(lt + 1) === "/") {
      const end = s.indexOf(">", lt + 2);
      if (end < 0) return "has a closing tag that is never closed";
      const name = s.slice(lt + 2, end).trim();
      const cl = name.lastIndexOf(":");
      const closes = (cl >= 0 ? name.slice(cl + 1) : name).toLowerCase();
      const top = open.pop();
      if (top !== closes) return "has `</" + name + ">` where " + (top === undefined ? "nothing is open" : "`<" + top + ">` is open") + " (it closes the wrong element)";
      if (closes === "style") styleFrom = -1;
      if (!open.length) done = true;
      i = textFrom = end + 1;
      continue;
    }
    const nm = /^[A-Za-z_][\w:.-]*/.exec(s.slice(lt + 1, lt + 201));
    if (!nm) return "has a `<` that starts no tag (write it `&lt;`)";
    const name = nm[0];
    const colon = name.lastIndexOf(":");
    const local = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
    if (done) return "holds content after the root `</svg>`";
    if (++elements > MAX_SVG_ELEMENTS) return "has more than " + MAX_SVG_ELEMENTS + " elements (simplify the drawing, or split it)";
    const why = Object.prototype.hasOwnProperty.call(REFUSED_ELEMENTS, local) ? REFUSED_ELEMENTS[local] : undefined;
    if (why !== undefined) return "holds `<" + name + ">`: " + why;
    // Its attributes, one by one, to the end of the tag.
    let j = lt + 1 + name.length;
    let closed = false;
    let selfClosed = false;
    while (j < s.length) {
      while (j < s.length && /\s/.test(s.charAt(j))) j++;
      const c = s.charAt(j);
      if (c === ">") { closed = true; j++; break; }
      if (c === "/" && s.charAt(j + 1) === ">") { closed = true; selfClosed = true; j += 2; break; }
      const an = /^[A-Za-z_:][\w:.-]*/.exec(s.slice(j, j + 201));
      if (!an) return "has a tag `<" + name + ">` that is not well-formed XML near character " + j;
      const attr = an[0];
      j += attr.length;
      while (j < s.length && /\s/.test(s.charAt(j))) j++;
      if (s.charAt(j) !== "=") return "has an attribute `" + attr + "` on `<" + name + ">` with no value (XML gives every attribute a quoted value)";
      j++;
      while (j < s.length && /\s/.test(s.charAt(j))) j++;
      const q = s.charAt(j);
      if (q !== "\"" && q !== "'") return "has an unquoted value for `" + attr + "` on `<" + name + ">` (XML quotes every value)";
      const endQ = s.indexOf(q, j + 1);
      if (endQ < 0) return "has a value for `" + attr + "` that is never closed";
      const bad = attrProblem(attr, decodeEntities(s.slice(j + 1, endQ)));
      if (bad !== null) return "holds " + bad + " on `<" + name + ">`";
      j = endQ + 1;
    }
    if (!closed) return "has a tag `<" + name + ">` that is never closed";
    if (local === "style" && !selfClosed) styleFrom = j;
    if (!selfClosed) open.push(local);
    else if (!open.length) done = true;
    i = textFrom = j;
  }
  const tail = textProblem(s.length);
  if (tail !== null) return "holds " + tail;
  if (open.length) return "has `<" + (open[open.length - 1] || "svg") + ">` that is never closed (it does not end with `</svg>`)";
  return null;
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

/** The size the markup gives its drawing (the root's `width`/`height` in px or unitless, else its `viewBox`), or null. */
export function svgSize(svg: string): { w: number; h: number } | null {
  const m = /<svg\b([^>]*)>/i.exec(svg);
  if (!m) return null;
  const attrs = m[1] || "";
  const attr = (n: string): string | null => { const a = new RegExp("\\s" + n + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)')", "i").exec(attrs); return a ? (a[2] !== undefined ? a[2] : a[3] || "") : null; };
  const len = (v: string | null): number | null => { if (v === null) return null; const x = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/i.exec(v); return x ? Number(x[1]) : null; };
  const w = len(attr("width")), h = len(attr("height"));
  if (w !== null && h !== null && w > 0 && h > 0) return { w, h };
  const vb = attr("viewBox");
  const p = vb ? vb.trim().split(/[\s,]+/).map(Number) : [];
  const vw = p[2], vh = p[3];
  if (p.length === 4 && vw !== undefined && vh !== undefined && vw > 0 && vh > 0) {
    // One side given: the other keeps the viewBox's aspect.
    if (w !== null && w > 0) return { w, h: (w * vh) / vw };
    if (h !== null && h > 0) return { w: (h * vw) / vh, h };
    return { w: vw, h: vh };
  }
  return null;
}

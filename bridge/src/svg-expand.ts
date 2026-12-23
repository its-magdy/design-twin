// svg-expand.ts — how much an SVG draws once its references are followed (svg-spec.ts svgProblem).
//
// The markup's length says little about its size: a `<use>` draws its target again, and a pattern, mask, clip or marker is
// drawn for each shape that names it, so references inside references multiply. `expansionProblem` counts both without ever
// expanding anything: every element, id and paint is one node of a graph, its cost worked out once from the nodes it needs
// (a walk with its own stack, not recursion), so the check is linear in the markup however much that would draw. A node
// that needs itself is a cycle: refused.
//
// Where the markup is ambiguous it counts high. A reference is read from anything that could give one; a paint stops the
// parent's only where it surely applies (`sure`: a well-formed sheet, a plain selector, a value that is a paint). So an id given twice is its biggest holder, a CSS rule applies to every
// element with the names it asks for, on it and above it (a pseudo-class, an attribute or a sibling is not read), `inherit` and `var()` take the parent's references. Gradients and filters
// draw no elements, so naming one costs nothing.
//
// Pure, and in the plugin bundle: ES2019, no `??` or `?.` (see svg-spec.ts).

/** One `<style>`: its text, and whether it surely applies (no `media`, another `type`, or namespace of its own). */
export interface SvgSheet { css: string; plain: boolean }
/** One element as read: its name as written, its parent's index (-1 for the root), its decoded attributes. */
export interface SvgElement { name: string; parent: number; attrs: Array<[string, string]> }

/** The most elements drawn or walked with every reference followed, hidden definitions, patterns, masks, clips and markers
 *  included. Wider than the element cap: a clip shared by many layers is ordinary. */
export const MAX_SVG_REFERENCED = 50000;

const CAP = 1e9; // costs saturate here (no Infinity, so no NaN)

// A holder of declarations (an element, or a CSS block) has nine slots; an element's node 0 is its own cost. Up to OTHER
// they are inherited. OTHER and OWN hold several properties, which add up; each other slot is one property, of which one
// value applies (the element's, a rule's or its parent's), so its cost is the biggest of them.
const FILL = 1, STROKE = 2, START = 3, END = 4, MID = 5, OTHER = 6, CLIP = 7, MASK = 8, OWN = 9, STRIDE = 10;
const ALL_SLOTS = 0b1111111110;
const adds = (slot: number): boolean => slot === OTHER || slot === OWN;

/** Drawn only where something names them. */
const HIDDEN = new Set(["defs", "symbol", "clipPath", "mask", "pattern", "marker", "linearGradient", "radialGradient", "filter"]);
/** Naming one by `url(#id)` draws no elements. */
const FREE = new Set(["lineargradient", "radialgradient", "filter"]);
/** Elements that are not painted themselves (what they inherit is counted on the shapes below them). */
const NOT_PAINTED = new Set(["svg", "g", "defs", "symbol", "clippath", "mask", "pattern", "marker", "lineargradient", "radialgradient", "filter", "stop", "style", "title", "desc", "metadata", "a", "switch"]);

interface Holder { refs: Array<{ slot: number; id: string }>; pass: number; set: number }
const holder = (): Holder => ({ refs: [], pass: 0, set: 0 });

const localOf = (name: string): string => name.slice(name.lastIndexOf(":") + 1).toLowerCase();

function slotOf(prop: string): number {
  if (prop === "fill") return FILL;
  if (prop === "stroke") return STROKE;
  if (prop === "marker-start") return START;
  if (prop === "marker-end") return END;
  if (prop === "marker" || prop === "marker-mid") return MID;
  if (prop === "clip-path") return CLIP;
  if (/^(-webkit-)?mask(-image)?$/.test(prop)) return MASK;
  if (/^(filter|-webkit-clip-path|(-webkit-)?mask-.*)$/.test(prop)) return OWN;
  return OTHER; // unknown, or a custom property: inherited, as far as is known
}

/** An id as a reference gives it, and percent-decoded when that differs. */
function idsOf(ref: string): string[] {
  const id = ref.trim();
  if (id.indexOf("%") < 0) return [id];
  try { return [id, decodeURIComponent(id).trim()]; } catch { return [id]; }
}
/** The ids every `url(#id)` of a value names. */
function urlIds(value: string): string[] {
  const out: string[] = [];
  const re = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    const t = (m[1] || m[2] || m[3] || "").replace(/^[\s"']+/, "").trim(); // (a quote never closed is still read)
    if (t.charAt(0) === "#") out.push(...idsOf(t.slice(1)));
  }
  return out;
}

/** At most how many vertices a `d` or `points` value has (a mid marker is drawn at each). */
function vertices(prop: string, value: string): number {
  const nums = (s: string): number => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).length;
  if (prop === "points") return Math.ceil(nums(value) / 2);
  const per: Record<string, number> = { h: 1, v: 1, m: 2, l: 2, t: 2, q: 4, s: 4, c: 6, a: 5 }; // an arc's flags may be glued
  let n = 0;
  const re = /([mlhvcsqtaz])([^mlhvcsqtaz]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) n += Math.max(1, Math.ceil(nums(m[2] || "") / (per[(m[1] || "").toLowerCase()] || 1)));
  return n;
}

const PASSES = /\b(?:inherit|unset|revert|revert-layer)\b|var\s*\(/i;
/** A paint that certainly is one, so the parent's is not inherited (an unreadable value is ignored: the parent's shows). */
const PAINT = /^(?:none|currentcolor|transparent|black|white|#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|url\(\s*(?:"#[^"]+"|'#[^']+'|#[^"'()\s]+)\s*\))$/i;

/** `sure`: the declaration is read as it stands, so a paint it gives stops the parent's. */
function declare(h: Holder, prop: string, value: string, sure: boolean): void {
  const slot = slotOf(prop);
  if (PASSES.test(value)) h.pass |= prop === "all" ? ALL_SLOTS : 1 << slot;
  else if (sure && (slot === FILL || slot === STROKE) && ASCII.test(value) && PAINT.test(value.replace(/!\s*important\s*$/i, "").trim())) h.set |= 1 << slot;
  if (/url/i.test(value)) for (const id of urlIds(value)) h.refs.push({ slot, id });
}

/** CSS white space only (`\s` holds more: a no-break space is part of a name). */
const CSS_SPACE = /[ \t\r\n\f]+/;
const ASCII = /^[\x00-\x7f]*$/;
const balanced = (s: string): boolean => {
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s.charAt(k);
    if (c === "(") depth++;
    else if (c === ")") { if (--depth < 0) return false; } else if (c === "[" || c === "]") return false;
  }
  return depth === 0;
};

/** CSS text read as declarations: `open` at each `{` with what precedes it, `close` at each `}`, `decl` for each
 *  `name: value`. Comments are dropped; a string or a `url(…)` is kept whole. `sure` is false where a comment splits the
 *  text. True when the whole text is well formed (else a strict reader may drop a part this one reads): `inline` for a
 *  `style` attribute. */
function readCss(css: string, inline: boolean, on: { open: (prelude: string, sure: boolean) => void; close: () => void; decl: (prop: string, value: string, sure: boolean) => void }): boolean {
  let formed = true;
  let sure = true;
  let depth = 0;
  const re = /\/\*[^]*?(?:\*\/|$)|"[^"\n]*(?:["\n]|$)|'[^'\n]*(?:['\n]|$)|url\(\s*[^"')\s][^)]*\)?|[{};]/gi;
  let buf = "";
  let from = 0;
  const flush = (): void => {
    const colon = buf.indexOf(":");
    if (!balanced(buf)) formed = false;
    if (colon > 0) on.decl(buf.slice(0, colon).trim().toLowerCase(), buf.slice(colon + 1), sure && ASCII.test(buf));
    buf = "";
    sure = true;
  };
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    const t = m[0];
    buf += css.slice(from, m.index);
    from = m.index + t.length;
    if (t === "{") {
      if (inline || !balanced(buf)) formed = false;
      on.open(buf, sure);
      buf = "";
      sure = true;
      depth++;
    } else if (t === "}") {
      if (--depth < 0) formed = false;
      flush();
      on.close();
    } else if (t === ";") {
      if (!inline && depth <= 0 && !/^\s*@charset/i.test(buf)) formed = false;
      flush();
    } else if (t.startsWith("/*")) {
      if (sure && /^[ \t\r\n\f]*$/.test(buf)) buf = ""; // (blank so far: dropped, so it is read once)
      else sure = false; // (it ends a name: `.a/**/.b` is one compound, `.i/**/nk` none)
    } else {
      const last = t.charAt(t.length - 1);
      if (/^url/i.test(t) ? last !== ")" : t.length < 2 || last !== t.charAt(0)) formed = false;
      buf += t;
    }
  }
  buf += css.slice(from);
  if (!inline && (depth !== 0 || buf.trim() !== "")) formed = false;
  flush();
  return formed;
}

/** The most selector-to-element tests done to match compound selectors exactly; past it, a rule counts for every element
 *  that has the first name of its selector. */
const MAX_SELECTOR_TESTS = 200000;

/** The most element-to-compound tests done to read what a selector asks of an element's ancestors; past it, that part is not
 *  read. */
const MAX_ANCESTOR_TESTS = 500000;

/** What a selector asks for: names of the element (its tag, `.class`es and `#id`, or `*`), and of ancestors, each list on
 *  one of them. */
interface Selector { names: string[]; above: string[][]; exact: boolean }
/** A selector read whole: one plain compound, or one below another. */
const EXACT = /^(?:(?:[a-z]+|[a-z]*(?:[.#]-?[A-Za-z_][\w-]*)+)[ \t\r\n\f]+)?(?:[a-z]+|[a-z]*(?:[.#]-?[A-Za-z_][\w-]*)+)$/;
function namesIn(compound: string): string[] {
  const own = (compound.slice(compound.lastIndexOf("|") + 1).split(":")[0] || "").replace(/^\*/, ""); // (a `*` can only come first)
  const names: string[] = own.match(/[.#][^.#]+/g) || [];
  const tag = /^[^.#]+/.exec(own);
  if (tag && !/^(from|to)$/i.test(tag[0])) names.push(tag[0].toLowerCase()); // (a keyframe is no tag)
  return names;
}
function selectorsOf(prelude: string): Selector[] {
  const out: Selector[] = [];
  if (/[()[\]&@%"']/.test(prelude)) return [{ names: ["*"], above: [], exact: false }];
  const list = prelude.split(",").map((s) => s.replace(/^[ \t\r\n\f]+/, "").split(CSS_SPACE).filter((p) => p !== "").join(" "));
  const exact = list.every((s) => s.length < 1000 && EXACT.test(s)); // (one that cannot be read drops the whole rule)
  for (const sel of list) {
    // `<!--` and `-->` are nothing in a sheet. Compound, combinator, compound, …
    const parts = sel.split("<!--").join(" ").split("-->").join(" ").trim().split(/([ >+~]+)/);
    const names = namesIn(parts[parts.length - 1] || "");
    const above: string[][] = [];
    for (let k = 0; k + 2 < parts.length; k += 2) {
      if (/[+~]/.test(parts[k + 1] || "")) continue; // a sibling
      const of = namesIn(parts[k] || "");
      if (of.length) above.push(of);
    }
    out.push({ names: names.length ? names : ["*"], above, exact });
  }
  return out;
}

/**
 * What is wrong with what the elements draw once their references are followed, or null: a reference cycle, more than
 * `maxDrawn` elements after `<use>` expansion, or more than MAX_SVG_REFERENCED with everything else that is referenced.
 */
export function expansionProblem(els: readonly SvgElement[], sheets: readonly SvgSheet[], maxDrawn: number): string | null {
  const n = els.length;
  const locals = els.map((e) => localOf(e.name));
  const kids: number[][] = els.map(() => []);
  const holders: Holder[] = els.map(holder); // the elements', then the CSS blocks'
  const hrefs: Array<Set<string>> = els.map(() => new Set<string>());
  const ids = new Map<string, number[]>(); // an id → its holders
  let marked = false; // a mid marker is used somewhere
  let sheetVertices = 0;

  // The style sheets: each block's declarations, and by each selector (`keys`), the blocks.
  const keys = new Map<string, { names: string[]; above: string[][]; blocks: number[]; pass: number; set: number }>();
  const readSheet = ({ css, plain }: SvgSheet): void => {
    const top = holders.length;
    holders.push(holder());
    const open: number[] = [];
    const made: Array<[number, string]> = [[top, "*"]];
    const unsure = new Set<number>([top]);
    const formed = readCss(css, false, {
      open: (prelude, sure) => {
        // A rule in another (or in `@media`), and one that holds another, may not apply. A namespace changes them all.
        if (!sure || open.length) unsure.add(holders.length);
        if (open.length) unsure.add(open[open.length - 1] || 0); // (those above it were marked when it opened)
        if (/^\s*@(?!media|supports|font-face|(?:-webkit-)?keyframes)/i.test(prelude)) plain = false;
        open.push(holders.length);
        made.push([holders.length, prelude]);
        holders.push(holder());
      },
      close: () => { open.pop(); },
      decl: (prop, value, sure) => {
        const h = holders[open.length ? open[open.length - 1] || 0 : top];
        if (h) declare(h, prop, value, sure);
        if (prop === "d") sheetVertices = Math.max(sheetVertices, vertices(prop, value));
      },
    });
    for (const [b, prelude] of made) {
      const h = holders[b];
      if (!h) continue;
      const set = plain && formed && !unsure.has(b) ? h.set : 0;
      if (!h.refs.length && !h.pass && !set) continue;
      selectorsOf(prelude).forEach(({ names, above, exact }) => {
        const k = names.join(" ") + "|" + above.map((a) => a.join(" ")).join("|");
        const e = keys.get(k) || { names, above, blocks: [], pass: 0, set: 0 };
        if (e.blocks[e.blocks.length - 1] === b) return;
        e.blocks.push(b);
        e.pass |= h.pass;
        if (exact) e.set |= set;
        keys.set(k, e);
      });
    }
  };
  for (const css of sheets) readSheet(css);

  // The elements: ids, links, declarations (an attribute is one, `style` holds several).
  let odd = false; // a class or id some readers do not take as one: no rule surely applies
  const shapeText: Array<Array<[string, string]>> = els.map(() => []);
  for (let i = 0; i < n; i++) {
    const e = els[i], h = holders[i], links = hrefs[i], shape = shapeText[i];
    if (!e || !h || !links || !shape) continue;
    const up = kids[e.parent];
    if (up) up.push(i);
    const decl = (prop: string, value: string, sure: boolean): void => {
      if (prop === "d" || prop === "points") shape.push([prop, value]);
      else declare(h, prop, value, sure);
    };
    for (const [written, value] of e.attrs) {
      const name = written.toLowerCase();
      if (name === "id" || name === "xml:id") {
        const id = value.trim();
        if (written !== "id" || id !== value) odd = true;
        const list = ids.get(id);
        if (!list) ids.set(id, [i]); else if (list[list.length - 1] !== i) list.push(i);
      } else if (localOf(name) === "href") {
        if (locals[i] === "a") continue; // a link draws nothing
        const target = value.trim().slice(1);
        if (locals[i] === "use" && !target.trim()) return "holds a `<" + e.name + ">` of the whole drawing (`#`), which draws itself without end (point it at the id of an element that does not hold it)";
        for (const id of idsOf(target)) links.add(id);
      } else if (name === "style") {
        const before = h.set;
        if (!readCss(value, true, { open: () => {}, close: () => {}, decl }) || written !== name) h.set = before;
      } else if (name !== "class") decl(name, value, written === name);
      else if (written !== name || !ASCII.test(value)) odd = true;
    }
  }
  for (const h of holders) if (h.refs.some((r) => r.slot === MID)) marked = true;
  let mostVertices = 1;
  const vertexCount: number[] = els.map(() => 1);
  if (marked) {
    shapeText.forEach((list, i) => {
      let v = Math.max(1, sheetVertices);
      for (const [prop, value] of list) v = Math.max(v, vertices(prop, value));
      vertexCount[i] = v + 1; // (`marker` draws one at the start and one at the end of a lone point)
      mostVertices = Math.max(mostVertices, v + 1);
    });
  }

  // The names each element answers to in the sheets.
  const matches: Array<Array<{ node: number; pass: number; set: number }>> = els.map(() => []);
  const keyBase = holders.length * STRIDE;
  const keyBlocks: number[][] = [];
  if (keys.size) {
    interface Rule { node: number; pass: number; set: number; names: string[]; above: string[][] }
    const rulesBy = new Map<string, Rule[]>(); // by the first name each needs
    keys.forEach((k) => {
      const first = k.names[0] || "*";
      const list = rulesBy.get(first) || [];
      list.push({ node: keyBase + keyBlocks.length * STRIDE, pass: k.pass, set: odd ? 0 : k.set, names: k.names, above: k.above });
      rulesBy.set(first, list);
      keyBlocks.push(k.blocks);
    });
    const namesOf = els.map((e, i) => {
      const names = new Set<string>(["*", locals[i] || ""]);
      for (const [written, value] of e.attrs) {
        const name = written.toLowerCase();
        if (name === "class") for (const c of value.split(CSS_SPACE)) names.add("." + c);
        else if (name === "id" || name === "xml:id") names.add("#" + value).add("#" + value.trim());
      }
      return names;
    });
    const testsBy = new Map<string, number>();
    rulesBy.forEach((list, name) => { testsBy.set(name, list.reduce((sum, r) => sum + r.names.length, 0)); });
    let tests = 0;
    for (const names of namesOf) names.forEach((name) => { tests += testsBy.get(name) || 0; });
    if (tests <= MAX_SELECTOR_TESTS) {
      // For each compound asked of an ancestor: which elements have one that matches (a parent comes before its children).
      const under = new Map<string, Uint8Array>();
      let left = MAX_ANCESTOR_TESTS;
      let guessed = false;
      const hasAbove = (i: number, compound: string[]): boolean => {
        const k = compound.join(" ");
        let has = under.get(k);
        if (!has) {
          left -= n * compound.length;
          if (left < 0) { guessed = true; return true; }
          has = new Uint8Array(n);
          for (let j = 1; j < n; j++) {
            const p = (els[j] || { parent: 0 }).parent;
            const names = namesOf[p];
            if (has[p] || (names && compound.every((x) => names.has(x)))) has[j] = 1;
          }
          under.set(k, has);
        }
        return has[i] === 1;
      };
      namesOf.forEach((names, i) => names.forEach((name) => {
        for (const r of rulesBy.get(name) || []) if (r.names.every((x) => names.has(x)) && r.above.every((a) => hasAbove(i, a))) (matches[i] || []).push(r);
      }));
      if (guessed) for (const list of matches) for (let k = 0; k < list.length; k++) { const r = list[k]; if (r) list[k] = { node: r.node, pass: r.pass, set: 0 }; }
    } else {
      // Too many to tell apart: one node per first name, holding every block of its rules.
      const merged = new Map<string, Rule>();
      const blocksOf = keyBlocks.splice(0);
      rulesBy.forEach((list, name) => {
        const blocks = new Set<number>();
        let pass = 0;
        for (const r of list) { pass |= r.pass; for (const b of blocksOf[(r.node - keyBase) / STRIDE] || []) blocks.add(b); }
        merged.set(name, { node: keyBase + keyBlocks.length * STRIDE, pass, set: 0, names: [name], above: [] });
        keyBlocks.push(Array.from(blocks));
      });
      namesOf.forEach((names, i) => names.forEach((name) => { const r = merged.get(name); if (r) (matches[i] || []).push(r); }));
    }
  }

  // Ids: node `idBase + 2k` is what a link to it draws, `+ 1` what a `url()` to it does (nothing for a gradient or filter).
  const idBase = keyBase + keyBlocks.length * STRIDE;
  const idAt = new Map<string, number>();
  const idNames: string[] = [];
  const idHolders: number[][] = [];
  ids.forEach((list, name) => { idAt.set(name, idBase + idNames.length * 2); idNames.push(name); idHolders.push(list); });

  const total = idBase + idNames.length * 2;
  const cost = new Float64Array(total);
  const drawn = new Float64Array(total);
  const state = new Uint8Array(total); // 0 not seen, 1 being worked out, 2 done
  const painted = (i: number): boolean => { const l = locals[i] || ""; return !NOT_PAINTED.has(l) && l.slice(0, 2) !== "fe"; };
  const refNodes = (h: Holder | undefined, slot: number): number[] => {
    const out = new Set<number>();
    if (h) for (const r of h.refs) if (r.slot === slot) { const at = idAt.get(r.id); if (at !== undefined) out.add(at + 1); }
    return Array.from(out);
  };
  const linkNodes = (i: number): number[] => {
    const out: number[] = [];
    (hrefs[i] || new Set<string>()).forEach((id) => { const at = idAt.get(id); if (at !== undefined) out.push(at); });
    return out;
  };
  const needs = (node: number): number[] => {
    if (node >= idBase) {
      const k = node - idBase;
      const list = idHolders[k >> 1] || [];
      return (k & 1 ? list.filter((i) => !FREE.has(locals[i] || "")) : list).map((i) => i * STRIDE);
    }
    const slot = node % STRIDE;
    if (node >= keyBase) return (keyBlocks[(node - keyBase - slot) / STRIDE] || []).map((b) => b * STRIDE + slot);
    const i = (node - slot) / STRIDE;
    const h = holders[i];
    if (slot) {
      const out = refNodes(h, slot);
      if (i >= n || !h) return out; // a CSS block
      let pass = h.pass, set = h.set;
      for (const k of matches[i] || []) { out.push(k.node + slot); pass |= k.pass; set |= k.set; }
      const parent = (els[i] || { parent: -1 }).parent;
      const bit = 1 << slot;
      if (parent >= 0 && (pass & bit || (slot <= OTHER && !(set & bit)))) out.push(parent * STRIDE + slot);
      return out;
    }
    const out = (kids[i] || []).map((k) => k * STRIDE).concat(linkNodes(i), node + CLIP, node + MASK, node + OWN);
    if (painted(i)) for (let s = FILL; s <= OTHER; s++) out.push(node + s);
    return out;
  };
  const finish = (node: number, deps: readonly number[]): void => {
    const at = (x: number): number => cost[x] || 0;
    let c = 0, d = 0;
    if (node >= idBase) for (const x of deps) { c = Math.max(c, at(x)); d = Math.max(d, drawn[x] || 0); }
    else if (node >= n * STRIDE || node % STRIDE) {
      // A block's own references add up; of the blocks and the parent that could give one property, one does.
      const block = node >= n * STRIDE && node < keyBase;
      const own = block ? deps.length : node < n * STRIDE ? refNodes(holders[(node - (node % STRIDE)) / STRIDE], node % STRIDE).length : 0;
      let most = 0;
      deps.forEach((x, k) => { if (k < own || adds(node % STRIDE)) c += at(x); else most = Math.max(most, at(x)); });
      c = Math.max(c, most);
    }
    else {
      const i = node / STRIDE;
      let links = 0;
      for (const x of linkNodes(i)) { links += at(x); if (locals[i] === "use") d += drawn[x] || 0; }
      d += 1;
      for (const k of kids[i] || []) { c += at(k * STRIDE); if (!HIDDEN.has(((els[k] || { name: "" }).name.split(":").pop() || ""))) d += drawn[k * STRIDE] || 0; }
      c += at(node + CLIP) + at(node + MASK) + at(node + OWN);
      if (!painted(i)) c += 1 + links;
      else {
        // What is copied or marked takes this element's paint (inherited, or `context-fill`), so the two multiply.
        const paint = 1 + at(node + FILL) + at(node + STROKE) + at(node + OTHER);
        const ends = at(node + START) + at(node + END), mid = at(node + MID);
        c += locals[i] === "use" ? (1 + links) * (paint + ends + mid * mostVertices) : (1 + links + ends + mid * (vertexCount[i] || 1)) * paint;
      }
    }
    cost[node] = Math.min(c, CAP);
    drawn[node] = Math.min(d, CAP);
    state[node] = 2;
  };

  const stack: Array<{ node: number; deps: number[]; next: number }> = [{ node: 0, deps: needs(0), next: 0 }];
  state[0] = 1;
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (!top) break;
    const dep = top.deps[top.next++];
    if (dep === undefined) { finish(top.node, top.deps); stack.pop(); continue; }
    if (state[dep] === 2) continue;
    if (state[dep] === 1) {
      let id = "";
      for (let k = stack.length - 1; k >= 0; k--) {
        const node = (stack[k] || top).node;
        if (node >= idBase) { id = idNames[(node - idBase) >> 1] || ""; break; }
        if (node === dep) break;
      }
      if (!id && dep >= idBase) id = idNames[(dep - idBase) >> 1] || "";
      return "holds a reference cycle: `#" + (id.length > 40 ? id.slice(0, 40) + "…" : id) + "` is drawn inside itself (point the `<use>`, link or `url(#…)` at an element that does not hold it" + (keys.size ? "; if only a style rule makes it look so, put its paint on the elements themselves" : "") + ")";
    }
    state[dep] = 1;
    stack.push({ node: dep, deps: needs(dep), next: 0 });
  }
  if ((drawn[0] || 0) > maxDrawn) return "draws more than " + maxDrawn + " elements once every `<use>` is expanded (use fewer copies, or split the drawing)";
  if ((cost[0] || 0) > MAX_SVG_REFERENCED) return "draws more than " + MAX_SVG_REFERENCED + " elements once every reference is followed (its copies, patterns, masks, clips and markers repeat each other: use fewer, or flatten them)";
  return null;
}

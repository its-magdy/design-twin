// built-names.ts — custom properties whose name Sass or Less puts together (`--color-#{$name}`, `--color-@{name}`): which
// names such a declaration can make. No compiler: a hole stands for a word WRITTEN in what feeds its variable — the
// map or list of the loop around it, the arguments its mixin is called with, or the variable's own value, followed through
// other variables. Same-named variables of two files, and all calls of one mixin, are read together. What only running the code would tell (a function's result, joined strings, a Less counter) is not known.
import { extOf, isSourceFile, scanText, withoutStrings } from "./code-scanner.ts";
import type { FileText } from "./code-scanner.ts";
import { getOrInit } from "./map-util.ts";
import { NAME_CHAR } from "./token-naming.ts";

/** A name put together in the source: its spelling there (`--color-#{$name}`) and the file. */
export interface BuiltName { name: string; rel: string }
export interface BuiltNames {
  /** can a built name make `prop` (lower-cased) out of words written in the project? */
  makes: (prop: string) => boolean;
  /** the built name `prop` has the shape of, whatever its holes stand for */
  like: (prop: string) => BuiltName | undefined;
}

type Heads = readonly string[]; // the heads of the blocks around a place, outermost first
interface Source { text: string; heads: Heads }
// What a loop gives its variable: a map's keys, its values, or the thing itself.
interface Bound extends Source { of?: "key" | "value" }
// `level` 0 asks for every word of the text; 1 for the keys of the map it is, 2 for those of the maps in that one, …
interface Asked extends Source { level: number }
interface Built extends BuiltName { parts: string[]; heads: Heads }

const isPreprocessed = (rel: string): boolean => ["scss", "sass", "less"].includes(extOf(rel));
const HOLE = /(#\{[^{}]*\}|@\{[^{}]*\})/, PROPERTY = /^\s*(--(?:[\w-]|[^\x00-\x7f]|[#@]\{[^{}]*\})+)\s*:/;
// Sass reads `$my_name` and `$my-name` as one variable.
const varName = (v: string): string => (v.startsWith("$") ? v.replace(/_/g, "-") : v.replace(/[{}]/g, "")).toLowerCase();
const VARIABLE = new RegExp(String.raw`(?<!\w)(?:\$${NAME_CHAR}+|@\{${NAME_CHAR}+\}|@${NAME_CHAR}+)`, "g");
const TIMES = new RegExp(String.raw`^#\{\s*\$${NAME_CHAR}+\s*\*\s*(\d+)\s*\}$`); // `#{$i * 100}`
const variablesIn = (text: string): string[] => (text.match(VARIABLE) ?? []).map(varName);

// Indented Sass as SCSS: with the braces and semicolons it leaves out, and `=tok(…)`, `+tok(…)` spelled out. An open bracket carries a line on.
function braced(text: string): string {
  const lines = text.split("\n").filter((l) => l.trim());
  const open: number[] = [];
  let out = "", depth = 0;
  lines.forEach((line, i) => {
    const indentOf = (l: string | undefined): number => (l ?? "").search(/\S|$/);
    const indent = indentOf(line), next = indentOf(lines[i + 1]);
    out += depth ? line : line.replace(/^(\s*)=\s*(?=[\w-])/, "$1@mixin ").replace(/^(\s*)\+\s*(?=[\w-])/, "$1@include ");
    for (const c of withoutStrings(line)) depth = Math.max(0, depth + (c === "(" ? 1 : c === ")" ? -1 : 0));
    if (depth) { out += "\n"; return; }
    if (next > indent) { out += " {\n"; open.push(indent); return; }
    out += ";\n";
    while (open.length && (open.at(-1) ?? 0) >= next) { out += "}\n"; open.pop(); }
  });
  return out;
}

// The text split at `separator`, but not inside a bracket or a string.
function splitTop(text: string, separator: string): string[] {
  const out: string[] = [], bare = withoutStrings(text);
  let depth = 0, from = 0;
  for (let i = 0; i < bare.length; i++) {
    const c = bare.charAt(i);
    if ("({[".includes(c)) depth++;
    else if (")}]".includes(c)) depth--;
    else if (c === separator && depth === 0) { out.push(text.slice(from, i)); from = i + 1; }
  }
  return [...out, text.slice(from)];
}
// The arguments (or parameters) of the bracket that opens at `open`; Less separates them with `;` when there is one.
function argumentsAt(text: string, open: number): string[] {
  const bare = withoutStrings(text);
  let depth = 0, end = open;
  for (; end < bare.length; end++) if ((depth += bare.charAt(end) === "(" ? 1 : bare.charAt(end) === ")" ? -1 : 0) === 0) break;
  const inside = text.slice(open + 1, end), byLess = splitTop(inside, ";");
  return byLess.length > 1 ? byLess : splitTop(inside, ",");
}
const ASSIGNED = new RegExp(String.raw`^\s*([$@]${NAME_CHAR}+)\s*:([^]*)$`), LESS_MAP = new RegExp(String.raw`^\s*@${NAME_CHAR}+\s*:\s*$`), FOR = new RegExp(String.raw`^\s*@for\s+(\$${NAME_CHAR}+)\s+from\s+(\d+)\s+(through|to)\s+(\d+)\s*$`);
// What readValue goes through: an empty string, a word, a variable, a bracket, a comma.
const PARTS = new RegExp(String.raw`""|''|(?<![\w$@.#!\u0080-\uffff-])${NAME_CHAR}{1,200}(?![\w(.\u0080-\uffff-])|${VARIABLE.source}|[#@]\{|[(){}[\],]`, "g");

// Maps nested deeper than this are not followed: a mixin that calls itself with a map's values would ask one level more each time.
const DEEPEST = 8;
// `($colors)` is `$colors`: brackets around the whole of a text that is neither a map nor a list.
function unwrapped(text: string): string {
  const t = text.trim(), inside = t.slice(1, -1);
  return t.startsWith("(") && t.endsWith(")") && argumentsAt(t, 0).join().length === inside.length && [":", ","].every((c) => splitTop(inside, c).length === 1) ? unwrapped(inside) : t;
}
// The words of a value that answer `level` (see Asked), and the variables to follow, each with the level to ask of it.
function readValue(whole: string, level: number): { words: string[]; variables: Array<{ name: string; level: number }> } {
  const text = level ? unwrapped(whole) : whole;
  const all: string[] = [], keys: string[] = [], variables: Array<{ name: string; level: number }> = [];
  // the open brackets. `call`: a function's or a lookup's (`@map[key]`). `skip`: the levels `map.get($m, a, b)` goes down; `past`: its first argument is read
  const stack: Array<{ map: boolean; call: boolean; skip: number; past: boolean }> = [];
  let depth = 0, keyed = false;
  for (const m of text.matchAll(PARTS)) {
    const t = m[0], end = m.index + t.length;
    if (t === ",") { const top = stack.at(-1); if (top?.skip) top.past = true; continue; }
    if (t === ")" || t === "}" || t === "]") { if (stack.pop()?.map) depth--; continue; }
    if (t === "(" || t === "[" || t.endsWith("{")) {
      const call = (t === "(" || t === "[") && /[\w}\]-]/.test(text.charAt(m.index - 1)), map = !call && t !== "[" && t.length === 1;
      const get = t === "(" && call && /\bmap[.-]get$/.test(text.slice(Math.max(0, m.index - 8), m.index));
      stack.push({ map, call, skip: get ? argumentsAt(text, m.index).filter((a) => a.trim()).length - 1 : t === "[" && call ? 1 : 0, past: t === "[" && call });
      if (map) depth++;
      continue;
    }
    if (level && stack.some((b) => b.past)) continue; // the key that is looked up, not one of the names
    const isKey = /^\}?["']?\s*:/.test(text.slice(end, end + 20));
    if (/^[$@]/.test(t)) {
      const down = stack.reduce((n, b) => n + b.skip, 0) + (/^(?:\[[^[\]]*\])*/.exec(text.slice(end, end + 500))?.[0].split("[").length ?? 1) - 1; // Less: `@themes[light][text]`
      if (level === 0) variables.push({ name: varName(t), level: 0 });
      else if (isKey) { if (depth === level && !/^@\w/.test(t)) variables.push({ name: varName(t), level: 0 }); }
      else if (level > depth) variables.push({ name: varName(t), level: level - depth + down });
      continue;
    }
    const word = t.replace(/^(?:""|'')$/, "").toLowerCase();
    if (!level || !stack.some((b) => b.call)) all.push(word);
    keyed ||= isKey;
    if (isKey && depth === level) keys.push(word);
  }
  // a list of pairs, `(brand, #123), (accent, #456)`, has no keys: every word in it counts
  return { words: level === 0 || !keyed ? all : keys, variables: variables.filter((v) => v.level <= DEEPEST) };
}

// One file, read once: every statement (up to its `;`) and block head, each with the heads around it.
function statementsOf(text: string, visit: (statement: string, heads: Heads, body: boolean) => void): void {
  const bare = withoutStrings(text);
  const stack: Array<{ from: number; parens: number; heads: Heads; map: boolean }> = [{ from: 0, parens: 0, heads: [], map: false }];
  for (let i = 0; i <= bare.length; i++) {
    const c = bare.charAt(i), top = stack.at(-1);
    if (!top) return;
    if ((c === "#" || c === "@") && bare.charAt(i + 1) === "{") { const end = bare.indexOf("}", i); i = end < 0 ? bare.length : end; continue; }
    if (c === "(") top.parens++;
    else if (c === ")") top.parens = Math.max(0, top.parens - 1);
    else if (c === "{") {
      const head = text.slice(top.from, i), map = LESS_MAP.test(head); // a Less map, `@colors: { … }`: a value
      if (!map) visit(head, top.heads, true);
      stack.push({ from: i + 1, parens: 0, heads: map ? top.heads : [...top.heads, head], map });
    } else if (c === ";" || c === "}" || c === "") {
      if (c === ";" && top.parens) continue;
      visit(text.slice(top.from, i), top.heads, false);
      top.from = i + 1;
      if (c !== "}" || stack.length < 2) continue;
      stack.pop();
      const outer = stack.at(-1);
      if (!outer || outer.parens) continue; // `each(@colors, { … })`: still in its statement
      if (top.map) visit(text.slice(outer.from, i), outer.heads, false);
      outer.from = i + 1;
    }
  }
}

/** The names Sass and Less files put together. `files` may hold any file; the others are not read. */
export function builtCustomProps(files: readonly FileText[]): BuiltNames {
  const built: Built[] = [], values = new Map<string, Source[]>(), calls = new Map<string, Source[]>();
  const sources = [...new Map(files.filter((f) => isPreprocessed(f.rel) && isSourceFile(f.rel)).map((f) => [f.rel, f])).values()];
  if (!sources.some((f) => /(?<![\w-])--(?:[\w-]|[^\x00-\x7f])*[#@]\{/.test(f.text))) return { makes: () => false, like: () => undefined };
  for (const f of sources) {
    const code = scanText(f.rel, f.text), less = extOf(f.rel) === "less";
    statementsOf(extOf(f.rel) === "sass" ? braced(code) : code, (statement, heads, body) => {
      const name = PROPERTY.exec(statement)?.[1];
      if (name?.includes("{")) built.push({ name, rel: f.rel, parts: name.split(HOLE), heads });
      const own = ASSIGNED.exec(statement);
      if (own?.[1] !== undefined) getOrInit(values, varName(own[1]), () => []).push({ text: own[2] ?? "", heads });
      const configured = /@(?:use|forward)\b[^(]*\bwith\s*\(/.exec(statement);
      if (configured) for (const a of argumentsAt(statement, configured[0].length - 1)) {
        const set = ASSIGNED.exec(a);
        if (set?.[1] !== undefined) getOrInit(values, varName(set[1]), () => []).push({ text: set[2] ?? "", heads });
      }
      const call = less ? (body ? null : /^[^:({]*[.#]([\w-]+)\s*\(/.exec(statement)) : /^\s*@include\s+(?:[\w-]+\.)?([\w-]+)\s*\(/.exec(statement);
      if (call?.[1] !== undefined) getOrInit(calls, call[1].toLowerCase(), () => []).push({ text: statement.slice(call[0].length - 1), heads });
    });
  }

  // What the block `head` gives the variable: null when it does not bind it.
  const boundBy = (head: string, variable: string, outer: Heads): Bound[] | null => {
    const loop = /^\s*@each\s+([^]*?)\s+in\s([^]*)$/.exec(head);
    if (loop) {
      const at = variablesIn(loop[1] ?? "").indexOf(variable);
      if (at < 0) return null;
      const list: Source = { text: loop[2] ?? "", heads: outer };
      return [(loop[1] ?? "").includes(",") ? { ...list, of: at === 0 ? "key" : "value" } : list];
    }
    const count = FOR.exec(head);
    if (count) {
      if (varName(count[1] ?? "") !== variable) return null;
      const a = Number(count[2]), b = Number(count[4]), step = a <= b ? 1 : -1, n = Math.min(1000, Math.abs(b - a) + (count[3] === "through" ? 1 : 0));
      return [{ text: Array.from({ length: n }, (_, i) => a + i * step).join(" "), heads: [] }];
    }
    const each = /^\s*each\s*\(/.exec(head);
    if (each) {
      const [list = "", ...rest] = argumentsAt(head, each[0].length - 1), named = variablesIn(rest.join());
      const at = (named.length ? named : ["@value", "@key", "@index"]).indexOf(variable);
      return at < 0 ? null : at === 2 ? [] : [{ text: list, heads: outer, of: at === 1 ? "key" : "value" }];
    }
    const mixin = /^\s*(?:@mixin\s+|[.#])([\w-]+)\s*\(/.exec(head);
    if (!mixin) return null;
    const params = argumentsAt(head, mixin[0].length - 1), at = params.findIndex((p) => variablesIn(p)[0] === variable);
    if (at < 0) return null;
    const param = params[at] ?? "", out: Bound[] = [{ text: ASSIGNED.exec(param)?.[2] ?? "", heads: outer }];
    for (const call of calls.get((mixin[1] ?? "").toLowerCase()) ?? []) {
      const given = argumentsAt(call.text, 0), named = given.map((a) => ASSIGNED.exec(a)).find((m) => m?.[1] !== undefined && varName(m[1]) === variable);
      const positional = (param.includes("...") ? given.slice(at) : given.slice(at, at + 1)).filter((a) => !ASSIGNED.test(a));
      for (const text of named ? [named[2] ?? ""] : positional) out.push({ text, heads: call.heads });
    }
    return out;
  };

  // Every word that can stand in `hole`, lower-cased ("" for an empty string).
  const wordsOf = (hole: string, around: Heads): Set<string> => {
    const words = new Set<string>(), seen = new Map<Heads, Set<string>>();
    const queue: Asked[] = [{ text: hole.startsWith("@") ? hole : hole.slice(2, -1), heads: around, level: 0 }];
    for (let q = queue.pop(); q; q = queue.pop()) {
      const level = q.level || (/\bmap[.-]keys\(/.test(q.text) ? 1 : 0), read = readValue(q.text, level);
      for (const w of read.words) words.add(w);
      for (const v of read.variables) {
        const asked = getOrInit(seen, q.heads, () => new Set<string>()), id = `${v.name}:${v.level}`;
        if (asked.has(id)) continue;
        asked.add(id);
        let from: Bound[] | null = null;
        for (let i = q.heads.length - 1; i >= 0 && !from; i--) from = boundBy(q.heads[i] ?? "", v.name, q.heads.slice(0, i));
        if (!from) { for (const s of values.get(v.name) ?? []) queue.push({ ...s, level: v.level }); continue; }
        for (const s of from) queue.push({ text: s.text, heads: s.heads, level: s.of === "key" ? 1 : s.of === "value" && v.level ? v.level + 1 : v.level });
      }
    }
    const times = TIMES.exec(hole)?.[1]; // `#{$i * 100}`
    return times === undefined ? words : new Set([...words].filter((w) => /^\d+$/.test(w)).map((w) => String(Number(w) * Number(times))));
  };

  // Does `prop` fit the parts, a hole taking what `fits` allows? Every end reachable so far is kept, so no part is tried twice.
  const matches = (b: Built, prop: string, fits: (part: string, text: string) => boolean): boolean => {
    let ends = new Set([0]);
    b.parts.forEach((part, i) => {
      const next = new Set<number>();
      for (const at of ends) {
        if (i % 2 === 0) { if (prop.startsWith(part.toLowerCase(), at)) next.add(at + part.length); }
        else for (let end = at; end <= prop.length; end++) if (fits(part, prop.slice(at, end))) next.add(end);
      }
      ends = next;
    });
    return ends.has(prop.length);
  };
  const known = new Map<Built, Map<string, Set<string>>>();
  return {
    makes: (prop) => built.some((b) => matches(b, prop, (hole, text) => getOrInit(getOrInit(known, b, () => new Map<string, Set<string>>()), hole, () => wordsOf(hole, b.heads)).has(text))),
    like: (prop) => built.find((b) => matches(b, prop, (_, text) => text !== "")),
  };
}

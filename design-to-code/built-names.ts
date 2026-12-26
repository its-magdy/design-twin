// built-names.ts — custom properties whose name Sass or Less puts together (`--color-#{$name}`, `--color-@{name}`): which
// names such a declaration can make. No compiler: a hole stands for a word WRITTEN in what feeds its variable — the
// map or list of the loop around it, the arguments its mixin is called with, or the variable's own value, followed through
// other variables. What only running the code would tell (a function's result, joined strings, a Less counter) is not known.
import { extOf, isSourceFile, scanText, withoutStrings } from "./code-scanner.ts";
import type { FileText } from "./code-scanner.ts";
import { getOrInit } from "./map-util.ts";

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
interface Built extends BuiltName { parts: string[]; heads: Heads }

const isPreprocessed = (rel: string): boolean => ["scss", "sass", "less"].includes(extOf(rel));
const HOLE = /(#\{[^{}]*\}|@\{[^{}]*\})/, PROPERTY = /^\s*(--(?:[\w-]|[#@]\{[^{}]*\})+)\s*:/;
// Sass reads `$my_name` and `$my-name` as one variable.
const varName = (v: string): string => (v.startsWith("$") ? v.replace(/_/g, "-") : v.replace(/[{}]/g, "")).toLowerCase();
const VARIABLE = /(?<!\w)(?:\$[\w-]+|@\{[\w-]+\}|@[\w-]+)/g;
const variablesIn = (text: string): string[] => (text.match(VARIABLE) ?? []).map(varName);

// Indented Sass with the braces and semicolons it leaves out. An open bracket carries a line on.
function braced(text: string): string {
  const lines = text.split("\n").filter((l) => l.trim());
  const open: number[] = [];
  let out = "", depth = 0;
  lines.forEach((line, i) => {
    const indentOf = (l: string | undefined): number => (l ?? "").search(/\S|$/);
    const indent = indentOf(line), next = indentOf(lines[i + 1]);
    out += line;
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
const ASSIGNED = /^\s*([$@][\w-]+)\s*:([^]*)$/;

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
      const head = text.slice(top.from, i), map = /^\s*@[\w-]+\s*:\s*$/.test(head); // a Less map, `@colors: { … }`: a value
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
  if (!sources.some((f) => /(?<![\w-])--[\w-]*[#@]\{/.test(f.text))) return { makes: () => false, like: () => undefined };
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

  // What the block `head` gives the variable: null when it does not bind it. `keys`: a map's keys only.
  const boundBy = (head: string, variable: string, outer: Heads): Array<Source & { keys: boolean }> | null => {
    const loop = /^\s*@each\s+([^]*?)\s+in\s([^]*)$/.exec(head);
    if (loop) {
      const at = variablesIn(loop[1] ?? "").indexOf(variable);
      return at < 0 ? null : [{ text: loop[2] ?? "", heads: outer, keys: at === 0 && (loop[1] ?? "").includes(",") }];
    }
    const count = /^\s*@for\s+(\$[\w-]+)\s+from\s+(\d+)\s+(through|to)\s+(\d+)\s*$/.exec(head);
    if (count) {
      if (varName(count[1] ?? "") !== variable) return null;
      const a = Number(count[2]), b = Number(count[4]), step = a <= b ? 1 : -1, n = Math.min(1000, Math.abs(b - a) + (count[3] === "through" ? 1 : 0));
      return [{ text: Array.from({ length: n }, (_, i) => a + i * step).join(" "), heads: [], keys: false }];
    }
    const each = /^\s*each\s*\(/.exec(head);
    if (each) {
      const [list = "", ...rest] = argumentsAt(head, each[0].length - 1), named = variablesIn(rest.join());
      const at = (named.length ? named : ["@value", "@key", "@index"]).indexOf(variable);
      return at < 0 ? null : at === 2 ? [] : [{ text: list, heads: outer, keys: at === 1 }];
    }
    const mixin = /^\s*(?:@mixin\s+|[.#])([\w-]+)\s*\(/.exec(head);
    if (!mixin) return null;
    const params = argumentsAt(head, mixin[0].length - 1), at = params.findIndex((p) => variablesIn(p)[0] === variable);
    if (at < 0) return null;
    const param = params[at] ?? "", out = [{ text: ASSIGNED.exec(param)?.[2] ?? "", heads: outer, keys: false }];
    for (const call of calls.get((mixin[1] ?? "").toLowerCase()) ?? []) {
      const given = argumentsAt(call.text, 0), named = given.map((a) => ASSIGNED.exec(a)).find((m) => m?.[1] !== undefined && varName(m[1]) === variable);
      const positional = (param.includes("...") ? given.slice(at) : given.slice(at, at + 1)).filter((a) => !ASSIGNED.test(a));
      for (const text of named ? [named[2] ?? ""] : positional) out.push({ text, heads: call.heads, keys: false });
    }
    return out;
  };

  // Every word that can stand in `hole`, lower-cased ("" for an empty string).
  const wordsOf = (hole: string, around: Heads): Set<string> => {
    const words = new Set<string>(), seen = new Map<Heads, Set<string>>();
    const queue: Array<Source & { keys: boolean }> = [{ text: hole.startsWith("@") ? hole : hole.slice(2, -1), heads: around, keys: false }];
    for (let q = queue.pop(); q; q = queue.pop()) {
      const keys = q.keys || /\bmap[.-]keys\(/.test(q.text), found: string[] = [], keyed: string[] = [];
      for (const m of q.text.matchAll(/""|''|(?<![\w$@.#!{-])[\w-]{1,200}(?![\w(.-])/g)) {
        const word = m[0].replace(/^(?:""|'')$/, "").toLowerCase();
        (/^["']?\s*:/.test(q.text.slice(m.index + m[0].length, m.index + m[0].length + 20)) ? keyed : found).push(word);
      }
      for (const w of keys && keyed.length ? keyed : [...found, ...keyed]) words.add(w);
      for (const v of variablesIn(q.text)) {
        const asked = getOrInit(seen, q.heads, () => new Set<string>()), id = `${v}${keys ? ":" : ""}`;
        if (asked.has(id)) continue;
        asked.add(id);
        let from: Array<Source & { keys: boolean }> | null = null;
        for (let i = q.heads.length - 1; i >= 0 && !from; i--) from = boundBy(q.heads[i] ?? "", v, q.heads.slice(0, i));
        for (const s of from ?? values.get(v) ?? []) queue.push({ text: s.text, heads: s.heads, keys: keys || ("keys" in s && s.keys === true) });
      }
    }
    const times = /^#\{\s*\$[\w-]+\s*\*\s*(\d+)\s*\}$/.exec(hole)?.[1]; // `#{$i * 100}`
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

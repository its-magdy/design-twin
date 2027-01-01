// token-renames.ts — what the tokens command says when a run replaces a file whose tokens had another name. Up to 0.4.0 a
// character outside ASCII was folded away in every name (`Größe/klein` was `--Gr--e-klein`, `颜色/主要` was `token`); a run
// over such a file renames what the project's code uses, so every old name is given with its new one.
//
// tokens.ts names each file's tokens twice, as they are and under withNamesBefore() (token-naming.ts), in one order. Here
// the old names are looked for in the file being replaced: a run that renames nothing there says nothing.
//
// Pure: no file system.
import { commentText } from "./tokens-core.ts";
import { getOrInit } from "./map-util.ts";
import { CUSTOM_PROPERTY, isRespelled } from "./token-naming.ts";

/** What one thing is called in a file. `word`: how the file spells it, where the code reads it through something else
 *  (`farbenTokens.primary` is `primary` in the file). `also`: other spellings an earlier run may have given it, best first
 *  (another set of names can have met there). `commented`: its line in the file says its Figma name. `inUse`: a name this
 *  version keeps for something the list never renames (the type the text or effect styles are in, with or without
 *  styles): it is no rename itself, and only says that the name is another thing's now. */
export interface NameRow { figma: string; name: string; word?: string; also?: readonly string[]; commented?: boolean; inUse?: boolean }
/** The rows of one file, one per thing, in an order that no name decides; null: the file has none for it. */
export type NameRows = ReadonlyArray<NameRow | null>;
export type NamesFile = "css" | "native" | "resolver";
/** Every name in a file, with what the file says of it: the values a CSS property is given, in order; the comments on the
 *  line that declares a native name, or on the line above (also under `Type.name`, for the type it is declared in). */
export type FileNames = ReadonlyMap<string, readonly string[]>;

const CSS_WORDS = new RegExp(String.raw`${CUSTOM_PROPERTY}|(?<=\[)data-theme[\w-]*`, "g"), CSS_VALUE = /\s*:([^;}]*)/y;
const NATIVE_WORDS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|\n|[A-Za-z_]\w*/g;
/** The names in a generated file's code: comments (they hold Figma's names) and strings left out. */
export function namesIn(text: string, kind: NamesFile): FileNames {
  const out = new Map<string, string[]>();
  const of = (name: string): string[] => getOrInit(out, name, () => []);
  if (kind === "resolver") {
    for (const m of text.matchAll(/"(tokens\/[^"\n]+)"/g)) of(m[1] ?? "");
  } else if (kind === "css") {
    const code = text.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"/g, (m) => (m.startsWith("/*") ? " " : m));
    const bare = code.replace(/"(?:[^"\\\n]|\\.)*"/g, (m) => " ".repeat(m.length)); // the same length: a value is read from `code`
    for (const m of bare.matchAll(CSS_WORDS)) {
      const said = of(m[0]), end = CSS_VALUE.lastIndex = m.index + m[0].length, value = CSS_VALUE.exec(bare);
      if (value) said.push(code.slice(end, end + value[0].length).trim().slice(1).trim());
    }
  } else {
    let code = false, declared: string | null = null, above: string | null = null; // of the line
    // A member's comment is also under the type it is in (`KitTokens.token`): two types can each have a member of one name.
    // The type is a word of the last line that is not indented, whichever of them it is.
    let top = false, around: string[] = [];
    const say = (name: string, c: string): void => { for (const key of [name, ...around.map((a) => `${a}.${name}`)]) of(key).push(c); };
    for (const { 0: t, index } of text.matchAll(NATIVE_WORDS)) {
      if (t.startsWith("/")) { const c = t.replace(/^\/[/*]+|\*\/$/g, "").trim(); if (!code) above = c; else if (declared !== null) say(declared, c); }
      else if (t === "\n") { if (code) above = null; code = top = false; declared = null; }
      else if (!t.startsWith('"')) {
        of(t);
        if (!code && (index === 0 || text[index - 1] === "\n")) { top = true; around = []; }
        if (top) around.push(t);
        code = true;
        if (declared === null && /^ ?[:=;]/.test(text.slice(index + t.length, index + t.length + 2))) { declared = t; if (above !== null) say(t, above); }
      }
    }
  }
  return out;
}

/** What one old name is now. Several names: it stood for several things. `figma`: every thing with that new name.
 *  `reused`: the old name is another thing's now. */
export interface Rename { from: string; now: Array<{ to: string; figma: string[] }>; reused: boolean }
/** Groups in an order in which they can be replaced: no new name is an old one still to come. Those in ONE group take each
 *  other's names, so no order is safe for them. */
export type Renames = Rename[][];

const wordOf = (r: NameRow): string => r.word ?? r.name;
/** What a comment has after the Figma name: nothing, what an effect style is, or the notes on a text style (tokens-native.ts). */
const NOTED = /^(?:$| — (?:drop shadows|inner shadows|layer blur|background blur)$| · (?:"|Figma case: |Figma decoration: |not part of a text style: ))/;
/** The types a member can be under in a file by one of its names, each with its dot: the type of that name, and the type
 *  of that name when the code reads it through an object (React Native's `kitTokens` is declared in `interface KitTokens`). */
const typesAround = (x: NameRow): string[] => {
  const type = x.name.slice(0, x.name.length - wordOf(x).length);
  return [type, type.charAt(0).toUpperCase() + type.slice(1)];
};
/** What `before` calls the things of the file `old` that `now` calls otherwise in `text`. `sameCatalog`: `old` was made from the
 *  catalog the rows are of, so it has the names of one set or of the other. */
export function renamesOf(before: NameRows, now: NameRows, old: FileNames, text: FileNames, sameCatalog = false): Renames {
  const rows = now.flatMap((n, i) => { const b = before[i]; return n && b && !n.inUse && text.has(wordOf(n)) ? [{ b, n, changed: b.name !== n.name }] : []; });
  // Names that are things' with no row of their own (NameRow.inUse), in the file or not: a file of this version whose
  // styles are all gone since had its styles' type under that name all the same.
  const inUse = new Set(now.flatMap((n) => (n && n.inUse ? [wordOf(n)] : [])));
  /** Every name the earlier version gave: a file that has one of them need not be a file of this version. */
  const earlierWords = new Set(before.flatMap((b) => (b ? [wordOf(b)] : [])));
  type Row = (typeof rows)[number];
  const changed = rows.filter((r) => r.changed);
  /** Does the old file say of `word` what is true of this row's thing? */
  const isOf = (r: Row, word: string): boolean => {
    if (!r.n.commented) { const said = old.get(word)?.[0]; return said !== undefined && said === text.get(wordOf(r.n))?.[0]; }
    const name = commentText(r.n.figma).trim();
    // The comments on that member of its own type; no other type's member of that name. A type's name now can be the name
    // another type had, so each name is read under the type of its own set: its name now under the type's name now, a
    // name it had under the name the type had.
    const types = [...(word === wordOf(r.n) ? typesAround(r.n) : []), ...(word !== wordOf(r.n) || word === wordOf(r.b) ? typesAround(r.b) : [])];
    return types.some((type) => (old.get(type + word) ?? []).some((c) => c.startsWith(name) && NOTED.test(c.slice(name.length))));
  };
  // (the catalog's hash is the same in any order, and a name with a comment can depend on the order: its comment has to be there)
  if (sameCatalog && changed.every((r) => old.has(wordOf(r.n)) && (!r.n.commented || isOf(r, wordOf(r.n))))) return [];
  // Another catalog: a name of the old file can be a thing's that was the only one there, and is now also what an added one
  // was called before. Only what the file shows counts: whose value or comment it has, and whose old name is there too. An
  // English name has the same letters in both sets, so it never shows by itself that the file is an old one.
  const spellings = (r: Row): string[] => [wordOf(r.b), ...(sameCatalog && !r.n.commented ? [] : r.b.also ?? [])];
  const owners = new Map<string, Row[]>(), called = new Map<string, Set<Row>>(), together = new Map<string, Row[]>();
  for (const r of rows) {
    getOrInit(owners, wordOf(r.n), () => []).push(r);
    for (const x of [wordOf(r.n), ...spellings(r)]) getOrInit(called, x, () => new Set<Row>()).add(r);
    if (r.n.commented) getOrInit(together, r.b.name, () => []).push(r);
  }
  const theirs = new Map<string, Row[]>(); // the things that have or had a name, and that the old file can mean by it
  const meant = (word: string): Row[] => getOrInit(theirs, word, () => [...(called.get(word) ?? [])].filter((o) => isOf(o, word)));
  // A name with a comment: the old file says whose it was. Tokens that were equal in every mode were written once, under the
  // comment of the first, so one that the file names nowhere had the name of the one it is written with.
  const written = (r: Row, word: string): boolean => isOf(r, word)
    || (![wordOf(r.n), ...spellings(r)].some((x) => x !== word && isOf(r, x)) && meant(word).some((o) => o !== r && o.b.name === r.b.name));
  /** …and it is the earlier version's name when one of those written under it is spelled another way now. In another
   *  catalog the one whose comment it has: one that the file names nowhere can be a token added since. */
  const earlier = (r: Row, word: string): boolean => (together.get(r.b.name) ?? []).some((o) => isRespelled(o.n.figma) && (sameCatalog ? written(o, word) : isOf(o, word)));
  type Answer = "yes" | "maybe" | "no";
  const answers = new Map<Row, Map<string, Answer>>();
  /** Was `word` this row's name in the old file? */
  const claim = (r: Row, word: string): Answer => {
    const known = getOrInit(answers, r, () => new Map<string, Answer>()), have = known.get(word);
    if (have !== undefined) return have;
    known.set(word, "no"); // (asked again on the way round a circle)
    const answer = judged(r, word);
    known.set(word, answer);
    return answer;
  };
  const wasElsewhere = (o: Row, word: string): boolean => o.changed && spellings(o).some((x) => x !== word && old.has(x) && claim(o, x) === "yes");
  const judged = (r: Row, word: string): Answer => {
    if (r.n.commented) return !written(r, word) ? "no" : earlier(r, word) ? "yes" : "maybe"; // (no comment: a word of the language)
    if (sameCatalog) return "yes";
    const mine = isOf(r, word), another = (): boolean => meant(word).length > (mine ? 1 : 0);
    if (word === wordOf(r.n)) return !mine && another() ? "no" : "maybe"; // its name now: another's before, when the file has that one's value
    const others = owners.get(word) ?? [];
    if (others.length && others.every((o) => wasElsewhere(o, word))) return "yes";
    // It had its new name already. `word` is then another thing's in that file: a row's, or the styles' type's (a collection
    // 'Effect é' was EffectTokens before; in a file of this version that name is the effect styles' type, beside
    // EffectETokens). The styles' type counts only when the new name is one the earlier version gave to nothing: a file
    // that has it is then a file of this version. (With collections 'Typography é' and 'Typography' the second is
    // TypographyTokens now, which the first was: the earlier file has that name, and the second is still renamed.)
    const stylesType = inUse.has(word) && !earlierWords.has(wordOf(r.n));
    if (old.has(wordOf(r.n)) && (others.length > 0 || stylesType || (isOf(r, wordOf(r.n)) && !mine))) return "no";
    if (another() && !mine) return "no";
    return isRespelled(r.n.figma) && (!others.length || mine !== another()) ? "yes" : "maybe";
  };
  interface Claim { r: Row; word: string; sure: boolean }
  const byWord = new Map<string, Claim[]>();
  for (const r of rows) {
    for (const word of new Set(spellings(r))) {
      const is = old.has(word) ? claim(r, word) : "no";
      if (is === "no") continue;
      getOrInit(byWord, r.b.name.slice(0, r.b.name.length - wordOf(r.b).length) + word, () => []).push({ r, word, sure: is === "yes" });
      break;
    }
  }
  // what may be is said only of a file that surely has an old name, and never beside what surely is
  const isOld = [...byWord.values()].some((claims) => claims.some((c) => c.sure && c.r.changed && c.word !== wordOf(c.r.n)));
  const renames: Rename[] = [];
  for (const [from, claims] of byWord) {
    const sure = claims.filter((c) => c.sure), those = sure.length ? sure : isOld ? claims : [];
    const to = new Map<string, Set<string>>();
    for (const { r } of those) getOrInit(to, r.n.name, () => new Set<string>()).add(r.n.figma);
    // (a member whose own word stays: only the type around it is renamed, which has its own row)
    if (to.size < 2 && those.every((c) => c.r.n.name === from || c.word === wordOf(c.r.n))) continue;
    renames.push({ from, now: [...to].map(([name, figma]) => ({ to: name, figma: [...figma] })), reused: text.has(from) });
  }
  return inOrder(renames);
}

/** A rename goes after every one whose old name it would make or take away: the same name, or the type a token is read
 *  through (`KitTokens.token` is not found once `KitTokens` has its new name). Tarjan's strongly connected components, which
 *  come out in that order, each a group. */
function inOrder(renames: readonly Rename[]): Renames {
  const byFrom = new Map(renames.map((r) => [r.from, r])), members = new Map<string, Rename[]>();
  const typeOf = (name: string): string | null => (name.includes(".") && !name.includes("/") ? name.slice(0, name.indexOf(".")) : null);
  for (const r of renames) { const type = typeOf(r.from); if (type !== null) getOrInit(members, type, () => []).push(r); }
  const first = (r: Rename): Rename[] => [r.from, ...r.now.map((n) => n.to)].flatMap((name) => {
    const type = typeOf(name);
    return [byFrom.get(name), ...(type !== null ? [name === r.from ? undefined : byFrom.get(type)] : typeOf(r.from) === null ? members.get(name) ?? [] : [])];
  }).filter((q): q is Rename => q !== undefined && q !== r);
  const out: Renames = [], open: Rename[] = [], at = new Map<Rename, number>(), done = new Set<Rename>();
  const visit = (r: Rename): number => {
    const mine = at.size;
    let least = mine;
    at.set(r, mine);
    open.push(r);
    for (const q of first(r)) if (!done.has(q)) least = Math.min(least, at.get(q) ?? visit(q));
    if (least === mine) { const group = open.splice(open.indexOf(r)); group.forEach((g) => done.add(g)); out.push(group); }
    return least;
  };
  const rank = (r: Rename): number => (r.now.length > 1 ? 0 : typeOf(r.from) !== null ? 1 : 2);
  for (const r of [...renames].sort((a, b) => rank(a) - rank(b))) if (!at.has(r)) visit(r);
  return out;
}

/** How many names it gives. */
export const renameCount = (renames: Renames): number => renames.flat().reduce((n, r) => n + (r.now.length > 1 ? r.now.reduce((k, x) => k + x.figma.length, 0) : 1), 0);
/** The lines that say it, or none. `file` as the user knows it. */
export function renameNote(file: string, kind: NamesFile, renames: Renames): string[] {
  if (!renames.length) return [];
  const out = [`note  ${renameCount(renames)} name(s) in '${file}' changed: names that are not in English now keep their meaning. ` + (kind === "resolver"
    ? "The JSON files have their new names; those under the old ones are still there, delete them:"
    : `Change them in your code, in the plans' codeToken (design/plan/) and in code-map.json. Replace whole names only, in this order${kind === "native" ? " (a token is given with its type; the code can read it through another object)" : file.endsWith("theme.css") ? " (a class has the part after the first word: bg-figma-…)" : ""}:`)];
  const named = (figma: readonly string[]): string => figma.map((f) => `'${commentText(f)}'`).join(", ");
  let plain = true; // is a line of the plain list next to another, or the first of all?
  const say = (r: Rename): void => {
    const [only] = r.now;
    if (r.now.length === 1 && only) {
      if (!plain) out.push("      Then:");
      plain = true;
      out.push(`        ${r.from} -> ${only.to}` + (kind !== "resolver" ? `  (${named(only.figma)})` : r.reused ? "  (the old name is another collection's file now: keep that one)" : ""));
      return;
    }
    plain = false;
    const all = r.now.flatMap((n) => n.figma.map((f) => `        ${named([f])} is ${n.to}`));
    out.push(`      ${r.from} was one name for ${all.length} tokens, so it cannot be found and replaced. Look at each place that uses it, and take the one Figma has there:`, ...all);
  };
  for (const group of renames) {
    if (group.length > 1) {
      out.push(`      The next ${group.length} old names are also new names of each other, so no order is safe. Change all of them in one step, or give each a name of its own first (${group.map((r) => r.from).join(", ")}):`);
      plain = true;
    }
    group.forEach(say);
    if (group.length > 1) plain = false;
  }
  return out;
}

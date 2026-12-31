// token-renames.ts — what the tokens command says when a run replaces a file whose tokens had another name. Until 0.4.0 a
// character outside ASCII was folded away in every name (`Größe/klein` was `--Gr--e-klein`, `颜色/主要` was `token`); a run
// over such a file renames what the project's code uses, so every old name is given with its new one.
//
// tokens.ts names each file's tokens twice, as they are and under withNamesBefore() (token-naming.ts), in one order. Here
// the old names are looked for in the file being replaced: a run that renames nothing there says nothing.
//
// Pure: no file system.
import { commentText } from "./tokens-core.ts";
import { CUSTOM_PROPERTY } from "./token-naming.ts";

/** What one thing is called in a file. `word`: how the file spells it, where the code reads it through something else
 *  (`farbenTokens.primary` is `primary` in the file). `also`: other spellings an earlier run may have given it, best first
 *  (another set of names can have met there). */
export interface NameRow { figma: string; name: string; word?: string; also?: readonly string[] }
/** The rows of one file, one per thing, in an order that no name decides; null: the file has none for it. */
export type NameRows = ReadonlyArray<NameRow | null>;
export type NamesFile = "css" | "native" | "resolver";

const CSS_WORDS = new RegExp(String.raw`${CUSTOM_PROPERTY}|(?<=\[)data-theme[\w-]*`, "g");
/** Every name in a generated file's code: comments (they hold Figma's names) and strings left out. */
export function namesIn(text: string, kind: NamesFile): Set<string> {
  if (kind === "resolver") return new Set([...text.matchAll(/"(tokens\/[^"\n]+)"/g)].map((m) => m[1] ?? ""));
  if (kind === "css") return new Set(text.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"/g, " ").match(CSS_WORDS) ?? []);
  return new Set(text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"/g, " ").match(/[A-Za-z_]\w*/g) ?? []);
}

/** `reused`: the old name is another thing's now. */
export interface Rename { figma: string; from: string; to: string; reused: boolean }
export interface Renames {
  /** in an order in which each can be replaced: no new name is an old one still to come */
  one: Rename[];
  /** an old name that stood for several things, with what each is called now */
  shared: Array<{ from: string; now: Array<{ figma: string; to: string }> }>;
}
/** What `before` calls the things of the file `old` that `now` calls otherwise in `text`. */
export function renamesOf(before: NameRows, now: NameRows, old: ReadonlySet<string>, text: ReadonlySet<string>): Renames {
  const wordOf = (r: NameRow): string => r.word ?? r.name;
  const byOld = new Map<string, Map<string, string>>(); // old name -> new name -> the Figma name
  const kept = new Set<string>(); // the old names whose own word stays: only the type around it is renamed, which has its own row
  const done = now.some((n, i) => !!n && n.name !== before[i]?.name && old.has(wordOf(n))); // some have their new name already
  now.forEach((n, i) => {
    const b = before[i];
    if (!n || !b || !text.has(wordOf(n))) return;
    // (once the file has new names, an old spelling that is another thing's name there is that thing's)
    const had = old.has(wordOf(b)) ? wordOf(b) : (b.also ?? []).find((x) => old.has(x) && (!done || !text.has(x)));
    if (had === undefined) return;
    const from = b.name.slice(0, b.name.length - wordOf(b).length) + had;
    // the file had this one's new name already, and the old one is something else's: renamed in an earlier run
    if (from !== n.name && old.has(wordOf(n)) && text.has(had)) return;
    const to = byOld.get(from) ?? new Map<string, string>();
    byOld.set(from, to);
    if (!to.has(n.name)) to.set(n.name, n.figma);
    if (had === wordOf(n)) kept.add(from);
  });
  const shared: Renames["shared"] = [], left: Rename[] = [];
  for (const [from, to] of byOld) {
    const all = [...to].map(([name, figma]) => ({ figma, to: name })), only = all[0];
    if (all.length > 1) shared.push({ from, now: all });
    else if (only && !kept.has(from)) left.push({ from, ...only, reused: text.has(from) });
  }
  // a token before the type it is read through: `KitTokens.token` is not found once `KitTokens` has its new name
  left.sort((a, b) => Number(b.from.includes(".")) - Number(a.from.includes(".")));
  const one: Rename[] = [];
  while (left.length) {
    const waiting = new Set(left.map((r) => r.from));
    const at = left.findIndex((r) => !waiting.has(r.to)); // (-1: they swap names, and no order helps)
    one.push(...left.splice(Math.max(at, 0), 1));
  }
  return { one, shared };
}

/** The lines that say it, or none. `file` as the user knows it. */
export function renameNote(file: string, kind: NamesFile, { one, shared }: Renames): string[] {
  if (!one.length && !shared.length) return [];
  const count = one.length + shared.reduce((n, s) => n + s.now.length, 0);
  const out = [`note  ${count} name(s) in '${file}' changed: names that are not in English now keep their meaning. ` + (kind === "resolver"
    ? "The JSON files have their new names; those under the old ones are still there, delete them:"
    : `Change them in your code, in the plans' codeToken (design/plan/) and in code-map.json. Replace whole names only, in this order${kind === "native" ? " (a token is given with its type; the code can read it through another object)" : file.endsWith("theme.css") ? " (a class has the part after the first word: bg-figma-…)" : ""}:`)];
  const named = (figma: string): string => `'${commentText(figma)}'`;
  for (const s of shared) out.push(`      ${s.from} was one name for ${s.now.length} tokens, so it cannot be found and replaced. Look at each place that uses it, and take the one Figma has there:`, ...s.now.map((n) => `        ${named(n.figma)} is ${n.to}`));
  if (shared.length && one.length) out.push("      Then the others:");
  for (const r of one) out.push(`        ${r.from} -> ${r.to}` + (kind !== "resolver" ? `  (${named(r.figma)})` : r.reused ? "  (the old name is another collection's file now: keep that one)" : ""));
  return out;
}

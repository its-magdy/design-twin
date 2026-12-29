// fit-reply.ts — an MCP answer that would be longer than the client takes inline (write-out.ts inlineLimitChars), made
// to fit. An export too big to inline is written to disk (delivery.ts); every other answer goes through here, errors
// too, so a file with ten thousand layers or a table with a thousand rows costs the agent a screenful, not its context.
//
// The rules:
//   - an answer that fits is passed on as it is;
//   - one that does not is saved whole to a file, and the text that goes back is the same JSON with its lists cut to
//     their first entries, headed by `shortened`: how long the whole is, what was left out of each list, and the file.
//     It always parses, and nothing is left out without being counted;
//   - inner lists are cut before the outermost ones, so every page, step or collection keeps its row while it can;
//   - what a caller must not miss (errors, warnings, refusals, notes: MUST_SEE) is cut last;
//   - a text that is no JSON (an error's sentence) keeps its beginning and its last line, and says the same two things between them.
//
// Pure but for `save`, which the caller gives (saveReply below for the MCP server).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeFileAtomic } from "./atomic-write.ts";
import { errCode, errMsg } from "./errmsg.ts";
import { sha256Hex } from "./hash.ts";
import { compactJsonSize } from "./json-size.ts";

/** Where the whole answer was put, or why it could not be. */
export type Saved = { file: string } | { problem: string };
export interface FitOptions {
  limit: number;
  save: (text: string, ext: "json" | "txt") => Saved;
  /** a narrower way to ask the same thing, when the tool has one */
  narrower?: string | undefined;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const MUST_SEE = /^(shortened|warnings?|errors?|problems?|invalid|refusedByFile|hint|note|\w+Note|wouldRefuse|waitReason)$/;
/** An object with more members than this is a table by name, and is cut as a list is. */
const MAX_MEMBERS = 40;
/** How many of the lists that were cut `leftOut` names one by one. */
const MAX_NAMED = 12;

/** How much of each kind is kept: entries of the outermost lists, of the lists inside them, characters of a text; and
 *  the last two again for what must be seen. */
interface Caps { outer: number; inner: number; text: number; seenList: number; seenText: number }

const count = (n: number): string => n.toLocaleString("en-US");
/** The first `n` characters, never half of a surrogate pair. */
const head = (s: string, n: number): string => s.slice(0, n > 0 && /[\ud800-\udbff]/.test(s[n - 1] ?? "") ? n - 1 : n);

/** `v` under `caps`; `kept` gets, per place (`pages[].frames`), how many entries or characters are left. */
function cut(v: unknown, caps: Caps, kept: Map<string, number>, at = "", depth = 0, seen = false): unknown {
  const add = (n: number): void => { kept.set(at, (kept.get(at) ?? 0) + n); };
  const cap = seen ? caps.seenList : depth === 0 ? caps.outer : caps.inner;
  if (typeof v === "string") {
    const max = seen ? caps.seenText : caps.text;
    if (v.length <= max) { add(v.length); return v; }
    const shown = head(v, max);
    add(shown.length);
    return `${shown}… [${count(v.length - shown.length)} more characters]`;
  }
  if (Array.isArray(v)) {
    const some = v.slice(0, cap);
    add(some.length);
    return some.map((x) => cut(x, caps, kept, at + "[]", depth + 1, seen));
  }
  if (!isObj(v)) return v;
  const keys = Object.keys(v);
  const table = keys.length > MAX_MEMBERS;
  const some = table ? keys.slice(0, cap) : keys;
  if (table) add(some.length);
  // fromEntries, not assignment: a member named __proto__ stays a member.
  return Object.fromEntries(some.map((k) => [k, cut(v[k], caps, kept, table ? at + ".*" : at === "" ? k : `${at}.${k}`, table ? depth + 1 : depth, seen || (!table && MUST_SEE.test(k)))]));
}

/** What `cut` would count with nothing left out, and which of the places hold text. */
function totals(v: unknown): { all: Map<string, number>; texts: Set<string> } {
  const all = new Map<string, number>(), texts = new Set<string>();
  const walk = (x: unknown, at: string): void => {
    const add = (n: number): void => { all.set(at, (all.get(at) ?? 0) + n); };
    if (typeof x === "string") { add(x.length); texts.add(at); }
    else if (Array.isArray(x)) { add(x.length); for (const e of x) walk(e, at + "[]"); }
    else if (isObj(x)) {
      const keys = Object.keys(x), table = keys.length > MAX_MEMBERS;
      if (table) add(keys.length);
      for (const k of keys) walk(x[k], table ? at + ".*" : at === "" ? k : `${at}.${k}`);
    }
  };
  walk(v, "");
  return { all, texts };
}

/** `{"pages[].frames": "shown 300 of 5,400"}`: the lists and texts that were cut. A text inside a list that was cut is
 *  told by that list. */
function leftOutOf(kept: ReadonlyMap<string, number>, { all, texts }: ReturnType<typeof totals>): Record<string, string> {
  const short = [...all].filter(([at, n]) => (kept.get(at) ?? 0) < n && !(texts.has(at) && [...all].some(([up, m]) => up !== at && !texts.has(up) && at.startsWith(up) && (kept.get(up) ?? 0) < m)));
  short.sort((a, b) => Number(texts.has(a[0])) - Number(texts.has(b[0])) || b[1] - (kept.get(b[0]) ?? 0) - (a[1] - (kept.get(a[0]) ?? 0)));
  const named = short.slice(0, MAX_NAMED).map(([at, n]) => [at || "(the list)", `shown ${count(kept.get(at) ?? 0)} of ${count(n)}${texts.has(at) ? " characters" : ""}`]);
  return Object.fromEntries([...named, ...(short.length > named.length ? [["(others)", `${short.length - named.length} more lists cut`]] : [])]) as Record<string, string>;
}

/** The largest n in [lo, hi] that `fits`, or null when not even `lo` does. */
function largest(lo: number, hi: number, fits: (n: number) => boolean): number | null {
  if (!fits(lo)) return null;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid; else hi = mid - 1;
  }
  return lo;
}

const saidWhere = (s: Saved): string => ("file" in s ? `the whole answer is in ${s.file}` : `the whole answer could not be saved (${s.problem})`);

/** `value` as JSON text of at most `limit` characters: whole, or shortened. */
function fitJson(value: unknown, whole: string, o: FitOptions): string {
  // One value to a line, so the file can be read a page at a time and searched.
  const saved = o.save(JSON.stringify(value, null, 1), "json");
  const sizes = totals(value);
  const about = (leftOut: Record<string, string>): Obj => ({
    note: `SHORTENED: this answer is ${count(whole.length)} characters, over the ${count(o.limit)} that fit here. The first entries of each list are below, \`leftOut\` counts the rest, and ${saidWhere(saved)}${"file" in saved ? ", one value to a line (read it with an offset and a limit, or search it)" : ""}.${o.narrower ? " " + o.narrower : ""}`,
    characters: whole.length, leftOut, ...("file" in saved ? { file: saved.file } : {}),
  });
  const build = (caps: Caps): Obj => {
    const kept = new Map<string, number>();
    const some = cut(value, caps, kept);
    return { shortened: about(leftOutOf(kept, sizes)), ...(isObj(some) ? some : { items: some }) };
  };
  const fits = (caps: Caps): boolean => compactJsonSize(build(caps), o.limit).kind === "fits";
  const longest = Math.min(5000, Math.max(1, ...[...sizes.all].filter(([at]) => !sizes.texts.has(at)).map(([, n]) => n)));
  // What must be seen is whole at first, and gives way step by step only when it leaves no room for the rest.
  const SEEN: ReadonlyArray<readonly [list: number, text: number]> = [[Infinity, Infinity], [1000, 10_000], [300, 4000], [100, 2000], [50, 1000], [20, 500], [10, 300], [3, 200], [1, 100]];
  for (const text of [4000, 400, 80]) {
    for (const [seenList, seenText] of SEEN) {
      const seen = { seenList, seenText, text };
      const inner = largest(2, longest, (n) => fits({ ...seen, outer: Infinity, inner: n }));
      const caps = inner !== null ? { ...seen, outer: Infinity, inner } : (() => {
        const outer = largest(Math.min(10, longest), longest, (n) => fits({ ...seen, outer: n, inner: 3 }));
        return outer === null ? null : { ...seen, outer, inner: 3 };
      })();
      if (!caps) continue;
      // The steps are coarse: what must be seen takes the room that is left.
      const more = seenList === Infinity ? null : largest(seenList, longest, (n) => fits({ ...caps, seenList: n }));
      return JSON.stringify(build(more === null ? caps : { ...caps, seenList: more }));
    }
  }
  // A limit too small for any of it: where the whole is.
  const bare = JSON.stringify({ shortened: about({}) });
  return bare.length <= o.limit ? bare : JSON.stringify({ shortened: "file" in saved ? { file: saved.file } : { problem: saved.problem } });
}

function fitText(text: string, o: FitOptions): string {
  const saved = o.save(text, "txt");
  // The last line stays too when it is a short one: that is where a long list of problems is summed up.
  const last = text.slice(text.lastIndexOf("\n") + 1).trim();
  const end = text.includes("\n") && last.length <= o.limit / 10 ? last : "";
  const tail = `\n… SHORTENED: this text is ${count(text.length)} characters, over the ${count(o.limit)} that fit here, and ${end ? "its middle" : "its end"} is left out; ${saidWhere(saved)}.${end ? "\n" + end : ""}`;
  const room = Math.max(0, o.limit - tail.length);
  // At the end of a line or a word when one is near.
  const shown = head(text, room);
  const stop = Math.max(shown.lastIndexOf("\n"), shown.lastIndexOf(" "));
  return (stop > room * 0.8 ? shown.slice(0, stop) : shown) + tail;
}

/** `text` when it is at most `limit` characters, else its shortened form (the rules above). */
export function fitReply(text: string, o: FitOptions): string {
  if (text.length <= o.limit) return text;
  let value: unknown;
  try { value = JSON.parse(text) as unknown; } catch { return fitText(text, o); }
  return typeof value === "object" && value !== null ? fitJson(value, text, o) : fitText(text, o);
}

/** The folder of saved answers inside an export directory, and how many are kept there (the newest). */
export const REPLIES_DIR = "replies";
export const MAX_SAVED_REPLIES = 20;
const OURS = /^[a-z_]+__[0-9a-f]{12}\.(json|txt)$/;

/** This process's folder in the temp directory (mkdtemp: nobody else can read it), once one was needed. */
let ownTmp: string | null = null;

/**
 * Save an answer for `fitReply`, named by the tool and by what is in it, so two answers never share a file: in
 * `<exportDir>/replies/`, or, when that cannot be written, is a link (or `exportDir` refuses), in a private folder of the system's
 * temp directory. Only the newest MAX_SAVED_REPLIES are kept.
 */
export function saveReply(tool: string, exportDir: () => string, text: string, ext: "json" | "txt"): Saved {
  const name = `${tool}__${sha256Hex(text).slice(0, 12)}.${ext}`;
  const problems: string[] = [];
  for (const dirOf of [() => path.join(exportDir(), REPLIES_DIR), () => (ownTmp ??= fs.mkdtempSync(path.join(os.tmpdir(), "designtwin-replies-")))]) {
    try {
      const dir = dirOf(), file = path.join(dir, name);
      ownFolder(dir);
      writeFileAtomic(file, text);
      // These are for the agent that asked, not for the project's history.
      const ignore = path.join(dir, ".gitignore");
      if (!fs.existsSync(ignore)) writeFileAtomic(ignore, "*\n");
      prune(dir, name);
      return { file };
    } catch (e) { problems.push(errMsg(e)); }
  }
  return { problem: problems.join("; ") };
}

/** Refuses a folder that is a link (the project's files can hold one): it can point outside the project, and answers would
 *  be written, and old ones removed, there. */
function ownFolder(dir: string): void {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  try { fs.mkdirSync(dir); } catch (e) { if (errCode(e) !== "EEXIST") throw e; }
  if (!fs.lstatSync(dir).isDirectory()) throw new Error(`${dir} is a link or a file, not a folder of the export's own`);
}

function prune(dir: string, justWritten: string): void {
  try {
    const old = fs.readdirSync(dir).filter((f) => OURS.test(f) && f !== justWritten)
      .map((f) => ({ f, at: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at).slice(MAX_SAVED_REPLIES - 1);
    for (const { f } of old) fs.rmSync(path.join(dir, f), { force: true });
  } catch { /* another session is tidying it too */ }
}

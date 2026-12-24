// shell-words.ts — the shell-command reading the plugin's hooks share: a command line as simple commands of
// words (verifier-guard.ts judges each one; verify-build.ts finds the plan-skeleton call that creates a plan).

/** One simple command: its words with quotes removed (a command substitution stays in its word as raw text). */
export type Words = string[];

/** One simple command with what stands around it: `piped`, the command whose output it reads (`a | b`), and `op`, what
 *  came before it on the line ("" for the first; a newline reads as ";"). `sub`: it runs in a subshell, `( … )` or a substitution. */
export interface ShellCommand { words: Words; piped: ShellCommand | null; op: "" | ";" | "&" | "&&" | "||" | "|" | "(" | ")"; sub: boolean }

/** A command line as simple commands of words: shellCommands() without what stands around each. */
export const simpleCommands = (src: string, opts: { powershell?: boolean } = {}): Words[] => shellCommands(src, opts).map((c) => c.words);

// Splits a shell command line into simple commands at `;` `&` `|` newlines and parentheses, and lifts every
// `$( … )` / backtick substitution out as commands of its own (inside double quotes too) while its raw text
// stays in the word it sits in — `kill $(pgrep x)` is the command `kill $(pgrep x)` plus the command `pgrep x`.
// In bash a process substitution (`< <(pgrep x)`) and an array (`PIDS=($(pgrep x))`) are lifted out the same way. The `&`
// of a redirect (`2>&1`, `&>log`) is part of its word, not a separator.
// Not a full shell grammar: what it gets wrong errs towards reading text as a command, never towards hiding one.
// `powershell` reads PowerShell's quoting instead of bash's: a backslash is an ordinary character (Windows paths
// go unquoted) and a backtick escapes the next character rather than opening a substitution; `$( … )` is a
// subexpression either way.
export function shellCommands(src: string, opts: { powershell?: boolean } = {}): ShellCommand[] {
  const ps = opts.powershell === true;
  const cmds: ShellCommand[] = [];
  interface Frame { words: Words; word: string; inWord: boolean; quote: string | null; closer: string; start: number; last: ShellCommand | null; op: ShellCommand["op"]; pipe: boolean }
  const stack: Frame[] = [];
  let words: Words = [], word = "", inWord = false, quote: string | null = null;
  // the last command of this frame, the operator since it, and whether its output is piped into the next one
  let last: ShellCommand | null = null, op: ShellCommand["op"] = "", pipe = false;
  let parens = 0; // open `( … )` subshells
  const endWord = (): void => { if (inWord) words.push(word); word = ""; inWord = false; };
  const endCmd = (): void => {
    endWord();
    if (words.length) { last = { words, piped: pipe ? last : null, op, sub: parens > 0 || stack.length > 0 }; cmds.push(last); op = ""; pipe = false; }
    words = [];
  };
  const separate = (sep: ShellCommand["op"]): void => {
    endCmd();
    if (sep === "(") parens++; else if (sep === ")" && parens > 0) parens--; // a `case` pattern's `)` closes none
    // after `|`, a newline, the `&` of `|&` and an opening parenthesis leave the pipe standing: `a | (b`, `a |⏎ b`
    if (sep === "|") pipe = true;
    else if (pipe && (sep === ";" || sep === "&" || sep === "(")) return;
    else if (sep !== "(" && sep !== ")") pipe = false;
    op = sep;
  };
  const open = (closer: string, start: number): void => {
    stack.push({ words, word, inWord, quote, closer, start, last, op, pipe });
    words = []; word = ""; inWord = false; quote = null; last = null; op = ""; pipe = false;
  };
  const close = (end: number): void => {
    endCmd();
    const f = stack.pop();
    if (!f) return;
    ({ words, word, quote, last, op, pipe } = f);
    word += src.slice(f.start, end + 1); inWord = true;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src.charAt(i);
    if (quote === "'") { if (c === "'") quote = null; else word += c; continue; }
    const top = stack[stack.length - 1];
    if (c === "`" && ps) { if (i + 1 < src.length) { word += src.charAt(++i); inWord = true; } continue; }
    if (c === "`") { if (top?.closer === "`") close(i); else open("`", i); continue; }
    if (c === "$" && src.charAt(i + 1) === "(") { open(")", i); i++; continue; }
    if (quote === "\"") {
      if (c === "\"") quote = null;
      // inside double quotes a backslash escapes only $ ` " \ and a newline (bash); before any other character it stays, as in a quoted Windows path
      else if (c === "\\" && !ps && "$`\"\\\n".includes(src.charAt(i + 1)) && i + 1 < src.length) word += src.charAt(++i);
      else word += c;
      continue;
    }
    if (c === ")" && top?.closer === ")") { close(i); continue; }
    if (c === "'" || c === "\"") { quote = c; inWord = true; continue; }
    if (c === "\\" && !ps) { if (i + 1 < src.length && src.charAt(i + 1) !== "\n") { word += src.charAt(i + 1); inWord = true; } i++; continue; }
    if (c === "#" && !inWord) { while (i + 1 < src.length && src.charAt(i + 1) !== "\n") i++; continue; }
    const next = src.charAt(i + 1);
    if (!ps && next === "(" && (c === "<" || c === ">")) { open(")", i); i++; continue; }
    if (!ps && c === "(" && /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=$/.test(word)) { open(")", i); continue; }
    if (c === "&" && (next === ">" || /[<>]$/.test(word))) { word += c; inWord = true; continue; }
    if ((c === "&" || c === "|") && next === c) { separate(c === "&" ? "&&" : "||"); i++; continue; }
    if (c === "\n" || c === ";" || c === "&" || c === "|" || c === "(" || c === ")") { separate(c === "\n" ? ";" : c); continue; }
    if (/\s/.test(c)) { endWord(); continue; }
    word += c; inWord = true;
  }
  while (stack.length) close(src.length - 1);
  endCmd();
  return cmds;
}

// The command line without its heredoc bodies: a body is data fed to a command — most often the text of a file
// being written — so it is not read as commands (a script fed to `sh <<EOF` this way goes unread). A `<<<word`
// here-string is one word of input on its own line, not a heredoc: the lines after it are commands.
export function dropHeredocBodies(cmd: string): string {
  const kept: string[] = [];
  let delim: string | null = null;
  for (const line of cmd.split("\n")) {
    if (delim !== null) { if (line.trim() === delim) delim = null; continue; }
    kept.push(line);
    const h = /(?<!<)<<(?!<)-?\s*(['"]?)([A-Za-z_][\w-]*)\1/.exec(line);
    if (h && h[2]) delim = h[2];
  }
  return kept.join("\n");
}

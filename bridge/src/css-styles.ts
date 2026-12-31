// css-styles.ts — the Figma text and effect styles in a generated tokens.css / theme.css: the two comments around their
// lines, and what one of those lines looks like. design-to-code/tokens.ts writes them (tokens-web-styles.ts makes the
// values); two readers have to tell them from what a person added to the file: seedTokens (token-seed.ts: a style is no
// variable) and the Stop hook (design-to-code/code-scanner.ts: a colour in a style's shadow is no hard-coded one).
//
// Both would hide something by taking a person's line for a style's, so a line is one only when it stands between the
// comments, has the name and the kind of value the command writes, and there are no more such lines than the second
// comment says. Everything else is read as the project's own.
//
// Pure: no Node, no file system.

/** Before the lines of the styles, at the end of `:root` / `@theme`. */
export const CSS_STYLES_NOTE = "/* Figma text and effect styles, not variables (from the style files beside the catalog). */";
/** After them: how many there are. */
export const cssStylesEnd = (lines: number): string => `/* End of the Figma styles: ${lines} lines. */`;
const COMMENTS = /\/\* (?:Figma text and effect styles, not variables \(from the style files beside the catalog\)\.|End of the Figma styles: (\d{1,9}) lines\.) \*\//g;

/** Where the styles stand in `css`: from the end of the first comment to the start of the second, and the number that one
 *  gives (null: there is none, and `end` is the end of the text or the next first comment). One per generated file in it. */
export interface CssStylesPart { start: number; end: number; lines: number | null }
export function cssStylesParts(css: string): CssStylesPart[] {
  const out: CssStylesPart[] = [];
  let open: CssStylesPart | null = null;
  // one pass, however many comments a file has
  for (const m of css.matchAll(COMMENTS)) {
    if (open) { open.end = m.index; if (m[1] !== undefined) open.lines = Number(m[1]); open = null; }
    if (m[1] === undefined) out.push((open = { start: m.index + m[0].length, end: css.length, lines: null }));
  }
  return out;
}

const VAR = "var\\(--[^\\s()]+\\)", NUM = "-?\\d+(?:\\.\\d+)?", LEN = `(?:0|${NUM}px|${VAR})`;
const SHADOW = `(?:inset )?${LEN} ${LEN} ${LEN} ${LEN} (?:#[0-9a-f]{6}(?:[0-9a-f]{2})?|${VAR})`;
const whole = (re: string): RegExp => new RegExp(`^(?:${re})$`);
const LENGTH = whole(LEN), WEIGHT = whole(`${NUM}|${VAR}`), LINE_HEIGHT = whole(`normal|${NUM}|${LEN}`), SPACING = whole(`${NUM}em|${LEN}`), ANY = /\S/;
const SHADOWS = whole(`${SHADOW}(?:, ${SHADOW})*`), BLUR = whole(`${LEN}|calc\\(${VAR} / 2\\)`);
/** Each kind of line: its name (without the `--`) and its value. The first name that fits decides. */
const LINES: ReadonlyArray<[name: RegExp, value: RegExp]> = [
  [/^text-figma-.+--line-height$/, LINE_HEIGHT], [/^text-figma-.+--letter-spacing$/, SPACING], [/^text-figma-.+--font-weight$/, WEIGHT],
  [/^text-.+-font-family$/, ANY], [/^text-.+-font-size$/, LENGTH], [/^text-.+-font-weight$/, WEIGHT], [/^text-.+-font-style$/, /^italic$/],
  [/^text-.+-line-height$/, LINE_HEIGHT], [/^text-.+-letter-spacing$/, SPACING], [/^text-.+-text-transform$/, /^(?:uppercase|lowercase|capitalize)$/],
  [/^text-.+-font-variant-caps$/, /^(?:all-)?small-caps$/], [/^text-.+-text-decoration-line$/, /^(?:underline|line-through)$/],
  [/^text-.+-text-indent$/, LENGTH], [/^text-.+-text-wrap$/, /^(?:balance|pretty)$/],
  [/^font-figma-./, ANY], [/^shadow-./, SHADOWS], [/^(?:backdrop-)?blur-./, BLUR],
];
const THEME_SIZE = /^text-figma-./, SHORTHAND = whole(`(?:${VAR} ){1,3}${VAR}|${VAR}/${VAR} ${VAR}|(?:${VAR} ){1,2}${VAR}/${VAR} ${VAR}`);
/** Is `--<name>: <value>` a line the tokens command writes for a style? A formatter's line breaks in the value count as spaces. */
export function isCssStyleLine(name: string, value: string): boolean {
  const v = value.trim().replace(/\s+/g, " ");
  const row = LINES.find(([re]) => re.test(name));
  if (row && row[1].test(v)) return true;
  // a style's own name, whatever it ends in: its size (theme.css), or the `font:` value of its lines (tokens.css)
  return (THEME_SIZE.test(name) && LENGTH.test(v)) || (/^text-./.test(name) && SHORTHAND.test(v));
}

// Offline tests for design-to-code/code-joins.ts — a plan's token rows and icon instances joined to the project's own
// code (a committed code map, the code's token files, Tailwind's spacing scale); nothing guessed.
//   bun test/code-joins.test.ts
import { codeTokensOf, iconUsageOf, isCodeMap, joinToken } from "../design-to-code/code-joins.ts";
import type { CodeMap, JoinContext } from "../design-to-code/code-joins.ts";
import { check, report } from "./assert.ts";

const ctx = (map: Partial<CodeMap>, files: Array<{ rel: string; text: string }> = []): JoinContext => {
  const full: CodeMap = { version: 1, ...map };
  return { map: full, codeTokens: codeTokensOf(files).tokens };
};
const row = (figmaName: string, kind: string, value: string | number | null, key: string | null = null) => ({ figmaName, key, kind, value });

console.log("the code map:");
check("a minimal map is valid", isCodeMap({ version: 1 }));
check("a full map is valid", isCodeMap({ version: 1, tokens: { "Schemes/Primary": "--color-primary" }, icons: { "Icons/Close": "@/icons#CloseIcon" }, tokenFiles: ["src/theme.css"], tailwind: true }));
check("version must be 1", !isCodeMap({ version: 2 }));
check("an icon target must be module#export", !isCodeMap({ version: 1, icons: { X: "CloseIcon" } }) && !isCodeMap({ version: 1, icons: { X: "#CloseIcon" } }) && !isCodeMap({ version: 1, icons: { X: "@/icons#" } }));
check("a token map value must be a non-empty string", !isCodeMap({ version: 1, tokens: { A: "" } }) && !isCodeMap({ version: 1, tokens: { A: 3 } }));
check("tokenFiles must be strings, tailwind a boolean", !isCodeMap({ version: 1, tokenFiles: [3] }) && !isCodeMap({ version: 1, tailwind: "yes" }));

console.log("the code's tokens, read from its files:");
{
  const css = [
    "/* --commented: #000; */",
    ":root { --color-primary: #5B5FC7; --space-4: 1rem; --alias: var(--color-primary); }",
    "@theme { --radius-card: 12px; --font-weight-bold: 700; }",
    "[data-theme=\"dark\"] { --color-primary: #000000; }",
    "@media (prefers-color-scheme: dark) { :root { --color-primary: #111111; } }",
    "@layer base { :root { --space-2: 8px; } }",
    ".card { --local: 3px; }",
  ].join("\n");
  const t = codeTokensOf([{ rel: "src/theme.css", text: css }]).tokens;
  check("custom properties in :root, @theme and @layer are read", t.get("--color-primary") === "#5B5FC7" && t.get("--space-4") === "1rem" && t.get("--radius-card") === "12px" && t.get("--space-2") === "8px");
  check("a mode block, a media query and a component's own property are not the default theme", !t.has("--local") && t.get("--color-primary") === "#5B5FC7");
  check("a comment defines nothing", !t.has("--commented"));
  check("var() is followed to its value", t.get("--alias") === "#5B5FC7");
  const scss = codeTokensOf([{ rel: "src/_tokens.scss", text: "$space-4: 16px;\n.x { $inner: 2px; }" }]).tokens;
  check("an SCSS variable at the top level is a token; one in a rule is not", scss.get("$space-4") === "16px" && !scss.has("$inner"));
  const json = codeTokensOf([{ rel: "tokens.json", text: JSON.stringify({ "color.primary": "#5b5fc7", "space.4": 16, nested: { x: 1 } }) }]);
  check("a JSON token file is a flat name -> value object; anything else is skipped with a warning",
    json.tokens.get("color.primary") === "#5b5fc7" && json.tokens.get("space.4") === 16 && !json.tokens.has("nested") && json.warnings.length === 1);
  const loop = codeTokensOf([{ rel: "a.css", text: ":root { --a: var(--b); --b: var(--a); }" }]);
  check("a var() loop resolves to nothing and is warned about", !loop.tokens.has("--a") && !loop.tokens.has("--b") && loop.warnings.length > 0);
}

console.log("joins, in order — the committed token map first:");
{
  const c = ctx({ tokens: { "Schemes/Primary": "--color-primary", "abc123": "--by-key" } }, [{ rel: "t.css", text: ":root { --other: #5b5fc7; }" }]);
  const byName = joinToken(row("Schemes/Primary", "color", "#5b5fc7"), c);
  check("by Figma name", byName.join?.codeToken === "--color-primary" && byName.join.by === "token-map" && byName.warnings.length === 0);
  const byKey = joinToken(row("Schemes/Primary", "color", "#5b5fc7", "abc123"), c);
  check("by Figma key, ahead of the name", byKey.join?.codeToken === "--by-key" && byKey.join.by === "token-map");
}

console.log("value-unique: a raw value equal to exactly one code token:");
{
  const files = [{ rel: "t.css", text: ":root { --color-primary: #5B5FC7; --color-accent: rgb(255 0 0); --color-red: #ff0000; --space-4: 1rem; --w: 700; --o: 0.5; --font: \"Inter\"; }" }];
  const c = ctx({}, files);
  const col = joinToken(row("Brand", "color", "#5b5fc7"), c);
  check("a colour, compared as a colour (#5B5FC7 = #5b5fc7)", col.join?.codeToken === "--color-primary" && col.join.by === "value");
  const sp = joinToken(row("Space 4", "spacing", 16), c);
  check("a length, 1rem = 16px", sp.join?.codeToken === "--space-4" && sp.join.by === "value");
  check("a font weight, unitless", joinToken(row("Bold", "fontWeight", 700), c).join?.codeToken === "--w");
  check("a string, quotes stripped", joinToken(row("Family", "fontStyle", "Inter"), c).join?.codeToken === "--font");
  check("a unitless number never joins a length (700 is not 700px), nor a length a weight", joinToken(row("Huge", "spacing", 700), c).join === null && joinToken(row("W", "fontWeight", 16), c).join === null);
  const amb = joinToken(row("Red", "color", "#ff0000"), c);
  check("a value two code tokens hold is ambiguous: no join, both named", amb.join === null && amb.warnings[0]?.code === "ambiguous-value" && /--color-accent/.test(amb.warnings[0].message) && /--color-red/.test(amb.warnings[0].message));
  // hsl() code tokens (#291): the space and the comma syntax, alpha, and through a var()
  const h = ctx({}, [{ rel: "t.css", text: ":root { --teal: hsl(180 100% 25.1%); --scrim: hsla(0, 0%, 0%, 0.5); --navy: hsl(-120 100% 25.1%); --nav: hsl(var(--teal-parts)); --teal-parts: 180 100% 25.1%; }" }]);
  check("a colour written in hsl() joins by value, alpha included", joinToken(row("Teal", "color", "#008080"), h).join?.codeToken === "--teal"
    && joinToken(row("Scrim", "color", "#00000080"), h).join?.codeToken === "--scrim" && joinToken(row("Navy", "color", "#000080"), h).join?.codeToken === "--navy");
  const twice = joinToken(row("Red", "color", "#ff0000"), ctx({}, [{ rel: "t.css", text: ":root { --a: hsl(0 100% 50%); --b: #f00; }" }]));
  check("one colour as hsl() and as hex is ambiguous like any other two", twice.join === null && twice.warnings[0]?.code === "ambiguous-value");
  const none = joinToken(row("Teal", "color", "#008080"), c);
  check("a value no code token holds stays raw, with a warning", none.join === null && none.warnings[0]?.code === "no-code-token");
  check("an alpha difference is a different colour", joinToken(row("Faint", "color", "#5b5fc780"), c).join === null);
  check("a near value is not the value (16.0004px is not 16)", joinToken(row("Near", "spacing", 16), ctx({}, [{ rel: "t.css", text: ":root { --n: 16.0004px; }" }])).join === null);
  check("rem arithmetic still compares exactly (0.3rem = 4.8px)", joinToken(row("R", "spacing", 4.8), ctx({}, [{ rel: "t.css", text: ":root { --r: 0.3rem; }" }])).join?.codeToken === "--r");
  const json = ctx({}, [{ rel: "tokens.json", text: JSON.stringify({ "space.4": 16, "weight.bold": 700 }) }]);
  check("a JSON number is stack-neutral: it joins a length row and a weight row", joinToken(row("Space 4", "spacing", 16), json).join?.codeToken === "space.4" && joinToken(row("Bold", "fontWeight", 700), json).join?.codeToken === "weight.bold");
  const fb = codeTokensOf([{ rel: "t.css", text: ":root { --a: var(--missing, 16px); --b: 16px; }" }]).tokens;
  check("a var() fallback is the value when its property is not defined", fb.get("--a") === "16px");
  const nested = codeTokensOf([{ rel: "t.css", text: ":root { --a: var(--missing, var(--missing, 16px)); }" }]);
  check("a nested fallback through the same undefined property is not a loop", nested.tokens.get("--a") === "16px" && nested.warnings.length === 0);
  const split = joinToken({ ...row("Space 2", "spacing", 8), keyCandidates: [{ value: 8 }, { value: 12 }] }, ctx({ tailwind: true }, [{ rel: "t.css", text: ":root { --s: 8px; }" }]));
  check("two same-named variables with different values join nothing by value or scale", split.join === null && split.warnings[0]?.code === "ambiguous-value");
  const same = joinToken({ ...row("Space 2", "spacing", 8), keyCandidates: [{ value: 8 }, { value: 8 }] }, ctx({}, [{ rel: "t.css", text: ":root { --s: 8px; }" }]));
  check("…with the same value they still join", same.join?.codeToken === "--s");
}

console.log("Tailwind scale steps:");
{
  const c = ctx({ tailwind: true });
  const s = joinToken(row("Space 4", "spacing", 16), c);
  check("16px spacing -> 4", s.join?.codeToken === "4" && s.join.by === "tailwind-scale");
  check("2px -> 0.5, 1px -> px, 0 -> 0, 384px -> 96", joinToken(row("a", "spacing", 2), c).join?.codeToken === "0.5" && joinToken(row("b", "size", 1), c).join?.codeToken === "px"
    && joinToken(row("c", "spacing", 0), c).join?.codeToken === "0" && joinToken(row("d", "size", 384), c).join?.codeToken === "96");
  check("a value off the scale stays raw (18px, 52px is 13 — not a default step)", joinToken(row("e", "spacing", 18), c).join === null && joinToken(row("f", "spacing", 52), c).join === null);
  check("a radius or a colour is not on the spacing scale", joinToken(row("g", "radius", 16), c).join === null && joinToken(row("h", "color", "#ffffff"), c).join === null);
  check("off unless the map says tailwind: true", joinToken(row("i", "spacing", 16), ctx({})).join === null);
  const own = ctx({ tailwind: true }, [{ rel: "t.css", text: "@theme { --spacing-card: 16px; }" }]);
  check("the project's own token wins over the scale", joinToken(row("j", "spacing", 16), own).join?.codeToken === "--spacing-card");
  const amb = ctx({ tailwind: true }, [{ rel: "t.css", text: ":root { --a: 16px; --b: 1rem; }" }]);
  check("an ambiguous project value does not fall through to the scale", joinToken(row("k", "spacing", 16), amb).join === null);
}

console.log("icons:");
{
  const map: CodeMap = { version: 1, icons: { "Icons/Close": "@/icons#CloseIcon", "setkey1": "@/icons#Arrow" } };
  const byName = iconUsageOf({ key: "k", setKey: null, name: "Icons/Close", props: {} }, map);
  check("an icon by component name -> its module and export", byName?.usage.module === "@/icons" && byName.usage.export === "CloseIcon" && byName.usage.via === "icon-map" && byName.warnings.length === 0);
  const bySet = iconUsageOf({ key: "k2", setKey: "setkey1", name: "Arrow", props: { Direction: "Left" } }, map);
  check("by set key; a prop the icon map cannot translate is warned about, not guessed", bySet?.usage.export === "Arrow" && Object.keys(bySet.usage.props).length === 0 && bySet.warnings[0]?.code === "uncovered-prop");
  check("a component the icon map does not name gets nothing", iconUsageOf({ key: "z", setKey: null, name: "Other", props: {} }, map) === null);
  check("a scoped package module keeps its @", iconUsageOf({ key: "q", setKey: null, name: "Q", props: {} }, { version: 1, icons: { Q: "@scope/pkg/icons#Q" } })?.usage.module === "@scope/pkg/icons");
}

report();

// test/built-names.test.ts — which custom properties a name put together by Sass or Less can declare
// (design-to-code/built-names.ts): the ones whose words are written in what feeds the name, and no other.
// Run with:  bun test/built-names.test.ts
import { builtCustomProps } from "../design-to-code/built-names.ts";
import { check, report } from "./assert.ts";

const made = (files: Record<string, string>, props: string[]): string => {
  const b = builtCustomProps(Object.entries(files).map(([rel, text]) => ({ rel, text })));
  return props.filter((p) => b.makes(p)).join();
};
// [what, files, the props it makes, props it cannot make]
const CASES: Array<[string, Record<string, string>, string[], string[]]> = [
  ["a map's keys (the issue's example)", { "a.scss": "$colors: (brand: #123456);\n:root { @each $name, $value in $colors { --color-#{$name}: $value; } }" }, ["--color-brand"], ["--color-gone", "--color-colors", "--color-", "--gap-brand", "--color-brand-2"]],
  ["quoted and several-line keys, the map in another file, through a module", { "_c.scss": "$colors: (\n  'on-brand': red,\n  \"Accent\": blue, // gone: 1\n) !default;", "t.scss": "@use 'c';\n:root {\n  @each $name, $value in c.$colors {\n    --color-#{$name}: #{$value};\n  }\n}" }, ["--color-on-brand", "--color-accent"], ["--color-red", "--color-gone", "--color-default", "--color-c"]],
  ["the map written in the loop, its brace after a line break", { "a.scss": ":root { @each $n, $v in (\n brand: #111,\n accent: #222\n) { --color-#{$n}: $v } }" }, ["--color-brand", "--color-accent"], ["--color-n"]],
  ["a list", { "a.scss": "$names: brand, accent;\n:root { @each $n in $names { --color-#{$n}: var(--p-#{$n}); } }" }, ["--color-brand", "--color-accent"], ["--color-names", "--color-p"]],
  ["another loop's map, with the same loop variable, gives nothing", { "a.scss": "$space: (sm: 4px);\n$colors: (brand: #111);\n:root { @each $name, $v in $space { --space-#{$name}: $v; }\n @each $name, $v in $colors { --color-#{$name}: $v; } }" }, ["--color-brand", "--space-sm"], ["--color-sm", "--space-brand"]],
  ["nested maps, two holes", { "a.scss": "$p: (blue: (50: #eee, 500: #00f), red: (50: #fee));\n:root { @each $family, $shades in $p { @each $shade, $v in $shades { --color-#{$family}-#{$shade}: $v; } } }" }, ["--color-blue-50", "--color-red-50", "--color-blue-500"], ["--color-green-50", "--color-blue-600", "--color-blue"]],
  ["a variable's own value, also as the whole prefix", { "a.scss": "$my_prefix: color;\n$prefix: 'color-';\n:root { --#{$my-prefix}-brand: red; --#{$prefix}accent: red; }" }, ["--color-brand", "--color-accent"], ["--gap-brand", "--color-gone"]],
  ["a bare hole makes only the names written for it", { "a.scss": "$vars: (color-brand: #111);\n:root { @each $k, $v in $vars { --#{$k}: $v; } }" }, ["--color-brand"], ["--color-gone", "--color"]],
  ["a mixin's arguments, by place and by name", { "a.scss": "@mixin tok($name, $value: accent) { --color-#{$name}: $value; }\n:root { @include tok(brand, plum); @include tok($value: olive, $name: 'base'); }\n@include other(gone);" }, ["--color-brand", "--color-base"], ["--color-plum", "--color-olive", "--color-accent", "--color-gone"]],
  ["a counted loop", { "a.scss": ":root { @for $i from 1 through 3 { --color-chart-#{$i}: red; --color-grey-#{$i * 100}: red; } @for $i from 1 to 3 { --color-line-#{$i}: red; } }" }, ["--color-chart-3", "--color-grey-300", "--color-line-2"], ["--color-chart-4", "--color-chart-0", "--color-grey-3", "--color-grey-350", "--color-line-3"]],
  ["map.keys, an empty key, @use … with", { "a.scss": "@use 'x' with ($more: (extra: #111));\n$c: (brand: red);\n$s: ('': 1, '-hover': 2);\n:root { @each $n in map.keys($c) { @each $e, $o in $s { --color-#{$n}#{$e}: red; } } @each $m, $v in $more { --color-#{$m}: $v } }" }, ["--color-brand", "--color-brand-hover", "--color-extra"], ["--color-red", "--color-hover"]],
  ["indented Sass", { "a.sass": "$colors: (brand: #111,\n  accent: #222)\n\n:root\n  @each $name, $v in $colors\n    --color-#{$name}: $v\n  color: red\n$other: gone\n" }, ["--color-brand", "--color-accent"], ["--color-gone", "--color-red"]],
  ["Less: each() over a map", { "a.less": "@colors: { brand: #111; accent: red; }\n@space: { sm: 4px; }\n:root { each(@space, { --space-@{key}: @value; });\n each(@colors, { --color-@{key}: @value; }); }" }, ["--color-brand", "--color-accent", "--space-sm"], ["--color-sm", "--color-red", "--color-colors"]],
  ["Less: each() with names of its own, over a list", { "a.less": "@names: brand, accent;\n:root { each(@names, .(@n, @k, @i) { --color-@{n}: red; }); }" }, ["--color-brand", "--color-accent"], ["--color-red", "--color-names"]],
  ["one hole over a map of maps takes the outer keys, not the inner ones or the values", { "a.scss": "$blue: azure;\n$c: (brand: (base: #111, hover: #222), accent: (base: $blue));\n:root { @each $n, $s in $c { --color-#{$n}: #{map.get($s, base)}; } }" }, ["--color-brand", "--color-accent"], ["--color-base", "--color-hover", "--color-azure", "--color-blue"]],
  ["a map of aliases", { "a.scss": "$gray: (100: #eee);\n$s: (surface: map.get($gray, 100), text: map-get($gray, 100));\n:root { @each $n, $v in $s { --color-#{$n}: $v; } }" }, ["--color-surface", "--color-text"], ["--color-100"]],
  ["merged maps, and one map of a map", { "a.scss": "$more: (extra: #111);\n$all: map-merge((brand: #222), $more);\n$t: (light: (page: #fff), dark: (page: #000));\n:root { @each $n, $v in $all { --color-#{$n}: $v; } @each $n, $v in map.get($t, light) { --color-#{$n}: $v; } }" }, ["--color-extra", "--color-brand", "--color-page"], ["--color-light", "--color-dark"]],
  ["a list of pairs, a key from a variable", { "a.scss": "$k: base;\n$c: (#{$k}: #111, $k: #222);\n:root { @each $n, $v in (brand, #111), (accent, #222) { --color-#{$n}: $v; } @each $n, $v in $c { --color-#{$n}: $v; } }" }, ["--color-brand", "--color-accent", "--color-base"], ["--color-gone"]],
  ["indented Sass: =mixin and +mixin", { "a.sass": "=tok($n, $v)\n  --color-#{$n}: $v\n:root\n  +tok(brand, red)\n" }, ["--color-brand"], ["--color-red"]],
  ["Less: a map without spaces, and maps in a map", { "a.less": "@colors:{brand:red;accent:#111}\n@t: { light: { page: #fff; } dark: { page: #000; } }\n:root{each(@colors,{--color-@{key}:@value});each(@t, { --color-@{key}: x; });}" }, ["--color-brand", "--color-accent", "--color-light"], ["--color-red", "--color-page"]],
  ["a mixin that calls itself with the map's values ends", { "a.scss": "$c: (brand: (base: #111, hover: #222));\n@mixin t($map, $p) { @each $key, $value in $map { @if type-of($value) == 'map' { @include t($value, '#{$p}-#{$key}'); } @else { --color-#{$key}: $value; } } }\n:root { @include t($c, 'color'); }" }, ["--color-hover"], ["--color-gone"]],
  ["Less: a mixin that calls itself with the map's values ends", { "a.less": "@t: { brand: { hover: #222; } }\n.w(@m; @p) { each(@m, { --color-@{key}: 1; .w(@value; @p); }); }\n:root { .w(@t; x); }" }, ["--color-hover"], ["--color-gone"]],
  ["pairs with a function in them", { "a.scss": "$l: (brand, rgba(plum, .5)), (accent, #fff);\n:root { @each $n, $v in $l { --color-#{$n}: $v; } }" }, ["--color-brand", "--color-accent"], ["--color-plum", "--color-rgba"]],
  ["brackets around the whole", { "a.scss": "$c: (brand: #111);\n:root { @each $n, $v in ($c) { --color-#{$n}: $v; } @each $n, $v in (map.merge($c, (extra: 1))) { --color-#{$n}: $v; } }" }, ["--color-brand", "--color-extra"], ["--color-c"]],
  ["the key a map is looked up by is no name", { "a.scss": "$t: (light: (brand: #fff), dark: (brand: #000));\n@mixin t($m) { @each $n, $v in map-get($t, $m) { --color-#{$n}: $v; } }\n:root { @include t(light); @include t(dark); }", "b.less": "@t: { light: { accent: #fff; } }\n:root { each(@t[light], { --color-@{key}: @value; }); }" }, ["--color-brand", "--color-accent"], ["--color-light", "--color-dark"]],
  ["map.get with a comma at its end, two Less lookups in a row", { "a.scss": "$t: (light: (page: #fff));\n:root { @each $n, $v in map.get($t, light,) { --color-#{$n}: $v; } }", "b.less": "@t: { a: { b: { base: #fff; } } }\n:root { each(@t[a][b], { --color-@{key}: @value; }); }" }, ["--color-page", "--color-base"], ["--color-light", "--color-a", "--color-b"]],
  ["Less: a variable and a mixin", { "a.less": "@p: color;\n.tok(@name; @v) { --color-@{name}: @v; }\n:root { --@{p}-base: red; .tok(brand; plum); }\n.gone(x) when (default()) { a: b }" }, ["--color-brand", "--color-base"], ["--color-plum", "--color-x"]],
];
for (const [what, files, makes, not] of CASES) {
  const got = made(files, [...makes, ...not]);
  check(`${what}: ${makes.join(", ")}${got === makes.join() ? "" : ` — got ${got}`}`, got === makes.join());
}

const COLORS = "$c: (brand: #111);\n";
for (const [what, rel, text] of [
  ["a // comment", "a.scss", COLORS + "// :root { @each $n, $v in $c { --color-#{$n}: $v; } }"],
  ["a /* comment */", "a.scss", COLORS + "/* :root { @each $n, $v in $c {\n --color-#{$n}: $v; } } */"],
  ["a string", "a.scss", COLORS + "@each $n, $v in $c { .a { content: \"; --color-#{$n}: x;\"; } }"],
  ["a selector", "a.scss", COLORS + "@each $n, $v in $c { .btn--color-#{$n}:hover { a: b } .btn { &--color-#{$n}:hover { a: b } } }"],
  ["a use", "a.scss", COLORS + "@each $n, $v in $c { .a { color: var(--color-#{$n}); } }"],
  ["a commented-out key", "a.scss", "$c: (/* brand: #111, */ accent: #222);\n@each $n, $v in $c { :root { --color-#{$n}: $v; } }"],
  ["plain CSS", "a.css", COLORS + "@each $n, $v in $c { :root { --color-#{$n}: $v; } }"],
] as const) check(`${what} makes nothing`, made({ [rel]: text }, ["--color-brand"]) === "");

{
  const b = builtCustomProps([{ rel: "src/a.scss", text: "@use 'pkg';\n:root { @each $n, $v in pkg.$colors { --color-#{$n}: $v; } }" }]);
  check("names from a map outside the project: not made, but the built name is told", !b.makes("--color-brand") && b.like("--color-brand")?.name === "--color-#{$n}" && b.like("--color-brand")?.rel === "src/a.scss" && b.like("--gap-1") === undefined);
  check("variables that name each other end", made({ "a.scss": "$a: $b;\n$b: $a, brand;\n:root { --color-#{$a}: red; }" }, ["--color-brand", "--color-x"]) === "--color-brand");
}

{ // linear: a big project, and input that would make a careless pattern slow
  const map = Array.from({ length: 5000 }, (_, i) => `c${i}: #111`).join(", ");
  const files = Array.from({ length: 100 }, (_, i) => ({ rel: `p${i}.scss`, text: `$m${i}: (${map.slice(0, 5000)});\n` + ".a { color: red; &:hover { margin: 0 } }\n".repeat(200) }));
  files.push({ rel: "t.scss", text: `$c: (${map});\n$long: ${"a".repeat(200_000)};\n:root { ${"--x".repeat(20_000)}; @each $n, $v in $c { --color-#{$n}: $v; } --color-#{$long}#{$long}#{$long}#{$long}: red; }` });
  const t0 = performance.now(), b = builtCustomProps(files), ok = b.makes("--color-c4999") && !b.makes("--color-" + "a-".repeat(100)), ms = performance.now() - t0;
  check("a 5,000-colour map is read right among 100 files", ok);
  check(`…in under 5 seconds (${Math.round(ms)}ms)`, ms < 5000);
}

report();

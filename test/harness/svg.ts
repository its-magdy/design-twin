// SVG drawings (#177): a tree spec node `{type: "SVG", svg}` drawn by Figma's SVG import (figma.createNodeFromSvg, faked
// by fake-figma.ts fakeSvgImport), with its one colour (bound to a variable when asked), scaled to its box, all or
// nothing with the batch, and updated in place by a keyed re-send. The markup check is bridge/src/svg-spec.ts.
import fs from "node:fs";
import path from "node:path";
import { writeOpPreview, type WriteOp } from "../../bridge/src/commands.ts";
import { checkTree } from "../../bridge/src/tree-check.ts";
import { checkPatch } from "../../bridge/src/patch-spec.ts";
import { svgDigest, svgProblem, svgSize, MAX_SVG_CHARS, MAX_SVG_ELEMENTS } from "../../bridge/src/svg-spec.ts";
import { ownSpec } from "../../bridge/src/tree-diff.ts";
import { ok } from "../assert.ts";
import type { FakeNode } from "../fake-figma.ts";
import type { Case } from "./helpers.ts";
import { treeWorld } from "./writes.ts";

type World = Awaited<ReturnType<typeof treeWorld>>;
const kids = (n: FakeNode | undefined): readonly FakeNode[] => n?.children ?? [];
const json = (v: unknown): string => JSON.stringify(v);
const write = (w: World, ops: WriteOp[]) => w.api.applyWrites(ops.map((o) => ({ ...o })));
const CHECK = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 12l5 5L20 6" fill="#ff0000"/><circle cx="12" cy="12" r="3" fill="#0000ff" fill-opacity="0.4"/></svg>';
const ARROW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="#333333"/></svg>';
const probs = (tree: unknown): string[] => checkTree(tree).problems;
const refused = (tree: unknown, part: string): boolean => probs(tree).some((p) => p.includes(part));
const inFrame = (node: Record<string, unknown>): Record<string, unknown> => ({ name: "Screen", children: [node] });
const svgNode = (svg: string): Record<string, unknown> => inFrame({ type: "SVG", svg });
const solid = (n: FakeNode | undefined, k: "fills" | "strokes"): Array<{ hex: string; opacity: unknown; bound: unknown }> =>
  ((n?.[k] ?? []) as Array<{ color: { r: number; g: number; b: number }; opacity?: number; boundVariables?: { color?: { id: string } } }>).map((p) => ({
    hex: "#" + [p.color.r, p.color.g, p.color.b].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join(""),
    opacity: p.opacity, bound: p.boundVariables?.color?.id ?? null,
  }));

export const cases: Case[] = [{
  name: "svg (check): markup that may be drawn, and what is refused — scripts, handlers, links out, foreign content, entities",
  async run() {
    ok("[SVG-CHECK] an icon with an XML declaration, a comment, internal refs, a style and CDATA is accepted",
      svgProblem('<?xml version="1.0" encoding="UTF-8"?>\n<!-- icon --><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient><path id="p" d="M0 0h1"/></defs><style><![CDATA[.a{fill:url(#g)}]]></style><use xlink:href="#p"/><use href="#p" style="fill: url( \'#g\' )"/><rect class="a" fill="url(#g)" width="4" height="4"/><text>a &lt; b</text></svg>') === null);
    const bad: Array<[string, string]> = [
      ['<svg><script>alert(1)</script></svg>', "`<script>`"],
      ['<svg><svg:script>x</svg:script></svg>', "`<svg:script>`"],
      ['<svg onload="x()"><path d="M0 0"/></svg>', "event handler"],
      ['<svg><path d="M0 0" ONCLICK="x"/></svg>', "event handler"],
      // A `>` inside a quoted value does not end the tag: the handler after it is still read.
      ['<svg><path d="M0 0>" onload="x"/></svg>', "event handler"],
      ['<svg><foreignObject><div/></foreignObject></svg>', "foreign content"],
      ['<svg><image href="photo.png"/></svg>', "a picture inside the SVG"],
      ['<svg><use href="other.svg#a"/></svg>', "outside the drawing"],
      ['<svg><use xlink:href="data:image/svg+xml;base64,AAAA"/></svg>', "a data: URI"],
      ['<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>', "outside the drawing"],
      ['<svg><rect fill="url(https://example.com/x.svg#g)"/></svg>', "outside the drawing"],
      // An entity-encoded url( is still one.
      ['<svg><rect style="fill:&#117;rl(http://x/y)"/></svg>', "outside the drawing"],
      ['<svg><style>@import "x.css";</style></svg>', "@import"],
      ['<svg><rect style="fill:u\\72l(http://x)"/></svg>', "CSS escape"],
      ['<svg><style>.a{background:url(http://x)}</style></svg>', "outside the drawing"],
      ['<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>', "DOCTYPE"],
      ['<svg><!DOCTYPE x><path d="M0 0"/></svg>', "DOCTYPE"],
      ['<svg><?xml-stylesheet href="x.css"?><path/></svg>', "processing instruction"],
      ['<svg><path d=M0/></svg>', "unquoted"],
      ['<svg><path d="M0 0"/>', "does not end"],
      ['<svg><g><path d="M0 0"/></svg>', "closes the wrong element"], ['<svg><g>', "does not end"],
      ['<svg></svg><svg></svg>', "after the root"],
      ['<svg><g></svg></g>', "closes the wrong element"],
      // XML is case sensitive; an attribute is given once; a value holds no raw `<`.
      ['<svg><G></g></svg>', "closes the wrong element"],
      ['<SVG></SVG>', "does not start"],
      ['<svg><path d="M0 0" d="M1 1"/></svg>', "twice"],
      ['<svg><path d="M0 0"fill="red"/></svg>', "separated by white space"],
      // A style's text is checked whole: an import split across a CDATA boundary is still one.
      ['<svg><style>@im<![CDATA[port "x.css";]]></style></svg>', "@import"],
      ['<svg><style>.a{fill:u<![CDATA[rl(http://x)}]]></style></svg>', "outside the drawing"],
      // A presentation attribute is CSS: an escape in it is refused too.
      ['<svg><rect fill="u\\72l(http://x)"/></svg>', "CSS escape"],
      ['<svg/>trailing', "text after the root"],
      ['<div><svg/></div>', "does not start"],
      ['<svg><set attributeName="href" to="javascript:x"/></svg>', "animation"],
      ['<svg><feImage href="#a"/></svg>', "filter picture"],
      ['<svg><path d="1 < 2"/></svg>', "`<` in the value"], ['<svg><text>3 < 4</text></svg>', "starts no tag"],
      ['<svg><!-- open </svg>', "never closed"],
    ];
    for (const [svg, want] of bad) {
      const p = svgProblem(svg);
      ok("[SVG-CHECK] refused: " + svg.slice(0, 60) + " — " + want, p !== null && p.includes(want));
    }
    ok("[SVG-CHECK] a trailing comment, a title that reads like a link, white space around: accepted",
      svgProblem('\n<svg viewBox="0 0 2 2"><title>JavaScript: logo</title><desc>see url(http://example.com)</desc></svg>\n<!-- export metadata -->\n') === null && svgProblem("<svg/><!-- x -->") === null);
    const t0 = Date.now();
    const slow = svgProblem("<!---->".repeat(30) + "<div/>" + "<!-- a -->".repeat(2000));
    ok("[SVG-CHECK] many comments before a wrong root: refused at once (no backtracking pattern)", slow !== null && slow.includes("does not start") && Date.now() - t0 < 200);
    ok("[SVG-CHECK] too long: refused with the cap", (svgProblem("<svg>" + " ".repeat(MAX_SVG_CHARS) + "</svg>") ?? "").includes(String(MAX_SVG_CHARS)));
    ok("[SVG-CHECK] too many elements: refused with the cap", (svgProblem("<svg>" + "<path/>".repeat(MAX_SVG_ELEMENTS) + "</svg>") ?? "").includes(String(MAX_SVG_ELEMENTS)));
    ok("[SVG-CHECK] not a string, empty", svgProblem(42) !== null && svgProblem("  ") === "is empty");
    ok("[SVG-CHECK] its size: width/height, else the viewBox, one side by the viewBox's aspect",
      json(svgSize(CHECK)) === json({ w: 24, h: 24 }) && json(svgSize(ARROW)) === json({ w: 24, h: 24 }) && json(svgSize('<svg width="48" viewBox="0 0 24 12"/>')) === json({ w: 48, h: 24 }) && svgSize("<svg/>") === null
      && json(svgSize('<!-- was <svg width="16" height="16"/> --><svg data-x="a>b" width="24" height="24"/>')) === json({ w: 24, h: 24 }));
    ok("[SVG-CHECK] the digest: same markup same digest, one character apart differs", svgDigest(CHECK) === svgDigest(CHECK) && svgDigest(CHECK) !== svgDigest(CHECK.replace("M4", "M5")));
  },
}, {
  name: "svg (check): what is drawn is counted with every reference followed, and a cycle is refused",
  async run() {
    const doc = (body: string): string => '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' + body + "</svg>";
    // `levels` groups, each drawing the one before it ten times: a thousandfold every three.
    const nest = (levels: number, link: (id: string) => string, tag = "g"): string => {
      let s = "<" + tag + ' id="a0"><path d="M0 0h1"/></' + tag + ">";
      for (let i = 1; i <= levels; i++) s += "<" + tag + ' id="a' + i + '">' + link("a" + (i - 1)).repeat(10) + "</" + tag + ">";
      return s;
    };
    const use = (id: string): string => '<use href="#' + id + '"/>';
    const refuse = (what: string, svg: string, want: string): void => {
      const t = Date.now();
      const p = svgProblem(svg);
      const ms = Date.now() - t;
      ok("[SVG-EXPAND] refused, at once: " + what + " (" + String(p).slice(0, 90) + ", " + ms + " ms)", p !== null && p.includes(want) && ms < 1000);
    };
    const take = (what: string, svg: string): void => { const p = svgProblem(svg); ok("[SVG-EXPAND] accepted: " + what + (p === null ? "" : " (" + p + ")"), p === null); };
    const TOO_MANY = "more than " + MAX_SVG_ELEMENTS + " elements once every `<use>` is expanded";
    const CYCLE = "reference cycle";
    refuse("groups of `<use>`", doc("<defs>" + nest(9, use) + "</defs>" + use("a9")), TOO_MANY);
    refuse("the same by `xlink:href`", doc("<defs>" + nest(9, (id) => '<use xlink:href="#' + id + '"/>') + "</defs>" + use("a9")), TOO_MANY);
    refuse("symbols", doc(nest(9, use, "symbol") + use("a9")), TOO_MANY);
    refuse("nested `<svg>` elements", doc("<defs>" + nest(9, use, "svg") + "</defs>" + use("a9")), TOO_MANY);
    refuse("a prefixed `<svg:use>`", doc("<defs>" + nest(9, (id) => '<svg:use href="#' + id + '"/>') + "</defs>" + use("a9")), TOO_MANY);
    refuse("a percent-encoded id", doc("<defs>" + nest(9, (id) => '<use href="#%61' + id.slice(1) + '"/>') + "</defs>" + use("a9")), TOO_MANY);
    refuse("an id given twice: the bigger holder counts", doc('<defs><path id="b"/>' + nest(4, use) + '<g id="b">' + use("a4") + "</g></defs>" + use("b")), TOO_MANY);
    refuse("copies nothing draws", doc("<defs>" + nest(9, use) + "</defs>"), "once every reference is followed");
    refuse("a long chain, each doubling the last", doc(Array.from({ length: 1500 }, (_, i) => '<g id="c' + i + '">' + (i ? use("c" + (i - 1)).repeat(2) : "<path/>") + "</g>").join("")), TOO_MANY);
    ok("[SVG-EXPAND] very many links on one element are read at once", (() => { const t = Date.now(); svgProblem(doc("<use " + Array.from({ length: 9000 }, (_, i) => "x" + i + ':href="#a' + i + '"').join(" ") + "/>")); return Date.now() - t < 300; })());
    ok("[SVG-EXPAND] very many open rules are read at once", (() => { const t = Date.now(); svgProblem("<svg><style>" + "a{".repeat(120000) + "</style></svg>"); return Date.now() - t < 500; })());
    const under = doc('<g id="g">' + "<path/>".repeat(99) + "</g>" + use("g").repeat(48));
    take("4,949 elements after expansion", under);
    refuse("5,151 elements after expansion", under.replace("</svg>", use("g").repeat(2) + "</svg>"), TOO_MANY);

    refuse("a `<use>` of a group that holds it", doc('<g id="a">' + use("a") + "</g>"), CYCLE);
    refuse("a `<use>` of itself", doc('<use id="u" xlink:href="#u"/>'), "`#u` is drawn inside itself");
    refuse("two groups drawing each other", doc('<g id="a">' + use("b") + '</g><g id="b">' + use("a") + "</g>"), CYCLE);
    refuse("a `<use>` of the root, by its id", '<svg id="r">' + use("r") + "</svg>", CYCLE);
    refuse("a `<use>` of the whole drawing", doc('<use href="#"/>'), "of the whole drawing");
    refuse("a pattern filled with itself", doc('<pattern id="p"><rect fill="url(#p)"/></pattern>'), CYCLE);
    refuse("a clip clipped by itself, from a class", doc('<style>.c{clip-path:url("#c")}</style><clipPath id="c"><path class="c"/></clipPath>'), CYCLE);
    refuse("a gradient that takes its stops from itself", doc('<linearGradient id="g" href="#g"/>'), CYCLE);

    // Patterns, masks, clips and markers are drawn for each shape that names them.
    const chain = (tag: string, inner: (id: string) => string): string => '<path id="z"/><' + tag + ' id="a0"><path d="M0 0"/></' + tag + ">" + Array.from({ length: 9 }, (_, i) => "<" + tag + ' id="a' + (i + 1) + '">' + inner("a" + i) + "</" + tag + ">").join("");
    const MANY = "once every reference is followed";
    refuse("patterns of patterns", doc(chain("pattern", (id) => ('<rect fill="url(#' + id + ')"/>').repeat(10))), MANY);
    refuse("the same, inherited from a group", doc(chain("pattern", (id) => '<g fill="url(#' + id + ')">' + "<rect/>".repeat(10) + "</g>")), MANY);
    refuse("the same, from `style`", doc(chain("pattern", (id) => ('<rect style="stroke:red;/* x */stroke:url( \'#' + id + '\' )"/>').repeat(10))), MANY);
    refuse("masks of masks", doc(chain("mask", (id) => ('<rect mask="url(#' + id + ')"/>').repeat(10))), MANY);
    refuse("markers of markers", doc(chain("marker", (id) => ('<path marker-end="url(#' + id + ')"/>').repeat(10))), MANY);
    refuse("clips of clips, from classes", doc("<style>" + Array.from({ length: 9 }, (_, i) => "@media all{.x .k" + i + ":hover,b{clip-path:url(#a" + i + ")}}").join("") + "</style><g class=\"x\">" + chain("clipPath", (id) => ('<rect class="q k' + id.slice(1) + '"/>').repeat(10)) + "</g>"), MANY);
    refuse("a mid marker on a path of very many points", doc('<marker id="m">' + "<path/>".repeat(100) + '</marker><path marker-mid="url(#m)" d="M0 0' + "h1".repeat(2000) + '"/>'), MANY);

    // What ordinary files do.
    const icon = (i: number): string => '<symbol id="i' + i + '" viewBox="0 0 24 24"><path d="M0 0h24"/><path d="M4 4h2"/><circle r="2"/></symbol>';
    take("an icon sprite: 400 symbols, each drawn once", doc(Array.from({ length: 400 }, (_, i) => icon(i)).join("") + Array.from({ length: 400 }, (_, i) => use("i" + i)).join("")));
    take("`href` and `xlink:href` to one target are one copy", doc('<g id="g">' + "<path/>".repeat(2000) + '</g><use href="#g" xlink:href="#g"/>'));
    take("a drawing kept in `<defs>` and drawn once is not counted twice", doc('<defs><g id="g">' + "<path/>".repeat(3000) + "</g></defs>" + use("g")));
    take("a `<use>` of nothing, a link to its own group, a gradient on every shape", doc(use("none") + '<linearGradient id="g">' + "<stop/>".repeat(20) + '</linearGradient><g id="top" fill="url(#g)"><a href="#top"><path/></a>' + '<path fill="url(#g)" filter="url(#f)"/>'.repeat(2000) + '</g><filter id="f">' + "<feBlend/>".repeat(8) + "</filter>"));
    take("one clip on many layers, by attribute and by class", doc('<style>.a,.b{fill:none}.b{clip-path:url(#c)}</style><clipPath id="c"><path id="p"/></clipPath>' + '<g class="b" clip-path="url(#c)"><path class="a"/></g>'.repeat(2000)));
    take("a clip that is a copy of a shape", doc('<defs><rect id="r"/></defs><clipPath id="c"><use xlink:href="#r"/></clipPath><g clip-path="url(#c)"><use href="#r"/></g>'));
    take("a rule that needs two classes is not the rule of an element with one", '<svg viewBox="0 0 20 20"><style>.tile.decorated,rect.tile#t,g.tile{fill:url(#p)}</style><defs><pattern id="p"><rect class="tile"/></pattern></defs><rect class="tile decorated"/></svg>');
    take("a rule for shapes of a group is not one for the pattern's own", '<svg><style>.swatch rect,.swatch>rect,.swatch g + rect{fill:url(#p)}</style><defs><pattern id="p"><rect/></pattern></defs><g class="swatch"><g/><rect/></g></svg>');
    refuse("…and is, under such a group", '<svg><style>.swatch .b > rect{fill:url(#p)}</style><g class="swatch"><g class="b"><pattern id="p"><rect/></pattern></g></g></svg>', CYCLE);
    // A class's solid fill stops the pattern its group gives, only where the rule surely applies; a reference is read wherever it could.
    const tiled = (css: string, attrs: string, style = "<style>"): string => doc(style + css + '</style><g fill="url(#p)"><defs><pattern id="p"><rect ' + attrs + '/></pattern></defs><rect width="9"/></g>');
    take("a class's solid fill on a pattern's shape, in a group filled with it", tiled("/* Icon */ .ink{fill:#fff}", 'class="ink"'));
    take("…by tag, under an ancestor, beside a font", tiled('@charset "utf-8";@font-face{font-family:x}pattern rect, .c{fill:none !important;stroke:red}', "", '<style type="text/css">'));
    const loose: Array<[string, string]> = [
      ["a rule for one medium", tiled("@media print{.i{fill:#fff}}", 'class="i"')], ["a sheet for one medium", tiled(".i{fill:#fff}", 'class="i"', '<style media="print">')],
      ["a rule after a stray brace", tiled("} .i{fill:#fff}", 'class="i"')], ["…after an open bracket", tiled(".z{x:(} .i{fill:#fff}", 'class="i"')],
      ["a pseudo-class", tiled(".i:hover{fill:#fff}", 'class="i"')], ["a rule that says inherit", tiled(".i{fill:#fff}.j{fill:inherit}", 'class="i j"')],
      ["a value that is no paint", tiled(".i{fill:bogus}", 'class="i"')], ["a comment inside a name", tiled(".i/**/nk{fill:#fff}", 'class="ink"')],
      ["an open bracket in `style`", tiled("", 'style="x:(;fill:#fff"')], ["`FILL` for `fill`", tiled("", 'FILL="#fff"')], ["a no-break space in a fill", tiled("", 'fill="\u00a0#fff"')],
    ];
    for (const [what, svg] of loose) refuse(what + " does not stop the group's pattern", svg, CYCLE);
    const named = (css: string, attrs: string): string => doc("<style>" + css + '</style><pattern id="p"><rect ' + attrs + "/></pattern>");
    refuse("a comment between two classes", named(".a/**/.b{fill:url(#p)}", 'class="a b"'), CYCLE);
    refuse("a rule after `<!--`", named("<![CDATA[<!--.a{fill:url(#p)}-->]]>", 'class="a"'), CYCLE);
    refuse("a rule after `-->`", named("<![CDATA[--> .a{fill:url(#p)}]]>", 'class="a"'), CYCLE);
    refuse("a class with a no-break space", named(".a\u00a0b{fill:url(#p)}", 'class="a\u00a0b"'), CYCLE);
    take("one paint given by two rules is one paint", doc("<style>.tile{fill:url(#p);clip-path:url(#p)}.active{fill:url(#p)}</style>" + '<pattern id="p">' + "<rect/>".repeat(40) + "</pattern>" + '<rect class="tile active"/>'.repeat(500)));
    take("definitions in a prefixed `<s:defs>`", doc('<s:defs><g id="g">' + "<path/>".repeat(3000) + "</g></s:defs>" + use("g")));
    refuse("…and is of one with both", '<svg><style>rect.tile.decorated:hover{fill:url(#p)}</style><pattern id="p"><rect class="decorated x tile"/></pattern></svg>', CYCLE);
    refuse("ids and classes given in capitals", doc('<g ID="a"><style>.k{fill:url(#a)}</style><path CLASS="k"/></g>'), CYCLE);
    // 14 classes on each of 3,000 elements, and thousands of rules of two and three of them: matched by first name alone.
    const abc = "abcdefghijklmn".split("");
    const rules = abc.flatMap((x) => abc.flatMap((y) => abc.map((z) => "." + x + "." + y + "." + z + "{fill:url(#p)}")));
    const t1 = Date.now();
    const crowded = svgProblem("<svg><style>" + rules.join("") + '</style><pattern id="p"><path class="a"/></pattern>' + ('<g class="' + abc.join(" ") + '"/>').repeat(3000) + "</svg>");
    ok("[SVG-EXPAND] thousands of compound rules on thousands of elements: counted high, at once (" + String(crowded).slice(0, 60) + ")", crowded !== null && crowded.includes(CYCLE) && Date.now() - t1 < 1000);
    take("arrowheads on 1,000 edges", doc('<marker id="m"><path/></marker>' + '<path d="M0 0C1 1 2 2 3 3" marker-end="url(#m)"/>'.repeat(1000)));
    take("a pattern whose own shapes are plain, under a root filled with it", '<svg fill="url(#p)"><pattern id="p"><rect fill="#fff"/></pattern><path/></svg>');
  },
}, {
  name: "svg (check): a style holds text only, and a link cannot be hidden from the check",
  async run() {
    const refuse = (svg: string, want: string): void => { const p = svgProblem(svg); ok("[SVG-STYLE] refused: " + svg.slice(0, 90) + " — " + want + " (" + String(p).slice(0, 60) + ")", p !== null && p.includes(want)); };
    const INSIDE = "inside a `<style>`";
    refuse('<svg><style>@import "http://x/y.css"; <style></style></style></svg>', INSIDE);
    refuse('<svg><style>.a{fill:url(http://x/a)}<style/></style></svg>', INSIDE);
    refuse('<svg><style>.a{fill:url(http://x/a)}<g/></style></svg>', INSIDE);
    refuse('<svg><svg:style>.a{fill:url(http://x/a)}<svg:STYLE></svg:STYLE></svg:style></svg>', INSIDE);
    refuse('<svg><style>.a{}</style><g><STYLE>@IMPORT "x.css";</STYLE></g></svg>', "@import");
    refuse('<svg><style>.a{}</style><style>.b{fill:URL( "http://x")}</style></svg>', "outside the drawing");
    refuse('<svg><style>@im<!-- x -->port "x.css";</style></svg>', "@import");
    refuse('<svg><style>&#64;import "x.css";</style></svg>', "@import");
    refuse('<svg><style><!-- @import "x.css"; --></style></svg>', "in a comment inside `<style>`");
    refuse('<svg><style>.a{fill:u&nbsp;rl(#a)}</style></svg>', "an entity XML does not define");
    refuse('<svg><rect fill="url&lpar;http://x)"/></svg>', "an entity XML does not define");
    refuse('<svg><rect style="mask:image-set(&quot;http://x/a.png&quot; 1x)"/></svg>', "a CSS image function");
    refuse('<svg><style>.a{mask:-webkit-image-set("http://x/a.png" 1x)}</style></svg>', "a CSS image function");
    refuse('<svg><style>.a{mask:src("http://x/a.png")}</style></svg>', "a CSS image function");
    refuse('<svg xml:base="http://x/"><use href="#a"/></svg>', "`xml:base`");
    refuse('<svg><h:img srcset="http://x/a.png 1x"/></svg>', "`srcset`");
    refuse('<svg><h:meta http-equiv="refresh" content="0;URL=http://x"/></svg>', "`<h:meta>`");
    refuse('<svg><use href="#xpointer(id(\'a\'))"/></svg>', "xpointer");
    refuse('<svg><path fill="url(#xpointer(id(a)))"/></svg>', "xpointer");
    ok("[SVG-STYLE] accepted: an id that starts with xpointer", svgProblem('<svg><linearGradient id="xpointer-logo"/><path id="xpointer1" fill="url(#xpointer-logo)"/><use href="#xpointer1"/></svg>') === null);
    ok("[SVG-STYLE] accepted: an empty style, CSS wrapped in a comment, a `&lt;`, several styles, a child selector",
      svgProblem('<svg><style/><style type="text/css"><!-- .a{fill:red} --></style><style>/* a &lt; b */ g>path{fill:url(#g)}</style><style><![CDATA[g > .b{fill:none}]]></style><path aria-label="a &amp; b"/></svg>') === null);
  },
}, {
  name: "svg (check): every SVG file of the repo passes, but one that holds a picture",
  async run() {
    const root = path.join(import.meta.dirname, "..", "..");
    const files = ["assets", "test/fixtures"].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".svg")).map((f) => path.join(d, f)));
    ok("[SVG-REAL] the repo's SVG files are found (" + files.length + ")", files.length >= 30);
    for (const f of files) {
      const p = svgProblem(fs.readFileSync(path.join(root, f), "utf8"));
      if (path.basename(f) === "avatar-raster.svg") ok("[SVG-REAL] " + f + ": refused for its picture", p !== null && p.includes("a picture inside the SVG"));
      else ok("[SVG-REAL] " + f + " passes" + (p === null ? "" : " (" + p + ")"), p === null);
    }
  },
}, {
  name: "svg (every way in): inline, in a fragment, in a variant, in an edit and re-sent by key, a refused drawing never reaches Figma's import",
  async run() {
    const LOOP = '<svg><g id="a"><use href="#a"/></g></svg>';
    const w = await treeWorld();
    w.trap.add("createNodeFromSvg"); // were the import reached, the error would be the trap's
    const before = w.alive().length;
    const trees: Array<[string, unknown]> = [
      ["inline", { name: "S", children: [{ svg: LOOP }] }],
      ["fragment", { name: "S", fragments: { i: { svg: LOOP } }, children: [{ use: "i" }] }],
      ["fragment edit", { name: "S", fragments: { i: { children: [{ name: "Icon", svg: CHECK }] } }, children: [{ use: "i", edits: { Icon: { svg: LOOP } } }] }],
      ["component", { type: "COMPONENT", name: "C", children: [{ svg: LOOP }] }],
      ["variant edit", { type: "COMPONENT_SET", name: "B", columns: ["Size"], variant: { children: [{ name: "Icon", svg: CHECK }] }, rows: [["md"], ["sm", { edits: { Icon: { svg: LOOP } } }]] }],
    ];
    for (const [what, tree] of trees) {
      const r = await write(w, [{ op: "createTree", tree } as WriteOp]);
      ok("[SVG-WAYS] " + what + ": refused by the check (" + String(r.error).slice(0, 110) + ")", r.ok === false && String(r.error).includes("reference cycle") && w.alive().length === before);
    }
    w.trap.delete("createNodeFromSvg");
    const keyed = (svg: string): WriteOp => ({ op: "createTree", tree: { name: "Icons", key: "ways", children: [{ svg, name: "Icon", handle: "icon" }] } });
    const first = await write(w, [keyed(CHECK)]);
    const drawn = kids(w.alive().find((n) => n.id === first.applied[0]?.id))[0];
    w.trap.add("createNodeFromSvg");
    const again = await write(w, [keyed(LOOP)]);
    ok("[SVG-WAYS] keyed re-send: refused by the check, the first drawing kept", first.ok && again.ok === false && String(again.error).includes("reference cycle") && drawn !== undefined && drawn.removed !== true);
    const digest = await write(w, [keyed("digest:" + svgDigest(CHECK))]);
    ok("[SVG-WAYS] a stored digest sent as markup: refused", digest.ok === false && String(digest.error).includes("does not start with an `<svg>`"));
  },
}, {
  name: "svg (tree spec): an SVG node's fields, its kind, and what is refused on it",
  async run() {
    const good = checkTree(svgNode(CHECK));
    ok("[SVG-SPEC] an SVG node inside a frame: valid, counted as one drawing, its raw colour unbound",
      good.problems.length === 0 && good.summary.svgs === 1 && good.summary.frames === 1 && good.summary.unbound === 1);
    ok("[SVG-SPEC] `svg` alone makes the node an SVG (no `type` needed)", checkTree(inFrame({ svg: CHECK })).summary.svgs === 1);
    ok("[SVG-SPEC] with `color` bound by `tokens.color`: no raw value; with a raw `color` alone: one",
      checkTree(inFrame({ svg: CHECK, color: "#112233", tokens: { color: "color/brand" } })).summary.unbound === 0 && checkTree(inFrame({ svg: CHECK, color: "#112233" })).summary.unbound === 1);
    ok("[SVG-SPEC] bad markup is refused by path", refused(svgNode('<svg onload="x"/>'), "tree.children[0].svg holds an event handler"));
    ok("[SVG-SPEC] no markup and no file: refused", refused(inFrame({ type: "SVG" }), "needs `svg`"));
    for (const [field, value] of [["children", []], ["fills", [{ type: "solid", color: "#000000" }]], ["layout", { display: "flex" }], ["radius", 4], ["clip", true], ["strokes", { colors: ["#000000"] }]] as const) {
      ok("[SVG-SPEC] `" + field + "` is not on an SVG node", refused(inFrame({ svg: CHECK, [field]: value }), "`" + field + "` is not on an SVG node"));
    }
    ok("[SVG-SPEC] text fields on it: refused", refused(inFrame({ type: "SVG", svg: CHECK, text: "x" }), "`text` is not on an SVG node"));
    ok("[SVG-SPEC] hug: refused (no auto-layout)", refused(inFrame({ svg: CHECK, widthMode: "hug" }), "`widthMode: \"hug\"` is not on an SVG node"));
    ok("[SVG-SPEC] a number token other than opacity: refused", refused(inFrame({ svg: CHECK, tokens: { width: "size/min" } }), "`tokens.width` is not on an SVG node"));
    ok("[SVG-SPEC] `color` and `svg` on a frame: only on an SVG node", refused(inFrame({ type: "FRAME", svg: CHECK }), "`svg` is only on an SVG node") && refused(inFrame({ type: "FRAME", color: "#000000" }), "`color` is only on an SVG node"));
    ok("[SVG-SPEC] `tokens.color` on a frame: not on a FRAME node", refused(inFrame({ tokens: { color: "color/brand" } }), "`tokens.color` is not on a FRAME node"));
    ok("[SVG-SPEC] a bad colour", refused(inFrame({ svg: CHECK, color: "red" }), ".color is not"));
    ok("[SVG-SPEC] the root cannot be a drawing (it goes inside a frame or a component)", refused({ type: "SVG", svg: CHECK }, "the root must be a FRAME") && refused({ type: "SVG", svg: CHECK }, "COMPONENT root"));
    ok("[SVG-SPEC] `svgFile` as a URL, or markup given as a path: refused", refused(inFrame({ svgFile: "https://x/y.svg" }), "not a URL") && refused(inFrame({ svgFile: "<svg/>" }), "is markup"));
    ok("[SVG-SPEC] a patch cannot set `svg` or `color`", checkPatch({ svg: CHECK }).problems.some((p) => p.includes("a patch cannot set it — a drawing is made whole")) && checkPatch({ color: "#000000" }).problems.some((p) => p.includes("a patch cannot set it")));
    ok("[SVG-SPEC] the read's `asset` points at an SVG node", refused(inFrame({ asset: "assets/x.svg" }), "svgFile"));
    const step = writeOpPreview({ op: "createTree", tree: { name: "Screen", children: [{ svg: CHECK }, { svg: ARROW }] } }, 0);
    ok("[SVG-SPEC] the dry run counts the drawings", step.change !== undefined && step.change.includes("2 SVG drawings") && step.change.includes("3 nodes"));
    ok("[SVG-SPEC] a stored spec keeps a digest, not the markup", json(ownSpec({ type: "SVG", svg: CHECK })) === json({ type: "SVG", svg: "digest:" + svgDigest(CHECK) }));
  },
}, {
  name: "svg (createTree): drawn by Figma's import, recoloured, scaled to its box, its handle and count in the reply",
  async run() {
    const w = await treeWorld({ kit: true });
    // The kit's brand colour is black, the colour a bound paint is made with: a fresh paint is still told from one read back
    // (fake-figma.ts assignedPaints tracks the copies paintBound handed out, not their colour).
    const r = await write(w, [{ op: "createTree", tree: { name: "Screen", children: [
      { type: "SVG", svg: CHECK, name: "Check", handle: "check", box: { w: 48, h: 48 }, x: 10, y: 20 },
      { svg: ARROW, name: "Arrow", color: "#00ff00" },
      { svg: CHECK, name: "Brand", tokens: { color: "color/brand" }, opacity: 0.5 },
    ] } }]);
    const root = w.alive().find((n) => n.id === r.applied[0]?.id);
    const [check, arrow, brand] = kids(root);
    ok("[SVG-BUILD] ok: three drawings in one frame, counted, the handle's id is the drawing's",
      r.ok === true && json(r.applied[0]?.created) === json({ frames: 1, texts: 0, svgs: 3 }) && check?.name === "Check" && r.applied[0]?.handles?.check === check?.id && kids(root).length === 3);
    ok("[SVG-BUILD] the markup's colours stay when no `color` is given, the paint opacity too",
      json(solid(kids(check)[0], "fills")) === json([{ hex: "#ff0000", opacity: 1, bound: null }]) && json(solid(kids(check)[1], "fills")) === json([{ hex: "#0000ff", opacity: 0.4, bound: null }]));
    ok("[SVG-BUILD] a box scales the drawing: 24 → 48, every layer set to scale with it, placed at x/y",
      check?.width === 48 && check?.height === 48 && kids(check).every((v) => v.width === 48 && json(v.constraints) === json({ horizontal: "SCALE", vertical: "SCALE" })) && check?.x === 10 && check?.y === 20);
    ok("[SVG-BUILD] `color` recolours every solid paint (a stroke-only icon: its stroke; no fill added)",
      json(solid(kids(arrow)[0], "strokes")) === json([{ hex: "#00ff00", opacity: 1, bound: null }]) && json(kids(arrow)[0]?.fills) === json([]) && arrow?.width === 24);
    ok("[SVG-BUILD] `tokens.color` binds every paint to the variable, keeping each paint's opacity; the node's opacity set",
      json(solid(kids(brand)[0], "fills").map((p) => p.bound)) === json(["VariableID:30:1"]) && json(solid(kids(brand)[1], "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.4]]) && brand?.opacity === 0.5);
    ok("[SVG-BUILD] the reply counts the raw colours (two drawings without a variable)", r.applied[0]?.unbound === 2);
    // Any bound solid paint keeps its own opacity (Figma's bound copy drops it: put back), in a spec and in a patch.
    const f = await write(w, [{ op: "createTree", tree: { name: "Tinted", fills: [{ type: "solid", color: "#000000", opacity: 0.4, tokens: { color: "color/brand" } }] } }]);
    const tinted = w.alive().find((n) => n.id === f.applied[0]?.id);
    ok("[BOUND-OPACITY] a spec's bound fill keeps its opacity", json(solid(tinted, "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.4]]));
    const pt = await write(w, [{ op: "patch", nodeId: String(tinted?.id), set: { fills: [{ type: "solid", color: "#000000", opacity: 0.25, tokens: { color: "color/brand" } }] } }]);
    ok("[BOUND-OPACITY] a patch's bound fill keeps its opacity", pt.ok === true && json(solid(tinted, "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.25]]));
    // A text: one run over the whole text keeps its bound colour's alpha (the node's fills); a run over part of a text cannot
    // (Figma drops it on every range setter), so the check warns, in a spec and in a patch.
    const one = await write(w, [{ op: "createTree", tree: { name: "Run", children: [{ runs: [{ text: "Whole", font: { color: "#00000066" }, tokens: { fills: "color/brand" } }] }] } }]);
    const oneText = kids(w.alive().find((n) => n.id === one.applied[0]?.id))[0];
    ok("[BOUND-OPACITY] a run over the whole text keeps its bound colour's alpha", one.ok === true && json(solid(oneText, "fills").map((p) => [p.bound, p.opacity])) === json([["VariableID:30:1", 0.4]]));
    const partTree = { name: "Run", children: [{ runs: [{ text: "Part", font: { color: "#00000066" }, tokens: { fills: "color/brand" } }, { text: " rest" }] }] };
    ok("[BOUND-OPACITY] a run over part of a text with a bound colour's alpha: warned, not refused",
      checkTree(partTree).problems.length === 0 && checkTree(partTree).summary.warnings.some((x) => x.includes("`runs[0].font.color` \"#00000066\" bound to 'color/brand' lands at full strength")));
    ok("[BOUND-OPACITY] the same in a patch: warned", checkPatch({ runs: partTree.children[0]?.runs }).summary.warnings.some((x) => x.includes("lands at full strength")));
    ok("[BOUND-OPACITY] no warning for an opaque bound run, or an alpha with no variable",
      !checkTree({ name: "R", children: [{ runs: [{ text: "A", font: { color: "#000000" }, tokens: { fills: "color/brand" } }, { text: " b", font: { color: "#00000066" } }] }] }).summary.warnings.some((x) => x.includes("full strength")));
    // A colour variable that is not one: refused before anything runs.
    const before = w.alive().length;
    const bad = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ svg: CHECK, tokens: { color: "space/md" } }] } }]);
    ok("[SVG-BUILD] `tokens.color` naming a number variable: refused, nothing made", bad.ok === false && /space\/md/.test(String(bad.error)) && w.alive().length === before);
  },
}, {
  name: "bound paint opacity: a batch's put-back of a text keeps its bound fill's own opacity",
  async run() {
    const w = await treeWorld({ kit: true, rich: true });
    // A text in two font runs sharing one bound fill at 40%.
    const made = await write(w, [{ op: "createTree", tree: { name: "Holder", children: [{ name: "T", handle: "t", fills: [{ type: "solid", color: "#000000", opacity: 0.4, tokens: { color: "color/brand" } }],
      runs: [{ text: "Bold", font: { weight: "Bold" } }, { text: " plain" }] }] } }]);
    const tid = made.applied[0]?.handles?.t ?? "";
    const text = w.alive().find((n) => n.id === tid);
    const fill = (): unknown => json(solid(text, "fills").map((p) => [p.bound, p.opacity]));
    ok("[BOUND-PUTBACK] the text's bound fill is at 40% across its runs", made.ok === true && fill() === json([["VariableID:30:1", 0.4]]));
    // A batch that changes its text and fill and then fails: the text is put back, its fill's 40% too.
    w.trap.add("opacity");
    const failed = await write(w, [{ op: "patch", nodeId: tid, set: { text: "Changed words", fills: [{ type: "solid", color: "#ff0000" }] } }, { op: "patch", nodeId: String(made.applied[0]?.id), set: { opacity: 0.5 } }]);
    w.trap.delete("opacity");
    ok("[BOUND-PUTBACK] the batch failed and put the text back, its bound fill still at 40%", failed.ok === false && text?.characters === "Bold plain" && fill() === json([["VariableID:30:1", 0.4]]));
  },
}, {
  name: "svg (all or nothing): Figma refusing the markup takes the whole batch back",
  async run() {
    const w = await treeWorld();
    const before = w.alive().length;
    w.trap.add("createNodeFromSvg");
    const r = await write(w, [
      { op: "createTree", tree: { name: "First", children: [{ text: "Hi" }] } },
      { op: "createTree", tree: { name: "Second", children: [{ svg: CHECK, name: "Icon" }] } },
    ]);
    ok("[SVG-ATOMIC] the import throws: the batch fails at that op, saying so, and nothing it made stays",
      r.ok === false && r.failedAt === 1 && String(r.error).includes("Figma could not draw the SVG 'Icon'") && w.alive().length === before);
    w.trap.delete("createNodeFromSvg");
    // Its layers are the build's: a failure after the drawing was made takes them too.
    w.trap.add("opacity");
    const r2 = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ svg: CHECK, opacity: 0.5 }] } }]);
    ok("[SVG-ATOMIC] a failure after the drawing was made: it and its vectors are gone", r2.ok === false && w.alive().length === before);
    w.trap.delete("opacity");
    const r3 = await write(w, [{ op: "createTree", tree: { name: "S", children: [{ svgFile: "icons/check.svg" }] } }]);
    ok("[SVG-ATOMIC] an `svgFile` the server did not read: refused, nothing made", r3.ok === false && String(r3.error).includes("was not read before the batch ran") && w.alive().length === before);
  },
}, {
  name: "svg (keyed re-send and components): unchanged stays, new markup redraws, a rename patches; an icon component",
  async run() {
    const w = await treeWorld();
    const spec = (svg: string, name: string) => ({ op: "createTree" as const, tree: { name: "Icons", key: "svg-key", children: [{ svg, name, handle: "icon", box: { w: 32, h: 32 } }] } });
    const r1 = await write(w, [spec(CHECK, "Check")]);
    const root = w.alive().find((n) => n.id === r1.applied[0]?.id);
    const first = kids(root)[0];
    const r2 = await write(w, [spec(CHECK, "Check")]);
    ok("[SVG-KEY] the same spec sent again: unchanged, the same drawing", r2.ok === true && kids(root)[0] === first && kids(root).length === 1 && r2.applied[0]?.unchanged === true);
    const r3 = await write(w, [spec(CHECK, "Done")]);
    ok("[SVG-KEY] only its name changed (paired by its handle): renamed in place", r3.ok === true && kids(root)[0] === first && first?.name === "Done");
    const r4 = await write(w, [spec(ARROW, "Done")]);
    const now = kids(root)[0];
    ok("[SVG-KEY] new markup: drawn anew, the old drawing and its vectors gone",
      r4.ok === true && now !== first && kids(root).length === 1 && first?.removed === true && kids(now).length === 1 && kids(now)[0]?.name === "path" && now?.width === 32);
    ok("[SVG-KEY] its vectors carry the key, so the next re-send is unchanged", (await write(w, [spec(ARROW, "Done")])).applied[0]?.unchanged === true && kids(root)[0] === now);
    // A colour alone, then a size alone: each draws it anew (a patch cannot recolour or scale a drawing).
    const tinted = (color: string, w: number) => ({ op: "createTree" as const, tree: { name: "Icons", key: "svg-key", children: [{ svg: ARROW, name: "Done", handle: "icon", color, box: { w, h: w } }] } });
    const c1 = await write(w, [tinted("#00ff00", 32)]);
    const green = kids(root)[0];
    ok("[SVG-KEY] a colour added: drawn anew, in that colour", c1.ok === true && green !== now && json(solid(kids(green)[0], "strokes").map((p) => p.hex)) === json(["#00ff00"]));
    const c2 = await write(w, [tinted("#00ff00", 64)]);
    const big = kids(root)[0];
    ok("[SVG-KEY] a size alone changed: drawn anew at that size, its layers scaled", c2.ok === true && big !== green && big?.width === 64 && kids(big)[0]?.width === 64 && green?.removed === true);
    const c3 = await write(w, [tinted("#00ff00", 64)]);
    ok("[SVG-KEY] the same again: unchanged", c3.applied[0]?.unchanged === true && kids(root)[0] === big);
    // An icon component: a COMPONENT root holding the drawing, shown by a boolean property.
    const c = await write(w, [{ op: "createTree", tree: { type: "COMPONENT", name: "Icon/Check", box: { w: 24, h: 24 }, props: { Show: { type: "BOOLEAN", default: true } },
      children: [{ svg: CHECK, name: "Glyph", propRefs: { visible: "Show" } }] } }]);
    const comp = w.alive().find((n) => n.id === c.applied[0]?.id);
    const glyph = kids(comp)[0];
    ok("[SVG-COMP] an icon component of a drawing, its visibility wired to a property",
      c.ok === true && comp?.type === "COMPONENT" && glyph?.name === "Glyph" && kids(glyph).length === 2 && typeof (glyph?.componentPropertyReferences as { visible?: string } | null)?.visible === "string");
    ok("[SVG-COMP] a drawing cannot follow a text or swap property", probs({ type: "COMPONENT", name: "X", props: { T: { type: "TEXT", default: "a" } }, children: [{ svg: CHECK, propRefs: { characters: "T" } }] }).some((p) => p.includes("follows only a boolean property")));
  },
}];

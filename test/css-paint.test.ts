// A page's shadows and gradients as Figma has them (#298): the pure conversion of the computed CSS strings
// (design-to-code/css-paint.ts), which the page capture writes and its check compares with. What a browser draws for the
// same CSS is in test/capture-paint.test.ts.
//   bun test/css-paint.test.ts
import { check, report } from "./assert.ts";
import { handlesOf } from "../bridge/src/gradient-spec.ts";
import { checkTree } from "../bridge/src/tree-check.ts";
import { backgroundsOf, gradientsDiffer, isGradientLayer, onCanvas, placedGradient, ringOf, shadowsDiffer, shadowsOf, spreadBy, strokeRoom, textShadowsOf, type CssGradient, type CssShadow, type PaintRect, type PaintStrings, type PlacedGradient } from "../design-to-code/css-paint.ts";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const is = (what: string, got: unknown, want: unknown): void => { check(`${what}${same(got, want) ? "" : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`, same(got, want)); };

console.log("shadows:");
{
  is("a card's two: the first of CSS is on top, so the last of Figma's; blur is the radius; a spread of 0 is left out",
    shadowsOf("rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.2) 0px 1px 2px -1px"),
    { effects: [{ type: "drop_shadow", color: "#00000033", offset: { x: 0, y: 1 }, radius: 2, spread: -1 }, { type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 1 }, radius: 3 }], lost: [] });
  is("an inset one is an inner shadow; px to two decimals", shadowsOf("rgba(0, 0, 0, 0.06) 0.3333px 2px 4px 0px inset").effects, [{ type: "inner_shadow", color: "#0000000f", offset: { x: 0.33, y: 2 }, radius: 4 }]);
  is("a framework's unused entries draw nothing: neither written nor counted",
    shadowsOf("rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgb(0, 0, 0) 0px 1px 2px 0px"), { effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2 }], lost: [] });
  is("none, and nothing", [shadowsOf("none"), shadowsOf(undefined), shadowsOf("")], [{ effects: [], lost: [] }, { effects: [], lost: [] }, { effects: [], lost: [] }]);
  const ring = ringOf({ widths: [1, 1, 1, 1], color: "rgb(203, 213, 225)", from: "box-shadow", align: "outside" });
  is("the ring that is the element's stroke is not a shadow as well", shadowsOf("rgb(203, 213, 225) 0px 0px 0px 1px", ring), { effects: [], lost: [] });
  is("…a real shadow beside it is", shadowsOf("rgb(203, 213, 225) 0px 0px 0px 1px, rgba(0, 0, 0, 0.1) 0px 4px 6px -1px", ring).effects, [{ type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 4 }, radius: 6, spread: -1 }]);
  is("…and so is another ring, one of another width or inset", [shadowsOf("rgb(59, 130, 246) 0px 0px 0px 1px", ring), shadowsOf("rgb(203, 213, 225) 0px 0px 0px 2px", ring), shadowsOf("rgb(203, 213, 225) 0px 0px 0px 1px inset", ring)].map((s) => s.effects.length), [1, 1, 1]);
  is("a border that is a border is no ring", ringOf({ widths: [1, 1, 1, 1], color: "rgb(203, 213, 225)", from: "border", align: "inside" }), null);
  const under = ringOf({ widths: [0, 0, 1, 0], color: "rgb(0, 0, 0)", from: "box-shadow", align: "inside" });
  is("a line along one side, read as a stroke of that side, is not one either; along another it is", [shadowsOf("rgb(0, 0, 0) 0px -1px 0px 0px inset", under).effects.length, shadowsOf("rgb(0, 0, 0) 0px 1px 0px 0px inset", under).effects.length], [0, 1]);
  is("a shadow listed before the ring is over it, one after it under it; one of the other kind is neither", ["rgb(0, 0, 0) 0px 4px 6px 0px, rgb(203, 213, 225) 0px 0px 0px 1px", "rgb(203, 213, 225) 0px 0px 0px 1px, rgb(0, 0, 0) 0px 4px 6px 0px", "rgb(0, 0, 0) 0px 4px 6px 0px inset, rgb(203, 213, 225) 0px 0px 0px 1px", "rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgb(203, 213, 225) 0px 0px 0px 1px"].map((v) => shadowsOf(v, ring).overRing ?? false), [true, false, false, false]);
  const both = shadowsOf("rgb(0, 0, 0) 0px 16px 0px 0px, rgb(0, 0, 0) 0px 0px 4px 3px, rgb(0, 0, 0) 0px 6px 0px 0px inset, rgb(0, 0, 0) 0px 0px 2px 1px inset").effects, spreads = (l: readonly CssShadow[]): unknown => l.map((e) => e.spread ?? "none");
  is("the spread that makes up for a stroke: an inner one bigger by the border, an outer one smaller by the ring; 0 is left out",
    [spreads(spreadBy(both, { inside: 6, outside: 0 })), spreads(spreadBy(both, { inside: 0, outside: 3 })), same(spreadBy(both, { inside: 0, outside: 0 }), both)], [[7, 6, 3, "none"], [1, "none", "none", -3], true]);
  is("how far a stroke reaches: an inset shadow's border (its thinnest side), a ring or outline outside, half of one across the edge, none for one inside",
    [strokeRoom({ widths: [6, 6, 6, 6], from: "border", align: "inside" }, [6, 6, 6, 6]), strokeRoom(null, [0, 0, 1, 0]), strokeRoom({ widths: [2, 2, 2, 2], from: "outline", align: "outside" }, undefined), strokeRoom({ widths: [2, 2, 2, 2], from: "outline", align: "center" }, undefined), strokeRoom({ widths: [2, 2, 2, 2], from: "box-shadow", align: "inside" }, undefined), strokeRoom(null, undefined)],
    [{ inside: 6, outside: 0 }, { inside: 0, outside: 0 }, { inside: 0, outside: 2 }, { inside: 0, outside: 1 }, { inside: 0, outside: 0 }, { inside: 0, outside: 0 }]);
  is("a colour that is not read: that one is said, the other written", shadowsOf("color(display-p3 1 0 0) 0px 1px 2px 0px, rgb(0, 0, 0) 0px 1px 2px 0px"), { effects: [{ type: "drop_shadow", color: "#000000", offset: { x: 0, y: 1 }, radius: 2 }], lost: ["color"] });
  is("a ring in a colour that is not read is the stroke, by its size: not said as lost; one beside it, or of another size, is",
    [shadowsOf("lab(50 20 20) 0px 0px 0px 1px", ring), shadowsOf("rgb(203, 213, 225) 0px 0px 0px 1px, lab(50 20 20) 0px 0px 0px 1px", ring).lost, shadowsOf("lab(50 20 20) 0px 0px 0px 2px", ring).lost, shadowsOf("lab(50 20 20) 0px 0px 0px 1px").lost], [{ effects: [], lost: [] }, ["color"], ["color"], ["color"]]);
  is("a newer colour that is read (oklch, color(srgb))", shadowsOf("oklch(0 0 0 / 0.5) 0px 1px 2px 0px, color(srgb 1 0 0) 0px 1px 2px 0px").effects.map((e) => e.color), ["#ff0000", "#00000080"]);
  is("a text's: colour, offset, blur", textShadowsOf("rgba(0, 0, 0, 0.4) 0px 1px 2px, rgb(255, 0, 0) -1px 0px 0px"),
    { effects: [{ type: "drop_shadow", color: "#ff0000", offset: { x: -1, y: 0 }, radius: 0 }, { type: "drop_shadow", color: "#00000066", offset: { x: 0, y: 1 }, radius: 2 }], lost: [] });
  is("…faded with its words", [textShadowsOf("rgb(0, 0, 0) 0px 1px 2px", 0.5).effects[0]?.color, textShadowsOf("rgba(0, 0, 0, 0.5) 0px 1px 2px", 0.5).effects[0]?.color], ["#00000080", "#00000040"]);
}

const BOX: PaintRect = { x: 100, y: 50, w: 200, h: 100 };
const strings = (image: string, o: Partial<PaintStrings> = {}): PaintStrings => ({ image, size: "auto", repeat: "repeat", position: "0% 0%", origin: "padding-box", clip: "border-box", attachment: "scroll", blend: "normal", border: [0, 0, 0, 0], padding: [0, 0, 0, 0], ...o });
const read = (image: string, o: Partial<PaintStrings> = {}, box = BOX): ReturnType<typeof backgroundsOf> => {
  const r = backgroundsOf(strings(image, o), box), fills = r.layers.filter(isGradientLayer);
  // whatever it gives, the tree spec takes
  if (fills.length) { const bad = checkTree({ box: { w: box.w, h: box.h }, fills }).problems; if (bad.length) check(`${image}: passes the tree spec's check (${bad.join("; ")})`, false); }
  return r;
};
const one = (image: string, o: Partial<PaintStrings> = {}, box = BOX): CssGradient | undefined => read(image, o, box).layers.find(isGradientLayer);
/** Its handles on the box, rounded: [start, end] of a linear one, [centre, end, width] of another. */
const at = (g: CssGradient | undefined, box = BOX): number[][] => {
  const h = g && handlesOf(g.kind, g.transform, box), r = (p: { x: number; y: number }): number[] => [Math.round(p.x * 10) / 10 + 0, Math.round(p.y * 10) / 10 + 0];
  return !h ? [] : g.kind === "GRADIENT_LINEAR" ? [r(h.start), r(h.end)] : [r(h.start), r(h.end), r(h.width)];
};
const stops = (g: CssGradient | undefined): Array<[number, string]> => (g?.stops ?? []).map((s) => [s.pos, s.color]);
const RB = "rgb(255, 0, 0), rgb(0, 0, 255)", RED = "#ff0000", BLUE = "#0000ff";

console.log("linear gradients, on a box of 200 x 100:");
{
  is("down, when it says nothing", [at(one(`linear-gradient(${RB})`)), stops(one(`linear-gradient(${RB})`))], [[[100, 0], [100, 100]], [[0, RED], [1, BLUE]]]);
  is("to a side", ["right", "left", "top", "bottom"].map((s) => at(one(`linear-gradient(to ${s}, ${RB})`))), [[[0, 50], [200, 50]], [[200, 50], [0, 50]], [[100, 100], [100, 0]], [[100, 0], [100, 100]]]);
  is("135deg: the line is as long as the box is wide and high on it, through the middle", at(one(`linear-gradient(135deg, ${RB})`)), [[25, -25], [175, 125]]);
  is("…0.25turn, 100grad and 90deg are one direction, to the right", ["0.25turn", "100grad", "90deg"].map((a) => at(one(`linear-gradient(${a}, ${RB})`))), Array.from({ length: 3 }, () => [[0, 50], [200, 50]]));
  // to a corner: the middle colour's line goes through the two others, at right angles to the gradient
  const h = at(one(`linear-gradient(to right top, ${RB})`)), [s = [], e = []] = h, d = [(e[0] ?? 0) - (s[0] ?? 0), (e[1] ?? 0) - (s[1] ?? 0)];
  check(`to a corner: at right angles to the other diagonal (${JSON.stringify(h)})`, Math.abs((d[0] ?? 0) * 200 + (d[1] ?? 0) * 100) < 40 && (d[0] ?? 0) > 0 && (d[1] ?? 0) < 0);
  is("a square is exact in Figma's numbers", one(`linear-gradient(90deg, ${RB})`, {}, { x: 0, y: 0, w: 50, h: 50 })?.transform, [[1, 0, 0], [0, 1, 0]]);
  is("places: %, px of the line, none (evenly between), never going back",
    [stops(one("linear-gradient(90deg, rgb(255, 0, 0) 0%, rgb(255, 255, 0) 30%, rgb(0, 0, 255) 100%)")).map(([p]) => p), stops(one("linear-gradient(90deg, rgb(255, 0, 0) 20px, rgb(255, 255, 0), rgb(0, 0, 255) 100px)")).map(([p]) => p), stops(one("linear-gradient(90deg, rgb(255, 0, 0) 60%, rgb(255, 255, 0) 20%, rgb(0, 0, 255))")).map(([p]) => p)],
    [[0, 0.3, 1], [0.1, 0.3, 0.5], [0.6, 0.6, 1]]);
  is("a hard edge is two stops at one place, written apart or as one stop with two places", [stops(one("linear-gradient(90deg, rgb(17, 17, 17) 50%, rgb(238, 238, 238) 50%)")), stops(one("linear-gradient(90deg, rgb(255, 0, 0) 0% 40%, rgb(0, 0, 255) 40% 100%)")).map(([p]) => p)], [[[0.5, "#111111"], [0.5, "#eeeeee"]], [0, 0.4, 0.4, 1]]);
  const wide = one("linear-gradient(90deg, rgb(255, 0, 0) -50%, rgb(0, 0, 255) 150%)");
  is("stops outside the box: the handles go there", [at(wide), stops(wide)], [[[-100, 50], [300, 50]], [[0, RED], [1, BLUE]]]);
  is("calc() in a place", stops(one("linear-gradient(90deg, rgb(255, 0, 0) calc(10% + 20px), rgb(0, 0, 255))")).map(([p]) => p), [0.2, 1]);
}
console.log("see-through colours, and what is only near:");
{
  const fade = read("linear-gradient(to top, rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0))"), white = read("linear-gradient(90deg, rgb(255, 255, 255), rgba(0, 0, 0, 0))");
  is("to nothing: in its neighbour's colour, as CSS mixes it, and exact", [stops(white.layers.find(isGradientLayer)), white.approx, fade.approx], [[[0, "#ffffff"], [1, "#ffffff00"]], [], []]);
  is("…between two colours: a stop in each", stops(one("linear-gradient(90deg, rgb(255, 0, 0), rgba(0, 0, 0, 0), rgb(0, 0, 255))")), [[0, RED], [0.5, "#ff000000"], [0.5, "#0000ff00"], [1, BLUE]]);
  is("two colours, each see-through to another degree, are mixed otherwise: said", [read("linear-gradient(rgba(255, 0, 0, 0.5), rgb(0, 0, 255))").approx, read("linear-gradient(rgba(255, 0, 0, 0.5), rgba(0, 0, 255, 0.5))").approx, read("linear-gradient(rgba(255, 0, 0, 0.5), rgb(255, 0, 0))").approx], [["gradient-alpha"], [], []]);
  is("a hint: written without it, said; one in the middle changes nothing", [read("linear-gradient(rgb(255, 0, 0), 20%, rgb(0, 0, 255))"), read("linear-gradient(rgb(255, 0, 0), 50%, rgb(0, 0, 255))")].map((r) => [r.layers.length, r.approx]), [[1, ["gradient-hint"]], [1, []]]);
  is("another colour space: said, but where the colours are one, or for sRGB itself",
    ["linear-gradient(to right in oklab, rgb(255, 0, 0), rgb(0, 0, 255))", "linear-gradient(in oklab, rgb(255, 0, 0), rgba(0, 0, 0, 0))", `linear-gradient(in srgb, ${RB})`, "linear-gradient(oklch(0.6 0.2 30), rgb(0, 0, 255))"].map((g) => read(g).approx), [["gradient-space"], [], [], ["gradient-space"]]);
  is("…and it still runs where it says", at(one(`linear-gradient(to right in oklab, ${RB})`)), [[0, 50], [200, 50]]);
  is("one that draws nothing at all is neither written nor counted", read("linear-gradient(rgba(0, 0, 0, 0), rgba(255, 0, 0, 0))"), { layers: [], lost: [], approx: [] });
}
{
  const near = (...g: string[]): unknown => g.map((x) => { const r = read(x); return [r.layers.length, r.approx]; }), space = [1, ["gradient-space"]], exact = [1, []];
  is("the longer way round the hues goes through all of them, from a colour to the same one too: said; between greys there are none",
    near("linear-gradient(in hsl longer hue, rgb(255, 0, 0), rgb(255, 0, 0))", "linear-gradient(90deg in oklch longer hue, rgb(255, 0, 0), rgba(0, 0, 0, 0))", "conic-gradient(in hsl longer hue, rgb(255, 0, 0), rgb(255, 0, 0))", "linear-gradient(in hsl longer hue, rgb(9, 9, 9), rgb(9, 9, 9))", "linear-gradient(in hsl shorter hue, rgb(255, 0, 0), rgb(255, 0, 0))"), [space, space, space, exact, exact]);
  is("…and a see-through stop turns the hue on its way out: said; one with no hue of its own does not, nor does any in a space without hues",
    near("linear-gradient(in hsl, rgb(255, 0, 0), rgba(0, 0, 255, 0))", "linear-gradient(in hsl, rgb(255, 0, 0), rgba(0, 0, 0, 0))", "linear-gradient(in oklab, rgb(255, 0, 0), rgba(0, 0, 255, 0))"), [space, exact, exact]);
}
console.log("radial and conic gradients:");
{
  const R = Math.SQRT2;
  is("an ellipse to the farthest corner, when it says nothing", at(one("radial-gradient(rgb(255, 255, 255), rgb(0, 0, 0))")), [[100, 50], [Math.round((100 + 100 * R) * 10) / 10, 50], [100, Math.round((50 + 50 * R) * 10) / 10]]);
  is("a circle at a place, to the farthest corner; stops as said", [at(one("radial-gradient(circle at 30% 20%, rgb(253, 230, 138), rgba(0, 0, 0, 0) 60%)")), stops(one("radial-gradient(circle at 30% 20%, rgb(253, 230, 138), rgba(0, 0, 0, 0) 60%)"))],
    [[[60, 20], [221.2, 20], [60, 181.2]], [[0, "#fde68a"], [0.6, "#fde68a00"]]]);
  is("the four sizes of a circle", ["closest-side", "farthest-side", "closest-corner", "farthest-corner"].map((s) => (at(one(`radial-gradient(circle ${s} at 50px 40px, ${RB})`))[1] ?? [])[0]), [90, 200, 114, 211.6]);
  is("…and of an ellipse", ["closest-side", "farthest-side", "closest-corner"].map((s) => at(one(`radial-gradient(${s} at 50px 40px, ${RB})`)).slice(1)), [[[100, 40], [50, 80]], [[200, 40], [50, 100]], [[Math.round((50 + 50 * R) * 10) / 10, 40], [50, Math.round((40 + 40 * R) * 10) / 10]]]);
  is("sizes in px and %, a place from the other side", [at(one(`radial-gradient(30px at right 20px bottom 10%, ${RB})`)), at(one(`radial-gradient(25% 50px at left top, ${RB})`))], [[[180, 90], [210, 90], [180, 120]], [[0, 0], [50, 0], [0, 50]]]);
  const far = one("radial-gradient(circle 50px, rgb(255, 0, 0) 20px, rgb(0, 0, 255) 100px)");
  is("a stop past the circle: a bigger one", [at(far)[1], stops(far)], [[200, 50], [[0.2, RED], [1, BLUE]]]);
  is("a stop before the middle: cut there, in the colour it has there", stops(one("radial-gradient(circle 50px, rgb(255, 0, 0) -50%, rgb(0, 0, 255) 50%)")), [[0, "#800080"], [0.5, BLUE]]);
  const pie = one("conic-gradient(from 90deg, rgb(255, 0, 0), rgb(0, 0, 255))");
  is("conic: a turn from the top, clockwise, round on a box that is not", [pie?.kind, at(pie), at(one(`conic-gradient(${RB})`))], ["GRADIENT_ANGULAR", [[100, 50], [150, 50], [100, 100]], [[100, 50], [100, 0], [150, 50]]]);
  is("…its places in degrees; before the first and after the last their colours go on", stops(one("conic-gradient(rgb(255, 0, 0) 90deg, rgb(0, 0, 255) 180deg)")), [[0, RED], [0.25, RED], [0.5, BLUE], [1, BLUE]]);
  is("…a stop past the turn is cut there", stops(one("conic-gradient(rgb(255, 0, 0), rgb(0, 0, 255) 720deg)")), [[0, RED], [1, "#800080"]]);
}
console.log("where a gradient is on its element:");
{
  const L = `linear-gradient(90deg, ${RB})`;
  is("inside the border, when the page does not say otherwise", [at(one(L, { border: [2, 10, 2, 10] })), at(one(L, { border: [2, 10, 2, 10], origin: "border-box" }))], [[[10, 50], [190, 50]], [[0, 50], [200, 50]]]);
  is("…under a border one sees through the page starts again, and Figma goes on: said", [read(L, { border: [1, 1, 1, 1], seeThrough: true }).approx, read(L, { border: [1, 1, 1, 1] }).approx, read(L, { border: [1, 1, 1, 1], seeThrough: true, origin: "border-box" }).approx], [["gradient-edge"], [], []]);
  is("sizes that fill the box once", ["auto", "cover", "100% 100%", "100%", "200px 100px", "contain"].map((size) => read(L, { size }).layers.length), [1, 1, 1, 1, 1, 1]);
  is("…a bigger tile shows the part of it that is on the box", at(one(L, { size: "200% 100%" })), [[0, 50], [400, 50]]);
  const lost = (image: string, o: Partial<PaintStrings> = {}): unknown => { const r = read(image, o); return [r.layers.length, r.lost]; };
  is("a dot grid, stripes, an underline: tiled", [lost("radial-gradient(rgb(0, 0, 0) 1px, rgba(0, 0, 0, 0) 1px)", { size: "16px 16px" }), lost(L, { size: "100% 2px", repeat: "no-repeat", position: "0% 100%" }), lost(L, { size: "200% 100%", position: "150% 0%" }), lost(L, { clip: "content-box", padding: [8, 8, 8, 8] })], [[0, ["tiled"]], [0, ["tiled"]], [0, ["tiled"]], [0, ["tiled"]]]);
  is("repeating, in the letters, fixed, blended, in a colour or a way that is not read",
    [lost(`repeating-linear-gradient(45deg, ${RB} 10px)`), lost(L, { clip: "text" }), lost(L, { attachment: "fixed" }), lost(L, { blend: "multiply" }), lost("linear-gradient(color(display-p3 1 0 0), rgb(0, 0, 255))"), lost(`-webkit-linear-gradient(left, ${RB})`)],
    [[0, ["repeating"]], [0, ["letters"]], [0, ["fixed"]], [0, ["blend"]], [0, ["color"]], [0, ["syntax"]]]);
  const two = read(`linear-gradient(${RB}), url("a,b.png"), repeating-linear-gradient(${RB}), radial-gradient(${RB})`, { size: "auto, 10px 10px" });
  is("several, in order, each with the size of its own place in the list; one that cannot be written leaves the others", [two.layers.map((l) => (isGradientLayer(l) ? l.kind : "url")), two.lost], [["GRADIENT_LINEAR", "url"], ["repeating", "tiled"]]);
  is("the page's own fills the canvas from a tile as big as the root element", [backgroundsOf(strings(L), { x: 0, y: 0, w: 800, h: 600 }, { x: 0, y: 0, w: 800, h: 600 }).layers.length, backgroundsOf(strings(L), { x: 0, y: 0, w: 800, h: 600 }, { x: 0, y: 0, w: 800, h: 84 }).lost], [1, ["tiled"]]);
  const canvas = { x: 0, y: 0, w: 800, h: 600 }, own = strings(L, { border: [2, 2, 2, 2], padding: [9, 9, 9, 9], origin: "content-box" });
  is("…by the root element's border and padding, not <body>'s", [backgroundsOf(onCanvas(own), canvas, canvas).lost, backgroundsOf(onCanvas(own, { border: [5, 5, 5, 5], padding: [0, 0, 0, 0] }), canvas, canvas).lost], [[], ["tiled"]]);
  is("the same twice is the same bytes", JSON.stringify(read(`linear-gradient(33deg, ${RB})`)), JSON.stringify(read(`linear-gradient(33deg, ${RB})`)));
}
console.log("a layer against its element, by value:");
{
  const s = (o: Partial<CssShadow> = {}): CssShadow => ({ type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 4 }, radius: 6, ...o });
  is("shadows as they are, and within what a file rounds: no difference", [shadowsDiffer([], []), shadowsDiffer([s()], [s({ spread: 0 })]), shadowsDiffer([s()], [s({ radius: 6.4, color: "#0000001b" })])], [null, null, null]);
  is("…the first part that differs is said", [shadowsDiffer([s(), s()], [s(), s({ radius: 12 })]), shadowsDiffer([s()], [s({ color: "#0000001d" })]), shadowsDiffer([s()], [s({ offset: { x: 0, y: 5 } })]), shadowsDiffer([s()], [s({ spread: -1 })]), shadowsDiffer([s()], [s({ type: "inner_shadow" })]), shadowsDiffer([s()], [])],
    ["shadow 2 of 2: radius 6 in the file, 12 on the page", "colour #0000001a in the file, #0000001d on the page", "y 4 in the file, 5 on the page", "spread 0 in the file, -1 on the page", "a drop shadow in the file, inner shadow on the page", "the file has 1, the page none"]);
  const on = (css: string, box = BOX, more: Partial<PlacedGradient> = {}): PlacedGradient[] => read(css, {}, box).layers.filter(isGradientLayer).flatMap((g) => placedGradient(g, box) ?? []).map((g) => ({ ...g, ...more }));
  const L = `linear-gradient(90deg, ${RB})`, differ = (a: PlacedGradient[], b: PlacedGradient[]): string | null => gradientsDiffer(a, b);
  is("gradients as they are; on a layer a px wider; a turn's hand of another length", [differ(on(L), on(L)), differ(on(L), on(L, { ...BOX, w: 201 })), differ(on(`conic-gradient(${RB})`), on(`conic-gradient(${RB})`).map((g) => ({ ...g, at: g.at.map((p, i): [number, number] => (i === 1 ? [p[0], p[1] - 40] : i === 2 ? [p[0] + 40, p[1]] : p)) }))), differ(on(`conic-gradient(${RB})`), on(`conic-gradient(${RB})`).map((g) => ({ ...g, at: g.at.map((p, i): [number, number] => (i === 1 ? [p[0], p[1] - 40] : p)) })))], [null, null, null, "its turn is stretched 1:1 in the file, 0.56:1 on the page"]);
  is("…turned, of another kind, stop, place, opacity, number",
    [differ(on(L), on(`linear-gradient(100deg, ${RB})`))?.startsWith("start at 0,50 in the file"), differ(on(L), on(`radial-gradient(${RB})`)), differ(on(L), on("linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 255, 0))")), differ(on(L), on("linear-gradient(90deg, rgb(255, 0, 0) 10%, rgb(0, 0, 255))")), differ(on(L, BOX, { opacity: 0.5 }), on(L)), differ([], on(L)), differ(on(`conic-gradient(${RB})`), on(`conic-gradient(from 5deg, ${RB})`))?.startsWith("end at 100,0 in the file")],
    [true, "a linear one in the file, radial one on the page", "stop 2 colour #0000ff in the file, #00ff00 on the page", "stop 1 at 0 in the file, 0.1 on the page", "opacity 0.5 in the file, 1 on the page", "the file has none, the page 1", true]);
  // held to the gradient's own course, whatever the layer's size
  const bar: PaintRect = { x: 0, y: 0, w: 1440, h: 60 }, down = `linear-gradient(${RB})`, shifted = (g: PlacedGradient[], f: (p: [number, number], i: number) => [number, number]): PlacedGradient[] => g.map((x) => ({ ...x, at: x.at.map(f) }));
  is("on a wide, low box: from 14 to 46 and not 0 to 60, a little tilted, a glow 8 px lower, a turn 8 px lower: each is said",
    [differ(shifted(on(down, bar), ([x], i) => [x, i ? 46 : 14]), on(down, bar)), differ(shifted(on(down, bar), ([x, y], i) => [x + i, y]), on(down, bar)), differ(shifted(on(`radial-gradient(${RB})`, bar), ([x, y]) => [x, y + 8]), on(`radial-gradient(${RB})`, bar)), differ(shifted(on(`conic-gradient(${RB})`, bar), ([x, y]) => [x, y + 8]), on(`conic-gradient(${RB})`, bar))].map((v) => v?.replace(/ on the page.*/, "") ?? null),
    ["start at 720,14 in the file, at 720,0", "end at 721,60 in the file, at 720,60", "centre at 720,38 in the file, at 720,30", "centre at 720,38 in the file, at 720,30"]);
  is("…a glow far smaller than its box, moved by half of itself", differ(shifted(on(`radial-gradient(circle 10px at 333px 21px, ${RB})`, bar), ([x, y]) => [x + 5, y]), on(`radial-gradient(circle 10px at 333px 21px, ${RB})`, bar))?.startsWith("centre"), true);
  // and nothing false: what a file rounds, a layer a little bigger or smaller, scaled
  const said: string[] = [], css = ["linear-gradient(to bottom, #)", "linear-gradient(90deg, #)", "linear-gradient(135deg, #)", "linear-gradient(to top right, #)", "linear-gradient(172deg, #)", "linear-gradient(93deg, rgb(255, 0, 0) -40px, rgb(0, 0, 255) 130%)", "radial-gradient(#)", "radial-gradient(circle at 30% 20%, #)", "radial-gradient(circle 20px at 40px 8px, #)", "radial-gradient(closest-side, #)", "conic-gradient(from 33deg at 20% 80%, #)"].map((c) => c.replace("#", RB));
  let tried = 0;
  for (const c of css) for (const [w, h] of [[1440, 60], [1440, 10.5], [600, 1], [48, 48], [33.3, 17.7], [90, 400], [1280.4, 2300.6]] as const) for (const [dw, dh] of [[0, 0], [0.5, 0], [0, 0.5], [-0.5, 0.5], [1, 1]] as const) {
    const box = { x: 0, y: 0, w, h }, moved = { x: 0, y: 0, w: w + dw, h: h + dh };
    const page = on(c, box), layer = one(c, {}, box), f32 = layer && { ...layer, transform: layer.transform.map((r) => r.map(Math.fround)) as CssGradient["transform"] };
    // the file has the page's transform on a layer of another size, or the page has changed its size since
    for (const [file, now] of [[f32 ? placedGradient(f32, moved) : null, page], [f32 ? placedGradient(f32, box) : null, on(c, moved)]] as const) { tried++; const d = differ(file ? [file] : [], now); if (d) said.push(`${c} on ${w}x${h} by ${dw},${dh}: ${d}`); }
  }
  check(`a right one is never said, on ${tried} boxes of every shape, a px bigger or smaller (${said.length}: ${said.slice(0, 4).join("; ")})`, said.length === 0);
}
report();

// A page's shadows and gradients, captured (#298): the converter's rules on hand-made captures (pure), then pages captured by
// the real thing in chromium. Each gradient written is drawn here as Figma draws one (its transform, its stops mixed channel
// by channel) and compared with the browser's own pixels, so the geometry is held to what the page shows, not to a formula.
// Locally the browser half prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-paint.test.ts
import path from "node:path";
import type { Browser } from "playwright";
import { check, report } from "./assert.ts";
import { parseHexColor } from "../bridge/src/hex-color.ts";
import { decodePng, encodePng } from "../bridge/src/png.ts";
import type { TreeFill, TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { ImageBudget, captureWidth, type WidthResult } from "../design-to-code/capture-page.ts";
import { captureSpec, checkCaptured, type CapEl, type CapFont, type CapText, type CaptureResult } from "../design-to-code/capture-spec.ts";
import type { CssGradient, CssShadow } from "../design-to-code/css-paint.ts";
import { seeThrough } from "../design-to-code/picture-alpha.ts";
import { treeWorld } from "./harness/writes.ts";
import type { FakeNode } from "./fake-figma.ts";
import { mapEntriesByCode } from "../design-to-code/code-usage.ts";
import { launch, resolvePlaywright } from "../design-to-code/probe-browser.ts";

const ROOT = path.join(import.meta.dirname, "..");
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const is = (what: string, got: unknown, want: unknown): void => { check(`${what}${same(got, want) ? "" : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`, same(got, want)); };
const all = (n: TreeNodeSpec): TreeNodeSpec[] => [n, ...(n.children ?? []).flatMap(all)];
const counts = (t: Record<string, { count: number }>): Record<string, number> => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.count]));

// ---------------------------------------------------------------- the converter
const FONT: CapFont = { family: "Inter", size: 16, weight: 400, italic: false, lineHeight: 24, letterSpacing: 0, color: "rgb(24, 24, 27)", textAlign: "start", direction: "ltr", textTransform: "none", textDecoration: "none" };
let seq = 0;
const el = (o: Partial<CapEl> & { rect: CapEl["rect"] }): CapEl => ({
  kind: "el", path: "p" + ++seq, tag: "div", name: "div", display: "block", position: "static", zIndex: 0, flexDirection: "row", flexWrap: "nowrap", justifyContent: "normal", alignItems: "normal", alignSelf: "auto", flexGrow: 0, order: 0,
  gridColumns: [], gridRows: [], gridPlaced: false, rowGap: 0, columnGap: 0, padding: [0, 0, 0, 0], background: null, border: null, radius: null, opacity: 1, clip: false, media: null, image: null, backgroundImage: null, text: null, dropped: [], children: [], ...o });
const txt = (text: string, rect: CapEl["rect"], o: Partial<CapText> = {}): CapText => ({ kind: "text", text, rect, lines: 1, font: FONT, ...o });
const shade = (o: Partial<CssShadow> = {}): CssShadow => ({ type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 4 }, radius: 6, ...o });
const RAMP: CssGradient = { type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: "#6366f1" }, { pos: 1, color: "#ec4899" }], transform: [[1, 0, 0], [0, 1, 0]] };
const IMG = "a".repeat(64);
type Ok = Extract<CaptureResult, { ok: true }>;
/** The first child of the page `children` make, and what was said. */
const convert = (...children: CapEl[]): { n: TreeNodeSpec; r: Ok } => {
  const r = captureSpec({ name: "t", width: 400, url: "http://127.0.0.1/t", document: true, background: "rgb(255, 255, 255)", root: el({ tag: "body", rect: { x: 0, y: 0, w: 400, h: 800 }, children }) });
  if (!r.ok) throw new Error(r.error);
  const bad = checkCaptured(r.spec, () => IMG);
  if (bad.length) check(`the spec passes the tree spec's check (${bad.join("; ")})`, false);
  return { n: r.spec.children?.[0] ?? {}, r };
};
const said = (r: Ok): unknown => [counts(r.stats.dropped), counts(r.stats.approximated)];
const CARD = { x: 20, y: 20, w: 200, h: 100 }, WHITE = "rgb(255, 255, 255)";

console.log("the converter:");
{
  const card = convert(el({ rect: CARD, background: WHITE, effects: [shade(), shade({ radius: 2 })], children: [txt("Words", { x: 36, y: 36, w: 60, h: 24 })] }));
  is("a card's shadows are its effects; without a spread nothing else changes", [card.n.effects, card.n.clip, said(card.r)], [[shade(), shade({ radius: 2 })], undefined, [{}, {}]]);
  const ring = convert(el({ rect: CARD, background: WHITE, border: { widths: [1, 1, 1, 1], color: "rgb(203, 213, 225)", from: "box-shadow", align: "outside" }, effects: [shade()] }));
  is("a ring stays the stroke, beside the shadow", [ring.n.strokes, ring.n.effects], [{ colors: ["#cbd5e1"], align: "outside", weight: 1 }, [shade({ spread: -1 })]]);
  const spread = (o: Partial<CapEl> = {}): unknown => { const { n, r } = convert(el({ rect: CARD, background: WHITE, effects: [shade({ spread: -1 })], ...o })); return [n.effects?.length, n.clip ?? false, counts(r.stats.approximated)]; };
  const chip = (x: number, y: number, o: Partial<CapEl> = {}): CapEl => el({ rect: { x, y, w: 40, h: 20 }, background: "rgb(1, 2, 3)", ...o });
  is("a spread shows on a frame that clips: one that nothing sticks out of does", spread({ children: [chip(40, 40)] }), [1, true, {}]);
  is("…one that something sticks out of does not, and it is said", spread({ children: [chip(200, 10)] }), [1, false, { "shadow-spread": 1, "shadow-children": 1 }]);
  is("…nor where only a shadow, a ring or a deeper box does; what a box inside cuts off does not count", [
    spread({ children: [chip(40, 98, { effects: [shade()] })] }), spread({ children: [chip(20, 40, { border: { widths: [2, 2, 2, 2], color: "rgb(0, 0, 0)", from: "outline", align: "outside" } })] }),
    spread({ children: [el({ rect: { x: 30, y: 30, w: 100, h: 50 }, children: [chip(200, 40)] })] }), spread({ children: [el({ rect: { x: 30, y: 30, w: 100, h: 50 }, clip: true, children: [chip(200, 40)] })] })],
  [[1, false, { "shadow-spread": 1, "shadow-children": 1 }], [1, false, { "shadow-spread": 1, "shadow-children": 1 }], [1, false, { "shadow-spread": 1, "shadow-children": 1 }], [1, true, {}]]);
  is("…nor where a square corner would be cut round; a round one is not", [spread({ radius: 16, children: [chip(20, 20)] }), spread({ radius: 16, children: [chip(20, 20, { rect: { x: 20, y: 20, w: 40, h: 40 }, radius: [16, 0, 0, 0] })] }), spread({ radius: 16, children: [chip(30, 30)] })], [[1, false, { "shadow-spread": 1, "shadow-children": 1 }], [1, true, {}], [1, true, {}]]);
  is("…a frame that clips anyway needs nothing", spread({ clip: true, children: [chip(200, 10)] }), [1, true, {}]);
  const bare = convert(el({ rect: CARD, border: { widths: [1, 1, 1, 1], color: "rgb(0, 0, 0)", from: "border", align: "inside" }, effects: [shade()] })), words = convert(el({ rect: { ...CARD, h: 24 }, text: txt("Words", { ...CARD, w: 60, h: 24 }), effects: [shade()] }));
  is("a box that paints nothing has none (Figma would shadow what is in it): dropped, with why", [bare.n.effects, words.n.effects, said(bare.r), said(words.r), Object.keys(words.r.why.shadow ?? {}).length], [undefined, undefined, [{ shadow: 1 }, {}], [{ shadow: 1 }, {}], 1]);
  const pic = { file: "out/a.png", sha256: IMG, w: 4, h: 4, scaleMode: "fill" as const };
  const inset = (from: "source" | "screenshot"): unknown => { const { n, r } = convert(el({ rect: CARD, media: "img", image: { ...pic, from }, effects: [shade(), shade({ type: "inner_shadow" })] })); return [n.effects, said(r)]; };
  is("a picture: the inset shadow is in one made of the element, and under one the page loaded (said)", [inset("screenshot"), inset("source")], [[[shade()], [{}, {}]], [[shade()], [{ shadow: 1 }, {}]]]);
  const layers = convert(el({ rect: CARD, background: "rgb(15, 23, 42)", backgroundImage: { ...pic, from: "source" }, layers: [RAMP, { ...pic, from: "source" }] }));
  is("fills: the colour, then the layers from the lowest up (CSS lists the top one first)", (layers.n.fills ?? []).map((f) => f.type), ["solid", "image", "gradient"]);
  const pageOf = convert(el({ rect: CARD, layers: [RAMP], text: txt("Words", { x: 20, y: 20, w: 60, h: 24 }) }));
  is("a text on a gradient is a frame with the text in it", [pageOf.n.fills, pageOf.n.children?.[0]?.text], [[RAMP], "Words"]);
  const text = convert(el({ rect: { ...CARD, h: 24 }, text: txt("Words", { ...CARD, w: 60, h: 24 }, { effects: [shade({ radius: 2 })] }) })), mixed = convert(el({ rect: { ...CARD, h: 24 }, text: txt("Words", { ...CARD, w: 60, h: 24 }, { shade: "mixed", mixed: true }) })), odd = convert(el({ rect: { ...CARD, h: 24 }, text: txt("Words", { ...CARD, w: 60, h: 24 }, { shade: "color" }) }));
  is("a text's shadow is the TEXT's; several in one text, or one in a colour that is not read, are said once", [text.n.text, text.n.effects, said(mixed.r), said(odd.r)], ["Words", [shade({ radius: 2 })], [{}, { "mixed-inline": 1 }], [{ "text-shadow": 1 }, {}]]);
  const inst = convert(el({ rect: CARD, instance: { component: "Card", props: {}, name: "Card" }, unwritten: [{ kind: "shadow", why: "instance" }] }));
  is("an instance's are its component's: counted, not written", [inst.n.effects, said(inst.r)], [undefined, [{ shadow: 1 }, {}]]);
  const inner = (o: Partial<CapEl>): unknown => { const { n, r } = convert(el({ rect: CARD, background: WHITE, insetBorder: [2, 2, 2, 2], effects: [shade({ type: "inner_shadow" })], ...o })); return [n.effects?.length ?? 0, said(r)]; };
  is("an inset shadow beside a border that is not written is said; not one in a picture, or that is dropped, nor an outer one",
    [inner({}), inner({ image: { ...pic, from: "screenshot" }, media: "svg" }), inner({ background: null }), inner({ effects: [shade()] })], [[1, [{}, { "shadow-inset": 1 }]], [0, [{}, {}]], [0, [{ shadow: 1 }, {}]], [1, [{}, {}]]]);

  // what Figma draws otherwise than the page (measured live): written so that it comes out the same, or said
  const got = (o: Partial<CapEl>): unknown => { const { n, r } = convert(el({ rect: CARD, background: WHITE, ...o })); return [(n.effects ?? []).map((e) => ("spread" in e ? e.spread : 0) ?? 0), n.clip ?? false, counts(r.stats.approximated), r.fits.length]; };
  const IN = shade({ type: "inner_shadow" }), border = (widths: [number, number, number, number], color = "rgb(147, 197, 253)"): Partial<CapEl> => ({ border: { widths, color, from: "border", align: "inside" }, insetBorder: widths }), SIX = border([6, 6, 6, 6]);
  const round = (from: "box-shadow" | "outline", align: "outside" | "center" | "inside", w = 8, color = "rgb(251, 191, 36)"): Partial<CapEl> => ({ border: { widths: [w, w, w, w], color, from, align } });
  is("an inset shadow inside a border: a spread bigger by the border on a frame that clips is the page's, nothing is said", [got({ ...SIX, effects: [IN] }), got({ ...SIX, effects: [{ ...IN, spread: 2 }, IN], clip: true })], [[[6], true, {}, 1], [[8, 6], true, {}, 1]]);
  is("…with an outer one beside it, only the inset one's is", got({ ...SIX, effects: [shade({ spread: -1 }), IN] }), [[-1, 6], true, {}, 1]);
  is("…a border whose sides differ: by the thinnest, and said", [got({ ...border([1, 1, 3, 1]), effects: [IN] }), got({ ...border([0, 0, 1, 0]), effects: [IN] })], [[[1], true, { "shadow-inset": 1 }, 1], [[0], true, { "shadow-inset": 1 }, 0]]);
  is("…a border one sees through, of several colours, or that is not written, hides none of it: as the page has it, and said",
    [got({ ...border([6, 6, 6, 6], "rgba(0, 0, 0, 0.2)"), effects: [IN] }), got({ ...SIX, approximated: ["border-colors"], effects: [IN] }), got({ insetBorder: [6, 6, 6, 6], effects: [IN] })], [[[0], false, { "shadow-inset": 1 }, 0], [[0], false, { "shadow-inset": 1, "border-colors": 1 }, 0], [[0], false, { "shadow-inset": 1 }, 0]]);
  is("…where something sticks out, or lies over the border (a frame that clips draws its stroke over that), the frame does not clip: said",
    [got({ ...SIX, effects: [IN], children: [chip(200, 60)] }), got({ ...SIX, effects: [IN], children: [chip(22, 60)] }), got({ ...SIX, effects: [IN], children: [chip(40, 60)] })], [[[0], false, { "shadow-inset": 1, "shadow-over": 1 }, 0], [[0], false, { "shadow-inset": 1, "shadow-over": 1 }, 0], [[6], true, {}, 1]]);
  is("a shadow beside a ring outside: a spread smaller by the ring on a frame that clips is the page's", [got({ ...round("box-shadow", "outside"), effects: [shade()] }), got({ ...round("box-shadow", "outside", 1), effects: [shade({ spread: 1 })] }), got({ ...round("outline", "outside", 2), effects: [shade()] }), got({ ...round("outline", "center", 2), effects: [shade()] })],
    [[[-8], true, {}, 1], [[0], true, {}, 1], [[-2], true, {}, 1], [[-1], true, {}, 1]]);
  is("…one that something sticks out of, a ring one sees through, or that a shadow is over: said", [got({ ...round("box-shadow", "outside"), effects: [shade()], children: [chip(200, 60)] }), got({ ...round("box-shadow", "outside", 1, "rgba(0, 0, 0, 0.05)"), effects: [shade()] }), got({ ...round("box-shadow", "outside"), overRing: true, effects: [shade()] })],
    [[[0], false, { "shadow-ring": 1, "shadow-children": 1 }, 0], [[-1], true, { "shadow-ring": 1 }, 1], [[-8], true, { "shadow-ring": 1 }, 1]]);
  is("…a ring alone, one inside, and an inset shadow beside a ring outside change nothing", [got(round("box-shadow", "outside")), got({ ...round("box-shadow", "inside", 1), effects: [shade()] }), got({ ...round("box-shadow", "outside"), effects: [IN] })], [[[], false, {}, 0], [[0], false, {}, 0], [[0], false, {}, 0]]);
  is("an inset shadow under a ring inside: a frame that clips draws the ring over it; one over it: a frame that does not; else said",
    [got({ ...round("box-shadow", "inside", 1), effects: [IN] }), got({ ...round("box-shadow", "inside", 1), overRing: true, effects: [IN] }), got({ ...round("box-shadow", "inside", 1), overRing: true, clip: true, effects: [IN] }), got({ ...round("box-shadow", "inside", 1), effects: [IN], children: [chip(200, 60)] })],
    [[[0], true, {}, 0], [[0], false, {}, 0], [[0], true, { "shadow-inset": 1 }, 0], [[0], false, { "shadow-inset": 1, "shadow-over": 1 }, 0]]);
  is("…under an outline centred on the edge, half of it inside: said, clipped or not; an outline inside is as a ring inside, one outside changes nothing",
    [got({ ...round("outline", "center", 4), effects: [IN] }), got({ ...round("outline", "center", 4), clip: true, effects: [IN] }), got({ ...round("outline", "inside", 4), effects: [IN] }), got({ ...round("outline", "outside", 4), effects: [IN] })],
    [[[0], false, { "shadow-inset": 1 }, 0], [[0], true, { "shadow-inset": 1 }, 0], [[0], true, {}, 0], [[0], false, {}, 0]]);
  // (4 px down, blurred 6: it is gone 10 px under the top edge, 2 px over the bottom one, 6 px from the sides)
  const over = (o: Partial<CapEl>): unknown => (got({ effects: [IN], ...o }) as unknown[])[2], AT = { "shadow-over": 1 };
  is("an inset shadow over what is in the box is said, where that lies under it", [over({ children: [chip(20, 20)] }), over({ children: [chip(40, 29)] }), over({ children: [chip(24, 60)] }), over({ children: [txt("Words", { x: 40, y: 24, w: 60, h: 18 })] }), over({ text: txt("Words", { x: 40, y: 24, w: 60, h: 18 }) })], [AT, AT, AT, AT, AT]);
  is("…not over what is clear of it, an empty box, or a box in it that paints nothing", [over({}), over({ children: [chip(40, 31)] }), over({ children: [chip(27, 97)] }), over({ children: [el({ rect: CARD, children: [chip(60, 60)] })] }), over({ children: [el({ rect: CARD, clip: true, children: [chip(60, 60)] })] }), over({ children: [chip(300, 20)] })], [{}, {}, {}, {}, {}, {}]);
  is("…a field's words where the browser draws them, not its whole box", [over({ text: txt("Typed", CARD, { control: true, words: { x: 36, y: 60, w: 40, h: 18, lines: 1 } }) }), over({ text: txt("Typed", CARD, { control: true, words: { x: 36, y: 24, w: 40, h: 18, lines: 1 } }) })], [{}, AT]);
  is("…with a spread, or a border, from where that puts it", [over({ effects: [{ ...IN, spread: 20 }], children: [chip(60, 40)] }), over({ ...SIX, children: [chip(40, 31)] }), over({ ...SIX, children: [chip(40, 37)] })], [AT, AT, {}]);
  is("an outer shadow follows what sticks out of a frame that does not clip: said, without a spread too; where nothing does, or the page cuts it off, it does not",
    [got({ effects: [shade()], children: [chip(200, 10)] }), got({ effects: [shade()], children: [chip(40, 40), txt("Words", { x: 36, y: 70, w: 60, h: 24 })] }), got({ effects: [shade()], clip: true, children: [chip(200, 10)] }), got({ effects: [IN], children: [chip(200, 60)] })],
    [[[0], false, { "shadow-children": 1 }, 0], [[0], false, {}, 0], [[0], true, {}, 0], [[0], false, { "shadow-over": 1 }, 0]]);
  is("a picture one sees through, or that could not be read for it: an outer shadow is said, an inset one is under it", [got({ seeThrough: "yes", effects: [shade()] }), got({ seeThrough: "unread", effects: [shade()] }), got({ effects: [shade()] })], [[[0], false, { "shadow-picture": 1 }, 0], [[0], false, { "shadow-picture-unread": 1 }, 0], [[0], false, {}, 0]]);
  const same3 = (o: Array<Partial<CapEl>>): number[] => convert(el({ rect: { x: 0, y: 0, w: 400, h: 700 }, children: o.map((p, i) => el({ rect: { x: 20, y: 20 + i * 120, w: 200, h: 100 }, background: WHITE, children: [txt("Words", { x: 36, y: 36 + i * 120, w: 60, h: 24 }), chip(p.zIndex ?? 40, 80 + i * 120)], ...p, zIndex: 0 })) })).r.candidates.map((c) => c.count);
  const low = { effects: [shade({ spread: -1 })] };
  is("cards alike but for something that sticks out of one are still one candidate; one without the shadow is not among them", [same3([low, { ...low, zIndex: 200 }, low]), same3([low, low, {}])], [[3], [2]]);
  // nothing new on a page that has neither
  const plain = convert(el({ rect: CARD, background: WHITE, radius: 8, children: [chip(40, 40), txt("Words", { x: 36, y: 70, w: 60, h: 24 })] }));
  is("a page without either: the very spec it had", JSON.stringify(plain.r.spec), JSON.stringify({ name: "t @400", box: { w: 400, h: 800 }, children: [{ name: "div", box: { w: 200, h: 100 }, fills: [{ type: "solid", color: "#ffffff" }], radius: 8, children: [{ name: "div", box: { w: 40, h: 20 }, fills: [{ type: "solid", color: "#010203" }], x: 20, y: 20 },
    { text: "Words", font: { family: "Inter", weight: "Regular", size: 16, color: "#18181b", lineHeight: { unit: "px", value: 24 } }, box: { w: 60, h: 24 }, autoResize: "width_and_height", x: 16, y: 50 }], x: 20, y: 20 }], key: "capture:t@400", fills: [{ type: "solid", color: "#ffffff" }], clip: true }));
  is("…and nothing said of them", [said(plain.r), plain.r.why, plain.r.shots], [[{}, {}], {}, []]);
}

console.log("a picture one sees through:");
const DISC = { w: 20, h: 20, data: new Uint8Array(Array.from({ length: 400 }, (_, i) => [16, 185, 129, Math.hypot((i % 20) - 9.5, Math.floor(i / 20) - 9.5) <= 10 ? 255 : 0]).flat()) };
const disc = encodePng(DISC, true);
{
  const pic = (bytes: Buffer, ext: "png" | "jpg" | "gif" = "png", w = 20, h = 20) => ({ bytes, ext, w, h }), sq = { w: 40, h: 40 }, none = [0, 0, 0, 0];
  const full = encodePng({ ...DISC, data: DISC.data.map((v, i) => (i % 4 === 3 ? 255 : v)) }, true), edge = encodePng({ ...DISC, data: DISC.data.map((v, i) => (i % 4 === 3 ? ((i >> 2) % 20 < 4 ? 0 : 255) : v)) }, true);
  is("a disc on nothing is; one with no hole in it, and one without an alpha channel, are not", [seeThrough(pic(disc), "fill", sq, none), seeThrough(pic(full), "fill", sq, none), seeThrough(pic(encodePng(DISC)), "fill", sq, none)], ["yes", null, null]);
  is("…nor is a disc on a round box, whose corners are cut off", [seeThrough(pic(disc), "fill", sq, [20, 20, 20, 20]), seeThrough(pic(disc), "fill", sq, [4, 4, 4, 4]), seeThrough(pic(disc), "fill", sq, [20, 20, 20, 0])], [null, "yes", "yes"]);
  is("…nor what is cut off at the sides of a picture that fills a narrower box", [seeThrough(pic(edge), "fill", { w: 20, h: 40 }, none), seeThrough(pic(edge), "fill", sq, none), seeThrough(pic(edge), "tile", { w: 20, h: 40 }, none)], [null, "yes", "yes"]);
  const jpg = pic(Buffer.from([0xff, 0xd8]), "jpg");
  is("a photo is not, but where it leaves some of its box free", [seeThrough(jpg, "fill", { w: 20, h: 40 }, none), seeThrough(jpg, "fit", sq, none), seeThrough(jpg, "fit", { w: 20, h: 40 }, none)], [null, null, "yes"]);
  // (a palette with see-through colours, 16-bit samples: png.ts reads neither)
  const chunk = (type: string, n: number): Buffer => { const b = Buffer.alloc(12 + n); b.writeUInt32BE(n, 0); b.write(type, 4, "latin1"); return b; }, head = (type: number, depth = 8): Buffer => { const b = Buffer.concat([disc.subarray(0, 33)]); b[24] = depth; b[25] = type; return b; };
  is("a PNG that says it can be and is not read is said to be so; one that says it cannot is not", [seeThrough(pic(Buffer.concat([head(3), chunk("PLTE", 3), chunk("tRNS", 1), chunk("IDAT", 1)])), "fill", sq, none), seeThrough(pic(Buffer.concat([head(6, 16), chunk("IDAT", 1)])), "fill", sq, none), seeThrough(pic(Buffer.concat([head(3), chunk("PLTE", 3), chunk("IDAT", 1)])), "fill", sq, none)], ["unread", "unread", null]);
  const gif = (clear: number, w = 20): Buffer => Buffer.from([...Buffer.from("GIF89a"), 20, 0, 20, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x21, 0xfe, 1, 65, 0, 0x21, 0xf9, 4, clear, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, w, 0, 20, 0, 0, 2, 2, 0x4c, 1, 0, 0x3b]);
  is("…a GIF by its see-through colour, or a first picture smaller than it is", [seeThrough(pic(gif(1), "gif"), "fill", sq, none), seeThrough(pic(gif(0), "gif"), "fill", sq, none), seeThrough(pic(gif(0, 10), "gif"), "fill", sq, none)], ["unread", null, "unread"]);
}

// ---------------------------------------------------------------- in the browser
const PNG = `data:image/png;base64,${Buffer.from(encodePng({ w: 4, h: 4, data: new Uint8Array(Array.from({ length: 16 }, () => [200, 220, 240, 255]).flat()) })).toString("base64")}`;
/** What each box of the page is styled with; its layer is found by its id. */
const BOXES: Record<string, { css: string; inside?: string; tag?: string; }> = {
  card: { css: "background:#fff;box-shadow:0 1px 3px rgb(0 0 0 / .1), 0 1px 2px -1px rgb(0 0 0 / .1)" },
  raised: { css: "background:#fff;position:relative;box-shadow:0 10px 15px -3px rgb(0 0 0 / .1), 0 4px 6px -4px rgb(0 0 0 / .1)", inside: '<i style="position:absolute;right:-8px;top:-8px;width:20px;height:20px;background:#f00"></i>' },
  dialog: { css: "background:#fff;box-shadow:0 25px 50px -12px rgb(0 0 0 / .25)" },
  button: { css: "background:#3b82f6;box-shadow:0 1px 2px rgb(0 0 0 / .05)" },
  field: { css: "background:#fff;box-shadow:inset 0 2px 4px rgb(0 0 0 / .06)" },
  ring: { css: "background:#fff;box-shadow:0 0 0 1px #cbd5e1" },
  ringed: { css: "background:#fff;box-shadow:0 0 0 1px #cbd5e1, 0 4px 6px -1px rgb(0 0 0 / .1)" },
  focus: { css: "background:#eee;box-shadow:0 0 0 2px #fff, 0 0 0 4px #3b82f6" },
  filler: { css: "background:#fff;box-shadow:0 0 0 0 rgba(0,0,0,0), 0 0 0 0 rgba(0,0,0,0), 0 0 0 0 rgba(0,0,0,0), 0 0 0 0 rgba(0,0,0,0), 0 1px 3px 0 rgb(0 0 0 / .1)" },
  nofill: { css: "border:1px solid #ccc;box-shadow:0 4px 6px rgb(0 0 0 / .1)" },
  heading: { css: "color:#111;height:auto;text-shadow:0 1px 2px rgb(0 0 0 / .4)", inside: "Heading" },
  hero: { css: "background:linear-gradient(135deg, #6366f1, #ec4899)" },
  scrim: { css: `background:linear-gradient(to top, rgb(0 0 0 / .7), transparent), url("${PNG}") 0 0 / cover` },
  bordered: { css: "background:linear-gradient(to bottom, #f00 0%, #00f 100%);border:6px solid #1e40af" },
  three: { css: "background:linear-gradient(90deg, #f00 0%, #ff0 30%, #00f 100%)" },
  hard: { css: "background:linear-gradient(90deg, #111 50%, #eee 50%)" },
  glow: { css: "background:radial-gradient(circle at 30% 20%, #fde68a, transparent 60%) #0f172a" },
  ellipse: { css: "background:radial-gradient(#fff, #000)" },
  pie: { css: "background:conic-gradient(from 90deg, #f00, #00f)" },
  two: { css: "background:linear-gradient(90deg, rgb(255 0 0 / 0) 20%, #f00), radial-gradient(circle closest-side, #0f0, transparent), #00f" },
  stripes: { css: "background:repeating-linear-gradient(45deg, #000 0 10px, #fff 10px 20px)" },
  dots: { css: "background:radial-gradient(#000 1px, transparent 1px) 0 0 / 16px 16px" },
  letters: { css: "background:linear-gradient(90deg, #f00, #00f);-webkit-background-clip:text;background-clip:text;color:transparent;height:auto", inside: "Letters" },
  hint: { css: "background:linear-gradient(#f00, 20%, #00f)" },
  corner: { css: "background:linear-gradient(to top right, #f00, #0f0 40%, #00f)" },
  wide: { css: "background:linear-gradient(200deg, #f00 -40px, #00f 150%)" },
  zoomed: { css: "zoom:1.5;width:100px;height:60px;background:linear-gradient(90deg, #f00 20px, #00f 60px)" },
  sized: { css: "background:linear-gradient(90deg, #f00, #00f) 50% 0 / 200% 100%" },
  gone: { css: "background:linear-gradient(90deg, #ffffff, transparent) #0f172a" },
  // (the colour of the page's gradient after it is not mixed here: the corner of an ellipse off the middle)
  corners: { css: "background:radial-gradient(closest-corner at 20% 70%, #f00, #ff0 50%, #00f)" },
};
/** What only near, or not at all: these are not held to the pixels. */
const NOT_DRAWN = new Set(["hint"]);
/** The colour the fills of a layer have at (u, v) of its box, as Figma draws them; null under a picture. */
function drawn(fills: readonly TreeFill[], u: number, v: number): [number, number, number] | null {
  let out: [number, number, number] = [255, 255, 255];
  for (const f of fills) {
    let c: { r: number; g: number; b: number; a?: number };
    if (f.type === "solid") c = parseHexColor(f.color) ?? { r: 0, g: 0, b: 0 };
    else if (f.type === "gradient") {
      const [[a, b, tx], [d, e, ty]] = f.transform, x = a * u + b * v + tx, y = d * u + e * v + ty;
      const t = f.kind === "GRADIENT_LINEAR" ? x : f.kind === "GRADIENT_RADIAL" ? Math.hypot(x - 0.5, y - 0.5) * 2 : ((Math.atan2(y - 0.5, x - 0.5) / (2 * Math.PI)) + 1) % 1;
      const i = f.stops.findIndex((s) => s.pos > t), hi = f.stops[i < 0 ? f.stops.length - 1 : i], lo = f.stops[i < 0 ? f.stops.length - 1 : Math.max(0, i - 1)];
      const p = parseHexColor(lo?.color), q = parseHexColor(hi?.color), k = lo && hi && hi.pos > lo.pos ? Math.min(1, Math.max(0, (t - lo.pos) / (hi.pos - lo.pos))) : 0;
      if (!p || !q) return null;
      c = { r: p.r + (q.r - p.r) * k, g: p.g + (q.g - p.g) * k, b: p.b + (q.b - p.b) * k, a: (p.a ?? 1) + ((q.a ?? 1) - (p.a ?? 1)) * k };
    } else c = { r: 200 / 255, g: 220 / 255, b: 240 / 255 }; // (the one picture here is of one colour)
    const a = c.a ?? 1;
    out = [out[0] * (1 - a) + c.r * 255 * a, out[1] * (1 - a) + c.g * 255 * a, out[2] * (1 - a) + c.b * 255 * a];
  }
  return out;
}

async function pages(browser: Browser): Promise<void> {
  let served = "";
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(served, { headers: { "content-type": "text/html; charset=utf-8" } }) });
  const url = `http://127.0.0.1:${server.port}/`;
  const capture = async (body: string, style = "", root: string | null = null, map: Parameters<typeof captureWidth>[2]["map"] = null): Promise<WidthResult> => {
    served = `<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;font:16px/24px Arial;color:#18181b;background:#fff}${style}</style></head><body>${body}</body></html>`;
    return await captureWidth(browser, 800, { url, name: "t", root, height: 600, ready: null, timeout: 30_000, outRel: "out", budget: new ImageBudget(), map });
  };
  const layer = (r: WidthResult, id: string): TreeNodeSpec | undefined => all(r.spec).find((n) => n.name?.endsWith("#" + id));
  try {
    const body = `<main>${Object.entries(BOXES).map(([id, b]) => `<div id="${id}" class="b" style="${b.css.replace(/"/g, "'")}">${b.inside ?? ""}</div>`).join("")}</main>`, css = "main{padding:40px}.b{width:240px;height:140px;margin:0 0 60px}";
    const r = await capture(body, css), shapes = (id: string): unknown => (layer(r, id)?.effects ?? []).map((e) => (e.type === "drop_shadow" || e.type === "inner_shadow" ? [e.type, e.color, e.offset?.x, e.offset?.y, e.radius, e.spread ?? 0] : e));
    console.log("a page's shadows:");
    is("a card: two, the lower one first, and it clips", [shapes("card"), layer(r, "card")?.clip], [[["drop_shadow", "#0000001a", 0, 1, 2, -1], ["drop_shadow", "#0000001a", 0, 1, 3, 0]], true]);
    is("one with a badge that sticks out does not clip", [shapes("raised"), layer(r, "raised")?.clip], [[["drop_shadow", "#0000001a", 0, 4, 6, -4], ["drop_shadow", "#0000001a", 0, 10, 15, -3]], undefined]);
    is("a dialog, a button, a field", [shapes("dialog"), shapes("button"), layer(r, "button")?.clip, shapes("field")], [[["drop_shadow", "#00000040", 0, 25, 50, -12]], [["drop_shadow", "#0000000d", 0, 1, 2, 0]], undefined, [["inner_shadow", "#0000000f", 0, 2, 4, 0]]]);
    is("a ring alone is the stroke it was, with no effect", [layer(r, "ring")?.strokes, layer(r, "ring")?.effects, layer(r, "ring")?.clip], [{ colors: ["#cbd5e1"], align: "outside", weight: 1 }, undefined, undefined]);
    is("a ring and a shadow are both there, the shadow's spread less by the ring", [layer(r, "ringed")?.strokes?.weight, shapes("ringed"), layer(r, "ringed")?.clip], [1, [["drop_shadow", "#0000001a", 0, 4, 6, -2]], true]);
    is("two rings are two shadows", [layer(r, "focus")?.strokes, shapes("focus")], [undefined, [["drop_shadow", "#3b82f6", 0, 0, 0, 4], ["drop_shadow", "#ffffff", 0, 0, 0, 2]]]);
    is("a framework's five entries are the one that draws; a box that paints nothing has none", [shapes("filler"), layer(r, "nofill")?.effects], [[["drop_shadow", "#0000001a", 0, 1, 3, 0]], undefined]);
    const heading = all(r.spec).find((n) => n.text === "Heading");
    is("a heading's is on its TEXT", heading?.effects, [{ type: "drop_shadow", color: "#00000066", offset: { x: 0, y: 1 }, radius: 2 }]);

    console.log("its gradients, against what the browser draws:");
    const kinds = (id: string): string[] => (layer(r, id)?.fills ?? []).map((f) => (f.type === "gradient" ? f.kind.slice(9).toLowerCase() : f.type));
    is("in their order, over the colour", [kinds("scrim"), kinds("two"), kinds("glow"), kinds("pie")], [["image", "linear"], ["solid", "radial", "linear"], ["solid", "radial"], ["angular"]]);
    const pg = await browser.newPage({ viewport: { width: 800, height: 600 } });
    try {
      await pg.goto(url);
      for (const id of Object.keys(BOXES)) {
        const fills = layer(r, id)?.fills ?? [];
        if (!fills.some((f) => f.type === "gradient") || NOT_DRAWN.has(id)) continue;
        const d = decodePng(await pg.locator("#" + id).screenshot()), off: string[] = [];
        let worst = 0;
        // (away from the edges, a hard one's and a turn's start among them)
        for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
          const x = Math.floor(((i + 0.62) / 9.3) * d.w), y = Math.floor(((j + 0.57) / 9.3) * d.h), want = drawn(fills, (x + 0.5) / d.w, (y + 0.5) / d.h), got = [...d.data.slice((y * d.w + x) * 4, (y * d.w + x) * 4 + 3)];
          const by = want ? Math.max(...want.map((v, k) => Math.abs(v - (got[k] ?? 0)))) : 255;
          worst = Math.max(worst, by);
          if (by > 4) off.push(`${x},${y}: ${got.join("/")} not ${want?.map(Math.round).join("/")}`);
        }
        check(`${id}: every one of 81 places is the page's colour (at most ${worst.toFixed(1)} of 255 off${off.length ? `; ${off.length} off: ${off.slice(0, 3).join("; ")}` : ""})`, off.length === 0);
      }
    } finally { await pg.close(); }

    console.log("what is not written is said:");
    is("dropped and approximated, by kind", [counts(r.stats.dropped), counts(r.stats.approximated)], [{ shadow: 1, gradient: 3 }, { "gradient-hint": 1, "shadow-spread": 1, "shadow-children": 1 }]);
    is("…and why, in the notes", r.notes.filter((n) => /not written/.test(n)), [
      "shadow not written on 1 element(s): on a box that paints nothing itself, whose contents Figma would shadow (1)",
      "gradient not written on 3 element(s): a repeating gradient (1); one that is tiled, or does not fill its box once (background-size, -position, -repeat) (1); one in the letters of a text (background-clip: text) (1)"]);
    is("…a shadow whose spread is fitted to its ring is said too (it is bound to no effect style), by how many layers", [r.notes.filter((n) => /another spread/.test(n)).map((n) => n.slice(0, 10)), r.fits.length > 0, (await capture(`<div style="height:40px;background:#fff;box-shadow:0 1px 2px #000"></div>`)).notes.filter((n) => /another spread/.test(n))], [[`${r.fits.length} layer(s)`], true, []]);
    const again = await capture(body, css);
    check("captured again, the page is the same bytes: a re-send has nothing to write", JSON.stringify(again.spec) === JSON.stringify(r.spec));

    console.log("landed by the plugin (on a fake file), and sent again:");
    {
      const some = Object.keys(BOXES).filter((id) => id !== "scrim"), html = `<main>${some.map((id) => `<div id="${id}" class="b" style="${BOXES[id]?.css.replace(/"/g, "'")}">${BOXES[id]?.inside ?? ""}</div>`).join("")}</main>`;
      const one = await capture(html, css), two = await capture(html, css), w = await treeWorld({ fonts: one.stats.fonts.map((f) => [f.family, f.style] as const) });
      await w.allowEdits();
      const first = await w.api.applyWrites([{ op: "createTree", tree: one.spec }]), node = (id: string): FakeNode | undefined => w.alive().find((n) => typeof n.name === "string" && n.name.endsWith("#" + id));
      const types = (v: unknown): unknown => (Array.isArray(v) ? v.map((x: unknown) => (typeof x === "object" && x !== null && "type" in x ? x.type : null)) : null);
      is("each lands on its layer", [first.ok, types(node("card")?.effects), types(node("field")?.effects), types(node("hero")?.fills), types(node("glow")?.fills), types(node("pie")?.fills), node("card")?.clipsContent], [true, ["DROP_SHADOW", "DROP_SHADOW"], ["INNER_SHADOW"], ["GRADIENT_LINEAR"], ["SOLID", "GRADIENT_RADIAL"], ["GRADIENT_ANGULAR"], true]);
      is("no warning of a spread Figma would not draw, but for the one that is counted", (first.warnings ?? []).filter((x) => /spread/i.test(x)).length, 1);
      const second = await w.api.applyWrites([{ op: "createTree", tree: two.spec }]);
      check(`the unchanged page, captured and sent again, writes nothing (${second.error ?? JSON.stringify(second.applied)})`, second.ok && second.applied[0]?.unchanged === true);
    }

    console.log("texts, controls and the page itself:");
    const t = await capture(`<div style="text-shadow:0 1px 1px #000"><p>One</p><p>Two <b>bold</b></p></div><p>Some <b style="text-shadow:0 0 2px #f00">glow</b></p><p style="text-shadow:0 1px 0 color(display-p3 1 0 0)">Unread</p><input value="Typed" style="text-shadow:1px 1px 0 #00f">`);
    is("one that is inherited is on every text under it, a text with a word of its own shadow is said, as one in a colour not read", [all(t.spec).flatMap((n) => (n.text !== undefined ? [[n.text, n.effects?.length ?? 0]] : [])), counts(t.stats.dropped), counts(t.stats.approximated)["mixed-inline"]],
      [[["One", 1], ["Two bold", 1], ["Some glow", 0], ["Unread", 0], ["Typed", 1]], { "text-shadow": 1 }, 1]);
    const G = "linear-gradient(90deg, #f00, #00f)", tall = '<p style="height:900px;margin:0">x</p>';
    const pageOf = async (style: string, html = tall): Promise<unknown> => { const q = await capture(html, style), of = (n: TreeNodeSpec | undefined): unknown => (n?.fills ?? []).map((f) => (f.type === "solid" ? f.color : f.type)); return [of(q.spec), of(q.spec.children?.find((c) => c.name === "body")), counts(q.stats.dropped)]; };
    is("a page's gradient on <body> is the page's own fill, over its colour", await pageOf(`body{background:#0f0 ${G}}`), [["#00ff00", "gradient"], [], {}]);
    is("…on <html> too, and <body>'s own colour is a layer on it", [await pageOf(`html{background:${G}}body{background:none}`), await pageOf(`html{background:${G}}body{background:#fff;margin:20px}`)], [[["#ffffff", "gradient"], [], {}], [["#ffffff", "gradient"], ["#ffffff"], {}]]);
    is("…on <body>, when <html> paints the page: on <body>'s own layer", await pageOf(`html{background:#0f0}body{margin:20px;background:${G}}`), [["#00ff00"], ["gradient"], {}]);
    is("…a page shorter than its window, whose gradient starts again below it, is said", await pageOf(`body{background:${G}}`, "<p>x</p>"), [["#ffffff"], [], { gradient: 1 }]);
    const part = await capture(`<div id="a" style="background:${G};box-shadow:0 4px 8px 2px #000;padding:8px">Part</div>`, "", "#a");
    is("--root: the element's gradient and shadow are the root's", [part.spec.fills?.map((f) => f.type), part.spec.effects?.length, counts(part.stats.approximated)], [["solid", "gradient"], 1, {}]);
    const svg = await capture(`<svg id="s" width="40" height="40" style="display:block;background:${G};box-shadow:0 0 0 2px #f00, inset 0 0 4px #000"><circle r="9"/></svg>`);
    is("a picture made of its element has its gradient and inset shadow in it; the ring round it is a shadow", [layer(svg, "s")?.fills?.map((f) => f.type), layer(svg, "s")?.effects, counts(svg.stats.dropped), svg.shots.length], [["image"], [{ type: "drop_shadow", color: "#ff0000", offset: { x: 0, y: 0 }, radius: 0, spread: 2 }], {}, 1]);
    const bd = "height:40px;background:#fff;box-shadow:inset 0 1px 0 #f00", kinds2 = (q: WidthResult): unknown => [counts(q.stats.dropped), counts(q.stats.approximated)];
    is("an inset shadow in a border that does not show is said to start elsewhere; in one that does, without a border, or with a ring for one, it does not",
      [kinds2(await capture(`<div style="${bd};border:1px solid #ccc"></div><div style="${bd};border:8px solid transparent"></div>`)), kinds2(await capture(`<div style="${bd}, 0 0 0 1px #ccc"></div><div style="height:40px;background:#fff;border:1px solid #ccc;box-shadow:0 1px 2px #000"></div>`))], [[{}, { "shadow-inset": 1 }], [{}, {}]]);
    // (the page paints an outline over a line drawn by a hard inset shadow: one stroke is written, the outline, and the line stays a shadow)
    const HARD = "inset 0 12px 0 #1f2937", OUT = "outline:4px solid #fbbf24;outline-offset:", box = (css2: string): string => `<div id="x" style="height:100px;background:#fff;${css2}"></div>`;
    const lineOf = async (css2: string): Promise<unknown> => { const q = await capture(box(css2)), n = layer(q, "x"), s = n?.strokes; return [s ? [s.colors?.[0], s.align, s.weight ?? s.weights] : null, (n?.effects ?? []).map((e) => ("offset" in e ? `${e.type} ${e.offset?.x},${e.offset?.y}` : e.type)), counts(q.stats.dropped), counts(q.stats.approximated)]; };
    const IN12 = ["inner_shadow 0,12"], AMBER = (align: string): unknown => ["#fbbf24", align, 4];
    is("a line drawn by a hard inset shadow under an outline centred on the edge: the outline is the stroke, the line a shadow, and it is said, clipped or not",
      [await lineOf(`overflow:hidden;${OUT}-2px;box-shadow:${HARD}`), await lineOf(`${OUT}-2px;box-shadow:${HARD}`)], [[AMBER("center"), IN12, {}, { "shadow-inset": 1 }], [AMBER("center"), IN12, {}, { "shadow-inset": 1 }]]);
    is("…under an outline inside or outside: the outline is the stroke, the line a shadow under it",
      [await lineOf(`${OUT}-4px;box-shadow:${HARD}`), await lineOf(`${OUT}0;box-shadow:${HARD}`)], [[AMBER("inside"), IN12, {}, {}], [AMBER("outside"), IN12, {}, {}]]);
    is("…lines on two sides under an outline: the outline is the stroke, both lines are shadows",
      await lineOf(`${OUT}-2px;box-shadow:${HARD}, inset 6px 0 0 #dc2626`), [AMBER("center"), ["inner_shadow 6,0", "inner_shadow 0,12"], {}, { "shadow-inset": 1 }]);
    is("…without an outline the line is the stroke as before, and in a border it is a shadow",
      [await lineOf(`box-shadow:${HARD}`), await lineOf(`border:12px solid #93c5fd;box-shadow:${HARD}`)], [[["#1f2937", "inside", { top: 12, right: 0, bottom: 0, left: 0 }], [], {}, {}], [["#93c5fd", "inside", 12], IN12, {}, {}]]);
    // A layer drawn here as Figma draws it (its shadow round it and its outside stroke, its inner one from its own edge, the stroke over
    // that: measured live) against the browser's own pixels.
    const figma = (n: TreeNodeSpec | undefined, w: number, h: number): string => {
      const s = n?.strokes, wide = s?.weight ?? 0, out = s?.align === "outside" ? wide : 0, rad = typeof n?.radius === "number" ? n.radius : 0, color = s?.colors?.[0] ?? "", fill = n?.fills?.[0];
      const list = (type: string): string => (n?.effects ?? []).flatMap((e) => (e.type === type && "offset" in e ? [`${type === "inner_shadow" ? "inset " : ""}${e.offset?.x}px ${e.offset?.y}px ${e.radius}px ${(n?.clip && e.spread) || 0}px ${e.color}`] : [])).reverse().join(",") || "none";
      return `<div style="position:absolute;left:${40 - out}px;top:${40 - out}px;width:${w + 2 * out}px;height:${h + 2 * out}px;border-radius:${rad ? rad + out : 0}px;box-shadow:${list("drop_shadow")}"></div><div style="position:absolute;left:40px;top:40px;width:${w}px;height:${h}px;border-radius:${rad}px;background:${fill?.type === "solid" ? fill.color : ""};box-shadow:${list("inner_shadow")}"></div>` +
        `<div style="position:absolute;left:${40 - out}px;top:${40 - out}px;width:${w + 2 * out}px;height:${h + 2 * out}px;border-radius:${rad ? rad + out : 0}px;border:${wide}px solid ${color || "transparent"}"></div>`;
    };
    for (const [what, css2] of [["an inset shadow in a border", "border:6px solid #93c5fd;box-shadow:inset 0 6px 0 #dc2626"], ["…blurred, spread, in a round one", "border:3px solid #93c5fd;border-radius:14px;box-shadow:inset 2px 3px 8px 2px rgb(0 0 0 / .6)"], ["two, and one outside", "border:4px solid #93c5fd;box-shadow:inset 0 4px 4px #dc2626,inset -3px 0 0 1px #059669,0 6px 6px -2px rgb(0 0 0 / .6)"],
      ["a shadow under a thick ring", "box-shadow:0 0 0 8px #fbbf24,0 16px 0 #1f2937"], ["…blurred, spread, round a round one", "border-radius:12px;box-shadow:0 0 0 2px #fbbf24,0 6px 12px 3px rgb(0 0 0 / .6)"], ["…smaller than its box", "box-shadow:0 0 0 1px #cbd5e1,0 10px 15px -3px rgb(0 0 0 / .6)"], ["one under an outline", "outline:4px solid #fbbf24;box-shadow:0 12px 0 #1f2937"], ["an inset one under a ring inside", "box-shadow:inset 0 0 0 3px #fbbf24,inset 0 8px 4px #1f2937"]] as const) {
      const q = await capture(`<div id="x" style="position:absolute;left:40px;top:40px;width:200px;height:100px;background:#ffffff;${css2}"></div>`), pg = await browser.newPage({ viewport: { width: 280, height: 200 } });
      try {
        const a = await (async () => { await pg.goto(url); return decodePng(await pg.screenshot()); })();
        await pg.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:#fff}</style>${figma(layer(q, "x"), 200, 100)}`);
        const b = decodePng(await pg.screenshot()), n = layer(q, "x"), rad = typeof n?.radius === "number" ? n.radius : 0, wide = n?.strokes?.weight ?? 0;
        // (along a round corner the three layers here mix their edges, one drawing does not)
        const arc = (i: number): boolean => { const x = (i >> 2) % 280, y = Math.floor((i >> 2) / 280), cx = x < 140 ? 40 + rad - x : x - 239 + rad, cy = y < 90 ? 40 + rad - y : y - 139 + rad; return rad > 0 && cx > 0 && cy > 0 && [-wide, 0, wide].some((o) => Math.abs(Math.hypot(cx, cy) - rad - o) < 2); };
        const worst = Math.max(...a.data.map((v, i) => (arc(i) ? 0 : Math.abs(v - (b.data[i] ?? 0)))));
        check(`${what}: drawn as Figma draws the layer, it is the page's (at most ${worst} of 255 off), and nothing is said (${JSON.stringify(counts(q.stats.approximated))})`, worst <= 12 && same(q.stats.approximated, {}));
      } finally { await pg.close(); }
    }
    const DISC64 = `data:image/png;base64,${disc.toString("base64")}`, img = (css2: string, src = DISC64): string => `<img src="${src}" style="display:block;width:60px;height:60px;box-shadow:0 4px 6px #000;${css2}">`;
    const pics = async (...h: string[]): Promise<unknown> => { const out: unknown[] = []; for (const x of h) out.push(counts((await capture(x)).stats.approximated)); return out; };
    is("a picture with holes and a shadow is said; not one on a colour, cut round, without holes, or without a shadow", await pics(img(""), img("background:#fff"), img("border-radius:50%"), img("", PNG), img("box-shadow:none")), [{ "shadow-picture": 1 }, {}, {}, {}, {}]);
    is("…a background, a drawing, and a gradient that ends in nothing, too; not one over another that hides all", await pics(...[`url('${DISC64}') 0 0/cover`, "linear-gradient(#f00, transparent)", "linear-gradient(#f00, rgb(255 0 0 / .4))", `url('${DISC64}') 0 0/cover, url('${PNG}') 0 0/cover`].map((b) => `<div style="width:60px;height:60px;box-shadow:0 4px 6px #000;background:${b.replace(/"/g, "'")}"></div>`), `<svg width="40" height="40" style="display:block;box-shadow:0 4px 6px #000"><circle cx="20" cy="20" r="9"/></svg>`, `<svg width="40" height="40" style="display:block;background:#fff;border-radius:9px;box-shadow:0 4px 6px #000"><circle cx="20" cy="20" r="9"/></svg>`),
      [{ "shadow-picture": 1 }, { "shadow-picture": 1 }, {}, {}, { "shadow-picture": 1 }, {}]);
    const SET = `image-set(url('${PNG}') 1x)`;
    is("a picture that is no url(), beside a gradient or alone, is said", [kinds2(await capture(`<div style="height:40px;background-image:${SET}, ${G}"></div>`)), kinds2(await capture(`<div style="height:40px;background-image:${SET}"></div>`)), kinds2(await capture(`<div style="height:40px;background-image:url('${PNG}'), ${G}"></div>`)), kinds2(await capture(tall, `html{background-image:${SET}, ${G}}`))],
      [[{ image: 1 }, {}], [{ image: 1 }, {}], [{}, {}], [{ image: 1 }, {}]]);
    const faded = await capture(`<p><span style="opacity:.5;text-shadow:0 1px 2px #000">All of it</span></p><p style="text-shadow:0 1px 2px #000">Part <span style="opacity:.5">of it</span></p><p>None <span style="opacity:.5">here</span></p><style>#h::placeholder{opacity:.5;color:#000}#o::placeholder{text-shadow:none}</style><input id="h" placeholder="Hint" style="text-shadow:0 1px 2px #000"><input id="o" placeholder="Other" style="text-shadow:0 1px 2px #000">`);
    is("a shadow fades with its words: all of them, or a placeholder's; words that fade otherwise have several", [all(faded.spec).flatMap((n) => (n.text !== undefined ? [[n.text, n.effects?.map((e) => ("color" in e ? e.color : "")) ?? []]] : [])), counts(faded.stats.approximated)["mixed-inline"]],
      [[["All of it", ["#00000080"]], ["Part of it", []], ["None here", []], ["Hint", ["#00000080"]], ["Other", []]], 1]);
    is("<body>'s border is not in the way of its gradient on the page", await pageOf(`body{background:${G};border:2px solid #000;margin:20px}`), [["#ffffff", "gradient"], [], {}]);
    const map = mapEntriesByCode({ components: { s: { figma: { name: "Card", key: "c3".repeat(20) }, code: { module: "@/ui/card", export: "Card" }, props: {} } } });
    const cards = await capture(["0 1px 2px lab(50 20 20)", "0 1px 2px #000", "none"].map((s) => `<div data-component="Card" style="height:40px;background:#fff;box-shadow:${s};text-shadow:${s}">Card</div>`).join(""), "", null, map);
    is("an instance's in a colour that is not read are said like the others", [counts(cards.stats.dropped), cards.instances.count], [{ shadow: 2, "text-shadow": 2 }, 3]);
    const plain = await capture(`<div style="background:#eee;border:1px solid #ccc;padding:8px">Plain <b>words</b></div><svg width="9" height="9"><circle r="4"/></svg>`);
    check("a page without either says nothing of them", !/effects|gradient/.test(JSON.stringify(plain.spec)) && same(plain.stats.dropped, {}) && plain.shots.length === 0 && !plain.notes.some((n) => /not written/.test(n)));
  } finally { await server.stop(true); }
}

const res = resolvePlaywright(ROOT), launched = res.ok ? await launch(res, ROOT, undefined) : { error: res.reason };
if ("error" in launched) {
  if (process.env.CI === "true") check(`chromium is there (${launched.error})`, false);
  else console.log(`SKIPPED the pages: ${launched.error}`);
} else try { await pages(launched.browser); } finally { await launched.browser.close(); }
report();

// A captured page with form controls, checked against the page (`capture-page --verify`, #522). In a capture an <input>,
// <select> or <textarea> is the element its frame was made from, and the value or placeholder it shows is the TEXT inside.
//   - a page of them, written as the capture made it, passes: every value of a control and of its words compared;
//   - a control that really differs (paint, size, words, their place) fails, on that layer; so does one the page changed since;
//   - what a control draws that is in no text of the page (a password's dots, a list box's options, the browser's own label,
//     a select's arrow: #528) is written and compared, a password's own characters in no file; an option the page shows and
//     the file has no layer for is no pass; an arrow or a picture is listed as not checked;
//   - a design→code verify of the same page is as before: a frame's id on an <input> is not graded, and no `controls`.
// The export is made from the spec, with the ink bounds Figma gave for these words (read live, Arial 14 px).
// Locally the browser half prints SKIPPED when chromium is not installed; in CI (CI=true) that is a failure.
//   bun test/capture-verify-controls.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, report } from "./assert.ts";
import type { IrNode } from "../bridge/src/doc-types.ts";
import { nodeKind, type TreeNodeSpec } from "../bridge/src/tree-spec.ts";
import { decodePng, type Rgba } from "../bridge/src/png.ts";
import { arrowIn, arrowPng } from "../design-to-code/capture-control.ts";
import { withoutHidden } from "../design-to-code/probe-control.ts";
import { runAsync, type ProcResult } from "../design-to-code/proc.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const CI = !!process.env.CI;
const project = fs.mkdtempSync(path.join(os.tmpdir(), "dt-controls-"));
fs.writeFileSync(path.join(project, "package.json"), "{}\n");
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(project, "node_modules"), process.platform === "win32" ? "junction" : "dir");
const bun = async (script: string, args: string[]): Promise<ProcResult> =>
  await runAsync(process.execPath, ["--no-install", "--no-env-file", path.join(ROOT, "claude-plugin", "scripts", script + ".js"), ...args], { cwd: project, timeoutMs: 400_000 }).done;

const CSS = `body { margin: 0; background: #f3f4f6; font: 14px/20px Arial; color: #111827; } main { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; padding: 24px; }
  p { margin: 0; } .f { box-sizing: border-box; width: 240px; height: 40px; padding: 8px 12px; border: 1px solid #9ca3af; border-radius: 6px; background: #ffffff; color: #111827; font: 14px/20px Arial; }`;
const page = (body: string, css = ""): string => `<!doctype html><meta charset="utf-8"><style>${CSS}${css}</style><main>${body}</main>`;
const good = `<input class="f" value="Ada Lovelace"><input class="f" placeholder="Your e-mail"><input class="f" value="42" style="text-align:right"><input class="f" value="Centre" style="text-align:center">
<input class="f" placeholder="Placeholder hint"><input class="f"><select class="f"><option>One</option><option selected>Second choice</option></select><select class="f" style="appearance:none"><option>Plain list</option></select>
<textarea class="f" style="height:72px">First line\nand a second</textarea><input class="f" type="submit" value="Save" style="background:#2563eb;color:#ffffff"><input class="f" value="42">`;
const SECRET = "hunter2-real";
const LONG = Array.from({ length: 40 }, (_, i) => `<option${i === 20 ? " selected" : ""}>Row ${i}</option>`).join("");
const ODD = `<input class="f" type="password" value="${SECRET}" placeholder="Not this"><input class="f" type="password" placeholder="Password hint"><input class="f" value="${SECRET}" style="-webkit-text-security:square">
<select size="5" multiple style="width:200px;font:14px Arial"><option>First row</option><option selected>Second row</option><optgroup label="Group A"><option label="Labelled">x</option><option disabled>Off row</option></optgroup></select>
<select size="3" style="width:120px;font:14px Arial">${LONG}</select><input type="submit"><input type="submit" value=""><input type="checkbox" checked>
<select class="f arrow"><option>With an arrow</option></select>`;
const pages: Record<string, string> = {
  "/good": page(good),
  // …since the capture: another value, a value in the empty field, a placeholder of its own colour
  "/changed": page(good.replace("Ada Lovelace", "Grace Hopper").replace('<input class="f"><select', '<input class="f" value="Typed"><select'), " ::placeholder { color: #ff0000; }"),
  "/odd": page(ODD),
  "/review": page(`<p>Password: admin</p><input type="password" value="admin"><select size="4" style="width:200px;font:14px Arial"><optgroup label="Padded" style="padding:14px 0 0 30px"><option>In it</option></optgroup><optgroup label="Mid" style="text-align:center"></optgroup></select>
<div style="overflow:clip;height:10px"><select style="width:150px"><option>Cut off</option></select></div><select style="width:150px"><option>Whole</option></select><select style="writing-mode:vertical-rl"><option>Down</option></select>`),
  "/plain-word": page(`<div data-component="Secret" data-props='{"value":"password","hint":"was password","type":"password"}'><input type="password" value="password"></div>`),
  "/two": page(`<div data-component="Secret" data-props='{"value":"hunter2024","hint":"now hunter2024"}'><input type="password" value="hunter"><input type="password" value="hunter2024"></div>
<div data-component="Secret" data-props='{"value":"hunter2024","hint":"hunters"}'>Weak</div><div data-component="Secret" data-props='{"value":"x","hint":"Show hunter"}'>Show hunter</div><div data-component="Secret" data-props='{"value":"2","hint":"2"}'>Two</div><input type="password" maxlength="1" value="2"><input type="submit" value="Flexed" style="display:inline-flex;padding:8px;border:0">`),
  "/many": page(Array.from({ length: 120 }, (_, i) => `<select style="width:${80 + i}px"><option>One</option></select>`).join("")),
  "/tagged": page(`<div data-dt-node="24:1"><input class="f" data-dt-node="24:8" value="${SECRET}" style="-webkit-text-security:square"></div>`),
  "/unread": page(`<select class="f" style="clip-path:inset(0 60px 0 0)"><option>No arrow in view</option></select>`),
  "/mapped": page(`<div data-component="Secret" data-props='{"value":"${SECRET}","hint":"was ${SECRET}"}'><input type="password" value="${SECRET}"></div>`),
  "/odd-changed": page(ODD.replace(SECRET, SECRET + "9").replace("Second row", "Other row").replace('type="submit"', 'type="reset"').replace('class="f arrow"', 'class="f" style="appearance:none"')),
};
// each of these is drawn with something the plain ones do not have: compared as the page draws it, or not at all
const EDGE: Record<string, string> = {
  tabular: '<input class="f" value="1234 tabular numbers" style="font-variant-numeric:tabular-nums">', spaces: '<textarea class="f" style="height:72px">mid  double</textarea>', rtl: '<input class="f" dir="rtl" value="Centre">',
  lacksArea: '<textarea class="f" style="height:72px;font-family:NoSuchFont,Arial">Other face</textarea>', lacksSelect: '<select class="f" style="font-family:NoSuchFont,Arial"><option>Another face</option></select>', lacksHint: '<input class="f lacks" placeholder="Third face">',
  tab: '<textarea class="f" style="height:72px">a\tb tab</textarea>',
  tabIndent: '<textarea class="f" style="height:72px;text-indent:20px">a\tindent</textarea>',
  indent: '<input class="f" value="Indented" style="text-indent:40px">', scaled: '<input class="f" value="Scaled field" style="transform:scale(1.5)">', number: '<input class="f" type="number" value="7" style="text-align:right">', turned: '<input class="f" value="Turned" style="transform:rotate(20deg)">',
  dots: '<input class="f" value="Hidden words" style="-webkit-text-security:disc">', courier: '<input class="f courier" placeholder="Other font">',
};
pages["/edge"] = page(Object.values(EDGE).join(""), " .courier::placeholder { font-family: 'Courier New', monospace; } .lacks { font-family: NoSuchFont, Arial; }");
pages["/masked"] = page(`<p style="-webkit-text-security:disc">${SECRET}</p><p>Card <span style="-webkit-text-security:disc">${SECRET}</span> ends</p><button style="-webkit-text-security:disc">${SECRET}</button><input placeholder="Plain"><div tabindex="0">Code <span style="-webkit-text-security:disc">7q9</span></div><div tabindex="0">Pin ${[...`95`].map((c) => `<span style="-webkit-text-security:disc">${c}x</span>`).join("")}</div><span id="n1" style="display:none">Nm <span style="-webkit-text-security:disc">7q9</span></span><nav aria-labelledby="n1"><p>One</p></nav><nav aria-labelledby="n1"><p>Two</p></nav><input value="two  gaps">`);
pages["/words"] = page("<p>Placeholder copy</p>");
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => new Response(pages[new URL(req.url).pathname] ?? "", { headers: { "content-type": "text/html" } }) });
const base = `http://127.0.0.1:${server.port}`;

/** the ink of each text: how far into its box it starts, and how wide it is, as Figma gave them (renderBox) */
const INK: Record<string, [number, number]> = { "Ada Lovelace": [-0.02, 84.33], "Your e-mail": [0.04, 69.31], Centre: [86.67, 40.77], "Placeholder hint": [1.08, 99.3], "Second choice": [0.63, 90.69],
  "Plain list": [1.08, 51], "1234 tabular numbers": [0.7, 133.2], "mid  double": [0.9, 74.2], "a\tb tab": [0.5, 62.2], "a\tindent": [0.5, 48], Indented: [1, 53.6], "Scaled field": [0.6, 74.6], Turned: [0.3, 44.8], "Hidden words": [1, 86], "Other font": [0.6, 82.8], "First line\nand a second": [0.51, 82.61], Save: [91.67, 30.71] };
/** the export Figma gives of the written screen: ids in order, boxes in page space, each text with its ink */
function written(spec: TreeNodeSpec, prefix: string): IrNode {
  let n = 0;
  const node = (s: TreeNodeSpec, at: { x: number; y: number } | null): IrNode => {
    const out: IrNode = { id: prefix + ++n, type: nodeKind(s) === "TEXT" ? "TEXT" : "FRAME", name: s.name ?? s.text ?? "Frame" };
    if (s.box) out.box = { w: s.box.w, h: s.box.h, ...(at ?? {}) };
    if (s.fills) out.fills = s.fills.flatMap((p): NonNullable<IrNode["fills"]> => (p.type === "solid" && typeof p.color === "string" ? [{ type: "solid", color: p.color }] : p.type === "image" ? [{ type: "image" }] : []));
    if (s.radius !== undefined) out.radius = s.radius;
    if (s.strokes) out.strokes = { colors: (s.strokes.colors ?? []).flatMap((c) => (typeof c === "string" ? [c] : [])), align: "inside", weight: s.strokes.weight ?? 1 };
    if (s.strokesInLayout) out.strokesInLayout = true;
    if (s.layout) out.layout = { ...s.layout };
    if (s.text !== undefined) {
      const colour = s.font?.color, ink = s.text === "42" ? (s.font?.align === "right" ? [198.59, 14.66] : [0.3, 14.66]) : s.text === "7" ? [(s.box?.w ?? 0) - 7.4, 6.8] : INK[s.text], x = at?.x ?? 37;
      out.text = s.text;
      out.autoResize = "truncate";
      if (ink && out.box) out.renderBox = { x: x + (ink[0] ?? 0), y: at?.y ?? 0, w: ink[1] ?? 0, h: 10 };
      out.font = { ...(s.font?.family ? { family: s.font.family } : {}), ...(s.font?.weight ? { weight: s.font.weight } : {}), ...(typeof s.font?.size === "number" ? { size: s.font.size } : {}),
        ...(s.font?.align ? { align: s.font.align } : {}), ...(s.font?.valign ? { valign: s.font.valign } : {}), ...(typeof colour === "string" ? { color: colour } : {}) };
      if (typeof colour === "string") out.fills = [{ type: "solid", color: colour }];
    }
    // (main's children are placed by its auto-layout: 24 px in; a control's text by its own x and y)
    const kids = (s.children ?? []).map((c) => node(c, typeof c.x === "number" && typeof c.y === "number" ? { x: (at?.x ?? 24) + c.x, y: (at?.y ?? 0) + c.y } : null));
    if (kids.length) out.children = kids;
    return out;
  };
  return node(spec, { x: 0, y: 0 });
}
const walk = (n: IrNode): IrNode[] => [n, ...(n.children ?? []).flatMap(walk)];
fs.writeFileSync(path.join(project, "map.json"), JSON.stringify({ version: 1, components: { s: { figma: { name: "Secret", key: "c3".repeat(20) }, code: { module: "@/ui/secret", export: "Secret" }, props: { Value: { kind: "string", codeProp: "value" }, Hint: { kind: "string", codeProp: "hint" }, Type: { kind: "enum", codeProp: "type", values: { Password: "password", Text: "text" } } } } } }));
const readJson = (f: string): unknown => { const v: unknown = JSON.parse(fs.readFileSync(path.join(project, f), "utf8")); return v; };
interface Row { nodeId: string; field: string; why?: string; expected?: unknown; actual?: unknown }
interface Report { verdict: string; deltas: Row[]; fieldsNotMeasured: Row[]; unverifiable: Row[]; notMeasured: Row[] }
/** a screen written to disk as its export, and checked: each under a prefix of its own, so they can run side by side */
async function verify(name: string, root: IrNode, url: string, out: string): Promise<{ run: ProcResult; report: Report | null }> {
  const id = root.id, file = `design/export/${out}.json`;
  fs.mkdirSync(path.join(project, "design", "export"), { recursive: true });
  fs.writeFileSync(path.join(project, file), JSON.stringify({ exportedAt: "2026-12-27T00:00:00Z", screen: root.name, page: "Page 1", pageId: "0:1", nodeId: id, sourceFile: "Sample App", nodes: [root] }));
  // (one check at a time writes to an --out: one of its own for each, with the page map)
  const dir = `design/check-${out}`, map = `${name}@1280.paths.json`;
  fs.mkdirSync(path.join(project, dir), { recursive: true });
  fs.copyFileSync(path.join(project, "design", "capture", map), path.join(project, dir, map));
  const run = await bun("capture-page", ["--verify", file, "--out", dir, "--url", base + url]);
  const rep = `${dir}/verify/${name}__1280__${id.replace(":", "_")}.report.json`;
  return { run, report: fs.existsSync(path.join(project, rep)) ? readJson(rep) as Report : null };
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const show = (rows: Row[] | undefined): string => JSON.stringify((rows ?? []).map((r) => [r.nodeId, r.field, r.expected, r.actual, r.why?.slice(0, 80)]));

// what the probe writes, without a hidden value: as a selector or a snapshot has it, never a word that only looks like one
{
  const doc = { a: 'input[value="p@ss\\"w"] > b', b: '- textbox "Name": p@ss"w\n- textbox: "p@ss\\"w"', c: "#password > p", d: ["[value=password]", "- textbox: password"], consoleErrors: ["login password failed"], n: 3, z: null };
  const got = withoutHidden(doc, { values: ['p@ss"w', "password"], texts: [] }), h = "\u2022".repeat(3);
  check(`a hidden value is taken out where it stands as one, also escaped (${JSON.stringify(got)})`, same(got, { a: `input[value="${h}"] > b`, b: `- textbox "Name": ${h}\n- textbox: "${h}"`, c: "#password > p", d: [`[value=${h}]`, `- textbox: ${h}`], consoleErrors: [`login ${h} failed`], n: 3, z: null }));
  const page = { nodes: [{ text: "Password: admin" }], behaviour: { snapshot: "- textbox: admin", target: ['[value="\\\\31 a"]'.replace("\\\\", "\\")] }, consoleErrors: ["bad a%26b%3D1"] }, left = withoutHidden(page, { values: ["admin", "1a", "a&b=1"], texts: [] });
  check(`the words the page shows are left as they are; a URL's and a selector's escapes are known (${JSON.stringify(left)})`, same(left, { nodes: page.nodes, behaviour: { snapshot: `- textbox: ${h}`, target: [`[value="${h}"]`] }, consoleErrors: [`bad ${h}`] }));
  check("a hidden value with half an emoji in it is taken out too", same(withoutHidden({ a: "- textbox: ab\ud83d" }, { values: ["ab\ud83d"], texts: [] }), { a: `- textbox: ${h}` }));
  check("…and nothing is touched on a page that hides none", withoutHidden(doc, { values: [], texts: [] }) === doc);
}

// a select's arrow, from a picture with it black and one with it white, over any background
{
  const pic = (arrow: number, at: (x: number, y: number) => number): Rgba => { const data = new Uint8Array(20 * 10 * 4); for (let i = 0; i < 200; i++) { const a = at(i % 20, Math.floor(i / 20)), v = Math.round(a * arrow + (1 - a) * ((i * 7) % 256)); data.set([v, v, v, 255], i * 4); } return { w: 20, h: 10, data }; };
  const all = { x0: 1, y0: 1, x1: 19, y1: 9 }, shape = (x: number, y: number): number => (y === 4 && x >= 12 && x < 15 ? 1 : y === 5 && x === 13 ? 0.5 : 0);
  const a = arrowIn(pic(0, shape), pic(255, shape), all, 8);
  check(`its shape and place are what differs (${JSON.stringify(a && [a.x, a.y, a.w, a.h, ...a.alpha])})`, a !== null && same([a.x, a.y, a.w, a.h], [12, 4, 3, 2]) && a.alpha[0] === 255 && Math.abs((a.alpha[4] ?? 0) - 128) <= 1 && a.alpha[3] === 0);
  check("nothing that differs, more than an arrow, or only the border: none", arrowIn(pic(0, () => 0), pic(255, () => 0), all, 8) === null && arrowIn(pic(0, () => 1), pic(255, () => 1), all, 8) === null && arrowIn(pic(0, (x) => (x === 0 ? 1 : 0)), pic(255, (x) => (x === 0 ? 1 : 0)), all, 8) === null);
  const png = arrowPng({ alpha: Uint8Array.of(255, 128), w: 2, h: 1, x: 0, y: 0 }, "rgba(220, 38, 38, 0.5)");
  check("it is painted in the select's colour, as see-through as that is; a colour that is no rgb(): none", png !== null && same([...decodePng(png).data], [220, 38, 38, 128, 220, 38, 38, 64]) && arrowPng({ alpha: Uint8Array.of(1), w: 1, h: 1, x: 0, y: 0 }, "color(srgb 1 0 0)") === null);
}

async function e2e(): Promise<void> {
  console.log("form controls in a capture check (chromium):");
  const probe = await bun("capture-page", ["--check", "--project", project]);
  if (probe.status !== 0) {
    const why = (probe.stderr.split("\n")[0] ?? "").slice(0, 200);
    if (!CI) { console.log(`SKIPPED (no playwright: ${why})`); return; }
    check(`chromium is usable (CI must run this): ${why}`, false);
    return;
  }
  const [cap, capOdd, capEdge, capWords, capMapped, capUnread, capReview, capWord, capTwo] = await Promise.all([bun("capture-page", ["--url", base + "/good", "--name", "good", "--no-bind"]), bun("capture-page", ["--url", base + "/odd", "--name", "odd", "--no-bind"]), bun("capture-page", ["--url", base + "/edge", "--name", "edge", "--no-bind"]), bun("capture-page", ["--url", base + "/words", "--name", "words", "--no-bind"]), bun("capture-page", ["--url", base + "/mapped", "--name", "mapped", "--no-bind", "--map", "map.json"]), bun("capture-page", ["--url", base + "/unread", "--name", "unread", "--no-bind"]), bun("capture-page", ["--url", base + "/review", "--name", "review", "--no-bind"]), bun("capture-page", ["--url", base + "/plain-word", "--name", "word", "--no-bind", "--map", "map.json"]), bun("capture-page", ["--url", base + "/two", "--name", "two", "--no-bind", "--map", "map.json"])]);
  check(`the captures: exit 0 (${cap.stderr.slice(0, 200)}${capOdd.stderr.slice(0, 200)})`, [cap, capOdd, capEdge, capWords, capMapped, capUnread, capReview, capWord, capTwo].every((c) => c.status === 0));
  const spec = readJson("design/capture/good@1280.json") as TreeNodeSpec, odd = readJson("design/capture/odd@1280.json") as TreeNodeSpec;

  // the same screen with a difference on one control each (`edited`), every one of them to be found on its own layer
  const edited = written(spec, "22:"), all = walk(edited), textOf = (t: string, i = 0): IrNode | undefined => all.filter((x) => x.text === t)[i], frameOf = (t: string): IrNode | undefined => all.find((x) => x.children?.some((c) => c.text === t));
  const expected: Array<[string, string | undefined, RegExp]> = [];
  const edit = (what: string, n: IrNode | undefined, field: RegExp, f: (n: IrNode) => void): void => { expected.push([what, n?.id, field]); if (n) f(n); };
  edit("another fill", frameOf("Ada Lovelace"), /^background$/, (n) => { n.fills = [{ type: "solid", color: "#fde68a" }]; });
  edit("another border", frameOf("Your e-mail"), /^border-width/, (n) => { n.strokes = { colors: ["#9ca3af"], align: "inside", weight: 5 }; });
  edit("another height", frameOf("Centre"), /^height$/, (n) => { if (n.box) n.box.h = 60; });
  edit("other corners", frameOf("Second choice"), /^border-radius/, (n) => { n.radius = 16; });
  edit("a placeholder with other words", textOf("Placeholder hint"), /^text$/, (n) => { n.text = "Another hint"; });
  edit("a value of another colour", textOf("Save"), /^color$/, (n) => { n.fills = [{ type: "solid", color: "#000000" }]; if (n.font) n.font.color = "#000000"; });
  edit("a select's words of another size", textOf("Plain list"), /^font-size$/, (n) => { if (n.font) n.font.size = 18; });
  edit("a right-aligned value moved to the left", textOf("42"), /^x /, (n) => { if (n.font) n.font.align = "left"; });
  edit("words cut off by their box", textOf("First line\nand a second"), /^width/, (n) => { if (n.renderBox) n.renderBox.w = 60; });
  // the one of two fields with the same value that differs is the one named
  edit("the second of two equal values", textOf("42", 1), /^text$/, (n) => { n.text = "43"; });
  const emptied = written(odd, "28:");
  for (const n of walk(emptied)) if (n.name === "select" && n.children?.some((c) => c.name === "option")) delete n.children;
  const [ok, bad, changed, odds, oddChanged, bare] = await Promise.all([verify("good", written(spec, "21:"), "/good", "good"), verify("good", edited, "/good", "edited"), verify("good", written(spec, "23:"), "/changed", "changed"), verify("odd", written(odd, "24:"), "/odd", "odd"), verify("odd", written(odd, "27:"), "/odd-changed", "odd-changed"), verify("odd", emptied, "/odd", "odd-bare")]);

  const nodes = walk(written(spec, "21:"));
  check(`a page of controls, written as the capture made it, passes (exit ${ok.run.status}; ${ok.run.stderr.slice(0, 300)}${show(ok.report?.deltas)}${show(ok.report?.fieldsNotMeasured)}${show(ok.report?.notMeasured)})`,
    ok.run.status === 0 && /^PASS — /m.test(ok.run.stdout) && ok.report?.verdict === "pass" && ok.report.fieldsNotMeasured.length === 0 && ok.report.notMeasured.length === 0);
  // (the browser keeps room of its own before a select's words: read off its own box for them, so their place is checked)
  const select = nodes.find((x) => x.children?.some((c) => c.text === "Second choice"));
  check(`…only a <select>'s arrow, a <textarea>'s resize handle and how high a textarea's words start are listed as not checked (${show(ok.report?.unverifiable)})`,
    same((ok.report?.unverifiable ?? []).map((u) => [u.nodeId, u.field]).sort(), [[select?.id, "arrow"], [nodes.find((x) => x.name === "textarea")?.id, "arrow"], [nodes.find((x) => x.text?.startsWith("First line"))?.id, "y (frame-relative)"]].sort()));
  check(`the edited screen is no pass (exit ${bad.run.status})`, bad.run.status === 1 && bad.report !== null);
  for (const [what, id, field] of expected) check(`…${what}: a difference on that layer (${id}: ${show(bad.report?.deltas.filter((d) => d.nodeId === id))})`, id !== undefined && (bad.report?.deltas ?? []).some((d) => d.nodeId === id && field.test(d.field)));
  check(`…and on no other (${show(bad.report?.deltas.filter((d) => !expected.some(([, id]) => id === d.nodeId)))})`, (bad.report?.deltas ?? []).every((d) => expected.some(([, id]) => id === d.nodeId)));

  const at = (t: string): string | undefined => walk(written(spec, "23:")).find((x) => x.text === t)?.id, deltas = changed.report?.deltas ?? [];
  const empty = walk(written(spec, "23:")).find((x) => x.name === "input" && !x.children)?.id;
  check(`the page changed since: another value, another placeholder colour, words in a field the file has empty (${show(deltas)})`,
    changed.run.status === 1 && deltas.some((d) => d.nodeId === at("Ada Lovelace") && d.field === "text" && d.actual === "Grace Hopper") && deltas.some((d) => d.nodeId === at("Your e-mail") && d.field === "color") &&
    empty !== undefined && deltas.some((d) => d.nodeId === empty && d.field === "text" && d.actual === "Typed"));

  // ---- what is in no text of the page (#528)
  const nodesOf = (n: TreeNodeSpec): TreeNodeSpec[] => [n, ...(n.children ?? []).flatMap(nodesOf)], shown = nodesOf(odd);
  const texts = shown.flatMap((n) => (n.text !== undefined ? [n.text] : [])), one = (t: string): TreeNodeSpec | undefined => shown.find((n) => n.text === t);
  const holds = (t: string): TreeNodeSpec | undefined => shown.find((n) => n.children?.some((c) => c.text === t));
  const dots = "\u2022".repeat(SECRET.length);
  check(`a password is written as its dots, one a letter; an empty one as its placeholder; a field that hides its value by CSS as what it draws (${JSON.stringify(texts)})`,
    texts.filter((t) => t === dots).length === 1 && texts.includes("Password hint") && !texts.includes("Not this") && texts.includes("\u25a0".repeat(SECRET.length)));
  check("a list box: each option it shows, by its label, on its own row; its groups' labels; the selected one's fill", ["First row", "Second row", "Labelled", "Off row", "Group A"].every((t) => texts.includes(t)) &&
    holds("Second row")?.fills !== undefined && holds("First row")?.fills === undefined && one("Off row")?.font?.color !== one("First row")?.font?.color && one("Group A")?.font?.weight === "Bold");
  const report528 = readJson("design/capture/odd.capture.json") as { widths: Array<{ dropped: Record<string, unknown>; skipped: Record<string, number> }> }, rows = texts.filter((t) => /^Row \d+$/.test(t));
  check(`a long list box: only what shows of it, and the report counts the rest (${JSON.stringify(rows)}, ${JSON.stringify(report528.widths[0]?.skipped)})`, rows.length >= 3 && rows.length <= 4 && rows.includes("Row 20") && (report528.widths[0]?.skipped["scrolled out of a list box"] ?? 0) > 30);
  check("a submit button without a value has the browser's own word; one with an empty value has none", texts.filter((t) => t === "Submit").length === 1);
  const arrow = holds("With an arrow")?.children?.find((c) => c.name === "arrow"), fill = arrow?.fills?.[0];
  check(`a select's arrow is a picture at its right end, about 10 px wide (${JSON.stringify(arrow)})`, fill?.type === "image" && typeof fill.file === "string" && fs.existsSync(path.join(project, fill.file)) && (arrow?.x ?? 0) > 215 && (arrow?.x ?? 0) < 235 && (arrow?.box?.w ?? 0) > 6 && (arrow?.box?.w ?? 99) < 14);
  check(`nothing is counted as dropped (${JSON.stringify(report528.widths[0]?.dropped)})`, Object.keys(report528.widths[0]?.dropped ?? { none: 1 }).length === 0);
  const unread = readJson("design/capture/unread.capture.json") as typeof report528;
  check(`an arrow that cannot be read is counted as dropped (${JSON.stringify(unread.widths[0]?.dropped)})`, same(unread.widths[0]?.dropped["select-arrow"], { count: 1, samples: ["html > body:nth-child(2) > main:nth-child(1) > select:nth-child(1)"] }));
  const label = one("Submit"), wide = nodesOf(spec).find((n) => n.text === "Save");
  check(`the words of a button as wide as its label get a little room, on both sides; those with room keep their box (${JSON.stringify([label?.x, label?.box, wide?.x, wide?.box])})`, (label?.box?.w ?? 0) > 42.5 && (label?.x ?? 9) < 8 && (label?.x ?? 0) > 6 && wide?.box?.w === 214 && wide.x === 13);
  const reviewSpec = readJson("design/capture/review@1280.json") as TreeNodeSpec, rev = nodesOf(reviewSpec), arrowIn_ = (t: string): TreeNodeSpec | undefined => rev.find((n) => n.children?.some((c) => c.text === t))?.children?.find((c) => c.name === "arrow");
  const padded = rev.find((n) => n.text === "Padded"), mid = rev.find((n) => n.text === "Mid");
  check(`a group's label is where its padding and text-align put it (${JSON.stringify([padded, mid])})`, padded?.x === 32 && padded.y === 14 && Math.abs((mid?.x ?? 0) + (mid?.box?.w ?? 0) / 2 - 99) < 1);
  check(`an arrow something cuts off is not taken for another select's (${JSON.stringify([arrowIn_("Cut off"), arrowIn_("Whole")])})`, (arrowIn_("Cut off")?.box?.h ?? 0) < 5 && (arrowIn_("Whole")?.box?.h ?? 0) > 5.5);
  check("the words of a vertical select keep their box", (rev.find((n) => n.text === "Down")?.box?.w ?? 0) > 12);
  const revised = await verify("review", written(reviewSpec, "29:"), "/review", "review");
  check(`a password that is also a word on the page: no difference in its words (${show(revised.report?.deltas)})`, revised.report !== null && !revised.report.deltas.some((d) => /^(text|x )/.test(d.field)));
  const word = nodesOf(readJson("design/capture/word@1280.json") as TreeNodeSpec).find((n) => n.component === "c3".repeat(20));
  check(`a password that is a plain word is dots too, but the field's type stays (${JSON.stringify(word?.props)})`, same(word?.props, { Value: "\u2022".repeat(8), Hint: "was " + "\u2022".repeat(8), Type: "Password" }));
  const two = nodesOf(readJson("design/capture/two@1280.json") as TreeNodeSpec), props = two.flatMap((n) => (n.component === "c3".repeat(20) ? [n.props] : [])), ten = "\u2022".repeat(10);
  check(`one password in another, one beside its component, words the component shows, and a PIN's digit elsewhere (${JSON.stringify(props)})`, same(props, [{ Value: ten, Hint: `now ${ten}` }, { Value: ten, Hint: "hunters" }, { Value: "x", Hint: "Show hunter" }, { Value: "2", Hint: "2" }]));
  const flexed = two.find((n) => n.children?.some((c) => c.text === "Flexed")), inFlexed = flexed?.children?.[0];
  check(`a flex button's words get their room on both sides too (${JSON.stringify(inFlexed)})`, inFlexed?.x === 7 && flexed?.layout === undefined && Math.abs((inFlexed.box?.w ?? 0) + 14 - (flexed?.box?.w ?? 0)) < 0.1);
  const many = await bun("capture-page", ["--url", base + "/many", "--name", "many", "--no-bind", "--timeout", "6000"]);
  const manyReport = many.status === 0 ? readJson("design/capture/many.capture.json") as { widths: Array<{ dropped: Record<string, { count: number }>; notes: string[] }> } : null;
  const unreadN = manyReport?.widths[0]?.dropped["select-arrow"]?.count ?? 0;
  check(`many different selects and little time: captured, the arrows not read counted (exit ${many.status}, ${unreadN}; ${many.stderr.slice(0, 200)})`, many.status === 0 && (unreadN === 0 || (manyReport?.widths[0]?.notes ?? []).some((n) => n.startsWith(`${unreadN} arrow(s) of a <select> or resize handle(s) of a <textarea> were not read`))));
  const instance = nodesOf(readJson("design/capture/mapped@1280.json") as TreeNodeSpec).find((n) => n.component === "c3".repeat(20));
  check(`a password passed to a mapped component is dots in its properties too (${JSON.stringify(instance?.props)})`, instance?.props?.Value === dots && instance.props.Hint === `was ${dots}`);

  const gaps = odds.report?.fieldsNotMeasured ?? [];
  check(`the check compares all of it, and finds no difference (exit ${odds.run.status}; ${show(odds.report?.deltas)}${show(gaps)}${show(odds.report?.notMeasured)})`, odds.run.status === 0 && odds.report?.verdict === "pass");
  check(`…the arrow and a check box's picture are listed as not checked (${show(odds.report?.unverifiable)})`, (odds.report?.unverifiable ?? []).some((u) => u.field === "arrow" && /is a picture in the capture/.test(u.why ?? "")) && (odds.report?.unverifiable ?? []).some((u) => u.field === "picture" || u.field === "asset identity"));
  const has = (t: string, i = 0): string | undefined => walk(written(odd, "27:")).filter((x) => x.text === t)[i]?.id, oddDeltas = oddChanged.report?.deltas ?? [];
  const differs = (id: string | undefined, field: string, actual?: unknown): boolean => id !== undefined && oddDeltas.some((d) => d.nodeId === id && d.field === field && (actual === undefined || d.actual === actual));
  check(`a page changed since is no pass: a longer password, another option, another button label, a select without its arrow (${show(oddDeltas)})`, oddChanged.run.status === 1 && differs(has(dots), "text", dots + "\u2022") &&
    differs(has("Second row"), "text", "Other row") && differs(has("Submit"), "text", "Reset") && differs(walk(written(odd, "27:")).find((x) => x.name === "arrow")?.id, "arrow"));
  // the file as an earlier version wrote it: the list box's frame, empty
  check(`options the page shows and the file has no layer for are no pass, and named (exit ${bare.run.status}; ${show(bare.report?.fieldsNotMeasured)})`, bare.run.status === 1 && bare.report?.verdict !== "pass");
  if (process.env.KEEP) fs.cpSync(path.join(project, "design"), process.env.KEEP, { recursive: true });
  // a text CSS masks outside a field (#536)
  const capMasked = await bun("capture-page", ["--url", base + "/masked", "--name", "masked", "--no-bind"]), maskedSpec = readJson("design/capture/masked@1280.json") as TreeNodeSpec;
  const maskedTexts = nodesOf(maskedSpec).flatMap((n) => (n.text !== undefined ? [n.text] : []));
  const maskedOk = await verify("masked", written(maskedSpec, "31:"), "/masked", "masked"), maskedBad = await verify("masked", ((): IrNode => { const r = written(maskedSpec, "32:"); for (const n of walk(r)) if (n.text === dots) { n.text = "\u2022"; break; } return r; })(), "/masked", "masked-bad");
  const wordRows = (r: Report | null): string[] => (r?.deltas ?? []).filter((d) => d.field === "text").map((d) => d.nodeId);
  check(`a masked text is written as its dots, and compared by them: the same is no difference, another number of them is (${JSON.stringify([maskedTexts, wordRows(maskedOk.report), wordRows(maskedBad.report)])})`,
    same(maskedTexts, [dots, `Card ${dots} ends`, dots, "Plain", `Code ${"\u2022".repeat(3)}`, `Pin ${"\u2022".repeat(4)}`, "One", "Two", "two  gaps"]) && maskedOk.report !== null && wordRows(maskedOk.report).length === 0 && wordRows(maskedBad.report).length === 1);
  // The codes hold letters no hash, port or time has. Screenshots are left out: their compressed bytes can spell anything.
  const codes = fs.readdirSync(path.join(project, "design"), { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.endsWith(".png") && /masked/.test(path.join(f.parentPath, f.name)) && /\b7q9\b|9x5x/.test(fs.readFileSync(path.join(f.parentPath, f.name), "utf8"))).map((f) => f.name);
  check(`…a short code, and one in several elements, are in no file either (${codes.join(", ")})`, codes.length === 0);
  const leaks = fs.readdirSync(path.join(project, "design"), { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && fs.readFileSync(path.join(f.parentPath, f.name)).includes(SECRET)).map((f) => f.name);
  check(`the password's own characters are in no file and no output (${leaks.join(", ")})`, leaks.length === 0 && ![capMasked, maskedOk.run, maskedBad.run, capOdd, capMapped, odds.run, oddChanged.run, bare.run].some((r) => (r.stdout + r.stderr).includes(SECRET)));

  const edgeSpec = readJson("design/capture/edge@1280.json") as TreeNodeSpec, edgeRoot = written(edgeSpec, "25:");
  const [edge, words] = await Promise.all([verify("edge", edgeRoot, "/edge", "edge"), verify("words", written(readJson("design/capture/words@1280.json") as TreeNodeSpec, "26:"), "/words", "words")]);
  check(`both checks ran to the end (exit ${edge.run.status}, ${words.run.status}; ${(edge.run.status === 1 ? "" : edge.run.stderr).slice(0, 400)}${(words.run.status === 1 ? "" : words.run.stderr).slice(0, 400)})`, edge.report !== null && words.report !== null);
  const e = edge.report, rowsOf = (t: string): { deltas: Row[]; gaps: Row[] } => {
    const x = walk(edgeRoot).find((n) => n.text === t), f = walk(edgeRoot).find((n) => n.children?.some((c) => c.text === t));
    const of = (l: Row[] | undefined): Row[] => (l ?? []).filter((d) => d.nodeId === x?.id || d.nodeId === f?.id);
    return { deltas: of(e?.deltas), gaps: of(e?.fieldsNotMeasured) };
  };
  for (const t of ["1234 tabular numbers", "mid  double", "a\tb tab"]) check(`'${t}' as the page draws it: no difference (${show(rowsOf(t).deltas)}${show(rowsOf(t).gaps)})`, edge.report !== null && rowsOf(t).deltas.length === 0 && rowsOf(t).gaps.length === 0);
  for (const t of ["Other face", "Another face", "Third face"]) check(`'${t}', whose first family the browser lacks: compared by the one it is drawn with (${show(rowsOf(t).deltas)})`, walk(edgeRoot).some((n) => n.text === t && !/NoSuch/i.test(String(n.font?.family))) && !rowsOf(t).deltas.some((d) => d.field === "font-family"));
  check(`a text-indent moves the words, in the file too: no difference (${show(rowsOf("Indented").deltas)})`, rowsOf("Indented").deltas.length === 0 && rowsOf("Indented").gaps.length === 0);
  check(`a tab after a text-indent goes on to the stop counted from the field's edge: the indent is the only difference (${show(rowsOf("a\tindent").deltas)})`,
    rowsOf("a\tindent").deltas.length === 1 && /^x /.test(rowsOf("a\tindent").deltas[0]?.field ?? ""));
  check(`a scaled control's words are as large as the page draws them: a difference in width (${show(rowsOf("Scaled field").deltas)})`, rowsOf("Scaled field").deltas.some((d) => /^width/.test(d.field) && Math.abs(Number(d.actual) - 1.5 * 74.6) < 4));
  check(`the place of a right-aligned number, beside the browser's own button, is checked and right (${show(rowsOf("7").deltas)}${show(e?.unverifiable)})`,
    rowsOf("7").deltas.length === 0 && !(e?.unverifiable ?? []).some((u) => u.field === "x (frame-relative)" && u.nodeId === walk(edgeRoot).find((n) => n.text === "7")?.id));
  check(`a turned control's words are not measured, and it says why (${show(rowsOf("Turned").gaps)})`, rowsOf("Turned").gaps.some((g) => /turned, mirrored or skewed/.test(g.why ?? "")));
  check(`a text drawn as dots is captured and compared as dots, not as its words (${show(rowsOf("\u2022".repeat(12)).deltas)}${show(rowsOf("\u2022".repeat(12)).gaps)})`, !walk(edgeRoot).some((n) => n.text === "Hidden words") && rowsOf("\u2022".repeat(12)).deltas.length === 0 && rowsOf("\u2022".repeat(12)).gaps.length === 0);
  check(`a placeholder in a font of its own, captured in the font it is drawn in: no difference (${show(rowsOf("Other font").deltas)}${show(rowsOf("Other font").gaps)})`,
    edge.report !== null && walk(edgeRoot).some((n) => n.text === "Other font" && n.font?.family !== "Arial") && rowsOf("Other font").deltas.length === 0 && rowsOf("Other font").gaps.length === 0);
  check(`a paragraph whose words say "placeholder" is a paragraph: compared as one, and it passes (#529; ${show(words.report?.deltas)}${show(words.report?.fieldsNotMeasured)})`, words.run.status === 0 && words.report?.verdict === "pass");

  // a design→code verify of a field that hides its value by CSS: the TEXT tagged on it is measured as its dots
  const plainText = await bun("verify-probe", ["--expected", "design/check-odd/verify/odd__1280__24_1.expected.json", "--url", base + "/tagged", "--ready", "none", "--project", project, "--out", "tagged/"]);
  const taggedFile = fs.existsSync(path.join(project, "tagged")) ? fs.readdirSync(path.join(project, "tagged")).filter((f) => f.endsWith(".measured.json")).map((f) => fs.readFileSync(path.join(project, "tagged", f), "utf8")).join("") : "";
  check(`a field tagged as a text is measured as the dots it draws (exit ${plainText.status}; ${plainText.stderr.slice(0, 300)})`, taggedFile.includes("\u25a0".repeat(SECRET.length)) && !taggedFile.includes(SECRET));

  // plain verify: a measured file without `controls` keeps the rule that a leaf's box is not its container's
  const set = "design/check-good/verify/good__1280__21_1", m = readJson(set + ".measured.json") as { controls?: unknown };
  check("the measured file of a capture check names the controls", Array.isArray(m.controls) && m.controls.length === 11);
  delete m.controls;
  // (…nor does its expectation say it is a capture's)
  const e2 = readJson(set + ".expected.json") as { capture?: unknown }, plainSet = "design/plain/good__1280__21_1.expected.json";
  check("the expectation of a capture check says so", e2.capture === true);
  delete e2.capture;
  fs.mkdirSync(path.join(project, "design", "plain"), { recursive: true });
  fs.writeFileSync(path.join(project, plainSet), JSON.stringify(e2));
  fs.writeFileSync(path.join(project, "plain.measured.json"), JSON.stringify({ ...m, expectationSha256: new Bun.CryptoHasher("sha256").update(JSON.stringify(e2)).digest("hex") }));
  const plain = await bun("verify-screen", ["--compare", plainSet, "plain.measured.json", "--out", "plain/"]);
  const plainFile = path.join(project, "plain", "good__1280__21_1.report.json"), p = fs.existsSync(plainFile) ? JSON.parse(fs.readFileSync(plainFile, "utf8")) as Report : null;
  check(`without them (a design→code verify), a frame's id on an <input> is not graded, as before (exit ${plain.status}; ${plain.stderr.slice(0, 200)})`,
    plain.status === 1 && (p?.fieldsNotMeasured ?? []).filter((g) => /sits on a leaf <(input|select|textarea)>/.test(g.why ?? "")).length >= 11);
}

void (async () => {
  try {
    await e2e();
  } catch (e) {
    check(`the suite ran to the end (${e instanceof Error ? e.stack ?? e.message : String(e)})`, false);
  } finally {
    void server.stop(true);
    fs.unlinkSync(path.join(project, "node_modules"));
    fs.rmSync(project, { recursive: true, force: true });
    report();
  }
})();

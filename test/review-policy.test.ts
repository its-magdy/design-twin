// The designer's review of a write, the pure halves: when a batch waits and when its card offers a preview
// (bridge/src/review-policy.ts), and the card's plain lines (bridge/src/review-card.ts).
//   bun test/review-policy.test.ts
import { check, report } from "./assert.ts";
import { countLayers, previewOffered, REVIEW_LAYER_LIMIT, reviewDecision, type ReviewFacts } from "../bridge/src/review-policy.ts";
import { cardLines, lineText, valueText, type CardLine } from "../bridge/src/review-card.ts";
import { lockedLayers, lockedLine, type LockedLayers } from "../bridge/src/lock-spec.ts";
import { NO_PICTURE, PICTURE_H, PICTURE_MAX, PICTURE_W, pictureScale, rankScreens, tooTall } from "../bridge/src/review-picture.ts";
import { describeTree, sizePhrase } from "../bridge/src/tree-spec.ts";
import { checkTree } from "../bridge/src/tree-check.ts";
import { writeOpError, writeOpPreview, type WriteOp } from "../bridge/src/commands.ts";

const facts = (f: Partial<ReviewFacts> = {}): ReviewFacts => ({ checkbox: false, sourceEdits: 0, bulkByRule: false, annotations: 0, repeated: 0, lockedLayers: 0, existingDeletes: 0, layers: 0, sinceApproval: 0, ...f });

console.log("\nwhen a write waits:");
check("the limit is 25 layers, fixed", REVIEW_LAYER_LIMIT === 25);
check("the box ticked: every batch waits, saying so", reviewDecision(facts({ checkbox: true })).wait && reviewDecision(facts({ checkbox: true })).reason === "'Review each change first' is on");
check("the box clear: a small change goes straight through", !reviewDecision(facts({ layers: 3, sinceApproval: 10 })).wait && reviewDecision(facts()).reason === "");
const src = reviewDecision(facts({ sourceEdits: 1 }));
check("the box clear: a source edit still waits, saying other layers follow it", src.wait && /variable, style or main component that other layers follow/.test(src.reason));
check("…and a bulk change by rule (#171's hook)", reviewDecision(facts({ bulkByRule: true })).wait && /picks by a rule/.test(reviewDecision(facts({ bulkByRule: true })).reason));
check("over the limit in one batch waits; exactly the limit does not", reviewDecision(facts({ layers: 26 })).wait && /it changes 26 existing layers \(over 25\)/.test(reviewDecision(facts({ layers: 26 })).reason) && !reviewDecision(facts({ layers: 25 })).wait);
const lock = reviewDecision(facts({ lockedLayers: 1 }));
check("the box clear: a change of a locked layer still waits, however few (decision 27)", lock.wait && lock.reason === "it changes 1 locked layer" && reviewDecision(facts({ lockedLayers: 3 })).reason === "it changes 3 locked layers");
check("the box clear: an annotation waits, however few", reviewDecision(facts({ annotations: 1 })).reason === "it adds 1 annotation that everyone with the file can read" && /adds 2 annotations/.test(reviewDecision(facts({ annotations: 2 })).reason));
check("…and one its layer already has still waits, called no new one", reviewDecision(facts({ repeated: 1 })).wait && reviewDecision(facts({ repeated: 1 })).reason === "it repeats 1 annotation its layer already has" && reviewDecision(facts({ annotations: 1, repeated: 1 })).reason === "it adds 1 annotation that everyone with the file can read");
const del = reviewDecision(facts({ existingDeletes: 1, layers: 1 }));
check("the box clear: a delete of a layer the session did not create still waits, saying only Undo brings it back (decision 24)",
  del.wait && del.reason === "it deletes 1 existing layer (only Undo in Figma brings it back)"
  && reviewDecision(facts({ existingDeletes: 3, layers: 3 })).reason === "it deletes 3 existing layers (only Undo in Figma brings them back)");
check("…and a delete of the session's own layers alone does not", !reviewDecision(facts({ existingDeletes: 0, layers: 0 })).wait);
const chunk = reviewDecision(facts({ layers: 10, sinceApproval: 20 }));
check("the count is cumulative since the last approval: chunks of 10 stop at the one that crosses 25", chunk.wait && /30 existing layers would have changed since your last approval \(over 25\)/.test(chunk.reason));
check("every reason that holds is named, the box last", /^it changes a variable.*; 'Review each change first' is on$/.test(reviewDecision(facts({ checkbox: true, sourceEdits: 1 })).reason));
check("layers are counted once, this session's own left out", countLayers(["1:1", "1:1", "1:2", "9:9"], (id) => id === "9:9") === 2);

console.log("\nwhen a preview is offered:");
const pv = { sourceEdits: 0, bulkByRule: false, layers: 0, deletes: false, keyedResend: false, annotates: false };
check("a source edit, a bulk change by rule, or a batch over the limit by itself", previewOffered({ ...pv, sourceEdits: 1 }) && previewOffered({ ...pv, bulkByRule: true }) && previewOffered({ ...pv, layers: 26 }));
check("not a small change", !previewOffered({ ...pv, layers: 25 }));
check("never with a delete or a keyed re-send (they cannot be put back)", !previewOffered({ ...pv, sourceEdits: 1, deletes: true }) && !previewOffered({ ...pv, layers: 40, keyedResend: true }));
check("nor with an annotation: everyone with the file would read it before Apply", !previewOffered({ ...pv, sourceEdits: 1, bulkByRule: true, layers: 40, annotates: true }));

console.log("\nthe card's lines:");
/** The first line of a card, as text ("(no line)" when there is none). */
const firstLine = (ls: readonly CardLine[]): string => { const l = ls[0]; return l ? lineText(l) : "(no line)"; };
const patch = (id: string, set: Record<string, unknown>): WriteOp => ({ op: "patch", nodeId: id, set });
const many = Array.from({ length: 30 }, (_, i) => patch("1:" + i, { radius: 20, opacity: 0.8 }));
const grouped = cardLines(many, many.map(() => ({ name: "Card", old: { radius: 6, opacity: 1 } })));
check("30 layers patched alike are one line, old → new, opacity as a percentage",
  grouped.length === 1 && firstLine(grouped) === "30 layers: radius 6 → 20, opacity 100% → 80%" && grouped[0]?.ops.length === 30);
const mixed = cardLines([patch("1:1", { radius: 20 }), patch("1:2", { radius: 20 })], [{ old: { radius: 4 } }, { old: { radius: 6 } }]);
check("old values that differ read 'mixed'", firstLine(mixed) === "2 layers: radius mixed → 20");
const unread = cardLines([patch("1:1", { radius: 20 })], []);
check("a value the plugin could not read shows only the new one, and no id stands in for a name it read", firstLine(unread) === "A layer: radius → 20");
const one = cardLines([patch("1:1", { name: "Title", fills: [{ type: "solid", color: "#16a34a" }] })], [{ name: "Heading", old: { name: "Heading", fills: [{ type: "solid", color: "#3b82f6" }] } }]);
check("one layer is named; a fill reads as its colour", firstLine(one) === "Layer 'Heading': name Heading → Title, fills #3b82f6 → #16a34a");
const v = cardLines([{ op: "setVariable", variable: "demo/accent", value: "#16a34a" }], [{ name: "demo/accent", old: { Default: "#3b82f6" }, follows: 40 }]);
check("a variable: its value old → new, and how many layers follow", firstLine(v) === "Variable 'demo/accent': #3b82f6 → #16a34a — 40 layers follow");
const vm = cardLines([{ op: "setVariable", variable: "bg", values: { Light: "#ffffff", Dark: "#111111" } }], [{ name: "bg", old: { Light: "#fafafa", Dark: "#000000" }, follows: 1 }]);
check("…by mode when it sets several", firstLine(vm) === "Variable 'bg': Light #fafafa → #ffffff, Dark #000000 → #111111 — 1 layer follows");
// Selected by id or key: the heading is the name the file resolved; the selector stays in Details (reviewLines).
const byId = cardLines([{ op: "setVariable", variable: "VariableID:123:4", value: "#16a34a" }], [{ name: "demo/accent", old: { Default: "#3b82f6" }, follows: 2 }]);
check(`a variable by id: headed by its name, no id on the card (got ${firstLine(byId)})`, firstLine(byId) === "Variable 'demo/accent': #3b82f6 → #16a34a — 2 layers follow");
const byKey = cardLines([{ op: "setVariable", variable: "0123456789abcdef0123456789abcdef01234567", value: 8 }], [{ name: "space/md", old: { Default: 4 }, follows: 0 }]);
check(`a variable by key: headed by its name (got ${firstLine(byKey)})`, firstLine(byKey) === "Variable 'space/md': 4 → 8 — nothing uses it yet");
const styleId = cardLines([{ op: "setStyle", style: "S:abc123,", set: { paints: [{ type: "solid", color: "#16a34a" }] } }], [{ name: "Brand/Primary", old: { paints: [{ type: "solid", color: "#3b82f6" }] }, follows: 3 }]);
check(`a style by id: headed by its name, no id on the card (got ${firstLine(styleId)})`, firstLine(styleId) === "Style 'Brand/Primary': paints #3b82f6 → #16a34a — 3 layers follow" && !/S:abc123/.test(firstLine(styleId)));
const styleKey = cardLines([{ op: "setStyle", style: "fedcba9876543210fedcba9876543210fedcba98", set: { paints: [{ type: "solid", color: "#16a34a" }] } }], [{ name: "Brand/Accent" }]);
check(`a style by key: headed by its name (got ${firstLine(styleKey)})`, /^Style 'Brand\/Accent'/.test(firstLine(styleKey)) && !/fedcba/.test(firstLine(styleKey)));
const unreadSource = cardLines([{ op: "setVariable", variable: "VariableID:123:4", value: "#16a34a" }], []);
check(`unread, a selector is never the heading (got ${firstLine(unreadSource)})`, firstLine(unreadSource) === "A variable: → #16a34a");
const compById = cardLines([patch("5:1", { radius: 8 })], [{ name: "Base", component: "Button", old: { radius: 4 }, follows: 12 }]);
check(`a main component patched by node id: headed by the component's name, no id (got ${firstLine(compById)})`, /^Main component 'Button', layer 'Base'/.test(firstLine(compById)) && !/5:1/.test(firstLine(compById)));
const compResend = cardLines([{ op: "createTree", tree: { type: "COMPONENT", name: "Button", children: [] } }], [{ updates: "Button", component: "Button", follows: 2 }]);
check(`a component re-sent: headed by its name (got ${firstLine(compResend)})`, firstLine(compResend) === "Updates component 'Button' in place — 2 layers follow");
const main = cardLines([patch("5:1", { radius: 8 })], [{ name: "Base", component: "Button", old: { radius: 4 }, follows: 12 }]);
check("a patch inside a main component is its own line, with the instances that follow", firstLine(main) === "Main component 'Button', layer 'Base': radius 4 → 8 — 12 layers follow");
// Every other op on a layer in a main component: its own line, the component and the layer named, what follows it said.
const inCard = { name: "Title", component: "Card", follows: 12 };
const modeOp: WriteOp = { op: "setVariableMode", nodeId: "5:1", collection: "Theme", mode: "Dark" };
check("a variable mode in a main component", firstLine(cardLines([modeOp], [inCard])) === "Main component 'Card', layer 'Title': 'Theme' mode → 'Dark' — 12 layers follow");
check("…on the component itself, cleared", firstLine(cardLines([{ op: "clearVariableMode", nodeId: "5:1", collection: "Theme" }], [{ ...inCard, name: "Card" }])) === "Main component 'Card': 'Theme' mode → inherited — 12 layers follow");
check("…never grouped with the same mode on ordinary layers", cardLines([modeOp, modeOp, modeOp], [{ name: "A" }, inCard, { name: "B" }]).map(lineText).join("|") === "2 layers: 'Theme' mode → 'Dark'|Main component 'Card', layer 'Title': 'Theme' mode → 'Dark' — 12 layers follow");
const backOp: WriteOp = { op: "setReactions", nodeId: "5:1", reactions: [{ trigger: "on_click", actions: [{ type: "back" }] }] };
const backLine = firstLine(cardLines([backOp], [{ ...inCard, old: { prototype: 2 } }]));
check(`prototype interactions in a main component (got ${backLine})`, /^Main component 'Card', layer 'Title': prototype 2 interactions → .+ — 12 layers follow$/.test(backLine));
const swapLine = firstLine(cardLines([{ op: "replaceWithInstance", nodeId: "5:1", component: "Icon" }], [inCard]));
check(`a swap inside a main component (got ${swapLine})`, /^Main component 'Card': replaces 'Title' with an instance of 'Icon' — 12 layers follow; /.test(swapLine));
const keyedLine = firstLine(cardLines([{ op: "createTree", tree: { key: "t", name: "Title" } }], [{ ...inCard, updates: "Title" }]));
check(`a keyed re-send whose result sits in a main component (got ${keyedLine})`, keyedLine === "Main component 'Card': updates 'Title' in place — 12 layers follow");
const tree: WriteOp = { op: "createTree", tree: { name: "Settings card", layout: { display: "flex", flexDirection: "column", width: 320 }, heightMode: "hug", children: [{ text: "Hi" }] } };
const created = cardLines([tree], [{ lands: "right of the existing frames" }]);
check("a new frame: its name, its size (a width only: height hugs content), what is inside, where it lands",
  firstLine(created) === "New frame 'Settings card', 320 wide, height hugs content, 1 layer inside — lands right of the existing frames");
check("a keyed re-send says it updates in place", firstLine(cardLines([tree], [{ updates: "Settings card" }])) === "Updates 'Settings card' in place");
check("no line carries a node id or the dry run's check details", ![...grouped, ...v, ...created].some((l) => /\d+:\d+|checked against|put back if/.test(lineText(l))));
check("a delete says it cannot be put back", /cannot be put back/.test(firstLine(cardLines([{ op: "delete", nodeId: "3:3" }], [{ name: "Old" }]))));
const delOps: WriteOp[] = [{ op: "delete", nodeId: "3:3" }];
check("a delete the plugin read: how many layers go with it, and how many are existing ones",
  firstLine(cardLines(delOps, [{ name: "Old card", inside: 12, existing: 13 }])) === "Deletes 'Old card' and the 12 layers inside it (13 existing layers) — cannot be put back from here; only Undo in Figma brings it back"
  && firstLine(cardLines(delOps, [{ name: "Note", inside: 0, existing: 1 }])) === "Deletes 'Note' (an existing layer) — cannot be put back from here; only Undo in Figma brings it back"
  && firstLine(cardLines(delOps, [{ name: "Mine", inside: 2 }])) === "Deletes 'Mine' and the 2 layers inside it — cannot be put back from here; only Undo in Figma brings it back");
check("values in a few words", valueText("hidden", true) === "hidden" && valueText("text", "x".repeat(60)).length === 42 && valueText("box", { w: 320, h: 200 }) === "320×200" && valueText("fills", []) === "none");

console.log("\nthe size of a new frame (shared with the dry run):");
check("both sides: W×H", sizePhrase({ box: { w: 320, h: 200 } }) === "320×200");
check("a width only never reads '×undefined'", sizePhrase({ layout: { width: 320 } }) === "320 wide, height left at Figma's default" && sizePhrase({ layout: { width: 320 }, heightMode: "hug" }) === "320 wide, height hugs content");
const spec = { name: "Card", layout: { display: "flex" as const, width: 320 }, heightMode: "hug" as const };
const { summary } = checkTree(spec);
check("the dry run's sentence says it the same way", /creates frame 'Card' 320 wide, height hugs content, horizontal auto-layout with/.test(describeTree(spec, undefined, summary)) && !/undefined/.test(String(writeOpPreview({ op: "createTree", tree: spec }, 0).change)));

console.log("\nthe before/after picture (decision 26):");
check("a screen is scaled to fit the 560×800 box", pictureScale(375, 812) === 800 / 812 && pictureScale(1440, 900) === 560 / 1440 && PICTURE_W === 560 && PICTURE_H === 800);
check("a small layer is drawn at most twice its size; one with no area is not drawn", pictureScale(24, 24) === 2 && pictureScale(0, 10) === 0 && pictureScale(10, 0.5) === 0 && pictureScale(Number.NaN, 10) === 0);
check("a page more than 3 times as tall as wide is a scrolling page (pictured by a layer within it)", tooTall(375, 1126) && !tooTall(375, 1125) && !tooTall(0, 100));
const ranked = rankScreens(["a", "b", "b", "c", "c", "c", "d", "e", "f"]);
check("screens are pictured by how many changed layers they hold, ties by first seen, at most 4; the rest counted",
  PICTURE_MAX === 4 && ranked.ids.join(",") === "c,b,a,d" && ranked.more === 2 && rankScreens([]).ids.length === 0 && rankScreens([]).more === 0);
check("every side with no picture says why in plain words", Object.values(NO_PICTURE).every((t) => t.length > 0 && !/undefined|null/.test(t)) && /^New/.test(NO_PICTURE.new) && /Undo/.test(NO_PICTURE.deleted));

console.log("\nwhat a row may not leave out:");
const solid = (color: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ type: "solid", color, ...more });
const fills = (from: unknown, to: unknown[]): string => firstLine(cardLines([patch("1:1", { fills: to })], [{ name: "A", old: { fills: from } }]));
const says = (what: string, got: string, want: string): void => { check(`${what} (got ${got})`, got === want); };
says("a paint whose opacity alone changes", fills([solid("#3b82f6")], [solid("#3b82f6", { opacity: 0.5 })]), "Layer 'A': fills #3b82f6 → #3b82f6 at 50%");
says("…given as the hex's fourth pair", fills([solid("#3b82f6", { opacity: 0.2 })], [solid("#3b82f680")]), "Layer 'A': fills #3b82f6 at 20% → #3b82f6 at 50%");
says("…a short hex with a fourth digit, and an opacity of its own", fills([solid("#000")], [solid("#0008", { opacity: 0.5 })]), "Layer 'A': fills #000 → #000000 at 27%");
says("a text bound to a variable, where the two differ", firstLine(cardLines([{ op: "setText", nodeId: "1:1", text: "x".repeat(60) + "NEW" }], [{ name: "T", old: { text: { boundTo: "copy", value: "x".repeat(60) + "OLD" } } }])), "Text 'T': text variable 'copy' (“…xxxxxxxxxxxxOLD”) → “…xxxxxxxxxxxxNEW”");
says("a colour bound to a variable is named, with its value", fills([solid("#3b82f6", { tokens: { color: "color/accent" } })], [solid("#3b82f6")]), "Layer 'A': fills variable 'color/accent' (#3b82f6) → #3b82f6");
says("…and so is one the patch binds", fills([solid("#3b82f6")], [solid("#3b82f6", { tokens: { color: "color/accent" } })]), "Layer 'A': fills #3b82f6 → variable 'color/accent' (#3b82f6)");
says("a change below the first paint", fills([solid("#ffffff"), solid("#000000")], [solid("#ffffff"), solid("#111111")]), "Layer 'A': fills #ffffff + #000000 → #ffffff + #111111");
const grad = (colours: string[], more: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ type: "gradient", kind: "GRADIENT_LINEAR", stops: colours.map((color, i) => ({ pos: i / (colours.length - 1), color })), transform: [[1, 0, 0], [0, 1, 0]], ...more });
const two = ["#6366f1", "#ec4899"];
says("a gradient is its kind and its colours", fills([solid("#ffffff")], [grad(two)]), "Layer 'A': fills #ffffff → linear gradient #6366f1 → #ec4899");
says("…three stops are all said, with a see-through one's opacity and the paint's own", valueText("fills", [grad(["#000000b3", "#111", "#fff"], { kind: "GRADIENT_RADIAL", opacity: 0.5 })]), "radial gradient #000000 at 70% → #111 → #fff, opacity 50%");
says("…of more, the first and the last, and how many", valueText("fills", [grad(["#111111", "#222222", "#333333", "#444444", "#555555"]), solid("#ffffff")]), "linear gradient #111111 → … → #555555 (5 stops) +1");
says("…a style's paints too", valueText("paints", [grad(two, { kind: "GRADIENT_ANGULAR" })]), "angular gradient #6366f1 → #ec4899");
{
  says("a gradient that only turns shows its transform, never 'x → x'", fills([grad(two)], [grad(two, { transform: [[0, 1, 0], [-1, 0, 1]] })]), "Layer 'A': fills … transform [1, 0, 0] [0, 1, 0] → … transform [0, 1, 0] [-1, 0, 1]");
  const middle = fills([grad(["#111111", "#222222", "#333333", "#444444"])], [grad(["#111111", "#aaaaaa", "#333333", "#444444"])]);
  check(`…one whose middle stop alone changes shows that stop (got ${middle})`, middle.includes("#222222") && middle.includes("#aaaaaa"));
}
says("a stop bound to a variable in the file is named", fills([{ ...grad(two), stops: [{ pos: 0, color: "#6366f1", tokens: { color: "brand/a" } }, { pos: 1, color: "#ec4899" }] }], [grad(two)]), "Layer 'A': fills linear gradient variable 'brand/a' (#6366f1) → #ec4899 → linear gradient #6366f1 → #ec4899");
const shadow = (more: Record<string, unknown> = {}): Record<string, unknown> => ({ type: "drop_shadow", color: "#0000001a", offset: { x: 0, y: 4 }, radius: 6, ...more });
const effects = (from: unknown, to: unknown[]): string => firstLine(cardLines([patch("1:1", { effects: to })], [{ name: "A", old: { effects: from } }]));
says("shadows: the first in words, the rest counted", effects([], [shadow({ spread: -1 }), shadow()]), "Layer 'A': effects none → drop_shadow #0000001a 0,4 6 -1 +1");
says("…taken away", effects([shadow()], []), "Layer 'A': effects drop_shadow #0000001a 0,4 6 → none");
says("…numbers as the file keeps them (32-bit) are rounded", valueText("effects", [shadow({ offset: { x: 0, y: 0.30000001192092896 } })]), "drop_shadow #0000001a 0,0.3 6");
says("…a blur, and a kind a spec cannot write", valueText("effects", [{ type: "layer_blur", radius: 4 }]) + " / " + valueText("effects", [{ type: "glass" }]), "layer_blur 4 / glass");
says("…a variable it was bound to", effects([shadow({ tokens: { color: "shadow/ink" } })], [shadow()]), "Layer 'A': effects drop_shadow #0000001a 0,4 6 (color from variable 'shadow/ink') → drop_shadow #0000001a 0,4 6");
{
  const second = effects([shadow(), shadow({ radius: 8 })], [shadow(), shadow({ radius: 12 })]);
  check(`…a change below the first is shown (got ${second})`, / 8 → /.test(second) && / 12$/.test(second));
}
says("a number bound to a variable", firstLine(cardLines([patch("1:1", { radius: 8 })], [{ name: "A", old: { radius: { boundTo: "radius/md", value: 8 } } }])), "Layer 'A': radius variable 'radius/md' (8) → 8");
const long = "By continuing you agree to the terms of service and the privacy policy, ";
const longText = firstLine(cardLines([{ op: "setText", nodeId: "1:1", text: long + "valid from May" }], [{ name: "T", old: { text: long + "valid from June" } }]));
says("two long texts that start alike show where they differ", longText, "Text 'T': text “… valid from June” → “… valid from May”");
check("two layers whose long texts differ late are 'mixed', not one value", /text mixed → /.test(firstLine(cardLines(["1:1", "1:2"].map((nodeId): WriteOp => ({ op: "setText", nodeId, text: "x" })), [{ old: { text: long + "a" } }, { old: { text: long + "b" } }]))));
const runsText = firstLine(cardLines([patch("1:1", { runs: [{ text: long }, { text: "new" }] })], [{ name: "T", old: { runs: long + "old" } }]));
check(`styled runs too (got ${runsText})`, /old” → “….*new” in 2 styled runs/.test(runsText));
const styled = firstLine(cardLines([{ op: "setStyle", style: "Brand", set: { paints: [solid("#3b82f6", { opacity: 0.5 })] } }], [{ name: "Brand", old: { paints: [solid("#3b82f6")] }, follows: 1 }]));
says("a style's paint opacity", styled, "Style 'Brand': paints #3b82f6 → #3b82f6 at 50% — 1 layer follows");
const resend = (r: Parameters<typeof cardLines>[1]): string => firstLine(cardLines([{ op: "createTree", tree: { key: "home", name: "Home" } }], r));
says("a keyed re-send says how many layers it removes", resend([{ updates: "Home", removes: 3 }]), "Updates 'Home' in place — removes 3 layers");
says("…and nothing when it removes none", resend([{ updates: "Home" }]), "Updates 'Home' in place");
says("…before what follows", resend([{ updates: "Home", component: "Card", removes: 1, follows: 2 }]), "Main component 'Card': updates 'Home' in place — removes 1 layer; 2 layers follow");
const varLine = (r: NonNullable<Parameters<typeof cardLines>[1]>[number]): string => firstLine(cardLines([{ op: "setVariable", variable: "gap", value: 8 }], [{ name: "gap", old: { Default: 4 }, ...r }]));
says("followers that cannot be read are not 'nothing uses it yet'", varLine({ follows: 0, followsUnread: true }), "Variable 'gap': 4 → 8 — what uses it could not be read");
says("…and a count that may be low says so", varLine({ follows: 2, followsUnread: true }), "Variable 'gap': 4 → 8 — at least 2 layers follow (not all of what uses it could be read)");
const ruleLine = (skipped: LockedLayers): string => firstLine(cardLines([{ op: "patchWhere", where: { name: "Row" }, set: { opacity: 0.5 } }], [{ matched: 2, pages: [{ page: "Home", count: 2 }], skipped }]));
says("a rule's skipped locked layers", ruleLine({ count: 2, layers: [{ id: "1:1", name: "Row" }, { id: "1:2", name: "Row", inside: "Panel" }] }), "2 layers matching name 'Row': opacity → 50% — on 'Home' (2); skips 2 locked layers: 'Row', 'Row' (inside the locked 'Panel')");
says("the batch's locked layers, the names capped", lockedLine(lockedLayers(["A", "B", "C", "D", "E", "F", "G"].map((name) => ({ id: name, name })))), "Changes 7 locked layers: 'A', 'B', 'C', 'D', 'E' and 2 more");
says("a main component's locked instances", firstLine(cardLines([patch("5:1", { radius: 8 })], [{ name: "Button", component: "Button", old: { radius: 4 }, follows: 12, followsLocked: 3 }])), "Main component 'Button': radius 4 → 8 — 12 layers follow, 3 of them locked");
says("…the only one", firstLine(cardLines([patch("5:1", { radius: 8 })], [{ name: "Button", component: "Button", old: { radius: 4 }, follows: 1, followsLocked: 1 }])), "Main component 'Button': radius 4 → 8 — 1 layer follows, and it is locked");

console.log("\nwhat Figma refuses fails the dry run:");
const refusal = (o: Record<string, unknown>): string => String(writeOpError(o, 0));
for (const name of ["space.md", "{gap}", "a.b/c", "a//b", "/a", "a/", "$a", "a/$b"]) check(`a variable named '${name}' (got ${refusal({ op: "createVariables", collection: "C", variables: [[name, "number", 1]] })})`, /ops\[0\]\.variables\[0\]\[0\]: Figma refuses/.test(refusal({ op: "createVariables", collection: "C", variables: [[name, "number", 1]] })));
check("…a group with '/' is fine", writeOpError({ op: "createVariables", collection: "C", variables: [["space/md", "number", -4], ["a$b", "number", 1], ["a / b", "number", 1]] }, 0) === null);
for (const [o, field] of [[{ op: "createFrame", width: -10, height: 20 }, "width"], [{ op: "createFrame", width: 10, height: -1 }, "height"], [{ op: "createText", text: "a", fontSize: -12 }, "fontSize"], [{ op: "createFrame", padding: [0, -4, 0, 0] }, "padding"]] as Array<[Record<string, unknown>, string]>) {
  check(`a negative ${field} (got ${refusal(o)})`, new RegExp("ops\\[0\\]\\." + field + "` is not ").test(refusal(o)));
}
check("…0 is 'not given', and a negative gap is Figma's to have", writeOpError({ op: "createFrame", width: 0, height: 0, itemSpacing: -8 }, 0) === null);

report();

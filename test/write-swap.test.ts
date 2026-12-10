// Replacing a candidate occurrence with an instance of its component (#239), the pure halves: the op's wire check and
// batch rule (bridge/src/swap-spec.ts through commands.ts writeOpError / argsShapeError), the dry run's sentence
// (commands.ts writeOpPreview) and the review card's line (review-card.ts). The file's half is test/harness/swaps.ts.
//   bun test/write-swap.test.ts
import { check, report } from "./assert.ts";
import { argsShapeError, writeOpError, writeOpPreview, WRITE_OPS, type WriteOp } from "../bridge/src/commands.ts";
import { swapBatchError, swapPlanText, variantPairs } from "../bridge/src/swap-spec.ts";
import { cardLines, lineText } from "../bridge/src/review-card.ts";

const swap = (extra: Record<string, unknown> = {}): WriteOp => ({ op: "replaceWithInstance", nodeId: "12:40", component: "Card", ...extra });
const err = (o: unknown): string => String(writeOpError(o, 0));

console.log("\nthe wire check:");
check("a swap with a node and a component passes; props of strings and booleans too",
  writeOpError(swap(), 0) === null && writeOpError(swap({ props: { Size: "Large", "Show icon": false } }), 0) === null);
check("it needs both", /missing component/.test(err({ op: "replaceWithInstance", nodeId: "1:2" })) && /missing nodeId/.test(err({ op: "replaceWithInstance", component: "Card" })));
check("an empty component name is refused", /ops\[0\]\.component`: the component to swap the layer for/.test(err(swap({ component: " " }))));
check("props must be an object of strings and booleans", /ops\[0\]\.props` is not an object/.test(err(swap({ props: ["x"] }))) && /ops\[0\]\.props\.Size` is not a string or a boolean/.test(err(swap({ props: { Size: 3 } }))));
check("a placement field is refused by name: the instance lands where the layer is", /ops\[0\]\.parentId`: replaceWithInstance takes only `nodeId`, `component` and `props`/.test(err(swap({ parentId: "1:1" }))));
check("only a swap names a component or props", /ops\[0\]\.component`: only a replaceWithInstance op/.test(err({ op: "delete", nodeId: "1:2", component: "Card" })));
check("its row: it removes a layer (counted as a delete), and needs nodeId and component",
  WRITE_OPS.replaceWithInstance.effect === "deletes" && WRITE_OPS.replaceWithInstance.required.join() === "nodeId,component");

console.log("\nthe batch rule:");
check("swaps alone pass", swapBatchError([swap(), swap({ nodeId: "12:41" })]) === null && swapBatchError([{ op: "delete", nodeId: "1:2" }]) === null);
check("a swap beside another op is refused, naming it", /`ops\[1\]` \(patch\): a batch with replaceWithInstance holds only replaceWithInstance ops/.test(String(swapBatchError([swap(), { op: "patch", nodeId: "1:2", set: {} }]))));
check("the same layer twice is refused", /`ops\[1\]\.nodeId` '12:40' is swapped by ops\[0\] too/.test(String(swapBatchError([swap(), swap()]))));
check("the wire refuses such a batch whole", /holds only replaceWithInstance ops/.test(String(argsShapeError("write", { ops: [{ op: "delete", nodeId: "1:2" }, swap()] }))));

console.log("\nthe words:");
const step = writeOpPreview(swap({ props: { Size: "Large" } }), 0);
check("the dry run says what it does before the file is read", step.effect === "deletes" && step.target === "12:40"
  && /replaces node 12:40 with an instance of 'Card' with Size=Large at its place/.test(String(step.change)) && /always waits for the designer's review/.test(String(step.change)));
check("a layer's name spells variant values", JSON.stringify(variantPairs("Size=Large, State=Hover")) === JSON.stringify({ Size: "Large", State: "Hover" })
  && JSON.stringify(variantPairs("Pro card")) === "{}" && JSON.stringify(variantPairs("=x, a=")) === "{}");
const plan = { component: "Card", carried: ["text 'Title': 'Pro'"], lost: ["layer 'Badge' (FRAME)"], existing: 4 };
check("a plan in one line: kept, then lost", swapPlanText(plan) === "keeps text 'Title': 'Pro'; loses layer 'Badge' (FRAME)"
  && swapPlanText({ ...plan, carried: [], lost: [] }) === "loses nothing the component has no place for");
const lines = cardLines([swap()], [{ name: "Pro card", swap: { ...plan, variant: "Size=Large" } }]);
check("the card's line names the layer, its owner and the component, what is kept and lost, and that only Undo brings it back",
  lineText(lines[0] ?? { head: "", rows: [], ops: [] }) === "Replaces 'Pro card' (4 existing layers) with an instance of 'Card (Size=Large)' — keeps text 'Title': 'Pro'; loses layer 'Badge' (FRAME); the layer cannot be put back from here; only Undo in Figma brings it back");

report();

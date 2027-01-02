// Writes (code -> design): minimal, EXPLICIT, safe command set (no eval).
import { errMsg } from "./util";
import { ifDefined } from "../../bridge/src/json-util.ts";
import { parseHexColor, HEX_COLOR_HINT } from "../../bridge/src/hex-color.ts";
import { swapBatchError } from "../../bridge/src/swap-spec.ts";
import { EDITS_OFF_MESSAGE, reviewLines, waitingMessage, writeOpError, type AppliedWrite, type WriteOp, type WriteResult } from "../../bridge/src/commands.ts";
import { cardLines } from "../../bridge/src/review-card.ts";
import { checkPatch, isPatchSet } from "../../bridge/src/patch-spec.ts";
import { takeRunWarnings } from "./text-runs";
import { notesApart } from "../../bridge/src/annotation-spec.ts";
import { previewOffered, reviewDecision } from "../../bridge/src/review-policy.ts";
import { editsAllowed, editsAllowedNow } from "./edits";
import { countUnreviewed, layersSinceApproval, openCard, outcomeOf, rememberWrite, reviewWrites, waitingTicket, type Card, type CardView, type PutBack, type Stale } from "./review";
import { feedNow, feedOverran, touchedSince, watchToo } from "./change-feed";
import { removeVariant } from "./variant-names";
import { asLeft, guarded, guardWith, joined, layersMoved, ShownChanged, startOp, stillAsShown, stillGoing, stillMains, UNREADABLE, watchSides } from "./card-guard";
import { changedSince, fileValues, type FileValues } from "./review-compare";
import { readBatch, SHOW_CAP } from "./review-reads";
import { queueWork } from "./state";
import { toast } from "./toast";
import { applyMode, resolveModeOps, type ModeTarget } from "./variable-modes";
import { applyNote, isNoted, resolveNoteOps, type NoteTarget } from "./annotations";
import { applyFlow, applyReactions, destinationIds, resolvePrototypeOps, type ProtoTarget } from "./reactions";
import { buildTree, resolveTreeOps, treeGone, type TreeTarget } from "./tree";
import { destGone, intoLockedProblems, makeDest, pageHolding } from "./places";
import { guardLocks, refuseIntoLocked, stillUnlocked } from "./locks";
import { applyUpdate, checkRemoval, removalCount, removalsOf, resolveKeyed, stillAsPlanned, touchedBy } from "./keyed";
import { countPropertySteps, fileChanged, orphanWarnings, propertyCalls, propertyUndoSteps, removeDefs } from "./component-build";
import { fontReady, loadFontOrThrow } from "./fonts";
import { applyPatch, changesBefore, keepText, resolvePatchOps, restoring, type PatchTarget } from "./patch";
import { addStyled, keptSentence, styledTo, watch } from "./kept";
import { markCreated } from "./session";
import { resolveRuleOps, type RuleTarget, type ShownRule } from "./rules";
import { applyStyle, applyVariable, resolveSourceOps, type StyleTarget, type VariableTarget } from "./sources";
import { applyCreates, CreateFailed, isCreateOp, resolveCreateOps, updatedSources } from "./creates";
import { setBatchPlan } from "./batch-plan";
import { bindTreeOps } from "./bind";
import { applyDelete, applyMove, checkDelete, checkDeleteLimit, existingDeleteCount, idsDeletedWith, mainRemovedWith, nestedDeletes, nestedNow, nodesBelow, resolveStructureOps, type DeleteTarget, type MoveTarget } from "./structure";
import { asideOf, backLine, batchRefusal, countChanges, goneSentence, hasLanded, keptLine, landedResult, landedText, leftSomething, letGo, mergeLanded, newRestorePass, notQuite, opSaid, refusalReason, restoreChanges, restoredRows, RestoreStopped, staying, textsOf, type Change, type Landed, type Note, type OpProblem } from "./write-batch";
import type { WritesMsg } from "./messages";
import { checkImages, makeImages, setBatchImages, type MadeImage } from "./images";
import { imageTableError, type ImageTable } from "../../bridge/src/image-spec.ts";
import { lockedLayers, lockedLine } from "../../bridge/src/lock-spec.ts";
import { inDocument, nodeById, noNode, stillInDocument, takeBack } from "./node-lookup";
import { Around, moveReach, patchReach, type Reach } from "./around";
import { applySwap, resolveSwapOps, swapRemovals, type SwapTarget } from "./swaps";

// Hex colours (#rgb, #rgba, #rrggbb, #rrggbbaa) are the only form accepted; the 4th pair is alpha,
// which Figma carries as paint.opacity (not in .color). Anything else throws, so the batch reports
// the failed op instead of painting a wrong colour: a write can arrive from any bridge client, not only
// through the MCP schema.
function solidPaint(hex: string | undefined, what: string): SolidPaint {
  const c = parseHexColor(hex);
  if (!c) throw new Error(what + ": '" + String(hex) + "' is not a valid colour — expected " + HEX_COLOR_HINT);
  const p: { type: "SOLID"; color: RGB; opacity?: number } = { type: "SOLID", color: { r: c.r, g: c.g, b: c.b } };
  if (c.a !== undefined) p.opacity = c.a;
  return p;
}

// Resolve an explicit parentId to a container, or throw. Same contract as setFill/setText below: a
// write that didn't land where it was asked to must NOT report success.
//
// This is resolved BEFORE the node is created, deliberately. nodeById resolves to null for an
// invalid or removed id — and for invisible instance children when skipInvisibleInstanceChildren is
// on (which the design-system read toggles) — so a stale id is ordinary, not exotic. The old code
// silently fell back to currentPage: an agent composing a tree (createFrame root -> createFrame
// parentId:root -> children) got ok:true and a flat pile of nodes on the canvas. Validating first
// also means a bad parent fails WITHOUT leaving an orphan node the caller can't see in `applied`.
const parentGone = (parentId: string): string => "parent '" + parentId + "' not found (invalid or removed id)";
async function resolveParent(parentId?: string): Promise<ChildrenMixin & BaseNode> {
  if (!parentId) return figma.currentPage;
  const p = await nodeById(parentId);
  if (!p) throw new Error(parentGone(parentId));
  if (!("appendChild" in p)) throw new Error("parent '" + p.name + "' (" + p.type + ") cannot have children");
  for (let a: BaseNode | null = p; a; a = a.parent) {
    if (a.type === "INSTANCE") throw new Error("parent '" + p.name + "' is " + (a === p ? "an instance" : "inside the instance '" + a.name + "'") + ", which cannot take new children");
  }
  refuseIntoLocked(p);
  // manifest documentAccess is "dynamic-page": appendChild on a PageNode requires the page to be
  // loaded first, or it throws. The read plane already does this (collect.ts / components.ts).
  if (p.type === "PAGE") {
    await p.loadAsync();
    if (!inDocument(p)) throw new Error(parentGone(parentId)); // deleted while it loaded
  }
  return p as ChildrenMixin & BaseNode;
}

// WriteOp (the args of one op), AppliedWrite and WriteResult are the bridge's wire contract, so they
// are imported from it rather than re-declared here. WriteOp's optionals are `T | undefined`;
// applyWrite tests each for truthiness / `!= null`, so absent and undefined behave the same. applyWrites
// has already checked every op against its WRITE_OPS row (a known op, typed fields, the required ones
// present); the default branch below still refuses anything else, as a last line.
// The designer can untick "Allow edits" while a batch is running: the window's message is handled at any await
// below (a node lookup, a font load). So consent is re-checked right before each mutation, not only once per
// batch, and a revoked one stops the batch there (gatedWrites reports the applied prefix as refused).
class EditsRevoked extends Error {}
/** A preview's run (runBatch, mode "preview"): whether its card still wants it (review.ts: no answer, withdrawal or
 *  expiry queued). Asked by consent() too, so a preview stops at its next change to the file once its card is ending:
 *  what it did is put back, as for any failed batch, and a run that leaves nothing is skipped (runBatch). */
let previewWanted: (() => boolean) | null = null;
const cardStopped = (): boolean => !!previewWanted && !previewWanted();
/** A failed batch whose put-back was not whole (a change kept, a part the designer changed since left as they made it,
 *  what a deleted layer grew): never taken for a preview that left nothing (runBatch). */
const notWhole = new WeakSet<WriteResult>();
/** "Allow edits", and in a preview its card still wanting it: what an image made or a library import asks before each. */
const previewAllowed = (): boolean => !cardStopped() && editsAllowedNow();
function consent(): void {
  if (cardStopped()) throw new Error("the review ended before this preview landed");
  if (!editsAllowedNow()) throw new EditsRevoked("'Allow edits' was turned off in the Design Twin plugin partway through this batch — the ops before this one were applied. Tick 'Allow edits' in the plugin window, then retry the rest.");
}

// What an op resolved to before the batch ran: a variable-mode op's node/collection/mode (variable-modes.ts
// resolveModeOps), a createTree op's page, section and fonts (tree.ts resolveTreeOps, places.ts), a patch's node and names (patch.ts
// resolvePatchOps), a move's node and new parent (structure.ts).
interface Resolved {
  mode?: ModeTarget | undefined; proto?: ProtoTarget | undefined; tree?: TreeTarget | undefined; patch?: PatchTarget | undefined; move?: MoveTarget | undefined;
  variable?: VariableTarget | undefined; style?: StyleTarget | undefined; rule?: RuleTarget | undefined; swap?: SwapTarget | undefined; note?: NoteTarget | undefined;
}

/** A node an op just created, as a Change whose undo removes it. */
function createdNode(n: SceneNode): Change {
  markCreated(n);
  return { applied: { id: n.id }, kind: "created node", what: "the new node '" + n.name + "' (" + n.id + ")", on: n, made: true, owns: [n], restore(_allowed, ours) { takeBack([n], ours); } };
}

/** What an op can move beside what it sets (around.ts), read before it runs. */
async function reachOf(op: WriteOp, r: Resolved, mayGoBack: boolean): Promise<Reach> {
  if (r.patch) return patchReach([r.patch]);
  if (r.rule) return patchReach(r.rule.matches);
  if (r.move) return moveReach(r.move);
  if (r.swap) return { into: [r.swap.node.removed ? null : r.swap.node.parent] };
  if (r.mode) return { under: [r.mode.node] };
  if (r.variable) return mayGoBack || r.variable.modes.length > 1 ? { sources: [{ variable: r.variable.variable }] } : {};
  if (r.style) return mayGoBack ? { sources: [{ style: r.style.style }] } : {};
  if (r.tree && r.tree.update) {
    const u = r.tree.update, of = patchReach([...u.patches.values()]);
    // A component's property can have another default, which every instance shows: each main component of the result counts.
    const mains = u.component ? [u.root, ...(u.root.type === "COMPONENT_SET" && inDocument(u.root) ? u.root.children : [])] : [];
    return { boxes: [...u.plan.updates.map((x) => x.ref), ...(of.boxes || []), ...mains], laid: of.laid || [], looks: of.looks || [], into: [...u.plan.builds, ...u.plan.orders].map((x) => x.parent), hands: of.hands || [], under: u.component ? [u.root] : [] };
  }
  if ((op.op === "setText" || op.op === "setFill") && op.nodeId) {
    const n = await nodeById(op.nodeId);
    if (!n || n.type === "PAGE" || n.type === "DOCUMENT") return {};
    return op.op === "setText" ? { boxes: [n], looks: [[n, ["characters"]]] } : { looks: [[n, ["fills"]]] };
  }
  if ((op.op === "createFrame" || op.op === "createText") && op.parentId) return { into: [await nodeById(op.parentId)] };
  return {};
}

// Every op that changes the file pushes the Change it made onto `changes` (a node created, a value overwritten, a mode
// set, a tree built, a node moved), so a later failure can undo all of them.
async function applyWrite(op: WriteOp, { mode, proto, tree, patch, move, variable, style, rule, swap, note }: Resolved, changes: Change[]): Promise<AppliedWrite> {
  switch (op.op) {
    case "createFrame": {
      const parent = await resolveParent(op.parentId); // before createFrame — no orphan on a bad parent
      const fill = op.fill ? solidPaint(op.fill, "createFrame fill") : null; // likewise: a bad colour leaves no node
      consent();
      const f = figma.createFrame();
      // On the list before anything else can throw: a failure below removes the node with the rest of the batch.
      const change = createdNode(f);
      changes.push(change);
      if (op.name) f.name = op.name;
      if (op.width && op.height) f.resize(op.width, op.height);
      if (op.layoutMode) f.layoutMode = op.layoutMode; // HORIZONTAL | VERTICAL
      if (op.itemSpacing != null) f.itemSpacing = op.itemSpacing;
      if (op.padding) {
        f.paddingTop = op.padding[0];
        f.paddingRight = op.padding[1];
        f.paddingBottom = op.padding[2];
        f.paddingLeft = op.padding[3];
      }
      if (fill) f.fills = [fill];
      // Figma made it on the current page: one layer more there, for an op still to run that is numbered among that
      // page's layers (a move with an `index`). It is this op's, not the designer's (#321) — while it is there, and once
      // it has gone into its parent.
      const madeOn = f.parent;
      if (madeOn) joined(madeOn, f);
      stillAsShown(parent);
      parent.appendChild(f);
      asLeft(parent);
      if (madeOn && madeOn !== parent && inDocument(madeOn)) joined(madeOn, f);
      return change.applied;
    }
    case "createText": {
      const parent = await resolveParent(op.parentId); // before createText — no orphan on a bad parent
      const fill = op.fill ? solidPaint(op.fill, "createText fill") : null; // likewise: a bad colour leaves no node
      consent();
      const t = figma.createText();
      const change = createdNode(t);
      changes.push(change);
      const madeOn = t.parent; // the current page, where Figma makes it
      // A font loaded just now is not waited for again (fonts.ts); the checks below are for when it was.
      const font = t.fontName as FontName;
      try { if (!fontReady(font)) await loadFontOrThrow(font); } catch (e) {
        // The font did not load: take back the empty node (unless edits are off by now: then it stays, and is reported).
        if (editsAllowedNow()) { takeBack([t]); changes.pop(); }
        throw e;
      }
      // Revoked during the font load: take back the empty node this op just made, so it leaves nothing.
      if (!editsAllowedNow()) { takeBack([t]); changes.pop(); consent(); }
      // A preview whose card started ending during it: stopped here (the text is on the list: put back with the rest).
      if (previewWanted) consent();
      // The parent deleted during it (node-lookup.ts): likewise, and the op fails as its lookup would have. The current
      // page too, when no parent was named: the text was made on it, and it is not one the designer can see any more.
      if (!inDocument(parent)) { takeBack([t]); changes.pop(); throw new Error(op.parentId ? parentGone(op.parentId) : noNode(parent.id, "page")); }
      // The text itself deleted or detached during it: it is in no page, so nothing of the op is in the file; it fails as
      // missing, and is never written to nor put back on a page.
      if (!inDocument(t)) { changes.pop(); throw new Error(noNode(t.id)); }
      t.characters = op.text || "";
      if (op.fontSize) t.fontSize = op.fontSize;
      if (fill) t.fills = [fill];
      refuseIntoLocked(parent); // locked during it: put back with the rest
      joined(parent, t); // made on the page it goes into, before its font was awaited
      // …or on the page its parent is on: there too it is this op's layer, until it has gone into the parent (#321).
      if (madeOn && madeOn !== parent && inDocument(madeOn)) joined(madeOn, t);
      stillAsShown(parent);
      parent.appendChild(t);
      asLeft(parent);
      if (madeOn && madeOn !== parent && inDocument(madeOn)) joined(madeOn, t);
      return change.applied;
    }
    // setFill/setText THROW rather than no-op. nodeById resolves to null for an invalid or
    // removed id (and for invisible instance children when skipInvisibleInstanceChildren is on), and
    // not every node type carries fills/characters. Returning {id} in those cases reported a write
    // that never happened — over MCP the agent reads that as success and builds on a false premise.
    case "setFill": {
      const nd = op.nodeId ? await nodeById(op.nodeId) : null;
      if (!nd) throw new Error("setFill: no node with id '" + op.nodeId + "' (invalid or removed)");
      if (!("fills" in nd)) throw new Error("setFill: node '" + nd.name + "' (" + nd.type + ") has no fills");
      const paint = solidPaint(op.color, "setFill color");
      consent();
      // A text's paints and paint-style links can differ from run to run even when the paints look the same: kept run by
      // run (keepText loads the fonts that needs).
      if (nd.type === "TEXT") {
        // Deleted while its fonts loaded (node-lookup.ts): checked after each load, before the text is read again.
        const kept = await keepText(nd, () => stillInDocument(nd, "node", "setFill: "));
        stillInDocument(nd, "node", "setFill: ");
        consent();
        stillAsShown(nd);
        stillUnlocked(nd);
        nd.fills = [paint];
        asLeft(nd);
        kept.settle();
        const change: Change = { applied: ifDefined("id", op.nodeId), kind: "fill change", what: "the fill of '" + nd.name + "' (" + nd.id + ")", on: nd, restore: restoring(nd, kept) };
        changes.push(change);
        return change.applied;
      }
      const target = nd as SceneNode & MinimalFillsMixin;
      const w = watch(target);
      addStyled(w, target, "fills", "fillStyleId", "fill");
      stillAsShown(target);
      stillUnlocked(target);
      target.fills = [paint];
      asLeft(target);
      w.settle();
      const change: Change = {
        applied: ifDefined("id", op.nodeId), kind: "fill change", what: "the fill of '" + nd.name + "' (" + nd.id + ")", on: nd,
        // The paints, then the paint style they came from (setting paints detaches it) — unless the designer has given it
        // another fill since: that one stays, and is said.
        async restore(allowed, _ours, pass = newRestorePass()) {
          w.decide(pass);
          if (!w.kept("fills")) {
            const old = styledTo(w, "fills");
            target.fills = old.v as MinimalFillsMixin["fills"];
            if (typeof old.style === "string" && old.style && target.fillStyleId !== old.style) {
              await target.setFillStyleIdAsync(old.style);
              if (!allowed()) throw new RestoreStopped("'Allow edits' was turned off");
            }
          }
          const parts = w.finish(pass);
          return parts.length ? [keptSentence("'" + nd.name + "' (" + nd.id + ")", parts)] : undefined;
        },
      };
      changes.push(change);
      return change.applied;
    }
    case "setText": {
      const nd = op.nodeId ? await nodeById(op.nodeId) : null;
      if (!nd) throw new Error("setText: no node with id '" + op.nodeId + "' (invalid or removed)");
      if (nd.type !== "TEXT") throw new Error("setText: node '" + nd.name + "' is a " + nd.type + ", not TEXT");
      // keepText loads every font the text uses, which setting its characters needs too. Deleted while they loaded
      // (node-lookup.ts): checked after each load, before the text is read again.
      const still = (): void => stillInDocument(nd, "node", "setText: ");
      consent();
      const kept = await keepText(nd, still);
      still();
      consent();
      stillAsShown(nd);
      stillUnlocked(nd);
      nd.characters = op.text || "";
      asLeft(nd);
      kept.settle();
      const change: Change = { applied: ifDefined("id", op.nodeId), kind: "text change", what: "the text of '" + nd.name + "' (" + nd.id + ")", on: nd, restore: restoring(nd, kept) };
      changes.push(change);
      return change.applied;
    }
    // Resolved up front with the rest of the batch: here the target is known to exist and the names to match.
    case "setVariableMode":
    case "clearVariableMode": {
      if (!mode) throw new Error(op.op + ": the op was not resolved before the batch ran");
      consent();
      stillAsShown(mode.node);
      stillUnlocked(mode.node);
      const change = applyMode(mode);
      asLeft(mode.node);
      changes.push(change);
      return change.applied;
    }
    // Resolved up front: the node and every destination exist and are of the kind their navigation goes to (reactions.ts).
    // Each keeps what it replaces.
    case "setReactions": {
      if (!proto || proto.kind !== "reactions") throw new Error("setReactions: the op was not resolved before the batch ran");
      consent();
      return applyReactions(proto, consent, changes);
    }
    case "setFlowStart":
    case "clearFlowStart": {
      if (!proto || proto.kind !== "flow") throw new Error(op.op + ": the op was not resolved before the batch ran");
      consent();
      stillAsShown(proto.node);
      const change = applyFlow(proto);
      asLeft(proto.node);
      changes.push(change);
      return change.applied;
    }
    // Resolved up front: the layer exists and can have annotations (annotations.ts).
    case "annotate": {
      if (!note) throw new Error("annotate: the op was not resolved before the batch ran");
      consent();
      stillAsShown(note.node);
      if (!isNoted(note.node, note.text)) stillUnlocked(note.node); // one it has already changes nothing
      const applied = applyNote(note, changes);
      asLeft(note.node);
      return applied;
    }
    // Resolved up front: its page exists, its fonts are loaded and its names resolved, so the build makes every node
    // without an await; only setting text styles awaits, and consent is checked after each (tree.ts buildTree). The
    // tree lands whole or not at all.
    case "createTree": {
      if (!tree) throw new Error("createTree: the op was not resolved before the batch ran");
      // What it holds from before the batch ran (its page, a layer it copies, the result it updates) is still there; a
      // component it places is checked as it is placed (tree.ts treeGone).
      const gone = treeGone(tree);
      if (gone !== null) throw new Error(gone);
      consent();
      // A key the file already has a result for: that result is updated in place (keyed.ts); its changes go on the list
      // one by one, as they land.
      if (tree.update) return applyUpdate(tree, tree.update, consent, editsAllowedNow, changes);
      // The page and section it lands in that the batch makes, when this is the first op landing there (places.ts):
      // each a change of its own, so a later failure removes it after the frames in it. A page it made is held across
      // its load: deleted meanwhile, the op fails as missing.
      const made = await makeDest(tree.dest, consent, changes);
      const lost = destGone(tree.dest);
      if (lost !== null) throw new Error(lost);
      consent();
      const change = await buildTree(tree, consent, changes);
      changes.push(change);
      return made.page || made.section ? { ...change.applied, ...(made.page ? { pageCreated: made.page } : {}), ...(made.section ? { sectionCreated: made.section } : {}) } : change.applied;
    }
    // Resolved up front: the node exists and has every field, the names resolved and the fonts loaded. The values it
    // replaces are kept; it puts itself back if it throws partway (patch.ts).
    case "patch": {
      if (!patch) throw new Error("patch: the op was not resolved before the batch ran");
      consent();
      return (await applyPatch(patch, consent, editsAllowedNow, changes)).applied;
    }
    // Resolved up front (rules.ts): every layer the rule matches, each a patch whose node, fields, fonts and names
    // resolved. Each keeps what it replaces, so a failure on any of them puts back all of them with the rest of the batch.
    case "patchWhere": {
      if (!rule) throw new Error("patchWhere: the op was not resolved before the batch ran");
      const group = {};
      // Named as the batch resolved it: a node removed since has no name Figma will read.
      const named = (t: PatchTarget, e: unknown): Error => new Error("'" + t.name + "' (" + t.node.id + "), one of the " + rule.matches.length + " layers its rule matches: " + errMsg(e));
      for (const t of rule.matches) {
        consent();
        try { (await applyPatch(t, consent, editsAllowedNow, changes)).group = group; } catch (e) {
          if (e instanceof EditsRevoked || e instanceof ShownChanged) throw e;
          throw named(t, e);
        }
      }
      // Each match's patch awaits (its fonts, a text style): one deleted or detached at a later match's awaits fails the op
      // as missing (node-lookup.ts), never counted as applied.
      for (const t of rule.matches) { try { stillInDocument(t.node); } catch (e) { throw named(t, e); } }
      const first = rule.matches[0];
      return { matched: rule.matches.length, pages: rule.match.pages.length, ...(first && first.unbound ? { unbound: first.unbound } : {}), ...ifDefined("skippedLocked", rule.match.locked) };
    }
    case "move": {
      if (!move) throw new Error("move: the op was not resolved before the batch ran");
      consent();
      // The layer, and the order of the frames it leaves and joins (one gone is the move's to refuse).
      const moved = (inDocument(move.node) ? [move.node, move.node.parent, move.parent] : []).filter((n): n is SceneNode => n !== null && inDocument(n));
      for (const n of moved) stillAsShown(n);
      const change = applyMove(move);
      layersMoved();
      for (const n of moved) asLeft(n);
      changes.push(change);
      return change.applied;
    }
    // Source edits (sources.ts), resolved up front: a local variable or style, its modes, values, fonts and names. Each
    // keeps what it replaces and puts itself back if it throws partway.
    case "setVariable": {
      if (!variable) throw new Error("setVariable: the op was not resolved before the batch ran");
      consent();
      stillAsShown(variable.variable);
      const change = applyVariable(variable, consent);
      asLeft(variable.variable);
      changes.push(change);
      return change.applied;
    }
    case "setStyle": {
      if (!style) throw new Error("setStyle: the op was not resolved before the batch ran");
      consent();
      const change = await applyStyle(style, consent);
      changes.push(change);
      return change.applied;
    }
    // Resolved up front (swaps.ts): the instance lands where the layer is, carrying over what matches; the layer itself is
    // removed with the deletes, after every other op.
    case "replaceWithInstance": {
      if (!swap) throw new Error("replaceWithInstance: the op was not resolved before the batch ran");
      return applySwap(swap, consent, changes);
    }
    // Deletes are not run here: gatedWrites runs them after every other op (a deleted node cannot be brought back).
    case "delete":
      throw new Error("delete: deletes run after the rest of the batch");
    // Nor are the create tables: gatedWrites runs them before every other op (creates.ts applyCreates).
    case "createVariables":
    case "createStyles":
      throw new Error(op.op + ": the create tables run before the rest of the batch");
    default:
      throw new Error("unknown write op: " + op.op);
  }
}

// Apply a batch whole or not at all (docs/write-plane-spec.md decisions 14, 16). Everything is resolved before the
// first op runs; then each op keeps what it replaces, and when op N fails the changes of ops 0..N-1 are put back, newest
// first — values restored, nodes the batch created removed, moved nodes returned — and listed as `restored`. Deletes run
// last, once everything else has landed, since a deleted node cannot be brought back. `applied` lists only what stays:
// all of it on success; on a failure, whatever could not be put back (the designer turned "Allow edits" off, or a
// restore failed), so the caller can always find what is in the file.
//
// A batch may wait for the designer's review (review.ts, spec decision 18). submitWrites is the first half — checked,
// resolved, and either applied at once or put on a card — and the bridge's `write` runs only it, in its run; the card
// then runs the rest as work of its own when the designer answers (the batch approved, a preview, its put-back).
// applyWrites, the test surface, waits for the card's outcome.
//
// Unlike a read, a batch does not run inside the complete-read scope (collect.ts withAllInstanceChildren: the
// skipInvisibleInstanceChildren flag held off for the read, and turned on for a while by a catalogue walk), and needs
// no scope of its own: it can never run inside a read's. Every way a batch reaches the file is a run on the one run
// chain (state.ts) that every read runs on — the bridge's `write` an exclusive run (bridge.ts bridgeWrite), and what a
// card runs queued work (queueWork, below) — so a read always ends, its flag restored, before a batch starts, and a
// read that arrives meanwhile waits for the batch. Nor does a batch read the run context (run.ts) a read fills. The
// host itself enters with the flag on only in Dev Mode, which a batch refuses (batchWrites) before its first lookup.
// The one caller off the chain is applyWrites itself, the __designExport test surface, whose harness drives one thing
// at a time. Pinned by test/harness/run-order.ts ("a write never runs inside a read") for the bridge's write and a
// card's approval, preview and put-back: put any of them off the chain and it runs inside the read's window.
export async function applyWrites(ops: WriteOp[], images?: ImageTable): Promise<WriteResult> {
  const s = await submitWrites(ops, images);
  return "done" in s ? s.done : outcomeOf(s.card);
}

/** A batch as first sent: its result, or the card it waits on. */
export type Submitted = { done: WriteResult } | { card: Card };

export async function submitWrites(ops: WriteOp[], images?: ImageTable): Promise<Submitted> {
  const list = Array.isArray(ops) ? ops : [];
  const r = await runBatch(list, images, "submit", NO_EXPECT);
  if ("skipped" in r || "stale" in r) return { done: notApplied() }; // neither happens to a first send
  return "card" in r ? r : { done: r.result };
}

/** How a batch runs: as first sent (it may wait for review), as the designer approved it, or as a preview of it. */
type Mode = "submit" | "approved" | "preview";
/** What a run leaves beside its result: the changes it made (a preview puts them back) and the existing layers it
 *  counted for the review (review-policy.ts); what it landed, and what the card's earlier previews had (`prior`). */
interface RunOut { changes: Change[]; layers: number; landed: Landed; /** what it moved beside what it set (around.ts) */ around: Around; prior?: Landed | undefined; /** undo steps earlier runs of the same batch left (gatedWrites) */ undoBefore?: number }
/** What is in the file from this batch besides its changes: what its run landed, and what earlier previews of it had. */
const landedOf = (out: RunOut): Landed => out.prior ? mergeLanded(out.prior, out.landed) : out.landed;
/** What a card was made from: each patchWhere op's matches (op index → its token and the selection it looked in, rules.ts),
 *  which on approval must still match, and what the file held under everything the batch overwrites (review-compare.ts;
 *  null before there is a card): other by then, the card is made anew and nothing runs; the locked layers it named, by id
 *  (locks.ts: no other locked layer is changed). */
interface Expect { rules: ReadonlyMap<number, ShownRule>; values: FileValues | null; locks: ReadonlySet<string>; /** where the change feed was as the card went up, and when */ feed?: { seq: number; at: number }; /** fields not checked again while the batch runs, and whether this is its last run (gatedWrites) */ loose?: ReadonlySet<string>; last?: boolean }
const NO_EXPECT: Expect = { rules: new Map(), values: null, locks: new Set() };

// `prior`: what the card's earlier previews of this batch landed (review.ts card.landed), which their put-backs left in
// the file: a refusal or failure of this run says it, as it says what this run landed itself.
// `go`: a preview still wanted (review.ts): asked once the batch has resolved, before anything of it touches the file;
// false runs nothing ({skipped}).
// `approved`: an approved run, told once the file was found as the card showed it and the batch is about to run.
// {stale}: the file is no longer what the card was made from; nothing ran, and the card is to be made anew.
async function runBatch(list: WriteOp[], images: ImageTable | undefined, mode: Mode, expect: Expect, prior?: Landed, go?: () => boolean, approved?: () => void): Promise<{ result: WriteResult; changes: Change[]; landed: Landed; around: Around } | { card: Card } | { skipped: Landed } | { stale: StaleCard; landed: Landed }> {
  // One batch is one Cmd-Z step. Figma keeps every plugin action in a single undo step until commitUndo(), so
  // without these the designer's first Cmd-Z undid every batch since the plugin started (seen live: it removed a
  // frame an earlier batch had created). Commit before, so the batch never joins earlier work, and after, so
  // the next one never joins it. Committing with nothing pending is a no-op.
  const out: RunOut = { changes: [], layers: 0, landed: { imported: 0, images: 0 }, around: new Around(), prior };
  const landed = (): Landed => landedOf(out);
  if (list.length) commitUndo();
  let r: WriteResult | { card: Card } | { stale: StaleCard };
  previewWanted = mode === "preview" && go ? go : null;
  try {
    r = await gatedWrites(list, images, mode, out, expect, approved);
  } catch (e) {
    // A write that throws is said too (its run's "Applying edits…" line must not stay up), then fails as it did.
    if (approved) approved();
    if (mode !== "preview" && list.length) announceThrown(e, out.changes.length > 0 || hasLanded(landed()));
    throw e;
  } finally {
    previewWanted = null;
  }
  if (list.length) commitUndo();
  if ("card" in r) return r;
  if ("stale" in r) return { stale: r.stale, landed: landed() };
  // Refused before it ran: the card comes down first, so what is said below is the window's last word.
  if (approved) approved();
  // A preview its card stopped wanting while it ran (resolving, or at its next change, image or import) that left
  // nothing in the file — refused on the way, or stopped and put back whole, nothing kept (notWhole, keptLine: a part the
  // designer changed since, a section a deleted layer grew): skipped, so the end queued on the card settles it (what it loaded or imported is kept for the card to say).
  // Anything else is its result, said as a failed preview's is.
  if (go && !go() && !r.ok && !r.applied.length && !keptLine.has(r) && !notWhole.has(r)) return { skipped: landed() };
  // A refusal after an import or an image landed tells the agent so, as the designer is told (write-batch.ts).
  const all = landed();
  r = landedResult(r, all);
  // A preview is said by its card. An empty batch says nothing.
  if (mode !== "preview" && list.length) announce(r, all);
  if (mode === "submit" && list.length && r.refused !== "waiting") {
    rememberWrite(r);
    // What a batch that did not wait changed counts toward the next forced review (review-policy.ts).
    if (r.applied.length) countUnreviewed(out.layers);
  }
  return { result: r, changes: out.changes, landed: all, around: out.around };
}

function commitUndo(): void {
  try { figma.commitUndo(); } catch (e) { console.error("[export] figma.commitUndo failed:", e); }
}

// A write is never silent: whatever changed the file (or was refused from changing it) is said in Figma's own
// toast AND on the plugin window's status line (ui.template.html `writes`), which it replaces — the write's run put
// "Applying edits…" there. An empty batch changed nothing and says nothing (runBatch does not call this for one).
// A batch refused in its run because another waits for review is said on the status line only: that card's toast went
// up a moment ago. One refused before any run (bridge.ts, the usual case) is said in a toast only (announceWaiting).
// `landed`: what the batch added that nothing puts back (library imports, images), so a refusal never says "nothing
// changed" after one.
function announce(r: WriteResult, landed?: Landed): void {
  const n = r.applied.length;
  const edits = n + " edit" + (n === 1 ? "" : "s");
  const some = landed && hasLanded(landed) ? landed : null;
  let text: string | null = null;
  if (r.refused === "waiting") {
    say(WAITING, 0, false, false);
    return;
  }
  // No change listed as applied or put back, but the file is not as it was: a preview put back but for what the designer
  // changed since (a section side they resized), or a batch or a preview that left what a layer they deleted had grown
  // (a section its frame grew, "Allow edits" turned off before it could go back): said to them too (keptLine).
  const kept = r.ok ? undefined : keptLine.get(r);
  if (kept) text = kept.text + (some ? " " + kept.lead + " had already " + landedText(some) + "; that stays." : "");
  else if (r.refused === "edits-off") text = n
    ? "Design Twin applied " + edits + ", then stopped — 'Allow edits' was turned off." + (some ? " It had already " + landedText(some) + "." : "")
    : "Design Twin refused an edit request — 'Allow edits' is off." + (some ? " No layer changed, but it had already " + landedText(some) + "." : "");
  // Rejected after a preview that loaded an image (or imported an item) and was put back: that stays, and is said.
  else if (r.refused === "rejected") text = some
    ? "Design Twin did not apply the edit request — it was rejected. No layer changed, but its preview had already " + landedText(some) + "."
    : "Design Twin did not apply the edit request — it was rejected. Nothing changed.";
  else if (r.refused === "unreviewed") text = "Design Twin did not apply an edit request: " + (r.error || "nobody reviewed it.");
  else if (r.ok && n) text = "Design Twin applied " + edits + " to this file.";
  else if (!r.ok && n) text = "Design Twin applied " + edits + " that could not be put back after one failed: " + (r.error || "unknown error");
  // Put back after an op failed: an image loaded (or an item imported) before it stays, and is said.
  else if (!r.ok && r.restored && r.restored.length) text = "Design Twin undid " + r.restored.length + " earlier change" + (r.restored.length === 1 ? "" : "s") + " after an edit failed"
    + (some ? ", but it had already " + landedText(some) + ": " + refusalReason(r.error) : ": " + (r.error || "unknown error"));
  // Refused before anything changed (#206): a check before the first op (an image hash the file does not have, a name
  // that resolves to nothing, a bad op, Dev Mode, a file that changed while the batch waited for review), or an op
  // that failed and put itself back before anything else had landed. No layer changed then, but a library item imported
  // or an image loaded before the refusal stays, and is said.
  else if (!r.ok) text = some
    ? "Design Twin refused an edit request — no layer changed, but it had already " + landedText(some) + ": " + refusalReason(r.error)
    : REFUSED + refusalReason(r.error);
  if (text === null) return;
  say(text, n, r.ok);
}

const REFUSED = "Design Twin refused an edit request — nothing changed: ";
const WAITING = "Design Twin refused another edit request while one waits for your review — nothing changed.";

/** A write refused before it reached the batch (bridge.ts: the wire guard), said like any other refusal. */
export function announceRefused(error: string): void {
  say(REFUSED + refusalReason(error), 0, false);
}

/** A write refused before any run because a card already waits (bridge.ts): Figma's toast only. No run began, so the
 *  window's line is still the card's "review it below", which stays; the card itself is left as it is. */
export function announceWaiting(): void {
  toast(WAITING, true);
}

/** The toast and the status line for `text` (red unless `ok`); `toasts: false` for the status line only. */
function say(text: string, applied: number, ok: boolean, toasts = true): void {
  if (toasts) toast(text, !ok);
  const m: WritesMsg = { type: "writes", applied, ok, text };
  figma.ui.postMessage(m);
}

/** A write that threw (runBatch): `landed` when it had changed the file before it did. */
function announceThrown(e: unknown, landed: boolean): void {
  say(landed
    ? "Design Twin could not finish an edit request: " + errMsg(e) + " — some of it may be in the file."
    : "Design Twin could not run an edit request — nothing changed: " + errMsg(e), 0, false);
}


// The plan of what the batch's create ops make (batch-plan.ts) lives exactly as long as the batch.
// So do the images it made (images.ts).
async function gatedWrites(list: WriteOp[], images: ImageTable | undefined, mode: Mode, out: RunOut, expect: Expect, approved?: () => void): Promise<WriteResult | { card: Card } | { stale: StaleCard }> {
  const loose = new Set<string>();
  for (let round = 0; ; round++) {
    let r: Awaited<ReturnType<typeof batchWrites>>;
    try { r = await batchWrites(list, images, mode, out, round ? { ...expect, loose, last: round >= MAX_ROUNDS } : expect, approved); } finally { setBatchPlan(null); setBatchImages(null); guardWith(null); guardLocks(null); watchSides(null); }
    if (!("own" in r)) return r;
    // Read other than expected partway, and with the batch put back the file is just what the card shows: nobody edited it,
    // Figma moved it as the batch ran (a layout, an instance, a constraint). Run again from there, those very fields no
    // longer checked partway; every other one still is, so an edit is still seen.
    const known = loose.size;
    for (const f of r.own) loose.add(f);
    if (loose.size === known) round = MAX_ROUNDS; // nothing new to leave out: the next run is the last
    // Each property call of that run ended an undo step, and so did each its put-back made.
    out.undoBefore = (out.undoBefore || 0) + r.steps;
    out.prior = landedOf(out);
    out.landed = { imported: 0, images: 0 };
    out.changes = [];
    out.around = new Around();
  }
}
/** The runs a batch gets before it fails as it is. Each leaves out what moved in the one before; what an await moves in
 *  turn can take a few. */
const MAX_ROUNDS = 50;

/** Figma says a change about half a second after it: events this soon after a card went up can be of what the plugin did
 *  just before (an earlier write, a batch put back). Edits made that soon are still seen by what they changed. */
const FEED_LAG_MS = 1000;
/** A card made anew: what it shows now, what that was read from, and the names of what had changed. */
interface StaleCard { view: CardView; values: FileValues; locks: ReadonlySet<string>; changed: string[]; /** those of `changed` nothing was seen to change on: the file changed more than the feed keeps, so they may have (#321) */ unsure?: string[]; notes?: readonly Note[] }

async function batchWrites(list: WriteOp[], images: ImageTable | undefined, mode: Mode, out: RunOut, expect: Expect, approved?: () => void): Promise<WriteResult | { card: Card } | { stale: StaleCard } | { own: readonly string[]; steps: number }> {
  const applied: AppliedWrite[] = [];
  // One card at a time (review.ts): while a write waits for the designer, a new one is refused at once, naming it.
  const waiting = mode === "submit" && list.length ? waitingTicket() : null;
  if (waiting !== null) return { ok: false, applied, refused: "waiting", error: waitingMessage(waiting) };
  // The designer's consent (edits.ts): with "Allow edits" off the whole batch is refused before any op is
  // checked or run, with the refusal named so figma_write can tell the agent to ask the person at the window.
  // First, so it is the answer whatever else is wrong. Here, not in bridge.ts, so every caller of applyWrites —
  // the __designExport test surface included — meets the same gate.
  if (list.length && !(await editsAllowed())) {
    return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
  }
  // Dev Mode (manifest editorType "dev") is read-only: every op below would throw its own opaque
  // Plugin-API error, the first one partway into the batch. Refuse the whole batch up front, with the
  // fix, in the same shape a mid-batch failure reports.
  if (list.length && figma.editorType === "dev") {
    const first = list[0];
    return {
      ok: false,
      applied,
      failedAt: 0,
      ...ifDefined("failedOp", first && first.op),
      error: "the file is open in Dev Mode, which is read-only for plugins — switch to Design mode (Shift+D) and re-run the plugin to write. Reads and exports work in Dev Mode.",
    };
  }
  // Every op is checked against its WRITE_OPS row (commands.ts writeOpError, the row figma_write's dry run reads)
  // BEFORE the first one runs: a batch the preview calls invalid is refused whole, never half-applied up to its bad
  // op. Over the bridge, handleBridge has already refused such a batch with the same check (parseCommandRequest);
  // this is that check for the callers that reach applyWrites directly (the __designExport surface, the harness).
  for (const [i, op] of list.entries()) {
    const bad = writeOpError(op, i);
    if (bad !== null) return { ok: false, applied, failedAt: i, ...ifDefined("failedOp", op && op.op), error: bad };
  }
  const badSwaps = swapBatchError(list);
  if (badSwaps !== null) return { ok: false, applied, error: badSwaps };
  const badTable = imageTableError(images);
  if (badTable !== null) return { ok: false, applied, error: badTable + ". Nothing was changed." };
  // The images first (images.ts): each `hash` checked against the file, each image from disk checked for its bytes. None
  // is made yet: that waits until the batch runs (after its review, below), so a batch refused first loads no image.
  const imgs = await checkImages(list, images);
  // Every name an op carries is resolved against the file before the first op runs (spec decisions 14, 15): a
  // collection, mode, page, component, variable or style that matches nothing or several things, a missing node, a node
  // that cannot take a field, a font that does not load, a layer that may not be moved or deleted — the batch is refused
  // whole, every problem listed in op order.
  const resolveBatch = async () => {
    // The create tables first (they run first): what they make is the plan the other ops' names resolve against.
    setBatchPlan(null);
    const creates = await resolveCreateOps(list);
    setBatchPlan(creates.plan);
    const modes = await resolveModeOps(list);
    const protos = await resolvePrototypeOps(list);
    const notes = await resolveNoteOps(list);
    // A `bind: true` spec is bound to the file's variables and text styles (and what the create tables make) first: the
    // bound spec is what resolves, builds and, for a keyed re-send, is compared with the last one (bind.ts).
    const trees = await resolveTreeOps(list, await bindTreeOps(list, creates));
    // A createTree whose key names a result the file holds becomes an update of it (keyed.ts).
    const keyed = await resolveKeyed(list, trees.targets);
    const patches = await resolvePatchOps(list);
    // A rule's matches (rules.ts): at a first send its token is checked; once approved, its matches must be the card's.
    const rules = await resolveRuleOps(list, mode === "submit" ? { kind: "submit" } : { kind: "approved", expect: expect.rules });
    const structure = await resolveStructureOps(list, (i) => changesBefore(list, i));
    // A variable or style edit, and a patch's library check (a library's component cannot be changed here).
    const sources = await resolveSourceOps(list);
    // A swap (a batch of its own): the layer, the component and what the instance carries over (swaps.ts).
    const swaps = await resolveSwapOps(list);
    // A new layer into a locked parent or section (locks.ts); an update in place lands nowhere.
    const locked = await intoLockedProblems(list, (i) => { const t = trees.targets.get(i); return t && !t.update && !keyed.problems.some((p) => p.index === i) ? t.dest : null; });
    const problems = [...swaps.problems, ...locked, ...imgs.problems, ...creates.problems, ...modes.problems, ...protos.problems, ...notes.problems, ...trees.problems, ...keyed.problems, ...patches.problems, ...rules.problems, ...structure.problems, ...sources.problems, ...deleteConflicts(list, structure.deletes, structure.moves, protos.targets), ...nestedDeletes(list, structure.deletes, structure.moves),
      ...removalConflicts(list, trees.targets, structure.moves, protos.targets), ...moveConflicts(list, protos.targets, structure.moves), ...keyedDeleteConflicts(trees.targets, structure.deletes, structure.moves), ...sectionDeleteConflicts(trees.targets, structure.deletes, structure.moves),
      ...ruleConflicts(rules.targets, trees.targets, structure.deletes, structure.moves)].sort((a, b) => a.index - b.index);
    return { creates, modes, protos, notes, trees, patches, rules, structure, sources, swaps, problems };
  };
  const { creates, modes, protos, notes, trees, patches, rules, structure, sources, swaps, problems } = await resolveBatch();
  const firstProblem = problems[0];
  if (firstProblem) {
    // Approved (or previewed) after a wait: the designer may have changed the file while the card was up, so the batch
    // was resolved again just now, against the file as it is; one the file no longer accepts is refused whole.
    const changedNote = mode === "submit" ? "" : "the file changed while the write waited for review: ";
    return { ok: false, applied, failedAt: firstProblem.index, failedOp: firstProblem.op, error: changedNote + batchRefusal(problems, { landed: landedOf(out) }) };
  }
  // The layers the swaps replace go as deletes do (a swap batch holds no other op): checked again and removed last, counted
  // for the review (one the session did not create makes the batch wait), pictured on the card as what goes.
  for (const [i, d] of swapRemovals(swaps.targets)) structure.deletes.set(i, d);
  // …within the batch's limit on removing the designer's layers, checked now: before the review, not after it.
  const firstSwap = [...swaps.targets.keys()][0];
  if (firstSwap !== undefined) {
    try { checkDeleteLimit(structure.deletes.values()); } catch (e) { return { ok: false, applied, failedAt: firstSwap, failedOp: "replaceWithInstance", error: batchRefusal([{ index: firstSwap, op: "replaceWithInstance", message: errMsg(e) }], { landed: landedOf(out) }) }; }
  }
  // A bulk change by rule always waits for the designer (`bulkByRule`); on approval its matches were counted again just
  // now (resolveRuleOps with the card's tokens), and a batch whose matches drifted from the card's was refused above.
  // The designer's review (review.ts, spec decision 18): decided here, once the whole batch resolved (a batch that would
  // be refused never puts a card up) and before anything touches the file (the images and library imports below included).
  const targets = { trees: trees.targets, patches: patches.targets, rules: rules.targets, modes: modes.targets, protos: protos.targets, notes: notes.targets, moves: structure.moves, deletes: structure.deletes, variables: sources.variables, styles: sources.styles, creates, swaps: swaps.targets };
  const bulkByRule = rules.targets.size > 0;
  /** The batch as a card shows it, read from the file as it is now, and whether it waits. */
  const readCard = async (): Promise<{ view: CardView; wait: boolean; locks: ReadonlySet<string> }> => {
    const reads = await readBatch(list, targets);
    out.layers = reads.layers;
    const noted = (is: boolean): number => notesApart([...notes.targets].filter(([i]) => { const o = reads.ops[i]; return (!!o && o.read.noted === true) === is; }).map(([, t]) => ({ layer: t.node.id, text: t.text })));
    const decision = reviewDecision({ checkbox: await reviewWrites(), sourceEdits: reads.sourceEdits, bulkByRule, annotations: noted(false), repeated: noted(true), lockedLayers: reads.locked.length, existingDeletes: existingDeleteCount(structure.deletes.values(), structure.moves), layers: reads.layers, sinceApproval: layersSinceApproval() });
    const lines = cardLines(list, reads.ops.map((o) => o.read));
    const shows: CardView["shows"] = lines.map((l) => {
      const ids: string[] = [];
      let total = 0;
      let spot: { pageId: string; x: number; y: number } | undefined;
      for (const i of l.ops) {
        const o = reads.ops[i];
        if (!o) continue;
        total += o.ids.length;
        for (const id of o.ids) if (ids.length < SHOW_CAP && ids.indexOf(id) < 0) ids.push(id);
        if (!spot && o.spot) spot = o.spot;
      }
      return { ids, total: Math.max(total, ids.length), ...(spot ? { spot } : {}) };
    });
    // One line for the batch's locked layers, first; its Show me is those layers.
    const locks = reads.locked.map((l) => l.id);
    if (locks.length) {
      lines.unshift({ head: lockedLine(lockedLayers(reads.locked)), rows: [], ops: [] });
      shows.unshift({ ids: locks.slice(0, SHOW_CAP), total: locks.length, again: true });
    }
    const keyedResend = [...trees.targets.values()].some((t) => !!t.update);
    return {
      wait: decision.wait,
      locks: new Set(locks),
      view: {
        lines, shows, details: reviewLines(list), why: decision.wait ? decision.reason : "",
        previewable: previewOffered({ sourceEdits: reads.sourceEdits, bulkByRule, layers: reads.layers, deletes: structure.deletes.size > 0, keyedResend, annotates: notes.targets.size > 0 }),
        // What cannot be previewed is pictured as what goes (decision 26): each delete's layer, a keyed re-send's removals.
        // Every existing layer the batch changes, and where its moves land (the before picture's screens, uncapped).
        pictureIds: [...reads.ops.flatMap((o) => o.ids), ...[...structure.moves.values()].map((m) => m.parent.id)],
        moved: [...structure.moves.values()].map((m) => m.node.id),
        pictureOwn: [...structure.moves.values()].filter((m) => m.parent.type === "PAGE" || m.parent.type === "SECTION").map((m) => m.node.id),
        goes: { deleted: [...structure.deletes.values()].map((d) => d.node.id), removed: [...trees.targets.values()].flatMap((t) => (t.update ? removalsOf(t.update).map((n) => n.id) : [])) },
      },
    };
  };
  /** The card made anew when the file no longer holds what it was made from (`skip`: ops this run has already applied). */
  const staleCard = async (skip?: (op: number) => boolean, waited = false): Promise<StaleCard | null> => {
    if (!expect.values) return null;
    const values = await fileValues(list, targets);
    let changed = changedSince(expect.values, values, skip);
    // While the card waited the plugin changed nothing, so an event for a layer about to go is someone's edit, whatever the
    // field. (`waited`: before this run's first change, whose own events come later.)
    const feed = waited && !expect.loose ? expect.feed : undefined;
    // More changes than the feed keeps (a very busy file): it cannot say whether the layer was among them, so the card
    // asks again all the same, and says that this is why.
    const overran = !!feed && feedOverran(feed.seq);
    const unsure: string[] = [];
    if (feed) for (const e of expect.values.values()) if (e.had && touchedSince(feed.seq, feed.at + FEED_LAG_MS, e.had) && (changed || []).indexOf(e.who) < 0) { changed = (changed || []).concat(e.who); if (overran) unsure.push(e.who); }
    // As the card shows it: each op checks its own layers once more, right before it changes them (card-guard.ts).
    if (!changed && !skip) guardWith(values.values(), expect.loose);
    if (!changed) return null;
    // A swap's plan (what is kept, what is lost) was read as this run resolved: read again, so the new card says what
    // changed since, during the run too.
    if (swaps.targets.size) for (const [i, now] of (await resolveSwapOps(list)).targets) { const t = swaps.targets.get(i); if (t) t.plan = now.plan; }
    const { view, locks } = await readCard();
    return { changed, values, view, locks, ...(unsure.length ? { unsure } : {}) };
  };
  if (mode === "submit" && list.length) {
    // Started before the card's own reads, which can take a while: a change during them is then seen at Apply, never
    // missed.
    const [values, { view, wait, locks }] = await Promise.all([fileValues(list, targets), readCard()]);
    if (wait) {
      // Unticked while the batch resolved: refused now, with no card (main.ts ends only a card that is already up).
      if (!editsAllowedNow()) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
      // What the card shows of each rule's matches, and what the file held: an approval or a preview runs against exactly
      // these, or shows the card anew.
      const shown = new Map<number, ShownRule>();
      for (const [i, t] of rules.targets) shown.set(i, { token: t.match.token, ...(t.selection ? { selection: t.selection } : {}) });
      // The pages those layers are on, watched from here if nobody has opened them.
      for (const v of values.values()) if (v.had && v.on) { const page = pageHolding(v.on as BaseNode); if (page) watchToo(page); }
      let from: Expect = { rules: shown, values, locks, feed: { seq: feedNow(), at: Date.now() } };
      const anew = (r: { stale: StaleCard; landed: Landed }): Stale => { from = { rules: shown, values: r.stale.values, locks: r.stale.locks, feed: { seq: feedNow(), at: Date.now() } }; return { stale: r.stale.view, changed: r.stale.changed, ...(r.stale.unsure ? { unsure: r.stale.unsure } : {}), notes: r.stale.notes || [], landed: r.landed }; };
      const card = openCard({
        ops: list, ...view,
        // Each a run of its own on the plugin's run chain, after whatever runs now: the batch is resolved again then.
        apply: (prior, approved) => queueWork(async () => {
          const r = await runBatch(list, images, "approved", from, prior, undefined, approved);
          return "stale" in r ? anew(r) : "card" in r || "skipped" in r ? notApplied() : r.result;
        }),
        preview: (prior, hooks) => queueWork(async () => {
          // The before picture is drawn here, in the preview's own run, before anything of it lands (review.ts); the
          // card ending meanwhile (an answer, a withdrawal) runs nothing — checked again once the batch has resolved,
          // right before its first change to the file.
          if (hooks && !(await hooks.first())) return null;
          const r = await runBatch(list, images, "preview", from, prior, hooks ? hooks.go : undefined);
          if ("stale" in r) return anew(r);
          if ("skipped" in r) return { result: notApplied(), putBack: async (): Promise<PutBack> => ({ failed: null, gone: [], restored: 0 }), landed: r.skipped, skipped: true as const };
          if ("card" in r) return { result: notApplied(), putBack: async (): Promise<PutBack> => ({ failed: null, gone: [], restored: 0 }) };
          const changes = r.changes;
          // What it made (the after picture's new screens): every node a change of it made.
          const made: string[] = [];
          for (const c of changes) if (c.owns) for (const n of c.owns) made.push(n.id);
          return { result: r.result, putBack: () => queueWork(() => putBack(changes, r.around)), landed: r.landed, made, keep: () => queueWork(async () => { keepPreview(r.result, changes); }), aside: () => asideOf(changes).map((x) => " " + x + ".").join("") };
        }),
        announce,
      });
      return { card };
    }
  }
  // The designer approved (or asked to preview) what the card shows: is it still what the file has?
  const stale = await staleCard(undefined, true);
  if (stale) return { stale };
  // A preview the card no longer wants (an answer or a withdrawal queued while it resolved): nothing of it runs.
  if (cardStopped()) return { ok: false, applied, error: "not previewed: the review ended first" };
  if (approved) approved();
  // The locked layers the designer was told of (none, when the batch did not wait); one more stops it (locks.ts).
  guardLocks(expect.locks);
  // The images from disk are made only now (images.ts makeImages): the whole batch resolved, and a batch that waits for
  // the designer was approved (resolved again then, against the file as it is) or is being previewed — so a batch
  // refused, rejected or withdrawn before it runs loads none. Making one hands its bytes to Figma (no node), so "Allow
  // edits" is asked before each; unticked partway, nothing more is made. One Figma cannot open refuses the batch, and
  // the images after it are not made. Ones made before either stay (nothing removes an image), and the refusal says so
  // (runBatch: landedResult, announce). A preview needs its images to show them: it makes them, and a put-back leaves
  // them loaded, with no layer of the batch using them (review.ts says so if the card then ends unapplied).
  // (What the designer changed by hand on a result a re-send updates is read first, while nothing of the batch is in the file: keyed.ts.)
  for (const t of trees.targets.values()) if (t.update) t.update.hands = await t.update.readHands();
  let madeImages: MadeImage[] = [];
  if (imgs.pending.length) {
    const m = await makeImages(imgs.pending, previewAllowed);
    out.landed.images += m.loaded;
    if (m.revoked) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
    setBatchImages(m.made);
    madeImages = m.images;
    const firstBad = m.problems[0];
    if (firstBad) return { ok: false, applied, failedAt: firstBad.index, failedOp: firstBad.op, error: batchRefusal(m.problems, { landed: landedOf(out) }) };
  }
  const changes: Change[] = out.changes;
  // A lone variable or style edit that lands is never put back: what follows it is not looked for (a walk of every page).
  const mayGoBack = mode === "preview" || list.length > 1;
  // Who follows the variables and styles the batch edits: one walk of the file, for all of them.
  let edited: ReturnType<typeof updatedSources> = [];
  out.around.sources = () => [...edited, ...[...sources.variables.values()].map((t) => ({ variable: t.variable })), ...[...sources.styles.values()].map((t) => ({ style: t.style }))];
  countPropertySteps(changes);
  // In op order: each op's applied row, filled as it lands (the deletes last).
  const rows: Array<AppliedWrite | undefined> = list.map(() => undefined);
  // The swaps whose layer is removed already: their instance stays (it is not put back), and the reply lists it.
  const swapped = new Set<number>();
  const fail = async (i: number, op: WriteOp, e: unknown): Promise<WriteResult | { stale: StaleCard } | { own: readonly string[]; steps: number }> => {
    guardWith(null);
    const revoked = e instanceof EditsRevoked;
    // Undo the changes this batch made (newest first). Not when the designer has turned edits off — whether that is
    // what stopped the batch or the op failed for its own reason after the box was unticked (a font load that rejects
    // late): after that the plugin changes nothing, not even to undo its own work, and the reply says what stayed.
    const off = revoked || !editsAllowedNow();
    // A change whose layer the designer deleted while the batch ran went with it: neither put back nor applied.
    const { restored, failed, gone, stays, whole } = off ? { restored: [], failed: [], whole: false, ...staying(changes) } : await restoreChanges(changes, editsAllowedNow, out.around);
    // The designer changed what the card showed while the batch ran: all of it is back, and the card is shown anew.
    // (`failed` is then what the put-back left as the designer has it since, or not quite as it was: said on the card.)
    if (e instanceof ShownChanged && whole && !stays.length) {
      const again = await staleCard();
      guardWith(null);
      if (again) return { stale: { ...again, notes: failed } };
      if (!failed.length && !gone.length && e.fields.length && !e.fields.some((f) => f.endsWith("\n" + UNREADABLE)) && !expect.last) return { own: e.fields, steps: propertyCalls() + changes.filter((c) => c.kind === "added property" || c.kind === "edited property").length };
    }
    const kept = !revoked && off && stays.length
      ? "; 'Allow edits' was turned off before the batch could put back its " + countChanges(stays) + ", so they stay applied"
      : "";
    const r: WriteResult = {
      ok: false,
      // What stays: every change not put back (a patch stopped partway included), and the deletes already run.
      applied: [...stays.map((c) => c.applied), ...rows.filter((a, j): a is AppliedWrite => a !== undefined && (a.deleted === true || swapped.has(j)))],
      failedAt: i,
      failedOp: op && op.op,
      error: errMsg(e) + [...textsOf(failed), ...gone.map(goneSentence), ...asideOf(changes)].map((s) => "; " + s).join("") + kept,
      ...(revoked ? { refused: "edits-off" as const } : {}),
      ...(restored.length ? { restored: restoredRows(restored.slice().reverse()) } : {}),
    };
    // Nothing listed as applied or put back, but a layer the designer deleted left what it grew (a section, still that
    // size): the designer is told so, never "nothing changed" (announce).
    const left = gone.filter(leftSomething).map(goneSentence);
    if (failed.length || stays.length || left.length || kept) notWhole.add(r);
    if (left.length && !r.applied.length && !restored.length) {
      keptLine.set(r, {
        text: (revoked ? "Design Twin stopped — 'Allow edits' was turned off" : "Design Twin could not apply an edit request (" + errMsg(e) + ")") + ", and not all of it could be put back: " + left.join("; ") + ".",
        lead: "It",
      });
    }
    return r;
  };
  // A problem the imports reveal once the create tables have run: those are put back, and the batch is refused whole. One
  // that could not be put back stays (listed in `applied`), and the refusal says so — never that nothing was changed.
  const refuseLate = async (late: OpProblem[]): Promise<WriteResult> => {
    const firstLate = late[0];
    const { restored, failed, stays } = await restoreChanges(changes, editsAllowedNow, out.around);
    const r: WriteResult = {
      ok: false, applied: stays.map((c) => c.applied),
      ...(firstLate ? { failedAt: firstLate.index, failedOp: firstLate.op } : {}),
      error: batchRefusal(late, { landed: landedOf(out), failed: textsOf(failed) }),
      ...(restored.length ? { restored: restored.map((c) => c.applied).reverse() } : {}),
    };
    if (failed.length || stays.length) notWhole.add(r);
    return r;
  };
  // A preview its card stopped wanting between its create tables and an import: what the tables made is put back, as a
  // failed batch's is ("Allow edits" is still on: this is no edits-off refusal).
  const stoppedByCard = async (): Promise<WriteResult> => {
    const { restored, failed, stays } = await restoreChanges(changes, editsAllowedNow, out.around);
    const r: WriteResult = {
      ok: false, applied: stays.map((c) => c.applied),
      error: "the review ended before this preview landed" + textsOf(failed).map((f) => "; " + f).join(""),
      ...(restored.length ? { restored: restored.map((c) => c.applied).reverse() } : {}),
    };
    if (failed.length || stays.length) notWhole.add(r);
    return r;
  };
  // Unticked once the create tables ran: nothing more changes, not even to put them back, and the reply says what stays.
  const revokedAfterCreates = (): WriteResult => ({
    ok: false, applied: changes.map((c) => c.applied), refused: "edits-off",
    error: "'Allow edits' was turned off in the Design Twin plugin once this batch's create tables had run: they stay applied (listed in `applied`), and nothing else ran. Tick 'Allow edits' in the plugin window, then retry the rest.",
  });
  // The create tables run first (creates.ts), before the other ops' imports: a name they make is what those resolve to.
  // The library variables the tables themselves name are imported just before them.
  if (creates.targets.size) {
    if (!editsAllowedNow()) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
    if (creates.importCount) {
      const { problems: late, revoked, imported } = await creates.imports(previewAllowed);
      out.landed.imported += imported || 0;
      if (revoked) return { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
      const firstLate = late[0];
      if (firstLate) return { ok: false, applied, failedAt: firstLate.index, failedOp: firstLate.op, error: batchRefusal(late, { landed: landedOf(out) }) };
    }
    try {
      edited = mayGoBack ? [...creates.targets.values()].flatMap((t) => updatedSources(t, creates.refs)) : [];
      await out.around.before({ sources: edited });
      try { for (const [i, row] of await applyCreates(creates, consent, changes)) rows[i] = row; } finally { out.around.done(); }
    } catch (e) {
      const at = e instanceof CreateFailed ? e.index : list.findIndex(isCreateOp);
      const op = list[at];
      if (op) return fail(at, op, e instanceof CreateFailed ? e.reason : e);
      throw e;
    }
  }
  // A library item a spec or patch names by key (or a library variable it names) is imported only now: the whole batch
  // resolved, and "Allow edits" is still on (the window may have changed it at any await above). An import cannot be
  // put back, but it only makes the item available in the file; a problem it reveals still refuses the whole batch.
  // (A name a create table made resolves here too, as an import: tree-refs.ts.)
  for (const step of [trees, patches, rules, sources]) {
    if (!step.importCount) continue;
    if (cardStopped()) return stoppedByCard();
    if (!editsAllowedNow()) return changes.length ? revokedAfterCreates() : { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
    const { problems: late, revoked, imported } = await step.imports(previewAllowed);
    out.landed.imported += imported || 0;
    // Unticked between imports: the ones before stay (an import cannot be put back, and it only makes the item
    // available), nothing else runs.
    if (revoked && cardStopped() && editsAllowedNow()) return stoppedByCard();
    if (revoked) return changes.length ? revokedAfterCreates() : { ok: false, applied, refused: "edits-off", error: EDITS_OFF_MESSAGE };
    if (late.length) return refuseLate(late);
  }
  // Images and imports can take seconds: compared once more, right before the first layer changes. The create tables have
  // run by then: what they set is the batch's own, and is put back before the card is shown anew.
  if (imgs.pending.length || creates.importCount || [trees, patches, rules, sources].some((x) => x.importCount > 0)) {
    const late = await staleCard((i) => creates.targets.has(i));
    if (late) {
      const { restored, failed, stays, whole } = await restoreChanges(changes, editsAllowedNow, out.around);
      if (whole && !stays.length) return { stale: { ...late, notes: failed } };
      const r: WriteResult = { ok: false, applied: stays.map((c) => c.applied), error: "the file changed while the write was starting (" + late.changed.join(", ") + "), so it did not run" + textsOf(failed).map((f) => "; " + f).join(""), ...(restored.length ? { restored: restored.map((c) => c.applied).reverse() } : {}) };
      notWhole.add(r);
      return r;
    }
  }
  const warnings = [...trees.targets].reduce<string[]>((all, [i, t]) => all.concat(t.summary.warnings.map((w) => "ops[" + i + "]." + w)), []);
  // A patch's runs over a text style: the font fields the style sets are accepted and not set (patch-spec.ts).
  for (const [i, op] of list.entries()) if ((op.op === "patch" || op.op === "patchWhere") && isPatchSet(op.set)) for (const w of checkPatch(op.set).summary.warnings) warnings.push("ops[" + i + "]." + w);
  takeRunWarnings(); // none left from an earlier batch that failed
  const resolvedOf = (i: number): Resolved => ({
    mode: modes.targets.get(i), proto: protos.targets.get(i), tree: trees.targets.get(i), patch: patches.targets.get(i), move: structure.moves.get(i),
    variable: sources.variables.get(i), style: sources.styles.get(i), rule: rules.targets.get(i), swap: swaps.targets.get(i), note: notes.targets.get(i),
  });
  const running = [...list.entries()].filter(([, op]) => op.op !== "delete" && !isCreateOp(op));
  if (running.length > 1) {
    const all: Reach[] = [];
    // One that cannot be read says so when its op runs.
    try { for (const [i, op] of running) all.push(await reachOf(op, resolvedOf(i), mayGoBack)); await out.around.first(all); } catch { /* read op by op */ }
  }
  for (const [i, op] of running) {
    try {
      const resolved = resolvedOf(i);
      await out.around.before(await reachOf(op, resolved, mayGoBack));
      startOp(i);
      try { rows[i] = await applyWrite(op, resolved, changes); } finally { out.around.done(); }
    } catch (e) {
      return fail(i, op, e);
    }
    // A bound spec's reply counts what was bound, instanced and left raw (`unbound` is then part of it).
    const bound = trees.targets.get(i);
    const row = rows[i];
    if (bound && bound.bind && row) { row.bind = bound.bind; delete row.unbound; }
    // What landing it said: a section it grew now runs into a neighbour.
    if (bound) for (const m of bound.landed) warnings.push(opSaid(i, m));
    for (const m of takeRunWarnings()) warnings.push(opSaid(i, m));
  }
  // A variant dropped from a set's table: its instances lose their main component (said, not refused). Counted for every
  // re-send first: those are the batch's last awaits, and the designer can change the file at any of them (node-lookup.ts).
  // So every await comes before every check below, and every check before the first delete or removal: nothing that
  // cannot be brought back runs until the whole batch has been checked against the file as it is then.
  const orphans = new Map<number, string[]>();
  for (const [i, t] of trees.targets) {
    const op = list[i];
    if (!op || !t.update) continue;
    try { orphans.set(i, await orphanWarnings(removalsOf(t.update), t.update.names)); } catch (e) { return fail(i, op, e); }
  }
  // A swap of an instance in a layer about to go is read with an await: before the checks below, which make none.
  try { await stillMains(); } catch (e) {
    const at = e instanceof ShownChanged && e.op !== undefined ? e.op : 0;
    const op = list[at];
    if (op) return fail(at, op, e);
    throw e;
  }
  // One moved inside another while the batch ran goes with it (structure.ts nestedNow): asked first, so an approved batch is
  // refused rather than shown again on a card that cannot apply.
  const instances = new Map<number, SceneNode>();
  for (const [i, t] of swaps.targets) if (t.instance) instances.set(i, t.instance);
  const nested = nestedNow(structure.deletes, instances, changes.flatMap((c) => c.owns || []));
  const nestedOp = nested ? list[nested.index] : undefined;
  if (nested && nestedOp) return fail(nested.index, nestedOp, new Error(nested.message));
  // …and so does a layer another op names, matched or updated, moved into one about to go: that op would be reported as
  // applied. The conflicts refused as the batch resolved, asked of the file as it is.
  const still = new Map([...structure.deletes].filter(([, t]) => inDocument(t.node)));
  const none: ReadonlyMap<number, MoveTarget> = new Map();
  const taken = [...deleteConflicts(list, still, none, protos.targets), ...keyedDeleteConflicts(trees.targets, still, none), ...ruleConflicts(rules.targets, new Map(), still, none)][0];
  const takenOp = taken ? list[taken.index] : undefined;
  if (taken && takenOp) return fail(taken.index, takenOp, new Error(taken.message + " (a layer was moved while the batch ran; no delete ran)"));
  // Every delete is checked before the first one runs: a deleted node cannot be brought back, so a check that fails
  // must fail while the batch can still be put back whole.
  for (const [i, t] of structure.deletes) {
    const op = list[i];
    if (!op) continue;
    try { checkDelete(t); stillGoing(i); } catch (e) { return fail(i, op, e); }
  }
  // A batch that did not wait for the designer (its deletes took only this session's layers when it resolved) must
  // still take none of theirs now: one they put into a node about to go while the batch ran is never deleted unseen.
  if (mode === "submit" && firstDeleteIndex(structure.deletes) !== undefined && existingDeleteCount(structure.deletes.values()) > 0) {
    const at = firstDeleteIndex(structure.deletes);
    const op = at === undefined ? undefined : list[at];
    if (at !== undefined && op) return fail(at, op, new Error("a layer this plugin session did not create was put inside a node the batch deletes while it ran, so the delete would need the designer's review; no delete ran — send the batch again (it will wait for their review)"));
  }
  // …nor a main component, nor a layer of one: a source edit always waits (review-reads.ts), so one that a delete takes now
  // was moved there while the batch ran. Nothing awaits from here to the last removal.
  if (mode === "submit") for (const [i, t] of structure.deletes) {
    const op = list[i];
    const main = mainRemovedWith(t.node);
    if (op && main) return fail(i, op, new Error("the delete would now change the main component '" + main.name + "' (a layer was moved while the batch ran), so it needs the designer's review; no delete ran — send the batch again (it will wait for their review)"));
  }
  // …and the deletes whole: the layers the session did not create they take, counted once the other ops have landed.
  const firstDelete = [...structure.deletes.keys()][0];
  const firstDeleteOp = firstDelete === undefined ? undefined : list[firstDelete];
  if (firstDelete !== undefined && firstDeleteOp) {
    try { checkDeleteLimit(structure.deletes.values()); } catch (e) { return fail(firstDelete, firstDeleteOp, e); }
  }
  // …and so is every node a keyed re-send removes (the result it updates still in the document, and each node it removes
  // still holding only what it held when the update was planned), before any delete runs. Nothing awaits from here to the last removal.
  for (const [i, t] of trees.targets) {
    const op = list[i];
    if (!op || !t.update) continue;
    try {
      stillInDocument(t.update.root);
      for (const n of removalsOf(t.update)) checkRemoval(t.update, n);
      const defs = t.update.component && t.update.component.defs;
      if (defs && defs.remove.length) stillUnlocked(defs.owner);
      stillGoing(i);
    } catch (e) { return fail(i, op, e); }
  }
  // …and one planned to go that the batch itself moved out, then changed, is refused if someone moved it back in: the
  // conflicts refused as the batch resolved, asked of the file as it is.
  const lost = [...removalConflicts(list, trees.targets, none, protos.targets), ...ruleConflicts(rules.targets, trees.targets, new Map(), none)][0];
  const lostOp = lost ? list[lost.index] : undefined;
  if (lost && lostOp) return fail(lost.index, lostOp, new Error(lost.message + " (a layer was moved while the batch ran; nothing was removed)"));
  // With no card nothing above holds what the designer does while the batch runs: what they set by hand on a layer about to
  // go is read once more.
  if (!guarded()) for (const [i, t] of trees.targets) {
    const op = list[i];
    if (!op || !t.update) continue;
    try { stillAsPlanned(t.update); } catch (e) { return fail(i, op, e); }
  }
  for (const [i, t] of structure.deletes) {
    const op = list[i];
    if (!op) continue;
    try {
      consent();
      const removed = applyDelete(t);
      fileChanged();
      // A swap's layer: its instance stays now (only the designer's Undo would take it back with the layer).
      const made = op.op === "replaceWithInstance" ? rows[i] : undefined;
      if (made) {
        swapped.add(i);
        const at = changes.findIndex((c) => c.applied === made);
        if (at >= 0) changes.splice(at, 1);
      } else rows[i] = removed;
    } catch (e) {
      const r = await fail(i, op, e);
      if ("stale" in r || "own" in r) return r;
      const gone = rows.filter((a, j): a is AppliedWrite => a !== undefined && (a.deleted === true || swapped.has(j))).length;
      return gone ? { ...r, error: r.error + "; " + gone + " node(s) deleted before it cannot be brought back by the plugin (the designer's Cmd-Z in Figma takes back the whole batch, the deletes included)" } : r;
    }
  }
  // The nodes a keyed re-send no longer has (or built anew) go last, with the deletes, and the property definitions a
  // component re-send dropped last of all (their references were unwired in the batch): neither can be brought back, so
  // a failure here names every one already gone, as the delete loop does.
  const gone: string[] = [];
  const goneRows: AppliedWrite[] = [];
  const lostWith = async (i: number, op: WriteOp, e: unknown): Promise<WriteResult | { stale: StaleCard } | { own: readonly string[]; steps: number }> => {
    const r = await fail(i, op, e);
    if ("stale" in r || "own" in r) return r;
    const deleted = rows.filter((a): a is AppliedWrite => a !== undefined && a.deleted === true).length;
    const lost = (deleted ? [deleted + " node(s) deleted"] : []).concat(gone);
    return lost.length ? { ...r, applied: r.applied.concat(goneRows), error: r.error + "; already gone before it, which cannot be brought back: " + lost.join(", ") } : r;
  };
  for (const [i, t] of trees.targets) {
    const op = list[i];
    if (!op || !t.update) continue;
    // The reply counts what is removed now, after every other op (a later op may have moved a node out).
    const row = rows[i];
    if (row) { const n = removalCount(t.update); if (n) row.removed = n; else delete row.removed; }
    for (const m of orphans.get(i) || []) warnings.push(opSaid(i, m));
    try {
      for (const n of removalsOf(t.update)) {
        // Out of the document already (the designer deleted or detached it, at the orphan count's awaits or before): it is
        // not this re-send's to remove, nor to claim (node-lookup.ts); never read.
        if (!inDocument(n)) continue;
        consent();
        const names = t.update.names;
        const name = (names && names.standIns.get(n)) || n.name;
        const what = (n.type === "COMPONENT" && n.parent && n.parent.type === "COMPONENT_SET" ? "variant '" : "'") + name + "' (" + n.id + ")";
        const id = n.id;
        removeVariant(n, names);
        fileChanged();
        gone.push(what);
        goneRows.push({ id, deleted: true });
      }
    } catch (e) {
      return lostWith(i, op, e);
    }
  }
  for (const [i, t] of trees.targets) {
    const op = list[i];
    const comp = t.update ? t.update.component : undefined;
    if (!op || !comp || !comp.defs.remove.length) continue;
    const row = rows[i];
    const owner = comp.defs.owner;
    try {
      const names = removeDefs(comp.defs, consent, (name) => { gone.push("the property '" + name + "' of '" + owner.name + "'"); goneRows.push({ id: owner.id, propsRemoved: [name] }); });
      if (row) { if (names.length) row.propsRemoved = names; else delete row.propsRemoved; }
    } catch (e) {
      return lostWith(i, op, e);
    }
  }
  // A preview may still be put back; anything else has landed for good.
  if (mode !== "preview") { letGo(changes); warnings.push(...asideOf(changes)); }
  const done: AppliedWrite[] = rows.filter((a): a is AppliedWrite => a !== undefined);
  const undo = propertyUndoSteps() + (out.undoBefore || 0);
  return { ok: true, applied: done, ...(warnings.length ? { warnings } : {}), ...(undo > 1 ? { undoSteps: undo, undoNote: undoNote(undo) } : {}), ...(madeImages.length ? { images: madeImages } : {}) };
}

/** A run that could not even start its batch (it cannot happen: only a first send puts a card up). */
function notApplied(): WriteResult {
  return { ok: false, applied: [], error: "the write could not run. Nothing was changed." };
}

/** A preview stays: what it held in the file only to be put back goes. Figma ended the preview's undo step when it landed, so
 *  that is a step of its own, and the reply counts it. */
function keepPreview(r: WriteResult, changes: readonly Change[]): void {
  if (!asideOf(changes).length) return;
  letGo(changes);
  commitUndo();
  const left = asideOf(changes);
  if (left.length) { r.warnings = (r.warnings || []).concat(left); return; }
  r.undoSteps = (r.undoSteps || 1) + 1;
  r.undoNote = (r.undoNote ? r.undoNote + " " : "") + "Keeping the preview took out the hidden layer that held an emptied group open, which is one Undo (Cmd-Z) more.";
}

/** Put a preview back (review.ts Put back, or a card that ended while previewing): its own Cmd-Z step, after the
 *  preview's — so the designer's undo history has two entries for a preview that was put back (a Cmd-Z after it brings
 *  the preview back; the plugin cannot remove a step). `failed` null when all of it went back, else what stays; `gone`,
 *  what went with a layer the designer deleted meanwhile (write-batch.ts goneSentence), never called put back; `restored`,
 *  how many changes were put back (none, when every layer went: the reply says nothing was). */
async function putBack(changes: readonly Change[], around: Around): Promise<PutBack> {
  commitUndo();
  const { restored, failed, stays, gone } = await restoreChanges(changes, editsAllowedNow, around);
  failed.push(...asideOf(changes).map(notQuite));
  commitUndo();
  const went = gone.map(goneSentence);
  // A change that went with its layers but left something of it (a section its frame grew, still that size: "Allow
  // edits" went off before its put-back ran) is not all put back either: the file is not as it was.
  const left = gone.filter(leftSomething).map(goneSentence);
  if (!failed.length && !left.length) return { failed: null, gone: went, restored: restored.length };
  // Every change may have gone back, or with its layers, but for what the designer has changed since (a section they
  // resized) or what a deleted layer left: then nothing is listed, and that is said to them as well (announce), not
  // only to the agent — never "nothing changed". What is not quite back though nobody edited it is never called their
  // edit, to either (write-batch.ts Note).
  const off = failed.filter((n) => !n.theirs);
  const r: WriteResult = { ok: false, applied: stays.map((c) => c.applied), error: !stays.length && !left.length && restored.length && off.length
    ? backLine("The preview of this write was put back", [...failed, ...went.map(notQuite)], "what the designer changed since was kept")
    : "The preview of this write could not all be put back: " + [...textsOf(failed), ...went].join("; ") + (stays.length ? " — what stays is listed in `applied`." : ".") };
  if (!stays.length) keptLine.set(r, { text: left.length ? "Design Twin could not put all of the preview back: " + [...left, ...textsOf(off)].join("; ") + "." + (off.length < failed.length ? " It kept what you changed since: " + textsOf(failed.filter((n) => n.theirs)).join("; ") + "." : "") : backLine("Design Twin put the preview back", failed), lead: "Its preview" });
  return { failed: r, gone: went, restored: restored.length };
}

/** What the reply says of a batch Figma split into `steps` Undos (component-build.ts countPropertySteps). */
function undoNote(steps: number): string {
  return "Figma records each component property a write declares, edits or deletes as its own undo step, so this write takes " + steps +
    " Undos (Cmd-Z) to take back fully; each Undo takes back the part of the write after the previous property call (a new component still being built when a step ended is left hidden).";
}

/** A delete that takes a node a keyed re-send of the same batch changes, builds in or reorders (its result's root
 *  included): deletes run last, so the re-send's reply would name what is about to go. Refused up front. */
function keyedDeleteConflicts(targets: ReadonlyMap<number, TreeTarget>, deletes: ReadonlyMap<number, DeleteTarget>, moves: ReadonlyMap<number, MoveTarget>): OpProblem[] {
  const out: OpProblem[] = [];
  for (const [i, t] of targets) {
    if (!t.update) continue;
    const touched = touchedBy(t.update);
    for (const [d, del] of deletes) {
      for (const id of idsDeletedWith(del.node, moves)) {
        if (!touched.has(id)) continue;
        out.push({ index: d, op: "delete", message: "it deletes '" + id + "', part of the result the keyed re-send in ops[" + i + "] updates (deletes run after every other op); drop one of the two" });
        break;
      }
    }
  }
  return out;
}

/** The first delete of a batch, by op index (undefined when it has none). */
function firstDeleteIndex(deletes: ReadonlyMap<number, DeleteTarget>): number | undefined {
  return [...deletes.keys()].sort((a, b) => a - b)[0];
}

/** A createTree placed in a section a delete of the same batch removes (it, or a section above it): deletes run last,
 *  so the new frame would land and then go with it, the reply listing it as made. Refused up front. */
function sectionDeleteConflicts(targets: ReadonlyMap<number, TreeTarget>, deletes: ReadonlyMap<number, DeleteTarget>, moves: ReadonlyMap<number, MoveTarget>): OpProblem[] {
  const out: OpProblem[] = [];
  if (!deletes.size) return out;
  const gone = new Map<string, number>();
  for (const [i, t] of deletes) for (const id of idsDeletedWith(t.node, moves)) if (!gone.has(id)) gone.set(id, i);
  for (const [i, t] of targets) {
    const sec = t.dest.section ? t.dest.section.node : null;
    const by = sec ? gone.get(sec.id) : undefined;
    if (sec && by !== undefined) out.push({ index: i, op: "createTree", message: "it lands in section '" + sec.name + "' (" + sec.id + "), which ops[" + by + "] of this batch deletes (deletes run after every other op); drop one of the two" });
  }
  return out;
}

/** An op that names a node a keyed re-send of the same batch removes (it, or anything below it), as a parent or a target:
 *  the removal runs last, so the op would act on a node about to go. Refused up front, like a delete conflict. */
function removalConflicts(list: readonly WriteOp[], targets: ReadonlyMap<number, TreeTarget>, moves: ReadonlyMap<number, MoveTarget>, protos: ReadonlyMap<number, ProtoTarget>): OpProblem[] {
  const gone = new Map<string, number>();
  for (const [i, t] of targets) {
    if (!t.update) continue;
    for (const n of removalsOf(t.update).filter(inDocument)) for (const id of idsDeletedWith(n, moves)) if (!gone.has(id)) gone.set(id, i);
  }
  const out: OpProblem[] = [];
  if (!gone.size) return out;
  for (const [index, op] of list.entries()) {
    for (const k of ["nodeId", "parentId"] as const) {
      const id = op[k];
      const by = id === undefined ? undefined : gone.get(id);
      if (by === undefined || by === index) continue;
      out.push({ index, op: op.op, message: "`" + k + "` '" + String(id) + "' is removed by the keyed re-send in ops[" + by + "] (its spec no longer has it; removals run after every other op); drop one of the two" });
      break;
    }
    // A prototype connection to a node the re-send removes would point at nothing once the batch lands.
    const t = protos.get(index);
    const lost = t ? destinationIds(t).filter((id) => gone.has(id))[0] : undefined;
    if (lost !== undefined) out.push({ index, op: op.op, message: "destination '" + lost + "' is removed by the keyed re-send in ops[" + String(gone.get(lost)) + "] (its spec no longer has it; removals run after every other op); drop one of the two" });
  }
  return out;
}

/** A prototype op whose layer, flow frame or destination a `move` of the same batch puts somewhere else (it, or a node
 *  above it): each was checked where it is now (a frame at the top of the page, a layer of the same frame, a variant of
 *  the same set), so a move could leave a link or a flow start pointing at what it may not. Refused up front: wire it in
 *  a later batch, once the move has landed. */
function moveConflicts(list: readonly WriteOp[], protos: ReadonlyMap<number, ProtoTarget>, moves: ReadonlyMap<number, MoveTarget>): OpProblem[] {
  const out: OpProblem[] = [];
  if (!moves.size || !protos.size) return out;
  const moved = new Map<string, number>();
  for (const [i, m] of moves) for (const n of [m.node, ...nodesBelow(m.node)]) if (!moved.has(n.id)) moved.set(n.id, i);
  for (const [index, t] of protos) {
    const op = list[index] ? String(list[index].op) : "setReactions";
    const own = moved.get(t.node.id);
    if (own !== undefined) { out.push({ index, op, message: "'" + t.name + "' (" + t.node.id + ") is moved by ops[" + own + "] of this batch (it, or a layer above it), so what it may link to or start is not known until it lands; do it in a later batch" }); continue; }
    const hit = destinationIds(t).filter((id) => moved.has(id))[0];
    if (hit !== undefined) out.push({ index, op, message: "destination '" + hit + "' is moved by ops[" + String(moved.get(hit)) + "] of this batch (it, or a layer above it), so where it may be linked from is not known until it lands; wire it in a later batch" });
  }
  return out;
}

/** A rule op that matches a node a delete or a keyed re-send of the same batch removes (it, or anything below it): those
 *  run last, so the patch would change a node about to go. Refused up front, like the conflicts below. */
function ruleConflicts(rules: ReadonlyMap<number, RuleTarget>, trees: ReadonlyMap<number, TreeTarget>, deletes: ReadonlyMap<number, DeleteTarget>, moves: ReadonlyMap<number, MoveTarget>): OpProblem[] {
  if (!rules.size) return [];
  const gone = new Map<string, number>();
  for (const [i, t] of deletes) for (const id of idsDeletedWith(t.node, moves)) if (!gone.has(id)) gone.set(id, i);
  for (const [i, t] of trees) { if (!t.update) continue; for (const n of removalsOf(t.update).filter(inDocument)) for (const id of idsDeletedWith(n, moves)) if (!gone.has(id)) gone.set(id, i); }
  const out: OpProblem[] = [];
  if (!gone.size) return out;
  for (const [index, r] of rules) {
    for (const id of r.ids) {
      const by = gone.get(id);
      if (by === undefined) continue;
      out.push({ index, op: "patchWhere", message: "its rule matches '" + id + "', which ops[" + by + "] of this batch removes (removals run after every other op); narrow the rule or drop one of the two" });
      break;
    }
  }
  return out;
}

/** An op that names a node a delete of the same batch removes (it, or anything below it), as a parent or a target:
 *  deletes run last, so the op would act on a node about to go. Refused up front, like any other problem. */
function deleteConflicts(list: readonly WriteOp[], deletes: ReadonlyMap<number, DeleteTarget>, moves: ReadonlyMap<number, MoveTarget>, protos: ReadonlyMap<number, ProtoTarget>): OpProblem[] {
  const gone = new Map<string, number>();
  for (const [i, t] of deletes) for (const id of idsDeletedWith(t.node, moves)) if (!gone.has(id)) gone.set(id, i);
  const out: OpProblem[] = [];
  for (const [index, op] of list.entries()) {
    for (const k of ["nodeId", "parentId"] as const) {
      const id = op[k];
      const by = id === undefined ? undefined : gone.get(id);
      if (by === undefined || by === index) continue;
      out.push({ index, op: op.op, message: "`" + k + "` '" + String(id) + "' is deleted by ops[" + by + "] of this batch (deletes run after every other op); drop one of the two" });
      break;
    }
    // A prototype connection to a node the batch deletes would point at nothing once the batch lands.
    const t = protos.get(index);
    const lost = t ? destinationIds(t).filter((id) => gone.has(id))[0] : undefined;
    if (lost !== undefined) out.push({ index, op: op.op, message: "destination '" + lost + "' is deleted by ops[" + String(gone.get(lost)) + "] of this batch (deletes run after every other op); drop one of the two" });
  }
  return out;
}

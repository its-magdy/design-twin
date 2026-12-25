// [RUN-ORDER] which commands may run alongside which — the plugin's run scheduler (state.ts scheduleRun), driven
// through main.ts's real `bridge` handler from the run traits in bridge/src/commands.ts.
import { ok } from "../assert.ts";
import { must } from "../fixtures.ts";
import { skipAwareInstance, type FakeNode, type PostedMessage } from "../fake-figma.ts";
import { isRecord } from "../../bridge/src/json-util.ts";
import { ABANDONED, cancelClick, gate, settle, type Case } from "./helpers.ts";
import { world } from "./scene.ts";

/** Lets every queued microtask and a timer turn run: long enough for a run that is NOT held to answer. */
const turn = (): Promise<void> => new Promise((r) => setTimeout(r, 20));
/** Polls `cond` until it holds or ~2 s pass. */
const until = async (cond: () => boolean): Promise<void> => { for (let i = 0; i < 100 && !cond(); i++) await turn(); };

const resultFor = (posted: PostedMessage[], id: string): PostedMessage | undefined =>
  posted.find((m) => m.type === "bridge-result" && m.id === id);

/** A listChildren bridge-result's rows (empty for anything else). */
function childRows(m: PostedMessage | undefined): Array<Record<string, unknown>> {
  const r = m?.ok === true ? m.result : undefined;
  return isRecord(r) && Array.isArray(r.children) ? r.children.filter(isRecord) : [];
}

/** An instance with one visible and one hidden layer, whose `children` omits the hidden one while the world's
 *  figma.skipInvisibleInstanceChildren is on — the flag an export's catalogue walk holds across its awaits. */
function cardInstance(skipping: () => boolean): FakeNode {
  return skipAwareInstance({
    id: "9:1", name: "Card", type: "INSTANCE", width: 100, height: 40,
    children: [
      { id: "9:2", name: "Label", type: "TEXT", width: 80, height: 20 },
      { id: "9:3", name: "Badge", type: "FRAME", width: 10, height: 10, visible: false, children: [] },
    ],
  }, skipping);
}

export const cases: Case[] = [{
  // Pre-change the plugin answered every listing at once, whatever was running; only a daemon's own queue held
  // one back, and only for that daemon's clients. The window's own export and the MCP server that holds the
  // bridge reached a listing straight into the skipInvisibleInstanceChildren window. Here the exclusive run ahead
  // is the window's (source "ui"), so no bridge-side queue could have seen it.
  name: "[RUN-ORDER] a scene read never overlaps an exclusive run, whoever started either; identity reads answer at once",
  async run() {
    const w = world();
    const { api, figma, posted } = w;
    const handler = must(figma.ui.onmessage, "figma.ui.onmessage");
    w.scene.nodes["9:1"] = cardInstance(() => figma.skipInvisibleInstanceChildren === true);

    // The exclusive run ahead: a manual export from the window that holds the flag on across an await, as the
    // component catalogue walk does.
    const hold = gate();
    const started = gate();
    const ui = settle(api.serializeRun(async () => {
      figma.skipInvisibleInstanceChildren = true;
      started.open();
      try { await hold.p; } finally { figma.skipInvisibleInstanceChildren = false; }
      return "ui";
    }, { source: "ui", label: "Export full file" }));
    await started.p;

    posted.length = 0;
    void handler({ type: "bridge", id: "q-children", cmd: "listChildren", args: { nodeId: "9:1" } });
    void handler({ type: "bridge", id: "q-sel", cmd: "getSelection", args: {} });
    void handler({ type: "bridge", id: "q-who", cmd: "whoami", args: {} });
    void handler({ type: "bridge", id: "q-ping", cmd: "ping", args: {} });
    await turn();
    // pre-change: fails — listChildren and getSelection answered at once, the listing without the hidden layer.
    ok("[RUN-ORDER] a listing and the selection read wait while an exclusive run executes",
      !resultFor(posted, "q-children") && !resultFor(posted, "q-sel"));
    ok("[RUN-ORDER] …while whoami and ping answer during it",
      resultFor(posted, "q-who")?.ok === true && resultFor(posted, "q-ping")?.ok === true);
    const queuedIds = posted.filter((m) => m.type === "progress" && m.phase === "queued").map((m) => m.requestId);
    ok(`[RUN-ORDER] …each waiting scene read is told it is queued (got ${JSON.stringify(queuedIds)})`,
      queuedIds.join(",") === "q-children,q-sel");

    hold.open();
    await ui;
    await turn();
    const rows = childRows(resultFor(posted, "q-children"));
    // pre-change: fails on the hidden row — the listing read `children` inside the window and missed "Badge".
    ok(`[RUN-ORDER] once it ends, the listing runs and sees the hidden layer (got ${JSON.stringify(rows.map((r) => r.name))})`,
      rows.map((r) => r.name).join(",") === "Label,Badge" && rows[1]?.hidden === true);
    ok("[RUN-ORDER] …and the selection read answers too", resultFor(posted, "q-sel")?.ok === true);
    // The bridge re-arms a request's budget on its own `start` (server-core): a scene read that waited says when it
    // begins, as a request-scoped progress frame (not run-begin — the window shows no run for it).
    const starts = posted.filter((m) => m.type === "progress" && m.phase === "start").map((m) => m.requestId);
    ok(`[RUN-ORDER] …each scene read that waited posts its own \`start\` when it begins (got ${JSON.stringify(starts)})`,
      starts.join(",") === "q-children,q-sel");
    // A scene read is not a run the window shows: no run-begin/run-end for it (only the window's own export's).
    ok("[RUN-ORDER] a scene read posts no run-begin or run-end",
      !posted.some((m) => (m.type === "run-begin" || m.type === "run-end") && "label" in m && m.label !== "Export full file")
      && posted.filter((m) => m.type === "run-begin").length === 0);

    // In an idle file a scene read answers at once, with nothing queued and no run chrome.
    posted.length = 0;
    await w.send({ type: "bridge", id: "q-idle", cmd: "listChildren", args: { nodeId: "9:1" } });
    ok("[RUN-ORDER] in an idle file a scene read answers at once: no queued frame, no run-begin",
      resultFor(posted, "q-idle")?.ok === true && !posted.some((m) => m.type === "progress" || m.type === "run-begin"));
  },
}, {
  name: "[RUN-ORDER] an export waits behind a scene read that arrived first, and a queued scene read the bridge cancels never runs",
  async run() {
    const w = world();
    const { api, figma, posted } = w;
    const handler = must(figma.ui.onmessage, "figma.ui.onmessage");

    // FIFO across kinds: a listing that is executing holds the export that arrives after it.
    const hold = gate();
    const reads: string[] = [];
    figma.getNodeByIdAsync = async (id: string) => {
      reads.push(id);
      if (id === "9:1") await hold.p;
      return w.scene.nodes[id] ?? null;
    };
    w.scene.nodes["9:1"] = cardInstance(() => false);
    posted.length = 0;
    void handler({ type: "bridge", id: "s-1", cmd: "listChildren", args: { nodeId: "9:1" } });
    await turn();
    const write = settle(api.serializeRun(async () => "export", { source: "bridge", label: "exportNode", requestId: "x-1" }));
    await turn();
    ok("[RUN-ORDER] an exclusive run that arrives while a scene read executes waits for it (no run-begin yet)",
      !posted.some((m) => m.type === "run-begin") && posted.some((m) => m.type === "progress" && m.phase === "queued" && m.requestId === "x-1"));
    hold.open();
    ok("[RUN-ORDER] …and runs once the read has answered", (await write).v === "export" && resultFor(posted, "s-1")?.ok === true);

    // A scene read queued behind an export, cancelled by its id before its turn: it fails ABANDONED unrun.
    const hold2 = gate();
    const started = gate();
    const exp = settle(api.serializeRun(async () => { started.open(); await hold2.p; return "x"; }, { source: "bridge", label: "exportFull", requestId: "x-2" }));
    await started.p;
    posted.length = 0;
    reads.length = 0;
    void handler({ type: "bridge", id: "s-2", cmd: "listChildren", args: { nodeId: "9:1" } });
    await turn();
    await handler({ type: "cancel", id: "s-2" });
    hold2.open();
    await exp;
    await turn();
    const r = resultFor(posted, "s-2");
    ok(`[RUN-ORDER] a queued scene read the bridge cancels answers ABANDONED and never reads the scene (reads: ${reads.join(",") || "none"})`,
      r?.ok === false && r.error === ABANDONED && reads.length === 0);
  },
}, {
  // Every command through main.ts's real `bridge` handler, so it is each command's DECLARED trait (commands.ts) that is
  // checked — not a run a case built itself. The expected sets are written out here, not read from the traits.
  name: "[RUN-ORDER] every command runs as its trait says: identity answers at once, the rest wait, only exclusive runs are bracketed",
  async run() {
    const w = world();
    const { api, figma, posted } = w;
    const handler = must(figma.ui.onmessage, "figma.ui.onmessage");
    w.scene.nodes["9:1"] = cardInstance(() => false);
    const sent: Array<[string, Record<string, unknown>]> = [
      ["ping", {}], ["whoami", {}], ["getSelection", {}], ["listPages", { depth: 1 }], ["listChildren", { nodeId: "9:1" }],
      ["listLibraries", {}], ["exportFull", { css: false }], ["exportDesignSystem", {}], ["exportLibrary", {}],
      ["exportSelection", { css: false }], ["exportNode", { nodeId: "9:1", css: false }], ["screenshot", { nodeId: "9:1" }],
      ["write", { ops: [] }],
    ];
    const hold = gate();
    const started = gate();
    const ui = settle(api.serializeRun(async () => { started.open(); await hold.p; return "ui"; }, { source: "ui", label: "Export full file" }));
    await started.p;
    posted.length = 0;
    for (const [cmd, args] of sent) void handler({ type: "bridge", id: "t-" + cmd, cmd, args });
    await turn();
    const answered = sent.map(([c]) => c).filter((c) => resultFor(posted, "t-" + c));
    ok(`[RUN-ORDER] with a run executing, exactly ping and whoami answer (got ${answered.join(",")})`, answered.join(",") === "ping,whoami");
    const queued = posted.filter((m) => m.type === "progress" && m.phase === "queued").map((m) => m.requestId);
    ok(`[RUN-ORDER] …and every other command is told it is queued, in arrival order (got ${queued.join(",")})`,
      queued.join(",") === sent.map(([c]) => c).filter((c) => c !== "ping" && c !== "whoami").map((c) => "t-" + c).join(","));
    hold.open();
    await ui;
    await until(() => sent.every(([c]) => resultFor(posted, "t-" + c)));
    const begun = posted.filter((m) => m.type === "run-begin").map((m) => m.label);
    ok(`[RUN-ORDER] once it ends every command answers, and only the exclusive ones are bracketed, one at a time in order (got ${begun.join(",")})`,
      sent.every(([c]) => resultFor(posted, "t-" + c)) &&
      begun.join(",") === "exportFull,exportDesignSystem,exportLibrary,exportSelection,exportNode,screenshot,write");
  },
}, {
  // #249: a write is not wrapped in a read's complete-read scope (collect.ts withAllInstanceChildren), and needs no
  // wrapping, because it can never run inside one. The bridge's `write` is an exclusive run (bridge.ts bridgeWrite), and
  // what a review card runs — the approved batch, a preview, its put-back — is queued work (writes.ts queueWork): all on
  // the run chain every read runs on. So a write that arrives while a read holds skipInvisibleInstanceChildren on (a
  // catalogue walk does, across its awaits) waits for that read to end, and every lookup it makes sees the flag the read
  // restored. Pinned for each of the four entries: put one off the chain and it runs inside the read's window.
  name: "[RUN-ORDER] a write never runs inside a read: the bridge's write and a card's approval, preview and put-back all wait for the read ahead",
  async run() {
    for (const via of ["bridge write", "approved card", "card preview", "card put-back"] as const) {
      const card = via !== "bridge write";
      // A preview is offered for a batch over 25 existing layers (review-policy.ts); one layer does for the rest.
      const many = via === "card preview" || via === "card put-back";
      const targets: FakeNode[] = Array.from({ length: many ? 26 : 1 }, (_, i) =>
        ({ id: "wr:" + (i + 1), type: "FRAME", name: "Panel " + (i + 1), visible: true, width: 40, height: 40, opacity: 1, children: [] }));
      const ops = targets.map((t) => ({ op: "patch", nodeId: t.id, set: { opacity: 0.5 } }));
      const landed = (): number => targets.filter((t) => t.opacity === 0.5).length;
      const w = world({ nodes: Object.fromEntries(targets.map((t) => [String(t.id), t])), ...(card ? { reviewer: "real" as const } : {}) });
      const { api, figma, posted } = w;
      const handler = must(figma.ui.onmessage, "figma.ui.onmessage");
      // What a preview's Show me and selection need of the file (as test/harness/review.ts's world has).
      figma.viewport = { scrollAndZoomIntoView: () => {} };
      figma.currentPage.type = "PAGE";
      figma.currentPage.id = "0:1";
      await w.allowEdits();
      // Every lookup a write makes records the flag it saw.
      const seen: boolean[] = [];
      const lookup = figma.getNodeByIdAsync;
      figma.getNodeByIdAsync = async (id: string) => { seen.push(figma.skipInvisibleInstanceChildren === true); return lookup(id); };
      figma.skipInvisibleInstanceChildren = false;
      const lookups = (): string => `${seen.length} lookup(s), ${seen.filter(Boolean).length} with the flag on`;
      const state = (): unknown => [...posted].reverse().find((m) => m.type === "review-state")?.state;

      // A card: the write resolves and waits for the designer (review is on by default) before any read starts; a
      // put-back needs the preview in the file first.
      let reply: Promise<unknown> | null = null;
      let cardId = "";
      if (card) {
        reply = handler({ type: "bridge", id: "wc-1", cmd: "write", args: { ops, holdMs: 60_000 } });
        await until(() => posted.some((m) => m.type === "review"));
        const shown = posted.find((m) => m.type === "review");
        cardId = String(shown?.id);
        ok(`[RUN-ORDER] ${via}: the write waits on a card${many ? " that offers a preview" : ""}, unapplied`,
          typeof shown?.id === "string" && (!many || shown.previewable === true) && landed() === 0 && !resultFor(posted, "wc-1"));
        if (via === "card put-back") {
          await handler({ type: "review-answer", id: cardId, action: "preview" });
          await until(() => state() === "previewing");
          ok(`[RUN-ORDER] ${via}: …previewed, all ${targets.length} layers changed`, state() === "previewing" && landed() === targets.length);
        }
      }
      const before = landed();

      // The read ahead: holds the flag on across an await, as the component catalogue walk does.
      const hold = gate();
      const started = gate();
      const read = settle(api.serializeRun(async () => {
        figma.skipInvisibleInstanceChildren = true;
        started.open();
        try { await hold.p; } finally { figma.skipInvisibleInstanceChildren = false; }
        return "read";
      }, { source: "bridge", label: "exportDesignSystem", requestId: "wr-read" }));
      await started.p;

      seen.length = 0;
      const from = posted.length;
      const action = via === "approved card" ? "apply" : via === "card preview" ? "preview" : "put-back";
      if (card) void handler({ type: "review-answer", id: cardId, action });
      else reply = handler({ type: "bridge", id: "wb-1", cmd: "write", args: { ops } });
      await turn();
      await turn();
      // pre-change (any entry off the chain): the write resolves and lands (or is put back) while the flag is on.
      ok(`[RUN-ORDER] ${via}: while a read holds skipInvisibleInstanceChildren on, the write has not looked anything up or changed a layer (${lookups()}, changed ${landed()} of ${targets.length}, was ${before})`,
        seen.length === 0 && landed() === before && !resultFor(posted, card ? "wc-1" : "wb-1"));
      hold.open();
      ok(`[RUN-ORDER] ${via}: …the read answers first`, (await read).v === "read");

      if (via === "card preview" || via === "card put-back") {
        const after = via === "card preview" ? "previewing" : "waiting";
        await until(() => posted.slice(from).some((m) => m.type === "review-state" && m.state === after));
        const want = via === "card preview" ? targets.length : 0;
        // A put-back changes the nodes it holds and looks nothing up: what pins it is the held check above (nothing put
        // back while the read runs); here it only has to have finished.
        const what = via === "card preview" ? "every lookup with the flag off" : "putting every layer back";
        ok(`[RUN-ORDER] ${via}: …then it runs once the read has ended, ${what} (${lookups()}, changed ${landed()} of ${targets.length}, card ${String(state())})`,
          (via === "card put-back" || seen.length > 0) && seen.every((on) => !on) && state() === after && landed() === want);
        // End the card: keep the preview, or reject what was put back.
        await handler({ type: "review-answer", id: cardId, action: via === "card preview" ? "keep" : "reject" });
      }
      await reply;
      await until(() => !!resultFor(posted, card ? "wc-1" : "wb-1"));
      const res = resultFor(posted, card ? "wc-1" : "wb-1");
      const result = isRecord(res?.result) ? res.result : {};
      if (via === "card put-back") {
        ok(`[RUN-ORDER] ${via}: …and the card, rejected, changed nothing (result ${JSON.stringify(result).slice(0, 120)})`, result.ok === false && landed() === 0);
      } else {
        ok(`[RUN-ORDER] ${via}: …then the write runs, every lookup with the flag off, and lands (${lookups()}, result ${JSON.stringify(result).slice(0, 120)})`,
          seen.length > 0 && seen.every((on) => !on) && result.ok === true && landed() === targets.length);
      }
    }
  },
}, {
  // The window's click crosses to the main thread, so it can arrive after the run it was for has ended and the next
  // one has begun (#309). Each run here is held open, so the click lands exactly there.
  name: "[RUN-ORDER] a Cancel stops the run it was clicked on, never the one that began after it",
  async run() {
    const w = world();
    const { api, figma, posted } = w;
    const handler = must(figma.ui.onmessage, "figma.ui.onmessage");
    // A real pull, after `before`: a cancel that landed there stops it at its first safe point.
    figma.currentPage.selection = [w.fx.scrollFrame];
    const pull = (before: () => Promise<unknown>) => async () => { await before(); return api.collectSelection({ css: false }); };
    const pair = async (first: "ui" | "bridge", second: "ui" | "bridge"): Promise<void> => {
      const what = `${first} run, then a queued ${second} run`;
      posted.length = 0;
      const a = gate(), b = gate();
      const bBegan = gate();
      const runA = settle(api.serializeRun(async () => { await a.p; return "A"; }, { source: first, label: "A", requestId: "late-a" }));
      const runB = settle(api.serializeRun(pull(() => { bBegan.open(); return b.p; }), { source: second, label: "B", requestId: "late-b" }));
      await until(() => posted.some((m) => m.type === "run-begin" && m.label === "A"));
      const click = cancelClick(posted); // the window shows A
      a.open();
      await bBegan.p;
      await handler(click);
      const ack = posted.find((m) => m.type === "cancel-ack");
      b.open();
      const [ra, rb] = [await runA, await runB];
      ok(`[RUN-ORDER] ${what}: a click on the first that arrives after the second began stops neither (${rb.err?.message ?? "ok"})`,
        ra.v === "A" && rb.err === null && (rb.v?.screen.nodes.length ?? 0) > 0);
      ok("[RUN-ORDER] …it is refused, naming the run that was clicked", ack?.accepted === false && ack.runId === click.runId);
    };
    await pair("bridge", "bridge");
    await pair("bridge", "ui");
    await pair("ui", "bridge");

    // the control: the same second run, cancelled while the window shows it
    for (const source of ["ui", "bridge"] as const) {
      posted.length = 0;
      const first = settle(api.serializeRun(async () => "A", { source, label: "A" }));
      const second = await settle(api.serializeRun(pull(async () => { await handler(cancelClick(posted)); }), { source, label: "B" }));
      ok(`[RUN-ORDER] a click on a ${source} run that is still executing stops it, after another run too`,
        (await first).v === "A" && second.err?.message === "export cancelled by the designer in Figma" && posted.some((m) => m.type === "cancel-ack" && m.accepted === true));
    }

    // a click that names no run stops nothing
    posted.length = 0;
    const unnamed = await settle(api.serializeRun(pull(async () => { await handler({ type: "cancel" }); }), { source: "ui", label: "C" }));
    ok("[RUN-ORDER] a cancel that names no run is refused", unnamed.err === null && posted.some((m) => m.type === "cancel-ack" && m.accepted === false));
  },
}];

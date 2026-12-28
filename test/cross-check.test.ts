// Offline tests for design-to-code/cross-check.ts — the JOIN between a screen and the design system.
//
// Every fixture here is a miniature of a defect the live run hit by hand and the tooling missed:
// a duplicated file that re-keys every collection, a catalog that covers 0% of the screen, two
// libraries whose token names collide on different values, a text style that differs by one capital
// letter, a radius of a billion, a Dark-only export of a two-mode system.
// Run with:  bun test/cross-check.test.ts
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { crossCheck, toMarkdown } from "../design-to-code/cross-check-core.ts";
import { audit } from "../design-to-code/audit.ts";
import { clampOpacityPct, composeAlpha, formatHex, compositeOver, parseCssColor } from "../design-to-code/color.ts";
import { formatHex as bridgeFormatHex } from "../bridge/src/hex-color.ts";
import { screenCoverage } from "../design-to-code/drift-lint.ts";
import { check as ok, report } from "./assert.ts";
import { runSync } from "../design-to-code/proc.ts";
import { cliRunner } from "./cli-runner.ts";
import { main as crossCheckMain } from "../design-to-code/cross-check.ts";
// the first runs are real children, the rest cross-check.ts's main in-process (test/cli-runner.ts)
const crossCheckCli = cliRunner(path.join(import.meta.dirname, "..", "design-to-code", "cross-check.ts"), crossCheckMain);
import { ifDefined } from "../bridge/src/json-util.ts";
import { catalog, codeMap, must, node, parseAs, readFixture, screenExport, tokens } from "./fixtures.ts";
import type { NodeInput } from "./fixtures.ts";
import { world } from "./harness/scene.ts";
import { isScreenExport } from "../design-to-code/export-shape.ts";
import { isComponentsCatalog, isTokensDoc } from "../design-to-code/doc-guards.ts";
import type { DocGuard } from "../bridge/src/read-json.ts";
import { isJsonObject } from "../design-to-code/types.ts";
import { findingIds } from "../design-to-code/finding-id.ts";
import { matchByNameAndSignature, nameVerdict, visibleInstances } from "../design-to-code/component-match.ts";
// cross-check --json: the report; only summary/findings/coverage/componentProposals are read here.
const isCrossCheckReport = (x: unknown): x is CrossCheckReport => isJsonObject(x) && Array.isArray(x.findings) && isJsonObject(x.summary);
import type { CrossCheckScreen } from "../design-to-code/cross-check-core.ts";
import type {
  ComponentPropValues, CoverageBucket, CrossCheckCoverage, CrossCheckFinding, CrossCheckFindingCode,
  CrossCheckReport, IrNode, TextStylesDoc,
} from "../design-to-code/types.ts";

type Findings = { findings: CrossCheckFinding[] };
const has = (res: Findings, code: CrossCheckFindingCode) => res.findings.some((f) => f.code === code);
// Every caller reads a property straight off the finding (a missing one throws, as the JS did); `sev`
// is the one read that tolerates absence.
const get = (res: Findings, code: CrossCheckFindingCode) => must(res.findings.find((f) => f.code === code), `a ${code} finding`);
const sev = (res: Findings, code: CrossCheckFindingCode) => res.findings.find((f) => f.code === code)?.severity;

// ---------------------------------------------------------------- fixtures
const instance = (id: string, setKey: string, setName: string, props?: ComponentPropValues): NodeInput => ({
  type: "INSTANCE", id, name: setName, props: props || {},
  mainComponent: { name: setName, key: setKey + "-v", setKey, setName },
});
const text = (id: string, family: string, style?: string | null, token?: string): NodeInput => ({
  type: "TEXT", id, text: "Words", font: { family, size: 14 }, ...(style ? { styles: { text: style } } : {}),
  ...(token ? { tokens: { fills: token } } : {}),
});
const screen = (label: string, children?: NodeInput[]): CrossCheckScreen => ({
  doc: screenExport([{ type: "FRAME", id: "1:1", resolvedModes: { Sem: "Dark" }, ...(children ? { children } : {}) }], { exportedAt: "2026-09-22T00:00:00Z", screen: label }),
  label,
});

const DS_TOKENS = tokens({
  collections: [
    { name: "Sem", key: "ds-sem", modes: ["Dark", "Light"], default: "Dark" },
    { name: "Spacing", key: "ds-space", modes: ["Mode 1"], default: "Mode 1" },
  ],
  variables: [
    { name: "Text/Main", collection: "Sem", key: "ds-k1", type: "COLOR", values: { Dark: "#fff", Light: "#000" } },
    { name: "Space 3", collection: "Spacing", key: "ds-k2", type: "FLOAT", values: { "Mode 1": 16 } },
    { name: "Full", collection: "Spacing", key: "ds-k3", type: "FLOAT", values: { "Mode 1": 1000000000 } },
  ],
});
const DS_COMPONENTS = catalog([
  // a plain COMPONENT, so an instance with no variant and a `Btn Text` prop agrees on signature (a
  // COMPONENT_SET would need the instance to set a variant — component-match's rule, now cross-check's too)
  { name: "Button", key: "ds-btn", type: "COMPONENT", props: { "Btn Text": { type: "TEXT" } } },
  { name: "Header", key: "ds-hdr", type: "COMPONENT_SET", props: {} },
  { name: "Header", key: "ds-hdr2", type: "COMPONENT_SET", props: {} },
]);
const DS_TEXT_STYLES: TextStylesDoc = { styles: [{ name: "Medium/14 medium", font: "Poppins", size: 14 }] };

// ---------------------------------------------------------------- a duplicated file re-keys everything
console.log("cross-check — the screen's token library vs the design system's:");
{
  // Same collection NAME, same values, different key: the signature of "(Copy)".
  const duplicated = tokens({
    collections: [{ name: "Sem", key: "screen-sem", modes: ["Dark", "Light"], default: "Dark" }],
    variables: [{ name: "Text/Main", collection: "Sem", key: "screen-k1", type: "COLOR", values: { Dark: "#fff", Light: "#000" } }],
  });
  const res = crossCheck({ screens: [screen("S", [text("2:1", "Poppins", null, "Text/Main")])], variables: duplicated, tokens: DS_TOKENS });
  // a warning to CONFIRM (the default is the screen's own values), not a blocker.
  ok("[tokens] a screen whose collections are ALL re-keyed is a warning with a confirm question (not a blocker)",
    sev(res, "foreign-token-library") === "warning" && /None of the screen's variable collections/.test(get(res, "foreign-token-library").confirm ?? ""));
  const partial = crossCheck({ screens: [screen("S", [])], variables: tokens({ collections: [...(duplicated.collections ?? []), { name: "Sem", key: "ds-sem", modes: ["Dark", "Light"], default: "Dark" }], variables: [] }), tokens: DS_TOKENS });
  const n = (partial.findings.find((f) => f.code === "foreign-token-library")?.collections ?? []).length;
  ok("a partial foreign library's confirm question counts the collections that ARE in the design system",
    /^Only 1 of \d+ of the screen's variable collections are in the design system/.test(get(partial, "foreign-token-library").confirm ?? "") && n >= 1);
  ok("the hint names the MCP twin of `dtwin list libraries`, and says the library export is CLI only",
    /figma_list_libraries/.test(get(res, "foreign-token-library").message) && /CLI only/.test(get(res, "foreign-token-library").message));
  ok("[tokens] and the message names the duplicated-file cause rather than just 'not found'",
    /DUPLICATED Figma file/.test(get(res, "foreign-token-library").message));
  ok("[tokens] it names the ONE command that can attribute a collection to a library",
    /list libraries/.test(get(res, "foreign-token-library").message));
  ok("[tokens] identical values under a different key are NOT reported as a value conflict",
    !has(res, "token-name-collision"));
}
{
  const same = tokens({
    collections: [{ name: "Sem", key: "ds-sem", modes: ["Dark", "Light"], default: "Dark" }],
    variables: [{ name: "Text/Main", collection: "Sem", key: "ds-k1", type: "COLOR", values: { Dark: "#fff", Light: "#000" } }],
  });
  const res = crossCheck({ screens: [screen("S", [])], variables: same, tokens: DS_TOKENS });
  ok("[tokens] a screen that really does use the design system's collections says so",
    has(res, "token-library-matches") && !has(res, "foreign-token-library"));
}

// ---------------------------------------------------------------- offline name reconciliation
console.log("cross-check — the foreign-library finding classifies the screen's variables by name:");
{
  const FOREIGN_COLL = [{ name: "Sem", key: "screen-sem", modes: ["Dark", "Light"], default: "Dark" }];
  const dup = tokens({
    collections: FOREIGN_COLL,
    variables: [{ name: "Text/Main", collection: "Sem", key: "screen-k1", type: "COLOR", values: { Dark: "#fff", Light: "#000" } }],
  });
  const res = crossCheck({ screens: [screen("S", [text("2:1", "Poppins", null, "Text/Main")])], variables: dup, tokens: DS_TOKENS });
  const f = get(res, "foreign-token-library");
  const offline = f.message.indexOf("Offline check"), live = f.message.indexOf("list libraries");
  ok("the message carries the offline counts BEFORE the live advice",
    offline > 0 && live > offline && /Only to find the owning file: run/.test(f.message));
  ok("counts: 1 variable, 1 agrees, 0 differ / undecidable / absent, and says mapping by NAME is safe",
    /of the 1 variables in those collections, 1 have a design-system variable of the same name resolving the same in every shared mode, 0 resolve differently \(listed as token-name-collision\), 0 cannot be compared \(no shared mode\), 0 have no same-name variable/.test(f.message) && /Mapping by NAME is safe for the 1/.test(f.message));
  ok("extras: nameMap {agree:1, differ:0, undecidable:0, absent:0}; severity and collections unchanged",
    JSON.stringify(f.nameMap) === JSON.stringify({ agree: 1, differ: 0, undecidable: 0, absent: 0 }) && f.severity === "warning" && (f.collections ?? []).length === 1);

  // a re-keyed twin with a different value: differ 1 + a token-name-collision finding, no "safe" sentence
  const diff = tokens({
    collections: FOREIGN_COLL,
    variables: [{ name: "Text/Main", collection: "Sem", key: "screen-k1", type: "COLOR", values: { Dark: "#fff", Light: "#111" } }],
  });
  const rd = crossCheck({ screens: [screen("S", [text("2:1", "Poppins", null, "Text/Main")])], variables: diff, tokens: DS_TOKENS });
  const fd = get(rd, "foreign-token-library");
  ok("a re-keyed twin with a different value: differ 1 (and listed as token-name-collision), no 'safe' claim",
    JSON.stringify(fd.nameMap) === JSON.stringify({ agree: 0, differ: 1, undecidable: 0, absent: 0 }) && has(rd, "token-name-collision") && !/Mapping by NAME is safe/.test(fd.message) && /1 resolve differently/.test(fd.message));

  // an unrelated library: nothing exists here by name
  const unrelated = tokens({
    collections: [{ name: "Brand", key: "brand-1", modes: ["Mode 1"], default: "Mode 1" }],
    variables: [
      { name: "Brand/Red", collection: "Brand", key: "b1", type: "COLOR", values: { "Mode 1": "#f00" } },
      { name: "Brand/Blue", collection: "Brand", key: "b2", type: "COLOR", values: { "Mode 1": "#00f" } },
    ],
  });
  const ru = crossCheck({ screens: [screen("S", [])], variables: unrelated, tokens: DS_TOKENS });
  const fu = get(ru, "foreign-token-library");
  ok("an unrelated library: agree 0, absent N, and 'not the screen's library'",
    JSON.stringify(fu.nameMap) === JSON.stringify({ agree: 0, differ: 0, undecidable: 0, absent: 2 }) && /none of them exists here by name — this is not the screen's library; pull the one it uses/i.test(fu.message) && !/Mapping by NAME is safe/.test(fu.message));

  // no shared mode, overlapping values -> undecidable; a variable outside the foreign collections is not counted
  const und = tokens({
    collections: [...FOREIGN_COLL, { name: "Spacing", key: "ds-space", modes: ["Mode 1"], default: "Mode 1" }],
    variables: [
      { name: "Text/Main", collection: "Sem", key: "screen-k1", type: "COLOR", values: { Night: "#fff", Day: "#222" } },
      { name: "Space 3", collection: "Spacing", key: "ds-k2", type: "FLOAT", values: { "Mode 1": 16 } },
    ],
  });
  const rn = crossCheck({ screens: [screen("S", [])], variables: und, tokens: DS_TOKENS });
  const fn = get(rn, "foreign-token-library");
  ok("no shared mode + overlapping values is undecidable; variables in design-system collections are not counted",
    JSON.stringify(fn.nameMap) === JSON.stringify({ agree: 0, differ: 0, undecidable: 1, absent: 0 }) && /of the 1 variables in those collections/.test(fn.message));
}

// ---------------------------------------------------------------- collections told apart by key
console.log("cross-check — two collections of one name are told apart by their key:");
{
  // The screen binds TWO collections called "Spacing": the design system's own (ds-space) and another library's.
  // Only the second is foreign. Its rows are told apart by `collectionKey`; an export from before that field
  // can only go by the collection name.
  const COLLS = [
    { name: "Spacing", key: "ds-space", modes: ["Mode 1"], default: "Mode 1" },
    { name: "Spacing", key: "other-space", modes: ["Mode 1"], default: "Mode 1" },
  ];
  const rows = (withKeys: boolean) => tokens({
    collections: COLLS,
    variables: [
      { name: "Space 3", collection: "Spacing", ...(withKeys ? { collectionKey: "other-space" } : {}), key: "o-1", type: "FLOAT", values: { "Mode 1": 16 } },
      { name: "Space 9", collection: "Spacing", ...(withKeys ? { collectionKey: "ds-space" } : {}), key: "d-1", type: "FLOAT", values: { "Mode 1": 36 } },
    ],
  });
  const run = (withKeys: boolean) => get(crossCheck({ screens: [screen("S", [])], variables: rows(withKeys), tokens: DS_TOKENS }), "foreign-token-library");
  const keyed = run(true);
  ok("with collectionKey only the foreign collection's row is counted (n=1, agrees, no ambiguity)",
    JSON.stringify(keyed.nameMap) === JSON.stringify({ agree: 1, differ: 0, undecidable: 0, absent: 0 }) && /of the 1 variables in those collections/.test(keyed.message) && !/predates collection keys/.test(keyed.message));
  const old = run(false);
  ok("without collectionKey both rows go by the name: n=2, and ambiguous counts them",
    JSON.stringify(old.nameMap) === JSON.stringify({ agree: 1, differ: 0, undecidable: 0, absent: 1, ambiguous: 2 }) && /of the 2 variables in those collections/.test(old.message));
  ok("the message says 2 of them come from a collection whose name a design-system collection also has, and to re-pull",
    /\(2 of them come from a collection whose name a design-system collection also has — this export predates collection keys on variables; re-pull to tell them apart\.\)/.test(old.message));
  // A key the screen's collection list does not know selects nothing: the row falls back to its name (and is ambiguous).
  const stray = get(crossCheck({ screens: [screen("S", [])], variables: tokens({ collections: COLLS, variables: [{ name: "Space 3", collection: "Spacing", collectionKey: "nobody", key: "o-1", type: "FLOAT", values: { "Mode 1": 16 } }] }), tokens: DS_TOKENS }), "foreign-token-library");
  ok("a collectionKey no screen collection carries falls back to the name", JSON.stringify(stray.nameMap) === JSON.stringify({ agree: 1, differ: 0, undecidable: 0, absent: 0, ambiguous: 1 }));
  // Both twins foreign (the real-data shape): every row is counted by key or by name alike, nothing ambiguous.
  const bothForeign = get(crossCheck({ screens: [screen("S", [])], variables: tokens({
    collections: [{ name: "Spacing", key: "x-1", modes: ["Mode 1"], default: "Mode 1" }, { name: "Spacing", key: "x-2", modes: ["Mode 1"], default: "Mode 1" }],
    variables: [
      { name: "Space 3", collection: "Spacing", collectionKey: "x-1", key: "a", type: "FLOAT", values: { "Mode 1": 16 } },
      { name: "Space 9", collection: "Spacing", collectionKey: "x-2", key: "b", type: "FLOAT", values: { "Mode 1": 36 } },
    ] }), tokens: DS_TOKENS }), "foreign-token-library");
  ok("two foreign twins: both rows counted, no ambiguity",
    JSON.stringify(bothForeign.nameMap) === JSON.stringify({ agree: 1, differ: 0, undecidable: 0, absent: 1 }));
}

// ---------------------------------------------------------------- name collides, value differs
console.log("cross-check — two libraries, one name, two values:");
{
  // The live case exactly: `(Space 3)`=12 on Desktop vs `Space 3`=16 on "Mode 1". No mode name is
  // shared, so any comparison that needs aligned modes reports nothing — and this is the single most
  // dangerous collision there is, because a slugger maps both onto one custom property.
  const vars = tokens({
    collections: [{ name: "Spacing", key: "screen-space", modes: ["Desktop", "Tablet"], default: "Desktop" }],
    variables: [{ name: "(Space 3)", collection: "Spacing", key: "screen-k2", type: "FLOAT", values: { Desktop: 12, Tablet: 8 } }],
  });
  const res = crossCheck({ screens: [screen("S", [])], variables: vars, tokens: DS_TOKENS });
  // a clash blocks only when a visible layer on the screen binds the token.
  ok("[collision] a punctuation-only name twin nobody on the screen binds is a warning to confirm, not a blocker",
    sev(res, "token-name-collision") === "warning" && /no visible layer on this screen binds it/.test(get(res, "token-name-collision").confirm ?? ""));
  const bound = crossCheck({ screens: [screen("S", [{ id: "3:1", type: "FRAME", name: "Row", tokens: { itemSpacing: "(Space 3)" } }])], variables: vars, tokens: DS_TOKENS });
  ok("[collision] …and a blocker once a visible layer binds it", sev(bound, "token-name-collision") === "blocker" && get(bound, "token-name-collision").confirm === undefined);
  const hiddenBound = crossCheck({ screens: [screen("S", [{ id: "3:2", type: "FRAME", name: "Row", hidden: true, tokens: { itemSpacing: "(Space 3)" } }])], variables: vars, tokens: DS_TOKENS });
  ok("[collision] a HIDDEN layer binding it does not make it a blocker", sev(hiddenBound, "token-name-collision") === "warning");
  ok("[collision] the message carries BOTH values so the reader can pick", /12/.test(get(res, "token-name-collision").message) && /16/.test(get(res, "token-name-collision").message));
  ok("[collision] and says why no per-mode comparison was possible",
    /no mode name is shared/.test(get(res, "token-name-collision").message));
}
{
  // Aliases that point at the same target agree, even across libraries — the common, safe case. Calling every
  // re-keyed variable a conflict would cry wolf on the whole file.
  const vars = tokens({
    collections: [{ name: "Sem", key: "screen-sem", modes: ["Dark"], default: "Dark" }],
    variables: [{ name: "Text/Main", collection: "Sem", key: "s1", type: "COLOR", values: { Dark: { aliasOf: "Gray/900" } } }],
  });
  const ds = tokens({ ...ifDefined("collections", DS_TOKENS.collections), variables: [{ name: "Text/Main", collection: "Sem", key: "d1", type: "COLOR", values: { Dark: { aliasOf: "Gray/900" }, Light: { aliasOf: "Gray/0" } } }] });
  const res = crossCheck({ screens: [screen("S", [])], variables: vars, tokens: ds });
  ok("[collision] two libraries that alias the same target are NOT a conflict", !has(res, "token-name-collision"));
}

// ---------------------------------------------------------------- catalog coverage of THIS screen
console.log("cross-check — does the catalog cover the screen:");
{
  const res = crossCheck({
    screens: [screen("S", [instance("2:1", "other-a", "Widget"), instance("2:2", "other-b", "Gadget"), instance("2:3", "other-b", "Gadget")])],
    components: DS_COMPONENTS,
  });
  ok("[coverage] 0% by key is a warning with a confirm question, not an empty success or a blocker",
    sev(res, "catalog-covers-nothing") === "warning" && /components.local.json by key — is that the component library/.test(get(res, "catalog-covers-nothing").confirm ?? ""));
  ok("[coverage] it counts distinct components, not instances", res.coverage?.distinct === 2 && res.coverage?.instances === 3);
  ok("[coverage] and says outright that a catalog-vs-map count means nothing here",
    /measures the catalog against itself/.test(get(res, "catalog-covers-nothing").message));
  ok("[coverage] it names the one Figma action that finds the owning library",
    /Go to main component/.test(get(res, "catalog-covers-nothing").message));
}
{
  const res = crossCheck({
    screens: [screen("S", [instance("2:1", "ds-btn", "Button"), instance("2:2", "other", "Widget")])],
    components: DS_COMPONENTS,
  });
  ok("[coverage] a real partial match is a warning with the real percentage",
    sev(res, "partial-catalog-coverage") === "warning" && res.coverage?.localPct === 50);
}
{
  // A hit in components.library.json means both FILES consume the same third-party set — it must not
  // be folded into the local number, which is the one build-screen actually maps against.
  const res = crossCheck({
    screens: [screen("S", [instance("2:1", "lib-icon", "icons/linear/book")])],
    components: DS_COMPONENTS,
    componentsLibrary: { components: [{ name: "icons/linear/book", key: "lib-icon", type: "COMPONENT" }] },
  });
  ok("[coverage] a library-catalog hit does NOT count towards local coverage",
    res.coverage?.matchedByKey === 1 && res.coverage?.matchedByLocalKey === 0 && res.coverage?.localPct === 0);
  ok("[coverage] and the finding still fires, saying what the library hit actually means",
    sev(res, "catalog-covers-nothing") === "warning" && /same third-party set/.test(get(res, "catalog-covers-nothing").message));
}
{
  // Name fallback: a unique name with overlapping props is a LEAD. An ambiguous one is a coin flip
  // and is deliberately left unmatched — `Header` exists twice in the catalog.
  const res = crossCheck({
    screens: [screen("S", [instance("2:1", "x", "Button", { "Btn Text": "Go" }), instance("2:2", "y", "Header")])],
    components: DS_COMPONENTS,
  });
  ok("[coverage] a unique name + prop overlap is offered as an unverified lead", res.coverage?.matchedByName === 1);
  ok("[coverage] the lead is reported ONCE for the whole set, not once per component",
    res.findings.filter((f) => f.code === "name-matched-components").length === 1);
  ok("[coverage] and every lead carries verified:false", (get(res, "name-matched-components").components || []).every((c) => c.verified === false));
  ok("[coverage] an AMBIGUOUS name is left unmatched, not guessed",
    res.coverage?.ambiguousName === 1 && has(res, "ambiguous-component-name"));
  ok("[coverage] the ambiguous warning says how many candidates there were",
    /2 candidates/.test(get(res, "ambiguous-component-name").message));
}

// ---------------------------------------------------------------- fonts and text styles
console.log("cross-check — fonts and text styles:");
{
  const res = crossCheck({
    screens: [screen("S", [text("2:1", "Poppins"), text("2:2", "Poppins"), text("2:3", "Roboto", "material-theme/label/large")])],
    stylesText: DS_TEXT_STYLES,
  });
  ok("[fonts] a minority family is reported as a stray with its count",
    has(res, "font-family-stray") && /Roboto \(1\)/.test(get(res, "font-family-stray").message));
  ok("[fonts] a font no design-system text style uses is called out separately",
    has(res, "font-not-in-design-system"));
  ok("[fonts] and the licensing question the export cannot answer is raised, not assumed",
    /licensed/.test(get(res, "font-not-in-design-system").message));
  ok("[styles] a text style absent from the design system is listed", has(res, "text-style-absent"));
}
{
  // One capital letter apart. This is a blocker because a name-based mapping binds it silently.
  const res = crossCheck({ screens: [screen("S", [text("2:1", "Poppins", "Medium/14 Medium")])], stylesText: DS_TEXT_STYLES });
  ok("[styles] a case-only near-miss is a warning to confirm, not a missing style or a blocker",
    sev(res, "text-style-near-miss") === "warning" && /the same style\?/.test(get(res, "text-style-near-miss").confirm ?? ""));
  ok("[styles] and it prints both spellings side by side",
    /'Medium\/14 Medium' vs 'Medium\/14 medium'/.test(get(res, "text-style-near-miss").message));
}

// ---------------------------------------------------------------- sentinels and single-mode exports
console.log("cross-check — sentinel values and missing modes:");
{
  const res = crossCheck({ screens: [screen("S", [])], tokens: DS_TOKENS, variables: DS_TOKENS });
  ok("[sentinel] a radius of 1e9 is reported as a sentinel, not a measurement", has(res, "sentinel-token-value"));
  ok("[sentinel] it is reported ONCE even though both inputs carry the same variable",
    (get(res, "sentinel-token-value").tokens || []).length === 1);
  ok("[sentinel] and it names each platform's real idiom instead of a number",
    /9999px or 50%/.test(get(res, "sentinel-token-value").message) && /infinity/.test(get(res, "sentinel-token-value").message));
}
{
  const res = crossCheck({ screens: [screen("S", [])], tokens: DS_TOKENS });
  ok("[modes] a two-mode collection exported only in Dark is flagged", has(res, "single-mode-export"));
  ok("[modes] the message names the modes that were never rendered",
    /'Light'/.test(get(res, "single-mode-export").message));
  ok("[modes] and warns that a derived mode can be mechanically right and visually broken",
    /visually broken/.test(get(res, "single-mode-export").message));
}

// the "dark surface" example belongs to colour collections; a number collection gets its own.
{
  const sizes = tokens({
    collections: [{ name: "Font Sizes", key: "c-fs", modes: ["Desktop", "Mobile"], default: "Desktop" }],
    variables: [{ name: "Body", collection: "Font Sizes", key: "fs-1", type: "FLOAT", values: { Desktop: 16, Mobile: 14 } }],
  });
  const doc = screenExport([{ type: "FRAME", id: "1:1", resolvedModes: { "Font Sizes": "Desktop" } }], { screen: "S" });
  const res = crossCheck({ screens: [{ doc, label: "S" }], variables: sizes });
  const m = get(res, "single-mode-export").message;
  ok("a single-mode FLOAT collection's message has no 'dark surface' example", !/dark surface/.test(m) && /size or spacing value that should differ in 'Mobile'/.test(m));
  const colour = crossCheck({ screens: [screen("S", [])], tokens: DS_TOKENS });
  ok("…while a colour collection keeps it", /dark surface/.test(get(colour, "single-mode-export").message));
}
// A library dir's catalog is components.json, and the advice is not "export the library you just exported".
{
  const res = crossCheck({ screens: [screen("S", [instance("2:1", "other-a", "Widget")])], components: DS_COMPONENTS, componentsFile: "components.json", designSystemIsLibrary: true });
  const m = get(res, "catalog-covers-nothing").message;
  ok("[library-dir] findings name the catalog actually read (components.json), not components.local.json", /in components\.json by key/.test(m) && !/components\.local\.json/.test(m));
  ok("[library-dir] and the advice checks the passed library instead of saying to export one", /check that the library export you passed is the one the screen consumes/.test(m));
}

// ---------------------------------------------------------------- the mode nobody ever saw
console.log("cross-check — contrast in a mode that was derived, not drawn:");
{
  // The live case: `Backgrounds/Side menu` stays a DARK surface in Light while the sidebar's own
  // label token flips to a dark gray, so the derived Light sidebar's nav labels are near-invisible.
  // Mechanically correct, visually broken, and nothing in the toolchain looked.
  const vars = tokens({
    collections: [{ name: "Sem", key: "c1", modes: ["Dark", "Light"], default: "Dark" }],
    variables: [
      { name: "Backgrounds/Side menu", collection: "Sem", key: "b1", type: "COLOR", values: { Dark: "#121319", Light: "#2b2b4f" } },
      { name: "Neutrals/Neutral 500", collection: "Sem", key: "t1", type: "COLOR", values: { Dark: "#d4d4d4", Light: "#46464f" } },
    ],
  });
  const sidebar = node({
    type: "FRAME", id: "1:1", name: "Side menu", resolvedModes: { Sem: "Dark" }, tokens: { fills: "Backgrounds/Side menu" },
    children: [text("2:1", "Poppins", null, "Neutrals/Neutral 500")],
  });
  const res = crossCheck({ screens: [{ doc: { screen: "S", nodes: [sidebar] }, label: "S" }], variables: vars });
  ok("[contrast] a derived mode's unreadable pair is a warning to confirm, not a blocker",
    sev(res, "derived-mode-contrast") === "warning" && /was never drawn/.test(get(res, "derived-mode-contrast").confirm ?? ""));
  ok("[contrast] it names the mode that was never drawn, not the one that was",
    get(res, "derived-mode-contrast").mode === "Light");
  ok("[contrast] and reports the actual ratio, not a verdict",
    (get(res, "derived-mode-contrast").pairs?.[0]?.ratio ?? 0) < 4.5 && (get(res, "derived-mode-contrast").pairs?.[0]?.ratio ?? 0) > 1);
  // An OPAQUE pair is not composited: #46464f on #2b2b4f is the plain WCAG ratio, 1.44 (unchanged).
  ok("[contrast] an opaque pair's ratio is the plain WCAG one: #46464f on #2b2b4f = 1.44",
    get(res, "derived-mode-contrast").pairs?.[0]?.ratio === 1.44);
  ok("[contrast] the fix it asks for is a designer answer or a real frame, never an invented override",
    /Do not invent an override/.test(get(res, "derived-mode-contrast").message));
}
{
  // The mode that WAS exported already has a strictly better check in audit.js, which walks the real
  // composited backgrounds. Reporting it here just re-raises that check's known false positives.
  const vars = tokens({
    collections: [{ name: "Sem", key: "c1", modes: ["Dark", "Light"], default: "Dark" }],
    variables: [
      { name: "Bg", collection: "Sem", key: "b1", type: "COLOR", values: { Dark: "#121319", Light: "#ffffff" } },
      { name: "Fg", collection: "Sem", key: "t1", type: "COLOR", values: { Dark: "#131320", Light: "#000000" } },
    ],
  });
  const frame = node({ type: "FRAME", id: "1:1", name: "F", resolvedModes: { Sem: "Dark" }, tokens: { fills: "Bg" }, children: [text("2:1", "Poppins", null, "Fg")] });
  const res = crossCheck({ screens: [{ doc: { screen: "S", nodes: [frame] }, label: "S" }], variables: vars });
  ok("[contrast] the mode that WAS rendered is left to the audit's composited check", !has(res, "derived-mode-contrast"));
}
{
  const vars = tokens({
    collections: [{ name: "Sem", key: "c1", modes: ["Only"], default: "Only" }],
    variables: [{ name: "Bg", collection: "Sem", key: "b1", type: "COLOR", values: { Only: "#000000" } }],
  });
  const frame = node({ type: "FRAME", id: "1:1", name: "F", resolvedModes: { Sem: "Only" }, tokens: { fills: "Bg" }, children: [] });
  const res = crossCheck({ screens: [{ doc: { screen: "S", nodes: [frame] }, label: "S" }], variables: vars });
  ok("[contrast] a single-mode system derives nothing, so it is never warned about", !has(res, "derived-mode-contrast"));
}

{
  // A composed colour (colour + separate 0–100 opacity, Figma Update 139) resolves to ONE RGBA — the fold
  // itself is test/variable-resolve.test.ts's. End to end: the derived mode's contrast sees a composed text
  // colour (not skipped as null), through both an aliased colour half and an aliased opacity half.
  const vars = tokens({
    collections: [{ name: "Sem", key: "c1", modes: ["Dark", "Light"], default: "Dark" }],
    variables: [
      { name: "Bg", collection: "Sem", key: "b1", type: "COLOR", values: { Dark: "#121319", Light: "#2b2b4f" } },
      { name: "Ink", collection: "Sem", key: "i1", type: "COLOR", values: { Dark: "#d4d4d4", Light: "#46464f" } },
      { name: "Op", collection: "Sem", key: "o1", type: "FLOAT", scopes: ["COLOR_OPACITY"], values: { Dark: 60, Light: 60 } },
      { name: "Fg", collection: "Sem", key: "t1", type: "COLOR", values: {
        Dark: { composed: { color: { aliasOf: "Ink" }, opacity: { aliasOf: "Op" } } },
        Light: { composed: { color: { aliasOf: "Ink" }, opacity: { aliasOf: "Op" } } } } },
    ],
  });
  const frame = node({ type: "FRAME", id: "1:1", name: "F", resolvedModes: { Sem: "Dark" }, tokens: { fills: "Bg" }, children: [text("2:1", "Poppins", null, "Fg")] });
  const res = crossCheck({ screens: [{ doc: { screen: "S", nodes: [frame] }, label: "S" }], variables: vars });
  ok("[composed] a composed text colour resolves in the derived mode, so its contrast is checked",
    has(res, "derived-mode-contrast") && get(res, "derived-mode-contrast").pairs?.[0]?.fg === "Fg");
  const gone = tokens({
    ...ifDefined("collections", vars.collections),
    variables: (vars.variables || []).filter((v) => v.name !== "Op"),
  });
  ok("[composed] an opacity alias that does not resolve leaves the pair unchecked (null, not a guess)",
    !has(crossCheck({ screens: [{ doc: { screen: "S", nodes: [frame] }, label: "S" }], variables: gone }), "derived-mode-contrast"));
}

// ---------------------------------------------------------------- color.ts: the one opacity rule + compositing
{
  // clampOpacityPct: Figma's clamp (Help Center 14506821864087): negative -> 0, > 100 -> 100, in range verbatim.
  ok("[color] clampOpacityPct: -5 -> 0, 120 -> 100, 40 -> 40, 12.5 -> 12.5",
    clampOpacityPct(-5) === 0 && clampOpacityPct(120) === 100 && clampOpacityPct(40) === 40 && clampOpacityPct(12.5) === 12.5);
  // composeAlpha: alpha × clamp(pct)/100 — 0.5 × 60/100 = 0.3; 1 × 150 -> 1 × 100/100 = 1; 1 × -5 -> 0.
  ok("[color] composeAlpha: (0.5, 60) = 0.3, (1, 150) = 1, (1, -5) = 0, (1, 40) = 0.4",
    composeAlpha(0.5, 60) === 0.3 && composeAlpha(1, 150) === 1 && composeAlpha(1, -5) === 0 && composeAlpha(1, 40) === 0.4);
  // formatHex: alpha 0.5 -> round(127.5) = 128 = 0x80; alpha 1 -> 255 -> 6 digits.
  ok("[color] formatHex: #111111 at alpha 0.5 -> \"#11111180\", opaque -> \"#111111\"",
    formatHex({ r: 17, g: 17, b: 17, a: 0.5 }) === "#11111180" && formatHex({ r: 17, g: 17, b: 17, a: 1 }) === "#111111");
  // compositeOver: black at alpha 0.5 over white -> 0 × 0.5 + 255 × 0.5 = 127.5 per channel, opaque.
  const c = compositeOver({ r: 0, g: 0, b: 0, a: 0.5 }, { r: 255, g: 255, b: 255, a: 1 });
  ok("[color] compositeOver: #000000 at alpha 0.5 over #ffffff = (127.5, 127.5, 127.5, 1)", c.r === 127.5 && c.g === 127.5 && c.b === 127.5 && c.a === 1);
}

// ---------------------------------------------------------------- color.ts parseCssColor: the one CSS colour reader
{
  const eq = (v: string, r: number, g: number, b: number, a: number): boolean => {
    const c = parseCssColor(v);
    return c !== null && c.r === r && c.g === g && c.b === b && c.a === a;
  };
  // Chromium's computed value (CSS Color 4 §16.2): legacy rgb()/rgba(), ", " separators, components not necessarily integers.
  ok("[css] Chromium computed rgb(29, 29, 31) / rgba(0, 0, 0, 0.4) / rgb(146.06, 107.46, 131.2) (unrounded; formatHex rounds to #926b83)",
    eq("rgb(29, 29, 31)", 29, 29, 31, 1) && eq("rgba(0, 0, 0, 0.4)", 0, 0, 0, 0.4) && eq("rgb(146.06, 107.46, 131.2)", 146.06, 107.46, 131.2, 1)
    && formatHex(must(parseCssColor("rgb(146.06, 107.46, 131.2)"), "fractional rgb")) === "#926b83");
  // Modern syntax: spaces, `/ alpha`, percentage channels (100% = 255) and alpha, rgba() as an alias; case and outer space ignored.
  ok("[css] modern rgb(0 0 0 / 40%), RGBA(100% 0% 50%), rgb(1,2,3,0.5) legacy 4-arg rgb()",
    eq("rgb(0 0 0 / 40%)", 0, 0, 0, 0.4) && eq("  RGBA(100% 0% 50%) ", 255, 0, 127.5, 1) && eq("rgb(1,2,3,0.5)", 1, 2, 3, 0.5) && eq("rgba(1, 2, 3)", 1, 2, 3, 1));
  // `none` (a missing component) behaves as zero — alpha included; legacy syntax does not allow it.
  ok("[css] none is 0: rgb(none 10 20 / none) -> (0, 10, 20, 0); oklab(0 0 0 / none) alpha 0; rgb(none, 0, 0) is not a colour",
    eq("rgb(none 10 20 / none)", 0, 10, 20, 0) && parseCssColor("oklab(0 0 0 / none)")?.a === 0 && parseCssColor("rgb(none, 0, 0)") === null);
  // out-of-range channels and alpha clamp at parsed-value time; they are not invalid.
  ok("[css] clamps rgb(300, -5, 0, 1.5) -> (255, 0, 0, 1)", eq("rgb(300, -5, 0, 1.5)", 255, 0, 0, 1));
  // Hex needs its `#` here (CSS hex notation); 3/4/6/8 digits as color.ts reads them.
  ok("[css] #ABC -> (170, 187, 204, 1), #aabbcc80 alpha 128/255; 'abc', '#abcde', 'red', 'rgb(0, 0 0)' (mixed separators) and a non-string -> null",
    eq("#ABC", 170, 187, 204, 1) && eq("#aabbcc80", 170, 187, 204, 128 / 255)
    && parseCssColor("abc") === null && parseCssColor("#abcde") === null && parseCssColor("red") === null && parseCssColor("rgb(0, 0 0)") === null && parseCssColor(42) === null);
  ok("[css] transparent -> (0, 0, 0, 0); oklch red; oklab red; color(srgb 1 0 0 / 0.5)",
    eq("transparent", 0, 0, 0, 0) && eq("oklch(0.628 0.2577 29.23)", 255, 0, 0, 1) && eq("oklab(0.628 0.2249 0.1258)", 255, 0, 0, 1) && eq("color(srgb 1 0 0 / 0.5)", 255, 0, 0, 0.5));
  // §5.1 legacy grammar: the three channels are all numbers or all percentages (the alpha is either); a mix is dropped.
  ok("[css] legacy rgb(): all-percentage and all-number channels parse (alpha number or %); a mix is null, the modern space syntax may mix",
    eq("rgb(100%, 0%, 50%)", 255, 0, 127.5, 1) && eq("rgba(100%, 0%, 0%, 25%)", 255, 0, 0, 0.25) && eq("rgba(255, 0, 0, 25%)", 255, 0, 0, 0.25)
    && parseCssColor("rgb(100%, 0, 0)") === null && parseCssColor("rgb(255, 0%, 0)") === null && parseCssColor("rgba(0, 0, 0%, 1)") === null
    && eq("rgb(100% 0 0)", 255, 0, 0, 1));
  // A CSS <number> needs digits after '.'; e-notation is a number.
  ok("[css] numbers: `1.` is not a number; `.5`, `1.5`, `+1e1`, `2.55E2` are",
    parseCssColor("rgb(1., 2, 3)") === null && parseCssColor("rgb(1 2 3 / 1.)") === null && eq("rgb(.5, 1.5, +1e1)", 0.5, 1.5, 10, 1) && eq("rgb(2.55E2 0 0)", 255, 0, 0, 1)
    && eq("rgb(1e2, 0, 0, 5e-1)", 100, 0, 0, 0.5));
  // §4.4 `none` is modern-only: a 4th legacy argument of `none` is not a colour.
  ok("[css] legacy rgba(0, 0, 0, none) is not a colour (modern `/ none` is alpha 0)",
    parseCssColor("rgba(0, 0, 0, none)") === null && parseCssColor("rgba(0%, 0%, 0%, none)") === null && eq("rgb(0 0 0 / none)", 0, 0, 0, 0));
  // color(srgb …): components 0-1 (or %), rounded, clamped; alpha clamps.
  ok("[css] color(srgb): clamps to the gamut, % components and % alpha, none is 0",
    eq("color(srgb 2 -1 0.5)", 255, 0, 128, 1) && eq("color(srgb 100% 50% 0% / 50%)", 255, 128, 0, 0.5) && eq("color(srgb 1 0 0 / 3)", 255, 0, 0, 1) && eq("color(srgb none 1 0)", 0, 255, 0, 1));
  // The formatter is bridge/src/hex-color.ts's, re-exported: the plugin's export and design-to-code agree on 6 vs 8 digits.
  ok("[css] formatHex is the bridge's (one formatter); alpha 0.999 -> 254.745 rounds to 255 -> 6 digits",
    formatHex === bridgeFormatHex && formatHex({ r: 17, g: 17, b: 17, a: 0.999 }) === "#111111");
}

console.log("cross-check — contrast of a TRANSLUCENT text colour (WCAG 2.2 on the rendered colour):");
{
  // Fg = #000000 composed at opacity 50 over Bg = #ffffff, in the derived mode (Light).
  // Rendered fg (color.ts compositeOver): 0 × 0.5 + 255 × 0.5 = 127.5 per channel.
  // Relative luminance (WCAG 2.2 #dfn-relative-luminance): 127.5/255 = 0.5 > 0.04045, so
  //   ((0.5 + 0.055) / 1.055)^2.4 = 0.526066^2.4 = 0.214041; equal channels -> L = 0.214041.
  // Contrast (#dfn-contrast-ratio): (1 + 0.05) / (0.214041 + 0.05) = 1.05 / 0.264041 = 3.9767 -> 3.98.
  // Without compositing it would be black on white, 21:1, and no finding at all.
  const vars = tokens({
    collections: [{ name: "Sem", key: "c1", modes: ["Dark", "Light"], default: "Dark" }],
    variables: [
      { name: "Surface", collection: "Sem", key: "b1", type: "COLOR", values: { Dark: "#000000", Light: "#ffffff" } },
      { name: "Ink", collection: "Sem", key: "i1", type: "COLOR", values: { Dark: "#000000", Light: "#000000" } },
      { name: "Label", collection: "Sem", key: "t1", type: "COLOR", values: {
        Dark: "#ffffff",
        Light: { composed: { color: { aliasOf: "Ink" }, opacity: 50 } } } },
    ],
  });
  const frame = node({ type: "FRAME", id: "1:1", name: "Card", resolvedModes: { Sem: "Dark" }, tokens: { fills: "Surface" }, children: [text("2:1", "Inter", null, "Label")] });
  const res = crossCheck({ screens: [{ doc: { screen: "S", nodes: [frame] }, label: "S" }], variables: vars });
  const f = res.findings.find((x) => x.code === "derived-mode-contrast");
  const pair0 = f?.pairs?.[0];
  ok("[contrast-alpha] black at 50% on white, composited: ratio 3.98 in mode 'Light' (21 if alpha were ignored)",
    !!f && f.mode === "Light" && f.pairs?.length === 1 && pair0?.ratio === 3.98 && pair0?.fg === "Label" && pair0?.bg === "Surface");
  ok("[contrast-alpha] the message carries the composited ratio", !!f && f.message.includes("'Label' on 'Surface' = 3.98:1"));
}

// ---------------------------------------------------------------- honesty about what it could not do
console.log("cross-check — what it could NOT check:");
{
  const res = crossCheck({ screens: [screen("S", [instance("2:1", "a", "Widget")])] });
  ok("[gaps] with no design system, the gap is REPORTED rather than passing quietly", res.notChecked.length >= 2);
  ok("[gaps] and no false clean verdict is emitted", !has(res, "token-library-matches") && !has(res, "catalog-covers-screen"));
  ok("[gaps] the markdown renders the gaps under their own heading", /## Not checked/.test(toMarkdown(res)));
  ok("[gaps] markdown says these are input gaps, not clean results", /gaps in the INPUT/.test(toMarkdown(res)));
}

// ---------------------------------------------------------------- drift-lint's screen coverage
console.log("drift-lint — coverage of the screen, not of the catalog:");
{
  const map = codeMap({ Button: { figma: { key: "ds-btn", name: "Button" } } });
  const doc = screenExport([{ type: "FRAME", id: "1:1", children: [instance("2:1", "other-a", "Widget"), instance("2:2", "other-a", "Widget")] }]);
  const cov = screenCoverage(map, DS_COMPONENTS, [doc]);
  ok("[screen-cov] a map covering the whole catalog can still cover 0% of the screen",
    cov.distinct === 1 && cov.inMap === 0 && cov.mapPct === 0);
  ok("[screen-cov] instances are counted separately from distinct components", cov.instances === 2);
  const unmapped0 = cov.unmapped[0];
  ok("[screen-cov] the unmapped list names the component and how often it appears",
    cov.unmapped.length === 1 && unmapped0?.setName === "Widget" && unmapped0?.instances === 2);
}
{
  const map = codeMap({ Button: { figma: { key: "ds-btn", name: "Button" } } });
  const doc = screenExport([{ type: "FRAME", id: "1:1", children: [instance("2:1", "ds-btn", "Button"), instance("2:2", "other", "Widget")] }]);
  const cov = screenCoverage(map, DS_COMPONENTS, [doc]);
  ok("[screen-cov] a real half-match reports 50%, in the map and in the catalog", cov.mapPct === 50 && cov.catalogPct === 50);
}

// ---------- drift-lint SCREEN COVERAGE says how much of "the screen" is hidden ----------
// The real Guided Policies export: 87 instances, 45 of them on layers the designer switched off. The
// coverage line keeps its numbers (it is map/catalog coverage by key) but must say how many of those
// instances — and which whole sets — will never be built, and that it is NOT a build-coverage number.
{
  const gp = readFixture(path.join(import.meta.dirname, "fixtures", "livetest3", "verify", "Studio_Configurations__1359_21337.json"), isScreenExport);
  const cov = screenCoverage(codeMap({}), { components: [] }, [gp]);
  ok("[drift-lint wording] instances are still counted in full (87), with the 45 on hidden layers named", cov.instances === 87 && cov.hiddenInstances === 45);
  ok("[drift-lint wording] sets that appear ONLY on hidden layers are counted (never built)", cov.hiddenOnly > 0 && cov.hiddenOnly < cov.distinct);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "p2a-drift-"));
  fs.writeFileSync(path.join(tmp, "map.json"), JSON.stringify({ version: 1, components: {} })); // a VALID empty map (drift-lint validates it)
  const r = runSync(process.execPath, [path.join(import.meta.dirname, "..", "design-to-code", "drift-lint.ts"), path.join(tmp, "map.json"),
    path.join(import.meta.dirname, "fixtures", "livetest3", "design-system", "components.local.json"),
    "--screen", path.join(import.meta.dirname, "fixtures", "livetest3", "verify", "Studio_Configurations__1359_21337.json")], { expect: /SCREEN COVERAGE/ });
  ok("[drift-lint wording] the printed line names the hidden instances and says it measures reuse by key, not what the build contains",
    /SCREEN COVERAGE: \d+\/\d+ .* 87 instance\(s\) total, 45 of them on hidden layers/.test(r.stderr) && /not which ones the build contains/.test(r.stderr));
}

// ---------- cross-check never cites a hidden layer (visible-tree.ts walkVisible in both walks) ----------
// Real Jet Roles export (test/fixtures/livetest3/verify/). Both walks are visible-tree.ts walkVisible, not the old walker's
// `visible === false` (a flag the export never sets) or no skip at all, so
// `token-name-collision` never cites the hidden `I20173:137670;1929:15178` / `;1929:15308` buttons and the
// derived-mode contrast check never grades hidden text.
{
  const FXL = path.join(import.meta.dirname, "fixtures", "livetest3");
  const jr = readFixture(path.join(FXL, "verify", "positions___7314_87192.json"), isScreenExport);
  const hidden = new Set<string | undefined>();
  (function w(n: { id?: string; hidden?: boolean; children?: IrNode[] }, h: boolean) { h = h || !!n.hidden; if (h && n.id) hidden.add(n.id); for (const c of n.children || []) w(c, h); })({ children: jr.nodes }, false);
  const citesHidden = (f: unknown) => { let hit = false; JSON.stringify(f, (_k: string, v: unknown) => { if (typeof v === "string" && hidden.has(v)) hit = true; return v; }); return hit; };
  const rd = <T,>(p: string, guard: DocGuard<T>): T => readFixture(path.join(FXL, p), guard);
  const tokRes = crossCheck({ screens: [{ doc: jr, label: "positions___7314_87192" }],
    variables: rd("pages/__Optimization_management_/positions___7314_87192.vars.json", isTokensDoc), tokens: rd("design-system/tokens.json", isTokensDoc),
    components: rd("design-system/components.local.json", isComponentsCatalog), componentsLibrary: rd("design-system/components.library.json", isComponentsCatalog) });
  ok("[hidden] token findings on the real Jet Roles export cite no hidden node", tokRes.findings.length > 0 && !tokRes.findings.some(citesHidden));
  // Derived-mode contrast. The export was rendered in 'Semantic Vectors 01' = Dark (root.resolvedModes);
  // a 'Dim' mode (rendered nowhere — note 'Light' IS rendered, by the 'Default' collection) is declared
  // and both pairs are given a 1:1 contrast there. Pair A
  // ('Text/Description' on 'Backgrounds/Page Color') is used ONLY by hidden text (7 nodes); pair B
  // ('Text/Main Titles' on 'Backgrounds/Table header') only by visible text (5 nodes) — the control.
  const vars = tokens({
    collections: [{ name: "Semantic Vectors 01", modes: ["Dark", "Dim"] }],
    variables: [
      { name: "Text/Description", type: "COLOR", collection: "Semantic Vectors 01", values: { Dim: "#1d1d1f" } }, { name: "Backgrounds/Page Color", type: "COLOR", collection: "Semantic Vectors 01", values: { Dim: "#1d1d1f" } },
      { name: "Text/Main Titles", type: "COLOR", collection: "Semantic Vectors 01", values: { Dim: "#46464f" } }, { name: "Backgrounds/Table header", type: "COLOR", collection: "Semantic Vectors 01", values: { Dim: "#46464f" } },
    ],
  });
  const c = crossCheck({ screens: [{ doc: jr, label: "positions___7314_87192" }], variables: vars });
  const dm = c.findings.find((f) => f.code === "derived-mode-contrast");
  ok("[hidden] derived-mode contrast still fires on VISIBLE text (the check is not dead)", dm !== undefined && (dm.pairs || []).some((p) => p.fg === "Text/Main Titles"));
  ok("[hidden] …and never grades a pair used only by hidden text, nor cites a hidden node", dm !== undefined && !(dm.pairs || []).some((p) => p.fg === "Text/Description") && !citesHidden(dm));
}

// ---------------------------------------------------------------- CLI: auto-discovery of variables.json ----------
// Real layout: test/fixtures/livetest3/pages/<Page>/<Screen>.json + test/fixtures/livetest3/variables.json
// (the export root, two levels up from the screen file) — the same shape design/export/ has in a real
// project. The CLI looks above path.dirname(argv[0]) (the <Page> directory) for the export-root file,
// so an invocation without an explicit --variables finds it automatically (not reporting "not
// checked") and prints the path used on stderr.
{
  const FXL = path.join(import.meta.dirname, "fixtures", "livetest3");
  const screen = path.join(FXL, "pages", "__Optimization_management_", "positions___7314_87192.json");
  const dsDir = path.join(FXL, "design-system");
  const withoutFlag = crossCheckCli([screen, "--design-system", dsDir, "--json"]);
  const withFlag = crossCheckCli([screen, "--design-system", dsDir, "--variables", path.join(FXL, "variables.json"), "--json"]);
  ok("[cli-autodiscover] no --variables prints which path it auto-discovered", withoutFlag.stderr.includes(path.join(FXL, "variables.json")));
  const resNoFlag = parseAs(withoutFlag.stdout, isCrossCheckReport, "cross-check --json");
  const resFlag = parseAs(withFlag.stdout, isCrossCheckReport, "cross-check --json (--variables)");
  ok("[cli-autodiscover] auto-discovery reports the SAME blocker count as passing --variables explicitly",
    resNoFlag.summary.blockers === resFlag.summary.blockers && resNoFlag.summary.warnings === resFlag.summary.warnings);
  ok("[cli-autodiscover] the stale-wording bug is gone: never says 'no design/variables.json was given' while one exists",
    !withoutFlag.stdout.includes("no design/variables.json was given"));
}


// ---------- on the REAL export (test/fixtures/livetest3/) ----------
{
  const FX = path.join(import.meta.dirname, "fixtures", "livetest3");
  // What the CLI's --json prints (a CrossCheckReport), or the empty stand-in when it printed nothing parseable.
  type CliReport = Pick<CrossCheckReport, "findings" | "componentProposals"> & { coverage: Partial<CrossCheckCoverage> | null };
  const run = (rel: string): CliReport => {
    const r = crossCheckCli([path.join(FX, rel), "--design-system", path.join(FX, "design-system"), "--json"]);
    return r.stdout ? parseAs(r.stdout, isCrossCheckReport, "cross-check --json") : { coverage: {}, findings: [] };
  };
  // What the build sees: the distinct component sets of VISIBLE instances, and the sets used only on
  // hidden layers — computed here from the fixture itself, not from the tool's own counters.
  const sets = (rel: string) => {
    const doc = readFixture(path.join(FX, rel), isScreenExport);
    const vis = new Set<string | undefined>(), all = new Set<string | undefined>();
    const w = (n: IrNode, hid: boolean) => {
      const h = hid || n.hidden === true;
      if (n.type === "INSTANCE" && n.mainComponent) { const k = n.mainComponent.setKey || n.mainComponent.key; all.add(k); if (!h) vis.add(k); }
      for (const c of n.children || []) w(c, h);
    };
    for (const r of doc.nodes) w(r, false);
    return { visible: vis.size, hiddenOnly: [...all].filter((k) => !vis.has(k)).length };
  };
  const labeledFixtures: [string, string][] = [["Jet Roles", "pages/__Optimization_management_/positions___7314_87192.json"], ["Guided Policies", "pages/__Optimization_management_/Studio_Configurations__1359_21337.json"]];
  for (const [label, rel] of labeledFixtures) {
    const res = run(rel), truth = sets(rel);
    const b: Partial<Record<CoverageBucket, number>> = res.coverage?.buckets || {};
    const sum = Object.values(b).reduce((n: number, x: number) => n + x, 0);
    ok(`${label}: every visible component set lands in exactly ONE bucket — the rows sum to the ${truth.visible} sets the screen really has`,
      truth.visible > 0 && res.coverage?.distinct === truth.visible && sum === truth.visible
        && (res.coverage?.entries || []).every((e) => typeof e.bucket === "string") && (res.coverage?.entries || []).length === truth.visible);
    ok(`${label}: sets used only on hidden layers are reported apart (${truth.hiddenOnly}), not mixed into the buckets`,
      res.coverage?.hiddenOnly === truth.hiddenOnly);
    ok(`${label}: no name is both a proposal and "new work" or an ambiguous leftover`,
      (res.componentProposals || []).every((p) => !(res.coverage?.entries || []).some((e) => e.setName === p.name && e.bucket !== "proposed")));
  }
  const cat = run("pages/In_progress/Create_Assembly_Type__18411_84111.json");
  const s4 = cat.findings.find((f) => f.code === "token-name-collision" && f.token === "Space 4");
  ok("an identical-name collision names BOTH subjects: \"The screen's 'Space 4' (key …) and the design system's 'Space 4' share a name\"",
    !!s4 && /^The screen's 'Space 4' \(key 64928e3a…\) and the design system's 'Space 4' share a name but resolve DIFFERENTLY/.test(s4.message));
}


// ---------- wrong-kind inputs are one line + exit 2 (doc-guards.ts), never a TypeError or a quiet "not checked" ----------
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cross-shape-"));
  const put = (name: string, doc: unknown): string => { const f = path.join(tmp, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(doc)); return f; };
  const good = put("screen.json", { screen: "S", nodes: [{ type: "FRAME", id: "1:1", name: "S" }] });
  const run = (args: string[]) => crossCheckCli([...args, "--json"], { cwd: tmp });
  const oneLine = (r: { status: number | null; stderr: string }, re: RegExp): boolean => r.status === 2 && re.test(r.stderr) && !/\n {4}at /.test(r.stderr);
  ok("[shape] a screen argument that is an array of nodes (not an export) -> exit 2, one line", oneLine(run([put("arr.json", [{ id: "1:1", type: "FRAME" }])]), /screen export: '.*arr\.json' is not a screen export/));
  put("ds/components.local.json", { components: [{ key: "k" }] });
  ok("[shape] a --design-system components.local.json with a nameless component -> exit 2, not read blindly", oneLine(run([good, "--design-system", path.join(tmp, "ds")]), /component catalog: '.*components\.local\.json' is not a component catalog/));
  put("ds2/styles.text.json", { styles: {} });
  ok("[shape] a --design-system styles.text.json whose styles is not an array -> exit 2", oneLine(run([good, "--design-system", path.join(tmp, "ds2")]), /text styles: '.*styles\.text\.json' is not a text-style sheet/));
  ok("[shape] a --variables file that is not JSON -> exit 2 with the parser's reason", (() => { fs.writeFileSync(path.join(tmp, "v.json"), "{"); return oneLine(run([good, "--variables", path.join(tmp, "v.json")]), /variables: '.*v\.json' is not valid JSON/); })());
  ok("[args] `--out --json` is '--out needs a value', not a file named <cwd>/--json.json", (() => { const r = crossCheckCli([good, "--out", "--json"], { cwd: tmp }); return r.status === 2 && /cross-check: --out needs a value/.test(r.stderr) && !fs.existsSync(path.join(tmp, "--json.json")); })());
}

// ---------- one name rule, finding ids, labelled proposals ----------
// A fixture read that fails is a ✗ on the check that needed it, never a crash of the whole file.
const tryRead = <T,>(file: string, guard: DocGuard<T>): T | null => { try { return readFixture(file, guard); } catch { return null; } };
const tryParse = <T,>(text: string, guard: DocGuard<T>): T | null => { try { return parseAs(text, guard, "cross-check --json"); } catch { return null; } };
console.log("cross-check — name rule, finding ids, proposal labels:");
{
  // The fixture plan-skeleton.test.ts reads too (test/fixtures/g14/dt27/, expected.json): no
  // instance key is in the catalog, so every component is decided by NAME, and cross-check's coverage
  // must say what component-match's nameVerdict says — the rule plan-skeleton's catalog column uses.
  const FX = path.join(import.meta.dirname, "fixtures", "g14", "dt27");
  const isExpected = (x: unknown): x is { verdicts: Record<string, string> } => isJsonObject(x) && isJsonObject(x.verdicts) && Object.values(x.verdicts).every((v) => typeof v === "string");
  const doc = tryRead(path.join(FX, "Screen__5_6.json"), isScreenExport);
  const cat = tryRead(path.join(FX, "design-system", "components.local.json"), isComponentsCatalog);
  const want = tryRead(path.join(FX, "expected.json"), isExpected);
  ok("the shared fixture reads (screen, catalog, expected verdicts)", !!doc && !!cat && !!want && Object.keys(want.verdicts).length === 3);
  if (doc && cat && want) {
    const res = crossCheck({ screens: [{ doc, label: "Screen__5_6" }], components: cat });
    const entries = res.coverage?.entries || [];
    const verdictOf = (setName: string): string | null => {
      const e = entries.find((x) => x.setName === setName);
      return !e ? null : e.matchedBy === "name" ? "matched" : e.ambiguous ? "ambiguous" : e.matchedBy === null ? "unmatched" : `by ${e.matchedBy}`;
    };
    const rows = new Map(matchByNameAndSignature(visibleInstances(doc, "Screen__5_6"), cat).rows.map((r) => [r.name, nameVerdict(r).status]));
    for (const [name, v] of Object.entries(want.verdicts)) {
      ok(`'${name}': cross-check's coverage says ${v} (got ${verdictOf(name)}), the same as nameVerdict (${rows.get(name)})`, verdictOf(name) === v && rows.get(name) === v);
    }
    const bucket = (n: string) => entries.find((e) => e.setName === n)?.bucket;
    ok("the buckets follow the verdicts: duplicate-definitions → nameOnly, signature mismatch → newWork, different-signatures tie → ambiguous",
      bucket("icon/check-circle") === "nameOnly" && bucket("Header") === "newWork" && bucket("Badge") === "ambiguous");
    const b: Partial<Record<CoverageBucket, number>> = res.coverage?.buckets || {};
    ok("the buckets still sum to distinct", res.coverage?.distinct === 3 && Object.values(b).reduce((n: number, x: number) => n + x, 0) === 3);
    const e = (n: string) => entries.find((x) => x.setName === n);
    ok("a name match carries component-match's evidence; unmatched/ambiguous entries say why",
      e("icon/check-circle")?.evidence === "name+no-props" && /no prop signature agrees/.test(e("Header")?.reason ?? "") && /DIFFERENT signatures/.test(e("Badge")?.reason ?? "") && e("Badge")?.candidates === 2);
    ok("the ambiguous finding lists Badge, the name-matched one lists the check icon (not the mismatched Header)",
      (res.findings.find((f) => f.code === "ambiguous-component-name")?.components || []).map((c) => c.setName).join() === "Badge" &&
      (res.findings.find((f) => f.code === "name-matched-components")?.components || []).map((c) => c.setName).join() === "icon/check-circle");
  }
  // a name that exists only in components.library.json is no longer a name match (a key hit still is).
  const libOnly = crossCheck({ screens: [screen("S", [instance("2:1", "x", "icons/linear/book")])], components: DS_COMPONENTS, componentsLibrary: { components: [{ name: "icons/linear/book", key: "lib-icon", type: "COMPONENT" }] } });
  ok("a library-only NAME is new work, not a name match", libOnly.coverage?.matchedByName === 0 && libOnly.coverage?.entries[0]?.bucket === "newWork");
}
{
  // every cross-check finding carries the id audit.ts gives it (finding-id.ts): `code` with no
  // node, `~2` for the second finding with the same base in one report.
  const vars = tokens({
    collections: [{ name: "Spacing", key: "screen-space", modes: ["Desktop"], default: "Desktop" }],
    variables: [
      { name: "Space 3", collection: "Spacing", key: "s-1", type: "FLOAT", values: { Desktop: 12 } },
      { name: "Full", collection: "Spacing", key: "s-2", type: "FLOAT", values: { Desktop: 4 } },
    ],
  });
  const res = crossCheck({ screens: [screen("S", [instance("2:1", "other-a", "Widget")])], variables: vars, tokens: DS_TOKENS, components: DS_COMPONENTS });
  const ids = res.findings.map((f) => f.id);
  ok("every finding has an id, and it is findingIds() over the report in its final order",
    res.findings.length > 3 && ids.every((x) => typeof x === "string") && JSON.stringify(ids) === JSON.stringify(findingIds(res.findings)));
  ok("ids are unique; a repeated code is `code` then `code~2`",
    new Set(ids).size === ids.length && ids.includes("token-name-collision") && ids.includes("token-name-collision~2"));
}
{
  // An export with two screens: both use Sidebar and Card, only A uses Grid; the project's map
  // already has Sidebar. Proposals are LABELLED — alreadyMapped (listed last), sharedWith — and the
  // confirm count drops the mapped one. Nothing is auto-confirmed and the severity does not change.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "g14-f47-"));
  const put = (rel: string, doc: unknown): string => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(doc, null, 2)); return f; };
  const sidebar = (id: string): NodeInput => ({ type: "INSTANCE", id, name: "Sidebar", component: "State=Open", props: { State: "Open" }, mainComponent: { name: "State=Open", key: "s-sidebar-open", setKey: "s-sidebar", setName: "Sidebar" } });
  const plain = (id: string, name: string, key: string, props: ComponentPropValues): NodeInput => ({ type: "INSTANCE", id, name, props, mainComponent: { name, key } });
  const A = screenExport([{ type: "FRAME", id: "1:1", name: "A", children: [sidebar("1:2"), plain("1:3", "Grid", "s-grid", { "Rows#1:0": "3" }), plain("1:4", "Card", "s-card", { "Title#2:0": "x" })] }], { screen: "A", nodeId: "1:1" });
  const B = screenExport([{ type: "FRAME", id: "2:1", name: "B", children: [sidebar("2:2"), plain("2:3", "Card", "s-card", { "Title#2:0": "y" })] }], { screen: "B", nodeId: "2:1" });
  const fileA = put("design/export/pages/P/A__1_1.json", A);
  put("design/export/pages/P/B__2_1.json", B);
  put("design/export/pages/index.json", { pageDirs: [{ page: "P", dir: "P", index: "pages/P/index.json", layers: 2 }], layers: [
    { name: "A", id: "1:1", file: "pages/P/A__1_1.json" }, { name: "B", id: "2:1", file: "pages/P/B__2_1.json" }] });
  const CAT = catalog([
    { name: "Sidebar", id: "9:1", key: "cat-sidebar", type: "COMPONENT_SET", props: { State: { type: "VARIANT", options: ["Open", "Closed"] } } },
    { name: "Grid", id: "9:2", key: "cat-grid", type: "COMPONENT", props: { Rows: { type: "TEXT" } } },
    { name: "Card", id: "9:3", key: "cat-card", type: "COMPONENT", props: { Title: { type: "TEXT" } } },
  ]);
  put("design/export/design-system/components.local.json", CAT);
  const MAP = codeMap({ "s-sidebar": { figma: { name: "Sidebar", key: "cat-sidebar", id: "9:1" } } });
  put("design/codeconnect.local.json", MAP);
  const r = crossCheckCli([fileA, "--design-system", path.join(tmp, "design/export/design-system"), "--json"], { cwd: tmp });
  const res = tryParse(r.stdout, isCrossCheckReport);
  const props = (res && res.componentProposals) || [];
  const p = (n: string) => props.find((x) => x.name === n);
  ok("the re-keyed screen proposes Sidebar, Grid and Card", props.length === 3 && !!p("Sidebar") && !!p("Grid") && !!p("Card"));
  ok("Sidebar is alreadyMapped (the default design/codeconnect.local.json has its instance key) and on 1 other screen",
    p("Sidebar")?.alreadyMapped === true && p("Sidebar")?.sharedWith === 1);
  ok("Grid is this screen only (sharedWith 0, not mapped); Card is shared with 1", p("Grid")?.sharedWith === 0 && p("Grid")?.alreadyMapped === undefined && p("Card")?.sharedWith === 1);
  ok("order: shared to confirm, then screen-only, then already mapped", props.map((x) => x.name).join() === "Card,Grid,Sidebar");
  const rk = res && res.findings.find((f) => f.code === "catalog-rekeyed");
  ok("the catalog-rekeyed confirm count excludes the mapped one (2, not 3), and the severity is unchanged",
    !!rk && rk.severity === "warning" && /^2 component\(s\) match/.test(rk.confirm ?? "") && /3 proposals, 1 already mapped .* confirm only the other 2/.test(rk.message));
  ok("nothing is auto-confirmed", props.every((x) => x.confirmed === false));
  const md = crossCheckCli([fileA, "--design-system", path.join(tmp, "design/export/design-system")], { cwd: tmp }).stdout;
  ok("the markdown splits 'shared — confirm once' / 'this screen only' / 'already mapped'",
    /### Shared with other exported screens — confirm once \(1\)[\s\S]*`Card`[\s\S]*### This screen only \(1\)[\s\S]*`Grid`[\s\S]*### Already in the component map — nothing to confirm \(1\)[\s\S]*`Sidebar`/.test(md));
  // --map names the map explicitly; with no map anywhere there is no alreadyMapped label at all.
  const noMap = tryParse(crossCheckCli([fileA, "--design-system", path.join(tmp, "design/export/design-system"), "--json"], { cwd: path.join(tmp, "design/export") }).stdout, isCrossCheckReport);
  ok("no map found → no alreadyMapped label, confirm count 3", !!noMap && (noMap.componentProposals || []).every((x) => x.alreadyMapped === undefined) && /^3 component/.test(noMap.findings.find((f) => f.code === "catalog-rekeyed")?.confirm ?? ""));
  const explicit = tryParse(crossCheckCli([fileA, "--design-system", path.join(tmp, "design/export/design-system"), "--map", path.join(tmp, "design/codeconnect.local.json"), "--json"], { cwd: path.join(tmp, "design/export") }).stdout, isCrossCheckReport);
  ok("--map <file> labels the same way from any cwd", !!explicit && (explicit.componentProposals || []).find((x) => x.name === "Sidebar")?.alreadyMapped === true);
  // the map-bootstrap scaffold writes a stub for every CATALOG component, keyed by the catalog key.
  // None of the re-keyed screen's instance keys are in it, so nothing resolves through it: no proposal is
  // "already mapped" and the confirm count stays 3.
  const stub = put("stub/codeconnect.local.json", codeMap({
    "cat-sidebar": { figma: { name: "Sidebar", key: "cat-sidebar", id: "9:1" } },
    "cat-grid": { figma: { name: "Grid", key: "cat-grid", id: "9:2" } },
    "cat-card": { figma: { name: "Card", key: "cat-card", id: "9:3" } },
  }));
  const stubbed = tryParse(crossCheckCli([fileA, "--design-system", path.join(tmp, "design/export/design-system"), "--map", stub, "--json"], { cwd: tmp }).stdout, isCrossCheckReport);
  const stubProps = (stubbed && stubbed.componentProposals) || [];
  ok("a catalog-keyed stub map labels nothing alreadyMapped", stubProps.length === 3 && stubProps.every((x) => x.alreadyMapped === undefined));
  ok("…and the confirm count stays 3", /^3 component/.test(stubbed?.findings.find((f) => f.code === "catalog-rekeyed")?.confirm ?? ""));
  // In-process: siblings are a thunk, read only when there are proposals.
  let called = 0;
  crossCheck({ screens: [{ doc: A, label: "A" }], components: catalog([{ name: "Other", key: "k", type: "COMPONENT" }]), siblings: () => { called++; return [{ doc: B, label: "B" }]; } });
  ok("the other screens are not read when there is nothing to label", called === 0);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------------------------------------------------------------- one screen, two modes
console.log("cross-check — colour bindings from collections resolved in different modes:");
{
  // Two theme collections sharing Dark/Light (the screen's own resolves Dark, a starter kit's still Light),
  // and a brand collection on its own vocabulary. Every collection is in resolvedModes, as Figma writes it.
  const vars = tokens({
    collections: [
      { name: "Theme", key: "c-a", modes: ["Dark", "Light"], default: "Dark" },
      { name: "Kit", key: "c-b", modes: ["Light", "Dark"], default: "Light" },
      { name: "Brand", key: "c-c", modes: ["Brand 1", "Brand 2"], default: "Brand 1" },
    ],
    variables: [
      { name: "Surface/Page", collection: "Theme", key: "a1", type: "COLOR", values: { Dark: "#121319", Light: "#ffffff" } },
      { name: "Text/Main", collection: "Theme", key: "a2", type: "COLOR", values: { Dark: "#ffffff", Light: "#121319" } },
      { name: "Kit/On Surface", collection: "Kit", key: "b1", type: "COLOR", values: { Light: "#1d1b20", Dark: "#e6e0e9" } },
      { name: "Brand/Accent", collection: "Brand", key: "c1", type: "COLOR", values: { "Brand 1": "#ff8800", "Brand 2": "#0088ff" } },
    ],
  });
  const doc = (modes: Record<string, string>, children: NodeInput[]) => screenExport([
    { type: "FRAME", id: "1:1", name: "Settings", resolvedModes: modes, tokens: { fills: "Surface/Page" }, children: [text("2:1", "Inter", null, "Text/Main"), ...children] },
  ], { screen: "Settings" });
  const ALL = { Theme: "Dark", Kit: "Light", Brand: "Brand 1" };
  const kitText: NodeInput = { type: "TEXT", id: "3:1", name: "Btn Text", text: "Save", font: { family: "Inter", size: 14 }, fills: [{ type: "solid", color: "#1d1b20", tokens: { color: "Kit/On Surface" } }] };
  const res = crossCheck({ screens: [{ doc: doc(ALL, [kitText]), label: "Settings" }], variables: vars });
  const f = res.findings.find((x) => x.code === "mixed-mode-bindings");
  const kitRow = f?.bindings?.find((b) => b.collection === "Kit");
  ok("a colour bound from a collection resolved Light on a Dark screen is a warning with a confirm question",
    f?.severity === "warning" && /'Kit' in 'Light'/.test(f.message) && /in 'Dark'/.test(f.message) && /'Kit\/On Surface' on 'Btn Text'/.test(f.message) && /follow 'Dark'/.test(f.confirm ?? ""));
  ok("bindings[] names the minority collection's tokens and nodes, and the majority's mode",
    kitRow?.mode === "Light" && kitRow.tokens.join() === "Kit/On Surface" && kitRow.nodes.join() === "3:1" && f?.bindings?.find((b) => b.collection === "Theme")?.mode === "Dark");
  ok("nodeId is the first node binding the minority collection", f?.nodeId === "3:1");
  ok("a collection the screen RESOLVES in Light but binds nothing from is not a mix (every collection is in resolvedModes)",
    !has(crossCheck({ screens: [{ doc: doc(ALL, []), label: "Settings" }], variables: vars }), "mixed-mode-bindings"));
  const brandText: NodeInput = { type: "TEXT", id: "4:1", name: "Tag", text: "New", font: { family: "Inter", size: 14 }, tokens: { fills: "Brand/Accent" } };
  ok("a bound collection on another vocabulary (Brand 1 / Brand 2) is not a mix",
    !has(crossCheck({ screens: [{ doc: doc(ALL, [brandText]), label: "Settings" }], variables: vars }), "mixed-mode-bindings"));
  ok("the same binding with the kit pinned to Dark is not a mix",
    !has(crossCheck({ screens: [{ doc: doc({ ...ALL, Kit: "Dark" }, [kitText]), label: "Settings" }], variables: vars }), "mixed-mode-bindings"));
  // the majority is chosen per mode vocabulary — Brand 1 / Brand 2 bindings, as many as the theme's or
  // more, never mask the Dark/Light mix (they do not win the vote, and no Dark/Light collection declares 'Brand 1').
  for (const n of [2, 3]) {
    const brands = Array.from({ length: n }, (_, i): NodeInput => ({ ...brandText, id: `4:${i + 1}` }));
    const m = crossCheck({ screens: [{ doc: doc(ALL, [kitText, ...brands]), label: "Settings" }], variables: vars }).findings.filter((x) => x.code === "mixed-mode-bindings");
    ok(`${n} Brand binding(s) beside 2 Theme ones: the Theme Dark / Kit Light mix is still ONE warning, Brand out of it`,
      m.length === 1 && /'Kit' in 'Light'/.test(m[0]?.message ?? "") && !(m[0]?.bindings ?? []).some((x) => x.collection === "Brand"));
  }
}

// ---------------------------------------------------------------- same-named collections, told apart by collectionKey
console.log("cross-check — two collections with one name are matched by collectionKey first:");
{
  // The design system's own `Colors` (Light/Dark, default Light) is listed first; a library's `Colors` beside it.
  const solid = (color: string, token: string) => ({ type: "solid" as const, color, tokens: { color: token } });
  // mixed-mode-bindings: a ONE-mode library `Colors` variable (values only in 'Light') is not a multi-mode binding,
  // although the design system's same-named `Colors` declares Light and Dark — by name it was matched there.
  const mixVars = tokens({
    collections: [
      { name: "Theme", key: "k-theme", modes: ["Dark", "Light"], default: "Dark" },
      { name: "Colors", key: "k-sys", modes: ["Light", "Dark"], default: "Light" },
      { name: "Colors", key: "k-lib", modes: ["Light"], default: "Light" },
    ],
    variables: [
      { name: "Surface/Page", collection: "Theme", collectionKey: "k-theme", key: "t1", type: "COLOR", values: { Dark: "#121319", Light: "#ffffff" } },
      { name: "Text/Main", collection: "Theme", collectionKey: "k-theme", key: "t2", type: "COLOR", values: { Dark: "#ffffff", Light: "#121319" } },
      { name: "Lib/Ink", collection: "Colors", collectionKey: "k-lib", key: "l1", type: "COLOR", values: { Light: "#e6e0e9" } },
    ],
  });
  const inkText: NodeInput = { type: "TEXT", id: "3:1", name: "Btn Text", text: "Save", font: { family: "Inter", size: 14 }, fills: [solid("#e6e0e9", "Lib/Ink")] };
  const mixDoc = screenExport([
    { type: "FRAME", id: "1:1", name: "Settings", resolvedModes: { Theme: "Dark", Colors: "Light" }, tokens: { fills: "Surface/Page" }, children: [text("2:1", "Inter", null, "Text/Main"), inkText] },
  ], { screen: "Settings" });
  ok("mixed-mode-bindings: a variable whose collectionKey names the ONE-mode `Colors` is not read as the two-mode `Colors` (no mix)",
    !has(crossCheck({ screens: [{ doc: mixDoc, label: "Settings" }], variables: mixVars }), "mixed-mode-bindings"));

  // token-pair-contrast: no resolvedModes entry, so each variable renders in its collection's default — the
  // LIBRARY `Colors` (default Dark) for k-lib rows, not the design system's (default Light).
  const pairVars = (collectionKey: string) => tokens({
    collections: [
      { name: "Colors", key: "k-sys", modes: ["Light", "Dark"], default: "Light" },
      { name: "Colors", key: "k-lib", modes: ["Light", "Dark"], default: "Dark" },
    ],
    variables: [
      { name: "Bg/Page", collection: "Colors", collectionKey, key: "v1", type: "COLOR", values: { Light: "#ffffff", Dark: "#121319" } },
      { name: "Text/Soft", collection: "Colors", collectionKey, key: "v2", type: "COLOR", values: { Light: "#c0c0c8", Dark: "#ffffff" } },
    ],
  });
  const pairDoc = screenExport([
    { type: "FRAME", id: "1:1", name: "Profile", tokens: { fills: "Bg/Page" }, fills: [solid("#121319", "Bg/Page")],
      children: [{ type: "TEXT", id: "2:1", name: "Label", text: "Roles", font: { family: "Inter", size: 14 }, tokens: { fills: "Text/Soft" } }] },
  ], { screen: "Profile" });
  const pairsWith = (key: string) => crossCheck({ screens: [{ doc: pairDoc, label: "Profile" }], variables: pairVars(key) }).findings.find((x) => x.code === "token-pair-contrast")?.tokenPairs ?? [];
  ok("token-pair-contrast: rows keyed to the library `Colors` render in ITS default (Dark: white on near-black passes) — no row",
    pairsWith("k-lib").length === 0);
  ok("…and the same rows keyed to the design system's `Colors` render in Light (#c0c0c8 on #ffffff fails) — one row in 'Light'",
    (() => { const p = pairsWith("k-sys"); return p.length === 1 && p[0]?.fg === "Text/Soft" && p[0].mode === "Light"; })());
}

// ---------------------------------------------------------------- token pairs in the rendered mode
console.log("cross-check — failing token pairs in the RENDERED mode, one table per run:");
{
  const vars = tokens({
    collections: [{ name: "Sem", key: "c1", modes: ["Dark", "Light"], default: "Dark" }, { name: "Prim", key: "c2", modes: ["Mode 1"], default: "Mode 1" }],
    variables: [
      { name: "Gray/900", collection: "Prim", key: "p1", type: "COLOR", values: { "Mode 1": "#121319" } },
      { name: "Bg/Page", collection: "Sem", key: "s1", type: "COLOR", values: { Dark: { aliasOf: "Gray/900" }, Light: "#ffffff" } },
      { name: "Bg/Input", collection: "Sem", key: "s2", type: "COLOR", values: { Dark: "#1d1d1f", Light: "#f4f4f4" } },
      { name: "Border", collection: "Sem", key: "s3", type: "COLOR", values: { Dark: "#46464f", Light: "#c0c0c8" } },
      { name: "Accent", collection: "Sem", key: "s4", type: "COLOR", values: { Dark: "#c6bfff", Light: "#4b3fcf" } },
      { name: "Text/Main", collection: "Sem", key: "s5", type: "COLOR", values: { Dark: "#ffffff", Light: "#121319" } },
      { name: "Bg/Card", collection: "Sem", key: "s6", type: "COLOR", values: { Dark: "#ffffff", Light: "#ffffff" } },
      { name: "Bg/Soft", collection: "Sem", key: "s7", type: "COLOR", values: { Dark: "#e0e0e0", Light: "#e0e0e0" } },
      { name: "Border/Strong", collection: "Sem", key: "s8", type: "COLOR", values: { Dark: "#8a8a8a", Light: "#8a8a8a" } },
    ],
  });
  const STROKE = { colors: ["#46464f"], weight: 1, align: "inside" as const };
  const field = (id: string, extra: Partial<NodeInput> = {}): NodeInput => ({
    type: "INSTANCE", id, name: "Input Field", mainComponent: { name: "State=Default", key: "fk", setKey: "fs", setName: "Input Field" },
    tokens: { fills: "Bg/Input", strokes: "Border" }, strokes: STROKE,
    fills: [{ type: "solid", color: "#1d1d1f", tokens: { color: "Bg/Input" } }], ...extra,
  });
  // the accent button: stroke token == its own fill token, and that fill stands out on the page (≥ 3:1)
  const button: NodeInput = { type: "INSTANCE", id: "9:1", name: "Button", tokens: { fills: "Accent", strokes: "Accent" }, strokes: { colors: ["#c6bfff"], weight: 1 }, fills: [{ type: "solid", color: "#c6bfff", tokens: { color: "Accent" } }] };
  // a form in auto layout: its children sit beside each other, none on an earlier one (in a frame with no
  // auto layout and no positions, visible-tree.ts stacks every later child on the earlier ones)
  const page = (label: string, id: string, children: NodeInput[]): CrossCheckScreen => ({
    doc: screenExport([{ type: "FRAME", id, name: label, resolvedModes: { Sem: "Dark", Prim: "Mode 1" }, tokens: { fills: "Bg/Page" }, layout: { display: "flex", flexDirection: "column" }, children }], { screen: label }),
    label,
  });
  // a soft field on a white card: its border passes against the CARD (3.4:1) but not against its own fill
  // (2.6:1), and the fill does not draw the boundary (1.3:1) — WCAG 1.4.11 asks about the card, so no row
  const card: NodeInput = { type: "FRAME", id: "8:1", name: "Card", tokens: { fills: "Bg/Card" }, children: [
    field("8:2", { tokens: { fills: "Bg/Soft", strokes: "Border/Strong" }, fills: [{ type: "solid", color: "#e0e0e0", tokens: { color: "Bg/Soft" } }] }),
  ] };
  // a filled switch whose dim border fails on the page, but whose fill stands out 3:1 — the fill is the boundary
  const chip: NodeInput = { type: "INSTANCE", id: "9:2", name: "Switch", tokens: { fills: "Accent", strokes: "Border" }, strokes: STROKE, fills: [{ type: "solid", color: "#c6bfff", tokens: { color: "Accent" } }] };
  // a badge's border is decoration, not a control's boundary — no stroke row however dim
  const badge: NodeInput = { type: "INSTANCE", id: "9:3", name: "Badge", mainComponent: { name: "Type=Neutral", key: "bk", setKey: "bs", setName: "Badge" }, tokens: { strokes: "Border" }, strokes: STROKE };
  const A = page("Form A", "1:1", [field("1:2"), button, chip, badge, card, text("1:3", "Inter", null, "Text/Main")]);
  const B = page("Form B", "2:1", [field("2:2"), field("2:3", { props: { State: "Disabled" }, mainComponent: { name: "State=Disabled", key: "fk2", setKey: "fs", setName: "Input Field" } })]);
  const res = crossCheck({ screens: [A, B], variables: vars });
  const all = res.findings.filter((x) => x.code === "token-pair-contrast");
  const rows = all[0]?.tokenPairs ?? [];
  const row = rows[0];
  ok("two screens with the same stroke/background pair -> ONE info, ONE row covering both screens",
    all.length === 1 && all[0]?.severity === "info" && rows.length === 1 && row?.screens.join() === "Form A,Form B");
  ok("the row: non-text, the border against the PAGE around the field (not the field's own fill), in the rendered mode, 1.99:1 < 3:1",
    row?.kind === "non-text" && row.fg === "Border" && row.bg === "Bg/Page" && row.mode === "Dark" && row.ratio === 1.99 && row.required === 3);
  ok("nodes: the two enabled fields only (the Disabled variant is exempt)", row?.nodes.join() === "1:2,2:2");
  ok("a stroke equal to its own fill, on a page that fill contrasts with, is no row (WCAG 1.4.11: the colour outside the control)",
    !rows.some((r) => r.fg === "Accent"));
  ok("a dim border around a fill that contrasts 3:1 with the page is no node of the row (the fill rescues it)",
    !(row?.nodes ?? []).includes("9:2"));
  ok("a badge's dim border is no row (stroke rows cover inputs, selects and toggles only)",
    !(row?.nodes ?? []).includes("9:3") && rows.length === 1);
  ok("a border that passes against the card around it is no row, though it fails against its own fill",
    !rows.some((r) => r.fg === "Border/Strong"));
  ok("the message is a question once per pair, and the field `pairs` stays derived-mode-contrast's",
    /^1 token pair\(s\) fail WCAG in the rendered mode\(s\) — ask the designer once per pair: stroke 'Border' on 'Bg\/Page' \(Dark\) 1\.99:1 < 3:1 — 2 screen\(s\)/.test(all[0]?.message ?? "") && all[0]?.pairs === undefined);
  ok("the cross-check markdown prints the table", /## Token pairs below WCAG in the rendered modes[\s\S]*\| non-text \| `Border` \| `Bg\/Page` \| Dark \| 1\.99:1 \| 3:1 \| 2: Form A, Form B \|/.test(toMarkdown(res)));
  // Text pairs: 4.5:1, 3:1 for large text (≥ 24px).
  const dim: NodeInput = { type: "TEXT", id: "5:1", name: "Hint", text: "Search", font: { family: "Inter", size: 14 }, tokens: { fills: "Border" } };
  const big: NodeInput = { type: "TEXT", id: "5:2", name: "Title", text: "Search", font: { family: "Inter", size: 28 }, tokens: { fills: "Accent" } };
  const t = crossCheck({ screens: [page("Form C", "3:1", [dim, big])], variables: vars }).findings.find((x) => x.code === "token-pair-contrast")?.tokenPairs ?? [];
  ok("text on its backdrop at 4.5:1 is a text row; large text that passes 3:1 is none",
    t.length === 1 && t[0]?.kind === "text" && t[0].fg === "Border" && t[0].required === 4.5);
  // The per-screen audit does not merge cross-file info: the run's table is not doubled into its findings.
  // Real-shaped: what the CLI passes — the screen's own .vars.json slice, the merged variables.json and the
  // design-system dir's tokens; the cross-file pass's warnings ARE merged, its info never.
  for (const [how, opts] of [["variables only", { variables: vars }], ["--design-system", { variables: vars, designSystem: { tokens: vars } }]] as const) {
    const au = audit([{ doc: A.doc ?? null, label: "Form A", vars }], opts);
    const cf = (au.crossFile && au.crossFile.findings) || [];
    ok(`audit (${how}): the table is in crossFile as info only, never a merged audit finding`,
      au.findings.every((x) => x.code !== "token-pair-contrast") && cf.filter((x) => x.code === "token-pair-contrast").map((x) => x.severity).join() === "info");
  }
}

// ---------------------------------------------------------------- token pairs
console.log("cross-check — token pairs (unknown backdrops, the colour outside the control, rendered mode, large text, disabled):");
{
  const vars = tokens({
    collections: [{ name: "Sem", key: "c1", modes: ["Dark", "Light"], default: "Dark" }],
    variables: [
      { name: "Bg/Page", collection: "Sem", key: "s1", type: "COLOR", values: { Dark: "#121319", Light: "#ffffff" } },
      { name: "Bg/Card", collection: "Sem", key: "s2", type: "COLOR", values: { Dark: "#1d1d1f", Light: "#ffffff" } },
      { name: "Bg/Input", collection: "Sem", key: "s3", type: "COLOR", values: { Dark: "#1d1d1f", Light: "#f4f4f4" } },
      { name: "Bg/Soft", collection: "Sem", key: "s4", type: "COLOR", values: { Dark: "#e0e0e0", Light: "#e0e0e0" } },
      { name: "Bg/White", collection: "Sem", key: "s5", type: "COLOR", values: { Dark: "#ffffff", Light: "#ffffff" } },
      { name: "Static/Black", collection: "Sem", key: "s6", type: "COLOR", values: { Dark: "#000000", Light: "#000000" } },
      { name: "Text/Muted", collection: "Sem", key: "s7", type: "COLOR", values: { Dark: "#ffffff", Light: "#c0c0c8" } },
      { name: "Text/Faint", collection: "Sem", key: "s8", type: "COLOR", values: { Dark: "#2a2a2a", Light: "#121319" } },
      { name: "Text/Large", collection: "Sem", key: "s9", type: "COLOR", values: { Dark: "#7a7a85", Light: "#7a7a85" } },
      { name: "Border", collection: "Sem", key: "s10", type: "COLOR", values: { Dark: "#46464f", Light: "#c0c0c8" } },
      { name: "Border/Strong", collection: "Sem", key: "s11", type: "COLOR", values: { Dark: "#8a8a8a", Light: "#8a8a8a" } },
    ],
  });
  const solid = (color: string, token?: string) => ({ type: "solid" as const, color, ...(token ? { tokens: { color: token } } : {}) });
  const label = (id: string, token: string, size = 14): NodeInput => ({ type: "TEXT", id, name: "Label", text: "Roles", font: { family: "Inter", size }, tokens: { fills: token } });
  const scr = (name: string, children: NodeInput[], mode = "Dark"): CrossCheckScreen => ({
    doc: screenExport([{ type: "FRAME", id: "1:1", name, resolvedModes: { Sem: mode }, tokens: { fills: "Bg/Page" }, fills: [solid(mode === "Dark" ? "#121319" : "#ffffff", "Bg/Page")], children }], { screen: name }),
    label: name,
  });
  const pairs = (...screens: CrossCheckScreen[]) => crossCheck({ screens, variables: vars }).findings.find((x) => x.code === "token-pair-contrast")?.tokenPairs ?? [];
  const frame = (id: string, fills: NonNullable<NodeInput["fills"]>, children: NodeInput[], extra: Partial<NodeInput> = {}): NodeInput => ({ type: "FRAME", id, name: "Selected item", fills, children, ...extra });

  // an untokenised gradient / raw / translucent fill between the text and the nearest token backdrop makes it unknown.
  const grad = { type: "gradient" as const, kind: "GRADIENT_LINEAR" as const, stops: [{ pos: 0, color: "#c6bfff" }, { pos: 1, color: "#ffffff" }] };
  ok("black text on a gradient highlight inside a dark token page → no row (the audit's contrast-manual covers it)", pairs(scr("Side menu", [frame("2:1", [grad], [label("2:2", "Static/Black")])])).length === 0);
  ok("…nor on a raw, untokenised #f4f4f4 card", pairs(scr("Side menu", [frame("2:1", [solid("#f4f4f4")], [label("2:2", "Static/Black")])])).length === 0);
  ok("…nor on a translucent token-bound fill (the composite is no token's value)", pairs(scr("Side menu", [frame("2:1", [solid("#1d1d1f80", "Bg/Card")], [label("2:2", "Static/Black")])])).length === 0);
  const card = pairs(scr("Side menu", [frame("2:1", [solid("#1d1d1f", "Bg/Card")], [label("2:2", "Static/Black")])]));
  ok("control: on an opaque token-bound card the pair is judged against the CARD", card.length === 1 && card[0]?.fg === "Static/Black" && card[0].bg === "Bg/Card");
  ok("a fully transparent raw fill paints nothing: the page token stays the backdrop",
    pairs(scr("Side menu", [frame("2:1", [solid("#f4f4f400")], [label("2:2", "Static/Black")])]))[0]?.bg === "Bg/Page");
  // …and the derived-mode check walks the same backdrop (visible-tree.ts): Text/Muted fails on the page only in Light.
  const derived = (kids: NodeInput[]) => crossCheck({ screens: [scr("Side menu", kids)], variables: vars }).findings.some((x) => x.code === "derived-mode-contrast");
  ok("derived-mode-contrast: a text on the page is judged in the undrawn Light mode", derived([label("2:2", "Text/Muted")]));
  ok("derived-mode-contrast: the same text on a gradient highlight is not (its backdrop is unknown)", !derived([frame("2:1", [grad], [label("2:2", "Text/Muted")])]));

  // the RENDERED mode is the root's resolvedModes entry, not the collection's default.
  const light = pairs(scr("Profile", [label("3:1", "Text/Muted"), label("3:2", "Text/Faint")], "Light"));
  ok("a Light screen (default Dark): the pair failing only in Light is a row in mode 'Light' (#c0c0c8 on #ffffff 1.81:1)",
    light.length === 1 && light[0]?.fg === "Text/Muted" && light[0].mode === "Light" && light[0].ratio === 1.81);
  ok("…and the pair failing only in Dark is absent", !light.some((p) => p.fg === "Text/Faint"));

  // Large text needs 3:1 — a 28px label at 4.37:1 passes, the same label at 14px does not.
  ok("large text (28px) at 4.37:1 is no row; at 14px it is one (needs 4.5:1)",
    pairs(scr("Profile", [label("3:3", "Text/Large", 28)])).length === 0 && pairs(scr("Profile", [label("3:3", "Text/Large", 14)]))[0]?.required === 4.5);

  // the border vs the colour OUTSIDE the control, also when the fill is on the instance and the border on an inner frame.
  const field = (id: string, instFill: string, fillTok: string, strokeTok: string, strokeHex: string, extra: Partial<NodeInput> = {}): NodeInput => ({
    type: "INSTANCE", id, name: "Input Field", mainComponent: { name: "State=Default", key: "fk", setKey: "fs", setName: "Input Field" },
    tokens: { fills: fillTok }, fills: [solid(instFill, fillTok)], ...extra,
    children: [{ type: "FRAME", id: `I${id};1`, name: "Container", tokens: { strokes: strokeTok }, strokes: { colors: [strokeHex], weight: 1, align: "inside" } }],
  });
  const onCard = frame("4:1", [solid("#ffffff", "Bg/White")], [field("4:2", "#e0e0e0", "Bg/Soft", "Border/Strong", "#8a8a8a")], { name: "Card" });
  ok("split layers: a border that passes against the white card around the control (3.4:1) but not against the instance's own fill (2.6:1) is no row",
    !pairs(scr("Form", [onCard])).some((p) => p.fg === "Border/Strong"));
  const dark = pairs(scr("Form", [field("4:3", "#1d1d1f", "Bg/Input", "Border", "#46464f")]));
  ok("split layers: a border that fails is a row against the PAGE (the colour outside), never the instance's Bg/Input",
    dark.length === 1 && dark[0]?.fg === "Border" && dark[0].bg === "Bg/Page" && dark[0].nodes.join() === "I4:3;1");
  ok("split layers: the instance's fill reaching 3:1 against the page draws the boundary → no row",
    pairs(scr("Form", [field("4:4", "#ffffff", "Bg/White", "Border", "#46464f")])).length === 0);

  // 'Disabled=True' is a disabled variant here too (one helper with the audit).
  ok("a 'Size=M, Disabled=True' field (props Disabled: \"True\") is exempt",
    pairs(scr("Form", [field("4:5", "#1d1d1f", "Bg/Input", "Border", "#46464f", { props: { Size: "M", Disabled: "True" }, mainComponent: { name: "Size=M, Disabled=True", key: "fk3", setKey: "fs", setName: "Input Field" } })])).length === 0);
  // a fully transparent stroke paints no border.
  ok("a 0-opacity border (#46464f00) is no row", pairs(scr("Form", [field("4:6", "#1d1d1f", "Bg/Input", "Border", "#46464f00")])).length === 0);
}

// ---------- no --design-system: the project's own design-system dir is found, current or legacy layout ----------
{
  const inst: NodeInput = { type: "INSTANCE", id: "1:2", name: "Card", props: {}, mainComponent: { name: "Card", key: "s-card" } };
  const doc = screenExport([{ type: "FRAME", id: "1:1", name: "A", children: [inst] }], { screen: "A", nodeId: "1:1" });
  const CAT = catalog([{ name: "Card", id: "9:3", key: "cat-card", type: "COMPONENT", props: {} }]);
  const project = (exportRel: string) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cc-dsdefault-"));
    const put = (rel: string, d: unknown) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d)); return f; };
    const screenFile = put(`${exportRel}/pages/P/A__1_1.json`, doc);
    put(`${exportRel}/design-system/components.local.json`, CAT);
    const r = crossCheckCli([screenFile, "--json"], { cwd: tmp });
    fs.rmSync(tmp, { recursive: true, force: true });
    return { res: tryParse(r.stdout, isCrossCheckReport) };
  };
  const cur = project("design/export");
  ok("[ds-default] current layout, no flag: design/export/design-system is read (the screen's instance matches the catalog entry)",
    cur.res?.coverage?.entries?.[0]?.catalogKey === "cat-card");
  const leg = project("design");
  ok("[ds-default] legacy flat layout, no flag: design/design-system is still read", leg.res?.coverage?.entries?.[0]?.catalogKey === "cat-card");
}


// ---------------------------------------------------------------- false blockers (#279)
console.log("cross-check — several design-system variables under one name:");
{
  const fl = (name: string, collection: string, key: string, n: number) => ({ name, collection, key, type: "FLOAT" as const, values: { "Mode 1": n } });
  const run = (sv: ReturnType<typeof fl>, ds: ReadonlyArray<ReturnType<typeof fl>>) => crossCheck({
    screens: [{ ...screen("S", [{ type: "FRAME", id: "2:1", tokens: { itemSpacing: sv.name } }]), vars: tokens({ collections: [], variables: [sv] }) }],
    tokens: tokens({ collections: [], variables: [...ds] }),
  });
  const right = fl("Gap", "Spacing", "k-24", 24), other = fl("Gap", "Legacy", "k-16", 16);
  for (const [order, ds] of [["last", [other, right]], ["first", [right, other]]] as const) {
    ok(`[same-name] the screen's own variable is matched by key, listed ${order}: no collision`, !has(run(right, ds), "token-name-collision"));
    ok(`[same-name] re-keyed: matched to the one in the same collection, listed ${order}`, !has(run({ ...right, key: "new" }, ds), "token-name-collision"));
    ok(`[same-name] re-keyed into another collection: one that agrees is enough, listed ${order}`, !has(run({ ...right, key: "new", collection: "Sizes" }, ds), "token-name-collision"));
    const bad = run({ ...right, key: "new", collection: "Sizes", values: { "Mode 1": 12 } }, ds);
    ok(`[same-name] a value none of them has is still a blocker, listed ${order}`, sev(bad, "token-name-collision") === "blocker");
    const twin = run({ ...right, key: "new", values: { "Mode 1": 16 } }, ds);
    ok(`[same-name] the same collection's variable with another value is still a blocker, though a third agrees, listed ${order}`,
      sev(twin, "token-name-collision") === "blocker" && get(twin, "token-name-collision").designSystemValue?.["Mode 1"] === "24");
    const stale = run({ ...right, values: { "Mode 1": 16 } }, ds);
    ok(`[same-name] the same key with another value is still a blocker, listed ${order}`, sev(stale, "token-name-collision") === "blocker");
  }
  const near = [fl("Gap/1", "Spacing", "k-24", 24), fl("gap-1", "Legacy", "k-16", 16)];
  ok("[same-name] a respelled variable is compared with itself by key", !has(run(fl("Gap 1", "Spacing", "k-24", 24), near), "token-name-collision"));
  ok("[same-name] …and a near name with another value is still a blocker", sev(run(fl("Gap 1", "Spacing", "new", 12), near), "token-name-collision") === "blocker");
  const renamed = [fl("Gap!", "Spacing", "k-24", 24), fl("Gap", "Spacing", "k-16", 16)];
  ok("[same-name] renamed in the design system, its old name now another value: still a blocker (a build by name takes 16)", sev(run(fl("Gap", "Spacing", "k-24", 24), renamed), "token-name-collision") === "blocker");
  const kit = { name: "Kit", key: "kit", modes: ["Mode 1"], default: "Mode 1" };
  const guide = (ds: Array<ReturnType<typeof fl>>) => get(crossCheck({ screens: [{ ...screen("S", []), vars: tokens({ collections: [kit], variables: [fl("Gap", "Kit", "n", 24)] }) }], tokens: tokens({ collections: [], variables: ds }) }), "foreign-token-library").message;
  ok("[same-name] mapping by name is not called safe when another variable of that name differs", !/Mapping by NAME is safe/.test(guide([right, other])) && /1 of the 1 share their name/.test(guide([right, other])) && /Mapping by NAME is safe for the 1:/.test(guide([right])));
}

console.log("cross-check — the collections are this screen's own:");
{
  const mine = { name: "Sem", key: "ds-sem", modes: ["Dark"], default: "Dark" }, theirs = { name: "Kit", key: "other-kit", modes: ["Light"], default: "Light" };
  const v = (name: string, c: typeof mine, key: string) => ({ name, collection: c.name, collectionKey: c.key, key, type: "COLOR" as const, values: { [c.default]: "#fff" } });
  const a = v("Text/Main", mine, "a"), b = v("Kit/Ink", theirs, "b");
  const union = tokens({ collections: [mine, theirs], variables: [a, b] });
  const run = (s: Partial<CrossCheckScreen>, extra: Partial<Parameters<typeof crossCheck>[0]> = {}) =>
    crossCheck({ screens: [{ ...screen("S", []), ...s }], variables: union, variablesPath: "design/export/variables.json", tokens: DS_TOKENS, ...extra });
  const own = run({ vars: tokens({ collections: [mine], variables: [a] }) });
  ok("[own-collections] another screen's library in the merged file is not reported here", !has(own, "foreign-token-library") && has(own, "token-library-matches"));
  const foreign = run({ vars: tokens({ collections: [mine, theirs], variables: [a, b] }) });
  ok("[own-collections] this screen's own foreign library still is", get(foreign, "foreign-token-library").collections?.map((c) => c.key).join() === "other-kit");
  const sources = (kit: string) => new Map([["a", ["S"]], ["b", [kit]]]);
  ok("[own-collections] no slice beside the screen: narrowed by the merge's record", !has(run({}, { sliceSources: sources("T") }), "foreign-token-library"));
  ok("[own-collections] …which still reports a library this screen binds", has(run({}, { sliceSources: sources("S") }), "foreign-token-library"));
  ok("[own-collections] nothing says whose it is: reported, and the message says so", /may be another screen's/.test(get(run({}), "foreign-token-library").message));
  const older = crossCheck({ screens: [{ ...screen("S", []), vars: tokens({ collections: [theirs], variables: [b] }) }, { ...screen("T", []), vars: { variables: [] } }], tokens: DS_TOKENS });
  ok("[own-collections] a second screen's slice without a collections list does not hide the first one's", has(older, "foreign-token-library"));
}

console.log("cross-check — every place a token is bound counts as use:");
{
  const vars = tokens({ collections: [], variables: [{ name: "Space 3", collection: "X", key: "s-3", type: "FLOAT", values: { "Mode 1": 12 } }] });
  const run = (n: Partial<NodeInput>) => crossCheck({ screens: [screen("S", [{ type: "FRAME", id: "2:1", ...n }])], variables: vars, tokens: DS_TOKENS });
  const T = "Space 3";
  const places: Array<[string, Partial<NodeInput>]> = [
    ["a list on the node", { tokens: { fills: ["Other", T] } }],
    ["a text run", { type: "TEXT", text: "ab", runs: [{ text: "a", font: {} }, { text: "b", font: {}, tokens: { fontSize: T } }] }],
    ["a list on a text run", { type: "TEXT", text: "a", runs: [{ text: "a", font: {}, tokens: { fills: [T] } }] }],
    ["a gradient on a text run", { type: "TEXT", text: "a", runs: [{ text: "a", font: {}, fills: [{ type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: "#000", tokens: { color: T } }] }] }] }],
    ["uniform text", { type: "TEXT", text: "a", textTokens: { fontSize: T } }],
    ["an effect", { effects: [{ type: "drop_shadow", radius: 12, tokens: { radius: T } }] }],
    ["a layout grid", { layoutGrids: [{ pattern: "grid", tokens: { sectionSize: T } }] }],
    ["a component property", { type: "INSTANCE", propTokens: { Size: T } }],
  ];
  for (const [where, n] of places) {
    const f = get(run(n), "token-name-collision");
    ok(`[usage] bound on ${where} → used: a blocker citing the layer`, f.severity === "blocker" && f.usedAt?.[0]?.nodeId === "2:1");
  }
  ok("[usage] bound only on a hidden layer is still unused", sev(run({ hidden: true, effects: [{ type: "drop_shadow", tokens: { radius: T } }] }), "token-name-collision") === "warning");
  const holes: unknown = { type: "FRAME", id: "2:1", fills: [null], effects: [null], layoutGrids: [null], runs: [null], strokes: { paints: [null] } };
  ok("[usage] a null entry in a list is skipped, not a crash", !!crossCheck({ screens: [screen("S", [holes as NodeInput])], variables: vars, tokens: DS_TOKENS }).summary);
  const once = get(run({ tokens: { fills: T }, fills: [{ type: "solid", color: "#000", tokens: { color: T } }] }), "token-name-collision");
  ok("[usage] one binding written twice is cited once", once.usedAt?.length === 1);
}

// ---------------------------------------------------------------- a text in several colours (#315)
console.log("cross-check — each colour of a text in several colours is read:");
{
  type Runs = NonNullable<NodeInput["runs"]>;
  const vars = tokens({
    collections: [
      { name: "Theme", key: "c-a", modes: ["Dark", "Light"], default: "Dark" },
      { name: "Kit", key: "c-b", modes: ["Light", "Dark"], default: "Light" },
    ],
    variables: [
      { name: "Page", collection: "Theme", key: "a1", type: "COLOR", values: { Dark: "#121319", Light: "#ffffff" } },
      { name: "Main", collection: "Theme", key: "a2", type: "COLOR", values: { Dark: "#ffffff", Light: "#121319" } },
      { name: "Dim", collection: "Theme", key: "a3", type: "COLOR", values: { Dark: "#3a3a40", Light: "#121319" } },
      { name: "Pale", collection: "Theme", key: "a4", type: "COLOR", values: { Dark: "#e0e0e0", Light: "#eeeeee" } },
      { name: "Mid", collection: "Theme", key: "a5", type: "COLOR", values: { Dark: "#888888", Light: "#888888" } },
      { name: "Kit/Glow", collection: "Kit", key: "b1", type: "COLOR", values: { Light: "#1d1b20", Dark: "#e6e0e9" } },
    ],
  });
  const part = (t: string, color: string, token?: string, extra: Partial<Runs[number]> = {}): Runs[number] => ({ text: t, font: { family: "Inter", size: 14, color }, ...(token ? { tokens: { fills: token } } : {}), ...extra });
  const go = (runs: Runs, names: string[], modes: Record<string, string> = { Theme: "Dark", Kit: "Light" }, doc = vars) => crossCheck({ variables: doc, screens: [{ label: "S", doc: screenExport([{ type: "FRAME", id: "1:1", name: "S", resolvedModes: modes, tokens: { fills: "Page" }, fills: [{ type: "solid", color: "#121319", tokens: { color: "Page" } }],
    // a mixed text lists every run's variable on the node, as Figma does
    children: [text("2:9", "Inter", null, "Main"), { type: "TEXT", id: "2:1", name: "Label", text: runs.map((r) => r.text).join(""), font: runs[0]?.font ?? {}, runs, ...(names.length ? { tokens: { textRangeFills: names.length === 1 ? names[0] ?? "" : names } } : {}) }] }], { screen: "S" }) }] });
  const rows = (r: ReturnType<typeof go>) => r.findings.find((f) => f.code === "token-pair-contrast")?.tokenPairs ?? [];
  const derived = (r: ReturnType<typeof go>) => (r.findings.find((f) => f.code === "derived-mode-contrast")?.pairs ?? []).map((p) => p.fg).join();
  const two = rows(go([part("a", "#ffffff", "Main"), part("b", "#3a3a40", "Dim")], ["Main", "Dim"]));
  ok("[runs] a later run's token that fails on the background is a row, on its text", two.length === 1 && two[0]?.fg === "Dim" && two[0].nodes.join() === "2:1" && two[0].required === 4.5);
  ok("[runs] …at the size of that run", rows(go([part("a", "#ffffff", "Main", { font: { family: "Inter", size: 32, color: "#ffffff" } }), part("b", "#3a3a40", "Dim")], ["Main", "Dim"]))[0]?.required === 4.5);
  ok("[runs] …and in a mode nobody drew", derived(go([part("a", "#ffffff", "Main"), part("b", "#e0e0e0", "Pale")], ["Main", "Pale"], { Theme: "Dark" })) === "Pale");
  const fine = go([part("a", "#ffffff", "Main"), part("b", "#ffffff", undefined)], ["Main"]);
  ok("[runs] tokens that pass give no row", rows(fine).length === 0 && derived(fine) === "" && !has(fine, "mixed-mode-bindings"));
  ok("[runs] one token over several formats is judged as before", rows(go([part("a", "#3a3a40", "Dim"), part("b", "#3a3a40", "Dim")], ["Dim"])).length === 1);
  ok("[runs] a token under other paint on its run is no pair (what shows is not that token)",
    rows(go([part("a", "#ffffff", "Main"), part("b", "#3a3a40", "Dim", { fills: [{ type: "solid", color: "#3a3a40", tokens: { color: "Dim" } }, { type: "gradient", kind: "GRADIENT_LINEAR" }] })], ["Main", "Dim"])).length === 0);
  const hiddenFill = { fills: [{ type: "solid" as const, color: "#121319", tokens: { color: "Page" } }, { type: "solid" as const, color: "#e0e0e0" }] };
  ok("[runs] a variable hidden under an opaque solid is no pair", rows(go([part("a", "#ffffff", "Main"), part("b", "#e0e0e0", "Page", hiddenFill)], ["Main", "Page"])).length === 0);
  const topFill = { fills: [{ type: "solid" as const, color: "#ffffff", tokens: { color: "Main" } }, { type: "solid" as const, color: "#3a3a40", tokens: { color: "Dim" } }] };
  ok("[runs] …the one on top of the stack is", rows(go([part("a", "#ffffff", "Main"), { ...part("b", "#3a3a40", undefined, topFill), tokens: { fills: ["Main", "Dim"] } }], ["Main", "Dim"]))[0]?.fg === "Dim");
  const at = (t: string, color: string, token: string, size: number) => part(t, color, token, { font: { family: "Inter", size, color } });
  const greys = (size: number) => derived(go([part("a", "#ffffff", "Main"), at("b", "#888888", "Mid", size)], ["Main", "Mid"], { Theme: "Dark" }));
  ok("[runs] a large part needs 3:1 in a mode nobody drew, a small one 4.5:1", greys(32) === "" && greys(14) === "Mid");
  ok("[runs] one failing token on a large and a small part: the row has the small one's 4.5:1", rows(go([at("a", "#3a3a40", "Dim", 32), at("b", "#3a3a40", "Dim", 14), part("c", "#ffffff", "Main")], ["Dim", "Main"]))[0]?.required === 4.5);
  const oddStops: unknown = [{ type: "gradient", kind: "GRADIENT_LINEAR", stops: {} }];
  ok("[runs] gradient stops that are no list are read as none, not a crash", rows(go([part("a", "#ffffff", "Main"), { text: "b", font: { family: "Inter", size: 14 }, fills: oddStops as NonNullable<Runs[number]["fills"]> }], [])).length === 0);
  const stop = go([part("a", "#ffffff", "Main"), { text: "b", font: { family: "Inter", size: 14 }, fills: [{ type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: "#1d1b20", tokens: { color: "Kit/Glow" } }] }] }], []);
  ok("[runs] a variable bound on a run's gradient stop counts for the mixed modes", stop.findings.find((f) => f.code === "mixed-mode-bindings")?.nodeId === "2:1");
  const paint = go([part("a", "#ffffff", "Main"), part("b", "#1d1b20", undefined, { fills: [{ type: "image" }, { type: "solid", color: "#1d1b2080", tokens: { color: "Kit/Glow" } }] })], []);
  ok("[runs] …and one on a stacked fill of a run", paint.findings.find((f) => f.code === "mixed-mode-bindings")?.nodeId === "2:1");

  // parts that look the same in the drawn mode but use different variables (#373): Main and Same are equal in Dark only
  const alike = tokens({ collections: vars.collections ?? [], variables: [...(vars.variables ?? []),
    { name: "Same", collection: "Theme", key: "a6", type: "COLOR", values: { Dark: "#ffffff", Light: "#dddddd" } },
    { name: "Grey", collection: "Theme", key: "a7", type: "COLOR", values: { Dark: "#ffffff", Light: "#888888" } },
    { name: "Dim2", collection: "Theme", key: "a8", type: "COLOR", values: { Dark: "#3a3a40", Light: "#121319" } }] });
  const same = (runs: Runs, names: string[]) => go(runs, names, { Theme: "Dark" }, alike);
  ok("[runs] a second variable of the same colour is judged in the mode nobody drew", derived(same([part("a", "#ffffff", "Main"), part("b", "#ffffff", "Same")], ["Main", "Same"])) === "Same");
  ok("[runs] …whichever part has it", derived(same([part("a", "#ffffff", "Same"), part("b", "#ffffff", "Main")], ["Same", "Main"])) === "Same");
  ok("[runs] …beside a part with a raw colour", derived(same([part("a", "#ffffff"), part("b", "#ffffff", "Same")], ["Same"])) === "Same");
  const grey = (size: number) => derived(same([part("a", "#ffffff", "Main"), at("b", "#ffffff", "Grey", size)], ["Main", "Grey"]));
  ok("[runs] …a large part at 3:1, a small one at 4.5:1", grey(32) === "" && grey(14) === "Grey");
  ok("[runs] …and each of them in the drawn mode", rows(same([part("a", "#3a3a40", "Dim"), part("b", "#3a3a40", "Dim2")], ["Dim", "Dim2"])).map((r) => r.fg).toSorted().join() === "Dim,Dim2");
  const under = (hidden: string, top?: string) => ({ fills: [{ type: "solid" as const, color: "#121319", tokens: { color: hidden } }, { type: "solid" as const, color: "#ffffff", ...(top ? { tokens: { color: top } } : {}) }] });
  const quiet = (r: ReturnType<typeof go>) => rows(r).length === 0 && derived(r) === "";
  ok("[runs] a variable hidden under an opaque solid is no pair in a text of one colour", quiet(same([part("a", "#ffffff"), part("b", "#ffffff", undefined, under("Page"))], ["Page"])));
  ok("[runs] …nor when every part has it", quiet(same([at("a", "#ffffff", "", 14), at("b", "#ffffff", "", 20)].map((r) => ({ ...r, ...under("Page") })), ["Page"])));
  ok("[runs] …and the variable on top of it is judged", derived(same([part("a", "#ffffff", "Same"), part("b", "#ffffff", undefined, under("Page", "Same"))], ["Same", "Page"])) === "Same");
  const one = same([part("a", "#3a3a40", "Dim"), at("b", "#3a3a40", "Dim", 32)], ["Dim"]);
  ok("[runs] one variable over several parts is one row on one layer", rows(one).length === 1 && rows(one)[0]?.nodes.join() === "2:1" && derived(one) === "");
  ok("[runs] runs that do not name their variable (an older export) are judged by the layer's", rows(same([part("a", "#3a3a40"), part("b", "#3a3a40")], ["Dim"]))[0]?.fg === "Dim");
  // one variable in several sizes (#454): Soft is 4.2:1 on Page, enough for large text only
  const soft = tokens({ collections: vars.collections ?? [], variables: [...(vars.variables ?? []), { name: "Soft", collection: "Theme", key: "a9", type: "COLOR", values: { Dark: "#777777", Light: "#121319" } }] });
  const softAt = (t: string, size: number, extra: Partial<Runs[number]> = {}) => ({ ...at(t, "#777777", "Soft", size), ...extra });
  const sized = (...runs: Runs) => rows(go(runs, ["Soft"], { Theme: "Dark" }, soft));
  const strict = (r: ReturnType<typeof rows>) => r.length === 1 && r[0]?.fg === "Soft" && r[0].required === 4.5 && r[0].nodes.join() === "2:1";
  ok("[sizes] a small part after a large one needs 4.5:1", strict(sized(softAt("Big", 32), softAt("small", 14))));
  ok("[sizes] …and before it", strict(sized(softAt("small", 14), softAt("Big", 32))));
  ok("[sizes] …and between two", strict(sized(softAt("Big", 32), softAt("small", 14), softAt("Big", 40))));
  const heavy = (weightValue: number): Partial<Runs[number]> => ({ font: { family: "Inter", size: 20, color: "#777777", weightValue } });
  ok("[sizes] …a 20px part is large in bold only", strict(sized(softAt("a", 20, heavy(700)), softAt("b", 20, heavy(400)))) && sized(softAt("a", 32), softAt("b", 20, heavy(700))).length === 0);
  ok("[sizes] a text that is large throughout needs 3:1", sized(softAt("Big", 32), softAt("Also", 24)).length === 0);
  ok("[sizes] a small part of spaces, or with no opacity, does not count",
    sized(softAt("Big", 32), softAt(" \n", 14)).length === 0 && sized(softAt(" ", 14), softAt("Big", 32)).length === 0 && sized(softAt("Big", 32), softAt("b", 14, { font: { family: "Inter", size: 14, color: "#77777700" } })).length === 0);
  const old = (r: Runs[number]): Runs[number] => ({ text: r.text, font: r.font }); // an export whose runs do not name their variable
  ok("[sizes] runs that do not name their variable go by the smallest too", strict(sized(old(softAt("Big", 32)), old(softAt("small", 14)))));
  ok("[sizes] …but not by a part whose paint is not stated", sized(old(softAt("Big", 32)), { text: "b", font: { family: "Inter", size: 14 } }).length === 0);

  // a text in one format: its paints are on the layer
  const whole = (fills: NonNullable<NodeInput["fills"]>, names: string[]) => crossCheck({ variables: alike, screens: [{ label: "S", doc: screenExport([{ type: "FRAME", id: "1:1", name: "S", resolvedModes: { Theme: "Dark" }, tokens: { fills: "Page" }, fills: [{ type: "solid", color: "#121319", tokens: { color: "Page" } }],
    children: [{ type: "TEXT", id: "2:1", name: "Label", text: "a", font: { family: "Inter", size: 14, color: "#ffffff" }, fills, tokens: { fills: names.length === 1 ? names[0] ?? "" : names } }] }], { screen: "S" }) }] });
  ok("[runs] a text in one format: its hidden variable is no pair", quiet(whole(under("Page").fills, ["Page"])));
  const wash = { type: "gradient" as const, kind: "GRADIENT_LINEAR" as const, stops: [{ pos: 0, color: "#3a3a40", tokens: { color: "Dim" } }] };
  const white = { type: "solid" as const, color: "#ffffff" }, dim = { type: "solid" as const, color: "#3a3a40", tokens: { color: "Dim" } };
  ok("[runs] …nor is one on a gradient's stop under an opaque solid", quiet(whole([wash, white], ["Dim"])) && quiet(same([part("a", "#ffffff"), part("b", "#ffffff", undefined, { fills: [wash, white] })], ["Dim"])));
  ok("[runs] …nor is one that only a space has", quiet(same([part("a", "#ffffff"), part(" ", "#3a3a40", "Dim"), part("b", "#ffffff")], ["Dim"])) && quiet(same([part("a", "#ffffff"), part(" ", "#3a3a40", undefined, { fills: [white, dim] }), part("b", "#ffffff")], ["Dim"])));
  ok("[runs] …but one that is blended, or under a see-through tint, still shows", rows(whole([{ ...dim, blend: "multiply" }], ["Dim"])).length === 1 && rows(whole([dim, { ...white, color: "#ffffff0a" }], ["Dim"])).length === 1);
  ok("[runs] …the one on top is", derived(whole(under("Page", "Same").fills, ["Page", "Same"])) === "Same");
  ok("[runs] …and one plain variable is judged as before", derived(whole([{ type: "solid", color: "#ffffff", tokens: { color: "Same" } }], ["Same"])) === "Same");
}

// a text that draws nothing is no token pair (#463); one that draws anything, however faint, small or mixed, keeps its own
{
  const vars = tokens({
    collections: [{ name: "Theme", key: "c-a", modes: ["Dark", "Light"], default: "Dark" }, { name: "Show", key: "c-b", modes: ["Off", "On"], default: "Off" }],
    variables: [
      { name: "Page", collection: "Theme", key: "a1", type: "COLOR", values: { Dark: "#121319", Light: "#ffffff" } },
      { name: "Dim", collection: "Theme", key: "a2", type: "COLOR", values: { Dark: "#3a3a40", Light: "#eeeeee" } },
      { name: "OnlyLight", collection: "Theme", key: "a3", type: "COLOR", values: { Dark: "#eeeeee00", Light: "#eeeeee" } },
      { name: "OnlyDark", collection: "Theme", key: "a4", type: "COLOR", values: { Dark: "#ffffff", Light: "#ffffff00" } },
      { name: "Never", collection: "Theme", key: "a5", type: "COLOR", values: { Dark: "#ffffff00", Light: "#ffffff00" } },
      { name: "Fade", collection: "Show", key: "b1", type: "FLOAT", values: { Off: 0, On: 100 } },
      { name: "Gone", collection: "Show", key: "b2", type: "FLOAT", values: { Off: 0, On: 0 } },
      { name: "Glow", collection: "Show", key: "b4", type: "COLOR", values: { Off: "#eeeeee00", On: "#eeeeee" } },
      { name: "ViaGlow", collection: "Theme", key: "a6", type: "COLOR", values: { Dark: { aliasOf: "Glow" }, Light: "#eeeeee" } },
      { name: "ViaFade", collection: "Theme", key: "a7", type: "FLOAT", values: { Dark: 0, Light: { aliasOf: "Fade" } } },
      { name: "Empty", collection: "Show", key: "b5", type: "STRING", values: { Off: "", On: " " } },
      { name: "Words", collection: "Show", key: "b3", type: "STRING", values: { Off: "", On: "Hello" } },
    ],
  });
  type Fills = NonNullable<NodeInput["fills"]>;
  type Runs = NonNullable<NodeInput["runs"]>;
  const solid = (color: string, token = "Dim"): Fills[number] => ({ type: "solid", color, tokens: { color: token } });
  const label = (extra: Partial<NodeInput> = {}, color = "#3a3a40", token = "Dim"): NodeInput =>
    ({ type: "TEXT", id: "2:1", name: "Label", text: "Hello", font: { family: "Inter", size: 14, color }, fills: [solid(color, token)], tokens: { fills: token }, ...extra });
  const part = (t: string, color = "#3a3a40", size = 14): Runs[number] => ({ text: t, font: { family: "Inter", size, color }, tokens: { fills: "Dim" } });
  const mixed = (...runs: Runs): NodeInput => ({ type: "TEXT", id: "2:1", name: "Label", text: runs.map((r) => r.text).join(""), font: runs[0]?.font ?? {}, runs, tokens: { textRangeFills: "Dim" } });
  const inside = (opacity: number, n: NodeInput, tokens?: NodeInput["tokens"]): NodeInput => ({ type: "FRAME", id: "3:1", name: "Group", opacity, ...(tokens ? { tokens } : {}), children: [n] });
  // [the drawn mode's pairs, the ones of modes nobody drew]
  const go = (n: NodeInput): string => {
    const r = crossCheck({ variables: vars, screens: [{ label: "S", doc: screenExport([{ type: "FRAME", id: "1:1", name: "S", resolvedModes: { Theme: "Dark", Show: "Off" }, tokens: { fills: "Page" }, fills: [solid("#121319", "Page")], children: [n] }], { screen: "S" }) }] });
    return [(r.findings.find((f) => f.code === "token-pair-contrast")?.tokenPairs ?? []).map((p) => `${p.fg} ${p.required}`), (r.findings.find((f) => f.code === "derived-mode-contrast")?.pairs ?? []).map((p) => p.fg)].map((x) => x.join()).join(" / ");
  };
  const is = (what: string, n: NodeInput, want: string): void => { const got = go(n); ok(`[unseen] ${what} (${got})`, got === want); };
  const none = " / ", both = "Dim 4.5 / Dim";
  is("only spaces", label({ text: " \n\u00a0\u200b" }), none);
  is("no words", label({ text: "" }), none);
  is("every part is spaces", mixed(part("  "), part("\n", "#3a3a40", 32)), none);
  is("fully transparent", label({}, "#3a3a4000"), none);
  is("…stated on the font only", { type: "TEXT", id: "2:1", name: "Label", text: "Hello", font: { family: "Inter", size: 14, color: "#3a3a4000" }, tokens: { fills: "Dim" } }, none);
  is("every part is fully transparent", mixed(part("a", "#3a3a4000"), part("b", "#3a3a4000", 32)), none);
  is("spaces and transparent parts", mixed(part(" "), part("b", "#3a3a4000")), none);
  is("every paint of a stack is transparent", label({ fills: [solid("#3a3a4000"), { type: "gradient", kind: "GRADIENT_LINEAR", opacity: 0 }], font: { family: "Inter", size: 14, color: "#3a3a4000" } }), none);
  is("the layer is at opacity 0", label({ opacity: 0 }), none);
  is("a layer around it is", inside(0, label()), none);
  is("a text with parts in a layer at opacity 0", { ...mixed(part("a"), part("b", "#3a3a40", 32)), opacity: 0 }, none);

  is("a plain text keeps its pair", label(), both);
  is("…at 1% opacity", label({ opacity: 0.01 }), both);
  is("…in a layer at 1%", inside(0.01, label()), both);
  is("…in the faintest colour an export can state", label({}, "#3a3a4001"), both);
  is("…at 1px", label({ font: { family: "Inter", size: 1, color: "#3a3a40" } }), both);
  is("…of one character between spaces", label({ text: "  . " }), both);
  is("…with one part that shows", mixed(part(" "), part("a", "#3a3a4000"), part(".", "#3a3a4001")), both);
  is("…in several sizes, at the strictest", mixed(part("Big", "#3a3a40", 32), part("small")), both);
  is("…large throughout", mixed(part("Big", "#3a3a40", 32), part("Also", "#3a3a40", 24)), "Dim 3 / Dim");
  is("…when the export states no words or no paint", { type: "TEXT", id: "2:1", name: "Label", tokens: { fills: "Dim" } }, both);
  is("…when a paint over a transparent one shows (0.3.1 states it on the layer only)",
    { ...mixed({ text: "a", font: { family: "Inter", size: 14, color: "#3a3a4000" } }, { text: "b", font: { family: "Inter", size: 32, color: "#3a3a4000" } }), fills: [solid("#3a3a4000"), { type: "gradient", kind: "GRADIENT_LINEAR" }] }, both);

  // what a variable hides in the drawn mode may show in one nobody drew
  is("a variable that is transparent only in the drawn mode is judged in the other", label({}, "#eeeeee00", "OnlyLight"), " / OnlyLight");
  is("…one that is transparent in both is not", label({}, "#ffffff00", "Never"), none);
  is("…a text that shows, and vanishes in the other, is still reported", label({}, "#ffffff", "OnlyDark"), " / OnlyDark");
  is("a layer opacity bound to a variable that is above 0 in a mode nobody drew", label({ opacity: 0, tokens: { fills: "Dim", opacity: "Fade" } }), " / Dim");
  is("…also on a layer around it", inside(0, label(), { opacity: "Fade" }), " / Dim");
  is("…not when it is 0 there too", label({ opacity: 0, tokens: { fills: "Dim", opacity: "Gone" } }), none);
  is("words bound to a variable that is empty in the drawn mode", label({ text: "", tokens: { fills: "Dim", characters: "Words" } }), " / Dim");
  is("…not when it is empty in every mode", label({ text: "", tokens: { fills: "Dim", characters: "Empty" } }), none);
  is("a colour that is transparent through another collection's variable", label({}, "#eeeeee00", "ViaGlow"), " / ViaGlow");
  const pinned = crossCheck({ variables: vars, screens: [{ label: "S", doc: screenExport([{ type: "FRAME", id: "1:1", name: "S", resolvedModes: { Theme: "Dark", Show: "On" }, tokens: { fills: "Page" }, fills: [solid("#121319", "Page")],
    children: [{ type: "FRAME", id: "3:1", name: "Card", variableModes: { Show: "Off" }, children: [label({}, "#eeeeee00", "ViaGlow")] }] }], { screen: "S" }) }] });
  ok("[unseen] …in a mode a layer around it is pinned to", pinned.findings.find((f) => f.code === "derived-mode-contrast")?.pairs?.[0]?.fg === "ViaGlow");
  is("an opacity whose other value is not known", label({ opacity: 0, tokens: { fills: "Dim", opacity: "ViaFade" } }), " / Dim");
  is("a transparent paint left over on the layer of a text that shows", label({ fills: [solid("#3a3a4000")] }), both);
  is("a gradient over two transparent solids", label({ font: { family: "Inter", size: 14, color: "#44444400" }, fills: [solid("#3a3a4000"), { type: "solid", color: "#44444400" }, { type: "gradient", kind: "GRADIENT_LINEAR" }] }), both);
  // the text's screen has the opacity at 0, another screen drew the mode that shows it
  const page = (label2: string, show: string, kids: NodeInput[]) => ({ label: label2, doc: screenExport([{ type: "FRAME", id: "1:1", name: label2, resolvedModes: { Theme: "Dark", Show: show }, tokens: { fills: "Page" }, fills: [solid("#121319", "Page")], children: kids }], { screen: label2 }) });
  const two = crossCheck({ variables: vars, screens: [page("A", "On", []), page("B", "Off", [label({ opacity: 0, tokens: { fills: "Dim", opacity: "Fade" } })])] });
  ok("[unseen] an opacity variable that another screen drew above 0", two.findings.find((f) => f.code === "derived-mode-contrast")?.pairs?.[0]?.fg === "Dim");
}

// ---------------------------------------------------------------- a border or a fill nobody can see (#506)
console.log("cross-check — a border, fill or text that draws nothing is reported by no check, a faint one still is:");
{
  // the page and its title are Dark, the kit's variables render Light: whatever binds one and shows is a mix
  const vars = tokens({
    collections: [
      { name: "Theme", key: "a", modes: ["Dark", "Light"], default: "Dark" }, { name: "Kit", key: "b", modes: ["Light", "Dark"], default: "Light" },
      { name: "Show", key: "c", modes: ["Off", "On"], default: "Off" },
    ],
    variables: [
      { name: "Page", collection: "Theme", key: "a1", type: "COLOR", values: { Dark: "#121319", Light: "#ffffff" } },
      { name: "Main", collection: "Theme", key: "a2", type: "COLOR", values: { Dark: "#ffffff", Light: "#121319" } },
      { name: "Line", collection: "Kit", key: "b1", type: "COLOR", values: { Light: "#2a2a30", Dark: "#d0d0d8" } },
      { name: "Bright", collection: "Kit", key: "b2", type: "COLOR", values: { Light: "#eeeeee", Dark: "#222222" } },
      { name: "Never", collection: "Kit", key: "b3", type: "COLOR", values: { Light: "#2a2a3000", Dark: "#d0d0d800" } },
      { name: "OnlyDark", collection: "Kit", key: "b4", type: "COLOR", values: { Light: "#2a2a3000", Dark: "#d0d0d8" } },
      { name: "ViaNever", collection: "Kit", key: "b5", type: "COLOR", values: { Light: { aliasOf: "Never" }, Dark: { aliasOf: "Never" } } },
      { name: "Fade", collection: "Show", key: "c1", type: "FLOAT", values: { Off: 0, On: 100 } },
      { name: "Gone", collection: "Show", key: "c2", type: "FLOAT", values: { Off: 0, On: 0 } },
    ],
  });
  type Strokes = NonNullable<NodeInput["strokes"]>;
  type Fills = NonNullable<NodeInput["fills"]>;
  const solid = (color: string, token?: string): Fills[number] => ({ type: "solid", color, ...(token ? { tokens: { color: token } } : {}) });
  const grad = (a: string, b: string, token?: string, opacity?: number): Fills[number] => ({ type: "gradient", kind: "GRADIENT_LINEAR", stops: [{ pos: 0, color: a, ...(token ? { tokens: { color: token } } : {}) }, { pos: 1, color: b }], ...(opacity === undefined ? {} : { opacity }) });
  const field = (strokes: Partial<Strokes> = {}, extra: Partial<NodeInput> = {}): NodeInput =>
    ({ type: "FRAME", id: "2:1", name: "Input", tokens: { strokes: "Line" }, strokes: { ...(strokes.paints ? {} : { colors: ["#2a2a30"] }), ...(strokes.weights ? {} : { weight: 1 }), align: "inside", ...strokes }, ...extra });
  const box = (extra: Partial<NodeInput> = {}, kids: NodeInput[] = []): NodeInput => ({ type: "FRAME", id: "3:1", name: "Group", children: kids, ...extra });
  const words = (extra: Partial<NodeInput> = {}): NodeInput => ({ type: "TEXT", id: "2:1", name: "Label", text: "Hello", font: { family: "Inter", size: 14, color: "#2a2a30" }, fills: [solid("#2a2a30", "Line")], tokens: { fills: "Line" }, ...extra });
  const parts = (extra: Partial<NodeInput>): NodeInput => ({ type: "TEXT", id: "2:1", name: "Label", font: { family: "Inter", size: 14, color: "#2a2a30" }, ...extra });
  // "pair": a token pair is reported; "mix": the kit's variables are counted
  const go = (n: NodeInput): string => {
    const title: NodeInput = { type: "TEXT", id: "9:1", name: "Title", text: "Log", font: { family: "Inter", size: 14, color: "#ffffff" }, tokens: { fills: "Main" } };
    const r = crossCheck({ variables: vars, screens: [{ label: "S", doc: screenExport([{ type: "FRAME", id: "1:1", name: "S", resolvedModes: { Theme: "Dark", Kit: "Light", Show: "Off" }, tokens: { fills: "Page" }, fills: [solid("#121319", "Page")], children: [title, n] }], { screen: "S" }) }] });
    const pair = r.findings.find((f) => f.code === "token-pair-contrast")?.tokenPairs?.map((p) => p.fg).join();
    return [...(pair ? [`pair ${pair}`] : []), ...(has(r, "mixed-mode-bindings") ? ["mix"] : [])].join(", ") || "none";
  };
  const is = (what: string, n: NodeInput, want: string): void => { const got = go(n); ok(`[invisible] ${what} (${got})`, got === want); };
  const all = "pair Line, mix";

  is("a border that shows", field(), all);
  is("…on a layer at opacity 0", field({}, { opacity: 0 }), "none");
  is("…on one at 5%", field({}, { opacity: 0.05 }), all);
  is("…in a layer at opacity 0", box({ opacity: 0 }, [field()]), "none");
  is("…two layers in", box({ opacity: 0 }, [box({ id: "3:2" }, [field()])]), "none");
  is("…in one at 5%", box({ opacity: 0.05 }, [field()]), all);
  is("…hidden", field({}, { hidden: true }), "none");
  is("…in a hidden layer", box({ hidden: true }, [field()]), "none");
  is("…its colour fully transparent", field({ colors: ["#2a2a3000"] }), "none");
  is("…its colour at 5%", field({ colors: ["#2a2a300d"] }), all);
  is("…without a width", field({ weight: 0 }), "none");
  is("…without a width on any side", field({ weights: { top: 0, right: 0, bottom: 0, left: 0 } }), "none");
  is("…with one on one side only", field({ weights: { top: 0, right: 0, bottom: 1, left: 0 } }), all);
  is("…a hair wide", field({ weight: 0.1 }), all);
  is("…its variable transparent in every mode", field({ colors: ["#2a2a3000"] }, { tokens: { strokes: "Never" } }), "none");
  is("…through another variable", field({ colors: ["#2a2a3000"] }, { tokens: { strokes: "ViaNever" } }), "none");
  // (the mode is what hides it: which mode it is in still counts, and no pair is drawn)
  is("…its variable transparent in this mode only", field({ colors: ["#2a2a3000"] }, { tokens: { strokes: "OnlyDark" } }), "mix");
  is("…on a layer whose opacity a variable makes 0 in this mode only", field({}, { opacity: 0, tokens: { strokes: "Line", opacity: "Fade" } }), "mix");
  is("…or in every mode", field({}, { opacity: 0, tokens: { strokes: "Line", opacity: "Gone" } }), "none");

  // a gradient, a stack of paints
  is("a gradient border whose colours are fully transparent", field({ paints: [grad("#2a2a3000", "#2a2a3000", "Line")] }), "none");
  is("…or that is at opacity 0", field({ paints: [grad("#2a2a30", "#2a2a30", "Line", 0)] }), "none");
  is("…or at 5%", field({ paints: [grad("#2a2a30", "#2a2a30", "Line", 0.05)] }), all);
  is("a transparent bound border under a raw one", field({ colors: ["#2a2a3000", "#eeeeee"] }), "none");
  is("a bound border under an opaque raw one", field({ colors: ["#2a2a30", "#eeeeee"] }), "none");
  is("…under a see-through one", field({ colors: ["#2a2a30", "#eeeeee40"] }), all);
  is("…over it, it is one", field({ colors: ["#eeeeee", "#2a2a30"] }), all);
  is("two bound borders: the one on top is the pair", field({ colors: ["#eeeeee", "#2a2a30"] }, { tokens: { strokes: ["Bright", "Line"] } }), all);
  is("…not the one under it", field({ colors: ["#2a2a30", "#eeeeee"] }, { tokens: { strokes: ["Line", "Bright"] } }), "mix");
  is("…nor a transparent one on top of it", field({ colors: ["#2a2a30", "#eeeeee00"] }, { tokens: { strokes: ["Line", "Bright"] } }), all);
  is("one variable on two paints", field({ colors: ["#2a2a30", "#2a2a30"] }, { tokens: { strokes: ["Line", "Line"] } }), all);

  // fills
  const filled = (...fills: Fills): NodeInput => box({ fills });
  is("a fill that shows", filled(solid("#2a2a30", "Line")), "mix");
  is("…fully transparent", filled(solid("#2a2a3000", "Line")), "none");
  is("…fully transparent, named on the layer too", { ...filled(solid("#2a2a3000", "Line")), tokens: { fills: "Line" } }, "none");
  is("…named on the layer only", { ...filled(solid("#2a2a3000")), tokens: { fills: "Line" } }, "none");
  is("…at 5%", { ...filled(solid("#2a2a300d", "Line")), tokens: { fills: "Line" } }, "mix");
  is("…on a layer at opacity 0", { ...filled(solid("#2a2a30", "Line")), opacity: 0 }, "none");
  is("…beside a transparent one", { ...filled(solid("#eeeeee00", "Bright"), solid("#2a2a30", "Line")), tokens: { fills: ["Bright", "Line"] } }, "mix");
  is("…under an opaque raw one", { ...filled(solid("#2a2a30", "Line"), solid("#eeeeee")), tokens: { fills: "Line" } }, "none");
  is("…under a see-through one", { ...filled(solid("#2a2a30", "Line"), solid("#eeeeee40")), tokens: { fills: "Line" } }, "mix");
  is("…under a blended one", filled(solid("#2a2a30", "Line"), { ...solid("#eeeeee"), blend: "multiply" }), "mix");
  is("a gradient's stops, at opacity 0", filled(grad("#2a2a30", "#eeeeee", "Line", 0)), "none");
  is("…in a layer whose variable is transparent in this mode only", { ...filled(solid("#2a2a3000", "OnlyDark")), tokens: { fills: "OnlyDark" } }, "mix");
  // …one that hides nothing of what is under it, nor marks a control's edge
  is("a border on a control with a fully transparent gradient", field({}, { fills: [grad("#ffffff00", "#ffffff00")] }), all);
  is("…with one that shows it is not known", field({}, { fills: [grad("#ffffff80", "#ffffff00")] }), "mix");
  is("a text on a fully transparent gradient", { ...filled(grad("#ffffff00", "#ffffff00")), children: [words()] }, all);

  // texts
  is("a text that shows", words(), all);
  is("…at opacity 0", words({ opacity: 0 }), "none");
  is("…at 5%", words({ opacity: 0.05 }), all);
  is("…in a layer at opacity 0", box({ opacity: 0 }, [words()]), "none");
  is("…fully transparent", words({ font: { family: "Inter", size: 14, color: "#2a2a3000" }, fills: [solid("#2a2a3000", "Line")] }), "none");
  is("…of spaces", words({ text: " \u00a0 " }), "none");
  is("…with its one bound part transparent", parts({ text: "ab", runs: [{ text: "a", font: { size: 14, color: "#2a2a3000" }, tokens: { fills: "Line" } }, { text: "b", font: { size: 14, color: "#ffffff" } }] }), "none");
  is("…with its one bound part spaces", parts({ text: "  b", runs: [{ text: "  ", font: { size: 14, color: "#2a2a30" }, tokens: { fills: "Line" } }, { text: "b", font: { size: 14, color: "#ffffff" } }] }), "none");
  is("…with a bound paint under an opaque one in a part", parts({ text: "ab", runs: [{ text: "a", font: { size: 14 }, fills: [solid("#2a2a30", "Line"), solid("#ffffff")] }, { text: "b", font: { size: 14, color: "#ffffff" } }] }), "none");
  is("…with its one bound part shown", parts({ text: "ab", runs: [{ text: "a", font: { size: 14, color: "#2a2a30" }, tokens: { fills: "Line" } }, { text: "b", font: { size: 14, color: "#ffffff" } }] }), all);

  // …a border the export states nothing of
  const bare = ({ strokes: _none, ...n }: NodeInput): NodeInput => n;
  is("a border without a paint or a width", bare(field()), "none");
  // …and one drawn in another colour than its variable has here: it shows all the same
  is("a border in another colour than its variable's", field({ colors: ["#eeeeee"] }), all);
  is("a border without a width in this mode only", bare(field({}, { tokens: { strokes: "Line", strokeWeight: "Fade" } })), "mix");
  is("…or in every mode", bare(field({}, { tokens: { strokes: "Line", strokeWeight: "Gone" } })), "none");
  // …in a layer pinned to another mode, where the raw paint under it is the variable's colour in the page's mode
  const pinned = (colors: string[], extra: Partial<NodeInput> = {}): NodeInput => field({ colors }, { variableModes: { Kit: "Dark" }, ...extra });
  ok("[invisible] a bound border over a raw one, in a layer pinned to the other mode, still counts", go(pinned(["#2a2a30", "#d0d0d8"])).includes("mix"));
  ok("[invisible] …and under the raw one it does not", go(pinned(["#d0d0d8", "#2a2a30"])) === "none");

  // ---- what the screen uses: a variable only unseen paint binds is no use of it (as on a hidden layer), one that shows somewhere is
  const lib = tokens({ collections: [{ name: "DS", key: "z", modes: ["Light"], default: "Light" }], variables: [
    { name: "Line", collection: "DS", key: "z1", type: "COLOR", values: { Light: "#ff0000" } }, { name: "Never", collection: "DS", key: "z2", type: "COLOR", values: { Light: "#ff0000" } },
    { name: "Gap", collection: "DS", key: "z3", type: "FLOAT", values: { Light: 9 } }, { name: "Gone", collection: "DS", key: "z4", type: "FLOAT", values: { Light: 2 } }] });
  const gap = tokens({ collections: vars.collections ?? [], variables: [...(vars.variables ?? []), { name: "Gap", collection: "Kit", key: "b6", type: "FLOAT", values: { Light: 4, Dark: 4 } }] });
  // the blockers, the names said to be missing, and the fonts
  const uses = (...nodes: NodeInput[]): string => {
    const r = crossCheck({ variables: gap, tokens: lib, stylesText: { styles: [{ name: "Body", font: "Inter" }] }, screens: [{ label: "S", vars: gap, doc: screenExport([{ type: "FRAME", id: "1:1", name: "S", resolvedModes: { Theme: "Dark", Kit: "Light", Show: "Off" }, children: nodes }], { screen: "S" }) }] });
    const missing = r.findings.flatMap((f) => (["token-absent-from-design-system", "unresolvable-token"].includes(f.code) ? (f.tokens ?? []).map((t) => (typeof t === "string" ? t : "name" in t ? String(t.name) : "")) : []));
    return [...r.findings.filter((f) => f.severity === "blocker" && f.code === "token-name-collision").map((f) => String(f.token)), ...missing.map((m) => `no ${m}`), ...(has(r, "font-not-in-design-system") ? ["font"] : []), ...(has(r, "text-style-absent") ? ["style"] : [])].join(", ") || "none";
  };
  const used = (what: string, nodes: NodeInput[], want: string): void => { const got = uses(...nodes); ok(`[used] ${what} (${got})`, got === want); };
  const seenLine: NodeInput = { ...field(), id: "4:1" };
  used("a border that shows uses its variable", [field()], "Line");
  for (const [what, n] of [["on a layer at opacity 0", field({}, { opacity: 0 })], ["fully transparent", field({ colors: ["#2a2a3000"] })], ["under an opaque one", field({ colors: ["#2a2a30", "#eeeeee"] })],
    ["without a paint or a width", bare(field())], ["a fill in a layer at opacity 0", box({ opacity: 0 }, [{ ...filled(solid("#2a2a30", "Line")), id: "3:2" }])], ["a fully transparent fill", { ...filled(solid("#2a2a3000", "Line")), tokens: { fills: "Line" } }],
    ["a gradient at opacity 0", filled(grad("#2a2a30", "#eeeeee", "Line", 0))], ["a text at opacity 0", words({ opacity: 0 })], ["a shadow at opacity 0", box({ opacity: 0, effects: [{ type: "drop_shadow", color: "#2a2a30", offset: { x: 0, y: 1 }, radius: 2, tokens: { color: "Line" } }] })]] as Array<[string, NodeInput]>) {
    used(`…${what}: no use`, [n], "none");
    used(`…${what}, and shown elsewhere: one`, [n, seenLine], "Line");
  }
  used("…at 5%: one", [field({}, { opacity: 0.05 })], "Line");
  used("…a gradient that shows: one", [filled(grad("#2a2a30", "#eeeeee", "Line"))], "Line");
  used("…a spacing on a layer at opacity 0 takes its room: one", [box({ opacity: 0, tokens: { itemSpacing: "Gap" } })], "Gap");
  // (the design system's value would show it)
  used("…a border its own variable makes transparent", [field({ colors: ["#2a2a3000"] }, { tokens: { strokes: "Never" } })], "Never");
  used("…or without a width", [bare(field({}, { tokens: { strokeWeight: "Gone" } }))], "Gone");
  used("a name no library has, on unseen paint", [field({}, { opacity: 0, tokens: { strokes: "Lost" } }), filled(solid("#11223300", "Bright"))], "none");
  used("…on paint that shows", [field({}, { tokens: { strokes: "Lost" } }), filled(solid("#eeeeee", "Bright"))], "no Bright, no Lost");
  const serif = (extra: Partial<NodeInput>): NodeInput => ({ type: "TEXT", id: "5:1", name: "Note", text: "Hi", font: { family: "Slab", size: 14, color: "#112233" }, styles: { text: "Odd" }, ...extra });
  used("the font and style of a text that shows, however faint", [serif({ opacity: 0.05 })], "font, style");
  used("…of one that does not", [serif({ opacity: 0 }), serif({ text: " " }), serif({ font: { family: "Slab", size: 14, color: "#11223300" } })], "none");
}

// ---------------------------------------------------------------- two variables of one name, and paint that is switched off in Figma (#506)
console.log("cross-check — a border drawn in the clashing value stays a blocker, a paint that is switched off is no use:");
{
  const colour = (name: string, key: string, collection: string, value: string) => ({ name, key, collection, type: "COLOR" as const, values: { Light: value } });
  const coll = (name: string, key: string) => ({ name, key, modes: ["Light"], default: "Light" });
  const white = colour("White", "w", "A", "#ffffff");
  const page = (vars: ReturnType<typeof tokens>, ds: ReturnType<typeof tokens>, child: NodeInput) => crossCheck({ variables: vars, tokens: ds, screens: [{ label: "S", vars, doc: screenExport([{ type: "FRAME", id: "1:1", name: "S", resolvedModes: { A: "Light", B: "Light" }, box: { w: 300, h: 300 }, fills: [{ type: "solid", color: "#ffffff", tokens: { color: "White" } }], tokens: { fills: "White" }, children: [child] }], { screen: "S" }) }] });
  // two variables named the same: the first is the design system's, the second is not
  const twins = tokens({ collections: [coll("A", "ca"), coll("B", "cb")], variables: [white, colour("Line", "a1", "A", "#112233"), colour("Line", "b1", "B", "#eeeeee")] });
  const ds = tokens({ collections: [coll("A", "ca")], variables: [white, colour("Line", "a1", "A", "#112233")] });
  for (const drawn of ["#eeeeee", "#112233"]) {
    const r = page(twins, ds, { type: "FRAME", id: "2:1", name: "Input", tokens: { strokes: "Line" }, strokes: { colors: [drawn], weight: 1, align: "inside" } });
    ok(`[clash] two variables of one name, a border drawn in ${drawn}: a blocker (${sev(r, "token-name-collision")})`, sev(r, "token-name-collision") === "blocker");
  }
  const old = page(ds, ds, { type: "FRAME", id: "2:1", name: "Input", tokens: { strokes: "White" }, strokes: { colors: ["#f0f0f0"], weight: 1, align: "inside" } });
  ok("[clash] a border whose variable had another value when it was drawn keeps its token pair", has(old, "token-pair-contrast"));

  // through the plugin's own serializer: what the export says of a paint that is switched off, and of one that shows
  const { api, scene } = world();
  scene.variables.v_line = { ...must(scene.variables.v_primary, "v_primary"), id: "v_line", name: "Line", key: "l1" };
  const paint = (more: Record<string, unknown> = {}) => ({ type: "SOLID", visible: true, opacity: 1, color: { r: 238 / 255, g: 238 / 255, b: 238 / 255 }, boundVariables: { color: { type: "VARIABLE_ALIAS", id: "v_line" } }, ...more });
  const vars = tokens({ collections: [coll("A", "ca")], variables: [white, colour("Line", "l1", "A", "#eeeeee")] });
  const lib = tokens({ collections: [coll("A", "ca")], variables: [white, colour("Line", "l1", "A", "#112233")] });
  const texted: NodeInput = { type: "TEXT", id: "2:2", name: "Label", text: "Hello", font: { family: "Inter", size: 14, color: "#ffffff" }, fills: [{ type: "solid", color: "#ffffff", tokens: { color: "White" } }], tokens: { fills: "White" } };
  const layer = async (key: "fills" | "strokes", paints: Array<ReturnType<typeof paint>>): Promise<string> => {
    const n = await api.serialize({ type: "FRAME", id: "2:1", name: "Input", visible: true, width: 100, height: 40, layoutMode: "NONE", children: [], strokeWeight: 1, [key]: paints, boundVariables: { [key]: paints.map((p) => p.boundVariables.color) } }, 0, false);
    const r = page(vars, lib, key === "fills" ? { ...n, children: [texted] } : n);
    const pairs = r.findings.filter((f) => f.code === "token-pair-contrast").flatMap((f) => f.tokenPairs ?? []).filter((p) => p.fg === "Line" || p.bg === "Line");
    return [...(pairs.length ? ["pair"] : []), ...(sev(r, "token-name-collision") === "blocker" ? ["blocker"] : [])].join(", ") || "none";
  };
  for (const key of ["strokes", "fills"] as const) {
    const on = await layer(key, [paint()]), off = await layer(key, [paint({ visible: false })]), none = await layer(key, [paint({ opacity: 0 })]);
    ok(`[serialized] a bound paint in ${key} that shows (${on})`, on === "pair, blocker");
    ok(`[serialized] …switched off in Figma (${off})`, off === "none");
    ok(`[serialized] …at 0% (${none})`, none === "none");
  }
}

report();

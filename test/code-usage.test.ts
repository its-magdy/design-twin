// Offline tests for design-to-code/code-usage.ts — an instance's props, translated through its map entry, nothing guessed.
//   bun test/code-usage.test.ts
import { codeUsageOf, figmaUsageOf } from "../design-to-code/code-usage.ts";
import { check, report } from "./assert.ts";
import { matchByNameAndSignature, nameVerdict } from "../design-to-code/component-match.ts";
import { catalog, component } from "./fixtures.ts";
import type { CodeUsageWarningCode, ComponentPropDef, MapEntry, PropMap } from "../design-to-code/types.ts";

const entry = (over: Partial<MapEntry> = {}): MapEntry => ({ figma: { name: "Button", key: "K" }, code: { module: "@/ui/Button", export: "Button" }, status: "active", ...over });
const codes = (r: { warnings: Array<{ code: CodeUsageWarningCode }> }): string[] => r.warnings.map((w) => w.code);

console.log("the translation:");
{
  const r = codeUsageOf(entry({
    props: {
      Variant: { kind: "enum", codeProp: "variant", values: { Primary: "primary", Ghost: "ghost" } },
      Disabled: { kind: "boolean", codeProp: "disabled" },
      Label: { kind: "string", codeProp: "children" },
      Icon: { kind: "instance", slot: "icon" },
    },
  }), { props: { Variant: "Primary", Disabled: true, Label: "Save", Icon: "12:34" } });
  check("module, export, status, translated props and slots",
    r.usage?.module === "@/ui/Button" && r.usage.export === "Button" && r.usage.status === "active"
    && JSON.stringify(r.usage.props) === JSON.stringify({ variant: "primary", disabled: true, children: "Save" })
    && JSON.stringify(r.usage.slots) === JSON.stringify({ icon: "12:34" }) && r.warnings.length === 0);
}
{
  const p: MapEntry["props"] = { "Size#1:2": { kind: "enum", codeProp: "size", values: { Large: "lg" } } };
  check("a map key with Figma's #id suffix matches the export's stripped name", codeUsageOf(entry({ props: p }), { props: { Size: "Large" } }).usage?.props.size === "lg");
  check("a variant axis is read when the instance exported no props", codeUsageOf(entry({ props: p }), { variant: { Size: "Large" } }).usage?.props.size === "lg");
}
{
  const r = codeUsageOf(entry({ props: { Size: { kind: "enum", codeProp: "size", values: { Medium: "md", Large: "lg" }, default: "Medium", omitDefault: true }, On: { kind: "boolean", codeProp: "on", default: false, omitDefault: true } } }), { props: { Size: "Medium", On: false } });
  check("omitDefault compares the Figma value and leaves the default out", Object.keys(r.usage?.props ?? { x: 1 }).length === 0 && r.warnings.length === 0);
  const s = codeUsageOf(entry({ props: { Size: { kind: "enum", codeProp: "size", values: { Medium: "md" }, default: "Medium" } } }), { props: { Size: "Medium" } });
  check("a default without omitDefault is written", s.usage?.props.size === "md");
  const n = codeUsageOf(entry({ props: { Tone: { kind: "enum", codeProp: "tone", values: { None: null } } } }), { props: { Tone: "None" } });
  check("a null value table entry means no code prop, without a warning", n.usage?.props.tone === undefined && n.warnings.length === 0);
}

console.log("nothing guessed:");
{
  const r = codeUsageOf(entry({ props: { Variant: { kind: "enum", codeProp: "variant", values: { Primary: "primary" } } } }), { props: { Variant: "Ghost" } });
  check("an enum option with no mapping is left out and warned about", r.usage?.props.variant === undefined && codes(r).join() === "unmapped-variant-value" && r.warnings[0]?.prop === "Variant");
  const none = codeUsageOf(entry({ props: { Variant: { kind: "enum", codeProp: "variant" } } }), { props: { Variant: "Ghost" } });
  check("an enum with no values table is not an identity mapping", none.usage?.props.variant === undefined && codes(none).join() === "unmapped-variant-value");
  const proto = codeUsageOf(entry({ props: { Variant: { kind: "enum", codeProp: "variant", values: { Primary: "primary" } } } }), { props: { Variant: "constructor" } });
  check("an option named like an Object.prototype member is unmapped too", proto.usage?.props.variant === undefined && codes(proto).join() === "unmapped-variant-value");
}
check("a Figma prop the entry does not map is warned about", codes(codeUsageOf(entry(), { props: { Extra: "x" } })).join() === "uncovered-prop");
check("a value of the wrong type is warned about", codes(codeUsageOf(entry({ props: { D: { kind: "boolean", codeProp: "d" } } }), { props: { D: "yes" } })).join() === "prop-value-mismatch");
{
  const p: MapEntry["props"] = { Title: { kind: "string", codeProp: "children" }, Label: { kind: "string", codeProp: "children" } };
  const r = codeUsageOf(entry({ props: p }), { props: { Title: "A", Label: "B" } });
  check("two Figma props with different values for one code prop: neither is picked", r.usage?.props.children === undefined && codes(r).join() === "conflicting-code-prop");
  check("the same value through both is not a conflict", codeUsageOf(entry({ props: p }), { props: { Title: "A", Label: "A" } }).usage?.props.children === "A");
}
{
  const r = codeUsageOf(entry({ props: { "S#1:1": { kind: "string", codeProp: "a" }, "S#2:2": { kind: "string", codeProp: "b" } } }), { props: { S: "x" } });
  check("two map keys with one base name are not translated", Object.keys(r.usage?.props ?? { x: 1 }).length === 0 && codes(r).join() === "ambiguous-prop");
}
{
  const r = codeUsageOf(entry({ props: { State: { kind: "string", codeProp: "state" }, "State#4:0": { kind: "string", codeProp: "caption" } } }), { variant: { State: "On" }, props: { State: "On", "State#4:0": "Ready" } });
  check("two properties of one name, each mapped by its whole key, are both translated", r.usage?.props.state === "On" && r.usage.props.caption === "Ready" && codes(r).length === 0);
}
{
  const small: MapEntry["variantOverrides"] = [{ when: { Size: "Small" }, code: { module: "@/small", export: "SmallChip" } }];
  const r = codeUsageOf(entry({ variantOverrides: small, props: { Size: { kind: "string", codeProp: "size" }, "Size#2:0": { kind: "boolean", codeProp: "sized" } } }), { props: { Size: "Small", "Size#2:0": true } });
  check("an override on a variant axis holds beside another property of its name", r.usage?.module === "@/small");
  const both = (when: Record<string, string>) => codeUsageOf(entry({ variantOverrides: [{ when, code: { module: "@/ready", export: "Ready" } }] }), { props: { Status: "Off", "Status#2:0": "Ready" } }).usage?.module;
  check("an override with a condition on each holds only when both do, in any order",
    both({ Status: "On", "Status#2:0": "Ready" }) === "@/ui/Button" && both({ "Status#2:0": "Ready", Status: "On" }) === "@/ui/Button" && both({ Status: "Off", "Status#2:0": "Ready" }) === "@/ready");
}
{
  const p: MapEntry["props"] = { A: { kind: "instance", slot: "icon" }, B: { kind: "instance", slot: "icon" } };
  const r = codeUsageOf(entry({ props: p }), { props: { A: "1:1", B: "2:2" } });
  check("two swaps with different components for one slot: neither is picked", r.usage?.slots.icon === undefined && codes(r).join() === "conflicting-code-prop");
  check("the same component through both is not a conflict", codeUsageOf(entry({ props: p }), { props: { A: "1:1", B: "1:1" } }).usage?.slots.icon === "1:1");
  const over: MapEntry["variantOverrides"] = [{ when: { S: "x" }, code: { module: "o", export: "O" } }];
  const amb = codeUsageOf(entry({ variantOverrides: over }), { props: { "S#1:1": "y", "S#2:2": "x" } });
  check("an override does not hold on an instance prop that is ambiguous", amb.usage?.module === "@/ui/Button" && codes(amb).join() === "ambiguous-prop");
}
check("an instance prop with no slot and no codeProp is warned about", codes(codeUsageOf(entry({ props: { I: { kind: "instance" } } }), { props: { I: "1:1" } })).join() === "no-slot-name");

{
  // two sets of one name with the same axis; only one has the instance's second property of that name
  const set = (id: string, more: Record<string, ComponentPropDef>) => component({ id, key: "k" + id, name: "Toggle", type: "COMPONENT_SET", props: { Status: { key: "Status", type: "VARIANT", options: ["On", "Off"] }, ...more } });
  const inst = { nodeId: "1:2", layer: "Toggle", name: "Toggle", remote: false, variant: { Status: "On" }, props: { Status: "On", "Status#2:0": "Ready" } };
  const row = matchByNameAndSignature([inst], catalog([set("9:1", {}), set("9:2", { "Status#2:0": { key: "Status#2:0", type: "TEXT" } })])).rows[0];
  check("a variant axis is no stand-in for a text property of its name", row?.match?.id === "9:2" && nameVerdict(row).status === "matched");
}

console.log("the code target:");
{
  const stub = codeUsageOf(entry({ code: { module: "TODO: import path", export: "Button" }, status: "needs-review" }), { props: {} });
  check("a TODO module gives no usage and says so", stub.usage === null && codes(stub).join() === "no-code-target");
  check("needs-review is carried, so the row shows nobody confirmed it", codeUsageOf(entry({ status: "needs-review" }), {}).usage?.status === "needs-review");
  check("per-platform targets are carried", codeUsageOf(entry({ code: { module: "m", export: "E", targets: { web: { module: "w" } } } }), {}).usage?.targets?.web?.module === "w");
}
{
  const over: MapEntry["variantOverrides"] = [{ when: { Type: "Danger" }, code: { module: "@/ui/Danger", export: "Danger" } }];
  const hit = codeUsageOf(entry({ variantOverrides: over, props: { Type: { kind: "enum", codeProp: "type", values: { Danger: "danger" } } } }), { props: { Type: "Danger" } });
  check("a variantOverride whose when holds names the target", hit.usage?.module === "@/ui/Danger" && hit.usage.export === "Danger");
  check("one that does not hold leaves the entry's target", codeUsageOf(entry({ variantOverrides: over, props: { Type: { kind: "enum", codeProp: "type", values: { Plain: "plain" } } } }), { props: { Type: "Plain" } }).usage?.module === "@/ui/Button");
  check("an empty when holds for nobody", codeUsageOf(entry({ variantOverrides: [{ when: {}, code: { module: "x", export: "X" } }] }), {}).usage?.module === "@/ui/Button");
  const tie: MapEntry["variantOverrides"] = [{ when: { A: "1" }, code: { module: "a", export: "A" } }, { when: { B: "2" }, code: { module: "b", export: "B" } }];
  const r = codeUsageOf(entry({ variantOverrides: tie, props: { A: { kind: "enum", codeProp: "a", values: { 1: "one" } }, B: { kind: "enum", codeProp: "b", values: { 2: "two" } } } }), { props: { A: "1", B: "2" } });
  check("overrides that hold with different targets are a tie, not a pick", r.usage === null && codes(r).join() === "ambiguous-variant-override");
}

console.log("the round trip (codeUsageOf, then figmaUsageOf):");
{
  // Figma values → code props (the read direction) → Figma values again (the write direction): where the translation loses
  // nothing, the same values come back; an absent code prop reads back only as the one option written as none.
  const back = (e: MapEntry, figma: Record<string, string | boolean>): Record<string, string | boolean> => {
    const code = codeUsageOf(e, { props: figma }).usage?.props ?? {};
    return { ...figmaUsageOf(e, code).props };
  };
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const kept = entry({ props: { Variant: { kind: "enum", codeProp: "variant", values: { Primary: "primary", Ghost: null }, default: "Primary", omitDefault: false } } });
  check("a default the map writes out (omitDefault false): an absent code prop is the null option, never the default",
    same(back(kept, { Variant: "Ghost" }), { Variant: "Ghost" }) && same(back(kept, { Variant: "Primary" }), { Variant: "Primary" }));
  const omitted = entry({ props: { Size: { kind: "enum", codeProp: "size", values: { Small: "sm", Medium: "md", Large: "lg" }, default: "Medium", omitDefault: true } } });
  check("an omitted default (omitDefault true): absent reads back as the default, a written option as itself",
    same(back(omitted, { Size: "Medium" }), { Size: "Medium" }) && same(back(omitted, { Size: "Large" }), { Size: "Large" }));
  const written = entry({ props: { Size: { kind: "enum", codeProp: "size", values: { Small: "sm", Medium: "md" }, default: "Medium" } } });
  const absent = figmaUsageOf(written, {});
  check("a default the map writes out and no null option: an absent code prop is left out (the component's default shows), not warned",
    same(back(written, { Size: "Small" }), { Size: "Small" }) && same({ ...absent.props }, {}) && absent.warnings.length === 0);
  const two = figmaUsageOf(entry({ props: { Tone: { kind: "enum", codeProp: "tone", values: { Plain: null, Soft: "soft", Base: "base" }, default: "Base", omitDefault: true } } }), {});
  check("an absent code prop several options stand for (a null one and an omitted default): left out, warned",
    two.props.Tone === undefined && two.warnings.some((w) => w.code === "ambiguous-variant-value" && w.prop === "Tone"));
  const bool = entry({ props: { On: { kind: "boolean", codeProp: "on", default: false, omitDefault: true } } });
  check("a boolean whose default is omitted: both values come back",
    same(back(bool, { On: false }), { On: false }) && same(back(bool, { On: true }), { On: true }));
  const boolKept = entry({ props: { On: { kind: "boolean", codeProp: "on", default: false } } });
  check("a boolean the map writes out: both values come back; absent is left out, not the default",
    same(back(boolKept, { On: false }), { On: false }) && same(back(boolKept, { On: true }), { On: true }) && figmaUsageOf(boolKept, {}).props.On === undefined);
}

console.log("two properties of one name, written to Figma (figmaUsageOf):");
{
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const axis: PropMap = { kind: "enum", codeProp: "state", values: { On: "on", Off: "off" } };
  const caption: PropMap = { kind: "string", codeProp: "caption" };
  const code = { state: "on", caption: "Ready" };
  const pair = entry({ props: { State: axis, "State#4:0": caption } });
  const r = figmaUsageOf(pair, code);
  check("a variant axis and a text of its name: each is written under its own key, nothing warned", same(r.props, { State: "On", "State#4:0": "Ready" }) && r.warnings.length === 0);
  check("…in either order in the map", same(figmaUsageOf(entry({ props: { "State#4:0": caption, State: axis } }), code).props, { "State#4:0": "Ready", State: "On" }));
  const read = codeUsageOf(pair, { props: { State: "Off", "State#4:0": "Idle" } }).usage?.props ?? {};
  check("…and what the read direction gave comes back", same(figmaUsageOf(pair, read).props, { State: "Off", "State#4:0": "Idle" }));
  const bad = figmaUsageOf(pair, { state: "broken", caption: true });
  check("a value that cannot be written is warned under its own key", same(bad.props, {}) && same(bad.warnings.map((w) => [w.code, w.prop]), [["unmapped-variant-value", "State"], ["prop-value-mismatch", "State#4:0"]]));

  // two texts: Figma's own key of the first has an id the export strips, and Figma refuses a bare name two properties have
  const texts = figmaUsageOf(entry({ props: { Label: { kind: "string", codeProp: "label" }, "Label#2:0": { kind: "string", codeProp: "hint" } } }), { label: "Name", hint: "Required" });
  check("two texts: the one with its whole key is written, the bare one is left out and named", same(texts.props, { "Label#2:0": "Required" }) && codes(texts).join() === "ambiguous-prop" && texts.warnings[0]?.message.endsWith("'Label' not written") === true);
  check("two whole keys: both written", same(figmaUsageOf(entry({ props: { "Label#1:0": { kind: "string", codeProp: "label" }, "Label#2:0": { kind: "string", codeProp: "hint" } } }), { label: "Name", hint: "Required" }).props, { "Label#1:0": "Name", "Label#2:0": "Required" }));
  const odd = figmaUsageOf(entry({ props: { "S#1": axis, "S#2": caption } }), code);
  check("keys that are no whole Figma keys: neither is written, warned once", same(odd.props, {}) && codes(odd).join() === "ambiguous-prop");

  // one of the pair in the map: never written onto the other
  check("only the text's whole key in the map: never written under the axis's name", same(figmaUsageOf(entry({ props: { "State#4:0": caption } }), { caption: "On" }).props, { "State#4:0": "On" }));
  check("only the axis in the map: only the axis is written", same(figmaUsageOf(entry({ props: { State: axis } }), code).props, { State: "On" }));
  check("no clash: bare names as before, an axis mapped with an id too", same(figmaUsageOf(entry({ props: { "State#1:0": axis, Caption: caption } }), code).props, { State: "On", Caption: "Ready" }));

  const over = (props: MapEntry["props"], when: Record<string, string>) => figmaUsageOf(entry({ ...(props ? { props } : {}), variantOverrides: [{ when, code: { module: "@/ui/Live", export: "Live" } }] }), {}, undefined, "Live");
  check("a variantOverride with a condition on each writes both", same(over(pair.props, { State: "On", "State#4:0": "Ready" }).props, { State: "On", "State#4:0": "Ready" }) && same(over(undefined, { State: "On", "State#4:0": "Ready" }).props, { State: "On", "State#4:0": "Ready" }));
  const own = (when: Record<string, string>) => figmaUsageOf(entry({ props: { "State#4:0": caption }, variantOverrides: [{ when, code: { module: "@/ui/Live", export: "Live" } }] }), { caption: "Ready" }, undefined, "Live");
  check("a variantOverride's bare name never beats what the code passed for the whole key: warned", same(own({ State: "Idle" }).props, { "State#4:0": "Ready" }) && codes(own({ State: "Idle" })).join() === "conflicting-code-prop");
  check("…the same value is no conflict, and is written once", same(own({ State: "Ready" }).props, { "State#4:0": "Ready" }) && codes(own({ State: "Ready" })).length === 0);
  const bare = (props: MapEntry["props"], when: Record<string, string>) => figmaUsageOf(entry({ ...(props ? { props } : {}), variantOverrides: [{ when, code: { module: "@/ui/Live", export: "Live" } }] }), code, undefined, "Live");
  const spelled = [bare({ State: caption }, { "State#4:0": "Idle" }), bare({ State: axis }, { "State#4:0": "Off" })];
  check("…nor does its whole key beat what the code passed for the bare name: warned", same(spelled.map((x) => x.props), [{ State: "Ready" }, { State: "On" }]) && spelled.every((x) => codes(x).join() === "conflicting-code-prop"));
  check("…but a variantOverride that names both properties writes the one the map does not have", same(bare({ State: axis }, { State: "On", "State#4:0": "Idle" }).props, { State: "On", "State#4:0": "Idle" }) && same(bare({ "State#4:0": caption }, { State: "On", "State#4:0": "Ready" }).props, { "State#4:0": "Ready", State: "On" }));
  check("a name that holds a '#' itself is told apart too", same(figmaUsageOf(entry({ props: { State: axis, "State#Note#4:0": caption } }), code).props, { State: "On", "State#Note#4:0": "Ready" }));
  check("a variantOverride on a property that cannot be told apart writes nothing", same(over({ Label: caption, "Label#2:0": { kind: "string", codeProp: "hint" } }, { Label: "x" }).props, {}));
}

report();

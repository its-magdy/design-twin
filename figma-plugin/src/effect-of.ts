// A shadow or a blur of a spec (bridge/src/tree-spec.ts EffectSpec, the read's effect fields) as Figma's Effect, bound to
// the variables its `tokens` name. One module for every write that sets effects: an effect style's (sources.ts setStyle,
// creates.ts createStyles), a tree spec node's (tree.ts) and a patch's (patch.ts, a keyed re-send's too).
import { parseHexColor } from "../../bridge/src/hex-color.ts";
import type { EffectSpec } from "../../bridge/src/tree-spec.ts";
import type { Use } from "./tree-refs";

/** `e` as Figma's Effect: visible, normal blend, a plain (not progressive) blur; no variable bound. */
export function effectOf(e: EffectSpec): Effect {
  if (!("color" in e)) return { type: e.type === "layer_blur" ? "LAYER_BLUR" : "BACKGROUND_BLUR", blurType: "NORMAL", radius: e.radius, visible: true };
  const c = parseHexColor(e.color);
  const color: RGBA = c ? { r: c.r, g: c.g, b: c.b, a: c.a === undefined ? 1 : c.a } : { r: 0, g: 0, b: 0, a: 1 };
  const base = { color, offset: { x: e.offset.x, y: e.offset.y }, radius: e.radius, spread: e.spread === undefined ? 0 : e.spread, visible: true, blendMode: "NORMAL" as const };
  return e.type === "drop_shadow" ? { type: "DROP_SHADOW", ...base, showShadowBehindNode: e.behindNode === true } : { type: "INNER_SHADOW", ...base };
}

/** `e` with its `tokens` bound to the variables they resolved to (tree-refs.ts; Figma hands back a bound copy of the
 *  effect for each field). */
export function boundEffect(e: EffectSpec, variables: ReadonlyMap<string, Variable>): Effect {
  let out = effectOf(e);
  const tok: Record<string, string | undefined> = e.tokens || {};
  for (const k of Object.keys(tok)) {
    const ref = tok[k];
    if (ref === undefined) continue;
    const v = variables.get(ref);
    if (!v) throw new Error("variable '" + ref + "' was not resolved before the batch ran");
    out = figma.variables.setBoundVariableForEffect(out, k as VariableBindableEffectField, v);
  }
  return out;
}

/** Every variable a list of effects names (`<at>.effects[i].tokens.<field>`): a shadow's colour takes a colour variable,
 *  its numbers and a blur's radius a number one. */
export function effectUses(index: number, op: string, at: string, effects: readonly EffectSpec[] | undefined): Use[] {
  const out: Use[] = [];
  (effects || []).forEach((e, i) => {
    const et: Record<string, string | undefined> = e.tokens || {};
    for (const k of Object.keys(et)) {
      const ref = et[k];
      if (typeof ref === "string") out.push({ index, op, path: at + ".effects[" + i + "].tokens." + k, kind: "variable", ref, type: k === "color" ? "COLOR" : "FLOAT" });
    }
  });
  return out;
}

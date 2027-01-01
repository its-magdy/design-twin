// slim-schema.ts — a tool's input schema as it is listed, without the keywords that say nothing.
//
// Every session pays for the tool listing, and Zod's JSON Schema output spells out defaults: a `$schema` line per tool,
// `propertyNames: {type: "string"}` on every free-form object (a JSON key is always a string), `additionalProperties: {}`
// (the empty schema takes every value, which is what leaving the keyword out means), and a tuple of N equal items as N
// copies of the item. None of them changes which arguments are valid, so they are left out of the listing. The Zod
// schema the server checks a call against is untouched: this is only what `tools/list` prints.
//
// `$schema` named draft-07. Without it a client reads the schema by its own default, and what is left means the same in
// draft-07 and 2020-12: the one draft-07-only form Zod emitted here, the array form of `items`, is what `sameItems`
// rewrites.

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isEmpty = (v: unknown): boolean => isObj(v) && Object.keys(v).length === 0;
const onlyStrings = (v: unknown): boolean => isObj(v) && Object.keys(v).length === 1 && v.type === "string";

/** A tuple whose items are all the same schema, closed at its length: the same array, said once. */
function sameItems(s: Json): Json {
  const items = s.items;
  if (!Array.isArray(items) || items.length === 0 || s.additionalItems !== false) return s;
  const first = JSON.stringify(items[0]);
  if (s.minItems !== items.length || s.maxItems !== items.length || !items.every((i) => JSON.stringify(i) === first)) return s;
  const { additionalItems: _closed, ...rest } = s;
  return { ...rest, items: items[0] };
}

/** Keywords whose value is data, not a schema: kept as they are. */
const LITERAL = new Set(["const", "enum", "default", "examples"]);

function slim(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(slim);
  if (!isObj(v)) return v;
  const out: Json = {};
  for (const [k, x] of Object.entries(sameItems(v))) {
    if (LITERAL.has(k)) { out[k] = x; continue; }
    if (k === "propertyNames" && onlyStrings(x)) continue;
    if (k === "additionalProperties" && isEmpty(x)) continue;
    // `properties` maps argument names to schemas: a name is never a keyword to drop.
    out[k] = k === "properties" && isObj(x) ? Object.fromEntries(Object.entries(x).map(([name, sub]) => [name, slim(sub)])) : slim(x);
  }
  return out;
}

/** `schema` (a tool's whole input schema) without `$schema` and the keywords that state a default. */
export function slimSchema<S extends object>(schema: S): S {
  const { $schema: _draft, ...rest } = slim(schema) as Json;
  return rest as S;
}

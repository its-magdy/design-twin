// tokens-native.ts — Figma variables (and the text and effect styles beside them) → ONE checked-in native token file per platform.
//
// Why this exists: tokens.ts emits DTCG + CSS, which is all a web build needs. A native build has
// nothing else — so the agent would hand-map "color/primary" to a Swift/Kotlin/Dart symbol per screen, and two
// screens built in separate sessions could disagree about what that symbol is. One generated file that
// every screen imports turns "map every time" into "map once".
//
// Why not Style Dictionary / Terrazzo: checked 2026-09 — Style Dictionary (v5.5) does not read DTCG
// 2025.10 or the Resolver module yet (style-dictionary#1590, open), and its native formats are one
// file per theme; Terrazzo has a Swift plugin but none for Compose or Dart. This emitter reads the same
// design-system/tokens.json tokens.ts does, so modes survive into the output.
//
// The shape of each file follows that platform's own documented pattern for a custom design system:
//   compose       @Immutable data class + one instance per mode + staticCompositionLocalOf
//                 (developer.android.com/develop/ui/compose/designsystems/custom)
//   flutter       ThemeExtension<T> with copyWith + lerp (api.flutter.dev ThemeExtension)
//   swiftui       struct + static instance per mode + an EnvironmentValues entry
//   react-native  plain typed objects keyed by mode (RN has no token API; useColorScheme picks the key)
// A collection with ONE mode has nothing to switch, so it becomes plain constants instead.
//
// Aliases are RESOLVED per mode (a native constant cannot reference "whatever the theme says") by
// variable-resolve.ts — the same target, mode and cycle rules tokens.css names its var() references by. An
// alias that leaves the file (a library variable that was not exported) is skipped with a warning, never guessed.
//
// Opacity. Figma's opacity numbers are PERCENTAGES, 0–100 (REST API variables types,
// https://developers.figma.com/docs/rest-api/variables-types/: VariableComposedColor.opacity is "An
// opacity percentage from 0 to 100, or an alias to a FLOAT variable"; VariableScope "OPACITY corresponds
// to layer opacity, while COLOR_OPACITY corresponds to the opacity channel of a color"). Every platform
// below takes opacity as a 0–1 fraction, so an OPACITY / COLOR_OPACITY-scoped FLOAT (class
// `percent` in variable-class.ts — the class that gives it `N%` in tokens.css and unit "percent" in DTCG) is written
// as clamp(N)/100 (clamp: color.ts clampOpacityPct, as Figma clamps):
//   swiftui       Double   — View.opacity(_ opacity: Double) / Color.opacity(_:), 0…1 (developer.apple.com/documentation/swiftui/view/opacity(_:))
//   compose       Float    — Modifier.alpha(alpha: Float) / Color.copy(alpha = …), 0f…1f (developer.android.com/reference/kotlin/androidx/compose/ui/draw/package-summary#(androidx.compose.ui.Modifier).alpha(kotlin.Float))
//   flutter       double   — Opacity(opacity: …) and Color.withValues(alpha: …) (Color.withOpacity(double) before Flutter 3.27), 0.0…1.0 (api.flutter.dev/flutter/widgets/Opacity/opacity.html)
//   react-native  number   — the `opacity` style prop, 0…1 (reactnative.dev/docs/view-style-props#opacity)
// A name-heuristic or opts.unitless FLOAT carries no evidence of Figma's scale and stays verbatim, as it
// does in tokens.css. A COMPOSED colour is folded into one colour literal: the colour half's alpha ×
// clamp(opacity)/100 (variable-resolve.ts folds it with color.ts composeAlpha — the multiply is an inference,
// see there), each half resolved through the same alias resolution as a plain colour.
//
// Typography. Figma TEXT STYLES (design-system/styles.text.json, opts.textStyles) become one more type per file, each
// style a member in that platform's own text-style shape:
//   compose       TextStyle (androidx.compose.ui.text). Compose loads a font from the app's resources, never by family
//                 name, so each Figma family is a constructor parameter of the class (FontFamily.Default until the app
//                 passes its own). Line height and letter spacing in px → sp, in percent of the font size → em (both
//                 scale with the font, as Figma's do); half-leading as Figma draws it: LineHeightStyle(Center, None).
//   swiftui       a TextStyleToken struct (family, size, weight, italic, line height, tracking) with its `font`, and a
//                 View.textStyle(_:) modifier — SwiftUI's Font holds no line height or letter spacing, so they ride beside it.
//   flutter       TextStyle (painting). `height` is a multiple of the font size; leadingDistribution even = Figma's half-leading.
//   react-native  a text style object (fontFamily, fontSize, fontWeight as a string, lineHeight / letterSpacing in dp).
// Weight is the number Figma's style name stands for (verify-shared.ts fontWeightOf: "Semi Bold Italic" → 600, italic);
// a name it cannot read is left out with a warning. A percent length needs the size to become points on the platforms
// that have no em unit — without a size it is left out with a warning, never guessed. A style's value bound to a
// variable of a multi-mode collection is the one mode Figma exported, said in a warning (a constant cannot follow a mode).
//
// Effects. Figma EFFECT STYLES (design-system/styles.effect.json, opts.effectStyles) become an EffectTokens type: per
// style its drop shadows (`<style>`), its inner shadows (`<style>Inner`), its layer blur (`<style>Blur`) and its
// background blur (`<style>BackgroundBlur`), each only when the style has one. A shadow's radius is Figma's blur radius —
// CSS box-shadow's blur, and the blur radius Compose's Shadow, Flutter's BoxShadow and React Native's boxShadow take as
// it is; SwiftUI's shadow radius is about half of it (the build-screen swiftui profile), which ShadowToken.style applies.
// A blur is Figma's value, verbatim: CSS's blur() takes half of it (a Gaussian's standard deviation).
//   compose       androidx.compose.ui.graphics.shadow.Shadow (Compose 1.9+), for Modifier.dropShadow / Modifier.innerShadow
//   swiftui       a ShadowToken struct (colour, radius, x, y, spread, inner); `.style` is SwiftUI's ShadowStyle (iOS 16+)
//   flutter       BoxShadow for BoxDecoration.boxShadow; an inner shadow has no BoxShadow form, so its list is its values only
//   react-native  boxShadow style objects (React Native 0.76+, New Architecture), `inset: true` on an inner shadow
// Noise, glass, texture and shader effects and a progressive blur have no native token form: left out with a warning.
//
// Material 3 (Compose only). When ONE collection's colour names map cleanly onto Material 3's colour roles, the Compose
// file also writes LightColorScheme = lightColorScheme(…) / DarkColorScheme = darkColorScheme(…) from it, each role
// reading that mode's instance. "Cleanly" (m3Plan): the collection has a mode named Light and/or Dark (one scheme per
// such mode — nothing else is guessed to be light or dark); the colour tokens whose last name segment spells a role
// ("Schemes/On Primary Container" → onPrimaryContainer: case, spaces and dashes aside) all share one group path, no role
// is spelled twice, and primary, onPrimary, surface and onSurface are among them. A role the file has not is left to
// Material's baseline (lightColorScheme's own default), said in the file and in a warning. The roles are lightColorScheme's from
// material3 1.2 on; the fixed roles (primaryFixed…, material3 1.4) are left out with a note, so the file compiles
// against either. Anything short of that writes no scheme — never a guess — and, when the collection looks like an attempt
// (an on-colour role, or every required role), a warning saying why.
import type { EffectStyle, LengthSpec, TextStyle, TokensDoc, Variable, VariableExtension } from "./types.ts";
import { normHex, clampOpacityPct } from "./color.ts";
import { fontWeightOf } from "./verify-shared.ts";

// Names, aliases and classes must agree with the DTCG/CSS output, so they come from the same readers
// tokens.ts uses (tokens-core.ts, variable-class.ts, variable-resolve.ts).
import { segs, commentText } from "./tokens-core.ts";
import { classifyVariable, isSentinel, type UnitOpts, type VariableClass } from "./variable-class.ts";
import { brandsOf, variableResolver, type ModeRequest, type VariableResolver } from "./variable-resolve.ts";
import { nullProto } from "../bridge/src/json-util.ts";
import { disambiguated, isRespelled, keyTag, nativeIdentifier, respelledNote } from "./token-naming.ts";
import type { NameRow, NameRows } from "./token-renames.ts";

/** What toNative takes beside the design system. */
export interface NativeOpts extends UnitOpts {
  /** Kotlin package of the Compose file (default `design.tokens`). */
  package?: string;
  /** Figma text styles (design-system/styles.text.json `styles`): each becomes a member of the file's typography type. */
  textStyles?: readonly TextStyle[];
  /** Figma effect styles (design-system/styles.effect.json `styles`): each becomes members of the file's effects type. */
  effectStyles?: readonly EffectStyle[];
}

type NativeKind = "color" | "bool" | "string" | "fontSize" | "dimension" | "number";
/** A resolved (alias-free) per-mode value, or the "fully rounded" marker. */
type Concrete = string | number | boolean | typeof FULL;
interface NativeMode { name: string; id: string }
interface NativeField { id: string; kind: NativeKind; source: string; values: Record<string, Concrete> }
/** The generated type's name: `<Collection>Tokens`, or `<Collection>Tokens<n>` when two collections fold onto one. */
type NativeTypeName = `${string}Tokens` | `${string}Tokens${number}`;
interface NativeCollection { name: string; type: NativeTypeName; modes: [NativeMode, ...NativeMode[]]; default: string; defaultId: string; fields: NativeField[] }
interface Candidate { v: Variable; kind: NativeKind; values: Record<string, Concrete>; id: string; final?: string }
/** A length as Figma gives it: points, or a percentage of the font size. */
type Len = { px: number } | { pct: number };
/** One text style, read once for every platform (each converts what it needs, see the header). */
interface NativeText {
  id: string; source: string;
  family?: string; size?: number; weight?: number; italic: boolean;
  lineHeight?: Len; letterSpacing?: Len;
  /** Figma's text case (upper, lower, title, small_caps…) — no platform text style holds it; said in the member's comment */
  textCase?: string;
  /** Figma values no platform text style holds (leading trim, paragraph spacing / indent, list spacing, text wrap): said in the comment */
  extra: string[];
  decoration?: "underline" | "strikethrough";
}
/** One shadow of an effect style, its colour a validated hex. */
interface NativeShadow { color: string; x: number; y: number; radius: number; spread: number; inner: boolean }
/** One member of the effects type: a style's drop or inner shadows (in Figma's order: its last is on top; React Native's
 *  emitter reverses them, the others write them as they are), or one of its blurs. */
interface EffectRow { id: string; source: string; key?: string }
type NativeEffect = (EffectRow & { kind: "drop" | "inner"; shadows: NativeShadow[] }) | (EffectRow & { kind: "blur" | "backgroundBlur"; radius: number });
/** What the files carry beside the variable collections, and the warnings the emitters add (one list with toNative's). */
interface NativeStyles { text: NativeText[]; textType: NativeTypeName; effects: NativeEffect[]; effectType: NativeTypeName; warnings: string[] }
type Emit = (cols: NativeCollection[], styles: NativeStyles, opts?: NativeOpts) => string;
export interface NativeFile { file: string; text: string; warnings: string[] }

// Figma's "fully rounded" corner exports as 1e9 (see isSentinel in variable-class.ts). A field holding it is
// written as each platform's own idiom — never as the literal.
const FULL = Object.freeze({ fullyRounded: true });

// A plain string-keyed object on purpose (as the JS was): `platformOf` looks a caller's word up in it
// with a truthiness test, so an inherited name behaves exactly as it did.
const PLATFORMS: Record<string, { file: string }> = {
  swiftui: { file: "DesignTokens.swift" },
  compose: { file: "DesignTokens.kt" },
  flutter: { file: "design_tokens.dart" },
  "react-native": { file: "designTokens.ts" },
};
// build-screen profile names → the platform key above.
const PROFILE_ALIASES: Record<string, string> = { "android-compose": "compose", ios: "swiftui", swift: "swiftui", android: "compose", rn: "react-native", dart: "flutter" };

// Identifiers (camelCase, legal in all four languages) are token-naming.ts nativeIdentifier's — the Stop hook reads
// them back with the same module.
const camel = nativeIdentifier;
const upperFirst = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1);
const pascal = (parts: string[]): string => upperFirst(camel(parts));

// variable-class.ts decides what a variable is; a native file only has these field types. A font size must scale with
// the user's setting on Android (sp), every other length must not (dp) — a radius included. An opacity percentage is
// a number (written as a 0–1 fraction, see the header).
const NATIVE_KIND: Record<VariableClass, NativeKind> = {
  color: "color", bool: "bool", string: "string", fontFamily: "string",
  fontSize: "fontSize", length: "dimension", radius: "dimension", percent: "number", number: "number",
};

// Loose on purpose (not doc-guards' isComposed): a value with a `composed` key picks the "composed colour" skip note,
// including a malformed one.
const hasComposedKey = (x: unknown): boolean => !!x && typeof x === "object" && "composed" in x;
const isNativeScalar =(x: unknown): x is string | number | boolean => typeof x === "string" || typeof x === "number" || typeof x === "boolean";
// v's literal in mode m (variable-resolve.ts: aliases followed, a composed colour folded into one hex); undefined when
// it does not resolve, or resolves to a motion OBJECT (EASING/TIMING), which has no native literal.
function literal(vars: VariableResolver, v: Variable, req: ModeRequest): string | number | boolean | undefined {
  const r = vars.resolve(v, req).value;
  return isNativeScalar(r) ? r : undefined;
}
// → cols: [{ name, type, modes:[{name,id}], default, fields:[{id, kind, source, values:{modeName: concrete}}] }], and
// taken: the type names the styles' types must not use (every collection's, and those a same-named one left unused)
// `members`: every variable of each type with the member it is, one of several equal ones included
function model(designSystem: TokensDoc | null | undefined, warnings: string[], opts?: NativeOpts): { cols: NativeCollection[]; taken: Set<string>; members: Array<Array<{ figma: string; id: string; key: string | null }>> } {
  const collections = (designSystem && designSystem.collections) || [];
  const vars = (designSystem && designSystem.variables) || [];
  const resolver = variableResolver(designSystem);
  const brands = brandsOf(designSystem);
  const typeNames = new Set<string>();
  const out: NativeCollection[] = [], members: ReturnType<typeof model>["members"] = [];
  const emitted = new Set<string>(); // the plain collections' names with a type in the file
  const twinTypes: Array<{ name: string; type: string }> = []; // every same-named one's type name, used or not
  for (const c of collections) {
    // An extended collection becomes a type of its own, holding every token it inherits: a native constant cannot
    // fall back to the parent at run time.
    const brand = c.extended === true, brandTag = brand ? brands.tag(c.name, c.key) : undefined;
    // A brand can have its parent's name: then a variable is the parent's own by key, and a brand's by its extensions.
    const namesake = collections.some((o) => o.name === c.name && (o.extended === true) !== brand);
    const keyed = (v: Variable): boolean => !!v.collectionKey && collections.some((o) => o.name === c.name && o.key === v.collectionKey);
    const named = (v: Variable): boolean => v.collection === c.name && (!(namesake || brandTag) || (keyed(v) ? v.collectionKey === c.key : !brand || !namesake));
    // Two plain collections can share a name too: each holds the variables that carry its key. A variable whose key none
    // of them has is a keyless one's; one with no key (an older export) stays in each, since nothing says whose it is.
    const twins = brand ? [] : collections.filter((o) => o !== c && o.name === c.name && o.extended !== true);
    const own = (v: Variable): boolean => named(v) && (!twins.length || (keyed(v) ? v.collectionKey === c.key : !v.collectionKey || !c.key || twins.every((o) => !!o.key)));
    const views = (e: VariableExtension): boolean => (brand || !namesake) && brands.owns(c, e);
    const viewed = (v: Variable): boolean => (v.extensions || []).some(views);
    const mine = vars.filter((v) => own(v) || viewed(v));
    const modesIn = (list: Variable[]): string[] => (c.modes && c.modes.length ? c.modes : [...new Set(list.flatMap((v) => Object.keys(v.values || {})))]).map(String);
    const modeNames = modesIn(mine);
    const [firstModeName, ...otherModeNames] = modeNames;
    // The type's name is taken by the variables of the collection's NAME: a twin left with none of its own gets no type,
    // but the next one is still `SpacingTokens2` — it must not become `SpacingTokens`, which was another collection's.
    const byName = twins.length ? vars.filter((v) => named(v) || viewed(v)) : mine;
    if (!byName.length || !modesIn(byName).length) continue;
    // Two brands of one name: the key tag, not a counter — a counter would swap the types when the export's order changes.
    const typeBase = pascal(brandTag ? [c.name, brandTag] : [c.name]);
    let type: NativeTypeName = `${typeBase}Tokens`;
    for (let n = 2; typeNames.has(type); n++) type = `${typeBase}Tokens${n}`;
    typeNames.add(type);
    if (twins.length) twinTypes.push({ name: c.name, type });
    if (!mine.length || firstModeName === undefined) continue;
    const ids = new Set<string>();
    const fields: NativeField[] = [];
    const cands: Candidate[] = [];
    for (const v of mine) {
      const cls = classifyVariable(v, opts);
      const kind = cls && NATIVE_KIND[cls];
      if (!segs(v.name).length) continue;
      if (!kind) { warnings.push(`${v.name}: skipped — a ${v.type} variable has no native token form (only COLOR, FLOAT, STRING and BOOLEAN are emitted)`); continue; }
      // An opacity FLOAT is written as a 0–1 fraction (see the header); every other value verbatim.
      const pct = cls === "percent";
      // Null-prototype: keyed by MODE NAMES, free-form designer strings — `values["__proto__"] = r` on a plain object
      // sets nothing, and the emitter would then read Object.prototype back as that mode's value.
      const values: Record<string, Concrete> = nullProto();
      let ok = true;
      for (const m of modeNames) {
        const req: ModeRequest = { mode: m, brand: views };
        const r = literal(resolver, v, req);
        if (r === undefined || (kind === "color" && !normHex(r))) { ok = false; break; }
        if (pct) {
          const n = resolver.number(v, req); // a number, or a string-number FLOAT; null when neither
          if (n === null) { ok = false; break; }
          const clamped = clampOpacityPct(n);
          if (clamped !== n) warnings.push(`${v.name} (mode ${m}): opacity ${n} is outside Figma's 0–100 range; clamped to ${clamped} (as Figma does) and written as ${clamped / 100}`);
          values[m] = clamped / 100;
          continue;
        }
        values[m] = isSentinel(v, r) ? FULL : r;
      }
      // A composed colour (colour + separate opacity) whose halves did not both resolve to a hex and a
      // number here (an alias to a variable that was not exported?) has no native literal.
      if (!ok && Object.values(v.values || {}).some(hasComposedKey)) {
        warnings.push(`${v.name}: skipped — a composed colour (colour + separate opacity) whose colour or opacity could not be resolved inside this file has no native literal; tokens.dtcg.json carries it (colour reference in $value, opacity in $extensions["figma.com"].opacity)`);
        continue;
      }
      if (!ok) { warnings.push(`${v.name}: skipped — its value could not be resolved inside this file (an alias to a library variable that was not exported?)`); continue; }
      cands.push({ v, kind, values, id: camel(segs(v.name)) });
    }
    // Two variables on one identifier (e.g. two `Space 4`, 24 and 16, distinct keys).
    // Identical in every mode → one field, nothing lost. Otherwise BOTH are real, and neither may win by
    // arriving first: every one of them carries its key (`space4_e26d506e`), so the identifier says which
    // Figma variable it is. A bare counter (`space42`) said nothing and read as a number.
    const tag = (v: Variable): string | null => keyTag(v.key);
    const label = (x: Candidate): string => `${x.v.name}${x.v.key ? ` (key ${tag(x.v)}…)` : ""} = ${JSON.stringify(x.v.values || {})}`;
    const byId = new Map<string, [Candidate, ...Candidate[]]>();
    for (const x of cands) { const list = byId.get(x.id); if (list) list.push(x); else byId.set(x.id, [x]); }
    for (const [id, list] of byId) {
      const distinct: [Candidate, ...Candidate[]] = [list[0]]; // the first is always distinct
      for (const x of list.slice(1)) if (!distinct.some((d) => JSON.stringify(d.values) === JSON.stringify(x.values))) distinct.push(x);
      if (list.length > distinct.length) warnings.push(`${list.map(label).join(" and ")}: identical in every mode, so "${id}" in ${type} is emitted once`);
      if (distinct.length === 1) { distinct[0].final = id; continue; }
      // Different NAMES on one identifier (`Space 3` vs `(Space 3)`): the name that spells the identifier
      // with nothing folded away keeps it (else the first); the SAME name twice has no
      // rightful owner, so every copy carries its key.
      const sameName = distinct.every((x) => x.v.name === distinct[0].v.name);
      const lossless = distinct.filter((x) => /^[A-Za-z0-9 /_-]+$/.test(String(x.v.name)));
      const keeper = sameName ? null : lossless.length === 1 ? lossless[0] : distinct[0];
      const names: string[] = [];
      distinct.forEach((x, i) => {
        if (x === keeper) { x.final = id; ids.add(id); names.push(`${label(x)} → "${id}"`); return; }
        const t = tag(x.v);
        let next = t ? disambiguated(id, t, "native") : `${id}${i + 1}`;
        for (let n = 2; ids.has(next) || byId.has(next); n++) next = (t ? disambiguated(id, t, "native") : id) + n;
        ids.add(next);
        x.final = next;
        names.push(`${label(x)} → "${next}"`);
      });
      warnings.push(`${distinct.length} different variables fold onto "${id}" in ${type} and DIFFER — none is dropped: ${names.join("; ")}`);
    }
    for (const x of cands) {
      if (!x.final) continue;
      if (ids.has(x.final) && fields.some((f) => f.id === x.final)) continue;
      ids.add(x.final);
      fields.push({ id: x.final, kind: x.kind, source: x.v.name, values: x.values });
    }
    if (!fields.length) continue;
    // The JVM caps a constructor at 255 parameters; a multi-mode collection becomes a data class.
    // The JVM caps a method at 255 parameter UNITS, not parameters (JVMS §4.3.3): long/double take two,
    // and Compose's Color (a value class over ULong) and TextUnit (over Long) compile to long. The
    // tightest method is the data class's synthetic copy$default: every field + one Int mask per 32
    // fields + the receiver + a marker. An all-Color collection therefore tops out near 120 fields.
    const units = fields.reduce((n, f) => n + (f.kind === "color" || f.kind === "fontSize" ? 2 : 1), 0) + Math.ceil(fields.length / 32) + 2;
    if (modeNames.length > 1 && units > 255) warnings.push(`${c.name}: ${fields.length} tokens in one multi-mode collection need ${units} JVM parameter units (Color and TextUnit count double) — over the 255 limit, so the Compose data class will not compile; split the collection in Figma`);
    const modeIds = new Set<string>();
    const modeOf = (name: string): NativeMode => {
      let id = camel([name]);
      if (ids.has(id)) id += "Mode"; // a token literally named "light" must not collide with the Light instance
      for (let n = 2, base = id; modeIds.has(id); n++) id = base + n;
      modeIds.add(id);
      return { name, id };
    };
    const modes: [NativeMode, ...NativeMode[]] = [modeOf(firstModeName), ...otherModeNames.map(modeOf)];
    // modes[i].name === modeNames[i] (built just above), so "the first mode named c.default, else the first
    // mode" is the mode whose name is `modeNames.includes(c.default) ? c.default : firstModeName`.
    const defMode = modes.find((m) => m.name === String(c.default)) ?? modes[0];
    if (!brand) emitted.add(c.name);
    members.push(cands.map((x) => ({ figma: x.v.name, key: tag(x.v), id: x.final ?? (byId.get(x.id) ?? []).find((o) => o.final !== undefined && JSON.stringify(o.values) === JSON.stringify(x.values))?.final ?? x.id })));
    out.push({ name: brands.label(c.name, brand ? c.key : undefined), type, modes, default: defMode.name, defaultId: defMode.id, fields });
  }
  return { cols: out, taken: new Set([...out.map((c) => c.type), ...twinTypes.filter((u) => emitted.has(u.name)).map((u) => u.type)]), members };
}

// ------------------------------------------------------------------------------------ styles
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** A Figma LengthSpec as a Len; undefined for `auto`, a missing value or an unknown unit (the platform's own then). */
function lenOf(spec: LengthSpec | undefined): Len | undefined {
  if (!spec || typeof spec !== "object" || !finite(spec.value)) return undefined;
  return spec.unit === "px" ? { px: spec.value } : spec.unit === "percent" ? { pct: spec.value } : undefined;
}
/** A Len in points: a percentage is of the font size, so it needs one (null without). */
const lenPx = (l: Len, size: number | undefined): number | null => "px" in l ? l.px : size === undefined ? null : size * l.pct / 100;
/** Each row's identifier, unique within its type: a later row on a taken one gets its key tag (as a colliding variable
 *  does), else a counter — said in a warning naming both. */
function uniqueIds<R extends { id: string; source: string }>(rows: R[], keyOf: (r: R) => unknown, typeName: string, warnings: string[], taken: Set<string> = new Set()): R[] {
  const first = new Map<string, R>();
  for (const r of rows) {
    if (!taken.has(r.id)) { taken.add(r.id); first.set(r.id, r); continue; }
    const was = r.id, t = keyTag(keyOf(r));
    const base = t ? disambiguated(was, t, "native") : was;
    let next = t ? base : `${was}2`;
    for (let n = 2; taken.has(next); n++) next = `${base}${n}`;
    taken.add(next);
    r.id = next;
    const other = first.get(was);
    warnings.push(`${other ? `"${other.source}" and ` : ""}"${r.source}" both spell "${was}" in ${typeName}: the later one is "${next}"`);
  }
  return rows;
}
// A style's `tokens` (its bound variables, by field) naming a variable that varies (below): the style's value is the one
// mode Figma exported, and a native constant cannot follow the others.
// A variable "varies" when a mode switch can change it: its values differ between its modes or an extended collection's, or a value aliases a variable that varies (followed by name, every variable of that name, cycles cut).
// Read off each variable's own values — never off a collection looked up by name, which two collections can share.
type BoundNote = (label: string, tokens: unknown) => void;
function aliasTargets(x: unknown, out: string[]): string[] {
  if (Array.isArray(x)) for (const y of x) aliasTargets(y, out);
  else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) { if (k === "aliasOf" && typeof y === "string") out.push(y); else aliasTargets(y, out); }
  return out;
}
/** `written`: how the message names the value in the file ("the native value"; tokens.ts says it of a CSS one). */
export function modeBoundNotes(ds: TokensDoc | null | undefined, warnings: string[], written = "the native value"): BoundNote {
  const byName = new Map<string, Variable[]>();
  for (const v of (ds && ds.variables) || []) { const l = byName.get(v.name); if (l) l.push(v); else byName.set(v.name, [v]); }
  const memo = new Map<Variable, boolean>();
  const varies = (v: Variable, seen: Set<Variable> = new Set()): boolean => {
    const known = memo.get(v);
    if (known !== undefined) return known;
    if (seen.has(v)) return false;
    seen.add(v);
    // its own modes' values and each extended collection's (inherited or overridden): one value everywhere is no switch
    const values = [...Object.values(v.values || {}), ...(v.extensions || []).flatMap((e) => Object.values(e.values || {}))];
    // a colour compared as its 6-digit hex when opaque (#000, #000000 and #000000ff are one value)
    const same = (x: unknown): unknown => { if (typeof x !== "string") return x; const h = normHex(x); return h === null ? x : h.length === 9 && h.endsWith("ff") ? h.slice(0, 7) : h; };
    const r = new Set(values.map((x) => JSON.stringify(same(x)) ?? "")).size > 1
      || aliasTargets(values, []).some((n) => (byName.get(n) || []).some((t) => varies(t, seen)));
    memo.set(v, r);
    return r;
  };
  return (label, tokens) => {
    if (!tokens || typeof tokens !== "object") return;
    const fields: string[] = [];
    for (const [field, bound] of Object.entries(tokens)) {
      const themed = (Array.isArray(bound) ? bound : [bound]).map(String).filter((n) => (byName.get(n) || []).some((v) => varies(v)));
      if (themed.length) fields.push(`${field} → ${themed.join(", ")}`);
    }
    if (fields.length) warnings.push(`${label}: bound to a variable whose value differs between modes (${fields.join("; ")}) — ${written} is the one mode Figma exported; a mode switch does not change it`);
  };
}
// Figma's family for Apple's system font: written as the platform's own font (no family), since none of SwiftUI, Flutter
// or React Native loads it by this name; Compose keeps it as a family parameter the app fills.
const APPLE_SYSTEM_FAMILY = /^\.?SF (Pro|Compact)( (Text|Display))?$/i;
const systemNote = (t: NativeText): string => t.family !== undefined && APPLE_SYSTEM_FAMILY.test(t.family) ? ` · "${commentText(t.family)}" is the system font: no family` : "";
function textModel(styles: readonly TextStyle[] | undefined, ds: TokensDoc | null | undefined, typeName: string, warnings: string[]): NativeText[] {
  const bound = modeBoundNotes(ds, warnings);
  const rows: Array<NativeText & { key?: string }> = [];
  for (const s of styles || []) {
    if (!s || typeof s !== "object" || typeof s.name !== "string" || !segs(s.name).length) continue;
    const t: NativeText & { key?: string } = { id: camel(segs(s.name)), source: s.name, italic: false, extra: [] };
    if (typeof s.key === "string") t.key = s.key;
    if (typeof s.font === "string" && s.font.trim()) t.family = s.font;
    if (finite(s.size) && s.size > 0) t.size = s.size;
    else if (s.size !== undefined) warnings.push(`text style "${s.name}": font size ${JSON.stringify(s.size)} is not a positive number — left out`);
    if (typeof s.weight === "string" && s.weight.trim()) {
      const w = fontWeightOf({ weight: s.weight });
      if (w === null) warnings.push(`text style "${s.name}": font style "${s.weight}" names no weight this emitter can read — written without one (the platform's regular)`);
      else t.weight = w;
      t.italic = /italic|oblique/i.test(s.weight);
    }
    const lh = lenOf(s.lineHeight), ls = lenOf(s.letterSpacing);
    if (lh) t.lineHeight = lh;
    if (ls) t.letterSpacing = ls;
    if (typeof s.case === "string" && s.case) t.textCase = s.case;
    if (s.decoration === "underline" || s.decoration === "strikethrough") t.decoration = s.decoration;
    for (const [k, label] of [["leadingTrim", "leading trim"], ["paragraphSpacing", "paragraph spacing"], ["paragraphIndent", "paragraph indent"], ["listSpacing", "list spacing"], ["textWrap", "text wrap"]] as const) {
      const v = s[k];
      if (v !== undefined && v !== null && v !== "") t.extra.push(`${label} ${String(v)}`);
    }
    bound(`text style "${s.name}"`, s.tokens);
    rows.push(t);
  }
  return uniqueIds(rows, (r) => r.key, typeName, warnings);
}
// Each style's shadows and blurs as members of the effects type (see the header).
const EFFECT_SUFFIX: Record<NativeEffect["kind"], string[]> = { drop: [], inner: ["Inner"], blur: ["Blur"], backgroundBlur: ["Background", "Blur"] };
function effectModel(styles: readonly EffectStyle[] | undefined, ds: TokensDoc | null | undefined, typeName: string, warnings: string[]): NativeEffect[] {
  const bound = modeBoundNotes(ds, warnings);
  const rows: NativeEffect[] = [];
  for (const s of styles || []) {
    if (!s || typeof s !== "object" || typeof s.name !== "string" || !segs(s.name).length) continue;
    const what = `effect style "${s.name}"`;
    const shadows: NativeShadow[] = [];
    const blurs: { blur?: number; backgroundBlur?: number } = {};
    for (const e of Array.isArray(s.effects) ? s.effects : []) {
      if (!e || typeof e !== "object") continue;
      if (e.type === "drop_shadow" || e.type === "inner_shadow") {
        const color = normHex(e.color);
        if (color === null) { warnings.push(`${what}: a ${e.type.replace("_", " ")} with no readable colour (${JSON.stringify(e.color)}) — left out`); continue; }
        if (e.blendMode) warnings.push(`${what}: a ${e.type.replace("_", " ")}'s blend mode "${e.blendMode}" has no native token form — written as a normal shadow`);
        const n = (x: unknown): number => (finite(x) ? x : 0);
        shadows.push({ color, x: n(e.offset && e.offset.x), y: n(e.offset && e.offset.y), radius: n(e.radius), spread: n(e.spread), inner: e.type === "inner_shadow" });
        bound(`${what} (a ${e.type.replace("_", " ")})`, e.tokens);
      } else if (e.type === "layer_blur" || e.type === "background_blur") {
        const slot = e.type === "layer_blur" ? "blur" : "backgroundBlur";
        const label = e.type === "layer_blur" ? "layer blur" : "background blur";
        if (e.blurType === "progressive") { warnings.push(`${what}: a progressive ${label} has no native token form (a uniform blur would not be it) — left out`); continue; }
        if (!finite(e.radius)) { warnings.push(`${what}: a ${label} with no radius — left out`); continue; }
        if (blurs[slot] !== undefined) { warnings.push(`${what}: a second ${label} — the first (${blurs[slot]}) is kept`); continue; }
        blurs[slot] = e.radius;
        bound(`${what} (a ${label})`, e.tokens);
      } else {
        warnings.push(`${what}: a ${String(e.type)} effect has no native token form — left out`);
      }
    }
    bound(what, s.tokens);
    const base = segs(s.name);
    const add = (row: NativeEffect): void => { rows.push(typeof s.key === "string" ? { ...row, key: s.key } : row); };
    const drop = shadows.filter((x) => !x.inner), inner = shadows.filter((x) => x.inner);
    if (drop.length) add({ id: camel(base, EFFECT_SUFFIX.drop), source: s.name, kind: "drop", shadows: drop });
    if (inner.length) add({ id: camel(base, EFFECT_SUFFIX.inner), source: s.name, kind: "inner", shadows: inner });
    if (blurs.blur !== undefined) add({ id: camel(base, EFFECT_SUFFIX.blur), source: s.name, kind: "blur", radius: blurs.blur });
    if (blurs.backgroundBlur !== undefined) add({ id: camel(base, EFFECT_SUFFIX.backgroundBlur), source: s.name, kind: "backgroundBlur", radius: blurs.backgroundBlur });
    if (!drop.length && !inner.length && blurs.blur === undefined && blurs.backgroundBlur === undefined) warnings.push(`${what}: no shadow or blur a native file can hold — left out`);
  }
  return uniqueIds(rows, (r) => r.key, typeName, warnings);
}
/** What a member of the effects type is, for its comment. */
const EFFECT_LABEL: Record<NativeEffect["kind"], string> = { drop: "drop shadows", inner: "inner shadows", blur: "layer blur", backgroundBlur: "background blur" };

// ------------------------------------------------------------------------------------ Material 3 colour scheme
// lightColorScheme()'s parameters from material3 1.2 (the 36 roles); primary, onPrimary, surface, onSurface are required.
const M3_ROLES = ["primary", "onPrimary", "primaryContainer", "onPrimaryContainer", "inversePrimary", "secondary", "onSecondary",
  "secondaryContainer", "onSecondaryContainer", "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer", "background",
  "onBackground", "surface", "onSurface", "surfaceVariant", "onSurfaceVariant", "surfaceTint", "inverseSurface", "inverseOnSurface",
  "error", "onError", "errorContainer", "onErrorContainer", "outline", "outlineVariant", "scrim", "surfaceBright", "surfaceContainer",
  "surfaceContainerHigh", "surfaceContainerHighest", "surfaceContainerLow", "surfaceContainerLowest", "surfaceDim"] as const;
// roles lightColorScheme() has only from material3 1.2
const M3_SINCE_1_2 = new Set(["surfaceBright", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest", "surfaceContainerLow", "surfaceContainerLowest", "surfaceDim"]);
const M3_REQUIRED = ["primary", "onPrimary", "surface", "onSurface"] as const;
// material3 1.4's fixed roles: not in lightColorScheme() before it, so not written (a note names them)
const M3_FIXED = ["primaryFixed", "primaryFixedDim", "onPrimaryFixed", "onPrimaryFixedVariant", "secondaryFixed", "secondaryFixedDim",
  "onSecondaryFixed", "onSecondaryFixedVariant", "tertiaryFixed", "tertiaryFixedDim", "onTertiaryFixed", "onTertiaryFixedVariant"];
const roleKey = (x: string): string => x.toLowerCase().replace(/[^a-z0-9]/g, "");
const M3_BY_KEY = new Map<string, string>(M3_ROLES.map((r) => [roleKey(r), r]));
const M3_FIXED_BY_KEY = new Map<string, string>(M3_FIXED.map((r) => [roleKey(r), r]));
interface M3Plan { col: NativeCollection; schemes: Array<{ dark: boolean; mode: NativeMode }>; roles: Array<{ role: string; field: NativeField }>; baseline: string[]; fixed: string[] }
// The one collection whose colour roles map cleanly (see the header), or null — with a warning saying why when a
// collection looked like an attempt at Material 3 but did not qualify: it names an on-colour role (On Primary, On
// Surface…) or every required role. An ordinary theme with Primary / Secondary / Background / Surface (flat, or under
// Text/…, Background/…) has none of Material 3's pairing: no scheme, and nothing to say.
function m3Plan(cols: NativeCollection[], warnings: string[]): M3Plan | null {
  const plans: M3Plan[] = [];
  for (const c of cols) {
    const schemes = c.modes.flatMap((m) => { const k = roleKey(m.name); return k === "light" ? [{ dark: false, mode: m }] : k === "dark" ? [{ dark: true, mode: m }] : []; });
    const hits: Array<{ role: string; field: NativeField; group: string }> = [];
    const fixed: string[] = [];
    for (const field of c.fields) {
      if (field.kind !== "color") continue;
      const parts = segs(field.source);
      const last = parts[parts.length - 1];
      if (last === undefined) continue;
      const role = M3_BY_KEY.get(roleKey(last));
      if (role !== undefined) hits.push({ role, field, group: parts.slice(0, -1).join("/") });
      else if (M3_FIXED_BY_KEY.has(roleKey(last))) fixed.push(field.source);
    }
    if (!hits.length) continue;
    const attempt = hits.some((h) => /^on[A-Z]/.test(h.role)) || M3_REQUIRED.every((r) => hits.some((h) => h.role === r));
    const why = (reason: string): void => { if (attempt) warnings.push(`Material 3 colour scheme not written from collection "${c.name}": ${reason} — its colour names do not map cleanly onto Material 3's roles, and nothing is guessed`); };
    if (!schemes.length) { why(`no mode is named Light or Dark (${c.modes.map((m) => m.name).join(", ")})`); continue; }
    if (schemes.filter((x) => !x.dark).length > 1 || schemes.filter((x) => x.dark).length > 1) { why(`more than one mode is named Light or Dark (${schemes.map((x) => x.mode.name).join(", ")})`); continue; }
    const groups = [...new Set(hits.map((h) => h.group))];
    if (groups.length > 1) { why(`the role names sit under different groups (${groups.map((g) => g ? `"${g}/…"` : "top level").join(", ")})`); continue; }
    const byRole = new Map<string, NativeField[]>();
    for (const h of hits) { const l = byRole.get(h.role); if (l) l.push(h.field); else byRole.set(h.role, [h.field]); }
    const twice = [...byRole].filter(([, l]) => l.length > 1);
    if (twice.length) { why(`a role is spelled by more than one token (${twice.map(([r, l]) => `${r}: ${l.map((x) => x.source).join(" and ")}`).join("; ")})`); continue; }
    const missing = M3_REQUIRED.filter((r) => !byRole.has(r));
    if (missing.length) { why(`it has no ${missing.join(", ")}`); continue; }
    plans.push({ col: c, schemes, roles: M3_ROLES.flatMap((r) => { const l = byRole.get(r); return l && l[0] ? [{ role: r, field: l[0] }] : []; }), baseline: M3_ROLES.filter((r) => !byRole.has(r)), fixed });
  }
  if (plans.length > 1) {
    warnings.push(`Material 3 colour scheme not written: ${plans.length} collections map onto its roles (${plans.map((p) => `"${p.col.name}"`).join(", ")}) and which one the app's theme is cannot be told — none is guessed`);
    return null;
  }
  return plans[0] ?? null;
}

/** The first `<base>`, `<base>2`, … not in `taken` (model()'s). */
function freeTypeName(base: string, taken: ReadonlySet<string>): NativeTypeName {
  let name: NativeTypeName = `${base}Tokens`;
  for (let n = 2; taken.has(name); n++) name = `${base}Tokens${n}`;
  return name;
}
/** A comment's note for what a platform's text style cannot hold. */
/** The member's note for what no text style holds. */
const extraNote = (t: NativeText): string => t.extra.length ? ` · not part of a text style: ${t.extra.map(commentText).join(", ")}` : "";
const caseNote = (t: NativeText, how: string): string => t.textCase && !smallCaps(t).length ? ` · Figma case: ${t.textCase} (${how})` : "";
/** Figma's small caps as OpenType features: smcp (lower case → small caps), and c2sc too when capitals are forced. */
const smallCaps = (t: NativeText): string[] => t.textCase === "small_caps" ? ["smcp"] : t.textCase === "small_caps_forced" ? ["smcp", "c2sc"] : [];

const num = (raw: unknown): string => { const n = Number(raw); return Number.isFinite(n) ? String(Math.round(n * 10000) / 10000) : "0"; };
const str = (raw: unknown): string => JSON.stringify(String(raw));
const hex4 = (c: number): string => c.toString(16).padStart(4, "0");
/** A double-quoted literal built by walking the SOURCE string one UTF-16 unit at a time — never by rewriting
 *  JSON.stringify's output, where a pattern cannot tell an escape from an escaped backslash followed by the same
 *  letters ("\\u1234" is a backslash and "u1234"). A surrogate pair is kept as written; every other unit goes
 *  through `esc` (its escape, or undefined to keep it), a lone surrogate included. */
const quoteWith = (raw: unknown, esc: (c: number) => string | undefined): string => {
  const s = String(raw);
  let out = "\"";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
    if (c >= 0xd800 && c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) { out += s.slice(i, i + 2); i++; continue; }
    out += esc(c) ?? s.charAt(i);
  }
  return out + "\"";
};
const isSurrogate = (c: number): boolean => c >= 0xd800 && c <= 0xdfff;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
/** C0 controls and DEL: swiftc rejects a raw DEL ("unprintable ASCII character"), so neither target gets one raw. */
const isControl = (c: number): boolean => c < 0x20 || c === 0x7f;
// Kotlin's escapes are \t \b \n \r \' \" \\ \$ and \uXXXX (kotlinlang.org/docs/characters.html) — no \f, so a form
// feed and every other control character (DEL too) is \uXXXX. `$` starts a string template, so it is \$. A lone
// surrogate is a valid UTF-16 unit in a Kotlin String, written as \uXXXX (a raw one cannot be written to a UTF-8 file).
const KOTLIN_ESC: Record<number, string> = { 0x22: "\\\"", 0x5c: "\\\\", 0x24: "\\$", 0x0a: "\\n", 0x0d: "\\r", 0x09: "\\t", 0x08: "\\b" };
const kotlinStr = (raw: unknown): string => quoteWith(raw, (c) => KOTLIN_ESC[c] ?? (isControl(c) || isSurrogate(c) ? `\\u${hex4(c)}` : undefined));
// Swift's escapes are \0 \\ \t \n \r \" \' and \u{n} with 1–8 hex digits (docs.swift.org, Strings and Characters) —
// no \b or \f, so those and every other control character (DEL too) are \u{XXXX}. A backslash is always \\, so `\(`
// never interpolates. \u{n} must name a Unicode scalar: a lone surrogate is not one (a compile error), so it becomes
// U+FFFD, the replacement character a UTF-8 file would hold for it anyway.
const SWIFT_ESC: Record<number, string> = { 0x22: "\\\"", 0x5c: "\\\\", 0x0a: "\\n", 0x0d: "\\r", 0x09: "\\t" };
const swiftStr = (raw: unknown): string => quoteWith(raw, (c) => SWIFT_ESC[c] ?? (isControl(c) ? `\\u{${hex4(c)}}` : isSurrogate(c) ? "\\u{fffd}" : undefined));
// Dart's escapes are \n \r \f \b \t \v \\ \" \$ \xHH \uXXXX and \u{n} (dart.dev/language/built-in-types#strings); `$`
// starts an interpolation, so it is \$. Every other control character (DEL too) is \uXXXX, and so is a lone surrogate
// (a Dart String is UTF-16 units, as Kotlin's is). The bidirectional embedding/override/isolate controls
// (U+202A–U+202E, U+2066–U+2069) are \uXXXX too: raw in a literal, dart analyze warns
// (text_direction_code_point_in_literal) — they reorder how the code around them reads.
const DART_ESC: Record<number, string> = { 0x22: "\\\"", 0x5c: "\\\\", 0x24: "\\$", 0x0a: "\\n", 0x0d: "\\r", 0x09: "\\t", 0x08: "\\b", 0x0c: "\\f", 0x0b: "\\v" };
const isBidiControl = (c: number): boolean => (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
const dartStr = (raw: unknown): string => quoteWith(raw, (c) => DART_ESC[c] ?? (isControl(c) || isSurrogate(c) || isBidiControl(c) ? `\\u${hex4(c)}` : undefined));
const bool = (raw: unknown): string => String(raw === true || raw === "true"); // every target spells it true/false
// Only ever called on a "color" field, whose every value model() has already passed through normHex
// (a value that fails it drops the whole field) — so a null here is a bug in this file, said loudly.
const hexOf = (raw: unknown): string => { const h = normHex(raw); if (h === null) throw new Error(`tokens-native: colour value ${JSON.stringify(raw)} was not validated`); return h; };
const argb = (raw: unknown): string => { const h = hexOf(raw); return "0x" + (h.length === 9 ? h.slice(7) + h.slice(1, 7) : "ff" + h.slice(1)).toUpperCase(); };
// model() drops any field that fails to resolve in one of its collection's modes, so every field has a
// value for every mode — a miss here is a bug in this file, said loudly (as hexOf does).
const valueIn = (f: NativeField, mode: string): Concrete => { const r = f.values[mode]; if (r === undefined) throw new Error(`tokens-native: field ${f.id} has no value for mode ${JSON.stringify(mode)}`); return r; };
const HEADER = "GENERATED by Design Twin (tokens.js --native) from design-system/tokens.json — do not edit by hand; re-run after a token pull.";

// ------------------------------------------------------------------------------------ compose
function compose(cols: NativeCollection[], styles: NativeStyles, opts?: NativeOpts): string {
  const T: Record<NativeKind, string> = { color: "Color", dimension: "Dp", fontSize: "TextUnit", number: "Float", bool: "Boolean", string: "String" };
  const lit = (k: NativeKind, r: Concrete): string => r === FULL ? (k === "fontSize" ? "9999.sp" : k === "number" ? "9999f" : "9999.dp /* Figma 'fully rounded' — use CircleShape */") : k === "color" ? `Color(${argb(r)})` : k === "dimension" ? `${num(r)}.dp` : k === "fontSize" ? `${num(r)}.sp` : k === "number" ? `${num(r)}f` : k === "bool" ? bool(r) : kotlinStr(r);
  const text = styles.text;
  const L = [`// ${HEADER}`, `package ${(opts && opts.package) || "design.tokens"}`, "",
    "import androidx.compose.runtime.Immutable", "import androidx.compose.runtime.staticCompositionLocalOf", "import androidx.compose.ui.graphics.Color",
    ...(text.length ? ["import androidx.compose.ui.text.TextStyle", "import androidx.compose.ui.text.font.FontFamily", "import androidx.compose.ui.text.font.FontStyle",
      "import androidx.compose.ui.text.font.FontWeight", "import androidx.compose.ui.text.style.LineHeightStyle", "import androidx.compose.ui.text.style.TextDecoration"] : []),
    "import androidx.compose.ui.unit.Dp", "import androidx.compose.ui.unit.TextUnit", "import androidx.compose.ui.unit.dp",
    ...(text.length ? ["import androidx.compose.ui.unit.em"] : []), "import androidx.compose.ui.unit.sp"];
  if (styles.effects.some((e) => "shadows" in e)) {
    L.splice(L.indexOf("import androidx.compose.ui.graphics.Color") + 1, 0, "import androidx.compose.ui.graphics.shadow.Shadow");
    L.splice(L.indexOf("import androidx.compose.ui.unit.Dp") + 1, 0, "import androidx.compose.ui.unit.DpOffset");
  }
  // A mode instance is a TOP-LEVEL val named <type><Mode>, so two collections can spell the same one: "Card" with a mode
  // "Tokens A" and "Card tokens" with a mode "A" are both CardTokensTokensA; and Local<type> can be another collection's
  // type ("X" → LocalXTokens, "Local X" → object LocalXTokens). kotlinc rejects either as a conflicting declaration
  // (Swift and Dart keep the instances inside their type). Every top-level name is taken once: the types first (model()
  // keeps them unique), then per collection its Local<type> and each instance; one that is taken gets a counter
  // (CardTokensTokensA2).
  const top = new Set<string>([...cols.map((c) => c.type), ...(text.length ? [styles.textType] : []), ...(styles.effects.length ? [styles.effectType] : [])]);
  const claim = (base: string): string => { let name = base; for (let n = 2; top.has(name); n++) name = `${base}${n}`; top.add(name); return name; };
  const topOf = new Map<NativeCollection, { local: string; instances: Map<string, string> }>();
  for (const c of cols) {
    if (c.modes.length === 1) continue;
    const local = claim(`Local${c.type}`);
    topOf.set(c, { local, instances: new Map(c.modes.map((m) => [m.id, claim(`${c.type}${upperFirst(m.id)}`)])) });
  }
  for (const c of cols) {
    L.push("", `// Figma collection "${commentText(c.name)}"`);
    const [m0, m1] = c.modes;
    if (m1 === undefined) {
      L.push(`object ${c.type} {`, ...c.fields.map((f) => `    val ${f.id}: ${T[f.kind]} = ${lit(f.kind, valueIn(f, m0.name))} // ${commentText(f.source)}`), "}");
      continue;
    }
    // topOf holds every multi-mode collection (built just above), so a miss is a bug in this file, said loudly
    const names = topOf.get(c);
    if (names === undefined) throw new Error(`tokens-native: no top-level names for ${c.type}`);
    const inst = (id: string): string => { const n = names.instances.get(id); if (n === undefined) throw new Error(`tokens-native: no instance name for mode ${id} of ${c.type}`); return n; };
    L.push("@Immutable", `data class ${c.type}(`, ...c.fields.map((f) => `    val ${f.id}: ${T[f.kind]}, // ${commentText(f.source)}`), ")");
    for (const m of c.modes) L.push("", `val ${inst(m.id)} = ${c.type}(`, ...c.fields.map((f) => `    ${f.id} = ${lit(f.kind, valueIn(f, m.name))},`), ")");
    // The first mode whose NAME is not the default's (the hint names a theme the way a designer would). If
    // every mode shares the default's name — a shape doc-guards.ts does not reject — fall back to the
    // second mode by id (ids are unique, modeIds above) instead of throwing a TypeError.
    const active = c.modes.find((m) => m.name !== c.default) ?? m1;
    L.push("", `// Provide the active mode once, near the root: CompositionLocalProvider(${names.local} provides ${inst(active.id)}) { … }`,
      `val ${names.local} = staticCompositionLocalOf { ${inst(c.defaultId)} }`);
  }
  if (text.length) composeTypography(L, text, styles.textType, claim(`Local${styles.textType}`), styles.warnings);
  if (styles.effects.length) composeEffects(L, styles.effects, styles.effectType);
  const m3 = m3Plan(cols, styles.warnings);
  if (m3) {
    // a single-mode collection is an object (its fields read off the type); a themed one has an instance per mode
    const names = topOf.get(m3.col);
    const instOf = (m: NativeMode): string => {
      if (m3.col.modes.length === 1) return m3.col.type;
      const n = names && names.instances.get(m.id);
      if (n === undefined) throw new Error(`tokens-native: no instance name for mode ${m.id} of ${m3.col.type}`);
      return n;
    };
    const schemes = m3.schemes.map((x) => ({ ...x, inst: instOf(x.mode), name: claim(x.dark ? "DarkColorScheme" : "LightColorScheme") }));
    const light = schemes.find((x) => !x.dark), dark = schemes.find((x) => x.dark);
    L.splice(L.indexOf("import androidx.compose.runtime.Immutable"), 0, "import androidx.compose.material3.ColorScheme",
      ...(dark ? ["import androidx.compose.material3.darkColorScheme"] : []), ...(light ? ["import androidx.compose.material3.lightColorScheme"] : []));
    if (m3.baseline.length) styles.warnings.push(`Material 3 colour schemes written from collection "${m3.col.name}" with ${m3.roles.length} of ${M3_ROLES.length} roles; the other ${m3.baseline.length} keep Material's baseline colours (${m3.baseline.join(", ")}) — a component that reads one shows Material's default, not the design's colour${m3.baseline.some((r) => r.startsWith("surfaceContainer")) ? " (cards and navigation bars read surfaceContainer…)" : ""}`);
    L.push("", `// Material 3 colour schemes from Figma collection "${commentText(m3.col.name)}": ${m3.roles.length} of ${M3_ROLES.length} roles from it${m3.baseline.length ? `; the`
      + ` others keep Material's baseline (${m3.baseline.join(", ")})` : ""}.`,
      ...(m3.roles.some((r) => M3_SINCE_1_2.has(r.role)) ? ["// Needs androidx.compose.material3 1.2 or later (the surfaceBright / surfaceDim / surfaceContainer… roles)."] : []),
      ...(m3.fixed.length ? [`// Not written: ${m3.fixed.map((x) => commentText(x)).join(", ")} — the fixed roles are not in lightColorScheme() before material3 1.4.`] : []),
      `// MaterialTheme(colorScheme = ${light && dark ? `if (isSystemInDarkTheme()) ${dark.name} else ${light.name}` : (light || dark || { name: "" }).name}) { … }`);
    for (const x of schemes) {
      L.push("", `val ${x.name}: ColorScheme = ${x.dark ? "dark" : "light"}ColorScheme(`, ...m3.roles.map((r) => `    ${r.role} = ${x.inst}.${r.field.id},`), ")");
    }
  }
  return L.join("\n") + "\n";
}
function composeEffects(L: string[], effects: NativeEffect[], type: string): void {
  L.push("", "// Figma effect styles. A shadow is Compose's Shadow (1.9+): Modifier.dropShadow(shape, it) for each drop shadow, before the",
    "// background; Modifier.innerShadow(shape, it) for each inner one (…Inner), after it. Its radius is Figma's blur radius. A blur",
    "// (…Blur, …BackgroundBlur) is Figma's value: CSS's blur() takes half of it. Compose has no background blur built in.",
    `object ${type} {`);
  effects.forEach((e, i) => {
    L.push(...(i ? [""] : []), `    // ${commentText(e.source)} — ${EFFECT_LABEL[e.kind]}`);
    if (!("shadows" in e)) { L.push(`    val ${e.id}: Dp = ${num(e.radius)}.dp`); return; }
    L.push(`    val ${e.id}: List<Shadow> = listOf(`,
      ...e.shadows.map((x) => `        Shadow(radius = ${num(x.radius)}.dp, color = Color(${argb(x.color)}), spread = ${num(x.spread)}.dp, offset = DpOffset(${num(x.x)}.dp, ${num(x.y)}.dp)),`), "    )");
  });
  L.push("}");
}
/** Each family's constructor parameter in the Compose file. */
function familyIds(text: readonly NativeText[]): Map<string, string> {
  const famIds = new Map<string, string>();
  const taken = new Set(text.map((t) => t.id));
  for (const t of text) {
    if (t.family === undefined || famIds.has(t.family)) continue;
    let id = camel([t.family], ["Family"]);
    for (let n = 2, base = id; taken.has(id); n++) id = `${base}${n}`;
    taken.add(id);
    famIds.set(t.family, id);
  }
  return famIds;
}
// The text styles as one class: each Figma family a constructor parameter (Compose loads fonts from the app's resources,
// never by name), each style a TextStyle member. Lengths in px → sp, in percent of the size → em.
function composeTypography(L: string[], text: NativeText[], type: string, local: string, warnings: string[]): void {
  const famIds = familyIds(text);
  const len = (l: Len): string => "px" in l ? `${num(l.px)}.sp` : `${num(l.pct / 100)}.em`;
  const [firstFam] = famIds.values();
  L.push("", ...(firstFam === undefined ? ["// Figma text styles (none names a family: the platform font)."] : [
    "// Figma text styles. Compose loads a font from the app's resources (res/font, downloadable fonts), never by family name,",
    `// so each family is a parameter — ${type}(${firstFam} = FontFamily(Font(R.font.…), …)); FontFamily.Default until the app passes one.`]),
  "@Immutable", `class ${type}(`, ...[...famIds].map(([name, id]) => `    val ${id}: FontFamily = FontFamily.Default, // ${commentText(name)}`), ") {");
  text.forEach((t, i) => {
    const args: string[] = [];
    const famId = t.family === undefined ? undefined : famIds.get(t.family);
    if (famId !== undefined) args.push(`fontFamily = ${famId}`);
    if (t.weight !== undefined) args.push(`fontWeight = FontWeight(${Math.round(t.weight)})`);
    if (t.italic) args.push("fontStyle = FontStyle.Italic");
    if (t.size !== undefined) args.push(`fontSize = ${num(t.size)}.sp`);
    if (t.lineHeight) args.push(`lineHeight = ${len(t.lineHeight)}`, "lineHeightStyle = LineHeightStyle(alignment = LineHeightStyle.Alignment.Center, trim = LineHeightStyle.Trim.None)");
    if (t.letterSpacing) args.push(`letterSpacing = ${len(t.letterSpacing)}`);
    if (t.decoration) args.push(`textDecoration = TextDecoration.${t.decoration === "underline" ? "Underline" : "LineThrough"}`);
    if (smallCaps(t).length) args.push(`fontFeatureSettings = ${kotlinStr(smallCaps(t).join(", "))}`);
    if (!args.length) warnings.push(`text style "${t.source}": no value Compose's TextStyle holds — written as TextStyle()`);
    L.push(...(i ? [""] : []), `    // ${commentText(t.source)}${caseNote(t, "not a TextStyle field: transform the string")}${extraNote(t)}`,
      `    val ${t.id}: TextStyle = TextStyle(`, ...args.map((a) => `        ${a},`), "    )");
  });
  L.push("}", "", `// Provide it once, near the root: CompositionLocalProvider(${local} provides ${type}(…)) { … }`, `val ${local} = staticCompositionLocalOf { ${type}() }`);
}

// ------------------------------------------------------------------------------------ swiftui
// Only a light/dark pair follows the system color scheme. Any other axis (desktop/mobile, brand,
// contrast) is the app's decision — name a real member instead of `.dark`, which would not compile.
function swiftModeHint(c: NativeCollection): string {
  const ids = c.modes.map((m) => m.id);
  if (ids.includes("light") && ids.includes("dark")) return "colorScheme == .dark ? .dark : .light" + (ids.length > 2 ? ` /* also: ${ids.filter((i) => i !== "light" && i !== "dark").map((i) => "." + i).join(", ")} */` : "");
  return `.${(c.modes.find((m) => m.name !== c.default) || c.modes[0]).id} /* one of: ${ids.map((i) => "." + i).join(", ")} — the app picks */`;
}

const swiftColor = (raw: unknown): string => {
  const h = hexOf(raw);
  const chan = (i: number): string => num(parseInt(h.slice(i, i + 2), 16) / 255);
  return `Color(.sRGB, red: ${chan(1)}, green: ${chan(3)}, blue: ${chan(5)}, opacity: ${h.length === 9 ? chan(7) : "1"})`;
};
function swiftui(cols: NativeCollection[], styles: NativeStyles): string {
  const T: Record<NativeKind, string> = { color: "Color", dimension: "CGFloat", fontSize: "CGFloat", number: "Double", bool: "Bool", string: "String" };
  const lit = (k: NativeKind, r: Concrete): string => {
    if (r === FULL) return ".infinity";
    if (k === "color") return swiftColor(r);
    return k === "bool" ? bool(r) : k === "string" ? swiftStr(r) : num(r);
  };
  const L = [`// ${HEADER}`, "import SwiftUI"];
  for (const c of cols) {
    L.push("", `// Figma collection "${commentText(c.name)}"`);
    if (c.modes.length === 1) {
      L.push(`public enum ${c.type} {`, ...c.fields.map((f) => `    public static let ${f.id}: ${T[f.kind]} = ${lit(f.kind, valueIn(f, c.modes[0].name))} // ${commentText(f.source)}`), "}");
      continue;
    }
    // Sendable: the `static let` modes below are globals, which Swift 6 rejects for a non-Sendable type
    // (a PUBLIC struct is never inferred Sendable). Equatable: lets SwiftUI skip work when the
    // environment value did not change. The explicit init is public because the synthesized one is
    // internal — a DesignSystem package's consumer could not build a variant theme (preview, white-label).
    L.push(`public struct ${c.type}: Sendable, Equatable {`, ...c.fields.map((f) => `    public let ${f.id}: ${T[f.kind]} // ${commentText(f.source)}`), "",
      `    public init(${c.fields.map((f) => `${f.id}: ${T[f.kind]}`).join(", ")}) {`, ...c.fields.map((f) => `        self.${f.id} = ${f.id}`), "    }");
    for (const m of c.modes) L.push("", `    public static let ${m.id} = ${c.type}(`, c.fields.map((f) => `        ${f.id}: ${lit(f.kind, valueIn(f, m.name))}`).join(",\n"), "    )");
    const env = c.type.charAt(0).toLowerCase() + c.type.slice(1);
    const defId = c.defaultId;
    L.push("}", "", `private struct ${c.type}Key: EnvironmentKey { static let defaultValue = ${c.type}.${defId} }`,
      "public extension EnvironmentValues {", `    // Set once near the root: .environment(\\.${env}, ${swiftModeHint(c)}); read with @Environment(\\.${env}).`,
      `    var ${env}: ${c.type} {`, `        get { self[${c.type}Key.self] }`, `        set { self[${c.type}Key.self] = newValue }`, "    }", "}");
  }
  if (styles.text.length) swiftTypography(L, styles.text, styles.textType, styles.warnings);
  if (styles.effects.length) swiftEffects(L, styles.effects, styles.effectType);
  return L.join("\n") + "\n";
}
function swiftEffects(L: string[], effects: NativeEffect[], type: string): void {
  L.push("", "// Figma effect styles. A ShadowToken keeps Figma's values; `.style` is SwiftUI's ShadowStyle (radius halved, as SwiftUI's",
    "// shadow radius is about half of Figma's blur): Rectangle().fill(.white.shadow(token.style)). SwiftUI's shadows have no",
    "// spread — kept here for a shape drawn that much larger. A blur (…Blur, …BackgroundBlur) is Figma's value: CSS's blur() takes half.",
    "public struct ShadowToken: Sendable, Equatable {",
    "    public let color: Color", "    /// Figma's blur radius", "    public let radius: CGFloat", "    public let x: CGFloat", "    public let y: CGFloat",
    "    public let spread: CGFloat", "    public let inner: Bool", "",
    "    public init(color: Color, radius: CGFloat, x: CGFloat, y: CGFloat, spread: CGFloat, inner: Bool) {",
    "        self.color = color", "        self.radius = radius", "        self.x = x", "        self.y = y", "        self.spread = spread", "        self.inner = inner", "    }",
    "}", "",
    "@available(iOS 16, macOS 13, tvOS 16, watchOS 9, *)",
    "public extension ShadowToken {",
    "    var style: ShadowStyle {",
    "        inner ? .inner(color: color, radius: radius / 2, x: x, y: y) : .drop(color: color, radius: radius / 2, x: x, y: y)",
    "    }",
    "}", "",
    `public enum ${type} {`);
  for (const e of effects) {
    L.push(`    /// ${commentText(e.source)} — ${EFFECT_LABEL[e.kind]}`);
    if (!("shadows" in e)) { L.push(`    public static let ${e.id}: CGFloat = ${num(e.radius)}`); continue; }
    L.push(`    public static let ${e.id}: [ShadowToken] = [`,
      ...e.shadows.map((x) => `        ShadowToken(color: ${swiftColor(x.color)}, radius: ${num(x.radius)}, x: ${num(x.x)}, y: ${num(x.y)}, spread: ${num(x.spread)}, inner: ${x.inner}),`), "    ]");
  }
  L.push("}");
}
// SwiftUI.Font.Weight for a CSS weight: the nearest hundred (SwiftUI has nine; 100 is .thin, 200 .ultraLight as the
// font files name them — Thin, ExtraLight/UltraLight).
const SWIFT_WEIGHTS = ["thin", "ultraLight", "light", "regular", "medium", "semibold", "bold", "heavy", "black"];
const swiftWeight = (w: number): string => SWIFT_WEIGHTS[Math.min(8, Math.max(0, Math.round(w / 100) - 1))] ?? "regular";
// SwiftUI's Font holds the face and size only; line height and tracking are View modifiers. So a style is a struct of
// all of it, and .textStyle(_:) applies the three. Line height becomes lineSpacing — the space SwiftUI adds BETWEEN
// lines — measured against the font's own line height (UIKit / AppKit metrics). The support types are emitted only
// with the styles, so a file without any stays SwiftUI-only.
function swiftTypography(L: string[], text: NativeText[], type: string, warnings: string[]): void {
  const rows: string[] = [];
  for (const t of text) {
    if (t.size === undefined) { warnings.push(`text style "${t.source}": no font size — SwiftUI's Font needs one, so it is left out of the Swift file`); continue; }
    const size = t.size;
    const pts = (l: Len | undefined): string | null => l === undefined ? null : num("px" in l ? l.px : size * l.pct / 100);
    const family = t.family === undefined || APPLE_SYSTEM_FAMILY.test(t.family) ? "nil" : swiftStr(t.family);
    const lh = pts(t.lineHeight), ls = pts(t.letterSpacing);
    const notes = `${systemNote(t)}${t.decoration ? ` · Figma decoration: ${t.decoration} (apply .${t.decoration === "underline" ? "underline" : "strikethrough"}())` : ""}${t.textCase === "upper" || t.textCase === "lower" ? ` · Figma case: ${t.textCase} (apply .textCase(.${t.textCase}case))` : caseNote(t, "not a Font property: transform the string")}${smallCaps(t).length ? ` · Figma case: ${t.textCase} (apply .font(style.font.smallCaps()${smallCaps(t).length > 1 ? ".uppercaseSmallCaps()" : ""}))` : ""}`;
    rows.push(`    /// ${commentText(t.source)}${notes}${extraNote(t)}`,
      `    public static let ${t.id} = TextStyleToken(family: ${family}, size: ${num(size)}, weight: .${swiftWeight(t.weight ?? 400)}, italic: ${t.italic}, lineHeight: ${lh ?? "nil"}, tracking: ${ls ?? "0"})`);
  }
  if (!rows.length) return;
  L.splice(L.indexOf("import SwiftUI") + 1, 0, "#if canImport(UIKit)", "import UIKit", "#elseif canImport(AppKit)", "import AppKit", "#endif");
  L.push("", "// Figma text styles. SwiftUI's Font holds the face and size; line height and letter spacing are separate modifiers,",
    "// so each style is a TextStyleToken and Text(…).textStyle(_:) applies all three. A family must be registered with the app",
    "// (UIAppFonts / ATSApplicationFontsPath); nil is the system font.",
    "public struct TextStyleToken: Sendable, Equatable {",
    "    public let family: String?",
    "    public let size: CGFloat",
    "    public let weight: Font.Weight",
    "    public let italic: Bool",
    "    /// Figma's line height in points; nil is the font's own (Figma \"Auto\")",
    "    public let lineHeight: CGFloat?",
    "    /// letter spacing in points",
    "    public let tracking: CGFloat",
    "",
    "    public init(family: String?, size: CGFloat, weight: Font.Weight, italic: Bool, lineHeight: CGFloat?, tracking: CGFloat) {",
    "        self.family = family", "        self.size = size", "        self.weight = weight", "        self.italic = italic",
    "        self.lineHeight = lineHeight", "        self.tracking = tracking", "    }",
    "",
    "    public var font: Font {",
    "        let base = family.map { Font.custom($0, size: size) } ?? Font.system(size: size)",
    "        return italic ? base.weight(weight).italic() : base.weight(weight)",
    "    }",
    "",
    "    /// What .lineSpacing adds between lines so each is `lineHeight` tall: the gap over the family's own line height (the",
    "    /// system font's when the family is not registered with the app).",
    "    public var lineSpacing: CGFloat {",
    "        guard let lineHeight else { return 0 }",
    "        #if canImport(UIKit)",
    "        let face = family.flatMap { UIFont.familyNames.contains($0) ? UIFont(descriptor: UIFontDescriptor(fontAttributes: [.family: $0]), size: size) : nil }",
    "        let natural = (face ?? UIFont.systemFont(ofSize: size)).lineHeight",
    "        #elseif canImport(AppKit)",
    "        let face = family.flatMap { NSFontManager.shared.availableFontFamilies.contains($0) ? NSFont(descriptor: NSFontDescriptor(fontAttributes: [.family: $0]), size: size) : nil }",
    "        let f = face ?? NSFont.systemFont(ofSize: size)",
    "        let natural = f.ascender - f.descender + f.leading",
    "        #else",
    "        let natural = lineHeight // no font metrics to measure against: no extra spacing",
    "        #endif",
    "        return max(0, lineHeight - natural)",
    "    }",
    "}",
    "",
    "@available(iOS 16, macOS 13, tvOS 16, watchOS 9, *)",
    "public extension View {",
    "    /// A Figma text style: its font, tracking and line spacing.",
    "    func textStyle(_ style: TextStyleToken) -> some View {",
    "        font(style.font).tracking(style.tracking).lineSpacing(style.lineSpacing)",
    "    }",
    "}",
    "",
    `public enum ${type} {`, ...rows, "}");
}

// ------------------------------------------------------------------------------------ flutter
function flutter(cols: NativeCollection[], styles: NativeStyles): string {
  const T: Record<NativeKind, string> = { color: "Color", dimension: "double", fontSize: "double", number: "double", bool: "bool", string: "String" };
  const lit = (k: NativeKind, r: Concrete): string => r === FULL ? "double.infinity" : k === "color" ? `Color(${argb(r)})` : k === "bool" ? bool(r) : k === "string" ? dartStr(r) : num(r);
  // `this.` on the field: lerp's parameters are `other` and `t`, so a token named either would otherwise read the
  // parameter (lerpDouble(other, …) does not compile; lerpDouble(t, other.t, t) does, and lerps the wrong value).
  const lerp = (f: NativeField): string => f.kind === "color" ? `Color.lerp(this.${f.id}, other.${f.id}, t)!` : T[f.kind] === "double" ? `lerpDouble(this.${f.id}, other.${f.id}, t)!` : `t < 0.5 ? this.${f.id} : other.${f.id}`;
  // Each import only when the file uses it: an unused one is a dart analyze warning in the consumer's project. A themed
  // collection needs material (ThemeExtension, @immutable) and, with a double field, dart:ui's lerpDouble; a
  // constants-only file needs material for Color alone.
  const themed = cols.filter((c) => c.modes.length > 1);
  const needsLerpDouble = themed.some((c) => c.fields.some((f) => f.kind !== "color" && T[f.kind] === "double"));
  const needsMaterial = themed.length > 0 || cols.some((c) => c.fields.some((f) => f.kind === "color")) || styles.text.length > 0 || styles.effects.some((e) => "shadows" in e);
  const L = [`// ${HEADER}`, "// ignore_for_file: constant_identifier_names",
    ...(needsLerpDouble ? ["import 'dart:ui' show lerpDouble;"] : []), ...(needsLerpDouble && needsMaterial ? [""] : []),
    ...(needsMaterial ? ["import 'package:flutter/material.dart';"] : [])];
  for (const c of cols) {
    L.push("", `/// Figma collection "${commentText(c.name)}"`);
    if (c.modes.length === 1) {
      L.push(`abstract final class ${c.type} {`, ...c.fields.map((f) => `  static const ${T[f.kind]} ${f.id} = ${lit(f.kind, valueIn(f, c.modes[0].name))}; // ${commentText(f.source)}`), "}");
      continue;
    }
    L.push(`/// Register per theme: ThemeData(extensions: [${c.type}.${c.modes[0].id}]); read: Theme.of(context).extension<${c.type}>()!`, "@immutable",
      `class ${c.type} extends ThemeExtension<${c.type}> {`, `  const ${c.type}({`, ...c.fields.map((f) => `    required this.${f.id},`), "  });", "",
      ...c.fields.map((f) => `  final ${T[f.kind]} ${f.id}; // ${commentText(f.source)}`));
    for (const m of c.modes) L.push("", `  static const ${m.id} = ${c.type}(`, ...c.fields.map((f) => `    ${f.id}: ${lit(f.kind, valueIn(f, m.name))},`), "  );");
    L.push("", "  @override", `  ${c.type} copyWith({`, ...c.fields.map((f) => `    ${T[f.kind]}? ${f.id},`), "  }) {", `    return ${c.type}(`,
      ...c.fields.map((f) => `      ${f.id}: ${f.id} ?? this.${f.id},`), "    );", "  }", "", "  @override",
      `  ${c.type} lerp(ThemeExtension<${c.type}>? other, double t) {`, `    if (other is! ${c.type}) return this;`, `    return ${c.type}(`,
      ...c.fields.map((f) => `      ${f.id}: ${lerp(f)},`), "    );", "  }", "}");
  }
  if (styles.text.length) flutterTypography(L, styles.text, styles.textType, styles.warnings);
  if (styles.effects.length) flutterEffects(L, styles.effects, styles.effectType);
  return L.join("\n") + "\n";
}
function flutterEffects(L: string[], effects: NativeEffect[], type: string): void {
  L.push("", "/// Figma effect styles. A shadow list is BoxDecoration(boxShadow: …); BoxShadow's blurRadius is Figma's radius. An inner",
    "/// shadow (…Inner) has no BoxShadow form — Flutter has no inset shadow — so that list is its values, for a package or a",
    "/// CustomPainter. A blur (…Blur, …BackgroundBlur) is Figma's value: ImageFilter.blur's sigma is half of it.",
    `abstract final class ${type} {`);
  effects.forEach((e, i) => {
    L.push(...(i ? [""] : []), `  /// ${commentText(e.source)} — ${EFFECT_LABEL[e.kind]}`);
    if (!("shadows" in e)) { L.push(`  static const double ${e.id} = ${num(e.radius)};`); return; }
    L.push(`  static const List<BoxShadow> ${e.id} = [`,
      ...e.shadows.map((x) => `    BoxShadow(color: Color(${argb(x.color)}), offset: Offset(${num(x.x)}, ${num(x.y)}), blurRadius: ${num(x.radius)}, spreadRadius: ${num(x.spread)}),`), "  ];");
  });
  L.push("}");
}
// FontWeight.w100 … w900: the nearest hundred.
const hundred = (w: number): number => Math.min(900, Math.max(100, Math.round(w / 100) * 100));
// Flutter's `height` is a multiple of the font size and its letterSpacing is in logical pixels; leadingDistribution
// even splits the extra line height above and below the text, as Figma does.
function flutterTypography(L: string[], text: NativeText[], type: string, warnings: string[]): void {
  L.push("", "/// Figma text styles. A family is the name declared under `fonts:` in pubspec.yaml.", `abstract final class ${type} {`);
  text.forEach((t, i) => {
    const args: string[] = [];
    if (t.family !== undefined && !APPLE_SYSTEM_FAMILY.test(t.family)) args.push(`fontFamily: ${dartStr(t.family)}`);
    if (t.size !== undefined) args.push(`fontSize: ${num(t.size)}`);
    if (t.weight !== undefined) args.push(`fontWeight: FontWeight.w${hundred(t.weight)}`);
    if (t.italic) args.push("fontStyle: FontStyle.italic");
    if (t.lineHeight) {
      const lh = t.lineHeight;
      const height = "pct" in lh ? lh.pct / 100 : t.size === undefined ? null : lh.px / t.size;
      if (height === null) warnings.push(`text style "${t.source}": a line height in px has no Flutter \`height\` (a multiple of the font size) without a font size — left out of the Dart file`);
      else args.push(`height: ${num(height)}`, "leadingDistribution: TextLeadingDistribution.even");
    }
    if (t.letterSpacing) {
      const ls = lenPx(t.letterSpacing, t.size);
      if (ls === null) warnings.push(`text style "${t.source}": a percent letter spacing has no logical-pixel value without a font size — left out of the Dart file`);
      else args.push(`letterSpacing: ${num(ls)}`);
    }
    if (t.decoration) args.push(`decoration: TextDecoration.${t.decoration === "underline" ? "underline" : "lineThrough"}`);
    if (smallCaps(t).length) args.push(`fontFeatures: [${smallCaps(t).map((x) => `FontFeature.enable(${dartStr(x)})`).join(", ")}]`);
    L.push(...(i ? [""] : []), `  /// ${commentText(t.source)}${systemNote(t)}${caseNote(t, "not a TextStyle field: transform the string")}${extraNote(t)}`,
      `  static const TextStyle ${t.id} = TextStyle(`, ...args.map((a) => `    ${a},`), "  );");
  });
  L.push("}");
}

// ------------------------------------------------------------------------------------ react-native
function reactNative(cols: NativeCollection[], styles: NativeStyles): string {
  const T: Record<NativeKind, string> = { color: "string", dimension: "number", fontSize: "number", number: "number", bool: "boolean", string: "string" };
  const lit = (k: NativeKind, r: Concrete): string => r === FULL ? "9999" : k === "color" ? str(hexOf(r)) : k === "bool" ? bool(r) : k === "string" ? str(r) : num(r);
  const L = [`// ${HEADER}`, "// Numbers are density-independent units, as React Native styles expect. Pick a mode with useColorScheme()."];
  for (const c of cols) {
    const v = c.type.charAt(0).toLowerCase() + c.type.slice(1);
    L.push("", `/** Figma collection "${commentText(c.name)}" */`);
    if (c.modes.length === 1) {
      L.push(`export const ${v} = {`, ...c.fields.map((f) => `  ${f.id}: ${lit(f.kind, valueIn(f, c.modes[0].name))}, // ${commentText(f.source)}`), "} as const;");
      continue;
    }
    L.push(`export interface ${c.type} {`, ...c.fields.map((f) => `  ${f.id}: ${T[f.kind]}; // ${commentText(f.source)}`), "}", "",
      `export type ${c.type}Mode = ${c.modes.map((m) => str(m.id)).join(" | ")};`, `export const ${v}DefaultMode: ${c.type}Mode = ${str(c.defaultId)};`, "",
      `export const ${v}: Record<${c.type}Mode, ${c.type}> = {`);
    for (const m of c.modes) L.push(`  ${m.id}: {`, ...c.fields.map((f) => `    ${f.id}: ${lit(f.kind, valueIn(f, m.name))},`), "  },");
    L.push("};");
  }
  if (styles.text.length) rnTypography(L, styles.text, styles.textType, styles.warnings);
  if (styles.effects.length) rnEffects(L, styles.effects, styles.effectType);
  return L.join("\n") + "\n";
}
function rnEffects(L: string[], effects: NativeEffect[], type: string): void {
  const v = type.charAt(0).toLowerCase() + type.slice(1);
  L.push("", "/** Figma effect styles. A shadow list is the boxShadow style (React Native 0.76+, New Architecture); blurRadius is Figma's",
    " *  radius. Several shadows are in reverse of Figma's list: boxShadow paints its first on top, as CSS does, and Figma its last.",
    " *  A blur (…Blur, …BackgroundBlur) is Figma's value: the blur filter takes half of it. */", `export const ${v} = {`);
  for (const e of effects) {
    L.push(`  /** ${commentText(e.source)} — ${EFFECT_LABEL[e.kind]} */`);
    if (!("shadows" in e)) { L.push(`  ${e.id}: ${num(e.radius)},`); continue; }
    // boxShadow is CSS's box-shadow: the first of the list is painted on top (React Native's RCTBoxShadow.mm and
    // BackgroundStyleApplicator.kt both say so). Figma paints its last effect on top, so the list is reversed, as in tokens.css.
    L.push(`  ${e.id}: [${[...e.shadows].reverse().map((x) => `{ offsetX: ${num(x.x)}, offsetY: ${num(x.y)}, blurRadius: ${num(x.radius)}, spreadDistance: ${num(x.spread)}, color: ${str(hexOf(x.color))}${x.inner ? ", inset: true" : ""} }`).join(", ")}],`);
  }
  L.push("} as const;");
}
// React Native's text style: lengths in dp (a percent of the font size needs the size), fontWeight a string,
// textTransform for Figma's upper / lower / title case.
const RN_CASE = new Map([["upper", "uppercase"], ["lower", "lowercase"], ["title", "capitalize"]]);
function rnTypography(L: string[], text: NativeText[], type: string, warnings: string[]): void {
  const v = type.charAt(0).toLowerCase() + type.slice(1);
  L.push("", "/** Figma text styles, as React Native text style objects. A family is the font's name as linked into the app. */", `export const ${v} = {`);
  for (const t of text) {
    const props: string[] = [];
    if (t.family !== undefined && !APPLE_SYSTEM_FAMILY.test(t.family)) props.push(`fontFamily: ${str(t.family)}`);
    if (t.size !== undefined) props.push(`fontSize: ${num(t.size)}`);
    if (t.weight !== undefined) props.push(`fontWeight: "${hundred(t.weight)}"`);
    if (t.italic) props.push(`fontStyle: "italic"`);
    for (const [what, prop, l] of [["line height", "lineHeight", t.lineHeight], ["letter spacing", "letterSpacing", t.letterSpacing]] as const) {
      if (!l) continue;
      const px = lenPx(l, t.size);
      if (px === null) warnings.push(`text style "${t.source}": a percent ${what} has no dp value without a font size — left out of the React Native file`);
      else props.push(`${prop}: ${num(px)}`);
    }
    if (t.decoration) props.push(`textDecorationLine: "${t.decoration === "underline" ? "underline" : "line-through"}"`);
    const tc = t.textCase === undefined ? undefined : RN_CASE.get(t.textCase);
    if (tc !== undefined) props.push(`textTransform: "${tc}"`);
    // fontVariant small-caps is smcp; React Native has no c2sc, so forced small caps stays lower case → small caps only.
    // Asserted mutable: `as const` would make it readonly, which React Native's TextStyle (fontVariant?: FontVariant[]) rejects.
    if (smallCaps(t).length) props.push(`fontVariant: ["small-caps"] as "small-caps"[]`);
    const forced = t.textCase === "small_caps_forced" ? " · Figma case: small_caps_forced (React Native has no capitals-to-small-caps variant: capitals stay capitals)" : "";
    L.push(`  /** ${commentText(t.source)}${systemNote(t)}${tc === undefined ? caseNote(t, "no textTransform for it") : ""}${forced}${extraNote(t)} */`, `  ${t.id}: { ${props.join(", ")} },`);
  }
  L.push("} as const;");
}

const EMIT: Record<string, Emit> = { compose, swiftui, flutter, "react-native": reactNative };

function platformOf(name: unknown): string | null {
  const key = String(name || "").toLowerCase();
  const p = PROFILE_ALIASES[key] || key;
  return PLATFORMS[p] ? p : null;
}

// → { file, text, warnings[] }. `platform` accepts a build-screen profile name too (android-compose).
function toNative(designSystem: TokensDoc | null | undefined, platform: unknown, opts?: NativeOpts): NativeFile {
  const p = platformOf(platform);
  if (!p) throw new Error(`unknown native platform "${String(platform)}" — use one of: ${Object.keys(PLATFORMS).join(", ")}`);
  const warnings: string[] = [];
  const { cols, taken } = model(designSystem, warnings, opts);
  const textType = freeTypeName("Typography", taken);
  const effectType = freeTypeName("Effect", taken);
  const styles: NativeStyles = {
    text: textModel(opts && opts.textStyles, designSystem, textType, warnings), textType,
    effects: effectModel(opts && opts.effectStyles, designSystem, effectType, warnings), effectType, warnings,
  };
  // Swift's \u{n} names a Unicode scalar, which a lone UTF-16 surrogate is not: swiftStr writes U+FFFD for it — said here
  if (p === "swiftui") for (const c of cols) for (const f of c.fields) if (f.kind === "string") for (const [m, v] of Object.entries(f.values)) {
    if (v !== FULL && LONE_SURROGATE.test(String(v))) warnings.push(`${f.source} (mode ${m}): a lone UTF-16 surrogate has no Swift spelling (\\u{n} takes Unicode scalars only), so it is written as U+FFFD`);
  }
  // platformOf accepted p by a truthiness test on PLATFORMS, and EMIT has the same keys (and the same
  // inherited ones), so this never fires
  const target = PLATFORMS[p], emit = EMIT[p];
  if (target === undefined || emit === undefined) throw new Error(`tokens-native: platform "${p}" has no emitter`);
  const respelled = [...cols.flatMap((c) => c.fields), ...styles.text, ...styles.effects].filter((r) => isRespelled(r.source)).map((r) => ({ name: r.source, id: r.id }));
  if (respelled.length) warnings.push(respelledNote(target.file, respelled, "as an identifier has to be on every platform") + " — each one's comment has its Figma name");
  return { file: target.file, text: emit(cols, styles, opts), warnings };
}

/** What the native file calls each type, mode, token and style, as the app's code reads it, in the export's order: for
 *  token-renames.ts, which compares two of these. A mode's instance or `Local…` in Compose that had to take a counter is
 *  given without it. */
export function nativeNames(designSystem: TokensDoc | null | undefined, platform: unknown, opts?: NativeOpts): NameRows {
  const p = platformOf(platform), quiet: string[] = [];
  const { cols, taken, members } = model(designSystem, quiet, opts);
  const of = (type: string): string => (p === "react-native" ? type.charAt(0).toLowerCase() + type.slice(1) : type);
  const rows: NameRow[] = [];
  const member = (type: string, figma: string, id: string, key?: string | null, commented = true): void => {
    const plain = key === undefined ? undefined : camel(segs(figma));
    rows.push({ figma, name: `${of(type)}.${id}`, word: id, commented, ...(plain === undefined ? {} : { also: [...(key ? [disambiguated(plain, key, "native")] : []), plain] }) });
  };
  cols.forEach((c, i) => {
    rows.push({ figma: c.name, name: of(c.type) });
    if (p === "react-native") rows.push({ figma: c.name, name: c.type });
    if (p === "compose") rows.push({ figma: c.name, name: `Local${c.type}` });
    for (const m of c.modes) { if (p === "compose") rows.push({ figma: `${c.name}, mode ${m.name}`, name: c.type + upperFirst(m.id) }); else member(c.type, `${c.name}, mode ${m.name}`, m.id, undefined, false); }
    for (const x of members[i] ?? []) member(c.type, x.figma, x.id, x.key);
  });
  const textType = freeTypeName("Typography", taken), effectType = freeTypeName("Effect", taken);
  const text = textModel(opts && opts.textStyles, designSystem, textType, quiet);
  // The styles' types have a name a collection can have had (token-renames.ts NameRow.inUse), whether there are styles or not.
  for (const [type, what] of [[textType, "text styles"], [effectType, "effect styles"]] as const) for (const name of new Set([of(type), type])) rows.push({ figma: what, name, inUse: true });
  for (const t of text) member(textType, t.source, t.id);
  if (p === "compose") for (const [family, id] of familyIds(text)) rows.push({ figma: `font ${family}`, name: id });
  for (const e of effectModel(opts && opts.effectStyles, designSystem, effectType, quiet)) member(effectType, e.source, e.id);
  return rows;
}

export { toNative, platformOf, PLATFORMS };

// Components / instances: main-component name, prop references, overrides, and the whole-file
// design-system catalog (variables + styles + component/variant catalog + hygiene).
import type {
  IrNode, CatalogComponent, CatalogVariant, ComponentPropDef,
  DesignSystemDoc, StyleMeta, PaintStyle as IrPaintStyle, TextStyle as IrTextStyle,
  EffectStyle as IrEffectStyle, GridStyle as IrGridStyle, AnimationStyle as IrAnimationStyle,
} from "../../bridge/src/doc-types.ts";
import { ifDefined } from "../../bridge/src/json-util.ts";
import { propName, propType, errMsg, nonEmpty, putNonEmpty, exportedAt, isList } from "./util";
import { loadAllPages } from "./state";
import { run } from "./run";
import { checkCancelled, enterPage } from "./progress";
import { simplifyFills } from "./paint";
import { simplifyEffects } from "./effects";
import { nodeVisuals } from "./node-visuals";
import { serialize } from "./serialize";
import { simplifyGrids } from "./layout";
import { lineH, letterS } from "./text";
import { dumpVariables, resolveBoundMap } from "./variables";
import { collectLibraryComponents } from "./libraries";
import { customAnimationEntries } from "./motion";

// ComponentNode/ComponentSetNode carry their own visual properties (fills/strokes/effects/
// cornerRadius/opacity/blendMode), same as every other SceneNode per the Plugin API, and — unlike
// getCSSAsync/exportAsync/measurements — reading them costs nothing extra: they are plain synchronous
// property getters (Figma's own API only marks the genuinely expensive calls with an `Async` suffix),
// so there is no reason to gate them behind an opt-in flag the way the page-walk read options are.
// node-visuals.ts reads them, the same module the page walk uses, so a catalog entry carries the same
// values (a rounded radius, a fully rounded corner as half the shorter side + radiusFull) as a page walk.
function componentVisuals(node: ComponentNode | ComponentSetNode): ReturnType<typeof nodeVisuals> {
  return nodeVisuals(node, { w: node.width, h: node.height });
}

// A variant's own prop VALUES (not definitions — componentPropertyDefinitions throws on a variant).
// variantProperties is deprecated for INSTANCES (use InstanceNode.componentProperties instead), but
// NOT deprecated for components/variants in a component set — `main` here is the main COMPONENT node,
// so this read is the supported path — prefer it when present, else parse the name Figma guarantees is
// "Prop=Val, ...".
function variantValues(main: ComponentNode): Record<string, string> | undefined {
  try {
    if (main.variantProperties && Object.keys(main.variantProperties).length) return { ...main.variantProperties };
  } catch (e) {}
  const name: string = main.name || "";
  const out: Record<string, string> = {};
  for (const part of name.split(",")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k && v) out[k] = v;
  }
  return nonEmpty(out);
}

// Per-variant visual/layout truth (opt-in, the variantVisuals read): the master COMPONENT itself, not
// the COMPONENT_SET wrapper's own selection-chrome visuals. Depth-capped well below serialize.ts's
// MAX_DEPTH (this rides along on --design-system, which is documented as cheap) and walked with asset
// policy "none" — a design-system pull has no asset manifest path, so a real exportAsync render here
// would silently orphan files no writer ever looks for. The policy is the walk's own argument, not the
// run's skipAssets read flipped across the await: that counted every variant graphic as a --no-assets skip.
const VARIANT_WALK_DEPTH = 3;
function serializeVariant(main: ComponentNode): Promise<IrNode | null> {
  return serialize(main, 60 - VARIANT_WALK_DEPTH, undefined, undefined, undefined, "none"); // depth budget: MAX_DEPTH - N levels below main
}

// The component + variant catalog across every page (a feature's states live here).
// Pushes naming/variant-explosion notes into `hygiene`; per-page and per-component failures are
// WARNED, never swallowed — an empty catalog must be distinguishable from "this page has none".
async function collectComponentCatalog(hygiene: string[], asLibrary?: boolean): Promise<CatalogComponent[]> {
  const variantVisuals = run().reads.variantVisuals;
  const components: CatalogComponent[] = [];
  const pendingPublish: { entry: CatalogComponent; node: ComponentNode | ComponentSetNode }[] = [];
  const seenNames = new Set<string>();
  const variantsBySet = new Map<string, ComponentNode[]>(); // setId -> variant COMPONENT nodes, collected in the same pass
  const entriesBySetId = new Map<string, CatalogComponent>(); // setId -> that COMPONENT_SET's catalog entry
  const standalone: { entry: CatalogComponent; node: ComponentNode }[] = []; // standalone COMPONENTs to walk once the flag is restored
  // findAllWithCriteria is the extractor's one full-document traversal, and the Plugin API docs call
  // out invisible instance children as its main cost ("several times faster in large documents").
  // A COMPONENT/COMPONENT_SET is never nested inside an instance, so skipping them loses no catalog
  // entry. Scoped to this traversal and restored in `finally` — serialize() deliberately KEEPS hidden
  // nodes, so the flag must not leak into the node walk.
  const prevSkip = figma.skipInvisibleInstanceChildren;
  try {
    try { figma.skipInvisibleInstanceChildren = true; } catch (e) {}
    // This is the extractor's OTHER multi-page walk (findAllWithCriteria over every page), and on a
    // design-system file it is the slow half of a --design-system pull, which has no page walk to
    // report progress from at all. Same two safe-point rules as collect.ts: cancel between pages,
    // announce the boundary unthrottled. `catalogPages` is read once — figma.root.children is a getter
    // that materialises a fresh wrapper array on every read.
    const catalogPages = figma.root.children;
    let catalogIndex = 0;
    for (const page of catalogPages) {
      checkCancelled();
      enterPage("design-system", ++catalogIndex, catalogPages.length, page.name, page.id, { components: components.length });
      let nodes: Array<ComponentNode | ComponentSetNode> = [];
      // A page that failed to load throws here (dynamic-page access) — report which page went missing.
      try {
        nodes = page.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] });
      } catch (e) {
        run().warn("component catalog: page '" + page.name + "' could not be traversed (" + errMsg(e) + ") — its components are missing");
        continue;
      }
      for (const n of nodes) {
        if (n.type === "COMPONENT" && n.parent && n.parent.type === "COMPONENT_SET") {
          // A variant — findAllWithCriteria already found it in this same traversal, so record it for
          // the visuals pass below rather than walking the tree a second time to re-find it.
          if (variantVisuals) {
            const list = variantsBySet.get(n.parent.id);
            if (list) list.push(n); else variantsBySet.set(n.parent.id, [n]);
          }
          continue;
        }
        const entry: CatalogComponent = { name: n.name, id: n.id, type: n.type, page: page.name, pageId: page.id };
        if (n.description) entry.description = n.description; // free intent annotation (Code Connect stand-in)
        if (n.remote) entry.remote = true; // consumed library component vs a local one
        if (n.key) entry.key = n.key; // publish key — resolves INSTANCE_SWAP preferredValues keys back to this catalog
        if (isList(n.documentationLinks) && n.documentationLinks.length) entry.docs = n.documentationLinks.map((d) => d.uri).filter(Boolean);
        try {
          const defs = n.componentPropertyDefinitions;
          if (defs && Object.keys(defs).length) {
            const props: Record<string, ComponentPropDef> = {};
            entry.props = props;
            let variantCombos = 1;
            // The per-definition binding lookups are independent of each other, so fan them out ONCE
            // instead of awaiting inside the page->component->property loop: awaited in place, a
            // design-system file paid one serialized round trip per property definition in the file.
            const defEntries = Object.entries(defs);
            const boundPerKey = await Promise.all(defEntries.map(([, d]) => resolveBoundMap(d.boundVariables)));
            for (const [i, [k, d]] of defEntries.entries()) {
              // Keep the REAL #uid key + type + default (needed to address TEXT/BOOL/SWAP/SLOT props).
              const p: ComponentPropDef = { key: k, type: propType(d.type) };
              if (d.type === "VARIANT") { if (d.variantOptions !== undefined) p.options = d.variantOptions; variantCombos *= (d.variantOptions ? d.variantOptions.length : 1); }
              if (d.defaultValue !== undefined) p.default = d.defaultValue;
              // INSTANCE_SWAP and SLOT: the curated set of components allowed -> a typed enum.
              // plugin-api.d.ts 1.139.0 L9594 (editComponentProperty): "`preferredValues` is only supported
              // for `'INSTANCE_SWAP'` and `'SLOT'` properties" — a SLOT's `allowPreferredValuesOnly` (below)
              // is meaningless without this list.
              if ((d.type === "INSTANCE_SWAP" || d.type === "SLOT") && Array.isArray(d.preferredValues) && d.preferredValues.length) {
                p.preferredValues = d.preferredValues.map((v) => ({ type: v.type, key: v.key }));
              }
              if (d.description) p.description = d.description;
              // SLOT rules. plugin-api.d.ts 1.139.0 L11018, ComponentPropertyDefinitions entry:
              // `slotSettings?: SlotSettings`, and L9596 (editComponentProperty): "`slotSettings` is only
              // supported for `'SLOT'` properties". SlotSettings (L10993-10999) = { stretchChildOnInsert?,
              // displayEmptyByDefault?, minChildren?: number | null, maxChildren?: number | null,
              // allowPreferredValuesOnly? } — every member optional and no defaults documented, so each is
              // carried as set; a null min/max (no limit) is omitted, and an all-empty object is dropped.
              if (d.type === "SLOT" && d.slotSettings) {
                const ss = d.slotSettings;
                const slot: NonNullable<ComponentPropDef["slotSettings"]> = {};
                if (typeof ss.stretchChildOnInsert === "boolean") slot.stretchChildOnInsert = ss.stretchChildOnInsert;
                if (typeof ss.displayEmptyByDefault === "boolean") slot.displayEmptyByDefault = ss.displayEmptyByDefault;
                if (typeof ss.minChildren === "number") slot.minChildren = ss.minChildren;
                if (typeof ss.maxChildren === "number") slot.maxChildren = ss.maxChildren;
                if (typeof ss.allowPreferredValuesOnly === "boolean") slot.allowPreferredValuesOnly = ss.allowPreferredValuesOnly;
                putNonEmpty(p, "slotSettings", slot);
              }
              // A BOOLEAN/TEXT prop whose DEFAULT is driven by a variable at the definition level.
              const dbv = boundPerKey[i];
              if (dbv) p.tokens = dbv;
              props[propName(k)] = p;
            }
            if (variantCombos > 30) hygiene.push("variant explosion: '" + n.name + "' has " + variantCombos + " combinations (>30 — consider boolean/instance-swap props)");
          }
        } catch (e) {
          // Dropping every prop of a component is exactly the kind of gap the map/drift tooling would
          // then report as "component exposes no props" — say so instead of failing silently.
          run().warn("component '" + n.name + "': property definitions unreadable (" + errMsg(e) + ") — props omitted");
        }
        if (/^(Component|Frame)\s*\d+$/.test(n.name)) hygiene.push("unnamed component: '" + n.name + "'");
        if (seenNames.has(n.name)) hygiene.push("duplicate component name: '" + n.name + "'");
        seenNames.add(n.name);
        // The component/variant's own fills/strokes/effects/corner/opacity/blendMode. Awaited
        // per-component in place, not fanned out like publish status below: unlike a real round trip
        // (getPublishStatusAsync), these are synchronous property reads wrapped in a Promise.all only
        // to reuse the shared paint/effects helpers, so there is no serialization cost to batch away.
        try {
          const visuals = await componentVisuals(n);
          if (visuals) entry.visuals = visuals;
        } catch (e) {
          run().warn("component '" + n.name + "': visuals unreadable (" + errMsg(e) + ") — visuals omitted");
        }
        // Collected, not awaited: one getPublishStatusAsync per component inside the page->component
        // loop would serialize a round trip per component. Fanned out once, after the walk.
        if (asLibrary) pendingPublish.push({ entry, node: n });
        if (variantVisuals && n.type === "COMPONENT_SET") entriesBySetId.set(n.id, entry);
        // A standalone COMPONENT (not a variant inside a set — those were already filtered out above)
        // has no COMPONENT_SET wrapper to hang variants[] off of, but it is exactly as "one master node
        // worth walking" as every variant is, so it gets the same serializeVariant treatment (below,
        // after the flag is restored — walked here, Figma would drop the hidden layers of every instance
        // nested in it) and the tree is attached directly as entry.node rather than entry.variants[].node.
        if (variantVisuals && n.type === "COMPONENT") standalone.push({ entry, node: n });
        components.push(entry);
      }
    }
  } finally {
    try { figma.skipInvisibleInstanceChildren = prevSkip; } catch (e) {}
  }
  // Per-variant visual truth (opt-in), for standalone components and set variants alike. Runs AFTER
  // skipInvisibleInstanceChildren is restored to its prior value: serialize() deliberately KEEPS hidden
  // nodes (hidden variant states are real design), so the catalog traversal's flag must not leak into
  // this walk.
  for (const { entry, node: n } of standalone) {
    try {
      const node = await serializeVariant(n);
      if (node) entry.node = node;
    } catch (e) {
      checkCancelled();
      run().warn("component '" + n.name + "': visuals unreadable (" + errMsg(e) + ") — node tree omitted");
    }
  }
  if (variantVisuals && variantsBySet.size) {
    for (const [setId, variants] of variantsBySet) {
      const entry = entriesBySetId.get(setId);
      if (!entry) continue; // the owning COMPONENT_SET entry failed earlier in the loop — nothing to attach to
      const out: CatalogVariant[] = [];
      for (const v of variants) {
        try {
          const node = await serializeVariant(v);
          const o: CatalogVariant = { id: v.id, name: v.name };
          if (v.key) o.key = v.key;
          const values = variantValues(v);
          if (values) o.values = values;
          if (node) o.node = node;
          out.push(o);
        } catch (e) {
          checkCancelled();
          run().warn("component '" + v.name + "': variant visuals unreadable (" + errMsg(e) + ") — omitted");
        }
      }
      if (out.length) entry.variants = out;
    }
  }
  if (pendingPublish.length) {
    const statuses = await Promise.all(pendingPublish.map((p) => publishOf(p.node)));
    for (const [i, p] of pendingPublish.entries()) {
      const s = statuses[i];
      if (s) p.entry.publish = s;
    }
  }
  return components;
}

// PublishStatus is only meaningful INSIDE the library file: Figma returns "UNPUBLISHED" for every
// object when queried from a consuming file or a branch, so emitting it on the normal path would be a
// plausible-looking lie rather than a missing field. Gated on library mode for exactly that reason.
// https://developers.figma.com/docs/plugins/api/PublishStatus/
// CURRENT = published and in sync | CHANGED = published with local edits | UNPUBLISHED = never published.
// Per-object and async (N round trips), so callers fan it out; a rejection yields undefined ("unknown"),
// never a guessed "UNPUBLISHED".
async function publishOf(o: PublishableMixin | null | undefined): Promise<string | undefined> {
  try {
    if (!o || typeof o.getPublishStatusAsync !== "function") return undefined;
    const s = await o.getPublishStatusAsync();
    return s ? String(s).toLowerCase() : undefined;
  } catch (e) {
    return undefined;
  }
}

/** buildDesignSystem's doc: DesignSystemDoc with every section it always writes made required. */
export type BuiltDesignSystem = DesignSystemDoc & Required<Pick<DesignSystemDoc, "collections" | "variables" | "components" | "styles" | "hygiene">>;

export async function buildDesignSystem(opts?: { asLibrary?: string }): Promise<BuiltDesignSystem> {
  const asLibrary = !!(opts && opts.asLibrary);
  // getLocal*StylesAsync can throw on some file states — default to [] rather than aborting the build.
  const safeList = async <T>(fn: () => Promise<T[]>): Promise<T[]> => { try { return await fn(); } catch (e) { return []; } };
  // Five independent style-list reads — fetch them concurrently rather than one after another. The grid
  // and custom-animation reads are guarded for a runtime that predates them.
  const [paint, text, effect, grid, animation] = await Promise.all([
    safeList(() => figma.getLocalPaintStylesAsync()),
    safeList(() => figma.getLocalTextStylesAsync()),
    safeList(() => figma.getLocalEffectStylesAsync()),
    safeList(() => (figma.getLocalGridStylesAsync ? figma.getLocalGridStylesAsync() : Promise.resolve<GridStyle[]>([]))),
    safeList(() => (figma.getLocalCustomAnimationStylesAsync
      ? figma.getLocalCustomAnimationStylesAsync() : Promise.resolve<CustomAnimationStyle[]>([]))),
  ]);

  const hygiene: string[] = [];
  // Component + variant catalog across every page (a feature's states live here).
  await loadAllPages("component catalog may be incomplete", (m) => run().warn(m));
  const components = await collectComponentCatalog(hygiene, asLibrary);

  // LIBRARY components. findAllWithCriteria({types:["COMPONENT",...]}) above only ever finds mains
  // that live IN this document, so a file whose entire design system is a consumed library produced a
  // catalog of zero components while every screen was full of instances of them — the component-side
  // twin of the missing-library-variables bug variables.ts already fixes. Library mains cannot be
  // enumerated (there is no getAvailableLibraryComponentsAsync), so they are recovered by walking
  // instances; see libraries.ts for why their props may be inferred rather than defined.
  // Wrapped: this is an ADDITION to the catalog, and it must never be able to take the catalog with it.
  // In LIBRARY mode this walk is skipped entirely: inside the library file the components ARE local
  // (findAllWithCriteria above already found every one of them), so the instance walk — the most
  // expensive traversal in the module — would recover almost nothing while paying full cost. Any
  // remote main it did find belongs to a DIFFERENT library and is that library's export to make.
  if (asLibrary) {
    hygiene.push(
      "library mode: this catalog is the COMPLETE set of components defined in this library file. " +
        "Publish status is per-object (publish: current | changed | unpublished); Figma exposes no way to list what the " +
        "last PUBLISHED snapshot contained, so a component deleted here but still live in the library is not visible."
    );
  } else try {
    const seenKeys = new Set<string | undefined>(components.map((c) => c.key).filter(Boolean));
    const remote = await collectLibraryComponents((m) => run().warn(m));
    let added = 0;
    for (const entry of remote) {
      if (seenKeys.has(entry.key)) continue; // already catalogued locally (a library main present in-file)
      seenKeys.add(entry.key);
      components.push(entry);
      added++;
    }
    if (added) {
      hygiene.push(
        added + " component(s) in this catalog come from a published LIBRARY, not this file — flagged remote:true. " +
          "Entries with derivedFrom:\"instances\" have props INFERRED from the instances present here (a sample, not the complete set)."
      );
    }
  } catch (e) {
    run().warn("library component catalog failed (" + errMsg(e) + ") — components consumed from published libraries are missing from the catalog");
  }

  let colorProfile: string | undefined;
  try { if (figma.root && figma.root.documentColorProfile) colorProfile = String(figma.root.documentColorProfile).toLowerCase(); } catch (e) {}

  // Styles resolve BEFORE dumpVariables: every resolveBoundMap() below records the variable ids these
  // styles reference, and dumpVariables uses that record to pull in referenced LIBRARY variables that
  // getLocalVariablesAsync can't see. Resolving them after the dump would leave those tokens undefined.
  // The three async style mappings are independent of one another — resolve them concurrently instead
  // of awaiting three separate Promise.all batches in sequence inside the object literal.
  // The catalog fields every style shares, regardless of kind. `key` is the durable cross-file
  // identity — the exact analogue of the component `key` above and the variable `key` in variables.ts.
  // Without it a consuming file's styleId (which resolves to a NAME only) cannot be joined back to the
  // library catalog this style came from, which is the whole point of a library export.
  // https://developers.figma.com/docs/plugins/api/PaintStyle/
  const styleMeta = async (s: BaseStyle): Promise<StyleMeta> => {
    const m: StyleMeta = {};
    if (s.key) m.key = s.key;
    if (s.id) m.id = s.id;
    if (s.remote) m.remote = true;
    if (isList(s.documentationLinks) && s.documentationLinks.length) {
      m.docs = s.documentationLinks.map((d) => d.uri).filter(Boolean);
    }
    if (asLibrary) {
      const p = await publishOf(s);
      if (p) m.publish = p;
    }
    return m;
  };

  // LIBRARY styles this run USED. getLocal*StylesAsync lists only this file's styles, while a node's *StyleId resolves
  // a library style by id, and that lookup (run.ts styleName) holds the whole style — so its values are already here,
  // with no importStyleByKeyAsync (which materializes the style into the document). The same treatment library
  // variables get in dumpVariables. Library mode skips it: a remote style there belongs to another library's export,
  // and its publish status would read "unpublished".
  const localStyleIds = new Set<string>([...paint, ...text, ...effect, ...grid, ...animation].map((s) => s.id));
  const usedLibraryStyles = asLibrary ? [] : (await Promise.all(run().styleName.ids().filter((id) => !localStyleIds.has(id)).map((id) => run().styleName.obj(id))))
    .filter((s): s is BaseStyle => !!s && s.remote === true);
  const libraryOf = <T extends BaseStyle["type"]>(type: T): Extract<BaseStyle, { type: T }>[] =>
    usedLibraryStyles.filter((s): s is Extract<BaseStyle, { type: T }> => s.type === type);
  if (usedLibraryStyles.length) {
    hygiene.push(
      usedLibraryStyles.length + " style(s) used by this file come from a published LIBRARY, not this file — included with remote:true " +
        "(getLocal*StylesAsync cannot enumerate them; only the styles this pull reached are here, and nothing was imported)"
    );
  }
  // A library style is an ADDITION to the catalog, so a read that fails on one is warned and that style left out. A
  // local style's failure stays what it always was: fatal to the pull.
  const catalogRows = async <S extends BaseStyle, O>(list: S[], toIr: (s: S) => Promise<O>): Promise<O[]> => {
    const rows = await Promise.all(list.map(async (s): Promise<O | null> => {
      try {
        return await toIr(s);
      } catch (e) {
        if (!s.remote) throw e;
        run().warn("library style '" + s.name + "': values unreadable (" + errMsg(e) + ") — omitted from the style catalog");
        return null;
      }
    }));
    return rows.filter((r): r is Awaited<O> & O => r !== null);
  };

  const [paintStyles, textStyles, effectStyles] = await Promise.all([
    // Paint styles carry their ACTUAL colors, not just a name.
    // `tokens` (boundVariables) was read for TEXT styles only, so a paint style bound to a color
    // variable silently lost that link — the binding is what makes it a token rather than a hex.
    catalogRows([...paint, ...libraryOf("PAINT")], async (s): Promise<IrPaintStyle> => ({ name: s.name, ...ifDefined("paints", await simplifyFills(s.paints)), ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)), ...ifDefined("description", s.description || undefined), ...(await styleMeta(s)) })),
    catalogRows([...text, ...libraryOf("TEXT")], async (s): Promise<IrTextStyle> => ({
          name: s.name,
          size: s.fontSize,
          font: s.fontName && s.fontName.family,
          weight: s.fontName && s.fontName.style,
          ...ifDefined("lineHeight", lineH(s.lineHeight)),
          ...ifDefined("letterSpacing", letterS(s.letterSpacing)),
          ...ifDefined("case", s.textCase && s.textCase !== "ORIGINAL" ? s.textCase.toLowerCase() : undefined),
          ...ifDefined("decoration", s.textDecoration && s.textDecoration !== "NONE" ? s.textDecoration.toLowerCase() : undefined),
          ...ifDefined("paragraphSpacing", s.paragraphSpacing || undefined),
          ...ifDefined("paragraphIndent", s.paragraphIndent || undefined),
          ...ifDefined("leadingTrim", s.leadingTrim && s.leadingTrim !== "NONE" ? String(s.leadingTrim).toLowerCase() : undefined),
          ...ifDefined("listSpacing", s.listSpacing || undefined),
          // TextStyle.textWrapStyle (Plugin API 2026-08-14) — AUTO | BALANCE | PRETTY; AUTO is the
          // default and is skipped. Maps 1:1 onto CSS `text-wrap`. Same read as text.ts's per-node
          // one, minus the mixed guard: a TextStyle is uniform by definition.
          ...ifDefined("textWrap", s.textWrapStyle && s.textWrapStyle !== "AUTO"
            ? String(s.textWrapStyle).toLowerCase() : undefined),
        ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)),
        ...ifDefined("description", s.description || undefined),
        ...(await styleMeta(s)),
    })),
    catalogRows([...effect, ...libraryOf("EFFECT")], async (s): Promise<IrEffectStyle> => ({ name: s.name, ...ifDefined("effects", await simplifyEffects(s.effects)), ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)), ...ifDefined("description", s.description || undefined), ...(await styleMeta(s)) })),
  ]);
  const styles = {
    paint: paintStyles,
    text: textStyles,
    effect: effectStyles,
    // Layout-grid styles (column/row grids) — the responsive grid tokens, fanned out like their three siblings.
    grid: await catalogRows([...grid, ...libraryOf("GRID")], async (s): Promise<IrGridStyle> => ({
      name: s.name,
      ...ifDefined("grids", Array.isArray(s.layoutGrids) ? await simplifyGrids(s.layoutGrids) : undefined),
      ...ifDefined("tokens", await resolveBoundMap(s.boundVariables)),
      ...ifDefined("description", s.description || undefined),
      ...(await styleMeta(s)),
    })),
    // Custom animation styles: the Figma animations each one contains (CustomAnimationStyle.
    // animationEntries), in the same compact form a node's applied animation style takes (motion.ts).
    // Their props can bind EASING variables, so they resolve before dumpVariables too.
    animation: await catalogRows([...animation, ...libraryOf("CUSTOM_ANIMATION")], async (s): Promise<IrAnimationStyle> => ({
      name: s.name,
      ...ifDefined("entries", await customAnimationEntries(s)),
      ...ifDefined("description", s.description || undefined),
      ...(await styleMeta(s)),
    })),
  };

  // LAST: the referenced-variable record is only complete once nodes, component props and styles have
  // all resolved, and dumpVariables uses it to include library variables this file merely consumes.
  const vars = await dumpVariables(opts);

  // PROVENANCE. `exportedAt`/`file` stay top-level — export-verdict.ts and drift-lint.ts read them
  // off whatever catalog they are handed, and `file` must keep answering "which ONE Figma file is
  // this?". `source` is purely additive: role tells a consumer whether it is holding the design file's
  // own catalog or a library's, and collectionKeys is the join back to --list-libraries, which reports
  // collection keys but no library fileKey (libraries.ts: libraries themselves have no key).
  let source: DesignSystemDoc["source"];
  if (asLibrary) {
    let fileKey: string | undefined;
    try { if (typeof figma.fileKey !== "undefined") fileKey = figma.fileKey || undefined; } catch (e) {}
    if (!fileKey) hygiene.push("figma.fileKey unavailable — the library output directory falls back to a name slug, so a RENAMED library will land in a new directory");
    source = {
      role: "library",
      ...ifDefined("libraryName", (opts && opts.asLibrary) || (figma.root && figma.root.name) || undefined),
      ...ifDefined("fileKey", fileKey),
      collectionKeys: vars.collections.map((c) => c.key).filter((k): k is string => !!k),
    };
  }

  return {
    exportedAt: exportedAt(),
    ...ifDefined("file", (figma.root && figma.root.name) || undefined),
    ...ifDefined("source", source),
    ...ifDefined("colorProfile", colorProfile), // legacy | srgb | display_p3 — whether emitted colors should be sRGB or wide-gamut
    collections: vars.collections,
    variables: vars.variables,
    styles,
    components,
    hygiene: vars.hygiene.concat(hygiene), // variable hygiene first, then component hygiene
  };
}

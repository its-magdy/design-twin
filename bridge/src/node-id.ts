// Figma node-id parsing — the ONE place that knows what a node id looks like and how it hides in a
// Figma URL. Both Node-side consumers (the MCP write/read server and the seed-components CLI) import
// this instead of carrying their own regex pair, which had already drifted into disagreeing about
// which ids are valid.
//
// A link may carry the id in any of four forms:
//   dash "1-2" · colon "1:2" · percent-encoded "1%3A2" · nested-instance path "I1-2;3-4"
// The Plugin API wants the COLON form, so that's the canonical form everything here returns.

// The node-id token inside a URL, captured loosely and validated by normalizeNodeId. Matching loosely
// matters: a regex that only accepted `[0-9]+-[0-9]+` silently skipped the other three forms.
export const ID = "[A-Za-z0-9%:;_-]+";
const NODE_ID_RE = new RegExp("node-id=(" + ID + ")");

// URL is a global in Node, but NOT in the Figma plugin's ES2019 lib (no DOM types there), and this
// module type-checks under both tsconfigs. A module-scoped ambient declaration of exactly the surface
// used below — emits nothing, so at runtime it is the real global (in a realm without one, the
// `new URL` throws and parseNodeId's catch falls through to the loose match, as it always did).
declare const URL: new (input: string) => { searchParams: { get(name: string): string | null } };

function decode(s: string): string {
  try { return decodeURIComponent(s); } catch (e) { return s; } // malformed escape — use it verbatim
}

// The colon form: "1:2", or a nested-instance path "I1:2;3:4".
const COLON_ID_RE = /^I?\d+:\d+(?:[;:]\d+:\d+)*$/;

/** True when `s` already IS a node id in the Plugin API's colon form ("1:2", "I1:2;3:4") — what a query
 *  typed as an id looks like, as opposed to a name. A bare number is not one here (it reads as a name). */
export function isNodeId(s: string): boolean {
  return COLON_ID_RE.test(s);
}

// A raw node-id token -> the Plugin API's colon form ("1:2"), or undefined when it isn't an id.
function normalizeNodeId(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const s = decode(String(raw).trim()).replace(/-/g, ":");
  // "1:2", "I1:2;3:4" (nested instance path), or a bare numeric id.
  return COLON_ID_RE.test(s) || /^\d+$/.test(s) ? s : undefined;
}

// A full Figma URL, a `…node-id=…` fragment, or a bare id -> colon form, or undefined when there's
// no id to be found (callers surface their own friendly hint).
export function parseNodeId(input: unknown): string | undefined {
  if (!input) return undefined;
  const s = String(input).trim();
  try {
    // searchParams already percent-decodes, so this branch hands normalizeNodeId a decoded token.
    const nid = new URL(s).searchParams.get("node-id");
    if (nid) return normalizeNodeId(nid);
  } catch (e) { /* not a full URL — fall through to the loose match */ }
  const m = s.match(NODE_ID_RE);
  if (m) return normalizeNodeId(m[1]);
  return normalizeNodeId(s); // bare id
}

/** The Figma file a link points at: its key, and its name as the link spells it (null when it has none). Null when `input`
 *  is not a link to a file (a bare id, a community page). A branch is a file of its own: `/design/<main>/branch/<branch>/…`
 *  gives the branch's key, and no name, since whether the one there is the branch's or the main file's is not documented. */
export function linkFile(input: unknown): { key: string; name: string | null } | null {
  const m = String(input === null || input === undefined ? "" : input)
    .match(/figma\.com\/(?:file|design|proto|board|slides|deck|make|buzz|site)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?(?:\/([^/?#]+))?/i);
  if (!m || !m[1]) return null;
  if (m[2]) return { key: m[2], name: null };
  return { key: m[1], name: m[3] ? decode(m[3]) : null };
}

// The LENIENT twin of parseNodeId, and the form every consumer actually wants: normalize when the
// token is recognisable, otherwise pass the raw token through untouched so the plugin — not this
// parser — gets to be the authority on what resolves. Every front-end (plugin collector, CLI, MCP)
// was spelling `parseNodeId(x) || x` itself, in three slightly different ways; that put half of this
// module's contract back into three files, which is the exact drift it exists to prevent.
export function toNodeId(raw: unknown): string {
  return parseNodeId(raw) || (raw == null ? "" : String(raw));
}

// NODE_ID_RE/normalizeNodeId stay module-private: exporting them invited a consumer to re-derive
// half the contract, which is the drift this file exists to prevent. isNodeId hands out the colon-form
// grammar as a predicate, so a consumer asking "is this already an id?" needs no regex of its own. ID is
// exported only because seed-components.ts composes it into its own source-scanning regexes.

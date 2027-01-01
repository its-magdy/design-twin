# Pulling through the MCP tools

Loaded from the `extract` skill when the session pulls with the MCP server, not the CLI. The order (discover, then
scope) and the checks after a pull are the skill's; this file is what differs.

## Tool names

A server registered as `designtwin` in the project's `.mcp.json` (what `dtwin init --mcp` writes) names its
tools `mcp__designtwin__<tool>` (e.g. `mcp__designtwin__figma_list_pages`) — call it by that name if the
short one isn't found; under another registration the prefix differs.

## The calls, in the same order as the CLI

`figma_status` (which files; pass a row's connId as `client`) → `figma_list_pages {depth:1}` →
`figma_list_children {nodeId:<page or section id>}` → (`figma_screenshot {nodeId, scale:0.25, writeToDisk:true}`
for look-alikes) → `figma_export_url {url:"<node id>", writeToDisk:true}` for one screen.

- `figma_export_full({page:[id]})` is for a whole page only, and `figma_list_libraries` stays out of the default
  sequence (it is the slow one).
- More than one Figma file connected: pass `client: "<id|name>"` on every plugin-reaching tool.
- An answer that starts with `shortened` is not the whole one: `leftOut` counts what is missing and `file` has
  everything. Read or search that file before you say that a page, frame or token is not there.
- A cancelled tool call cancels the read in the plugin.

## Pass `writeToDisk: true` on any export past a quick look

- Without it, `figma_export_url` / `figma_export_selection` answer with a screen **outline** (one line per node,
  repeated styles hoisted), good for a quick look. Too big, it falls back to layout only, then a section list; the
  first line says which level you got and how to get more. `format: "json"` gets the raw node JSON inline when it
  fits. To build a screen, use the files on disk, not the outline.
- Inline results are capped (25k tokens by default, and never above 48,000 characters). An export too large to
  return is written to disk on its own and the result's `note` says so, but asking for it up front is cheaper than
  discovering it — and asset bytes are never returned inline at all, so it's the only way to get `assets/`.
- With `writeToDisk`/`outDir`, a bad `outDir` is refused before the export runs.
- Every export result carries `durationMs`. `sourceFile` — the Figma file it came from — is on an inline JSON result
  (`file="…"` in an outline's first line) and in the screen files written to disk.
- `figma_status` shows `lastScreenExport` and `lastWrite`.

## What an implicit spill keeps

When an implicit spill replaces a file whose content differs (the `exportedAt`/`generatedAt` stamps aside), the
old one is kept one level and the `note` names it:

- a screen spill keeps ONLY `<screen>.json.prev` (`wrote.prev`; its `.vars.json`/`.assets.json`,
  `pages/index.json` and `variables.json` are replaced with no copy);
- a page/full/design-system spill a `<file>.prev` per changed JSON under `pages/`, `design-system/` and
  `design-system.json` (`wrote.prevKept`).

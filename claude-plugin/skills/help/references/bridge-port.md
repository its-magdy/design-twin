# Port 8787 — one owner at a time, and the owner shares

Loaded from the `help` skill when the question is who holds the bridge, what happens when that process ends, or
which Figma file a command reaches. Symptoms and fixes are in `troubleshooting.md`, beside this file.

- While the **MCP server**, a **daemon** (`dtwin serve`) or another `dtwin` command holds the port, ordinary `dtwin`
  commands and a second Claude Code session's MCP server work normally — they detect the owner and route through
  it. Nothing changes in how you invoke them. Inside an MCP session, `writeToDisk: true` on the export tools is
  still the simplest way to get files, and the **only** MCP way to get asset bytes.
- An MCP server that holds the bridge **exits when its client goes away**, unless another process has used its
  shared socket; then it keeps serving and idles out after `FIGMA_DAEMON_IDLE_MIN` (default 120 min, `0` = never).
  SIGINT/SIGTERM cancel in-flight reads, free the socket and exit 0.
- When the owner ends, whoever needs the bridge next opens it, and reads that were running are sent again. A
  `figma_write` that was running is not: its error says to look at the file first.
- Two bridges (a different `FIGMA_BRIDGE_PORT`, `8788` or `8789`) with the same token work as one: every command
  sees the files of both. One with another token, or another dtwin version, is named in the listing and its files
  are not used. (On Windows one with another token cannot be found, so it is not named.)
- "It is not certain which Figma file this is for" means that another file may be open where it cannot be seen. The
  message says why. Name the file with `--client` / `client` (its connId or fileKey always works); do not repeat the
  call without it.
- When another program holds the port, a `dtwin` command exits with an error that says what to do. An MCP server
  stays up and only that tool call errors: free the port and retry.
- **Windows:** the shared socket is a named pipe named from the bridge token, and both ends prove they hold that
  token before anything is sent. A daemon started under an earlier token cannot be found by name, so after
  `dtwin --rotate-token` (which stops a running daemon first) start `dtwin serve` again.

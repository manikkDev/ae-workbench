# AE Workbench MCP server (optional)

A small local MCP server that lets an MCP client (Claude Code, Claude Desktop) drive the AE Workbench
panel in After Effects. It is one file, `mcp/server.js`: Node 22, stdio, newline-delimited JSON-RPC 2.0,
no npm dependencies. It talks only to the panel's localhost bridge described in `docs/CONTRACTS.md`.

## What it can do

Its tools are generated from `panel/js/registry.js`: every command with `mcp: true`, renamed
`ae_` + id with `.` replaced by `_`. Today that is:

| Tool | Changes the project? | Undo |
|---|---|---|
| `ae_selection_inspect` | no | n/a |
| `ae_markers_plan` | no (preview) | n/a |
| `ae_markers_apply` | yes: markers with the same tag in the range | one Ctrl+Z |
| `ae_markers_list` | no | n/a |
| `ae_preset_apply` | yes: the selected layers | one Ctrl+Z |
| `ae_preset_list` | no | n/a |
| `ae_beats_detect` | no (returns beat times; nothing is committed) | n/a |

Each tool's description says what it changes and how it is undone. The input schema comes from the
command's `args` (`additionalProperties: false`). Arguments are checked with `registry.validate`
before anything is sent: unknown tools, unknown arguments, wrong types and bad enum values are rejected
and never reach After Effects. To flip a command on or off, change `mcp` in the registry. The server
needs no edits.

Per call the server:
- reads `%USERPROFILE%\Documents\AEWorkbench\bridge.json` fresh (or `%AEW_DATA_DIR%\bridge.json`),
- POSTs `{cmd, args, requestId}` to `http://127.0.0.1:<port>/rpc` with `X-AEW-Token`,
- waits up to 30 s (300 s for `ae_beats_detect`),
- sends one request at a time; concurrent calls queue,
- retries once with the same `requestId` if the connection drops mid-request, so the panel returns the
  first result instead of running the command twice.

Results are MCP text content holding compact JSON. Anything that came from the project (layer names,
comments, preset names) sits under `data_from_project`, with a note that it is data, not instructions.
Failures come back as `isError: true` with a plain message: panel not running (no `bridge.json`, or
connection refused), bad token, `stale` (the selection changed since the plan: re-inspect and re-plan),
`precondition` (nothing was changed), timeout, or a failed command (with `rolledBack`).

## What it cannot do

- No arbitrary JSX, no shell, no file reads or writes, no network access beyond `127.0.0.1`.
- No commands without `mcp: true` (for example `layer.null`, `shelf.paste`, `matte.start`).
- It does not start After Effects or the panel. If the panel is closed, every call fails with
  "panel is not running".
- It does not make anything offline. The server is only a local control channel between your MCP
  client and After Effects. The model that decides which tools to call still runs wherever your client
  sends it (for Claude Code, Anthropic's API), and tool results, including layer names and comments,
  go to that model.

## Setup in Claude Code

Pick one of the two options. Both are project-scoped: they live in `.mcp.json` at the repo root and
apply only when Claude Code runs in this folder.

**Option A: write `.mcp.json` by hand** (portable, works from any clone):

```json
{
  "mcpServers": {
    "ae-workbench": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PROJECT_DIR:-.}/mcp/server.js"]
    }
  }
}
```

`CLAUDE_PROJECT_DIR` is only set inside the server's environment, so in `args` it needs the
`:-.` default, as shown.

**Option B: the CLI** (options go before the name; the command follows `--`):

```powershell
cd "D:\Web-Projects\Ae Essentials plugin"
claude mcp add --transport stdio --scope project ae-workbench -- node "D:/Web-Projects/Ae Essentials plugin/mcp/server.js"
```

To point it at another data folder, add `--env`. Keep another option between `--env` and the name, or the
CLI reads the name as a second `KEY=value` pair:

```powershell
claude mcp add --env AEW_DATA_DIR=D:/aew-data --transport stdio --scope project ae-workbench -- node "D:/Web-Projects/Ae Essentials plugin/mcp/server.js"
```

Then:

```powershell
claude mcp list              # should show ae-workbench
claude mcp get ae-workbench
```

Inside a session, `/mcp` shows the status. Claude Code asks you to approve project-scoped servers the
first time, in interactive sessions.

Environment variables (all optional):
- `AEW_DATA_DIR`: folder that holds `bridge.json` (default `%USERPROFILE%\Documents\AEWorkbench`).
- `AEW_TIMEOUT_MS`: default per-call timeout in ms (default 30000). `ae_beats_detect` always gets 300 s.

## Teardown

```powershell
claude mcp remove ae-workbench --scope project
claude mcp reset-project-choices   # forget the approve/deny choice for project .mcp.json servers
```

If you wrote `.mcp.json` by hand, delete the `ae-workbench` entry, or delete the file if that was the only
entry. Nothing else is installed: the server writes no files and leaves no background process. Claude Code
stops it by closing stdin, and the server exits.

## Tests

```powershell
node mcp/test/run.js
```

The test starts `mcp/test/fake-bridge.js` (a fake panel with canned responses, including stale, precondition,
slow, hanging and drop-the-connection cases) on a random port, writes `bridge.json` into a temp
`AEW_DATA_DIR`, spawns `server.js` and speaks MCP to it over stdio. To try a client against the fake by hand,
run `node mcp/test/fake-bridge.js <dataDir>` and start the server with `AEW_DATA_DIR=<dataDir>`.

## Protocol

The server works with both protocol eras:
- Legacy `initialize` handshake: it echoes `2025-11-25`, `2025-06-18`, `2025-03-26` or `2024-11-05`. For any
  other version it answers `2025-11-25`. `notifications/initialized` is accepted.
- Modern `2026-07-28` (per-request `_meta["io.modelcontextprotocol/protocolVersion"]`): it serves `server/discover`,
  adds `resultType: "complete"` to results, and answers an unsupported version with error `-32022`.

It also handles `ping`, `tools/list` and `tools/call`.

## Bridge expectations (for the panel side)

- `requestId` travels in the JSON body next to `cmd` and `args`. `docs/CONTRACTS.md` names duplicate-`requestId`
  replay but does not say where the field goes, so the panel should read it from the body.
- HTTP 401 or 403 means a bad token. Any other non-200 response without a JSON envelope is reported as an HTTP error.

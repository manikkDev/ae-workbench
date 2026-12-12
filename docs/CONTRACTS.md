# AE Workbench: shared interfaces

Owner of these interfaces: the lead session. Change them here first.

## Layout
- `panel/` CEP extension (junctioned into `%APPDATA%\Adobe\CEP\extensions\com.aew.workbench`). `panel/jsx/*.jsx` is the ExtendScript host; `panel/js/registry.js` is the single command registry.
- `worker/` Python workers, one venv per heavy stack (`.venv-beats`, `.venv-cadence`, `.venv-matte`), models in `worker/models/`.
- `tools/` Windows helpers (`Open-FolderWorkspace.ps1`, `sampler/`).
- `mcp/` optional local MCP server (Node 22, stdio, no dependencies).
- `harness/` live-AE test runner (`run-test.ps1 <suite>`), `fixtures/` generators and generated media.
- User data (never inside the repo): `%USERPROFILE%\Documents\AEWorkbench\` with `settings.json`, `presets/`, `shelf/`, `folders.json`, `cache/`, `jobs/`, `logs/`, `bridge.json`.

## Host dispatch
`AEW.dispatch(commandId, argsJson)` returns a JSON string: `{ok:true,result}` or `{ok:false,error,code,hint,rolledBack}`.
`code`: `precondition` (refused before anything was changed; `rolledBack` is false), `stale` (selection changed since the plan), `error` (failed; rolled back if `rolledBack`).
Pass `expectRevision` (from `selection.inspect`) to bind a command to the selection it was planned against.

## Panel bridge (for the MCP server and tests)
The panel hosts HTTP on `127.0.0.1` only. `bridge.json` = `{ "port": <int>, "token": "<hex>", "pid": <int>, "version": "<x.y.z>" }`.
- `GET /health` (no token) -> `{ok:true, version, ae}`.
- `POST /rpc` with header `X-AEW-Token` and JSON body `{ "cmd": "<registry id>", "args": {...} }` -> the dispatch envelope above.
- Only registry commands with `mcp: true` are accepted; args are validated with `registry.validate`. No JSX evaluation, no shell, no file paths outside the data folder.
- Requests are queued and run one at a time. A duplicate `requestId` returns the first result (safe retry).

## Worker protocol
Spawn: `<venv>\Scripts\python.exe worker\<name>\<script>.py --job <jobs\<id>\job.json>`. Stdout is NDJSON, one object per line:
`{"type":"progress","done":3,"total":20,"note":"chunk 2/7","limit":"vram"}`, `{"type":"result", ...}`, `{"type":"error","message":"..."}`.
- Cancel: kill the process tree. Pause: create `jobs\<id>\PAUSE`; the worker checks between chunks and waits.
- Outputs are written to `jobs\<id>\out.partial\` and renamed to `out\` only when complete and validated.
- `job.json` is the manifest (source path, size, mtime, settings, backend versions). A cached result is reused only if the manifest matches exactly.

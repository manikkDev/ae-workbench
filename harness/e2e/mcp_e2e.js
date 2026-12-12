// Live end-to-end over MCP stdio: mcp/server.js -> panel bridge -> After Effects. Needs the panel open and a music layer selected.
const cp = require("child_process"), path = require("path"), fs = require("fs");
const srv = cp.spawn("node", [path.join(__dirname, "..", "..", "mcp", "server.js")], { stdio: ["pipe", "pipe", "ignore"] });
let buf = "", id = 0; const wait = {};
srv.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim()) continue; const m = JSON.parse(l); if (wait[m.id]) { wait[m.id](m); delete wait[m.id]; } } });
const rpc = (method, params) => new Promise((res) => { const n = ++id; wait[n] = res; srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
const tool = async (name, args) => { const t0 = Date.now(); const r = await rpc("tools/call", { name, arguments: args || {} }); const txt = r.result && r.result.content[0].text; let j; try { j = JSON.parse(txt); } catch (e) { j = { raw: txt }; } j._isError = !!(r.result && r.result.isError); j._ms = Date.now() - t0; return j; };
(async () => {
  const out = {};
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "aew-e2e", version: "1" } }); out.protocol = init.result.protocolVersion;
  srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  out.tools = (await rpc("tools/list", {})).result.tools.map((t) => t.name);
  const sel = await tool("ae_selection_inspect"); const s = sel.data_from_project; out.inspect = { comp: s.comp.name, layers: s.layers.map((l) => l.name), revision: s.revision, ms: sel._ms };
  const det = await tool("ae_beats_detect", { range: "workarea", kind: "downbeats" }); const d = det.data_from_project || det; out.detect = { ok: det.ok, status: d.status, count: d.count, ms: det._ms };
  const args = { target: "comp", times: d.times, tag: "downbeat", rangeStart: d.rangeStart, rangeEnd: d.rangeEnd };
  const plan = await tool("ae_markers_plan", args); out.plan = { willAdd: (plan.data_from_project || plan).willAdd };
  const stale = await tool("ae_markers_apply", Object.assign({ expectRevision: "1-deadbeef" }, args)); out.staleRefused = stale._isError;
  const badArg = await tool("ae_markers_apply", Object.assign({ evil: "x" }, args)); out.unknownArgRejected = badArg._isError;
  const [a1, a2] = await Promise.all([tool("ae_markers_apply", Object.assign({ expectRevision: s.revision }, args)), tool("ae_markers_list", { target: "comp" })]); // concurrent calls are serialised
  out.apply = { ok: a1.ok, added: (a1.data_from_project || a1).willAdd, isError: a1._isError, ms: a1._ms }; out.concurrentListSawMarkers = ((a2.data_from_project || a2).markers || []).length;
  const again = await tool("ae_markers_apply", Object.assign({ expectRevision: s.revision }, args)); const ag = again.data_from_project || again; out.reapply = { added: ag.willAdd, replaced: ag.willReplace }; // idempotent: replaces its own, adds no duplicates
  const list = await tool("ae_markers_list", { target: "comp" }); const mk = (list.data_from_project || list).markers; out.final = { count: mk.length, first: mk.slice(0, 3).map((m) => +m.time.toFixed(4)), tags: [...new Set(mk.map((m) => m.tag))] };
  const preset = await tool("ae_preset_apply", { name: "no such preset" }); out.missingPreset = preset._isError;
  fs.writeFileSync(path.join(__dirname, "..", "out", "mcp_e2e.json"), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
  srv.stdin.end();
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });

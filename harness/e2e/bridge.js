// Calls the running panel over its localhost bridge (same path the MCP server uses). Usage: node bridge.js <cmd> '<json args>'
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
function call(cmd, args, timeoutMs) {
  const b = JSON.parse(fs.readFileSync(path.join(process.env.AEW_DATA_DIR || path.join(os.homedir(), "Documents", "AEWorkbench"), "bridge.json"), "utf8"));
  const body = JSON.stringify({ cmd, args: args || {}, requestId: Math.random().toString(36).slice(2) });
  return new Promise((res, rej) => {
    const t0 = Date.now();
    const req = http.request({ host: "127.0.0.1", port: b.port, path: "/rpc", method: "POST", timeout: timeoutMs || 300000, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "X-AEW-Token": b.token } }, (r) => {
      let d = ""; r.on("data", (c) => (d += c)); r.on("end", () => { try { const j = JSON.parse(d); j._ms = Date.now() - t0; res(j); } catch (e) { rej(new Error("bad reply " + d.slice(0, 200))); } });
    });
    req.on("error", rej); req.on("timeout", () => req.destroy(new Error("timeout"))); req.end(body);
  });
}
module.exports = { call };
if (require.main === module) call(process.argv[2], process.argv[3] ? JSON.parse(process.argv[3]) : {}).then((r) => console.log(JSON.stringify(r, null, 1).slice(0, 4000)), (e) => { console.error(String(e)); process.exit(1); });

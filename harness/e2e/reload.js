// Reloads the open panel in place (development helper) and waits for it to come back. Also: node reload.js metrics
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const bf = path.join(os.homedir(), "Documents", "AEWorkbench", "bridge.json");
const req = (method, url) => new Promise((res, rej) => { const b = JSON.parse(fs.readFileSync(bf, "utf8")); const r = http.request({ host: "127.0.0.1", port: b.port, path: url, method, headers: { "X-AEW-Token": b.token, "Content-Length": 0 } }, (x) => { let d = ""; x.on("data", (c) => (d += c)); x.on("end", () => res(d)); }); r.on("error", rej); r.end(); });
(async () => {
  if (process.argv[2] === "metrics") { console.log(await req("GET", "/metrics")); return; }
  const before = fs.statSync(bf).mtimeMs; await req("POST", "/reload");
  for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 500)); if (fs.existsSync(bf) && fs.statSync(bf).mtimeMs > before) { console.log("panel reloaded"); return; } }
  console.log("panel did not come back"); process.exit(1);
})();

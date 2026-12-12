// Runs every test that does not need After Effects. Usage: node harness/run-all.js
const cp = require("child_process"), path = require("path"), root = path.join(__dirname, "..");
const py = (venv) => path.join(root, "worker", venv, "Scripts", "python.exe");
const suites = [
  ["panel logic (registry, beat grid, migrations)", "node", ["panel/js/test/panel.test.js"]],
  ["keyframe reducer", "node", ["worker/cadence/tests/keyReduce.test.js"]],
  ["MCP server contract (fake panel)", "node", ["mcp/test/run.js"]],
  ["recommender evaluation", "node", ["panel/js/recommend/test/eval.js"]],
  ["beat tracker unit tests", py(".venv-beats"), ["worker/beats/test_beats.py"]],
  ["beat tracker strict fixtures", py(".venv-beats"), ["worker/beats/evaluate.py"]],
  ["cadence fixtures", py(".venv-cadence"), ["worker/cadence/fixtures.py", "check"]],
  ["matte metrics self-test", py(".venv-matte-eval"), ["worker/matte/metrics.py", "selftest"]],
];
let bad = 0;
for (const [name, exe, args] of suites) {
  const t0 = Date.now(), r = cp.spawnSync(exe, args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const ok = r.status === 0, last = ((r.stdout || "") + (r.stderr || "")).trim().split(/\r?\n/).slice(-1)[0] || "";
  console.log((ok ? "PASS " : "FAIL ") + name + "  (" + ((Date.now() - t0) / 1000).toFixed(1) + " s)  " + last.slice(0, 110));
  if (!ok) bad++;
}
console.log(bad ? bad + " suite(s) failed" : "all " + suites.length + " suites passed");
process.exit(bad ? 1 : 0);

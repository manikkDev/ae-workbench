// Soak: edit / idle / cancel / reload cycles through the live panel for N minutes (default 30).
// Needs the panel open and a comp with ONE music layer selected (harness/spikes/music_comp.jsx).
// Records AE, panel and sampler memory/handles each minute and checks for leaked worker processes at the end.
const { call } = require("./bridge.js"), cp = require("child_process"), http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const MIN = Number(process.argv[2] || 30), bf = path.join(os.homedir(), "Documents", "AEWorkbench", "bridge.json");
const raw = (method, url) => new Promise((res, rej) => { const b = JSON.parse(fs.readFileSync(bf, "utf8")); const r = http.request({ host: "127.0.0.1", port: b.port, path: url, method, timeout: 10000, headers: { "X-AEW-Token": b.token, "Content-Length": 0 } }, (x) => { let d = ""; x.on("data", (c) => (d += c)); x.on("end", () => res(d)); }); r.on("error", rej); r.on("timeout", () => r.destroy(new Error("timeout"))); r.end(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = () => JSON.parse(cp.execFileSync("powershell.exe", ["-NoProfile", "-Command", "$o=@{}; Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(AfterFX|CEPHtmlEngine|AeSampler|python)\\.exe$' } | ForEach-Object { $k = $_.Name -replace '\\.exe$',''; if ($k -eq 'CEPHtmlEngine') { if ($_.CommandLine -notmatch 'com\\.aew\\.workbench') { return }; $k='panel' }; if ($k -eq 'python' -and $_.CommandLine -notmatch 'Ae Essentials plugin') { return }; if (-not $o[$k]) { $o[$k]=@{n=0;privMB=0;handles=0} }; $o[$k].n++; $o[$k].privMB += [math]::Round($_.PrivatePageCount/1MB,1); $o[$k].handles += $_.HandleCount }; $o | ConvertTo-Json -Compress"], { encoding: "utf8" }) || "{}");
(async () => {
  const log = { minutes: MIN, started: new Date().toISOString(), cycles: 0, errors: [], hangs: 0, cancels: 0, cancelLeftPartial: 0, reloads: 0, samples: [], latency: {} };
  const lat = (k, ms) => (log.latency[k] = log.latency[k] || []).push(ms);
  const end = Date.now() + MIN * 60000; let nextSample = 0, cycle = 0;
  const guard = async (name, fn) => { try { const r = await fn(); if (r && r._ms !== undefined) lat(name, r._ms); if (r && r.ok === false && !/Cancelled/.test(r.error || "")) log.errors.push(name + ": " + r.error); return r; } catch (e) { log.errors.push(name + ": " + e.message); if (/timeout/.test(e.message)) log.hangs++; return null; } };
  while (Date.now() < end) {
    if (Date.now() >= nextSample) { log.samples.push(Object.assign({ t: Math.round((Date.now() - (end - MIN * 60000)) / 60000) }, procs())); nextSample = Date.now() + 60000; }
    cycle++; log.cycles = cycle;
    const s = await guard("inspect", () => call("selection.inspect", {}, 15000));
    if (!s || !s.ok) { await sleep(5000); continue; }
    const kind = cycle % 3;
    if (kind === 0) { // full edit: detect, plan, apply (replaces its own markers each time)
      const b = await guard("beats.detect", () => call("beats.detect", { range: "workarea", kind: "beats" }, 120000));
      if (b && b.ok) { const a = { target: "comp", times: b.result.times, tag: "beat", rangeStart: b.result.rangeStart, rangeEnd: b.result.rangeEnd }; await guard("markers.plan", () => call("markers.plan", a, 15000)); await guard("markers.apply", () => call("markers.apply", Object.assign({ expectRevision: s.result.revision }, a), 15000)); }
    } else if (kind === 1) { // start a job and cancel it mid-flight
      const p = guard("beats.detect(cancelled)", () => call("beats.detect", { range: "workarea", kind: "beats" }, 120000));
      await sleep(900); const c = JSON.parse(await raw("POST", "/cancel")); if (c.hadJob) log.cancels++;
      await p; await guard("markers.list", () => call("markers.list", { target: "comp" }, 15000));
    } else { await guard("preset.list", () => call("preset.list", {}, 15000)); await sleep(15000); } // idle stretch
    if (cycle % 20 === 0) { try { const before = fs.statSync(bf).mtimeMs; await raw("POST", "/reload"); for (let i = 0; i < 40; i++) { await sleep(500); if (fs.existsSync(bf) && fs.statSync(bf).mtimeMs > before) break; } log.reloads++; await sleep(3000); } catch (e) { log.errors.push("reload: " + e.message); } }
    await sleep(4000);
  }
  await sleep(5000);
  log.final = procs(); log.leakedWorkers = (log.final.python || { n: 0 }).n;
  const jobs = path.join(os.homedir(), "Documents", "AEWorkbench", "jobs"); log.partialDirsLeft = fs.readdirSync(jobs).filter((d) => fs.existsSync(path.join(jobs, d, "out.partial"))).length;
  const first = log.samples[1] || log.samples[0], last = log.samples[log.samples.length - 1];
  log.growth = {}; for (const k of ["AfterFX", "panel", "AeSampler"]) if (first[k] && last[k]) log.growth[k] = { privMB: +(last[k].privMB - first[k].privMB).toFixed(1), handles: last[k].handles - first[k].handles };
  for (const k of Object.keys(log.latency)) { const a = log.latency[k].sort((x, y) => x - y); log.latency[k] = { n: a.length, median: a[Math.floor(a.length / 2)], p95: a[Math.min(a.length - 1, Math.floor(a.length * 0.95))] }; }
  fs.writeFileSync(path.join(__dirname, "..", "out", "soak.json"), JSON.stringify(log, null, 1));
  console.log(JSON.stringify({ cycles: log.cycles, errors: log.errors.slice(0, 8), errorCount: log.errors.length, hangs: log.hangs, cancels: log.cancels, reloads: log.reloads, leakedWorkers: log.leakedWorkers, partialDirsLeft: log.partialDirsLeft, growth: log.growth, latency: log.latency }, null, 1));
})();

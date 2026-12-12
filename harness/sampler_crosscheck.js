// Runs the sampler and Windows' own Get-Counter over the same window and compares matched counters.
const cp = require("child_process"), path = require("path"), fs = require("fs");
const samp = cp.spawn(path.join(__dirname, "..", "tools", "sampler", "AeSampler.exe"), ["--interval", "2000", "--watch", "AfterFX"]);
const S = []; let buf = "";
samp.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (m.type === "sample") { m._at = Date.now(); S.push(m); } } catch (e) {} } });
const ctr = ["\\Processor Information(_Total)\\% Processor Time", "\\Memory\\Available Bytes", "\\Memory\\Committed Bytes", "\\Memory\\Commit Limit", "\\GPU Adapter Memory(*)\\Dedicated Usage", "\\Process(AfterFX)\\Private Bytes", "\\Process(AfterFX)\\Working Set", "\\LogicalDisk(D:)\\Free Megabytes", "\\GPU Engine(*engtype_3D)\\Utilization Percentage"];
const ps = `$c = ${ctr.map((c) => "'" + c + "'").join(",")}; Get-Counter -Counter $c -SampleInterval 2 -MaxSamples 15 | ForEach-Object { $o = @{}; foreach ($s in $_.CounterSamples) { $k = ($s.Path -replace '^\\\\\\\\[^\\\\]+','' -replace '\\(.*\\)','(*)'); if ($k -match 'dedicated usage') { if (-not $o[$k] -or $s.CookedValue -gt $o[$k]) { $o[$k] = $s.CookedValue } } elseif ($k -match 'utilization percentage') { $o[$k] = [double]$o[$k] + $s.CookedValue } else { $o[$k] = $s.CookedValue } }; $o | ConvertTo-Json -Compress }`;
setTimeout(() => {
  const t0 = Date.now();
  cp.execFile("powershell.exe", ["-NoProfile", "-Command", ps], { maxBuffer: 1 << 24 }, (e, so) => {
    const t1 = Date.now(); samp.stdin.write("quit\n");
    const W = so.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)).slice(1), X = S.filter((s) => s._at >= t0 + 2500 && s._at <= t1 + 500);
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length, w = (frag) => avg(W.map((o) => o[Object.keys(o).find((k) => k.includes(frag))])), gb = (v) => +(v / 2 ** 30).toFixed(2);
    const ae = X.map((s) => s.procs.find((p) => p.name === "AfterFX")), vol = S.find((s) => s.volumes).volumes.find((v) => v.name === "D:\\");
    const rows = [
      ["CPU % (Processor Time, all logical processors)", +avg(X.map((s) => s.cpu.time)).toFixed(1), +w("% processor time").toFixed(1), "%"],
      ["RAM available", gb(avg(X.map((s) => s.mem.available))), gb(w("available bytes")), "GB"],
      ["Committed", gb(avg(X.map((s) => s.mem.committed))), gb(w("committed bytes")), "GB"],
      ["Commit limit", gb(avg(X.map((s) => s.mem.commitLimit))), gb(w("commit limit")), "GB"],
      ["GPU dedicated memory in use", gb(avg(X.map((s) => Math.max(...s.gpu.adapters.map((a) => a.dedicated))))), gb(w("dedicated usage")), "GB"],
      ["GPU 3D engine utilisation", +avg(X.map((s) => (s.gpu.engtype || {})["3D"] || 0)).toFixed(1), +w("utilization percentage").toFixed(1), "%"],
      ["AfterFX private bytes", gb(avg(ae.map((p) => p.privateBytes))), gb(w("private bytes")), "GB"],
      ["AfterFX working set", gb(avg(ae.map((p) => p.workingSet))), gb(w("working set")), "GB"],
      ["D: free space", gb(vol.free), +(w("free megabytes") / 1024).toFixed(2), "GB"],
    ].map(([name, sampler, windows, unit]) => ({ name, sampler, windows, unit, diff: +(sampler - windows).toFixed(2) }));
    const out = { window: `${X.length} sampler samples vs ${W.length} Get-Counter samples, 2 s interval, same ${((t1 - t0) / 1000).toFixed(0)} s window`, rows };
    fs.writeFileSync(path.join(__dirname, "out", "sampler_crosscheck.json"), JSON.stringify(out, null, 1)); console.log(out.window); console.table(rows);
  });
}, 4000);

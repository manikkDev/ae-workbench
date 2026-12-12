// System strip: one long-lived sampler process (tools\sampler\AeSampler.exe), JSON lines in, no shell per sample,
// nothing written to disk. Paused while the panel is hidden or the editor pauses it. If it fails, editing still works.
(function (P) {
    var $ = P.$, child = null, lastCpu = null, last = null, lastAt = 0, hist = [], HIST = 150, paused = false, ageTimer = null, cacheInfo = null, failed = "";
    function pct(x) { return (x === null || x === undefined || isNaN(x)) ? "–" : x.toFixed(0) + "%"; }
    function gb(b) { return (b / 1073741824).toFixed(1); }
    function send(cmd) { try { if (child) child.stdin.write(cmd + "\n"); } catch (e) {} }
    function cls(el, v, warn, crit) { el.className = v >= crit ? "crit" : (v >= warn ? "hot" : ""); }
    function gpuMem(s) { var d = 0, sh = 0; (s.gpu.adapters || []).forEach(function (a) { d = Math.max(d, a.dedicated); sh = Math.max(sh, a.shared); }); return { dedicated: d, shared: sh }; }
    function render() {
        var s = last;
        if (!s) { $("sys-cpu").textContent = failed ? "System monitor unavailable" : "System…"; $("sys-ram").textContent = $("sys-gpu").textContent = $("sys-disk").textContent = ""; return; }
        var memPct = 100 * s.mem.used / s.mem.total, gm = gpuMem(s), free = s.volumes || (hist.length ? hist[hist.length - 1].volumes : null) || [];
        if (s.volumes) P.volumes = s.volumes; free = P.volumes || [];
        $("sys-cpu").textContent = "CPU " + pct(s.cpu.time); cls($("sys-cpu"), s.cpu.time, 85, 97);
        $("sys-ram").textContent = "RAM " + gb(s.mem.used) + "/" + gb(s.mem.total) + " GB";
        // pressure is about what is still available and how close commit is to its limit, not the used % alone
        var pressure = s.mem.available < 1.5e9 || s.mem.committed / s.mem.commitLimit > 0.92;
        $("sys-ram").className = pressure ? "crit" : (s.mem.available < 3e9 ? "hot" : "");
        $("sys-gpu").textContent = "GPU " + pct(s.gpu.util) + " · " + gb(gm.dedicated) + " GB";
        var minFree = null; free.forEach(function (v) { if (minFree === null || v.free < minFree.free) minFree = v; });
        $("sys-disk").textContent = minFree ? minFree.name.slice(0, 2) + " " + gb(minFree.free) + " GB free" : ""; if (minFree) cls($("sys-disk"), -minFree.free, -20e9, -5e9);
        if (!$("sys-detail").hidden) detail();
    }
    function row(a, b) { return "<tr><td>" + P.esc(a) + "</td><td>" + P.esc(b) + "</td></tr>"; }
    function sec(a) { return "<tr class='sec'><td colspan='2'>" + P.esc(a) + "</td></tr>"; }
    function detail() {
        var s = last; if (!s) { $("sys-detail").innerHTML = "<div class='hint'>" + P.esc(failed || "Waiting for the first sample…") + "</div>"; return; }
        var gm = gpuMem(s), h = "<table>", job = P.currentJob(), ae = (s.procs || []).filter(function (p) { return /AfterFX/i.test(p.name); }), mine = (s.procs || []).filter(function (p) { return !/AfterFX/i.test(p.name); });
        h += sec("Whole machine") + row("CPU (all " + (P.ncpu || "") + " logical processors)", pct(s.cpu.time)) + row("CPU utility (turbo-weighted)", pct(s.cpu.utility)) + row("RAM used / available / total", gb(s.mem.used) + " / " + gb(s.mem.available) + " / " + gb(s.mem.total) + " GB") + row("Committed / commit limit", gb(s.mem.committed) + " / " + gb(s.mem.commitLimit) + " GB");
        h += row("Memory pressure", s.mem.available < 1.5e9 || s.mem.committed / s.mem.commitLimit > 0.92 ? "HIGH (little available or near commit limit)" : (s.mem.available < 3e9 ? "tight" : "ok"));
        h += sec("After Effects");
        if (ae.length) ae.forEach(function (p) { h += row("AfterFX.exe CPU (of whole machine)", pct(p.cpu)) + row("Private bytes / working set", gb(p.privateBytes) + " / " + gb(p.workingSet) + " GB") + row("GPU engine / dedicated memory", pct(p.gpu) + " / " + gb(p.gpuDedicated) + " GB"); });
        else h += row("AfterFX.exe", "not found by the sampler");
        h += "<tr><td colspan='2' class='hint'>The panel itself runs inside After Effects' CEP helper processes, which Windows does not attribute to this tool; their cost is measured separately in the benchmark report.</td></tr>";
        h += sec("This tool's own processes");
        mine.forEach(function (p) { h += row(p.name + " (pid " + p.pid + ")", pct(p.cpu) + " CPU · " + P.fmtBytes(p.privateBytes) + " private · " + P.fmtBytes(p.workingSet) + " WS" + (p.gpuDedicated ? " · " + gb(p.gpuDedicated) + " GB VRAM" : "")); });
        h += row("Active job", job ? job.label + (job.paused ? " (paused)" : "") : "none");
        h += sec("GPU") + row("Adapter", P.gpuName || "…") + row("Utilisation (busiest engine)", pct(s.gpu.util));
        Object.keys(s.gpu.engtype || {}).forEach(function (k) { h += row("  " + k, pct(s.gpu.engtype[k])); });
        h += row("Dedicated / shared memory in use", gb(gm.dedicated) + " / " + gb(gm.shared) + " GB") + row("Dedicated capacity", P.gpuTotal ? gb(P.gpuTotal) + " GB" : "Unavailable");
        h += sec("Storage");
        (P.volumes || []).forEach(function (v) { h += row(v.name + " free", gb(v.free) + " of " + gb(v.total) + " GB"); });
        (s.disk || []).filter(function (d) { return d.name !== "_Total"; }).forEach(function (d) { h += row("Disk " + d.name + " read / write", P.fmtBytes(d.readBps) + "/s / " + P.fmtBytes(d.writeBps) + "/s · " + (d.secPerTransfer * 1000).toFixed(1) + " ms per I/O"); });
        h += row("Tool data folder", P.DATA) + row("Tool cache and job scratch", cacheInfo ? P.fmtBytes(cacheInfo.bytes) + " (measured " + new Date(cacheInfo.at).toLocaleTimeString() + ")" : "not measured yet");
        h += sec("Drive health") + row("SSD temperature / wear", "Unavailable (Windows only exposes it to administrator tools; no score is derived)");
        h += "</table><div class='row wrap' style='margin-top:6px'><button id='sys-cache'>Measure cache</button><button id='sys-clear'>Clear expendable cache</button><button id='sys-export'>Export diagnostics…</button></div><div class='hint' id='sys-age'></div>";
        $("sys-detail").innerHTML = h; age();
        $("sys-cache").onclick = function () { cacheInfo = { bytes: P.cacheBytes(), at: Date.now() }; detail(); };
        $("sys-clear").onclick = function () { // only job scratch and decode cache; presets, shelf and settings are never touched
            if (P.currentJob()) { P.status("A job is running; its scratch is protected", "warn"); return; }
            var n = 0; ["jobs", "cache"].forEach(function (d) { (function rm(p, top) { P.fs.readdirSync(p).forEach(function (f) { var q = P.path.join(p, f); if (P.fs.statSync(q).isDirectory()) { rm(q, false); P.fs.rmdirSync(q); } else if (!/folder-workspace|folder-paths/.test(f)) { P.fs.unlinkSync(q); n++; } }); })(P.dataPath(d), true); });
            cacheInfo = { bytes: P.cacheBytes(), at: Date.now() }; P.status("Removed " + n + " cached files", "ok"); detail();
        };
        $("sys-export").onclick = function () {
            var r = window.cep.fs.showSaveDialogEx("Export diagnostics", "", ["json"], "ae-workbench-diagnostics.json"); if (r.err || !r.data) return;
            var m = {}; Object.keys(P.metrics).forEach(function (k) { m[k] = P.p95(k); });
            P.fs.writeFileSync(r.data, JSON.stringify({ exported: new Date().toISOString(), version: P.VERSION, ae: P.aeVersion, latencyMs: m, lastSample: last, history: hist }, null, 1)); P.status("Diagnostics exported", "ok");
        };
    }
    function age() { var el = $("sys-age"); if (el) el.textContent = paused ? "Sampling paused." : (last ? "Sample age " + ((Date.now() - lastAt) / 1000).toFixed(0) + " s · interval 2 s · " + hist.length + " samples kept in memory, none on disk" : ""); }
    function start() {
        var exe = P.path.join(P.ROOT, "tools", "sampler", "AeSampler.exe"), buf = "";
        if (!P.fs.existsSync(exe)) { failed = "Sampler not built (tools\\sampler\\build.cmd)"; render(); return; }
        try { child = P.cp.spawn(exe, ["--interval", "2000", "--watch", "AfterFX"], { windowsHide: true }); } catch (e) { failed = e.message; render(); return; }
        child.stdout.on("data", function (d) {
            buf += d.toString("utf8"); var lines = buf.split(/\r?\n/); buf = lines.pop();
            lines.forEach(function (l) { var m; try { m = JSON.parse(l); } catch (e) { return; }
                if (m.type === "hello") { P.ncpu = m.ncpu; P.samplerPid = m.pid; }
                if (m.type === "sample") { if (m.cpu && typeof m.cpu.time === "number" && !isNaN(m.cpu.time)) lastCpu = m.cpu; else if (lastCpu) m.cpu = lastCpu; else m.cpu = { time: NaN, utility: NaN }; // the counter occasionally returns no value for one interval: keep the last reading
                    last = m; lastAt = Date.now(); P.lastSample = m; hist.push({ t: m.t, cpu: m.cpu.time, memAvail: m.mem.available, gpu: m.gpu.util }); if (hist.length > HIST) hist.shift(); render(); } });
        });
        child.on("error", function (e) { failed = e.message; child = null; render(); });
        child.on("close", function () { child = null; });
        window.addEventListener("unload", function () { send("quit"); try { child.stdin.end(); } catch (e) {} });
    }
    function syncPids() { var p = P.jobPids().concat(P.samplerPid ? [P.samplerPid] : []); send("pids " + p.join(",")); }
    function setPaused(v, byUser) {
        if (byUser) { P.settings.sysPaused = v; P.save(); }
        var eff = P.settings.sysPaused || document.hidden;
        // while a job runs keep sampling (its scheduler needs memory headroom) even if the panel is hidden
        if (document.hidden && P.currentJob() && !P.settings.sysPaused) eff = false;
        if (eff !== paused) { paused = eff; send(paused ? "pause" : "resume"); }
        $("sys-pause").textContent = P.settings.sysPaused ? "▶" : "❚❚"; $("sys-pause").title = P.settings.sysPaused ? "Resume sampling" : "Pause sampling"; age();
    }
    P.initSystem = function () {
        start();
        P.exec("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], 8000).then(function (r) { if (r.ok && r.stdout.trim()) { var a = r.stdout.trim().split(/\r?\n/)[0].split(","); P.gpuName = a[0].trim(); P.gpuTotal = Number(a[1]) * 1048576; } else P.gpuName = "Unavailable (no vendor tool)"; });
        $("sys").addEventListener("click", function (e) {
            if (e.target.id === "sys-pause") { setPaused(!P.settings.sysPaused, true); return; }
            var d = $("sys-detail"); d.hidden = !d.hidden; $("sys").setAttribute("aria-expanded", String(!d.hidden)); P.settings.sysExpanded = !d.hidden; P.save(); if (!d.hidden) detail();
        });
        $("sys").addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("sys").click(); } });
        document.addEventListener("visibilitychange", function () { setPaused(); });
        setInterval(function () { syncPids(); setPaused(); age(); }, 2000);
        if (P.settings.sysExpanded) { $("sys-detail").hidden = false; detail(); }
        setPaused(); render();
    };
    P.sysHistory = function () { return hist; };
})(AEWP);

// Panel core: paths, versioned storage, host bridge (serialised), worker jobs, context polling, localhost bridge for MCP.
// Runs in CEP 10 (Chromium 74 + Node 12): no optional chaining, no nullish coalescing.
var AEWP = (function () {
    var cs = new CSInterface();
    var fs = require("fs"), path = require("path"), os = require("os"), cp = require("child_process"), http = require("http"), crypto = require("crypto");
    function extPath() { return decodeURI(window.__adobe_cep__.getSystemPath("extension")).replace(/^file:\/{2,3}/, ""); } // not every CSInterface build ships SystemPath
    var EXT = fs.realpathSync(extPath()); // resolves the junction back to <install>\panel
    var ROOT = path.resolve(EXT, "..");
    var DATA = process.env.AEW_DATA_DIR || path.join(os.homedir(), "Documents", "AEWorkbench");
    var VERSION = "0.1.0", SCHEMA = 2;
    var P = { cs: cs, fs: fs, path: path, cp: cp, EXT: EXT, ROOT: ROOT, DATA: DATA, VERSION: VERSION, ctx: null, panelCommands: {}, metrics: {} };

    // ---------- storage
    function ensureDir(d) { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); return d; }
    ["", "presets", "presets/ffx", "shelf", "cache", "jobs", "logs"].forEach(function (s) { ensureDir(path.join(DATA, s)); });
    P.dataPath = function () { return path.join.apply(path, [DATA].concat([].slice.call(arguments))); };
    P.readJson = function (file, def) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return def; } };
    P.writeJson = function (file, obj) { // staged write: a crash or full disk never leaves a half-written file
        var tmp = file + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), "utf8");
        fs.renameSync(tmp, file);
    };
    // settings: schema 1 stored pins as labels; schema 2 stores command ids.
    function migrate(s) {
        if (!s.schema) s.schema = 1;
        if (s.schema === 1) {
            var map = { "Null": "layer.null", "Adjustment": "layer.adjustment", "Precompose": "layer.precompose" };
            s.pins = (s.pins || []).map(function (p) { return map[p] || p; }).filter(function (p) { return !!AEWRegistry.byId[p]; });
            s.schema = 2;
        }
        return s;
    }
    var defaults = { schema: SCHEMA, groups: {}, pins: ["layer.null", "layer.adjustment", "layer.precompose"], recents: [], tab: "actions", opts: {}, feedbackOptIn: false, feedback: {}, sysExpanded: false, sysPaused: false, lastPaste: null };
    var settingsFile = P.dataPath("settings.json");
    P.settings = migrate(Object.assign({}, defaults, P.readJson(settingsFile, {})));
    P.migrateSettings = migrate;
    var saveTimer = null;
    P.save = function () { clearTimeout(saveTimer); saveTimer = setTimeout(function () { try { P.writeJson(settingsFile, P.settings); } catch (e) { P.status("Could not save settings: " + e.message, "bad"); } }, 150); };

    // ---------- small UI helpers
    P.$ = function (id) { return document.getElementById(id); };
    P.esc = function (s) { return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    P.status = function (msg, kind) { var s = P.$("status"); s.textContent = msg || ""; s.className = "status" + (kind ? " " + kind + " pulse" : ""); s.title = msg || ""; };
    P.out = function (id, html) { P.$(id).innerHTML = html || ""; };
    P.list = function (items, cls) { return items.length ? "<ul>" + items.map(function (x) { return "<li" + (cls ? ' class="' + cls + '"' : "") + ">" + P.esc(x) + "</li>"; }).join("") + "</ul>" : ""; };
    P.fmtBytes = function (b) { if (b >= 1073741824) return (b / 1073741824).toFixed(1) + " GB"; if (b >= 1048576) return (b / 1048576).toFixed(0) + " MB"; return (b / 1024).toFixed(0) + " KB"; };

    // ---------- host bridge: one ExtendScript call at a time
    var hostQ = Promise.resolve(), hostBusy = 0;
    function evalScript(code) { return new Promise(function (res) { cs.evalScript(code, res); }); }
    P.loadHost = function () {
        var files = ["aew_core", "aew_actions", "aew_markers", "aew_presets", "aew_graph", "aew_shelf", "aew_dup", "aew_keys", "aew_extras", "aew_layers", "aew_transform", "aew_time", "aew_anim", "aew_text", "aew_color", "aew_shapes", "aew_comps", "aew_project", "aew_rigs", "aew_retime", "aew_templates", "aew_previews", "aew_interp"]
            .filter(function (f) { return fs.existsSync(path.join(EXT, "jsx", f + ".jsx")); }); // a missing optional module must not stop the panel
        var dir = extPath().replace(/\\/g, "/");
        return files.reduce(function (p, f) {
            return p.then(function () {
                return evalScript('try { $.evalFile(new File("' + dir + "/jsx/" + f + '.jsx")); "ok"; } catch (e) { "ERR " + e + " line " + e.line; }').then(function (r) {
                    if (r !== "ok") throw new Error("Host script " + f + " failed to load: " + r);
                });
            });
        }, Promise.resolve());
    };
    function record(cmd, ms) { var m = P.metrics[cmd] || (P.metrics[cmd] = []); m.push(ms); if (m.length > 200) m.shift(); }
    P.host = function (cmd, args) {
        var run = function () {
            var t0 = performance.now(); hostBusy++;
            return evalScript("AEW.dispatch(" + JSON.stringify(cmd) + "," + JSON.stringify(JSON.stringify(args || {})) + ")").then(function (r) {
                hostBusy--; record(cmd, performance.now() - t0);
                if (!r || r === "EvalScript error.") return { ok: false, error: "After Effects did not answer (a dialog may be open)", code: "error" };
                try { return JSON.parse(r); } catch (e) { return { ok: false, error: "Bad reply from host: " + String(r).slice(0, 200), code: "error" }; }
            });
        };
        hostQ = hostQ.then(run, run);
        return hostQ;
    };
    P.p95 = function (cmd) { var m = (P.metrics[cmd] || []).slice().sort(function (a, b) { return a - b; }); return m.length ? { n: m.length, median: m[Math.floor(m.length / 2)], p95: m[Math.min(m.length - 1, Math.floor(m.length * 0.95))] } : null; };

    // ---------- context (cheap poll, only while visible and idle)
    var ctxListeners = [];
    P.onCtx = function (fn) { ctxListeners.push(fn); };
    P.refreshCtx = function () {
        return P.host("selection.inspect").then(function (r) {
            P.ctx = r.ok ? r.result : null;
            ctxListeners.forEach(function (fn) { try { fn(P.ctx); } catch (e) { console.error(e); } });
            return P.ctx;
        });
    };
    // The test harness drops a HARNESS file while it drives After Effects: polling in the middle of a script that is
    // closing/creating projects made AE raise "internal verification failure {no current context}".
    var harnessFlag = P.dataPath("cache", "HARNESS");
    setInterval(function () { if (!document.hidden && hostBusy === 0 && !P.noPoll && !fs.existsSync(harnessFlag)) P.refreshCtx(); }, 2000);

    // ---------- run a registry command from a button / palette / recipe
    P.run = function (id, args, opts) {
        var cmd = AEWRegistry.byId[id], t0 = performance.now();
        opts = opts || {};
        var go = function () {
            if (cmd) {
                var why = AEWRegistry.unavailable(cmd, P.ctx);
                if (why) { P.status((cmd.label || id) + ": " + why, "warn"); return Promise.resolve({ ok: false, error: why, code: "precondition" }); }
                P.settings.recents = [id].concat(P.settings.recents.filter(function (x) { return x !== id; })).slice(0, 8); P.save();
            }
            var p = (cmd && cmd.where === "panel") ? Promise.resolve(P.panelCommands[id](args || {})) : P.host(id, args);
            return p.then(function (r) {
                record("ui:" + id, performance.now() - t0);
                if (!opts.quiet) {
                    if (r.ok) P.status((opts.label || (cmd ? cmd.label : id)) + " done" + ((cmd && cmd.undo === "single") || (!cmd && r.ok) ? " · Ctrl+Z undoes it" : ""), "ok");
                    else P.status(r.error + (r.hint ? " — " + r.hint : "") + (r.rolledBack ? " (changes rolled back)" : ""), r.code === "precondition" ? "warn" : "bad");
                }
                P.refreshCtx();
                return r;
            });
        };
        return P.ctx || (cmd && !(cmd.requires && (cmd.requires.comp || cmd.requires.sel))) ? go() : P.refreshCtx().then(go);
    };

    // ---------- worker jobs: one heavy job at a time, cancellable, pausable, isolated in its own process
    var jobQ = Promise.resolve(), current = null;
    P.jobPids = function () { return current && current.child ? [current.child.pid] : []; };
    P.currentJob = function () { return current; };
    function showJob() {
        var j = current, box = P.$("job");
        box.hidden = !j; if (!j) return;
        P.$("job-label").textContent = j.label + (j.note ? " · " + j.note : "") + (j.paused ? " · paused" : "") + (j.limit ? " · waiting on " + j.limit : "");
        P.$("job-bar").value = j.total ? Math.round(100 * j.done / j.total) : 0;
        P.$("job-pause").textContent = j.paused ? "Resume" : "Pause";
        P.$("job-pause").hidden = !j.jobDir;
    }
    P.runJob = function (spec) { // {label, exe, args, cwd, jobDir, onProgress}
        var start = function () {
            return new Promise(function (resolve) {
                var j = current = { label: spec.label, done: 0, total: 0, jobDir: spec.jobDir, paused: false, cancelled: false }, buf = "", result = null, err = "", stderr = "";
                var child;
                try { child = cp.spawn(spec.exe, spec.args, { cwd: spec.cwd || ROOT, windowsHide: true }); }
                catch (e) { current = null; showJob(); resolve({ ok: false, error: "Could not start worker: " + e.message }); return; }
                j.child = child; showJob();
                child.stdout.on("data", function (d) {
                    buf += d.toString("utf8");
                    var lines = buf.split(/\r?\n/); buf = lines.pop();
                    lines.forEach(function (line) {
                        if (!line.trim()) return;
                        var m; try { m = JSON.parse(line); } catch (e) { return; }
                        if (m.type === "progress") { j.done = m.done; j.total = m.total; j.note = m.note || ""; j.limit = m.limit || ""; showJob(); if (spec.onProgress) spec.onProgress(m); }
                        else if (m.type === "result") result = m;
                        else if (m.type === "error") err = m.message;
                        else if (!m.type && spec.rawResult) result = m;
                    });
                });
                child.stderr.on("data", function (d) { stderr = (stderr + d.toString("utf8")).slice(-2000); });
                child.on("error", function (e) { err = e.message; });
                child.on("close", function (code) {
                    if (spec.rawResult && buf.trim() && !result) { try { result = JSON.parse(buf); } catch (e) {} }
                    current = null; showJob();
                    if (j.cancelled) resolve({ ok: false, cancelled: true, error: "Cancelled" });
                    else if (result && !err) resolve({ ok: true, result: result });
                    else resolve({ ok: false, error: err || ("Worker stopped unexpectedly (exit " + code + ")" + (stderr ? ": " + stderr.split(/\r?\n/).filter(Boolean).slice(-2).join(" | ") : "")), crashed: !err });
                });
            });
        };
        if (current) P.status("Queued: " + spec.label + " (waiting for " + current.label + ")");
        jobQ = jobQ.then(start, start);
        return jobQ;
    };
    P.cancelJob = function () { var j = current; if (!j || !j.child) return; j.cancelled = true; try { cp.execFile("taskkill", ["/PID", String(j.child.pid), "/T", "/F"], { windowsHide: true }, function () {}); } catch (e) {} };
    P.pauseJob = function () {
        var j = current; if (!j || !j.jobDir) return;
        var f = path.join(j.jobDir, "PAUSE");
        j.paused = !j.paused;
        try { if (j.paused) fs.writeFileSync(f, "paused by editor"); else if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {}
        showJob();
    };
    P.python = function (venv) { return path.join(ROOT, "worker", venv, "Scripts", "python.exe"); };
    P.jobDir = function (kind) { var d = P.dataPath("jobs", kind + "-" + Date.now().toString(36)); ensureDir(d); return d; };
    P.ensureDir = ensureDir;
    P.exec = function (exe, args, timeoutMs) { // short helper commands (ffmpeg, ffprobe, powershell)
        return new Promise(function (res) { cp.execFile(exe, args, { windowsHide: true, timeout: timeoutMs || 120000, maxBuffer: 16 * 1024 * 1024 }, function (e, so, se) { res({ ok: !e, stdout: so || "", stderr: se || "", error: e ? e.message : "" }); }); });
    };
    P.cacheBytes = function () { // explicit refresh only; never scanned on a timer
        var total = 0; (function walk(d) { fs.readdirSync(d).forEach(function (n) { var p = path.join(d, n), st = fs.statSync(p); if (st.isDirectory()) walk(p); else total += st.size; }); })(P.dataPath("jobs")); (function walk(d) { fs.readdirSync(d).forEach(function (n) { var p = path.join(d, n), st = fs.statSync(p); if (st.isDirectory()) walk(p); else total += st.size; }); })(P.dataPath("cache"));
        return total;
    };

    // ---------- localhost bridge for the optional MCP server (same registry, allowlisted commands only)
    P.startBridge = function () {
        var token = crypto.randomBytes(24).toString("hex"), seen = {}, order = [], bridgeQ = Promise.resolve(); // bridgeQ: one bridge request at a time, in arrival order
        var server = http.createServer(function (req, res) {
            function send(code, obj) { var b = JSON.stringify(obj); res.writeHead(code, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(b) }); res.end(b); }
            if (req.method === "GET" && req.url === "/health") return send(200, { ok: true, version: VERSION, ae: P.aeVersion || null });
            if (req.method === "GET" && req.url === "/metrics") { // read-only latency numbers for the benchmark report
                if (req.headers["x-aew-token"] !== token) return send(401, { ok: false, error: "bad token" });
                var mm = {}; Object.keys(P.metrics).forEach(function (k) { mm[k] = P.p95(k); });
                return send(200, { ok: true, latencyMs: mm, job: current ? current.label : null, samplerPid: P.samplerPid || null, hidden: document.hidden, sysPaused: !!P.settings.sysPaused, heapMB: Math.round(process.memoryUsage().rss / 1048576) });
            }
            if (req.method === "POST" && req.url.indexOf("/selftest") === 0) {
                if (req.headers["x-aew-token"] !== token) return send(401, { ok: false, error: "bad token" });
                P.selfTest(decodeURIComponent(req.url.split("?")[1] || "")).then(function (r) { send(200, { ok: true, result: r }); }, function (e) { send(200, { ok: false, error: String(e) }); }); return;
            }
            if (req.method === "POST" && req.url === "/cancel") { // test hook: same as pressing Cancel on the running job
                if (req.headers["x-aew-token"] !== token) return send(401, { ok: false, error: "bad token" });
                var had = !!current; P.cancelJob(); return send(200, { ok: true, hadJob: had });
            }
            if (req.method === "POST" && req.url === "/reload") { // development only: reload the panel page in place (toggling the menu item can leave AE with an empty frame)
                if (req.headers["x-aew-token"] !== token) return send(401, { ok: false, error: "bad token" });
                send(200, { ok: true }); setTimeout(function () { try { fs.unlinkSync(P.dataPath("bridge.json")); } catch (e) {} try { server.close(); } catch (e2) {} location.reload(); }, 100); return;
            }
            if (req.method !== "POST" || req.url !== "/rpc") return send(404, { ok: false, error: "not found" });
            if (req.headers["x-aew-token"] !== token) return send(401, { ok: false, error: "bad token", code: "auth" });
            var body = "";
            req.setEncoding("utf8"); // decode across chunk boundaries (non-ASCII layer names)
            req.on("data", function (d) { body += d; if (body.length > 2e6) req.destroy(); });
            req.on("end", function () {
                var m; try { m = JSON.parse(body); } catch (e) { return send(400, { ok: false, error: "bad json" }); }
                var cmd = AEWRegistry.byId[m.cmd];
                if (!cmd || !cmd.mcp) return send(403, { ok: false, error: "Command is not exposed: " + m.cmd, code: "forbidden" });
                var v = AEWRegistry.validate(cmd, m.args);
                if (v.error) return send(400, { ok: false, error: v.error, code: "precondition" });
                var rid = m.requestId ? m.requestId + "|" + m.cmd + "|" + JSON.stringify(v.args) : null; // a replay must be the same call, not just the same id
                if (rid && seen[rid]) return seen[rid].then(function (r) { send(200, r); }); // retry returns the first result, runs once
                var runIt = function () { return P.refreshCtx().then(function () { return P.run(m.cmd, v.args, { quiet: true }); }); };
                var p = (bridgeQ = bridgeQ.then(runIt, runIt)).then(function (r) { P.status("Claude: " + cmd.label + (r.ok ? " done" : " refused"), r.ok ? "ok" : "warn"); return r; }, function (e) { return { ok: false, error: String(e && e.message || e), code: "error" }; });
                if (rid) { seen[rid] = p; order.push(rid); if (order.length > 100) delete seen[order.shift()]; }
                p.then(function (r) { send(200, r); });
            });
        });
        server.on("error", function (e) { P.status("MCP bridge unavailable: " + e.message, "warn"); });
        server.listen(0, "127.0.0.1", function () {
            try { P.writeJson(P.dataPath("bridge.json"), { port: server.address().port, token: token, pid: process.pid, version: VERSION }); } catch (e) {}
        });
        window.addEventListener("unload", function () { try { fs.unlinkSync(P.dataPath("bridge.json")); } catch (e) {} try { server.close(); } catch (e2) {} });
    };
    return P;
})();

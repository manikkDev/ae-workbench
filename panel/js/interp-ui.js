// Time section: AI slow motion. RIFE optical-flow frame interpolation in a local worker (worker/interp/interp.py),
// result imported as ProRes 422 HQ and placed above the source layer (panel/jsx/aew_interp.jsx).
(function (P) {
    var $ = P.$, esc = P.esc, path = P.path;
    var WORKER = path.join(P.ROOT, "worker", "interp", "interp.py"), FETCH = path.join(P.ROOT, "worker", "interp", "fetch.ps1"), PY = P.python(".venv-cadence"); // any Python 3 works (standard library only); the project venv does not depend on PATH inside After Effects
    var S = { eng: null, src: null, est: null, res: null, factor: 2, match: false }, estTimer = null;

    function worker(args) { // short calls (status, estimate): one JSON line on stdout, also when refused (exit 2)
        return P.exec(PY, [WORKER].concat(args), 120000).then(function (r) {
            try { return JSON.parse(r.stdout.trim().split(/\r?\n/).pop()); } catch (e) { return { type: "error", message: /ENOENT/.test(r.error) ? "Python 3 was not found on PATH (needed for the worker)" : (r.stderr || r.error || "no reply").slice(-200) }; }
        });
    }
    function mmss(s) { s = Math.max(0, Math.round(s)); return s >= 60 ? Math.floor(s / 60) + " min " + (s % 60) + " s" : s + " s"; }
    function factorFor(fps, target) { for (var f = 2; f <= 8; f++) { var k = fps * f / target; if (k >= 0.999 && Math.abs(k - Math.round(k)) < 1e-3) return f; } return null; } // same rule as interp.py factor_for_fps
    function factor() { return S.match && S.src ? factorFor(S.src.fps, S.src.compFps) : S.factor; }
    function out(html) { P.out("ip-out", html); }

    function showEngine() {
        var e = S.eng, ok = e && e.found && !e.error;
        $("ip-eng").innerHTML = !e ? "Engine: checking…" : ok ? "<span class='ok'>Engine ready</span> · RIFE (rife-ncnn-vulkan " + esc(e.version || "?") + ") on " + esc(e.gpu || "GPU") : "<span class='" + (e.found ? "bad" : "warn") + "'>" + esc(e.error) + "</span>";
        $("ip-dl").hidden = !(e && !e.found);
        if (ok) $("ip-model").innerHTML = e.models.map(function (m) { return "<option value='" + esc(m) + "'" + (m === e.default_model ? " selected" : "") + ">" + esc(m === "rife-v4.6" ? "RIFE 4.6 (best, default)" : m === "rife-v4" ? "RIFE 4.0 (older, same speed)" : m) + "</option>"; }).join("");
        update();
    }
    function checkEngine() { S.eng = null; showEngine(); return worker(["status"]).then(function (r) { S.eng = r.type === "error" ? { found: false, error: r.message } : r; showEngine(); }); }

    function update() { // chips, run button, estimate
        var f = factor();
        [].forEach.call($("ip-factor").querySelectorAll(".chip"), function (c) { var v = c.getAttribute("data-f"); c.setAttribute("aria-pressed", String(v === "match" ? S.match : !S.match && Number(v) === S.factor)); });
        $("ip-match").textContent = "Match comp rate" + (S.match && S.src ? (f ? " (" + f + "×)" : " (no whole factor)") : "");
        $("ip-run").disabled = !(S.eng && S.eng.found && !S.eng.error && S.src && S.est && !S.est.refusal && f);
        clearTimeout(estTimer); estTimer = setTimeout(estimate, 200);
    }
    function args(kind) {
        var a = [kind, "--src", S.src.path, "--in", String(S.src.fileIn), "--out", String(S.src.fileOut), "--factor", String(factor())];
        if ($("ip-model").value) a.push("--model", $("ip-model").value);
        if ($("ip-fast").checked) a.push("--fast");
        return a;
    }
    function estimate() {
        if (!S.src || !factor()) { $("ip-est").textContent = S.src ? "No whole factor up to 8× turns " + S.src.fps.toFixed(3) + " fps into a multiple of the comp's " + S.src.compFps.toFixed(3) + " fps: pick 2×, 4× or 8×." : ""; return; }
        var key = args("estimate").join("|"); if (S.est && S.est.key === key) return;
        worker(args("estimate")).then(function (r) {
            if (r.type === "error") { S.est = { key: key, refusal: r.message }; } else { S.est = r; S.est.key = key; }
            $("ip-est").innerHTML = S.est.refusal ? "<span class='warn'>" + esc(S.est.refusal) + "</span>" :
                r.frames + " source frames → " + r.out_frames + " frames at " + r.out_fps_value.toFixed(2) + " fps · about " + mmss(r.est_seconds) + " on the GPU · needs about " + P.fmtBytes(r.disk_need) + " of disk (" + P.fmtBytes(r.disk_free) + " free)" + (r.vfr_suspect ? "<div class='warn'>This file looks variable-frame-rate; timing may drift. Convert it to constant frame rate first if it does.</div>" : "");
            $("ip-run").disabled = !(S.eng && S.eng.found && !S.eng.error && !S.est.refusal);
        });
    }
    function useLayer() {
        return P.host("interp.source", {}).then(function (r) {
            if (!r.ok) { S.src = null; $("ip-srcinfo").innerHTML = "<span class='warn'>" + esc(r.error + (r.hint ? " — " + r.hint : "")) + "</span>"; update(); return; }
            var s = S.src = r.result; S.est = null; S.res = null; $("ip-place").disabled = true;
            $("ip-srcinfo").innerHTML = "<b>" + esc(s.layerName) + "</b> · " + s.width + "×" + s.height + " · " + s.fps.toFixed(3) + " fps · source frames " + s.firstFrame + "–" + (s.firstFrame + s.frames - 1) + " (" + s.frames + ")" + s.notes.map(function (n) { return "<div class='hint'>" + esc(n) + "</div>"; }).join("");
            update();
        });
    }
    function run() {
        if (!S.src || !S.est || S.est.refusal) return;
        var jd = P.jobDir("interp"), f = factor(), src = S.src;
        out("Interpolating " + esc(src.layerName) + " " + f + "×. You can keep working; Pause and Cancel are in the job bar.");
        P.runJob({ label: "AI slow motion " + f + "× · " + src.layerName, exe: PY, args: [WORKER].concat(args("run")).concat(["--job-dir", jd]), jobDir: jd,
                   onProgress: function (m) { if (m.eta !== null && m.eta !== undefined) out(esc(m.note || m.stage) + " · " + m.done + " / " + m.total + " · about " + mmss(m.eta) + " left"); }
        }).then(function (r) {
            if (r.cancelled) { out("<span class='warn'>Cancelled. Nothing was imported; the temporary frames are removed by the next run.</span>"); return; }
            if (!r.ok) { out("<span class='bad'>" + esc(r.error) + "</span>"); P.status("AI slow motion failed", "bad"); return; }
            S.res = r.result; S.res.src = src; $("ip-place").disabled = false;
            var t = r.result.timings;
            out("<span class='ok'>Ready</span> · " + r.result.frames + " frames, " + r.result.width + "×" + r.result.height + " ProRes 422 HQ · " + mmss(t.total_s) + " (" + t.interp_fps + " frames/s) · choose the mode and press <b>Place in comp</b>");
            P.status("AI slow motion ready: place it in the comp", "ok");
        });
    }
    function place() {
        var res = S.res; if (!res) return;
        P.run("interp.place", { path: res.file, factor: res.factor, mode: $("ip-mode").value, layerIndex: res.src.layerIndex, expectSource: res.src.path, firstFrame: res.src.firstFrame }, { label: "Place AI slow motion" }).then(function (r) {
            if (r.ok) out("<span class='ok'>Placed “" + esc(r.result.layer) + "”</span> above " + esc(r.result.sourceLayer) + " (" + r.result.frames + " frames at " + r.result.fps.toFixed(3) + " fps). " + r.result.notes.map(esc).join(" ") + " Ctrl+Z removes it and turns the source back on.");
            else out("<span class='warn'>" + esc(r.error + (r.hint ? " — " + r.hint : "")) + "</span>");
        });
    }
    function download(b) {
        if (b.textContent.indexOf("Really") !== 0) { b.textContent = "Really download 430 MB from github.com/nihui?"; setTimeout(function () { b.textContent = "Download engine (430 MB)"; }, 5000); return; }
        b.textContent = "Download engine (430 MB)"; b.disabled = true;
        P.runJob({ label: "Download RIFE engine", exe: "powershell.exe", args: ["-NoProfile", "-File", FETCH] }).then(function (r) {
            b.disabled = false;
            if (!r.ok) { $("ip-eng").innerHTML = "<span class='bad'>" + esc(r.cancelled ? "Download cancelled" : r.error) + "</span>"; return; }
            checkEngine();
        });
    }

    P.initInterp = function () {
        var g = P.addGroup("time", "tm.interp", "AI slow motion (frame interpolation)",
            "<p class='note'>Real in-between frames from RIFE optical flow on your GPU, like Twixtor: a local program, nothing is uploaded. <b>Slow motion</b> plays N× slower; <b>Smooth</b> keeps the speed with N× the frames.</p>" +
            "<div class='bar ip-eng'><span id='ip-eng' class='hint grow'>Engine: open this group to check it</span><button id='ip-dl' hidden>Download engine (430 MB)</button><button id='ip-check' title='Run a 2-frame GPU test'>Check</button></div>" +
            "<div class='bar'><button id='ip-src' class='primary'>Use selected layer</button></div><div id='ip-srcinfo' class='hint'>Select one footage layer (a video file) and press the button.</div>" +
            "<div class='chips' id='ip-factor'>" + [2, 4, 8].map(function (f) { return "<button class='chip' data-f='" + f + "'>" + f + "×</button>"; }).join("") + "<button class='chip' data-f='match' id='ip-match' title='Smallest factor whose frame rate the comp rate divides exactly (24 fps in a 60 fps comp: 5×)'>Match comp rate</button></div>" +
            "<div class='bar'><select id='ip-model' title='Interpolation model'></select><label class='chk' style='margin:0'><input type='checkbox' id='ip-fast'> Fast (half resolution: quicker, softer)</label></div>" +
            "<div id='ip-est' class='hint ip-est'></div>" +
            "<div class='bar'><button id='ip-run' class='primary' disabled>Run</button><span class='grow'></span><select id='ip-mode'><option value='slowmo'>Slow motion (N× slower)</option><option value='smooth'>Smooth (same speed, N× frames)</option></select><button id='ip-place' disabled>Place in comp</button></div>" +
            "<div id='ip-out' class='out'></div>", false);
        var checked = false;
        function onOpen() { if (g.open && !checked) { checked = true; checkEngine(); } }
        g.addEventListener("toggle", onOpen); onOpen();
        $("ip-check").onclick = checkEngine;
        $("ip-dl").onclick = function () { download($("ip-dl")); };
        $("ip-src").onclick = useLayer;
        $("ip-factor").addEventListener("click", function (e) { var v = e.target.getAttribute && e.target.getAttribute("data-f"); if (!v) return; S.match = v === "match"; if (!S.match) S.factor = Number(v); else $("ip-mode").value = "smooth"; update(); });
        $("ip-model").onchange = update; $("ip-fast").onchange = update;
        $("ip-run").onclick = run; $("ip-place").onclick = place;
    };
})(AEWP);

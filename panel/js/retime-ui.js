// Time section, version 3: duplicate-frame remover and smooth slow motion with speed-ramp presets (host: aew_retime.jsx).
(function (P) {
    var $ = P.$, esc = P.esc, path = P.path;
    function n(id, d) { var v = Number($(id).value); return isFinite(v) ? v : d; }
    function oneFootage() {
        return P.refreshCtx().then(function () {
            var L = P.ctx && P.ctx.layers.length === 1 ? P.ctx.layers[0] : null;
            if (!L || !L.hasVideo || !L.sourcePath) { P.status("Select one footage layer (a video file)", "warn"); return null; }
            return L;
        });
    }

    // ================= duplicate-frame remover
    var cache = {}; // analysis per source file + options, so Remove and Even do not decode twice
    function analyze(L) {
        var acc = $("dd-acc").value, sm = $("dd-small").checked, fast = $("dd-fast").checked, key = [L.sourcePath, acc, sm, fast].join("|");
        if (cache[key]) return Promise.resolve(cache[key]);
        var out = path.join(P.jobDir("dedupe"), "dedupe.json"), args = [path.join(P.ROOT, "worker", "cadence", "cadence.py"), L.sourcePath, "--dedupe", "--accuracy", acc, "--out", out];
        if (sm) args.push("--small-motion"); if (fast) args.push("--fast");
        P.out("dd-out", "Comparing frames…");
        return P.runJob({ label: "Duplicate frames", exe: P.python(".venv-cadence"), args: args }).then(function (r) {
            var d = P.readJson(out, null);
            if (!d || !d.keep) { P.out("dd-out", "<span class='bad'>" + esc(r.error || "The frame check failed") + "</span>"); return null; }
            cache[key] = d; return d;
        });
    }
    function dedupe(mode) {
        oneFootage().then(function (L) {
            if (!L) return;
            if (L.timeRemap || L.stretch !== 100) { P.status("“" + L.name + "” is already retimed: use Remove KF first, or pick the untouched layer", "warn"); return; }
            return analyze(L).then(function (d) {
                if (!d) return;
                if (!d.duplicates) { P.out("dd-out", "<span class='hint'>" + d.frames_decoded + " frames, no duplicates found at this accuracy.</span>"); return; }
                return P.run("frames.dedupe", { layerIndex: L.index, keepFrames: d.keep, sourceFps: d.fps, mode: mode }, { label: "Remove duplicate frames" }).then(function (r) {
                    if (!r.ok) { P.out("dd-out", ""); return; }
                    var x = r.result;
                    P.out("dd-out", "<span class='ok'>" + x.sourceFrames + " frames, " + x.duplicatesRemoved + " duplicates removed, " + (mode === "remove" ? "now " + x.after.duration.toFixed(1) + " s" : x.uniqueFrames + " unique frames spread over " + x.after.duration.toFixed(1) + " s") + "</span><div class='hint'>Ctrl+Z or Remove KF puts the layer back.</div>");
                });
            });
        });
    }
    function dedupeGroup() {
        P.addGroup("time", "ti.dedupe", "Duplicate frame remover",
            "<p class='note'>Finds repeated or held frames (anime, screen recordings, stuttery clips) in the selected footage layer and retimes the layer itself with Time Remap so each unique frame plays once.</p>" +
            "<div class='bar'><span class='lbl'>Accuracy</span><select id='dd-acc' title='Higher accuracy keeps frames that differ only a little'><option value='low'>Low</option><option value='medium' selected>Medium</option><option value='high'>High</option></select>" +
            "<label class='chk' title='Count tiny camera drift or jitter as a new frame'><input type='checkbox' id='dd-small'> Detect small movements</label><label class='chk' title='Compare at half resolution: about four times less work'><input type='checkbox' id='dd-fast'> Fast mode</label></div>" +
            "<div class='bar'><button class='primary' id='dd-remove' title='Each unique frame plays for one comp frame: the layer gets shorter'>Remove duplicates</button><button id='dd-even' title='Unique frames spread evenly over the original length'>Even out</button><button id='dd-undo' title='Restore the selected layer: time remap off, original in and out points'>Remove KF</button></div>" +
            "<div id='dd-out' class='out'></div>", false);
        $("dd-remove").onclick = function () { dedupe("remove"); };
        $("dd-even").onclick = function () { dedupe("even"); };
        $("dd-undo").onclick = function () { P.run("frames.dedupeUndo", {}, { label: "Remove KF" }).then(function (r) { if (r.ok) P.out("dd-out", "<span class='ok'>Restored “" + esc(r.result.layer) + "”.</span>"); }); };
    }

    // ================= smooth slow motion + ramps
    var eng = null, presets = [], pick = "slowHit";
    function hermite(a, b, c, u) { return a * (1 - 4 * u + 3 * u * u) + b * (3 * u * u - 2 * u) + 6 * c * (u - u * u); } // same as AEW.retimeHermiteSpeed
    function curveSvg(p, m, f) {
        var W = 120, H = 46, lo = -1.6, hi = Math.max(3, f), pad = 0.12, pts = [], i, k;
        var sp = p.keys.map(function (x) { return x[1] === "m" ? m : (x[1] === "f" ? f : x[1]); });
        function X(u) { return (pad + u * (1 - 2 * pad)) * W; } function Y(v) { return H - 3 - (v - lo) / (hi - lo) * (H - 6); }
        pts.push([X(-pad), Y(1)], [X(0), Y(1)]);
        for (k = 0; k + 1 < p.keys.length; k++) {
            var u0 = p.keys[k][0], u1 = p.keys[k + 1][0], c = p.avg && p.avg[k] !== undefined ? p.avg[k] : (sp[k] + sp[k + 1]) / 2;
            for (i = 1; i <= 12; i++) pts.push([X(u0 + (u1 - u0) * i / 12), Y(hermite(sp[k], sp[k + 1], c, i / 12))]);
        }
        pts.push([X(1 + pad), Y(sp[sp.length - 1])]);
        return "<svg viewBox='0 0 " + W + " " + H + "' width='100%' height='" + H + "' aria-hidden='true'><line x1='0' x2='" + W + "' y1='" + Y(1).toFixed(1) + "' y2='" + Y(1).toFixed(1) + "' class='rt-base'/><line x1='0' x2='" + W + "' y1='" + Y(0).toFixed(1) + "' y2='" + Y(0).toFixed(1) + "' class='rt-zero'/>" +
            "<polyline class='rt-curve' points='" + pts.map(function (q) { return q[0].toFixed(1) + "," + q[1].toFixed(1); }).join(" ") + "'/><line class='rt-play' x1='" + X(p.anchor).toFixed(1) + "' x2='" + X(p.anchor).toFixed(1) + "' y1='2' y2='" + (H - 2) + "'/></svg>";
    }
    function drawCards() {
        var m = n("rt-min", 25) / 100, f = n("rt-max", 300) / 100;
        $("rt-cards").innerHTML = presets.map(function (p) {
            return "<button class='pc rt-card' data-rt='" + esc(p.id) + "' aria-pressed='" + (p.id === pick) + "' title='" + esc(p.tip) + " (dashed: 100%, line: playhead)'>" + curveSvg(p, m, f) + "<div class='meta'><div class='nm'>" + esc(p.label) + "</div><div class='ds'>" + p.len + " frames</div></div></button>";
        }).join("");
    }
    function loadEngines() {
        if (eng) return Promise.resolve(eng);
        return P.host("retime.engines", {}).then(function (r) {
            if (!r.ok) { $("sm-engine").textContent = "Could not read the installed effects: " + r.error; return null; }
            eng = r.result; presets = eng.presets || [];
            $("sm-engine").innerHTML = eng.twixtor ? "<span class='ok'>" + esc(eng.twixtor.name) + " found</span>: “Best available” sets its Speed %." : "Twixtor is not installed: “Best available” uses After Effects’ Pixel Motion.";
            $("sm-eng").querySelector("option[value='twixtor']").disabled = !eng.twixtor;
            drawCards(); return eng;
        });
    }
    function slowmoGroup() {
        var g = P.addGroup("time", "ti.slowmo", "Smooth slow motion",
            "<div id='sm-engine' class='hint'>Open this group to detect Twixtor.</div>" +
            "<div class='kv'><span class='lbl'>Speed</span><input type='range' id='sm-speed' min='10' max='100' step='5' value='50'><output id='sm-speed-v'>50%</output></div>" +
            "<div class='bar'><select id='sm-eng'><option value='auto'>Best available</option><option value='twixtor'>Twixtor</option><option value='pixelMotion'>Pixel Motion</option><option value='frameMix'>Frame Mix</option></select><button class='primary' id='sm-go'>Apply slow motion</button></div>" +
            "<div class='sub rt-sub' style='--sc:#6aa9ff'><div class='sh'>Speed ramps at the playhead</div><div class='cards small rt-cards' id='rt-cards'></div>" +
            "<div class='bar' style='margin-top:6px'><span class='lbl'>Length</span><input type='number' id='rt-len' value='24' min='4' max='600'><span class='lbl'>frames · Min</span><input type='number' id='rt-min' value='25' min='5' max='100'><span class='lbl'>% · Max</span><input type='number' id='rt-max' value='300' min='100' max='800'><span class='lbl'>%</span></div>" +
            "<div class='bar'><button class='primary' id='rt-go'>Apply ramp</button></div></div>" +
            "<div id='sm-out' class='out'></div>", false);
        g.addEventListener("toggle", function () { if (g.open) loadEngines(); });
        if (g.open) loadEngines();
        $("sm-speed").addEventListener("input", function () { $("sm-speed-v").textContent = $("sm-speed").value + "%"; });
        $("rt-min").addEventListener("input", drawCards); $("rt-max").addEventListener("input", drawCards);
        $("rt-cards").addEventListener("click", function (e) {
            var b = e.target.closest("[data-rt]"); if (!b) return; pick = b.getAttribute("data-rt");
            var p = presets.filter(function (x) { return x.id === pick; })[0]; if (p) $("rt-len").value = p.len;
            drawCards();
        });
        $("sm-go").onclick = function () {
            loadEngines().then(function () {
                P.run("retime.smooth", { speed: n("sm-speed", 50), engine: $("sm-eng").value }, { label: "Smooth slow motion" }).then(function (r) {
                    if (!r.ok) return; var x = r.result;
                    P.out("sm-out", "<span class='ok'>" + x.layers.length + " layer(s) at " + x.speed + "% with " + ({ twixtor: "Twixtor", pixelMotion: "Pixel Motion", frameMix: "Frame Mix" }[x.engine]) + "</span>" + x.layers.map(function (l) { return "<div class='hint'>" + esc(l.layer) + ": now " + (l.outPoint - l.inPoint).toFixed(2) + " s</div>"; }).join("") + (x.skipped.length ? "<div class='warn'>Skipped: " + esc(x.skipped.map(function (s) { return s.layer + " (" + s.why + ")"; }).join(", ")) + "</div>" : "") + "<div class='hint'>" + esc(x.note) + "</div>");
                });
            });
        };
        $("rt-go").onclick = function () {
            loadEngines().then(function () {
                P.run("retime.ramp", { preset: pick, lengthFrames: n("rt-len", 24), minSpeed: n("rt-min", 25), maxSpeed: n("rt-max", 300), at: "playhead" }, { label: "Speed ramp" }).then(function (r) {
                    if (!r.ok) return; var x = r.result;
                    P.out("sm-out", "<span class='ok'>" + esc(x.label) + " on “" + esc(x.layer) + "”</span>: " + x.keys.length + " eased Time Remap keys from " + x.window[0].toFixed(2) + " s to " + x.window[1].toFixed(2) + " s, layer now ends at " + x.outPoint.toFixed(2) + " s." + (x.blend !== "none" ? "<div class='hint'>Frame blending set to " + (x.blend === "frameMix" ? "Frame Mix" : "Pixel Motion") + " for smooth slow parts.</div>" : ""));
                });
            });
        };
    }

    P.initRetime = function () {
        [dedupeGroup, slowmoGroup].forEach(function (f) { try { f(); } catch (e) { console.error(e); if (window.onerror) window.onerror("retime: " + e.message, "retime-ui.js", 0); } });
    };
})(AEWP);

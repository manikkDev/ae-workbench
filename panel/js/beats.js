// Beat review: analyse source audio in a worker, show waveform + grid, correct, audition, then commit.
// All times stay in seconds (sample-derived) until markers.apply snaps them to comp frames, once.
(function (P) {
    var $ = P.$, fs = P.fs, path = P.path;
    var S = null; // session: {map, wav, peaks, base:{beats,downbeats,onsets}, manual:{add:[],del:[]}, ops:[], sel}
    var audio = null, raf = 0, actx = null, lastTick = -1;

    var G = AEWBeatGrid; // pure grid maths lives in beats-grid.js (unit-tested in Node)

    function current() { // comp-time list after ops, offset, subdivision and manual edits
        if (!S) return [];
        var kind = $("beat-kind").value, b = (S.base[kind] || []).slice();
        S.ops.forEach(function (op) { if (op === "half0") b = G.half(b, 0); else if (op === "half1") b = G.half(b, 1); else if (op === "double") b = G.double(b); else if (op === "shift") b = G.shift(b, 0.5); });
        b = G.subdivide(b, Number($("beat-sub").value));
        var off = Number($("beat-offset").value || 0) / 1000;
        b = b.map(function (t) { return t + off; });
        return G.applyManual(b, S.manual, S.fd).filter(function (t) { return t >= S.range[0] - 1e-6 && t <= S.range[1] + 1e-6; });
    }
    P.currentBeats = current;
    function draw() {
        var c = $("beat-wave"), w = c.clientWidth, h = c.clientHeight, g = c.getContext("2d"), i;
        if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
        g.fillStyle = "#1b1b1b"; g.fillRect(0, 0, w, h);
        if (!S) { g.fillStyle = "#666"; g.font = "11px Segoe UI"; g.fillText("No analysis yet", 8, h / 2); return; }
        var t0 = S.range[0], t1 = S.range[1], x = function (t) { return (t - t0) / (t1 - t0) * w; };
        g.fillStyle = "#4a4a4a";
        for (i = 0; i < w; i++) { var pk = S.peaks[Math.floor(i / w * S.peaks.length)] || 0; g.fillRect(i, h / 2 - pk * h / 2, 1, Math.max(1, pk * h)); }
        var b = current();
        b.forEach(function (t, k) { g.fillStyle = (S.sel !== null && Math.abs(S.sel - t) < 1e-6) ? "#ffd166" : (S.manual.add.indexOf(t) >= 0 ? "#5fbf77" : "#2d8ceb"); g.fillRect(Math.round(x(t)), 0, k % 1 === 0 ? 1.5 : 1, h); });
        if (audio && !audio.paused) { g.fillStyle = "#fff"; g.fillRect(x(G.toComp(S.srcStart + audio.currentTime, S.map)), 0, 1, h); }
        var conf = S.raw.confidence, tempo = S.raw.tempo_bpm;
        $("beat-info").innerHTML = S.raw.status !== "ok" ? "<span class='warn'>" + P.esc(S.raw.status === "silence" ? "Silence: no beats proposed." : "Low confidence: no reliable pulse found (" + (S.raw.reason || "") + "). Nothing will be committed unless you add beats by hand.") + "</span>" :
            b.length + " markers · " + (tempo ? tempo.toFixed(1) + " BPM" : "") + " · confidence " + (conf * 100).toFixed(0) + "%" + ($("beat-kind").value === "downbeats" ? " · <span class='warn'>bar positions are estimated; check them by ear</span>" : "") + (S.manual.add.length + S.manual.del.length ? " · " + (S.manual.add.length + S.manual.del.length) + " manual edit(s)" : "") + " · click to add/remove, Shift-click to select";
        $("beat-commit").disabled = !b.length; $("beat-play").disabled = false;
    }
    function wavPeaks(file, n) { // 16-bit mono PCM written by ffmpeg
        var buf = fs.readFileSync(file), off = buf.indexOf("data") + 8, total = Math.floor((buf.length - off) / 2), per = Math.max(1, Math.floor(total / n)), peaks = [], i, k, m, v;
        for (i = 0; i < n; i++) { m = 0; for (k = 0; k < per; k += 16) { v = Math.abs(buf.readInt16LE(off + 2 * Math.min(total - 1, i * per + k))); if (v > m) m = v; } peaks.push(m / 32768); }
        return peaks;
    }
    function analyze() {
        return P.refreshCtx().then(function () {
            var ctx = P.ctx, L = ctx && ctx.layers.length === 1 ? ctx.layers[0] : null;
            if (!L) return fail("Select exactly one layer: the music");
            if (!L.hasAudio) return fail("That layer has no audio");
            if (!L.sourcePath) return fail("This layer is a nested comp or generated source. Analyse the audio file's own layer, or render the mix to a WAV and import it.");
            if (L.timeRemap) return fail("The layer is time-remapped, so source time no longer maps to comp time by a simple offset. Render the audio to a WAV, import it and analyse that layer.");
            if (L.stretch <= 0) return fail("Reversed layers are not supported");
            var map = { startTime: L.startTime, stretch: L.stretch }, comp = ctx.comp;
            var r0 = $("beat-range").value === "workarea" ? comp.workAreaStart : Math.min(L.inPoint, L.outPoint), r1 = $("beat-range").value === "workarea" ? comp.workAreaStart + comp.workAreaDuration : Math.max(L.inPoint, L.outPoint);
            r0 = Math.max(r0, Math.min(L.inPoint, L.outPoint), 0); r1 = Math.min(r1, Math.max(L.inPoint, L.outPoint), comp.duration);
            if (r1 - r0 < 0.5) return fail("The analysis range does not overlap the layer");
            var srcStart = Math.max(0, G.toSrc(r0, map)), srcDur = G.toSrc(r1, map) - srcStart, jd = P.jobDir("beats"), wav = path.join(jd, "audio.wav"), out = path.join(jd, "beats.json");
            P.out("beat-out", "Decoding audio…");
            return P.exec("ffmpeg", ["-v", "error", "-y", "-ss", String(srcStart), "-t", String(srcDur), "-i", L.sourcePath, "-vn", "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", wav], 180000).then(function (d) {
                if (!d.ok || !fs.existsSync(wav)) return fail("Could not decode the audio: " + (d.stderr || d.error).slice(0, 200));
                return P.runJob({ label: "Beat analysis", exe: P.python(".venv-beats"), args: [path.join(P.ROOT, "worker", "beats", "beats.py"), wav, "-o", out] }).then(function (jr) {
                    if (jr && jr.cancelled) { P.out("beat-out", "<span class='warn'>Cancelled. Nothing was changed.</span>"); P.status("Beat analysis cancelled", "warn"); return { ok: false, code: "cancelled", error: "Cancelled" }; }
                    var raw = P.readJson(out, null);
                    if (!raw && jr && jr.crashed) { var cm = "The analysis process stopped unexpectedly. Nothing was changed; press Analyze to run it again."; P.out("beat-out", "<span class='bad'>" + cm + "</span>"); P.status("Beat analysis stopped", "bad"); return { ok: false, code: "error", error: cm }; }
                    if (!raw) return fail("Beat analysis failed" + (jr && jr.error ? ": " + jr.error : ""));
                    var conv = function (t) { return G.toComp(srcStart + t, map); }, prev = S;
                    S = { raw: raw, map: map, srcStart: srcStart, wav: wav, range: [r0, r1], fd: comp.frameDuration, layerIndex: L.index, layerName: L.name, source: L.sourcePath, sel: null, ops: [],
                          peaks: wavPeaks(wav, 1200),
                          base: { beats: raw.status === "ok" ? raw.beats.map(function (b) { return conv(b.t); }) : [], downbeats: raw.status === "ok" ? raw.downbeats.times.map(conv) : [], onsets: (raw.onsets || []).map(function (o) { return conv(o.t); }) },
                          manual: (prev && prev.source === L.sourcePath) ? prev.manual : { add: [], del: [] } }; // corrections survive re-analysis of the same source
                    if (prev && prev.source === L.sourcePath) S.ops = prev.ops;
                    P.out("beat-out", ""); draw();
                    return { ok: true, result: { status: raw.status, tempoBpm: raw.tempo_bpm, confidence: raw.confidence, kind: $("beat-kind").value, count: current().length, times: current(), layerIndex: L.index, rangeStart: r0, rangeEnd: r1, committed: false } };
                });
            });
        });
        function fail(msg) { P.status(msg, "warn"); P.out("beat-out", "<span class='warn'>" + P.esc(msg) + "</span>"); return { ok: false, code: "precondition", error: msg }; }
    }
    P.panelCommands["beats.detect"] = function (a) { if (a.range) $("beat-range").value = a.range; if (a.kind) $("beat-kind").value = a.kind; P.setTab("beats"); return analyze(); };
    function commitArgs() { return { target: $("beat-target").value, layerIndex: S.layerIndex, times: current(), tag: $("beat-kind").value === "beats" ? "beat" : $("beat-kind").value.replace(/s$/, ""), policy: $("beat-policy").value, rangeStart: S.range[0], rangeEnd: S.range[1] }; }
    function stopAudio() { if (audio) { audio.pause(); audio = null; } cancelAnimationFrame(raf); $("beat-play").textContent = "▶ Audition"; draw(); }
    function tick() { // click on every beat while the audio plays
        if (!audio || audio.paused) return stopAudio();
        var t = G.toComp(S.srcStart + audio.currentTime, S.map), b = current(), i;
        for (i = 0; i < b.length; i++) if (b[i] > lastTick && b[i] <= t) { var o = actx.createOscillator(), gn = actx.createGain(); o.frequency.value = 1800; gn.gain.value = 0.25; o.connect(gn); gn.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.03); }
        lastTick = t; draw(); raf = requestAnimationFrame(tick);
    }
    P.initBeats = function () {
        $("beat-analyze").onclick = analyze;
        ["beat-kind", "beat-sub", "beat-offset"].forEach(function (id) { $(id).addEventListener("input", draw); });
        $("beat-tools").addEventListener("click", function (e) {
            var k = e.target.getAttribute && e.target.getAttribute("data-beat"); if (!k || !S) return;
            if (k === "reset") { S.ops = []; S.manual = { add: [], del: [] }; S.sel = null; $("beat-sub").value = "1"; $("beat-offset").value = 0; }
            else if (k === "nudge-" || k === "nudge+") {
                if (S.sel === null) { P.status("Shift-click a beat to select it first", "warn"); return; }
                var nt = S.sel + (k === "nudge+" ? S.fd : -S.fd); S.manual.del.push(S.sel); S.manual.add = S.manual.add.filter(function (t) { return Math.abs(t - S.sel) > 1e-6; }); S.manual.add.push(nt); S.sel = nt;
            } else S.ops.push(k);
            draw();
        });
        $("beat-wave").addEventListener("click", function (e) {
            if (!S) return;
            var r = e.target.getBoundingClientRect(), t = S.range[0] + (e.clientX - r.left) / r.width * (S.range[1] - S.range[0]), b = current(), near = null, tol = (S.range[1] - S.range[0]) / r.width * 5;
            b.forEach(function (x) { if (Math.abs(x - t) <= tol && (near === null || Math.abs(x - t) < Math.abs(near - t))) near = x; });
            if (e.shiftKey) S.sel = near;
            else if (near !== null) { if (S.manual.add.indexOf(near) >= 0) S.manual.add = S.manual.add.filter(function (x) { return x !== near; }); else S.manual.del.push(near); if (S.sel === near) S.sel = null; }
            else { S.manual.del = S.manual.del.filter(function (d) { return Math.abs(d - t) > S.fd; }); S.manual.add.push(Math.round(t / S.fd) * S.fd); }
            draw();
        });
        $("beat-play").onclick = function () {
            if (audio) return stopAudio();
            if (!S) return;
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            audio = new Audio("file:///" + S.wav.replace(/\\/g, "/")); lastTick = S.range[0] - 1; audio.onended = stopAudio;
            audio.play().then(function () { $("beat-play").textContent = "■ Stop"; raf = requestAnimationFrame(tick); }, function (er) { P.status("Could not play audio: " + er.message, "bad"); audio = null; });
        };
        $("beat-commit").onclick = function () {
            if (!S) return; var a = commitArgs();
            P.host("markers.plan", a).then(function (pl) {
                if (!pl.ok) { P.status(pl.error + (pl.hint ? " — " + pl.hint : ""), "warn"); return; }
                var x = pl.result;
                P.out("beat-out", "<div>Commit to <b>" + P.esc(x.target) + "</b>: add " + x.willAdd + ", replace " + x.willReplace + " earlier " + P.esc(x.tag) + " marker(s)" + (x.skippedExisting ? ", leave " + x.skippedExisting + " where your own marker already sits" : "") + (x.mergedIntoExisting ? ", merge " + x.mergedIntoExisting + " into existing" : "") + ". " + x.otherMarkersKept + " other marker(s) untouched.</div><div class='row'><button id='beat-go' class='primary'>Commit</button><button id='beat-no'>Cancel</button></div>");
                $("beat-no").onclick = function () { P.out("beat-out", ""); };
                $("beat-go").onclick = function () { P.run("markers.apply", a).then(function (r) { if (r.ok) P.out("beat-out", "<span class='ok'>" + r.result.willAdd + " markers on " + P.esc(r.result.target) + ".</span> Ctrl+Z removes them in one step."); }); };
            });
        };
        $("beat-stagger").onclick = function () { P.run("layers.staggerToMarkers", {}).then(function (r) { if (r.ok) P.out("beat-out", "<span class='ok'>Staggered " + r.result.moved.length + " layer(s) onto beats.</span>"); }); };
        window.addEventListener("resize", draw); draw();
    };
})(AEWP);

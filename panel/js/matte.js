// Matte tab: pick a subject by clicking a frame, preview on a labelled proxy, compute the final matte from the original
// footage in a separate worker process (SAM 2.1, optional ViTMatte), review suspect spans, correct, attach as a track matte.
(function (P) {
    var $ = P.$, esc = P.esc, fs = P.fs, path = P.path;
    var M = null;      // {layerIndex, layerName, source, fps, frames, first, last, map, jobDir, prompts:{obj:{frame:[[x,y,l]]}}, frame, img, lastFinal, lastPreview}
    var obj = 0, COLORS = ["#5fbf77", "#ffd166", "#6ecbff"];

    function fail(msg) { P.status(msg, "warn"); P.out("matte-out", "<span class='warn'>" + esc(msg) + "</span>"); return { ok: false, code: "precondition", error: msg }; }
    function hash(s) { var h = 5381, i; for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
    function rational(r) { var a = String(r || "0/1").split("/"); return Number(a[0]) / Number(a[1] || 1); }
    function srcFrameAt(tComp) { return Math.round((tComp - M.map.startTime) * 100 / M.map.stretch * M.fps); }
    function compTimeOf(frame) { return M.map.startTime + (frame / M.fps) * M.map.stretch / 100; }
    function objects() {
        var out = [];
        Object.keys(M.prompts).forEach(function (o) {
            var pr = Object.keys(M.prompts[o]).filter(function (f) { return M.prompts[o][f].length; }).map(function (f) { return { frame: Number(f), points: M.prompts[o][f] }; });
            if (pr.length) out.push({ id: Number(o), label: "subject " + (Number(o) + 1), prompts: pr });
        });
        return out;
    }
    function writeJob(extra) {
        var job = Object.assign({ source: { path: M.source }, cache_dir: path.join(M.jobDir, "cache"), range: { first: M.first, last: M.last }, coords: "normalized", objects: objects(),
                                  settings: { alpha: $("matte-alpha").value, output: "combined" } }, extra || {});
        var f = path.join(M.jobDir, "job.json"); P.writeJson(f, job); return f;
    }
    function run(kind, label, extra) {
        var jf = writeJob(extra);
        try { var pf = path.join(M.jobDir, "PAUSE"); if (fs.existsSync(pf)) fs.unlinkSync(pf); } catch (e) {}
        return P.runJob({ label: label, exe: P.python(".venv-matte"), args: [path.join(P.ROOT, "worker", "matte", "matte.py"), kind, "--job", jf], jobDir: M.jobDir });
    }
    function draw() {
        var c = $("matte-canvas"), g = c.getContext("2d");
        if (!M || !M.img) { c.width = 320; c.height = 90; g.fillStyle = "#1b1b1b"; g.fillRect(0, 0, 320, 90); g.fillStyle = "#666"; g.font = "12px Segoe UI"; g.fillText("No frame loaded", 12, 48); return; }
        c.width = M.img.naturalWidth; c.height = M.img.naturalHeight; g.drawImage(M.img, 0, 0);
        Object.keys(M.prompts).forEach(function (o) {
            (M.prompts[o][M.frame] || []).forEach(function (p) {
                var x = p[0] * c.width, y = p[1] * c.height, r = Math.max(5, c.width / 90);
                g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fillStyle = p[2] ? COLORS[o % 3] : "#e0604f"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#000"; g.stroke();
                if (!p[2]) { g.beginPath(); g.moveTo(x - r / 2, y); g.lineTo(x + r / 2, y); g.strokeStyle = "#fff"; g.stroke(); }
            });
        });
        g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(0, 0, 250, 20); g.fillStyle = "#ffe3a3"; g.font = "12px Segoe UI"; g.fillText("PROXY view · source frame " + M.frame + " · subject " + (obj + 1), 6, 14);
        var n = objects().length;
        $("matte-preview").disabled = $("matte-final").disabled = !n;
    }
    function loadFrame(force) {
        return P.refreshCtx().then(function (ctx) {
            var L = ctx && ctx.layers.length === 1 ? ctx.layers[0] : null;
            var isPre = L && L.type === "precomp" && L.hasVideo;
            if (!L || !(isPre || (L.sourcePath && L.hasVideo))) return fail("Select one footage or precomp layer in the open comp");
            if (L.timeRemap) return fail("The layer is time-remapped. Precompose it or run the matte on the untouched source layer.");
            if (L.stretch <= 0) return fail("Reversed layers are not supported");
            if (!isPre) return useSource(L, ctx, { path: L.sourcePath, offset: 0, key: L.sourcePath, expect: L.sourcePath });
            return precompSource(L, force).then(function (s) { return s.ok === false ? s : useSource(L, ctx, s); });
        });
    }
    // Precomp: render the frames the layer shows to PNG (12 per host call, so AE stays usable and Stop works), pack them losslessly
    // into one FFV1 video, then treat that video as the footage. Video frame 0 is precomp frame `offset`.
    var renders = {}, stopRender = false; // this panel session's renders, keyed by project + comp + frame range
    function precompSource(L, force) {
        return P.host("matte.renderPrecomp", { layerIndex: L.index }).then(function (r) {
            if (!r.ok) return fail(r.error);
            var pc = r.result, at = function (t) { return Math.round((t - L.startTime) * 100 / L.stretch * pc.fps); };
            var a = Math.max(0, at(Math.min(L.inPoint, L.outPoint))), b = Math.min(pc.total - 1, at(Math.max(L.inPoint, L.outPoint)) - 1);
            if (b < a) return fail("The layer shows no frames of the precomp");
            var key = "precomp-" + hash((P.projectName || "") + "|" + pc.compId + "|" + pc.name), root = P.dataPath("jobs", "matte-" + key);
            var dir = path.join(root, "frames"), out = path.join(root, "source_" + a + "_" + b + ".mkv"), src = { path: out, offset: a, key: key, expect: "comp:" + pc.compId, frames: b - a + 1 };
            if (!force && renders[out] && fs.existsSync(out)) return src;
            P.ensureDir(dir);
            if (force || !renders[out]) fs.readdirSync(dir).forEach(function (f) { if (/^f_\d+\.png$/.test(f)) fs.unlinkSync(path.join(dir, f)); }); // frames from an earlier session may be stale
            stopRender = false;
            P.out("matte-out", "<span id='matte-rp'>Rendering “" + esc(pc.name) + "” frames " + a + "–" + b + " for the matte…</span> <button id='matte-rstop'>Stop</button>");
            $("matte-rstop").onclick = function () { stopRender = true; };
            var f = a, t0 = Date.now();
            function step() {
                if (stopRender) return Promise.resolve(fail("Stopped. Frames rendered so far are kept; Load frame continues from there."));
                return P.host("matte.renderPrecomp", { layerIndex: L.index, from: f, to: b, dir: dir.replace(/\\/g, "/") }).then(function (q) {
                    if (!q.ok) return fail(q.error);
                    return waitFiles(q.result.files, Date.now()).then(function (okk) {
                    if (!okk) return fail("After Effects did not finish rendering frames " + q.result.from + "–" + q.result.to + " of “" + pc.name + "” within a minute. Lower the precomp's complexity, or render it out and matte the file.");
                    f = q.result.to + 1;
                    var done = f - a, all = b - a + 1, eta = Math.round((Date.now() - t0) / done * (all - done) / 1000);
                    if ($("matte-rp")) $("matte-rp").textContent = "Rendering “" + pc.name + "” for the matte: " + done + " / " + all + " frames" + (done < all ? " · about " + eta + " s left" : "");
                    return f > b ? pack() : step();
                    });
                });
            }
            function waitFiles(list, t0) { // a file is done when it exists and its size stopped changing
                var sizes = list.map(function (p) { try { return fs.statSync(p).size; } catch (e) { return -1; } });
                return new Promise(function (res) { setTimeout(function () {
                    var now = list.map(function (p) { try { return fs.statSync(p).size; } catch (e) { return -1; } });
                    if (now.every(function (n, i) { return n > 0 && n === sizes[i]; })) return res(true);
                    if (Date.now() - t0 > 60000 || stopRender) return res(false);
                    res(waitFiles(list, t0));
                }, 120); });
            }
            function pack() {
                P.out("matte-out", "Packing " + (b - a + 1) + " frames…");
                return P.exec("ffmpeg", ["-y", "-v", "error", "-framerate", String(pc.fps), "-start_number", String(a), "-i", path.join(dir, "f_%06d.png"), "-frames:v", String(b - a + 1), "-c:v", "ffv1", "-pix_fmt", "bgr0", out], 600000).then(function (e) {
                    if (!e.ok || !fs.existsSync(out)) return fail("Could not pack the rendered frames: " + String(e.stderr || "").slice(0, 160));
                    renders[out] = true; return src;
                });
            }
            return step();
        });
    }
    function useSource(L, ctx, s) {
            var same = M && M.source === s.path;
            return P.exec("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate,nb_frames,duration,width,height", "-of", "json", s.path], 30000).then(function (pr) {
                var st; try { st = JSON.parse(pr.stdout).streams[0]; } catch (e) { return fail("Could not read the video file" + (pr.stderr ? ": " + pr.stderr.slice(0, 120) : "") + ". Cloud-only OneDrive files must be downloaded first."); }
                var fps = rational(st.r_frame_rate), jd = P.dataPath("jobs", "matte-" + hash(s.key)); P.ensureDir(jd);
                if (!same) M = { prompts: {}, lastFinal: null, lastPreview: null };
                Object.assign(M, { layerIndex: L.index, layerName: L.name, source: s.path, expect: s.expect, offset: s.offset, fps: fps, map: { startTime: L.startTime + s.offset / fps * L.stretch / 100, stretch: L.stretch }, jobDir: jd, srcW: st.width, srcH: st.height, compFd: ctx.comp.frameDuration });
                var total = s.frames || Number(st.nb_frames) || Math.round(Number(st.duration) * fps); // MKV reports neither count nor duration per stream
                M.first = Math.max(0, srcFrameAt(Math.min(L.inPoint, L.outPoint))); M.last = Math.min(total - 1, srcFrameAt(Math.max(L.inPoint, L.outPoint)) - 1);
                M.frame = Math.max(M.first, Math.min(M.last, srcFrameAt(ctx.comp.time)));
                // scratch estimate before anything heavy starts: 16-bit RGBA PNGs, roughly a quarter of raw size
                M.estBytes = Math.round((M.last - M.first + 1) * st.width * st.height * 8 * 0.25);
                P.out("matte-out", "Extracting frame…");
                return run("frame", "Matte: load frame", { frame: M.frame, objects: undefined }).then(function (r) {
                    if (!r.ok) return fail(r.error);
                    var img = new Image(); img.onload = function () { M.img = img; draw(); };
                    img.src = "file:///" + r.result.proxy.file.replace(/\\/g, "/") + "?t=" + Date.now();
                    P.out("matte-out", "<span class='hint'>" + esc(M.layerName) + " · " + st.width + "×" + st.height + " · source frames " + M.first + "–" + M.last + " (" + (M.last - M.first + 1) + ") · final matte needs about " + P.fmtBytes(M.estBytes) + " of scratch. Click the subject; Alt-click marks background. Corrections: move the playhead, load that frame, click again.</span>" + (r.result.vfr_suspect ? "<div class='warn'>This clip looks variable-frame-rate; AE may place frames slightly differently. Check the attached matte against the picture.</div>" : ""));
                    return { ok: true };
                });
            });
    }
    function review(res) {
        var rows = (res.suspects || []).map(function (s) {
            var why = { low_confidence: "low confidence", area_jump: "sudden size change", join: "chunk join mismatch", empty: "subject not found (occluded or left frame)", cut: "shot cut" }[s.reason] || s.reason;
            return "<div class='item warn'><div class='t'><b>Frames " + s.start + (s.end !== s.start ? "–" + s.end : "") + "</b><span class='m'>" + esc(why) + "</span></div><div class='a'><button data-mf='" + s.start + "'>Go there and correct</button></div></div>";
        });
        $("matte-review").innerHTML = (res.quality === "preview" ? "<div class='item'><div class='t'><b><span class='tag preview'>PROXY PREVIEW</span> not the final matte</b></div><video id='matte-video' controls loop muted style='width:100%;margin-top:4px'></video></div>" : "") + (rows.length ? rows.join("") : "<div class='item'><div class='m'>No suspect spans flagged. Still scrub the result once: confidence is the model's own estimate.</div></div>");
        if (res.quality === "preview" && res.outputs && res.outputs.preview_mp4) { var v = $("matte-video"); v.src = "file:///" + res.outputs.preview_mp4.firstFile.replace(/\\/g, "/") + "?t=" + Date.now(); v.play().catch(function () {}); }
    }
    function describe(res) {
        var t = res.timings || {}, perFrame = t.total_s && res.frames ? (t.total_s / res.frames) : null;
        return res.frames + " frames" + (perFrame ? " · " + perFrame.toFixed(2) + " s/frame" : "") + " · " + (res.quality === "preview" ? "proxy " + res.width + "×" + res.height : "final " + res.width + "×" + res.height + ", " + (res.alpha_stage || res.alpha)) + (res.chunks ? " · chunks " + res.chunks.computed + " computed, " + res.chunks.reused + " reused" : "");
    }
    function finish(kind, r) {
        if (r.cancelled) { P.out("matte-out", "<span class='warn'>Cancelled. Finished chunks are kept, so running it again resumes.</span>"); return r; }
        if (!r.ok) { P.out("matte-out", "<span class='bad'>" + esc(r.error) + "</span>" + (r.crashed ? "<div class='hint'>The worker stopped. Nothing was imported; finished chunks are kept. Run it again to resume.</div>" : "")); P.status("Matte " + kind + " failed", "bad"); return r; }
        var res = r.result;
        if (res.status === "pending") { P.out("matte-out", "<span class='warn'>Waiting, not started: " + esc(res.reason) + "</span><div class='hint'>Quality is never lowered to make it fit. Free some " + esc(res.limit || "memory") + " (close a heavy app or stop a preview) and press the button again.</div>"); P.status("Matte is waiting for " + (res.limit || "memory"), "warn"); return r; }
        if (kind === "preview") M.lastPreview = res; else M.lastFinal = res;
        $("matte-attach").disabled = !M.lastFinal;
        review(res);
        P.out("matte-out", "<span class='ok'>" + (kind === "preview" ? "Preview ready" : "Final matte ready") + "</span> · " + esc(describe(res)) + (kind === "final" ? " · press <b>Attach to layer</b>" : ""));
        P.status(kind === "preview" ? "Matte preview ready (proxy)" : "Final matte ready: attach it", "ok");
        return r;
    }
    function spaceOk() {
        var vol = (P.volumes || []).filter(function (v) { return P.DATA.toUpperCase().indexOf(v.name.slice(0, 2).toUpperCase()) === 0; })[0];
        if (vol && vol.free < M.estBytes + 5e9) { fail("Not enough free space on " + vol.name + " for the matte scratch: needs about " + P.fmtBytes(M.estBytes) + " plus a 5 GB reserve, " + P.fmtBytes(vol.free) + " free."); return false; }
        return true;
    }
    P.panelCommands["matte.start"] = function () { P.setTab("matte"); return loadFrame(); };
    P.initMatte = function () {
        draw();
        $("matte-frame").onclick = function (e) { loadFrame(!!(e && e.shiftKey)); }; // Shift: render a precomp again after editing it
        $("matte-clear").onclick = function () { if (!M) return; Object.keys(M.prompts).forEach(function (o) { delete M.prompts[o][M.frame]; }); draw(); };
        $("matte-canvas").addEventListener("click", function (e) {
            if (!M || !M.img) return;
            var r = e.target.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
            if (e.shiftKey) { obj = (obj + 1) % 3; draw(); P.status("Now marking subject " + (obj + 1) + " (Shift-click cycles subjects)"); return; }
            var o = M.prompts[obj] || (M.prompts[obj] = {}), pts = o[M.frame] || (o[M.frame] = []);
            pts.push([Number(x.toFixed(4)), Number(y.toFixed(4)), e.altKey ? 0 : 1]);
            draw();
            // the model segments best from a few well-placed clicks; dozens of points on one frame pull it apart
            if (pts.length > 8) P.status(pts.length + " points on this frame: 3–6 usually work best. Right-click a point to remove it.", "warn");
        });
        $("matte-canvas").addEventListener("contextmenu", function (e) { // right-click removes the nearest point on this frame
            e.preventDefault(); if (!M || !M.img) return;
            var r = e.target.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, best = null;
            Object.keys(M.prompts).forEach(function (k) { var pts = M.prompts[k][M.frame] || []; pts.forEach(function (p, i) { var d = Math.pow(p[0] - x, 2) + Math.pow(p[1] - y, 2); if (d < 0.0016 && (!best || d < best.d)) best = { pts: pts, i: i, d: d }; }); });
            if (best) { best.pts.splice(best.i, 1); draw(); }
        });
        $("matte-preview").onclick = function () { if (!M) return; P.out("matte-out", "Propagating on a proxy…"); run("preview", "Matte preview (proxy)").then(function (r) { finish("preview", r); }); };
        $("matte-final").onclick = function () {
            if (!M || !spaceOk()) return;
            P.out("matte-out", "Computing the final matte from the original footage. You can keep editing; Pause and Cancel are at the bottom.");
            run("final", "Final matte · " + M.layerName).then(function (r) { finish("final", r); });
        };
        $("matte-attach").onclick = function () {
            if (!M || !M.lastFinal) return; var res = M.lastFinal;
            P.run("matte.attach", { layerIndex: M.layerIndex, expectSource: M.expect || M.source, firstFile: res.firstFile.replace(/\\/g, "/"), fps: rational(res.fps), sourceStart: (res.first_frame + (M.offset || 0)) / rational(res.fps), label: res.alpha }).then(function (r) {
                if (r.ok) P.out("matte-out", "<span class='ok'>Attached “" + esc(r.result.matteLayer) + "” as an alpha track matte on " + esc(r.result.attachedTo) + ".</span> " + r.result.frames + " frames at " + r.result.fps.toFixed(3) + " fps, straight alpha. The footage layer itself is unchanged; delete the matte layer to remove it. Ctrl+Z undoes the attach.");
                else if (r.code === "stale" || /no longer|not found/i.test(r.error || "")) P.out("matte-out", "<span class='warn'>The layer this matte was made for has moved or changed. Select it and press Attach again.</span>");
            });
        };
        $("matte-review").addEventListener("click", function (e) {
            var f = e.target.getAttribute && e.target.getAttribute("data-mf"); if (f === null || !M) return;
            P.host("comp.setTime", { time: compTimeOf(Number(f)) }).then(function () { return loadFrame(); });
        });
        $("matte-roto").onclick = function () { P.run("roto.guided", {}).then(function (r) { if (r.ok) P.out("matte-out", "<div class='warn'>Assisted: you paint, After Effects propagates. Scripts cannot drive Roto Brush strokes in AE 2020.</div><ol>" + r.result.steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ol>"); }); };
    };
})(AEWP);

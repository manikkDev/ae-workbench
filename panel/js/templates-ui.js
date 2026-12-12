// "My outros" (Comps section): the editor saves their own outro comps into a library and adds them to the end of any edit.
// Package = a shelf package (shelf.capture, mode comps: nested comps included, media too when "Include media") in
// Documents\AEWorkbench\outros\<id>\, plus outro.json (name, tags, favourite, size, fps, length, date) and a real
// preview rendered from the comp (previews.renderComp), packed by ffmpeg into preview.webp + poster.jpg (frames kept as
// a flipbook when ffmpeg is not available). Adding = shelf.paste (an import: AE cannot undo it, "Remove this paste"
// reverses it) + outro.place (one undo step).
(function (P) {
    var $ = P.$, esc = P.esc, fs = P.fs, path = P.path, ROOT = P.dataPath("outros");
    var list = [], tag = "all", sel = null, io = null, timers = {}, ffmpeg = null;

    function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "outro"; }
    function url(f) { return "file:///" + encodeURI(f.replace(/\\/g, "/")); }
    function rmrf(p) { if (!fs.existsSync(p)) return; if (fs.statSync(p).isDirectory()) { fs.readdirSync(p).forEach(function (f) { rmrf(path.join(p, f)); }); fs.rmdirSync(p); } else fs.unlinkSync(p); }
    function meta(o) { return o.m; }
    function load() {
        list = [];
        try { if (!fs.existsSync(ROOT)) fs.mkdirSync(ROOT, { recursive: true }); } catch (e) {}
        try { fs.readdirSync(ROOT).forEach(function (id) {
            var d = path.join(ROOT, id), m = P.readJson(path.join(d, "outro.json"), null);
            if (m && fs.existsSync(path.join(d, "manifest.json"))) list.push({ id: id, dir: d, m: m });
        }); } catch (e) {}
        list.sort(function (a, b) { return (b.m.fav ? 1 : 0) - (a.m.fav ? 1 : 0) || (a.id < b.id ? 1 : -1); });
    }
    function saveMeta(o) { P.writeJson(path.join(o.dir, "outro.json"), o.m); }
    function frameUrls(o) { var p = o.m.preview, a = [], i; for (i = 0; p && p.dir && i < p.frames; i++) a.push(url(path.join(o.dir, p.dir, "f_" + ("00" + i).slice(-3) + ".png"))); return a; }
    function posterUrl(o) { var p = o.m.preview; if (!p) return ""; return p.poster ? url(path.join(o.dir, p.poster)) : (frameUrls(o)[0] || ""); }
    function play(img, o, key) { // animated WebP, or the PNG flipbook when ffmpeg was not available at save time
        stop(key); var p = o.m.preview; if (!p) return;
        if (p.webp) { img.src = url(path.join(o.dir, p.webp)); return; }
        var fr = frameUrls(o), k = 0; if (!fr.length) return;
        timers[key] = setInterval(function () { if (!document.body.contains(img)) { stop(key); return; } k = (k + 1) % fr.length; img.src = fr[k]; }, 1000 / (p.fps || 12));
    }
    function stop(key) { if (timers[key]) { clearInterval(timers[key]); delete timers[key]; } }
    function info(m) { return m.duration.toFixed(1) + " s · " + m.width + "×" + m.height + " · " + Math.round(m.fps * 100) / 100 + " fps"; }

    // ---------- grid
    function draw() {
        var tags = {}, q = ($("ot-filter").value || "").toLowerCase().trim();
        list.forEach(function (o) { (o.m.tags || []).forEach(function (t) { tags[t] = (tags[t] || 0) + 1; }); });
        var defs = [["all", "All", list.length], ["fav", "★ Favourites", list.filter(function (o) { return o.m.fav; }).length]].concat(Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a]; }).slice(0, 8).map(function (t) { return ["t:" + t, t, tags[t]]; }));
        $("ot-chips").innerHTML = list.length ? defs.filter(function (d) { return d[2] > 0 || d[0] === "all"; }).map(function (d) { return "<button class='chip' data-k=\"" + esc(d[0]) + "\" aria-pressed='" + (d[0] === tag) + "'>" + esc(d[1]) + " <b>" + d[2] + "</b></button>"; }).join("") : "";
        var shown = list.filter(function (o) {
            if (tag === "fav" && !o.m.fav) return false;
            if (tag.indexOf("t:") === 0 && (o.m.tags || []).indexOf(tag.slice(2)) < 0) return false;
            return !q || (o.m.name + " " + (o.m.tags || []).join(" ")).toLowerCase().indexOf(q) >= 0;
        });
        $("ot-grid").innerHTML = !list.length ? "<div class='empty'>No outros saved yet. Select your outro comp in the Project panel (or open it) and click “Save selected comp as outro”: it goes into your library with a preview, ready to add to the end of any edit, in any project.</div>" :
            (shown.length ? shown.map(function (o) {
                var tall = o.m.height > o.m.width;
                return "<button class='pc' data-id=\"" + esc(o.id) + "\" title=\"" + esc(o.m.name + "  ·  " + info(o.m) + "  ·  click for options") + "\"><div class='stage'>" +
                    (o.m.preview ? "<img class='pv" + (tall ? " tall" : "") + "' alt='' data-poster=\"" + esc(posterUrl(o)) + "\">" : "<span class='approx'>no preview</span>") +
                    "</div><div class='meta'><div class='nm'>" + esc(o.m.name) + "</div><div class='ds'>" + esc(info(o.m) + ((o.m.tags || []).length ? " · " + o.m.tags.join(", ") : "")) + "</div></div><span class='fav" + (o.m.fav ? " on" : "") + "' data-fav='1' title='Favourite'>★</span></button>";
            }).join("") : "<div class='empty'>No outro matches. Clear the filter.</div>");
        if (io) io.disconnect();
        var imgs = $("ot-grid").querySelectorAll("img[data-poster]");
        if (window.IntersectionObserver) { io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.src = e.target.getAttribute("data-poster"); io.unobserve(e.target); } }); }, { rootMargin: "160px" }); [].forEach.call(imgs, function (im) { io.observe(im); }); }
        else [].forEach.call(imgs, function (im) { im.src = im.getAttribute("data-poster"); });
    }
    function byId(id) { return list.filter(function (o) { return o.id === id; })[0]; }

    // ---------- hero
    function receiptKey(project, compId) { return (project || "untitled") + "|" + compId; }
    function receipts() { return P.settings.outroPastes || (P.settings.outroPastes = {}); }
    function select(o) {
        sel = o; var h = $("ot-hero"), m = o.m, tall = m.height > m.width; h.hidden = false; stop("hero");
        h.innerHTML = "<div class='stage big'>" + (m.preview ? "<img class='pv" + (tall ? " tall" : "") + "' alt=''>" : "<span class='approx'>no preview</span>") + "</div><div class='hb'>" +
            "<div class='bar'><input id='ot-h-name' type='text' value=\"" + esc(m.name) + "\" title='Name'><button id='ot-h-fav' aria-pressed='" + !!m.fav + "' title='Favourite'>★</button></div>" +
            "<div class='hd'>" + esc(info(m) + " · saved " + new Date(m.created).toLocaleDateString() + (m.portable ? " · media included" : " · media linked") + (m.fonts && m.fonts.length ? " · fonts: " + m.fonts.join(", ") : "")) + "</div>" +
            "<div class='bar'><input id='ot-h-tags' type='text' value=\"" + esc((m.tags || []).join(", ")) + "\" placeholder='Tags, comma separated'><button id='ot-h-save'>Save details</button></div>" +
            "<div class='bar'><select id='ot-at'><option value='end'>After the last visible layer</option><option value='playhead'>At the playhead</option></select>" +
            "<label class='chk' title='Only when ticked is the comp made longer to fit the whole outro'><input type='checkbox' id='ot-extend'> Extend comp to fit</label>" +
            "<label class='chk' title='Swap the outro you added to this comp before (tracked by its paste)'><input type='checkbox' id='ot-replace'> Replace the earlier outro</label></div>" +
            "<div class='bar ha'><button class='primary' id='ot-add' title='Imports this outro into the project and puts it on top of the open comp'>Add to end of this comp</button><button id='ot-unpaste' hidden>Remove this paste</button><span class='grow'></span><button id='ot-del' class='danger'>Delete</button></div></div>";
        if (m.preview) play(h.querySelector("img.pv"), o, "hero");
        var at = P.settings.outroAt || "end"; $("ot-at").value = at; $("ot-at").onchange = function () { P.settings.outroAt = $("ot-at").value; P.save(); };
        $("ot-h-save").onclick = function () { m.name = $("ot-h-name").value.trim() || m.name; m.tags = $("ot-h-tags").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean); saveMeta(o); draw(); P.status("Saved", "ok"); };
        $("ot-h-fav").onclick = function () { m.fav = !m.fav; saveMeta(o); $("ot-h-fav").setAttribute("aria-pressed", String(m.fav)); load(); draw(); };
        $("ot-add").onclick = function () { add(o, false); };
        var del = $("ot-del"), armed = 0;
        del.onclick = function () {
            if (Date.now() - armed > 3000) { armed = Date.now(); del.textContent = "Click again to delete"; setTimeout(function () { if (del.isConnected) del.textContent = "Delete"; }, 3000); return; }
            try { rmrf(o.dir); } catch (e) { P.status("Could not delete: " + e.message, "bad"); return; }
            stop("hero"); h.hidden = true; sel = null; load(); draw(); P.status("Deleted “" + m.name + "” from your outros (projects that use it keep their copy)", "ok");
        };
        refreshReceipt();
    }
    function refreshReceipt() { // "Remove this paste" / "Replace" only for an outro added to the open comp
        if (!sel || !$("ot-unpaste")) return;
        P.host("ping").then(function (pg) {
            var c = P.ctx && P.ctx.comp, rc = c && pg.ok ? receipts()[receiptKey(pg.result.project, c.id)] : null, b = $("ot-unpaste");
            if (!b) return;
            b.hidden = !rc; $("ot-replace").disabled = !rc; if (!rc) $("ot-replace").checked = false;
            b.onclick = function () { removePaste(pg.result.project, c.id, rc); };
        });
    }
    function removePaste(project, compId, rc) {
        P.host("shelf.removePaste", rc).then(function (r) {
            if (!r.ok) { P.status(r.error, r.code === "precondition" ? "warn" : "bad"); return; }
            delete receipts()[receiptKey(project, compId)]; P.save(); refreshReceipt(); P.refreshCtx();
            P.status("Removed the outro paste: " + r.result.removedItems + " item(s)" + (r.result.removedLayers ? " and its layer" : "") + (r.result.leftInPlace.length ? " · layer left in place (moved since)" : "") + (r.result.keptBecauseInUse.length ? " · some comps kept: still in use" : ""), "ok");
        });
    }

    // ---------- add to the open comp
    function add(o, force) {
        var pkg = o.dir.replace(/\\/g, "/"), project = null, comp = null, old = null, replace = $("ot-replace").checked;
        P.refreshCtx().then(function (ctx) {
            if (!ctx || !ctx.comp) throw { ok: false, code: "precondition", error: "Open the comp that should end with the outro" };
            comp = ctx.comp; return P.host("ping");
        }).then(function (pg) {
            project = pg.ok ? pg.result.project : null; old = receipts()[receiptKey(project, comp.id)] || null;
            return P.host("shelf.check", { pkg: pkg });
        }).then(function (c) {
            if (!c.ok) throw c;
            var x = c.result;
            if ((x.missingEffects.length || x.missingMedia.length) && !force) {
                P.out("ot-out", "<div class='warn'>Before adding “" + esc(o.m.name) + "”</div>" + (x.missingEffects.length ? "<div class='bad'>Effects not installed here: " + esc(x.missingEffects.join(", ")) + "</div>" : "") + (x.missingMedia.length ? "<div class='bad'>Media not found (offline until relinked): " + esc(x.missingMedia.map(function (m) { return m.name; }).join(", ")) + "</div>" : "") + "<div class='bar'><button id='ot-force' class='primary'>Add anyway</button><button id='ot-nvm'>Cancel</button></div>");
                $("ot-force").onclick = function () { P.out("ot-out", ""); add(o, true); }; $("ot-nvm").onclick = function () { P.out("ot-out", ""); };
                throw { ok: false, code: "precondition", error: "Adding the outro needs a decision", quiet: true };
            }
            P.status("Adding “" + o.m.name + "”…");
            return P.host("shelf.paste", { pkg: pkg, asNewComp: false });
        }).then(function (r) {
            if (!r.ok) throw r;
            var y = r.result, rc = { folderId: y.folderId, folder: y.folder, itemIds: y.itemIds, targetCompId: null, pastedLayerInfo: [], rootId: y.rootIds[0], rootName: null, outro: o.id };
            return P.host("outro.place", { rootId: y.rootIds[0], targetCompId: comp.id, at: $("ot-at").value, extend: $("ot-extend").checked,
                replaceSourceIds: replace && old ? [old.rootId] : [], replaceNames: replace && old ? [old.rootName] : [], requireReplace: replace && !!old }).then(function (pl) {
                if (!pl.ok) { // the import stays (AE cannot undo it): keep its receipt so "Remove this paste" can take it out
                    receipts()[receiptKey(project, comp.id)] = rc; P.save(); refreshReceipt();
                    throw { ok: false, code: pl.code, error: pl.error + " — the outro comp was imported; “Remove this paste” takes it out again" };
                }
                var p = pl.result; rc.targetCompId = p.targetCompId; rc.pastedLayerInfo = [{ name: p.layer, inPoint: p.inPoint, sourceless: false }]; rc.rootName = p.layer;
                receipts()[receiptKey(project, comp.id)] = rc; P.save();
                var msg = "Added “" + o.m.name + "” at " + p.startTime.toFixed(2) + " s · Ctrl+Z undoes the placement; “Remove this paste” also removes the imported comps" +
                    (p.extendedTo ? " · comp extended to " + p.extendedTo.toFixed(2) + " s" : "") + (p.cutOffSeconds ? " · " + p.cutOffSeconds + " s run past the end of the comp (tick “Extend comp to fit” to keep them)" : "");
                P.status(msg, p.cutOffSeconds ? "warn" : "ok"); P.out("ot-out", "<span class='ok'>" + esc(msg) + "</span>" + (y.renamed.length ? "<div class='hint'>Renamed to avoid clashes: " + esc(y.renamed.map(function (n) { return n.from + " → " + n.to; }).join(", ")) + "</div>" : ""));
                if (p.replaced && old) return P.host("shelf.removePaste", { folderId: old.folderId, itemIds: old.itemIds, targetCompId: null, pastedLayerInfo: [] }); // the swapped-out outro's comps, now unused
            });
        }).then(function () { refreshReceipt(); P.refreshCtx(); }, function (e) {
            if (e && e.error && !e.quiet) P.status(e.error + (e.hint ? " — " + e.hint : ""), e.code === "precondition" ? "warn" : "bad");
            else if (e && !e.error) P.status(String(e.message || e), "bad");
        });
    }

    // ---------- save the selected comp
    function hasFfmpeg(cb) {
        if (ffmpeg !== null) return cb(ffmpeg);
        P.cp.execFile("ffmpeg", ["-hide_banner", "-encoders"], { windowsHide: true, timeout: 8000 }, function (err, out) { ffmpeg = !err && /libwebp_anim/.test(out || ""); cb(ffmpeg); });
    }
    function pack(dir, r, cb) { // frames -> preview.webp + poster.jpg; long outros play as a 12 fps time-lapse
        var fps = Math.max(12, Math.min(15, r.fps || 12)), src = path.join(dir, "frames", "f_%03d.png"), posterAt = Math.floor(r.frames * 0.6);
        hasFfmpeg(function (ok) {
            if (!ok) return cb({ dir: "frames", frames: r.frames, fps: fps, poster: null });
            var o = { windowsHide: true, timeout: 120000 };
            P.cp.execFile("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-framerate", String(fps), "-i", src, "-vf", "scale=384:-2", "-c:v", "libwebp_anim", "-lossless", "0", "-quality", "50", "-compression_level", "6", "-loop", "0", path.join(dir, "preview.webp")], o, function (e1) {
                if (e1) return cb({ dir: "frames", frames: r.frames, fps: fps, poster: null });
                P.cp.execFile("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-start_number", String(posterAt), "-i", src, "-frames:v", "1", "-vf", "scale=384:-2", "-q:v", "4", path.join(dir, "poster.jpg")], o, function (e2) {
                    try { rmrf(path.join(dir, "frames")); } catch (e) {}
                    cb({ webp: "preview.webp", poster: e2 ? null : "poster.jpg", frames: r.frames, fps: fps });
                });
            });
        });
    }
    function save() {
        var btn = $("ot-save-btn"), c = null, dir = null, cap = null;
        btn.disabled = true;
        P.host("outro.resolve", {}).then(function (r) {
            if (!r.ok) throw r;
            c = r.result; var name = $("ot-name").value.trim() || c.name, id = Date.now().toString(36) + "-" + slug(name);
            dir = path.join(ROOT, id);
            try { fs.mkdirSync(ROOT, { recursive: true }); } catch (e) {}
            P.status("Saving “" + name + "” to your outros… (After Effects is busy while the preview renders)");
            return P.host("shelf.capture", { mode: "comps", compIds: [c.id], dest: dir.replace(/\\/g, "/"), portable: $("ot-portable").checked, saveFirst: $("ot-savefirst").checked, name: name });
        }).then(function (r) {
            if (!r.ok) throw r;
            cap = r.result;
            return P.host("previews.renderComp", { compId: c.id, outDir: path.join(dir, "frames").replace(/\\/g, "/"), frames: 48, width: 384 });
        }).then(function (pr) {
            return new Promise(function (done) {
                var m = { name: cap.name, tags: $("ot-tags").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean), fav: false, created: new Date().toISOString(),
                          duration: c.duration, width: c.width, height: c.height, fps: c.fps, source: c.name, portable: cap.portable, fonts: cap.fonts, bytes: cap.bytes, preview: null };
                if (!pr.ok) { P.writeJson(path.join(dir, "outro.json"), m); done("saved without a preview (" + pr.error + ")"); return; }
                pack(dir, pr.result, function (pv) { m.preview = pv; P.writeJson(path.join(dir, "outro.json"), m); done(pv.webp ? "" : "preview kept as frames (ffmpeg not found)"); });
            });
        }).then(function (note) {
            btn.disabled = false; $("ot-name").value = ""; load(); draw();
            P.status("Saved “" + cap.name + "” to your outros" + (note ? " · " + note : "") + (cap.snapshot ? " · " + cap.snapshot : ""), note ? "warn" : "ok");
        }, function (e) {
            btn.disabled = false;
            if (dir && cap === null) { try { rmrf(dir + ".partial"); } catch (e2) {} }
            P.status((e && e.error ? e.error + (e.hint ? " — " + e.hint : "") : String(e && e.message || e)), e && e.code === "precondition" ? "warn" : "bad");
        });
    }

    P.initTemplates = function () {
        P.addGroup("comps", "cp.outros", "My outros",
            "<div class='bar'><input id='ot-name' type='text' placeholder='Name (default: the comp name)'><input id='ot-tags' type='text' placeholder='Tags, comma separated'></div>" +
            "<div class='bar'><label class='chk' title='Copy the footage and images the outro uses into the library, so it works on any PC'><input type='checkbox' id='ot-portable'> Include media</label>" +
            "<label class='chk' title='The library copies the last saved version of your project; this saves it first so recent edits are included'><input type='checkbox' id='ot-savefirst' checked> Save project first</label>" +
            "<span class='grow'></span><button class='primary' id='ot-save-btn' title='Saves the comp selected in the Project panel (or the open comp) with its nested comps, and renders a preview'>Save selected comp as outro</button></div>" +
            "<div class='bar'><input id='ot-filter' type='text' placeholder='Filter outros'></div><div class='chips' id='ot-chips'></div>" +
            "<div id='ot-hero' class='hero ot-hero' hidden></div><div class='cards' id='ot-grid'></div><div id='ot-out' class='out'></div>", true);
        $("ot-save-btn").onclick = save;
        $("ot-filter").addEventListener("input", draw);
        $("ot-chips").onclick = function (e) { var b = e.target.closest("[data-k]"); if (b) { tag = b.getAttribute("data-k"); draw(); } };
        var g = $("ot-grid"), cur = null, t = null;
        g.addEventListener("mouseover", function (e) { var c = e.target.closest(".pc"); if (!c || c === cur) return; leave(); cur = c; var im = c.querySelector("img.pv"), o = byId(c.getAttribute("data-id")); if (im && o) play(im, o, "tile"); });
        function leave() { if (!cur) return; stop("tile"); var im = cur.querySelector("img.pv"); if (im) im.src = im.getAttribute("data-poster"); cur = null; }
        g.addEventListener("mouseleave", leave);
        g.addEventListener("click", function (e) {
            var c = e.target.closest(".pc"); if (!c) return; var o = byId(c.getAttribute("data-id")); if (!o) return;
            if (e.target.closest("[data-fav]")) { o.m.fav = !o.m.fav; saveMeta(o); load(); draw(); return; }
            clearTimeout(t); t = setTimeout(function () { select(o); }, 120);
        });
        var lastComp = null; // the 2 s context poll: ask the host again only when the open comp changes
        P.onCtx(function (ctx) { var id = ctx && ctx.comp ? ctx.comp.id : null; if (id !== lastComp) { lastComp = id; if (sel && !$("ot-hero").hidden) refreshReceipt(); } });
        load(); draw();
    };
})(AEWP);

// Shell: rail, sections, groups, tool tiles, pinned strip, search palette, result notes, startup.
(function (P) {
    var $ = P.$, esc = P.esc, ic = AEWIcons.icon, S = AEWSections, current = null, tileIndex = {};
    // which tile commands work without a selection / without a comp (everything else needs both)
    var NO_COMP = /^(comp\.new|project\.|audit\.)/, NO_SEL = /^(layer\.(null|adjustment|solid|background|text|camera|light|shape|select)|fx\.toggle|comp\.|project\.|audit\.|layers\.staggerToMarkers$)/;

    function rgba(hex, a) { var c = S.rgb(hex); return "rgba(" + Math.round(c[0] * 255) + "," + Math.round(c[1] * 255) + "," + Math.round(c[2] * 255) + "," + a + ")"; }
    function sec(id) { for (var i = 0; i < S.sections.length; i++) if (S.sections[i].id === id) return S.sections[i]; return null; }
    function why(t) {
        var ctx = P.ctx;
        if (!NO_COMP.test(t.cmd) && !(ctx && ctx.comp)) return "Open a comp in the timeline";
        if (!NO_SEL.test(t.cmd) && !(ctx && ctx.layers && ctx.layers.length)) return "Select at least one layer";
        return "";
    }
    function tileKey(t) { return t.cmd + "#" + t.label; }
    function tileHtml(t, extra) {
        return "<button class='tile" + (extra || "") + "' data-tile='" + esc(tileKey(t)) + "' title='" + esc((t.tip || t.label) + "  ·  Shift-click pins it") + "'>" + ic(t.icon, 18) + "<span class='tl'>" + esc(t.label) + "</span></button>";
    }

    // ---------- result notes under a section
    P.note = function (html, sectionId) { var el = $("out-" + (sectionId || current)) || $("actions-out"); if (el) el.innerHTML = html || ""; };
    P.describeResult = function (label, r) {
        if (!r || !r.ok || !r.result || typeof r.result !== "object") return "";
        var x = r.result, h = "";
        function items(a) { return P.list(a.map(function (s) { return typeof s === "string" ? s : ((s.layer || s.name || s.comp || s.property || "") + (s.why ? ": " + s.why : (s.to ? " → " + s.to : ""))); })); }
        if (x.skipped && x.skipped.length) h += "<div class='warn'>Skipped</div>" + items(x.skipped);
        if (x.warnings && x.warnings.length) h += "<div class='warn'>Check</div>" + items(x.warnings);
        if (x.unresolved && x.unresolved.length) h += "<div class='warn'>Could not trace</div>" + items(x.unresolved);
        if (x.note) h += "<div class='hint'>" + esc(x.note) + "</div>";
        return h ? "<div><b>" + esc(label) + "</b></div>" + h : "";
    };
    function runTile(t, el) {
        var args = typeof t.args === "function" ? t.args() : (t.args || {});
        return P.run(t.cmd, args, { label: t.label }).then(function (r) {
            if (r.ok && el) { el.classList.remove("done"); void el.offsetWidth; el.classList.add("done"); }
            var custom = P.tileResult && P.tileResult[t.cmd] ? P.tileResult[t.cmd](r, t) : null;
            P.note(custom !== null && custom !== undefined ? custom : P.describeResult(t.label, r));
            return r;
        });
    }
    P.runTile = runTile;

    // ---------- sections and rail
    P.setTab = function (id) {
        if (id === "actions") id = "layers"; if (id === "presets") id = "fx"; if (id === "beats") id = "time"; if (id === "shelf") id = "project";
        var s = sec(id) || S.sections[0]; current = s.id;
        var app = $("app").style;
        app.setProperty("--hue", s.hue); app.setProperty("--hue-soft", rgba(s.hue, 0.16)); app.setProperty("--hue-ring", rgba(s.hue, 0.55));
        [].forEach.call(document.querySelectorAll("[data-view]"), function (v) { v.hidden = v.getAttribute("data-view") !== s.id; });
        [].forEach.call($("rail").querySelectorAll(".rb"), function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === s.id)); });
        $("sec-ic").innerHTML = ic(s.icon, 20); $("sec-name").textContent = s.name; $("sec-sub").textContent = s.sub;
        $("views").scrollTop = 0;
        P.settings.tab = s.id; P.save();
        if (s.id === "project" && P.renderShelf) P.renderShelf();
        if (P.onSection) P.onSection(s.id);
    };
    function rail() {
        $("rail").innerHTML = S.sections.map(function (s, i) {
            return (i === 10 ? "<div class='rail-gap'></div>" : "") + "<button class='rb' role='tab' data-tab='" + s.id + "' title='" + esc(s.name + ": " + s.sub) + "' style='--c:" + s.hue + ";--cs:" + rgba(s.hue, 0.16) + ";--cr:" + rgba(s.hue, 0.45) + "'>" + ic(s.icon, 19) + "</button>";
        }).join("");
        $("rail").addEventListener("click", function (e) { var b = e.target.closest(".rb"); if (b) P.setTab(b.getAttribute("data-tab")); });
        $("rail").addEventListener("keydown", function (e) {
            if (["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].indexOf(e.key) < 0) return;
            var ids = S.sections.map(function (s) { return s.id; }), n = (ids.indexOf(current) + ((e.key === "ArrowDown" || e.key === "ArrowRight") ? 1 : ids.length - 1)) % ids.length;
            P.setTab(ids[n]); $("rail").querySelector('[data-tab="' + ids[n] + '"]').focus(); e.preventDefault();
        });
    }

    // ---------- groups and tiles
    function build() {
        [].forEach.call(document.querySelectorAll("[data-tiles]"), function (host) {
            var key = host.getAttribute("data-tiles"), list = S.tiles[key] || [], html = "<div class='tiles" + (host.hasAttribute("data-dense") ? " dense" : "") + "'>" + list.map(function (t) { tileIndex[tileKey(t)] = t; return tileHtml(t); }).join("") + "</div>";
            var title = host.getAttribute("data-group");
            if (title) {
                var d = document.createElement("details"); d.className = "group"; d.setAttribute("data-key", key);
                if (host.hasAttribute("data-open")) d.open = true;
                d.innerHTML = "<summary><span class='chev'></span><span class='gt'>" + esc(title) + "</span><span class='cnt'>" + list.length + "</span></summary><div class='gb'>" + html + "</div>";
                host.parentNode.replaceChild(d, host);
            } else host.innerHTML = html;
        });
        [].forEach.call(document.querySelectorAll("details.group"), function (d) {
            var c = d.querySelector(".chev"); if (c) c.innerHTML = ic("chevron", 14);
            var k = d.getAttribute("data-key"), saved = P.settings.groups && P.settings.groups[k];
            if (saved !== undefined) d.open = saved;
            d.addEventListener("toggle", function () { P.settings.groups = P.settings.groups || {}; P.settings.groups[k] = d.open; P.save(); });
        });
        document.body.addEventListener("click", function (e) {
            var b = e.target.closest ? e.target.closest(".tile[data-tile]") : null; if (!b) return;
            var t = tileIndex[b.getAttribute("data-tile")]; if (!t) return;
            if (e.shiftKey) { togglePin(tileKey(t)); return; }
            runTile(t, b);
        });
        document.body.addEventListener("mouseover", function (e) {
            var b = e.target.closest ? e.target.closest(".tile[data-tile]") : null; if (!b || b === build.last) return; build.last = b;
            var t = tileIndex[b.getAttribute("data-tile")]; if (!t) return; var w = why(t);
            if (w) P.status(t.label + ": " + w, "warn"); else if (t.tip) P.status(t.tip);
        });
    }
    function refreshTiles() {
        [].forEach.call(document.querySelectorAll(".tile[data-tile]"), function (b) { var t = tileIndex[b.getAttribute("data-tile")]; if (t) b.setAttribute("aria-disabled", why(t) ? "true" : "false"); });
    }

    // ---------- pinned strip
    function pins() {
        var keys = (P.settings.pins2 || S.pinDefaults.map(function (c) { for (var k in tileIndex) if (tileIndex[k].cmd === c && !/parent/i.test(k)) return k; return null; })).filter(function (k) { return k && tileIndex[k]; });
        P.settings.pins2 = keys;
        $("pins").innerHTML = keys.map(function (k) { return tileHtml(tileIndex[k]); }).join("");
        $("pins").hidden = !keys.length; refreshTiles();
    }
    function togglePin(k) {
        var a = P.settings.pins2 || [], i = a.indexOf(k);
        if (i >= 0) a.splice(i, 1); else if (a.length < 8) a.push(k); else { P.status("Eight pins at most: Shift-click a pinned tool to unpin it", "warn"); return; }
        P.settings.pins2 = a; P.save(); pins(); P.status(i >= 0 ? "Unpinned" : "Pinned to the top strip", "ok");
    }

    // ---------- search palette: every tile, every section, and the panel's own tools
    var extra = [
        { label: "Detect beats in music", tab: "time", click: "beat-analyze", icon: "beat", keys: "bpm beat markers music" },
        { label: "Copy comp to shelf", tab: "project", click: "shelf-copy-comps", icon: "shelf", keys: "save reuse library" },
        { label: "Copy layers to shelf", tab: "project", click: "shelf-copy-layers", icon: "shelf", keys: "save reuse" },
        { label: "Duplicate independently", tab: "project", click: "dup-indep", icon: "duplicate", keys: "true comp duplicator deep clone" },
        { label: "Find redundant keyframes", tab: "motion", click: "keys-analyze", icon: "keysClean", keys: "clean reduce keys" },
        { label: "Check repeated frames", tab: "time", click: "cad-analyze", icon: "cadence", keys: "choppy stutter duplicate frames cadence" },
        { label: "Compare retime methods", tab: "time", click: "retime-compare", icon: "compare", keys: "twixtor slow motion frame blending smooth" },
        { label: "Isolate subject (matte)", tab: "matte", click: "matte-frame", icon: "matte", keys: "roto rotoscope cut out mask" },
        { label: "Suggest for this shot", tab: "ideas", click: "idea-go", icon: "ideas", keys: "recommend ideas" },
        { label: "Replace a font", tab: "text", click: "font-scan", icon: "font", keys: "font replacer" },
        { label: "Use my frame for previews", tab: "fx", click: "use-frame", icon: "image", keys: "live preview" }
    ];
    var results = [], selI = 0;
    function searchAll(q) {
        q = q.toLowerCase().trim(); var out = [], k;
        function score(hay) { var i = hay.indexOf(q); return q ? (i === 0 ? 100 : (i > 0 ? 50 : -1)) : 1; }
        for (k in tileIndex) { var t = tileIndex[k], s1 = Math.max(score(t.label.toLowerCase()), score((t.tip || "").toLowerCase()) - 30, score(t.cmd) - 40); if (s1 >= 0) out.push({ s: s1 + ((P.settings.recents2 || []).indexOf(k) >= 0 ? 15 : 0), kind: "tile", key: k, label: t.label, icon: t.icon, sub: t.tip || "" }); }
        extra.forEach(function (x) { var s2 = Math.max(score(x.label.toLowerCase()), score(x.keys) - 20); if (s2 >= 0) out.push({ s: s2, kind: "extra", x: x, label: x.label, icon: x.icon, sub: sec(x.tab).name }); });
        S.sections.forEach(function (s) { var s3 = score(s.name.toLowerCase()); if (q && s3 >= 0) out.push({ s: s3 - 5, kind: "sec", id: s.id, label: "Go to " + s.name, icon: s.icon, sub: s.sub }); });
        if (P.searchPresets) P.searchPresets(q).forEach(function (p) { out.push(p); });
        out.sort(function (a, b) { return b.s - a.s || a.label.localeCompare(b.label); });
        return out.slice(0, 14);
    }
    function renderPalette() {
        results = searchAll($("q").value); if (selI >= results.length) selI = 0;
        $("qlist").innerHTML = results.map(function (r, i) { var w = r.kind === "tile" ? why(tileIndex[r.key]) : ""; return "<li role='option' data-i='" + i + "' aria-selected='" + (i === selI) + "' class='" + (w ? "off" : "") + "'>" + ic(r.icon, 16) + "<span class='nm'>" + esc(r.label) + "</span><span class='why'>" + esc(w || r.sub || "") + "</span></li>"; }).join("") || "<li class='off'><span class='nm'>Nothing matches. Try “precomp”, “bounce”, “glow”, “font”…</span></li>";
        $("qlist").hidden = false;
    }
    function pick(r, pinIt) {
        if (!r) return;
        if (r.kind === "tile") { if (pinIt) return togglePin(r.key); P.settings.recents2 = [r.key].concat((P.settings.recents2 || []).filter(function (k) { return k !== r.key; })).slice(0, 8); P.save(); return runTile(tileIndex[r.key]); }
        if (r.kind === "sec") return P.setTab(r.id);
        if (r.kind === "extra") { P.setTab(r.x.tab); var b = $(r.x.click); var d = b.closest("details"); if (d) d.open = true; if (!b.disabled) b.click(); b.scrollIntoView({ block: "center" }); return; }
        if (r.kind === "preset" && r.run) return r.run();
    }
    function palette() {
        var q = $("q"); $("q-ic").innerHTML = ic("search", 15);
        q.addEventListener("focus", renderPalette);
        q.addEventListener("input", function () { selI = 0; renderPalette(); });
        q.addEventListener("blur", function () { setTimeout(function () { $("qlist").hidden = true; }, 130); });
        q.addEventListener("keydown", function (e) {
            if (e.key === "ArrowDown") { selI = Math.min(results.length - 1, selI + 1); renderPalette(); e.preventDefault(); }
            else if (e.key === "ArrowUp") { selI = Math.max(0, selI - 1); renderPalette(); e.preventDefault(); }
            else if (e.key === "Enter") { var r = results[selI]; q.value = ""; q.blur(); pick(r, e.shiftKey); e.preventDefault(); }
            else if (e.key === "Escape") { q.value = ""; q.blur(); }
        });
        $("qlist").addEventListener("mousedown", function (e) { var li = e.target.closest("li[data-i]"); if (!li) return; e.preventDefault(); var r = results[+li.getAttribute("data-i")]; q.value = ""; q.blur(); pick(r, e.shiftKey); });
        document.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { q.focus(); q.select(); e.preventDefault(); } });
    }

    // Development self-test (POST /selftest on the local bridge): run every tile's command with its real arguments against
    // whatever is selected, undo each success, and report commands the host does not know or rejects for bad arguments.
    P.selfTest = function (only) {
        var keys = Object.keys(tileIndex).filter(function (k) { return !only || k.indexOf(only) === 0; }), out = { total: keys.length, ok: 0, refused: [], failed: [], undo: [] }, NOUNDO = /^(project\.removeUnused|layer\.select|comp\.open|comp\.saveFrame|context\.frame|project\.reveal)/, SKIP = /^(system\.purge|project\.saveIncrement|comp\.new|comp\.saveFrame)/;
        return keys.reduce(function (p, k) {
            return p.then(function () {
                var t = tileIndex[k]; if (SKIP.test(t.cmd)) return;
                var args = typeof t.args === "function" ? t.args() : (t.args || {}), f0;
                function print() { return P.host("selection.inspect").then(function (s) { var c = s.ok && s.result.comp; return c ? c.name + "/" + c.numLayers + "/" + (s.result.layers || []).map(function (l) { return l.index + (l.locked ? "L" : "") + (l.is3D ? "3" : ""); }).join(",") : "none"; }); }
                return print().then(function (f) { f0 = f; return P.host(t.cmd, args); }).then(function (r) {
                    if (!r.ok) { (r.code === "precondition" ? out.refused : out.failed).push({ tile: k, error: r.error }); return; }
                    out.ok++; if (NOUNDO.test(t.cmd)) return;
                    return P.host("edit.undo").then(print).then(function (f1) { if (f1 !== f0) out.undo.push({ tile: k, before: f0, after: f1 }); });
                });
            });
        }, Promise.resolve()).then(function () { return out; });
    };

    function init() {
        rail(); build(); pins(); palette();
        $("job-cancel").onclick = P.cancelJob; $("job-pause").onclick = P.pauseJob;
        P.onCtx(refreshTiles);
        ["initActions", "initShelf", "initPresets", "initBeats", "initMotion", "initMatte", "initIdeas", "initFolders", "initStudio", "initStudioMore", "initRetime", "initTemplates", "initCurves", "initInterp", "initSystem"].forEach(function (f) {
            try { if (P[f]) P[f](); } catch (e) { console.error(f, e); P.status(f + " failed to start: " + e.message, "bad"); if (window.onerror) window.onerror(f + ": " + e.message, "main.js", 0); } // one broken section never takes the panel down
        });
        P.setTab(P.settings.tab || "layers");
        P.status("Connecting to After Effects…");
        P.loadHost().then(function () { return P.host("ping"); }).then(function (r) {
            if (!r.ok) throw new Error(r.error);
            P.aeVersion = r.result.ae; P.status("Ready · After Effects " + r.result.ae, "ok");
            P.startBridge(); return P.refreshCtx();
        }).catch(function (e) { P.status("Host did not load: " + e.message, "bad"); });
        window.addEventListener("focus", function () { P.refreshCtx(); });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})(AEWP);

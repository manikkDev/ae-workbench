// Studio: the interactive tools of v2. Part 1: anchor/align grids, colour, comps navigator, stats, misc tile results.
// Part 2 (preset grids with live previews) is in studio-presets.js.
(function (P) {
    var $ = P.$, esc = P.esc, ic = AEWIcons.icon, fs = P.fs, path = P.path, rgb = AEWSections.rgb;
    function hex(c) { return "#" + c.map(function (v) { var h = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16); return h.length < 2 ? "0" + h : h; }).join(""); }
    P.hex = hex;
    function runNote(cmd, args, label, sectionId) { return P.run(cmd, args, { label: label }).then(function (r) { P.note(P.describeResult(label, r), sectionId); return r; }); }
    P.runNote = runNote;

    // ---------- 3x3 grids
    function grids() {
        var xs = ["left", "center", "right"], ys = ["top", "center", "bottom"], h = "", y, x;
        for (y = 0; y < 3; y++) for (x = 0; x < 3; x++) h += "<button data-x='" + xs[x] + "' data-y='" + ys[y] + "' title='" + ys[y] + " " + xs[x] + "' aria-label='" + ys[y] + " " + xs[x] + "'></button>";
        $("g9-anchor").innerHTML = h; $("g9-align").innerHTML = h;
        $("g9-anchor").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) runNote("anchor.move", { x: b.getAttribute("data-x"), y: b.getAttribute("data-y") }, "Anchor", "transform"); });
        $("g9-align").addEventListener("click", function (e) {
            var b = e.target.closest("button"); if (!b) return; var to = $("align-to").value, a = { x: b.getAttribute("data-x"), y: b.getAttribute("data-y") };
            if (to === "title" || to === "action") a.safe = to; else if (to === "selection") a.to = "selection";
            runNote("align.to", a, "Align", "transform");
        });
        $("align-to").value = P.settings.opts.alignTo || "frame";
        $("align-to").addEventListener("change", function () { P.settings.opts.alignTo = $("align-to").value; P.save(); });
    }

    // easing editor and curve library: curves.js

    // ---------- colour
    function recentColors() { return P.settings.colors || (P.settings.colors = ["#ff6fae", "#ffd75e", "#6aa9ff", "#5ee0a0", "#ffffff", "#101014"]); }
    function drawRecent() { $("color-recent").innerHTML = recentColors().map(function (c) { return "<i style='background:" + c + "' data-c='" + c + "' title='" + c + "'></i>"; }).join(""); }
    function useColor(c, apply) {
        $("color-pick").value = c; $("color-hex").value = c;
        var a = recentColors().filter(function (x) { return x !== c; }); a.unshift(c); P.settings.colors = a.slice(0, 8); P.save(); drawRecent();
        if (apply) runNote("color.apply", { color: rgb(c), target: $("color-target").value }, "Colour " + c, "color");
    }
    P.useColor = useColor;
    function colour() {
        drawRecent();
        $("color-pick").addEventListener("input", function () { $("color-hex").value = $("color-pick").value; });
        $("color-hex").addEventListener("change", function () { var v = $("color-hex").value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { v = (v.charAt(0) === "#" ? v : "#" + v).toLowerCase(); $("color-pick").value = v; $("color-hex").value = v; } else $("color-hex").value = $("color-pick").value; });
        $("color-apply").onclick = function () { useColor($("color-pick").value, true); };
        $("color-recent").addEventListener("click", function (e) { var c = e.target.getAttribute("data-c"); if (c) useColor(c, !e.shiftKey); });
        $("color-read").onclick = function () {
            P.run("color.read", {}, { label: "Read colours" }).then(function (r) {
                if (!r.ok) return; var cols = (r.result.colors || []).map(function (c) { return (c.hex || hex((c.color || c).slice(0, 3))).toLowerCase(); });
                if (!cols.length) { P.note("<span class='warn'>No colours found on the selection.</span>", "color"); return; }
                P.settings.colors = cols.concat(recentColors()).filter(function (c, i, a) { return a.indexOf(c) === i; }).slice(0, 8); P.save(); drawRecent(); P.note("<span class='ok'>" + cols.length + " colour(s) added to the strip.</span>", "color");
            });
        };
    }

    // ---------- comps navigator
    function compRow(n, depth, curId) { return "<div class='node" + (n.id === curId ? " cur" : "") + "' data-comp='" + n.id + "' style='padding-left:" + (6 + depth * 14) + "px' title='" + esc(n.name) + "'>" + ic(depth < 0 ? "chevron" : "comps", 14) + "<span class='nm'>" + esc(n.name) + "</span><span class='inf'>" + esc(n.info || "") + "</span></div>"; }
    function info(c) { var fps = c.fps || c.frameRate, nl = c.layers !== undefined && typeof c.layers === "number" ? c.layers : c.numLayers; return (c.width && c.height ? c.width + "×" + c.height + " " : "") + (fps ? Math.round(fps * 100) / 100 + " fps" : "") + (nl !== undefined ? " · " + nl + " layers" : "") + (c.more ? " · +" + c.more + " deeper" : ""); }
    function refreshComps() {
        var q = $("comp-filter").value.toLowerCase().trim();
        if (q) return P.host("comp.list", { filter: q }).then(function (r) { if (!r.ok) { $("comp-tree").innerHTML = "<div class='empty'>" + esc(r.error) + "</div>"; return; } var cs = r.result.comps || []; $("comp-tree").innerHTML = cs.length ? cs.slice(0, 60).map(function (c) { c.info = info(c); return compRow(c, 0, null); }).join("") : "<div class='empty'>No comp matches “" + esc(q) + "”.</div>"; });
        return P.host("comp.tree", {}).then(function (r) {
            if (!r.ok) { $("comp-tree").innerHTML = "<div class='empty'>" + esc(r.error || "Open a comp to see where it sits.") + "</div>"; return; }
            var t = r.result, h = "";
            (t.parents || []).forEach(function (p) { p.info = "uses this comp"; h += compRow(p, 0, null); });
            var self = t.comp || t.self || {}; self.info = info(self); h += compRow(self, (t.parents || []).length ? 1 : 0, self.id);
            (function walk(kids, d) { (kids || []).forEach(function (k) { k.info = info(k); h += compRow(k, d, null); walk(k.children, d + 1); }); })(t.children, ((t.parents || []).length ? 2 : 1));
            $("comp-tree").innerHTML = h || "<div class='empty'>This comp has no nested comps.</div>";
        });
    }
    function comps() {
        $("comp-refresh").onclick = refreshComps;
        $("comp-filter").addEventListener("input", function () { clearTimeout(comps.t); comps.t = setTimeout(refreshComps, 250); });
        $("comp-tree").addEventListener("click", function (e) { var n = e.target.closest("[data-comp]"); if (n) P.run("comp.open", { id: Number(n.getAttribute("data-comp")) }, { label: "Open comp" }).then(function () { setTimeout(refreshComps, 300); }); });
    }

    // ---------- working-time stats (local only)
    function fmt(s) { var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + " h " + (m < 10 ? "0" : "") + m + " m" : m + " m"; }
    function day(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
    function drawStats() {
        var st = P.settings.stats || { days: {}, projects: {} }, now = new Date(), week = 0, all = 0, i, k;
        for (i = 0; i < 7; i++) week += st.days[day(new Date(now.getTime() - i * 864e5))] || 0;
        for (k in st.days) all += st.days[k];
        $("stat-cards").innerHTML = "<div><b>" + fmt(st.days[day(now)] || 0) + "</b><span>today</span></div><div><b>" + fmt(week) + "</b><span>last 7 days</span></div><div><b>" + fmt(all) + "</b><span>all time</span></div>";
        var ps = Object.keys(st.projects).map(function (n) { return [n, st.projects[n]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
        $("stat-projects").innerHTML = ps.length ? ps.map(function (p) { return "<div class='item'><div class='t'><b>" + esc(p[0]) + "</b><span class='m'>" + fmt(p[1]) + "</span></div></div>"; }).join("") : "<div class='empty'>No time recorded yet. It counts while you work in After Effects with this panel open.</div>";
    }
    function stats() {
        var lastRev = "", lastActive = 0, TICK = 15;
        $("stat-on").checked = P.settings.statsOn !== false;
        $("stat-on").addEventListener("change", function () { P.settings.statsOn = $("stat-on").checked; P.save(); });
        $("stat-clear").onclick = function () { if ($("stat-clear").textContent !== "Really delete?") { $("stat-clear").textContent = "Really delete?"; return; } $("stat-clear").textContent = "Delete history"; P.settings.stats = { days: {}, projects: {} }; P.save(); drawStats(); };
        $("sys-open").onclick = function () { if ($("sys-detail").hidden) $("sys").click(); };
        P.onCtx(function (ctx) { var rev = ctx && ctx.comp ? ctx.revision + "|" + ctx.comp.time + "|" + ctx.comp.numLayers : ""; if (rev !== lastRev) { lastRev = rev; lastActive = Date.now(); } });
        document.addEventListener("click", function () { lastActive = Date.now(); });
        setInterval(function () { // counts only when something changed in the last two minutes
            if (P.settings.statsOn === false || Date.now() - lastActive > 120000) return;
            var st = P.settings.stats || (P.settings.stats = { days: {}, projects: {} }), d = day(new Date()), name = P.projectName || "Untitled project";
            st.days[d] = (st.days[d] || 0) + TICK; st.projects[name] = (st.projects[name] || 0) + TICK;
            var keys = Object.keys(st.days).sort(); while (keys.length > 400) delete st.days[keys.shift()];
            P.save(); if (!document.querySelector('[data-view="stats"]').hidden) drawStats();
        }, TICK * 1000);
        setInterval(function () { if (!document.hidden) P.host("ping").then(function (r) { if (r.ok) P.projectName = r.result.project ? path.basename(r.result.project) : "Untitled project"; }); }, 60000);
        drawStats();
    }

    // ---------- tile results that need more than a list
    P.tileResult = P.tileResult || {};
    P.tileResult["project.removeUnused"] = function (r) {
        if (!r.ok) return ""; var x = r.result, items = x.unused || x.items || [];
        if (x.removed !== undefined && !x.dryRun) return "<span class='ok'>Removed " + x.removed + " unused item(s). Ctrl+Z brings them back.</span>";
        if (!items.length) return "<span class='ok'>No unused footage.</span>";
        setTimeout(function () { var b = $("unused-go"); if (b) b.onclick = function () { runNote("project.removeUnused", { dryRun: false }, "Remove unused", "project").then(function (r2) { if (r2.ok) P.note("<span class='ok'>Removed " + (r2.result.removed || items.length) + " unused item(s). Ctrl+Z brings them back.</span>", "project"); }); }; }, 0);
        return "<div><b>" + items.length + " unused item(s)</b></div>" + P.list(items.slice(0, 30).map(function (i) { return i.name || i; })) + "<button id='unused-go' class='danger'>Remove these " + items.length + "</button>";
    };
    P.tileResult["comp.saveFrame"] = function (r) { return r.ok ? (r.result.width === null ? "<span class='warn'>After Effects is still rendering the frame. It will appear at:</span> " : "<span class='ok'>Frame saved:</span> ") + esc(r.result.path || r.result.file || "") : ""; };
    P.tileResult["project.organize"] = function (r) { if (!r.ok) return ""; var m = r.result.counts || {}; return "<span class='ok'>Organised.</span> " + esc(Object.keys(m).map(function (k) { return k + ": " + m[k]; }).join(" · ") || "Nothing loose to move."); };
    P.tileResult["project.saveIncrement"] = function (r) { return r.ok ? "<span class='ok'>Saved as</span> " + esc(r.result.file || r.result.path || "") : ""; };
    P.tileResult["project.reveal"] = function (r) { // the host finds the file; the panel opens Explorer on it
        if (!r.ok) return ""; if (!r.result.exists) return "<span class='warn'>That file is not on disk: " + esc(r.result.path || "") + "</span>";
        P.cp.spawn("explorer.exe", ["/select," + String(r.result.path).replace(/\//g, "\\")], { detached: true, windowsHide: false }); return "<span class='ok'>Shown in Explorer:</span> " + esc(r.result.path);
    };
    P.tileResult["layer.label"] = function (r, t) { t.args.label = t.args.label % 16 + 1; return ""; }; // each click walks to the next label colour

    P.initStudio = function () {
        grids(); colour(); comps(); stats();
        if (P.initStudioPresets) P.initStudioPresets();
        P.onSection = function (id) { if (id === "comps") refreshComps(); if (id === "stats") drawStats(); if (P.onSectionPresets) P.onSectionPresets(id); };
    };
})(AEWP);

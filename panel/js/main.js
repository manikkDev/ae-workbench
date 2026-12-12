// Startup, tabs, pinned row, command palette.
(function (P) {
    var $ = P.$, esc = P.esc;
    var TABS = [["actions", "Actions"], ["shelf", "Shelf"], ["presets", "Presets"], ["beats", "Beats"], ["motion", "Motion"], ["matte", "Matte"], ["ideas", "Ideas"], ["folders", "Folders"]];
    var TAB_OF = { Shelf: "shelf", Presets: "presets", Timing: "beats", Motion: "motion", Matte: "matte", Ideas: "ideas", Folders: "folders", Create: "actions" };

    P.setTab = function (id) {
        TABS.forEach(function (t) {
            var on = t[0] === id;
            document.querySelector('[data-view="' + t[0] + '"]').hidden = !on;
            document.querySelector('[data-tab="' + t[0] + '"]').setAttribute("aria-selected", String(on));
        });
        P.settings.tab = id; P.save();
        if (id === "shelf") P.renderShelf();
    };
    function tabs() {
        $("tabs").innerHTML = TABS.map(function (t) { return "<button role='tab' data-tab='" + t[0] + "'>" + t[1] + "</button>"; }).join("");
        $("tabs").addEventListener("click", function (e) { var t = e.target.getAttribute("data-tab"); if (t) P.setTab(t); });
        $("tabs").addEventListener("keydown", function (e) {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            var i = TABS.map(function (t) { return t[0]; }).indexOf(P.settings.tab), n = (i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
            P.setTab(TABS[n][0]); document.querySelector('[data-tab="' + TABS[n][0] + '"]').focus();
        });
    }

    // ---- pinned row: stays put while the selection changes; unavailable pins explain themselves
    function pins() {
        $("pins").innerHTML = P.settings.pins.map(function (id) { var c = AEWRegistry.byId[id]; return c ? "<button data-pin='" + id + "'>" + esc(c.label) + "</button>" : ""; }).join("");
        updatePins();
    }
    function updatePins() {
        [].forEach.call($("pins").children, function (b) {
            var c = AEWRegistry.byId[b.getAttribute("data-pin")], why = AEWRegistry.unavailable(c, P.ctx);
            b.setAttribute("aria-disabled", why ? "true" : "false"); b.title = why ? why : (c.affects || c.label) + "  (right-click to unpin)";
        });
    }
    function launch(id) {
        var c = AEWRegistry.byId[id];
        if (!c) return;
        // commands that need the editor to look at something open their tab; plain actions just run
        var direct = { "layer.null": 1, "layer.adjustment": 1, "layer.precompose": 1, "layers.staggerToMarkers": 1, "markers.clear": 1, "retime.compare": 1, "keys.analyze": 0 };
        if (direct[id]) return P.run(id, P.createArgs(id));
        var btn = { "shelf.capture": "shelf-copy-comps", "dup.independent": "dup-indep", "beats.detect": "beat-analyze", "keys.analyze": "keys-analyze", "keys.reduce": "keys-reduce", "cadence.analyze": "cad-analyze", "matte.start": "matte-frame", "suggest": "idea-go" }[id];
        P.setTab(TAB_OF[c.group] || "actions");
        if (id === "folders.open") return P.run(id, {});
        if (btn && !$(btn).disabled) $(btn).click();
    }

    // ---- palette
    var results = [], sel = 0;
    function renderPalette() {
        var q = $("q").value;
        results = AEWRegistry.search(q, P.settings.recents).slice(0, 12);
        if (sel >= results.length) sel = 0;
        $("qlist").innerHTML = results.map(function (c, i) {
            var why = AEWRegistry.unavailable(c, P.ctx), pinned = P.settings.pins.indexOf(c.id) >= 0;
            return "<li role='option' data-i='" + i + "' aria-selected='" + (i === sel) + "' class='" + (why ? "off" : "") + "'><span>" + esc(c.label) + (pinned ? " ·pinned" : "") + "</span><span class='why'>" + esc(why || c.group) + "</span></li>";
        }).join("") || "<li class='off'>No action matches. Try “precomp”, “beat”, “roto”…</li>";
        $("qlist").hidden = false;
    }
    function closePalette() { $("qlist").hidden = true; }
    function palette() {
        var q = $("q");
        q.addEventListener("focus", renderPalette);
        q.addEventListener("input", function () { sel = 0; renderPalette(); });
        q.addEventListener("blur", function () { setTimeout(closePalette, 120); });
        q.addEventListener("keydown", function (e) {
            if (e.key === "ArrowDown") { sel = Math.min(results.length - 1, sel + 1); renderPalette(); e.preventDefault(); }
            else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); renderPalette(); e.preventDefault(); }
            else if (e.key === "Enter" && results[sel]) { var id = results[sel].id; if (e.shiftKey) togglePin(id); else { q.value = ""; q.blur(); launch(id); } e.preventDefault(); }
            else if (e.key === "Escape") { q.value = ""; q.blur(); }
        });
        $("qlist").addEventListener("mousedown", function (e) { var li = e.target.closest("li[data-i]"); if (!li) return; e.preventDefault(); var id = results[+li.getAttribute("data-i")].id; if (e.shiftKey) togglePin(id); else { q.value = ""; q.blur(); launch(id); } });
        document.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { q.focus(); q.select(); e.preventDefault(); } });
    }
    function togglePin(id) {
        var i = P.settings.pins.indexOf(id);
        if (i >= 0) P.settings.pins.splice(i, 1); else if (P.settings.pins.length < 6) P.settings.pins.push(id); else { P.status("Six pins at most; unpin one first (right-click it)", "warn"); return; }
        P.save(); pins(); renderPalette(); P.status(i >= 0 ? "Unpinned" : "Pinned (Shift+Enter toggles)", "ok");
    }

    function init() {
        tabs(); pins(); palette();
        $("pins").addEventListener("click", function (e) { var id = e.target.getAttribute("data-pin"); if (id) launch(id); });
        $("pins").addEventListener("contextmenu", function (e) { var id = e.target.getAttribute("data-pin"); if (id) { e.preventDefault(); togglePin(id); } });
        $("job-cancel").onclick = P.cancelJob; $("job-pause").onclick = P.pauseJob;
        P.onCtx(updatePins);
        ["initActions", "initShelf", "initPresets", "initBeats", "initMotion", "initMatte", "initIdeas", "initFolders", "initSystem"].forEach(function (f) {
            try { if (P[f]) P[f](); } catch (e) { console.error(f, e); P.status(f + " failed to start: " + e.message, "bad"); } // one broken tab never takes the panel down
        });
        P.setTab(P.settings.tab && document.querySelector('[data-view="' + P.settings.tab + '"]') ? P.settings.tab : "actions");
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

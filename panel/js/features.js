// Feature tabs: actions, shelf + independent duplicate, presets/recipes, motion diagnostics, folder workspaces.
(function (P) {
    var $ = P.$, esc = P.esc, fs = P.fs, path = P.path;
    function on(id, fn) { $(id).addEventListener("click", function (e) { fn(e); }); }
    function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item"; }
    function warnList(title, arr, cls) { return arr && arr.length ? "<div class='" + (cls || "warn") + "'>" + esc(title) + "</div>" + P.list(arr.map(function (x) { return typeof x === "string" ? x : (x.why ? (x.layer || x.comp || x.name || "") + ": " + x.why : (x.name || JSON.stringify(x))); })) : ""; }

    // ================= Actions
    var CREATE = ["layer.null", "layer.adjustment", "layer.precompose"];
    function createArgs(id) {
        if (id === "layer.null") return { parent: $("opt-null-parent").checked };
        if (id === "layer.precompose") return { trim: $("opt-pre-trim").checked, leaveAttributes: $("opt-pre-leave").checked };
        return {};
    }
    P.createArgs = createArgs;
    P.tileResult = P.tileResult || {};
    P.tileResult["audit.project"] = function (r) {
        if (!r.ok) return ""; var x = r.result;
        return "<div><b>" + x.comps + " comps checked</b></div>" + (x.missingFootage.length ? warnList("Missing footage:", x.missingFootage.map(function (m) { return m.name + "  (" + m.path + ")"; }), "bad") : "<div class='ok'>No missing footage</div>") + (x.missingEffects.length ? warnList("Missing effects:", x.missingEffects.map(function (m) { return m.effect + " ×" + m.uses; }), "bad") : "<div class='ok'>No missing effects</div>") + warnList("Fonts the project uses (" + x.fontNote + "):", x.fontsUsed, "hint");
    };
    ["layer.null", "layer.adjustment", "layer.precompose", "anchor.move"].forEach(function (id) { P.tileResult[id] = function (r) { return describe(id, r) || P.describeResult(id, r); }; });
    function describe(id, r) {
        if (!r.ok) return "";
        var x = r.result, h = "";
        if (id === "layer.precompose") h = "<span class='ok'>" + esc(x.comp) + "</span> · " + x.moved + " layer(s), " + x.width + "×" + x.height + (x.trimmed ? ", trimmed" : "") + warnList("Also moved to keep mattes together:", x.added, "ok") + warnList("Check:", x.warnings);
        else if (id === "layer.null") h = "<span class='ok'>" + esc(x.layer) + "</span>" + (x.parented.length ? " · parented " + x.parented.length : "") + warnList("Not parented:", x.skipped);
        else if (id === "layer.adjustment") h = "<span class='ok'>" + esc(x.layer) + "</span>";
        else if (id === "anchor.move") h = "<span class='ok'>Anchor moved on " + x.moved.length + " layer(s)</span>" + warnList("Skipped:", x.skipped);
        return h;
    }
    P.initActions = function () {
        ["opt-null-parent", "opt-pre-trim", "opt-pre-leave"].forEach(function (id) { $(id).checked = !!P.settings.opts[id]; $(id).addEventListener("change", function () { P.settings.opts[id] = $(id).checked; P.save(); }); });
        document.body.addEventListener("click", function (e) { // any button carrying data-cmd runs that registry/host command
            var b = e.target.closest ? e.target.closest("button[data-cmd]") : null; if (!b) return;
            var id = b.getAttribute("data-cmd"), args = b.getAttribute("data-args") ? JSON.parse(b.getAttribute("data-args")) : createArgs(id);
            P.run(id, args, { label: b.textContent }).then(function (r) { var h = describe(id, r) || P.describeResult(b.textContent, r); P.note(h); });
        });
        on("btn-rename", function () {
            var base = $("rn-base").value.trim(); if (!base) { P.status("Type the new base name first", "warn"); return; }
            P.run("layers.rename", { base: base, preview: true }).then(function (r) {
                if (!r.ok) return;
                P.out("actions-out", "<div><b>Rename preview</b></div>" + P.list(r.result.changes.map(function (c) { return c.from + "  →  " + c.to + (c.locked ? "  (locked, skipped)" : ""); })) + "<button id='rn-apply' class='primary'>Apply rename</button>");
                $("rn-apply").onclick = function () { P.run("layers.rename", { base: base }).then(function () { P.out("actions-out", ""); }); };
            });
        });
    };

    // ================= Shelf
    function shelfItems() {
        var dir = P.dataPath("shelf");
        return fs.readdirSync(dir).filter(function (n) { return !/\.partial$/.test(n); }).map(function (n) {
            var m = P.readJson(path.join(dir, n, "manifest.json"), null);
            return m ? { dir: path.join(dir, n), id: n, m: m } : { dir: path.join(dir, n), id: n, broken: true };
        }).sort(function (a, b) { return a.id < b.id ? 1 : -1; });
    }
    P.shelfItems = shelfItems;
    function shelfDate(m) { var d = new Date(m.created); return isNaN(d) ? "" : d.toLocaleDateString() + " " + d.toLocaleTimeString().replace(/:\d\d(\s|$)/, "$1"); }
    function shelfWhat(m) {
        if (m.mode === "comps") return m.roots.length + " comp" + (m.roots.length > 1 ? "s" : "") + (m.comps.length > m.roots.length ? " (+" + (m.comps.length - m.roots.length) + " nested)" : "");
        return m.layers.length + " layer" + (m.layers.length === 1 ? "" : "s") + (m.mode === "timeline" ? " · whole timeline of " + (m.roots[0] ? m.roots[0].name : "") : "");
    }
    function renderShelf() {
        var items = shelfItems(), last = P.settings.lastPaste, q = ($("shelf-q").value || "").toLowerCase().trim(), sort = $("shelf-sort").value;
        var shown = items.filter(function (it) { return !q || (it.broken ? it.id : it.m.name + " " + it.m.mode + " " + it.m.roots.map(function (r) { return r.name; }).join(" ")).toLowerCase().indexOf(q) >= 0; });
        shown.sort(function (a, b) {
            if (a.broken || b.broken) return (a.broken ? 1 : 0) - (b.broken ? 1 : 0);
            if (sort === "name") return a.m.name.localeCompare(b.m.name);
            if (sort === "size") return b.m.bytes - a.m.bytes;
            return sort === "old" ? (a.id < b.id ? -1 : 1) : (a.id < b.id ? 1 : -1); // ids start with the capture time
        });
        $("shelf-list").innerHTML = (last ? "<div class='item'><div class='t'><b>Last paste: " + esc(last.folder) + "</b></div><div class='a'><button id='shelf-unpaste'>Remove this paste</button></div><div class='m'>Ctrl+Z cannot undo a project import in AE 2020, so use this button.</div></div>" : "") +
            (shown.length ? shown.map(function (it) {
                if (it.broken) return "<div class='item bad'><div class='t'><b>" + esc(it.id) + "</b></div><div class='m'>Package is incomplete (interrupted copy or moved files).</div><div class='a'><button data-shelf-del='" + esc(it.id) + "' class='danger'>Remove</button></div></div>";
                var m = it.m, id = esc(it.id), btn;
                if (m.mode === "layers") btn = "<button class='primary' data-shelf-paste='" + id + "' data-at='playhead'>Paste at playhead</button><button data-shelf-paste='" + id + "' data-at='original'>Paste at original time</button>";
                else if (m.mode === "timeline") btn = "<button class='primary' data-shelf-paste='" + id + "' data-at='original' title='Every layer into the open comp, at its original time'>Paste into this comp</button><button data-shelf-paste='" + id + "' data-at='playhead'>At playhead</button><button data-shelf-paste='" + id + "' data-new='1' title='A new comp with the source comp’s size, frame rate and length'>Paste as new comp</button>";
                else btn = "<button class='primary' data-shelf-paste='" + id + "' data-at='playhead'>Paste</button>";
                return "<div class='item'><div class='t'><b title='" + esc(m.name) + "'>" + esc(m.name) + "</b><span class='m'>" + esc(shelfWhat(m)) + "</span></div>" +
                    "<div class='m'><span class='tag'>" + esc({ comps: "comps", layers: "layers", timeline: "timeline" }[m.mode] || m.mode) + "</span>" + (m.portable ? "<span class='tag'>portable</span>" : "<span class='tag'>linked media</span>") + m.comps.length + " comps · " + m.footage.length + " media · " + P.fmtBytes(m.bytes) + " · " + esc(shelfDate(m)) + " · " + esc(m.snapshot || "") + "</div>" +
                    "<div class='a'>" + btn + "<button data-shelf-del='" + id + "' class='danger'>Delete</button></div></div>";
            }).join("") : "<div class='empty'>" + (items.length ? "Nothing on the shelf matches that filter." : "Nothing on the shelf yet. Copy a comp, some layers or a whole timeline to reuse them in any project.") + "</div>");
        if (last) $("shelf-unpaste").onclick = function () { P.run("shelf.removePaste", last).then(function (r) { if (r.ok) { P.settings.lastPaste = null; P.save(); renderShelf(); P.out("shelf-out", "<span class='ok'>Removed " + r.result.removedItems + " imported item(s)" + (r.result.removedLayers ? " and " + r.result.removedLayers + " layer(s)" : "") + ".</span>" + warnList("Layers left in place (moved, renamed or retimed since the paste):", r.result.leftInPlace) + warnList("Kept because your own comps use them:", r.result.keptBecauseInUse)); } }); };
    }
    P.renderShelf = renderShelf;
    function capture(mode, extra) {
        extra = extra || {};
        return P.refreshCtx().then(function () {
            var name = extra.name || (mode === "layers" ? (P.ctx && P.ctx.layers.length ? P.ctx.layers[0].name + (P.ctx.layers.length > 1 ? " +" + (P.ctx.layers.length - 1) : "") : "layers") : (P.ctx && P.ctx.comp ? P.ctx.comp.name + (mode === "timeline" ? " (timeline)" : "") : "comp"));
            var id = Date.now().toString(36) + "-" + slug(name);
            return P.host("shelf.capture", { mode: mode, dest: P.dataPath("shelf", id).replace(/\\/g, "/"), portable: extra.portable !== undefined ? extra.portable : $("shelf-portable").checked, saveFirst: extra.saveFirst !== undefined ? extra.saveFirst : $("shelf-save").checked, name: name });
        }).then(function (r) {
            if (r.ok) { var m = r.result; P.status("Copied to shelf: " + m.name, "ok"); P.out("shelf-out", "<span class='ok'>Copied “" + esc(m.name) + "”</span> · " + P.fmtBytes(m.bytes) + warnList("Could not be traced (check after pasting):", m.unresolved) + warnList("Missing in the source project:", m.footage.filter(function (f) { return f.missing; }), "bad") + (m.fonts.length ? "<div class='hint'>Fonts needed (not bundled): " + esc(m.fonts.join(", ")) + "</div>" : "")); }
            else P.status(r.error + (r.hint ? " — " + r.hint : ""), r.code === "precondition" ? "warn" : "bad");
            renderShelf(); return r;
        });
    }
    function paste(id, at, force, asNewComp) {
        var pkg = P.dataPath("shelf", id).replace(/\\/g, "/");
        return P.host("shelf.check", { pkg: pkg, asNewComp: !!asNewComp }).then(function (c) {
            if (!c.ok) { P.status(c.error, "bad"); return c; }
            var x = c.result, blocking = x.missingEffects.length || x.missingMedia.length || !x.canPaste;
            if (blocking && !force) { // decide before a misleading paste
                P.out("shelf-out", "<div class='warn'>Before pasting “" + esc(x.name) + "”</div>" + (x.why ? "<div class='bad'>" + esc(x.why) + "</div>" : "") + warnList("Effects not installed here (those layers will show a missing-effect warning):", x.missingEffects, "bad") + warnList("Media not found (will be offline until relinked):", x.missingMedia.map(function (m) { return m.name + "  (" + m.path + ")"; }), "bad") + warnList("Different from the open comp:", x.differences) + (x.canPaste ? "<div class='row'><button id='shelf-force' class='primary'>Paste anyway</button><button id='shelf-nvm'>Cancel</button></div>" : ""));
                if (x.canPaste) { $("shelf-force").onclick = function () { paste(id, at, true, asNewComp); }; $("shelf-nvm").onclick = function () { P.out("shelf-out", ""); }; }
                P.status("Paste needs a decision", "warn"); return { ok: false, code: "precondition", error: "needs decision", check: x };
            }
            return P.host("shelf.paste", { pkg: pkg, at: at || (x.mode === "timeline" ? "original" : "playhead"), asNewComp: !!asNewComp }).then(function (r) {
                if (!r.ok) { P.status(r.error, "bad"); return r; }
                var y = r.result; P.settings.lastPaste = { folderId: y.folderId, folder: y.folder, targetCompId: y.targetCompId, itemIds: y.itemIds, pastedLayerInfo: y.pastedLayerInfo }; P.save();
                P.status("Pasted " + y.folder, "ok");
                P.out("shelf-out", "<span class='ok'>Pasted into “" + esc(y.folder) + "”</span>" + (y.pastedLayers.length ? " · " + y.pastedLayers.length + " layers" : "") + (y.mediaRelinked ? " · " + y.mediaRelinked + " media relinked to the package" : "") + warnList("Renamed to avoid clashing with comps already here:", y.renamed.map(function (n) { return n.from + " → " + n.to; }), "ok") + warnList("Still offline:", y.missingMedia.map(function (m) { return m.name; }), "bad") + warnList("Different from the open comp (kept as authored):", x.differences) + warnList("References that could not be traced:", y.unresolved) + warnList("Parent layer was not copied, link dropped:", y.parentsNotCopied));
                renderShelf(); P.refreshCtx(); return r;
            });
        });
    }
    P.panelCommands["shelf.capture"] = function (a) { return capture(a.mode || "comps", a); };
    P.panelCommands["shelf.paste"] = function (a) { var it = shelfItems().filter(function (i) { return !i.broken && (i.id === a.item || i.m.name.toLowerCase() === String(a.item || "").toLowerCase()); })[0] || (a.item ? null : shelfItems()[0]); if (!it) return { ok: false, code: "precondition", error: "No such shelf item" }; return paste(it.id, a.at, a.force, a.asNewComp); };
    P.initShelf = function () {
        on("shelf-copy-comps", function () { capture("comps"); });
        on("shelf-copy-layers", function () { capture("layers"); });
        on("shelf-copy-timeline", function () { capture("timeline"); });
        $("shelf-q").addEventListener("input", renderShelf); $("shelf-sort").addEventListener("change", renderShelf);
        on("dup-indep", function () {
            P.host("dup.plan", {}).then(function (pl) {
                if (!pl.ok) { P.status(pl.error + (pl.hint ? " — " + pl.hint : ""), "warn"); return; }
                var x = pl.result;
                P.out("shelf-out", "<div>Will clone <b>" + x.comps.length + "</b> comps: " + esc(x.comps.join(", ")) + "</div>" + (x.expressionOnly.length ? "<div class='hint'>Reached only through expressions (also cloned): " + esc(x.expressionOnly.join(", ")) + "</div>" : "") + "<div class='hint'>" + x.sharedFootage + " footage/solid items stay shared with the original.</div>" + warnList("Cannot be made independent automatically:", x.unresolved, "bad") + "<div class='row'><button id='dup-go' class='primary'>Duplicate</button><button id='dup-no'>Cancel</button></div>");
                $("dup-no").onclick = function () { P.out("shelf-out", ""); };
                $("dup-go").onclick = function () { P.run("dup.independent", {}).then(function (r) { if (r.ok) P.out("shelf-out", "<span class='" + (r.result.independent ? "ok" : "warn") + "'>" + (r.result.independent ? "Independent copy created" : "Copy created, but some references still point at the originals") + "</span> in “" + esc(r.result.folder) + "” · " + r.result.layersRelinked + " nested layers and " + r.result.expressionsRetargeted + " expressions re-pointed" + warnList("Unresolved:", r.result.unresolved, "bad")); }); };
            });
        });
        $("shelf-list").addEventListener("click", function (e) {
            var b = e.target; if (b.tagName !== "BUTTON") return;
            if (b.getAttribute("data-shelf-paste")) paste(b.getAttribute("data-shelf-paste"), b.getAttribute("data-at"), false, !!b.getAttribute("data-new"));
            if (b.getAttribute("data-shelf-del")) {
                if (b.textContent !== "Really delete?") { b.textContent = "Really delete?"; return; }
                var d = P.dataPath("shelf", b.getAttribute("data-shelf-del"));
                (function rm(p) { fs.readdirSync(p).forEach(function (n) { var q = path.join(p, n); if (fs.statSync(q).isDirectory()) rm(q); else fs.unlinkSync(q); }); fs.rmdirSync(p); })(d);
                renderShelf();
            }
        });
        renderShelf();
    };

    // ================= Presets and recipes
    var LIB = P.dataPath("presets", "library.json"), lib, starters = [], favOnly = false, editing = null;
    function migrateLib(l) {
        if (!l.schema) l.schema = 1;
        if (l.schema === 1) { // v1 kept one effect per preset: {effect, props}. v2 uses steps.
            l.presets = (l.presets || []).map(function (p) { if (p.effect && !p.steps) { p.kind = "recipe"; p.steps = [{ cmd: "effect.add", args: { matchName: p.effect, props: p.props || {} } }]; delete p.effect; delete p.props; } p.tags = p.tags || []; return p; });
            l.schema = 2;
        }
        return l;
    }
    P.migrateLib = migrateLib;
    function loadLib() { lib = migrateLib(P.readJson(LIB, { schema: 2, presets: [] })); try { starters = JSON.parse(fs.readFileSync(path.join(P.EXT, "data", "recipes.json"), "utf8")); if (!Array.isArray(starters)) starters = starters.recipes || []; } catch (e) { starters = []; } }
    function saveLib() { P.writeJson(LIB, lib); }
    function allPresets() { return lib.presets.concat(starters.map(function (s) { return { id: "starter:" + s.id, name: s.name, kind: "recipe", steps: s.steps, tags: ["starter"].concat(s.intents || []), requires: s.requires, starter: true, visibleChanges: s.visibleChanges }; })); }
    P.allPresets = allPresets; P.starterRecipes = function () { return starters; };
    function findPreset(name) { var n = String(name || "").toLowerCase(); return allPresets().filter(function (p) { return p.id === name || p.name.toLowerCase() === n; })[0]; }
    function requiredEffects(p) { var m = {}; (p.steps || []).forEach(function (s) { if (s.cmd === "effect.add") m[s.args.matchName] = s.args.displayName || s.args.matchName; }); return m; }
    function applyPreset(p, extra) {
        if (!p) return Promise.resolve({ ok: false, code: "precondition", error: "No such preset" });
        var types = p.requires && p.requires.layerTypes, sel = (P.ctx && P.ctx.layers) || [];
        if (types && types.length) { var wrong = sel.filter(function (l) { return types.indexOf(l.type) < 0; }); if (wrong.length) return Promise.resolve({ ok: false, code: "precondition", error: "“" + p.name + "” is made for " + types.join(" / ") + " layers, not " + wrong[0].type + " (" + wrong[0].name + ")", hint: "Nothing was changed" }); }
        if (p.kind === "ffx") return P.host("preset.applyFfx", Object.assign({ path: p.path.replace(/\\/g, "/") }, extra || {}));
        var need = requiredEffects(p), names = Object.keys(need);
        return (names.length ? P.host("effects.available", { matchNames: names }) : Promise.resolve({ ok: true, result: {} })).then(function (av) {
            var miss = names.filter(function (n) { return av.ok && !av.result[n]; });
            if (miss.length) return { ok: false, code: "precondition", error: "Needs an effect that is not installed: " + miss.map(function (n) { return need[n]; }).join(", "), hint: "Nothing was changed" };
            return P.host("recipe.run", Object.assign({ steps: p.steps }, extra || {}));
        });
    }
    P.applyPreset = applyPreset;
    P.panelCommands["preset.apply"] = function (a) { return P.refreshCtx().then(function () { return applyPreset(findPreset(a.name), a.expectRevision ? { expectRevision: a.expectRevision } : null); }); };
    P.panelCommands["preset.list"] = function () { return { ok: true, result: allPresets().map(function (p) { return { id: p.id, name: p.name, kind: p.kind, tags: p.tags }; }) }; };
    function renderPresets() {
        var f = $("preset-filter").value.toLowerCase().trim();
        var ps = allPresets().filter(function (p) { return !p.starter && (!favOnly || p.favorite) && (!f || p.name.toLowerCase().indexOf(f) >= 0 || (p.tags || []).join(" ").toLowerCase().indexOf(f) >= 0); });
        ps.sort(function (a, b) { return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (a.starter ? 1 : 0) - (b.starter ? 1 : 0) || a.name.localeCompare(b.name); });
        $("preset-list").innerHTML = ps.length ? ps.map(function (p) {
            var prev = p.kind === "ffx" ? "Native animation preset (.ffx). Applied at the playhead to each selected layer." : (p.visibleChanges ? [].concat(p.visibleChanges).join("; ") : (p.steps || []).map(function (s) { return s.cmd.replace("effect.add", "add " + ((s.args || {}).displayName || (s.args || {}).matchName || "")).replace("layer.setProps", "set " + Object.keys((s.args || {}).props || {}).join(", ")); }).join(" → "));
            return "<div class='item'><div class='t'><b title='" + esc(p.name) + "'>" + (p.favorite ? "★ " : "") + esc(p.name) + "</b><span class='m'>" + (p.kind === "ffx" ? ".ffx" : (p.steps || []).length + " step" + ((p.steps || []).length === 1 ? "" : "s")) + "</span></div><div class='m'>" + (p.tags || []).map(function (t) { return "<span class='tag'>" + esc(t) + "</span>"; }).join("") + esc(prev) + "</div><div class='a'><button class='primary' data-pa='" + esc(p.id) + "'>Apply</button>" + (p.starter ? "<button data-pc='" + esc(p.id) + "' title='Copy into my presets to edit'>Copy to mine</button>" : "<button data-pf='" + esc(p.id) + "'>" + (p.favorite ? "Unfavourite" : "Favourite") + "</button><button data-pe='" + esc(p.id) + "'>Edit</button><button data-pd='" + esc(p.id) + "' class='danger'>Delete</button>") + "</div></div>";
        }).join("") : "<div class='empty'>" + (allPresets().length ? "No preset matches that filter." : "Nothing of your own yet. Import an .ffx, make a recipe, or use “Copy to mine” on any look.") + "</div>";
    }
    P.renderPresets = renderPresets;
    P.copyLookToMine = function (look) { // a built-in look becomes an editable personal recipe
        lib.presets.push({ id: "p" + Date.now().toString(36), name: look.name + " (mine)", kind: "recipe", steps: JSON.parse(JSON.stringify(look.steps)), tags: (look.intents || []).slice(0, 3), requires: look.requires, created: Date.now(), updated: Date.now() });
        saveLib(); renderPresets(); var d = $("preset-list").closest("details"); if (d) d.open = true; P.status("Copied to My presets: edit its values there", "ok");
    };
    function openEditor(p) { editing = p || null; $("preset-editor").hidden = false; $("pe-name").value = p ? p.name : ""; $("pe-tags").value = p ? (p.tags || []).join(", ") : ""; $("pe-steps").value = p && p.steps ? JSON.stringify(p.steps, null, 1) : ""; $("pe-steps").hidden = !!(p && p.kind === "ffx"); $("pe-name").focus(); }
    P.initPresets = function () {
        loadLib(); renderPresets();
        $("preset-filter").addEventListener("input", renderPresets);
        on("preset-fav", function () { favOnly = !favOnly; $("preset-fav").setAttribute("aria-pressed", String(favOnly)); renderPresets(); });
        $("preset-list").addEventListener("click", function (e) {
            var b = e.target, id; if (b.tagName !== "BUTTON") return;
            if ((id = b.getAttribute("data-pa"))) { var p = findPreset(id); P.refreshCtx().then(function () { var why = AEWRegistry.unavailable(AEWRegistry.byId["preset.apply"], P.ctx); if (why) { P.status("Apply preset: " + why, "warn"); return; } applyPreset(p).then(function (r) { P.status(r.ok ? "Applied “" + p.name + "” · Ctrl+Z undoes it" : r.error + (r.hint ? " — " + r.hint : "") + (r.rolledBack ? " (rolled back)" : ""), r.ok ? "ok" : (r.code === "precondition" ? "warn" : "bad")); }); }); }
            else if ((id = b.getAttribute("data-pf"))) { lib.presets.forEach(function (p) { if (p.id === id) p.favorite = !p.favorite; }); saveLib(); renderPresets(); }
            else if ((id = b.getAttribute("data-pe"))) openEditor(lib.presets.filter(function (p) { return p.id === id; })[0]);
            else if ((id = b.getAttribute("data-pc"))) { var s = findPreset(id); lib.presets.push({ id: "p" + Date.now().toString(36), name: s.name + " (mine)", kind: "recipe", steps: JSON.parse(JSON.stringify(s.steps)), tags: (s.tags || []).filter(function (t) { return t !== "starter"; }), created: Date.now(), updated: Date.now() }); saveLib(); renderPresets(); }
            else if ((id = b.getAttribute("data-pd"))) { if (b.textContent !== "Really delete?") { b.textContent = "Really delete?"; return; } lib.presets = lib.presets.filter(function (p) { if (p.id === id && p.kind === "ffx") { try { fs.unlinkSync(p.path); } catch (er) {} } return p.id !== id; }); saveLib(); renderPresets(); }
        });
        on("preset-new-recipe", function () { openEditor(null); });
        on("pe-cancel", function () { $("preset-editor").hidden = true; });
        on("pe-save", function () {
            var name = $("pe-name").value.trim(), tags = $("pe-tags").value.split(",").map(function (t) { return t.trim(); }).filter(Boolean), steps = null;
            if (!name) { P.status("Give the preset a name", "warn"); return; }
            if (!(editing && editing.kind === "ffx")) {
                try { steps = JSON.parse($("pe-steps").value); } catch (e) { P.status("Steps are not valid JSON: " + e.message, "bad"); return; }
                if (!Array.isArray(steps) || !steps.length || steps.some(function (s) { return !s || typeof s.cmd !== "string"; })) { P.status("Steps must be a list of {cmd, args}", "bad"); return; }
            }
            if (editing) { editing.name = name; editing.tags = tags; if (steps) editing.steps = steps; editing.updated = Date.now(); }
            else lib.presets.push({ id: "p" + Date.now().toString(36), name: name, kind: "recipe", steps: steps, tags: tags, created: Date.now(), updated: Date.now() });
            saveLib(); $("preset-editor").hidden = true; renderPresets(); P.status("Preset saved", "ok");
        });
        on("preset-import-ffx", function () {
            var r = window.cep.fs.showOpenDialog(true, false, "Import animation presets", "", ["ffx"]); if (r.err || !r.data.length) return;
            r.data.forEach(function (src) { var id = "p" + Date.now().toString(36) + Math.floor(Math.random() * 1e3), dst = P.dataPath("presets", "ffx", id + ".ffx"); fs.copyFileSync(src, dst); lib.presets.push({ id: id, name: path.basename(src, ".ffx"), kind: "ffx", path: dst, tags: [], created: Date.now(), updated: Date.now() }); });
            saveLib(); renderPresets(); P.status("Imported " + r.data.length + " preset(s)", "ok");
        });
        on("preset-save-native", function () { P.run("preset.saveNativeDialog", {}).then(function (r) { if (r.ok) P.out("preset-out", "After Effects' Save dialog is open. Save the .ffx anywhere, then use <b>Import .ffx</b> to add it here. (AE 2020 does not let scripts write .ffx files directly.)"); }); });
        on("preset-export", function () {
            var r = window.cep.fs.showSaveDialogEx("Export preset library", "", ["json"], "ae-workbench-presets.json"); if (r.err || !r.data) return;
            var bundle = { schema: 2, exported: new Date().toISOString(), presets: lib.presets.map(function (p) { var q = Object.assign({}, p); if (p.kind === "ffx") { q.ffxBase64 = fs.readFileSync(p.path).toString("base64"); delete q.path; } return q; }) };
            fs.writeFileSync(r.data, JSON.stringify(bundle)); P.status("Exported " + bundle.presets.length + " presets", "ok");
        });
        on("preset-import", function () {
            var r = window.cep.fs.showOpenDialog(false, false, "Import preset library", "", ["json"]); if (r.err || !r.data.length) return;
            var b; try { b = migrateLib(JSON.parse(fs.readFileSync(r.data[0], "utf8"))); } catch (e) { P.status("That file is not a preset library: " + e.message, "bad"); return; }
            var n = 0; (b.presets || []).forEach(function (p) { if (!p || !p.name || (p.kind !== "ffx" && !Array.isArray(p.steps))) return; var q = Object.assign({}, p, { id: "p" + Date.now().toString(36) + (n++) }); if (p.kind === "ffx") { if (!p.ffxBase64) return; q.path = P.dataPath("presets", "ffx", q.id + ".ffx"); fs.writeFileSync(q.path, Buffer.from(p.ffxBase64, "base64")); delete q.ffxBase64; } lib.presets.push(q); });
            saveLib(); renderPresets(); P.status("Imported " + n + " presets", "ok");
        });
    };

    // ================= Motion
    var cadResult = null;
    P.initMotion = function () {
        on("keys-analyze", function () {
            P.run("keys.analyze", {}).then(function (r) {
                $("keys-reduce").disabled = !(r.ok && r.result.removableTotal > 0);
                if (!r.ok) { P.out("keys-out", ""); return; }
                P.out("keys-out", "<div class='" + (r.result.removableTotal ? "ok" : "hint") + "'>" + r.result.removableTotal + " key(s) can be removed with no change to the curve.</div>" + r.result.properties.map(function (p) { var why = Object.keys(p.protectedReasons).map(function (k) { return p.protectedReasons[k] + " " + k; }).join(", "); return "<div class='item'><div class='t'><b>" + esc(p.layer + " · " + p.property) + "</b><span class='m'>" + p.removable + " of " + p.keys + "</span></div><div class='m'>Kept: " + esc(why) + "</div></div>"; }).join("") + "<div class='hint'>" + esc(r.result.rule) + "</div>");
            });
        });
        on("keys-reduce", function () { P.run("keys.reduce", {}).then(function (r) { $("keys-reduce").disabled = true; if (r.ok) P.out("keys-out", "<span class='ok'>Removed " + r.result.removed + " keys.</span> Curves re-sampled at every half frame: largest difference " + r.result.maxDeviation.toExponential(1) + ". Ctrl+Z restores them."); }); });
        on("cad-analyze", function () {
            P.refreshCtx().then(function () {
                var L = P.ctx && P.ctx.layers.length === 1 ? P.ctx.layers[0] : null;
                if (!L || !L.sourcePath || !L.hasVideo) { P.status("Select one footage layer (a video file)", "warn"); return; }
                var jd = P.jobDir("cadence"), outFile = path.join(jd, "cadence.json");
                P.out("cad-out", "Decoding and comparing frames…");
                P.runJob({ label: "Cadence check", exe: P.python(".venv-cadence"), args: [path.join(P.ROOT, "worker", "cadence", "cadence.py"), L.sourcePath, "--out", outFile] }).then(function (r) {
                    var d = P.readJson(outFile, null);
                    if (!d) { P.out("cad-out", "<span class='bad'>" + esc(r.error || "Cadence check failed") + "</span>"); return; }
                    cadResult = { d: d, layerIndex: L.index, source: L.sourcePath };
                    var s = d.summary, shots = d.shots.map(function (sh) { return "frames " + sh.start + "–" + sh.end + ": " + sh.frame_cadence.replace(/_/g, " ") + " (regularity " + sh.regularity + ")"; });
                    var pull = d.shots.length === 1 && d.shots[0].frame_cadence === "pulldown_3_2" && d.shots[0].regularity >= 0.9 && s.automatic_changes > 0;
                    $("cad-apply").disabled = !pull;
                    P.out("cad-out", "<div>" + d.frames_decoded + " frames · " + esc(d.stream.avg_frame_rate) + " fps" + (d.vfr.is_vfr ? " · <span class='warn'>variable frame rate</span>" : "") + "</div>" + P.list(shots) + "<div>Exact repeats: " + s.exact_repeats.length + " · near-duplicates: " + s.near_duplicates.length + " · held under camera move: " + s.held_under_camera_move.length + " · protected holds: " + s.protected.length + " · cuts: " + d.cuts.length + " · flashes: " + d.flashes.length + "</div>" + (pull ? "<div class='ok'>Regular repeated-frame pattern: an even-cadence copy is safe to create (" + s.automatic_changes + " repeats dropped, original layer and audio kept).</div>" : "<div class='hint'>No automatic change is offered for this clip. Intentional holds (animation on twos/threes, freezes, stills) are left alone.</div>") + warnList("Notes:", d.warnings));
                });
            });
        });
        on("cad-apply", function () {
            if (!cadResult) return;
            var d = cadResult.d, keep = d.proposed_mapping.frames.map(function (f) { return f.src; }), fr = d.stream.avg_frame_rate.split("/");
            P.run("cadence.apply", { layerIndex: cadResult.layerIndex, keepFrames: keep, sourceFps: Number(fr[0]) / Number(fr[1] || 1) }).then(function (r) { if (r.ok) { $("cad-apply").disabled = true; P.out("cad-out", "<span class='ok'>Created “" + esc(r.result.layer) + "”</span>: " + r.result.uniqueFrames + " unique frames spread evenly over " + r.result.duration.toFixed(2) + " s. Original " + esc(r.result.original) + "."); } });
        });
        on("retime-compare", function () { P.run("retime.compare", {}).then(function (r) { if (r.ok) P.out("motion-out", "<span class='ok'>Opened “" + esc(r.result.comp) + "”.</span> Press Space to loop " + (r.result.loop[1] - r.result.loop[0]).toFixed(1) + " s." + P.list(r.result.variants.map(function (v) { return v.label + (v.note ? " — " + v.note : ""); })) + "<div class='hint'>Interpolated frames can warp at cuts, fast crossings, thin lines and flashes. Keep “No interpolation” for shots where they do.</div>"); }); });
        on("preview-diag", function () {
            P.run("preview.diagnose", {}).then(function (r) {
                if (!r.ok) return; var x = r.result, s = P.lastSample;
                var sys = s ? ["RAM available " + P.fmtBytes(s.mem.available) + " of " + P.fmtBytes(s.mem.total) + (s.mem.available < 2.5e9 ? "  ← low: previews will be short and may stutter" : ""), "CPU " + s.cpu.time.toFixed(0) + "% · GPU " + s.gpu.util.toFixed(0) + "%"] : ["System monitor is paused"];
                P.out("motion-out", "<div>Preview settings for “" + esc(x.comp) + "”</div>" + P.list(x.facts) + warnList("Likely to make playback (not the render) choppy:", x.flags) + P.list(sys) + "<div class='hint'>A change that only dirties the preview cache (green bar turns blue/grey) costs a re-preview, not a new final render. Final renders are unaffected by preview resolution, skipped frames or cache state.</div>");
            });
        });
    };

    // ================= Folder workspaces
    var FOLD = P.dataPath("folders.json"), folders, fEditing = null;
    function saveFolders() { P.writeJson(FOLD, folders); }
    function renderFolders() {
        $("folder-sets").innerHTML = folders.sets.length ? folders.sets.map(function (s, i) {
            return "<div class='item'><div class='t'><b>" + esc(s.name) + "</b><span class='m'>" + s.paths.length + " folder" + (s.paths.length === 1 ? "" : "s") + "</span></div><div class='m'>" + esc(s.paths.map(function (p) { return path.basename(p) || p; }).join(" · ")) + "</div><div class='a'><button class='primary' data-fo='" + i + "'>Open</button><button data-fe='" + i + "'>Edit</button><button data-fu='" + i + "' title='Move up'" + (i === 0 ? " disabled" : "") + ">↑</button></div></div>";
        }).join("") : "<div class='empty'>No folder sets yet. Make one with your regular folders and open them all as tabs in one click.</div>";
    }
    function openSet(s) {
        if (!s || !s.paths.length) return Promise.resolve({ ok: false, code: "precondition", error: "That folder set is empty" });
        var pf = P.dataPath("cache", "folder-paths.json"); fs.writeFileSync(pf, JSON.stringify(s.paths), "utf8");
        var args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(P.ROOT, "tools", "Open-FolderWorkspace.ps1"), "-PathsFile", pf, "-StatePath", P.dataPath("cache", "folder-workspace-" + slug(s.name) + ".json")];
        if ($("folder-windows").checked) args.push("-Mode", "Windows");
        P.status("Opening " + s.name + "…");
        return P.exec("powershell.exe", args, 60000).then(function (r) {
            var j = null; try { j = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))); } catch (e) {}
            if (!j) { P.status("Explorer did not report back: " + (r.error || r.stderr).slice(0, 160), "bad"); return { ok: false, error: r.error || "no result" }; }
            var okk = j.ok === true, n = (j.tabs || []).length || (j.opened || []).length;
            P.status(s.name + ": " + (okk ? (j.reused ? "workspace reused, " : "") + n + (j.mode === "Tabs" ? " tabs in one window" : " windows") : (j.error || "failed")), okk ? "ok" : "warn");
            P.out("folder-out", "<div class='" + (okk ? "ok" : "warn") + "'>" + (j.mode === "Tabs" ? "Tabs in one Explorer window" : "Fallback: separate windows") + (j.reused ? " · reused the open workspace" : "") + (j.mode === "Tabs" ? (j.orderVerified ? " · order verified" : " · order not verified") : "") + (j.error ? " · " + esc(j.error) : "") + "</div>" + P.list((j.tabs && j.tabs.length ? j.tabs : (j.opened || [])).map(function (t) { return (typeof t === "string" ? t : (t.path || t.name || JSON.stringify(t))); })) + warnList("Skipped:", (j.skipped || []).map(function (k) { return (k.path || k) + (k.reason ? " — " + k.reason : ""); })) + (!okk && j.mode === "Tabs" ? "<div class='hint'>If tabs keep failing, tick the fallback box to open separate windows.</div>" : ""));
            return { ok: okk, result: j };
        });
    }
    P.panelCommands["folders.open"] = function (a) { var s = folders.sets.filter(function (x) { return !a.set || x.name.toLowerCase() === a.set.toLowerCase(); })[0]; if (!s) { P.setTab("folders"); return { ok: false, code: "precondition", error: "Make a folder set first" }; } return openSet(s); };
    function editSet(s) { fEditing = s; $("folder-editor").hidden = false; $("fe-name").value = s ? s.name : ""; $("fe-paths").value = s ? s.paths.join("\n") : ""; $("fe-delete").hidden = !s; $("fe-name").focus(); }
    P.initFolders = function () {
        folders = P.readJson(FOLD, { schema: 1, sets: [] }); renderFolders();
        $("folder-windows").checked = !!P.settings.opts.folderWindows; $("folder-windows").addEventListener("change", function () { P.settings.opts.folderWindows = $("folder-windows").checked; P.save(); });
        $("folder-sets").addEventListener("click", function (e) {
            var b = e.target; if (b.tagName !== "BUTTON") return; var i;
            if ((i = b.getAttribute("data-fo")) !== null) openSet(folders.sets[+i]);
            else if ((i = b.getAttribute("data-fe")) !== null) editSet(folders.sets[+i]);
            else if ((i = b.getAttribute("data-fu")) !== null) { i = +i; var t = folders.sets[i - 1]; folders.sets[i - 1] = folders.sets[i]; folders.sets[i] = t; saveFolders(); renderFolders(); }
        });
        on("folder-new", function () { editSet(null); });
        on("fe-cancel", function () { $("folder-editor").hidden = true; });
        on("fe-browse", function () { var r = window.cep.fs.showOpenDialog(true, true, "Add folders", ""); if (!r.err && r.data.length) $("fe-paths").value = ($("fe-paths").value.trim() ? $("fe-paths").value.trim() + "\n" : "") + r.data.map(function (p) { return p.replace(/\//g, "\\"); }).join("\n"); });
        on("fe-save", function () {
            var name = $("fe-name").value.trim(), paths = $("fe-paths").value.split(/\r?\n/).map(function (p) { return p.trim().replace(/^"|"$/g, ""); }).filter(Boolean);
            if (!name) { P.status("Give the set a name", "warn"); return; }
            if (fEditing) { fEditing.name = name; fEditing.paths = paths; } else folders.sets.push({ id: "f" + Date.now().toString(36), name: name, paths: paths });
            saveFolders(); $("folder-editor").hidden = true; renderFolders(); P.status("Folder set saved", "ok");
        });
        on("fe-delete", function () { if ($("fe-delete").textContent !== "Really delete?") { $("fe-delete").textContent = "Really delete?"; return; } $("fe-delete").textContent = "Delete"; folders.sets = folders.sets.filter(function (s) { return s !== fEditing; }); saveFolders(); $("folder-editor").hidden = true; renderFolders(); });
    };
})(AEWP);

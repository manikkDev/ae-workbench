// v2 project tools: organise root items into folders, remove unused footage, incremental save, reveal path, remove/copy effects.
(function () {
    function kindOf(it) {
        if (it instanceof CompItem) return it.usedIn.length ? "Precomps" : "Comps";
        if (!(it instanceof FootageItem)) return "";
        var ms = it.mainSource;
        if (ms instanceof SolidSource) return "Solids";
        if (ms instanceof PlaceholderSource) return "Footage";
        if (it.hasVideo && ms.isStill) return "Images";
        if (it.hasVideo) return "Footage";
        if (it.hasAudio) return "Audio";
        return "Footage";
    }
    AEW.def("project.organize", { label: "Organise project", mutates: true, run: function () {
        var root = app.project.rootFolder, moves = [], counts = {}, folders = {}, created = [], i, it, k;
        for (i = 1; i <= app.project.numItems; i++) {
            it = app.project.item(i);
            if (it instanceof FolderItem || it.parentFolder.id !== root.id) continue;
            k = kindOf(it); if (k) moves.push([it, k]);
        }
        if (!moves.length) AEW.fail("Nothing to organise: every item is already in a folder");
        for (i = 1; i <= app.project.numItems; i++) { it = app.project.item(i); if (it instanceof FolderItem && it.parentFolder.id === root.id && !folders[it.name]) folders[it.name] = it; }
        AEW.touch();
        for (i = 0; i < moves.length; i++) {
            k = moves[i][1];
            if (!folders[k]) { folders[k] = app.project.items.addFolder(k); created.push(k); }
            moves[i][0].parentFolder = folders[k];
            counts[k] = (counts[k] || 0) + 1;
        }
        return { moved: moves.length, counts: counts, foldersCreated: created };
    } });

    AEW.def("project.removeUnused", { label: "Remove unused footage", mutates: true, run: function (a) {
        var dry = a.dryRun !== false, list = [], items = [], i, it;
        for (i = 1; i <= app.project.numItems; i++) {
            it = app.project.item(i);
            if (it instanceof FootageItem && it.usedIn.length === 0) { items.push(it); list.push({ id: it.id, name: it.name, kind: kindOf(it) }); }
        }
        if (dry) return { dryRun: true, unused: list, removed: 0 };
        if (!items.length) AEW.fail("No unused footage");
        AEW.touch();
        for (i = 0; i < items.length; i++) items[i].remove();
        return { dryRun: false, unused: list, removed: items.length, note: "Expressions that name footage directly are not detected as uses." };
    } });

    // Save As name_v002.aep (next free number). Not an undo step: saving is outside AE's undo history.
    AEW.def("project.saveIncrement", { label: "Save incremental", run: function () {
        var pf = app.project.file;
        if (!pf) AEW.fail("The project has never been saved", "Save it once with File > Save As");
        var m = /^(.*?)([_ -]?)v(\d+)\.aep$/i.exec(pf.name), base, n, width, sep;
        if (m) { base = m[1]; sep = m[2]; n = parseInt(m[3], 10) + 1; width = m[3].length; } else { base = pf.name.replace(/\.aep$/i, ""); sep = "_"; n = 2; width = 3; }
        var f;
        for (;;) { var s = String(n); while (s.length < width) s = "0" + s; f = new File(pf.parent.fsName + "/" + base + sep + "v" + s + ".aep"); if (!f.exists) break; n++; }
        app.project.save(f);
        return { path: app.project.file.fsName, from: pf.fsName };
    } });

    AEW.def("project.reveal", { label: "Reveal file", run: function () {
        var c = AEW.comp(), i, f = null, kind = "";
        if (c) { var sl = AEW.sel(c); for (i = 0; i < sl.length && !f; i++) { try { if (sl[i].source.mainSource.file) { f = sl[i].source.mainSource.file; kind = "footage"; } } catch (e) {} } }
        if (!f) { var ps = app.project.selection; for (i = 0; i < ps.length && !f; i++) { try { if (ps[i].mainSource.file) { f = ps[i].mainSource.file; kind = "footage"; } } catch (e2) {} } }
        if (!f && app.project.file) { f = app.project.file; kind = "project"; }
        if (!f) AEW.fail("Nothing to reveal: no footage file selected and the project is unsaved");
        return { path: f.fsName, kind: kind, exists: f.exists };
    } });

    AEW.def("fx.removeAll", { label: "Remove all effects", mutates: true, run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), todo = [], skipped = [], out = [], i;
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) {
            var par = sl[i].property("ADBE Effect Parade"), w = sl[i].locked ? "locked" : (!par || !par.numProperties ? "no effects" : "");
            if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]);
        }
        if (!todo.length) AEW.fail("No effects to remove: " + skipped[0].why);
        AEW.touch();
        for (i = 0; i < todo.length; i++) { var p = todo[i].property("ADBE Effect Parade"), n = p.numProperties; while (p.numProperties) p.property(p.numProperties).remove(); out.push({ layer: todo[i].name, effects: n }); }
        return { removed: out, skipped: skipped };
    } });

    // Effects of the topmost selected layer onto the other selected layers: values, keyframes (with eases) and expressions.
    function copyProp(s, d, notes, path) {
        var t = s.propertyValueType, k;
        if (t === PropertyValueType.NO_VALUE) return;
        if (t === PropertyValueType.CUSTOM_VALUE) { if (s.isModified) notes[path + s.name + " (custom data, not scriptable)"] = 1; return; }
        if (!s.isModified && !s.numKeys && !s.expression) return; // default value: nothing to copy
        try {
            if (s.numKeys) {
                var data = []; for (k = 1; k <= s.numKeys; k++) data.push(AEW.keyGet(s, k));
                for (k = 0; k < data.length; k++) d.setValueAtTime(data[k].t, data[k].v);
                for (k = 0; k < data.length; k++) { data[k].sel = false; AEW.keyAttr(d, d.nearestKeyIndex(data[k].t), data[k]); }
            } else d.setValue(s.value);
            if (s.expression) { d.expression = s.expression; d.expressionEnabled = s.expressionEnabled; }
        } catch (e) { notes[path + s.name + ": " + String(e.message || e)] = 1; }
    }
    function copyGroup(s, d, notes, path) {
        var i;
        for (i = 1; i <= s.numProperties; i++) {
            var sp = s.property(i), dp = d.property(i);
            if (!dp || dp.matchName !== sp.matchName) continue;
            if (sp.propertyType === PropertyType.PROPERTY) copyProp(sp, dp, notes, path); else copyGroup(sp, dp, notes, path + sp.name + " > ");
        }
    }
    AEW.def("fx.copyTo", { label: "Copy effects to layers", mutates: true, run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), todo = [], skipped = [], out = [], notes = {}, i, k;
        if (sl.length < 2) AEW.fail("Select the source layer (topmost) and one or more target layers");
        var src = sl[0], sp = src.property("ADBE Effect Parade");
        if (!sp || !sp.numProperties) AEW.fail("The topmost selected layer '" + src.name + "' has no effects");
        for (i = 1; i < sl.length; i++) {
            var par = sl[i].property("ADBE Effect Parade"), w = sl[i].locked ? "locked" : (!par ? "cannot take effects" : "");
            if (!w) for (k = 1; k <= sp.numProperties; k++) if (!par.canAddProperty(sp.property(k).matchName)) { w = "cannot take " + sp.property(k).name; break; }
            if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]);
        }
        if (!todo.length) AEW.fail("No target layer can take the effects: " + skipped[0].why);
        AEW.touch();
        for (i = 0; i < todo.length; i++) {
            var tp = todo[i].property("ADBE Effect Parade");
            for (k = 1; k <= sp.numProperties; k++) {
                var se = sp.property(k), de = tp.addProperty(se.matchName);
                de.name = se.name;
                copyGroup(se, de, notes, se.name + " > ");
                de.enabled = se.enabled;
            }
            out.push({ layer: todo[i].name, effects: sp.numProperties });
        }
        var nl = [], n; for (n in notes) if (notes.hasOwnProperty(n)) nl.push(n);
        return { source: src.name, copied: out, notes: nl, skipped: skipped };
    } });
})();

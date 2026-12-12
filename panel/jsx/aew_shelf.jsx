// Cross-project shelf. Capture never edits the source project: it copies the saved .aep beside a manifest
// (plus media in portable mode). Paste imports that copy, keeps only what the chosen roots need, relinks, and reports.
(function () {
    function readJson(f) { f.encoding = "UTF-8"; if (!f.open("r")) throw new Error("Cannot read " + f.fsName); var s = f.read(); f.close(); return JSON.parse(s); }
    function writeJson(f, o) { f.encoding = "UTF-8"; if (!f.open("w")) throw new Error("Cannot write " + f.fsName + " (disk full or read-only?)"); var ok = f.write(JSON.stringify(o, null, 1)); f.close(); if (!ok) throw new Error("Write failed: " + f.fsName); }
    function isSeq(fi) { try { return !fi.mainSource.isStill && /\.(png|jpe?g|tga|tiff?|exr|dpx|bmp|psd)$/i.test(fi.mainSource.file.name); } catch (e) { return false; } }
    function seqFiles(file) { // every frame of the sequence the first file belongs to
        var m = /^(.*?)(\d+)(\.[^.]+)$/.exec(decodeURI(file.name));
        if (!m) return [file];
        var all = file.parent.getFiles(function (f) { if (!(f instanceof File)) return false; var n = /^(.*?)(\d+)(\.[^.]+)$/.exec(decodeURI(f.name)); return n && n[1] === m[1] && n[3].toLowerCase() === m[3].toLowerCase(); });
        return all.length ? all : [file];
    }
    function footageEntry(fi) {
        var ms = fi.mainSource, e = { id: fi.id, name: fi.name, kind: "footage", path: null, missing: !!fi.footageMissing, sequence: false, proxy: null, rel: null };
        if (ms instanceof SolidSource) { e.kind = "solid"; return e; }
        if (ms instanceof PlaceholderSource) { e.kind = "placeholder"; return e; }
        if (ms.file) { e.path = ms.file.fsName; e.sequence = isSeq(fi); }
        e.interp = { fps: ms.conformFrameRate, nativeFps: ms.nativeFrameRate, alphaMode: String(ms.alphaMode), hasAlpha: ms.hasAlpha, loop: ms.loop, fieldSeparation: String(ms.fieldSeparationType) };
        if (fi.useProxy && fi.proxySource && fi.proxySource.file) e.proxy = fi.proxySource.file.fsName;
        return e;
    }

    AEW.def("shelf.capture", { label: "Copy to Shelf", run: function (a) {
        var pf = app.project.file;
        if (!pf) AEW.fail("This project has never been saved", "Save the project once, then copy to the shelf");
        // Project.dirty does not exist in AE 17.5x40, so unsaved edits cannot be detected: the caller chooses.
        var savedNow = false;
        if (a.saveFirst) { app.project.save(); savedNow = true; }
        var mode = (a.mode === "layers" || a.mode === "timeline") ? a.mode : "comps", roots, layerIdx = [], comp = AEW.comp(), i;
        if (mode !== "comps") { // layers: the selection; timeline: every layer of the open comp, selected or not
            if (!comp) AEW.fail("No active composition", "Open the comp that holds the layers");
            var sl = [];
            if (mode === "layers") sl = AEW.sel(comp); else for (i = 1; i <= comp.numLayers; i++) sl.push(comp.layer(i));
            if (!sl.length) AEW.fail(mode === "layers" ? "Nothing selected" : "The comp has no layers", mode === "layers" ? "Select the layers to copy" : "");
            for (i = 0; i < sl.length; i++) layerIdx.push({ index: sl[i].index, name: sl[i].name, inPoint: sl[i].inPoint, parent: sl[i].parent ? sl[i].parent.index : 0 });
            roots = [comp];
        } else roots = AEW.rootComps(a);
        var g = AEW.graph(roots, {}), dest = new Folder(a.dest), tmp = new Folder(a.dest + ".partial");
        if (dest.exists) AEW.fail("A shelf item already exists at " + dest.fsName);
        if (tmp.exists) { var old = tmp.getFiles(); for (i = 0; i < old.length; i++) if (old[i] instanceof File) old[i].remove(); }
        if (!tmp.create()) throw new Error("Cannot create " + tmp.fsName);
        var m = { schema: 1, name: a.name || roots[0].name, created: (new Date()).toUTCString(), aeVersion: app.version, mode: mode, portable: !!a.portable,
                  sourceProject: pf.fsName, snapshot: savedNow ? "saved just before copy" : "last saved version (unsaved edits are not included)", roots: [], layers: layerIdx, comps: [], footage: [], fonts: [], effects: [], unresolved: g.unresolved, bytes: 0 };
        for (i = 0; i < roots.length; i++) m.roots.push({ name: roots[i].name, numLayers: roots[i].numLayers, width: roots[i].width, height: roots[i].height, frameRate: roots[i].frameRate, duration: roots[i].duration });
        for (i = 0; i < g.comps.length; i++) m.comps.push({ name: g.comps[i].name, expressionOnly: !!g.exprOnly[g.comps[i].id], frameRate: g.comps[i].frameRate, width: g.comps[i].width, height: g.comps[i].height });
        var k; for (k in g.fonts) if (g.fonts.hasOwnProperty(k)) m.fonts.push(k);
        for (k in g.effects) if (g.effects.hasOwnProperty(k)) m.effects.push({ matchName: k, name: g.effects[k] });
        if (!pf.copy(tmp.fsName + "/project.aep")) throw new Error("Could not copy the project file (disk full?)");
        m.bytes += pf.length;
        var media = new Folder(tmp.fsName + "/media");
        for (i = 0; i < g.footage.length; i++) {
            var e = footageEntry(g.footage[i]);
            if (a.portable && e.path && !e.missing) { // media is the editor's own; fonts and plug-ins are never bundled
                if (!media.exists) media.create();
                var src = new File(e.path), files = e.sequence ? seqFiles(src) : [src], sub = new Folder(media.fsName + "/" + i), fx;
                sub.create();
                for (fx = 0; fx < files.length; fx++) { if (!files[fx].copy(sub.fsName + "/" + decodeURI(files[fx].name))) throw new Error("Could not copy " + files[fx].fsName + " (disk full?)"); m.bytes += files[fx].length; }
                e.rel = "media/" + i + "/" + decodeURI(src.name);
            }
            m.footage.push(e);
        }
        writeJson(new File(tmp.fsName + "/manifest.json"), m);
        if (!tmp.rename(dest.name)) throw new Error("Could not finalise the shelf item"); // staged: only a complete package gets its final name
        return m;
    } });

    function installedEffects() { var o = {}, e = app.effects, i; for (i = 0; i < e.length; i++) o[e[i].matchName] = 1; return o; }

    AEW.def("shelf.check", { label: "Check shelf item", run: function (a) {
        var dir = new Folder(a.pkg), mf = new File(dir.fsName + "/manifest.json");
        if (!mf.exists || !(new File(dir.fsName + "/project.aep")).exists) AEW.fail("Shelf package is incomplete or was moved: " + dir.fsName, "Remove it from the shelf or restore the folder");
        var m = readJson(mf), fx = installedEffects(), i, layerMode = m.mode === "layers" || (m.mode === "timeline" && !a.asNewComp);
        var rep = { name: m.name, mode: m.mode, portable: m.portable, missingEffects: [], missingMedia: [], fonts: m.fonts, nameCollisions: [], differences: [], unresolved: m.unresolved || [], canPaste: true, needsComp: layerMode };
        for (i = 0; i < m.effects.length; i++) if (!fx[m.effects[i].matchName]) rep.missingEffects.push(m.effects[i].name);
        for (i = 0; i < m.footage.length; i++) {
            var e = m.footage[i]; if (!e.path) continue;
            var local = e.rel ? new File(dir.fsName + "/" + e.rel) : null;
            if (!(local && local.exists) && !(new File(e.path)).exists) rep.missingMedia.push({ name: e.name, path: e.path });
        }
        var names = AEW.compsByName();
        for (i = 0; i < m.comps.length; i++) if (names[m.comps[i].name]) rep.nameCollisions.push(m.comps[i].name);
        var comp = AEW.comp();
        if (comp && m.roots.length) {
            if (Math.abs(comp.frameRate - m.roots[0].frameRate) > 0.001) rep.differences.push("Frame rate " + m.roots[0].frameRate + " vs this comp " + comp.frameRate);
            if (comp.width !== m.roots[0].width || comp.height !== m.roots[0].height) rep.differences.push("Size " + m.roots[0].width + "x" + m.roots[0].height + " vs this comp " + comp.width + "x" + comp.height);
        }
        if (layerMode && !comp) { rep.canPaste = false; rep.why = "Open a comp to paste layers into"; }
        return rep;
    } });

    // Importing a project inside an undo group makes AE 17.5 raise "Undo group mismatch", so the import is its own
    // step and the rest (prune, relink, rename, layer copy) is one group. On failure everything imported is removed.
    AEW.def("shelf.paste", { label: "Paste from Shelf", run: function (a) {
        var st = { folder: null, grouped: false };
        try { return pasteImpl(a, st); }
        catch (e) {
            if (st.grouped) { try { app.endUndoGroup(); } catch (e1) {} if (AEW._mutated) { try { app.executeCommand(16); } catch (e2) {} } }
            if (st.folder) { try { st.folder.remove(); } catch (e3) {} }
            throw e;
        }
    } });
    function pasteImpl(a, st) {
        var dir = new Folder(a.pkg), mf = new File(dir.fsName + "/manifest.json"), aep = new File(dir.fsName + "/project.aep");
        if (!mf.exists || !aep.exists) AEW.fail("Shelf package is incomplete or was moved: " + dir.fsName);
        var m = readJson(mf), target = AEW.comp(), i, k;
        // timeline packages paste their layers into the open comp, or (asNewComp) keep the source comp with its settings
        var layerMode = m.mode === "layers" || (m.mode === "timeline" && !a.asNewComp);
        if (layerMode && !target) AEW.fail("No active composition", "Open the comp to paste the layers into");
        var before = AEW.compsByName();
        var folder;
        // Without the original media AE raises a modal "files are missing" warning during import, which would block
        // the panel. Suppress it: missing media is relinked to the package below and anything still offline is reported.
        app.beginSuppressDialogs();
        try { folder = app.project.importFile(new ImportOptions(aep)); } finally { app.endSuppressDialogs(false); }
        st.folder = folder;
        app.beginUndoGroup("AEW: Paste from Shelf"); st.grouped = true; AEW._mutated = false; AEW.touch();
        var inside = {}, items = [];
        for (i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i), p = it.parentFolder, isIn = false;
            while (p && p !== app.project.rootFolder) { if (p === folder) { isIn = true; break; } p = p.parentFolder; }
            if (isIn) { inside[it.id] = true; items.push(it); }
        }
        // find the roots among the imported items by name + shape
        var roots = [], r, c;
        for (r = 0; r < m.roots.length; r++) {
            var best = null;
            for (i = 0; i < items.length; i++) { c = items[i]; if (c instanceof CompItem && c.name === m.roots[r].name) { if (!best || (c.numLayers === m.roots[r].numLayers && c.width === m.roots[r].width)) best = c; } }
            if (!best) throw new Error("Package does not contain '" + m.roots[r].name + "'");
            roots.push(best);
        }
        var minIn = 1e12, ls = [];
        if (layerMode) for (i = 0; i < m.layers.length; i++) { var L = roots[0].layer(m.layers[i].index); if (!L || L.name !== m.layers[i].name) throw new Error("Layer '" + m.layers[i].name + "' not found in the package (was the project saved after selecting it?)"); ls.push(L); if (L.inPoint < minIn) minIn = L.inPoint; }
        var g = AEW.graph(roots, { scope: inside }), keep = {};
        for (i = 0; i < g.comps.length; i++) keep[g.comps[i].id] = true;
        for (i = 0; i < g.footage.length; i++) keep[g.footage[i].id] = true;
        // relink: packaged media first, then the original path; anything else is reported, not hidden
        var relinked = 0, missing = [], viaCopy = [];
        for (i = 0; i < g.footage.length; i++) {
            var fi = g.footage[i]; if (!(fi.mainSource && fi.mainSource.file)) continue;
            var orig = fi.mainSource.file.fsName, ent = null;
            for (k = 0; k < m.footage.length; k++) if (m.footage[k].path === orig) { ent = m.footage[k]; break; }
            var local = (ent && ent.rel) ? new File(dir.fsName + "/" + ent.rel) : null;
            if (local && local.exists) {
                try { if (ent.sequence) fi.replaceWithSequence(local, false); else fi.replace(local); relinked++; }
                catch (eRel) {
                    // Seen in 17.5: after a package folder is moved, AE refuses the exact media file it had indexed at the old
                    // location ("Could not read from source") while a byte-identical copy imports fine. Relink to a fresh copy
                    // inside the package instead of failing the paste.
                    var fresh = new File(local.parent.fsName + "/relinked_" + (new Date()).getTime() + "_" + decodeURI(local.name));
                    try { if (ent.sequence || !local.copy(fresh.fsName)) throw eRel; fi.replace(fresh); relinked++; viaCopy.push(fi.name); }
                    catch (eRel2) { try { if (fresh.exists) fresh.remove(); } catch (eRel3) {} missing.push({ name: fi.name, path: orig, why: String(eRel.message || eRel) }); }
                }
            }
            else if (fi.footageMissing) missing.push({ name: fi.name, path: orig });
        }
        // names that collide with comps already here: rename ours and retarget our own expressions so nothing binds to the wrong comp
        var renamed = [], nameMap = {};
        for (i = 0; i < g.comps.length; i++) if (before[g.comps[i].name]) {
            var nn = AEW.uniqueItemName(g.comps[i].name); nameMap[g.comps[i].name] = nn; renamed.push({ from: g.comps[i].name, to: nn }); g.comps[i].name = nn;
        }
        var exprFixed = renamed.length ? AEW.retargetExpr(g.comps, nameMap) : 0;
        var pasted = [], offset = 0;
        var parentsLost = [];
        if (layerMode) {
            var src = roots[0], at = a.at || (m.mode === "timeline" ? "original" : "playhead");
            offset = (at === "original") ? 0 : target.time - minIn;
            // 17.5: copyToComp refuses a parented layer inside an undo group, so unlink in the (throw-away) donor comp
            // with setParentWithJump (local values kept) and link the copies again afterwards.
            var pos = {}, par = [];
            for (i = 0; i < ls.length; i++) pos[ls[i].index] = i;
            for (i = 0; i < ls.length; i++) {
                par.push(ls[i].parent ? ls[i].parent.index : 0);
                if (par[i]) { if (pos[par[i]] === undefined) parentsLost.push(ls[i].name); if (ls[i].locked) ls[i].locked = false; ls[i].setParentWithJump(null); }
            }
            for (i = 1; i <= target.numLayers; i++) if (target.layer(i).selected) target.layer(i).selected = false; // copyToComp lands above a selected layer
            for (i = ls.length - 1; i >= 0; i--) { // bottom first so the stack order is preserved at the top of the target
                var lk = ls[i].locked; if (lk) ls[i].locked = false;
                ls[i].copyToComp(target);
                var nl = target.layer(1); nl.startTime += offset; pasted.unshift(nl.name);
            }
            for (i = 0; i < ls.length; i++) if (par[i] && pos[par[i]] !== undefined) target.layer(i + 1).setParentWithJump(target.layer(pos[par[i]] + 1));
            delete keep[src.id]; // the donor comp itself is not needed once its layers are copied
            var g2roots = [], sset = {};
            for (i = 1; i <= ls.length; i++) { var s2 = null; try { s2 = target.layer(i).source; } catch (e3) {} if (s2 instanceof CompItem && inside[s2.id] && !sset[s2.id]) { sset[s2.id] = 1; g2roots.push(s2); } }
            keep = {};
            var g2 = AEW.graph(g2roots, { scope: inside });
            for (i = 0; i < g2.comps.length; i++) keep[g2.comps[i].id] = true;
            for (i = 1; i <= ls.length; i++) { var s3 = null; try { s3 = target.layer(i).source; } catch (e4) {} if (s3) keep[s3.id] = true; }
            for (i = 0; i < g2.footage.length; i++) keep[g2.footage[i].id] = true;
            for (i = 1; i <= ls.length; i++) target.layer(i).selected = true;
        }
        var rootIds = []; // read ids before pruning: a removed item throws "Object is invalid"
        for (i = 0; i < roots.length; i++) if (keep[roots[i].id]) rootIds.push(roots[i].id);
        var removed = 0, pass;
        for (i = items.length - 1; i >= 0; i--) if (!(items[i] instanceof FolderItem) && !keep[items[i].id]) { try { items[i].remove(); removed++; } catch (e5) {} }
        for (pass = 0; pass < 6; pass++) for (i = app.project.numItems; i >= 1; i--) { var fo = app.project.item(i); if (fo instanceof FolderItem && fo !== folder && fo.numItems === 0) { var q = fo.parentFolder, isIn2 = false; while (q && q !== app.project.rootFolder) { if (q === folder) { isIn2 = true; break; } q = q.parentFolder; } if (isIn2) fo.remove(); } }
        folder.name = AEW.uniqueItemName("Shelf - " + m.name);
        var itemIds = [], layerInfo = [];
        for (i = 0; i < items.length; i++) { try { if (!(items[i] instanceof FolderItem) && keep[items[i].id]) itemIds.push(items[i].id); } catch (eI) {} } // removed items throw; they are not ours to list
        if (layerMode) for (i = 1; i <= ls.length; i++) { var pl = target.layer(i), ps = null; try { ps = pl.source; } catch (eL) {} layerInfo.push({ name: pl.name, inPoint: pl.inPoint, sourceless: !ps }); }
        app.endUndoGroup(); st.grouped = false;
        return { folder: folder.name, folderId: folder.id, itemIds: itemIds, pastedLayerInfo: layerInfo, targetCompId: (layerMode ? target.id : null), undo: "shelf.removePaste", mode: m.mode, asNewComp: !layerMode && m.mode === "timeline", parentsNotCopied: parentsLost, rootIds: rootIds, pastedLayers: pasted, timeOffset: offset, mediaRelinked: relinked, relinkedViaCopy: viaCopy, missingMedia: missing,
                 renamed: renamed, expressionsRetargeted: exprFixed, prunedItems: removed, unresolved: g.unresolved };
    }
    // AE 17.5 cannot undo a project import (verified: Edit > Undo leaves the imported items in place),
    // so a paste is reversed by its receipt: remove the pasted layers and the imported folder. This step IS undoable.
    AEW.def("shelf.removePaste", { label: "Remove pasted shelf item", mutates: true, run: function (a) {
        // Removes only what the receipt says this paste brought in. Anything of the editor's own that has since been put
        // into the paste folder, or that uses a pasted item, is left alone and reported (review findings M2, m7).
        var folder = app.project.itemByID(a.folderId), i, k, left = [], kept = [], removed = 0, removedItems = 0, own = {}, ids = a.itemIds || [];
        if (!(folder instanceof FolderItem)) AEW.fail("That paste is no longer in the project");
        if (!ids.length) AEW.fail("This paste has no item list (made by an older version)", "Delete its folder by hand in the Project panel");
        for (i = 0; i < ids.length; i++) own[ids[i]] = true;
        var comp = a.targetCompId ? app.project.itemByID(a.targetCompId) : null, info = a.pastedLayerInfo || [], gone = {};
        if (comp instanceof CompItem) {
            for (i = info.length; i >= 1; i--) { // pasted layers sat at the top in this order; a layer is ours only if position, name, in-point and source all still match
                var l = i <= comp.numLayers ? comp.layer(i) : null, s = null, ok = false;
                try { s = l ? l.source : null; } catch (e) {}
                if (l && l.name === info[i - 1].name && Math.abs(l.inPoint - info[i - 1].inPoint) < 1e-4) ok = s ? !!own[s.id] : !!info[i - 1].sourceless;
                if (ok) { AEW.touch(); if (l.locked) l.locked = false; l.remove(); removed++; } else left.push(info[i - 1].name);
            }
        }
        // remove imported items that nothing of the editor's uses; comps first so their footage becomes unused
        for (k = 0; k < 2; k++) for (i = 0; i < ids.length; i++) {
            if (gone[ids[i]]) continue;
            var it = null; try { it = app.project.itemByID(ids[i]); } catch (e2) { it = null; }
            if (!it || it instanceof FolderItem) { gone[ids[i]] = true; continue; }
            if ((k === 0) !== (it instanceof CompItem)) continue;
            var users = [], u = [], x; try { u = it.usedIn; } catch (e3) { u = []; }
            for (x = 0; x < u.length; x++) if (!own[u[x].id] || !gone[u[x].id] && !(u[x] instanceof CompItem && own[u[x].id])) { if (!own[u[x].id]) users.push(u[x].name); }
            if (users.length) { kept.push({ name: it.name, why: "still used by " + users.join(", ") }); continue; }
            AEW.touch(); it.remove(); gone[ids[i]] = true; removedItems++;
        }
        // drop the paste folder (and its sub-folders) only if nothing is left inside
        function prune(f) { var n; for (n = f.numItems; n >= 1; n--) if (f.item(n) instanceof FolderItem) prune(f.item(n)); if (f.numItems === 0) { AEW.touch(); f.remove(); return true; } return false; }
        var folderRemoved = prune(folder);
        return { removedLayers: removed, removedItems: removedItems, leftInPlace: left, keptBecauseInUse: kept, folderRemoved: folderRemoved };
    } });
})();
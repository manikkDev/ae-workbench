// AE Workbench host core (ExtendScript, ES3). One dispatch entry point for panel, recipes and MCP.
$.global.AEW = $.global.AEW || {}; // explicit global: evalFile inside a function would scope a plain var locally
var AEW = $.global.AEW;
AEW.version = "0.1.0";
AEW.commands = {};
AEW._mutated = false;

AEW.def = function (name, spec) { spec.name = name; AEW.commands[name] = spec; };

// Precondition failure: thrown before any mutation, never triggers rollback.
AEW.fail = function (msg, hint) {
    var e = new Error(msg); e.aewCode = "precondition"; e.aewHint = hint || ""; throw e;
};
// Called before a command's first change. It makes a guaranteed, self-cancelling change (add + remove a folder) so the
// command's undo group is never empty: rolling back a failed command with Edit > Undo then undoes OUR group, never the
// editor's previous step (found by review: an empty group made rollback eat the user's last action).
AEW.touch = function () {
    if (AEW._mutated) return;
    var f = app.project.items.addFolder("AEW rollback guard"); f.remove();
    AEW._mutated = true;
};

// app.project.activeItem goes null while a CEP panel has keyboard focus (seen in 17.5 with a floating panel),
// so remember the comp that was last active in the timeline and fall back to it while it still exists.
AEW._lastCompId = AEW._lastCompId || 0;
AEW.comp = function () {
    var c = app.project.activeItem;
    if (c && c instanceof CompItem) { AEW._lastCompId = c.id; return c; }
    if (AEW._lastCompId) { try { c = app.project.itemByID(AEW._lastCompId); if (c && c instanceof CompItem) return c; } catch (e) {} AEW._lastCompId = 0; }
    return null;
};
AEW.needComp = function () {
    var c = AEW.comp();
    if (!c) AEW.fail("No active composition", "Open a comp in the timeline first");
    return c;
};
AEW.sel = function (comp) {
    var a = [], s = comp.selectedLayers, i;
    for (i = 0; i < s.length; i++) a.push(s[i]);
    a.sort(function (x, y) { return x.index - y.index; });
    return a;
};
AEW.range = function (comp, layers) {
    if (!layers.length) return { start: 0, end: comp.duration };
    var s = 1e12, e = -1e12, i;
    for (i = 0; i < layers.length; i++) {
        var a = Math.min(layers[i].inPoint, layers[i].outPoint), b = Math.max(layers[i].inPoint, layers[i].outPoint);
        if (a < s) s = a; if (b > e) e = b;
    }
    s = Math.max(0, s); e = Math.min(comp.duration, e);
    if (e - s < comp.frameDuration / 2) return { start: 0, end: comp.duration }; // selection lies outside the comp (e.g. a reversed layer before time 0): use the whole comp
    return { start: s, end: e };
};
AEW.uniqueLayerName = function (comp, base) {
    var n = 1, i, taken;
    for (;;) {
        taken = false;
        for (i = 1; i <= comp.numLayers; i++) if (comp.layer(i).name === base + " " + n) { taken = true; break; }
        if (!taken) return base + " " + n;
        n++;
    }
};
AEW.uniqueItemName = function (base) {
    var names = {}, i;
    for (i = 1; i <= app.project.numItems; i++) names[app.project.item(i).name] = 1;
    if (!names[base]) return base;
    for (i = 2; ; i++) if (!names[base + " " + i]) return base + " " + i;
};
AEW.selectOnly = function (comp, layer) {
    var i;
    for (i = 1; i <= comp.numLayers; i++) if (comp.layer(i).selected) comp.layer(i).selected = false;
    layer.selected = true;
};
AEW.layerType = function (l) {
    if (l instanceof CameraLayer) return "camera";
    if (l instanceof LightLayer) return "light";
    if (l instanceof ShapeLayer) return "shape";
    if (l instanceof TextLayer) return "text";
    if (l.nullLayer) return "null";
    if (l.adjustmentLayer) return "adjustment";
    if (l.source instanceof CompItem) return "precomp";
    if (l.source && l.source.mainSource instanceof SolidSource) return "solid";
    if (l.source && !l.hasVideo && l.hasAudio) return "audio";
    return "footage";
};
// Cheap revision token: changes when the comp, its layer count or the selection changes.
AEW.revision = function (comp) {
    var s = (app.project.file ? app.project.file.fsName : "untitled") + "|" + comp.id + "|" + comp.numLayers + "|", sl = AEW.sel(comp), i, h = 5381;
    for (i = 0; i < sl.length; i++) s += sl[i].index + ":" + sl[i].name + ";";
    for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff;
    return comp.id + "-" + h.toString(16);
};

AEW.dispatch = function (name, argsJson) {
    var res, spec = AEW.commands[name], grouped = false;
    AEW._mutated = false;
    try {
        if (!spec) AEW.fail("Unknown command: " + name);
        var args = argsJson ? JSON.parse(argsJson) : {};
        if (args.expectRevision) {
            var c0 = AEW.comp();
            if (!c0 || AEW.revision(c0) !== args.expectRevision) {
                var se = new Error("Selection changed since the plan was made"); se.aewCode = "stale"; throw se;
            }
        }
        grouped = !!spec.mutates;
        if (grouped) app.beginUndoGroup("AEW: " + (spec.label || name));
        try { res = { ok: true, result: spec.run(args) }; }
        finally { if (grouped) app.endUndoGroup(); }
    } catch (e) {
        var rolled = false;
        // Roll back a half-applied command so one failure never leaves partial edits.
        if (grouped && AEW._mutated) { try { app.executeCommand(16); rolled = true; } catch (e2) {} }
        res = { ok: false, error: String(e.message || e), code: (e.aewCode === "precondition" && rolled) ? "error" : (e.aewCode || "error"), hint: e.aewHint || "", line: e.line || 0, rolledBack: rolled };
    }
    return JSON.stringify(res);
};

AEW.def("ping", { run: function () {
    return { aew: AEW.version, ae: app.version, project: app.project.file ? app.project.file.fsName : null, dirty: app.project.dirty };
} });

AEW.def("selection.inspect", { label: "Inspect selection", run: function () {
    var comp = AEW.comp();
    if (!comp) return { comp: null };
    var sl = AEW.sel(comp), out = [], i, l;
    for (i = 0; i < sl.length; i++) {
        l = sl[i];
        out.push({ index: l.index, name: l.name, type: AEW.layerType(l), locked: l.locked, is3D: !!l.threeDLayer,
                   hasAudio: !!l.hasAudio, hasVideo: !!l.hasVideo, inPoint: l.inPoint, outPoint: l.outPoint, startTime: l.startTime,
                   stretch: l.stretch, timeRemap: !!l.timeRemapEnabled,
                   sourcePath: (l.source && l.source.mainSource && l.source.mainSource.file) ? l.source.mainSource.file.fsName : null });
    }
    return { comp: { id: comp.id, name: comp.name, width: comp.width, height: comp.height, duration: comp.duration,
                     frameRate: comp.frameRate, frameDuration: comp.frameDuration, time: comp.time,
                     frame: Math.round(comp.time / comp.frameDuration), numLayers: comp.numLayers,
                     workAreaStart: comp.workAreaStart, workAreaDuration: comp.workAreaDuration,
                     displayStartTime: comp.displayStartTime },
             layers: out, selectedProperties: comp.selectedProperties.length, revision: AEW.revision(comp) };
} });

// Edit > Undo, for panel buttons such as "Revert" after trying a suggestion.
AEW.def("edit.undo", { label: "Undo", noRecipe: true, run: function () { app.executeCommand(16); return { undone: true }; } });

AEW.def("comp.setTime", { label: "Move playhead", run: function (a) { var c = AEW.needComp(); c.time = Math.max(0, Math.min(c.duration - c.frameDuration, a.time)); return { time: c.time }; } });

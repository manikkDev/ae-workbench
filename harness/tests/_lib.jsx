// Shared test helpers. AEW_ROOT is set by run-jsx.ps1. Tests only run in a disposable project.
var T = { results: [], fails: 0 };
T.load = function () {
    var names = ["aew_core", "aew_actions", "aew_markers", "aew_presets", "aew_graph", "aew_shelf", "aew_dup", "aew_keys", "aew_extras",
                 "aew_layers", "aew_transform", "aew_time", "aew_anim", "aew_text", "aew_color", "aew_shapes", "aew_comps", "aew_project", "aew_rigs", "aew_retime", "aew_templates", "aew_previews", "aew_interp"], i, f;
    for (i = 0; i < names.length; i++) { f = new File(AEW_ROOT + "/panel/jsx/" + names[i] + ".jsx"); if (f.exists) $.evalFile(f); }
};
T.guard = function () {
    var pf = app.project.file;
    if (pf !== null && pf.fsName.indexOf("Ae Essentials plugin") < 0 && pf.fsName.indexOf("AEWorkbench") < 0) throw new Error("refusing: not a disposable project: " + pf.fsName);
    if (pf === null) { // untitled: every file-backed item must be one of our own fixtures
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i), f = null;
            try { f = it.mainSource.file; } catch (e) { f = null; }
            if (f && f.fsName.indexOf("Ae Essentials plugin") < 0 && f.fsName.indexOf("AEWorkbench") < 0) throw new Error("refusing: untitled project holds non-fixture media: " + f.fsName);
        }
    }
};
T.ok = function (name, cond, detail) { T.results.push({ name: name, pass: !!cond, detail: detail === undefined ? null : detail }); if (!cond) T.fails++; };
T.eq = function (name, got, want) { T.ok(name, got === want, { got: got, want: want }); };
T.near = function (name, got, want, tol) { T.ok(name, Math.abs(got - want) <= (tol || 1e-6), { got: got, want: want }); };
T.run = function (name, args) { return JSON.parse(AEW.dispatch(name, args ? JSON.stringify(args) : "")); };
T.undo = function () { app.executeCommand(16); };
T.comp = function (name, w, h, dur, fps) { var c = app.project.items.addComp(name, w || 1920, h || 1080, 1, dur || 10, fps || 30); c.openInViewer(); return c; };
T.desel = function (c) { for (var i = 1; i <= c.numLayers; i++) c.layer(i).selected = false; };
T.finish = function (file) {
    var out = new File(AEW_ROOT + "/harness/out/" + file + ".json");
    out.encoding = "UTF-8"; out.open("w");
    out.write(JSON.stringify({ suite: file, ae: app.version, fails: T.fails, total: T.results.length, results: T.results }, null, 1));
    out.close();
};
T.main = function (file, fn) {
    try { T.guard(); T.load(); fn(); } catch (e) { T.ok("EXCEPTION", false, String(e) + " line " + (e.line || "?")); }
    T.finish(file);
};

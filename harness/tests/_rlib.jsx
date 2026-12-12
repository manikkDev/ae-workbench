// Reviewer helpers (r_*.jsx). Every r_ suite starts and ends in a fresh, unsaved, empty project.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
var R = {};
R.fresh = function () { app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject(); };
R.main = function (file, fn) {
    R.fresh();
    T.main(file, fn);
    try { R.fresh(); } catch (e) {}
};
// A user action that is its own undo step (what a person does by hand before clicking a panel button).
R.user = function (label, fn) { app.beginUndoGroup("USER " + label); try { return fn(); } finally { app.endUndoGroup(); } };
// Comparable project fingerprint: items, every comp's layers (name, index, selected, locked, effect count, parent, in/out).
R.snap = function () {
    var s = [], i, j, it, l;
    s.push("items=" + app.project.numItems);
    for (i = 1; i <= app.project.numItems; i++) {
        it = app.project.item(i);
        s.push("item:" + it.name + "|" + (it instanceof CompItem ? "comp" : (it instanceof FolderItem ? "folder" : "footage")) + "|" + it.parentFolder.name);
        if (it instanceof CompItem) for (j = 1; j <= it.numLayers; j++) {
            l = it.layer(j);
            var fx = l.property("ADBE Effect Parade"), tg = l.property("ADBE Transform Group"), op = "", pos = "";
            try { op = tg.property("ADBE Opacity").value; pos = tg.property("ADBE Position").value.toString(); } catch (e) {}
            s.push("  L" + j + ":" + l.name + "|sel=" + l.selected + "|lk=" + l.locked + "|fx=" + (fx ? fx.numProperties : "-") + "|par=" + (l.parent ? l.parent.name : "") +
                   "|in=" + l.inPoint.toFixed(4) + "|out=" + l.outPoint.toFixed(4) + "|op=" + op + "|pos=" + pos + "|mk=" + l.property("ADBE Marker").numKeys);
        }
    }
    return s.join("\n");
};
R.diff = function (a, b) { // first differing line, for readable failure detail
    var x = a.split("\n"), y = b.split("\n"), i;
    for (i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { line: i, before: x[i] || null, after: y[i] || null };
    return null;
};
R.same = function (name, before) { var now = R.snap(); T.ok(name, now === before, R.diff(before, now)); };
R.ms = function (fn) { var t0 = new Date().getTime(); fn(); return new Date().getTime() - t0; };

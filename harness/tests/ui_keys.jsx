$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Click-through helper: two selected Position keys on layer 1 of the open comp (no project change).
T.main("ui_keys", function () {
    var c = app.project.activeItem; if (!(c instanceof CompItem)) for (var i = 1; i <= app.project.numItems; i++) if (app.project.item(i) instanceof CompItem) c = app.project.item(i);
    var L = c.layer(1), p = L.property("ADBE Transform Group").property("ADBE Position");
    while (p.numKeys) p.removeKey(1);
    p.setValueAtTime(0, [300, 900]); p.setValueAtTime(1, [1500, 900]);
    T.desel(c); L.selected = true; p.setSelectedAtKey(1, true); p.setSelectedAtKey(2, true);
    T.ok("keys", p.numKeys === 2);
});

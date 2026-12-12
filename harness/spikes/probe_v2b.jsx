var OUT = {};
function rec(k, fn) { try { OUT[k] = fn(); } catch (e) { OUT[k] = "ERR " + e + " line " + e.line; } }
app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
var c = app.project.items.addComp("P", 1920, 1080, 1, 10, 30); c.openInViewer();
rec("split", function () {
    var A = c.layers.addSolid([1, 0, 0], "A", 10, 10, 1, 10); A.outPoint = 2;
    var o = { a0: [A.inPoint, A.outPoint] };
    var D = A.duplicate(); o.d0 = [D.inPoint, D.outPoint, D.name, D.index];
    D.inPoint = 1; o.d1 = [D.inPoint, D.outPoint];
    A.outPoint = 1; o.a1 = [A.inPoint, A.outPoint]; o.d2 = [D.inPoint, D.outPoint];
    return o;
});
var out = new File(AEW_ROOT + "/harness/out/probe_v2b.json"); out.encoding = "UTF-8"; out.open("w"); out.write(JSON.stringify(OUT, null, 1)); out.close();
app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();

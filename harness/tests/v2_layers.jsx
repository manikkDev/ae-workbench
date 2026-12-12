// Live tests: v2 layer commands (aew_layers.jsx). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_layers", function () {
    var c = T.comp("V2_layers", 1920, 1080, 10, 30), r, before, n0, L, i;
    var A = c.layers.addSolid([1, 0, 0], "A", 400, 400, 1, 10); A.inPoint = 1; A.outPoint = 4;
    var B = c.layers.addSolid([0, 1, 0], "B", 400, 400, 1, 10); B.inPoint = 2; B.outPoint = 6;
    // stack: B(1), A(2)
    function has(name) { for (var k = 1; k <= c.numLayers; k++) if (c.layer(k).name === name) return true; return false; }
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }

    // ---- layer.solid
    T.desel(c); A.selected = true; n0 = c.numLayers;
    r = T.run("layer.solid", { color: [0.2, 0.4, 0.6], name: "Sol" });
    T.ok("solid ok", r.ok, r); L = c.layer(r.result.index);
    T.eq("solid name", L.name, "Sol"); T.near("solid colour g", L.source.mainSource.color[1], 0.4, 1e-4);
    T.eq("solid comp size", L.source.width === 1920 && L.source.height === 1080, true);
    T.eq("solid above A", c.layer(r.result.index + 1).name, "A");
    T.near("solid spans A in", L.inPoint, 1, 0.01); T.near("solid spans A out", L.outPoint, 4, 0.01);
    T.undo(); T.eq("solid undo: layer gone", c.numLayers === n0 && !has("Sol"), true);
    refuse("solid bad colour", "layer.solid", { color: [2, 0, 0] });
    A.locked = true; T.desel(c); A.selected = true; B.selected = true;
    r = T.run("layer.solid", { color: [0, 0, 0] }); T.eq("solid with locked layer in selection: placed above topmost (B)", r.ok && r.result.index === 1 && c.layer(2).name === "B", true);
    T.undo(); A.locked = false;

    // ---- layer.background
    T.desel(c); n0 = c.numLayers;
    r = T.run("layer.background", { color: [0.1, 0.2, 0.3] });
    T.ok("background ok", r.ok, r); L = c.layer(c.numLayers);
    T.eq("background at bottom, named", L.name === "Background" && r.result.index === c.numLayers, true);
    T.eq("background full span, unlocked", L.inPoint === 0 && Math.abs(L.outPoint - 10) < 0.01 && L.locked === false, true);
    T.near("background colour", L.source.mainSource.color[2], 0.3, 1e-4);
    T.undo(); T.eq("background undo", c.numLayers === n0 && !has("Background"), true);
    refuse("background bad colour", "layer.background", { color: "red" });

    // ---- layer.text
    T.desel(c); A.selected = true; A.locked = true; B.selected = true; n0 = c.numLayers;
    r = T.run("layer.text", { text: "Hello", size: 80, color: [1, 1, 0], justify: "center" });
    T.ok("text ok", r.ok, r); L = c.layer(r.result.index);
    var d = L.property("ADBE Text Properties").property("ADBE Text Document").value;
    T.eq("text content", d.text, "Hello"); T.near("text size", d.fontSize, 80, 0.01); T.near("text fill b", d.fillColor[2], 0, 1e-3); T.near("text fill r", d.fillColor[0], 1, 1e-3);
    T.eq("text centre-justified", d.justification === ParagraphJustification.CENTER_JUSTIFY, true);
    var tr = L.sourceRectAtTime(L.inPoint, false), tg = L.property("ADBE Transform Group"), ap = tg.property("ADBE Anchor Point").value, ps = tg.property("ADBE Position").value;
    T.near("text bounds centred x", ps[0] + (tr.left + tr.width / 2 - ap[0]), 960, 0.5); T.near("text bounds centred y", ps[1] + (tr.top + tr.height / 2 - ap[1]), 540, 0.5);
    T.eq("text above topmost selected (B) with locked A in selection", r.result.index === 1, true);
    T.near("text spans selection in", L.inPoint, 1, 0.01); T.near("text spans selection out", L.outPoint, 6, 0.01);
    T.undo(); T.eq("text undo", c.numLayers, n0); A.locked = false;
    refuse("text bad justify", "layer.text", { text: "x", justify: "middle" });

    // ---- layer.camera / layer.light
    T.desel(c); n0 = c.numLayers;
    r = T.run("layer.camera", { preset: "35mm" }); T.ok("camera ok", r.ok, r); L = c.layer(r.result.index);
    T.eq("camera is one-node", L instanceof CameraLayer && L.autoOrient === AutoOrientType.NO_AUTO_ORIENT, true);
    T.near("camera 35mm zoom", L.property("ADBE Camera Options Group").property("ADBE Camera Zoom").value, 1920 * 35 / 36, 0.01);
    T.near("camera z", L.property("ADBE Transform Group").property("ADBE Position").value[2], -1920 * 35 / 36, 0.01);
    T.undo(); T.eq("camera undo", c.numLayers, n0);
    r = T.run("layer.camera", { preset: "twoNode" }); L = c.layer(r.result.index);
    T.eq("two-node camera orients to POI", r.ok && L.autoOrient === AutoOrientType.CAMERA_OR_POINT_OF_INTEREST, true);
    T.near("two-node POI x", L.property("ADBE Transform Group").property("ADBE Anchor Point").value[0], 960, 0.01);
    T.undo();
    refuse("camera bad preset", "layer.camera", { preset: "85mm" });
    r = T.run("layer.light", { type: "spot" }); L = c.layer(r.result.index);
    T.eq("spot light", r.ok && L instanceof LightLayer && L.lightType === LightType.SPOT, true);
    T.undo(); T.eq("light undo", c.numLayers, n0);
    refuse("light bad type", "layer.light", { type: "area" });

    // ---- layer.shape
    r = T.run("layer.shape", { kind: "rect", size: [300, 200], fill: [1, 0, 0], stroke: [0, 0, 1], strokeWidth: 6, roundness: 10 });
    T.ok("shape rect ok", r.ok, r); L = c.layer(r.result.index);
    var g = L.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group");
    T.eq("rect size", g.property("ADBE Vector Shape - Rect").property("ADBE Vector Rect Size").value.toString(), "300,200");
    T.eq("rect roundness", g.property("ADBE Vector Shape - Rect").property("ADBE Vector Rect Roundness").value, 10);
    T.eq("stroke width", g.property("ADBE Vector Graphic - Stroke").property("ADBE Vector Stroke Width").value, 6);
    T.near("fill red", g.property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").value[0], 1, 1e-4);
    var sr = L.sourceRectAtTime(L.inPoint, false);
    T.eq("anchor at centre, layer at comp centre", L.property("ADBE Transform Group").property("ADBE Anchor Point").value[0] === 0 && L.property("ADBE Transform Group").property("ADBE Position").value[0] === 960, true);
    T.near("shape bounds centred on anchor", sr.left + sr.width / 2, 0, 0.01);
    T.undo(); T.eq("shape undo", c.numLayers, n0);
    r = T.run("layer.shape", { kind: "star", size: [200, 200], points: 5 }); L = c.layer(r.result.index);
    var st = L.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group").property("ADBE Vector Shape - Star");
    T.eq("star type and points", r.ok && st.property("ADBE Vector Star Type").value === 1 && st.property("ADBE Vector Star Points").value === 5 && st.property("ADBE Vector Star Outer Radius").value === 100, true);
    T.undo();
    r = T.run("layer.shape", { kind: "line", size: [500, 10], stroke: [1, 1, 1] }); L = c.layer(r.result.index);
    var lg = L.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group");
    T.eq("line: open path with stroke, no fill", r.ok && lg.property("ADBE Vector Shape - Group").property("ADBE Vector Shape").value.closed === false && !!lg.property("ADBE Vector Graphic - Stroke") && !lg.property("ADBE Vector Graphic - Fill"), true);
    T.undo();
    refuse("shape without fill or stroke", "layer.shape", { kind: "rect", fill: null, stroke: null });

    // ---- layer.unprecompose
    var inner = app.project.items.addComp("Inner", 1920, 1080, 1, 10, 30), N = inner.layers.addNull(), X = inner.layers.addSolid([0, 0, 1], "X", 100, 100, 1, 10);
    N.property("ADBE Transform Group").property("ADBE Position").setValue([300, 300]);
    X.inPoint = 1; X.outPoint = 3; X.parent = N; X.property("ADBE Transform Group").property("ADBE Position").setValue([500, 200]);
    var xLocal = X.property("ADBE Transform Group").property("ADBE Position").value.toString();
    c.openInViewer(); var P = c.layers.add(inner); P.startTime = 2; P.name = "PRE";
    T.desel(c); P.selected = true; n0 = c.numLayers; var items0 = app.project.numItems;
    r = T.run("layer.unprecompose", {});
    T.ok("unprecompose ok", r.ok, r);
    T.eq("unprecompose: precomp layer gone, 2 layers in", !has("PRE") && c.numLayers === n0 + 1, true);
    var cx = c.layer("X"), cn = c.layer(N.name);
    T.eq("unprecompose: parent link restored", cx && cn && cx.parent !== null && cx.parent.index === cn.index, true);
    T.eq("unprecompose: local position kept", cx.property("ADBE Transform Group").property("ADBE Position").value.toString(), xLocal);
    T.near("unprecompose: X in at comp time 3", cx.inPoint, 3, 0.01); T.near("unprecompose: X out at 5", cx.outPoint, 5, 0.01);
    T.eq("unprecompose: precomp item kept", app.project.numItems, items0);
    T.undo(); T.eq("unprecompose undo: precomp layer back, copies gone", has("PRE") && !has("X") && c.numLayers === n0, true);
    c.layer("PRE").property("ADBE Transform Group").property("ADBE Scale").setValue([50, 50, 100]);
    T.desel(c); c.layer("PRE").selected = true;
    var ru = refuse("unprecompose scaled precomp", "layer.unprecompose", {});
    T.ok("unprecompose refusal names the setting", ru.error.indexOf("scale") >= 0, ru.error);
    c.layer("PRE").property("ADBE Transform Group").property("ADBE Scale").setValue([100, 100, 100]); c.layer("PRE").locked = true;
    T.desel(c); c.layer("PRE").selected = true;
    refuse("unprecompose locked", "layer.unprecompose", {});
    c.layer("PRE").locked = false; c.layer("PRE").remove();

    // ---- layer.parentToNull / layer.unparent
    T.desel(c); A.selected = true; B.selected = true; A.locked = true; n0 = c.numLayers;
    r = T.run("layer.parentToNull", {});
    T.ok("parentToNull ok", r.ok, r);
    T.eq("parentToNull: B parented, locked A skipped", r.result.parented.length === 1 && B.parent !== null && A.parent === null && r.result.skipped[0].why === "locked", true);
    T.undo(); T.eq("parentToNull undo", c.numLayers === n0 && B.parent === null, true); A.locked = false;

    var NL = c.layers.addNull(); NL.name = "PN"; NL.property("ADBE Transform Group").property("ADBE Position").setValue([200, 150]);
    var bWorld = B.property("ADBE Transform Group").property("ADBE Position").value.toString();
    B.parent = NL; A.parent = NL; A.locked = true;
    var bLocal = B.property("ADBE Transform Group").property("ADBE Position").value.toString();
    T.desel(c); A.selected = true; B.selected = true;
    r = T.run("layer.unparent", { keepTransform: true });
    T.eq("unparent: B unparented, locked A skipped", r.ok && B.parent === null && A.parent !== null && r.result.skipped.length === 1, true);
    T.eq("unparent keepTransform: world position kept", B.property("ADBE Transform Group").property("ADBE Position").value.toString(), bWorld);
    T.undo(); T.eq("unparent undo: parent back, local value back", B.parent !== null && B.property("ADBE Transform Group").property("ADBE Position").value.toString() === bLocal, true);
    r = T.run("layer.unparent", { keepTransform: false });
    T.eq("unparent keepTransform:false keeps the local value (jumps)", r.ok && B.parent === null && B.property("ADBE Transform Group").property("ADBE Position").value.toString() === bLocal, true);
    T.undo(); A.locked = false; A.parent = null; B.parent = null; NL.remove();
    T.desel(c); A.selected = true;
    refuse("unparent without parent", "layer.unparent", {});

    // ---- layer.switch
    A.locked = true; T.desel(c); A.selected = true; B.selected = true;
    r = T.run("layer.switch", { prop: "motionBlur", value: true });
    T.eq("switch motionBlur: B on, locked A skipped", r.ok && B.motionBlur === true && A.motionBlur === false && r.result.skipped.length === 1, true);
    T.undo(); T.eq("switch undo", B.motionBlur, false);
    r = T.run("layer.switch", { prop: "shy", value: "toggle" }); T.eq("switch shy toggle", r.ok && B.shy === true, true); T.undo(); T.eq("switch shy undo", B.shy, false);
    r = T.run("layer.switch", { prop: "lock", value: false }); T.eq("switch lock works on the locked layer", r.ok && A.locked === false, true);
    T.undo(); T.eq("switch lock undo relocks", A.locked, true);
    A.locked = false; T.desel(c); A.selected = true;
    refuse("switch collapse on a solid", "layer.switch", { prop: "collapse", value: true });
    refuse("switch unknown prop", "layer.switch", { prop: "glow", value: true });

    // ---- layer.select (not an undo step: selection is outside AE's undo)
    A.label = 3; B.label = 3; var C3 = c.layers.addSolid([1, 1, 1], "C3", 10, 10, 1, 10); C3.label = 5; C3.parent = B; C3.locked = true;
    T.desel(c); B.selected = true;
    r = T.run("layer.select", { mode: "sameLabel" }); T.eq("select sameLabel picks A and B", r.ok && r.result.selected === 2 && A.selected && B.selected, true);
    r = T.run("layer.select", { mode: "all" }); T.eq("select all skips locked", r.ok && r.result.lockedSkipped === 1 && !C3.selected && r.result.selected === c.numLayers - 1, true);
    T.desel(c); A.selected = true; r = T.run("layer.select", { mode: "invert" }); T.eq("select invert", r.ok && !A.selected && B.selected, true);
    C3.locked = false; T.desel(c); B.selected = true; r = T.run("layer.select", { mode: "children" }); T.eq("select children", r.ok && r.result.selected === 1 && C3.selected, true);
    T.desel(c); B.selected = true; r = T.run("layer.select", { mode: "below" }); T.eq("select below", r.ok && r.result.layers.join(",").indexOf("A") >= 0 && !B.selected, true);
    refuse("select bad mode", "layer.select", { mode: "random" });
    C3.parent = null; C3.remove();

    // ---- layer.label
    A.label = 1; B.label = 2; A.locked = true; T.desel(c); A.selected = true; B.selected = true;
    r = T.run("layer.label", { label: 9 });
    T.eq("label: B set, locked A skipped", r.ok && B.label === 9 && A.label === 1 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("label undo", B.label, 2);
    refuse("label out of range", "layer.label", { label: 17 });
    A.locked = false;
});

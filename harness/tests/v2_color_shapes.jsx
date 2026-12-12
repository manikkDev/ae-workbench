// Live tests: v2 colour and shape commands (aew_color.jsx, aew_shapes.jsx). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_color_shapes", function () {
    var r, before, i;
    var c = T.comp("V2_color", 1920, 1080, 10, 30);
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    function DP(L) { return L.property("ADBE Text Properties").property("ADBE Text Document"); }
    function grp(L) { return L.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group"); }
    function near3(a, b) { return Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4 && Math.abs(a[2] - b[2]) < 1e-4; }
    var S = c.layers.addSolid([1, 0, 0], "S", 400, 200, 1, 10);
    T.desel(c); r = T.run("layer.shape", { kind: "rect", size: [200, 100], fill: [0, 1, 0], stroke: [0, 0, 1] }); var SH = c.layer(r.result.index);
    var TX = c.layers.addText("Colour"), LK = c.layers.addSolid([1, 1, 1], "LK", 10, 10, 1, 10); LK.locked = true;
    var FILLC = [0.2, 0.4, 0.6];

    // ---- color.apply
    T.desel(c); S.selected = true; SH.selected = true; TX.selected = true; LK.selected = true;
    r = T.run("color.apply", { color: FILLC, target: "auto" });
    T.ok("color.apply auto ok", r.ok, r);
    var fx = S.property("ADBE Effect Parade").property(1);
    T.eq("solid: Fill effect added with the colour, source untouched", fx && fx.matchName === "ADBE Fill" && near3(fx.property("ADBE Fill-0002").value, FILLC) && near3(S.source.mainSource.color, [1, 0, 0]), true);
    T.eq("shape: fill coloured, stroke kept", near3(grp(SH).property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").value, FILLC) && near3(grp(SH).property("ADBE Vector Graphic - Stroke").property("ADBE Vector Stroke Color").value, [0, 0, 1]), true);
    T.eq("text: fill coloured", near3(DP(TX).value.fillColor, FILLC), true);
    T.eq("locked skipped", r.result.skipped.length === 1 && LK.property("ADBE Effect Parade").numProperties === 0, true);
    T.undo(); T.eq("color.apply undo: no Fill effect, shape fill green", S.property("ADBE Effect Parade").numProperties === 0 && near3(grp(SH).property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").value, [0, 1, 0]), true);
    T.desel(c); SH.selected = true;
    r = T.run("color.apply", { color: [1, 1, 0], target: "stroke" });
    T.eq("color.apply stroke on shape", r.ok && near3(grp(SH).property("ADBE Vector Graphic - Stroke").property("ADBE Vector Stroke Color").value, [1, 1, 0]), true); T.undo();
    T.desel(c); S.selected = true; r = T.run("color.apply", { color: [0, 0, 0], target: "effect" }); T.ok("color.apply effect target on a solid", r.ok && S.property("ADBE Effect Parade").numProperties === 1, r);
    r = T.run("color.apply", { color: [1, 1, 1], target: "effect" }); T.eq("second apply reuses the Fill effect", r.ok && S.property("ADBE Effect Parade").numProperties === 1 && near3(S.property("ADBE Effect Parade").property(1).property("ADBE Fill-0002").value, [1, 1, 1]), true);
    T.undo(); T.undo();
    T.desel(c); S.selected = true;
    refuse("color.apply text target on a solid", "color.apply", { color: [1, 1, 1], target: "text" });
    refuse("color.apply bad colour", "color.apply", { color: [1, 2, 3] });

    // ---- color.read
    T.desel(c); S.selected = true; SH.selected = true;
    r = T.run("color.read", {});
    var hexes = {}; if (r.ok) for (i = 0; i < r.result.colors.length; i++) hexes[r.result.colors[i].hex] = r.result.colors[i].sources.length;
    T.eq("color.read: solid red, shape green fill, blue stroke", r.ok && !!hexes["#ff0000"] && !!hexes["#00ff00"] && !!hexes["#0000ff"], true);

    // ---- gradient.apply
    T.desel(c); S.selected = true; LK.selected = true;
    r = T.run("gradient.apply", { type: "linear", colors: [[1, 0, 0], [0.5, 0.5, 0.5], [0, 0, 1]], angle: 90 });
    T.ok("gradient ok", r.ok, r);
    var g = S.property("ADBE Effect Parade").property("AEW Gradient");
    T.eq("gradient: Ramp from left-middle to right-middle at 90deg", g && g.property("ADBE Ramp-0001").value.toString() === "0,100" && g.property("ADBE Ramp-0003").value.toString() === "400,100", true);
    T.eq("gradient: first and last colour, linear, note about stops, locked skipped", near3(g.property("ADBE Ramp-0002").value, [1, 0, 0]) && near3(g.property("ADBE Ramp-0004").value, [0, 0, 1]) && g.property("ADBE Ramp-0005").value === 1 && r.result.note !== "" && r.result.skipped.length === 1, true);
    r = T.run("gradient.apply", { type: "radial", colors: [[1, 1, 1], [0, 0, 0]] });
    T.eq("gradient radial reuses the effect: centre to far corner", r.ok && S.property("ADBE Effect Parade").numProperties === 1 && g.property("ADBE Ramp-0001").value.toString() === "200,100" && g.property("ADBE Ramp-0003").value.toString() === "400,200" && g.property("ADBE Ramp-0005").value === 2, true);
    T.undo(); T.undo(); T.eq("gradient undo", S.property("ADBE Effect Parade").numProperties, 0);
    refuse("gradient one colour", "gradient.apply", { colors: [[1, 1, 1]] });

    // ---- shape.add
    T.desel(c); SH.selected = true; S.selected = true;
    var root = SH.property("ADBE Root Vectors Group"), n0 = root.numProperties;
    r = T.run("shape.add", { op: "trimPaths", params: { start: 10, end: 80, offset: 45 } });
    var tp = root.property(root.numProperties);
    T.eq("trim paths added with values; solid skipped", r.ok && tp.matchName === "ADBE Vector Filter - Trim" && tp.property("ADBE Vector Trim Start").value === 10 && tp.property("ADBE Vector Trim End").value === 80 && tp.property("ADBE Vector Trim Offset").value === 45 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("shape.add undo", root.numProperties, n0);
    var ops = [["repeater", { copies: 5, position: [50, 0] }, "ADBE Vector Filter - Repeater", function (p) { return p.property("ADBE Vector Repeater Copies").value === 5 && p.property("ADBE Vector Repeater Transform").property("ADBE Vector Repeater Position").value[0] === 50; }],
               ["roundCorners", { radius: 12 }, "ADBE Vector Filter - RC", function (p) { return p.property("ADBE Vector RoundCorner Radius").value === 12; }],
               ["wiggle", { size: 20, detail: 4 }, "ADBE Vector Filter - Roughen", function (p) { return p.property("ADBE Vector Roughen Size").value === 20; }],
               ["offset", { amount: -5 }, "ADBE Vector Filter - Offset", function (p) { return p.property("ADBE Vector Offset Amount").value === -5; }],
               ["stroke", { color: [1, 0, 1], width: 9 }, "ADBE Vector Graphic - Stroke", function (p) { return p.property("ADBE Vector Stroke Width").value === 9; }],
               ["fill", { color: [0, 1, 1] }, "ADBE Vector Graphic - Fill", function (p) { return near3(p.property("ADBE Vector Fill Color").value, [0, 1, 1]); }]];
    for (i = 0; i < ops.length; i++) {
        r = T.run("shape.add", { op: ops[i][0], params: ops[i][1] }); var pp = root.property(root.numProperties);
        T.eq("shape.add " + ops[i][0], r.ok && pp.matchName === ops[i][2] && ops[i][3](pp), true); T.undo();
    }
    T.desel(c); S.selected = true;
    refuse("shape.add on a solid only", "shape.add", { op: "fill" });

    // ---- shape.fromText (AE menu command)
    T.desel(c); TX.selected = true; LK.selected = true; n0 = c.numLayers;
    r = T.run("shape.fromText", {});
    T.ok("shape.fromText ok", r.ok, r);
    T.eq("shape.fromText: one new shape layer, original hidden", r.ok && c.numLayers === n0 + 1 && r.result.created.length === 1 && TX.enabled === false && r.result.skipped.length === 1, true);
    T.undo(); T.eq("shape.fromText undo", c.numLayers === n0 && TX.enabled === true, true);
    T.desel(c); S.selected = true;
    refuse("shape.fromText without text", "shape.fromText", {});

    // ---- shape.fromMask
    var mk = S.property("ADBE Mask Parade").addProperty("ADBE Mask Atom"), ms = new Shape();
    ms.vertices = [[10, 10], [110, 10], [110, 60]]; ms.closed = true; mk.property("ADBE Mask Shape").setValue(ms);
    S.property("ADBE Transform Group").property("ADBE Position").setValue([500, 400]);
    T.desel(c); S.selected = true; SH.selected = true; n0 = c.numLayers;
    r = T.run("shape.fromMask", {});
    T.ok("shape.fromMask ok", r.ok, r);
    var N = c.layer(S.name + " shapes"), v = N ? N.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group").property("ADBE Vector Shape - Group").property("ADBE Vector Shape").value.vertices : null;
    T.eq("fromMask: path copied, same transform, layer without masks skipped", N && v.length === 3 && v[1][0] === 110 && N.property("ADBE Transform Group").property("ADBE Position").value[0] === 500 && N.property("ADBE Transform Group").property("ADBE Anchor Point").value[0] === 200 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("fromMask undo", c.numLayers, n0);
    T.desel(c); SH.selected = true;
    refuse("fromMask without masks", "shape.fromMask", {});
});

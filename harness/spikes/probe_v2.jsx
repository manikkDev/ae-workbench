// Probe of 17.5 behaviours the v2 host commands depend on. Writes harness/out/probe_v2.json.
var OUT = {};
function rec(k, fn) { try { OUT[k] = fn(); } catch (e) { OUT[k] = "ERR " + e + " line " + e.line; } }
function kids(g) { var a = [], i; for (i = 1; i <= g.numProperties; i++) a.push(g.property(i).matchName + "=" + g.property(i).name); return a; }
app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
var c = app.project.items.addComp("P", 1920, 1080, 1, 10, 30); c.openInViewer();
var s = c.layers.addSolid([1, 0, 0], "S", 400, 200, 1, 10);
rec("setParentWithJump", function () { return typeof s.setParentWithJump; });
rec("menuIds", function () { var n = ["Convert Expression to Keyframes", "Create Shapes from Text", "Trim Comp to Work Area", "Create Shapes from Vector Layer", "Crop Comp to Region of Interest", "Time-Reverse Layer", "Freeze Frame", "Split Layer", "Remove Unused Footage", "Create Masks from Text"], o = {}, i; for (i = 0; i < n.length; i++) o[n[i]] = app.findMenuCommandId(n[i]); return o; });
rec("fill", function () { var f = s.property("ADBE Effect Parade").addProperty("ADBE Fill"); var r = kids(f); f.remove(); return r; });
rec("ramp", function () { var f = s.property("ADBE Effect Parade").addProperty("ADBE Ramp"); var r = kids(f); r.push("startval=" + f.property(1).value.toString()); f.remove(); return r; });
rec("blur", function () { var f = s.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"); var r = kids(f); f.remove(); return r; });
rec("reverse", function () { var o = { before: [s.inPoint, s.outPoint, s.startTime] }; s.inPoint = 1; s.outPoint = 4; o.trim = [s.inPoint, s.outPoint, s.startTime]; s.stretch = -100; o.after = [s.inPoint, s.outPoint, s.startTime]; s.stretch = 100; s.inPoint = 0; s.outPoint = 10; return o; });
rec("text", function () {
    var t = c.layers.addText("Hello world"), tp = t.property("ADBE Text Properties"), an = tp.property("ADBE Text Animators").addProperty("ADBE Text Animator");
    var ap = an.property("ADBE Text Animator Properties"), names = ["ADBE Text Opacity", "ADBE Text Position 3D", "ADBE Text Scale 3D", "ADBE Text Rotation", "ADBE Text Tracking Amount", "ADBE Text Blur"], o = {}, i;
    for (i = 0; i < names.length; i++) { try { var p = ap.addProperty(names[i]); o[names[i]] = p.name + " v=" + p.value.toString(); } catch (e) { o[names[i]] = "ERR " + e; } }
    var sel = an.property("ADBE Text Selectors").addProperty("ADBE Text Selector");
    o.selector = kids(sel); o.adv = kids(sel.property("ADBE Text Range Advanced"));
    o.types = {}; var adv = sel.property("ADBE Text Range Advanced"); for (i = 1; i <= adv.numProperties; i++) { try { o.types[adv.property(i).matchName] = adv.property(i).value; } catch (e2) {} }
    var d = tp.property("ADBE Text Document").value; o.font = d.font; o.leading = (function () { try { return d.leading; } catch (e) { return "ERR"; } })(); o.autoLeading = (function () { try { return d.autoLeading; } catch (e) { return "ERR"; } })();
    d.font = "NoSuchFont-Xyz"; tp.property("ADBE Text Document").setValue(d); o.afterBadFont = tp.property("ADBE Text Document").value.font;
    d = tp.property("ADBE Text Document").value; d.font = "SegoeUI-Bold"; tp.property("ADBE Text Document").setValue(d); o.afterSegoe = tp.property("ADBE Text Document").value.font;
    o.rect = t.sourceRectAtTime(0, false).toSource();
    return o;
});
rec("shapes", function () {
    var L = c.layers.addShape(), root = L.property("ADBE Root Vectors Group"), o = {}, n = ["ADBE Vector Filter - Trim", "ADBE Vector Filter - Repeater", "ADBE Vector Filter - RC", "ADBE Vector Filter - Roughen", "ADBE Vector Filter - Offset", "ADBE Vector Filter - Wiggler", "ADBE Vector Graphic - Stroke", "ADBE Vector Graphic - Fill", "ADBE Vector Shape - Star", "ADBE Vector Shape - Rect"], i;
    for (i = 0; i < n.length; i++) { try { var p = root.addProperty(n[i]); o[n[i]] = kids(p); } catch (e) { o[n[i]] = "ERR " + e; } }
    try { o.repXf = kids(root.property("ADBE Vector Filter - Repeater").property("ADBE Vector Repeater Transform")); } catch (e) { o.repXf = "ERR " + e; }
    o.anchor = L.property("ADBE Transform Group").property("ADBE Anchor Point").value.toString(); o.pos = L.property("ADBE Transform Group").property("ADBE Position").value.toString();
    return o;
});
rec("camera", function () { var k = c.layers.addCamera("Cam", [960, 540]); var tg = k.property("ADBE Transform Group"); return { auto: k.autoOrient, kids: kids(tg), opts: kids(k.property("ADBE Camera Options Group")), zoom: k.property("ADBE Camera Options Group").property("ADBE Camera Zoom").value, pos: tg.property("ADBE Position").value.toString() }; });
rec("light", function () { var k = c.layers.addLight("L", [960, 540]); return { type: k.lightType, kids: kids(k.property("ADBE Light Options Group")) }; });
rec("copyToComp", function () {
    var inner = app.project.items.addComp("Inner", 1920, 1080, 1, 10, 30), a = inner.layers.addSolid([0, 1, 0], "IA", 100, 100, 1, 10); a.startTime = 2; a.inPoint = 3; a.outPoint = 5;
    var b = inner.layers.addNull(); a.parent = b;
    var t = app.project.items.addComp("Tgt", 1920, 1080, 1, 10, 30); a.copyToComp(t); var x = t.layer(1);
    return { start: x.startTime, inn: x.inPoint, out: x.outPoint, parent: x.parent ? x.parent.name : null, n: t.numLayers };
});
rec("ease", function () {
    var o = {}, op = s.property("ADBE Transform Group").property("ADBE Opacity"); op.setValuesAtTimes([1, 2], [0, 100]);
    op.setTemporalEaseAtKey(1, [new KeyframeEase(0, 16.67)], [new KeyframeEase(80, 90)]);
    op.setTemporalEaseAtKey(2, [new KeyframeEase(0, 90)], [new KeyframeEase(0, 16.67)]);
    o.readOut = [op.keyOutTemporalEase(1)[0].speed, op.keyOutTemporalEase(1)[0].influence]; o.readIn = [op.keyInTemporalEase(2)[0].speed, op.keyInTemporalEase(2)[0].influence];
    o.types = [op.keyInInterpolationType(1), op.keyOutInterpolationType(1)];
    var p = s.property("ADBE Transform Group").property("ADBE Position"); p.setValuesAtTimes([1, 2], [[0, 0], [300, 400]]);
    p.setSpatialTangentsAtKey(1, [0, 0, 0], [0, 0, 0]); p.setSpatialTangentsAtKey(2, [0, 0, 0], [0, 0, 0]);
    o.posEaseLen = p.keyOutTemporalEase(1).length; o.posVal = p.keyValue(1).toString(); o.isSpatial = p.isSpatial; o.pvt = p.propertyValueType;
    p.setTemporalEaseAtKey(1, [new KeyframeEase(0, 33)], [new KeyframeEase(500, 50)]);
    o.posRead = [p.keyOutTemporalEase(1)[0].speed, p.keyOutTemporalEase(1)[0].influence];
    p.dimensionsSeparated = true; var px = s.property("ADBE Transform Group").property("ADBE Position_0"); o.sepX = { keys: px.numKeys, v: px.value, name: px.name, spatial: px.isSpatial };
    p.dimensionsSeparated = false;
    var sc = s.property("ADBE Transform Group").property("ADBE Scale"); o.scaleType = sc.propertyValueType; sc.setValuesAtTimes([1, 2], [[100, 100, 100], [50, 50, 100]]); o.scaleEaseLen = sc.keyOutTemporalEase(1).length;
    return o;
});
rec("saveFrame", function () {
    var f = new File(AEW_ROOT + "/fixtures/generated/review/probe_frame.png"); if (f.exists) f.remove();
    var t0 = new Date().getTime(); var r = c.saveFrameToPng(1, f); var t1 = new Date().getTime(); var ex1 = f.exists; var w = 0; while (!f.exists && w < 50) { $.sleep(100); w++; }
    return { ret: String(r), immediate: ex1, waited: w, ms: t1 - t0, len: f.exists ? f.length : 0, rf: c.resolutionFactor.toString() };
});
rec("pos3", function () { return s.property("ADBE Transform Group").property("ADBE Position").value.length; });
var out = new File(AEW_ROOT + "/harness/out/probe_v2.json"); out.encoding = "UTF-8"; out.open("w"); out.write(JSON.stringify(OUT, null, 1)); out.close();

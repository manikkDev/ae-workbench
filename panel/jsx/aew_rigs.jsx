// SPEC-V2 section 10: mask split, path follow, orbit rig, fake extrude, glass card, comp resize, luma matte, random palette colours,
// one-sided bezier ease, expression scan.
(function () {
    function num(x) { return typeof x === "number" && !isNaN(x); }
    function TG(L) { return L.property("ADBE Transform Group"); }
    function pathName(p) { var parts = [], x = p; while (x.parentProperty) { parts.unshift(x.name); x = x.parentProperty; } return parts.join(" > "); }
    function q(s) { return JSON.stringify(String(s)); }
    function slider(L, name, v) { var s = L.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); s.name = name; s.property(1).setValue(v); return s; }
    function selectAll(comp, layers) { var i; for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false; for (i = 0; i < layers.length; i++) if (!layers[i].locked) layers[i].selected = true; }

    // ---- mask.split
    AEW.def("mask.split", { label: "Split masks into layers", mutates: true, run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, k;
        if (sl.length !== 1) AEW.fail("Select exactly one layer with two or more masks");
        var L = sl[0], mp = L.property("ADBE Mask Parade");
        if (L.locked) AEW.fail("Layer '" + L.name + "' is locked");
        if (!mp || mp.numProperties < 2) AEW.fail("The layer needs two or more masks");
        var n = mp.numProperties, names = [], made = [];
        for (k = 1; k <= n; k++) names.push(mp.property(k).name);
        AEW.touch();
        for (k = 1; k <= n; k++) {
            var D = L.duplicate(), dm = D.property("ADBE Mask Parade");
            for (i = n; i >= 1; i--) if (i !== k) dm.property(i).remove();
            D.name = L.name + " - " + names[k - 1];
            if (made.length) D.moveBefore(made[made.length - 1]);
            made.push(D);
        }
        L.enabled = false;
        selectAll(comp, made);
        var out = []; for (k = 0; k < made.length; k++) out.push({ layer: made[k].name, index: made[k].index, mask: names[k] });
        return { pieces: out, original: L.name, originalHidden: true };
    } });

    // ---- path.track
    function firstPath(L) { // -> {ref: expression text to the path property, name}
        var mp = L.property("ADBE Mask Parade");
        if (mp && mp.numProperties) return { ref: "mask(" + q(mp.property(1).name) + ").maskPath", name: "mask " + mp.property(1).name };
        if (!(L instanceof ShapeLayer)) return null;
        var found = null;
        (function walk(g, ref) {
            var i, p;
            for (i = 1; i <= g.numProperties && !found; i++) {
                p = g.property(i);
                if (p.matchName === "ADBE Vector Shape - Group") found = { ref: ref + ".content(" + q(p.name) + ").path", name: "path " + p.name };
                else if (p.matchName === "ADBE Vector Group") walk(p.property("ADBE Vectors Group"), ref + ".content(" + q(p.name) + ")");
            }
        })(L.property("ADBE Root Vectors Group"), "thisLayer");
        if (found) found.ref = found.ref.replace(/^thisLayer\./, "");
        return found;
    }
    AEW.def("path.track", { label: "Follow a path", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, P = null, F = null, pth = null;
        if (sl.length !== 2) AEW.fail("Select two layers: one with a mask or shape path, and the layer that should follow it");
        for (i = 0; i < 2 && !P; i++) { var fp = firstPath(sl[i]); if (fp) { P = sl[i]; pth = fp; F = sl[1 - i]; } }
        if (!P) AEW.fail("Neither layer has a mask or a (non-parametric) shape path", "Convert rectangles/ellipses to Bezier paths first");
        var pos = TG(F).property("ADBE Position");
        if (F.locked) AEW.fail("Layer '" + F.name + "' is locked");
        if (F.parent) AEW.fail("'" + F.name + "' is parented; unparent it first");
        if (pos.dimensionsSeparated) AEW.fail("'" + F.name + "' has separated position dimensions");
        if (pos.expression) AEW.fail("'" + F.name + "' already has a position expression");
        var fd = comp.frameDuration;
        AEW.touch();
        var s = slider(F, "Progress", 0), sp = s.property(1);
        if (a.progressKeys !== false) { var lo = Math.min(F.inPoint, F.outPoint), hi = Math.max(F.inPoint, F.outPoint); sp.setValueAtTime(lo, 0); sp.setValueAtTime(Math.max(lo + fd, hi - fd), 100); }
        pos.expression = "var L = thisComp.layer(" + q(P.name) + ");\nvar pr = Math.max(0, Math.min(1, effect(\"Progress\")(\"ADBE Slider Control-0001\") / 100));\nL.toComp(L." + pth.ref + ".pointOnPath(pr));";
        var err = ""; try { err = pos.expressionError; } catch (e) {}
        if (err) throw new Error((/pointOnPath/.test(err) ? "pointOnPath is not available in this After Effects: " : "The follow expression failed: ") + err);
        return { follower: F.name, path: P.name + " (" + pth.name + ")", progressKeyed: a.progressKeys !== false, note: "For auto-orient, add a rotation expression using tangentOnPath, or use Layer > Transform > Auto-Orient." };
    } });

    // ---- rig.orbit
    AEW.def("rig.orbit", { label: "Orbit rig", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), R = a.radius === undefined ? 600 : a.radius, tilt = a.tilt || 0, todo = [], skipped = [], i;
        if (!num(R) || R <= 0 || R > 100000) AEW.fail("radius must be above 0");
        if (!num(tilt) || Math.abs(tilt) > 360) AEW.fail("tilt must be degrees within +/-360");
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], w = L.locked ? "locked" : ((L instanceof CameraLayer || L instanceof LightLayer || !L.hasVideo) ? "no picture" : (L.parent ? "parented" : ""));
            if (w) AEW.skip(skipped, L, w); else todo.push(L);
        }
        if (todo.length < 3) AEW.fail("Select three or more unlocked, unparented layers" + (skipped.length ? " (" + skipped.length + " skipped: " + skipped[0].why + ")" : ""));
        AEW.touch();
        var N = comp.layers.addNull(); N.name = AEW.uniqueLayerName(comp, "Orbit control"); N.threeDLayer = true;
        var nt = TG(N); nt.property("ADBE Position").setValue([comp.width / 2, comp.height / 2, 0]); nt.property("ADBE Rotate X").setValue(tilt);
        slider(N, "Spin (deg/sec)", a.spin === false ? 0 : 30);
        nt.property("ADBE Rotate Y").expression = 'value + effect("Spin (deg/sec)")("ADBE Slider Control-0001") * time';
        var ap = nt.property("ADBE Anchor Point").value, out = [];
        for (i = 0; i < todo.length; i++) {
            var M = todo[i], th = 360 * i / todo.length, r = th * Math.PI / 180;
            M.threeDLayer = true;
            M.setParentWithJump(N);
            TG(M).property("ADBE Position").setValue([ap[0] + R * Math.sin(r), ap[1], ap[2] - R * Math.cos(r)]);
            TG(M).property("ADBE Rotate Y").setValue(th); // front normal turns with the ring: faces outward
            out.push({ layer: M.name, angle: th });
        }
        N.moveBefore(todo[0]); AEW.selectOnly(comp, N);
        return { control: N.name, layers: out, radius: R, tilt: tilt, skipped: skipped };
    } });

    // ---- fake.extrude
    AEW.def("fake.extrude", { label: "Fake extrude", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), depth = a.depth === undefined ? 20 : a.depth, col = a.color ? AEW.rgb(a.color) : null, todo = [], skipped = [], i, k;
        if (!num(depth) || depth < 1 || depth > 1000) AEW.fail("depth must be 1..1000 px");
        if (!sl.length) AEW.fail("Select text or shape layers");
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], tg = TG(L), w = (!(L instanceof TextLayer) && !(L instanceof ShapeLayer)) ? "not a text or shape layer" : (L.locked ? "locked" : (L.threeDLayer ? "3D layer" : ""));
            if (!w) for (k = 1; k <= tg.numProperties; k++) { try { if (tg.property(k).numKeys || tg.property(k).expressionEnabled) { w = "transform is animated: extrude a static layer"; break; } } catch (e) {} }
            if (w) AEW.skip(skipped, L, w); else todo.push(L);
        }
        if (!todo.length) AEW.fail("Nothing to extrude: " + skipped[0].why);
        var n = Math.min(60, Math.ceil(depth)), step = depth / n, c = col || [0.15, 0.15, 0.15], out = [];
        AEW.touch();
        for (i = 0; i < todo.length; i++) {
            var S = todo[i], below = S, made = 0;
            for (k = 1; k <= n; k++) { // each copy goes under the previous one: nearest directly below the original, farthest lowest
                var D = S.duplicate();
                D.name = S.name + " extrude " + (k < 10 ? "0" : "") + k;
                D.moveAfter(below); below = D;
            }
            below = S;
            for (k = 1; k <= n; k++) {
                var C = comp.layer(S.index + k);
                C.parent = S; // compensated: the copy keeps its place, then moves k steps down-right in the parent's space
                var cp = TG(C).property("ADBE Position"), v = cp.value;
                cp.setValue([v[0] + step * k * 0.7071, v[1] + step * k * 0.7071, 0]);
                var fx = C.property("ADBE Effect Parade").addProperty("ADBE Fill"); fx.property("ADBE Fill-0002").setValue([c[0], c[1], c[2], 1]);
                C.shy = true; made++;
            }
            out.push({ layer: S.name, copies: made, step: step });
        }
        return { extruded: out, skipped: skipped, note: "Copies are parented to the original and marked shy; at most 60 copies per layer." };
    } });

    // ---- look.glass / look.glass.remove
    function roundRect(comp, name, w, h, x, y, fill, stroke) {
        var L = comp.layers.addShape(); L.name = name;
        var g = L.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group").property("ADBE Vectors Group"), r = g.addProperty("ADBE Vector Shape - Rect");
        r.property("ADBE Vector Rect Size").setValue([w, h]); r.property("ADBE Vector Rect Roundness").setValue(Math.min(w, h) * 0.12);
        if (stroke) { var st = g.addProperty("ADBE Vector Graphic - Stroke"); st.property("ADBE Vector Stroke Color").setValue([1, 1, 1, 1]); st.property("ADBE Vector Stroke Width").setValue(2); st.property("ADBE Vector Stroke Opacity").setValue(45); }
        if (fill) g.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue([1, 1, 1, 1]);
        TG(L).property("ADBE Anchor Point").setValue([0, 0]); TG(L).property("ADBE Position").setValue([x, y]);
        return L;
    }
    AEW.def("look.glass", { label: "Glass card", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), blur = a.blur === undefined ? 40 : a.blur, tint = a.tint ? AEW.rgb(a.tint) : [1, 1, 1], amt = a.tintAmount === undefined ? 12 : a.tintAmount, cards = [], skipped = [], i;
        if (!num(blur) || blur < 0 || blur > 1000) AEW.fail("blur must be 0..1000");
        if (!num(amt) || amt < 0 || amt > 100) AEW.fail("tintAmount must be 0..100");
        if (a.toSelected) {
            if (!sl.length) AEW.fail("Select the layers to put glass behind");
            for (i = 0; i < sl.length; i++) { var w = AEW.boundsWhy(sl[i]); if (w && w !== "locked") { AEW.skip(skipped, sl[i], w); continue; } var b = AEW.bounds(sl[i], comp.time); cards.push({ w: b.w + 48, h: b.h + 48, x: b.l + b.w / 2, y: b.t + b.h / 2, behind: sl[i] }); }
            if (!cards.length) AEW.fail("None of the selected layers has 2D bounds: " + skipped[0].why);
        } else cards.push({ w: Math.round(comp.width * 0.6), h: Math.round(comp.height * 0.4), x: comp.width / 2, y: comp.height / 2, above: sl.length ? sl[0] : null });
        AEW.touch();
        var out = [], all = [];
        for (i = 0; i < cards.length; i++) {
            var C = cards[i], k = AEW.uniqueLayerName(comp, "Glass blur").replace(/^Glass blur /, "");
            var adj = comp.layers.addSolid([1, 1, 1], "Glass blur " + k, comp.width, comp.height, comp.pixelAspect, comp.duration); adj.adjustmentLayer = true;
            var par = adj.property("ADBE Effect Parade"), gb = par.addProperty("ADBE Gaussian Blur 2"); gb.property("ADBE Gaussian Blur 2-0001").setValue(blur); gb.property("ADBE Gaussian Blur 2-0003").setValue(1);
            var fl = par.addProperty("ADBE Fill"); fl.property("ADBE Fill-0002").setValue([tint[0], tint[1], tint[2], 1]); fl.property("ADBE Fill-0005").setValue(amt / 100);
            var mt = roundRect(comp, "Glass matte " + k, C.w, C.h, C.x, C.y, true, false);
            var stk = a.stroke === false ? null : roundRect(comp, "Glass stroke " + k, C.w, C.h, C.x, C.y, false, true);
            // stack: stroke, matte, blur (the matte must sit directly above the layer it mattes)
            var anchor = C.behind || C.above;
            if (C.behind) { adj.moveAfter(C.behind); mt.moveBefore(adj); if (stk) stk.moveBefore(mt); }
            else if (anchor) { if (stk) stk.moveBefore(anchor); mt.moveBefore(anchor); adj.moveBefore(anchor); }
            else { mt.moveBefore(adj); if (stk) stk.moveBefore(mt); }
            adj.trackMatteType = TrackMatteType.ALPHA;
            out.push({ blur: adj.name, matte: mt.name, stroke: stk ? stk.name : null, size: [C.w, C.h], center: [C.x, C.y] });
            all.push(adj); all.push(mt); if (stk) all.push(stk);
        }
        return { cards: out, skipped: skipped };
    } });
    AEW.def("look.glass.remove", { label: "Remove glass cards", mutates: true, run: function () {
        var comp = AEW.needComp(), todo = [], skipped = [], i;
        for (i = 1; i <= comp.numLayers; i++) if (/^Glass (blur|matte|stroke) /.test(comp.layer(i).name)) { if (comp.layer(i).locked) AEW.skip(skipped, comp.layer(i), "locked"); else todo.push(comp.layer(i)); }
        if (!todo.length) AEW.fail(skipped.length ? "The glass layers are locked" : "No glass layers in this comp");
        var names = [];
        AEW.touch();
        for (i = todo.length - 1; i >= 0; i--) { names.unshift(todo[i].name); todo[i].remove(); }
        return { removed: names, skipped: skipped };
    } });

    // ---- comp.resize
    AEW.def("comp.resize", { label: "Resize comp", mutates: true, run: function (a) {
        var c = AEW.needComp(), w = a.width, h = a.height, i;
        if (!num(w) || !num(h) || w < 4 || h < 4 || w > 30000 || h > 30000 || Math.floor(w) !== w || Math.floor(h) !== h) AEW.fail("width and height must be whole numbers 4..30000");
        if (w === c.width && h === c.height) AEW.fail("The comp is already " + w + "x" + h);
        var ow = c.width, oh = c.height, s = Math.max(w / ow, h / oh) * 100, moved = [];
        AEW.touch();
        if (a.scaleLayers !== false) {
            var N = c.layers.addNull(); N.startTime = 0; TG(N).property("ADBE Position").setValue([ow / 2, oh / 2]);
            for (i = 1; i <= c.numLayers; i++) { var L = c.layer(i); if (L === N || L.index === N.index || L.parent) continue; var lk = L.locked; if (lk) L.locked = false; L.parent = N; moved.push({ L: L, lk: lk }); }
            c.width = w; c.height = h;
            TG(N).property("ADBE Position").setValue([w / 2, h / 2]); TG(N).property("ADBE Scale").setValue([s, s, 100]);
            for (i = 0; i < moved.length; i++) { moved[i].L.parent = null; if (moved[i].lk) moved[i].L.locked = true; } // compensated: transforms keep the fitted result
            N.remove();
        } else { c.width = w; c.height = h; }
        return { width: c.width, height: c.height, scaled: a.scaleLayers !== false, scale: a.scaleLayers !== false ? s : 100, layers: moved.length };
    } });

    // ---- layer.lumaMatte
    AEW.def("layer.lumaMatte", { label: "Luma matte", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp);
        if (sl.length !== 2) AEW.fail("Select two layers: the matte (upper) and the layer to matte (lower)");
        var M = sl[0], L = sl[1];
        if (L.locked || M.locked) AEW.fail("Layer '" + (L.locked ? L.name : M.name) + "' is locked");
        if (!L.hasVideo || !M.hasVideo || L instanceof CameraLayer || M instanceof CameraLayer || L instanceof LightLayer || M instanceof LightLayer) AEW.fail("Both layers need a picture");
        AEW.touch();
        if (M.index !== L.index - 1) M.moveBefore(L); // 17.5: the matte must sit directly above
        L.trackMatteType = a.invert ? TrackMatteType.LUMA_INVERTED : TrackMatteType.LUMA;
        return { matte: M.name, layer: L.name, inverted: !!a.invert, matteIndex: M.index, layerIndex: L.index };
    } });

    // ---- color.randomize
    AEW.def("color.randomize", { label: "Random palette colours", mutates: true, run: function (a) {
        var comp = AEW.needComp(), pal = a.palette, sl = AEW.sel(comp), jobs = [], skipped = [], i;
        if (!(pal instanceof Array) || pal.length < 1) AEW.fail("palette must hold one or more [r,g,b]");
        for (i = 0; i < pal.length; i++) AEW.rgb(pal[i], "palette[" + i + "]");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) { var p = AEW.colorPlan(sl[i], "auto"); if (typeof p === "string") AEW.skip(skipped, sl[i], p); else jobs.push({ L: sl[i], what: p }); }
        if (!jobs.length) AEW.fail("Nothing to colour: " + skipped[0].why);
        var seed = num(a.seed) ? Math.floor(Math.abs(a.seed)) % 2147483647 || 1 : (new Date().getTime() % 2147483646) + 1, st = seed, out = [], last = -1;
        function rnd() { st = (st * 16807) % 2147483647; return (st - 1) / 2147483646; }
        AEW.touch();
        for (i = 0; i < jobs.length; i++) {
            var k = Math.floor(rnd() * pal.length); if (pal.length > 1 && k === last) k = (k + 1) % pal.length; last = k; // no two neighbours alike
            var c = AEW.rgb(pal[k]);
            out.push({ layer: jobs[i].L.name, color: c, colored: AEW.colorDo(jobs[i].L, jobs[i].what, c, comp.time) });
        }
        return { colored: out, seed: seed, skipped: skipped };
    } });

    // ---- keys.easeSide
    AEW.def("keys.easeSide", { label: "Ease one side", mutates: true, run: function (a) {
        var comp = AEW.needComp(), side = a.side || "both", sp = comp.selectedProperties, jobs = [], skipped = [], notes = {}, i, k;
        if (side !== "in" && side !== "out" && side !== "both") AEW.fail("side must be in, out or both");
        var b = [a.x1, a.y1, a.x2, a.y2];
        if ((side !== "in" && (!num(b[0]) || !num(b[1]) || b[0] < 0 || b[0] > 1)) || (side !== "out" && (!num(b[2]) || !num(b[3]) || b[2] < 0 || b[2] > 1))) AEW.fail("Give x1,y1 (out side) and/or x2,y2 (in side) with x in 0..1");
        for (i = 0; i < sp.length; i++) {
            var p = sp[i]; if (p.propertyType !== PropertyType.PROPERTY || !p.numKeys || p.matchName === "ADBE Marker") continue;
            var ks = p.selectedKeys; if (!ks || !ks.length) continue;
            var L = AEW.ownerLayer(p); if (L.locked) { skipped.push({ layer: L.name, property: pathName(p), why: "locked" }); continue; }
            for (k = 0; k < ks.length; k++) {
                if (side !== "in" && ks[k] < p.numKeys) jobs.push({ p: p, a: ks[k], b: ks[k] + 1, out: true });
                if (side !== "out" && ks[k] > 1) jobs.push({ p: p, a: ks[k] - 1, b: ks[k], out: false });
            }
        }
        if (!jobs.length) AEW.fail(skipped.length ? "All selected keys are on locked layers" : "Select keyframes that have a neighbour on the eased side");
        AEW.touch();
        for (i = 0; i < jobs.length; i++) {
            var J = jobs[i], P = J.p, dt = P.keyTime(J.b) - P.keyTime(J.a), dv = AEW.segDelta(P, J.a, J.b), es = [], d, k0 = J.out ? J.a : J.b;
            var x = J.out ? Math.max(0.001, Math.min(1, b[0])) : Math.max(0, Math.min(0.999, b[2])), y = J.out ? b[1] : b[3];
            if (P.isSpatial && (y < 0 || y > 1)) { y = Math.max(0, Math.min(1, y)); notes["overshoot is not possible on a spatial path: y clamped to 0..1"] = 1; }
            if (J.out) P.setInterpolationTypeAtKey(k0, P.keyInInterpolationType(k0), KeyframeInterpolationType.BEZIER); else P.setInterpolationTypeAtKey(k0, KeyframeInterpolationType.BEZIER, P.keyOutInterpolationType(k0));
            P.setTemporalContinuousAtKey(k0, false); P.setTemporalAutoBezierAtKey(k0, false);
            for (d = 0; d < dv.length; d++) es.push(J.out ? new KeyframeEase((y / x) * dv[d] / dt, x * 100) : new KeyframeEase(((1 - y) / (1 - x)) * dv[d] / dt, (1 - x) * 100));
            if (J.out) P.setTemporalEaseAtKey(k0, P.keyInTemporalEase(k0), es); else P.setTemporalEaseAtKey(k0, es, P.keyOutTemporalEase(k0));
        }
        var nl = [], n; for (n in notes) if (notes.hasOwnProperty(n)) nl.push(n);
        return { sides: jobs.length, side: side, notes: nl, skipped: skipped };
    } });

    // ---- expr.scan (read-only)
    AEW.def("expr.scan", { label: "List expressions", run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), out = [], i;
        if (!sl.length) AEW.fail("Select the layers to scan");
        for (i = 0; i < sl.length; i++) (function (L) {
            AEW.walkProps(L, function (p) {
                var ex = ""; try { if (p.canSetExpression) ex = p.expression; } catch (e) {}
                if (!ex) return;
                var er = ""; try { er = p.expressionError; } catch (e2) {}
                out.push({ layer: L.name, index: L.index, property: pathName(p), matchName: p.matchName, expression: ex, enabled: p.expressionEnabled, error: er || null });
            });
        })(sl[i]);
        return { expressions: out, count: out.length };
    } });
})();

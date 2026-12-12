// v2 keyframe animation engine (SPEC-V2 section 3), cubic-bezier easing in both directions, and the expression library.
(function () {
    var BEZ = KeyframeInterpolationType.BEZIER, LIN = KeyframeInterpolationType.LINEAR, HOLD = KeyframeInterpolationType.HOLD;
    var DATA_DIR = (new File($.fileName)).parent.parent.fsName + "/data";
    function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
    function num(x) { return typeof x === "number" && !isNaN(x); }
    function easeDims(p) { if (p.isSpatial) return 1; var t = p.propertyValueType; return t === PropertyValueType.TwoD ? 2 : (t === PropertyValueType.ThreeD ? 3 : 1); }
    function arr(v) { return typeof v === "number" ? [v] : v; }
    function pathLen(p, a, b) { // arc length of the spatial bezier between two keys
        var P0 = arr(p.keyValue(a)), P3 = arr(p.keyValue(b)), to = p.keyOutSpatialTangent(a), ti = p.keyInSpatialTangent(b), n = P0.length, len = 0, prev = P0, s, d;
        for (s = 1; s <= 64; s++) {
            var u = s / 64, w0 = (1 - u) * (1 - u) * (1 - u), w1 = 3 * (1 - u) * (1 - u) * u, w2 = 3 * (1 - u) * u * u, w3 = u * u * u, pt = [], acc = 0;
            for (d = 0; d < n; d++) pt.push(w0 * P0[d] + w1 * (P0[d] + (to[d] || 0)) + w2 * (P3[d] + (ti[d] || 0)) + w3 * P3[d]);
            for (d = 0; d < n; d++) acc += (pt[d] - prev[d]) * (pt[d] - prev[d]);
            len += Math.sqrt(acc); prev = pt;
        }
        return len;
    }
    // Value change per temporal-ease dimension: path length for spatial properties, per component otherwise.
    AEW.segDelta = function (p, a, b) {
        if (p.isSpatial) return [pathLen(p, a, b)];
        var va = arr(p.keyValue(a)), vb = arr(p.keyValue(b)), n = easeDims(p), out = [], d;
        for (d = 0; d < n; d++) out.push(vb[d] - va[d]);
        return out;
    };
    // cubic-bezier(x1,y1,x2,y2) on the segment key a -> key b (SPEC-V2 section 2, ease.bezier). Returns a note or "".
    AEW.writeBezier = function (p, a, b, bz) {
        var note = "", x1 = clamp(bz[0], 0.001, 1), x2 = clamp(bz[2], 0, 0.999), y1 = bz[1], y2 = bz[3];
        if (p.isSpatial && (y1 < 0 || y1 > 1 || y2 < 0 || y2 > 1)) { y1 = clamp(y1, 0, 1); y2 = clamp(y2, 0, 1); note = "overshoot is not possible on a spatial path: y clamped to 0..1"; }
        p.setInterpolationTypeAtKey(a, p.keyInInterpolationType(a), BEZ);
        p.setInterpolationTypeAtKey(b, BEZ, p.keyOutInterpolationType(b));
        p.setTemporalContinuousAtKey(a, false); p.setTemporalAutoBezierAtKey(a, false);
        p.setTemporalContinuousAtKey(b, false); p.setTemporalAutoBezierAtKey(b, false);
        var dt = p.keyTime(b) - p.keyTime(a), dv = AEW.segDelta(p, a, b), oe = [], ie = [], d;
        for (d = 0; d < dv.length; d++) {
            var avg = dv[d] / dt;
            oe.push(new KeyframeEase((y1 / x1) * avg, x1 * 100));
            ie.push(new KeyframeEase(((1 - y2) / (1 - x2)) * avg, (1 - x2) * 100));
        }
        p.setTemporalEaseAtKey(a, p.keyInTemporalEase(a), oe);
        p.setTemporalEaseAtKey(b, ie, p.keyOutTemporalEase(b));
        return note;
    };
    AEW.readBezier = function (p, a, b) {
        if (p.keyOutInterpolationType(a) === HOLD) return { hold: true };
        if (p.keyOutInterpolationType(a) === LIN && p.keyInInterpolationType(b) === LIN) return { x1: 0, y1: 0, x2: 1, y2: 1, linear: true };
        var dv = AEW.segDelta(p, a, b), dt = p.keyTime(b) - p.keyTime(a), d = 0, i;
        for (i = 1; i < dv.length; i++) if (Math.abs(dv[i]) > Math.abs(dv[d])) d = i;
        var oe = p.keyOutTemporalEase(a)[d], ie = p.keyInTemporalEase(b)[d], avg = dv[d] / dt, x1 = oe.influence / 100, x2 = 1 - ie.influence / 100;
        if (Math.abs(avg) < 1e-9) return { x1: x1, y1: 0, x2: x2, y2: 1, flat: true };
        return { x1: x1, y1: oe.speed / avg * x1, x2: x2, y2: 1 - ie.speed / avg * (1 - x2) };
    };
    function pathName(p) { var parts = [], x = p; while (x.parentProperty) { parts.unshift(x.name); x = x.parentProperty; } return parts.join(" > "); }

    // ---- ease.bezier / ease.read
    function selectedPairs(comp) { // [{p, L, a, b}] for each selected key that has a next key
        var sp = comp.selectedProperties, out = [], i, k;
        for (i = 0; i < sp.length; i++) {
            var p = sp[i]; if (p.propertyType !== PropertyType.PROPERTY || !p.numKeys || p.matchName === "ADBE Marker") continue;
            var ks = p.selectedKeys; if (!ks || !ks.length) continue;
            for (k = 0; k < ks.length; k++) if (ks[k] < p.numKeys) out.push({ p: p, L: AEW.ownerLayer(p), a: ks[k], b: ks[k] + 1 });
        }
        return out;
    }
    function bzArgs(a) {
        var b = [a.x1, a.y1, a.x2, a.y2], i;
        for (i = 0; i < 4; i++) if (!num(b[i])) AEW.fail("x1, y1, x2, y2 must be numbers");
        if (b[0] < 0 || b[0] > 1 || b[2] < 0 || b[2] > 1) AEW.fail("x1 and x2 must be 0..1");
        if (b[1] < -5 || b[1] > 6 || b[3] < -5 || b[3] > 6) AEW.fail("y1 and y2 must be within -5..6");
        return b;
    }
    AEW.def("ease.bezier", { label: "Apply bezier ease", mutates: true, run: function (a) {
        var comp = AEW.needComp(), bz = bzArgs(a), pairs = selectedPairs(comp), todo = [], skipped = [], notes = {}, i;
        if (!pairs.length) AEW.fail("Select keyframes that have a following keyframe", "Select two or more keys in the timeline");
        for (i = 0; i < pairs.length; i++) if (pairs[i].L.locked) skipped.push({ layer: pairs[i].L.name, property: pathName(pairs[i].p), why: "locked" }); else todo.push(pairs[i]);
        if (!todo.length) AEW.fail("All selected keyframes are on locked layers");
        AEW.touch();
        for (i = 0; i < todo.length; i++) { var n = AEW.writeBezier(todo[i].p, todo[i].a, todo[i].b, bz); if (n) notes[n] = 1; }
        var nl = [], k; for (k in notes) if (notes.hasOwnProperty(k)) nl.push(k);
        return { pairs: todo.length, curve: { x1: bz[0], y1: bz[1], x2: bz[2], y2: bz[3] }, notes: nl, skipped: skipped };
    } });
    AEW.def("ease.read", { label: "Read ease", run: function () {
        var comp = AEW.needComp(), pairs = selectedPairs(comp);
        if (!pairs.length) AEW.fail("Select a keyframe that has a following keyframe");
        var r = AEW.readBezier(pairs[0].p, pairs[0].a, pairs[0].b);
        r.layer = pairs[0].L.name; r.property = pathName(pairs[0].p); r.key = pairs[0].a;
        return r;
    } });

    // ---- anim.apply
    var TRACK = { position: 1, x: 1, y: 1, scale: 1, rotation: 1, opacity: 1, blur: 1 };
    var NATURAL = { position: "ADBE Position", scale: "ADBE Scale", rotation: "ADBE Rotate Z", opacity: "ADBE Opacity" };
    function exprOf(pr) { return typeof pr.expression === "string" ? { prop: pr.prop, code: pr.expression } : { prop: pr.expression.prop, code: String(pr.expression.code || "") }; }
    function checkPreset(pr) {
        var i, k;
        if (!pr || typeof pr !== "object") AEW.fail("preset must be a preset object");
        if (pr.expression && (!pr.tracks || !pr.tracks.length)) { // loop preset: {expression:{prop, code}} (or expression string + prop)
            var ex = exprOf(pr);
            if (!NATURAL[ex.prop]) AEW.fail("An expression preset needs prop: position, scale, rotation or opacity");
            if (!ex.code) AEW.fail("The preset's expression is empty");
            return;
        }
        if (!(pr.tracks instanceof Array) || !pr.tracks.length) AEW.fail("preset has no tracks");
        for (i = 0; i < pr.tracks.length; i++) {
            var tr = pr.tracks[i], ks = tr.keys;
            if (!TRACK[tr.prop]) AEW.fail("Track " + (i + 1) + ": unknown prop '" + tr.prop + "'");
            if (!(ks instanceof Array) || ks.length < 2) AEW.fail("Track " + (i + 1) + " (" + tr.prop + ") needs 2 or more keys");
            for (k = 0; k < ks.length; k++) {
                var v = ks[k].v, isArr = v instanceof Array;
                if (!num(ks[k].t) || ks[k].t < 0 || ks[k].t > 1 || (k && ks[k].t <= ks[k - 1].t)) AEW.fail("Track " + (i + 1) + ": key times must rise within 0..1");
                if (tr.prop === "position" && !(isArr && v.length >= 2 && num(v[0]) && num(v[1]))) AEW.fail("Track " + (i + 1) + ": position values are [dx, dy]");
                if (tr.prop === "scale" && !(num(v) || (isArr && v.length >= 2 && num(v[0]) && num(v[1])))) AEW.fail("Track " + (i + 1) + ": scale values are a multiplier or [mx, my]");
                if (tr.prop !== "position" && tr.prop !== "scale" && !num(v)) AEW.fail("Track " + (i + 1) + ": " + tr.prop + " values are numbers");
            }
            if (tr.ease) for (k = 0; k < tr.ease.length; k++) {
                var e = tr.ease[k];
                if (e === null) continue;
                if (!(e instanceof Array) || e.length !== 4 || !num(e[0]) || !num(e[1]) || !num(e[2]) || !num(e[3]) || e[0] < 0 || e[0] > 1 || e[2] < 0 || e[2] > 1) AEW.fail("Track " + (i + 1) + ": ease " + (k + 1) + " must be [x1,y1,x2,y2] with x in 0..1");
            }
        }
    }
    AEW.animStart = function (L, comp, at, dur) {
        var lo = Math.min(L.inPoint, L.outPoint), hi = Math.max(L.inPoint, L.outPoint);
        if (at === "out") return hi - comp.frameDuration - dur; // the end key sits on the last visible frame
        if (at === "playhead") return comp.time;
        return lo;
    };
    function keyTimes(t0, dur, ks, fd) {
        var out = [], i, prev = -1e12;
        for (i = 0; i < ks.length; i++) {
            var raw = t0 + ks[i].t * dur, sn = Math.round(raw / fd) * fd;
            out.push(sn > prev + 1e-6 ? sn : raw); // keep frame-aligned keys unless two would merge
            prev = out[i];
        }
        return out;
    }
    function blurFx(L) { var par = L.property("ADBE Effect Parade"), i; for (i = 1; i <= par.numProperties; i++) if (par.property(i).matchName === "ADBE Gaussian Blur 2" && par.property(i).name === "AEW Blur") return par.property(i); return null; }
    function targetsFor(L, prop) { // -> [{p, kind, axis, name}] (p null for a blur that does not exist yet)
        var tg = L.property("ADBE Transform Group"), pos = tg.property("ADBE Position");
        if (prop === "position" || prop === "x" || prop === "y") {
            if (pos.dimensionsSeparated) {
                var o = [];
                if (prop !== "y") o.push({ p: tg.property("ADBE Position_0"), kind: "pos1", axis: 0, name: "X Position" });
                if (prop !== "x") o.push({ p: tg.property("ADBE Position_1"), kind: "pos1", axis: 1, name: "Y Position" });
                return o;
            }
            return [{ p: pos, kind: "pos", name: "Position" }];
        }
        if (prop === "blur") { var fx = blurFx(L); return [{ p: fx ? fx.property("ADBE Gaussian Blur 2-0001") : null, kind: "blur", name: "AEW Blur > Blurriness" }]; }
        return [{ p: tg.property(NATURAL[prop]), kind: prop, name: NATURAL[prop] === "ADBE Rotate Z" ? "Rotation" : prop.charAt(0).toUpperCase() + prop.substring(1) }];
    }
    function valueFor(t, prop, base, v, s, size, L) {
        var b, f, fx, fy;
        if (t.kind === "pos") {
            b = base.slice(0);
            if (prop === "position") { b[0] += v[0] * size[0] * s; b[1] += v[1] * size[1] * s; }
            else if (prop === "x") b[0] += v * size[0] * s; else b[1] += v * size[1] * s;
            return b;
        }
        if (t.kind === "pos1") return base + (prop === "position" ? v[t.axis] : v) * size[t.axis] * s;
        if (t.kind === "scale") {
            if (typeof v === "number") { fx = fy = Math.max(0, 1 + (v - 1) * s); } else { fx = Math.max(0, 1 + (v[0] - 1) * s); fy = Math.max(0, 1 + (v[1] - 1) * s); }
            f = typeof v === "number" ? fx : 1;
            return [base[0] * fx, base[1] * fy, L.threeDLayer ? base[2] * f : base[2]];
        }
        if (t.kind === "rotation") return base + v * s;
        if (t.kind === "opacity") return clamp(base * v, 0, 100); // not scaled by strength, as in the preview engine
        return Math.max(0, v * s); // blur px
    }
    AEW.def("anim.apply", { label: "Apply animation preset", mutates: true, run: function (a) {
        var comp = AEW.needComp(), pr = a.preset, fd = comp.frameDuration, i, j, k;
        checkPreset(pr);
        var at = a.at || (pr.group === "out" ? "out" : "in"), s = a.strength === undefined ? 1 : a.strength, df = a.durationFrames || pr.durationFrames || 12, ow = !!a.overwrite;
        if (at !== "in" && at !== "out" && at !== "playhead") AEW.fail("at must be in, out or playhead");
        if (!num(s) || s < 0.1 || s > 3) AEW.fail("strength must be 0.1..3");
        if (!num(df) || df < 1 || df > 10000) AEW.fail("durationFrames must be 1..10000");
        var sl = AEW.sel(comp), skipped = [], plan = [];
        if (!sl.length) AEW.fail("Select at least one layer");
        var dur = df * fd;
        for (i = 0; i < sl.length; i++) {
            var L = sl[i];
            if (L.locked) { AEW.skip(skipped, L, "locked"); continue; }
            if (L instanceof CameraLayer || L instanceof LightLayer) { AEW.skip(skipped, L, "camera/light"); continue; }
            if (!L.hasVideo) { AEW.skip(skipped, L, "no picture (audio only)"); continue; }
            if (pr.expression && (!pr.tracks || !pr.tracks.length)) { // loop presets that are an expression
                var eo = exprOf(pr), ep = L.property("ADBE Transform Group").property(NATURAL[eo.prop]);
                if (ep.expression) AEW.skip(skipped, L, eo.prop + " already has an expression");
                else if (eo.prop === "position" && ep.dimensionsSeparated) AEW.skip(skipped, L, "position is separated");
                else plan.push({ L: L, expr: ep, prop: eo.prop, code: eo.code.split("{{frames}}").join(String(df)).split("{{strength}}").join(String(s)) });
                continue;
            }
            var t0 = AEW.animStart(L, comp, at, dur), rc = L.sourceRectAtTime(t0, false), sc = L.property("ADBE Transform Group").property("ADBE Scale").valueAtTime(t0, false);
            var size = [Math.abs(rc.width * sc[0] / 100), Math.abs(rc.height * sc[1] / 100)], jobs = [], used = {};
            for (j = 0; j < pr.tracks.length; j++) {
                var tr = pr.tracks[j], times = keyTimes(t0, dur, tr.keys, fd), tg = targetsFor(L, tr.prop), why = "";
                for (k = 0; k < tg.length && !why; k++) {
                    var id = tg[k].name;
                    if (used[id]) why = "another track already animates " + id;
                    else if (tg[k].p && tg[k].p.expressionEnabled) why = id + " is driven by an expression";
                    else if (tg[k].p && !ow) for (var q = 0; q < times.length && !why; q++) { var nk = tg[k].p.numKeys ? tg[k].p.nearestKeyIndex(times[q]) : 0; if (nk && Math.abs(tg[k].p.keyTime(nk) - times[q]) < fd / 2) why = id + ": a key already exists at " + tg[k].p.keyTime(nk).toFixed(3) + "s (pass overwrite:true)"; }
                }
                if (why) { skipped.push({ layer: L.name, index: L.index, why: tr.prop + " track: " + why }); continue; }
                for (k = 0; k < tg.length; k++) {
                    used[tg[k].name] = 1;
                    var vals = [];
                    for (q = 0; q < times.length; q++) {
                        var base = tg[k].p ? tg[k].p.valueAtTime(times[q], true) : 0;
                        vals.push(valueFor(tg[k], tr.prop, base, tr.keys[q].v, s, size, L));
                    }
                    jobs.push({ t: tg[k], tr: tr, times: times, vals: vals });
                }
            }
            if (jobs.length) plan.push({ L: L, jobs: jobs, t0: t0 });
        }
        if (!plan.length) AEW.fail("Nothing to animate" + (skipped.length ? ": " + skipped[0].why : ""));
        AEW.touch();
        var out = [], notes = {};
        for (i = 0; i < plan.length; i++) {
            var P = plan[i];
            if (P.expr) { P.expr.expression = P.code; out.push({ layer: P.L.name, index: P.L.index, expression: P.prop, code: P.code }); continue; }
            var keyedOut = [];
            for (j = 0; j < P.jobs.length; j++) {
                var J = P.jobs[j], p = J.t.p;
                if (!p) { var fx = P.L.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"); fx.name = "AEW Blur"; p = fx.property("ADBE Gaussian Blur 2-0001"); }
                if (ow) for (k = p.numKeys; k >= 1; k--) for (q = 0; q < J.times.length; q++) if (Math.abs(p.keyTime(k) - J.times[q]) < fd / 2) { p.removeKey(k); break; }
                for (k = 0; k < J.times.length; k++) p.setValueAtTime(J.times[k], J.vals[k]);
                var idx = []; for (k = 0; k < J.times.length; k++) idx.push(p.nearestKeyIndex(J.times[k]));
                if (p.isSpatial) { var z = []; for (k = 0; k < arr(p.keyValue(idx[0])).length; k++) z.push(0); for (k = 0; k < idx.length; k++) { p.setSpatialAutoBezierAtKey(idx[k], false); p.setSpatialContinuousAtKey(idx[k], false); p.setSpatialTangentsAtKey(idx[k], z, z); } }
                for (k = 0; k + 1 < idx.length; k++) {
                    var ez = J.tr.ease && J.tr.ease[k];
                    if (ez) { var nt = AEW.writeBezier(p, idx[k], idx[k + 1], ez); if (nt) notes[nt] = 1; }
                    else { p.setInterpolationTypeAtKey(idx[k], p.keyInInterpolationType(idx[k]), LIN); p.setInterpolationTypeAtKey(idx[k + 1], LIN, p.keyOutInterpolationType(idx[k + 1])); }
                }
                keyedOut.push({ prop: J.tr.prop, property: J.t.name, keys: idx.length, times: J.times, values: J.vals });
            }
            out.push({ layer: P.L.name, index: P.L.index, start: P.t0, keyed: keyedOut });
        }
        var nl = [], nk2; for (nk2 in notes) if (notes.hasOwnProperty(nk2)) nl.push(nk2);
        return { layers: out, at: at, durationFrames: df, strength: s, notes: nl, skipped: skipped };
    } });

    // ---- expression library
    function library() {
        var f = new File(DATA_DIR + "/expressions.json");
        if (!f.exists) AEW.fail("Expression library not found (panel/data/expressions.json)", "Pass the library entry as 'entry'");
        f.encoding = "UTF-8"; f.open("r"); var j = JSON.parse(f.read()); f.close();
        return j instanceof Array ? j : (j.expressions || []);
    }
    function exprTargets(comp, entry, why) { // selected properties, else the entry's natural property on the selected layers
        var sp = comp.selectedProperties, out = [], skipped = [], i;
        for (i = 0; i < sp.length; i++) if (sp[i].propertyType === PropertyType.PROPERTY && sp[i].canSetExpression && sp[i].matchName !== "ADBE Marker") out.push(sp[i]);
        if (!out.length && entry) {
            var sl = AEW.sel(comp), nat = (entry.appliesTo || [])[0];
            if (!sl.length) AEW.fail("Select layers or properties");
            if (!NATURAL[nat] && nat !== "sourceText") AEW.fail("This expression applies to any property: select the properties first");
            for (i = 0; i < sl.length; i++) {
                var L = sl[i], p = null;
                if (nat === "sourceText") { if (L instanceof TextLayer) p = L.property("ADBE Text Properties").property("ADBE Text Document"); }
                else if (!(L instanceof LightLayer) && L.hasVideo) { p = L.property("ADBE Transform Group").property(NATURAL[nat]); if (nat === "position" && p.dimensionsSeparated) { AEW.skip(skipped, L, "position is separated"); continue; } }
                if (p) out.push(p); else AEW.skip(skipped, L, "has no " + nat);
            }
        }
        return { props: out, skipped: skipped };
    }
    AEW.exprCode = function (entry, params) {
        var defs = {}, i, ps = entry.params || [], missing = "";
        params = params || {};
        for (i = 0; i < ps.length; i++) defs[ps[i].id] = ps[i];
        var code = String(entry.code || "").replace(/\{\{(\w+)\}\}/g, function (all, id) {
            var v = params.hasOwnProperty(id) ? params[id] : (defs[id] ? defs[id]["default"] : undefined);
            if (v === undefined || v === null) { missing = id; return all; }
            if (typeof v === "number") {
                if (defs[id] && num(defs[id].min) && v < defs[id].min) AEW.fail("Parameter " + id + " is below its minimum " + defs[id].min);
                if (defs[id] && num(defs[id].max) && v > defs[id].max) AEW.fail("Parameter " + id + " is above its maximum " + defs[id].max);
                return String(v);
            }
            return String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/'/g, "\\'"); // strings sit inside quotes in the template
        });
        if (missing) AEW.fail("Missing parameter: " + missing);
        if (!code) AEW.fail("The expression is empty");
        return code;
    };
    AEW.def("expr.apply", { label: "Apply expression", mutates: true, run: function (a) {
        var comp = AEW.needComp(), entry = a.entry, i;
        if (!entry) { var lib = library(); for (i = 0; i < lib.length; i++) if (lib[i].id === a.id) entry = lib[i]; }
        if (!entry) AEW.fail("Unknown expression: " + a.id);
        var code = AEW.exprCode(entry, a.params), tg = exprTargets(comp, entry), todo = [], skipped = tg.skipped;
        for (i = 0; i < tg.props.length; i++) { var L = AEW.ownerLayer(tg.props[i]); if (L.locked) AEW.skip(skipped, L, "locked"); else todo.push(tg.props[i]); }
        if (!todo.length) AEW.fail("No property to apply the expression to" + (skipped.length ? ": " + skipped[0].why : ""));
        AEW.touch();
        var out = [];
        for (i = 0; i < todo.length; i++) {
            todo[i].expression = code;
            var err = ""; try { err = todo[i].expressionError; } catch (e) {}
            out.push({ layer: AEW.ownerLayer(todo[i]).name, property: pathName(todo[i]), error: err || null });
        }
        return { applied: out, id: entry.id || null, code: code, skipped: skipped };
    } });
    AEW.def("expr.remove", { label: "Remove expressions", mutates: true, run: function () {
        var comp = AEW.needComp(), sp = comp.selectedProperties, props = [], skipped = [], i;
        for (i = 0; i < sp.length; i++) if (sp[i].propertyType === PropertyType.PROPERTY && sp[i].canSetExpression && sp[i].expression) props.push(sp[i]);
        if (!props.length) { var sl = AEW.sel(comp); for (i = 0; i < sl.length; i++) AEW.walkProps(sl[i], function (p) { try { if (p.canSetExpression && p.expression) props.push(p); } catch (e) {} }); }
        var todo = [];
        for (i = 0; i < props.length; i++) { var L = AEW.ownerLayer(props[i]); if (L.locked) AEW.skip(skipped, L, "locked"); else todo.push(props[i]); }
        if (!todo.length) AEW.fail(skipped.length ? "Only locked layers carry expressions" : "No expressions on the selection");
        AEW.touch();
        var out = [];
        for (i = 0; i < todo.length; i++) { out.push({ layer: AEW.ownerLayer(todo[i]).name, property: pathName(todo[i]) }); todo[i].expression = ""; }
        return { removed: out, skipped: skipped };
    } });
    // Uses AE's own "Convert Expression to Keyframes" (no dialog). It keys every frame of the layer span, so a long layer gets many keys.
    AEW.def("expr.bake", { label: "Bake expressions to keyframes", mutates: true, run: function () {
        var comp = AEW.needComp(), sp = comp.selectedProperties, props = [], i, fd = comp.frameDuration;
        for (i = 0; i < sp.length; i++) if (sp[i].propertyType === PropertyType.PROPERTY && sp[i].canSetExpression && sp[i].expressionEnabled) props.push(sp[i]);
        if (!props.length) AEW.fail("Select properties that have an expression");
        var frames = 0;
        for (i = 0; i < props.length; i++) { var L = AEW.ownerLayer(props[i]); if (L.locked) AEW.fail("Layer '" + L.name + "' is locked"); frames += Math.abs(L.outPoint - L.inPoint) / fd; }
        if (frames > 3000) AEW.fail("That would create about " + Math.round(frames) + " keyframes", "Trim the layers or bake fewer properties at a time");
        var id = app.findMenuCommandId("Convert Expression to Keyframes");
        if (!id) AEW.fail("This After Effects version has no 'Convert Expression to Keyframes' command");
        if (!(app.project.activeItem instanceof CompItem) || app.project.activeItem.id !== comp.id) AEW.fail("Click the comp's timeline once, then run this again", "AE's command acts on the active timeline");
        AEW.touch();
        app.executeCommand(id);
        var out = [];
        for (i = 0; i < props.length; i++) {
            if (props[i].expressionEnabled || !props[i].numKeys) throw new Error("After Effects did not convert " + pathName(props[i]) + "; nothing was kept");
            out.push({ layer: AEW.ownerLayer(props[i]).name, property: pathName(props[i]), keys: props[i].numKeys });
        }
        return { baked: out };
    } });
})();

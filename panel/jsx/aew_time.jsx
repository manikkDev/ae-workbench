// v2 time tools: sequence, trim, move to playhead, split, reverse, freeze, loop, and keyframe moves (stretch, reverse, stagger).
(function () {
    var HOLD = KeyframeInterpolationType.HOLD, TOL = 1e-4;
    function span(L) { return { lo: Math.min(L.inPoint, L.outPoint), hi: Math.max(L.inPoint, L.outPoint) }; }
    function hasSourceTime(L) { // footage with motion or a precomp: time can be stretched/remapped
        return !!(L.source && L.source.duration > 0 && (L.source instanceof CompItem || (L.source.mainSource && !L.source.mainSource.isStill)) && (L.hasVideo || L.hasAudio));
    }
    AEW.ownerLayer = function (p) { return p.propertyGroup(p.propertyDepth); };

    // ---- keyframe snapshot / restore (shared with aew_anim and aew_project)
    AEW.keyGet = function (p, k) {
        var d = { t: p.keyTime(k), v: p.keyValue(k), it: p.keyInInterpolationType(k), ot: p.keyOutInterpolationType(k) };
        try { d.ie = p.keyInTemporalEase(k); d.oe = p.keyOutTemporalEase(k); d.tc = p.keyTemporalContinuous(k); d.ta = p.keyTemporalAutoBezier(k); } catch (e) { d.ie = null; }
        if (p.isSpatial) { d.ist = p.keyInSpatialTangent(k); d.ost = p.keyOutSpatialTangent(k); d.sc = p.keySpatialContinuous(k); d.sa = p.keySpatialAutoBezier(k); try { d.rv = p.keyRoving(k); } catch (e2) {} }
        try { d.sel = p.keySelected(k); } catch (e3) {}
        return d;
    };
    AEW.keyAttr = function (p, k, d) {
        p.setInterpolationTypeAtKey(k, d.it, d.ot);
        if (d.ie) { try { p.setTemporalEaseAtKey(k, d.ie, d.oe); } catch (e) {} try { p.setTemporalContinuousAtKey(k, d.tc); p.setTemporalAutoBezierAtKey(k, d.ta); } catch (e1) {} }
        if (d.ist) { try { p.setSpatialTangentsAtKey(k, d.ist, d.ost); p.setSpatialContinuousAtKey(k, d.sc); p.setSpatialAutoBezierAtKey(k, d.sa); } catch (e2) {} }
        if (d.sel) p.setSelectedAtKey(k, true);
    };
    function easeMap(arr, f) { var o = [], i; for (i = 0; i < arr.length; i++) o.push(f(arr[i])); return o; }
    // Move keys of one property. moves: [{k, t}] (t = new time); mode: null | {stretch:f} | {reverse:true}. Returns "" or why it cannot.
    AEW.keyMoveCheck = function (p, moves) {
        var moving = {}, i, j;
        for (i = 0; i < moves.length; i++) moving[moves[i].k] = 1;
        for (i = 0; i < moves.length; i++) for (j = 1; j <= p.numKeys; j++) if (!moving[j] && Math.abs(p.keyTime(j) - moves[i].t) < TOL) return "a moved key would land on an unselected key at " + p.keyTime(j).toFixed(3) + "s";
        return "";
    };
    AEW.keyMove = function (p, moves, mode) {
        var data = [], i, idx = [];
        for (i = 0; i < moves.length; i++) data.push(AEW.keyGet(p, moves[i].k));
        moves = moves.slice(0);
        var order = []; for (i = 0; i < moves.length; i++) order.push(i);
        order.sort(function (x, y) { return moves[y].k - moves[x].k; });
        for (i = 0; i < order.length; i++) p.removeKey(moves[order[i]].k);
        for (i = 0; i < data.length; i++) {
            var d = data[i];
            if (mode && mode.stretch && d.ie) { d.ie = easeMap(d.ie, function (e) { return new KeyframeEase(e.speed / mode.stretch, e.influence); }); d.oe = easeMap(d.oe, function (e) { return new KeyframeEase(e.speed / mode.stretch, e.influence); }); }
            if (mode && mode.reverse) {
                var sg = p.isSpatial ? 1 : -1, t1 = d.it, te = d.ie, ts = d.ist;
                d.it = d.ot; d.ot = t1;
                if (te) { d.ie = easeMap(d.oe, function (e) { return new KeyframeEase(sg * e.speed, e.influence); }); d.oe = easeMap(te, function (e) { return new KeyframeEase(sg * e.speed, e.influence); }); }
                if (ts) { d.ist = d.ost; d.ost = ts; }
            }
            p.setValueAtTime(moves[i].t, d.v);
        }
        for (i = 0; i < data.length; i++) idx.push(p.nearestKeyIndex(moves[i].t));
        for (i = 0; i < data.length; i++) AEW.keyAttr(p, p.nearestKeyIndex(moves[i].t), data[i]);
        for (i = 0; i < data.length; i++) if (data[i].rv) { try { p.setRovingAtKey(p.nearestKeyIndex(moves[i].t), true); } catch (e) {} }
        return idx;
    };
    // Selected keys grouped per property: [{p, layer, keys:[k...]}], plus layers that are locked.
    function selectedKeys(comp) {
        var sp = comp.selectedProperties, out = [], i;
        for (i = 0; i < sp.length; i++) {
            var p = sp[i];
            if (p.propertyType !== PropertyType.PROPERTY || !p.numKeys || p.matchName === "ADBE Marker") continue;
            var ks = p.selectedKeys; if (!ks || !ks.length) continue;
            out.push({ p: p, layer: AEW.ownerLayer(p), keys: ks.slice(0) });
        }
        return out;
    }
    function pathName(p) { var parts = [], x = p; while (x.parentProperty) { parts.unshift(x.name); x = x.parentProperty; } return parts.join(" > "); }
    function keyed(L) { // every keyframed property of a layer (markers and time remap excluded)
        var out = [];
        AEW.walkProps(L, function (p) {
            try {
                if (p.isSeparationFollower && !p.separationLeader.dimensionsSeparated) return; // hidden X/Y of a joined position
                if (p.isSeparationLeader && p.dimensionsSeparated) return; // keys live on X/Y
                if (p.numKeys && p.matchName !== "ADBE Marker" && p.matchName !== "ADBE Time Remapping") out.push(p);
            } catch (e) {}
        });
        return out;
    }
    // Shared driver for keys.reverse / keys.stagger / time.stretchKeys: plan per property, refuse what collides, then move.
    function moveSelected(label, planFn, mode) {
        var comp = AEW.needComp(), groups = selectedKeys(comp), plan = [], skipped = [], i;
        if (!groups.length) AEW.fail("No keyframes selected", "Select keyframes in the timeline first");
        for (i = 0; i < groups.length; i++) {
            var g = groups[i], nm = g.layer.name + " > " + pathName(g.p);
            if (g.layer.locked) { skipped.push({ layer: g.layer.name, property: pathName(g.p), why: "locked" }); continue; }
            var moves = planFn(g, comp);
            if (typeof moves === "string") { skipped.push({ layer: g.layer.name, property: pathName(g.p), why: moves }); continue; }
            var why = AEW.keyMoveCheck(g.p, moves);
            if (why) { skipped.push({ layer: g.layer.name, property: pathName(g.p), why: why }); continue; }
            plan.push({ g: g, moves: moves, name: nm });
        }
        if (!plan.length) AEW.fail("Nothing to move: " + skipped[0].why);
        var out = [];
        AEW.touch();
        for (i = 0; i < plan.length; i++) { AEW.keyMove(plan[i].g.p, plan[i].moves, mode); out.push({ layer: plan[i].g.layer.name, property: pathName(plan[i].g.p), keys: plan[i].moves.length }); }
        return { moved: out, skipped: skipped };
    }

    AEW.def("keys.reverse", { label: "Reverse keyframes", mutates: true, run: function () {
        return moveSelected("reverse", function (g) {
            if (g.keys.length < 2) return "select two or more keys on this property";
            var p = g.p, lo = p.keyTime(g.keys[0]), hi = p.keyTime(g.keys[g.keys.length - 1]), m = [], i;
            for (i = 0; i < g.keys.length; i++) m.push({ k: g.keys[i], t: lo + hi - p.keyTime(g.keys[i]) });
            return m;
        }, { reverse: true });
    } });

    AEW.def("keys.stagger", { label: "Stagger keyframes", mutates: true, run: function (a) {
        var off = a.offsetFrames;
        if (typeof off !== "number" || isNaN(off) || off === 0 || Math.abs(off) > 10000) AEW.fail("offsetFrames must be a non-zero number of frames");
        var comp = AEW.needComp(), groups = selectedKeys(comp), rank = {}, order = [], i;
        for (i = 0; i < groups.length; i++) if (!groups[i].layer.locked && !rank.hasOwnProperty(groups[i].layer.index)) { rank[groups[i].layer.index] = 0; order.push(groups[i].layer.index); }
        order.sort(function (x, y) { return x - y; });
        for (i = 0; i < order.length; i++) rank[order[i]] = i;
        var r = moveSelected("stagger", function (g, c) {
            var d = (rank[g.layer.index] || 0) * off * c.frameDuration, m = [], j;
            if (!d) return []; // first layer stays
            for (j = 0; j < g.keys.length; j++) m.push({ k: g.keys[j], t: g.p.keyTime(g.keys[j]) + d });
            return m;
        }, null);
        r.offsetFrames = off; r.layers = order.length;
        return r;
    } });

    AEW.def("time.stretchKeys", { label: "Stretch keyframes", mutates: true, run: function (a) {
        var pc = a.percent;
        if (typeof pc !== "number" || isNaN(pc) || pc < 1 || pc > 10000 || pc === 100) AEW.fail("percent must be 1..10000 and not 100");
        var comp = AEW.needComp(), groups = selectedKeys(comp), anchor = 1e12, i, j, f = pc / 100;
        for (i = 0; i < groups.length; i++) for (j = 0; j < groups[i].keys.length; j++) anchor = Math.min(anchor, groups[i].p.keyTime(groups[i].keys[j]));
        var r = moveSelected("stretch", function (g) {
            var m = [], k;
            for (k = 0; k < g.keys.length; k++) m.push({ k: g.keys[k], t: anchor + (g.p.keyTime(g.keys[k]) - anchor) * f });
            return m;
        }, { stretch: f });
        r.percent = pc; r.anchor = anchor;
        return r;
    } });

    function layerTargets(comp, extraWhy) { // -> {todo, skipped}; fails when nothing is selected
        var sl = AEW.sel(comp), todo = [], skipped = [], i, w;
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) { w = sl[i].locked ? "locked" : (extraWhy ? extraWhy(sl[i]) : ""); if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]); }
        if (!todo.length) AEW.fail("None of the selected layers can be changed: " + skipped[0].why);
        return { todo: todo, skipped: skipped };
    }
    function slide(L, d) { L.startTime += d; }

    AEW.def("time.sequence", { label: "Sequence layers", mutates: true, run: function (a) {
        var comp = AEW.needComp(), off = a.offsetFrames || 0, ov = a.overlapFrames || 0, order = a.order || "stack", from = a.from || "first", fd = comp.frameDuration, i;
        if (typeof off !== "number" || off < 0 || off > 100000) AEW.fail("offsetFrames must be 0 or more (0 = end to end)");
        if (typeof ov !== "number" || ov < 0) AEW.fail("overlapFrames must be 0 or more");
        if (order !== "stack" && order !== "reverse" && order !== "selection") AEW.fail("order must be stack, reverse or selection");
        if (from !== "playhead" && from !== "first") AEW.fail("from must be playhead or first");
        var t = layerTargets(comp), ls = t.todo.slice(0);
        if (order === "reverse") ls.reverse();
        if (order === "selection") { // comp.selectedLayers keeps click order
            var raw = comp.selectedLayers, keep = {}, o = []; for (i = 0; i < ls.length; i++) keep[ls[i].index] = 1;
            for (i = 0; i < raw.length; i++) if (keep[raw[i].index]) o.push(raw[i]);
            ls = o;
        }
        if (ls.length < 2 && from === "first") AEW.fail("Select two or more layers to sequence");
        AEW.touch();
        var prev = null, out = [];
        for (i = 0; i < ls.length; i++) {
            var s = span(ls[i]), target;
            if (i === 0) target = from === "playhead" ? comp.time : s.lo;
            else target = off > 0 ? prev.lo + off * fd : prev.hi - ov * fd;
            slide(ls[i], target - s.lo);
            prev = span(ls[i]);
            out.push({ layer: ls[i].name, inPoint: prev.lo, outPoint: prev.hi });
        }
        return { sequenced: out, offsetFrames: off, overlapFrames: ov, skipped: t.skipped };
    } });

    AEW.def("time.trim", { label: "Trim layers", mutates: true, run: function (a) {
        var comp = AEW.needComp(), to = a.to, fd = comp.frameDuration, plan = [], i;
        if (!{ workarea: 1, playheadIn: 1, playheadOut: 1, comp: 1 }[to]) AEW.fail("to must be workarea, playheadIn, playheadOut or comp");
        var t = layerTargets(comp, function (L) { return L.stretch < 0 ? "reversed layer" : ""; });
        for (i = 0; i < t.todo.length; i++) {
            var L = t.todo[i], s = span(L), ni = s.lo, no = s.hi, clamped = false;
            if (to === "workarea") { ni = comp.workAreaStart; no = comp.workAreaStart + comp.workAreaDuration; }
            else if (to === "comp") { ni = 0; no = comp.duration; }
            else if (to === "playheadIn") ni = comp.time; else no = comp.time;
            if (hasSourceTime(L) && !L.timeRemapEnabled) { // footage cannot extend past its source
                var a0 = L.startTime, a1 = L.startTime + L.source.duration * L.stretch / 100;
                if (ni < a0 - 1e-6) { ni = a0; clamped = true; } if (no > a1 + 1e-6) { no = a1; clamped = true; }
            }
            if (no - ni < fd - 1e-6) { AEW.skip(t.skipped, L, "the trim would leave less than one frame"); continue; }
            plan.push({ L: L, ni: ni, no: no, clamped: clamped });
        }
        if (!plan.length) AEW.fail("Nothing to trim: " + t.skipped[0].why);
        AEW.touch();
        var out = [];
        for (i = 0; i < plan.length; i++) {
            var p = plan[i];
            if (p.ni >= p.L.outPoint) { p.L.outPoint = p.no; p.L.inPoint = p.ni; } else { p.L.inPoint = p.ni; p.L.outPoint = p.no; }
            out.push({ layer: p.L.name, inPoint: p.L.inPoint, outPoint: p.L.outPoint, clampedToSource: p.clamped });
        }
        return { trimmed: out, to: to, skipped: t.skipped };
    } });

    AEW.def("time.moveTo", { label: "Move to playhead", mutates: true, run: function (a) {
        var comp = AEW.needComp(), edge = a.edge || "in", i;
        if (edge !== "in" && edge !== "out") AEW.fail("edge must be in or out");
        if (a.at !== undefined && a.at !== "playhead") AEW.fail("at must be playhead");
        var t = layerTargets(comp), out = [];
        AEW.touch();
        for (i = 0; i < t.todo.length; i++) { var s = span(t.todo[i]); slide(t.todo[i], comp.time - (edge === "in" ? s.lo : s.hi)); s = span(t.todo[i]); out.push({ layer: t.todo[i].name, inPoint: s.lo, outPoint: s.hi }); }
        return { moved: out, edge: edge, skipped: t.skipped };
    } });

    AEW.def("time.split", { label: "Split at playhead", mutates: true, run: function () {
        var comp = AEW.needComp(), tm = comp.time, fd = comp.frameDuration, i;
        var t = layerTargets(comp, function (L) {
            if (L.stretch < 0) return "reversed layer";
            var s = span(L); return (tm - s.lo < fd / 2 || s.hi - tm < fd / 2) ? "playhead is not inside the layer" : "";
        });
        AEW.touch();
        var out = [], made = [];
        for (i = 0; i < t.todo.length; i++) {
            var L = t.todo[i], hi = span(L).hi, D = L.duplicate();
            D.inPoint = tm; D.outPoint = hi; L.outPoint = tm; made.push(D); // 17.5 can slide the out point when the in point is set: set both
            out.push({ layer: L.name, first: [L.inPoint, L.outPoint], second: [D.inPoint, D.outPoint] });
        }
        for (i = 0; i < made.length; i++) out[i].secondIndex = made[i].index; // after every duplicate is in
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < made.length; i++) made[i].selected = true;
        return { split: out, at: tm, skipped: t.skipped };
    } });

    AEW.def("time.reverse", { label: "Time-reverse", mutates: true, run: function () {
        var comp = AEW.needComp(), plan = [], i, j;
        var t = layerTargets(comp, function (L) {
            if (L.timeRemapEnabled) return "time remapped (reverse the Time Remap keys instead)";
            if (L instanceof CameraLayer || L instanceof LightLayer) return keyed(L).length ? "" : "no keyframes to reverse";
            if (hasSourceTime(L)) return "";
            return keyed(L).length ? "" : "no source time and no keyframes to reverse";
        });
        for (i = 0; i < t.todo.length; i++) plan.push({ L: t.todo[i], stretch: hasSourceTime(t.todo[i]) && !(t.todo[i] instanceof CameraLayer || t.todo[i] instanceof LightLayer) });
        for (i = 0; i < plan.length; i++) if (!plan[i].stretch) { // keys mirrored around the visible span: first visible frame <-> last visible frame
            var s = span(plan[i].L), ps = keyed(plan[i].L), jobs = [], ok = true;
            for (j = 0; j < ps.length; j++) {
                var m = [], k; for (k = 1; k <= ps[j].numKeys; k++) m.push({ k: k, t: s.lo + (s.hi - comp.frameDuration) - ps[j].keyTime(k) });
                jobs.push({ p: ps[j], m: m });
            }
            plan[i].jobs = jobs;
        }
        AEW.touch();
        var out = [];
        for (i = 0; i < plan.length; i++) {
            var L = plan[i].L, s0 = span(L);
            if (plan[i].stretch) {
                var S = L.startTime;
                L.stretch = -L.stretch; L.startTime = s0.lo + s0.hi - S; // same comp span, source segment played backwards
                out.push({ layer: L.name, method: "stretch", stretch: L.stretch, inPoint: span(L).lo, outPoint: span(L).hi });
            } else {
                for (j = 0; j < plan[i].jobs.length; j++) AEW.keyMove(plan[i].jobs[j].p, plan[i].jobs[j].m, { reverse: true });
                out.push({ layer: L.name, method: "keyframes", properties: plan[i].jobs.length });
            }
        }
        return { reversed: out, skipped: t.skipped };
    } });

    AEW.def("time.freeze", { label: "Freeze frame", mutates: true, run: function () {
        var comp = AEW.needComp(), tm = comp.time, i;
        var t = layerTargets(comp, function (L) {
            if (!hasSourceTime(L) || !L.hasVideo || !L.canSetTimeRemapEnabled) return "not a footage or precomp layer with moving video";
            var s = span(L); return (tm < s.lo - 1e-6 || tm >= s.hi) ? "playhead is outside the layer" : "";
        });
        var plan = [];
        for (i = 0; i < t.todo.length; i++) {
            var L = t.todo[i];
            plan.push({ L: L, v: L.timeRemapEnabled ? L.property("ADBE Time Remapping").valueAtTime(tm, false) : (tm - L.startTime) * 100 / L.stretch, s: span(L) });
        }
        AEW.touch();
        var out = [];
        for (i = 0; i < plan.length; i++) {
            var P = plan[i], tr;
            P.L.timeRemapEnabled = true; tr = P.L.property("ADBE Time Remapping");
            tr.setValueAtTime(tm, P.v); // add the hold key first: removing every key would switch remapping off and hide the property
            for (var k = tr.numKeys; k >= 1; k--) if (Math.abs(tr.keyTime(k) - tm) > 1e-6) tr.removeKey(k);
            tr.setInterpolationTypeAtKey(1, HOLD, HOLD);
            P.L.inPoint = P.s.lo; P.L.outPoint = P.s.hi;
            out.push({ layer: P.L.name, sourceTime: P.v, at: tm });
        }
        return { frozen: out, skipped: t.skipped };
    } });

    var LOOP = { cycle: 1, pingpong: 1, offset: 1, "continue": 1 };
    AEW.def("time.loop", { label: "Loop", mutates: true, run: function (a) {
        var comp = AEW.needComp(), mode = a.mode || "cycle", on = a.on || "selectedProps", plan = [], skipped = [], i;
        if (!LOOP[mode]) AEW.fail("mode must be cycle, pingpong, offset or continue");
        if (on !== "selectedProps" && on !== "timeRemap") AEW.fail("on must be selectedProps or timeRemap");
        var ex = 'loopOut("' + mode + '")';
        if (on === "selectedProps") {
            var sp = comp.selectedProperties;
            for (i = 0; i < sp.length; i++) {
                var p = sp[i]; if (p.propertyType !== PropertyType.PROPERTY || !p.canSetExpression || p.matchName === "ADBE Marker") continue;
                var L = AEW.ownerLayer(p), w = L.locked ? "locked" : (p.numKeys < 2 ? "fewer than 2 keyframes" : (p.expression ? "already has an expression" : ""));
                if (w) skipped.push({ layer: L.name, property: pathName(p), why: w }); else plan.push({ p: p, L: L });
            }
            if (!plan.length) AEW.fail(skipped.length ? "Nothing to loop: " + skipped[0].why : "No properties selected", "Select keyframed properties (2+ keys) in the timeline");
        } else {
            var t = layerTargets(comp, function (L) {
                if (!hasSourceTime(L) || !L.canSetTimeRemapEnabled) return "not a footage or precomp layer";
                if (L.timeRemapEnabled && L.property("ADBE Time Remapping").expression) return "Time Remap already has an expression";
                if (L.timeRemapEnabled && L.property("ADBE Time Remapping").numKeys < 2) return "fewer than 2 Time Remap keys";
                return "";
            });
            for (i = 0; i < t.todo.length; i++) plan.push({ L: t.todo[i], remap: true });
            skipped = t.skipped;
        }
        AEW.touch();
        var out = [];
        for (i = 0; i < plan.length; i++) {
            if (plan[i].remap) {
                var R = plan[i].L; if (!R.timeRemapEnabled) R.timeRemapEnabled = true;
                R.property("ADBE Time Remapping").expression = ex;
                if (R.outPoint < comp.duration) R.outPoint = comp.duration; // looping is only visible once the layer runs past its source
                out.push({ layer: R.name, property: "Time Remap", expression: ex, outPoint: R.outPoint });
            } else { plan[i].p.expression = ex; out.push({ layer: plan[i].L.name, property: pathName(plan[i].p), expression: ex }); }
        }
        return { looped: out, mode: mode, skipped: skipped };
    } });
})();

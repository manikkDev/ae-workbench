// v2 text tools: animator presets (SPEC-V2 section 6), fonts used / font replace, case change, split into lines/words/characters.
(function () {
    function num(x) { return typeof x === "number" && !isNaN(x); }
    function docProp(L) { return L.property("ADBE Text Properties").property("ADBE Text Document"); }
    function staticWhy(L) { var p = docProp(L); return p.numKeys ? "source text is keyframed" : (p.expressionEnabled ? "source text has an expression" : ""); }
    function textTargets(comp, extra) {
        var sl = AEW.sel(comp), todo = [], skipped = [], i, w;
        if (!sl.length) AEW.fail("Select one or more text layers");
        for (i = 0; i < sl.length; i++) {
            w = !(sl[i] instanceof TextLayer) ? "not a text layer" : (sl[i].locked ? "locked" : (extra ? extra(sl[i]) : ""));
            if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]);
        }
        if (!todo.length) AEW.fail("None of the selected layers can be changed: " + skipped[0].why);
        return { todo: todo, skipped: skipped };
    }

    // ---- text.animate
    var BASED = { chars: 1, charsExcludingSpaces: 2, words: 3, lines: 4 };
    var SHAPE = { square: 1, rampUp: 2, rampDown: 3, triangle: 4, round: 5, smooth: 6 };
    var FROM = { opacity: ["ADBE Text Opacity", 1], position: ["ADBE Text Position 3D", 2], scale: ["ADBE Text Scale 3D", 2], rotation: ["ADBE Text Rotation", 1], tracking: ["ADBE Text Tracking Amount", 1], blur: ["ADBE Text Blur", 2] };
    var SEL = { start: ["ADBE Text Percent Start", [0, 100]], end: ["ADBE Text Percent End", [100, 0]], offset: ["ADBE Text Percent Offset", [-100, 100]] };
    function checkTextPreset(pr) {
        var k;
        if (!pr || typeof pr !== "object") AEW.fail("preset must be a text preset object");
        if (!pr.from || typeof pr.from !== "object") AEW.fail("preset.from is missing");
        var n = 0;
        for (k in pr.from) if (pr.from.hasOwnProperty(k)) {
            if (!FROM[k]) AEW.fail("Unknown animator property '" + k + "'");
            var v = pr.from[k];
            if (FROM[k][1] === 1 ? !num(v) : !(v instanceof Array && v.length >= 2 && num(v[0]) && num(v[1]))) AEW.fail("from." + k + " has the wrong shape");
            n++;
        }
        if (!n) AEW.fail("preset.from lists no properties");
        var sel = pr.selector || {};
        if (sel.animate && !SEL[sel.animate]) AEW.fail("selector.animate must be start, end or offset");
        if (sel.shape && !SHAPE[sel.shape]) AEW.fail("selector.shape must be square, rampUp, rampDown, triangle, round or smooth");
        if (pr.basedOn && !BASED[pr.basedOn]) AEW.fail("basedOn must be chars, words or lines");
        if (sel.values && !(sel.values instanceof Array && sel.values.length === 2 && num(sel.values[0]) && num(sel.values[1]))) AEW.fail("selector.values must be [a, b]");
        if (pr.ease && !(pr.ease instanceof Array && pr.ease.length === 4 && num(pr.ease[0]) && num(pr.ease[1]) && num(pr.ease[2]) && num(pr.ease[3]) && pr.ease[0] >= 0 && pr.ease[0] <= 1 && pr.ease[2] >= 0 && pr.ease[2] <= 1)) AEW.fail("ease must be [x1,y1,x2,y2] with x in 0..1");
    }
    AEW.def("text.animate", { label: "Text animation preset", mutates: true, run: function (a) {
        var comp = AEW.needComp(), pr = a.preset, fd = comp.frameDuration, i, k;
        checkTextPreset(pr);
        var at = a.at || (pr.group === "out" ? "out" : "in"), df = a.durationFrames || pr.durationFrames || 20;
        if (at !== "in" && at !== "out" && at !== "playhead") AEW.fail("at must be in, out or playhead");
        if (!num(df) || df < 1 || df > 10000) AEW.fail("durationFrames must be 1..10000");
        var t = textTargets(comp), sel = pr.selector || {}, anim = sel.animate || "start", vals = sel.values || SEL[anim][1], dur = df * fd, out = [];
        AEW.touch();
        for (i = 0; i < t.todo.length; i++) {
            var L = t.todo[i], an = L.property("ADBE Text Properties").property("ADBE Text Animators").addProperty("ADBE Text Animator"), names = [];
            an.name = pr.name || "AEW Text";
            var props = an.property("ADBE Text Animator Properties"), px = docProp(L).value.fontSize / 100; // preset px are authored for 100 px type
            for (k in pr.from) if (pr.from.hasOwnProperty(k)) {
                var p = props.addProperty(FROM[k][0]), v = pr.from[k];
                if (k === "position") v = [v[0] * px, v[1] * px, 0]; else if (k === "scale") v = [v[0], v[1], 100]; else if (k === "blur") v = [v[0] * px, v[1] * px];
                p.setValue(v); names.push(k);
            }
            var rs = an.property("ADBE Text Selectors").addProperty("ADBE Text Selector"), adv = rs.property("ADBE Text Range Advanced");
            adv.property("ADBE Text Range Type2").setValue(BASED[pr.basedOn || "chars"]);
            adv.property("ADBE Text Range Shape").setValue(SHAPE[sel.shape || "square"]);
            var sq = (sel.shape || "square") === "square"; // AE hides Smoothness unless Square, and Ease High/Low for Square
            if (!sq && num(sel.easeHigh)) adv.property("ADBE Text Levels Max Ease").setValue(sel.easeHigh);
            if (!sq && num(sel.easeLow)) adv.property("ADBE Text Levels Min Ease").setValue(sel.easeLow);
            if (sel.randomize !== undefined) adv.property("ADBE Text Randomize Order").setValue(sel.randomize ? 1 : 0);
            if (sq && num(sel.smoothness)) adv.property("ADBE Text Selector Smoothness").setValue(sel.smoothness);
            if (num(sel.start)) rs.property("ADBE Text Percent Start").setValue(sel.start);
            if (num(sel.end)) rs.property("ADBE Text Percent End").setValue(sel.end);
            if (num(sel.offset)) rs.property("ADBE Text Percent Offset").setValue(sel.offset);
            var kp = rs.property(SEL[anim][0]), t0 = AEW.animStart(L, comp, at, dur), t1 = t0 + dur;
            t0 = Math.round(t0 / fd) * fd; t1 = Math.round(t1 / fd) * fd;
            kp.setValueAtTime(t0, vals[0]); kp.setValueAtTime(t1, vals[1]);
            if (pr.ease) AEW.writeBezier(kp, kp.nearestKeyIndex(t0), kp.nearestKeyIndex(t1), pr.ease);
            if (pr.group === "loop") kp.expression = 'loopOut("cycle")';
            out.push({ layer: L.name, index: L.index, animator: an.name, props: names, selector: { animate: anim, values: vals, times: [t0, t1], basedOn: pr.basedOn || "chars", shape: sel.shape || "square", loop: pr.group === "loop" }, pxScale: px });
        }
        return { layers: out, at: at, durationFrames: df, skipped: t.skipped };
    } });

    // ---- fonts
    function eachText(fn) {
        var i, j, it;
        for (i = 1; i <= app.project.numItems; i++) { it = app.project.item(i); if (it instanceof CompItem) for (j = 1; j <= it.numLayers; j++) if (it.layer(j) instanceof TextLayer) fn(it.layer(j), it); }
    }
    AEW.def("text.fonts", { label: "Fonts used", run: function () {
        var map = {}, list = [], k;
        eachText(function (L, c) {
            var f = docProp(L).value.font;
            if (!map[f]) map[f] = { font: f, count: 0, layers: [] };
            map[f].count++; map[f].layers.push({ comp: c.name, compId: c.id, layer: L.name, index: L.index, keyed: docProp(L).numKeys > 0 });
        });
        for (k in map) if (map.hasOwnProperty(k)) list.push(map[k]);
        list.sort(function (x, y) { return y.count - x.count; });
        return { fonts: list, note: "Font of the first character at the layer's current source text; keyframed source text is listed with keyed:true." };
    } });
    AEW.def("text.replaceFont", { label: "Replace font", mutates: true, run: function (a) {
        if (!a.from || !a.to || typeof a.from !== "string" || typeof a.to !== "string") AEW.fail("from and to must be PostScript font names, e.g. ArialMT");
        if (a.from === a.to) AEW.fail("from and to are the same font");
        var todo = [], skipped = [], i;
        eachText(function (L, c) {
            if (docProp(L).value.font !== a.from) return;
            var w = L.locked ? "locked" : staticWhy(L);
            if (w) skipped.push({ comp: c.name, layer: L.name, index: L.index, why: w }); else todo.push({ L: L, c: c });
        });
        if (!todo.length) AEW.fail(skipped.length ? "Every layer using " + a.from + " is locked or animated" : "No text layer uses " + a.from);
        AEW.touch();
        var out = [];
        for (i = 0; i < todo.length; i++) {
            var p = docProp(todo[i].L), d = p.value; d.font = a.to; p.setValue(d);
            var got = p.value.font;
            // AE 17.5 cannot list installed fonts; a missing font is silently substituted, so the read-back is the test.
            if (got !== a.to) throw new Error("Font '" + a.to + "' is not available to After Effects (it substituted '" + got + "'); nothing was changed");
            out.push({ comp: todo[i].c.name, layer: todo[i].L.name, index: todo[i].L.index });
        }
        return { changed: out, from: a.from, to: a.to, substituted: false, skipped: skipped };
    } });

    // ---- case
    function titleCase(s) { return s.toLowerCase().replace(/(^|[\s\-\(\["'\/])([a-zà-þ])/g, function (m, p, c) { return p + c.toUpperCase(); }); }
    function sentenceCase(s) { return s.toLowerCase().replace(/(^\s*|[.!?\r\n]\s*)([a-zà-þ])/g, function (m, p, c) { return p + c.toUpperCase(); }); }
    AEW.def("text.case", { label: "Change case", mutates: true, run: function (a) {
        var comp = AEW.needComp(), mode = a.mode, i;
        var fn = { upper: function (s) { return s.toUpperCase(); }, lower: function (s) { return s.toLowerCase(); }, title: titleCase, sentence: sentenceCase }[mode];
        if (!fn) AEW.fail("mode must be upper, lower, title or sentence");
        var t = textTargets(comp, staticWhy), out = [];
        AEW.touch();
        for (i = 0; i < t.todo.length; i++) { var p = docProp(t.todo[i]), d = p.value, was = d.text; d.text = fn(was); p.setValue(d); out.push({ layer: t.todo[i].name, from: was, to: d.text }); }
        return { changed: out, mode: mode, note: "Per-character styling is replaced by the first character's style.", skipped: t.skipped };
    } });

    // ---- split
    function units(text, by) { // -> [{s, line, start}] with start = char index within its line
        var lines = text.split(/\r\n|\r|\n/), out = [], i, m, re;
        for (i = 0; i < lines.length; i++) {
            if (by === "lines") { if (lines[i].replace(/\s/g, "").length) out.push({ s: lines[i], line: i, start: 0 }); continue; }
            re = by === "words" ? /\S+/g : /\S/g;
            while ((m = re.exec(lines[i])) !== null) out.push({ s: m[0], line: i, start: m.index });
        }
        return { list: out, lines: lines };
    }
    AEW.def("text.split", { label: "Split text", mutates: true, run: function (a) {
        var comp = AEW.needComp(), by = a.by || "words", i, j;
        if (by !== "lines" && by !== "words" && by !== "chars") AEW.fail("by must be lines, words or chars");
        var t = textTargets(comp, function (L) {
            var w = staticWhy(L); if (w) return w;
            var pos = L.property("ADBE Transform Group").property("ADBE Position");
            if (pos.numKeys || pos.expressionEnabled || pos.dimensionsSeparated) return "position is animated or separated";
            try { if (docProp(L).value.boxText) return "paragraph (box) text"; } catch (e) {}
            if (L.threeDLayer) return "3D layer";
            return "";
        });
        var total = 0, plans = [];
        for (i = 0; i < t.todo.length; i++) { var u = units(docProp(t.todo[i]).value.text, by); if (u.list.length < 2) { AEW.skip(t.skipped, t.todo[i], "only one " + by.replace(/s$/, "")); continue; } total += u.list.length; plans.push({ L: t.todo[i], u: u }); }
        if (!plans.length) AEW.fail("Nothing to split: " + t.skipped[0].why);
        if (total > 200) AEW.fail("That would make " + total + " layers", "Split by words or lines, or split fewer layers at once");
        AEW.touch();
        var out = [], made = [];
        for (i = 0; i < plans.length; i++) {
            var L = plans[i].L, list = plans[i].u.list, lines = plans[i].u.lines, src = docProp(L).value, tg = L.property("ADBE Transform Group");
            var lead = src.autoLeading ? src.fontSize * 1.2 : src.leading, just = src.justification, sc = tg.property("ADBE Scale").value, rot = tg.property("ADBE Rotate Z").value * Math.PI / 180, pos = tg.property("ADBE Position").value;
            var M = L.duplicate(), mp = docProp(M), md, tm = comp.time;
            var measure = function (str, justif) { md = mp.value; md.text = str; md.justification = justif; mp.setValue(md); return M.sourceRectAtTime(tm, false); };
            var lineLeft = {}, names = [];
            for (j = 0; j < list.length; j++) {
                var U = list[j], lx;
                if (lineLeft[U.line] === undefined) { // where the line starts, in layer space, for the original justification
                    var rj = measure(lines[U.line], just), rl = measure(lines[U.line], ParagraphJustification.LEFT_JUSTIFY);
                    lineLeft[U.line] = rj.left - rl.left;
                }
                if (by === "lines") lx = lineLeft[U.line];
                else { // advance of the text before this unit (approximate: ignores kerning across the cut)
                    var whole = measure(lines[U.line].substring(0, U.start + U.s.length), ParagraphJustification.LEFT_JUSTIFY), own = measure(U.s, ParagraphJustification.LEFT_JUSTIFY);
                    lx = lineLeft[U.line] + (whole.left + whole.width) - (own.left + own.width);
                }
                var ly = U.line * lead, ox = lx * sc[0] / 100, oy = ly * sc[1] / 100;
                var N = L.duplicate(), np = docProp(N), nd = np.value;
                nd.text = U.s; nd.justification = ParagraphJustification.LEFT_JUSTIFY; np.setValue(nd);
                N.name = L.name + " - " + U.s;
                N.property("ADBE Transform Group").property("ADBE Position").setValue([pos[0] + ox * Math.cos(rot) - oy * Math.sin(rot), pos[1] + ox * Math.sin(rot) + oy * Math.cos(rot), pos.length > 2 ? pos[2] : 0]);
                N.moveBefore(L); made.push(N); names.push(N.name);
            }
            M.remove();
            L.enabled = false; // original kept, hidden
            out.push({ layer: L.name, by: by, layers: names, originalHidden: true });
        }
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < made.length; i++) made[i].selected = true;
        return { split: out, note: "Positions are measured by script and approximate: kerning across the cut and per-character styles are not exact.", skipped: t.skipped };
    } });
})();

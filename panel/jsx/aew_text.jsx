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
        var comp = AEW.needComp(), by = a.by || "words", order = a.order || "forward", i, j;
        if (by !== "lines" && by !== "words" && by !== "chars") AEW.fail("by must be lines, words or chars");
        if (order !== "forward" && order !== "reverse") AEW.fail("order must be forward or reverse");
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
            var lineLeft = {}, names = [], pieces = [];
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
                if (!a.keepAnimators) { var na = np.parentProperty.property("ADBE Text Animators"); while (na.numProperties) na.property(na.numProperties).remove(); }
                // forward: first piece on top; reverse: last piece on top
                if (order === "reverse" && pieces.length) N.moveBefore(pieces[pieces.length - 1]); else N.moveBefore(L);
                pieces.push(N); made.push(N); names.push(N.name);
            }
            M.remove();
            var ctl = null;
            if (a.controllerNull) {
                ctl = comp.layers.addNull(); ctl.name = AEW.uniqueLayerName(comp, L.name + " pieces");
                ctl.startTime = L.startTime; ctl.inPoint = Math.min(L.inPoint, L.outPoint); ctl.outPoint = Math.max(L.inPoint, L.outPoint);
                ctl.property("ADBE Transform Group").property("ADBE Position").setValue([pos[0], pos[1], 0]);
                if (L.parent) ctl.parent = L.parent;
                ctl.moveBefore(order === "reverse" ? pieces[pieces.length - 1] : pieces[0]);
                for (j = 0; j < pieces.length; j++) pieces[j].parent = ctl; // compensated: nothing moves
            }
            L.enabled = false; // original kept, hidden
            out.push({ layer: L.name, by: by, layers: names, originalHidden: true, controller: ctl ? ctl.name : null });
        }
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < made.length; i++) made[i].selected = true;
        return { split: out, note: "Positions are measured by script and approximate: kerning across the cut and per-character styles are not exact.", skipped: t.skipped };
    } });

    // ---- section 9: subtitles from entries, number counter
    AEW.def("subs.import", { label: "Import subtitles", mutates: true, run: function (a) {
        var comp = AEW.needComp(), es = a.entries, mx = a.maxEntries || 400, posn = a.position || "bottom", i;
        if (!(es instanceof Array) || !es.length) AEW.fail("entries must be a list of {start, end, text}");
        if (typeof mx !== "number" || mx < 1 || mx > 2000) AEW.fail("maxEntries must be 1..2000");
        if (es.length > mx) AEW.fail(es.length + " subtitles is more than maxEntries (" + mx + ")", "Split the file or raise maxEntries");
        if (posn !== "bottom" && posn !== "center" && posn !== "top") AEW.fail("position must be bottom, center or top");
        var size = a.size || Math.round(comp.height * 0.045), col = a.color ? AEW.rgb(a.color) : [1, 1, 1], use = [], skipped = [];
        if (typeof size !== "number" || size < 4 || size > 1000) AEW.fail("size must be 4..1000 px");
        for (i = 0; i < es.length; i++) {
            var e = es[i];
            if (!e || typeof e.start !== "number" || typeof e.end !== "number" || isNaN(e.start) || isNaN(e.end) || e.end <= e.start || e.start < 0) AEW.fail("Entry " + (i + 1) + ": start/end must be seconds with end > start");
            if (typeof e.text !== "string" || !e.text.replace(/\s/g, "").length) AEW.fail("Entry " + (i + 1) + ": text is empty");
            if (e.start >= comp.duration) skipped.push({ entry: i + 1, why: "starts after the comp ends" }); else use.push(e);
        }
        if (!use.length) AEW.fail("Every subtitle starts after the comp ends");
        AEW.touch();
        var out = [];
        for (i = 0; i < use.length; i++) {
            var t = comp.layers.addText(use[i].text.replace(/\r\n|\n/g, "\r")), dp = t.property("ADBE Text Properties").property("ADBE Text Document"), d = dp.value;
            d.fontSize = size; d.applyFill = true; d.fillColor = col; d.justification = ParagraphJustification.CENTER_JUSTIFY; dp.setValue(d);
            t.name = "Sub " + (i + 1 < 10 ? "00" : (i + 1 < 100 ? "0" : "")) + (i + 1);
            t.startTime = 0; t.inPoint = use[i].start; t.outPoint = Math.min(use[i].end, comp.duration);
            var rc = t.sourceRectAtTime(t.inPoint, false), tg = t.property("ADBE Transform Group"), y;
            tg.property("ADBE Anchor Point").setValue([rc.left + rc.width / 2, rc.top + rc.height / 2]);
            y = posn === "bottom" ? comp.height * 0.9 - rc.height / 2 : (posn === "top" ? comp.height * 0.1 + rc.height / 2 : comp.height / 2); // inside the 10% title-safe band
            tg.property("ADBE Position").setValue([comp.width / 2, y]);
            out.push({ L: t, layer: t.name, inPoint: t.inPoint, outPoint: t.outPoint });
        }
        for (i = 0; i < out.length; i++) { out[i].index = out[i].L.index; delete out[i].L; } // indices settle once every layer is in
        return { created: out.length, layers: out, skipped: skipped };
    } });

    var GROUP = { none: 1, comma: 1, dot: 1, indian: 1 };
    AEW.def("text.counter", { label: "Number counter", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl), fd = comp.frameDuration;
        var from = a.from === undefined ? 0 : a.from, to = a.to === undefined ? 100 : a.to, df = a.durationFrames || 60, dec = a.decimals || 0, gr = a.grouping || "none", at = a.at || "playhead";
        if (typeof from !== "number" || typeof to !== "number" || isNaN(from) || isNaN(to) || Math.abs(from) > 1e6 || Math.abs(to) > 1e6) AEW.fail("from and to must be numbers within +/-1,000,000 (Slider Control range)");
        if (typeof df !== "number" || df < 1 || df > 100000) AEW.fail("durationFrames must be 1..100000");
        if (typeof dec !== "number" || dec < 0 || dec > 6 || Math.floor(dec) !== dec) AEW.fail("decimals must be 0..6");
        if (!GROUP[gr]) AEW.fail("grouping must be none, comma, dot or indian");
        if (at !== "playhead" && at !== "in") AEW.fail("at must be playhead or in");
        var pre = JSON.stringify(String(a.prefix || "")), suf = JSON.stringify(String(a.suffix || ""));
        var th = gr === "dot" ? "." : ",", dp = gr === "dot" ? "," : ".";
        var ex = [
            'var v = effect("Count")("ADBE Slider Control-0001").value;',
            'var s = Math.abs(v).toFixed(' + dec + ').split(".");',
            'var n = s[0];',
            gr === "none" ? '' : (gr === "indian" ? 'if (n.length > 3) { n = n.slice(0, n.length - 3).replace(/\\B(?=(\\d{2})+(?!\\d))/g, "' + th + '") + "' + th + '" + n.slice(n.length - 3); }' : 'n = n.replace(/\\B(?=(\\d{3})+(?!\\d))/g, "' + th + '");'),
            'var neg = v < 0 && Number(s.join(".")) !== 0;',
            pre + ' + (neg ? "-" : "") + n + (s.length > 1 ? "' + dp + '" + s[1] : "") + ' + suf
        ].join("\n");
        AEW.touch();
        var t = comp.layers.addText(String(to)); t.name = AEW.uniqueLayerName(comp, "Counter");
        AEW.place(comp, t, sl, r);
        var sld = t.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); sld.name = "Count";
        var sp = sld.property("ADBE Slider Control-0001"), t0 = at === "in" ? t.inPoint : comp.time, t1 = t0 + df * fd;
        t0 = Math.round(t0 / fd) * fd; t1 = Math.round(t1 / fd) * fd;
        sp.setValueAtTime(t0, from); sp.setValueAtTime(t1, to);
        var src = t.property("ADBE Text Properties").property("ADBE Text Document");
        src.expression = ex;
        var err = ""; try { err = src.expressionError; } catch (e) {}
        if (err) throw new Error("The counter expression failed: " + err);
        var rc = t.sourceRectAtTime(t1, false), tg = t.property("ADBE Transform Group");
        tg.property("ADBE Anchor Point").setValue([rc.left + rc.width / 2, rc.top + rc.height / 2]); tg.property("ADBE Position").setValue([comp.width / 2, comp.height / 2]);
        return { layer: t.name, index: t.index, keys: [t0, t1], from: from, to: to, expression: ex };
    } });
})();

// AE Workbench animation preset engine: one preset JSON drives the CSS preview tile and the host command anim.apply.
// Pure functions, no DOM, no dependencies. Runs in CEP 10 (Chromium 74 / Node 12) and Node 22. ES2017 at most.
// API and every preview-vs-AE approximation: docs/research/k-presets-engine.md.
(function (root, factory) {
    if (typeof module === "object" && module && module.exports) module.exports = factory(); else root.AEWAnim = factory();
})(this, function () {
    "use strict";

    var PROPS = { position: 1, x: 1, y: 1, scale: 1, rotation: 1, opacity: 1, blur: 1 };
    var SPATIAL = { position: true, x: true, y: true }; // AE speed along a path cannot go negative: no y outside 0..1
    var CHANNEL = { position: "t", x: "t", y: "t", scale: "t", rotation: "t", opacity: "o", blur: "f" };
    var GROUPS = { "in": 1, out: 1, emphasis: 1, loop: 1 };
    var BLUR_REF_PX = 1000;      // preset blur px are authored for a 1000 px wide layer; the tile scales by sizePx / 1000
    var TEXT_REF_FONT_PX = 100;  // text preset px (position, blur) are authored for 100 px type
    var LINEAR = [1 / 3, 1 / 3, 2 / 3, 2 / 3];
    var MIN_INF = 0.001;         // AE keyframe influence is clamped to 0.1 %..100 %

    // ---------- cubic bezier (CSS cubic-bezier semantics: P0 = (0,0), P3 = (1,1)) ----------
    function coeffs(p1, p2) { var c = 3 * p1, b = 3 * (p2 - p1) - c; return [1 - c - b, b, c]; }
    function bezier(x1, y1, x2, y2) {
        if (Array.isArray(x1)) { y1 = x1[1]; x2 = x1[2]; y2 = x1[3]; x1 = x1[0]; }
        var cx = coeffs(x1, x2), cy = coeffs(y1, y2);
        function bx(s) { return ((cx[0] * s + cx[1]) * s + cx[2]) * s; }
        function dbx(s) { return (3 * cx[0] * s + 2 * cx[1]) * s + cx[2]; }
        function by(s) { return ((cy[0] * s + cy[1]) * s + cy[2]) * s; }
        function solve(x) { // Newton from s = x, bisection fallback (bx is monotone when x1, x2 are in 0..1)
            var s = x, i, e, d, lo = 0, hi = 1;
            for (i = 0; i < 8; i++) {
                e = bx(s) - x;
                if (Math.abs(e) < 1e-9) return s;
                d = dbx(s);
                if (Math.abs(d) < 1e-7) break;
                s -= e / d;
                if (s < 0 || s > 1) break;
            }
            s = x;
            for (i = 0; i < 60; i++) { e = bx(s) - x; if (Math.abs(e) < 1e-10) break; if (e > 0) hi = s; else lo = s; s = (lo + hi) / 2; }
            return s;
        }
        var f = function (t) { return t <= 0 ? 0 : t >= 1 ? 1 : by(solve(t)); };
        f.bx = bx; f.by = by; f.solve = solve;
        return f;
    }
    var bezCache = {};
    function bez(c) { var k = c.join(","); return bezCache[k] || (bezCache[k] = bezier(c[0], c[1], c[2], c[3])); }

    // Points along the curve for drawing: [{x, y}] at n + 1 parameter steps (x is monotone for valid curves).
    function sampleCurve(curve, n) {
        n = n > 0 ? n | 0 : 32;
        var f = bez(curve), out = [], k;
        for (k = 0; k <= n; k++) out.push({ x: f.bx(k / n), y: f.by(k / n) });
        return out;
    }

    // The part of a timing curve between x = a and x = b, renormalised to the unit square (still a cubic bezier).
    function subCurve(curve, a, b) {
        var f = bez(curve), s0 = f.solve(a), s1 = f.solve(b);
        var P = [[0, 0], [curve[0], curve[1]], [curve[2], curve[3]], [1, 1]];
        function split(pts, s) { // de Casteljau: returns [left, right]
            var l = function (p, q) { return [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]; };
            var a1 = l(pts[0], pts[1]), b1 = l(pts[1], pts[2]), c1 = l(pts[2], pts[3]), a2 = l(a1, b1), b2 = l(b1, c1), m = l(a2, b2);
            return [[pts[0], a1, a2, m], [m, b2, c1, pts[3]]];
        }
        var right = split(P, s0)[1], seg = s0 < 1 ? split(right, (s1 - s0) / (1 - s0))[0] : [P[3], P[3], P[3], P[3]];
        var dx = seg[3][0] - seg[0][0], dy = seg[3][1] - seg[0][1];
        if (Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9) return LINEAR.slice();
        function nx(p) { return Math.min(1, Math.max(0, (p[0] - seg[0][0]) / dx)); }
        function ny(p) { return (p[1] - seg[0][1]) / dy; }
        return [nx(seg[1]), ny(seg[1]), nx(seg[2]), ny(seg[2])];
    }

    // ---------- AE temporal ease <-> cubic bezier (spec section 2, ease.bezier) ----------
    // dv: value change of the segment (number, or array per dimension for non-spatial multi-dimensional props; path length
    // for spatial props). dt: segment duration (seconds; speeds come out in units per second).
    function mapDv(dv, fn) { return Array.isArray(dv) ? dv.map(fn) : fn(dv); }
    function easeToAe(curve, dv, dt) {
        var oi = Math.min(1, Math.max(MIN_INF, curve[0])), ii = Math.min(1, Math.max(MIN_INF, 1 - curve[2]));
        return {
            out: { influence: oi * 100, speed: mapDv(dv, function (d) { return curve[1] / oi * d / dt; }) },
            "in": { influence: ii * 100, speed: mapDv(dv, function (d) { return (1 - curve[3]) / ii * d / dt; }) }
        };
    }
    function aeToEase(out, inn, dv, dt) {
        var i = 0, d = dv, so = out.speed, si = inn.speed;
        if (Array.isArray(dv)) { while (i < dv.length - 1 && !dv[i]) i++; d = dv[i]; }
        if (Array.isArray(so)) so = so[i];
        if (Array.isArray(si)) si = si[i];
        var x1 = out.influence / 100, x2 = 1 - inn.influence / 100;
        if (!d) return [x1, 0, x2, 1]; // no value change: y cannot be recovered, return a flat curve
        return [x1, so * x1 * dt / d, x2, 1 - si * (1 - x2) * dt / d];
    }

    // ---------- validation ----------
    function isNum(v) { return typeof v === "number" && isFinite(v); }
    function isVec(v, n) { if (!Array.isArray(v) || v.length !== n) return false; for (var i = 0; i < n; i++) if (!isNum(v[i])) return false; return true; }
    function curveProblems(c, where, spatial) {
        var p = [];
        if (!isVec(c, 4)) return [where + ": ease must be [x1,y1,x2,y2]"];
        if (c[0] < 0 || c[0] > 1 || c[2] < 0 || c[2] > 1) p.push(where + ": curve x outside 0..1");
        else {
            if (c[0] < MIN_INF || c[2] > 1 - MIN_INF) p.push(where + ": x1 >= 0.001 and x2 <= 0.999 needed (AE influence >= 0.1 %)");
            if (c[0] > c[2] + 1e-9) p.push(where + ": x1 > x2 (AE would rescale out+in influence above 100 %)");
        }
        if (spatial && (c[1] < 0 || c[1] > 1 || c[3] < 0 || c[3] > 1)) p.push(where + ": spatial property curve y outside 0..1 (AE speed along a path cannot go negative)");
        return p;
    }
    function valueProblem(prop, v) {
        if (prop === "position") return isVec(v, 2) ? "" : "v must be [dx,dy]";
        if (prop === "scale") return (isNum(v) && v >= 0) || (isVec(v, 2) && v[0] >= -10 && v[1] >= -10) ? "" : "v must be a multiplier or [sx,sy]";
        if (prop === "opacity" || prop === "blur") return isNum(v) && v >= 0 ? "" : "v must be a number >= 0";
        return isNum(v) ? "" : "v must be a number";
    }
    function tracksProblems(tracks, label) {
        var p = [], seen = {}, i, k;
        if (!Array.isArray(tracks) || !tracks.length) return [label + " must be a non-empty array"];
        for (i = 0; i < tracks.length; i++) {
            var tr = tracks[i] || {}, w = label + "[" + i + "] " + tr.prop, keys = tr.keys;
            if (!PROPS[tr.prop]) { p.push(label + "[" + i + "]: unknown prop '" + tr.prop + "'"); continue; }
            if (seen[tr.prop]) p.push(w + ": duplicate track");
            seen[tr.prop] = true;
            if (!Array.isArray(keys) || keys.length < 2) { p.push(w + ": needs at least 2 keys"); continue; }
            for (k = 0; k < keys.length; k++) {
                var key = keys[k] || {};
                if (!isNum(key.t) || key.t < 0 || key.t > 1) p.push(w + " key " + k + ": t out of 0..1");
                else if (k && isNum(keys[k - 1].t) && key.t <= keys[k - 1].t) p.push(w + " key " + k + ": keys not sorted by t");
                var vp = valueProblem(tr.prop, key.v);
                if (vp) p.push(w + " key " + k + ": " + vp);
            }
            if (!Array.isArray(tr.ease) || tr.ease.length !== keys.length - 1) p.push(w + ": ease count " + (Array.isArray(tr.ease) ? tr.ease.length : 0) + " != keys - 1 (" + (keys.length - 1) + ")");
            else for (k = 0; k < tr.ease.length; k++) p = p.concat(curveProblems(tr.ease[k], w + " ease " + k, SPATIAL[tr.prop]));
        }
        if (seen.position && (seen.x || seen.y)) p.push(label + ": position and x/y tracks together are ambiguous");
        return p;
    }
    function validatePreset(pr) {
        var p = [];
        if (!pr || typeof pr !== "object") return ["preset is not an object"];
        if (!pr.id || typeof pr.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(pr.id)) p.push("id must be lower-case letters, digits and dashes");
        if (!pr.name || typeof pr.name !== "string") p.push("name missing");
        if (!GROUPS[pr.group]) p.push("group must be in, out, emphasis or loop");
        if (!(pr.durationFrames >= 1 && pr.durationFrames <= 900 && pr.durationFrames % 1 === 0)) p.push("durationFrames must be an integer 1..900");
        if (pr.tags !== undefined && !Array.isArray(pr.tags)) p.push("tags must be an array");
        if (pr.expression !== undefined) { // loop as an expression: {prop, expression: "code"} (the shape aew_anim.jsx reads)
            if (pr.group !== "loop") p.push("only loop presets may carry an expression");
            if (["position", "scale", "rotation", "opacity"].indexOf(pr.prop) < 0) p.push("prop must be position, scale, rotation or opacity for an expression preset");
            if (typeof pr.expression !== "string" || !pr.expression) p.push("expression must be a non-empty string");
            if (pr.tracks !== undefined) p.push("an expression preset has previewTracks, not tracks");
            p = p.concat(tracksProblems(pr.previewTracks, "previewTracks"));
        } else p = p.concat(tracksProblems(pr.tracks, "tracks"));
        return p;
    }

    var TEXT_FROM = { opacity: 1, position: 2, scale: 2, rotation: 1, tracking: 1, blur: 2 };
    var SHAPES = { square: 1, rampUp: 1, rampDown: 1, triangle: 1, round: 1, smooth: 1 };
    var SEL_RANGE = { start: [0, 100], end: [0, 100], offset: [-100, 100] };
    var SEL_DEFAULT_VALUES = { start: [0, 100], end: [100, 0], offset: [-100, 100] };
    function validateTextPreset(pr) {
        var p = [], k;
        if (!pr || typeof pr !== "object") return ["preset is not an object"];
        if (!pr.id || !/^[a-z0-9][a-z0-9-]*$/.test(pr.id)) p.push("id must be lower-case letters, digits and dashes");
        if (!pr.name) p.push("name missing");
        if (["in", "out", "loop"].indexOf(pr.group) < 0) p.push("group must be in, out or loop");
        if (!(pr.durationFrames >= 1 && pr.durationFrames <= 900 && pr.durationFrames % 1 === 0)) p.push("durationFrames must be an integer 1..900");
        if (["chars", "words", "lines"].indexOf(pr.basedOn) < 0) p.push("basedOn must be chars, words or lines");
        var from = pr.from || {}, n = 0;
        for (k in from) if (Object.prototype.hasOwnProperty.call(from, k)) {
            n++;
            if (!TEXT_FROM[k]) p.push("from: unknown property '" + k + "'");
            else if (TEXT_FROM[k] === 1 ? !isNum(from[k]) : !isVec(from[k], 2)) p.push("from." + k + ": wrong shape");
        }
        if (!n) p.push("from must list at least one property");
        var s = pr.selector || {};
        if (!SEL_RANGE[s.animate]) p.push("selector.animate must be start, end or offset");
        if (!SHAPES[s.shape]) p.push("selector.shape must be square, rampUp, rampDown, triangle, round or smooth");
        ["easeHigh", "easeLow"].forEach(function (f) { if (s[f] !== undefined && !(isNum(s[f]) && s[f] >= -100 && s[f] <= 100)) p.push("selector." + f + " must be -100..100"); });
        if (s.smoothness !== undefined && !(isNum(s.smoothness) && s.smoothness >= 0 && s.smoothness <= 100)) p.push("selector.smoothness must be 0..100");
        if (s.randomize !== undefined && typeof s.randomize !== "boolean") p.push("selector.randomize must be true or false");
        ["start", "end", "offset"].forEach(function (f) {
            if (s[f] !== undefined && !(isNum(s[f]) && s[f] >= SEL_RANGE[f][0] && s[f] <= SEL_RANGE[f][1])) p.push("selector." + f + " out of range");
        });
        if (s.values !== undefined) {
            if (!isVec(s.values, 2)) p.push("selector.values must be [a,b]");
            else if (SEL_RANGE[s.animate] && (Math.min(s.values[0], s.values[1]) < SEL_RANGE[s.animate][0] || Math.max(s.values[0], s.values[1]) > SEL_RANGE[s.animate][1])) p.push("selector.values out of range for " + s.animate);
        }
        p = p.concat(curveProblems(pr.ease, "ease", true)); // selector values are clamped by AE, so no overshoot
        if (pr.group === "loop") {
            if (s.animate !== "offset") p.push("loop text presets must animate offset");
            if (isVec(pr.ease, 4) && (Math.abs(pr.ease[0] - pr.ease[1]) > 1e-3 || Math.abs(pr.ease[2] - pr.ease[3]) > 1e-3)) p.push("loop text presets need a linear ease");
        }
        return p;
    }

    // ---------- track evaluation ----------
    function clampStrength(s) { return isNum(s) ? Math.min(3, Math.max(0.1, s)) : 1; }
    // Strength, as aew_anim.jsx applies it: position, rotation and blur are multiplied; scale and opacity multipliers have
    // their deviation from 1 multiplied (scale may go negative = flipped, like AE; opacity is clamped later).
    function strengthen(prop, v, s) {
        if (s === 1) return v;
        if (prop === "scale" || prop === "opacity") return Array.isArray(v) ? v.map(function (c) { return 1 + (c - 1) * s; }) : 1 + (v - 1) * s;
        if (prop === "blur") return Math.max(0, v * s);
        return Array.isArray(v) ? v.map(function (c) { return c * s; }) : v * s;
    }
    function lerp(a, b, p) {
        if (Array.isArray(a)) return a.map(function (c, i) { return c + (b[i] - c) * p; });
        return a + (b - a) * p;
    }
    function valueAt(track, t) {
        var keys = track.keys, n = keys.length, i;
        if (t <= keys[0].t) return keys[0].v;
        if (t >= keys[n - 1].t) return keys[n - 1].v;
        for (i = 0; i < n - 1 && t > keys[i + 1].t; i++) { /* find segment */ }
        if (t === keys[i + 1].t) return keys[i + 1].v;
        return lerp(keys[i].v, keys[i + 1].v, bez(track.ease[i])((t - keys[i].t) / (keys[i + 1].t - keys[i].t)));
    }
    // Composite state of a set of tracks at time t: {tx, ty (fractions of own size), r (deg), sx, sy, o, blur (px)}.
    function stateAt(tracks, t, s) {
        var st = { tx: 0, ty: 0, r: 0, sx: 1, sy: 1, o: 1, blur: 0 };
        tracks.forEach(function (tr) {
            var v = strengthen(tr.prop, valueAt(tr, t), s);
            if (tr.prop === "position") { st.tx += v[0]; st.ty += v[1]; }
            else if (tr.prop === "x") st.tx += v;
            else if (tr.prop === "y") st.ty += v;
            else if (tr.prop === "rotation") st.r += v;
            else if (tr.prop === "scale") { if (Array.isArray(v)) { st.sx *= v[0]; st.sy *= v[1]; } else { st.sx *= v; st.sy *= v; } }
            else if (tr.prop === "opacity") st.o *= v;
            else if (tr.prop === "blur") st.blur += v;
        });
        st.o = Math.min(1, Math.max(0, st.o)); // AE clamps opacity to 0..100 %
        return st;
    }

    // ---------- CSS output helpers ----------
    function fmt(n) { var r = Math.round(n * 10000) / 10000; return r === 0 ? "0" : String(r); }
    function cb(c) { return "cubic-bezier(" + c.map(fmt).join(",") + ")"; }
    function safeName(s) { return String(s).replace(/[^a-zA-Z0-9_-]/g, "-"); }
    function declFor(chan, st, sizePx) {
        if (chan === "t") return "transform:translate(" + fmt(st.tx * 100) + "%," + fmt(st.ty * 100) + "%) rotate(" + fmt(st.r) + "deg) scale(" + fmt(st.sx) + "," + fmt(st.sy) + ")";
        if (chan === "o") return "opacity:" + fmt(st.o);
        return "filter:blur(" + fmt(st.blur * sizePx / BLUR_REF_PX) + "px)";
    }
    function sameKeys(a, b) {
        if (a.keys.length !== b.keys.length) return false;
        for (var i = 0; i < a.keys.length; i++) if (a.keys[i].t !== b.keys[i].t) return false;
        return JSON.stringify(a.ease) === JSON.stringify(b.ease);
    }
    // Key list for one CSS property: exact (the tracks' own times and curves) when its tracks share times and curves,
    // otherwise sampled at every frame plus every key time with linear segments (what AE renders, frame by frame).
    function channelKeys(trs, frames) {
        var exact = trs.every(function (tr) { return sameKeys(tr, trs[0]); }), out = [], times = {}, k;
        if (exact) {
            trs[0].keys.forEach(function (key, i) { out.push({ t: key.t, ease: i < trs[0].ease.length ? trs[0].ease[i] : null }); });
            return { keys: out, exact: true };
        }
        for (k = 0; k <= frames; k++) times[fmt(k / frames)] = k / frames;
        trs.forEach(function (tr) { tr.keys.forEach(function (key) { times[fmt(key.t)] = key.t; }); });
        Object.keys(times).map(function (x) { return times[x]; }).sort(function (a, b) { return a - b; }).forEach(function (t) { out.push({ t: t, ease: null }); });
        return { keys: out, exact: false };
    }

    // toCss(preset, opts) -> {name, keyframesCss, animationCss, durationMs, cycleMs, exact}
    // opts: fps (30), durationFrames, strength (1), sizePx (120: preview element width, scales blur), loop (false),
    //       preMs / holdMs (loop of in/out/emphasis: rest before / after the move), name (CSS identifier prefix).
    // One @keyframes rule per animated CSS property (transform, opacity, filter): see the doc for why.
    function toCss(preset, opts) {
        opts = opts || {};
        var probs = validatePreset(preset);
        if (probs.length) throw new Error("Invalid preset '" + (preset && preset.id) + "': " + probs.join("; "));
        var tracks = preset.tracks || preset.previewTracks;
        var fps = opts.fps > 0 ? opts.fps : 30, frames = opts.durationFrames >= 1 ? Math.round(opts.durationFrames) : preset.durationFrames;
        var D = frames / fps * 1000, s = clampStrength(opts.strength), sizePx = opts.sizePx > 0 ? opts.sizePx : 120;
        var loop = !!opts.loop, pre = 0, hold = 0;
        if (loop && preset.group !== "loop") {
            pre = isNum(opts.preMs) ? Math.max(0, opts.preMs) : (preset.group === "in" ? 150 : 350);
            hold = isNum(opts.holdMs) ? Math.max(0, opts.holdMs) : 700;
        }
        var cycle = pre + D + hold, name = safeName(opts.name || "aew-" + preset.id), rules = [], anims = [], allExact = true;
        function pct(t) { return (pre + t * D) / cycle * 100; }
        ["t", "o", "f"].forEach(function (chan) {
            var trs = tracks.filter(function (tr) { return CHANNEL[tr.prop] === chan; });
            if (!trs.length) return;
            var ck = channelKeys(trs, frames), stops = [], seen = {};
            allExact = allExact && ck.exact;
            if (pre > 0 || ck.keys[0].t > 0) stops.push({ p: 0, t: 0, ease: null });
            ck.keys.forEach(function (k) { stops.push({ p: pct(k.t), t: k.t, ease: k.ease }); });
            var last = ck.keys[ck.keys.length - 1].t;
            if (last < 1) stops.push({ p: pct(1), t: 1, ease: null });
            if (hold > 0) stops.push({ p: 100, t: 1, ease: null });
            var body = stops.filter(function (st) { var key = fmt(st.p); if (seen[key]) return false; seen[key] = true; return true; }).map(function (st) {
                return fmt(st.p) + "%{" + declFor(chan, stateAt(trs, st.t, s), sizePx) + (st.ease ? ";animation-timing-function:" + cb(st.ease) : "") + "}";
            }).join("");
            var rn = name + "-" + chan;
            rules.push("@keyframes " + rn + "{" + body + "}");
            anims.push(rn + " " + fmt(cycle) + "ms linear 0ms " + (loop ? "infinite" : "1") + " both");
        });
        return { name: name, keyframesCss: rules.join("\n"), animationCss: anims.join(", "), durationMs: D, cycleMs: cycle, exact: allExact };
    }

    // toHost(preset, opts) -> argument object of the host command anim.apply. Throws on an invalid preset.
    function render(code, vars) { return String(code).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars.hasOwnProperty(k) ? String(vars[k]) : m; }); }
    function toHost(preset, opts) {
        opts = opts || {};
        var probs = validatePreset(preset);
        if (probs.length) throw new Error("Invalid preset '" + (preset && preset.id) + "': " + probs.join("; "));
        var at = opts.at || (preset.group === "out" ? "out" : "in");
        if (["in", "out", "playhead"].indexOf(at) < 0) throw new Error("at must be in, out or playhead");
        var df = opts.durationFrames >= 1 ? Math.round(opts.durationFrames) : preset.durationFrames, strength = clampStrength(opts.strength);
        var p = JSON.parse(JSON.stringify(preset));
        delete p.previewTracks; // preview only: the host applies the expression
        if (p.expression) p.expression = render(p.expression, { frames: df, strength: strength });
        var out = { preset: p, at: at, durationFrames: df, strength: strength };
        if (typeof opts.overwrite === "boolean") out.overwrite = opts.overwrite;
        return out;
    }

    // ---------- text: range selector model ----------
    function hashStr(s) { var h = 2166136261, i; for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
    function prng(seed) { // mulberry32
        var a = seed >>> 0;
        return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }
    // Selection amount (0..1) of unit k of n for selector start/end/offset in percent (model of AE's Range Selector).
    function selectorAmount(sel, k, n, s, e, o) {
        var a = (Math.min(s, e) + o) / 100, b = (Math.max(s, e) + o) / 100, u0 = k / n, u1 = (k + 1) / n, c = (k + 0.5) / n, r;
        var shape = sel.shape;
        if (shape === "square") {
            var cov = Math.max(0, Math.min(u1, b) - Math.max(u0, a)) * n, w = (isNum(sel.smoothness) ? sel.smoothness : 100) / 100;
            if (w >= 0.999) return cov;
            if (w <= 0) return cov >= 0.5 ? 1 : 0;
            return Math.min(1, Math.max(0, (cov - 0.5) / w + 0.5));
        }
        var amt;
        if (shape === "rampUp") amt = c <= a ? 0 : c >= b ? 1 : (c - a) / (b - a);
        else if (shape === "rampDown") amt = c <= a ? 1 : c >= b ? 0 : 1 - (c - a) / (b - a);
        else if (c <= a || c >= b) amt = 0;
        else {
            r = (c - a) / (b - a);
            if (shape === "triangle") amt = 1 - Math.abs(2 * r - 1);
            else if (shape === "round") amt = Math.sqrt(Math.max(0, 1 - (2 * r - 1) * (2 * r - 1)));
            else amt = 0.5 - 0.5 * Math.cos(2 * Math.PI * r); // smooth
        }
        return easeHighLow(sel, amt);
    }
    // Model of Ease High / Ease Low (-100..100): a curve on the selection amount, flat near 0 for a positive Ease Low and
    // flat near 1 for a positive Ease High (negative values steepen that end). Not applied to Square (it has Smoothness).
    function easeHighLow(sel, amt) {
        var lo = isNum(sel.easeLow) ? sel.easeLow : 0, hi = isNum(sel.easeHigh) ? sel.easeHigh : 0;
        if (!lo && !hi) return amt;
        return bezier(Math.max(0, lo) / 200, Math.max(0, -lo) / 200, 1 - Math.max(0, hi) / 200, 1 - Math.max(0, -hi) / 200)(amt);
    }
    // Cubic timing curve with x controls at 1/3 and 2/3 (x(s) = s) through progress p1, p2 at 1/3 and 2/3 of a window.
    function fitCurve(p1, p2) {
        var r1 = p1 - 1 / 27, r2 = p2 - 8 / 27;
        return [1 / 3, 3 * r1 - 1.5 * r2, 2 / 3, 3 * r2 - 1.5 * r1];
    }
    function selectorAt(pr, tau) { // selector values at normalised time tau
        var sel = pr.selector, vals = sel.values || SEL_DEFAULT_VALUES[sel.animate];
        var v = { start: isNum(sel.start) ? sel.start : 0, end: isNum(sel.end) ? sel.end : 100, offset: isNum(sel.offset) ? sel.offset : 0 };
        v[sel.animate] = vals[0] + (vals[1] - vals[0]) * bez(pr.ease)(tau);
        return v;
    }
    function splitUnits(text, basedOn) {
        var items = [], lines = String(text).split(/\r?\n/);
        lines.forEach(function (line, li) {
            if (li) items.push({ br: true });
            if (basedOn === "lines") items.push({ unit: true, text: line });
            else if (basedOn === "words") line.split(/(\s+)/).forEach(function (w) { if (w) items.push({ unit: !/^\s+$/.test(w), text: w }); });
            else Array.from(line).forEach(function (ch) { items.push({ unit: true, text: ch }); }); // spaces count, like AE "Characters"
        });
        return items;
    }
    function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function textDecl(from, a, k) { // CSS for selection amount a (Mode Add, Amount 100 %)
        var d = [], tx = 0, ty = 0, r = 0, sx = 1, sy = 1;
        if (from.position) { tx = from.position[0] * a * k; ty = from.position[1] * a * k; }
        if (isNum(from.rotation)) r = from.rotation * a;
        if (from.scale) { sx = (100 + (from.scale[0] - 100) * a) / 100; sy = (100 + (from.scale[1] - 100) * a) / 100; }
        if (from.position || isNum(from.rotation) || from.scale) d.push("transform:translate(" + fmt(tx) + "px," + fmt(ty) + "px) rotate(" + fmt(r) + "deg) scale(" + fmt(sx) + "," + fmt(sy) + ")");
        if (isNum(from.opacity)) d.push("opacity:" + fmt(Math.min(1, Math.max(0, (100 + (from.opacity - 100) * a) / 100))));
        if (isNum(from.tracking)) d.push("letter-spacing:" + fmt(from.tracking * a / 1000) + "em");
        if (from.blur) d.push("filter:blur(" + fmt((from.blur[0] + from.blur[1]) / 2 * a * k) + "px)");
        return d.join(";");
    }

    // textToCss(preset, text, opts) -> {html, css, units}
    // opts: fps (30), fontPx (28: preview type size, scales px values), durationFrames, loop (in/out: play, hold, repeat),
    //       preMs, holdMs, name (CSS identifier prefix).
    function textToCss(preset, text, opts) {
        opts = opts || {};
        var probs = validateTextPreset(preset);
        if (probs.length) throw new Error("Invalid text preset '" + (preset && preset.id) + "': " + probs.join("; "));
        var fps = opts.fps > 0 ? opts.fps : 30, frames = opts.durationFrames >= 1 ? Math.round(opts.durationFrames) : preset.durationFrames;
        var D = frames / fps * 1000, k = (opts.fontPx > 0 ? opts.fontPx : 28) / TEXT_REF_FONT_PX, name = safeName(opts.name || "aewt-" + preset.id);
        var items = splitUnits(text, preset.basedOn), n = items.filter(function (it) { return it.unit; }).length, sel = preset.selector, from = preset.from;
        var order = [], i, j;
        for (i = 0; i < n; i++) order.push(i);
        if (sel.randomize) { // shortcut: seeded shuffle, AE's own Random Seed order cannot be reproduced
            var rnd = prng(hashStr(preset.id));
            for (i = n - 1; i > 0; i--) { j = Math.floor(rnd() * (i + 1)); var tmp = order[i]; order[i] = order[j]; order[j] = tmp; }
        }
        function amount(pos, tau) { var v = selectorAt(preset, tau); return selectorAmount(sel, pos, n, v.start, v.end, v.offset); }
        var rules = [".aewt." + name + "{white-space:pre-wrap}", "." + name + "-u{display:inline-block;white-space:pre;transform-origin:50% 80%;will-change:transform,opacity}"];
        var styles = [], loopGroup = preset.group === "loop", repeat = !!opts.loop && !loopGroup;
        var pre = repeat ? (isNum(opts.preMs) ? Math.max(0, opts.preMs) : 250) : 0, hold = repeat ? (isNum(opts.holdMs) ? Math.max(0, opts.holdMs) : 800) : 0, cycle = pre + D + hold;
        var shared = {};
        if (loopGroup) {
            // Shift-invariant sweep (linear offset): unit 0's profile, sampled per frame, delayed per unit.
            var body = [];
            for (i = 0; i <= frames; i++) body.push(fmt(i / frames * 100) + "%{" + textDecl(from, amount(0, i / frames), k) + "}");
            rules.push("@keyframes " + name + "-loop{" + body.join("") + "}");
            var vals = sel.values || SEL_DEFAULT_VALUES.offset, sweep = (vals[1] - vals[0]) / 100;
            for (i = 0; i < n; i++) {
                var delay = (order[i] / n) / sweep * D;
                delay = ((delay % D) + D) % D;
                styles.push("animation:" + name + "-loop " + fmt(D) + "ms linear " + fmt(delay) + "ms infinite both");
            }
        } else {
            var STEPS = 600;
            for (i = 0; i < n; i++) {
                var pos = order[i], a0 = amount(pos, 0), a1 = amount(pos, 1), ta = 1, tb = 1, q;
                if (Math.abs(a0 - a1) < 1e-6) { styles.push(textDecl(from, a0, k)); continue; } // never swept
                for (q = 0; q <= STEPS; q++) if (Math.abs(amount(pos, q / STEPS) - a0) > 1e-6) { ta = Math.max(0, (q - 1) / STEPS); break; }
                for (q = 0; q <= STEPS; q++) if (Math.abs(amount(pos, q / STEPS) - a1) <= 1e-6) { tb = q / STEPS; break; }
                if (tb <= ta) tb = Math.min(1, ta + 1 / STEPS);
                // Exact sub-curve of the selector ease when the amount is linear in the selector value; otherwise a fitted curve.
                var lin = (sel.shape === "square" && !(sel.smoothness < 99.9)) || ((sel.shape === "rampUp" || sel.shape === "rampDown") && !sel.easeHigh && !sel.easeLow);
                var tf = cb(lin ? subCurve(preset.ease, ta, tb) : fitCurve((amount(pos, ta + (tb - ta) / 3) - a0) / (a1 - a0), (amount(pos, ta + 2 * (tb - ta) / 3) - a0) / (a1 - a0))), s0 = textDecl(from, a0, k), s1 = textDecl(from, a1, k);
                if (repeat) {
                    var rn = name + "-u" + i, pa = (pre + ta * D) / cycle * 100, pb = (pre + tb * D) / cycle * 100;
                    rules.push("@keyframes " + rn + "{0%{" + s0 + "}" + fmt(pa) + "%{" + s0 + ";animation-timing-function:" + tf + "}" + fmt(pb) + "%{" + s1 + "}100%{" + s1 + "}}");
                    styles.push("animation:" + rn + " " + fmt(cycle) + "ms linear 0ms infinite both");
                } else {
                    var key = s0 + "|" + s1;
                    if (!shared[key]) { shared[key] = name + "-k" + Object.keys(shared).length; rules.push("@keyframes " + shared[key] + "{0%{" + s0 + "}100%{" + s1 + "}}"); }
                    styles.push("animation:" + shared[key] + " " + fmt(Math.max(1, (tb - ta) * D)) + "ms " + tf + " " + fmt(ta * D) + "ms 1 both");
                }
            }
        }
        var u = 0, html = items.map(function (it) {
            if (it.br) return "<br>";
            if (!it.unit) return esc(it.text);
            return '<span class="' + name + '-u" style="' + styles[u++] + '">' + esc(it.text) + "</span>";
        }).join("");
        return { html: '<span class="aewt ' + name + '">' + html + "</span>", css: rules.join("\n"), units: n, durationMs: D, cycleMs: repeat ? cycle : D };
    }

    // ---------- expression previews ----------
    var SINE_INOUT = [0.37, 0, 0.63, 1];
    function sampledTrack(prop, frames, fn) {
        var keys = [], ease = [], k;
        for (k = 0; k <= frames; k++) { keys.push({ t: k / frames, v: fn(k / frames) }); if (k) ease.push(LINEAR); }
        return { prop: prop, keys: keys, ease: ease };
    }
    // exprPreviewCss(entry, paramValues, opts) -> same shape as toCss (+ kind), animating a box with the expression's motion.
    // opts: sizePx (24: preview box width), pxScale (0.12: preview px per AE px), fps (30).
    function exprPreviewCss(entry, paramValues, opts) {
        opts = opts || {};
        var pv = paramValues || {}, pr = entry.preview || {}, defs = {};
        (entry.params || []).forEach(function (p) { defs[p.id] = p["default"]; });
        function P(f, dflt) {
            var v = pr[f];
            if (typeof v === "string") v = isNum(pv[v]) ? pv[v] : defs[v];
            return isNum(v) ? v : dflt;
        }
        var sizePx = opts.sizePx > 0 ? opts.sizePx : 24, pxScale = opts.pxScale > 0 ? opts.pxScale : 0.12, fps = 30;
        var prop = pr.prop || "position", axis = P("axis", -1), kind = pr.kind, sec = P("seconds", 2), frames, tracks;
        // AE units -> preset units: px -> fraction of the box; scale % -> multiplier; opacity % -> multiplier; deg as is.
        function unit(v) { return prop === "position" ? v * pxScale / sizePx : (prop === "scale" || prop === "opacity") ? v / 100 : v; }
        function rest() { return prop === "scale" || prop === "opacity" ? 1 : 0; }
        function pack(d0, d1) { // one or two dimensions of displacement -> track value
            if (prop === "position") return [axis === 1 ? 0 : unit(d0), axis === 0 ? 0 : unit(d1)];
            if (prop === "scale") return [1 + unit(d0), 1 + unit(d1)];
            return prop === "opacity" ? Math.max(0, 1 + unit(d0)) : rest() + unit(d0);
        }
        var seed = prng(hashStr(entry.id || "expr")), i;
        if (kind === "loop" || !kind) {
            frames = pr.frames || 30;
            tracks = pr.tracks || [{ prop: "x", keys: [{ t: 0, v: -0.5 }, { t: 0.5, v: 0.5 }, { t: 1, v: -0.5 }], ease: [SINE_INOUT, SINE_INOUT] }];
        } else if (kind === "wiggle" || kind === "steps") {
            // wiggle: smooth moves between seeded random targets (freq per second); steps: random values held (rate per second)
            var rate = kind === "wiggle" ? P("freq", 2) : P("rate", 4), amp = P("amp", 20), post = P("posterize", 0);
            frames = Math.round(sec * fps);
            var n = Math.max(2, Math.round(rate * sec)), pts = [];
            for (i = 0; i < n; i++) pts.push([(seed() * 2 - 1) * amp, (seed() * 2 - 1) * amp]);
            pts.push(pts[0]);
            var smooth = { prop: prop, keys: pts.map(function (p, j) { return { t: j / n, v: pack(p[0], p[1]) }; }), ease: pts.slice(1).map(function () { return SINE_INOUT; }) };
            if (kind === "steps" || post > 0) {
                var holds = kind === "steps" ? n : Math.max(2, Math.round(post * sec)), keys = [], ease = [];
                for (i = 0; i < holds; i++) {
                    var v = kind === "steps" ? smooth.keys[i].v : valueAt(smooth, i / holds);
                    keys.push({ t: i / holds, v: v }, { t: (i + 1) / holds - 0.001, v: v });
                    ease.push(LINEAR); if (i < holds - 1) ease.push(LINEAR);
                }
                keys.push({ t: 1, v: keys[0].v }); ease.push(LINEAR);
                tracks = [{ prop: prop, keys: keys, ease: ease }];
            } else tracks = [smooth];
        } else if (kind === "sine") {
            var f = Math.max(0.05, P("freq", 1)), a = P("amp", 20);
            frames = Math.min(240, Math.max(8, Math.round(fps / f)));
            tracks = [sampledTrack(prop, frames, function (t) { var d = a * Math.sin(2 * Math.PI * t); return pack(d, d); })];
        } else if (kind === "spin") {
            var spd = P("speed", 90), per = Math.min(8, Math.max(0.5, 360 / Math.max(1, Math.abs(spd))));
            frames = Math.round(per * fps); prop = "rotation";
            tracks = [{ prop: "rotation", keys: [{ t: 0, v: 0 }, { t: 1, v: spd < 0 ? -360 : 360 }], ease: [LINEAR] }];
        } else if (kind === "bounce" || kind === "overshoot") {
            // Same maths as the expression after a demo move of `demo` units arriving at rest at t0 seconds.
            var demo = P("demo", prop === "rotation" ? 90 : prop === "position" ? 300 : 100), t0 = 0.3, vel = demo / t0;
            sec = P("seconds", 2.4); frames = Math.round(sec * fps);
            var fnb;
            if (kind === "bounce") {
                var e = P("elasticity", 0.7), g = P("gravity", 5000), nMax = P("bounces", 9);
                fnb = function (tt) {
                    var t = tt * sec;
                    if (t < t0) return -demo + vel * t;
                    t -= t0;
                    var vl = vel * e, tCur = 0, segDur = 2 * vl / g, tNext = segDur, nb = 1;
                    while (tNext < t && nb <= nMax) { vl *= e; segDur *= e; tCur = tNext; tNext += segDur; nb++; }
                    if (nb > nMax) return 0;
                    var dt = t - tCur; return -(vl * dt - g * dt * dt / 2);
                };
            } else {
                var am = P("amp", 5) / 100, fq = P("freq", 2.5), dc = P("decay", 6);
                fnb = function (tt) {
                    var t = tt * sec;
                    if (t < t0) return -demo + vel * t;
                    t -= t0;
                    return vel * am * Math.sin(fq * t * 2 * Math.PI) / Math.exp(dc * t);
                };
            }
            tracks = [sampledTrack(prop, frames, function (t) { var d = fnb(t); return prop === "position" ? [0, unit(d)] : pack(d, d); })];
        } else throw new Error("Unknown expression preview kind '" + kind + "'");
        var res = toCss({ id: "expr-" + safeName(entry.id || "x").toLowerCase(), name: entry.name || "expr", group: "loop", durationFrames: frames, tracks: tracks },
            { loop: true, fps: fps, sizePx: sizePx, name: opts.name });
        res.kind = kind || "loop";
        return res;
    }

    return {
        bezier: bezier, sampleCurve: sampleCurve, subCurve: subCurve, fitCurve: fitCurve, easeToAe: easeToAe, aeToEase: aeToEase,
        validatePreset: validatePreset, validateTextPreset: validateTextPreset, valueAt: valueAt, stateAt: stateAt,
        toCss: toCss, toHost: toHost, textToCss: textToCss, exprPreviewCss: exprPreviewCss, selectorAmount: selectorAmount,
        constants: { BLUR_REF_PX: BLUR_REF_PX, TEXT_REF_FONT_PX: TEXT_REF_FONT_PX, LINEAR: LINEAR }
    };
});

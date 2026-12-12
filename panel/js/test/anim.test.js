// Tests for the animation preset engine and the v2 data files. Run: node panel/js/test/anim.test.js
"use strict";
const assert = require("assert"), path = require("path"), fs = require("fs"), cp = require("child_process");
const A = require("../anim-engine.js");
const DATA = path.join(__dirname, "..", "..", "data");
const load = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { e.message = name + ": " + e.message; throw e; } };
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || "") + " expected " + b + " got " + a);

// ---------- bezier ----------
// Independent oracle: dense parametric sampling of the curve, then linear interpolation in x.
function oracle(c, x) {
    const N = 200000, B = (p1, p2, s) => 3 * (1 - s) * (1 - s) * s * p1 + 3 * (1 - s) * s * s * p2 + s * s * s;
    let px = 0, py = 0;
    for (let k = 1; k <= N; k++) { const s = k / N, bx = B(c[0], c[2], s), by = B(c[1], c[3], s); if (bx >= x) return py + (by - py) * (x - px) / ((bx - px) || 1); px = bx; py = by; }
    return 1;
}
t("bezier: linear curve is the identity", () => { const f = A.bezier(1 / 3, 1 / 3, 2 / 3, 2 / 3); for (let x = 0; x <= 1; x += 0.05) near(f(x), x, 1e-6); });
t("bezier: CSS ease at known points", () => { const f = A.bezier(0.25, 0.1, 0.25, 1); near(f(0.5), 0.8024033877, 1e-4, "ease(0.5)"); near(f(0), 0, 0); near(f(1), 1, 0); });
t("bezier: matches a dense-sampling oracle (ease, ease-in-out, overshoot, steep)", () => {
    [[0.25, 0.1, 0.25, 1], [0.42, 0, 0.58, 1], [0.3, 1.5, 0.6, 1], [0.1, 0.9, 0.2, 1], [0.5, 0, 0.75, 0], [0.68, -0.6, 0.32, 1.6]].forEach((c) => {
        const f = A.bezier(c[0], c[1], c[2], c[3]);
        for (let x = 0.01; x < 1; x += 0.07) near(f(x), oracle(c, x), 1e-4, c.join(",") + " @" + x.toFixed(2));
    });
});
t("bezier: overshoot curve goes above 1", () => { const f = A.bezier(0.3, 1.5, 0.6, 1); let m = 0; for (let x = 0; x <= 1; x += 0.01) m = Math.max(m, f(x)); assert.ok(m > 1.05); });
t("sampleCurve: x is monotone and spans 0..1", () => {
    [[0.25, 0.1, 0.25, 1], [0.3, 1.5, 0.6, 1], [0.01, 0.9, 0.99, 0.1]].forEach((c) => {
        const pts = A.sampleCurve(c, 40); assert.strictEqual(pts.length, 41);
        for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x >= pts[i - 1].x - 1e-12, "x not monotone");
        near(pts[0].x, 0, 1e-12); near(pts[40].x, 1, 1e-12); near(pts[40].y, 1, 1e-12);
    });
});
t("subCurve: the renormalised piece matches the original curve", () => {
    const c = [0.22, 1, 0.36, 1], f = A.bezier(c[0], c[1], c[2], c[3]), a = 0.2, b = 0.7, sc = A.subCurve(c, a, b), g = A.bezier(sc[0], sc[1], sc[2], sc[3]);
    for (let u = 0; u <= 1; u += 0.1) near(g(u), (f(a + u * (b - a)) - f(a)) / (f(b) - f(a)), 1e-4, "u=" + u);
});
t("fitCurve: interpolates progress at 0, 1/3, 2/3, 1", () => { const c = A.fitCurve(0.55, 0.9), f = A.bezier(c[0], c[1], c[2], c[3]); near(f(1 / 3), 0.55, 1e-6); near(f(2 / 3), 0.9, 1e-6); });

// ---------- AE ease <-> bezier ----------
t("easeToAe: known values (spec formulas)", () => {
    const e = A.easeToAe([0.25, 0.1, 0.25, 1], 100, 1);
    near(e.out.influence, 25, 1e-12); near(e.out.speed, 40, 1e-9); near(e["in"].influence, 75, 1e-12); near(e["in"].speed, 0, 1e-12);
    const v = A.easeToAe([0.5, 0.2, 0.5, 0.8], [10, -20], 2); assert.deepStrictEqual(v.out.speed.map((s) => +s.toFixed(9)), [2, -4]);
});
t("easeToAe/aeToEase: exact round trip on random curves", () => {
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 0; i < 2000; i++) {
        const x1 = 0.01 + rnd() * 0.98, x2 = 0.01 + rnd() * 0.98, c = [x1, rnd() * 2 - 0.5, x2, rnd() * 2 - 0.5];
        const dv = (rnd() - 0.5) * 500 || 1, dt = 0.05 + rnd() * 3, e = A.easeToAe(c, dv, dt), back = A.aeToEase(e.out, e["in"], dv, dt);
        for (let k = 0; k < 4; k++) near(back[k], c[k], 1e-9, "component " + k);
    }
});
t("aeToEase: zero value change gives a flat curve, not NaN", () => assert.deepStrictEqual(A.aeToEase({ influence: 30, speed: 0 }, { influence: 40, speed: 0 }, 0, 1), [0.3, 0, 0.6, 1]));

// ---------- data files: parse and unique ids ----------
const anim = load("anim-presets.json").presets, text = load("text-presets.json").presets, expr = load("expressions.json").expressions;
const grads = load("gradients.json").gradients, pals = load("palettes.json").palettes, rec = load("recipes.json"), v1 = load("matchnames-to-verify.json"), v2 = load("matchnames-to-verify-v2.json");
const uniq = (list, f) => { const ids = list.map((x) => x.id); assert.strictEqual(new Set(ids).size, ids.length, f + " has duplicate ids"); };
t("JSON files parse and ids are unique within each file", () => { uniq(anim, "anim"); uniq(text, "text"); uniq(expr, "expr"); uniq(grads, "gradients"); uniq(pals, "palettes"); uniq(rec.recipes.concat(rec.looks), "recipes+looks"); });
t("counts meet the brief", () => {
    const g = (k) => anim.filter((p) => p.group === k).length;
    assert.ok(anim.length >= 60 && g("in") >= 18 && g("out") >= 14 && g("emphasis") >= 12 && g("loop") >= 10, "anim groups");
    assert.ok(text.length >= 20 && text.filter((p) => p.group === "loop").length >= 3 && text.filter((p) => p.group === "out").length >= 3, "text");
    assert.ok(expr.length >= 16 && grads.length >= 24 && pals.length >= 12 && rec.looks.length >= 25, "expr/gradients/palettes/looks");
});

// ---------- validation ----------
t("every animation preset validates and has a hint and tags", () => anim.forEach((p) => {
    assert.deepStrictEqual(A.validatePreset(p), [], p.id); assert.ok(p.hint && Array.isArray(p.tags) && p.tags.length, p.id + " hint/tags");
}));
t("every text preset validates", () => text.forEach((p) => assert.deepStrictEqual(A.validateTextPreset(p), [], p.id)));
t("validatePreset catches each kind of problem", () => {
    const base = () => ({ id: "x", name: "X", group: "in", durationFrames: 10, tracks: [{ prop: "scale", keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }], ease: [[0.2, 0.8, 0.3, 1]] }] });
    const bad = (mut, re) => { const p = base(); mut(p); const pr = A.validatePreset(p); assert.ok(pr.some((s) => re.test(s)), re + " not reported: " + pr.join("|")); };
    bad((p) => { p.tracks[0].prop = "skew"; }, /unknown prop/);
    bad((p) => { p.tracks[0].keys[1].t = 1.2; }, /t out of 0\.\.1/);
    bad((p) => { p.tracks[0].keys = [{ t: 0.5, v: 0 }, { t: 0.2, v: 1 }]; }, /not sorted/);
    bad((p) => { p.tracks[0].ease.push([0.2, 0, 0.8, 1]); }, /ease count/);
    bad((p) => { p.tracks[0].ease = [[1.2, 0, 0.8, 1]]; }, /curve x outside 0\.\.1/);
    bad((p) => { p.tracks[0].ease = [[0.7, 0, 0.3, 1]]; }, /x1 > x2/);
    bad((p) => { p.tracks[0].prop = "position"; p.tracks[0].keys = [{ t: 0, v: [0, 0] }, { t: 1, v: [1, 0] }]; p.tracks[0].ease = [[0.3, 1.5, 0.6, 1]]; }, /spatial/);
    bad((p) => { p.group = "sideways"; }, /group/);
    assert.deepStrictEqual(A.validatePreset(base()), []);
});
t("validateTextPreset catches bad shapes, ranges and loop rules", () => {
    const p = JSON.parse(JSON.stringify(text[0])); p.selector.shape = "zigzag"; p.from.wobble = 3; p.basedOn = "glyphs";
    const pr = A.validateTextPreset(p); ["shape", "unknown property", "basedOn"].forEach((w) => assert.ok(pr.some((s) => s.indexOf(w) >= 0), w));
    const l = JSON.parse(JSON.stringify(text.find((x) => x.group === "loop"))); l.ease = [0.2, 0.8, 0.3, 1];
    assert.ok(A.validateTextPreset(l).some((s) => /linear ease/.test(s)));
});

// ---------- toCss: parse our own output ----------
function parseCss(css) { // -> {ruleName: [{p, decl: {prop: value}, tf}]}
    const out = {}, re = /@keyframes ([\w-]+)\{((?:[\d.]+%\{[^}]*\})*)\}/g; let m;
    while ((m = re.exec(css))) {
        const stops = [], sr = /([\d.]+)%\{([^}]*)\}/g; let s;
        while ((s = sr.exec(m[2]))) { const decl = {}; s[2].split(";").forEach((d) => { const i = d.indexOf(":"); if (i > 0) decl[d.slice(0, i)] = d.slice(i + 1); }); stops.push({ p: +s[1], decl }); }
        out[m[1]] = stops;
    }
    return out;
}
function parseTransform(v) {
    const m = /^translate\((-?[\d.]+)%,(-?[\d.]+)%\) rotate\((-?[\d.]+)deg\) scale\((-?[\d.]+),(-?[\d.]+)\)$/.exec(v);
    assert.ok(m, "bad transform " + v); return { tx: +m[1] / 100, ty: +m[2] / 100, r: +m[3], sx: +m[4], sy: +m[5] };
}
function checkPresetCss(p, opts) {
    const res = A.toCss(p, opts), rules = parseCss(res.keyframesCss), tracks = p.tracks || p.previewTracks, D = res.durationMs, cyc = res.cycleMs;
    const pre = opts.loop && p.group !== "loop" ? cyc - D - (opts.holdMs === undefined ? 700 : opts.holdMs) : 0;
    assert.ok(/^[\w-]+ [\d.]+ms linear 0ms (1|infinite) both(, [\w-]+ [\d.]+ms linear 0ms (1|infinite) both)*$/.test(res.animationCss), res.animationCss);
    tracks.forEach((tr) => {
        const chan = tr.prop === "opacity" ? "o" : tr.prop === "blur" ? "f" : "t", stops = rules[res.name + "-" + chan];
        assert.ok(stops && stops.length >= 2, p.id + " missing rule for " + tr.prop);
        const single = tracks.filter((x) => (x.prop === "opacity" ? "o" : x.prop === "blur" ? "f" : "t") === chan).length === 1;
        tr.keys.forEach((k, i) => {
            const pct = (pre + k.t * D) / cyc * 100, st = stops.find((s) => Math.abs(s.p - pct) < 0.002);
            assert.ok(st, p.id + " " + tr.prop + ": no keyframe at " + pct.toFixed(3) + "%");
            if (chan === "o") near(+st.decl.opacity, Math.min(1, Math.max(0, k.v)), 1e-4, p.id + " opacity");
            else if (chan === "f") near(+/blur\(([\d.]+)px\)/.exec(st.decl.filter)[1], k.v * (opts.sizePx || 120) / 1000, 1e-3, p.id + " blur");
            else {
                const tf = parseTransform(st.decl.transform), v = k.v;
                if (tr.prop === "position") { near(tf.tx, v[0], 1e-5); near(tf.ty, v[1], 1e-5); }
                else if (tr.prop === "x") near(tf.tx, v, 1e-5, p.id + " x");
                else if (tr.prop === "y") near(tf.ty, v, 1e-5, p.id + " y");
                else if (tr.prop === "rotation") near(tf.r, v, 1e-4, p.id + " rotation");
                else if (tr.prop === "scale") { near(tf.sx, Array.isArray(v) ? v[0] : v, 1e-4, p.id + " sx"); near(tf.sy, Array.isArray(v) ? v[1] : v, 1e-4, p.id + " sy"); }
            }
            // exact channels carry the preset's own curve on the stop that starts each segment
            if (single && i < tr.ease.length) assert.strictEqual(st.decl["animation-timing-function"], "cubic-bezier(" + tr.ease[i].map((x) => String(Math.round(x * 10000) / 10000)).join(",") + ")", p.id + " " + tr.prop + " ease " + i);
        });
    });
    return res;
}
t("toCss: a keyframe at every key time with the right values (every preset, once and looping)", () => anim.forEach((p) => {
    const r = checkPresetCss(p, {}); assert.strictEqual(r.durationMs, p.durationFrames / 30 * 1000);
    const l = checkPresetCss(p, { loop: true, holdMs: 500, sizePx: 200 }); assert.ok(/infinite/.test(l.animationCss));
    if (p.group === "loop") assert.strictEqual(l.cycleMs, l.durationMs); else assert.ok(l.cycleMs > l.durationMs);
}));
t("toCss: multi-track transforms are sampled per frame and match valueAt between keys", () => {
    const p = anim.find((x) => x.id === "nod"), r = A.toCss(p), st = parseCss(r.keyframesCss)[r.name + "-t"];
    assert.strictEqual(r.exact, false); assert.ok(st.length >= p.durationFrames + 1);
    st.forEach((s) => { const tt = s.p / 100, tf = parseTransform(s.decl.transform); near(tf.ty, A.valueAt(p.tracks[0], tt), 1e-4); near(tf.r, A.valueAt(p.tracks[1], tt), 1e-3); });
});
t("toCss: strength works like aew_anim.jsx (deviation of scale/opacity, multiple of position/rotation/blur)", () => {
    const p = anim.find((x) => x.id === "pop-in"), css = parseCss(A.toCss(p, { strength: 2 }).keyframesCss), st = css["aew-pop-in-t"];
    near(parseTransform(st.find((s) => Math.abs(s.p - 70) < 0.01).decl.transform).sx, 1.24, 1e-6); near(parseTransform(st[0].decl.transform).sx, -1, 1e-9);
    const h = parseCss(A.toCss(p, { strength: 0.5 }).keyframesCss)["aew-pop-in-o"]; near(+h[0].decl.opacity, 0.5, 1e-9);
    const s = parseCss(A.toCss(anim.find((x) => x.id === "slide-in-left"), { strength: 3 }).keyframesCss)["aew-slide-in-left-t"]; near(parseTransform(s[0].decl.transform).tx, -1.5, 1e-9);
});
t("toCss throws on an invalid preset", () => assert.throws(() => A.toCss({ id: "bad", name: "b", group: "in", durationFrames: 5, tracks: [] }), /Invalid preset/));

// ---------- toHost ----------
t("toHost: shape, defaults, expression rendering, refusal", () => {
    const p = anim.find((x) => x.id === "pop-in"), h = A.toHost(p);
    assert.deepStrictEqual(Object.keys(h).sort(), ["at", "durationFrames", "preset", "strength"]);
    assert.strictEqual(h.at, "in"); assert.strictEqual(h.durationFrames, 12); assert.strictEqual(h.strength, 1); assert.deepStrictEqual(h.preset.tracks, p.tracks);
    assert.strictEqual(A.toHost(anim.find((x) => x.group === "out")).at, "out");
    const o = A.toHost(p, { at: "playhead", durationFrames: 20.4, strength: 9, overwrite: true }); assert.strictEqual(o.durationFrames, 20); assert.strictEqual(o.strength, 3); assert.strictEqual(o.overwrite, true);
    anim.filter((x) => x.expression).forEach((x) => {
        const e = A.toHost(x, { durationFrames: 48, strength: 0.5 }); assert.ok(!/\{\{/.test(e.preset.expression), x.id); assert.ok(/48/.test(e.preset.expression), x.id); assert.ok(e.preset.prop, x.id); assert.strictEqual(e.preset.previewTracks, undefined);
    });
    assert.throws(() => A.toHost(p, { at: "middle" }), /at must be/); assert.throws(() => A.toHost({ id: "Bad id" }), /Invalid preset/);
});
t("loop expressions use only legacy-safe syntax", () => anim.filter((x) => x.expression).forEach((x) => {
    const c = x.expression; assert.ok(!/=>|\blet\b|\bconst\b|`/.test(c), x.id); assert.ok(/\{\{frames\}\}/.test(c), x.id);
}));

// ---------- text ----------
const spans = (html, name) => html.split('class="' + name + '-u"').length - 1;
const delays = (html) => (html.match(/style="animation:[^"]*"/g) || []).map((s) => { const m = /ms (?:cubic-bezier\([^)]*\)|linear) ([\d.]+)ms/.exec(s); return m ? +m[1] : NaN; });
t("textToCss: one span per unit with increasing delays", () => text.forEach((p) => {
    const sample = "Make it pop\nsecond line", r = A.textToCss(p, sample), name = "aewt-" + p.id;
    const units = p.basedOn === "chars" ? Array.from(sample.replace("\n", "")).length : p.basedOn === "words" ? 5 : 2;
    assert.strictEqual(r.units, units, p.id); assert.strictEqual(spans(r.html, name), units, p.id + " spans");
    assert.ok(/@keyframes/.test(r.css), p.id);
    if (!p.selector.randomize) {
        const d = delays(r.html); assert.strictEqual(d.length, units, p.id + " every unit animates");
        const forward = p.group === "out" && p.selector.animate === "start" && p.selector.values[0] > p.selector.values[1] ? d.slice().reverse() : d;
        for (let i = 1; i < forward.length; i++) assert.ok(forward[i] >= forward[i - 1] - 1e-9, p.id + " delay order at " + i + ": " + forward.join(","));
        assert.ok(forward[forward.length - 1] > forward[0], p.id + " delays increase");
    }
}));
t("textToCss: in presets start every unit fully in the 'from' state and end at rest", () => text.filter((p) => p.group === "in").forEach((p) => {
    const N = 10; for (let k = 0; k < N; k++) {
        const v0 = selAt(p, 0), v1 = selAt(p, 1);
        near(A.selectorAmount(p.selector, k, N, v0.start, v0.end, v0.offset), 1, 1e-9, p.id + " unit " + k + " at start");
        near(A.selectorAmount(p.selector, k, N, v1.start, v1.end, v1.offset), 0, 1e-9, p.id + " unit " + k + " at end");
    }
}));
function selAt(p, tau) { const s = p.selector, v = { start: s.start === undefined ? 0 : s.start, end: s.end === undefined ? 100 : s.end, offset: s.offset === undefined ? 0 : s.offset }; v[s.animate] = s.values[0] + (s.values[1] - s.values[0]) * tau; return v; }
t("textToCss: escapes HTML and keeps line breaks; loop mode emits per-unit rules", () => {
    const r = A.textToCss(text[0], "<b>&\n'x'"); assert.ok(r.html.indexOf("&lt;") >= 0 && r.html.indexOf("&amp;") >= 0 && r.html.indexOf("<br>") >= 0 && r.html.indexOf("<b>") < 0);
    const l = A.textToCss(text.find((x) => x.id === "rise-by-char"), "abc", { loop: true }); assert.strictEqual((l.css.match(/@keyframes/g) || []).length, 3); assert.ok(/infinite/.test(l.html));
});

// ---------- expressions ----------
const KINDS = { wiggle: 1, bounce: 1, overshoot: 1, loop: 1, spin: 1, sine: 1, steps: 1 };
t("expressions: params sane, placeholders match, legacy-safe code, preview renders", () => expr.forEach((e) => {
    assert.ok(e.id && e.name && Array.isArray(e.appliesTo) && e.appliesTo.length && e.hint, e.id);
    const ids = e.params.map((p) => p.id);
    e.params.forEach((p) => assert.ok(p.min <= p.default && p.default <= p.max && p.label, e.id + "." + p.id));
    const used = (e.code.match(/\{\{(\w+)\}\}/g) || []).map((s) => s.slice(2, -2));
    used.forEach((u) => assert.ok(ids.indexOf(u) >= 0, e.id + " uses unknown {{" + u + "}}")); ids.forEach((i) => assert.ok(used.indexOf(i) >= 0, e.id + " param " + i + " unused"));
    assert.ok(!/=>|\blet\b|\bconst\b|`/.test(e.code), e.id + " not legacy-safe");
    assert.ok(KINDS[e.preview.kind], e.id + " preview kind");
    Object.keys(e.preview).forEach((k) => { const v = e.preview[k]; if (typeof v === "string" && ["kind", "prop"].indexOf(k) < 0) assert.ok(ids.indexOf(v) >= 0, e.id + " preview." + k + " -> unknown param " + v); });
    const css = A.exprPreviewCss(e, {}); assert.ok(/@keyframes/.test(css.keyframesCss) && /infinite/.test(css.animationCss), e.id);
}));
t("expressions: wiggle preview is deterministic and follows its parameters", () => {
    const w = expr.find((e) => e.id === "wiggle"), a = A.exprPreviewCss(w, { amp: 30 }), b = A.exprPreviewCss(w, { amp: 30 }), c = A.exprPreviewCss(w, { amp: 300 });
    assert.strictEqual(a.keyframesCss, b.keyframesCss); assert.notStrictEqual(a.keyframesCss, c.keyframesCss);
    const st = parseCss(A.exprPreviewCss(w, { freq: 4, amp: 30 }).keyframesCss)["aew-expr-wiggle-t"]; assert.strictEqual(st.length, 9); // 2 s * 4 Hz + closing key
});
t("expressions: bounce preview ends at rest after a fall", () => {
    const st = parseCss(A.exprPreviewCss(expr.find((e) => e.id === "bounce"), {}).keyframesCss)["aew-expr-bounce-t"];
    assert.ok(parseTransform(st[0].decl.transform).ty < -1); near(parseTransform(st[st.length - 1].decl.transform).ty, 0, 1e-3);
});
t("expressions: the list covers the spec's required behaviours", () => ["wiggle", "wiggle-smooth", "loop-cycle", "loop-pingpong", "bounce", "overshoot", "spin", "follow-delay", "random-hold", "oscillate", "look-at", "squash-stretch", "counter"].forEach((id) => assert.ok(expr.some((e) => e.id === id), id)));

// ---------- gradients and palettes ----------
const hexOk = (c) => { assert.ok(/^#[0-9a-f]{6}$/.test(c.hex), c.hex); const n = parseInt(c.hex.slice(1), 16); [(n >> 16) & 255, (n >> 8) & 255, n & 255].forEach((v, i) => near(c.rgb[i], v / 255, 1e-4, c.hex)); };
t("gradients: 2-3 stops, rgb matches hex, valid type and angle", () => grads.forEach((g) => {
    assert.ok(g.stops.length >= 2 && g.stops.length <= 3 && ["linear", "radial"].indexOf(g.type) >= 0 && g.angle >= 0 && g.angle < 360 && g.name, g.id);
    g.stops.forEach((s, i) => { hexOk(s); assert.ok(s.pos >= 0 && s.pos <= 1 && (i === 0 || s.pos > g.stops[i - 1].pos)); });
}));
t("palettes: five colours, rgb matches hex", () => pals.forEach((p) => { assert.strictEqual(p.colors.length, 5, p.id); p.colors.forEach(hexOk); }));

// ---------- recipes: previews and v2 looks ----------
const FILTERS = /^(\s*(blur|brightness|contrast|saturate|hue-rotate|drop-shadow|sepia|grayscale|invert)\([^()]*(\([^()]*\)[^()]*)*\))*\s*$/;
t("recipes: every recipe and look has an honest preview", () => rec.recipes.concat(rec.looks).forEach((r) => {
    const p = r.preview; assert.ok(p && typeof p.filter === "string" && typeof p.blend === "string" && typeof p.animated === "boolean", r.id);
    assert.ok(FILTERS.test(p.filter), r.id + " filter uses an unexpected function: " + p.filter);
    if (p.animated) assert.ok(/^(\s*[\d.,% ]+%\{[^}]*\})+$/.test(p.css), r.id + " css body");
    if (!p.filter && !p.blend && !p.animated && !p.transform && !p.pixelate) assert.ok(p.note, r.id + " shows nothing and must say why");
}));
t("looks: same contract as recipes (fields, commands, effects in sync, built-in only)", () => {
    const R = require("../recommend/recommend.js");
    rec.looks.forEach((r) => {
        ["id", "name", "intents", "steps", "requires", "fits", "visibleChanges", "renderCost", "avoidWhen", "provenance"].forEach((k) => assert.ok(r[k] !== undefined, r.id + " missing " + k));
        r.steps.forEach((s) => assert.ok(s.cmd === "effect.add" || s.cmd === "layer.setProps", r.id));
        assert.deepStrictEqual(R.requiredEffects(r).sort(), r.requires.effects.slice().sort(), r.id);
        r.intents.forEach((i) => assert.ok(R.KEYWORDS[i], r.id + " unknown intent " + i));
        assert.strictEqual(r.thirdParty, false);
    });
});
t("looks: every matchName and parameter is verified in v1 or listed for live verification in v2", () => {
    const known = {}; v1.effects.forEach((e) => { known[e.matchName] = Object.keys(e.params || {}); });
    const listed = {}; v2.effects.forEach((e) => { listed[e.matchName] = Object.keys(e.params || {}); });
    rec.looks.forEach((r) => r.steps.forEach((s) => {
        const mn = s.args.matchName; assert.ok(known[mn] || listed[mn], r.id + " " + mn);
        Object.keys(s.args.props || {}).forEach((pn) => assert.ok((known[mn] || []).indexOf(pn) >= 0 || (listed[mn] || []).indexOf(pn) >= 0, r.id + " " + mn + " param " + pn));
    }));
});

// ---------- the recommender eval still passes ----------
t("recommender eval passes (spawned)", () => {
    const r = cp.spawnSync(process.execPath, [path.join(__dirname, "..", "recommend", "test", "eval.js"), "all"], { encoding: "utf8" });
    assert.strictEqual(r.status, 0, "eval.js exit " + r.status + "\n" + (r.stdout || "").slice(-800) + (r.stderr || ""));
});

console.log("anim.test.js: " + n + " tests passed (" + anim.length + " anim, " + text.length + " text, " + expr.length + " expressions, " + grads.length + " gradients, " + pals.length + " palettes, " + rec.recipes.length + " recipes + " + rec.looks.length + " looks)");

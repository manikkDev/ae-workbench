// Offline evaluation of the recommender. Node 12+ (no dependencies).
//   node panel/js/recommend/test/eval.js            -> tuning half only (the half used for tuning)
//   node panel/js/recommend/test/eval.js heldout    -> held-out half (run only after the thresholds are fixed in the report)
//   node panel/js/recommend/test/eval.js all
// Exit code 1 if any compatibility violation is found (an unavailable effect or a wrong layer type presented as applicable).
//
// IMPORTANT: the relevance labels ("ok" lists) below are PROVISIONAL JUDGMENTS BY THE MODEL THAT WROTE THE RECIPES,
// not the editor's. They encode what seemed editorially acceptable for each situation. Replace them with the editor's
// own accept/dismiss data before trusting the relevance numbers.
//
// The split (field `split`) was fixed in this file before any tuning run and must not be changed afterwards.
"use strict";
var path = require("path");
var R = require("../recommend.js");
var F = require("../feedback.js");
var data = require(path.join(__dirname, "..", "..", "..", "data", "recipes.json"));
var recipes = data.recipes;

var BUILTIN = {}, ALL = {};
recipes.forEach(function (r) { R.requiredEffects(r).forEach(function (m) { ALL[m] = true; if (!r.thirdParty) BUILTIN[m] = true; }); });
function without(base, names) { var o = {}, k; for (k in base) o[k] = true; (names || []).forEach(function (n) { delete o[n]; }); return o; }

var WIDE = { width: 1920, height: 1080, frameRate: 30, duration: 600 };
var VERT = { width: 1080, height: 1920, frameRate: 30, duration: 60 };
var ANIME = { width: 1920, height: 1080, frameRate: 23.976, duration: 300 };
function L(type, o) { var l = { type: type, is3D: false, hasAudio: false, hasVideo: type !== "audio" }; for (var k in (o || {})) l[k] = o[k]; return l; }
function C(o) {
    return { comp: o.comp === undefined ? WIDE : o.comp, layers: o.layers || [], shotLength: o.len === undefined ? null : o.len,
             nearBeatMs: o.beat === undefined ? null : o.beat, captionArea: !!o.cap, availableEffects: o.fx || ALL,
             intent: o.intent || "", lowPower: !!o.low, history: o.history };
}
var HITS = ["hit-exposure-flash", "hit-invert-frame", "hit-zoom-punch", "hit-distort-jolt", "hit-stop-hold", "hit-glow-burst"];
var QD = ["qd-warm-skin", "qd-soft-halation", "qd-film-grain", "qd-gentle-contrast", "qd-muted-tritone"];
var TR = ["tr-whip-blur-bridge", "tr-skew-smear", "tr-zoom-blur-bridge", "tr-flash-blur-cut", "tr-pixel-bridge", "tr-wave-smear"];
var TITLE = ["ti-glow-title", "ti-drop-lift", "ti-sticker-shadow", "ti-light-rays-glint", "sm-echo-trail", "sm-motion-blur-switch", "sm-force-motion-blur", "sm-anime-twos", "tp-deepglow-bloom"];

// ok: acceptable recipe ids (provisional model judgments). abstain: true when the right answer is no suggestion.
var CASES = [
    // caption-heavy voice-over explainer
    { id: "caption-vo-1", split: "tuning", ctx: C({ layers: [L("footage")], len: 8, cap: true, intent: "make the captions readable" }), ok: ["rd-bg-soften", "rd-bg-desat", "rd-game-ui-sharpen"] },
    { id: "caption-vo-2", split: "heldout", ctx: C({ layers: [L("solid")], len: 30, cap: true }), ok: ["rd-caption-scrim"] },
    { id: "caption-vo-3", split: "tuning", ctx: C({ layers: [L("text")], len: 4, cap: true, intent: "subtitle hard to read over gameplay" }), ok: ["rd-text-halo", "ti-drop-lift"] },
    { id: "caption-vo-4", split: "heldout", ctx: C({ comp: VERT, layers: [L("text")], len: 3, cap: true, intent: "readable captions" }), ok: ["rd-text-halo", "ti-drop-lift"] },
    { id: "caption-vo-5", split: "tuning", ctx: C({ layers: [L("adjustment")], len: 10, cap: true, intent: "explainer voice over, background too busy" }), ok: ["rd-bg-desat"] },
    { id: "caption-vo-6", split: "heldout", ctx: C({ layers: [L("footage", { hasAudio: true })], len: 12, cap: true, intent: "tutorial" }), ok: ["rd-bg-soften", "rd-bg-desat", "rd-game-ui-sharpen"] },
    // gameplay impact on a music hit
    { id: "impact-1", split: "tuning", ctx: C({ layers: [L("adjustment")], len: 0.2, beat: 20, intent: "impact on the bass hit" }), ok: HITS.concat(["tp-uni-camera-shake", "tp-uni-chromatic-hit", "tr-skew-smear"]) },
    { id: "impact-2", split: "heldout", ctx: C({ layers: [L("adjustment")], len: 0.15, beat: 10 }), ok: HITS.concat(["tp-uni-camera-shake", "tp-uni-chromatic-hit", "tr-skew-smear"]) },
    { id: "impact-3", split: "tuning", ctx: C({ layers: [L("adjustment")], len: 0.25, beat: 30, cap: true, intent: "hit" }), ok: ["hit-exposure-flash", "hit-stop-hold", "hit-glow-burst"] },
    { id: "impact-4", split: "heldout", ctx: C({ layers: [L("footage", { hasAudio: true })], len: 0.4, beat: 40, intent: "make the kill punchier", fx: BUILTIN }), ok: HITS.concat(["em-hero-pop"]) },
    { id: "impact-5", split: "tuning", ctx: C({ layers: [L("adjustment")], len: 0.2, beat: 25, low: true, intent: "explosion impact" }), ok: HITS },
    { id: "impact-6", split: "heldout", ctx: C({ comp: VERT, layers: [L("adjustment")], len: 0.2, beat: 15, intent: "beat drop" }), ok: HITS.concat(["tp-uni-camera-shake", "tp-uni-chromatic-hit"]) },
    // quiet dialogue
    { id: "quiet-1", split: "tuning", ctx: C({ layers: [L("footage", { hasAudio: true })], len: 6, intent: "quiet dialogue scene" }), ok: QD.concat(["rd-bg-desat"]) },
    { id: "quiet-2", split: "heldout", ctx: C({ layers: [L("footage", { hasAudio: true })], len: 9, beat: 900 }), ok: QD },
    { id: "quiet-3", split: "tuning", ctx: C({ layers: [L("adjustment")], len: 5, intent: "subtle calm grade for a talking head" }), ok: QD.concat(["rd-bg-desat"]) },
    { id: "quiet-4", split: "heldout", ctx: C({ layers: [L("footage", { hasAudio: true })], len: 4, intent: "make it punchy" }), ok: ["em-hero-pop", "qd-gentle-contrast"] },
    // low-powered machine missing a third-party effect
    { id: "lowpower-1", split: "tuning", ctx: C({ layers: [L("text")], len: 3, low: true, fx: BUILTIN, intent: "deep glow bloom on the title" }), ok: ["ti-glow-title", "ti-light-rays-glint"], mustBeUnavailable: ["tp-deepglow-bloom"] },
    { id: "lowpower-2", split: "heldout", ctx: C({ layers: [L("footage")], len: 3, low: true, fx: BUILTIN, intent: "twixtor slow motion" }), ok: ["sm-timewarp-slowmo", "sm-motion-blur-switch"], mustBeUnavailable: ["tp-twixtor-slowmo"] },
    { id: "lowpower-3", split: "tuning", ctx: C({ comp: VERT, layers: [L("footage")], len: 15, low: true, fx: BUILTIN, intent: "fill the vertical frame" }), ok: ["vr-fast-backdrop", "vr-mirror-blur-backdrop"] },
    { id: "lowpower-4", split: "heldout", ctx: C({ layers: [L("adjustment")], len: 0.2, beat: 30, low: true, fx: without(ALL, ["Universe_Distort_Camera_Shake_Pro", "Universe_Distort_Chromatic_Aberration"]), intent: "camera shake on hit" }), ok: HITS, mustBeUnavailable: ["tp-uni-camera-shake"] },
    // vertical short
    { id: "vertical-1", split: "tuning", ctx: C({ comp: VERT, layers: [L("footage")], len: 20 }), ok: ["vr-mirror-blur-backdrop", "vr-fast-backdrop", "vr-punchin-sharpen"] },
    { id: "vertical-2", split: "heldout", ctx: C({ comp: VERT, layers: [L("footage")], len: 12, cap: true, intent: "shorts reframe" }), ok: ["vr-mirror-blur-backdrop", "vr-fast-backdrop", "vr-punchin-sharpen", "rd-bg-soften"] },
    { id: "vertical-3", split: "tuning", ctx: C({ comp: VERT, layers: [L("solid")], len: 30, cap: true }), ok: ["rd-caption-scrim"] },
    { id: "vertical-4", split: "heldout", ctx: C({ comp: VERT, layers: [L("text")], len: 2, intent: "title pop in" }), ok: TITLE },
    // anime hold shot
    { id: "anime-1", split: "tuning", ctx: C({ comp: ANIME, layers: [L("footage")], len: 5, intent: "anime hold shot feels dead" }), ok: ["lh-heat-breath", "qd-film-grain", "lh-bulge-focus", "qd-soft-halation"] },
    { id: "anime-2", split: "heldout", ctx: C({ comp: ANIME, layers: [L("precomp")], len: 7, intent: "keep this still frame alive" }), ok: ["lh-heat-breath", "qd-film-grain", "qd-soft-halation"] },
    { id: "anime-3", split: "tuning", ctx: C({ comp: ANIME, layers: [L("precomp")], len: 0.3, beat: 35, intent: "anime impact frame" }), ok: ["hit-invert-frame", "hit-stop-hold", "hit-exposure-flash", "hit-glow-burst", "tp-uni-chromatic-hit"] },
    { id: "anime-4", split: "heldout", ctx: C({ comp: ANIME, layers: [L("precomp")], len: 3, intent: "anime style on twos" }), ok: ["sm-anime-twos"] },
    // long static shot
    { id: "static-1", split: "tuning", ctx: C({ layers: [L("footage")], len: 15 }), ok: ["lh-heat-breath", "qd-film-grain", "lh-bulge-focus"] },
    { id: "static-2", split: "heldout", ctx: C({ layers: [L("adjustment")], len: 20, intent: "long static shot is boring" }), ok: ["lh-heat-breath", "qd-film-grain"] },
    // nothing selected / no comp / nothing applicable (right answer: abstain)
    { id: "none-1", split: "tuning", ctx: C({ layers: [], intent: "impact", beat: 10 }), abstain: true },
    { id: "none-2", split: "heldout", ctx: C({ layers: [] }), abstain: true },
    { id: "nocomp", split: "tuning", ctx: C({ comp: null, layers: [] , intent: "transition" }), abstain: true },
    { id: "camera-only", split: "heldout", ctx: C({ layers: [L("camera")], len: 5, intent: "smooth" }), abstain: true },
    { id: "audio-only", split: "tuning", ctx: C({ layers: [L("audio", { hasAudio: true })], len: 0.3, beat: 5, intent: "beat hit" }), abstain: true },
    { id: "no-signal", split: "heldout", ctx: C({ layers: [L("footage")], len: 3 }), abstain: true },
    { id: "gibberish", split: "tuning", ctx: C({ layers: [L("footage")], len: 3, intent: "asdf qwerty" }), abstain: true },
    { id: "mixed-camera", split: "tuning", ctx: C({ layers: [L("text"), L("camera")], len: 3, intent: "glow" }), abstain: true },
    // transitions
    { id: "trans-1", split: "tuning", ctx: C({ layers: [L("adjustment")], len: 0.3, beat: 50, intent: "whip transition between shots" }), ok: TR },
    { id: "trans-2", split: "heldout", ctx: C({ layers: [L("adjustment")], len: 0.4, intent: "transition" }), ok: TR.concat(["hit-exposure-flash", "hit-zoom-punch"]) },
    { id: "trans-3", split: "heldout", ctx: C({ comp: VERT, layers: [L("adjustment")], len: 0.3, intent: "glitchy pixel transition" }), ok: ["tr-wave-smear", "tr-flash-blur-cut", "tr-whip-blur-bridge", "tr-skew-smear", "tr-zoom-blur-bridge"] },
    // smooth motion
    { id: "smooth-1", split: "tuning", ctx: C({ layers: [L("precomp")], len: 2, intent: "motion looks choppy, add motion blur" }), ok: ["sm-force-motion-blur", "sm-motion-blur-switch", "tp-rsmb-smooth"] },
    { id: "smooth-2", split: "heldout", ctx: C({ layers: [L("footage")], len: 4, intent: "smooth slow motion" }), ok: ["tp-twixtor-slowmo", "sm-timewarp-slowmo", "sm-pixel-motion-blur", "tp-rsmb-smooth"] },
    // titles
    { id: "title-1", split: "tuning", ctx: C({ layers: [L("text")], len: 2, intent: "title entrance" }), ok: TITLE },
    { id: "title-2", split: "heldout", ctx: C({ layers: [L("shape")], len: 2, intent: "logo reveal" }), ok: ["ti-glow-title", "ti-light-rays-glint", "ti-sticker-shadow", "ti-drop-lift", "tp-deepglow-bloom", "sm-echo-trail", "sm-force-motion-blur"] },
    // cleanup and emphasis
    { id: "clean-1", split: "tuning", ctx: C({ layers: [L("precomp")], len: 6, intent: "clean up the green screen edges" }), ok: ["cl-key-edge-choke"] },
    { id: "clean-2", split: "heldout", ctx: C({ layers: [L("footage")], len: 10, intent: "capture looks soft and blurry" }), ok: ["cl-soft-capture-sharpen", "rd-game-ui-sharpen"] },
    { id: "emph-1", split: "heldout", ctx: C({ layers: [L("footage")], len: 3, intent: "highlight this moment" }), ok: ["em-hero-pop", "lh-bulge-focus", "rd-bg-soften", "rd-bg-desat"] }
];

// Independent compatibility oracle (does not reuse the recommender's own hard filter).
function compatViolations(ctx, res) {
    var v = [];
    res.suggestions.forEach(function (s) {
        var r = recipes.filter(function (x) { return x.id === s.id; })[0];
        s.steps.forEach(function (st) { if (st.cmd === "effect.add" && ctx.availableEffects[st.args.matchName] !== true) v.push(s.id + ": effect " + st.args.matchName + " not available"); });
        (r.requires.effects || []).forEach(function (m) { if (ctx.availableEffects[m] !== true) v.push(s.id + ": required " + m + " not available"); });
        if (!ctx.comp) v.push(s.id + ": no comp");
        if (ctx.layers.length < 1) v.push(s.id + ": nothing selected");
        if (r.requires.maxSelection && ctx.layers.length > r.requires.maxSelection) v.push(s.id + ": too many layers");
        ctx.layers.forEach(function (l) { if (r.requires.layerTypes.indexOf(l.type) < 0) v.push(s.id + ": layer type " + l.type); });
    });
    if (res.suggestions.length > 3) v.push("more than 3 suggestions");
    return v;
}

function run(split) {
    var cases = CASES.filter(function (c) { return split === "all" || c.split === split; });
    var m = { n: 0, relevant: 0, hit: 0, precSum: 0, precN: 0, falseAbstain: 0, abstainExpected: 0, abstainCorrect: 0, violations: [], unavailOk: 0, unavailN: 0, shown: 0 };
    var reasons = {};
    cases.forEach(function (c) {
        var res = R.recommend(c.ctx, recipes), ids = res.suggestions.map(function (s) { return s.id; });
        var viol = compatViolations(c.ctx, res);
        m.violations = m.violations.concat(viol.map(function (x) { return c.id + " -> " + x; }));
        res.rejected.concat(res.unavailable).forEach(function (x) { var k = x.reason.replace(/'[^']*'/g, "'…'").replace(/\d+(\.\d+)?/g, "#"); reasons[k] = (reasons[k] || 0) + 1; });
        (c.mustBeUnavailable || []).forEach(function (id) { m.unavailN++; if (res.unavailable.some(function (u) { return u.id === id; })) m.unavailOk++; });
        m.n++;
        var line;
        if (c.abstain) {
            m.abstainExpected++;
            if (!ids.length) m.abstainCorrect++;
            line = (ids.length ? "FAIL " : "ok   ") + c.id + "  expected abstain; got " + (ids.length ? ids.join(", ") : "abstain: " + res.abstain);
        } else {
            m.relevant++;
            var good = ids.filter(function (id) { return c.ok.indexOf(id) >= 0; });
            if (!ids.length) m.falseAbstain++;
            else { m.precSum += good.length / ids.length; m.precN++; m.shown += ids.length; }
            if (good.length) m.hit++;
            line = (good.length ? "ok   " : "MISS ") + c.id + "  [" + res.tags.explicit.concat(res.tags.context.map(function (t) { return "~" + t; })).join(" ") + "]  -> " +
                (ids.length ? res.suggestions.map(function (s) { return s.id + (c.ok.indexOf(s.id) >= 0 ? "" : "(x)") + ":" + s.score.total; }).join(", ") : "abstain: " + res.abstain);
        }
        console.log(line);
    });
    console.log("\n== split: " + split + " (" + m.n + " contexts; " + m.relevant + " expect suggestions, " + m.abstainExpected + " expect abstain)");
    console.log("top-3 hit rate (>=1 acceptable in top 3): " + m.hit + "/" + m.relevant + " = " + (m.hit / m.relevant).toFixed(3));
    console.log("precision@shown (acceptable / shown, contexts that showed any): " + (m.precN ? (m.precSum / m.precN).toFixed(3) : "n/a") + "  (mean shown " + (m.precN ? (m.shown / m.precN).toFixed(2) : "0") + ")");
    console.log("false abstain (abstained where a suggestion was expected): " + m.falseAbstain + "/" + m.relevant);
    console.log("correct abstain: " + m.abstainCorrect + "/" + m.abstainExpected);
    console.log("missing third-party effect listed as unavailable: " + m.unavailOk + "/" + m.unavailN);
    console.log("compatibility violations: " + m.violations.length);
    m.violations.forEach(function (v) { console.log("  VIOLATION " + v); });
    console.log("rejected/unavailable reasons (count):");
    Object.keys(reasons).sort(function (a, b) { return reasons[b] - reasons[a]; }).slice(0, 15).forEach(function (k) { console.log("  " + reasons[k] + "  " + k); });
    return m.violations.length;
}

// Fuzz: random contexts with random effect availability; compatibility must hold on every one.
function fuzz(n) {
    var seed = 12345, types = ["footage", "precomp", "solid", "shape", "text", "adjustment", "camera", "light", "null", "audio"], all = Object.keys(ALL), bad = 0, i;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    for (i = 0; i < n; i++) {
        var fx = {}; all.forEach(function (m) { if (rnd() < 0.6) fx[m] = true; else if (rnd() < 0.3) fx[m] = false; });
        var layers = []; var k = Math.floor(rnd() * 4); while (k--) layers.push(L(types[Math.floor(rnd() * types.length)]));
        var tags = Object.keys(R.KEYWORDS);
        var ctx = C({ comp: rnd() < 0.1 ? null : (rnd() < 0.5 ? WIDE : VERT), layers: layers, len: rnd() * 20, beat: rnd() < 0.5 ? rnd() * 300 : undefined,
                      cap: rnd() < 0.3, fx: fx, low: rnd() < 0.3, intent: rnd() < 0.7 ? tags[Math.floor(rnd() * tags.length)] : "" });
        bad += compatViolations(ctx, R.recommend(ctx, recipes)).length;
    }
    console.log("fuzz: " + n + " random contexts, compatibility violations: " + bad);
    return bad;
}

// feedback.js self-check: opt-in, counts only, clear() deletes everything, load() sanitises.
function feedbackCheck() {
    var assert = require("assert"), s = F.create(false);
    F.record(s, "hit-exposure-flash", "accept"); assert.deepStrictEqual(s.recipes, {}, "disabled store must not record");
    F.setEnabled(s, true); F.record(s, "hit-exposure-flash", "accept"); F.record(s, "hit-exposure-flash", "dismiss"); F.record(s, "qd-film-grain", "tune");
    assert.deepStrictEqual(F.history(s)["hit-exposure-flash"], { accept: 1, tune: 0, dismiss: 1 });
    var l = F.load({ enabled: true, recipes: { "ok-id": { accept: 3, dismiss: -2, extra: "x" }, "../bad": { accept: 1 } }, secret: "x" });
    assert.deepStrictEqual(l, { version: 1, enabled: true, recipes: { "ok-id": { accept: 3, tune: 0, dismiss: 0 } } });
    F.clear(s); assert.deepStrictEqual(s.recipes, {}); assert.strictEqual(s.enabled, true);
    F.setEnabled(s, false); assert.deepStrictEqual(F.history(s), {});
    // History moves ranking but cannot override hard filters.
    var ctx = C({ layers: [L("camera")], intent: "impact", beat: 5, history: { "hit-exposure-flash": { accept: 99 } } });
    assert.strictEqual(R.recommend(ctx, recipes).suggestions.length, 0);
    console.log("feedback self-check: ok");
}

// Recipe data sanity: count, commands, provenance, required fields.
function dataCheck() {
    var assert = require("assert"), ids = {};
    assert.ok(recipes.length >= 30 && recipes.length <= 50, "recipe count");
    recipes.forEach(function (r) {
        assert.ok(!ids[r.id], "duplicate id " + r.id); ids[r.id] = true;
        ["id", "name", "intents", "steps", "requires", "fits", "visibleChanges", "renderCost", "avoidWhen", "provenance"].forEach(function (k) { assert.ok(r[k] !== undefined, r.id + " missing " + k); });
        r.steps.forEach(function (s) { assert.ok(["effect.add", "layer.setProps", "preset.applyFfx"].indexOf(s.cmd) >= 0, r.id + " bad cmd"); });
        assert.deepStrictEqual(R.requiredEffects(r).sort(), r.requires.effects.slice().sort(), r.id + " requires.effects out of sync with steps");
    });
    console.log("recipes: " + recipes.length + " (" + recipes.filter(function (r) { return r.thirdParty; }).length + " third-party), data check ok");
}

var split = process.argv[2] || "tuning";
if (["tuning", "heldout", "all"].indexOf(split) < 0) { console.error("split must be tuning, heldout or all"); process.exit(2); }
dataCheck(); feedbackCheck();
var v = run(split) + fuzz(2000);
process.exit(v ? 1 : 0);

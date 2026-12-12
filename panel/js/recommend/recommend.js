// Offline recipe recommender: hard filters, then explicit scoring rules, then a diversity pick of at most three.
// No embeddings, no network, no dependencies. Runs in CEP (Chromium 74 / Node 12) and Node 22. ES2017 at most.
//
// recommend(context, recipes, options) -> {
//   suggestions: [{ id, name, steps, why[], visibleChanges[], renderCost, score: { total, parts{} } }]  (0..3),
//   abstain: null | "plain reason",   tags: { explicit[], context[] },
//   unavailable: [{ id, name, reason }]   (a required effect is not installed: never in suggestions),
//   rejected: [{ id, name, reason }]      (wrong layers/selection, below threshold, near-duplicate, invalid)
// }
// context = { comp:{width,height,frameRate,duration}|null, layers:[{type,is3D,hasAudio,...}], shotLength (s|null),
//   nearBeatMs (ms|null), captionArea (bool), availableEffects:{matchName:true}, intent (text or tag), lowPower (bool),
//   history: { recipeId: {accept, tune, dismiss} } (optional, see feedback.js) }
// An effect counts as available only when availableEffects[matchName] === true (unknown is not available).
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(); else root.AEWRecommend = factory();
})(this, function () {
    "use strict";

    var DEFAULTS = { threshold: 30, max: 3, beatMs: 80, longShot: 6, quietMinShot: 3 };
    var ALLOWED_CMDS = { "effect.add": true, "layer.setProps": true, "preset.applyFfx": true };
    var COST_RANK = { low: 0, medium: 1, high: 2 };

    // Free text -> tags. A phrase matches on word boundaries; an exact tag name also matches.
    var KEYWORDS = {
        "punchy-reveal": ["reveal", "punchy", "punchier", "pop", "unveil", "showcase", "show off", "hype"],
        "readable-explainer": ["caption", "captions", "subtitle", "subtitles", "readable", "legible", "read", "explain", "explainer", "tutorial", "voice over", "voiceover", "voice-over", "vo", "busy background"],
        "impact-hit": ["impact", "hit", "punch", "slam", "explosion", "boom", "beat drop", "drop", "kill", "damage", "smash", "bass", "shake", "crit"],
        "smooth-move": ["smooth", "motion blur", "choppy", "stutter", "slow mo", "slowmo", "slow-mo", "slow motion", "fluid", "judder", "twixtor"],
        "vertical-reframe": ["vertical", "shorts", "tiktok", "reels", "9:16", "portrait", "reframe", "fill the frame", "fill the vertical"],
        "quiet-dialogue": ["dialogue", "dialog", "talking", "talking head", "interview", "quiet", "calm", "subtle", "conversation", "gentle", "podcast"],
        "title-entrance": ["title", "heading", "logo", "name card", "lower third", "intro text", "entrance", "pop in"],
        "emphasis": ["emphasis", "emphasise", "emphasize", "highlight", "focus", "attention", "callout", "spotlight", "moment"],
        "transition": ["transition", "bridge", "whip", "swipe", "between shots", "cut to"],
        "cleanup": ["clean", "clean up", "cleanup", "fix", "sharpen", "soft", "blurry", "noise", "banding", "edges", "fringe", "green screen", "key", "upscale"],
        "matte-edges": ["green screen", "greenscreen", "key", "keyed", "keying", "edges", "fringe", "spill", "cutout", "cut out"],
        "stylize": ["anime", "cartoon", "retro", "pixel", "glitch", "stylize", "stylise", "look", "mood", "on twos", "glow", "bloom"],
        "long-hold": ["hold", "held", "static", "still", "freeze", "boring", "dead", "alive", "long shot"]
    };

    function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    function intentTags(intent) {
        var text = String(intent || "").toLowerCase().trim(), out = [], tag, i, list;
        if (!text) return out;
        if (KEYWORDS[text]) return [text];
        for (tag in KEYWORDS) if (Object.prototype.hasOwnProperty.call(KEYWORDS, tag)) {
            list = KEYWORDS[tag];
            for (i = 0; i < list.length; i++) {
                if (new RegExp("(^|[^a-z0-9])" + escapeRe(list[i]) + "($|[^a-z0-9])").test(text)) { out.push(tag); break; }
            }
        }
        return out;
    }

    function aspectOf(comp) {
        if (!comp || !comp.width || !comp.height) return "unknown";
        var r = comp.width / comp.height;
        return r >= 1.25 ? "wide" : (r <= 0.8 ? "vertical" : "square");
    }
    function isNearBeat(ctx, o) { return typeof ctx.nearBeatMs === "number" && isFinite(ctx.nearBeatMs) && Math.abs(ctx.nearBeatMs) <= o.beatMs; }

    // Signals read from the context alone (used even when no intent is typed).
    function contextTags(ctx, o) {
        var t = [], layers = ctx.layers || [], len = ctx.shotLength, near = isNearBeat(ctx, o);
        var audio = layers.some(function (l) { return l && l.hasAudio; });
        if (ctx.captionArea) t.push("readable-explainer");
        if (near) t.push("impact-hit");
        if (aspectOf(ctx.comp) === "vertical") t.push("vertical-reframe");
        if (typeof len === "number" && len >= o.longShot && !near) t.push("long-hold");
        if (audio && !near && typeof len === "number" && len >= o.quietMinShot) t.push("quiet-dialogue");
        return t;
    }

    function requiredEffects(recipe) {
        var set = {}, out = [], i, s;
        var req = (recipe.requires && recipe.requires.effects) || [];
        for (i = 0; i < req.length; i++) set[req[i]] = true;
        for (i = 0; i < (recipe.steps || []).length; i++) { s = recipe.steps[i]; if (s && s.cmd === "effect.add" && s.args && s.args.matchName) set[s.args.matchName] = true; }
        for (var k in set) if (Object.prototype.hasOwnProperty.call(set, k)) out.push(k);
        return out;
    }
    function effectLabel(recipe, mn) {
        var i, s;
        for (i = 0; i < (recipe.steps || []).length; i++) { s = recipe.steps[i]; if (s.cmd === "effect.add" && s.args && s.args.matchName === mn && s.args.displayName) return s.args.displayName + " (" + mn + ")"; }
        return mn;
    }

    // Hard filters. Returns { kind: "ok" | "unavailable" | "rejected", reason }.
    function hardCheck(recipe, ctx) {
        var req = recipe.requires || {}, layers = ctx.layers || [], i, steps = recipe.steps || [];
        if (!steps.length) return { kind: "rejected", reason: "Recipe has no steps" };
        for (i = 0; i < steps.length; i++) if (!steps[i] || !ALLOWED_CMDS[steps[i].cmd]) return { kind: "rejected", reason: "Recipe step " + (i + 1) + " uses an unsupported command" };
        if (!ctx.comp) return { kind: "rejected", reason: "Open a comp in the timeline" };
        var minSel = Math.max(1, req.minSelection || 1); // every step acts on the selection, so at least one layer
        if (layers.length < minSel) return { kind: "rejected", reason: minSel === 1 ? "Select at least one layer" : "Select at least " + minSel + " layers" };
        if (req.maxSelection && layers.length > req.maxSelection) return { kind: "rejected", reason: req.maxSelection === 1 ? "Select exactly one layer" : "Select at most " + req.maxSelection + " layers" };
        var types = req.layerTypes || [];
        for (i = 0; i < layers.length; i++) {
            if (!layers[i] || types.indexOf(layers[i].type) < 0) return { kind: "rejected", reason: "Does not work on " + (layers[i] ? layers[i].type : "unknown") + " layers (needs " + types.join(", ") + ")" };
            if (layers[i].locked) return { kind: "rejected", reason: "Layer '" + (layers[i].name || layers[i].index) + "' is locked" };
        }
        var avail = ctx.availableEffects || {}, missing = requiredEffects(recipe).filter(function (m) { return avail[m] !== true; });
        if (missing.length) return { kind: "unavailable", reason: "Needs " + missing.map(function (m) { return effectLabel(recipe, m); }).join(", ") + ", which is not installed or not detected" };
        return { kind: "ok" };
    }

    // Scoring rules. Each fired rule adds points and, if it says something useful, a plain-words reason.
    function score(recipe, ctx, explicit, implicit, o) {
        var parts = {}, why = [], fits = recipe.fits || {}, intents = recipe.intents || [], total = 0, i;
        function add(rule, pts, text) { if (!pts) return; parts[rule] = (parts[rule] || 0) + pts; total += pts; if (text) why.push(text); }

        // R1 explicit intent: +40 for the first matching tag, +10 per further match (max +20), +10 more when the recipe's
        // primary (first) intent is one you asked for; -20 when nothing matches.
        if (explicit.length) {
            var hits = explicit.filter(function (t) { return intents.indexOf(t) >= 0; });
            if (hits.length) add("intent", 40 + Math.min(20, 10 * (hits.length - 1)) + (explicit.indexOf(intents[0]) >= 0 ? 10 : 0), "Matches what you asked for (" + hits.join(", ") + ")");
            else add("intent", -20, "");
        }
        // R1b effect named: +15 when the typed text names an effect this recipe uses (e.g. "glow", "echo").
        var said = String(ctx.intent || "").toLowerCase(), named = effectNames(recipe).filter(function (n) {
            return n.length >= 4 && new RegExp("(^|[^a-z0-9])" + escapeRe(n) + "($|[^a-z0-9])").test(said);
        });
        if (named.length) add("named", 15, "Uses " + named[0] + ", which you mentioned");
        // R2 context signals: per tag the shot itself suggests, +12 (max +24) with no typed intent, +4 (max +8) when you
        // typed one, so what you asked for outranks what the shot hints at. Tags already typed are not counted twice.
        var ctxHits = implicit.filter(function (t) { return intents.indexOf(t) >= 0 && explicit.indexOf(t) < 0; });
        if (ctxHits.length) add("context", explicit.length ? Math.min(8, 4 * ctxHits.length) : Math.min(24, 12 * ctxHits.length), "The shot suggests " + ctxHits.join(", "));
        // R3 aspect: +12 when the recipe is made for this frame shape, -30 when made for the other one.
        var asp = aspectOf(ctx.comp);
        if (fits.aspect && fits.aspect !== "any" && asp !== "unknown") {
            if (fits.aspect === asp) add("aspect", 12, "Made for " + asp + " frames");
            else add("aspect", -30, "Made for " + fits.aspect + " frames, this comp is " + asp);
        }
        // R4 shot length: +8 inside the recipe's range, -25 outside it.
        var len = ctx.shotLength, rg = fits.shotLength;
        if (typeof len === "number" && rg && rg.length === 2 && !(rg[0] <= 0 && rg[1] >= 99999)) {
            if (len >= rg[0] && len <= rg[1]) add("length", 8, "Shot length " + round(len) + " s suits it");
            else add("length", -25, "Made for shots of " + rg[0] + "-" + (rg[1] >= 99999 ? "any" : rg[1]) + " s, this one is " + round(len) + " s");
        }
        // R5 beat: recipes that want a beat get +15 near one (<= beatMs) and -15 away; recipes that avoid beats get +5 / -10.
        var near = isNearBeat(ctx, o);
        if (fits.nearBeat === true) add("beat", near ? 15 : -15, near ? "Playhead is on a beat (" + Math.round(Math.abs(ctx.nearBeatMs)) + " ms)" : "");
        else if (fits.nearBeat === false) add("beat", near ? -10 : 5, near ? "" : "No beat right here, so a calm treatment fits");
        // R6 captions: -30 for recipes that smear or warp the frame while captions are on screen.
        if (ctx.captionArea && fits.captionArea === "avoid") add("captions", -30, "");
        // R7 preferred layer type: +6 when every selected layer is a type the recipe is designed around.
        var pref = fits.layerTypes || [], layers = ctx.layers || [];
        if (pref.length && layers.length && layers.every(function (l) { return pref.indexOf(l.type) >= 0; })) add("layers", 6, "Designed for " + uniq(layers.map(function (l) { return l.type; })).join("/") + " layers");
        // R8 low-power machine: -30 for high render cost, -8 for medium.
        var cost = recipe.renderCost && recipe.renderCost.level;
        if (ctx.lowPower && cost === "high") add("power", -30, "");
        else if (ctx.lowPower && cost === "medium") add("power", -8, "");
        else if (ctx.lowPower && cost === "low") why.push("Cheap to render on this machine");
        // R9 history (opt-in): up to +/-10 from accept/tune/dismiss counts, smoothed so one click moves it a little.
        var h = ctx.history && ctx.history[recipe.id];
        if (h) {
            var a = num(h.accept), t = num(h.tune), d = num(h.dismiss);
            var hp = Math.round(10 * (a + 0.5 * t - d) / (a + t + d + 2));
            add("history", hp, hp > 0 ? "You kept this before" : "");
        }
        for (i = 0; i < why.length; i++) if (!why[i]) why.splice(i--, 1);
        return { total: total, parts: parts, why: why };
    }
    function effectNames(recipe) {
        var out = [];
        (recipe.steps || []).forEach(function (s) { if (s.cmd === "effect.add" && s.args && s.args.displayName) out.push(String(s.args.displayName).toLowerCase().replace(/^(cc\s+|uni\.)/, "")); });
        return out;
    }
    function num(v) { return typeof v === "number" && isFinite(v) && v > 0 ? v : 0; }
    function round(v) { return Math.round(v * 100) / 100; }
    function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
    function worstPart(parts) {
        var k, w = null;
        for (k in parts) if (Object.prototype.hasOwnProperty.call(parts, k) && parts[k] < 0 && (w === null || parts[k] < parts[w])) w = k;
        return w;
    }
    var PART_WORDS = { intent: "does not match what you asked for", aspect: "wrong frame shape", length: "wrong shot length", beat: "beat timing does not fit",
        captions: "would smear captions on screen", power: "too heavy for a low-powered machine", history: "you dismissed it before" };

    // Diversity: two recipes are near-duplicates if they share a family or their effect sets overlap by half or more (Jaccard).
    function nearDuplicate(a, b) {
        if (a.family && a.family === b.family) return "same kind of treatment as '" + b.name + "'";
        var ea = requiredEffects(a), eb = requiredEffects(b), inter = ea.filter(function (m) { return eb.indexOf(m) >= 0; }).length;
        var uni = ea.length + eb.length - inter;
        if (uni > 0 && inter / uni >= 0.5) return "uses mostly the same effects as '" + b.name + "'";
        if (!uni && JSON.stringify(a.steps) === JSON.stringify(b.steps)) return "same steps as '" + b.name + "'";
        return "";
    }

    function recommend(context, recipes, options) {
        var o = {}, k, ctx = context || {}, list = (recipes && recipes.recipes) || recipes || [];
        for (k in DEFAULTS) o[k] = DEFAULTS[k];
        for (k in (options || {})) if (Object.prototype.hasOwnProperty.call(options, k)) o[k] = options[k];
        o.max = Math.max(0, Math.min(3, o.max | 0));

        var explicit = intentTags(ctx.intent), implicit = contextTags(ctx, o);
        var res = { suggestions: [], abstain: null, tags: { explicit: explicit, context: implicit }, unavailable: [], rejected: [] };
        var candidates = [], hardReasons = {}, i, r, hc, sc;

        for (i = 0; i < list.length; i++) {
            r = list[i];
            if (!r || !r.id) continue;
            hc = hardCheck(r, ctx);
            if (hc.kind === "unavailable") { res.unavailable.push({ id: r.id, name: r.name, reason: hc.reason }); continue; }
            if (hc.kind === "rejected") { res.rejected.push({ id: r.id, name: r.name, reason: hc.reason }); hardReasons[hc.reason] = (hardReasons[hc.reason] || 0) + 1; continue; }
            sc = score(r, ctx, explicit, implicit, o);
            candidates.push({ r: r, s: sc });
        }
        candidates.sort(function (a, b) {
            return b.s.total - a.s.total || (COST_RANK[cost(a.r)] - COST_RANK[cost(b.r)]) || (a.r.id < b.r.id ? -1 : 1);
        });

        var picked = [];
        for (i = 0; i < candidates.length; i++) {
            var c = candidates[i], dup = "";
            if (c.s.total < o.threshold) {
                var w = worstPart(c.s.parts);
                res.rejected.push({ id: c.r.id, name: c.r.name, reason: "Score " + c.s.total + " is below " + o.threshold + (w ? " (" + PART_WORDS[w] + ")" : " (no clear signal for it)") });
                continue;
            }
            for (var j = 0; j < picked.length && !dup; j++) dup = nearDuplicate(c.r, picked[j].r);
            if (dup) { res.rejected.push({ id: c.r.id, name: c.r.name, reason: "Near-duplicate: " + dup }); continue; }
            if (picked.length >= o.max) { res.rejected.push({ id: c.r.id, name: c.r.name, reason: "Ranked below the top " + o.max }); continue; }
            picked.push(c);
        }
        res.suggestions = picked.map(function (c) {
            return { id: c.r.id, name: c.r.name, steps: JSON.parse(JSON.stringify(c.r.steps)), why: c.s.why,
                     visibleChanges: (c.r.visibleChanges || []).slice(), renderCost: c.r.renderCost,
                     score: { total: c.s.total, parts: c.s.parts } };
        });
        if (!res.suggestions.length) res.abstain = abstainReason(ctx, explicit, implicit, candidates, hardReasons, res.unavailable, o);
        return res;
    }
    function cost(r) { var c = r.renderCost && r.renderCost.level; return COST_RANK.hasOwnProperty(c) ? c : "medium"; }

    function abstainReason(ctx, explicit, implicit, candidates, hardReasons, unavailable, o) {
        if (!ctx.comp) return "Open a comp in the timeline first.";
        if (!(ctx.layers || []).length) return "Select at least one layer: every recipe acts on the selected layers.";
        if (!candidates.length) {
            var top = null, k;
            for (k in hardReasons) if (Object.prototype.hasOwnProperty.call(hardReasons, k) && (top === null || hardReasons[k] > hardReasons[top])) top = k;
            if (top) return "Nothing fits this selection: " + top + ".";
            if (unavailable.length) return "The recipes that fit need effects that are not installed.";
            return "No recipes are loaded.";
        }
        if (!explicit.length && !implicit.length) return "No clear fit for this shot. Type what you want (for example: impact, readable captions, smooth, title).";
        if (String(ctx.intent || "").trim() && !explicit.length) return "I could not match \"" + String(ctx.intent).slice(0, 60) + "\" to a treatment. Try words like impact, transition, title, captions, smooth or cleanup.";
        return "Nothing scores above the threshold (" + o.threshold + ") for this shot; the closest options conflict with it (see rejected).";
    }

    return { recommend: recommend, intentTags: intentTags, contextTags: contextTags, requiredEffects: requiredEffects,
             hardCheck: hardCheck, aspectOf: aspectOf, KEYWORDS: KEYWORDS, DEFAULTS: DEFAULTS };
});

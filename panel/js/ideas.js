// Ideas tab: offline, rule-ranked suggestions (panel/js/recommend) built from verified context only.
(function (P) {
    var $ = P.$, esc = P.esc, fx = null, store, shown = [];
    function recipes() { return P.starterRecipes(); }
    function availableEffects() { // asked once per panel session: which of the effects the recipes need are installed here
        if (fx) return Promise.resolve(fx);
        var names = {}; recipes().forEach(function (r) { AEWRecommend.requiredEffects(r).forEach(function (m) { names[m] = 1; }); });
        return P.host("effects.available", { matchNames: Object.keys(names) }).then(function (r) { fx = r.ok ? r.result : {}; return fx; });
    }
    function context(intent) {
        return P.refreshCtx().then(function (ctx) {
            if (!ctx || !ctx.comp) return { intent: intent, comp: null, layers: [] };
            return Promise.all([P.host("context.shot"), availableEffects()]).then(function (a) {
                var shot = a[0].ok ? a[0].result : {}, s = P.lastSample;
                return { intent: intent, comp: ctx.comp, layers: ctx.layers, shotLength: shot.shotLength, nearBeatMs: shot.nearBeatMs, captionArea: !!shot.captionArea, availableEffects: a[1],
                         lowPower: !!(s && s.mem.available < 3e9), history: AEWFeedback.history(store), revision: ctx.revision };
            });
        });
    }
    P.ideaContext = context;
    function fb(id, kind) { AEWFeedback.record(store, id, kind); P.settings.feedback = store; P.save(); }
    function render(res, ctx) {
        shown = res.suggestions;
        var h = res.suggestions.map(function (s, i) {
            return "<div class='item' data-idea='" + i + "'><div class='t'><b>" + esc(s.name) + "</b><span class='m'>render cost: " + esc((s.renderCost && s.renderCost.level) || "?") + "</span></div>" +
                "<div class='m'><b>Why:</b> " + esc([].concat(s.why).join("; ")) + "</div><div class='m'><b>Changes:</b> " + esc(s.visibleChanges.join("; ")) + "</div>" + (s.renderCost && s.renderCost.reason ? "<div class='m'>" + esc(s.renderCost.reason) + "</div>" : "") +
                "<div class='a'><button class='primary' data-ia='apply'>Try it</button><button data-ia='tune'>Tune</button><button data-ia='dismiss'>Dismiss</button></div></div>";
        }).join("");
        if (!res.suggestions.length) h = "<div class='empty'>" + esc(res.abstain || "Nothing fits this moment.") + "</div>";
        if (res.unavailable.length) h += "<details class='opts'><summary>" + res.unavailable.length + " not available on this PC</summary>" + P.list(res.unavailable.map(function (u) { return u.name + " — " + u.reason; })) + "</details>";
        $("idea-list").innerHTML = h;
        P.out("idea-out", "<span class='hint'>Read from the project: " + ctx.layers.length + " selected layer(s)" + (ctx.shotLength ? ", " + ctx.shotLength.toFixed(1) + " s" : "") + (typeof ctx.nearBeatMs === "number" ? ", nearest beat " + ctx.nearBeatMs.toFixed(0) + " ms away" : ", no beat markers") + (ctx.captionArea ? ", captions on screen" : "") + (ctx.lowPower ? ", low memory right now" : "") + ".</span>");
    }
    function suggest() {
        var intent = $("idea-intent").value.trim();
        return context(intent).then(function (ctx) { var res = AEWRecommend.recommend(ctx, recipes(), {}); render(res, ctx); return { ok: true, result: { suggestions: res.suggestions.map(function (s) { return { id: s.id, name: s.name, why: s.why }; }), abstain: res.abstain, unavailable: res.unavailable.length } }; });
    }
    P.panelCommands["suggest"] = function (a) { if (a.intent) $("idea-intent").value = a.intent; P.setTab("ideas"); return suggest(); };
    P.initIdeas = function () {
        store = AEWFeedback.load(P.settings.feedback || {});
        $("idea-feedback").checked = store.enabled;
        $("idea-feedback").addEventListener("change", function () { AEWFeedback.setEnabled(store, $("idea-feedback").checked); P.settings.feedback = store; P.save(); });
        $("idea-forget").onclick = function () { AEWFeedback.clear(store); P.settings.feedback = store; P.save(); P.status("Suggestion history deleted", "ok"); };
        $("idea-go").onclick = suggest;
        $("idea-intent").addEventListener("keydown", function (e) { if (e.key === "Enter") suggest(); });
        $("idea-list").addEventListener("click", function (e) {
            var b = e.target, act = b.getAttribute && b.getAttribute("data-ia"); if (!act) return;
            var card = b.closest("[data-idea]"), s = shown[+card.getAttribute("data-idea")];
            if (act === "apply") {
                P.applyPreset({ kind: "recipe", name: s.name, steps: s.steps, requires: (recipes().filter(function (r) { return r.id === s.id; })[0] || {}).requires }).then(function (r) {
                    if (!r.ok) { P.status(r.error + (r.hint ? " — " + r.hint : "") + (r.rolledBack ? " (rolled back)" : ""), r.code === "precondition" ? "warn" : "bad"); return; }
                    P.status("Applied “" + s.name + "”. Keep it or revert.", "ok");
                    card.querySelector(".a").innerHTML = "<button class='primary' data-ia='keep'>Keep</button><button data-ia='revert'>Revert</button>";
                });
            } else if (act === "keep") { fb(s.id, "accept"); card.querySelector(".a").innerHTML = "<span class='m'>Kept. Ctrl+Z still undoes it.</span>"; }
            else if (act === "revert") { P.host("edit.undo").then(function () { card.querySelector(".a").innerHTML = "<span class='m'>Reverted.</span>"; P.status("Reverted", "ok"); }); }
            else if (act === "dismiss") { fb(s.id, "dismiss"); card.remove(); }
            else if (act === "tune") { fb(s.id, "tune"); P.setTab("presets"); $("preset-new-recipe").click(); $("pe-name").value = s.name + " (tuned)"; $("pe-steps").value = JSON.stringify(s.steps, null, 1); document.querySelector("#preset-list").scrollIntoView(); $("pe-steps").closest("details").open = true; }
        });
    };
})(AEWP);

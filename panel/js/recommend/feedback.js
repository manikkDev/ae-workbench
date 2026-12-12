// Opt-in local feedback for the recommender. Operates on a plain object that the panel persists (e.g. inside
// settings.json in the user data folder); this module never touches files or the network.
//
// EXACTLY WHAT IS STORED (nothing else):
//   { version: 1, enabled: <bool>, recipes: { "<recipe id>": { accept: <int>, tune: <int>, dismiss: <int> } } }
//   - accept:  the suggestion was applied as is
//   - tune:    the suggestion was applied and then its values were changed
//   - dismiss: the suggestion was closed without applying it
// No timestamps, comp or layer names, file paths, intents typed, footage details or effect values are stored.
// While enabled is false, record() changes nothing. clear() deletes every count (the enabled choice is kept).
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(); else root.AEWFeedback = factory();
})(this, function () {
    "use strict";
    var KINDS = ["accept", "tune", "dismiss"], MAX_COUNT = 9999, MAX_RECIPES = 500, ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

    function create(enabled) { return { version: 1, enabled: !!enabled, recipes: {} }; }

    // Trust boundary: rebuild a store from whatever was read from disk, keeping only well-formed fields.
    function load(raw) {
        var s = create(raw && raw.enabled === true), src = (raw && typeof raw.recipes === "object" && raw.recipes) || {}, id, n = 0, i, v;
        for (id in src) if (Object.prototype.hasOwnProperty.call(src, id) && ID_RE.test(id) && n < MAX_RECIPES) {
            var e = { accept: 0, tune: 0, dismiss: 0 };
            for (i = 0; i < KINDS.length; i++) { v = src[id] && src[id][KINDS[i]]; e[KINDS[i]] = (typeof v === "number" && isFinite(v) && v > 0) ? Math.min(MAX_COUNT, Math.floor(v)) : 0; }
            s.recipes[id] = e; n++;
        }
        return s;
    }
    function setEnabled(store, on) { store.enabled = !!on; return store; }
    function record(store, recipeId, kind) {
        if (!store || !store.enabled) return store;
        if (KINDS.indexOf(kind) < 0) throw new Error("Unknown feedback kind: " + kind);
        if (!ID_RE.test(String(recipeId))) throw new Error("Bad recipe id");
        if (!store.recipes[recipeId] && Object.keys(store.recipes).length >= MAX_RECIPES) return store;
        var e = store.recipes[recipeId] || (store.recipes[recipeId] = { accept: 0, tune: 0, dismiss: 0 });
        e[kind] = Math.min(MAX_COUNT, e[kind] + 1);
        return store;
    }
    // Delete all history. Returns the same object, emptied, so the panel can persist it straight away.
    function clear(store) { store.recipes = {}; return store; }
    // The `history` field for recommend(): empty when feedback is off, so turning it off also stops it influencing ranking.
    function history(store) {
        var out = {}, id;
        if (!store || !store.enabled) return out;
        for (id in store.recipes) if (Object.prototype.hasOwnProperty.call(store.recipes, id)) out[id] = { accept: store.recipes[id].accept, tune: store.recipes[id].tune, dismiss: store.recipes[id].dismiss };
        return out;
    }
    return { create: create, load: load, setEnabled: setEnabled, record: record, clear: clear, history: history, KINDS: KINDS };
});

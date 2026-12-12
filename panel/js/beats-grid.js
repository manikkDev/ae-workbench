// Pure beat-grid transforms shared by the panel and the Node unit test. Times are seconds.
(function (root, factory) {
    if (typeof module === "object" && module && module.exports) module.exports = factory(); else root.AEWBeatGrid = factory();
})(this, function () {
    var G = {
        half: function (b, off) { return b.filter(function (_, i) { return i % 2 === off; }); },
        double: function (b) { var o = [], i; for (i = 0; i < b.length; i++) { o.push(b[i]); if (i + 1 < b.length) o.push((b[i] + b[i + 1]) / 2); } return o; },
        shift: function (b, frac) { var o = [], i, d; for (i = 0; i < b.length; i++) { d = i + 1 < b.length ? b[i + 1] - b[i] : b[i] - b[i - 1]; o.push(b[i] + (d || 0) * frac); } return o; },
        subdivide: function (b, n) { if (n <= 1) return b.slice(); var o = [], i, k; for (i = 0; i < b.length; i++) { o.push(b[i]); if (i + 1 < b.length) for (k = 1; k < n; k++) o.push(b[i] + (b[i + 1] - b[i]) * k / n); } return o; },
        // manual corrections survive re-analysis: deletions remove the nearest grid beat within tol, additions are merged in
        applyManual: function (b, manual, tol) {
            var o = b.filter(function (t) { return !manual.del.some(function (d) { return Math.abs(d - t) <= tol; }); });
            manual.add.forEach(function (a) { if (!o.some(function (t) { return Math.abs(t - a) <= tol / 4; })) o.push(a); });
            return o.sort(function (x, y) { return x - y; });
        },
        // source-audio seconds -> comp seconds through the layer's start and stretch (no time remap)
        toComp: function (tSrc, map) { return map.startTime + tSrc * map.stretch / 100; },
        toSrc: function (tComp, map) { return (tComp - map.startTime) * 100 / map.stretch; }
    };
    return G;
});

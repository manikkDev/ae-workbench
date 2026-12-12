/*
 * keyReduce.js - provably-redundant keyframe finder. Pure ES3 (ExtendScript + Node).
 * No AE objects: the host adapter reads keys into plain descriptors, calls
 * KeyReduce.analyze(keys, prop), then calls prop.removeKey(i) for i in result.removable
 * (already sorted highest index first, as removeKey shifts later indices).
 *
 * Key descriptor (index i in the array = AE key index i+1):
 *   { time: seconds, value: Number | [Number..],
 *     inType / outType: "LINEAR" | "BEZIER" | "HOLD"   (map from KeyframeInterpolationType),
 *     roving: Boolean, inSpatialTangent / outSpatialTangent: [Number..] (spatial only),
 *     spatialAutoBezier: Boolean, spatialContinuous: Boolean }
 * Property descriptor:
 *   { isSpatial: Boolean, unit: "pixels"|"degrees"|"percent"|"color"|"generic",
 *     tolerance: Number (optional; overrides unit default),
 *     expressions: [String]  - this property's expression (if enabled) plus every other
 *                              expression in the project that references this property,
 *     isSeparationLeader: Boolean, dimensionsSeparated: Boolean }
 * Result: { removable: [AE 1-based indices, descending], keys: [{index, removable, reason}] }
 *
 * Only removes an interior key K when, with A = last kept key and B = next key:
 *   A.out, every key strictly between A and B (in and out), and B.in are LINEAR, and every
 *   key strictly between lies on the straight line A->B in value-vs-time (per dimension,
 *   within tolerance). Then the linear curve A->B is identical to the original at every time.
 */
var KeyReduce = (function () {
    // Max allowed deviation from the line, per property unit (float noise only, not visual).
    var TOLERANCE = { pixels: 1e-3, degrees: 1e-4, percent: 1e-4, color: 1e-6, generic: 1e-6 };
    // Expression tokens that make key count/index/timing observable.
    var KEY_REF = /\bnumKeys\b|\bkey\s*\(|\bnearestKey\s*\(|\bnextKey\s*\(|\bpreviousKey\s*\(|\bloop(In|Out)(Duration)?\s*\(|\bkeyTime\b|\bkeyValue\b/;

    function isNum(v) { return typeof v === "number" && !isNaN(v) && isFinite(v); }

    function toArr(v) {
        if (isNum(v)) { return [v]; }
        if (!v || typeof v.length !== "number" || v.length === 0) { return null; }
        var out = [], i;
        for (i = 0; i < v.length; i++) { if (!isNum(v[i])) { return null; } out.push(v[i]); }
        return out;
    }

    function allZero(t) {
        if (!t) { return true; }
        for (var i = 0; i < t.length; i++) { if (t[i] !== 0) { return false; } }
        return true;
    }

    // Value of the straight line a->b at time t, per dimension.
    function lerpAt(a, b, t) {
        var va = toArr(a.value), vb = toArr(b.value), u = (t - a.time) / (b.time - a.time), out = [], d;
        for (d = 0; d < va.length; d++) { out.push(va[d] + (vb[d] - va[d]) * u); }
        return out;
    }

    function maxDev(v, w) {
        var m = 0, d;
        for (d = 0; d < v.length; d++) { m = Math.max(m, Math.abs(v[d] - w[d])); }
        return m;
    }

    function protectAll(keys, reason) {
        var res = { removable: [], keys: [] }, i;
        for (i = 0; i < keys.length; i++) { res.keys.push({ index: i + 1, removable: false, reason: reason }); }
        return res;
    }

    // Per-key reason this key can never be dropped, or "" if it is a candidate.
    function keyBlocker(k, prev, next, isSpatial, tol) {
        if (k.inType !== "LINEAR" || k.outType !== "LINEAR") {
            return k.inType === "HOLD" || k.outType === "HOLD" ? "hold key" : "bezier/eased key";
        }
        if (k.roving) { return "roving key"; }
        if (isSpatial) {
            if (!allZero(k.inSpatialTangent) || !allZero(k.outSpatialTangent)) { return "non-zero spatial tangent"; }
            if (k.spatialAutoBezier || k.spatialContinuous) { return "spatial auto/continuous bezier"; }
        }
        var v = toArr(k.value);
        if (maxDev(v, toArr(prev.value)) <= tol || maxDev(v, toArr(next.value)) <= tol) {
            return "equal value to a neighbour (bounds a hold)";
        }
        return "";
    }

    function analyze(keys, prop) {
        prop = prop || {};
        var n = keys ? keys.length : 0, i, j;
        if (n === 0) { return { removable: [], keys: [] }; }
        var tol = isNum(prop.tolerance) ? prop.tolerance : (TOLERANCE[prop.unit] || TOLERANCE.generic);
        var exprs = prop.expressions || [];
        for (i = 0; i < exprs.length; i++) {
            if (exprs[i] && KEY_REF.test(String(exprs[i]))) { return protectAll(keys, "expression references keys"); }
        }
        if (prop.isSeparationLeader && prop.dimensionsSeparated) {
            return protectAll(keys, "separated leader: reduce each dimension property instead");
        }
        var dims = toArr(keys[0].value);
        for (i = 0; i < n; i++) {
            var v = toArr(keys[i].value);
            if (!v || !dims || v.length !== dims.length || !isNum(keys[i].time)) {
                return protectAll(keys, "unsupported value type");
            }
            if (i > 0 && !(keys[i].time > keys[i - 1].time)) { return protectAll(keys, "keys not in time order"); }
            // A roving key's time depends on its neighbours, so removing any key could move it.
            if (keys[i].roving) { return protectAll(keys, "property has roving keys"); }
        }

        var res = { removable: [], keys: [] };
        res.keys.push({ index: 1, removable: false, reason: "endpoint" });
        var anchor = 0;
        for (i = 1; i < n - 1; i++) {
            var reason = keyBlocker(keys[i], keys[i - 1], keys[i + 1], prop.isSpatial, tol);
            var a = keys[anchor], b = keys[i + 1];
            if (!reason && a.outType !== "LINEAR") { reason = "previous kept key is not linear-out"; }
            if (!reason && b.inType !== "LINEAR") { reason = "next key is not linear-in"; }
            if (!reason && prop.isSpatial && (!allZero(a.outSpatialTangent) || !allZero(b.inSpatialTangent) ||
                    a.spatialAutoBezier || b.spatialAutoBezier || a.spatialContinuous || b.spatialContinuous)) {
                reason = "neighbour has spatial tangents";
            }
            if (!reason) {
                // Every key between anchor and b (already-dropped ones too) must sit on line anchor->b.
                for (j = anchor + 1; j <= i; j++) {
                    if (maxDev(toArr(keys[j].value), lerpAt(a, b, keys[j].time)) > tol) { reason = "not collinear in value/time"; break; }
                }
            }
            if (reason) {
                anchor = i;
                res.keys.push({ index: i + 1, removable: false, reason: reason });
            } else {
                res.keys.push({ index: i + 1, removable: true, reason: "collinear linear key" });
            }
        }
        if (n > 1) { res.keys.push({ index: n, removable: false, reason: "endpoint" }); }
        for (i = res.keys.length - 1; i >= 0; i--) { if (res.keys[i].removable) { res.removable.push(res.keys[i].index); } }
        return res;
    }

    // Reference evaluator for LINEAR/HOLD segments (used for self-checks); returns null on a
    // Bezier segment because its shape needs the ease data, which this module never alters.
    function evaluate(keys, t) {
        var n = keys.length, i;
        if (t <= keys[0].time) { return toArr(keys[0].value); }
        if (t >= keys[n - 1].time) { return toArr(keys[n - 1].value); }
        for (i = 0; i < n - 1; i++) {
            if (t < keys[i + 1].time) {
                if (keys[i].outType === "HOLD") { return toArr(keys[i].value); }
                if (keys[i].outType !== "LINEAR" || keys[i + 1].inType !== "LINEAR") { return null; }
                return lerpAt(keys[i], keys[i + 1], t);
            }
        }
        return toArr(keys[n - 1].value);
    }

    return { analyze: analyze, evaluate: evaluate, TOLERANCE: TOLERANCE, KEY_REF: KEY_REF };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = KeyReduce; }

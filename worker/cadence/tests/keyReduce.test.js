// Node test for host/lib/keyReduce.js. Run: node worker/cadence/tests/keyReduce.test.js
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var SRC = path.join(__dirname, "..", "..", "..", "panel", "jsx", "lib", "keyReduce.js");
var KR = require(SRC);

function L(t, v) { return { time: t, value: v, inType: "LINEAR", outType: "LINEAR" }; }
function K(t, v, inT, outT, extra) {
    var k = { time: t, value: v, inType: inT, outType: outT }, p;
    for (p in extra || {}) { k[p] = extra[p]; }
    return k;
}
function drop(keys, removable) { // removable is AE 1-based
    return keys.filter(function (k, i) { return removable.indexOf(i + 1) < 0; });
}

// Sample original vs reduced curves between frames (every 1/240 s covers 24/30/60 fps sub-frames).
function verifyEquivalent(name, keys, removable, tol) {
    var reduced = drop(keys, removable);
    var t0 = keys[0].time - 0.1, t1 = keys[keys.length - 1].time + 0.1, t, a, b, d, n = 0;
    for (t = t0; t <= t1; t += 1 / 240) {
        a = KR.evaluate(keys, t); b = KR.evaluate(reduced, t); n++;
        assert.strictEqual(a === null, b === null, name + ": bezier segment changed at t=" + t);
        if (a) { for (d = 0; d < a.length; d++) { assert.ok(Math.abs(a[d] - b[d]) <= tol * 2, name + ": curve differs at t=" + t + " dim " + d); } }
    }
    return n;
}

var cases = [
    // ---- known redundant linear keys: exact removal count ----
    { name: "1D opacity ramp, 6 collinear keys", prop: { unit: "percent" },
      keys: [L(0, 0), L(0.5, 10), L(1, 20), L(1.5, 30), L(2, 40), L(2.5, 50)], expect: [5, 4, 3, 2] },
    { name: "2D scale, uneven time spacing", prop: { unit: "percent" },
      keys: [L(0, [100, 50]), L(0.2, [104, 52]), L(1.0, [120, 60]), L(1.1, [122, 61])], expect: [3, 2] },
    { name: "3D spatial position, zero tangents", prop: { unit: "pixels", isSpatial: true },
      keys: [K(0, [0, 0, 0], "LINEAR", "LINEAR", { inSpatialTangent: [0, 0, 0], outSpatialTangent: [0, 0, 0] }),
             K(1, [10, 20, -5], "LINEAR", "LINEAR", { inSpatialTangent: [0, 0, 0], outSpatialTangent: [0, 0, 0] }),
             K(3, [30, 60, -15], "LINEAR", "LINEAR", { inSpatialTangent: [0, 0, 0], outSpatialTangent: [0, 0, 0] })], expect: [2] },
    { name: "float noise inside pixel tolerance", prop: { unit: "pixels" },
      keys: [L(0, [0, 0]), L(1, [100.0004, 50]), L(2, [200, 100.0002])], expect: [2] },
    { name: "separated X Position follower (1D)", prop: { unit: "pixels", isSeparationFollower: true },
      keys: [L(0, 960), L(0.5, 1060), L(1, 1160)], expect: [2] },

    // ---- protected keys: zero changes ----
    { name: "endpoints only", prop: {}, keys: [L(0, 0), L(1, 1)], expect: [] },
    { name: "single key", prop: {}, keys: [L(0, 5)], expect: [] },
    { name: "hold keys", prop: {}, keys: [K(0, 0, "LINEAR", "HOLD"), K(1, 1, "HOLD", "HOLD"), K(2, 2, "HOLD", "LINEAR")], expect: [] },
    { name: "eased (bezier) collinear keys", prop: {}, keys: [K(0, 0, "BEZIER", "BEZIER"), K(1, 1, "BEZIER", "BEZIER"), K(2, 2, "BEZIER", "BEZIER")], expect: [] },
    { name: "linear key between bezier neighbours", prop: {}, keys: [K(0, 0, "LINEAR", "BEZIER"), L(1, 1), K(2, 2, "BEZIER", "LINEAR")], expect: [] },
    { name: "roving key present", prop: { isSpatial: true, unit: "pixels" },
      keys: [L(0, [0, 0]), K(1, [10, 10], "LINEAR", "LINEAR", { roving: true }), L(2, [20, 20]), L(3, [30, 30])], expect: [] },
    { name: "equal values bounding a hold", prop: {}, keys: [L(0, 0), L(1, 50), L(2, 50), L(3, 50), L(4, 0)], expect: [] },
    { name: "expression uses numKeys", prop: { expressions: ["key(numKeys).value"] }, keys: [L(0, 0), L(1, 1), L(2, 2)], expect: [] },
    { name: "expression uses loopOut", prop: { expressions: ["loopOut('cycle', 2)"] }, keys: [L(0, 0), L(1, 1), L(2, 2)], expect: [] },
    { name: "expression uses nearestKey", prop: { expressions: ["", "nearestKey(time).index"] }, keys: [L(0, 0), L(1, 1), L(2, 2)], expect: [] },
    { name: "spatial with non-zero tangents", prop: { isSpatial: true, unit: "pixels" },
      keys: [L(0, [0, 0]), K(1, [10, 10], "LINEAR", "LINEAR", { inSpatialTangent: [-3, -3], outSpatialTangent: [3, 3] }), L(2, [20, 20])], expect: [] },
    { name: "spatial auto-bezier with zero tangents", prop: { isSpatial: true, unit: "pixels" },
      keys: [L(0, [0, 0]), K(1, [10, 10], "LINEAR", "LINEAR", { spatialAutoBezier: true }), L(2, [20, 20])], expect: [] },
    { name: "collinear in value but not in time", prop: {}, keys: [L(0, 0), L(0.25, 10), L(2, 20)], expect: [] },
    { name: "separated leader", prop: { isSeparationLeader: true, dimensionsSeparated: true }, keys: [L(0, [0, 0]), L(1, [1, 1]), L(2, [2, 2])], expect: [] },
    { name: "non-numeric value (shape)", prop: {}, keys: [L(0, { vertices: [] }), L(1, { vertices: [] }), L(2, { vertices: [] })], expect: [] },
    { name: "just outside tolerance", prop: { unit: "pixels" }, keys: [L(0, 0), L(1, 50.002), L(2, 100)], expect: [] },

    // ---- mixed ----
    { name: "linear run, bezier key, linear run", prop: {},
      keys: [L(0, 0), L(1, 10), L(2, 20), K(3, 30, "LINEAR", "BEZIER"), K(4, 80, "BEZIER", "LINEAR"), L(5, 90), L(6, 100), L(7, 110)],
      expect: [7, 6, 3, 2] },
    { name: "ramp, plateau, ramp", prop: {},
      keys: [L(0, 0), L(1, 5), L(2, 10), L(3, 10), L(4, 20), L(5, 30)], expect: [5, 2] },
    { name: "slope change mid-run", prop: {},
      keys: [L(0, 0), L(1, 1), L(2, 2), L(3, 4), L(4, 6), L(5, 8)], expect: [5, 4, 2] },
    { name: "drift: each key locally collinear within tol, chain is not", prop: { tolerance: 0.01 },
      keys: [L(0, 0), L(1, 1.008), L(2, 2.032), L(3, 3.072), L(4, 4.128), L(5, 5.2)],
      expect: [4, 2] },
    { name: "hold in the middle of linear runs", prop: {},
      keys: [L(0, 0), L(1, 1), K(2, 2, "LINEAR", "HOLD"), K(3, 7, "HOLD", "LINEAR"), L(4, 8), L(5, 9)], expect: [5, 2] }
];

var pass = 0, samples = 0;
cases.forEach(function (c) {
    var r = KR.analyze(c.keys, c.prop);
    assert.strictEqual(r.keys.length, c.keys.length, c.name + ": one reason per key");
    r.keys.forEach(function (k) { assert.ok(typeof k.reason === "string" && k.reason.length, c.name + ": reason missing"); });
    if (c.expect) { assert.deepStrictEqual(r.removable, c.expect, c.name + ": got " + JSON.stringify(r.removable)); }
    for (var i = 1; i < r.removable.length; i++) { assert.ok(r.removable[i] < r.removable[i - 1], c.name + ": not descending"); }
    assert.ok(r.removable.indexOf(1) < 0 && r.removable.indexOf(c.keys.length) < 0, c.name + ": endpoint removed");
    var tol = c.prop.tolerance || KR.TOLERANCE[c.prop.unit] || KR.TOLERANCE.generic;
    if (r.keys[0].reason.indexOf("unsupported") < 0) { samples += verifyEquivalent(c.name, c.keys, r.removable, tol); }
    pass++;
    console.log("ok  " + c.name + "  removed=" + JSON.stringify(r.removable));
});

// ES3 / ExtendScript lint: forbid post-ES3 syntax and APIs missing from ExtendScript.
var src = fs.readFileSync(SRC, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
var banned = [/=>/, /\blet\s/, /\bconst\s/, /`/, /\.forEach\(/, /\.map\(/, /\.filter\(/, /\.reduce\(/,
    /\.indexOf\(/, /\bJSON\./, /Object\.keys/, /\.trim\(/, /,\s*[\]}]/, /\bclass\s/, /\.\.\./];
banned.forEach(function (re) { assert.ok(!re.test(src), "ES3 lint: " + re + " found in keyReduce.js"); });

console.log("\n" + pass + "/" + cases.length + " cases passed, " + samples + " between-frame samples verified, ES3 lint clean");

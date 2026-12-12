// Tests for the keyframe curve library: data, drawing math, text/pack import, favourites/recents/folders. Run: node panel/js/test/curves.test.js
"use strict";
const assert = require("assert"), path = require("path"), fs = require("fs");
const C = require("../curves.js"), A = require("../anim-engine.js");
const D = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "data", "curves.json"), "utf8"));
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { e.message = name + ": " + e.message; throw e; } };
const byId = {}; D.curves.forEach((c) => { byId[c.id] = c; });

// ---------- data
t("data: at least 70 curves, ids unique and safe", () => {
    assert.ok(D.curves.length >= 70, "only " + D.curves.length);
    const seen = new Set();
    D.curves.forEach((c) => { assert.ok(/^[a-z0-9-]+$/.test(c.id), "id " + c.id); assert.ok(!seen.has(c.id), "duplicate id " + c.id); seen.add(c.id); });
});
t("data: names and value sets unique", () => {
    const names = new Set(), keys = new Map();
    D.curves.forEach((c) => {
        assert.ok(c.name && !names.has(c.name.toLowerCase()), "duplicate name " + c.name); names.add(c.name.toLowerCase());
        const k = C.key(c.v); assert.ok(!keys.has(k), c.id + " has the same values as " + keys.get(k)); keys.set(k, c.id);
    });
});
t("data: four numbers, x in 0..1, y inside the editor's view (-0.7..1.7)", () => {
    D.curves.forEach((c) => {
        assert.strictEqual(C.why(c.v), "", c.id);
        assert.ok(c.v[1] >= -0.7 && c.v[1] <= 1.7 && c.v[3] >= -0.7 && c.v[3] <= 1.7, c.id + " y out of view");
    });
});
t("data: every category exists and is non-empty, every curve has a category", () => {
    const cats = new Set(D.categories.map((c) => c.id));
    assert.strictEqual(cats.size, D.categories.length, "duplicate category id");
    D.curves.forEach((c) => assert.ok(cats.has(c.cat), c.id + " has unknown category " + c.cat));
    D.categories.forEach((k) => { assert.ok(k.name && k.tip, k.id + " needs a name and a tip"); assert.ok(D.curves.some((c) => c.cat === k.id), k.id + " is empty"); });
    ["Basics", "Ease in", "Ease out", "Ease in-out", "Expo", "Snappy", "Smooth / Cinematic", "Overshoot", "Bounce-ish", "Mechanical"].forEach((nm) => assert.ok(D.categories.some((k) => k.name === nm), "missing " + nm));
});
t("data: well-known numbers are exact", () => {
    const want = {
        "linear": [0, 0, 1, 1], "css-ease": [0.25, 0.1, 0.25, 1], "css-ease-in-out": [0.42, 0, 0.58, 1], "ae-easy-ease": [0.3333, 0, 0.6667, 1],
        "out-cubic": [0.33, 1, 0.68, 1], "in-out-quart": [0.76, 0, 0.24, 1], "out-expo": [0.16, 1, 0.3, 1], "in-out-circ": [0.85, 0, 0.15, 1],
        "back-out": [0.34, 1.56, 0.64, 1], "back-in-out": [0.68, -0.6, 0.32, 1.6], "out-expo-classic": [0.19, 1, 0.22, 1],
        "md-standard": [0.4, 0, 0.2, 1], "md-decelerate": [0, 0, 0.2, 1], "md-accelerate": [0.4, 0, 1, 1], "md-sharp": [0.4, 0, 0.6, 1],
        "m3-standard": [0.2, 0, 0, 1], "m3-emph-decelerate": [0.05, 0.7, 0.1, 1], "m3-emph-accelerate": [0.3, 0, 0.8, 0.15],
        "strong-in-out": [0.7, 0, 0.3, 1], "extreme-in-out": [0.9, 0, 0.1, 1]
    };
    Object.keys(want).forEach((id) => { assert.ok(byId[id], "missing " + id); assert.deepStrictEqual(byId[id].v, want[id], id); });
});
t("data: each family behaves like its category", () => {
    D.curves.forEach((c) => {
        const f = A.bezier(c.v), mid = f(0.5);
        if (c.cat === "in") assert.ok(mid < 0.45, c.id + " is not an ease in (" + mid + ")");
        if (c.cat === "out") assert.ok(mid > 0.55, c.id + " is not an ease out (" + mid + ")");
        if (c.cat === "inout") { assert.ok(c.v[1] / c.v[0] < 1 && (1 - c.v[3]) / (1 - c.v[2]) < 1, c.id + " is not slow at both ends"); }
        if (c.cat === "overshoot") assert.ok(C.overshoots(c.v), c.id + " does not overshoot");
        if (c.cat === "bounce") { // goes past an end value and comes back across it once more before settling
            let cross = 0, prev = 0, prev0 = 0;
            for (let x = 0.0025; x <= 1.0001; x += 0.0025) { const y = f(x); if ((prev - 1) * (y - 1) < 0) cross++; if (prev0 * y < 0) cross++; prev = y; prev0 = y; }
            assert.ok(C.overshoots(c.v) && cross >= 2, c.id + " does not wobble (crossings " + cross + ")");
        }
    });
});

// ---------- drawing math
t("thumbnail path: unit square corners land on the padded frame, handles map linearly", () => {
    const m = C.mapper(200, 120, [10, 12, 14, 16], { lo: 0, hi: 1 }), p = C.path([0.25, 0.1, 0.25, 1], m);
    assert.deepStrictEqual(p[0], [16, 106]); assert.deepStrictEqual(p[3], [188, 10]);
    assert.ok(Math.abs(p[1][0] - (16 + 0.25 * 172)) < 1e-9 && Math.abs(p[1][1] - (106 - 0.1 * 96)) < 1e-9);
    assert.ok(Math.abs(m.t(m.x(0.37)) - 0.37) < 1e-12 && Math.abs(m.v(m.y(-0.4)) + 0.4) < 1e-12, "inverse mapping");
});
t("thumbnail box: holds the unit square and the whole drawn curve for every library curve", () => {
    D.curves.forEach((c) => {
        const b = C.box(c.v); assert.ok(b.lo < 0 && b.hi > 1, c.id);
        A.sampleCurve(c.v, 120).forEach((pt) => assert.ok(pt.y >= b.lo && pt.y <= b.hi, c.id + " clipped at y " + pt.y));
    });
    const r = C.yRange([0.34, 1.56, 0.64, 1]); assert.ok(r[1] > 1.09 && r[1] < 1.11 && r[0] === 0, "back-out peak " + r);
});
t("overshoot flags: outside01 is the host's spatial-clamp rule, overshoots is the drawn curve", () => {
    assert.ok(!C.outside01([0.42, 0, 0.58, 1]) && C.outside01([0.34, 1.56, 0.64, 1]) && C.outside01([0.36, 0, 0.66, -0.56]));
    assert.ok(C.overshoots([0.34, 1.56, 0.64, 1]) && !C.overshoots([0.25, 0.1, 0.25, 1]));
});

// ---------- text import
t("parser: Flow-style lines with and without names", () => {
    const p = C.parseText([
        "0.33, 0, 0.67, 1", "Smooth 0.4, 0, 0.2, 1", "0.7,0,0.3,1 Strong", "Ease 2: 0.25, 0.1, 0.25, 1", "cubic-bezier(0.68, -0.6, 0.32, 1.6)",
        "Snap\t0.1\t0.9\t0.2\t1", "0.9 0 0.1 1", "M3 standard 0.2, 0, 0, 1", "  # a comment", "// another", "", "\"Quoted\", 0.5, 0, 0.5, 1"
    ].join("\r\n"));
    assert.deepStrictEqual(p.errors, []);
    const got = p.curves.map((c) => [c.name, c.v.join(",")]);
    assert.deepStrictEqual(got, [
        ["Curve 1", "0.33,0,0.67,1"], ["Smooth", "0.4,0,0.2,1"], ["Strong", "0.7,0,0.3,1"], ["Ease 2", "0.25,0.1,0.25,1"], ["Curve 5", "0.68,-0.6,0.32,1.6"],
        ["Snap", "0.1,0.9,0.2,1"], ["Curve 7", "0.9,0,0.1,1"], ["M3 standard", "0.2,0,0,1"], ["Quoted", "0.5,0,0.5,1"]
    ]);
});
t("parser: bad lines are reported with the reason, good ones still import", () => {
    const p = C.parseText("1.2, 0, 0.5, 1\n0.3, 0.2\nhello\n0.2, 9, 0.5, 1\n0.25, 0.1, 0.25, 1");
    assert.strictEqual(p.curves.length, 1);
    assert.deepStrictEqual(p.errors.map((e) => e.line), [1, 2, 3, 4]);
    assert.ok(/x values/.test(p.errors[0].why) && /four numbers/.test(p.errors[1].why) && /y values/.test(p.errors[3].why));
});
t("parseAny: JSON packs, plain arrays and text", () => {
    const pack = C.parseAny(JSON.stringify({ type: "aew-curves", version: 1, folders: [{ name: "A", curves: [{ name: "x", v: [0.1, 0.2, 0.3, 1] }, { name: "bad", v: [2, 0, 0, 1] }] }] }), "f");
    assert.strictEqual(pack.folders.length, 1); assert.strictEqual(pack.folders[0].curves.length, 1); assert.strictEqual(pack.errors.length, 1);
    const arr = C.parseAny("[[0.4,0,0.2,1],{\"name\":\"k\",\"x1\":0.1,\"y1\":0.9,\"x2\":0.2,\"y2\":1},{\"title\":\"s\",\"values\":\"0.5, 0, 0.5, 1\"}]", "Mine");
    assert.deepStrictEqual(arr.folders[0].curves.map((c) => c.name + ":" + c.v.join(",")), ["Curve 1:0.4,0,0.2,1", "k:0.1,0.9,0.2,1", "s:0.5,0,0.5,1"]);
    assert.strictEqual(arr.folders[0].name, "Mine");
    assert.deepStrictEqual(C.parseAny("[0.33, 0, 0.67, 1]", "One").folders[0].curves[0].v, [0.33, 0, 0.67, 1]);
    const txt = C.parseAny("﻿Soft 0.6,0,0.4,1", "Pasted"); assert.strictEqual(txt.folders[0].name, "Pasted"); assert.strictEqual(txt.folders[0].curves[0].name, "Soft");
    assert.strictEqual(C.parseAny("{\"nothing\":1}", "x").folders.length, 0);
});

// ---------- library: folders, favourites, recents, persistence
t("library: v2 settings.curves migrate once into a folder", () => {
    const s = { curves: [[0.1, 0.2, 0.3, 1], [5, 5, 5, 5]] }, lib = C.initLib(s);
    assert.strictEqual(s.curves, undefined); assert.strictEqual(lib.folders.length, 1); assert.strictEqual(lib.folders[0].name, "My curves");
    assert.strictEqual(lib.folders[0].curves.length, 1, "invalid curve dropped");
    C.initLib(s); assert.strictEqual(s.curveLib.folders.length, 1, "no second migration");
});
t("library: add, rename, move, move to folder, delete", () => {
    const lib = C.initLib({}), f = C.addFolder(lib, "Work"), g = C.addFolder(lib, "work");
    assert.strictEqual(g.name, "work 2", "folder names stay unique");
    const a = C.addCurve(lib, f.id, "A", [0.1, 0, 0.2, 1]), b = C.addCurve(lib, f.id, "  B  ", [0.3, 0, 0.4, 1]);
    assert.strictEqual(C.addCurve(lib, f.id, "bad", [3, 0, 0, 1]), null);
    assert.strictEqual(b.name, "B"); assert.ok(a.id.indexOf("u:") === 0 && a.id !== b.id);
    assert.ok(C.renameCurve(lib, a.id, "Alpha")); assert.strictEqual(C.find(lib, a.id).c.name, "Alpha");
    assert.ok(C.moveCurve(lib, b.id, -1)); assert.deepStrictEqual(f.curves.map((c) => c.name), ["B", "Alpha"]);
    assert.ok(!C.moveCurve(lib, b.id, -1), "already first");
    assert.ok(C.moveCurveTo(lib, b.id, g.id)); assert.strictEqual(C.find(lib, b.id).f, g);
    assert.ok(C.moveFolder(lib, g.id, -1)); assert.strictEqual(lib.folders[0], g);
    assert.ok(C.renameFolder(lib, g.id, "Work")); assert.strictEqual(g.name, "Work 2", "rename cannot collide");
    assert.ok(C.deleteCurve(lib, a.id)); assert.strictEqual(C.find(lib, a.id), null);
});
t("library: favourites and recents survive a JSON round trip and follow deletes", () => {
    const s = {}, lib = C.initLib(s), f = C.addFolder(lib, "F"), u = C.addCurve(lib, f.id, "U", [0.2, 0, 0.8, 1]);
    assert.strictEqual(C.toggleFav(lib, "out-cubic"), true); assert.strictEqual(C.toggleFav(lib, u.id), true);
    assert.deepStrictEqual(lib.favs, [u.id, "out-cubic"], "newest first");
    for (let i = 0; i < 15; i++) C.pushRecent(lib, { id: null, name: "c" + i, v: [i / 20, 0, 0.5, 1] });
    C.pushRecent(lib, { id: u.id, name: "U", v: u.v }); C.pushRecent(lib, { name: "again", v: [0.05, 0, 0.5, 1] });
    assert.strictEqual(lib.recent.length, C.MAX_RECENT); assert.strictEqual(lib.recent[0].name, "again"); assert.strictEqual(lib.recent[1].id, u.id);
    assert.strictEqual(lib.recent.filter((r) => C.key(r.v) === C.key([0.05, 0, 0.5, 1])).length, 1, "same values only once");
    const back = C.initLib(JSON.parse(JSON.stringify(s)));
    assert.deepStrictEqual(back.favs, lib.favs); assert.deepStrictEqual(back.recent, lib.recent);
    assert.ok(C.isFav(back, "out-cubic")); assert.strictEqual(C.toggleFav(back, "out-cubic"), false); assert.ok(!C.isFav(back, "out-cubic"));
    C.deleteCurve(back, u.id); assert.ok(!C.isFav(back, u.id)); assert.strictEqual(back.recent[1].id, undefined, "recent keeps the values, drops the dead id");
    C.toggleFav(back, "gone"); C.prune(back, (id) => id !== "gone"); assert.ok(!C.isFav(back, "gone"));
});
t("library: deleting a folder drops its favourites; export -> import round trip", () => {
    const lib = C.initLib({}), f = C.addFolder(lib, "Pack"), c = C.addCurve(lib, f.id, "One", [0.4, 0, 0.2, 1]);
    C.addCurve(lib, f.id, "Two", [0.68, -0.6, 0.32, 1.6]); C.toggleFav(lib, c.id); lib.view = f.id;
    const pack = C.makePack(lib);
    assert.ok(C.deleteFolder(lib, f.id)); assert.deepStrictEqual(lib.favs, []); assert.strictEqual(lib.view, "all");
    const res = C.importPack(lib, C.parseAny(JSON.stringify(pack), "x"));
    assert.strictEqual(res.curves, 2); assert.strictEqual(lib.folders[0].name, "Pack");
    assert.deepStrictEqual(lib.folders[0].curves.map((k) => k.v), [[0.4, 0, 0.2, 1], [0.68, -0.6, 0.32, 1.6]]);
    assert.strictEqual(C.importPack(lib, C.parseAny(JSON.stringify(pack), "x")).folders[0].name, "Pack 2", "imports never merge into an existing folder");
});

console.log("curves.test.js: " + n + " checks passed");

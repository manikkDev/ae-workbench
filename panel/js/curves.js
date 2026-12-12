// Keyframe curve library (Motion section): big bezier editor, categorised thumbnails, favourites, recents, folders,
// import/export. Top half: pure logic (AEWCurves, node-testable: panel/js/test/curves.test.js). Bottom half: the UI.
// Overshoot: AE's own temporal ease holds y outside 0..1 on 1D and non-spatial properties (host ease.bezier, verified);
// only a joined spatial Position path cannot go backwards, so the host flattens y to 0..1 there and says so in `notes`.
(function (root) {
    "use strict";
    var YLO = -5, YHI = 6, MAX_RECENT = 12, MAX_NAME = 48, MAX_IMPORT = 2000;

    // ---------- values
    function num(x) { return typeof x === "number" && isFinite(x); }
    function why(v) {
        if (!Array.isArray(v) || v.length !== 4) return "needs four numbers";
        for (var i = 0; i < 4; i++) if (!num(v[i])) return "needs four numbers";
        if (v[0] < 0 || v[0] > 1 || v[2] < 0 || v[2] > 1) return "x values (1st and 3rd) must be between 0 and 1";
        if (v[1] < YLO || v[1] > YHI || v[3] < YLO || v[3] > YHI) return "y values must be between " + YLO + " and " + YHI;
        return "";
    }
    function valid(v) { return !why(v); }
    function r4(x) { var r = Math.round(x * 10000) / 10000; return r === 0 ? 0 : r; }
    function key(v) { return v.map(r4).join(","); }
    function fmt(v) { return v.map(function (x) { var r = Math.round(x * 1000) / 1000; return String(r === 0 ? 0 : r); }).join(", "); }
    function cleanName(s, dflt) { s = String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim().slice(0, MAX_NAME); return s || dflt || "Curve"; }

    // ---------- geometry (P0 = (0,0), P3 = (1,1))
    function by(v, s) { var u = 1 - s; return 3 * u * u * s * v[1] + 3 * u * s * s * v[3] + s * s * s; }
    function yRange(v) { var lo = 0, hi = 1, i, y; for (i = 1; i < 96; i++) { y = by(v, i / 96); if (y < lo) lo = y; if (y > hi) hi = y; } return [lo, hi]; }
    function overshoots(v) { var r = yRange(v); return r[0] < -0.002 || r[1] > 1.002; }
    function outside01(v) { return v[1] < 0 || v[1] > 1 || v[3] < 0 || v[3] > 1; } // the host flattens these on a joined Position path
    // value range to draw: the unit square plus whatever the curve itself goes past (handles may leave the frame)
    function box(v, room) { room = room === undefined ? 0.18 : room; var r = yRange(v); return { lo: Math.min(-room, r[0] - 0.08), hi: Math.max(1 + room, r[1] + 0.08) }; }
    function mapper(w, h, pad, b) { // pad = [top, right, bottom, left]
        var iw = w - pad[1] - pad[3], ih = h - pad[0] - pad[2], span = b.hi - b.lo;
        return {
            x: function (t) { return pad[3] + t * iw; }, y: function (y) { return pad[0] + (b.hi - y) / span * ih; },
            t: function (px) { return (px - pad[3]) / iw; }, v: function (py) { return b.hi - (py - pad[0]) / ih * span; }
        };
    }
    function path(v, m) { return [[m.x(0), m.y(0)], [m.x(v[0]), m.y(v[1])], [m.x(v[2]), m.y(v[3])], [m.x(1), m.y(1)]]; }

    // ---------- text import: one curve per line, "name 0.33, 0, 0.67, 1", "0.33,0,0.67,1 name", "cubic-bezier(...)", tabs
    var NUM_RE = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
    function parseLine(line) {
        var toks = [], m, runs = [], run = null, i;
        NUM_RE.lastIndex = 0;
        while ((m = NUM_RE.exec(line))) {
            var a = m.index, b = a + m[0].length;
            if (/[A-Za-z_]/.test(line.charAt(a - 1)) || /[A-Za-z_]/.test(line.charAt(b))) continue; // part of a word ("M3", "v2")
            toks.push({ n: Number(m[0]), a: a, b: b });
        }
        for (i = 0; i < toks.length; i++) {
            if (run && /^[\s,;]*$/.test(line.slice(toks[i - 1].b, toks[i].a))) run.push(toks[i]);
            else { run = [toks[i]]; runs.push(run); }
        }
        var best = null;
        for (i = runs.length - 1; i >= 0; i--) if (runs[i].length >= 4) { best = runs[i]; break; }
        if (!best) return toks.length ? { error: "needs four numbers (found " + toks.length + ")" } : null;
        if (best.length > 4) best = best[0].a === line.search(/\S/) ? best.slice(0, 4) : best.slice(best.length - 4); // extra numbers belong to the name
        var v = best.map(function (t) { return t.n; }), bad = why(v);
        if (bad) return { error: bad };
        var name = (line.slice(0, best[0].a) + " " + line.slice(best[3].b)).replace(/cubic-bezier\s*\(?/i, " ").replace(/^[\s,;:=|()"'\[\]{}\-–—]+|[\s,;:=|()"'\[\]{}\-–—]+$/g, "");
        return { v: v, name: name };
    }
    function parseText(text) {
        var out = { curves: [], errors: [] };
        String(text || "").split(/\r?\n|\r/).forEach(function (line, i) {
            var s = line.trim(); if (!s || s.charAt(0) === "#" || s.indexOf("//") === 0) return;
            var p = parseLine(s); if (!p) { out.errors.push({ line: i + 1, text: s.slice(0, 60), why: "no numbers" }); return; }
            if (p.error) { out.errors.push({ line: i + 1, text: s.slice(0, 60), why: p.error }); return; }
            out.curves.push({ name: cleanName(p.name, "Curve " + (out.curves.length + 1)), v: p.v });
        });
        return out;
    }
    // JSON pack (ours or a plain list) -> {folders:[{name, curves:[{name, v}]}], errors}
    function curveFrom(o) {
        if (Array.isArray(o)) return { v: o };
        if (typeof o === "string") { var t = parseText(o).curves[0]; return t || { v: null, name: o }; }
        if (!o || typeof o !== "object") return { v: null };
        var v = o.v || o.values || o.bezier || o.curve || o.value;
        if (v === undefined && num(o.x1)) v = [o.x1, o.y1, o.x2, o.y2];
        if (typeof v === "string") { var p = parseText(v).curves[0]; v = p ? p.v : null; }
        return { name: o.name || o.title || o.label, v: v };
    }
    function parsePack(obj, fallbackName) {
        var out = { folders: [], errors: [] }, groups;
        if (Array.isArray(obj) && obj.length === 4 && obj.every(num)) groups = [{ name: fallbackName, curves: [obj] }];
        else if (Array.isArray(obj)) groups = [{ name: fallbackName, curves: obj }];
        else if (obj && Array.isArray(obj.folders)) groups = obj.folders;
        else if (obj && Array.isArray(obj.curves)) groups = [{ name: obj.name || fallbackName, curves: obj.curves }];
        else { out.errors.push({ line: 0, text: "", why: "not a curve pack (expected folders or curves)" }); return out; }
        groups.forEach(function (g) {
            if (!g || !Array.isArray(g.curves)) return;
            var f = { name: cleanName(g.name, fallbackName || "Imported"), curves: [] };
            g.curves.forEach(function (o, i) {
                var c = curveFrom(o), bad = c.v ? why(c.v) : "no values";
                if (bad) out.errors.push({ line: i + 1, text: f.name + " › " + cleanName(c.name, "#" + (i + 1)), why: bad });
                else f.curves.push({ name: cleanName(c.name, "Curve " + (f.curves.length + 1)), v: c.v.map(Number) });
            });
            if (f.curves.length) out.folders.push(f);
        });
        return out;
    }
    function parseAny(text, fallbackName) {
        var s = String(text || "").replace(/^﻿/, "").trim(), c = s.charAt(0);
        if (c === "{" || c === "[") { try { return parsePack(JSON.parse(s), fallbackName); } catch (e) { /* not JSON: read it as lines */ } }
        var t = parseText(s);
        return { folders: t.curves.length ? [{ name: cleanName(fallbackName, "Imported"), curves: t.curves }] : [], errors: t.errors };
    }

    // ---------- library state (lives in settings.curveLib): {folders:[{id,name,curves:[{id,name,v}]}], favs:[id], recent:[{id?,name,v}], view}
    var seq = 0;
    function uid() { return "u:" + Date.now().toString(36) + (seq++).toString(36); }
    function initLib(s) {
        var lib = s.curveLib && Array.isArray(s.curveLib.folders) ? s.curveLib : { folders: [] };
        if (!Array.isArray(lib.favs)) lib.favs = [];
        if (!Array.isArray(lib.recent)) lib.recent = [];
        if (!lib.view) lib.view = "all";
        if (Array.isArray(s.curves) && s.curves.length) { // v2 kept bare arrays in settings.curves
            var f = addFolder(lib, "My curves");
            s.curves.forEach(function (v, i) { if (valid(v)) addCurve(lib, f.id, "My curve " + (i + 1), v); });
        }
        delete s.curves;
        s.curveLib = lib;
        return lib;
    }
    function uniqueName(lib, name, self) {
        var base = cleanName(name, "Folder"), n = base, k = 2;
        function taken(x) { return lib.folders.some(function (f) { return f !== self && f.name.toLowerCase() === x.toLowerCase(); }); }
        while (taken(n)) n = base + " " + k++;
        return n;
    }
    function addFolder(lib, name) { var f = { id: uid(), name: uniqueName(lib, name), curves: [] }; lib.folders.push(f); return f; }
    function folder(lib, id) { for (var i = 0; i < lib.folders.length; i++) if (lib.folders[i].id === id) return lib.folders[i]; return null; }
    function find(lib, id) {
        for (var i = 0; i < lib.folders.length; i++) for (var j = 0; j < lib.folders[i].curves.length; j++) if (lib.folders[i].curves[j].id === id) return { c: lib.folders[i].curves[j], f: lib.folders[i], i: j };
        return null;
    }
    function addCurve(lib, folderId, name, v) { var f = folder(lib, folderId); if (!f || !valid(v)) return null; var c = { id: uid(), name: cleanName(name), v: v.slice() }; f.curves.push(c); return c; }
    function renameCurve(lib, id, name) { var h = find(lib, id); if (!h) return false; h.c.name = cleanName(name, h.c.name); return true; }
    function forget(lib, ids) { lib.favs = lib.favs.filter(function (x) { return ids.indexOf(x) < 0; }); lib.recent.forEach(function (r) { if (ids.indexOf(r.id) >= 0) delete r.id; }); }
    function deleteCurve(lib, id) { var h = find(lib, id); if (!h) return false; h.f.curves.splice(h.i, 1); forget(lib, [id]); return true; }
    function moveIn(arr, i, d) { var j = Math.max(0, Math.min(arr.length - 1, i + d)); if (j === i) return false; arr.splice(j, 0, arr.splice(i, 1)[0]); return true; }
    function moveCurve(lib, id, d) { var h = find(lib, id); return h ? moveIn(h.f.curves, h.i, d) : false; }
    function moveCurveTo(lib, id, folderId) { var h = find(lib, id), f = folder(lib, folderId); if (!h || !f || h.f === f) return false; h.f.curves.splice(h.i, 1); f.curves.push(h.c); return true; }
    function renameFolder(lib, id, name) { var f = folder(lib, id); if (!f) return false; f.name = uniqueName(lib, cleanName(name, f.name), f); return true; }
    function deleteFolder(lib, id) { var f = folder(lib, id); if (!f) return false; lib.folders.splice(lib.folders.indexOf(f), 1); forget(lib, f.curves.map(function (c) { return c.id; })); if (lib.view === id) lib.view = "all"; return true; }
    function moveFolder(lib, id, d) { var f = folder(lib, id); return f ? moveIn(lib.folders, lib.folders.indexOf(f), d) : false; }
    function isFav(lib, id) { return lib.favs.indexOf(id) >= 0; }
    function toggleFav(lib, id) { var i = lib.favs.indexOf(id); if (i >= 0) lib.favs.splice(i, 1); else lib.favs.unshift(id); return i < 0; }
    function pushRecent(lib, e) {
        var k = key(e.v), r = { name: cleanName(e.name), v: e.v.slice() };
        if (e.id) r.id = e.id;
        lib.recent = [r].concat(lib.recent.filter(function (x) { return key(x.v) !== k; })).slice(0, MAX_RECENT);
        return lib.recent;
    }
    function prune(lib, known) { lib.favs = lib.favs.filter(function (id) { return known(id); }); }
    function makePack(lib, folderIds) {
        return { type: "aew-curves", version: 1, folders: lib.folders.filter(function (f) { return !folderIds || folderIds.indexOf(f.id) >= 0; }).map(function (f) {
            return { name: f.name, curves: f.curves.map(function (c) { return { name: c.name, v: c.v.slice() }; }) };
        }) };
    }
    function importPack(lib, parsed) {
        var n = 0, made = [];
        parsed.folders.forEach(function (pf) {
            if (n >= MAX_IMPORT) return;
            var f = addFolder(lib, pf.name); made.push(f);
            pf.curves.forEach(function (c) { if (n < MAX_IMPORT && addCurve(lib, f.id, c.name, c.v)) n++; });
        });
        return { folders: made, curves: n, capped: n >= MAX_IMPORT };
    }

    var C = {
        why: why, valid: valid, key: key, fmt: fmt, cleanName: cleanName, yRange: yRange, overshoots: overshoots, outside01: outside01,
        box: box, mapper: mapper, path: path, parseLine: parseLine, parseText: parseText, parsePack: parsePack, parseAny: parseAny,
        initLib: initLib, addFolder: addFolder, folder: folder, find: find, addCurve: addCurve, renameCurve: renameCurve, deleteCurve: deleteCurve,
        moveCurve: moveCurve, moveCurveTo: moveCurveTo, renameFolder: renameFolder, deleteFolder: deleteFolder, moveFolder: moveFolder,
        isFav: isFav, toggleFav: toggleFav, pushRecent: pushRecent, prune: prune, makePack: makePack, importPack: importPack, MAX_RECENT: MAX_RECENT
    };
    if (typeof AEWP !== "undefined") { root.AEWCurves = C; ui(AEWP, C, root.AEWAnim); } // CEP defines `module` too, so test AEWP first
    else if (typeof module === "object" && module && module.exports) module.exports = C;

    // =====================================================================================================  UI
    function ui(P, C, A) {
        var $ = P.$, esc = P.esc, ic = AEWIcons.icon;
        var DATA = P.readJson(P.path.join(P.EXT, "data", "curves.json"), null) || { categories: [], curves: [] };
        var CATS = DATA.categories, BUILT = DATA.curves, byId = {}, catName = {};
        BUILT.forEach(function (c) { byId[c.id] = c; });
        CATS.forEach(function (c) { catName[c.id] = c.name; });
        var HUE = (AEWSections.sections.filter(function (s) { return s.id === "motion"; })[0] || {}).hue || "#b48cff";
        var mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null, reduce = !!(mq && mq.matches);
        var lib, cur = [0.3333, 0, 0.6667, 1], selId = "ae-easy-ease", curName = "Easy Ease (F9)", q = "", vis = [], thumbs = {};
        var root0, cv, ed = { w: 0, h: 0, b: { lo: -0.18, hi: 1.18 }, drag: -1, hover: -1, m: null }, popEl = null;

        function item(id) {
            if (!id) return null;
            if (byId[id]) return { id: id, name: byId[id].name, v: byId[id].v, tags: byId[id].tags || "", where: catName[byId[id].cat] || "" };
            var h = C.find(lib, id); return h ? { id: id, name: h.c.name, v: h.c.v, user: true, where: h.f.name } : null;
        }
        function matchLib(v) {
            var k = C.key(v), i, j;
            for (i = 0; i < BUILT.length; i++) if (C.key(BUILT[i].v) === k) return item(BUILT[i].id);
            for (i = 0; i < lib.folders.length; i++) for (j = 0; j < lib.folders[i].curves.length; j++) if (C.key(lib.folders[i].curves[j].v) === k) return item(lib.folders[i].curves[j].id);
            return null;
        }
        function persist() { P.save(); }
        function copyText(t) { var a = document.createElement("textarea"), ok = false; a.value = t; a.style.position = "fixed"; a.style.opacity = "0"; document.body.appendChild(a); a.select(); try { ok = document.execCommand("copy"); } catch (e) { ok = false; } document.body.removeChild(a); return ok; }
        function copyValues(v) { var s = C.fmt(v), ok = copyText(s); P.status(ok ? "Copied " + s : "Could not reach the clipboard: " + s, ok ? "ok" : "warn"); }

        // ---------- markup
        function build() {
            root0 = $("cv-root");
            var sideBar = $("ease-grid") && $("ease-grid").previousElementSibling; // studio-more's Both / Out / In chips
            root0.innerHTML =
                "<div class='cv-top'>" +
                  "<div class='cv-ed' id='cv-ed'><canvas id='cv-canvas' tabindex='0' aria-label='Curve editor' title='Drag a handle to shape the curve (Shift snaps to 0.05). Keys: arrows move handle 1, Shift+arrows handle 2, Alt finer, Ctrl coarser; Enter applies.'></canvas><i class='cv-pdot' id='cv-pdot'></i></div>" +
                  "<div class='cv-side'>" +
                    "<div class='cv-head'><span class='nm' id='cv-name'></span><span class='cat' id='cv-where'></span><button class='bare cv-star' id='cv-fav' title='Favourite (F)' aria-pressed='false'>" + ic("star2", 15) + "</button></div>" +
                    "<div class='bar cv-vals'><input type='text' id='cv-val' spellcheck='false' aria-label='Curve values' title='The four cubic-bezier values: x1, y1, x2, y2. Type or paste new ones and press Enter.'><button id='cv-copy' title='Copy the four values to the clipboard'>" + ic("copy", 14) + "</button></div>" +
                    "<div class='cv-ae' title='After Effects stores an ease as influence (how far the handle reaches, % of the segment) and speed. Speed is shown as a multiple of the segment&#39;s average speed: for a 500 px move over 1 s, ×2.00 means 1000 px/s.'>" +
                      "<div><span class='lbl'>Out of key A</span><b id='cv-ae-o'></b></div><div><span class='lbl'>Into key B</span><b id='cv-ae-i'></b></div></div>" +
                    "<div class='cv-warn' id='cv-warn' hidden></div>" +
                    "<div class='cv-demo' id='cv-demo' title='Preview: the block moves with this curve. Ticks mark where it is at equal time steps (close ticks = slow).'><canvas id='cv-ticks'></canvas><i class='cv-mark' id='cv-m0'></i><i class='cv-mark' id='cv-m1'></i><i class='cv-puck' id='cv-puck'></i></div>" +
                    "<div class='cv-sidehost' id='cv-sidehost'></div>" +
                    "<div class='bar cv-act'><button class='primary' id='cv-apply' title='Apply this curve to the selected keyframes (Enter)'>Apply</button><button id='cv-read' title='Read the curve from the selected keyframe pair'>Read from keys</button><button id='cv-save' title='Save this curve into one of your folders'>Save…</button></div>" +
                  "</div>" +
                "</div>" +
                "<div class='cv-tools'><div class='cv-q'>" + ic("search", 14) + "<input type='text' id='cv-q' placeholder='Search curves' spellcheck='false' aria-label='Search curves' title='Search by name, category, tag or values'></div></div>" +
                "<div class='cv-chips' id='cv-chips' role='tablist' aria-label='Curve folders'></div>" +
                "<div class='cv-grid' id='cv-grid' aria-label='Curves'></div>" +
                "<div class='bar cv-foot'><button id='cv-imp' title='Import a curve pack (.json) or a text list with one curve per line'>Import…</button><button id='cv-paste' title='Paste curves as text: one per line, four numbers and an optional name (Flow-style lists work)'>Paste list…</button><button id='cv-exp' title='Export all your folders as a .json pack'>Export…</button><span class='grow'></span><span class='lbl' id='cv-hint' title='Keyboard: arrows move through the curves, Enter applies, F favourites, F2 renames, Shift+F10 opens the menu'>Arrows · Enter · F</span></div>";
            var host = $("cv-sidehost");
            if (sideBar && sideBar.querySelector("[data-side]")) host.appendChild(sideBar);
            else { // studio-more did not make the chips: same behaviour here
                sideBar = document.createElement("div"); sideBar.className = "bar";
                sideBar.innerHTML = "<span class='lbl'>Apply to</span>" + [["both", "Both sides"], ["out", "Out of key"], ["in", "Into key"]].map(function (s, i) { return "<button class='chip' data-side='" + s[0] + "' aria-pressed='" + (i === 0) + "'>" + s[1] + "</button>"; }).join("");
                sideBar.addEventListener("click", function (e) { var s = e.target.getAttribute("data-side"); if (!s) return; P.easeSide = s; [].forEach.call(sideBar.querySelectorAll(".chip"), function (c) { c.setAttribute("aria-pressed", String(c === e.target)); }); });
                host.appendChild(sideBar); P.easeSide = P.easeSide || "both";
            }
            var tips = { both: "Ease both sides of each selected key pair (key A out, key B in)", out: "Only the outgoing side of each selected key (uses handle 1)", "in": "Only the incoming side of each selected key (uses handle 2)" };
            [].forEach.call(sideBar.querySelectorAll("[data-side]"), function (c) { c.title = tips[c.getAttribute("data-side")]; });
            sideBar.addEventListener("click", function () { drawEd(); info(); });
            if ($("ease-grid")) $("ease-grid").hidden = true;
            cv = $("cv-canvas");
        }

        // ---------- big editor
        var PAD = [14, 14, 20, 30];
        function edBox() { // the curve and both handles stay in view
            var b = C.box(cur, 0.12); b.lo = Math.min(b.lo, cur[1] - 0.1, cur[3] - 0.1); b.hi = Math.max(b.hi, cur[1] + 0.1, cur[3] + 0.1);
            if (ed.drag >= 0) { b.lo = Math.min(b.lo, ed.b.lo); b.hi = Math.max(b.hi, ed.b.hi); } ed.b = b; } // never shrinks under the pointer
        function sizeEd() {
            var w = $("cv-ed").clientWidth; if (!w) return false;
            var h = Math.round(Math.max(170, Math.min(340, w * 0.82))), dpr = window.devicePixelRatio || 1;
            if (w !== ed.w || h !== ed.h || cv.width !== Math.round(w * dpr)) { ed.w = w; ed.h = h; cv.style.height = h + "px"; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
            return true;
        }
        function drawEd() {
            if (!cv || !sizeEd()) return;
            edBox();
            var g = cv.getContext("2d"), dpr = cv.width / ed.w, w = ed.w, h = ed.h, b = ed.b, m = ed.m = C.mapper(w, h, PAD, b), i, y;
            var side = P.easeSide || "both";
            g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
            // zones past the end values
            g.fillStyle = "rgba(255,177,85,.045)";
            if (b.hi > 1) g.fillRect(m.x(0), m.y(b.hi), m.x(1) - m.x(0), m.y(1) - m.y(b.hi));
            if (b.lo < 0) g.fillRect(m.x(0), m.y(0), m.x(1) - m.x(0), m.y(b.lo) - m.y(0));
            g.lineWidth = 1;
            for (i = 0; i <= 10; i++) { g.strokeStyle = i % 5 ? "rgba(255,255,255,.035)" : "rgba(255,255,255,.07)"; g.beginPath(); g.moveTo(Math.round(m.x(i / 10)) + 0.5, m.y(b.hi)); g.lineTo(Math.round(m.x(i / 10)) + 0.5, m.y(b.lo)); g.stroke(); }
            for (y = Math.ceil(b.lo * 4) / 4; y <= b.hi + 1e-9; y += 0.25) { g.strokeStyle = (Math.abs(y) < 1e-9 || Math.abs(y - 1) < 1e-9) ? "rgba(255,255,255,.2)" : "rgba(255,255,255,.04)"; g.beginPath(); g.moveTo(m.x(0), Math.round(m.y(y)) + 0.5); g.lineTo(m.x(1), Math.round(m.y(y)) + 0.5); g.stroke(); }
            g.setLineDash([3, 4]); g.strokeStyle = "rgba(255,255,255,.12)"; g.beginPath(); g.moveTo(m.x(0), m.y(0)); g.lineTo(m.x(1), m.y(1)); g.stroke(); g.setLineDash([]);
            g.fillStyle = "#666c7a"; g.font = "10px Segoe UI, sans-serif"; g.textAlign = "right"; g.textBaseline = "middle";
            g.fillText("1", PAD[3] - 7, m.y(1)); g.fillText("0", PAD[3] - 7, m.y(0));
            g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillText("time →", (m.x(0) + m.x(1)) / 2, h - 5);
            var p = C.path(cur, m), hs = [p[1], p[2]], dim = [side === "in", side === "out"];
            g.lineWidth = 1.5;
            for (i = 0; i < 2; i++) { g.strokeStyle = dim[i] ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.4)"; g.beginPath(); g.moveTo(p[i * 3][0], p[i * 3][1]); g.lineTo(hs[i][0], hs[i][1]); g.stroke(); }
            g.strokeStyle = HUE; g.lineWidth = 3; g.lineCap = "round"; g.shadowColor = HUE; g.shadowBlur = 12;
            g.beginPath(); g.moveTo(p[0][0], p[0][1]); g.bezierCurveTo(p[1][0], p[1][1], p[2][0], p[2][1], p[3][0], p[3][1]); g.stroke(); g.shadowBlur = 0;
            [p[0], p[3]].forEach(function (q0) { g.beginPath(); g.arc(q0[0], q0[1], 3, 0, 6.29); g.fillStyle = "#8f95a3"; g.fill(); });
            for (i = 0; i < 2; i++) {
                var big = ed.hover === i || ed.drag === i;
                g.beginPath(); g.arc(hs[i][0], hs[i][1], big ? 8 : 6.5, 0, 6.29); g.fillStyle = "#17181c"; g.fill();
                g.lineWidth = 2.5; g.strokeStyle = dim[i] ? "#555a66" : (big ? HUE : "#fff"); g.stroke();
            }
            if (ed.drag >= 0) { // readout next to the dragged handle
                var hx = hs[ed.drag][0], hy = hs[ed.drag][1], txt = cur[ed.drag * 2].toFixed(2) + ", " + cur[ed.drag * 2 + 1].toFixed(2);
                g.font = "11px Segoe UI, sans-serif"; var tw = g.measureText(txt).width + 10, tx = Math.min(w - tw - 4, Math.max(4, hx + 12)), ty = Math.max(4, Math.min(h - 22, hy - 26));
                g.fillStyle = "rgba(13,15,20,.85)"; g.fillRect(tx, ty, tw, 18); g.fillStyle = "#e9ebf0"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(txt, tx + 5, ty + 9);
            }
        }
        function handleAt(px, py) {
            if (!ed.m) return { i: 0, d: 1e9 };
            var p = C.path(cur, ed.m), d1 = Math.hypot(px - p[1][0], py - p[1][1]), d2 = Math.hypot(px - p[2][0], py - p[2][1]), side = P.easeSide || "both";
            if (side === "out") return { i: 0, d: d1 }; if (side === "in") return { i: 1, d: d2 };
            return d1 <= d2 ? { i: 0, d: d1 } : { i: 1, d: d2 };
        }
        function local(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
        function dragTo(e) {
            var l = local(e), t = ed.m.t(l[0]), v = ed.m.v(l[1]), n = cur.slice();
            if (e.shiftKey) { t = Math.round(t * 20) / 20; v = Math.round(v * 20) / 20; }
            n[ed.drag * 2] = Math.max(0, Math.min(1, t)); n[ed.drag * 2 + 1] = Math.max(-2, Math.min(3, v));
            setCurve(n, null, "Custom curve", true);
        }
        function wireEditor() {
            cv.addEventListener("pointerdown", function (e) {
                if (e.button !== 0) return; var l = local(e); ed.drag = handleAt(l[0], l[1]).i;
                cv.setPointerCapture(e.pointerId); cv.classList.add("drag"); dragTo(e); cv.focus(); e.preventDefault();
            });
            cv.addEventListener("pointermove", function (e) {
                if (ed.drag >= 0) { dragTo(e); return; }
                var l = local(e), hh = handleAt(l[0], l[1]), hv = hh.d < 18 ? hh.i : -1;
                if (hv !== ed.hover) { ed.hover = hv; cv.classList.toggle("grab", hv >= 0); drawEd(); }
            });
            function end() { if (ed.drag < 0) return; ed.drag = -1; cv.classList.remove("drag"); var hit = matchLib(cur); if (hit) setCurve(hit.v, hit.id, hit.name); else { drawEd(); kickDemo(); } }
            cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
            cv.addEventListener("pointerleave", function () { if (ed.hover >= 0 && ed.drag < 0) { ed.hover = -1; cv.classList.remove("grab"); drawEd(); } });
            cv.addEventListener("keydown", function (e) {
                if (e.key === "Enter") { apply(); e.preventDefault(); return; }
                var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return;
                var step = e.altKey ? 0.001 : e.ctrlKey ? 0.1 : 0.01, k = e.shiftKey || P.easeSide === "in" ? 2 : 0, n = cur.slice();
                n[k] = Math.max(0, Math.min(1, n[k] + d[0] * step)); n[k + 1] = Math.max(-2, Math.min(3, n[k + 1] + d[1] * step));
                setCurve(n, null, "Custom curve"); e.preventDefault();
            });
            $("cv-ed").addEventListener("mouseenter", function () { anim.edHover = true; kick(); });
            $("cv-ed").addEventListener("mouseleave", function () { anim.edHover = false; });
            $("cv-demo").addEventListener("mouseenter", function () { anim.edHover = true; kick(); });
            $("cv-demo").addEventListener("mouseleave", function () { anim.edHover = false; });
            var roT = 0; // redraw a frame later: resizing the canvas inside the callback would re-trigger the observer ("loop limit exceeded")
            if (window.ResizeObserver) { var ro = new ResizeObserver(function () { if (!roT) roT = requestAnimationFrame(function () { roT = 0; drawEd(); drawTicks(); if (!raf) parkDemo(); }); }); ro.observe($("cv-ed")); ro.observe($("cv-demo")); }
            else window.addEventListener("resize", function () { drawEd(); drawTicks(); });
        }

        // ---------- side info
        function pct(x) { return (Math.round(x * 10) / 10).toFixed(1) + " %"; }
        function spd(x) { var r = Math.round(x * 100) / 100; return "×" + (r === 0 ? "0" : r.toFixed(2)); }
        function info() {
            var it = item(selId), ae = A.easeToAe(cur, 1, 1), side = P.easeSide || "both";
            $("cv-name").textContent = it ? it.name : curName; $("cv-name").title = it ? it.name : curName;
            $("cv-where").textContent = it ? it.where : "not saved";
            var fav = $("cv-fav"), on = !!(it && C.isFav(lib, it.id));
            fav.disabled = !it; fav.setAttribute("aria-pressed", String(on)); fav.title = it ? (on ? "Remove from favourites (F)" : "Add to favourites (F)") : "Save the curve first to favourite it";
            if (document.activeElement !== $("cv-val")) $("cv-val").value = C.fmt(cur);
            $("cv-ae-o").textContent = "influence " + pct(ae.out.influence) + " · speed " + spd(ae.out.speed);
            $("cv-ae-i").textContent = "influence " + pct(ae["in"].influence) + " · speed " + spd(ae["in"].speed);
            $("cv-ae-o").parentNode.style.opacity = side === "in" ? ".45" : ""; $("cv-ae-i").parentNode.style.opacity = side === "out" ? ".45" : "";
            var w = $("cv-warn");
            if (C.outside01(cur)) {
                w.hidden = false;
                w.innerHTML = "<b>" + (C.overshoots(cur) ? "Overshoot" : "Handle outside 0–1") + "</b> Exact on Scale, Rotation, Opacity, colours and separated X/Y Position. A joined Position path cannot go backwards in After Effects, so there it is flattened to 0–1 (the result will say so).";
            } else w.hidden = true;
        }

        // ---------- demo: one rAF loop for the editor dot, the demo block and the hovered thumbnail; it stops when idle
        var anim = { thumb: null, t0: 0, until: 0, edHover: false }, raf = 0, PERIOD = 1500, MOVE = 1050, fcur = A.bezier(cur);
        function kick() { if (!raf && !reduce) raf = requestAnimationFrame(frame); }
        function kickDemo() { anim.until = performance.now() + PERIOD * 2; anim.t0 = performance.now(); kick(); if (reduce) parkDemo(); }
        function demoX(y) { var d = $("cv-demo"), r = C.yRange(cur), w = d.clientWidth - 16 - 14; return 8 + (y - r[0]) / (r[1] - r[0]) * w; }
        function placeDot(t) { if (!ed.m) return; var d = $("cv-pdot"); d.style.transform = "translate(" + ed.m.x(t) + "px," + ed.m.y(fcur(t)) + "px)"; }
        function parkDemo() { $("cv-puck").style.transform = "translateX(" + demoX(1) + "px)"; $("cv-pdot").style.opacity = "0"; }
        function frame(now) {
            raf = 0;
            var live = false, sectionOn = root0.offsetParent !== null && !document.hidden;
            if (sectionOn && (now < anim.until || anim.edHover)) {
                var t = Math.min(1, ((now - anim.t0) % PERIOD) / MOVE);
                $("cv-puck").style.transform = "translateX(" + demoX(fcur(t)) + "px)";
                $("cv-pdot").style.opacity = "1"; placeDot(t); live = true;
            } else parkDemo();
            var b = anim.thumb;
            if (sectionOn && b && b.parentNode) {
                var tt = Math.min(1, ((now - (b._t0 || 0)) % PERIOD) / MOVE), mp = b._map;
                if (!mp) { var c0 = b.querySelector("canvas"), s = c0.clientWidth / c0.width; mp = b._map = { f: A.bezier(b._v), m: C.mapper(c0.width * s, c0.height * s, [16 * s, 16 * s, 16 * s, 16 * s], C.box(b._v)) }; }
                b._dot.style.transform = "translate(" + mp.m.x(tt) + "px," + mp.m.y(mp.f(tt)) + "px)";
                live = true;
            }
            if (live) raf = requestAnimationFrame(frame);
        }
        function hoverThumb(b) {
            if (anim.thumb === b) return;
            if (anim.thumb) anim.thumb.classList.remove("anim");
            anim.thumb = reduce ? null : b;
            if (anim.thumb) { b._t0 = performance.now(); b._map = null; b.classList.add("anim"); kick(); }
        }
        function drawTicks() {
            var c = $("cv-ticks"), d = $("cv-demo"), w = d.clientWidth, h = d.clientHeight; if (!w) return;
            var dpr = window.devicePixelRatio || 1; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
            var g = c.getContext("2d"), i; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
            for (i = 0; i <= 16; i++) { var x = demoX(fcur(i / 16)) + 7; g.fillStyle = i === 0 || i === 16 ? "rgba(255,255,255,.35)" : "rgba(255,255,255,.16)"; g.fillRect(Math.round(x), 6, 1, h - 12); }
            $("cv-m0").style.left = (demoX(0) + 7) + "px"; $("cv-m1").style.left = (demoX(1) + 7) + "px";
        }

        // ---------- current curve
        function setCurve(v, id, name, noDemo) {
            cur = v.slice(); selId = id || null; curName = name || "Custom curve"; fcur = A.bezier(cur);
            info(); drawEd(); drawTicks(); markSel();
            if (!noDemo) kickDemo();
        }
        function markSel() { vis.forEach(function (b) { var on = b.getAttribute("data-id") === selId; b.classList.toggle("sel", on); b.setAttribute("aria-selected", String(on)); }); }

        // ---------- thumbnails (drawn once, cached by id + values; re-filtering only moves the nodes)
        var TW = 192, TH = 116;
        function drawThumb(c, v) {
            var g = c.getContext("2d"), m = C.mapper(TW, TH, [16, 16, 16, 16], C.box(v)), p = C.path(v, m);
            g.clearRect(0, 0, TW, TH);
            g.strokeStyle = "rgba(255,255,255,.08)"; g.lineWidth = 2; g.beginPath();
            g.moveTo(m.x(0), Math.round(m.y(1)) + 1); g.lineTo(m.x(1), Math.round(m.y(1)) + 1); g.moveTo(m.x(0), Math.round(m.y(0)) + 1); g.lineTo(m.x(1), Math.round(m.y(0)) + 1); g.stroke();
            g.strokeStyle = "rgba(255,255,255,.2)"; g.lineWidth = 2; g.beginPath(); g.moveTo(p[0][0], p[0][1]); g.lineTo(p[1][0], p[1][1]); g.moveTo(p[3][0], p[3][1]); g.lineTo(p[2][0], p[2][1]); g.stroke();
            g.fillStyle = "rgba(255,255,255,.45)"; [p[1], p[2]].forEach(function (q0) { g.beginPath(); g.arc(q0[0], q0[1], 3.5, 0, 6.29); g.fill(); });
            g.strokeStyle = HUE; g.lineWidth = 5; g.lineCap = "round"; g.beginPath(); g.moveTo(p[0][0], p[0][1]); g.bezierCurveTo(p[1][0], p[1][1], p[2][0], p[2][1], p[3][0], p[3][1]); g.stroke();
        }
        function thumb(it) {
            var k = it.id + "|" + C.key(it.v), b = thumbs[k];
            if (!b) {
                b = document.createElement("button"); b.type = "button"; b.className = "bare cv-t"; b.tabIndex = -1; b.setAttribute("role", "option");
                b.innerHTML = "<span class='cv-tc'><canvas width='" + TW + "' height='" + TH + "'></canvas><i class='cv-dot'></i></span><span class='nm'></span><span class='st' data-star='1'>" + ic("star2", 11) + "</span>";
                drawThumb(b.querySelector("canvas"), it.v); b._v = it.v.slice(); b._dot = b.querySelector(".cv-dot"); thumbs[k] = b;
            }
            var fav = C.isFav(lib, it.id);
            b.setAttribute("data-id", it.id); b.querySelector(".nm").textContent = it.name; b.classList.toggle("fav", fav);
            b.querySelector(".st").title = fav ? "Remove from favourites (F)" : "Add to favourites (F)";
            b.title = it.name + "  " + C.fmt(it.v) + (C.overshoots(it.v) ? "  · overshoots" : "") + "\nClick applies it to the selected keyframes · Right-click for more" + (it.user ? " (rename, move, delete)" : "");
            return b;
        }

        // ---------- grid
        function words() { return q.toLowerCase().split(/\s+/).filter(Boolean); }
        function hit(it, extra, ws) { if (!ws.length) return true; var s = (it.name + " " + (it.tags || "") + " " + extra + " " + C.fmt(it.v)).toLowerCase(); return ws.every(function (w) { return s.indexOf(w) >= 0; }); }
        function groups() {
            var ws = words(), out = [], view = lib.view;
            if (["all", "fav", "recent"].indexOf(view) < 0 && !catName[view] && !C.folder(lib, view)) view = lib.view = "all";
            function list(arr, extra) { return arr.filter(function (it) { return it && hit(it, extra || it.where || "", ws); }); }
            if (view === "fav") out.push({ title: "Favourites", items: list(lib.favs.map(item)), empty: "Star a curve (or press F) to keep it here." });
            else if (view === "recent") out.push({ title: "Recently applied", items: list(lib.recent.map(function (r) { var it = r.id && item(r.id); return it || { id: "r:" + C.key(r.v), name: r.name, v: r.v, where: "recent" }; })), empty: "Curves you apply show up here." });
            else {
                CATS.forEach(function (c) { if (view === "all" || view === c.id) out.push({ title: c.name, tip: c.tip, items: list(BUILT.filter(function (b) { return b.cat === c.id; }).map(function (b) { return item(b.id); }), c.name) }); });
                lib.folders.forEach(function (f) { if (view === "all" || view === f.id) out.push({ title: f.name, folder: f, items: list(f.curves.map(function (c) { return item(c.id); }), f.name), empty: "Save a curve here with Save…" }); });
            }
            return out;
        }
        function render() {
            var grid = $("cv-grid"), frag = document.createDocumentFragment(), searching = !!words().length, focusId = selId, total = 0;
            closePop(); hoverThumb(null); vis = [];
            groups().forEach(function (gp) {
                if (!gp.items.length && (searching || !gp.empty)) return;
                var h = document.createElement("div"); h.className = "cv-h"; if (gp.tip) h.title = gp.tip;
                h.innerHTML = "<span>" + esc(gp.title) + "</span><span class='n'>" + gp.items.length + "</span>"; frag.appendChild(h);
                if (!gp.items.length) { var e = document.createElement("div"); e.className = "cv-empty"; e.textContent = gp.empty; frag.appendChild(e); return; }
                var cards = document.createElement("div"); cards.className = "cv-cards";
                gp.items.forEach(function (it) { var b = thumb(it); b.tabIndex = -1; cards.appendChild(b); vis.push(b); total++; });
                frag.appendChild(cards);
            });
            grid.innerHTML = ""; grid.appendChild(frag);
            if (!total && searching) grid.innerHTML = "<div class='cv-empty'>No curve matches “" + esc(q) + "”.</div>";
            var f = vis.filter(function (b) { return b.getAttribute("data-id") === focusId; })[0] || vis[0]; if (f) f.tabIndex = 0;
            markSel(); chips();
        }
        function chips() {
            var view = lib.view, n = BUILT.length + lib.folders.reduce(function (a, f) { return a + f.curves.length; }, 0), h = "";
            function chip(id, label, count, tip, cls) { return "<button class='chip" + (cls ? " " + cls : "") + "' role='tab' data-view='" + esc(id) + "' aria-pressed='" + (view === id) + "' title='" + esc(tip) + "'>" + label + (count !== undefined ? "<b>" + count + "</b>" : "") + "</button>"; }
            h += chip("all", "All", n, "Every curve, grouped");
            h += chip("fav", ic("star2", 11) + " Favourites", lib.favs.length, "Your starred curves");
            h += chip("recent", "Recent", lib.recent.length, "The last " + C.MAX_RECENT + " curves you applied");
            CATS.forEach(function (c) { h += chip(c.id, esc(c.name), BUILT.filter(function (b) { return b.cat === c.id; }).length, c.tip); });
            lib.folders.forEach(function (f) { h += chip(f.id, ic("folders", 11) + " " + esc(f.name), f.curves.length, "Your folder “" + f.name + "” · right-click to rename, move, export or delete", "mine"); });
            h += "<button class='chip add' id='cv-newf' title='Make a new folder for your curves'>+ Folder</button>";
            $("cv-chips").innerHTML = h; $("cv-count").textContent = n;
            var row = $("cv-chips"), on = row.querySelector("[aria-pressed='true']"); // keep the active chip in view
            if (on && on.offsetLeft < row.scrollLeft) row.scrollLeft = Math.max(0, on.offsetLeft - 20);
            else if (on && on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth - 24) row.scrollLeft = on.offsetLeft + on.offsetWidth - row.clientWidth + 40;
        }
        function setView(v) { lib.view = v; persist(); render(); }

        // ---------- apply / read / save
        function apply(label) {
            label = label || $("cv-name").textContent || "Curve";
            var a = { x1: cur[0], y1: cur[1], x2: cur[2], y2: cur[3] }, cmd = "ease.bezier", side = P.easeSide || "both", v = cur.slice(), id = selId;
            if (side !== "both") { a.side = side; cmd = "keys.easeSide"; }
            return P.run(cmd, a, { label: label }).then(function (r) {
                report(label, side, r);
                if (r.ok) { C.pushRecent(lib, { id: id && id.indexOf("r:") !== 0 ? id : null, name: label, v: v }); persist(); chips(); if (lib.view === "recent") render(); }
                return r;
            });
        }
        function report(label, side, r) {
            if (!r.ok) { P.note("<span class='warn'>" + esc(label) + ": " + esc(r.error || "not applied") + "</span>" + (r.hint ? "<div class='hint'>" + esc(r.hint) + "</div>" : ""), "motion"); return; }
            var x = r.result || {}, n = typeof x.pairs === "number" ? x.pairs : (x.pairs && x.pairs.length) || (typeof x.sides === "number" ? x.sides : (x.sides && x.sides.length)) || 0;
            var h = "<span class='ok'>“" + esc(label) + "” applied" + (n ? " to " + n + (side === "both" ? " keyframe pair" : " key side") + (n === 1 ? "" : "s") : "") + (side === "both" ? "" : " (" + (side === "in" ? "into key" : "out of key") + ")") + ".</span> Ctrl+Z undoes it.";
            (x.notes || []).forEach(function (s) { h += "<div class='warn'>" + esc(typeof s === "string" ? s : (s.layer || "") + " " + (s.property || "") + ": " + (s.note || s.why || "")) + "</div>"; });
            if (x.skipped && x.skipped.length) h += "<div class='warn'>Skipped</div>" + P.list(x.skipped.map(function (s) { return typeof s === "string" ? s : ((s.layer || "") + (s.property ? " · " + s.property : "") + (s.why ? ": " + s.why : "")); }));
            P.note(h, "motion");
        }
        function read() {
            P.run("ease.read", {}, { label: "Read curve", quiet: true }).then(function (r) {
                if (!r.ok) { P.status(r.error + (r.hint ? " — " + r.hint : ""), r.code === "precondition" ? "warn" : "bad"); return; }
                var x = r.result || {};
                if (x.hold) { P.status("That segment is a hold keyframe: there is no curve to read", "warn"); return; }
                if (x.x1 === undefined) { P.status("No curve came back: select a keyframe that has a next keyframe", "warn"); return; }
                var v = [x.x1, x.y1, x.x2, x.y2].map(Number), m = matchLib(v);
                if (m) setCurve(m.v, m.id, m.name); else setCurve(v, null, "From " + (x.property || "keys"));
                P.status("Read from " + [x.layer, x.property].filter(Boolean).join(" · ") + (x.key ? ", key " + x.key : "") + (m ? " — matches “" + m.name + "”" : "") + (x.flat ? " (the value does not change there, so the handle heights are flat)" : ""), "ok");
            });
        }
        function folderOptions(sel) { return lib.folders.map(function (f) { return "<option value='" + esc(f.id) + "'" + (f.id === sel ? " selected" : "") + ">" + esc(f.name) + "</option>"; }).join("") + "<option value='__new'>New folder…</option>"; }
        function saveDialog(anchor, v, name) {
            var last = lib.lastFolder && C.folder(lib, lib.lastFolder) ? lib.lastFolder : (lib.folders[0] && lib.folders[0].id);
            pop(anchor, "<div class='cv-pt'>Save curve</div><label class='lbl'>Name</label><input type='text' id='cvp-name' maxlength='48' value='" + esc(name) + "'>" +
                "<label class='lbl'>Folder</label><select id='cvp-f'>" + folderOptions(last) + "</select><input type='text' id='cvp-nf' maxlength='48' placeholder='New folder name' value='My curves'" + (lib.folders.length ? " hidden" : "") + ">" +
                "<div class='cv-pb'><button class='cv-pbtn' data-x='cancel' title='Close without changes (Esc)'>Cancel</button><button class='cv-pbtn ok' data-x='ok' title='Confirm (Enter)'>Save</button></div>", function (d) {
                    var s = d.querySelector("#cvp-f"), nf = d.querySelector("#cvp-nf");
                    if (!lib.folders.length) s.value = "__new";
                    s.addEventListener("change", function () { nf.hidden = s.value !== "__new"; if (!nf.hidden) nf.select(); });
                    d.querySelector("#cvp-name").select();
                    return function () {
                        var fid = s.value; if (fid === "__new") fid = C.addFolder(lib, nf.value || "My curves").id;
                        var c = C.addCurve(lib, fid, d.querySelector("#cvp-name").value || "My curve", v); if (!c) return;
                        lib.lastFolder = fid; persist(); render(); setCurve(c.v, c.id, c.name, true);
                        P.status("Saved “" + c.name + "” in " + C.folder(lib, fid).name, "ok");
                    };
                });
        }
        function toggleFav(id) { if (!item(id) || id.indexOf("r:") === 0) return; var on = C.toggleFav(lib, id); persist(); vis.forEach(function (b) { if (b.getAttribute("data-id") === id) thumb(item(id)); }); info(); chips(); if (lib.view === "fav") render(); P.status(on ? "Added to favourites" : "Removed from favourites", "ok"); }

        // ---------- popovers (menu, prompts, paste box): one at a time, fixed position inside #app so it inherits the hue
        function closePop() { if (popEl) { popEl.parentNode.removeChild(popEl); popEl = null; } }
        function pop(anchor, html, setup) {
            closePop();
            var d = popEl = document.createElement("div"); d.className = "cv-pop"; d.innerHTML = html; $("app").appendChild(d);
            var r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor, W = window.innerWidth, H = window.innerHeight;
            d.style.left = Math.max(6, Math.min(r.left, W - d.offsetWidth - 6)) + "px";
            d.style.top = (r.bottom + 4 + d.offsetHeight > H - 6 ? Math.max(6, r.top - d.offsetHeight - 4) : r.bottom + 4) + "px";
            var ok = setup ? setup(d) : null;
            d.addEventListener("click", function (e) { var b = e.target.closest("[data-x]"); if (!b) return; var x = b.getAttribute("data-x"); if (x === "cancel") closePop(); else if (x === "ok" && ok) { if (ok() !== false) closePop(); } });
            d.addEventListener("keydown", function (e) { if (e.key === "Escape") { closePop(); e.stopPropagation(); } else if (e.key === "Enter" && e.target.tagName === "INPUT" && ok) { if (ok() !== false) closePop(); e.preventDefault(); } });
            return d;
        }
        function ask(anchor, title, value, okLabel, fn) {
            pop(anchor, "<div class='cv-pt'>" + esc(title) + "</div><input type='text' id='cvp-in' maxlength='48' value='" + esc(value) + "'><div class='cv-pb'><button class='cv-pbtn' data-x='cancel' title='Close without changes (Esc)'>Cancel</button><button class='cv-pbtn ok' data-x='ok' title='Confirm (Enter)'>" + esc(okLabel) + "</button></div>",
                function (d) { var i = d.querySelector("#cvp-in"); i.select(); i.focus(); return function () { fn(i.value); }; });
        }
        function menu(anchor, items) {
            var d = pop(anchor, items.map(function (it, i) { return it.sep ? "<div class='cv-sep'></div>" : "<button class='cv-mi" + (it.danger ? " danger" : "") + "' data-mi='" + i + "' title='" + esc(it.tip || it.label) + "'" + (it.off ? " disabled" : "") + ">" + esc(it.label) + "</button>"; }).join(""));
            d.addEventListener("click", function (e) {
                var b = e.target.closest("[data-mi]"); if (!b) return; var it = items[+b.getAttribute("data-mi")];
                if (it.confirm && !b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = it.confirm; return; }
                closePop(); it.fn(anchor);
            });
            var f = d.querySelector(".cv-mi:not([disabled])"); if (f) f.focus();
            d.addEventListener("keydown", function (e) { var all = [].slice.call(d.querySelectorAll(".cv-mi:not([disabled])")), i = all.indexOf(document.activeElement); if (e.key === "ArrowDown" || e.key === "ArrowUp") { all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus(); e.preventDefault(); } });
        }
        function thumbMenu(b, at) {
            var id = b.getAttribute("data-id"), it = item(id) || { id: id, name: b.querySelector(".nm").textContent, v: b._v }, real = !!item(id), items = [];
            items.push({ label: "Apply", tip: "Apply to the selected keyframes", fn: function () { setCurve(it.v, real ? id : null, it.name); apply(it.name); } });
            items.push({ label: "Copy values", tip: C.fmt(it.v), fn: function () { copyValues(it.v); } });
            if (real) items.push({ label: C.isFav(lib, id) ? "Remove from favourites" : "Add to favourites", fn: function () { toggleFav(id); } });
            if (!it.user) items.push({ label: "Save a copy…", tip: "Save into one of your folders", fn: function () { saveDialog(b, it.v, it.name); } });
            if (it.user) {
                var h = C.find(lib, id);
                items.push({ sep: true });
                items.push({ label: "Rename…", tip: "F2", fn: function () { ask(b, "Rename curve", it.name, "Rename", function (n) { C.renameCurve(lib, id, n); persist(); thumb(item(id)); if (selId === id) info(); }); } });
                items.push({ label: "Move earlier", tip: "Alt+Left", off: h.i === 0, fn: function () { C.moveCurve(lib, id, -1); persist(); render(); focusId(id); } });
                items.push({ label: "Move later", tip: "Alt+Right", off: h.i === h.f.curves.length - 1, fn: function () { C.moveCurve(lib, id, 1); persist(); render(); focusId(id); } });
                lib.folders.forEach(function (f) { if (f !== h.f) items.push({ label: "Move to “" + f.name + "”", fn: function () { C.moveCurveTo(lib, id, f.id); persist(); render(); } }); });
                items.push({ sep: true });
                items.push({ label: "Delete", confirm: "Really delete?", danger: true, tip: "Delete this saved curve", fn: function () { C.deleteCurve(lib, id); persist(); if (selId === id) { selId = null; info(); } render(); P.status("Deleted “" + it.name + "”", "ok"); } });
            }
            menu(at || b, items);
        }
        function folderMenu(chip, at) {
            var f = C.folder(lib, chip.getAttribute("data-view")); if (!f) return;
            var i = lib.folders.indexOf(f);
            menu(at || chip, [
                { label: "Rename…", fn: function () { ask(chip, "Rename folder", f.name, "Rename", function (n) { C.renameFolder(lib, f.id, n); persist(); render(); if (selId && C.find(lib, selId)) info(); }); } },
                { label: "Move left", off: i === 0, fn: function () { C.moveFolder(lib, f.id, -1); persist(); render(); } },
                { label: "Move right", off: i === lib.folders.length - 1, fn: function () { C.moveFolder(lib, f.id, 1); persist(); render(); } },
                { label: "Export this folder…", off: !f.curves.length, fn: function () { exportPack([f.id], f.name); } },
                { sep: true },
                { label: "Delete folder" + (f.curves.length ? " and its " + f.curves.length + " curve" + (f.curves.length === 1 ? "" : "s") : ""), confirm: "Really delete?", danger: true, fn: function () { C.deleteFolder(lib, f.id); persist(); render(); info(); P.status("Deleted folder “" + f.name + "”", "ok"); } }
            ]);
        }
        function focusId(id) { var b = vis.filter(function (x) { return x.getAttribute("data-id") === id; })[0]; if (b) focusThumb(b, false); }

        // ---------- import / export
        function exportPack(ids, name) {
            var pack = C.makePack(lib, ids), n = pack.folders.reduce(function (a, f) { return a + f.curves.length; }, 0);
            if (!n) { P.status("Nothing to export yet: save a curve into a folder first", "warn"); return; }
            var r = window.cep && window.cep.fs.showSaveDialogEx("Export curves", "", ["json"], (name || "ae-workbench-curves").replace(/[\\/:*?"<>|]+/g, "-") + ".json");
            if (!r || r.err || !r.data) return;
            var file = /\.json$/i.test(r.data) ? r.data : r.data + ".json";
            try { P.fs.writeFileSync(file, JSON.stringify(pack, null, 1), "utf8"); P.status("Exported " + n + " curve" + (n === 1 ? "" : "s") + " to " + file, "ok"); }
            catch (e) { P.status("Could not write the file: " + e.message, "bad"); }
        }
        function takeParsed(parsed, what) {
            var res = C.importPack(lib, parsed), errs = parsed.errors;
            if (!res.curves) { P.note("<span class='warn'>No curves found in " + esc(what) + ".</span>" + (errs.length ? P.list(errs.slice(0, 6).map(function (e) { return (e.line ? "line " + e.line + ": " : "") + e.text + " — " + e.why; })) : ""), "motion"); return; }
            persist(); if (res.folders.length === 1) lib.view = res.folders[0].id; render();
            P.note("<span class='ok'>Imported " + res.curves + " curve" + (res.curves === 1 ? "" : "s") + " into " + res.folders.map(function (f) { return "“" + esc(f.name) + "”"; }).join(", ") + ".</span>" + (res.capped ? "<div class='warn'>Stopped at 2000 curves.</div>" : "") +
                (errs.length ? "<div class='warn'>" + errs.length + " line" + (errs.length === 1 ? "" : "s") + " skipped</div>" + P.list(errs.slice(0, 6).map(function (e) { return (e.line ? "line " + e.line + ": " : "") + e.text + " — " + e.why; })) : ""), "motion");
        }
        function importFile() {
            var r = window.cep && window.cep.fs.showOpenDialog(false, false, "Import curves", "", ["json", "txt"]); if (!r || r.err || !r.data || !r.data.length) return;
            var f = r.data[0], text;
            try { if (P.fs.statSync(f).size > 2 * 1048576) { P.status("That file is over 2 MB: not a curve pack", "warn"); return; } text = P.fs.readFileSync(f, "utf8"); }
            catch (e) { P.status("Could not read the file: " + e.message, "bad"); return; }
            takeParsed(C.parseAny(text, P.path.basename(f).replace(/\.[^.]+$/, "")), P.path.basename(f));
        }
        function pasteBox(anchor) {
            pop(anchor, "<div class='cv-pt'>Paste curves</div><div class='lbl'>One per line: four numbers and an optional name.</div><textarea id='cvp-t' rows='6' spellcheck='false' placeholder='Smooth 0.33, 0, 0.67, 1&#10;0.4, 0, 0.2, 1 Standard&#10;cubic-bezier(0.7, 0, 0.3, 1)'></textarea>" +
                "<label class='lbl'>Into a new folder</label><input type='text' id='cvp-fn' maxlength='48' value='Pasted'><div class='lbl' id='cvp-c'>Nothing to import yet.</div>" +
                "<div class='cv-pb'><button class='cv-pbtn' data-x='cancel' title='Close without changes (Esc)'>Cancel</button><button class='cv-pbtn ok' data-x='ok' title='Confirm (Enter)'>Import</button></div>", function (d) {
                    var t = d.querySelector("#cvp-t"), c = d.querySelector("#cvp-c"); t.focus();
                    t.addEventListener("input", function () { var p = C.parseAny(t.value, "x"), n = p.folders.reduce(function (a, f) { return a + f.curves.length; }, 0); c.textContent = n + " curve" + (n === 1 ? "" : "s") + " found" + (p.errors.length ? ", " + p.errors.length + " line" + (p.errors.length === 1 ? "" : "s") + " cannot be read (" + p.errors[0].why + ")" : ""); });
                    return function () { var p = C.parseAny(t.value, d.querySelector("#cvp-fn").value || "Pasted"); if (!p.folders.length) { c.textContent = "No curves found: each line needs four numbers."; return false; } takeParsed(p, "the pasted text"); };
                });
        }

        // ---------- grid interaction
        function focusThumb(b, load) {
            vis.forEach(function (x) { x.tabIndex = -1; }); b.tabIndex = 0; b.focus();
            if (b.scrollIntoView) b.scrollIntoView({ block: "nearest" });
            if (load) { var id = b.getAttribute("data-id"), it = item(id); setCurve(b._v, id, it ? it.name : b.querySelector(".nm").textContent); }
            hoverThumb(b);
        }
        function vertical(i, dir) {
            var b = vis[i], top = b.offsetTop, x = b.offsetLeft, best = -1, rowTop = null, bestDx = 1e9, j;
            for (j = i + dir; j >= 0 && j < vis.length; j += dir) {
                var t = vis[j].offsetTop; if (t === top) continue;
                if (rowTop === null) rowTop = t; if (t !== rowTop) break;
                var dx = Math.abs(vis[j].offsetLeft - x); if (dx < bestDx) { bestDx = dx; best = j; }
            }
            return best;
        }
        function wireGrid() {
            var grid = $("cv-grid");
            grid.addEventListener("click", function (e) {
                var b = e.target.closest(".cv-t"); if (!b) return; var id = b.getAttribute("data-id");
                if (e.target.closest("[data-star]")) { toggleFav(id); return; }
                var it = item(id), name = it ? it.name : b.querySelector(".nm").textContent;
                vis.forEach(function (x) { x.tabIndex = -1; }); b.tabIndex = 0;
                setCurve(b._v, id, name); apply(name);
                b.classList.remove("done"); void b.offsetWidth; b.classList.add("done");
            });
            grid.addEventListener("contextmenu", function (e) { var b = e.target.closest(".cv-t"); if (!b) return; e.preventDefault(); thumbMenu(b, { left: e.clientX, top: e.clientY, bottom: e.clientY }); });
            grid.addEventListener("mouseover", function (e) { var b = e.target.closest(".cv-t"); if (b) hoverThumb(b); });
            grid.addEventListener("mouseleave", function () { var f = document.activeElement; hoverThumb(f && f.classList && f.classList.contains("cv-t") ? f : null); });
            grid.addEventListener("focusout", function () { setTimeout(function () { if (!grid.contains(document.activeElement) && !grid.querySelector(".cv-t:hover")) hoverThumb(null); }, 0); });
            grid.addEventListener("keydown", function (e) {
                var b = e.target.closest && e.target.closest(".cv-t"); if (!b) return;
                var i = vis.indexOf(b), id = b.getAttribute("data-id"), j = -1, it = item(id);
                if (e.altKey && it && it.user && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { C.moveCurve(lib, id, e.key === "ArrowLeft" ? -1 : 1); persist(); render(); focusId(id); e.preventDefault(); return; }
                if (e.key === "ArrowRight") j = Math.min(vis.length - 1, i + 1); else if (e.key === "ArrowLeft") j = Math.max(0, i - 1);
                else if (e.key === "ArrowDown") j = vertical(i, 1); else if (e.key === "ArrowUp") j = vertical(i, -1);
                else if (e.key === "Home") j = 0; else if (e.key === "End") j = vis.length - 1;
                else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) { toggleFav(id); e.preventDefault(); return; }
                else if (e.key === "F2" && it && it.user) { ask(b, "Rename curve", it.name, "Rename", function (n) { C.renameCurve(lib, id, n); persist(); thumb(item(id)); if (selId === id) info(); }); e.preventDefault(); return; }
                else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { thumbMenu(b); e.preventDefault(); return; }
                else return;
                if (j >= 0 && j !== i) focusThumb(vis[j], true);
                e.preventDefault();
            });
            var chipsEl = $("cv-chips");
            chipsEl.addEventListener("click", function (e) {
                var c = e.target.closest(".chip"); if (!c) return;
                if (c.id === "cv-newf") { ask(c, "New folder", "My curves", "Create", function (n) { var f = C.addFolder(lib, n); persist(); setView(f.id); }); return; }
                setView(c.getAttribute("data-view"));
            });
            chipsEl.addEventListener("contextmenu", function (e) { var c = e.target.closest(".chip.mine"); if (!c) return; e.preventDefault(); folderMenu(c, { left: e.clientX, top: e.clientY, bottom: e.clientY }); });
            chipsEl.addEventListener("keydown", function (e) { var c = e.target.closest(".chip.mine"); if (c && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) { folderMenu(c); e.preventDefault(); } });
            chipsEl.addEventListener("wheel", function (e) { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && chipsEl.scrollWidth > chipsEl.clientWidth) { chipsEl.scrollLeft += e.deltaY; e.preventDefault(); } });
            var qt = 0;
            $("cv-q").addEventListener("input", function () { clearTimeout(qt); qt = setTimeout(function () { q = $("cv-q").value; render(); }, 90); });
            $("cv-q").addEventListener("keydown", function (e) { if (e.key === "ArrowDown" && vis[0]) { focusThumb(vis[0], true); e.preventDefault(); } else if (e.key === "Escape" && $("cv-q").value) { $("cv-q").value = ""; q = ""; render(); } });
        }

        function wireSide() {
            $("cv-apply").onclick = function () { apply(); };
            $("cv-read").onclick = read;
            $("cv-save").onclick = function () { var it = item(selId); saveDialog($("cv-save"), cur, it ? it.name : (curName === "Custom curve" ? "My curve" : curName)); };
            $("cv-fav").onclick = function () { if (selId) toggleFav(selId); };
            $("cv-copy").onclick = function () { copyValues(cur); };
            $("cv-val").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.target.blur(); } });
            $("cv-val").addEventListener("change", function () {
                var p = C.parseText($("cv-val").value);
                if (!p.curves.length) { P.status("Curve values: " + (p.errors[0] ? p.errors[0].why : "needs four numbers"), "warn"); info(); return; }
                var v = p.curves[0].v, m = matchLib(v); if (m) setCurve(m.v, m.id, m.name); else setCurve(v, null, "Custom curve");
            });
            $("cv-imp").onclick = importFile;
            $("cv-paste").onclick = function () { pasteBox($("cv-paste")); };
            $("cv-exp").onclick = function () { exportPack(null, "ae-workbench-curves"); };
            document.addEventListener("mousedown", function (e) { if (popEl && !popEl.contains(e.target)) closePop(); }, true);
            $("views").addEventListener("scroll", closePop);
            window.addEventListener("resize", closePop);
            if (mq && mq.addListener) mq.addListener(function () { reduce = mq.matches; if (reduce) { hoverThumb(null); anim.until = 0; parkDemo(); } });
        }

        P.initCurves = function () {
            if (!$("cv-root")) return;
            lib = C.initLib(P.settings);
            C.prune(lib, function (id) { return !!item(id); });
            build(); wireEditor(); wireSide(); wireGrid();
            var start = item("ae-easy-ease");
            if (start) setCurve(start.v, start.id, start.name, true); else setCurve(cur, null, "Custom curve", true);
            render(); parkDemo(); persist();
            var prev = P.onSection;
            P.onSection = function (id) { if (prev) prev(id); if (id === "motion") { drawEd(); drawTicks(); kickDemo(); } else { closePop(); hoverThumb(null); anim.until = 0; } };
        };
    }
})(this);

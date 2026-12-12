// Composition dependency graph, expression reference discovery and targeted expression retargeting.
(function () {
    AEW.walkProps = function (group, fn) {
        var i, p;
        for (i = 1; i <= group.numProperties; i++) {
            p = group.property(i);
            if (p.propertyType === PropertyType.PROPERTY) fn(p); else AEW.walkProps(p, fn);
        }
    };
    AEW.eachExpr = function (comp, fn) {
        var i;
        for (i = 1; i <= comp.numLayers; i++) {
            (function (layer) {
                AEW.walkProps(layer, function (p) {
                    var ex = "";
                    try { if (p.canSetExpression) ex = p.expression; } catch (e) { ex = ""; }
                    if (ex) fn(p, ex, layer);
                });
            })(comp.layer(i));
        }
    };
    // Literal comp("Name") references, plus a flag when comp( is called with something that is not a plain string.
    AEW.exprRefs = function (ex) {
        var names = [], re = /comp\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*\)/g, m, total = 0, all = /(^|[^A-Za-z0-9_$.])comp\s*\(/g;
        while ((m = re.exec(ex)) !== null) names.push(m[2].replace(/\\(.)/g, "$1")); // comp("Q\"x") names the comp Q"x
        while (all.exec(ex) !== null) total++;
        return { names: names, dynamic: total > names.length };
    };
    AEW.compsByName = function (scope) { // scope: optional {id:true} restricting the search
        var map = {}, i, it;
        for (i = 1; i <= app.project.numItems; i++) {
            it = app.project.item(i);
            if (it instanceof CompItem && (!scope || scope[it.id])) { if (!map[it.name]) map[it.name] = []; map[it.name].push(it); }
        }
        return map;
    };
    // roots: [CompItem]. Returns everything the roots need, found by item identity (ids), never by name alone.
    AEW.graph = function (roots, opts) {
        opts = opts || {};
        var g = { comps: [], compIds: {}, footage: [], footageIds: {}, exprOnly: {}, unresolved: [], effects: {}, fonts: {}, edges: 0 };
        var byName = AEW.compsByName(opts.scope), queue = [], i;
        function push(c, viaExpr) {
            if (g.compIds[c.id]) { if (!viaExpr) delete g.exprOnly[c.id]; return; }
            g.compIds[c.id] = true; g.comps.push(c); if (viaExpr) g.exprOnly[c.id] = true; queue.push(c);
        }
        for (i = 0; i < roots.length; i++) push(roots[i], false);
        while (queue.length) {
            var c = queue.shift(), li, l, s, fi;
            for (li = 1; li <= c.numLayers; li++) {
                l = c.layer(li); s = null;
                try { s = l.source; } catch (e) { s = null; }
                if (s instanceof CompItem) { g.edges++; push(s, false); }
                else if (s instanceof FootageItem && !g.footageIds[s.id]) { g.footageIds[s.id] = true; g.footage.push(s); }
                if (l instanceof TextLayer) { try { g.fonts[l.property("ADBE Text Properties").property("ADBE Text Document").value.font] = true; } catch (e2) {} }
                var par = l.property("ADBE Effect Parade");
                if (par) for (fi = 1; fi <= par.numProperties; fi++) g.effects[par.property(fi).matchName] = par.property(fi).name;
            }
            if (opts.expr !== false) AEW.eachExpr(c, function (p, ex, layer) {
                var r = AEW.exprRefs(ex), k;
                if (r.dynamic) g.unresolved.push({ comp: c.name, layer: layer.name, property: p.name, why: "comp() target is built at run time; cannot be traced" });
                for (k = 0; k < r.names.length; k++) {
                    var hits = byName[r.names[k]];
                    if (!hits) g.unresolved.push({ comp: c.name, layer: layer.name, property: p.name, why: "expression names a comp that does not exist: " + r.names[k] });
                    else {
                        if (hits.length > 1) g.unresolved.push({ comp: c.name, layer: layer.name, property: p.name, why: hits.length + " comps are named '" + r.names[k] + "'; AE picks one by name" });
                        if (opts.followExpr !== false) push(hits[0], true);
                    }
                }
            });
        }
        return g;
    };
    // Rewrite only literal comp("Old") references inside the given comps. nameMap: {old:new}. Returns count.
    AEW.retargetExpr = function (comps, nameMap) {
        var n = 0, i;
        for (i = 0; i < comps.length; i++) AEW.eachExpr(comps[i], function (p, ex, layer) {
            var out = ex.replace(/comp\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*\)/g, function (all, q, name) {
                var plain = name.replace(/\\(.)/g, "$1");
                return nameMap.hasOwnProperty(plain) ? "comp(" + q + nameMap[plain].replace(/\\/g, "\\\\").split(q).join("\\" + q) + q + ")" : all;
            });
            if (out !== ex) { var lk = layer.locked; if (lk) layer.locked = false; p.expression = out; if (lk) layer.locked = true; n++; }
        });
        return n;
    };
    AEW.rootComps = function (a) {
        var roots = [], i, it;
        if (a && a.compIds && a.compIds.length) {
            for (i = 0; i < a.compIds.length; i++) { it = app.project.itemByID(a.compIds[i]); if (it instanceof CompItem) roots.push(it); }
        } else {
            var s = app.project.selection;
            for (i = 0; i < s.length; i++) if (s[i] instanceof CompItem) roots.push(s[i]);
            if (!roots.length && AEW.comp()) roots.push(AEW.comp());
        }
        if (!roots.length) AEW.fail("No composition chosen", "Select comps in the Project panel or open one");
        return roots;
    };
})();

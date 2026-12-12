// Duplicate Independently: clone the whole comp graph and reconnect clones to clones, by item identity.
// Policy: footage, solids and proxies stay shared (reported); nested comps are cloned exactly once each.
(function () {
    function analyse(a) {
        var roots = AEW.rootComps(a), g = AEW.graph(roots, { followExpr: a.includeExpressionComps !== false });
        return { roots: roots, g: g };
    }
    AEW.def("dup.plan", { label: "Preview independent duplicate", run: function (a) {
        var x = analyse(a), names = [], ex = [], i;
        for (i = 0; i < x.g.comps.length; i++) { names.push(x.g.comps[i].name); if (x.g.exprOnly[x.g.comps[i].id]) ex.push(x.g.comps[i].name); }
        return { roots: x.roots.length, comps: names, expressionOnly: ex, sharedFootage: x.g.footage.length, unresolved: x.g.unresolved,
                 note: "Essential/Master Properties are not readable by scripts in AE 17.5; overrides on nested comps are carried by the duplicated layers as-is." };
    } });

    AEW.def("dup.independent", { label: "Duplicate Independently", mutates: true, run: function (a) {
        var x = analyse(a), g = x.g, map = {}, nameMap = {}, nameSeen = {}, ambiguous = {}, clones = [], i, li, l;
        var suffix = a.suffix || " copy";
        AEW.touch();
        var folder = app.project.items.addFolder(AEW.uniqueItemName(x.roots[0].name + suffix + " family"));
        for (i = 0; i < g.comps.length; i++) {
            var src = g.comps[i], nc = src.duplicate();
            nc.name = AEW.uniqueItemName(src.name + suffix);
            nc.parentFolder = folder;
            map[src.id] = nc; clones.push(nc);
            if (nameSeen[src.name]) ambiguous[src.name] = true; else { nameSeen[src.name] = true; nameMap[src.name] = nc.name; }
        }
        // two source comps sharing a name: a by-name expression cannot say which one it means, so leave it and report it
        for (var an in ambiguous) if (ambiguous.hasOwnProperty(an)) { delete nameMap[an]; g.unresolved.push({ comp: an, layer: "", property: "", why: "two comps in this family are both named '" + an + "'; expressions that name it were left pointing at the original" }); }
        var relinked = 0;
        for (i = 0; i < clones.length; i++) for (li = 1; li <= clones[i].numLayers; li++) {
            l = clones[i].layer(li);
            var s = null; try { s = l.source; } catch (e) { s = null; }
            if (s instanceof CompItem && map[s.id]) {
                var lk = l.locked; if (lk) l.locked = false;
                l.replaceSource(map[s.id], false); relinked++;
                if (lk) l.locked = true;
            }
        }
        var exprFixed = AEW.retargetExpr(clones, nameMap);
        var out = [], rootsOut = [];
        for (i = 0; i < g.comps.length; i++) out.push({ from: g.comps[i].name, fromId: g.comps[i].id, to: map[g.comps[i].id].name, toId: map[g.comps[i].id].id, expressionOnly: !!g.exprOnly[g.comps[i].id] });
        for (i = 0; i < x.roots.length; i++) rootsOut.push(map[x.roots[i].id].id);
        return { folder: folder.name, clones: out, rootIds: rootsOut, layersRelinked: relinked, expressionsRetargeted: exprFixed,
                 sharedFootage: g.footage.length, unresolved: g.unresolved, independent: g.unresolved.length === 0 };
    } });
})();

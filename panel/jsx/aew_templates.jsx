// "My outros": the editor's own outro comps, saved to a library and reused in any project (panel/js/templates-ui.js).
// Saving and pasting use the shelf commands (aew_shelf.jsx); previews use previews.renderComp (aew_previews.jsx).
// This file adds the two steps around them: which comp to save, and placing a pasted outro in the open comp.
(function () {
    function layerSource(l) { try { return l.source; } catch (e) { return null; } }
    function item(id) { try { return id ? app.project.itemByID(id) : null; } catch (e) { return null; } } // a removed id throws "internal verification failure"

    // The one comp to save: the comp selected in the Project panel, else the open comp. Refuses several.
    AEW.def("outro.resolve", { label: "Pick outro comp", run: function (a) {
        var roots = AEW.rootComps(a || {});
        if (roots.length > 1) AEW.fail("Several comps are selected", "Select just the outro comp in the Project panel");
        var c = roots[0];
        if (!app.project.file) AEW.fail("This project has never been saved", "Save the project once, then save the outro");
        return { id: c.id, name: c.name, duration: c.duration, width: c.width, height: c.height, fps: c.frameRate, numLayers: c.numLayers };
    } });

    // {rootId, targetCompId?, at:"end"|"playhead", extend:false, replaceSourceIds:[ids], replaceNames:[names]?}
    // Places the pasted outro comp as the top layer of the open comp: after the last visible layer (enabled, with video,
    // not a guide), or at the playhead. The comp is made longer only when extend is true; otherwise the result says how
    // much of the outro runs past the end. replaceSourceIds: layers whose source is a previously pasted outro are removed
    // and the new outro takes the old one's start time. One undo step.
    AEW.def("outro.place", { label: "Add outro", mutates: true, run: function (a) {
        var comp = a.targetCompId ? item(a.targetCompId) : AEW.needComp(), src = item(a.rootId), i, l, s;
        if (!(comp instanceof CompItem)) AEW.fail("No active composition", "Open the comp to add the outro to");
        if (!(src instanceof CompItem)) AEW.fail("The pasted outro comp is no longer in the project", "Add it again");
        if (src.id === comp.id) AEW.fail("The outro comp itself is open", "Open the comp that should end with the outro");
        var rep = {}, old = [], ids = a.replaceSourceIds || [];
        // replaceNames (parallel to the ids) guards against a receipt from another project whose ids mean other items
        for (i = 0; i < ids.length; i++) rep[ids[i]] = a.replaceNames ? String(a.replaceNames[i]) : true;
        for (i = 1; i <= comp.numLayers; i++) { l = comp.layer(i); s = layerSource(l); if (s && rep[s.id] && (rep[s.id] === true || rep[s.id] === s.name)) old.push(l); }
        if (ids.length && !old.length && a.requireReplace) AEW.fail("The previous outro is not in this comp any more", "Untick Replace");
        var start, end = 0, oldIdx = {};
        for (i = 0; i < old.length; i++) oldIdx[old[i].index] = true;
        if (old.length) { start = old[0].startTime; for (i = 1; i < old.length; i++) start = Math.min(start, old[i].startTime); }
        else if (a.at === "playhead") start = comp.time;
        else {
            for (i = 1; i <= comp.numLayers; i++) { l = comp.layer(i); if (!oldIdx[i] && l.enabled && l.hasVideo && !l.guideLayer) end = Math.max(end, l.inPoint, l.outPoint); }
            start = Math.min(end, comp.duration);
        }
        AEW.touch();
        for (i = old.length - 1; i >= 0; i--) { if (old[i].locked) old[i].locked = false; old[i].remove(); }
        var L = comp.layers.add(src); L.startTime = start; L.moveToBeginning();
        var over = start + src.duration - comp.duration, ext = null;
        if (over > 1e-6 && a.extend) { comp.duration = start + src.duration; ext = comp.duration; }
        AEW.selectOnly(comp, L);
        return { layer: L.name, index: L.index, startTime: start, inPoint: L.inPoint, duration: src.duration, compDuration: comp.duration, extendedTo: ext,
                 cutOffSeconds: (over > 1e-6 && !a.extend) ? Math.round(over * 1000) / 1000 : 0, replaced: old.length, targetCompId: comp.id };
    } });
})();

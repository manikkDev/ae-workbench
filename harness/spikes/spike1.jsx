// Spike 1: read precise time, create + undo a layer, check JSON, in a disposable project only.
(function () {
    var out = new File("D:/Web-Projects/Ae Essentials plugin/harness/out/spike1.json");
    function q(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ') + '"'; }
    var r = [];
    try {
        r.push('"version":' + q(app.version), '"buildName":' + q(app.buildName), '"hasJSON":' + (typeof JSON !== 'undefined'));
        var pf = app.project.file;
        r.push('"projectFile":' + (pf ? q(pf.fsName) : 'null'), '"numItemsBefore":' + app.project.numItems);
        if (pf !== null && pf.fsName.indexOf("Ae Essentials plugin") < 0) throw new Error("not a disposable project");
        if (pf === null && app.project.numItems > 0) throw new Error("untitled project has items; refusing");
        var comp = app.project.items.addComp("AEW_spike", 1920, 1080, 1, 10, 24000 / 1001);
        comp.openInViewer();
        comp.time = 37 * comp.frameDuration;
        r.push('"compId":' + comp.id, '"frameDuration":' + comp.frameDuration, '"time":' + comp.time,
               '"frame":' + Math.round(comp.time / comp.frameDuration));
        app.beginUndoGroup("AEW Null");
        var n = comp.layers.addNull(); n.name = "AEW Null";
        app.endUndoGroup();
        var withNull = comp.numLayers;
        app.executeCommand(16); // Edit > Undo
        r.push('"layersAfterAdd":' + withNull, '"layersAfterUndo":' + comp.numLayers);
        r.push('"activeItemIsComp":' + (app.project.activeItem instanceof CompItem));
        r.push('"ok":true');
    } catch (e) { r.push('"ok":false', '"error":' + q(e.toString()) + ',"line":' + (e.line || 0)); }
    out.encoding = "UTF-8"; out.open("w"); out.write("{" + r.join(",") + "}"); out.close();
})();

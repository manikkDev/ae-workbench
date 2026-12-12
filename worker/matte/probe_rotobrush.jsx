// Read-only probe for AE 17.5: what of Roto Brush / Refine is reachable from ExtendScript.
// Usage: select ONE layer that already has a Roto Brush & Refine Edge effect drawn by hand, then
// File > Scripts > Run Script File. Writes probe_rotobrush.txt to the Desktop. Changes nothing in the project.
(function () {
    var out = [];
    function log(s) { out.push(s); }
    log("AE " + app.version + "  build " + app.buildName);
    var comp = app.project.activeItem;
    if (!(comp instanceof CompItem) || comp.selectedLayers.length !== 1) { alert("Select one layer in a comp."); return; }
    var layer = comp.selectedLayers[0];
    var fx = layer.property("ADBE Effect Parade");
    var names = ["ADBE Samurai", "ADBE RefineMatte2", "ADBE RefineRBMatte", "ADBE Set Matte3", "ADBE Matte Choker", "ADBE Simple Choker"];
    for (var i = 0; i < names.length; i++) log("canAddProperty(" + names[i] + ") = " + fx.canAddProperty(names[i]));
    log("has setTrackMatte (AE 23+): " + (typeof layer.setTrackMatte));
    var cmds = ["Freeze", "Propagate", "Roto Brush", "Refine Edge"];
    for (var c = 0; c < cmds.length; c++) log("findMenuCommandId('" + cmds[c] + "') = " + app.findMenuCommandId(cmds[c]));

    function walk(p, depth) {
        var pad = new Array(depth + 1).join("  ");
        var line = pad + p.name + " [" + p.matchName + "]";
        if (p.propertyType === PropertyType.PROPERTY) {
            line += " type=" + p.propertyValueType + " keys=" + p.numKeys;
            try { line += " canSetValue=" + (p.propertyValueType !== PropertyValueType.NO_VALUE && !p.elided); } catch (e) {}
            try { if (p.propertyValueType !== PropertyValueType.NO_VALUE && p.propertyValueType !== PropertyValueType.CUSTOM_VALUE) line += " value=" + p.value; } catch (e2) { line += " value=<" + e2 + ">"; }
        } else {
            line += " children=" + p.numProperties;
            try { line += " canAddProperty(probe)=" + p.canAddProperty("ADBE Paint Atom"); } catch (e3) {}
        }
        log(line);
        if (p.propertyType !== PropertyType.PROPERTY) for (var k = 1; k <= p.numProperties; k++) walk(p.property(k), depth + 1);
    }
    for (var j = 1; j <= fx.numProperties; j++) {
        var e = fx.property(j);
        if (e.matchName === "ADBE Samurai" || e.matchName === "ADBE RefineMatte2" || e.matchName === "ADBE RefineRBMatte") walk(e, 0);
    }
    var f = new File(Folder.desktop.fsName + "/probe_rotobrush.txt");
    f.encoding = "UTF-8"; f.open("w"); f.write(out.join("\n")); f.close();
    alert("Wrote " + f.fsName);
})();

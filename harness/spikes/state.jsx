var c = app.project.activeItem, names = [], i;
if (c && c instanceof CompItem) for (i = 1; i <= c.numLayers; i++) names.push(c.layer(i).name + (c.layer(i).selected ? "*" : ""));
var f = new File(AEW_ROOT + "/harness/out/state.json"); f.open("w"); f.write('{"comp":"' + (c ? c.name : "") + '","layers":"' + names.join(" | ") + '","items":' + app.project.numItems + '}'); f.close();

var id = app.findMenuCommandId("AE Workbench");
var f = new File(AEW_ROOT + "/harness/out/open_panel.json"); f.open("w"); f.write('{"menuId":' + id + '}'); f.close();
if (id) app.executeCommand(id);

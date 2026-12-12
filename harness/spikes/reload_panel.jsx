// Closes and reopens the panel (menu command toggles visibility) so edited panel files are reloaded.
var id = app.findMenuCommandId("AE Workbench");
app.executeCommand(id); $.sleep(1200); app.executeCommand(id);
var f = new File(AEW_ROOT + "/harness/out/reload_panel.json"); f.open("w"); f.write('{"menuId":' + id + '}'); f.close();

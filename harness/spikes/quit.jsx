var f = new File(AEW_ROOT + "/harness/out/quit.json"); f.open("w"); f.write('{"ok":true}'); f.close();
app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.quit();

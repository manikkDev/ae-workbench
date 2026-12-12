$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("close_project", function () { app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject(); T.ok("closed", true); });

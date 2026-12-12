$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("probe_paste", function () { app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject(); T.comp("T_x", 100, 100, 1, 30); T.ok("info: paste", true, T.run("shelf.paste", { pkg: AEW_ROOT + "/fixtures/generated/shelf_moved/pkg_comps" })); });

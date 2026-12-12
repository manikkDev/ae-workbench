$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("donor_frame", function () {
    var G = AEW_ROOT + "/fixtures/generated", i, found = 0;
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
    app.open(new File(G + "/ae/donor.aep"));
    for (i = 1; i <= app.project.numItems; i++) if (app.project.item(i).name === "T_Title") { var f = new File(G + "/renders/shelf_donor.png"); if (f.exists) f.remove(); app.project.item(i).saveFrameToPng(1, f); found++; }
    T.eq("donor comp found", found, 1);
});

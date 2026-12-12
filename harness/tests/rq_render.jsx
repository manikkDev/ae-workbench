$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Renders whatever is queued in the open disposable project (aerender cannot attach while the AE window is open).
T.main("rq_render", function () { var t0 = new Date().getTime(); app.project.renderQueue.render(); T.ok("rendered", true, { seconds: (new Date().getTime() - t0) / 1000, items: app.project.renderQueue.numItems }); });

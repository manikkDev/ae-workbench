// Reviewer REPRODUCTION, DO NOT RUN UNATTENDED: on the unfixed host this opens AE's modal
// "After Effects warning: Undo group mismatch, will attempt to fix." and blocks every script until OK is clicked.
// recipe.run accepts any registered command as a step, including edit.undo (Ctrl+Z inside the recipe's own undo group).
// Expected after the fix: refused up front with code "precondition", nothing changed, no dialog.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("r_modal_recipe_undo", function () {
    var c = T.comp("R_recipe_undo", 1920, 1080, 10, 30), r, before;
    c.layers.addSolid([1, 0, 0], "A", 400, 400, 1, 10);
    R.user("make Mine", function () { c.layers.addSolid([0, 0, 1], "Mine", 100, 100, 1, 10); });
    T.desel(c); c.layer("A").selected = true; before = R.snap();
    r = T.run("recipe.run", { steps: [{ cmd: "layer.setProps", args: { props: { opacity: 40 } } }, { cmd: "edit.undo", args: {} }] });
    T.ok("info recipe containing edit.undo", true, r);
    T.eq("recipe refuses non-recipe commands such as edit.undo", r.ok === false && r.code === "precondition", true);
    R.same("recipe with edit.undo: project identical", before);
});

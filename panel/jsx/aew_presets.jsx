// Preset application: native .ffx, effect steps, and multi-step recipes (one undo group, all-or-nothing).
(function () {
    // Only layer-level, single-undo-group commands may be recipe steps (review finding: any registered command, including
    // undo and project-level ones, used to be accepted, which also widened what the MCP preset command could reach).
    var RECIPE_STEPS = { "effect.add": 1, "layer.setProps": 1, "preset.applyFfx": 1, "layer.null": 1, "layer.adjustment": 1, "layer.precompose": 1,
                         "anchor.move": 1, "align.to": 1, "ease.apply": 1, "retime.set": 1, "layers.staggerToMarkers": 1, "layers.rename": 1 };
    var fxIndex = null;
    function hasEffect(matchName) {
        if (!fxIndex) { fxIndex = {}; var e = app.effects, i; for (i = 0; i < e.length; i++) fxIndex[e[i].matchName] = e[i].displayName; }
        return fxIndex[matchName] !== undefined;
    }
    function targets(comp) {
        var sl = AEW.sel(comp), i;
        if (!sl.length) AEW.fail("Nothing selected", "Select at least one layer");
        for (i = 0; i < sl.length; i++) if (sl[i].locked) AEW.fail("Layer '" + sl[i].name + "' is locked", "Unlock it first");
        return sl;
    }

    AEW.def("effects.available", { run: function (a) {
        var out = {}, m = a.matchNames || [], i;
        for (i = 0; i < m.length; i++) out[m[i]] = hasEffect(m[i]);
        return out;
    } });

    AEW.def("preset.applyFfx", { label: "Apply preset", mutates: true,
        check: function (a) { if (!a.path || !(new File(a.path)).exists) AEW.fail("Preset file is missing: " + a.path, "Re-import the .ffx into the library"); },
        run: function (a) {
            this.check(a);
            var comp = AEW.needComp(), sl = targets(comp), i, f = new File(a.path), names = [];
            for (i = 0; i < sl.length; i++) { // applyPreset acts on the selection, so apply one layer at a time
                AEW.selectOnly(comp, sl[i]); AEW.touch(); sl[i].applyPreset(f); names.push(sl[i].name);
            }
            for (i = 0; i < sl.length; i++) sl[i].selected = true;
            return { applied: names, preset: f.displayName, at: comp.time };
        } });

    AEW.def("effect.add", { label: "Add effect", mutates: true,
        check: function (a) { if (!hasEffect(a.matchName)) AEW.fail("Effect not installed: " + (a.displayName || a.matchName), "Install it or pick another preset"); },
        run: function (a) {
            this.check(a);
            var comp = AEW.needComp(), sl = targets(comp), i, k, changed = [];
            for (i = 0; i < sl.length; i++) {
                var parade = sl[i].property("ADBE Effect Parade");
                if (!parade || !parade.canAddProperty(a.matchName)) AEW.fail("Cannot add this effect to '" + sl[i].name + "'");
                AEW.touch();
                var fx = parade.addProperty(a.matchName);
                if (a.name) fx.name = a.name;
                for (k in (a.props || {})) if (a.props.hasOwnProperty(k)) {
                    var p = fx.property(k);
                    if (!p) throw new Error("Effect has no parameter '" + k + "'");
                    p.setValue(a.props[k]);
                }
                changed.push(sl[i].name);
            }
            return { added: a.matchName, layers: changed, props: a.props || {} };
        } });

    AEW.def("layer.setProps", { label: "Set layer properties", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = targets(comp), i, k, map = { opacity: "ADBE Opacity", scale: "ADBE Scale", rotation: "ADBE Rotate Z", position: "ADBE Position" };
        for (i = 0; i < sl.length; i++) for (k in (a.props || {})) if (a.props.hasOwnProperty(k)) {
            if (k === "blendingMode") { if (BlendingMode[a.props[k]] === undefined) AEW.fail("Unknown blending mode '" + a.props[k] + "'"); AEW.touch(); sl[i].blendingMode = BlendingMode[a.props[k]]; continue; }
            if (k === "motionBlur") { AEW.touch(); sl[i].motionBlur = !!a.props[k]; continue; }
            var p = sl[i].property("ADBE Transform Group").property(map[k] || k);
            if (!p) throw new Error("Unknown property '" + k + "'");
            AEW.touch(); if (p.numKeys > 0) p.setValueAtTime(comp.time, a.props[k]); else p.setValue(a.props[k]);
        }
        return { layers: sl.length, props: a.props || {} };
    } });

    // steps: [{cmd, args}]. Every step is validated before the first mutation; a failure later rolls the whole recipe back.
    AEW.def("recipe.run", { label: "Recipe", mutates: true, run: function (a) {
        var steps = a.steps || [], i, spec, receipts = [];
        if (!steps.length) AEW.fail("Recipe has no steps");
        for (i = 0; i < steps.length; i++) {
            spec = AEW.commands[steps[i].cmd];
            if (!spec || !RECIPE_STEPS[steps[i].cmd]) AEW.fail("Recipe step " + (i + 1) + ": '" + steps[i].cmd + "' is not allowed in a recipe");
            if (spec.check) spec.check(steps[i].args || {});
        }
        for (i = 0; i < steps.length; i++) {
            spec = AEW.commands[steps[i].cmd];
            try { receipts.push({ cmd: steps[i].cmd, result: spec.run(steps[i].args || {}) }); }
            catch (e) { var er = new Error("Step " + (i + 1) + " (" + steps[i].cmd + ") failed: " + (e.message || e)); er.aewCode = AEW._mutated ? "error" : (e.aewCode || "error"); throw er; }
        }
        return { steps: receipts };
    } });

    // Silent .ffx authoring is not available to scripts in 17.5: open the native dialog instead (guided path).
    AEW.def("preset.saveNativeDialog", { label: "Save Animation Preset…", run: function () {
        var comp = AEW.needComp();
        if (!comp.selectedProperties.length) AEW.fail("No properties selected", "Select the effects or properties to save, then try again");
        var id = app.findMenuCommandId("Save Animation Preset...");
        if (!id) AEW.fail("Menu command not found in this AE version");
        app.executeCommand(id);
        return { opened: true };
    } });
})();

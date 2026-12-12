// One registry of typed editor commands, shared by panel buttons, the palette, recipes and the MCP server.
// where: "host" runs in After Effects (AEW.dispatch), "panel" runs in the panel's Node side.
// requires: comp = needs an active comp; sel = "none" | "any" (>=1 layer) | "one"; undo: "single" (one Ctrl+Z),
// "receipt" (reversed by the named command), "none" (read-only or external).
(function (root, factory) {
    if (typeof module === "object" && module && module.exports) module.exports = factory(); else root.AEWRegistry = factory();
})(this, function () {
    var S = "string", N = "number", B = "boolean";
    var commands = [
        { id: "selection.inspect", label: "Inspect selection", group: "Context", where: "host", requires: {}, undo: "none", mcp: true,
          args: {}, result: "comp, playhead, selected layers, revision token", affects: "nothing" },

        { id: "layer.null", label: "Null", aliases: ["null object", "controller"], group: "Create", where: "host", mutates: true, requires: { comp: true }, undo: "single", pin: true,
          args: { parent: { type: B, def: false, desc: "Parent the selected layers to the new null" }, threeD: { type: B, desc: "Force 3D on/off (default: follows selection)" }, name: { type: S } },
          affects: "adds one null above the topmost selected layer, spanning the selection" },
        { id: "layer.adjustment", label: "Adjustment", aliases: ["adjustment layer", "adj"], group: "Create", where: "host", mutates: true, requires: { comp: true }, undo: "single", pin: true,
          args: { name: { type: S } }, affects: "adds one comp-sized adjustment layer above the topmost selected layer" },
        { id: "layer.precompose", label: "Precompose", aliases: ["precomp", "pre-compose", "nest"], group: "Create", where: "host", mutates: true, requires: { comp: true, sel: "any" }, undo: "single", pin: true,
          args: { name: { type: S }, trim: { type: B, def: false, desc: "Make the precomp only as long as its contents" }, leaveAttributes: { type: B, def: false, desc: "Leave attributes in this comp (one footage/solid/precomp layer only)" }, includeMattes: { type: B, def: true } },
          affects: "moves the selected layers into a new comp" },
        { id: "layers.staggerToMarkers", label: "Stagger to beat markers", aliases: ["offset layers", "sequence on beats"], group: "Timing", where: "host", mutates: true, requires: { comp: true, sel: "any" }, undo: "single",
          args: { every: { type: N, def: 1, desc: "Use every Nth marker" }, anyMarker: { type: B, def: false, desc: "Use all comp markers, not only beat markers" }, bottomFirst: { type: B, def: true } },
          affects: "moves the selected layers in time" },

        { id: "markers.plan", label: "Preview markers", group: "Timing", where: "host", requires: { comp: true }, undo: "none", mcp: true,
          args: { target: { type: S, "enum": ["comp", "layer"], def: "comp" }, layerIndex: { type: N }, times: { type: "number[]", desc: "Comp-time seconds" }, tag: { type: S, def: "beat" }, policy: { type: S, "enum": ["skip", "merge"], def: "skip" }, rangeStart: { type: N }, rangeEnd: { type: N } },
          affects: "nothing" },
        { id: "markers.apply", label: "Commit markers", group: "Timing", where: "host", mutates: true, requires: { comp: true }, undo: "single", mcp: true,
          args: { target: { type: S, "enum": ["comp", "layer"], def: "comp" }, layerIndex: { type: N }, times: { type: "number[]" }, tag: { type: S, def: "beat" }, policy: { type: S, "enum": ["skip", "merge"], def: "skip" }, comment: { type: S }, rangeStart: { type: N }, rangeEnd: { type: N }, expectRevision: { type: S } },
          affects: "markers carrying the same tag in the range; other markers are kept" },
        { id: "markers.clear", label: "Clear beat markers", group: "Timing", where: "host", mutates: true, requires: { comp: true }, undo: "single",
          args: { target: { type: S, "enum": ["comp", "layer"], def: "comp" }, tag: { type: S, def: "beat" } }, affects: "markers carrying the tag" },
        { id: "markers.list", label: "List markers", group: "Timing", where: "host", requires: { comp: true }, undo: "none", mcp: true, args: { target: { type: S, "enum": ["comp", "layer"], def: "comp" } } },

        { id: "preset.apply", label: "Apply preset", group: "Presets", where: "panel", mutates: true, requires: { comp: true, sel: "any" }, undo: "single", mcp: true,
          args: { name: { type: S, desc: "Name or id of a preset in the local library" }, expectRevision: { type: S } }, affects: "selected layers" },
        { id: "preset.list", label: "List presets", group: "Presets", where: "panel", requires: {}, undo: "none", mcp: true, args: {} },

        { id: "shelf.capture", label: "Copy to Shelf", aliases: ["save to shelf", "copy comp"], group: "Shelf", where: "panel", requires: {}, undo: "receipt:shelf.delete",
          args: { mode: { type: S, "enum": ["comps", "layers", "timeline"], def: "comps" }, portable: { type: B, def: false }, saveFirst: { type: B, def: true }, name: { type: S } }, affects: "writes a package in the shelf folder; the project is only saved if saveFirst" },
        { id: "shelf.paste", label: "Paste from Shelf", group: "Shelf", where: "panel", mutates: true, requires: {}, undo: "receipt:shelf.removePaste",
          args: { item: { type: S }, at: { type: S, "enum": ["playhead", "original"] }, asNewComp: { type: B, def: false } }, affects: "imports items; layers mode also adds layers to the active comp" },
        { id: "dup.plan", label: "Preview independent duplicate", group: "Shelf", where: "host", requires: {}, undo: "none", args: {} },
        { id: "dup.independent", label: "Duplicate Independently", aliases: ["true duplicate", "deep duplicate", "clone comp"], group: "Shelf", where: "host", mutates: true, requires: {}, undo: "single",
          args: { suffix: { type: S, def: " copy" }, includeExpressionComps: { type: B, def: true } }, affects: "adds cloned comps in a new folder; originals untouched" },

        { id: "beats.detect", label: "Detect beats", aliases: ["beat markers", "bpm", "music"], group: "Timing", where: "panel", requires: { comp: true, sel: "one" }, undo: "none", mcp: true,
          args: { range: { type: S, "enum": ["layer", "workarea"], def: "workarea" }, kind: { type: S, "enum": ["beats", "downbeats", "onsets"], def: "beats" } }, result: "comp-time beat list with confidence; nothing is committed", affects: "nothing" },
        { id: "keys.analyze", label: "Find redundant keyframes", aliases: ["clean keyframes", "reduce keys"], group: "Motion", where: "host", requires: { comp: true }, undo: "none", args: {} },
        { id: "keys.reduce", label: "Remove redundant keyframes", group: "Motion", where: "host", mutates: true, requires: { comp: true }, undo: "single", args: {} },
        { id: "cadence.analyze", label: "Check footage cadence", aliases: ["choppy", "duplicate frames", "stutter"], group: "Motion", where: "panel", requires: { comp: true, sel: "one" }, undo: "none", args: {} },
        { id: "retime.compare", label: "Compare retime methods", aliases: ["twixtor", "frame blending", "slow motion", "smooth"], group: "Motion", where: "host", mutates: true, requires: { comp: true, sel: "one" }, undo: "single", args: {} },
        { id: "matte.start", label: "Isolate subject (matte)", aliases: ["roto", "rotoscope", "cut out", "mask"], group: "Matte", where: "panel", requires: { comp: true, sel: "one" }, undo: "none", args: {} },
        { id: "suggest", label: "Suggest for this shot", aliases: ["ideas", "recommend"], group: "Ideas", where: "panel", requires: { comp: true }, undo: "none", args: { intent: { type: S } } },
        { id: "folders.open", label: "Open folder workspace", aliases: ["explorer", "folders"], group: "Folders", where: "panel", requires: {}, undo: "none", args: { set: { type: S } } }
    ];
    var byId = {}, i;
    for (i = 0; i < commands.length; i++) byId[commands[i].id] = commands[i];

    // Why can't this run right now? Returns "" when it can. ctx is a selection.inspect result (or null).
    function unavailable(cmd, ctx) {
        var r = cmd.requires || {}, n = ctx && ctx.layers ? ctx.layers.length : 0;
        if (r.comp && !(ctx && ctx.comp)) return "Open a comp in the timeline";
        if (r.sel === "any" && n < 1) return "Select at least one layer";
        if (r.sel === "one" && n !== 1) return "Select exactly one layer";
        return "";
    }
    // Validate args against the declared schema; unknown keys are rejected (MCP allowlist).
    function validate(cmd, args) {
        var k, spec, v, out = {};
        args = args || {};
        for (k in args) if (Object.prototype.hasOwnProperty.call(args, k)) {
            spec = cmd.args && cmd.args[k]; v = args[k];
            if (!spec) return { error: "Unknown argument '" + k + "' for " + cmd.id };
            if (v === undefined || v === null) continue;
            if (spec.type === "number[]") { if (!Array.isArray(v) || v.some(function (x) { return typeof x !== "number" || !isFinite(x); })) return { error: k + " must be an array of numbers" }; if (v.length > 20000) return { error: k + " is too long" }; }
            else if (typeof v !== spec.type) return { error: k + " must be a " + spec.type };
            if (spec["enum"] && spec["enum"].indexOf(v) < 0) return { error: k + " must be one of " + spec["enum"].join(", ") };
            if (spec.type === "string" && v.length > 2000) return { error: k + " is too long" };
            out[k] = v;
        }
        return { args: out };
    }
    function search(q, recents) {
        q = (q || "").toLowerCase().trim();
        var scored = [];
        commands.forEach(function (c) {
            if (c.id === "selection.inspect" || /\.plan$|\.list$/.test(c.id)) return;
            var hay = [c.label].concat(c.aliases || []).map(function (s) { return s.toLowerCase(); }), s = -1;
            if (!q) s = 1;
            hay.forEach(function (h, idx) { if (h.indexOf(q) === 0) s = Math.max(s, 100 - idx); else if (h.indexOf(q) > 0) s = Math.max(s, 50 - idx); });
            var ri = (recents || []).indexOf(c.id);
            if (s >= 0) scored.push({ c: c, s: s + (ri >= 0 ? 20 - ri : 0) });
        });
        scored.sort(function (a, b) { return b.s - a.s || a.c.label.localeCompare(b.c.label); });
        return scored.map(function (x) { return x.c; });
    }
    return { commands: commands, byId: byId, unavailable: unavailable, validate: validate, search: search };
});

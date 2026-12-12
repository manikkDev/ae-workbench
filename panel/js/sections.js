// Declarative layout of the panel: sections (rail), their hue, and every tool tile. The shell (main.js) renders this.
// A tile: {cmd, args (object or function returning one), label, icon, tip, confirm?}. Commands are host ids (docs/SPEC-V2.md).
var AEWSections = (function () {
    function val(id) { return document.getElementById(id).value; }
    function num(id, d) { var n = Number(val(id)); return isFinite(n) ? n : d; }
    function on(id) { return document.getElementById(id).checked; }
    function rgb(hex) { var h = String(hex).replace("#", ""); return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255]; }
    function shape(kind) {
        return function () {
            return { kind: kind, size: [num("shape-w", 400), num("shape-h", 400)], fill: on("shape-fill-on") ? rgb(val("shape-fill")) : null, stroke: on("shape-stroke-on") || kind === "line" ? rgb(val("shape-stroke")) : null,
                     strokeWidth: num("shape-sw", 6), roundness: num("shape-round", 0), points: num("shape-points", 5) };
        };
    }
    function seq(extra) { return function () { var a = { offsetFrames: num("seq-frames", 3), order: val("seq-order"), from: "playhead" }, k; for (k in extra) a[k] = extra[k]; return a; }; }

    var sections = [
        { id: "layers", name: "Layers", hue: "#6aa9ff", icon: "layers", sub: "Create, link and switch" },
        { id: "transform", name: "Transform", hue: "#53d6c5", icon: "transform", sub: "Anchor, align, fit" },
        { id: "motion", name: "Motion", hue: "#b48cff", icon: "motion", sub: "Animation presets, easing, expressions" },
        { id: "time", name: "Time", hue: "#ffb155", icon: "time", sub: "Sequence, trim, beats, retime" },
        { id: "fx", name: "FX", hue: "#ff6fae", icon: "fx", sub: "Looks with live preview" },
        { id: "text", name: "Text", hue: "#ffd75e", icon: "text", sub: "Text animation, fonts" },
        { id: "color", name: "Color", hue: "#8fe36b", icon: "color", sub: "Palettes and gradients" },
        { id: "shapes", name: "Shapes", hue: "#ff8a5b", icon: "shapes", sub: "Shape layers and operators" },
        { id: "comps", name: "Comps", hue: "#7cc4ff", icon: "comps", sub: "Navigate and set up" },
        { id: "project", name: "Project", hue: "#c2c7d2", icon: "project", sub: "Housekeeping and shelf" },
        { id: "matte", name: "Matte", hue: "#5ee0a0", icon: "matte", sub: "Isolate a subject" },
        { id: "ideas", name: "Ideas", hue: "#f2a3ff", icon: "ideas", sub: "Suggestions for this shot" },
        { id: "folders", name: "Folders", hue: "#9db4ff", icon: "folders", sub: "Explorer workspaces" },
        { id: "stats", name: "Stats", hue: "#9aa3b5", icon: "stats", sub: "Working time and system" }
    ];

    var tiles = {
        "layers.create": [
            { cmd: "layer.null", label: "Null", icon: "null", args: function () { return { parent: on("opt-null-parent") }; }, tip: "Null over the selection (or the whole comp)" },
            { cmd: "layer.adjustment", label: "Adjustment", icon: "adjustment", tip: "Adjustment layer over the selection" },
            { cmd: "layer.precompose", label: "Precompose", icon: "precomp", args: function () { return { trim: on("opt-pre-trim"), leaveAttributes: on("opt-pre-leave") }; }, tip: "Move the selected layers into a new comp" },
            { cmd: "layer.unprecompose", label: "Un-precomp", icon: "unprecomp", tip: "Bring a precomp's layers back into this comp" },
            { cmd: "layer.solid", label: "Solid", icon: "solid", args: function () { return { color: rgb(val("layer-color")) }; }, tip: "Comp-sized solid in the colour chosen in Options" },
            { cmd: "layer.background", label: "Background", icon: "background", args: function () { return { color: rgb(val("layer-color")) }; }, tip: "Solid at the bottom of the stack" },
            { cmd: "layer.text", label: "Text", icon: "text", args: function () { return { text: val("layer-text") || "Text" }; }, tip: "Centred text layer" },
            { cmd: "layer.camera", label: "Camera", icon: "camera", args: { preset: "50mm" }, tip: "50 mm camera" },
            { cmd: "layer.light", label: "Light", icon: "light", args: { type: "point" }, tip: "Point light" }
        ],
        "layers.parent": [
            { cmd: "layer.null", label: "Null + parent", icon: "parent", args: { parent: true }, tip: "New null with the selected layers parented to it" },
            { cmd: "layer.unparent", label: "Unparent", icon: "unparent", args: { keepTransform: true }, tip: "Remove the parent, keep the layer where it is" },
            { cmd: "time.split", label: "Split", icon: "split", tip: "Split the selected layers at the playhead" },
            { cmd: "layer.label", label: "Label", icon: "label", args: { label: 9 }, tip: "Colour label for the selection (Shift-click cycles)" }
        ],
        "layers.switch": [
            { cmd: "layer.switch", label: "Motion blur", icon: "blur", args: { prop: "motionBlur", value: "toggle" } },
            { cmd: "layer.switch", label: "3D", icon: "cube", args: { prop: "threeD", value: "toggle" } },
            { cmd: "layer.switch", label: "Solo", icon: "solo", args: { prop: "solo", value: "toggle" } },
            { cmd: "layer.switch", label: "Shy", icon: "shy", args: { prop: "shy", value: "toggle" } },
            { cmd: "layer.switch", label: "Lock", icon: "lock", args: { prop: "lock", value: "toggle" } },
            { cmd: "layer.switch", label: "Visible", icon: "eye", args: { prop: "visible", value: "toggle" } },
            { cmd: "layer.switch", label: "Collapse", icon: "fx", args: { prop: "collapse", value: "toggle" }, tip: "Collapse transformations / continuously rasterize" },
            { cmd: "layer.switch", label: "Guide", icon: "marker", args: { prop: "guide", value: "toggle" } }
        ],
        "layers.select": [
            { cmd: "layer.select", label: "All", icon: "select", args: { mode: "all" } },
            { cmd: "layer.select", label: "None", icon: "close", args: { mode: "none" } },
            { cmd: "layer.select", label: "Invert", icon: "reverse", args: { mode: "invert" } },
            { cmd: "layer.select", label: "Same label", icon: "label", args: { mode: "sameLabel" } },
            { cmd: "layer.select", label: "Same type", icon: "layers", args: { mode: "sameType" } },
            { cmd: "layer.select", label: "Children", icon: "tree", args: { mode: "children" } }
        ],
        "transform.fit": [
            { cmd: "fit.toComp", label: "Fit width", icon: "fit", args: { mode: "width" } },
            { cmd: "fit.toComp", label: "Fit height", icon: "fit", args: { mode: "height" } },
            { cmd: "fit.toComp", label: "Fill frame", icon: "fill", args: { mode: "fill" }, tip: "Scale to cover the whole frame" },
            { cmd: "fit.toComp", label: "Fit inside", icon: "center", args: { mode: "fit" } },
            { cmd: "flip", label: "Flip H", icon: "flipH", args: { axis: "h" } },
            { cmd: "flip", label: "Flip V", icon: "flipV", args: { axis: "v" } },
            { cmd: "transform.nudgeScale", label: "Scale +10%", icon: "scaleUp", args: { percent: 10 } },
            { cmd: "transform.nudgeScale", label: "Scale −10%", icon: "scaleDown", args: { percent: -10 } }
        ],
        "transform.more": [
            { cmd: "distribute", label: "Spread H", icon: "distributeH", args: { axis: "x", by: "centers" }, tip: "Space three or more layers evenly, left to right" },
            { cmd: "distribute", label: "Spread V", icon: "distributeV", args: { axis: "y", by: "centers" } },
            { cmd: "transform.center", label: "Centre", icon: "center", args: { axis: "both" } },
            { cmd: "transform.reset", label: "Reset all", icon: "reset", args: {}, tip: "Position, scale, rotation, opacity and anchor back to defaults" },
            { cmd: "transform.reset", label: "Reset scale", icon: "reset", args: { props: ["scale"] } },
            { cmd: "transform.reset", label: "Reset rotation", icon: "reset", args: { props: ["rotation"] } }
        ],
        "motion.keys": [
            { cmd: "keys.reverse", label: "Reverse keys", icon: "reverse", tip: "Reverse the selected keyframes in time" },
            { cmd: "time.stretchKeys", label: "Faster ×0.5", icon: "stretch", args: { percent: 50 }, tip: "Halve the time between the selected keys" },
            { cmd: "time.stretchKeys", label: "Slower ×2", icon: "stretch", args: { percent: 200 } },
            { cmd: "keys.stagger", label: "Stagger keys", icon: "stagger", args: function () { return { offsetFrames: 2 }; }, tip: "Offset the selected keys by 2 frames per layer" },
            { cmd: "ease.apply", label: "Smooth", icon: "curve", args: { preset: "smooth" }, tip: "Classic easy ease" },
            { cmd: "ease.apply", label: "Snappy", icon: "curve", args: { preset: "snappy" } }
        ],
        "time.seq": [
            { cmd: "time.sequence", label: "Sequence", icon: "sequence", args: seq({}), tip: "Stagger the selected layers by the offset, starting at the playhead" },
            { cmd: "time.trim", label: "Trim to work area", icon: "trim", args: { to: "workarea" } },
            { cmd: "time.trim", label: "In at playhead", icon: "playheadIn", args: { to: "playheadIn" }, tip: "Trim the in-point to the playhead" },
            { cmd: "time.trim", label: "Out at playhead", icon: "playheadOut", args: { to: "playheadOut" } },
            { cmd: "time.moveTo", label: "Start here", icon: "playheadIn", args: { edge: "in", at: "playhead" }, tip: "Slide the layers so they start at the playhead" },
            { cmd: "time.moveTo", label: "End here", icon: "playheadOut", args: { edge: "out", at: "playhead" } },
            { cmd: "time.split", label: "Split", icon: "split" },
            { cmd: "layers.staggerToMarkers", label: "On beats", icon: "beat", args: {}, tip: "Start each selected layer on the next beat marker" }
        ],
        "time.more": [
            { cmd: "time.loop", label: "Loop", icon: "loop", args: { mode: "cycle", on: "selectedProps" }, tip: "loopOut on the selected keyframed properties" },
            { cmd: "time.loop", label: "Ping-pong", icon: "loop", args: { mode: "pingpong", on: "selectedProps" } },
            { cmd: "time.loop", label: "Loop footage", icon: "loop", args: { mode: "cycle", on: "timeRemap" }, tip: "Loop a clip or precomp with time remap" },
            { cmd: "time.freeze", label: "Freeze", icon: "freeze", tip: "Hold the frame at the playhead" },
            { cmd: "time.reverse", label: "Reverse", icon: "reverse", tip: "Play the layer backwards in place" }
        ],
        "fx.tools": [
            { cmd: "fx.toggle", label: "Effects off/on", icon: "fxOff", args: {}, tip: "Turn every effect in this comp off for faster previews; again to restore exactly those" },
            { cmd: "fx.copyTo", label: "Copy to others", icon: "copy", args: {}, tip: "Copy the first selected layer's effects to the other selected layers" },
            { cmd: "fx.removeAll", label: "Remove all", icon: "trash", args: {}, tip: "Remove every effect from the selected layers" }
        ],
        "text.tools": [
            { cmd: "text.case", label: "UPPER", icon: "caseAa", args: { mode: "upper" } },
            { cmd: "text.case", label: "lower", icon: "caseAa", args: { mode: "lower" } },
            { cmd: "text.case", label: "Title", icon: "caseAa", args: { mode: "title" } },
            { cmd: "text.split", label: "Split lines", icon: "splitText", args: { by: "lines" } },
            { cmd: "text.split", label: "Split words", icon: "splitText", args: { by: "words" } },
            { cmd: "text.split", label: "Split letters", icon: "splitText", args: { by: "chars" } }
        ],
        "shapes.new": [
            { cmd: "layer.shape", label: "Rectangle", icon: "rect", args: shape("rect") },
            { cmd: "layer.shape", label: "Ellipse", icon: "ellipse", args: shape("ellipse") },
            { cmd: "layer.shape", label: "Polygon", icon: "polygon", args: shape("polygon") },
            { cmd: "layer.shape", label: "Star", icon: "star", args: shape("star") },
            { cmd: "layer.shape", label: "Line", icon: "line", args: shape("line") }
        ],
        "shapes.ops": [
            { cmd: "shape.add", label: "Trim paths", icon: "trimPath", args: { op: "trimPaths", params: {} } },
            { cmd: "shape.add", label: "Repeater", icon: "repeater", args: { op: "repeater", params: { copies: 5 } } },
            { cmd: "shape.add", label: "Round corners", icon: "roundCorner", args: function () { return { op: "roundCorners", params: { radius: num("shape-round", 0) || 20 } }; } },
            { cmd: "shape.add", label: "Wiggle path", icon: "motion", args: { op: "wiggle", params: {} } },
            { cmd: "shape.add", label: "Add stroke", icon: "line", args: function () { return { op: "stroke", params: { color: rgb(val("shape-stroke")), width: num("shape-sw", 6) } }; } },
            { cmd: "shape.add", label: "Add fill", icon: "solid", args: function () { return { op: "fill", params: { color: rgb(val("shape-fill")) } }; } }
        ],
        "comps.new": [
            { cmd: "comp.new", label: "1080p 30", icon: "newComp", args: { preset: "1080p30" } },
            { cmd: "comp.new", label: "1080p 60", icon: "newComp", args: { preset: "1080p60" } },
            { cmd: "comp.new", label: "Vertical", icon: "newComp", args: { preset: "vertical1080" }, tip: "1080 × 1920 for shorts" },
            { cmd: "comp.new", label: "Square", icon: "newComp", args: { preset: "square1080" } },
            { cmd: "comp.new", label: "4K 30", icon: "newComp", args: { preset: "4k30" } }
        ],
        "comps.this": [
            { cmd: "comp.trimToWorkArea", label: "Trim to work area", icon: "trim" },
            { cmd: "comp.cropToSelection", label: "Crop to selection", icon: "crop", args: { margin: 0 } },
            { cmd: "comp.duplicate", label: "Duplicate", icon: "duplicate", tip: "Plain AE duplicate: nested comps are still shared with the original" },
            { cmd: "dup.independent", label: "True duplicate", icon: "duplicate", tip: "Duplicate this comp and every comp nested inside it, so editing the copy never changes the original" },
            { cmd: "comp.saveFrame", label: "Save frame", icon: "snapshot", args: {}, tip: "PNG of the current frame" }
        ],
        "project.tools": [
            { cmd: "project.organize", label: "Organise", icon: "organize", tip: "Sort loose items into folders by type" },
            { cmd: "project.removeUnused", label: "Unused footage", icon: "broom", args: { dryRun: true }, tip: "List footage nothing uses, then choose to remove it" },
            { cmd: "audit.project", label: "Audit", icon: "audit", tip: "Missing footage, missing effects, fonts used" },
            { cmd: "project.saveIncrement", label: "Save +1", icon: "save", tip: "Save a new numbered version" },
            { cmd: "project.reveal", label: "Reveal file", icon: "reveal", tip: "Show the selected footage (or the project) in Explorer" }
        ]
    };
    var pinDefaults = ["layer.null", "layer.adjustment", "layer.precompose"];
    return { sections: sections, tiles: tiles, rgb: rgb, pinDefaults: pinDefaults };
})();

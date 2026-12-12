// Reviewer: marker edge cases. NOT YET RUN (AE was blocked by a modal when written).
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("r_markers", function () {
    var c = T.comp("R_markers", 1920, 1080, 20, 30), fd = c.frameDuration, mp = c.markerProperty, r, i, ms;

    // 1. half-frame times, negative times, times past the end and exactly at the end
    r = T.run("markers.apply", { times: [1.5 * fd, 10.5 * fd, -0.5, -fd / 4, 25, c.duration, c.duration - fd] });
    var kt = []; for (i = 1; i <= mp.numKeys; i++) kt.push(mp.keyTime(i) / fd);
    T.ok("info half/neg/past-end committed frames", true, { result: r.result, frames: kt, lastFrame: c.duration / fd - 1 });
    T.eq("no marker beyond the last frame (t == comp.duration is outside the comp)", (function () { for (var k = 1; k <= mp.numKeys; k++) if (mp.keyTime(k) > c.duration - fd + 1e-9) return false; return true; })(), true);
    T.undo();

    // 2. metadata preserved by merge: duration, chapter, url, frameTarget, cue point, event cue, label, params
    var mv = new MarkerValue("keep me", "Ch1", "http://example.invalid/x", "_blank", "cue1", { foo: "bar" });
    mv.duration = 2; mv.eventCuePoint = true; mv.label = 3; mp.setValueAtTime(30 * fd, mv);
    r = T.run("markers.apply", { times: [30 * fd], policy: "merge" });
    var k1 = mp.keyValue(mp.nearestKeyIndex(30 * fd)), pr = k1.getParameters();
    T.eq("merge kept comment", k1.comment, "keep me"); T.eq("merge kept chapter", k1.chapter, "Ch1"); T.eq("merge kept url", k1.url, "http://example.invalid/x");
    T.eq("merge kept frameTarget", k1.frameTarget, "_blank"); T.eq("merge kept cuePointName", k1.cuePointName, "cue1"); T.eq("merge kept eventCuePoint", k1.eventCuePoint, true);
    T.near("merge kept duration", k1.duration, 2, 1e-6); T.eq("merge kept label", k1.label, 3); T.eq("merge kept user param", pr.foo, "bar"); T.eq("merge added tag", pr.aewAlso, "beat");

    // 3. a second tag never deletes the first tag's markers; clearing a tag also clears what merge added
    T.run("markers.apply", { tag: "A", times: [5, 6] }); /* was [1, 2]: time 1 s is the merged user marker above, which is correctly skipped */ var b1 = T.run("markers.apply", { tag: "B", times: [3] }), b2 = T.run("markers.apply", { tag: "B", times: [4] }); T.ok("info B commits", true, [b1, b2]);
    r = T.run("markers.list", {}); var tags = {}; for (i = 0; i < r.result.markers.length; i++) tags[r.result.markers[i].tag] = (tags[r.result.markers[i].tag] || 0) + 1;
    T.ok("info markers after A,B,B", true, r.result.markers);
    T.eq("tag A markers survive two tag-B commits", tags.A, 2); T.eq("tag B replaced (one marker)", tags.B, 1);
    T.run("markers.apply", { tag: "B", times: [1], policy: "merge" }); T.run("markers.clear", { tag: "B" });
    var still = mp.keyValue(mp.nearestKeyIndex(1)).getParameters();
    T.ok("minor: markers.clear tag B also removes B from merged markers (aewAlso)", !still || still.aewAlso !== "B", still);

    // 4. displayStartTime != 0: times are comp-internal seconds
    var c2 = T.comp("R_markers_dst", 1920, 1080, 10, 30); c2.displayStartTime = 3600;
    r = T.run("markers.apply", { times: [1, 2] }); T.near("displayStartTime: marker at internal 1 s", c2.markerProperty.keyTime(1), 1, 1e-6);

    // 5. layer markers on a layer with startTime 2 and stretch 50%: are keyTimes comp times? (expression is the ground truth)
    var L = c2.layers.addSolid([1, 0, 0], "L", 100, 100, 1, 10); L.startTime = 2; L.stretch = 50;
    T.desel(c2); L.selected = true;
    r = T.run("markers.apply", { target: "layer", times: [3, 3.5] });
    var probe = c2.layers.addNull(); var sl = probe.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
    sl.property(1).expression = 'thisComp.layer("L").marker.key(1).time';
    var exprTime = sl.property(1).valueAtTime(0, false);
    T.near("layer marker 1 sits at comp time 3 (expression marker.key(1).time)", exprTime, 3, 1e-6);
    T.ok("info layer marker keyTimes", true, { k1: L.property("ADBE Marker").keyTime(1), k2: L.property("ADBE Marker").keyTime(2), expr: exprTime });

    // 6. 5,000 times at once, then re-analysis, then 5,000 against 1,000 foreign markers (half-frame clash rule)
    var c3 = T.comp("R_markers_big", 1920, 1080, 600, 30), big = [], fd3 = c3.frameDuration;
    // Lead's change after this test drove AfterFX past 12 GB: 5,000 markers in one commit is refused; realistic sizes are timed.
    for (i = 0; i < 5000; i++) big.push((i * 3 + 0.4) * fd3);
    r = T.run("markers.apply", { times: big }); T.eq("5000 markers refused up front, nothing added", r.ok === false && r.code === "precondition" && c3.markerProperty.numKeys === 0, true);
    var mid = big.slice(0, 500);
    ms = R.ms(function () { r = T.run("markers.apply", { times: mid }); }); T.ok("info 500 apply ms", r.ok, { ms: ms, added: r.result && r.result.willAdd });
    ms = R.ms(function () { r = T.run("markers.apply", { times: mid }); }); T.ok("info 500 re-apply (replace) ms", r.ok, { ms: ms, replaced: r.result && r.result.willReplace });
    T.ok("500 markers replace under 20 s", ms < 20000, ms);
});

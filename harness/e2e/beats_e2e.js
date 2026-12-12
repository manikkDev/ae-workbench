// End-to-end: selected music layer -> panel beat detection -> plan -> commit -> list, through the panel bridge.
const { call } = require("./bridge.js"), fs = require("fs"), path = require("path");
(async () => {
  const out = {};
  const s = await call("selection.inspect"); out.selection = { comp: s.result.comp && s.result.comp.name, layers: (s.result.layers || []).map((l) => l.name), ms: s._ms, revision: s.result.revision };
  const b = await call("beats.detect", { range: "workarea", kind: "beats" });
  if (!b.ok) throw new Error("beats.detect: " + JSON.stringify(b));
  out.beats = { status: b.result.status, bpm: b.result.tempoBpm, confidence: b.result.confidence, count: b.result.count, first: b.result.times.slice(0, 3), ms: b._ms };
  const args = { target: "comp", times: b.result.times, tag: "beat", rangeStart: b.result.rangeStart, rangeEnd: b.result.rangeEnd };
  const p = await call("markers.plan", args); out.plan = p.result && { willAdd: p.result.willAdd, willReplace: p.result.willReplace };
  const stale = await call("markers.apply", Object.assign({ expectRevision: "0-bogus" }, args)); out.staleRefused = stale.ok === false && stale.code === "stale";
  const a = await call("markers.apply", Object.assign({ expectRevision: s.result.revision }, args)); out.apply = a.ok ? { added: a.result.willAdd, target: a.result.target } : a;
  const l = await call("markers.list", { target: "comp" }); out.listed = l.result.markers.length;
  const fd = s.result.comp.frameDuration; out.allOnFrames = l.result.markers.every((m) => Math.abs(m.time / fd - Math.round(m.time / fd)) < 1e-6);
  out.times = l.result.markers.map((m) => m.time);
  fs.writeFileSync(path.join(__dirname, "..", "out", "e2e_beats.json"), JSON.stringify(out, null, 1));
  delete out.times; console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(String(e)); process.exit(1); });

// Re-runnable preview builder: renders every look/recipe on the synthetic sample scene in the running
// After Effects (through harness/run-jsx.ps1, which holds the shared AE.lock), then packs each PNG sequence with ffmpeg
// into a looping animated WebP + JPEG poster under panel/previews/looks/ and updates panel/previews/manifest.json.
// Usage: node harness/tools/previews_build.js [looks] [--only id1,id2] [--batch 8] [--pack-only] [--original]
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..", ".."), OUT = path.join(ROOT, "harness", "out"), PREV = path.join(ROOT, "panel", "previews");
const FR = path.join(OUT, "previews_frames"), MAN = path.join(PREV, "manifest.json");
const FPS = 24, LOOK_FRAMES = 48, WIDTH = 384, QUALITY = { looks: 45 }; // 45: ~150 KB a look, whole folder under 20 MB
const SAMPLE = "Synthetic 1920x1080 scene built by script (harness/tools/previews_build.jsx): drifting 4-colour gradient, soft warm blob, bright sparks, " +
    "a fine dot lattice, six saturated colour chips, a sliding cyan card and the word MOTION. Everything moves on a 2 s period so the preview loops. " +
    "Looks follow requires.layerTypes: adjustment layer on top, else the title, else the footage precomp; looks made for cuts (shotLength up to 1 s) last 0.4-0.8 s at the start.";

const argv = process.argv.slice(2), kind = argv[0] && argv[0][0] !== "-" ? argv[0] : "all";
function opt(name, d) { const i = argv.indexOf("--" + name); return i < 0 ? d : (argv[i + 1] && argv[i + 1][0] !== "-" ? argv[i + 1] : true); }
const only = opt("only", "") ? String(opt("only")).split(",") : null, BATCH = Number(opt("batch", 8)), packOnly = !!opt("pack-only", false);

function readJson(f, d) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } }
const manifest = readJson(MAN, {});
manifest.looks = manifest.looks || {}; delete manifest.templates;
function saveManifest() {
    manifest.sample = SAMPLE; manifest.builtWith = "AE 17.5x40"; manifest.fps = FPS;
    manifest.size = { looks: WIDTH + "x216" };
    fs.writeFileSync(MAN, JSON.stringify(manifest, null, 1));
}

function runBatch(job) {
    fs.writeFileSync(path.join(OUT, "previews_job.json"), JSON.stringify(job));
    const t0 = Date.now();
    // A gap between batches: never hand After Effects the next project close/new right after a long render.
    cp.spawnSync("powershell", ["-NoProfile", "-Command", "Start-Sleep -Seconds 3"]);
    const r = cp.spawnSync("powershell", ["-NoProfile", "-File", path.join(ROOT, "harness", "run-jsx.ps1"), "-Script", "tools\\previews_build.jsx", "-TimeoutSec", "420"], { encoding: "utf8" });
    const res = readJson(path.join(OUT, "previews_build.json"), null);
    if (!res) throw new Error("batch produced no result: " + (r.stderr || r.stdout || "").slice(0, 400));
    if (r.status !== 0 && !res.results) throw new Error("run-jsx failed: " + r.stdout.slice(-300));
    console.log("  batch of " + job.items.length + " in " + ((Date.now() - t0) / 1000).toFixed(0) + " s");
    return res.results;
}
function ff(args) { const r = cp.spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y"].concat(args), { encoding: "utf8" }); if (r.status !== 0) throw new Error("ffmpeg: " + r.stderr); }
function pack(k, id, poster) {
    const src = path.join(FR, k, id), dst = path.join(PREV, k);
    fs.mkdirSync(dst, { recursive: true });
    const frames = fs.readdirSync(src).filter((f) => /^f_\d{3}\.tif$/.test(f)).length;
    if (!frames) throw new Error("no frames for " + id);
    ff(["-framerate", String(FPS), "-i", path.join(src, "f_%03d.tif"), "-c:v", "libwebp_anim", "-lossless", "0", "-quality", String(QUALITY[k]), "-compression_level", "6", "-preset", "picture", "-loop", "0", path.join(dst, id + ".webp")]);
    ff(["-start_number", String(Math.min(poster || 0, frames - 1)), "-i", path.join(src, "f_%03d.tif"), "-frames:v", "1", "-q:v", "4", path.join(dst, id + ".jpg")]);
    return { webp: k + "/" + id + ".webp", poster: k + "/" + id + ".jpg", frames: frames, bytes: fs.statSync(path.join(dst, id + ".webp")).size + fs.statSync(path.join(dst, id + ".jpg")).size };
}
function chunk(a, n) { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; }

function build(k, items, extra) {
    const store = manifest[k];
    chunk(items, BATCH).forEach(function (batch, bi) {
        let results = null;
        if (!packOnly) {
            console.log(k + " batch " + (bi + 1) + ": " + batch.map((x) => x.id).join(" "));
            results = runBatch(Object.assign({ kind: k, items: batch, outRoot: path.join(FR, k).replace(/\\/g, "/"), fps: FPS, frames: LOOK_FRAMES, width: WIDTH, original: k === "looks" && bi === 0 && (!only || !!opt("original", false)) }, extra || {}));
        }
        const byId = {};
        (results || []).forEach(function (r) { if (r.name.indexOf("item ") === 0) byId[r.name.slice(5)] = r; });
        const ids = batch.map((x) => x.id).concat(byId._original || (packOnly && k === "looks" && bi === 0 && fs.existsSync(path.join(FR, k, "_original"))) ? ["_original"] : []);
        ids.forEach(function (id) {
            const r = byId[id];
            if (r && r.detail && r.detail.missing) { store[id] = { missing: r.detail.missing }; return; }
            if (r && !r.pass) { store[id] = { missing: "render failed: " + (r.detail.error || ("got " + r.detail.frames + " of " + r.detail.want + " frames")) }; console.log("  FAIL " + id + " " + JSON.stringify(r.detail)); return; }
            try { store[id] = pack(k, id, r ? r.detail.poster : (store[id] && store[id].posterFrame) || 0); if (r) store[id].posterFrame = r.detail.poster; }
            catch (e) { if (!packOnly) store[id] = { missing: "pack failed: " + e.message }; }
        });
        saveManifest();
    });
}

if (kind === "looks" || kind === "all") { // "all" kept for the old command line
    const rec = readJson(path.join(ROOT, "panel", "data", "recipes.json"), {});
    let list = (rec.recipes || []).concat(rec.looks || []).map((p) => ({ id: p.id, steps: p.steps, layerTypes: p.requires && p.requires.layerTypes, fits: p.fits }));
    if (only) list = list.filter((p) => only.indexOf(p.id) >= 0);
    build("looks", list);
}
let total = 0;
(function walk(d) { fs.readdirSync(d).forEach((f) => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else total += fs.statSync(p).size; }); })(PREV);
console.log("panel/previews total " + (total / 1048576).toFixed(2) + " MB");

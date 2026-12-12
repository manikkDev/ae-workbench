"""Test + benchmark harness for matte.py on the known-alpha fixtures (scores with metrics.py).

  .venv-matte\\Scripts\\python.exe -I worker\\matte\\bench.py <test> [--fx <fixture root>] [--root <jobs-test dir>]

Tests: fixtures, joins, resume, correction, pause, cancel, cuts, nogpu, vram, perf. Each prints one JSON
summary line per case and appends it to <root>/bench.jsonl. Scratch lives in worker/jobs-test (gitignored).
"""
import argparse, glob, json, os, shutil, subprocess, sys, threading, time

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import metrics  # noqa: E402  (thresholds are fixed there; never changed here)

PY = sys.executable
MATTE = os.path.join(HERE, "matte.py")
ROOT = os.path.join(os.path.dirname(HERE), "jobs-test")


def log(rec):
    print(json.dumps(rec), flush=True)
    with open(os.path.join(ROOT, "bench.jsonl"), "a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec) + "\n")


def fixture_prompts(fx, ids=None, bad=False):
    """Prompts from the GT: box + most-interior point on each object's first (and re-entry) frames."""
    meta = json.load(open(os.path.join(fx, "meta.json")))
    W, H = meta["width"], meta["height"]
    objs = {}
    for t, per in meta["prompts"].items():
        for k, p in per.items():
            k = int(k)
            if ids is not None and k not in ids:
                continue
            x0, y0, x1, y1 = p["box_xyxy"]
            px, py = p["point_xy"]
            pr = {"frame": int(t), "points": [[px / W, py / H, 1]], "box": [x0 / W, y0 / H, x1 / W, y1 / H]}
            if bad and int(t) == 0 and k == 0:  # deliberately wrong for obj0: a point on the background, no box
                pr = {"frame": 0, "points": [[min(0.98, (x1 + 0.15 * W) / W), 0.1, 1]]}
            objs.setdefault(k, []).append(pr)
    return [{"id": k, "label": f"obj{k}", "prompts": v} for k, v in sorted(objs.items())], meta


def make_job(name, src, objects, settings=None, **extra):
    d = os.path.join(ROOT, "jobs", name)
    os.makedirs(d, exist_ok=True)
    job = {"schema": 1, "source": {"path": src}, "coords": "normalized", "objects": objects,
           "settings": settings or {}, **extra}
    with open(os.path.join(d, "job.json"), "w", encoding="utf-8") as fh:
        json.dump(job, fh, indent=1)
    return d


def run(cmd, jobdir, kill_when=None, on_line=None, env=None, timeout=3600):
    """Run the worker; returns (exit code, list of NDJSON records). kill_when(rec) -> True kills the tree."""
    t0 = time.perf_counter()
    p = subprocess.Popen([PY, "-I", MATTE, cmd, "--job", os.path.join(jobdir, "job.json")],
                         stdout=subprocess.PIPE, stderr=open(os.path.join(jobdir, f"{cmd}.stderr.log"), "w"),
                         text=True, env=env)
    recs, killed = [], False
    for line in p.stdout:
        try:
            r = json.loads(line)
        except json.JSONDecodeError:
            raise SystemExit(f"non-JSON on stdout: {line!r}")
        r["_t"] = round(time.perf_counter() - t0, 2)
        recs.append(r)
        if on_line:
            on_line(r, p)
        if kill_when and kill_when(r):
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
            killed = True
            break
    p.wait(timeout)
    return ("killed" if killed else p.returncode), recs


def result_of(recs):
    rs = [r for r in recs if r.get("type") in ("result", "error")]
    return rs[-1] if rs else None


class VramSampler:
    """1 Hz nvidia-smi sampling: includes the allocator overhead and other processes."""

    def __init__(self):
        self.peak, self.stop = 0, False
        self.t = threading.Thread(target=self.loop, daemon=True)
        self.t.start()

    def loop(self):
        while not self.stop:
            r = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                               capture_output=True, text=True)
            try:
                self.peak = max(self.peak, int(r.stdout.split()[0]))
            except (ValueError, IndexError):
                pass
            time.sleep(1)

    def done(self):
        self.stop = True
        self.t.join()
        return self.peak


def score(fx, out_dir, kind="final", obj_map=None, frames=None):
    """metrics.eval_object per object; preview masks are upsampled (nearest) to GT size."""
    meta = json.load(open(os.path.join(fx, "meta.json")))
    res = {}
    for k in range(meta["objects"]):
        oid = (obj_map or {}).get(k, k)
        gfiles = sorted(glob.glob(os.path.join(fx, "alpha", f"obj{k}", "*.png")))
        if frames is not None:
            gfiles = [g for g in gfiles if int(os.path.basename(g)[:5]) in frames]
        preds = []
        for g in gfiles:
            b = os.path.basename(g)
            p = os.path.join(out_dir, f"PROXY_obj{oid}", "PROXY_" + b) if kind == "preview" else \
                os.path.join(out_dir, f"obj{oid}", b)
            a = metrics.read_alpha(p)
            if a.shape != (meta["height"], meta["width"]):
                a = cv2.resize(a, (meta["width"], meta["height"]), interpolation=cv2.INTER_LINEAR)
            preds.append(a)
        gts = [metrics.read_alpha(g) for g in gfiles]
        r = metrics.eval_object(preds, gts, meta["name"])
        res[f"obj{k}"] = {**{x: round(r[x], 4) for x in ("J", "F", "SAD", "MSE", "Grad", "band_SAD", "band_grad", "dtSSD")},
                          "failure_frames": r["failure_frames"],
                          "base": {x: round(v, 4) for x, v in r["base"].items()},
                          "segmentation_pass": r["segmentation_pass"], "alpha_pass": r["alpha_pass"],
                          "checks": r["checks"]}
    return res


def summary(res):
    r = result_of(res) if isinstance(res, list) else res
    keep = ("status", "quality", "frames", "fps", "peak_vram_mb", "peak_ram_mb", "timings", "chunks", "suspects",
            "joins", "cuts", "reason", "limit", "message", "code", "offload_state")
    return {k: r[k] for k in keep if k in r}


# ---------------------------------------------------------------- tests
def t_fixtures(fx_root, scen=None, alphas=("binary", "soft"), tag="", settings=None, preview=True):
    for name in scen or sorted(os.listdir(fx_root)):
        fx = os.path.join(fx_root, name)
        if not os.path.exists(os.path.join(fx, "meta.json")):
            continue
        objs, meta = fixture_prompts(fx)
        src = os.path.join(fx, "source.mp4")
        if preview:
            d = make_job(f"pv_{name}{tag}", src, objs, dict(settings or {}))
            vs = VramSampler()
            code, recs = run("preview", d)
            smi = vs.done()
            r = result_of(recs)
            sc = score(fx, os.path.join(d, "out"), "preview") if code == 0 else None
            log({"test": "fixture_preview", "scenario": name, "res": f"{meta['width']}x{meta['height']}", "code": code,
                 "nvidia_smi_peak_mb": smi, "tag": tag, **summary(r), "score": sc})
        for al in alphas:
            d = make_job(f"fi_{name}_{al}{tag}", src, objs, {"alpha": al, **(settings or {})})
            vs = VramSampler()
            code, recs = run("final", d)
            smi = vs.done()
            r = result_of(recs)
            sc = score(fx, os.path.join(d, "out")) if code == 0 else None
            log({"test": "fixture_final", "scenario": name, "alpha": al, "res": f"{meta['width']}x{meta['height']}",
                 "code": code, "tag": tag, "settings": settings, "nvidia_smi_peak_mb": smi, **summary(r), "score": sc})
            if code == 0:
                for k in range(meta["objects"]):
                    metrics.cmd_qc(os.path.join(fx, "rgb"), os.path.join(d, "out", f"obj{k}"),
                                   os.path.join(d, f"qc_obj{k}"))


def same_bytes(a, b):
    fa = sorted(os.path.relpath(p, a) for p in glob.glob(os.path.join(a, "obj*", "*.png")))
    fb = sorted(os.path.relpath(p, b) for p in glob.glob(os.path.join(b, "obj*", "*.png")))
    if fa != fb:
        return {"identical": False, "why": f"file lists differ ({len(fa)} vs {len(fb)})"}
    diff, maxd = [], 0.0
    for r in fa:
        x, y = open(os.path.join(a, r), "rb").read(), open(os.path.join(b, r), "rb").read()
        if x != y:
            diff.append(r)
            maxd = max(maxd, float(np.abs(metrics.read_alpha(os.path.join(a, r)) -
                                          metrics.read_alpha(os.path.join(b, r))).max()))
    return {"identical": not diff, "files": len(fa), "differing": len(diff), "max_abs_alpha_diff": maxd,
            "first_differing": diff[:3]}


def t_joins(fx_root, *scen):
    """3+ chunks (N=40, K=16 on 120 frames) vs one chunk: J/F and join IoUs."""
    for name in scen or ("crossing", "occlusion_reentry", "soft_disc"):
        fx = os.path.join(fx_root, name)
        objs, meta = fixture_prompts(fx)
        out = {}
        for tag, ch in (("single", {"frames": 400}), ("n40", {"frames": 40, "overlap": 16})):
            d = make_job(f"jn_{name}_{tag}", os.path.join(fx, "source.mp4"), objs, {"chunk": ch})
            code, recs = run("final", d)
            r = result_of(recs)
            out[tag] = (d, r)
            log({"test": "joins", "scenario": name, "variant": tag, "code": code, **summary(r),
                 "score": score(fx, os.path.join(d, "out")) if code == 0 else None})
        log({"test": "joins_vs_single", "scenario": name,
             "compare": same_bytes(os.path.join(out["single"][0], "out"), os.path.join(out["n40"][0], "out"))})


def t_resume(fx_root, name="crossing"):
    """Kill after chunk 2 of 3, resume, compare with an uninterrupted run (both N=40)."""
    fx = os.path.join(fx_root, name)
    objs, _ = fixture_prompts(fx)
    st = {"chunk": {"frames": 40, "overlap": 16}, "alpha": "soft"}
    ref = make_job(f"rs_{name}_ref", os.path.join(fx, "source.mp4"), objs, st)
    code_ref, recs_ref = run("final", ref)
    d = make_job(f"rs_{name}_kill", os.path.join(fx, "source.mp4"), objs, st)
    shutil.rmtree(os.path.join(d, "cache"), ignore_errors=True)
    shutil.rmtree(os.path.join(d, "out"), ignore_errors=True)
    # kill in the middle of chunk 3 (after chunk 2 is checkpointed and some of chunk 3 is written)
    seen = {"c2": False}

    def kill_when(r):
        if r.get("note") == "chunk 2/3 done":
            seen["c2"] = True
        return seen["c2"] and r.get("note", "").startswith("frame ") and r.get("done", 0) >= 90
    code1, recs1 = run("final", d, kill_when=kill_when)
    left = {"out_exists": os.path.exists(os.path.join(d, "out")),
            "out_partial_exists": os.path.exists(os.path.join(d, "out.partial")),
            "tmp_chunks": len(glob.glob(os.path.join(d, "cache", "*", "*.tmp")))}
    code2, recs2 = run("final", d)
    r2 = result_of(recs2)
    log({"test": "resume", "scenario": name, "kill_code": code1, "after_kill": left, "resume_code": code2,
         "resume_chunks": r2.get("chunks"), "ref_chunks": result_of(recs_ref).get("chunks"),
         "compare": same_bytes(os.path.join(ref, "out"), os.path.join(d, "out"))})


def t_correction(fx_root, name="crossing"):
    """Bad first prompt for obj0, then a correction at frame 40 + reprocess 40..79 (chunks of 40)."""
    fx = os.path.join(fx_root, name)
    good, meta = fixture_prompts(fx)
    bad, _ = fixture_prompts(fx, bad=True)
    st = {"chunk": {"frames": 40, "overlap": 16}}
    src = os.path.join(fx, "source.mp4")
    d = make_job(f"co_{name}", src, bad, st)
    shutil.rmtree(os.path.join(d, "cache"), ignore_errors=True)
    code0, recs0 = run("final", d)
    s0 = score(fx, os.path.join(d, "out"))
    per0 = per_frame_j(fx, os.path.join(d, "out"))
    snap = os.path.join(d, "out_before")
    shutil.rmtree(snap, ignore_errors=True)
    shutil.copytree(os.path.join(d, "out"), snap)
    # correction: the GT-derived box + interior point for obj0 at frame 40 (what a user would click)
    a = metrics.read_alpha(os.path.join(fx, "alpha", "obj0", "00040.png"))
    ys, xs = np.nonzero(a > 0.5)
    dist = cv2.distanceTransform((a > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
    py, px = np.unravel_index(np.argmax(dist), dist.shape)
    W, H = meta["width"], meta["height"]
    corr = {"frame": 40, "points": [[px / W, py / H, 1]], "box": [xs.min() / W, ys.min() / H, xs.max() / W, ys.max() / H]}
    bad[0]["prompts"].append(corr)
    make_job(f"co_{name}", src, bad, st, reprocess={"start": 40, "end": 79})
    code1, recs1 = run("final", d)
    r1 = result_of(recs1)
    per1 = per_frame_j(fx, os.path.join(d, "out"))
    spans = {"0-39": range(0, 40), "40-79": range(40, 80), "80-119": range(80, 120)}
    mean = lambda per, o, rg: round(float(np.mean([per[o][f] for f in rg])), 4)
    changed = {k: sum(open(os.path.join(snap, p), "rb").read() != open(os.path.join(d, "out", p), "rb").read()
                      for p in [os.path.relpath(x, snap) for x in glob.glob(os.path.join(snap, "obj*", "*.png"))]
                      if int(os.path.basename(p)[:5]) in rg) for k, rg in spans.items()}
    log({"test": "correction", "scenario": name, "codes": [code0, code1], "chunks": r1.get("chunks"),
         "joins": r1.get("joins"),
         "J_before": {o: {k: mean(per0, o, rg) for k, rg in spans.items()} for o in per0},
         "J_after": {o: {k: mean(per1, o, rg) for k, rg in spans.items()} for o in per1},
         "files_changed_per_span": changed, "score_before": s0, "score_after": score(fx, os.path.join(d, "out"))})


def per_frame_j(fx, out):
    meta = json.load(open(os.path.join(fx, "meta.json")))
    per = {}
    for k in range(meta["objects"]):
        per[f"obj{k}"] = {int(os.path.basename(g)[:5]): metrics.region_j(
            metrics.read_alpha(os.path.join(out, f"obj{k}", os.path.basename(g))), metrics.read_alpha(g))
            for g in sorted(glob.glob(os.path.join(fx, "alpha", f"obj{k}", "*.png")))}
    return per


def t_pause(fx_root, name="soft_disc"):
    fx = os.path.join(fx_root, name)
    objs, _ = fixture_prompts(fx)
    d = make_job(f"pa_{name}", os.path.join(fx, "source.mp4"), objs, {"chunk": {"frames": 40, "overlap": 16}})
    shutil.rmtree(os.path.join(d, "cache"), ignore_errors=True)
    pause = os.path.join(d, "PAUSE")
    ev = {"created_at": None, "paused_at": None, "resumed_at": None, "progress_during_pause": 0}

    def on_line(r, p):
        # PAUSE goes in while chunk 1 is running; the worker must stop before chunk 2 and wait until it is removed
        if ev["created_at"] is None and r.get("note", "").startswith("frame "):
            open(pause, "w").close()
            ev["created_at"] = r["_t"]
        if r.get("paused"):
            ev["paused_at"] = r["_t"]
            threading.Thread(target=lambda: (time.sleep(6), os.remove(pause)), daemon=True).start()
        elif r.get("note") == "resumed":
            ev["resumed_at"] = r["_t"]
        elif ev["paused_at"] and not ev["resumed_at"]:
            ev["progress_during_pause"] += 1
    code, recs = run("final", d, on_line=on_line)
    log({"test": "pause", "code": code, **ev, "chunks": result_of(recs).get("chunks")})


def t_cancel(fx_root, name="soft_disc"):
    fx = os.path.join(fx_root, name)
    objs, _ = fixture_prompts(fx)
    d = make_job(f"ca_{name}", os.path.join(fx, "source.mp4"), objs, {"chunk": {"frames": 40, "overlap": 16}})
    for x in ("cache", "out", "out.partial"):
        shutil.rmtree(os.path.join(d, x), ignore_errors=True)
    code, recs = run("final", d, kill_when=lambda r: r.get("note", "").startswith("frame ") and r.get("done", 0) >= 50)
    log({"test": "cancel", "code": code, "out_exists": os.path.exists(os.path.join(d, "out")),
         "out_partial_exists": os.path.exists(os.path.join(d, "out.partial")),
         "tmp_chunk_dirs": glob.glob(os.path.join(d, "cache", "*", "*.tmp")),
         "finished_chunks": len([x for x in glob.glob(os.path.join(d, "cache", "*", "c0*")) if not x.endswith(".tmp")])})


def t_cuts(fx_root):
    """Two different fixtures concatenated: a hard cut at frame 60; obj prompted only before the cut, then both sides.
    Shot 2 is `crossing` rendered with another seed (different background), or the cut is not a real cut."""
    a, b = os.path.join(fx_root, "soft_disc"), os.path.join(fx_root + "_s99", "crossing")
    cdir = os.path.join(ROOT, "cutclip")
    os.makedirs(cdir, exist_ok=True)
    src = os.path.join(cdir, "cut.mp4")
    if not os.path.exists(src):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(a, "source.mp4"), "-i",
                        os.path.join(b, "source.mp4"), "-filter_complex",
                        "[0:v]trim=end_frame=60,setpts=PTS-STARTPTS[x];[1:v]trim=start_frame=60,setpts=PTS-STARTPTS[y];"
                        "[x][y]concat=n=2:v=1[v]", "-map", "[v]", "-c:v", "libx264", "-crf", "12", "-pix_fmt",
                        "yuv420p", src], check=True)
    objs, meta = fixture_prompts(a)
    one = [{"id": 0, "label": "disc", "prompts": objs[0]["prompts"]}]
    d = make_job("cut_oneside", src, one, {})
    code, recs = run("final", d)
    log({"test": "cuts_one_side", "code": code, **summary(result_of(recs))})
    # prompt the second shot too (obj from occlusion_reentry GT at frame 60.. its first visible frame >= 60)
    for f in range(75, 120):  # discs are apart again here; frames 60..74 are tracked backwards
        g = metrics.read_alpha(os.path.join(b, "alpha", "obj0", f"{f:05d}.png"))
        if (g > 0.5).sum() > 200:
            break
    ys, xs = np.nonzero(g > 0.5)
    dist = cv2.distanceTransform((g > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
    py, px = np.unravel_index(np.argmax(dist), dist.shape)
    W, H = meta["width"], meta["height"]
    one[0]["prompts"].append({"frame": f, "points": [[px / W, py / H, 1]],
                              "box": [xs.min() / W, ys.min() / H, xs.max() / W, ys.max() / H]})
    d = make_job("cut_bothsides", src, one, {})
    code, recs = run("final", d)
    r = result_of(recs)
    js = {}
    if code == 0:
        for part, fxd, rg in (("shot1", a, range(0, 60)), ("shot2", b, range(60, 120))):
            js[part] = round(float(np.mean([metrics.region_j(
                metrics.read_alpha(os.path.join(d, "out", "obj0", f"{t:05d}.png")),
                metrics.read_alpha(os.path.join(fxd, "alpha", "obj0", f"{t:05d}.png"))) for t in rg])), 4)
    log({"test": "cuts_both_sides", "code": code, "second_prompt_frame": f, "J_per_shot": js, **summary(r)})


def t_nogpu(fx_root, name="soft_disc"):
    fx = os.path.join(fx_root, name)
    objs, _ = fixture_prompts(fx)
    d = make_job(f"ng_{name}", os.path.join(fx, "source.mp4"), objs, {})
    env = dict(os.environ, CUDA_VISIBLE_DEVICES="-1")  # an empty value does not hide the GPU on Windows
    code, recs = run("final", d, env=env)
    log({"test": "no_gpu", "code": code, "result": result_of(recs)})


def t_vram(fx_root, name="soft_disc"):
    """A second process holds most of the VRAM: final must report limit "vram" and wait (never downgrade).
    Case a: the memory never comes back -> pending after wait_for_memory_s. Case b: it is freed -> the job runs."""
    fx = os.path.join(fx_root, name)
    objs, _ = fixture_prompts(fx)
    for case, wait_s, release_after in (("a_timeout", 20, None), ("b_released", 120, 15)):
        d = make_job(f"vr_{name}_{case}", os.path.join(fx, "source.mp4"), objs,
                     {"wait_for_memory_s": wait_s, "alpha": "soft"})
        shutil.rmtree(os.path.join(d, "cache"), ignore_errors=True)
        hog = subprocess.Popen([PY, "-c", "import torch,time;f=torch.cuda.mem_get_info()[0];"
                                "x=torch.empty(int(f-2.5*2**30),dtype=torch.uint8,device='cuda');x.fill_(1);"
                                "torch.cuda.synchronize();print('ok',flush=True);time.sleep(600)"],
                               stdout=subprocess.PIPE, text=True)
        hog.stdout.readline()
        if release_after:
            threading.Timer(release_after, hog.kill).start()
        try:
            code, recs = run("final", d)
        finally:
            hog.kill()
        r = result_of(recs)
        waits = [x for x in recs if x.get("limit")]
        log({"test": "vram_hog", "case": case, "code": code, "limits": sorted({x["limit"] for x in waits}),
             "n_wait_msgs": len(waits), "first_wait_note": waits[0]["note"] if waits else None,
             "status": r.get("status"), "reason": r.get("reason"), "model": (r.get("model") or {}).get("segmenter", {}).get("model"),
             "wait_s": (r.get("timings") or {}).get("wait_s")})


def t_perf(fx_root, tag, name="crossing"):
    """s/frame for preview, final binary, final soft on one fixture at this resolution (auto chunking, cold cache)."""
    fx = os.path.join(fx_root, name)
    objs, meta = fixture_prompts(fx)
    for cmd, st in (("preview", {}), ("final", {"alpha": "binary"}), ("final", {"alpha": "soft"})):
        d = make_job(f"pf_{tag}_{name}_{cmd}_{st.get('alpha', '')}", os.path.join(fx, "source.mp4"), objs, st)
        shutil.rmtree(os.path.join(d, "cache"), ignore_errors=True)
        vs = VramSampler()
        code, recs = run(cmd, d)
        smi = vs.done()
        r = result_of(recs)
        log({"test": "perf", "scenario": name, "res": f"{meta['width']}x{meta['height']}", "cmd": cmd, "alpha": st.get("alpha"),
             "objects": len(objs), "code": code, "frames": r.get("frames"), "timings": r.get("timings"),
             "peak_vram_mb": r.get("peak_vram_mb"), "peak_vram_allocated_mb": r.get("peak_vram_allocated_mb"),
             "nvidia_smi_peak_mb": smi, "peak_ram_mb": r.get("peak_ram_mb"), "chunks": r.get("chunks")})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("test")
    ap.add_argument("--fx", default=os.path.join(ROOT, "fx1080"))
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--tag", default="")
    ap.add_argument("--settings", default="{}", help="JSON merged into job settings (fixtures test)")
    ap.add_argument("--alphas", nargs="*", default=["binary", "soft"])
    ap.add_argument("--no-preview", action="store_true")
    a = ap.parse_args()
    os.makedirs(ROOT, exist_ok=True)
    if a.test == "fixtures":
        t_fixtures(a.fx, a.only, alphas=a.alphas, tag=a.tag, settings=json.loads(a.settings), preview=not a.no_preview)
    elif a.test == "perf":
        for n in a.only or ["crossing"]:
            t_perf(a.fx, a.tag, n)
    else:
        globals()["t_" + a.test](a.fx, *(a.only or []))

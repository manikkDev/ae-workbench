"""Speed and quality check for the frame-interpolation worker (stdlib + ffmpeg only).

  python worker\\interp\\bench.py fixture      # fixtures/generated/interp: gt120.mkv (lossless truth) + src30.mp4 (every 4th frame)
  python worker\\interp\\bench.py run [--quick] # runs interp.py on src30.mp4, scores against the truth, writes bench.json

Truth: the same synthetic scene (fractal panning 240x120 px/s, square on a sine path, bar flying at 1080 px/s,
scrolling text, testsrc2 card) rendered at 120 fps. The 30 fps source keeps every 4th frame, so 2x output frame j matches truth frame 2j and 4x frame j matches
truth frame j. Only interpolated frames are scored (frames that coincide with a source frame are reported separately as
the codec ceiling). Baselines: 50/50 frame blending (what AE's Frame Mix does at 2x) and ffmpeg minterpolate (block
motion compensation, the same family as AE's Pixel Motion). AE Pixel Motion itself is scored when the harness test has
rendered pixelmotion_f.png, framemix_f.png and aesource_f.png into the fixture folder (run v3_interp first).
Every score is reported in RGB and on BT.709 luma (Y); see TO below.
"""
import glob, json, os, re, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FIX = os.path.join(ROOT, "fixtures", "generated", "interp")
GT, SRC = os.path.join(FIX, "gt120.mkv"), os.path.join(FIX, "src30.mp4")
DUR, N_SRC = 4, 120
FONT = "C\\:/Windows/Fonts/arialbd.ttf"


def ff(*args):
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *args], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit("ffmpeg failed: " + r.stderr[-800:])
    return r


def fixture():
    os.makedirs(FIX, exist_ok=True)
    bg = os.path.join(FIX, "bg.png")
    ff("-f", "lavfi", "-i", "mandelbrot=s=2880x1600:maxiter=300:start_scale=2.8", "-frames:v", "1", bg)
    # Motion is a whole number of pixels per truth frame (expressions in n, not t): crop/overlay round positions to
    # integers, so speeds like 160 px/s would make the truth itself jitter by up to a pixel and punish any interpolator.
    # overlay=format=gbrp: overlay's default yuv420 output would subsample chroma at a different phase on odd rows.
    graph = ("[0]crop=1920:1080:x='2*n':y='n'[bg];"
             "[bg][2]overlay=format=gbrp:x='200+4*n':y='420+160*sin(2*PI*n/240)'[a];"
             "[a][1]overlay=format=gbrp:x='1450-2*n':y='120+n'[b];"
             "[b][3]overlay=format=gbrp:x='1750-9*n':y=640[c];"
             f"[c]drawtext=fontfile='{FONT}':text='AE Workbench':fontsize=110:fontcolor=white:borderw=4:x='120+2*n':y=860,format=gbrp[out]")
    ff("-loop", "1", "-framerate", "120", "-t", str(DUR), "-i", bg,
       "-f", "lavfi", "-i", f"testsrc2=s=360x240:r=120:d={DUR}",
       "-f", "lavfi", "-i", f"color=c=0xff8800:s=220x220:r=120:d={DUR}",
       "-f", "lavfi", "-i", f"color=c=white:s=140x70:r=120:d={DUR}",
       "-filter_complex", graph, "-map", "[out]", "-c:v", "ffv1", "-level", "3", GT)
    ff("-i", GT, "-vf", "select='not(mod(n,4))',setpts=N/(30*TB),scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
       "-r", "30", "-c:v", "libx264", "-crf", "12", "-preset", "slow", "-colorspace", "bt709", "-color_primaries", "bt709",
       "-color_trc", "bt709", SRC)
    ff("-i", SRC, "-f", "lavfi", "-i", f"sine=frequency=440:duration={DUR}", "-c:v", "copy", "-c:a", "aac", "-shortest",
       os.path.join(FIX, "src30a.mp4"))  # same picture with an audio track, for the AE placement test
    print(json.dumps({"gt": GT, "src": SRC}))


# Both sides go to the same space before scoring. "rgb": all three planes (punishes the 4:2:0 source's lost chroma
# detail as much as interpolation errors). "y": BT.709 luma only, where the source keeps full resolution.
TO = {"rgb": ("scale=in_color_matrix=bt709:in_range=tv,format=gbrp", "format=gbrp"),
      "y": ("format=yuv444p,extractplanes=y", "scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,extractplanes=y")}


def _metrics(cand, ca, gb, n):
    out = {"frames": n}
    for sp, (yuv_in, rgb_in) in TO.items():
        conv_a = yuv_in if ca == "yuv" else rgb_in
        g = (f"[0]{cand[1]}setpts=N/TB,{conv_a}[a];[1]{gb}setpts=N/TB,{rgb_in}[b];[a]split[a1][a2];[b]split[b1][b2];[a1][b1]psnr;[a2][b2]ssim")
        r = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-i", cand[0], "-i", GT, "-filter_complex", g, "-frames:v", str(n),
                            "-f", "null", "-"], capture_output=True, text=True)
        p = re.search(r"PSNR .* average:([\d.inf]+)", r.stderr); q = re.search(r"SSIM .* (?:All|Y):([\d.]+)", r.stderr)
        if not (p and q):
            raise SystemExit("scoring failed: " + r.stderr[-600:])
        out[sp] = {"psnr": round(float(p.group(1)), 2), "ssim": round(float(q.group(1)), 4)}
    return out


def score(cand, cand_sel, gt_sel, n):
    """PSNR/SSIM of `n` frames: cand (YUV video) frames picked by cand_sel vs truth frames picked by gt_sel."""
    return _metrics((cand, f"select='{cand_sel}',"), "yuv", f"select='{gt_sel}',", n)


def score_png(png, gt_frame):
    """One RGB PNG (AE render or extracted frame) vs one truth frame."""
    return _metrics((png, ""), "rgb", f"select='eq(n,{gt_frame})',", 1)


def interp(factor, model="rife-v4.6", fast=False, extra=()):
    job = os.path.join(FIX, "jobs", f"{model}-x{factor}{'-fast' if fast else ''}{''.join(extra)}")
    cmd = [sys.executable, os.path.join(HERE, "interp.py"), "run", "--src", SRC, "--in", "0", "--out", str(DUR),
           "--factor", str(factor), "--model", model, "--job-dir", job] + (["--fast"] if fast else []) + list(extra)
    t0 = time.perf_counter(); r = subprocess.run(cmd, capture_output=True, text=True); wall = time.perf_counter() - t0
    res = [json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")]
    last = res[-1] if res else {"type": "error", "message": r.stderr[-500:]}
    if last.get("type") != "result":
        raise SystemExit(f"interp failed: {last}")
    last["wall_s"] = round(wall, 2)
    return last


def run(quick):
    out = {"fixture": {"src": "1920x1080 30 fps H.264 CRF 12, 120 frames", "truth": "1920x1080 120 fps lossless"}, "runs": []}
    pairs = [(2, "rife-v4.6", False), (4, "rife-v4.6", False)] + ([] if quick else [(8, "rife-v4.6", False), (2, "rife-v4", False), (2, "rife-v4.6", True)])
    for f, m, fast in pairs:
        r = interp(f, m, fast)
        n_out, step = N_SRC * f, 4 // f if f <= 4 else None
        row = {"factor": f, "model": m, "fast": fast, "frames": r["frames"], "timings": r["timings"], "wall_s": r["wall_s"],
               "interp_fps": r["timings"].get("interp_fps")}
        if step:  # interpolated frames only (j not a multiple of f), last source interval excluded (held tail)
            sel = f"not(eq(mod(n,{f}),0))*lt(n,{n_out - f})"
            gsel = f"not(eq(mod(n,4),0))*lt(n,{(N_SRC - 1) * 4})*eq(mod(n,{step}),0)"
            row["quality"] = score(r["file"], sel, gsel, (N_SRC - 1) * (f - 1))
            row["ceiling"] = score(r["file"], f"eq(mod(n,{f}),0)", "eq(mod(n,4),0)", N_SRC)
        out["runs"].append(row); print(json.dumps(row), flush=True)
    # baselines at 2x: mid frames between source frames i and i+1 vs truth 4i+2
    blend = os.path.join(FIX, "blend2x.mkv"); mint = os.path.join(FIX, "minterp2x.mkv")
    ff("-i", SRC, "-vf", "tblend=all_mode=average", "-c:v", "ffv1", blend)
    out["blend_2x"] = score(blend, f"lt(n,{N_SRC - 1})", f"eq(mod(n,4),2)*lt(n,{(N_SRC - 1) * 4})", N_SRC - 1)
    t0 = time.perf_counter()
    ff("-i", SRC, "-vf", "minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1", "-c:v", "ffv1", mint)
    out["minterpolate_2x"] = dict(score(mint, f"eq(mod(n,2),1)*lt(n,{2 * N_SRC - 2})", f"eq(mod(n,4),2)*lt(n,{(N_SRC - 1) * 4})", N_SRC - 1),
                                  seconds=round(time.perf_counter() - t0, 1))
    # one-frame comparison with AE (harness renders truth frame 242 = midway between source frames 60 and 61)
    rife2 = next(r for r in out["runs"] if r["factor"] == 2 and r["model"] == "rife-v4.6" and not r["fast"])
    single = {}
    for name in ("pixelmotion", "framemix", "aesource"):
        p = os.path.join(FIX, f"{name}_f.png")
        if os.path.exists(p):
            single["ae_" + name] = score_png(p, 240 if name == "aesource" else 242)
    j = os.path.join(FIX, "jobs", "rife-v4.6-x2", "out", "result.mov")
    one = os.path.join(FIX, "rife_f121.png")
    ff("-i", j, "-vf", "select='eq(n,121)',scale=in_color_matrix=bt709:in_range=tv,format=rgb24", "-frames:v", "1", one)
    single["rife_v4.6"] = score_png(one, 242)
    bf = os.path.join(FIX, "blend_f60.png")
    ff("-i", blend, "-vf", "select='eq(n,60)',scale=in_color_matrix=bt709:in_range=tv,format=rgb24", "-frames:v", "1", bf)
    single["blend"] = score_png(bf, 242)
    out["single_frame_242"] = single
    with open(os.path.join(HERE, "bench.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    print(json.dumps({k: out[k] for k in ("blend_2x", "minterpolate_2x", "single_frame_242")}))


if __name__ == "__main__":
    if sys.argv[1:2] == ["fixture"]:
        fixture()
    else:
        run("--quick" in sys.argv)

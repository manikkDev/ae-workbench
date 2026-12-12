"""retime_score.py - score a 60 fps retime render against the withheld truth frames.

  python retime_score.py --src retime_src --candidate render.mov      (any ffmpeg-readable video)
  python retime_score.py --src retime_src --candidate "renders/out_%04d.png"
  python retime_score.py --src retime_src --baseline nearest|blend    (no render needed)
  [--out score.json]

Candidate frame k is compared with truth frame k (after an automatic -2..+2 frame offset search on
the pass-through frames). Reports PSNR (RGB, 8-bit) and SSIM (luma, 11x11 Gaussian, sigma 1.5) on
withheld frames, per-tag means, and every withheld frame below the failure thresholds with its tags.
"""
import argparse, glob, json, os, subprocess
import numpy as np
import cv2

FAIL_PSNR, FAIL_SSIM = 30.0, 0.90  # fixed before any render was scored


def psnr(a, b):
    mse = float(np.mean((a.astype(np.float64) - b.astype(np.float64)) ** 2))
    return 99.0 if mse == 0 else 10 * np.log10(255.0 ** 2 / mse)


def ssim(a, b):
    x = cv2.cvtColor(a, cv2.COLOR_BGR2GRAY).astype(np.float64)
    y = cv2.cvtColor(b, cv2.COLOR_BGR2GRAY).astype(np.float64)
    g = lambda z: cv2.GaussianBlur(z, (11, 11), 1.5)
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    mx, my = g(x), g(y)
    sx, sy, sxy = g(x * x) - mx * mx, g(y * y) - my * my, g(x * y) - mx * my
    return float(np.mean(((2 * mx * my + c1) * (2 * sxy + c2)) / ((mx * mx + my * my + c1) * (sx + sy + c2))))


def read_candidate(path, w, h):
    # shortcut: loads the whole render (180 frames ~ 125 MB); stream it if sources get long.
    inp = ["-framerate", "60", "-i", path] if "%" in path else ["-i", path]
    p = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", *inp, "-map", "0:v:0", "-fps_mode", "passthrough",
                        "-vf", f"scale={w}:{h}:flags=bicubic", "-pix_fmt", "bgr24", "-f", "rawvideo", "pipe:1"],
                       capture_output=True, check=True)
    n = len(p.stdout) // (w * h * 3)
    return list(np.frombuffer(p.stdout[:n * w * h * 3], np.uint8).reshape(n, h, w, 3))


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=os.path.join(here, "retime_src"))
    ap.add_argument("--candidate"); ap.add_argument("--baseline", choices=["nearest", "blend"])
    ap.add_argument("--out")
    a = ap.parse_args()
    if not (a.candidate or a.baseline):
        ap.error("give --candidate or --baseline")
    man = json.load(open(os.path.join(a.src, "manifest.json")))
    truth = [cv2.imread(f) for f in sorted(glob.glob(os.path.join(a.src, "truth_60", "*.png")))]
    n = len(truth)
    if a.baseline:
        inp = [truth[k] for k in range(0, n, 2)]  # exactly the input_30 frames
        cand = []
        for k in range(n):
            j0, j1 = k // 2, min(k // 2 + 1, len(inp) - 1)
            if k % 2 == 0 or a.baseline == "nearest":
                cand.append(inp[j0])  # nearest = AE "no frame blending" (hold previous input frame)
            else:
                cand.append(((inp[j0].astype(np.uint16) + inp[j1]) // 2).astype(np.uint8))  # frame mix at t=0.5
        name = "baseline:" + a.baseline
    else:
        cand = read_candidate(a.candidate, man["width"], man["height"])
        name = a.candidate

    # Offset search on pass-through frames: an AE render often starts a frame early/late.
    def score_offset(off):
        ks = [k for k in range(0, n, 2) if 0 <= k + off < len(cand)][:20]
        return np.mean([psnr(truth[k], cand[k + off]) for k in ks]) if ks else -1
    offset = max(range(-2, 3), key=score_offset)

    rows, fails = [], []
    for k in range(n):
        c = k + offset
        if not 0 <= c < len(cand):
            continue
        tags = man["tags"][str(k)]
        r = {"frame": k, "psnr": round(psnr(truth[k], cand[c]), 3), "ssim": round(ssim(truth[k], cand[c]), 4), "tags": tags}
        rows.append(r)
        if "withheld" in tags and (r["psnr"] < FAIL_PSNR or r["ssim"] < FAIL_SSIM):
            fails.append(r)
    wh = [r for r in rows if "withheld" in r["tags"]]
    pt = [r for r in rows if "passthrough" in r["tags"]]
    mean = lambda rs, key: round(float(np.mean([r[key] for r in rs])), 3) if rs else None
    by_tag = {}
    for t in sorted({t for r in wh for t in r["tags"]} - {"withheld"}):
        rs = [r for r in wh if t in r["tags"]]
        by_tag[t] = {"n": len(rs), "psnr": mean(rs, "psnr"), "ssim": mean(rs, "ssim"),
                     "fail": sum(1 for r in rs if r in fails)}
    rep = {"candidate": name, "frames_compared": len(rows), "candidate_frames": len(cand), "offset": offset,
           "thresholds": {"psnr": FAIL_PSNR, "ssim": FAIL_SSIM},
           "withheld": {"n": len(wh), "psnr": mean(wh, "psnr"), "ssim": mean(wh, "ssim"), "failures": len(fails)},
           "passthrough": {"n": len(pt), "psnr": mean(pt, "psnr"), "ssim": mean(pt, "ssim")},
           "by_tag": by_tag, "failures": fails, "worst10": sorted(wh, key=lambda r: r["psnr"])[:10], "frames": rows}
    if a.out:
        json.dump(rep, open(a.out, "w"), indent=1)
    print(json.dumps({k: rep[k] for k in ("candidate", "offset", "withheld", "passthrough", "by_tag")}, indent=1))
    print("failure frames:", [(r["frame"], [t for t in r["tags"] if t != "withheld"]) for r in fails])


if __name__ == "__main__":
    main()

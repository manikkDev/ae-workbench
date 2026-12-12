"""Matte metrics, pass/fail against thresholds fixed in advance, QC composites and a self-test.

  python metrics.py selftest
  python metrics.py eval --gt <fixture>/<scenario> --pred <pred dir>   (pred: alpha/obj<k>/%05d.png, 8 or 16 bit)
  python metrics.py qc --rgb <dir> --alpha <dir> --out <dir>           (comps over black / white / moving checker)

Region J and boundary F follow the DAVIS definitions (binary at 0.5, boundary tolerance 0.008 x diagonal).
SAD and Grad are reported /1000 as in the matting literature; Grad uses Gaussian first-derivative
filters with sigma 1.4 (Rhemann et al.), so numbers are comparable across our runs, not to papers.
dtSSD here is RMS of (d pred/dt - d gt/dt) x 100 over all pixels: it is zero for a constant offset
and large for flicker, so it is motion-compensated by construction where GT exists. warp_err is the
no-GT stand-in: DIS optical flow, forward-backward occlusion check, mean |alpha_t - warp(alpha_t-1)|.
"""
import argparse, glob, json, os, sys
import numpy as np
import cv2

# Thresholds fixed before any model is run. "base" = GT binarised at 0.5 then feathered 1 px, i.e. what a
# perfect segmenter with no matting stage would deliver; the alpha stage must beat it where it claims to.
THRESHOLDS = {
    "J_mean_min": {"default": 0.95, "crossing": 0.90, "occlusion_reentry": 0.90},
    "F_mean_min": {"default": 0.90, "crossing": 0.85, "occlusion_reentry": 0.85},
    "J_frame_min": 0.50,             # any frame below this counts as a failure frame (identity loss / drop-out)
    "failure_frames_max": 2,         # per object per clip, i.e. re-entry must be recovered within 2 frames
    "band_SAD_vs_base_max": 0.70,    # alpha stage: band SAD must be <= 70% of the binary+feather baseline
    "band_grad_vs_base_max": 0.80,
    "dtSSD_vs_base_max": 1.10,       # alpha stage may not flicker >10% more than the baseline
    "skip_alpha_stage_if": "hard-edged subject: base already meets band_SAD within 10% of GT-based floor",
}


def read_alpha(path):
    a = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if a is None:
        raise FileNotFoundError(path)
    if a.ndim == 3:
        a = a[..., 3] if a.shape[2] == 4 else a[..., 0]  # RGBA -> alpha, else first channel
    return a.astype(np.float32) / (65535.0 if a.dtype == np.uint16 else 255.0)


def region_j(p, g):
    pb, gb = p > 0.5, g > 0.5
    u = np.logical_or(pb, gb).sum()
    return 1.0 if u == 0 else float(np.logical_and(pb, gb).sum() / u)


def _edges(b):
    b = b.astype(np.uint8)
    return (b - cv2.erode(b, np.ones((3, 3), np.uint8))).astype(bool)


def boundary_f(p, g, bound_th=0.008):
    pe, ge = _edges(p > 0.5), _edges(g > 0.5)
    if not pe.any() and not ge.any():
        return 1.0
    if not pe.any() or not ge.any():
        return 0.0
    r = max(1, int(np.ceil(bound_th * np.hypot(*p.shape))))
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    gd, pd = cv2.dilate(ge.astype(np.uint8), k).astype(bool), cv2.dilate(pe.astype(np.uint8), k).astype(bool)
    prec, rec = (pe & gd).sum() / pe.sum(), (ge & pd).sum() / ge.sum()
    return 0.0 if prec + rec == 0 else float(2 * prec * rec / (prec + rec))


def _gauss_grad_mag(a, sigma=1.4):
    r = int(np.ceil(3 * sigma))
    x = np.arange(-r, r + 1, dtype=np.float32)
    g = np.exp(-x ** 2 / (2 * sigma ** 2)); g /= g.sum()
    dg = -x / sigma ** 2 * g
    gx = cv2.sepFilter2D(a, cv2.CV_32F, dg, g)
    gy = cv2.sepFilter2D(a, cv2.CV_32F, g, dg)
    return np.sqrt(gx ** 2 + gy ** 2)


def band(g, r=10):
    # unknown region: where GT is fractional, plus r px around the GT 0.5 contour
    u = ((g > 0.002) & (g < 0.998)).astype(np.uint8) | _edges(g > 0.5).astype(np.uint8)
    return cv2.dilate(u, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))).astype(bool)


def frame_metrics(p, g):
    b = band(g)
    d = p - g
    return {"J": region_j(p, g), "F": boundary_f(p, g),
            "SAD": float(np.abs(d).sum() / 1000), "MSE": float((d ** 2).mean()),
            "Grad": float(((_gauss_grad_mag(p) - _gauss_grad_mag(g)) ** 2).sum() / 1000),
            "band_SAD": float(np.abs(d[b]).sum() / 1000),
            "band_grad": float(((_gauss_grad_mag(p) - _gauss_grad_mag(g))[b] ** 2).sum() / 1000)}


def dtssd(preds, gts):
    v = [np.sqrt((((p1 - p0) - (g1 - g0)) ** 2).mean()) * 100
         for p0, p1, g0, g1 in zip(preds, preds[1:], gts, gts[1:])]
    return float(np.mean(v)) if v else 0.0


def warp_err(rgbs, alphas):
    """No-GT temporal stability: mean |a_t - warp(a_{t-1})| on non-occluded pixels near the subject."""
    out = []
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)  # Farneback fails on flat subjects
    for i in range(1, len(rgbs)):
        g0, g1 = (cv2.cvtColor(x, cv2.COLOR_BGR2GRAY) for x in (rgbs[i - 1], rgbs[i]))
        fb = dis.calc(g1, g0, None)  # t -> t-1
        ff = dis.calc(g0, g1, None)  # t-1 -> t
        h, w = g1.shape
        gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
        mx, my = gx + fb[..., 0], gy + fb[..., 1]
        warped = cv2.remap(alphas[i - 1], mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        back = cv2.remap(ff, mx, my, cv2.INTER_LINEAR)
        ok = np.hypot(fb[..., 0] + back[..., 0], fb[..., 1] + back[..., 1]) < 1.0
        near = (alphas[i] > 0.01) | (warped > 0.01)
        m = ok & near
        out.append(float(np.abs(alphas[i] - warped)[m].mean()) if m.any() else 0.0)
    return float(np.mean(out)) if out else 0.0


def baseline(g):
    """Binary + 1 px feather: the no-matting reference."""
    return cv2.GaussianBlur((g > 0.5).astype(np.float32), (0, 0), 1.0)


def eval_object(preds, gts, scenario):
    fm = [frame_metrics(p, g) for p, g in zip(preds, gts)]
    bm = [frame_metrics(baseline(g), g) for g in gts]
    mean = lambda rows, k: float(np.mean([r[k] for r in rows]))
    res = {k: mean(fm, k) for k in fm[0]}
    res["dtSSD"] = dtssd(preds, gts)
    res["failure_frames"] = int(sum(r["J"] < THRESHOLDS["J_frame_min"] for r in fm))
    base = {k: mean(bm, k) for k in ("band_SAD", "band_grad")}
    base["dtSSD"] = dtssd([baseline(g) for g in gts], gts)
    res["base"] = base
    T = THRESHOLDS
    pick = lambda d: d.get(scenario, d["default"])
    checks = {
        "J": res["J"] >= pick(T["J_mean_min"]),
        "F": res["F"] >= pick(T["F_mean_min"]),
        "failure_frames": res["failure_frames"] <= T["failure_frames_max"],
        "band_SAD_vs_base": res["band_SAD"] <= T["band_SAD_vs_base_max"] * max(base["band_SAD"], 1e-9),
        "band_grad_vs_base": res["band_grad"] <= T["band_grad_vs_base_max"] * max(base["band_grad"], 1e-9),
        "dtSSD_vs_base": res["dtSSD"] <= T["dtSSD_vs_base_max"] * max(base["dtSSD"], 1e-9),
    }
    res["checks"] = checks
    res["segmentation_pass"] = checks["J"] and checks["F"] and checks["failure_frames"]
    res["alpha_pass"] = checks["band_SAD_vs_base"] and checks["band_grad_vs_base"] and checks["dtSSD_vs_base"]
    return res


def cmd_eval(gt_dir, pred_dir):
    meta = json.load(open(os.path.join(gt_dir, "meta.json")))
    report = {"scenario": meta["name"], "objects": {}}
    for k in range(meta["objects"]):
        gfiles = sorted(glob.glob(os.path.join(gt_dir, "alpha", f"obj{k}", "*.png")))
        pfiles = [os.path.join(pred_dir, "alpha", f"obj{k}", os.path.basename(f)) for f in gfiles]
        missing = [f for f in pfiles if not os.path.exists(f)]
        if missing:  # a missing frame is a sync bug, never silently skipped
            raise SystemExit(f"obj{k}: {len(missing)} predicted frames missing, first {missing[0]}")
        report["objects"][f"obj{k}"] = eval_object([read_alpha(f) for f in pfiles], [read_alpha(f) for f in gfiles], meta["name"])
    print(json.dumps(report, indent=1))
    return report


def cmd_qc(rgb_dir, alpha_dir, out_dir, every=8):
    os.makedirs(out_dir, exist_ok=True)
    for i, f in enumerate(sorted(glob.glob(os.path.join(rgb_dir, "*.png")))[::every]):
        img = cv2.imread(f).astype(np.float32) / 255
        a = read_alpha(os.path.join(alpha_dir, os.path.basename(f)))[..., None]
        h, w = a.shape[:2]
        yy, xx = np.mgrid[0:h, 0:w]
        chk = ((((xx + 16 * i) // 24 + yy // 24) % 2) * 0.6 + 0.2).astype(np.float32)[..., None].repeat(3, 2)
        tiles = [img * a + bg * (1 - a) for bg in (np.zeros_like(img), np.ones_like(img), chk)]
        tiles.append(np.repeat(a, 3, 2))
        sheet = np.vstack([np.hstack(tiles[:2]), np.hstack(tiles[2:])])
        cv2.imwrite(os.path.join(out_dir, "qc_" + os.path.basename(f)), (sheet * 255).clip(0, 255).astype(np.uint8))


def selftest():
    h, w, n = 180, 320, 12
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    gts, rgbs = [], []
    tex = cv2.resize(np.random.default_rng(1).random((24, 40)).astype(np.float32), (w + 8 * n, h), interpolation=cv2.INTER_CUBIC)
    for t in range(n):
        d = np.sqrt((xx - 80 - 8 * t) ** 2 + (yy - 90) ** 2) - 40
        g = np.clip(0.5 - d / 6, 0, 1)                       # soft 6 px edge
        g[(np.abs(yy - 50) < 1) & (np.abs(xx - 80 - 8 * t) < 30)] = 0.4  # a 'strand' of fractional alpha
        gts.append(g)
        bg = ((((xx + 3 * t) // 16 + yy // 16) % 2) * 0.5 + 0.25)[..., None].repeat(3, 2)
        fg = tex[:, 8 * n - 8 * t: 8 * n - 8 * t + w][..., None] * np.array([0.9, 0.5, 0.3])  # textured, moves with the disc
        rgbs.append(((g[..., None] * fg + (1 - g[..., None]) * bg) * 255).astype(np.uint8))

    perfect = eval_object(gts, gts, "selftest")
    assert perfect["J"] == 1.0 and perfect["F"] == 1.0, perfect
    assert perfect["SAD"] == 0 and perfect["MSE"] == 0 and perfect["Grad"] == 0 and perfect["dtSSD"] == 0
    assert perfect["alpha_pass"] and perfect["segmentation_pass"]

    k = np.ones((5, 5), np.uint8)
    dil = [cv2.dilate(g, k) for g in gts]                    # 2 px too fat
    r_dil = eval_object(dil, gts, "selftest")
    assert 0.80 < r_dil["J"] < 1.0 and r_dil["SAD"] > 0

    binar = [(g > 0.5).astype(np.float32) for g in gts]      # hard binary mask: right region, wrong alpha
    r_bin = eval_object(binar, gts, "selftest")
    assert r_bin["J"] > 0.97 and not r_bin["alpha_pass"], r_bin

    off = [np.clip(g + 0.05, 0, 1) for g in gts]             # constant offset: no flicker
    flick = [np.clip(g + (0.05 if t % 2 else -0.05), 0, 1) for t, g in enumerate(gts)]
    r_off, r_fl = eval_object(off, gts, "selftest"), eval_object(flick, gts, "selftest")
    assert r_off["dtSSD"] < 1.0 and r_fl["dtSSD"] > 5 * max(r_off["dtSSD"], 0.1), (r_off["dtSSD"], r_fl["dtSSD"])

    lost = [g if t < 6 else np.zeros_like(g) for t, g in enumerate(gts)]  # object dropped mid-clip
    r_lost = eval_object(lost, gts, "selftest")
    assert r_lost["failure_frames"] == 6 and not r_lost["segmentation_pass"]

    blur = [cv2.GaussianBlur(g, (0, 0), 3) for g in gts]     # over-soft edges: grad error must rise
    assert eval_object(blur, gts, "selftest")["Grad"] > r_dil["Grad"] * 0.1 > 0

    # warp_err has a floor (~0.05 here: soft edges resampled at 8 px/frame), so it is only used relatively
    strong = [np.clip(g + (0.15 if t % 2 else -0.15), 0, 1) for t, g in enumerate(gts)]
    we_gt, we_fl = warp_err(rgbs, gts), warp_err(rgbs, strong)
    assert we_fl > 1.5 * we_gt, (we_gt, we_fl)

    print(json.dumps({"perfect": {k: perfect[k] for k in ("J", "F", "SAD", "MSE", "Grad", "dtSSD")},
                      "dilated_2px": {k: round(r_dil[k], 4) for k in ("J", "F", "SAD", "band_SAD")},
                      "binary_vs_soft_gt": {"J": round(r_bin["J"], 4), "band_SAD": round(r_bin["band_SAD"], 4),
                                            "base_band_SAD": round(r_bin["base"]["band_SAD"], 4), "alpha_pass": r_bin["alpha_pass"]},
                      "dtSSD_offset_vs_flicker": [round(r_off["dtSSD"], 3), round(r_fl["dtSSD"], 3)],
                      "warp_err_gt_vs_flicker": [round(we_gt, 4), round(we_fl, 4)],
                      "lost_object_failure_frames": r_lost["failure_frames"]}, indent=1))
    print("SELFTEST OK")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("selftest")
    e = sp.add_parser("eval"); e.add_argument("--gt", required=True); e.add_argument("--pred", required=True)
    q = sp.add_parser("qc"); q.add_argument("--rgb", required=True); q.add_argument("--alpha", required=True); q.add_argument("--out", required=True)
    a = ap.parse_args()
    if a.cmd == "selftest":
        selftest()
    elif a.cmd == "eval":
        cmd_eval(a.gt, a.pred)
    else:
        cmd_qc(a.rgb, a.alpha, a.out)
    sys.exit(0)

"""Scores the matte as composited by After Effects: subject pixels in AE's rendered frame (anything that is not the flat
pink background) against the fixture's known alpha, per frame. Usage: matte_composite_check.py <renders dir> <fixture dir>"""
import sys, glob, os, re, json, cv2, numpy as np
rd, fx = sys.argv[1], sys.argv[2]; rows = []
for f in sorted(glob.glob(os.path.join(rd, "matte_comp_*.png")), key=lambda p: int(re.findall(r"(\d+)\.png$", p)[0])):
    n = int(re.findall(r"(\d+)\.png$", f)[0]); img = cv2.imread(f, cv2.IMREAD_COLOR).astype(np.float32)
    bg = np.array([0.6 * 255, 0.1 * 255, 0.9 * 255], np.float32)  # BGR of the solid [0.9, 0.1, 0.6]
    dist = np.linalg.norm(img - bg, axis=2); a_ae = np.clip(dist / np.linalg.norm(np.array([0.0, 0.0, 255.0]) * 0 + (np.array([54, 77, 229], np.float32) - bg)), 0, 1)  # 0..1 along BG -> disc colour
    gt = cv2.imread(sorted(glob.glob(os.path.join(fx, "alpha", "obj0", "*.png")))[n], cv2.IMREAD_UNCHANGED).astype(np.float32); gt = gt / (65535.0 if gt.max() > 255 else 255.0)
    if gt.ndim == 3: gt = gt[..., 0]
    m_ae, m_gt = a_ae > 0.5, gt > 0.5; inter, union = (m_ae & m_gt).sum(), (m_ae | m_gt).sum()
    ys, xs = np.nonzero(m_ae); ys2, xs2 = np.nonzero(m_gt)
    rows.append({"frame": n, "iou": round(float(inter / max(union, 1)), 4), "centre_offset_px": round(float(np.hypot(xs.mean() - xs2.mean(), ys.mean() - ys2.mean())), 2) if len(xs) and len(xs2) else None, "outside_leak_px": int((m_ae & (gt < 0.02)).sum())})
print(json.dumps({"frames": rows, "min_iou": min(r["iou"] for r in rows), "max_centre_offset_px": max(r["centre_offset_px"] for r in rows)}, indent=1))

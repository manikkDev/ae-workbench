"""retime_source.py - synthetic 60 fps truth + 30 fps input for a withheld-frame retime test.

  python retime_source.py [--out retime_src]

Writes out/truth_60/0000.png.. (180 frames, 60 fps), out/input_30/0000.png.. (the even truth frames
only, to be interpreted as 30 fps), and out/manifest.json with per-frame tags. Odd truth frames are
withheld: an interpolator (AE Frame Mix / Pixel Motion / Timewarp / Twixtor) rebuilds them from the
30 fps input in a 60 fps comp and retime_score.py compares them to truth.
Deterministic: fixed seeds, pure numpy/OpenCV drawing, PNG output.
"""
import argparse, json, os
import numpy as np
import cv2

W, H, N, CUT, FLASH = 640, 360, 180, 91, 70  # CUT is odd -> the first frame of shot B is withheld


def texture(seed, w, h):
    r = np.random.default_rng(seed)
    t = cv2.GaussianBlur(r.random((h, w)).astype(np.float32), (0, 0), 2)
    t = (t - t.min()) / (np.ptp(t) + 1e-6)
    return np.stack([t * 170 + 50, t * 90 + 80, 220 - t * 150], -1).astype(np.uint8)


BG_A, BG_B = texture(1, W + 2 * N + 8, H), texture(2, W + 12 * N + 8, H)


def frame(k):
    tags = []
    if k < CUT:
        f = BG_A[:, 2 * k:2 * k + W].copy()  # slow pan, 2 px/frame
        # thin line spinning 3 deg/frame (1 px wide)
        a = np.deg2rad(3 * k); c = (500, 90)
        cv2.line(f, (int(c[0] - 70 * np.cos(a)), int(c[1] - 70 * np.sin(a))),
                 (int(c[0] + 70 * np.cos(a)), int(c[1] + 70 * np.sin(a))), (255, 255, 255), 1, cv2.LINE_AA)
        tags.append("thin_line")
        # fast crossing: two discs at +/-26 px/frame crossing near frame 40
        if 25 <= k <= 55:
            x1, x2 = 100 + 26 * (k - 25), 540 - 26 * (k - 25)
            cv2.circle(f, (x1, 200), 30, (20, 220, 20), -1, cv2.LINE_AA)
            cv2.circle(f, (x2, 215), 30, (220, 20, 200), -1, cv2.LINE_AA)
            tags.append("fast_crossing")
        # disocclusion: foreground slab sliding right 9 px/frame, revealing textured BG
        if 58 <= k < CUT:
            x = 40 + 9 * (k - 58)
            cv2.rectangle(f, (x, 230), (x + 160, 340), (40, 40, 40), -1)
            cv2.rectangle(f, (x + 10, 240), (x + 150, 330), (200, 180, 60), 2)
            tags.append("disocclusion")
        if k == FLASH:
            f = np.clip(f.astype(np.int16) + 120, 0, 255).astype(np.uint8)
            tags.append("flash")
        if k in (FLASH - 1, FLASH + 1):
            tags.append("adjacent_flash")
        if k in (55, 57):  # discs vanish after 55, slab appears at 58: content pops between inputs
            tags.append("pop_on_off")
    else:
        j = k - CUT
        f = BG_B[:, 12 * j:12 * j + W].copy()  # fast pan, 12 px/frame
        a = np.deg2rad(-5 * j)
        for r0 in (40, 80, 120):  # thin concentric spokes
            cv2.line(f, (320, 180), (int(320 + r0 * np.cos(a + r0)), int(180 + r0 * np.sin(a + r0))), (10, 10, 10), 1, cv2.LINE_AA)
        tags += ["fast_pan", "thin_line"]
    if k == CUT:
        tags.append("shot_boundary")
    return f, tags


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "retime_src"))
    out = ap.parse_args().out
    for d in ("truth_60", "input_30"):
        os.makedirs(os.path.join(out, d), exist_ok=True)
    tags = {}
    for k in range(N):
        f, t = frame(k)
        tags[k] = t + (["withheld"] if k % 2 else ["passthrough"])
        cv2.imwrite(os.path.join(out, "truth_60", f"{k:04d}.png"), f)
        if k % 2 == 0:
            cv2.imwrite(os.path.join(out, "input_30", f"{k // 2:04d}.png"), f)
    man = {"width": W, "height": H, "truth_fps": 60, "input_fps": 30, "frames": N, "cut_at": CUT,
           "flash_at": FLASH, "note": "input_30 frame j == truth frame 2j; odd truth frames are withheld",
           "tags": {str(k): v for k, v in tags.items()}}
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(man, fh, indent=1)
    print("wrote", N, "truth frames and", N // 2, "input frames to", out)


if __name__ == "__main__":
    main()

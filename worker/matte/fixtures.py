"""Known-alpha synthetic clips for the matte evaluation (numpy + opencv only).

Each scenario writes:
  <out>/<name>/rgb/00000.png            8-bit composite (what the model sees)
  <out>/<name>/alpha/obj<k>/00000.png   16-bit VISIBLE ground-truth alpha per target object
  <out>/<name>/meta.json                fps, size, objects, auto prompts (box + point on the first
                                        visible frame of each object, and on re-entry frames)
  <out>/<name>/source.mp4               optional H.264 copy if ffmpeg is on PATH (pipeline input)

The composite obeys I = a*F + (1-a)*B exactly before 8-bit quantisation: motion blur is the mean
of SUB sub-frame coverages with a background that is static inside one frame.

usage: python fixtures.py --out D:/tmp/matte-fixtures [--w 1920 --h 1080 --frames 48]
"""
import argparse, json, math, os, shutil, subprocess
import numpy as np
import cv2

SUB = 24  # sub-frames per frame for motion blur (12 showed visible stepping at 64 px/frame)
SS = 4    # supersampling for thin strands


def smooth_noise(h, w, rng, cells=12):
    small = rng.random((cells, int(cells * w / h) + 1, 3)).astype(np.float32)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC).clip(0, 1)


def background(h, w, t, tex):
    # textured background that pans and carries a checker, so "moving background" is covered
    th, tw = tex.shape[:2]
    dx, dy = int(3 * t) % (tw - w), int(1.5 * t) % (th - h)
    bg = tex[dy:dy + h, dx:dx + w].copy()
    yy, xx = np.mgrid[0:h, 0:w]
    chk = (((xx + 2 * t) // 48 + yy // 48) % 2).astype(np.float32)[..., None]
    return (0.75 * bg + 0.25 * chk).astype(np.float32)


def disc(h, w, cx, cy, r, soft):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) - r
    return np.clip(0.5 - d / max(soft, 1.0), 0, 1)  # soft = edge ramp width in px (1 = AA hard edge)


def rect(h, w, cx, cy, rw, rh, ang):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    c, s = math.cos(ang), math.sin(ang)
    u = (xx - cx) * c + (yy - cy) * s
    v = -(xx - cx) * s + (yy - cy) * c
    d = np.maximum(np.abs(u) - rw / 2, np.abs(v) - rh / 2)
    return np.clip(0.5 - d, 0, 1)


def strands(h, w, cx, cy, t, n=14, length=0.22, opacity=0.7):
    # hair-like 1-2 px wavy strands drawn at SSx then area-downsampled -> fractional coverage
    H, W = h * SS, w * SS
    cov = np.zeros((H, W), np.uint8)
    L = length * h
    for i in range(n):
        ang = -math.pi / 2 + (i - n / 2) * 0.09
        pts = []
        for k in range(40):
            s = k / 39
            wob = 6 * math.sin(6 * s + 0.4 * t + i)
            x = cx + math.cos(ang) * L * s + math.cos(ang + math.pi / 2) * wob
            y = cy + math.sin(ang) * L * s + math.sin(ang + math.pi / 2) * wob
            pts.append((int(x * SS), int(y * SS)))
        cv2.polylines(cov, [np.array(pts, np.int32)], False, 255, thickness=max(1, SS * (1 + i % 2) // 1), lineType=cv2.LINE_AA)
    a = cv2.resize(cov.astype(np.float32) / 255, (w, h), interpolation=cv2.INTER_AREA)
    return np.clip(a * opacity, 0, 1)


def over(fg_rgb, a, under_rgb):
    return fg_rgb * a[..., None] + under_rgb * (1 - a[..., None])


# Each scenario: f(t, s) -> list of (alpha, rgb_colour) for target objects bottom-to-top, plus an
# optional non-target occluder (alpha, rgb) drawn on top of everything. t is fractional frame time.
def scen_soft_disc(h, w, n):
    def f(t):
        cx = w * (0.2 + 0.6 * t / n); cy = h * (0.5 + 0.2 * math.sin(t / 6))
        return [(disc(h, w, cx, cy, 0.14 * h, soft=0.03 * h), (0.9, 0.3, 0.2))], None
    return f


def scen_motion_blur(h, w, n):
    def f(t):
        cx = w * (0.1 + 0.8 * t / n); cy = h * 0.5
        return [(rect(h, w, cx, cy, 0.25 * h, 0.12 * h, 0.35 * t), (0.2, 0.8, 0.3))], None
    return f


def scen_semi_transparent(h, w, n):
    def f(t):
        cx = w * (0.3 + 0.4 * t / n); cy = h * 0.6
        body = 0.6 * disc(h, w, cx, cy, 0.12 * h, soft=0.01 * h)  # 60% glass-like body (stays >0.5 so J is defined)
        hair = strands(h, w, cx, cy - 0.1 * h, t)
        a = 1 - (1 - body) * (1 - hair)
        return [(a, (0.95, 0.85, 0.6))], None
    return f


def scen_crossing(h, w, n):
    def f(t):
        p = t / n
        a = disc(h, w, w * (0.15 + 0.7 * p), h * 0.5, 0.12 * h, soft=2)
        b = disc(h, w, w * (0.85 - 0.7 * p), h * 0.5 + 0.05 * h, 0.12 * h, soft=2)
        # deliberately similar colours: identity must come from memory, not colour
        return [(a, (0.8, 0.4, 0.3)), (b, (0.75, 0.42, 0.33))], None
    return f


def scen_occlusion_reentry(h, w, n):
    def f(t):
        p = t / n
        cx = w * (-0.15 + 1.6 * p) if p < 0.5 else w * (1.15 - 1.6 * (p - 0.5))  # exits right, re-enters
        obj = disc(h, w, cx, h * 0.5, 0.11 * h, soft=3)
        occ = rect(h, w, w * 0.45, h * 0.5, 0.08 * w, 1.2 * h, 0.0)  # static pillar in front
        return [(obj, (0.3, 0.5, 0.9))], (occ, (0.15, 0.15, 0.15))
    return f


SCENARIOS = {
    "soft_disc": (scen_soft_disc, False),
    "motion_blur": (scen_motion_blur, True),
    "semi_transparent": (scen_semi_transparent, False),
    "crossing": (scen_crossing, False),
    "occlusion_reentry": (scen_occlusion_reentry, True),
}


def render_frame(fn, t, h, w, bg, blur):
    subs = [t + (k + 0.5) / SUB - 0.5 for k in range(SUB)] if blur else [t]
    rgb = np.zeros((h, w, 3), np.float32)
    vis = None
    for st in subs:
        objs, occ = fn(st)
        img = bg.copy()
        v = []
        for a, col in objs:  # bottom to top; visible alpha of lower objects shrinks under upper ones
            v = [vi * (1 - a) for vi in v] + [a.copy()]
            img = over(np.array(col, np.float32), a, img)
        if occ is not None:
            v = [vi * (1 - occ[0]) for vi in v]
            img = over(np.array(occ[1], np.float32), occ[0], img)
        rgb += img / len(subs)
        vis = v if vis is None else [x + y for x, y in zip(vis, v)]
    return rgb, [x / len(subs) for x in vis]


def prompt_from_alpha(a):
    m = a > 0.5
    if m.sum() < 20:
        return None
    ys, xs = np.nonzero(m)
    d = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5)
    py, px = np.unravel_index(np.argmax(d), d.shape)  # most interior point, not the centroid
    return {"box_xyxy": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())], "point_xy": [int(px), int(py)]}


def make(name, out, w, h, n, fps, seed):
    builder, blur = SCENARIOS[name]
    fn = builder(h, w, n)
    rng = np.random.default_rng(seed)
    tex = smooth_noise(h + 200, w + 400, rng)
    d = os.path.join(out, name)
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(os.path.join(d, "rgb"))
    prompts, was_visible = {}, {}
    for t in range(n):
        rgb, vis = render_frame(fn, float(t), h, w, background(h, w, t, tex), blur)
        cv2.imwrite(os.path.join(d, "rgb", f"{t:05d}.png"), (rgb[..., ::-1].clip(0, 1) * 255 + 0.5).astype(np.uint8))
        for k, a in enumerate(vis):
            od = os.path.join(d, "alpha", f"obj{k}")
            os.makedirs(od, exist_ok=True)
            cv2.imwrite(os.path.join(od, f"{t:05d}.png"), (a.clip(0, 1) * 65535 + 0.5).astype(np.uint16))
            p = prompt_from_alpha(a)
            if p and not was_visible.get(k):  # first appearance or re-entry -> a prompt the harness may use
                prompts.setdefault(str(t), {})[str(k)] = p
            was_visible[k] = p is not None
    meta = {"name": name, "width": w, "height": h, "frames": n, "fps": fps, "objects": len(vis),
            "motion_blur_subframes": SUB if blur else 1, "alpha_bit_depth": 16, "prompts": prompts}
    with open(os.path.join(d, "meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    if shutil.which("ffmpeg"):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", str(fps), "-i", os.path.join(d, "rgb", "%05d.png"),
                        "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", os.path.join(d, "source.mp4")], check=True)
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--w", type=int, default=960)
    ap.add_argument("--h", type=int, default=540)
    ap.add_argument("--frames", type=int, default=48)
    ap.add_argument("--fps", type=float, default=24.0)
    ap.add_argument("--only", nargs="*", default=list(SCENARIOS))
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    for name in a.only:
        print("wrote", make(name, a.out, a.w, a.h, a.frames, a.fps, a.seed))


if __name__ == "__main__":
    main()

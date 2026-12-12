"""fixtures.py - deterministic synthetic cadence fixtures + exact-detection check.

  python fixtures.py gen   [--dir fixtures]   # writes <name>.mkv/.mp4 + truth.json
  python fixtures.py check [--dir fixtures]   # runs cadence.analyze on each, compares to truth

Frames are drawn with numpy/OpenCV from fixed seeds and piped to ffmpeg (single-threaded encoders,
so the bytes are reproducible). Lossless FFV1 except the compressed near-duplicate fixture (x264).
"""
import argparse, json, os, subprocess, sys
import numpy as np
import cv2

W, H, FPS = 640, 360, 30
SEED_OFF = 0  # --seed: shifts every random seed to build a held-out validation set
HERE = os.path.dirname(os.path.abspath(__file__))


def texture(seed, w, h):
    r = np.random.default_rng(seed + SEED_OFF)
    t = cv2.GaussianBlur(r.random((h, w)).astype(np.float32), (0, 0), 3)
    t = (t - t.min()) / (np.ptp(t) + 1e-6)
    base = np.stack([t * 180 + 40, t * 120 + 60, 200 - t * 120], -1)
    return base.astype(np.uint8)


def objects(img, n, seed, k):
    """Independent moving objects (non-rigid motion) at time step k."""
    r = np.random.default_rng(seed + SEED_OFF)
    for j in range(n):
        x0, y0 = r.uniform(60, W - 60), r.uniform(60, H - 60)
        vx, vy, rad = r.uniform(-9, 9), r.uniform(-7, 7), int(r.uniform(18, 40))
        col = tuple(int(c) for c in r.integers(0, 255, 3))
        x = int(abs((x0 + vx * k) % (2 * W) - W) * 0.85 + 40)
        y = int(abs((y0 + vy * k) % (2 * H) - H) * 0.8 + 30)
        cv2.circle(img, (x % W, y % H), rad, col, -1, cv2.LINE_AA)
    return img


def motion_frame(k, seed=1, nobj=6):
    return objects(texture(seed, W, H).copy(), nobj, seed + 100, k)


def encode(path, frames, rate=FPS, codec=("-c:v", "ffv1", "-pix_fmt", "yuv420p"), vf=None):
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}",
           "-r", str(rate), "-i", "-", "-threads", "1"]
    if vf:
        cmd += ["-vf", vf, "-fps_mode", "passthrough", "-enc_time_base:v", "1:1000"]  # keep VFR pts exact
    bitexact = ["-fflags", "+bitexact", "-flags:v", "+bitexact", "-map_metadata", "-1"]  # no random UIDs/dates
    p = subprocess.Popen(cmd + list(codec) + bitexact + [path], stdin=subprocess.PIPE)
    for f in frames:
        p.stdin.write(np.ascontiguousarray(f, np.uint8).tobytes())
    p.stdin.close()
    if p.wait():
        raise RuntimeError("ffmpeg failed for " + path)


def gen(d):
    os.makedirs(d, exist_ok=True)
    truth = {}

    # 1 static shot: one image for 48 frames
    img = motion_frame(0)
    encode(os.path.join(d, "static.mkv"), [img] * 48)
    truth["static.mkv"] = dict(cuts=[], flashes=[], repeats=list(range(1, 48)), held=[], cadence=["still"],
                               automatic_changes=0, all_protected=True)

    # 2 held drawings on twos under a camera pan (BG pans 8 px/frame, character redrawn every 2 frames)
    bg = texture(7, W + 8 * 60, H)
    fr = []
    for k in range(60):
        f = bg[:, 8 * k:8 * k + W].copy()
        dk = k // 2  # drawing number
        cx, cy = 320 + int(40 * np.sin(dk * 0.9)), 200 + int(25 * np.cos(dk * 1.3))
        cv2.ellipse(f, (cx, cy), (50, 80), dk * 17, 0, 360, (30, 30, 220), -1, cv2.LINE_AA)
        cv2.circle(f, (cx + int(30 * np.cos(dk)), cy - 90), 28, (240, 220, 200), -1, cv2.LINE_AA)
        fr.append(f)
    encode(os.path.join(d, "anime_twos_pan.mkv"), fr, rate=24)
    truth["anime_twos_pan.mkv"] = dict(cuts=[], flashes=[], repeats=[], held=list(range(1, 60, 2)),
                                       drawing_cadence="on_twos_under_camera_move", automatic_changes=0)

    # 3 on threes, static camera (exact holds)
    fr = [motion_frame(k // 3, seed=3) for k in range(60)]
    encode(os.path.join(d, "anime_threes.mkv"), fr, rate=24)
    truth["anime_threes.mkv"] = dict(cuts=[], flashes=[], repeats=[k for k in range(60) if k % 3], held=[],
                                     cadence=["on_threes"], automatic_changes=0)

    # 4 24 -> 60 pulldown: 24 unique frames, repeated 3,2,3,2,... (60 frames = 1 s)
    fr, rep, k = [], [], 0
    for u in range(24):
        for c in range(3 if u % 2 == 0 else 2):
            fr.append(motion_frame(u, seed=4))
            if c:
                rep.append(len(fr) - 1)
    encode(os.path.join(d, "pulldown_24_60.mkv"), fr, rate=60)
    truth["pulldown_24_60.mkv"] = dict(cuts=[], flashes=[], repeats=rep, held=[], cadence=["pulldown_3_2"],
                                       automatic_changes=len(rep))

    # 5 VFR: 20 frames at 30 fps, 20 at 20 fps, 20 at 30 fps
    fr = [motion_frame(k, seed=5) for k in range(60)]
    expr = "settb=1/1000,setpts='if(lt(N,20),N/30,if(lt(N,40),20/30+(N-20)/20,20/30+1+(N-40)/30))/TB'"
    encode(os.path.join(d, "vfr.mkv"), fr, vf=expr)
    truth["vfr.mkv"] = dict(cuts=[], flashes=[], repeats=[], held=[], cadence=["motion"], vfr=True,
                            vfr_irregular=list(range(21, 41)),
                            automatic_changes=0)

    # 6 hard cuts at 20 and 45 (three different scenes)
    fr = [motion_frame(k, seed=11) for k in range(20)]
    fr += [255 - motion_frame(k, seed=12, nobj=3) // 2 for k in range(25)]
    fr += [motion_frame(k, seed=13)[:, :, ::-1] // 3 for k in range(25)]
    encode(os.path.join(d, "cuts.mkv"), fr)
    truth["cuts.mkv"] = dict(cuts=[20, 45], flashes=[], repeats=[], held=[], cadence=["motion"] * 3,
                             automatic_changes=0)

    # 7 single-frame flash at 30
    fr = [motion_frame(k, seed=21) for k in range(60)]
    fr[30] = np.clip(fr[30].astype(np.int16) + 110, 0, 255).astype(np.uint8)
    encode(os.path.join(d, "flash.mkv"), fr)
    truth["flash.mkv"] = dict(cuts=[], flashes=[[30]], repeats=[], held=[], cadence=["motion"],
                              automatic_changes=0)

    # 8 burned-in caption (static) over non-rigid motion
    fr = []
    for k in range(60):
        f = motion_frame(k, seed=31)
        cv2.rectangle(f, (60, 290), (580, 345), (0, 0, 0), -1)
        cv2.putText(f, "BURNED-IN CAPTION TEXT", (80, 330), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 255), 3, cv2.LINE_AA)
        fr.append(f)
    encode(os.path.join(d, "caption.mkv"), fr)
    truth["caption.mkv"] = dict(cuts=[], flashes=[], repeats=[], held=[], cadence=["motion"], automatic_changes=0)

    # 9 heavily compressed near-duplicates: grainy motion, known duplicated frames, fresh light noise per frame
    dups = [9, 10, 23, 37, 38, 51]
    r = np.random.default_rng(41 + SEED_OFF)
    fr, k = [], 0
    for i in range(60):
        if i not in dups:
            k += 1
        f = motion_frame(k, seed=41).astype(np.int16)
        f += np.random.default_rng(1000 + k + SEED_OFF).integers(-12, 13, f.shape, dtype=np.int16)  # grain tied to the drawing
        f += r.integers(-2, 3, f.shape, dtype=np.int16)                                     # fresh per-frame noise
        fr.append(np.clip(f, 0, 255).astype(np.uint8))
    encode(os.path.join(d, "compressed_dups.mp4"), fr,
           codec=("-c:v", "libx264", "-preset", "medium", "-crf", "38", "-g", "12", "-pix_fmt", "yuv420p"))
    truth["compressed_dups.mp4"] = dict(cuts=[], flashes=[], repeats=dups, held=[], cadence=["motion"],
                                        automatic_changes=0)

    # 10 editorial freeze: motion 0-19, frame 19 frozen through 35, motion resumes at 36
    fr = [motion_frame(min(k, 19) if k <= 35 else k - 16, seed=51) for k in range(60)]
    encode(os.path.join(d, "freeze.mkv"), fr)
    truth["freeze.mkv"] = dict(cuts=[], flashes=[], repeats=list(range(20, 36)), held=[], cadence=["motion"],
                               freezes=[[19, 35]], automatic_changes=0)

    with open(os.path.join(d, "truth.json"), "w") as fh:
        json.dump(truth, fh, indent=1)
    print("wrote", len(truth), "fixtures to", d)


# ---- duplicate-frame remover fixtures (cadence.py --dedupe). H.264 MP4 so After Effects 2020 can import them too.
DEDUPE_DIR = os.path.join(HERE, "..", "..", "fixtures", "generated", "media", "dedupe")
IRREGULAR = [1, 3, 2, 1, 4, 2, 5, 1, 1, 3, 2, 6, 1, 2, 3, 1, 4, 2, 1, 2]  # hold lengths (sum 47)
H264 = ("-c:v", "libx264", "-preset", "medium", "-crf", "16", "-g", "30", "-pix_fmt", "yuv420p")


def drift_frame(k, dx):
    """Drawing k of a scene that sits on a background sub-pixel-shifted by dx (tiny camera drift)."""
    big = texture(61, W + 160, H + 40)
    f = cv2.warpAffine(big, np.float32([[1, 0, -80 + dx], [0, 1, -20]]), (W, H), flags=cv2.INTER_LINEAR)
    return objects(f, 5, 161, k)


def gen_dedupe(d=DEDUPE_DIR):
    os.makedirs(d, exist_ok=True)
    truth = {}

    def starts(lengths):
        out, s = [], 0
        for n in lengths:
            out.append(s); s += n
        return out

    fr = [motion_frame(k // 2, seed=71) for k in range(60)]
    encode(os.path.join(d, "twos.mp4"), fr, codec=H264)
    truth["twos.mp4"] = dict(frames=60, keep=list(range(0, 60, 2)))
    fr = [motion_frame(k // 3, seed=72) for k in range(60)]
    encode(os.path.join(d, "threes.mp4"), fr, codec=H264)
    truth["threes.mp4"] = dict(frames=60, keep=list(range(0, 60, 3)))
    fr = [motion_frame(j, seed=73) for j, n in enumerate(IRREGULAR) for _ in range(n)]
    encode(os.path.join(d, "irregular.mp4"), fr, codec=H264)
    truth["irregular.mp4"] = dict(frames=sum(IRREGULAR), keep=starts(IRREGULAR))
    fr = [motion_frame(k, seed=74) for k in range(45)]
    encode(os.path.join(d, "motion.mp4"), fr, codec=H264)
    truth["motion.mp4"] = dict(frames=45, keep=list(range(45)))
    # drawings on twos while the camera drifts 1 px (source) every frame: held frames differ only by the drift
    fr = [drift_frame(3 * (k // 2), 1.0 * k - 30) for k in range(60)]  # objects step 3 per drawing: clearly new drawings
    encode(os.path.join(d, "drift_twos.mp4"), fr, codec=H264)
    truth["drift_twos.mp4"] = dict(frames=60, keep=list(range(0, 60, 2)), keep_small_motion=list(range(60)))
    # plain 10 s motion clip for the speed-ramp tests in harness/tests/v3_retime.jsx (not a dedupe case)
    encode(os.path.join(d, "ramp_10s.mp4"), [motion_frame(k, seed=75) for k in range(300)], codec=H264)
    with open(os.path.join(d, "truth.json"), "w") as fh:
        json.dump(truth, fh, indent=1)
    return truth


def check_dedupe(d=DEDUPE_DIR):
    import cadence
    if not os.path.exists(os.path.join(d, "truth.json")):
        gen_dedupe(d)
    truth = json.load(open(os.path.join(d, "truth.json")))
    fails = 0
    for name, t in truth.items():
        for acc in ("low", "medium", "high"):
            for fast in (False, True):
                for sm in (False, True):
                    want = t.get("keep_small_motion", t["keep"]) if sm else t["keep"]
                    rep = cadence.dedupe(os.path.join(d, name), acc, sm, fast)
                    ok = rep["keep"] == want and rep["frames_decoded"] == t["frames"]
                    fails += not ok
                    if not ok:
                        print(f"FAIL dedupe {name} accuracy={acc} fast={fast} small_motion={sm}: want {len(want)} unique "
                              f"got {rep['unique']}; diffs {rep['diffs']}")
    print(f"dedupe: {len(truth)} clips x 12 settings, {fails} failed")
    return fails


def check(d):
    sys.path.insert(0, HERE)
    import cadence
    truth = json.load(open(os.path.join(d, "truth.json")))
    fails = 0
    for name, t in truth.items():
        rep = cadence.analyze(os.path.join(d, name))
        s = rep["summary"]
        got = {
            "cuts": rep["cuts"], "flashes": rep["flashes"],
            "repeats": sorted(s["exact_repeats"] + s["near_duplicates"]),
            "held": s["held_under_camera_move"], "automatic_changes": s["automatic_changes"],
        }
        errs = [f"{k}: want {t[k]} got {got[k]}" for k in got if k in t and t[k] != got[k]]
        if "cadence" in t and [x["frame_cadence"] for x in rep["shots"]] != t["cadence"]:
            errs.append(f"cadence: want {t['cadence']} got {[x['frame_cadence'] for x in rep['shots']]}")
        if "drawing_cadence" in t and rep["shots"][0].get("drawing_cadence") != t["drawing_cadence"]:
            errs.append(f"drawing_cadence: want {t['drawing_cadence']} got {rep['shots'][0].get('drawing_cadence')}")
        if "vfr" in t and rep["vfr"]["is_vfr"] != t["vfr"]:
            errs.append(f"vfr: want {t['vfr']} got {rep['vfr']}")
        if "vfr_irregular" in t and rep["vfr"]["irregular_at"] != t["vfr_irregular"]:
            errs.append(f"vfr_irregular: want {t['vfr_irregular']} got {rep['vfr']['irregular_at']}")
        if t.get("vfr") is None and rep["vfr"]["is_vfr"]:
            errs.append("unexpected VFR")
        if "freezes" in t and [f for sh in rep["shots"] for f in sh["editorial_freezes"]] != t["freezes"]:
            errs.append(f"freezes: want {t['freezes']} got {[sh['editorial_freezes'] for sh in rep['shots']]}")
        # Intentional holds must never get an automatic change.
        bad = [f["i"] for f in rep["frames"] if f["protected"] and f["auto"]]
        if bad:
            errs.append(f"automatic change on protected frames {bad}")
        if t.get("all_protected") and len(s["protected"]) != rep["frames_decoded"]:
            errs.append("not all frames protected")
        fails += bool(errs)
        print(("FAIL " if errs else "ok   ") + f"{name:22s} frames={rep['frames_decoded']} "
              f"exact={len(s['exact_repeats'])} near={len(s['near_duplicates'])} held={len(s['held_under_camera_move'])} "
              f"cuts={rep['cuts']} flashes={rep['flashes']} cadence={[x['frame_cadence'] for x in rep['shots']]} "
              f"auto={s['automatic_changes']} protected={len(s['protected'])}")
        for e in errs:
            print("     ", e)
    dfails = check_dedupe()
    print(f"\n{len(truth) - fails}/{len(truth)} fixtures exact, dedupe {'ok' if not dfails else str(dfails) + ' failed'}")
    return fails + dfails


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["gen", "check"])
    ap.add_argument("--dir", default=os.path.join(HERE, "fixtures"))
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    SEED_OFF = a.seed
    sys.exit(gen(a.dir) if a.cmd == "gen" else (1 if check(a.dir) else 0))

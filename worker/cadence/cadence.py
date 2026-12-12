"""cadence.py - classify repeated decoded frames / cadence in a video. Read-only: never writes media.

Usage:  python cadence.py INPUT [--out report.json] [--width 160]

Two decodes run in one ffmpeg process: full-res framemd5 (exact repeats) and a reduced-res gray
rawvideo pipe (similarity, motion, luma). Only the previous frame is held in memory; per-frame
stats are scalars plus a 32-bin histogram. Presentation timestamps come from ffprobe packets.

Link between frame i-1 and i (one per frame, frame 0 has none):
  E exact repeat (full-res md5 equal)        N compression near-duplicate (every block tiny)
  H held drawing under camera move (every block explained by either no change or the global shift)
  M change   C hard cut   F flash frame (and the frame after it)
Frame-level groups join E/N links (repeated decoded frames); drawing-level groups also join H.
Only frame-level repeats ever get an action; intentional holds are protected by default.
"""
import argparse, json, math, os, subprocess, sys, tempfile
import numpy as np
import cv2

# Thresholds fixed before any fixture was evaluated (gray 0-255 units at analysis resolution).
T = {
    "block": 8,                  # block size (px) for local difference maps
    "near_dup_block_max": 4.0,   # max block mean |diff| for a compression near-duplicate
    "held_block_max": 6.0,       # max over blocks of min(raw, motion-compensated) diff -> held drawing
    "min_cam_shift_px": 0.5,     # global shift needed before calling a link H
    "cut_hist": 0.30,            # half-L1 distance of 32-bin luma histograms
    "cut_mad": 12.0,             # mean |diff| that must accompany a histogram jump
    "flash_luma": 20.0,          # mean-luma rise over both neighbours for a flash
    "flash_return_hist": 0.25,   # frames either side of a flash must match each other this well
    "max_flash_len": 2,
    "vfr_rel": 0.10,             # pts delta off the median by more than this -> VFR
    "still_min_frames": 6,
    "freeze_min_frames": 8, "freeze_ratio": 4.0,
    "cadence_min_groups": 4, "cadence_frac": 0.8,
    "auto_conf": 0.9,            # only proposals at or above this are automatic
    # Revision 2 (added after fixture run 1 failed 2/10; see docs/research/d-keyframes-cadence-retime.md):
    "near_dup_rel": 0.35,        # in a moving shot, a near-dup must also be < this x the shot's p75 block_max
    "cam_move_min_frac": 0.5,    # H needs >= this fraction of blocks changed (a camera move shifts most of frame)
}


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height,r_frame_rate,avg_frame_rate,time_base,codec_name:packet=pts_time",
                          "-of", "json", path], capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    st = j["streams"][0]
    pts = sorted(float(p["pts_time"]) for p in j.get("packets", []) if p.get("pts_time") not in (None, "N/A"))
    return st, pts


def rate(s):
    n, d = s.split("/")
    return float(n) / float(d) if float(d) else 0.0


def decode(path, w, h, md5=True):
    """Yield (gray_frame_float32, md5) per decoded frame in presentation order. md5=False (fast mode) skips the
    full-resolution checksum decode and yields an empty md5 list at the end."""
    with tempfile.TemporaryDirectory() as td:
        md5f, errf = os.path.join(td, "md5.txt"), os.path.join(td, "err.txt")
        with open(errf, "wb") as err:
            md5_out = ["-map", "0:v:0", "-fps_mode", "passthrough", "-f", "framemd5", md5f] if md5 else []
            p = subprocess.Popen(["ffmpeg", "-v", "error", "-nostdin", "-i", path] + md5_out +
                                 ["-map", "0:v:0", "-fps_mode", "passthrough",
                                  "-vf", f"scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "pipe:1"],
                                 stdout=subprocess.PIPE, stderr=err)
            frames, size = [], w * h
            while True:
                buf = p.stdout.read(size)
                if len(buf) < size:
                    break
                frames.append(np.frombuffer(buf, np.uint8).reshape(h, w).astype(np.float32))
                if len(frames) == 2:  # bounded: hand frames out as soon as the next one exists
                    yield frames.pop(0)
            p.wait()
        if p.returncode != 0:
            raise RuntimeError("ffmpeg failed: " + open(errf, encoding="utf8", errors="replace").read()[-2000:])
        md5s = [ln.rsplit(",", 1)[1].strip() for ln in open(md5f) if ln.strip() and not ln.startswith("#")] if md5 else []
        for f in frames:
            yield f
        yield md5s  # sentinel: md5 list arrives last (file complete only after ffmpeg exits)


def block_mean(d, b):
    h, w = d.shape[0] // b * b, d.shape[1] // b * b
    return d[:h, :w].reshape(h // b, b, w // b, b).mean(axis=(1, 3))


def hist(g):
    hh = np.histogram(g, bins=32, range=(0, 256))[0].astype(np.float32)
    return hh / max(hh.sum(), 1)


def shift_candidates(a, c, k=4):
    """Top-k translations of c relative to a from the phase-correlation surface.
    One frame can hold two motions (static held cel + panning BG); cv2.phaseCorrelate returns a
    5x5 centroid that blends them, so take the k strongest separated peaks, each refined with a
    3-point parabola, and let the caller test each."""
    win = np.outer(np.hanning(a.shape[0]), np.hanning(a.shape[1])).astype(np.float32)
    x = np.fft.rfft2((c - c.mean()) * win) * np.conj(np.fft.rfft2((a - a.mean()) * win))
    r = np.fft.irfft2(x / (np.abs(x) + 1e-6), s=a.shape)
    h, w = r.shape
    sub = lambda m, p0, p1: 0.0 if (m - 2 * p0 + p1) == 0 else 0.5 * (m - p1) / (m - 2 * p0 + p1)
    out, rr = [], r.copy()
    for _ in range(k):
        py, px = np.unravel_index(int(np.argmax(rr)), rr.shape)
        dy = py + sub(r[py - 1, px], r[py, px], r[(py + 1) % h, px])
        dx = px + sub(r[py, px - 1], r[py, px], r[py, (px + 1) % w])
        out.append((dx - w if dx > w / 2 else dx, dy - h if dy > h / 2 else dy))
        for yy in range(py - 1, py + 2):  # suppress only the 3x3 peak; a real 2nd motion can be 2 px away
            for xx in range(px - 1, px + 2):
                rr[yy % h, xx % w] = -np.inf
    return out


def pair_stats(prev, cur, b):
    diff = np.abs(cur - prev)
    raw_blocks = block_mean(diff, b)
    held, best = None, (0.0, 0.0)
    changed = float((raw_blocks > T["near_dup_block_max"]).mean())
    if changed >= T["cam_move_min_frac"]:
        for dx, dy in shift_candidates(prev, cur):
            shift = math.hypot(dx, dy)
            if shift < T["min_cam_shift_px"]:
                continue
            warped = cv2.warpAffine(prev, np.float32([[1, 0, dx], [0, 1, dy]]), prev.shape[::-1],
                                    flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            # per pixel: explained by "did not move" (static cel/overlay) or "moved with the camera";
            # per-block min fails on blocks straddling a held cel edge.
            resid = block_mean(np.minimum(diff, np.abs(cur - warped)), b)
            m = int(math.ceil(shift / b)) + 1  # ignore blocks touched by the revealed edge
            explained = resid[m:-m or None, m:-m or None]
            if explained.size and (held is None or explained.max() < held):
                held, best = float(explained.max()), (dx, dy)
    return {"mad": float(diff.mean()), "block_max": float(raw_blocks.max()), "changed_frac": round(changed, 3),
            "held_max": held, "shift": [round(float(best[0]), 3), round(float(best[1]), 3)]}


def classify_lengths(lengths):
    if len(lengths) <= 1:
        return "still", 1.0
    inner = lengths[1:-1] if len(lengths) >= T["cadence_min_groups"] + 2 else lengths
    n = len(inner)
    frac = lambda k: sum(1 for x in inner if x == k) / n
    if frac(1) >= T["cadence_frac"]:
        return "motion", frac(1)
    if n < T["cadence_min_groups"]:
        return "irregular", 0.0
    if frac(2) >= T["cadence_frac"]:
        return "on_twos", frac(2)
    if frac(3) >= T["cadence_frac"]:
        return "on_threes", frac(3)
    if all(x in (2, 3) for x in inner):
        alt = sum(1 for a, c in zip(inner, inner[1:]) if a != c) / max(n - 1, 1)
        if alt >= T["cadence_frac"]:
            return "pulldown_3_2", alt
    return "irregular", 0.0


def groups_of(idx, links, joins):
    out, cur = [], [idx[0]]
    for i in idx[1:]:
        if links[i] in joins:
            cur.append(i)
        else:
            out.append(cur); cur = [i]
    out.append(cur)
    return out


def analyze(path, width=160):
    st, pts = probe(path)
    w = width
    h = max(2, int(round(width * st["height"] / st["width"] / 2)) * 2)
    b = T["block"]
    stats, luma, hists, md5s = [None], [], [], None
    prev = None
    for item in decode(path, w, h):
        if isinstance(item, list):
            md5s = item; break
        luma.append(float(item.mean())); hists.append(hist(item))
        if prev is not None:
            stats.append(pair_stats(prev, item, b))
        prev = item
    n = len(luma)
    if md5s is None or len(md5s) != n:
        raise RuntimeError(f"framemd5 count {None if md5s is None else len(md5s)} != decoded frames {n}")
    warnings = []
    if len(pts) != n:
        warnings.append(f"ffprobe packet count {len(pts)} != decoded frames {n}; timestamps aligned by index")
        fps = rate(st["avg_frame_rate"]) or rate(st["r_frame_rate"]) or 30.0
        pts = (pts + [None] * n)[:n]
        pts = [p if p is not None else i / fps for i, p in enumerate(pts)]
    hd = lambda a, c: float(0.5 * np.abs(hists[a] - hists[c]).sum())

    # --- links: pass 1 = exact repeats and cut candidates ------------------
    links = [None] * n
    for i in range(1, n):
        s = stats[i]
        if md5s[i] == md5s[i - 1]:
            links[i] = "E"
        elif hd(i - 1, i) >= T["cut_hist"] and s["mad"] >= T["cut_mad"]:
            links[i] = "C"
        else:
            links[i] = "M"
    flashes = []
    for i in range(1, n - 1):
        for k in range(1, T["max_flash_len"] + 1):
            j = i + k  # first frame after the flash run
            if j >= n or any(links[x] not in ("C", "M") for x in (i, j)):
                continue
            run = range(i, j)
            if all(luma[x] - luma[i - 1] >= T["flash_luma"] and luma[x] - luma[j] >= T["flash_luma"] for x in run) \
                    and hd(i - 1, j) < T["flash_return_hist"]:
                flashes.append(list(run))
                for x in list(run) + [j]:
                    links[x] = "F"
                break
    cuts = [i for i in range(1, n) if links[i] == "C"]
    # pass 2 (per shot): near-duplicates relative to the shot's own motion level, then held drawings
    for s0, s1 in zip([0] + cuts, cuts + [n]):
        mv = [stats[i]["block_max"] for i in range(s0 + 1, s1) if links[i] == "M"]
        ref = float(np.percentile(mv, 75)) if mv else 0.0
        for i in range(s0 + 1, s1):
            s = stats[i]
            if links[i] != "M":
                continue
            if s["block_max"] <= T["near_dup_block_max"] and (ref <= T["near_dup_block_max"] or s["block_max"] <= T["near_dup_rel"] * ref):
                links[i] = "N"
            elif s["held_max"] is not None and s["held_max"] <= T["held_block_max"]:
                links[i] = "H"

    # --- shots, groups, cadence, actions ----------------------------------
    bounds = [0] + cuts + [n]
    frames = [{"i": i, "pts": round(pts[i], 6), "link": links[i], "label": "motion", "action": "keep",
               "source": i, "protected": False, "confidence": 1.0, "reason": ""} for i in range(n)]
    for fl in flashes:
        for x in fl:
            frames[x]["label"] = "flash"
    shots = []
    for s0, s1 in zip(bounds, bounds[1:]):
        idx = list(range(s0, s1))
        fgroups = groups_of(idx, links, ("E", "N"))
        lengths = [len(g) for g in fgroups]
        med = float(np.median(lengths))
        freezes = [g for g in fgroups if len(fgroups) > 1 and len(g) >= T["freeze_min_frames"]
                   and len(g) >= T["freeze_ratio"] * med]
        cls, reg = classify_lengths([len(g) for g in fgroups if g not in freezes])
        if cls == "still" and len(idx) < T["still_min_frames"]:
            cls = "irregular"
        dgroups = groups_of(idx, links, ("E", "N", "H"))
        has_h = any(links[i] == "H" for i in idx)
        dcls, dreg = classify_lengths([len(g) for g in dgroups]) if has_h else (None, None)
        shot = {"start": s0, "end": s1 - 1, "frame_cadence": cls, "regularity": round(reg, 3),
                "frame_group_lengths": lengths,
                "editorial_freezes": [[g[0], g[-1]] for g in freezes]}
        if has_h:
            shot.update({"drawing_cadence": dcls + "_under_camera_move" if dcls not in ("motion", "irregular") else dcls,
                         "drawing_regularity": round(dreg, 3), "drawing_group_lengths": [len(g) for g in dgroups]})
        shots.append(shot)

        for g in dgroups:  # held drawings under a camera move: label + protect, never act
            if len(g) > 1 and any(links[i] == "H" for i in g[1:]):
                for i in g:
                    frames[i].update(label="held_drawing_camera_move", protected=True,
                                     reason=f"drawing held for {len(g)} frames under camera move")
        for g in fgroups:
            if len(g) == 1:
                continue
            exact = all(links[i] == "E" for i in g[1:])
            kind = "exact_repeat" if exact else "near_duplicate"
            if g in freezes:
                upd = dict(label="editorial_freeze", protected=True, reason="long exact/near hold inside a moving shot")
            elif cls == "still":
                upd = dict(label="still_hold", protected=True, reason="whole shot is one held image")
            elif cls in ("on_twos", "on_threes"):
                upd = dict(label=cls, protected=True, reason=f"intentional animation hold ({cls})")
            elif cls == "pulldown_3_2":
                conf = round(reg * (1.0 if exact else 0.9), 3)
                upd = dict(label="pulldown_3_2", action="drop", confidence=conf,
                           reason="24->60 style 3:2 repeat; drop to restore source cadence")
            elif cls == "motion":
                upd = dict(label="stutter_" + kind, action="replace_with_interpolated", confidence=0.6,
                           reason="isolated repeat inside motion (dropped/duplicated frame)")
            else:
                upd = dict(label="irregular_hold", protected=True, confidence=0.3,
                           reason="irregular holds (possibly mixed animation timing); review manually")
            for i in g[1:]:
                frames[i].update(upd, source=g[0], link=links[i])
                frames[i]["repeat"] = kind
            frames[g[0]]["label"] = upd["label"]
            frames[g[0]]["protected"] = upd.get("protected", False)

    # --- VFR ----------------------------------------------------------------
    deltas = np.diff(np.array(pts)) if n > 1 else np.array([])
    med_d = float(np.median(deltas)) if deltas.size else 0.0
    irregular = [i + 1 for i, d in enumerate(deltas) if med_d and abs(d - med_d) > T["vfr_rel"] * med_d]

    for f in frames:
        f["auto"] = f["action"] != "keep" and not f["protected"] and f["confidence"] >= T["auto_conf"]
    auto = [f for f in frames if f["auto"]]
    kept = [f for f in frames if not (f["auto"] and f["action"] == "drop")]
    return {
        "input": os.path.abspath(path), "tool": "cadence.py", "thresholds": T, "warnings": warnings,
        "stream": {k: st.get(k) for k in ("codec_name", "width", "height", "r_frame_rate", "avg_frame_rate", "time_base")},
        "analysis_size": [w, h], "frames_decoded": n,
        "vfr": {"is_vfr": bool(irregular), "median_delta": round(med_d, 6), "irregular_at": irregular,
                "delta_range": [round(float(deltas.min()), 6), round(float(deltas.max()), 6)] if deltas.size else None},
        "cuts": cuts, "flashes": flashes, "shots": shots,
        "summary": {
            "exact_repeats": [f["i"] for f in frames if f.get("repeat") == "exact_repeat"],
            "near_duplicates": [f["i"] for f in frames if f.get("repeat") == "near_duplicate"],
            "held_under_camera_move": [i for i in range(n) if links[i] == "H"],
            "protected": [f["i"] for f in frames if f["protected"]],
            "proposals": sum(1 for f in frames if f["action"] != "keep"),
            "automatic_changes": len(auto),
        },
        "proposed_mapping": {"note": "applies automatic proposals only; output frame k shows source frame src",
                             "frames": [{"out": k, "src": f["i"], "pts": f["pts"]} for k, f in enumerate(kept)]},
        "frames": frames,
    }


# --- duplicate-frame remover (--dedupe) ------------------------------------------------------------------
# Every frame is compared with the last frame that was KEPT (not just the previous one), so a slow drift cannot
# hide inside a chain of small steps. Units: max over 8x8 blocks of mean |gray diff| at 160 px width.
DEDUPE = {
    "block_max": {"low": 5.0, "medium": 3.0, "high": 1.5},      # at or below this a frame repeats the last kept one
    # "Detect small movements": these thresholds and no drift tolerance. Calibrated on fixtures.py drift_twos.mp4
    # (1 source px of drift: raw diff >= 1.06) against H.264 crf 16 repeats (noise <= 0.56); grainier footage needs Low.
    "small_motion": {"low": 0.95, "medium": 0.8, "high": 0.7},
    "drift_px": 1.0,  # otherwise a global shift up to this (analysis px, phase correlation) is treated as camera jitter
}


def dedupe(path, accuracy="medium", small_motion=False, fast=False, width=160):
    st, _ = probe(path)
    if fast:
        width = width // 2  # half the pixels, no full-res checksums; block size scales so blocks cover the same area
    h = max(2, int(round(width * st["height"] / st["width"] / 2)) * 2)
    b = max(2, T["block"] * width // 160)
    th = DEDUPE["small_motion" if small_motion else "block_max"][accuracy]
    keep, diffs, dup_of = [], [], []
    ref, ref_i, n = None, -1, 0
    # Streamed, only the reference frame is held. No full-res checksums: identical decoded frames give d = 0 anyway.
    for item in decode(path, width, h, md5=False):
        if isinstance(item, list):
            break
        i, cur, n = n, item, n + 1
        if ref is None:
            keep.append(i); diffs.append(None); dup_of.append(None); ref, ref_i = cur, i
            continue
        d = float(block_mean(np.abs(cur - ref), b).max())
        if d > th and not small_motion:  # tolerate camera jitter/drift up to drift_px (held cel over a drifting BG too)
            diff = np.abs(cur - ref)
            for dx, dy in shift_candidates(ref, cur):
                if not 0.05 <= math.hypot(dx, dy) <= DEDUPE["drift_px"]:
                    continue
                warped = cv2.warpAffine(ref, np.float32([[1, 0, dx], [0, 1, dy]]), ref.shape[::-1],
                                        flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
                d = min(d, float(block_mean(np.minimum(diff, np.abs(cur - warped)), b)[1:-1, 1:-1].max()))
        diffs.append(round(d, 3))
        if d <= th:
            dup_of.append(ref_i)
        else:
            keep.append(i); dup_of.append(None); ref, ref_i = cur, i
    fps = rate(st["avg_frame_rate"]) or rate(st["r_frame_rate"]) or 30.0
    return {"input": os.path.abspath(path), "tool": "cadence.py", "mode": "dedupe", "accuracy": accuracy,
            "small_motion": small_motion, "fast": fast, "threshold": th, "analysis_size": [width, h], "block": b,
            "stream": {k: st.get(k) for k in ("codec_name", "width", "height", "r_frame_rate", "avg_frame_rate")},
            "fps": fps, "frames_decoded": n, "unique": len(keep), "duplicates": n - len(keep),
            "duration": n / fps, "unique_duration": len(keep) / fps,
            "keep": keep, "diffs": diffs, "dup_of": dup_of}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("input"); ap.add_argument("--out"); ap.add_argument("--width", type=int, default=160)  # thresholds are calibrated at 160 px; 320 was tried and rejected
    ap.add_argument("--dedupe", action="store_true", help="list every non-duplicate source frame (duplicate-frame remover)")
    ap.add_argument("--accuracy", choices=["low", "medium", "high"], default="medium")
    ap.add_argument("--small-motion", action="store_true", help="count tiny movements (drift, jitter) as new frames")
    ap.add_argument("--fast", action="store_true", help="half-resolution analysis (about 4x less pixel work)")
    a = ap.parse_args()
    rep = dedupe(a.input, a.accuracy, a.small_motion, a.fast, a.width) if a.dedupe else analyze(a.input, a.width)
    txt = json.dumps(rep, indent=1)
    if a.out:
        with open(a.out, "w") as fh:
            fh.write(txt)
    else:
        sys.stdout.write(txt + "\n")


if __name__ == "__main__":
    main()

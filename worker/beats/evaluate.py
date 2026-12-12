"""Score beats.py (and a librosa baseline) on the seeded fixtures.

    python evaluate.py [--no-librosa] [--only NAME ...]

PRE-REGISTERED PASS RULE (fixed before the first run, do not tune to results):
  * strict click fixtures (fixtures.json "strict" and kind=="click"): at EACH of 24000/1001, 30 and 60 fps,
    after quantizing reference and estimate to the nearest frame, every reference beat is matched one-to-one
    to an estimate within +-1 frame (recall == 1) and there are zero unmatched estimates (extras == 0).
  * silence fixtures (kind=="silence"): zero beats.
  * drums fixtures: SOFT target only (reported, not gating): F1@70ms >= 0.95 and no half/double tempo.
Scoring uses the WHOLE clip (no 5 s trim). mir_eval.beat.evaluate's default F-measure (5 s trim of both
sequences, +-70 ms) is reported alongside for comparison only.
"""
import argparse
import json
import sys
import time
import tracemalloc
from fractions import Fraction
from pathlib import Path

import mir_eval
import numpy as np

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import beats as B  # noqa: E402
import fixtures as FX  # noqa: E402

FPS_LIST = ["24000/1001", "30", "60"]
WIN_70 = 0.07


def match(ref, est, window):
    ref, est = np.asarray(ref, float), np.asarray(est, float)
    if not len(ref) or not len(est):
        return []
    return mir_eval.util.match_events(ref, est, window)  # maximum one-to-one matching, inclusive window


def prf(n_match, n_ref, n_est):
    p = n_match / n_est if n_est else (1.0 if not n_ref else 0.0)
    r = n_match / n_ref if n_ref else (1.0 if not n_est else 0.0)
    f = 2 * p * r / (p + r) if p + r else 0.0
    return p, r, f


def score(ref, est, duration, downs_ref=None, downs_est=None):
    ref, est = np.asarray(ref, float), np.asarray(est, float)
    s = dict(n_ref=len(ref), n_est=len(est))
    for fps in FPS_LIST:
        fr = np.array(B.times_to_frames(ref, fps), float)
        fe = np.array(B.times_to_frames(est, fps), float)
        m = match(fr, fe, 1.0)
        p, r, f = prf(len(m), len(ref), len(est))
        exact = sum(fr[i] == fe[j] for i, j in m)
        s[f"f{fps}"] = dict(P=p, R=r, F=f, extras=len(est) - len(m), missed=len(ref) - len(m),
                            exact_frame=exact / len(ref) if len(ref) else None)
    m = match(ref, est, WIN_70)
    p, r, f = prf(len(m), len(ref), len(est))
    err = np.array([est[j] - ref[i] for i, j in m])
    s["ms70"] = dict(P=p, R=r, F=f)
    if len(err):
        s["err_ms"] = dict(median_abs=float(np.median(np.abs(err)) * 1e3), p95_abs=float(np.percentile(np.abs(err), 95) * 1e3),
                           mean_signed=float(err.mean() * 1e3))
        rt = np.array([ref[i] for i, _ in m])
        if np.ptp(rt) > 60:  # drift: slope of signed error over time, and late-minus-early mean error
            slope = np.polyfit(rt, err, 1)[0] * 60e3
            late, early = err[rt > rt.max() - 60].mean(), err[rt < rt.min() + 60].mean()
            s["drift"] = dict(ms_per_min=float(slope), late_minus_early_ms=float((late - early) * 1e3))
    if len(ref) and len(est):
        s["first_ms"] = float((est[0] - ref[0]) * 1e3)
        s["last_ms"] = float((est[-1] - ref[-1]) * 1e3)
        s["extras_before_first"] = int((est < ref[0] - WIN_70).sum())
        s["extras_after_last"] = int((est > ref[-1] + WIN_70).sum())
    if len(ref) > 2 and len(est) > 2:
        ratio = np.median(np.diff(est)) / np.median(np.diff(ref))
        s["tempo_ratio"] = float(ratio)
        s["metrical_error"] = "double" if abs(ratio - 0.5) < 0.04 else "half" if abs(ratio - 2) < 0.16 else ("ok" if abs(ratio - 1) < 0.08 else "other")
        s["mir_eval_default_F"] = float(mir_eval.beat.evaluate(ref, est)["F-measure"])  # 5 s trim, +-70 ms
    else:
        s["mir_eval_default_F"] = None
    if downs_ref is not None and downs_est is not None and len(downs_ref):
        m = match(downs_ref, downs_est, WIN_70)
        s["downbeat_F70"] = prf(len(m), len(downs_ref), len(downs_est))[2]
    return s


def passes(gt, s):
    if gt["kind"] == "silence":
        return s["n_est"] == 0
    if gt["kind"] == "click" and gt["strict"]:
        return all(s[f"f{fps}"]["R"] == 1.0 and s[f"f{fps}"]["extras"] == 0 for fps in FPS_LIST)
    return None  # soft


def soft_ok(gt, s):
    return gt["kind"] == "drums" and s["ms70"]["F"] >= 0.95 and s.get("metrical_error") == "ok"


def run_librosa(path):
    import librosa
    y, sr = librosa.load(path, sr=22050, mono=True)
    _, bt = librosa.beat.beat_track(y=y, sr=sr, units="time")
    return np.asarray(bt, float)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-librosa", action="store_true")
    ap.add_argument("--only", nargs="*")
    a = ap.parse_args()
    fx = HERE / "fixtures"
    if not (fx / "silence.json").exists():
        FX.main(fx)
    results = {}
    for gtp in sorted(fx.glob("*.json")):
        gt = json.loads(gtp.read_text())
        if a.only and gt["name"] not in a.only:
            continue
        wav = str(gtp.with_suffix(".wav"))
        tracemalloc.start()
        t0 = time.perf_counter()
        r = B.analyze_file(wav)
        dt = time.perf_counter() - t0
        peak = tracemalloc.get_traced_memory()[1] / 2**20
        tracemalloc.stop()
        est = [b["t"] for b in r["beats"]]
        s = score(gt["beats"], est, gt["duration_s"], gt["downbeats"], r["downbeats"]["times"])
        if est and gt["beats"]:  # which single user correction (if any) fixes the result?
            opts = {"half:0": B.halve(est, 0), "half:1": B.halve(est, 1), "double": B.double(est),
                    "shift:+0.5": B.shift_phase(est, 0.5), "shift:-0.5": B.shift_phase(est, -0.5)}
            best = max(opts, key=lambda k: prf(len(match(gt["beats"], opts[k], WIN_70)), len(gt["beats"]), len(opts[k]))[2])
            fb = prf(len(match(gt["beats"], opts[best], WIN_70)), len(gt["beats"]), len(opts[best]))[2]
            s["one_click_fix"] = dict(transform=best, F70=fb) if fb > s["ms70"]["F"] else None
        s.update(status=r["status"], confidence=r["confidence"], tempo=r["tempo_bpm"], seconds=dt, peak_mb=peak,
                 pass_=passes(gt, s), soft_ok=soft_ok(gt, s) if gt["kind"] == "drums" else None)
        row = dict(gt=dict(kind=gt["kind"], strict=gt["strict"], notes=gt["notes"]), ours=s)
        if not a.no_librosa:
            t0 = time.perf_counter()
            lb = run_librosa(wav)
            ls = score(gt["beats"], lb, gt["duration_s"])
            ls.update(seconds=time.perf_counter() - t0, pass_=passes(gt, ls))
            row["librosa"] = ls
        results[gt["name"]] = row
        print_row(gt["name"], row)
    out = HERE / "results"
    out.mkdir(exist_ok=True)
    (out / "results.json").write_text(json.dumps(results, indent=1, default=float))
    strict = {k: v["ours"]["pass_"] for k, v in results.items() if v["ours"]["pass_"] is not None}
    print(f"\nSTRICT: {sum(strict.values())}/{len(strict)} pass; failing: {[k for k, v in strict.items() if not v]}")
    return 0 if all(strict.values()) else 1


def print_row(name, row):
    for who in ("ours", "librosa"):
        s = row.get(who)
        if not s:
            continue
        e = s.get("err_ms", {})
        fr = " ".join(f"F{fps.split('/')[0][:2]}={s[f'f{fps}']['F']:.3f}/x{s[f'f{fps}']['extras']}" for fps in FPS_LIST)
        print(f"{name:22s} {who:7s} n={s['n_ref']:4d}/{s['n_est']:4d} {fr} F70={s['ms70']['F']:.3f} "
              f"mirF={s['mir_eval_default_F'] if s['mir_eval_default_F'] is None else round(s['mir_eval_default_F'], 3)} "
              f"med={e.get('median_abs', float('nan')):.2f}ms p95={e.get('p95_abs', float('nan')):.2f}ms "
              f"lvl={s.get('metrical_error')} pass={s['pass_']} {s.get('status', '')} t={s['seconds']:.1f}s"
              + (f" peak={s['peak_mb']:.0f}MB" if "peak_mb" in s else "")
              + (f" fix={s['one_click_fix']}" if s.get("one_click_fix") else "")
              + (f" dbF={s['downbeat_F70']:.2f}" if "downbeat_F70" in s else "")
              + (f" drift={s['drift']['ms_per_min']:.3f}ms/min" if "drift" in s else ""))


if __name__ == "__main__":
    sys.exit(main())

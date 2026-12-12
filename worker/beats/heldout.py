"""Held-out sanity check: settings never used while developing beats.py.

    python heldout.py      # needs ffmpeg for the MP3/AAC/stereo-48k copies

New tempi/seeds/patterns at -12 dB peak, a 16th-hat groove, stereo 48 kHz resample, and MP3/AAC encodes
of click_120_offset (checks that ffmpeg's decoder-delay handling keeps beats on time).
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import beats as B  # noqa: E402
import evaluate as E  # noqa: E402
import fixtures as FX  # noqa: E402


def groove16(bar):
    return [("k", 0, 1), ("k", 2.5, 0.8), ("s", 1, 1), ("s", 3, 1)] + [("h", p / 4, 0.7 if p % 2 else 1) for p in range(16)]


def main():
    d = HERE / "heldout"
    d.mkdir(exist_ok=True)
    fx = HERE / "fixtures"
    if not (fx / "click_120_offset.wav").exists():
        FX.main(fx)
    items = [FX.click_track("ho_click_1437", 143.7, 0.777, 45, sr=48000),
             FX.drums("ho_drums_132_16ths", 132, 20, groove16, 999),
             FX.drums("ho_drums_082", 82, 16, FX.groove, 4242)]
    cases = {}
    for name, y, sr, b, db, _ in items:
        FX.write_wav(d / f"{name}.wav", y / np.max(np.abs(y)) * 0.25, sr)  # -12 dB peak
        cases[f"{name}.wav"] = dict(beats=[int(x) / sr for x in b], downbeats=[int(x) / sr for x in db])
    enc = [("click_120_offset", "click_120_offset.mp3", ["-c:a", "libmp3lame", "-b:a", "192k"]),
           ("click_120_offset", "click_120_offset.m4a", ["-c:a", "aac", "-b:a", "192k"]),
           ("drums_halftime", "drums_halftime_st48.wav", ["-ac", "2", "-ar", "48000"])]
    for src, out, args in enc:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(fx / f"{src}.wav"), *args, str(d / out)], check=True)
        cases[out] = json.loads((fx / f"{src}.json").read_text())
    for f, gt in cases.items():
        r = B.analyze_file(str(d / f))
        s = E.score(gt["beats"], [x["t"] for x in r["beats"]], 0, gt["downbeats"], r["downbeats"]["times"])
        fr = " ".join(f"F{x[:2]}={s['f' + x]['F']:.3f}/x{s['f' + x]['extras']}" for x in E.FPS_LIST)
        err = {k: round(v, 2) for k, v in s.get("err_ms", {}).items()}
        print(f"{f:26s} {r['status']} n={s['n_ref']}/{s['n_est']} {fr} F70={s['ms70']['F']:.3f} "
              f"err_ms={err} level={s.get('metrical_error')} tempo={r['tempo_bpm']} dbF={s.get('downbeat_F70', 0):.2f}")


if __name__ == "__main__":
    main()

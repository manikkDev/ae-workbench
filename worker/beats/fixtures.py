"""Deterministic (seeded) beat-tracking fixtures with exact ground truth.

    python fixtures.py [out_dir]          # default: ./fixtures next to this file

Each fixture writes <name>.wav (16-bit PCM mono) and <name>.json:
  {"name", "sr", "duration_s", "kind", "beats": [s...], "beat_samples": [int...],
   "downbeats": [s...], "silent": bool, "strict": bool, "notes"}
Ground-truth times are exact sample positions / sr (the first sample of each click/hit).
"strict" fixtures are held to the pre-registered pass rule in evaluate.py.
"""
import json
import sys
import wave
from pathlib import Path

import numpy as np

SEED = 20261212
SR = 44100


# ---------- grids ----------
def grid(bpm, start, end, sr, meter=4):
    """Constant-tempo beat grid -> (beat sample indices, downbeat flags)."""
    period = 60.0 / bpm
    n = int(np.floor((end - start) / period + 1e-9)) + 1
    t = start + period * np.arange(n)
    t = t[t < end]
    return np.round(t * sr).astype(np.int64), (np.arange(len(t)) % meter == 0)


def tempo_change_grid(bpm_a, bpm_b, start, t_change, end, sr):
    """bpm_a until the first beat at/after t_change, then bpm_b, bar count continues."""
    a, _ = grid(bpm_a, start, t_change, sr)
    last = a[-1] / sr + 60.0 / bpm_a
    b, _ = grid(bpm_b, last, end, sr)
    s = np.concatenate([a, b])
    return s, (np.arange(len(s)) % 4 == 0)


# ---------- sounds ----------
def click(sr, freq, amp):
    t = np.arange(int(0.02 * sr)) / sr
    return amp * np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.003)


def kick(sr, amp=0.9):
    t = np.arange(int(0.25 * sr)) / sr
    f = 50 + 100 * np.exp(-t / 0.03)
    return amp * np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t / 0.08)


def snare(sr, rng, amp=0.5):
    t = np.arange(int(0.18 * sr)) / sr
    return amp * (0.7 * rng.standard_normal(len(t)) * np.exp(-t / 0.04)
                  + 0.5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05))


def hat(sr, rng, amp=0.18):
    t = np.arange(int(0.05 * sr)) / sr
    n = rng.standard_normal(len(t))
    n = np.diff(n, prepend=0.0)  # crude high-pass
    return amp * n * np.exp(-t / 0.01)


def place(buf, start, snd):
    end = min(len(buf), start + len(snd))
    if 0 <= start < len(buf):
        buf[start:end] += snd[: end - start]


def pad(sr, n, rng, level=0.06, bar_s=2.0):
    """Sustained chord pad, chord changes every 2 bars with a 30 ms fade (soft, non-percussive)."""
    out = np.zeros(n)
    roots = [110.0, 87.31, 98.0, 130.81]
    seg = int(bar_s * 2 * sr)
    for i, s in enumerate(range(0, n, seg)):
        m = min(seg, n - s)
        t = np.arange(m) / sr
        r = roots[i % len(roots)]
        env = np.minimum(1, np.minimum(t, (m - 1) / sr - t) / 0.03)
        out[s:s + m] = level * env * sum(np.sin(2 * np.pi * r * k * t + rng.uniform(0, 6.28)) / k for k in (1, 1.5, 2, 3))
    return out


# ---------- fixture builders ----------
def click_track(name, bpm, start, dur, sr=SR, notes=""):
    s, db = grid(bpm, start, dur - 0.05, sr)
    return _clicks(name, s, db, dur, sr, notes)


def _clicks(name, s, db, dur, sr, notes):
    y = np.zeros(int(dur * sr))
    hi, lo = click(sr, 1500, 0.7), click(sr, 1000, 0.5)
    for i, d in zip(s, db):
        place(y, int(i), hi if d else lo)
    return name, y, sr, s, s[db], dict(kind="click", strict=True, notes=notes)


def drums(name, bpm, bars, pattern_fn, seed, start=0.25, sr=SR, notes=""):
    rng = np.random.default_rng(seed)
    period = 60.0 / bpm
    dur = start + bars * 4 * period + 1.0
    n = int(dur * sr)
    y = pad(sr, n, rng, bar_s=4 * period)
    beats = []
    downs = []
    K, S, H = kick(sr), snare(sr, rng), hat(sr, rng)
    for bar in range(bars):
        for ev, pos, gain in pattern_fn(bar):  # pos in beats within bar (0..4)
            t = start + (bar * 4 + pos) * period
            place(y, int(round(t * sr)), gain * {"k": K, "s": S, "h": H}[ev])
        for b in range(4):
            beats.append(int(round((start + (bar * 4 + b) * period) * sr)))
        downs.append(beats[-4])
    return name, y, sr, np.array(beats), np.array(downs), dict(kind="drums", strict=False, notes=notes)


def groove(bar):
    ev = [("k", 0, 1), ("k", 2, 1), ("s", 1, 1), ("s", 3, 1)]
    ev += [("h", p / 2, 1) for p in range(8)]
    return ev


def halftime_song(bar):
    if 8 <= bar < 16:  # half-time feel: kick on 1, snare on 3, hats on quarters
        return [("k", 0, 1), ("s", 2, 1)] + [("h", p, 1) for p in range(4)]
    return groove(bar)


def syncopated(bar):
    # kick on 1, &2, &3; snare only on 4; hats on 8ths with accents off the beat
    ev = [("k", 0, 1), ("k", 1.5, 1), ("k", 2.5, 1), ("s", 3, 1)]
    ev += [("h", p / 2, 1.0 if p % 2 else 0.5) for p in range(8)]
    return ev


def sparse_intro(bar):
    if bar < 8:  # quiet shaker on quarters, soft kick on the downbeat only
        return [("k", 0, 0.35)] + [("h", p, 0.4) for p in range(4)]
    return groove(bar)


def noise(name, dur, dbfs, seed, sr=SR):
    rng = np.random.default_rng(seed)
    y = rng.standard_normal(int(dur * sr)) * 10 ** (dbfs / 20)
    return name, y, sr, np.array([], int), np.array([], int), dict(kind="silence", strict=True, notes=f"white noise {dbfs} dBFS RMS")


def build_all():
    out = [
        click_track("click_060", 60, 0.5, 30, notes="60 BPM, first click at 0.5 s"),
        click_track("click_090_t0", 90, 0.0, 30, notes="90 BPM, file trimmed exactly on a beat (first click at sample 0)"),
        click_track("click_120_offset", 120, 1.2371, 30, notes="120 BPM, 1.2371 s silent offset intro"),
        click_track("click_128_trim", 128, 0.6 * 60 / 128, 30, notes="128 BPM, file cut 40% into a beat (first click at 0.28125 s)"),
        click_track("click_174", 174, 0.1, 30, notes="174 BPM (fast; half-tempo is the classic error)"),
    ]
    s, db = tempo_change_grid(100, 130, 0.3, 20.0, 40.0 - 0.05, SR)
    out.append(_clicks("click_tempo_change", s, db, 40.0, SR, "100 BPM then 130 BPM from ~20 s"))
    out.append(click_track("click_long_1273_48k", 127.3, 0.333, 600, sr=48000,
                           notes="10 min, 127.3 BPM, 48 kHz: drift + chunking + bounded memory"))
    out += [
        drums("drums_halftime", 120, 24, halftime_song, SEED + 1, notes="120 BPM groove, bars 9-16 half-time feel; GT pulse stays at 120"),
        drums("drums_syncopated", 105, 16, syncopated, SEED + 2, notes="kick on 1, &2, &3, snare on 4, off-beat hat accents"),
        drums("drums_sparse_intro", 95, 24, sparse_intro, SEED + 3, notes="8 bars of quiet shaker + soft bar kick, then full groove"),
        ("silence", np.zeros(20 * SR), SR, np.array([], int), np.array([], int), dict(kind="silence", strict=True, notes="digital zero")),
        noise("noise_m60", 20, -60, SEED + 4),
        noise("noise_m30", 20, -30, SEED + 5),
    ]
    return out


def write_wav(path, y, sr):
    pcm = np.clip(np.round(y * 32767), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def main(out_dir=None):
    d = Path(out_dir or Path(__file__).with_name("fixtures"))
    d.mkdir(parents=True, exist_ok=True)
    for name, y, sr, beats, downs, meta in build_all():
        peak = np.max(np.abs(y)) if len(y) else 0
        if peak > 0.99:
            y = y * (0.99 / peak)
        write_wav(d / f"{name}.wav", y, sr)
        gt = dict(name=name, sr=sr, duration_s=len(y) / sr, beat_samples=[int(b) for b in beats],
                  beats=[int(b) / sr for b in beats], downbeats=[int(b) / sr for b in downs],
                  silent=len(beats) == 0, seed=SEED, **meta)
        (d / f"{name}.json").write_text(json.dumps(gt, indent=1))
        print(f"{name:24s} {len(y) / sr:7.1f}s  {len(beats):5d} beats")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)

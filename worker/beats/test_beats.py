"""Self-checks for the pure functions in beats.py:  python test_beats.py"""
from fractions import Fraction

import numpy as np

import beats as B

# frames: exact rational quantization, only at this step
ntsc = "24000/1001"
assert B.times_to_frames([0.0, 1001 / 24000, 1.0], ntsc) == [0, 1, 24]   # 1 s = 23.976 frames -> 24
assert B.times_to_frames([0.5 * 1001 / 24000], ntsc) == [1]               # exact half-frame rounds up
assert B.times_to_frames([0.5 * 1001 / 24000 - 1e-9], ntsc) == [0]
assert B.times_to_frames([1001 / 24000 * 0.99], ntsc, mode="floor") == [0]
assert B.times_to_frames([3600.0], ntsc) == [86314]                       # 1 h: 86313.686 -> 86314, no drift
assert B.frame_to_time(24000, ntsc) == 1001.0
assert B.parse_fps("30") == 30 and B.parse_fps(Fraction(60)) == 60

# transforms
t = [0.0, 0.5, 1.0, 1.5, 2.0]
assert B.halve(t, 0) == [0.0, 1.0, 2.0] and B.halve(t, 1) == [0.5, 1.5]
assert B.double([0.0, 0.5, 1.0]) == [0.0, 0.25, 0.5, 0.75, 1.0]
assert np.allclose(B.shift_phase(t, 0.5), [0.25, 0.75, 1.25, 1.75, 2.25])
assert np.allclose(B.shift_phase(t, -0.5), [-0.25, 0.25, 0.75, 1.25, 1.75])

# abstention: silence and noise give zero beats
sr = 44100
assert B.analyze(np.zeros(5 * sr), sr)["beats"] == []
assert B.analyze(np.random.default_rng(1).standard_normal(10 * sr) * 0.03, sr)["beats"] == []
assert B.analyze(np.zeros(0), sr)["status"] == "silence"

# pure API on an in-memory click track: within 1 ms, no extras
y = np.zeros(12 * sr)
gt = np.round((0.3 + 0.5 * np.arange(23)) * sr).astype(int)
for i in gt:
    y[i:i + 400] += 0.5 * np.sin(2 * np.pi * 1000 * np.arange(400) / sr) * np.exp(-np.arange(400) / 130)
est = np.array([b["t"] for b in B.analyze(y, sr)["beats"]])
assert len(est) == len(gt) and np.abs(est - gt / sr).max() < 0.001, (len(est), len(gt))
print("ok")

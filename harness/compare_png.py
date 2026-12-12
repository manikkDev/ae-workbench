"""Compare two PNG frames. Prints max and mean absolute 8-bit channel difference. Usage: compare_png.py a.png b.png"""
import sys, subprocess, numpy as np
def load(p):
    w, h = map(int, subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", p]).decode().strip().split(","))
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", p, "-f", "rawvideo", "-pix_fmt", "rgba", "-"])
    return np.frombuffer(raw, np.uint8).reshape(h, w, 4).astype(np.int16)
a, b = load(sys.argv[1]), load(sys.argv[2])
if a.shape != b.shape: print("shape differs", a.shape, b.shape); sys.exit(2)
d = np.abs(a - b); print(f"max={int(d.max())} mean={d.mean():.4f} differing_px={int((d.max(axis=2) > 0).sum())}")

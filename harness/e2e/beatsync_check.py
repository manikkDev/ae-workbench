"""Rendered sync check: flash start times in the rendered VIDEO vs beat times re-detected in the rendered AUDIO.
Usage: beatsync_check.py render.avi  (run with the beats venv; needs ffmpeg/ffprobe)"""
import sys, subprocess, json, os, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "worker", "beats"))
import beats
src = sys.argv[1]
info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate,nb_frames", "-of", "json", src]))["streams"][0]
w, h = info["width"], info["height"]; num, den = map(int, info["r_frame_rate"].split("/")); fps = num / den
raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", src, "-vf", "scale=16:9", "-f", "rawvideo", "-pix_fmt", "gray", "-"])
luma = np.frombuffer(raw, np.uint8).reshape(-1, 9 * 16).mean(axis=1)
on = luma > 128
starts = [i for i in range(len(on)) if on[i] and (i == 0 or not on[i - 1])]
flash_t = [i / fps for i in starts]
wav = src + ".wav"
subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-i", src, "-vn", "-ac", "1", "-ar", "44100", wav])
res = beats.analyze_file(wav)
bt = np.array([b["t"] for b in res["beats"]]); ot = np.array([o["t"] for o in res.get("onsets", [])])
fd = 1 / fps
def nearest(a, t): return float(a[np.argmin(np.abs(a - t))] - t) if len(a) else float("nan")
rows = [{"flash_frame": s, "flash_s": round(t, 4), "to_audio_beat_ms": round(1000 * nearest(bt, t), 1), "to_audio_onset_ms": round(1000 * nearest(ot, t), 1)} for s, t in zip(starts, flash_t)]
errs = np.abs([r["to_audio_beat_ms"] for r in rows])
out = {"fps": fps, "frames": len(luma), "flashes": len(starts), "audio_beats": len(bt), "max_abs_ms": float(errs.max()), "median_abs_ms": float(np.median(errs)), "frame_ms": round(1000 * fd, 2),
       "all_within_one_frame": bool((errs <= 1000 * fd + 0.5).all()), "rows": rows}
print(json.dumps(out, indent=1))

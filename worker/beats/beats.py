"""beats.py - onsets, beats (pulse) and estimated downbeats for After Effects beat markers.

Pure DSP (numpy only, no model weights). All analysis times are float seconds measured from
the first decoded sample; frames appear only in times_to_frames(), the single quantization step.

    python beats.py song.wav [--fps 24000/1001] [--meter 4] [--half 0|1] [--double]
                    [--shift 0.5] [--min-bpm 60] [--max-bpm 200] [-o out.json]

Pipeline: chunked spectral flux (100 fps) + 0.7 ms energy envelope -> peak-picked onsets refined
to the energy rise -> windowed comb-autocorrelation tempogram + Viterbi tempo path -> Ellis
dynamic-programming beat placement on the local period -> snap to refined onsets -> silence
gating / abstention -> downbeat phase by accent (low-confidence estimate).
Memory: audio is read in 64k-sample chunks; only the envelopes are kept (~8 MB for 10 min).
"""
import argparse
import json
import math
import shutil
import subprocess
import sys
from fractions import Fraction

import numpy as np

VERSION = "0.1.0"
FPS = 100                 # coarse envelope rate (frames/s)
N_FFT = 1024
FINE = 32                 # fine energy block (samples)
CHUNK = 65536
SILENCE_DBFS = -60.0      # frame RMS below this is silence
MIN_PERIODICITY = 0.30    # abstain below this tempogram strength
MIN_SUPPORT = 0.50        # abstain if fewer beats than this land on onsets


# ---------------------------------------------------------------- features (chunked)
class Features:
    """Streaming feature extractor: push() float mono chunks, then finish()."""

    def __init__(self, sr):
        self.sr = sr
        self.hop = int(round(sr / FPS))
        self.win = np.hanning(N_FFT + 1)[:-1].astype(np.float32)
        freqs = np.fft.rfftfreq(N_FFT, 1.0 / sr)
        self.low = freqs < 200
        self.buf = np.zeros(N_FFT // 2, np.float32)  # centre-pad so frame i is centred on i*hop
        self.prev = None
        self.flux, self.lowflux, self.rms, self.fine = [], [], [], []
        self.fine_rem = np.zeros(0, np.float32)
        self.last = 0.0
        self.n = 0

    def push(self, x):
        x = np.asarray(x, np.float32)
        self.n += len(x)
        self._fine(x)
        self._coarse(x)

    def _fine(self, x):
        # pre-emphasis: bass sines make 0.7 ms block energy swing with phase, which fakes attacks
        e = x - 0.97 * np.concatenate([[self.last], x[:-1]])
        self.last = x[-1] if len(x) else self.last
        f = np.concatenate([self.fine_rem, e.astype(np.float32)])
        k = len(f) // FINE * FINE
        if k:
            self.fine.append((f[:k].astype(np.float64).reshape(-1, FINE) ** 2).sum(1))
        self.fine_rem = f[k:]

    def _coarse(self, x):
        self.buf = np.concatenate([self.buf, x])
        nfr = (len(self.buf) - N_FFT) // self.hop + 1
        if nfr <= 0:
            return
        raw = np.lib.stride_tricks.sliding_window_view(self.buf, N_FFT)[::self.hop][:nfr]
        self.rms.append(np.sqrt((raw.astype(np.float64) ** 2).mean(1)))
        mag = np.log1p(np.abs(np.fft.rfft(raw * self.win, axis=1)))
        # before the file starts there is silence, so a hit on sample 0 is an onset
        prev = np.vstack([np.zeros_like(mag[:1]) if self.prev is None else self.prev[None], mag[:-1]])
        prev = np.maximum(prev, np.maximum(np.roll(prev, 1, 1), np.roll(prev, -1, 1)))  # superflux-style max filter
        d = np.maximum(mag - prev, 0)
        self.flux.append(d.sum(1))
        self.lowflux.append(d[:, self.low].sum(1))
        self.prev = mag[-1]
        self.buf = self.buf[nfr * self.hop:]

    def finish(self):
        n = self.n
        self._coarse(np.zeros(N_FFT // 2, np.float32))
        if len(self.fine_rem):
            self.fine.append(np.array([(self.fine_rem.astype(np.float64) ** 2).sum()]))
        cat = lambda a: np.concatenate(a) if a else np.zeros(0)
        nfr = int(math.ceil(n / self.hop)) if n else 0
        return dict(sr=self.sr, hop=self.hop, n_samples=n, flux=cat(self.flux)[:nfr],
                    lowflux=cat(self.lowflux)[:nfr], rms=cat(self.rms)[:nfr], fine=cat(self.fine))


def features_from_array(samples, sr):
    x = np.asarray(samples, np.float32)
    if x.ndim == 2:
        x = x.mean(1)
    f = Features(sr)
    for i in range(0, len(x), CHUNK):
        f.push(x[i:i + CHUNK])
    return f.finish()


def probe_sr(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
                          "stream=sample_rate", "-of", "csv=p=0", path], capture_output=True, text=True)
    if out.returncode or not out.stdout.strip():
        raise RuntimeError(f"ffprobe could not read an audio stream from {path}: {out.stderr.strip()}")
    return int(out.stdout.strip().splitlines()[0])


def features_from_file(path):
    """Decode with ffmpeg at the file's native rate, mono, streamed in bounded chunks."""
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg not found on PATH")
    sr = probe_sr(path)
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-nostdin", "-i", path, "-map", "0:a:0", "-ac", "1",
                          "-f", "f32le", "-acodec", "pcm_f32le", "-"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    f = Features(sr)
    rem = b""
    while True:
        b = p.stdout.read(CHUNK * 4)
        if not b:
            break
        b = rem + b
        k = len(b) // 4 * 4
        f.push(np.frombuffer(b[:k], "<f4"))
        rem = b[k:]
    err = p.stderr.read().decode(errors="replace")
    if p.wait():
        raise RuntimeError(f"ffmpeg failed: {err.strip()}")
    return f.finish()


# ---------------------------------------------------------------- analysis (pure)
def _smooth(x, sigma):
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    return np.convolve(x, k / k.sum(), "same")


def fine_rise(fine):
    """dB rise of each 32-sample block over the max of the 4 previous blocks."""
    le = 10 * np.log10(fine + 1e-9)
    floor = SILENCE_DBFS + 10 * np.log10(FINE) - 20  # ~ -80 dBFS per sample
    le = np.maximum(le, floor)
    p = np.concatenate([np.full(4, floor), le])  # silence before the file
    return le - np.lib.stride_tricks.sliding_window_view(p[:-1], 4).max(1)


def pick_onsets(odf, active, sr, hop, fine):
    """Peak-pick the coarse ODF, then refine each peak to the steepest energy rise nearby."""
    n = len(odf)
    if n < 3 or not active.any():
        return np.zeros(0), np.zeros(0), np.zeros(0, int)
    from scipy.ndimage import maximum_filter1d, uniform_filter1d
    sd = odf[active].std() + 1e-9
    loc_max = maximum_filter1d(odf, 7) == odf
    loc_mean = uniform_filter1d(odf, 21)
    pk = np.flatnonzero(loc_max & (odf > loc_mean + 0.5 * sd) & (odf > 0.25 * sd) & active)
    keep = []
    for i in pk:  # 30 ms minimum spacing, keep the stronger
        if keep and i - keep[-1] < 3:
            if odf[i] > odf[keep[-1]]:
                keep[-1] = i
            continue
        keep.append(i)
    pk = np.array(keep, int)
    rise = fine_rise(fine)
    times = np.empty(len(pk))
    spb = sr / FINE  # fine blocks per second
    for j, i in enumerate(pk):
        t = i * hop / sr
        a = max(0, int((t - 0.035) * spb))
        b = min(len(rise), int((t + 0.035) * spb) + 1)
        times[j] = (a + int(np.argmax(rise[a:b]))) * FINE / sr if b > a else t
    return times, odf[pk] / sd, pk


def tempo_path(odf, active, bpm_min, bpm_max, win_s=8.0, hop_s=1.0):
    """Windowed comb-ACF tempogram + Viterbi. Returns (centre frames, bpm per window, strength per window)."""
    from scipy.ndimage import maximum_filter1d
    n = len(odf)
    bpms = bpm_min * 1.005 ** np.arange(int(np.log(bpm_max / bpm_min) / np.log(1.005)) + 1)
    lags = 60.0 * FPS / bpms
    win, hop = int(win_s * FPS), int(hop_s * FPS)
    centres = np.arange(0, max(n, 1), hop) if n > win else np.array([n // 2])
    x = _smooth(odf, 1.0)
    S = np.zeros((len(centres), len(bpms)))
    valid = np.zeros(len(centres), bool)
    for w, c in enumerate(centres):
        a, b = (max(0, c - win // 2), min(n, c + win // 2)) if n > win else (0, n)
        seg = x[a:b] - x[a:b].mean()
        m = len(seg)
        if m < 8 or seg.std() == 0 or not active[a:b].any():
            continue
        spec = np.fft.rfft(seg, 2 * m)
        acf = np.fft.irfft(spec * np.conj(spec))[:m]
        acf = acf / acf[0] * m / np.maximum(m - np.arange(m), 1)  # unbiased, normalised
        acf = maximum_filter1d(np.maximum(acf, 0), 3)           # ±1 frame tolerance
        ok = lambda L: L < m * 0.5
        lag_interp = lambda L: np.interp(L, np.arange(m), acf)
        comb = np.zeros(len(lags))
        cnt = np.zeros(len(lags))
        for k in (1, 2, 3, 4):
            v = ok(k * lags)
            comb[v] += lag_interp(k * lags[v])
            cnt[v] += 1
        comb = np.clip(np.where(cnt > 0, comb / np.maximum(cnt, 1), 0), 0, 1)
        # octave rule: if the level twice as fast (lag/2, still in range) is ~as periodic, the slow level is a sub-harmonic
        fast = np.interp(np.log(bpms * 2), np.log(bpms), comb, right=0.0)
        S[w] = np.where(fast >= 0.9 * comb, 0.5 * comb, comb)
        valid[w] = True
    # Viterbi: maximise sum of strength minus lam * |log-tempo jump in bins|
    lam = 0.01
    B = len(bpms)
    jump = lam * np.abs(np.arange(B)[:, None] - np.arange(B)[None, :])
    # one metrical level per song: local tempo may wander only within 1.45x of the song-level winner,
    # so an octave error is global and a single half/double click fixes it
    g = int(np.argmax(S.sum(0)))
    S = np.where(np.abs(np.arange(B) - g) <= np.log(1.45) / np.log(1.005), S, -1.0)
    score = S[0].copy()
    back = np.zeros((len(centres), B), int)
    for w in range(1, len(centres)):
        cand = score[:, None] - jump          # from i (rows) to j (cols)
        back[w] = np.argmax(cand, 0)
        score = cand[back[w], np.arange(B)] + S[w]
    path = np.zeros(len(centres), int)
    path[-1] = int(np.argmax(score))
    for w in range(len(centres) - 1, 0, -1):
        path[w - 1] = back[w, path[w]]
    return centres, bpms[path], S[np.arange(len(centres)), path], valid


def dp_beats(odf, period, tightness=100.0):
    """Ellis (2007) dynamic programming with a per-frame target period (frames)."""
    n = len(odf)
    local = odf / (odf.std() + 1e-9)
    cum = np.zeros(n)
    back = np.full(n, -1)
    for t in range(n):
        P = period[t]
        hi = t - int(round(P / 2))
        if hi < 0:
            cum[t] = local[t]
            continue
        lo = max(0, t - int(round(2 * P)))
        cand = np.arange(lo, hi + 1)
        s = cum[lo:hi + 1] - tightness * np.log((t - cand) / P) ** 2
        j = int(np.argmax(s))
        if s[j] > 0:
            cum[t], back[t] = local[t] + s[j], lo + j
        else:
            cum[t] = local[t]
    P_end = period[-1] if n else 1
    tail = max(0, n - int(round(1.5 * P_end)))
    t = tail + int(np.argmax(cum[tail:])) if n else -1
    beats = []
    while t >= 0:
        beats.append(t)
        t = back[t]
    return np.array(beats[::-1], int)


def analyze_features(F, bpm_min=60.0, bpm_max=200.0, meter=4):
    sr, hop = F["sr"], F["hop"]
    dur = F["n_samples"] / sr if sr else 0.0
    out = dict(version=VERSION, sample_rate=sr, duration_s=dur, status="ok", reason=None,
               tempo_bpm=None, tempo_curve=[], confidence=0.0, onsets=[], beats=[],
               downbeats=dict(estimated=True, confidence=0.0, meter=meter, times=[]))
    rms_db = 20 * np.log10(F["rms"] + 1e-12)
    active = rms_db > SILENCE_DBFS
    if not active.any():
        out.update(status="silence", reason=f"all frames below {SILENCE_DBFS} dBFS RMS")
        return out
    odf = np.where(active, F["flux"], 0.0)
    on_t, on_s, on_pk = pick_onsets(odf, active, sr, hop, F["fine"])
    out["onsets"] = [dict(t=round(float(t), 6), strength=round(float(s), 3)) for t, s in zip(on_t, on_s)]

    centres, bpm_w, strength_w, act_w = tempo_path(odf, active, bpm_min, bpm_max)
    periodicity = float(np.median(strength_w[act_w])) if act_w.any() else 0.0
    frames = np.arange(len(odf))
    bpm_f = np.exp(np.interp(frames, centres, np.log(bpm_w)))
    out["tempo_curve"] = [[round(c / FPS, 2), round(float(b), 2)] for c, b in zip(centres, bpm_w)]
    out["periodicity"] = round(periodicity, 3)
    if periodicity < MIN_PERIODICITY:
        out.update(status="low_confidence", reason=f"no stable pulse (periodicity {periodicity:.2f} < {MIN_PERIODICITY})",
                   confidence=round(periodicity, 3))
        return out

    bf = dp_beats(odf, 60.0 * FPS / bpm_f)
    # snap each DP beat to the nearest picked onset within 12% of the period (max 70 ms)
    beats, supp, conf = [], [], []
    med_s = float(np.median(on_s)) if len(on_s) else 1.0
    for f in bf:
        P = 60.0 * FPS / bpm_f[f]
        tol = min(0.12 * P, 7.0)
        j = np.searchsorted(on_pk, f)
        cands = [k for k in (j - 1, j) if 0 <= k < len(on_pk) and abs(on_pk[k] - f) <= tol]
        if cands:
            k = max(cands, key=lambda k: on_s[k])
            beats.append(on_t[k]); supp.append(True); conf.append(min(1.0, on_s[k] / med_s))
        else:
            beats.append(f * hop / sr); supp.append(False); conf.append(0.0)
    beats, supp, conf = np.array(beats), np.array(supp), np.array(conf)
    # drop beats inside silence, then trim unsupported beats at both ends
    fi = np.clip(np.round(beats * sr / hop).astype(int), 0, len(active) - 1)
    keep = active[fi]
    beats, supp, conf = beats[keep], supp[keep], conf[keep]
    if supp.any():
        a, b = np.flatnonzero(supp)[[0, -1]]
        beats, supp, conf = beats[a:b + 1], supp[a:b + 1], conf[a:b + 1]
    # re-time interior unsupported beats on the line between supported neighbours
    idx = np.flatnonzero(supp)
    for i in np.flatnonzero(~supp):
        l, r = idx[idx < i], idx[idx > i]
        if len(l) and len(r):
            l, r = l[-1], r[0]
            beats[i] = beats[l] + (beats[r] - beats[l]) * (i - l) / (r - l)
            conf[i] = 0.3
    support = float(supp.mean()) if len(supp) else 0.0
    out["confidence"] = round(min(1.0, periodicity) * support, 3)
    out["beat_support"] = round(support, 3)
    if support < MIN_SUPPORT or len(beats) < 4:
        out.update(status="low_confidence", reason=f"only {support:.0%} of beats land on onsets")
        return out
    out["beats"] = [dict(t=round(float(t), 6), confidence=round(float(c), 3), onset=bool(s))
                    for t, c, s in zip(beats, conf, supp)]
    ibi = np.diff(beats)
    out["tempo_bpm"] = round(60.0 / float(np.median(ibi)), 3) if len(ibi) else None
    out["downbeats"] = estimate_downbeats(beats, F, meter)
    return out


def estimate_downbeats(beats, F, meter=4):
    """Pick the bar phase whose beats carry the most (low-band-weighted) accent. Always an estimate."""
    sr, hop = F["sr"], F["hop"]
    fi = np.clip(np.round(beats * sr / hop).astype(int), 0, len(F["flux"]) - 1)
    near = lambda x: np.array([x[max(0, i - 2):i + 3].max() for i in fi])
    acc = near(F["flux"]) / (F["flux"].std() + 1e-9) + 2 * near(F["lowflux"]) / (F["lowflux"].std() + 1e-9)
    if len(beats) < 2 * meter:
        return dict(estimated=True, confidence=0.0, meter=meter, times=[])
    score = np.array([acc[p::meter].mean() for p in range(meter)])
    order = np.argsort(score)[::-1]
    phase = int(order[0])
    conf = float((score[order[0]] - score[order[1]]) / (score[order[0]] + 1e-9))
    return dict(estimated=True, confidence=round(conf, 3), meter=meter,
                times=[round(float(t), 6) for t in beats[phase::meter]])


def analyze(samples, sr, **kw):
    """Pure entry point: mono/stereo float array (any length) -> result dict."""
    return analyze_features(features_from_array(samples, sr), **kw)


def analyze_file(path, **kw):
    r = analyze_features(features_from_file(path), **kw)
    r["source"] = str(path)
    return r


# ---------------------------------------------------------------- transforms (pure)
def halve(times, offset=0):
    """Half tempo: keep every other beat starting at index offset (0 or 1)."""
    return list(times[offset::2])


def double(times):
    """Double tempo: insert the midpoint between consecutive beats."""
    t = np.asarray(times, float)
    if len(t) < 2:
        return list(t)
    out = np.empty(2 * len(t) - 1)
    out[0::2], out[1::2] = t, (t[:-1] + t[1:]) / 2
    return out.tolist()


def shift_phase(times, fraction=0.5):
    """Move every beat by fraction of its local inter-beat interval (0.5 = onto the off-beats)."""
    t = np.asarray(times, float)
    if len(t) < 2:
        return list(t)
    ibi = np.diff(t)
    ibi = np.append(ibi, ibi[-1])
    if fraction < 0:
        ibi = np.insert(np.diff(t), 0, t[1] - t[0])
    return (t + fraction * ibi).tolist()


# ---------------------------------------------------------------- frames (the only quantizer)
def parse_fps(fps):
    """'24000/1001', '30', 30, Fraction -> Fraction. Note '29.97' parses as 2997/100, not 30000/1001."""
    return Fraction(fps) if not isinstance(fps, float) else Fraction(fps).limit_denominator(1001)


def times_to_frames(times, fps, mode="nearest"):
    """Source/comp seconds -> integer frame numbers, exact rational arithmetic.
    nearest: frame whose start is closest; floor: frame that contains the time."""
    f = parse_fps(fps)
    half = Fraction(1, 2) if mode == "nearest" else Fraction(0)
    return [math.floor(Fraction(t) * f + half) for t in times]


def frame_to_time(n, fps):
    return float(Fraction(n) / parse_fps(fps))


# ---------------------------------------------------------------- CLI
def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("audio")
    ap.add_argument("--fps", help="comp frame rate as a rational, e.g. 24000/1001, 30, 60")
    ap.add_argument("--meter", type=int, default=4)
    ap.add_argument("--min-bpm", type=float, default=60.0)
    ap.add_argument("--max-bpm", type=float, default=200.0)
    ap.add_argument("--half", type=int, choices=(0, 1), help="halve tempo keeping beats from this offset")
    ap.add_argument("--double", action="store_true")
    ap.add_argument("--shift", type=float, help="shift beats by this fraction of a beat (0.5 = off-beat)")
    ap.add_argument("--no-onsets", action="store_true", help="omit the onset list from the JSON")
    ap.add_argument("-o", "--output")
    a = ap.parse_args(argv)
    r = analyze_file(a.audio, bpm_min=a.min_bpm, bpm_max=a.max_bpm, meter=a.meter)
    t = [b["t"] for b in r["beats"]]
    applied = []
    if a.half is not None:
        t = halve(t, a.half); applied.append(f"half:{a.half}")
    if a.double:
        t = double(t); applied.append("double")
    if a.shift:
        t = shift_phase(t, a.shift); applied.append(f"shift:{a.shift}")
    if applied:  # transformed beats lose per-beat onset evidence
        r["beats"] = [dict(t=round(float(x), 6), confidence=None, onset=None) for x in t]
        r["transforms"] = applied
    if a.no_onsets:
        r.pop("onsets")
    if a.fps:
        f = parse_fps(a.fps)
        r["fps"] = f"{f.numerator}/{f.denominator}"
        r["beat_frames"] = times_to_frames([b["t"] for b in r["beats"]], f)
        r["downbeat_frames"] = times_to_frames(r["downbeats"]["times"], f)
    s = json.dumps(r, indent=1)
    if a.output:
        with open(a.output, "w", encoding="utf-8") as fh:
            fh.write(s)
    else:
        sys.stdout.write(s + "\n")
    return 0 if r["status"] != "error" else 1


if __name__ == "__main__":
    sys.exit(main())

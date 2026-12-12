# C. Audio timing: beat markers accurate enough to cut to

Date: 2026-12-12. Machine: Windows 11 Pro, Python 3.13.12, uv 0.12.3, ffmpeg 9.0.2 (gyan.dev full build). After Effects was not launched.

## 1. Bottom line

- **The prototype passes every strict test.** `worker/beats/beats.py` is a small DSP tracker that needs only numpy, scipy and ffmpeg, with no model weights. On every clean click and offset fixture it puts **every beat within ±1 frame at 23.976, 30 and 60 fps, with zero extras**. Median error is 0.3 ms, and 95% of beats are within 0.7 ms. Silence, −60 dBFS noise and −30 dBFS noise all give **zero beats**. Result: 10/10 strict fixtures pass.
- **The librosa baseline fails every strict click fixture at 60 fps.** That is librosa 1.0.1 `beat_track` with default settings, and part of the cause is a systematic **+18 ms late bias**. It also produced 41–43 "beats" in pure noise.
- **Musical patterns fail in the classic ways, and one click fixes each:**
  - The syncopated groove locks onto the off-beats; `--shift -0.5` fixes it.
  - Grooves with 8th-note hats below about 100 BPM come out at double tempo; `--half 0` fixes it. This was 95 BPM in the main set and 82 BPM held-out.
  - The tracker now keeps one metrical level per song, so any octave error is global and a single click fixes it.
- **Recommendation:**
  - Ship this DSP tracker as the default, with half, double and shift buttons in the UI.
  - Treat downbeats as estimates.
  - Add **beat_this** as an optional "accurate (music)" mode. Its code and weights are MIT; the small checkpoint is about 8 MB and the final one about 78 MB, and it needs CPU torch.
  - Decide on it only after scoring both trackers on real CC-BY music that you annotate yourself (section 9).
  - Do not ship madmom models (CC BY-NC-SA), aubio (GPL) or essentia (AGPL, and no Windows wheels).
- **No real music has been scored yet.** Every number below comes from seeded synthetic audio.

## 2. Files and how to run

All files are in `D:\Web-Projects\Ae Essentials plugin\worker\beats\`. The venv is `worker\.venv-beats`.

| File | Purpose |
|---|---|
| `beats.py` | Library and CLI. |
| `fixtures.py` | Seeded fixture generator (seed 20261212). Writes `fixtures/*.wav` and exact ground truth to `*.json`. |
| `evaluate.py` | Scorer. Writes `results/results.json` and `results/run_log.txt`. |
| `heldout.py` | Held-out check: new tempi and seeds, a 16th-note hat groove, MP3/AAC encodes, stereo 48 kHz. Writes `results/heldout_log.txt`. |
| `test_beats.py` | Assert-based self-checks for the pure functions. |

```
cd "D:\Web-Projects\Ae Essentials plugin\worker\beats"
..\.venv-beats\Scripts\python.exe beats.py song.wav --fps 24000/1001 -o song.beats.json
#   options: --meter 4  --min-bpm 60 --max-bpm 200  --half 0|1  --double  --shift 0.5|-0.5  --no-onsets
```

Python API (pure functions; times are float seconds from the first decoded sample):
- `analyze(samples, sr)` and `analyze_file(path)` return the result dict.
- `halve(times, offset)`, `double(times)` and `shift_phase(times, fraction)` are the tempo and phase transforms.
- `times_to_frames(times, "24000/1001", mode="nearest"|"floor")` is the **only quantizer**. It uses exact `Fraction` arithmetic, so 1 h at 23.976 fps gives frame 86314 with no drift.
- `frame_to_time(n, fps)` converts back.
- The string `"29.97"` parses as 2997/100, so pass the rational form.

Output JSON fields:
- `status`: `ok`, `silence` or `low_confidence`. Anything other than `ok` comes with a `reason`, and then `beats` is empty.
- `confidence`, `periodicity`, `beat_support`.
- `tempo_bpm` and `tempo_curve`, which is `[t, bpm]` per second.
- `onsets`: `{t, strength}`.
- `beats`: `{t, confidence, onset}`. `onset: false` marks a beat interpolated through a gap.
- `downbeats`: `{estimated: true, confidence, meter, times}`.
- With `--fps`, the output also has `beat_frames` and `downbeat_frames`.

Pipeline (`beats.py`):
1. ffmpeg decodes the audio at its native rate, mono f32, and streams it in **64k-sample chunks**.
2. Two envelopes are computed:
   - Spectral flux at 100 fps on log magnitude, with a superflux-style frequency max filter and N_FFT 1024. A separate flux below 200 Hz is kept as well.
   - A 32-sample (0.7 ms) energy envelope of a **pre-emphasised** signal.
3. Onsets are peak-picked from the flux, and each is moved to the steepest energy rise within ±35 ms.
4. Tempo comes from a comb-autocorrelation tempogram (8 s windows, 1 s hop, harmonics 1–4, ±1 frame tolerance).
   - Octave rule: a slow level is halved if the level twice as fast is at least 0.9 times as periodic.
   - One metrical level is chosen per song, and local tempo may move only within 1.45x of it.
   - A Viterbi path smooths the local tempo.
5. Ellis (2007) dynamic programming places beats on the local period, with tightness 100.
6. Each beat snaps to the strongest onset within min(12% of a beat, 70 ms).
7. Beats in silent frames are dropped, unsupported beats at either end are trimmed, and interior gaps are re-timed linearly.
8. The tracker abstains when:
   - every frame is below −60 dBFS RMS;
   - the median tempogram strength is below 0.30;
   - fewer than 50% of beats land on onsets.
9. The downbeat phase is the bar phase whose beats carry the most flux plus twice the low-band flux. It is always marked `estimated`.

**Memory:** only the envelopes are kept. tracemalloc shows a peak of 36 MB for the 10-minute 48 kHz file, which would be about 115 MB as decoded float32 audio. Short files peak at 5 MB. The 10-minute file takes 5–8 s on CPU; most of that is the Python dynamic-programming loop.

## 3. Pre-registered pass rule (written into `evaluate.py` before the first run)

- **Strict click fixtures:** at each of 24000/1001, 30 and 60 fps, quantize reference and estimate to the nearest frame. Every reference beat must match one-to-one within ±1 frame (recall = 1), and there must be **zero unmatched estimates**.
- **Silence fixtures:** zero beats.
- **Drum fixtures:** soft target only, F1@70 ms ≥ 0.95 with no half or double tempo.
- **Scoring window:** the whole clip, with no 5 s trim. The mir_eval default F-measure, which uses the 5 s trim, is shown next to it for comparison only.

Metrics reported:
- P/R/F1 at ±1 frame for each fps, and the fraction of exact-frame hits.
- P/R/F1 at ±70 ms.
- Median, p95 and mean signed absolute error.
- Metrical level, from the ratio of median inter-beat intervals.
- Extras before the first and after the last reference beat, and the first and last beat error.
- Drift: the slope of signed error over time, and late-minus-early error.
- Downbeat F at 70 ms.
- The best single correction (half, double or ±0.5 shift).

Matching uses `mir_eval.util.match_events`, which is a maximum one-to-one bipartite matching with an inclusive window.

## 4. Fixtures (seeded, exact ground truth = first sample of each hit / sr)

| Fixture | What it tests |
|---|---|
| click_060 / click_174 | Slow and fast tempo. At 174, half tempo is the classic error. |
| click_090_t0 | File trimmed exactly on a beat, so the first click is at sample 0. |
| click_120_offset | 1.2371 s of silence before the first beat. |
| click_128_trim | File starts 40% into a beat. |
| click_tempo_change | 100 BPM, then 130 BPM from about 20 s. |
| click_long_1273_48k | 10 min at 127.3 BPM, 48 kHz: drift, chunking and memory. |
| drums_halftime | 120 BPM groove with bars 9–16 in half-time feel. The ground-truth pulse stays at 120. |
| drums_syncopated | 105 BPM: kick on 1, &2 and &3, snare only on 4, hats accented off the beat. |
| drums_sparse_intro | 95 BPM: 8 bars of quiet shaker with a soft kick on each bar, then the full groove. |
| silence / noise_m60 / noise_m30 | Digital zero, and white noise at −60 and −30 dBFS RMS. |

Click fixtures use a 1 kHz click (1.5 kHz and louder on downbeats). Drum fixtures use a synthetic kick, snare and hat over a sustained chord pad. All 13 fixtures take 89 MB, most of it the 10-minute file. The held-out files take 22 MB.

## 5. Results (final code; `results/run_log.txt`)

| fixture | tracker | n ref/est | F1 ±1 frame @23.976 / 30 / 60 (extras@60) | F1 ±70 ms | mir_eval default F (5 s trim) | median / p95 abs err (ms) | level | first / last (ms) | verdict |
|---|---|---|---|---|---|---|---|---|---|
| click_060 | ours | 30/30 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.32 / 0.68 | ok | -0.0 / -0.5 | PASS |
| click_060 | librosa | 30/28 | 0.966 / 0.966 / 0.759 (x6) | 0.966 | 0.980 | 19.46 / 28.93 | ok | 1009.3 / -985.9 | FAIL |
| click_090_t0 | ours | 45/45 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.18 / 0.54 | ok | 0.0 / -0.0 | PASS |
| click_090_t0 | librosa | 45/42 | 0.966 / 0.966 / 0.782 (x8) | 0.966 | 1.000 | 17.87 / 27.91 | ok | 2020.1 / 16.7 | FAIL |
| click_120_offset | ours | 58/58 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.32 / 0.68 | ok | -0.6 / -0.3 | PASS |
| click_120_offset | librosa | 58/57 | 0.991 / 0.991 / 0.609 (x22) | 0.991 | 0.990 | 18.37 / 27.72 | ok | 16.8 / -480.0 | FAIL |
| click_128_trim | ours | 64/64 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.34 / 0.43 | ok | -0.4 / -0.2 | PASS |
| click_128_trim | librosa | 64/63 | 0.992 / 0.992 / 0.740 (x16) | 0.992 | 1.000 | 17.87 / 29.23 | ok | 485.0 / 25.1 | FAIL |
| click_174 | ours | 87/87 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.32 / 0.65 | ok | -0.6 / -0.2 | PASS |
| click_174 | librosa | 87/84 | 0.982 / 0.982 / 0.784 (x17) | 0.982 | 0.979 | 17.71 / 27.56 | ok | 16.1 / -1008.9 | FAIL |
| click_long_1273_48k | ours | 1273/1273 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.29 / 0.60 | ok | -0.3 / -0.3 | PASS |
| click_long_1273_48k | librosa | 1273/1273 | 1.000 / 1.000 / 0.772 (x290) | 1.000 | 1.000 | 18.17 / 28.64 | ok | 38.5 / 25.9 | FAIL |
| click_tempo_change | ours | 77/77 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.36 / 0.68 | ok | -0.3 / -0.6 | PASS |
| click_tempo_change | librosa | 77/87 | 0.659 / 0.659 / 0.524 (x44) | 0.659 | 0.712 | 16.89 / 28.28 | ok | 164.4 / 15.4 | FAIL |
| drums_halftime | ours | 96/96 | 1.000 / 1.000 / 1.000 (x0) | 1.000 | 1.000 | 0.32 / 0.66 | ok | -0.4 / -0.3 | soft ok |
| drums_halftime | librosa | 96/95 | 0.995 / 0.995 / 0.461 (x51) | 0.995 | 1.000 | 25.69 / 36.53 | ok | 516.3 / 13.4 | soft |
| drums_sparse_intro | ours | 96/192 | 0.667 / 0.667 / 0.667 (x96) | 0.667 | 0.667 | 0.34 / 0.66 | double | -0.4 / 315.6 | soft miss; `--half 0` gives F70 1.00 |
| drums_sparse_intro | librosa | 96/63 | 0.792 / 0.792 / 0.415 (x30) | 0.792 | 0.834 | 24.24 / 33.58 | ok | 20856.9 / 29.0 | soft |
| drums_syncopated | ours | 64/64 | 0 / 0 / 0 (x64) | 0.000 | 0.000 | - | ok (phase wrong) | 285.5 / 285.1 | soft miss; `--shift -0.5` gives F70 1.00 |
| drums_syncopated | librosa | 64/63 | 0 / 0 / 0 (x63) | 0.000 | 0.000 | - | ok (phase wrong) | 307.3 / -259.1 | soft |
| noise_m30 | ours / librosa | 0/0 vs 0/43 | - | - | - | - | - | - | PASS / FAIL |
| noise_m60 | ours / librosa | 0/0 vs 0/41 | - | - | - | - | - | - | PASS / FAIL |
| silence | ours / librosa | 0/0 vs 0/0 | - | - | - | - | - | - | PASS / PASS |

Other numbers from the run:
- **Drift** on the 10-minute file is −0.003 ms/min for ours and −0.005 ms/min for librosa. Neither tracker drifts.
- **librosa's mean signed error** is +17.5 to +19.2 ms on clicks and about +25 ms on drums. It is consistently late and loses or misplaces the first or last beat.
- **The 5 s trim matters.** mir_eval's default gives librosa 1.000 on click_090_t0 and click_128_trim, while the whole-window F1 is 0.966 and 0.992. The trim hides exactly the intro beats an editor cuts to.
- **Downbeat F@70 ms:** 1.00 on every click fixture and on drums_halftime; 0.67 on sparse_intro (because of the doubling); 0.00 on syncopated.
- **Strict result: 10/10 PASS** (`STRICT: 10/10 pass`).

**Held-out run** (`results/heldout_log.txt`, run once after the code was frozen):

| case | result |
|---|---|
| 143.7 BPM click, 48 kHz, −12 dB peak | 106/106, F1 1.000 at every fps with 0 extras. Downbeat F **0.00**: wrong bar phase, confidence 0.026. |
| 132 BPM groove with 16th-note hats, −12 dB | 80/80, F1 1.000 at every fps, downbeat F 1.00. |
| 82 BPM groove with 8th-note hats | **Double tempo** (164 BPM), F1 0.667. `--half` fixes it. |
| click_120_offset as MP3 (LAME 192k) | 58/58, F1 1.000, mean error −0.33 ms. ffmpeg compensates the encoder delay. |
| click_120_offset as AAC (m4a 192k) | 58/58, F1 1.000, mean error −0.33 ms. |
| drums_halftime as stereo 48 kHz (resampled) | 96/96, F1 1.000. |

**How the code got here** (honest history; the pass rule never changed):

- **Run 1: 6/10 strict.** Two bugs caused the failures:
  - (a) Windows were tested for "active" on the centre frame only, so sparse clicks gave periodicity 0 and the tracker abstained. This hit click_060, click_120_offset and click_tempo_change.
  - (b) The first frame's flux was forced to zero, so the onset at sample 0 was lost. This hit click_090_t0.
- **Run 2: 10/10 strict.** Changes made after seeing the drum fixtures, so they are post-hoc:
  - Replaced a half-lag penalty with the 0.9 octave rule.
  - Added pre-emphasis to the fine envelope. A bass pad's sine phase had been faking attacks 28 ms early, which cost 4 beats at 60 fps on drums_halftime.
  - Added one metrical level per song. Before this, sparse_intro flipped tempo octave mid-song, and a single "half" click only reached F 0.91.
- **Stopped tuning.** Further tuning on three synthetic drum fixtures would be overfitting, and the held-out run shows the octave weakness remains.

## 6. Research (accessed 2026-12-12)

Versions marked **(verified)** were installed and checked here. Everything else came from a web-research pass of PyPI, GitHub and the official docs, and was not installed.

| Tracker | Version / Python 3.13 | Licence (code / weights) | Weights, deps, compute | Personal / commercial |
|---|---|---|---|---|
| **librosa** `beat_track` (spectral-flux onset + tempo + Ellis DP) | 1.0.1 **(verified)**, installed on cp313 with numba 0.68.1 and llvmlite 0.50.0 (about 42 MB) [pypi](https://pypi.org/project/librosa/) | ISC, no weights | numba, scipy, scikit-learn, soxr (LGPL-2.1+), soundfile. Pays a JIT cost on first call. | Yes / yes. Our tracker does not depend on it; it is only the baseline in `evaluate.py`. |
| **madmom** DBNBeatTracker / DBNDownBeatTracker | PyPI 0.16.1 (2018) is source-only. The beat_this README says it supports only "Python<3.10 and numpy<1.20". Git main (PR #540, 2024) fixed NumPy 2 and Python 3.11–3.12, with CI on Linux only. Python 3.13 and Windows builds are **unverified** (needs MSVC and Cython; models are a git submodule). [repo](https://github.com/CPJKU/madmom), [PR 540](https://github.com/CPJKU/madmom/pull/540), [PR 559](https://github.com/CPJKU/madmom/pull/559) | Code BSD. **Models and data CC BY-NC-SA 4.0**, and commercial use means contacting JKU ([LICENSE](https://raw.githubusercontent.com/CPJKU/madmom/main/LICENSE)). | RNN plus DBN, runs on CPU. | Personal only (if it builds). The DBN code alone is BSD. |
| **beat_this** (ISMIR 2024) | 1.1.0 (2026-04-14), pure Python [pypi](https://pypi.org/project/beat-this/) | **MIT for code and weights**. The README warns that the training data includes copyrighted material ([repo](https://github.com/CPJKU/beat_this)). | Checkpoints: final0–2 about 78 MB each, small0–2 about 8.1 MB. Needs torch ≥2 and torchaudio; the CPU torch cp313 win wheel is about 127 MB. Gives beats and downbeats; the DBN is optional and needs madmom. CPU speed is unverified. | Yes / **yes, the best fit**. |
| **BeatNet** | 1.1.3 (2023). It pins `numba==0.54.1`, which needs Python <3.10, so it **will not install on 3.13**. [pypi](https://pypi.org/project/BeatNet/) | CC-BY-4.0 per the repo sidebar; whether that covers the weights is unverified ([repo](https://github.com/mjhydri/BeatNet)). | Weights under 9 MB. Needs torch and madmom. Has online/streaming and offline modes. | Would need a fork. |
| **aubio** | 0.4.9 (2019), no cp313 wheel, open Python 3.12 build issue (#394) [pypi](https://pypi.org/project/aubio/) | **GPL-3.0+** | C library, very light. | Personal yes. Commercial only under GPL terms. |
| **essentia** | 2.1b6.dev1438. **No Windows wheels at all**, and the docs say the Windows Python bindings are not supported ([install](https://essentia.upf.edu/installing.html)). | **AGPL-3.0** (proprietary licence available). MTG models are CC BY-NC-SA 4.0 ([models](https://essentia.upf.edu/models.html)). | | Not on Windows Python. Licence blocks commercial use. |
| allin1 | 1.1.0 (2023), MIT, weights 1.4 MB per fold ([repo](https://github.com/mir-aidj/all-in-one)) | MIT / MIT | Needs Demucs, NATTEN (built from source on Windows) and madmom. | Heavy on Windows CPU. |

Not available: "Beat This! Live" (arXiv 2611.34277) and AlignBeat (arXiv 2510.14391) are papers with no code or weights linked.

Contamination warning: beat_this final and small were trained on Ballroom, Hainsworth, SMC, Harmonix, GuitarSet, Candombe and others ([annotations](https://github.com/CPJKU/beat_this_annotations)). Any fair held-out test must use music you annotate yourself.

**mir_eval semantics** (0.8.2 **(verified)** from the installed source, `mir_eval/beat.py`):
- `trim_beats(beats, min_beat_time=5.0)` is at L57.
- `f_measure(..., f_measure_threshold=0.07)` is at L136, so the window is ±70 ms.
- `evaluate()` is at L715. It **trims both reference and estimate** at L742–743 unless you pass `min_beat_time`.
- Matching is `util.match_events`, which uses `_fast_hit_windows` with both window edges inclusive and then `_bipartite_match`, a one-to-one maximum matching.
- Precision is matches / estimates, recall is matches / references, and an empty estimate scores 0.

Upstream: [beat.py@8622613](https://github.com/mir-evaluation/mir_eval/blob/862261303e42a24bb7eec6333df03d7100af5f93/mir_eval/beat.py) and [util.py](https://github.com/mir-evaluation/mir_eval/blob/862261303e42a24bb7eec6333df03d7100af5f93/mir_eval/util.py).

**BeatEdit (mamoworld)**, public material only. The aescripts and FAQ pages returned 403, so this comes from search snippets and press:
- It detects beats automatically and offers to "create beat markers, animate sliders, animate layers, repeat keyframes".
- Beat thinning: "only every fourth beat, select beats randomly, or subdivide the beats".
- Markers can be moved and copied.
- The Premiere version writes markers to the timeline, can add markers at other rhythmic peaks, and stores markers in the audio file so AE can read them.
- Version 2.2.000 (2023) added coloured markers.
- No accuracy figure is published.
- Unverified: whether it shows beat-strength or bar hierarchy, BPM range options, or grid editing.
- Sources: [nofilmschool](https://nofilmschool.com/2019/06/animate-beat-after-effects-beatedit), [aescripts AE](https://aescripts.com/beatedit-for-after-effects/), [aescripts PPro](https://aescripts.com/beatedit-for-premiere-pro/).

What this means for our UI: present beats as markers, offer every-Nth and subdivide (which `halve` and `double` cover), and let the user nudge.

## 7. Unresolved limitations

1. **No real music has been scored.** All results are synthetic, and real mixes (reverb, soft attacks, rubato, swing) are untested.
2. **Octave choice.** Log-compressed flux makes 8th-note hats look as strong as kicks. Grooves below about 100 BPM with 8th-note hats come out double: 95 BPM in the main set, 82 BPM held-out. Within one song the error is consistent, so one half click fixes it.
3. **Off-beat-heavy syncopation locks to the off-beat phase.** librosa does the same. `--shift ±0.5` fixes it.
4. **Downbeat confidence is not calibrated.** A correct 174 BPM case scored 0.006 and a wrong held-out case scored 0.026. Meter is a parameter (default 4), not detected. Keep downbeats labelled "estimated", or take them from beat_this.
5. **Beat time means the steepest energy rise of the pre-emphasised signal.** For soft-attack material (pads, strings, vocals) this can differ from perceived onset by tens of milliseconds. Placing each estimate at the start of its 32-sample block adds a −0.3 ms bias, which is negligible.
6. **The abstention thresholds were set by reasoning.** They are −60 dBFS, periodicity 0.30 and support 0.50, and were checked only on synthetic noise and silence. A genuine intro quieter than −60 dBFS RMS gets no beats.
7. **AE's MP3/AAC decode offset is unverified.** ffmpeg trims encoder delay, as the MP3 and AAC held-out results show, but whether AE 17.5 trims the same priming samples is not known. Prefer WAV, or run the experiment below.
8. **Speed.** The dynamic-programming loop is O(frames × period) in pure Python, about 5–8 s for 10 minutes. That is acceptable for a background worker; vectorise or numba it if it becomes a problem.

## 8. Practical experiment for live AE (source time → comp time)

Goal: prove that markers computed from source-audio seconds land on the audible beats in a comp, for every way a layer can be offset.

1. In AE 17.5, create comps at 24000/1001, 30 and 60 fps.
2. Import `fixtures/click_120_offset.wav` and the MP3 and AAC copies from `heldout/`.
3. Make one layer per case:
   - (a) plain, with `startTime = 1.5`;
   - (b) trimmed, with `inPoint` set 3 s later;
   - (c) `stretch = 50` and (d) `stretch = 200`;
   - (e) time remap enabled with two keys, playing source 2 s→10 s over comp 0 s→16 s;
   - (f) nested inside a precomp that is itself offset by 0.75 s.
4. With ExtendScript, read `layer.startTime`, `inPoint`, `outPoint`, `stretch`, `timeRemapEnabled` and `comp.frameDuration`. Map each beat from source time *s* to comp time:
   - Without remap: `compT = startTime + s * stretch / 100`. Keep it only if `inPoint <= compT < outPoint`.
   - With remap: step through comp frames, take `timeRemap.valueAtTime(t, false)`, and invert by bracketing and interpolation. Whether stretch also applies under remap is an assumption to test.
   - Precomps: apply the mapping recursively through each precomp layer.
5. Quantize only at the end:
   - `n = times_to_frames([compT], fps)`, where fps is the exact rational inferred from `comp.frameDuration`, so 1001/24000 maps to 24000/1001.
   - Set the marker at `n * comp.frameDuration`.
   - Read it back with `Math.round(markerTime / frameDuration)`.
   - Also record whether `comp.displayStartTime` or a non-zero start timecode shifts anything. The assumption is that it shifts only the display.
6. **Check the loop.** Render each comp's audio to WAV from the render queue, run `beats.py` on the render, convert to frames, and compare with the predicted markers.
   - Pass: every marker within ±1 frame and no extras.
   - Comparing the MP3 and AAC layers against the WAV layer measures AE's decoder-delay handling directly (limitation 7).
7. Also record: `layer.audioActive`, audio at a comp/source sample-rate mismatch, and whether the marker APIs exist in 17.5. Layer markers use `property("Marker")`; for comp markers, check `comp.markerProperty`.

## 9. Real-music evaluation candidates (nothing downloaded)

| Source | Licence | Annotations | Note |
|---|---|---|---|
| Kevin MacLeod / incompetech (4–5 tracks, about 20 MB) | CC BY 4.0 ([incompetech](https://incompetech.com/)) | None. Tap and correct them yourself. | Best fit for an uncontaminated held-out set. |
| Freesound loops filtered to CC0 (10–20 loops, about 5 MB) | CC0 per sound; FSL10K lists the licence per loop ([Zenodo 3967852](https://zenodo.org/records/3967852)) | BPM tags | Downloading the originals needs a login (unverified). |
| Groove MIDI, MIDI only (3.1 MB) | CC BY 4.0 ([Magenta](https://magenta.tensorflow.org/datasets/groove)) | Exact tempo from the MIDI | Render it yourself. Drums only, and it is in beat_this's training data. |
| Candombe / GuitarSet | CC BY 4.0 (Zenodo [6533068](https://zenodo.org/records/6533068), [3371780](https://zenodo.org/records/3371780)) | Beats and downbeats | Each audio zip is about 650 MB, over budget, and both are in beat_this's training data. |
| Harmonix Set | Annotations MIT; audio not redistributable ([repo](https://github.com/urinieto/harmonixset)) | | Not usable. |
| GTZAN, Ballroom, RWC, SMC, Hainsworth | Unclear or non-redistributable audio | | Avoid. |

Plan: annotate 4 CC-BY tracks and 10 CC0 loops. Score beats.py and beat_this (small0 and final0) on them with `evaluate.score()` over the whole window, then decide whether "accurate mode" earns its torch dependency.

## 10. Commands run

```
uv venv .venv-beats --python 3.13            # in worker\
uv pip install numpy scipy mir_eval librosa  # numpy 2.5.5, scipy 1.18.1, mir_eval 0.8.2, librosa 1.0.1, numba 0.68.1, llvmlite 0.50.0, soundfile 0.14.0, soxr 1.2.0, scikit-learn 1.10.0
python fixtures.py
python evaluate.py --no-librosa              # run 1: 6/10 strict, bugs (a), (b)
python evaluate.py --no-librosa              # after fixes: 10/10 strict
python evaluate.py                           # with librosa; final results in results/run_log.txt, results/results.json
python heldout.py                            # once, after the code was frozen
python test_beats.py                         # prints "ok"
python beats.py fixtures\click_120_offset.wav --fps 24000/1001 --no-onsets -o results\cli_click_120_offset.json
```

## 11. Recommendation

1. **Use `beats.py` as the default worker.** It has no weights, its licence is clean (numpy and scipy are BSD), it uses bounded memory, it hits frame accuracy on clean material, and it abstains properly on silence and noise.
2. **Build the panel around corrections, not trust.** Show onsets and beats, with half (offset 0 or 1), double and ±½-beat shift as single clicks. Those three fixed every musical failure here.
3. **Label downbeats "estimated".** Let the user set bar 1 by clicking a beat.
4. **Next experiments, in order:**
   - (a) The live-AE mapping and decode experiment in section 8.
   - (b) Annotate the CC-BY/CC0 set and score beats.py against beat_this small0 (8 MB, MIT). Install with `uv pip install torch --index-url https://download.pytorch.org/whl/cpu` followed by `uv pip install beat_this`. That is about 130 MB of torch, which is why it was deferred here.
   - (c) If beat_this wins on real music, offer it as "accurate mode", keep beats.py for its onset refinement (it can snap beat_this's beats to refined onsets), and include the MIT notice.
5. **Never bundle madmom models** (CC BY-NC-SA), aubio (GPL) or essentia (AGPL) in anything distributed.

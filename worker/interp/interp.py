"""AI frame interpolation worker for AE Workbench: smooth slow motion without Twixtor (RIFE via rife-ncnn-vulkan).

  python worker\\interp\\interp.py status
  python worker\\interp\\interp.py estimate --src F --in S --out S (--factor N | --fps F) [--fast]
  python worker\\interp\\interp.py run      --src F --in S --out S (--factor N | --fps F) [--model rife-v4.6] [--fast]
                                            [--gpu ID] [--job-dir D]

in/out are seconds in the file's own timeline (frame k starts at k/fps); frames with in <= t < out are used.
run: NDJSON on stdout ({"type":"progress",stage,done,total,eta,note} / {"type":"result",...} / {"type":"error",...}),
PAUSE file in the job folder suspends the engine and ffmpeg until it is removed, outputs are staged in out.partial and
renamed to out. Temp frames live in <job>\\work and are deleted at the end; a job killed by Cancel leaves them, so every
run first sweeps the work folders of earlier interp jobs. status/estimate print one JSON object.
Exit codes: 0 done, 1 error, 2 refused (the message says why and nothing was written).

Pipeline: ffmpeg decodes the range to 8-bit PNG (colour matrix taken from the file's tags, HD defaults to BT.709) ->
rife-ncnn-vulkan interpolates in chunks (outputs at exactly k/factor between source frames) -> ffmpeg encodes each
finished chunk to ProRes 422 HQ while the next one is interpolated, then joins the parts by stream copy (.mov, tagged
with the same matrix). Result: factor x N frames at
factor x the source rate; the last factor-1 frames hold the final source frame so the clip is exactly factor x as long.
"""
import argparse, ctypes, glob, json, os, shutil, subprocess, sys, time
from ctypes import wintypes
from fractions import Fraction

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.join(os.path.dirname(HERE), "third_party", "rife-ncnn-vulkan")
EXE = os.path.join(ENGINE, "rife-ncnn-vulkan.exe")
DATA = os.environ.get("AEW_DATA_DIR") or os.path.join(os.path.expanduser("~"), "Documents", "AEWorkbench")
DEFAULT_MODEL = "rife-v4.6"
THREADS = "4:4:8"  # load:proc:save. Measured on the i5-12400F + RTX 3060 at 1080p: 1:2:2 12.4 s, 2:2:4 7.3 s, 4:4:8 5.3 s per 240 frames
# Output pixels per second, conservative (bench.json, RTX 3060: 1080p 2x 41 fps, 4x 32 fps, 8x 18.6 fps = 39-85 Mpx/s;
# fast mode 2x 84.5 fps at 960x540 = 44 Mpx/s), and the fixed cost per engine start (Vulkan + model load).
PX_PER_S = {"rife-v4.6": 40e6, "rife-v4": 40e6}
ENGINE_START_S = 3.2
LIMITS = {"max_factor": 8, "max_out_frames": 20000, "max_pixels": 4096 * 2304, "max_hours": 2.0, "reserve_bytes": 5e9}
PNG_BPP, PRORES_BPP = 3 * 0.6, 0.55  # bytes per pixel: 8-bit PNG of real footage (conservative), ProRes 422 HQ
CHUNK_OUT_BYTES = float(os.environ.get("AEW_INTERP_CHUNK_BYTES", 2.5e9))  # temp PNG budget for one chunk of engine output (two chunks exist at once)

_OUT = sys.stdout
sys.stdout = sys.stderr  # nothing but NDJSON may reach the panel


def emit(o):
    _OUT.write(json.dumps(o, separators=(",", ":")) + "\n"); _OUT.flush()


class Refused(Exception):
    pass


# ---------------------------------------------------------------- engine
def models():
    return sorted(os.path.basename(d) for d in glob.glob(os.path.join(ENGINE, "rife-v4*")) if os.path.isdir(d))  # only v4 models take arbitrary timesteps


def status():
    out = {"found": os.path.exists(EXE), "exe": EXE, "models": models(), "default_model": DEFAULT_MODEL, "gpu": None, "error": None}
    vf = os.path.join(ENGINE, "AEW-VERSION.txt")
    out["version"] = open(vf, encoding="utf-8").read().split()[0] if os.path.exists(vf) else None
    if not out["found"]:
        out["error"] = "Engine not installed. Press Download engine (about 430 MB from github.com/nihui/rife-ncnn-vulkan)."
        return out
    tmp = os.path.join(DATA, "cache", "interp-selftest")
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(os.path.join(tmp, "in")); os.makedirs(os.path.join(tmp, "out"))
    try:
        for i in range(2):  # two 64x64 frames: proves Vulkan, the GPU and the model load in about 3 s
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color=c=gray:s=64x64,drawbox=x={8 + 16 * i}:y=24:w=12:h=12:c=white:t=fill",
                            "-frames:v", "1", os.path.join(tmp, "in", f"{i:08d}.png")], check=True, capture_output=True, timeout=30)
        r = subprocess.run([EXE, "-i", os.path.join(tmp, "in"), "-o", os.path.join(tmp, "out"), "-n", "4",
                            "-m", os.path.join(ENGINE, DEFAULT_MODEL), "-f", "%08d.png"], capture_output=True, text=True, timeout=90)
        gpus = [l.split("]")[0].split(" ", 1)[1] for l in r.stderr.splitlines() if l.startswith("[") and "queueC" in l]
        if r.returncode or len(os.listdir(os.path.join(tmp, "out"))) != 4:
            out["error"] = "The engine cannot run on this PC (it needs a Vulkan GPU driver): " + (r.stderr.strip().splitlines() or ["no output"])[-1][:200]
        out["gpu"] = gpus[0] if gpus else None
    except (OSError, subprocess.SubprocessError) as e:
        out["error"] = f"The engine could not be started: {e}"
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return out


# ---------------------------------------------------------------- planning
def probe(src):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height,r_frame_rate,avg_frame_rate,nb_frames,duration,color_space,color_primaries,color_transfer,pix_fmt"
                        ":format=duration", "-of", "json", src], capture_output=True, text=True)
    j = json.loads(r.stdout or "{}")
    if r.returncode or not j.get("streams"):
        raise Refused("ffprobe could not read a video stream from this file" + (": " + r.stderr.strip()[:200] if r.stderr.strip() else ""))
    s = j["streams"][0]
    for key in ("color_space", "color_primaries", "color_transfer"):
        if s.get(key) in ("unknown", "unspecified", "reserved"):
            s[key] = None
    dur = float(s.get("duration") or j.get("format", {}).get("duration") or 0)
    return dict(w=int(s["width"]), h=int(s["height"]), fps=Fraction(s["r_frame_rate"]), vfr=s.get("r_frame_rate") != s.get("avg_frame_rate"),
                frames=int(s.get("nb_frames") or 0) or int(dur * Fraction(s["r_frame_rate"]) + 0.5),
                space=s.get("color_space"), primaries=s.get("color_primaries"), trc=s.get("color_transfer"), pix_fmt=s.get("pix_fmt"))


def factor_for_fps(src_fps, target):
    """Smallest whole factor (2..8) whose output rate the target rate divides exactly (24 -> 60 fps: 5x = 120 fps,
    the comp shows every 2nd frame). None when no such factor exists."""
    for f in range(2, LIMITS["max_factor"] + 1):
        k = float(src_fps) * f / target
        if k >= 1 - 1e-3 and abs(k - round(k)) < 1e-3:
            return f
    return None


def matrix(info):
    """(swscale matrix, ffmpeg colorspace tag, primaries, trc) used for both decode and encode, so colours round-trip."""
    sp = info["space"] or ("bt709" if info["h"] >= 720 else "smpte170m")  # untagged HD is BT.709 in AE and players
    m = {"bt709": "bt709", "smpte170m": "smpte170m", "bt470bg": "bt470", "bt2020nc": "bt2020", "bt2020c": "bt2020"}.get(sp, "bt709")
    tag = sp if sp in ("bt709", "smpte170m", "bt470bg", "bt2020nc") else "bt709"
    return m, tag, info["primaries"] or ("bt709" if tag == "bt709" else "smpte170m"), info["trc"] or ("bt709" if tag == "bt709" else "smpte170m")


def plan(a):
    if not os.path.isfile(a.src):
        raise Refused(f"Source file not found: {a.src}")
    info = probe(a.src)
    fps = info["fps"]
    if a.factor:
        f = int(a.factor)
        if not 2 <= f <= LIMITS["max_factor"]:
            raise Refused(f"Factor must be 2 to {LIMITS['max_factor']}")
    else:
        f = factor_for_fps(fps, a.fps)
        if not f:
            raise Refused(f"No whole factor up to {LIMITS['max_factor']}x turns {float(fps):.3f} fps into a multiple of {a.fps:g} fps. Pick 2x, 4x or 8x.")
    first = max(0, round(a.inp * fps)); last = round(a.out * fps) - 1
    if info["frames"]:
        last = min(last, info["frames"] - 1)
    n = last - first + 1
    model = a.model or DEFAULT_MODEL
    w, h = (info["w"] // 4 * 2, info["h"] // 4 * 2) if a.fast else (info["w"], info["h"])
    out_frames = n * f
    k = max(1, int(CHUNK_OUT_BYTES / (w * h * PNG_BPP) // f))  # source intervals per engine run
    chunks = max(1, -(-(n - 1) // k))
    est_s = out_frames * w * h / PX_PER_S.get(model, 40e6) + chunks * ENGINE_START_S + n * info["w"] * info["h"] / 400e6
    need = n * w * h * PNG_BPP + 2 * min(k, max(1, n - 1)) * f * w * h * PNG_BPP + out_frames * info["w"] * info["h"] * PRORES_BPP * (2 if chunks > 1 else 1)  # concat copies the parts
    job_root = a.job_dir or os.path.join(DATA, "jobs")
    os.makedirs(job_root, exist_ok=True)
    free = shutil.disk_usage(job_root).free
    p = dict(src=a.src, w=info["w"], h=info["h"], work_w=w, work_h=h, fps=f"{fps.numerator}/{fps.denominator}", fps_value=float(fps),
             out_fps=f"{(fps * f).numerator}/{(fps * f).denominator}", out_fps_value=float(fps * f), factor=f, model=model, fast=bool(a.fast),
             first=first, last=last, frames=n, out_frames=out_frames, chunk=k, chunks=chunks, est_seconds=round(est_s),
             disk_need=int(need), disk_free=int(free), vfr_suspect=info["vfr"], pix_fmt=info["pix_fmt"], matrix=matrix(info), refusal=None)
    why = None
    if not os.path.exists(EXE):
        why = "The interpolation engine is not installed. Press Download engine (about 430 MB from github.com/nihui/rife-ncnn-vulkan)."
    elif n < 2:
        why = "The range holds fewer than 2 source frames; there is nothing to interpolate between."
    elif info["w"] * info["h"] > LIMITS["max_pixels"]:
        why = f"{info['w']}x{info['h']} is larger than 4K; scale or crop it first (or precompose at 4K)."
    elif model not in models():
        why = f"Model {model} is not installed (found: {', '.join(models()) or 'none'})."
    elif out_frames > LIMITS["max_out_frames"]:
        why = f"{out_frames} output frames is more than the {LIMITS['max_out_frames']} limit. Trim the layer or use a smaller factor."
    elif est_s > LIMITS["max_hours"] * 3600:
        why = f"About {est_s / 3600:.1f} h of GPU time (limit {LIMITS['max_hours']:g} h). Trim the layer, use fast mode or a smaller factor."
    elif need + LIMITS["reserve_bytes"] > free:
        why = f"Needs about {need / 1e9:.1f} GB of disk plus a 5 GB reserve; {free / 1e9:.1f} GB free on the jobs drive."
    p["refusal"] = why
    return p


# ---------------------------------------------------------------- process control (PAUSE suspends the children)
def _nt(pid, fn):
    k = ctypes.windll.kernel32
    k.OpenProcess.restype = wintypes.HANDLE
    h = k.OpenProcess(0x0800, False, pid)  # PROCESS_SUSPEND_RESUME
    if h:
        getattr(ctypes.windll.ntdll, fn)(wintypes.HANDLE(h)); k.CloseHandle(wintypes.HANDLE(h))


class Job:
    def __init__(self, d, p):
        self.dir, self.p, self.paused, self.paused_s, self.t0 = d, p, False, 0.0, time.perf_counter()
        self.pause_file = os.path.join(d, "PAUSE")
        self.procs = []

    def tick(self):
        """Honour PAUSE. Returns True while paused."""
        want = os.path.exists(self.pause_file)
        if want != self.paused:
            for pr in self.procs:
                if pr.poll() is None:
                    _nt(pr.pid, "NtSuspendProcess" if want else "NtResumeProcess")
            self.paused = want
            if want:
                self._ps = time.perf_counter()
                emit({"type": "progress", "stage": "paused", "done": 0, "total": 0, "note": "paused (remove PAUSE or press Resume)"})
            else:
                self.paused_s += time.perf_counter() - self._ps
        return self.paused

    def wait(self, pr, on_tick):
        while pr.poll() is None:
            if not self.tick():
                on_tick()
            time.sleep(0.3)
        return pr.returncode


def count(d):
    try:
        return sum(1 for e in os.scandir(d) if e.name.endswith(".png"))
    except OSError:
        return 0


def tail(f, n=3):
    try:
        with open(f, encoding="utf-8", errors="replace") as fh:
            return " | ".join(l.strip() for l in fh.read().splitlines()[-n:] if l.strip())
    except OSError:
        return ""


def sweep(job_dir):
    """Remove temp frames of earlier interp jobs that were killed by Cancel (the panel runs one job at a time)."""
    for d in glob.glob(os.path.join(os.path.dirname(job_dir), "interp-*")):
        if os.path.normcase(d) != os.path.normcase(job_dir):
            for sub in ("work", "out.partial"):
                shutil.rmtree(os.path.join(d, sub), ignore_errors=True)


def run(a):
    p = plan(a)
    if p["refusal"]:
        raise Refused(p["refusal"])
    job = a.job_dir or os.path.join(DATA, "jobs", "interp-" + time.strftime("%Y%m%d-%H%M%S"))
    os.makedirs(job, exist_ok=True); sweep(job)
    work, part, final = os.path.join(job, "work"), os.path.join(job, "out.partial"), os.path.join(job, "out")
    for d in (work, part, final):
        shutil.rmtree(d, ignore_errors=True)
    os.makedirs(os.path.join(work, "src")); os.makedirs(part)
    J = Job(job, p)
    n, f, k, mtx = p["frames"], p["factor"], p["chunk"], p["matrix"]
    fps = Fraction(p["fps"]); total_out = p["out_frames"]
    timings = {}
    try:
        # 1. decode the range (accurate seek: the first frame at or after (first - 0.5) / fps is frame `first`)
        t = time.perf_counter()
        vf = f"scale={p['work_w']}:{p['work_h']}:flags=lanczos:in_color_matrix={mtx[0]}:in_range=auto,format=rgb24"
        with open(os.path.join(job, "decode.log"), "w") as log:
            pr = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(0.0, float((p['first'] - Fraction(1, 2)) / fps)):.6f}",
                                   "-i", p["src"], "-frames:v", str(n), "-vf", vf, "-fps_mode", "passthrough", "-start_number", "0",
                                   os.path.join(work, "src", "%08d.png")], stdout=log, stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
        J.procs = [pr]
        rc = J.wait(pr, lambda: emit({"type": "progress", "stage": "decode", "done": count(os.path.join(work, "src")), "total": n,
                                      "eta": p["est_seconds"], "note": "decoding source frames"}))
        got = count(os.path.join(work, "src"))
        if rc or got < 2:
            raise RuntimeError("ffmpeg could not decode the source range: " + (tail(os.path.join(job, "decode.log")) or f"{got} frames"))
        if got < n:  # the file is shorter than its header claimed: interpolate what exists
            n = got; total_out = n * f
        timings["decode_s"] = round(time.perf_counter() - t, 2)

        # 2+3. interpolate chunk by chunk (inputs s..e, engine asked for (e-s+1)*f frames -> output i sits at s + i/f);
        # each finished chunk is encoded to its own ProRes segment while the engine works on the next one.
        up = f"scale={p['w']}:{p['h']}:flags=lanczos:" if p["fast"] else "scale="
        enc_args = ["-vf", f"{up}out_color_matrix={mtx[0]}:out_range=tv,format=yuv422p10le,"  # setparams: PNG frames carry sRGB tags that override -color_trc
                    f"setparams=range=tv:colorspace={mtx[1]}:color_primaries={mtx[2]}:color_trc={mtx[3]}", "-c:v", "prores_aw", "-profile:v", "3",
                    "-vendor", "apl0", "-colorspace", mtx[1], "-color_primaries", mtx[2], "-color_trc", mtx[3]]
        enc, segs, done_before, s, c = None, [], 0, 0, 0
        nchunks = -(-(n - 1) // k)
        interp_t0 = time.perf_counter()

        def wait_enc():
            if enc and J.wait(enc, lambda: None):
                raise RuntimeError("The ProRes encoder stopped: " + (tail(os.path.join(job, "encode.log")) or "no message"))

        while s < n - 1:
            e = min(s + k, n - 1); cnt = e - s + 1; last_chunk = e == n - 1
            cdir = os.path.join(work, f"c{c}"); cin, cout = os.path.join(cdir, "in"), os.path.join(cdir, "out")
            os.makedirs(cin); os.makedirs(cout)
            for i in range(s, e + 1):
                os.link(os.path.join(work, "src", f"{i:08d}.png"), os.path.join(cin, f"{i - s:08d}.png"))
            args = [EXE, "-i", cin, "-o", cout, "-n", str(cnt * f), "-m", os.path.join(ENGINE, p["model"]), "-j", THREADS, "-f", "%08d.png"]
            if p["work_w"] * p["work_h"] > 2560 * 1440:
                args.append("-u")  # RIFE's UHD mode (flow at half resolution) is its own recommendation for 4K
            if a.gpu is not None:
                args += ["-g", str(a.gpu)]
            with open(os.path.join(job, "engine.log"), "a") as log:
                pr = subprocess.Popen(args, stdout=log, stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
            J.procs = [pr] + ([enc] if enc else [])

            def prog():
                d = done_before + min(count(cout), cnt * f)
                el = time.perf_counter() - interp_t0 - J.paused_s
                rate = d / el if el > 2 and d else PX_PER_S.get(p["model"], 40e6) / (p["work_w"] * p["work_h"])
                emit({"type": "progress", "stage": "interpolate", "done": d, "total": total_out, "eta": round((total_out - d) / rate) if rate else None,
                      "note": f"interpolating {f}x" + (f", part {c + 1} of {nchunks}" if nchunks > 1 else "")})
            rc = J.wait(pr, prog)
            made = count(cout)
            if rc or made != cnt * f:
                raise RuntimeError(f"The interpolation engine stopped (exit {rc}, {made} of {cnt * f} frames): " + (tail(os.path.join(job, "engine.log")) or "no message"))
            keep = cnt * f if last_chunk else (cnt - 1) * f  # the tail of a non-final chunk is the next chunk's first frame
            shutil.rmtree(cin, ignore_errors=True)
            wait_enc()  # one encoder at a time keeps at most two chunks of PNGs on disk
            if c:
                shutil.rmtree(os.path.join(work, f"c{c - 1}"), ignore_errors=True)
            segs.append(os.path.join(part, f"seg{c:04d}.mov"))
            with open(os.path.join(job, "encode.log"), "a") as log:
                enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-framerate", p["out_fps"], "-start_number", "1", "-i", os.path.join(cout, "%08d.png"),
                                        "-frames:v", str(keep)] + enc_args + [segs[-1]], stdout=log, stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
            done_before += keep; s = e; c += 1
        timings["interp_s"] = round(time.perf_counter() - interp_t0 - J.paused_s, 2)
        t_tail = time.perf_counter()
        emit({"type": "progress", "stage": "encode", "done": total_out, "total": total_out, "eta": None, "note": "writing ProRes 422 HQ"})
        J.procs = [enc]; wait_enc()
        out_file = os.path.join(part, "result.mov")
        if len(segs) == 1:
            os.replace(segs[0], out_file)
        else:  # stream copy: lossless and fast
            lst = os.path.join(part, "segments.txt")
            with open(lst, "w", encoding="utf-8") as fh:
                fh.writelines(f"file '{x.replace(chr(92), '/')}'\n" for x in segs)
            with open(os.path.join(job, "encode.log"), "a") as log:
                pr = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", out_file],
                                      stdout=log, stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
            J.procs = [pr]
            if J.wait(pr, lambda: None):
                raise RuntimeError("Joining the ProRes parts failed: " + tail(os.path.join(job, "encode.log")))
            for x in segs + [lst]:
                os.remove(x)
        timings["encode_tail_s"] = round(time.perf_counter() - t_tail, 2)
        timings["total_s"] = round(time.perf_counter() - J.t0 - J.paused_s, 2)
        timings["interp_fps"] = round(total_out / timings["interp_s"], 1) if timings["interp_s"] else None
        os.replace(part, final)
        res = dict(type="result", status="done", file=os.path.join(final, "result.mov"), frames=total_out, factor=f, fps=p["fps"],
                   fps_value=p["fps_value"], out_fps=p["out_fps"], out_fps_value=p["out_fps_value"], width=p["w"], height=p["h"],
                   model=p["model"], fast=p["fast"], first_frame=p["first"], source_frames=n, source=p["src"], codec="ProRes 422 HQ 10-bit (ffmpeg prores_aw)",
                   matrix=mtx[1], vfr_suspect=p["vfr_suspect"], timings=timings)
        with open(os.path.join(final, "result.json"), "w", encoding="utf-8") as fh:
            json.dump(res, fh, indent=1)
        return res
    finally:
        for pr in J.procs:
            if pr.poll() is None:
                pr.kill()
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(part, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["status", "estimate", "run"])
    ap.add_argument("--src"); ap.add_argument("--in", dest="inp", type=float, default=0.0); ap.add_argument("--out", type=float, default=1e9)
    ap.add_argument("--factor", type=int); ap.add_argument("--fps", type=float); ap.add_argument("--model"); ap.add_argument("--fast", action="store_true")
    ap.add_argument("--gpu", type=int); ap.add_argument("--job-dir")
    a = ap.parse_args()
    try:
        if a.cmd == "status":
            emit(status()); return 0
        if not a.src or not (a.factor or a.fps):
            raise Refused("--src and --factor (or --fps) are required")
        if a.cmd == "estimate":
            emit(plan(a)); return 0
        emit(run(a)); return 0
    except Refused as e:
        emit({"type": "error", "code": "refused", "message": str(e)}); return 2
    except Exception as e:
        emit({"type": "error", "code": "error", "message": str(e)}); return 1


if __name__ == "__main__":
    sys.exit(main())

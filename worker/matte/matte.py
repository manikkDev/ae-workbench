"""Local video matte worker for the AE Workbench panel (SAM 2.1 + optional ViTMatte soft alpha).

  <venv>\\Scripts\\python.exe worker\\matte\\matte.py {frame|preview|final} --job <jobs\\<id>\\job.json>

Protocol (docs/CONTRACTS.md): NDJSON on stdout (progress / result / error), PAUSE file checked
between chunks, outputs staged in out.partial and renamed to out. The job.json schema and the
result JSON are documented in docs/research/h-matte-worker.md section "Panel contract".
Exit codes: 0 done, 1 error, 3 pending (no GPU / not enough memory; the reason is in the result).
"""
import argparse, ctypes, glob, hashlib, json, msvcrt, os, shutil, subprocess, sys, time, traceback
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from ctypes import wintypes

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
WORKER = os.path.dirname(HERE)
MODELS = os.path.join(WORKER, "models")
SAM2_DIR = os.path.join(WORKER, "third_party", "sam2")
SAM2_COMMIT = "2b90b9f5ceec907a1c18123530e92e794ad901a4"
WORKER_VERSION = "1.0.0"
SAM_RES, LOWRES = 1024, 256
GB, MB = 1 << 30, 1 << 20
SEGMENTERS = {"base_plus": ("configs/sam2.1/sam2.1_hiera_b+.yaml", "sam2.1_hiera_base_plus.pt"),
              "tiny": ("configs/sam2.1/sam2.1_hiera_t.yaml", "sam2.1_hiera_tiny.pt")}
# Process VRAM incl. CUDA context measured on the RTX 3060 at 1080p was 1.0-1.5 GB; these add headroom for 4K crops.
VRAM_NEED_GB = {"preview": 1.5, "final_binary": 2.0, "final_soft": 3.0}
DEFAULTS = {
    "alpha": "binary",            # final: "soft" (ViTMatte from a trimap) | "binary" (SAM mask + feather)
    "output": "separate",         # "separate" (one folder per object) | "combined" | "both"
    "feather_px": 1.0,            # binary mode: Gaussian sigma in px at the source resolution
    "trimap": {"r_in": 16, "r_out": 40},  # soft mode, px at 1080p, scaled with height (sweep: h-matte-worker.md)
    "chunk": {"frames": 0, "overlap": 16},  # frames 0 = sized from free RAM/VRAM
    "cuts": {"detect": True, "threshold": 0.12},
    "preview": {"model": "tiny", "short_side": 540, "stride": 1},
    "suspect": {"confidence_min": 0.5, "area_jump": 0.35, "join_iou_min": 0.85},
    "vram_reserve_gb": 3.0, "ram_reserve_gb": 1.5, "wait_for_memory_s": 600,
}

_OUT = sys.stdout
sys.stdout = sys.stderr  # library prints (hydra, tqdm, warnings) must never corrupt the NDJSON stream


def emit(obj):
    _OUT.write(json.dumps(obj, separators=(",", ":")) + "\n")
    _OUT.flush()


def progress(done, total, note, **kw):
    emit({"type": "progress", "done": done, "total": total, "note": note, **kw})


class JobError(Exception):
    def __init__(self, msg, code="precondition"):
        super().__init__(msg)
        self.code = code


class Pending(Exception):
    def __init__(self, reason, limit=None):
        super().__init__(reason)
        self.limit = limit


def sha_json(o):
    return hashlib.sha256(json.dumps(o, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def sha_file(p):
    with open(p, "rb") as fh:
        return hashlib.file_digest(fh, "sha256").hexdigest()


def deep_merge(base, over):
    out = dict(base)
    for k, v in (over or {}).items():
        out[k] = deep_merge(base[k], v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return out


# ---------------------------------------------------------------- memory probes (psutil is not installed)
class _MEMSTATUS(ctypes.Structure):
    _fields_ = [("dwLength", wintypes.DWORD), ("dwMemoryLoad", wintypes.DWORD), ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong), ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong), ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]


class _PMC(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + \
               [(n, ctypes.c_size_t) for n in ("PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage",
                                               "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage",
                                               "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage")]


def free_ram():
    m = _MEMSTATUS(); m.dwLength = ctypes.sizeof(m)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.ullAvailPhys


def free_vram():
    """Device-wide free VRAM. Under WDDM cudaMemGetInfo ignores other processes (it reported 8.7 GB free while
    nvidia-smi showed 2.0 GB), so take the smaller of it and nvidia-smi's NVML figure."""
    import torch
    f = torch.cuda.mem_get_info()[0]
    try:
        r = subprocess.run(["nvidia-smi", "-i", "0", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=10)
        f = min(f, int(r.stdout.split()[0]) * MB)
    except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
        pass  # shortcut: no nvidia-smi -> trust cudaMemGetInfo; fine unless another process holds the GPU
    return f


def peak_ram():
    k = ctypes.windll.kernel32
    k.GetCurrentProcess.restype = wintypes.HANDLE
    k.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(_PMC), wintypes.DWORD]
    p = _PMC(); p.cb = ctypes.sizeof(p)
    k.K32GetProcessMemoryInfo(k.GetCurrentProcess(), ctypes.byref(p), p.cb)
    return p.PeakWorkingSetSize


# ---------------------------------------------------------------- source probing and decoding
def probe(src, cache_dir):
    st = os.stat(src)
    ident = {"path": os.path.normcase(os.path.abspath(src)), "size": st.st_size, "mtime_ns": st.st_mtime_ns}
    pc = os.path.join(cache_dir, "probe", sha_json(ident)[:16] + ".json")
    if os.path.exists(pc):
        with open(pc, encoding="utf-8") as fh:
            return json.load(fh)
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                        "stream=codec_name,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_read_frames"
                        ":stream_side_data=rotation", "-of", "json", src], capture_output=True, text=True)
    if r.returncode or not json.loads(r.stdout or "{}").get("streams"):
        raise JobError(f"ffprobe could not read a video stream: {r.stderr.strip()[:300]}", "source")
    s = json.loads(r.stdout)["streams"][0]
    rot = next((int(sd["rotation"]) for sd in s.get("side_data_list", []) if "rotation" in sd), 0)
    w, h = (s["height"], s["width"]) if abs(rot) % 180 == 90 else (s["width"], s["height"])  # ffmpeg autorotates
    info = dict(ident, codec=s.get("codec_name"), w=w, h=h, pix_fmt=s.get("pix_fmt"), rotation=rot,
                r_frame_rate=s.get("r_frame_rate"), avg_frame_rate=s.get("avg_frame_rate"),
                nb_read_frames=int(s.get("nb_read_frames") or 0))
    info["vfr_suspect"] = info["r_frame_rate"] != info["avg_frame_rate"]
    os.makedirs(os.path.dirname(pc), exist_ok=True)
    with open(pc, "w", encoding="utf-8") as fh:
        json.dump(info, fh)
    return info


class Reader:
    """Frame-exact sequential decode: frame k is the k-th decoded frame (ffmpeg passthrough, no timestamps)."""

    def __init__(self, src, w, h, out_w=None, out_h=None, gray=False):
        self.w, self.h = out_w or w, out_h or h
        self.c = 1 if gray else 3
        vf = [f"scale={self.w}:{self.h}:flags=area"] if (self.w, self.h) != (w, h) else []
        if gray:
            vf.append("format=gray")
        cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", src, "-map", "0:v:0", "-fps_mode", "passthrough"]
        cmd += (["-vf", ",".join(vf)] if vf else []) + ["-f", "rawvideo", "-pix_fmt", "gray" if gray else "rgb24", "-"]
        self.p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
        self.n = 0  # index of the next frame
        self.secs = 0.0

    def read(self):
        t0 = time.perf_counter()
        size = self.w * self.h * self.c
        buf = bytearray(size)
        mv, got = memoryview(buf), 0
        while got < size:
            k = self.p.stdout.readinto(mv[got:])
            if not k:
                break
            got += k
        self.secs += time.perf_counter() - t0
        if got < size:
            return None
        self.n += 1
        a = np.frombuffer(buf, np.uint8)
        return a.reshape(self.h, self.w) if self.c == 1 else a.reshape(self.h, self.w, 3)

    def close(self):
        if self.p.poll() is None:
            self.p.kill()
        self.p.wait()


def detect_cuts(src, info, first, last, thr):
    """Hard cuts from the mean abs difference of 64x36 grey thumbnails; a cut at t starts a new shot at t."""
    r = Reader(src, info["w"], info["h"], 64, 36, gray=True)
    prev, d = None, {}
    try:
        for t in range(last + 1):
            g = r.read()
            if g is None:
                break
            g = g.astype(np.float32)
            if prev is not None and t > first:
                d[t] = float(np.abs(g - prev).mean() / 255)
            prev = g
    finally:
        r.close()
    cuts = []
    for t, v in d.items():
        around = [d[u] for u in range(t - 8, t + 9) if u != t and u in d]
        if v > thr and v > 3 * (float(np.median(around)) if around else 0):
            cuts.append(t)
    return cuts


def proxy_size(w, h, short):
    s = min(1.0, short / min(w, h))
    return max(2, int(round(w * s / 2)) * 2), max(2, int(round(h * s / 2)) * 2)


# ---------------------------------------------------------------- job parsing
def load_job(path):
    with open(path, encoding="utf-8") as fh:
        job = json.load(fh)
    if not isinstance(job, dict) or not isinstance(job.get("source"), dict) or not job["source"].get("path"):
        raise JobError("job.source.path is required")
    if not os.path.isfile(job["source"]["path"]):
        raise JobError(f"source not found: {job['source']['path']}", "source")
    job["_dir"] = os.path.dirname(os.path.abspath(path))
    job["settings"] = deep_merge(DEFAULTS, job.get("settings"))
    s = job["settings"]
    if s["alpha"] not in ("soft", "binary") or s["output"] not in ("separate", "combined", "both"):
        raise JobError("settings.alpha must be soft|binary and settings.output separate|combined|both")
    if s["preview"]["model"] not in SEGMENTERS:
        raise JobError("settings.preview.model must be tiny|base_plus")
    return job


def norm_prompts(job, info):
    """-> {obj_id: {frame: {"points": [[x,y,l]..], "box": [x0,y0,x1,y1]|None}}} in 0..1 coordinates."""
    px = job.get("coords", "normalized") == "pixels"
    W, H = info["w"], info["h"]
    out, labels = OrderedDict(), {}
    objs = job.get("objects") or []
    if not objs:
        raise JobError("job.objects must list at least one object with prompts")
    for o in objs:
        oid = o.get("id")
        if not isinstance(oid, int) or oid < 0 or oid in out:
            raise JobError(f"object id must be a unique non-negative integer: {oid!r}")
        labels[oid] = str(o.get("label", f"obj{oid}"))
        per = {}
        for p in o.get("prompts") or []:
            f = p.get("frame")
            if not isinstance(f, int) or not 0 <= f < info["nb_read_frames"]:
                raise JobError(f"object {oid}: prompt frame {f!r} outside 0..{info['nb_read_frames'] - 1}")
            e = per.setdefault(f, {"points": [], "box": None})
            for pt in p.get("points") or []:
                x, y, l = float(pt[0]), float(pt[1]), int(pt[2])
                if l not in (0, 1):
                    raise JobError(f"object {oid}: point label must be 1 (include) or 0 (exclude)")
                x, y = (x / W, y / H) if px else (x, y)
                if not (-0.01 <= x <= 1.01 and -0.01 <= y <= 1.01):
                    raise JobError(f"object {oid}: point {pt} outside the frame")
                e["points"].append([min(max(x, 0.0), 1.0), min(max(y, 0.0), 1.0), l])
            if p.get("box") is not None:
                b = [float(v) for v in p["box"]]
                b = [b[0] / W, b[1] / H, b[2] / W, b[3] / H] if px else b
                if not (b[2] > b[0] and b[3] > b[1]):
                    raise JobError(f"object {oid}: box must be [x0,y0,x1,y1] with x1>x0, y1>y0")
                e["box"] = [min(max(v, 0.0), 1.0) for v in b]
        if not per:
            raise JobError(f"object {oid} has no prompts")
        out[oid] = dict(sorted(per.items()))
    return out, labels


def complete(pr):
    """A prompt that defines an object on its own (box or an include point); exclude-only clicks are corrections."""
    return pr["box"] is not None or any(p[2] == 1 for p in pr["points"])


# ---------------------------------------------------------------- models
class LazyImages:
    """SAM 2 only indexes inference_state['images']: keep uint8 1024^2 frames on the CPU (3 MB each)."""

    def __init__(self, frames, dev):
        import torch
        self.f, self.dev, self.torch = frames, dev, torch
        self.mean = torch.tensor([0.485, 0.456, 0.406], device=dev).view(3, 1, 1)
        self.std = torch.tensor([0.229, 0.224, 0.225], device=dev).view(3, 1, 1)

    def __len__(self):
        return len(self.f)

    def __getitem__(self, i):
        t = self.torch.from_numpy(self.f[i]).to(self.dev).permute(2, 0, 1).float().div_(255)
        return (t - self.mean) / self.std


def load_sam(name):
    import torch
    sys.path.insert(0, SAM2_DIR)
    import sam2.sam2_video_predictor as svp
    from sam2.build_sam import build_sam2_video_predictor
    svp.load_video_frames = lambda video_path, **kw: video_path  # we hand init_state (images, H, W) directly
    cfg, ck = SEGMENTERS[name]
    # corrections on already-tracked frames become conditioning memory for the rest of the chunk
    return build_sam2_video_predictor(cfg, os.path.join(MODELS, ck), device="cuda",
                                      hydra_overrides_extra=["++model.add_all_frames_to_correct_as_cond=true"])


def load_vitmatte():
    import torch
    from transformers import VitMatteForImageMatting
    return VitMatteForImageMatting.from_pretrained(os.path.join(MODELS, "vitmatte-small"),
                                                   dtype=torch.float16).cuda().eval()


def disk(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def vitmatte_alpha(model, rgb, mask, r_in, r_out):
    """Trimap from the SAM mask (eroded r_in = fg, dilated r_out = bg limit), ViTMatte on the band's bbox crop."""
    import torch
    import torch.nn.functional as F
    m8 = mask.astype(np.uint8)
    if not m8.any():
        return np.zeros(mask.shape, np.float32)
    fg, outer = cv2.erode(m8, disk(r_in)), cv2.dilate(m8, disk(r_out))
    tri = np.where(fg > 0, 255, np.where(outer > 0, 128, 0)).astype(np.uint8)
    alpha = tri.astype(np.float32) / 255
    unk = (tri == 128).astype(np.uint8)
    x, y, w, h = cv2.boundingRect(unk)
    if w == 0:
        return alpha
    H, W = mask.shape
    x0, y0, x1, y1 = max(0, x - 32), max(0, y - 32), min(W, x + w + 32), min(H, y + h + 32)
    img = torch.from_numpy(np.ascontiguousarray(rgb[y0:y1, x0:x1])).cuda().permute(2, 0, 1).half() / 255
    t = torch.from_numpy(np.ascontiguousarray(tri[y0:y1, x0:x1])).cuda().half()[None] / 255
    inp = torch.cat([(img - 0.5) / 0.5, t])[None]
    ph, pw = (-inp.shape[2]) % 32, (-inp.shape[3]) % 32
    inp = F.pad(inp, (0, pw, 0, ph))
    with torch.inference_mode():
        pred = model(pixel_values=inp).alphas[0, 0, :y1 - y0, :x1 - x0].float().clamp_(0, 1).cpu().numpy()
    crop = alpha[y0:y1, x0:x1]
    u = unk[y0:y1, x0:x1] > 0
    crop[u] = pred[u]
    return alpha


def png_rgba16(alpha):
    a = (np.clip(alpha, 0, 1) * 65535 + 0.5).astype(np.uint16)
    img = np.full(a.shape + (4,), 65535, np.uint16)  # RGB white, straight alpha = matte (BGRA order for cv2)
    img[..., 3] = a
    return cv2.imencode(".png", img, [cv2.IMWRITE_PNG_COMPRESSION, 1])[1].tobytes()


def write_bytes(path, data):
    with open(path, "wb") as fh:
        fh.write(data)
    return hashlib.sha256(data).hexdigest()


# ---------------------------------------------------------------- planning
def make_plan(frames, cuts, N, K, keep=(), start_at=None):
    """Chunks own consecutive slices of each shot; a chunk's `pre` = the previous chunk's last K frames (warm-up + join check)."""
    segs, cur = [], []
    cset = set(cuts)
    for f in frames:
        if cur and f in cset:
            segs.append(cur); cur = []
        cur.append(f)
    if cur:
        segs.append(cur)
    chunks = list(keep)
    for si, seg in enumerate(segs):
        i = 0 if start_at is None or start_at not in seg else seg.index(start_at)
        if start_at is not None and start_at not in seg and seg[-1] < start_at:
            continue
        while i < len(seg):
            j = min(i + N, len(seg))
            if j < len(seg) and len(seg) - j <= K:
                j = len(seg)  # never leave a tail shorter than the overlap
            chunks.append({"seg": si, "own": seg[i:j], "pre": seg[max(0, i - K):i] if i else []})
            i = j
    return chunks


# ---------------------------------------------------------------- the engine
class Engine:
    def __init__(self, job, kind):
        self.job, self.kind = job, kind
        self.s = job["settings"]
        self.jobdir = job["_dir"]
        self.cache_dir = job.get("cache_dir") or os.path.join(self.jobdir, "cache")
        self.src = job["source"]["path"]
        self.t0 = time.perf_counter()
        self.tm = {"decode_s": 0.0, "sam_s": 0.0, "matting_s": 0.0, "write_s": 0.0, "wait_s": 0.0}
        self.offload_state = False

    # -- memory and GPU guards
    def gpu_or_pending(self):
        import torch
        if not torch.cuda.is_available():
            raise Pending(f"No CUDA GPU is available to this process (torch {torch.__version__}). {self.kind} needs "
                          f"SAM 2.1 on CUDA; the job stays pending and is never run on a smaller model or the CPU.",
                          "vram")
        need = VRAM_NEED_GB["preview" if self.kind == "preview" else f"final_{self.s['alpha']}"]
        self.wait_memory(vram_gb=need + self.s["vram_reserve_gb"], ram_bytes=0, why="model load")

    def wait_memory(self, vram_gb=0.0, ram_bytes=0, why=""):
        t_start, last = time.perf_counter(), 0
        while True:
            fv = free_vram() / GB if vram_gb else 1e9
            fr = free_ram() - self.s["ram_reserve_gb"] * GB
            if fv >= vram_gb and fr >= ram_bytes:
                self.tm["wait_s"] += time.perf_counter() - t_start
                return
            limit = "vram" if fv < vram_gb else "ram"
            waited = time.perf_counter() - t_start
            need = ([f"{vram_gb:.1f} GB free VRAM (have {fv:.1f})"] if vram_gb else []) + \
                [f"{ram_bytes / GB:.1f} GB RAM above the {self.s['ram_reserve_gb']} GB reserve (have {fr / GB:.1f})"]
            msg = f"waiting for memory ({why}): need " + " and ".join(need)
            if waited >= self.s["wait_for_memory_s"]:
                raise Pending(msg + f"; gave up after {waited:.0f} s", limit)
            if time.perf_counter() - last > 5:
                progress(0, 0, msg, limit=limit); last = time.perf_counter()
            time.sleep(1)

    def check_pause(self, done, total):
        p, said = os.path.join(self.jobdir, "PAUSE"), False
        while os.path.exists(p):
            if not said:
                progress(done, total, "paused (PAUSE file present)", paused=True); said = True
            time.sleep(0.5)
        if said:
            progress(done, total, "resumed")

    # -- setup
    def setup(self):
        import torch
        job, s = self.job, self.s
        os.makedirs(self.cache_dir, exist_ok=True)
        self.info = info = probe(self.src, self.cache_dir)
        nb = info["nb_read_frames"]
        rg = job.get("range") or {}
        self.first, self.last = int(rg.get("first", 0)), int(rg.get("last", nb - 1))
        if not 0 <= self.first <= self.last < nb:
            raise JobError(f"range {self.first}..{self.last} outside the source's 0..{nb - 1} frames")
        self.prompts, self.labels = norm_prompts(job, info)
        self.objs = list(self.prompts)
        if self.kind == "preview":
            self.model_name = s["preview"]["model"]
            self.W, self.H = proxy_size(info["w"], info["h"], s["preview"]["short_side"])
            stride = max(1, int(s["preview"]["stride"]))
            pf = {f for per in self.prompts.values() for f in per if self.first <= f <= self.last}
            self.frames = sorted(set(range(self.first, self.last + 1, stride)) | pf)
        else:
            self.model_name = "base_plus"  # final never falls back to a smaller model
            self.W, self.H = info["w"], info["h"]
            self.frames = list(range(self.first, self.last + 1))
        self.soft = self.kind == "final" and s["alpha"] == "soft"
        self.K = int(s["chunk"]["overlap"])
        self.prompt_frames = {f for per in self.prompts.values() for f in per}
        seg_cfg, ck = SEGMENTERS[self.model_name]
        segmenter = {"model": "sam2.1_hiera_" + self.model_name, "config": seg_cfg, "code_commit": SAM2_COMMIT,
                     "weights_sha256": sha_file(os.path.join(MODELS, ck)), "working_size": SAM_RES,
                     "autocast": "bf16", "add_all_frames_to_correct_as_cond": True}
        matting = None
        if self.soft:
            matting = {"model": "vitmatte-small-composition-1k",
                       "weights_sha256": sha_file(os.path.join(MODELS, "vitmatte-small", "model.safetensors")),
                       "dtype": "fp16", **s["trimap"]}
        import transformers
        settings = {k: s[k] for k in ("chunk", "cuts")}
        if self.kind == "preview":
            settings["preview"] = s["preview"]
        else:
            settings.update({k: s[k] for k in ("alpha", "output", "feather_px")})
            if self.soft:
                settings["trimap"] = s["trimap"]
        self.core = {"schema": 1, "kind": self.kind,
                     "source": {k: info[k] for k in ("path", "size", "mtime_ns", "codec", "w", "h", "pix_fmt",
                                                     "r_frame_rate", "avg_frame_rate", "nb_read_frames", "rotation")},
                     "range": {"first": self.first, "last": self.last}, "out_size": [self.W, self.H],
                     "objects": [{"id": o, "label": self.labels[o]} for o in self.objs],
                     "settings": settings, "segmenter": segmenter, "matting": matting,
                     "runtime": {"torch": torch.__version__, "transformers": transformers.__version__,
                                 "opencv": cv2.__version__, "worker_version": WORKER_VERSION,
                                 # any edit to the worker invalidates its caches (a version bump is easy to forget)
                                 "worker_sha256": sha_file(os.path.abspath(__file__))},
                     "output": {"format": "png8_gray_proxy" if self.kind == "preview" else "png16_rgba_alpha_matte",
                                "resolution_class": "proxy" if self.kind == "preview" else "final"}}
        self.corekey = sha_json(self.core)
        self.manifest = dict(self.core, prompts=self.prompts_canon(), prompts_sha256=sha_json(self.prompts_canon()))
        self.manifest_sha = sha_json(self.manifest)
        self.reprocess = job.get("reprocess")
        self.run_id = sha_json([self.manifest_sha, self.reprocess])
        self.cdir = os.path.join(self.cache_dir, f"{self.kind}_{self.corekey[:16]}")
        os.makedirs(self.cdir, exist_ok=True)
        for d in glob.glob(os.path.join(self.cdir, "*.tmp")):  # left by a killed run
            shutil.rmtree(d, ignore_errors=True)
        with open(os.path.join(self.cdir, "core.json"), "w", encoding="utf-8") as fh:
            json.dump(self.core, fh, indent=1)

    def prompts_canon(self, frames=None):
        return {str(o): {str(f): pr for f, pr in per.items() if frames is None or f in frames}
                for o, per in self.prompts.items()}

    def cuts(self):
        p = os.path.join(self.cdir, "cuts.json")
        if os.path.exists(p):
            with open(p) as fh:
                return json.load(fh)
        c = detect_cuts(self.src, self.info, self.first, self.last, self.s["cuts"]["threshold"]) \
            if self.s["cuts"]["detect"] else []
        with open(p, "w") as fh:
            json.dump(c, fh)
        return c

    def bytes_per_frame(self):
        return SAM_RES * SAM_RES * 3 + (self.W * self.H * 3 if self.soft or self.kind == "preview" else 0) + \
            len(self.objs) * LOWRES * LOWRES * 4 * 2 + 2 * MB

    def auto_N(self):
        forced = int(self.s["chunk"]["frames"])
        if forced:
            return max(forced, self.K + 1)
        room = free_ram() - self.s["ram_reserve_gb"] * GB
        return max(2 * self.K + 1, min(150, int(0.5 * room / self.bytes_per_frame())))

    def plan(self):
        p = os.path.join(self.cdir, "plan.json")
        fs = sha_json(self.frames)
        if os.path.exists(p):
            with open(p) as fh:
                pl = json.load(fh)
            if pl["frames_sha"] == fs:
                return pl
        cuts = self.cuts()
        N = self.auto_N()
        pl = {"frames_sha": fs, "cuts": cuts, "N": [N], "K": self.K, "chunks": make_plan(self.frames, cuts, N, self.K)}
        self.save_plan(pl)
        return pl

    def save_plan(self, pl):
        p = os.path.join(self.cdir, "plan.json")
        with open(p + ".tmp", "w") as fh:
            json.dump(pl, fh)
        os.replace(p + ".tmp", p)

    # -- chunk keys and cache lookup
    def anchors_for(self, ch, seg_frames):
        """Per object: the latest prompt earlier in the same shot that defines it on its own (its first complete
        prompt, or a later box), re-applied as an identity anchor. Only the latest: a prompt the user has since
        redefined must not keep conditioning later chunks; point-only refinements need their tracked mask."""
        start = (ch["pre"] or ch["own"])[0]
        out = set()
        for o, per in self.prompts.items():
            fs = [f for f, pr in per.items() if f < start and f in seg_frames and complete(pr)]
            fs = fs[:1] + [f for f in fs[1:] if per[f]["box"] is not None]
            if fs:
                out.add(fs[-1])
        return sorted(out)

    def chunk_keys(self, ch, anchors, seed):
        span = set(ch["pre"]) | set(ch["own"])
        ik = sha_json(self.prompts_canon(span))
        ak = sha_json({"frames": anchors, "prompts": self.prompts_canon(set(anchors))})
        sk = "none" if seed is None else hashlib.sha256(
            b"".join(o.to_bytes(4, "little") + seed[o].tobytes() for o in sorted(seed))).hexdigest()
        return ik, ak, sk

    def chunk_dirs(self, ch):
        return sorted(glob.glob(os.path.join(self.cdir, f"c{ch['own'][0]:06d}-{ch['own'][-1]:06d}_*")),
                      key=os.path.getmtime, reverse=True)

    @staticmethod
    def read_done(d):
        p = os.path.join(d, "done.json")
        if os.path.isdir(d) and not d.endswith(".tmp") and os.path.exists(p):
            with open(p) as fh:
                return json.load(fh)
        return None

    def write_done(self, d, done):
        p = os.path.join(d, "done.json")
        with open(p + ".tmp", "w") as fh:
            json.dump(done, fh)
        os.replace(p + ".tmp", p)

    # -- the run
    def run(self):
        import torch
        self.setup()
        self.gpu_or_pending()
        torch.backends.cudnn.benchmark = False  # deterministic kernel choice so a resumed run matches
        torch.backends.cudnn.deterministic = True
        torch.backends.cuda.matmul.allow_tf32 = torch.backends.cudnn.allow_tf32 = True
        pl = self.plan()
        chunks = pl["chunks"]
        span = self.reprocess
        if span is not None:
            span = (int(span["start"]), int(span["end"]))
        torch.cuda.reset_peak_memory_stats()
        self.sam = self.vit = None
        rd = Reader(self.src, self.info["w"], self.info["h"],
                    self.W if self.kind == "preview" else None, self.H if self.kind == "preview" else None)
        keep_imgs, recent = {}, OrderedDict()  # prompt frames' SAM images; last K frames of the shot
        computed, reused, revalidated = [], [], []
        prev_tail, prev_recomputed, prev_seg = None, False, None
        total = len(self.frames)
        done_frames = 0
        try:
            ci = 0
            while ci < len(chunks):
                ch = chunks[ci]
                self.check_pause(done_frames, total)
                if ch["seg"] != prev_seg:
                    recent.clear(); prev_tail = None; prev_recomputed = False
                seg_frames = {f for c in chunks if c["seg"] == ch["seg"] for f in c["own"]}
                anchors = self.anchors_for(ch, seg_frames)
                seed = None
                if ch["pre"] and prev_tail is not None:
                    seed = {o: prev_tail[o][ch["pre"][0]] for o in prev_tail if ch["pre"][0] in prev_tail[o]}
                ik, ak, sk = self.chunk_keys(ch, anchors, seed)
                in_span = span is not None and ch["own"][0] <= span[1] and ch["own"][-1] >= span[0]
                hit, how = None, None
                for d in self.chunk_dirs(ch):
                    dn = self.read_done(d)
                    if not dn or dn["inrange_key"] != ik:
                        continue
                    exact = [ak, sk] in dn["accepted"]
                    if in_span:
                        if self.run_id in dn["runs"]:
                            hit, how = (d, dn), "resume"
                    elif exact:
                        hit, how = (d, dn), "exact"
                    elif span is not None:  # outside the reprocess span: reuse after re-validating the join
                        if prev_recomputed and ch["pre"]:
                            j = self.revalidate(d, ch, prev_tail)
                            if all(x["iou_seam"] >= self.s["suspect"]["join_iou_min"] for x in j):
                                dn["joins"] = j
                                hit, how = (d, dn), "revalidated"
                        else:
                            hit, how = (d, dn), "loose"
                    if hit:
                        break
                if hit:
                    self.read_frames(rd, ch, keep_imgs, recent, False)  # keep the decoder frame-exact
                    d, dn = hit
                    if how in ("revalidated", "loose"):
                        dn["accepted"].append([ak, sk])
                    if how == "revalidated":
                        revalidated.append(ch["own"][0])
                    if self.run_id not in dn["runs"]:
                        dn["runs"].append(self.run_id)
                    self.write_done(d, dn)
                    reused.append(ch["own"][0])
                    prev_tail = self.load_npz(os.path.join(d, "tail.npz"))
                    prev_recomputed = False
                    progress(done_frames + len(ch["own"]), total, f"chunk {ci + 1}/{len(chunks)} reused ({how})")
                else:
                    # low RAM: shrink the remaining chunks (never the model or the resolution), else wait
                    need = (len(anchors) + len(ch["pre"]) + len(ch["own"])) * self.bytes_per_frame()
                    room = free_ram() - self.s["ram_reserve_gb"] * GB
                    if room < need:
                        newN = max(2 * self.K + 1, int(0.5 * room / self.bytes_per_frame()))
                        if newN < len(ch["own"]) and not int(self.s["chunk"]["frames"]):
                            progress(done_frames, total, f"low RAM: shrinking chunks to {newN} frames", limit="ram")
                            pl["N"].append(newN)
                            pl["chunks"] = chunks = make_plan(self.frames, pl["cuts"], newN, self.K, keep=chunks[:ci],
                                                              start_at=ch["own"][0])
                            self.save_plan(pl)
                            continue  # nothing of this chunk was decoded yet; re-enter with the smaller chunk
                        self.wait_memory(ram_bytes=need, why="chunk frames")
                    imgs, fulls = self.read_frames(rd, ch, keep_imgs, recent, True)
                    d, prev_tail = self.compute_chunk(ch, ci, len(chunks), anchors, seed, imgs, fulls, prev_tail,
                                                      ik, ak, sk, done_frames, total)
                    computed.append(ch["own"][0])
                    prev_recomputed = True
                prev_seg = ch["seg"]
                done_frames += len(ch["own"])
                ci += 1
        finally:
            rd.close()
        return self.assemble(chunks, computed, reused, revalidated, pl)

    def read_frames(self, rd, ch, keep_imgs, recent, need_full):
        """Decode up to the chunk's last own frame; returns SAM images and (if needed) full frames for own frames."""
        t0 = time.perf_counter()
        own, want = set(ch["own"]), set(ch["own"]) | set(ch["pre"])
        tailK = set(ch["own"][-self.K:])
        imgs, fulls = {}, {}
        for f in ch["pre"]:
            imgs[f] = recent[f]
        while rd.n <= ch["own"][-1]:
            f = rd.n
            fr = rd.read()
            if fr is None:
                raise JobError(f"decoder stopped at frame {f}; ffprobe counted {self.info['nb_read_frames']} "
                               "(frame-count mismatch, never guessed)", "source")
            sam_needed = (need_full and f in want) or f in tailK or f in self.prompt_frames
            if sam_needed:
                im = cv2.resize(fr, (SAM_RES, SAM_RES), interpolation=cv2.INTER_AREA)
                if f in self.prompt_frames:
                    keep_imgs[f] = im
                if f in want:
                    imgs[f] = im
                if f in tailK:
                    recent[f] = im
            if need_full and f in own and (self.soft or self.kind == "preview"):
                fulls[f] = fr
        while len(recent) > self.K:
            recent.popitem(last=False)
        for f in list(recent):
            if f not in tailK:
                del recent[f]
        self.keep_imgs = keep_imgs
        self.tm["decode_s"] += time.perf_counter() - t0
        return imgs, fulls

    @staticmethod
    def load_npz(p):
        out = {}
        with np.load(p) as z:
            for k in z.files:
                f, o = k.split("_o")
                out.setdefault(int(o), {})[int(f[1:])] = z[k]
        return out

    def masks_from_logits(self, lg, size):
        import torch
        import torch.nn.functional as F
        t = torch.from_numpy(lg).cuda().float()[None, None] if isinstance(lg, np.ndarray) else lg[None, None]
        return F.interpolate(t, size=size, mode="bilinear", align_corners=False)[0, 0]

    def iou(self, a, b):
        ma, mb = self.masks_from_logits(a, (self.H, self.W)) > 0, self.masks_from_logits(b, (self.H, self.W)) > 0
        u = (ma | mb).sum().item()
        return 1.0 if u == 0 else (ma & mb).sum().item() / u

    def join_record(self, ch, old, new):
        js = []
        for o in self.objs:
            ious = [self.iou(old[o][f], new[o][f]) if (o in old and f in old[o] and o in new and f in new[o])
                    else (1.0 if (o not in old or f not in old[o]) and (o not in new or f not in new[o]) else 0.0)
                    for f in ch["pre"][1:]]
            if not ious:
                continue
            js.append({"frame": ch["own"][0], "obj": o, "iou_seam": round(ious[-1], 4),
                       "iou_mean": round(float(np.mean(ious)), 4), "iou_min": round(min(ious), 4),
                       "needs_review": ious[-1] < self.s["suspect"]["join_iou_min"]})
        return js

    def revalidate(self, d, ch, prev_tail):
        head = self.load_npz(os.path.join(d, "head.npz")) if os.path.exists(os.path.join(d, "head.npz")) else {}
        js = self.join_record(ch, prev_tail or {}, head)
        for j in js:
            j["revalidated"] = True
        return js

    def compute_chunk(self, ch, ci, nchunks, anchors, seed, imgs, fulls, prev_tail, ik, ak, sk, done0, total):
        import torch
        if self.sam is None:
            self.sam = load_sam(self.model_name)
        if self.soft and self.vit is None:
            self.vit = load_vitmatte()
        tries = 0
        while True:
            try:
                t0 = time.perf_counter()
                with torch.inference_mode(), torch.autocast("cuda", dtype=torch.bfloat16):
                    res = self.track(ch, anchors, seed, imgs)
                self.tm["sam_s"] += time.perf_counter() - t0
                break
            except torch.OutOfMemoryError:
                torch.cuda.empty_cache()
                tries += 1
                if not self.offload_state:
                    self.offload_state = True
                    progress(done0, total, "CUDA out of memory: moving tracker state to the CPU and retrying", limit="vram")
                elif tries > 3:
                    raise Pending("CUDA out of memory even with tracker state on the CPU", "vram")
                else:
                    self.wait_memory(vram_gb=VRAM_NEED_GB["final_binary"], why="CUDA OOM retry")
        tag = hashlib.sha256((ik + ak + sk).encode()).hexdigest()[:10]
        d = os.path.join(self.cdir, f"c{ch['own'][0]:06d}-{ch['own'][-1]:06d}_{tag}")
        tmp = d + ".tmp"
        shutil.rmtree(tmp, ignore_errors=True)
        os.makedirs(tmp)
        info, files, tail, head = self.finalize(ch, res, fulls, tmp, done0, total)
        np.savez(os.path.join(tmp, "tail.npz"), **{f"f{f}_o{o}": v for o, fv in tail.items() for f, v in fv.items()})
        np.savez(os.path.join(tmp, "head.npz"), **{f"f{f}_o{o}": v for o, fv in head.items() for f, v in fv.items()})
        joins = self.join_record(ch, prev_tail or {}, head) if ch["pre"] else []
        done = {"own": [ch["own"][0], ch["own"][-1]], "n": len(ch["own"]), "inrange_key": ik, "accepted": [[ak, sk]],
                "runs": [self.run_id], "anchors": anchors, "seeded": sorted(seed) if seed else [],
                "files": files, "frames": info, "joins": joins, "offload_state": self.offload_state}
        self.write_done(tmp, done)
        shutil.rmtree(d, ignore_errors=True)
        os.replace(tmp, d)
        progress(done0 + len(ch["own"]), total, f"chunk {ci + 1}/{nchunks} done")
        return d, tail

    def track(self, ch, anchors, seed, imgs):
        """SAM 2 over anchors + pre + own. Returns {local_idx: {obj: logits256}}, plus the index map."""
        import torch
        sam = self.sam
        local = list(anchors) + list(ch["pre"]) + list(ch["own"])
        a = len(anchors)
        frames_imgs = [self.keep_imgs[f] for f in anchors] + [imgs[f] for f in local[a:]]
        st = sam.init_state((LazyImages(frames_imgs, "cuda"), LOWRES, LOWRES),
                            offload_video_to_cpu=True, offload_state_to_cpu=self.offload_state)
        in_state = set()

        def apply(li, f, only_complete=False, skip=()):
            for o in self.objs:
                pr = self.prompts[o].get(f)
                if pr is None or o in skip or (only_complete and not complete(pr)):
                    continue
                if o not in in_state and not complete(pr):
                    continue  # an exclude-only correction needs a tracked object to correct
                if o in in_state and pr["box"] is not None:
                    # a box redefines the object: decode it fresh (no memory, no old mask as input) and make it
                    # the object's only memory, so neither an earlier bad prompt (conditioning) nor the last 6
                    # tracked frames (rolling memory) can pull the track back. Outputs already collected stay.
                    # Point-only prompts on a tracked frame stay SAM refinements of the tracked mask.
                    oi = st["obj_id_to_idx"][o]
                    st["frames_tracked_per_obj"][oi].pop(li, None)
                    for dd in (st["output_dict_per_obj"][oi], st["temp_output_dict_per_obj"][oi]):
                        dd["cond_frame_outputs"].clear()
                        dd["non_cond_frame_outputs"].clear()
                    st["point_inputs_per_obj"][oi].clear()
                    st["mask_inputs_per_obj"][oi].clear()
                pts = [[p[0] * LOWRES, p[1] * LOWRES] for p in pr["points"]] or None
                lab = [p[2] for p in pr["points"]] or None
                box = [v * LOWRES for v in pr["box"]] if pr["box"] is not None else None
                sam.add_new_points_or_box(st, li, o, points=pts, labels=lab, box=box, clear_old_points=True)
                in_state.add(o)

        for i, f in enumerate(anchors):
            apply(i, f, only_complete=True)
        seeded = set()
        if seed:
            p0 = ch["pre"][0]
            for o, lg in seed.items():
                pr = self.prompts[o].get(p0)
                if pr is not None and pr["box"] is not None:
                    continue  # the user's own box on the seed frame wins (point refinements live in the seed)
                m = self.masks_from_logits(lg, (SAM_RES, SAM_RES)) > 0
                if m.any():
                    sam.add_new_mask(st, a, o, m)
                    in_state.add(o); seeded.add(o)
        pli = {a + i: f for i, f in enumerate(local[a:]) if f in self.prompt_frames}
        out = {}
        # nothing is tracked yet at `first`, so only complete prompts can start an object there
        if anchors or seeded:
            first = a
            apply(a, local[a], only_complete=True, skip=seeded)
        else:
            cands = [li for li, f in pli.items() if any(f in self.prompts[o] and complete(self.prompts[o][f])
                                                       for o in self.objs)]
            if not cands:
                return {"out": out, "a": a, "local": local}
            first = min(cands)
            apply(first, local[first], only_complete=True)
        if not in_state:
            return {"out": out, "a": a, "local": local}
        stops = sorted(li for li in pli if li > first)
        cur, L = first, len(local)

        def collect(it, only_missing=False):
            for fi, ids, m in it:
                row = out.setdefault(fi, {})
                for k, o in enumerate(ids):
                    if not only_missing or o not in row:
                        row[o] = m[k, 0].float().clone()

        for nxt in stops + [None]:
            end = L - 1 if nxt is None else nxt
            collect(sam.propagate_in_video(st, start_frame_idx=cur, max_frame_num_to_track=end - cur))
            if nxt is None:
                break
            apply(nxt, local[nxt])
            cur = nxt
        # objects whose first input is later than `first`, or frames before the first prompt: track backwards
        missing = [li for li in range(a, L) for o in in_state if o not in out.get(li, {})]
        if missing:
            rs = max(missing) + 1
            if rs < L:
                collect(sam.propagate_in_video(st, start_frame_idx=rs, max_frame_num_to_track=rs - a, reverse=True),
                        only_missing=True)
        return {"out": out, "a": a, "local": local}

    def finalize(self, ch, res, fulls, tmp, done0, total):
        import torch
        out, a, local = res["out"], res["a"], res["local"]
        li_of = {f: a + i for i, f in enumerate(local[a:])}
        s = self.s
        sc = self.H / 1080
        r_in, r_out = max(1, round(s["trimap"]["r_in"] * sc)), max(2, round(s["trimap"]["r_out"] * sc))
        tailset = set(ch["own"][-self.K:])
        info, tail, head, futs = {}, {}, {}, {}
        empty = torch.full((LOWRES, LOWRES), -1024.0, device="cuda")
        pool = ThreadPoolExecutor(6)

        def submit(rel, fn, *args):  # encode + write + hash off the main thread; bounded queue caps RAM
            pending = [fu for fu in futs.values() if not fu.done()]
            if len(pending) > 12:
                pending[0].result()
            futs[rel] = pool.submit(lambda: write_bytes(os.path.join(tmp, rel), fn(*args)))
        dirs = []
        if self.kind == "preview":
            dirs = [f"PROXY_obj{o}" for o in self.objs] + ["overlay"]
        else:
            if s["output"] in ("separate", "both"):
                dirs += [f"obj{o}" for o in self.objs]
            if s["output"] in ("combined", "both"):
                dirs.append("combined")
        for dname in dirs:
            os.makedirs(os.path.join(tmp, dname))
        for f in ch["pre"]:
            for o in self.objs:
                lg = out.get(li_of[f], {}).get(o)
                if lg is not None:
                    head.setdefault(o, {})[f] = lg.half().cpu().numpy()
        palette = [(255, 80, 60), (60, 200, 255), (120, 255, 90), (255, 220, 60), (220, 90, 255)]
        for n, f in enumerate(ch["own"]):
            row = out.get(li_of[f], {})
            alphas, finfo = {}, {}
            for o in self.objs:
                lg = row.get(o, empty)
                if o in row and f in tailset:
                    tail.setdefault(o, {})[f] = lg.half().cpu().numpy()
                pos = lg > 0
                if pos.any():
                    reg = torch.nn.functional.max_pool2d(pos.float()[None, None], 5, 1, 2)[0, 0] > 0
                    conf = float((2 * torch.sigmoid(lg[reg]) - 1).abs().mean())
                else:
                    conf = 0.0
                m = (self.masks_from_logits(lg, (self.H, self.W)) > 0)
                area = float(m.float().mean())
                finfo[str(o)] = {"conf": round(conf, 4), "area": round(area, 6), "empty": area == 0.0,
                                 "tracked": o in row}
                mk = m.cpu().numpy()
                t0 = time.perf_counter()
                if self.kind == "preview":
                    alphas[o] = mk
                elif self.soft:
                    alphas[o] = vitmatte_alpha(self.vit, fulls[f], mk, r_in, r_out)
                else:
                    fp = float(s["feather_px"]) * (self.H / self.info["h"])
                    mf = mk.astype(np.float32)
                    alphas[o] = cv2.GaussianBlur(mf, (0, 0), fp) if fp > 0 else mf
                self.tm["matting_s"] += time.perf_counter() - t0
            info[str(f)] = finfo
            t0 = time.perf_counter()
            name = f"{f:05d}"
            if self.kind == "preview":
                ov = fulls[f].astype(np.float32)
                for k, o in enumerate(self.objs):
                    submit(f"PROXY_obj{o}/PROXY_{name}.png",
                           lambda m: cv2.imencode(".png", m.astype(np.uint8) * 255)[1].tobytes(), alphas[o])
                    col = np.array(palette[k % len(palette)], np.float32)
                    ov[alphas[o]] = ov[alphas[o]] * 0.45 + col * 0.55
                ov = cv2.cvtColor(ov.astype(np.uint8), cv2.COLOR_RGB2BGR)
                cv2.putText(ov, f"PROXY PREVIEW  f{f}", (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 4)
                cv2.putText(ov, f"PROXY PREVIEW  f{f}", (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
                submit(f"overlay/{name}.jpg",
                       lambda im: cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 88])[1].tobytes(), ov)
            else:
                if s["output"] in ("separate", "both"):
                    for o in self.objs:
                        submit(f"obj{o}/{name}.png", png_rgba16, alphas[o])
                if s["output"] in ("combined", "both"):
                    submit(f"combined/{name}.png", png_rgba16, 1 - np.prod([1 - alphas[o] for o in self.objs], axis=0))
            self.tm["write_s"] += time.perf_counter() - t0
            if n % 10 == 9:
                progress(done0 + n + 1, total, f"frame {f}")
        t0 = time.perf_counter()
        files = {rel: fu.result() for rel, fu in futs.items()}
        pool.shutdown()
        self.tm["write_s"] += time.perf_counter() - t0
        return info, files, tail, head

    # -- output
    def assemble(self, chunks, computed, reused, revalidated, pl):
        import torch
        part, out = os.path.join(self.jobdir, "out.partial"), os.path.join(self.jobdir, "out")
        shutil.rmtree(part, ignore_errors=True)
        os.makedirs(part)
        frames_info, joins = {}, []
        for ch in chunks:
            d = next(d for d in self.chunk_dirs(ch) if (dn := self.read_done(d)) and self.run_id in dn["runs"])
            dn = self.read_done(d)
            frames_info.update(dn["frames"])
            joins += dn["joins"]
            for rel in dn["files"]:
                dst = os.path.join(part, rel)
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                try:
                    os.link(os.path.join(d, rel), dst)
                except OSError:
                    shutil.copy2(os.path.join(d, rel), dst)
        if len(frames_info) != len(self.frames):  # never ship a sequence with holes
            raise JobError(f"assembled {len(frames_info)} frames, expected {len(self.frames)}", "error")
        result = self.result(frames_info, joins, pl, computed, reused, revalidated)
        if self.kind == "preview":
            self.encode_preview(part, result)
        result["outputs"] = self.outputs_index(part, out)
        result["firstFile"] = next(iter(result["outputs"].values()))["firstFile"]
        result["timings"]["total_s"] = round(time.perf_counter() - self.t0, 3)
        n = max(1, sum(len(c["own"]) for c in chunks if c["own"][0] in computed))
        result["timings"]["s_per_frame"] = round((result["timings"]["total_s"] - self.tm["wait_s"]) / n, 4)
        result["timings"]["frames_computed"] = sum(len(c["own"]) for c in chunks if c["own"][0] in computed)
        result["peak_vram_mb"] = round(torch.cuda.max_memory_reserved() / MB, 1)
        result["peak_vram_allocated_mb"] = round(torch.cuda.max_memory_allocated() / MB, 1)
        result["peak_ram_mb"] = round(peak_ram() / MB, 1)
        with open(os.path.join(part, "manifest.json"), "w", encoding="utf-8") as fh:
            json.dump(self.manifest, fh, indent=1)
        with open(os.path.join(part, "result.json"), "w", encoding="utf-8") as fh:
            json.dump(result, fh, indent=1)
        if os.path.exists(out):
            old = out + f".old{os.getpid()}"
            os.replace(out, old)
            os.replace(part, out)
            shutil.rmtree(old, ignore_errors=True)
        else:
            os.replace(part, out)
        return result

    @staticmethod
    def outputs_index(part, out):
        """Paths as they will be after out.partial is renamed to out."""
        idx = {}
        for d in sorted(os.listdir(part)):
            if os.path.isdir(os.path.join(part, d)) and d != "overlay":
                fs = sorted(os.listdir(os.path.join(part, d)))
                idx[d] = {"dir": os.path.join(out, d), "firstFile": os.path.join(out, d, fs[0]), "count": len(fs),
                          "pattern": fs[0][:-9] + "%05d.png"}
        if os.path.exists(os.path.join(part, "PROXY_preview.mp4")):
            idx["preview_mp4"] = {"dir": out, "firstFile": os.path.join(out, "PROXY_preview.mp4"), "count": 1}
        return idx

    def encode_preview(self, part, result):
        ov = os.path.join(part, "overlay")
        fs = sorted(os.listdir(ov))
        fps = eval_rational(self.info["r_frame_rate"])
        lst = os.path.join(part, "overlay.txt")
        with open(lst, "w", encoding="utf-8") as fh:
            for i, f in enumerate(fs):  # each mask is held until the next processed frame (stride > 1)
                nxt = int(fs[i + 1][:5]) if i + 1 < len(fs) else int(f[:5]) + 1
                fh.write(f"file '{os.path.join(ov, f).replace(chr(92), '/')}'\nduration {(nxt - int(f[:5])) / fps:.6f}\n")
            fh.write(f"file '{os.path.join(ov, fs[-1]).replace(chr(92), '/')}'\n")  # concat drops the last duration
        # CFR at the source rate so preview frame n = source frame first+n (concat alone resamples to 25 fps)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-fps_mode", "cfr",
                        "-r", self.info["r_frame_rate"], "-frames:v", str(self.frames[-1] - self.frames[0] + 1),
                        "-c:v", "libx264", "-crf", "23", "-pix_fmt", "yuv420p",
                        os.path.join(part, "PROXY_preview.mp4")], check=True)
        os.remove(lst)
        shutil.rmtree(ov)

    def result(self, frames_info, joins, pl, computed, reused, revalidated):
        s = self.s["suspect"]
        conf = {str(o): [frames_info[str(f)][str(o)]["conf"] for f in self.frames] for o in self.objs}
        flags = []
        for o in self.objs:
            prev = None
            for f in self.frames:
                fi = frames_info[str(f)][str(o)]
                if not fi["tracked"]:
                    flags.append((o, f, "no_prompt_in_shot"))
                elif fi["empty"]:
                    flags.append((o, f, "empty_mask"))
                elif fi["conf"] < s["confidence_min"]:
                    flags.append((o, f, "low_confidence"))
                if prev is not None and fi["area"] > 0 and prev > 0 and \
                        abs(fi["area"] - prev) / max(fi["area"], prev) > s["area_jump"]:
                    flags.append((o, f, "area_jump"))
                prev = fi["area"]
        for j in joins:
            if j["needs_review"]:
                flags.append((j["obj"], j["frame"], "join_iou"))
        spans = []
        pos = {f: i for i, f in enumerate(self.frames)}
        for o, f, why in sorted(flags, key=lambda x: (x[0], x[2], x[1])):
            if spans and spans[-1]["obj"] == o and spans[-1]["reason"] == why and pos[f] == pos[spans[-1]["end"]] + 1:
                spans[-1]["end"] = f
            else:
                spans.append({"obj": o, "start": f, "end": f, "reason": why})
        q = self.kind == "preview"
        return {"type": "result", "status": "done", "kind": self.kind,
                "quality": "preview" if q else "final", "resolution_class": "proxy" if q else "final",
                "usable_as_final": not q, "alpha": None if q else self.s["alpha"],
                "alpha_stage": "vitmatte-small" if self.soft else (None if q else "binary+feather"),
                "width": self.W, "height": self.H, "source_width": self.info["w"], "source_height": self.info["h"],
                "fps": self.info["r_frame_rate"], "avg_frame_rate": self.info["avg_frame_rate"],
                "vfr_suspect": self.info["vfr_suspect"],
                "frames": len(self.frames), "first_frame": self.frames[0], "last_frame": self.frames[-1],
                "frame_list": None if len(self.frames) == self.frames[-1] - self.frames[0] + 1 else self.frames,
                "objects": [{"id": o, "label": self.labels[o]} for o in self.objs],
                "confidence": conf, "suspects": spans, "joins": joins, "cuts": pl["cuts"],
                "chunks": {"planned": len(pl["chunks"]), "N": pl["N"], "K": pl["K"],
                           "computed": computed, "reused": reused, "revalidated": revalidated},
                "timings": {k: round(v, 3) for k, v in self.tm.items()},
                "model": {"segmenter": self.core["segmenter"], "matting": self.core["matting"],
                          "runtime": self.core["runtime"]},
                "offload_state": self.offload_state,
                "manifest_sha256": self.manifest_sha, "cache_key": self.corekey}


def eval_rational(r):
    n, _, d = (r or "0/1").partition("/")
    return float(n) / float(d or 1)


# ---------------------------------------------------------------- frame
def cmd_frame(job):
    cache = job.get("cache_dir") or os.path.join(job["_dir"], "cache")
    os.makedirs(cache, exist_ok=True)
    info = probe(job["source"]["path"], cache)
    f = job.get("frame", 0)
    if not isinstance(f, int) or not 0 <= f < info["nb_read_frames"]:
        raise JobError(f"frame {f!r} outside 0..{info['nb_read_frames'] - 1}")
    part, out = os.path.join(job["_dir"], "out.partial"), os.path.join(job["_dir"], "out")
    shutil.rmtree(part, ignore_errors=True)
    os.makedirs(part)
    deep = any(t in (info["pix_fmt"] or "") for t in ("10", "12", "14", "16"))
    pw, ph = proxy_size(info["w"], info["h"], job["settings"]["preview"]["short_side"])
    full = os.path.join(part, f"frame_{f:05d}.png")
    prox = os.path.join(part, f"frame_{f:05d}_PROXY_{pw}x{ph}.png")
    base = ["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", job["source"]["path"], "-fps_mode",
            "passthrough", "-filter_complex", f"[0:v:0]select=eq(n\\,{f}),split[a][b];[b]scale={pw}:{ph}:flags=area[p]",
            "-map", "[a]", "-frames:v", "1", "-pix_fmt", "rgb48be" if deep else "rgb24", full,
            "-map", "[p]", "-frames:v", "1", "-pix_fmt", "rgb24", prox]
    t0 = time.perf_counter()
    r = subprocess.run(base, capture_output=True, text=True)
    if r.returncode or not os.path.exists(full):
        raise JobError(f"ffmpeg could not extract frame {f}: {r.stderr.strip()[:300]}", "source")
    shutil.rmtree(out, ignore_errors=True)
    os.replace(part, out)
    return {"type": "result", "status": "done", "kind": "frame", "frame": f, "width": info["w"], "height": info["h"],
            "file": os.path.join(out, os.path.basename(full)), "bit_depth": 16 if deep else 8,
            "proxy": {"file": os.path.join(out, os.path.basename(prox)), "width": pw, "height": ph,
                      "scale": round(pw / info["w"], 6), "label": "PROXY"},
            "fps": info["r_frame_rate"], "frames": info["nb_read_frames"], "vfr_suspect": info["vfr_suspect"],
            "coords_hint": "send prompts as normalized 0..1 (x/width, y/height); they apply to proxy and full res",
            "timings": {"total_s": round(time.perf_counter() - t0, 3)}}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("cmd", choices=("frame", "preview", "final"))
    ap.add_argument("--job", required=True)
    a = ap.parse_args(argv)
    try:
        job = load_job(a.job)
        # one worker per job dir: a second one would share out.partial and the chunk *.tmp folders. The OS drops
        # the byte lock when the holder exits or is killed, so a crash never leaves a stale lock.
        lock = open(os.path.join(job["_dir"], "worker.lock"), "a+")
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise JobError("another worker is already running this job (worker.lock is held)", "busy")
        emit(cmd_frame(job) if a.cmd == "frame" else Engine(job, a.cmd).run())
        return 0
    except Pending as p:
        emit({"type": "result", "status": "pending", "kind": a.cmd, "reason": str(p), "limit": p.limit})
        return 3
    except JobError as e:
        emit({"type": "error", "code": e.code, "message": str(e)})
        return 1
    except Exception as e:  # noqa: BLE001 - the panel needs a message, not a silent exit
        emit({"type": "error", "code": "error", "message": f"{type(e).__name__}: {e}",
              "trace": traceback.format_exc()[-2000:]})
        return 1


if __name__ == "__main__":
    sys.exit(main())

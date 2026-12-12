# Benchmark candidate: Python 3 stdlib only (ctypes -> pdh.dll). Same counter set as AeSampler, 2 s interval.
# psutil is NOT installed on the test machine; this is the dependency-free Python equivalent.
import ctypes, json, sys, time
from ctypes import wintypes

pdh = ctypes.WinDLL('pdh')
for f in ('PdhOpenQueryW', 'PdhAddEnglishCounterW', 'PdhCollectQueryData', 'PdhGetFormattedCounterArrayW', 'PdhGetFormattedCounterValue'):
    getattr(pdh, f).restype = ctypes.c_uint32

class FMT(ctypes.Structure):
    _fields_ = [('CStatus', wintypes.DWORD), ('pad', wintypes.DWORD), ('value', ctypes.c_double)]
class ITEM(ctypes.Structure):
    _fields_ = [('name', ctypes.c_wchar_p), ('fmt', FMT)]

PATHS = {
    'cpuUtil': r'\Processor Information(_Total)\% Processor Utility',
    'cpuTime': r'\Processor Information(_Total)\% Processor Time',
    'memAvail': r'\Memory\Available Bytes', 'commit': r'\Memory\Committed Bytes', 'commitLimit': r'\Memory\Commit Limit',
    'gpuEng': r'\GPU Engine(*)\Utilization Percentage',
    'gpuAdDed': r'\GPU Adapter Memory(*)\Dedicated Usage', 'gpuAdSh': r'\GPU Adapter Memory(*)\Shared Usage',
    'gpuPDed': r'\GPU Process Memory(*)\Dedicated Usage', 'gpuPSh': r'\GPU Process Memory(*)\Shared Usage',
    'dR': r'\PhysicalDisk(*)\Disk Read Bytes/sec', 'dW': r'\PhysicalDisk(*)\Disk Write Bytes/sec',
    'dLat': r'\PhysicalDisk(*)\Avg. Disk sec/Transfer',
}
FMT_FLAGS = 0x200 | 0x8000
q = ctypes.c_void_p()
pdh.PdhOpenQueryW(None, None, ctypes.byref(q))
H = {}
for k, p in PATHS.items():
    h = ctypes.c_void_p()
    pdh.PdhAddEnglishCounterW(q, p, None, ctypes.byref(h))
    H[k] = h

def one(h):
    v = FMT()
    return v.value if pdh.PdhGetFormattedCounterValue(h, FMT_FLAGS, None, ctypes.byref(v)) == 0 and v.CStatus <= 1 else None

def many(h):
    size, count = wintypes.DWORD(0), wintypes.DWORD(0)
    if pdh.PdhGetFormattedCounterArrayW(h, FMT_FLAGS, ctypes.byref(size), ctypes.byref(count), None) != 0x800007D2:
        return {}
    buf = ctypes.create_string_buffer(size.value)
    pdh.PdhGetFormattedCounterArrayW(h, FMT_FLAGS, ctypes.byref(size), ctypes.byref(count), buf)
    arr = ctypes.cast(buf, ctypes.POINTER(ITEM))
    return {arr[i].name: arr[i].fmt.value for i in range(count.value) if arr[i].fmt.CStatus <= 1}

pdh.PdhCollectQueryData(q)
seq = 0
while True:
    time.sleep(2)
    pdh.PdhCollectQueryData(q)
    seq += 1
    eng = {}
    for inst, v in many(H['gpuEng']).items():
        e, t = inst.find('_luid_'), inst.rfind('_engtype_')
        if e >= 0 and t >= 0:
            key = (inst[e + 1:t], inst[t + 9:])
            eng[key] = eng.get(key, 0) + v
    bytype = {}
    for (e, t), v in eng.items():
        bytype[t] = max(bytype.get(t, 0), v)
    out = {'seq': seq, 'cpu': {'utility': one(H['cpuUtil']), 'time': one(H['cpuTime'])},
           'mem': {k: one(H[k]) for k in ('memAvail', 'commit', 'commitLimit')},
           'gpu': {'engtype': bytype, 'adDed': many(H['gpuAdDed']), 'adSh': many(H['gpuAdSh']),
                   'procDed': len(many(H['gpuPDed'])), 'procSh': len(many(H['gpuPSh']))},
           'disk': {'r': many(H['dR']), 'w': many(H['dW']), 'lat': many(H['dLat'])}}
    sys.stdout.write(json.dumps(out) + '\n')
    sys.stdout.flush()

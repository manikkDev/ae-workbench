// AeSampler: one long-lived, low-overhead system sampler for the CEP panel.
// One PDH query, collected once per tick; per-process stats via process handles (no process enumeration per tick).
// Protocol: one JSON object per line on stdout. Commands on stdin, one per line:
//   pause | resume | interval <ms> | pids <pid,pid,...> | quit        (stdin EOF = quit: the panel died)
// Build: build.cmd (C# 5, .NET Framework 4.x csc that ships with Windows; no runtime to install).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Pdh
{
    public const uint FMT_DOUBLE = 0x200, FMT_NOCAP100 = 0x8000, MORE_DATA = 0x800007D2;
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] public static extern uint PdhOpenQueryW(string src, IntPtr user, out IntPtr q);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] public static extern uint PdhAddEnglishCounterW(IntPtr q, string path, IntPtr user, out IntPtr c);
    [DllImport("pdh.dll")] public static extern uint PdhRemoveCounter(IntPtr c);
    [DllImport("pdh.dll")] public static extern uint PdhCollectQueryData(IntPtr q);
    [DllImport("pdh.dll")] public static extern uint PdhCloseQuery(IntPtr q);
    [DllImport("pdh.dll")] public static extern uint PdhGetFormattedCounterValue(IntPtr c, uint fmt, IntPtr type, out FmtValue v);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] public static extern uint PdhGetFormattedCounterArrayW(IntPtr c, uint fmt, ref uint size, out uint count, IntPtr buf);
    [StructLayout(LayoutKind.Explicit)] public struct FmtValue { [FieldOffset(0)] public uint Status; [FieldOffset(8)] public double Value; }

    public static double? One(IntPtr c, uint fmt)
    {
        FmtValue v;
        if (c == IntPtr.Zero || PdhGetFormattedCounterValue(c, fmt, IntPtr.Zero, out v) != 0 || v.Status > 1) return null;
        return v.Value;
    }
    // Wildcard counter -> (instance, value). Item layout is {ptr name @0, status @8, double @16}, 24 bytes, on x86 and x64.
    public static List<KeyValuePair<string, double>> Many(IntPtr c, uint fmt)
    {
        var list = new List<KeyValuePair<string, double>>();
        uint size = 0, count;
        if (PdhGetFormattedCounterArrayW(c, fmt, ref size, out count, IntPtr.Zero) != MORE_DATA) return list;
        IntPtr buf = Marshal.AllocHGlobal((int)size);
        try
        {
            if (PdhGetFormattedCounterArrayW(c, fmt, ref size, out count, buf) != 0) return list;
            for (int i = 0; i < count; i++)
            {
                IntPtr item = new IntPtr(buf.ToInt64() + i * 24);
                if ((uint)Marshal.ReadInt32(item, 8) > 1) continue;
                list.Add(new KeyValuePair<string, double>(Marshal.PtrToStringUni(Marshal.ReadIntPtr(item)),
                    BitConverter.Int64BitsToDouble(Marshal.ReadInt64(item, 16))));
            }
        }
        finally { Marshal.FreeHGlobal(buf); }
        return list;
    }
}

static class K32
{
    [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] public static extern bool GetProcessTimes(IntPtr h, out long c, out long e, out long k, out long u);
    [DllImport("kernel32.dll")] public static extern bool GetExitCodeProcess(IntPtr h, out uint code);
    [DllImport("kernel32.dll")] public static extern bool K32GetProcessMemoryInfo(IntPtr h, out PMC pmc, uint cb);
    [DllImport("kernel32.dll")] public static extern bool GlobalMemoryStatusEx(ref MSEX m);
    [StructLayout(LayoutKind.Sequential)] public struct PMC
    {
        public uint cb, PageFaultCount;
        public UIntPtr PeakWorkingSetSize, WorkingSetSize, QuotaPeakPagedPoolUsage, QuotaPagedPoolUsage,
            QuotaPeakNonPagedPoolUsage, QuotaNonPagedPoolUsage, PagefileUsage, PeakPagefileUsage, PrivateUsage;
    }
    [StructLayout(LayoutKind.Sequential)] public struct MSEX
    {
        public uint dwLength, dwMemoryLoad;
        public ulong ullTotalPhys, ullAvailPhys, ullTotalPageFile, ullAvailPageFile, ullTotalVirtual, ullAvailVirtual, ullAvailExtendedVirtual;
    }
}

class Watched
{
    public int Pid; public string Name; public IntPtr Handle; public long LastCpu; public IntPtr PrivWsCounter;
}

static class Program
{
    static readonly object Gate = new object();
    static readonly int Ncpu = Environment.ProcessorCount;
    static volatile bool paused, quit;
    static volatile int intervalMs = 2000;
    static int[] pendingPids;                // set by stdin thread, applied by sampler thread
    static readonly AutoResetEvent Wake = new AutoResetEvent(false);
    static TextWriter Out;
    static IntPtr q;
    static readonly Dictionary<string, IntPtr> C = new Dictionary<string, IntPtr>();
    static readonly List<Watched> watched = new List<Watched>();

    static int Main(string[] args)
    {
        Out = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
        var initialPids = new List<int> { Process.GetCurrentProcess().Id };  // always report our own overhead
        for (int i = 0; i + 1 < args.Length; i += 2)
        {
            if (args[i] == "--interval") intervalMs = Math.Max(250, int.Parse(args[i + 1]));
            else if (args[i] == "--pids") foreach (var s in args[i + 1].Split(',')) { int p; if (int.TryParse(s, out p)) initialPids.Add(p); }
            else if (args[i] == "--watch") foreach (var n in args[i + 1].Split(',')) foreach (var p in Process.GetProcessesByName(n)) { initialPids.Add(p.Id); p.Dispose(); }
        }
        if (Pdh.PdhOpenQueryW(null, IntPtr.Zero, out q) != 0) { Emit("{\"type\":\"error\",\"msg\":\"PdhOpenQuery failed\"}"); return 2; }
        Add("cpuUtil", @"\Processor Information(_Total)\% Processor Utility");
        Add("cpuTime", @"\Processor Information(_Total)\% Processor Time");
        Add("memAvail", @"\Memory\Available Bytes");
        Add("commit", @"\Memory\Committed Bytes");
        Add("commitLimit", @"\Memory\Commit Limit");
        Add("gpuEng", @"\GPU Engine(*)\Utilization Percentage");
        Add("gpuAdDed", @"\GPU Adapter Memory(*)\Dedicated Usage");
        Add("gpuAdSh", @"\GPU Adapter Memory(*)\Shared Usage");
        Add("gpuPDed", @"\GPU Process Memory(*)\Dedicated Usage");
        Add("gpuPSh", @"\GPU Process Memory(*)\Shared Usage");
        Add("dR", @"\PhysicalDisk(*)\Disk Read Bytes/sec");
        Add("dW", @"\PhysicalDisk(*)\Disk Write Bytes/sec");
        Add("dLat", @"\PhysicalDisk(*)\Avg. Disk sec/Transfer");
        SetPids(initialPids.ToArray());
        Pdh.PdhCollectQueryData(q);           // prime rate counters

        var reader = new Thread(ReadCommands) { IsBackground = true };
        reader.Start();
        Emit("{\"type\":\"hello\",\"version\":1,\"ncpu\":" + Ncpu + ",\"intervalMs\":" + intervalMs + ",\"pid\":" + Process.GetCurrentProcess().Id + "}");

        long seq = 0; bool primeNext = false;
        var clock = Stopwatch.StartNew();
        long lastTick = clock.ElapsedMilliseconds;
        while (!quit)
        {
            Wake.WaitOne(intervalMs);
            if (quit) break;
            int[] np = Interlocked.Exchange(ref pendingPids, null);
            if (np != null) SetPids(np);
            if (paused) { primeNext = true; continue; }
            long now = clock.ElapsedMilliseconds;
            if (now - lastTick < intervalMs - 50 && np == null) continue;   // woken early by a command
            double wallMs = now - lastTick; lastTick = now;
            Pdh.PdhCollectQueryData(q);
            if (primeNext) { primeNext = false; continue; }  // first collect after a pause would average over the pause
            try { Emit(Sample(++seq, wallMs)); }
            catch (IOException) { break; }      // stdout closed: parent gone
        }
        Cleanup();
        return 0;
    }

    static void Add(string key, string path)
    {
        IntPtr c;
        C[key] = Pdh.PdhAddEnglishCounterW(q, path, IntPtr.Zero, out c) == 0 ? c : IntPtr.Zero;
    }

    static void SetPids(int[] pids)
    {
        var want = new HashSet<int>(pids);
        foreach (var w in watched.ToArray()) if (!want.Contains(w.Pid)) Release(w);
        foreach (int pid in want)
        {
            if (watched.Exists(x => x.Pid == pid)) continue;
            IntPtr h = K32.OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
            if (h == IntPtr.Zero) continue;
            string name = "?";
            try { using (var p = Process.GetProcessById(pid)) name = p.ProcessName; } catch { }
            var w = new Watched { Pid = pid, Name = name, Handle = h };
            long c, e, k, u; if (K32.GetProcessTimes(h, out c, out e, out k, out u)) w.LastCpu = k + u;
            // Task Manager's per-process "Memory" column is the private working set: Process V2 instance is "name:pid".
            Pdh.PdhAddEnglishCounterW(q, @"\Process V2(" + name + ":" + pid + @")\Working Set - Private", IntPtr.Zero, out w.PrivWsCounter);
            watched.Add(w);
        }
    }

    static void Release(Watched w)
    {
        if (w.PrivWsCounter != IntPtr.Zero) Pdh.PdhRemoveCounter(w.PrivWsCounter);
        K32.CloseHandle(w.Handle);
        watched.Remove(w);
    }

    static string Sample(long seq, double wallMs)
    {
        var sb = new StringBuilder(2048);
        sb.Append("{\"type\":\"sample\",\"seq\":").Append(seq).Append(",\"t\":").Append(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        // CPU: Task Manager (Win8+) shows % Processor Utility, clamped to 100. Raw (uncapped) value kept.
        sb.Append(",\"cpu\":{\"utility\":").Append(N(Pdh.One(C["cpuUtil"], Pdh.FMT_DOUBLE | Pdh.FMT_NOCAP100)))
          .Append(",\"time\":").Append(N(Pdh.One(C["cpuTime"], Pdh.FMT_DOUBLE))).Append('}');
        var ms = new K32.MSEX { dwLength = (uint)Marshal.SizeOf(typeof(K32.MSEX)) };
        K32.GlobalMemoryStatusEx(ref ms);
        double? avail = Pdh.One(C["memAvail"], Pdh.FMT_DOUBLE);
        sb.Append(",\"mem\":{\"total\":").Append(ms.ullTotalPhys).Append(",\"available\":").Append(N(avail))
          .Append(",\"used\":").Append(avail.HasValue ? N(ms.ullTotalPhys - avail.Value) : "null")
          .Append(",\"committed\":").Append(N(Pdh.One(C["commit"], Pdh.FMT_DOUBLE)))
          .Append(",\"commitLimit\":").Append(N(Pdh.One(C["commitLimit"], Pdh.FMT_DOUBLE))).Append('}');

        // GPU engines: instance = pid_<pid>_luid_<a>_<b>_phys_<n>_eng_<n>_engtype_<type>.
        // Per engine: sum over processes. Per engtype: max over engines of that type. Overall = max (Task Manager's rule).
        var perEngine = new Dictionary<string, double>(); var engType = new Dictionary<string, string>();
        var pidGpu = new Dictionary<int, double>();
        var pidEng = new Dictionary<string, double>();
        foreach (var kv in Pdh.Many(C["gpuEng"], Pdh.FMT_DOUBLE | Pdh.FMT_NOCAP100))
        {
            string inst = kv.Key; int e = inst.IndexOf("_luid_"); int t = inst.LastIndexOf("_engtype_");
            if (e < 0 || t < 0) continue;
            string engine = inst.Substring(e + 1, t - e - 1); string type = inst.Substring(t + 9);
            double v; perEngine.TryGetValue(engine, out v); perEngine[engine] = v + kv.Value; engType[engine] = type;
            int pid = ParsePid(inst);
            string pk = pid + "|" + engine; double pv; pidEng.TryGetValue(pk, out pv); pidEng[pk] = pv + kv.Value;
        }
        foreach (var kv in pidEng) { int pid = int.Parse(kv.Key.Substring(0, kv.Key.IndexOf('|'))); double m; pidGpu.TryGetValue(pid, out m); if (kv.Value > m) pidGpu[pid] = kv.Value; }
        var byType = new SortedDictionary<string, double>(); double gpuMax = 0;
        foreach (var kv in perEngine) { double m; byType.TryGetValue(engType[kv.Key], out m); if (kv.Value > m) byType[engType[kv.Key]] = kv.Value; if (kv.Value > gpuMax) gpuMax = kv.Value; }
        sb.Append(",\"gpu\":{\"util\":").Append(N(Math.Min(100, gpuMax))).Append(",\"engtype\":{");
        bool first = true;
        foreach (var kv in byType) { if (!first) sb.Append(','); first = false; sb.Append(S(kv.Key)).Append(':').Append(N(Math.Min(100, kv.Value))); }
        sb.Append("},\"adapters\":[");
        var ded = Pdh.Many(C["gpuAdDed"], Pdh.FMT_DOUBLE); var sh = ToMap(Pdh.Many(C["gpuAdSh"], Pdh.FMT_DOUBLE));
        for (int i = 0; i < ded.Count; i++)
        {
            double s; sh.TryGetValue(ded[i].Key, out s);
            if (i > 0) sb.Append(',');
            sb.Append("{\"luid\":").Append(S(ded[i].Key)).Append(",\"dedicated\":").Append(N(ded[i].Value)).Append(",\"shared\":").Append(N(s)).Append('}');
        }
        sb.Append("]}");
        var pDed = SumByPid(Pdh.Many(C["gpuPDed"], Pdh.FMT_DOUBLE)); var pSh = SumByPid(Pdh.Many(C["gpuPSh"], Pdh.FMT_DOUBLE));

        // Disks: per physical disk instance ("0 C: D:", "_Total").
        sb.Append(",\"disk\":[");
        var dR = Pdh.Many(C["dR"], Pdh.FMT_DOUBLE); var dW = ToMap(Pdh.Many(C["dW"], Pdh.FMT_DOUBLE)); var dL = ToMap(Pdh.Many(C["dLat"], Pdh.FMT_DOUBLE));
        for (int i = 0; i < dR.Count; i++)
        {
            double w, l; dW.TryGetValue(dR[i].Key, out w); dL.TryGetValue(dR[i].Key, out l);
            if (i > 0) sb.Append(',');
            sb.Append("{\"name\":").Append(S(dR[i].Key)).Append(",\"readBps\":").Append(N(dR[i].Value)).Append(",\"writeBps\":").Append(N(w)).Append(",\"secPerTransfer\":").Append(N(l)).Append('}');
        }
        sb.Append(']');

        // Free space: fixed, ready volumes only (never touch network drives from the sampler), every 5th sample.
        if (seq % 5 == 1)
        {
            sb.Append(",\"volumes\":[");
            first = true;
            foreach (var d in DriveInfo.GetDrives())
            {
                if (d.DriveType != DriveType.Fixed) continue;
                try
                {
                    if (!d.IsReady) continue;
                    string row = "{\"name\":" + S(d.Name) + ",\"free\":" + d.AvailableFreeSpace + ",\"total\":" + d.TotalSize + "}";
                    if (!first) sb.Append(','); first = false; sb.Append(row);
                }
                catch (IOException) { }
            }
            sb.Append(']');
        }

        // Watched processes (AfterFX, tool-owned PIDs, this sampler). Exited processes are released.
        sb.Append(",\"procs\":[");
        first = true;
        foreach (var w in watched.ToArray())
        {
            uint code;
            if (!K32.GetExitCodeProcess(w.Handle, out code) || code != 259 /* STILL_ACTIVE */)
            {
                if (!first) sb.Append(','); first = false;
                sb.Append("{\"pid\":").Append(w.Pid).Append(",\"name\":").Append(S(w.Name)).Append(",\"exited\":true}");
                Release(w); continue;
            }
            long c, e, k, u; K32.GetProcessTimes(w.Handle, out c, out e, out k, out u);
            double cpu = (k + u - w.LastCpu) / 10000.0 / wallMs / Ncpu * 100.0;  // 100ns ticks -> ms; normalised to all logical CPUs
            w.LastCpu = k + u;
            K32.PMC pmc; K32.K32GetProcessMemoryInfo(w.Handle, out pmc, (uint)Marshal.SizeOf(typeof(K32.PMC)));
            double gd, gs, gu; pDed.TryGetValue(w.Pid, out gd); pSh.TryGetValue(w.Pid, out gs); pidGpu.TryGetValue(w.Pid, out gu);
            if (!first) sb.Append(','); first = false;
            sb.Append("{\"pid\":").Append(w.Pid).Append(",\"name\":").Append(S(w.Name))
              .Append(",\"cpu\":").Append(N(cpu))
              .Append(",\"privateBytes\":").Append(pmc.PrivateUsage.ToUInt64())
              .Append(",\"workingSet\":").Append(pmc.WorkingSetSize.ToUInt64())
              .Append(",\"privateWorkingSet\":").Append(N(Pdh.One(w.PrivWsCounter, Pdh.FMT_DOUBLE)))
              .Append(",\"gpu\":").Append(N(Math.Min(100, gu)))
              .Append(",\"gpuDedicated\":").Append(N(gd)).Append(",\"gpuShared\":").Append(N(gs)).Append('}');
        }
        sb.Append("]}");
        return sb.ToString();
    }

    static int ParsePid(string inst)
    {
        if (!inst.StartsWith("pid_")) return -1;
        int end = inst.IndexOf('_', 4); int pid;
        return end > 4 && int.TryParse(inst.Substring(4, end - 4), out pid) ? pid : -1;
    }
    static Dictionary<int, double> SumByPid(List<KeyValuePair<string, double>> l)
    {
        var d = new Dictionary<int, double>();
        foreach (var kv in l) { int p = ParsePid(kv.Key); double v; d.TryGetValue(p, out v); d[p] = v + kv.Value; }
        return d;
    }
    static Dictionary<string, double> ToMap(List<KeyValuePair<string, double>> l)
    {
        var d = new Dictionary<string, double>(); foreach (var kv in l) d[kv.Key] = kv.Value; return d;
    }
    static string N(double? v)
    {
        if (!v.HasValue || double.IsNaN(v.Value) || double.IsInfinity(v.Value)) return "null";
        return Math.Round(v.Value, 3).ToString("R", CultureInfo.InvariantCulture);
    }
    static string S(string s)
    {
        var sb = new StringBuilder("\"");
        foreach (char ch in s)
        {
            if (ch == '"' || ch == '\\') sb.Append('\\').Append(ch);
            else if (ch < 0x20) sb.Append("\\u").Append(((int)ch).ToString("x4"));
            else sb.Append(ch);
        }
        return sb.Append('"').ToString();
    }
    static void Emit(string line) { lock (Gate) Out.WriteLine(line); }

    static void ReadCommands()
    {
        var input = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
        string line;
        while ((line = input.ReadLine()) != null)
        {
            string[] p = line.Trim().Split(new[] { ' ' }, 2);
            switch (p[0])
            {
                case "pause": paused = true; break;
                case "resume": paused = false; break;
                case "interval": int ms; if (p.Length > 1 && int.TryParse(p[1], out ms)) intervalMs = Math.Max(250, ms); break;
                case "pids":
                    var l = new List<int> { Process.GetCurrentProcess().Id };
                    if (p.Length > 1) foreach (var s in p[1].Split(',')) { int x; if (int.TryParse(s, out x)) l.Add(x); }
                    pendingPids = l.ToArray(); break;
                case "quit": quit = true; break;
                default: Emit("{\"type\":\"error\",\"msg\":" + S("unknown command: " + p[0]) + "}"); break;
            }
            Wake.Set();
            if (quit) return;
        }
        quit = true; Wake.Set();   // stdin EOF: parent (CEP panel) is gone
    }

    static void Cleanup()
    {
        foreach (var w in watched.ToArray()) Release(w);
        if (q != IntPtr.Zero) Pdh.PdhCloseQuery(q);   // closes every counter handle in the query
        try { Emit("{\"type\":\"bye\"}"); } catch (IOException) { }
    }
}

# Benchmark candidate: one persistent Windows PowerShell 5.1 running Get-Counter -Continuous (same counter set, 2 s).
$paths = @(
  '\Processor Information(_Total)\% Processor Utility', '\Processor Information(_Total)\% Processor Time',
  '\Memory\Available Bytes', '\Memory\Committed Bytes', '\Memory\Commit Limit',
  '\GPU Engine(*)\Utilization Percentage', '\GPU Adapter Memory(*)\Dedicated Usage', '\GPU Adapter Memory(*)\Shared Usage',
  '\GPU Process Memory(*)\Dedicated Usage', '\GPU Process Memory(*)\Shared Usage',
  '\PhysicalDisk(*)\Disk Read Bytes/sec', '\PhysicalDisk(*)\Disk Write Bytes/sec', '\PhysicalDisk(*)\Avg. Disk sec/Transfer')
# Note: Get-Counter takes LOCALISED counter paths; these English paths only work on an English-language Windows.
$seq = 0
Get-Counter -Counter $paths -SampleInterval 2 -Continuous -ErrorAction SilentlyContinue | ForEach-Object {
  $seq++
  $eng = @{}
  foreach ($s in $_.CounterSamples) {
    if ($s.Path -like '*gpu engine*') {
      $i = $s.InstanceName; $e = $i.IndexOf('_luid_'); $t = $i.LastIndexOf('_engtype_')
      if ($e -ge 0 -and $t -ge 0) { $k = $i.Substring($t + 9); $eng[$k] = [math]::Max([double]$eng[$k], $s.CookedValue) }
    }
  }
  [Console]::Out.WriteLine((@{ seq = $seq; n = $_.CounterSamples.Count; cpu = $_.CounterSamples[0].CookedValue; gpu = $eng } | ConvertTo-Json -Compress))
}

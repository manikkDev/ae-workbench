# Downloads the RIFE frame-interpolation engine (rife-ncnn-vulkan, MIT, by nihui) from its official GitHub release,
# checks the zip's SHA-256 and unpacks it into worker\third_party\rife-ncnn-vulkan. Run only when the editor asks.
# Output: NDJSON lines ({"type":"progress"...} / {"type":"result"...} / {"type":"error"...}) for the panel's job bar.
#   powershell -NoProfile -File worker\interp\fetch.ps1
$ErrorActionPreference = "Stop"
$Version = "20221029"
$Url = "https://github.com/nihui/rife-ncnn-vulkan/releases/download/$Version/rife-ncnn-vulkan-$Version-windows.zip"
$Sha256 = "d8e4d772d26cd8006ef0ad0bc82eb191b53c68677d1ae2f42506d74cbbbea606"  # first download 2026-12-12 (GitHub lists no digest for this release)
$Size = 431540241

$Third = Join-Path (Split-Path -Parent (Split-Path -Parent $PSCommandPath)) "third_party"
$Dl = Join-Path $Third "_dl"
$Zip = Join-Path $Dl "rife-ncnn-vulkan-$Version-windows.zip"
$Dest = Join-Path $Third "rife-ncnn-vulkan"

function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
function Hash($f) { (Get-FileHash -Algorithm SHA256 -LiteralPath $f).Hash.ToLower() }

try {
    New-Item -ItemType Directory -Force $Dl | Out-Null
    if ((Test-Path $Zip) -and (Hash $Zip) -ne $Sha256) { Remove-Item -LiteralPath $Zip -Force }  # partial or tampered: fetch again
    if (-not (Test-Path $Zip)) {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $req = [Net.HttpWebRequest]::Create($Url); $req.UserAgent = "AEWorkbench-fetch"
        $resp = $req.GetResponse(); $in = $resp.GetResponseStream()
        $part = "$Zip.part"; $out = [IO.File]::Create($part)
        $buf = New-Object byte[] 1048576; $done = 0; $last = -1
        try {
            while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) {
                $out.Write($buf, 0, $n); $done += $n
                $mb = [int]($done / 1MB); if ($mb -ne $last -and $mb % 8 -eq 0) { $last = $mb; Say @{ type = "progress"; done = $mb; total = [int]($Size / 1MB); note = "downloading engine (MB)" } }
            }
        } finally { $out.Close(); $in.Close(); $resp.Close() }
        Move-Item -LiteralPath $part $Zip -Force
    }
    Say @{ type = "progress"; done = 0; total = 1; note = "checking SHA-256" }
    $h = Hash $Zip
    if ($h -ne $Sha256) { Remove-Item -LiteralPath $Zip -Force; throw "SHA-256 mismatch: got $h, expected $Sha256. The download was removed." }
    Say @{ type = "progress"; done = 0; total = 1; note = "unpacking" }
    $tmp = Join-Path $Dl "x"; if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
    New-Item -ItemType Directory $tmp | Out-Null
    & "$env:SystemRoot\System32\tar.exe" -xf $Zip -C $tmp  # bsdtar: much faster than Expand-Archive on 430 MB
    if ($LASTEXITCODE) { throw "tar could not unpack the zip (exit $LASTEXITCODE)" }
    $inner = Get-ChildItem $tmp -Directory | Select-Object -First 1
    if (-not (Test-Path (Join-Path $inner.FullName "rife-ncnn-vulkan.exe"))) { throw "rife-ncnn-vulkan.exe is not in the zip" }
    if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
    Move-Item -LiteralPath $inner.FullName $Dest
    Set-Content -LiteralPath (Join-Path $Dest "AEW-VERSION.txt") "$Version $h" -Encoding ascii  # read by interp.py status
    Remove-Item -Recurse -Force $tmp
    Say @{ type = "result"; ok = $true; version = $Version; sha256 = $h; path = $Dest; url = $Url }
} catch {
    Say @{ type = "error"; message = "Engine download failed: " + $_.Exception.Message }
    exit 1
}

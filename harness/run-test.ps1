# Runs one or more live-AE test suites and prints failures. Usage: .\run-test.ps1 t_actions,t_dup
param([Parameter(Mandatory)][string[]]$Suites, [int]$TimeoutSec = 120)
$Suites = @($Suites | ForEach-Object { $_ -split "," } | Where-Object { $_ })  # "-File" passes a,b,c as one string
$bad = 0
foreach ($t in $Suites) {
  & "$PSScriptRoot\run-jsx.ps1" -Script "tests\$t.jsx" -TimeoutSec $TimeoutSec | Out-Null
  $j = Get-Content "$PSScriptRoot\out\$t.json" -Raw | ConvertFrom-Json
  "$t fails $($j.fails) / $($j.total)"; $bad += $j.fails
  $j.results | Where-Object { -not $_.pass -or $_.name -like 'info*' } | ForEach-Object { '  ' + $_.name + ' :: ' + ($_.detail | ConvertTo-Json -Compress -Depth 4) }
}
exit $bad

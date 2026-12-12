# Removes the panel link. Keeps your shelf, presets and settings unless -RemoveData is given.
param([switch]$RemoveData)
$link = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.aew.workbench'
if (Test-Path $link) { cmd /c rmdir "$link" | Out-Null; "Panel link removed." } else { "Panel link was not installed." }
$data = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'AEWorkbench'
if ($RemoveData) { if (Test-Path $data) { Remove-Item -Recurse -Force $data -Confirm:$false; "Data removed: $data" } } else { "Kept your data: $data" }
"To remove the MCP entry: claude mcp remove ae-workbench --scope project"

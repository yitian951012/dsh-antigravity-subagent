param(
  [string]$OutDir = 'docs/evidence/phase0/process'
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# 只记录进程标识，不输出 CommandLine，避免 prompt/参数泄露
$procs = Get-CimInstance Win32_Process |
  Where-Object { $_.Name -match '^agy(\.exe)?$' } |
  Select-Object ProcessId, ParentProcessId, Name

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$report = [pscustomobject]@{
  timestamp = (Get-Date).ToString('o')
  count     = @($procs).Count
  processes = @($procs)
}

$report | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $OutDir "process-$stamp.json") -Encoding UTF8
$report | ConvertTo-Json -Depth 4

param(
  [Parameter(Mandatory = $true)][string]$Prompt,
  [ValidateSet('json', 'stream-json', 'text')][string]$Format = 'json',
  [int]$TimeoutSec = 300,
  [string]$OutDir = 'docs/evidence/phase0/headless'
)

$ErrorActionPreference = 'Stop'
$agyCmd = Get-Command agy -ErrorAction SilentlyContinue
if (-not $agyCmd) { throw 'AGY_NOT_FOUND: agy 不在 PATH，无法运行 headless 探针' }
$agy = $agyCmd.Source

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$base = Join-Path $OutDir "run-$stamp"
New-Item -ItemType Directory -Force -Path $base | Out-Null

$stdout = Join-Path $base 'stdout.txt'
$stderr = Join-Path $base 'stderr.txt'
$start = Get-Date

& $agy -p $Prompt --output-format $Format --print-timeout "${TimeoutSec}s" 1> $stdout 2> $stderr
$code = $LASTEXITCODE
$end = Get-Date

$sha = [System.Security.Cryptography.SHA256]::Create()
$bytes = [System.Text.Encoding]::UTF8.GetBytes($Prompt)
$promptHash = [Convert]::ToHexString($sha.ComputeHash($bytes))
$sha.Dispose()

$meta = [pscustomobject]@{
  timestamp     = $start.ToString('o')
  duration_ms   = [int]($end - $start).TotalMilliseconds
  exit_code     = $code
  format        = $Format
  timeout_s     = $TimeoutSec
  agy_path      = $agy
  prompt_sha256 = $promptHash
  prompt_bytes  = $bytes.Length
  stdout_path   = $stdout
  stderr_path   = $stderr
}
$meta | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $base 'meta.json') -Encoding UTF8

Write-Output "exit_code=$code"
Write-Output "evidence=$base"

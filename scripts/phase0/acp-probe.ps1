param(
  [string]$OutDir = 'docs/evidence/phase0/acp'
)

$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$agyCmd = Get-Command agy -ErrorAction SilentlyContinue
if (-not $agyCmd) { throw 'AGY_NOT_FOUND: agy 不在 PATH，无法运行 ACP 探针' }
$agy = $agyCmd.Source

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$base = Join-Path $OutDir "run-$stamp"
New-Item -ItemType Directory -Force -Path $base | Out-Null

$commands = @(
  @{ name = 'version'; args = @('--version') },
  @{ name = 'acp-help'; args = @('acp', '--help') },
  @{ name = 'models'; args = @('models') }
)

$results = foreach ($c in $commands) {
  $out = Join-Path $base "$($c.name).stdout.txt"
  $err = Join-Path $base "$($c.name).stderr.txt"
  & $agy @($c.args) 1> $out 2> $err
  [pscustomobject]@{
    command   = "agy $($c.args -join ' ')"
    exit_code = $LASTEXITCODE
    stdout    = $out
    stderr    = $err
  }
}

$meta = [pscustomobject]@{
  timestamp = (Get-Date).ToString('o')
  agy_path  = $agy
  results   = $results
}
$meta | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $base 'meta.json') -Encoding UTF8
$results | Format-Table -AutoSize

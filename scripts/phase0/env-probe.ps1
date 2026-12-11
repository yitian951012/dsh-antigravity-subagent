param(
  [string]$OutDir = 'docs/evidence/phase0/env'
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$vars = @(
  'GOOGLE_APPLICATION_CREDENTIALS',
  'AGY_ADC_AUTH',
  'GOOGLE_CLOUD_PROJECT',
  'GOOGLE_CLOUD_QUOTA_PROJECT',
  'GOOGLE_CLOUD_LOCATION',
  'GEMINI_API_KEY',
  'DEEPSEEK_API_KEY',
  'DATABASE_URL',
  'KUBECONFIG',
  'SSH_AUTH_SOCK',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'NODE_OPTIONS'
)

$rows = foreach ($v in $vars) {
  [pscustomobject]@{
    variable = $v
    present  = ($null -ne [Environment]::GetEnvironmentVariable($v))
  }
}

$agyCmd = Get-Command agy -ErrorAction SilentlyContinue
$report = [pscustomobject]@{
  timestamp             = (Get-Date).ToString('o')
  agy_path              = if ($agyCmd) { $agyCmd.Source } else { $null }
  agy_default_path      = (Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe')
  agy_default_path_exists = (Test-Path (Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'))
  variables             = $rows
}

$report | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $OutDir 'env.json') -Encoding UTF8
$rows | Format-Table -AutoSize | Out-String | Set-Content (Join-Path $OutDir 'env.txt') -Encoding UTF8

# 只输出存在性，不输出变量值
$rows | Format-Table -AutoSize

# Installs MetaTrader 5 from MetaQuotes on a throwaway Windows build machine and compiles
# mt5/QuadBasket.mq5 with the real MetaEditor. Usage: compile-mql.ps1 -Out <folder for the .ex5>
param([string]$Out = 'ex5')
$ErrorActionPreference = 'Stop'

$setup = Join-Path $env:RUNNER_TEMP 'mt5setup.exe'
Invoke-WebRequest 'https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5setup.exe' -OutFile $setup
$sig = Get-AuthenticodeSignature $setup
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'MetaQuotes') {
  throw "mt5setup.exe is not signed by MetaQuotes: $($sig.Status) $($sig.SignerCertificate.Subject)"
}
Start-Process $setup -ArgumentList '/auto'
$dir = 'C:\Program Files\MetaTrader 5'
$editor = Join-Path $dir 'metaeditor64.exe'
$end = (Get-Date).AddMinutes(8)
while (-not (Test-Path $editor) -and (Get-Date) -lt $end) { Start-Sleep 5 }
if (-not (Test-Path $editor)) { throw 'MetaTrader 5 did not install' }

# the first start of the program unpacks the standard library (Trade.mqh)
function Find-Library {
  Get-ChildItem "$env:APPDATA\MetaQuotes\Terminal\*\MQL5\Include\Trade\Trade.mqh", "$dir\MQL5\Include\Trade\Trade.mqh" -ErrorAction SilentlyContinue | Select-Object -First 1
}
$lib = $null
$end = (Get-Date).AddMinutes(4)
while (-not $lib -and (Get-Date) -lt $end) { Start-Sleep 5; $lib = Find-Library }
if (-not $lib) {
  Get-Process terminal64 -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Process (Join-Path $dir 'terminal64.exe') -ArgumentList '/portable'
  $end = (Get-Date).AddMinutes(4)
  while (-not $lib -and (Get-Date) -lt $end) { Start-Sleep 5; $lib = Find-Library }
}
Start-Sleep 20
Get-Process terminal64, mt5setup, metaeditor64 -ErrorAction SilentlyContinue | Stop-Process -Force
if (-not $lib) { throw 'The MQL5 standard library did not appear' }

$mql = Split-Path (Split-Path (Split-Path $lib.FullName))
$work = Join-Path $mql 'Experts\QuadBasket'
New-Item -ItemType Directory -Force $work | Out-Null
Copy-Item mt5\QuadBasket.mq5 $work -Force
$src = Join-Path $work 'QuadBasket.mq5'
$log = Join-Path $env:RUNNER_TEMP 'compile.log'
Start-Process $editor -ArgumentList "/compile:`"$src`"", "/include:`"$mql`"", "/log:`"$log`"" -Wait
$text = (Get-Content $log -Encoding Unicode) -join "`n"
Write-Host $text

$ex5 = Join-Path $work 'QuadBasket.ex5'
if ($text -notmatch 'Result:\s*(\d+)\s+errors?,\s*(\d+)\s+warnings?') { throw 'No compile result in the log' }
if ([int]$Matches[1] -gt 0 -or -not (Test-Path $ex5)) { throw 'The robot did not compile' }
if ([int]$Matches[2] -gt 0) { Write-Host "::warning::The robot compiled with $($Matches[2]) warnings" }
New-Item -ItemType Directory -Force $Out | Out-Null
Copy-Item $ex5 $Out -Force
Get-ChildItem $Out

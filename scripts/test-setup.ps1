# Checks the choices of the Windows setup program on a throwaway build machine.
# Runs after the app is already installed once. Leaves that install in place.
$ErrorActionPreference = 'Stop'
$setup = (Get-ChildItem desktop/out/*-setup.exe).FullName
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
function install($a) {
  $p = Start-Process $setup -ArgumentList $a -PassThru
  if (-not $p.WaitForExit(240000)) { throw 'The installer did not finish' }
}
function links { @(Get-ChildItem "$([Environment]::GetFolderPath('Desktop'))\QuadBasket.lnk", "$env:PUBLIC\Desktop\QuadBasket.lnk" -ErrorAction SilentlyContinue).Count }
function startup { $null -ne (Get-ItemProperty $run -Name QuadBasket -ErrorAction SilentlyContinue) }

if ((links) -lt 1) { throw 'No desktop icon after a plain install' }
if (startup) { throw 'Start with Windows was switched on without asking' }
install '/S','/currentuser','/NODESKTOP','/STARTUP','/D=C:\QuadBasket Test'
if ((links) -ne 0) { throw '/NODESKTOP left the desktop icon' }
if (-not (startup)) { throw '/STARTUP did nothing' }
install '/S','/currentuser','/D=C:\QuadBasket Test'
if (-not (startup)) { throw 'Installing again forgot the start-with-Windows choice' }
Remove-ItemProperty $run -Name QuadBasket
Write-Host 'Setup choices work'

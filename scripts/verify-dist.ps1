# Installer acceptance test: silent install -> verify version -> launch -> uninstall.
# Usage: npm run verify:dist
$ErrorActionPreference = 'Stop'

# Avoid inheriting Electron's Node mode from some CI/dev shells.
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

$root = Split-Path -Parent $PSScriptRoot
$pkg = Get-Content (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $pkg.version
$installer = Join-Path $root "release\PersonalToolbox-Setup-$version.exe"

if (-not (Test-Path $installer)) {
  throw "Installer not found: $installer (run npm run dist first)"
}

Write-Host "== PersonalToolbox installer acceptance v$version =="
Write-Host "Installer: $installer"
Write-Host ("Size: {0:N1} MB" -f ((Get-Item $installer).Length / 1MB))

$target = Join-Path $env:TEMP ("pt-verify-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
Write-Host "Target: $target"

try {
  Write-Host "`n[1/5] Silent install..."
  $install = Start-Process -FilePath $installer -ArgumentList '/S', "/D=$target" -Wait -PassThru
  if ($install.ExitCode -ne 0) { throw "Installer exit code $($install.ExitCode)" }

  $exe = Join-Path $target 'PersonalToolbox.exe'
  if (-not (Test-Path $exe)) { throw "PersonalToolbox.exe was not installed" }

  Write-Host "[2/5] Check exe version info..."
  $info = (Get-Item $exe).VersionInfo
  Write-Host "  ProductVersion = $($info.ProductVersion)"
  Write-Host "  FileVersion    = $($info.FileVersion)"
  Write-Host "  ProductName    = $($info.ProductName)"
  if ($info.ProductVersion -notlike "$version*") { throw "Exe ProductVersion does not match $version" }

  Write-Host "[3/5] Launch app..."
  $app = Start-Process -FilePath $exe -PassThru
  Start-Sleep -Seconds 6
  $app.Refresh()
  if ($app.HasExited) { throw "App exited unexpectedly (exit $($app.ExitCode))" }
  Write-Host "  Window title: $($app.MainWindowTitle)"
  if ($app.MainWindowTitle -notlike '*PersonalToolbox*' -and $app.MainWindowTitle -notlike '*v1*') {
    throw "Window title not recognized: $($app.MainWindowTitle)"
  }
  Stop-Process -Id $app.Id -Force
  Start-Sleep -Seconds 2

  Write-Host "[4/5] Uninstall..."
  $uninstaller = Join-Path $target 'Uninstall PersonalToolbox.exe'
  if (-not (Test-Path $uninstaller)) { throw "Uninstaller not found: $uninstaller" }
  Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
  Start-Sleep -Seconds 4
  if (Test-Path $exe) { throw "App still exists after uninstall" }

  Write-Host "[5/5] Cleanup..."
  if (Test-Path $target) { Remove-Item $target -Recurse -Force -ErrorAction SilentlyContinue }

  Write-Host "`nPASS: install / version / launch / uninstall all OK."
} catch {
  Write-Host "`nFAIL: $_" -ForegroundColor Red
  if (Test-Path $target) {
    Write-Host "Kept workspace directory: $target" -ForegroundColor Yellow
  }
  exit 1
}

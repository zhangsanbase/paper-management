$ErrorActionPreference = "Stop"

# NOTE: keep this file pure ASCII. Windows PowerShell 5.1 reads BOM-less .ps1 files
# using the system ANSI code page (936 here), and non-ASCII comments can swallow the
# following newline, merging the next line of code into the comment.

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $ProjectRoot

function Resolve-Python310 {
  $Candidates = New-Object System.Collections.Generic.List[string]
  foreach ($CmdName in @("python", "python3")) {
    foreach ($Match in (Get-Command $CmdName -All -ErrorAction SilentlyContinue)) {
      if ($Match.Source -and ($Match.Source -notlike "*\WindowsApps\*")) {
        $Candidates.Add($Match.Source)
      }
    }
  }
  $PyLauncher = Get-Command "py" -ErrorAction SilentlyContinue
  if ($PyLauncher) {
    $PyPath = & $PyLauncher.Source -3 -c "import sys; print(sys.executable)" 2>$null
    if ($LASTEXITCODE -eq 0 -and $PyPath) {
      $Candidates.Add($PyPath.Trim())
    }
  }
  foreach ($Exe in ($Candidates | Select-Object -Unique)) {
    & $Exe -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" 2>$null
    if ($LASTEXITCODE -eq 0) {
      return $Exe
    }
  }
  return $null
}

$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
if (!(Test-Path $VenvPython)) {
  $PythonExe = Resolve-Python310
  if (!$PythonExe) {
    Write-Host ""
    Write-Host "[ERROR] Python 3.10 or newer was not found on this machine." -ForegroundColor Red
    Write-Host "Please install Python 3.10+ from https://www.python.org/downloads/ (check 'Add python.exe to PATH'), then re-run."
    Write-Host ""
    exit 1
  }
  Write-Host ("Using Python: " + $PythonExe)
  Write-Host "Preparing local environment (creating .venv and installing dependencies)..."
  & $PythonExe (Join-Path $ProjectRoot "prepare_environment.py")
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
} else {
  Write-Host "Checking local environment..."
  & $VenvPython (Join-Path $ProjectRoot "prepare_environment.py")
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
}

Write-Host "Creating desktop shortcut..."
& (Join-Path $ProjectRoot "create_shortcut.ps1")

$WScript = Join-Path $env:WINDIR "System32\wscript.exe"
$TrayShim = Join-Path $ProjectRoot "launch_tray.vbs"
if ((Test-Path $WScript) -and (Test-Path $TrayShim)) {
  Write-Host "Starting Paper Manager tray launcher..."
  Start-Process -FilePath $WScript -ArgumentList ('"' + $TrayShim + '"') -WorkingDirectory $ProjectRoot
} else {
  Write-Host "Starting Paper Manager..."
  & (Join-Path $ProjectRoot "start.ps1")
}

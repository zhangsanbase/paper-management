$ErrorActionPreference = "Stop"

# NOTE: keep this file pure ASCII. Windows PowerShell 5.1 reads BOM-less .ps1 files
# using the system ANSI code page (936 here), and non-ASCII comments can swallow the
# following newline, merging the next line of code into the comment.

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $ProjectRoot

$DistIndex = Join-Path $ProjectRoot "frontend\dist\index.html"
$BuildStamp = Join-Path $ProjectRoot "frontend\.build-stamp"
if (!(Test-Path $DistIndex) -or !(Test-Path $BuildStamp)) {
  throw "frontend/dist or frontend/.build-stamp is missing. Run 'npm run build' and update the build stamp first."
}

$CheckPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
if (!(Test-Path $CheckPython)) {
  $CheckPython = "python"
}
& $CheckPython -c "from prepare_environment import frontend_build_needed; raise SystemExit(1 if frontend_build_needed() else 0)"
if ($LASTEXITCODE -ne 0) {
  throw "frontend/dist is out of sync with frontend/.build-stamp. Rebuild frontend and refresh .build-stamp before exporting."
}

$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$BackupsDir = Join-Path $ProjectRoot "backups"
$StageParent = Join-Path $BackupsDir ("release-stage-" + $Timestamp)
$StageRoot = Join-Path $StageParent "PaperManager"
$ZipPath = Join-Path $BackupsDir ("PaperManager-release-" + $Timestamp + ".zip")

function Copy-FilteredTree {
  param(
    [string]$SourceDir,
    [string]$TargetDir,
    [string[]]$ExcludeNames
  )

  New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
  foreach ($Entry in (Get-ChildItem -LiteralPath $SourceDir -Force)) {
    if ($ExcludeNames -contains $Entry.Name) {
      continue
    }
    if ($Entry.PSIsContainer) {
      Copy-FilteredTree -SourceDir $Entry.FullName -TargetDir (Join-Path $TargetDir $Entry.Name) -ExcludeNames $ExcludeNames
    } else {
      if ($Entry.Extension -in @(".pyc", ".pyo")) {
        continue
      }
      Copy-Item -LiteralPath $Entry.FullName -Destination (Join-Path $TargetDir $Entry.Name) -Force
    }
  }
}

try {
  New-Item -ItemType Directory -Path $StageRoot -Force | Out-Null

  $RootFiles = @(
    "README.md",
    "LICENSE",
    "requirements.txt",
    "prepare_environment.py",
    "launcher.pyw",
    "launch_tray.vbs",
    "start.ps1",
    "stop.ps1",
    "create_shortcut.ps1",
    "index.html",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "vite.config.ts"
  )
  foreach ($File in $RootFiles) {
    $Src = Join-Path $ProjectRoot $File
    if (Test-Path -LiteralPath $Src) {
      Copy-Item -LiteralPath $Src -Destination (Join-Path $StageRoot $File) -Force
    }
  }

  # Copy Chinese-named batch wrappers dynamically via literal paths
  foreach ($Bat in (Get-ChildItem -LiteralPath $ProjectRoot -Filter "*.bat" -File)) {
    Copy-Item -LiteralPath $Bat.FullName -Destination (Join-Path $StageRoot $Bat.Name) -Force
  }

  Copy-FilteredTree -SourceDir (Join-Path $ProjectRoot "backend") -TargetDir (Join-Path $StageRoot "backend") -ExcludeNames @("__pycache__", ".pytest_cache")
  Copy-FilteredTree -SourceDir (Join-Path $ProjectRoot "src") -TargetDir (Join-Path $StageRoot "src") -ExcludeNames @("__pycache__")
  Copy-FilteredTree -SourceDir (Join-Path $ProjectRoot "assets") -TargetDir (Join-Path $StageRoot "assets") -ExcludeNames @()
  Copy-FilteredTree -SourceDir (Join-Path $ProjectRoot "model_bridge") -TargetDir (Join-Path $StageRoot "model_bridge") -ExcludeNames @("node_modules")
  Copy-FilteredTree -SourceDir (Join-Path $ProjectRoot "scripts") -TargetDir (Join-Path $StageRoot "scripts") -ExcludeNames @()

  $FrontendStage = Join-Path $StageRoot "frontend"
  New-Item -ItemType Directory -Path $FrontendStage -Force | Out-Null
  Copy-FilteredTree -SourceDir (Join-Path $ProjectRoot "frontend\dist") -TargetDir (Join-Path $FrontendStage "dist") -ExcludeNames @()
  Copy-Item -LiteralPath $BuildStamp -Destination (Join-Path $FrontendStage ".build-stamp") -Force

  $DataStage = Join-Path $StageRoot "data"
  New-Item -ItemType Directory -Path $DataStage -Force | Out-Null
  $GitKeep = Join-Path $ProjectRoot "data\.gitkeep"
  if (Test-Path -LiteralPath $GitKeep) {
    Copy-Item -LiteralPath $GitKeep -Destination (Join-Path $DataStage ".gitkeep") -Force
  } else {
    New-Item -ItemType File -Path (Join-Path $DataStage ".gitkeep") -Force | Out-Null
  }
  New-Item -ItemType Directory -Path (Join-Path $StageRoot "library_files") -Force | Out-Null

  if (Test-Path -LiteralPath $ZipPath) {
    Remove-Item -LiteralPath $ZipPath -Force
  }
  Compress-Archive -Path $StageRoot -DestinationPath $ZipPath -CompressionLevel Optimal

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $Archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    $ForbiddenRegex = '(^|/)(config\.json|model_auth\.json|pi_auth_context\.json|pdf_viewer\.json|SECURITY_AUDIT\.md|\.venv|node_modules)|\.sqlite3|\.log$'
    foreach ($Entry in $Archive.Entries) {
      $Normalized = $Entry.FullName.Replace('\', '/')
      if ($Normalized -match $ForbiddenRegex) {
        throw ("Forbidden file leaked into release archive: " + $Normalized)
      }
    }
  } finally {
    $Archive.Dispose()
  }

  $SizeMb = [Math]::Round(((Get-Item -LiteralPath $ZipPath).Length / 1MB), 2)
  Write-Host ("Release archive created: " + $ZipPath + " (" + $SizeMb + " MB)")
} finally {
  if (Test-Path -LiteralPath $StageParent) {
    Remove-Item -LiteralPath $StageParent -Recurse -Force -ErrorAction SilentlyContinue
  }
}

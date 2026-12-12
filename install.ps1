# ==============================================================================
# Three.js Autopilot v3.0 - Installer (Windows PowerShell 5.1+ / PowerShell 7+)
#
# 1. Installs npm dependencies & compiles the 7-tool TypeScript MCP server.
# 2. Materializes ~/.gemini/config/plugins/threejs-autopilot as a real directory
#    (so Antigravity's Language Server plugin scanner discovers it immediately on
#    Windows without skipping root reparse points), linking node_modules via a
#    junction to save disk space.
# 3. Runs a fast preflight doctor check.
#
# NOTE: Pure ASCII for Windows PowerShell 5.1 compatibility.
# ==============================================================================

param(
    [switch]$SkipBuild,
    [switch]$Local
)

$ErrorActionPreference = "Stop"
$RepoUrl = "https://github.com/baehaqi-rf/threejs-autopilot.git"

# --- Bootstrap mode: executed via Invoke-Expression, no script directory -------
if (-not $PSScriptRoot) {
    $cloneDir = $env:THREEJS_AUTOPILOT_HOME
    if (-not $cloneDir) { $cloneDir = Join-Path $HOME ".gemini\threejs-autopilot" }
    if (Test-Path (Join-Path $cloneDir ".git")) {
        Write-Host "Updating existing clone: $cloneDir" -ForegroundColor Yellow
        git -C $cloneDir pull --ff-only
    } else {
        Write-Host "Cloning $RepoUrl -> $cloneDir" -ForegroundColor Yellow
        git clone $RepoUrl $cloneDir
    }
    if ($LASTEXITCODE -ne 0) { throw "git failed (exit $LASTEXITCODE)." }
    & (Join-Path $cloneDir "install.ps1") -SkipBuild:$SkipBuild -Local:$Local
    return
}

$repoDir    = $PSScriptRoot
$configDir  = Join-Path $HOME ".gemini\config"
$pluginsDir = Join-Path $configDir "plugins"
$tgtPlugin  = Join-Path $pluginsDir "threejs-autopilot"

if (-not (Test-Path (Join-Path $repoDir "plugin.json"))) {
    throw "plugin.json not found under $repoDir"
}

function Test-IsLink([string]$Path) {
    $item = Get-Item -Force $Path
    return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
}

Write-Host "Installing Three.js Autopilot v3.0 from $repoDir" -ForegroundColor Cyan

# --- 1. Install dependencies & build TypeScript MCP server ---------------------
if (-not $SkipBuild) {
    Write-Host "Installing npm dependencies & building MCP server..." -ForegroundColor Yellow
    Push-Location $repoDir
    try {
        npm install --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm install failed (exit $LASTEXITCODE)" }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed (exit $LASTEXITCODE)" }
    } finally {
        Pop-Location
    }
}

# --- 2. Materialize real Antigravity plugin directory --------------------------
New-Item -ItemType Directory -Force -Path $pluginsDir | Out-Null

if (Test-Path $tgtPlugin) {
    if (Test-IsLink $tgtPlugin) {
        cmd /c rmdir "$tgtPlugin" | Out-Null
    } else {
        $existingNm = Join-Path $tgtPlugin "node_modules"
        if ((Test-Path $existingNm) -and (Test-IsLink $existingNm)) {
            cmd /c rmdir "$existingNm" | Out-Null
        }
        Remove-Item -Recurse -Force $tgtPlugin
    }
}

New-Item -ItemType Directory -Force -Path $tgtPlugin | Out-Null

$bundleFiles = @("plugin.json", "mcp_config.json", "package.json", "README.md", "LICENSE")
foreach ($f in $bundleFiles) {
    $src = Join-Path $repoDir $f
    if (Test-Path $src) { Copy-Item -Force $src (Join-Path $tgtPlugin $f) }
}

$bundleDirs = @("assets", "skills", "agents", "rules", "templates", "dist", "bin")
foreach ($d in $bundleDirs) {
    $src = Join-Path $repoDir $d
    if (Test-Path $src) { Copy-Item -Recurse -Force $src (Join-Path $tgtPlugin $d) }
}

$srcNodeModules = Join-Path $repoDir "node_modules"
$tgtNodeModules = Join-Path $tgtPlugin "node_modules"
if (Test-Path $srcNodeModules) {
    New-Item -ItemType Junction -Path $tgtNodeModules -Target $srcNodeModules | Out-Null
}

Write-Host "Installed Antigravity plugin: $tgtPlugin" -ForegroundColor Green

# --- 3. Optional per-workspace skill copy --------------------------------------
if ($Local) {
    $localSkill = Join-Path (Get-Location) ".agents\skills\threejs-autopilot"
    New-Item -ItemType Directory -Force -Path $localSkill | Out-Null
    Copy-Item -Recurse -Force (Join-Path $repoDir "skills\threejs-autopilot\*") $localSkill
    Write-Host "Copied workspace skill: $localSkill" -ForegroundColor Green
}

# --- 4. Self-check -------------------------------------------------------------
if (-not (Test-Path (Join-Path $tgtPlugin "dist\index.js"))) {
    throw "Self-check failed: dist\index.js not found under $tgtPlugin"
}

Write-Host ""
Write-Host "Running preflight doctor..." -ForegroundColor Cyan
node (Join-Path $repoDir "bin\cli.mjs") doctor
Write-Host ""
Write-Host "Done! Three.js Autopilot v3.0 is installed as a native Google Antigravity Plugin." -ForegroundColor Green
Write-Host "Skills, Rules, Agent persona, and 7 MCP tools are active automatically." -ForegroundColor Cyan

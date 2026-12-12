# ==============================================================================
# Three.js Autopilot v3.0 - Installer (Windows PowerShell 5.1+ / PowerShell 7+)
#
# 1. Installs npm dependencies & compiles the 7-tool TypeScript MCP server.
# 2. Links ~/.gemini/config/plugins/threejs-autopilot -> <repo> via Directory
#    Junction (no admin rights needed), exposing plugin.json, mcp_config.json,
#    skills/threejs-autopilot, agents/threejs-autopilot.md, rules/AGENTS.md,
#    and assets/logo.svg as a native Google Antigravity Plugin.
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
$archive    = Join-Path $HOME ".gemini\archived_plugins"
$stamp      = Get-Date -Format "yyyyMMdd-HHmmss"

if (-not (Test-Path (Join-Path $repoDir "plugin.json"))) {
    throw "plugin.json not found under $repoDir"
}

function Test-IsLink([string]$Path) {
    $item = Get-Item -Force $Path
    return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
}

function Get-LinkTarget([string]$Path) {
    $t = @((Get-Item -Force $Path).Target)[0]
    if ($t) { return $t.TrimEnd('\') } else { return "" }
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

# --- 2. Native Antigravity Plugin Junction -------------------------------------
New-Item -ItemType Directory -Force -Path $pluginsDir | Out-Null
$needLink = $true

if (Test-Path $tgtPlugin) {
    if (Test-IsLink $tgtPlugin) {
        if ((Get-LinkTarget $tgtPlugin) -ieq $repoDir.TrimEnd('\')) {
            Write-Host "Plugin junction already points to this repo." -ForegroundColor Green
            $needLink = $false
        } else {
            Write-Host "Re-pointing plugin junction (was: $(Get-LinkTarget $tgtPlugin))" -ForegroundColor Yellow
            cmd /c rmdir "$tgtPlugin" | Out-Null
        }
    } else {
        New-Item -ItemType Directory -Force -Path $archive | Out-Null
        $dest = Join-Path $archive "threejs-autopilot-$stamp"
        Move-Item -Force $tgtPlugin $dest
        Write-Host "Archived existing plugin dir -> $dest" -ForegroundColor DarkGray
    }
}

if ($needLink) {
    New-Item -ItemType Junction -Path $tgtPlugin -Target $repoDir | Out-Null
    Write-Host "Linked Antigravity plugin: $tgtPlugin -> $repoDir" -ForegroundColor Green
}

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

<#
.SYNOPSIS
  Installs PowerPack v4.2 for Google Antigravity 2.0 Desktop App on Windows.

.DESCRIPTION
  1. Installs the `powerpack` plugin into `%USERPROFILE%\.gemini\config\plugins\powerpack`.
  2. Resolves absolute `node.exe` and plugin paths inside `hooks.json` and `mcp_config.json`.
  3. Optionally installs sanitized global MCP templates (`chrome-devtools`, read-only `serena`, headless `playwright`)
     and `%USERPROFILE%\.serena\serena_config.yml` (with `.bak` backups of any existing configs).
  4. Optionally applies Windows NTFS Git performance settings (`core.fscache`, `core.preloadindex`,
     `core.fsmonitor`, `feature.manyFiles`, `fetch.parallel=0`, and Win10-safe `core.symlinks=false`).

.EXAMPLE
  .\install.ps1
  .\install.ps1 -InstallGlobalMcp -TuneGit
  .\install.ps1 -DryRun
#>
[CmdletBinding()]
param(
  [switch]$InstallGlobalMcp,
  [switch]$TuneGit,
  [switch]$Force,
  [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$UserHome = $env:USERPROFILE
$UserHomePosix = $UserHome.Replace("\", "/")
$GeminiConfigDir = Join-Path $UserHome ".gemini\config"
$PluginDest = Join-Path $GeminiConfigDir "plugins\powerpack"
$SerenaConfigDir = Join-Path $UserHome ".serena"

function Resolve-NodeExe {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $defaultNode = "C:\Program Files\nodejs\node.exe"
  if (Test-Path $defaultNode) { return $defaultNode }
  throw "node.exe was not found on PATH. Install Node.js 20+ (https://nodejs.org) first."
}

function Resolve-BrowserExe {
  $candidates = @(
    "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
    "C:\Program Files\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  return "C:\Program Files\Google\Chrome\Application\chrome.exe"
}

function Resolve-NpmGlobalRoot {
  try {
    $npmRoot = (npm root -g 2>$null).Trim()
    if ($npmRoot) { return $npmRoot }
  } catch {
    # Fallback below
  }
  return Join-Path $env:APPDATA "npm\node_modules"
}

function Backup-IfExists([string]$Path) {
  if (Test-Path $Path) {
    $bak = "$Path.bak"
    if (-not $DryRun) {
      Copy-Item -Force $Path $bak
    }
    Write-Host "[backup] $Path -> $bak" -ForegroundColor DarkGray
  }
}

function Expand-Template([string]$Text, [hashtable]$Vars) {
  $out = $Text
  foreach ($k in $Vars.Keys) {
    $out = $out.Replace($k, $Vars[$k])
  }
  return $out
}

$NodeExe = Resolve-NodeExe
$BrowserExe = Resolve-BrowserExe
$NpmGlobalRoot = Resolve-NpmGlobalRoot
$TempDir = $env:TEMP

Write-Host ""
Write-Host "=== PowerPack v4.2 Installer ===" -ForegroundColor Cyan
Write-Host "  Node.js : $NodeExe"
Write-Host "  Browser : $BrowserExe"
Write-Host "  Plugin  : $PluginDest"
Write-Host "  DryRun  : $DryRun"
Write-Host ""

# 1. Copy plugin files
if ($DryRun) {
  Write-Host "[dry-run] Would copy plugin/ -> $PluginDest" -ForegroundColor Yellow
} else {
  New-Item -ItemType Directory -Force -Path $PluginDest | Out-Null
  if ((Test-Path (Join-Path $PluginDest "rules\SOUL.md")) -and -not $Force) {
    Backup-IfExists (Join-Path $PluginDest "rules\SOUL.md")
    Write-Host "[note] Existing SOUL.md backed up before update. Use -Force to skip notices." -ForegroundColor Yellow
  }
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "plugin\*") $PluginDest
}

# 2. Pin absolute node.exe in hooks.json and resolve plugin mcp_config.json
$NodeJsonEscaped = $NodeExe.Replace("\", "\\")
$PluginRootPosix = $PluginDest.Replace("\", "/")

$HooksPath = Join-Path $PluginDest "hooks.json"
$PluginMcpPath = Join-Path $PluginDest "mcp_config.json"

if (-not $DryRun) {
  $hooksRaw = Get-Content -Raw -Encoding UTF8 $HooksPath
  $pinnedNodeCmd = '\"' + $NodeJsonEscaped + '\" ./scripts/'
  $hooksPinned = $hooksRaw.Replace("node ./scripts/", $pinnedNodeCmd)
  Set-Content -Path $HooksPath -Value $hooksPinned -Encoding UTF8 -NoNewline

  $pluginMcpRaw = Get-Content -Raw -Encoding UTF8 $PluginMcpPath
  $pluginMcpResolved = Expand-Template $pluginMcpRaw @{
    "{{NODE_EXE}}"    = $NodeJsonEscaped
    "{{PLUGIN_ROOT}}" = $PluginRootPosix
  }
  Set-Content -Path $PluginMcpPath -Value $pluginMcpResolved -Encoding UTF8 -NoNewline

  # Verify generated JSON
  $null = Get-Content -Raw $HooksPath | ConvertFrom-Json
  $null = Get-Content -Raw $PluginMcpPath | ConvertFrom-Json
  Write-Host "[ok] Plugin installed and JSON validated ($PluginDest)" -ForegroundColor Green
}

# 3. Optional Global MCP + Read-Only Serena config (auto-detects installed binaries; preserves existing MCPs)
if ($InstallGlobalMcp) {
  $GlobalMcpDest = Join-Path $GeminiConfigDir "mcp_config.json"
  $SerenaDest = Join-Path $SerenaConfigDir "serena_config.yml"

  $SerenaCmd = Get-Command serena.exe -ErrorAction SilentlyContinue
  $SerenaBin = if ($SerenaCmd) { $SerenaCmd.Source } else { Join-Path $UserHome ".local\bin\serena.exe" }
  $ChromeDevtoolsEntry = Join-Path $NpmGlobalRoot "chrome-devtools-mcp\out\Default\gen\src\bin\chrome-devtools-mcp.js"
  $PlaywrightEntry = Join-Path $NpmGlobalRoot "@playwright\mcp\cli.js"
  $PlaywrightTmp = Join-Path $TempDir "playwright-mcp"

  $hasChromeDevtools = (Test-Path $ChromeDevtoolsEntry) -and (Test-Path $BrowserExe)
  $hasSerena = Test-Path $SerenaBin
  $hasPlaywright = (Test-Path $PlaywrightEntry) -and (Test-Path $BrowserExe)

  $mcpVars = @{
    "{{NODE_EXE}}"              = $NodeJsonEscaped
    "{{CHROME_DEVTOOLS_ENTRY}}" = $ChromeDevtoolsEntry.Replace("\", "\\")
    "{{BROWSER_EXE}}"           = $BrowserExe.Replace("\", "\\")
    "{{SERENA_BIN}}"            = $SerenaBin.Replace("\", "\\")
    "{{PLAYWRIGHT_ENTRY}}"      = $PlaywrightEntry.Replace("\", "\\")
    "{{PLAYWRIGHT_TMP}}"        = $PlaywrightTmp.Replace("\", "\\")
  }
  $serenaVars = @{
    "{{USERPROFILE_POSIX}}" = $UserHomePosix
  }

  $detected = @()
  if ($hasChromeDevtools) { $detected += "chrome-devtools" } else { Write-Host "[skip] chrome-devtools not found -> run: npm install -g chrome-devtools-mcp" -ForegroundColor DarkYellow }
  if ($hasSerena) { $detected += "serena" } else { Write-Host "[skip] serena not found -> run: uv tool install serena-agent" -ForegroundColor DarkYellow }
  if ($hasPlaywright) { $detected += "playwright" } else { Write-Host "[skip] playwright not found -> run: npm install -g @playwright/mcp" -ForegroundColor DarkYellow }

  if ($DryRun) {
    Write-Host "[dry-run] Would merge detected MCPs ($($detected -join ', ')) into $GlobalMcpDest and write $SerenaDest" -ForegroundColor Yellow
  } else {
    New-Item -ItemType Directory -Force -Path $GeminiConfigDir, $SerenaConfigDir | Out-Null
    Backup-IfExists $SerenaDest
    $serenaRaw = Get-Content -Raw -Encoding UTF8 (Join-Path $RepoRoot "templates\serena_config.example.yml")
    Set-Content -Path $SerenaDest -Value (Expand-Template $serenaRaw $serenaVars) -Encoding UTF8 -NoNewline

    if ($detected.Count -gt 0) {
      Backup-IfExists $GlobalMcpDest
      $expandedTpl = Expand-Template (Get-Content -Raw -Encoding UTF8 (Join-Path $RepoRoot "templates\mcp_config.example.json")) $mcpVars
      $env:PP_TPL_JSON = $expandedTpl
      $env:PP_DEST_PATH = $GlobalMcpDest
      $env:PP_ENABLED = ($detected -join ",")
      & $NodeExe -e '
        const fs = require("node:fs");
        const tpl = JSON.parse(process.env.PP_TPL_JSON);
        const dest = process.env.PP_DEST_PATH;
        const enabled = new Set(process.env.PP_ENABLED.split(",").filter(Boolean));
        let cur = { mcpServers: {} };
        if (fs.existsSync(dest)) {
          try { cur = JSON.parse(fs.readFileSync(dest, "utf8").replace(/^\uFEFF/, "")); } catch {}
        }
        if (!cur.mcpServers || typeof cur.mcpServers !== "object") cur.mcpServers = {};
        for (const name of enabled) {
          if (tpl.mcpServers[name]) cur.mcpServers[name] = tpl.mcpServers[name];
        }
        fs.writeFileSync(dest, JSON.stringify(cur, null, 2) + "\n", "utf8");
      '
      Remove-Item Env:PP_TPL_JSON, Env:PP_DEST_PATH, Env:PP_ENABLED -ErrorAction SilentlyContinue
      Write-Host "[ok] Merged detected global MCPs ($($detected -join ', ')) into $GlobalMcpDest" -ForegroundColor Green
    } else {
      Write-Host "[note] No optional global MCP binaries detected; skipped writing $GlobalMcpDest (PowerPack plugin still works out of the box)." -ForegroundColor Yellow
    }
  }
}

# 4. Optional Windows NTFS Git Tuning
if ($TuneGit) {
  $gitSettings = @(
    @("core.fscache", "true"),
    @("core.preloadindex", "true"),
    @("core.fsmonitor", "true"),
    @("feature.manyFiles", "true"),
    @("fetch.parallel", "0"),
    @("core.symlinks", "false")
  )
  foreach ($pair in $gitSettings) {
    if ($DryRun) {
      Write-Host "[dry-run] git config --global $($pair[0]) $($pair[1])" -ForegroundColor Yellow
    } else {
      git config --global $pair[0] $pair[1]
    }
  }
  if (-not $DryRun) {
    Write-Host "[ok] Windows NTFS Git settings applied (core.symlinks=false for Win10 safety)" -ForegroundColor Green
  }
}

Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "  1. Restart Antigravity 2.0 Desktop App (or reload plugins & MCP servers)."
Write-Host "  2. Customize your persona in: $PluginDest\rules\SOUL.md"
Write-Host "  3. Set Permission Preset to 'Turbo' (safety-guard.mjs enforces hard guardrails)."
Write-Host "  4. Optional: set `$env:AGY_OFFLIMITS_PATHS for private folders you want blocked."
Write-Host ""

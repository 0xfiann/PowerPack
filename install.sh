#!/usr/bin/env bash
# PowerPack v4.2 Universal Installer for macOS and Linux (Google Antigravity 2.0 Desktop App)
#
# Usage:
#   ./install.sh
#   ./install.sh --install-global-mcp --tune-git
#   ./install.sh --install-global-mcp --tune-git --dry-run

set -euo pipefail

INSTALL_GLOBAL_MCP=0
TUNE_GIT=0
FORCE=0
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --install-global-mcp) INSTALL_GLOBAL_MCP=1 ;;
    --tune-git)           TUNE_GIT=1 ;;
    --force)              FORCE=1 ;;
    --dry-run)            DRY_RUN=1 ;;
    -h|--help)
      cat <<'EOF'
PowerPack v4.2 Installer (macOS & Linux)

Options:
  --install-global-mcp   Install global MCP templates (chrome-devtools, read-only serena, playwright)
                         and ~/.serena/serena_config.yml (backs up existing configs to *.bak)
  --tune-git             Apply cross-platform Git performance tuning (preloadindex, fsmonitor, manyFiles)
  --force                Skip backup notices for existing SOUL.md
  --dry-run              Preview all actions without modifying any files
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (use --help for usage)" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GEMINI_CONFIG_DIR="$HOME/.gemini/config"
PLUGIN_DEST="$GEMINI_CONFIG_DIR/plugins/powerpack"
SERENA_CONFIG_DIR="$HOME/.serena"

resolve_node() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  echo "Error: node was not found on PATH. Install Node.js 20+ (https://nodejs.org) first." >&2
  exit 1
}

resolve_browser() {
  local candidates=()
  if [[ "$(uname -s)" == "Darwin" ]]; then
    candidates=(
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    )
    for c in "${candidates[@]}"; do
      if [[ -x "$c" ]]; then
        printf '%s' "$c"
        return 0
      fi
    done
    printf '%s' "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  else
    for bin in brave-browser brave google-chrome google-chrome-stable chromium chromium-browser; do
      if command -v "$bin" >/dev/null 2>&1; then
        command -v "$bin"
        return 0
      fi
    done
    printf '%s' "/usr/bin/google-chrome"
  fi
}

resolve_serena() {
  if command -v serena >/dev/null 2>&1; then
    command -v serena
  elif [[ -x "$HOME/.local/bin/serena" ]]; then
    printf '%s' "$HOME/.local/bin/serena"
  else
    printf '%s' "$HOME/.local/bin/serena"
  fi
}

resolve_npm_root() {
  if command -v npm >/dev/null 2>&1; then
    local root
    root="$(npm root -g 2>/dev/null || true)"
    if [[ -n "$root" ]]; then
      printf '%s' "$root"
      return 0
    fi
  fi
  printf '%s' "/usr/local/lib/node_modules"
}

backup_if_exists() {
  local target="$1"
  if [[ -f "$target" ]]; then
    local bak="${target}.bak"
    if [[ "$DRY_RUN" -eq 0 ]]; then
      cp -f "$target" "$bak"
    fi
    echo "[backup] $target -> $bak"
  fi
}

NODE_EXE="$(resolve_node)"
BROWSER_EXE="$(resolve_browser)"
SERENA_BIN="$(resolve_serena)"
NPM_ROOT="$(resolve_npm_root)"
BASE_TMP="${TMPDIR:-/tmp}"
PLAYWRIGHT_TMP="${BASE_TMP%/}/playwright-mcp"

echo ""
echo "=== PowerPack v4.2 Universal Installer ($(uname -s)) ==="
echo "  Node.js : $NODE_EXE"
echo "  Browser : $BROWSER_EXE"
echo "  Serena  : $SERENA_BIN"
echo "  Plugin  : $PLUGIN_DEST"
echo "  DryRun  : $DRY_RUN"
echo ""

# 1. Copy plugin files
if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] Would copy plugin/ -> $PLUGIN_DEST"
else
  mkdir -p "$PLUGIN_DEST"
  if [[ -f "$PLUGIN_DEST/rules/SOUL.md" && "$FORCE" -eq 0 ]]; then
    backup_if_exists "$PLUGIN_DEST/rules/SOUL.md"
    echo "[note] Existing SOUL.md backed up before update. Use --force to skip notices."
  fi
  cp -R "$SCRIPT_DIR/plugin/." "$PLUGIN_DEST/"
fi

# 2. Pin absolute node path in hooks.json and expand plugin mcp_config.json safely via Node
if [[ "$DRY_RUN" -eq 0 ]]; then
  NODE_EXE="$NODE_EXE" PLUGIN_DEST="$PLUGIN_DEST" "$NODE_EXE" -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const nodeExe = process.env.NODE_EXE;
    const pluginDest = process.env.PLUGIN_DEST;

    const hooksPath = path.join(pluginDest, "hooks.json");
    const hooksRaw = fs.readFileSync(hooksPath, "utf8");
    const quotedNode = JSON.stringify(nodeExe).slice(1, -1);
    const hooksUpdated = hooksRaw.replace(/node \.\/scripts\//g, `\\"${quotedNode}\\" ./scripts/`);
    JSON.parse(hooksUpdated);
    fs.writeFileSync(hooksPath, hooksUpdated, "utf8");

    const mcpPath = path.join(pluginDest, "mcp_config.json");
    const mcpRaw = fs.readFileSync(mcpPath, "utf8")
      .replace(/\{\{NODE_EXE\}\}/g, quotedNode)
      .replace(/\{\{PLUGIN_ROOT\}\}/g, JSON.stringify(pluginDest).slice(1, -1));
    JSON.parse(mcpRaw);
    fs.writeFileSync(mcpPath, mcpRaw, "utf8");
  '
  echo "[ok] Plugin installed and JSON validated ($PLUGIN_DEST)"
fi

# 3. Optional Global MCP + Read-Only Serena config (auto-detects installed binaries; preserves existing MCPs)
if [[ "$INSTALL_GLOBAL_MCP" -eq 1 ]]; then
  GLOBAL_MCP_DEST="$GEMINI_CONFIG_DIR/mcp_config.json"
  SERENA_DEST="$SERENA_CONFIG_DIR/serena_config.yml"
  CHROME_DEVTOOLS_ENTRY="$NPM_ROOT/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js"
  PLAYWRIGHT_ENTRY="$NPM_ROOT/@playwright/mcp/cli.js"

  DETECTED=()
  if [[ -f "$CHROME_DEVTOOLS_ENTRY" && -x "$BROWSER_EXE" ]]; then
    DETECTED+=("chrome-devtools")
  else
    echo "[skip] chrome-devtools not found -> run: npm install -g chrome-devtools-mcp"
  fi
  if [[ -x "$SERENA_BIN" ]]; then
    DETECTED+=("serena")
  else
    echo "[skip] serena not found -> run: uv tool install serena-agent"
  fi
  if [[ -f "$PLAYWRIGHT_ENTRY" && -x "$BROWSER_EXE" ]]; then
    DETECTED+=("playwright")
  else
    echo "[skip] playwright not found -> run: npm install -g @playwright/mcp"
  fi

  DETECTED_CSV="$(IFS=,; echo "${DETECTED[*]-}")"

  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] Would merge detected MCPs (${DETECTED_CSV:-none}) into $GLOBAL_MCP_DEST and write $SERENA_DEST"
  else
    mkdir -p "$GEMINI_CONFIG_DIR" "$SERENA_CONFIG_DIR"
    backup_if_exists "$SERENA_DEST"

    NODE_EXE="$NODE_EXE" \
    CHROME_DEVTOOLS_ENTRY="$CHROME_DEVTOOLS_ENTRY" \
    BROWSER_EXE="$BROWSER_EXE" \
    SERENA_BIN="$SERENA_BIN" \
    PLAYWRIGHT_ENTRY="$PLAYWRIGHT_ENTRY" \
    PLAYWRIGHT_TMP="$PLAYWRIGHT_TMP" \
    SCRIPT_DIR="$SCRIPT_DIR" \
    GLOBAL_MCP_DEST="$GLOBAL_MCP_DEST" \
    SERENA_DEST="$SERENA_DEST" \
    DETECTED_CSV="$DETECTED_CSV" \
    "$NODE_EXE" -e '
      const fs = require("node:fs");
      const path = require("node:path");
      const esc = (s) => JSON.stringify(String(s)).slice(1, -1);

      const serenaTpl = fs.readFileSync(path.join(process.env.SCRIPT_DIR, "templates/serena_config.example.yml"), "utf8");
      fs.writeFileSync(process.env.SERENA_DEST, serenaTpl.replace(/\{\{USERPROFILE_POSIX\}\}/g, process.env.HOME), "utf8");

      const enabled = new Set((process.env.DETECTED_CSV || "").split(",").filter(Boolean));
      if (enabled.size === 0) process.exit(0);

      const dest = process.env.GLOBAL_MCP_DEST;
      if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + ".bak");

      const mcpTpl = fs.readFileSync(path.join(process.env.SCRIPT_DIR, "templates/mcp_config.example.json"), "utf8");
      const expanded = JSON.parse(
        mcpTpl
          .replace(/\{\{NODE_EXE\}\}/g, esc(process.env.NODE_EXE))
          .replace(/\{\{CHROME_DEVTOOLS_ENTRY\}\}/g, esc(process.env.CHROME_DEVTOOLS_ENTRY))
          .replace(/\{\{BROWSER_EXE\}\}/g, esc(process.env.BROWSER_EXE))
          .replace(/\{\{SERENA_BIN\}\}/g, esc(process.env.SERENA_BIN))
          .replace(/\{\{PLAYWRIGHT_ENTRY\}\}/g, esc(process.env.PLAYWRIGHT_ENTRY))
          .replace(/\{\{PLAYWRIGHT_TMP\}\}/g, esc(process.env.PLAYWRIGHT_TMP))
      );

      let cur = { mcpServers: {} };
      if (fs.existsSync(dest)) {
        try { cur = JSON.parse(fs.readFileSync(dest, "utf8").replace(/^\uFEFF/, "")); } catch {}
      }
      if (!cur.mcpServers || typeof cur.mcpServers !== "object") cur.mcpServers = {};
      for (const name of enabled) {
        if (expanded.mcpServers[name]) cur.mcpServers[name] = expanded.mcpServers[name];
      }
      fs.writeFileSync(dest, JSON.stringify(cur, null, 2) + "\n", "utf8");
    '
    if [[ -n "$DETECTED_CSV" ]]; then
      echo "[ok] Merged detected global MCPs ($DETECTED_CSV) into $GLOBAL_MCP_DEST & wrote $SERENA_DEST"
    else
      echo "[note] No optional global MCP binaries detected; skipped modifying $GLOBAL_MCP_DEST (PowerPack plugin still works out of the box)."
    fi
  fi
fi

# 4. Optional Cross-Platform Git Tuning (POSIX-safe: preserves native symlinks)
if [[ "$TUNE_GIT" -eq 1 ]]; then
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] git config --global core.preloadindex true"
    echo "[dry-run] git config --global core.fsmonitor true"
    echo "[dry-run] git config --global feature.manyFiles true"
    echo "[dry-run] git config --global fetch.parallel 0"
  else
    git config --global core.preloadindex true
    git config --global core.fsmonitor true
    git config --global feature.manyFiles true
    git config --global fetch.parallel 0
    echo "[ok] Cross-platform Git performance settings applied"
  fi
fi

echo ""
echo "Next steps:"
echo "  1. Restart Antigravity 2.0 Desktop App (or reload plugins & MCP servers)."
echo "  2. Customize your persona in: $PLUGIN_DEST/rules/SOUL.md"
echo "  3. Set Permission Preset to 'Turbo' (safety-guard.mjs enforces hard guardrails)."
echo "  4. Optional: export AGY_OFFLIMITS_PATHS=\"PrivateVault,SecretsBackup\" in your shell profile."
echo ""

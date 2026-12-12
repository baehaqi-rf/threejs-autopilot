#!/usr/bin/env bash
# ==============================================================================
# Three.js Autopilot v3.0 - Installer (Linux / macOS / Cloud Shell)
# ==============================================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGINS_DIR="$HOME/.gemini/config/plugins"
TGT_PLUGIN="$PLUGINS_DIR/threejs-autopilot"
ARCHIVE="$HOME/.gemini/archived_plugins"
STAMP="$(date +%Y%m%d-%H%M%S)"

[ -f "$REPO_DIR/plugin.json" ] || { echo "plugin.json not found under $REPO_DIR" >&2; exit 1; }

echo "Installing Three.js Autopilot v3.0 from $REPO_DIR"

(cd "$REPO_DIR" && npm install --no-audit --no-fund && npm run build)

mkdir -p "$PLUGINS_DIR"
if [ -L "$TGT_PLUGIN" ]; then
  rm "$TGT_PLUGIN"
elif [ -d "$TGT_PLUGIN" ]; then
  mkdir -p "$ARCHIVE"
  mv "$TGT_PLUGIN" "$ARCHIVE/threejs-autopilot-$STAMP"
  echo "Archived previous plugin directory."
fi

ln -s "$REPO_DIR" "$TGT_PLUGIN"
echo "Linked Antigravity plugin: $TGT_PLUGIN -> $REPO_DIR"

[ -f "$TGT_PLUGIN/dist/index.js" ] || { echo "Self-check failed: dist/index.js missing" >&2; exit 1; }

node "$REPO_DIR/bin/cli.mjs" doctor
echo ""
echo "Done! Three.js Autopilot v3.0 is now active in Google Antigravity."

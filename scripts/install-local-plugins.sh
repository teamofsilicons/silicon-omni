#!/usr/bin/env bash
set -euo pipefail

# Build the workspace and install all first-party out-of-process plugins into OMNI_HOME.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OMNI_HOME="${OMNI_HOME:-$HOME/.omni}"

echo "Building omni and first-party plugins..."
cargo build --workspace --manifest-path "$ROOT/Cargo.toml"

BIN_DIR="$ROOT/target/debug"
mkdir -p "$OMNI_HOME/plugins"

for plugin in claude-code codex antigravity opencode pi mock; do
  SRC_DIR="$ROOT/plugins/$plugin"
  DEST_DIR="$OMNI_HOME/plugins/$plugin"
  rm -rf "$DEST_DIR"
  mkdir -p "$DEST_DIR"
  cp "$SRC_DIR/plugin.toml" "$DEST_DIR/plugin.toml"
  cp "$BIN_DIR/omni-plugin-$plugin" "$DEST_DIR/omni-plugin-$plugin"
  chmod +x "$DEST_DIR/omni-plugin-$plugin"
  if [ "$plugin" = codex ]; then
    "$DEST_DIR/omni-plugin-codex" --bundle-codex "$DEST_DIR" ||
      echo "Codex download failed. Using codex from PATH for this development install." >&2
  fi
  echo "Installed plugin: $plugin -> $DEST_DIR"
done

echo ""
echo "Done! Try:"
echo "  $BIN_DIR/omni plugin list"
echo "  $BIN_DIR/omni daemon --port 4242"

#!/usr/bin/env bash
set -euo pipefail

# Development builds only. Never replace an existing plugin in the user's home.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export OMNI_HOME="${OMNI_HOME:-$HOME/.omni}"
cd "$ROOT"
for plugin in "$@"; do
  case "$plugin" in
    claude-code|codex|antigravity|opencode|pi) ;;
    *) echo "Unknown plugin. Choose claude-code, codex, antigravity, opencode or pi." >&2; exit 1 ;;
  esac
done
cargo build --locked -p silicon-omni-cli
BIN_DIR="${CARGO_TARGET_DIR:-$ROOT/target}/debug"
if [ "$#" -eq 0 ]; then
  echo "Built Omni without plugins. Browse with $BIN_DIR/omni search"
  echo "For a local plugin build, specify an id, e.g. ./scripts/install-local-plugins.sh pi"
  exit 0
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
for plugin in "$@"; do
  destination="$OMNI_HOME/plugins/$plugin"
  if [[ -e "$destination" || -L "$destination" ]]; then
    echo "Keeping existing plugin $plugin in $destination"
    continue
  fi
  cargo build --locked -p "omni-plugin-$plugin"
  dir="$STAGE/$plugin"
  mkdir "$dir"
  cp "plugins/$plugin/plugin.toml" "$BIN_DIR/omni-plugin-$plugin" "$dir/"
  if [ "$plugin" = codex ]; then
    "$dir/omni-plugin-codex" --bundle-codex "$dir"
  fi
  "$BIN_DIR/omni" plugin install "$dir"
done

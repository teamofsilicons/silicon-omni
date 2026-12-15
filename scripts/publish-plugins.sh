#!/usr/bin/env bash
# Run this only from a release folder prepared by verify-release.py --stage.
# Every archive goes through the marketplace's normal permission checks.
set -euo pipefail
cd "$(dirname "$0")"
if [[ $# -ne 1 || ! "$1" =~ ^[a-z0-9_-]{3,30}$ ]]; then
  echo "Usage: ./publish-plugins.sh <organization-id> | --check" >&2
  exit 1
fi
[[ -f SHA256SUMS ]] || { echo "Run the copy inside the verified staging directory." >&2; exit 1; }
if command -v sha256sum >/dev/null; then
  sha256sum -c SHA256SUMS >/dev/null
else
  shasum -a 256 -c SHA256SUMS >/dev/null
fi
plugins=(claude-code codex antigravity opencode pi)
targets=(linux-x86_64 linux-aarch64 macos-x86_64 macos-aarch64)
for plugin in "${plugins[@]}"; do
  for target in "${targets[@]}"; do
    folder="./$plugin/$target"
    if [[ ! -f "$folder/plugin.toml" || ! -x "$folder/omni-plugin-$plugin" ]]; then
      echo "Missing manifest or executable for $plugin on $target" >&2
      exit 1
    fi
  done
done
if [[ "$1" == --check ]]; then
  echo "Verified 20 staged builds. No uploads attempted."
  exit 0
fi
for plugin in "${plugins[@]}"; do
  for target in "${targets[@]}"; do
    if ! out="$(omni publish "./$plugin/$target" --target "$target" --org "$1" 2>&1)"; then
      case "$out" in
        *"already published"*) echo "Already published $plugin for $target"; continue ;;
        *) echo "$out" >&2; exit 1 ;;
      esac
    fi
    echo "Published $plugin for $target"
  done
done

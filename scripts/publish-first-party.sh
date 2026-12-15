#!/usr/bin/env bash
set -euo pipefail

# Publishes the first-party plugins of a GitHub release to the Omni plugin store.
# Sign in first, as an owner or admin of the first-party organization (sessions last 30 minutes):
#   silicon-accounts login --app omni -q | omni login --slt-stdin
#   scripts/publish-first-party.sh v2.2.0 <organization-id>
# Safe to run again: builds that are already published are skipped.

USAGE="usage: publish-first-party.sh <release-tag> <organization-id>"
TAG="${1:?$USAGE}"
ORG="${2:?$USAGE}"
REPO="${OMNI_REPO:-teamofsilicons/silicon-omni}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

gh release download "$TAG" --repo "$REPO" --dir "$WORK" --pattern 'omni-plugin-*.tar.gz' --pattern SHA256SUMS
(cd "$WORK" && grep ' omni-plugin-' SHA256SUMS | shasum -a 256 -c - >/dev/null)

for plugin in claude-code codex antigravity opencode pi; do
  for target in linux-x86_64 linux-aarch64 macos-x86_64 macos-aarch64; do
    dir="$WORK/$plugin-$target"
    mkdir -p "$dir"
    tar -xzf "$WORK/omni-plugin-$plugin-$TAG-$target.tar.gz" -C "$dir"
    if ! out="$(omni publish "$dir" --target "$target" --org "$ORG" 2>&1)"; then
      case "$out" in
        *"already published"*) echo "skip   $plugin $target (already published)"; continue ;;
        *) echo "$out" >&2; exit 1 ;;
      esac
    fi
    echo "done   $plugin $target"
  done
done

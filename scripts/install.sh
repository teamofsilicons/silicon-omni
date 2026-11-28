#!/usr/bin/env bash
set -euo pipefail

# Silicon Omni v2 installer (macOS & Linux).
# Downloads the matching GitHub Release archive with `omni` + all bundled first-party plugins.

REPO="${OMNI_REPO:-teamofsilicons/silicon-omni}"
VERSION="${OMNI_VERSION:-latest}"
INSTALL_DIR="${OMNI_INSTALL_DIR:-$HOME/.local/bin}"
PLUGINS_DIR="${OMNI_HOME:-$HOME/.omni}/plugins"

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Darwin)
    case "$ARCH" in
      arm64|aarch64) TARGET="aarch64-apple-darwin" ;;
      x86_64)        TARGET="x86_64-apple-darwin" ;;
      *) echo "Unsupported macOS architecture: $ARCH" >&2; exit 1 ;;
    esac
    ;;
  Linux)
    case "$ARCH" in
      x86_64|amd64)  TARGET="x86_64-unknown-linux-gnu" ;;
      aarch64|arm64) TARGET="aarch64-unknown-linux-gnu" ;;
      *) echo "Unsupported Linux architecture: $ARCH" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "Unsupported operating system: $OS" >&2
    exit 1
    ;;
esac

if [ "$VERSION" = "latest" ]; then
  TAG="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
  if [ -z "$TAG" ]; then
    echo "Could not resolve latest release tag from GitHub." >&2
    exit 1
  fi
else
  TAG="$VERSION"
  case "$TAG" in
    v*) ;;
    *) TAG="v$TAG" ;;
  esac
fi

ARCHIVE="omni-${TAG}-${TARGET}.tar.gz"
BASE_URL="https://github.com/$REPO/releases/download/$TAG"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading Silicon Omni $TAG ($TARGET)..."
curl -fsSL "$BASE_URL/$ARCHIVE" -o "$TMP_DIR/$ARCHIVE"
curl -fsSL "$BASE_URL/SHA256SUMS" -o "$TMP_DIR/SHA256SUMS"

EXPECTED="$(grep "  $ARCHIVE\$" "$TMP_DIR/SHA256SUMS" | awk '{print $1}')"
if [ -n "$EXPECTED" ]; then
  if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL="$(sha256sum "$TMP_DIR/$ARCHIVE" | awk '{print $1}')"
  else
    ACTUAL="$(shasum -a 256 "$TMP_DIR/$ARCHIVE" | awk '{print $1}')"
  fi
  if [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "Checksum verification failed for $ARCHIVE" >&2
    exit 1
  fi
fi

mkdir -p "$TMP_DIR/extract" "$INSTALL_DIR" "$PLUGINS_DIR"
tar -xzf "$TMP_DIR/$ARCHIVE" -C "$TMP_DIR/extract"

install -m 0755 "$TMP_DIR/extract/omni" "$INSTALL_DIR/omni"
ln -sf "$INSTALL_DIR/omni" "$INSTALL_DIR/silicon-omni"

for plugin_dir in "$TMP_DIR/extract/plugins/"*; do
  [ -d "$plugin_dir" ] || continue
  plugin_name="$(basename "$plugin_dir")"
  rm -rf "$PLUGINS_DIR/$plugin_name"
  cp -R "$plugin_dir" "$PLUGINS_DIR/$plugin_name"
  chmod +x "$PLUGINS_DIR/$plugin_name/omni-plugin-$plugin_name" 2>/dev/null || true
done

echo ""
echo "Installed Silicon Omni $TAG:"
echo "  Binary:  $INSTALL_DIR/omni"
echo "  Plugins: $PLUGINS_DIR"
echo ""
echo "Make sure $INSTALL_DIR is on your PATH, then run:"
echo "  omni daemon"
echo "  omni plugin list"

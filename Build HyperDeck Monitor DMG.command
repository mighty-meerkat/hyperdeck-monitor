#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "HyperDeck Monitor macOS DMG builder"
echo "=================================="
echo

if ! command -v node >/dev/null 2>&1; then
  osascript -e 'display alert "Node.js is required to build the DMG" message "Install Node.js, then run this builder again. The final HyperDeck Monitor.app itself will be self-contained and will not need Node.js." as critical'
  exit 1
fi

echo "Installing packaging tools..."
npm install

echo
echo "Preparing macOS app icon..."
if ! command -v iconutil >/dev/null 2>&1; then
  osascript -e 'display alert "iconutil is unavailable" message "This Mac does not have the standard macOS iconutil utility required to build the app icon." as critical'
  exit 1
fi

rm -f "$SCRIPT_DIR/build/icon.icns"
iconutil -c icns "$SCRIPT_DIR/build/icon.iconset" -o "$SCRIPT_DIR/build/icon.icns"

if [ ! -f "$SCRIPT_DIR/build/icon.icns" ]; then
  osascript -e 'display alert "Icon build failed" message "HyperDeck Monitor could not create build/icon.icns." as critical'
  exit 1
fi

echo
ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  echo "Building Apple Silicon DMG..."
  npm run dist:mac:arm64
else
  echo "Building Intel DMG..."
  npm run dist:mac:x64
fi

echo
echo "Finished."
echo "Your DMG files are in:"
echo "$SCRIPT_DIR/dist"
echo

open "$SCRIPT_DIR/dist"
read -n 1 -s -r -p "Press any key to close..."

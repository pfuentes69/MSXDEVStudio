#!/bin/sh
# Builds the MSXtk helpers MSXgl needs on macOS from the MSXgl checkout's own
# sources, into an extension-owned folder (the MSXgl checkout is not modified).
#
#   scripts/build-native-tools.sh <msxgl-root> [out-dir]
#
# MSXhex is required by every ROM build (MSXgl's Hex2Bin step). MSXimg needs
# FreeImage and is only used by `imgRules`; it is built only when FreeImage is
# installed (brew install freeimage) and otherwise reported as unavailable.
set -eu
MSXGL="${1:?usage: build-native-tools.sh <msxgl-root> [out-dir]}"
OUT="${2:-$(cd "$(dirname "$0")/.." && pwd)/.native/bin}"
SRC="$MSXGL/tools/MSXtk/src"
mkdir -p "$OUT"

echo "MSXgl: $MSXGL ($(git -C "$MSXGL" rev-parse --short HEAD 2>/dev/null || echo 'not a git checkout'))"
echo "Compiler: $(c++ --version | head -1)"

c++ -std=c++17 -O2 -Wall -I"$SRC" -o "$OUT/MSXhex" "$SRC/MSXhex.cpp"
echo "Built $OUT/MSXhex ($(file -b "$OUT/MSXhex" | cut -d, -f1))"

FREEIMAGE_PREFIX="$(brew --prefix freeimage 2>/dev/null || true)"
if [ -n "$FREEIMAGE_PREFIX" ] && [ -f "$FREEIMAGE_PREFIX/include/FreeImage.h" ]; then
  echo "FreeImage found; MSXimg build is not attempted by this prototype (see M1-EVIDENCE.md)."
else
  echo "MSXimg: not built (FreeImage not installed) — imgRules are unavailable on this Mac."
fi

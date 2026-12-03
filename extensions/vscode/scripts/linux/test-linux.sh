#!/bin/sh
# Runs the extension's tests on Linux x86-64 in Docker, from macOS or Linux:
#
#   sh scripts/linux/test-linux.sh <msxgl-checkout> [results-dir]
#
# The repository and the MSXgl checkout are mounted read-only and copied into
# the container, so neither is modified. Results (logs, integration evidence)
# land in results-dir, by default .work/linux-results. On Apple Silicon the
# x86-64 container runs under Docker Desktop's emulation; that is what MSXgl's
# bundled Linux tools need.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../../.." && pwd)"
MSXGL="$(cd "${1:?usage: test-linux.sh <msxgl-checkout> [results-dir]}" && pwd)"
RESULTS="${2:-$HERE/../../.work/linux-results}"
mkdir -p "$RESULTS"
RESULTS="$(cd "$RESULTS" && pwd)"

docker build --platform linux/amd64 -t msxdevstudio-vscode-linux "$HERE"
# Electron wants more shared memory than Docker's 64 MB default.
docker run --rm --platform linux/amd64 --shm-size=2g \
  -v "$REPO:/src:ro" -v "$MSXGL:/msxgl:ro" -v "$RESULTS:/results" \
  msxdevstudio-vscode-linux

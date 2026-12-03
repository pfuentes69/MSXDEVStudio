#!/bin/bash
# Runs inside the container (see test-linux.sh): copies the repository (/src,
# its working tree as git sees it, uncommitted changes included) and the MSXgl
# checkout (/msxgl) into the container, installs Linux node_modules, and runs
# the extension's type check, unit tests and integration suite. Logs and the
# integration evidence go to /results.
set -uo pipefail
RESULTS=/results
WORK=/home/node/work
mkdir -p "$RESULTS" "$WORK"
exec > >(tee "$RESULTS/run.log") 2>&1

step() { echo; echo "=== $* ($(date -u +%H:%M:%S))"; }
status=0

step "Copying the repository and MSXgl"
git config --global --add safe.directory /src
# Tracked and untracked-but-not-ignored files: the working tree, without node_modules or build output.
(cd /src && git ls-files -co --exclude-standard -z) | rsync -a --from0 --files-from=- /src/ "$WORK/repo/"
rsync -a --exclude .git /msxgl/ "$WORK/MSXgl/"
echo "repo: $(cd /src && git rev-parse --short HEAD) + working tree; MSXgl: $(git -C /msxgl rev-parse --short HEAD 2>/dev/null || echo '?')"
uname -a; node --version; openmsx -v | head -1

step "npm ci (repository root, without Electron's binary)"
cd "$WORK/repo" && ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --no-audit --no-fund --loglevel=error || exit 1
step "npm ci (extension)"
cd "$WORK/repo/extensions/vscode" && npm ci --no-audit --no-fund --loglevel=error || exit 1

# MSXgl's bundled Linux tools: no native MSXhex, no Homebrew SDCC.
export MSXGL_PATH="$WORK/MSXgl" MSXDEVSTUDIO_HEX2BIN=""

step "Type check"
npm run typecheck || status=1
step "Unit tests"
npx vitest run --reporter=verbose 2>&1 | tee "$RESULTS/unit.log" | grep -E "✓|×|↓|Test Files|Tests " ; [ "${PIPESTATUS[0]}" = 0 ] || status=1
step "Integration tests (xvfb)"
xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:integration 2>&1 | tee "$RESULTS/integration.log" | grep -E "✔|[0-9]+\) |passing|failing|pending" ; [ "${PIPESTATUS[0]}" = 0 ] || status=1
rm -rf "$RESULTS/evidence" && cp -r evidence/raw/integration "$RESULTS/evidence" 2>/dev/null
cp .work/integration/extension.log "$RESULTS/extension.log" 2>/dev/null

step "Done: status $status"
exit $status

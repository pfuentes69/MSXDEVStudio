# MSXDEVStudio for VS Code — progress tracker

Tracks the M1 feasibility prototype (proposal sections 11 and 15). Plan and
design decisions: [PLAN.md](PLAN.md). Update this file at the end of every
session.

## Current status

**Milestone M1: not complete.** Most of the evidence is in, but three items
are still open: the real AI-agent run, the README and evidence report, and
a final full check.

| Field | Value |
| --- | --- |
| Last session | 1 December 2026 (session 1) |
| Branch | `vscode-feasibility` (local only, nothing committed or pushed) |
| Upstream baseline | `ba08e8298a9531845ad7f4c5a28cbce96cb2b863` (the reviewed commit) |
| Working tree | Uncommitted: `extensions/` (new), `src/main/services/mcp.ts` and `mcp.test.ts` (modified), proposal (untracked) |
| Processes left running | None (the agent CLI, test VS Code instances and openMSX were stopped) |

## M1 acceptance checklist

| # | Item | Status | Evidence or blocker |
| --- | --- | --- | --- |
| 1 | Extension launches in an Extension Development Host; local VSIX installs in a clean profile | **Passed** (repackage pending) | The integration suite runs in an EDH (`npm run test:integration`). The VSIX was installed with `code --install-extension` into `.work/vsix-profile`; the extension activated and auto-started MCP (`.work/agent-demo/extension.log`). Repackage once README.md exists. |
| 2 | Tileset and map share live data; edit, undo/redo, save/reload, text and external changes, split views | **Passed, with 2 manual checks open** | 13 EDH tests in `evidence/raw/integration/integration-run.log` and `integration-evidence.json`. Still open: (a) undoing a *fork* through VS Code's "Undo in 2 files" dialog (a modal dialog cannot be clicked in an automated test); (b) a visual look at the canvases (this terminal has no screen-recording permission). |
| 3 | Native Apple Silicon export and compile of a real ROM, which boots in openMSX | **Passed** | `test/unit/build-real.test.ts` (32 KB `demo.rom`, native tools named in the log); EDH build test; openMSX boot screenshots `evidence/raw/integration/emu-*.png` |
| 4 | Invalid asset/export and compiler error give accurate failures; diagnostics navigate | **Passed** | FR-08 stale-header case: MSXgl `ok`, overall result `failed`, diagnostic on `res/tiles.tiles.json`. Compiler error: diagnostic at the right `player.c` line, and opening it lands on that line (EDH tests). |
| 5 | Human commands and MCP share services; a conflicting agent write is rejected | **Passed** | EDH MCP tests: dirty-document refusal, stale-revision refusal, write through the open document, `build` increments the same controller's build id |
| 6 | Agent/tool loop: input plus screenshot or memory evidence of a known change | **Passed with a protocol client; AI agent Not run** | The MCP SDK client over HTTP pressed SPACE and RIGHT; sprite X went from 16 to 72 in VRAM 0x1B00, and the screenshots show the move. The Claude Code CLI run stalled before its first tool call (see blocker B1). |
| 7 | Build, type check and focused tests pass; pre-existing failures listed separately | **Partly** | Extension: `tsc` clean, 28/28 unit, 24/24 EDH. Desktop MCP suites: 35/35. Not yet run: `npm run check` (lint) at the root and on the extension, and the full root suite after the `mcp.ts` change. |
| 8 | Setup, versions, limitations and evidence reproducible by another developer | **Not done** | README.md and M1-EVIDENCE.md are not written yet. The versions are below. |

## Open items, in order

1. **Rerun the AI-agent demonstration** (blocker B1). Start the clean-profile
   VS Code on `.work/agent-demo/demo_msx1`, then run the command in
   "Restart" below with `< /dev/null`. Keep the stream-json transcript in
   `evidence/agent/`. The prompt is in `evidence/agent/agent-prompt.txt`. The
   compiler error planted in `player.c` (line 23) is still there.
   Independent check of the agent's sky edit: tile 0 (`T_SKY`) has colour
   byte 0x54 (ink 5 = light blue), so dark red should show as ink 6 at VRAM
   0x2000..0x2007.
2. **Manual checks for item 2:** in the VSIX profile, fork-paint a map cell,
   press Cmd+Z in the map editor and choose "Undo in 2 files" (both files
   restore) and, separately, "Undo this file" (the map view should show the
   red/black dangling-cell warning). Look over both canvases once.
3. **Keep the docs required by CLAUDE.md in step with the `mcp.ts` change**
   (optional `revision` on `write_file`/`write_resource`, `revision` returned
   by `read_file`/`read_resource`): `docs/claude.md`,
   `specs/17-mcp-server.md`, and the agent guide's MCP paragraph
   (`src/main/services/agent-guide.ts`) if it describes these tools.
4. Run `npm run check` and the full `npm test` at the root, plus `npm run
   typecheck`/`npm test` in `extensions/vscode`. Compare the root result with
   the baseline (60 failures, all `spawn ENOEXEC`).
5. Write `extensions/vscode/README.md` (setup, commands, MCP client config,
   limitations) and `docs/M1-EVIDENCE.md` (Passed/Failed/Not run per item,
   with the findings below). Repackage the VSIX and reinstall it in a clean
   profile.
6. Decide whether to commit the branch locally (not done yet — ask the owner).

## Blockers

| ID | Blocker | Next action |
| --- | --- | --- |
| B1 | `claude -p` (Claude Code 2.1.76), started in the background, produced no output for 10 minutes and the MCP server saw no request. Most likely it was waiting on an inherited stdin that never closed. | Rerun with `< /dev/null` and a time limit. If it still stalls, try `--output-format json` in the foreground and record the client's behaviour. |
| B2 | `screencapture` fails here ("could not create image from display"): no screen-recording permission | Manual visual check by the owner, or grant the permission and capture. |

## What exists

| Area | Location |
| --- | --- |
| Extension entry, commands, tasks, status bar | `src/extension.ts` |
| VS Code-free core (documents, operations, protocol and validation, toolchain and overlay, FR-08 outcome) | `src/core/` |
| Coordinator (D1, D2, D4), custom editors, project, toolchain, build controller (D5), emulator, MCP host (D6) | `src/host/` |
| Webview (tileset and map views) | `src/webview/main.ts` |
| Unit tests (28) / EDH integration tests (24) | `test/unit/`, `test/integration/` |
| Native MSXhex build script | `scripts/build-native-tools.sh` → `.native/bin/MSXhex` |
| Bundling, VSIX packaging, third-party notices | `esbuild.mjs`, `npm run package`, `THIRD-PARTY-NOTICES.md` (generated) |
| Evidence | `evidence/raw/integration/`, `evidence/agent/` |
| Shared change (desktop and extension) | `src/main/services/mcp.ts`: `contentRevision`, optional `revision` on writes, plus 3 tests in `mcp.test.ts` |

## Findings so far (for M1-EVIDENCE.md)

1. **MSXgl's bundled toolchain cannot run on macOS.** In the MSXgl checkout,
   Node, SDCC, MSXtk and msxtar are Linux x86-64 or Windows binaries. The
   desktop app's existence-only validation passes and the build then fails
   with ENOEXEC; the 60 baseline failures in the root suite are this. The
   extension's fix is decision D3: a `node` wrapper with a preload that pins
   MSXgl's tool globals to Homebrew SDCC and a native MSXhex built from
   MSXgl's own source. The MSXgl checkout is never modified.
2. **`BuildFinished.ok` ignores failed exports.** `core/outcome.ts` fails such
   builds (FR-08). An unreadable resource also drops its generated module, so
   the link fails too; a *refused but parseable* resource is the true
   stale-header case.
3. **Demo files are not in canonical form.** Normalization adds keys that
   default (`cell`, `transparent`, `metas`, `placements`), as a desktop save
   does. Nothing is lost (tested), but the first edit's diff spans the file.
4. **Settings scope.** `machine`-scoped settings are ignored in workspace
   settings; tool paths use `machine-overridable`.
5. **Undo.** `undo` acts on the *active* editor. A custom editor's undo
   (priority 105) outranks the webview's (100), and single-file undo of an
   extension `WorkspaceEdit` needs no confirmation. Multi-file elements (a
   fork) always prompt "Undo in N files / Undo this file". Splitting can leave
   a map cell pointing at a missing tile; the map view flags it (tested).
6. **Proxy delay in the extension host.** A `fetch` made *inside* the
   extension host (the test client) was delayed about 30 s by VS Code's proxy
   resolution. The test profile sets `http.proxySupport: off`. External agents
   are unaffected.
7. **Deviation from the desktop app.** Run builds and then starts the shared
   controllable openMSX session, instead of MSXgl's blocking `run` step. The
   human Run command and the agent's `emulator_*` tools share that one
   session.
8. **Vue component reuse is deferred.** The desktop editors depend on Pinia
   stores and `window.api`. The webviews are small canvas views over the
   shared logic (`tilePixels`, `paintGrid`, `applyRoleStroke`, `paintValue`).
9. **Optional helpers unavailable on this Mac:** MSXimg (imgRules), msxtar
   (DSK targets), MSXbin, MSXzip, and MSXgl's bundled Node (which the
   generated `build.sh` launchers use). None is needed for ROM workflows.

## Tool versions (recorded 1 December 2026)

macOS 26.7.3 (25G342) arm64 · Node 26.12.0 and npm 11.20.0 (Homebrew) ·
SDCC 4.6.0 #16555 (Homebrew, arm64) · openMSX 22.0 (Homebrew) · VS Code
1.148.0 (`661626d0`) · MSXgl `9f727493` at `~/Development/MSX/MSXgl` · MSXhex
1.0.0 built from it with Apple clang 21.0.0 · Claude Code 2.1.76 ·
extension engine `^1.146.0`, @types/vscode 1.146.0, esbuild 0.28.2,
@vscode/vsce 4.1.1, @vscode/test-electron 3.1.0, mocha 12.0.3 · repository
vitest 4.1.11, TypeScript 5.9.3, MCP SDK 1.32.2.

## Restart

```sh
cd extensions/vscode
npm install                                   # if node_modules is missing
sh scripts/build-native-tools.sh ~/Development/MSX/MSXgl   # if .native/bin/MSXhex is missing
npm run typecheck && npm test                 # unit tests, including real native builds
node esbuild.mjs --tests && node dist-test/run-integration.js   # 24 EDH tests (opens a VS Code window)
npm run package                               # VSIX

# Clean-profile instance for the agent demo (MCP on 127.0.0.1:47813):
D=$PWD/.work/vsix-profile; W=$PWD/.work/agent-demo
code --user-data-dir $D/user-data --extensions-dir $D/extensions --install-extension msxdevstudio-vscode-0.0.1.vsix
MSXDEVSTUDIO_LOG=$W/extension.log "/Applications/Visual Studio Code.app/Contents/MacOS/Code" \
  --user-data-dir $D/user-data --extensions-dir $D/extensions --new-window $W/demo_msx1 &
# The agent (from $W/demo_msx1), with stdin closed:
claude -p "$(cat evidence/agent/agent-prompt.txt)" --tools "" --strict-mcp-config \
  --mcp-config '{"mcpServers":{"msxdevstudio-vscode":{"type":"http","url":"http://127.0.0.1:47813/mcp"}}}' \
  --allowedTools "mcp__msxdevstudio-vscode" --permission-mode dontAsk \
  --output-format stream-json --verbose < /dev/null > evidence/agent/agent-transcript.jsonl
```

`.work/` (scratch copies, test profiles) and `.native/` are git-ignored and can
be recreated. `MSXDEVSTUDIO_GREP="M1-D"` runs one integration group.

## Session log

- **2026-12-01 (session 1):** Phase 0 inventory and baseline (root
  typecheck passes; 60 root test failures, all ENOEXEC). Native toolchain
  proved and booted. Slices A–D built. 28 unit and 24 EDH tests pass. VSIX
  installed in a clean profile. Protocol-client emulator loop verified. The
  AI-agent run stalled (B1). Stopped safely with nothing running and nothing
  committed.

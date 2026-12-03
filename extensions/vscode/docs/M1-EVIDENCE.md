# M1 feasibility evidence: MSXDEVStudio for VS Code

> Historical record of milestone M1. The canvas tileset and map editors it
> describes were replaced by the desktop app's own editors and retired in R2
> step 5 ([R2-CROSS-FILE-DESIGN.md](R2-CROSS-FILE-DESIGN.md)); the M1-B tests
> it cites were ported to groups "R2 step 2" and "R2 step 3".

This report covers milestone M1 of `MSXDEVStudio-VSCode-Project-Proposal.md`
(section 11.2, acceptance checklist in section 15). Each item is marked
Passed, Failed or Not run, with its evidence. Paths are relative to
`extensions/vscode/` unless they start at the repository root.

## Verdict

**All eight acceptance items pass.** The native Apple Silicon build and boot work. A real AI agent
(Claude Code) completed an edit, build, run and inspect loop in the running
extension, with its claims backed by VRAM reads and screenshots.

The owner did the two hands-on checks under item 2 on 2 December. They also
corrected one claim from session 1: VS Code shows no "Undo in 2 files" dialog
for an extension's edit (finding 5).

**Recommendation: proceed to the MVP** (the owner approved M1 on 2 December), with the risks below planned in. The
main one is reusing the desktop app's Vue editors. The architecture worked
without changes: the text document as the only authority, a coordinator, the
shared build service, and the shared MCP server.

## 1. Baseline and environment

| | |
| --- | --- |
| Upstream revision | `ba08e8298a9531845ad7f4c5a28cbce96cb2b863` (reviewed baseline); work on branch `vscode-feasibility` |
| Machine | macOS 26.7.3 (25G342), Apple Silicon (arm64) |
| Node / npm | 26.12.0 / 11.20.0 (Homebrew) |
| SDCC | 4.6.0 #16555 (Homebrew, arm64) |
| openMSX | 22.0 (Homebrew), machine C-BIOS_MSX1_EU |
| VS Code | 1.148.0 (`661626d0`) |
| MSXgl | `9f727493`, at `~/Development/MSX/MSXgl`, not modified |
| MSXhex | 1.0.0, built from that MSXgl checkout with Apple clang 21.0.0 (`scripts/build-native-tools.sh`) |
| AI agent | Claude Code 2.1.76, model `claude-opus-4-6` |
| Extension build | engine `^1.146.0`, @types/vscode 1.146.0, esbuild 0.28.2, @vscode/vsce 4.1.1, @vscode/test-electron 3.1.0, mocha 12.0.3 |
| Repository | vitest 4.1.11, TypeScript 5.9.3, MCP SDK 1.32.2 |

Not tested on Windows or Linux. Nothing here claims they work.

## 2. Acceptance items

| # | Item | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Launches in an Extension Development Host; local VSIX installs in a clean profile | **Passed** | The 24 integration tests run in an Extension Development Host. On 2 December the VSIX was rebuilt (with the README) and installed into a new, empty profile (`.work/vsix-clean`). It activated, found the project and started MCP, which listed 25 tools: `evidence/raw/vsix/clean-profile-extension.log` |
| 2 | Tileset and dependent map share live data; edit, undo/redo, save/reload, text and external changes, split views | **Passed** | 13 integration tests (`B.*` in `evidence/raw/integration/integration-evidence.json`): one gesture is one edit and reaches the map, undo/redo, stale and malformed operations refused, a fork changes both files in one edit, split views converge, broken JSON is refused, save matches disk, external change to a clean and to a dirty document, close and reopen. **Manual, by the owner, 2 December** (clean profile, installed VSIX, fresh `demo_msx1` copy under git): (a) a fork, then Cmd+Z in the map, undid both files at once with no dialog: the new tile was gone and neither tab was unsaved. (b) A fork, then a stamp elsewhere in the map, then Cmd+Z in the tileset undid only the tileset half. The map showed "1 cell(s) name a tile the tileset does not have (shown red/black)…", and two Cmd+Z in the map cleared it. (c) Both canvases looked right. Nothing was saved and `git diff` of the copy was empty afterwards. |
| 3 | Native Apple Silicon export and compile of a real ROM, which boots in openMSX | **Passed** | `test/unit/build-real.test.ts` builds a 32 KB `demo.rom` with native SDCC and MSXhex. The agent run built and booted one too: `evidence/agent/agent-shot-1.png` (title), `-2` (game) |
| 4 | Invalid asset/export and compiler error give accurate failures; diagnostics navigate | **Passed** | `C.exportFailure`: MSXgl succeeds, the overall result is failed, and the diagnostic is on `res/tiles.tiles.json`. `C.compilerError`: diagnostic at the right `player.c` line, and opening it lands there. The agent run hit the planted compiler error and was told `player.c:23: error 20: Undefined identifier 'playerSpeedBoost'` |
| 5 | Human commands and MCP use the same services; a conflicting agent write is rejected without losing unsaved work | **Passed** | `D.dirtyRefused` (the unsaved edit survives), `D.staleRefused`, `D.writeThroughDocument` (views update, nothing left unsaved), `D.build` (same build controller, build id increments), `C.agentBlocked`. The agent's own writes carried the `revision` it had read |
| 6 | Agent/tool loop: input sent, screenshot or memory evidence of a known change; client limits recorded | **Passed** | Real AI agent, 2 December: see section 3 |
| 7 | Build, type check and focused tests pass; pre-existing failures listed separately | **Passed** | Extension: `tsc` clean, 28/28 unit, 24/24 integration (`evidence/raw/integration/integration-run-2026-12-02.log`). Root `npm run check` (lint and both type checks) passes: 0 errors, 2 warnings that were there before (`ImportImageDialog.vue`). Root `vitest run`: 1982 passed, 4 skipped, **60 failed, all pre-existing**: each is `spawn ENOEXEC` from MSXgl's Linux binaries on macOS (finding 1). It is the same 60 as at the baseline, so the `mcp.ts` change caused none. |
| 8 | Setup, commands, versions, limitations and evidence reproducible by another developer | **Passed** | [README.md](../README.md) (setup, settings, commands, MCP client config, limitations), this report, [PROGRESS.md](PROGRESS.md) (restart commands) |

## 3. The AI-agent demonstration (item 6)

**Setup.** A clean-profile VS Code with the installed VSIX was opened on a
copy of `demo_msx1` (`.work/agent-demo/demo_msx1`), with MCP on
`127.0.0.1:47813`. A compiler error had been planted at `player.c:23`.
Claude Code ran headless with only this server's tools: no shell and no
file tools (`--tools "" --strict-mcp-config`). The prompt is
`evidence/agent/agent-prompt.txt`. It asks the agent to make the sky dark
red through the tileset resource, build and fix whatever fails, run the
game, press SPACE and then RIGHT, and prove both changes from the emulator.

**Run.** 21 turns, 153 s, USD 0.83, exit 0. Full transcript:
`evidence/agent/agent-transcript.jsonl`. Extension log:
`evidence/agent/extension.log`.

| Step | Tool call → result |
| --- | --- |
| Read | `read_resource res/tiles.tiles.json` → tile 0 colour `84` (0x54), `revision 425c1ec9…` |
| Edit | `write_resource` with that revision → `revision 34a42eb1…`, no problems |
| Build 1 | `build` → **failed**: `player.c:23: error 20: Undefined identifier 'playerSpeedBoost'`. The resources exported first (`3 converted, 0 failed`) |
| Fix | `read_file player.c` → `revision 98c2f223…`; `write_file` with it, deleting the planted line |
| Build 2 | `build` → **succeeded**: `emul/rom/demo.rom (32768 bytes)`, 0 problems |
| Run | `emulator_start` (C-BIOS_MSX1_EU) → screenshot (title) → `emulator_keys SPACE` → screenshot (game) |
| Before | `emulator_peek vram 0x1B00` → `8f 10 00 01 8f 10 04 07 8f 10 08 0f d0`: X = 0x10 (16) for all three sprite planes |
| Sky | `emulator_peek vram 0x2000` → `61 61 61 61 61 61 61 61`: ink 6 (dark red) on 1 (black), previously 0x54 |
| Input | `emulator_keys RIGHT 1500 ms` → screenshot |
| After | `emulator_peek vram 0x1B00` → `8f 48 00 01 8f 48 04 07 8f 48 08 0f d0`: X = 0x48 (72) |
| Stop | `emulator_stop` |

**Checked independently.** The VRAM values above are the raw tool results
from the transcript, not the agent's summary. The three screenshots,
extracted from the transcript as `evidence/agent/agent-shot-{1,2,3}.png`,
show the title screen, then the game with a dark red sky and 8 coins, then
the player further right with 7 coins (it walked over one). The ROM matches
the protocol-client run from 1 December: X moves from 16 to 72 for the same
input.

**Limits of the client, recorded.**

- *Headless `claude -p` needs stdin closed.* On 1 December, started in the
  background with stdin inherited, it waited 10 minutes and made no request
  (blocker B1). With `< /dev/null` it ran at once. The README says so.
- *The agent's waits did not wait.* It called `emulator_tcl "after 12000 {
  return ready }"`, which in Tcl schedules a callback and returns at once
  (`after#9`). The run still worked only because model latency between calls
  was longer than C-BIOS's boot. See risk R3.
- *Sound cannot be inspected.* The agent said so itself: the tools expose no
  PSG or audio output. (PSG registers could be read with `emulator_tcl`, but
  no tool or guide says how.)

## 4. Architectural decisions

Detailed in [PLAN.md](PLAN.md).

- **D1** The VS Code `TextDocument` is the only copy of each resource. Custom
  text editors for `*.tiles.json` and `*.map.json` render snapshots and send
  operations; they hold no document of their own.
- **D2** One coordinator, keyed by URI, parses with the shared normalizers,
  tracks a revision, knows which map uses which tileset, and pushes snapshots
  to every view affected.
- **D3** Native toolchain on macOS. A `node` wrapper preloads a module that
  points MSXgl's tool settings at Homebrew SDCC and a native MSXhex before
  MSXgl's config chain runs. Every tool is validated by running it. MSXgl is
  not modified.
- **D4** One `WorkspaceEdit` per gesture, across both files for a fork, so
  VS Code records one undo step.
- **D5** Unsaved project files are saved before a build. If any stay unsaved
  the build is blocked. The build reads only the disk.
- **D6** The desktop app's `createMcpServer` is reused with an extension
  implementation of `McpDeps`. Writes go through the coordinator. A content
  revision, added to `src/main/services/mcp.ts` and therefore to the desktop
  app as well, refuses stale writes. It is documented in `docs/claude.md`,
  `specs/17-mcp-server.md` and the agent guide.

## 5. Findings

1. **MSXgl's bundled tools do not run on macOS.** Node, SDCC, MSXtk and
   msxtar in the MSXgl checkout are Linux x86-64 or Windows binaries. The
   desktop app only checks that they exist, so its validation passes and the
   build then fails with ENOEXEC. The 60 failures in the root test suite are
   this. The extension solves it with D3. The desktop app has the same
   problem.
2. **The desktop's `BuildFinished.ok` ignores failed exports.** It reflects
   MSXgl's exit code only. That is deliberate upstream: the failed export is
   an error in the Problems panel, which the desktop opens, and `ok` itself
   is never displayed. (This finding first said the UI could report success
   over an outdated header; checked against upstream on 2 December, that
   overstated it — see [UPSTREAM-ISSUES.md](UPSTREAM-ISSUES.md).) The
   extension makes the overall result a failure (`src/core/outcome.ts`),
   because VS Code's task and status results need one answer.
3. **The demo files are not in the form a save writes.** A save adds the
   default keys (`cell`, `transparent`, `metas`, `placements`), as a desktop
   save does. Nothing is lost (tested), but the first diff covers the whole
   file.
4. **Settings scope.** VS Code ignores `machine`-scoped settings in workspace
   settings, so the tool paths use `machine-overridable`.
5. **Undo.** `undo` acts on the active editor. Session 1 expected VS Code's
   "Undo in N files / Undo this file" dialog for a fork. VS Code 1.148 never
   shows it for an extension's edit: `BulkEditService.apply` files every
   `WorkspaceEdit` in its own undo group, and `_confirmAndExecuteWorkspaceUndo`
   asks only for an edit outside a group. One Cmd+Z undoes a fork in both
   files (checked by hand). When one of the files has changed on its own since
   the fork, VS Code splits it instead (`_tryToSplitAndUndo`): it warns and
   undoes only the active file. Undone from the tileset, that leaves a map
   cell pointing at a missing tile, which the map view marks (tested, and
   checked by hand).
6. **Proxy delay inside the extension host.** A `fetch` made from inside the
   extension host (the test client) waited about 30 s on VS Code's proxy
   lookup. The test profile sets `http.proxySupport: off`. External agents are
   not affected.
7. **Run differs from the desktop app.** Run builds and then starts the
   shared openMSX session, instead of MSXgl's blocking `run` step, so the
   person and the agent use one emulator.
8. **The Vue editors are not reused yet.** They depend on Pinia stores and
   `window.api`. The prototype's webviews are small canvas views over the
   shared logic.
9. **Optional helpers are missing on macOS:** MSXimg (`imgRules`), msxtar
   (DSK targets), MSXbin, MSXzip, and MSXgl's bundled Node, which the
   generated `build.sh` launchers use. ROM projects need none of them.
10. **Root lint now covered the extension's scratch output.** `eslint .`
    picked up the git-ignored `.work/` and `dist-test/` (346 of 348 errors).
    They are now in `eslint.config.mjs`'s ignores. The two real errors in
    `src/` are fixed.

## 6. Risks for the MVP

| ID | Risk | Mitigation |
| --- | --- | --- |
| R1 | **Vue editor reuse.** The desktop editors depend on Pinia and `window.api`. Rewriting each one as a webview duplicates the largest part of the app. | **Spiked 2 December:** the desktop sprite editor runs unchanged in a webview behind a `window.api` bridge, with the TextDocument as the authority. Reuse is recommended. See [R1-VUE-SPIKE.md](R1-VUE-SPIKE.md) for the findings and the work the MVP needs. |
| R2 | **Native toolchain on macOS** relies on Homebrew SDCC versions that MSXgl does not pin. | Record the tested SDCC version, check it in Check Toolchain, and propose upstream that MSXgl ship macOS binaries. |
| R3 | **No way for an agent to wait for emulated time.** `after N` returns at once, so an agent's waits are accidental. | **Done 2 December** (after M1 was approved): `emulator_wait { ms }` in the shared MCP server waits in emulated time (`machine_info time`) and fails rather than hangs on a paused emulator. Documented in `docs/claude.md`, spec 17 and the agent guide. The integration test now waits with it against real openMSX: clock 0.020 s → 12.042 s for the boot wait (`evidence/raw/integration/integration-run-2026-12-02-emulator-wait.log`). |
| R4 | **Multi-file undo** follows VS Code's undo-group rules, which the extension does not control and which differ from what session 1 assumed (finding 5). A split undo can leave dangling cells. | Keep marking dangling cells. Look at making forks reversible from the map alone. Keep a manual check of undo across files on each VS Code update. |
| R5 | **Only tested on macOS.** | Run the integration suite on Windows and Linux before claiming them. |

## 7. Reproducing

Setup and commands: [README.md](../README.md). Restart steps, including the
agent run: [PROGRESS.md](PROGRESS.md). The planted compiler error is gone
from `.work/agent-demo/demo_msx1/player.c` (the agent fixed it). To rerun
the agent demo, copy `demo_msx1` again and plant the line at the top of
`MoveX`.

| Evidence | Location |
| --- | --- |
| Integration runs (1 and 2 December) | `evidence/raw/integration/integration-run.log`, `integration-run-2026-12-02.log`, `integration-evidence.json` |
| Protocol-client emulator screenshots | `evidence/raw/integration/emu-{1-title,2-game,3-moved-right}.png` |
| Clean-profile VSIX activation | `evidence/raw/vsix/clean-profile-extension.log` |
| AI-agent run | `evidence/agent/` (prompt, transcript, screenshots, extension log) |

## 8. Next step

Review this report at the M1 decision point (proposal section 11.2). If the decision is
to proceed, start the MVP with the R1 spike (one Vue editor in a webview)
and the R3 tool, before adding more editors.

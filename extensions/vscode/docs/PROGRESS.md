# MSXDEVStudio for VS Code — progress tracker

Tracks the M1 feasibility prototype (proposal sections 11 and 15). Plan and
design decisions: [PLAN.md](PLAN.md). Update this file at the end of every
session.

## Current status

**M1 approved (2 December). R2 complete (every desktop editor runs in VS
Code), checked by the owner by eye. The MVP items R2 left are done (D12,
minimal edits, the MSX Resources view), and so are the panels it still
lacked (thumbnails, Import image/sheet, the MSX Build view), all checked by
the owner by eye (3 December). MVP polish done (3 December): version 0.1.0,
release notes, the README as a user guide, icons and an MSX Activity Bar
container, the repository URL, a Linux test run (all green), and rough edges
1 and 2 fixed.** Reports:
[M1-EVIDENCE.md](M1-EVIDENCE.md), [R1-VUE-SPIKE.md](R1-VUE-SPIKE.md),
[R2-CROSS-FILE-DESIGN.md](R2-CROSS-FILE-DESIGN.md),
[UPSTREAM-ISSUES.md](UPSTREAM-ISSUES.md).

| Field | Value |
| --- | --- |
| Last session | 4 December 2026 (session 5): fork issue #2 — the MSX1 template for `12`/`122P` (upstream [PR #6](https://github.com/GaragusoPD/MSXDEVStudio/pull/6), cherry-picked here), the machine picker's template label, the guide's MCP paragraph for VS Code, and C/C++ IntelliSense settings. Before it, session 4 (3 December): a blocked build offers Build MSXhex itself, found by the owner's VSIX install in an everyday profile. Before it, session 3: the Resources view check (four fixes), the missing panels, the MVP polish, New MSX Project, two cancel fixes (upstream PRs #3, #4) and upstream issue #5 |
| Branch | `main` (the fork's). `vscode-feasibility` was merged into it on 3 December ([PR #1](https://github.com/pfuentes69/MSXDEVStudio/pull/1), merge `0d9efff`) and then deleted. Upstream fix branches `fix/build-stamp-after-cancel` (PR #3) and `fix/cancel-during-export` (PR #4) are on the fork too, and `fix/msx1-template-for-dual-machines` (PR #6), whose commit is also on `main` (`34b57e9`) |
| Upstream | `GaragusoPD/MSXDEVStudio` (fork parent), added locally as remote `upstream` (read-only); its `main` = our baseline `ba08e82` |
| Working tree | Clean |
| Processes left running | None |
| Tests at stop | macOS (4 December, session 5): extension unit 42/42, integration 78/78 in a full run; the committed `evidence/raw/integration/` is from that run. Desktop on Linux (Docker) for PR #6: `npm run check` 0 errors, full suite 2042 passed, 5 skipped, 2 failed (the two git tests: the harness copies MSXgl without `.git`). Earlier: Desktop on Linux (Docker): `npm run check` clean, the full suite 2064 passed, 5 skipped (two git tests need MSXgl's `.git`; the harness copies MSXgl without it, so set it aside or include it). Linux x86-64 (Docker, Debian 13): type check, unit 22/22 (8 macOS-only skipped), integration 75/75. Desktop: `build-service.test.ts` has the 8 macOS ENOEXEC failures of the baseline and the new test passes; root `npm run check` clean (0 errors, 2 old warnings) |

## Resume here (next session)

Present these options to the owner and let them choose:

1. **See what upstream said** about PRs #3, #4 and #6 and issue #5:
   `gh pr list -R GaragusoPD/MSXDEVStudio --state all` and
   `gh issue view 5 -R GaragusoPD/MSXDEVStudio --comments`. Answer review
   comments; nothing is posted without the owner's OK.
2. **The extension upstream:** wait for Pablo's answer to
   [issue #5](https://github.com/GaragusoPD/MSXDEVStudio/issues/5) (where, and
   one PR or split), then send a clean branch made from upstream `main`: the
   extension and the desktop changes, the design docs (PLAN, R1, R2), no
   session logs, evidence or proposal, and upstream's repository URL.
3. **A Windows test run.** Not possible on this Mac. The toolchain resolver
   and its unit tests cover the Windows layout (`.exe`, MSXgl's bundled
   tools); nothing has run there.
4. **A full integration run**, to refresh the committed evidence
   (`caffeinate -d -i npm run test:integration`, about 3 minutes; the screen
   is taken over, and the tests reclaim focus if it is not).
5. **Remaining rough edges** (decisions, not bugs):
   - Not in VS Code by choice: WebMSX (openMSX only), per-kind file icons in
     the Explorer (they would cost JSON features or the user's icon theme),
     and an `imgRules` editor (MSXimg does not run on macOS).
   - The desktop's per-tab undo became per-document undo (accepted in R2).
   - Once (3 December, Linux, desktop `build-service.test.ts`) "terminates
     the build process tree" failed in under 300 ms in a full run, and not in
     six runs after. Probably two test files compiling in the one MSXgl
     checkout at once; not investigated further.
   - Once (3 December) the test VS Code did not quit after all tests passed,
     and the runner waited on it until it was killed. Not seen again.

## M1 acceptance checklist

| # | Item | Status | Evidence or blocker |
| --- | --- | --- | --- |
| 1 | Extension launches in an Extension Development Host; local VSIX installs in a clean profile | **Passed** | Rebuilt VSIX (with README) installed into a new profile `.work/vsix-clean`; activated, MCP listed 25 tools (`evidence/raw/vsix/`) |
| 2 | Tileset and map share live data; edit, undo/redo, save/reload, text and external changes, split views | **Passed** | 13 integration tests, plus the owner's manual checks: one Cmd+Z undoes a fork in both files (no dialog: VS Code groups extension edits); a split undo leaves a flagged dangling cell; canvases look right |
| 3 | Native Apple Silicon export and compile of a real ROM, which boots in openMSX | **Passed** | `build-real.test.ts`; the agent's build booted (`evidence/agent/agent-shot-*.png`) |
| 4 | Invalid asset/export and compiler error give accurate failures; diagnostics navigate | **Passed** | Integration tests; the agent got the planted error with file and line |
| 5 | Human commands and MCP share services; a conflicting agent write is rejected | **Passed** | Integration tests; the agent's writes carried revisions |
| 6 | Agent/tool loop: input plus screenshot or memory evidence of a known change | **Passed** | Claude Code 2.1.76 run, 21 turns: sky colour 0x54 → 0x61 at VRAM 0x2000, sprite X 16 → 72 at 0x1B00, screenshots (`evidence/agent/`) |
| 7 | Build, type check and focused tests pass; pre-existing failures listed separately | **Passed** | Extension: tsc, 28/28 unit, 24/24 integration. Root: `npm run check` passes; vitest 1982 passed, 60 failed (all pre-existing ENOEXEC, same as baseline) |
| 8 | Setup, versions, limitations and evidence reproducible by another developer | **Passed** | `README.md`, `docs/M1-EVIDENCE.md` |

## Open items, in order

1. ~~Owner: manual checks for item 2~~ Done 2 December. Both passed; the
   expected dialog does not exist (finding 5 corrected).
2. ~~Commit session 2's changes~~ Done, on `vscode-feasibility`.
3. ~~R3 `emulator_wait`~~ Done 2 December: tool in `src/main/services/mcp.ts`
   (4 unit tests), docs updated, integration test uses it against real
   openMSX.
4. ~~M1 review~~ Approved by the owner on 2 December.
5. ~~The R1 spike~~ Done 2 December: the desktop sprite editor runs
   unchanged in a webview ([R1-VUE-SPIKE.md](R1-VUE-SPIKE.md)). 5 integration
   tests (group R1) plus the owner's visual check.
6. ~~Undo/redo hook~~ Done 2 December: `editors/undo-route.ts`, adopted by
   the sprite session; the VS Code glue routes the buttons to VS Code's
   undo/redo and ignores the editor's own Ctrl+Z (VS Code's keybinding does
   it). 2 more R1 tests (31/31 overall).
7. ~~Theme stylesheet~~ Done 2 December: `src/webview-vue/vscode-theme.css`;
   the editor follows the user's VS Code theme exactly (test `R1.theme`,
   dark → light). 32/32 integration.
8. ~~Why the editor opened as text~~ Explained 2 December (R1-VUE-SPIKE.md
   finding 8): first launch after an install, VS Code's cached
   contributions; documented, no workaround.
9. ~~Image import in the webview~~ Done 2 December: the quantize worker
   was refused cross-origin (SecurityError, reproduced by a test); the page
   now prefetches it and starts it from a blob. Test `R1.imageImport`.
10. ~~Sheet-import dialog~~ Done 2 December, locked to the open file (owner's
    choice): a `locked` property on the desktop dialog, rendered by the
    webview, `resources:list` from the host. Tests `R1.sheetDialog`,
    `R1.sheetImport`. Integration 35/35. The dialog and the desktop terminal
    now load on demand (main bundle 178 KB).
11. **Design approved 2 December:**
    [R2-CROSS-FILE-DESIGN.md](R2-CROSS-FILE-DESIGN.md) (D7–D11). The owner
    accepted undo per document, live propagation and explicit transactions.
12. ~~R2 step 1~~ Done 2 December: the generalized document bridge
    (`src/webview-vue/documents.ts`), multi-file batches with per-file
    staleness on the host, desktop `markClean`/`watchedResourcesAt`/
    `transaction`. Tests `R2.read`, `R2.twoFiles`, `R2.stale`; 38/38.
13. ~~R2 step 2~~ Done 2 December: the desktop tileset editor is the
    default for `*.tiles.json` (the M1 canvas one stays as an option); 10
    M1-B tests ported; broken JSON now refused and shown. 48/48.
14. ~~R2 step 3~~ Done 2 December: the desktop map editor is the default
    for `*.map.json`; fork, edit in place, split undo, and D9 (a reorder
    renumbers every open map in the same undo step) all proven; `fs:write`
    now means write-and-save; the map saves its tileset. 57 passing.
15. ~~Desktop dialogs in a webview~~ Done 2 December (owner's choice: an
    async `ask()` seam, `editors/dialogs.ts`): the editors' 22 questions are
    VS Code modal dialogs; a closed map asks, then replays. 59/59.
16. ~~R2 step 4~~ Done 2 December: pose editor (`.anim-tiles.json`,
    `.meta-tiles.json`); meta removal across tabs as one undo step; live
    meta → tileset refresh; unlocked sheet import with new files opening in
    VS Code. 63/63 (twice). Bitmap meta editor moved to step 6.
17. ~~R2 step 5~~ Done 2 December: the M1 canvas editors are retired
    (webview, provider, operation protocol, coordinator); MCP writes through
    a small `DocumentService`; the desktop editors' messages are validated
    (zod), which caught a dropped-message bug at once. 50/50 twice.
18. ~~R2 step 6~~ Done 2 December: every desktop resource editor runs in
    VS Code (sfx, music, screen, world, software sprites, bitmap tiles and
    meta-tiles added); `fs:readBinary` answered, as an ArrayBuffer (a Buffer
    arrived as JSON and the screen's PNG did not decode). 57/57 twice.
    **R2 is complete.**
19. ~~Visual check of the editors~~ Done 2 December: all twelve editors and
    the theme switch checked by the owner in a fresh profile — all OK.
20. ~~MVP items~~ Done 2 December (R2-CROSS-FILE-DESIGN.md section 9):
    derived refreshes in the host (D12); whole-document edits measured
    (≈155 ms per stroke on a 1.75 MB map) and made minimal for undo; the MSX
    Resources view and New Resource / New Tiled Screen on the desktop's
    shared defaults. 63/63 twice.
21. **Next (owner to choose):** an upstream PR of the shared-code
    improvements (UPSTREAM-ISSUES.md), or the panels still missing
    (thumbnails, image import, emulator).

## Blockers

| ID | Blocker | Next action |
| --- | --- | --- |
| B1 | ~~`claude -p` stalled with no output~~ **Resolved 2 December:** it waits on inherited stdin; with `< /dev/null` it ran at once. | None |
| B2 | `screencapture` fails here ("could not create image from display"): no screen-recording permission | Worked around: the owner checked the canvases by hand on 2 December |

## What exists

| Area | Location |
| --- | --- |
| Extension entry, commands, tasks, status bar | `src/extension.ts` |
| VS Code-free core (text helpers, Vue protocol and its validation, toolchain and overlay, FR-08 outcome) | `src/core/` |
| Desktop editors' host (D7–D11), document service for MCP, project, toolchain, build controller (D5), emulator, MCP host (D6) | `src/host/` |
| Desktop editors in webviews (document bridge, shared mount, one entry per editor, Vite build) | `src/webview-vue/`, `src/host/vue-editors.ts`, `src/core/vue-protocol.ts`, `vite.webview.config.mts` |
| *Retired in R2 step 5:* the M1 canvas editors (`src/webview/main.ts`, `src/host/editors.ts`, `src/host/coordinator.ts`, `src/core/operations.ts`, `src/core/protocol.ts`) | git history (`bd890c5`) |
| Unit tests (28) / EDH integration tests (24) | `test/unit/`, `test/integration/` |
| Native MSXhex build script | `scripts/build-native-tools.sh` → `.native/bin/MSXhex` |
| Bundling, VSIX packaging, third-party notices | `esbuild.mjs`, `npm run package`, `THIRD-PARTY-NOTICES.md` (generated) |
| Evidence | `evidence/raw/integration/`, `evidence/raw/vsix/`, `evidence/agent/` |
| README and M1 report | `README.md`, `docs/M1-EVIDENCE.md` |
| Shared change (desktop and extension) | `src/main/services/mcp.ts`: `contentRevision`, optional `revision` on writes, plus 3 tests in `mcp.test.ts` |

## Findings

Now in M1-EVIDENCE.md section 5 (with finding 10, root lint, and risk R3,
agent waits). Kept here for history:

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
   extension `WorkspaceEdit` needs no confirmation. *(Corrected 2 December: VS Code
   shows no dialog for an extension's multi-file edit; see M1-EVIDENCE.md
   finding 5.)* Splitting can leave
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
caffeinate -d -i npm run test:integration    # EDH tests (opens a VS Code window; keep the display awake)
sh scripts/linux/test-linux.sh ~/Development/MSX/MSXgl    # the same on Linux x86-64 in Docker (results in .work/linux-results)
npm run package                               # VSIX

# Clean-profile instance for the agent demo (MCP on 127.0.0.1:47813):
D=$PWD/.work/vsix-profile; W=$PWD/.work/agent-demo
code --user-data-dir $D/user-data --extensions-dir $D/extensions --install-extension msxdevstudio-vscode-0.1.2.vsix
MSXDEVSTUDIO_LOG=$W/extension.log "/Applications/Visual Studio Code.app/Contents/MacOS/Code" \
  --user-data-dir $D/user-data --extensions-dir $D/extensions --new-window $W/demo_msx1 &
# Re-plant the compiler error first (the agent fixed it): add
#   playerSpeedBoost = 2;
# as the first line of MoveX in $W/demo_msx1/player.c.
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
- **2026-12-02 (session 2):** The AI-agent run passed (B1 was stdin): 21
  turns, edit, failed build, fix, build, run, VRAM and screenshot evidence.
  Root `npm run check` fixed (scratch folders ignored, 2 lint errors);
  root suite unchanged at 60 ENOEXEC failures. Documented the MCP `revision`
  in `docs/claude.md`, spec 17 and the agent guide. Wrote README and
  M1-EVIDENCE.md; repackaged the VSIX and installed it in a new clean profile.
  Unit 28/28, integration 24/24. Stopped safely; nothing left running.
  The owner approved R3 (`emulator_wait` before the MVP) and the commit.
- **2026-12-02 (session 2, later):** Committed as `6a7250f`. The owner ran
  the item 2 manual checks in `.work/manual-check` (fresh copy under git):
  both passed. Session 1's "Undo in 2 files" dialog does not exist for
  extension edits (VS Code puts each one in an undo group); README, report,
  webview note and finding 5 corrected; VSIX repackaged.
- **2026-12-02 (session 2, end):** The owner approved M1. Added
  `emulator_wait` (R3) to the shared MCP server, with tests and docs; the
  integration test waits with it on real openMSX (24/24). Fixed
  `test:integration`, which had not been rebuilding `dist-test/`.
- **2026-12-02 (session 2, R1 spike):** The desktop `SpriteEditorTab.vue` runs
  unchanged in a VS Code webview (Vite bundle, `window.api` bridge, Pinia
  `$onAction` commit hook); only desktop change: `isTypingTarget` moved to
  `renderer/src/keyboard.ts`. Integration 29/29, unit 28/28, renderer 401/401,
  root check clean. The owner checked it by hand: works; toolbar Undo keeps
  its own history; theme close but not identical. Report: R1-VUE-SPIKE.md.
  Notices now cover the Vue bundle; VSIX 917 KB without source maps.
- **2026-12-02 (session 2, undo route):** `src/renderer/src/editors/undo-route.ts`
  lets a host own an editor's Undo/Redo; the sprite session uses it (desktop
  unchanged: no route installed). The VS Code glue sends the buttons to VS
  Code's undo/redo, with a keystroke guard so Ctrl+Z is not undone twice
  (test checked by disabling the guard). Integration 31/31, renderer
  402/402, root check clean.
- **2026-12-02 (session 2, theme):** `vscode-theme.css` maps the desktop's
  colour variables to VS Code's; the webview reports resolved colours and a
  test switches the theme and checks they follow. Integration 32/32.
- **2026-12-02 (session 2, dialogs):** Image import fixed (the quantize
  worker was refused cross-origin; now prefetched and started from a blob).
  Sheet import hosted in the webview, locked to the open file. Desktop
  changes: `SheetImportDialog` `locked` prop, `projectStore` loads the
  terminal on demand. Integration 35/35, renderer 402/402, root check clean.
- **2026-12-02 (session 2, R2 step 1):** Design approved. Generalized
  bridge and host batch edit; sprite editor moved onto it with no change to
  its tests. Integration 38/38, renderer 406/406, root check clean.
- **2026-12-02 (session 2, R2 step 2):** Desktop tileset editor in VS Code.
  Tileset store registered for the bridge; tile session on the undo route;
  glue split into `common.ts` + one entry per editor. Integration 48/48,
  renderer 409/409, root check clean.
- **2026-12-02 (session 2, R2 step 3):** Desktop map editor in VS Code with
  its tileset in another tab. Fork and edit-in-place one undo step; D9
  renumbers open maps in the same edit. Found: write-means-save, pair save
  via the host, "open" = shown in a tab, and `window.confirm` returning false
  in webviews (decision needed). Integration 57 passing + 1 pending (twice),
  renderer 410/410, root check clean.
- **2026-12-02 (session 2, dialogs):** `ask()` seam for the editors'
  questions; 22 `window.confirm` calls converted, six functions made async.
  VS Code shows them as modal dialogs. Integration 59/59, renderer 412/412.
- **2026-12-02 (session 2, R2 step 4):** Pose editor; meta removal one undo
  step across tabs (D9 now also adjusts maps in the batch); write-means-save
  no longer saves a file with unsaved edits; new files created with
  contents; live meta refresh. Integration 63/63 twice, renderer 413/413.
- **2026-12-02 (session 2, R2 step 5):** M1 canvas editors retired; M1-B
  tests dropped (ported in R2 steps 2–3), M1-C/D tests now drive the Vue
  tileset editor; message validation added and immediately caught invokes
  without a payload being dropped. Integration 50/50 twice, renderer
  413/413. Upstream check (owner's instruction): no reportable upstream bug
  yet — see UPSTREAM-ISSUES.md.
- **2026-12-02 (session 2, R2 step 6):** The last seven editors: one generic
  entry plus a ten-line entry each; sessions on markClean and the undo route.
  Found: `fs:readBinary` unanswered, then a Node Buffer arriving as JSON (the
  screen's PNG did not decode) — returned as an ArrayBuffer, with a test that
  decodes it. Integration 57/57 twice, renderer 413/413. R2 complete.
- **2026-12-02 (session 2, visual check):** The owner checked all twelve
  desktop editors in VS Code (fresh profile, installed VSIX) and the theme
  switch: all OK. Nothing left running.
- **2026-12-02 (session 2, MVP items):** D12 (pose → tileset/map refresh in
  the host, one edit); minimal replacements for every edit (undo 44 → 6 ms
  on a 1.75 MB map); `shared/msx/new-resource.ts` and the MSX Resources view
  with New Resource / New Tiled Screen. Integration 63/63 twice, shared and
  renderer 1592/1592.
- **2026-12-02 (session 2, stop):** Stopped at the owner's request with a
  clean tree and nothing running; "Resume here" lists the next steps to
  propose.
- **2026-12-03 (session 3, the owner's check of the Resources view):** In a
  fresh profile with the installed VSIX the owner found four problems, all
  fixed with a test each that fails without the fix (details in
  R2-CROSS-FILE-DESIGN.md section 9): New Resource / New Tiled Screen failed
  from the view's title bar (VS Code's argument taken for a preset); an
  editor's own Export exported the file as it was before its save, and said
  nothing (webview messages were handled side by side; the host now takes
  them in order, D10, and reports the export); the view's Export now saves
  first; Export Resources got an icon. Integration 66/66 twice, extension
  unit 23/23. The owner rechecked: all OK.
- **2026-12-03 (session 3, the missing panels):** Thumbnails in the MSX
  Resources view (the desktop's `thumbnailOf` as PNG icons plus a larger
  hover; tree, not cards, by the owner's choice); Import Image / Import
  Sheet, the desktop dialogs each in a panel on the editors' bridge; the MSX
  Build view (the desktop's Run panel, openMSX only by the owner's choice).
  Found and fixed on the way, each with a test that fails without the fix:
  a fresh panel's import over earlier files was refused while the dialog
  said "saved" (now the desktop's write unless the file has unsaved edits);
  a refused or unsaved write is reported to the person; openMSX quitting on
  its own was never noticed (status bar and view). Integration 75/75 on two
  of three runs, extension unit 25/26 (both rough edges above). The owner
  checked everything by eye: all OK.
- **2026-12-03 (session 3, MVP polish):** Rough edge 1: the tests take the
  window's focus back (VS Code's Focus Window) before every undo, redo and
  editor focus; with another app stealing focus every 5 s the suite passed
  75/75, reclaiming 14 times. Rough edge 2 was a real desktop bug: a
  cancelled build left the incremental-build stamp vouching for a half-written
  `.rel`, so the next build could fail to link; the stamp is now removed after
  a cancel (`build-service.ts`), with a deterministic test (fake MSXgl), and
  drafted for upstream. MVP: version 0.1.0 and its name, CHANGELOG.md, the
  README as a user guide, the extension icon (the desktop's), an MSX Activity
  Bar container for both views with welcome text, the fork's repository URL
  (upstream's once the PR is accepted). Per-kind file icons dropped by the
  owner's choice. Linux: a Docker harness (`scripts/linux/`) running the
  typecheck, unit and integration tests on Debian 13 x86-64 with MSXgl's own
  tools; it found that Check Toolchain never looked for MSXgl's bundled SDCC
  and MSXhex off macOS (fixed, unit-tested for Linux and Windows layouts),
  that MSXgl's MSXhex needs glibc 2.38 (Debian 12 fails; documented), and a
  test that failed on a fresh clone (`.work/` missing). Then all green, with
  a ROM built and booted in openMSX under xvfb.
- **2026-12-03 (session 3, the owner's check of the MVP):** The Activity Bar
  icon is now the MSX logo the owner supplied, turned into a 48 × 48
  transparency mask (`media/activity-bar.png`). It is MSX Licensing
  Corporation's trademark: fine for the owner's own use, to be cleared before
  publishing or merging upstream. A fresh profile showed that a Mac user had
  no way to get MSXhex short of the repository's script, so **Build MSXhex for
  this Mac** compiles it from the MSXgl checkout into the extension's storage,
  where the toolchain finds and pins it (Check Toolchain offers it); unit
  tests (a real compile) and an integration test of the command. The owner
  ran it in the fresh profile: MSXhex 1.0.0, OK. VS Code keeps a same-version
  extension's icon cached: clearing the profile's `CachedProfilesData` and
  `Cache` showed the new one.
- **2026-12-03 (session 3, a new project):** The README's Getting started only
  worked for an existing project, because the extension could not create one.
  **New MSX Project** asks what the desktop's New Project asks (name, folder,
  machine, target; disk targets marked as needing msxtar on macOS) and calls
  the desktop's own `createProject`; the MSX view of an empty window offers
  it with Open Folder. Getting started now has a new-project path and an
  existing-project path. Unit test for its arguments; integration test
  creating a real project from MSXgl's template (and refusing a folder in
  use, and asking when given a menu's argument). The owner tried it from an
  empty window, through to a running ROM: all OK.
- **2026-12-03 (session 3, the Activity Bar icon):** The MSX logo (a
  trademark) is replaced by a one-colour silhouette of MSXDEVStudio's own icon
  (`build/icon.png`: its dark frame, panels and band opaque, its white letters
  see-through), here and in what goes upstream. Preparing the upstream
  proposal: an issue first (the owner's choice), then a clean branch.
- **2026-12-03 (session 3, stop):** Safe stop at the owner's request. Clean
  tree, everything pushed to the fork's `main`, nothing running (no test
  window, emulator or container; the check profile `.work/mvp` is closed).
  Open upstream: PR #3, PR #4, issue #5. "Resume here" lists the next steps.
- **2026-12-03 (session 4, MSXhex on first Run):** The owner installed the
  VSIX in a new window of their everyday profile, opened `demo_msx2` and
  clicked Run: "Build blocked: the native macOS toolchain is incomplete: No
  native MSXhex…". Not a regression: the built MSXhex lives in the
  extension's global storage, which is per profile, and every earlier build
  had run in a test or development profile. But the error only named a
  command. Now, when MSXhex is the one thing missing (`missingOnlyMsxhex` in
  `src/host/build.ts`), the error carries a **Build MSXhex for this Mac**
  button that builds it and then reruns the blocked build or run; any other
  blocker shows the error as before. README says so, and that each profile
  builds it once. Type check clean, unit 34/34; integration not rerun. The
  owner checked it in the same profile: one click, through to openMSX.
- **2026-12-03 (session 4, version 0.1.1):** Version bumped to 0.1.1 with a
  CHANGELOG entry for the MSXhex button, so a new VSIX installs as an update
  rather than over the same version (which needed `--force` and could leave
  VS Code's caches stale). `package-lock.json` still said 0.0.1; now 0.1.1.
  README: how to update.
- **2026-12-04 (session 5):** [Fork issue #2](https://github.com/pfuentes69/MSXDEVStudio/issues/2),
  from the owner testing a `122P` project. (1) Upstream bug: `templateDirFor`
  and the game kit's `isMsx1` gave `12`/`122P` the MSX2 template and modes,
  which fail on the C-BIOS MSX1 MSXgl boots for them. Fixed with
  `includesMsx1` as upstream [PR #6](https://github.com/GaragusoPD/MSXDEVStudio/pull/6)
  (text approved by the owner), proved by booting a `122P` project in openMSX
  in Docker (R#0–R#7 `02 A8 0F 00 00 6F 07 02` green before,
  `00 F0 00 80 01 36 07 F1` text after), and cherry-picked onto `main`.
  (2) The machine picker's label comes from `templateDirFor`. (3) The agent
  guide takes the host's MCP setup (`GuideMcp`); New MSX Project passes VS
  Code's (`core/mcp-config.ts`, which now also holds `MCP_SERVER_NAME` and
  `mcpConfigText`). (4) New MSX Project writes `.vscode/c_cpp_properties.json`
  (`core/cpp-properties.ts`: MSXgl's `-I`/`-D` from `compiler.js`, SDCC
  keywords defined away, the bundled SDCC version), and **Write C/C++
  IntelliSense Settings** adds it to an open project; checked with `clang
  -fsyntax-only` over the template (no include errors left, only SDCC-isms).
  Unit 42/42, integration 78/78.

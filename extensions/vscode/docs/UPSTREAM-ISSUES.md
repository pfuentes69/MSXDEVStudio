# Upstream issues: problems in the original repo found by the extension work

The original desktop app is
[GaragusoPD/MSXDEVStudio](https://github.com/GaragusoPD/MSXDEVStudio). This fork
(`pfuentes69/MSXDEVStudio`) has its own issues (turned on by 4 December 2026)
for what testing the extension finds; when the extension work
finds a bug in the desktop code, it is checked against upstream `main` and
reported there as an issue or a PR (the owner's instruction, 2 December 2026).
Only real upstream bugs are reported, not adaptations for VS Code.

Upstream `main` checked: `ba08e82` (same as this branch's baseline).

## Reported

| Report | What | Status |
| --- | --- | --- |
| [PR #6](https://github.com/GaragusoPD/MSXDEVStudio/pull/6) (4 December 2026), branch `fix/msx1-template-for-dual-machines` on the fork, made from upstream `main` `ba08e82` | From [fork issue #2](https://github.com/pfuentes69/MSXDEVStudio/issues/2). New projects for Machine `12`/`122P` got `template_msx2` and showed a green screen on the C-BIOS MSX1 that MSXgl boots for them. Now `includesMsx1` picks the plain template and the kit's MSX1 modes, and the guide's VRAM calls follow the template. The sprite sections keep 915ee63's caveat. Linux: check 0 errors; full suite 2042 passed, 5 skipped, 2 failed (the git tests, MSXgl's `.git` left out). A 122P boot on C-BIOS MSX1 gave R#0–R#7 `02 A8 0F 00 00 6F 07 02` (green) before the fix and `00 F0 00 80 01 36 07 F1` (template text) after. Text approved by the owner. The fix is on the fork's `main` too (cherry-picked), with the extension's machine picker naming the template `templateDirFor` gives. | Open |
| [Issue #5](https://github.com/GaragusoPD/MSXDEVStudio/issues/5) (3 December 2026) | Would Pablo take the VS Code extension: in this repository or apart, one PR or split; the licence's 2b (the owner will not publish it; glad to help maintain it if merged); an invitation to have their agent review #3, #4 and the fork. Text approved by the owner. Before it: the full desktop suite on Linux, 2064 passed, 5 skipped (two git tests need MSXgl's `.git`, which the harness leaves out; with it they pass). | Open |
| [PR #4](https://github.com/GaragusoPD/MSXDEVStudio/pull/4) (3 December 2026), branch `fix/cancel-during-export` on the fork, made from upstream `main` `ba08e82` | Cancel pressed while resources export did nothing: `kill()` now holds it and the build stops before MSXgl. Independent of #3; the two branches merge without conflicts (checked). Desktop build tests on Linux 49 passed, 1 skipped, three runs in a row. | Open |
| [PR #3](https://github.com/GaragusoPD/MSXDEVStudio/pull/3) (3 December 2026), branch `fix/build-stamp-after-cancel` on the fork, made from upstream `main` `ba08e82` | A build can fail after a cancelled build, until a Rebuild: the stamp is now removed after a cancel. The fix and test only, no extension code. Desktop build tests on Linux 49 passed, 1 skipped. | Open |

## Found, fixed here, reported (the text as drafted; the PR used the owner-approved rewrite)

### A build after a cancelled build can fail to link until Rebuild

Found 3 December 2026 chasing the flaky `build-real` cancel test. Checked
against upstream `main` (`ba08e82`): `src/main/services/build-service.ts` and
`build.ts` are identical there.

**Draft issue text:**

> **Build after Cancel can fail until a Rebuild**
>
> `BuildService.startInner` writes the incremental-build stamp
> (`out/.msxdevstudio-stamp`) after every build except `clean`, including one
> the user cancelled. Cancel kills the compiler where it stands, which can be
> half-way through writing a `.rel`. That truncated `.rel` is newer than its
> source, the stamp now vouches for `out/`, so `needsFullRebuild` says no and
> MSXgl's `CompileSkipOld` keeps the broken file: the next builds fail to link
> until the user runs Rebuild. It depends on timing (where the kill lands), so
> it shows up as "sometimes Build fails after I cancelled one".
>
> Fix: after a cancelled build, remove the stamp instead of writing it, so the
> next build is a full one (`needsFullRebuild` already treats `.rel`s without
> a stamp that way). A deterministic test drives it with a fake MSXgl that
> writes half a `.rel` and is killed (`build-service.test.ts`, "leaves the next
> build a full one").

Offer as a PR with the fix (`removeBuildStamp` in `build.ts`, two lines in
`build-service.ts`, the test), or as an issue only: the owner's choice.

## Candidates to check before reporting

| Candidate | Found in | Status |
| --- | --- | --- |
| (Reported as PR #4.) Cancel pressed while resources are exporting does nothing: `BuildService.kill()` returns when no child process exists yet, and the build then runs to the end. The UI shows Cancel from `build:started`, which comes before the export. | Reading `kill()` for the stamp bug, 3 December | **Reproduced and fixed** (3 December): a test with a slow export (the cancelled build ran and reported success), then `kill()` holds a cancel that arrives before MSXgl is spawned and `startInner` stops after the export with "Build canceled.". Desktop build tests on Linux 50 passed, 1 skipped. To report: the owner chooses the form. |

## Checked and not reported

| Candidate | Found in | Verdict |
| --- | --- | --- |
| MSXgl validation only checks that files exist: on macOS the bundled Linux/Windows SDCC, MSXtk, Node and msxtar pass, then every build fails with `spawn ENOEXEC` (60 root tests fail the same way on macOS) | M1 finding 1 | **Not a bug upstream.** The upstream README says macOS is not supported. Possible enhancement: validate tools by running them, as the extension does (decision D3). Report as an enhancement if macOS support comes up. |
| `BuildFinished.ok` is MSXgl's exit code alone, true when a resource export failed | M1 finding 2 | **Deliberate upstream.** CLAUDE.md: "A failed export does not stop the build, but it is an error in `BuildFinished.problems`". The UI shows that error in the Problems panel and opens it; `ok` itself is never displayed (`buildStore.lastOk` is unused). The narrower question, that Build and Run launches a ROM built with the old header, is a design choice, not a bug. |

## Shared-code improvements that could go upstream as a PR

Made for the extension, they change nothing in the desktop's behaviour and
are covered by the desktop's tests. They are not bug fixes, so they would be
offered as one PR only if the owner wants that:

- `renderer/src/keyboard.ts`: `isTypingTarget` out of `commands.ts`, which
  pulled the whole workbench into every editor.
- `renderer/src/editors/undo-route.ts`: lets a host own an editor's
  Undo/Redo. Adopted by the sprite, tile, map, pose and bitmap-meta sessions.
- `renderer/src/editors/dialogs.ts`: `ask()` instead of `window.confirm` in
  the editors (22 calls).
- `renderer/src/editors/transaction.ts`, plus `markClean` and
  `watchedResourcesAt`/`registerWatchedResource` in `external-changes.ts`.
- `stores/projectStore.ts` loads the terminal (xterm) only when a project
  opens.
- `SheetImportDialog`'s `locked` property.
- `shared/msx/new-resource.ts`: a new resource's name, defaults, kind labels,
  help and modes in one pure module, used by `resourcesStore` and
  `ResourcesPanel.vue` (they had them inline).
- `main/services/resources.ts`: `refreshTileset`/`refreshMapMetas` take an
  optional reader (`ReadText`, default `diskReader`), so a caller whose files
  can hold unsaved edits can refresh against them. The exporter is unchanged.
- The undo route in the sfx, music, screen, world, software-sprite and
  bitmap-tile sessions as well.
- `main/services/agent-guide.ts`: `agentGuideFiles` takes an optional
  `GuideMcp` (the MCP server's name and how the host turns it on; the
  desktop's by default), and `createProject` passes it through, so a project
  made in VS Code tells its agent about `mcp__msxdevstudio-vscode__*`
  (fork issue #2).

# M1 feasibility prototype — implementation plan and evidence checklist

Scope: phases 0-1 / milestone M1 of `MSXDEVStudio-VSCode-Project-Proposal.md`
(sections 11 and 15). Personal-use scope (section 2.3): nothing is published,
pushed or distributed.

## Baseline (phase 0)

- Upstream revision: `ba08e8298a9531845ad7f4c5a28cbce96cb2b863` (the reviewed
  baseline), in the owner's fork, branch `vscode-feasibility`.
- Inventory and versions: see [M1-EVIDENCE.md](M1-EVIDENCE.md) §1.

## Findings that change how the prototype is built

1. **MSXgl's bundled toolchain does not run on macOS.** In the MSXgl checkout
   the desktop app uses, `tools/build/Node/node`, `tools/sdcc/bin/*`,
   `tools/MSXtk/bin/*` and `tools/build/msxtar/msxtar` are Linux x86-64 ELF
   (plus Windows `.exe`). The desktop app's `resolveNodeBinary` fallback and
   `validateMsxglRoot` (existence only) therefore pass on a Mac and then fail
   with `exec format error`. The extension resolves each tool from settings,
   **executes** it to validate it, and injects native paths into MSXgl's config
   chain without editing the MSXgl checkout (design decision D3).
2. **`BuildFinished.ok` ignores failed exports** (`build-service.ts`): it is
   MSXgl's exit code alone. `mcp.ts` already reports such a build as an error,
   but the UI result does not. The extension computes one overall outcome
   (FR-08) in its adapter.
3. **Cross-editor state lives in a Pinia store** (`tilesetStore.ts`) inside one
   renderer. VS Code webviews are separate; the extension uses VS Code's
   `TextDocument` (one per URI) as the shared authority.
4. **The Vue editors are built on session modules that import Pinia stores and
   `window.api`.** Mounting them in a webview would mean shimming the
   desktop's IPC and store graph. For the thin slice the webviews are small
   canvas views over the *shared* logic (`src/shared/msx/tile.ts`,
   `map.ts`); reuse of the Vue components is deferred (risk recorded).

## Design decisions

- **D1 Document authority.** `CustomTextEditorProvider` for `*.tiles.json` and
  `*.map.json`. The `TextDocument` is the only authoritative copy. Webviews
  render a parsed snapshot and send *operations*; they never hold a document.
- **D2 Coordinator.** One `DocumentCoordinator` keyed by full URI string. It
  parses each document with the shared normalizers, tracks a revision
  (document version + content hash), knows which map depends on which tileset,
  applies every mutation as one `WorkspaceEdit`, and pushes fresh snapshots to
  every webview showing any affected URI (including split views and
  dependants).
- **D3 Native toolchain.** Settings name the Node, SDCC bin directory, MSXhex
  and openMSX. A generated `node` wrapper preloads a small module that pins
  `SDCCPath/Compiler/Assembler/Linker/MakeLib/Hex2Bin` before MSXgl's config
  chain runs, so `BuildService` runs unchanged and the MSXgl checkout is not
  modified. Each tool is validated by executing it.
- **D4 Transactions.** A map operation that changes tile data is applied as
  one `WorkspaceEdit` across both files, so VS Code records one multi-file
  undo element; a gesture (pointer down → up) is coalesced into one edit by
  the webview batching its pixels into one operation message.
- **D5 Build snapshot.** Before export/build, dirty project documents are
  saved through VS Code (`TextDocument.save`); if any remain dirty the build
  returns a blocked result. The build reads only disk.
- **D6 MCP.** Reuse `createMcpServer` from `src/main/services/mcp.ts` with an
  extension implementation of `McpDeps`; the renderer calls map to VS Code
  (tabs = open documents and their dirty state, save = `TextDocument.save`).
  Writes to an open document go through the coordinator (WorkspaceEdit +
  save), never around it. Add an optional content revision so stale agent
  writes are rejected.

## Vertical slices

| Slice | Deliverable | Evidence |
| --- | --- | --- |
| A | `extensions/vscode` package: esbuild bundle, tsc, vitest, VSIX packaging, EDH launch config, `MSXDEVStudio: Open Prototype` command | EDH launch; VSIX installed in clean profile |
| B | Coordinator + tileset/map custom editors + typed bridge | Integration tests in a real VS Code (edits, undo/redo, save/revert, external edit, split view, close/reopen, cross-file transaction) |
| C | Toolchain resolution, build adapter, diagnostics, cancel, overall result | Real ROM built natively and booted in openMSX; failing export and compiler error results |
| D | MCP host over HTTP, `McpDeps` on the same services, conflict checks | MCP client contract tests; live agent loop |
| E | Demo on `demo_msx1` copy | Before/after screenshots + RAM/VRAM evidence of arrow-key movement |

## M1 evidence checklist

Live status, evidence and blockers are tracked in [PROGRESS.md](PROGRESS.md);
the boxes below are only ticked when an item passes in full.

- [x] EDH launches; VSIX installs in a clean profile
- [ ] Tileset + dependent map share live data; edit/undo/redo/save/reload/external/split behave as documented
- [x] Native Apple Silicon export + compile of a real ROM; ROM boots in openMSX
- [x] Invalid asset/export and compiler error produce accurate failures; diagnostics navigate
- [x] Human commands and MCP tools share services; conflicting agent write rejected
- [x] Agent/tool loop: input sent, screenshot or memory evidence of a known change
- [x] Build, type check, focused tests pass; pre-existing failures listed separately
- [x] Setup, versions, limitations reproducible from the README

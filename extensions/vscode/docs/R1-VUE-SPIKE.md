# R1 spike: a desktop Vue editor in a VS Code webview

Risk R1 in [M1-EVIDENCE.md](M1-EVIDENCE.md) asked whether the desktop app's
Vue editors can run in VS Code, or whether every editor has to be rewritten as
a webview. This spike, run on 2 December 2026, tried one editor: the sprite
editor.

## Answer

**Yes, unchanged.** The desktop's `SpriteEditorTab.vue`, with its session,
its components and the real Pinia stores, runs in a webview. Not one line of
the editor changed. The VS Code `TextDocument` stays the only copy of the data
(decision D1), so dirty state, undo, redo, save and hot exit stay VS Code's.

**Recommendation: reuse the Vue editors for the MVP** instead of rewriting
them. Before adding editors, fix the two-undo-histories problem (finding 4)
with a small hook in the editor sessions. The tileset and map editors share
state across files and will cost more than the sprite editor did (section 6).

## 1. What was built

| Piece | Where | Size |
| --- | --- | --- |
| Desktop seam: `isTypingTarget` moved out of `commands.ts` | `src/renderer/src/keyboard.ts` (repository root) | All 9 editors import it from there now |
| `window.api` bridge | `src/webview-vue/bridge.ts`, generalized by R2 step 1 into `src/webview-vue/documents.ts` | ~110 lines, now ~200 |
| Glue: one tab in the real `tabsStore`, commit → edit, theme | `src/webview-vue/sprite.ts` | ~110 lines |
| Message protocol | `src/core/vue-protocol.ts` | ~50 lines |
| Custom editor provider | `src/host/vue-editors.ts` | ~200 lines |
| Vite build | `vite.webview.config.mts`, `npm run build:vue` | — |
| Integration tests | `test/integration/tests.ts`, group "R1" | 11 tests |
| Theme mapping (added after the spike) | `src/webview-vue/vscode-theme.css` | ~40 lines |
| Undo route (added after the spike) | `src/renderer/src/editors/undo-route.ts` (repository root), used by the sprite session | ~35 lines |

The webview bundle is 153 KB of JavaScript (Vue, Pinia and the editor), a
15 KB stylesheet, the 488 KB icon font and a 10 KB image-quantize worker. The
VSIX grew from 379 KB to 917 KB, most of it the font.

### How it fits together

- **Loading.** The editor reads its file with `fs:read`, as on the desktop. The
  bridge answers with the TextDocument's text, which the host pushes. Nothing
  reads the disk.
- **Editing.** Each commit, undo or redo in the editor's session calls
  `tabsStore.setDirty(path, true)`. A Pinia `$onAction` hook on that action
  serializes the session's document and sends it to the host, which applies it
  as one `WorkspaceEdit`.
- **Outside changes.** VS Code's undo and redo, a revert, the JSON text editor
  and a write on disk all reach the editor as `fs:changed`. The editor then
  reloads through the path it already has for an agent's or a checkout's
  write (`editors/external-changes.ts`).
- **Saving.** The editor's own `fs:write` saves the TextDocument through VS
  Code.
- **Other channels.** Any other desktop IPC channel goes to the host. It
  answers `resources:exportOne` (through the extension's build controller) and
  the tab-persistence calls, and refuses the rest by name. The refused names
  are recorded so the gap can be measured.

## 2. Evidence

**Integration tests** (in a real VS Code, group "R1",
`evidence/raw/integration/integration-evidence.json` keys `R1.*`). All 5 pass,
along with the 24 earlier tests (29/29).

1. The editor mounts and loads the TextDocument. What it holds equals the
   desktop parser's reading of the file.
2. A commit is one TextDocument edit: dirty in VS Code, nothing written to
   disk.
3. VS Code's undo and redo change the document, and the editor reloads and
   shows each state.
4. A change from the JSON text reaches the editor (a renamed sprite).
5. The editor's own save (`saveSession`) saves the TextDocument, and the disk
   matches it.

No channel was refused during these flows.

**Owner's visual check** (clean profile, installed VSIX, fresh `demo_msx1`
copy):

- It looks like the desktop sprite editor.
- Painting, Cmd+Z, Cmd+Shift+Z and Cmd+S work.
- The editor's own Undo button works but leaves the tab unsaved (finding 4).
- It follows VS Code's light/dark switch, with small colour differences from
  the VS Code theme (finding 6).
- The file first opened as JSON text and had to be reopened with the editor
  (finding 8).

**Unchanged by the seam move:** desktop renderer tests 401/401, root
`npm run check` clean.

## 3. Findings

1. **The editor runs unchanged.** The only desktop change was the seam in
   finding 2. Pinia, the session's module-level map, `shallowReactive` state,
   canvases and the animation bar all work in the webview.
2. **`commands.ts` was the blocker, and the fix is cheap.** Every editor
   imported `isTypingTarget` from `commands.ts`, which loads Monaco, the
   router and every store. Moving it into `keyboard.ts` cut every editor free.
   Expect seams like this per editor, but each one is small.
3. **"Dirty" means something different in VS Code.** On the desktop a dirty
   session holds unsaved work, and it refuses to reload on an outside change
   so that work isn't lost. In VS Code the unsaved work lives in the
   TextDocument. The session must count as clean once its commit has reached
   the document, or VS Code's own undo would be refused as a "diverged"
   change. The glue sets `session.dirty = false` after each commit.
4. **Two undo histories.** VS Code's undo drives the editor correctly, and the
   editor's history restarts on every reload. But the editor's own Undo and
   Redo buttons (and its Ctrl+Z handler) step through its *own* history. VS
   Code receives that as a new forward edit, so the tab stays unsaved and
   Cmd+Z then has to undo both edits. The owner saw exactly this. **Fixed 2
   December** for the sprite editor: `editors/undo-route.ts` lets a host take
   over a session's Undo, Redo and their enabled state. The sprite session
   checks it first, and nothing installs a route on the desktop, so the
   desktop is unchanged. The VS Code glue routes both buttons to VS Code's
   `undo`/`redo`. Two integration tests cover it: after the Undo button the
   file is back to its saved text with nothing unsaved, and the editor's
   Ctrl+Z handler does not undo a second time beside VS Code's keybinding.
   That test was checked by disabling the guard, which made it fail. VS Code
   does not report whether a document can be undone, so in VS Code the
   buttons are always enabled. An undo with nothing to undo does nothing.
   Other editors adopt the route as they move over. The tile and map
   sessions keep more in their history than the document (labels,
   slot-level undo), so they need their own decision.
5. **Whole-document edits.** Each commit replaces the whole file text. That
   is fine for a sprite sheet. Large maps and screens should be measured
   before relying on it, and if it's too slow, send a minimal text diff
   instead.
6. **Theming.** At first the editor used the desktop's own light and dark
   colours (`theme.css`), switched by VS Code's body class, and they differed
   slightly from the VS Code theme (text `#cccccc` against VS Code's
   `#bfbfbf`). The owner noticed. **Fixed 2 December:**
   `src/webview-vue/vscode-theme.css` points the desktop's `--color-*`
   variables at VS Code's `--vscode-*` ones, chosen by what each one paints:
   the accent fills the active tool button, so it is VS Code's button colour;
   the inactive-tab colour is the background of inputs, so it is the input
   colour. The editor needed no change. An integration test checks that the
   resolved colours equal VS Code's, then switches the theme from dark to
   light and checks they follow (`R1.theme`).
7. **Desktop-only surfaces.** Two features did nothing, as expected:
   - The sprite list's "Import sheet" button. Its dialog is rendered by the
     desktop's `App.vue`, which the webview doesn't have. **Done 2 December,
     locked to the open file (the owner's choice).** The desktop dialog
     imports into any resource kind and any file. A webview holds only its
     own document, so an import into another file would land in a copy
     nobody shows. The dialog gained a `locked` property that fixes both
     pickers; the desktop never sets it. The webview renders the dialog the
     way `App.vue` does, fills the project store from the host, and the host
     answers `resources:list`. The import commits to this file's session, so
     it reaches VS Code as one edit through the existing commit hook. Tests:
     the dialog opens with both pickers fixed and no unanswered channel
     (`R1.sheetDialog`); its own `applySheetImport` lands as an edit
     ("Imported 1 character, 1 frame", `R1.sheetImport`). The unlocked dialog,
     which can import into any file, needs the cross-file work in section 6.
   - The editor's image import. **Fixed 2 December.** A test running the
     real `useImageImport` showed the failure: `SecurityError: Failed to
     construct 'Worker'`. The worker script is on the webview's resource
     origin, not the page's, so the dialog broke as soon as it opened. A
     `blob:` worker importing the script never answered, because only the
     page's own requests are served by VS Code's resource loader. So the page
     fetches the worker script once at startup, and a `Worker` wrapper swaps
     its URL for a blob of the same text. The script is self-contained. The
     security policy gains `connect-src` for that fetch. The test now
     quantizes a generated two-colour PNG through the desktop's worker
     (`R1.imageImport`: 16×16, 2 colours). Any new desktop worker has to be
     added to `WORKER_URLS` in `sprite.ts`.

   Reusing the dialog unchanged has a bundle cost, because it imports every
   editor's session. It now loads on demand, and the desktop's
   `projectStore` loads the terminal (xterm, ~350 KB) only when a project
   opens, so the sprite editor's main bundle stays at 178 KB. That is the
   same kind of seam as finding 2.
8. **The editor did not open by default** (explained 2 December). VS Code
   opens a file named on its startup command line using its cached list of
   extension contributions. On the first launch after the extension is
   installed or updated, a newly added editor is not in that cache, so the
   file opens as text. Both failures were first launches: a fresh profile,
   and the owner's check right after a reinstall that added the sprite
   editor. On later launches, and for any file opened once the window is
   running, the sprite editor opens. This was checked by the host's
   "Vue editor: opened" log line over five launches. A
   `workbench.editorAssociations` entry also makes the first launch pick it.
   The extension does not work around it: reopening text tabs on activation
   would also override JSON tabs the user opened on purpose.
9. **The security policy needs `style-src 'unsafe-inline'`,** because Vue binds
   `style` attributes (canvas sizes, swatch colours). Scripts stay
   nonce-locked.
10. **Keyboard shortcuts.** The editor's shortcuts listen for Ctrl, so on
    macOS Cmd+Z, Cmd+S and the like go to VS Code, which is the right outcome
    here. On Windows and Linux VS Code also receives Ctrl+Z from the webview.
    With finding 4's route, a keystroke the editor's handler also heard is
    ignored by the route, so it undoes once. That is tested with a synthetic
    keydown on macOS. A real Ctrl+Z on Windows or Linux is not tested.

## 4. Spike limits

- Only the sprite editor was tried. It edits one file and shares nothing
  with other editors.
- The image import, the sheet import and the export button
  (`resources:exportOne` is answered but was not exercised) were not tested.
- macOS only.

## 5. Work the MVP needs, in order

1. ~~An undo/redo hook in the editor sessions (finding 4)~~ Done 2 December
   for the sprite session (`editors/undo-route.ts`).
2. ~~A theme stylesheet mapping `--color-*` to `--vscode-*` (finding 6)~~
   Done 2 December (`src/webview-vue/vscode-theme.css`).
3. ~~Hosts in the webview for the desktop's App-level dialogs~~ Done 2
   December: image import (worker fix), and sheet import locked to the open
   file (finding 7).
4. ~~Finding 8: why the custom editor did not open by default~~ Explained 2
   December: VS Code startup behaviour on the first launch after an install.
5. Then the editors one at a time, each with the same tests as group R1.

## 6. The tileset and map editors

These are where the cost is.

- **Shared state across files.** `tilesetStore` holds a `.tiles.json` that
  the tileset, meta-tile and map editors all write into. In VS Code each of
  those files is its own TextDocument. The store has to become a view of the
  TextDocument, the same coordinator idea as D2, rather than its own copy.
- **Writes to other files.** Some features write files that aren't open:
  removing a meta-tile from every map that uses it (`meta-removal.ts`), and
  replaying a renumbering. Through the bridge those become `fs:read`/`fs:write`
  of other paths. The host would apply them as `WorkspaceEdit`s, ideally one
  per gesture, so one undo covers them (decision D4).

The M1 prototype's coordinator already does both for its small canvas views,
so this is integration work rather than a new design. It is still the largest
single item of the MVP. The proposed design is
[R2-CROSS-FILE-DESIGN.md](R2-CROSS-FILE-DESIGN.md).

/**
 * Messages between a desktop Vue editor running in a webview and the extension
 * host. The webview half is `src/webview-vue/documents.ts`, which presents them
 * to the editor as the desktop's `window.api`; the host half is
 * `src/host/vue-editors.ts`. Design: docs/R2-CROSS-FILE-DESIGN.md.
 *
 * - Every file a webview holds mirrors its TextDocument (D7). The host sends
 *   a file's text when the webview reads it, and again (`changed`) whenever
 *   it changes from anywhere else; the editor takes that through its existing
 *   outside-change path.
 * - One gesture is one `edit` carrying every file it changed (D8), applied as
 *   one WorkspaceEdit, so one undo step.
 * - Each file's text carries a sequence number, per webview and file. An edit
 *   names the number of the text it was based on; if any file has moved on
 *   since, the host refuses the whole edit and sends the current text (D10).
 *   Both sides count the same way: +1 for each text the host sends, and +1
 *   for each file of an accepted edit.
 */

import type { OpenProject } from '../../../../src/shared/ipc'

export type HostToVue =
  /**
   * The document, once, before the editor mounts. `path` is project-relative,
   * as the desktop's IPC uses; `project` fills the desktop's project store,
   * which the sheet-import dialog needs.
   */
  | { type: 'init'; path: string; title: string; text: string; seq: number; project: OpenProject | null }
  /** A file this webview holds changed, and not through this webview's own edit. */
  | { type: 'changed'; path: string; text: string; seq: number }
  /** An edit was refused (stale, or not applied); `changed` for its files follows. */
  | { type: 'refused'; reason: string }
  /** The answer to an `invoke`. */
  | { type: 'response'; id: number; ok: true; value: unknown }
  | { type: 'response'; id: number; ok: false; error: string }
  /** Test hooks (integration tests only): act on the editor's own session. */
  | { type: 'test'; op: 'paint'; x: number; y: number; role?: 'fg' | 'bg'; write?: 'fork' | 'edit' }
  /** The map editor: set one cell of layer 0 (a change to the map alone). */
  | { type: 'test'; op: 'setCell'; x: number; y: number; tile: number }
  /** The map editor: two cells set in two tasks, the second sent before the host has applied the first. */
  | { type: 'test'; op: 'twoEdits'; first: number; second: number }
  /** The map editor's Export button: save, then export through the desktop's resources store. */
  | { type: 'test'; op: 'exportButton' }
  /** The Import image panel: pick a generated picture (`width` × 16, two colours), name it, press Create tileset. */
  | { type: 'test'; op: 'importPicture'; name: string; width: number }
  /** A panel's dialog: press its close button (×). */
  | { type: 'test'; op: 'closeDialog' }
  /** Calls `window.confirm`, and reports what came back. */
  | { type: 'test'; op: 'confirmProbe' }
  /** Asks through `ask()`, as the desktop editors now do, and reports the answer. */
  | { type: 'test'; op: 'askProbe' }
  /** Any editor: flip its export's helpers, or give it an export (a one-step edit every resource kind has). */
  | { type: 'test'; op: 'toggleExport' }
  /** The tileset editor: attach / remove a meta-tile, as its Meta-tiles panel does. */
  | { type: 'test'; op: 'attachMeta' | 'removeMeta'; path: string }
  /** The map editor: place a meta-tile at a cell, as picking it and clicking does. */
  | { type: 'test'; op: 'placeMeta'; path: string; x: number; y: number }
  /** The sprite editor: the sheet-import dialog's own apply step, into a new file of `destination`. */
  | { type: 'test'; op: 'sheetImportNew'; destination: 'tiles' | 'sprites'; name: string }
  /** The tileset editor: move tile `from` to `to`, as dragging it in the grid does. */
  | { type: 'test'; op: 'reorder'; from: number; to: number }
  | { type: 'test'; op: 'state' }
  /** The editor's own save (`saveSession`), as its Save button runs it. */
  | { type: 'test'; op: 'save' }
  /** The editor's own Undo/Redo, as its toolbar buttons call them. */
  | { type: 'test'; op: 'undoButton' | 'redoButton' }
  /** A Ctrl+Z keydown on the window, as the editor's keyboard handler hears it. */
  | { type: 'test'; op: 'ctrlZ' }
  /** Runs the desktop's image import (`useImageImport`, its quantize worker) on a generated PNG. */
  | { type: 'test'; op: 'imageImport' }
  /** Opens the sheet-import dialog as the sprite list's button does. */
  | { type: 'test'; op: 'openSheetImport' }
  /** Runs the dialog's own `applySheetImport` into this file: one 16×16 two-colour cell. */
  | { type: 'test'; op: 'sheetImport' }
  /** Reads another project file through the desktop's `fs:read`, as an editor would. */
  | { type: 'test'; op: 'readOther'; path: string }
  /** In one task: a stroke on this file and a `fs:write` of another (a two-file gesture). */
  | { type: 'test'; op: 'paintAndWrite'; x: number; y: number; path: string; text: string }
  /** A `fs:write` of another file on its own. */
  | { type: 'test'; op: 'writeOther'; path: string; text: string }

export type VueToHost =
  | { type: 'ready' }
  /**
   * One gesture: every file it changed, serialized as a desktop save would
   * write it, each with the sequence number of the text it was based on (null
   * for a file the webview never read, which must not exist yet — unless it is
   * a write, `save`, which replaces a file that has no unsaved edits).
   */
  | { type: 'edit'; files: EditedFile[] }
  /** An editor opened another file (an import's target, a new file): show it in VS Code. */
  | { type: 'openFile'; path: string }
  /** The editor's own Undo/Redo button: run VS Code's, on this document (the history is VS Code's). */
  | { type: 'undo' }
  | { type: 'redo' }
  /** A panel's dialog was closed (Import image, Import sheet): close the panel. */
  | { type: 'close' }
  /** Any other desktop IPC channel the editor called. */
  | { type: 'invoke'; id: number; channel: string; args: unknown }
  /** What the editor shows now (answers `test: state`, and is sent after every load). */
  | { type: 'state'; state: VueEditorState }

export interface EditedFile {
  /** Project-relative, forward slashes. */
  path: string
  text: string
  base: number | null
  /**
   * The desktop *wrote* this file (`fs:write`): apply it, then save the
   * document, as the desktop's write lands on disk. A file an editor only
   * marked dirty stays an unsaved edit. Either way it is one undo step.
   */
  save: boolean
}

export interface VueEditorState {
  loading: boolean
  error: string | null
  /** The editor's own document, serialized: what it would write. */
  text: string
  /** The sprite editor: characters in the sheet. */
  sprites?: number
  /** The tileset editor: tiles in the set; the map editor: tiles in its tileset. */
  tiles?: number
  /** The map editor: the tileset it draws with. */
  tileset?: string
  /** The screen editor: its source picture decoded (size), or why not. */
  source?: { width?: number; height?: number; error?: string | null }
  /** The pose editor: 'anim' or 'metatiles', and how many poses. */
  poseKind?: string
  frames?: number
  /** The map editor: its tileset as it holds it, serialized. */
  tilesetText?: string
  /** The map editor: cells of layer 0 naming a tile its tileset does not have. */
  dangling?: number
  /** Channels the editor called that nothing answered, in order of first use. */
  unsupported: string[]
  /** Why the editor's own file cannot be shown as it stands (its text does not parse), or null. */
  fileProblem?: string | null
  /** What the last `confirmProbe` got from `window.confirm`, and how long it took. */
  confirmProbe?: { result: boolean; ms: number }
  /** What the last `askProbe` got from `ask()`. */
  askProbe?: boolean
  /** The last refusal the host sent, if any. */
  lastRefusal?: string
  /** What the last `readOther` test read. */
  readOther?: { ok: boolean; text?: string; error?: string }
  /** Whether the sheet-import dialog is showing, and locked to this file. */
  sheetDialog?: { open: boolean; destinationLocked: boolean; targetLocked: boolean; target: string }
  /** The last `sheetImport` test's outcome line. */
  sheetImport?: { status: string; failed: boolean }
  /** The Import image panel: the line the dialog showed after the last `importPicture`. */
  importSaved?: string | null
  /** The last `imageImport` test's outcome. */
  imageImport?: { ok: boolean; error?: string; width?: number; height?: number; colors?: number }
  /** Desktop colour variables as the page resolves them, beside the VS Code ones they should equal. */
  colors: { text: string; vscodeForeground: string; accent: string; vscodeButton: string; theme: string }
}

/**
 * Messages between a desktop Vue editor running in a webview (R1 spike) and
 * the extension host. The webview half is `src/webview-vue/bridge.ts`, which
 * presents them to the editor as the desktop's `window.api`; the host half is
 * `src/host/vue-editors.ts`.
 *
 * The TextDocument stays the only authority (D1): every editor commit arrives
 * as an `edit` with the whole serialized document, and every change the editor
 * did not make (undo, redo, revert, the JSON text, a write on disk) goes back
 * as `changed`, which the editor takes through its existing outside-change path.
 */

import type { OpenProject } from '../../../../src/shared/ipc'

export type HostToVue =
  /**
   * The document, once, before the editor mounts. `path` is project-relative,
   * as the desktop's IPC uses; `project` fills the desktop's project store,
   * which the sheet-import dialog needs.
   */
  | { type: 'init'; path: string; title: string; text: string; project: OpenProject | null }
  /** The TextDocument changed and the editor did not cause it. */
  | { type: 'changed'; text: string }
  /** The answer to an `invoke`. */
  | { type: 'response'; id: number; ok: true; value: unknown }
  | { type: 'response'; id: number; ok: false; error: string }
  /** Test hooks (integration tests only): act on the editor's own session. */
  | { type: 'test'; op: 'paint'; x: number; y: number }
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

export type VueToHost =
  | { type: 'ready' }
  /** The editor committed: the whole document, serialized as a desktop save would write it. */
  | { type: 'edit'; text: string }
  /** The editor's own Save: apply `text` if it differs, then save the TextDocument. */
  | { type: 'save'; text: string }
  /** The editor's own Undo/Redo button: run VS Code's, on this document (the history is VS Code's). */
  | { type: 'undo' }
  | { type: 'redo' }
  /** Any other desktop IPC channel the editor called. */
  | { type: 'invoke'; id: number; channel: string; args: unknown }
  /** What the editor shows now (answers `test: state`, and is sent after every load). */
  | { type: 'state'; state: VueEditorState }

export interface VueEditorState {
  loading: boolean
  error: string | null
  /** The editor's own document, serialized: what it would write. */
  text: string
  sprites: number
  /** Channels the editor called that nothing answered, in order of first use. */
  unsupported: string[]
  /** Whether the sheet-import dialog is showing, and locked to this file. */
  sheetDialog: { open: boolean; destinationLocked: boolean; targetLocked: boolean; target: string }
  /** The last `sheetImport` test's outcome line. */
  sheetImport?: { status: string; failed: boolean }
  /** The last `imageImport` test's outcome. */
  imageImport?: { ok: boolean; error?: string; width?: number; height?: number; colors?: number }
  /** Desktop colour variables as the page resolves them, beside the VS Code ones they should equal. */
  colors: { text: string; vscodeForeground: string; accent: string; vscodeButton: string; theme: string }
}

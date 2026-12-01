/**
 * The typed bridge between a custom editor's webview and the extension host —
 * the prototype's replacement for the desktop app's preload bridge
 * (`src/preload/index.ts`). Types only, so the webview bundle stays small; the
 * host validates every incoming message with `validate.ts` before acting.
 *
 * A webview never owns a document. It renders the last `snapshot` and asks for
 * changes with `op`, naming the document versions it rendered from (`base`).
 * The host refuses an operation based on an older version than the
 * `TextDocument` now has and sends a fresh snapshot instead.
 */

import type { MapDoc } from '../../../../src/shared/msx/map'
import type { TilesDoc } from '../../../../src/shared/msx/tile'
import type { Operation } from './operations'

export interface DocSnapshot<D> {
  /** Full URI string — the coordinator's key. */
  uri: string
  /** Project-relative path when inside the project, else the file name. */
  label: string
  /** `TextDocument.version` this snapshot was taken at. */
  version: number
  dirty: boolean
  revision: string
  /** Null when the text could not be parsed; `error` says why. */
  doc: D | null
  error?: string
}

export type ViewSnapshot =
  | { kind: 'tiles'; self: DocSnapshot<TilesDoc> }
  | { kind: 'map'; self: DocSnapshot<MapDoc>; tileset: DocSnapshot<TilesDoc> | null; tilesetError?: string }

/** Webview → host. */
export type ViewMessage =
  | { type: 'ready' }
  | { type: 'op'; opId: number; base: Record<string, number>; op: Operation }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'openText' }
  | { type: 'openTileset' }

/** Host → webview. */
export type HostMessage =
  | { type: 'snapshot'; snapshot: ViewSnapshot }
  | { type: 'opResult'; opId: number; ok: boolean; message?: string }

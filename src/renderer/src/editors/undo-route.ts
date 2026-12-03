/**
 * Who answers an editor's own Undo and Redo — its toolbar buttons, its keyboard
 * handler, and whether those buttons are enabled.
 *
 * In this app nobody installs a route, and each session steps through its own
 * history, as it always has. A host that keeps the history somewhere else
 * installs one: the VS Code extension runs these editors in a webview where the
 * document, and so the undo stack, is VS Code's, and a session that undid
 * through its own history there would hand VS Code a *new* edit instead of an
 * undo (two histories, disagreeing about what is unsaved).
 *
 * Sessions check `undoRoute()` first in `undo`, `redo`, `canUndo` and
 * `canRedo`. A session with a history of its own that matters beyond the
 * document (the tile editor's labels, the map's slot-level undo) has to decide
 * what routing means for it before it adopts this; the sprite session's
 * history is only ever the document, so it hands the whole thing over.
 */

export interface UndoRoute {
  undo(path: string): void
  redo(path: string): void
  canUndo(path: string): boolean
  canRedo(path: string): boolean
}

let route: UndoRoute | null = null

/** Installs (or, with null, removes) the route. */
export function setUndoRoute(next: UndoRoute | null): void {
  route = next
}

export function undoRoute(): UndoRoute | null {
  return route
}

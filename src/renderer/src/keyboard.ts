/**
 * Keyboard helpers the editors share.
 *
 * Kept apart from `commands.ts` on purpose: that module reaches the whole
 * workbench (Monaco, the router, every store), and an editor that imported a
 * four-line helper from it took all of that along — which is what stopped an
 * editor from being bundled on its own (the VS Code extension's webviews).
 */

/**
 * True when the keystroke belongs to whatever the user is typing in. The editors
 * listen on `window`, so without this a name typed into the Resources panel
 * reaches the map editor as Backspace-deletes-the-selection, and Ctrl+C in a
 * text field copies tiles instead of text.
 */
export function isTypingTarget(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null
  if (!target) return false
  return target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)
}

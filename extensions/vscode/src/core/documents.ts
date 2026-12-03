/**
 * Text helpers for writing to VS Code documents, kept free of VS Code so they
 * are unit-tested. (The M1 coordinator's resource parsing lived here; the
 * desktop editors now parse with the desktop's own code, in their webviews.)
 */

import { createHash } from 'node:crypto'

/**
 * A content revision: the first 16 hex digits of SHA-256, as the MCP tools
 * report it (`contentRevision` in src/main/services/mcp.ts).
 */
export function revisionOf(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16)
}

/**
 * The smallest single replacement turning `before` into `after`: offsets into
 * `before` and the text to put there. Null when they are equal. Keeping the
 * edit small keeps VS Code's undo element and the editor's decorations local
 * to what changed instead of replacing the whole file.
 */
export function minimalReplace(before: string, after: string): { start: number; end: number; text: string } | null {
  if (before === after) return null
  let start = 0
  const max = Math.min(before.length, after.length)
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let endBefore = before.length
  let endAfter = after.length
  while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) {
    endBefore--
    endAfter--
  }
  return { start, end: endBefore, text: after.slice(start, endAfter) }
}

/**
 * The editable documents of the prototype — `*.tiles.json` and `*.map.json` —
 * as text in, text out. No VS Code here: the host keeps the `TextDocument`
 * authoritative and calls these to read it and to produce the next text.
 *
 * Writing uses the desktop editors' own rule: `serializeResource` (the shared
 * normalizer's canonical JSON) followed by the keys the editors keep *beside*
 * a document (`SIBLING_KEYS`, identical to `src/main/services/mcp.ts`). A file
 * the desktop app saved therefore round-trips byte for byte, and the first
 * edit changes only what it edits.
 */

import { createHash } from 'node:crypto'
import { normalizeMap, type MapDoc } from '../../../../src/shared/msx/map'
import { parseResource, resourceKindOf, serializeResource } from '../../../../src/shared/msx/resource'
import { normalizeTiles, type TilesDoc } from '../../../../src/shared/msx/tile'

export type EditableKind = 'tiles' | 'map'

/** Keys the desktop editors write beside the document and its normalizer drops. */
export const SIBLING_KEYS: Readonly<Record<EditableKind, readonly string[]>> = {
  tiles: ['reorderLog'],
  map: ['tilesetReorderSeen']
}

export interface ParsedTiles {
  kind: 'tiles'
  doc: TilesDoc
  siblings: Record<string, unknown>
}
export interface ParsedMap {
  kind: 'map'
  doc: MapDoc
  siblings: Record<string, unknown>
}
export type ParsedDoc = ParsedTiles | ParsedMap

export type ParseOutcome = { ok: true; parsed: ParsedDoc } | { ok: false; error: string }

/** Which editor of the prototype owns `path`, or null. */
export function editableKindOf(path: string): EditableKind | null {
  const kind = resourceKindOf(path)
  return kind === 'tiles' || kind === 'map' ? kind : null
}

/**
 * Parses a document's text. Malformed JSON, a file that is not an object, or
 * a kind this prototype does not edit come back as `{ ok: false }` with a
 * message the view shows next to an "Open as text" button — never a throw.
 */
export function parseEditable(path: string, text: string): ParseOutcome {
  const kind = editableKindOf(path)
  if (!kind) return { ok: false, error: `${path} is not a tileset (*.tiles.json) or map (*.map.json).` }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return { ok: false, error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'The file must hold a JSON object.' }
  }
  const siblings: Record<string, unknown> = {}
  for (const key of SIBLING_KEYS[kind]) if (key in raw) siblings[key] = (raw as Record<string, unknown>)[key]
  try {
    if (kind === 'tiles') return { ok: true, parsed: { kind, doc: normalizeTiles(raw), siblings } }
    return { ok: true, parsed: { kind, doc: normalizeMap(raw), siblings } }
  } catch (error) {
    return { ok: false, error: `Unreadable ${kind} document: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** The canonical text for a document — what the desktop editors would save. */
export function serializeEditable(parsed: ParsedDoc): string {
  const text = serializeResource(parsed.kind === 'tiles' ? { kind: 'tiles', doc: parsed.doc } : { kind: 'map', doc: parsed.doc })
  if (!Object.keys(parsed.siblings).length) return text
  return `${JSON.stringify({ ...JSON.parse(text), ...parsed.siblings }, null, 2)}\n`
}

/** True when `text` is already in canonical form — what a save from the desktop app leaves. */
export function isCanonical(path: string, text: string): boolean {
  const outcome = parseEditable(path, text)
  return outcome.ok && serializeEditable(outcome.parsed) === text
}

/**
 * A content revision: the first 16 hex digits of SHA-256. Used to tell an
 * agent (or a view) that the text it based a write on is no longer current.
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

/** Parses with the shared parser — used for resources the prototype does not edit (MCP create). */
export { parseResource }

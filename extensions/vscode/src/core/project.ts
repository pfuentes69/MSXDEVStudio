/**
 * Locating the MSX project a file belongs to, and resolving the paths inside
 * it. A map names its tileset project-relative (`res/tiles.tiles.json`), so a
 * map's view needs the project root to find the document it depends on.
 */

import { readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** The nearest folder at or above `dir` holding a `.msxproj`, or null. */
export function findProjectRoot(dir: string): string | null {
  let current = resolve(dir)
  for (;;) {
    try {
      if (readdirSync(current).some((name) => name.endsWith('.msxproj'))) return current
    } catch {
      // Unreadable: keep climbing.
    }
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

/** `path` (project-relative, forward slashes) as an absolute path under `root`, or null when it escapes. */
export function resolveInProject(root: string, path: string): string | null {
  if (!path || isAbsolute(path) || /^[A-Za-z]:/.test(path)) return null
  const absolute = resolve(root, ...path.split('/'))
  const rel = relative(root, absolute)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
  return absolute
}

/** The project-relative, forward-slash form of an absolute path, or null when outside. */
export function projectRelative(root: string, absolute: string): string | null {
  const rel = relative(root, absolute)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

export { join }

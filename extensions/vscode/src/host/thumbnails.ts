/**
 * The MSX Resources view's thumbnails: the desktop's (`shared/msx/thumbnail.ts`,
 * which decodes with the editors' own functions) as PNG files in the
 * extension's storage, since a tree item takes an icon by URI.
 *
 * Two sizes per resource: a 32 × 32 icon (VS Code draws it at 16 × 16, sharp on
 * a high-density screen) and a larger picture for the hover. Both are made from
 * the file on disk — what the desktop's panel shows too — and remade when it,
 * or for a map the tileset it is drawn with, has changed on disk since.
 */

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as vscode from 'vscode'
import { parseResource, resourceKindOf } from '../../../../src/shared/msx/resource'
import { thumbnailOf } from '../../../../src/shared/msx/thumbnail'
import type { TilesDoc } from '../../../../src/shared/msx/tile'
import { encodePng, fitThumbnail } from '../core/png'

export const ICON_BOX = 32
export const PREVIEW_BOX = 192

export interface ResourceThumbnail {
  icon: vscode.Uri
  preview: vscode.Uri
}

export class ThumbnailCache {
  private readonly held = new Map<string, { key: string; files: ResourceThumbnail | null }>()

  /** `dir` is the cache's own: it is emptied now, since what an earlier session left there is stale. */
  constructor(private readonly dir: string) {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
  }

  /** The thumbnail of `path` (project-relative) under `root`, or null when it has none or cannot be read. */
  get(root: string, path: string): ResourceThumbnail | null {
    try {
      const file = join(root, path)
      let key = stamp(file)
      let tilesetPath: string | null = null
      const text = readFileSync(file, 'utf-8')
      const resource = parseResource(path, text)
      // A map is drawn with its tileset: a stroke there changes the map's picture.
      if (resource.kind === 'map' && resource.doc.tileset && resourceKindOf(resource.doc.tileset) === 'tiles') {
        tilesetPath = resource.doc.tileset
        key += `|${stamp(join(root, tilesetPath))}`
      }
      const held = this.held.get(path)
      if (held?.key === key) return held.files
      let tileset: TilesDoc | null = null
      if (tilesetPath) {
        const parsed = parseResource(tilesetPath, readFileSync(join(root, tilesetPath), 'utf-8'))
        if (parsed.kind === 'tiles') tileset = parsed.doc
      }
      const thumb = thumbnailOf(resource, tileset)
      this.forget(path)
      let files: ResourceThumbnail | null = null
      if (thumb) {
        // Named by content, not by path: VS Code caches an icon by its URI.
        const name = createHash('sha1').update(path).update('\u0000').update(key).digest('hex').slice(0, 16)
        const icon = join(this.dir, `${name}-icon.png`)
        const preview = join(this.dir, `${name}-preview.png`)
        writeFileSync(icon, encodePng(fitThumbnail(thumb, ICON_BOX)))
        writeFileSync(preview, encodePng(fitThumbnail(thumb, PREVIEW_BOX)))
        files = { icon: vscode.Uri.file(icon), preview: vscode.Uri.file(preview) }
      }
      this.held.set(path, { key, files })
      return files
    } catch {
      return null
    }
  }

  private forget(path: string): void {
    const files = this.held.get(path)?.files
    if (!files) return
    for (const uri of [files.icon, files.preview]) {
      try {
        unlinkSync(uri.fsPath)
      } catch {
        // Already gone.
      }
    }
    this.held.delete(path)
  }
}

/** What changes when a file is written: its modification time and size. */
function stamp(file: string): string {
  const stat = statSync(file)
  return `${stat.mtimeMs}:${stat.size}`
}

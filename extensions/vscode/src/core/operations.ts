/**
 * The operations a view may ask for, and what each does to the documents it
 * touches. Pure: documents in, documents out. The host turns the output into
 * one `WorkspaceEdit` — one undo element, across every file it changed.
 *
 * Every operation is a *gesture* (pointer down → up), not a pixel: the view
 * collects its points and sends them once, so undo steps match what the user
 * did.
 *
 * The editing rules are the desktop editors' own, from `src/shared`:
 * `applyRoleStroke` (tile editor), `paintValue` (map editor's stamp/fill) and
 * `paintGrid` (map editor's pixel paint — `fork` copy-on-write or `edit` in
 * place). Nothing here re-derives an MSX constraint.
 */

import { paintValue } from '../../../../src/shared/map-editor'
import { paintGrid } from '../../../../src/shared/msx/meta-paint'
import { isBanked, TILE_SIZE } from '../../../../src/shared/msx/tile'
import { applyRoleStroke } from '../../../../src/shared/tile-editor'
import type { ParsedMap, ParsedTiles } from './documents'

export interface Point {
  x: number
  y: number
}

export type Operation =
  /** Tileset view: paint pixels of one tile, as the row's ink (`fg`) or paper (`bg`). */
  | { type: 'tiles.paint'; tile: number; points: Point[]; color: number; role: 'fg' | 'bg' }
  /** Map view: set cells (in cell coordinates) of one layer to a tile index. Map only. */
  | { type: 'map.setCells'; layer: number; cells: Point[]; tile: number }
  /**
   * Map view: paint pixels (in the map's pixel space) through the cells under
   * them. `edit` rewrites the tile those cells show — the tileset only, and
   * every cell using that tile changes. `fork` derives new art, finds or
   * appends a tile for it and repoints the cells — the map *and* the tileset.
   */
  | { type: 'map.paintPixels'; layer: number; points: Point[]; color: number; role: 'fg' | 'bg'; write: 'fork' | 'edit' }

/** Which documents an operation reads, so the host can check their versions first. */
export function operationTargets(op: Operation): { self: true; tileset: boolean } {
  return { self: true, tileset: op.type === 'map.paintPixels' }
}

export interface OperationInput {
  /** The document the view shows. */
  self: ParsedTiles | ParsedMap
  /** For a map view: its tileset, when the operation needs it. */
  tileset?: ParsedTiles
}

export interface OperationResult {
  /** Changed documents only; absent ones are untouched. */
  self?: ParsedTiles | ParsedMap
  tileset?: ParsedTiles
  /** A refusal: nothing changes and the view shows why. */
  refused?: string
  /** Information for the status line (dropped pixels, appended tiles…). */
  note?: string
}

const inRange = (value: number, min: number, max: number): boolean => Number.isInteger(value) && value >= min && value <= max

export function applyOperation(op: Operation, input: OperationInput): OperationResult {
  switch (op.type) {
    case 'tiles.paint': {
      if (input.self.kind !== 'tiles') return { refused: 'tiles.paint applies to a tileset.' }
      const doc = input.self.doc
      if (!inRange(op.tile, 0, doc.count - 1)) return { refused: `Tile ${op.tile} does not exist (the tileset has ${doc.count}).` }
      if (isBanked(doc)) return { refused: 'Banked tilesets are not editable in this prototype.' }
      if (doc.reserveTile0 && op.tile === 0) return { refused: 'Tile 0 is reserved as blank in this tileset.' }
      const next = applyRoleStroke(doc, op.tile, op.points, op.color, op.role)
      return next === doc ? {} : { self: { ...input.self, doc: next } }
    }

    case 'map.setCells': {
      if (input.self.kind !== 'map') return { refused: 'map.setCells applies to a map.' }
      const map = input.self.doc
      if (!map.layers[op.layer]) return { refused: `Layer ${op.layer} does not exist.` }
      if (map.layers[op.layer].kind !== 'tiles') return { refused: 'Only tile layers are editable in this prototype.' }
      if (!inRange(op.tile, 0, 255)) return { refused: `Tile ${op.tile} is not a tile index.` }
      if (input.tileset && op.tile >= input.tileset.doc.count) {
        return { refused: `Tile ${op.tile} is not in the tileset (it has ${input.tileset.doc.count}).` }
      }
      const next = paintValue(map, op.layer, op.cells, op.tile)
      return next === map ? {} : { self: { ...input.self, doc: next } }
    }

    case 'map.paintPixels': {
      if (input.self.kind !== 'map') return { refused: 'map.paintPixels applies to a map.' }
      const tileset = input.tileset
      if (!tileset) return { refused: "The map's tileset could not be read, so its pixels cannot be painted." }
      const map = input.self.doc
      const layer = map.layers[op.layer]
      if (!layer) return { refused: `Layer ${op.layer} does not exist.` }
      if (layer.kind !== 'tiles') return { refused: 'Only tile layers are editable in this prototype.' }
      if (map.cell) return { refused: 'Bitmap-mode maps are not editable in this prototype.' }
      if (isBanked(tileset.doc)) return { refused: 'Banked tilesets are not editable in this prototype.' }
      const result = paintGrid(
        { width: map.width, height: map.height, tiles: layer.data },
        tileset.doc,
        op.points,
        op.color,
        op.role,
        { write: op.write }
      )
      if (result.refused) return { refused: result.refused }
      const out: OperationResult = {}
      if (result.grid.tiles !== layer.data) {
        const layers = map.layers.slice()
        layers[op.layer] = { ...layer, data: result.grid.tiles }
        out.self = { ...input.self, doc: { ...map, layers } }
      }
      if (result.tiles !== tileset.doc) out.tileset = { ...tileset, doc: result.tiles }
      const notes: string[] = []
      if (result.added.length) notes.push(`appended tile${result.added.length === 1 ? '' : 's'} ${result.added.join(', ')}`)
      if (result.dropped) notes.push(`${result.dropped} pixel${result.dropped === 1 ? '' : 's'} dropped by the colour limit`)
      if (result.unanimated) notes.push(`${result.unanimated} animated cell(s) got still tiles`)
      if (notes.length) out.note = notes.join('; ')
      return out
    }
  }
}

/** The pixel-space rectangle a cell covers — what a view highlights. */
export function cellPixels(cellX: number, cellY: number): { x: number; y: number; size: number } {
  return { x: cellX * TILE_SIZE, y: cellY * TILE_SIZE, size: TILE_SIZE }
}

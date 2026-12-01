/**
 * The cross-resource operations, checked where their failures would show: in
 * the documents they produce *and* in what the real exporter writes from those
 * documents, with no editor open (CLAUDE.md: "test the layer the failure
 * happens in").
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportResourceFile } from '../../../../src/main/services/resources'
import { tilePixels } from '../../../../src/shared/msx/tile'
import { minimalReplace, parseEditable, serializeEditable, type ParsedMap, type ParsedTiles } from '../../src/core/documents'
import { applyOperation } from '../../src/core/operations'
import { demoCopy } from './fixtures'

function load(root: string): { tiles: ParsedTiles; map: ParsedMap; tilesText: string; mapText: string } {
  const tilesText = readFileSync(join(root, 'res/tiles.tiles.json'), 'utf-8')
  const mapText = readFileSync(join(root, 'res/level.map.json'), 'utf-8')
  const tiles = parseEditable('res/tiles.tiles.json', tilesText)
  const map = parseEditable('res/level.map.json', mapText)
  if (!tiles.ok || !map.ok || tiles.parsed.kind !== 'tiles' || map.parsed.kind !== 'map') throw new Error('fixture unreadable')
  return { tiles: tiles.parsed, map: map.parsed, tilesText, mapText }
}

/** A map cell whose tile is used by at least one other cell too. */
function sharedCell(map: ParsedMap): { x: number; y: number; tile: number } {
  const data = map.doc.layers[0].data
  for (let i = 0; i < data.length; i++) {
    if (data.indexOf(data[i]) !== i || data.lastIndexOf(data[i]) !== i) {
      if (data.filter((value) => value === data[i]).length > 1) return { x: i % map.doc.width, y: Math.floor(i / map.doc.width), tile: data[i] }
    }
  }
  throw new Error('no shared tile')
}

describe('tiles.paint', () => {
  it('changes one tile and, once the file is canonical, the text diff stays local to it', () => {
    const { tiles } = load(demoCopy('ops-paint'))
    const tilesText = serializeEditable(tiles)
    const before = tilePixels(tiles.doc, 3)
    const out = applyOperation({ type: 'tiles.paint', tile: 3, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], color: 15, role: 'fg' }, { self: tiles })
    expect(out.refused).toBeUndefined()
    const next = out.self as ParsedTiles
    expect(tilePixels(next.doc, 3)).not.toEqual(before)
    for (const other of [0, 1, 2, 4, 5]) expect(tilePixels(next.doc, other)).toEqual(tilePixels(tiles.doc, other))
    const edit = minimalReplace(tilesText, serializeEditable(next))!
    expect(edit.end - edit.start).toBeLessThan(200)
  })

  it('refuses a tile that does not exist', () => {
    const { tiles } = load(demoCopy('ops-range'))
    const out = applyOperation({ type: 'tiles.paint', tile: tiles.doc.count, points: [{ x: 0, y: 0 }], color: 1, role: 'fg' }, { self: tiles })
    expect(out.refused).toMatch(/does not exist/)
  })
})

describe('map.setCells', () => {
  it('refuses a tile index the tileset does not have', () => {
    const { tiles, map } = load(demoCopy('ops-cells'))
    const out = applyOperation({ type: 'map.setCells', layer: 0, cells: [{ x: 0, y: 0 }], tile: tiles.doc.count }, { self: map, tileset: tiles })
    expect(out.refused).toMatch(/not in the tileset/)
  })
})

describe('map.paintPixels', () => {
  it('fork: appends a tile, repoints only the painted cell, leaves the old tile and its other cells alone', () => {
    const root = demoCopy('ops-fork')
    const { tiles, map } = load(root)
    const cell = sharedCell(map)
    const oldArt = tilePixels(tiles.doc, cell.tile)
    // Paint the cell's top-left pixel with a colour unlikely to be there already.
    const color = oldArt[0] === 9 ? 10 : 9
    const out = applyOperation(
      { type: 'map.paintPixels', layer: 0, points: [{ x: cell.x * 8, y: cell.y * 8 }], color, role: 'fg', write: 'fork' },
      { self: map, tileset: tiles }
    )
    expect(out.refused).toBeUndefined()
    const nextMap = out.self as ParsedMap
    const nextTiles = out.tileset!
    const newTile = nextMap.doc.layers[0].data[cell.y * map.doc.width + cell.x]
    expect(newTile).not.toBe(cell.tile)
    expect(tilePixels(nextTiles.doc, cell.tile)).toEqual(oldArt)
    expect(tilePixels(nextTiles.doc, newTile)[0]).toBe(color)
    // Every other cell keeps its reference.
    const changed = nextMap.doc.layers[0].data.filter((value, i) => value !== map.doc.layers[0].data[i])
    expect(changed).toEqual([newTile])

    // And the exporter, reading only files, agrees: the map's table holds the
    // new index at that cell and the tileset's pattern table grew.
    // Unpacked, so the test can read the cell's byte straight from the table.
    const unpacked: ParsedMap = { ...nextMap, doc: { ...nextMap.doc, export: nextMap.doc.export && { ...nextMap.doc.export, compress: undefined } } }
    writeFileSync(join(root, 'res/tiles.tiles.json'), serializeEditable(nextTiles))
    writeFileSync(join(root, 'res/level.map.json'), serializeEditable(unpacked))
    expect(exportResourceFile(root, 'res/tiles.tiles.json', { force: true })).toMatchObject({ status: 'converted' })
    expect(exportResourceFile(root, 'res/level.map.json', { force: true })).toMatchObject({ status: 'converted' })
    const tilesC = readFileSync(join(root, 'content/tiles.c'), 'utf-8')
    const patterns = tilesC.slice(tilesC.indexOf('g_Tiles_Patterns[]'), tilesC.indexOf('};', tilesC.indexOf('g_Tiles_Patterns[]')))
    expect(patterns.match(/0x[0-9A-F]{2}/g)!.length).toBe(nextTiles.doc.count * 8)
    const mapC = readFileSync(join(root, 'content/level_map.c'), 'utf-8')
    const table = mapC.slice(mapC.indexOf('g_LevelMap_Background[]'))
    const bytes = table.slice(0, table.indexOf('};')).match(/0x[0-9A-F]{2}/g)!.map((hex) => parseInt(hex, 16))
    expect(bytes.length).toBe(map.doc.width * map.doc.height)
    expect(bytes[cell.y * map.doc.width + cell.x]).toBe(newTile)
  })

  it('edit: rewrites the tile in place, so every cell showing it changes and the map text does not', () => {
    const { tiles, map } = load(demoCopy('ops-edit'))
    const cell = sharedCell(map)
    const oldArt = tilePixels(tiles.doc, cell.tile)
    const color = oldArt[0] === 9 ? 10 : 9
    const out = applyOperation(
      { type: 'map.paintPixels', layer: 0, points: [{ x: cell.x * 8, y: cell.y * 8 }], color, role: 'fg', write: 'edit' },
      { self: map, tileset: tiles }
    )
    expect(out.self).toBeUndefined()
    expect(out.tileset!.doc.count).toBe(tiles.doc.count)
    expect(tilePixels(out.tileset!.doc, cell.tile)[0]).toBe(color)
  })

  it('fork reuses an identical existing tile instead of appending one', () => {
    const { tiles, map } = load(demoCopy('ops-dedup'))
    const cell = sharedCell(map)
    const entry = tiles.doc.tiles[cell.tile]
    // Re-painting a pixel as the role it already has, in its own colour, derives identical art.
    const isInk = (entry.pattern[0] & 0x80) !== 0
    const color = isInk ? entry.color[0] >> 4 : entry.color[0] & 0x0f
    const out = applyOperation(
      { type: 'map.paintPixels', layer: 0, points: [{ x: cell.x * 8, y: cell.y * 8 }], color, role: isInk ? 'fg' : 'bg', write: 'fork' },
      { self: map, tileset: tiles }
    )
    expect(out.tileset?.doc.count ?? tiles.doc.count).toBe(tiles.doc.count)
  })
})

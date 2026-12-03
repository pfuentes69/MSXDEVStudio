import { describe, expect, it } from 'vitest'
import { newResourceModes, newResourcePath, newResourceText, newTiledScreenFiles, RESOURCE_KIND_HELP, RESOURCE_KIND_LABELS } from './new-resource'
import { parseResource, RESOURCE_SUFFIXES, type ResourceKind } from './resource'

const KINDS = Object.keys(RESOURCE_SUFFIXES) as ResourceKind[]

describe('a new resource', () => {
  it('is named from what the user typed, in res/', () => {
    expect(newResourcePath('map', 'Level 1!')).toBe('res/Level1.map.json')
    expect(() => newResourcePath('map', '!!!')).toThrow(/no letters or digits/)
  })

  it('of every kind parses back as that kind, with its default export block', () => {
    for (const kind of KINDS) {
      const path = newResourcePath(kind, 'fresh')
      const parsed = parseResource(path, newResourceText(kind, path))
      expect(parsed.kind).toBe(kind)
      expect(parsed.doc.export?.out).toBeTruthy()
    }
  })

  it('a screen is born with a canvas, and a mode seeds the kinds that have one', () => {
    const screen = parseResource('res/s.screen.json', newResourceText('screen', 'res/s.screen.json'))
    expect(screen.kind === 'screen' && screen.doc.converted).toBeTruthy()
    const tiles = parseResource('res/t.tiles.json', newResourceText('tiles', 'res/t.tiles.json', 'sc4'))
    expect(tiles.kind === 'tiles' && tiles.doc.mode).toBe('sc4')
  })

  it('every kind has a label and a line of help; only some offer modes', () => {
    for (const kind of KINDS) {
      expect(RESOURCE_KIND_LABELS[kind]).toBeTruthy()
      expect(RESOURCE_KIND_HELP[kind]).toBeTruthy()
    }
    expect(newResourceModes('tiles').length).toBeGreaterThan(0)
    expect(newResourceModes('map')).toEqual([])
  })

  it('a tiled screen is a tileset with tile 0 reserved and a one-screen map over it', () => {
    const files = newTiledScreenFiles('res/title')
    const tiles = parseResource(files.tileset.path, files.tileset.text)
    const map = parseResource(files.map.path, files.map.text)
    expect(tiles.kind === 'tiles' && tiles.doc.reserveTile0).toBe(true)
    expect(map.kind === 'map' && map.doc.tileset).toBe('res/title.tiles.json')
  })
})

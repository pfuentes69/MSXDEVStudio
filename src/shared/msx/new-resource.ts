/**
 * What a new resource is: its file name, its first text, and how it is offered
 * — the Resources panel's New and the MCP server's `create_resource` in the
 * desktop app, and the VS Code extension's New Resource command, all from here.
 *
 * Pure: the callers write the files (the desktop through IPC, the extension
 * through VS Code), so the defaults cannot drift between them.
 */

import { createMapDoc, SCREEN_COLS, SCREEN_ROWS, stampFresh } from './map'
import { BITMAP_MODES, TILE_MODES, type ScreenMode } from './modes'
import { defaultExport, parseResource, RESOURCE_DIR, RESOURCE_SUFFIXES, serializeResource, type ResourceKind } from './resource'
import { blankConverted } from './screen'
import { SW_MODES } from './swsprite'
import { createTilesDoc } from './tile'

/** How each kind is named where the user picks one. */
export const RESOURCE_KIND_LABELS: Readonly<Record<ResourceKind, string>> = {
  tiles: 'tiles — SCREEN 1/2/4 patterns',
  btiles: 'tiles — SCREEN 3 blocks / MSX2 bitmap',
  metatiles: 'meta-tiles',
  metabtiles: 'meta-tiles (bitmap)',
  anim: 'animated tile',
  sprites: 'sprites — hardware',
  swsprites: 'sprites — software, any size',
  map: 'map',
  screen: 'screen / playfield',
  sfx: 'sound effects',
  music: 'music',
  world: 'world — a grid of rooms'
}

/** One line each, because the suffix names are not self-explanatory. */
export const RESOURCE_KIND_HELP: Readonly<Record<ResourceKind, string>> = {
  tiles: '8×8 patterns with colour attributes, for SCREEN 1, 2 and 4. Two colours per row.',
  btiles: 'A bank of small images addressed by number — SCREEN 3 blocks, or MSX2 bitmap tiles. One size for the whole bank.',
  metatiles:
    'One design bigger than a tile — a tree, a door, a torch — with its own art, poses and flags. Attach it to tilesets; maps drawn with them place it.',
  metabtiles: 'The same, over a bitmap tileset.',
  anim: 'Poses and timing for a tile (or a small block of tiles) that animates — water, a coin, a torch. Attach it to a tileset and every cell showing it animates.',
  sprites: 'Hardware sprites: 8×8 or 16×16, one colour per plane, four or eight per scanline.',
  swsprites:
    'Software sprites: drawn into the picture, so any size, any colours, no per-line limit. Each character has its own size and its own animation frames.',
  map: 'A grid of tile indices — one screen, or a world to scroll around.',
  screen: 'A picture: import one and convert it, or draw it here. SCREEN 3 and the MSX2 bitmap modes.',
  sfx: 'An ayFX sound-effect bank.',
  music: 'Background music for the PSG: songs drawn on a piano roll, with ready-made instruments and beats. Plays alongside the sound effects.',
  world:
    'Flip-screen rooms on a grid — an overworld, its dungeons. Each room is a map that draws itself, any size; the world links them with neighbours and doors, and numbers their entities alike. Make as many as you like.'
}

/**
 * The modes a new resource of this kind can target. Kinds with no mode (maps,
 * bitmap meta-tiles, sprites, sfx, music, worlds) take it from what they
 * reference, so they are offered none. An animation and a meta-tile that owns
 * its pixels store tile bytes, so they are born in a tile mode; software
 * sprites work in every mode that has pixels.
 */
export function newResourceModes(kind: ResourceKind): readonly ScreenMode[] {
  if (kind === 'tiles' || kind === 'anim' || kind === 'metatiles') return TILE_MODES
  if (kind === 'btiles' || kind === 'screen') return BITMAP_MODES
  if (kind === 'swsprites') return SW_MODES
  return []
}

/** `res/<name><suffix>` for a name typed by the user; throws when it has nothing to name a file with. */
export function newResourcePath(kind: ResourceKind, name: string): string {
  const base = name.replace(/[^A-Za-z0-9_-]/g, '')
  if (!base) throw new Error(`"${name}" has no letters or digits to name a file with`)
  return `${RESOURCE_DIR}/${base}${RESOURCE_SUFFIXES[kind]}`
}

/**
 * A fresh default resource of `kind` at `path`, serialized. `mode` seeds the
 * kinds that have one (`normalize*` applies a mode's constraints only on the
 * way in).
 */
export function newResourceText(kind: ResourceKind, path: string, mode?: string): string {
  // A `.meta-tiles.json` is `version: 3`, the one that owns its pixels.
  const seed = kind === 'metatiles' ? JSON.stringify({ version: 3, ...(mode ? { mode } : {}) }) : mode ? JSON.stringify({ mode }) : '{}'
  const resource = parseResource(path, seed)
  // A screen is born with a canvas. Without one the editor has nothing to draw
  // on and the only way forward is importing an image, which is exactly the
  // case this resource is *not* for half the time.
  if (resource.kind === 'screen') resource.doc.converted = blankConverted(resource.doc.mode)
  resource.doc.export = defaultExport(path)
  return serializeResource(resource)
}

/**
 * A tiled screen: a tileset plus a one-screen map over it, `<base>.tiles.json`
 * and `<base>.map.json` (`base` is a path stem, `res/title`). Tile 0 is
 * reserved so an unpainted cell reads as blank; both get their default export
 * block, and the map its fresh reorder stamp.
 */
export function newTiledScreenFiles(base: string): { tileset: { path: string; text: string }; map: { path: string; text: string } } {
  const tileset = `${base}.tiles.json`
  const map = `${base}.map.json`
  return {
    tileset: { path: tileset, text: serializeResource({ kind: 'tiles', doc: { ...createTilesDoc('sc2', 1, true), export: defaultExport(tileset) } }) },
    map: { path: map, text: serializeResource({ kind: 'map', doc: stampFresh({ ...createMapDoc(tileset, SCREEN_COLS, SCREEN_ROWS), export: defaultExport(map) }) }) }
  }
}

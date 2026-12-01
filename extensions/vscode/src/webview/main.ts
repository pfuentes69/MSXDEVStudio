/**
 * The tileset and map views. A view renders the host's last snapshot and
 * turns each gesture (pointer down → up) into one operation. It keeps only
 * view state — zoom, selected tile, colour, tool — in `vscode.setState`, so it
 * survives the panel being hidden. It never keeps a document: the snapshot is
 * replaced wholesale and the preview of an in-flight gesture is drawn over it.
 *
 * Pixels come from the desktop app's shared code (`tilePixels`, the palette),
 * so what these canvases show is what the exporter writes.
 */

import type { MapDoc } from '../../../../src/shared/msx/map'
import { MSX1_PALETTE_RGB, grbToRgb, type Rgb } from '../../../../src/shared/msx/palette'
import { TILE_SIZE, tilePixels, type TilesDoc } from '../../../../src/shared/msx/tile'
import type { Operation, Point } from '../core/operations'
import type { DocSnapshot, HostMessage, ViewMessage, ViewSnapshot } from '../core/protocol'

interface VsCodeApi {
  postMessage(message: ViewMessage): void
  getState(): ViewState | undefined
  setState(state: ViewState): void
}
declare function acquireVsCodeApi(): VsCodeApi

interface ViewState {
  zoom: number
  tile: number
  color: number
  tool: 'stamp' | 'pixel'
  write: 'fork' | 'edit'
  layer: number
}

const vscode = acquireVsCodeApi()
const kind = document.body.dataset.kind as 'tiles' | 'map'
const state: ViewState = { zoom: kind === 'map' ? 3 : 3, tile: 0, color: 15, tool: 'stamp', write: 'fork', layer: 0, ...vscode.getState() }
let snapshot: ViewSnapshot | null = null
let opId = 0
let status: { text: string; error: boolean } = { text: '', error: false }
const app = document.getElementById('app')!

const save = (): void => vscode.setState(state)
const post = (message: ViewMessage): void => vscode.postMessage(message)

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data
  if (message.type === 'snapshot') {
    snapshot = message.snapshot
    render()
  } else if (message.type === 'opResult') {
    if (!message.ok || message.message) setStatus(message.message ?? 'Refused.', !message.ok)
  }
})
post({ type: 'ready' })

// ── helpers ────────────────────────────────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  for (const child of children) node.append(child)
  return node
}

function setStatus(text: string, error = false): void {
  status = { text, error }
  const line = document.getElementById('status')
  if (line) {
    line.textContent = text
    line.className = error ? 'status error' : 'status'
  }
}

function paletteOf(doc: TilesDoc): Rgb[] {
  return doc.palette ? doc.palette.map(grbToRgb) : [...MSX1_PALETTE_RGB]
}

/** Colour 0 is transparent on the VDP; drawn as a dark checker-free grey here. */
const TRANSPARENT: Rgb = { r: 40, g: 40, b: 48 }

function tileImage(doc: TilesDoc, index: number, palette: Rgb[], into: ImageData, ox: number, oy: number): void {
  const pixels = index < doc.count ? tilePixels(doc, index) : null
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const at = ((oy + y) * into.width + ox + x) * 4
      // A cell naming a tile the tileset does not have: red/black, so a broken
      // reference (e.g. after undoing only one file of a cross-file edit) shows.
      const rgb = pixels ? (pixels[y * TILE_SIZE + x] ? palette[pixels[y * TILE_SIZE + x]] : TRANSPARENT) : (x + y) % 2 ? { r: 200, g: 0, b: 0 } : { r: 0, g: 0, b: 0 }
      into.data[at] = rgb.r
      into.data[at + 1] = rgb.g
      into.data[at + 2] = rgb.b
      into.data[at + 3] = 255
    }
  }
}

/** Draws a 1:1 ImageData onto a canvas at `zoom`. */
function blit(canvas: HTMLCanvasElement, image: ImageData, zoom: number): void {
  canvas.width = image.width * zoom
  canvas.height = image.height * zoom
  const scratch = new OffscreenCanvas(image.width, image.height)
  scratch.getContext('2d')!.putImageData(image, 0, 0)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(scratch, 0, 0, canvas.width, canvas.height)
}

function docHeader(title: string, snap: DocSnapshot<unknown>): HTMLElement {
  return el('span', {}, [
    el('span', { className: 'label', textContent: `${title} ${snap.label}` }),
    ' ',
    el('span', { className: snap.dirty ? 'meta dirty' : 'meta', textContent: `v${snap.version}${snap.dirty ? ' • unsaved' : ''} • rev ${snap.revision.slice(0, 8)}` })
  ])
}

function errorBox(message: string): HTMLElement {
  const open = el('button', { textContent: 'Open as JSON text' })
  open.addEventListener('click', () => post({ type: 'openText' }))
  return el('div', {}, [el('p', { className: 'error', textContent: message }), open])
}

function paletteControl(doc: TilesDoc): HTMLElement {
  const palette = paletteOf(doc)
  const grid = el('div', { className: 'palette', role: 'radiogroup' })
  grid.setAttribute('aria-label', 'Colour')
  palette.forEach((rgb, index) => {
    const swatch = el('button', { className: 'swatch', title: `Colour ${index}` })
    swatch.style.background = index ? `rgb(${rgb.r},${rgb.g},${rgb.b})` : `rgb(${TRANSPARENT.r},${TRANSPARENT.g},${TRANSPARENT.b})`
    swatch.setAttribute('aria-pressed', String(state.color === index))
    swatch.setAttribute('aria-label', `Colour ${index}`)
    swatch.addEventListener('click', () => {
      state.color = index
      save()
      render()
    })
    grid.append(swatch)
  })
  return el('div', {}, [el('h3', { textContent: 'Colour (left button: ink, right button: paper)' }), grid])
}

function toolbar(extra: HTMLElement[] = []): HTMLElement {
  const undo = el('button', { textContent: 'Undo', title: 'Undo (VS Code undo on this document)' })
  const redo = el('button', { textContent: 'Redo' })
  undo.addEventListener('click', () => post({ type: 'undo' }))
  redo.addEventListener('click', () => post({ type: 'redo' }))
  const zoom = el('select', { title: 'Zoom' })
  for (const value of [1, 2, 3, 4, 6, 8]) zoom.append(el('option', { value: String(value), textContent: `${value}×`, selected: value === state.zoom }))
  zoom.addEventListener('change', () => {
    state.zoom = Number(zoom.value)
    save()
    render()
  })
  const text = el('button', { textContent: 'JSON' })
  text.addEventListener('click', () => post({ type: 'openText' }))
  return el('div', { className: 'row' }, [undo, redo, zoom, text, ...extra])
}

/**
 * Collects one gesture on a canvas: the points under the pointer from down to
 * up, in canvas units of `unit` pixels. `preview` draws each new point; `done`
 * gets them all, with the button that started it.
 */
function gesture(canvas: HTMLCanvasElement, unit: number, preview: (p: Point, role: 'fg' | 'bg') => void, done: (points: Point[], role: 'fg' | 'bg') => void): void {
  let points: Point[] | null = null
  let role: 'fg' | 'bg' = 'fg'
  const seen = new Set<string>()
  const at = (event: PointerEvent): Point => {
    const rect = canvas.getBoundingClientRect()
    return { x: Math.floor(((event.clientX - rect.left) / rect.width) * (canvas.width / unit)), y: Math.floor(((event.clientY - rect.top) / rect.height) * (canvas.height / unit)) }
  }
  const add = (p: Point): void => {
    if (!points || p.x < 0 || p.y < 0 || p.x >= canvas.width / unit || p.y >= canvas.height / unit) return
    const key = `${p.x},${p.y}`
    if (seen.has(key)) return
    seen.add(key)
    points.push(p)
    preview(p, role)
  }
  canvas.addEventListener('contextmenu', (event) => event.preventDefault())
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 2) return
    canvas.setPointerCapture(event.pointerId)
    points = []
    seen.clear()
    role = event.button === 2 ? 'bg' : 'fg'
    add(at(event))
  })
  canvas.addEventListener('pointermove', (event) => add(at(event)))
  const end = (): void => {
    if (points?.length) done(points, role)
    points = null
  }
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', () => (points = null))
}

function sendOp(op: Operation, base: Record<string, number>): void {
  post({ type: 'op', opId: ++opId, base, op })
}

// ── tileset view ───────────────────────────────────────────────────────────

const GRID_COLUMNS = 16

function renderTiles(snap: Extract<ViewSnapshot, { kind: 'tiles' }>): HTMLElement[] {
  const doc = snap.self.doc!
  const palette = paletteOf(doc)
  state.tile = Math.min(state.tile, doc.count - 1)

  const rows = Math.ceil(doc.count / GRID_COLUMNS)
  const sheet = new ImageData(GRID_COLUMNS * TILE_SIZE, rows * TILE_SIZE)
  for (let i = 0; i < doc.count; i++) tileImage(doc, i, palette, sheet, (i % GRID_COLUMNS) * TILE_SIZE, Math.floor(i / GRID_COLUMNS) * TILE_SIZE)
  const grid = el('canvas', { tabIndex: 0, title: 'Tiles: click to select' })
  blit(grid, sheet, state.zoom)
  const ctx = grid.getContext('2d')!
  ctx.strokeStyle = '#ffcc00'
  ctx.lineWidth = 2
  ctx.strokeRect((state.tile % GRID_COLUMNS) * TILE_SIZE * state.zoom, Math.floor(state.tile / GRID_COLUMNS) * TILE_SIZE * state.zoom, TILE_SIZE * state.zoom, TILE_SIZE * state.zoom)
  grid.addEventListener('click', (event) => {
    const rect = grid.getBoundingClientRect()
    const x = Math.floor((event.clientX - rect.left) / (TILE_SIZE * state.zoom))
    const y = Math.floor((event.clientY - rect.top) / (TILE_SIZE * state.zoom))
    const index = y * GRID_COLUMNS + x
    if (index < doc.count) {
      state.tile = index
      save()
      render()
    }
  })

  const PIXEL = 28
  const one = new ImageData(TILE_SIZE, TILE_SIZE)
  tileImage(doc, state.tile, palette, one, 0, 0)
  const editor = el('canvas', { tabIndex: 0, title: `Tile ${state.tile}: left button paints ink, right button paper` })
  blit(editor, one, PIXEL)
  const ectx = editor.getContext('2d')!
  gesture(
    editor,
    PIXEL,
    (p) => {
      const rgb = palette[state.color] ?? TRANSPARENT
      ectx.fillStyle = `rgb(${rgb.r},${rgb.g},${rgb.b})`
      ectx.fillRect(p.x * PIXEL, p.y * PIXEL, PIXEL, PIXEL)
    },
    (points, role) => sendOp({ type: 'tiles.paint', tile: state.tile, points, color: state.color, role }, { [snap.self.uri]: snap.self.version })
  )

  return [
    el('header', {}, [docHeader('Tileset', snap.self), el('span', { className: 'meta', textContent: `${doc.mode} • ${doc.count} tiles` })]),
    toolbar(),
    el('div', { className: 'row' }, [
      el('div', {}, [el('h3', { textContent: 'Tiles' }), el('div', { className: 'scroll' }, [grid])]),
      el('div', {}, [el('h3', { textContent: `Tile ${state.tile}` }), editor, paletteControl(doc)])
    ])
  ]
}

// ── map view ───────────────────────────────────────────────────────────────

function renderMap(snap: Extract<ViewSnapshot, { kind: 'map' }>): HTMLElement[] {
  const map = snap.self.doc!
  const tilesetSnap = snap.tileset
  const tiles = tilesetSnap?.doc ?? null
  const header = el('header', {}, [docHeader('Map', snap.self), tilesetSnap ? docHeader('↔ Tileset', tilesetSnap) : el('span', { className: 'error', textContent: snap.tilesetError ?? 'No tileset' })])
  if (!tiles) return [header, errorBox(tilesetSnap?.error ?? snap.tilesetError ?? 'The tileset cannot be read.')]

  state.layer = Math.min(state.layer, map.layers.length - 1)
  state.tile = Math.min(state.tile, tiles.count - 1)
  const palette = paletteOf(tiles)
  const layer = map.layers[state.layer]
  const base = { [snap.self.uri]: snap.self.version, [tilesetSnap!.uri]: tilesetSnap!.version }

  // Tool bar: layer, tool, write mode.
  const layerSelect = el('select', { title: 'Layer' })
  map.layers.forEach((entry, index) => layerSelect.append(el('option', { value: String(index), textContent: `Layer ${index}: ${entry.name}`, selected: index === state.layer })))
  layerSelect.addEventListener('change', () => {
    state.layer = Number(layerSelect.value)
    save()
    render()
  })
  const tool = (value: ViewState['tool'], label: string, title: string): HTMLButtonElement => {
    const button = el('button', { textContent: label, title })
    button.setAttribute('aria-pressed', String(state.tool === value))
    button.addEventListener('click', () => {
      state.tool = value
      save()
      render()
    })
    return button
  }
  const write = el('select', { title: 'What a pixel stroke writes' })
  write.append(
    el('option', { value: 'fork', textContent: 'Pixels: fork tile (map + tileset, one transaction)', selected: state.write === 'fork' }),
    el('option', { value: 'edit', textContent: 'Pixels: edit tile in place (tileset only)', selected: state.write === 'edit' })
  )
  write.addEventListener('change', () => {
    state.write = write.value as ViewState['write']
    save()
  })
  const openTileset = el('button', { textContent: 'Open tileset beside' })
  openTileset.addEventListener('click', () => post({ type: 'openTileset' }))

  // The map.
  const image = new ImageData(map.width * TILE_SIZE, map.height * TILE_SIZE)
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) tileImage(tiles, layer.data[y * map.width + x] ?? 0, palette, image, x * TILE_SIZE, y * TILE_SIZE)
  const canvas = el('canvas', { tabIndex: 0, title: state.tool === 'stamp' ? 'Place the selected tile' : 'Paint pixels through the cells' })
  blit(canvas, image, state.zoom)
  const ctx = canvas.getContext('2d')!
  const unit = state.tool === 'stamp' ? TILE_SIZE * state.zoom : state.zoom
  gesture(
    canvas,
    unit,
    (p, role) => {
      if (state.tool === 'stamp') {
        const one = new ImageData(TILE_SIZE, TILE_SIZE)
        tileImage(tiles, state.tile, palette, one, 0, 0)
        const scratch = new OffscreenCanvas(TILE_SIZE, TILE_SIZE)
        scratch.getContext('2d')!.putImageData(one, 0, 0)
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(scratch, p.x * unit, p.y * unit, unit, unit)
      } else {
        const rgb = palette[state.color] ?? TRANSPARENT
        ctx.fillStyle = `rgb(${rgb.r},${rgb.g},${rgb.b})`
        ctx.fillRect(p.x * unit, p.y * unit, unit, unit)
        void role
      }
    },
    (points, role) => {
      if (state.tool === 'stamp') sendOp({ type: 'map.setCells', layer: state.layer, cells: points, tile: state.tile }, base)
      else sendOp({ type: 'map.paintPixels', layer: state.layer, points, color: state.color, role, write: state.write }, base)
    }
  )

  // Tile picker (stamp tool) — the tileset's live data.
  const rows = Math.ceil(tiles.count / GRID_COLUMNS)
  const sheet = new ImageData(GRID_COLUMNS * TILE_SIZE, rows * TILE_SIZE)
  for (let i = 0; i < tiles.count; i++) tileImage(tiles, i, palette, sheet, (i % GRID_COLUMNS) * TILE_SIZE, Math.floor(i / GRID_COLUMNS) * TILE_SIZE)
  const picker = el('canvas', { tabIndex: 0, title: 'Tile to place' })
  blit(picker, sheet, 2)
  const pctx = picker.getContext('2d')!
  pctx.strokeStyle = '#ffcc00'
  pctx.lineWidth = 2
  pctx.strokeRect((state.tile % GRID_COLUMNS) * 16, Math.floor(state.tile / GRID_COLUMNS) * 16, 16, 16)
  picker.addEventListener('click', (event) => {
    const rect = picker.getBoundingClientRect()
    const index = Math.floor((event.clientY - rect.top) / 16) * GRID_COLUMNS + Math.floor((event.clientX - rect.left) / 16)
    if (index < tiles.count) {
      state.tile = index
      save()
      render()
    }
  })

  const missing = layer.data.filter((value) => value >= tiles.count).length
  return [
    header,
    toolbar([layerSelect, tool('stamp', 'Place tiles', 'Stamp the selected tile into cells (map only)'), tool('pixel', 'Paint pixels', 'Paint pixels through cells (changes the tileset)'), write, openTileset]),
    ...(missing ? [el('p', { className: 'error', textContent: `${missing} cell(s) name a tile the tileset does not have (shown red/black) — e.g. after undoing only the tileset half of a fork. Undo/redo the map too, or re-place them.` })] : []),
    el('div', { className: 'scroll' }, [canvas]),
    el('div', { className: 'row' }, [el('div', {}, [el('h3', { textContent: `Tiles (selected ${state.tile})` }), picker]), paletteControl(tiles)]),
    el('p', {
      className: 'note',
      textContent:
        'Fork: one WorkspaceEdit changes both files; undoing it from either editor makes VS Code offer "Undo in 2 files" (both) or "Undo this file". ' +
        'Edit in place changes only the tileset; undo it from the tileset editor.'
    })
  ]
}

// ── render ─────────────────────────────────────────────────────────────────

function render(): void {
  if (!snapshot) return
  const parts: HTMLElement[] = []
  if (!snapshot.self.doc) {
    parts.push(el('header', {}, [docHeader(kind === 'map' ? 'Map' : 'Tileset', snapshot.self)]), errorBox(snapshot.self.error ?? 'Unreadable document.'))
  } else if (snapshot.kind === 'tiles') parts.push(...renderTiles(snapshot))
  else parts.push(...renderMap(snapshot))
  const line = el('div', { id: 'status', className: status.error ? 'status error' : 'status', textContent: status.text })
  line.setAttribute('role', 'status')
  app.replaceChildren(...parts, line)
}

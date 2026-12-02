/**
 * The desktop's sprite editor (`SpriteEditorTab.vue`) for `*.sprites.json`,
 * mounted unchanged through `common.ts`, with the sheet-import dialog the
 * desktop renders in App.vue (locked to this file) and the integration tests'
 * hooks.
 */

import { defineAsyncComponent, effectScope, h, watch } from 'vue'
import { serializeResource } from '../../../../src/shared/msx/resource'
import { paintLine, updateLayer } from '../../../../src/shared/sprite-editor'
import { useResourcesStore } from '../../../../src/renderer/src/stores/resourcesStore'
import { MSX1_PALETTE_RGB } from '../../../../src/shared/msx/palette'
import SpriteEditorTab from '../../../../src/renderer/src/editors/sprite/SpriteEditorTab.vue'
import { commit, doc, redo, saveSession, spriteSession, undo, type SpriteSession } from '../../../../src/renderer/src/editors/sprite/session'
import { useImageImport } from '../../../../src/renderer/src/composables/useImageImport'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { commonState, mountEditor, post } from './common'

function serialized(session: SpriteSession): string {
  return serializeResource({ kind: 'sprites', doc: doc(session) })
}

let imageImport: VueEditorState['imageImport']

/**
 * Test hook: the desktop's image import end to end — the composable both
 * import dialogs use, its quantize worker, and a PNG handed to `loadFile` as
 * the dialogs' file input would.
 */
async function probeImageImport(): Promise<VueEditorState['imageImport']> {
  const scope = effectScope()
  try {
    const importer = scope.run(() => useImageImport({ mode: 'sc2', palette: 'optimized' }))
    if (!importer) throw new Error('no importer')
    const canvas = new OffscreenCanvas(16, 16)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(0, 0, 8, 16)
    ctx.fillStyle = '#00ff00'
    ctx.fillRect(8, 0, 8, 16)
    const png = new File([await canvas.convertToBlob({ type: 'image/png' })], 'probe.png', { type: 'image/png' })
    await importer.loadFile(png)
    const started = Date.now()
    while (!importer.result.value && !importer.error.value && Date.now() - started < 10000) await new Promise((r) => setTimeout(r, 50))
    const result = importer.result.value
    if (!result) return { ok: false, error: importer.error.value ?? 'no result within 10 s (the worker never answered)' }
    return { ok: true, width: result.width, height: result.height, colors: new Set(result.indices).size }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }
  } finally {
    scope.stop()
  }
}

let sheetImport: VueEditorState['sheetImport']
let readOther: VueEditorState['readOther']

/**
 * Loaded on demand: the dialog imports into every kind of resource, so it
 * brings every editor's session along (~320 KB), and most sessions never
 * open it.
 */
const SheetImportDialog = defineAsyncComponent(() => import('../../../../src/renderer/src/components/SheetImportDialog.vue'))

function sheetDialog(): NonNullable<VueEditorState['sheetDialog']> {
  const selects = [...document.querySelectorAll<HTMLSelectElement>('select')]
  // The dialog's two pickers are the selects bound to the destination and the file.
  const destination = selects.find((select) => [...select.options].some((option) => option.value === 'sprites'))
  const target = selects.find((select) => [...select.options].some((option) => option.value.endsWith('.sprites.json')))
  return {
    open: Boolean(destination && target),
    destinationLocked: destination?.disabled ?? false,
    targetLocked: target?.disabled ?? false,
    target: target?.value ?? ''
  }
}

/** Test hook: the dialog's own apply step — into this file, or a new file of `destination` — one 16×16 cell, two colours. */
async function probeSheetImport(path: string | null, destination: 'sprites' | 'tiles' = 'sprites', name = 'imported'): Promise<VueEditorState['sheetImport']> {
  const indices = new Uint8Array(16 * 16)
  for (let i = 0; i < indices.length; i++) indices[i] = i % 16 < 8 ? 8 : 0
  const { applySheetImport } = await import('../../../../src/renderer/src/editors/sheet-import')
  const outcome = await applySheetImport({
    destination,
    target: path,
    name,
    mode: 'sc2',
    bitmapMode: 'sc5',
    tileset: null,
    sprite: { mode: 1, size: 16 },
    cells: [{ width: 16, height: 16, indices }],
    at: [{ col: 0, row: 0 }],
    groups: [[0]],
    palette: null,
    rgb: [...MSX1_PALETTE_RGB],
    blocks: false,
    withMap: false,
    duration: 8,
    maxPlanes: 1
  })
  return { status: outcome.status, failed: Boolean(outcome.failed) }
}

function stateOf(session: SpriteSession): VueEditorState {
  return {
    ...commonState(),
    loading: session.loading,
    error: session.error,
    text: serialized(session),
    sprites: doc(session).sprites.length,
    readOther,
    sheetDialog: sheetDialog(),
    sheetImport,
    imageImport
  }
}

async function main(): Promise<void> {
  let session: SpriteSession | null = null

  const onTest = async (message: Extract<HostToVue, { type: 'test' }>): Promise<void> => {
    if (!session) return
    if (message.op === 'save') await saveSession(session)
    if (message.op === 'undoButton') undo(session)
    if (message.op === 'redoButton') redo(session)
    if (message.op === 'imageImport') imageImport = await probeImageImport()
    if (message.op === 'openSheetImport') {
      // What the sprite list's "Import sheet" button does.
      useResourcesStore().sheetImport = { destination: 'sprites', target: session.path }
      for (let i = 0; i < 20 && !sheetDialog().open; i++) await new Promise((r) => setTimeout(r, 50))
    }
    if (message.op === 'sheetImport') sheetImport = await probeSheetImport(session.path)
    if (message.op === 'sheetImportNew') sheetImport = await probeSheetImport(null, message.destination, message.name)
    if (message.op === 'ctrlZ') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
    if (message.op === 'readOther') {
      try {
        readOther = { ok: true, text: await window.api.invoke('fs:read', { path: message.path }) }
      } catch (error) {
        readOther = { ok: false, error: String(error) }
      }
    }
    const paint = (x: number, y: number): void => {
      const active = session!
      const size = doc(active).size
      commit(active, updateLayer(doc(active), active.selection, (layer) => paintLine(layer, x, y, x, y, size, true)))
    }
    if (message.op === 'paint') paint(message.x, message.y)
    if (message.op === 'paintAndWrite') {
      // One task: both land in the same batch, as a map fork's two files will.
      paint(message.x, message.y)
      void window.api.invoke('fs:write', { path: message.path, content: message.text })
    }
    if (message.op === 'writeOther') void window.api.invoke('fs:write', { path: message.path, content: message.text })
    post({ type: 'state', state: stateOf(session) })
  }

  // The editor, and the one App-level dialog it opens: the sheet import, which
  // the desktop renders in App.vue. It may import into any file: another
  // file's session in this webview reads and writes it through the bridge, and
  // the file opens in VS Code (common.ts), as the desktop opens its tab.
  const { init, app } = await mountEditor({
    component: SpriteEditorTab,
    extension: 'sprites.json',
    onTest,
    extra: (pinia, init) => () => {
      const resources = useResourcesStore(pinia)
      return resources.sheetImport
        ? h(SheetImportDialog, { destination: 'sprites', target: init.path, onClose: () => (resources.sheetImport = null) })
        : null
    }
  })

  session = spriteSession(init.path)
  // Tell the host (and the tests) whenever a load finishes: the first one, and
  // each reload after an outside change.
  watch(
    () => [session?.loading, session?.history] as const,
    () => {
      if (session && !session.loading) post({ type: 'state', state: stateOf(session) })
    },
    { immediate: true }
  )

  app.mount('#app')
}

void main()

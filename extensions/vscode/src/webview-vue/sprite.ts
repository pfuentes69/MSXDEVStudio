/**
 * The desktop app's own sprite editor (`SpriteEditorTab.vue`, its session, its
 * Pinia stores) mounted unchanged in a VS Code webview (R1 spike, R2 design).
 *
 * Nothing in the desktop editor knows it is here. The glue is three things:
 * `window.api` (documents.ts), one open tab in the real `tabsStore` naming the
 * file, and a Pinia `$onAction` hook that reports each document an editor
 * marks dirty (`tabsStore.setDirty(path, true)`) to the document bridge, which
 * sends everything one task changed as one edit.
 */

import '../../../../src/renderer/src/theme.css'
import '../../../../src/renderer/src/icons.css'
import './vscode-theme.css'
import { createApp, defineAsyncComponent, effectScope, h, watch } from 'vue'
import { createPinia } from 'pinia'
import { serializeResource } from '../../../../src/shared/msx/resource'
import { paintLine, updateLayer } from '../../../../src/shared/sprite-editor'
import { useTabsStore } from '../../../../src/renderer/src/stores/tabsStore'
import { useProjectStore } from '../../../../src/renderer/src/stores/projectStore'
import { useResourcesStore } from '../../../../src/renderer/src/stores/resourcesStore'
import { MSX1_PALETTE_RGB } from '../../../../src/shared/msx/palette'
import SpriteEditorTab from '../../../../src/renderer/src/editors/sprite/SpriteEditorTab.vue'
import { commit, doc, redo, saveSession, spriteSession, undo, type SpriteSession } from '../../../../src/renderer/src/editors/sprite/session'
import { setUndoRoute } from '../../../../src/renderer/src/editors/undo-route'
import { useImageImport } from '../../../../src/renderer/src/composables/useImageImport'
import quantizeWorkerUrl from '../../../../src/renderer/src/workers/quantize.worker.ts?worker&url'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { installDocuments, lastRefusalReason, noteDirty, post, unsupportedChannels } from './documents'

function serialized(session: SpriteSession): string {
  return serializeResource({ kind: 'sprites', doc: doc(session) })
}

/**
 * Lets the desktop start its workers from the extension's files.
 *
 * The desktop starts its image quantizer with
 * `new Worker(new URL('…quantize.worker.ts', import.meta.url))`. In a webview
 * that URL is on the resource origin (`https://file+.vscode-resource…`), not
 * the page's (`vscode-webview://…`), and the browser refuses a cross-origin
 * worker script (SecurityError), which broke both import dialogs as they
 * opened. A `blob:` worker is same-origin, but it cannot import the script
 * either: only the page's own requests are answered by VS Code's resource
 * loader. So the page fetches each worker script once, up front, and the
 * `Worker` it hands the desktop swaps that URL for a blob of the same text.
 * The worker bundles are self-contained (no imports of their own), which is
 * what makes their text enough.
 *
 * A worker the desktop adds later must be listed in WORKER_URLS; the image
 * import test fails if the quantizer's is missing.
 */
const WORKER_URLS = [quantizeWorkerUrl]

async function allowResourceWorkers(): Promise<void> {
  const blobs = new Map<string, string>()
  for (const url of WORKER_URLS) {
    const href = new URL(url, import.meta.url).href
    const text = await (await fetch(href)).text()
    blobs.set(href, URL.createObjectURL(new Blob([text], { type: 'text/javascript' })))
  }
  const NativeWorker = window.Worker
  class ResourceWorker extends NativeWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(blobs.get(new URL(String(url), location.href).href) ?? url, options)
    }
  }
  window.Worker = ResourceWorker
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

function sheetDialog(): VueEditorState['sheetDialog'] {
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

/** Test hook: the dialog's own apply step, into this file — one 16×16 cell, two colours. */
async function probeSheetImport(path: string): Promise<VueEditorState['sheetImport']> {
  const indices = new Uint8Array(16 * 16)
  for (let i = 0; i < indices.length; i++) indices[i] = i % 16 < 8 ? 8 : 0
  const { applySheetImport } = await import('../../../../src/renderer/src/editors/sheet-import')
  const outcome = await applySheetImport({
    destination: 'sprites',
    target: path,
    name: 'imported',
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
    loading: session.loading,
    error: session.error,
    text: serialized(session),
    sprites: doc(session).sprites.length,
    unsupported: unsupportedChannels(),
    lastRefusal: lastRefusalReason(),
    readOther,
    sheetDialog: sheetDialog(),
    sheetImport,
    imageImport,
    colors: colors()
  }
}

function colors(): VueEditorState['colors'] {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string): string => style.getPropertyValue(name).trim()
  return {
    text: value('--color-text'),
    vscodeForeground: value('--vscode-foreground'),
    accent: value('--color-accent'),
    vscodeButton: value('--vscode-button-background'),
    theme: document.documentElement.dataset.theme ?? ''
  }
}

/**
 * Colours come from the user's VS Code theme (vscode-theme.css). This only
 * tells the desktop's stylesheet which kind of theme it is, for what the
 * variables don't cover: `color-scheme` (scrollbars, native form controls).
 */
function followVsCodeTheme(): void {
  const apply = (): void => {
    const light = document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light')
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
  }
  apply()
  new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ['class'] })
}

/**
 * The editor's Undo and Redo are VS Code's: the history lives on the
 * TextDocument, so the session's own would only hand VS Code a new edit.
 *
 * Its keyboard handler is the exception. VS Code receives the same keystroke
 * from the webview and undoes through its own keybinding, so a Ctrl+Z the
 * editor also heard must not undo a second time. A capture-phase listener
 * marks such a keystroke for the length of its dispatch; the buttons are
 * clicks and are never marked.
 */
function routeUndoToVsCode(): void {
  let keystroke = false
  window.addEventListener(
    'keydown',
    (event) => {
      const key = event.key.toLowerCase()
      if (!(event.ctrlKey || event.metaKey) || (key !== 'z' && key !== 'y')) return
      keystroke = true
      setTimeout(() => (keystroke = false), 0)
    },
    { capture: true }
  )
  setUndoRoute({
    undo: () => {
      if (!keystroke) post({ type: 'undo' })
    },
    redo: () => {
      if (!keystroke) post({ type: 'redo' })
    },
    // VS Code does not say whether a document has anything to undo; an undo
    // with nothing to undo does nothing, so the buttons stay enabled.
    canUndo: () => true,
    canRedo: () => true
  })
}

async function main(): Promise<void> {
  let session: SpriteSession | null = null
  followVsCodeTheme()
  routeUndoToVsCode()
  await allowResourceWorkers()

  const init = await installDocuments(async (message: HostToVue) => {
    if (message.type !== 'test' || !session) return
    if (message.op === 'save') await saveSession(session)
    if (message.op === 'undoButton') undo(session)
    if (message.op === 'redoButton') redo(session)
    if (message.op === 'imageImport') imageImport = await probeImageImport()
    if (message.op === 'openSheetImport') {
      // What the sprite list's "Import sheet" button does.
      useResourcesStore().sheetImport = { destination: 'sprites', target: init.path }
      for (let i = 0; i < 20 && !sheetDialog().open; i++) await new Promise((r) => setTimeout(r, 50))
    }
    if (message.op === 'sheetImport') sheetImport = await probeSheetImport(init.path)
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
  })

  const pinia = createPinia()
  // The editor, and the one App-level dialog it opens: the sheet import, which
  // the desktop renders in App.vue. Locked to this file — the webview holds
  // only this document, so an import into any other would be lost.
  const app = createApp({
    render: () => {
      const resources = useResourcesStore(pinia)
      const request = resources.sheetImport
      return h('div', { class: 'vue-host' }, [
        h(SpriteEditorTab),
        request
          ? h(SheetImportDialog, {
              destination: 'sprites',
              target: init.path,
              locked: true,
              onClose: () => (resources.sheetImport = null)
            })
          : null
      ])
    }
  })
  app.use(pinia)
  useProjectStore(pinia).open = init.project

  const tabs = useTabsStore(pinia)
  tabs.open({ id: init.path, title: init.title, extension: 'sprites.json', filePath: init.path, dirty: false, closable: true })

  // Each commit, undo or redo in any editor session — or the tileset store —
  // marks its document dirty; that is the moment the document becomes its
  // TextDocument's next text. The bridge serializes it through what the
  // session registered (`watchResourceFile`), sends every file the task
  // changed as one edit, and marks each clean: its unsaved state is VS Code's
  // now, and a clean session is what lets the next outside change reload it.
  tabs.$onAction(({ name, args, after }) => {
    if (name !== 'setDirty' || args[1] !== true) return
    after(() => noteDirty(args[0] as string))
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

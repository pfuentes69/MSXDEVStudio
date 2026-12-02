/**
 * What every desktop Vue editor needs to run in a VS Code webview, whichever
 * editor it is (R1 spike, R2 design). Each editor's entry (`sprite.ts`,
 * `tiles.ts`) mounts its own tab component through `mountEditor` and adds its
 * test hooks; nothing in the desktop editors knows they are here.
 *
 * The glue is: `window.api` (documents.ts), one open tab in the real
 * `tabsStore` naming the file, and a Pinia `$onAction` hook that reports each
 * document an editor or store marks dirty (`tabsStore.setDirty(path, true)`)
 * to the document bridge, which sends everything one task changed as one edit.
 */

import '../../../../src/renderer/src/theme.css'
import '../../../../src/renderer/src/icons.css'
import './vscode-theme.css'
import { createApp, h, type App, type Component } from 'vue'
import { createPinia, type Pinia } from 'pinia'
import { useTabsStore } from '../../../../src/renderer/src/stores/tabsStore'
import { extensionFor } from '../../../../src/shared/file-kind'
import { useProjectStore } from '../../../../src/renderer/src/stores/projectStore'
import { setUndoRoute } from '../../../../src/renderer/src/editors/undo-route'
import { ask, setDialogHost } from '../../../../src/renderer/src/editors/dialogs'
import quantizeWorkerUrl from '../../../../src/renderer/src/workers/quantize.worker.ts?worker&url'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { askHost, installDocuments, lastRefusalReason, noteDirty, onOtherFileChanged, ownFileProblem, post, unsupportedChannels } from './documents'
import { emitAnimSaved } from '../../../../src/renderer/src/editors/anim/events'
import { parseResource } from '../../../../src/shared/msx/resource'
import type { TileAnimDoc } from '../../../../src/shared/msx/tile-anim'
import type { OwnedMetaDoc } from '../../../../src/shared/msx/meta-owned'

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

export function colors(): VueEditorState['colors'] {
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

/** The parts of the reported state every editor has. */
let confirmProbe: VueEditorState['confirmProbe']
let askProbe: VueEditorState['askProbe']

export function commonState(): Pick<VueEditorState, 'unsupported' | 'lastRefusal' | 'colors' | 'fileProblem' | 'confirmProbe' | 'askProbe'> {
  return { unsupported: unsupportedChannels(), lastRefusal: lastRefusalReason(), colors: colors(), fileProblem: ownFileProblem.value, confirmProbe, askProbe }
}

export interface Mounted {
  init: Extract<HostToVue, { type: 'init' }>
  pinia: Pinia
  app: App
}

/**
 * Mounts `component` as the active tab for the document the host names. Test
 * messages go to `onTest` (registered before the document arrives, so none is
 * missed); `extra` renders beside the editor, as the desktop's App.vue renders
 * its dialogs.
 */
export async function mountEditor(options: {
  component: Component
  /** The tab's extension; by default the one the desktop derives from the file's name. */
  extension?: string
  onTest: (message: Extract<HostToVue, { type: 'test' }>) => void | Promise<void>
  extra?: (pinia: Pinia, init: Mounted['init']) => () => ReturnType<typeof h> | null
}): Promise<Mounted> {
  followVsCodeTheme()
  routeUndoToVsCode()
  // The editors' questions: `window.confirm` answers "no" unasked in a webview.
  setDialogHost({ confirm: askHost })
  await allowResourceWorkers()
  const init = await installDocuments((message) => {
    if (message.type !== 'test') return
    if (message.op === 'confirmProbe') {
      const started = Date.now()
      const result = window.confirm('confirm probe (integration test)')
      confirmProbe = { result, ms: Date.now() - started }
    }
    if (message.op === 'askProbe') {
      void ask('ask probe (integration test)').then((answer) => {
        askProbe = answer
        void options.onTest({ type: 'test', op: 'state' })
      })
      return
    }
    void options.onTest(message)
  })
  const pinia = createPinia()
  const extra = options.extra?.(pinia, init)
  const banner = (): ReturnType<typeof h> | null =>
    ownFileProblem.value
      ? h('div', { role: 'alert', style: 'padding:6px 12px;background:var(--vscode-inputValidation-errorBackground);color:var(--vscode-foreground);border-bottom:1px solid var(--vscode-inputValidation-errorBorder)' }, ownFileProblem.value)
      : null
  const app = createApp({ render: () => h('div', { class: 'vue-host' }, [banner(), h(options.component), extra?.() ?? null]) })
  app.use(pinia)
  useProjectStore(pinia).open = init.project
  const tabs = useTabsStore(pinia)
  tabs.open({ id: init.path, title: init.title, extension: options.extension ?? extensionFor(init.title), filePath: init.path, dirty: false, closable: true })
  // Each commit, undo or redo in any editor session — or the tileset store —
  // marks its document dirty; that is the moment the document becomes its
  // TextDocument's next text. The bridge serializes it through what the
  // holder registered (`watchedResourcesAt`), sends every file the task
  // changed as one edit, and marks each clean: its unsaved state is VS Code's
  // now, and a clean holder is what lets the next outside change reload it.
  tabs.$onAction(({ name, args, after }) => {
    if (name === 'setDirty' && args[1] === true) after(() => noteDirty(args[0] as string))
    // An editor opening another file — an import's target, a file it just
    // made — would replace this webview's editor with it. It opens in VS
    // Code instead, and this tab stays on its own document.
    const opened = name === 'openFile' ? (args[0] as string) : name === 'open' ? (args[0] as { filePath?: string }).filePath : undefined
    if (opened && opened !== init.path) {
      after(() => {
        tabs.activate(init.path)
        post({ type: 'openFile', path: opened })
      })
    }
  })
  // A pose file (an animation, a pattern meta-tile) another tab changed: the
  // desktop tells attached tilesets and open maps when one is saved
  // (`emitAnimSaved`); here they hear it as it changes, the owner's choice.
  onOtherFileChanged((path, text) => {
    if (!/\.(anim|meta)-tiles\.json$/.test(path)) return
    try {
      const parsed = parseResource(path, text)
      if (parsed.kind === 'anim' || parsed.kind === 'metatiles') emitAnimSaved({ path, doc: parsed.doc as TileAnimDoc | OwnedMetaDoc })
    } catch {
      // A pose file mid-edit as text: the tilesets hear it once it parses.
    }
  })
  return { init, pinia, app }
}

export { post }

/**
 * R1 spike: the desktop app's own sprite editor (`SpriteEditorTab.vue`, its
 * session, its Pinia stores) mounted unchanged in a VS Code webview.
 *
 * Nothing in the desktop editor knows it is here. The glue is three things:
 * `window.api` (bridge.ts), one open tab in the real `tabsStore` naming the
 * file, and a Pinia `$onAction` hook that turns each commit — which the session
 * reports through `tabsStore.setDirty(path, true)` — into one TextDocument edit.
 */

import '../../../../src/renderer/src/theme.css'
import '../../../../src/renderer/src/icons.css'
import './vscode-theme.css'
import { createApp, h, watch } from 'vue'
import { createPinia } from 'pinia'
import { serializeResource } from '../../../../src/shared/msx/resource'
import { paintLine, updateLayer } from '../../../../src/shared/sprite-editor'
import { useTabsStore } from '../../../../src/renderer/src/stores/tabsStore'
import SpriteEditorTab from '../../../../src/renderer/src/editors/sprite/SpriteEditorTab.vue'
import { commit, doc, redo, saveSession, spriteSession, undo, type SpriteSession } from '../../../../src/renderer/src/editors/sprite/session'
import { setUndoRoute } from '../../../../src/renderer/src/editors/undo-route'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { installBridge, noteOwnText, post, unsupportedChannels } from './bridge'

function serialized(session: SpriteSession): string {
  return serializeResource({ kind: 'sprites', doc: doc(session) })
}

function stateOf(session: SpriteSession): VueEditorState {
  return {
    loading: session.loading,
    error: session.error,
    text: serialized(session),
    sprites: doc(session).sprites.length,
    unsupported: unsupportedChannels(),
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

  const init = await installBridge(async (message: HostToVue) => {
    if (message.type !== 'test' || !session) return
    if (message.op === 'save') await saveSession(session)
    if (message.op === 'undoButton') undo(session)
    if (message.op === 'redoButton') redo(session)
    if (message.op === 'ctrlZ') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
    if (message.op === 'paint') {
      const active = session
      const size = doc(active).size
      commit(active, updateLayer(doc(active), active.selection, (layer) => paintLine(layer, message.x, message.y, message.x, message.y, size, true)))
    }
    post({ type: 'state', state: stateOf(session) })
  })

  const pinia = createPinia()
  const app = createApp({ render: () => h('div', { class: 'vue-host' }, [h(SpriteEditorTab)]) })
  app.use(pinia)

  const tabs = useTabsStore(pinia)
  tabs.open({ id: init.path, title: init.title, extension: 'sprites.json', filePath: init.path, dirty: false, closable: true })

  // Each commit, undo or redo inside the editor marks its tab dirty; that is
  // the moment its document becomes the TextDocument's next text. The session
  // is then clean again: what it holds is no longer unsaved *here*, it is
  // VS Code's (dirty there, undoable there), and a clean session is what lets
  // the next outside change — VS Code's own undo included — reload it.
  tabs.$onAction(({ name, args, after }) => {
    if (name !== 'setDirty' || args[1] !== true || args[0] !== init.path) return
    after(() => {
      if (!session) return
      const text = serialized(session)
      session.dirty = false
      noteOwnText(text)
      post({ type: 'edit', text })
    })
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

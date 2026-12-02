/**
 * The desktop's tileset editor (`TileEditorTab.vue`) for `*.tiles.json`,
 * mounted unchanged through `common.ts` (R2 step 2), with the integration
 * tests' hooks.
 *
 * The document lives in the desktop's tileset store, which this webview's
 * session reads and writes like the desktop's; the store registers itself for
 * the bridge (`watchedResourcesAt`), so a stroke reaches VS Code the same way
 * a sprite commit does, reorder log included.
 */

import { watch } from 'vue'
import { useTilesetStore } from '../../../../src/renderer/src/stores/tilesetStore'
import TileEditorTab from '../../../../src/renderer/src/editors/tile/TileEditorTab.vue'
import { attachMetaFile, beginStroke, endStroke, paint, redo, removeMetaFile, reorder, saveSession, tileSession, undo, type TileSession } from '../../../../src/renderer/src/editors/tile/session'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { commonState, mountEditor, post } from './common'

function stateOf(session: TileSession): VueEditorState {
  return {
    ...commonState(),
    loading: session.loading,
    error: session.error,
    text: useTilesetStore().serialize(session.path) ?? '',
    tiles: session.doc.count
  }
}

async function main(): Promise<void> {
  let session: TileSession | null = null

  const onTest = async (message: Extract<HostToVue, { type: 'test' }>): Promise<void> => {
    if (!session) return
    if (message.op === 'save') await saveSession(session)
    if (message.op === 'undoButton') undo(session)
    if (message.op === 'redoButton') redo(session)
    if (message.op === 'paint') {
      // One stroke on the active tile, as the canvas's left button makes one.
      beginStroke(session)
      paint(session, [{ x: message.x, y: message.y }], message.role ?? 'fg')
      endStroke(session, 'pencil')
    }
    if (message.op === 'reorder') reorder(session, message.from, message.to)
    if (message.op === 'attachMeta') await attachMetaFile(session, message.path)
    if (message.op === 'removeMeta') await removeMetaFile(session, message.path)
    post({ type: 'state', state: stateOf(session) })
  }

  const { init, app } = await mountEditor({ component: TileEditorTab, extension: 'tiles.json', onTest })

  session = tileSession(init.path)
  watch(
    () => [session?.loading, session?.doc] as const,
    () => {
      if (session && !session.loading) post({ type: 'state', state: stateOf(session) })
    },
    { immediate: true }
  )

  app.mount('#app')
}

void main()

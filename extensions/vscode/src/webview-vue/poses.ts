/**
 * The desktop's pose editor (`AnimTileEditorTab.vue`) for `*.anim-tiles.json`
 * (an animated tile) and `*.meta-tiles.json` (a pattern meta-tile, which owns
 * its pixels), mounted unchanged through `common.ts` (R2 step 4), with the
 * integration tests' hooks.
 */

import { watch } from 'vue'
import AnimTileEditorTab from '../../../../src/renderer/src/editors/anim/AnimTileEditorTab.vue'
import { animSession, beginStroke, doc, endStroke, paint, redo, saveSession, undo, type AnimSession } from '../../../../src/renderer/src/editors/anim/session'
import { watchedResourcesAt } from '../../../../src/renderer/src/editors/external-changes'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { commonState, mountEditor, post } from './common'

function stateOf(session: AnimSession): VueEditorState {
  return {
    ...commonState(),
    loading: session.loading,
    error: session.error,
    text: watchedResourcesAt(session.path)[0]?.serialize() ?? '',
    poseKind: session.kind,
    frames: doc(session).frames.length
  }
}

async function main(): Promise<void> {
  let session: AnimSession | null = null

  const onTest = async (message: Extract<HostToVue, { type: 'test' }>): Promise<void> => {
    if (!session) return
    if (message.op === 'save') await saveSession(session)
    if (message.op === 'undoButton') undo(session)
    if (message.op === 'redoButton') redo(session)
    if (message.op === 'paint') {
      beginStroke(session)
      paint(session, [{ x: message.x, y: message.y }], message.role ?? 'fg')
      endStroke(session)
    }
    post({ type: 'state', state: stateOf(session) })
  }

  // No extension given: it is the file's (`anim-tiles.json` or `meta-tiles.json`), which decides the editor's mode.
  const { init, app } = await mountEditor({ component: AnimTileEditorTab, onTest })

  session = animSession(init.path)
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

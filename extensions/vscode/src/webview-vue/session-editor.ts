/**
 * One desktop editor whose session follows the common shape — a document in a
 * history, `commit`, `undo`/`redo`, `saveSession` — mounted through
 * `common.ts` with the integration tests' generic hooks (R2 step 6). Each
 * editor's entry is a few lines naming its component and session functions.
 */

import { watch, type Component } from 'vue'
import { watchedResourcesAt } from '../../../../src/renderer/src/editors/external-changes'
import { defaultExport, type ExportBlock } from '../../../../src/shared/msx/resource'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { commonState, mountEditor, post } from './common'

interface SessionShape {
  path: string
  loading: boolean
  error: string | null
}

export async function mountSessionEditor<S extends SessionShape, D extends { export: ExportBlock | null }>(editor: {
  component: Component
  session: (path: string) => S
  doc: (session: S) => D
  commit: (session: S, next: D) => void
  undo: (session: S) => void
  redo: (session: S) => void
  save: (session: S) => Promise<void>
  /** What changes when the document does (its history), for reporting state. */
  changes: (session: S) => unknown
  /** Anything else this editor reports to the tests. */
  extra?: (session: S) => Partial<VueEditorState>
}): Promise<void> {
  let session: S | null = null

  const stateOf = (active: S): VueEditorState => ({
    ...commonState(),
    loading: active.loading,
    error: active.error,
    text: watchedResourcesAt(active.path)[0]?.serialize() ?? '',
    ...editor.extra?.(active)
  })

  const onTest = async (message: Extract<HostToVue, { type: 'test' }>): Promise<void> => {
    if (!session) return
    if (message.op === 'save') await editor.save(session)
    if (message.op === 'undoButton') editor.undo(session)
    if (message.op === 'redoButton') editor.redo(session)
    if (message.op === 'toggleExport') {
      // An edit every resource kind has: its export block (helpers on/off, or one where there was none).
      const current = editor.doc(session)
      const exported = current.export ? { ...current.export, helpers: !current.export.helpers } : defaultExport(session.path)
      editor.commit(session, { ...current, export: exported })
    }
    post({ type: 'state', state: stateOf(session) })
  }

  const { init, app } = await mountEditor({ component: editor.component, onTest })
  session = editor.session(init.path)
  watch(
    () => [session?.loading, session ? editor.changes(session) : null] as const,
    () => {
      if (session && !session.loading) post({ type: 'state', state: stateOf(session) })
    },
    { immediate: true }
  )
  app.mount('#app')
}

/** The desktop's software sprites editor (`SwSpriteEditorTab.vue`) for `*.swsprites.json`, mounted unchanged (R2 step 6). */

import SwSpriteEditorTab from '../../../../src/renderer/src/editors/swsprites/SwSpriteEditorTab.vue'
import { commit, doc, swSpriteSession, redo, saveSession, undo } from '../../../../src/renderer/src/editors/swsprites/session'
import { mountSessionEditor } from './session-editor'

void mountSessionEditor({
  component: SwSpriteEditorTab,
  session: swSpriteSession,
  doc,
  commit,
  undo,
  redo,
  save: saveSession,
  changes: (session) => session.history
})

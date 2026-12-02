/** The desktop's world editor (`WorldEditorTab.vue`) for `*.world.json`, mounted unchanged (R2 step 6). */

import WorldEditorTab from '../../../../src/renderer/src/editors/world/WorldEditorTab.vue'
import { commit, doc, worldSession, redo, saveSession, undo } from '../../../../src/renderer/src/editors/world/session'
import { mountSessionEditor } from './session-editor'

void mountSessionEditor({
  component: WorldEditorTab,
  session: worldSession,
  doc,
  commit,
  undo,
  redo,
  save: saveSession,
  changes: (session) => session.history
})

/** The desktop's sound effects editor (`SfxEditorTab.vue`) for `*.sfx.json`, mounted unchanged (R2 step 6). */

import SfxEditorTab from '../../../../src/renderer/src/editors/sfx/SfxEditorTab.vue'
import { commit, doc, sfxSession, redo, saveSession, undo } from '../../../../src/renderer/src/editors/sfx/session'
import { mountSessionEditor } from './session-editor'

void mountSessionEditor({
  component: SfxEditorTab,
  session: sfxSession,
  doc,
  commit,
  undo,
  redo,
  save: saveSession,
  changes: (session) => session.history
})

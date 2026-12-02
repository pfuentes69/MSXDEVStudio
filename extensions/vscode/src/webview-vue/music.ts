/** The desktop's music editor (`MusicEditorTab.vue`) for `*.music.json`, mounted unchanged (R2 step 6). */

import MusicEditorTab from '../../../../src/renderer/src/editors/music/MusicEditorTab.vue'
import { commit, doc, musicSession, redo, saveSession, undo } from '../../../../src/renderer/src/editors/music/session'
import { mountSessionEditor } from './session-editor'

void mountSessionEditor({
  component: MusicEditorTab,
  session: musicSession,
  doc,
  commit,
  undo,
  redo,
  save: saveSession,
  changes: (session) => session.history
})

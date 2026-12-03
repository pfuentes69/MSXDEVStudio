/** The desktop's screen editor (`ScreenEditorTab.vue`) for `*.screen.json`, mounted unchanged (R2 step 6). */

import ScreenEditorTab from '../../../../src/renderer/src/editors/screen/ScreenEditorTab.vue'
import { commit, doc, screenSession, redo, saveSession, undo } from '../../../../src/renderer/src/editors/screen/session'
import { mountSessionEditor } from './session-editor'

void mountSessionEditor({
  component: ScreenEditorTab,
  session: screenSession,
  doc,
  commit,
  undo,
  redo,
  save: saveSession,
  changes: (session) => session.history,
  // Whether the source picture, read as bytes through the bridge, decoded.
  extra: (session) => ({ source: session.sourceImage ? { width: session.sourceImage.width, height: session.sourceImage.height } : { error: session.sourceError } })
})

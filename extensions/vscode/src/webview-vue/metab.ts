/** The desktop's bitmap meta-tile editor (`MetaTileEditorTab.vue`) for `*.meta-btiles.json`, mounted unchanged (R2 step 6). */

import MetaTileEditorTab from '../../../../src/renderer/src/editors/meta/MetaTileEditorTab.vue'
import { commit, doc, metaSession, redo, saveSession, undo } from '../../../../src/renderer/src/editors/meta/session'
import { mountSessionEditor } from './session-editor'

void mountSessionEditor({
  component: MetaTileEditorTab,
  session: metaSession,
  doc,
  commit,
  undo,
  redo,
  save: saveSession,
  changes: (session) => session.history
})

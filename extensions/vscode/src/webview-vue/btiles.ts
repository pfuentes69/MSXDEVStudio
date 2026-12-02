/** The desktop's bitmap tileset editor (`BitmapTileEditorTab.vue`) for `*.btiles.json`, mounted unchanged (R2 step 6). */

import BitmapTileEditorTab from '../../../../src/renderer/src/editors/btiles/BitmapTileEditorTab.vue'
import { commit, doc, bitmapTileSession, redo, saveSession, undo } from '../../../../src/renderer/src/editors/btiles/session'
import { mountSessionEditor } from './session-editor'

void mountSessionEditor({
  component: BitmapTileEditorTab,
  session: bitmapTileSession,
  doc,
  commit,
  undo,
  redo,
  save: saveSession,
  changes: (session) => session.history
})

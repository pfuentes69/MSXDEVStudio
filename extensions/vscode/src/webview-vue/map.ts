/**
 * The desktop's map editor (`MapEditorTab.vue`) for `*.map.json`, mounted
 * unchanged through `common.ts` (R2 step 3), with the integration tests' hooks.
 *
 * A map draws with a tileset, which this webview loads into its own tileset
 * store through the bridge (the TextDocument's text, unsaved edits included).
 * A fork or an edit-in-place stroke changes the map and the tileset in one
 * task, so the bridge sends both as one edit: one undo step in VS Code.
 */

import { watch } from 'vue'
import { useResourcesStore } from '../../../../src/renderer/src/stores/resourcesStore'
import { useTilesetStore } from '../../../../src/renderer/src/stores/tilesetStore'
import MapEditorTab from '../../../../src/renderer/src/editors/map/MapEditorTab.vue'
import {
  beginPaint,
  commit,
  doc,
  endPaint,
  extendPaint,
  mapSession,
  pickMeta,
  placeMetaAt,
  redo,
  saveSession,
  setMode,
  setPaintWrite,
  undo,
  type MapSession
} from '../../../../src/renderer/src/editors/map/session'
import { watchedResourcesAt } from '../../../../src/renderer/src/editors/external-changes'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { commonState, mountEditor, post } from './common'

function stateOf(session: MapSession): VueEditorState {
  const map = doc(session)
  const tileset = map.tileset ? useTilesetStore().patternDoc(map.tileset) : null
  // Cells naming a tile the tileset does not have: what an undo of only the
  // tileset's half of a fork leaves behind (M1 finding 5).
  const dangling = tileset ? (map.layers[0]?.data ?? []).filter((tile) => tile >= tileset.count).length : 0
  return {
    ...commonState(),
    loading: session.loading,
    error: session.error,
    text: watchedResourcesAt(session.path)[0]?.serialize() ?? '',
    tileset: map.tileset,
    tilesetText: map.tileset ? (useTilesetStore().serialize(map.tileset) ?? undefined) : undefined,
    tiles: tileset?.count,
    dangling
  }
}

/** A change to the map alone, as stamping a tile into a cell of layer 0 makes one. */
function setCell(session: MapSession, x: number, y: number, tile: number): void {
  const current = doc(session)
  const layers = current.layers.slice()
  const data = layers[0].data.slice()
  data[y * current.width + x] = tile
  layers[0] = { ...layers[0], data }
  commit(session, { ...current, layers })
}

async function main(): Promise<void> {
  let session: MapSession | null = null

  const onTest = async (message: Extract<HostToVue, { type: 'test' }>): Promise<void> => {
    if (!session) return
    if (message.op === 'save') await saveSession(session)
    if (message.op === 'undoButton') undo(session)
    if (message.op === 'redoButton') redo(session)
    if (message.op === 'paint') {
      // One stroke on the map's pixels, as the canvas makes one in paint mode.
      setMode(session, 'paint')
      setPaintWrite(session, message.write ?? 'fork')
      beginPaint(session, message.role ?? 'fg')
      extendPaint(session, { x: message.x, y: message.y }, { x: message.x, y: message.y })
      endPaint(session)
    }
    if (message.op === 'placeMeta') {
      // Pick it in the meta picker, then click the cell.
      setMode(session, 'tiles')
      pickMeta(session, message.path)
      placeMetaAt(session, message.x, message.y)
    }
    if (message.op === 'setCell') setCell(session, message.x, message.y, message.tile)
    if (message.op === 'twoEdits') {
      setCell(session, 0, 0, message.first)
      // The first edit is posted at the end of this task; the second follows at once.
      await new Promise((resolve) => setTimeout(resolve, 0))
      setCell(session, 1, 0, message.second)
    }
    if (message.op === 'exportButton') {
      // What MapEditorTab's Export does (`exportNow`).
      await saveSession(session)
      await useResourcesStore().exportOne(session.path)
    }
    post({ type: 'state', state: stateOf(session) })
  }

  const { init, app } = await mountEditor({ component: MapEditorTab, extension: 'map.json', onTest })

  session = mapSession(init.path)
  watch(
    () => [session?.loading, session?.history, session?.tileset] as const,
    () => {
      if (session && !session.loading) post({ type: 'state', state: stateOf(session) })
    },
    { immediate: true }
  )

  app.mount('#app')
}

void main()
